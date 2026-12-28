// 資安測試：攻擊會被擋、正常玩家不受影響。用法：node server/test/security.test.mjs（tools/check.js 也會跑）
// 在本機把伺服器程式直接載進來跑，資料庫是記憶體裡的 SQLite（照 server/schema.sql 建表），不連線、不碰正式資料。
// 金鑰是這裡隨機產生的假金鑰，跟正式的無關；測試不印出任何金鑰。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

// ── 伺服器程式：只把 Cloudflare 專用的那一行換成空的類別，其他原樣 ──
const tmp = path.join(os.tmpdir(), 'sx-sec-' + process.pid + '.mjs');
fs.writeFileSync(tmp, read('server/src/index.js').replace(/^import \{ DurableObject \} from 'cloudflare:workers';/m, 'class DurableObject {}'));
const worker = (await import(pathToFileURL(tmp).href)).default;
fs.unlinkSync(tmp);

// ── 假的資料庫（跟 D1 一樣的叫法）。每次查詢前讓出一次，模擬很多請求同時進來、彼此穿插 ──
const tick = () => new Promise(r => setImmediate(r));
function makeEnv(){
  const db = new DatabaseSync(':memory:');
  db.exec(read('server/schema.sql'));
  const stmt = (sql, args = []) => ({
    sql, args,
    bind: (...a) => stmt(sql, a.map(v => v === undefined ? null : v)),
    runNow: () => db.prepare(sql).all(...args),
    first: async function(){ await tick(); return this.runNow()[0] || null; },
    all: async function(){ await tick(); return { results: this.runNow() }; },
    run: async function(){ await tick(); this.runNow(); return { success: true }; },
  });
  const ADMIN_KEY = [...crypto.getRandomValues(new Uint8Array(24))].map(b => b.toString(16).padStart(2, '0')).join('');
  return { ADMIN_KEY, ALLOW_ORIGINS: 'https://example.test', raw: db,
    DB: { prepare: sql => stmt(sql), batch: async list => { await tick(); return list.map(s => ({ results: s.runNow() })); } } };
}

// ── 時間可以往後撥（Date.now），測「過了一段時間就解開」 ──
const realNow = Date.now; let skew = 0;
Date.now = () => realNow() + skew;
const later = ms => { skew += ms; };
const MIN = 60e3, HOUR = 3600e3;

const seen = [];   // 所有回應的內容：最後檢查裡面沒有金鑰
async function call(env, method, p, { ip = '203.0.113.7', headers = {}, json } = {}){
  const h = { 'CF-Connecting-IP': ip, ...headers }; if (json !== undefined) h['Content-Type'] = 'application/json';
  const r = await worker.fetch(new Request('https://api.test' + p, { method, headers: h, body: json !== undefined ? JSON.stringify(json) : undefined }), env);
  const text = await r.clone().text(); seen.push(text + JSON.stringify([...r.headers]));
  let data = {}; try { data = JSON.parse(text); } catch (e) {}
  return { status: r.status, data };
}
const count = (list, st) => list.filter(r => r.status === st).length;

let bad = 0;
const T = (name, ok, extra) => { if (!ok) { bad++; console.log('✗ ' + name + (extra ? '：' + extra : '')); } else if (process.argv.includes('--all')) console.log('✓ ' + name); };
let uniq = 0; const nm = () => '測' + (++uniq).toString(36);

// ═════ 1. 開新帳號的次數上限 ═════
{
  const env = makeEnv();
  const fam = []; for (let i = 0; i < 4; i++) fam.push(await call(env, 'POST', '/api/register', { ip: '198.51.100.1', json: { name: nm() } }));
  T('一家四口同一個網路都開得了帳號', count(fam, 200) === 4, fam.map(r => r.status).join());

  const flood = await Promise.all(Array.from({ length: 200 }, () => call(env, 'POST', '/api/register', { ip: '203.0.113.9', json: { name: nm() } })));
  T('同一來源同時灌 200 個假帳號：只過 10 個', count(flood, 200) === 10 && count(flood, 429) === 190, `過 ${count(flood, 200)}、擋 ${count(flood, 429)}`);
  T('資料庫裡真的只多了 10 個', env.raw.prepare('SELECT COUNT(*) AS n FROM players').get().n === 14);
  T('被擋的人看到的是一句白話', (flood.find(r => r.status === 429) || { data: {} }).data.error === '這個網路開太多新帳號了，晚點再試');
  T('別的網路不受影響', (await call(env, 'POST', '/api/register', { ip: '198.51.100.2', json: { name: nm() } })).status === 200);

  // IPv6：同一段（前 64 位元）換後半不能繞過；別段不受影響
  const v6 = []; for (let i = 0; i < 12; i++) v6.push(await call(env, 'POST', '/api/register', { ip: '2001:db8:1:2::' + (i + 1).toString(16), json: { name: nm() } }));
  T('IPv6 同一段換位址：一樣只過 10 個', count(v6, 200) === 10 && count(v6, 429) === 2, v6.map(r => r.status).join());
  T('IPv6 別段不受影響', (await call(env, 'POST', '/api/register', { ip: '2001:db8:1:3::1', json: { name: nm() } })).status === 200);

  // 過一小時又能開；一天總共 30 個
  let ok = 10;   // 203.0.113.9 今天已經過了 10 個
  for (let h = 0; h < 4; h++) { later(HOUR + MIN); for (let i = 0; i < 12; i++) if ((await call(env, 'POST', '/api/register', { ip: '203.0.113.9', json: { name: nm() } })).status === 200) ok++; }
  T('同一來源一天最多 30 個（每小時 10 個）', ok === 30, '實際 ' + ok);
  later(24 * HOUR);
  T('隔天又能開', (await call(env, 'POST', '/api/register', { ip: '203.0.113.9', json: { name: nm() } })).status === 200);
}

// ═════ 2. 猜密碼的鎖定不會漏算 ═════
{
  const env = makeEnv(), PW = 'correct-horse-9', IP = '203.0.113.20';
  const mk = async (login, ip) => { const a = (await call(env, 'POST', '/api/register', { ip, json: { name: nm() } })).data;
    const r = await call(env, 'POST', '/api/password', { ip, headers: { Authorization: 'Bearer ' + a.token }, json: { login, password: PW } }); if (r.status !== 200) throw new Error('設密碼沒成功 ' + r.status); return a; };
  await mk('alice', '198.51.100.30'); await mk('bob', '198.51.100.31');
  const login = (name, password, ip = IP) => call(env, 'POST', '/api/login', { ip, json: { name, password } });

  // 正常玩家：打錯 4 次再打對
  for (let i = 0; i < 4; i++) await login('bob', 'wrong-' + i, '198.51.100.40');
  T('打錯 4 次後打對：登得進去', (await login('bob', PW, '198.51.100.40')).status === 200);
  const again = []; for (let i = 0; i < 5; i++) again.push(await login('bob', 'wrong-' + i, '198.51.100.40'));
  T('登入成功後錯誤次數歸零（又可以錯 5 次）', count(again, 400) === 5, again.map(r => r.status).join());
  later(16 * MIN);

  // 攻擊：同時送 40 個錯密碼
  const burst = await Promise.all(Array.from({ length: 40 }, (_, i) => login('alice', 'guess-' + i)));
  T('同時送 40 個錯密碼：只有 5 個被拿去比對，35 個直接擋', count(burst, 400) === 5 && count(burst, 429) === 35, `比對 ${count(burst, 400)}、擋 ${count(burst, 429)}`);
  T('鎖定中連正確密碼也不收（猜的人分不出猜對沒）', (await login('alice', PW)).status === 429);
  T('別的帳號、別的網路不受影響', (await login('bob', PW, '198.51.100.41')).status === 200);
  later(16 * MIN);
  T('15 分鐘後本人用正確密碼登得進去', (await login('alice', PW)).status === 200);

  // 同一個網路很多人正常登入：不會累積成鎖定
  const many = []; for (let i = 0; i < 30; i++) many.push(await login('bob', PW, '198.51.100.50'));
  T('同一個網路連續 30 次正確登入都成功', count(many, 200) === 30, many.map(r => r.status).join());

  // 同一來源換不同名字亂猜：來源也會鎖（20 次）
  later(16 * MIN);
  const spray = await Promise.all(Array.from({ length: 60 }, (_, i) => login('nobody' + i, 'x-' + i, '203.0.113.21')));
  T('同一來源同時換 60 個名字亂猜：只比對 20 次', count(spray, 400) === 20 && count(spray, 429) === 40, `比對 ${count(spray, 400)}、擋 ${count(spray, 429)}`);
}

// ═════ 3. 管理金鑰：只收標頭、猜錯會鎖 ═════
{
  const env = makeEnv(), K = env.ADMIN_KEY, OWNER = '198.51.100.60';
  const sess = (key, ip) => call(env, 'POST', '/api/admin/session', { ip, headers: key == null ? {} : { 'X-Admin-Key': key } });

  T('金鑰放網址（?k=）：不收', (await call(env, 'GET', '/api/admin/photos?k=' + K, { ip: OWNER })).status === 403);
  T('金鑰放網址去換通行碼：不收', (await call(env, 'POST', '/api/admin/session?k=' + K, { ip: OWNER })).status === 403);
  T('金鑰直接帶去做管理動作：不收（只能拿去換通行碼）', (await call(env, 'GET', '/api/admin/photos', { ip: OWNER, headers: { 'X-Admin-Key': K } })).status === 403);
  T('沒帶任何東西：不收', (await call(env, 'GET', '/api/admin/photos', { ip: OWNER })).status === 403);

  // 主人：打錯幾次再打對
  for (let i = 0; i < 3; i++) await sess('typo-' + i, OWNER);
  const s = await sess(K, OWNER);
  T('主人打錯 3 次後打對：換得到通行碼', s.status === 200 && /^\d+\.[0-9a-f]{64}$/.test(s.data.token || ''));
  const tok = { 'X-Admin-Token': s.data.token || 'x' };
  const page = await Promise.all(Array.from({ length: 40 }, () => call(env, 'GET', '/api/admin/photos', { ip: OWNER, headers: tok })));
  T('帶通行碼同時做 40 個管理動作：全部成功', count(page, 200) === 40, page.map(r => r.status).join());
  T('通行碼放網址：不收', (await call(env, 'GET', '/api/admin/photos?t=' + s.data.token + '&k=' + s.data.token, { ip: OWNER })).status === 403);
  T('亂改通行碼的簽章：不收', (await call(env, 'GET', '/api/admin/photos', { ip: OWNER, headers: { 'X-Admin-Token': String(s.data.token).replace(/.$/, c => c === '0' ? '1' : '0') } })).status === 403);
  T('自己把到期時間往後改：不收', (await call(env, 'GET', '/api/admin/photos', { ip: OWNER, headers: { 'X-Admin-Token': String(s.data.token).replace(/^\d+/, n => String(+n + 864e5)) } })).status === 403);

  // 審核中的照片：外人看不到，帶通行碼看得到，金鑰放網址看不到
  const u = (await call(env, 'POST', '/api/register', { ip: '198.51.100.61', json: { name: nm() } })).data, pid = 'ab'.repeat(8);
  env.raw.prepare("INSERT INTO photos (id, owner, mountain, m, alt, band, status, created) VALUES (?, ?, 'xiangshan', 10, 100, 0, 'pending', ?)").run(pid, u.id, Date.now());
  env.raw.prepare('INSERT INTO photo_blobs (id, type, data) VALUES (?, ?, ?)').run(pid, 'image/jpeg', new Uint8Array([255, 216, 255]));
  T('審核中的照片：外人看不到', (await call(env, 'GET', '/api/photo/' + pid, { ip: '203.0.113.70' })).status === 404);
  T('審核中的照片：金鑰放網址看不到', (await call(env, 'GET', '/api/photo/' + pid + '?k=' + K, { ip: OWNER })).status === 404);
  T('審核中的照片：帶通行碼看得到', (await call(env, 'GET', '/api/photo/' + pid, { ip: OWNER, headers: tok })).status === 200);

  // 攻擊：同時猜 300 次
  const guess = await Promise.all(Array.from({ length: 300 }, (_, i) => sess('guess-' + i, '203.0.113.80')));
  T('同時猜 300 次金鑰：只有 10 次被拿去比對，其他直接擋', count(guess, 403) === 10 && count(guess, 429) === 290, `比對 ${count(guess, 403)}、擋 ${count(guess, 429)}`);
  T('鎖定中那個來源連正確金鑰也不收', (await sess(K, '203.0.113.80')).status === 429);
  T('別人猜到被鎖，主人從自己的網路照樣進得去', (await sess(K, OWNER)).status === 200);
  T('已經拿到的通行碼不受別人亂猜影響', (await call(env, 'GET', '/api/admin/photos', { ip: OWNER, headers: tok })).status === 200);
  later(16 * MIN);
  T('15 分鐘後那個來源解開', (await sess(K, '203.0.113.80')).status === 200);
  later(HOUR);
  T('通行碼過一小時失效', (await call(env, 'GET', '/api/admin/photos', { ip: OWNER, headers: tok })).status === 403);

  const noKey = makeEnv(); noKey.ADMIN_KEY = '';
  T('伺服器沒設金鑰時：誰都進不去', (await call(noKey, 'POST', '/api/admin/session', { headers: { 'X-Admin-Key': '' } })).status === 403 && (await call(noKey, 'GET', '/api/admin/photos', { headers: { 'X-Admin-Token': s.data.token } })).status === 403);
  T('任何回應裡都沒有金鑰', !seen.some(t => t.includes(K)));
}

// ═════ 4. 遊戲端：金鑰不進網址 ═════
{
  const js = read('js/social.js').replace(/\/\/[^\n]*/g, '');
  T('遊戲程式沒有把金鑰或通行碼接在網址後面', !/[?&](k|key|admin)=\$\{/.test(js) && !/X-Admin-(Key|Token)[^\n]{0,40}\?/.test(js));
}

// ═════ 5. 不能被別的網站包進框裡 ═════
{
  const src = read('js/frameguard.js');
  const run = ({ framed, host = 'example.github.io', sameOrigin = false, blockTopRead = false }) => {
    const doc = { documentElement: { style: {} } }, location = { hostname: host, origin: 'https://' + host, href: 'https://' + host + '/game/' };
    const self = { location }; let moved = null;
    const top = !framed ? self : { get location(){ if (blockTopRead) throw new Error('cross-origin'); return { origin: sameOrigin ? location.origin : 'https://evil.test' }; }, set location(v){ moved = v; } };
    vm.runInNewContext(src, { window: { self, top }, document: doc, location });
    return { hidden: doc.documentElement.style.display === 'none', moved };
  };
  T('平常直接開遊戲：照常顯示', !run({ framed: false }).hidden);
  const evil = run({ framed: true, blockTopRead: true });
  T('被別的網站包進框裡：整頁不顯示，並把最外層換成遊戲', evil.hidden && evil.moved === 'https://example.github.io/game/');
  T('同一個網域的別的網站包進框裡：也不顯示', run({ framed: true, sameOrigin: true }).hidden);
  T('本機開發的美術調整工具（同來源）用框開遊戲：照常顯示', !run({ framed: true, host: 'localhost', sameOrigin: true }).hidden && !run({ framed: true, host: '127.0.0.1', sameOrigin: true }).hidden);
  T('本機上別的來源包進框裡：不顯示', run({ framed: true, host: 'localhost', sameOrigin: false }).hidden);
  const html = read('index.html'), at = html.indexOf('js/frameguard.js'), first = html.search(/<script\b/);
  T('index.html 最先載入的程式就是這一支', at > 0 && html.slice(first, at).indexOf('>') < 0);
}

Date.now = realNow;
console.log(bad ? `資安測試：${bad} 項沒過` : '資安測試：全部通過');
process.exit(bad ? 1 : 0);
