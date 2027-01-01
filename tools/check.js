// 森呼吸（原名山行小日子）：一鍵檢查（確定性檢查，不需要瀏覽器）
// 用法：在專案根目錄執行
//   node tools/check.js           存檔前跑：只印沒過的規則和總數
//   node tools/check.js --all     每一條都印出來
//   node tools/check.js --deploy  上線前跑：多檢查「上線前才檢查」的規則（轉彎巡檢結果是不是最新）
// 沒有自動把關（Stop hook 2026-11-25 已關）。--hook 是以前給 Stop hook 用的模式，留著備用。
// 加新規則的條件：這個問題會悄悄再發生，而且規則檢查的是「結果」，不是釘某一行程式原文或函式名字。
// 標題開頭「舊畫法專用」的規則只保護還沒換成立體地面的山，之後可以一起退場（要主人同意）。
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const exists = p => fs.existsSync(path.join(ROOT, p));

// 載入遊戲資料（跟瀏覽器一樣在 window.SX 底下）
const sandbox = { window: {}, console };
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(read('js/data.js'), sandbox, { filename: 'js/data.js' });
const SX = sandbox.SX;
const MID = new Set(SX.MOUNTAINS.map(m => m.id));
const TID = new Set(SX.TREASURES.map(t => t.id));
const PID = new Set(SX.PETS.map(p => p.id));
const RAW_MOUNTAIN_DIST = {}; // data.js 開頭 MOUNTAINS 那一行寫的 dist（真實長度以後只寫在 SX.REC 一處，這裡應該一個都沒有）
for (const m of read('js/data.js').matchAll(/^  \{ id:'(\w+)',[^\n]*?\bdist:(\d+)/gm)) RAW_MOUNTAIN_DIST[m[1]] = +m[2];

const RULES = [
  ['所有 JS 檔語法正確', () => {
    const bad = [];
    for (const f of fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js')).concat(['../sw.js', '../server/src/index.js'])) {
      try { execFileSync(process.execPath, ['--check', path.join(ROOT, 'js', f)], { stdio: 'pipe' }); }
      catch (e) { bad.push(f + '：' + String(e.stderr).split('\n').slice(0, 5).join(' ')); }
    }
    return bad;
  }],
  ['index.html 引用的檔案都存在', () => {
    const html = read('index.html');
    return [...html.matchAll(/(?:src|href)="([^"?#:]+)(?:\?[^"]*)?"/g)].map(m => m[1])
      .filter(p => !p.startsWith('http') && !exists(p)).map(p => '找不到 ' + p);
  }],
  ['程式碼用到的音效檔都存在', () => {
    const src = read('js/audio.js');
    const names = new Set([...src.matchAll(/'((?:sfx|bgm|amb|step)_\w+)'/g)].map(m => m[1]));
    return [...names].filter(n => !exists('audio/' + n + '.mp3')).map(n => '缺 audio/' + n + '.mp3');
  }],
  ['快取版本一致（sw.js CACHE 與 index.html ?v=）', () => {
    const v = [...new Set([...read('index.html').matchAll(/\?v=(\d+)/g)].map(m => m[1]))];
    const c = (read('sw.js').match(/shanxing-v(\d+)/) || [])[1];
    const out = [];
    if (v.length !== 1) out.push('index.html 裡的 ?v= 不只一種：' + v.join(', '));
    if (c !== v[0]) out.push(`sw.js 是 v${c}，index.html 是 v${v[0]}`);
    return out;
  }],
  ['每座山的距離只有一個來源（SX.REC，真實路線長度＝地形檔的 len）', () => {
    const out = Object.entries(RAW_MOUNTAIN_DIST).map(([id, d]) => `${SX.M[id].name}：MOUNTAINS 那一行也寫了 dist:${d}，只能寫在 SX.REC`);
    for (const m of SX.MOUNTAINS) { if (!(SX.REC[m.id] && SX.REC[m.id].dist)) out.push(`${m.name}：SX.REC 沒有 dist`);
      const f = 'art/terrain/' + m.id + '.route.json'; if (exists(f)) { const L = JSON.parse(read(f)).len; if (L !== m.dist) out.push(`${m.name}：長度 ${m.dist} ≠ 真實路線 ${L}`); } }
    return out;
  }],
  ['舊長度只給伺服器換算用：SX.LEGACY_DIST 只出現在 SX.toServerM／SX.fromServerM；送到伺服器、房間的位置都經過 sOut（＝SX.toServerM）', () => {
    const out = [], d = read('js/data.js');
    const uses = (d.match(/SX\.LEGACY_DIST\[/g) || []).length; if (uses !== 2) out.push(`data.js 讀了 SX.LEGACY_DIST ${uses} 次（只能在 toServerM、fromServerM 各 1 次）`);
    for (const f of fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js') && f !== 'data.js')) if (/LEGACY_DIST/.test(read('js/' + f))) out.push(`js/${f} 直接讀了 SX.LEGACY_DIST：一律用 SX.toServerM／SX.fromServerM`);
    if (!/SX\.LEGACY_DIST = \{/.test(d)) out.push('data.js 沒有 SX.LEGACY_DIST');
    const s = read('js/social.js');
    // 送出去的 dist／m／pace：api(... json:{...dist...})、room.send({...dist...})、/photos?…&m=
    const bad = [];
    for (const line of s.split(/\r?\n/)) {
      if (/(api\(|\.send\(|return \{ trip)/.test(line) && /\bdist: /.test(line) && !/sOut\(/.test(line) && !/FAKE|fake/.test(line)) bad.push(line.trim().slice(0, 90));
      if (/&m=\$\{(?!Math\.round\(sOut\()/.test(line)) bad.push(line.trim().slice(0, 90));
      if (/body\.dist = (?!tr \? Math\.round\(sOut\()/.test(line)) bad.push(line.trim().slice(0, 90));
    }
    bad.forEach(x => out.push('social.js 送出的位置沒經過 sOut：' + x));
    if (!/pace: SX\.game\.awayPace\(/.test(s) || !/awayPace:m => SX\.toServerM\(/.test(read('js/game.js'))) out.push('隊伍房間送的平路步速要經過 SX.toServerM（game.js awayPace）');
    return out;
  }],
  ['右上地圖的路線（m.route）和地形檔是同一次從真實路線產生的（art/terrain/make-map-route.js；地形檔記著 route 的指紋 plan）', () => {
    const out = [], fnv = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
    for (const m of SX.MOUNTAINS) { const f = 'art/terrain/' + m.id + '.route.json'; if (!exists(f)) continue; const J = JSON.parse(read(f));
      if (J.plan !== fnv(JSON.stringify(m.route).replace(/"/g, "'"))) out.push(`${m.name}：data.js 的 route 跟地形檔不是同一次產生的（重跑 make-map-route.js --write）`); }
    return out;
  }],
  ['舊存檔換真實長度只換一次（重開遊戲、雲端兩支手機來回、舊版手機又存一次）', () => {
    const out = [], m = SX.M.xiangshan, z = SX.M.zhuoshe, L0 = SX.toServerM(m, m.dist), Z0 = SX.toServerM(z, z.dist);
    const near = (a, b, t, msg) => { if (!(Math.abs(a - b) <= (t || 0.01))) out.push(msg + `：得到 ${a}，應該是 ${b}`); };
    const rt = o => JSON.parse(JSON.stringify(o));
    // 1. 舊版存檔（象山舊長度 L0，走了 2/3）→ 換成 2/3 × 新長度
    let S = { prog:{ xiangshan:{ dist:L0 * 2 / 3, stopAt:L0 / 2, ms:500, fin:false, got:{} } }, photos:[{ id:'xiangshan', m:Math.round(L0 / 3) }], userPhotos:[{ mountainId:'xiangshan', m:Math.round(L0 / 3) }], cairns:{ xiangshan:[{ m:Math.round(L0 / 3), side:1 }] } };
    SX.lenMigrate(S); const d1 = S.prog.xiangshan.dist;
    near(d1, m.dist * 2 / 3, 0.01, '舊存檔照比例換');
    near(S.prog.xiangshan.stopAt, m.dist / 2, 0.01, '停下來的地方照比例換');
    near(S.photos[0].m, Math.round(m.dist / 3), 1, '拍立得位置照比例換');
    near(S.cairns.xiangshan[0].m, Math.round(m.dist / 3), 1, '疊石位置照比例換');
    if (!(S.prog.xiangshan.gotBelow >= d1)) out.push('換算前走過的那段寶物要算撿過');
    // 2. 重開遊戲：再讀一次不換
    SX.lenStampAll(S); S = rt(S); SX.lenMigrate(S); near(S.prog.xiangshan.dist, d1, 1e-6, '重開遊戲又換了一次'); near(S.photos[0].m, Math.round(m.dist / 3), 0, '照片又換了一次');
    // 3. 雲端：新版手機 A 存 → 新版手機 B 讀、走 50、存 → A 讀
    let B = rt(S); SX.lenMigrate(B); B.prog.xiangshan.dist += 50; SX.lenStampAll(B); let A = rt(B); SX.lenMigrate(A); near(A.prog.xiangshan.dist, d1 + 50, 1e-6, '兩支新版手機來回又換了一次');
    // 4. 舊版手機讀了新版存檔、接著走 60 舊公尺、存（不會更新記號），新版再讀：只換舊版走的那 60，不倒退；再讀一次不再換
    const d2 = A.prog.xiangshan.dist, O = rt(A); O.prog.xiangshan.dist += 60; O.photos.push({ id:'xiangshan', m:300 });
    const N = rt(O); SX.lenMigrate(N); near(N.prog.xiangshan.dist, d2 + SX.fromServerM(m, 60), 0.01, '舊版手機走過的那段照比例換、前面的不再換');
    near(N.photos[1].m, Math.round(SX.fromServerM(m, 300)), 1, '舊版手機新拍的照片要換'); near(N.photos[0].m, Math.round(m.dist / 3), 0, '已經換過的照片不能再換');
    SX.lenStampAll(N); const N2 = rt(N); SX.lenMigrate(N2); near(N2.prog.xiangshan.dist, N.prog.xiangshan.dist, 1e-6, '換過以後再讀又換了');
    // 5. 不會突然登頂、登頂過的還在山頂；變長的山（卓社）不會倒退
    const T = { prog:{ xiangshan:{ dist:L0 - 1, fin:false }, zhuoshe:{ dist:Z0 - 1, fin:false } } }; SX.lenMigrate(T);
    if (!(T.prog.xiangshan.dist < m.dist)) out.push('還沒登頂的進度換完變成登頂');
    if (!(T.prog.zhuoshe.dist > Z0 - 1)) out.push('變長的山換完應該往後（同一個比例），不能停在舊公尺');
    const F = { prog:{ xiangshan:{ dist:L0, fin:true } } }; SX.lenMigrate(F); near(F.prog.xiangshan.dist, m.dist, 0, '登頂過的要在山頂');
    // 6. 換算一對函式來回一樣
    near(SX.fromServerM(z, SX.toServerM(z, 1234.5)), 1234.5, 1e-6, 'toServerM／fromServerM 來回不一樣');
    return out;
  }],
  ['坡度速度：SX.SLOPE 每座山 40 段、倍率在 0.6～1.25 正規化後的範圍內、走完全程的時間＝recMin', () => {
    const out = [];
    for (const m of SX.MOUNTAINS) { const t = SX.SLOPE[m.id]; if (!t || t.length !== 40) { out.push(m.name + '：沒有 40 段的坡度表'); continue; }
      const sec = SX.walkSec(m, 0, m.dist, m.dist / (m.recMin * 60)); if (Math.abs(sec / 60 - m.recMin) > m.recMin * 0.01) out.push(`${m.name}：照坡度走完要 ${(sec / 60).toFixed(1)} 分，應該是 recMin ${m.recMin}`);
      if (Math.max(...t) / Math.min(...t) > 1.25 / 0.6 + 0.01) out.push(m.name + '：最快和最慢差太多'); 
      const x = SX.walkFor(m, 0, sec / 2, m.dist / (m.recMin * 60)); if (Math.abs(SX.walkSec(m, 0, x, m.dist / (m.recMin * 60)) - sec / 2) > 1) out.push(m.name + '：walkFor 和 walkSec 對不上'); }
    return out;
  }],
  ['地標從 0 開始、遞增、終點等於全程距離', () => {
    const out = [];
    for (const m of SX.MOUNTAINS) {
      const w = m.waypoints.map(x => x.m);
      if (w[0] !== 0) out.push(`${m.name}：第一個地標不在 0 m`);
      if (w.some((x, i) => i && x <= w[i - 1])) out.push(`${m.name}：地標距離沒有遞增`);
      if (w[w.length - 1] !== m.dist) out.push(`${m.name}：最後地標 ${w[w.length - 1]} m ≠ 全程 ${m.dist} m`);
    }
    return out;
  }],
  ['海拔與步行速度合理', () => {
    const out = [];
    for (const m of SX.MOUNTAINS) {
      if (!(m.startAlt < m.alt)) out.push(`${m.name}：起點海拔 ${m.startAlt} 不低於山頂 ${m.alt}`);
      const v = m.dist / m.recMin; // 公尺/分鐘
      if (v < 10 || v > 100) out.push(`${m.name}：換算步速 ${v.toFixed(0)} m/min 不合理（10–100）`);
    }
    return out;
  }],
  ['遭遇、任務、寶物、寵物互相引用都對得上', () => {
    const out = [];
    for (const e of SX.ENCOUNTERS) {
      (e.where.mountains || []).forEach(id => MID.has(id) || out.push(`遭遇 ${e.id}：沒有這座山 ${id}`));
      (e.choices || []).forEach(c => c.effect.item && !TID.has(c.effect.item) && out.push(`遭遇 ${e.id}：沒有這個寶物 ${c.effect.item}`));
    }
    for (const t of SX.TREASURES) if (t.drop !== 'any') t.drop.forEach(id => MID.has(id) || out.push(`寶物 ${t.id}：沒有這座山 ${id}`));
    for (const q of SX.QUESTS) {
      if (q.reward.item && !TID.has(q.reward.item)) out.push(`任務 ${q.id}：沒有這個寶物 ${q.reward.item}`);
      if (q.reward.pet && !PID.has(q.reward.pet)) out.push(`任務 ${q.id}：沒有這隻寵物 ${q.reward.pet}`);
      if (q.cond.id && !MID.has(q.cond.id)) out.push(`任務 ${q.id}：沒有這座山 ${q.cond.id}`);
    }
    return out;
  }],
  ['每個任務在程式裡都有機會完成', () => {
    const g = read('js/game.js');
    const out = [];
    const types = new Set([...g.matchAll(/case '(\w+)':\s*return/g)].map(m => m[1]));
    for (const q of SX.QUESTS) if (!types.has(q.cond.type)) out.push(`任務 ${q.id}「${q.name}」：game.js 沒處理 ${q.cond.type}`);
    if (/withFriends \? false/.test(g) && SX.QUESTS.some(q => q.cond.withFriends))
      out.push('任務「一起回家的朋友」：game.js 把 withFriends 寫死成 false，但 social.js 已經有一起爬，這個任務永遠拿不到');
    return out;
  }],
  ['密鑰沒有進版控', () => {
    const gi = exists('.gitignore') ? read('.gitignore') + '\n' + (exists('server/.gitignore') ? read('server/.gitignore') : '') : '';
    return exists('server/.dev.vars') && !/\.dev\.vars/.test(gi) ? ['server/.dev.vars 沒有被 .gitignore 排除'] : [];
  }],
  ['程式用到的美術圖名字都在繪圖清單裡、清單檔對得上實際圖檔', () => {
    const out = [];
    const doc = read('docs/GEMINI繪圖清單.md');
    const listed = new Set([...doc.matchAll(/`([a-z][a-z0-9_]*)`/g)].map(m => m[1]));
    const src = fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js')).map(f => [f, read('js/' + f)]);
    const used = new Map();
    for (const [f, s] of src) {
      for (const m of s.matchAll(/\b(?:(?:SX\.art|ART)\.(?:get|crop|drawFrame|has|img|url)|artOr|artSpr|drawFGArt|mkTex)\(\s*(?:ctx,\s*|c,\s*)?'([a-z0-9_]+)'\s*[,)]/g)) used.set(m[1], f);
      for (const m of s.matchAll(/\bu\('([a-z0-9_]+)'\)|\b(icon_[a-z0-9_]+)\s*:/g)) used.set(m[1] || m[2], f);
      if (/u\('rarity_'\s*\+/.test(s)) for (const k of ['common', 'rare', 'legend']) used.set('rarity_' + k, f);
      for (const tb of s.matchAll(/(?:SKY_ART|TRAIL_TEX)\s*=\s*\{([^}]*)\}/g)) for (const m of tb[1].matchAll(/'([a-z0-9_]+)'/g)) used.set(m[1], f);
    }
    // 用變數組出來的名字：寵物走路圖、寵物大頭照、寶物（id 就是檔名）
    const all = src.map(x => x[1]).join('\n');
    for (const suf of ['walk', 'face']) if (new RegExp(`'pet_'\\s*\\+\\s*id\\s*\\+\\s*'_${suf}'`).test(all)) for (const id of PID) used.set(`pet_${id}_${suf}`, '寵物');
    if (/SX\.art\.img\(tr\.id/.test(all)) for (const id of TID) used.set(id, '寶物');
    if (/'face_'\s*\+/.test(all)) for (const k of ['happy', 'ok', 'tired', 'cold', 'sleep']) used.set('face_' + k, 'hud.js');
    const EID = new Set(SX.ENCOUNTERS.map(e => e.id));
    for (const n of listed) if (/^enc_./.test(n) &&!EID.has(n.slice(4))) out.push(`繪圖清單的「${n}」對不到任何奇遇（data.js 沒有 ${n.slice(4)}）：畫了也不會出現，請改成 enc_ 加上存在的奇遇代號`);
    for (const [n, f] of used) if (!listed.has(n)) out.push(`${f} 用到美術圖「${n}」，但 docs/GEMINI繪圖清單.md 沒有這個檔名：使用者照清單畫，這張永遠不會出現。請改成清單上的名字，或把它加進清單`);
    if (!exists('art/manifest.json')) return out.concat(['缺 art/manifest.json：請執行 art/process.ps1 產生']);
    let man; try { man = JSON.parse(read('art/manifest.json')); } catch (e) { return out.concat(['art/manifest.json 不是正確的 JSON：請重跑 art/process.ps1']); }
    const files = new Set(man.map(x => x.file));
    for (const f of files) if (!exists('art/' + f)) out.push(`art/manifest.json 列了 ${f}，但檔案不存在：請重跑 art/process.ps1`);
    for (const f of fs.readdirSync(path.join(ROOT, 'art')).filter(f => /\.(png|jpg|webp)$/.test(f))) if (!files.has(f)) out.push(`art/${f} 沒列在 art/manifest.json，遊戲讀不到：請重跑 art/process.ps1`);
    return out;
  }],
  ['美術圖不會讓手機下載太久（單張 ≤ 400 KB、全部 ≤ 12 MB）', () => {
    // 遊戲一開就會把 art/manifest.json 列的圖全部下載；原圖直接存 png 曾經 44 張就 75 MB
    // 只算開遊戲時就要下載的圖；manifest 標 lazy 的大插圖（奇遇、登頂）是跳出卡片時才下載
    const out = []; let sum = 0; const lazy = new Set(exists('art/manifest.json') ? JSON.parse(read('art/manifest.json')).filter(e => e.lazy).map(e => e.file) : []);
    for (const f of fs.readdirSync(path.join(ROOT, 'art')).filter(f => /\.(png|jpg|webp)$/.test(f))) {
      const kb = fs.statSync(path.join(ROOT, 'art', f)).size / 1024; if (!lazy.has(f)) sum += kb;
      if (kb > 400) out.push(`art/${f} 有 ${Math.round(kb)} KB：請用 art/process.ps1 處理（透明圖存 webp、尺寸以手機為準），不要直接放原圖`);
    }
    if (sum > 12 * 1024) out.push(`art 資料夾的圖加起來 ${(sum / 1024).toFixed(1)} MB，手機第一次打開要下載太久：請調低 art/process.ps1 的尺寸上限或畫質`);
    return out;
  }],
  ['立體地圖跟真實位置對齊過（圖換了就要重新對齊）', () => {
    // 山的木牌位置靠 tools/mapfit.js 算出的 fit 換算；圖換了沒重算，木牌會插在海上或別座山
    if (!exists('art/manifest.json')) return [];
    const man = JSON.parse(read('art/manifest.json')), out = [];
    for (const e of man.filter(e => SX.REGIONS.some(R => e.file.replace(/\.\w+$/, '') === 'map_' + R.id))) {   // 只有區域立體地圖要對齊（map_pin 這類是小圖）
      if (!e.fit) out.push(`${e.file} 沒有對齊資料：請執行 node tools/mapfit.js（art/process.ps1 會自動跑）`);
      else if (e.fit.v !== e.v) out.push(`${e.file} 換過圖，但對齊資料還是舊圖的：請執行 node tools/mapfit.js`);
      else if (e.fit.score < 0.8) out.push(`${e.file} 跟真實海岸線只重疊 ${(e.fit.score * 100).toFixed(0)}%：地圖畫得跟台灣形狀差太多，山會放錯位置，請重畫這張地圖`);
    }
    return out;
  }],
  ['玩家畫面沒有開發者字樣：測試服、版本號、試玩版、講遊戲開發進度的話都不出現', () => {
    // 曾經在設定頁最下面出現「v0.2・試玩版」、開發者選項的密碼框也直接露出來；以前分成兩條，2026-11-30 合成一條
    const out = [], files = ['index.html', ...fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js')).map(f => 'js/' + f)];
    { const html = read('index.html') + read('js/hud.js'); for (const w of ['測試服', 'TODO', 'debug', 'console.log', '版本說明']) if (html.includes(w)) out.push(`畫面相關檔案出現「${w}」`); }
    for (const f of files) {
      const lines = read(f).split('\n');
      lines.forEach((ln, k) => {
        const code = ln.replace(/\/\/.*$/, '').replace(/<!--.*?-->/g, '');   // 註解不算
        for (const w of ['試玩版', '測試版', '測試服', 'Beta', 'beta版']) if (code.includes(w)) out.push(`${f}:${k + 1} 出現「${w}」：玩家畫面不能有開發者字樣，請寫進 HANDOFF.md 的管理手冊`);
        if (/['"`>][^'"`<]*\bv\d+\.\d+/.test(code)) out.push(`${f}:${k + 1} 畫面文字裡有版本號：版本只記在管理手冊，不要顯示給玩家`);
        // 2026-11-22 文字總檢查：百岳帳寫「遊戲裡能爬 14 座」、卡片寫「遊戲裡還沒有 C 級的山，先用 B 級」「之後的更新會加進遊戲」、寵物寫「還在畫」，都是在講遊戲還沒做好
        const code2 = ln.replace(/\/\/[^\r\n]*/, '').replace(/<!--.*?-->/g, '');   // 檔案是 CRLF，上面那行的 .*$ 碰到 \r 不會去掉註解，這裡另外處理
        for (const w of ['遊戲裡能爬', '遊戲裡還能爬', '遊戲裡還沒有', '遊戲裡有這座', '遊戲裡可以爬', '之後開放', '之後會加', '之後的更新', '之後才會遇到', '還在畫', '先用 B 級', '先用 A 級', '真實世界要'])
          if (code2.includes(w)) out.push(`${f}:${k + 1} 出現「${w}」：這是在講遊戲本身的開發進度，玩家會出戲。改成玩家世界的說法（例如「敬請期待」「還沒解鎖」「爬過任一座 B 級以上的百岳就能挑戰」），不要提遊戲還沒做好`);
      });
    }
    const g = read('js/game.js'), at = g.indexOf('<h4>開發者選項</h4>');
    if (at >= 0 && !/devPeek/.test(g.slice(Math.max(0, at - 120), at))) out.push('game.js：設定頁的「開發者選項」要藏起來（平常不顯示，用隱藏手勢才出現）');
    return out;
  }],
  ['登山畫面：各種手機上登山客整個人都在畫面裡（狀態面板下面、底部選單上面）', () => {
    // 主人：鏡頭拉近時人被推到選單底下。鏡頭參數在 trail.js 的 HORF、FOOTF、HZ
    const src = read('js/trail.js'), num = k => { const m = src.match(new RegExp('\\b' + k + '\\s*=\\s*([\\d.]+)')); return m ? +m[1] : NaN; };
    const HORF = num('HORF'), FOOTF = num('FOOTF'), HZ = num('HZ'), out = [];
    if ([HORF, FOOTF, HZ].some(isNaN)) return ['trail.js 找不到 HORF / FOOTF / HZ：鏡頭參數要用這三個名字'];
    for (const [w, h] of [[375, 667], [375, 812], [390, 844], [430, 932]]) {
      const F = Math.min(w * 1.2, h * 0.62), foot = h * (HORF + FOOTF), head = foot - 1.76 * F / HZ;
      if (foot > h - 112) out.push(`${w}×${h}：登山客腳底在 ${Math.round(foot)}，會被底部選單擋住（要 ≤ ${h - 112}）：調小 FOOTF 或 HORF`);
      if (head < 150) out.push(`${w}×${h}：登山客頭頂在 ${Math.round(head)}，會被狀態面板擋住（要 ≥ 150）：調大 HZ（鏡頭退後）`);
    }
    return out;
  }],
  ['公開檔案（會進 GitHub）沒有使用者的名字或個人資料', () => {
    // 曾經把名字寫進程式註解和 audio/SOURCES.txt 推上 GitHub。不能出現的字放在 tools/private-words.txt（不進版控）
    if (!exists('tools/private-words.txt')) return [];
    const words = read('tools/private-words.txt').split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith('#'));
    let files; try { files = execFileSync('git', ['-c', 'core.quotepath=false', 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(   /* 中文檔名不跳脫成 \345… 引號，不然 exists() 找不到、整個檔案沒檢查到 */f => /\.(js|html|css|md|txt|json|sql|ps1|webmanifest)$/.test(f)); } catch (e) { return []; }
    const out = [];
    for (const f of files) { if (!exists(f)) continue; const s = read(f); for (const w of words) if (s.includes(w)) out.push(`${f} 出現「${w}」：這個檔案會公開在 GitHub，請改成不含個人資料的寫法`); }
    return out;
  }],
  ['季節限定的寶物和奇遇只在當季出現（資料對得上、程式有擋）', () => {
    // 季節限定是一年一輪的收集：只要有一條路沒經過季節判斷（漏篩的掉落池、任務獎勵、非季節奇遇送的寶物），季節寶物就會整年都拿得到
    const out = [], SS = SX.SEASONS || [], SID = new Set(SS.map(s => s.id)), md = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
    if (SID.size !== SS.length) out.push('SX.SEASONS 有重複的季節代號：每個季節代號只能出現一次');
    for (const s of SS) {
      if (!md.test(s.from) || !md.test(s.to)) out.push(`季節 ${s.id}：日期要寫成「月-日」兩位數（例如 '02-01'），現在是 ${s.from} 到 ${s.to}`);
      if (!s.mountains || !s.mountains.length) out.push(`季節 ${s.id}：沒有寫在哪幾座山（mountains），季節內容永遠不會出現`);
      (s.mountains || []).forEach(id => MID.has(id) || out.push(`季節 ${s.id}：沒有這座山 ${id}`));
      (s.time || []).forEach(t => ['dawn', 'day', 'dusk', 'night'].includes(t) || out.push(`季節 ${s.id}：時段 ${t} 不存在（只有 dawn / day / dusk / night）`));
      if (!SX.TREASURES.some(t => t.season === s.id)) out.push(`季節 ${s.id}：沒有任何季節限定寶物，玩家在這個季節沒東西可收集：請在 SX.TREASURES 加一件 season:'${s.id}' 的寶物`);
    }
    const seasonal = new Map(SX.TREASURES.filter(t => t.season).map(t => [t.id, t.season]));
    for (const t of SX.TREASURES.filter(t => t.season)) {
      const s = SX.SEASON && SX.SEASON[t.season];
      if (!s) { out.push(`寶物 ${t.id}：沒有這個季節 ${t.season}`); continue; }
      if (t.drop !== 'any') t.drop.forEach(id => s.mountains.includes(id) || out.push(`寶物 ${t.id}：${SX.M[id] ? SX.M[id].name : id} 不在「${s.name}」的山裡，永遠掉不出來：drop 只能寫季節裡的山，或寫 'any'`));
    }
    for (const e of SX.ENCOUNTERS) {
      if (e.season && !(SX.SEASON && SX.SEASON[e.season])) out.push(`奇遇 ${e.id}：沒有這個季節 ${e.season}`);
      (e.choices || []).forEach(c => { const ts = seasonal.get(c.effect.item); if (ts && ts !== e.season) out.push(`奇遇 ${e.id} 會送季節限定寶物 ${c.effect.item}，但這個奇遇不是「${ts}」季節的，等於整年都拿得到：請把奇遇設成 season:'${ts}'，或改送一般寶物`); });
    }
    for (const q of SX.QUESTS) if (seasonal.has(q.reward.item)) out.push(`任務 ${q.id} 的獎勵是季節限定寶物 ${q.reward.item}，任務隨時能完成，等於繞過季節：請改成一般寶物`);
    const g = read('js/game.js'), body = name => { const i = g.indexOf('function ' + name + '('); return i < 0 ? '' : g.slice(i, g.indexOf('\n  }', i)); };
    // 奇遇挑選在 pickEncounterAt（日記補寫奇遇也走這裡）；pickEncounter 必須經過它
    for (const fn of ['rollTreasure', 'pickEncounterAt', 'giveReward']) if (!/season/.test(body(fn))) out.push(`game.js 的 ${fn} 沒有判斷季節（season）：季節限定的寶物或奇遇會整年出現，請在挑選的地方加上季節篩選`);
    if (!/pickEncounter\s*=\s*\(\)\s*=>\s*pickEncounterAt\(/.test(g)) out.push('game.js 的 pickEncounter 沒有經過 pickEncounterAt：奇遇挑選只能有一個地方，季節篩選才不會漏掉');
    return out;
  }],
  ['徽章每一級都拿得到、奇遇權重合理', () => {
    // 徽章資料在 data.js 的 SX.BADGES，數值由 game.js 的 badgeValue 算：stat 沒處理、門檻比總數還大、等級沒遞增，玩家就永遠拿不到那一級
    const out = [], g = read('js/game.js');
    const fn = (g.match(/function badgeValue\([\s\S]*?\n  \}/) || [''])[0];
    const TOTAL = { treasureKinds:SX.TREASURES.length, encKinds:SX.ENCOUNTERS.length, stamps:SX.MOUNTAINS.length };
    const T = (SX.BADGE_TIERS || []).length, seen = new Set();
    if (!Array.isArray(SX.BADGES) || !T) return ['data.js 沒有 SX.BADGES 或 SX.BADGE_TIERS：徽章資料只能放在 data.js'];
    for (const b of SX.BADGES) {
      const who = `徽章 ${b.id}「${b.name}」`;
      if (b.stat === 'groupPeaks') {   // 山群徽章：總數是這個山群有幾座山
        if (!(SX.GROUP && SX.GROUP[b.group])) { out.push(`${who}：stat 是 groupPeaks 但 group「${b.group}」不是 SX.GROUPS 裡的山群，進度永遠是 0`); continue; }
        TOTAL.groupPeaks = SX.peaksOf(b.group).length;
      } else delete TOTAL.groupPeaks;
      if (seen.has(b.id)) out.push(`${who}：id 重複，存檔會互相蓋掉，請改成不同的 id`); seen.add(b.id);
      if (!b.name || !b.glyph || !b.unit) out.push(`${who}：少了 name、glyph 或 unit，畫面會缺字`);
      if (!fn.includes(`case '${b.stat}':`)) out.push(`${who}：game.js 的 badgeValue 沒處理 stat「${b.stat}」，進度永遠是 0。請在 badgeValue 加一個 case`);
      if (!Array.isArray(b.tiers) || !b.tiers.length || b.tiers.length > T) { out.push(`${who}：tiers 要有 1～${T} 個等級`); continue; }
      const nums = b.tiers.map(x => x === 'all' ? TOTAL[b.stat] : x);
      b.tiers.forEach((x, i) => {
        if (x === 'all' && (TOTAL[b.stat] == null || i !== b.tiers.length - 1)) out.push(`${who}：'all' 只能放在最後一級，而且只能用在寶物種類、奇遇種類、集印帳、山群徽章`);
        if (x !== 'all' && !(x > 0)) out.push(`${who}：第 ${i + 1} 級門檻「${x}」不是正數`);
        if (i && !(nums[i] > nums[i - 1])) out.push(`${who}：第 ${i + 1} 級門檻沒有比前一級大，等級會一起跳`);
        if (x !== 'all' && TOTAL[b.stat] != null && x > TOTAL[b.stat]) out.push(`${who}：第 ${i + 1} 級要 ${x}，但總共只有 ${TOTAL[b.stat]} 個，永遠拿不到。請改小或改成 'all'`);
      });
    }
    for (const e of SX.ENCOUNTERS) if (e.weight != null && !(e.weight > 0 && e.weight <= 1)) out.push(`奇遇 ${e.id}：weight ${e.weight} 要在 0～1 之間（一般奇遇是 1），不然不是永遠遇不到就是比一般還常見`);
    return out;
  }],
  ['山群：季節、奇遇、寶物掉落寫山群代號，程式判斷都經過 SX.groupOf', () => {
    // 合歡山拆成五座山（合歡群峰）：資料只寫山群代號 hehuan，程式用 SX.groupOf 把每座山對回山群；
    // 只要有一處直接比山的代號、或資料裡寫了群峰裡某座山的代號，那座山就會少了雪季、奇遇或寶物
    if (typeof SX.groupOf !== 'function' || !SX.GROUP) return ['data.js 沒有 SX.groupOf / SX.GROUP：山群的資料和判斷只能放在 data.js 一個地方'];
    const out = [], gid = SX.groupOf;
    for (const g of SX.GROUPS) {
      if (!SX.M[g.lead]) out.push(`山群 ${g.id}：主峰 lead「${g.lead}」不是 SX.MOUNTAINS 裡的山`);
      else if (SX.M[g.lead].group !== g.id) out.push(`山群 ${g.id}：主峰 ${SX.M[g.lead].name} 沒有寫 group:'${g.id}'`);
      if (SX.M[g.id] && SX.M[g.id].group !== g.id) out.push(`山群代號 ${g.id} 跟一座不在這個山群的山同名：地圖旗子和季節會對錯山，請換一個山群代號`);
    }
    for (const m of SX.MOUNTAINS) {
      if (m.group && !SX.GROUP[m.group]) out.push(`${m.name}：group「${m.group}」不在 SX.GROUPS 裡`);
      if (!m.theme) out.push(`${m.name}：沒有步道外觀 theme（不在山群裡的山要自己寫；山群裡的山會用主峰的）`);
    }
    const bad = (where, id) => { if (SX.M[id] && gid(id) !== id) out.push(`${where} 寫了 ${SX.M[id].name}（${id}），它在山群「${SX.GROUP[gid(id)].name}」裡：請改寫山群代號 '${gid(id)}'，山群裡每座山都會套用`); };
    SX.SEASONS.forEach(s => (s.mountains || []).forEach(id => bad(`季節 ${s.id}`, id)));
    SX.ENCOUNTERS.forEach(e => ((e.where || {}).mountains || []).forEach(id => bad(`奇遇 ${e.id}`, id)));
    SX.TREASURES.forEach(t => t.drop !== 'any' && t.drop.forEach(id => bad(`寶物 ${t.id}`, id)));
    for (const f of fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js') && f !== 'data.js'))
      for (const m of read('js/' + f).matchAll(/\b(mountains|drop)\.includes\(([^)]*)\)/g))
        if (!/^SX\.groupOf\(/.test(m[2].trim())) out.push(`${f}：${m[0]} 直接比山的代號，山群裡的其他山會漏掉：請寫成 ${m[1]}.includes(SX.groupOf(…))`);
    return out;
  }],
  ['百岳帳：100 座、排名不重複、分級對得上，遊戲裡的山連得到', () => {
    // 百岳資料只在 data.js 的 SX.BAIYUE_GROUPS 一份；遊戲裡的山用自己身上的 by（排名）連過去
    const out = [], B = SX.BAIYUE || [], G = SX.GRADES || {};
    if (B.length !== 100) out.push(`SX.BAIYUE 有 ${B.length} 座，台灣百岳要剛好 100 座`);
    for (let r = 1; r <= 100; r++) { const n = B.filter(p => p.rank === r).length; if (n !== 1) out.push(`百岳排名第 ${r} 名有 ${n} 座：每個排名只能有一座`); }
    for (const p of B) if (!G[p.grade]) out.push(`百岳 ${p.name}：分級「${p.grade}」不在 SX.GRADES（只有 ${Object.keys(G).join('、')}）`);
    for (const k in G) if (G[k].need && !G[G[k].need]) out.push(`分級 ${k}：need「${G[k].need}」不是存在的分級，永遠解不開`);
    const seen = {};
    for (const m of SX.MOUNTAINS.filter(m => m.by != null)) {
      const p = SX.BY && SX.BY[m.by];
      if (!p) { out.push(`${m.name}：by:${m.by} 不是百岳排名`); continue; }
      if (p.name !== m.name) out.push(`${m.name}：by:${m.by} 連到的是百岳「${p.name}」，名字對不上，請確認排名`);
      if (seen[m.by]) out.push(`${m.name} 和 ${seen[m.by]} 都連到百岳第 ${m.by} 名：一座百岳只能對到一座遊戲裡的山`);
      seen[m.by] = m.name;
    }
    return out;
  }],
  ['畫面不會越畫越卡：畫布濾鏡、常常讀像素的畫布只在 art.js 做一次存起來', () => {
    // 根本原因：每格設 ctx.filter（例如 hue-rotate、grayscale）在 iPhone 上要整塊重算，地圖一格多花 100 毫秒以上；
    // 用 willReadFrequently 開的畫布放在 CPU，每格拿來畫都要整張重傳。這兩種都要在 art.js 做一次、存成圖再畫（SX.art.filtered / drawFrame 的 fl 參數）
    const out = [];
    for (const f of fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js') && f !== 'art.js')) {
      const src = read('js/' + f);
      src.split('\n').forEach((line, i) => {
        if (/(?<!style)\.filter\s*=(?!=)/.test(line)) out.push(`js/${f} 第 ${i + 1} 行直接設畫布濾鏡：改用 SX.art.filtered(圖名, 濾鏡) 或 SX.art.drawFrame(..., fl)，第一次用到才做、之後重複用`);
        if (/willReadFrequently/.test(line)) out.push(`js/${f} 第 ${i + 1} 行用了 willReadFrequently：這種畫布每次畫到畫面上都要整張重傳，只有 art.js 處理圖片時可以用`);
      });
    }
    return out;
  }],
  ['只屬於山群裡某幾座山的奇遇、寶物（peaks）對得上，程式有判斷', () => {
    // 玉山群峰拆開後，「排雲山莊」「黑森林」這種只有某幾座山會經過的故事，不能寫山群代號（玉山前峰也會遇到）；
    // 改寫 where.peaks / 寶物的 peaks。peaks 寫錯山、或寶物的 peaks 不在 drop 的山群裡，就永遠遇不到、拿不到
    const out = [], g = read('js/game.js'), body = name => { const i = g.indexOf('function ' + name + '('); return i < 0 ? '' : g.slice(i, g.indexOf('\n  }', i)); };
    const chk = (who, peaks, groups) => {
      if (!Array.isArray(peaks) || !peaks.length) return out.push(`${who}：peaks 要是一串山的代號，不然等於哪裡都遇不到`);
      for (const id of peaks) {
        if (!MID.has(id)) out.push(`${who}：peaks 寫了不存在的山 ${id}`);
        else if (groups && !groups.includes(SX.groupOf(id))) out.push(`${who}：peaks 的 ${SX.M[id].name} 不在 ${groups.join('、')} 裡，兩個條件要同時符合，永遠不會出現：請把 drop / mountains 改成它的山群代號 '${SX.groupOf(id)}'`);
      }
    };
    for (const e of SX.ENCOUNTERS) if ((e.where || {}).peaks) chk(`奇遇 ${e.id}`, e.where.peaks, e.where.mountains);
    for (const t of SX.TREASURES) if (t.peaks) chk(`寶物 ${t.id}`, t.peaks, t.drop === 'any' ? null : t.drop);
    if (SX.ENCOUNTERS.some(e => (e.where || {}).peaks) && !/peaks/.test(body('pickEncounterAt'))) out.push('game.js 的 pickEncounterAt 沒有判斷 where.peaks：只屬於某座山的奇遇會跑到山群裡每一座山');
    if (SX.TREASURES.some(t => t.peaks) && !/peaks/.test(body('rollTreasure'))) out.push('game.js 的 rollTreasure 沒有判斷 peaks：只屬於某座山的寶物會在山群裡每一座山掉落');
    return out;
  }],
  ['百岳：每一級分級在遊戲裡都解得開，完百徽章門檻拿得到', () => {
    // 玉山東峰是 C+（官方要先爬過 C 級），但遊戲裡還沒有 C 級的山：要照 SX.gradeNeed 往下找一級，不然東峰永遠鎖住、玉山群峰徽章拿不滿
    const out = [], g = read('js/game.js');
    if (typeof SX.gradeNeed !== 'function') return ['data.js 沒有 SX.gradeNeed：百岳要先爬哪一級只能在 data.js 算一次'];
    if (!/SX\.gradeNeed\(/.test(g)) out.push('game.js 的解鎖判斷沒有用 SX.gradeNeed：遊戲裡沒有那一級的山時，玩家會永遠解不開');
    const have = new Set(SX.MOUNTAINS.map(m => SX.gradeOf(m.id)).filter(Boolean));
    for (const m of SX.MOUNTAINS) { const n = SX.gradeNeed(m.id); if (n && !have.has(n)) out.push(`${m.name}：要先爬 ${n} 級，但遊戲裡沒有 ${n} 級的百岳，永遠解不開`); }
    const nBy = SX.MOUNTAINS.filter(m => m.by != null).length;
    for (const b of SX.BADGES.filter(b => b.stat === 'baiyue')) b.tiers.forEach((x, i) => { if (x === 'all' || x > nBy) out.push(`徽章 ${b.id}「${b.name}」：第 ${i + 1} 級要 ${x} 座百岳，但遊戲裡只能爬 ${nBy} 座，永遠拿不到：等開放夠多百岳再加這一級`); });
    return out;
  }],
  ['新手前三天：入門級徽章第一次上山就拿得到、每日任務天天換、新手禮物和小目標不碰季節寶物', () => {
    // 試玩發現：前三天什麼都是灰的（57 枚徽章全灰、第一次領獎拿到重複的、第二天任務跟第一天一樣、稀有要等 7 天）
    const out = [], g = read('js/game.js'), body = name => { const i = g.indexOf('function ' + name + '('); return i < 0 ? '' : g.slice(i, g.indexOf('\n  }', i)); };
    const S = SX.BADGE_STARTER;
    if (!S || !S.name || !S.color) out.push('data.js 沒有 SX.BADGE_STARTER（入門級的名字和顏色）：入門級只能寫在這一個地方');
    // 第一次上山（推薦的第一座山走一趟、領一次每日獎勵）一定拿得到的量；寶物 3 種＝登頂紀念章＋第一次登頂禮物＋第一次每日獎勵
    const first = SX.MOUNTAINS.filter(m => m.diff <= 2 && !m.by).sort((a, b) => a.diff - b.diff || a.recMin - b.recMin)[0];
    const FIRST = { walked:first.dist / 1000, summits:1, rests:1, cairns:1, encKinds:1, treasureKinds:/summit\s*:\s*'稀有'/.test(g) && /daily\s*:\s*'普通'/.test(g) ? 3 : 1 };
    const starters = SX.BADGES.filter(b => b.starter != null);
    for (const b of starters) {
      const who = `徽章 ${b.id}「${b.name}」的入門級 ${b.starter}`, t0 = b.tiers[0] === 'all' ? Infinity : b.tiers[0];
      if (!(b.starter > 0)) out.push(`${who} 不是正數`);
      if (!(b.starter < t0)) out.push(`${who} 沒有比銅（${b.tiers[0]}）小：入門級要比銅低，不然等級會一起跳`);
      if (!(b.stat in FIRST)) out.push(`${who}：stat「${b.stat}」不保證第一次上山就拿得到（天氣、夜晚、集印這類看運氣）。入門級只能用在 ${Object.keys(FIRST).join('、')}`);
      else if (b.starter > FIRST[b.stat]) out.push(`${who} 太高：第一次上山（${first.name}走一趟）最多只有 ${FIRST[b.stat]}，請改小`);
    }
    if (starters.length < 4) out.push(`只有 ${starters.length} 個徽章有入門級：第一次上山後徽章頁幾乎全灰，至少要 4 個`);
    // 徽章的等級、計數只能經過 badgeLevels / badgeGot，直接數 b.tiers 會漏算入門級
    g.split('\n').forEach((line, i) => { if (/b\.tiers\b/.test(line) && !/const (tierGoal|badgeLevels)\b|^\s*\.concat\(b\.tiers\.map/.test(line)) out.push(`game.js 第 ${i + 1} 行直接用 b.tiers：徽章等級要用 badgeLevels(b)、拿到幾級用 badgeGot(b)，入門級才不會漏算`); });
    // 每日任務：每一種都有地方會完成；主任務至少 2 種、小任務兩組各至少 2 種（不用帳號就排得到），連續兩天才一定不一樣
    const pool = (g.match(/const DAILY_POOL = \[([\s\S]*?)\n  \];/) || [])[1];
    if (!pool) out.push('game.js 找不到 DAILY_POOL：每日任務只能寫在這一個地方');
    else {
      const defs = [...pool.matchAll(/\{ id:'(\w+)',([^}]*)\}/g)].map(m => ({ id:m[1], kind:(m[2].match(/kind:'(\w+)'/) || [])[1] || m[1], big:/big:true/.test(m[2]), grp:(m[2].match(/grp:(\d)/) || [])[1], need:/need:/.test(m[2]) }));
      const all = fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js')).map(f => read('js/' + f)).join('\n');
      for (const d of defs) if (!new RegExp(`daily\\('${d.kind}'`).test(all)) out.push(`每日任務 ${d.id}：程式裡沒有 daily('${d.kind}')，這個任務永遠完成不了`);
      if (defs.filter(d => d.big).length < 2) out.push('每日主任務（big）少於 2 種：每天都一樣');
      for (const k of ['0', '1']) if (defs.filter(d => d.grp === k && !d.need).length < 2) out.push(`每日小任務第 ${k} 組（grp:${k}）不用帳號就排得到的少於 2 種：那天會少一個任務`);
      if (!/n % 2/.test(body('dailyPick'))) out.push('dailyPick 沒有照單數日、雙數日輪流用兩組小任務：連續兩天的任務可能一模一樣');
    }
    if (!/season/.test(body('giftTreasure')) || !/peaks/.test(body('giftTreasure'))) out.push('game.js 的 giftTreasure 沒有排除季節限定（season）和只屬於某幾座山的（peaks）寶物：新手禮物會繞過季節和山的限制');
    if (!/const segRoll = mid => [^\n]*rollTreasure\(/.test(g)) out.push('小目標的寶物（segRoll）沒有經過 rollTreasure：季節、山的篩選會漏掉');
    return out;
  }],
  ['百岳的海拔、排名只有一個來源：遊戲裡的山不另外寫，排名照海拔高低', () => {
    // 2026-11-22：雪山在遊戲裡寫 3886、百岳帳寫 3884，排名第 5（應該第 2）；玉山東峰、北峰、南峰等用的是舊數字。
    // 根本原因：同一座山的海拔寫在兩個地方、排名用手寫。規則：海拔只寫在 SX.BAIYUE_GROUPS，排名由 data.js 照海拔算；
    // 遊戲裡的百岳寫 baiyue:true（名字跟百岳帳一樣），不能自己寫 alt 或 by
    const out = [], src = read('js/data.js').replace(/\r\n/g, '\n');
    for (const l of src.split('\n').filter(l => /^\s*\{ id:'\w+', name:'[^']+'/.test(l))) {
      const name = (l.match(/name:'([^']+)'/) || [])[1];
      if (/\bby:\s*\d/.test(l)) out.push(`${name}：data.js 手寫了 by（百岳排名）。改寫 baiyue:true，排名會照海拔自動算`);
      if (/baiyue:true/.test(l) && /\balt:\s*[\d.]/.test(l)) out.push(`${name}：寫了 baiyue:true 又自己寫 alt，海拔會有兩個數字。拿掉 alt，海拔從 SX.BAIYUE_GROUPS 拿`);
    }
    const BN = {}; (SX.BAIYUE || []).forEach(p => BN[p.name] = p);
    for (const m of SX.MOUNTAINS) {
      const p = BN[m.name];
      if (m.baiyue && !p) out.push(`${m.name}：寫了 baiyue:true，但百岳帳沒有這個名字（名字要一字不差）`);
      if (p && !m.baiyue) out.push(`${m.name} 是百岳，但沒寫 baiyue:true：海拔會跟百岳帳各寫一份`);
      if (p && m.baiyue && (m.alt !== p.alt || m.by !== p.rank)) out.push(`${m.name}：遊戲裡 ${m.alt} m・第 ${m.by} 名，百岳帳 ${p.alt} m・第 ${p.rank} 名，兩邊對不上`);
    }
    for (let r = 1; r < 100; r++) { const a = SX.BY && SX.BY[r], b = SX.BY && SX.BY[r + 1]; if (a && b && a.alt < b.alt) out.push(`百岳第 ${r} 名 ${a.name}（${a.alt} m）比第 ${r + 1} 名 ${b.name}（${b.alt} m）矮：排名要照海拔`); }
    return out;
  }],
  ['登山畫面：路旁東西的大小只寫在 trail.js 的 SCALE 尺寸表，比例對照登山客合理', () => {
    // 主人：長椅比人小很多、坐著的人蓋住三階。根本原因：每張圖的高度散在各處直接寫數字，沒有跟登山客 1.76 公尺對照過
    const src = read('js/trail.js'), out = [], m = src.match(/const SCALE = \{([\s\S]*?)\};/);
    if (!m) return ['trail.js 找不到 SCALE 尺寸表：路旁東西、登山客的高度都要寫在這一張表'];
    const S = {}; for (const x of m[1].matchAll(/(\w+):([\d.]+)/g)) S[x[1]] = +x[2];
    for (const x of src.matchAll(/artOr\('(\w+)',\s*([^,]+),/g)) if (!/^SCALE\.\w+$/.test(x[2].trim())) out.push(`trail.js 的 artOr('${x[1]}', ${x[2].trim()}) 直接寫數字：改成 SCALE 表裡的名字，大小才只有一個地方`);
    for (const x of src.matchAll(/drawFrame\(c, '(hiker_\w+)'[^;]*?,\s*([\w.\s*]+),\s*false/g)) if (!/SCALE\./.test(x[2])) out.push(`trail.js 畫 ${x[1]} 的高度直接寫數字：改用 SCALE.hero 這類名字`);
    const r = (k, a, b, why) => { if (!(S[k] >= a && S[k] <= b)) out.push(`SCALE.${k} = ${S[k]}：${why}（要在 ${a}～${b} 公尺）`); };
    r('hero', 1.6, 1.85, '登山客身高'); r('benchSeat', 0.4, 0.5, '長椅椅面高度'); r('bench', 0.85, 1.1, '長椅含椅背高度');
    for (const k of ['rock', 'sign', 'rail']) r(k, 0.9, 1.3, '石頭、路標、欄杆約 1.1 公尺');
    for (const k of ['pine', 'broad', 'bigtree', 'sakura']) if (!(S[k] >= (S.hero || 1.76) * 2.5)) out.push(`SCALE.${k} = ${S[k]}：樹要比人高很多（至少登山客的 2.5 倍）`);
    if (!/RAIL_H = SCALE\.rail/.test(src)) out.push('trail.js 的欄杆高度 RAIL_H 要用 SCALE.rail');
    return out;
  }],
  ['手機文字排版：段落不用 text-wrap pretty／balance（iPhone 會還沒到右邊就換行）', () => {
    // 根本原因：Safari 的 text-wrap:pretty／balance 會整段重新分配，行尾提早換行，看起來像排版壞掉。
    // 只有一兩行的短提示（toast、願望紙署名）可以用 balance；段落一律用預設換行
    const out = [], ok = l => /\.toast\b|\.noteP small/.test(l);
    for (const f of ['css/style.css', 'js/game.js', 'js/social.js', 'js/plaza.js', 'js/hud.js']) {
      read(f).split('\n').forEach((l, i) => {
        if (/text-wrap\s*:\s*pretty/.test(l)) out.push(f + ' 第 ' + (i + 1) + ' 行用了 text-wrap:pretty：iPhone 上整段會提早換行，請拿掉');
        else if (/text-wrap\s*:\s*balance/.test(l) && !ok(l)) out.push(f + ' 第 ' + (i + 1) + ' 行用了 text-wrap:balance：只准用在 toast、願望紙署名這種一兩行的短字，段落請拿掉');
      });
    }
    return out;
  }],
  ['雪季入山管制：C+ 的山雪季要三人以上組隊，規則只在 SX.permitNeed，卡片和出發都經過它', () => {
    // 2026-11-22 主人同意：照真實入山申請，雪季 C+ 路線要三人以上。根本原因防範：卡片寫「可以出發」、按下去卻被擋（或反過來），
    // 是因為規則寫在兩個地方。規則：只有 data.js 的 SX.permitNeed 判斷；game.js 只在 permitBlock 呼叫它，showRoute 和 startClimb 都經過 permitBlock
    const out = [], g = read('js/game.js'), body = name => { const i = g.indexOf('function ' + name + '('); return i < 0 ? '' : g.slice(i, g.indexOf('\n  }\n', i)); };
    if (typeof SX.permitNeed !== 'function') return ['data.js 沒有 SX.permitNeed(id, date)：入山管制只能寫在這一個地方'];
    const tw = s => new Date(s + 'T12:00:00+08:00'), snow = SX.SEASON.snow;
    if (!snow) return ['data.js 的 SX.SEASONS 沒有 snow（雪季）'];
    for (const m of SX.MOUNTAINS) {
      const cp = SX.gradeOf(m.id) === 'C+', inSnow = snow.mountains.includes(SX.groupOf(m.id));
      const jan = SX.permitNeed(m.id, tw('2027-01-15')), feb = SX.permitNeed(m.id, tw('2027-02-28')), mar = SX.permitNeed(m.id, tw('2027-03-01')), jul = SX.permitNeed(m.id, tw('2027-07-15'));
      if (cp && inSnow && !(jan && jan.minParty === 3 && feb && feb.minParty === 3)) out.push(`${m.name}（C+）雪季要三人以上組隊，SX.permitNeed 在 1/15、2/28 回的是 ${JSON.stringify(jan)}、${JSON.stringify(feb)}：C+ 的 snowParty 要是 3`);
      if (cp && inSnow && jan && !/三人以上/.test(jan.reason)) out.push(`${m.name}：管制說明「${jan.reason}」沒寫「三人以上」，玩家看不懂要幾個人`);
      if ((!cp || !inSnow) && jan) out.push(`${m.name} 不是雪季裡的 C+ 山，SX.permitNeed 卻擋它：非 C+ 的山不受雪季管制`);
      if (mar || jul) out.push(`${m.name}：雪季外（3/1、7/15）SX.permitNeed 還在擋，雪季結束就要解除`);
    }
    const pb = (g.match(/const permitBlock = [^\n]*/) || [''])[0];
    if (!pb) out.push('game.js 沒有 permitBlock：卡片和出發要共用同一個判斷');
    else {
      if (!/SX\.permitNeed\(/.test(pb)) out.push('game.js 的 permitBlock 沒有呼叫 SX.permitNeed：規則要從 data.js 來');
      if (!/onTrail\(\) === id\) return null/.test(pb)) out.push('game.js 的 permitBlock 要先放行「已經在路上的那座」（onTrail() === id）：只在出發時檢查，季節結束或隊友離開不能把人困在山上');
    }
    if ((g.match(/SX\.permitNeed\(/g) || []).length !== 1) out.push('game.js 有不只一處直接呼叫 SX.permitNeed：只能在 permitBlock 裡呼叫，其他地方用 permitBlock(id)');
    if (/snowParty|三人以上/.test(g.replace(/^\s*\/\/.*$/gm, ''))) out.push('game.js 自己寫了 snowParty 或「三人以上」：人數和說明只能從 SX.permitNeed 拿');
    if (!/permitBlock\(id\)/.test(body('showRoute'))) out.push('showRoute（山的卡片）沒有經過 permitBlock(id)：卡片會顯示可以出發，按下去卻被擋');
    const sc = body('startClimb');
    if (!/permitBlock\(id\)/.test(sc)) out.push('startClimb 沒有經過 permitBlock(id)：從好友分頁「出發」或接受邀請時會繞過雪季管制');
    else if (!/!force && permitBlock\(id\)/.test(sc)) out.push('startClimb 的 permitBlock 要寫成 !force && permitBlock(id)：開發者的 startClimb(id, true) 要能直接出發測試');
    return out;
  }],
  ['美術圖只在換圖時才重新下載：manifest 的 v 是檔案內容指紋，美術快取跟程式快取分開', () => {
    // 根本原因：v 原本是檔案修改時間，process.ps1 每跑一次全部檔案時間都變、網址全變；
    // sw.js 又把圖和程式放同一個快取，每次改版整包刪掉。兩個一起造成玩家每次改版都重新下載全部美術圖
    const out = [], crypto = require('crypto');
    if (exists('art/manifest.json')) for (const e of JSON.parse(read('art/manifest.json'))) {
      if (!exists('art/' + e.file)) continue;   // 檔案不存在由另一條規則報
      const h = crypto.createHash('sha1').update(fs.readFileSync(path.join(ROOT, 'art', e.file))).digest('hex').slice(0, 8);
      if (e.v !== h) out.push(`art/manifest.json 的 ${e.file} v=${e.v}，不是檔案內容指紋（應該是 ${h}）：請重跑 art/process.ps1（v 用 SHA-1 前 8 碼，圖沒換網址就不變）`);
    }
    if (exists('art/process.ps1') && !/Get-FileHash -Algorithm SHA1/.test(read('art/process.ps1'))) out.push('art/process.ps1 的 manifest v 要用 Get-FileHash -Algorithm SHA1 算檔案指紋，不能用修改時間');
    const sw = read('sw.js'), art = (sw.match(/const ART_CACHE = '([^']+)'/) || [])[1];
    if (!art) out.push("sw.js 要有固定名字的美術快取 const ART_CACHE = '...'：圖和聲音不能跟程式放同一個會隨版本清掉的快取");
    else {
      if (/v\d/.test(art) || art === (sw.match(/const CACHE = '([^']+)'/) || [])[1]) out.push(`sw.js 的 ART_CACHE（${art}）名字不能帶版本號、不能跟 CACHE 一樣：改版時才不會被清掉`);
      if (!/k !== CACHE && k !== ART_CACHE/.test(sw)) out.push('sw.js 改版清快取時要留下 ART_CACHE（filter 寫 k !== CACHE && k !== ART_CACHE）');
      if (!/isArt\(u\)\)\s*\{\s*e\.respondWith\(caches\.open\(ART_CACHE\)/.test(sw)) out.push('sw.js 的 art/、audio/ 要存進 caches.open(ART_CACHE)，不能放進程式快取 CACHE');
    }
    return out;
  }],
  ['自動畫質每一級都真的比上一級省：解析度不會往上跳、最低一級在 1 倍以下，每一級至少少畫一樣東西', () => {
    // 根本原因：以前第 2～5 級解析度都是 1.25 倍，手機卡在顯示卡畫圖（不是程式跑太久）時一路降級也沒變快，看起來像卡在某一級
    const s = read('js/trail.js'), q = s.match(/const QUAL = \{([\s\S]*?)\n\};/);
    if (!q) return ['trail.js 找不到 const QUAL = { … };：自動畫質的各級設定要寫在這一張表'];
    const arr = k => { const m = q[1].match(new RegExp('\\b' + k + ':\\[([^\\]]*)\\]')); return m ? m[1].split(',').map(Number) : null; };
    const dpr = arr('dpr'), out = [], keys = ['plant', 'turf', 'light'], L = keys.map(arr);
    if (!dpr) return ['QUAL 裡找不到 dpr:[…]：每一級的解析度要寫在 QUAL.dpr'];
    L.forEach((a, i) => { if (!a || a.length !== dpr.length) out.push(`QUAL.${keys[i]} 的級數要跟 QUAL.dpr 一樣多（${dpr.length} 級）`); });
    if (out.length) return out;
    for (let i = 1; i < dpr.length; i++) {
      if (dpr[i] > dpr[i - 1]) out.push(`QUAL.dpr 第 ${i} 級（${dpr[i]}）比第 ${i - 1} 級高：降級時解析度不能變高`);
      if (dpr[i] === dpr[i - 1] && L.every(a => a[i] <= a[i - 1])) out.push(`QUAL 第 ${i} 級跟第 ${i - 1} 級一模一樣：降到這一級完全沒有比較省，要嘛降解析度、要嘛多省一樣東西（plant／turf／light）`);
    }
    if (dpr[dpr.length - 1] > 1) out.push(`QUAL.dpr 最低一級是 ${dpr[dpr.length - 1]} 倍：慢的手機卡在顯示卡畫圖時，最低一級要降到 1 倍以下才會真的變快`);
    return out;
  }],
  ['登山客每一張走路圖都在高度表 GAIT_H 裡：換圖時人不會忽大忽小', () => {
    // 根本原因：各張走路圖「帽頂到鞋底」佔整格的比例不一定一樣，沒量過就拿來換，爬階梯、累了、轉彎時人會突然變大變小
    const s = read('js/trail.js'), t = s.match(/const GAIT_H = \{([^}]*)\}/);
    if (!t) return ['trail.js 找不到 const GAIT_H = { … }：自己這個登山客的每張走路圖要在這張表寫高度修正（量帽頂到鞋底，以 hiker_walk8 為 1）'];
    const keys = new Set([...t[1].matchAll(/(hiker_\w+)\s*:/g)].map(m => m[1]));
    const body = [/function gaitSheet\(\)\{[\s\S]*?\n\}/, /const RAIN_OF = \{[^}]*\}/].map(r => (s.match(r) || [''])[0]).join('\n');
    const used = new Set([...body.matchAll(/'(hiker_\w*(?:walk|stairs)8)'/g)].map(m => m[1]));
    return [...used].filter(id => !keys.has(id)).map(id => `gaitSheet／RAIN_OF 用到 ${id}，但 GAIT_H 沒有它：量一下這張圖帽頂到鞋底佔整格多高，換算成跟 hiker_walk8 一樣高的倍數，加進 GAIT_H`);
  }],
  ['登山畫面的 WebGL 畫筆：trail.js 只用 gl2d.js 做得出來的畫法，而且一定能退回 Canvas 2D', () => {
    // 2026-11-22 效能方案 B：登山畫面改用 js/gl2d.js（長得像 Canvas 2D 的 WebGL 畫筆）。根本原因防範：
    // trail.js 主畫面 ctx 用了 gl2d 沒做的方法，WebGL 時那一層會整個消失（或報錯）；沒有備援的話舊手機、顯示卡掉了會整片黑
    if (!exists('js/gl2d.js')) return ['找不到 js/gl2d.js：登山畫面的 WebGL 畫筆'];
    const g = read('js/gl2d.js'), t = read('js/trail.js'), html = read('index.html'), out = [];
    const api = (g.match(/const API = \[([\s\S]*?)\];/) || [])[1];
    if (!api) return ['js/gl2d.js 找不到 const API = [ … ]：gl2d 做得出來的畫法要列在這張表'];
    const ok = new Set([...api.matchAll(/'(\w+)'/g)].map(m => m[1]));
    const used = new Set([...t.replace(/\/\/[^\n]*/g, '').matchAll(/\bctx\.(\w+)/g)].map(m => m[1]));
    for (const k of used) if (!ok.has(k)) out.push(`trail.js 用了 ctx.${k}，但 js/gl2d.js 沒有做（不在 API 表）：WebGL 時這一筆會畫不出來。請在 gl2d.js 做出來並加進 API 表，或改成先畫在小的 2D 畫布（on2D）再貼上`);
    for (const k of ok) if (!new RegExp('P\\.' + k + '\\s*=|this\\.' + k + '\\s*=').test(g)) out.push(`js/gl2d.js 的 API 表列了 ${k}，但沒有實作（找不到 P.${k} = 或 this.${k} =）`);
    const iG = html.indexOf('js/gl2d.js'), iT = html.indexOf('js/trail.js');
    if (iG < 0 || iG > iT) out.push('index.html 要在 trail.js 之前載入 js/gl2d.js');
    if (/<script[^>]+src="(https?:)?\/\//.test(html) || /https?:\/\//.test(g.replace(/\/\/[^\n]*/g, ''))) out.push('不能從外部網址載入程式（離線也要能玩）：用到的程式庫請放進 js/');
    if (!/SX\.gl2d\.create\(/.test(t) || !/getContext\('2d'\)/.test(t) || !/function useGL\(/.test(t)) out.push('trail.js 要先試 SX.gl2d.create，失敗（回 null）時用 getContext(\'2d\')；換畫筆只能經過 useGL');
    if (!/webglcontextlost[\s\S]{0,80}preventDefault/.test(g) || !/webglcontextrestored/.test(g)) out.push('js/gl2d.js 要處理 webglcontextlost（preventDefault，trail.js 換回 Canvas 2D）和 webglcontextrestored（重建後換回 WebGL）');
    if (!/catch \(e\) \{ return null; \}/.test(g)) out.push('js/gl2d.js 的 create 要包 try/catch，建立失敗回 null（trail.js 才會用 Canvas 2D）');
    return out;
  }],
  ['介面動態效果只寫在 js/motion.js：只動位移和透明度、播完自己收掉、有「減少動態」版本', () => {
    // 2026-11-22 介面動態效果：漣漪、星星、彩紙原本散在 game.js 各自用 setTimeout 收掉，吐司在 game.js 和 social.js 各寫一份。
    // 根本原因防範：效果只寫在 js/motion.js 一個地方；樣式在 style.css「動態效果」段落，只准動 transform／opacity（動寬高、陰影、濾鏡手機每格都要重排重畫）
    const out = [];
    if (!exists('js/motion.js')) return ['找不到 js/motion.js：介面動態效果要集中在這個檔案'];
    const mo = read('js/motion.js'), html = read('index.html'), css = read('css/style.css');
    const iM = html.indexOf('js/motion.js');
    if (iM < 0 || ['js/game.js', 'js/social.js'].some(f => html.indexOf(f) < iM)) out.push('index.html 要在 game.js、social.js 之前載入 js/motion.js');
    if (!/prefers-reduced-motion/.test(mo)) out.push('js/motion.js 沒有判斷 prefers-reduced-motion：手機設定「減少動態」時要只留淡入淡出');
    if (/setTimeout\([^;]*\.remove\(\)/.test(mo)) out.push('js/motion.js 用 setTimeout 收掉特效：改成監聽 animationend／animationcancel（temp）或 Web Animations 的 finished');
    for (const f of fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js') && f !== 'motion.js')) {
      read('js/' + f).split('\n').forEach((l, i) => {
        const code = l.replace(/\/\/[^\r\n]*/, '');
        if (/setTimeout\([^;]*\.remove\(\)/.test(code)) out.push(`js/${f} 第 ${i + 1} 行用 setTimeout 把畫面上的東西拿掉：特效請用 js/motion.js（播完自己收掉）`);
        if (/className\s*=\s*['"`](spark|rip|likeHeart|likeDot|confetti|pt)\b/.test(code)) out.push(`js/${f} 第 ${i + 1} 行自己做特效粒子：請改用 SX.motion 的 sparks／like／petals／burst`);
        if (/toast['"]\)[^;]*classList\.(add|remove)\(/.test(code)) out.push(`js/${f} 第 ${i + 1} 行直接開關吐司：吐司只能經過 SX.motion.toast（只有一份）`);
      });
    }
    const a = css.indexOf('/* ───── 動態效果'), b = css.indexOf('/* ───────── 山友大廳');
    if (a < 0 || b < a) return out.concat(['css/style.css 找不到「動態效果」段落（到「山友大廳」之前）：動態樣式要放在這一段']);
    const blk = css.slice(a, b);
    if (!/@media \(prefers-reduced-motion:reduce\)/.test(blk)) out.push('style.css 動態效果段落沒有 @media (prefers-reduced-motion:reduce)：減少動態時要只淡入淡出');
    for (const m of blk.matchAll(/@keyframes (\w+)\{((?:[^{}]*\{[^{}]*\})*)\}/g)) {
      if (m[1] === 'reveal') continue;   // 出發時的圓形展開（clip-path）是原本就有、只在切畫面時播一次
      const props = [...m[2].matchAll(/([a-z-]+)\s*:/g)].map(x => x[1]).filter(p => p !== 'transform' && p !== 'opacity');
      if (props.length) out.push(`style.css 動態效果的 @keyframes ${m[1]} 動到 ${[...new Set(props)].join('、')}：只准動 transform 和 opacity`);
    }
    for (const m of blk.matchAll(/transition:([^;}]*)/g)) for (const part of m[1].split(','))
      if (!/^\s*(transform|opacity|none)\b/.test(part)) out.push(`style.css 動態效果的 transition「${part.trim()}」：只准轉場 transform 和 opacity`);
    if (/transition:\s*all\b/.test(css)) out.push('style.css 有 transition:all：會連寬高、陰影一起轉場，請寫清楚只轉 transform／opacity');
    return out;
  }],
  ['登山畫面的路寬只有一個來源：畫路面、階梯、草地、路旁東西都讀每段的 rwAt／rwF，不直接用標準路寬 RW', () => {
    // 2026-11-22 路寬跟著地形變（緩坡草地寬、貼著石頭窄）：路寬原本是一個常數 RW，散在路面、階梯、土坎、草叢、路旁植物、欄杆好幾十個地方
    // 根本原因防範：只要有一個地方還用 RW，那一層就會跟路面錯開（草叢蓋進路面、欄杆站在路中間、路邊出現一條縫）
    const s = read('js/trail.js'), out = [];
    if (!/function rwAt\(i\)/.test(s) || !/function rwF\(i, f\)/.test(s)) return ['trail.js 找不到 rwAt(i)／rwF(i, f)：每段的路半寬要從這裡讀'];
    const fn = name => { const i = s.indexOf('function ' + name + '('); if (i < 0) return ''; const j = s.indexOf('\nfunction ', i + 10); return s.slice(i, j < 0 ? undefined : j); };
    for (const name of ['drawWorld', 'drawTurf', 'terrH', 'drawBend', 'drawProp', 'stoneEdges', 'edgeLeaves', 'root', 'bankDetail', 'groundLight', 'drawRail', 'railArt', 'roadPathFn']) {
      const b = fn(name); if (!b) continue;
      b.split('\n').forEach((l, k) => { if (/\bRW\b/.test(l.replace(/-\s*RW\b/g, ''))) out.push(`trail.js 的 ${name} 第 ${k + 1} 行直接用 RW 當路寬：改用 rwAt(i)／rwF(i, f)（只有「- RW」換算成跟標準路寬差多少可以）`); });
    }
    if (/RAIL_D\s*=\s*RW/.test(s)) out.push('trail.js 的欄杆距離 RAIL_D 寫死成 RW + 幾公尺：改用 railD(i)（跟著每段路寬）');
    // 2026-11-23 路一邊變窄（草皮只從左邊或右邊吃進來）：兩邊路緣 = 路中心 ± 半寬，路中心挪多少只存在 coA、只從 coAt／coF 讀，
    // 而且只在 S.render 算路中心 pC 的那一行加一次；所有畫路面、階梯、路緣、草地、路旁東西、欄杆、隊友的都是從 pC 量，自動跟著兩邊的路緣走
    if (!/function coAt\(i\)/.test(s) || !/function coF\(i, f\)/.test(s)) out.push('trail.js 找不到 coAt(i)／coF(i, f)：路中心往旁邊挪多少（草皮從一邊吃進來）要從這裡讀');
    const strip = x => x.replace(/\/\/[^\n]*/g, '');
    const own = new Set(['rwAt', 'rwF', 'coAt', 'coF', 'buildWidth', 'buildSqueeze']);
    const SL = strip(s).split('\n');
    SL.forEach((l, k) => {
      if (!/\b(rwA|coA)\s*\[/.test(l)) return;
      let f = null; for (let q = k; q >= 0 && !f; q--) { const m = SL[q].match(/^function (\w+)\(/); if (m) f = m[1]; }
      if (!own.has(f)) out.push(`trail.js 第 ${k + 1} 行（${f || '最外層'}）直接讀寫 rwA／coA 陣列：路寬、路中心只能在 buildWidth／buildSqueeze 算、其他地方一律用 rwAt／rwF／coAt／coF`);
    });
    const r = (s.match(/S\.render = function[\s\S]*?\n\};/) || [''])[0];
    const pcl = r.split('\n').filter(l => /pC\[j\] = /.test(l));
    if (pcl.length !== 1 || !/pC\[j\] = x \+ coAt\(b \+ j\)/.test(pcl[0])) out.push('trail.js 的 S.render：路中心 pC[j] 要在同一行加上 coAt(b + j)（只加這一次），路一邊變窄時路面、草地、路旁東西才會一起跟著挪');
    if (!/camX = [^\n]*- SQ_HERO \* coF\(b \+ jhG, fhG\)/.test(r)) out.push('trail.js 的 S.render：鏡頭 camX 要扣掉 SQ_HERO × coF(b + jhG, fhG)：登山客走在剩下的路中間、畫面上只微微讓開（不扣的話鏡頭整個跟過去，人不會動；全扣的話人左右晃太多）');
    if ((s.match(/coAt\(|coF\(/g) || []).length > 0 && /hero\.(sx|X)\s*[+-]=\s*[^\n]*co(At|F)\(/.test(s)) out.push('trail.js 另外把 coAt 加在登山客位置上：登山客已經從 pC 跟著路中心走，再加一次會走到路外面');
    return out;
  }],
  ['一段階梯分成幾階只算在 stepsOf：登山客踩階梯的節奏、畫出來的階梯、石階邊的草和落葉一樣多階', () => {
    // 2026-11-22 石階邊長草、落葉：草要長在每一階的接縫，階數如果各算各的，草會長在立面中間、腳也會踩不到畫出來的踏面
    const s = read('js/trail.js'), out = [];
    if (!/function stepsOf\(rise\)/.test(s)) return ['trail.js 找不到 function stepsOf(rise)：一段階梯分幾階要只算在這裡'];
    s.split('\n').forEach((l, k) => { if (/\/\s*STEP_H\b/.test(l) && !/function stepsOf\(/.test(l)) out.push(`trail.js 第 ${k + 1} 行自己用 STEP_H 算階數：改叫 stepsOf(rise)，階梯的畫法、腳步、草才會對齊`); });
    return out;
  }],
  ['手寫字型自己放：不連 Google 字型，玩家看得到的字都收進 fonts/ 的字型檔', () => {
    // 2026-11-23 字型原本從 Google Fonts 載入：每次開遊戲都連 Google、離線時字型變回系統字（sw.js 不快取別的網站的檔案）。
    // 改成 tools/fonts.js 只下載遊戲用到的字、存在 fonts/；掃字的程式只寫在 tools/fonts.js 一個地方，這裡直接借用
    const out = [];
    const files = ['index.html', 'sw.js', 'manifest.webmanifest'].concat(fs.readdirSync(path.join(ROOT, 'css')).map(f => 'css/' + f), fs.readdirSync(path.join(ROOT, 'js')).map(f => 'js/' + f)).filter(exists);
    for (const f of files) if (/fonts\.(googleapis|gstatic)\.com/.test(read(f))) out.push(`${f} 還連到 Google 字型（fonts.googleapis.com／fonts.gstatic.com）：字型要從自己的 css/fonts.css 載入，拿掉這個連結`);
    if (!exists('tools/fonts.js')) return out.concat(['找不到 tools/fonts.js：從主專案的 tools/ 複製過來（它不進版控）']);
    const F = require(path.join(ROOT, 'tools/fonts.js'));
    if (!/href="css\/fonts\.css(\?[^"]*)?"/.test(read('index.html'))) out.push('index.html 沒有載入 css/fonts.css：手寫字型的 @font-face 都在那裡');
    for (const m of (exists(F.FONTS_CSS) ? read(F.FONTS_CSS) : '').matchAll(/url\(\.\.\/([^)]+)\)/g)) if (!exists(m[1])) out.push(`${F.FONTS_CSS} 用到的 ${m[1]} 不存在：跑 node tools/fonts.js 重新下載`);
    for (const [fam, miss] of Object.entries(F.missingChars())) if (miss.length) out.push(`字型 ${fam} 少了 ${miss.length} 個玩家看得到的字（${miss.slice(0, 30).join('')}${miss.length > 30 ? '…' : ''}）：加了新文字以後沒重新產生字型檔，這些字會變成系統字。跑 node tools/fonts.js`);
    return out;
  }],
  ['登山畫面的光線參數只在 js/look.js：飽和度對比、逆光、輪廓光、影子方向、人身上光斑、各級畫質開關不寫在別的檔案', () => {
    // 2026-11-23 光線工作：參數散在 trail.js、gl2d.js 各處的話，調一個顏色要改好幾個地方、改漏了兩邊不一樣。根本原因防範：一份設定、程式只讀 SX.look
    if (!exists('js/look.js')) return ['找不到 js/look.js：登山畫面新加的光線參數要集中寫在這一份（SX.look）'];
    const html = read('index.html'), t = read('js/trail.js'), g = read('js/gl2d.js'), out = [];
    const iL = html.indexOf('js/look.js'), iT = html.indexOf('js/trail.js');
    if (iL < 0 || iL > iT) out.push('index.html 要在 trail.js 之前載入 js/look.js（trail.js 一開始就讀 SX.look）');
    const sb = { window:{} }; sb.window = sb; vm.createContext(sb);
    try { vm.runInContext(read('js/look.js'), sb); } catch (e) { return ['js/look.js 跑不起來：' + e.message]; }
    const L = sb.SX && sb.SX.look; if (!L) return ['js/look.js 要定義 SX.look'];
    const strip = s => s.replace(/\/\/[^\n]*/g, '');
    for (const m of strip(t).matchAll(/\bLOOK((?:\.\w+)+)/g)) {
      let o = L; for (const k of m[1].slice(1).split('.')) { o = o == null ? undefined : o[k]; }
      if (o === undefined) out.push(`trail.js 讀了 LOOK${m[1]}，但 js/look.js 沒有這個設定：在 look.js 加上（光線參數只寫在那裡）`);
    }
    for (const k of Object.keys(L)) if (!new RegExp('\\bLOOK\\.' + k + '\\b').test(strip(t))) out.push(`js/look.js 的 ${k} 沒有被 trail.js 用到：沒用的設定刪掉，要用就在 trail.js 讀 LOOK.${k}`);
    const own = s => strip(s).replace(/\bLOOK(?:\.\w+)+/g, '');
    for (const [f, s] of [['js/trail.js', t], ['js/gl2d.js', g]]) {
      const b = own(s);
      for (const n of ['rimCol', 'backCol', 'rimW', 'liteRes', 'castA', 'azK']) if (new RegExp('(?<![.\\w])' + n + '\\s*[:=]').test(b)) out.push(`${f} 自己寫了光線參數 ${n}：同一份資料只能有一個來源，改成讀 js/look.js 的 LOOK.…`);
      if (/[{,]\s*(sat|con)\s*:\s*[\d.]+/.test(b)) out.push(`${f} 自己寫了飽和度／對比的數字（sat: / con:）：每個時間的值寫在 js/look.js 的 grade，程式照時間去讀`);
    }
    return out;
  }],
  ['登山客、寵物、隊友的輪廓光貼圖做一次存起來，每格只貼圖不重算', () => {
    // 2026-11-23 光線工作：輪廓光要把圖形塗色、挖掉鄰居，在手機上每格做一次會很卡（跟以前 ctx.filter 每格算一樣的問題）。
    // 根本原因防範：只有 liteBuild 做光線貼圖，只能經過 liteOf（存進 LITE）叫它；每格畫人的函式裡不准開畫布、不准用挖圖的合成模式
    const s = read('js/trail.js'), a = read('js/art.js'), out = [];
    const fn = name => { const i = s.indexOf('\nfunction ' + name + '('); if (i < 0) return ''; const j = s.indexOf('\n}', i + 10); return s.slice(i, j < 0 ? undefined : j + 2); };   // 頂層函式：到下一個行首的 } 為止
    const lo = fn('liteOf');
    if (!lo || !/LITE\[id\] = liteBuild\(id\)/.test(lo)) out.push('trail.js 要有 liteOf：第一次用到才 liteBuild、結果存進 LITE[id]（之後直接拿）');
    const calls = (s.replace(/\/\/[^\n]*/g, '').match(/\bliteBuild\(/g) || []).length;
    if (calls !== 2) out.push(`trail.js 的 liteBuild 出現 ${calls} 次（要剛好 2 次：定義一次、liteOf 叫一次）：光線貼圖只能經過 liteOf 拿，不然會每格重做`);
    for (const name of ['artFrame', 'heroDapple', 'heroDapUpd', 'litUpd', 'drawHero', 'drawMate', 'heroArt', 'gaitDraw', 'petArt']) {
      const b = fn(name).replace(/\/\/[^\n]*/g, '');
      if (!b) { out.push(`trail.js 找不到 function ${name}：畫人和上光的流程改名了，請一併更新這條檢查`); continue; }
      if (/\bmk\(|getContext|createElement|'source-in'|'destination-out'|'destination-in'|liteBuild\(/.test(b)) out.push(`trail.js 的 ${name} 每格都會跑，裡面開了畫布或用挖圖的合成模式：輪廓光、剪影要在 liteBuild 做一次存起來，這裡只貼圖`);
    }
    if (!/A\.drawOver = function/.test(a) || !/function put\(/.test(a)) out.push('js/art.js 要有 drawOver（在同一格位置疊光線貼圖），而且跟 drawFrame 共用 put（位置、大小、鏡射只算一處，鏡射格的輪廓光才會在對的那一側）');
    return out;
  }],
  ['晚上登山客身上不發光：輪廓光、逆光、身上的光斑晚上都是 0', () => {
    // 主人決定：晚上頭燈只照前面的路，人身上不能有光（頭、身體都不准亮）。根本原因防範：設定表晚上是 0，程式也直接擋
    if (!exists('js/look.js')) return ['找不到 js/look.js'];
    const sb = { window:{} }; sb.window = sb; vm.createContext(sb); vm.runInContext(read('js/look.js'), sb);
    const L = sb.SX.look, s = read('js/trail.js'), out = [];
    if (!L.rim || L.rim.night !== 0) out.push(`js/look.js 的 rim.night 是 ${L.rim && L.rim.night}：晚上輪廓光要是 0（人身上不准發光）`);
    if (!L.back || L.back.night !== 0) out.push(`js/look.js 的 back.night 是 ${L.back && L.back.night}：晚上沒有太陽，不算逆光，要是 0`);
    const fn = name => { const i = s.indexOf('\nfunction ' + name + '('); if (i < 0) return ''; const j = s.indexOf('\n}', i + 10); return s.slice(i, j < 0 ? undefined : j + 2); };
    const lu = fn('litUpd'), du = fn('heroDapUpd');
    if (!/LIT\.rim = isNight \? 0/.test(lu) || !/LIT\.back = isNight \? 0/.test(lu)) out.push('trail.js 的 litUpd 要直接擋晚上：LIT.rim = isNight ? 0 : …、LIT.back = isNight ? 0 : …（不能只靠設定表的值）');
    if (!/isNight/.test(du)) out.push('trail.js 的 heroDapUpd 要擋晚上：晚上人身上不能有光斑');
    return out;
  }],
  ['連線省額度：心跳字串兩邊各只定義一次而且一字不差（伺服器自動回覆）、大廳刷新至少 60 秒', () => {
    // 2026-11-23 省 Cloudflare 額度：伺服器用 setWebSocketAutoResponse 回心跳，只認一字不差的字串；遊戲端字串一變，每次心跳又會叫醒房間、算錢。
    // 大廳原本每 20 秒拿一次好友、邀請、我的資料（3 個請求），改成 60 秒，/me 只由 report 送
    const c = read('js/social.js'), s = read('server/src/index.js'), out = [];
    const strip = t => t.replace(/\/\/[^\n]*/g, '');
    const def = (src, name, file) => {
      const n = (strip(src).match(new RegExp(`\\b${name} = `, 'g')) || []).length;
      if (n !== 1) { out.push(`${file} 的 ${name} 要剛好定義一次（現在 ${n} 次）：心跳字串只能有一個來源，寫在檔案最上面的常數`); return null; }
      const m = strip(src).match(new RegExp(`\\b${name} = (JSON\\.stringify\\(\\{[^}]*\\}\\)|'[^'\\n]*'|"[^"\\n]*")`));
      try { return vm.runInNewContext(m[1]); } catch (e) { out.push(`${file} 的 ${name} 要是固定字串（JSON.stringify({ ... }) 或直接寫字串），不能用算的：檢查才比得出兩邊一不一樣`); return null; }
    };
    const cp = def(c, 'PING', 'js/social.js'), cq = def(c, 'PONG', 'js/social.js'), sp = def(s, 'PING', 'server/src/index.js'), sq = def(s, 'PONG', 'server/src/index.js');
    if (cp != null && sp != null && cp !== sp) out.push(`心跳字串兩邊不一樣（遊戲端 ${cp}、伺服器 ${sp}）：伺服器自動回覆只認一字不差的字串，不一樣就每次都叫醒房間算錢。把兩邊的 PING 改成同一個字串`);
    if (cq != null && sq != null && cq !== sq) out.push(`回覆字串兩邊不一樣（遊戲端 ${cq}、伺服器 ${sq}）：遊戲端認不出回覆。把兩邊的 PONG 改成同一個字串`);
    for (const [src, file] of [[c, 'js/social.js'], [s, 'server/src/index.js']]) {
      const lit = (strip(src).match(/type\s*:\s*['"](ping|pong)['"]|['"]\{\s*\\?"type\\?"\s*:\s*\\?"(ping|pong)\\?"\s*\}['"]/g) || []).length;
      if (lit !== 2) out.push(`${file} 裡 ping／pong 字樣出現 ${lit} 次（要剛好 2 次：PING、PONG 定義各一次）：送心跳、回心跳都要用 PING／PONG 常數，不要另外手寫字串`);
    }
    if (!/ws\.send\(PING\)/.test(c)) out.push('js/social.js 送心跳要寫 ws.send(PING)（送常數字串本身，不經過 JSON.stringify 再包一次）');
    const ctor = (strip(s).match(/class Room extends DurableObject \{[\s\S]*?constructor\([^)]*\)\s*\{([\s\S]*?)\n  \}/) || [])[1] || '';
    if (!/this\.ctx\.setWebSocketAutoResponse\(new WebSocketRequestResponsePair\(PING, PONG\)\)/.test(ctor)) out.push('server/src/index.js 的 Room constructor 要有 this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG))：不然每次心跳都叫醒房間、算一次錢');
    if (!/d\.type === 'ping'\) ws\.send\(PONG\)/.test(s)) out.push("server/src/index.js 的 webSocketMessage 要留著 d.type === 'ping' → ws.send(PONG)：字串稍微不同的舊版遊戲還要有回覆");
    const ms = (strip(c).match(/\bLOBBY_REFRESH_MS = (\d+)/) || [])[1];
    if (!ms) out.push('js/social.js 要有 const LOBBY_REFRESH_MS = 數字（大廳刷新間隔，毫秒），刷新間隔只寫在這裡');
    else if (+ms < 60000) out.push(`js/social.js 的 LOBBY_REFRESH_MS 是 ${ms}：大廳刷新一次就是好幾個請求，至少要 60000（60 秒）；要即時就在玩家動作後直接 refresh()`);
    if (!/setInterval\(refresh, LOBBY_REFRESH_MS\)/.test(c)) out.push('js/social.js 大廳定時刷新要寫 setInterval(refresh, LOBBY_REFRESH_MS)，不要另外寫數字');
    if (/setInterval\(\s*refresh\s*,\s*\d/.test(c)) out.push('js/social.js 有 setInterval(refresh, 數字)：刷新間隔要用 LOBBY_REFRESH_MS');
    const rf = (strip(c).match(/async function refresh\(\)\{([\s\S]*?)\n  \}/) || [])[1] || '';
    if (/report\(|api\('\/me'/.test(rf)) out.push("js/social.js 的 refresh 又拿了 /me：/me 已經由 report 每分鐘送一次，同一份資料不要拿兩次");
    return out;
  }],
  ['晚上沒有陽光、塵土不發光：陽光灑落（光束、路上暖光、小光點）晚上是 0；走路的塵土乘上時間天氣調色、不用加亮', () => {
    // 2026-11-23：塵土畫在整體調色之後，原本固定米色，晚上在暗路上亮亮的像在發光（主人看到）。陽光灑落新加的光也一樣是畫在調色之後的加亮。
    // 根本原因防範：調色之後才畫的東西要自己乘調色（塵土）或晚上直接是 0（陽光），設定表和程式兩邊都擋
    if (!exists('js/look.js')) return ['找不到 js/look.js'];
    const sb = { window:{} }; sb.window = sb; vm.createContext(sb); vm.runInContext(read('js/look.js'), sb);
    const L = sb.SX.look, s = read('js/trail.js'), out = [];
    if (!L.sun || !L.sun.a || L.sun.a.night !== 0) out.push(`js/look.js 的 sun.a.night 是 ${L.sun && L.sun.a && L.sun.a.night}：晚上沒有太陽，陽光灑落要是 0`);
    if (!L.dust || !(L.dust.night <= 1)) out.push('js/look.js 要有 dust.night（晚上塵土淡成幾倍，最多 1）');
    const fn = name => { const i = s.indexOf('\nfunction ' + name + '('); if (i < 0) return ''; const j = s.indexOf('\n}', i + 10); return s.slice(i, j < 0 ? undefined : j + 2); };
    const su = fn('sunUpd'), dp = fn('drawParts');
    if (!su) out.push('trail.js 找不到 sunUpd（陽光灑落每格多亮在這裡算）');
    else if (!/isNight \|\|[^;]*\? 0/.test(su)) out.push('trail.js 的 sunUpd 要直接擋晚上：isNight || … ? 0 : …（不能只靠設定表的值）');
    if (!dp) out.push('trail.js 找不到 drawParts');
    else {
      if (!/cGrade/.test(dp)) out.push('trail.js 的 drawParts：塵土顏色要乘上 cGrade（粒子畫在整體調色之後，不乘的話晚上會亮亮的）');
      if (!/isNight/.test(dp)) out.push('trail.js 的 drawParts：晚上塵土要再淡（LOOK.dust.night）');
      const d0 = dp.match(/if \(p\.kind === 0\)[^\n]*/);
      if (!d0 || /lighter/.test(d0[0])) out.push('trail.js 的 drawParts：塵土（kind 0）要用一般混色畫，不能用 lighter 加亮');
    }
    return out;
  }],
  ['走路和爬階梯的節奏已定案（2026-11-23）：每秒步數、播放順序、腳踩上階梯的時機不准改；用哪張圖可以換', () => {
    // 玩家發現每座山走路樣子不一樣（步數跟著山友紀錄速度變），統一成每秒固定步數後要求「調好就固定，先不要再動」。
    // 要改這些值先問玩家；問過、同意了，才一起改這裡的字串
    const t = read('js/trail.js'), a = read('js/art.js'), out = [];
    const tx = t.replace(/([\d.]+) \* SX\.PACE\b/g, (_, n) => String(+(n * SX.PACE).toFixed(4)));   // 乘上 data.js 的總倍率以後，比對算出來的數字
    const want = [
      [t, 'const STAIR_UP = 0.72;', 'trail.js 的 STAIR_UP 要是 0.72（一步走到 72% 時腳踩上下一階）'],
      [tx, 'walkHz:2.2,', 'trail.js GAIT.walkHz 要是 2.2（1.1 × SX.PACE：平路每秒 2.2 步，每座山一樣；2026-12-31 主人要求每一步的時間減半）'],
      [tx, 'stairHz:2.3,', 'trail.js GAIT.stairHz 要是 2.3（1.15 × SX.PACE：爬階梯每秒 2.3 階；2026-12-31 主人要求每一步的時間減半）'],
      // 2026-12-22 主人選步頻方案 C：步子跟著速度變小，最小 0.38 公尺，再慢才減少每秒步數；平常速度每秒 1.1 步不變、階梯不動
      [t, 'function strideOf(){ return vRef > 0 ? 2 * Math.max(GAIT.minStep[GAIT.cadence] || 0, vRef / GAIT.walkHz) : STRIDE; }', 'trail.js 的 strideOf 要照 walkHz 算步子大小、一步最小 minStep（步頻方案 C）'],
      [t, "cadence:'C', minStep:{ A:0, B:0.45, C:0.38 },", 'trail.js GAIT.cadence 要是 C、最小一步 0.38 公尺（主人 2026-12-22 選的）'],
      [a, 'const STEP8 = [0, 1, 2, 3, 4, 5, 6, 7, ~0, ~1, ~2, ~3, ~4, ~5, ~6, ~7];', 'art.js 的 STEP8 播放順序'],
      [a, 'const STAIRS16 = [7, 0, 1, 2, 3, 4, 5, 6, ~7, ~0, ~1, ~2, ~3, ~4, ~5, ~6];', 'art.js 的 STAIRS16 播放順序'],
    ];
    for (const [src, str, what] of want) if (!src.includes(str)) out.push(what + ' 被改了：走路和爬階梯的節奏已經定案。要改先問主人，同意後再一起改這條檢查');
    return out;
  }],
  ['一起爬離線隊友：估計位置最多到山頂、休息中不動，只用 SX.mateGuess 一個算法；伺服器存檔每分鐘最多一次', () => {
    // 2026-11-23 一起爬新增「離線隊友」：隊友關掉遊戲後照他遊戲關著時的速度估位置。
    // 根本原因防範：估計只寫在 data.js 的 SX.mateGuess（面板文字、登山畫面同一個來源），估過山頂或休息還在走都是錯的；
    // 伺服器每筆進度都寫儲存會吃光每天 10 萬列的免費寫入
    const out = [], G = SX.mateGuess, c = read('js/social.js'), s = read('server/src/index.js'), t = read('js/trail.js'), g = read('js/game.js');
    if (typeof G !== 'function' || typeof SX.baseSpeed !== 'function') return ['data.js 要有 SX.baseSpeed（遊戲關著時的步調）和 SX.mateGuess(m, s, now)（離線隊友大概走到哪）'];
    for (const m of SX.MOUNTAINS) {
      const far = G(m, { dist: 1, t: 1, pace: 50 }, 1e13), over = G(m, { dist: m.dist + 500, t: 1 }, 1e13);
      if (!(far <= m.dist && over <= m.dist)) { out.push(`SX.mateGuess 在 ${m.name} 估到 ${Math.round(Math.max(far, over))} m，超過山頂 ${m.dist} m：估計要用 Math.min(m.dist, …) 壓在山頂`); break; }
      if (far !== m.dist) { out.push(`SX.mateGuess 在 ${m.name}：走了很久的隊友應該停在山頂 ${m.dist} m，現在估 ${Math.round(far)} m：沒休息的隊友要照步調往前走`); break; }
      const half = m.dist / 2, r = G(m, { dist: half, rest: true, t: 1, pace: 1 }, 1e13);
      if (r !== half) { out.push(`SX.mateGuess 在 ${m.name}：離開時在休息的隊友（rest:true）被估到 ${Math.round(r)} m，應該停在 ${half} m：休息、打瞌睡時離開就停在原地`); break; }
      const v = G(m, { dist: 0, t: 1 }, 10001) / 10;
      if (SX.baseSpeed(m) * 10 < m.dist && Math.abs(v - SX.baseSpeed(m)) > 1e-6) { out.push(`SX.mateGuess 在 ${m.name}：沒有 pace（舊版遊戲）時步調要用 SX.baseSpeed（遊戲關著時走的速度），現在是 ${v}`); break; }
      if (G(m, { dist: 100, t: 5000 }, 0) < 100) { out.push('SX.mateGuess：手機時間比伺服器慢時不能往回估（經過時間要 Math.max(0, …)）'); break; }
    }
    if (!/const baseSpeed = SX\.baseSpeed\b/.test(g)) out.push('js/game.js 的 baseSpeed 要直接用 SX.baseSpeed：步調只寫在 data.js 一個地方，隊友估計才會跟遊戲關著時走的一樣');
    if (!/SX\.mateGuess\(/.test(c)) out.push('js/social.js 的隊友面板要用 SX.mateGuess 估離線隊友位置，不要自己另外寫公式');
    if (/\.pace\s*\*|\*\s*[\w.]*pace\b/.test(c)) out.push('js/social.js 自己拿 pace 乘時間：離線估計只能用 SX.mateGuess（最多到山頂、休息不動都在那裡）');
    if (!/pace: SX\.game\.awayPace\(M\)/.test(c)) out.push('js/social.js 回報進度要帶 pace: SX.game.awayPace(M)（自己遊戲關著時走多快），隊友才估得準');
    if (!/mt\.off \? MATE_OFF_A/.test(t) || !/'・離線'/.test(t)) out.push('js/trail.js 的 drawMate：離線隊友要乘 MATE_OFF_A 變半透明、名牌加「・離線」');
    const sv = (s.match(/\bPARTY_SAVE_MS = ([\d\s*]+);/) || [])[1];
    if (!sv || vm.runInNewContext(sv) < 60000) out.push(`server/src/index.js 的 PARTY_SAVE_MS 要至少 60 * 1000（現在 ${sv}）：每筆進度都寫儲存會吃掉每天 10 萬列免費寫入`);
    if (!/t - \(a\.saved \|\| 0\) >= PARTY_SAVE_MS\) await this\.keep\(/.test(s)) out.push('server/src/index.js 收到 state 時要照 PARTY_SAVE_MS 節流才呼叫 this.keep（存進度）');
    if (/storage\.put\('m:'/.test(s) && (s.match(/storage\.put\('m:'/g) || []).length !== 1) out.push("server/src/index.js 存隊友進度（storage.put('m:'…)）只能寫在 keep 一個地方");
    if (!/async webSocketClose\(ws\)\{ await this\.gone\(ws\)/.test(s) || !/async gone\(ws\)\{[\s\S]{0,200}await this\.keep\(ws, a\)/.test(s)) out.push('server/src/index.js 斷線（webSocketClose → gone）要先 await this.keep 存最後進度，不然離線隊友的位置會是舊的');
    if (!/type: 'hello'[^\n]*\baway\b/.test(s)) out.push('server/src/index.js 一起爬的 hello 要帶 away（沒連著的隊友最後進度）');
    return out;
  }],
  ['換手機密碼安全：伺服器不存密碼本身、用 PBKDF2 加隨機鹽、登入有猜錯上限；取暱稱後不強迫跳復原碼卡', () => {
    // 2026-11-23 帳號改成「取暱稱就能玩」，換手機可選「登入名＋密碼」。
    // 根本原因防範：密碼一旦存成明文或沒加鹽，資料庫外流就等於全部帳號外流；登入沒有猜錯上限就能一直試；
    // 註冊後跳出非存不可的復原碼卡，是玩家第一次來就卡住的原因
    const out = [], s = read('server/src/index.js'), c = read('js/social.js');
    const sql = ['server/schema.sql'].concat(fs.readdirSync(path.join(ROOT, 'server')).filter(f => /^migrate.*\.sql$/.test(f)).map(f => 'server/' + f)).map(read).join('\n');
    if (/\b(password|passwd|pw)\s+TEXT\b/i.test(sql)) out.push('server/*.sql 有存密碼本身的欄位（password／pw TEXT）：只能存 pw_hash、pw_salt、pw_iter（PBKDF2 算出來的雜湊）');
    for (const k of ['pw_hash', 'pw_salt', 'pw_iter']) if (!new RegExp('\\b' + k + '\\b').test(read('server/schema.sql'))) out.push(`server/schema.sql 的 players 少了 ${k}：密碼只能存 PBKDF2 雜湊＋鹽＋次數，新資料庫和舊資料庫（migrate 檔）要一樣`);
    if (!/name: 'PBKDF2', hash: 'SHA-256'/.test(s)) out.push("server/src/index.js 沒有用 PBKDF2（{ name: 'PBKDF2', hash: 'SHA-256', … }）算密碼雜湊：一般 SHA-256 一秒能猜幾十億次，要用 PBKDF2 反覆算");
    const it = +((s.match(/\bconst PW_ITER = (\d+)/) || [])[1] || 0);
    if (it < 100000) out.push(`server/src/index.js 的 PW_ITER 是 ${it}：至少 100000 次（Workers 上限也是 100000），少了資料庫外流時太好猜`);
    if (!/salt = crypto\.getRandomValues\(new Uint8Array\(16\)\)/.test(s)) out.push('server/src/index.js 的 hashPw 要每個人用 crypto.getRandomValues 產生 16 位元組的隨機鹽：沒有鹽，同樣的密碼雜湊一樣，一次就能猜全部人');
    // 寫進資料庫的只能是雜湊：任何 SQL 的 bind 都不准直接放 pw／password 變數
    for (const m of s.matchAll(/\.bind\(([^)]*)\)/g)) if (/(^|[\s,(])(pw|password|b\.password)\s*(,|$)/.test(m[1])) out.push(`server/src/index.js 把密碼直接放進資料庫（.bind(${m[1].slice(0, 60)})）：只能存 hashPw 算出來的 pw_hash`);
    if (/console\.\w+\([^)]*\b(pw|password)\b/.test(s)) out.push('server/src/index.js 把密碼寫進紀錄（console.*）：紀錄會留在 Cloudflare 後台，密碼絕對不能出現');
    if (!/for \(let i = 0; i < Math\.max\(a\.length, b\.length\); i\+\+\) d \|= /.test(s)) out.push('server/src/index.js 比對密碼雜湊要每個位元組都比完（sameBytes 累加差異），不能用 === 或 indexOf，回答快慢會洩漏幾個字對了');
    const lg = (s.match(/path === '\/api\/login'[\s\S]*?\r?\n {6}\}\r?\n/) || [''])[0];
    if (!lg) out.push('server/src/index.js 找不到 /api/login（登入名＋密碼登入）');
    else {
      if (!/'n:' \+ login/.test(lg) || !/'ip:' \+/.test(lg)) out.push('server/src/index.js 的 /api/login 猜錯上限要同時算「每個登入名」（n:）和「每個網路位址」（ip:）');
      if (/E\(env, req, '[^']*(沒有這個|不存在|找不到)/.test(lg)) out.push('server/src/index.js 的 /api/login 錯誤訊息透露名字存不存在：不管名字錯還是密碼錯都回 LOGIN_BAD 同一句話');
    }
    const fn = +((s.match(/\bconst FAIL_NAME = (\d+)/) || [])[1] || 0);
    if (!fn || fn > 10) out.push(`server/src/index.js 的 FAIL_NAME 是 ${fn || '沒設定'}：同一個登入名最多錯 10 次就要鎖`);
    if (!/checkPw\(p, pw[^)]*\)/.test(s) || !/if \(!p \|\| !p\.pw_hash\) \{ await pbkdf2\(/.test(s)) out.push('server/src/index.js 的 checkPw：沒有這個名字時也要照樣算一次 PBKDF2，回答時間才不會透露名字存不存在');
    // 取暱稱：註冊成功後直接進大廳，不跳復原碼卡
    const ok = (c.match(/\$\('#nmOk'\)\.onclick = async \(\) => \{[\s\S]*?\r?\n {4}\};/) || [''])[0];
    if (!ok) out.push('js/social.js 找不到取暱稱的「進入大廳」按鈕（#nmOk）');
    else if (/showRecovery|rcOk|codeBox/.test(ok)) out.push('js/social.js 取暱稱後跳出復原碼卡：玩家只要取暱稱就要能直接玩，復原碼放在「我的帳號」當備用（showRecovery 只能從「顯示復原碼」打開）');
    if (!/function loginPw\(/.test(c) || !/api\('\/login'/.test(c)) out.push('js/social.js 要有 loginPw 呼叫 /login：換新手機的登入卡要能用「名字＋密碼」登入');
    return out;
  }],
  ['體能：上限 2.000、重複登頂每天每山最多算一次且最多 20 次、狀態 cond 在 0.6～1、常數和算法只寫在 data.js 一處、登山客步速（畫面、離線補走、預估時間）都從 baseSpeed 拿所以都乘到體能和狀態、離線補走不算運動', () => {
    // 2026-11-23 主人核可「體能」：登頂讓步速慢慢變快（fitness = 1 + 加成 × 狀態，最多 2.000）；同一天重複登頂同一座山只算一次、一座山最多算 20 次（防刷），
    // 太久不爬山狀態慢慢掉（最低 60%），打開遊戲當天親自走滿 500 公尺才恢復，離線補走不算運動。根本風險：有人在別處另算一份體能、或畫面／離線補走各自用山友步調算速度，
    // 就會出現畫面上走得快、離線補走卻照舊的落差，預估「還要約 X 分」也會不準；離線補走若算運動，關著遊戲就能一直回復
    const out = [], d = read('js/data.js'), g = read('js/game.js'), sv = read('js/social.js');
    const f = SX.FIT || {};
    if (f.MAX !== 2) out.push(`SX.FIT.MAX 是 ${f.MAX}：體能上限要是 2（顯示 2.000），改回 2`);
    if (f.COND_MIN !== 0.6 || f.COND_MAX !== 1) out.push(`SX.FIT.COND_MIN／COND_MAX 是 ${f.COND_MIN}／${f.COND_MAX}：狀態要在 0.6 到 1 之間，改回 0.6 和 1`);
    if (f.REPEAT_MAX !== 20) out.push(`SX.FIT.REPEAT_MAX 是 ${f.REPEAT_MAX}：每座山最多算 20 次重複登頂，改回 20`);
    const big = {}, rp = {}; SX.MOUNTAINS.forEach(m => { big[m.id] = 999; rp[m.id] = 999; });
    const top = SX.fitness({ done:big, fitRep:rp, cond:1 }); if (!(top <= 2)) out.push(`所有山都登頂很多次時體能是 ${top}，超過上限 2：SX.fitBonus 要用 Math.min(SX.FIT.MAX - 1, …) 夾住`);
    if (SX.fitness({}) !== 1) out.push('沒登頂過的體能要剛好是 1.000：SX.fitness({}) 應回傳 1');
    const lo = SX.fitness({ done:big, fitRep:rp, cond:-5 }), hi = SX.fitness({ done:big, fitRep:rp, cond:9 }), ref = SX.fitness({ done:big, fitRep:rp, cond:0.6 });
    if (Math.abs(lo - ref) > 1e-9 || hi > top + 1e-9) out.push('狀態超出 0.6～1 時體能沒有被夾住：SX.fitCond 要把 cond 夾在 COND_MIN 到 COND_MAX');
    const one = SX.MOUNTAINS.find(m => m.diff <= 3), hard = SX.MOUNTAINS.find(m => m.diff >= 4);
    if (one && hard) {
      const g1 = SX.fitGain(one.id, 5, 3) - SX.fitGain(one.id, 5, 2), g2 = SX.fitGain(hard.id, 5, 3) - SX.fitGain(hard.id, 5, 2);
      if (Math.abs(g1 - 0.001) > 1e-9 || Math.abs(g2 - 0.002) > 1e-9) out.push(`每次算數的重複登頂，難度 1～3 要加 0.001、難度 4～5 要加 0.002（現在 ${g1.toFixed(4)}／${g2.toFixed(4)}）：看 SX.FIT.STEP_LOW／STEP_HIGH／HIGH_DIFF`);
      if (Math.abs(SX.fitGain(one.id, 1, 0) - 0.001 * (one.diff + 1)) > 1e-9) out.push('第一次登頂的加成要是 0.001 ×（難度 + 1）：SX.fitGain 第一次登頂不能被重複次數影響');
      const sv1 = { done:{ [one.id]:5 }, fitRep:{ [one.id]:3 }, fitDay:{ [one.id]:'2026-11-23' } };
      if (SX.fitCanCount(sv1, one.id, '2026-11-23')) out.push('同一天重複登頂同一座山不能算第二次：SX.fitCanCount 要看 fitDay（台灣日期）');
      if (!SX.fitCanCount(sv1, one.id, '2026-11-24')) out.push('隔天重複登頂應該算數：SX.fitCanCount 隔天要回 true');
      if (SX.fitCanCount({ done:{ [one.id]:50 }, fitRep:{ [one.id]:20 }, fitDay:{} }, one.id, '2026-11-24')) out.push('一座山已經算滿 20 次就不能再加：SX.fitCanCount 要檢查 REPEAT_MAX');
    }
    if (SX.fitDecay(1, 7) !== 1 || SX.fitDecay(1, 30) !== 1 || SX.fitDecay(0.8, 9999) !== 0.8) out.push('體能不衰退：多久沒打開遊戲狀態都不能掉（SX.fitDecay 要原樣回傳，DECAY_PER_DAY 是 0）');
    if (SX.fitRecover(0.97) !== 1 || Math.abs(SX.fitRecover(0.8) - 0.85) > 1e-9) out.push('恢復要是每次 +0.05、最高 1（SX.fitRecover）');
    if (!/SX\.twDay\s*=[^\n]*8 \* 36e5/.test(d)) out.push('SX.twDay 要用台灣時間（UTC+8）算日期：每天一次的限制才不會被手機時區打亂');
    const defs = (s, re) => (s.match(re) || []).length;
    for (const [f2, s] of [['js/data.js', d], ['js/game.js', g], ['js/social.js', sv]]) {
      const n = defs(s, /SX\.fitness\s*=|SX\.FIT\s*=|SX\.fitGain\s*=|SX\.fitBonus\s*=|SX\.fitCond\s*=|SX\.fitDecay\s*=|SX\.fitRecover\s*=|SX\.fitCanCount\s*=/g);
      if (f2 === 'js/data.js' ? n !== 8 : n) out.push(`${f2} 有 ${n} 處定義體能（SX.FIT／fitGain／fitBonus／fitCond／fitness／fitCanCount／fitDecay／fitRecover）：只能在 data.js 各定義一次，別處要用就呼叫 SX.fitness(…) 這些，不要複製一份常數或算法`);
    }
    if (!/SX\.baseSpeed\s*=[^\n]*SX\.fitness\(SX\.fitSave\(\)\)/.test(d)) out.push('data.js 的 SX.baseSpeed 沒有乘上 SX.fitness(SX.fitSave())：所有速度（畫面、離線補走、預估時間、小目標分鐘）都從 baseSpeed 來，體能（含狀態）要在這裡乘進去才不會漏');
    if (/const baseSpeed\s*=\s*SX\.rawSpeed|baseSpeed\s*=\s*m\s*=>/.test(g)) out.push('game.js 的 baseSpeed 必須是 SX.baseSpeed（含體能），不能改用 SX.rawSpeed 或自己算');
    if (/rawSpeed|recMin\s*\*\s*60/.test(g)) out.push('game.js 直接用了山友步調（rawSpeed 或 recMin × 60）算速度，會漏掉體能：改用 baseSpeed(m)');
    const sim = (g.match(/function simulate\([^\n]*\n[\s\S]*?\n  }\r?\n/) || [''])[0];
    if (!/SX\.speedAt\(m, p\.dist\)/.test(sim) || !/SX\.speedAt = \(m, x\) => SX\.baseSpeed\(m\) \* SX\.slopeK\(m, x\)/.test(d)) out.push('game.js 的 simulate（離線補走和畫面共用）沒有用 baseSpeed(m) 算速度：離線補走要和畫面用同一個含體能的速度');
    // 太冷變慢、長按加速、停下喝水的倍率不能被同一行前面的註解吃掉（2026-12-22 真實長度那次把它們接在註解後面，三個都沒作用）
    for (const r of ['if (p.temp < 25) v *= 0.7', 'if (boost) v *= BOOST', 'if (pace != null) v *= pace']) { const ln = sim.split('\n').find(l => l.includes(r)); if (!ln || ln.indexOf('//') >= 0 && ln.indexOf('//') < ln.indexOf(r)) out.push(`game.js 的 simulate：「${r}」不見了或在註解裡，這個倍率沒有作用`); }
    if (!/if \(!dry && !offline\) fitWalk\(/.test(sim)) out.push('game.js 的 simulate：只有親自看著走（不是離線補走、不是試算）才能呼叫 fitWalk 恢復狀態，不然關著遊戲也能回復體能');
    const fw = (g.match(/function fitWalk\([\s\S]*?\n  }\r?\n/) || [''])[0];
    if (/fitWalk\(|SX\.fitRecover\(/.test(g.replace(fw, '').replace(sim, ''))) out.push('game.js 只有 simulate 能呼叫 fitWalk、只有 fitWalk 能呼叫 SX.fitRecover：狀態恢復只能來自親自走路（離線補走 catchUp 不算）');
    if (!/vBase:\s*baseSpeed\(M\)/.test(g)) out.push('game.js 傳給登山畫面的 vBase 要是 baseSpeed(M) × …（含體能），腳步才會跟著實際速度走、不會滑步');
    if (!/SX\.fitSave\s*=\s*\(\)\s*=>\s*SV\b/.test(g)) out.push('game.js 要把 SX.fitSave 接到存檔（SV），體能才算得到現有玩家的登頂次數和狀態');
    const arr = (g.match(/function arrive\(\)[\s\S]*?daily\('summit'\)/) || [''])[0];
    if (!/SX\.fitCanCount\(SV,\s*M\.id,\s*day\)/.test(arr) || !/SV\.fitDay\[M\.id\]\s*=\s*day/.test(arr)) out.push('game.js 的 arrive（登頂）：重複登頂要先問 SX.fitCanCount、算數時記下 SV.fitDay[M.id]，每天每座山才只算一次');
    const cu = (g.match(/function catchUp\(\)[\s\S]*?\n  }\r?\n/) || [''])[0];
    if (!cu || /fitRecover|fitWalk|SV\.cond\s*=/.test(cu)) out.push('game.js 的 catchUp（離線補走）不能動體能狀態：離線補走不算運動');
    if (!/fitOpen\(\);\s*fitNotice\(\);\s*catchUp\(\)/.test(g) || !/\n  fitOpen\(\);\r?\n/.test(g)) out.push('game.js 每天打開要先 fitOpen()（掉狀態）再 catchUp()（離線補走）：補走用的速度才是掉完狀態的');
    return out;
  }],
  ['好友：上限只定義一處（伺服器 FRIEND_MAX，遊戲端用好友清單回的 max）、移除好友兩個方向一起刪、「多久以前在線」只從好友清單給出去', () => {
    // 根本原因一：上限寫兩處（伺服器一個數字、遊戲端又寫一個），改一邊另一邊就悄悄不一樣。
    // 根本原因二：好友是兩列（a→b、b→a）。只刪一列，對方的好友清單裡還留著你，兩邊就對不起來。
    // 根本原因三：last-seen（seen／ago）放進通用的 pub()、或廣場的人物資料，陌生人就看得到別人什麼時候在線，是隱私外洩。
    const srv = read('server/src/index.js'), soc = read('js/social.js'), out = [];
    if ((srv.match(/\bFRIEND_MAX\s*=\s*\d+/g) || []).length !== 1) out.push('server/src/index.js：好友上限要剛好用 const FRIEND_MAX = 數字 定義一次（其他地方都引用這個常數，不要再寫第二個數字）');
    if (/\b999\b/.test(soc.replace(/\/\/.*$/gm, '').replace(/max:\s*999/g, ''))) out.push('js/social.js：不要把好友上限的數字寫死在遊戲端，用 /api/friends 回的 max（假伺服器的 max 例外）');
    if (!/friendMax\(env\)/.test(srv) || !/max:\s*friendMax\(env\)/.test(srv)) out.push('server/src/index.js：GET /api/friends 要把上限用 max 回給遊戲端，加好友時要用 friendMax(env) 檢查');
    const p0 = srv.indexOf("path === '/api/friends' && M === 'POST'"), p1 = srv.indexOf("M === 'DELETE'", p0), add = srv.slice(p0, p1);
    if (!/cnt\.mine >= friendMax\(env\)\s*\|\|\s*cnt\.theirs >= friendMax\(env\)/.test(add)) out.push('server/src/index.js：加好友要同時檢查加的人（mine）和被加的人（theirs）都沒超過上限，只擋一邊會讓滿了的人被別人加爆');
    const del = srv.slice(p1, srv.indexOf('// 一起爬：邀請'));
    if (!/DELETE FROM friends WHERE a = \? AND b = \?'\)\.bind\(me\.id, m\[1\]\)/.test(del) || !/DELETE FROM friends WHERE a = \? AND b = \?'\)\.bind\(m\[1\], me\.id\)/.test(del)) out.push('server/src/index.js：移除好友要把 (我→他) 和 (他→我) 兩列一起刪，只刪一列對方清單還會留著你');
    if (!/DELETE FROM invites WHERE status = 'pending'/.test(del)) out.push('server/src/index.js：移除好友時要一起取消兩人之間還沒回覆（pending）的邀請；已接受的不動，一起爬到一半不會散');
    const pub = srv.slice(srv.indexOf('const pub = '), srv.indexOf('// 「多久以前在線」'));
    if (/\b(seen|ago|online)\b/.test(pub)) out.push('server/src/index.js：pub()（自己、加好友、廣場等通用資料）不能帶 seen／ago／online，只有 friendPub（好友清單）可以，否則陌生人看得到別人什麼時候在線');
    const room = srv.slice(srv.indexOf('export class Room'));
    if (/\b(seen|ago)\b\s*:/.test(room.replace(/const seen = \{\}/, ''))) out.push('server/src/index.js：廣場／一起爬房間的人物資料不能帶 seen／ago');
    const lines = srv.split('\n').filter(l => /\bago\s*:/.test(l) && !l.includes('const friendPub'));
    if (lines.length) out.push('server/src/index.js：ago 只能在 friendPub 一處產生，其他地方不要再送（發現：' + lines[0].trim().slice(0, 60) + '）');
    if (!/friendPub/.test((srv.match(/path === '\/api\/friends' && M === 'GET'[\s\S]*?\n      }/) || [''])[0])) out.push('server/src/index.js：GET /api/friends 要用 friendPub 回好友（才有 ago）');
    return out;
  }],
  ['資料來源：每座山在 SX.SOURCES.mountain 都有一筆（官方網址或「未查到」），網址只寫在那一份清單，設定頁從清單畫', () => {
    const out = [], S = SX.SOURCES, g = read('js/game.js');
    if (!S || !S.mountain || !Array.isArray(S.main) || !S.main.length) return ['data.js 沒有 SX.SOURCES（含 main 與 mountain）：設定頁「資料來源」要從這份清單畫'];
    for (const m of SX.MOUNTAINS) {
      const c = S.mountain[m.id];
      if (!c) { out.push(`${m.name}（${m.id}）沒有出處：到 SX.SOURCES.mountain 補一筆 { url:官方網址, note:… }；官方真的沒公布就寫 url: SX.NOSRC（未查到），不要編數字`); continue; }
      if (c.url !== SX.NOSRC && !/^https:\/\/\S+$/.test(c.url || '')) out.push(`${m.name}：url 不是 https 網址也不是「${SX.NOSRC}」（現在是 ${JSON.stringify(c.url)}）`);
      if (!c.note) out.push(`${m.name}：note 沒寫：用一句白話說哪些數字取官方、哪些沿用山友紀錄`);
    }
    for (const id of Object.keys(S.mountain)) if (!SX.M[id]) out.push(`SX.SOURCES.mountain 有不存在的山 ${id}：山改名或刪掉時這裡要一起改`);
    [...S.main, ...S.credit].forEach(x => { if (x.url && !/^https:\/\/\S+$/.test(x.url)) out.push(`${x.name}：網址不是 https`); });
    if (!/SX\.SOURCES/.test(g) || !/target="_blank"/.test(g) || !/noopener/.test(g)) out.push('game.js 設定頁沒有從 SX.SOURCES 畫資料來源，或連結沒用新分頁（target="_blank" rel="noopener noreferrer"）');
    if ((g.match(/https?:\/\/(hike\.taiwan|www\.ysnp|www\.spnp)/g) || []).length) out.push('game.js 裡直接寫了官方網址：網址只能寫在 data.js 的 SX.SOURCES');
    return out;
  }],
  ['熱門山入園名額：名額表只在伺服器一處、登記一句 SQL 做完不會超收、不在表裡的山永遠不限人數', () => {
    // 2026-11-23 加入熱門山每日入園名額（玉山 196、嘉明湖 176、雪山 60，照真實的每日總量）。
    // 會出問題的寫法：名額表在遊戲端又抄一份（改了一邊另一邊沒改）；先查人數再另外寫入（兩個人同時搶最後一格會超收）；
    // 不在表裡的山也被擋（一般的山本來就沒有人數限制）。
    const s = read('server/src/index.js'), out = [];
    // 1. 名額表只在伺服器一處，而且每座山的 id 都是 data.js 裡真的有的山
    const defs = s.match(/^const QUOTA = \{/gm) || [];
    if (defs.length !== 1) out.push(`server/src/index.js 要剛好有一個 const QUOTA = { … }（現在 ${defs.length} 個）：名額表只能寫在這一處，要改名額就改這裡`);
    const body = (s.match(/^const QUOTA = (\{[\s\S]*?\n\});/m) || [])[1];
    let Q = null;
    try { Q = body && vm.runInNewContext('(' + body + ')'); } catch (e) { out.push('server/src/index.js 的 QUOTA 讀不出來：' + e.message); }
    if (Q) {
      const seen = {};
      for (const [k, q] of Object.entries(Q)) {
        if (!(q.cap > 0) || q.cap !== Math.floor(q.cap)) out.push(`QUOTA.${k} 的 cap 要是正整數（每天幾個名額），現在是 ${q.cap}`);
        for (const id of q.peaks || []) {
          if (!MID.has(id)) out.push(`QUOTA.${k} 的 peaks 有「${id}」，js/data.js 沒有這座山：改成 SX.MOUNTAINS 裡的 id`);
          if (seen[id]) out.push(`「${id}」同時在 QUOTA.${seen[id]} 和 QUOTA.${k}：一座山只能屬於一個名額`); seen[id] = k;
        }
      }
    }
    for (const f of fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js'))) {
      let src = read('js/' + f);
      if (f === 'social.js') src = src.replace(/async function fakeApi\([\s\S]*?\r?\n  \}\r?\n/, '');   // 假伺服器（開發測試）的假名額不算
      if (/\bcap\s*:\s*\d+[^}\n]*\bpeaks\s*:/.test(src) || /\bQUOTA\s*=\s*\{/.test(src)) out.push(`js/${f} 自己寫了名額表（{ cap: 數字, peaks:[…] } 或 QUOTA = {…}）：名額只能寫在 server/src/index.js 的 QUOTA，遊戲端跟 GET /api/quota 拿`);
    }
    // 2. 登記是一句有條件的新增：人數沒滿才寫、同一人同一天同一座山不重寫；人數只由 trigger 加
    const ins = s.match(/INSERT INTO quota_spots/g) || [];
    if (ins.length !== 1 || !/INSERT INTO quota_spots \(day, quota, player, at\) SELECT [^']*WHERE COALESCE\(\(SELECT n FROM quota_count WHERE day = \?1 AND quota = \?2\), 0\) < \?5 ON CONFLICT\(day, quota, player\) DO NOTHING/.test(s))
      out.push('server/src/index.js 登記名額要是唯一一句「INSERT INTO quota_spots … SELECT … WHERE COALESCE((SELECT n FROM quota_count …), 0) < 名額 ON CONFLICT(day, quota, player) DO NOTHING」：先查再寫是兩步，兩個人同時搶最後一格會超收');
    if (/(INSERT INTO|UPDATE) quota_count/.test(s)) out.push('server/src/index.js 自己改了 quota_count：人數只能由資料表的 trigger（quota_spots_count）跟著名額一起加，另外改會跟實際名額對不起來');
    for (const f of ['server/schema.sql', 'server/migrate5.sql'])
      if (!/CREATE TRIGGER IF NOT EXISTS quota_spots_count AFTER INSERT ON quota_spots BEGIN INSERT INTO quota_count/.test(read(f))) out.push(`${f} 少了 trigger quota_spots_count：新增名額時人數不會跟著加，名額就永遠不會滿`);
    // 3. 不在表裡的山永遠不限：伺服器先放行、不碰資料庫；遊戲端沒有名額資料就直接出發
    if (!/const key = QUOTA_OF\[[^\]]+\][^\n]*\n\s*if \(!key\) return J\(env, req, \{ ok: true, open: true \}\);/.test(s)) out.push('server/src/index.js 的 /api/quota/claim：拿到山的 id 後第一件事要是「if (!key) return J(env, req, { ok: true, open: true })」，不在名額表的山直接放行、不讀寫資料庫');
    const so = read('js/social.js');
    if (!/if \(!quotaOf\(id\)\) \{ await quotaLoad\(\); if \(!quotaOf\(id\)\) return \{ ok: true \}; \}/.test(so)) out.push('js/social.js 的 quotaClaim：不是名額表裡的山（或拿不到名額表）要直接回 { ok: true }，不能擋一般的山');
    if (!/const blocked = q\.full && onTrail\(\) !== id;/.test(read('js/game.js'))) out.push('js/game.js 的 paintQuota：只有名額表裡的山、今天滿了、而且不是正在爬的那座才擋（const blocked = q.full && onTrail() !== id），已經在山上的人不能被趕下來');
    return out;
  }],
  ['好友好感度：等級門檻和加分規則只在伺服器一處、一對好友只存一列、上限在一句 SQL 裡夾住、刪好友好感留著、加速取最高不疊加、體能上限只在 data.js 算', () => {
    // 2026-11-23 主人定案「好友好感度」（docs/好友跟隨與好感度.md 第一節）。根本風險：
    // 一、門檻或規則在遊戲端再寫一份，改一邊另一邊悄悄不一樣（畫面說差 10 點、伺服器其實差 20）；
    // 二、像 friends 一樣一對存兩列（a→b、b→a），兩人看到的數字會分岔；
    // 三、先查再寫（兩步）算上限，兩支手機同時送就超過每天上限；
    // 四、隊裡每位好友的加速相加（1%+2%+3%），或每格去好友清單裡找，手機會變慢；
    // 五、在別處另算一份體能上限，Lv10 的 +0.01 會漏掉或多算
    const out = [], s = read('server/src/index.js'), d = read('js/data.js'), g = read('js/game.js');
    const so = read('js/social.js').replace(/async function fakeApi\([\s\S]*?\r?\n  \}\r?\n/, '');   // 假伺服器（開發測試）的假數字不算
    const lv = s.match(/\bLV: (\[[\d, ]+\])/g) || [];
    if (lv.length !== 1) out.push('server/src/index.js 的 AFF.LV（各級門檻）要剛好定義一次：門檻只寫在這一處');
    if (!/\bDAY_CAP: 20\b/.test(s) || !/WALK_M: 3000, WALK_PTS: 1, WALK_CAP: 8/.test(s) || !/TOP_PTS: 5\b/.test(s) || !/LIKE_PTS: 1, LIKE_CAP: 3/.test(s)) out.push('server/src/index.js 的 AFF：每天每位好友 +20、一起走每 3 公里 +1（每天 +8）、一起登頂 +5、按愛心 +1（每天 +3），要改先問主人');
    for (const [f, src] of [['js/data.js', d], ['js/game.js', g], ['js/social.js', so]])
      if (/\b470\b[^\n]*\b640\b|\b(WALK_CAP|DAY_CAP|LIKE_CAP)\b/.test(src)) out.push(`${f} 自己寫了好感度的門檻或上限：門檻和規則只寫在伺服器的 AFF，遊戲端用好友清單回的 aff（還差多少用 f.aff.next − f.aff.pts）`);
    if (!Array.isArray(SX.AFF_REWARDS) || SX.AFF_REWARDS.length !== 10 || SX.AFF_REWARDS.some((r, i) => r.lv !== i + 1 || !r.text)) out.push('js/data.js 的 SX.AFF_REWARDS 要剛好 10 列（lv 1～10 照順序、每列有 text），跟伺服器 AFF.LV 一樣多級');
    // 一對一列
    for (const f of ['server/schema.sql', 'server/migrate6.sql']) if (!/CREATE TABLE IF NOT EXISTS affinity \([\s\S]*?PRIMARY KEY \(lo, hi\), CHECK \(lo < hi\)/.test(read(f))) out.push(`${f} 的 affinity 要用 PRIMARY KEY (lo, hi) 加 CHECK (lo < hi)：一對好友只能有一列（id 小的放 lo），兩人才看到同一個數字`);
    if ((s.match(/INSERT INTO affinity/g) || []).length !== 1 || !/const \[lo, hi\] = affPair\(me, mate\)/.test(s)) out.push('server/src/index.js 只能在 affGain 用 affPair 排好 lo／hi 後建 affinity 那一列（INSERT INTO affinity 只能有一處）');
    // 上限在一句 SQL 裡
    if ((s.match(/UPDATE affinity SET/g) || []).length !== 1 || !/MAX\(0, MIN\(x\.raw, \?8 - x\.used, \?9 - x\.dt\)\)/.test(s)) out.push('server/src/index.js 加好感只能用 AFF_SQL 那一句 UPDATE（讀舊值、換日、夾在這種事件和整天的上限 MAX(0, MIN(x.raw, ?8 - x.used, ?9 - x.dt)) 一次做完）；先查再寫兩步，兩支手機同時送會超過上限');
    if (!/CAST\(MIN\(m_lo \+ \?5, m_hi \+ \?6\) \/ \?10 AS INTEGER\)/.test(s)) out.push('server/src/index.js 一起走的距離要取兩人回報較小的那個（MIN(m_lo, m_hi)）：只看一邊的話，一個人亂報就能加分');
    if (!/UPDATE aff_tops SET granted = 1 WHERE [^']*AND granted = 0'/.test(s)) out.push('server/src/index.js 一起登頂要用「UPDATE aff_tops SET granted = 1 … AND granted = 0」成功的那一次才加分，同一座山一天才只加一次');
    if (!/Math\.min\(AFF\.WALK_CALL_MAX/.test(s) || !/affLimited\(env, me\)/.test(s)) out.push('server/src/index.js 的好感回報要夾住一次最多幾公尺（AFF.WALK_CALL_MAX）、要有送太快的限制（affLimited）');
    const del = s.slice(s.indexOf("M === 'DELETE'", s.indexOf("path === '/api/friends' && M === 'POST'")), s.indexOf('// 好友好感度：一起爬時回報'));
    if (/DELETE FROM affinity/.test(del)) out.push('server/src/index.js 移除好友時不能刪 affinity（主人 2026-12-03 決定：好感留著，再加回來接著算）');
    if (!/aff: affPub\(p, day\)/.test(s) || !/aff: AFF_RULES/.test(s)) out.push('server/src/index.js 的 GET /api/friends 要帶每位好友的好感（aff: affPub(p, day)）和規則（aff: AFF_RULES），遊戲端只從這裡拿');
    // 加速取最高、不疊加，每格只讀算好的數字
    const B = SX.affBoost;
    if (typeof B !== 'function' || B([4, 7, 9]) !== 0.03 || B([9, 9, 9]) !== 0.03 || B([1, 2, 3]) !== 0 || B([4]) !== 0.01 || B([10]) !== 0.03) out.push('SX.affBoost：隊裡好友的加速要取最高的一個（Lv4 1%、Lv7 2%、Lv9 以上 3%），不能相加');
    if (!/SX\.baseSpeed\s*=[^\n]*\(1 \+ SX\.partyBoost\(m\)\)/.test(d)) out.push('js/data.js 的 SX.baseSpeed 要乘上 (1 + SX.partyBoost(m))：好感加速只從步速的這個入口進來，不能改走路節奏（GAIT）');
    if (!/SX\.partyBoost = m => m && m\.id === affBoostNow\.mt \? affBoostNow\.v : 0;/.test(so)) out.push('js/social.js 的 SX.partyBoost 每格都會被讀：只能回 affSync 算好的數字（affBoostNow），不能每格去好友清單找');
    if ((so.match(/'\/affinity/g) || []).length !== 3) out.push('js/social.js 送好感只能在 affFlush（滿一段距離、登頂、離開時）和 affLike（按愛心）：不能每格、每秒送');
    // 體能上限：只在 data.js 算
    if (!/SX\.fitBonus = sv => Math\.min\(SX\.fitMax\(\) - 1,/.test(d) || (d.match(/SX\.fitMax\s*=/g) || []).length !== 1 || /SX\.fitMax\s*=/.test(g + so)) out.push('體能上限只能在 js/data.js 的 SX.fitMax 算（SX.FIT.MAX + 一輩子的山友），SX.fitBonus 要用 SX.fitMax() - 1 夾住');
    const keep = SX.lifeMates; SX.lifeMates = () => 9; const m9 = SX.fitMax(); SX.lifeMates = () => 1; const m1 = SX.fitMax(); SX.lifeMates = keep;
    if (Math.abs(m9 - 2.05) > 1e-9 || Math.abs(m1 - 2.01) > 1e-9) out.push(`體能上限：每位 Lv10 好友 +0.01、最多 +0.05（1 位 ${m1}、9 位 ${m9}，應該是 2.01、2.05）：看 SX.FIT.LIFE_PER／LIFE_MAX`);
    return out;
  }],
  ['去背只在轉檔時做一次、而且圖裡沒有洋紅：art/process.ps1 用 art/despill.js 去背，遊戲載入時不改顏色，art/*.webp 掃不到洋紅', () => {
    const out = [];
    // 2026-11-24：登山客帽沿、睡墊邊一圈粉紅褐色。根本原因：ffmpeg colorkey 只把底變透明、不改邊緣顏色，縮圖時又把透明處底下的洋紅平均進邊緣，
    // 遊戲載入時的 despill 只會扣「紅、藍比綠多的部分」，卡其、橘色這種紅多藍少的邊扣不乾淨
    const ps = read('art/process.ps1'), aj = read('js/art.js');
    if (!exists('art/despill.js')) out.push('少了 art/despill.js：洋紅底的去背算法只能寫在這一支（原尺寸解混色＋透明處填圖的顏色），轉檔和角色繪圖包匯出都用它');
    if (/colorkey/.test(ps)) out.push('art/process.ps1 又用了 ffmpeg colorkey 去背：colorkey 只改透明度、邊緣的洋紅混色留著，縮圖時還會把透明處底下的洋紅平均進邊緣。透明圖要用 & $node (Join-Path $here \'despill.js\') 原圖 輸出 上限');
    if (!/despill\.js'\) \$_\.FullName \$tmp \$max/.test(ps)) out.push('art/process.ps1 的透明圖要用 art/despill.js 轉（& $node (Join-Path $here \'despill.js\') $_.FullName $tmp $max）：去背只能有這一個算法');
    if (/function despill|putImageData/.test(aj)) out.push('js/art.js 在載入時改圖的顏色（despill／putImageData）：去背只在 art/despill.js 轉檔時做一次，兩邊各做一套會互相打架，手機載入也多花一兩秒。要改去背就改 art/despill.js，再跑 .\\art\\process.ps1');
    let bad;
    try { bad = require('./artscan.js').scan(); }
    catch (e) { return out.concat('tools/artscan.js 掃不了 art/*.webp（要有 ffmpeg、ffprobe）：' + String(e.message).split('\n')[0]); }
    for (const id of Object.keys(bad)) out.push(`art/${id}.webp 還有 ${bad[id]} 個洋紅像素：這張圖不是用 art/despill.js 轉的（或原圖的洋紅解不開）。在 art/raw 放原圖後跑 .\\art\\process.ps1；如果是真的粉紅花，把名字加進 art/despill.js 的 PINK_ART`);
    return out;
  }],
  ['好友跟隨（隊伍）：人數上限、隊長多久沒上線就交接只在伺服器 TEAM 定義一次；全隊名額一句 SQL 全有或全無；能選的山（交集）只在 teamPick 算；寶物分配每支手機算出一樣', () => {
    // 2026-11-24 主人定案「好友跟隨」（docs/好友跟隨與好感度.md 第二節）。根本風險：
    // 一、上限或交接時間在遊戲端再寫一份，改一邊另一邊悄悄不一樣（畫面寫 5／6、伺服器其實收 8 人）；
    // 二、全隊名額一人一句分開登記，名額只夠一半時有人登記了、有人沒有，出發卡在半路；
    // 三、交集在畫面和出發兩處各算一次，畫面說能選、按下去卻被擋（或反過來）；
    // 四、寶物用 Math.random 或隊員順序不固定，兩支手機分到的不一樣（有的寶物兩人都拿到、有的沒人拿到）
    const out = [], s = read('server/src/index.js'), g = read('js/game.js'), t = read('js/trail.js');
    const so = read('js/social.js').replace(/async function fakeApi\([\s\S]*?\r?\n  \}\r?\n/, '');   // 假伺服器（開發測試）的假數字不算
    // 1. 上限、交接時間只在 TEAM 一處
    const defs = s.match(/^const TEAM = \{/gm) || [], body = (s.match(/^const TEAM = (\{[\s\S]*?\n\});/m) || [])[1];
    let T = null; try { T = body && vm.runInNewContext('(' + body + ')'); } catch (e) { out.push('server/src/index.js 的 TEAM 讀不出來：' + e.message); }
    if (defs.length !== 1 || !T) out.push(`server/src/index.js 要剛好有一個 const TEAM = { … }（現在 ${defs.length} 個）：隊伍的規則只寫在這一處`);
    else {
      if (!(T.MAX >= 2)) out.push(`server/src/index.js 的 TEAM.MAX 是 ${T.MAX}：隊伍人數上限要是 2 以上的數字`);
      if (!(T.LEADER_AWAY_MS > 0)) out.push(`server/src/index.js 的 TEAM.LEADER_AWAY_MS 是 ${T.LEADER_AWAY_MS}：隊長多久沒上線就交接要是大於 0 的毫秒數`);
    }
    if (!/\(SELECT COUNT\(\*\) FROM team_members WHERE team = \?2\) < \?4/.test(s) || !/\.bind\(me\.id, inv\.team, now\(\), TEAM\.MAX, inv\.id\)/.test(s)) out.push('server/src/index.js 接受邀請要用一句有條件的 INSERT INTO team_members（隊伍人數 < TEAM.MAX 才寫進去）：先查人數再寫是兩步，兩個人同時接受會超過上限');
    if (!/max: TEAM\.MAX/.test(s)) out.push('server/src/index.js 的隊伍資料（teamPayload）要把上限用 max: TEAM.MAX 回給遊戲端，遊戲端不另外寫數字');
    if (!/teamMax = d\.max/.test(so) || /teamMax\s*=\s*[1-9]|／6|\/ ?6\b/.test(so.replace(/\/\/.*$/gm, ''))) out.push('js/social.js 的隊伍人數上限只能用伺服器回的 max（teamMax = d.max），不要寫死 6');
    if (!/WHERE teams\.id = \?1 AND \(SELECT seen FROM players WHERE id = teams\.leader\) < \?2 - \?3/.test(s) || !/\.bind\(team, t, TEAM\.LEADER_AWAY_MS\)/.test(s)) out.push('server/src/index.js 隊長交接要用一句有條件的 UPDATE teams（原隊長 seen 早於 現在 − TEAM.LEADER_AWAY_MS 才換），時間只用 TEAM.LEADER_AWAY_MS');
    if (!/for \(const o of away\) await teamHandover\(/.test(s)) out.push('server/src/index.js 的排程（scheduled）要跑 teamHandover：隊長一直沒上線、隊員也沒打開隊伍畫面時，才會照時間交接');
    // 2. 全隊名額：跟一個人登記同一句 SQL（quotaClaim），一群人「已經用掉的＋還沒登記的」不超過名額才整批寫進去
    if (!/AS need\) g ON g\.need <= \?5/.test(s) || !/FROM json_each\(\?3\) j/.test(s)) out.push('server/src/index.js 的 quotaClaim 要用 json_each 一次寫一群人，並用「已經用掉的＋這群人還沒登記的 <= 名額」（AS need) g ON g.need <= ?5）把關：名額不夠全隊用就一個都不寫');
    const go = s.slice(s.indexOf("path === '/api/team/go'"), s.indexOf("path === '/api/team/leave'"));
    const qi = go.indexOf('await quotaClaim(env, key, mem.map(p => p.id), t)'), ui = go.indexOf('UPDATE teams SET trip = trip + 1');
    if (qi < 0 || ui < 0 || qi > ui) out.push('server/src/index.js 的 /api/team/go：要先用 quotaClaim(env, key, mem.map(p => p.id), t) 幫全隊一次登記，成功才用有條件的 UPDATE teams SET trip = trip + 1 出發');
    if (!/AND \(SELECT COUNT\(\*\) FROM team_members WHERE team = \?1\) = \?4 RETURNING trip/.test(go)) out.push('server/src/index.js 的 /api/team/go 出發要確認隊伍還是剛剛算交集、登記名額的那幾個人（COUNT = ?4），不然中途有人加入會沒登記到名額');
    // 3. 交集只在 teamPick
    if ((s.match(/function teamPick\(/g) || []).length !== 1 || !/pick: tm\.leader === me\.id && \(!cur \|\| cur\.done\) \? teamPick\(mem\)/.test(s) || !/const mem = await teamMembers\(env, tm\.id\), pk = teamPick\(mem\);\s*\r?\n\s*if \(!pk\.ok\.includes\(mt\)\)/.test(s)) out.push('server/src/index.js 能選的山（全隊交集）只能在 teamPick 算一次：隊伍畫面（pick）和出發（/api/team/go 的 pk.ok.includes）都用它');
    if (/\bunlocks\b[^\n]*\bfilter\b|JSON\.parse\([^)]*unlocks/.test(so + g)) out.push('js/ 自己算全隊交集（拿隊員的 unlocks 來比）：交集只在伺服器 teamPick 算，遊戲端只畫 team.pick 的 ok／lack');
    if (!/P\.ok\.includes\(m\.id\)/.test(so) || !/P\.lack\[m\.id\]/.test(so)) out.push('js/social.js 的隊長選山清單要照伺服器回的 team.pick（ok 能選、lack 寫誰還沒解鎖）');
    // 4. 寶物：每支手機算出一樣（固定亂數、名單排序、總數 = 每人平均 × 人數）
    const ids = ['b7', 'a1', 'c3'], pk = r => Math.floor(r() * 1e6), mt = SX.MOUNTAINS.find(m => SX.teamPer(m) >= 2) || SX.MOUNTAINS[0];
    if (typeof SX.teamSplit !== 'function' || typeof SX.teamPer !== 'function') out.push('js/data.js 要有 SX.teamPer（每人平均幾件）和 SX.teamSplit（全隊寶物怎麼分）');
    else {
      const a = SX.teamSplit('tm1', mt.id, '2026-11-24', ids, pk), b = SX.teamSplit('tm1', mt.id, '2026-11-24', ids.slice().reverse(), pk), c = SX.teamSplit('tm2', mt.id, '2026-11-24', ids, pk);
      const n = Object.values(a).reduce((x, L) => x + L.length, 0);
      if (JSON.stringify(a) !== JSON.stringify(b)) out.push('SX.teamSplit：隊員順序不同時分到的不一樣：名單要先排序，每支手機才算出一樣的結果');
      if (n !== SX.teamPer(mt) * ids.length) out.push(`SX.teamSplit：全隊寶物總數是 ${n}，應該是每人平均 ${SX.teamPer(mt)} 件 × ${ids.length} 人`);
      if (JSON.stringify(a) === JSON.stringify(c)) out.push('SX.teamSplit：換了隊伍代號結果還一樣：亂數種子要用「隊伍代號＋山＋日期」');
    }
    if (/Math\.random/.test((d => d.slice(d.indexOf('SX.teamSplit'), d.indexOf('SX.teamSplit') + 600))(read('js/data.js')))) out.push('js/data.js 的 SX.teamSplit 用了 Math.random：每支手機會分得不一樣，要用 SX.rng(SX.hash(種子))');
    if (!/SX\.teamSplit\(info\.team, info\.mountain, info\.day, info\.members, r => rollTreasure\(info\.mountain, null, r, date\)\)/.test(g) || !/let r = \(rnd \|\| Math\.random\)\(\) \* sum;/.test(g)) out.push('js/game.js 的 teamShare 要用 SX.teamSplit，每件寶物用同一串亂數挑（rollTreasure 的 rnd、那一趟的日期），名單用伺服器寫死的 info.members');
    if (!/const TG = SX\.TREASURE_GAP;/.test(t)) out.push('js/trail.js 放寶物的間隔要用 SX.TREASURE_GAP：「每人平均幾件」（SX.teamPer）照同一份數字算');
    return out;
  }],
  ['爬山聊天泡泡、同山遇見山友：聊天規則跟廣場同一份、遇見的範圍和最多幾人各只定義一次、位置每 10 秒送一次（不是每格）、同山房間不寫儲存只轉給附近的人', () => {
    // 2026-11-24 新增「爬山聊天泡泡」（隊伍聊天）和「同山遇見山友」。根本風險：
    // 一、聊天字數、冒幾秒、對話框在登山畫面再寫一份，跟廣場改一邊另一邊悄悄不一樣；
    // 二、範圍（200 m）在伺服器和遊戲端各寫一份，畫出來的和伺服器轉來的對不上；最多幾人寫在好幾處；
    // 三、位置在畫面每格（trail.js）送出去，或同山房間每筆都寫儲存／轉給全山的人，Cloudflare 免費額度很快用完、陌生人也拿到不該拿的位置
    const out = [], strip = x => x.replace(/\r\n/g, '\n').replace(/\/\/[^\n]*/g, '');
    const s = strip(read('server/src/index.js')), c = strip(read('js/social.js')), t = strip(read('js/trail.js')), pz = strip(read('js/plaza.js'));
    // 1. 聊天規則一份：伺服器 SAY_MAX 一處、聊天處理只有一段；遊戲端輸入框都用伺服器給的 sayMax；冒字只在 plaza.js 的 P.bubble／SAY_MS
    if ((s.match(/\bSAY_MAX = \d+/g) || []).length !== 1 || (s.match(/d\.type === 'chat'/g) || []).length !== 1 || !/cleanText\(d\.text\)\.slice\(0, SAY_MAX\)/.test(s)) out.push("server/src/index.js 的聊天要只有一段 d.type === 'chat'（廣場和隊伍共用），字數只用 SAY_MAX（定義一次）＋ cleanText 過濾：隊伍聊天另外寫一份規則，兩邊會不一樣。把隊伍聊天併回同一段");
    if (!/if \(!a\.party\) \{[^}]*storage\.put\('hist'/.test(s)) out.push("server/src/index.js 只有廣場存聊天紀錄（if (!a.party) { … storage.put('hist' … }）：隊伍聊天每句都寫儲存會吃掉每天的免費寫入");
    const inputs = c.match(/<input id="(chatTxt|tcTxt)"[^>]*>/g) || [];
    if (inputs.length !== 2 || inputs.some(x => !/maxlength="\$\{sayMax\}"/.test(x))) out.push('js/social.js 廣場（chatTxt）和隊伍（tcTxt）的聊天輸入框都要 maxlength="${sayMax}"（伺服器 hello 給的 SAY_MAX），不要寫死數字');
    if ((pz.match(/const SAY_MS = /g) || []).length !== 1 || !/P\.bubble = function/.test(pz) || !/P\.SAY_MS = SAY_MS/.test(pz)) out.push('js/plaza.js 要有唯一的 SAY_MS 和 P.bubble（頭上冒字），並用 P.SAY_MS 給登山畫面用');
    if (/\bSAY_MS\s*=|\b5000\b/.test(t) || !/P\.bubble\(ctx,/.test(t)) out.push('js/trail.js 的聊天泡泡要用 SX.plaza.bubble 畫、SX.plaza.SAY_MS 決定冒多久，不要自己再寫一份對話框或秒數');
    // 2. 範圍只在伺服器 MT_NEAR（hello 給遊戲端），最多幾人只在 social.js 的 STRANGER_MAX
    const near = (s.match(/\bMT_NEAR = (\d+)/) || [])[1];
    if ((s.match(/\bMT_NEAR = /g) || []).length !== 1 || !near) out.push(`server/src/index.js 要剛好定義一次 MT_NEAR = 數字（現在 ${near || '沒有'}）：同山遇見山友的範圍只寫在這裡，要改先問主人`);
    if (!/type: 'hello'[^\n]*near: MT_NEAR/.test(s) || !/mNear = d\.near/.test(c)) out.push('同山房間的 hello 要帶 near: MT_NEAR，js/social.js 用 mNear = d.near：範圍只有伺服器一個來源');
    if (/\b200\b/.test((c.match(/function strangerDraw\(\)\{[\s\S]*?\n  \}/) || [''])[0])) out.push('js/social.js 的 strangerDraw 寫死了 200：範圍要用伺服器給的 mNear');
    if ((c.match(/\bSTRANGER_MAX = /g) || []).length !== 1 || !/\bSTRANGER_MAX = \d+\b/.test(c) || !/\.slice\(0, STRANGER_MAX\)/.test(c)) out.push('js/social.js 要剛好定義一次 STRANGER_MAX = 數字，並在 strangerDraw 用 .slice(0, STRANGER_MAX) 挑最近的幾位：最多幾人只寫這一處，要改先問主人');
    if (!/function nearSend\(|nearSend\(msg, except, d0/.test(s) || !/Math\.abs\(b\.state\.dist - d0\) <= MT_NEAR/.test(s)) out.push('server/src/index.js 同山房間的位置要用 nearSend 只轉給前後 MT_NEAR 公尺內的人：轉給全山的人訊息多、陌生人也拿到遠處的人在哪');
    const mtBody = (s.match(/mtState\(ws, a, d\)\{[\s\S]*?\n  \}/) || [''])[0] + (s.match(/if \(a\.mt\) \{\s*\n\s*if \(d\.type === 'state'\) this\.mtState[\s\S]*?\n      return;\n    \}/) || [''])[0];
    if (!/this\.mtState\(ws, a, d\)/.test(mtBody) || /storage\./.test(mtBody)) out.push('server/src/index.js 同山房間（mtState、webSocketMessage 的 a.mt 那段）不能讀寫儲存：每筆位置都寫儲存會吃光免費額度，位置只放在連線的 attachment');
    if (!/old && t - old\.t < MT_STATE_MIN_MS\) return/.test(s)) out.push('server/src/index.js 的 mtState 要擋掉比 MT_STATE_MIN_MS 還快的位置（不轉送）：亂送的手機不會讓房間一直醒著');
    // 3. 不是每格送：trail.js 不碰網路；同山位置只在每秒一次的 tick 裡、照 PARTY_STATE_MS 節流
    if (/\.send\(|fetch\(|WebSocket|SX\.social/.test(t)) out.push('js/trail.js 出現送資料（.send／fetch／WebSocket／SX.social）：登山畫面每格都在跑，連線只能在 social.js 每秒一次的 tick 裡做');
    if (/requestAnimationFrame/.test(c)) out.push('js/social.js 出現 requestAnimationFrame：連線的東西不能每格跑，用每秒一次的 tick');
    if (!/if \(Date\.now\(\) - mStateT >= PARTY_STATE_MS\) mtSend\(M, st\)/.test(c) || !/mtTick\(M, st, climbing\)/.test(c)) out.push('js/social.js 同山遇見山友的位置要在 tick 裡的 mtTick 送、照 PARTY_STATE_MS（10 秒）節流：if (Date.now() - mStateT >= PARTY_STATE_MS) mtSend(M, st)');
    if (!/visibilitychange[\s\S]{0,120}mtClose\(\)/.test(c) || !/!climbing \|\| !acct \|\| FAKE \|\| document\.hidden/.test(c)) out.push('js/social.js 離開登山畫面、切到背景時要離開同山房間（visibilitychange 呼叫 mtClose、mtTick 在 !climbing 或 document.hidden 時關掉）：不然關著畫面還一直佔著房間');
    return out;
  }],
  ['稀有奇遇主要在線上：關著遊戲時補抽的奇遇只有小機率抽到 rare 的', () => {
    // 2026-11-24 主人：有幾個一定要玩家在線才可能遇到（稀有奇遇 rare:true）。2026-12-16 主人照兩年模擬推薦改成：關著遊戲也有小機率（AWAY_RARE_P，最多 0.3），開著遊戲還是比較容易遇到
    const g = read('js/game.js'), out = [], p = +((g.match(/const AWAY_RARE_P = ([\d.]+)/) || [])[1]);
    if (!g.includes('function pickEncounterAt(mid, f, wx, skip, date, away)') || !g.includes('noRare = away && Math.random() >= AWAY_RARE_P') || !g.includes('!(noRare && e.rare)')) out.push('js/game.js 的 pickEncounterAt 要有 away 參數，關著遊戲時只有 AWAY_RARE_P 的機率能抽到稀有奇遇（noRare && e.rare 排除）');
    if (!(p > 0 && p <= 0.3)) out.push('AWAY_RARE_P 要大於 0、最多 0.3：關著遊戲遇到稀有奇遇要比開著遊戲難');
    if (!g.includes('pickEncounterAt(m.id, f, calcWx(m.id, ts, f), a.enc, new Date(ts), true)')) out.push('js/game.js 關著遊戲時補抽奇遇（composeAway）要傳 away = true：不然稀有奇遇在離線時也會被抽到');
    if (!SX.ENCOUNTERS.some(e => e.rare)) out.push('js/data.js 沒有任何 rare:true 的奇遇：線上限定的奇遇就是用 rare 標的');
    return out;
  }],
  ['地圖山脈牌：山脈只在 data.js 定義一次、每座山都對得到山脈；旗子排位／收合只在鏡頭倍率等變了才算，不在每格算', () => {
    // 2026-11-24 為了之後加很多百岳：地圖拉遠旗子會擠，同山脈的旗子收成「山脈牌」，還擠的依重要度留旗子、其餘縮成小圓點（js/worldmap.js 的 buildView）
    const out = [], w = read('js/worldmap.js').replace(/\r\n/g, '\n'), d = read('js/data.js');   // 換行字元統一（Windows 存檔是 CRLF，下面的比對用 \n）
    // 1. 山脈資料只有一個來源：SX.RANGES（id 不重複），山的 range 只寫在山群或不在山群裡的山身上
    if ((d.match(/^SX\.RANGES = \[/gm) || []).length !== 1 || !Array.isArray(SX.RANGES) || !SX.RANGES.length) out.push('js/data.js 要剛好定義一次 SX.RANGES（山脈清單）：山脈名字只寫在這裡，不要在別處另外列一份');
    else {
      const ids = SX.RANGES.map(r => r.id);
      if (new Set(ids).size !== ids.length) out.push('SX.RANGES 有重複的山脈 id：每個山脈只能定義一次');
      SX.RANGES.forEach(r => { if (!r.name) out.push('SX.RANGES 的 ' + r.id + ' 沒有 name'); });
      SX.GROUPS.forEach(g => { if (!SX.RANGE[g.range]) out.push('山群 ' + g.id + ' 的 range 「' + g.range + '」不在 SX.RANGES：每個山群都要指到一個山脈'); });
      SX.MOUNTAINS.forEach(m => {
        if (m.group && m.range) out.push(m.id + ' 在山群裡卻又寫了自己的 range：山群裡的山一律用山群的山脈（SX.rangeOf），不要抄一份');
        if (!SX.RANGE[SX.rangeOf(m.id)]) out.push(m.id + ' 找不到山脈：不在山群裡的山要寫 range（山脈代號見 SX.RANGES），山群要在 SX.GROUPS 寫 range');
      });
      SX.PINS.forEach(p => { if (!SX.RANGE[p.range]) out.push('地圖旗子 ' + p.id + ' 沒有山脈（SX.PINS 的 range 來自山或山群）：地圖收合山脈牌會找不到它'); });
      const lit = ids.filter(id => new RegExp("['\"]" + id + "['\"]").test(w));
      if (lit.length) out.push('js/worldmap.js 寫死了山脈代號 ' + lit.join('、') + '：山脈只能從 SX.RANGES 讀，不要在地圖程式裡另外列');
    }
    // 2. 排位、山脈牌、小圓點只在 getView 裡（倍率／資料／尺寸／選中的山變了才重算）；render 每格只讀結果
    const render = (w.match(/function render\(t\)\{[\s\S]*?\n\}\n/) || [''])[0], frame = (w.match(/function frame\(now\)\{[\s\S]*?\n\}\n/) || [''])[0];
    if (!render || !frame) out.push('js/worldmap.js 找不到 render 或 frame 函式，這條規則要跟著更新');
    if (/layoutPins\(|buildView\(|rangeItem\(/.test(render + frame)) out.push('js/worldmap.js 的 render／frame（每格都跑）直接呼叫了 layoutPins／buildView：旗子擠不擠、收不收成山脈牌要透過 getView() 取快取，只在倍率等變了才重算，不然手機每格都在做碰撞運算');
    if (!/getView\(\)/.test(render)) out.push('js/worldmap.js 的 render 要用 getView() 拿旗子排位結果');
    if ((w.match(/buildView\(\)/g) || []).length !== 2) out.push('js/worldmap.js 的 buildView 只能在 getView 裡呼叫一次（加上它自己的定義）：不要在別處重算');
    if (!/const key = Math\.round\(S\.cam\.z \/ VIEW_ZSTEP\)/.test(w)) out.push('js/worldmap.js 的 getView 要用倍率（依 VIEW_ZSTEP 量化）當快取鍵：倍率沒怎麼變就不重算');
    // 3. 重要度順序：正在爬 > 可爬沒爬過 > 可爬爬過 > 還沒解鎖
    const rk = (w.match(/function pinRank\(m\)\{[\s\S]*?\n\}/) || [''])[0];
    if (!/return 0;[\s\S]*st\.locked \? 3 : st\.done \? 2 : 1/.test(rk)) out.push('js/worldmap.js 的 pinRank 要是：正在爬 0、可爬沒爬過 1、可爬爬過 2、還沒解鎖 3（旗子擠的時候照這個留旗子）');
    return out;
  }],
  ['寵物大小只寫在 PET_H 一處：飛行、坐著都從 PET_H 乘倍數', () => {
    // 2026-11-24 主人回報柴犬比黑熊大很多、藍鵲像一個藍色小人：寵物的高度分散在好幾個地方寫數字（飛行圖另外寫 62 公分、坐著另外乘 0.95）
    const s = read('js/trail.js'), out = [];
    const m = s.match(/const PET_H = \{([^}]*)\}/);
    if (!m) { out.push('trail.js 要有 const PET_H = { … }：每隻寵物畫多高（公分）只寫在這裡'); return out; }
    const H = {}; m[1].replace(/(\w+):\s*([\d.]+)/g, (_, k, v) => { H[k] = +v; });
    if (!(H.bear > H.shiba && H.bear > H.leopardcat && Math.min(H.shiba, H.leopardcat) > H.magpie && Math.abs(H.shiba - H.leopardcat) <= 8)) out.push('trail.js 的 PET_H：大小要照真實比例 小黑熊 > 柴犬 ≈ 石虎（差 8 公分內）> 藍鵲，現在是 ' + JSON.stringify(H));
    const fly = (s.match(/const PET_FLY = \{[^\n]*\}/) || [''])[0];
    if (/\bh:\s*\d/.test(fly)) out.push('trail.js 的 PET_FLY：不要另外寫飛行圖的高度 h，用 PET_H.magpie × PET_FLY.k');
    if (/artFrame\(ctx, (sit|fly)[^;]*\b0\.95\b/.test(s) || /PET_H\.magpie \* 0\.95|h \* 0\.95/.test(s)) out.push('trail.js：寵物坐著的高度用 PET_SIT，不要另外寫 0.95');
    if (!/GAIT\.walkHz \/ 2 \* \(PET_GAIT\[id\]/.test(s)) out.push('trail.js 的 petStride：寵物的步伐節奏要從登山客的步頻（GAIT.walkHz）乘 PET_GAIT 的倍數來，不另外寫每秒幾輪');
    return out;
  }],
  ['登山客每一格只有一個人：隔壁格的手、登山杖越過格線漏進來的碎片不會跟著畫出來（tools/framecheck.js 照遊戲量完、擦完的結果看）', () => {
    // 2026-12-23 主人同意清掉轉彎時浮著的那截手（hiker_turn16、hiker_rain_turn16）。下面幾張同一次掃到、還在等主人決定要不要一起清：
    // hiker_rain_walk 最底下那條淡白線（不是隔壁漏進來的）清掉的話世界地圖上的人會變高一點。決定前先不算
    const PENDING = { hiker_rain_walk:1 };   // 小跳、跳一下四張（hop4、jump4）已經擦掉，只剩這張待決定
    let r; try { r = JSON.parse(execFileSync(process.execPath, [path.join(ROOT, 'tools/framecheck.js'), ROOT], { maxBuffer:1 << 24 }).toString()); }
    catch (e) { return ['tools/framecheck.js 跑不起來（要有 ffmpeg、ffprobe）：' + String(e.message).split('\n')[0]]; }
    return r.filter(x => !PENDING[x.id]).map(x => `art/${x.id}.webp 第 ${x.frame} 格畫出來的範圍裡有不屬於這個人的碎片（${x.px.join('、')} 像素，碰到格子邊、跟人不相連）：js/art.js 的 prep 量格子時要擦掉（原圖不改、不重畫）`);
  }],
  ['地圖頁的按鈕點了不能出錯：下方功能列、本週山景、山的木牌、新山開放通知、我的位置都真的點一次（tools/mapclick.js 用本機 Chrome 開遊戲去點）', () => {
    // 2026-12-23：地圖選單拿掉以後，「本週山景」按鈕還在叫已經不存在的函式，一點就出錯、卡片打不開，發布前一晚才發現。這種錯只有真的點下去才看得到
    let o; try { o = execFileSync(process.execPath, [path.join(ROOT, 'tools/mapclick.js'), ROOT], { maxBuffer:1 << 22 }).toString(); }
    catch (e) { o = e.stdout && e.stdout.toString(); if (!o || !/^\{/.test(o.trim())) return ['tools/mapclick.js 跑不起來（要有本機的 Chrome）：' + String(e.message).split('\n')[0]]; }
    const r = JSON.parse(o);
    return r.errors.map(x => `地圖頁「${x.step}」點了以後出錯：${x.error}`);
  }, 'deploy'],
  ['美術圖四周沒有雜點撐大裁切範圍（art/despill.js 清掉跟圖不相連、又小又淡的一小團）', () => {
    // 2026-11-24 山友大廳選中的分頁木牌比其他小一截、偏左上。根本原因：Gemini 浮水印和壓縮痕跡去背後在角落留下幾乎透明的 1 顆點，
    // 遊戲裁透明邊時把它算進圖的範圍，整張沒裁到。多格動作圖右下角也有，會撐大最後一格
    const out = [], dj = read('art/despill.js');
    if (!/\n\s*speck\(d, w, h\);/.test(dj)) out.push('art/despill.js 的 clean() 要呼叫 speck(d, w, h)：去背後跟圖不相連、又小又淡的雜點要整團清掉，不然遊戲裁透明邊會被撐大');
    let bad; try { bad = require('./artscan.js').scanEdge(); } catch (e) { return out.concat('tools/artscan.js 掃不了雜點（要有 ffmpeg、ffprobe）：' + String(e.message).split('\n')[0]); }
    for (const id of Object.keys(bad)) out.push(`art/${id}.webp 有雜點把裁切範圍撐大 ${bad[id]} 像素：在 art/raw 放原圖後跑 .\\art\\process.ps1（art/despill.js 的 speck 會清掉）；清不掉就調 SPECK_N／SPECK_A，不要在遊戲裡另外裁`);
    return out;
  }],
  ['山屋整修（維修模式）：時間只存在伺服器 maint 表；整修中伺服器只放行 /api/maint、/api/admin、/api/health；遊戲整個停住；管理金鑰只在 social.js 處理', () => {
    // 2026-11-24 主人：更新檔案時玩家不知道、一直異常斷線。定案：預約日期時間、整修中完全關閉、結束自動換新版。
    // 根本風險：一、時間寫在遊戲裡（改了要發新版才生效、各支手機不一樣）；二、伺服器沒擋，整修到一半舊版手機還在寫資料；
    // 三、遊戲畫面蓋住了但底下還在走、還在連線；四、管理金鑰的存法在審核和整修各寫一份
    const out = [], s = read('server/src/index.js'), mj = exists('js/maint.js') ? read('js/maint.js') : '', g = read('js/game.js'), so = read('js/social.js'), html = read('index.html');
    if (!mj) return ['少了 js/maint.js：山屋整修的預告、整修中畫面、結束自動換新版都寫在這一支'];
    if (!/FROM maint WHERE id = 1/.test(s) || !/MAINT_OPEN = \/\^\\\/api\\\/\(maint\$\|admin\\\/\|health\$\)\//.test(s)) out.push('server/src/index.js：維修時間要從資料庫 maint 表讀（maintGet），整修中只放行 MAINT_OPEN（/api/maint、/api/admin/…、/api/health），其他回 503');
    if (!/if \(!MAINT_OPEN\.test\(path\)\) \{ const m = await maintGet\(env\); if \(m && now\(\) >= m\.start\) return J\(env, req, \{[^}]*maint: true \}, 503\)/.test(s)) out.push('server/src/index.js：整修中（maint 的 start 過了）除了 MAINT_OPEN 一律回 503 { maint: true }，不然整修到一半舊版手機還在寫資料');
    if (/\b(start|eta)\s*:\s*\d{10,}/.test(mj) || /Date\.parse\('20\d\d/.test(mj)) out.push('js/maint.js 不准寫死維修時間：時間只存在伺服器，開發者選項「山屋整修」設定');
    if (!/apiFetch|fetch\(API \+ '\/maint'/.test(mj)) out.push('js/maint.js 要向伺服器問維修時間（fetch(API + \'/maint\')）');
    if (!/if \(SX\.maintOn\) return;/.test(g)) out.push('js/game.js 的 loop 要在整修中停住（if (SX.maintOn) return;）：畫面蓋住了但底下還在走路、存檔');
    if (/KEY_ADMIN|shanxing-admin-key/.test(mj) || !/SX\.social\.adminApi/.test(mj)) out.push('js/maint.js 的管理動作要用 SX.social.adminApi：管理金鑰只在 social.js 存取（adminKey），不要另外存一份');
    const iS = html.indexOf('js/social.js'), iM = html.indexOf('js/maint.js');
    if (iM < 0 || iM < iS) out.push('index.html 要在 js/social.js 之後載入 js/maint.js（要用 SX.social.adminApi、SX.game.notice）');
    if (!exists('server/migrate8.sql') || !/CREATE TABLE IF NOT EXISTS maint/.test(read('server/schema.sql'))) out.push('server/migrate8.sql 和 schema.sql 要有 maint 表');
    return out;
  }],
  ['iPhone 記憶體：每個畫面（地圖、山友大廳、登山畫面）解開的美術圖（含鏡射補光圖）最多不超過 SCREEN_MB，切畫面時兩個畫面加起來也不超過；登山畫面照每座山實際解開的圖算，每一座山都要過；只在網頁上顯示的圖一律用到才下載', () => {
    // 2026-11-24 iPhone Safari「重複發生問題」整頁當掉：開遊戲時把 254 張圖全部解開放在記憶體（約 540 MB）＋登山客、寵物鏡射補光圖（135 MB）。
    // 寶物卡、集印、介面木框、圖示只在網頁上顯示，卻也先解成畫布再裁邊。改成轉檔時裁邊、manifest 標 lazy（art/process.ps1 的 $htmlOnly）
    // 上限原本 450；2026-11-24 主人同意調成 480，讓廣場動作保留鏡射補光（光線不跟著人翻過來，多約 50 MB），之後靠「到哪個畫面才載哪些圖」降回來
    // 2026-11-24 主人同意改成「到哪個畫面才解開哪些圖」（js/artgroups.js，js/art.js 照它載入、離開一分鐘後放掉）：以前開遊戲就算一個總數（約 470 MB），
    // 現在每個畫面各算一次。算法跟以前一樣（每張圖 寬×高×4，有鏡射補光圖的 ×2），分組直接讀 js/artgroups.js（只有那一份）。
    // 每個畫面都用最壞的情況算：四隻寵物都在（自己＋登山畫面上隊友帶的）、下雨（雨衣版也解開）。
    // 切畫面時舊畫面的圖還留一分鐘，所以「兩個畫面加起來」也要在上限內；開遊戲第一次還要多解開網頁用的小圖（裁邊做好就放掉），也算進去
    // 2026-12-09 主人同意：登山畫面改成「每座山只解開自己的圖」（js/artgroups.js 的 MT，換山時上一座山專用的圖馬上放掉），
    // 這條檢查跟著改成每座山各算一次、每一座都要在上限內（以前把 21 座山的圖加在一起算）。上限沒動
    const SCREEN_MB = 480, out = [], ps = read('art/process.ps1'), aj = read('js/art.js');
    const hm = ps.match(/\$htmlOnly = '([^']+)'/);
    if (!hm) return ['art/process.ps1 要有 $htmlOnly（只在網頁上顯示的圖），而且 $lazy 要包含它、轉檔後用 art/trim.js 裁透明邊'];
    if (!/\$lazy = [^\n]*\+ \$htmlOnly/.test(ps) || !/\$name -match \$htmlOnly\) \{ & \$node \(Join-Path \$here 'trim\.js'\)/.test(ps)) out.push('art/process.ps1：$lazy 要包含 $htmlOnly，而且這些圖轉檔後要跑 art/trim.js 裁透明邊（遊戲不再先解成畫布裁邊）');
    const htmlOnly = new RegExp(hm[1]), rm = aj.match(/const RELIT = (\/.+?\/), RELIT_S/);
    if (!rm) return out.concat('js/art.js 找不到 RELIT（鏡射補光圖要做哪些圖）');
    if (!exists('js/artgroups.js')) return out.concat('少了 js/artgroups.js：每個畫面要解開哪些圖只寫在這裡（js/art.js、這條檢查都讀它）');
    const RELIT = eval(rm[1]), man = JSON.parse(read('art/manifest.json'));
    vm.runInContext(read('js/artgroups.js'), sandbox, { filename: 'js/artgroups.js' });
    const G = sandbox.SX.ART_GROUPS, all = man.filter(it => !it.lazy).map(it => it.file.replace(/\.[a-z]+$/, ''));
    const { execFileSync } = require('child_process'), crypto = require('crypto'), CF = path.join(__dirname, '.artmem.json');
    const key = crypto.createHash('sha1').update(JSON.stringify(man)).update('dims').digest('hex');
    let dims; try { const c = JSON.parse(fs.readFileSync(CF, 'utf8')); if (c.key === key) dims = c.dims; } catch (_) {}
    if (!dims) {
      dims = {};
      try {
        for (const it of man) { if (it.lazy) continue; const id = it.file.replace(/\.[a-z]+$/, '');
          dims[id] = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', path.join(ROOT, 'art', it.file)]).toString().trim().split(',').map(Number); }
      } catch (e) { return out.concat('量不了美術圖尺寸（要有 ffprobe）：' + String(e.message).split('\n')[0]); }
      fs.writeFileSync(CF, JSON.stringify({ key, dims }));
    }
    const mbOf = ids => Math.round([...new Set(ids)].reduce((b, id) => b + dims[id][0] * dims[id][1] * 4 * (RELIT.test(id) ? 2 : 1), 0) / 1e6);
    const worst = { pets: SX.PETS.map(p => p.id), rain: true }, scr = {};
    for (const s of G.SCREENS) if (s !== 'climb') scr[s] = G.ids(s, all, worst);
    const climb = SX.MOUNTAINS.map(m => ({ n: `登山畫面（${m.name}）`, ids: G.ids('climb', all, Object.assign({ mt: m }, worst)) }));
    const flat = G.SCREENS.filter(s => s !== 'climb').map(s => ({ n: s + ' 畫面', ids: scr[s] })), one = flat.concat(climb);
    const top = list => list.reduce((a, b) => (b.mb > a.mb ? b : a));
    const html = all.filter(id => G.HTML.test(id) && !/\.jpg$/.test(id));
    for (const x of one) { const mb = x.mb = mbOf(x.ids); if (mb > SCREEN_MB) out.push(`${x.n}要解開 ${mb} MB 的美術圖（上限 ${SCREEN_MB}）：iPhone 會整頁當掉。那個畫面（那座山）用不到的圖從 js/artgroups.js 拿掉；只在網頁上顯示的圖加進 art/process.ps1 的 $htmlOnly，不要把上限調高`); }
    const pair = [];
    for (let i = 0; i < flat.length; i++) for (const b of flat.slice(i + 1).concat(climb)) pair.push({ n: `${flat[i].n}＋${b.n}`, mb: mbOf(flat[i].ids.concat(b.ids)) });
    for (const p of pair) { const mb = p.mb;
      if (mb > SCREEN_MB) out.push(`${p.n} 互切（舊畫面的圖還留一分鐘）時解開 ${mb} MB（上限 ${SCREEN_MB}）：縮小其中一個畫面的圖，或縮短 js/art.js 的 IDLE_MS`); }
    const first = [{ n: 'lobby 畫面', ids: scr.lobby }].concat(climb).map(x => ({ n: x.n, mb: mbOf(x.ids.concat(html)) }));
    for (const x of first) { const mb = x.mb; if (mb > SCREEN_MB) out.push(`第一次開遊戲進 ${x.n}（還要做網頁用的小圖）時解開 ${mb} MB（上限 ${SCREEN_MB}）`); }
    if (process.argv.includes('--artmem')) { const t1 = top(climb), t2 = top(pair), t3 = top(first);
      console.log('每個畫面最多解開（MB）：' + flat.map(x => `${x.n} ${x.mb}`).join('、') + `、登山畫面最重的山 ${t1.n} ${t1.mb}；兩個畫面一起最重：${t2.n} ${t2.mb}；第一次開遊戲最重：${t3.n} ${t3.mb}；上限 ${SCREEN_MB}`);
      console.log('每座山（MB）：' + climb.map(x => `${x.n.slice(5, -1)} ${x.mb}`).join('、')); }
    for (const it of man) { const id = it.file.replace(/\.[a-z]+$/, ''); if (htmlOnly.test(id) && !it.lazy) out.push(`art/${it.file} 只在網頁上顯示，manifest 要標 lazy（跑 .\\art\\process.ps1）`); }
    // 2026-11-24：wx_（右上天氣）、emo_（廣場頭上的表情）被誤放進 $htmlOnly，畫布拿不到圖、退回手繪版。畫在畫布上的圖不准放進 $htmlOnly：
    // 畫布模組裡出現的圖名（或圖名開頭）、任何檔案裡 get／crop／drawFrame 直接寫的圖名，都不能符合 $htmlOnly
    const CANVAS = ['js/hud.js', 'js/trail.js', 'js/plaza.js', 'js/worldmap.js', 'js/look.js', 'js/clay.js', 'js/mtload.js'];
    for (const f of CANVAS) { if (!exists(f)) continue; const s = read(f).replace(/\/\/[^\n]*/g, '');
      for (const m of s.matchAll(/['"`]([a-z][a-z0-9]*_[a-z0-9_]*)['"`]/g)) if (htmlOnly.test(m[1])) out.push(`${f} 在畫布上用到「${m[1]}」，但 art/process.ps1 的 $htmlOnly 把它當成只在網頁上顯示（不解開、畫布拿不到）：把這組從 $htmlOnly 拿掉`); }
    for (const f of fs.readdirSync(path.join(ROOT, 'js')).filter(x => x.endsWith('.js'))) {
      const s = read('js/' + f);
      for (const m of s.matchAll(/\.(?:get|crop|drawFrame)\((?:[a-z]+, )?['"]([a-z][a-z0-9_]*)['"]/g)) if (htmlOnly.test(m[1])) out.push(`js/${f} 用畫布拿「${m[1]}」，但它在 $htmlOnly（只在網頁上顯示、不解開）：把這組從 art/process.ps1 的 $htmlOnly 拿掉`);
    }
    return out;
  }],
  ['美術圖到哪個畫面才解開：每張圖都有畫面要它、網頁上用的圖都有存好的裁邊版、量格子只有 art.js prep 一套、存起來的結果改版不會被清掉', () => {
    // 2026-11-24 開遊戲不再把 157 張圖全部解開、每次重新量格子（手機發燙耗電）：js/artgroups.js 說每個畫面要哪些圖，js/art.js 把量好的格子、
    // 鏡射補光圖、網頁用的裁邊小圖存在 Cache Storage（shanxing-prep），之後開遊戲直接用。會出錯的地方：
    // 一、新的圖沒有任何畫面要它 → 永遠不會解開，畫面一直用程式畫的備用圖；
    // 二、網頁上（SX.art.img／url、日記小圖示、教學圖示）用的圖不在 artgroups 的 HTML → 不在那個畫面時拿不到，閃回程式畫的 SVG；
    // 三、在別的地方又寫一套讀像素量格子 → 兩套結果不一樣；四、sw.js 改版時把 shanxing-prep 清掉 → 每次更新都要重新量
    const out = [], man = JSON.parse(read('art/manifest.json')), aj = read('js/art.js'), sw = read('sw.js'), g = read('js/game.js'), d = read('js/data.js');
    if (!exists('js/artgroups.js')) return ['少了 js/artgroups.js'];
    vm.runInContext(read('js/artgroups.js'), sandbox, { filename: 'js/artgroups.js' });
    const G = sandbox.SX.ART_GROUPS, worst = { pets: SX.PETS.map(p => p.id), rain: true }, lazy = {};
    man.forEach(it => { lazy[it.file.replace(/\.[a-z]+$/, '')] = !!it.lazy; });
    for (const id in lazy) if (!lazy[id] && !G.NONE.test(id) && !G.SCREENS.some(s => G.on(s, id, worst.pets, true))) out.push(`art 的 ${id} 沒有任何畫面要它（永遠不會解開）：在 js/artgroups.js 把它放進用到它的畫面；只在網頁上用的話放進 G.NONE＋G.HTML`);
    const used = new Set();
    for (const f of fs.readdirSync(path.join(ROOT, 'js')).filter(x => x.endsWith('.js'))) for (const m of read('js/' + f).matchAll(/(?:\.img|\.url|awIco)\(\s*['"]([a-z][a-z0-9_]*)['"]/g)) used.add(m[1]);
    for (const m of d.matchAll(/\bicon:'([a-z][a-z0-9_]*)'/g)) used.add(m[1]);
    for (const m of g.matchAll(/L\.push\(\[\s*'([a-z][a-z0-9_]*)'/g)) used.add(m[1]);
    for (const m of g.matchAll(/\?\s*'([a-z][a-z0-9_]*)'\s*:\s*nb \? '([a-z][a-z0-9_]*)'/g)) { used.add(m[1]); used.add(m[2]); }
    ['pet_shiba_face', 'emo_wave', 'wx_sun', 'face_happy'].forEach(id => used.add(id));   // 程式組出來的名字：寵物大頭照、廣場動作圖示、天氣小圖、狀態臉
    for (const id of used) if (id in lazy && !lazy[id] && !G.HTML.test(id)) out.push(`「${id}」放在網頁上（SX.art.img／url、日記或教學的小圖示），但 js/artgroups.js 的 HTML 沒有它：不在用它的畫面時拿不到，會閃回程式畫的圖。加進 G.HTML`);
    const pi = aj.indexOf('function prep('), pj = aj.indexOf('\nfunction ', pi + 10), rest = aj.slice(0, pi) + aj.slice(pj);
    if (pi < 0) out.push('js/art.js 要有 function prep（量格子、對齊只有這一套）');
    else if (/getImageData/.test(rest.replace(/function (relit|torsoX|bounds)\([\s\S]*?\n\}/g, ''))) out.push('js/art.js 在 prep 以外讀像素（getImageData）：量格子、對齊只能有 prep 一套，結果存起來重複用（KEY／meta.json），不要另外再量');
    if (!/const KEY = /.test(aj) || !/\[prep, relit, torsoX, bounds, sheetOf/.test(aj)) out.push('js/art.js 的 KEY 要包含 prep、relit、torsoX、bounds、sheetOf 的程式碼：改了量圖的算法，存起來的舊結果才會作廢、重新量');
    const st = (aj.match(/const STORE = '([^']+)'/) || [])[1], pc = (sw.match(/const PREP_CACHE = '([^']+)'/) || [])[1];
    if (!st || st !== pc || !/k !== PREP_CACHE/.test(sw)) out.push(`sw.js 改版時會把 js/art.js 存的「量好的格子、補光圖」（${st}）清掉：sw.js 要有 const PREP_CACHE = '${st}'，activate 時不刪它`);
    return out;
  }],
  ['路線和轉彎同步：右上地圖和登山畫面只用同一條 m.route（＋算出來的 m.routeM）；地圖轉幾度、在哪裡轉，畫面就同時同方向轉，地圖直的畫面就直的；路線地標對得上里程、OpenStreetMap 來源有標示', () => {
    // 2026-11-24 主人：「何時轉彎都要配合右上地圖的實際路線」「就算是畫虛擬的也是一樣」；真實路線取自 OpenStreetMap（ODbL）
    const d = read('js/data.js'), g = read('js/game.js'), t = read('js/trail.js'), out = [];
    // 1. 只有一個來源：routeM 只由 SX.routeMeters 算；畫面的彎只由 SX.routeTurns 算（trail.js 不另外加彎）
    if (/routeM\s*:/.test(d) || !/m\.routeM = SX\.routeMeters\(m\)/.test(d)) out.push('js/data.js 的 routeM（路線每個點走到第幾公尺）只能由 SX.routeMeters(m) 算出來，不要手寫一份');
    if (!/HUD\.setRoute\(M\.route, M\.routeM\)/.test(g)) out.push('js/game.js 要用 HUD.setRoute(M.route, M.routeM)：地圖上的位置要照路線的公尺數走，才跟畫面的彎同步');
    const bc = (t.match(/function buildCurves\(m\)\{[\s\S]*?\n\}/) || [''])[0];
    if (!/SX\.routeTurns\(m, SEG, N\)/.test(bc) || !/curve\[i\] = c \* SEG \+ WOBBLE \* w;/.test(bc) || (bc.match(/curve\[/g) || []).length !== 3) out.push('js/trail.js 的 buildCurves 只能用 SX.routeTurns(m, SEG, N) 的彎加上極小的 WOBBLE（curve[i] = c * SEG + WOBBLE * w），不准另外加地形彎：不然畫面會在地圖沒轉的地方轉彎');
    if (/\bcurve\[[^\]]+\]\s*(\+|-)?=/.test(t.replace(bc, ''))) out.push('js/trail.js 在 buildCurves 以外改了 curve：步道的彎只能在 buildCurves 由路線算');
    const wob = +((t.match(/const WOBBLE = ([\d.]+)/) || [])[1]);
    if (!(wob <= 0.003)) out.push(`js/trail.js 的 WOBBLE（${wob}）太大：小擺動要遠小於地圖上看得出的彎（不超過 0.003）`);
    for (const f of ['js/game.js', 'js/trail.js', 'js/hud.js']) if (/\.route(M)?\s*=[^=]/.test(read(f))) out.push(`${f} 改了 m.route／m.routeM：路線只能在 js/data.js 設定`);
    // 2. 每座山：routeM、地標、來源
    const credit = SX.SOURCES.credit || [], deg = 180 / Math.PI, SEGC = 1.6;
    for (const m of SX.MOUNTAINS) {
      const rt = m.route, rm = m.routeM, n = rt.length;
      if (!Array.isArray(rm) || rm.length !== n || rm[0] !== 0 || Math.abs(rm[n - 1] - m.dist) > 1e-6 || rm.some((v, i) => i && !(v > rm[i - 1]))) { out.push(`${m.id}：routeM 要從 0 一路變大到 dist（${m.dist}）`); continue; }
      for (const p of rt) if (p[2] != null && !m.waypoints.some(w => w.name === p[2])) out.push(`${m.id}：route 的點標了「${p[2]}」，但 waypoints 沒有這個地標（名字要一模一樣）`);
      if (m.routeSrc) {
        const c = credit.find(x => x.id === m.routeSrc);
        if (!c || !c.url || (m.routeSrc === 'osm' && !(/OpenStreetMap/.test(c.name) && /ODbL/.test(c.org)))) out.push(`${m.id}：routeSrc '${m.routeSrc}' 在 SX.SOURCES.credit 找不到有網址的來源（OpenStreetMap 要寫出 OpenStreetMap 和 ODbL）`);
        if (n < Math.ceil(m.dist / 50)) out.push(`${m.id}：真實路線只有 ${n} 個點，形狀太粗：遊戲里程每 50 公尺至少要一個點（${m.dist} 公尺要 ${Math.ceil(m.dist / 50)} 點）。從 OpenStreetMap 取完整步道幾何，簡化不要粗於約 50 公尺`);
        // 2026-11-24 主人：點數要從真實步道來，不准在直線上平均插點湊數（數量過了、形狀卻是假的）
        let fill = 0; for (let i = 1; i < n - 1; i++) { const ax = rt[i][0] - rt[i - 1][0], ay = rt[i][1] - rt[i - 1][1], bx = rt[i + 1][0] - rt[i][0], by = rt[i + 1][1] - rt[i][1], la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
          if (la && lb && Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by)) < 0.5 / deg && Math.abs(la - lb) / Math.max(la, lb) < 0.05) fill++; }
        if (fill >= 3 && fill / (n - 2) > 0.1) out.push(`${m.id}：路線有 ${fill} 組連續三點是一直線而且等距（占 ${(fill / (n - 2) * 100).toFixed(0)}%）：這是在直線上平均插點湊點數，不是真實步道。根本原因：真實點數不夠就用內插補。修法：從 OpenStreetMap 取完整步道幾何（每個真實轉折點），只做簡化、不要插點`);
        if (!/OpenStreetMap/.test((SX.SOURCES.mountain[m.id] || {}).note || '')) out.push(`${m.id}：SX.SOURCES.mountain 的 note 要寫出路線形狀取自 OpenStreetMap（給維護查）`);
        const cum = [0]; for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(rt[i][0] - rt[i - 1][0], rt[i][1] - rt[i - 1][1]));
        let worst = 0, at = 0; for (let i = 0; i < n; i++) { const dv = Math.abs(cum[i] / cum[n - 1] - rm[i] / m.dist); if (dv > worst) { worst = dv; at = i; } }
        if (worst > 0.1) out.push(`${m.id}：路線第 ${at} 點在地圖上走到全程 ${(cum[at] / cum[n - 1] * 100).toFixed(0)}%，遊戲里程卻是 ${(rm[at] / m.dist * 100).toFixed(0)}%（差超過 10%）：地標標錯點，或里程跟真實路線差太多`);
      }
      // 3. 轉彎同步：地圖每個 40 度以上的轉角，畫面在這個彎轉完所需的距離內（A 急轉角 90 度約前後 11 公尺）轉同方向、角度差不多；轉角的中心偏不超過 10 公尺；地圖直的地方畫面不轉（小於 3 度）
      const N = Math.ceil((m.dist + 320) / SEGC), cs = SX.routeTurns(m, SEGC, N), H = new Float64Array(N + 1);
      for (let j = 0; j < N; j++) H[j + 1] = H[j] + cs[j];
      const hv = x => H[Math.max(0, Math.min(N, Math.round(x / SEGC)))];
      const tv = []; for (let i = 1; i < n - 1; i++) { const ax = rt[i][0] - rt[i - 1][0], ay = rt[i][1] - rt[i - 1][1], bx = rt[i + 1][0] - rt[i][0], by = rt[i + 1][1] - rt[i][1]; tv.push({ m:rm[i], a:Math.atan2(ax * by - ay * bx, ax * bx + ay * by) }); }
      const radar = (a, b) => tv.reduce((s, v) => s + (v.m > a && v.m <= b ? v.a : 0), 0);
      const bad = [], st = SX.ROUTE_TURN.styles[SX.ROUTE_TURN.style];
      const ext = v => Math.abs(v.a) / (Math.PI / 2) * st.len / 2 + 2 * st.smooth + 3;   // 這個轉角在畫面上轉完要多長（照轉彎急緩）：A 急轉角的 90 度約前後 11 公尺
      for (const v of tv) {
        if (Math.abs(v.a) * deg < 40) continue;
        const w = Math.max(10, ext(v)), view = hv(v.m + w) - hv(v.m - w), r = radar(v.m - w, v.m + w);
        if (view * r <= 0 || Math.abs(view - r) * deg > Math.max(15, Math.abs(r) * deg * 0.25)) bad.push(`${Math.round(v.m)} 公尺地圖轉 ${Math.round(r * deg)} 度、畫面轉 ${Math.round(view * deg)} 度`);
        if (!tv.some(o => o !== v && Math.abs(o.m - v.m) < ext(v) + ext(o) + 5 && Math.abs(o.a) * deg >= 10)) {   // 前後沒有別的轉角混在一起：量畫面轉彎的中心在哪
          let sw = 0, sm = 0; for (let x = v.m - ext(v) - 5; x <= v.m + ext(v) + 5; x += SEGC) { const j = Math.round(x / SEGC); if (j >= 0 && j < N && cs[j] * v.a > 0) { sw += Math.abs(cs[j]); sm += Math.abs(cs[j]) * x; } }
          if (sw && Math.abs(sm / sw - v.m) > 10) bad.push(`${Math.round(v.m)} 公尺的轉角畫面晚了／早了 ${Math.round(sm / sw - v.m)} 公尺`);
        }
      }
      for (let x = 0; x <= m.dist; x += 5) if (!tv.some(v => Math.abs(v.m - x) <= 5 + ext(v) && Math.abs(v.a) * deg >= 2) &&Math.abs(hv(x + 5) - hv(x - 5)) * deg > 3) bad.push(`${x} 公尺地圖是直的，畫面卻轉了 ${Math.round((hv(x + 5) - hv(x - 5)) * deg)} 度`);
      if (bad.length) out.push(`${m.id} 轉彎沒跟地圖同步：${bad.slice(0, 3).join('；')}${bad.length > 3 ? `（共 ${bad.length} 處）` : ''}。彎只能由 SX.routeTurns 從路線算，不要在 trail.js 另外加彎`);
    }
    return out;
  }],
  ['舊畫法專用：轉彎的路段走同一套畫法（drawWorld），沒有轉彎專用的畫圖函式，巡檢用的測試掛鉤還在', () => {
    // 2026-11-24 主人：「修改急彎後，地形又出現破圖…之後有類似情形不准再發生地形破圖」「步道跟階梯也不允許破圖」
    const t = read('js/trail.js'), out = [];
    // 1. 轉彎只改彎度，畫面一律走同一套畫地面、霧、路緣的程式（沒有轉彎專用的畫法繞過它們）
    const w = (t.match(/function drawWorld\([\s\S]*?\n\}/) || [''])[0];
    for (const f of ['skirtEdge(', 'horizonBand(', 'softEdge(']) if (!w.includes(f)) out.push(`js/trail.js 的 drawWorld 沒有叫 ${f}…)：轉彎的路段也要走同一套淡入霧、路緣的畫法`);
    if (/function \w*(turn|bend|corner)\w*\([^)]*\)\s*\{[^}]*ctx\./i.test(t)) out.push('js/trail.js 有轉彎專用的畫圖函式：轉彎只能改彎度（curve），畫面一律用 drawWorld 同一套畫法');
    if (!/S\.auditSky = function/.test(t) || !/S\.auditGeo = function/.test(t) || !/if \(AUD\.sky\)/.test(t)) out.push('js/trail.js 少了巡檢用的測試掛鉤 S.auditSky／S.auditGeo（tools/turnaudit.js 靠它們找破圖）');
    return out;
  }],
  ['轉彎不破圖：轉彎巡檢（tools/turnaudit.js）的結果是現在的登山畫面程式和山的資料跑出來的、每座山都有、零個問題', () => {
    const t = read('js/trail.js'), out = [];
    // 2. 巡檢結果：最新、全部的山、零個問題
    const TA = require(path.join(__dirname, 'turnaudit.js'));
    let r = null; try { r = JSON.parse(fs.readFileSync(TA.OUT, 'utf8')); } catch (e) {}
    if (!r) { out.push('還沒有轉彎巡檢結果：跑 node tools/turnaudit.js，用 375×812 打開它印出的網址（分頁放前面），跑完會寫進 tools/.turnaudit.json'); return out; }
    if (r.key !== TA.key()) out.push('登山畫面程式（js/trail.js）、山的資料（SX.MOUNTAINS）或巡檢程式改過了，轉彎巡檢結果已經過期：重跑 node tools/turnaudit.js');
    const miss = SX.MOUNTAINS.map(m => m.id).filter(id => !(r.mountains || []).includes(id));
    if (miss.length) out.push(`轉彎巡檢少了這些山：${miss.join('、')}`);
    // 2026-11-24：路線點變密以後急彎變多，彎道的大樹、路旁樹叢在急彎時掃到鏡頭和登山客之間、整片蓋住人。所有路旁東西都走 drawSpr，在那裡依蓋住多少淡掉；巡檢每格量剩下還蓋住幾成
    const ds2 = (t.match(/function drawSpr\([\s\S]*?\n\}/) || [''])[0], pg = fs.readFileSync(path.join(__dirname, 'turnaudit.page.js'), 'utf8');
    if (!/heroFront[^\n]*heroCover\(/.test(ds2) || !/heroFront = !bart/.test(t) || !/S\.auditCov = function/.test(t)) out.push('js/trail.js 的 drawSpr 要在登山客畫完之後（heroFront）依 heroCover 蓋住他多少就淡掉多少，drawHero 畫完要設 heroFront，並留 S.auditCov 給巡檢：不然急彎時路旁的樹會整片蓋住登山客');
    if (!/S\.auditCov\(\)/.test(pg) || !/cov > 0\.5/.test(pg)) out.push('tools/turnaudit.page.js 每一格要讀 S.auditCov()，登山客被前面的東西蓋住超過 5 成就算破圖');
    if (r.fails && r.fails.length) out.push(`轉彎巡檢有 ${r.fails.length} 格破圖，例如 ${r.fails.slice(0, 3).map(f => `${f.id} ${f.corner} 公尺（${f.off >= 0 ? '+' : ''}${f.off}、${f.wx}）：${f.fail[0]}`).join('；')}。截圖在 tools/.turnaudit/，找出根本原因修好再重跑`);
    return out;
  }, 'deploy'],
  ['舊畫法專用：山腰台階：路兩邊的高低只在換山時由 buildShelf 算一次（shelfU 土坎多切多高、shelfS 地面再升降多少），地形 terrH 和土坎 bankA 都查這兩張表', () => {
    // 2026-11-24 主人要路兩邊不要永遠跟路一樣高（一邊高起來的苔草平台＋土坎、一邊往下的緩坡）。防範：高低在別處另外算一份，畫地面、種植物、路緣各用各的就會對不起來（植物浮在半空、土坎跟草唇錯開）
    const s = read('js/trail.js'), out = [];
    const fn = name => { const i = s.indexOf('function ' + name + '('); if (i < 0) return ''; const j = s.indexOf('\nfunction ', i + 10); return s.slice(i, j < 0 ? undefined : j); };
    const bs = fn('buildShelf'), soft = fn('buildSoft');
    if (!bs) return ['trail.js 要有 function buildShelf()：換山時算每段兩邊的山腰台階高低（shelfU、shelfS）'];
    if (!/buildShelf\(\)[\s\S]*bankA\[i \* 2\] = [^;]*shelfU\[i \* 2\]/.test(soft)) out.push('trail.js 的 buildSoft：要先叫 buildShelf()，再把 shelfU 加進每段的土坎高度 bankA（土坎、草唇、植物才會一起變高）');
    if ((s.match(/shelfK0\(/g) || []).length !== 2 || !/shelfK0\(/.test(bs)) out.push('trail.js：山腰台階的左右高低 shelfK0 只能在 buildShelf 裡用（換山時算一次），不要每格或在別處另外算');
    const w = s.replace(bs, '');
    if (/shelf[US]\[[^\]]+\]\s*=[^=]/.test(w)) out.push('trail.js：shelfU／shelfS 只能在 buildShelf 裡寫入（同一份資料只有一個來源）');
    if (!/shelfAt\(i, side\)/.test(fn('terrH'))) out.push('trail.js 的 terrH：路緣外的地面要加上 shelfAt(i, side)（山腰台階的緩坡升降），路旁東西都靠 terrH 種在地面上');
    return out;
  }],
  ['舊畫法專用：地面新貼圖（苔蘚垂掛 mossTex、大範圍草色起伏 macroTex）只在第一次用到時做一次存起來；每格畫的函式裡不准做新畫布、漸層、讀寫像素', () => {
    // 2026-11-24 山腰台階、草地起伏：手機效能第一。防範：每格畫地面時才做貼圖（建畫布、漸層、getImageData），手機一格就多好幾毫秒
    const s = read('js/trail.js'), out = [];
    const fn = name => { const i = s.indexOf('function ' + name + '('); if (i < 0) return ''; const j = s.indexOf('\nfunction ', i + 10); return s.slice(i, j < 0 ? undefined : j); };
    for (const name of ['mossTex', 'macroTex']) if (!/keep\('/.test(fn(name))) out.push(`trail.js 的 ${name}：貼圖要用 keep(...) 做一次存起來`);
    for (const name of ['drawWorld', 'bankFace', 'bankFill', 'softEdge', 'texSide', 'sideAff', 'drawSpr', 'plantAt', 'seatAt', 'wearRun', 'drawTurf']) {
      const b = fn(name).replace(/\/\/[^\n]*/g, '');
      if (!b) { out.push(`trail.js 找不到 function ${name}`); continue; }
      const hit = (b.match(/\bmk\(|create(Linear|Radial)Gradient|getImageData|putImageData|createImageData/g) || []);
      if (hit.length) out.push(`trail.js 的 ${name}（每格都會跑）：不准 ${[...new Set(hit)].join('、')}，貼圖要先做好存起來`);
    }
    return out;
  }],
  ['裝備系統：預設裝備不會壞（最差就是現在的速度）、壞了只會變慢或等天亮、修理便宜、總開關 SX.gearOn 關掉時完全照舊；清單、價格、規則的數字只寫在 data.js 一處', () => {
    // 2026-11-25 主人定的原則：預設裝備永遠能走、壞掉不處罰、修理便宜。這裡擋的是「調數字時不小心把玩家卡死或變成懲罰」
    const out = [], R = SX.GEAR_RULE, d = read('js/data.js'), g = read('js/game.js');
    if (!Array.isArray(SX.GEAR) || !R || !SX.COIN || typeof SX.gearFx !== 'function') return ['data.js 要有 SX.GEAR、SX.GEAR_RULE、SX.COIN 和 SX.gear* 函式（裝備系統的資料和算法只放 data.js）'];
    // 2026-11-25 主人決定裝備系統開給所有玩家：總開關要是開的；不能再留網址參數直接改山幣（試作時的 coin 參數）
    if (SX.gearOn !== true) out.push('SX.gearOn 要是 true：裝備系統已經開給所有玩家（要關掉先問主人）');
    if (SX.gearPace() !== 1) out.push('什麼都沒買、沒下雨時 SX.gearPace() 要回 1：預設裝備＝原本的速度');
    if (/coin=\(/.test(g) || /[?&]coin=/.test(g)) out.push('game.js 不能有網址參數 coin：玩家可以自己改山幣');
    if (!/SX\.baseSpeed\s*=[^\n]*\* SX\.gearPace\(\)/.test(d)) out.push('data.js 的 SX.baseSpeed 要乘 SX.gearPace()：裝備對步速的影響只能從 baseSpeed 這個入口進來');
    if (/gearPace\(/.test(g)) out.push('game.js 不能自己呼叫 SX.gearPace：步速一律用 baseSpeed(m)');
    if (!/const gw = SX\.gearOn \?/.test(g)) out.push('game.js 的 simulate 要用「const gw = SX.gearOn ? … : null」當開關：沒開時每一處都照舊');
    if (/price\s*:|RAIN_SLOW\s*[:=]|REPAIR_RATE\s*[:=]|PER_KM\s*[:=]/.test(g)) out.push('game.js 裡出現了裝備價格或規則的數字：這些只能寫在 data.js（SX.GEAR、SX.GEAR_RULE、SX.COIN），game.js 用讀的');
    const ids = new Set();
    for (const it of SX.GEAR) {
      if (ids.has(it.id)) out.push(`裝備代號重複：${it.id}`); ids.add(it.id);
      if (!SX.GEAR_SLOTS.some(x => x.id === it.slot)) out.push(`${it.name} 的欄位 ${it.slot} 不在 SX.GEAR_SLOTS 裡`);
      if (!it.text) out.push(`${it.name} 少了 text（裝備店上寫的效果）`);
      if (it.base) { if (it.price || it.wear || it.life) out.push(`預設裝備「${it.name}」不能有價格或耐久：預設裝備不會壞、不用買`); if (it.speed || it.stam || it.temp) out.push(`預設裝備「${it.name}」不能有加成：預設＝現在的速度`); }
      else {
        if (!(it.price > 0) || !(it.life > 0) || !['km','rainKm','snowKm','nightH'].includes(it.wear)) out.push(`${it.name} 要有 price、life（都大於 0）和 wear（km／rainKm／snowKm／nightH）`);
        for (const k of ['speed','stam','temp','rainTemp']) if (it[k] != null && !(it[k] > 0 && it[k] <= 0.5)) out.push(`${it.name} 的 ${k} 要在 0～0.5 之間（買來的裝備只能變好，不能變差）`);
      }
    }
    for (const sl of ['hat','lamp','pack','pole']) if (SX.GEAR.filter(x => x.slot === sl && x.base).length !== 1) out.push(`${sl} 這一格要剛好一件預設裝備（base:true）：沒有預設，裝備壞了就沒東西可用`);
    if (!(SX.gearBase('lamp').nightH > 0)) out.push('預設頭燈的 nightH 要大於 0：晚上出發至少要能走一段');
    if (!(R.RAIN_SLOW > 0 && R.RAIN_SLOW <= 0.2)) out.push('RAIN_SLOW（雨天沒雨衣慢多少）要在 0～0.2：只能小小變慢');
    if (!(R.LAST > 0 && R.LAST < R.LOW && R.LOW < R.FULL)) out.push('GEAR_RULE 要 0 < LAST < LOW < FULL：最後 1% 要撐到這趟結束');
    if (!(R.HUT_MUL > 0 && R.HUT_MUL < 1) || !(R.FIRST_REPAIR > 0 && R.FIRST_REPAIR < 1) || !(R.REPAIR_RATE * R.HUT_MUL < R.SELL_RATE) || !(R.SELL_RATE > 0 && R.SELL_RATE < 1)) out.push('GEAR_RULE：山屋修理要比大廳便宜（HUT_MUL < 1，2026-12-03 主人決定山屋八折）、每天第一次要打折（FIRST_REPAIR < 1）、修滿（含山屋價）要比賣回的錢少（修理便宜）、賣回不能超過原價');
    // 空手（新玩家）＝現在的速度；全部壞掉也一樣
    const g0 = SX.gearBlank(), f0 = SX.gearFx(g0);
    if (f0.speed || f0.stam || f0.temp || f0.rainOk || f0.snow) out.push('什麼都沒買時 SX.gearFx 不能有任何加成');
    const gAll = SX.gearBlank(); SX.GEAR.filter(x => !x.base).forEach(x => { gAll.own[x.id] = 0; gAll.on[x.slot] = x.id; });
    if (JSON.stringify(SX.gearFx(gAll)) !== JSON.stringify(f0)) out.push('買來的裝備全壞（待修理）時，效果要跟只有預設裝備一樣：SX.gearWorn 要退回預設裝備');
    // 全部修好：每一件都修到、總價不超過一件一件平常價加起來（每天第一次半價只會讓它更便宜）、算價錢時不能動到真的存檔
    { const each = SX.GEAR.filter(x => !x.base).reduce((a, x) => a + SX.gearRepairCost({ own:{ [x.id]:0 }, on:{}, repDay:'今天' }, x.id, false, '今天'), 0), keep = JSON.stringify(gAll), all = SX.gearRepairAll(gAll, false, '今天');
      if (all.ids.length !== SX.GEAR.filter(x => !x.base).length || !(all.cost > 0 && all.cost <= each)) out.push(`SX.gearRepairAll 不對：修了 ${all.ids.length} 件、總價 ${all.cost}（一件一件平常價合計 ${each}）`);
      if (JSON.stringify(gAll) !== keep) out.push('SX.gearRepairAll 只是算價錢，不能改到傳進來的存檔（真的修要一件一件呼叫 SX.gearRepair）'); }
    // 耐久：用到 LAST 就停，這趟結束才變 0；預設裝備不掉
    for (const it of SX.GEAR.filter(x => !x.base)) {
      const q = SX.gearBlank(); q.own[it.id] = R.FULL; q.on[it.slot] = it.id;
      SX.gearUse(q, it.life * 3000, { kind: it.wear === 'rainKm' ? 'rain' : it.wear === 'snowKm' ? 'snow' : 'sunny', time:'night' }, it.life * 3 * 3600);
      if (q.own[it.id] !== R.LAST) { out.push(`${it.name} 用超過壽命後耐久要停在 LAST（${R.LAST}），現在是 ${q.own[it.id]}：半路不能失效`); continue; }
      if (SX.gearWorn(q, it.slot) !== it) out.push(`${it.name} 剩最後 1% 時這趟還要有效`);
      const full = SX.gearRepairCost(Object.assign({}, q, { own:{ [it.id]:0 }, repDay:'今天' }), it.id, false, '今天'), hut = SX.gearRepairCost({ own:{ [it.id]:0 }, on:{}, repDay:'今天' }, it.id, true, '今天'), first = SX.gearRepairCost({ own:{ [it.id]:0 }, on:{}, repDay:null }, it.id, false, '今天');
      if (!(full > 0 && full <= it.price * 0.2) || !(hut < full) || !(first < full) || !(SX.gearSellPrice(it.id) > full)) out.push(`${it.name} 的修理價不對：修滿 ${full}、山屋 ${hut}、今天第一次 ${first}、賣回 ${SX.gearSellPrice(it.id)}（要 修滿 ≤ 原價兩成、山屋 < 大廳、第一次 < 平常、賣回 > 修滿）`);
      if (SX.gearTripEnd(q).length !== 1 || q.own[it.id] !== 0 || !SX.gearBroken(q, it.id)) out.push(`${it.name} 這趟結束後要變成待修理（耐久 0）`);
    }
    // 組隊：隊伍裝備只會讓人變好（不疊加、有上限）；沒有隊友帶、自己也沒帶就沒有效果；告訴隊友的狀況只有代號和數字；幫隊友修的規則在伺服器
    { const teamIds = SX.GEAR.filter(x => SX.GEAR_SLOTS.some(sl => sl.team && sl.id === x.slot)).map(x => x.id), ft = SX.gearFx(g0, teamIds), ft2 = SX.gearFx(g0, teamIds.concat(teamIds));
      if (!teamIds.length) out.push('SX.GEAR 裡沒有隊伍裝備（欄位在 SX.GEAR_SLOTS 標 team:true 的那幾格）');
      if (f0.campEarlyH || f0.restUp) out.push('沒帶隊伍裝備、隊友也沒帶時，campEarlyH 和 restUp 要是 0');
      if (!(ft.campEarlyH > 0 && ft.campEarlyH <= 2) || !(ft.restUp > 0 && ft.restUp <= 0.5)) out.push(`隊友帶著隊伍裝備時：提早出發 ${ft.campEarlyH} 小時（要 0～2）、休息多回 ${ft.restUp}（要 0～0.5）`);
      if (JSON.stringify(ft) !== JSON.stringify(ft2)) out.push('隊伍裝備不能疊加：兩個隊友都帶帳篷，效果要跟一個人帶一樣（取最大）');
      if (ft.speed || ft.stam || ft.temp || ft.nightH !== f0.nightH) out.push('隊伍裝備只能有 campEarlyH、restUp 兩種效果，不能改到步速、體力、體溫、頭燈');
      if (JSON.stringify(SX.gearNote(g0)) !== '{"warn":[],"carry":[]}') out.push('什麼都沒買時 SX.gearNote 要回 { warn:[], carry:[] }');
      const nb = SX.gearNote(gAll); if (nb.carry.length || nb.warn.length !== SX.GEAR_SLOTS.filter(sl => SX.GEAR.some(x => x.slot === sl.id && !x.base)).length) out.push('全部壞掉時 SX.gearNote：每格穿著的那件都要在 warn 裡、壞掉的隊伍裝備不能算在 carry');
      for (const x of SX.GEAR.filter(y => !y.base)) { const c = SX.gearHelpCost({ id:x.id, dur:0 }); if (c !== SX.gearRepairCost({ own:{ [x.id]:0 }, on:{}, repDay:'今天' }, x.id, false, '今天')) out.push(`幫隊友修 ${x.name} 的價錢（${c}）要跟大廳平常修滿一樣`); }
      const sv = read('server/src/index.js'), sq = read('server/schema.sql'), mg = fs.existsSync(path.join(ROOT, 'server/migrate9.sql')) ? read('server/migrate9.sql') : '';
      if (!/GIFT_PTS:\s*\d/.test(sv) || !/kind === 'gift' \? AFF\.GIFT_PTS/.test(sv)) out.push('server/src/index.js：幫隊友修裝備加多少好感要寫在 AFF.GIFT_PTS，由 affGain 的 gift 用（規則只寫在伺服器一處）');
      if (/GIFT_PTS|gear_gifts/.test(read('js/data.js') + g)) out.push('遊戲端不能寫幫修的好感點數或 gear_gifts：這些規則只在伺服器');
      for (const [name, txt] of [['server/schema.sql', sq], ['server/migrate9.sql', mg]]) if (!/gear_gifts[^;]*UNIQUE \(frm, dst, day\)/.test(txt)) out.push(`${name} 的 gear_gifts 要有 UNIQUE (frm, dst, day)：同一個人一天只能幫同一位隊友一次，靠這個唯一鍵擋`);
      if (!/ALTER TABLE team_members ADD COLUMN gear TEXT/.test(mg) || !/team_members \([^;]*gear TEXT/.test(sq)) out.push('team_members 要有 gear 欄位：新資料庫看 schema.sql、已經在跑的看 migrate9.sql，兩邊都要有'); }
    // 紮營的地方一定在前面、不會超過山頂；雪季管制只在 SX.permitNeed 說要管制時才要冰爪
    for (const m of SX.MOUNTAINS) for (const x of [0, m.dist * 0.5, m.dist - 10]) { const c = SX.campSpot(m, x); if (!(c.m >= x && c.m < m.dist)) { out.push(`SX.campSpot 在 ${m.name} ${Math.round(x)} 公尺回了 ${c.m}：紮營點要在前面、山頂之前`); break; } }
    const summer = new Date('2026-07-01T00:00:00+08:00'), winter = new Date('2026-01-15T00:00:00+08:00');
    for (const m of SX.MOUNTAINS) {
      if (SX.gearNeed(m.id, summer, g0)) out.push(`${m.name} 夏天不該要冰爪`);
      if (!!SX.gearNeed(m.id, winter, g0) !== !!SX.permitNeed(m.id, winter)) out.push(`${m.name}：要不要冰爪要跟 SX.permitNeed（雪季入山管制）一致，不另外寫一份名單`);
    }
    return out;
  }],
  ['新手引導：每一步的話只寫在 data.js 的 SX.GUIDE、每一步都有對應的做法（game.js GUIDE_DO）、只強制全新的存檔、卡住會出現「先跳過」不會卡死', () => {
    // 2026-11-26 主人要求第一次玩強制跟著做。擋的是：加了一步卻沒寫做法（引導走到那裡就當掉）、把舊玩家也拉去強制、拿掉跳過讓人卡死
    const out = [], g = read('js/game.js');
    if (!Array.isArray(SX.GUIDE) || SX.GUIDE.length < 3) return ['data.js 要有 SX.GUIDE（新手引導每一步的 id 和柴柴說的話）'];
    const m = g.match(/const GUIDE_DO = \{([\s\S]*?)\n  \};/); if (!m) return ['game.js 要有 const GUIDE_DO = { … }（每一步亮哪裡、怎樣算做完）'];
    const doIds = [...m[1].matchAll(/^\s{4}([a-z]+):\s*\{/gm)].map(x => x[1]), ids = SX.GUIDE.map(x => x.id);
    for (const id of ids) if (!doIds.includes(id)) out.push(`SX.GUIDE 的「${id}」在 game.js 的 GUIDE_DO 沒有做法：引導走到這一步會當掉`);
    for (const id of doIds) if (!ids.includes(id)) out.push(`game.js GUIDE_DO 的「${id}」不在 SX.GUIDE 裡：多的要刪掉，不然永遠走不到`);
    if (new Set(ids).size !== ids.length) out.push('SX.GUIDE 的 id 重複了');
    for (const s of SX.GUIDE) { const t = typeof s.text === 'function' ? s.text({}) : s.text; if (!t || t.length > 46) out.push(`SX.GUIDE「${s.id}」的話要有字、不超過 46 個字（手機上最多三行）：現在 ${t ? t.length : 0} 個字`); }
    for (const row of m[1].split('\n').filter(x => /^\s{4}[a-z]+:/.test(x))) if (!/tap:true/.test(row) && !/done:/.test(row)) out.push('GUIDE_DO 每一步要嘛 tap:true（點一下繼續）、要嘛有 done（做完的條件）：' + row.trim().slice(0, 30));
    if (!(SX.GUIDE_GIFT > 0 && SX.GUIDE_GIFT <= 300)) out.push('SX.GUIDE_GIFT（走完送的山幣）要在 1～300');
    if (!/const guideNew = \(\) => !SV\.guide && !SV\.intro && !Object\.keys\(SV\.done\)\.length && !\(SV\.stats\.walked > 0\)/.test(g)) out.push('game.js 的 guideNew 要維持「沒看過引導、沒看過玩法小卡、沒登頂過、沒走過路」才算全新存檔：已經在玩的人不能被強制');
    if (!/GUIDE_SKIP_MS = \d+/.test(g) || !/gdSkip/.test(g)) out.push('game.js 的新手引導要留著「先跳過」（GUIDE_SKIP_MS 毫秒後出現）：不然某一步做不到的人會卡死');
    if (!/if \(!SV\.guideGift\)/.test(g)) out.push('走完引導送山幣要用 SV.guideGift 擋：一輩子只送一次，重看不再送');
    return out;
  }],
  ['資安：假帳號灌不進來、猜密碼和猜管理金鑰同時送也不會漏算、管理金鑰不收網址上的、遊戲不能被別的網站包進框裡；正常玩家和主人不受影響（server/test/security.test.mjs 在本機真的跑一次）', () => {
    try { execFileSync(process.execPath, ['--no-warnings', path.join(ROOT, 'server/test/security.test.mjs')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); return []; }
    catch (e) { return String((e.stdout || '') + (e.stderr || '') || e.message).split(/\r?\n/).filter(l => l.trim()).slice(0, 12); }
  }],
  ['停下來做動作（喘氣、喝水、擦汗、看風景）一定會再走', () => {   // 真的把登山畫面的程式跑起來、快轉幾百次，看他停了以後有沒有再走（2027-01 阿里山下坡喝水停住就不走了）
    let R = 7; const rnd = () => (R = (R * 16807) % 2147483647) / 2147483647, px = new Uint8ClampedArray(64), out = [];
    const any = new Proxy(function(){}, { get:(t, k) => k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : k === Symbol.iterator ? function*(){} : k === 'length' ? 0 : k === 'width' || k === 'height' ? 1 : k === 'data' ? px : any, set:() => true, apply:() => any, construct:() => any });   // 假的畫布、網頁：叫它做什麼都可以，什麼都不畫
    const sb = { console:{ log(){}, warn(){}, error(){} }, performance, URL, setTimeout:() => 0, clearTimeout(){}, setInterval:() => 0, requestAnimationFrame:() => 0, getComputedStyle:() => ({ getPropertyValue:() => '' }), document:any, navigator:{ userAgent:'' }, location:{ search:'?g3d=full', hash:'', href:'' }, matchMedia:() => ({ matches:false, addEventListener(){} }), Image:any, OffscreenCanvas:any, Path2D:any, localStorage:{ getItem:() => null, setItem(){} }, addEventListener(){}, innerWidth:375, innerHeight:812, devicePixelRatio:1, fetch:() => new Promise(() => {}) };
    sb.window = sb.self = sb; vm.createContext(sb); vm.runInContext('Math', sb).random = rnd; let art = false;
    for (const f of ['js/data.js', 'js/look.js']) vm.runInContext(read(f), sb, { filename:f });
    const X = sb.SX; X.art = new Proxy({}, { get:(t, k) => k === 'get' ? () => art ? {} : null : () => null });
    X.full3d = { draw:() => true, haltAt:(d, v) => d + v / 9 + rnd() * 1.1 };   // 3D 登山客：不畫；停點隨便給一個煞得住的
    vm.runInContext(read('js/trail.js'), sb, { filename:'js/trail.js' }); const C = X.scene; C.init({ getContext:() => any, style:{}, getBoundingClientRect:() => ({ width:375, height:812, left:0, top:0 }) });
    for (const id of ['xiangshan', 'yushan', 'alishan']) {
      const m = X.MOUNTAINS.find(x => x.id === id), bad = []; let n = 0; art = false; C.setMountain(m, {}); art = true;
      for (let q = 0; q < 400; q++) {
        let dist = 20 + rnd() * (m.dist * 0.95 - 80), t = 0, sp = 0, still = 0, was = false; const g = C.gait().g, fps = [0.033, 0.083, 0][q % 3], pull = q % 8 === 7;   // 30 格、12 格、偶爾卡 0.3 秒；pull：走向停點時位置被往回拉
        const step = () => { const dt = Math.min(0.05, fps || (rnd() < 0.05 ? 0.3 : 0.033)), v = X.speedAt(m, dist) * C.pace(); t += dt; dist += v * dt; sp = v; C.render({ dist, total:m.dist, t, dt, speed:v, vBase:X.speedAt(m, dist), frac:dist / m.dist, stam:30 }); return dt; };
        g.lookM = 1e9; g.act = null; for (let i = 0; i < 60; i++) { g.tB = 50; step(); } g.tB = -1; step(); const from = dist, lim = g.dur + 6; if (pull) { dist -= 12; } g.tB = 50;   // 累了（體力 30）、該喘氣了
        for (t = 0; t < lim; ) { step(); g.tB = 50; if (sp < 0.02) was = true; else if (was && sp > 0.2) break; }
        if (was) n++; if (t >= lim) bad.push(Math.round(from));
      }
      if (n < 300) out.push(`${id}：快轉 400 次只停了 ${n} 次，量不到「停下來會不會再走」`);
      if (bad.length) out.push(`${id}：停下來做動作後沒有在時間內再走，${bad.length} 次（從 ${bad.slice(0, 5).join('、')} 公尺）`);
    }
    return out;
  }],
];

const HOOK = process.argv.includes('--hook'), ALL = process.argv.includes('--all'), DEPLOY = process.argv.includes('--deploy');
const lines = [];
let fail = 0, later = 0;
for (const [name, fn, when] of RULES) {
  if (when === 'deploy' && !DEPLOY) { later++; lines.push('－ ' + name + '（上線前才檢查：node tools/check.js --deploy）'); continue; }
  let probs;
  try { probs = fn(); } catch (e) { probs = ['檢查本身出錯：' + e.message]; }
  if (probs.length) { fail++; lines.push('✗ ' + name); probs.forEach(p => lines.push('    - ' + p)); }
  else if (ALL) lines.push('✓ ' + name);   // 平常只列沒過的（通過的幾十行每次都重印，對話一下子就塞滿）
}
lines.push(`\n${RULES.length - later - fail} / ${RULES.length - later} 通過` + (later ? `（另外 ${later} 條上線前才檢查）` : ''));

if (!HOOK) { console.log(lines.join('\n')); process.exit(fail ? 1 : 0); }

// Hook 模式：用暫存檔記錄連續被擋幾次
const os = require('os');
const crypto = require('crypto');
const counter = path.join(os.tmpdir(), 'shanxing-check-' + crypto.createHash('md5').update(ROOT).digest('hex').slice(0, 8) + '.txt');
let tries = 0;
try { tries = +fs.readFileSync(counter, 'utf8') || 0; } catch (_) {}
if (!fail) { try { fs.unlinkSync(counter); } catch (_) {} process.exit(0); }
if (tries >= 3) {
  try { fs.unlinkSync(counter); } catch (_) {}
  process.stderr.write('check 連續 3 次沒過，先放行。請在回報裡明白告訴主人還有哪些沒過、為什麼修不了：\n' + lines.join('\n') + '\n');
  process.exit(0);
}
fs.writeFileSync(counter, String(tries + 1));
process.stderr.write('還不能結束：tools/check.js 沒有全部通過（第 ' + (tries + 1) + ' 次）。\n'
  + '請找出根本原因修好，不准刪除或放寬檢查規則。修完再確認一次。\n\n' + lines.join('\n') + '\n');
process.exit(2);
