// 傳說卡「走進畫裡」和每週回顧的「山的飛行」（主人 2026-12-17 定案）
// - SX.fly.legend(寶物, 選項, 看完)：背包裡的傳說卡長按兩下。卡片的畫先活起來 → 金色光點陪著走進沿路的插圖 → 這張卡獨有的時刻 → 卡片那句話浮出來
// - SX.fly.week([{ m:山, photo }], 看完)：星期一第一次登入時，上週登頂的山：路線地圖 → 地圖長成立體的山、貼著步道飛（最陡那段放慢）→ 落在自己那天拍的照片
// 兩個都是蓋在畫面最上面的一層（#flyOv），點一下（每週的是按「跳過」）就結束。開「減少動態」的人不播（由呼叫的地方判斷）
(function(){
'use strict';
const SX = window.SX = window.SX || {};
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t;
const sm = (t, a, b) => { const x = clamp((t - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const rnd = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const DPR = () => Math.min(1.5, window.devicePixelRatio || 1);

// ───────── 共用：蓋一層、讀圖 ─────────
function overlay(cls){
  const app = document.getElementById('app'), el = document.createElement('div');
  el.id = 'flyOv'; el.className = cls; app.appendChild(el);
  requestAnimationFrame(() => el.classList.add('on'));
  return el;
}
// 收掉這一層：淡出（js/motion.js 播完自己收掉）
function gone(el, done){ SX.motion.run(el, [{ opacity:1 }, { opacity:0 }], { duration:450, easing:'ease-out' }).then(() => { el.remove(); done && done(); }); }
function loadImg(id){
  const u = SX.art && SX.art.url(id);
  return new Promise(res => { if (!u) { res(null); return; } const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = u; });
}
function loadUrl(u){ return new Promise(res => { if (!u) { res(null); return; } const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = u; }); }
// 圖鋪滿畫面（像 object-fit:cover），z 放大、px/py 看圖的哪裡（0～1）。回傳圖上座標 → 畫面座標的換算
function cover(ctx, im, W, H, z, px, py){
  const s = Math.max(W / im.width, H / im.height) * z, w = im.width * s, h = im.height * s;
  const x = -(w - W) * clamp(px, 0, 1), y = -(h - H) * clamp(py, 0, 1);
  ctx.drawImage(im, x, y, w, h);
  return (fx, fy) => [x + fx * w, y + fy * h, s];
}
// 雲霧：一次做好一張軟軟的雲，轉場時從中間往外放大（往前飛穿過雲）
let CLOUD = null;
function cloud(){
  if (CLOUD) return CLOUD;
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'), r = rnd(11);
  for (let i = 0; i < 70; i++) { const x = r() * 256, y = r() * 256, rad = 20 + r() * 60, gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, 'rgba(255,250,238,.55)'); gr.addColorStop(1, 'rgba(255,250,238,0)'); g.fillStyle = gr; g.fillRect(0, 0, 256, 256); }
  return (CLOUD = c);
}
function mist(ctx, W, H, k, t, gold){
  if (k <= 0) return;
  const c = cloud(), z = 1 + (t * 0.9 % 1) * 1.5;
  ctx.save(); ctx.globalAlpha = Math.min(1, k * 1.3);
  for (let i = 0; i < 2; i++) { const zz = z * (i ? 1.7 : 1), w = W * 1.6 * zz, h = H * 1.2 * zz; ctx.drawImage(c, (W - w) / 2, (H - h) / 2, w, h); }
  ctx.globalAlpha = k * 0.85; ctx.fillStyle = gold ? '#fff3d6' : '#f7f7fa'; ctx.fillRect(0, 0, W, H);
  ctx.restore();
}
// 金色光點（只有傳說卡有）
function goldDust(ctx, W, H, t, P, a){
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (const p of P) {
    const y = ((p.y - t * 0.04 * p.v) % 1 + 1) % 1 * H, x = p.x * W + Math.sin(t * p.v * 2 + p.ph) * 10, tw = (0.5 + 0.5 * Math.sin(t * 3 * p.v + p.ph)) * a, r = (1.4 + 1.6 * p.v) * DPR();
    ctx.fillStyle = `rgba(255,205,100,${0.18 * tw})`; ctx.beginPath(); ctx.arc(x, y, r * 2.6, 0, 7); ctx.fill();
    ctx.fillStyle = `rgba(255,236,170,${0.9 * tw})`; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  }
  ctx.restore();
}
function tint(ctx, W, H, col, a, mode){ if (a <= 0) return; ctx.save(); ctx.globalCompositeOperation = mode || 'multiply'; ctx.globalAlpha = a; ctx.fillStyle = col; ctx.fillRect(0, 0, W, H); ctx.restore(); }
function stars(ctx, W, H, t, S, a, top){
  if (a <= 0) return; ctx.save();
  for (const s of S) { const tw = a * (0.45 + 0.55 * Math.sin(t * 2 + s.ph)) * (0.4 + 0.6 * s.b); ctx.fillStyle = `rgba(255,255,236,${tw})`; ctx.beginPath(); ctx.arc(s.x * W, s.y * H * top, (0.6 + s.b) * DPR(), 0, 7); ctx.fill(); }
  ctx.restore();
}
function moon(ctx, x, y, r, a){
  if (a <= 0) return; ctx.save(); const g = ctx.createRadialGradient(x, y, 0, x, y, r * 3);
  g.addColorStop(0, `rgba(255,246,210,${0.5 * a})`); g.addColorStop(1, 'rgba(255,246,210,0)'); ctx.fillStyle = g; ctx.fillRect(x - r * 3, y - r * 3, r * 6, r * 6);
  ctx.fillStyle = `rgba(255,249,224,${a})`; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.restore();
}
// 圖的灰階／舊照片版本（百年三角點、岩壁速寫用），先縮小再做，只做一次
function filtered(im, kind){
  const w = Math.min(720, im.width), h = Math.round(im.height * w / im.width), c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.drawImage(im, 0, 0, w, h);
  try {
    const d = g.getImageData(0, 0, w, h), p = d.data, L = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) L[i] = 0.3 * p[i * 4] + 0.59 * p[i * 4 + 1] + 0.11 * p[i * 4 + 2];
    for (let i = 0; i < w * h; i++) {
      let v = L[i];
      if (kind === 'sepia') { p[i * 4] = Math.min(255, v * 1.07 + 18); p[i * 4 + 1] = v * 0.95 + 8; p[i * 4 + 2] = v * 0.78; continue; }
      const x = i % w, e = x > 0 && i >= w ? Math.abs(L[i] - L[i - 1]) + Math.abs(L[i] - L[i - w]) : 0;   // 鉛筆線：亮度變化大的地方畫深
      v = 245 - Math.min(200, e * 3.2) - (255 - v) * 0.12; p[i * 4] = v; p[i * 4 + 1] = v * 0.98; p[i * 4 + 2] = v * 0.94;
    }
    g.putImageData(d, 0, 0);
  } catch(e){ return null; }
  return c;
}

// ───────── 傳說卡：走進畫裡 ─────────
// path：沿路的插圖（沒有的圖自動跳過）；base：時刻的那張圖；fx：時刻；at：圖上的位置（湖、焦點，0～1）
const LEG = {
  t_angel_tear_card:   { path:['enc_e50', 'enc_e58', 'summit_xiangyang'], base:'summit_jiaming', fx:'night', at:[0.63, 0.5], px:0.62 },
  t_starlight_stamp:   { path:['summit_hh_north', 'summit_hh_east'], base:'summit_hehuan', fx:'milky' },
  t_old_triangle:      { path:['summit_qixing', 'summit_taiping'], base:'summit_xueshan', fx:'restore' },
  t_summit_dawn:       { path:['summit_alishan'], base:'summit_xueshan_east', fx:'dawn' },
  t_forest_bell:       { path:['summit_matcha'], base:'summit_taiping', fx:'wind' },
  t_salamander_card:   { path:['summit_xueshan_east'], base:'t_salamander_card', fx:'peek', at:[0.5, 0.55] },
  t_moon_lake_photo:   { path:['summit_sancha'], base:'summit_jiaming', fx:'moon', at:[0.63, 0.5], px:0.62 },
  t_ridge_sketch:      { path:[], base:'summit_xueshan_east', fx:'sketch' },
  t_snow_crystal_stamp:{ path:['enc_es_rime'], base:'enc_es_snow', fx:'snow' },
  t_firefly_jar:       { path:[], base:'enc_es_firefly', fx:'firefly' },
};
const T_ALIVE = 2.4, T_PUSH = 0.8, T_PATH = 2.4, T_MOM = 6.5, T_END = 9.2;
async function legend(tr, opt, done){
  opt = opt || {};
  const C = LEG[tr.id] || { path:[], base:tr.id, fx:'night' };
  const el = overlay('flyLeg'); el.innerHTML = '<canvas></canvas><div class="flyQ"></div><p class="flyHint">點一下回到卡片</p>';
  const cv = el.querySelector('canvas'), ctx = cv.getContext('2d'), q = el.querySelector('.flyQ');
  const [card, base, ...path] = await Promise.all([loadImg(tr.id), loadImg(C.base), ...C.path.map(loadImg)]);
  const scenes = path.filter(Boolean), B = base || card;
  if (!card || !B) { el.remove(); done && done(); return; }
  const alt = C.fx === 'restore' ? filtered(B, 'sepia') : C.fx === 'sketch' ? filtered(B, 'sketch') : null;
  q.innerHTML = tr.desc.replace(/([，。！？])/g, '$1|').split('|').filter(Boolean).map((s, i) => `<span style="transition-delay:${i * 0.7}s">${s}</span>`).join('');
  const r = rnd(7), P = Array.from({ length:40 }, () => ({ x:r(), y:r(), v:0.4 + r() * 0.8, ph:r() * 7 })), S = Array.from({ length:150 }, () => ({ x:r(), y:r(), ph:r() * 7, b:r() }));
  const glint = Array.from({ length:70 }, () => ({ x:r(), y:r(), ph:r() * 7, v:2 + r() * 3 }));   // 畫面上一閃一閃的小光（卡片活起來）
  const FX = Array.from({ length:60 }, () => ({ x:r(), y:r(), v:0.5 + r(), ph:r() * 7, t0:r() }));
  const tMom = T_ALIVE + T_PUSH + scenes.length * T_PATH, tEnd = tMom + T_END;
  let W = 0, H = 0, t0 = performance.now(), raf = 0, over = false, rang = false;
  const size = () => { const b = el.getBoundingClientRect(), d = DPR(); W = cv.width = Math.round(b.width * d); H = cv.height = Math.round(b.height * d); };
  size();
  const finish = () => { if (over) return; over = true; cancelAnimationFrame(raf); gone(el, done); };
  el.onclick = finish;
  const frame = () => {
    const t = (performance.now() - t0) / 1000;
    ctx.clearRect(0, 0, W, H);
    if (t < T_ALIVE + T_PUSH) {   // 卡片的畫活起來，然後往裡面飛
      const push = sm(t, T_ALIVE, T_ALIVE + T_PUSH);
      cover(ctx, card, W, H, 1 + 0.03 * t + push * 1.2, 0.5, 0.5);
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      for (const g of glint) { const a = Math.pow(Math.max(0, Math.sin(t * g.v + g.ph)), 8); if (a < 0.05) continue; const x = g.x * W, y = (0.2 + g.y * 0.7) * H, s = (2 + 3 * a) * DPR();
        ctx.strokeStyle = `rgba(255,255,255,${a})`; ctx.lineWidth = DPR(); ctx.beginPath(); ctx.moveTo(x - s * 2, y); ctx.lineTo(x + s * 2, y); ctx.moveTo(x, y - s * 2); ctx.lineTo(x, y + s * 2); ctx.stroke(); }
      const sx = ((t * 0.45) % 1.6 - 0.3) * (W + H), lg = ctx.createLinearGradient(sx - H * 0.3, 0, sx + H * 0.3, H * 0.5);   // 光帶慢慢掃過
      lg.addColorStop(0, 'rgba(255,240,200,0)'); lg.addColorStop(0.5, 'rgba(255,240,200,.18)'); lg.addColorStop(1, 'rgba(255,240,200,0)'); ctx.fillStyle = lg; ctx.fillRect(0, 0, W, H);
      ctx.restore();
      mist(ctx, W, H, sm(t, T_ALIVE + 0.2, T_ALIVE + T_PUSH), t, true);
    } else if (t < tMom) {   // 沿路的插圖：往前飛、慢慢轉頭
      const i = Math.min(scenes.length - 1, Math.floor((t - T_ALIVE - T_PUSH) / T_PATH)), k = (t - T_ALIVE - T_PUSH - i * T_PATH) / T_PATH;
      cover(ctx, scenes[i], W, H, lerp(1.05, 1.4, k), lerp(0.25, 0.7, k), lerp(0.6, 0.45, k));
      mist(ctx, W, H, Math.max(1 - k / 0.18, (k - 0.85) / 0.15), t, true);
    } else {   // 這張卡的時刻
      const k = t - tMom;
      moment(ctx, W, H, C, B, alt, card, k, t, S, FX, opt, () => { if (!rang) { rang = true; opt.chime && opt.chime(); } });
      mist(ctx, W, H, 1 - k / 0.5, t, true);
      if (k > 4.2) el.classList.add('quote');
    }
    goldDust(ctx, W, H, t, P, t < 0.6 ? t / 0.6 : 1);
    if (t > tEnd) { finish(); return; }
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
}
function moment(ctx, W, H, C, B, alt, card, k, t, S, FX, opt, ring){
  const d = DPR();
  if (C.fx === 'peek') { cover(ctx, B, W, H, lerp(1, 1.5, sm(k, 0, 5)), C.at[0], C.at[1]); }
  const map = C.fx === 'peek' ? null : cover(ctx, B, W, H, 1 + 0.04 * k, C.px != null ? C.px : 0.5, 0.5);
  if (C.fx === 'night' || C.fx === 'moon') {
    const dusk = C.fx === 'night' ? sm(k, 0.4, 2.4) : 0, nite = C.fx === 'night' ? sm(k, 2.4, 4.4) : sm(k, 0, 1.4);
    tint(ctx, W, H, '#ffae7a', 0.45 * dusk * (1 - nite)); tint(ctx, W, H, '#2a3a7a', 0.78 * nite);
    stars(ctx, W, H, t, S, nite, 0.3);
    const my = C.fx === 'moon' ? lerp(0.2, 0.09, sm(k, 1.4, 3.4)) : 0.09, ma = C.fx === 'moon' ? sm(k, 1.4, 3.0) : nite;
    moon(ctx, W * 0.78, H * my, 13 * d, ma);
    const [lx, ly] = map(C.at[0], C.at[1] + 0.04), sh = C.fx === 'moon' ? sm(k, 3.0, 4.2) : nite;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const rx = W * 0.78;   // 倒影在月亮正下方的湖面
    for (let i = 0; i < 14; i++) { const w = (22 - i * 1.2) * d * (C.fx === 'moon' ? 1.5 : 1) * (0.8 + 0.3 * Math.sin(t * 1.5 + i)), y = ly + i * 4.5 * d, g = ctx.createLinearGradient(rx - w, 0, rx + w, 0);
      g.addColorStop(0, 'rgba(255,246,210,0)'); g.addColorStop(0.5, `rgba(255,246,210,${0.32 * sh * (1 - i / 14)})`); g.addColorStop(1, 'rgba(255,246,210,0)'); ctx.fillStyle = g; ctx.fillRect(rx - w, y, w * 2, 1.6 * d); }
    if (C.fx === 'moon') for (let i = 0; i < 40; i++) { const g = FX[i], a = sh * Math.pow(Math.max(0, Math.sin(t * 3 * g.v + g.ph)), 6); if (a < 0.05) continue;
      ctx.fillStyle = `rgba(230,240,255,${a})`; ctx.beginPath(); ctx.arc(lx + (g.x - 0.5) * W * 0.5, ly + (g.y - 0.3) * H * 0.08, 1.6 * d, 0, 7); ctx.fill(); }
    ctx.restore();
  } else if (C.fx === 'milky') {
    const n = sm(k, 0.2, 1.8); tint(ctx, W, H, '#1e2a66', 0.82 * n); stars(ctx, W, H, t, S, n, 0.45);
    // 銀河：一條斜斜的光帶，從稜線後面慢慢轉上來
    const mw = n * sm(k, 0.8, 3.2), ang = lerp(-1.25, -0.95, sm(k, 0.4, 5));
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, H * 0.36); ctx.clip();   // 只在天空（稜線以上）
    ctx.globalCompositeOperation = 'lighter'; ctx.translate(W * 0.5, H * 0.32); ctx.rotate(ang); ctx.scale(1, 0.16);
    const bg = ctx.createRadialGradient(0, 0, 0, 0, 0, H * 0.9); bg.addColorStop(0, `rgba(215,205,255,${0.38 * mw})`); bg.addColorStop(0.5, `rgba(180,170,240,${0.16 * mw})`); bg.addColorStop(1, 'rgba(180,170,240,0)');
    ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(0, 0, H * 0.9, 0, 7); ctx.fill(); ctx.setTransform(1, 0, 0, 1, 0, 0);   // clip 不受 setTransform 影響
    ctx.translate(W * 0.5, H * 0.32); ctx.rotate(ang);
    for (let i = 0; i < 700; i++) { const a = Math.sin(i * 12.9898) * 43758.5453, u = a - Math.floor(a), b = Math.sin(i * 78.233) * 12345.678, v = b - Math.floor(b), w = Math.sin(i * 3.17) * 999.1, z = w - Math.floor(w);
      const x = (u - 0.5) * H * 1.8, y = (v + z - 1) * H * 0.11; ctx.fillStyle = `rgba(240,236,255,${mw * (0.3 + 0.6 * Math.abs(Math.sin(i * 7.7 + t * 1.5)))})`; ctx.fillRect(x, y, 1.3 * d, 1.3 * d); }
    ctx.restore();
  } else if (C.fx === 'restore' && alt) {
    ctx.save(); ctx.globalAlpha = 1 - sm(k, 1.0, 4.5); cover(ctx, alt, W, H, 1 + 0.04 * k, 0.5, 0.5); ctx.restore();
  } else if (C.fx === 'dawn') {
    tint(ctx, W, H, '#1e2856', 0.82 * (1 - sm(k, 0.6, 4.0)));
    const x = lerp(-0.4, 1.4, sm(k, 1.2, 5.2)) * W, g = ctx.createLinearGradient(x - W * 0.35, 0, x + W * 0.35, 0);
    g.addColorStop(0, 'rgba(255,200,120,0)'); g.addColorStop(0.5, `rgba(255,205,130,${0.4 * sm(k, 1.2, 2)})`); g.addColorStop(1, 'rgba(255,200,120,0)');
    ctx.save(); ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = g; ctx.fillRect(0, 0, W, H * 0.75); ctx.restore();
    tint(ctx, W, H, '#ffcf8a', 0.18 * sm(k, 3, 5.5), 'screen');
  } else if (C.fx === 'wind') {
    if (k > 1) ring();
    ctx.save();
    for (const p of FX.slice(0, 30)) { const y = ((p.y + k * 0.09 * p.v) % 1) * H, x = (p.x + Math.sin(k * p.v * 1.6 + p.ph) * 0.05) * W;
      ctx.translate(x, y); ctx.rotate(k * p.v * 2 + p.ph); ctx.fillStyle = `rgba(${120 + p.ph * 10 | 0},${170 + p.v * 30 | 0},90,.85)`; ctx.beginPath(); ctx.ellipse(0, 0, 5 * d, 2.4 * d, 0, 0, 7); ctx.fill(); ctx.setTransform(1, 0, 0, 1, 0, 0); }
    ctx.globalCompositeOperation = 'screen';
    for (const p of FX.slice(30, 44)) { const x = (p.x + k * 0.01 * p.v) * W, y = (0.55 + p.y * 0.4) * H, a = 0.25 + 0.2 * Math.sin(k * 1.3 + p.ph), g = ctx.createRadialGradient(x, y, 0, x, y, 26 * d);
      g.addColorStop(0, `rgba(255,240,190,${a})`); g.addColorStop(1, 'rgba(255,240,190,0)'); ctx.fillStyle = g; ctx.fillRect(x - 26 * d, y - 26 * d, 52 * d, 52 * d); }
    ctx.restore();
  } else if (C.fx === 'peek') {
    for (const [a, b] of [[3.0, 3.6], [4.0, 4.5]]) { const e = Math.sin(clamp((k - a) / (b - a), 0, 1) * Math.PI); if (e <= 0) continue;   // 眨一下眼睛（眼皮從上下合起來）
      ctx.fillStyle = 'rgba(20,16,12,.92)'; ctx.fillRect(0, 0, W, H * 0.5 * e); ctx.fillRect(0, H - H * 0.5 * e, W, H * 0.5 * e); }
    tint(ctx, W, H, '#1a2430', 0.25, 'multiply');
  } else if (C.fx === 'sketch' && alt) {
    const rv = sm(k, 0.8, 4.8);   // 鉛筆畫一條一條畫出來，畫完變成真的山
    ctx.save(); ctx.beginPath(); ctx.rect(W * rv, 0, W, H); ctx.clip(); cover(ctx, alt, W, H, 1 + 0.04 * k, 0.5, 0.5); ctx.restore();
    if (rv > 0 && rv < 1) { ctx.fillStyle = 'rgba(60,50,40,.5)'; ctx.fillRect(W * rv - d, 0, 2 * d, H); }
  } else if (C.fx === 'snow') {
    ctx.save(); ctx.fillStyle = 'rgba(255,255,255,.9)';
    for (const p of FX) { const y = ((p.y + k * 0.08 * p.v) % 1) * H, x = (p.x + Math.sin(k + p.ph) * 0.02) * W; ctx.beginPath(); ctx.arc(x, y, (1.2 + p.v * 1.3) * d, 0, 7); ctx.fill(); }
    const g = sm(k, 1.6, 4.0), R = lerp(4, Math.min(W, H) * 0.22, g), cx = W / 2, cy = H * 0.42;   // 一片雪花停在半空、長成六角形的章
    ctx.strokeStyle = `rgba(255,255,255,${0.95 * (1 - sm(k, 4.4, 5.2))})`; ctx.lineWidth = 2.2 * d; ctx.beginPath();
    for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + k * 0.2, ex = cx + Math.cos(a) * R, ey = cy + Math.sin(a) * R; ctx.moveTo(cx, cy); ctx.lineTo(ex, ey);
      for (const f of [0.45, 0.7]) { const bx = cx + Math.cos(a) * R * f, by = cy + Math.sin(a) * R * f; for (const s of [-1, 1]) { ctx.moveTo(bx, by); ctx.lineTo(bx + Math.cos(a + s * 0.8) * R * 0.22, by + Math.sin(a + s * 0.8) * R * 0.22); } } }
    ctx.stroke(); ctx.restore();
    cardIn(ctx, card, W, H, sm(k, 4.2, 5.4), cy);
  } else if (C.fx === 'firefly') {
    tint(ctx, W, H, '#141e3c', 0.72 * sm(k, 0, 1.5));
    const conv = sm(k, 3.8, 5.0);
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    FX.forEach((p, i) => { const on = sm(k, 0.8 + p.t0 * 2.5, 1.2 + p.t0 * 2.5); if (on <= 0) return;
      const x0 = (p.x + Math.sin(k * 0.7 * p.v + p.ph) * 0.06) * W, y0 = (0.35 + p.y * 0.6 + Math.cos(k * 0.5 * p.v + p.ph) * 0.04) * H, x = lerp(x0, W / 2, conv), y = lerp(y0, H * 0.42, conv);
      const a = on * (0.55 + 0.45 * Math.sin(k * 4 * p.v + p.ph)) * (1 - conv * 0.6), gr = ctx.createRadialGradient(x, y, 0, x, y, 9 * d);
      gr.addColorStop(0, `rgba(235,255,140,${a})`); gr.addColorStop(1, 'rgba(235,255,140,0)'); ctx.fillStyle = gr; ctx.fillRect(x - 9 * d, y - 9 * d, 18 * d, 18 * d); });
    ctx.restore();
    cardIn(ctx, card, W, H, sm(k, 4.6, 5.6), H * 0.42);
  }
}
function cardIn(ctx, card, W, H, a, cy){
  if (a <= 0) return; const w = W * 0.56, h = w * card.height / card.width;
  ctx.save(); ctx.globalAlpha = a; ctx.shadowColor = 'rgba(255,220,140,.8)'; ctx.shadowBlur = 24 * DPR(); ctx.drawImage(card, (W - w) / 2, cy - h / 2, w, h); ctx.restore();
}

// ───────── 每週回顧：山的飛行（路線地圖 → 立體的山）─────────
const HARD = /陡|崩|峭|碎石|鐵鍊|拉繩|斷崖|好漢坡|之字|攀|岩壁|大峭壁/;
// 地形：照路線的形狀和起點、終點的海拔做（沒有每一段的海拔，最陡那段用沿路地名找，找不到就用彎最多的那段）
function terrain(m){
  const R = m.route, n = R.length, cum = [0];
  for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(R[i][0] - R[i - 1][0], R[i][1] - R[i - 1][1]));
  const L = cum[n - 1] || 1, N = 140, pts = [];
  for (let j = 0, i = 1; j < N; j++) { const s = j / (N - 1), tgt = s * L; while (i < n - 1 && cum[i] < tgt) i++; const k = (tgt - cum[i - 1]) / Math.max(1e-9, cum[i] - cum[i - 1]);
    pts.push({ x:lerp(R[i - 1][0], R[i][0], clamp(k, 0, 1)), y:lerp(R[i - 1][1], R[i][1], clamp(k, 0, 1)), s }); }
  let hard = null;
  const wp = (m.waypoints || []).find(w => w.m > 0 && HARD.test(w.name));
  if (wp) { const s = wp.m / m.dist; hard = [clamp(s - 0.12, 0.02, 0.9), clamp(s + 0.04, 0.1, 0.98)]; hard.name = wp.name; }
  else { let best = -1; for (let j = 5; j < N - 25; j++) { let a = 0; for (let q = j; q < j + 20; q++) { const p0 = pts[q - 1], p1 = pts[q], p2 = pts[q + 1]; a += Math.abs(Math.atan2(Math.sin(Math.atan2(p2.y - p1.y, p2.x - p1.x) - Math.atan2(p1.y - p0.y, p1.x - p0.x)), Math.cos(Math.atan2(p2.y - p1.y, p2.x - p1.x) - Math.atan2(p1.y - p0.y, p1.x - p0.x)))); }
    if (a > best) { best = a; hard = [pts[j].s, pts[j + 20].s]; } } }
  const a0 = m.startAlt, a1 = m.alt, wgt = s => 1 + (hard && s >= hard[0] && s <= hard[1] ? 2.2 : 0);
  const Wc = [0]; for (let j = 1; j < N; j++) Wc.push(Wc[j - 1] + wgt(pts[j].s));
  const prof = s => { const f = s * (N - 1), j = Math.min(N - 2, Math.floor(f)); return a0 + (a1 - a0) * lerp(Wc[j], Wc[j + 1], f - j) / Wc[N - 1]; };
  const mpu = m.dist / L;   // 一單位是幾公尺
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const p of pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
  const span = Math.max(x1 - x0, y1 - y0) * 1.5 + 0.05, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, G = 110, VS = 1.1;
  const lake = m.theme && m.theme.lake, end = pts[N - 1], r = rnd(m.id.length * 997 + 13);
  const nz = Array.from({ length:5 }, () => [r() * 6.28, 3 + r() * 9, r() * 6.28, 3 + r() * 9]);
  const noise = (x, y) => nz.reduce((a, q, i) => a + Math.sin(x * q[1] + q[0]) * Math.cos(y * q[3] + q[2]) / (i + 1), 0);
  const V = G + 1, pos = new Float32Array(V * V * 2), hgt = new Float32Array(V * V), nat = new Float32Array(V * V * 3), mapc = new Float32Array(V * V * 3), dd = new Float32Array(V * V), ss = new Float32Array(V * V), HM = new Float32Array(V * V);
  const range = Math.max(300, a1 - a0);
  for (let iy = 0; iy < V; iy++) for (let ix = 0; ix < V; ix++) {
    const k = iy * V + ix, x = cx - span / 2 + span * ix / G, y = cy - span / 2 + span * iy / G;
    let bd = 1e9, bs = 0; for (let j = 0; j < N; j += 1) { const p = pts[j], q = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y); if (q < bd) { bd = q; bs = p.s; } }
    const d = Math.sqrt(bd), dm = d * mpu;
    let h = prof(bs) - dm * (0.32 + 0.12 * noise(x * 3, y * 3)) + noise(x * 9, y * 9) * range * 0.025 + 8;
    const lr = lake ? Math.hypot(x - end.x, y - end.y) / (span * 0.035) : 9;
    if (lr < 1) h = a1 - 20; else if (lr < 1.6) h = Math.max(h, a1 - 10 + (lr - 1) * 30);
    pos[k * 2] = x - cx; pos[k * 2 + 1] = y - cy; HM[k] = h; dd[k] = d / span; ss[k] = bs;
  }
  // 明暗、顏色（自然色：低處闊葉林、中間針葉林、高處箭竹草原、陡的地方岩石；地圖色：紙、森林淡綠）
  for (let iy = 0; iy < V; iy++) for (let ix = 0; ix < V; ix++) {
    const k = iy * V + ix, h = HM[k], gx = (HM[iy * V + Math.min(G, ix + 1)] - HM[iy * V + Math.max(0, ix - 1)]) / (2 * span / G * mpu), gy = (HM[Math.min(G, iy + 1) * V + ix] - HM[Math.max(0, iy - 1) * V + ix]) / (2 * span / G * mpu);
    const sl = Math.hypot(gx, gy), sh = clamp(1 + (gx * 0.5 + gy * 0.8) * 0.9, 0.55, 1.2), lr = lake ? Math.hypot(pos[k * 2] + cx - end.x, pos[k * 2 + 1] + cy - end.y) / (span * 0.035) : 9;
    let c = h < 1500 ? [0.36, 0.55, 0.30] : h < 2900 ? [0.24, 0.42, 0.27] : [0.55, 0.64, 0.34];
    if (h >= 2700 && h < 2900) { const f = (h - 2700) / 200; c = c.map((v, i) => lerp(v, [0.55, 0.64, 0.34][i], f)); }
    const rk = clamp((sl - 0.9) / 0.6, 0, 0.8); c = c.map((v, i) => lerp(v, [0.56, 0.53, 0.47][i], rk));
    const vv = 1 + 0.08 * Math.sin(ix * 12.9 + iy * 78.2) * Math.cos(ix * 3.1 - iy * 5.7);
    if (lr < 1) c = [0.2, 0.5, 0.84];
    for (let i = 0; i < 3; i++) nat[k * 3 + i] = c[i] * sh * (lr < 1 ? 1 : vv);
    const pc = lr < 1 ? [0.47, 0.71, 0.9] : h < 2900 ? [0.8, 0.86, 0.68] : [0.95, 0.91, 0.8], ms = clamp(1 + (gx * 0.5 + gy * 0.8) * 0.2, 0.92, 1.04);
    for (let i = 0; i < 3; i++) mapc[k * 3 + i] = pc[i] * ms;
    hgt[k] = (h - a0) / mpu * VS / span;
  }
  for (let k = 0; k < V * V; k++) { pos[k * 2] /= span; pos[k * 2 + 1] /= span; }
  const idx = new Uint16Array(G * G * 6); let o = 0;
  for (let iy = 0; iy < G; iy++) for (let ix = 0; ix < G; ix++) { const a = iy * V + ix, b = a + 1, c = a + V, e = c + 1; idx.set([a, c, b, b, c, e], o); o += 6; }
  const P = s => { const f = clamp(s, 0, 1) * (N - 1), j = Math.min(N - 2, Math.floor(f)), p = pts[j], q = pts[j + 1], x = (lerp(p.x, q.x, f - j) - cx) / span, y = (lerp(p.y, q.y, f - j) - cy) / span;
    return [x, (prof(s) + 6 - a0) / mpu * VS / span, y]; };
  return { pos, hgt, nat, mapc, dd, ss, HM, idx, P, hard, mpu, span, prof };
}
const VSH = `attribute vec2 aP; attribute float aH, aD, aS, aA; attribute vec3 aN, aM; uniform mat4 uMVP; uniform vec3 uEye; uniform float uFlat;
varying vec3 vN, vM; varying float vD, vS, vA, vF;
void main(){ vec3 p = vec3(aP.x, aH * uFlat, aP.y); gl_Position = uMVP * vec4(p, 1.0); vN = aN; vM = aM; vD = aD; vS = aS; vA = aA; vF = clamp((distance(p, uEye) - 0.5) / 1.4, 0.0, 0.85); }`;
const FSH = `precision mediump float; varying vec3 vN, vM; varying float vD, vS, vA, vF; uniform float uMap; uniform vec3 uFog;
void main(){
  float onT = 1.0 - smoothstep(0.0025, 0.0055, vD);
  vec3 nat = mix(vN, vec3(0.88, 0.75, 0.52), onT);
  float f = fract(vA / 100.0), line = 1.0 - smoothstep(0.0, 0.06, min(f, 1.0 - f));
  vec3 mp = mix(vM, vec3(0.55, 0.40, 0.28), line * 0.22);
  float dash = step(0.45, fract(vS * 45.0));
  mp = mix(mp, vec3(0.78, 0.30, 0.20), onT * dash);
  vec3 c = mix(nat, mp, uMap);
  gl_FragColor = vec4(mix(c, uFog, vF * (1.0 - uMap)), 1.0);
}`;
function M4(){ return new Float32Array(16); }
function persp(fov, asp, n, f){ const t = 1 / Math.tan(fov / 2), m = M4(); m[0] = t / asp; m[5] = t; m[10] = (f + n) / (n - f); m[11] = -1; m[14] = 2 * f * n / (n - f); return m; }
function look(e, c, u){
  let z = [e[0] - c[0], e[1] - c[1], e[2] - c[2]], l = Math.hypot(...z); z = z.map(v => v / l);
  let x = [u[1] * z[2] - u[2] * z[1], u[2] * z[0] - u[0] * z[2], u[0] * z[1] - u[1] * z[0]]; l = Math.hypot(...x) || 1; x = x.map(v => v / l);
  const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]], m = M4();
  m[0] = x[0]; m[4] = x[1]; m[8] = x[2]; m[1] = y[0]; m[5] = y[1]; m[9] = y[2]; m[2] = z[0]; m[6] = z[1]; m[10] = z[2];
  m[12] = -(x[0] * e[0] + x[1] * e[1] + x[2] * e[2]); m[13] = -(y[0] * e[0] + y[1] * e[1] + y[2] * e[2]); m[14] = -(z[0] * e[0] + z[1] * e[1] + z[2] * e[2]); m[15] = 1; return m;
}
function mul(a, b){ const o = M4(); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; o[i * 4 + j] = s; } return o; }
function proj(M, p, W, H){ const x = M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], y = M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], w = M[3] * p[0] + M[7] * p[1] + M[11] * p[2] + M[15]; if (w <= 0.001) return null; return [(x / w * 0.5 + 0.5) * W, (0.5 - y / w * 0.5) * H]; }
function glSetup(cv){
  const gl = cv.getContext('webgl', { antialias:true, alpha:true, premultipliedAlpha:false }); if (!gl) return null;
  const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return gl.getShaderParameter(o, gl.COMPILE_STATUS) ? o : null; };
  const v = sh(gl.VERTEX_SHADER, VSH), f = sh(gl.FRAGMENT_SHADER, FSH); if (!v || !f) return null;
  const pr = gl.createProgram(); gl.attachShader(pr, v); gl.attachShader(pr, f); gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null;
  gl.useProgram(pr); gl.enable(gl.DEPTH_TEST);
  return { gl, pr, u:n => gl.getUniformLocation(pr, n) };
}
function upload(G, T){
  const gl = G.gl, buf = (data, name, size) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); const l = gl.getAttribLocation(G.pr, name); if (l < 0) return; gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, gl.FLOAT, false, 0, 0); };
  buf(T.pos, 'aP', 2); buf(T.hgt, 'aH', 1); buf(T.nat, 'aN', 3); buf(T.mapc, 'aM', 3); buf(T.dd, 'aD', 1); buf(T.ss, 'aS', 1); buf(T.HM, 'aA', 1);
  const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, T.idx, gl.STATIC_DRAW);
}
const T_MAP = 3.6, T_FLY = 6.4, T_TOP = 1.8, T_PHOTO = 2.6;
function week(list, done){
  list = (list || []).filter(x => x && x.m && x.m.route && x.m.route.length > 3);
  if (!list.length) { done && done(); return; }
  const el = overlay('flyWeek');
  el.innerHTML = '<canvas></canvas><div class="flyPins"></div><div class="flyCap"></div><div class="flyPol"></div><button class="cbtn sm flySkip">跳過 ›</button>';
  const cv = el.querySelector('canvas'), pins = el.querySelector('.flyPins'), cap = el.querySelector('.flyCap'), pol = el.querySelector('.flyPol');
  const G = glSetup(cv); if (!G) { el.remove(); done && done(); return; }
  const gl = G.gl, uMVP = G.u('uMVP'), uEye = G.u('uEye'), uFlat = G.u('uFlat'), uMap = G.u('uMap'), uFog = G.u('uFog');
  let over = false, raf = 0, low = false, slowN = 0, frames = 0;
  const finish = () => { if (over) return; over = true; cancelAnimationFrame(raf); gone(el, done); };
  el.querySelector('.flySkip').onclick = e => { e.stopPropagation(); finish(); };
  let W = 0, H = 0; const size = () => { const b = el.getBoundingClientRect(), d = DPR(); W = cv.width = Math.round(b.width * d); H = cv.height = Math.round(b.height * d); gl.viewport(0, 0, W, H); };
  size();
  const say = s => { if (cap.dataset.s === s) return; cap.dataset.s = s; cap.classList.remove('on'); if (s) setTimeout(() => { cap.textContent = s; cap.classList.add('on'); }, 200); };
  const play = i => {
    if (over) return; if (i >= list.length) { finish(); return; }
    const it = list[i], m = it.m, T = terrain(m); upload(G, T);
    const hs = T.hard ? T.hard : [0.4, 0.55];
    // 時間 → 走到哪（最陡那段走慢一點）
    const sp = s => s >= hs[0] && s <= hs[1] ? 0.45 : 1, SN = 200, acc = [0]; for (let j = 1; j <= SN; j++) acc.push(acc[j - 1] + 1 / sp(j / SN));
    const sAt = u => { const tgt = clamp(u, 0, 1) * acc[SN]; let j = 1; while (j < SN && acc[j] < tgt) j++; return (j - 1 + (tgt - acc[j - 1]) / (acc[j] - acc[j - 1])) / SN; };
    const wps = (m.waypoints || []).filter(w => w.m === 0 || w.m >= m.dist - 1 || (T.hard && w.name === T.hard.name)).slice(0, 4);
    pins.innerHTML = wps.map(w => `<span class="flyPin${T.hard && w.name === T.hard.name ? ' hard' : ''}">${w.name}</span>`).join('') + '<i class="flyMe"></i>';
    const pinEls = [...pins.querySelectorAll('.flyPin')], me = pins.querySelector('.flyMe');
    pol.className = 'flyPol'; pol.innerHTML = `<div class="pol"><img src="${it.photo ? it.photo.img : (SX.art.url('summit_' + m.id) || '')}" alt=""><p>${it.photo ? (it.photo.cap || m.name) : m.name}</p></div>`;
    const t0 = performance.now(), tEnd = T_MAP + T_FLY + T_TOP + T_PHOTO;
    say(`上週你登頂了${m.name}`);
    const frame = () => {
      if (over) return;
      const now = performance.now(), t = (now - t0) / 1000;
      if (frames++ > 5) { const dt = now - (frame.last || now); if (dt > 50) slowN++; if (frames === 45 && slowN > 20) low = true; }   // 舊手機：跑不動立體就只看地圖
      frame.last = now;
      const asp = W / H, flat = low ? 0 : sm(t, 2.2, T_MAP + 0.4), mapK = low ? 1 : 1 - sm(t, 2.6, T_MAP + 0.8);
      let eye, at, up = [0, 1, 0], s = 0;
      if (t < T_MAP) {   // 地圖：從正上方看整條路線，再斜斜地降到登山口
        const k = sm(t, 1.6, T_MAP), p0 = T.P(0), p1 = T.P(0.04), dir = [p1[0] - p0[0], p1[2] - p0[2]], dl = Math.hypot(...dir) || 1;
        const topE = [0, 1.25, 0.0001], topA = [0, 0, 0], lowE = [p0[0] - dir[0] / dl * 0.12, p0[1] * flat + 0.08, p0[2] - dir[1] / dl * 0.12], lowA = [p1[0], p1[1] * flat, p1[2]];
        eye = topE.map((v, j) => lerp(v, lowE[j], k)); at = topA.map((v, j) => lerp(v, lowA[j], k)); up = [0, lerp(0.02, 1, k), lerp(-1, 0, k)];   // 正上方往下看時，「上」是地圖的北邊
      } else if (t < T_MAP + T_FLY) {   // 貼著步道飛
        s = sAt((t - T_MAP) / T_FLY);
        const p = T.P(s), q = T.P(Math.min(1, s + 0.05)), b = T.P(Math.max(0, s - 0.05)), dir = [q[0] - b[0], q[2] - b[2]], dl = Math.hypot(...dir) || 1;
        eye = [p[0] - dir[0] / dl * 0.09, Math.max(p[1], b[1]) * flat + 0.05 + (low ? 0.4 : 0), p[2] - dir[1] / dl * 0.09]; at = [q[0], q[1] * flat, q[2]];
        if (T.hard && s >= T.hard[0] && s <= T.hard[1]) say('最難走的那段，你走過了'); else if (s > 0.12) say('');
      } else {   // 拉高看山頂
        s = 1; const k = sm(t, T_MAP + T_FLY, T_MAP + T_FLY + T_TOP), p = T.P(1), b = T.P(0.9), dir = [p[0] - b[0], p[2] - b[2]], dl = Math.hypot(...dir) || 1;
        eye = [p[0] - dir[0] / dl * lerp(0.09, 0.22, k), p[1] * flat + lerp(0.05, 0.16, k), p[2] - dir[1] / dl * lerp(0.09, 0.22, k)]; at = [p[0], p[1] * flat, p[2]];
        say(`${m.name} ${Math.round(m.alt).toLocaleString('en-US')} m`);
      }
      const MVP = mul(persp(0.95, asp, 0.004, 6), look(eye, at, up));
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniformMatrix4fv(uMVP, false, MVP); gl.uniform3fv(uEye, eye); gl.uniform1f(uFlat, flat); gl.uniform1f(uMap, mapK); gl.uniform3fv(uFog, [0.86, 0.92, 0.95]);
      gl.drawElements(gl.TRIANGLES, T.idx.length, gl.UNSIGNED_SHORT, 0);
      el.style.setProperty('--paper', mapK.toFixed(3));
      // 地圖上的旗子、「你」
      const d = DPR(), pinA = 1 - sm(t, T_MAP - 0.4, T_MAP + 0.4);
      wps.forEach((w, j) => { const pp = T.P(w.m / m.dist), sc = proj(MVP, [pp[0], pp[1] * flat, pp[2]], W, H), e = pinEls[j];
        if (!sc || pinA <= 0) { e.style.opacity = 0; return; } e.style.opacity = pinA; e.style.transform = `translate(${sc[0] / d}px,${sc[1] / d}px)`; });
      const mp = T.P(s), msc = t >= T_MAP && t < T_MAP + T_FLY ? proj(MVP, [mp[0], mp[1] * flat + 0.002, mp[2]], W, H) : null;
      me.style.opacity = msc ? 1 : 0; if (msc) me.style.transform = `translate(${msc[0] / d}px,${msc[1] / d}px)`;
      if (t > T_MAP + T_FLY + T_TOP) { pol.classList.add('on'); say('這是你那天拍的'); }
      if (t > tEnd) { say(''); pol.classList.remove('on'); setTimeout(() => play(i + 1), 300); return; }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
  };
  play(0);
}
SX.fly = { legend, week, has:id => !!LEG[id] };
})();
