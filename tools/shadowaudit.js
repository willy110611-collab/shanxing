// 影子巡檢（2026-12-22 主人：「畫面會有很多異常黑橢圓」）：凡是畫出來、要等近處地面畫完才畫的影子，它的主人（植物、石頭、道具）根部在畫面上必須看得見。
// 用法：node tools/shadowaudit.js <網址，例如 http://127.0.0.1:8080/> <山 id,逗號分開> [每座山抽幾個位置，預設 24] [--old]
//   每座山白天、晚上各走一遍，每個位置畫一格，記下這一格排隊的影子（SX.scene.shadowLog），拿這一格真的畫出來的立體地面網格（SX.scene.meshScreen）
//   檢查：比主人那一段近的地面，在根部那一直行的頂端有沒有比根部高 2 像素以上（被擋住）。被擋住還排隊＝會變成黑橢圓，算一個問題。
//   --old：網址加 shadow=old（照舊排隊），用來確認這個檢查抓得到問題。有問題時結束代碼是 1。
// 需要本機的 Chrome；只開 127.0.0.1 上的除錯埠，不連任何外部服務
const { spawn } = require('child_process'), fs = require('fs'), path = require('path'), os = require('os');
const [, , BASE0, IDS0, N0, ...rest] = process.argv;
if (!BASE0 || !IDS0) { console.log('用法：node tools/shadowaudit.js <網址> <山 id,…> [位置數] [--old]'); process.exit(2); }
const OLD = rest.includes('--old') || N0 === '--old', N = +(N0 && N0 !== '--old' ? N0 : 24) || 24, PORT = 9300 + Math.floor(Math.random() * 400);
const BASE = BASE0 + (BASE0.includes('?') ? '&' : '?') + 'fakenet=1' + (OLD ? '&shadow=old' : '');
const CH = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => fs.existsSync(p));
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'shadowaudit-'));
const ch = spawn(CH, ['--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + prof, '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--no-first-run', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', 'about:blank'], { stdio:'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const end = c => { try { ch.kill(); } catch (e) {} setTimeout(() => { try { fs.rmSync(prof, { recursive:true, force:true, maxRetries:5 }); } catch (e) {} process.exit(c); }, 1500); };
const PRE = N => `(async()=>{const RAF=()=>new Promise(r=>requestAnimationFrame(()=>r()));const tot=SXG.M.dist;let q=0,bad=0,hid=0,frames=0,ex=[];
for(let n=0;n<${N};n++){const d=tot*(0.03+0.92*n/(${N}-1));SXG.st.dist=d;SX.scene.quality(0);await RAF();await RAF();SX.scene.shadowLog(true);await RAF();const L=SX.scene.shadowLog(false)||[];const M=SX.scene.meshScreen();if(!M)continue;frames++;
 for(const e of L){const [x,y,j,f,z0]=e;if(!(x>=0&&x<=innerWidth&&y>=0&&y<=innerHeight))continue;if(!f){hid++;continue;}q++;
  let cov=false;for(const r of M){if(r[0]>=z0-0.5)continue;for(let c=1;c+2<r.length;c+=2){const xa=r[c],ya=r[c+1],xb=r[c+2],yb=r[c+3];if((xa-x)*(xb-x)<=0&&xa!==xb){const yg=ya+(yb-ya)*(x-xa)/(xb-xa);if(yg<y-2){cov=true;break;}}}if(cov)break;}
  if(cov){bad++;if(ex.length<3)ex.push([Math.round(d),Math.round(x),Math.round(y)]);}}}
return JSON.stringify({frames,queued:q,bad,hidNow:hid,ex});})()`;
(async () => {
  let t; for (let i = 0; i < 60 && !t; i++) { await sleep(300); try { t = (await (await fetch('http://127.0.0.1:' + PORT + '/json')).json()).find(x => x.type === 'page'); } catch (e) {} }
  if (!t) { console.log('Chrome 沒開起來'); return end(2); }
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r); let id = 0; const cb = {}; const errs = [];
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && cb[m.id]) { cb[m.id](m.result); delete cb[m.id]; } else if (m.method === 'Runtime.exceptionThrown') errs.push(JSON.stringify(m.params.exceptionDetails).slice(0, 200)); };
  const S = (m, p = {}) => new Promise(r => { cb[++id] = r; ws.send(JSON.stringify({ id, method:m, params:p })); });
  const J = async x => ((await S('Runtime.evaluate', { expression:x, awaitPromise:true, returnByValue:true })).result || {}).value;
  await S('Runtime.enable'); await S('Emulation.setDeviceMetricsOverride', { width:375, height:812, deviceScaleFactor:1, mobile:true });
  await S('Page.navigate', { url:BASE });
  for (let i = 0; i < 120; i++) { await sleep(500); if (await J("!!(window.SXG&&window.SX&&SX.scene&&SX.scene.shadowLog&&!document.querySelector('#loading:not(.done)'))")) break; }
  if (!(await J('!!(SX.scene&&SX.scene.shadowLog&&SX.scene.meshScreen)'))) { console.log('這個網址的版本沒有影子巡檢需要的測試掛鉤（SX.scene.shadowLog、meshScreen）'); return end(2); }
  await sleep(1500); await J("document.querySelector('#cover')&&document.querySelector('#cover').click();1"); await sleep(600); await J("document.querySelector('#cover')&&document.querySelector('#cover').click();1"); await sleep(2000);
  let total = 0, bad = 0;
  for (const m of IDS0.split(',')) for (const tm of ['day', 'night']) {
    await J(`SXG.startClimb('${m}',true);1`); for (let i = 0; i < 100; i++) { await sleep(300); if (await J(`!!(SXG.M&&SXG.M.id==='${m}'&&SXG.st)`)) break; }
    await sleep(2500); await J(`document.querySelectorAll('#modal').forEach(x=>x.classList.remove('on'));SXG.wx('sunny','${tm}');SXG.st.ms=1e9;SXG.st.encT=9999;1`);
    const r = JSON.parse(await J(PRE(N)) || '{}'); total += r.queued || 0; bad += r.bad || 0;
    console.log((r.bad ? '問題 ' : 'OK   ') + m + ' ' + tm, '排隊的影子', r.queued, '根部被擋住', r.bad, '（根部被擋住、改成跟主人一起畫的', r.hidNow + '）', r.ex && r.ex.length ? '例：位置/x/y ' + JSON.stringify(r.ex) : '');
  }
  console.log((OLD ? '[shadow=old] ' : '') + '合計：排隊的影子 ' + total + '，主人根部被擋住 ' + bad + (errs.length ? '，錯誤 ' + errs.length + ' ' + errs[0] : ''));
  end(bad || errs.length ? 1 : 0);
})();
