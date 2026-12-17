// 山行小日子：轉彎破圖巡檢（地形、路面、階梯）
// 用法：node tools/turnaudit.js [port] [ids] [--par=N]
//   --par=N（2026-12-08 主人同意，為了跑快一點）：把全部的山照路線長短分成 N 組，印出 N 個網址，用 N 個瀏覽器（各自獨立的視窗，都是 375×812）同時各開一個；
//   檢查的內容、每一格怎麼判都一樣，N 組都跑完、而且每座山都有結果，才合成一份正式結果；少一座山就不寫
//   1. 開一個本機伺服器（跟 tools/serve.js 一樣不快取），印出網址
//   2. 用瀏覽器（手機尺寸 375×812，分頁放在前面）打開那個網址：會自動跑完 21 座山每個 40 度以上的轉角
//      （轉角前 15 公尺、轉角、轉角後 5 公尺、轉角後 15 公尺；白天全部，夜晚／霧／雨輪流），每一格檢查：
//        - 地形和背景（天空、遠山、雲海）之間有沒有一條很長很直、一下子跳過去的硬邊（地面像貼紙被切掉）
//        - 地面中間有沒有露出背景的細縫、破洞；畫布有沒有透明的地方
//        - 地面的明暗交界有沒有一格一格的直角鋸齒（例如一塊塊霧的直邊蓋在地面上）
//        - 路面前後兩段有沒有接縫錯開、路面／階梯之間有沒有細縫和破洞
//        - 每一階階梯的踏面有沒有扭成帶子、歪得比寬度還斜、立面有沒有倒過來
//   3. 跑完寫進 tools/.turnaudit.json（記著 js/trail.js、js/data.js 和這三個巡檢檔的內容雜湊），有問題的那一格存成 tools/.turnaudit/*.png
//   check.js 會檢查這個結果是不是最新的（程式改了就要重跑）而且零個問題
//   照玩家看到的驗：用立體地面的山用 WebGL 驗（網址不加 gl=0；瀏覽器要能用 WebGL），其他山用 Canvas 2D；用立體地面的山退回 Canvas 2D 的結果另外記在 fallbackFails，不算進零個問題
//   只收這一輪自己的瀏覽器交的結果（2026-12-09 主人同意）：每一輪有一個識別碼，印在網址裡（run=）；識別碼不對的不收，同一組被第二個瀏覽器打開也不收；每一組都交了「跑完」才算完
//   （出過的事：上一輪沒關的瀏覽器自己重新整理，連進新的一輪重複交結果，還提早湊滿「跑完」的次數，有的山只巡到一半）
//   指定 ids（例如 xiangshan,yushan）只跑那幾座山：結果不會寫成正式結果（只印出來），正式結果一定是全部的山
// 偵測方法：同一格畫三次（背景換黑、換白、正常），兩張差多少就知道哪裡露出背景，見 tools/turnaudit.detect.js
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.resolve(__dirname, '..'), OUT = path.join(__dirname, '.turnaudit.json'), SHOTS = path.join(__dirname, '.turnaudit');
const ARGS = process.argv.slice(2), PAR = Math.max(1, +((ARGS.find(a => a.startsWith('--par=')) || '').slice(6)) || 1), POS = ARGS.filter(a => !a.startsWith('--'));
const port = +POS[0] || 8795, ids = POS[1] || '';
// 2026-11-30 主人同意：結果過不過期只看登山畫面程式、山的資料（SX.MOUNTAINS：路線、地標、距離、地形主題）和巡檢程式；資料檔裡別的東西（裝備價格、任務文字…）改了不算過期
const FILES = ['js/trail.js', 'tools/turnaudit.js', 'tools/turnaudit.detect.js', 'tools/turnaudit.page.js'];
const mtList = () => { const sb = { console }; sb.window = sb; const vm = require('vm'); vm.createContext(sb); vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/data.js'), 'utf8'), sb); return sb.SX.MOUNTAINS; };
const mountains = () => { const sb = { console }; sb.window = sb; const vm = require('vm'); vm.createContext(sb); vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/data.js'), 'utf8'), sb); return JSON.stringify(sb.SX.MOUNTAINS); };
const key = () => { const h = crypto.createHash('sha1'); for (const f of FILES) h.update(fs.readFileSync(path.join(ROOT, f))); h.update(mountains()); return h.digest('hex'); };
const types = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.json':'application/json', '.webmanifest':'application/manifest+json', '.png':'image/png', '.jpg':'image/jpeg', '.webp':'image/webp', '.svg':'image/svg+xml', '.mp3':'audio/mpeg', '.ogg':'audio/ogg', '.wav':'audio/wav', '.woff2':'font/woff2', '.ttf':'font/ttf' };
module.exports = { key, OUT };
if (require.main === module) {
fs.rmSync(SHOTS, { recursive:true, force:true }); fs.mkdirSync(SHOTS, { recursive:true });
const rows = [], k0 = key();
// 分組：路線長的先排，每次放進目前最短的那一組（各組跑的時間差不多）
const ALL = mtList().map(m => ({ id:m.id, d:m.dist || 0 })), parts = [];
if (!ids && PAR > 1) { for (let k = 0; k < Math.min(PAR, ALL.length); k++) parts.push({ ids:[], d:0 }); ALL.slice().sort((a, b) => b.d - a.d).forEach(m => { const p = parts.reduce((a, b) => b.d < a.d ? b : a); p.ids.push(m.id); p.d += m.d; }); }
const NEED = parts.length || 1, RUN = crypto.randomBytes(6).toString('hex'), tabs = {}, doneG = new Set(), told = new Set();
// 這個要求是不是這一輪、這一組的那個瀏覽器送來的；不是就不收
const mine = (u, res) => { const q = u.searchParams, g = q.get('g') || '0', t = q.get('tab'); if (q.get('run') === RUN && t && +g < NEED && (tabs[g] || (tabs[g] = t)) === t) return true; const k = q.get('run') + '/' + g + '/' + t; if (!told.has(k)) { told.add(k); console.log(q.get('run') === RUN ? `（第 ${+g + 1} 組被第二個瀏覽器打開：它交的結果不收）` : '（有不是這一輪開的瀏覽器連進來：它交的結果不收）'); } res.writeHead(409); res.end('no'); return false; };
const body = req => new Promise(r => { const c = []; req.on('data', d => c.push(d)); req.on('end', () => r(Buffer.concat(c).toString())); });
http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (req.method === 'POST' && u.pathname.startsWith('/__') && !mine(u, res)) return;
  if (req.method === 'POST' && u.pathname === '/__r') { const r = JSON.parse(await body(req)); rows.push(r); if (r.fail.length) console.log(r.fallback ? '△（退回 2D，不算）' : '✗', r.id, r.mode || '', r.corner + 'm', (r.off >= 0 ? '+' : '') + r.off, r.wx, r.fail.join('；')); else if (rows.length % 50 === 0) console.log('…', rows.length, '格'); return res.end('ok'); }
  if (req.method === 'POST' && u.pathname === '/__shot') { const d = await body(req); fs.writeFileSync(path.join(SHOTS, path.basename(u.searchParams.get('f'))), Buffer.from(d.split(',')[1], 'base64')); return res.end('ok'); }
  if (req.method === 'POST' && u.pathname === '/__done') {
    await body(req); res.end('ok');
    doneG.add(u.searchParams.get('g') || '0'); if (doneG.size < NEED) { console.log(`（第 ${doneG.size}／${NEED} 組跑完）`); return; }
    const per = {}; for (const r of rows) { const p = per[r.id] || (per[r.id] = { frames:0, corners:new Set(), steps:0, fails:0 }); p.frames++; p.corners.add(r.corner); p.steps += r.steps; if (r.fail.length && !r.fallback) p.fails++; }
    const fails = rows.filter(r => r.fail.length && !r.fallback), fbFails = rows.filter(r => r.fail.length && r.fallback);
    console.log(`\n巡檢完成：${rows.length} 格、${fails.length} 格有問題（用立體地面的山退回 Canvas 2D：${fbFails.length} 格有問題，不算）`);
    for (const id in per) console.log(`  ${id}：${per[id].corners.size} 個轉角、${per[id].frames} 格、記到 ${per[id].steps} 階階梯、${per[id].fails} 格有問題`);
    if (key() !== k0) console.log('（巡檢途中程式改過了：結果不算數，請重跑）');
    else if (ids) console.log('（只跑了部分的山：不寫正式結果）');
    else if (ALL.some(m => !per[m.id])) console.log('（有的山沒有結果：' + ALL.filter(m => !per[m.id]).map(m => m.id).join('、') + '，不寫正式結果，請重跑）');
    else fs.writeFileSync(OUT, JSON.stringify({ key:k0, date:new Date().toISOString(), frames:rows.length, mountains:Object.keys(per), fails:fails.map(r => ({ id:r.id, mode:r.mode, corner:r.corner, off:r.off, wx:r.wx, fail:r.fail, shot:r.shot })), fallbackFails:fbFails.map(r => ({ id:r.id, corner:r.corner, off:r.off, wx:r.wx, fail:r.fail, shot:r.shot })) }, null, 1));
    setTimeout(() => process.exit(fails.length ? 1 : 0), 200);
    return;
  }
  if (u.pathname === '/__audit.js') { res.writeHead(200, { 'Content-Type':types['.js'], 'Cache-Control':'no-store' }); return res.end(fs.readFileSync(path.join(__dirname, 'turnaudit.detect.js')) + '\n' + fs.readFileSync(path.join(__dirname, 'turnaudit.page.js'))); }
  let p = decodeURIComponent(u.pathname); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p); if (!f.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(f, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    if (p === '/index.html' && u.searchParams.has('turnaudit') && u.searchParams.get('run') !== RUN) { res.writeHead(409, { 'Content-Type':'text/plain; charset=utf-8' }); return res.end('這個網址是另一輪轉彎巡檢的，請關掉這個瀏覽器'); }
    if (p === '/index.html' && u.searchParams.has('turnaudit')) data = Buffer.from(data.toString().replace('</body>', '<script src="/__audit.js"></script></body>'));
    res.writeHead(200, { 'Content-Type':types[path.extname(f).toLowerCase()] || 'application/octet-stream', 'Cache-Control':'no-store' });
    res.end(data);
  });
}).listen(port, () => { if (parts.length) { console.log(`轉彎巡檢（分 ${parts.length} 組同時跑）：請用 375×812 的手機尺寸，各用一個獨立的瀏覽器視窗打開`); parts.forEach((p, k) => console.log(`http://localhost:${port}/index.html?turnaudit=1&run=${RUN}&g=${k}&ids=${p.ids.join(',')}`)); } else console.log(`轉彎巡檢：請用 375×812 的手機尺寸打開 http://localhost:${port}/index.html?turnaudit=1&run=${RUN}${ids ? '&ids=' + ids : ''}`); });
}
