// 全 3D 試作：測試網址 ?g3d=full 才開，只有象山，玩家看不到（沒加這個網址參數時這個檔什麼都不做、不下載 three.js）
// 地形、石階是 3D 模型，貼原本手繪的石頭路、草地圖；樹、灌木、石頭、蕨、欄杆、登山客用原本手繪的圖立在 3D 場景裡（跟舊畫法同一批圖）（Three.js，vendor/three.min.js）。路線資料跟舊畫法同一份（SX.scene.geo），
// 步態和速度照舊由 trail.js 算（hero.ph、hero.stair、hero.mv），這裡只負責畫：走路和爬階梯的節奏不會變
// 不掉幀的規則（BUDGET）：每格的三角形數、送顯示卡的次數、貼圖記憶體都有上限；超過或畫太慢就先縮短看得到的距離，縮到最短還是不行就整個退回舊畫法
(function(){
'use strict';
const SX = window.SX = window.SX || {};
const ON = /[?&]g3d=full\b/.test(location.search);
// tris：每格最多幾個三角形；calls：每格最多送顯示卡幾次；texMB：貼圖記憶體上限（石頭路、草地、立牌合圖、登山客）；
// ms：連續 FRAMES 格平均每格超過這麼多毫秒算太慢；far：看得到多遠（公尺），太慢時一級一級縮短
const BUDGET = { tris:120000, calls:40, texMB:8, ms:28, frames:90, far:[120, 85, 60] };
const F3 = SX.full3d = { on:ON, budget:BUDGET, draw:function(){ return false; }, stats:function(){ return ST; } };
const ST = { ready:false, off:false, why:'', level:0, tris:0, calls:0, texMB:0, ms:0, chunks:0 };
if (!ON) return;

let T = null, R = null, scene = null, cam = null, cv3 = null, G = null, gid = null, MAT = null, GMAT = null, SMAT = null, GGMAT = null, BMAT = null, ATL = null, HC = null, HT = null, HM = null, HS = null;
const TX = {}, TEXPX = 512, WIND = { value:0 };   // 手繪貼圖（Gemini 畫的石頭路、草地）縮成 512 再用；WIND：草擺動的時間
let PX = null, PZ = null, chunks = new Map(), sky = null, far = null, hemi = null, sun = null, camYaw = null, camY = null, lastT = 0, acc = 0, accN = 0;
const CH = 16;   // 一塊場景幾段路（約 26 公尺）：一塊合成一個模型，一次送顯示卡
const TAU = Math.PI * 2, clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t, sm = t => t * t * (3 - 2 * t);
{ const s = document.createElement('script'); s.src = 'vendor/three.min.js'; s.onload = function(){ T = window.THREE; ST.ready = true; }; s.onerror = function(){ quit('nolib'); }; document.head.appendChild(s); }
function quit(why){ ST.off = true; ST.why = why; if (cv3) cv3.style.display = 'none'; }

// ───────── 顏色 ─────────
// 顏色一律先換成線性（顯示卡算完光再轉回螢幕的顏色，不然整個畫面會灰灰白白的）
const lin = v => Math.pow(v, 2.2);
function hex(c){ const n = parseInt(c.slice(1), 16); return [lin((n >> 16 & 255) / 255), lin((n >> 8 & 255) / 255), lin((n & 255) / 255)]; }
function rgb(a){ return [lin(a[0] / 255), lin(a[1] / 255), lin(a[2] / 255)]; }
function mix(a, b, t){ return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }
function shade(c, k){ return [clamp(c[0] * k, 0, 1), clamp(c[1] * k, 0, 1), clamp(c[2] * k, 0, 1)]; }
// 畫風：柔和圓潤（圓圓的樹冠、一整片草、暖色的光、遠處融進淡淡的霧）
const C = { stone:hex('#efe4cc'), stoneD:hex('#c9b797'), soil:hex('#b08a5c'), soilD:hex('#96744c'), dirt:hex('#d9b98c'), dirtL:hex('#e8cfa6'), wood:hex('#b98552'), woodD:hex('#946a40'),
  trunk:hex('#94683f'), trunkL:hex('#b3855a'), leaf:hex('#4fa647'), leafL:hex('#a4dc63'), leaf2:hex('#3f9650'), leaf2L:hex('#8fd070'), leaf3:hex('#7fb83f'), leaf3L:hex('#cfe870'),
  ink:hex('#4a3524'), bush:hex('#57ad4c'), bushL:hex('#b0e06a'), rhodo:hex('#f7b4cc'), rock:hex('#d6d2c4'), rockD:hex('#a9a595'),
  g1:hex('#63b548'), g2:hex('#7cc653'), gFar:hex('#8fce68'), gBase:hex('#58aa44'), gTip:hex('#b6e468'), gTipY:hex('#dcef82'), fl1:hex('#ffffff'), fl2:hex('#ffe46a'),
  skyTop:hex('#7fc3f1'), skyHor:hex('#fdf2d2'), haze:hex('#f1f3d6'), hill:hex('#9fd49a'), white:hex('#ffffff') };
const UP = [0, 1, 0];

// ───────── 幾何：三角形一個一個加（不共用頂點，每一面一個顏色＝低多邊形的平面色塊）─────────
// uvS：有給就帶貼圖座標（照世界上的位置鋪，每 uvS 公尺一張）；two：每一面正反各加一次（單面材質也兩面都看得到）
function Acc(uvS){ this.p = []; this.c = []; this.n = []; this.u = uvS ? [] : null; this.s = uvS || 1; this.uvf = null; this.two = false; this.rv = false; this.hull = null; }   // hull：描邊的外殼加到哪一個（沒給就加在自己身上）
Acc.prototype.uv = function(a, b, c){
  if (!this.u) return; const s = this.s, f = this.uvf;
  if (f) { const x = f(a), y = f(b), z = f(c); this.u.push(x[0], x[1], y[0], y[1], z[0], z[1]); } else this.u.push(a[0] / s, a[2] / s, b[0] / s, b[2] / s, c[0] / s, c[2] / s);
};
Acc.prototype.tri = function(a, b, c, col){
  const p = this.p, q = this.c, ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz); if (l < 1e-9) return;   // 面積是 0 的不加
  nx /= l; ny /= l; nz /= l;
  p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]); for (let k = 0; k < 3; k++) { q.push(col[0], col[1], col[2]); this.n.push(nx, ny, nz); }
  this.uv(a, b, c);
  if (this.two && !this.rv) { this.rv = true; this.tri(a, c, b, col); this.rv = false; }
};
// 平滑的面：三個頂點各自的顏色和法線（圓潤的明暗）。三個點的順序排成跟法線同一面（顯示卡照順序分正反面）
Acc.prototype.tri3 = function(a, b, c, ca, cb, cc, na, nb, nc){
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const gx = uy * vz - uz * vy, gy = uz * vx - ux * vz, gz = ux * vy - uy * vx; if (Math.hypot(gx, gy, gz) < 1e-9) return;
  if (gx * (na[0] + nb[0] + nc[0]) + gy * (na[1] + nb[1] + nc[1]) + gz * (na[2] + nb[2] + nc[2]) < 0) { let t = b; b = c; c = t; t = cb; cb = cc; cc = t; t = nb; nb = nc; nc = t; }
  this.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]); this.c.push(ca[0], ca[1], ca[2], cb[0], cb[1], cb[2], cc[0], cc[1], cc[2]); this.n.push(na[0], na[1], na[2], nb[0], nb[1], nb[2], nc[0], nc[1], nc[2]);
  this.uv(a, b, c);
};
// 一張立牌（手繪圖）：四個角（左下、右下、右上、左上）、圖在合圖上的哪一格、染色、要不要左右鏡射
Acc.prototype.card = function(a, b, c, d, cell, col, flip){
  const u0 = flip ? cell.u1 : cell.u0, u1 = flip ? cell.u0 : cell.u1;
  this.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2]);
  this.u.push(u0, cell.v0, u1, cell.v0, u1, cell.v1, u0, cell.v0, u1, cell.v1, u0, cell.v1);
  for (let k = 0; k < 6; k++) { this.c.push(col[0], col[1], col[2]); this.n.push(0, 1, 0); }
};
// 地面的一格：四個角各自的顏色，法線一律朝上（整片柔柔的，不一塊一塊）
Acc.prototype.quadC = function(a, b, c, d, ca, cb, cc, cd){ this.tri3(a, b, c, ca, cb, cc, UP, UP, UP); this.tri3(a, c, d, ca, cc, cd, UP, UP, UP); };
Acc.prototype.quad = function(a, b, c, d, col){ this.tri(a, b, c, col); this.tri(a, c, d, col); };
Acc.prototype.mesh = function(mat){
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3)); g.setAttribute('color', new T.Float32BufferAttribute(this.c, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(this.n, 3));
  if (this.u) g.setAttribute('uv', new T.Float32BufferAttribute(this.u, 2)); g.computeBoundingSphere(); const m = new T.Mesh(g, mat || MAT); m.matrixAutoUpdate = false; m.userData.tris = this.p.length / 9; return m;
};
// 盒子：中心、三個半長、繞直立軸轉幾度（弧度）；cols：[頂, 側, 側暗]
Acc.prototype.box = function(cx, cy, cz, hx, hy, hz, yaw, top, side, sideD){
  const cs = Math.cos(yaw), sn = Math.sin(yaw), v = (x, y, z) => [cx + x * cs - z * sn, cy + y, cz + x * sn + z * cs];
  const a = v(-hx, -hy, -hz), b = v(hx, -hy, -hz), c = v(hx, -hy, hz), d = v(-hx, -hy, hz), e = v(-hx, hy, -hz), f = v(hx, hy, -hz), g = v(hx, hy, hz), h = v(-hx, hy, hz);
  this.quad(e, f, g, h, top); this.quad(a, b, f, e, side); this.quad(d, c, g, h, side); this.quad(a, d, h, e, sideD || side); this.quad(b, c, g, f, sideD || side);
};
// 兩點之間一根方木（扶手、橫木、登山杖）
Acc.prototype.beam = function(a, b, r, col, colD){
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz) || 1, hx = -dz / (Math.hypot(dx, dz) || 1) * r, hz = dx / (Math.hypot(dx, dz) || 1) * r;
  const p = (q, sx, sy) => [q[0] + hx * sx, q[1] + r * sy, q[2] + hz * sx];
  this.quad(p(a, -1, 1), p(a, 1, 1), p(b, 1, 1), p(b, -1, 1), col); this.quad(p(a, -1, -1), p(a, 1, -1), p(b, 1, -1), p(b, -1, -1), colD || col);
  this.quad(p(a, -1, -1), p(a, -1, 1), p(b, -1, 1), p(b, -1, -1), colD || col); this.quad(p(a, 1, -1), p(a, 1, 1), p(b, 1, 1), p(b, 1, -1), col);
  return L;
};
// 圓錐（松樹一層）、圓柱（樹幹、帽子）：n 邊
Acc.prototype.cone = function(cx, y0, cz, r, h, n, col, colD, rot){
  for (let k = 0; k < n; k++) { const a0 = rot + k / n * TAU, a1 = rot + (k + 1) / n * TAU; this.tri([cx + Math.cos(a0) * r, y0, cz + Math.sin(a0) * r], [cx + Math.cos(a1) * r, y0, cz + Math.sin(a1) * r], [cx, y0 + h, cz], Math.cos((a0 + a1) / 2 - 0.6) > 0 ? col : colD); }
};
Acc.prototype.cyl = function(cx, y0, cz, r0, r1, h, n, col, colD, cap){
  for (let k = 0; k < n; k++) { const a0 = k / n * TAU, a1 = (k + 1) / n * TAU, c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
    this.quad([cx + c0 * r0, y0, cz + s0 * r0], [cx + c1 * r0, y0, cz + s1 * r0], [cx + c1 * r1, y0 + h, cz + s1 * r1], [cx + c0 * r1, y0 + h, cz + s0 * r1], Math.cos((a0 + a1) / 2 - 0.6) > 0 ? col : colD);
    if (cap) this.tri([cx, y0 + h, cz], [cx + c0 * r1, y0 + h, cz + s0 * r1], [cx + c1 * r1, y0 + h, cz + s1 * r1], cap); }
};
// 一團（樹冠、灌木、石頭）：二十面體，每個頂點隨機推一點，每一面照朝上多少調亮暗
const ICO = (function(){ const t = (1 + Math.sqrt(5)) / 2, v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(p => { const l = Math.hypot(p[0], p[1], p[2]); return [p[0] / l, p[1] / l, p[2] / l]; });
  return { v, f:[[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]] }; })();
// 圓潤的一團（樹冠、灌木、登山客的身體）：球面法線，上面亮下面暗。hi：近的用細一點的球（80 面），遠的 20 面
const ICO2 = (function(){ const v = ICO.v.slice(), f = [], m = new Map();
  const mid = (a, b) => { const k = a < b ? a + '_' + b : b + '_' + a; if (m.has(k)) return m.get(k); const p = [v[a][0] + v[b][0], v[a][1] + v[b][1], v[a][2] + v[b][2]], l = Math.hypot(p[0], p[1], p[2]); v.push([p[0] / l, p[1] / l, p[2] / l]); m.set(k, v.length - 1); return v.length - 1; };
  for (const t of ICO.f) { const ab = mid(t[0], t[1]), bc = mid(t[1], t[2]), ca = mid(t[2], t[0]); f.push([t[0], ab, ca], [t[1], bc, ab], [t[2], ca, bc], [ab, bc, ca]); }
  return { v, f }; })();
Acc.prototype.sblob = function(cx, cy, cz, rx, ry, rz, col, colL, rnd, jit, hi, ol){
  const I = hi ? ICO2 : ICO, V = [], Q = [];
  for (let k = 0; k < I.v.length; k++) { const p = I.v[k], j = 1 + (rnd(k) - 0.5) * jit; V.push([cx + p[0] * rx * j, cy + p[1] * ry * j, cz + p[2] * rz * j]); Q.push(mix(col, colL, clamp(0.45 + p[1] * 0.65, 0, 1))); }
  for (const t of I.f) this.tri3(V[t[0]], V[t[1]], V[t[2]], Q[t[0]], Q[t[1]], Q[t[2]], I.v[t[0]], I.v[t[1]], I.v[t[2]]);
  if (!ol) return;
  const W = V.map((v, k) => [v[0] + I.v[k][0] * ol, v[1] + I.v[k][1] * ol, v[2] + I.v[k][2] * ol]), N = I.v.map(p => [-p[0], -p[1], -p[2]]);
  const H = this.hull || this; for (const t of I.f) H.tri3(W[t[0]], W[t[1]], W[t[2]], C.ink, C.ink, C.ink, N[t[0]], N[t[1]], N[t[2]]);
};
// 圓滑的柱子（樹幹、欄杆柱）
Acc.prototype.scyl = function(cx, y0, cz, r0, r1, h, n, col, colT, ol){
  for (let pass = 0; pass < (ol ? 2 : 1); pass++) { const w = pass ? ol : 0, sg = pass ? -1 : 1, c0c = pass ? C.ink : col, c1c = pass ? C.ink : colT;
    for (let k = 0; k < n; k++) { const a0 = k / n * TAU, a1 = (k + 1) / n * TAU, c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1), n0 = [c0 * sg, 0, s0 * sg], n1 = [c1 * sg, 0, s1 * sg];
      const a = [cx + c0 * (r0 + w), y0, cz + s0 * (r0 + w)], b = [cx + c1 * (r0 + w), y0, cz + s1 * (r0 + w)], c = [cx + c1 * (r1 + w), y0 + h, cz + s1 * (r1 + w)], d = [cx + c0 * (r1 + w), y0 + h, cz + s0 * (r1 + w)];
      const H = pass ? this.hull || this : this; H.tri3(a, b, c, c0c, c0c, c1c, n0, n1, n1); H.tri3(a, c, d, c0c, c1c, c1c, n0, n1, n0); } }
};
Acc.prototype.blob = function(cx, cy, cz, rx, ry, rz, col, colL, rnd, jit){
  const V = ICO.v.map((p, k) => { const j = 1 + (rnd(k) - 0.5) * jit; return [cx + p[0] * rx * j, cy + p[1] * ry * j, cz + p[2] * rz * j]; });
  for (let k = 0; k < 20; k++) { const f = ICO.f[k], up = (ICO.v[f[0]][1] + ICO.v[f[1]][1] + ICO.v[f[2]][1]) / 3; this.tri(V[f[0]], V[f[1]], V[f[2]], mix(col, colL, clamp(0.5 + up * 0.9 + (rnd(k + 20) - 0.5) * 0.3, 0, 1))); }
};

// ───────── 路線：每段中心在世界上的位置（照每段的方向一段一段接起來）─────────
function buildPath(){
  const n = G.N + 2; PX = new Float32Array(n + 1); PZ = new Float32Array(n + 1);
  for (let i = 0; i < n; i++) { const h = G.head[Math.min(i, G.N + 1)]; PX[i + 1] = PX[i] + Math.sin(h) * G.SEG; PZ[i + 1] = PZ[i] - Math.cos(h) * G.SEG; }
}
function eAt(i){ return i <= 0 ? 0 : G.elev[Math.min(i, G.N + 1)]; }
function hAt(i){ return G.head[clamp(i, 0, G.N + 1)]; }
function at(d){ const x = clamp(d / G.SEG, 0, G.N + 1), i = Math.floor(x), f = x - i; return { x:lerp(PX[i], PX[i + 1], f), z:lerp(PZ[i], PZ[i + 1], f), h:lerp(hAt(i), hAt(i + 1), f), i, f }; }
function stair(i){ return i >= 0 && i <= G.N && G.stepF[i] === 1 && eAt(i + 1) - eAt(i) > 0; }
// 登山客腳下的高度：階梯上一階一階（腳踩上下一階時身體才升上去，跟舊畫法 heroGround 同一個算法）
function heroY(d, rest){
  const p = at(d), e0 = eAt(p.i), rise = eAt(p.i + 1) - e0;
  if (!stair(p.i)) return e0 + rise * p.f;
  const n = G.stepsOf(rise), x = p.f * n, k = Math.floor(x), e = x - k, es = 1 - (1 - G.stairUp) / G.stairSteps(n), up = rest ? 0 : clamp((e - es) / (1 - es), 0, 1);
  return e0 + rise * (k + sm(up)) / n;
}

// ───────── 一塊場景：地形、路、石階、欄杆、樹、灌木、石頭合成一個模型 ─────────
const SIDE = [0.18, 0.7, 1.6, 3, 5, 8, 12, 18, 26, 38];   // 路緣外每一圈離路緣多遠（公尺）
const GRASS = { n:50, far:34, reach:7.5 };   // 草：每段每邊幾叢、離鏡頭多遠以內才畫、離路緣多遠以內才長
// 草地貼圖上再蓋一層淡淡的深淺（照位置慢慢變），越遠越亮一點
function gcol(p, k){ const n = clamp(0.5 + 0.28 * Math.sin(p[0] * 0.33 + p[2] * 0.19) + 0.22 * Math.sin(p[2] * 0.47 - p[0] * 0.11 + 1.7), 0, 1); return mix(mix([0.86, 0.95, 0.84], [1.12, 1.14, 0.98], n), [1.12, 1.2, 1.0], clamp((k - 4) / 6, 0, 1) * 0.6); }
const TINT = { tread:[1.3, 1.24, 1.08], riser:[0.6, 0.54, 0.45], soil:[0.8, 0.62, 0.42] };
// 一塊場景四個模型：石頭路（貼 ground_stone）、草地（貼 ground_grass）、手繪立牌（樹、灌木、石頭、蕨、欄杆，全部在一張合圖上）、一片一片的草（只有靠近鏡頭的幾塊才畫）
function buildChunk(ci){
  const SA = new Acc(2.4), GG = new Acc(4.2), BB = new Acc(1), GA = new Acc(), i0 = ci * CH, AC = ATL.c, W1 = [1, 1, 1], i1 = Math.min(G.N, i0 + CH);
  const rnd = (i, k) => G.Hh(i, 2000 + k);
  // 一排點：路中心、路面兩個點、路緣外一圈一圈。彎道內側離路太遠的點收在轉彎的圓心前（不然地面會摺到自己）
  function row(i, f, hr){
    const x = lerp(PX[i], PX[i + 1], f), z = lerp(PZ[i], PZ[i + 1], f), h = lerp(hAt(i), hAt(i + 1), f), rx = Math.cos(h), rz = Math.sin(h), rw = lerp(G.rwAt(i), G.rwAt(i + 1), f);
    const ht = lerp(eAt(i), eAt(i + 1), f), kq = (hAt(i + 1) - hAt(i)) / G.SEG, out = [];
    for (let side = -1; side <= 1; side += 2) {
      const lim = side * kq > 0.01 ? 0.8 / Math.abs(kq) : 1e9, L = [];
      L.push([x + rx * side * rw * 0.34, hr, z + rz * side * rw * 0.34], [x + rx * side * rw * 0.7, hr, z + rz * side * rw * 0.7], [x + rx * side * rw, hr, z + rz * side * rw]);
      for (let k = 0; k < SIDE.length; k++) { const d = Math.min(rw + SIDE[k], lim), y = ht + lerp(G.terrH(i, side, d), G.terrH(Math.min(i + 1, G.N), side, d), f); L.push([x + rx * side * d, y, z + rz * side * d]); }
      out.push(L);
    }
    return { c:[x, hr, z], L:out[0], Rr:out[1], i, f };
  }
  GG.uvf = p => [(p[0] * 0.83 + p[2] * 0.56) / 5.5, (p[2] * 0.83 - p[0] * 0.56) / 5.5];   // 草地貼圖斜著鋪（圖上一排一排的花草不會剛好跟視線平行、看起來一條一條）
  const grassK = (P, Q) => { for (let k = 3; k < P.length - 1; k++) GG.quadC(P[k], P[k + 1], Q[k + 1], Q[k], gcol(P[k], k), gcol(P[k + 1], k + 1), gcol(Q[k + 1], k + 1), gcol(Q[k], k)); };
  // noSide：石階一階一階只畫路面和土坎，兩旁的草坡整段畫一次（sideBand），不用每一階重複一次
  function band(a, b, riser, noSide){
    const i = a.i;
    for (let s = 0; s < 2; s++) {
      const P = s ? a.Rr : a.L, Q = s ? b.Rr : b.L, c0 = a.c, c1 = b.c;
      if (riser) {   // 立面：比踏面暗；兩端跟土坎之間補一片（不露出後面的天空）
        const rc = shade(TINT.riser, 0.92 + 0.14 * rnd(i * 11 + (a.q || 0), 60)), dx = P[2][0] - c0[0], dz = P[2][2] - c0[2], dl = Math.hypot(dx, dz) || 1, u0 = rnd(i * 11 + (a.q || 0), 61) * 5;
        SA.uvf = p => [u0 + ((p[0] - c0[0]) * dx + (p[2] - c0[2]) * dz) / dl * 0.42, p[1] * 0.9];   // 立面的貼圖座標：橫向沿著這一階、直向照高度
        SA.quad(c0, P[0], Q[0], c1, rc); SA.quad(P[0], P[1], Q[1], Q[0], rc); SA.quad(P[1], P[2], Q[2], Q[1], rc); SA.uvf = null; GG.tri(P[2], Q[2], P[3], TINT.soil); continue;
      }
      const rc = shade(TINT.tread, 0.94 + 0.1 * rnd(i * 3 + (a.q || 0), 80)), re = shade(rc, 0.9);
      SA.quadC(c0, P[0], Q[0], c1, rc, rc, rc, rc); SA.quadC(P[0], P[1], Q[1], Q[0], rc, rc, rc, rc); SA.quadC(P[1], P[2], Q[2], Q[1], rc, re, re, rc);
      GG.quadC(P[2], P[3], Q[3], Q[2], TINT.soil, gcol(P[3], 3), gcol(Q[3], 3), TINT.soil);
      if (!noSide) grassK(P, Q);
    }
  }
  function sideBand(a, b){ grassK(a.L, b.L); grassK(a.Rr, b.Rr); }
  let prev = null;
  for (let i = i0; i <= i1; i++) {
    if (i === i1 || !stair(i)) { const r = row(i, 0, eAt(i)); if (prev) band(prev, r); prev = r; if (i === i1) break; const m = row(i, 0.5, (eAt(i) + eAt(i + 1)) / 2); band(r, m); prev = m; continue; }
    const e0 = eAt(i), rise = eAt(i + 1) - e0, n = G.stepsOf(rise);
    for (let q = 0; q < n; q++) {
      const h = e0 + rise * q / n, h2 = e0 + rise * (q + 1) / n, r0 = row(i, q / n, h), r1 = row(i, (q + 1) / n, h), r2 = row(i, (q + 1) / n, h2); r0.q = q; r1.q = q;
      if (prev) band(prev, r0, false, q > 0); band(r0, r1, false, true); band(r1, r2, true); prev = r2;
    }
    sideBand(row(i, 0, e0), row(i, 1, e0 + rise));
  }
  // 欄杆：柱子每兩段一根、扶手和中間橫木接到下一根柱子（位置照舊畫法 railOn）。柱子、橫木都是兩張手繪圖交叉立著（從哪邊看都有厚度）
  const postAt = (i, side) => { const d = G.rwAt(i) + 0.12, h = hAt(i); return [PX[i] + Math.cos(h) * side * d, eAt(i) + G.terrH(i, side, d), PZ[i] + Math.sin(h) * side * d]; };
  const post = (a, i) => { const h = hAt(i), ph = 1.25, w = ph * AC.rail_post.asp / 2;
    for (let k = 0; k < 2; k++) { const dx = (k ? Math.sin(h) : Math.cos(h)) * w, dz = (k ? -Math.cos(h) : Math.sin(h)) * w; BB.card([a[0] - dx, a[1] - 0.08, a[2] - dz], [a[0] + dx, a[1] - 0.08, a[2] + dz], [a[0] + dx, a[1] + ph, a[2] + dz], [a[0] - dx, a[1] + ph, a[2] - dz], AC.rail_post, W1, false); } };
  const bar = (a, b, y, r, i, side) => { const h = hAt(i), ox = Math.cos(h) * r, oz = Math.sin(h) * r, fl = side < 0;
    BB.card([a[0], a[1] + y - r, a[2]], [b[0], b[1] + y - r, b[2]], [b[0], b[1] + y + r, b[2]], [a[0], a[1] + y + r, a[2]], AC.rail_bar, W1, fl);
    BB.card([a[0] - ox, a[1] + y, a[2] - oz], [b[0] - ox, b[1] + y, b[2] - oz], [b[0] + ox, b[1] + y, b[2] + oz], [a[0] + ox, a[1] + y, a[2] + oz], AC.rail_bar, W1, fl); };
  for (let i = i0; i < i1; i++) {
    if (!G.railOn(i)) continue;
    const half = i & 1, isPost = !G.railOn(i - 1) || !half, sp = !half && G.railOn(i + 1) ? 2 : 1;
    for (let side = -1; side <= 1; side += 2) {
      if (isPost) { const a = postAt(i, side), b = postAt(i + sp, side); bar(a, b, 1.02, 0.075, i, side); bar(a, b, 0.55, 0.06, i, side); post(a, i); }
      if (!G.railOn(i + 1)) post(postAt(i + 1, side), i + 1);
    }
  }
  // 植物、石頭：每段每邊照固定的亂數擺（每次蓋出來都一樣）。彎道內側離圓心太近的不擺。立牌正面朝著路的方向（鏡頭順著路看）
  const Z0 = [0, 0, 0];
  for (let i = i0; i < i1; i++) {
    const wl = G.wallAt(i), h = hAt(i), rx = Math.cos(h), rz = Math.sin(h), kq = (hAt(i + 1) - hAt(i)) / G.SEG, rw = G.rwAt(i), end = G.endK(i) > 0.5;
    for (let side = -1; side <= 1; side += 2) {
      const lim = side * kq > 0.01 ? 0.7 / Math.abs(kq) : 1e9, sk = side < 0 ? 0 : 500;
      const pos = (f, d) => [lerp(PX[i], PX[i + 1], f) + rx * side * d, lerp(eAt(i), eAt(i + 1), f) + G.terrH(i, side, d), lerp(PZ[i], PZ[i + 1], f) + rz * side * d];
      const put = (k, d) => d > lim ? null : pos(rnd(i, sk + k), d);
      // id：哪張圖；hm：多高（公尺）；k：亂數編號（決定深淺、要不要鏡射）
      const stand = (p, id, hm, k) => { const c = AC[id], w = hm * c.asp / 2, t = 0.9 + 0.16 * rnd(i, sk + k), y = p[1] - 0.06;
        BB.card([p[0] - rx * w, y, p[2] - rz * w], [p[0] + rx * w, y, p[2] + rz * w], [p[0] + rx * w, y + hm, p[2] + rz * w], [p[0] - rx * w, y + hm, p[2] - rz * w], c, [t, t, t], rnd(i, sk + k + 1) > 0.5); };
      // 草：一叢三片，靠路邊最密；葉尖亮、根部暗。葉尖會隨風擺（法線的直向那一格當「擺多少」：根部 0、葉尖 1）
      for (let q = 0; q < GRASS.n; q++) {
        const r1 = rnd(i * 7 + q, sk + 100), r2 = rnd(i * 7 + q, sk + 101), r3 = rnd(i * 7 + q, sk + 102), d = rw + 0.22 + Math.pow(r1, 1.7) * GRASS.reach; if (d > lim) continue;
        const p = pos(r2, d), hh = 0.2 + 0.28 * r3, tip = mix(C.gTip, C.gTipY, rnd(i * 7 + q, sk + 103)), base = C.gBase, an = r3 * 40;
        for (let b = 0; b < 3; b++) { const a = an + b * 2.1, w = 0.045, lx = Math.cos(a) * hh * 0.45, lz = Math.sin(a) * hh * 0.45, bx = Math.cos(a + 1.57) * w, bz = Math.sin(a + 1.57) * w, ox = Math.cos(a) * 0.05, oz = Math.sin(a) * 0.05;
          GA.tri3([p[0] + ox - bx, p[1] - 0.02, p[2] + oz - bz], [p[0] + ox + bx, p[1] - 0.02, p[2] + oz + bz], [p[0] + ox + lx, p[1] + hh * (0.8 + 0.2 * b), p[2] + oz + lz], base, base, tip, Z0, Z0, UP); }
      }
      if (end) continue;
      for (let q = 0; q < 3; q++) {   // 路邊的草叢、蕨、小花
        if (rnd(i, sk + 10 + q) > 0.75) continue;
        const p = put(12 + q, rw + 0.3 + rnd(i, sk + 14 + q) * 1.8); if (!p) continue; const ty = rnd(i, sk + 16 + q), s = 0.8 + 0.4 * rnd(i, sk + 17 + q);
        if (ty < 0.45) stand(p, 'grass_tuft', 0.55 * s, 18 + q * 2); else if (ty < 0.78) stand(p, 'fern', 0.75 * s, 18 + q * 2); else stand(p, 'flowers', 0.5 * s, 18 + q * 2);
      }
      for (let q = 0; q < 2; q++) {   // 杜鵑、長苔的石頭
        if (rnd(i, sk + 20 + q) > 0.3 * wl + 0.1) continue;
        const p = put(22 + q, rw + 1.2 + rnd(i, sk + 24 + q) * 6); if (!p) continue; const s = 0.8 + 0.5 * rnd(i, sk + 26 + q);
        if (rnd(i, sk + 28 + q) < 0.35) stand(p, 'rock_moss', 0.9 * s, 30 + q * 2); else stand(p, 'bush_rhodo', 1.5 * s, 30 + q * 2);
      }
      for (let q = 0; q < 4; q++) {   // 樹：松樹和闊葉樹，越遠越多
        if (rnd(i, sk + 40 + q) > wl * (q ? 0.42 : 0.3)) continue;
        const td = q ? 7 + rnd(i, sk + 44 + q) * 26 : 3 + rnd(i, sk + 44) * 4, p = put(50 + q, rw + td); if (!p) continue; const s = 0.82 + 0.4 * rnd(i, sk + 46 + q);
        if (rnd(i, sk + 48 + q) < 0.4) stand(p, 'tree_pine', 8.2 * s, 60 + q * 2); else stand(p, 'tree_broad', 6.4 * s, 60 + q * 2);
      }
    }
  }
  const m = SA.mesh(SMAT); m.updateMatrix();
  const add = (acc, mat) => { if (!acc.p.length) return null; const g = acc.mesh(mat); g.updateMatrix(); m.add(g); return g; };
  add(GG, GGMAT); add(BB, BMAT); m.userData.near = [add(GA, GMAT)];
  return m;
}

// ───────── 天空、遠山、雲：跟著鏡頭走，不吃霧 ─────────
function buildSky(){
  const top = C.skyTop, hor = C.skyHor, hz = C.haze;
  const g = new T.SphereGeometry(900, 24, 14), p = g.attributes.position, col = [];
  for (let k = 0; k < p.count; k++) { const u = clamp(p.getY(k) / 900, 0, 1), c = mix(hz, mix(hor, top, sm(clamp(u * 1.9, 0, 1))), sm(clamp(u * 7, 0, 1))); col.push(c[0], c[1], c[2]); }
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  sky = new T.Mesh(g, new T.MeshBasicMaterial({ vertexColors:true, side:T.BackSide, fog:false, depthWrite:false })); sky.renderOrder = -2; sky.frustumCulled = false; scene.add(sky);
  // 遠山：兩圈圓圓的山丘，山頂有顏色、山腳融進霧裡
  const A = new Acc(), rnd = k => G.Hh(k, 3000);
  for (let l = 0; l < 2; l++) { const Rr = 640 - l * 180, n = 72, ct = mix(C.hill, hz, 0.55 - l * 0.25), ph = rnd(l) * 9, hh = k => (55 + 38 * Math.sin(k * 0.31 + ph) + 26 * Math.sin(k * 0.83 + ph * 2) + 14 * Math.sin(k * 1.9 + ph)) * (1 - l * 0.3) + 20, pt = (k, y) => [Math.cos(k / n * TAU) * Rr, y, Math.sin(k / n * TAU) * Rr];
    for (let k = 0; k < n; k++) { const a = pt(k, -40), b = pt(k + 1, -40), c = pt(k + 1, hh(k + 1)), d = pt(k, hh(k)); A.tri3(a, b, c, hz, hz, ct, UP, UP, UP); A.tri3(a, c, d, hz, ct, ct, UP, UP, UP); } }
  for (let k = 0; k < 8; k++) { const a = rnd(k + 200) * TAU, d = 380 + 120 * rnd(k + 210), y = 170 + 110 * rnd(k + 220), s = 26 + 30 * rnd(k + 230), r = q => rnd(k * 17 + q + 300), cw = mix(C.white, hor, 0.5);
    A.sblob(Math.cos(a) * d, y, Math.sin(a) * d, s * 2.2, s * 0.6, s * 1.3, cw, C.white, r, 0.15, true); A.sblob(Math.cos(a) * d + s, y + s * 0.25, Math.sin(a) * d + s * 0.6, s * 1.3, s * 0.55, s, cw, C.white, r, 0.15, true); A.sblob(Math.cos(a) * d - s * 1.1, y + s * 0.1, Math.sin(a) * d - s * 0.4, s * 1.1, s * 0.45, s * 0.9, cw, C.white, r, 0.15, true); }
  far = A.mesh(new T.MeshBasicMaterial({ vertexColors:true, fog:false, side:T.DoubleSide, depthWrite:false })); far.renderOrder = -1; far.frustumCulled = false; scene.add(far);
}

// ───────── 登山客：跟舊畫法同一套手繪圖（trail.js 的 heroArt：走路、爬階梯、轉彎、休息、下雨都是它挑圖），每格畫到一張小畫布，立在 3D 場景裡面向鏡頭 ─────────
const HERO = { px:384, u:1.7, fy:368 };   // 小畫布邊長、一公分幾格、腳在畫布的哪一排
function buildHero(){
  HC = document.createElement('canvas'); HC.width = HC.height = HERO.px;
  HT = new T.CanvasTexture(HC); HT.encoding = T.sRGBEncoding; HT.minFilter = T.LinearFilter; HT.generateMipmaps = false; ST.texMB += HERO.px * HERO.px * 4 / 1048576;
  const m = HERO.px / HERO.u / 100, g = new T.PlaneGeometry(m, m); g.translate(0, (HERO.fy - HERO.px / 2) / HERO.u / 100, 0);
  HM = new T.Mesh(g, new T.MeshBasicMaterial({ map:HT, transparent:true, depthWrite:false })); HM.renderOrder = 5; scene.add(HM);
  HS = new T.Mesh(new T.CircleGeometry(0.42, 20), new T.MeshBasicMaterial({ color:0x2a3a2a, transparent:true, opacity:0.25, depthWrite:false })); HS.rotation.x = -Math.PI / 2; HS.renderOrder = 4; scene.add(HS);
}
function heroCard(s, t, dist){
  const hr = G.hero, c = HC.getContext('2d'), p = at(dist), y = heroY(dist, s.rest || s.sleep);
  c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, HERO.px, HERO.px); c.globalAlpha = 1;
  c.translate(HERO.px / 2, HERO.fy); c.scale(HERO.u, HERO.u * (1 - 0.05 * hr.stair * hr.mv));
  G.heroArt(c, s, t); HT.needsUpdate = true;
  HM.position.set(p.x, y, p.z); HM.rotation.y = -camYaw; HS.position.set(p.x, y + 0.03, p.z);
}

// 手繪貼圖：縮成 TEXPX 見方再給顯示卡（記憶體算進預算）
function loadTex(src, slot){
  const im = new Image();
  im.onload = function(){ const c = document.createElement('canvas'); c.width = c.height = TEXPX; c.getContext('2d').drawImage(im, 0, 0, TEXPX, TEXPX);
    const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.encoding = T.sRGBEncoding; t.anisotropy = 4; TX[slot] = t; ST.texMB += TEXPX * TEXPX * 4 * 1.34 / 1048576; };
  im.onerror = function(){ quit('notex'); }; im.src = src;
}
// 手繪立牌的合圖：樹、灌木、石頭、蕨、草叢、小花、欄杆柱、橫木排在同一張圖上（一塊場景的立牌一次送顯示卡）。[圖, 合圖上多高, 底部埋進土裡的比例]
const ATLAS = [['tree_pine', 440, 0.07], ['tree_broad', 440, 0.155], ['bush_rhodo', 200, 0.03], ['rock_moss', 150, 0.03], ['fern', 150, 0], ['grass_tuft', 120, 0], ['flowers', 110, 0], ['rail_post', 230, 0], ['rail_bar', 40, 0]];
function buildAtlas(){
  const A = SX.art, src = []; if (!A) return false;
  for (const a of ATLAS) { const c = A.crop(a[0]); if (!c) return false; src.push(c); }   // 圖還沒讀好：下一格再試
  const W = 1024, pl = []; let x = 2, y = 2, rh = 0;
  src.forEach((c, k) => { const h = ATLAS[k][1], w = Math.min(W - 4, Math.round(h * c.width / c.height)); if (x + w + 2 > W) { x = 2; y += rh + 4; rh = 0; } pl.push([x, y, w, h]); x += w + 4; rh = Math.max(rh, h); });
  const Hh = y + rh + 2, cv = document.createElement('canvas'), cells = {}; cv.width = W; cv.height = Hh; const g = cv.getContext('2d');
  src.forEach((c, k) => { const q = pl[k], sink = ATLAS[k][2]; g.drawImage(c, 0, 0, c.width, c.height, q[0], q[1], q[2], q[3]);
    cells[ATLAS[k][0]] = { u0:q[0] / W, u1:(q[0] + q[2]) / W, v1:1 - q[1] / Hh, v0:1 - (q[1] + q[3] * (1 - sink)) / Hh, asp:q[2] / (q[3] * (1 - sink)) }; });
  const t = new T.CanvasTexture(cv); t.encoding = T.sRGBEncoding; t.anisotropy = 4; ST.texMB += W * Hh * 4 * 1.34 / 1048576;
  ATL = { t, c:cells }; BMAT = new T.MeshBasicMaterial({ map:t, vertexColors:true, alphaTest:0.4, side:T.DoubleSide });
  return true;
}
function init(cv){
  cv3 = document.createElement('canvas'); cv3.className = 'cv3d'; cv3.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none';
  const after = cv.parentNode.querySelector('.cvgl') || cv; after.parentNode.insertBefore(cv3, after.nextSibling);
  try { R = new T.WebGLRenderer({ canvas:cv3, antialias:true, powerPreference:'high-performance' }); } catch (e) { quit('nogl'); return false; }
  R.outputEncoding = T.sRGBEncoding; R.info.autoReset = true;
  cv3.addEventListener('webglcontextlost', function(){ quit('lost'); });
  scene = new T.Scene(); cam = new T.PerspectiveCamera(60, 1, 0.3, 1200); cam.rotation.order = 'YXZ';
  loadTex('art/ground_stone.jpg', 'stone'); loadTex('art/ground_grass.jpg', 'grass');
  GMAT = new T.MeshBasicMaterial({ vertexColors:true, side:T.DoubleSide });   // 草：不算光（每一片都一樣亮，葉尖到根部的漸層自己帶）
  GMAT.onBeforeCompile = function(sh){ sh.uniforms.uT = WIND; sh.vertexShader = 'uniform float uT;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n float wv = uT * 1.7 + position.x * 0.6 + position.z * 0.45; transformed.x += normal.y * sin(wv) * 0.05; transformed.z += normal.y * cos(wv * 0.8) * 0.035;'); };
  hemi = new T.HemisphereLight(0xffffff, 0xb4d68c, 0.9); sun = new T.DirectionalLight(0xfff0cc, 0.5); scene.add(hemi, sun, sun.target);
  return true;
}
function drop(m){ scene.remove(m); m.geometry.dispose(); for (const c of m.children) c.geometry.dispose(); }
function setMountain(){
  for (const m of chunks.values()) drop(m); chunks.clear();
  if (sky) { scene.remove(sky, far); sky.geometry.dispose(); far.geometry.dispose(); }
  buildPath(); buildSky(); if (!HM) buildHero();
  const hz = C.haze; scene.fog = new T.Fog(new T.Color(hz[0], hz[1], hz[2]), 20, 100); camYaw = null; camY = null;
}
function size(){
  const w = cv3.clientWidth, h = cv3.clientHeight, pr = Math.min(window.devicePixelRatio || 1, 2);
  if (!w || !h) return false;
  if (R.domElement.width !== Math.round(w * pr) || R.domElement.height !== Math.round(h * pr)) { R.setPixelRatio(pr); R.setSize(w, h, false); }
  cam.aspect = w / h; return true;
}
// 太慢或超過預算：先縮短看得到的距離；縮到最短還是不行就退回舊畫法（這次開著網頁都不再試）
function degrade(why){ acc = accN = 0; if (ST.level < BUDGET.far.length - 1) { ST.level++; return; } quit(why); }

// 每格由 trail.js 叫：ok＝這座山要不要用全 3D。回 true 表示這格畫好了；回 false 表示沒畫，trail.js 照舊畫法畫
F3.draw = function(s, dist, dt, ok, t){
  if (!ok || ST.off || !T) { if (cv3) cv3.style.display = 'none'; return false; }
  const cv = document.getElementById('cv'); if (!cv) return false;
  if (!R && !init(cv)) return false;
  G = SX.scene.geo();
  if (!TX.stone || !TX.grass || (!ATL && !buildAtlas())) { cv3.style.display = 'none'; return false; }   // 貼圖還沒到：這幾格先照舊畫法
  if (!SMAT) { SMAT = new T.MeshLambertMaterial({ vertexColors:true, side:T.DoubleSide, map:TX.stone }); GGMAT = new T.MeshLambertMaterial({ vertexColors:true, side:T.DoubleSide, map:TX.grass }); }
  if (gid !== G.id + ':' + G.N) { gid = G.id + ':' + G.N; setMountain(); }
  cv3.style.display = 'block'; if (!size()) return false; WIND.value = performance.now() / 1000;
  const t0 = performance.now(), FAR = BUDGET.far[ST.level], SEG = G.SEG;
  // 場景：只留鏡頭後面一點到看得到的最遠那幾塊；一格最多新蓋一塊（第一格全部蓋好）
  const c0 = Math.max(0, Math.floor((dist - G.HZ - 14) / SEG / CH)), c1 = Math.min(Math.floor(G.N / CH), Math.floor((dist + FAR) / SEG / CH));
  let built = 0; for (let c = c0; c <= c1; c++) if (!chunks.has(c) && (built++ === 0 || chunks.size === 0 || !lastT)) { const m = buildChunk(c); chunks.set(c, m); scene.add(m); }
  const cg = Math.floor((dist + GRASS.far) / SEG / CH);
  for (const [c, m] of chunks) if (c < c0 - 1 || c > c1 + 1) { drop(m); chunks.delete(c); } else { m.visible = c >= c0 && c <= c1; for (const g of m.userData.near) if (g) g.visible = c <= cg; }
  // 鏡頭：在登山客後面 HZ 公尺、比腳下高 CAMH，往下看的角度和視野照舊畫法的地平線位置換算；方向慢慢跟著前面的路轉
  const cp = at(dist - G.HZ), ah = at(dist + 7), yaw = Math.atan2(ah.x - cp.x, -(ah.z - cp.z)), k = lastT ? Math.min(1, dt * 3.5) : 1, hy = heroY(dist, true);
  if (camYaw == null) { camYaw = yaw; camY = hy; } else { let d = yaw - camYaw; d -= TAU * Math.round(d / TAU); camYaw += d * k; camY += (hy - camY) * Math.min(1, dt * 5); }
  cam.fov = 2 * Math.atan(G.H / 2 / G.F) * 180 / Math.PI; cam.position.set(cp.x, camY + G.CAMH, cp.z); cam.rotation.set(-Math.atan((G.H / 2 - G.HOR) / G.F), -camYaw, 0); cam.updateProjectionMatrix(); heroCard(s, t, dist);
  sky.position.copy(cam.position); far.position.set(cam.position.x, cam.position.y, cam.position.z);
  scene.fog.near = FAR * 0.3; scene.fog.far = FAR;
  const nt = G.night ? 0.4 : 1; hemi.intensity = 0.62 * nt; sun.intensity = 0.55 * nt; GMAT.color.setScalar(nt); BMAT.color.setScalar(nt); HM.material.color.setScalar(nt); sun.position.set(cam.position.x + 30, cam.position.y + 50, cam.position.z + 10); sun.target.position.copy(cam.position);
  R.render(scene, cam);
  // 預算：這格實際用了多少（三角形、送幾次、多久）
  const now = performance.now(), gap = now - lastT; lastT = now;
  ST.tris = R.info.render.triangles; ST.calls = R.info.render.calls; ST.chunks = chunks.size; ST.ms = now - t0;
  if (ST.tris > BUDGET.tris || ST.calls > BUDGET.calls || ST.texMB > BUDGET.texMB) degrade('budget');
  else if (gap > 0 && gap < 250 && s.dt > 0 && !built) { acc += gap; if (++accN >= BUDGET.frames) { if (acc / accN > BUDGET.ms) degrade('slow'); acc = accN = 0; } }
  return !ST.off;
};
})();
