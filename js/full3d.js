// 全 3D 試作：測試網址 ?g3d=full 才開，只有象山，玩家看不到（沒加這個網址參數時這個檔什麼都不做、不下載 three.js）
// 全部是 3D 模型：地形、石階貼原本手繪的石頭路、草地圖；樹幹、石頭是立體的，表面貼手繪圖上的樹皮、石頭筆觸，加描邊和三階色塊明暗；樹冠用一叢一叢手繪的葉子在空間裡堆出來；欄杆是貼手繪木頭圖的圓木；
// 登山客是 3D 模型（描邊＋色塊）；杜鵑、蕨、草叢、小花是幾張手繪圖交叉立著（從哪個角度看都有）。視角固定在登山客後面（Three.js，vendor/three.min.js）。路線資料跟舊畫法同一份（SX.scene.geo），
// 步態和速度照舊由 trail.js 算（hero.ph、hero.stair、hero.mv），這裡只負責畫：走路和爬階梯的節奏不會變
// 不掉幀的規則（BUDGET）：每格的三角形數、送顯示卡的次數、貼圖記憶體都有上限；超過或畫太慢就先縮短看得到的距離，縮到最短還是不行就整個退回舊畫法
(function(){
'use strict';
const SX = window.SX = window.SX || {};
const FULL = /[?&]g3d=full\b/.test(location.search);
// 象山的 3D 登山客：畫面照原本的畫法，只有人換成 3D 模型（F3.hero）。主人 2026-12-23「先用手繪的」（這版模型還有破洞，要重做）：平常關著，只有測試網址 ?hero3d 才開。開關只有這一處，trail.js 只問 F3.heroOn／F3.hero／F3.heroCanvas
// 開著的時候，爬象山才下載 three.js 和模型（libLoad）；關著什麼都不載
const HERO = !FULL && /[?&]hero3d\b/.test(location.search);
const ON = FULL || HERO;
// tris：每格最多幾個三角形；calls：每格最多送顯示卡幾次；texMB：貼圖記憶體上限（石頭路、草地、花草欄杆合圖、筆觸合圖、登山客、表情；主人 2026-12-21 從 8 調到 10）；
// ms：連續 FRAMES 格平均每格超過這麼多毫秒算太慢；far：看得到多遠（公尺），太慢時一級一級縮短
const BUDGET = { tris:120000, calls:40, texMB:10, ms:28, frames:90, far:[120, 85, 60] };
const F3 = SX.full3d = { on:ON, budget:BUDGET, draw:function(){ return false; }, stats:function(){ return ST; } };
const ST = { ready:false, off:false, why:'', level:0, tris:0, calls:0, texMB:0, ms:0, chunks:0 };
// 真實上下坡（畫面照原本的畫法）：trail.js 換到有地形檔的山時叫 F3.loadReal，art/terrain/<id>.route.json 在這裡讀，讀好交給 trail.js（S.realXS）；trail.js 每格都在跑，不自己連線
const realP = {};
// 回傳的 promise 讀好或讀不到都會結束（出發前等它，最多等 6 秒）；讀不到記下來，海拔照舊直線算
F3.loadReal = function(id){ if (!realP[id]) { const fail = function(){ realP[id] = null; if (SX.scene && SX.scene.realFail) SX.scene.realFail(id); };
  realP[id] = Promise.race([fetch('art/terrain/' + id + '.route.json').then(r => r.json()).then(function(j){ if (SX.scene && SX.scene.realXS) SX.scene.realXS(id, j); }), new Promise(function(_, no){ setTimeout(no, 6000); })]).catch(fail); }
  return realP[id] || Promise.resolve(); };
if (!ON) return;

let T = null, R = null, scene = null, cam = null, cv3 = null, G = null, gid = null, MAT = null, GMAT = null, SMAT = null, GGMAT = null, BMAT = null, ATL = null, PT = null, H3 = null;
// 視角：固定在登山客後面（主人 2026-12-06：先把 3D 做好，視角先不要動）。繞著登山客轉的算法留著，只有測試網址加 view=左右,上下 才會轉，玩的時候拖不動
const ORB = { yaw:0, pitch:0 };
{ const v = /[?&]view=(-?[\d.]+)(?:,(-?[\d.]+))?/.exec(location.search); if (v) { ORB.yaw = +v[1]; ORB.pitch = +(v[2] || 0); } }
const TX = {}, TEXPX = 512, WIND = { value:0 };   // 手繪貼圖（Gemini 畫的石頭路、草地）縮成 512 再用；WIND：草擺動的時間
// 真實地形（2026-12-21 主人決定：象山試做真實地形＋第一人稱）：art/terrain/xiangshan.json（路線）、xiangshan-grids.json＋.bin（地形格子），三個都只放本機，都由 art/terrain/build-xiangshan.js 產生。
// 網址加 terrain=old 照舊用程式算的地形；cam=fp 一開始就是第一人稱（畫面左邊的「鏡頭」鈕可以切換）；q=fine／q=lite 指定畫質（不加就自動測）
// 路線照真實的 748 公尺畫（主人 2026-12-21：只在 ?g3d=full 這個網址畫，山的資料不改）；走超過真實長度就停在山頂（步態照舊由 trail.js 算）
const REAL_OFF = /[?&]terrain=old\b/.test(location.search), Q_FORCE = (/[?&]q=(fine|lite)\b/.exec(location.search) || [])[1] || '';
let RT = null, REAL = false, EL = null, HD = null, NR = 0, MIDM = null, FARM = null, MIDV = null, FP = /[?&]cam=fp\b/.test(location.search), fpPitch = 0, fpBtn = null, creditEl = null;
// 畫質分級：開始的 TIER.n 格平均每格超過 TIER.ms 毫秒就用省電（解析度 1 倍、看得到的距離短一級、不畫一片一片的草和描邊）
const TIER = { n:90, ms:24 }; let tier = Q_FORCE, tierAcc = 0, tierN = 0;
let PX = null, PZ = null, chunks = new Map(), sky = null, far = null, hemi = null, sun = null, camYaw = null, camY = null, lastT = 0, acc = 0, accN = 0, upP = 0;
const CH = 16;   // 一塊場景幾段路（約 26 公尺）：一塊合成一個模型，一次送顯示卡
const TAU = Math.PI * 2, clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t, sm = t => t * t * (3 - 2 * t);
let libOn = false;
function libLoad(){ if (libOn) return; libOn = true; const s = document.createElement('script'); s.src = 'vendor/three.min.js'; s.onload = function(){ T = window.THREE; ST.ready = true; loadModel(); if (FULL) loadReal(); }; s.onerror = function(){ quit('nolib'); }; document.head.appendChild(s); }
if (FULL) libLoad();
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
  skyTop:hex('#86c4ee'), skyHor:hex('#ffeec4'), haze:hex('#f6ecc4'), hill:hex('#9fd49a'), white:hex('#ffffff') };
const UP = [0, 1, 0];

// ───────── 幾何：三角形一個一個加（不共用頂點，每一面一個顏色＝低多邊形的平面色塊）─────────
// uvS：有給就帶貼圖座標（照世界上的位置鋪，每 uvS 公尺一張）；two：每一面正反各加一次（單面材質也兩面都看得到）
function Acc(uvS){ this.p = []; this.c = []; this.n = []; this.u = uvS ? [] : null; this.s = uvS || 1; this.uvf = null; this.two = false; this.rv = false; this.hull = null; this.cell = null; }   // cell：這一個形狀的表面貼筆觸合圖的哪一格（沒有貼圖座標算法時，整面取那一格正中間的顏色）   // hull：描邊的外殼加到哪一個（沒給就加在自己身上）
Acc.prototype.uv = function(a, b, c){
  if (!this.u) return; const s = this.s, f = this.uvf;
  if (f) { const x = f(a), y = f(b), z = f(c); this.u.push(x[0], x[1], y[0], y[1], z[0], z[1]); }
  else if (this.cell) { const q = this.cell, mu = (q.u0 + q.u1) / 2, mv = (q.v0 + q.v1) / 2; this.u.push(mu, mv, mu, mv, mu, mv); }
  else this.u.push(a[0] / s, a[2] / s, b[0] / s, b[2] / s, c[0] / s, c[2] / s);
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
// 一根圓木（欄杆的柱子、橫木）：a、b 兩端中心，貼手繪的木頭圖（從正面看就是原圖），每一面照朝光多少深淺；post：柱子（圖直著貼、頂端蓋起來）
Acc.prototype.tube = function(a, b, r, cell, post, n){
  const ax = b[0] - a[0], ay = b[1] - a[1], az = b[2] - a[2], L = Math.hypot(ax, ay, az) || 1, tx = ax / L, ty = ay / L, tz = az / L;
  let px = Math.abs(ty) > 0.9 ? 1 : -tz, py = 0, pz = Math.abs(ty) > 0.9 ? 0 : tx; const pl = Math.hypot(px, pz) || 1; px /= pl; pz /= pl;
  const qx = ty * pz - tz * py, qy = tz * px - tx * pz, qz = tx * py - ty * px, du = cell.u1 - cell.u0, dv = cell.v1 - cell.v0, P = this.p, U = this.u;
  const pt = (e, an) => { const c = Math.cos(an), s = Math.sin(an); return [e[0] + (c * px + s * qx) * r, e[1] + (c * py + s * qy) * r, e[2] + (c * pz + s * qz) * r]; };
  const uv = (an, end) => { const w = 0.5 - 0.34 * Math.cos(an); return post ? [cell.u0 + du * w, cell.v0 + dv * (0.06 + 0.88 * end)] : [cell.u0 + du * (0.04 + 0.92 * end), cell.v0 + dv * w]; };
  const tri = (p0, p1, p2, u0, u1, u2, k) => { P.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]); U.push(u0[0], u0[1], u1[0], u1[1], u2[0], u2[1]); for (let j = 0; j < 3; j++) { this.c.push(k, k, k); this.n.push(0, 1, 0); } };
  for (let k = 0; k < n; k++) { const a0 = k / n * TAU, a1 = (k + 1) / n * TAU, am = (a0 + a1) / 2, nx = Math.cos(am) * px + Math.sin(am) * qx, ny = Math.cos(am) * py + Math.sin(am) * qy, nz = Math.cos(am) * pz + Math.sin(am) * qz;
    const sh = clamp(0.86 + 0.3 * (nx * 0.5 + ny * 0.75 - nz * 0.3), 0.62, 1.12), A0 = pt(a, a0), A1 = pt(a, a1), B0 = pt(b, a0), B1 = pt(b, a1);
    tri(A0, A1, B1, uv(a0, 0), uv(a1, 0), uv(a1, 1), sh); tri(A0, B1, B0, uv(a0, 0), uv(a1, 1), uv(a0, 1), sh);
    if (post) tri(b, B0, B1, uv(Math.PI / 2, 0.95), uv(a0, 0.97), uv(a1, 0.97), 1.08); }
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
  // 筆觸貼圖：繞一圈來回貼（接縫不斷）、上下照高度
  const q = this.cell, kf = this.uvf; if (this.u && q) this.uvf = p => { const a = Math.atan2((p[2] - cz) / rz, (p[0] - cx) / rx) / Math.PI, tu = Math.abs(((a % 2) + 2) % 2 - 1), tv = clamp(0.5 + 0.45 * (p[1] - cy) / ry, 0, 1); return [lerp(q.u0, q.u1, tu), lerp(q.v0, q.v1, tv)]; };
  for (const t of I.f) this.tri3(V[t[0]], V[t[1]], V[t[2]], Q[t[0]], Q[t[1]], Q[t[2]], I.v[t[0]], I.v[t[1]], I.v[t[2]]);
  this.uvf = kf;
  if (!ol) return;
  const W = V.map((v, k) => [v[0] + I.v[k][0] * ol, v[1] + I.v[k][1] * ol, v[2] + I.v[k][2] * ol]), N = I.v.map(p => [-p[0], -p[1], -p[2]]);
  const H = this.hull || this, hc = H.cell; H.cell = PT.c.plain; for (const t of I.f) H.tri3(W[t[0]], W[t[1]], W[t[2]], C.ink, C.ink, C.ink, N[t[0]], N[t[1]], N[t[2]]); H.cell = hc;
};
// 圓滑的柱子（樹幹、欄杆柱）
Acc.prototype.scyl = function(cx, y0, cz, r0, r1, h, n, col, colT, ol){
  for (let pass = 0; pass < (ol ? 2 : 1); pass++) { const w = pass ? ol : 0, sg = pass ? -1 : 1, c0c = pass ? C.ink : col, c1c = pass ? C.ink : colT;
    for (let k = 0; k < n; k++) { const a0 = k / n * TAU, a1 = (k + 1) / n * TAU, c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1), n0 = [c0 * sg, 0, s0 * sg], n1 = [c1 * sg, 0, s1 * sg];
      const a = [cx + c0 * (r0 + w), y0, cz + s0 * (r0 + w)], b = [cx + c1 * (r0 + w), y0, cz + s1 * (r0 + w)], c = [cx + c1 * (r1 + w), y0 + h, cz + s1 * (r1 + w)], d = [cx + c0 * (r1 + w), y0 + h, cz + s0 * (r1 + w)];
      const H = pass ? this.hull || this : this, hc = H.cell, kf = H.uvf, q = pass ? PT.c.plain : this.cell; H.cell = q; H.uvf = null;
      if (H.u && q && !pass) H.uvf = p => { const an = Math.atan2(p[2] - cz, p[0] - cx) / Math.PI, tu = Math.abs(((an % 2) + 2) % 2 - 1); return [lerp(q.u0, q.u1, tu), lerp(q.v0, q.v1, clamp((p[1] - y0) / h, 0, 1))]; };
      H.tri3(a, b, c, c0c, c0c, c1c, n0, n1, n1); H.tri3(a, c, d, c0c, c1c, c1c, n0, n1, n0); H.cell = hc; H.uvf = kf; } }
};
Acc.prototype.blob = function(cx, cy, cz, rx, ry, rz, col, colL, rnd, jit){
  const V = ICO.v.map((p, k) => { const j = 1 + (rnd(k) - 0.5) * jit; return [cx + p[0] * rx * j, cy + p[1] * ry * j, cz + p[2] * rz * j]; });
  for (let k = 0; k < 20; k++) { const f = ICO.f[k], up = (ICO.v[f[0]][1] + ICO.v[f[1]][1] + ICO.v[f[2]][1]) / 3; this.tri(V[f[0]], V[f[1]], V[f[2]], mix(col, colL, clamp(0.5 + up * 0.9 + (rnd(k + 20) - 0.5) * 0.3, 0, 1))); }
};

// ───────── 路線：每段中心在世界上的位置（照每段的方向一段一段接起來）─────────
function buildPath(){
  if (REAL) { realPath(); return; }
  const n = G.N + 2; PX = new Float32Array(n + 1); PZ = new Float32Array(n + 1);
  for (let i = 0; i < n; i++) { const h = G.head[Math.min(i, G.N + 1)]; PX[i + 1] = PX[i] + Math.sin(h) * G.SEG; PZ[i + 1] = PZ[i] - Math.cos(h) * G.SEG; }
}
function eAt(i){ return REAL ? EL[clamp(i, 0, G.N + 1)] : i <= 0 ? 0 : G.elev[Math.min(i, G.N + 1)]; }
function hAt(i){ return (REAL ? HD : G.head)[clamp(i, 0, G.N + 1)]; }
function at(d){ const x = clamp(d / G.SEG, 0, G.N + 1), i = Math.floor(x), f = x - i; return { x:lerp(PX[i], PX[i + 1], f), z:lerp(PZ[i], PZ[i + 1], f), h:lerp(hAt(i), hAt(i + 1), f), i, f }; }
function stair(i){ return i >= 0 && i <= (REAL ? NR - 1 : G.N) && G.stepF[i] === 1 && eAt(i + 1) - eAt(i) > 0; }
// 登山客腳下的高度：階梯上腳踩住不動、後腳離開才升上去（跟舊畫法同一個 stairLift）
function heroY(d, rest){
  const p = at(d);
  return G.stairLift(eAt(p.i), eAt(p.i + 1), stair(p.i), p.f, rest);
}

// ───────── 真實地形 ─────────
function loadReal(){
  if (REAL_OFF) return;
  // 這三個檔只放本機：試玩站、正式版都沒有，讀不到就不畫真實地形（照原本的 3D 地形），不報錯
  const ok = r => { if (!r.ok) throw new Error(r.status); return r; };
  Promise.all([fetch('art/terrain/xiangshan.json').then(ok).then(r => r.json()), fetch('art/terrain/xiangshan-grids.json').then(ok).then(r => r.json()), fetch('art/terrain/xiangshan.bin').then(ok).then(r => r.arrayBuffer())]).then(function(v){
    const m = v[0], gj = v[1], b = v[2], g = {};
    if (!gj || !gj.grids || !gj.grids.mid || !gj.grids.side || !gj.grids.far || !gj.grids.lc) return;
    m.grids = gj.grids;
    for (const k in m.grids) { const q = m.grids[k]; g[k] = Object.assign({ a:q.type === 'u8' ? new Uint8Array(b, q.off, q.nx * q.nz) : new Int16Array(b, q.off, q.nx * q.nz) }, q); }
    RT = { m, g, h0:m.route[0][2] }; gid = null;   // 下一格重蓋場景
  }).catch(function(){});
}
// 格子上 (x, z) 的海拔（離步道入口的高度，公尺），雙線性內插；格子外面回 null
function gH(g, x, z){
  const u = (x - g.x0) / g.step, v = (z - g.z0) / g.step, i = Math.floor(u), j = Math.floor(v); if (i < 0 || j < 0 || i >= g.nx - 1 || j >= g.nz - 1) return null;
  const fu = u - i, fv = v - j, a = g.a, n = g.nx, k = g.scale;
  return ((a[j * n + i] * (1 - fu) + a[j * n + i + 1] * fu) * (1 - fv) + (a[j * n + n + i] * (1 - fu) + a[j * n + n + i + 1] * fu) * fv) * k - RT.h0;
}
function rH(x, z){ const a = gH(RT.g.side, x, z); if (a != null) return a; const b = gH(RT.g.mid, x, z); return b != null ? b : (gH(RT.g.far, x, z) || 0); }
function lcAt(x, z){ const g = RT.g.lc, i = Math.round((x - g.x0) / g.step), j = Math.round((z - g.z0) / g.step); return i < 0 || j < 0 || i >= g.nx || j >= g.nz ? 10 : g.a[j * g.nx + i]; }
const LCW = { 10:1, 20:0.6, 30:0.25, 40:0.2, 50:0.08, 60:0, 80:0, 90:0.3, 95:0.8, 100:0.2 };   // 地面種類 → 樹木多寡（WorldCover：樹、灌木、草地、農地、建物、裸地、水…）
// 每段中心照真實路線（每 1 公尺一點）內插；方向取前後 6 公尺；高度是沿路平均過的真實海拔
function realPath(){
  const n = G.N + 2, r = RT.m.route, len = RT.m.len, P = s => { s = clamp(s, 0, len); const k = Math.min(Math.floor(s), len - 1), f = s - k, a = r[k], b = r[k + 1]; return [lerp(a[0], b[0], f), lerp(a[1], b[1], f), lerp(a[2], b[2], f) - RT.h0]; };
  PX = new Float32Array(n + 1); PZ = new Float32Array(n + 1); EL = new Float32Array(n + 1); HD = new Float32Array(n + 1); NR = Math.floor(len / G.SEG);
  for (let i = 0; i <= n; i++) { const s = Math.min(i * G.SEG, len), p = P(s), a = P(s - 6), b = P(s + 6); PX[i] = p[0]; PZ[i] = p[1]; EL[i] = p[2]; HD[i] = Math.atan2(b[0] - a[0], -(b[1] - a[1]));
    if (i) HD[i] = HD[i - 1] + (HD[i] - HD[i - 1] - TAU * Math.round((HD[i] - HD[i - 1]) / TAU)); }   // 方向接起來，不會從 +π 跳到 -π
}
// 步道兩側的地形（離路中心 d 公尺，回傳比路面高多少）。20 公尺的格子會把步道壓平，所以 8 公尺以內照兩側 18 公尺處量到的橫坡推算：
// 上坡那側是切出來的邊坡、下坡那側往下掉，加一點細的起伏；8～20 公尺慢慢換成真實地形（5 公尺格子）
// 步道旁邊的山最多比路面高多少（離路 d 公尺）：坡度約 17°，120 公尺外慢慢放開，250 公尺外照真實地形。真實的象山步道兩旁比這陡，壓低是為了鏡頭留得到天空
function upCap(d){ return 0.3 * d + 0.3 + 1e4 * sm(clamp((d - 120) / 130, 0, 1)); }
function TH(i, side, d){
  if (!REAL) return G.terrH(i, side, d);
  i = clamp(i, 0, G.N + 1); const rw = G.rwAt(i); if (d <= rw) return 0;
  const h = HD[i], rx = Math.cos(h), rz = Math.sin(h), x = PX[i], z = PZ[i], e = EL[i], de = d - rw;
  const gl = (rH(x + rx * 18, z + rz * 18) - rH(x - rx * 18, z - rz * 18)) / 36, up = side * gl;
  const near = clamp(up, -0.5, 0.28) * de * 0.7 + (up > 0 ? 0.22 : -0.08) * Math.min(1, de / 0.6) + 0.12 * Math.sin(x * 0.71 + z * 0.43 + side * 1.7) * Math.min(1, de / 2);
  const raw = rH(x + rx * side * d, z + rz * side * d) - e, soft = Math.max(-0.8 * de - 0.3, Math.min(raw, upCap(de)));   // 上坡那側壓在 upCap 底下（鏡頭看得到天空和遠山），下坡最多約 39°
  return lerp(near, soft, sm(clamp((d - 6) / 14, 0, 1)));
}
// 這一段兩側的樹木多寡（照地面種類）和最陡的坡度（公尺／公尺）
function lcW(i){ const h = HD[i], rx = Math.cos(h), rz = Math.sin(h); let s = 0; for (const d of [-20, -8, 8, 20]) s += LCW[lcAt(PX[i] + rx * d, PZ[i] + rz * d)] || 0; return s / 4; }
function slopeAt(i, side){ const h = HD[i], rx = Math.cos(h), rz = Math.sin(h), x = PX[i] + rx * side * 10, z = PZ[i] + rz * side * 10; return Math.hypot(rH(x + 5, z) - rH(x - 5, z), rH(x, z + 5) - rH(x, z - 5)) / 10; }
// 中景地面（20 公尺格子）和遠山（200 公尺格子）：照地面種類上色，霧照距離蓋上去。中景離路 44 公尺內、場景塊有蓋到的地方每格往下壓（被細的地面蓋住，不會兩層打架）
function gridMesh(g, yOf, colOf){
  const nx = g.nx, nz = g.nz, pos = new Float32Array(nx * nz * 3), col = new Float32Array(nx * nz * 3), idx = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i, x = g.x0 + i * g.step, z = g.z0 + j * g.step, c = colOf(x, z, k); pos[k * 3] = x; pos[k * 3 + 1] = yOf(x, z, k); pos[k * 3 + 2] = z; col[k * 3] = c[0]; col[k * 3 + 1] = c[1]; col[k * 3 + 2] = c[2]; }
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i; idx.push(a, a + nx, a + 1, a + 1, a + nx, a + nx + 1); }
  const geo = new T.BufferGeometry(); geo.setIndex(idx); geo.setAttribute('position', new T.BufferAttribute(pos, 3)); geo.setAttribute('color', new T.BufferAttribute(col, 3)); geo.computeVertexNormals();
  const m = new T.Mesh(geo, new T.MeshLambertMaterial({ vertexColors:true })); m.frustumCulled = false; return m;
}
const LCC = { 10:hex('#4f8f45'), 20:hex('#6da152'), 30:hex('#8dc063'), 40:hex('#9cbf6a'), 50:hex('#b9b4a6'), 60:hex('#c9b38c'), 80:hex('#7fa7b5') };
function buildTerrain(){
  const md = RT.g.mid, r = RT.m.route, n = md.nx * md.nz; MIDV = { base:new Float32Array(n), dv:new Float32Array(n), sv:new Float32Array(n), s0:-1, s1:-1 };
  MIDM = gridMesh(md, (x, z, k) => { let bd = 1e9, bs = 0; for (let q = 0; q < r.length; q += 3) { const d = Math.hypot(r[q][0] - x, r[q][1] - z); if (d < bd) { bd = d; bs = q; } } MIDV.dv[k] = bd; MIDV.sv[k] = bs; const er = r[bs][2] - RT.h0, raw = md.a[k] * md.scale - RT.h0; return (MIDV.base[k] = Math.min(raw, er + upCap(bd))); },
    (x, z) => { const c = LCC[lcAt(x, z)] || LCC[10], v = 0.9 + 0.2 * G.Hh(Math.round(x * 0.37 + z * 0.73), 3100); return shade(c, v); });
  const fg = RT.g.far, inMid = (x, z) => x > md.x0 + 40 && z > md.z0 + 40 && x < md.x0 + (md.nx - 1) * md.step - 40 && z < md.z0 + (md.nz - 1) * md.step - 40;
  FARM = gridMesh(fg, (x, z, k) => fg.a[k] - RT.h0 - (inMid(x, z) ? 12 : 0), (x, z, k) => { const h = fg.a[k]; return h < 25 ? shade(LCC[50], 0.95) : mix(LCC[10], C.hill, clamp((h - 25) / 500, 0, 0.5)); });
  scene.add(MIDM, FARM);
}
// 中景地面在場景塊蓋到的那一段往下壓
function midSink(s0, s1){
  if (!MIDM || (s0 === MIDV.s0 && s1 === MIDV.s1)) return; MIDV.s0 = s0; MIDV.s1 = s1;
  const p = MIDM.geometry.attributes.position; for (let k = 0; k < MIDV.base.length; k++) p.array[k * 3 + 1] = MIDV.base[k] - (MIDV.dv[k] < 44 && MIDV.sv[k] >= s0 && MIDV.sv[k] <= s1 ? 4 : 0);
  p.needsUpdate = true;
}
// ───────── 一塊場景：地形、路、石階、欄杆、樹、灌木、石頭合成一個模型 ─────────
const SIDE = [0.18, 0.7, 1.6, 3, 5, 8, 12, 18, 26, 38];   // 路緣外每一圈離路緣多遠（公尺）
const GRASS = { n:50, far:34, reach:7.5 };   // 草：每段每邊幾叢、離鏡頭多遠以內才畫、離路緣多遠以內才長
// 草地貼圖上再蓋一層淡淡的深淺（照位置慢慢變），越遠越亮一點
function gcol(p, k){ const n = clamp(0.5 + 0.28 * Math.sin(p[0] * 0.33 + p[2] * 0.19) + 0.22 * Math.sin(p[2] * 0.47 - p[0] * 0.11 + 1.7), 0, 1); return mix(mix([0.86, 0.95, 0.84], [1.12, 1.14, 0.98], n), [1.12, 1.2, 1.0], clamp((k - 4) / 6, 0, 1) * 0.6); }
const TINT = { tread:[1.3, 1.24, 1.08], riser:[0.6, 0.54, 0.45], soil:[0.8, 0.62, 0.42], rock:[0.78, 0.7, 0.58] };
// 一塊場景六個模型：石頭路（貼 ground_stone）、草地（貼 ground_grass）、樹和石頭（立體，貼筆觸）、它們的描邊、欄杆圓木和交叉立著的手繪花草、一片一片的草。描邊和草只有靠近鏡頭的幾塊才畫
function buildChunk(ci){
  const SA = new Acc(2.4), GG = new Acc(4.2), BB = new Acc(1), A = new Acc(1), HA = new Acc(1), GA = new Acc(), i0 = ci * CH, AC = ATL.c, PC = PT.c, i1 = Math.min(REAL ? NR : G.N, i0 + CH);
  const rnd = (i, k) => G.Hh(i, 2000 + k);
  // 一排點：路中心、路面兩個點、路緣外一圈一圈。彎道內側離路太遠的點收在轉彎的圓心前（不然地面會摺到自己）
  function row(i, f, hr){
    const x = lerp(PX[i], PX[i + 1], f), z = lerp(PZ[i], PZ[i + 1], f), h = lerp(hAt(i), hAt(i + 1), f), rx = Math.cos(h), rz = Math.sin(h), rw = lerp(G.rwAt(i), G.rwAt(i + 1), f);
    const ht = lerp(eAt(i), eAt(i + 1), f), kq = (hAt(i + 1) - hAt(i)) / G.SEG, out = [];
    for (let side = -1; side <= 1; side += 2) {
      const lim = side * kq > 0.01 ? 0.8 / Math.abs(kq) : 1e9, L = [];
      L.push([x + rx * side * rw * 0.34, hr, z + rz * side * rw * 0.34], [x + rx * side * rw * 0.7, hr, z + rz * side * rw * 0.7], [x + rx * side * rw, hr, z + rz * side * rw]);
      for (let k = 0; k < SIDE.length; k++) { const d = Math.min(rw + SIDE[k], lim), y = ht + lerp(TH(i, side, d), TH(Math.min(i + 1, G.N), side, d), f); L.push([x + rx * side * d, y, z + rz * side * d]); }
      out.push(L);
    }
    return { c:[x, hr, z], L:out[0], Rr:out[1], i, f };
  }
  GG.uvf = REAL ? p => [(p[0] * 0.83 + p[2] * 0.56 + p[1] * 0.6) / 5.5, (p[2] * 0.83 - p[0] * 0.56 + p[1] * 0.8) / 5.5] : p => [(p[0] * 0.83 + p[2] * 0.56) / 5.5, (p[2] * 0.83 - p[0] * 0.56) / 5.5];   // 真實地形：高度也算進去，坡上的草不會被拉長（舊地形照舊）   // 草地貼圖斜著鋪（圖上一排一排的花草不會剛好跟視線平行、看起來一條一條）
  const wallUV = p => [(p[0] * 0.83 + p[2] * 0.56 + p[1] * 0.5) / 4, (p[2] * 0.83 - p[0] * 0.56 + p[1]) / 4];
  const grassK = (P, Q) => { for (let k = 3; k < P.length - 1; k++) {
    const a = P[k], b = P[k + 1], st = Math.abs(b[1] - a[1]) / (Math.hypot(b[0] - a[0], b[2] - a[2]) || 1);
    if (REAL && st > 0.8) { const w = shade(TINT.rock, 0.9 + 0.2 * rnd(Math.round(a[0] * 3 + a[2] * 7), 90)); SA.uvf = wallUV; SA.quadC(a, b, Q[k + 1], Q[k], w, w, w, w); SA.uvf = null; }   // 坡度超過約 39°：岩壁
    else GG.quadC(a, b, Q[k + 1], Q[k], gcol(a, k), gcol(b, k + 1), gcol(Q[k + 1], k + 1), gcol(Q[k], k)); } };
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
  A.hull = HA; HA.cell = PC.plain;
  // 欄杆：柱子每兩段一根、扶手和中間橫木接到下一根柱子（位置照舊畫法 railOn）。柱子、橫木都是真的圓木，貼手繪的木頭圖
  const postAt = (i, side) => { const d = G.rwAt(i) + 0.12, h = hAt(i); return [PX[i] + Math.cos(h) * side * d, eAt(i) + TH(i, side, d), PZ[i] + Math.sin(h) * side * d]; };
  const post = a => BB.tube([a[0], a[1] - 0.08, a[2]], [a[0], a[1] + 1.22, a[2]], 0.085, AC.rail_post, true, 8);
  const up = (a, y) => [a[0], a[1] + y, a[2]];
  for (let i = i0; i < i1; i++) {
    if (!G.railOn(i)) continue;
    const half = i & 1, isPost = !G.railOn(i - 1) || !half, sp = !half && G.railOn(i + 1) ? 2 : 1;
    for (let side = -1; side <= 1; side += 2) {
      if (isPost) { const a = postAt(i, side), b = postAt(i + sp, side); BB.tube(up(a, 1.02), up(b, 1.02), 0.055, AC.rail_bar, false, 6); BB.tube(up(a, 0.55), up(b, 0.55), 0.045, AC.rail_bar, false, 6); post(a); }
      if (!G.railOn(i + 1)) post(postAt(i + 1, side));
    }
  }
  // 植物、石頭：每段每邊照固定的亂數擺（每次蓋出來都一樣）。彎道內側離圓心太近的不擺
  const Z0 = [0, 0, 0], BT = [[1.0, 0.95, 0.88], [1.4, 1.32, 1.2]], RT = [[0.78, 0.78, 0.76], [1.2, 1.2, 1.14]];
  for (let i = i0; i < i1; i++) {
    const wl = REAL ? lcW(i) : G.wallAt(i), h = hAt(i), rx = Math.cos(h), rz = Math.sin(h), kq = (hAt(i + 1) - hAt(i)) / G.SEG, rw = G.rwAt(i), end = G.endK(i) > 0.5;
    for (let side = -1; side <= 1; side += 2) {
      const lim = side * kq > 0.01 ? 0.7 / Math.abs(kq) : 1e9, sk = side < 0 ? 0 : 500;
      const pos = (f, d) => [lerp(PX[i], PX[i + 1], f) + rx * side * d, lerp(eAt(i), eAt(i + 1), f) + TH(i, side, d), lerp(PZ[i], PZ[i + 1], f) + rz * side * d];
      const put = (k, d) => d > lim ? null : pos(rnd(i, sk + k), d);
      const rr = k => q => rnd(i * 31 + q, sk + k);
      // 手繪的花草：n 張同一張圖交叉立著（從哪個角度看都有）。id：哪張圖；hm：多高（公尺）
      const stand = (p, id, hm, k, n) => { const c = AC[id], w = hm * c.asp / 2, t = 0.92 + 0.14 * rnd(i, sk + k), y = p[1] - 0.06, a0 = rnd(i, sk + k + 1) * 3;
        for (let j = 0; j < n; j++) { const an = a0 + j * Math.PI / n, dx = Math.cos(an) * w, dz = Math.sin(an) * w; BB.card([p[0] - dx, y, p[2] - dz], [p[0] + dx, y, p[2] + dz], [p[0] + dx, y + hm, p[2] + dz], [p[0] - dx, y + hm, p[2] - dz], c, [t, t, t], j & 1); } };
      // 草：一叢三片，靠路邊最密；葉尖亮、根部暗。葉尖會隨風擺（法線的直向那一格當「擺多少」：根部 0、葉尖 1）
      for (let q = 0; q < GRASS.n; q++) {
        const r1 = rnd(i * 7 + q, sk + 100), r2 = rnd(i * 7 + q, sk + 101), r3 = rnd(i * 7 + q, sk + 102), d = rw + 0.22 + Math.pow(r1, 1.7) * GRASS.reach; if (d > lim) continue;
        const p = pos(r2, d), hh = 0.2 + 0.28 * r3, tip = mix(C.gTip, C.gTipY, rnd(i * 7 + q, sk + 103)), base = C.gBase, an = r3 * 40;
        for (let b = 0; b < 3; b++) { const a = an + b * 2.1, w = 0.045, lx = Math.cos(a) * hh * 0.45, lz = Math.sin(a) * hh * 0.45, bx = Math.cos(a + 1.57) * w, bz = Math.sin(a + 1.57) * w, ox = Math.cos(a) * 0.05, oz = Math.sin(a) * 0.05;
          GA.tri3([p[0] + ox - bx, p[1] - 0.02, p[2] + oz - bz], [p[0] + ox + bx, p[1] - 0.02, p[2] + oz + bz], [p[0] + ox + lx, p[1] + hh * (0.8 + 0.2 * b), p[2] + oz + lz], base, base, tip, Z0, Z0, UP); }
      }
      if (end) continue;
      for (let q = 0; q < 3; q++) {   // 路邊的草叢、蕨、小花
        if (rnd(i, sk + 10 + q) > 0.7) continue;
        const p = put(12 + q, rw + 0.3 + rnd(i, sk + 14 + q) * 1.8); if (!p) continue; const ty = rnd(i, sk + 16 + q), s = 0.8 + 0.4 * rnd(i, sk + 17 + q);
        if (ty < 0.45) stand(p, 'grass_tuft', 0.55 * s, 18 + q * 2, 2); else if (ty < 0.78) stand(p, 'fern', 0.75 * s, 18 + q * 2, 2); else stand(p, 'flowers', 0.5 * s, 18 + q * 2, 2);
      }
      for (let q = 0; q < 2; q++) {   // 杜鵑（三張交叉）、長苔的石頭（立體）
        const steep = REAL && slopeAt(i, side) > 0.7;   // 35 度以上：多放石頭（真實地形的礫石、岩壁推算）
        if (rnd(i, sk + 20 + q) > 0.3 * wl + 0.1 + (steep ? 0.4 : 0)) continue;
        const p = put(22 + q, rw + 1.2 + rnd(i, sk + 24 + q) * 6); if (!p) continue; const s = 0.8 + 0.5 * rnd(i, sk + 26 + q);
        if (rnd(i, sk + 28 + q) < (steep ? 0.85 : 0.35)) { A.cell = PC.rock; A.sblob(p[0], p[1] + s * 0.28, p[2], s * 0.62, s * 0.45, s * 0.55, RT[0], RT[1], rr(30 + q), 0.3, true, 0.03); }
        else stand(p, 'bush_rhodo', 1.5 * s, 30 + q * 2, 3);
      }
      // 樹：樹幹是立體的（貼樹皮筆觸），樹冠用一叢一叢手繪的葉子在空間裡堆出來（每叢兩張交叉，前後左右都有厚度）：
      // 闊葉樹的葉叢排在一顆橢圓球面上，朝太陽那邊用亮的葉子、背光用暗的；松樹一層一層往外伸的枝葉，越上面越短
      for (let q = 0; q < 4; q++) {
        if (rnd(i, sk + 40 + q) > wl * (q ? 0.4 : 0.3)) continue;
        const td = q ? 7 + rnd(i, sk + 44 + q) * 26 : 3 + rnd(i, sk + 44) * 4, p = put(50 + q, rw + td); if (!p) continue;
        const s = 0.8 + 0.5 * rnd(i, sk + 46 + q), hi = q === 0, ol = hi ? 0.04 : 0, R0 = rr(52 + q), sd = rnd(i, sk + 47 + q) * 6;
        const tuft = (x, y, z, cs, cell, t) => { for (let j = 0; j < 2; j++) { const an = sd + j * 1.5708 + x, dx = Math.cos(an) * cs / 2, dz = Math.sin(an) * cs / 2; BB.card([x - dx, y - cs / 2, z - dz], [x + dx, y - cs / 2, z + dz], [x + dx, y + cs / 2, z + dz], [x - dx, y + cs / 2, z - dz], cell, [t, t, t], j === 1); } };
        if (rnd(i, sk + 49 + q) < 0.38) {
          const H = 8.2 * s; A.cell = PC.bark; A.scyl(p[0], p[1] - 0.2, p[2], 0.3 * s, 0.05 * s, H, hi ? 8 : 5, BT[0], BT[1], ol);
          for (let l = 0; l < 9; l++) { const t = l / 8, y = p[1] + (2.3 + t * 5.5) * s, L = lerp(2.7, 0.75, t) * s, hh = L * 0.42;
            for (let j = 0; j < 5; j++) { const an = sd + l * 1.3 + j * TAU / 5, dx = Math.cos(an), dz = Math.sin(an), lit = dx * 0.5 + dz * 0.17 > 0, c = lit ? AC.bough : AC.boughD, dr = L * 0.16, k = 0.9 + 0.12 * R0(l * 5 + j);
              BB.card([p[0], y - hh / 2, p[2]], [p[0] + dx * L, y - hh / 2 - dr, p[2] + dz * L], [p[0] + dx * L, y + hh / 2 - dr, p[2] + dz * L], [p[0], y + hh / 2, p[2]], c, [k, k, k], !lit); } }
          tuft(p[0], p[1] + H - 0.2 * s, p[2], 1.1 * s, AC.leafD, 0.9);
        } else {
          const th = (3 + rnd(i, sk + 48 + q)) * s, cy = p[1] + th + 1.3 * s, Rx = 2.5 * s, Ry = 1.8 * s, n = 20;
          A.cell = PC.bark; A.scyl(p[0], p[1] - 0.2, p[2], 0.34 * s, 0.16 * s, th + 1.2 * s, hi ? 8 : 5, BT[0], BT[1], ol); A.scyl(p[0], p[1] - 0.25, p[2], 0.55 * s, 0.32 * s, 0.5 * s, hi ? 8 : 5, BT[0], BT[0], ol);
          A.cell = PC.plain; A.sblob(p[0], cy, p[2], Rx * 0.72, Ry * 0.72, Rx * 0.72, C.leaf, C.leaf3, R0, 0.1, false);   // 樹冠中間墊一團深綠（葉叢之間不會看穿）
          for (let j = 0; j < n; j++) { const ny = 1 - (j + 0.5) / n * 1.5, r = Math.sqrt(Math.max(0, 1 - ny * ny)), an = sd + j * 2.4, nx = Math.cos(an) * r, nz = Math.sin(an) * r, k = 0.86 + 0.26 * R0(80 + j);
            const lit = nx * 0.51 + ny * 0.85 + nz * 0.17, cell = lit > 0.3 ? AC.leafL : lit > -0.25 ? AC.leafM : AC.leafD;
            tuft(p[0] + nx * Rx * k, cy + ny * Ry * k, p[2] + nz * Rx * k, (1.9 + 0.7 * R0(100 + j)) * s, cell, 1.04 + 0.14 * R0(120 + j)); }
        }
      }
    }
  }
  const m = SA.mesh(SMAT); m.updateMatrix();
  const add = (acc, mat) => { if (!acc.p.length) return null; const g = acc.mesh(mat); g.updateMatrix(); m.add(g); return g; };
  add(GG, GGMAT); add(BB, BMAT); add(A, MAT); m.userData.near = [add(GA, GMAT), add(HA, MAT)];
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

// ───────── 登山客：一體成形的身體（照遊戲人物的做法：身體、手、腳各是一條連續的表面，關節彎的時候面跟著彎、不會露出接縫；描邊只描整個人的外輪廓）─────────
// 一串一串的環：每個環是繞骨頭一圈的點，相鄰的環接成面。每格照骨架的角度重算每個環的位置（走路、爬階梯的擺動照 hero.ph，節奏不變）
function Loft(n, chains){
  this.n = n; this.off = []; let tot = 0; for (const c of chains) { this.off.push(tot); tot += c; }
  const nv = tot * (n + 1), idx = []; this.pos = new Float32Array(nv * 3); this.nor = new Float32Array(nv * 3); this.col = new Float32Array(nv * 3); this.uv = new Float32Array(nv * 2);
  chains.forEach((c, ci) => { for (let k = 0; k < c - 1; k++) for (let j = 0; j < n; j++) { const a = (this.off[ci] + k) * (n + 1) + j, b = a + 1, d = a + n + 1; idx.push(a, b, d, b, d + 1, d); } });
  const g = this.geo = new T.BufferGeometry(); g.setIndex(idx);
  g.setAttribute('position', this.pa = new T.BufferAttribute(this.pos, 3)); g.setAttribute('normal', this.na = new T.BufferAttribute(this.nor, 3)); g.setAttribute('color', new T.BufferAttribute(this.col, 3)); g.setAttribute('uv', new T.BufferAttribute(this.uv, 2));
}
// 一個環：中心、骨頭的方向、左右半徑、前後半徑
Loft.prototype.ring = function(ci, k, cx, cy, cz, tx, ty, tz, rx, rz){
  const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
  let xx = 1 - tx * tx, xy = -tx * ty, xz = -tx * tz; const xl = Math.hypot(xx, xy, xz) || 1; xx /= xl; xy /= xl; xz /= xl;
  const zx = ty * xz - tz * xy, zy = tz * xx - tx * xz, zz = tx * xy - ty * xx, n = this.n, P = this.pos, N = this.nor; let i = (this.off[ci] + k) * (n + 1) * 3;
  for (let j = 0; j <= n; j++, i += 3) { const a = j / n * TAU, c = Math.cos(a), s = Math.sin(a);
    P[i] = cx + xx * c * rx + zx * s * rz; P[i + 1] = cy + xy * c * rx + zy * s * rz; P[i + 2] = cz + xz * c * rx + zz * s * rz;
    let nx = xx * c * rz + zx * s * rx, ny = xy * c * rz + zy * s * rx, nz = xz * c * rz + zz * s * rx; const nl = Math.hypot(nx, ny, nz) || 1; N[i] = nx / nl; N[i + 1] = ny / nl; N[i + 2] = nz / nl; }
};
// 一個環的顏色；cell：貼筆觸合圖的哪一格（格子布繞一圈來回貼，v：沿著骨頭貼到哪）
Loft.prototype.paint = function(ci, k, col, cell, v){
  const n = this.n, q = cell || PT.c.plain; let i = (this.off[ci] + k) * (n + 1);
  for (let j = 0; j <= n; j++, i++) { this.col[i * 3] = col[0]; this.col[i * 3 + 1] = col[1]; this.col[i * 3 + 2] = col[2];
    const tu = cell ? Math.abs(((j / n * 4) % 2) - 1) : 0.5, tv = cell ? ((v % 1) + 1) % 1 : 0.5; this.uv[i * 2] = lerp(q.u0, q.u1, tu); this.uv[i * 2 + 1] = lerp(q.v0, q.v1, cell ? Math.abs(tv * 2 - 1) : 0.5); }
};
// 身體各段的環。軀幹：[離腰多高, 左右半徑, 前後半徑, 顏色, 貼不貼格子]；手腳：[哪一段（1 上段、0 關節、2 下段）, 沿著骨頭多遠, 左右半徑, 前後半徑, 顏色, 貼不貼格子]
const HK = { glb:'art/hiker3d.glb', tall:1.74, inkW:0.009, py:0.9, hipX:0.1, hipY:0.88, L1:0.43, L2:0.38, shX:0.215, shY:0.5, A1:0.27 };
function buildHiker(){
  // 配色照手繪的登山客：卡其寬邊帽、紅黑格子襯衫、綠背包（扣帶、水壺、鋼杯）、橘色睡墊、卡其工作褲、棕色登山靴
  const K = { hat:hex('#d9c08a'), hatD:hex('#a98f5c'), band:hex('#6b4a30'), skin:hex('#e8b98f'), hair:hex('#4a3122'), shirtD:hex('#7a2420'), W:[1, 1, 1],
    pack:hex('#6f8048'), packD:hex('#4f5f34'), packL:hex('#8c9a5a'), strap:hex('#3f4a2a'), buckle:hex('#c9b27a'), roll:hex('#ee8a3a'), rollD:hex('#c0652a'), rollL:hex('#f6b070'),
    bottle:hex('#5f8fc0'), bottleL:hex('#cfe2f2'), cup:hex('#dadde2'), cupD:hex('#8f959c'), pant:hex('#c9ad74'), pantD:hex('#a88c58'), belt:hex('#5f3820'), boot:hex('#8a5230'), bootL:hex('#a96a40'),
    pole:hex('#9a9aa2'), white:hex('#f4f4f0') };
  const P = 1;
  HK.torso = [[-0.1, 0.02, 0.02, K.pantD], [-0.08, 0.12, 0.1, K.pantD], [0, 0.182, 0.13, K.pant], [0.07, 0.168, 0.122, K.pant], [0.072, 0.172, 0.126, K.belt], [0.1, 0.168, 0.124, K.belt],
    [0.102, 0.16, 0.117, K.W, P], [0.17, 0.152, 0.112, K.W, P], [0.28, 0.172, 0.126, K.W, P], [0.4, 0.2, 0.14, K.W, P], [0.48, 0.212, 0.128, K.W, P], [0.52, 0.19, 0.11, K.W, P], [0.55, 0.115, 0.088, K.W, P], [0.552, 0.1, 0.082, K.shirtD], [0.578, 0.064, 0.064, K.shirtD], [0.58, 0.054, 0.056, K.skin], [0.66, 0.05, 0.052, K.skin]];
  HK.leg = [[1, -0.05, 0.03, 0.03, K.pantD], [1, -0.02, 0.1, 0.115, K.pant], [1, 0.12, 0.098, 0.112, K.pant], [1, 0.26, 0.084, 0.094, K.pant], [1, 0.37, 0.07, 0.078, K.pant], [0, 0, 0.068, 0.074, K.pant], [2, 0.06, 0.068, 0.078, K.pant], [2, 0.14, 0.07, 0.084, K.pant], [2, 0.24, 0.058, 0.064, K.pantD],
    [2, 0.242, 0.068, 0.074, K.bootL], [2, 0.3, 0.064, 0.07, K.boot], [2, 0.4, 0.062, 0.07, K.boot]];
  HK.foot = [[-0.1, 0.015, 0.015, K.boot], [-0.07, 0.06, 0.052, K.boot], [0.04, 0.068, 0.058, K.boot], [0.13, 0.066, 0.046, K.boot], [0.2, 0.025, 0.02, K.boot]];
  HK.arm = [[1, -0.035, 0.02, 0.02, K.W, P], [1, 0, 0.076, 0.082, K.W, P], [1, 0.08, 0.07, 0.074, K.W, P], [1, 0.19, 0.056, 0.058, K.W, P], [0, 0, 0.052, 0.054, K.W, P], [2, 0.06, 0.055, 0.057, K.W, P], [2, 0.13, 0.05, 0.052, K.W, P], [2, 0.2, 0.042, 0.044, K.W, P],
    [2, 0.202, 0.048, 0.05, K.shirtD], [2, 0.235, 0.04, 0.038, K.skin], [2, 0.29, 0.046, 0.034, K.skin], [2, 0.34, 0.018, 0.015, K.skin]];
  // 一個模型九條：軀幹、左腳、右腳、左腳掌、右腳掌、左手、右手、左登山杖、右登山杖
  const L = new Loft(12, [HK.torso.length, HK.leg.length, HK.leg.length, HK.foot.length, HK.foot.length, HK.arm.length, HK.arm.length, 2, 2]), pl = PT.c.plaid;
  HK.torso.forEach((r, k) => L.paint(0, k, r[3], r[4] ? pl : null, r[0] * 1.9));
  for (let i = 0; i < 2; i++) { HK.leg.forEach((r, k) => L.paint(1 + i, k, r[4])); HK.foot.forEach((r, k) => L.paint(3 + i, k, r[3])); HK.arm.forEach((r, k) => L.paint(5 + i, k, r[4], r[5] ? pl : null, (r[0] === 2 ? HK.A1 : 0) + r[1] * 1.9)); L.paint(7 + i, 0, K.pole); L.paint(7 + i, 1, K.pole); }
  const g = new T.Group(), body = new T.Group(); body.position.y = HK.py; g.add(body);
  const lm = new T.Mesh(L.geo, MAT);
  const lh = new T.Mesh(L.geo, inkMat(false)); lm.frustumCulled = lh.frustumCulled = false; g.add(lm, lh);
  // 身上的東西（跟著上半身一起前傾）：頭、帽子、背包、睡墊、水壺、鋼杯。B：大塊；D：小配件
  const A = new Acc(1); A.cell = PT.c.plain;
  const o5 = () => 0.5, B = (x, y, z, rx, ry, rz, c, cl) => A.sblob(x, y, z, rx, ry, rz, c, cl || c, o5, 0, true, 0.01), D = (x, y, z, rx, ry, rz, c, cl) => A.sblob(x, y, z, rx, ry, rz, c, cl || c, o5, 0, false, 0.006);
  B(0, 1.13, 0.24, 0.19, 0.29, 0.13, K.packD, K.pack); B(0, 1.3, 0.25, 0.18, 0.13, 0.125, K.pack, K.packL); B(0, 1.0, 0.35, 0.125, 0.115, 0.05, K.packD, K.packL);   // 背包、上蓋、前袋
  for (let sd = -1; sd <= 1; sd += 2) {
    D(sd * 0.09, 1.2, 0.372, 0.016, 0.19, 0.016, K.strap); D(sd * 0.09, 1.12, 0.385, 0.024, 0.018, 0.01, K.buckle);                  // 背包扣帶、扣環
    D(sd * 0.115, 1.28, -0.105, 0.03, 0.17, 0.03, K.packD);                                                                       // 肩帶
    D(sd * 0.26, 1.5, 0.22, 0.02, 0.08, 0.08, K.rollL); D(sd * 0.278, 1.5, 0.22, 0.012, 0.032, 0.032, K.rollD); D(sd * 0.1, 1.5, 0.22, 0.018, 0.098, 0.098, K.strap);   // 睡墊兩頭的捲紋、綁帶
    D(sd * 0.104, 1.585, 0, 0.016, 0.028, 0.02, K.skin); D(sd * 0.04, 1.595, -0.098, 0.012, 0.018, 0.009, K.hair);                     // 耳朵、眼睛
  }
  B(0, 1.5, 0.22, 0.265, 0.09, 0.09, K.rollD, K.roll);                                                                            // 睡墊
  D(-0.2, 1.08, 0.22, 0.038, 0.095, 0.038, K.bottle, K.bottleL); D(-0.2, 1.19, 0.22, 0.018, 0.018, 0.018, K.white); D(0.19, 0.93, 0.31, 0.042, 0.042, 0.038, K.cupD, K.cup);   // 水壺、鋼杯
  B(0, 1.59, -0.005, 0.1, 0.118, 0.105, K.skin); B(0, 1.612, 0.026, 0.104, 0.104, 0.097, K.hair);                                    // 頭、頭髮
  B(0, 1.672, -0.005, 0.25, 0.018, 0.25, K.hatD, K.hat); B(0, 1.712, -0.005, 0.125, 0.088, 0.125, K.hatD, K.hat); D(0, 1.686, -0.005, 0.131, 0.022, 0.131, K.band);   // 帽簷、帽頂、帽帶
  const am = A.mesh(); am.geometry.translate(0, -HK.py, 0); am.matrixAutoUpdate = true; body.add(am);
  const o = { g, body, loft:L, am };
  o.sh = new T.Mesh(new T.CircleGeometry(0.42, 20), new T.MeshBasicMaterial({ color:0x2a3a2a, transparent:true, opacity:0.25, depthWrite:false })); o.sh.rotation.x = -Math.PI / 2; scene.add(o.sh);
  scene.add(g); return o;
}
// 描邊用的材質：同一個身體往外推一點、只畫背面。skin：有骨架的模型
function inkMat(skin){
  const m = new T.MeshBasicMaterial({ color:new T.Color(C.ink[0], C.ink[1], C.ink[2]), side:T.BackSide, skinning:skin });
  m.onBeforeCompile = function(sh){ sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed += normalize(normal) * ' + (skin ? HK.inkW / H3.rig.k : HK.inkW).toFixed(5) + ';'); };
  m.customProgramCacheKey = function(){ return skin ? 'inkS' : 'ink'; };
  return m;
}
// ───────── 登山客模型（art/hiker3d.glb，帶骨架）：有這個檔就用它，沒有就用上面程式做的身體。走路、爬階梯照同一套角度去轉模型的骨頭，節奏不變
let GLB = null;
function loadModel(){
  const s = document.createElement('script'); s.src = 'vendor/GLTFLoader.js';
  s.onload = function(){ new T.GLTFLoader().load(HK.glb, function(g){ GLB = g.scene; faceLoad(); }, undefined, function(){}); };   // 沒有模型檔：照舊
  document.head.appendChild(s);
}
// ───────── 登山客的臉：頭骨下掛一片很薄、順著臉彎的透明面，貼主人用 Gemini 畫的五官（正常、眨眼、開心、累，四張拼成一張圖，用貼圖位移切換）
// 模型的臉已經抹成一片平的膚色。位置照模型量的（模型原本的座標，身高 1.8）：五官中心 y 1.51（帽沿下面看得到的那塊，主人的五官圖在遊戲裡對過）、最前面 z 約 0.35（遊戲裡實測），左右往後彎
const FACE = { ids:['normal', 'blink', 'happy', 'tired'], cy:1.51, z:0.352, w:0.2, h:0.2, bx:3.5, by:3, gap:0.006, blink:[3, 5], blinkT:0.12 };
let FC = null;   // { mesh, tex, cur, next, until }
function faceLoad(){
  const im = [], cv = document.createElement('canvas'); cv.width = cv.height = 256; let left = FACE.ids.length, ok = false;
  FACE.ids.forEach((id, k) => { const m = new Image(); m.onload = function(){ cv.getContext('2d').drawImage(m, (k % 2) * 128, (k >> 1) * 128, 128, 128); if (k === 0) ok = true; if (--left === 0 && ok) faceSet(cv); };
    m.onerror = function(){ if (--left === 0 && ok) faceSet(cv); }; m.src = 'art/hiker3d_face_' + id + '.webp'; });   // 沒有正常那張：不貼臉，照舊
}
// 給一張 256 見方（每格 128，臉在畫面上只有二十來點，夠用；貼圖預算只剩這麼多）、2×2 拼好的五官圖（左上正常、右上眨眼、左下開心、右下累）
function faceSet(cv){
  const t = new T.CanvasTexture(cv); t.encoding = T.sRGBEncoding; t.repeat.set(0.5, 0.5); t.offset.set(0, 0.5); ST.texMB += cv.width * cv.height * 4 * 1.34 / 1048576;
  if (FC) { FC.tex.dispose(); FC.tex = t; FC.mesh.material.map = t; FC.mesh.material.needsUpdate = true; return; }
  FC = { tex:t, mesh:null, cur:'normal', want:'normal', next:0, until:0 }; if (H3 && H3.rig) faceAttach();
}
function faceAttach(){
  if (!FC || FC.mesh || !H3.rig || !H3.rig.head) return;
  const n = 8, pos = [], uv = [], idx = [];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) { const u = i / n, v = j / n, x = (u - 0.5) * FACE.w, y = FACE.cy + (v - 0.5) * FACE.h;
    pos.push(x, y, FACE.z + FACE.gap - FACE.bx * x * x - FACE.by * (y - FACE.cy) * (y - FACE.cy)); uv.push(u, v); }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i; idx.push(a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1); }
  const g = new T.BufferGeometry(); g.setIndex(idx); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.computeVertexNormals();
  const m = new T.Mesh(g, new T.MeshToonMaterial({ map:FC.tex, gradientMap:MAT.gradientMap, transparent:true, alphaTest:0.05, depthWrite:false, polygonOffset:true, polygonOffsetFactor:-2 }));
  m.frustumCulled = false; m.renderOrder = 2; GLB.add(m); GLB.updateMatrixWorld(true); H3.rig.head.attach(m); FC.mesh = m;   // 先放在模型座標，再掛到頭骨下（保持位置），頭轉臉跟著轉
}
// 表情：平常正常，每 3～5 秒眨一次眼（0.12 秒）。開心、累先預留：F3.face('happy')
function faceTick(){
  if (!FC || !FC.mesh) return; const now = performance.now() / 1000;
  if (!FC.next) FC.next = now + FACE.blink[0] + Math.random() * (FACE.blink[1] - FACE.blink[0]);
  let e = FC.want; if (now >= FC.next) { FC.until = now + FACE.blinkT; FC.next = now + FACE.blink[0] + Math.random() * (FACE.blink[1] - FACE.blink[0]); } if (now < FC.until && e === 'normal') e = 'blink';
  if (e !== FC.cur) { const k = FACE.ids.indexOf(e); FC.tex.offset.set((k % 2) * 0.5, k < 2 ? 0.5 : 0); FC.cur = e; }
}
F3.face = function(e){ if (FACE.ids.indexOf(e) >= 0 && FC) FC.want = e; };
F3.faceTest = function(cv){ faceSet(cv); };
// 骨頭照名字找（各家生成器的命名不同：UpLeg／thigh、Leg／shin／calf、Arm／upperarm、ForeArm／lowerarm）
function findBone(all, left, yes, no){
  for (const b of all) { const n = b.name.toLowerCase(), isL = /left|(^|[^a-z])l([^a-z]|$)/.test(n), isR = /right|(^|[^a-z])r([^a-z]|$)/.test(n);
    if (left != null && (left ? !isL : !isR)) continue; if (yes.some(k => n.indexOf(k) >= 0) && !no.some(k => n.indexOf(k) >= 0)) return b; }
  return null;
}
function attachModel(){
  const root = GLB, bx = new T.Box3().setFromObject(root), k = HK.tall / (bx.max.y - bx.min.y), hold = new T.Group(), all = [], Q = new T.Quaternion();
  root.position.set(-(bx.min.x + bx.max.x) / 2, -bx.min.y, -(bx.min.z + bx.max.z) / 2); hold.add(root); hold.scale.setScalar(k); hold.rotation.y = Math.PI; H3.g.add(hold);   // 模型的正面朝 +z，登山客往 -z 走
  H3.rig = { k, hold }; const gi = new T.Quaternion(); AQ = { a:new T.Quaternion(), b:new T.Quaternion(), v:new T.Vector3() };
  root.traverse(o => { if (o.isBone) all.push(o); });
  const meshes = []; root.traverse(o => { if (o.isMesh) meshes.push(o); });
  for (const m of meshes) { const old = m.material, sk = !!m.isSkinnedMesh;
    if (old.map) ST.texMB += old.map.image.width * old.map.image.height * 4 * 1.34 / 1048576;
    m.material = new T.MeshToonMaterial({ map:old.map || null, vertexColors:!!m.geometry.attributes.color, gradientMap:MAT.gradientMap, skinning:sk }); m.frustumCulled = false;
    const h = sk ? new T.SkinnedMesh(m.geometry, inkMat(true)) : new T.Mesh(m.geometry, inkMat(true)); if (sk) h.bind(m.skeleton, m.bindMatrix); h.frustumCulled = false; m.parent.add(h); }
  // 每根要轉的骨頭記下：站好時的方向（指向下一節）和站好時的朝向，都換算到登山客自己的座標
  H3.g.updateMatrixWorld(true); H3.g.getWorldQuaternion(gi); gi.invert();
  const mk = b => { if (!b) return null; const kid = b.children.find(c => c.isBone); if (!kid) return null;
    const a = b.getWorldPosition(new T.Vector3()), d = kid.getWorldPosition(new T.Vector3()).sub(a).applyQuaternion(gi).normalize();
    return { b, d, q:b.getWorldQuaternion(new T.Quaternion()).premultiply(gi) }; };
  for (let i = 0; i < 2; i++) { const L = i === 0;
    H3.rig[i] = { thigh:mk(findBone(all, L, ['upleg', 'thigh', 'upperleg'], [])), shin:mk(findBone(all, L, ['leg', 'shin', 'calf'], ['upleg', 'thigh', 'upperleg'])),
      arm:mk(findBone(all, L, ['upperarm', 'arm'], ['fore', 'lower'])), fore:mk(findBone(all, L, ['forearm', 'lowerarm'], [])), hand:findBone(all, L, ['hand'], ['tip', 'thumb', 'index', 'middle', 'ring', 'pinky']) }; }
  H3.rig.spine = mk(findBone(all, null, ['spine'], [])); H3.rig.head = findBone(all, null, ['head'], ['top', 'end']); faceAttach();
  H3.am.visible = false; const Lf = H3.loft; for (let c = 0; c < 7; c++) { const n = [HK.torso, HK.leg, HK.leg, HK.foot, HK.foot, HK.arm, HK.arm][c].length; for (let r = 0; r < n; r++) Lf.ring(c, r, 0, 1, 0, 0, 1, 0, 0, 0); }   // 程式做的身體收起來，只留登山杖
}
// 把一根骨頭轉到指著 (x, y, z)（登山客自己的座標）：從站好的方向轉過去，再換成骨頭自己的轉角
let AQ = null;
function aim(r, x, y, z){
  if (!r) return;
  AQ.a.setFromUnitVectors(r.d, AQ.v.set(x, y, z).normalize()).multiply(r.q);              // 想要的朝向（登山客座標）
  r.b.parent.getWorldQuaternion(AQ.b); H3.g.getWorldQuaternion(r.b.quaternion).invert().multiply(AQ.b).invert().multiply(AQ.a);   // 上一節現在的朝向（登山客座標）反過來，乘上想要的朝向＝這根骨頭自己的轉角
}
// 手腳的擺動：一個循環兩步（hero.ph 走 2π）。階梯上大腿抬高、膝蓋彎多一點、身體前傾；停下來時慢慢站直（hero.mv 0～1）。角度的算法跟之前一樣，只是改成重算每個環
function poseHiker(dist, rest){
  if (GLB && !H3.rig) attachModel(); faceTick();
  const hr = G.hero, ph = hr.ph, mv = hr.mv, st = hr.stair, c = Math.cos(ph), s = Math.sin(ph), p = at(dist), y = heroY(dist, rest), L = H3.loft, RG = H3.rig;
  H3.g.position.set(p.x, y + Math.abs(s) * 0.03 * mv, p.z); H3.g.rotation.y = -p.h; H3.sh.position.set(p.x, y + 0.03, p.z);
  const lean = (0.05 + 0.12 * st + 0.08 * hr.up) * mv, cl = Math.cos(lean), sl = Math.sin(lean); H3.body.rotation.x = -lean;
  if (RG) aim(RG.spine, 0, cl, -sl); else HK.torso.forEach((r, k) => L.ring(0, k, 0, HK.py + r[0] * cl, -r[0] * sl, 0, cl, -sl, r[1], r[2]));
  const A = 0.42 + 0.12 * st, up = 0.38 * st, K = 0.85 + 0.55 * st;
  for (let i = 0; i < 2; i++) {
    const sx = i ? 1 : -1, a = mv * ((i ? -A : A) * c + up), a2 = a - mv * (0.12 + up + K * Math.max(0, i ? s : -s));
    // 腳：大腿、膝蓋、小腿、靴筒是一條；腳掌另一條（從腳跟到腳尖）
    const hx = sx * HK.hipX, d1y = -Math.cos(a), d1z = -Math.sin(a), d2y = -Math.cos(a2), d2z = -Math.sin(a2), ky = HK.hipY + d1y * HK.L1, kz = d1z * HK.L1;
    if (RG) { const B = RG[i]; aim(B.thigh, 0, d1y, d1z); aim(B.shin, 0, d2y, d2z); } else HK.leg.forEach((r, k) => { if (r[0] === 1) L.ring(1 + i, k, hx, HK.hipY + d1y * r[1], d1z * r[1], 0, d1y, d1z, r[2], r[3]); else if (r[0] === 0) L.ring(1 + i, k, hx, ky, kz, 0, d1y + d2y, d1z + d2z, r[2], r[3]); else L.ring(1 + i, k, hx, ky + d2y * r[1], kz + d2z * r[1], 0, d2y, d2z, r[2], r[3]); });
    const ay = ky + d2y * HK.L2 - 0.02, az = kz + d2z * HK.L2, ps = a2 * 0.6, fy = Math.sin(ps), fz = -Math.cos(ps);
    if (!RG) HK.foot.forEach((r, k) => L.ring(3 + i, k, hx, ay + fy * r[0], az + fz * r[0], 0, fy, fz, r[1], r[2]));
    // 手：上臂、手肘、前臂、手是一條（手肘微彎握著登山杖）；登山杖從手到前面地上
    const th = mv * ((i ? 0.3 : -0.3) * c + 0.12), t2 = th + (RG ? 0.25 : 0.45), sX = sx * HK.shX, sY = HK.py + HK.shY * cl, sZ = -HK.shY * sl;
    const u1x = sx * 0.1, u1y = -Math.cos(th), u1z = -Math.sin(th), u2x = sx * 0.04, u2y = -Math.cos(t2), u2z = -Math.sin(t2), ex = sX + u1x * HK.A1, ey = sY + u1y * HK.A1, ez = sZ + u1z * HK.A1;
    if (RG) { const B = RG[i]; aim(B.arm, u1x, u1y, u1z); aim(B.fore, u2x, u2y, u2z); } else HK.arm.forEach((r, k) => { if (r[0] === 1) L.ring(5 + i, k, sX + u1x * r[1], sY + u1y * r[1], sZ + u1z * r[1], u1x, u1y, u1z, r[2], r[3]); else if (r[0] === 0) L.ring(5 + i, k, ex, ey, ez, u1x + u2x, u1y + u2y, u1z + u2z, r[2], r[3]); else L.ring(5 + i, k, ex + u2x * r[1], ey + u2y * r[1], ez + u2z * r[1], u2x, u2y, u2z, r[2], r[3]); });
    let hX = ex + u2x * 0.29, hY = ey + u2y * 0.29, hZ = ez + u2z * 0.29; if (RG && RG[i].hand) { const w = RG[i].hand.getWorldPosition(AQ.v); H3.g.worldToLocal(w); hX = w.x; hY = w.y; hZ = w.z; }
    const tX = hX + sx * 0.06, tZ = hZ - 0.2;
    const pr = RG ? 0 : 0.012;   // 模型版這次不拿登山杖
    L.ring(7 + i, 0, hX, hY + 0.06, hZ, tX - hX, 0.02 - hY, tZ - hZ, pr, pr); L.ring(7 + i, 1, tX, 0.02, tZ, tX - hX, 0.02 - hY, tZ - hZ, pr, pr);
  }
  L.pa.needsUpdate = true; L.na.needsUpdate = true;
}
// 手繪貼圖：縮成 TEXPX 見方再給顯示卡（記憶體算進預算）
function loadTex(src, slot){
  const im = new Image();
  im.onload = function(){ const c = document.createElement('canvas'); c.width = c.height = TEXPX; c.getContext('2d').drawImage(im, 0, 0, TEXPX, TEXPX);
    const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.encoding = T.sRGBEncoding; t.anisotropy = 4; TX[slot] = t; ST.texMB += TEXPX * TEXPX * 4 * 1.34 / 1048576; };
  im.onerror = function(){ quit('notex'); }; im.src = src;
}
// 手繪合圖：花草、欄杆木頭、一叢一叢的葉子、松樹的枝葉排在同一張圖上（一塊場景裡用到這些圖的東西一次送顯示卡）
// id：名字；src：哪張手繪圖（沒寫就是 id）；h、w：合圖上多高多寬（沒寫 w 就照原圖比例）；sink：底部埋進土裡的比例；rect：只裁原圖的一塊（左、上、寬、高，佔整張的比例）；
// clump：裁下來的葉子剪成一叢的形狀（邊緣一瓣一瓣）、外面一圈深咖啡色描邊、底下暗一點，這個值是墊底的顏色
const ATLAS = [{ id:'bush_rhodo', h:300, sink:0.03 }, { id:'fern', h:200 }, { id:'grass_tuft', h:160 }, { id:'flowers', h:150 }, { id:'rail_post', h:300 }, { id:'rail_bar', h:48 },
  { id:'leafD', src:'tree_broad', h:200, w:200, rect:[0.13, 0.16, 0.22, 0.18], clump:'#3f7a3a' }, { id:'leafM', src:'tree_broad', h:200, w:200, rect:[0.45, 0.09, 0.22, 0.18], clump:'#6f9a3c' },
  { id:'leafL', src:'tree_broad', h:200, w:200, rect:[0.68, 0.22, 0.22, 0.18], clump:'#a8b848' },
  { id:'bough', src:'tree_pine', h:120, w:300, rect:[0.5, 0.62, 0.5, 0.12] }, { id:'boughD', src:'tree_pine', h:120, w:300, rect:[0, 0.71, 0.5, 0.12] }];
// 筆觸合圖：從手繪的樹、石頭圖上裁一小塊（樹皮、石頭），貼在立體的樹幹和石頭表面。[名字, 哪張圖, 裁哪裡, 墊底的顏色]
const PAINT = [['bark', 'tree_broad', 0.45, 0.74, 0.1, 0.16, '#6b4a30'], ['rock', 'rock_moss', 0.25, 0.28, 0.5, 0.45, '#8d8d84'], ['plaid', null, 0, 0, 0, 0, '#c8402c'], ['plain', null, 0, 0, 0, 0, '#ffffff']];   // plaid：登山客襯衫的紅黑格子（程式畫的）
function clumpPath(g, r){ g.beginPath(); g.arc(0, 0, r * 0.72, 0, TAU); for (let k = 0; k < 9; k++) { const a = k / 9 * TAU + 0.3, d = r * (0.66 + 0.06 * Math.sin(k * 2.3)); g.moveTo(Math.cos(a) * d + r * 0.3, Math.sin(a) * d); g.arc(Math.cos(a) * d, Math.sin(a) * d, r * (0.28 + 0.05 * Math.cos(k * 1.7)), 0, TAU); } }
function buildAtlas(){
  const A = SX.art, src = [], psrc = []; if (!A) return false;
  for (const a of PAINT) { const c = a[1] ? A.crop(a[1]) : 1; if (!c) return false; psrc.push(c); }
  for (const a of ATLAS) { const c = A.crop(a.src || a.id); if (!c) return false; src.push(c); }   // 圖還沒讀好：下一格再試
  const W = 1024, pl = []; let x = 2, y = 2, rh = 0;
  src.forEach((c, k) => { const a = ATLAS[k], h = a.h, w = a.w || Math.min(W - 4, Math.round(h * c.width / c.height)); if (x + w + 2 > W) { x = 2; y += rh + 4; rh = 0; } pl.push([x, y, w, h]); x += w + 4; rh = Math.max(rh, h); });
  const Hh = y + rh + 2, cv = document.createElement('canvas'), cells = {}; cv.width = W; cv.height = Hh; const g = cv.getContext('2d');
  src.forEach((c, k) => { const q = pl[k], a = ATLAS[k], sink = a.sink || 0, r = a.rect || [0, 0, 1, 1], sx = c.width * r[0], sy = c.height * r[1], sw = c.width * r[2], sh = c.height * r[3];
    if (a.clump) { const R = q[2] / 2 - 2; g.save(); g.translate(q[0] + q[2] / 2, q[1] + q[3] / 2);
      g.fillStyle = '#4a3524'; clumpPath(g, R); g.fill();                                              // 描邊：同一個形狀先塗一層深咖啡色
      g.scale(0.94, 0.94); clumpPath(g, R); g.clip(); g.fillStyle = a.clump; g.fillRect(-R, -R, R * 2, R * 2); g.drawImage(c, sx, sy, sw, sh, -R, -R, R * 2, R * 2);
      const gr = g.createLinearGradient(0, -R * 0.1, 0, R); gr.addColorStop(0, 'rgba(20,50,25,0)'); gr.addColorStop(1, 'rgba(20,50,25,0.42)'); g.fillStyle = gr; g.fillRect(-R, -R, R * 2, R * 2); g.restore(); }
    else g.drawImage(c, sx, sy, sw, sh, q[0], q[1], q[2], q[3]);
    cells[a.id] = { u0:q[0] / W, u1:(q[0] + q[2]) / W, v1:1 - q[1] / Hh, v0:1 - (q[1] + q[3] * (1 - sink)) / Hh, asp:q[2] / (q[3] * (1 - sink)) }; });
  const t = new T.CanvasTexture(cv); t.encoding = T.sRGBEncoding; t.anisotropy = 4; ST.texMB += W * Hh * 4 * 1.34 / 1048576;
  // 筆觸合圖：一格 116×248（最後一格純白只要一小條），先塗墊底的顏色（圖上透明的地方不會變黑）再畫裁下來的那一塊；格子布：直的橫的各蓋一層半透明的深色條
  const pv = document.createElement('canvas'), pc = {}; pv.width = 512; pv.height = 256; const pg = pv.getContext('2d');
  PAINT.forEach((a, k) => { const px = 4 + k * 124, c = psrc[k], w = a[0] === 'plain' ? 8 : 116; pg.fillStyle = a[6]; pg.fillRect(px - 4, 0, w + 8, 256); if (a[1]) pg.drawImage(c, c.width * a[2], c.height * a[3], c.width * a[4], c.height * a[5], px, 4, 116, 248);
    if (a[0] === 'plaid') { pg.fillStyle = 'rgba(50,12,14,0.52)'; for (let q = 0; q < 8; q += 2) pg.fillRect(px - 4 + q * 15.5, 0, 15.5, 256); for (let q = 0; q < 16; q += 2) pg.fillRect(px - 4, q * 16, 124, 16); }
    pc[a[0]] = { u0:(px + 2) / 512, u1:(px + w - 2) / 512, v0:1 - 248 / 256, v1:1 - 8 / 256 }; });
  const pt = new T.CanvasTexture(pv); pt.encoding = T.sRGBEncoding; ST.texMB += 512 * 256 * 4 * 1.34 / 1048576; PT = { t:pt, c:pc };
  // 樹幹、石頭、登山客：明暗分三階（像手繪上色的色塊），只畫正面（描邊靠翻面的外殼）
  const gm = new T.DataTexture(new Uint8Array([185, 185, 185, 228, 228, 228, 255, 255, 255, 255, 255, 255]), 4, 1, T.RGBFormat); gm.minFilter = gm.magFilter = T.NearestFilter; gm.needsUpdate = true;
  MAT = new T.MeshToonMaterial({ vertexColors:true, gradientMap:gm, map:pt });
  ATL = { t, c:cells }; BMAT = new T.MeshBasicMaterial({ map:t, vertexColors:true, alphaTest:0.4, side:T.DoubleSide });
  return true;
}
function init(cv){
  cv3 = document.createElement('canvas'); cv3.className = 'cv3d'; cv3.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none';
  const after = cv.parentNode.querySelector('.cvgl') || cv; after.parentNode.insertBefore(cv3, after.nextSibling);
  try { R = new T.WebGLRenderer({ canvas:cv3, antialias:true, alpha:HERO, powerPreference:'high-performance' }); if (HERO) R.setClearColor(0x000000, 0); } catch (e) { quit('nogl'); return false; }
  R.outputEncoding = T.sRGBEncoding; R.info.autoReset = true;
  cv3.addEventListener('webglcontextlost', function(){ quit('lost'); });
  scene = new T.Scene(); cam = new T.PerspectiveCamera(60, 1, 0.3, 1200); cam.rotation.order = 'YXZ';
  if (!HERO) { loadTex('art/ground_stone.jpg', 'stone'); loadTex('art/ground_grass.jpg', 'grass'); }
  GMAT = new T.MeshBasicMaterial({ vertexColors:true, side:T.DoubleSide });   // 草：不算光（每一片都一樣亮，葉尖到根部的漸層自己帶）
  GMAT.onBeforeCompile = function(sh){ sh.uniforms.uT = WIND; sh.vertexShader = 'uniform float uT;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n float wv = uT * 1.7 + position.x * 0.6 + position.z * 0.45; transformed.x += normal.y * sin(wv) * 0.05; transformed.z += normal.y * cos(wv * 0.8) * 0.035;'); };
  hemi = new T.HemisphereLight(0xfff6e4, 0xb9d48a, 0.9); sun = new T.DirectionalLight(0xffdca0, 0.5); scene.add(hemi, sun, sun.target);   // 暖色的光（下午的太陽）
  return true;
}
function drop(m){ scene.remove(m); m.geometry.dispose(); for (const c of m.children) c.geometry.dispose(); }
function setMountain(){
  for (const m of chunks.values()) drop(m); chunks.clear();
  if (sky) { scene.remove(sky, far); sky.geometry.dispose(); far.geometry.dispose(); }
  for (const m of [MIDM, FARM]) if (m) { scene.remove(m); m.geometry.dispose(); } MIDM = FARM = null;
  REAL = !!RT && G.id === 'xiangshan'; ST.real = REAL;
  buildPath(); buildSky(); if (!H3) H3 = buildHiker(); if (REAL) { buildTerrain(); far.visible = false; }
  const hz = C.haze; scene.fog = new T.Fog(new T.Color(hz[0], hz[1], hz[2]), 20, 100); camYaw = null; camY = null; cam.far = REAL ? 9000 : 1200;
}
function size(){
  const w = cv3.clientWidth, h = cv3.clientHeight, pr = tier === 'lite' ? 1 : Math.min(window.devicePixelRatio || 1, 2);
  if (!w || !h) return false;
  if (R.domElement.width !== Math.round(w * pr) || R.domElement.height !== Math.round(h * pr)) { R.setPixelRatio(pr); R.setSize(w, h, false); }
  cam.aspect = w / h; return true;
}
// 太慢或超過預算：先縮短看得到的距離；縮到最短還是不行就退回舊畫法（這次開著網頁都不再試）
function degrade(why){ acc = accN = 0; if (ST.level < BUDGET.far.length - 1) { ST.level++; return; } quit(why); }

// 每格由 trail.js 叫：ok＝這座山要不要用全 3D。回 true 表示這格畫好了；回 false 表示沒畫，trail.js 照舊畫法畫
// 第一人稱：眼睛在腳下 1.58 公尺，跟著步伐極輕微上下、左右晃（一步一次）；看的方向慢慢跟著前面的路轉，上下坡、上階梯時微微抬頭低頭
function fpCam(dist, dt, k){
  const hr = G.hero, mv = hr.mv, p = at(dist), h = p.h, bob = Math.abs(Math.sin(hr.ph)) * 0.028 * mv, sw = Math.sin(hr.ph) * 0.012 * mv;
  const sl = (heroY(dist + 5, true) - heroY(dist, true)) / 5, pt = Math.atan(sl) * 0.45 - 0.1; fpPitch += (pt - fpPitch) * Math.min(1, dt * 2.5);
  cam.fov = 68; cam.position.set(p.x + Math.cos(h) * sw, camY + 1.58 + bob, p.z + Math.sin(h) * sw); cam.rotation.set(fpPitch, -camYaw, 0);
}
// 畫面左邊的「鏡頭」鈕（只有測試網址）：第三人稱、第一人稱切換
function fpButton(){
  fpBtn = document.createElement('button'); fpBtn.textContent = '鏡頭'; fpBtn.style.cssText = 'position:absolute;left:8px;top:42%;z-index:30;padding:6px 10px;border-radius:14px;border:0;background:rgba(255,248,232,.85);color:#4a3524;font-size:13px';
  fpBtn.addEventListener('click', function(e){ e.stopPropagation(); FP = !FP; camYaw = camY = null; }); fpBtn.addEventListener('pointerdown', e => e.stopPropagation());
  (cv3.parentNode || document.body).appendChild(fpBtn);
  // 真實地形的資料出處（OSM 的授權要看得到）
  creditEl = document.createElement('div'); creditEl.textContent = '路線 © OpenStreetMap contributors｜地面 ESA WorldCover'; creditEl.style.cssText = 'position:absolute;left:8px;top:calc(42% + 34px);z-index:30;font-size:9px;color:rgba(255,255,255,.85);text-shadow:0 0 2px #000;pointer-events:none';
  (cv3.parentNode || document.body).appendChild(creditEl);
}
F3.probe = function(d){ if (!PX) return null; const p = at(d); return { p:[+p.x.toFixed(1), +p.z.toFixed(1), +heroY(d, true).toFixed(2)], ground:REAL ? +rH(p.x, p.z).toFixed(2) : null, cam:cam && [cam.position.x, cam.position.y, cam.position.z].map(v => +v.toFixed(1)), NR, N:G.N, real:REAL }; };   // 測試用：某個距離的路中心、腳下高度、真實地面高度、鏡頭位置
// 3D 登山客：原本的畫面畫完以後由 trail.js 叫，把人畫在上面一層透明的畫布。腳底的位置、每公尺幾像素照原本那個人（hero.sx、hero.sy、hero.u），
// 鏡頭平視、地平線對齊原本的畫面，所以大小、遠近跟原本的人一樣；走路、爬階梯的動作照 trail.js 算的步伐。坐下、躺下照舊用手繪的人
let heroOK = false, HGID = null;
F3.heroOn = function(){ return heroOK; };
F3.heroCanvas = function(){ return heroOK ? cv3 : null; };   // 拍照時把 3D 登山客疊進照片
F3.hero = function(s, ok){
  heroOK = false; if (!HERO || ST.off || !ok) return; if (!T) { libLoad(); return; }
  const cv = document.getElementById('cv'); if (!cv || (!R && !init(cv))) return;
  G = SX.scene.geo(); const hr = G.hero, sit = s.rest || s.sleep;
  if (!ok || sit || !hr.u || (!ATL && !buildAtlas())) { cv3.style.display = 'none'; return; }
  if (HGID !== G.id + ':' + G.N) { HGID = G.id + ':' + G.N; buildPath(); if (!H3) { H3 = buildHiker(); H3.sh.visible = false; } }
  if (GLB && !H3.rig) attachModel(); if (!H3.rig) { cv3.style.display = 'none'; return; }   // 模型還沒載好：這幾格照舊畫手繪的人
  cv3.style.display = 'block'; if (!size()) return;
  const dist = Math.max(0, s.dist || 0), gs = hr.u * 100, D = G.F / gs, sc = 1.76 * 0.95 / HK.tall;   // 原本的人高 SCALE.hero × 95 公分
  poseHiker(dist, false); const y0 = heroY(dist, false);
  H3.g.position.set(0, H3.g.position.y - y0, 0); H3.g.rotation.y = -(hr.turn || 0) * 0.25; H3.g.scale.setScalar(sc);
  cam.fov = 2 * Math.atan(G.H / 2 / G.F) * 180 / Math.PI; cam.near = 0.1; cam.far = 50;
  cam.position.set(-(hr.sx - G.W / 2) / gs, (hr.sy - G.horNow) / gs, D); cam.rotation.set(0, 0, 0); cam.updateProjectionMatrix();
  cam.projectionMatrix.elements[9] = 2 * G.horNow / G.H - 1; cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();   // 地平線（看出去的正前方）對齊原本畫面的地平線
  const nt = G.night ? 0.4 : 1; hemi.color.setHex(0xffe9c4); hemi.groundColor.setHex(0x8a7a48); hemi.intensity = 0.85 * nt; sun.color.setHex(0xffc878); sun.intensity = 0.75 * nt; sun.position.set(3, 8, -4);   // 暖色、從前上方來的光（照原本畫面的下午陽光）
  sun.target.position.set(0, 0, 0);
  scene.fog = null; R.render(scene, cam); heroOK = true;
};
F3.draw = function(s, dist, dt, ok){
  if (!ok || ST.off || !T) { if (cv3) cv3.style.display = 'none'; if (fpBtn) { fpBtn.style.display = 'none'; creditEl.style.display = 'none'; } return false; }
  const cv = document.getElementById('cv'); if (!cv) return false;
  if (!R && !init(cv)) return false;
  G = SX.scene.geo();
  if (!TX.stone || !TX.grass || (!ATL && !buildAtlas())) { cv3.style.display = 'none'; return false; }   // 貼圖還沒到：這幾格先照舊畫法
  if (!SMAT) { SMAT = new T.MeshLambertMaterial({ vertexColors:true, side:T.DoubleSide, map:TX.stone }); GGMAT = new T.MeshLambertMaterial({ vertexColors:true, side:T.DoubleSide, map:TX.grass }); }
  if (gid !== G.id + ':' + G.N) { gid = G.id + ':' + G.N; setMountain(); }
  cv3.style.display = 'block'; if (!fpBtn) fpButton(); fpBtn.style.display = ''; creditEl.style.display = REAL ? '' : 'none'; if (!size()) return false; WIND.value = performance.now() / 1000;
  const t0 = performance.now(), FAR = BUDGET.far[ST.level], SEG = G.SEG;
  // 場景：只留鏡頭後面一點到看得到的最遠那幾塊；一格最多新蓋一塊（第一格全部蓋好）
  const orb = ORB.yaw !== 0 || ORB.pitch !== 0, c0 = Math.max(0, Math.floor((dist - (Math.abs(ORB.yaw) > 0.5 ? FAR * 0.6 : G.HZ + 14)) / SEG / CH)), c1 = Math.min(Math.floor((REAL ? NR : G.N) / CH), Math.floor((dist + FAR) / SEG / CH));
  let built = 0; for (let c = c0; c <= c1; c++) if (!chunks.has(c) && (built++ === 0 || chunks.size === 0 || !lastT)) { const m = buildChunk(c); chunks.set(c, m); scene.add(m); }
  const cg = tier === 'lite' ? -1 : Math.floor((dist + GRASS.far) / SEG / CH);
  if (REAL) midSink(c0 * CH * SEG - 2, (c1 + 1) * CH * SEG + 2);
  for (const [c, m] of chunks) if (c < c0 - 1 || c > c1 + 1) { drop(m); chunks.delete(c); } else { m.visible = c >= c0 && c <= c1; for (const g of m.userData.near) if (g) g.visible = c <= cg; }
  // 鏡頭：在登山客後面 HZ 公尺、比腳下高 CAMH，往下看的角度和視野照舊畫法的地平線位置換算；方向慢慢跟著前面的路轉
  const cp = at(dist - (FP ? 0 : G.HZ)), ah = at(dist + (FP ? 5 : 7)), yaw = Math.atan2(ah.x - cp.x, -(ah.z - cp.z)), k = lastT ? Math.min(1, dt * 3.5) : 1, hy = heroY(dist, true);
  if (camYaw == null) { camYaw = yaw; camY = hy; } else { let d = yaw - camYaw; d -= TAU * Math.round(d / TAU); camYaw += d * k; camY += (hy - camY) * Math.min(1, dt * 5); }
  cam.fov = 2 * Math.atan(G.H / 2 / G.F) * 180 / Math.PI; { const ph0 = Math.atan((G.H / 2 - G.HOR) / G.F);
    if (REAL) { const up = clamp(Math.atan((heroY(dist + 14, true) - hy) / 14) * 0.55, 0, 0.14); upP += (up - upP) * Math.min(1, dt * 1.5); } else upP = 0;   // 真實地形上坡（石階）時鏡頭慢慢抬頭一點，留得到天空
    if (!orb) { cam.position.set(cp.x, camY + G.CAMH, cp.z); cam.rotation.set(-ph0 + upP, -camYaw, 0); }
    else {   // 繞著登山客：離登山客一樣遠，方向多轉 ORB.yaw、高度和俯角照 ORB.pitch；鏡頭不鑽進旁邊的山坡
      const hp = at(dist), yt = camYaw + ORB.yaw, D = G.HZ, ox = -Math.sin(yt) * D, oz = Math.cos(yt) * D, lat = ox * Math.cos(hp.h) + oz * Math.sin(hp.h), alo = ox * Math.sin(hp.h) - oz * Math.cos(hp.h);
      const gp = at(dist + alo), gy = lerp(eAt(gp.i), eAt(gp.i + 1), gp.f) + TH(gp.i, lat > 0 ? 1 : -1, Math.max(0, Math.abs(lat) - G.rwAt(gp.i)) + G.rwAt(gp.i));
      cam.position.set(hp.x + ox, Math.max(camY + G.CAMH + ORB.pitch * D * 1.1, gy + 0.8), hp.z + oz); cam.rotation.set(-(ph0 + ORB.pitch * 0.85), -yt, 0); }
  }
  if (FP) fpCam(dist, dt, k);
  H3.g.visible = H3.sh.visible = !FP;
  cam.updateProjectionMatrix(); poseHiker(dist, s.rest || s.sleep);
  sky.position.copy(cam.position); far.position.set(cam.position.x, cam.position.y, cam.position.z);
  if (REAL) { scene.fog.near = 60; scene.fog.far = 6000; } else { scene.fog.near = FAR * 0.3; scene.fog.far = FAR; }   // 真實地形：遠山要看得到，霧拉遠
  const nt = G.night ? 0.4 : 1; hemi.intensity = 0.62 * nt; sun.intensity = 0.55 * nt; GMAT.color.setScalar(nt); BMAT.color.setScalar(nt); sun.position.set(cam.position.x + 30, cam.position.y + 50, cam.position.z + 10); sun.target.position.copy(cam.position);
  R.render(scene, cam);
  // 預算：這格實際用了多少（三角形、送幾次、多久）
  const now = performance.now(), gap = now - lastT; lastT = now;
  if (!tier && gap > 0 && gap < 250 && s.dt > 0) { tierAcc += gap; if (++tierN >= TIER.n) { tier = tierAcc / tierN > TIER.ms ? 'lite' : 'fine'; if (tier === 'lite') ST.level = Math.max(ST.level, 1); } }
  ST.tier = tier || 'test';
  ST.tris = R.info.render.triangles; ST.calls = R.info.render.calls; ST.chunks = chunks.size; ST.ms = now - t0;
  if (ST.tris > BUDGET.tris || ST.calls > BUDGET.calls || ST.texMB > BUDGET.texMB) degrade('budget');
  else if (gap > 0 && gap < 250 && s.dt > 0 && !built) { acc += gap; if (++accN >= BUDGET.frames) { if (acc / accN > BUDGET.ms) degrade('slow'); acc = accN = 0; } }
  return !ST.off;
};
})();
