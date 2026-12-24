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
//   可以中斷再接上（2026-12-18 主人要求）：一邊跑一邊把每一格的結果、每個轉角跑完記進 tools/.turnaudit.progress.jsonl。
//     電腦重開或被砍掉以後，同樣的指令再跑一次：進度檔是同一份程式（key 一樣）、同樣的山（ids 一樣）跑的，就跳過已經跑完的轉角，從中斷的那個轉角重拍；
//     程式或山的資料改過（key 不一樣）就自動從頭跑。只跑一半的轉角整個重拍（那幾格的舊結果丟掉）。判法完全不變，最後的結果檔跟一口氣跑完的一樣。
//     整輪跑完（所有組都交了「跑完」）就刪掉進度檔，下次再跑就是新的一輪
//   有問題的格子（2026-12-17 主人同意，只多給資訊、判定不變）：①照原本的走法重拍 120 次，記下幾次被判到（retest）；②存一張圖解 *_圖解.png（實拍畫紅圈、紅圈放大、一句白話、重拍結果）。
//     原本那一次判到就算有問題、照樣擋發布，重拍的比例不會讓任何一格變成沒問題
//   --fake=格子名字（測試用，例如 --fake=hh_shimen_204_+0_sunny-day_3d，可加 --fakep=0.4）：那一格每拍一次有 fakep 的機會被畫上一塊假的樓梯形方塊，用來試圖解和重拍；加了就不寫正式結果
// 偵測方法：同一格畫三次（背景換黑、換白、正常），兩張差多少就知道哪裡露出背景，見 tools/turnaudit.detect.js
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.resolve(__dirname, '..'), OUT = path.join(__dirname, '.turnaudit.json'), SHOTS = path.join(__dirname, '.turnaudit');
const ARGS = process.argv.slice(2), PAR = Math.max(1, +((ARGS.find(a => a.startsWith('--par=')) || '').slice(6)) || 1), POS = ARGS.filter(a => !a.startsWith('--'));
const port = +POS[0] || 8795, ids = POS[1] || '';
const FAKE = (ARGS.find(a => a.startsWith('--fake=')) || '').slice(7), FAKEP = (ARGS.find(a => a.startsWith('--fakep=')) || '').slice(8);
const FQ = FAKE ? '&fake=' + encodeURIComponent(FAKE) + (FAKEP ? '&fakep=' + FAKEP : '') : '';
// 2026-11-30 主人同意：結果過不過期只看登山畫面程式、山的資料（SX.MOUNTAINS：路線、地標、距離、地形主題）和巡檢程式；資料檔裡別的東西（裝備價格、任務文字…）改了不算過期
const FILES = ['js/trail.js', 'tools/turnaudit.js', 'tools/turnaudit.detect.js', 'tools/turnaudit.page.js'];
const mtList = () => { const sb = { console }; sb.window = sb; const vm = require('vm'); vm.createContext(sb); vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/data.js'), 'utf8'), sb); return sb.SX.MOUNTAINS; };
const mountains = () => { const sb = { console }; sb.window = sb; const vm = require('vm'); vm.createContext(sb); vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/data.js'), 'utf8'), sb); return JSON.stringify(sb.SX.MOUNTAINS); };
const key = () => { const h = crypto.createHash('sha1'); for (const f of FILES) h.update(fs.readFileSync(path.join(ROOT, f))); h.update(mountains()); return h.digest('hex'); };
const types = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.json':'application/json', '.webmanifest':'application/manifest+json', '.png':'image/png', '.jpg':'image/jpeg', '.webp':'image/webp', '.svg':'image/svg+xml', '.mp3':'audio/mpeg', '.ogg':'audio/ogg', '.wav':'audio/wav', '.woff2':'font/woff2', '.ttf':'font/ttf' };
module.exports = { key, OUT };
if (require.main === module) {
const rows = [], k0 = key(), PROG = path.join(__dirname, '.turnaudit.progress.jsonl'), SCOPE = (ids || '') + FQ, doneB = new Set();
// 讀上次的進度：第一行是 { key, ids }，後面每行是一格的結果 { row } 或一個轉角跑完 { blk }。只留「已經跑完的轉角」的格子，重寫一份乾淨的進度檔
(() => {
  let L = []; try { L = fs.readFileSync(PROG, 'utf8').split('\n'); } catch (e) { }
  let h = null; try { h = JSON.parse(L[0]); } catch (e) { }
  if (h && h.key === k0 && h.ids === SCOPE) {
    const rs = [];
    for (const l of L.slice(1)) { let o; try { o = JSON.parse(l); } catch (e) { continue; } if (o.blk) doneB.add(o.blk); else if (o.row) rs.push(o.row); }   // 寫到一半的最後一行讀不懂就跳過
    const seen = new Set();
    for (const r of rs) { const id = r.blk + '#' + r.off; if (doneB.has(r.blk) && !seen.has(id)) { seen.add(id); rows.push(r); } }
    fs.writeFileSync(PROG, [JSON.stringify(h), ...rows.map(r => JSON.stringify({ row:r })), ...[...doneB].map(b => JSON.stringify({ blk:b }))].join('\n') + '\n');
    console.log(`（接著上次的進度跑：同一份程式，已經跑完 ${doneB.size} 個轉角、${rows.length} 格，這些不重拍）`);
  } else {
    if (h) console.log('（上次的進度是' + (h.key !== k0 ? '改過以前的程式' : '別的山') + '跑的，從頭跑）');
    fs.rmSync(SHOTS, { recursive:true, force:true }); fs.mkdirSync(SHOTS, { recursive:true });
    fs.writeFileSync(PROG, JSON.stringify({ key:k0, ids:SCOPE }) + '\n');
  }
})();
const save = o => fs.appendFileSync(PROG, JSON.stringify(o) + '\n');
// 總格數和預計跑完的時間：每一組開始時回報自己總共幾格、之前跑完幾格，全部組都回報了才印
const plans = {}; let TOTAL = 0, t0 = 0, n0 = 0;
const hm = t => { const d = new Date(t); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
const eta = () => { if (!TOTAL || rows.length <= n0) return ''; const rate = (rows.length - n0) / (Date.now() - t0); return `，預計 ${hm(Date.now() + (TOTAL - rows.length) / rate)} 跑完`; };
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
  if (req.method === 'POST' && u.pathname === '/__r') { const r = JSON.parse(await body(req)); if (r.blk && doneB.has(r.blk)) return res.end('ok');   // 已經記過的轉角不重複收
    rows.push(r); save({ row:r }); if (r.fail.length) { console.log(r.fallback ? '△（退回 2D，不算）' : '✗', r.id, r.mode || '', r.corner + 'm', (r.off >= 0 ? '+' : '') + r.off, r.wx, r.fail.join('；')); if (r.explain) console.log('    白話：' + r.explain); if (r.retest) console.log(`    重拍 ${r.retest.n} 次：${r.retest.hit} 次被判到（${Math.round(r.retest.hit / r.retest.n * 100)}%），同一種問題 ${r.retest.same} 次${r.fallback ? '' : '。原本那一次判到就算有問題，照樣擋發布'}`); if (r.diagram) console.log('    圖解：tools/.turnaudit/' + r.diagram); if (r.env) console.log('    當時：畫質第 ' + r.env.lvl + ' 級、畫面 ' + r.env.px + '、還沒解開的圖 ' + r.env.artWait + ' 張、讀不到的圖 ' + r.env.artFailed + ' 張'); } else if (rows.length % 50 === 0) console.log(TOTAL ? `… 第 ${rows.length}／${TOTAL} 格${eta()}` : `… ${rows.length} 格`); return res.end('ok'); }
  if (req.method === 'POST' && u.pathname === '/__blk') { const k = JSON.parse(await body(req)).k; if (k && !doneB.has(k)) { doneB.add(k); save({ blk:k }); } return res.end('ok'); }
  if (req.method === 'POST' && u.pathname === '/__plan') {
    const p = JSON.parse(await body(req)); res.end('ok'); plans[u.searchParams.get('g') || '0'] = p;
    if (Object.keys(plans).length === NEED && !TOTAL) { TOTAL = Object.values(plans).reduce((s, q) => s + q.total, 0); t0 = Date.now(); n0 = rows.length; console.log(`總共 ${TOTAL} 格；之前跑完 ${rows.length} 格，這次要拍 ${TOTAL - rows.length} 格`); }
    return;
  }
  if (req.method === 'GET' && u.pathname === '/__progress') { res.writeHead(200, { 'Content-Type':'application/json', 'Cache-Control':'no-store' }); return res.end(JSON.stringify([...doneB])); }
  if (req.method === 'POST' && u.pathname === '/__shot') { const d = await body(req); fs.writeFileSync(path.join(SHOTS, path.basename(u.searchParams.get('f'))), Buffer.from(d.split(',')[1], 'base64')); return res.end('ok'); }
  if (req.method === 'POST' && u.pathname === '/__done') {
    await body(req); res.end('ok');
    doneG.add(u.searchParams.get('g') || '0'); if (doneG.size < NEED) { console.log(`（第 ${doneG.size}／${NEED} 組跑完）`); return; }
    const per = {}; for (const r of rows) { const p = per[r.id] || (per[r.id] = { frames:0, corners:new Set(), steps:0, fails:0 }); p.frames++; p.corners.add(r.corner); p.steps += r.steps; if (r.fail.length && !r.fallback) p.fails++; }
    const fails = rows.filter(r => r.fail.length && !r.fallback), fbFails = rows.filter(r => r.fail.length && r.fallback);
    console.log(`\n巡檢完成：${rows.length} 格、${fails.length} 格有問題（用立體地面的山退回 Canvas 2D：${fbFails.length} 格有問題，不算）`);
    for (const id in per) console.log(`  ${id}：${per[id].corners.size} 個轉角、${per[id].frames} 格、記到 ${per[id].steps} 階階梯、${per[id].fails} 格有問題`);
    if (key() !== k0) console.log('（巡檢途中程式改過了：結果不算數，請重跑）');
    else if (FAKE) console.log('（測試模式：有假的問題格子，不寫正式結果）');
    else if (ids) console.log('（只跑了部分的山：不寫正式結果）');
    else if (ALL.some(m => !per[m.id])) console.log('（有的山沒有結果：' + ALL.filter(m => !per[m.id]).map(m => m.id).join('、') + '，不寫正式結果，請重跑）');
    else fs.writeFileSync(OUT, JSON.stringify({ key:k0, date:new Date().toISOString(), frames:rows.length, mountains:Object.keys(per), fails:fails.map(r => ({ id:r.id, mode:r.mode, corner:r.corner, off:r.off, wx:r.wx, fail:r.fail, shot:r.shot, explain:r.explain, retest:r.retest, diagram:r.diagram, env:r.env })), fallbackFails:fbFails.map(r => ({ id:r.id, corner:r.corner, off:r.off, wx:r.wx, fail:r.fail, shot:r.shot, explain:r.explain, retest:r.retest, diagram:r.diagram, env:r.env })) }, null, 1));
    if (!ALL.some(m => !per[m.id]) || ids || FAKE) fs.rmSync(PROG, { force:true });   // 這一輪跑完了：進度檔刪掉（有的山沒結果時留著，重跑會把缺的補上）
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
}).listen(port, () => { if (parts.length) { console.log(`轉彎巡檢（分 ${parts.length} 組同時跑）：請用 375×812 的手機尺寸，各用一個獨立的瀏覽器視窗打開`); parts.forEach((p, k) => console.log(`http://localhost:${port}/index.html?turnaudit=1&run=${RUN}&g=${k}&ids=${p.ids.join(',')}${FQ}`)); } else console.log(`轉彎巡檢：請用 375×812 的手機尺寸打開 http://localhost:${port}/index.html?turnaudit=1&run=${RUN}${ids ? '&ids=' + ids : ''}${FQ}`); });
}
