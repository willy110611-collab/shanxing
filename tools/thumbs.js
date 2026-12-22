// 森呼吸：先做好「網頁用的裁邊小圖」（js/artgroups.js 的 HTML 那些圖），存在 art/t/，讓手機第一次開遊戲不用自己做
// 用法：node tools/thumbs.js [port]   （art/process.ps1 處理完圖會自動跑）
// 做法：用無頭 Chrome 開遊戲（網址加 ?nothumb=1，照舊在遊戲裡做小圖），等讀取畫面跑完，
//       把 js/art.js 的 A.url 做出來的那張圖原封不動存成檔案：跟玩家手機上做出來的是同一支程式、同一張圖。
// art/t/thumbs.json 記每張小圖是照哪一版原圖（manifest 的 v）做的；原圖換了沒重跑，遊戲會自己照舊做那張（不會顯示錯的圖）；動畫調整台改了第 0 格（art/adjust.json）也一樣，要重跑才會用先做好的小圖
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), { spawn } = require('child_process'), os = require('os');
const ROOT = path.join(__dirname, '..'), PORT = +process.argv[2] || 8860, DPORT = PORT + 1000, OUT = path.join(ROOT, 'art', 't');
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find(f => fs.existsSync(f));
if (!CHROME) { console.error('找不到 Chrome，小圖沒有更新（遊戲照舊自己做，不影響畫面）'); process.exit(0); }
const MIME = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.json':'application/json', '.webp':'image/webp', '.jpg':'image/jpeg', '.png':'image/png', '.woff2':'font/woff2', '.mp3':'audio/mpeg', '.glb':'model/gltf-binary' };
const srv = http.createServer((q, r) => {
  let p = decodeURIComponent(q.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT)) { r.writeHead(403); r.end(); return; }
  fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', 'Cache-Control':'no-store' }); r.end(b); });
}).listen(PORT, '127.0.0.1');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'sx-thumbs-'));
const ch = spawn(CHROME, ['--headless=new', '--remote-debugging-port=' + DPORT, '--user-data-dir=' + prof, '--window-size=375,812', '--no-first-run', '--mute-audio', 'about:blank'], { stdio:'ignore' });
function quit(code){ try { ch.kill(); } catch (e) {} srv.close(); setTimeout(() => { try { fs.rmSync(prof, { recursive:true, force:true }); } catch (e) {} process.exit(code); }, 1500); }
(async () => {
  let t; for (let i = 0; i < 100 && !t; i++) { try { t = (await (await fetch(`http://127.0.0.1:${DPORT}/json`)).json()).find(x => x.type === 'page'); } catch (e) {} if (!t) await sleep(200); }
  if (!t) { console.error('Chrome 沒有回應'); return quit(1); }
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let id = 0; const pend = {};
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pend[d.id]) { pend[d.id](d.result || d); delete pend[d.id]; } };
  const send = (method, params = {}) => new Promise(r => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id:i, method, params })); });
  const ev = async expr => { const r = await send('Runtime.evaluate', { expression:expr, awaitPromise:true, returnByValue:true }); return r.result && r.result.value; };
  await send('Page.navigate', { url:`http://127.0.0.1:${PORT}/index.html?nothumb=1` });
  let ok = false;
  for (let i = 0; i < 1200 && !ok; i++) { await sleep(250); ok = await ev("(()=>{const L=document.getElementById('loading');return !!(L&&L.classList.contains('done'))})()"); }
  if (!ok) { console.error('讀取畫面兩分鐘沒跑完，小圖沒有更新'); ws.close(); return quit(1); }
  const res = await ev(`(async()=>{
    const man = await (await fetch('art/manifest.json',{cache:'no-store'})).json(), G = SX.ART_GROUPS, out = {}, miss = [];
    for (const it of man) { const id = it.file.replace(/\\.[a-z]+$/i,''); if (it.lazy || /\\.jpg$/i.test(it.file) || !G.HTML.test(id)) continue;
      const u = SX.art.url(id); if (u && u.startsWith('data:image/webp;base64,')) out[id] = { v:SX.art.iconV(id), b:u.slice(23) }; else miss.push(id); }
    return { out, miss };
  })()`);
  ws.close();
  if (!res) { console.error('讀不到小圖'); return quit(1); }
  fs.mkdirSync(OUT, { recursive:true });
  const list = {}, ids = Object.keys(res.out).sort();
  for (const k of ids) { fs.writeFileSync(path.join(OUT, k + '.webp'), Buffer.from(res.out[k].b, 'base64')); list[k] = res.out[k].v; }
  for (const f of fs.readdirSync(OUT)) if (f !== 'thumbs.json' && !list[f.replace(/\.webp$/, '')]) fs.rmSync(path.join(OUT, f));   // 不用的舊小圖清掉
  fs.writeFileSync(path.join(OUT, 'thumbs.json'), JSON.stringify(list, null, 0) + '\n');
  const kb = ids.reduce((s, k) => s + fs.statSync(path.join(OUT, k + '.webp')).size, 0) / 1024;
  console.log(`裁邊小圖：${ids.length} 張，共 ${Math.round(kb)} KB${res.miss.length ? `；沒做到（遊戲照舊自己做）：${res.miss.join('、')}` : ''}`);
  quit(0);
})().catch(e => { console.error(e); quit(1); });
