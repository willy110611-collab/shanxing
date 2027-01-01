// 停、起步、長按的固定量測：同一段路用假時鐘一格一格走，工作資料夾這一版跟線上版並列印成一張表（只是報表，不擋上線）
// 人體檢查的場景沒有「在階梯上停下再走」，停法改壞了它量不到（2026-12-31 停下收腳會深蹲，它 339 項全一樣）。
// 用法：node tools/gaitreport.js                          四座山、四種走法，這一版對 origin/main
//       node tools/gaitreport.js --mt alishan --sc 停再走   只跑一座山、一種走法
//       node tools/gaitreport.js --base fa630f6 --also d527841   換比的版本、多加幾版並列（逗號分開）
//       node tools/gaitreport.js --at 0.4                 起點往前挪幾公尺（步伐對到的地方不一樣，換幾種起點各跑一次才不會漏）
//       node tools/gaitreport.js --jobs 2 --out 資料夾       同時開幾個瀏覽器（預設 3）；把每一格的數字存下來
// 只開 127.0.0.1 上的網頁伺服器和瀏覽器，不連外、不改檔案。舊版換 js、css、index.html，還有 art 裡跟這一版不一樣的檔（手臂表要跟程式同一版，不然 3D 登山客不出來），其他圖和模型用工作資料夾的
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), { spawn, execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..'), arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
// 每座山量哪一段（公尺）：有階梯、前後也有平路或坡。stop 停再走、fast 長按、fstop 長按停再走、walk 平常走
const ROADS = { alishan:{ walk:[636, 668], stop:[638, 660], fast:[630, 668], fstop:[636, 668] }, xiangshan:{ walk:[203, 220], stop:[203, 220], fast:[85, 112], fstop:[85, 112] }, danda:{ walk:[4605, 4640], stop:[4605, 4640], fast:[4672, 4705], fstop:[4672, 4705] }, yushan:{ walk:[1228, 1262], stop:[1228, 1262], fast:[1228, 1262], fstop:[1228, 1262] } };
const SCENES = { 平常走:'walk', 停再走:'stop', 長按:'fast', 長按停:'fstop' }, TOL = 0.1, WAIT = { boot:90, climb:60, model:30, call:120 };   // TOL：比線上版差超過幾成就標 ▲；WAIT：各等幾秒
const mts = arg('mt', Object.keys(ROADS).join(',')).split(','), scs = arg('sc', Object.keys(SCENES).join(',')).split(','), OUT = arg('out', null), JOBS = +arg('jobs', 3), AT = +arg('at', 0);
const bad = mts.filter(m => !ROADS[m]).concat(scs.filter(s => !SCENES[s])); if (bad.length) { console.error('不認得：' + bad.join('、')); process.exit(2); }
const CH = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => fs.existsSync(p));
if (!CH) { console.error('找不到 Chrome'); process.exit(2); }
const TYPES = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.json':'application/json', '.webp':'image/webp', '.png':'image/png', '.jpg':'image/jpeg', '.woff2':'font/woff2', '.mp3':'audio/mpeg', '.ogg':'audio/ogg', '.glb':'model/gltf-binary' };
const sleep = ms => new Promise(r => setTimeout(r, ms)), TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'gaitreport-')), git = (...a) => execFileSync('git', a, { cwd:ROOT, maxBuffer:1 << 28 });
process.on('exit', () => { try { fs.rmSync(TMP, { recursive:true, force:true, maxRetries:5 }); } catch (e) {} });

const boostOf = dir => { const m = /const BOOST = ([\d.]+)/.exec(fs.readFileSync(path.join(dir, 'js/game.js'), 'utf8')); return m ? +m[1] : 'NaN'; };   // 184 以前長按加速幾倍寫在 game.js，之後在 SX.BOOST
function version(ref){   // 舊版的 js、css、index.html 拿出來放暫存資料夾
  const sha = git('rev-parse', '--short', ref + '^{commit}').toString().trim(), dir = path.join(TMP, sha);
  for (const f of git('ls-tree', '-r', '-z', '--name-only', sha, 'js', 'css', 'index.html').toString().split('\0').concat(git('diff', '--name-only', '--diff-filter=DM', '-z', sha, '--', 'art').toString().split('\0')).filter(Boolean)) { const p = path.join(dir, f); fs.mkdirSync(path.dirname(p), { recursive:true }); fs.writeFileSync(p, git('show', sha + ':' + f)); }
  return { name:ref === 'origin/main' ? '線上' : ref, dir, sha, boost:boostOf(dir) };
}

// ───── 頁面裡：每畫一格登山客就記一筆；__run 用假時鐘照遊戲自己的速度往前走
function page(BOOST){
  const F = SX.full3d, T = F.hk().T, v = () => new T.Vector3(), draw = F.hero, G = SX.scene.geo(); window.__R = []; window.__ph = '';
  const stair = d => { for (let k = 0; k <= 15; k++) { const i = Math.floor((d - k * 0.2) / G.SEG); if (i >= 0 && G.stepF[i] === 1 && G.elev[i + 1] > G.elev[i]) return 1; } return 0; };   // 在階梯上，或剛離開 3 公尺內
  F.hero = function(s){
    const r = draw.apply(this, arguments); if (!r || !(s.dt > 0)) return r;
    const H = F.hk().H3, RG = H.rig, sc = H.g.scale.x * 100, od = H.odo, y0 = H.g.position.y * 100, L = b => H.g.worldToLocal(b.getWorldPosition(v())), hp = L(RG.hips.b), e = H.gear.pole; H.g.updateMatrixWorld(true);
    const gi = H.g.getWorldQuaternion(new T.Quaternion()).invert(), n2 = x => +x.toFixed(2);
    const legs = [0, 1].map(i => { const B = RG[i], h = L(B.thigh.b), n = L(B.shin.b), a = L(B.foot.b), q = RG.fp && RG.fpOn && RG.fp.leg[i]; return { knee:n2(h.sub(n).angleTo(n.clone().sub(a)) * 180 / Math.PI), pel:n2((hp.y - a.y) * sc), z:n2((od - a.z) * sc), toe:n2((od - L(B.toe.b).z) * sc), st:q && q.act ? (q.on ? 1 : 2) : 0 }; });
    const arms = !e || !e.poles ? null : [0, 1].map(i => { const B = RG[i], tp = H.g.worldToLocal(e.poles[i].localToWorld(new T.Vector3(0, -e.len, 0))), q = gi.clone().multiply(B.hand.getWorldQuaternion(new T.Quaternion())), l = B.__q; B.__q = q; const w = B.last ? B.last.wy * sc - (B.last.tip.y * sc + y0) : 0; return { sh:n2(L(B.arm.b).y * sc + y0), u:n2(-tp.z * sc), h:n2(tp.y * sc + y0 + w), wr:l ? n2(l.angleTo(q) * 180 / Math.PI) : 0 }; });
    __R.push({ d:+s.dist.toFixed(4), ph:__ph, mv:+(H.mvS || 0).toFixed(3), st:stair(s.dist), snd:r.step ? 1 : 0, legs, arms }); return r;
  };
  const o = SX.scene.render; let s = null, hold = false, fk = 0, on = 0; const pn = performance.now.bind(performance); SX.scene.render = function(q){ if (hold) return; s = q; return o.call(this, q); }; performance.now = () => on ? fk : pn();
  window.__ready = () => !!s; window.__go = d => { fk = fk || pn(); on = 1; hold = true; s = Object.assign({}, s, { total:SXG.M.dist, dist:d }); };
  window.__run = (n, stop, boost, ph, end) => { __ph = ph; const dt = 1 / 60, g0 = SX.scene.gait().g; if (stop) Object.assign(g0, { act:'hiker_stop', at:0, dur:1e9 }); else g0.act = null;   /* 停：照遊戲停下來做動作的路走（不指定做哪個動作，只站著） */ for (let i = 0; i < n; i++) { if (s.dist >= end) return false; const g = SX.scene.gait().g; g.tB = g.tI = g.tH = 999; if (SX.scene.calm) SX.scene.calm(); fk += dt * 1000; const V = SX.speedAt(SXG.M, s.dist) * (boost ? BOOST : 1) * SX.scene.pace(); if (!(V >= 0)) throw new Error('算不出走多快（' + V + '）'); s.dist += V * dt; s.t = (s.t || 0) + dt; s.dt = dt; s.speed = V; s.boost = !!boost; s.rest = s.sleep = false; s.stam = 100; s.frac = s.dist / s.total; s.fps = 60; o.call(SX.scene, s); } return true; };
  return 1;
}

// 一個瀏覽器跑一版的一座山（全部走法）
async function run(ver, mt, port){
  const prof = fs.mkdtempSync(path.join(TMP, 'p-')), ch = spawn(CH, ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + prof, '--window-size=375,812', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--no-first-run', 'about:blank'], { stdio:'ignore' });
  try {
    let dbg = 0, t = null; for (let i = 0; i < 100 && !t; i++) { await sleep(200); try { dbg = +fs.readFileSync(path.join(prof, 'DevToolsActivePort'), 'utf8').split('\n')[0]; t = (await (await fetch(`http://127.0.0.1:${dbg}/json`)).json()).find(x => x.type === 'page'); } catch (e) {} } if (!t) throw new Error('Chrome 沒開起來');
    const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r); let id = 0; const cb = {}, errs = [];
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && cb[m.id]) { cb[m.id](m.result || {}); delete cb[m.id]; } else if (m.method === 'Runtime.exceptionThrown') { const d = m.params.exceptionDetails; errs.push(String((d.exception && d.exception.description) || d.text).split('\n')[0]); } };
    const S = (m, p = {}) => new Promise(r => { cb[++id] = r; ws.send(JSON.stringify({ id, method:m, params:p })); }), J = async x => { const r = await Promise.race([S('Runtime.evaluate', { expression:x, awaitPromise:true, returnByValue:true }), sleep(WAIT.call * 1000).then(() => { throw new Error('頁面 ' + WAIT.call + ' 秒沒回應'); })]); if (r.exceptionDetails) throw new Error(String(r.exceptionDetails.exception && r.exceptionDetails.exception.description).split('\n')[0]); return (r.result || {}).value; };
    const until = async (x, sec, what) => { for (let i = 0; i < sec * 4; i++) { if (await J(x)) return; await sleep(250); } throw new Error(what + '等了 ' + sec + ' 秒還沒好'); };
    await S('Runtime.enable'); await S('Page.enable'); await S('Emulation.setDeviceMetricsOverride', { width:375, height:812, deviceScaleFactor:1, mobile:true }); await S('Page.navigate', { url:`http://127.0.0.1:${port}/index.html?fakenet=1` });
    await until("!!(window.SXG&&window.SX&&SX.scene&&!document.querySelector('#loading:not(.done)'))", WAIT.boot, '遊戲'); await sleep(1000);
    for (let i = 0; i < 2; i++) { for (const type of ['mousePressed', 'mouseReleased']) await S('Input.dispatchMouseEvent', { type, x:187, y:400, button:'left', clickCount:1 }); await sleep(1000); }
    await J(`SXG.SV.guide={done:'2026-01-01'};SXG.SV.unlockAll=true;SXG.SV.annSeen='x';SXG.wx('sun','day');SXG.startClimb('${mt}',true);1`); await until(`!!(SXG.M&&SXG.M.id==='${mt}'&&SXG.st)`, WAIT.climb, '進山'); await sleep(1500);
    for (let i = 0; i < 6; i++) { if (!await J("(()=>{const m=document.querySelector('#modal.on');if(!m)return false;const b=[...m.querySelectorAll('button')].filter(x=>x.getClientRects().length);(b[b.length-1]||m).click();return true})()")) break; await sleep(400); }
    await J("SXG.wx('sunny','day');SXG.st.ms=1e9;SXG.st.encT=99999;1"); await until('(()=>{const h=SX.full3d.hk().H3;return !!(h&&h.ok&&h.gear&&h.gear.pole&&h.gear.pole.poles)})()', WAIT.model, '3D 登山客'); await sleep(500);
    await J('(' + page + ')(SX.BOOST||' + ver.boost + ')'); await until('__ready()', 10, '第一格畫面'); const out = {};
    for (const sc of scs) { const key = SCENES[sc], [d0, d1] = ROADS[mt][key].map(d => d + AT), fast = key[0] === 'f' ? 1 : 0, stop = /stop$/.test(key);
      await J(`__go(${d0}-4);__run(1e4,0,0,'x',${d0});__R.length=0;1`);
      for (let i = 0; i < 400; i++) if (!await J(stop ? `__run(${(fast ? 50 : 70) + (i * 37) % 53},0,${fast},'走',${d1})&&(__run(${[180, 130, 240][i % 3]},1,0,'停',${d1}),true)` : `__run(300,0,${fast},'走',${d1})`)) break;
      const R = []; for (;;) { const q = JSON.parse(await J('JSON.stringify(__R.splice(0,1000))')); if (!q.length) break; R.push(...q); } if (R.length < 100) throw new Error(sc + '只記到 ' + R.length + ' 格'); out[sc] = R; }
    ws.close(); return { out, errs:[...new Set(errs)] };
  } finally { ch.kill(); }
}

// ───── 算數字
// [名字, 怎樣算好（1 大的好、-1 小的好、0 只列出來）, 差多少以內不算（單位照名字）, 小數]
const COLS = [['階梯骨盆', 1, 1, 0], ['階梯肩膀', 1, 1, 0], ['階梯膝', -1, 2, 0], ['平路骨盆', 1, 1, 0], ['平路膝', -1, 2, 0], ['杖尖一格', -1, 2, 1], ['杖跳/次', -1, 0.05, 2], ['手腕', -1, 3, 0], ['腳滑', -1, 0.1, 2], ['兩腳前後', 0, 0, 0], ['站定後響', -1, 0, 0], ['首步格', 0, 0, 0]];
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
function measure(R){
  const o = {}, zone = z => R.filter(r => r.st === z && r.arms), pel = r => Math.max(r.legs[0].pel, r.legs[1].pel), kn = r => Math.max(r.legs[0].knee, r.legs[1].knee), lo = (a, f) => a.length ? Math.min(...a.map(f)) : null, hi = (a, f) => a.length ? Math.max(...a.map(f)) : null;
  const s = zone(1), f = zone(0); o['階梯骨盆'] = lo(s, pel); o['階梯肩膀'] = lo(s, r => Math.min(r.arms[0].sh, r.arms[1].sh)); o['階梯膝'] = hi(s, kn); o['平路骨盆'] = lo(f, pel); o['平路膝'] = hi(f, kn);
  let tip = 0, wr = 0, slip = 0, big = 0, stops = 0, late = 0; const gap = [], first = [];
  for (let i = 1; i < R.length; i++) { const p = R[i - 1], r = R[i], halt = r.ph === '停';
    if (halt && p.ph !== '停') stops++; if (halt && !(r.mv > 0) && r.snd) late++; if (p.ph === '停' && !halt && !(p.mv > 0)) gap.push(Math.abs(p.legs[0].z - p.legs[1].z));
    if (p.ph === '停' && !halt && r.st) { let j = i, k = -1; for (; j < Math.min(R.length, i + 120) && k < 0; j++) for (const l of [0, 1]) if (R[j].legs[l].st === 2 && R[j - 1].legs[l].st !== 2) k = l; if (k >= 0) { let q = j; while (q < R.length && R[q].legs[k].st === 2) q++; first.push(q - j + 1); } }   // 再走後第一隻抬起來的腳擺了幾格
    for (const l of [0, 1]) if (r.legs[l].st === 1 && p.legs[l].st === 1) slip = Math.max(slip, Math.abs(r.legs[l].toe - p.legs[l].toe));
    if (r.arms && p.arms) for (const l of [0, 1]) { const a = r.arms[l], b = p.arms[l], d = Math.hypot(a.u - b.u + (r.d - p.d) * 100, a.h - b.h); tip = Math.max(tip, d); if (d > 20) big++; wr = Math.max(wr, a.wr); } }
  o['杖尖一格'] = tip; o['杖跳/次'] = stops ? big / stops : big; o['手腕'] = wr; o['腳滑'] = slip; o['兩腳前後'] = mean(gap); o['站定後響'] = stops ? late : null; o['首步格'] = mean(first); return o;
}
const worse = (c, now, base) => c[1] && now != null && base != null && c[1] * (base - now) > Math.max(c[2], Math.abs(base) * TOL);

(async () => {
  const vers = [version(arg('base', 'origin/main')), ...(arg('also', '') ? arg('also', '').split(',').map(version) : []), { name:'這一版', dir:ROOT, sha:null, boost:boostOf(ROOT) }], t0 = Date.now();
  for (const v of vers) { v.srv = http.createServer((q, s) => { let u = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (u.endsWith('/')) u += 'index.html'; const own = path.join(v.dir, u), f = /^\/(js|css)\/|^\/index\.html$/.test(u) || fs.existsSync(own) ? own : path.join(ROOT, u); if (!f.startsWith(v.dir) && !f.startsWith(ROOT)) { s.writeHead(403); return s.end(); } fs.readFile(f, (e, d) => { if (e) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'Content-Type':TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control':'no-store' }); s.end(d); }); }); await new Promise(r => v.srv.listen(0, '127.0.0.1', r)); }
  const todo = mts.flatMap(m => vers.map(v => ({ m, v }))), res = {}, fail = [];
  await Promise.all(Array.from({ length:Math.min(JOBS, todo.length) }, async () => { for (let j; (j = todo.shift());) { try { const r = await run(j.v, j.m, j.v.srv.address().port); for (const s of scs) { res[[j.m, s, j.v.name]] = measure(r.out[s]); if (OUT) { fs.mkdirSync(OUT, { recursive:true }); fs.writeFileSync(path.join(OUT, `${j.m}_${s}_${j.v.name.replace(/[^\w一-龥.-]/g, '_')}.json`), JSON.stringify(r.out[s])); } } for (const e of r.errs) fail.push(`${j.m} ${j.v.name}：遊戲出錯 ${e}`); } catch (e) { fail.push(`${j.m} ${j.v.name}：${e.message}`); } } }));
  console.log('停、起步、長按量測（公分、度；▲＝比「' + vers[0].name + '」差超過一成）　' + vers.map(v => v.name + (v.sha ? ' ' + v.sha : '')).join('、'));
  console.log('| 山 | 走法 | 版本 | ' + COLS.map(c => c[0]).join(' | ') + ' |\n|' + '---|'.repeat(COLS.length + 3)); let n = 0;
  for (const m of mts) for (const s of scs) for (const v of vers) { const o = res[[m, s, v.name]], b = res[[m, s, vers[0].name]]; if (!o) continue; console.log(`| ${m} | ${s} | ${v.name} | ` + COLS.map(c => { const x = o[c[0]]; if (x == null) return '－'; const w = b && v !== vers[0] && worse(c, x, b[c[0]]); if (w && v === vers[vers.length - 1]) n++; return x.toFixed(c[3]) + (w ? ' ▲' : ''); }).join(' | ') + ' |'); }
  console.log(`\n這一版比「${vers[0].name}」差超過一成：${n} 格。用了 ${Math.round((Date.now() - t0) / 1000)} 秒`); if (fail.length) console.log('沒量到或出錯：\n- ' + fail.join('\n- ')); for (const v of vers) v.srv.close(); process.exit(fail.length ? 1 : 0);
})();
