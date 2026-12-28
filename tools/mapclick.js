// 地圖頁的按鈕點了不能出錯：用本機的 Chrome 打開遊戲（假伺服器 ?fakenet=1），把地圖頁上看得到的按鈕一顆一顆真的點下去，
// 沒在爬山（下方功能列、本週山景、山的木牌、新山開放通知）和正在爬山（我的位置）各走一遍，記下點了以後有沒有程式錯誤。
// 2026-12-23：地圖選單拿掉以後，「本週山景」按鈕還在叫已經不存在的函式，一點就出錯、卡片打不開；這種錯只有真的點下去才看得到。
// 看的是點下去的結果，不管按鈕怎麼寫。用法：node tools/mapclick.js [專案資料夾]；印出 JSON { clicked:[…], errors:[{ step, error }] }，有錯結束碼 1
// 只開 127.0.0.1 上的網頁伺服器和除錯埠，不連任何外部服務
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), { spawn } = require('child_process');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const TYPES = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.json':'application/json', '.webp':'image/webp', '.png':'image/png', '.jpg':'image/jpeg', '.woff2':'font/woff2', '.mp3':'audio/mpeg', '.ogg':'audio/ogg', '.glb':'model/gltf-binary', '.svg':'image/svg+xml' };
const WAIT = { boot:90000, step:900, ann:2200, grid:14 };   // boot：等遊戲開好最多多久；step：點完等多久再看有沒有錯；ann：回地圖後等通知跳出來；grid：找木牌時畫面切成幾乘幾格去點
const CH = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => fs.existsSync(p));
const sleep = ms => new Promise(r => setTimeout(r, ms));
if (!CH) { console.error('找不到 Chrome'); process.exit(2); }

const srv = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname)), f = p.endsWith(path.sep) || p === ROOT ? path.join(p, 'index.html') : p;
  if (!f.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'Content-Type':TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control':'no-store' }); res.end(d); });
});
srv.listen(0, '127.0.0.1', async () => {
  const port = srv.address().port, dbg = 9700 + Math.floor(Math.random() * 200), prof = fs.mkdtempSync(path.join(os.tmpdir(), 'mapclick-'));
  const ch = spawn(CH, ['--headless=new', '--remote-debugging-port=' + dbg, '--user-data-dir=' + prof, '--window-size=375,812', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--no-first-run', 'about:blank'], { stdio:'ignore' });
  const end = (code, out) => { if (out) console.log(JSON.stringify(out)); try { ch.kill(); } catch (e) {} srv.close(); setTimeout(() => { try { fs.rmSync(prof, { recursive:true, force:true, maxRetries:5 }); } catch (e) {} process.exit(code); }, 1200); };
  try {
    let t; for (let i = 0; i < 60 && !t; i++) { await sleep(300); try { t = (await (await fetch('http://127.0.0.1:' + dbg + '/json')).json()).find(x => x.type === 'page'); } catch (e) {} }
    if (!t) { console.error('Chrome 沒開起來'); return end(2); }
    const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
    let id = 0; const cb = {}, raw = [];
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && cb[m.id]) { cb[m.id](m.result || {}); delete cb[m.id]; } else if (m.method === 'Runtime.exceptionThrown') { const d = m.params.exceptionDetails; raw.push(String((d.exception && d.exception.description) || d.text).split('\n').slice(0, 2).join(' ').slice(0, 240)); } };
    const S = (m, p = {}) => new Promise(r => { cb[++id] = r; ws.send(JSON.stringify({ id, method:m, params:p })); });
    const J = async x => ((await S('Runtime.evaluate', { expression:x, awaitPromise:true, returnByValue:true })).result || {}).value;
    const tap = async (x, y) => { for (const type of ['mousePressed', 'mouseReleased']) await S('Input.dispatchMouseEvent', { type, x, y, button:'left', clickCount:1 }); };
    const out = { clicked:[], errors:[] };
    const step = async (name, fn, wait) => { const n0 = raw.length; const did = await fn(); await sleep(wait || WAIT.step); if (did === false) return false; out.clicked.push(name); for (const e of raw.slice(n0)) out.errors.push({ step:name, error:e }); return true; };
    // 回到乾淨的地圖頁：開著的視窗、卡片收掉
    const RESET = "document.querySelectorAll('#modal.on,.sheet.on').forEach(x=>x.classList.remove('on'));SXG.go('map');1";
    await S('Runtime.enable'); await S('Emulation.setDeviceMetricsOverride', { width:375, height:812, deviceScaleFactor:1, mobile:true });
    await S('Page.navigate', { url:'http://127.0.0.1:' + port + '/index.html?fakenet=1' });
    let ok = false; for (let i = 0; i < WAIT.boot / 500 && !ok; i++) { await sleep(500); ok = await J("!!(window.SXG&&window.SX&&SX.scene&&!document.querySelector('#loading:not(.done)'))"); }
    if (!ok) { out.errors.push({ step:'開遊戲', error:'等了 ' + WAIT.boot / 1000 + ' 秒遊戲還沒開好' + (raw.length ? '：' + raw[0] : '') }); return end(1, out); }
    await sleep(1500);
    await step('封面', async () => { await J("document.querySelector('#cover').click();1"); await sleep(600); await J("document.querySelector('#cover').click();1"); for (let i = 0; i < 40; i++) { await sleep(400); if (!(await J("document.querySelector('#cover').classList.contains('on')"))) break; } });
    // 全新玩家雲一散開看到的第一眼地圖：地圖和雲的美術圖要已經換上，不能是程式畫的暫代版（2026-12-28 主人看到）
    if (await J("document.querySelector('#scrMap').classList.contains('on')") && !(await J("!!(SX.art.get(SX.MAP_ART)&&SX.art.get('map_cloud'))"))) out.errors.push({ step:'第一眼的地圖', error:'地圖或雲的美術圖還沒準備好，看到的是暫代的地圖' });
    await J("SXG.SV.guide={done:'2026-01-01'};SXG.SV.unlockAll=true;1");
    // 照玩家的走法進地圖：全新存檔一開始就停在地圖，先去相簿再回來，進地圖時才會做的事（拿本週山景）才會發生
    await J("SXG.go('album');1"); await sleep(WAIT.step); await J(RESET); await sleep(WAIT.ann);
    // 沒在爬山：地圖頁上每一顆看得到的按鈕
    const names = JSON.parse(await J("JSON.stringify([...document.querySelectorAll('#scrMap button')].filter(b=>b.getClientRects().length&&!b.hidden).map(b=>b.id?'#'+b.id:b.dataset.go?'[data-go=\"'+b.dataset.go+'\"]':null).filter(Boolean))"));
    for (const sel of names) { await J(RESET); await sleep(400); await step('地圖 ' + sel, () => J(`(()=>{const b=document.querySelector('#scrMap ${sel.replace(/'/g, "\\'")}');if(!b||!b.getClientRects().length||b.hidden)return false;b.click();return true;})()`)); }
    // 山的木牌：地圖是一張畫布，一格一格點到路線卡打開為止
    await J(RESET); await sleep(400);
    const box = JSON.parse(await J("(()=>{const r=document.querySelector('#mapWrap').getBoundingClientRect();return JSON.stringify([r.left,r.top,r.width,r.height]);})()"));
    const cardOn = "(()=>{const c=document.querySelector('#routeCard');return !!c&&c.classList.contains('on');})()";
    let pin = false; const n0 = raw.length;
    for (let gy = 1; gy < WAIT.grid && !pin; gy++) for (let gx = 1; gx < WAIT.grid && !pin; gx++) { await tap(box[0] + box[2] * gx / WAIT.grid, box[1] + box[3] * gy / WAIT.grid); await sleep(120); pin = await J(cardOn); }
    await sleep(WAIT.step);
    if (pin) { out.clicked.push('山的木牌'); for (const e of raw.slice(n0)) out.errors.push({ step:'山的木牌', error:e }); await step('路線卡上的按鈕', () => J("(()=>{const b=[...document.querySelectorAll('#routeCard button')].find(x=>x.getClientRects().length&&!/出發|繼續/.test(x.innerText||''));if(!b)return false;b.click();return true;})()")); }
    else out.errors.push({ step:'山的木牌', error:'整張地圖點過一遍，沒有任何木牌打開路線卡' });
    // 正在爬山：回地圖會跳新山開放通知（當作沒看過），地圖上只剩「我的位置」
    await J(RESET); await sleep(300);
    await step('出發爬象山', async () => { await J("SXG.SV.annSeen='';SXG.startClimb('xiangshan',true);1"); for (let i = 0; i < 100; i++) { await sleep(300); if (await J("!!(SXG.M&&SXG.M.id==='xiangshan'&&SXG.st)")) break; } }, 2500);
    await J("document.querySelectorAll('#modal.on').forEach(x=>x.classList.remove('on'));1");
    await step('回地圖（新山開放通知）', () => J("SXG.go('map');1"), WAIT.ann + 600);
    await step('通知上的按鈕', () => J("(()=>{const m=document.querySelector('#modal.on');const b=m&&[...m.querySelectorAll('button')].find(x=>x.getClientRects().length);if(!b)return false;b.click();return true;})()"));
    await J("document.querySelectorAll('#modal.on,.sheet.on').forEach(x=>x.classList.remove('on'));1"); await sleep(300);
    if (!(await step('我的位置', () => J("(()=>{const b=document.querySelector('#locBtn');if(!b||!b.getClientRects().length||b.hidden)return false;b.click();return true;})()")))) out.errors.push({ step:'我的位置', error:'正在爬山時地圖上看不到「我的位置」' });
    end(out.errors.length ? 1 : 0, out);
  } catch (e) { console.error(e && e.stack || e); end(2); }
});
