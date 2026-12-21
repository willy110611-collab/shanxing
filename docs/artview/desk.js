// 森呼吸｜動畫調整台（美術總覽頁裡的面板；要在電腦上把總覽頁「裝成桌面程式」才能讀寫遊戲資料夾）
// 這是範本：docs/artview/artview.py 產生總覽頁時，把 js/art.js 的切格程式原封不動塞進下面兩個記號，存成 tools/artview_out/desk.js。
// 所以調整台量格子、鏡射補光、畫一格的方法跟遊戲同一份；遊戲改了那段程式而總覽頁沒重新產生，調整台會跳出提醒。
// 調整存在遊戲資料夾的 art/adjust.json（遊戲 js/art.js 的 applyAdj、js/game.js 的 gearDoll 讀它），舊版存在 tools/.animdesk/history/。
(function(){
'use strict';
const A = {};   // 下面搬來的程式有些地方會寫 A.xxx，給它一個空殼
// ───── 從 js/art.js 搬來（artview.py 塞進來，不要手改）─────
/*ARTJS_SEGMENT*/
/*ARTJS_PUT*/
const SEG_HASH = '/*SEG_HASH*/';
// ───── 調整台自己的程式 ─────
const DEF_ROOT = 'D:/##Claude##/山行';
const SEG_MARK = [['const WALK16 = ', '// 解開的圖（e.live）才拿得到'], ['function frameOf(e, i)', 'A.drawFrame = function']];
function segOf(src){ src = src.replace(/\r\n/g, '\n'); return SEG_MARK.map(([a, b]) => { const i = src.indexOf(a), j = src.indexOf(b); return i >= 0 && j > i ? src.slice(i, j) : ''; }).join('\n/*--*/\n'); }
function fnv(s){ let h = 0x811c9dc5; for (const ch of s) { h ^= ch.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16) + ':' + [...s].length; }
const $ = (s, el) => (el || document).querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
const clone = o => JSON.parse(JSON.stringify(o));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const GEAR = ['hat', 'pack', 'pole'], GEAR_NAME = { hat:'帽子', pack:'背包', pole:'登山杖' };
const CAT = [
  ['登山客走路、轉彎', id => /^hiker_/.test(id) && /(walk|step|turn)/.test(id) && !/(front|side)_/.test(id)],
  ['登山客爬階梯', id => /^hiker_.*stairs/.test(id)],
  ['登山客跳、廣場動作', id => /^hiker_/.test(id)],
  ['寵物', id => /^pet_/.test(id) && !/magpie/.test(id)],
  ['藍鵲', id => /magpie/.test(id)],
  ['其他多格圖', () => true]
];
const S = { desk:null, root:DEF_ROOT, man:[], items:{}, adj:{ anim:{}, gearme:{} }, savedTxt:'', redraw:{}, ids:[], cur:null, lib:{}, sel:0,
  play:true, speed:0.5, onion:false, bg:'none', flip:false, t0:0, mode:'anim', segOk:true, hasFile:false, gearPick:{}, gearSel:'hat', zoom:1, fix:null };

// ───── 讀寫遊戲資料夾 ─────
const P = p => S.root.replace(/[\\/]+$/, '') + '/' + p;
async function readText(p){ return S.desk.fs.readFile(P(p), 'utf8'); }
async function readJson(p, dflt){ try { return JSON.parse(await readText(p)); } catch (e) { return dflt; } }
async function readBitmap(p){ const b = await S.desk.fs.readFile(P(p)); const ext = p.split('.').pop().toLowerCase(); return createImageBitmap(new Blob([b], { type: ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'png' ? 'image/png' : 'image/webp' })); }
const stamp = () => { const d = new Date(), z = n => String(n).padStart(2, '0'); return `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`; };

// ───── 介面 ─────
const CSS = `
#ad{position:fixed;inset:0;z-index:50;background:var(--bg);color:var(--ink);display:none;flex-direction:column;font:14px/1.45 system-ui,"Microsoft JhengHei",sans-serif}
#ad.on{display:flex}
#ad button,#ad select,#ad input,#ad textarea{font:inherit;color:var(--ink);background:var(--card);border:1px solid var(--line);border-radius:8px;min-height:32px;padding:3px 10px}
#ad button{cursor:pointer}#ad button:disabled{opacity:.4;cursor:default}
#ad button.pri{background:var(--moss);color:#fff;border-color:var(--moss)}
#ad button.on{background:var(--ink);color:var(--bg)}
#ad .top{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:8px 12px;border-bottom:1px solid var(--line)}
#ad .top h2{margin:0 8px 0 0;font-size:18px}
#ad .msg{flex:1 1 200px;color:var(--mute)}
#ad .warn{background:var(--amber);color:#fff;padding:6px 12px}
#ad .body{flex:1;display:grid;grid-template-columns:230px 1fr;min-height:0}
#ad .list{overflow:auto;border-right:1px solid var(--line);padding:6px}
#ad .list h4{margin:10px 4px 4px;font-size:13px;color:var(--mute)}
#ad .list button{display:block;width:100%;text-align:left;margin:2px 0;font-family:ui-monospace,Consolas,monospace;font-size:12.5px;border-radius:6px}
#ad .list button.cur{outline:2px solid var(--blue)}
#ad .list .dot{color:var(--amber);font-weight:bold}
#ad .main{overflow:auto;padding:10px 14px 40px}
#ad .row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:6px 0}
#ad .stage{display:flex;flex-wrap:wrap;gap:12px}
#ad figure{margin:0}#ad figcaption{font-weight:bold;margin-bottom:3px}
#ad canvas.pv{background:repeating-conic-gradient(light-dark(#ece7da,#283229) 0 25%,transparent 0 50%) 0 0/16px 16px;border:1px solid var(--line);border-radius:8px}
#ad .strip{display:flex;gap:6px;overflow-x:auto;padding:6px 2px 10px}
#ad .fr{flex:none;border:2px solid var(--line);border-radius:8px;background:var(--card);padding:2px;text-align:center;font-size:11.5px;cursor:grab;position:relative}
#ad .fr.sel{border-color:var(--blue)}#ad .fr.off{opacity:.4}#ad .fr.drop{border-style:dashed;border-color:var(--amber)}
#ad .fr canvas{display:block}
#ad .box{border:1px solid var(--line);border-radius:10px;padding:8px 10px;margin:10px 0;background:var(--card)}
#ad .box h3{margin:0 0 6px;font-size:15px}
#ad .note{color:var(--mute);font-size:12.5px}
#ad .log{white-space:pre-wrap;font-family:ui-monospace,Consolas,monospace;font-size:12px;max-height:180px;overflow:auto;background:var(--bg);padding:6px;border-radius:6px}
#ad .fixwrap{overflow:auto;max-height:70vh;border:1px solid var(--line);border-radius:8px}
`;
function ui(){
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const d = document.createElement('div'); d.id = 'ad';
  d.innerHTML = `<div class="top"><h2>動畫調整台</h2><span class="msg" id="adMsg"></span>
    <label>遊戲資料夾 <input id="adRoot" size="22"></label><button id="adLoad">讀遊戲資料夾</button>
    <button class="pri" id="adSave" disabled>存進遊戲</button><button id="adUndo" disabled>退回上一次存的</button><button id="adX">關閉</button></div>
    <div id="adWarn"></div><div class="body"><div class="list" id="adList"></div><div class="main" id="adMain"></div></div>`;
  document.body.appendChild(d);
  $('#adRoot').value = S.root;
  $('#adX').onclick = () => d.classList.remove('on');
  $('#adLoad').onclick = () => loadAll().catch(err);
  $('#adSave').onclick = () => save().catch(err);
  $('#adUndo').onclick = () => undo().catch(err);
  document.addEventListener('keydown', key);
  const hb = document.querySelector('header .bar');
  if (hb) { const b = document.createElement('button'); b.textContent = '動畫調整台'; b.setAttribute('aria-pressed', 'false'); b.onclick = () => open(); hb.appendChild(b); }
}
const msg = t => { const m = $('#adMsg'); if (m) m.textContent = t; };
function err(e){ console.error(e); msg('出錯了：' + (e && e.message || e)); }
const dirty = () => JSON.stringify(cleanAdj()) !== S.savedTxt;
function refreshTop(){ $('#adSave').disabled = !S.man.length || !dirty(); $('#adSave').textContent = dirty() ? '存進遊戲（有沒存的調整）' : '存進遊戲'; }

async function open(){
  $('#ad').classList.add('on');
  if (S.desk && S.desk.fs) return;
  const desk = await (window.claude && claude.use ? claude.use('desktop') : null);
  if (desk && desk.fs) { S.desk = desk; msg('按「讀遊戲資料夾」開始（第一次會問要不要讓它讀寫電腦裡的檔案）'); return; }
  const main = $('#adMain'); $('#adList').innerHTML = '';
  const state = desk && desk.install ? await desk.install.state().catch(() => 'unavailable') : 'unavailable';
  main.innerHTML = `<div class="box"><h3>這個功能要在電腦上用</h3><p>動畫調整台會直接讀寫遊戲資料夾裡的圖和調整表，所以要在電腦的 Claude 桌面版，把這個總覽頁「裝成桌面程式」再打開。手機和瀏覽器只能看總覽。</p>${state === 'available' ? '<button class="pri" id="adInst">裝成桌面程式</button>' : state === 'installed' ? '<button class="pri" id="adOpenApp">打開桌面程式</button>' : '<p class="note">請在電腦的 Claude 桌面版打開這一頁，選單裡有「Install as app（裝成桌面程式）」。</p>'}</div>`;
  const ib = $('#adInst'), ob = $('#adOpenApp');
  if (ib) ib.onclick = () => desk.install.request().then(r => msg(r === 'installed' ? '裝好了：到電腦的程式清單打開「森呼吸美術圖總覽」' : '沒有裝')).catch(err);
  if (ob) ob.onclick = () => desk.install.open && desk.install.open().catch(err);
}

// ───── 讀進來 ─────
async function loadAll(){
  if (!S.desk || !S.desk.fs) { await open(); if (!S.desk) return; }
  S.root = $('#adRoot').value.trim() || DEF_ROOT; try { localStorage.setItem('ad-root', S.root); } catch (e) {}
  msg('讀取中…');
  S.man = await readJson('art/manifest.json', null);
  if (!Array.isArray(S.man)) { S.man = []; msg('這個資料夾裡找不到 art/manifest.json：請確認遊戲資料夾的位置'); return; }
  S.items = {}; S.man.forEach(it => { S.items[it.file.replace(/\.[a-z]+$/i, '')] = it; });
  S.hasFile = await S.desk.fs.exists(P('art/adjust.json'));
  const a = S.hasFile ? await readJson('art/adjust.json', {}) : {};
  S.adj = { anim: a.anim || {}, gearme: a.gearme || {} }; S.savedTxt = JSON.stringify(cleanAdj());
  S.redraw = await readJson('docs/artview/redraw.json', {});
  const src = await readText('js/art.js').catch(() => '');
  S.segOk = fnv(segOf(src)) === SEG_HASH;
  // 轉彎圖遊戲只播前幾格：規則只寫在 js/trail.js（TURN_ROW 和 gaitDraw 裡的 walkFrame），這裡每次讀遊戲資料夾時照著讀
  const tr = await readText('js/trail.js').catch(() => ''), m1 = tr.match(/const TURN_ROW = \/(.+?)\/;/), m2 = tr.match(/walkFrame\(TURN_ROW\.test\(id\) \? (\d+)/);
  S.cap = m1 && m2 ? { re:new RegExp(m1[1]), n:+m2[1] } : null;
  $('#adWarn').innerHTML = (S.cap ? '' : '<div class="warn">讀不到 js/trail.js 裡「轉彎圖只播前幾格」的規則：轉彎圖的播放可能跟遊戲不一樣，先不要調轉彎圖，請 Claude 看一下。</div>') + (S.segOk ? '' : '<div class="warn">遊戲的切格程式（js/art.js）改過了，這個調整台還是舊的：看到的格子可能跟遊戲不一樣。請 Claude 重跑 docs/artview/artview.py、重新發布總覽頁。</div>');
  S.ids = Object.keys(S.items).filter(id => !S.items[id].lazy && sheetOf(id)).sort();
  S.lib = {}; renderList(); refreshTop(); refreshUndo();
  msg(`讀到 ${S.ids.length} 組動畫圖${S.items.gearme_rest ? '和裝備欄紙娃娃' : ''}。點左邊一組開始調整。`);
  const first = $('#adList button'); if (!S.cur && first) pick(first.dataset.id);
}
// 遊戲只播前幾格的圖（轉彎圖）回格數，其他回 0；這種圖跟「格數寫死」的一樣不能加減格
function capOf(id){ return S.cap && S.cap.re.test(id) ? S.cap.n : 0; }
function lockN(id){ return ADJ_FIXED.test(id) || capOf(id) > 0; }
function renderList(){
  const used = new Set(), html = [];
  for (const [t, f] of CAT) { const ids = S.ids.filter(id => !used.has(id) && f(id)); ids.forEach(id => used.add(id)); if (!ids.length) continue;
    html.push(`<h4>${t}</h4>` + ids.map(id => `<button data-id="${id}" class="${S.cur === id ? 'cur' : ''}">${S.adj.anim[id] ? '<span class="dot">● </span>' : ''}${S.redraw[id] ? '⚑ ' : ''}${id}${lockN(id) ? ' 🔒' : ''}</button>`).join('')); }
  if (S.items.gearme_rest) html.push(`<h4>裝備欄紙娃娃</h4><button data-id="@gear" class="${S.cur === '@gear' ? 'cur' : ''}">${Object.keys(S.adj.gearme).length ? '<span class="dot">● </span>' : ''}帽子、背包、登山杖圖層</button>`);
  $('#adList').innerHTML = html.join('');
  $('#adList').querySelectorAll('button').forEach(b => b.onclick = () => pick(b.dataset.id));
}
async function loadAnim(id){
  if (S.lib[id]) return S.lib[id];
  const it = S.items[id], img = await readBitmap('art/' + it.file);
  const e = await prep({ id, file:it.file }, img);   // 跟遊戲同一支（js/art.js 的 prep）
  e.file = it.file; S.lib[id] = e; return e;
}
async function pick(id){
  S.cur = id; S.sel = 0; S.mode = id === '@gear' ? 'gear' : 'anim'; S.fix = null; renderList();
  if (S.mode === 'gear') return renderGear();
  msg('讀圖、量格子中…'); await loadAnim(id); msg(''); renderAnim();
}

// ───── 調整表 ─────
function cleanAdj(){
  const o = { anim:{}, gearme:{} };
  for (const id in S.adj.anim) { const a = S.adj.anim[id]; if (a && a.seq && a.seq.length) o.anim[id] = { seq:a.seq.map(s => { const r = { i:s.i }; if (s.mx != null) r.mx = s.mx; if (s.ox) r.ox = s.ox; if (s.oy) r.oy = s.oy; if (s.box) r.box = s.box.map(Math.round); if (s.n > 1) r.n = s.n; return r; }) }; }
  const g = S.adj.gearme; if (g.order) o.gearme.order = g.order.slice(); for (const s of GEAR) if (g[s] && (g[s].dx || g[s].dy)) o.gearme[s] = { dx:+(+g[s].dx || 0).toFixed(2), dy:+(+g[s].dy || 0).toFixed(2) };
  return o;
}
// 存檔的樣子：每一格一行，主人或 Claude 打開檔案也看得懂
function fmtAdj(o){
  const an = Object.keys(o.anim).map(id => '  ' + JSON.stringify(id) + ': { "seq": [\n' + o.anim[id].seq.map(s => '   ' + JSON.stringify(s)).join(',\n') + '\n  ] }').join(',\n');
  return '{\n "anim": {' + (an ? '\n' + an + '\n ' : '') + '},\n "gearme": ' + JSON.stringify(o.gearme) + '\n}\n';
}
const defSeq = e => e.frames.map((f, i) => ({ i }));
function seqOf(id){ const a = S.adj.anim[id]; return a && a.seq ? a.seq : defSeq(S.lib[id]); }
function isDefault(id, seq){ const e = S.lib[id]; return seq.length === e.frames.length && seq.every((s, k) => s.i === k && s.mx == null && !s.ox && !s.oy && !s.box && !(s.n > 1)); }
function setSeq(id, seq){ if (isDefault(id, seq)) delete S.adj.anim[id]; else S.adj.anim[id] = { seq }; renderList(); refreshTop(); }
const editSeq = fn => { const id = S.cur, seq = clone(seqOf(id)); fn(seq); setSeq(id, seq); renderAnim(); };
const effMx = (e, s) => s.mx != null ? s.mx : !!e.frames[s.i].mx;

// ───── 畫 ─────
// 照遊戲的 drawFrame 畫一格：鏡射格用補光圖（imgM）
function drawF(ctx, e, f, cx, by, h, flip){ const mir = f.mx ? !flip : flip, img = mir && e.imgM ? e.imgM : e.img; put(ctx, e, f, img, 0, 1, cx, by, h, mir, 0, 0, 1, 1); }
function drawBg(ctx, W, H, t){
  if (S.bg === 'none') return;
  const g = ctx.createLinearGradient(0, 0, 0, H);
  if (S.bg === 'day') { g.addColorStop(0, '#bfe0f5'); g.addColorStop(0.62, '#e8f2e0'); g.addColorStop(0.62, '#b7a27a'); g.addColorStop(1, '#8d7a55'); }
  else if (S.bg === 'night') { g.addColorStop(0, '#0d1428'); g.addColorStop(0.62, '#1b2236'); g.addColorStop(0.62, '#2a2a2e'); g.addColorStop(1, '#1c1c20'); }
  else { g.addColorStop(0, '#9aa5ad'); g.addColorStop(0.62, '#b9c1c4'); g.addColorStop(0.62, '#7d7566'); g.addColorStop(1, '#5f594e'); }
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
}
function drawFx(ctx, W, H, t){
  if (S.bg === 'night') {   // 示意：整個畫面變暗，前面地上一圈頭燈光
    ctx.save(); ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = 'rgb(120,130,175)'; ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'screen'; const r = ctx.createRadialGradient(W / 2, H * 0.9, 4, W / 2, H * 0.9, W * 0.55); r.addColorStop(0, 'rgba(255,230,170,.55)'); r.addColorStop(1, 'rgba(255,230,170,0)'); ctx.fillStyle = r; ctx.fillRect(0, 0, W, H); ctx.restore();
  } else if (S.bg === 'rain') {
    ctx.save(); ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 1.2;
    for (let i = 0; i < 40; i++) { const x = (i * 53 + t * 0.3) % (W + 40) - 20, y = (i * 97 + t * 0.9) % (H + 40) - 20; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 4, y + 14); ctx.stroke(); }
    ctx.restore();
  }
}
function drawStage(cv, e, frames, k, t, guides){
  const ctx = cv.getContext('2d'), W = cv.width, H = cv.height, by = H * 0.9, h = H * 0.72 / (e.hk || 1), cx = W / 2;
  ctx.clearRect(0, 0, W, H); drawBg(ctx, W, H, t);
  if (S.onion && frames.length > 1) { ctx.save(); ctx.globalAlpha = 0.3; drawF(ctx, e, frames[(k - 1 + frames.length) % frames.length], cx, by, h, S.flip); ctx.restore(); }
  drawF(ctx, e, frames[k % frames.length], cx, by, h, S.flip);
  drawFx(ctx, W, H, t);
  if (guides) { ctx.save(); ctx.strokeStyle = 'rgba(214,80,60,.8)'; ctx.setLineDash([5, 4]); ctx.beginPath(); ctx.moveTo(0, by + 0.5); ctx.lineTo(W, by + 0.5); ctx.moveTo(cx + 0.5, 0); ctx.lineTo(cx + 0.5, H); ctx.stroke(); ctx.restore(); }
}

// ───── 動畫畫面（功能 2～7、10～12）─────
function renderAnim(){
  const id = S.cur, e = S.lib[id], seq = seqOf(id), fixed = lockN(id), cap = capOf(id), after = applyAdj(id, e.frames, S.adj.anim[id]);
  const s = seq[S.sel] || seq[0]; if (S.sel >= seq.length) S.sel = 0;
  const main = $('#adMain');
  main.innerHTML = `
  <div class="row"><b style="font-size:17px;font-family:ui-monospace,Consolas,monospace">${id}</b><span class="note">${e.frames.length} 格，播放 ${after.length} 拍${cap ? `。🔒 遊戲裡只播前 ${cap} 格（後面的格子不會出現）：只能換格子、移位置，不能加減格；要讓某一格出現，把它拖到前 ${cap} 格` : fixed ? '。🔒 這組的格數寫死在登山畫面程式裡：只能換格子、移位置，不能加減格' : ''}</span></div>
  <div class="row">
    <button id="aPlay">${S.play ? '暫停' : '播放'}</button><button id="aPrev">◀ 上一格</button><button id="aNext">下一格 ▶</button>
    <label>速度 <select id="aSpd">${[[0.15, '很慢'], [0.3, '慢'], [0.5, '普通'], [1, '快']].map(([v, t]) => `<option value="${v}"${v === S.speed ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
    <button id="aOnion" class="${S.onion ? 'on' : ''}">洋蔥皮（疊前一格）</button><button id="aFlip" class="${S.flip ? 'on' : ''}">整組左右翻（往左走）</button>
    <label>背景 <select id="aBg">${[['none', '透明格子'], ['day', '白天（示意）'], ['night', '夜晚頭燈（示意）'], ['rain', '下雨（示意）']].map(([v, t]) => `<option value="${v}"${v === S.bg ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
  </div>
  <div class="stage"><figure><figcaption>改前（遊戲現在的樣子）</figcaption><canvas class="pv" id="cvA" width="300" height="360"></canvas></figure>
    <figure><figcaption>改後（調整中）</figcaption><canvas class="pv" id="cvB" width="300" height="360"></canvas></figure></div>
  <p class="note">紅色虛線：橫的是腳底線、直的是身體中心線。背景只是示意，不是遊戲畫面。速度只是看的時候用，遊戲裡的快慢跟著走路速度。</p>
  <div class="box"><h3>播放順序（拖曳換順序，點一格來調）</h3><div class="strip" id="aStrip"></div>
    <div class="row">
      <button id="aMx">這格左右鏡射：${effMx(e, s) ? '是' : '否'}</button>
      <label>這格停 <select id="aN"${fixed ? ' disabled' : ''}>${[1, 2, 3, 4, 5, 6, 7, 8].map(n => `<option${(s.n || 1) === n ? ' selected' : ''}>${n}</option>`).join('')}</select> 拍</label>
      <label>換成原本第 <select id="aSrc">${e.frames.map((f, i) => `<option value="${i}"${s.i === i ? ' selected' : ''}>${i + 1}</option>`).join('')}</select> 格</label>
      <button id="aDup"${fixed ? ' disabled' : ''}>複製這格</button><button id="aDel"${fixed || seq.length < 2 ? ' disabled' : ''}>拿掉這格</button>
      <label>加回原本第 <select id="aAddI"${fixed ? ' disabled' : ''}>${e.frames.map((f, i) => `<option value="${i}">${i + 1}</option>`).join('')}</select> 格</label><button id="aAdd"${fixed ? ' disabled' : ''}>加到最後</button>
    </div></div>
  <div class="box"><h3>這一格的位置（第 ${S.sel + 1} 拍）</h3>
    <div class="row"><button id="aL">← 左</button><button id="aR">右 →</button><button id="aU">↑ 上</button><button id="aD">↓ 下</button>
      <span>往右 <b>${s.ox || 0}</b> 點、往下 <b>${s.oy || 0}</b> 點（原圖像素）</span><button id="aPos0">位置歸零</button></div>
    <p class="note">鍵盤方向鍵也可以移（按著 Shift 一次 5 點）。看著洋蔥皮把腳底、身體對齊前一格最準。</p></div>
  <div class="box"><h3>這一格的切格範圍</h3><canvas id="aSheet" class="pv"></canvas>
    <div class="row"><span class="note">拖藍框的四個角改大小、拖中間移動。灰框是其他格。</span><button id="aBox0"${s.box ? '' : ' disabled'}>回到自動切格</button></div></div>
  <div class="row"><button id="aReset"${S.adj.anim[id] ? '' : ' disabled'}>這組全部回到自動</button><button id="aFix">局部修補原圖…</button></div>
  <div class="box"><h3>要重畫</h3><div class="row"><input id="aWhy" style="flex:1 1 300px" placeholder="哪裡不對（例如：第 3 格右腳太短）" value="${esc(S.redraw[id] || '')}">
    <button id="aMark">${S.redraw[id] ? '更新原因' : '標成要重畫'}</button><button id="aUnmark"${S.redraw[id] ? '' : ' disabled'}>取消標記</button><button id="aGem">複製給 Gemini 的話</button></div>
    <p class="note">標記存在遊戲資料夾 docs/artview/redraw.json，總覽頁下次產生時會出現在「要重畫」。</p></div>
  <div id="aFixBox"></div>`;
  // 播放
  const cvA = $('#cvA'), cvB = $('#cvB');
  const loop = t => { if (S.cur !== id || S.mode !== 'anim' || !document.body.contains(cvB)) return;
    const kB = S.play ? Math.floor((t - S.t0) / 1000 * 12 * S.speed) : S.sel2, kA = S.play ? kB : S.sel2;
    const fA = cap ? e.frames.slice(0, cap) : e.frames, fB = cap ? after.slice(0, cap) : after;   // 播放時照遊戲只播前幾格；暫停時看得到每一格
    drawStage(cvA, e, S.play ? fA : e.frames, S.play ? kA % fA.length : Math.min(seq[S.sel] ? seq[S.sel].i : 0, e.frames.length - 1), t, true);
    drawStage(cvB, e, S.play ? fB : after, S.play ? kB % fB.length : beatOf(seq, S.sel), t, true);
    requestAnimationFrame(loop); };
  S.sel2 = 0; S.t0 = performance.now(); requestAnimationFrame(loop);
  $('#aPlay').onclick = () => { S.play = !S.play; renderAnim(); };
  $('#aPrev').onclick = () => { S.play = false; S.sel = (S.sel - 1 + seq.length) % seq.length; renderAnim(); };
  $('#aNext').onclick = () => { S.play = false; S.sel = (S.sel + 1) % seq.length; renderAnim(); };
  $('#aSpd').onchange = ev => { S.speed = +ev.target.value; };
  $('#aOnion').onclick = () => { S.onion = !S.onion; renderAnim(); };
  $('#aFlip').onclick = () => { S.flip = !S.flip; renderAnim(); };
  $('#aBg').onchange = ev => { S.bg = ev.target.value; };
  // 格子列
  const strip = $('#aStrip');
  seq.forEach((q, k) => {
    const d = document.createElement('div'); d.className = 'fr' + (k === S.sel ? ' sel' : '') + (cap && k >= cap ? ' off' : ''); if (cap && k >= cap) d.title = '遊戲裡不會播這一格'; d.draggable = true; d.dataset.k = k;
    const c = document.createElement('canvas'); c.width = 70; c.height = 84; const f = applyAdj('', e.frames, { seq:[Object.assign({}, q, { n:1 })] })[0];   // 只算這一格（id 給空的：不套「格數寫死」的檢查）
    const g = c.getContext('2d'); drawF(g, e, f, 35, 80, 70 / (e.hk || 1), S.flip);
    d.appendChild(c); const lb = document.createElement('div'); lb.textContent = `${k + 1}｜原${q.i + 1}${effMx(e, q) ? '｜鏡' : ''}${q.n > 1 ? '｜×' + q.n : ''}${q.ox || q.oy ? '｜移' : ''}${q.box ? '｜框' : ''}`; d.appendChild(lb);
    d.onclick = () => { S.play = false; S.sel = k; renderAnim(); };
    d.ondragstart = ev => { ev.dataTransfer.setData('text/plain', String(k)); };
    d.ondragover = ev => { ev.preventDefault(); d.classList.add('drop'); };
    d.ondragleave = () => d.classList.remove('drop');
    d.ondrop = ev => { ev.preventDefault(); const from = +ev.dataTransfer.getData('text/plain'), to = k; if (from === to || isNaN(from)) return; editSeq(sq => { const [m] = sq.splice(from, 1); sq.splice(to, 0, m); }); S.sel = to; renderAnim(); };
    strip.appendChild(d);
  });
  // 這一格
  $('#aMx').onclick = () => editSeq(sq => { const q = sq[S.sel], dflt = !!e.frames[q.i].mx, now = effMx(e, q); q.mx = !now; if (q.mx === dflt) delete q.mx; });
  $('#aN').onchange = ev => editSeq(sq => { const n = +ev.target.value; if (n > 1) sq[S.sel].n = n; else delete sq[S.sel].n; });
  $('#aSrc').onchange = ev => editSeq(sq => { sq[S.sel].i = +ev.target.value; delete sq[S.sel].box; });
  $('#aDup').onclick = () => editSeq(sq => { sq.splice(S.sel + 1, 0, clone(sq[S.sel])); });
  $('#aDel').onclick = () => editSeq(sq => { sq.splice(S.sel, 1); S.sel = Math.max(0, S.sel - 1); });
  $('#aAdd').onclick = () => editSeq(sq => { sq.push({ i:+$('#aAddI').value }); S.sel = sq.length - 1; });
  const nudge = (dx, dy) => editSeq(sq => { const q = sq[S.sel]; q.ox = (q.ox || 0) + dx; q.oy = (q.oy || 0) + dy; if (!q.ox) delete q.ox; if (!q.oy) delete q.oy; });
  S.nudge = nudge;
  $('#aL').onclick = () => nudge(-1, 0); $('#aR').onclick = () => nudge(1, 0); $('#aU').onclick = () => nudge(0, -1); $('#aD').onclick = () => nudge(0, 1);
  $('#aPos0').onclick = () => editSeq(sq => { delete sq[S.sel].ox; delete sq[S.sel].oy; });
  $('#aBox0').onclick = () => editSeq(sq => { delete sq[S.sel].box; });
  $('#aReset').onclick = () => { delete S.adj.anim[id]; renderList(); refreshTop(); renderAnim(); };
  $('#aFix').onclick = () => openFix(id).catch(err);
  $('#aMark').onclick = () => markRedraw(id, $('#aWhy').value.trim()).catch(err);
  $('#aUnmark').onclick = () => markRedraw(id, '').catch(err);
  $('#aGem').onclick = () => { const why = $('#aWhy').value.trim() || '（寫哪裡要改）'; navigator.clipboard.writeText(`請照這張圖重畫，其他都不要動，只改：${why}`).then(() => msg('已複製，貼到 Gemini，記得附上原圖'), () => msg('複製不了')); };
  sheetEditor(id, e, seq);
  if (S.fix && S.fix.id === id) renderFix();
}
// 播放順序第 k 個在「展開成每一拍」後是第幾拍
function beatOf(seq, k){ let b = 0; for (let j = 0; j < k; j++) b += Math.max(1, Math.min(8, seq[j].n | 0 || 1)); return b; }
function key(ev){
  if (!$('#ad') || !$('#ad').classList.contains('on') || S.mode !== 'anim' || !S.nudge) return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement && document.activeElement.tagName)) return;
  const st = ev.shiftKey ? 5 : 1, m = { ArrowLeft:[-st, 0], ArrowRight:[st, 0], ArrowUp:[0, -st], ArrowDown:[0, st] }[ev.key];
  if (m) { ev.preventDefault(); S.play = false; S.nudge(m[0], m[1]); }
}
// 切格範圍：整張圖縮小顯示，藍框是這一格（可以拖），灰框是其他格
function sheetEditor(id, e, seq){
  const cv = $('#aSheet'), q = seq[S.sel], base = e.frames[q.i], W = Math.min(820, Math.max(320, $('#adMain').clientWidth - 40)), k = W / e.w;
  cv.width = W; cv.height = Math.round(e.h * k);
  const box = () => q.box ? q.box.slice() : [base.x, base.y, base.w, base.h];
  let cur = box();
  const draw = () => { const g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, cv.height); g.drawImage(e.img, 0, 0, cv.width, cv.height);
    g.strokeStyle = 'rgba(120,120,120,.7)'; g.lineWidth = 1; e.frames.forEach(f => g.strokeRect(f.x * k, f.y * k, f.w * k, f.h * k));
    g.strokeStyle = '#2f6fd0'; g.lineWidth = 2.5; g.strokeRect(cur[0] * k, cur[1] * k, cur[2] * k, cur[3] * k);
    g.fillStyle = '#2f6fd0'; [[0, 0], [1, 0], [0, 1], [1, 1]].forEach(([a, b]) => g.fillRect((cur[0] + cur[2] * a) * k - 5, (cur[1] + cur[3] * b) * k - 5, 10, 10)); };
  draw();
  let drag = null;
  const pt = ev => { const r = cv.getBoundingClientRect(); return [(ev.clientX - r.left) / k, (ev.clientY - r.top) / k]; };
  cv.onpointerdown = ev => { const [x, y] = pt(ev), hs = 9 / k; const c = [[0, 0], [1, 0], [0, 1], [1, 1]].find(([a, b]) => Math.abs(x - (cur[0] + cur[2] * a)) < hs && Math.abs(y - (cur[1] + cur[3] * b)) < hs);
    if (c) drag = { c, x, y, b:cur.slice() }; else if (x > cur[0] && x < cur[0] + cur[2] && y > cur[1] && y < cur[1] + cur[3]) drag = { c:null, x, y, b:cur.slice() }; else return;
    cv.setPointerCapture(ev.pointerId); };
  cv.onpointermove = ev => { if (!drag) return; const [x, y] = pt(ev), dx = x - drag.x, dy = y - drag.y, b = drag.b;
    if (!drag.c) cur = [b[0] + dx, b[1] + dy, b[2], b[3]];
    else { let [x0, y0, x1, y1] = [b[0], b[1], b[0] + b[2], b[1] + b[3]]; if (drag.c[0]) x1 += dx; else x0 += dx; if (drag.c[1]) y1 += dy; else y0 += dy; cur = [Math.min(x0, x1), Math.min(y0, y1), Math.max(4, Math.abs(x1 - x0)), Math.max(4, Math.abs(y1 - y0))]; }
    cur = [Math.max(0, Math.min(e.w - cur[2], cur[0])), Math.max(0, Math.min(e.h - cur[3], cur[1])), Math.min(e.w, cur[2]), Math.min(e.h, cur[3])].map(Math.round); draw(); };
  cv.onpointerup = () => { if (!drag) return; drag = null; editSeq(sq => { sq[S.sel].box = cur.slice(); }); };
}

// ───── 紙娃娃（功能 8）─────
async function renderGear(){
  const main = $('#adMain'), g = S.adj.gearme;
  const styles = s => Object.keys(S.items).filter(id => id.startsWith('gearme_' + s + '_')).sort();
  GEAR.forEach(s => { if (!S.gearPick[s]) S.gearPick[s] = styles(s).includes(`gearme_${s}_old`) ? `gearme_${s}_old` : styles(s)[0]; });
  const order = g.order && g.order.length === 3 ? g.order : GEAR, sel = S.gearSel, o = g[sel] || {};
  main.innerHTML = `<div class="row"><b style="font-size:17px">裝備欄紙娃娃</b><span class="note">底圖上面照順序疊三層（後面的蓋在上面）。移動單位是圖寬（高）的 %</span></div>
    <div class="row">${GEAR.map(s => `<label>${GEAR_NAME[s]} <select data-s="${s}">${styles(s).map(id => `<option${S.gearPick[s] === id ? ' selected' : ''}>${id}</option>`).join('')}</select></label>`).join('')}
    <label>放大看接縫 <select id="gZ">${[1, 2, 3].map(z => `<option${S.zoom === z ? ' selected' : ''}>${z}</option>`).join('')}</select> 倍</label></div>
    <div class="stage"><figure><figcaption>改前（遊戲現在的樣子）</figcaption><canvas class="pv" id="gA"></canvas></figure><figure><figcaption>改後（調整中）</figcaption><canvas class="pv" id="gB"></canvas></figure></div>
    <div class="box"><h3>疊的順序（下面那層先畫）</h3>${order.map((s, k) => `<div class="row"><button data-sel="${s}" class="${sel === s ? 'on' : ''}">${k + 1}. ${GEAR_NAME[s]}</button><button data-up="${k}"${k ? '' : ' disabled'}>往下移一層</button><button data-dn="${k}"${k < 2 ? '' : ' disabled'}>往上移一層</button></div>`).join('')}</div>
    <div class="box"><h3>移動「${GEAR_NAME[sel]}」這一層</h3><div class="row"><button id="gL">← 左</button><button id="gR">右 →</button><button id="gU">↑ 上</button><button id="gD">↓ 下</button>
      <span>往右 <b>${(+o.dx || 0).toFixed(1)}</b>%、往下 <b>${(+o.dy || 0).toFixed(1)}</b>%</span><button id="g0">歸零</button><span class="note">一次 0.1%，按著 Shift 一次 1%</span></div></div>
    <div class="row"><button id="gReset"${Object.keys(cleanAdj().gearme).length ? '' : ' disabled'}>紙娃娃全部回到原本</button></div>`;
  main.querySelectorAll('select[data-s]').forEach(el => el.onchange = () => { S.gearPick[el.dataset.s] = el.value; renderGear(); });
  $('#gZ').onchange = ev => { S.zoom = +ev.target.value; renderGear(); };
  main.querySelectorAll('[data-sel]').forEach(b => b.onclick = () => { S.gearSel = b.dataset.sel; renderGear(); });
  const mv = (k, d) => { const ord = order.slice(), [m] = ord.splice(k, 1); ord.splice(k + d, 0, m); g.order = ord; if (ord.join() === GEAR.join()) delete g.order; renderList(); refreshTop(); renderGear(); };
  main.querySelectorAll('[data-up]').forEach(b => b.onclick = () => mv(+b.dataset.up, -1));
  main.querySelectorAll('[data-dn]').forEach(b => b.onclick = () => mv(+b.dataset.dn, 1));
  let shift = false; main.onpointerdown = ev => { shift = ev.shiftKey; };
  const nd = (x, y) => { const st = shift ? 1 : 0.1, q = g[sel] || (g[sel] = {}); q.dx = +((+q.dx || 0) + x * st).toFixed(2); q.dy = +((+q.dy || 0) + y * st).toFixed(2); if (!q.dx && !q.dy) delete g[sel]; renderList(); refreshTop(); renderGear(); };
  $('#gL').onclick = () => nd(-1, 0); $('#gR').onclick = () => nd(1, 0); $('#gU').onclick = () => nd(0, -1); $('#gD').onclick = () => nd(0, 1);
  $('#g0').onclick = () => { delete g[sel]; renderList(); refreshTop(); renderGear(); };
  $('#gReset').onclick = () => { S.adj.gearme = {}; renderList(); refreshTop(); renderGear(); };
  // 畫：跟遊戲的 .gearLay 一樣，每層同樣大小疊在一起，移動用 translate(dx%, dy%)
  const ids = ['gearme_rest', ...GEAR.map(s => S.gearPick[s])], bm = {};
  for (const id of ids) if (id) { if (!S.lib[id]) { const it = S.items[id]; S.lib[id] = { img:await readBitmap('art/' + it.file) }; } bm[id] = S.lib[id].img; }
  const r = bm.gearme_rest; if (!r) return;
  const H = 420 * S.zoom, W = Math.round(H * r.width / r.height);
  const paint = (cv, ord, offs) => { cv.width = W; cv.height = H; const c = cv.getContext('2d'); c.drawImage(r, 0, 0, W, H);
    ord.forEach(s => { const im = bm[S.gearPick[s]]; if (!im) return; const q = offs[s] || {}; c.drawImage(im, (+q.dx || 0) / 100 * W, (+q.dy || 0) / 100 * H, W, H); }); };
  paint($('#gA'), GEAR, {}); paint($('#gB'), order, g);
}

// ───── 局部修補原圖（功能 9）─────
// 找 art/raw 裡這張圖的原圖（跟 art/process.ps1 一樣：檔名裡有這個英文名字；_src_ 開頭的資料夾不算）
async function findRaw(id){
  const out = [];
  const walk = async (rel) => { for (const d of await S.desk.fs.readdir(P(rel))) { const r = rel + '/' + d.name;
    if (d.isDirectory) { if (!/^_src_/.test(d.name)) await walk(r); }
    else if (/\.(png|jpe?g|jfif|webp)$/i.test(d.name) && (d.name.toLowerCase().match(/[a-z][a-z0-9_]*/g) || []).includes(id)) out.push(r); } };
  await walk('art/raw'); return out;
}
async function openFix(id){
  msg('找原圖中…'); const raws = await findRaw(id); msg('');
  if (!raws.length) { S.fix = { id, none:true }; return renderFix(); }
  const path = raws[raws.length - 1], img = await readBitmap(path);
  const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height; cv.getContext('2d').drawImage(img, 0, 0);
  S.fix = { id, path, cv, undo:[], tool:'erase', r:12, zoom:Math.min(1, 900 / img.width), src:null, made:/stairs10|gearme/.test(id), log:'' };
  renderFix();
}
function renderFix(){
  const F = S.fix, box = $('#aFixBox'); if (!box || !F) return;
  if (F.none) { box.innerHTML = `<div class="box"><h3>局部修補</h3><p>在 art/raw 找不到 ${esc(F.id)} 的原圖（可能是程式拼出來的，或原圖不在這台電腦上）。</p></div>`; return; }
  box.innerHTML = `<div class="box"><h3>局部修補原圖：${esc(F.path)}</h3>
    ${F.made ? '<p class="warn">這張是程式拼出來的（art/stairs10.js 或 art/gearme.js），之後重新拼會蓋掉這裡的修補。</p>' : ''}
    <div class="row"><button data-t="erase" class="${F.tool === 'erase' ? 'on' : ''}">擦掉（塗回洋紅底）</button><button data-t="pick" class="${F.tool === 'pick' ? 'on' : ''}">選一塊來源</button><button data-t="stamp" class="${F.tool === 'stamp' ? 'on' : ''}"${F.src ? '' : ' disabled'}>貼上來源</button>
      <label>筆刷 <input type="range" id="fR" min="2" max="60" value="${F.r}"></label><label>放大 <select id="fZ">${[0.25, 0.5, 1, 2, 4].map(z => `<option value="${z}"${F.zoom === z ? ' selected' : ''}>${z}×</option>`).join('')}</select></label>
      <button id="fUndo"${F.undo.length ? '' : ' disabled'}>復原一步</button><button class="pri" id="fSave"${F.undo.length ? '' : ' disabled'}>存檔並重新處理圖</button><button id="fClose">收起</button></div>
    <p class="note">擦掉＝塗成洋紅色，轉檔時會變透明。「選一塊來源」拖一個框，再用「貼上來源」點要補的地方。存檔時舊的原圖先搬到 art/raw/_src_backup/，然後跑 art/process.ps1（會花幾分鐘）。</p>
    <div class="fixwrap"><canvas id="fCv"></canvas></div>${F.log ? `<div class="log">${esc(F.log)}</div>` : ''}</div>`;
  const cv = $('#fCv'), z = F.zoom; cv.width = Math.round(F.cv.width * z); cv.height = Math.round(F.cv.height * z);
  const draw = (sel) => { const g = cv.getContext('2d'); g.imageSmoothingEnabled = z < 1; g.clearRect(0, 0, cv.width, cv.height); g.drawImage(F.cv, 0, 0, cv.width, cv.height);
    const s = sel || F.src; if (s) { g.strokeStyle = '#2f6fd0'; g.setLineDash([6, 4]); g.lineWidth = 2; g.strokeRect(s[0] * z, s[1] * z, s[2] * z, s[3] * z); } };
  draw();
  box.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { F.tool = b.dataset.t; renderFix(); });
  $('#fR').oninput = ev => { F.r = +ev.target.value; };
  $('#fZ').onchange = ev => { F.zoom = +ev.target.value; renderFix(); };
  $('#fUndo').onclick = () => { const d = F.undo.pop(); if (d) F.cv.getContext('2d').putImageData(d, 0, 0); renderFix(); };
  $('#fClose').onclick = () => { S.fix = null; box.innerHTML = ''; };
  $('#fSave').onclick = () => saveFix().catch(err);
  const pt = ev => { const r = cv.getBoundingClientRect(); return [(ev.clientX - r.left) / z, (ev.clientY - r.top) / z]; };
  const g = F.cv.getContext('2d'); let down = null;
  const snap = () => { F.undo.push(g.getImageData(0, 0, F.cv.width, F.cv.height)); if (F.undo.length > 12) F.undo.shift(); };
  const dab = (x, y) => { g.fillStyle = '#ff00ff'; g.beginPath(); g.arc(x, y, F.r, 0, Math.PI * 2); g.fill(); };
  cv.onpointerdown = ev => { const [x, y] = pt(ev); cv.setPointerCapture(ev.pointerId); down = [x, y];
    if (F.tool === 'erase') { snap(); dab(x, y); draw(); }
    else if (F.tool === 'stamp' && F.src) { snap(); const s = F.src; g.drawImage(F.cv, s[0], s[1], s[2], s[3], Math.round(x - s[2] / 2), Math.round(y - s[3] / 2), s[2], s[3]); draw(); down = null; renderFix(); } };
  cv.onpointermove = ev => { if (!down) return; const [x, y] = pt(ev);
    if (F.tool === 'erase') { dab(x, y); draw(); }
    else if (F.tool === 'pick') draw([Math.min(down[0], x), Math.min(down[1], y), Math.abs(x - down[0]), Math.abs(y - down[1])].map(Math.round)); };
  cv.onpointerup = ev => { if (!down) return; const [x, y] = pt(ev);
    if (F.tool === 'pick') { const s = [Math.min(down[0], x), Math.min(down[1], y), Math.abs(x - down[0]), Math.abs(y - down[1])].map(Math.round); if (s[2] > 2 && s[3] > 2) { F.src = s; F.tool = 'stamp'; } renderFix(); }
    else if (F.tool === 'erase') renderFix();
    down = null; };
}
async function saveFix(){
  const F = S.fix, fs = S.desk.fs, name = F.path.split('/').pop(), dir = F.path.slice(0, -name.length - 1), bk = 'art/raw/_src_backup';
  await fs.mkdir(P(bk), { recursive:true });
  const bkPath = `${bk}/${stamp()}_${name}`, png = name.replace(/\.[a-z]+$/i, '.png');
  if (/\.png$/i.test(name)) await fs.copyFile(P(F.path), P(bkPath)); else await fs.rename(P(F.path), P(bkPath));   // 不是 png 的原圖整個搬走，換成 png（不然同一個名字會有兩張）
  const blob = await new Promise(r => F.cv.toBlob(r, 'image/png'));
  await fs.writeFile(P(dir + '/' + png), new Uint8Array(await blob.arrayBuffer()));
  F.path = dir + '/' + png; F.undo = []; F.log = `舊的原圖搬到 ${bkPath}\n新的存成 ${F.path}\n處理圖中（art/process.ps1，會花幾分鐘）…`; renderFix();
  const r = await S.desk.childProcess.exec('powershell -NoProfile -ExecutionPolicy Bypass -Command "[Console]::OutputEncoding=[Text.Encoding]::UTF8; & .\\art\\process.ps1"', { cwd:S.root, timeout:30 * 60 * 1000 });
  F.log += '\n' + (r.stdout + r.stderr).trim().split(/\r?\n/).filter(l => !/^沒變 /.test(l)).slice(-30).join('\n') + (r.code ? `\n（結束代碼 ${r.code}）` : '\n處理完了。');
  S.man = await readJson('art/manifest.json', S.man); S.items = {}; S.man.forEach(it => { S.items[it.file.replace(/\.[a-z]+$/i, '')] = it; });
  delete S.lib[F.id]; await loadAnim(F.id); renderAnim();
}

// ───── 要重畫（功能 12）─────
async function markRedraw(id, why){
  if (why) S.redraw[id] = why; else delete S.redraw[id];
  await S.desk.fs.mkdir(P('docs/artview'), { recursive:true });
  await S.desk.fs.writeFile(P('docs/artview/redraw.json'), JSON.stringify(S.redraw, null, 1) + '\n', 'utf8');
  msg(why ? `${id} 標成要重畫了` : `${id} 取消要重畫`); renderList(); renderAnim();
}

// ───── 存進遊戲、退回（功能 11）─────
async function save(){
  const fs = S.desk.fs, H = 'tools/.animdesk/history';
  await fs.mkdir(P(H), { recursive:true });
  const old = S.hasFile ? await readText('art/adjust.json') : '{"_none":true}\n';
  await fs.writeFile(P(`${H}/${stamp()}.json`), old, 'utf8');
  const txt = fmtAdj(cleanAdj());
  await fs.writeFile(P('art/adjust.json'), txt, 'utf8');
  S.hasFile = true; S.savedTxt = JSON.stringify(cleanAdj()); refreshTop(); refreshUndo();
  msg('存好了（art/adjust.json）。遊戲要部署之後玩家才看得到：晚上 11 點那一問說「部署」。');
}
async function histList(){ try { return (await S.desk.fs.readdir(P('tools/.animdesk/history'))).filter(d => d.isFile && /\.json$/.test(d.name)).map(d => d.name).sort(); } catch (e) { return []; } }
async function refreshUndo(){ const h = await histList(), b = $('#adUndo'); b.disabled = !h.length; b.textContent = h.length ? `退回上一次存的（${h[h.length - 1].slice(4, 6)}/${h[h.length - 1].slice(6, 8)} ${h[h.length - 1].slice(9, 11)}:${h[h.length - 1].slice(11, 13)} 以前的樣子）` : '退回上一次存的'; }
async function undo(){
  const h = await histList(); if (!h.length) return;
  const b = $('#adUndo');
  if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = '確定退回？再按一次'; setTimeout(() => { delete b.dataset.sure; refreshUndo(); }, 4000); return; }
  delete b.dataset.sure;
  const name = h[h.length - 1], txt = await readText('tools/.animdesk/history/' + name);
  let a = {}; try { a = JSON.parse(txt); } catch (e) {}
  if (a._none) await S.desk.shell.trashItem(P('art/adjust.json')).catch(() => {}); else await S.desk.fs.writeFile(P('art/adjust.json'), txt, 'utf8');
  await S.desk.shell.trashItem(P('tools/.animdesk/history/' + name)).catch(() => {});
  S.hasFile = !a._none; S.adj = { anim:a.anim || {}, gearme:a.gearme || {} }; S.savedTxt = JSON.stringify(cleanAdj());
  renderList(); refreshTop(); refreshUndo(); if (S.cur) pick(S.cur); msg('退回好了');
}

// ───── 桌面程式的圖示和視窗 ─────
function icon(){
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  g.fillStyle = '#3f6b45'; g.beginPath(); g.roundRect(8, 8, 240, 240, 48); g.fill();
  g.fillStyle = '#f3efe4'; for (let i = 0; i < 3; i++) { g.beginPath(); g.roundRect(30 + i * 68, 70, 60, 116, 10); g.fill(); }
  g.fillStyle = '#3f6b45'; [[60, 104, 0], [128, 100, 1], [196, 104, 2]].forEach(([x, y, k]) => { g.beginPath(); g.arc(x, y, 11, 0, 7); g.fill(); g.fillRect(x - 6, y + 12, 12, 34); g.save(); g.translate(x, y + 46); g.rotate((k - 1) * 0.35); g.fillRect(-5, 0, 10, 26); g.restore(); });
  g.fillStyle = '#e8b04b'; g.beginPath(); g.moveTo(30, 214); g.lineTo(226, 214); g.lineTo(226, 222); g.lineTo(30, 222); g.fill();
  return c.toDataURL('image/png');
}
async function boot(){
  try { const r = localStorage.getItem('ad-root'); if (r) S.root = r; } catch (e) {}
  ui();
  const desk = await (window.claude && claude.use ? claude.use('desktop') : null);
  if (desk && desk.fs) {   // 在桌面程式的視窗裡：設圖示、視窗大小，直接打開調整台
    S.desk = desk;
    desk.app.dock.setIcon(icon()).catch(() => {});
    desk.window.setOptions({ width:1360, height:900, minWidth:1000, minHeight:680 }).catch(() => {});
    open();
  }
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
