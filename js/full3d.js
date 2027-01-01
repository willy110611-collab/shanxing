// 全 3D 試作：測試網址 ?g3d=full 才開，只有象山，玩家看不到（沒加這個網址參數時這個檔什麼都不做、不下載 three.js）
// 全部是 3D 模型：地形、石階貼原本手繪的石頭路、草地圖；樹幹、石頭是立體的，表面貼手繪圖上的樹皮、石頭筆觸，加描邊和三階色塊明暗；樹冠用一叢一叢手繪的葉子在空間裡堆出來；欄杆是貼手繪木頭圖的圓木；
// 登山客是 3D 模型（描邊＋色塊）；杜鵑、蕨、草叢、小花是幾張手繪圖交叉立著（從哪個角度看都有）。視角固定在登山客後面（Three.js，vendor/three.min.js）。路線資料跟舊畫法同一份（SX.scene.geo），
// 步態和速度照舊由 trail.js 算（hero.ph、hero.stair、hero.mv），這裡只負責畫：走路和爬階梯的節奏不會變
// 不掉幀的規則（BUDGET）：每格的三角形數、送顯示卡的次數、貼圖記憶體都有上限；超過或畫太慢就先縮短看得到的距離，縮到最短還是不行就整個退回舊畫法
(function(){
'use strict';
const SX = window.SX = window.SX || {};
const FULL = /[?&]g3d=full\b/.test(location.search);
// 3D 登山客（主人 2026-12-26：每座山都上線）：畫面照原本的畫法，只有人換成 3D 模型。trail.js 畫到登山客時叫 F3.hero，拿回一張畫好的人貼在同一個位置，所以隊友、寵物、花草、雨、頭燈光的前後關係都照舊
// 模型載不到、手機不支援 WebGL、畫太慢：F3.hero 回 null，trail.js 照舊畫手繪的登山客。測試網址 ?hero2d 一直用手繪的
// 開始登山、開場的圖都載好以後，js/hero3d.js 才下載這個檔，再下載 three.js 和模型（libLoad）；沒在登山什麼都不載
const HERO = !FULL && !/[?&]hero2d\b/.test(location.search);
const ON = FULL || HERO;
// tris：每格最多幾個三角形；calls：每格最多送顯示卡幾次；texMB：貼圖記憶體上限（石頭路、草地、花草欄杆合圖、筆觸合圖、登山客、表情；主人 2026-12-21 從 8 調到 10）；
// ms：連續 FRAMES 格平均每格超過這麼多毫秒算太慢；far：看得到多遠（公尺），太慢時一級一級縮短
const BUDGET = { tris:120000, calls:40, texMB:10, ms:28, frames:90, far:[120, 85, 60] };
const F3 = SX.full3d = Object.assign(SX.full3d || {}, { on:ON, budget:BUDGET, draw:function(){ return false; }, stats:function(){ return ST; } });   // js/hero3d.js 先建好，這裡接著補
const ST = { ready:false, off:false, why:'', level:0, tris:0, calls:0, texMB:0, ms:0, chunks:0 };
if (!ON) return;

let T = null, R = null, scene = null, cam = null, cv3 = null, G = null, gid = null, MAT = null, GMAT = null, SMAT = null, GGMAT = null, BMAT = null, ATL = null, PT = null, H3 = null;
// 視角：固定在登山客後面（主人 2026-12-06：先把 3D 做好，視角先不要動）。繞著登山客轉的算法留著，只有測試網址加 view=左右,上下 才會轉，玩的時候拖不動
const ORB = { yaw:0, pitch:0 };
{ const v = /[?&]view=(-?[\d.]+)(?:,(-?[\d.]+))?/.exec(location.search); if (v) { ORB.yaw = +v[1]; ORB.pitch = +(v[2] || 0); } }
// 貼圖縮小（主人 2026-12-24：先縮小，不調高上限）：載入時才縮，檔案還是原本的大圖。body：身體最大邊；face：四張臉拼圖的邊長；全 3D 場景再加 coat：雨衣最大邊、atlas：花草合圖縮幾倍
const TEXS = { body:512, face:512, coat:FULL ? 256 : 0, atlas:FULL ? 0.5 : 1 };
function shrinkImg(im, k){ if (!im || !(k < 1)) return im; const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k)); const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, c.width, c.height); return c; }
function shrinkTex(t, px){ const im = t && t.image; if (px && im && Math.max(im.width, im.height) > px) { t.image = shrinkImg(im, px / Math.max(im.width, im.height)); t.needsUpdate = true; } }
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
// 檔案網址帶檔案指紋（art/hiker3d_files.json，tools/hiker3d_files.js 產生）：換檔只重新下載換掉的那個。程式檔帶跟這個檔一樣的 ?v=
const VQ = ((document.currentScript && document.currentScript.src || '').match(/\?v=\d+/) || [''])[0];
let FILES = {};
const art3 = f => 'art/' + f + (FILES[f] ? '?v=' + FILES[f] : '');
function script(src, ok, bad){ const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = bad; document.head.appendChild(s); }
function libLoad(){
  if (libOn) return; libOn = true;
  fetch('art/hiker3d_files.json').then(r => r.json()).then(j => { FILES = j; }).catch(function(){}).then(function(){
    script('vendor/three.min.js', function(){ T = window.THREE; script('js/moves3d.js' + VQ, function(){ if (!(SX.moves3d && SX.moves3d.backOut > 0)) return quit('nomoves'); ST.ready = true; loadModel(); if (FULL) loadReal(); }, function(){ quit('nomoves'); }); }, function(){ quit('nolib'); }); });
}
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
// 踏面的高度（腳踩的地方）：階梯段一階一階是平的，其他照坡度。heroY 是身體的高度（後腳離開才升），腳要踩的是這個
function tAt(d){
  const p = at(d), e0 = eAt(p.i), rise = eAt(p.i + 1) - e0; if (!stair(p.i)) return e0 + rise * p.f;
  const n = G.stepsOf(rise); return e0 + rise * Math.min(n - 1, Math.floor(p.f * n)) / n;
}
// 轉彎：頭、胸口、骨盆各轉前面的路要轉的多少（頭最多、最早），H3.lead 照前面 ahead 公尺的方向算。來源：Grasso 1998、Patla 1999、Courtine & Schieppati 2003（頭先轉約一步、最多約 25°）。yaw：沒有路的方向可用時，整個人轉 trail.js turn 的幾倍
const TURN = { yaw:0.25, head:0.8, chest:0.4, pelvis:0.12, ahead:2.2, max:0.45, flat:0.25, rate:0.35 };
// 起步、停下：身體慢慢從站姿換成走路（起步 start 秒、停下 stop 秒），停下時後面那隻腳抬一下收過來（不在地上滑）。來源：Jian 1993、Jaeger & Vanitchatchavan 1992
const STOP = { tS:0.6, tE:0.7, start:0.25, stop:0.45, lift:0.35, rel:0.5, flat0:0.5, flat:0.5, fade:0.85, land:0.5, flatT:0.25 };   // flat：停下時收過來的腳，從換到站姿的 flat0 成開始放平、花 flat 成（跟小腿一起直，腳踝才不會勾過頭）；
// fade、land：停下時前面那隻還在擺的腳，走路的比重從 fade 降到 land 之間放到地上，到 land 就算該踩（以前往前停住時還離地 2.7 公分，之後邊放下邊往後滑）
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
function inkMat(skin, wd){
  const m = new T.MeshBasicMaterial({ color:new T.Color(C.ink[0], C.ink[1], C.ink[2]), side:T.BackSide, skinning:skin });
  const w = wd || (skin ? HK.inkW / H3.rig.k : HK.inkW);   // 建材質時就算好（編譯是之後畫的時候才做，那時 H3 可能已經換掉，例如動作試衣間）
  m.onBeforeCompile = function(sh){ sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed += normalize(normal) * ' + w.toFixed(5) + ';');
    if (skin) sh.vertexShader = 'attribute float inkBack;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n if (abs(inkBack) > 0.01) { vec4 qb = projectionMatrix * (mvPosition - vec4(0.0, 0.0, 0.12 * inkBack, 0.0)); gl_Position.z = qb.z / qb.w * gl_Position.w; }'); };   // inkBack：鼻子的描邊往後推，只在超出臉的輪廓時看得到（沒有這個欄位的裝備當 0）；1＝推 12 公分，手和腕帶只推一點點（handInk、STRAP.ink）
  m.customProgramCacheKey = function(){ return (skin ? 'inkS' : 'ink') + w.toFixed(5); };
  return m;
}
// ───────── 登山客模型（art/hiker3d.glb，帶骨架）：有這個檔就用它，沒有就用上面程式做的身體。走路、爬階梯照同一套角度去轉模型的骨頭，節奏不變
let GLB = null;
let GLBIN = null;   // 模型檔的內容（手臂表核對指紋也用這一份，不重複下載）
function loadModel(){
  const bad = function(){ quit('nomodel'); };
  script('vendor/GLTFLoader.js', function(){ fetch(art3('hiker3d.glb')).then(r => { if (!r.ok) throw 0; return r.arrayBuffer(); }).then(function(b){ GLBIN = b;
    SX.moves3d.ready().then(function(){ new T.GLTFLoader().parse(b, '', function(g){ GLB = g.scene; faceLoad(); }, bad); }); }).catch(bad); }, bad);
}
// ───────── 登山客的臉：頭骨下掛一片很薄、順著臉彎的透明面，貼主人用 Gemini 畫的五官（正常、眨眼、開心、累，四張拼成一張圖，用貼圖位移切換）
// 模型的臉已經抹成一片平的膚色。位置照模型量的（模型原本的座標，身高 1.8）：五官中心 y 1.51（帽沿下面看得到的那塊，主人的五官圖在遊戲裡對過）、最前面 z 約 0.35（遊戲裡實測），左右往後彎
const FACE = { ids:['normal', 'blink', 'happy', 'tired'], cy:1.51, z:0.352, w:0.2, h:0.2, bx:3.5, by:3, gap:0.006, blink:[3, 5], blinkT:0.12, canvas:TEXS.face, cell:TEXS.face / 2, pn:16 };
// 五官在一格裡怎麼擺（原圖 512 見方）：照上下切成幾條，每條從原圖第 y0～y1 列剪下來，以（cx, cy）為中心放大 sx、sy 倍、往下移 dy；ink：線條往外加粗幾格；warm：把這條的線染成 FACE_WARM 幾成（原圖是紫灰色，加粗後看起來發灰）；line：嘴巴只是一條線的那幾張（FACE_LINE）另外用的數字，收窄、嘴角翹一點。
// 臉在手機上只有四十幾個像素寬，原圖的鼻子、嘴巴線只剩四分之一個像素，看不見；加粗到跟主人過關的那張臉差不多的比例。圖還是 Gemini 畫的那四張
const FACE_PART = [ { y0:0, y1:218, cx:253, cy:150, sx:1.14, sy:1.22, dy:24, ink:1 }, { y0:218, y1:325, cx:253, cy:300, sx:1.1, sy:1, dy:12, ink:2.5, warm:0.8 },
  { y0:325, y1:512, cx:253, cy:350, sx:1.1, sy:1.1, dy:9, ink:4, line:{ sx:1, sy:1.7, dy:9, ink:5, warm:0.8 } } ], FACE_LINE = ['normal', 'blink'], FACE_WARM = '#7a4434';
function faceDraw(g0, m, x0, y0, id){
  const k = FACE.cell / 512, q = m.naturalWidth / 512, n = 12;
  const cv = document.createElement('canvas'), g = cv.getContext('2d'); cv.width = cv.height = FACE.cell; g.imageSmoothingQuality = 'high';   // 每條先畫在自己的小畫布上（染色只染到這條的線），再貼到那一格
  for (const p0 of FACE_PART) { const p = p0.line && FACE_LINE.indexOf(id) >= 0 ? Object.assign({}, p0, p0.line) : p0; g.clearRect(0, 0, FACE.cell, FACE.cell);
    for (let i = 0; i <= n; i++) { const a = i / n * TAU, r = i < n ? p.ink : 0;   // 先往四周各錯開一點畫一圈（線變粗），最後正中間再畫一次
      g.drawImage(m, 0, p.y0 * q, 512 * q, (p.y1 - p.y0) * q, (p.cx - p.cx * p.sx + Math.cos(a) * r) * k, (p.cy + p.dy + (p.y0 - p.cy) * p.sy + Math.sin(a) * r) * k, 512 * p.sx * k, (p.y1 - p.y0) * p.sy * k); }
    if (p.warm) { g.globalCompositeOperation = 'source-atop'; g.globalAlpha = p.warm; g.fillStyle = FACE_WARM; g.fillRect(0, 0, FACE.cell, FACE.cell); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; }
    g0.drawImage(cv, x0, y0); }
}
let FC = null;   // { mesh, tex, cur, next, until }
function faceLoad(done){
  done = done || faceSet;
  const im = [], cv = document.createElement('canvas'); cv.width = cv.height = FACE.canvas; let left = FACE.ids.length, ok = false;
  FACE.ids.forEach((id, k) => { const m = new Image(); m.onload = function(){ faceDraw(cv.getContext('2d'), m, (k % 2) * FACE.cell, (k >> 1) * FACE.cell, id); if (k === 0) ok = true; if (--left === 0 && ok) done(cv); };
    m.onerror = function(){ if (--left === 0 && ok) done(cv); }; m.src = art3('hiker3d_face_' + id + '.webp'); });   // 沒有正常那張：不貼臉，照舊
}
// 給一張 FACE.canvas 見方（每格 FACE.cell；新的臉圖每張 512，不縮小，線性取樣）、2×2 拼好的五官圖（左上正常、右上眨眼、左下開心、右下累）
function faceSet(cv){
  const t = new T.CanvasTexture(cv); t.encoding = T.sRGBEncoding; t.premultiplyAlpha = true; t.anisotropy = 4; t.repeat.set(0.5, 0.5); t.offset.set(0, 0.5); ST.texMB += cv.width * cv.height * 4 * 1.34 / 1048576;
  if (FC) { FC.tex.dispose(); FC.tex = t; FC.mesh.material.map = t; FC.mesh.material.needsUpdate = true; return; }
  FC = { tex:t, mesh:null, cur:'normal', want:'normal', next:0, until:0 }; if (H3 && H3.rig) faceAttach();
}
function faceAttach(){
  if (!FC || FC.mesh || !H3.rig || !H3.rig.head) return;
  const n = FACE.pn, pos = [], uv = [], idx = [];
  let fp = null; GLB.traverse(o => { if (!fp && o.userData && o.userData.facePatch) fp = o.userData.facePatch; });   // 模型自己帶的臉上的點（貼著臉皮，模型座標）
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) { const u = i / n, v = j / n, x = (u - 0.5) * FACE.w, y = FACE.cy + (v - 0.5) * FACE.h, q = fp && fp.length === (n + 1) * (n + 1) * 3 ? (j * (n + 1) + i) * 3 : -1;
    if (q >= 0) pos.push(fp[q], fp[q + 1], fp[q + 2]); else pos.push(x, y, FACE.z + FACE.gap - FACE.bx * x * x - FACE.by * (y - FACE.cy) * (y - FACE.cy)); uv.push(u, v); }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i; idx.push(a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1); }
  const g = new T.BufferGeometry(); g.setIndex(idx); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.computeVertexNormals();
  // 貼圖先乘好透明度再縮小（premultiplyAlpha），混色也照這樣混：不然縮小時會混進透明處的黑色，眼睛周圍髒成一圈黑
  const m = new T.Mesh(g, new T.MeshToonMaterial({ map:FC.tex, gradientMap:toonGM(), transparent:true, blending:T.CustomBlending, blendSrc:T.OneFactor, blendDst:T.OneMinusSrcAlphaFactor, alphaTest:0.05, depthWrite:false, polygonOffset:true, polygonOffsetFactor:-2 }));
  // 臉圖晚到時人可能正在走路或做動作：先把整副骨架（不只走路用的骨頭，動作會動到的髖、脊椎、脖子也算）擺回原始姿勢、走路骨頭擺回站好，照站好的頭掛上去，再全部擺回來
  const RG = H3.rig, bones = []; GLB.traverse(o => { if (o.isBone) bones.push(o); }); const sv = bones.map(b => [b.position.clone(), b.quaternion.clone(), b.scale.clone()]);
  GLB.traverse(o => { if (o.isSkinnedMesh) o.skeleton.pose(); }); if (RG.all) RG.all.forEach(r => r.b.quaternion.copy(r.r));
  m.frustumCulled = false; m.renderOrder = 2; GLB.add(m); GLB.updateMatrixWorld(true); H3.rig.head.attach(m); FC.mesh = m;
  bones.forEach((b, i) => { b.position.copy(sv[i][0]); b.quaternion.copy(sv[i][1]); b.scale.copy(sv[i][2]); }); GLB.updateMatrixWorld(true);   // 先放在模型座標，再掛到頭骨下（保持位置），頭轉臉跟著轉
}
// 耳朵的描邊往後推一點：耳垂比臉頰和脖子凸出來，原本它的描邊會整圈浮在皮膚上（耳朵旁那圈深色怪線）；推到皮膚後面，就只在頭的輪廓外看得到。範圍是模型座標（公尺），back 的單位跟 inkBack 一樣
const EAR = { x:0.092, y:[1.455, 1.545], z:[0.06, 0.125], back:0.35 };
function earInk(P, v){ for (let i = 0; i < P.count; i++) { const y = P.getY(i), z = P.getZ(i); if (Math.abs(P.getX(i)) > EAR.x && y > EAR.y[0] && y < EAR.y[1] && z > EAR.z[0] && z < EAR.z[1]) v[i] = Math.max(v[i], EAR.back); } }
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
  let rb = null, aid = ''; GLB.traverse(o => { if (!rb && o.userData && o.userData.refBox) rb = o.userData.refBox; if (!aid && o.userData && o.userData.atlasId) aid = o.userData.atlasId; });   // atlasId：這套貼圖的編號（背包跟身體同一張貼圖時對得上才用）   // 模型可以自己帶縮放用的框（換了外形、骨架不變時，遊戲裡大小位置跟以前一樣）
  const root = GLB, bx = rb ? new T.Box3(new T.Vector3(rb[0], rb[1], rb[2]), new T.Vector3(rb[3], rb[4], rb[5])) : new T.Box3().setFromObject(root), k = HK.tall / (bx.max.y - bx.min.y), hold = new T.Group(), all = [], Q = new T.Quaternion();
  root.position.set(-(bx.min.x + bx.max.x) / 2, -bx.min.y, -(bx.min.z + bx.max.z) / 2); hold.add(root); hold.scale.setScalar(k); hold.rotation.y = Math.PI; H3.g.add(hold);   // 模型的正面朝 +z，登山客往 -z 走
  H3.rig = { k, hold, atlasId:aid }; atabLoad();   /* 手臂表一做好模型就開始讀（第一個動作開始前要讀好） */ GLB.traverse(o => { if (o.userData && o.userData.hatFaces) H3.rig.hatFaces = o.userData.hatFaces; }); const gi = new T.Quaternion(); AQ = { a:new T.Quaternion(), b:new T.Quaternion(), v:new T.Vector3() };
  root.traverse(o => { if (o.isBone) all.push(o); });
  const meshes = []; root.traverse(o => { if (o.isMesh) meshes.push(o); });
  for (const m of meshes) { const old = m.material, sk = !!m.isSkinnedMesh;
    if (old.map) { shrinkTex(old.map, TEXS.body); const im = old.map.image || {}, pot = n => n > 0 && (n & (n - 1)) === 0; ST.texMB += im.width * im.height * 4 * 1.34 / 1048576;
      if (rb && pot(im.width) && pot(im.height)) { old.map.generateMipmaps = true; old.map.minFilter = T.LinearMipmapLinearFilter; old.map.magFilter = T.LinearFilter; old.map.anisotropy = 4; old.map.needsUpdate = true; } }   // 衣服格子遠看不閃（三線性取樣）：只給帶 refBox 的新模型、邊長是 2 的次方的貼圖；舊模型照原本載入的樣子，不重送顯示卡
    m.material = new T.MeshToonMaterial({ map:old.map || null, vertexColors:!!m.geometry.attributes.color, gradientMap:toonGM(), skinning:sk }); m.frustumCulled = false;
    let ib = null; if (sk) root.traverse(o => { if (o.userData && o.userData.inkBack) ib = o.userData.inkBack; });
    if (ib && m.geometry.index) { const ix = m.geometry.index.array, v = new Float32Array(m.geometry.attributes.position.count); for (let i = ib[0] * 3; i < (ib[0] + ib[1]) * 3; i++) v[ix[i]] = 1; earInk(m.geometry.attributes.position, v); m.geometry.setAttribute('inkBack', new T.BufferAttribute(v, 1)); }
    const h = sk ? new T.SkinnedMesh(m.geometry, inkMat(true)) : new T.Mesh(m.geometry, inkMat(true)); if (sk) h.bind(m.skeleton, m.bindMatrix); h.frustumCulled = false; m.parent.add(h); }
  // 每根要轉的骨頭記下：站好時的方向（指向下一節）和站好時的朝向，都換算到登山客自己的座標
  H3.g.updateMatrixWorld(true); H3.g.getWorldQuaternion(gi); gi.invert();
  const mk = b => { if (!b) return null; const kid = b.children.find(c => c.isBone), a = b.getWorldPosition(new T.Vector3());   // d：站好時指向下一節的方向（沒有下一節的骨頭沒有）；p：站好時的位置；r：站好時自己的轉角
    return { b, d:kid ? kid.getWorldPosition(new T.Vector3()).sub(a).applyQuaternion(gi).normalize() : null, q:b.getWorldQuaternion(new T.Quaternion()).premultiply(gi), p:H3.g.worldToLocal(a.clone()), r:b.quaternion.clone() }; };
  for (let i = 0; i < 2; i++) { const L = i === 0;
    H3.rig[i] = { thigh:mk(findBone(all, L, ['upleg', 'thigh', 'upperleg'], [])), shin:mk(findBone(all, L, ['leg', 'shin', 'calf'], ['upleg', 'thigh', 'upperleg'])),
      arm:mk(findBone(all, L, ['upperarm', 'arm'], ['fore', 'lower'])), fore:mk(findBone(all, L, ['forearm', 'lowerarm'], [])), hand:findBone(all, L, ['hand'], ['tip', 'thumb', 'index', 'middle', 'ring', 'pinky']),
      foot:mk(findBone(all, L, ['foot'], [])), toe:mk(findBone(all, L, ['toe'], [])) }; }
  H3.rig.spine = mk(findBone(all, null, ['spine'], [])); H3.rig.head = findBone(all, null, ['head'], ['top', 'end']); faceAttach();
  const RG = H3.rig; RG.hips = mk(findBone(all, null, ['hips', 'pelvis'], [])); RG.spine1 = mk(findBone(all, null, ['spine1'], [])); RG.chest = mk(findBone(all, null, ['chest', 'spine2'], [])); RG.neck = mk(findBone(all, null, ['neck'], [])); RG.headR = mk(RG.head); RG.bag = mk(findBone(all, null, ['bag'], [])); RG.pad = mk(findBone(all, null, ['pad'], []));
  RG.all = [RG.hips, RG.spine, RG.spine1, RG.chest, RG.neck, RG.headR, RG.bag, RG.pad]; for (let i = 0; i < 2; i++) for (const k of ['thigh', 'shin', 'foot', 'toe', 'arm', 'fore']) RG.all.push(RG[i][k]); RG.all = RG.all.filter(Boolean);
  // 腳底：靴子底的點（掛在腳掌、腳趾骨上的頂點，最低的那一層），量腳跟在哪、腳底多高（平地走路照這個滾腳跟、腳掌）
  const skm = meshes.find(m => m.isSkinnedMesh); let feet = 0;
  if (skm && RG.hips) { const ps = skm.geometry.attributes.position, si = skm.geometry.attributes.skinIndex, sw = skm.geometry.attributes.skinWeight, bs = skm.skeleton.bones, v = new T.Vector3();
    for (let i = 0; i < 2; i++) { const B = RG[i]; if (!B.foot || !B.toe || !B.thigh || !B.shin) continue; const ids = [bs.indexOf(B.foot.b), bs.indexOf(B.toe.b)], pts = [];
      for (let j = 0; j < ps.count; j++) { let w = 0; if (ids.includes(si.getX(j))) w += sw.getX(j); if (ids.includes(si.getY(j))) w += sw.getY(j); if (ids.includes(si.getZ(j))) w += sw.getZ(j); if (ids.includes(si.getW(j))) w += sw.getW(j);
        if (w >= 0.5) pts.push(H3.g.worldToLocal(v.fromBufferAttribute(ps, j).applyMatrix4(skm.matrixWorld)).clone()); }
      if (pts.length < 20) continue;
      // 模型站好時靴底有點往前斜（腳跟比腳尖高）：量腳跟、腳尖最低的點，整隻腳轉 b0 讓靴底平貼，再量腳跟、腳踝、腳趾根的位置
      let hp = null, tp = null; for (const q of pts) { if (q.z > B.foot.p.z && (!hp || q.y < hp.y)) hp = q; if (q.z < B.toe.p.z && (!tp || q.y < tp.y)) tp = q; }
      const b0 = Math.atan2(hp.y - tp.y, hp.z - tp.z), cb = Math.cos(b0), sb = Math.sin(b0), rot = q => new T.Vector3(q.x, q.y * cb - q.z * sb, q.y * sb + q.z * cb), fp = rot(B.foot.p), tj = rot(B.toe.p);
      let y0 = 1e9, hz = -1e9; const rp = pts.map(rot); for (const q of rp) y0 = Math.min(y0, q.y); for (const q of rp) if (q.y < y0 + 0.01) hz = Math.max(hz, q.z);
      let zt = 1e9; for (const q of rp) zt = Math.min(zt, q.z);
      B.ft = { b0, y0:0, au:hz - fp.z, ay:fp.y - y0, lf:hz - tj.z, hb:tj.y - y0, tip:fp.z - zt, L1:B.thigh.p.distanceTo(B.shin.p), L2:B.shin.p.distanceTo(B.foot.p) }; feet++; }
  }
  RG.walk = feet === 2; H3.S = 1.2; H3.kw = 1;
  // 裝備要掛的骨頭：站好時每根骨頭在模型座標裡的位置（之後什麼時候穿上都照這個掛，不用等站好）
  RG.root = root; RG.skin = skm; RG.bones = {}; RG.rest = new Map(); root.updateMatrixWorld(true); const ri = new T.Matrix4().copy(root.matrixWorld).invert();
  for (const b of all) { RG.bones[b.name] = b; RG.rest.set(b, new T.Matrix4().multiplyMatrices(ri, b.matrixWorld)); }
  gripSetup(RG); RG.fix = fixSetup(root);
  H3.am.visible = false; const Lf = H3.loft; if (HK.torso) for (let c = 0; c < 7; c++) { const n = [HK.torso, HK.leg, HK.leg, HK.foot, HK.foot, HK.arm, HK.arm][c].length; for (let r = 0; r < n; r++) Lf.ring(c, r, 0, 1, 0, 0, 1, 0, 0, 0); }   // 程式做的身體收起來，只留登山杖（動作試衣間沒有程式做的身體，不用收）
}
// 一根骨頭站好時的資料（跟 attachModel 裡的 mk 一樣）：d 指向下一節、q 站好時的朝向、p 位置（登山客座標）、r 自己的轉角
// 輔助骨（修正關節彎到底時內側擠進去、外側變瘦）：名字＝「關節骨名_fix」，是那根關節的兄弟（同一個父骨、同一個位置），網格上關節附近的點分一些權重給它。
//   設定放在 glb 這根骨頭的 extras（GLTFLoader 放進 userData）：k＝跟著關節轉幾成（0～1），axis＝只取繞這個軸（骨頭自己的座標）的那部分（沒有就整個轉角都取），
//   off＝關節每彎 1 弧度，輔助骨往哪邊移多少（骨頭自己的座標，公尺），a0＝彎過幾弧度才開始移。每格擺完姿勢後跑 fixTick，任何有這種骨頭的模型（登山客、寵物）都一樣
function fixSetup(root){
  const all = [], by = {}, out = []; root.traverse(o => { if (o.isBone) { all.push(o); by[o.name] = o; } });
  for (const b of all) { const m = /^(.+)_fix$/.exec(b.name), j = m && by[m[1]], u = b.userData || {}; if (!j) continue;
    const ax = u.axis ? new T.Vector3().fromArray(u.axis).normalize() : null;
    out.push({ b, j, jr:j.quaternion.clone(), br:b.quaternion.clone(), bp:b.position.clone(), k:u.k == null ? 0.5 : u.k, ax, off:u.off ? new T.Vector3().fromArray(u.off) : null, a0:u.a0 || 0 }); }
  return out;
}
const FX = { q:null, s:null, v:null };
function fixTick(list){
  if (!list || !list.length) return; if (!FX.q) { FX.q = new T.Quaternion(); FX.s = new T.Quaternion(); FX.v = new T.Vector3(); }
  for (const f of list) { const d = FX.q.copy(f.jr).invert().multiply(f.j.quaternion); if (d.w < 0) { d.x = -d.x; d.y = -d.y; d.z = -d.z; d.w = -d.w; }   // 關節離站好轉了多少（自己的座標）
    let ang = 2 * Math.acos(Math.min(1, d.w));
    if (f.ax) { const tw = d.x * f.ax.x + d.y * f.ax.y + d.z * f.ax.z; ang = 2 * Math.atan2(tw, d.w); FX.s.setFromAxisAngle(f.ax, ang * f.k); }   // 只取繞 axis 的部分（swing–twist 拆開）
    else FX.s.identity().slerp(d, f.k);
    f.b.quaternion.copy(f.jr).multiply(FX.s).multiply(FX.q.copy(f.jr).invert()).multiply(f.br);   // 在關節的座標裡轉 k 成，套在輔助骨站好的朝向上
    f.b.position.copy(f.bp); if (f.off) { const e = Math.max(0, Math.abs(ang) - f.a0); if (e > 0) f.b.position.add(FX.v.copy(f.off).multiplyScalar(e).applyQuaternion(f.jr)); } }
}
function mk0(b){
  if (!b) return null; const gi = H3.g.getWorldQuaternion(new T.Quaternion()).invert(), kid = b.children.find(c => c.isBone), a = b.getWorldPosition(new T.Vector3());
  return { b, d:kid ? kid.getWorldPosition(new T.Vector3()).sub(a).applyQuaternion(gi).normalize() : null, q:b.getWorldQuaternion(new T.Quaternion()).premultiply(gi), p:H3.g.worldToLocal(a.clone()), r:b.quaternion.clone() };
}
// 把一根骨頭轉到指著 (x, y, z)（登山客自己的座標）：從站好的方向轉過去，再換成骨頭自己的轉角
let AQ = null;
function aim(r, x, y, z){
  if (!r) return;
  AQ.a.setFromUnitVectors(r.d, AQ.v.set(x, y, z).normalize()).multiply(r.q);              // 想要的朝向（登山客座標）
  r.b.parent.getWorldQuaternion(AQ.b); H3.g.getWorldQuaternion(r.b.quaternion).invert().multiply(AQ.b).invert().multiply(AQ.a);   // 上一節現在的朝向（登山客座標）反過來，乘上想要的朝向＝這根骨頭自己的轉角
}
// 把一根骨頭從站好的朝向再轉 R（登山客座標）
function setQ(r, R){
  if (!r) return;
  AQ.a.copy(R).multiply(r.q); r.b.parent.getWorldQuaternion(AQ.b); H3.g.getWorldQuaternion(r.b.quaternion).invert().multiply(AQ.b).invert().multiply(AQ.a);
}
const rq = (x, y, z, a) => new T.Quaternion().setFromAxisAngle(new T.Vector3(x, y, z), a);
// ───────── 平地走路（主人 2026-12-22：腳跟、腳掌踩下的時機、各關節的轉動幅度要精修）
// 一個循環＝hero.ph 走 2π（兩步）。每隻腳自己的相位 f：0 腳跟著地 → 腳掌放平 → 身體越過腳 → 腳跟離地 → 腳尖蹬地（duty）→ 抬腳往前擺 → 1 下一次腳跟著地。左右腳差半圈，
// 一隻腳著地的時間比一半長，所以換腳時有一小段兩腳都在地上。踩著地的那點在地上不動（身體每循環往前 S，那點在身上就每循環往後 S），腳不滑。
// 幅度參考真人走路的量測（Perry & Burnfield《Gait Analysis》第 2 版，2010；慢走：Lelas 等 2003；背重背包：Kinoshita 1985、Attwells 等 2006），調成背大背包慢慢走：
// 身體多前傾、手擺小、膝蓋著地後多彎一點、兩腳都在地上的時間長一點。角度都是弧度
// 主人 2026-12-23（年輕定案 A）：走路、爬階梯上半身挺直、頭抬高（只改 lean、head；手腳、步伐、節奏、速度不動）。爬階梯留一點自然前傾
const WALK = { ph0:0.9, duty:0.58, flat:0.1, heelOff:0.34, hs:0.23, to:-0.95, lift:0.01, yv:0.65, e0:0.014, land:0.55, toeRelax:0.3, fwd:0, toeUp:0.85, swTo:0.55, clrUp:0, clrT:0.3, clrS:0,   // toeUp：擺動走到幾成開始把腳尖翹成落地的角度；clrUp：擺動時鞋底比 FOOT.clr 再多離地幾公尺、clrT：離地後擺動幾成內加滿、clrS：墊高的量快到 0 時前後幾公尺慢慢收（0＝到 0 就停，膝蓋會一格停住）；swTo：擺動走到幾成開始從大腿、膝蓋的曲線換回落腳路線
  knee:[[0, 0.07], [0.12, 0.31], [0.3, 0.14], [0.45, 0.16], [0.58, 0.25]],   // 踩著地那隻腳的膝蓋彎多少：骨盆照這個高度放（另一隻腳的膝蓋就照腳的位置算出來）
  kneeSw:[[0.78, 0.6], [0.9, 0.28], [1, 0.1]], reach:[0.06, 0.78, 0.88, 0],   // 擺動快結束時膝蓋慢慢伸直，骨盆提早放低讓前腳踩得到（後腳從腳尖離地前 reach[3] 到離地後 reach[0] 慢慢不管、reach[1]～[2] 慢慢加回來；reach[3]＝0：後腳腳尖還踩著時骨盆一定讓它踩得到，上坡時才不會腳尖還沒離地就浮起來）
  pelvis:{ rot:0.05, obl:0.05, tilt:0.1, tiltA:0.02, sway:0.02 }, lean:-0.02, leanA:0.015, thorax:0.04, head:0.04,
  arm:{ mid:0.12, amp:0.19, lag:0.03, out:0.14, elbow:0.38, elbowA:0.14 }, soft:0.006, knee0:[0.05, 0.05], rise:30 };   // 第 7 輪第三步（主控 2026-12-24）：著地膝蓋約 5°（knee0、knee 第一格）、擺腿膝蓋約 60°（lift、yv、e0：腳擺動時抬低一點）
// 上階梯（主人 2026-12-22：參考真人走路修正）：前腳掌／整個腳掌先踩上下一階（不用腳跟），膝蓋先彎約 57° 再慢慢伸直把身體撐上去（踩住那段的前 35%），
// 後腳推一下才離開；擺動時腳先抬到要踩的那階上面再往前放（不會踢到階梯邊）。一步踩一階的節奏照舊（trail.js 的 hero.ph 已經跟踏面對齊）。
// eL：腳踩上去時身體走到這一階的哪裡（0～1）；腳掌中心放在下一階的正中間。來源：McFadyen & Winter 1988、Riener 2002、Protopapadaki 2007
const STAIR = { key:'s', stair:true, ph0:0.135, eL:0.7, duty:0.64, reachS:0.82, flat:0.06, heelOff:0.42, hs:0.0, to:-0.75, lift:0.03, toeRelax:0.3, fwd:0, clr:0.03,
  knee:[[0, 1.0], [0.12, 0.8], [0.35, 0.18], [0.5, 0.14], [0.64, 0.5]], kneeSw:[[0.8, 1.5], [0.9, 1.2], [1, 1.0]], reach:[0.06, 0.8, 0.9, 0],   // reach[3]＝0：後腳腳尖還踩著時骨盆一定讓它踩得到（以前 0.1，後腳早一點離地，腳尖在該踩的時候浮起 5～7 公分）
  pelvis:{ rot:0.04, obl:0.04, tilt:0.14, tiltA:0.02, sway:0.02 }, lean:0.06, leanA:0.02, thorax:0.03, head:-0.02,
  arm:{ mid:0.14, amp:0.12, lag:0.03, out:0.14, elbow:0.45, elbowA:0.1 }, soft:0.006, knee0:[0.09, 0.08], rise:30 };
// 上坡、下坡（gd：坡度，正＝上坡）：上坡身體多往前傾、腳著地時髖膝踝都多彎一點（每度坡約多 1°）、腳跟早點離地；下坡身體比較直、踩著地時膝蓋多彎（重心放低、步子穩）、腳跟輕踩。
// 來源：Lay 2006、McIntosh 2006、Schwameder 1999。步頻、步幅都不動
const SLOPE = { upLand:0.18, upLean:0.2, dnLean:-0.1, upKnee:0.12, dnKnee:0.14, upHeel:-0.08, dnHs:-0.1, upHs:-0.25, upLift:0.04, full:0.2, dnTh:0.3, dnHeel:0.06, soft:0.01 };   // soft：坡上骨盆在兩隻腳之間換得更平滑；dnTh：下坡腳跟離地後腳掌少翻幾成（坡本身已經讓腳尖朝下十幾度，照平地的角度再加上去，離地時腳掌幾乎直立、腳踝往下折到 29 度）；dnHeel：下坡腳跟早一點離地；upLift：上坡擺動的腳多抬高（公尺，坡上前面的地比較高，30% 坡以前腳尖會擦進坡面 2 公分）；upHs：上坡腳跟著地時腳尖翹得少（陡坡幾乎整個腳掌一起著地；以前 30% 坡腳跟著地後要 5 格才放平，腳底浮 1.4 公分、邊放平邊滑）
// 這一段階梯的樣子（tread：一階多深、rise：一階多高，公尺）→ 爬階梯的參數：一步跨很遠時腳踩著的時間短一點（腳搆得到）、腳掌還是落在踏面中間；
// 台階淺、陡（rise／一步 ≥ 0.4）照爬階梯的膝蓋彎法，深而緩的台階慢慢換成平地走路的彎法
function stairParams(stepL, rise){
  const S = 2 * stepL; if (S <= STAIR.reachS && rise / stepL >= 0.4) return STAIR;
  const W = Object.assign({}, STAIR), k = clamp(rise / stepL / 0.4, 0, 1);
  W.duty = clamp(STAIR.reachS / S, 0.5, STAIR.duty); W.eL = 1.5 - W.duty - (1.5 - STAIR.duty - STAIR.eL) * k * k;   // 深而緩的台階：腳踩著的那段放在身體正下方前後各一半（像平地）；陡台階：身體在後腳腳尖上面時前腳才踩上去
  W.knee = STAIR.knee.map(([f, v], j) => [f * W.duty / STAIR.duty, lerp(crv(WALK.knee, f * W.duty / STAIR.duty), v, k * k)]); W.lean = lerp(WALK.lean, STAIR.lean, k);
  W.kneeSw = STAIR.kneeSw.map(([f, v]) => [f, lerp(crv(WALK.kneeSw, f), v, k * k)]);   // 快踩下去時膝蓋彎多少也照台階陡不陡（深台階腳要伸得比較直才搆得到）
  return W;
}
// 平地穩定走路自己一份（主控 2026-12-25 s19 小試B：以前坡、起步、停下、轉彎都拿平地走路 WALK 當底，改一個數字全部跟著動）。FLAT 只放跟 WALK 不一樣的數字，
// 只在平地、走路比重滿、沒在轉彎時用：走路比重 mv 在 FLATMIX.mv 之間、轉彎 |lead| 小於 FLATMIX.lead、坡度 |gd| 小於 FLATMIX.gd 慢慢換過去（kf：1＝全用 FLAT）
const FLAT = { fwd:-0.03 }, FLATMIX = { mv:[0.9, 1], lead:0.15, gd:0.04 };
// 平地走路兩手手肘往外（主控 2026-12-25 s19 平地全過）：手肘繞「肩膀→手腕」那條線往外轉 deg 度，手和杖不動，上臂不再壓進腰側（身體 559e3f2a 量的，13 度起兩手 0 對）。
// 只在平地走路用：走路比重 mv 從 ARMOUT.mv[0] 到 [1] 慢慢加上去（起步、停下、待機漸變），轉彎、坡照 FLATMIX 的比重淡掉，階梯不用
const ARMOUT = { back:0.25, deg:13, mv:[0.4, 1], lift:0.9, f:0.1 };   // f：平地走路杖插地時上臂少往前幾弧度（肩膀一圈擺 39 度，標準 ≤34）   // lift：平地走路杖擺動時提起來的高度乘幾（杖尖最高離地 10.2 公分，標準 10）
// 平地小步（腳踝組 2026-12-27）：大部分的山一步只有 0.38 公尺，是真人平常走路的一半多一點。FOOT 的曲線是真人整步的，小步照著擺：腳跟抬太高、後腳膝蓋被推彎、大腿反而往前，往前擺時腳又伸過頭、在半空縮回來。
// 所以步子小的時候換成這一組。步子（一個循環走多遠，登山客座標）在 S[0] 以下全用、S[1] 以上完全照 FOOT，中間慢慢換；再乘平地的比重（flatMix），坡、轉彎、起步、停下換回去（停在 haltAt 給的地方時起步、停下不換：換的那一格前腳會跳 3 公分）。
// 每隻腳自己記用幾成（B.kf）：只在腳掌平貼地面那段換（兩組曲線在那段一模一樣），一步走到一半忽然停下、轉彎也不會換，腳不會跳
const SMALL = { S:[0.85, 1.2], v:{ toeUp:0.52, swTo:0.58, clrUp:0.005, clrT:0.12, clrS:0.015 },
  th:[[0, 0], [0.15, -3.7], [0.3, -9], [0.45, -16], [0.6, -28], [0.75, -40], [0.88, -49.5], [1, -59]], swTh:[[0, 11.5], [0.1, 14.5], [0.21, 18.5], [0.34, 24], [0.5, 26.5], [0.66, 25], [0.82, 20], [1, 10]], swKn:[[0, 58], [0.1, 61.5], [0.21, 64], [0.34, 59], [0.5, 47], [0.66, 36], [0.82, 24], [1, 9]] };
const fcv = (W, k, x) => W.kf > 0 ? lerp(crv(FOOT[k], x), crv(SMALL[k], x), W.kf) : crv(FOOT[k], x);
function flatMix(mv, lead, gd){ return sm(clamp((mv - FLATMIX.mv[0]) / (FLATMIX.mv[1] - FLATMIX.mv[0]), 0, 1)) * (1 - sm(clamp(Math.abs(lead) / FLATMIX.lead, 0, 1))) * (1 - sm(clamp(Math.abs(gd) / FLATMIX.gd, 0, 1))); }
function walkSlope(gd, kf, S){
  const W0 = walkSlope0(gd), ks = Object.keys(FLAT); if (!(kf > 0) || !ks.length) return W0;
  const W = Object.assign({}, W0); for (const k of ks) W[k] = lerp(W0[k], FLAT[k], kf); W.ks = kf * (1 - sm(clamp((S - SMALL.S[0]) / (SMALL.S[1] - SMALL.S[0]), 0, 1))); return W;
}
function smallW(B, W, f){
  if (W.stair) return W; if (B.kf == null || (f >= W.flat && f < W.heelOff)) B.kf = W.ks || 0; if (!(B.kf > 0)) return W;
  const w = Object.assign({}, W); for (const k in SMALL.v) w[k] = lerp(W[k], SMALL.v[k], B.kf); w.kf = B.kf; w.w0 = W; return w;
}
function walkSlope0(gd){
  const u = clamp(gd / SLOPE.full, 0, 1), d = clamp(-gd / SLOPE.full, 0, 1); if (u < 1e-3 && d < 1e-3) return WALK;
  const W = Object.assign({}, WALK), k = u * SLOPE.upKnee + d * SLOPE.dnKnee;
  W.lean = WALK.lean + u * SLOPE.upLean + d * SLOPE.dnLean; W.heelOff = WALK.heelOff + u * SLOPE.upHeel; W.hs = Math.max(0, WALK.hs + d * SLOPE.dnHs + u * SLOPE.upHs); W.lift = WALK.lift + u * SLOPE.upLift; W.land = WALK.land - u * SLOPE.upLand; W.soft = WALK.soft + (u + d) * SLOPE.soft; if (d > 0) { W.thS = d * SLOPE.dnTh; W.heelOff = WALK.heelOff - d * SLOPE.dnHeel; W.kneeSw = WALK.kneeSw.map(([f, v]) => [f, v + d * SLOPE.dnKnee]); }
  W.knee = WALK.knee.map(([f, v]) => [f, v + k * (f < 0.5 ? 1 : 0.5)]); return W;
}
function crv(K, x){   // 關鍵格之間用平滑曲線接（速度也連續）
  let k = 0; while (k < K.length - 2 && x > K[k + 1][0]) k++;
  const a = K[k], b = K[k + 1], h = b[0] - a[0], t = clamp((x - a[0]) / h, 0, 1), m = j => j <= 0 || j >= K.length - 1 ? 0 : (K[j + 1][1] - K[j - 1][1]) / (K[j + 1][0] - K[j - 1][0]) * h;
  return (2 * t * t * t - 3 * t * t + 1) * a[1] + (t * t * t - 2 * t * t + t) * m(k) + (-2 * t * t * t + 3 * t * t) * b[1] + (t * t * t - t * t) * m(k + 1);
}
// 一隻腳在相位 f 時：腳跟往前多少 u、離地 y（都從腳跟著地那一刻的位置算）、腳掌仰角 th（腳尖朝上為正）、腳趾仰角 tt。S：一個循環身體走多遠
const TOESW = { max:0.35, t:0.15, clr:0.012, lv:0.62, lvT:[0.13, 0.45, 0.85], ease:1.3 };   // ease：腳趾彈回來的曲線往後挪一點（剛離地那幾格被「腳尖不能進地」卡住，之後別一格掉太多）   // 擺動的腳：腳趾往上彎最多 max（弧度，約 20°），腳尖離地後 t（擺動的幾成）內彈回到這裡；腳尖鞋底離地至少 clr（公尺，不擦地）。腳掌（主人 2026-12-23 准）：腳尖離地後 lvT[0] 內腳跟少抬 lv（腳掌放平幾成），lvT[1]～lvT[2] 再慢慢換回原本的姿勢準備著地；腳掌繞腳踝轉，腳踝走的路線不變（膝蓋不變）
function footAt(f, S, F, W){
  W = W || WALK; const b = W.duty;
  if (f < b) {
    if (f < W.flat) { const x = W.stair ? (1 - f / W.flat) ** 2 : 1 - sm(f / W.flat); return { u:-S * f, y:0, th:W.hs * x, tt:W.hs * x }; }   // 腳跟著地：繞腳跟把腳掌放平（平地、坡：開頭、結尾都慢，腳踝 0°→−6° 不會一下拍下去）
    if (f < W.heelOff) return { u:-S * f, y:0, th:0, tt:0 };                                                       // 腳掌平貼
    const x = (f - W.heelOff) / (b - W.heelOff), ju = F.lf - S * f;                           // 腳跟離地：繞腳趾根轉，腳趾平貼地面不動
    if (W.stair) { const th = W.to * x * x; return { u:ju - F.lf * Math.cos(th) + F.hb * Math.sin(th), y:F.hb - F.lf * Math.sin(th) - F.hb * Math.cos(th), th, tt:0 }; }
    const th = fcv(W, 'th', x) * Math.PI / 180 * (W.thS == null ? 1 : 1 - W.thS * sm(x)), mc = FOOT.mcap * Math.PI / 180, bw = FOOT.mcw * Math.PI / 180, bb = -th, bt = bb < mc - bw ? bb : bb > mc + bw ? mc : mc - (mc + bw - bb) * (mc + bw - bb) / (4 * bw), tt = Math.min(0, th + bt), Lt = F.au + F.tip - F.lf;   // 平地、坡：腳掌照 FOOT.th；腳趾根彎到 mcap 以後腳趾也跟著抬，繞腳尖轉（腳尖在地上不動）
    const Ju = ju + Lt - Lt * Math.cos(tt) - F.hb * Math.sin(tt), Jy = -Lt * Math.sin(tt) + F.hb * Math.cos(tt);
    return { u:Ju - F.lf * Math.cos(th) + F.hb * Math.sin(th), y:Jy - F.lf * Math.sin(th) - F.hb * Math.cos(th), th, tt };
  }
  // 抬腳往前擺：從腳尖離地接到下一次腳跟著地，位置、速度都接得上（三次曲線），中間抬高 lift
  const e = 1e-4, p0 = footAt(b - e, S, F, W), q0 = footAt(b - 2 * e, S, F, W), t = (f - b) / (1 - b), tau = 1 - b;
  const h00 = 2 * t * t * t - 3 * t * t + 1, h10 = t * t * t - 2 * t * t + t, h01 = -2 * t * t * t + 3 * t * t, h11 = t * t * t - t * t;
  const H = (a0, d0, a1, d1) => h00 * (a0 + d0 * e) + h10 * tau * d0 + h01 * a1 + h11 * tau * d1;
  const th0 = W.thr == null ? H(p0.th, (p0.th - q0.th) / e, W.hs, W.stair ? -2 * W.hs / W.flat : 0) : p0.th * (1 - sm(clamp(t / W.thr, 0, 1))) + W.hs * sm(clamp((t - 0.45) / 0.55, 0, 1));   // 腳尖離地後很快勾回來（不拖地），快著地時腳跟往下、腳尖翹起
  const L = TOESW.lvT, th = th0 * (1 - TOESW.lv * sm(clamp(t / L[0], 0, 1)) * (1 - sm(clamp((t - L[1]) / (L[2] - L[1]), 0, 1))));   // 腳跟少抬、腳掌早一點放平（開頭、結尾速度都接得上）
  const tt = Math.max(th * sm(clamp((f - b) / W.toeRelax, 0, 1)), Math.min(0, th) * sm(clamp((t - 0.25) / 0.35, 0, 1))), r0 = p0.tt - p0.th;   // r0：腳尖離地那一刻腳趾往上彎多少
  // 腳掌繞腳踝轉（th0 → th）：腳踝走的路線跟原本一樣（膝蓋、大腿完全不變），腳跟往下、腳趾根往上
  const y = H(p0.y, (p0.y - q0.y) / e * (W.yv == null ? 1 : W.yv), 0, 0) + W.lift * 16 * t * t * (1 - t) * (1 - t) + (W.e0 || 0) * Math.sin(Math.PI * clamp(t / 0.35, 0, 1)) + F.au * (Math.sin(th0) - Math.sin(th)) + F.ay * (Math.cos(th0) - Math.cos(th));
  const u = H(p0.u, (p0.u - q0.u) / e, 0, -S * (W.land == null ? 1 : W.land)) + F.au * (Math.cos(th0) - Math.cos(th)) - F.ay * (Math.sin(th0) - Math.sin(th));
  // 腳趾彎回來，但腳尖不能低過地面（剛離地時腳還很低）：腳趾根的高度 Jy，腳趾長 Lt，腳尖鞋底離地至少 TOESW.clr
  const Jy = y + F.lf * Math.sin(th) + F.hb * Math.cos(th), Lt = F.au + F.tip - F.lf; let tm = -1.5;
  for (let k = 0; k < 3; k++) tm = Math.asin(clamp((TOESW.clr - Jy + F.hb * Math.cos(tm)) / Lt, -1, 1));
  if (!W.stair) return { u, y, th, tt:th + r0 * (1 - sm(clamp(t / FOOT.back, 0, 1))) };   // 平地、坡：腳趾根離地後慢慢彈回 0（腳掌角度在 walkPose 照目標腳踝角重算）
  return { u, y, th, bd:Math.min(tt - th, TOESW.max), tt:Math.min(tt, Math.max(th + Math.min(tt - th, lerp(r0, TOESW.max, Math.pow(sm(clamp(t / TOESW.t, 0, 1)), TOESW.ease))), tm)) };   // 腳趾離地後很快彈回來（主人 2026-12-23：擺動時腳趾最多彎 20°，以前彎到 70°）；剛離地時腳趾比腳掌平（腳還很低，腳趾往下會插進地裡）
}
// 坡上踩著的後段，腳踝快勾過頭時腳跟早一點離地：骨盆高度還沒定之前，先照「這隻腳計畫的膝蓋」和「另一隻腳搆得到的高度」估這一格腳踝會勾幾度，超過才抬，抬到剛好在上限。
// 腳掌繞鎖住的腳趾根抬（腳趾不動），骨盆跟著新的腳踝高度算。陡坡腿已經快伸直時抬腳跟對腳踝幫助不大，最多抬到 k 倍為止
const PELH = 0.015, smin = (a, b, t) => { const h = PELH * sm(clamp(t / 0.5, 0, 1)), d = Math.abs(a - b); return Math.min(a, b) - (d < h ? (h - d) ** 2 / (4 * h) : 0); };   // 骨盆高度取低的那個：差不到 PELH 公尺時圓滑換過去（硬取低的，換手那一格骨盆突然開始往下掉，快落地那隻腿的膝蓋一格跳 4 度）。t：擺動走到幾成，剛離地時還是硬取，不會一離地就壓低
// 腳印表的擺動腳：骨盆為了讓它踩得到最高能在哪（這份姿勢 wk）。離地那一格把當時的落差記住（K.d），之後只照這一步走了幾成放低。算腳跟抬多少（heelUp）和算骨盆高度都用這一個
// 走路記憶：一格一格往下傳的量都放這裡，不各自掛在骨架上。主人（host）＝一隻腳、整個人，或腳印表裡的一隻腳（表收掉就跟著作廢）；層（k）＝平地走法 w、階梯走法 s、腳印表反算 fp。
// 開始：這一層這一格有在算，memOpen 就打開（上一格也有算就接著用，中間斷過就是全新的一份）。結束：這一層斷了一格，或 memReset 換了編號（換山、傳送、換動作），整份一起作廢，不用一個一個清
// 只要讀、不算新的，用 memSee（不會讓舊的活下去；已經作廢的拿到空的）
const MEM0 = Object.freeze({});
function memLive(m){ return !!m && m.g === (H3.mg || 0) && m.t >= H3.tk - 1; }
function memOpen(host, k){ const M = host.mem || (host.mem = {}); if (!memLive(M[k])) M[k] = { g:H3.mg || 0 }; M[k].t = H3.tk; return M[k]; }
function memSee(host, k){ const m = host.mem && host.mem[k]; return memLive(m) ? m : MEM0; }
function dipTop(L, wk){ const E = L.E, C0 = E.c0 || (E.c0 = {}), K = C0[wk] || (C0[wk] = {}), y0 = memSee(H3, wk).y; if (K.k !== E.sid) { K.k = E.sid; K.v = null; K.d = y0 == null || L.rqL == null ? 0 : Math.max(0, y0 - L.rqL) + FPR.dipM; K.q0 = Math.max(FPR.dip[0], E.q); }
  return { K, top:L.rqL == null ? null : L.rqL + K.d * (1 - s5(clamp((E.q - K.q0) / Math.max(0.1, FPR.dip[1] - K.q0), 0, 1))) }; }
function heelUp(L, O, gr){
  const { F, W, H, f } = L, [c, w] = ANKLE.st, ju = F.lf - F.au, jy = F.hb - F.ay, th0 = L.st.th, y0 = L.g + L.ay, bu = L.u + ju * Math.cos(th0) - jy * Math.sin(th0), by = y0 + ju * Math.sin(th0) + jy * Math.cos(th0), kn = crv(W.knee, f), Z = memSee(O.B, W.key || 'w').dp9;
  let dn = 0, t = 0, nw = null; if (!O.E && O.f >= O.W.duty) { t = (O.f - O.W.duty) / (1 - O.W.duty); dn = (O.dn + Math.max(0, L.g - gr(0))) * sm(t); if (O.nw && Z && Z.f != null && O.f >= Z.f) nw = O.nw.yE + Z.d * (1 - s5(O.nw.t)) + 0.3 * (1 - O.nw.k); }   // 擺動腳快落地時骨盆往下放（跟下面算骨盆高度的兩條一樣）
  const oy = O.E && !O.E.on ? dipTop(O, W.key || 'w').top : null, hip = req => { let y = Math.min(req, O.req); if (oy != null) y = Math.min(y, oy);   // 對面是腳印表的擺動腳：骨盆正在為它的落腳點往下放，照同一條往下放的線算（不能拿上一格的骨盆高度：這格腳跟抬多、骨盆就低，下一格又抬少，兩個姿勢每格輪流跳）
    if (dn > 0) y = smin(y, req - dn, t); return nw == null ? y : smin(y, nw, O.nw.t); };
  const at = th => { const u = bu - ju * Math.cos(th) + jy * Math.sin(th), Y = by - ju * Math.sin(th) - jy * Math.cos(th), req = L.rq(u, Y, kn), a = u + H.z, h = H.y + hip(req) - Y, D = Math.min(Math.hypot(a, h, L.dx), F.L1 + F.L2), kg = Math.acos(clamp((D * D - F.L1 * F.L1 - F.L2 * F.L2) / (2 * F.L1 * F.L2), -1, 1));
    return { u, Y, req, df:th - Math.atan2(a, h) + Math.asin(clamp(F.L1 * Math.sin(kg) / D, -1, 1)) }; };
  const d0 = at(th0).df; if (d0 <= c - w) return; const want = d0 > c + w ? c : c - (c + w - d0) * (c + w - d0) / (4 * w);
  let lo = 0, hi = Math.min(ANKLE.up, ANKLE.k * (d0 - want)); for (let k = 0; k < 14; k++) { const m = (lo + hi) / 2; if (at(th0 - m).df > want) lo = m; else hi = m; }
  { const G = L.B.hu9 || (L.B.hu9 = {}), k = W.key || 'w', p = G[k]; if (p && p.t >= H3.tk - 1 && f >= p.f) { const m = ANKLE.vf * (f - p.f); hi = clamp(hi, p.v - m, p.v + m); } G[k] = { t:H3.tk, f, v:hi }; }   // 骨盆為另一隻腳往下放得快時，剛好的角度會一格跳到大很多的解：慢慢抬過去，膝蓋才不會一格頂彎
  const th = th0 - hi * sm(clamp((f - W.flat) / W.flat, 0, 1)), q = at(th); L.st.th = th; L.u = q.u; L.ay = q.Y - L.g; L.req = q.req;
}
// 擺平地走路的姿勢。S：一個循環走多遠（登山客座標）；gr(u)：前面 u 那裡的地面比腳下高多少。回傳整個人要移多少（左右 x、上下 y）
const ANKLE = { df:0.335, st:[0.315, 0.018], up:0.45, k:3, vf:4.5 };   // vf：腳跟提早抬的量每圈最多變幾弧度（約每格 3 度）；st：平地、坡踩著時腳踝往上勾超過 st[0]−st[1]（約 17°）腳跟就開始抬，最多勾到 st[0]（約 19°）；up：腳跟最多為這個多抬幾弧度；k：抬的量最多是超出角度的幾倍（膝蓋快打直時抬腳跟對腳踝幫助很小，只會把膝蓋一下頂彎）
// 腳踝、腳趾根照真人平地走路的曲線（主人、主控 2026-12-24：腳踝、腳掌不像真人。Perry《Gait Analysis》、Winter 平地走路：著地 0°→放平 −6°→往前 +10°→蹬地腳尖離地 −15～−18°→擺動中段回到 0°）
// ank：目標腳踝角（相位、度，往上勾為正；真人 62% 腳尖離地，換到這裡的 duty）。th：腳跟離地到腳尖離地這段腳掌仰角（x＝這段走了幾成、度），照目標腳踝角量出來的
// mcap：腳趾根最多彎幾度（登山靴 20～30°），彎到了就換成繞腳尖轉（腳尖在地上不動）；back：離地後腳趾根擺動的幾成內慢慢彈回 0；clr：擺動時鞋底（腳尖、腳跟）離地至少幾公尺，不夠就把腳踝抬高（靠膝蓋、髖抬腳，不靠勾腳）
const FOOT = { slT:0.5, ank:[[0, 0], [0.047, -5], [0.094, -4], [0.187, 3], [0.281, 7], [0.374, 10], [0.43, 11], [0.468, 9], [0.515, 2], [0.561, -9], [0.58, -12], [0.6, -12], [0.63, -6], [0.66, -2], [0.72, -1], [0.78, 0], [1, 0]],   // 擺動前段刻意比資料早回到 0、下壓也收小（資料是 −17～−18°，這裡 −12°；66% 約 −2°）：硬底登山靴壓不下去那麼多，鞋子不用勾高、膝蓋不必彎到 70° 以上（主控 2026-12-24）
  swTh:[[0, 4], [0.21, 16], [0.34, 23], [0.5, 28], [0.66, 29], [0.82, 27], [1, 24]], swKn:[[0, 55], [0.1, 61], [0.21, 64], [0.34, 58], [0.5, 44], [0.66, 27], [0.82, 10], [1, 5]], swW:[0.1, 0.4],   // 擺動：大腿（對垂直線）、膝蓋照 Perry 的曲線（擺動的幾成、度）；swW：離地後幾成內接過來、最後花幾成（從 WALK.swTo 起）慢慢換回原本算好的落腳路線（落腳點不變）
  th:[[0, 0], [0.12, -4.5], [0.25, -8.5], [0.38, -13.2], [0.51, -23.8], [0.64, -35.6], [0.77, -45.7], [0.9, -58.4], [1, -66]], mcap:28, mcw:6, back:0.4, clr:0.02 };   // mcw：腳趾根快彎到 mcap 時，前後 mcw 度慢慢停下（主控 2026-12-25 s19 平地全過：以前一格從 24.5 直接卡到 28，腳趾根一格轉速突變 3.4 度）   // 腳踝往上勾最多幾弧度（AAOS 20°，留一點餘裕）
// 坡上擺動的腳：從離地那一刻腳真正的樣子（位置、角度、速度）到落地那一刻的樣子，畫一條五次曲線，頭尾的位置和速度都接得上，中間往上拱。
// 以前坡上照平地的大腿、膝蓋曲線放，離地 3 格、落地前 3 格各硬接一次：腳踝一格轉 9～12 度，看起來像瞬移。
// k：坡度多少（弧度）開始用、多少用滿，平地 0＝完全照原本的。t＝擺動走了幾成。
// 高度（公尺）：lift 中間拱多高、up／dl 上坡／下坡再多拱多少、dn／ul 下坡／上坡後段多抬多少（先往前到位再放下）；clr 離地後幾成內鞋尖要高到 FOOT.clr，cw 這條下限的圓角。
// 往前：e 量離地速度用多短的一段；vE 落地那一刻腳還往前走的速度（身體速度的幾成；一點都不走的話腳太早伸到定位，腿會先打直）；dip 骨盆放低的餘裕。
// 腳踝：vf 離地前量轉速用多長一段；rel 離地後花幾成回到中立；land 從第幾成開始轉成落地的角度、lu 上坡提早多少；df 擺動中最多往上勾幾弧度（再高就靠膝蓋彎）、dw 圓角。
// 腳印表管的步：q2 落腳處有坡度時從第幾成開始轉成落地的角度；st 階梯踏面上腳掌轉平時的圓角（弧度）。
const SLSW = { k:[0.03, 0.1], lift:0.04, up:0.04, dl:0.005, dn:0.015, rel:0.45, land:0.38, lu:-0.1, q2:0.45, df:0.45, dw:0.12, st:0.16, clr:0.1, cw:0.004, cs:0.012, dip:0.02, e:0.004, vf:0.05, ul:0.015 };
const LDN = { t:0.14, vb:0.25 }, ldB = S => sm(clamp((S - SMALL.S[0]) / (SMALL.S[1] - SMALL.S[0]), 0, 1)), ldT = S => LDN.t * (1 - ldB(S));   // 大步不提早停，落地時還有 vb 倍走路速度（步子大時腿已經快伸直，腳太早停在前面，骨盆會突然往下沉）。 擺動最後這幾成：腳在地面上已經停住（前後左右、朝向都不動），只剩往下放。以前一路往前滑到相位 0 才停，鞋底先碰地就在地上拖
const slK = a => sm(clamp((Math.abs(a || 0) - SLSW.k[0]) / (SLSW.k[1] - SLSW.k[0]), 0, 1));   // 坡度 a（弧度）用幾成
const hm5 = (t, a, v, b, w) => { const q = s5(t); return a * (1 - q) + b * q + v * t * (1 - t) ** 3 * (1 + 3 * t) - (w || 0) * (1 - t) * t ** 3 * (4 - 3 * t); };   // 五次曲線：起點 a（速度 v）、終點 b（速度 w），兩頭加速度 0
// 腳的前後中心（fwd）只在這隻腳抬起來擺動時換成新的值（落地時剛好換完）；踩著地時不變，腳不會在地上滑（主控 2026-12-25 s19 小試B）
function legFwd(B, W, f){ const z = B.fz || (B.fz = { v:W.fwd, s:W.fwd, f:null }); if (f >= W.duty) { if (z.f == null || z.f < W.duty) z.s = z.v; z.v = z.s + (W.fwd - z.s) * sm((f - W.duty) / (1 - W.duty)); } z.f = f; return z.v; }
// ───────── 階梯腳印（改法 E，2026-12-26 主控同意：節拍、速度、後腳離開才升都不動，只改 3D 腳落在哪、怎麼擺過去）─────────
// 進出階梯、階梯上：每隻腳離地那一刻定「這一步腳跟踩在沿路哪裡」（odo 的單位，登山客座標），踩著時釘在那裡不動；平地那份和階梯那份姿勢都照同一個腳印放，再照比重混（混合段不會滑）。
// 1. 落點：往前推這隻腳落地時人在哪、下次離地時人在哪，落在「落地搆得到、離地也搆得到」的範圍裡、整隻鞋在同一階上、離原本的落點最近。
// 2. 擺動：沿著要經過的台階一階一階升，每一處都比鞋底下面的台階高 clr，最後才往下踩；腳尖貼著立面時先抬夠再往前。
// 3. 哪隻腳該踩、該擺：照 hero.ph，平地和階梯兩份的相位起點、著地比例照「走了多遠」換（wl 公尺），不照時間（停著時不會自己偏掉）。
// 4. 停下：還在空中的腳不取消這一步，落在現在搆得到、離原本落點最近的地方（照時間落下）；再走時相位說它該在空中、留著會搆不到就再抬一次。
//    停住時兩隻腳留在各自的腳印上（可以一高一低），身體高度照走路那份，後腳放平。
// 5. 一格走超過 jump 成步幅（卡頓、切回前景、換山）：整個清掉重來。
// 只有這一步會碰到階梯（落點附近到這隻腳下一次落地之間有立面）或階梯比重還沒歸零時才接手；平地、坡完全不經過。離開階梯後，前後都是平的那一步一離地就交回原本的走法。
const FPR = { sfA:0.94, sfIn:0.3, sfOut:0.15, soN:400, soE:0.5, sw0:[0.01, 0.2, 0.8], svL:0.08, svM:2.5, ank:[-0.87266, 0.34907], back:0.4, fwd:0.15, see:2.4, gap:1, tol:1.05, edge:0.004, ux:[0.1, 1], uxMax:0.5, clr:0.03, hw:0.16, he:[0.25, 0.15], hn:60, slk:[0.08, 0.1], aLim:0.02, aCap:0.4, hip:0.82, hipIn:0.90, reach:0.97, mrg:0.01, jump:0.25, wl:0.19, dh:0.02, stride:1.24, land:0.4, fin:0.12, rise:0.6, rel:1e-3, sMax:2.5, yk:0.3, kStop:0.2, stopT:0.1, ankSw:0.09, ankT:0.45, flatQ2:0.85, toeMin:0.01, toeSl:1.5, dip:[0.3, 0.8], dipM:0.03, pre:0.1, lock:0.03, tp:1.5, sw:0.4, out:1, outN:2, hsOut:0.087, upLv:0.02, dfx:0.384, dfr:0.052, ldE:[0.6, 0.95], dfl:0.988, dfw:0.008, dfz:[-0.12, -0.02], dfs0:0.15, ycW:0.02, dfm:-1.2, dfs:-0.5, dfe:0.9978, toeLk2:0.3, toeSl2:0.3, upMax:0.06, upDn:0.005, upUp:0.01, upQ:0.2, pN:21, pX:2, pK:[8, 5], pLow:0.03, pMax:0.15, pS:0.1, pSw:0.99, pHs:0.25, pHl:0.7, pFold:150, pFm:0.15, pLate:0.2, vPast:0.55, slW:0.16, pv:1.25, ez:1.35, hnG:0.01, soL:0.15 };   // soL 交回平地走法後，離地多遠內把「快伸直就放軟」加進來
const s5 = x => x * x * x * (10 + x * (6 * x - 15));
// 沿路 a～b（登山客座標，相對身體）每公分取一點地面高度；R[k]＝從 a 到這一點經過幾個立面
function fpScan(gr, a, b){ const n = Math.max(2, Math.round((b - a) / 0.01) + 1), G = new Float32Array(n), R = new Int16Array(n); for (let k = 0; k < n; k++) G[k] = gr(a + k * 0.01); R[0] = 0; for (let k = 1; k < n; k++) R[k] = R[k - 1] + (Math.abs(G[k] - G[k - 1]) > FPR.dh ? 1 : 0); return { a, n, G, R, ix:x => clamp(Math.round((x - a) / 0.01), 0, n - 1) }; }
// 看前面的地面（遊戲和試衣間都只有這個可看）：回傳 st(d)＝前面 d（登山客座標）那裡是不是階梯，是就回那一段爬階梯的參數 W、一圈多長 S。
// 現在腳下這一段（hr.stepL > 0）：一直到立面不再連著為止。更前面的：兩個以上立面、間隔 gap 以內才算一段，從第一個立面往回一階的深度開始（trail.js 的階梯段就是這樣切）。
// 只看得到一個立面的（一段只有一階的長踏面）先不算，踩進去以後照 hr.stepL
// 腳下這一階多深：一階走一步（半圈長）還是走兩步（一圈長），照身體前後兩個立面的距離認；身後沒有立面（剛踏上第一階）就當一圈長
function fpTread(gr, xs, Ss){ if (!xs.length) return Ss; const S = fpScan(gr, -Ss * FPR.tol, xs[0].x - 0.02); for (let k = S.n - 1; k > 0; k--) if (S.R[k] > S.R[k - 1]) { const d = xs[0].x - (S.a + k * 0.01); return Math.abs(d - Ss / 2) < Math.abs(d - Ss) ? Ss / 2 : Ss; } return Ss; }
function fpLook(gr, hr, sc, Ws, Ss){
  const S = fpScan(gr, -0.05, FPR.see), xs = [], runs = []; for (let k = 1; k < S.n; k++) if (S.R[k] > S.R[k - 1]) xs.push({ x:S.a + k * 0.01, h:Math.abs(S.G[k] - S.G[k - 1]) });
  let i = 0; if (hr.stepL > 0) { const g = fpTread(gr, xs, Ss) * FPR.tol; let last = 0; while (i < xs.length && (xs[i].x - last <= g || (xs[i].x - last > FPR.gap && xs[i].x - last <= Ss * FPR.tol))) last = xs[i++].x; runs.push({ a:-1, b:last, W:Ws, S:Ss, tread:i >= 2 && xs[1].x - xs[0].x < FPR.tp * Ss / 2, x0:xs.length ? xs[0].x : null }); }
  while (i + 1 < xs.length) { const g = xs[i + 1].x - xs[i].x; if (g > FPR.gap) { i++; continue; } let j = i + 1; while (j + 1 < xs.length && xs[j + 1].x - xs[j].x <= g * FPR.tol + 0.02) j++; runs.push({ a:xs[i].x - g, b:xs[j].x, W:stairParams(g * sc, xs[i].h * sc), S:2 * g, tread:true, x0:xs[i].x }); i = j + 1; }
  return d => { for (const q of runs) if (d >= q.a && d < q.b) return q; return null; };
}
// 這份姿勢腳跟落在身體前面多遠（walkPose 也用這兩條）：階梯、平地（fwd＝legFwd 給的往前量）
const fpU0s = (B, F, W, S) => -B.thigh.p.z + (1.5 - W.eL) * S / 2 - F.lf / 2;
function fpU0f(B, F, W, S, fwd){ const ax = th => F.au * Math.cos(th) - F.ay * Math.sin(th), s0 = footAt(0, S, F, W), sb = footAt(W.duty - 1e-4, S, F, W.kf > 0 ? W.w0 : W); return -B.thigh.p.z + fwd - (ax(s0.th) + sb.u + ax(sb.th)) / 2; }
// 往前推：腳 i 落地時人走到哪（dL，相對現在）、那時階梯的比重（wL）和那裡的階梯（stL）；下次離地時人走到哪（dT）、比重（wT）、階梯（stT）。
// 相位每公尺走 1／一圈長度；不含 trail.js 剛進階梯對拍子那幾格（差最多半步，由搆得到的餘裕吸收）
function fpAhead(Q, look, i, ph, Wf, Ws, Sf, Ss, sy){   // sy：連 trail.js 在階梯段把相位對到台階上的那幾格也照著推（inc 最少 0.35 倍、半步內補上，跟 trail.js 同一條式子）
  const stp = 0.02, fr = x => ((x % 1) + 1) % 1; let d = 0, c = ph / TAU, sP = Q.sP, w = sm(clamp(sP / FPR.sw, 0, 1)), st = look(0), W1 = st ? st.W : Ws, f0 = fr(c + lerp(Wf.ph0, W1.ph0 + 1, w) + (i ? 0.5 : 0)), dL = null, wL = w, stL = st, SL = lerp(Sf, st ? st.S : Ss, w);
  let land = f0 < lerp(Wf.duty, W1.duty, w);   // 現在就踩著（再走）：只推離地
  if (land) dL = 0;
  for (let k = 0; k < 400; k++) { st = look(d); if (st) W1 = st.W; const C = st ? st.S : Sf;
    d += stp; { const dc = stp / C; let cc = dc; if (sy && st && st.x0 != null) { const g = st.S / 2, e = (((d - st.x0) / g) % 1 + 1) % 1; let er = (e + FPR.lock) / 2 - (c + dc); er -= 0.5 * Math.round(er / 0.5); cc = Math.max(dc * 0.35, dc + er * Math.min(1, stp / g * 2)); } c += cc; } sP = st ? sP + (1 - sP) * Math.min(1, stp / FPR.wl) : Math.max(0, Math.min(sP, FPR.sw) - FPR.sw * stp / (FPR.out * Sf)); w = sm(clamp(sP / FPR.sw, 0, 1)); const f = fr(c + lerp(Wf.ph0, W1.ph0 + 1, w) + (i ? 0.5 : 0));
    if (!land) { if (f < f0 - 0.5) { land = true; dL = d - stp * f / Math.max(1e-6, f + 1 - f0); wL = w; stL = st; SL = lerp(Sf, C, w); } } else if (f >= lerp(Wf.duty, W1.duty, w)) return { dL, wL, stL, SL, dT:d, wT:w, stT:st };
    f0 = f; }
  return { dL:dL == null ? d : dL, wL, stL, SL, dT:d, wT:w, stT:st };
}
// 落點（腳跟，相對現在的身體）。dL、dT 見上；raw＝原本的落點；from＝這隻腳現在的地方；yO＝另一隻腳踩的高度（相對身體）；nb＝照原本的走法，離地那一刻腳跟在身體後面哪裡（落點不要讓腳比這個再往後 slk[0] 以上，也不要比原本的落點再往前 slk[1] 以上）；
// stop＝停下時用：只管現在搆得到、離 raw 最近。回傳 nat＝這一步前後都是平的，照原本的落點
// tr：落地時人在一步一階的階梯段裡 → 這一步該踩「落地時身體所在那一階的上一階」（trail.js 對拍子對好以後就是這樣；tr＝拿來算身體在哪一階的那一點）。落點一定在那一階，不會少踩一階讓下一腳一次跨兩階
function fpPlace(gr, F, hz, dL, dT, raw, from, SL, yO, nb, stop, tr, dT2){
  const Lg = F.L1 + F.L2, R = FPR.reach * Lg, Hh = FPR.hip * Lg, Lf = F.au + F.tip, a = dL - FPR.back, S = fpScan(gr, Math.min(a, from == null ? a : from) - 0.02, Math.max(dL + 1.2 + Lf, dT + hz + FPR.fwd));
  if (!stop && S.R[S.ix(dT + hz + FPR.fwd)] === 0) return { h:raw, nat:true };
  let up = 1; const ok = h => S.R[S.ix(h - FPR.edge)] === S.R[S.ix(h + Lf + FPR.edge)] && (tr == null || S.R[S.ix(h + Lf / 2)] === S.R[S.ix(tr)] + up);
  const far = h => h > dL + hz + R - FPR.mrg - F.au;   // 落地那一刻腿伸直放平也搆不到（骨盆再低都沒用）
  const cost = h => { const y = S.G[S.ix(h + Lf / 2)], hh = Hh + Math.min(yO == null ? y : yO, y) - y, hi = Math.min(dL + hz + Math.sqrt(Math.max(0, R * R - hh * hh)) - FPR.mrg - F.au, stop ? 9 : raw + FPR.slk[1]), lo = stop ? -9 : dT + nb - FPR.slk[0];
    return stop ? 10 * Math.max(0, h - hi) + Math.abs(h - raw) : Math.max(0, lo - h, h - hi) + (from == null ? 0 : 4 * Math.max(0, Math.abs(h - from) - FPR.stride * SL)); };
  if (!stop && ok(raw) && cost(raw) < 1e-9) return { h:raw, nat:false };   // 原本的落點就合格：一公釐都不動
  if (!stop && tr != null) { const inn = from != null && S.R[S.ix(from + Lf / 2)] === S.R[S.ix(tr)], low = h => { const y = S.G[S.ix(h + Lf / 2)], hh = FPR.hipIn * Lg + Math.min(yO == null ? y : yO, y) - y; return inn && h > dL + hz + Math.sqrt(Math.max(0, R * R - hh * hh)) - FPR.mrg - F.au; };   // 剛要進階梯（這隻腳離地的地方跟落地時身體底下是同一層）：身體要蹲到腿長的 hipIn 以下才搆得到上一階，就先在階梯前踩一步
    let can = false; for (let h = a; h <= dL + 1.2 && !can; h += 0.01) can = ok(h) && !far(h) && !low(h); if (!can) { up = 0; let all = false; const back = dT2 + hz - Math.sqrt(Math.max(0, R * R - Hh * Hh)); for (let h = a; h <= dL + 1.2 && !all; h += 0.01) all = ok(h) && !far(h) && back <= h + F.au + FPR.mrg; if (!all) up = 1; } }   // 原地那層（進階梯第一步、階梯中間都一樣）：上一階腿伸直也搆不到，而且原地那層落地搆得到、到離地那一刻（人走到 dT2）也還搆得到才用，不然照原本那一階
  let best = null; for (let h = a; h <= dL + 1.2; h += 0.01) { if (!ok(h)) continue; const c = cost(h), dr = Math.abs(h - raw); if (!best || c < best.c - 1e-9 || (c < best.c + 1e-9 && dr < best.dr)) best = { h, c, dr }; }
  return { h:best ? best.h : raw, nat:false };
}
const fpX = (E, v) => lerp(E.P0, E.P1, sm(clamp((v - E.ux0) / (FPR.ux[1] - E.ux0), 0, 1)));   // 擺動到 v（0～1）時腳跟往前到哪
// 擺動路線（高度）：沿著腳要經過的台階，每一處都比鞋底下面最高的地方高 clr；快到立面前（hw 成擺動）就先升上去、過了才放下，頭 he[0]、尾 he[1] 成接回踩著的高度。
// 一階一階跟著升（先過這一階、快到下一階才再升），不是一離地就抬到最高：膝蓋不用縮到胸口。還是會碰到台階時：晚一點往前（ux0 往後挪），不夠再整段多抬 A
function fpSl(gr, c){ const a = fpScan(gr, c - FPR.slW, c), d = fpScan(gr, c, c + FPR.slW), ra = a.R[a.n - 1] > 0, rd = d.R[d.n - 1] > 0; return ra && rd ? 0 : Math.atan(ra ? (gr(c + 0.15) - gr(c)) / 0.15 : rd ? (gr(c) - gr(c - 0.15)) / 0.15 : (gr(c + 0.15) - gr(c - 0.15)) / 0.3); }
const fpXl = (E, v) => fpX(E, Math.min(1, v * (1 + (1 / FPR.ldE[1] - 1) * sm(clamp(v / FPR.ldE[0], 0, 1)))));   // 擺姿勢用的前後位置：擺動走到 ldE[1] 成時已經在落腳點正上方，剩下只往下放（前段跟 fpX 一樣，不會早一步撞到台階）
function fpH(E, v){ const n = FPR.hn, x = clamp(v, 0, 1) * n, k = Math.min(n - 1, Math.floor(x)); return lerp(E.hs[k], E.hs[k + 1], x - k) + E.A * Math.sin(Math.PI * v) ** 2; }
function fpPath(E, gr, yb, od, Lf, mid){
  const SS = fpScan(gr, Math.min(E.P0, E.P1) - od - 0.3, Math.max(E.P0, E.P1) - od + Lf + 0.3), sl = new Float32Array(SS.n); for (let k = 1; k < SS.n; k++) { const dG = SS.G[k] - SS.G[k - 1]; sl[k] = sl[k - 1] + (Math.abs(dG) > FPR.dh ? 0 : dG); } const sC = x => { const u = clamp((x - od - SS.a) / 0.01, 0, SS.n - 1), i = Math.min(SS.n - 2, Math.floor(u)); return lerp(sl[i], sl[i + 1], u - i); };   // 沿路只累計坡的升降：平地、踏面上都是 0
  const n = FPR.hn, w = Math.round(FPR.hw * n / 2), gA = x => gr(x - od) + yb - sC(x), top = x => Math.max(gA(x), gA(x + Lf / 2), gA(x + Lf)), box = a => a.map((q, k) => { let s = 0; for (let j = k - w; j <= k + w; j++) s += a[clamp(j, 0, n)]; return s / (2 * w + 1); });
  E.A = 0; E.ux0 = FPR.ux[0]; if (!E.hs) E.hs = new Float32Array(n + 1);
  for (; ; E.ux0 += 0.02) { const rq = [], hs = [], lo = []; for (let k = 0; k <= n; k++) rq.push(top(fpXl(E, k / n)) + FPR.clr);
    let e = rq.map((q, k) => { let m = q; for (let j = k - 2 * w; j <= k + 2 * w; j++) m = Math.max(m, rq[clamp(j, 0, n)]); return m; }); e = box(box(e));   // 往前後各看 hw：比附近最高的還高，再磨圓
    let A = 0; for (let k = 0; k <= n; k++) { const v = k / n, t = sm(clamp(v / FPR.he[0], 0, 1)) * (1 - sm(clamp((v - 1 + FPR.he[1]) / FPR.he[1], 0, 1))), tL = Math.min(t, 1 - sm(clamp((v - 1 + FPR.soE) / FPR.soE, 0, 1))), h = (v < 0.5 ? E.Y0 - sC(E.P0 + mid) : E.Y1 - sC(E.P1 + mid)) * (1 - t) + e[k] * t, sn = Math.sin(Math.PI * v) ** 2, nd = rq[k] - FPR.clr * (1 - tL), need = rq[k] - FPR.clr * (1 - t) - h; hs.push(h); lo.push(sn > 0.02 ? nd : v < 0.5 ? E.Y0 - sC(E.P0 + mid) : E.Y1 - sC(E.P1 + mid)); if (need > 1e-4 && sn > 0.02) A = Math.max(A, need / sn); }
    if (A <= FPR.aLim || E.ux0 >= FPR.uxMax) { const a9 = Math.min(A, FPR.aCap); fpSoft(hs.map((h, k) => h + a9 * Math.sin(Math.PI * k / n) ** 2), lo, w).forEach((h, k) => { E.hs[k] = h + sC(fpXl(E, k / n) + mid); }); E.A = 0; break; } }
}
// 擺動高度磨順：最高點、起點、終點不動，兩頭速度 0，每一處都不低於「剛好過得了」的高度 lo（前後各留 w 格，鞋尖鞋跟會斜），在這些限制裡找彎得最少的曲線（加減速最平均），不擠在幾格裡升降
function fpSoft(h, lo, w){
  const n = h.length - 1, pk = h.indexOf(Math.max(...h)), H = h.slice(), L = lo.map((v, k) => { let m = v; if (k > 2 && k < n - 2) for (let j = Math.max(3, k - w); j <= Math.min(n - 3, k + w); j++) m = Math.max(m, lo[j]); return Math.min(m, h[k]); }), top = h[pk], A = new Float64Array(n + 3), B = Float64Array.from(L);   // A＝H 前後各多一格（照鏡子），內圈不用判斷頭尾
  for (let k = 0; k <= n; k++) A[k + 1] = H[k];
  for (let it = 0; it < FPR.soN; it++) { A[0] = A[2]; let p2 = A[0], p1 = A[1], c = A[2], q1 = A[3];   // p2 p1 c q1 q2＝前兩格、前一格、這格、後一格、後兩格
    for (let k = 1; k < n; k++) { const q2 = k === n - 1 ? c : A[k + 3]; let v = c; if (k !== pk) { v = c + 1.7 * ((4 * (p1 + q1) - p2 - q2) / 6 - c); v = v < B[k] ? B[k] : v > top ? top : v; A[k + 1] = v; } p2 = p1; p1 = v; c = q1; q1 = q2; } }
  for (let k = 1; k < n; k++) H[k] = A[k + 1];
  return H;
}

function fpSeg(E, gr, yb, od, F, P1, q, tm, nat, natP, first){   // 從腳現在的地方開始一段新的擺動（離地、停下改落點、再走重定）
  E.P0 = q > 0 ? E.hD : E.h; E.Y0 = E.g; E.P1 = P1; E.Y1 = gr(P1 - od + F.lf / 2) + yb; E.on = false; E.p = 0; E.od0 = od; E.fin = false; E.sid = (E.sid || 0) + 1; E.q0 = q; E.q = q; E.tm = !!tm; E.natP = !!natP; E.pend = false; fpPath(E, gr, yb, od, F.au + F.tip, F.lf / 2);
  const S = fpScan(gr, Math.min(E.P0, E.P1) - od - 0.3, Math.max(E.P0, E.P1) - od + 0.6); E.slF = S.R[S.n - 1] > 0; E.slB = E.slC != null ? E.slC : fpSl(gr, E.P0 - od + F.lf / 2); E.slA = fpSl(gr, P1 - od + F.lf / 2);   // 附近有立面：腳掌不照「坡度」轉（踏面是平的）
  E.nat = !!nat && !(first && (slK(E.slA) || slK(E.slB)));   // first：這隻腳剛從平地走法交過來、要進階梯。起腳或落腳在坡上時，平地那條大腿、膝蓋曲線不合用（坡上一離地膝蓋一格彎 14 度），照腳印自己的路線擺
}
function fpTick(RG, hr, gr, yb, ph, Wf, Ws, Sf, Ss, wS){
  if (H3.warm || !RG[0].ft || !RG[1].ft) { RG.fp = null; return null; }
  const od = H3.odo || 0, clk = H3.clk || 0, sc = H3.g.scale.x; let Q = RG.fp;
  if (!Q || Math.abs(od - Q.od) > FPR.jump * Math.max(Sf, Ss) || od < Q.od - 1e-4) Q = RG.fp = { od, clk, yb, st:hr.stair, tg:hr.stair > 0.2 ? 1 : 0, sP:hr.stair > 0.2 ? 1 : 0, mv:hr.mv > 0.5, leg:[{}, {}] };
  const dd = od - Q.od, dt = clamp(clk - Q.clk, 0, 0.05); Q.od = od; Q.clk = clk; Q.dt = dt; Q.dd = dd; Q.dyb = Q.leg[0].act || Q.leg[1].act ? yb - Q.yb : 0; Q.yb = yb;   // 沒接手的時候（平地、坡）身體高度照原本的算，一點都不動
  if (hr.stair > Q.st + 1e-6) Q.tg = 1; else if (hr.stair < Q.st - 1e-6 && !(hr.stepL > 0)) Q.tg = 0; Q.st = hr.stair; if (Q.tg) { Q.leg[0].out = Q.leg[1].out = false; Q.nOut = 0; }
  if (!(hr.stepL > 0)) Q.sx = null; else if (Q.sx === undefined) Q.sx = -Infinity; else if (Q.sx === null) Q.sx = od;   // 這段階梯從沿路哪裡開始（一開始就在階梯上：-Infinity）：剛接手的腳踩在它之後，就是踩在階梯上，當場記下階梯步長（sl1）
  if (Q.tg) Q.sP += (1 - Q.sP) * Math.min(1, dd / FPR.wl); else Q.sP = Math.max(0, Math.min(Q.sP, FPR.sw) - FPR.sw * dd / (FPR.out * (H3.fpSf || Sf)));   // 出階梯：相位起點、著地比例照走的距離一直線換回平地的（out 圈平地步幅＝平台上兩步，每步補一半），不在一小段裡換完
  const wP = sm(clamp(Q.sP / FPR.sw, 0, 1)), Dc = lerp(Wf.duty, Ws.duty, wP), ph0 = lerp(Wf.ph0, Ws.ph0 + 1, wP), mv = hr.mv > 0.5, stop = Q.mv && !mv, go = !Q.mv && mv; Q.mv = mv; Q.rk = hr.mvS != null ? hr.mvS : 1; Q.wP = wP; Q.Dc = Dc; Q.ph0 = ph0; const beside = H3.bes;   // beside：停在兩腳交會那一刻（haltAt）
  if (!(hr.stepL > 0)) { H3.fpSf = Sf; if (!((hr.up || 0) > FPR.upLv)) H3.fpS0 = Sf; } const SfM = hr.stepL > 0 && !H3.cyT ? H3.fpS0 || H3.fpSf || Sf : Sf, mix = wS > FPR.rel || wP > FPR.rel || Q.tg > 0; Q.sLen = Dc * lerp(SfM, Ss, wP);   // SfM：平地一圈多長（階梯上記著進階梯前的）；mix：階梯比重還沒歸零
  for (let i = 0; i < 2; i++) { const E = Q.leg[i], O = Q.leg[1 - i], B = RG[i], F = B.ft, hz = -B.thigh.p.z, fc = (((ph / TAU + ph0 + (i ? 0.5 : 0)) % 1) + 1) % 1, K = B.u0K || {}, u0 = w => K.w != null && K.s != null ? lerp(K.w, K.s, w) : K.s != null ? K.s : K.w != null ? K.w : 0, yO = O.act ? (O.on ? O.g : O.Y1) - yb : null;
    const plan = hn => { const lk = fpLook(gr, hr, sc, Ws, Ss), a = fpAhead(Q, lk, i, ph, Wf, Ws, SfM, Ss), sL = a.stL || { W:Ws, S:Ss }, sT = a.stT || { W:Ws, S:Ss }, from = hn != null ? hn - od : E.on ? E.h - od : E.P0 - od, uS = fpU0s(B, F, sL.W, sL.S), uF = fpU0f(B, F, Wf, SfM, Wf.fwd), uT = fpU0s(B, F, sT.W, sT.S),
      r = fpPlace(gr, F, hz, a.dL, a.dT, a.dL + lerp(uF, uS, a.wL), from, a.stL ? a.SL : Math.max(a.SL, (E.on ? E.sl1 : E.sl0) || 0), yO, lerp(uF - SfM * Wf.duty, uT - sT.S * sT.W.duty, a.wT), false, a.stL && a.stL.tread ? a.dL - (0.5 - FPR.lock - 2 * a.stL.W.ph0) * a.stL.S / 2 : null, fpAhead(Q, lk, i, ph, Wf, Ws, SfM, Ss, true).dT); r.SL = a.stL ? a.SL : 0; r.h += od; r.pre = !!(lk(0) || lk(a.dL) || lk(a.dL + FPR.pre)); r.dLa = od + a.dL; r.dT = od + a.dT; if (r.nat) { const S = fpScan(gr, a.dT, a.dL + SfM + hz + FPR.fwd); r.far = S.R[S.n - 1] === 0; } return r; };
    const offAt = j => od + fpAhead(Q, fpLook(gr, hr, sc, Ws, Ss), j, ph, Wf, Ws, SfM, Ss, true).dT;   // 踩著的腳 j，人走到哪會離地（記在 off，骨盆高度照它留餘地）：另一隻腳離地時推一次；自己落地時也推一次（長按時兩隻腳會同時在空中）
    let just = false; const lift = (r, first) => { if (r.nat && !r.pre && !Q.tg && mix && (Q.nOut || 0) < FPR.outN) Q.nOut = (Q.nOut || 0) + 1;   // 平台上的前 outN 步還是腳印負責，下一步才交回
      else if (r.nat && !r.pre && (!mix || !Q.tg)) { for (const X of [E, O]) if (X.act && (X === E || X.on)) { X.act = false; X.sl1 = 0; X.out = true; X.pin = X.h; X.pinOd = od; X.pinN = (X.pinN || 0) + 1; } return; }   // 出階梯：兩隻腳都踩在平地上、這一步前後都是平的 → 兩隻腳在這一格一起交回平地走法（腳印和原本路線的差，walkPose 那邊踩著時整段留著、擺動時收掉）
      E.sl0 = E.sl1; E.sl1 = r.SL;   // 這一步從多長的階梯步跨出去（sl0）、落在多長的階梯步上（sl1，階梯外 0）：從階梯跨到外面那一步，「一步最多跨多遠」照出發的階梯步長算，不照外面的小步（以前落點被拉回身體後面）
      E.ez = E.pend ? FPR.ez : 1; E.W = Ws; E.rk0 = Q.rk; E.dLa = r.dLa; E.dTa = r.dT; fpSeg(E, gr, yb, od, F, r.h, 0, false, r.nat, false, first); E.pr = dd / Math.max(0.05, E.dLa - od); just = true;
      E.off = null; if (O.act && O.on) O.off = offAt(1 - i); };
    if (!E.act) { const N = B.hnK || {}; B.hnK = {};   // 用完就清：只認上一格的落點（以前上一段階梯留下的舊落點沒清，走到下一段階梯時混進來，踩著的腳一格往後跳；離上一段越遠跳越多）
      const half = wS < 1 && N.w == null && B.hnD != null, hn9 = (wS < 0.5 ? N.w : N.s) == null ? null : N.w != null && N.s != null ? lerp(N.w, N.s, wS) : half ? B.hnD : N.s != null ? N.s : N.w, hn = hn9 == null ? null : hn9 - (H3.s0o ? H3.s0o[i] : 0);   // s0o：剛再起步，這隻腳還踩在停下時的地方（比原本走法偏多少），接手時一起帶著，不然腳一格往前跳 7 公分
        // half＝兩份姿勢混著、階梯那份踩著、平地那份還在擺：真正的腳跟在兩份中間，照上一格畫出來的位置（hnD，腳跟已經碰地才有）接手，而且從剛落地開始放平（以前腳會一格跳過去）。還沒接手：照原本的走法；這隻腳離地那一刻看這一步會不會碰到階梯，會就接手（從它現在踩的地方開始）
      if (mix && !E.out && hn != null && fc < Dc) { E.act = true; E.on = true; E.lk = null; E.h = hn; E.sl1 = Q.sx != null && hn >= Q.sx ? Ss : 0; E.g = gr(hn - od + F.lf / 2) + yb; E.s = half ? 0 : fc / Dc; E.tk = { s:E.s }; E.pend = false; const S = fpScan(gr, hn - od - 0.2, hn - od + 0.5); E.slN = S.R[S.n - 1] > 0; }   // 階梯比重開始混進來：踩著的腳當場接手（釘在它現在踩的地方）
      else if (mv && E.fc != null && E.pst && fc >= Dc && hn != null) { const r = plan(hn); if ((mix && !E.out) || !r.nat || r.pre) { E.act = true; E.on = true; E.lk = null; E.h = hn; E.g = gr(hn - od + F.lf / 2) + yb; E.s = 0.999; { const S = fpScan(gr, hn - od - 0.2, hn - od + 0.5); E.slN = S.R[S.n - 1] > 0; } lift(r, true); } } }
    else if (E.on) {
      if (E.pst && fc >= Dc && !mv) E.pend = true;   // 停著那幾格相位越過離地點：再走時補抬
      if (go && beside && fc >= Dc) E.pend = true;   // 放在旁邊的那隻腳：接著把這一步走完
      if (go && fc >= Dc && !E.pend) { const a = fpAhead(Q, fpLook(gr, hr, sc, Ws, Ss), i, ph, Wf, Ws, SfM, Ss), Lg = F.L1 + F.L2; if (a.dT + hz - Math.sqrt((FPR.reach * Lg) ** 2 - (FPR.hip * Lg) ** 2) > E.h - od + F.au + FPR.mrg) E.pend = true; }   // 再走：留在原地之後會搆不到，就再抬一次走完這一步
      const sLim = E.s + FPR.sMax * dd / Math.max(0.05, Dc * lerp(SfM, Ss, wP));
      if (mv && fc >= Dc && (E.pst || E.pend || E.late)) { if (sLim >= 0.98 || E.pend) { E.late = false; lift(plan()); } else { E.late = true; E.s = sLim; } }
      else if (fc < Dc) { E.s = fc / Dc > E.s ? Math.min(fc / Dc, sLim) : E.s > 0.9 && fc / Dc < 0.1 ? E.s : fc / Dc; E.pend = false; E.late = false; } else E.s = E.s > 0.5 ? Math.max(E.s, Math.min(0.999, sLim)) : 0;
    }
    if (E.act && !E.on) {
      if (just) {} else if (stop) { const P1 = od + fpPlace(gr, F, hz, 0, 0, (beside && O.act && O.on ? O.h : E.P1) - od, null, 0, O.act && O.on ? O.g - yb : null, 0, true).h; E.dLa = od; if (Math.abs(P1 - E.P1) > 0.02) fpSeg(E, gr, yb, od, F, P1, E.q, true, E.nat, false); else { E.tm = true; E.natP = false; } }
      else if (go) { const r = plan(); E.dLa = r.dLa; if (Math.abs(r.h - E.P1) > 0.02) fpSeg(E, gr, yb, od, F, r.h, E.q, false, E.nat, false); else { E.tm = false; E.od0 = od - E.p * Math.max(0.05, E.dLa - od) / Math.max(1e-3, 1 - E.p); } }
      const wrap = E.fc != null && fc < E.fc - 0.5 && mv;
      {
        if (wrap && E.p < 1) E.fin = true;   // 相位比預估早到：剩下的在 fin 秒內走完（不一格跳到落點）
        if (E.tm || !mv) E.p = Math.min(1, E.p + dt / FPR.land);
        else E.p = Math.min(E.p + FPR.pv * (E.ez || 1) * Math.max(E.pr || 0, dd / Math.max(0.05, E.dLa - E.od0)) , clamp(Math.max(E.p, clamp((od - E.od0) / Math.max(0.05, E.dLa - E.od0), 0, 1) ** (E.ez || 1)) + (E.fin ? dt / FPR.fin : 0), 0, 1));
        if (E.p >= 1) { E.on = true; E.h = E.P1; E.g = E.Y1; E.slN = E.slF; E.s = 0; E.tk = null; E.off = offAt(i); E.fc = fc; E.pst = fc < Dc; continue; }
      }
      const v = E.p; E.q = E.q0 + (1 - E.q0) * v; E.h = fpX(E, v); E.hD = fpXl(E, v); E.g = fpH(E, v);   // hD：畫出來的腳跟在哪（比 h 早一點到）。擺到一半重定落點要從這裡出發，不然腳一格退回去
    }
    E.fc = fc; E.pst = fc < Dc; }
  Q.yk = clamp((Q.yk || 0) + (Q.leg[0].act || Q.leg[1].act ? 1 : -1) * dt / FPR.yk, 0, 1);   // 接手中：起步、停下混站姿時，身體高度照走路那份（腳踩在不同高的台階上，站姿那份的高度不對）；yk 秒內換過去
  return Q;
}

// 兩份姿勢混好以後，腿再反算一次：用混好的骨盆（髖關節現在在哪），把腳踝放到兩份姿勢算好的位置照比重取的那一點，鞋底、腳趾的角度也照比重取。每根骨頭各自混會讓腳踝偏掉（下沉、滑），這樣不會
function fpPelOne(RG, o, yb, yF, wS, gr){ const y9 = fpPel(RG, yb, o.y, yF, wS, gr); if (y9 !== o.y) { o.lt.forEach(t => { if (t.a) t.a.y += o.y - y9; }); fpSolve(o.lt, o.W, yb + y9); o.y = y9; } }
// 擺動的腳快要搆不到時（髖到腳踝超過 sfA 倍腿長），腿慢慢伸到底，不在一格裡打直：超過以後離「全長」的差照指數縮小，位置和斜率都接得上，永遠到不了全長；沒超過的一點都不變。
// w＝用多少：離地那一格 0、落地那一格 0（踩著的腳完全照原本的）
function softLen(d, L, w){ const a = FPR.sfA * L, h = Math.min(d, L); return w > 0 && d > a ? h + w * (L - (L - a) * Math.exp(-(d - a) / (L - a)) - h) : h; }
// 踩著的腳在身體後面、腿快伸到底：繞腳趾根把腳跟抬起來，讓腿長最多剛好到 dfl 倍（離它 dfw 倍以內開始慢慢抬），膝蓋不會打直，腳也不會整隻被拉離地面
function heelReach(t, F, H, s){ const D = t.a.distanceTo(H), L = F.L1 + F.L2, w = FPR.dfw * L, x = D - FPR.dfl * L; const kz = sm(clamp((t.a.z - H.z - FPR.dfz[0]) / (FPR.dfz[1] - FPR.dfz[0]), 0, 1)) * sm(clamp(s / FPR.dfs0, 0, 1)); if (x <= -w || kz <= 0) return [0, 0, 0];
  const M = x >= w ? D - x : D - (x + w) ** 2 / (4 * w), ju = F.lf - F.au, jy = F.hb - F.ay, z = th => ju * Math.cos(th) - jy * Math.sin(th), y = th => -jy * Math.cos(th) - ju * Math.sin(th), z0 = z(t.th), y0 = y(t.th), len = th => Math.hypot(t.a.x - H.x, t.a.y + y(th) - y0 - H.y, t.a.z + z(th) - z0 - H.z);
  const kn = l => Math.acos(clamp((l * l - F.L1 * F.L1 - F.L2 * F.L2) / (2 * F.L1 * F.L2), -1, 1)), k0 = kn(FPR.dfl * L), k1 = kn(FPR.dfe * L), Mt = th => { const k = lerp(k0, k1, sm(clamp((th - FPR.dfs) / (FPR.dfm - FPR.dfs), 0, 1))); return M + Math.sqrt(F.L1 * F.L1 + F.L2 * F.L2 + 2 * F.L1 * F.L2 * Math.cos(k)) - FPR.dfl * L; };   // 腳跟抬過 dfs 以後，膝蓋跟著慢慢放直到 dfe：抬到頂（dfm）還搆不到時，腿不會一格突然伸直
  let lo = Math.min(t.th, FPR.dfm), hi = t.th; if (len(lo) < Mt(lo)) for (let n = 0; n < 24; n++) { const m = (lo + hi) / 2; if (len(m) < Mt(m)) lo = m; else hi = m; } lo = lerp(t.th, lo, kz); const d = [lo - t.th, y(lo) - y0, z(lo) - z0]; t.th = lo; t.a.y += d[1]; t.a.z += d[2]; return d; }
// 踩著的腳從平地走法交給腳印表那一格，腳跟可能已經抬起來了：留住那個角度（繞腳趾根，腳趾根不動），等腳印表自己也抬到那裡再交過去，不一格放回平貼
function heelKeep(t, B){ const p = B.th9, F = B.ft; if (p && !p.E) { B.ch9 = p.on && p.th < t.th ? p.th : null; B.co9 = p.on ? Math.max(0, p.th - t.th) : 0; } if (p && p.E && !p.on) B.co9 = 0;   // co9：反過來，上一格比腳印表平（踏上第一階）：差的角度整段帶著，離地後由擺動收掉，不一格抬 20 度
  const to = B.co9 > 0 ? t.th + B.co9 : B.ch9; if (to == null || (!(B.co9 > 0) && t.th <= to)) { B.ch9 = null; return [0, 0, 0]; }
  const ju = F.lf - F.au, jy = F.hb - F.ay, z = th => ju * Math.cos(th) - jy * Math.sin(th), y = th => -jy * Math.cos(th) - ju * Math.sin(th), d = [to - t.th, y(to) - y(t.th), z(to) - z(t.th)]; t.th = to; t.a.y += d[1]; t.a.z += d[2]; return d; }
// 出階梯、腳印表交回平地走法後的兩步：腿一樣快伸到底就放軟（回傳放軟幾成；離地 soL 內加進來、落地 soL 內退掉），不會拉到打直再一格彈開
function handed(E, Q, B, on){ if (!E || E.act || !E.out || E.pinOd == null || Q.od - E.pinOd > 2 * (H3.fpSf || 0.6)) { if (E) { E.lo = E.ld = null; E.wL = 0; } return 0; } if (on) { if (E.wL > 0 && E.ld == null) E.ld = Q.od; E.lo = null; return E.wL > 0 ? E.wL * (1 - s5(clamp((Q.od - E.ld) / FPR.soL, 0, 1))) : 0; } if (E.lo == null) { E.lo = Q.od; E.ld = null; } return E.wL = s5(clamp((Q.od - E.lo) / FPR.soL, 0, 1)); }
// 踩著的腳這一格腳踝真正在哪、腳掌腳趾幾度、每走 1 公尺動多少轉多少：離地第一格從這裡接出去。沒踩著就清掉
function fpSa(E, on, A, od, yR, t){ const p = E.sa, dx = p ? od - p.od : 0; let v = p && dx <= 0 ? p.v : null, w = v ? p.w : 0;
  if (p && dx > 1e-4 && dx < FPR.jump) { v = A.clone().sub(p.a); v.y += yR - p.yR; v.z -= dx; v.multiplyScalar(1 / dx); const m = Math.min(1, FPR.svM / Math.max(1e-6, v.length())); v.multiplyScalar(m); w = (t.th - p.th) / dx * m; }
  E.sa = on ? { a:A.clone(), od, yR, th:t.th, tt:t.tt, v, w } : null; }
function fpSolve(TT, W, yR){   // yR：這份骨架的原點現在多高（身體踩的那一階＋骨盆）。腳踝是相對原點記的，換一階時身體那階一格跳上去、骨盆同時減掉，兩個要一起算
  H3.g.updateMatrixWorld(true);
  for (const t of TT) { const B = t.B, F = B.ft; if (!F || !t.a) continue; const Q9 = H3.rig.fpOn ? H3.rig.fp : null, E9 = Q9 ? Q9.leg[B === H3.rig[0] ? 0 : 1] : null, s9w = E9 && E9.act && !E9.on ? E9 : null;
    const re9 = s9w && s9w.sw0 && s9w.sw0.re ? 1 - s5(clamp(s9w.p / FPR.sw0[2], 0, 1)) : null;
    if (s9w && s9w.sw0 && s9w.sw0.sid === s9w.sid && s9w.sw0.d && !t.sw0) { t.sw0 = true; t.a.addScaledVector(s9w.sw0.d, re9 != null ? re9 : 1 - s5(clamp((s9w.q - s9w.sw0.q) / Math.max(FPR.sw0[1], FPR.sw0[2] - s9w.sw0.q), 0, 1))); }   // 擺動腳從「離地那一格腳真正在的位置」出發：那一格腿伸到底搆不到原訂位置，差多少記下來，在擺動裡慢慢收掉（不是等原訂路線回到搆得到的地方才一下子跳過去）
    if (s9w && !s9w.sa && s9w.sd && s9w.sw0 && s9w.sw0.sid !== s9w.sid) { const l = s9w.sd, d9 = l.a.clone().sub(t.a); d9.x = 0; d9.y += l.yR - yR; d9.z += Q9.od - l.od; s9w.sw0 = { sid:s9w.sid, re:true, q:s9w.q, d:d9, th:l.th - t.th, tt:l.tt - t.tt }; t.sw0 = true; t.a.add(d9); }   // 空中改落點：從畫面上腳真正的位置、角度接著走，差多少在這段新的擺動裡收掉（以前上一段還沒收完的差直接丟掉，腳一格跳 4 公分）
    if (s9w && s9w.sa && (!s9w.sw0 || s9w.sw0.sid !== s9w.sid)) { const d9 = s9w.sa.a.clone().sub(t.a); d9.x = 0; d9.y += s9w.sa.yR - yR; d9.z += Q9.od - s9w.sa.od; s9w.sw0 = { sid:s9w.sid, q:s9w.q, d:d9, th:s9w.sa.th - t.th, tt:s9w.sa.tt - t.tt, v:s9w.sa.v, w:s9w.sa.w, od:s9w.sa.od }; t.sw0 = true; t.a.add(d9); }   // 離地第一格：從踩著最後一格腳踝真正在的位置出發（腳跟那時已經抬高，原訂的離地點不知道）
    if (s9w && s9w.sw0 && s9w.sw0.sid === s9w.sid && s9w.sw0.th != null && !t.sh0) { t.sh0 = true; const m = re9 != null ? re9 : 1 - s5(clamp((s9w.q - s9w.sw0.q) / Math.max(0.15, FPR.ankT - s9w.sw0.q), 0, 1)); t.th += s9w.sw0.th * m; t.tt += s9w.sw0.tt * m; }   // 腳掌、腳趾也從踩著最後一格真正的角度出發，差多少在擺動前段收掉
    if (s9w && s9w.sw0 && s9w.sw0.sid === s9w.sid && s9w.sw0.v && !t.sv0) { t.sv0 = true; const x = Q9.od - s9w.sw0.od; if (x > 0 && x < FPR.svL) { const m = x * (1 - sm(x / FPR.svL)); t.a.addScaledVector(s9w.sw0.v, m); t.th += s9w.sw0.w * m; } }   // 離地時腳踝原本的速度、腳掌原本的轉速（每走 1 公尺動多少、轉多少）接著走，svL 公尺內收掉：抬腳跟到一半離地，膝蓋不會先彎又伸直
    const H = H3.g.worldToLocal(B.thigh.b.getWorldPosition(new T.Vector3())), hr9 = !!(E9 && !E9.act && E9.out && B.th9 && B.th9.on), hr = E9 && E9.act && E9.on ? (k9 => heelReach(t, F, H, E9.s).map((v, j) => v + k9[j]))(heelKeep(t, B)) : null, D = t.a.clone().sub(H), w8 = handed(E9, Q9, B, hr9), n0 = softLen(D.length(), F.L1 + F.L2, w8 > 0 ? w8 : s9w ? s5(clamp(s9w.q / FPR.sfIn, 0, 1)) * (1 - s5(clamp((s9w.q - 1 + FPR.sfOut) / FPR.sfOut, 0, 1))) : 0), dn = D.normalize();
    const kg = Math.acos(clamp((n0 * n0 - F.L1 * F.L1 - F.L2 * F.L2) / (2 * F.L1 * F.L2), -1, 1)), kk = (kg + W.knee0[0] + Math.hypot(kg - W.knee0[0], W.knee0[1])) / 2, n = Math.sqrt(F.L1 * F.L1 + F.L2 * F.L2 + 2 * F.L1 * F.L2 * Math.cos(kk));
    const a = (F.L1 * F.L1 - F.L2 * F.L2 + n * n) / (2 * n), h = Math.sqrt(Math.max(0, F.L1 * F.L1 - a * a)), pole = new T.Vector3(0, 0, -1).addScaledVector(dn, dn.z).normalize(), K = H.clone().addScaledVector(dn, a).addScaledVector(pole, h), A = H.clone().addScaledVector(dn, n);
    aim(B.thigh, K.x - H.x, K.y - H.y, K.z - H.z); aim(B.shin, A.x - K.x, A.y - K.y, A.z - K.z);
    if (s9w && (!s9w.sw0 || s9w.sw0.sid !== s9w.sid)) { const d9 = A.clone().sub(t.a); s9w.sw0 = { sid:s9w.sid, q:s9w.q, d:d9.length() > FPR.sw0[0] ? d9 : null }; }
    if (E9) { const m = memSee(B, 'w').lw9, h0 = E9.hr || [0, 0, 0]; if (m && hr) { m.th += hr[0]; m.vt += hr[0] - h0[0]; m.y += hr[1]; m.vy += hr[1] - h0[1]; m.z += hr[2]; m.vz += hr[2] - h0[2]; } { const M = memSee(E9, E9.tw); if (hr && M.tK != null) M.tK += hr[0]; } { const M = memSee(B, E9.tw); if (hr && M.mt9 != null) M.mt9 -= hr[0]; } E9.hr = hr; }   // 離地時要從「抬過腳跟以後」的角度和速度接出去
    if (E9) { fpSa(E9, E9.act && E9.on, A, Q9.od, yR, t); E9.sd = s9w ? { a:A.clone(), od:Q9.od, yR, th:t.th, tt:t.tt } : null; }
    { const shF = Math.atan2(-(A.z - K.z), -(A.y - K.y)), s9 = B.sw9; B.sw9 = null; if (s9) { const hi9 = shF + Math.max(FPR.ank[1], s9.b), t1 = clamp(t.th + (shF - s9.sh) * s9.w, shF + Math.min(FPR.ank[0], s9.a), Math.min(lerp(hi9, Math.max(s9.l, hi9), s9.kS * (1 - s9.w)), Math.max(s9.l, 0, shF + FPR.ank[0]))); t.tt += t1 - t.th; t.th = t1; } memOpen(B, 'fp').shF = shF; }   // 擺動腳：s9.sh＝算腳掌角時用的小腿角，s9.w＝腳掌還跟著小腿的比例（落地前慢慢交給落地角）；s9.a～s9.b＝腳踝角自己那條曲線現在的值（離地那一格的腳踝角如果已經超出範圍，照曲線慢慢收回來，不一格夾回去）；落在坡上時上限慢慢放到落地角
    setQ(B.foot, rq(0, 1, 0, -t.dy).multiply(rq(1, 0, 0, t.th + F.b0))); setQ(B.toe, rq(0, 1, 0, -t.dy).multiply(rq(1, 0, 0, t.tt + F.b0))); }
}

// 踩著的腳：腳踝往上勾超過 dfx 就開始抬腳跟（鞋尖釘住、繞腳趾根轉）。每格看做好的姿勢量一次，記下「腳跟該抬到幾度」給下一格用，一格最多變 dfr
function fpHeel(RG, lt){ const Q = RG.fp; if (!Q || !lt) return; H3.g.updateMatrixWorld(true);
  lt.forEach((t, k) => { const E = Q.leg[k]; if (!(E && E.act && E.on)) { if (E) E.hl = 0; return; } const K = H3.g.worldToLocal(t.B.shin.b.getWorldPosition(new T.Vector3())), A = H3.g.worldToLocal(t.B.foot.b.getWorldPosition(new T.Vector3())), df = t.th - Math.atan2(-(A.z - K.z), -(A.y - K.y));
    E.hl = df > FPR.dfx - FPR.dfr ? Math.min(0, t.th + clamp(FPR.dfx - df, -FPR.dfr, FPR.dfr)) : Math.min(0, (E.hl || 0) + FPR.dfr); }); }

// ───────── 骨盆高度：先算好的一條曲線（第九輪，主控 2026-12-26）─────────
// 腳印接手的那幾步，骨盆高度不再照兩份姿勢的比重混，改成一步一段先畫好：後腳離地那格開始升（主人定的），照擺動腳走了幾成升，通過前腳時到位（五次曲線，起訖速度、加速度都 0）；
// 這一步不到 pN 格的，到位延到通過前腳後 pX 格。每段終點＝前腳踩的那一階 ＋ 平地走路的骨盆高（平台上也是這個高度，不會升上去又掉回來）。兩段中間不動。
// 腿長當限制：畫這一段時先沿路看兩隻腳搆不搆得到、膝至少留 pK[0] 度；搆不到就把這一段的終點整段壓低重畫（壓低超過 pLow 才改留 pK[1] 度），記在 H3.fpLow。
// 交回平地走法後，跟平地那份的差在下一步內收掉。z＝身體原點的絕對高度（yb ＋ 姿勢的 y，登山客座標）
function fpReach(RG, Hh, i, Z, D, h, g, km, fl){ const F = RG[i].ft, dm = Math.sqrt(F.L1 * F.L1 + F.L2 * F.L2 + 2 * F.L1 * F.L2 * Math.cos(km * Math.PI / 180)); for (const th of fl ? [0, FPR.pHs] : [0, -FPR.pHl / 2, -FPR.pHl]) { const f = h + F.lf - F.lf * Math.cos(th) + F.hb * Math.sin(th) + F.au * Math.cos(th) - F.ay * Math.sin(th), a = g + F.y0 + F.hb - F.lf * Math.sin(th) - F.hb * Math.cos(th) + F.au * Math.sin(th) + F.ay * Math.cos(th); if (Math.hypot(D - Hh[i].z - f, Z + Hh[i].y - a) <= dm) return true; } return false; }   // 骨盆在 Z、人走到 D 時，腳 i 踩在 h（高 g）搆不搆得到（膝至少留 km 度）；fl＝剛落地（腳跟可以先著地）
const WALK_N = Object.assign({}, WALK, { key:'n' });
function fpPel(RG, yb, yL, yF, wS, gr){
  const Q = RG.fpOn ? RG.fp : null, fa = Q && (Q.leg[0].act || Q.leg[1].act); let y = yL;
  if (!fa) {
    if (Q && Q.pz) { Q.pr = { r:Q.pz.z - (yb + yL), od0:Q.od, len:Math.max(0.2, (H3.fpSf || 0.6) / 2) }; Q.pz = null; }
    if (Q && Q.pr) { const t = clamp((Q.od - Q.pr.od0) / Q.pr.len, 0, 1); if (t >= 1) Q.pr = null; else y = yL + Q.pr.r * (1 - s5(t)); }
    else if (yF != null && wS === 0) { H3.fpC = yF; H3.fpB = !!H3.far9; }
    H3.zL = yb + y; return y; }
  let P = Q.pz; if (!P) { P = Q.pz = { z:H3.zL != null ? H3.zL : yb + H3.fpC, sid:'' }; Q.pr = null; }
  if (!Q.mv && H3.bes) { if (P.st == null) P.st = P.z; H3.g.updateMatrixWorld(true); const zs = Math.min(...[0, 1].map(i => { const E = Q.leg[i], F = RG[i].ft, Hh = H3.g.worldToLocal(RG[i].thigh.b.getWorldPosition(new T.Vector3())), h = E.act && !E.on ? E.P1 : E.h, g = E.act && !E.on ? E.Y1 : E.g, x = h + F.au - Q.od + Hh.z, R = (F.L1 + F.L2) * legCl(0); return E.act ? g + F.y0 + F.ay + Math.sqrt(Math.max(0, R * R - x * x)) - Hh.y : Infinity; }));
    P.z = lerp(P.st, Math.max(P.st, zs), 1 - Q.rk); H3.zL = P.z; return P.z - yb; }   // 兩腳停在同一階：骨盆升到兩隻腳都踩得到的最高處，站直（以前停在走路那一刻的高度，兩膝一直彎著）
  if (P.st != null) { P.st = null; P.sid = ''; P.seg = P.lv = null; P.rs = true; }   // 再走：從站直的高度接著走下一步（rs）
  { const kq = Q.leg.findIndex(E => E.act && !E.on); if (kq >= 0) { const Eq = Q.leg[kq], Oq = Q.leg[1 - kq], id = kq + ':' + Eq.sid; if (P.fid !== id) { P.fid = id; const F9 = RG[kq].ft, sc9 = fpScan(gr, Math.min(Eq.P0, Oq.act ? Oq.h : Eq.P0) - Q.od - 0.02, Math.max(Eq.P1, Oq.act ? Oq.h : Eq.P1) - Q.od + F9.au + F9.tip + 0.02); P.flat = sc9.R[sc9.n - 1] === 0; } } }   // 這一步兩隻腳經過的地方沒有立面（坡、平地、平台上的步子）
  if (yF != null && (P.flat || !(Q.leg[0].act && Q.leg[1].act))) { if (!P.lv) { P.lv = { r:P.z - (yb + yF), od0:Q.od, len:Math.max(0.2, (H3.fpSf || 0.6) / 2), sid:'', d:0, d0:0, d1:0, k:0 }; P.seg = null; }
    else if (Q.leg.some(E => E.act && E.on && E.tk && E.tk !== P.tk)) { P.lv.r = P.z + (P.vz || 0) + (P.low || 0) - (yb + yF); P.lv.od0 = Q.od; }   // 另一隻踩著的腳這一格也交過來：平地走法那份的高度會換一下，差的照原本那條線慢慢收，骨盆不一格掉下去（low：為了搆前腳已經壓低的量，下面會再扣，先加回來）
    for (const E of Q.leg) if (E.act && E.on && E.tk) P.tk = E.tk; const z8 = P.z;
    const L = P.lv, rr = od => L.r * (1 - s5(clamp((od - L.od0) / L.len, 0, 1))), kS = Q.leg.findIndex(E => E.act && !E.on), X = kS >= 0 ? Q.leg[kS] : null;
    if (X && L.sid !== kS + ':' + X.sid) { L.sid = kS + ':' + X.sid; L.k = kS; L.d0 = L.d > 0 ? P.low || 0 : 0; L.y0 = yF;   /* 從現在真的壓低多少接下去（m 從這裡重新算起；接沒扣 m 的那個數，骨盆一格掉 8 公分） */ H3.g.updateMatrixWorld(true); const Hh = [0, 1].map(i => H3.g.worldToLocal(RG[i].thigh.b.getWorldPosition(new T.Vector3())));   // 腳印負責的腳落地那一刻搆不搆得到：搆不到，這一整段擺動平順壓低
      const D = Math.max(Q.od, X.dLa != null ? X.dLa : Q.od), Z = yb + gr(D - Q.od) - gr(0) + yF + rr(D), scan = km => { for (let d = 0; d <= FPR.pMax + 1e-9; d += 0.005) if (fpReach(RG, Hh, kS, Z - d, D, X.P1, X.Y1, km, true)) return d; return FPR.pMax; };
      let km = FPR.pK[0], d = scan(km); if (d > FPR.pLow) { d = scan(FPR.pK[1]); km = FPR.pK[1]; } L.d1 = d; (H3.fpLow || (H3.fpLow = [])).push({ od:Q.od, leg:kS, from:P.z, to:Z - d, low:d, knee:km, vP:1, vE:1, n:null, why:d ? '落腳（照那一側走法）' : '', tread:X.Y1 }); if (H3.fpLow.length > 200) H3.fpLow.shift(); }
    if (L.sid) { const X1 = Q.leg[L.k]; L.d = X1.act && !X1.on && L.k + ':' + X1.sid === L.sid ? L.d0 + (L.d1 - L.d0) * s5(clamp(X1.p, 0, 1)) : L.d1; }
    if (L.y0 != null && L.d1 > FPR.pLow) L.y0 = Math.max(L.y0, yF); const m = L.y0 != null ? Math.max(0, L.y0 - yF) : 0; P.low = L.d > 1e-6 ? L.d * Math.exp(-m / L.d) : 0; P.z = yb + yF + rr(Q.od) - P.low; P.vz = P.z - z8; H3.zL = P.z; return P.z - yb; }   // m：平地走法那份為了搆前腳自己已經降了多少（壓低量只有 pLow 以內時，從起腳那一刻的高度算起：走路身體本來就先升再降一兩公分，把那段也算進去，壓低量會被吃光，前腳踩下去膝蓋打直）；壓低量 L.d 也是為了搆同一隻腳，降過的不再扣一次（以前兩個加起來，身體一下沉 30 公分、兩隻膝蓋一起跳）
  P.lv = null;
  const k = Q.leg.findIndex(E => E.act && !E.on), E = k >= 0 ? Q.leg[k] : null, O = E ? Q.leg[1 - k] : null;
  if (E && O.act && O.on && P.sid !== k + ':' + E.sid) { P.sid = k + ':' + E.sid;
    const cc = H3.fpC != null ? H3.fpC : P.z - O.g, od = Q.od, p0 = Math.min(E.p, 0.95), span = Math.max(0.05, (E.dLa != null ? E.dLa : od + 0.3) - od), dpf = Q.dd > 0 ? Q.dd * (1 - p0) / span : 0;
    let vP = 1; if (E.P1 > O.h && E.P0 < O.h) { let lo = 0, hi = 1; for (let n = 0; n < 20; n++) { const m = (lo + hi) / 2; if (fpX(E, m) < O.h) lo = m; else hi = m; } vP = Math.max(hi, p0 + 0.05); } else vP = 1; if (E.P0 >= O.h) vP = E.tm ? 1 : p0 + (1 - p0) * FPR.vPast;   // 擺動腳一開始就在踩著的腳前面（停下收腳、再走補抬）：沒有「通過前腳」那一刻可以等，停下時跟著腳一起放到底，再走時用跟平常一步差不多的一段（以前 5% 就到位，身體一格掉 5 公分、膝蓋跳 25 度）
   
    const nF = dpf > 0 ? (vP - p0) / dpf : null; let vE = P.rs ? 1 : clamp(nF != null && nF < FPR.pN ? vP + FPR.pX * dpf : vP, p0 + 0.05, 1); const z0 = P.z, tq = v => clamp((v - p0) / (vE - p0), 0, 1); let why = ''; let z1 = P.rs ? Math.max(z0, O.g + cc) : O.g + cc; P.rs = false;   // 站直以後的第一步：不先蹲回走路的高度再升上去，留在站直的高度，腳搆不到才慢慢放低（分在整段擺動）
    H3.g.updateMatrixWorld(true); const Hh = [0, 1].map(i => H3.g.worldToLocal(RG[i].thigh.b.getWorldPosition(new T.Vector3())));
    const reach = (i, Z, D, h, g, km, fl) => fpReach(RG, Hh, i, Z, D, h, g, km, fl);
    const reach0 = (i, Z, D, h, g, km, fl) => { const F = RG[i].ft, dm = Math.sqrt(F.L1 * F.L1 + F.L2 * F.L2 + 2 * F.L1 * F.L2 * Math.cos(km * Math.PI / 180)); for (const th of fl ? [0, FPR.pHs] : [0, -FPR.pHl / 2, -FPR.pHl]) { const f = h + F.lf - F.lf * Math.cos(th) + F.hb * Math.sin(th) + F.au * Math.cos(th) - F.ay * Math.sin(th), a = g + F.y0 + F.hb - F.lf * Math.sin(th) - F.hb * Math.cos(th) + F.au * Math.sin(th) + F.ay * Math.cos(th); if (Math.hypot(D - Hh[i].z - f, Z + Hh[i].y - a) <= dm) return true; } return false; };
    const rem = O.off != null ? O.off - od : (1 - (O.s || 0)) * (Q.sLen || 0);   // 前腳還要踩多遠才離地：往前推出來的那一點（以前用踩著的比例乘步長估，踏上第一階時多估 20 公分，骨盆白白先壓低 10～15 公分）
    const ok = (d, km) => { for (let v0 = p0; v0 < 1.05; v0 += 0.05) { const v = Math.min(v0, 1), s = s5(tq(v)); if (s < FPR.pS) continue; const Z = z0 + (z1 - d - z0) * s, D = od + (v - p0) / (1 - p0) * span; if (!reach(1 - k, Z, D, O.h, O.g, km)) { if (!d) why = '前腳@' + v.toFixed(2); return false; } if (v >= FPR.pSw && !reach(k, Z, D, fpXl(E, v), fpH(E, v), km, true)) { if (!d) why = '落腳@' + v.toFixed(2); return false; } } if (rem > span && !reach(1 - k, z1 - d, od + rem, O.h, O.g, km)) { if (!d) why = '等到它離地@' + rem.toFixed(2); return false; } return true; };
    const scan = km => { for (let d = 0; d <= FPR.pMax + 1e-9; d += 0.005) if (ok(d, km)) return d; return null; };
    let km = FPR.pK[0], d = scan(km); if (d == null || d > FPR.pLow) { const d2 = scan(FPR.pK[1]); if (d2 != null) { d = d2; km = FPR.pK[1]; } }
    if (d) z1 -= d; if (1 - p0 < FPR.pLate) z1 = z0;   // 這隻腳快踩下去了才換到階梯的高度：剩下的路不夠骨盆慢慢走，這一步先維持現在的高度（腳現在就搆得到），下一步再走過去（以前一格升 5 公分，膝蓋跳 28 度）
    { const F = RG[k].ft, C = Math.cos(FPR.pFold * Math.PI / 180), dn2 = F.L1 * F.L1 + F.L2 * F.L2 + 2 * F.L1 * F.L2 * C, e0 = vE, low = e => { let m = 9; vE = e; for (let v = p0; v <= 1; v += 0.04) { const Z = z0 + (z1 - z0) * s5(tq(v)), D = od + (v - p0) / (1 - p0) * span; m = Math.min(m, (D - Hh[k].z - fpXl(E, v) - F.au) ** 2 + (Z + Hh[k].y - fpH(E, v) - F.y0 - F.ay) ** 2); } return m; };
      let b = e0, bm = low(e0); for (let e = e0 - 0.03; bm < dn2 && e >= p0 + FPR.pFm; e -= 0.03) { const m = low(e); if (m > bm + 1e-6) { b = e; bm = m; } } vE = b; }   // 很高的階（一步升五六十公分）：擺動的腳抬得比骨盆快，大腿小腿會折到貼在一起；膝蓋會彎超過 pFold 度時，骨盆提早到位（最早到離地後 pFm），一般的階碰不到這個數
    (H3.fpLow || (H3.fpLow = [])).push({ od, leg:k, from:z0, to:z1, low:d, knee:km, vP, vE, n:nF, why, tread:O.g }); if (H3.fpLow.length > 200) H3.fpLow.shift();
    P.seg = { k, sid:E.sid, z0, z1, vE, p0 }; }
  if (P.seg) { const X = Q.leg[P.seg.k]; if (X.act && !X.on && X.sid === P.seg.sid) P.z = P.seg.z0 + (P.seg.z1 - P.seg.z0) * s5(clamp((X.p - P.seg.p0) / (P.seg.vE - P.seg.p0), 0, 1)); else { P.z = P.seg.z1; P.seg = null; } }
  H3.zL = P.z; return P.z - yb; }
// 踩著的腳鎖在地上：落地那一格把腳底那一點記成世界座標（人走到哪 H3.path、身體朝哪；兩個一定要同一個方向基準：遊戲畫面上路是照 hdx 斜著往後退、身體朝向 ryO 也是畫面上的，不能拿路線的世界方向來配），踩著時每格由它反推腳在身體的前後（u）、左右（x），再解膝蓋和髖。
// 以前每格用「一圈長度 × 相位」重算，踩著時步長、坡度一變，或路轉彎，腳就跟著在地上移
const lockPt = (x, u, a) => { const s = H3.g.scale.x, c = Math.cos(a), n = Math.sin(a); return { x:H3.path.x + s * (x * c - u * n), z:H3.path.z - s * (x * n + u * c) }; };
const lockAt = (X, a) => { const s = H3.g.scale.x, c = Math.cos(a), n = Math.sin(a), dx = (X.x - H3.path.x) / s, dz = (X.z - H3.path.z) / s; return { x:dx * c - dz * n, u:-(dx * n + dz * c) }; };
// 轉彎：踩著地的腳跟著地面不跟著身體轉（腳不會在地上旋轉滑動，內外側步幅自然不同）；抬起來擺動時慢慢轉回身體的方向。回傳腳比身體少轉多少
function footYaw(i, W, f, S){
  const yaw = H3.g.rotation.y, Y = (H3.yaw || (H3.yaw = [{}, {}]))[i]; const tL = W.duty + (1 - W.duty) * (1 - ldT(S)); if (Y.f == null || f < Y.f - 0.5) { Y.land = Y.nx != null && Y.f != null ? Y.nx : yaw; } if (f < tL) Y.nx = null; else if (Y.nx == null) Y.nx = yaw; if (Y.f != null && Y.f < W.duty && f >= W.duty) Y.off = yaw - Y.land; Y.f = f;
  return W.noYaw ? 0 : f < W.duty ? clamp(yaw - Y.land, -0.6, 0.6) : clamp(Y.off || 0, -0.6, 0.6) * (1 - sm(clamp((f - W.duty) / (tL - W.duty), 0, 1))) + (Y.nx != null ? clamp(yaw - Y.nx, -0.6, 0.6) : 0);
}
// 踩著的腳剛交給腳印表：從這份姿勢上一格走到的地方接著走，到這一步踩完時跟腳印表對齊（以前交過去那一格直接跳到腳印表的進度：剛腳跟著地、腳尖還翹著的腳一格就放平，骨盆掉 3 公分、膝蓋跳 18 度）。腳跟已經離地的腳不用：那個角度由 heelKeep 留住
function fpPh(E, B, wk, duty, hOff){ const T0 = E.tk; if (!T0) return E.s * duty; let a = T0[wk]; if (a === undefined) { const G = B.fg && B.fg[wk]; a = T0[wk] = G && G.t >= H3.tk - 1 && G.f + G.v < hOff ? Math.min(0.9999, (G.f + G.v) / duty) : null; }
  if (a == null) return E.s * duty; const k = clamp((E.s - T0.s) / Math.max(1e-3, 1 - T0.s), 0, 1); const c = clamp((T0.s - a) / Math.max(1e-3, 1 - a), -1, 1); return Math.min(0.9999, a + (1 - a) * k * (1 - c * (1 - k))) * duty; }   // c：剛交過去時照平常的快慢走，差的分到後面補
function walkPose(RG, ph, S, gr, W){
  W = W || WALK; const FP = RG.fp && RG.fpOn ? RG.fp : null, P = W.pelvis, fL = ((ph / TAU + W.ph0) % 1 + 1) % 1, cL = Math.cos(TAU * fL);
  // 骨盆：著地那邊往前轉、擺動那邊往下掉、往前傾一點，身體重心移到著地那隻腳上
  const Rp = rq(0, 1, 0, -P.rot * cL).multiply(rq(0, 0, 1, -P.obl * Math.sin(TAU * (fL + 0.1)))).multiply(rq(1, 0, 0, -(P.tilt + P.tiltA * Math.cos(2 * TAU * fL))));
  const ld = H3.lead || 0, Rc = rq(0, 1, 0, W.thorax * cL + TURN.chest * ld).multiply(rq(1, 0, 0, -(W.lean + W.leanA * Math.cos(2 * TAU * fL)))), Rh = rq(0, 1, 0, TURN.head * ld).multiply(rq(1, 0, 0, W.head));   // 轉彎：頭先轉、胸口跟著（H3.lead＝前面的路要轉多少）   // 胸口反著轉、背大背包往前傾；頭保持穩定、看前面的路
  Rp.premultiply(rq(0, 1, 0, TURN.pelvis * ld)); setQ(RG.hips, Rp); setQ(RG.spine, Rp.clone().slerp(Rc, 1 / 3)); setQ(RG.spine1, Rp.clone().slerp(Rc, 2 / 3)); setQ(RG.chest, Rc); setQ(RG.neck, Rc.clone().slerp(Rh, 0.5)); setQ(RG.headR, Rh);
  const sway = -P.sway * Math.sin(TAU * fL), leg = [], Wsh = W, legW = E => Wsh.stair && E && !E.on && E.W ? E.W : Wsh;   // legW：擺動中的腳用離地那一格鎖住的階梯設定（E.W）直到落地；踩著的腳和全身照現在這一階的
  for (let i = 0; i < 2; i++) {
    const Wl = legW(FP && FP.leg[i].act ? FP.leg[i] : null), B = RG[i], F = B.ft, E = FP && FP.leg[i].act ? FP.leg[i] : null, f = E ? (E.on ? fpPh(E, B, Wl.key || 'w', Wl.duty, Wl.heelOff) : Wl.duty + Math.min(E.q, 0.9999) * (1 - Wl.duty)) : (fL + (i ? 0.5 : 0)) % 1, W = smallW(B, Wl, f), s0 = footAt(0, S, F, W), sb = footAt(W.duty - 1e-4, S, F, W), ax = th => F.au * Math.cos(th) - F.ay * Math.sin(th);
    const U0 = W.stair ? fpU0s(B, F, W, S) : fpU0f(B, F, W, S, legFwd(B, W, f)), st = footAt(f, S, F, W); let u = U0 + st.u + ax(st.th), eh = 0;   // 腳踝的前後中心對準髖關節
    (B.u0K || (B.u0K = {}))[W.key || 'w'] = U0; const wk0 = W.key || 'w', M0 = memOpen(B, wk0), T0 = FP ? memOpen(FP.leg[i], wk0) : null; if (!E) { const G = (B.fg || (B.fg = {}))[wk0]; B.fg[wk0] = { f, t:H3.tk, v:!G ? 0 : G.t === H3.tk ? G.v : G.t === H3.tk - 1 ? (f - G.f + 1) % 1 : 0 }; } const hk = E && !FP.tg && W.hs > FPR.hsOut ? lerp(FPR.hsOut / W.hs, 1, 1 - FP.wP) : 1; const dy = footYaw(i, W, f, S), ya = H3.g.rotation.y - dy, x0 = B.thigh.p.x; let ro = 0, r0 = 0, r1 = 0, xo = 0, pinned = false;
    if (!E) { const Er = FP && FP.leg[i], LK = B.lk || (B.lk = {}), nP = Er && Er.pinN || 0, bk = nP && Er.pinOd === FP.od ? Er.lk : null; let K = LK[wk0]; if (!K || K.t !== H3.tk - 1 && K.t !== H3.tk) K = LK[wk0] = { n:nP && Er.pinOd !== FP.od ? nP : 0 };
      const hand = K.n !== nP; if (hand) { K.n = nP; K.pin = nP > 0; }   // 腳印表剛交回來：從腳印的位置接
      if (f < W.duty) { if (H3.warm) K.X = null; else if (hand || !K.X || f < K.f - 0.5) { if (!hand) K.pin = false; K.X = !hand && K.N ? K.N : lockPt(x0 + (bk ? bk.x : 0), hand ? Er.pin - FP.od + (bk ? bk.u : 0) : U0 - S * f, ya); } if (K.X) { const q = lockAt(K.X, ya); K.r = q.u - (U0 - S * f); K.x = q.x - x0; K.N = null; } else K.r = K.x = 0; ro = r0 = K.r; xo = K.x; }
      else { if (hand) { K.r = bk || Er.pinOd === FP.od ? Er.pin - FP.od + (bk ? bk.u : 0) - U0 + S * W.duty : 0; K.x = bk ? bk.x : 0; } K.X = null; const t = (f - W.duty) / (1 - W.duty), tL = W.stair ? 1 : 1 - ldT(S), k = 1 - sm(clamp(t / tL, 0, 1)); r0 = K.r || 0; ro = r0 * k; xo = (K.x || 0) * k; if (t < tL || H3.warm) K.N = null; else { if (!K.N) K.N = lockPt(x0, U0 + S * (1 - f), ya); const q = lockAt(K.N, ya); r1 = q.u - (U0 + S * (1 - f)); ro += r1; xo += q.x - x0; } }   // 離地：差多少留著，擺動時平滑收掉
      K.f = f; K.t = H3.tk; pinned = !!K.pin; u += ro;
      (B.hnK || (B.hnK = {}))[wk0] = f < W.duty ? (H3.odo || 0) + U0 + ro - S * f : null; if (FP && f < W.duty) T0.cK = st.u + S * f; }   // 腳印用：這份姿勢原本的落點、現在踩在沿路哪裡；剛交回來的那一步從腳印慢慢接回原本的路線
    if (E) { eh = (E.on ? E.h : fpXl(E, E.p)) - FP.od; { const K = E.lk && E.lk.a ? E.lk : (E.lk = { u:0, x:0 }); K.a = true;
      if (E.on) { if (!K.X || K.h !== E.h) { const N = K.h == null && B.lk && (B.lk[wk0] || B.lk.w || B.lk.s); K.h = E.h; K.X = lockPt(x0 + (N && N.X ? N.x : 0), eh, ya); } const q = lockAt(K.X, ya); K.u = q.u - eh; K.x = q.x - x0; xo = K.x; r0 = K.u; } else { K.X = null; const k = 1 - s5(E.q); r0 = K.u * k; xo = K.x * k; } }
      if (E.on) { if (E.hl < st.th && f >= W.flat) { const th = E.hl; st.u = -S * f + F.lf - F.lf * Math.cos(th) + F.hb * Math.sin(th); st.y = F.hb - F.lf * Math.sin(th) - F.hb * Math.cos(th); st.th = th; st.tt = 0; } const rk = FP.rk, rh = rk * (f < W.flat ? hk : 1); st.th *= rh; st.tt *= rh; st.y *= rk; { const c = (st.u + S * f) * rk; T0.cK = c; u = eh + r0 + c + ax(st.th); } } else { const m = lerp(E.rk0, 1, sm(clamp(E.q / 0.5, 0, 1))); st.th *= m; st.tt *= m; st.y *= m; u = eh + r0 + (T0.cK != null ? T0.cK : (sb.u + S * W.duty) * E.rk0) * (1 - s5(E.q)) + ax(st.th); } }   // 停下時（rk→0）踩著的腳慢慢放平；剛再走就離地的腳從放平的樣子接著抬（rk0＝離地那一刻放平了多少）
    // 斜坡：腳底順著腳下的地面斜（踩著地時照著地那一點，地上不動；擺動時慢慢換成照腳現在的位置）
    let uc, g, sl;
    if (E) { uc = eh + F.lf / 2; g = E.g - FP.yb; sl = E.on ? fpSl(gr, uc) : E.slF ? lerp(E.slB, E.slA, sm(clamp(E.p, 0, 1))) : Math.atan((gr(uc + 0.15) - gr(uc - 0.15)) / 0.3); E.slC = sl; }
    else if (W.stair) {   // 階梯：踏面是平的；踩著地時照腳現在的位置（地上不動），擺動時從這階慢慢換到要踩的那階，前 55% 就抬到那階上面（加 clr 不踢到邊）
      uc = U0 + ro - S * f + F.lf / 2; sl = 0;
      if (f < W.duty) g = gr(uc); else { const t = (f - W.duty) / (1 - W.duty), g0 = gr(uc), g1 = gr(U0 + S * (1 - f) + F.lf / 2), up = sm(clamp(t / 0.55, 0, 1)); g = g0 + (Math.max(g0, g1) - g0) * up + (g1 - Math.max(g0, g1)) * sm(clamp((t - 0.55) / 0.45, 0, 1)) + W.clr * sm(clamp(t / 0.3, 0, 1)) * (1 - sm(clamp((t - 0.8) / 0.2, 0, 1)));   // 每一步都多抬 clr（以前只有踩上一階才抬；同一階走兩步、下階梯也抬）：前 30% 抬起來、最後 20% 才放下（以前 sin 曲線放太早，深台階腳貼著踏面往前溜 8 格）
        if (F.tip) g = Math.max(g, Math.max(gr(u - F.au), gr(u), gr(u + F.tip)) + W.clr * 0.4 * Math.sin(Math.PI * t)); }   // 陡的階梯：腳往前擺時腳跟、腳踝、腳尖底下的踏面都要在腳底下面（不穿過立面）
    } else {
      const c0 = U0 + r0 - S * Math.min(f, W.duty) + F.lf / 2; uc = f < W.duty ? c0 : lerp(c0, U0 + ro + st.u + F.lf / 2, sm((f - W.duty) / (1 - W.duty))); g = gr(uc); sl = Math.atan((gr(uc + 0.15) - gr(uc - 0.15)) / 0.3);
    }
    // 坡上：平地算好的腳（相對腳底那一點 uc - lf/2，那點跟著地面不動）整隻繞那一點轉 sl，貼著坡面。腳跟著地、腳跟離地都是真的繞腳跟／腳趾根轉，
    // 不會變成歪斜的形狀（以前只把高度照坡面推高：腳掌平貼時對，腳跟離地時腳趾會慢慢浮起來 1 公分）
    const an = uc - F.lf / 2 + (E ? r0 : 0), dq = u - an, af = F.y0 + st.y + F.au * Math.sin(st.th) + F.ay * Math.cos(st.th), cs = Math.cos(sl), sn = Math.sin(sl);
    u = an + dq * cs - af * sn; st.th += sl; st.tt += sl;
    if (F.tip && !W.stair && !E) { const ts = Math.tan(sl), pen = uq => gr(uq) - (g + ts * (uq - uc)); g += Math.max(0, pen(an + (F.au + F.tip) * cs), pen(an)); }   // 坡度在路段接點會變：腳放平時腳尖、腳跟那裡的地比腳底那個斜面高，就整隻腳抬高一點（不插進坡裡）。照腳放平的位置量，踩著時腳跟抬起來也不會變
    if (F.tip && !W.stair && !E && f > W.heelOff) {   // 腳跟離地後改繞腳趾根轉：腳趾根那裡的地若比腳掌那個斜面低（坡度在接點變緩），腳跟抬起來的同時整隻腳慢慢放低到腳趾貼地；腳尖離地後再慢慢收回
      const bb = f < W.duty ? sm(clamp(2 * (f - W.heelOff) / (W.duty - W.heelOff), 0, 1)) : 1 - sm(clamp((f - W.duty) / 0.1, 0, 1));
      if (bb > 0) { const cc = U0 + r0 - S * Math.min(f, W.duty) + F.lf / 2, ts = (gr(cc + 0.15) - gr(cc - 0.15)) / 0.3, ca = Math.cos(Math.atan(ts)), aa = cc - F.lf / 2, ln = x => gr(cc) + ts * (x - cc), xb = aa + F.lf * ca;
        g += bb * (gr(xb) - ln(xb) - Math.max(0, gr(aa + (F.au + F.tip) * ca) - ln(aa + (F.au + F.tip) * ca), gr(aa) - ln(aa))); } }
    const ay = dq * sn + af * cs - Math.tan(sl) * F.lf / 2,
      H = H3.g.worldToLocal(B.thigh.b.getWorldPosition(new T.Vector3()));
    const R = W.reach, w = f < W.duty + R[0] ? 1 - sm(clamp((f - W.duty + R[3]) / (R[0] + R[3]), 0, 1)) : f < R[1] ? 0 : f < R[2] ? sm((f - R[1]) / (R[2] - R[1])) : 1, k = f < W.duty ? crv(W.knee, f) : f >= W.kneeSw[0][0] ? crv(W.kneeSw, f) : W.stair || E || pinned ? lerp(crv(W.knee, W.duty), W.kneeSw[0][1], sm((f - W.duty) / (W.kneeSw[0][0] - W.duty))) : W.kneeSw[0][1];   // 階梯：腳尖離地後膝蓋慢慢彎上去（以前一離地就當膝蓋彎 86°，骨盆照它一格掉 16 公分）
    const sw = E && !E.on && !E.nat && f >= W.reach[1], d2 = F.L1 * F.L1 + F.L2 * F.L2 + 2 * F.L1 * F.L2 * Math.cos(sw ? crv(W.knee, 0) : E && E.on ? lerp(Math.min(k, FPR.kStop), k, FP.rk) : k), du = H.z + (sw ? Math.min(u, E.P1 - E.dLa + ax(W.hs)) : u), gL = sw ? E.Y1 - FP.yb + F.y0 + F.au * Math.sin(W.hs) + F.ay * Math.cos(W.hs) : g + ay, dx = H.x - (B.thigh.p.x - sway);
    leg.push({ dx, B, F, E, W, U0, ro, r0, r1, xo, dy, hk, sl, dn:Math.max(0, gr(S * (1 - f)) - gr(U0 + S * (1 - f) + F.lf / 2)), rqL:E && !E.on && !E.nat ? Math.sqrt(Math.max(0, F.L1 * F.L1 + F.L2 * F.L2 + 2 * F.L1 * F.L2 * Math.cos(crv(W.knee, 0)) - (H.z + E.P1 - E.dLa + ax(W.hs)) ** 2 - dx * dx)) - H.y + E.Y1 - FP.yb + F.y0 + F.au * Math.sin(W.hs) + F.ay * Math.cos(W.hs) : null, st, st0:sb.th, u, ay, g, H, f, ua:ff => { const q = footAt(ff, S, F, W); return U0 + q.u + ax(q.th); }, rq:(uu, yy, kn, ww) => Math.sqrt(Math.max(0, F.L1 * F.L1 + F.L2 * F.L2 + 2 * F.L1 * F.L2 * Math.cos(kn) - (H.z + uu) ** 2 - dx * dx)) - H.y + yy + 0.3 * (1 - (ww == null ? w : ww)), kn:f < W.kneeSw[0][0] ? lerp(crv(W.knee, W.duty), W.kneeSw[0][1], sm((f - W.duty) / (W.kneeSw[0][0] - W.duty))) : k, req:Math.sqrt(Math.max(0, d2 - du * du - dx * dx)) - H.y + gL + 0.3 * (1 - w) });
  }
  const stAt = (L, ff, d) => {   // 坡上：這隻腳在相位 ff（踩著）、人離那個落腳點 d 遠時的樣子（腳踝前後、高度、腳掌角、坡度），跟上面踩著時同一套算法
    const { F, W, U0 } = L, st = footAt(ff, S, F, W), uc = U0 - d + F.lf / 2, g0 = gr(uc), ts = (gr(uc + 0.15) - gr(uc - 0.15)) / 0.3, sl = Math.atan(ts), cs = Math.cos(sl), sn = Math.sin(sl), an = uc - F.lf / 2, dq = st.u + S * ff + F.au * Math.cos(st.th) - F.ay * Math.sin(st.th), af = F.y0 + st.y + F.au * Math.sin(st.th) + F.ay * Math.cos(st.th), pen = uq => gr(uq) - (g0 + ts * (uq - uc)), pn = Math.max(0, pen(an + (F.au + F.tip) * cs), pen(an)); let g = g0 + pn;
    if (ff > W.heelOff) g += sm(clamp(2 * (ff - W.heelOff) / (W.duty - W.heelOff), 0, 1)) * (pen(an + F.lf * cs) - pn);
    return { u:an + dq * cs - af * sn, y:g + dq * sn + af * cs - ts * F.lf / 2, th:st.th + sl, sl }; };
  for (const L of leg) if (!W.stair && !L.E && L.F.tip && L.f >= W.duty) { const f = L.f, t = (f - W.duty) / (1 - W.duty), p1 = stAt(L, 0, -S * (1 - f) - L.r1), tg = Math.min(1, t / (1 - ldT(S))), p0 = stAt(L, W.duty - 1e-4, S * f - L.r0), k = slK(Math.max(Math.abs(p0.sl), Math.abs(p1.sl))); if (!(k > 0)) continue;
    const pm = stAt(L, W.duty - SLSW.e, S * f - L.r0), vv = (1 - W.duty) / (SLSW.e - 1e-4), up = clamp(p1.sl / SLOPE.full, 0, 1.5), dn = clamp(-p1.sl / SLOPE.full, 0, 1.5);
    const u = hm5(tg, p0.u, (p0.u - pm.u) * vv * (1 - ldT(S)), p1.u, LDN.vb * ldB(S) * S * (1 - W.duty)), y = hm5(t, p0.y, (p0.y - pm.y) * vv, p1.y) + (SLSW.lift + SLSW.up * up + SLSW.dl * dn) * 16 * (t * (1 - t)) ** 2 + (SLSW.dn * dn + SLSW.ul * up) * 65.9 * t ** 5 * (1 - t) ** 2;
    const yE = L.rq(p1.u - S * (1 - f), p1.y, crv(W.knee, 0), 1);   // yE：落地那一刻骨盆要在多高，前腳才踩得到
    L.nw = { k, u, y, p0, p1, t, yE }; L.req = lerp(L.req, L.rq(u, y, L.kn), k); }
  const wk = W.key || 'w', o0 = memOpen(H3, wk);   // o0.y、o0.p：這一層上一格的骨盆高度、相位
  if (FP && o0.y != null) o0.y -= FP.dyb;
  for (const L of leg) if (!W.stair && !L.E && L.F.tip && L.f > L.W.flat && L.f < L.W.duty) heelUp(L, leg[L === leg[0] ? 1 : 0], gr);
  const m = Math.min(leg[0].req, leg[1].req), yt = m - W.soft * Math.log(Math.exp((m - leg[0].req) / W.soft) + Math.exp((m - leg[1].req) / W.soft));   // 骨盆高度：兩隻著地的腳都夠得到（平滑地取低的那個）
  // 往下照算的高度；往上慢慢升（陡坡上後腳一離地，骨盆不會一下子彈起來；低一點只是膝蓋多彎，腳一樣踩得到）。照步伐走了多少算，掉格也一樣
  let dp = ph - (o0.p == null ? ph : o0.p); if (!(dp >= 0 && dp < 1)) dp = 1; o0.p = ph;
  let yc = yt; for (const L of leg) { const E = L.E; if (!E || E.on) continue; const O = leg[L === leg[0] ? 1 : 0], { K, top } = dipTop(L, wk); if (K.v == null) K.v = o0.y == null ? 0 : Math.min(0, o0.y - O.req); if (top != null) yc = Math.min(yc, top); yc = Math.min(yc, O.req + K.v * (1 - s5(clamp(E.p / FPR.rise, 0, 1)))); }
  const rise = v => o0.y == null || v <= o0.y ? v : o0.y + (v - o0.y) * (1 - Math.exp(-dp / TAU * W.rise) + (FP && FP.rk < 1 ? (1 - FP.rk) * Math.min(1, FP.dt / FPR.stopT) * Math.exp(-dp / TAU * W.rise) : 0));
  let y = lerp(rise(Math.min(yt, yc)), yc, sm(clamp((yt - yc) / FPR.ycW, 0, 1)));   // 腳印表的高度（yc）比平常（yt）低到 ycW 以上才整個照它；差一點點時照樣慢慢升，不會因為差 1 公釐就放掉限制、骨盆一格升 2 公分
  for (const L of leg) if (!W.stair && !L.E && L.f >= W.duty) { const O = leg[L === leg[0] ? 1 : 0], dn = L.dn + Math.max(0, O.g - gr(0)); if (dn > 0) { const t = (L.f - W.duty) / (1 - W.duty); y = smin(y, O.req - dn * sm(t), t); } }   // 下坡：這一步要踩的地方比身體到那時腳下的地低多少（L.dn），加上踩著的腳的地比身體腳下高多少，骨盆就從腳一離地開始慢慢放低那麼多，分散到整個擺動（以前等擺動快結束才放低，十幾公分擠在幾格裡）。平地兩個都是 0，不影響
  if (!W.stair) for (const L of leg) { const M = memSee(L.B, wk), Z = M.dp9 || (M.dp9 = {}); if (!L.nw) { Z.f = null; continue; } if (Z.f == null || L.f < Z.f) Z.d = Math.max(0, (o0.y == null ? y : o0.y) - L.nw.yE) + SLSW.dip; Z.f = L.f; y = smin(y, L.nw.yE + Z.d * (1 - s5(L.nw.t)) + 0.3 * (1 - L.nw.k), L.nw.t); }   // 坡：腳一離地骨盆就開始往落地要的高度慢慢降，分散到整個擺動
  o0.y = y;
  for (const L of leg) {   // 腳：髖關節到腳踝兩節，膝蓋往前彎（不會反折）
    const W = L.W;
    const B = L.B, F = L.F, f = L.f, dy = L.dy, tn = v => { v.applyAxisAngle(AQ.y || (AQ.y = new T.Vector3(0, 1, 0)), -dy); v.x -= sway; return v; };   // tn：轉到腳的朝向，身體左右晃不跟著腳轉
    if (L.E && !L.E.on && !L.E.nat) { const c9 = L.E.aK && L.E.aK[wk]; if (c9 && c9.upK === L.E.sid && c9.up) L.ay += c9.up; }
    const A = tn(new T.Vector3(B.thigh.p.x + L.xo, L.g + L.ay - y, -L.u));
    if (!W.stair && !(L.E && !L.E.nat) && f >= W.duty) {   // 平地、坡擺動：腳踝先照大腿、膝蓋的曲線放（靠髖、膝抬腳），後段慢慢換回原本的落腳路線
      const t = (f - W.duty) / (1 - W.duty), ta = fcv(W, 'swTh', t) * Math.PI / 180, tb = ta - fcv(W, 'swKn', t) * Math.PI / 180, wp = sm(clamp((t - W.swTo) / FOOT.swW[1], 0, 1)) + 1 - sm(clamp(t / FOOT.swW[0], 0, 1));   // 剛離地 swW[0] 內從原本的路線接過來（不跳），後段再換回去
      const Aa = new T.Vector3(0, -F.L1 * Math.cos(ta) - F.L2 * Math.cos(tb), -F.L1 * Math.sin(ta) - F.L2 * Math.sin(tb)).applyAxisAngle(AQ.y, -dy).add(L.H); Aa.x = A.x; if (L.ro) Aa.z -= L.ro; A.lerp(Aa, clamp(1 - wp, 0, 1)); }
    const At = A.clone();   // 腳踝要去的地方（還沒被腿長限制）：最後照真正的骨盆高度重算腿時用這個，不用這裡被腿長拉回來的位置
    const D = A.clone().sub(L.H), n0 = Math.min(D.length(), F.L1 + F.L2), dn = D.normalize();
    // 膝蓋快伸直時差一公釐就差好幾度：膝蓋角平滑地留至少 knee0（不會一下子打直、一下子彎）
    const kg = Math.acos(clamp((n0 * n0 - F.L1 * F.L1 - F.L2 * F.L2) / (2 * F.L1 * F.L2), -1, 1)), kk = (kg + W.knee0[0] + Math.hypot(kg - W.knee0[0], W.knee0[1])) / 2, n = Math.sqrt(F.L1 * F.L1 + F.L2 * F.L2 + 2 * F.L1 * F.L2 * Math.cos(kk));
    const a = (F.L1 * F.L1 - F.L2 * F.L2 + n * n) / (2 * n), h = Math.sqrt(Math.max(0, F.L1 * F.L1 - a * a)), pole = new T.Vector3(0, 0, -1).addScaledVector(dn, dn.z).normalize();
    const K = L.H.clone().addScaledVector(dn, a).addScaledVector(pole, h); A.copy(L.H).addScaledVector(dn, n);
    aim(B.thigh, K.x - L.H.x, K.y - L.H.y, K.z - L.H.z); aim(B.shin, A.x - K.x, A.y - K.y, A.z - K.z);
    // 階梯擺動時腳趾根彎多少：從離地那一刻真正彎的樣子（B.mt9，踩著時每格記）慢慢彈回曲線，花的時間跟平地一樣（FOOT.back）
    const tSw = clamp((f - W.duty) / (1 - W.duty), 0, 1), M9 = memSee(B, wk), toe9 = W.stair && f >= W.duty && F.tip && L.st.bd != null, mt9 = toe9 ? lerp(M9.mt9 != null ? M9.mt9 : -W.to, L.st.bd, sm(clamp(tSw / FOOT.back, 0, 1))) : L.st.tt - L.st.th; let fade9 = 1; if (f < W.duty) M9.mt9 = mt9; if (toe9) L.st.tt = L.st.th + mt9;
    if (L.E && !L.E.on && !L.E.nat && F.tip) { const E = L.E, sh9 = memSee(B, 'fp').shF, sh = sh9 != null ? sh9 : Math.atan2(-(A.z - K.z), -(A.y - K.y)), C = E.aK || (E.aK = {}), c = C[wk] || (C[wk] = {}), mt = L.st.tt - L.st.th, kS = slK(E.slA), Q2 = lerp(FPR.flatQ2, SLSW.q2, kS), e1 = s5(clamp((E.q - Q2) / (1 - Q2), 0, 1)); if (c.k !== E.sid) { c.k = E.sid; c.a = (E.q0 > 0 && c.th != null ? c.th : memSee(E, wk).tK != null ? memSee(E, wk).tK : L.st.th) - sh; }
      const rel9 = lerp(c.a, FPR.ankSw, s5(clamp((E.q - E.q0) / Math.max(0.15, FPR.ankT - E.q0), 0, 1))), ld9 = footAt(0, S, F, W).th * FP.rk * L.hk + (E.slA || 0) * sm(clamp((E.q - FOOT.slT) / (1 - FOOT.slT), 0, 1)), tA = sh + rel9, tB = Math.max(ld9, sh + FPR.ank[0]), want = lerp((tA + tB - Math.hypot(tA - tB, SLSW.st * s5(clamp((E.q - 0.4) / 0.2, 0, 1)))) / 2, ld9, e1);   // 落地角加上落腳處的坡度（E.slA）：踩著時腳掌會順著坡斜，落地前要接同一個角。跟平地、坡的擺動一樣從擺動 FOOT.slT 起慢慢加
      const Lt9 = F.au + F.tip - F.lf, xE = E.P1 - FP.od + F.au + F.tip, clr = (t, lk, sl) => { let m = 9; const cs = Math.cos(t), sn = Math.sin(t), t2 = t + mt * (1 - e1), jx = L.u + (F.lf - F.au) * cs + F.ay * sn, jy = A.y + (F.lf - F.au) * sn - F.ay * cs; for (let k = 0; k <= 9; k++) { let x, yy; if (k <= 6) { const d = -F.au + F.lf * k / 6; x = L.u + d * cs + F.ay * sn; yy = A.y + d * sn - F.ay * cs; } else { const d = Lt9 * (k - 6) / 3; x = jx + d * Math.cos(t2); yy = jy + d * Math.sin(t2); } let gg = -9; for (let a = 0; a <= (lk == null ? FPR.toeLk : Math.min(lk, xE - x)); a += 0.01) gg = Math.max(gg, gr(x + a) - y - (sl == null ? FPR.toeSl : sl) * a);   /* 提早抬高只往前看到這一步落腳的鞋尖為止，更前面的台階是下一步的事 */ m = Math.min(m, yy - gg); } return m; };
      { const u0 = c.upK === E.sid ? c.u0 || 0 : 0, up0 = c.upK === E.sid ? c.up || 0 : 0, nd = clamp(up0 + FPR.toeMin - clr(want, FPR.toeLk2, FPR.toeSl2), 0, FPR.upMax) * s5(clamp((E.q - E.q0) / FPR.upQ, 0, 1)); c.upK = E.sid; c.u0 = clamp(nd, u0 - FPR.upDn, u0 + FPR.upUp); c.up = c.u0 * (1 - e1); }
      let th = want; if (e1 < 1 && clr(th) < FPR.toeMin) { let lo = th, hi = Math.max(0, th); if (clr(hi) >= FPR.toeMin) for (let k = 0; k < 10; k++) { const m = (lo + hi) / 2; if (clr(m) >= FPR.toeMin) hi = m; else lo = m; } th = lerp(hi, want, e1); }
      c.th = th; L.st.th = th; L.st.tt = th + mt * (1 - e1); fade9 = 1 - e1; L.eD = true; { const p9 = B.sw9; B.sw9 = { sh, w:1 - e1, kS, l:p9 ? Math.max(p9.l, ld9) : ld9, a:p9 ? Math.min(p9.a, rel9) : rel9, b:p9 ? Math.max(p9.b, rel9) : rel9 }; } }
    if (!L.eD && f >= W.duty && F.tip && W.stair) { const Lf = F.au + F.tip, th = L.st.th, tipY = A.y - F.ay * Math.cos(th) + Lf * Math.sin(th), gT = gr(L.u + Lf * Math.cos(th)) - y; let ex = th - Math.atan2(-(A.z - K.z), -(A.y - K.y)) - ANKLE.df; ex = Math.min(ex, (tipY - gT - TOESW.clr) / (Lf * Math.cos(th))); if (ex > 0) { L.st.th -= ex; L.st.tt -= ex; } }
    if (!L.eD && f >= W.duty && F.tip && !W.stair) {   // 平地、坡擺動的腳：腳掌照目標腳踝角（跟著小腿的角度），從腳尖離地那一刻的角度、到快著地時的 hs 平滑接過去；鞋底離地不到 FOOT.clr 就把腳踝抬高重算膝蓋（不勾腳）
      const t = (f - W.duty) / (1 - W.duty), Lf = F.au + F.tip, mt = L.st.tt - L.st.th; let thn = L.st.th;
      for (let it = 0; it < 2; it++) {
        const sh = Math.atan2(-(A.z - K.z), -(A.y - K.y)), tg = sh + crv(FOOT.ank, f) * Math.PI / 180, w0 = 1 - sm(clamp(t / 0.12, 0, 1)), t0 = W.toeUp, tl = lerp(t0, Math.min(t0, SLSW.q2), L.E ? slK(L.E.slA) : 0), w1 = tl < t0 ? s5(clamp((t - tl) / (1 - tl), 0, 1)) : sm(clamp((t - t0) / (1 - t0), 0, 1));
        thn = lerp(lerp(tg, L.st0, w0), W.hs * L.hk, w1) + L.sl * Math.max(w0, sm(clamp((t - FOOT.slT) / (1 - FOOT.slT), 0, 1)));   // 離地、落地兩頭的腳掌角都加上腳下那段地面的坡度：踩著時腳掌是「平地的角度＋坡度」，擺動兩頭要接同一個角。落地那頭的坡度從擺動 slT 起慢慢加（陡坡要轉十幾度，擠在最後 15% 會太快）
        const ttn = thn + mt, Lt = F.au + F.tip - F.lf, ju = F.lf - F.au, jy = F.hb - F.ay, tpu = ju * Math.cos(thn) - jy * Math.sin(thn) + Lt * Math.cos(ttn) + F.hb * Math.sin(ttn), tipY = A.y + ju * Math.sin(thn) + jy * Math.cos(thn) + Lt * Math.sin(ttn) - F.hb * Math.cos(ttn) - (gr(-A.z + tpu) - y), hlY = A.y - F.ay * Math.cos(thn) - F.au * Math.sin(thn) - (gr(-A.z - F.au) - y), lo = Math.min(tipY, hlY), wq = sm(clamp((t - 0.6) / 0.3, 0, 1)); let dd = (FOOT.clr + W.clrUp) * sm(clamp(t / W.clrT, 0, 1)) * (1 - wq) - lo;   // 剛離地時腳尖還貼著地，慢慢離開；快著地時不再墊高（腳要放到地上）。地面高度照腳踝真正在的前後位置查（擺動中段腳踝照大腿、膝蓋的曲線放，已經不在原訂路線 L.u 上）
        if (it === 1) break;
        const cS = W.clrS + SLSW.cs * slK(H3.gd); if (cS > 0) dd = (dd + Math.hypot(dd, cS * sm(clamp(t / W.clrT, 0, 1)) * (1 - wq))) / 2;
        { const p9 = B.ld9 && B.ld9.t <= t ? B.ld9 : null; if (p9 && p9.e > 0 && t < 1) dd = Math.max(dd, p9.e * ((1 - t) / (1 - p9.t)) ** 2); B.ld9 = { t, e:wq >= 1 ? Math.max(0, dd) : 0 }; }   // 快著地（離地保護已經收完）以後還在墊高的量不一格收光：最快照「到著地剛好收完、收完時速度是 0」的曲線放下來（以前鞋跟一離開坡面就整個放掉，腳踝往下的速度在著地前一格直接停）
        if (dd <= 1e-4) break;
        A.y += dd; At.y += dd;
        const D2 = A.clone().sub(L.H), m2 = Math.min(D2.length(), F.L1 + F.L2), d2 = D2.normalize(), a2 = (F.L1 * F.L1 - F.L2 * F.L2 + m2 * m2) / (2 * m2), h2 = Math.sqrt(Math.max(0, F.L1 * F.L1 - a2 * a2)), p2 = new T.Vector3(0, 0, -1).addScaledVector(d2, d2.z).normalize();
        K.copy(L.H).addScaledVector(d2, a2).addScaledVector(p2, h2); A.copy(L.H).addScaledVector(d2, m2); aim(B.thigh, K.x - L.H.x, K.y - L.H.y, K.z - L.H.z); aim(B.shin, A.x - K.x, A.y - K.y, A.z - K.z); }
      L.st.th = thn; L.st.tt = thn + mt; }   // 擺動的腳：腳踝往上勾不超過 AAOS（腳尖往下放一點，但腳尖離地至少 TOESW.clr；踩著地那段不動）
    if (!W.stair && !L.E && F.tip) { const shN = () => Math.atan2(-(A.z - K.z), -(A.y - K.y)), t = (f - W.duty) / (1 - W.duty);
      if (f < W.duty) { const M = memSee(B, wk), p = M.an9, a = L.st.th - shN(), h = p && f > p.f && f - p.f < 0.1 ? p.h.filter(q => f - q.f < SLSW.vf) : []; if (p && !h.length && f > p.f && f - p.f < 0.1) h.push(p); h.push({ f, a }); M.an9 = { f, a, h, v:h.length > 1 ? (a - h[0].a) / (f - h[0].f) : 0 }; }   // 踩著：記腳踝角和轉多快（最後 SLSW.vf 那段的平均），離地時從這裡接
      else if (L.nw) { const { k, u, p0, p1 } = L.nw;
          const N = tn(new T.Vector3(B.thigh.p.x + L.xo, L.nw.y - y, -u)), mt = L.st.tt - L.st.th, p9 = memSee(B, wk).lw9, od9 = H3.odo || 0;
          if (p9 && p9.E) { const go = od9 - p9.od, r9 = p9.go > 1e-5 ? clamp(go / p9.go, 0, 2) : 0; B.of9 = { t, y:p9.y - (FP ? FP.dyb || 0 : 0) + p9.vy * r9 - y - N.y, z:p9.z + go + p9.vz * r9 - N.z, th:p9.th + p9.vt * r9 }; } else if (!p9 || p9.f > f || p9.f < W.duty) B.of9 = null;   // 擺到一半才從腳印表交回來：從腳那一刻真正的位置、角度接，擺完收完（腳踝角也是：an9 是上次不在腳印表裡踩地時記的，這一步用不得）
          const O9 = B.of9, wo = O9 ? 1 - s5(clamp((t - O9.t) / (1 - O9.t), 0, 1)) : 0; if (O9) { N.y += O9.y * wo; N.z += O9.z * wo; } At.lerp(N, k);
          const leg3 = () => { const D3 = At.clone().sub(L.H), n3 = Math.min(D3.length(), F.L1 + F.L2), d3 = D3.normalize(), kg3 = Math.acos(clamp((n3 * n3 - F.L1 * F.L1 - F.L2 * F.L2) / (2 * F.L1 * F.L2), -1, 1)), kk3 = (kg3 + W.knee0[0] + Math.hypot(kg3 - W.knee0[0], W.knee0[1])) / 2, m3 = Math.sqrt(F.L1 * F.L1 + F.L2 * F.L2 + 2 * F.L1 * F.L2 * Math.cos(kk3)), a3 = (F.L1 * F.L1 - F.L2 * F.L2 + m3 * m3) / (2 * m3), h3 = Math.sqrt(Math.max(0, F.L1 * F.L1 - a3 * a3)), q3 = new T.Vector3(0, 0, -1).addScaledVector(d3, d3.z).normalize();
          K.copy(L.H).addScaledVector(d3, a3).addScaledVector(q3, h3); A.copy(L.H).addScaledVector(d3, m3); }; leg3();
          const ld9 = SLSW.land + SLSW.lu * clamp(p1.sl / SLOPE.full, 0, 1), b9 = O9 ? O9.an || (O9.an = { f:W.duty, a:O9.th - shN(), v:0 }) : memSee(B, wk).an9 || { f:W.duty, a:p0.th - shN(), v:0 }, a9 = { a:b9.a + b9.v * (W.duty - b9.f), v:b9.v }, tr = clamp(t / SLSW.rel, 0, 1), thN = raw => { const sN = shN(), a = lerp(sN + hm5(tr, a9.a, a9.v * (1 - W.duty) * SLSW.rel, 0), p1.th, s5(clamp((t - ld9) / (1 - ld9), 0, 1))) + (O9 && O9.dt != null ? O9.dt * wo : 0), c = sN + SLSW.df; if (raw) return a; return lerp((a + c - Math.hypot(a - c, SLSW.dw * s5(clamp(t / 0.3, 0, 1)))) / 2, a, sm(clamp((t - 0.8) / 0.2, 0, 1))); };
          if (O9 && O9.dt == null) O9.dt = O9.th - thN(true); let th3 = thN(); const up3 = sm(clamp(t / SLSW.clr, 0, 1)), dn3 = 1 - sm(clamp((t - 0.6) / 0.3, 0, 1)), Lt3 = F.au + F.tip - F.lf, ju3 = F.lf - F.au, jy3 = F.hb - F.ay;
          for (let it = 0; it < 3; it++) {   // 腳尖一離地就高過地面：算鞋尖真正離地多少，不夠就把腳踝抬高（照 FOOT.clr，離地那一刻 0、SLSW.clr 內加滿、落地前收掉）
            const t2 = th3 + mt, fu = ju3 * Math.cos(th3) - jy3 * Math.sin(th3) + Lt3 * Math.cos(t2) + F.hb * Math.sin(t2), tipY = At.y + ju3 * Math.sin(th3) + jy3 * Math.cos(th3) + Lt3 * Math.sin(t2) - F.hb * Math.cos(t2) - (gr(-At.z + fu) - y), x3 = FOOT.clr * up3 - tipY, e3 = SLSW.cw * up3, d9 = (x3 + Math.hypot(x3, e3)) / 2 * dn3 * k; if (d9 < 1e-5) break; At.y += d9; leg3(); th3 = thN(); if (it === 0 && x3 < -e3 * 4) break; }
          aim(B.thigh, K.x - L.H.x, K.y - L.H.y, K.z - L.H.z); aim(B.shin, A.x - K.x, A.y - K.y, A.z - K.z); L.st.th = lerp(L.st.th, th3, k); L.st.tt = L.st.th + mt; } }
    if (toe9) { const th = L.st.th, Lt = F.au + F.tip - F.lf, jy = At.y + (F.lf - F.au) * Math.sin(th) - F.ay * Math.cos(th), jx = L.u + (F.lf - F.au) * Math.cos(th) + F.ay * Math.sin(th), fl = Math.asin(clamp((gr(jx) - y - jy) / Lt, -1, 1)); L.st.tt = Math.max(L.st.tt, Math.min(fl, th + Math.max(mt9, M9.mt9 != null ? M9.mt9 : -W.to) * fade9)); }   // 腳尖不能低過地面：照腳趾根真正離地多高算，剛好碰到才擋；最多擋回離地那一刻彎的樣子（以前拿曲線裡的假高度、還預留 1.2 公分，腳一離地腳趾先被往上頂、再一格放掉）
    if (!W.stair) { const M = memSee(B, wk), p9 = M.lw9, od9 = H3.odo || 0, sE = !!L.E, Y9 = At.y + y, go = p9 ? od9 - p9.od : 0, ok = p9 && p9.E && sE && go > 1e-5; M.lw9 = { f, E:sE, od:od9, go, y:Y9, z:At.z, th:L.st.th, vy:ok ? Y9 - p9.y + (FP ? FP.dyb || 0 : 0) : 0, vz:ok ? At.z - p9.z - go : 0, vt:ok ? L.st.th - p9.th : 0 }; }
    L.A9 = At; setQ(B.foot, rq(0, 1, 0, -dy).multiply(rq(1, 0, 0, L.st.th + F.b0))); setQ(B.toe, rq(0, 1, 0, -dy).multiply(rq(1, 0, 0, L.st.tt + F.b0)));
    (RG.ftQ || (RG.ftQ = []))[B === RG[0] ? 0 : 1] = { f, th:L.st.th, tt:L.st.tt }; if (FP && f < W.duty) { const X = FP.leg[B === RG[0] ? 0 : 1]; memOpen(X, wk).tK = L.st.th; X.tw = wk; }   // 量測用：腳掌、腳趾的角度（腳趾根彎幾度＝tt − th）
  }
  for (let i = 0; i < 2; i++) {   // 手：跟對面的腳一起往前擺，往前時手肘多彎一點；背帶夾著，擺得比空手小
    const A = W.arm, sx = i ? 1 : -1, c = Math.cos(TAU * (fL - A.lag - (i ? 0 : 0.5))), sg = A.mid + A.amp * c, el = sg + A.elbow + A.elbowA * c;
    const v1 = new T.Vector3(sx * Math.sin(A.out), -Math.cos(A.out) * Math.cos(sg), -Math.cos(A.out) * Math.sin(sg)).applyQuaternion(Rc), v2 = new T.Vector3(sx * 0.04, -Math.cos(el), -Math.sin(el)).applyQuaternion(Rc);
    aim(RG[i].arm, v1.x, v1.y, v1.z); aim(RG[i].fore, v2.x, v2.y, v2.z);
  }
  return { lt:leg.map(l => ({ B:l.B, a:l.A9, th:l.st.th, tt:l.st.tt, dy:l.dy })), x:sway, y, back:leg[0].u < leg[1].u ? 0 : 1, on:leg.map(l => l.f < l.W.duty), ua:leg.map(l => l.ua), hy:leg.map(l => l.f < l.W.duty ? 0 : footAt(l.f, S, l.F, l.W).y + (W.clr || 0)), W };   // ua(f)：這隻腳在相位 f 時腳踝前後在哪（平地）   // on：照相位表這時候哪隻腳該踩在地上（不是看腳有沒有碰到地）
}
// 手腳的擺動：一個循環兩步（hero.ph 走 2π）。階梯上大腿抬高、膝蓋彎多一點、身體前傾；停下來時慢慢站直（hero.mv 0～1）。角度的算法跟之前一樣，只是改成重算每個環
const GDW = { back:1, fwd:2, st:0.01, dh:0.02 };   // 坡度往後、往前看幾公尺；找立面：每 st 公尺取一點，一格高低差超過 dh 就是立面
// 長按走出階梯、按著起步：平路的步子比平常大（trail.js 的 GAIT.farK 倍），階梯的步子小得多，一出來就換大步，後腳會留在身體後面 1 公尺，身體為了搆它一沉。改成 EXS.len 公尺內從階梯的步子慢慢放大到大步：多出來剛好半圈（左右對稱，走完姿勢跟原本的相位一樣，下一段階梯對拍子不受影響），
// H3.phO＝比 trail.js 的相位多幾度，H3.S 跟著換成這時候真正一圈多遠，腳、手、杖都照同一個步子。前進速度不變。按著起步也一樣（站著直接跨大步，後腳留太遠）。離階梯不到 EXS.min 公尺就不做。平常走（沒長按）不會啟動
const EXS = { len:2.6, min:1.2 }, FARK = 1.02;   // FARK：長按把步子放大這麼多倍以上才算大步（S.stride() 的 far）
function exitTick(hr, s, sd, dist){
  const on = hr.stepL > 0, mv = hr.mv > 0.5, kw = H3.kw || 1, was = H3.exOn, go = mv && H3.exM === false, pd = H3.exD; H3.exOn = on; H3.exM = mv; H3.exD = dist;
  if (pd == null || Math.abs(dist - pd) > 3) { H3.exs = H3.exW = null; H3.phO = 0; return; }
  if (on) H3.exW = null; else if (was || go) H3.exW = dist; let Q = H3.exs; if (H3.exW != null && dist - H3.exW > EXS.len) H3.exW = null;   // exW：剛走出階梯、剛起步的地方，len 公尺內才按下去也算
  if (H3.exW != null && s && s.boost && sd && sd.flat > 0) { H3.exW = null; const a = (sd.ahead || []).find(q => q.stair && q.at > 0), len = Math.min(EXS.len, a ? a.at : EXS.len);   // 前面很快又有階梯：在那之前走完
    if (len >= EXS.min) { const b0 = H3.phO || 0, r = Math.PI - b0 % Math.PI; Q = H3.exs = { d0:dist, len, b0, a:r < Math.PI / 2 ? r + Math.PI : r }; } }   // a：這次多走幾度。上一次還沒走完就停下又起步：連剩下的一起補到半圈的倍數
  if (!Q) return; const u = clamp((dist - Q.d0) / Q.len, 0, 1); H3.phO = Q.b0 + Q.a * u * (2 - u); if (u >= 1) { H3.exs = null; return; }   // 走完停在半圈的倍數，不歸零：相位一格少一圈會被當成位置跳開（jumpCheck），姿勢整個重來
  H3.S = kw / (kw / H3.S + Q.a / Math.PI * (1 - u) / Q.len); }
// 停下的地方（2026-12-31 起，主人 186 站姿）：要停下來做動作時，trail.js 問這裡該停在沿路哪裡，遊戲就剛好走到那裡才停（人、鏡頭、寵物都在同一個地方）。
// 停在「一腳踩在身體下方、另一腳正從旁邊經過」那一刻，經過的腳放在旁邊，兩腳就靠在一起；再走時從這一刻接著走，不用補步、不會蹲低。
// 階梯上兩隻腳都是腳印接手、或整個在平地走法才算得準；中間換走法、往前走到停點以前會換地形，就回 null（照原本的減速停）
// v：現在一秒走幾公尺；w：平常減速每秒收多快（trail.js 的 gait.pace）；wMax：停得最急收多快；at：離停點多近算停在那裡了
const HALT = { wMax:9, at:0.05 };
// 平地走法踩著的腳走到髖關節正下方時是第幾圈（站姿的腳就在那裡）：停在這一刻，踩著的腳不用動、另一腳收到旁邊，兩腳對齊，不會一前一後留 8 公分讓前腳那邊膝蓋彎著
function underF(u){ if (!u || u.W.stair) return null; let lo = 0.02, hi = u.W.duty * 0.9; const h = -H3.rig[0].thigh.p.z; if (!(u.ua[0](lo) > h && u.ua[0](hi) < h)) return null; for (let n = 0; n < 20; n++) { const m = (lo + hi) / 2; if (u.ua[0](m) > h) lo = m; else hi = m; } return lo; }
F3.haltAt = function(dist, v, w){
  const hr = SX.scene.geo().hero, RG = H3 && H3.ok && !ST.off && H3.rig, Q = RG && RG.fpOn && RG.fp; if (!Q || !(v > 0) || !(hr.mv > 0.5)) return null; H3.stop = null;
  const on = hr.stepL > 0, a = Q.leg[0].act, b = Q.leg[1].act, g = on ? a && b && Q.wP > 0.9 ? hr.stepL : 0 : !a && !b && Q.wP < 0.02 ? H3.S / (H3.kw || 1) / 2 : 0; if (!(g > 0)) return null;   // g：一步多長
  const f = (hr.ph + (H3.phO || 0)) / TAU + Q.ph0; let R = (((((on ? null : underF(H3.ua9)) || Q.Dc / 2) - f) % 0.5) + 0.5) % 0.5 * 2 * g; while (R < v / HALT.wMax) R += g; while (R - g >= v / HALT.wMax && Math.abs(R - g - v / w) < Math.abs(R - v / w)) R -= g;   // R：還要走多遠兩腳才剛好交會，煞得住的裡面挑最近的那次
  if (dist + R >= G.N * G.SEG) return null; for (let i = at(dist).i, i1 = at(dist + R).i; i <= i1; i++) if (!!stair(i) !== on) return null;
  return H3.stop = dist + R;
};
function poseHiker(dist, rest, flat2d, s){   // s：遊戲這一格的狀態（3D 登山客照它決定做什麼動作）
  if (GLB && !H3.rig) attachModel(); faceTick();
  const d0 = dist, now = performance.now(), dt = clamp(((now - (H3.tn || now)) / 1000), 0, 0.05); H3.tn = now; if (H3.stop == null) H3.arr = 0; else { const e = d0 - H3.stop, g9 = SX.scene.gait().g; if (!H3.arr && g9.act && Math.abs(e) < HALT.at) { H3.arr = 1; H3.bes = true; } else if (H3.arr === 1 && (!g9.act || G.hero.mv < 0.05)) H3.arr = 2;   // arr：剩不到 at 公尺、身體只剩慢慢滑，就開始站好（1），人完全停住時已經站直；以前等完全停住才開始，停穩了膝蓋還彎著、腳還翹著半秒多
    if (!(Math.abs(e) < 3) || (H3.bes && e > HALT.at && G.hero.mv > 0.6)) { H3.stop = null; H3.bes = false; } else if (Math.abs(e) < HALT.at && !(G.hero.mv > 0.6)) H3.bes = true; }   // bes：停在 haltAt 給的地方了，到再走起來為止
  if (H3.stop != null) H3.tog = true; else if (!H3.s0 && G.hero.mv > 0.99) H3.tog = false;   // tog：從走向 haltAt 給的地方，到再走起步做完為止（中間起步、停下的走法都照這一種，不換來換去）
  // dt：照遊戲每格的時間（跟 game.js 一樣一格最多 0.05 秒，切回前景不會一次跳一大段）
  const hr = G.hero, st = hr.stair, p = at(dist), y = heroY(dist, rest), RG = H3.rig; let ph = hr.ph;
  H3.g.position.set(p.x, y, p.z); H3.g.rotation.y = H3.ryO != null ? H3.ryO : -p.h; H3.sh.position.set(p.x, y + 0.03, p.z);
  if (RG && RG.walk) {   // 一個循環走多遠：從 trail.js 的 dist、ph 量（不改登山客的步頻、步幅）。3D 步道上照人實際移動多遠（路線的點不一定剛好一公尺一公尺）
    const dd = d0 - H3.pd, dp = ph - H3.pp, dw = flat2d ? dd : Math.hypot(p.x - H3.px, p.z - H3.pz);
    if (dp > 1e-4 && dd > 1e-4 && dd < 3 && st < 0.01) {   // 階梯上 ph 的走法不一樣，不量
      H3.S += (TAU * dw / dp - H3.S) * 0.25; H3.kw += (dw / dd - H3.kw) * 0.25; } H3.pd = d0; H3.pp = ph; H3.px = p.x; H3.pz = p.z; }
  const sd = SX.scene && SX.scene.stride && SX.scene.stride(); if (sd && sd.cycle > 0) H3.S = (sd.flat > 0 ? sd.flat : sd.cycle) * (H3.kw || 1); H3.cyT = !!(sd && sd.flat > 0); { const a = sd && sd.ahead && sd.ahead.find(x => x.stair); H3.stA = a ? a.cycle / 2 : 0; } if (!(hr.stepL > 0)) { const k = sd && sd.far || 1; H3.far9 = k > FARK ? H3.S / k : 0; } exitTick(G.hero, s, sd, d0); ph += H3.phO || 0;   // trail.js 算好的一個循環幾公尺（步子變小、步頻變慢都在那裡算），有就直接用，不自己再算
  // odo：登山客沿路實際走了多遠（登山客座標），杖尖、腳釘在地上都照它
  const dd0 = dist - (H3.odD == null ? dist : H3.odD); H3.odD = dist; { const P = H3.path || (H3.path = new T.Vector3()), far = !(Math.abs(dd0) < 3), d = far ? 0 : dd0 * (H3.kw || 1); H3.odo = (H3.odo || 0) + d / H3.g.scale.x; if (far) memReset(true); if (H3.ryO != null && !far) { P.x += (G.hdx || 0) * d; P.z -= d; } else P.copy(H3.g.position); }   // 換山、讀檔（一次跳 3 公尺以上）：記憶全清，人在哪裡（path）也換到新的地方（以前這一格還留在舊地方，新踩下的腳釘在幾百公尺外，腿整隻扭過去）
  const tr = hr.turn || 0, dtr = dt > 0 ? (tr - (H3.tr == null ? tr : H3.tr)) / dt : 0; H3.tr = tr;
  let ld = 0; if (flat2d) ld = -TURN.flat * TURN.rate * dtr; else { ld = -(at(dist + TURN.ahead).h - p.h); ld -= TAU * Math.round(ld / TAU); }
  H3.lead = (H3.lead || 0) + (clamp(ld, -TURN.max, TURN.max) - (H3.lead || 0)) * Math.min(1, dt * 6);
  const gd = (tAt(dist + GDW.fwd) - tAt(dist - GDW.back)) / (GDW.fwd + GDW.back);   // 坡度（往前看一點）
  let gdW = gd; { let any = false; for (let i = at(dist - GDW.back).i, i1 = at(dist + GDW.fwd).i; i <= i1; i++) if (stair(i)) any = true;
    if (any) { const n = Math.round((GDW.fwd + GDW.back) / GDW.st), a0 = tAt(dist - GDW.back); let a = a0, r = 0; for (let k = 1; k <= n; k++) { const b = tAt(dist - GDW.back + k * GDW.st); if (Math.abs(b - a) > GDW.dh) r += b - a; a = b; } gdW = (a - a0 - r) / (GDW.fwd + GDW.back); } }
  const rise = stair(p.i) ? (eAt(p.i + 1) - eAt(p.i)) / G.stepsOf(eAt(p.i + 1) - eAt(p.i)) : H3.rise || 0.17; H3.rise = rise;   // 這一段一階多高（離開階梯時留著上一段的）
  poseFrame(Object.assign({ ph, mv:H3.arr === 1 ? 0 : hr.mv, stair:st, up:hr.up, gd, gdW, stepL:hr.stepL, rise, dist }, s && heroAct(s, hr, dt)), y, du => tAt(dist + du / Math.max(0.2, H3.kw)) - y, dt);   // gm：前面 du 公尺的地面比腳下高多少（公尺；poseBody 自己換成登山客座標）
}
// 擺一格的唯一入口（主控 2026-12-25：遊戲和試衣間走同一條路）：遊戲 poseHiker、試衣間 rig.pose 都只叫這個。起步停下的比重、odo、杖和腳的記憶、喝水揮手、輔助骨都在這裡，時間只用 dt（遊戲時鐘）
// hr：{ ph, mv, stair, up, gd, stepL, rise, dist（遊戲才有）, mvS（試衣間指定就照它，沒給就照時間慢慢換）, act, t, out（新動作） }
const JUMP = { ph:TAU / 4, it:0.5, st:0.5, gd:0.12, y:0.5, dist:3 };   // 這一格跟上一格差這麼多就算跳開（相位、秒、階梯比重、坡度、地面高度公尺、沿路公尺）。坡度用扣掉立面的 gdW（試衣間沒給就用 gd）：走在階梯上，一階進出量坡度的範圍，gd 會一格跳，那不是跳開
function jumpCheck(hr, y){   // 不連續（換動作、換地形、時間倒退或跳很大、位置跳開）就把記憶全清，不靠外面呼叫的人記得（主控 2026-12-25：亂切動作、手機切回來不變形）
  const q = { act:hr.act || '', t:hr.act ? hr.t || 0 : 0, ph:hr.ph, it:hr.it, st:hr.stair || 0, gd:(hr.gdW != null ? hr.gdW : hr.gd) || 0, y, dist:hr.dist }, p = H3.jp; H3.jp = q; if (!p || H3.warm) return false;
  const dI = q.it != null && p.it != null ? q.it - p.it : null, bad = (q.act !== p.act ? q.act && q.t > JUMP.it : q.act && dI != null && !(Math.abs(q.t - p.t - dI) <= JUMP.it)) ||   // 換動作：新動作從頭開始（t≈0）是接得上的，直接跳到動作中間才算跳開；同一個動作 t 跟著時間走
    !(Math.abs(q.ph - p.ph) <= JUMP.ph) || (q.it != null && p.it != null && !(q.it - p.it >= 0 && q.it - p.it <= JUMP.it)) || Math.abs(q.st - p.st) > JUMP.st || Math.abs(q.gd - p.gd) > JUMP.gd || !(Math.abs(q.y - p.y) / H3.g.scale.x <= JUMP.y) || (q.dist != null && p.dist != null && !(Math.abs(q.dist - p.dist) / H3.g.scale.x <= JUMP.dist));
  if (bad) memReset(); return bad;
}
function poseFrame(hr, y, gm, dt){
  H3.clk = (H3.clk || 0) + dt; if (hr.it == null) hr.it = H3.clk; jumpCheck(hr, y);
  const mvT = hr.mv > 0.5 ? 1 : 0, ph = hr.ph;
  if (mvT && H3.mvTp === 0) H3.ph0 = ph; else if (H3.ph0 != null && (!(ph - H3.ph0 >= 0 && ph - H3.ph0 < TAU) || (!mvT && (H3.mvS || 0) < 0.02))) H3.ph0 = null; H3.mvTp = mvT;   // 起步那一刻的相位（剛按走就記，停不到一下又走也算；走滿一圈、相位跳了、完全停好才清掉。起步第一步還沒走完就停：照停下的比重慢慢淡掉，不會一格跳回去）
  if (hr.mvS == null) { H3.mvR = H3.mvR == null ? mvT : clamp(H3.mvR + (mvT ? 1 : -1) * dt / (mvT ? STOP.tS : STOP.tE), 0, 1); H3.mvS = sm(H3.mvR); hr.mvS = H3.mvS; } else { H3.mvS = hr.mvS; H3.mvR = hr.mvS; }   // 起步、停下的比重：照時間等速走、頭尾放慢（以前是追目標，第一格衝最快，膝蓋一格跳 29°）
  if (hr.ph0 === undefined) hr.ph0 = H3.ph0;
  const od0 = H3.odo || 0; H3.tk = (H3.tk || 0) + 1;
  if (hr.dist == null) { if (H3.odP != null) { const d = ph - H3.odP; if (Math.abs(d) < TAU / 4 && !H3.warm) H3.odo = (H3.odo || 0) + (H3.cyc || 0) * d / TAU; } H3.odP = ph; const P = H3.path || (H3.path = new T.Vector3()), d = ((H3.odo || 0) - od0) * H3.g.scale.x; P.x -= Math.sin(H3.g.rotation.y) * d; P.z -= Math.cos(H3.g.rotation.y) * d; }   // 試衣間：地面照相位往後退（一圈 cyc），odo 跟著算（暖身那幾格相位倒回去重走，地面不動）
  const RG = H3.rig; if (RG && RG.acted) { SX.moves3d.reset(RG); RG.curled = null; RG.acted = false; }   // 上一格疊過動作：肩膀、手指這些走路和站姿不會重擺的骨頭先放回原位（不放回，抬肩會一格一格疊上去，喘氣做完肩膀歪 80 度回不來）
  poseBody(hr, y, gm);
  if (RG) { if (hr.act && SX.moves3d) { RG.acted = true; actPose(RG, hr.act, hr.t || 0, hr.out); gripTilt(RG); strapTick(RG); } else { RG.idleOn = false; bottlePose(RG, null); if (FC && FC.byAct) { FC.want = 'normal'; FC.byAct = false; } } if (RG.fix) fixTick(RG.fix); cramTick(RG, y, gm, hr.stair); }   // 新動作疊上去；輔助骨照最後的姿勢跟著轉（以前遊戲這條路沒跑）
}
// 記憶全清（試衣間每次擺新的一格、遊戲換山讀檔）：杖的擺動和插地點、腳釘的地方、起步停下
function memReset(keepMv){
  H3.mg = (H3.mg || 0) + 1;   // 走路記憶（memOpen）整批換新
  const RG = H3.rig; if (RG) for (let i = 0; i < 2; i++) if (RG[i]) { RG[i].pst = RG[i].uf = RG[i].pin = RG[i].last = RG[i].tp = RG[i].hq9 = null; RG[i].fD = RG[i].fP = null; RG[i].fA = null; RG[i].hs = RG[i].hs1 = RG[i].sp = null; RG[i].sl = 0; RG[i].gCk = null; RG[i].u0 = null; RG[i].of9 = RG[i].kf = RG[i].rs = RG[i].rl = RG[i].lk = null; }
  if (RG) { RG.fp = null; RG.fpOn = false; } H3.rsG = null;
  H3.zL = H3.fpC = null;   // 骨盆的絕對高度、平地走路的骨盆高（fpPel）：位置跳開後的地面高度不一樣，不能接著用
  H3.anc = null; H3.anP = null; H3.odP = null; H3.wy = H3.wp = null; H3.s0k = H3.s0z = H3.s0w = H3.s0o = null; H3.s0 = false; if (!keepMv) { H3.mvR = null; H3.mvTp = null; H3.ph0 = null; }
}
// 一根骨頭在現在的轉動上再多轉 R（登山客座標）
function addRot(r, R){ follow(r, r, R); }
// 擺身體（遊戲和動作試衣間共用）：hr＝{ ph, mv, stair, up }；y＝腳下地面高度；gm(往前幾公尺)＝那裡的地比腳下高多少（null＝平地）。只轉骨頭、身體前傾、上下晃，位置由叫的人放
// 待機（第 7 輪，主控 2026-12-24）：站直、膝蓋 0～5 度、慢慢呼吸（胸口小幅起伏，頭保持不動）、偶爾換腳承重（骨盆往承重那隻腳移 2 公分、另一邊放低一點點），手照舊扶杖（polePose）、不駝背。
// 兩隻腳踩在原地不動（兩節腿反算）；骨盆用 Hips 骨頭的位置移，不移整個人（停下釘腳、起步都照舊）。br：一次呼吸幾秒；shift：換腳一個來回幾秒，hold：每邊站穩那段佔幾成
const IDLE = { br:4.2, chest:0.014, spine:0.006, shift:15, hold:0.36, dx:0.02, obl:0.006, dy:0.0004, trunk:0.8, cl:0.99995 };
function idlePose(RG, t, w){
  const hp = RG.hips; if (!hp || !RG[0].ft || !RG[1].ft) return; if (!hp.p0) hp.p0 = hp.b.position.clone(); hp.b.position.copy(hp.p0); H3.idx = 0; if (!(w > 1e-3)) return;
  H3.g.updateMatrixWorld(true); const gi = H3.g.getWorldQuaternion(new T.Quaternion()).invert(), pin = [0, 1].map(i => ({ B:RG[i], A:H3.g.worldToLocal(RG[i].foot.b.getWorldPosition(new T.Vector3())), Q:RG[i].foot.b.getWorldQuaternion(new T.Quaternion()).premultiply(gi), tq:RG[i].toe ? RG[i].toe.b.quaternion.clone() : null }));
  const u = ((t / IDLE.shift) % 1 + 1) % 1, h = IDLE.hold, s = u < h ? 1 : u < 0.5 ? 1 - 2 * sm((u - h) / (0.5 - h)) : u < 0.5 + h ? -1 : -1 + 2 * sm((u - 0.5 - h) / (0.5 - h));   // s：1＝左腳承重、-1＝右腳
  const dx = -IDLE.dx * s * w, a = -IDLE.obl * s * w, b = Math.sin(TAU * t / IDLE.br) * w;   // 左腳在 -x：往左腳移；不承重那邊（+x 或 -x）放低
  const pa = hp.b.parent, o0 = pa.worldToLocal(H3.g.localToWorld(new T.Vector3())), o1 = pa.worldToLocal(H3.g.localToWorld(new T.Vector3(dx, -IDLE.dy * w, 0))); hp.b.position.add(o1.sub(o0)); H3.idx = dx;
  addRot(hp, rq(0, 0, 1, a)); addRot(RG.spine, rq(0, 0, 1, -a * IDLE.trunk));   // 骨盆斜一點點，上身反過來扶正
  addRot(RG.spine1, rq(1, 0, 0, IDLE.spine * b)); addRot(RG.chest, rq(1, 0, 0, IDLE.chest * b)); addRot(RG.headR, rq(1, 0, 0, -(IDLE.spine + IDLE.chest) * b));   // 吸氣胸口抬一點，頭不跟著點
  H3.g.updateMatrixWorld(true);
  for (const p of pin) { const B = p.B, F = B.ft, H = H3.g.worldToLocal(B.thigh.b.getWorldPosition(new T.Vector3())), D = p.A.clone().sub(H), n = Math.min(D.length(), (F.L1 + F.L2) * IDLE.cl), dn = D.normalize();
    const a2 = (F.L1 * F.L1 - F.L2 * F.L2 + n * n) / (2 * n), hh = Math.sqrt(Math.max(0, F.L1 * F.L1 - a2 * a2)), pole = new T.Vector3(0, 0, -1).addScaledVector(dn, dn.z).normalize(), K = H.clone().addScaledVector(dn, a2).addScaledVector(pole, hh), A = H.clone().addScaledVector(dn, n);
    aim(B.thigh, K.x - H.x, K.y - H.y, K.z - H.z); aim(B.shin, A.x - K.x, A.y - K.y, A.z - K.z); B.shin.b.updateMatrixWorld(true);
    B.foot.b.quaternion.copy(B.shin.b.getWorldQuaternion(new T.Quaternion()).premultiply(gi).invert().multiply(p.Q)); if (p.tq) B.toe.b.quaternion.copy(p.tq); }
}
function poseBody(hr, y, gm){
  const ph = hr.ph, st = hr.stair, c = Math.cos(ph), s = Math.sin(ph), L = H3.loft, RG = H3.rig, mvW = hr.mvS != null ? hr.mvS : hr.mv, mv = RG && RG.walk ? 0 : hr.mv;   // 模型版：舊的擺法只拿來當站姿
  H3.g.position.y = y + Math.abs(s) * 0.03 * mv;
  // 平地走路的比重：在走路、不在階梯上才用新的走法；階梯照原本的動作，切換時慢慢換
  const WW = RG && RG.walk ? mvW : 0, wS = sm(clamp(st / 0.4, 0, 1));   // 平地、坡、階梯都用新的走法；wS：階梯的比重
  if (RG && RG.walk) for (const r of RG.all) r.b.quaternion.copy(r.r);
  if (RG && RG.walk) for (let i = 0; i < 2; i++) { const B = RG[i], F = B.ft, an = H3.anc && H3.anc[i], sc = H3.g.scale.x; if (F) B.gth = an ? an.g : gm ? fpSl(u => gm(u * sc) / sc, (B.rl ? -B.rl.P.z : 0) - F.au + F.lf / 2) : 0; }   // gth：這隻腳底下的斜度（弧度，上坡為正，跟走路踩著時同一個算法，不跨立面）：站著的腳鞋底貼著它
  const lean = (0.05 + 0.12 * st + 0.08 * hr.up) * mv, cl = Math.cos(lean), sl = Math.sin(lean); H3.body.rotation.x = -lean;
  if (RG) aim(RG.spine, 0, cl, -sl); else HK.torso.forEach((r, k) => L.ring(0, k, 0, HK.py + r[0] * cl, -r[0] * sl, 0, cl, -sl, r[1], r[2]));
  const A = 0.42 + 0.12 * st, up = 0.38 * st, K = 0.85 + 0.55 * st;
  for (let i = 0; i < 2; i++) {
    const sx = i ? 1 : -1, a = mv * ((i ? -A : A) * c + up), a2 = a - mv * (0.12 + up + K * Math.max(0, i ? s : -s));
    // 腳：大腿、膝蓋、小腿、靴筒是一條；腳掌另一條（從腳跟到腳尖）
    const hx = sx * HK.hipX, d1y = -Math.cos(a), d1z = -Math.sin(a), d2y = -Math.cos(a2), d2z = -Math.sin(a2), ky = HK.hipY + d1y * HK.L1, kz = d1z * HK.L1;
    if (RG) { const B = RG[i]; aim(B.thigh, 0, d1y, d1z); aim(B.shin, 0, d2y, d2z); if (RG.walk && B.ft) { setQ(B.foot, rq(1, 0, 0, B.ft.b0 + B.gth)); if (B.toe) setQ(B.toe, rq(1, 0, 0, B.ft.b0 + B.gth)); } } else HK.leg.forEach((r, k) => { if (r[0] === 1) L.ring(1 + i, k, hx, HK.hipY + d1y * r[1], d1z * r[1], 0, d1y, d1z, r[2], r[3]); else if (r[0] === 0) L.ring(1 + i, k, hx, ky, kz, 0, d1y + d2y, d1z + d2z, r[2], r[3]); else L.ring(1 + i, k, hx, ky + d2y * r[1], kz + d2z * r[1], 0, d2y, d2z, r[2], r[3]); });   // 站著：鞋底平貼（跟走路時一樣轉 b0；以前腳跟陷 0.6 公分、起步第一格著地點從腳跟跳到腳尖）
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
  if (RG && RG.walk) idlePose(RG, hr.it != null ? hr.it : H3.clk || 0, 1 - WW);   // 待機：站著時慢慢呼吸、偶爾換腳（走起來就照比重淡掉）
  const fpH = RG && RG.walk && RG.fp && (RG.fp.leg[0].act || RG.fp.leg[1].act);   // 腳印接手中：停住（WW＝0）也照腳印站著
  if (WW > 0 || fpH) {   // 原本的動作記下來，擺新的平地走路，兩個照比重混（每根骨頭的轉角平滑內插）
    const qa = RG.all.map(r => r.b.quaternion.clone()), sc = H3.g.scale.x, gr = gm ? u => gm(u * sc) / sc : () => 0;
    const gW = hr.gdW == null ? hr.gd || 0 : hr.gdW, Wf = walkSlope(gW, flatMix(hr.mv == null || H3.tog ? 1 : hr.mv, H3.lead || 0, gW), H3.S / sc), sL = (hr.stepL || H3.stA || 0.4) * (H3.kw || 1), Wst = stairParams(sL, hr.rise == null ? 0.17 : hr.rise);
    RG.fpOn = !!fpTick(RG, hr, gr, y / sc, ph, Wf, Wst, H3.S / sc, 2 * sL / sc, wS); const fa = RG.fpOn && (RG.fp.leg[0].act || RG.fp.leg[1].act);
    if (wS > 0 && (H3.fpC == null || H3.fpB)) { const Q = RG.fp, on = RG.fpOn, l9 = [RG[0].ld9, RG[1].ld9]; RG.fp = null; RG.fpOn = false; H3.fpC = walkPose(RG, ph, (H3.fpC == null ? H3.S : H3.far9 || H3.S) / sc, () => 0, H3.fpB ? WALK_N : WALK).y; RG.fp = Q; RG.fpOn = on; [RG[0].ld9, RG[1].ld9] = l9; H3.fpB = false; H3.wy = H3.wp = null; }   // 一開始就站在階梯上（接續進度）：還沒走過平地，先算一次平地走路的骨盆高給 fpPel 用。長按大步進階梯（fpB）：大步那份的骨盆本來就低，拿來走階梯會整段蹲著，照平常的步子另外算（WALK_N：記憶分開，不動到正在走的那份）
    RG.ftP = ph; let o = wS < 1 ? walkPose(RG, ph, H3.S / sc, gr, Wf) : null;
    if (wS > 0) { const qw = o && RG.all.map(r => r.b.quaternion.clone()), fq = o && RG.ftQ.slice(), o2 = walkPose(RG, ph, 2 * sL / sc, gr, Wst); if (fq && wS < 0.5) RG.ftQ = fq;   // 落腳聲照看得到的那份走法算：平地、階梯兩份的落腳差 0.235 圈，剛下階梯時平地那份才是看到的   // 一階的長度換成 3D 步道上實際走多遠
      if (o) { RG.all.forEach((r, k) => r.b.quaternion.copy(qw[k].slerp(r.b.quaternion, wS))); const yM = lerp(o.y, o2.y, wS), y9 = fpPel(RG, y / sc, yM, o.y, wS, gr), lt9 = o.lt.map((t, k) => ({ B:t.B, a:t.a && o2.lt[k].a ? (v => { v.y += yM - y9; return v; })(t.a.clone().lerp(o2.lt[k].a, wS)) : null, th:lerp(t.th, o2.lt[k].th, wS), tt:lerp(t.tt, o2.lt[k].tt, wS), dy:lerp(t.dy, o2.lt[k].dy, wS) })); fpSolve(lt9, wS < 0.5 ? o.W : o2.W, y / sc + y9); o = { lt:lt9, x:lerp(o.x, o2.x, wS), y:y9, back:wS < 0.5 ? o.back : o2.back, on:wS < 0.5 ? o.on : o2.on, ua:wS < 0.5 ? o.ua : o2.ua, hy:wS < 0.5 ? o.hy : o2.hy, W:wS < 0.5 ? o.W : o2.W }; } else { o = o2; fpPelOne(RG, o, y / sc, null, 1, gr); } } else if (o) fpPelOne(RG, o, y / sc, o.y, 0, gr); fpHeel(RG, o && o.lt);
    if (o) o.lt.forEach((t, k) => { const F = t.B.ft, e9 = RG.fpOn ? RG.fp.leg[k] : null; t.B.th9 = { E:!!(e9 && e9.act), on:e9 && e9.act ? e9.on : o.on[k], th:t.th }; t.B.hnD = null; if (!F || !t.a) return; if (e9 && !e9.act) { H3.g.updateMatrixWorld(true); fpSa(e9, o.on[k], H3.g.worldToLocal(t.B.foot.b.getWorldPosition(new T.Vector3())), RG.fp.od, y / sc + o.y, t); }   // 還沒交給腳印的腳也記：交過去的那一步常常就從離地開始
      const x = -t.a.z - F.au * Math.cos(t.th) + F.ay * Math.sin(t.th), lo = o.y + t.a.y - F.y0 - F.au * Math.sin(t.th) - F.ay * Math.cos(t.th) - gr(x); if (lo < FPR.hnG) t.B.hnD = (H3.odo || 0) + x; });   // 這一格畫出來的腳跟踩在沿路哪裡（fpTick 接手用）；離地超過 hnG 還在空中，不算踩著
    // 起步：走路的姿勢跟站姿混著時，踩著地的腳也會被混到（地已經在走、腳只走了一部分，會在地上滑）。先記下走路姿勢裡踩地那隻腳的腳踝和腳掌朝向，混完再放回去
    if (!fa) H3.g.updateMatrixWorld(true); const s0 = fa ? (H3.s0 = false, H3.s0w = H3.s0o = null, null) : startOff(RG, o, hr, WW, gr); let pin = s0 || (hr.mv > mvW + 1e-3 && WW < 0.98) || (fa && WW < 0.999) ? pinRec(RG, o, s0, WW, ph) : null;
    if (pin && fa) { const keep = hr.mv > mvW + 1e-3 && WW < 0.98; pin = pin.filter(p => { const k = p.B === RG[0] ? 0 : 1; if (RG.fp.leg[k].act) { p.w = 1; p.dz = 0; p.on = true; return true; } return keep; }); if (!pin.length) pin = null; }   // 接手的腳整個照走路姿勢放（就是腳印上），其他照原本
    if (!fa) H3.ua9 = { ua:o.ua, W:o.W };
    const bes = !fa && H3.bes && o.on[0] !== o.on[1]; if (bes) o.back = o.on[0] ? 1 : 0;   // 停在兩腳交會那一刻（haltAt）：收過來的是正在空中的那隻，踩著的留在原地；它已經離地了，不用再多抬
    resumeTick(RG, o, hr, pin, WW, y);
    RG.all.forEach((r, k) => r.b.quaternion.copy(qa[k].slerp(r.b.quaternion, WW)));
    if (hr.mv < mvW && WW > 0.02 && WW < 1 && !(fa && RG.fp.leg[o.back].act)) { const b = bes ? 0 : Math.sin(Math.PI * (1 - WW)) * STOP.lift, B = RG[o.back]; H3.g.updateMatrixWorld(true);   // 停下：後面那隻腳抬起來收過來
      addRot(B.thigh, rq(1, 0, 0, b)); H3.g.updateMatrixWorld(true); addRot(B.shin, rq(1, 0, 0, -2 * b));
      if (B.ft) { const r0 = sm(clamp((1 - WW) / STOP.rel, 0, 1)), fq = B.foot.b.quaternion.clone().slerp(B.foot.r, r0), tq = B.toe && B.toe.b.quaternion.clone().slerp(B.toe.r, r0), u = sm(clamp((1 - WW - STOP.flat0) / STOP.flat, 0, 1)); H3.g.updateMatrixWorld(true); setQ(B.foot, rq(1, 0, 0, B.ft.b0 + B.gth)); B.foot.b.quaternion.copy(fq.slerp(B.foot.b.quaternion, u)); if (tq) { setQ(B.toe, rq(1, 0, 0, B.ft.b0 + B.gth)); B.toe.b.quaternion.copy(tq.slerp(B.toe.b.quaternion, u)); } } }   // 收過來的腳很快放平（腳尖離地時是朝下的，不放平腳尖會插進地裡 2 公分）；腳先跟著小腿回到腳踝 0°（以前一抬腳就平貼地面、小腿還斜著，腳踝折到 54°），小腿快直了才放平
    H3.on = WW < 0.02 ? [true, true] : o.on.slice();
    H3.back = o.back;
    if (fa) for (let i = 0; i < 2; i++) if (RG.fp.leg[i].act) H3.on[i] = RG.fp.leg[i].on;
    if (hr.mv < mvW && WW > 0.02 && WW < 1 && !(fa && RG.fp.leg[o.back].act)) {   // 停下：收過來的腳走完整條曲線、回到站姿（WW → 0）才算踩地。以前只看多抬的那一點有沒有放完，沒算走路姿勢剩下的彎腿，離地還有 2.2 公分就當成踩到，膝蓋一格打直 18 度
      H3.on[o.back] = false; const f = 1 - o.back; if (!H3.on[f]) H3.on[f] = WW <= STOP.land; }   // 該踩地的腳（停下時後腳抬起來收過來）
    const yW = y + o.y * sc, yB = lerp(H3.g.position.y, yW, RG.fpOn ? Math.max(WW, sm(RG.fp.yk || 0)) : WW); H3.g.position.y = yB; H3.ox = o.x * WW; H3.g.position.add(AQ.v.set(H3.ox * sc, 0, 0).applyQuaternion(H3.g.quaternion));
    if (pin) pinPut(RG, pin, (yW - yB) / sc, o.x - H3.ox, legCl(WW), z => (y - yB) / sc + gr(-z));
  } else { H3.ox = 0; H3.on = [true, true]; if (RG) RG.fpOn = false; }
  if (RG && RG.walk) { const sc = H3.g.scale.x; H3.cyc = lerp(H3.S / sc, 2 * (hr.stepL || 0.4) * (H3.kw || 1) / sc, wS); ancTick(RG, hr, WW, y, gm); footLast(RG, y); }   // cyc：一圈走多遠（停下釘腳用，跟上面兩種走法一樣）
  if (RG && RG.bag) packSway(RG, ph, mvW);
  H3.stL = hr.stepL; H3.gd = hr.gd; H3.gdW = hr.gdW == null ? hr.gd || 0 : hr.gdW; if (RG && RG.rest) { gearTick(); polePose(RG, ph, mvW, st, y, gm); gripTilt(RG); strapTick(RG); }
}
// 起步時把兩隻腳釘回走路姿勢的位置：pinRec 記下（登山客座標），pinPut 用兩節腿反算放回去；身體跟走路姿勢差 dy、dx（混的時候骨盆比較高、比較正），腳搆不到就把整個人放低
// 起步的第一步（hr.ph0＝開始走那一刻的相位）：那時踩著地的腳留在站著時的位置（地上不動）直到抬腳，抬起來之後擺動途中慢慢回到走路的位置；那時已經在擺動的腳也是擺動途中慢慢回去。
// 回傳每隻腳前後要差多少（dz，登山客座標）和比重 w；不是起步就回傳 null
// 停下時腳一放下就釘在地上（H3.anc：腳踝在登山客座標的位置＋那時的相位）：身體停下前還會往前滑一點（相位還在走），以前腳被身體拖著跟著滑 2～3 公分。
// 之後每格照相位走了多少（走路一圈走 H3.S）把腳往後移回原地；站著也釘著，下次起步第一步從這裡出發（startOff）。暖身那 16 格（H3.warm）不記不清
// footTh：腳掌現在的仰角（弧度，腳尖翹起為正）。footOff：仰角 th 時，腳踝比接觸點（heel：腳跟；不是就腳趾根）高多少、往後多少
// footPiv：從貼著斜度 g 轉到仰角 th，腳踝要移多高、往後多少（腳尖比地面翹繞腳跟轉，腳跟抬起繞腳趾根轉，接觸點不動）。footUp：鞋底最低的接觸點離腳踝下面那片斜度 g 的地面多高；h＝腳踝比正下方的地面高多少
function footTh(B){ const q = B.foot.b.getWorldQuaternion(new T.Quaternion()).premultiply(H3.g.getWorldQuaternion(new T.Quaternion()).invert()).multiply(B.foot.q.clone().invert()), v = new T.Vector3(0, 0, -1).applyQuaternion(q); return Math.atan2(v.y, Math.hypot(v.x, v.z)) - B.ft.b0; }
function footOff(F, th, heel){ const c = Math.cos(th), n = Math.sin(th), f = heel ? F.au : F.au - F.lf, v = heel ? F.ay : F.ay - F.hb; return [v * c + f * n, v * n - f * c]; }
function toeTip(B){ const F = B.ft; return new T.Vector3(0, -F.hb, F.lf - F.au - F.tip).applyQuaternion(rq(1, 0, 0, F.b0).multiply(B.toe.q).invert()).applyQuaternion(B.toe.b.getWorldQuaternion(new T.Quaternion()).premultiply(H3.g.getWorldQuaternion(new T.Quaternion()).invert())).add(H3.g.worldToLocal(B.toe.b.getWorldPosition(new T.Vector3()))); }   // 鞋尖底現在在哪（登山客座標）
function footPiv(F, th, g){ const a = footOff(F, th, th > g), b = footOff(F, g, th > g); return [a[0] - b[0], a[1] - b[1]]; }
function footUp(F, th, g, h, air){ const e = heel => { const o = footOff(F, th, heel); return h - o[0] - Math.tan(g) * o[1] - (heel ? 0 : F.hb / Math.cos(g)); }; const tip = () => h + F.tip * Math.sin(th) - F.ay * Math.cos(th) - Math.tan(g) * (F.tip * Math.cos(th) + F.ay * Math.sin(th)); return Math.min(e(true), e(false), air ? tip() : Infinity); }   // air：這隻腳還在空中（腳趾跟著腳掌一樣斜），腳尖也要算
function ancTick(RG, hr, WW, y, gm){
  for (const B of [RG[0], RG[1]]) B.hu = 0;   // hu：釘著的腳現在沒放平（再起步時要從真正的樣子接）
  const A = H3.anc || (H3.anc = [null, null]), sc = H3.g.scale.x, C = H3.cyc || 0, ph = hr.ph, stop = !(hr.mv > 0.5);   // stop：已經不走了（停下中、站著）；C：現在一圈走多遠（登山客座標，平地／階梯照比重）
  if (!H3.warm) { const dp = H3.anP == null ? 0 : ph - H3.anP; H3.anP = ph;
    for (let i = 0; i < 2; i++) if (A[i] && (!(ph - A[i].ph >= 0 && ph - A[i].ph < TAU) || Math.abs(dp) > TAU / 8)) A[i] = null;   // 相位倒退、跳一大格（換山、讀檔）：不釘了
    if (!stop) { for (let i = 0; i < 2; i++) if (!H3.s0 || !(H3.s0w && H3.s0w[i] > 0.999)) A[i] = null; return; } }   // 起步那隻腳抬起來就放開（起步沒走完又停下時，不會拿起步前的釘點把腳拉到 60 公分後面）
  if (!stop || !C) return;
  H3.g.updateMatrixWorld(true); const pin = [], gi = H3.g.getWorldQuaternion(new T.Quaternion()).invert(), gy = H3.g.position.y, ox = H3.ox || 0;
  for (let i = 0; i < 2; i++) { const B = RG[i]; if (!B.foot || !B.ft) continue;
    if (RG.fpOn && RG.fp.leg[i].act) { A[i] = null; continue; }
    if (A[i] && i === H3.back && !H3.on[i]) A[i] = null;   // 停下途中換成這隻當後腳、要抬起來收過來：放開
    const P = H3.g.worldToLocal(B.foot.b.getWorldPosition(new T.Vector3())), th9 = footTh(B), g9 = B.gth, h9 = gm ? (P.y * sc + gy - y - gm(-P.z * sc)) / sc : 0, up = gm ? footUp(B.ft, th9, g9, h9) : 0, ub = i === H3.back && gm && B.toe ? Math.min(up, (e => (e.y * sc + gy - y - gm(-e.z * sc)) / sc)(toeTip(B))) : up, lift = Math.max(0, i === H3.back && gm ? footUp(B.ft, th9, g9, h9, true) : up);   // ub：連鞋尖一起算（照腳趾現在真正的角度），收過來時鞋尖不插進地裡
      // up：鞋底離地多高（登山客座標，負的＝陷下去）
    if (!A[i] && H3.on[i] && !H3.warm) { const r = footPiv(B.ft, th9, g9); A[i] = { x:P.x + ox, wy:(P.y - up - r[0]) * sc + gy, z:P.z - r[1], ph, th0:th9, g:g9, t0:H3.clk || 0 }; }   // 釘下去：左右不含身體擺動，高度用世界座標（階梯、坡都對），差一點點就直接放到地面上（站姿的腿伸直時會陷 0.2 公分，也放回地面）
    const Q = B.foot.b.getWorldQuaternion(new T.Quaternion()).premultiply(gi), tq = B.toe ? B.toe.b.quaternion.clone() : null;
    if (!A[i]) { if (WW > 0 && i !== H3.back && WW < STOP.fade) { const T1 = P.clone(); T1.y -= lift * (1 - sm(clamp((WW - STOP.land) / (STOP.fade - STOP.land), 0, 1))); pin.push({ B, w:1, dz:0, A:T1, Q, tq, fl:false }); }   // 前面那隻腳在 fade～land 之間放到地上
      else if (i === H3.back) pin.push({ B, w:1, dz:0, A:P.clone().setY(P.y - Math.min(0, ub) - lift * (1 - sm(clamp((WW - 0.02) / (STOP.fade - 0.02), 0, 1)))), Q, tq, fl:false });   // 收過來的腳：離地多高照原本的，骨盆為前腳放低時不跟著沉下去；快到站姿時照比重放到地上（剛好在算踩著的那一格貼地）
      continue; }
    const g = A[i].g, tha = lerp(A[i].th0, g, s5(clamp(((H3.clk || 0) - A[i].t0) / STOP.flatT, 0, 1))), rv = footPiv(B.ft, tha, g), At = new T.Vector3(A[i].x - ox, (A[i].wy - gy) / sc + rv[0], A[i].z + rv[1] + C * (ph - A[i].ph) / TAU); if (B.thigh && B.shin && B.thigh.b.getWorldPosition(AQ.v)) { const Hp = H3.g.worldToLocal(AQ.v), h = Math.hypot(Hp.x - At.x, Hp.z - At.z), R = B.ft.L1 + B.ft.L2;
      if (h > C / 2 || h >= R || Hp.y - At.y - Math.sqrt(R * R - h * h) > FPR.pMax) { A[i] = null; continue; } }   // 保底：釘的點離骨盆超過一步、或骨盆要放低超過 pMax 才踩得到，就放開，不把腿拉過去。差一點點踩不到時是骨盆放低（pinPut），腳留在原地（以前直接放開，前腳一格滑 6 公分、膝蓋跳 8 度）
    pin.push({ B, w:1, dz:0, fl:true, th:tha, g, hk:WW, A:At, Q, tq }); }   // 身體還在往前滑（相位還在走）：腳往後移回原地
  if (pin.length) { pinPut(RG, pin, 0, 0, legCl(WW));
 H3.g.updateMatrixWorld(true); for (const p of pin) if (p.fl) { p.B.hu = Math.abs(p.th - p.g) > 0.01 ? 1 : 0; setQ(p.B.foot, rq(1, 0, 0, p.B.ft.b0 + p.th)); if (p.B.toe) setQ(p.B.toe, rq(1, 0, 0, p.B.ft.b0 + Math.max(p.g, p.th))); } }   // 釘著的腳鞋底貼著地面的斜度（跟站姿一樣），不會邊釘邊滾
}
// 停到一半又走：在空中的那隻腳從它真正在的地方（footLast：上一格擺完的位置、角度、快慢）接著走，擺動 RESUME 成內慢慢接回走路的曲線。以前當成腳已經收到站的位置，一格拉過去 4 公分
const RESUME = 0.2;
function footLast(RG, y){
  const sc = H3.g.scale.x; H3.g.updateMatrixWorld(true); const gi = H3.g.getWorldQuaternion(new T.Quaternion()).invert();
  for (let i = 0; i < 2; i++) { const B = RG[i]; if (!B.foot || !B.toe) continue; const P = H3.g.worldToLocal(B.foot.b.getWorldPosition(new T.Vector3())); P.y += (H3.g.position.y - y) / sc;
    B.rl = { P, V:B.rl && !H3.warm ? P.clone().sub(B.rl.P) : new T.Vector3(), Q:B.foot.b.getWorldQuaternion(new T.Quaternion()).premultiply(gi), Qt:B.toe.b.getWorldQuaternion(new T.Quaternion()).premultiply(gi) }; }
}
function resumeTick(RG, o, hr, pin, WW, y){
  const g = hr.mv > 0.5, go = g && H3.rsG === false && !H3.warm; H3.rsG = g;
  for (let i = 0; i < 2; i++) { const B = RG[i], W = o.W, f = ((hr.ph / TAU + W.ph0 + (i ? 0.5 : 0)) % 1 + 1) % 1; if (go) B.rs = !W.stair && (WW > 0.02 || B.hu) && !o.on[i] && B.rl ? { f, df:Math.min(RESUME, (1 - f) * 0.9), l:B.rl, y } : null;
    if (!B.rs) continue; const q = (f - B.rs.f) / B.rs.df, p = pin && pin.find(p => p.B === B); if (!g || !p || o.on[i] || !(q >= 0 && q < 1)) { B.rs = null; continue; } p.rs = B.rs; p.rk = 1 - s5(q); }
}
// k：這隻腳照走路姿勢放幾成（高度、角度），從平踩在地上花 need 圈慢慢到 1，之後不掉回去；kz：前後位置，踩著起步的腳一直是 1，在空中起步的腳花擺動剩下那段慢慢到 1，剩不到 need 圈就先踩在搆得到的地方、那一步釘著不補，下次抬腳才補完
const START = { need:0.2, toe:0.008, toeIn:0.04, toeA:0.012, toeOut:0.7 };   // toe：起步時抬起來的腳，腳尖先離地幾公尺才往前擺；toeIn：花幾圈抬好（toeA：停著時就放在旁邊的那隻，一動就先離地，不拖著走）；toeOut：這次擺動走到幾成時開始放回去
function startOff(RG, o, hr, WW, gr){
  H3.s0 = false; H3.s0w = null; H3.s0o = null; if (hr.ph0 == null || !o.ua || !o.W) return null; const W = o.W, dp = (hr.ph - hr.ph0) / TAU; if (!(dp >= 0 && dp < 1)) return null; let any = false;
  const r = [0, 1].map(i => { const B = RG[i]; if (!B.foot) return null; const f0 = ((hr.ph0 / TAU + W.ph0 + (i ? 0.5 : 0)) % 1 + 1) % 1, fn = f0 + dp;
    const air = f0 >= W.duty, n = Math.max(1 - f0, START.need), q = sm(clamp((fn - f0) / n, 0, 1)), a = sm((1 - f0) / n), w = !air ? (fn < W.duty ? 1 : 1 - sm(clamp((fn - W.duty) / (1 - W.duty), 0, 1))) : fn < 1 ? 1 - q : (1 - a) * (1 - sm(clamp((fn - 1 - W.duty) / (f0 - W.duty + 1e-4), 0, 1)));
    let k = Math.max(WW, q), kz = air ? Math.max(k, sm(clamp((fn - f0) / (1 - f0), 0, 1))) : 1; if (hr.mv > 0.5) H3.s0W = WW; else if (!o.on[i]) { const m = sm(clamp(WW / Math.max(1e-3, H3.s0W || 0), 0, 1)); k = lerp(WW, k, m); kz = lerp(WW, kz, m); }   // 起步途中又停下：照停下的比重放回站姿
    if (w > 1e-3) any = true; if (H3.s0k !== hr.ph0) { const a = H3.anc && H3.anc[i]; (H3.s0z || (H3.s0z = []))[i] = a ? a.z + (H3.cyc || 0) * (hr.ph0 - a.ph) / TAU : B.thigh.p.z; const wl = b => H3.g.worldToLocal(b.getWorldPosition(new T.Vector3())), J = wl(B.toe.b), v = J.clone().sub(wl(B.foot.b)), q0 = B.foot.b.getWorldQuaternion(new T.Quaternion()).premultiply(H3.g.getWorldQuaternion(new T.Quaternion()).invert()); if (B.rl) v.applyQuaternion(q0.invert()).applyQuaternion(B.rl.Q); (H3.s0u || (H3.s0u = []))[i] = v.z - J.z - o.ua[i](f0); (H3.s0c || (H3.s0c = []))[i] = B.rl ? B.rl.P.y + v.y - B.ft.hb - gr(-B.rl.P.z - v.z) : 0; (H3.s0t || (H3.s0t = []))[i] = null; } const z0 = H3.s0z[i]; const b0 = Math.max(f0, W.duty), n0 = 1 - b0, su = sm(clamp(n0 / START.need, 0, 1)) * sm(clamp((fn - b0) / (air && H3.tog ? START.toeA : START.toeIn), 0, 1)) * (1 - sm(clamp(((fn - b0) / n0 - START.toeOut) / (1 - START.toeOut), 0, 1)));   // su：腳尖現在該墊高幾成（剩下的擺動不到 need 圈就少墊）
    return { su, dz:-(-z0 - o.ua[i](f0)) + H3.s0u[i], w, k, kz, c:H3.s0c[i] }; });   // s0u：站著時腳是平的，照腳趾根對齊（ua 是腳踝，沒算坡度和腳跟抬起），不然按下走那一格腳會跳 2 公分。s0c：起步那一刻腳趾根離地多高   // 起步那一刻腳在哪記一次（之後放開釘點也不會變）   // 站著時腳踝在髖關節正下方（poseBody 站姿兩腳直直往下）   // 腳釘在別處（停下時放下的地方）就從那裡起步（站姿的腳踝 z＝髖關節 z）
  H3.s0k = hr.ph0; H3.s0 = any; H3.s0w = r.map(x => x ? x.w : 0); H3.s0o = any ? r.map(x => x ? x.dz * x.w : 0) : null; return any ? r : null;
}
function pinRec(RG, o, s0, WW, ph){
  H3.g.updateMatrixWorld(true); const gi = H3.g.getWorldQuaternion(new T.Quaternion()).invert(), r = [];
  for (let i = 0; i < 2; i++) { const B = RG[i]; if (!B.foot || !B.ft) continue;   // 兩隻腳都照走路姿勢放（只放踩地那隻的話，骨盆為它放低時另一隻腳會跟著插進地裡）
    const S = s0 && s0[i], W = o.W; r.push({ B, on:o.on[i], hk:W ? ((ph / TAU + W.ph0 + (i ? 0.5 : 0)) % 1 + 1) % 1 / W.duty * (s0 && H3.tog ? sm(clamp(WW / STOP.land, 0, 1)) : 1) : 1, w:S ? S.k : o.on[i] ? 1 : WW, wz:S ? S.kz : null, su:S ? S.su : 0, c:S ? S.c : 0, i, dz:s0 && s0[i] ? s0[i].dz * s0[i].w : 0, e:s0 ? H3.s0z[i] - B.thigh.p.z : 0, A:H3.g.worldToLocal(B.foot.b.getWorldPosition(new T.Vector3())), Q:B.foot.b.getWorldQuaternion(new T.Quaternion()).premultiply(gi), tq:B.toe ? B.toe.b.quaternion.clone() : null, At:B.toe ? H3.g.worldToLocal(B.toe.b.getWorldPosition(new T.Vector3())) : null, Qt:B.toe ? B.toe.b.getWorldQuaternion(new T.Quaternion()).premultiply(gi) : null }); }
  return r.length ? r : null;
}
function legExt(RG){ H3.g.updateMatrixWorld(true); const w = b => H3.g.worldToLocal(b.getWorldPosition(new T.Vector3())); return Math.max(...[0, 1].map(i => w(RG[i].thigh.b).distanceTo(w(RG[i].foot.b)) / (RG[i].ft.L1 + RG[i].ft.L2))); }   // 現在比較直的那隻腿伸到幾成長：放回腳時不拉得比動作裡更直，站定以後也不直過走路踩著時的上限（dfe；全直時骨盆差半公分膝蓋就彎 13 度）
function feetNow(RG){ H3.g.updateMatrixWorld(true); const gi = H3.g.getWorldQuaternion(new T.Quaternion()).invert(); return [0, 1].map(i => { const B = RG[i]; return { B, w:1, dz:0, A:H3.g.worldToLocal(B.foot.b.getWorldPosition(new T.Vector3())), Q:B.foot.b.getWorldQuaternion(new T.Quaternion()).premultiply(gi), tq:B.toe ? B.toe.b.quaternion.clone() : null }; }); }   // 兩隻腳現在的樣子，給 pinPut 放回去
const PINCL = 0.999, legCl = WW => 1 - lerp(Math.sqrt(1 - IDLE.cl), Math.sqrt(1 - PINCL), sm(clamp(WW / STOP.land, 0, 1))) ** 2;   // 腿最多伸到幾成長：走路時 PINCL（膝蓋至少留約 5°），站著時可以伸直一點（0～5°），停下和起步照比重慢慢換（膝蓋角度跟「少伸幾成」的平方根成正比）
function qTh(p){ const v = new T.Vector3(0, 0, -1).applyQuaternion(p.Q.clone().multiply(p.B.foot.q.clone().invert())); return Math.atan2(v.y, Math.hypot(v.x, v.z)) - p.B.ft.b0; }
function pinPut(RG, pin, dy, dx, cl, gh){   // cl：腿最多伸到幾成長（預設 PINCL，膝蓋至少留約 5°）；gh(z)：登山客座標 z 那裡的地面高度（起步時擺動那隻腳的腳尖不能比它低）
  cl = cl || PINCL;
  const sc = H3.g.scale.x; H3.g.updateMatrixWorld(true); let drop = 0; const gq = H3.g.getWorldQuaternion(new T.Quaternion()).invert();
  // w：踩地那隻腳 1（整個照走路姿勢）；擺動那隻照混的比重從站姿慢慢換過去（第一格不會跳）；e：起步那一刻這隻腳離站姿的位置多遠（身體已經往前一點、腳還釘在地上），從腳真的在的地方開始換
  const sp = pin.find(p => p.on && p.At), gy = sp ? sp.At.y + dy : -Infinity;   // 踩地那隻的腳趾根高度＝地面上腳趾根該在的高度
  for (const p of pin) { const B = p.B, Bp = H3.g.worldToLocal(B.foot.b.getWorldPosition(new T.Vector3())), Qw = p.Q.clone(); p.T = p.A.clone(); p.T.x += dx; p.T.y += dy; p.T.z += p.dz; if (p.wz != null) p.T.y += gh(p.At.z + p.dz) - gh(p.At.z);   // 起步的腳前後移了 dz：高度跟著移到那裡的地面（坡上才差得到，以前腳會浮起來 5 公分）
   
    if (p.w < 1) { p.Q = B.foot.b.getWorldQuaternion(new T.Quaternion()).premultiply(gq).slerp(Qw, p.w); if (p.Qt) p.Qtb = B.toe.b.getWorldQuaternion(new T.Quaternion()).premultiply(gq).slerp(p.Qt, p.w);   // 腳趾照「對地面」的角度混（照自己的轉角混，腳掌斜一半時腳尖會往下插）
      if (p.At) { const Bt = H3.g.worldToLocal(B.toe.b.getWorldPosition(new T.Vector3())); Bt.z += p.e || 0; Bt.y = p.wz != null ? gh(lerp(Bt.z, p.At.z + p.dz, p.wz)) + B.ft.hb + p.c : Math.max(Bt.y, gy); const At = p.At.clone().add(p.T).sub(p.A), v = p.At.clone().sub(p.A).applyQuaternion(Qw.clone().invert()).applyQuaternion(p.Q); p.T.lerpVectors(Bt, At, p.w); if (p.wz != null) p.T.z = lerp(Bt.z, At.z, p.wz); p.T.sub(v);
        if (gh && p.Qtb) { const F = B.ft, e = new T.Vector3(0, -F.hb, F.lf - F.au - F.tip).applyQuaternion(rq(1, 0, 0, F.b0).multiply(B.toe.q).invert()).applyQuaternion(p.Qtb).add(p.T).add(v); let up = gh(e.z) - e.y; if (p.wz != null) { if (H3.s0t[p.i] == null) H3.s0t[p.i] = Math.max(0, up); up += START.toe / sc * p.su - H3.s0t[p.i] * (1 - p.w); } p.T.y += Math.max(0, up); } }   // 腳尖：腳掌和腳趾各混一半時還是會往下插 0.5 公分，照地面抬上來   // 混之前的腳趾根不低於地面（站姿和走路姿勢混一半時腳會沉下去）； 繞腳趾根混（腳趾根的位置照比重混、腳踝照腳掌的角度放），腳尖不會插進地裡
      else p.T.lerpVectors(Bp, p.T, p.w); }
    if (p.rs) { const s = p.rs, id = () => new T.Quaternion(); if (!s.d) { s.d = s.l.P.clone().add(s.l.V); s.d.y -= (H3.g.position.y - s.y) / sc; s.d.sub(p.T); s.r = s.l.Q.clone().multiply(p.Q.clone().invert()); s.t = p.Qtb && s.l.Qt.clone().multiply(p.Qtb.clone().invert()); } p.T.addScaledVector(s.d, p.rk); p.Q = id().slerp(s.r, p.rk).multiply(p.Q); if (p.Qtb && s.t) p.Qtb = id().slerp(s.t, p.rk).multiply(p.Qtb); }
    const F = p.B.ft, R = (F.L1 + F.L2) * cl, H = H3.g.worldToLocal(p.B.thigh.b.getWorldPosition(new T.Vector3()));
    if (p.fl || p.on) { const t0 = p.fl ? p.th : qTh(p), t = { a:p.T.clone(), th:t0 }, d = heelReach(t, F, H, Math.min(p.w, p.hk));   // hk：釘著的腳是走路比重（站好＝0，不抬腳跟，搆不到就骨盆放低），走著的腳是這一步踩了幾成
      if (d[0]) { p.T.y += d[1]; p.T.z += d[2]; if (p.fl) p.th = t.th; else { p.Qtb = p.Qtb || p.Qt; p.Q = rq(1, 0, 0, d[0]).multiply(p.Q); } } }   // 停住、起步時踩著的後腳：身體往前移、腿快伸直時繞腳趾根抬腳跟（跟走路踩著的腳同一個算法），不把膝蓋拉直
    const h2 = (p.T.x - H.x) ** 2 + (p.T.z - H.z) ** 2;
    if (H.distanceTo(p.T) > R && h2 < R * R) drop = Math.max(drop, H.y - p.T.y - Math.sqrt(R * R - h2)); }
  if (drop > 0) { H3.g.position.y -= drop * sc; for (const p of pin) p.T.y += drop; H3.g.updateMatrixWorld(true); }
  const gi = H3.g.getWorldQuaternion(new T.Quaternion()).invert();
  for (const p of pin) { const B = p.B, F = B.ft, H = H3.g.worldToLocal(B.thigh.b.getWorldPosition(new T.Vector3())), D = p.T.clone().sub(H), n = Math.min(D.length(), (F.L1 + F.L2) * cl), dn = D.normalize();
    const a = (F.L1 * F.L1 - F.L2 * F.L2 + n * n) / (2 * n), h = Math.sqrt(Math.max(0, F.L1 * F.L1 - a * a)), pole = new T.Vector3(0, 0, -1).addScaledVector(dn, dn.z).normalize(), K = H.clone().addScaledVector(dn, a).addScaledVector(pole, h), A = H.clone().addScaledVector(dn, n);
    aim(B.thigh, K.x - H.x, K.y - H.y, K.z - H.z); aim(B.shin, A.x - K.x, A.y - K.y, A.z - K.z); B.shin.b.updateMatrixWorld(true);
    B.foot.b.quaternion.copy(B.shin.b.getWorldQuaternion(new T.Quaternion()).premultiply(gi).invert().multiply(p.Q));
    if (p.Qtb) B.toe.b.quaternion.copy(p.Q.clone().invert().multiply(p.Qtb)); else if (p.tq) B.toe.b.quaternion.copy(p.tq); }
}
// 背包、睡墊跟著走路輕輕晃（art/hiker3d-acc.py 給的 Bag、Pad 骨頭）：身體每步上下一次，背包慢半拍前後點一下；重心左右換腳，背包慢半拍左右擺，睡墊兩頭再多擺一點。
// 照相位算（不是彈簧），同一個相位每次都一樣、頭尾接得上；停下來（mv→0）就不晃。角度都是弧度
const SWAY = { pitch:0.035, roll:0.025, lag:0.6, pad:0.035, padLag:1.1, padYaw:0.02 };
// 動作（actPose）擺好身體後再叫一次：照新姿勢重新帶包
function packAct(RG){ if (RG.bag && RG.bag.sw) packSway(RG, RG.bag.sw[0], RG.bag.sw[1]); }
function packSway(RG, ph, mv){
  RG.bag.sw = [ph, mv];
  const B = RG.bag, W = SWAY, a = mv * W.pitch * Math.cos(2 * ph - W.lag), b = mv * W.roll * Math.sin(ph - W.lag), c = mv * W.pad * Math.sin(ph - W.padLag), d = mv * W.padYaw * Math.cos(ph - W.padLag);
  if (B.p0) B.b.position.copy(B.p0); else B.p0 = B.b.position.clone();   // 上一格靠背轉過的先放回去
  follow(B, RG.chest, AQ.b.setFromEuler(new T.Euler(a, 0, b, 'XZY'))); packBack(RG);
  follow(RG.pad, B, AQ.b.setFromEuler(new T.Euler(0, d, c, 'XZY')));
}
// 背包兩點帶（主控 2026-12-28）：真的背包上面掛在肩上、下面腰帶扣在腰上，背板跟著背面的連線。包身還是一整塊：上緣跟胸口，下緣跟著腰前後走（以前只跟胸口，後仰時下背頂進包裡，前傾時下緣離背 7 公分）。
// 只看現在這一格的姿勢，連續、不記上一格。top 轉軸：離背包骨頭多遠（往上、往後，公尺；負的＝往前，落在肩膀那一線）；low 下背那一點：離腰骨多遠；tuck 每種包平常多往背靠幾度
const PACKBACK = { top:[0, -0.17], low:[0.01, 0.07], tuck:{ pack_old:3.4, pack_light:3.1, pack_frame:2.8, pack_old_rain:2.7, pack_light_rain:2.8, pack_frame_rain:0.8 } };
function packBack(RG){
  const B = RG.bag, C = RG.chest, S = RG.spine, L = PACKBACK; if (!B || !C || !S || B.b.parent !== C.b) return;
  const k = H3.g.getWorldQuaternion(new T.Quaternion()).invert(), now = r => r.b.getWorldQuaternion(new T.Quaternion()).premultiply(k).multiply(r.q.clone().invert()), qc = now(C);
  const at = (r, q, p) => H3.g.worldToLocal(r.b.getWorldPosition(new T.Vector3())).add(p.clone().sub(r.p).applyQuaternion(q)), P0 = new T.Vector3(0, L.top[0], L.top[1]).add(B.p), L0 = new T.Vector3(0, L.low[0], L.low[1]).add(S.p);
  const v = at(S, now(S), L0).sub(at(C, qc, P0)).applyQuaternion(qc.invert()), v0 = L0.sub(P0), e = H3.gear && H3.gear.pack, x = Math.atan2(v0.z, -v0.y) - Math.atan2(v.z, -v.y) + (e && L.tuck[e.file] || 0) * Math.PI / 180;
  const ci = C.q.clone().invert(), R = new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0).applyQuaternion(ci), x), u = H3.g.getWorldScale(new T.Vector3()).y / C.b.getWorldScale(new T.Vector3()).y, P = new T.Vector3(0, L.top[0], L.top[1]).multiplyScalar(u).applyQuaternion(ci).add(B.p0);
  B.b.position.copy(B.p0).sub(P).applyQuaternion(R).add(P); B.b.quaternion.premultiply(R); B.b.updateMatrixWorld(true);
}
// 一根骨頭跟著上一節現在的轉動走，再多轉 R（登山客座標）
function follow(r, par, R){
  if (!r || !par) return;
  const k = H3.g.getWorldQuaternion(new T.Quaternion()).invert(), cur = par.b.getWorldQuaternion(new T.Quaternion()).premultiply(k).multiply(par.q.clone().invert());
  setQ(r, R.clone().multiply(cur));
}
// ───────── 動作試衣間（tools/motionroom）用：在別的場景裡擺跟遊戲一模一樣的姿勢（同一套找骨頭、描邊、角度）。遊戲畫面不走這裡
// rig = F3.rig.attach(THREE, gltf.scene)：rig.g 放進自己的場景；F3.rig.pose(rig, { ph, mv, stair, up, S })：S＝一個循環走幾公尺（遊戲裡照 trail.js 量，沒給照預設）
//   上階梯：stair:1, stepL（一階深，公尺）, rise（一階高）；坡：gd（坡度，正＝上坡）；轉彎：lead（前面的路要轉多少，弧度，頭先轉）；
//   起步、停下：mv＝目標（0 或 1）、mvS＝現在換到多少（0～1，停下時後面那隻腳會抬起來收）；gear：{ pack, pole, lamp } 穿哪些裝備
function rigRun(h, fn){ const k = [H3, GLB, FC]; H3 = h.h; GLB = h.glb; FC = h.fc; try { return fn(); } finally { h.fc = FC; H3 = k[0]; GLB = k[1]; FC = k[2]; } }
F3.rig = {
  attach:function(T_, root){
    if (!T) T = T_; const g = new T.Group(), body = new T.Group(); body.position.y = HK.py; g.add(body);
    const h = { h:{ g, body, sh:new T.Object3D(), am:new T.Object3D(), loft:{ ring:function(){}, pa:{}, na:{} } }, glb:root, fc:null, g };
    rigRun(h, attachModel); faceLoad(cv => rigRun(h, () => faceSet(cv))); if (SX.moves3d) SX.moves3d.ready(); return h;
  },
  // 該踩地的腳 [左, 右]：照走路／爬階梯的相位表（平地、坡、階梯、一階兩步、起步、停下都有），s 跟 pose 一樣。腳晚落地、浮著，量的時候就會被抓出來
  stance:function(h, s){ F3.rig.pose(h, s); return h.h.on ? h.h.on.slice() : [true, true]; },
  // 新動作清單（js/moves3d.js 換算好的）：F3.rig.pose(rig, { act:id, t:秒 }) 原地、平地擺出來
  acts:SX.moves3d ? SX.moves3d.ACTS : [],
  pose:function(h, s){
    return rigRun(h, function(){ faceTick(); if (s.S > 0) H3.S = s.S; H3.gearFix = s.gear || { pack:'pack_old', pole:'pole_old' }; if (H3.rig) H3.rig.strapK = s.strap || null; const hrOf = q => ({ ph:q.ph || 0, mv:q.mv == null ? 1 : q.mv, stair:q.stair || 0, up:q.up || 0, gd:q.gd || 0, gdW:q.gdW, stepL:typeof q.gm === 'function' && q.stepL === 0 ? 0 : q.stepL || 0.4, mvS:q.mvS, rise:q.rise == null ? 0.17 : q.rise, ph0:q.ph0, it:q.it }), hr = hrOf(s), ph = hr.ph, rs = hr.rise;
      // 地面：階梯（stair > 0）一階 stepL 深、rise 高，身體走到哪一階跟 hero.ph 對齊（跟 trail.js 一樣）；坡（gd）照坡度；整個人放在腳下那一階的高度
      const tr = s.tread || (hr.stepL > 0.7 ? 2 * hr.stepL : hr.stepL || 0.4), ub = q => (q / Math.PI - FPR.lock) * hr.stepL, gmOf = q => hr.stair > 0 ? du => (Math.floor((ub(q) + du) / tr) - Math.floor(ub(q) / tr)) * rs : du => hr.gd * du;   // tr：一階多深（trail.js 一段只有一階時一階走兩步：一步 0.8、一階 1.6）
      H3.lead = s.lead || 0; H3.g.rotation.y = s.yaw != null ? s.yaw : -(s.turn || 0) * TURN.yaw;   // turn：跟遊戲一樣整個人轉 turn × TURN.yaw
      if (s.act) { hr.mv = 0; hr.mvS = 0; hr.stair = hr.gd = 0; } if (SX.moves3d && H3.rig) { SX.moves3d.reset(H3.rig); H3.rig.curled = null; } memReset(); const pz = H3.gear && H3.gear.pole && H3.gear.pole.objs; if (pz) pz.forEach(q => { if (q.isMesh) q.visible = true; });   // 新動作：先原地站好再疊動作（上一個動作收起來的杖拿回來）   // 手指放回原位後要重新握；登山杖擺動的記憶清掉（同一個相位每次擺出來都一樣）
      H3.odo = 0;   // 停下時釘腳的記憶每次重算：要的話 s.hist 給前面幾格（跟 s 一樣的格式，照時間先後），先照順序走一遍
      if (Array.isArray(s.hist) && s.hist.length && !s.act) {   // 先在第一格暖身（跟下面一樣），再照順序把前面幾格走一遍，每格用自己的參數
        // 跟遊戲給一樣的資料（有給才用）：gdW 扣掉台階的坡度、stepL 0＝這裡不是階梯、kw／stA／cyT 步道比例和前面階梯一階多深、yaw 朝哪、dist 沿路真的走到哪（沒給照相位估）、path 在路上的 x、z；彎道上往前 du 公尺照 kw 換成沿路幾公尺
        let d0 = null; const as = (q, warm) => { if (q.lead != null) H3.lead = q.lead; if (q.yaw != null) H3.g.rotation.y = q.yaw; for (const k of ['kw', 'stA', 'cyT']) if (q[k] != null) H3[k] = q[k]; if (q.dist == null) return null;
          const d = warm || d0 == null ? 0 : (q.dist - d0) * (H3.kw || 1), P = H3.path || (H3.path = new T.Vector3()); d0 = warm ? null : q.dist; H3.odo += d / H3.g.scale.x; if (q.path) { P.x = q.path.x; P.z = q.path.z; } else { P.x -= Math.sin(H3.g.rotation.y) * d; P.z -= Math.cos(H3.g.rotation.y) * d; } return q.dist; };
        const run = (q, warm) => { const h2 = hrOf(q), g = typeof q.gm === 'function'; if (h2.mvS == null) h2.mvS = h2.mv; if (q.S > 0) H3.S = q.S; H3.warm = warm; H3.g.position.set(0, 0, 0); h2.dist = as(q, warm); poseFrame(h2, g ? q.y || 0 : h2.stair > 0 ? Math.floor(ub(h2.ph) / tr) * rs : 0, g ? (q.kw ? du => q.gm(du / Math.max(0.2, q.kw)) : q.gm) : gmOf(h2.ph), 1 / 60); };
        H3.wy = H3.wp = null; const q0 = s.hist[0]; for (let k = 16; k >= 1; k--) run(Object.assign({}, q0, { ph:(q0.ph || 0) - k * Math.PI / 16 }), true);
        s.hist.forEach(q => run(q, false)); run(s, false); return H3.g; }
      if (typeof s.gm === 'function' && !s.act) { H3.wy = H3.wp = null; if (hr.mvS == null) hr.mvS = hr.mv; for (let k = 16; k >= 0; k--) { hr.ph = ph - k * Math.PI / 16; H3.warm = k > 0; H3.g.position.set(0, 0, 0); poseFrame(hr, s.y || 0, s.gm, 1 / 60); } H3.warm = false; return H3.g; }   // 試衣間給真的地面：y＝身體底下的地面高度（stairLift）、gm(往前 u 公尺)＝那裡比 y 高多少（階梯一階一階）
      // 骨盆往上是慢慢升的（跟前幾格有關）：先從半圈前走到這裡，同一個相位每次擺出來都一樣，跟遊戲裡走到這裡一樣
      H3.wy = H3.wp = null; if (hr.mvS == null) hr.mvS = hr.mv; for (let k = 16; k >= 0; k--) { hr.ph = ph - k * Math.PI / 16; H3.warm = k > 0; const y0 = hr.stair > 0 ? Math.floor(ub(hr.ph) / tr) * rs : 0; H3.g.position.set(0, 0, 0); if (k === 0 && s.act) { hr.act = s.act; hr.t = s.t || 0; hr.out = s.out; } poseFrame(hr, y0, gmOf(hr.ph), 1 / 60); } H3.warm = false;
      return H3.g; });
  },
};
// ───────── 身上的裝備（主人 2026-12-22：登山客身上所有裝備都加做）：art/gear3d/<裝備 id>.glb（art/gear3d.py 照手繪裝備圖做的），穿哪件才載哪件。
// 檔案裡每個零件的名字＝掛在哪根骨頭（Bag、Pad、Chest、Hips、Head），座標是模型站好時的座標；登山杖（Pole）每格照手和杖尖擺。
// 新動作疊上去：登山杖不收起來、不會不見（moves3d 的 pole）：hold＝杖尖釘在原地、杖長不變、握把往手那邊指；rigid＝跟著手（舉起來）；
//   oneL＝左手握兩支（另一隻手空出來喝水、揮手），slide＝各自握著撐在身體前面：杖穿過拳頭、杖尖在地上（握的地方在握把下面一點）。從站姿照動作的份量慢慢換過去
const ACTFACE = { cheer:'happy', wave:'happy' };
// 杖往下垂（主控 2026-12-26：歡呼時杖照設定圖往下垂、在手臂外側）：out＝杖往外斜幾度、fwd＝往前斜幾度、lift＝手比站姿高多少（公尺，照身體比例）就整個換成往下垂
// 杖尖落地（主控 2026-12-26：放下時杖尖離地 1 公分內先決定落點，之後直直往下，落地後鎖住）：落點＝站姿的杖尖；離落點高度 h[0] 以內水平慢慢對過去，h[1] 以內完全在落點正上方
const LAND = { h:[0.02, 0.005] };
// 舉手那段不用動作檔（主控 2026-12-26：動作檔第 5～8 格手太衝，杖照手的高度轉，杖尖跟著往後甩再往前）：起點＝站姿，終點＝動作第 fr 格（手舉好停住，姿勢已收）
// 手的位置、杖的方向各用一條照時間走的五次曲線，同時起訖，起訖速度、加速度都是 0。手腕繞肩膀走弧線（方向從起點轉到終點、中間往前多 fwd、離肩膀的距離慢慢換），手肘往起點、終點中間那邊彎；杖方向從起點直接轉到終點，不照手的高度
const RAISE2 = { acts:['cheer'], fr:33, fwd:0.25, up:0.8, over:0.03, back:0.25, lag:[0, 0.05] };   // up：幾秒到頂；over：到頂稍微過頭幾成，back 秒收回來；lag：左手、右手各晚幾秒動（主控 2026-12-29：到頂不急停、兩手不完全同時）。fr ÷ 30 要不小於 up＋back＋lag
const sm5 = x => x * x * x * (x * (6 * x - 15) + 10);   // 頭尾速度、加速度都是 0 的平滑曲線
const RAISE = { out:38, fwd:10, lift:0.4, u0:0 };   /* out 22→30（主控 2026-12-26：歡呼手腕折是杖跟前臂夾角太大，杖往外斜多一點） */   // u0：手舉高幾成以後杖（手）的方向才開始轉（主控 2026-12-26：舉手剛開始讓手肘、前臂先動，手腕晚幾格跟上）
// 看風景開始、結束：杖尖從站姿的地方抬起來點到待機的地方（待機的杖尖往外、往前各 6 公分），不會一格跳過去
// 杖尖落點記在哪個名字、第幾秒：坐著接在坐下後面，兩個算同一段，不重新記（重記會跳 3.9 公分）
function tipKey(id, t){ const A = x => SX.moves3d.ACTS.find(a => a.id === x); return id === 'benchidle' ? ['bench', A('bench').dur + t - A('benchidle').in] : [id, t]; }
function actPose(RG, id, t, out){
  const lk = SX.moves3d.LOOK.side[id] || 0; if (lk) id = SX.moves3d.LOOK.base;   // 看風景：就是待機（手、杖、腳都照待機，手臂表也用待機的），只多了頭和上背左右看
  const e = H3.gear && H3.gear.pole, ps = e && e.poles, r = RG.root, st = [], v = new T.Vector3();
  if (ps) for (let i = 0; i < 2; i++) { const pl = ps[i], hb = RG[i] && RG[i].hand; if (!pl || !hb) continue; r.updateMatrixWorld(true);
    const G = pl.getWorldPosition(new T.Vector3()), tp = pl.localToWorld(new T.Vector3(0, -(e.len || 1), 0));
    st[i] = { tip:tp, d0:tp.clone().sub(G).normalize(), G, L:tp.distanceTo(G), fist:hb.worldToLocal(G.clone()), ...armNow(RG[i]) }; }
  if (ps && (ALIM.acts.includes(id) || (SX.moves3d.self && SX.moves3d.self(id)))) { const K = RG.tipK || (RG.tipK = {}); const [kid, kt] = tipKey(id, t); if (!K[kid] || kt < K[kid].t) { K[kid] = {}; } const Q = K[kid]; Q.t = kt; if (!Q.set && IDLEA.acts.includes(id)) idleKeep(RG, Q);
    st.forEach(S => { if (S) S.K = Q; }); if (!(H3.mvS > 0) && [0, 1].every(i => !st[i] || RG[i].pin)) Q.set = true; }   // 身體停穩、兩支杖都插好了，手的位置（idleKeep）才記住不再更新。杖尖在哪只看 polePose 的那條路（tipPath）
  RG.idleOn = IDLEA.acts.includes(id) && out == null;   // 待機：杖尖要插在站好的地方再往前、往外一點（tipPath 移過去）
  if (FC) { FC.want = ACTFACE[id] || 'normal'; FC.byAct = true; }   // 表情：歡呼、揮手用開心的臉（只有一張開心臉，沒有分大笑、微笑）
  atabLoad(); if (F3.armTab && F3.armTab.T && !RG.fixTf) { RG.fixT = Object.assign({}, F3.armTab.T); RG.fixTf = 1; }   // 讀進來的手臂表
  if (ps && ALIM.acts.includes(id) && (!(RG.fixT && RG.fixT[id]) || (RAISE2.acts.includes(id) && !(RG.rk && RG.rk[id])))) RG.fixS = poseSave(RG);   // 站姿存起來（第一次做這個動作時整段先算一遍要用）
  const kS = 1 - (H3.mvS || 0);   // 動作都是站著做的：身體站定幾成才接手幾成（腳還跨著時接手，骨盆會把後腿拉直、膝蓋一格跳 8 度；喘氣會把還在收的後腳壓在地上拖 6 公分、腳掌轉歪 39 度）
  const feet = IDLEA.acts.includes(id) ? feetNow(RG) : null;
  RG.actId = id; const R = SX.moves3d.apply(RG, id, t, { out, poles:st, look:lk, k:kS }); H3.act = R; if (feet && R && R.w > 1e-4) pinPut(RG, feet, 0, 0, Math.min(legExt(RG), lerp(1, FPR.dfe, R.w)));   // 待機動作會把兩腳放成一樣高、鞋底水平：放回這一格原本的地方（釘著的貼著坡，起步跨著的照走路）
  if (R && R.drink && out != null) { R.drink.c *= kS; R.drink.cut = true; }   // 喝到一半被叫走：杖跟著身體起步收回來，不留在原地
  r.updateMatrixWorld(true); if (R) packAct(RG); if (R && R.w > 1e-4) idleArms(RG, id, R.w, st, out);
  if (!ps || !R) { bottlePose(RG, R); return; }
  const w = R.w, mode = R.pole, gq = H3.g.getWorldQuaternion(new T.Quaternion()), fwd = new T.Vector3(0, 0, -1).applyQuaternion(gq), up = AQ.v2 || (AQ.v2 = new T.Vector3(0, -1, 0)), k = RG.k || 1;
  const put = (pl, G, tp) => { pl.position.copy(r.worldToLocal(G.clone())); r.worldToLocal(v.copy(tp)); pl.quaternion.setFromUnitVectors(up, v.sub(pl.position).normalize()); };
  const sideOf = p => new T.Vector3(Math.sign(H3.g.worldToLocal(p.clone()).x) || 1, 0, 0).applyQuaternion(gq);
  // 拿著杖、杖尖撐在拳頭前面（a[0]）、外面（a[1]）一點的地上：杖尖往同一個方向推到離握把剛好一根杖長（握在握把，主控 2026-12-26），手腕轉到握把對著杖尖（站姿→動作照 w 換過去）
  const raiseDir = (i, S) => { const G0 = gripW(RG[i]).G, u = sm5(clamp(((G0.y - S.G.y) / (RAISE.lift * k * H3.g.scale.y) - RAISE.u0) / (1 - RAISE.u0), 0, 1)), dS = S.tip.clone().sub(S.G).normalize();   // u：手舉起來幾成
    const sd = sideOf(G0), D = Math.PI / 180, dH = new T.Vector3(0, -Math.cos(RAISE.out * D), 0).addScaledVector(sd, Math.sin(RAISE.out * D)).addScaledVector(fwd, Math.sin(RAISE.fwd * D)).normalize(); return dS.clone().applyQuaternion(new T.Quaternion().slerp(new T.Quaternion().setFromUnitVectors(dS, dH), u)); };   // 往下垂、往外斜：站姿的方向 → 舉高的方向走最短的轉法
  if (ps && ALIM.acts.includes(id) && !(RG.fixT && RG.fixT[id]) && window.__ARMTAB_BUILD) armTable(RG, id, st, raiseDir);
  if (ps && RAISE2.acts.includes(id) && RG.fixT && RG.fixT[id] && !(RG.rk && RG.rk[id]) && RG.fixS) { const P1 = poseSave(RG); raiseKey(RG, id, st, RG.fixS, raiseDir); poseLoad(P1); r.updateMatrixWorld(true); RG.fixS = null; }   // 讀表的時候：舉手那段的起點、終點還是要記一次（很快）   // 第一次做這個動作：整段先算一遍哪裡會超過
  const TB = R.w > 1e-4 && ALIM.acts.includes(id) && RG.fixT && RG.fixT[id] ? [0, 1].map(i => { const x = armTabAt(RG, id, i, t); return x && (out != null || kS < 1) ? x.map(q => q * w) : x; }) : null; if (TB) { for (let i = 0; i < 2; i++) clavSet(RG, i, TB[i][4]); r.updateMatrixWorld(true); }   // 鎖骨照表格收
  const one = (i, hi, a) => { const S = st[i], B = RG[hi]; for (let it = 0; it < 3; it++) { const g = gripW(B), tp = g.G.clone().addScaledVector(fwd, a[0] * k).addScaledVector(sideOf(g.G), a[1] * k); tp.y = S.tip.y;
      const hv = tp.clone().sub(g.G); hv.y = 0; const dy = g.G.y - tp.y; if (dy > 0 && dy < S.L && hv.lengthSq() > 1e-8) tp.copy(g.G).addScaledVector(hv.normalize(), Math.sqrt(S.L * S.L - dy * dy)).setY(S.tip.y);
      const dT = S.tip.clone().sub(S.G).normalize().lerp(tp.sub(g.G).normalize(), w).normalize(), dz = g.G.y - S.tip.y; if (g.G.y + dT.y * S.L < S.tip.y && dz > 0 && dz < S.L) { const hz = Math.hypot(dT.x, dT.z); if (hz > 1e-6) { const hs = Math.sqrt(S.L * S.L - dz * dz) / S.L / hz; dT.set(dT.x * hs, -dz / S.L, dT.z * hs); } }   // 杖尖不插進地裡（站姿→動作換到一半時方向是混的，杖會往下戳）：方向照水平不變、往下壓到杖尖剛好在地上
      if (hi === i) holdTurn(B, S, w, dT); else gripAim(B, dT); } return gripW(B); };
  if (mode === 'oneL' && st[0]) armMix(RG[0], st[0], armNow(RG[0]), w);   // 拿兩支杖的左手：從走路或站著的樣子照份量換過去（以前動作第一格手就跳 10 公分）
  const lh = 0, oneL = mode === 'oneL', gA = oneL && st[lh] ? one(lh, lh, POLEA.oneL) : null, PB = gA && st[1] ? pairAt(RG[lh], gA, e, ps[1], st[1].L) : null;   // RG[0]＝左邊那隻（buildHiker 照骨名 Left 找的）；PB：右手那支在左手裡的位置
  const HV = oneL && R.ph && R.ph.hand === 'R' && st[0] && st[1] && PB ? handOver(RG, st, t, PB) : null; bottlePose(RG, R);
  for (let i = 0; i < 2; i++) { const pl = ps[i], S = st[i]; if (!pl || !S) continue;
    if (mode === 'self') { const tp = selfArm(RG, i, R.drink && !i ? { hands:Object.assign({}, R.hands, { a:0 }) } : R, S), g = gripW(RG[i]), d = tp.clone().sub(g.G).normalize(); put(pl, tp.clone().addScaledVector(d, -S.L), tp); poleRoll(pl, RG[i], i); if (R.drink) { if (i) selfDrink(RG, R, S, pl, put); } else selfRest(RG, i, R); continue; }   // 喘氣、坐下：杖尖、杖的方向都是照時間算好的曲線，手跟著握把
    if (mode === 'raise') { const dT = raiseArms(RG, id, i, t) || raiseDir(i, S);
      gripAim(RG[i], dT); if (TB) armFix(RG, i, 'grip', TB[i]); const g = gripW(RG[i]); let tp = g.G.clone().addScaledVector(dT, S.L); if (ALIM.acts.includes(id)) { const h = tp.y - S.tip.y, b = sm(clamp((LAND.h[0] - h) / (LAND.h[0] - LAND.h[1]), 0, 1)); if (b > 0) { tp.x += (S.tip.x - tp.x) * b; tp.z += (S.tip.z - tp.z) * b; tp.y = Math.max(tp.y, S.tip.y); } }
      put(pl, tp.clone().addScaledVector(tp.clone().sub(g.G).normalize(), -S.L), tp); if (ALIM.acts.includes(id)) poleRoll(pl, RG[i], i); continue; }   // 手腕轉到握把對著杖，杖照走路的握法握在拳頭裡
    if (mode !== 'oneL' && mode !== 'slide') { const B = RG[i], dT = holdHand(RG, i, S, w, TB && TB[i]); put(pl, S.tip.clone().addScaledVector(dT, -S.L), S.tip); continue; }   // hold：杖尖釘在地上不動、杖長不變，手腕轉到握把對著杖尖，手的位置再照握把反推（holdHand）
    if (HV && i === 1) { let g = gripW(RG[1]); const d0 = g.d, fS = sm(clamp((t - HO.take[0]) / (HO.ret[0] + 0.15 - HO.take[0]), 0, 1)), dO = new T.Vector3(0, -1, 0).addScaledVector(sideOf(g.G), HO.dOut[0]).addScaledVector(fwd, HO.dOut[1]).normalize(), d1 = d0.clone().lerp(dO, fS).normalize();   // 拿回來之後：杖往下、往外、往前一點（不用站姿的方向：站姿杖尖在後面，手在肚子前時杖會往後穿過腿），不照動作檔手的轉角（主控 2026-12-26：第 120 格杖穿過身體，是「拿回來往右邊走」那段 3.62～4.2 秒）
    if (fS > 1e-4) { gripAim(RG[1], d1); g = gripW(RG[1]); }
    const Gs = g.G.clone().lerp(HV.G, HV.pL), ds = d1.clone().lerp(HV.d, HV.pL).normalize(), dy = S.tip.y - (Gs.y + ds.y * S.L); if (dy > 0) Gs.y += dy; put(pl, Gs, Gs.clone().addScaledVector(ds, S.L)); continue; }   // 喝水：右手的杖照走路的握法拿在右手，交給左手時滑到左手那支旁邊（往上錯開），做完再拿回來
    if (oneL && i !== lh) { if (!PB) continue; const Gb = S.G.clone().lerp(PB.G, w), Tb = S.tip.clone().lerp(PB.tip, w), dy = S.tip.y - Tb.y; if (dy > 0) { Gb.y += dy; Tb.y += dy; } put(pl, Gb, Tb); continue; }   // 揮手：右手那支跟左手那支並排（pairAt），杖尖不低於地面
    const g = i === lh && gA ? gA : one(i, i, POLEA[mode] || POLEA.oneL); put(pl, g.G, g.G.clone().addScaledVector(g.d, S.L)); }
}
// 杖尖撐在拳頭前面、外面多少（公尺）：oneL 左手拿兩支時自己那支；slide 坐下站起來撐著（主控 2026-12-26：坐長椅杖張太開，改成往前、不往兩邊張）
const POLEA = { oneL:[0.07, 0.07], slide:[0.15, 0.03] };
// 拿杖的手跟杖的固定關係（主控 2026-12-26：做動作時拿杖的手都用走路那套握法，走路是 0 穿過）：握把中心＝手腕＋Rh·off，往杖尖的方向＝Rh·kax（Rh：手現在對站好時轉了多少，登山客座標；跟 polePose、gripTilt 同一套）。回傳世界座標
function gripW(B){
  const g = B.grip, gq = H3.g.getWorldQuaternion(new T.Quaternion()), Rh = gq.clone().invert().multiply(B.hand.getWorldQuaternion(new T.Quaternion())).multiply(B.handR.q.clone().invert());
  return { G:H3.g.localToWorld(H3.g.worldToLocal(B.hand.getWorldPosition(new T.Vector3())).add(g.off.clone().applyQuaternion(Rh))), d:g.kax.clone().applyQuaternion(Rh).applyQuaternion(gq).normalize() };
}
// 喘氣、坐下的手（主控 2026-12-26，照歡呼的做法：手和杖的方向各一條照時間走的五次曲線，同時起訖）：moves3d 給 R.hands（說明在 js/moves3d.js 的 SELF）
// 杖尖從站姿的地方抬起來、往前點到新的地方，之後釘住不動；杖的方向從站姿轉到要的斜度；握把＝杖尖沿杖的方向往回一根杖長。手的朝向跟著杖轉（握法不變），兩節手臂反算到握把。回傳杖尖（世界座標）
// 兩隻手照同一份就給一個；左右不一樣（例：只有右手放開杖去拿水）就給 [左, 右]
const handOf = (R, i) => Array.isArray(R.hands) ? R.hands[i] : R.hands;
function selfArm(RG, i, R, S){
  const h0 = handOf(R, i), LK = R.drink && i ? S.K.lean : null, wL = !LK ? h0.a : R.drink.free && !R.drink.cut ? 1 : R.drink.c, h = LK ? Object.assign({}, h0, { a:wL * LK.a }) : h0, B = RG[i], g = H3.g, gq = g.getWorldQuaternion(new T.Quaternion()), sx = i ? 1 : -1, D = Math.PI / 180, sc = g.scale.y, V3 = (x, y, z) => new T.Vector3(x, y, z).applyQuaternion(gq);
  const wq = b => b.getWorldQuaternion(new T.Quaternion()), wp = b => b.getWorldPosition(new T.Vector3()), set = (b, q) => { b.quaternion.copy(wq(b.parent).invert().multiply(q)); b.updateMatrixWorld(true); }, turn = (u, v) => new T.Quaternion().setFromUnitVectors(u.clone().normalize(), v.clone().normalize());
  const p = sm5(clamp((h.a - 0.12) / 0.76, 0, 1)), N = B.nt, gh = v => { const q = g.worldToLocal(v.clone()); q.y = N.ground(-q.z); return g.localToWorld(q).y; }, L9 = S.K.land || (S.K.land = []);
  const t1 = R.drink ? S.tip.clone() : L9[i] || g.localToWorld(new T.Vector3(N.x + sx * h.tip[0], 0, -N.u - h.tip[1])); if (!R.drink && !L9[i]) { t1.y = gh(t1); if (p >= 1) L9[i] = t1.clone(); } const tp = S.tip.clone().lerp(t1, p);   /* 喝水：杖尖照 tipPath 插著不動（heroAct 等它插好才開始），只把杖靠到身側； t1：杖尖要點的地方＝站好時杖該插的地方再往前；落地那一刻記住，之後不動 */   /* p：抬起來才往前、到了才往下，杖尖不在地上拖 */
  tp.y = Math.max(tp.y, gh(tp)) + h.lift * sc * 4 * h.a * (1 - h.a);
  const c = h.c || 0, h2 = h.stow, dirOf = q => V3(sx * Math.sin(q.ox * D), -Math.cos(q.ox * D) * Math.cos(q.th * D), -Math.cos(q.ox * D) * Math.sin(q.th * D)).normalize(), G = S.G.clone().lerp(LK ? LK.G : t1.clone().addScaledVector(dirOf(h), -S.L), wL);   // wL：杖靠過去幾成。LK：喝水時手一放開，杖就留在那個地方（遊戲裡腳還在收、身體還在移，不能跟著動），回來握的也是同一個地方
  if (c > 0) { const t2 = g.localToWorld(new T.Vector3(N.x + sx * h2.tip[0], 0, -N.u - h2.tip[1])); t2.y = gh(t2); tp.lerp(t2, sm5(clamp((c - 0.12) / 0.76, 0, 1))); tp.y += h.lift * sc * 4 * c * (1 - c); G.lerp(t2.addScaledVector(dirOf(h2), -S.L), c); }   // 坐穩後把杖收回來
  const hz = Math.min(S.L * 0.99, Math.hypot(G.x - tp.x, G.z - tp.z)); G.y = tp.y + Math.sqrt(S.L * S.L - hz * hz); const d = tp.clone().sub(G).normalize(); if (R.drink && i && !LK && R.drink.free) S.K.lean = { G:G.clone(), a:h.a };   // 握把水平直直移過去，高度照杖長算
  const A = wp(B.arm.b), E = wp(B.fore.b), W0 = wp(B.hand), L1 = A.distanceTo(E), L2 = E.distanceTo(W0), pe0 = E.clone().sub(A);
  set(B.hand, S.q); const dm = S.d0.clone().lerp(gripW(B).d, h.a); set(B.hand, new T.Quaternion().setFromAxisAngle(d, sx * (h.roll + (c > 0 ? (h2.roll - h.roll) * c : 0)) * D).multiply(turn(dm, d)).multiply(S.q));   // dm：站著時杖在虎口裡本來就斜著（最多 30 度），照動作做幾成慢慢轉正，收回時轉回去
  const q1 = wq(B.hand), W = G.clone().addScaledVector(d, (B.sl || 0) * sc * (1 - h.a) + (c > 0 ? h2.slide * sc * sm5(clamp((c - 0.25) / 0.75, 0, 1)) : 0)).sub(gripW(B).G).add(wp(B.hand));   // 手腕：握把減掉手腕到握把；走路時手在握把上往下滑了 sl，慢慢滑回握把中間
  const x = W.clone().sub(A), n = Math.min(x.length(), (L1 + L2) * 0.999); x.normalize(); const a = (L1 * L1 - L2 * L2 + n * n) / (2 * n), ht = Math.sqrt(Math.max(0, L1 * L1 - a * a));
  const flat = v => v.addScaledVector(x, -v.dot(x)).normalize(), pe = flat(pe0).lerp(flat(V3(sx * h.el[0], h.el[1], h.el[2])), h.a); flat(pe); if (c > 0) flat(pe.lerp(flat(V3(sx * h2.el[0], h2.el[1], h2.el[2])), c));   // 手肘往哪邊：站姿 → el
  set(B.arm.b, turn(E.clone().sub(A), x.clone().multiplyScalar(a).addScaledVector(pe, ht)).multiply(wq(B.arm.b))); set(B.fore.b, turn(wp(B.hand).sub(wp(B.fore.b)), A.clone().addScaledVector(x, n).sub(wp(B.fore.b))).multiply(wq(B.fore.b))); set(B.hand, q1);
  return tp;
}
// 手放開杖、放到大腿上（主控 2026-12-26：坐著時杖要收好）：杖已經擺好了，這裡只動手。手指先張開，手往外往後繞開杖，再往下放到腿上；rel＝0 完全不動
function selfRest(RG, i, R){
  const h = handOf(R, i), B = RG[i], gp = B.grip, r = h.rel || 0; B.free = r > 0; if (!gp || !B.handR) return; if (!(r > 0)) { if (B.opened) { handCurl(RG, i, 1, 0); B.opened = false; } return; }
  const T0 = h.rest, g = H3.g, gq = g.getWorldQuaternion(new T.Quaternion()), sx = i ? 1 : -1, D = Math.PI / 180, sc = g.scale.y, V3 = (x, y, z) => new T.Vector3(x, y, z).applyQuaternion(gq);
  const wq = b => b.getWorldQuaternion(new T.Quaternion()), wp = b => b.getWorldPosition(new T.Vector3()), set = (b, q) => { b.quaternion.copy(wq(b.parent).invert().multiply(q)); b.updateMatrixWorld(true); }, turn = (u, v) => new T.Quaternion().setFromUnitVectors(u.clone().normalize(), v.clone().normalize());
  const F = [0, 1].map(k => wp(RG[k].foot.b)), O = F[0].add(F[1]).multiplyScalar(0.5); O.y = g.getWorldPosition(new T.Vector3()).y;   // 兩腳中間的地面
  const n = new T.Vector3(-sx, 0, 0), ax = new T.Vector3().crossVectors(gp.fd, n).normalize(), pm = new T.Vector3().crossVectors(ax, gp.fd).normalize(), M = (f, p) => new T.Matrix4().makeBasis(f, p, new T.Vector3().crossVectors(f, p));   // 站好時手指朝哪、手心朝哪
  const cp = Math.cos(T0.pitch * D), f1 = new T.Vector3(-sx * Math.sin(T0.yaw * D) * cp, -Math.sin(T0.pitch * D), -Math.cos(T0.yaw * D) * cp), p1 = new T.Vector3(0, -1, 0); p1.addScaledVector(f1, -p1.dot(f1)).normalize(); p1.applyAxisAngle(f1, sx * T0.tilt * D);   // 放在腿上：指尖往前、手心朝下
  const Rh = new T.Quaternion().setFromRotationMatrix(M(f1, p1).multiply(M(gp.fd.clone().normalize(), pm).transpose())), q0 = wq(B.hand), q1 = q0.clone().slerp(gq.clone().multiply(Rh).multiply(B.handR.q), r);
  const A = wp(B.arm.b), E = wp(B.fore.b), W0 = wp(B.hand), L1 = A.distanceTo(E), L2 = E.distanceTo(W0), pe0 = E.clone().sub(A), bp = 4 * r * (1 - r), W = W0.clone().lerp(O.add(V3(sx * T0.at[0] * sc, T0.at[1] * sc, T0.at[2] * sc)), r).add(V3(sx * T0.bump[0] * bp * sc, T0.bump[1] * bp * sc, T0.bump[2] * bp * sc));
  const x = W.sub(A), m = Math.min(x.length(), (L1 + L2) * 0.999); x.normalize(); const a = (L1 * L1 - L2 * L2 + m * m) / (2 * m), ht = Math.sqrt(Math.max(0, L1 * L1 - a * a)), flat = v => v.addScaledVector(x, -v.dot(x)).normalize();
  const pe = flat(flat(pe0).lerp(flat(V3(sx * T0.el[0], T0.el[1], T0.el[2])), r));
  set(B.arm.b, turn(E.clone().sub(A), x.clone().multiplyScalar(a).addScaledVector(pe, ht)).multiply(wq(B.arm.b))); set(B.fore.b, turn(wp(B.hand).sub(wp(B.fore.b)), A.clone().addScaledVector(x, m).sub(wp(B.fore.b))).multiply(wq(B.fore.b))); set(B.hand, q1);
  handCurl(RG, i, 1 - (1 - T0.open) * sm5(clamp(r / 0.45, 0, 1)), 0); B.opened = true;
}
// 喝水（主控 2026-12-26）：左手和左杖不動；右手把杖靠到身側、放開，往後從背包側袋抽出水壺、喝、放回去、再握回杖。全部照時間算（moves3d 的 SIP），不用動作檔
// 手的朝向用「瓶蓋朝哪、手腕到拳頭往哪」兩個方向定；水壺在側袋時在拳頭裡斜著，抽出來以後慢慢轉正。關節都在人的範圍裡（側袋在肩膀正後方，握直的瓶子搆不到）
// 手肘順著肘窩彎：肘軸從現在握著杖的樣子量（走路、握杖時手肘是順的），回傳一個函式，擺好姿勢後叫一次——上臂繞自己轉，讓肘軸垂直於「上臂、前臂」的平面；前臂跟著上臂，再往手那邊擰 roll 成。手肘、手的位置和手掌朝向不變；還握著杖時什麼都不改
function elbowFix(B, lp, lq, set, roll, bias = 0){   // bias：手肘彎的方向再往回轉幾弧度（起點那格已經有點側折時補回來）
  const J = [B.arm.b, B.fore.b, B.hand], dir = (a, b) => lp(b).sub(lp(a)).normalize(), Ax = (a, x) => new T.Quaternion().setFromAxisAngle(a, x), a0 = dir(J[0], J[1]), w0 = dir(J[1], J[2]), n0 = new T.Vector3().crossVectors(a0, w0); if (n0.length() < 0.05) return () => {};
  const h = n0.normalize().applyQuaternion(lq(J[0]).invert()), wl = w0.clone().applyQuaternion(lq(J[1]).invert()), fl = J[1].quaternion.clone(), tw = w => { const q = lq(J[2]).multiply(B.handR.q.clone().invert()).multiply(lq(J[1]).multiply(B.fore.q.clone().invert()).invert()); return 2 * Math.atan2(q.x * w.x + q.y * w.y + q.z * w.z, q.w); }, t0 = tw(w0);
  return () => { const a = dir(J[0], J[1]), w = dir(J[1], J[2]), n = new T.Vector3().crossVectors(a, w), qh = lq(J[2]), c = h.clone().applyQuaternion(lq(J[0])); c.addScaledVector(a, -c.dot(a)); if (n.length() < 0.05 || c.length() < 0.05) return;
    set(J[0], Ax(a, Math.atan2(new T.Vector3().crossVectors(c, n).dot(a), c.dot(n)) + bias).multiply(lq(J[0]))); J[1].quaternion.copy(fl); J[1].updateMatrixWorld(true); set(J[1], new T.Quaternion().setFromUnitVectors(wl.clone().applyQuaternion(lq(J[1])).normalize(), w).multiply(lq(J[1]))); set(J[2], qh);
    const x = tw(w) - t0; set(J[1], Ax(w, Math.atan2(Math.sin(x), Math.cos(x)) * roll).multiply(lq(J[1]))); set(J[2], qh); };
}
function selfWave(RG, R){
  const C = R.drink, V = C.wave, i = 1, B = RG[i], gp = B.grip; if (!gp || !B.handR) return; B.free = V.a > 0 || C.f > 0 || C.th > 0; if (!B.free) { if (B.opened) { handCurl(RG, i, 1, 0); B.opened = false; } return; }
  const g = H3.g, gi = g.getWorldQuaternion(new T.Quaternion()).invert(), sc = RG.k || 1, D = Math.PI / 180, sx = Math.sign(B.handR.p.x) || 1, V3 = p => new T.Vector3(sx * p[0], p[1], -p[2]).normalize(), lp = o => g.worldToLocal(o.getWorldPosition(new T.Vector3())), lq = o => gi.clone().multiply(o.getWorldQuaternion(new T.Quaternion()));
  const set = (o, q) => { o.quaternion.copy(lq(o.parent).invert().multiply(q)); o.updateMatrixWorld(true); }, turn = (u, v) => new T.Quaternion().setFromUnitVectors(u.clone().normalize(), v.clone().normalize()), J = [B.arm.b, B.fore.b, B.hand], save = () => J.map(o => o.quaternion.clone()), load = k => J.forEach((o, n) => { o.quaternion.copy(k[n]); o.updateMatrixWorld(true); });
  const K0 = save(), fix = elbowFix(B, lp, lq, set, V.roll), A = lp(B.arm.b), n0 = new T.Vector3(-sx, 0, 0), ax = new T.Vector3().crossVectors(gp.fd, n0).normalize(), M = (f, p) => new T.Matrix4().makeBasis(f, p, new T.Vector3().crossVectors(f, p)), Mi = M(gp.fd.clone().normalize(), new T.Vector3().crossVectors(ax, gp.fd).normalize()).transpose();   // 站好時手指朝哪、手心朝哪
  const pose = (u, w, f, p) => { load(K0); set(J[0], turn(lp(J[1]).sub(A), u).multiply(lq(J[0]))); set(J[1], turn(lp(J[2]).sub(lp(J[1])), w).multiply(lq(J[1]))); p = p.clone().addScaledVector(f, -p.dot(f)).normalize();
    const Q = new T.Quaternion().setFromRotationMatrix(M(f, p).multiply(Mi)), dq = Q.clone().multiply(lq(J[1]).multiply(B.fore.q.clone().invert()).invert()), tw = 2 * Math.atan2(dq.x * w.x + dq.y * w.y + dq.z * w.z, dq.w); set(J[1], new T.Quaternion().setFromAxisAngle(w, Math.atan2(Math.sin(tw), Math.cos(tw)) * V.roll).multiply(lq(J[1]))); set(J[2], Q.multiply(B.handR.q)); return save(); };   // 上臂、前臂、手指、手心各朝哪
  const leave = () => { const E0 = lp(J[1]), W0 = lp(J[2]), q = lq(J[2]), L1 = A.distanceTo(E0), L2 = E0.distanceTo(W0), x = W0.clone().add(new T.Vector3(C.leave[0], C.leave[1], C.leave[2]).multiplyScalar(sc)).sub(A), n = Math.min(x.length(), (L1 + L2) * 0.999); x.normalize(); const al = (L1 * L1 - L2 * L2 + n * n) / (2 * n), pe = E0.clone().sub(A); pe.addScaledVector(x, -pe.dot(x)).normalize();
    set(J[0], turn(E0.clone().sub(A), x.clone().multiplyScalar(al).addScaledVector(pe, Math.sqrt(Math.max(0, L1 * L1 - al * al)))).multiply(lq(J[0]))); set(J[1], turn(lp(J[2]).sub(lp(J[1])), A.clone().addScaledVector(x, n).sub(lp(J[1]))).multiply(lq(J[1]))); set(J[2], q); return save(); };   // 剛放開：手先往外讓，不擦到杖
  const e = V.arm[0] * D, h = Math.sqrt(1 - V.arm[1] * V.arm[1]), ut = V3([Math.sin(e) * h, -Math.cos(e), Math.sin(e) * V.arm[1]]), ft = V3([V.fore[0] + V.fore[1] * V.s, 1, V.fore[2]]), slerpK = (a, b, f) => a.map((q, n) => q.clone().slerp(b[n], f));
  let L = [K0, leave(), pose(...V.via.map(V3)), pose(ut, ft, ft, V3([Math.sin(V.palm * D), 0, Math.cos(V.palm * D)]))]; while (L.length > 1) L = L.slice(1).map((k, j) => slerpK(L[j], k, V.a)); load(L[0]); fix();   // 照關節一路轉過去
  handCurl(RG, i, 1 - C.f, 0); B.opened = true;
  if (C.th > 0) { const tb = B.hand.children.find(o => o.isBone && /Digit(10|29)$/.test(o.name)), v = new T.Vector3(C.thumb[0], C.thumb[1], C.thumb[2]), n = v.length(); if (tb) { tb.quaternion.premultiply(new T.Quaternion().setFromAxisAngle(v.multiplyScalar(1 / n), n * C.th * D)); tb.updateMatrixWorld(true); } }
}
function selfDrink(RG, R, S, pl, put){
  if (R.drink.wave) return selfWave(RG, R); const C = R.drink, i = 1, B = RG[i], gp = B.grip, bt = H3.gear && H3.gear.pack && H3.gear.pack.bottle, a = C.a, b = C.b; B.free = a > 0 || C.f > 0 || C.th > 0; if (!gp || !B.handR) return; if (!B.free || !bt || !bt.bone) { if (B.opened) { handCurl(RG, i, 1, 0); B.opened = false; } return; }
  const g = H3.g, gq = g.getWorldQuaternion(new T.Quaternion()), gi = gq.clone().invert(), sc = RG.k || 1, V3 = p => new T.Vector3(p[0], p[1], p[2]), lp = o => g.worldToLocal(o.getWorldPosition(new T.Vector3())), lq = o => gi.clone().multiply(o.getWorldQuaternion(new T.Quaternion())), tab = (L, x) => { const n = L.length - 1, y = clamp(x, 0, 1) * n, k = Math.min(n - 1, Math.floor(y)); return lerp(L[k], L[k + 1], y - k); }, PU = C.pull, au = tab(C.even.a, a), bu = tab(C.even.b, b), br = clamp((bu - PU.at) / (1 - PU.at), 0, 1), bp = br * br * (2 - br);   // even：照路線長短攤平，每格轉的度數才會差不多；b 前段直直抽出側袋，bp：拿到嘴邊那段走到哪
  const perp = (u, n) => u.clone().addScaledVector(n, -u.dot(n)).normalize(), off = gp.off.clone().addScaledVector(new T.Vector3(-Math.sign(B.handR.p.x), 0, 0), C.out * sc), kd = perp(new T.Vector3(-Math.sign(B.handR.p.x), 0, 0), gp.kax.clone().normalize()), offM = gp.off.clone().addScaledVector(kd, C.seat.out * sc).addScaledVector(new T.Vector3().crossVectors(gp.kax, kd).normalize(), C.seat.fw * sc), su = clamp((bu - PU.to) / (PU.grip - PU.to), 0, 1), turned = sm5(clamp(su / PU.turn, 0, 1)), seat = sm5(clamp((su - PU.sit) / (1 - PU.sit), 0, 1)), M = (k, o) => { const e = perp(o, k); return new T.Matrix4().makeBasis(k, e, new T.Vector3().crossVectors(k, e)); };
  const rotOf = (cap, o) => new T.Quaternion().setFromRotationMatrix(M(cap.clone().negate(), o).multiply(M(gp.kax.clone().normalize(), off).transpose()));   // 手對站好時轉了多少（登山客座標）
  // 水壺在側袋的位置（跟著背包）
  const bb = bt.bone; bb.position.set(0, 0, 0); bb.quaternion.identity(); bb.scale.set(1, 1, 1); bb.updateMatrixWorld(true); const mesh = bt.mesh; mesh.updateWorldMatrix(true, false); bt.bag.updateWorldMatrix(true, false);
  const Z = new T.Matrix4().multiplyMatrices(mesh.matrixWorld, mesh.bindMatrixInverse).multiply(bt.bag.matrixWorld), pw = new T.Vector3(), qw = new T.Quaternion(), sw = new T.Vector3(); Z.clone().multiply(bt.Cb).decompose(pw, qw, sw); const bc = g.worldToLocal(pw.clone()), bq = gi.clone().multiply(qw), ax = new T.Vector3(0, 1, 0).applyQuaternion(bq);
  // 三個手的位置：握杖（現在）、側袋、嘴邊（tl：喝的時候繞著嘴把瓶底抬高；rim：抬高時瓶口往外讓多少，瓶口的邊才不會壓進嘴唇）
  const W0 = lp(B.hand), Q0 = lq(B.hand).multiply(B.handR.q.clone().invert()), G0 = W0.clone().add(off.clone().applyQuaternion(Q0)), capP = V3(C.pocket.cap).normalize();
  const Qp = rotOf(capP, V3(C.pocket.o)), Gp = bc.clone().addScaledVector(ax, -C.g[0] * sc).add(V3(C.side).multiplyScalar(sc));
  const hd = RG.headR.b, hq = lq(hd).multiply(RG.headR.q.clone().invert()), mo = lp(hd).add(new T.Vector3(0, -C.lip[0], -C.lip[1]).multiplyScalar(sc).applyQuaternion(hq)), tl = new T.Quaternion().setFromAxisAngle(perp(new T.Vector3(1, 0, 0), V3(C.mouth.cap).normalize()), C.tilt * C.sipK * Math.PI / 180), capM = V3(C.mouth.cap).normalize().applyQuaternion(tl), Qm = rotOf(capM, V3(C.mouth.o).applyQuaternion(tl)), Gm = mo.clone().addScaledVector(capM, -((C.g[1] + C.rim * C.sipK) * sc + bt.topB * sw.x / g.scale.y));
  // 每個位置先算出兩節手臂和手的轉角，再照關節一路轉過去（不走直線，才不會穿過身體）
  const set = (o, q) => { o.quaternion.copy(lq(o.parent).invert().multiply(q)); o.updateMatrixWorld(true); }, turn = (u, v) => new T.Quaternion().setFromUnitVectors(u.clone().normalize(), v.clone().normalize());
  const A = lp(B.arm.b), E0 = lp(B.fore.b), L1 = A.distanceTo(E0), L2 = E0.distanceTo(W0), save = () => [B.arm.b.quaternion.clone(), B.fore.b.quaternion.clone(), B.hand.quaternion.clone()], load = k => { [B.arm.b, B.fore.b, B.hand].forEach((o, n) => { o.quaternion.copy(k[n]); o.updateMatrixWorld(true); }); };
  const K0 = save(), fix = elbowFix(B, lp, lq, set, C.roll, C.unfold * sm(a)), key = (G, Q, el, of = off) => { load(K0); const W = G.clone().sub(of.clone().applyQuaternion(Q)), x = W.sub(A), n = Math.min(x.length(), (L1 + L2) * 0.999); x.normalize(); const al = (L1 * L1 - L2 * L2 + n * n) / (2 * n), ht = Math.sqrt(Math.max(0, L1 * L1 - al * al)), E = A.clone().addScaledVector(x, al).addScaledVector(perp(V3(el), x), ht), Wt = A.clone().addScaledVector(x, n);
    set(B.arm.b, turn(E0.clone().sub(A), E.clone().sub(A)).multiply(lq(B.arm.b))); set(B.fore.b, turn(lp(B.hand).sub(lp(B.fore.b)), Wt.clone().sub(lp(B.fore.b))).multiply(lq(B.fore.b)));
    const u = Wt.clone().sub(lp(B.fore.b)).normalize(), dq = Q.clone().multiply(lq(B.fore.b).multiply(B.fore.q.clone().invert()).invert()), tw = 2 * Math.atan2(dq.x * u.x + dq.y * u.y + dq.z * u.z, dq.w); set(B.fore.b, new T.Quaternion().setFromAxisAngle(u, Math.atan2(Math.sin(tw), Math.cos(tw)) * C.roll).multiply(lq(B.fore.b))); set(B.hand, Q.clone().multiply(B.handR.q)); return save(); };
  const mid = (G, P, Q, v, of) => key(G.clone().add(V3(v.d).multiplyScalar(sc)), P.clone().slerp(Q, v.r), v.el, of), bez = (K, f) => [0, 1, 2].map(n => { let L = K.map(k => k[n].clone()); while (L.length > 1) L = L.slice(1).map((q, j) => L[j].slerp(q, f)); return L[0]; });
  const hP = (PU.hs && PU.hs[H3.gear.pack.id]) || PU.h, pull = u => { const [x, z, rx, rz] = [0, 1, 2, 3].map(n => tab((PU.path[H3.gear.pack.id] || PU.path.pack_old)[n], u)), qt = new T.Quaternion().setFromEuler(new T.Euler(rx, 0, rz)); return [Gp.clone().addScaledVector(ax, (hP * u + C.g[0] - PU.piv) * sc).add(new T.Vector3(x, 0, z).multiplyScalar(sc)).addScaledVector(ax.clone().applyQuaternion(qt), (PU.piv - C.g[0]) * sc), qt.multiply(Qp)]; },
    pu = clamp(bu / PU.to, 0, 1), [Gu, Qu] = pull(pu), KP = key(Gu, Qu, C.pocket.el.map((x, n) => lerp(x, PU.el[n], pu))), VA = C.via[0], VB = C.via[1], KN = b > 0 ? bez([KP, mid(Gu, Qu, Qm, VB[0]), mid(Gm, Qu, Qm, VB[1], offM), key(Gm, Qm, C.mouth.el, offM)], bp) : a < 1 ? bez([K0, mid(G0, Q0, Qp, VA[0]), mid(Gp, Q0, Qp, VA[1]), KP], au) : KP; load(KN); fix();
  const Rh = lq(B.hand).multiply(B.handR.q.clone().invert()), G = lp(B.hand).add(off.clone().lerp(offM, seat).applyQuaternion(Rh));   // seat：抽出側袋後壺坐進手心幾成
  handCurl(RG, i, 1 - C.f, C.seat.curl.map(v => C.e * (1 - PU.loose * sm(clamp(su * 5, 0, 1)) * (1 - seat)) * lerp(C.close[0], v, seat))); B.opened = true;
  { const tb = B.hand.children.find(o => o.isBone && /Digit(10|29)$/.test(o.name)), v = V3(C.thumb).multiplyScalar(C.th).addScaledVector(V3(C.seat.thumb), C.e * seat), n = v.length(); if (tb && n > 0.01) { tb.quaternion.premultiply(new T.Quaternion().setFromAxisAngle(v.multiplyScalar(1 / n), n * Math.PI / 180)); tb.updateMatrixWorld(true); } }
  if (C.hang) { const G1 = lp(B.hand).add(new T.Vector3(0.02, -0.03, 0)), k = sm5(clamp(a / 0.4, 0, 1)), G2 = g.worldToLocal(pl.getWorldPosition(new T.Vector3())).lerp(G1, k), t2 = g.worldToLocal(S.tip.clone()); t2.lerp(G2.clone().add(new T.Vector3(0, -S.L / g.scale.y, 0)), k); put(pl, g.localToWorld(G2.clone()), g.localToWorld(t2)); }
  if (!C.hold) return;
  // 水壺在手裡：側袋時的方向（在手裡斜著）→ 跟拳頭對正
  const f = turned, Qi = Qp.clone().invert(), d0 = ax.clone().applyQuaternion(Qi), qb = Rh.clone().multiply(new T.Quaternion().slerp(new T.Quaternion().setFromUnitVectors(d0, gp.kax.clone().normalize().negate()), f)).multiply(Qi).multiply(bq), axn = new T.Vector3(0, 1, 0).applyQuaternion(qb), cn = G.clone().addScaledVector(axn, lerp(C.g[0], C.g[1], f) * sc).add(V3(C.side).multiplyScalar(-sc * (1 - f)).applyQuaternion(Qi).applyQuaternion(Rh));
  if (bt.see) { bt.see.scale.setScalar(1e-4); bt.see.updateMatrixWorld(true); } if (bt.cap) { bt.cap.scale.setScalar(clamp(1 - (bp - 0.3) / 0.35, 1e-4, 1)); bt.cap.updateMatrixWorld(true); }
  new T.Matrix4().copy(Z).invert().multiply(new T.Matrix4().compose(g.localToWorld(cn), gq.clone().multiply(qb), sw)).multiply(bt.CbI).decompose(bb.position, bb.quaternion, bb.scale); bb.updateMatrixWorld(true);
}
// 杖跟著手自轉（主控 2026-12-26：手繞握把轉時杖一起轉，手和握把的相對關係跟走路握法一樣）：杖的朝向＝手現在的朝向 × 做帶子那一格手和杖的相對轉角（relQ），再補一點點讓杖軸對準現在放的方向（只改杖繞自己的軸轉多少，位置、方向不變）
function poleRoll(pl, B, i){
  const e = H3.gear && H3.gear.pole, rq = e && e.relQ && e.relQ[i]; if (!rq) return; const dn = new T.Vector3(0, -1, 0), Qw = B.hand.getWorldQuaternion(new T.Quaternion()).multiply(rq), pw = pl.parent.getWorldQuaternion(new T.Quaternion()), cur = dn.clone().applyQuaternion(pw.clone().multiply(pl.quaternion)), now = dn.clone().applyQuaternion(Qw);
  pl.quaternion.copy(pw.invert().multiply(new T.Quaternion().setFromUnitVectors(now, cur).multiply(Qw))); pl.updateMatrixWorld(true);
}
// 起點、終點記下來（建表之前做一次，登山客座標）：P0 站姿，終點照動作第 fr 格擺，杖方向照原本舉好時的方向
function raiseKey(RG, id, st, P0, raiseDir){
  if (!RAISE2.acts.includes(id) || !P0) return; const t1 = RAISE2.fr / TAB.fps, g = H3.g, gi = () => g.getWorldQuaternion(new T.Quaternion()).invert(), lp = b => g.worldToLocal(b.getWorldPosition(new T.Vector3())), lq = b => gi().multiply(b.getWorldQuaternion(new T.Quaternion())), H = [];
  const key = (i, d) => { const B = RG[i]; return { A:lp(B.arm.b), E:lp(B.fore.b), W:lp(B.hand), q:lq(B.hand), d:d.clone().applyQuaternion(gi()).normalize() }; };
  poseLoad(P0); RG.root.updateMatrixWorld(true); for (let i = 0; i < 2; i++) { const B = RG[i], S = st[i]; H[i] = B && B.arm && B.fore && B.hand && S ? { k0:key(i, S.tip.clone().sub(S.G)) } : null; }
  SX.moves3d.apply(RG, id, t1, { poles:st }); RG.root.updateMatrixWorld(true); for (let i = 0; i < 2; i++) if (H[i]) { const d = raiseDir(i, st[i]); gripAim(RG[i], d); H[i].k1 = key(i, d); }
  (RG.rk || (RG.rk = {}))[id] = { t1, H };
}
// 舉手途中（t < t1）：兩節手臂擺到曲線上、手的朝向照曲線轉；回傳這一格杖的方向（世界座標）。t1 以後回傳 null，照原本的做法
function raiseArms(RG, id, i, t){
  const K = RG.rk && RG.rk[id], h = K && K.H[i], B = RG[i]; if (!h || !(t < K.t1)) return null; const V = RAISE2, tu = t - V.lag[i], s = tu < V.up ? (1 + V.over) * sm5(clamp(tu / V.up, 0, 1)) : 1 + V.over * (1 - sm5(clamp((tu - V.up) / V.back, 0, 1))), g = H3.g, gq = g.getWorldQuaternion(new T.Quaternion()), a = h.k0, b = h.k1;
  const lp = o => g.worldToLocal(o.getWorldPosition(new T.Vector3())), toW = p => g.localToWorld(p.clone()), sl = (u, v) => u.clone().applyQuaternion(new T.Quaternion().slerp(new T.Quaternion().setFromUnitVectors(u, v), s));
  const A = lp(B.arm.b), u0 = a.W.clone().sub(a.A), u1 = b.W.clone().sub(b.A), n0 = u0.length(), n1 = u1.length(), du = sl(u0.normalize(), u1.normalize()).add(new T.Vector3(0, 0, -RAISE2.fwd * Math.sin(Math.PI * Math.min(1, s)))).normalize();
  const L1 = A.distanceTo(lp(B.fore.b)), L2 = lp(B.fore.b).distanceTo(lp(B.hand)), n = Math.min(n0 + (n1 - n0) * s, (L1 + L2) * 0.999), x = (L1 * L1 - L2 * L2 + n * n) / (2 * n), hh = Math.sqrt(Math.max(0, L1 * L1 - x * x));
  const pp = k => { const e = k.E.clone().sub(k.A), w = k.W.clone().sub(k.A).normalize(); return e.addScaledVector(w, -e.dot(w)).normalize(); }, pe = pp(a).lerp(pp(b), s); pe.addScaledVector(du, -pe.dot(du)); if (pe.lengthSq() > 1e-10) pe.normalize(); else pe.set(0, -1, 0);
  const E2 = A.clone().addScaledVector(du, x).addScaledVector(pe, hh), W2 = A.clone().addScaledVector(du, n);
  const aim = (bone, from, to) => { const p = bone.getWorldPosition(new T.Vector3()), R = new T.Quaternion().setFromUnitVectors(toW(from).sub(p).normalize(), toW(to).sub(p).normalize()); bone.quaternion.copy(bone.parent.getWorldQuaternion(new T.Quaternion()).invert().multiply(R.multiply(bone.getWorldQuaternion(new T.Quaternion())))); bone.updateMatrixWorld(true); };
  aim(B.arm.b, lp(B.fore.b), E2); aim(B.fore.b, lp(B.hand), W2); const qh = gq.clone().multiply(a.q.clone().slerp(b.q, s)); B.hand.quaternion.copy(B.hand.parent.getWorldQuaternion(new T.Quaternion()).invert().multiply(qh)); B.hand.updateMatrixWorld(true);
  return sl(a.d, b.d).applyQuaternion(gq).normalize();
}
// 手腕轉到握把對著 dT（世界座標，往杖尖），轉最少的角度
function gripAim(B, dT){
  const R = new T.Quaternion().setFromUnitVectors(gripW(B).d, dT); B.hand.quaternion.copy(B.hand.parent.getWorldQuaternion(new T.Quaternion()).invert().multiply(R.multiply(B.hand.getWorldQuaternion(new T.Quaternion())))); B.hand.updateMatrixWorld(true);
}
// ───────── 做動作時的手臂（主控 2026-12-26：共同規則 A 關節上限、B 手臂不進身體、鎖骨上限，放在同一張預先計算表，整段一起算再攤開）
// A：角度照人體檢查（量.js）同一套量法算：肩內外轉、前臂旋前旋後、手腕掌屈背伸、橈偏尺偏、兩方向合起來、手掌在手腕擰轉
// B：袖子外皮離軀幹外皮（衣服、皮膚、背包）最少 ACLR.gap。上臂、前臂、手各當一根有粗細的棍子，粗細照綁定姿勢的網格量（袖子、手的外皮離骨頭多遠）
// 鎖骨：轉超過 ACLR.clav[0] 度慢慢收、最多 clav[1] 度（標準 20），收了以後整隻手臂繞肩膀轉回去對著原本的手
// 四個可以改的：x[0] 手肘繞「肩膀→手腕」那條線轉、x[1] 手繞握把（空手：前臂）轉、x[2] 前臂自己轉、x[3] 整隻上臂繞「胸口往前」那條軸往外開（手的朝向不變，手跟著移）
// 四個在同一個分數裡一起找（三條規則同時成立，不是一條一條修完又被推回去）；手腕盡量不動（wr：手腕兩個方向每變 1 度算多少），手移超過 ACLR.hand[0] 公尺才開始算
// m：離上限留幾度；z：再往內幾度就開始慢慢改；reg：四個每轉 1 度算多少（手繞圓杖轉看不出來最便宜；前臂自己轉會讓手肘的皮變細，比較貴）
const ALIM = { sr:[-90, 90], pron:[-80, 80], wf:[-70, 80], wd:[-30, 20], we:1.1, tw:60, grip:{ wf:[-40, 15], wd:[-20, 10], pron:[-20, 60], z:4, k:1, acts:['cheer'] }, z:12, m:6, zE:0.15, reg:[0.1, 0.05, 0.1, 0.05], max:[80, 120, 60, 40], wr:0.03, hw:0, ab:{ idle:25 }, acts:['cheer', 'idle'] };
// ab：這個動作上臂往外開最多幾度（主控 2026-12-26：待機不超過 25 度，不夠 1 公分先移手、移杖，不准再抬手肘）
// gap：最少離幾公尺；soft：再多幾公尺就開始算；root：上臂靠肩膀那幾成本來就接在身體上，不量；bins：每段分幾節量粗細；nT、nP：軀幹、背包各取幾點；w：不夠 1 公釐算多少；hand：手可以移多少才開始算、每公釐算多少；hl：手的長度是手腕到中指根的幾倍
const ACLR = { gap:0.01, soft:0.004, root:0.3, bins:8, nT:3000, nP:600, w:10, hand:[0.015, 1], hl:2, clav:[11, 17] };
function armDig(B, i){ if (B.dig) return B.dig; const s = i ? 'Right' : 'Left', n = i ? [29, 32, 35, 38, 41] : [10, 13, 16, 19, 22]; return (B.dig = n.map(k => B.hand.getObjectByName(s + 'Digit' + k) || null)); }
function armAng(RG, i){
  const B = RG[i], sx = i ? 1 : -1, D2 = 180 / Math.PI, gi = H3.g.getWorldQuaternion(new T.Quaternion()).invert(), dg = armDig(B, i); if (!B.arm || !B.fore || !B.handR || !RG.chest || dg.some(d => !d)) return null;
  const P = b => b.getWorldPosition(new T.Vector3()).applyQuaternion(gi), R = r => gi.clone().multiply(r.b.getWorldQuaternion(new T.Quaternion())).multiply(r.q.clone().invert()), cl = x => Math.max(-1, Math.min(1, x));
  const pA = P(B.arm.b), pE = P(B.fore.b), pW = P(B.hand), a = pE.clone().sub(pA).normalize(), u = pW.clone().sub(pE).normalize(), Rc = R(RG.chest), Ri = Rc.clone().invert(), ac = a.clone().applyQuaternion(Ri), ad = -ac.y, o = {};
  const el = Math.acos(cl(a.dot(u))) * D2, uc = u.clone().applyQuaternion(Ri), e = uc.clone().addScaledVector(ac, -uc.dot(ac)); o.sr = NaN;
  if (e.length() > 0.26 && Math.acos(cl(ad)) < 2.0) { const n0 = new T.Vector3(0, 0, -1).applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, -1, 0), ac)); o.sr = Math.atan2(new T.Vector3().crossVectors(n0, e).dot(ac), n0.dot(e)) * D2 * sx; }
  o.el = Math.abs(o.sr) > 135 ? -el : el;
  const K = dg.map(P), F = K[2].clone().sub(pW).normalize(), r = K[1].clone().sub(K[4]); r.addScaledVector(F, -r.dot(F)).normalize(); const pl = i ? new T.Vector3().crossVectors(r, F) : new T.Vector3().crossVectors(F, r);
  o.wf = Math.atan2(-u.dot(pl), u.dot(F)) * D2; o.wd = Math.asin(cl(-u.dot(r))) * D2; o.we = Math.hypot(o.wf / (o.wf > 0 ? 80 : 70), o.wd / (o.wd > 0 ? 20 : 30));
  const eb = a.clone().negate(); eb.addScaledVector(u, -eb.dot(u)); o.pron = NaN; if (eb.length() > 0.26) { eb.normalize(); const med = new T.Vector3().crossVectors(u, eb).multiplyScalar(-sx), rr = r.clone().addScaledVector(u, -r.dot(u)).normalize(); o.pron = Math.atan2(rr.dot(med), rr.dot(eb)) * D2; }
  const q = R(B.fore).invert().multiply(R(B.handR)), ax = B.handR.p.clone().sub(B.fore.p).normalize(), t = 2 * Math.atan2(q.x * ax.x + q.y * ax.y + q.z * ax.z, q.w); o.tw = Math.abs((t > Math.PI ? t - 2 * Math.PI : t < -Math.PI ? t + 2 * Math.PI : t) * D2);
  return o;
}
function armCost(o, pole, act){
  if (!o) return 0; const L = ALIM, G = L.grip, ex = (v, r, z) => v !== v ? 0 : Math.max(0, v - (r[1] - L.m - z)) ** 2 + Math.max(0, r[0] + L.m + z - v) ** 2;   // m：界線往內收幾度（主控 2026-12-26：攤開後頂點會被拉低，收 6 度才補得足）
  let c = ex(o.sr, L.sr, L.z) + ex(o.pron, L.pron, L.z) + ex(o.wf, L.wf, L.z) + ex(o.wd, L.wd, L.z) + (Math.max(0, o.we - (L.we - L.zE)) * 60) ** 2 + Math.max(0, o.tw - (L.tw - L.m - L.z)) ** 2;
  c += L.hw * (ex(o.sr, L.sr, 0) + ex(o.pron, L.pron, 0) + ex(o.wf, L.wf, 0) + ex(o.wd, L.wd, 0) + Math.max(0, o.tw - (L.tw - L.m)) ** 2);   // hw：超過「標準往內收 m 度」那條線（例：手腕橈偏尺偏 -24）算很重，整段每格都要守（主控 2026-12-26）
  if (pole && G.k && G.acts.includes(act)) c += G.k * (ex(o.pron, G.pron, G.z) + ex(o.wf, G.wf, G.z) + ex(o.wd, G.wd, G.z)); return c;
}
// pole：'grip' 杖尖釘著（手只繞握把方向轉，圓杖看不出來）、'fore' 杖跟著手（舉起來，手繞前臂轉，杖跟著轉）、空的＝沒握杖（繞前臂轉）。三個可以改的：x[0] 手肘繞肩膀→手腕那條線轉、x[1] 手繞杖（前臂）轉、x[2] 前臂自己轉（只改手腕擰轉）；手腕位置不動。回傳改了幾度
// 量粗細、挑軀幹的點（第一次用時做一次）
function clrSetup(RG){
  if (RG.clr !== undefined) return RG.clr; const m = RG.skin, g = m && m.geometry; if (!g || !g.attributes.skinIndex || !RG.chest) return (RG.clr = null);
  const bs = m.skeleton.bones, ix = b => b ? bs.indexOf(b) : -1, P = g.attributes.position, Si = g.attributes.skinIndex, Sw = g.attributes.skinWeight, n = P.count;
  const sub = b => { const o = new Set(); if (b) b.traverse(c => { const k = ix(c); if (k >= 0) o.add(k); }); return o; }, hands = [0, 1].map(i => sub(RG[i] && RG[i].hand)), arms = [0, 1].map(i => sub(RG[i] && RG[i].arm && RG[i].arm.b));
  const torso = new Set([RG.hips, RG.spine, RG.spine1, RG.chest, RG.neck].filter(Boolean).map(r => ix(r.b)).filter(k => k >= 0)); for (let i = 0; i < 2; i++) { const c = RG[i] && RG[i].arm && RG[i].arm.b.parent; if (c && c.isBone) torso.add(ix(c)); if (RG[i] && RG[i].thigh) torso.add(ix(RG[i].thigh.b)); }   // 大腿也算（衣服下襬、褲子跟大腿走，手不能插進去）
  const seg = [0, 1].map(i => RG[i] && RG[i].arm && RG[i].fore && RG[i].hand && armDig(RG[i], i)[2] ? [ix(RG[i].arm.b), ix(RG[i].fore.b), ix(RG[i].hand), ix(armDig(RG[i], i)[2])] : null), T0 = [], side = [[[], []], [[], []]];
  for (let v = 0; v < n; v++) { const w = [Sw.getX(v), Sw.getY(v), Sw.getZ(v), Sw.getW(v)], b = [Si.getX(v), Si.getY(v), Si.getZ(v), Si.getW(v)]; let wt = 0, wa = 0;
    for (let q = 0; q < 4; q++) { if (torso.has(b[q])) wt += w[q]; if (arms[0].has(b[q]) || arms[1].has(b[q])) wa += w[q]; } if (wt > 0.6 && wa < 0.03) T0.push(v);   // 軀幹外皮：主要跟軀幹（含鎖骨）走、幾乎不跟手臂走的點
    for (let i = 0; i < 2; i++) { const S = seg[i]; if (!S) continue; let w0 = 0, w2 = 0; for (let q = 0; q < 4; q++) { if (b[q] === S[0] || b[q] === S[1]) w0 += w[q]; else if (hands[i].has(b[q])) w2 += w[q]; } if (w0 > 0.5) side[i][0].push(v); if (w2 > 0.5) side[i][1].push(v); } }
  const pick = (L, k) => { const o = [], st = Math.max(1, L.length / k); for (let x = 0; x < L.length; x += st) o.push(L[Math.floor(x)]); return o; };
  const bind = k => new T.Vector3().setFromMatrixPosition(new T.Matrix4().copy(m.skeleton.boneInverses[k]).invert()), v3 = new T.Vector3();
  const prof = seg.map((S, i) => { if (!S) return null; const A = bind(S[0]), E = bind(S[1]), W = bind(S[2]), H = W.clone().lerp(bind(S[3]), ACLR.hl), pt = [[A, E], [E, W], [W, H]], R = pt.map(() => new Array(ACLR.bins).fill(0));   // 綁定姿勢時袖子、手的外皮離骨頭最遠多少
    for (let q = 0; q < 3; q++) for (const v of side[i][q === 2 ? 1 : 0]) { v3.fromBufferAttribute(P, v).applyMatrix4(m.bindMatrix); const a = pt[q][0], d = pt[q][1].clone().sub(a), L = d.length(), t = v3.clone().sub(a).dot(d) / (L * L); if (t < -0.05 || t > 1.05) continue;
      const r = v3.clone().sub(a.clone().addScaledVector(d, Math.min(1, Math.max(0, t)))).length(), k = Math.min(ACLR.bins - 1, Math.max(0, Math.floor(t * ACLR.bins))); if (r < 0.12) R[q][k] = Math.max(R[q][k], r); }
    return { R, L:pt.map(p => p[0].distanceTo(p[1])) }; });
  const pk = H3.gear && H3.gear.pack && H3.gear.pack.objs ? H3.gear.pack.objs.filter(o => o.isSkinnedMesh) : [];
  return (RG.clr = { T:pick(T0, ACLR.nT), prof, pk:pk.map(o => ({ m:o, v:pick([...Array(o.geometry.attributes.position.count).keys()], ACLR.nP / Math.max(1, pk.length)) })), X:null, N:[] });
}
// 這一格軀幹外皮的點（世界座標）：擺好身體、收好鎖骨之後算一次；再挑出手臂碰得到的
function clrPrep(RG){
  const C = clrSetup(RG); if (!C) return null; const m = RG.skin, v = new T.Vector3(), bt = (o, k, out) => (o.applyBoneTransform || o.boneTransform).call(o, k, out), L = []; m.updateMatrixWorld(true);
  for (const k of C.T) { bt(m, k, v.fromBufferAttribute(m.geometry.attributes.position, k)); v.applyMatrix4(m.matrixWorld); L.push(v.x, v.y, v.z); }
  for (const p of C.pk) { if (!p.m.parent) continue; p.m.updateMatrixWorld(true); for (const k of p.v) { bt(p.m, k, v.fromBufferAttribute(p.m.geometry.attributes.position, k)); v.applyMatrix4(p.m.matrixWorld); L.push(v.x, v.y, v.z); } }
  C.X = L; for (let i = 0; i < 2; i++) { C.N[i] = null; const B = RG[i]; if (!C.prof[i] || !B) continue; const J = armJ(B, i), rr = J[0].distanceTo(J[1]) + J[1].distanceTo(J[2]) + J[2].distanceTo(J[3]) + 0.1, o = [];
    for (let k = 0; k < L.length; k += 3) { const dx = L[k] - J[0].x, dy = L[k + 1] - J[0].y, dz = L[k + 2] - J[0].z; if (dx * dx + dy * dy + dz * dz < rr * rr) o.push(L[k], L[k + 1], L[k + 2]); } C.N[i] = o; const hf = []; for (let k = 0; k < o.length; k += 6) hf.push(o[k], o[k + 1], o[k + 2]); (C.H || (C.H = []))[i] = hf; }   // H：找姿勢時用一半的點（快），最後驗證用全部（N）
  return C;
}
// 手臂四個點（世界座標）：肩、肘、腕、手尖
function armJ(B, i){ const wp = b => b.getWorldPosition(new T.Vector3()), W = wp(B.hand); return [wp(B.arm.b), wp(B.fore.b), W, W.clone().lerp(wp(armDig(B, i)[2]), ACLR.hl)]; }
// 袖子、手的外皮離軀幹外皮最近多遠（公尺，負的＝插進去）
function clrMin(RG, i, J, half){
  const C = RG.clr, P = C && C.prof[i], X = C && (half && C.H ? C.H[i] : C.N[i]); if (!P || !X || !X.length) return 1; let mn = 1;
  for (let q = 0; q < 3; q++) { const a = J[q], b = J[q + 1], dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, L2 = dx * dx + dy * dy + dz * dz; if (L2 < 1e-12) continue; const k = Math.sqrt(L2) / P.L[q], t0 = q ? 0 : ACLR.root, R = P.R[q];
    for (let j = 0; j < X.length; j += 3) { const px = X[j] - a.x, py = X[j + 1] - a.y, pz = X[j + 2] - a.z, t = (px * dx + py * dy + pz * dz) / L2; if (t < t0 || t > 1) continue;
      const ex = px - t * dx, ey = py - t * dy, ez = pz - t * dz, c = Math.sqrt(ex * ex + ey * ey + ez * ez) - R[Math.min(ACLR.bins - 1, Math.floor(t * ACLR.bins))] * k; if (c < mn) mn = c; } }
  return mn;
}
// 鎖骨對站好時轉了幾度
function clavAng(RG, i){ const a = RG[i] && RG[i].arm && RG[i].arm.b, c = a && a.parent; if (!c || !c.isBone || !RG.rest || !RG.rest.get(c) || !RG.rest.get(c.parent)) return null; const q0 = new T.Quaternion(); new T.Matrix4().copy(RG.rest.get(c.parent)).invert().multiply(RG.rest.get(c)).decompose(new T.Vector3(), q0, new T.Vector3()); const dq = q0.clone().invert().multiply(c.quaternion); return { c, q0, ang:2 * Math.acos(Math.min(1, Math.abs(dq.w))) * 180 / Math.PI }; }
// 要收幾度：剛超過 clav[0] 時幾乎不收，越多收越多，不會超過 clav[1]
const clavCut = ang => { const f = ACLR.clav[0], m = ACLR.clav[1]; return ang <= f ? 0 : ang - (f + (m - f) * Math.tanh((ang - f) / (m - f))); };
// 鎖骨收 r 度，整隻手臂繞肩膀轉回去對著原本的手（手肘彎的樣子不變，手的朝向不變）
function clavSet(RG, i, r){
  const K = clavAng(RG, i); if (!K || !(r > 1e-3) || K.ang < 1e-3) return; const B = RG[i], a = B.arm.b, wq = b => b.getWorldQuaternion(new T.Quaternion()), wp = b => b.getWorldPosition(new T.Vector3()), set = (b, q) => { b.quaternion.copy(wq(b.parent).invert().multiply(q)); b.updateMatrixWorld(true); };
  const W = wp(B.hand), qh = wq(B.hand); K.c.quaternion.copy(K.q0.clone().slerp(K.c.quaternion.clone(), Math.max(0, K.ang - r) / K.ang)); K.c.updateMatrixWorld(true);
  const A2 = wp(a); set(a, new T.Quaternion().setFromUnitVectors(wp(B.hand).sub(A2).normalize(), W.sub(A2).normalize()).multiply(wq(a))); set(B.hand, qh);
}
// pole：'grip' 拿著杖（手只繞握把方向轉，圓杖看不出來）、空的＝沒拿杖（繞前臂轉）。xF：照表格直接擺；xS：從這裡開始找。回傳四個改了幾度
function armFix(RG, i, pole, xF, xS){
  const B = RG[i]; if (!B || !B.arm || !B.fore || !B.hand || !RG.chest) return null; if (xF && !xF.slice(0, 4).some(v => Math.abs(v) > 1e-4)) return xF;
  const a = B.arm.b, fb = B.fore.b, h = B.hand, wq = b => b.getWorldQuaternion(new T.Quaternion()), wp = b => b.getWorldPosition(new T.Vector3()), A = wp(a), W = wp(h), n = W.clone().sub(A).normalize(), qa = wq(a), qh = wq(h), rf = fb.quaternion.clone(), D = Math.PI / 180, L = ALIM;
  const gq = H3.g.getWorldQuaternion(new T.Quaternion()), Rc = gq.clone().invert().multiply(RG.chest.b.getWorldQuaternion(new T.Quaternion())).multiply(RG.chest.q.clone().invert()), fw = new T.Vector3(0, 0, -1).applyQuaternion(Rc).applyQuaternion(gq).normalize();
  const ax = pole === 'grip' ? gripW(B).d : W.clone().sub(wp(fb)).normalize();
  const put = x => { const Q3 = new T.Quaternion().setFromAxisAngle(fw, x[3] * D), Rn = new T.Quaternion().setFromAxisAngle(n.clone().applyQuaternion(Q3), x[0] * D).multiply(Q3);
    fb.quaternion.copy(rf); a.quaternion.copy(wq(a.parent).invert().multiply(Rn.multiply(qa))); a.updateMatrixWorld(true);
    if (x[2]) { const fa = wp(h).sub(wp(fb)).normalize(); fb.quaternion.copy(wq(fb.parent).invert().multiply(new T.Quaternion().setFromAxisAngle(fa, x[2] * D).multiply(wq(fb)))); fb.updateMatrixWorld(true); }
    h.quaternion.copy(wq(h.parent).invert().multiply(new T.Quaternion().setFromAxisAngle(ax, x[1] * D).multiply(qh))); h.updateMatrixWorld(true); };
  if (xF) { put(xF); return xF; }
  const C = RG.clr && RG.clr.N[i] ? RG.clr : null, o0 = armAng(RG, i);
  const cost = x => { put(x); const o = armAng(RG, i); let c = armCost(o, pole, RG.actId) + L.reg.reduce((s2, r, k) => s2 + r * x[k] * x[k], 0); if (o && o0) c += L.wr * ((o.wf - o0.wf) ** 2 + (o.wd - o0.wd) ** 2);
    if (C) { const J = armJ(B, i); c += ACLR.w * (Math.max(0, ACLR.gap + ACLR.soft - clrMin(RG, i, J, true)) * 1000) ** 2 + ACLR.hand[1] * (Math.max(0, J[2].distanceTo(W) - ACLR.hand[0]) * 1000) ** 2; } return c; };
  const mx = L.max.map((v, k) => k === 3 && L.ab[RG.actId] != null ? L.ab[RG.actId] : v), lim = y => y.map((v, k) => Math.max(-mx[k], Math.min(mx[k], v)));
  let x = xS ? xS.slice(0, 4) : [0, 0, 0, 0], c = cost(x); if (!xS && !(c > 0)) { put(x); return x; }   // 從不改開始一路往最陡的方向下去（前後兩格起點一樣、改法跟著角度連續變，不會跳到另一個解）
  for (let it = 0; it < 160; it++) { const e = 0.25, g = [0, 1, 2, 3].map(k => { const p = x.slice(), q = x.slice(); p[k] += e; q[k] -= e; return (cost(p) - cost(q)) / (2 * e); }), gn = Math.hypot(...g); if (gn < 1e-5) break; let st = Math.min(8, 2 * c / gn), ok = false;
    while (st > 0.01) { const y = lim(x.map((v, k) => v - g[k] / gn * st)), cy = cost(y); if (cy < c - 1e-9) { x = y; c = cy; ok = true; break; } st /= 2; } if (!ok) break; }
  put(x); return x;
}
// 這一格有沒有又超過（照往內收 m 度的界線；手臂離身體用全部的點）
function armBad(RG, i){
  const o = armAng(RG, i), L = ALIM, out = (v, r) => v === v && (v < r[0] + L.m || v > r[1] - L.m); let b = !!o && (out(o.sr, L.sr) || out(o.pron, L.pron) || out(o.wf, L.wf) || out(o.wd, L.wd) || o.we > L.we || o.tw > L.tw - L.m);
  if (!b && RG.clr && RG.clr.N[i]) b = clrMin(RG, i, armJ(RG[i], i)) < ACLR.gap; return b;
}
// ───────── 待機動作的手（主控 2026-12-26：第 0 格站著的手臂是自然的，手在身體前面、手肘垂在身側。待機就用那個手的位置當底，
// 重心換腳時手跟著杖留在原地，不要被拉回腰邊。杖尖往前、往外各移 tip 公尺再鎖住）
const IDLEA = { acts:['idle'], tip:[0.06, 0.06] };
function idleKeep(RG, K){   // 站姿的手在哪：還沒停穩、杖還沒放好以前每格更新，站好了才記住
  K.arm = [0, 1].map(i => { const B = RG[i]; if (!B || !B.arm || !B.fore || !B.hand) return null; return armNow(B); });
}
// 兩節手臂從這一格走路或站著的樣子（S）照份量換到手腕在站姿那裡（身體換重心、骨盆動了，手不跟著跑），手肘往站姿那邊彎，手的朝向跟站姿一樣；w：動作做了幾成
function idleArms(RG, id, w, st, out){
  const K = IDLEA.acts.includes(id) && RG.tipK && RG.tipK[id]; if (!K || !K.arm) return; const g = H3.g, gq = g.getWorldQuaternion(new T.Quaternion()), gi = gq.clone().invert(), to = (a, f, q) => a && { W:f(a.W.clone()), E:f(a.E.clone()), A:f(a.A.clone()), q:q.clone().multiply(a.q) };
  if (out == null) K.loc = K.arm.map(a => to(a, v => g.worldToLocal(v), gi)); const M = out == null || !K.loc ? K.arm : K.loc.map(a => to(a, v => g.localToWorld(v), gq));   // 走起來（out）：站姿的手跟著身體走，不留在原地
  for (let i = 0; i < 2; i++) if (RG[i] && M[i] && st[i]) armMix(RG[i], st[i], M[i], w);
}
// 一隻手臂從 a 換到 b，換 w 成：手腕的位置、手肘往哪邊彎、手的朝向各換一樣多（W 手腕、E 手肘、A 肩膀、q 手的朝向，世界座標）
function armMix(B, a, b, w){
  const wq = b => b.getWorldQuaternion(new T.Quaternion()), wp = b => b.getWorldPosition(new T.Vector3()), set = (b, q) => { b.quaternion.copy(wq(b.parent).invert().multiply(q)); b.updateMatrixWorld(true); }, turn = (u, v) => new T.Quaternion().setFromUnitVectors(u.clone().normalize(), v.clone().normalize());
  const A = wp(B.arm.b), E = wp(B.fore.b), L1 = A.distanceTo(E), L2 = E.distanceTo(wp(B.hand)), d = a.W.clone().lerp(b.W, w).sub(A), n = Math.min(d.length(), (L1 + L2) * 0.999), dn = d.normalize(), h1 = (L1 * L1 - L2 * L2 + n * n) / (2 * n), h = Math.sqrt(Math.max(0, L1 * L1 - h1 * h1));
  const pe = a.E.clone().sub(a.A).lerp(b.E.clone().sub(b.A), w); pe.addScaledVector(dn, -pe.dot(dn)); if (pe.lengthSq() < 1e-10) return; pe.normalize();
  const E2 = A.clone().addScaledVector(dn, h1).addScaledVector(pe, h), W2 = A.clone().addScaledVector(dn, n);
  set(B.arm.b, turn(E.clone().sub(A), E2.clone().sub(A)).multiply(wq(B.arm.b))); set(B.fore.b, turn(wp(B.hand).sub(wp(B.fore.b)), W2.clone().sub(wp(B.fore.b))).multiply(wq(B.fore.b))); set(B.hand, a.q.clone().slerp(b.q, w));
}
function armNow(B){ return { W:B.hand.getWorldPosition(new T.Vector3()), E:B.fore.b.getWorldPosition(new T.Vector3()), A:B.arm.b.getWorldPosition(new T.Vector3()), q:B.hand.getWorldQuaternion(new T.Quaternion()) }; }
// 撐著杖的手（2026-12-31）：先決定手腕轉多少（一格最多轉 HOLDV 度／秒），再從握的地方反推手腕要在哪、手臂跟過去，所以手怎麼轉都不會離開握把（走路時手往下滑了多少 sl，也照樣留著）。杖尖 S.tip、杖長 S.L 不變。回傳杖的方向
const HOLDV = 540;
function holdHand(RG, i, S, w, TB){
  const B = RG[i], D = Math.PI / 180, sl = (B.sl || 0) * H3.g.scale.y, wq = b => b.getWorldQuaternion(new T.Quaternion()), wp = b => b.getWorldPosition(new T.Vector3()), gi = wq(H3.g).invert(), set = (b, q) => { b.quaternion.copy(wq(b.parent).invert().multiply(q)); b.updateMatrixWorld(true); }, turn = (u, v) => new T.Quaternion().setFromUnitVectors(u.clone().normalize(), v.clone().normalize());
  const fit = () => { const q = wq(B.hand), A = wp(B.arm.b), E = wp(B.fore.b), W0 = wp(B.hand), of = gripW(B).G.sub(W0), L1 = A.distanceTo(E), L2 = E.distanceTo(W0), far = (L1 + L2) * 0.995, at = d => S.tip.clone().addScaledVector(d, S.L - sl).sub(of), d0 = W0.clone().add(of).sub(S.tip).normalize(); let W = at(d0);
    if (W.distanceTo(A) > far) { const d1 = A.clone().add(of).sub(S.tip).normalize(); let lo = 0, hi = 1; for (let j = 0; j < 12; j++) { const m = (lo + hi) / 2; if (at(d0.clone().lerp(d1, m).normalize()).distanceTo(A) > far) lo = m; else hi = m; } W = at(d0.clone().lerp(d1, hi).normalize()); }
    const x = W.clone().sub(A), n = Math.min(x.length(), far); x.normalize(); const a = (L1 * L1 - L2 * L2 + n * n) / (2 * n), h = Math.sqrt(Math.max(0, L1 * L1 - a * a)), pe = E.clone().sub(A); pe.addScaledVector(x, -pe.dot(x)); if (pe.lengthSq() < 1e-10) return; pe.normalize();
    set(B.arm.b, turn(E.clone().sub(A), x.clone().multiplyScalar(a).addScaledVector(pe, h)).multiply(wq(B.arm.b))); set(B.fore.b, turn(wp(B.hand).sub(wp(B.fore.b)), A.clone().addScaledVector(x, n).sub(wp(B.fore.b))).multiply(wq(B.fore.b))); set(B.hand, q); };
  for (let it = 0; it < 2; it++) { holdTurn(B, S, w, S.tip.clone().sub(gripW(B).G).normalize()); fit(); } if (TB) { armFix(RG, i, 'grip', TB); fit(); }
  const P = B.hq9, q = gi.clone().multiply(wq(B.hand)), c = H3.clk || 0; if (P && c > P.c && c - P.c < 0.1) { const an = P.q.angleTo(q), mx = HOLDV * D * (c - P.c); if (an > mx) { q.copy(P.q.clone().slerp(q, mx / an)); set(B.hand, wq(H3.g).multiply(q)); fit(); } } B.hq9 = { q, c };
  return S.tip.clone().sub(gripW(B).G).normalize();
}
// 手腕轉到杖對著 dT。站著時杖在虎口裡本來就斜著（方向 S.d0、手的朝向 S.q，最多 30 度），照份量 w 轉正
function holdTurn(B, S, w, dT){
  const q = B.hand.getWorldQuaternion(new T.Quaternion()), dm = S.d0.clone().applyQuaternion(S.q.clone().invert()).applyQuaternion(q).lerp(gripW(B).d, w).normalize();
  B.hand.quaternion.copy(B.hand.parent.getWorldQuaternion(new T.Quaternion()).invert().multiply(new T.Quaternion().setFromUnitVectors(dm, dT)).multiply(q)); B.hand.updateMatrixWorld(true);
}
// 整段先算一遍再攤開（主控 2026-12-26）：第一次做這個動作時，照站姿把整個動作每 1/30 秒擺一次、算出每格四個要改多少和鎖骨收幾度；
// 往前後攤開：前後 TAB.wd 格裡取改最多的那格（提早開始、晚一點收），再前後 TAB.w 格平均（慢慢加、慢慢減）；攤開後每格再擺一次，有又超過的格子從攤開後的值再找一次，再攤開一次。之後每格照表格內插
const TAB = { fps:30, w:3, wd:3 };
function poseSave(RG){ const bs = RG.skin.skeleton.bones; return bs.map(b => [b, b.position.clone(), b.quaternion.clone()]); }
function poseLoad(P){ for (const [b, p, q] of P) { b.position.copy(p); b.quaternion.copy(q); } }
function armTable(RG, id, st, raiseDir){
  const A = SX.moves3d.ACTS.find(a => a.id === id), P0 = RG.fixS, P1 = poseSave(RG); if (!A || !P0) return; raiseKey(RG, id, st, P0, raiseDir); const N = Math.ceil((A.loop ? 2 * A.loop : A.dur + A.back) * TAB.fps), raw = [[], []], Z = [0, 0, 0, 0, 0];
  const pose = (j, X) => { poseLoad(P0); RG.root.updateMatrixWorld(true); const R = SX.moves3d.apply(RG, id, j / TAB.fps, { poles:st }); RG.root.updateMatrixWorld(true); if (!R || !(R.w > 1e-4)) return null;
    idleArms(RG, id, R.w, st); const rs = [0, 1].map(i => X ? X[i][j][4] : clavCut((clavAng(RG, i) || { ang:0 }).ang)); for (let i = 0; i < 2; i++) clavSet(RG, i, rs[i]); RG.root.updateMatrixWorld(true); clrPrep(RG);
    const pl = [0, 1].map(i => !st[i] ? '' : R.pole === 'raise' ? (gripAim(RG[i], raiseArms(RG, id, i, j / TAB.fps) || raiseDir(i, st[i])), 'grip') : R.pole !== 'oneL' && R.pole !== 'slide' ? (holdHand(RG, i, st[i], R.w), 'grip') : ''); return { R, rs, pl }; };
  const nn = x => Math.hypot(x[0], x[1], x[2], x[3], x[4]), w = TAB.w;
  const spread = L => { const dil = L.map((_, j) => { let b = L[j]; for (let d = -TAB.wd; d <= TAB.wd; d++) { const c = L[clamp(j + d, 0, L.length - 1)]; if (nn(c) > nn(b)) b = c; } return b; });
    return dil.map((_, j) => { const s2 = [0, 0, 0, 0, 0]; for (let d = -w; d <= w; d++) { const c = dil[clamp(j + d, 0, dil.length - 1)]; for (let q = 0; q < 5; q++) s2[q] += c[q] / (2 * w + 1); } return s2; }); };
  for (let j = 0; j <= N; j++) { const P = pose(j, null); for (let i = 0; i < 2; i++) raw[i].push(P ? [...(armFix(RG, i, P.pl[i]) || [0, 0, 0, 0]), P.rs[i]] : Z); }
  let T2 = raw.map(spread), bad = 0;
  for (let j = 0; j <= N; j++) { let P = pose(j, T2); if (!P) continue; const hit = [0, 1].filter(i => { armFix(RG, i, P.pl[i], T2[i][j]); return armBad(RG, i); }); if (!hit.length) continue; bad += hit.length;
    P = pose(j, T2); for (const i of hit) raw[i][j] = [...(armFix(RG, i, P.pl[i], null, T2[i][j]) || [0, 0, 0, 0]), T2[i][j][4]]; }
  if (bad) T2 = raw.map(spread); poseLoad(P1); RG.root.updateMatrixWorld(true); (RG.fixT || (RG.fixT = {}))[id] = T2; if (window.__ARMTAB_BUILD) (F3.armTabBuilt || (F3.armTabBuilt = {}))[id] = T2; RG.fixS = null; RG.fixBad = (RG.fixBad || {}); RG.fixBad[id] = bad;
}
// 手臂表（主控 2026-12-26）：離線算好存成 art/hiker3d_armtab.json（tools/hiker3d_armtab/做表.js 做），遊戲只讀表、照時間內插，不在遊戲裡算
// 表裡記動作檔（js/moves3d.js 和動作資料）、身體（hiker3d.glb）的指紋；換行字元不算（git 取出時 LF 會變 CRLF）；對不上就報錯、不用表，不偷偷重算。做表時（window.__ARMTAB_BUILD）才在這裡算
// 壓縮（照寵物的做法）：每欄存整數，乘 u 就是度；整段不動存一個整數；不然存 [隔幾格存一次, 第一個整數, 跟前一個差多少…]，中間照直線內插（最後一格一定存）
const ATAB = { file:'art/hiker3d_armtab.json' };
const fnv = (b, h) => { h = h === undefined ? 2166136261 : h; for (let i = 0; i < b.length; i++) { h ^= b[i]; h = Math.imul(h, 16777619) >>> 0; } return h >>> 0; };
let atabP = null;
function atabLoad(){
  if (atabP || !SX.moves3d || !SX.moves3d.dataKey) return atabP; const bin = u => fetch(u).then(r => r.ok ? r.arrayBuffer() : null).catch(() => null), build = !!window.__ARMTAB_BUILD;
  atabP = Promise.all([bin('js/moves3d.js' + VQ), GLBIN || bin(HK.glb), SX.moves3d.ready(), build ? null : fetch(ATAB.file).then(r => r.ok ? r.json() : null).catch(() => null)]).then(([m, g, , J]) => {
    const fp = { moves:fnv(new TextEncoder().encode(SX.moves3d.dataKey()), fnv(new Uint8Array(m || new ArrayBuffer(0)).filter(b => b !== 13))).toString(16), body:fnv(new Uint8Array(g || new ArrayBuffer(0))).toString(16) }, A = F3.armTab = { fp, T:null, err:null };
    if (build) return; const no = e => { A.err = e; console.error('手臂表：' + e); };
    if (!m || !g) return no('讀不到動作檔或身體檔，不能核對指紋');
    if (!J || !J.acts) return no('沒有 ' + ATAB.file);
    if (!J.fp || J.fp.moves !== fp.moves || J.fp.body !== fp.body) return no('指紋對不上（表 ' + JSON.stringify(J.fp) + '，現在 ' + JSON.stringify(fp) + '）：動作檔或身體改過，要重新做表');
    const T = {}; for (const id in J.acts) { const n = J.acts[id].n; T[id] = J.acts[id].c.map(arm => { const C = arm.map(c => { if (!Array.isArray(c)) return new Array(n).fill(c * J.u); const st = c[0], k = [c[1]]; for (let q = 2; q < c.length; q++) k.push(k[k.length - 1] + c[q]);
        const at = k.map((_, q) => Math.min(q * st, n - 1)), o = []; for (let j = 0; j < n; j++) { let q = Math.min(Math.floor(j / st), k.length - 2); if (q < 0) q = 0; const a = at[q], b = at[q + 1] === undefined ? a : at[q + 1], f = b > a ? (j - a) / (b - a) : 0; o.push((k[q] + ((k[q + 1] === undefined ? k[q] : k[q + 1]) - k[q]) * f) * J.u); } return o; });
      return C[0].map((_, j) => C.map(col => col[j])); }); }
    A.T = T; });
  return atabP;
}
F3.armTabDump = () => ({ fp:F3.armTab && F3.armTab.fp, fixT:F3.armTabBuilt || {}, fps:TAB.fps });   /* 做表時算好的表（armTable 算完記在 armTabBuilt） */
function armTabAt(RG, id, i, t){ const L = RG.fixT && RG.fixT[id] && RG.fixT[id][i]; if (!L) return null; const A = SX.moves3d.ACTS.find(a => a.id === id); if (A && A.loop && t > 2 * A.loop) t = A.loop + (t - A.loop) % A.loop;   // 一直重複的動作：表格算兩圈（第一圈有剛開始的漸入），之後照第二圈
  const x = clamp(t * TAB.fps, 0, L.length - 1), j = Math.floor(x), f = x - j, a = L[j], b = L[Math.min(j + 1, L.length - 1)]; return a.map((v, q) => v + (b[q] - v) * f); }
// 杖的樣子（杖自己的座標）：握把半徑 rg 跟手指繞的同一個（STRAP.rg）；握把下面細杖身的半徑 rs、握把下緣在握把中心下面多遠 gb 照網格量一次：握把中心下面 5～30 公分裡離杖軸最近的那圈（腕帶、握把頭的點都比它遠），那圈最上面就是握把下緣
function poleDims(e){
  if (e.dims) return e.dims; const m = e.objs.find(o => o.isSkinnedMesh), a = m.geometry.attributes, P = []; let rs = Infinity, gb;
  for (let i = 0; i < a.position.count; i++) { if (a.skinIndex.getX(i) !== 0) continue; const y = a.position.getY(i), q = Math.hypot(a.position.getX(i), a.position.getZ(i)); if (y < -0.3 || y > -0.05 || q < 0.005) continue; P.push([y, q]); rs = Math.min(rs, q); }
  gb = Math.min(...P.filter(p => p[1] < rs + 0.0015).map(p => -p[0]));
  return (e.dims = { rg:STRAP.rg, rs:isFinite(rs) ? rs : STRAP.rg, gb:isFinite(gb) ? gb : 0 });
}
// 一手拿兩支（主控 2026-12-26：兩個握把疊在一起互相穿過）：第二支跟第一支並排貼著，往上錯開「握把下緣到拳頭上面」（手握在第二支握把下面的細杖身），
// 放在拳頭沒有手指的那個缺口（四指、大拇指的關節和指尖繞杖軸的角度，最大那個空檔的正中間），手指不長進杖裡
const PAIR = { gap:0.002, fist:0.045 };   // gap：兩支杖面之間留多少（公尺）；fist：拳頭半個高度（指根那排，食指到小指一半再多一點）
function pairAt(B, g, e, pl, L){
  const D = poleDims(e), ws = pl.getWorldScale(new T.Vector3()).x, k = H3.rig.k || 1, d = g.d, e1 = new T.Vector3(1, 0, 0).applyQuaternion(H3.g.getWorldQuaternion(new T.Quaternion())), an = [], dg = B.grip.digits.map(q => q.r.b);
  e1.addScaledVector(d, -e1.dot(d)).normalize(); const e2 = new T.Vector3().crossVectors(d, e1), at = p => { const q = p.clone().sub(g.G); an.push(Math.atan2(q.dot(e2), q.dot(e1))); };
  for (const b of dg) { const p = b.getWorldPosition(new T.Vector3()); at(p); if (!b.children.some(c => dg.includes(c))) at(p.clone().add(p.clone().sub(b.parent.getWorldPosition(new T.Vector3())).multiplyScalar(WRAP.tip))); }
  an.sort((x, y) => x - y); let bg = -1, ba = 0; an.forEach((x, j) => { const y = j + 1 < an.length ? an[j + 1] : an[0] + 2 * Math.PI; if (y - x > bg) { bg = y - x; ba = (x + y) / 2; } });
  const u = e1.clone().multiplyScalar(Math.cos(ba)).addScaledVector(e2, Math.sin(ba)), G = g.G.clone().addScaledVector(u, (D.rg + D.rs) * ws + PAIR.gap * k).addScaledVector(d, -(D.gb * ws + PAIR.fist * k));
  return { G, d:d.clone(), tip:G.clone().addScaledVector(d, L), gapDeg:bg * 180 / Math.PI };
}
// 揮手的右手（主控 2026-12-26：手指半彎，改成手掌張開、五指自然伸直、掌心朝前）：手指放鬆（握杖幾成＝1−w），手指方向照動作檔（順著前臂），只繞手指方向轉到手心朝前
// 喝水時右手把杖交給左手（主控 2026-12-25：交杖要看得到）：右手拿著杖伸到左手拳頭上面一點，杖往下滑進左手（兩支並排握在握把），右手再去拿水壺；喝完右手回到左手那裡把杖拿回去，再跟著動作回到站姿
// HO 秒（動作開始算）：go 伸過去、let 放進左手、free 離開去拿水壺（水壺 0.7 秒到手）、back 喝完伸回去、take 拿回來、ret 回去；up 右手握在左手上面多少公尺（不疊在一起）
const HO = { go:[0.05, 0.4], let:[0.38, 0.5], free:[0.48, 0.9], back:[3.25, 3.7], take:[3.62, 3.72], ret:[3.75, 4.2], dOut:[0.2, 0.12] };   // dOut：右手拿回杖往回走時，杖往外、往前斜多少（對往下 1）
function handOver(RG, st, t, PB){
  const B = RG[1], gq = H3.g.getWorldQuaternion(new T.Quaternion()), gi = gq.clone().invert(), up = (a, b) => sm(clamp((t - a) / (b - a), 0, 1));
  const kR = up(HO.go[0], HO.go[1]) * (1 - up(HO.free[0], HO.free[1])) + up(HO.back[0], HO.back[1]) * (1 - up(HO.ret[0], HO.ret[1])), pL = up(HO.let[0], HO.let[1]) * (1 - up(HO.take[0], HO.take[1]));
  const ds = PB.d, Gp = PB.G;   // 右手那支在左手裡的位置（pairAt：跟左手那支並排、往上錯開）
  if (kR > 1e-3 && B.arm && B.fore && B.handR && B.L1) {
    const g = p => H3.g.worldToLocal(p.clone()), A = g(B.arm.b.getWorldPosition(new T.Vector3())), E0 = g(B.fore.b.getWorldPosition(new T.Vector3())), W0 = g(B.handR.b.getWorldPosition(new T.Vector3()));
    const gw = gripW(B), G0 = g(gw.G), d0 = gw.d.clone().applyQuaternion(gi);   // 右手握的地方、杖的方向（走路的握法）
    const Rc = gi.clone().multiply(B.handR.b.getWorldQuaternion(new T.Quaternion())).multiply(B.handR.q.clone().invert()), Dq = new T.Quaternion().setFromUnitVectors(d0, ds.clone().applyQuaternion(gi)), Dk = new T.Quaternion().slerp(Dq, kR), Rn = Dk.clone().multiply(Rc);
    const Gt = g(Gp.clone()), Wf = Gt.sub(G0.clone().sub(W0).applyQuaternion(Dq)), Wt = W0.clone().lerp(Wf, kR);   // 手腕要到哪：右手握在那支的握把（已經在左手拳頭上面）減掉握的地方離手腕多遠（照轉過的手）
    const D = Wt.clone().sub(A), n = Math.min(D.length(), (B.L1 + B.L2) * 0.999), dn = D.normalize(), a = (B.L1 * B.L1 - B.L2 * B.L2 + n * n) / (2 * n), hh = Math.sqrt(Math.max(0, B.L1 * B.L1 - a * a)), pe = E0.clone().sub(A); pe.addScaledVector(dn, -pe.dot(dn)); if (pe.lengthSq() < 1e-8) pe.set(0, -1, 0).addScaledVector(dn, -dn.y); pe.normalize();   // 手肘往原本那邊彎
    const E = A.clone().addScaledVector(dn, a).addScaledVector(pe, hh), W = A.clone().addScaledVector(dn, n); aim(B.arm, E.x - A.x, E.y - A.y, E.z - A.z);
    aim(B.fore, W.x - E.x, W.y - E.y, W.z - E.z);   // 前臂不另外擰（擰了手肘的皮會縮成 0.31 倍）
    setQ(B.handR, Rn); RG.root.updateMatrixWorld(true); }
  return { kR, pL, G:Gp, d:ds };
}
// 背包右邊側袋的水壺（gearAttach 把它分出來掛在自己的骨頭上，平常跟著背包）：喝水時照 prop.w 從側袋移到手裡（拳頭中心、蓋子朝食指那邊），做完放回去
function bottlePose(RG, R){
  const B = H3.gear && H3.gear.pack && H3.gear.pack.bottle; if (!B || !B.bone || !RG) return; const bb = B.bone;
  const p = R && R.prop && R.prop.id === 'bottle' ? R.prop : null, hi = p && p.hand === 'R' ? 1 : 0, H = RG[hi], pw = p && H && H.grip && H.handR ? p.w * Math.min(1, R.w * 1.5) : 0;
  const pon = !!(H3.gear && H3.gear.pole && H3.gear.pole.poles); if (pw > 0) { handCurl(RG, hi, pon ? 1 : 0, pw); RG.bottleHand = hi; } else if (RG.bottleHand != null) { handCurl(RG, RG.bottleHand, pon ? 1 : 0, 0); RG.bottleHand = null; }   // 喝完手指回到原本（握杖或放鬆）
  bb.position.set(0, 0, 0); bb.quaternion.identity(); bb.scale.set(1, 1, 1); bb.updateMatrixWorld(true); if (B.see) { B.see.scale.setScalar(pw > 0.02 ? 1e-4 : 1); B.see.updateMatrixWorld(true); } const co = p && pw > 0 ? clamp(1 - (p.m || 0) / 0.35, 1e-4, 1) : 1; if (B.cap) { B.cap.scale.setScalar(co); B.cap.updateMatrixWorld(true); } if (pw <= 0) return;
  const mesh = B.mesh; mesh.updateWorldMatrix(true, false); B.bag.updateWorldMatrix(true, false);
  const Z = new T.Matrix4().multiplyMatrices(mesh.matrixWorld, mesh.bindMatrixInverse).multiply(B.bag.matrixWorld), pp = new T.Vector3(), qp = new T.Quaternion(), sp = new T.Vector3(); Z.clone().multiply(B.Cb).decompose(pp, qp, sp);
  const gq = H3.g.getWorldQuaternion(new T.Quaternion()), hq = gq.clone().invert().multiply(H.hand.getWorldQuaternion(new T.Quaternion())).multiply(H.handR.q.clone().invert());
  const fist = H3.g.localToWorld(H3.g.worldToLocal(H.hand.getWorldPosition(new T.Vector3())).add(H.grip.off.clone().addScaledVector(new T.Vector3(-Math.sign(H.handR.p.x), 0, 0), POLE.bOut).applyQuaternion(hq))), cap = H.grip.kax.clone().applyQuaternion(hq).applyQuaternion(gq).negate().normalize();
  const ax0 = new T.Vector3(0, 1, 0).applyQuaternion(qp), qh = new T.Quaternion().setFromUnitVectors(ax0, cap).multiply(qp), ph = fist.clone(), mw = p.m || 0;
  const qh0 = qh.clone(), hd = RG.headR && RG.headR.b;
  if (mw > 0 && hd) {   // 喝（主控 2026-12-26）：瓶口對到嘴唇、瓶底略高；嘴唇照頭骨的位置和轉角算（臉片不一定有，出圖、檢查頁面沒有臉片），手跟著拿到嘴邊（下面兩節手臂反算）
    const hq = hd.getWorldQuaternion(new T.Quaternion()).multiply(gq.clone().multiply(RG.headR.q).invert()), sc = H3.g.scale.y * (RG.k || 1), mo = hd.getWorldPosition(new T.Vector3()).add(new T.Vector3(0, -BOTTLE.lip[0], -BOTTLE.lip[1]).multiplyScalar(sc).applyQuaternion(gq).applyQuaternion(hq));
    const fw = new T.Vector3(0, 0, -1).applyQuaternion(gq), sx = new T.Vector3(1, 0, 0).applyQuaternion(gq); sx.multiplyScalar(Math.sign(fist.clone().sub(mo).dot(sx)) || 1);   // fw：往前；sx：往拿水壺那隻手那邊
    const dn = fw.multiplyScalar(-Math.cos(BOTTLE.tilt)).add(new T.Vector3(0, -Math.sin(BOTTLE.tilt), 0)).addScaledVector(sx, -BOTTLE.side).normalize(), c = mo.addScaledVector(dn, -lerp(B.topB, B.top, B.cap ? co : 1) * sp.x);   // dn：瓶蓋那頭的方向（往後下、朝嘴）
    const q1 = new T.Quaternion().setFromUnitVectors(ax0, dn).multiply(qp), o = H.hand.getWorldPosition(new T.Vector3()).sub(fist).applyQuaternion(q1.clone().multiply(qh0.clone().invert())), u = new T.Vector3(0, 0, -1).applyQuaternion(gq).multiplyScalar(BOTTLE.wr[0]).addScaledVector(sx, BOTTLE.wr[1]).add(new T.Vector3(0, -BOTTLE.wr[2], 0));   // 水壺繞自己的軸轉到手腕在拳頭的前、外、下面（手在臉前面，不擠到肩膀）
    o.addScaledVector(dn, -o.dot(dn)); u.addScaledVector(dn, -u.dot(dn)); const ang = o.lengthSq() > 1e-10 && u.lengthSq() > 1e-10 ? Math.atan2(new T.Vector3().crossVectors(o, u).dot(dn), o.dot(u)) : 0;
    ph.lerp(c, mw); qh.slerp(new T.Quaternion().setFromAxisAngle(dn, ang).multiply(q1), mw); }
  const F = new T.Matrix4().compose(pp.clone().lerp(ph, pw), qp.clone().slerp(qh, pw), sp);
  new T.Matrix4().copy(Z).invert().multiply(F).multiply(B.CbI).decompose(bb.position, bb.quaternion, bb.scale); bb.updateMatrixWorld(true);
  if (mw > 0 && hd && H.arm && H.fore) {   // 手拿到嘴邊：拳頭跟著水壺移過去、轉過去，手肘往下（不高過肩膀）
    const Rh = qh.clone().multiply(qh0.clone().invert()), hp = H.hand.getWorldPosition(new T.Vector3()), Wt = ph.clone().add(hp.clone().sub(fist).applyQuaternion(Rh)), hw = Rh.clone().multiply(H.hand.getWorldQuaternion(new T.Quaternion()));
    const wp = o => o.getWorldPosition(new T.Vector3()), setW = (o, q) => { o.quaternion.copy(o.parent.getWorldQuaternion(new T.Quaternion()).invert().multiply(q)); o.updateMatrixWorld(true); }, turn = (o, kid, d) => setW(o, new T.Quaternion().setFromUnitVectors(wp(kid).sub(wp(o)).normalize(), d.clone().normalize()).multiply(o.getWorldQuaternion(new T.Quaternion())));
    const A = wp(H.arm.b), L1 = A.distanceTo(wp(H.fore.b)), L2 = wp(H.fore.b).distanceTo(hp), x = Wt.clone().sub(A), dist = Math.max(Math.abs(L1 - L2) + 0.02, Math.min(x.length(), (L1 + L2) * 0.999)); x.normalize();
    const al = (L1 * L1 - L2 * L2 + dist * dist) / (2 * dist), ht = Math.sqrt(Math.max(0, L1 * L1 - al * al)), sx = new T.Vector3(1, 0, 0).applyQuaternion(gq), hn = sx.multiplyScalar((Math.sign(hp.clone().sub(A).dot(sx)) || 1) * BOTTLE.elb[0]).add(new T.Vector3(0, BOTTLE.elb[1], 0)).add(new T.Vector3(0, 0, BOTTLE.elb[2]).applyQuaternion(gq)); hn.addScaledVector(x, -hn.dot(x)).normalize();
    turn(H.arm.b, H.fore.b, x.clone().multiplyScalar(al).addScaledVector(hn, ht)); turn(H.fore.b, H.hand, A.clone().addScaledVector(x, dist).sub(wp(H.fore.b))); setW(H.hand, hw); }
}
const BOTTLE = { tilt:0.25, side:0.3, lip:[0.04, 0.1], wr:[0.55, 0.5, 0.65], elb:[0.6, -0.8, -0.45] };   // tilt 0.6→0.25、side 0.45→0.3（主控 2026-12-26：瓶底略高就好）（嘴唇以前照臉片 mouth，改照頭骨）；lip：嘴唇在頭骨下面多少、前面多少（公尺，照身體比例；出圖量的）；wr：喝的時候手腕在拳頭哪邊（前、外、下）；elb：喝的那隻手手肘朝哪（外、下、後；負的＝往前，手肘在胸口前面外側）   // 喝的時候：瓶身比水平往上翹幾弧度、往拿的那隻手那邊斜多少；嘴唇在臉片座標的哪裡（臉中心往下、往前、往左，公尺；臉圖的嘴畫在中線左邊一點）
// 水壺從背包的網格分出來：顏色是水壺（淺藍）或蓋子（白）、位置在右邊側袋的三角形
function bottleSplit(m0){
  const g = m0.geometry, pa = g.attributes.position, ca = g.attributes.color; if (!ca) return null;
  const cs = ca.normalized ? (ca.array instanceof Uint16Array ? 1 / 65535 : ca.array instanceof Uint8Array ? 1 / 255 : 1) : 1, v = new T.Vector3(), isB = [];
  for (let i = 0; i < pa.count; i++) { v.fromBufferAttribute(pa, i).applyMatrix4(m0.matrixWorld); const r = ca.getX(i) * cs, gg = ca.getY(i) * cs, b = ca.getZ(i) * cs;
    const c = Math.abs(r - 0.275) < 0.06 && Math.abs(gg - 0.521) < 0.06 && Math.abs(b - 0.791) < 0.06 ? 1 : r > 0.8 && gg > 0.8 && b > 0.75 ? 2 : 0; isB.push(c && v.x < -0.12 && v.y > 0.9 && v.y < 1.2 ? c : 0); }
  const ix = g.index ? Array.from(g.index.array) : Array.from({ length:pa.count }, (x, i) => i), A = [], Bt = [];
  for (let i = 0; i < ix.length; i += 3) (isB[ix[i]] && isB[ix[i + 1]] && isB[ix[i + 2]] ? Bt : A).push(ix[i], ix[i + 1], ix[i + 2]);
  if (Bt.length < 30) return null; const Cp = [], Bo = []; for (let i = 0; i < Bt.length; i += 3) (isB[Bt[i]] === 2 && isB[Bt[i + 1]] === 2 && isB[Bt[i + 2]] === 2 ? Cp : Bo).push(Bt[i], Bt[i + 1], Bt[i + 2]);   // 瓶蓋（白的那塊）另外放，喝的時候收起來
  const mk = id => { const q = new T.BufferGeometry(); for (const n in g.attributes) q.setAttribute(n, g.attributes[n]); q.setIndex(id); return q; };
  return { rest:mk(A), bottle:mk(Bt), body:mk(Bo), cap:Cp.length ? mk(Cp) : null, isB };
}
// 背包網格用的骨架：身體的骨頭＋水壺自己的骨頭（掛在 Bag 底下，平常不動＝跟背包一起）。Cb：水壺在 Bag 骨頭座標裡的中心、軸（往蓋子）
function bottleSkel(body, e){
  const B = e.bottle, sk = body.skeleton, bag = sk.bones[B.k], bb = new T.Bone(); bag.add(bb); e.objs.push(bb);
  const Y = new T.Matrix4().multiplyMatrices(sk.boneInverses[B.k], body.bindMatrix).multiply(B.M), pa = B.g.attributes.position, seen = new Set(), c = new T.Vector3(), cap = new T.Vector3(), blu = new T.Vector3(), v = new T.Vector3(); let n = 0, nc = 0, nb = 0;
  for (const i of B.g.index.array) { if (seen.has(i)) continue; seen.add(i); v.fromBufferAttribute(pa, i).applyMatrix4(Y); c.add(v); n++; if (B.isB[i] === 2) { cap.add(v); nc++; } else { blu.add(v); nb++; } }
  c.divideScalar(n); const ax = cap.divideScalar(Math.max(1, nc)).sub(blu.divideScalar(Math.max(1, nb))).normalize(); let top = 0; seen.forEach(i => { top = Math.max(top, v.fromBufferAttribute(pa, i).applyMatrix4(Y).sub(c).dot(ax)); }); B.top = top; let tb = 0; seen.forEach(i => { if (B.isB[i] === 1) tb = Math.max(tb, v.fromBufferAttribute(pa, i).applyMatrix4(Y).sub(c).dot(ax)); }); B.topB = tb || top;   // top：中心到瓶蓋頂多遠（Bag 骨頭座標）
  B.Cb = new T.Matrix4().compose(c, new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), ax), new T.Vector3(1, 1, 1)); B.CbI = B.Cb.clone().invert(); B.bone = bb; B.bag = bag; const sb = new T.Bone(); bag.add(sb); e.objs.push(sb); B.see = sb; const cb = new T.Bone(); cb.position.copy(c).addScaledVector(ax, B.topB); bb.add(cb); e.objs.push(cb); B.cap = cb;   // cb：瓶蓋，掛在水壺底下、在瓶口的位置
  return new T.Skeleton(sk.bones.concat([bb, sb, cb]), sk.boneInverses.concat([sk.boneInverses[B.k].clone(), sk.boneInverses[B.k].clone(), new T.Matrix4().makeTranslation(-cb.position.x, -cb.position.y, -cb.position.z).multiply(sk.boneInverses[B.k])]));
}
// 頭燈晚上才戴。動作試衣間用 F3.rig.pose(rig, { gear:{ pack, pole, lamp } }) 指定
const GEAR3D = { dir:'gear3d/', slots:['pack', 'pole', 'lamp', 'hat', 'rain', 'extra'] };   // 圓邊帽也從檔案載（有貼圖）；載好以前先畫身體模型上那頂
const RAIN_FREE = 'rain_light';   // 下雨時沒有雨衣（或壞了）也照手繪的登山客一樣穿黃雨衣：只有樣子，效果照舊看有沒有雨衣
const GEARC = {};   // 讀過的裝備檔（每個檔一份，穿上時複製一份）；讀不到的不記，之後可以再讀
const gearPath = file => GEAR3D.dir + file + '.glb';
const gearLoad = file => GEARC[file] || (GEARC[file] = new Promise(ok => new T.GLTFLoader().load(art3(gearPath(file)), g => ok(g.scene), undefined, () => { delete GEARC[file]; ok(null); })));
// 背包有兩份：平常的 <id>.glb、穿雨衣的 <id>_rain.glb（雨衣比較厚，背帶位置不一樣）。檔案表（art/hiker3d_files.json）上有雨衣版的背包才換，三款同一個寫法
const packFile = (id, rain) => rain && FILES[gearPath(id + '_rain')] ? id + '_rain' : id;
function gearWant(){
  if (H3.gearFix) return H3.gearFix;
  const g = SX.gearSave ? SX.gearSave() : null, w = {};
  for (const sl of GEAR3D.slots) { const it = g && SX.gearOn && SX.gearWorn ? SX.gearWorn(g, sl) : SX.gearBase ? SX.gearBase(sl) : null; if (it) w[sl] = it.id; }
  if (w.lamp && !(G && G.night)) delete w.lamp;
  const wk = SX.gearWx && SX.gearWx.kind; if (SX.gearSoon === 'rain' && wk !== 'rain') { const c = w.rain || RAIN_FREE; if (!GEARC[c]) gearLoad(c); const p = w.pack && packFile(w.pack, c); if (p && !GEARC[p]) gearLoad(p); }   // 快下雨了（js/game.js 先看幾分鐘後的天氣）：雨衣、雨衣版背包先下載解開，下雨那一刻就能換上
  if (wk !== 'rain') delete w.rain; else if (!w.rain) w.rain = RAIN_FREE; if (wk !== 'snow') delete w.extra;   // 雨衣下雨才穿、冰爪下雪才套（跟耐久掉的時候一樣）
  return w;
}
const gearOff = e => { e.objs.forEach(o => o.parent && o.parent.remove(o)); if (e.undo) e.undo(); };
const gearDrop = (h, e) => { gearOff(e); if (e.slot === 'hat') { h.rig.hatOff = false; bodyFaces(h.rig); } };   // 帽子拿掉：身體上的圓邊帽先回來
// 換上 want 這件：新的載好才換，中間身上一直是原本那件（cur）。載不到（斷網）就留著原本那件，GEAR_AGAIN 毫秒後、或手機說網路回來了，再試一次。
// 雨衣版背包要跟雨衣一起到才換；到不了先背平常那份。還沒換上 3D 以前一件都載不到才整個畫手繪；已經是 3D 就少這一件
const GEAR_AGAIN = 20000;
function gearFetch(h, cur, want, rain){
  const key = want.id + '|' + want.file + '|' + want.fit, duo = want.file !== want.id, sl = cur.slot;
  if (cur.next === key && !(cur.again && performance.now() >= cur.again)) return;
  cur.next = key; cur.again = 0;
  Promise.all([gearLoad(want.file), duo ? gearLoad(rain) : true]).then(([sc, coat]) => sc && coat ? [sc, want.file] : duo ? gearLoad(want.id).then(p => [p, want.id]) : [null]).then(([sc, file]) => {
    if (h.gear[sl] !== cur || cur.next !== key) return;   // 等的時候又換了別件
    const again = file === want.file ? 0 : performance.now() + GEAR_AGAIN; cur.again = again;
    if (!sc) { if (HERO && !h.ok) quit('nogear'); return; }
    if (cur.objs.length && cur.id === want.id && cur.file === file && cur.fit === want.fit) return;   // 只拿得到平常那份背包，而且已經背著了
    gearDrop(h, cur); gearAttach(h, h.gear[sl] = { id:want.id, file, slot:sl, fit:want.fit, objs:[], poles:null, next:key, again }, sc);
  });
}
window.addEventListener('online', () => { const g = H3 && H3.gear; for (const sl in g) if (g[sl] && g[sl].again) g[sl].again = 1; });
function gearTick(){
  const RG = H3.rig; if (!RG || !RG.rest || !T.GLTFLoader) return;
  const h = H3, GR = h.gear || (h.gear = {}), w = gearWant();
  for (const sl of GEAR3D.slots) {
    const id = w[sl] || null, fit = sl === 'lamp' ? 'Head_' + (GR.hat && GR.hat.objs.length ? GR.hat.id : w.hat || 'hat_old') : '', file = id && sl === 'pack' ? packFile(id, w.rain) : id;   // fit：頭燈照頭上真的戴著哪頂帽子換一圈帶子（lampFit）
    let cur = GR[sl]; const same = cur && cur.id === id && cur.fit === fit && cur.file === file;
    if (!id) { if (cur) { gearDrop(h, cur); GR[sl] = null; } continue; }
    if (same && cur.objs.length) { cur.next = null; cur.again = 0; continue; }
    if (!cur || (!same && !cur.objs.length)) cur = GR[sl] = { id, file, slot:sl, fit, objs:[], poles:null };   // 這一格還沒有東西：先佔位，載好才掛上去
    gearFetch(h, cur, { id, file, fit }, w.rain);
  }
}
// 裝備自己帶貼圖（背包 512、登山杖 128×256、帽子和頭燈 256）：全部零件共用一張，用它畫；貼圖大小算進預算（同一張只算一次）
function ownMap(ms){
  const t = ms.length && ms.every(m => m.material && m.material.map && m.geometry.attributes.uv) ? ms[0].material.map : null; if (!t) return null;
  if (!t.userData3g) { t.userData3g = 1; t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter; t.anisotropy = 4; t.needsUpdate = true; const im = t.image || {}; ST.texMB += (im.width || 0) * (im.height || 0) * 4 * 1.34 / 1048576; }
  return t;
}
// 一件裝備只畫一次（加描邊兩次）：零件合成一塊、每塊整個跟著自己的骨頭（手機一畫面最多 BUDGET.calls 次，一個零件一次會超過）。
// 身上的零件用登山客自己的骨架；兩支登山杖用兩根自己的骨頭（每格照手和杖尖擺）
// 身體有哪些三角形不畫：戴帽子檔時藏身體上的圓邊帽（身體 glb 的 extras：hatFaces:[從第幾個三角形, 幾個]）、穿雨衣時藏雨衣蓋住的（RG.hides）。
// 帽子、雨衣共用這一份，每次都從完整的清單重算，誰先穿先脫都不會弄亂
function bodyFaces(RG){
  const g = RG.skin && RG.skin.geometry; if (!g || !g.index) return; const all = RG.idxAll || (RG.idxAll = g.index), r = RG.hatOff && RG.hatFaces, hs = Array.from(RG.hides ? RG.hides.values() : []);
  if (!r && !hs.length) { g.setIndex(all); return; }
  const a = all.array, b = new a.constructor(a.length); let n = 0;
  for (let t = 0; t < a.length / 3; t++) { if (r && t >= r[0] && t < r[0] + r[1]) continue; if (hs.some(q => q.charCodeAt(t >> 3) >> (t & 7) & 1)) continue; b[n++] = a[t * 3]; b[n++] = a[t * 3 + 1]; b[n++] = a[t * 3 + 2]; }
  g.setIndex(new T.BufferAttribute(b.slice(0, n), 1));
}
// 有骨架的裝備（雨衣、冰爪）：骨頭照名字換成登山客自己的，跟身體一起彎；自己帶貼圖。hide：穿上後看不到的身體三角形（每個三角形一個位元，hideN＝身體三角形數，對不上就不藏）
// 冰爪踩進雪裡（主控 2026-12-26）：地面是一張畫，人疊在上面，爪子插在雪裡那段要自己不畫。每隻腳一片「那隻腳當下踩的地面」，冰爪低於它的地方不畫（只有冰爪，鞋子、褲子不管）。
// 鞋底離地 lo 以內＝踩著，照地面切；抬高到 hi 之間切的高度慢慢往下降，抬起來就整個看得到（不會一格跳出來）。單位公尺（登山客座標）
const CRAM = { lo:0.004, hi:0.018, drop:0.06, ink:0.35 };
function cramMats(h, e, m, ik){
  const pl = [new T.Vector4(0, 1, 0, 1e3), new T.Vector4(0, 1, 0, 1e3)]; e.cram = [new T.Plane(new T.Vector3(0, 1, 0), 1e3), new T.Plane(new T.Vector3(0, 1, 0), 1e3)];
  const g = h.g, q = new T.Plane(), put = () => e.cram.forEach((p, i) => { q.copy(p).applyMatrix4(g.matrixWorld); pl[i].set(q.normal.x, q.normal.y, q.normal.z, q.constant); }); m.onBeforeRender = ik.onBeforeRender = put;   // 存的是登山客座標，畫的時候才換成世界座標（手繪山擺好姿勢後還會把整個人搬到畫面上的位置）
  const cut = (mt, ink) => { const old = ink ? null : mt.onBeforeCompile; mt.onBeforeCompile = sh => { if (old) old(sh); sh.uniforms.uCr = { value:pl };
    sh.vertexShader = 'varying vec3 vCr;\nvarying float vCs;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vCr = (modelMatrix * vec4(transformed, 1.0)).xyz; vCs = position.x;');
    if (ink) sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed += normalize(normal) * ' + (HK.inkW * CRAM.ink / h.rig.k).toFixed(5) + ' * (uv.x > 0.45 && uv.y > 0.56 ? 0.0 : 1.0);');   // 爪子那兩格貼圖（右下）不描邊，其他描細一點
    sh.fragmentShader = 'uniform vec4 uCr[2];\nvarying vec3 vCr;\nvarying float vCs;\n' + sh.fragmentShader.replace('void main() {', 'void main() {\n vec4 cr = vCs > 0.0 ? uCr[0] : uCr[1]; if (dot(cr.xyz, vCr) + cr.w < 0.0) discard;'); };
    mt.customProgramCacheKey = () => 'cram' + (ink ? 'I' : 'M') + h.rig.k.toFixed(4); };
  cut(m.material, false); ik.material = new T.MeshBasicMaterial({ color:new T.Color(C.ink[0], C.ink[1], C.ink[2]), side:T.BackSide, skinning:true }); cut(ik.material, true);
}
function cramTick(RG, y, gm, st){
  const e = H3.gear && Object.values(H3.gear).find(q => q && q.cram); if (!e) return; H3.g.updateMatrixWorld(true); const sc = H3.g.scale.x, A = new T.Vector3(), B = new T.Vector3(), N = new T.Vector3(), Xa = new T.Vector3();
  for (let i = 0; i < 2; i++) { const L = RG[i], F = L.ft; if (!L.foot || !F) continue;
    const an = H3.g.worldToLocal(L.foot.b.getWorldPosition(new T.Vector3())), to = L.toe ? H3.g.worldToLocal(L.toe.b.getWorldPosition(new T.Vector3())) : an.clone(), G = z => gm ? gm(-z * sc) / sc : 0;   // 登山客座標：-z 是前面
    const zm = (an.z + to.z) / 2, stp = st > 0.5, g0 = stp ? G(zm) : G(an.z), g1 = stp ? g0 : G(to.z), base = (y - H3.g.position.y) / sc;   // 階梯：那隻腳踩的那一階是平的；坡：照腳跟到腳尖的斜度
    const ha = an.y - F.ay - base - g0, ht = L.toe ? to.y - F.hb - base - g1 : ha, h = Math.max(0, Math.min(ha, ht)), dn = CRAM.drop * sm(clamp((h - CRAM.lo) / (CRAM.hi - CRAM.lo), 0, 1));
    const dz = Math.abs(an.z - to.z) > 0.02 ? an.z - to.z : 0; A.set(an.x, base + g0 - dn, an.z); B.set(an.x, base + (dz ? g1 : g0) - dn, dz ? to.z : an.z - 1);
    N.crossVectors(Xa.set(1, 0, 0), B.sub(A)).normalize(); if (N.y < 0) N.negate(); e.cram[i].setFromNormalAndCoplanarPoint(N, A); }
}
function gearSkin(h, e, m0){
  const body = h.rig.skin, bs = body.skeleton.bones, src = m0.geometry; let g = src.userData.rig;
  if (!g) { g = src.clone(); const a = src.attributes.skinIndex, ix = new Uint16Array(a.count * 4), mp = m0.skeleton.bones.map(b => Math.max(0, bs.findIndex(x => x.name === b.name)));
    for (let i = 0; i < a.count; i++) { ix[i * 4] = mp[a.getX(i)]; ix[i * 4 + 1] = mp[a.getY(i)]; ix[i * 4 + 2] = mp[a.getZ(i)]; ix[i * 4 + 3] = mp[a.getW(i)]; }
    g.setAttribute('skinIndex', new T.BufferAttribute(ix, 4)); src.userData.rig = g; }
  const mp = m0.material && m0.material.map, m = new T.SkinnedMesh(g, new T.MeshToonMaterial({ map:mp || null, vertexColors:!mp && !!g.attributes.color, gradientMap:toonGM(), skinning:true })), ik = new T.SkinnedMesh(g, inkMat(true, HK.inkW / h.rig.k));
  if (e.id === 'crampons') cramMats(h, e, m, ik);
  if (mp && !mp.userData3g) { mp.userData3g = 1; if (m0.userData.coat) shrinkTex(mp, TEXS.coat); const im = mp.image || {}; ST.texMB += (im.width || 0) * (im.height || 0) * 4 * 1.34 / 1048576; mp.generateMipmaps = true; mp.minFilter = T.LinearMipmapLinearFilter; mp.magFilter = T.LinearFilter; mp.anisotropy = 4; mp.needsUpdate = true; }
  for (const x of [m, ik]) { x.frustumCulled = false; x.bind(body.skeleton, body.bindMatrix); body.parent.add(x); x.position.copy(body.position); x.quaternion.copy(body.quaternion); x.scale.copy(body.scale); e.objs.push(x); }
  const RG = h.rig, hd = m0.userData.hide, all = RG.idxAll || body.geometry.index;
  if (hd && all && all.count === m0.userData.hideN * 3) { (RG.hides || (RG.hides = new Map())).set(e, atob(hd)); bodyFaces(RG); e.undo = () => { RG.hides.delete(e); bodyFaces(RG); e.undo = null; }; }
}
// 帽子載好後調一下形狀，臉和頭髮才看得到（鏡頭是從斜上方往下看頭，帽簷垂多低就遮多少）。身體和帽子檔都不動。
// 一、正前方往上掀（像往後戴）：越前面掀越多。up：帽簷最前面掀幾公尺（模型座標）；z0：從哪裡開始掀；z1：帽簷最前面；band：頭燈最多照這裡掀（0.25 會碰到帽簷）；x0、x1：離正中間多遠開始收、收到不掀
// 二、圓邊帽的帽簷（BRIM）：兩側原本垂到眼睛下面，側面看不到眼睛、鬢角、耳朵。side、back：兩側、後面的帽簷邊往上抬幾公尺；pull：帽簷往內收幾成。cz、rx、rz：帽身的中心和半徑，帽身不動；w：帽身外到帽簷邊是幾倍半徑
const HATUP = { up:{ hat_old:0.036, hat_wind:0.03, hat_wool:0.015 }, z0:0.12, z1:0.33, band:0.28, x0:0.08, x1:0.2 };
const BRIM = { hat_old:{ side:0.04, back:0.018, pull:0.15, cz:0.1, rx:0.134, rz:0.15, w:0.5 } };
function hatPut(hat, lamp, x, y, z, v){   // 原本在 (x, y, z) 的點搬到哪裡
  const t = Math.max(0, (lamp ? Math.min(z, HATUP.band) : z) - HATUP.z0) / (HATUP.z1 - HATUP.z0), B = lamp ? null : BRIM[hat]; y += (HATUP.up[hat] || 0) * t * t * (1 - sm(clamp((Math.abs(x) - HATUP.x0) / (HATUP.x1 - HATUP.x0), 0, 1)));
  if (B) { const dx = x / B.rx, dz = (z - B.cz) / B.rz, d = Math.hypot(dx, dz), o = Math.max(0, d - 1);
    if (o > 0) { const c = dz / d, k = 1 - B.pull * o / d; y += o / B.w * lerp(B.side, c > 0 ? 0 : B.back, c * c); x *= k; z = B.cz + (z - B.cz) * k; } }
  return v.set(x, y, z);
}
function hatGeo(m, hat, lamp){   // 調好的網格（法線跟著轉），每個檔只算一次
  const u = m.geometry.userData; if (u.up) return u.up; const g = u.up = m.geometry.clone(), P = g.attributes.position, N = g.attributes.normal, e = 1e-3, V = () => new T.Vector3(), p = V(), n = V(), q = V(), a = V(), b = V(), c = V(), f = V();
  for (let i = 0; i < P.count; i++) { p.fromBufferAttribute(P, i); hatPut(hat, lamp, p.x, p.y, p.z, q);
    if (N) { n.fromBufferAttribute(N, i); a.set(Math.abs(n.x) < 0.9 ? 1 : 0, Math.abs(n.x) < 0.9 ? 0 : 1, 0).cross(n).normalize(); b.crossVectors(n, a); for (const t of [a, b]) { hatPut(hat, lamp, p.x + t.x * e, p.y + t.y * e, p.z + t.z * e, f); t.copy(f.sub(q)); } c.crossVectors(a, b).normalize(); N.setXYZ(i, c.x, c.y, c.z); }
    P.setXYZ(i, q.x, q.y, q.z); }
  return g;
}
function gearAttach(h, e, src){
  const RG = h.rig, body = RG.skin, ms = []; if (!body) return; src.updateMatrixWorld(true); src.traverse(o => { if (o.isSkinnedMesh) gearSkin(h, e, o); else if (o.isMesh) ms.push(o); });
  if (e.fit && ms.some(m => m.name === e.fit)) for (let i = ms.length; i--;) if (ms[i].name !== e.fit) ms.splice(i, 1);
  // 有畫貼圖的裝備（每塊都有 uv、atlasId 跟身體的一樣）：用身體那張貼圖畫，不多一張貼圖；其他照舊用頂點色
  const tex = !!RG.atlasId && body.material.map && ms.length > 0 && ms.every(m => m.userData.atlasId === RG.atlasId && m.geometry.attributes.uv) ? body.material.map : ownMap(ms);
  if (e.slot === 'hat' && ms.length) { RG.hatOff = true; bodyFaces(RG); }
  h.g.updateMatrixWorld(true);   // 裝備是載好才掛的，可能剛好在兩格中間：身體和骨架的位置先一起更新，不然會差 2～4 公分，帽子掛歪頭髮就露出來
  const toBody = new T.Matrix4().copy(body.matrixWorld).invert().multiply(RG.root.matrixWorld), parts = [], poles = [];
  for (const m0 of ms) {
    if (m0.name === 'Strap') { e.strapSrc = m0; continue; }   // 腕帶：strapTick 套到手腕上
    if (/^Pole/.test(m0.name)) { m0.geometry.computeBoundingBox(); e.len = -m0.geometry.boundingBox.min.y; poles.push(m0); continue; }
    const bn = Object.keys(RG.bones).find(n => m0.name === n || m0.name.indexOf(n + '_') === 0 || m0.name.indexOf(n + '.') === 0), b = bn && RG.bones[bn], k = b ? body.skeleton.bones.indexOf(b) : -1; if (k < 0) continue;
    const up = e.slot === 'hat' ? hatGeo(m0, e.id) : e.slot === 'lamp' ? hatGeo(m0, e.fit.replace('Head_', ''), true) : m0.geometry, M = toBody.clone().multiply(m0.matrixWorld), bt = e.slot === 'pack' && bn === 'Bag' ? bottleSplit(m0) : null;   // 背包：水壺分出來（喝水時拿到手上）
    if (bt) { parts.push({ g:bt.rest, M, k }, { g:bt.body, M, k:body.skeleton.bones.length }); if (bt.cap) parts.push({ g:bt.cap, M, k:body.skeleton.bones.length + 2 }); e.bottle = { k, M, g:bt.bottle, isB:bt.isB }; } else parts.push({ g:up, M, k, see:/_see$/.test(m0.name) });
    if (e.slot === 'lamp') { up.computeBoundingBox(); const bb = up.boundingBox, c = new T.Vector3((bb.min.x + bb.max.x) / 2, (bb.min.y + bb.max.y) / 2, bb.max.z).applyMatrix4(m0.matrixWorld); e.lampAt = { b, p:c.applyMatrix4(new T.Matrix4().copy(RG.rest.get(b)).invert()) }; }
  }
  const mk1 = (list, skel, bm) => { const m = new T.SkinnedMesh(mergeGear(list), new T.MeshToonMaterial(tex ? { map:tex, gradientMap:toonGM(), skinning:true } : { vertexColors:true, gradientMap:toonGM(), skinning:true })), ik = new T.SkinnedMesh(m.geometry, inkMat(true, HK.inkW / RG.k));
    if (e.bottle && skel !== body.skeleton) botInk(ik.material, body.skeleton.bones.length);
    for (const x of [m, ik]) { x.frustumCulled = false; x.bind(skel, bm); } return [m, ik]; };
  if (e.bottle) parts.forEach(p => { if (p.see) p.k = body.skeleton.bones.length + 1; });   // Bag_see：網袋裡「看得到水壺」那層，水壺拿走時收起來
  const skP = e.bottle ? bottleSkel(body, e) : body.skeleton;
  if (parts.length) mk1(parts, skP, body.bindMatrix).forEach(x => { if (e.bottle && !e.bottle.mesh) e.bottle.mesh = x; body.parent.add(x); x.position.copy(body.position); x.quaternion.copy(body.quaternion); x.scale.copy(body.scale); e.objs.push(x); });
  if (poles.length) {
    const bs = [new T.Bone(), new T.Bone()]; bs.forEach(b => RG.root.add(b)); RG.root.updateMatrixWorld(true);
    const holder = new T.Object3D(); RG.root.add(holder); holder.updateMatrixWorld(true); const B0 = holder.matrixWorld.clone(), Bi = B0.clone().invert();
    const sk = new T.Skeleton(bs, [Bi.clone(), Bi.clone()]), I = new T.Matrix4();
    mk1([{ g:poles[0].geometry, M:I, k:0 }, { g:poles[0].geometry, M:I, k:1 }], sk, B0).forEach(x => { holder.add(x); e.objs.push(x); });
    e.poles = bs; e.objs.push(holder, ...bs);
  }
}
// 水壺（瓶身、瓶蓋那兩根骨頭 nb、nb＋2）的描邊只畫 BOTINK 成（主控 2026-12-26：水瓶描邊有黑色尖刺，是瓶子的面角度不連續、描邊沿法線推出去裂開）
const BOTINK = 0.3;
function botInk(m, nb){
  const old = m.onBeforeCompile, key = m.customProgramCacheKey;
  m.onBeforeCompile = function(sh){ old.call(this, sh); sh.vertexShader = sh.vertexShader.replace('transformed += normalize(normal) * ', 'transformed += normalize(normal) * (abs(skinIndex.x - ' + nb.toFixed(1) + ') < 0.5 || abs(skinIndex.x - ' + (nb + 2).toFixed(1) + ') < 0.5 ? ' + BOTINK.toFixed(2) + ' : 1.0) * '); };
  m.customProgramCacheKey = function(){ return key.call(this) + 'B' + nb; };
}
// 把幾個零件合成一塊：位置照 M 換、每個點整個給第 k 根骨頭
function mergeGear(list){
  let nv = 0, ni = 0; for (const p of list) { nv += p.g.attributes.position.count; ni += p.g.index ? p.g.index.count : p.g.attributes.position.count; }
  const hasUV = list.every(p => p.g.attributes.uv), UV = hasUV ? new Float32Array(nv * 2) : null;   // 每塊都有 uv 才一起合（畫貼圖的裝備）
  const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), C = new Float32Array(nv * 4), SI = new Uint16Array(nv * 4), SW = new Float32Array(nv * 4), ID = new Uint32Array(ni), v = new T.Vector3(), nm = new T.Matrix3();
  let o = 0, oi = 0;
  for (const p of list) {
    const g = p.g, pa = g.attributes.position, na = g.attributes.normal, ca = g.attributes.color, n = pa.count, cs = ca && ca.normalized ? (ca.array instanceof Uint16Array ? 1 / 65535 : ca.array instanceof Uint8Array ? 1 / 255 : 1) : 1; nm.getNormalMatrix(p.M);   // 顏色存成整數時換回 0～1
    for (let i = 0; i < n; i++) {
      v.set(pa.getX(i), pa.getY(i), pa.getZ(i)).applyMatrix4(p.M); P.set([v.x, v.y, v.z], (o + i) * 3);
      if (na) { v.set(na.getX(i), na.getY(i), na.getZ(i)).applyMatrix3(nm).normalize(); N.set([v.x, v.y, v.z], (o + i) * 3); }
      C.set(ca ? [ca.getX(i) * cs, ca.getY(i) * cs, ca.getZ(i) * cs, ca.itemSize > 3 ? ca.getW(i) * cs : 1] : [1, 1, 1, 1], (o + i) * 4); SI[(o + i) * 4] = p.k; SW[(o + i) * 4] = 1;
      if (UV) { UV[(o + i) * 2] = p.g.attributes.uv.getX(i); UV[(o + i) * 2 + 1] = p.g.attributes.uv.getY(i); }
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) ID[oi + i] = g.index.getX(i) + o; else for (let i = 0; i < n; i++) ID[oi + i] = o + i;
    o += n; oi += g.index ? g.index.count : n;
  }
  const G2 = new T.BufferGeometry(); G2.setAttribute('position', new T.BufferAttribute(P, 3)); G2.setAttribute('normal', new T.BufferAttribute(N, 3)); G2.setAttribute('color', new T.BufferAttribute(C, 4)); if (UV) G2.setAttribute('uv', new T.BufferAttribute(UV, 2));
  G2.setAttribute('skinIndex', new T.BufferAttribute(SI, 4)); G2.setAttribute('skinWeight', new T.BufferAttribute(SW, 4)); G2.setIndex(new T.BufferAttribute(ID, 1)); return G2;
}
// 頭燈的燈在畫面上哪裡（給夜晚頭燈光團用）：{ x, y }（3D 畫布的 CSS 像素），沒戴就 null
F3.lamp = function(){
  const e = H3 && H3.gear && H3.gear.lamp; if (!e || !e.lampAt || !cam || !cv3) return null;
  const v = e.lampAt.p.clone(); e.lampAt.b.updateWorldMatrix(true, false); e.lampAt.b.localToWorld(v).project(cam); return { x:(v.x + 1) / 2 * cv3.clientWidth, y:(1 - v.y) / 2 * cv3.clientHeight };
};
// ───────── 登山杖：右手的杖跟左腳一起著地、左手的跟右腳（斜對角），著地時杖尖釘在地上不動（身體往前走，杖尖在身上就往後退），離地後往前擺到下一次著地。
// env[2]：離地後、落地前多久手臂的權重慢慢換（擺動的幾成）。杖尖怎麼走看 TIPP。手握在杖的握把上：手臂用兩節反算讓手到「杖尖往手那邊一根杖長」的地方，手腕轉到拳頭握著杖，手指彎起來握住。爬階梯杖尖踩在比較低的那隻腳的高度
const POLE = { wearN:0.015, wearS:25, wearIn:0.015, phS:0.12, psS:0.4, liftS:0.02, slideVS:0.006, spr:16, step:0.35, backD:0.25, back:[0.33,0.24,0.08,0.25], nearE:85, nearF:100, nearP:98, nearB:0.05, hcap:0.2, slide:0.022, slideS:0.05, slideV:0.003, trd:[0.03, 0.04], reach:0.97, env:[0.8, 24, 0.2], ps:0.5, dnFwd:0.05, outU:0.16, lift:0.06, out:0.11, fwd:0.12, curl:[0.95, 1.2, 0.9], thumb:[0.35, 0.35, 0.25], relax:[0.12, 0.2, 0.15], relaxT:[0.05, 0.08, 0.08], bottle:[0.55, 0.75, 0.6], bottleT:[0.3, 0.4, 0.35], wrap:[0.5, 0.75, 0.7], bwrap:[0.3, 0.45, 0.45], bOut:0.02,
  standMv:0.5, arm:{ fD:0.55, eFD:0.9, fU:0.44, eFU:0.82, bD:-0.08, fS:0.9, eFS:0.85, f:0.42, b:-0.22, eF:1.15, eB:0.75, idle:[0.15, 1.3], x:0.02, pe:[0.25, -0.4, 0.9] } };   // arm（第 7 輪，主控 2026-12-24）：手照肩膀、手肘的角度放（弧度，往前為正）：杖插地時上臂往前 f、手肘彎 eF，杖著地這段身體往前走、手跟著往後到腰側（b、eB），離地後再往前擺；站著用 idle；pe：手肘往哪邊彎（往後下、貼近身體）   // 杖長（握把中心到杖尖）照登山杖模型量
function gripSetup(RG){
  for (let i = 0; i < 2; i++) { const B = RG[i]; if (!B.hand || !B.arm || !B.fore) continue;
    B.handR = mk0(B.hand); const ch = B.hand.children.filter(c => c.isBone).map(c => { const a = [c]; while (a.length < 3) { const n = a[a.length - 1].children.find(x => x.isBone); if (!n) break; a.push(n); } return a.map(mk0); });
    if (ch.length < 4) continue; ch.sort((a, b) => a[0].p.distanceTo(B.handR.p) - b[0].p.distanceTo(B.handR.p)); const th = ch.shift(); ch.sort((a, b) => a[0].p.z - b[0].p.z);   // 離手腕最近的是大拇指；其他照前到後：食指…小指
    const n = new T.Vector3(-Math.sign(B.handR.p.x), 0, 0), mid = ch[1][0].p, fd = mid.clone().sub(B.handR.p).normalize(), ax = new T.Vector3().crossVectors(fd, n).normalize();
    const gc = ch.reduce((v, f) => v.add((f[1] || f[0]).p), new T.Vector3()).multiplyScalar(1 / ch.length).addScaledVector(n, 0.015);
    B.grip = { off:gc.sub(B.handR.p), kax:ch[ch.length - 1][0].p.clone().sub(ch[0][0].p).normalize(), fd, digits:[] };
    { const sxh = Math.sign(B.handR.p.x) || (i ? 1 : -1), r0 = ch[0][0].p.clone().sub(ch[ch.length - 1][0].p); r0.addScaledVector(fd, -r0.dot(fd)).normalize(); B.grip.F0 = fd.clone(); B.grip.r0 = r0; B.grip.pl0 = sxh < 0 ? new T.Vector3().crossVectors(fd, r0) : new T.Vector3().crossVectors(r0, fd); B.grip.M0t = new T.Matrix4().makeBasis(fd, r0, B.grip.pl0).transpose(); B.grip.fa0 = B.handR.p.clone().sub(B.fore.p).normalize(); }   // 手站好時：手指方向（手腕→中指根）、橈側（小指根→食指根）、手心那面（跟人體檢查同一個定義）
    const add = (f, ang, ar, ab, tw) => f.forEach((r, j) => B.grip.digits.push({ r, ax:ax.clone().applyQuaternion(r.q.clone().invert()), a:ang[j] || 0, ar:ar[j] || 0, ab:ab[j] || 0, tw }));
    ch.forEach(f => add(f, POLE.curl, POLE.relax, POLE.bottle, null));
    // 大拇指：除了跟四指一樣彎，還繞杖的方向（kax）往四指那邊包過去；往哪邊轉照「轉了之後指尖離杖比較近」決定
    const kx = B.grip.kax, tr = th[0].p, tt = th[th.length - 1].p, dl = q => { const w = q.clone().sub(gc.clone().add(B.handR.p)); return w.addScaledVector(kx, -w.dot(kx)).length(); };
    const rot = sg => tt.clone().sub(tr).applyAxisAngle(kx, sg * 0.4).add(tr), sg = dl(rot(1)) < dl(rot(-1)) ? 1 : -1, wax = kx.clone().multiplyScalar(sg);
    th.forEach((r, j) => B.grip.digits.push({ r, ax:ax.clone().applyQuaternion(r.q.clone().invert()), a:POLE.thumb[j] || 0, ar:POLE.relaxT[j] || 0, ab:POLE.bottleT[j] || 0,
      tw:{ ax:wax.clone().applyQuaternion(r.q.clone().invert()), a:POLE.wrap[j] || 0, ab:POLE.bwrap[j] || 0 } }));
    gripWrap(B, ch, th, ax, kx, i ? RG[0].grip && RG[0].grip.thP : null, RG.skin);
    B.L1 = B.arm.p.distanceTo(B.fore.p); B.L2 = B.fore.p.distanceTo(B.handR.p); }
}
// 手指真的繞過握把（主控 2026-12-25）：握把是圓柱（半徑 STRAP.rg，方向＝指節線 kax），貼在手掌指根那一排（指根往手心那邊 rg＋WRAP.th）。
// 每根手指三節都算成繞著圓柱的弦（關節、指尖離杖軸都是 rg＋WRAP.th，指腹貼在握把上）；大拇指從另一邊繞過去 WRAP.thA 度，指尖貼在握把上。左右手同一套算法（對稱）。
// 握把對手是固定的，只在一開始算一次（站好時的座標），之後跟以前一樣用 handCurl 每格擺
const WRAP = { in:[0, 0, 0, 0.001], th:0.0060, thA:95, tip:0.85, reg:0.02, bone:0.0243, arc:150 };   // th：手指半個厚度；bone：手指骨頭（中心線）離杖軸至少多遠；arc：四指從指根繞到指尖至少幾度；in：食、中、無名、小指各比握把最粗的地方多繞緊幾公尺（握把在小指那裡比較細，小指又最短，照最粗的繞只有 134 度，杖稍微斜就握不滿）；thA：大拇指往另一邊繞幾度；tip：指尖那節是中節的幾成長；reg：角度別太大的權重
function chainPts(rs, Q0, ang, axs){   // rs：每節站好時的位置（最後一個是指尖）；Q0：整條先轉多少（繞第一節）；ang[j]、axs[j]：第 j 節照站好時的軸轉多少
  const M = Q0.clone(), P = [rs[0].clone()];
  for (let j = 0; j < rs.length - 1; j++) { if (j < ang.length) M.multiply(new T.Quaternion().setFromAxisAngle(axs[j], ang[j])); P.push(P[j].clone().add(rs[j + 1].clone().sub(rs[j]).applyQuaternion(M))); }
  return P;
}
function cdMin(x, cost, box){ let best = cost(x); for (let st = 0.2; st > 0.002; st /= 2) for (let k = 0; k < 6; k++) { let imp = false; for (let j = 0; j < x.length; j++) for (const sg of [1, -1]) { const y = x.slice(); y[j] = clamp(y[j] + sg * st, box[j][0], box[j][1]); const c = cost(y); if (c < best - 1e-12) { best = c; x = y; imp = true; } } if (!imp) break; } return x; }
function gripWrap(B, ch, th, ax, kx, mir, skm){   // mir：另一隻手大拇指擺好的位置（左右鏡射後當目標，兩手對稱；模型右手大拇指的骨頭跟左手不對稱）
  const gp = B.grip, R = STRAP.rg, rho = R + WRAP.th, hp = B.handR.p, fd = gp.fd, I = new T.Quaternion();
  const pn = new T.Vector3().crossVectors(ax, fd); pn.addScaledVector(kx, -pn.dot(kx)).normalize();   // 手指彎過去那邊（手心）
  const m = ch.reduce((v, f) => v.add(f[0].p), new T.Vector3()).multiplyScalar(1 / ch.length), C = m.clone();   // 杖軸通過的點：指根往手心推「握把半徑＋手指平均厚度」（下面量完厚度再推）
  const rd = q => { const w = q.clone().sub(C); return w.addScaledVector(kx, -w.dot(kx)).length(); };
  const tipOf = f => {   // 指尖＝網格上這節手指的點，順著手指方向最遠那三成的中心，推到最遠的長度（沒有網格就照中節長度推）
    const a = f[f.length - 1], pv = a.p.clone().sub(f[f.length - 2].p).normalize(), sk = skm && skm.skeleton, id = sk ? sk.bones.indexOf(a.b) : -1;
    if (id >= 0) { const pa = skm.geometry.attributes.position, si = skm.geometry.attributes.skinIndex, sw = skm.geometry.attributes.skinWeight, L = [], v = new T.Vector3(); let bd = 0;
      for (let q = 0; q < pa.count; q++) { let best = -1, bw = -1; for (let j = 0; j < 4; j++) { const w = sw.array[q * 4 + j]; if (w > bw) { bw = w; best = si.array[q * 4 + j]; } } if (best !== id) continue; v.fromBufferAttribute(pa, q); skm.boneTransform(q, v); const h = H3.g.worldToLocal(skm.localToWorld(v.clone())).sub(a.p), t = h.dot(pv); L.push([t, h]); bd = Math.max(bd, t); }
      const far = L.filter(x => x[0] > bd * 0.7); if (far.length) return far.reduce((c, x) => c.add(x[1]), new T.Vector3()).multiplyScalar(1 / far.length).setLength(bd).add(a.p); }
    return a.p.clone().add(a.p.clone().sub(f[f.length - 2].p).multiplyScalar(WRAP.tip)); };
  const rsOf = f => { const r = f.map(b => b.p.clone()); r.push(tipOf(f)); return r; };
  const thOf = f => {   // 這根手指手心那面有多厚：網格上每節的點離骨頭線往手心那邊最遠多少（模型左右手手指粗細不一樣，以前全部用同一個 6 公釐，右手指陷進握把）
    const sk = skm && skm.skeleton; if (!sk) return WRAP.th; const pa = skm.geometry.attributes.position, si = skm.geometry.attributes.skinIndex, sw = skm.geometry.attributes.skinWeight, rs = rsOf(f), ids = f.map(b => sk.bones.indexOf(b.b)), v = new T.Vector3(); let t = 0;
    for (let q = 0; q < pa.count; q++) { let best = -1, bw = -1; for (let j = 0; j < 4; j++) { const w = sw.array[q * 4 + j]; if (w > bw) { bw = w; best = si.array[q * 4 + j]; } } const j = ids.indexOf(best); if (j < 0) continue;
      v.fromBufferAttribute(pa, q); skm.boneTransform(q, v); const h = H3.g.worldToLocal(skm.localToWorld(v.clone())).sub(rs[j]), d = rs[j + 1].clone().sub(rs[j]).normalize(), u = pn.clone().addScaledVector(d, -pn.dot(d)).normalize(); t = Math.max(t, h.addScaledVector(d, -h.dot(d)).dot(u)); }
    return t > 0 ? t : WRAP.th; };
  const thF = ch.map(f => thOf(f)); C.addScaledVector(pn, R + thF.reduce((a, b) => a + b, 0) / thF.length);
  const ang = (a, b) => { const x = a.clone().sub(C), y = b.clone().sub(C); x.addScaledVector(kx, -x.dot(kx)); y.addScaledVector(kx, -y.dot(kx)); return Math.atan2(new T.Vector3().crossVectors(x, y).dot(kx), x.dot(y)); };
  let ws = 0; gp.wrapA = [];
  const segIn = (P, b = WRAP.bone) => { let c = 0; for (let j = 0; j + 1 < P.length; j++) for (let k = 0; k <= 4; k++) c += Math.max(0, b - rd(P[j].clone().lerp(P[j + 1], k / 4))) ** 2; return c; };   // 骨頭進到握把裡多少（b：骨頭離杖軸至少多遠）
  const arcOf = P => { let a = 0; for (let j = 0; j + 1 < P.length; j++) a += ang(P[j], P[j + 1]); return Math.abs(a) * 180 / Math.PI; };
  ch.forEach((f, fi) => { const rs = rsOf(f), axs = f.map(() => ax), n = f.length, rf = R + thF[fi] - WRAP.in[fi]; const cost = x => { const P = chainPts(rs, I, x, axs); let c = 0; for (let j = 1; j < P.length; j++) c += (rd(P[j]) - rf) ** 2; c += 1000 * segIn(P, rf - WRAP.th * 0.5) + 1e-5 * Math.max(0, WRAP.arc * rho / rf - arcOf(P)) ** 2; return c + WRAP.reg * 1e-4 * x.reduce((s, v) => s + v * v, 0); };   // 骨頭離杖軸至少「這根手指的厚度」少一點，弧度照同樣的長度換算
    let x = null, bc = Infinity; for (const s0 of [0.3, 0.8, 1.3]) { const z = cdMin(new Array(n).fill(s0), cost, new Array(n).fill([0, 1.7])), c = cost(z); if (c < bc) { bc = c; x = z; } } const P = chainPts(rs, I, x, axs);   // 從三個起點各找一次，取最好的
    ws += ang(P[0], P[P.length - 1]);
    gp.digits.filter(d => f.includes(d.r)).forEach((d, j) => { d.a = x[j]; d.fi = fi; d.n = n; }); gp.wrapA.push(x); });
  ws = Math.sign(ws) || 1;
  // 大拇指：整條先繞杖軸方向轉 t0（往四指的另一邊包），再三節各彎；指尖、中間關節貼著握把，指尖繞到手掌另一邊 thA 度
  const rs = rsOf(th), n = th.length, axs = th.map(() => ax), palm = ch[0][0].p.clone().add(ch[ch.length - 1][0].p).multiplyScalar(0.25).addScaledVector(hp, 0.5), tgt = -ws * WRAP.thA * Math.PI / 180;
  const qOf = x => new T.Quaternion().setFromAxisAngle(ax, x[1]).multiply(new T.Quaternion().setFromAxisAngle(kx, x[0]));   // 跟 handCurl 同一個順序（先繞杖、再彎）
  const mt = mir && mir.map(q => new T.Vector3(-q.x, q.y, q.z)), cost = x => { const P = chainPts(rs, qOf(x), [0].concat(x.slice(2)), axs); let c = 0; if (mt) for (let j = 1; j < P.length; j++) c += 0.3 * P[j].distanceToSquared(mt[j]); for (let j = 2; j < P.length; j++) c += (rd(P[j]) - rho) ** 2; c += 50 * segIn(P.slice(1)) + 4e-4 * (ang(palm, P[P.length - 1]) - tgt) ** 2; return c + WRAP.reg * 1e-4 * x.reduce((s, v) => s + v * v, 0); };
  const bxs = [], bb = [[-2, 2], [-1.2, 1.2]].concat(new Array(n - 1).fill([-0.3, 1.6])); for (let t0 = -2; t0 <= 2; t0 += 0.25) for (let c0 = -1.2; c0 <= 1.2; c0 += 0.2) for (const ip of [0.2, 0.7]) { const y = [t0, c0].concat(new Array(n - 1).fill(ip)); bxs.push([cost(y), y]); }
  bxs.sort((p, q) => p[0] - q[0]); let x = null, bc = Infinity; for (const [, y] of bxs.slice(0, 8)) { const z = cdMin(y, cost, bb), c = cost(z); if (c < bc) { bc = c; x = z; } }   // 從最好的幾個起點各找一次（只找一個會卡在半路，左右手不一樣）
  const td = gp.digits.filter(d => th.includes(d.r)); td.forEach((d, j) => { d.a = j ? x[j + 1] : x[1]; const o = d.tw, ka = kx.clone().applyQuaternion(d.r.q.clone().invert()), sg = o && o.ax.dot(ka) < 0 ? -1 : 1; d.tw = { ax:ka, a:j ? 0 : x[0], ab:o ? o.ab * sg : 0 }; });   // 握水壺的轉法照舊（換成同一根軸）
  gp.thX = x; gp.thP = chainPts(rs, qOf(x), [0].concat(x.slice(2)), axs); gp.off = C.clone().sub(hp); gp.ana = true;
}
// 杖穿過拳頭的中心：手指彎好後，用網格上手指那些點的中心當握的地方（照骨頭估的會偏到拳頭外面 9 公分，手變成握在杖旁邊）。只算一次，換成手站好時的方向存起來
function gripFix(RG){
  const sk = RG.skin; if (!sk || !sk.geometry || !sk.skeleton) return; RG.root.updateMatrixWorld(true);
  const bn = sk.skeleton.bones, si = sk.geometry.attributes.skinIndex, sw = sk.geometry.attributes.skinWeight, pos = sk.geometry.attributes.position, gi = H3.g.getWorldQuaternion(new T.Quaternion()).invert(), v = new T.Vector3();
  for (let i = 0; i < 2; i++) { const B = RG[i], gp = B.grip; if (!gp) continue; const fb = new Set(); gp.digits.forEach(d => fb.add(d.r.b)); B.hand.children.filter(c => c.isBone).forEach(c => fb.delete(c));   // 只算手指第二節以後（每根手指第一節，含大拇指根，都不算：那幾節在手掌裡）
    const c = new T.Vector3(); let n = 0;
    for (let q = 0; q < si.count; q++) { let best = -1, bw = 0; for (let j = 0; j < 4; j++) { const w = sw.array[q * 4 + j]; if (w > bw) { bw = w; best = si.array[q * 4 + j]; } } if (!fb.has(bn[best])) continue; v.fromBufferAttribute(pos, q); sk.boneTransform(q, v); v.applyMatrix4(sk.matrixWorld); c.add(v); n++; }
    if (n < 8 || gp.ana) continue; c.multiplyScalar(1 / n);
    const cg = H3.g.worldToLocal(c), hg = H3.g.worldToLocal(B.hand.getWorldPosition(new T.Vector3())), Qc = B.hand.getWorldQuaternion(new T.Quaternion()).premultiply(gi);
    gp.off = cg.sub(hg).applyQuaternion(Qc.invert()).applyQuaternion(B.handR.q); }
  RG.gripFixed = true;
}
// 手指：p＝握杖幾成（0＝放鬆、四指微彎），b＝握水壺幾成（比握杖張開一點，包住比較粗的水壺）
// 杖在手掌裡歪了（手腕轉到底還差一點，例如上石階）：大拇指的根部跟著杖轉同樣的角度，照樣橫著扣住，不會往上貼著握把（gear-packs 2026-12-25 量到）
const TILT = { max:30, fd:[1.7, 0.8, -0.3, -1.7], fb:[1.7, 0.8, -0.3, -2.3], pn:[-0.8, -0.3, 0, 0.8], cap:[28, 14, 12, 38] };   // 杖跟手的握把方向差超過這麼多度就不跟（杖不在手上）。fd、fb、pn：杖下端往指尖、往指根、往手心每斜一度，食、中、無名、小指三節合起來多彎幾度（杖一斜，有的手指會握不滿、有的會陷進握把，照斜的方向補回來）；cap：每根最多補幾度（小指最短、杖一斜最先握不滿，要補得多）
function gripTilt(RG){
  const e = H3.gear && H3.gear.pole; if (!e || !e.poles || !RG) return; const gq = H3.g.getWorldQuaternion(new T.Quaternion()), gi = gq.clone().invert();
  for (let i = 0; i < 2; i++) { const B = RG[i], g = B && B.grip, pl = e.poles[i]; if (!g || !pl || !B.handR || !B.hand) continue; const rt = g.digits.filter(d => d.r.b.parent === B.hand && d.tw);   // 只轉大拇指（四指跟著轉會張開太多：食指張開 -31°）
    for (const d of rt) { if (d.q0) d.r.b.quaternion.copy(d.q0); else d.q0 = d.r.b.quaternion.clone(); } const fg = g.digits.filter(d => d.fi != null); for (const d of fg) { if (d.q0) d.r.b.quaternion.copy(d.q0); else d.q0 = d.r.b.quaternion.clone(); } B.tilt = 0; B.tu = [0, 0]; if (RG.bottleHand === i || B.free) continue;
    const pq = B.hand.getWorldQuaternion(new T.Quaternion()), kW = g.kax.clone().applyQuaternion(gi.clone().multiply(pq).multiply(B.handR.q.clone().invert())), pd = new T.Vector3(0, -1, 0).applyQuaternion(pl.getWorldQuaternion(new T.Quaternion())).applyQuaternion(gi);
    const an = Math.acos(clamp(kW.dot(pd), -1, 1)) * 180 / Math.PI; if (!(an > 0.01) || an > TILT.max) continue; B.tilt = an;
    const hW = v => v.clone().applyQuaternion(gi.clone().multiply(pq).multiply(B.handR.q.clone().invert())), dw = pd.clone().sub(kW), D9 = 180 / Math.PI; B.tu = [dw.dot(hW(g.F0)) * D9, dw.dot(hW(g.pl0)) * D9]; for (const d of fg) d.r.b.quaternion.multiply(new T.Quaternion().setFromAxisAngle(d.ax, clamp((B.tu[0] > 0 ? TILT.fd : TILT.fb)[d.fi] * B.tu[0] + TILT.pn[d.fi] * B.tu[1], -TILT.cap[d.fi], TILT.cap[d.fi]) / d.n / D9));
    const Rw = gq.clone().multiply(new T.Quaternion().setFromUnitVectors(kW, pd)).multiply(gi), L = pq.clone().invert().multiply(Rw).multiply(pq);
    for (const d of rt) d.r.b.quaternion.premultiply(L); }
}
function curl(RG, on){ for (let i = 0; i < 2; i++) handCurl(RG, i, on ? 1 : 0, 0); }
function handCurl(RG, i, p, bs){   // bs：包著水壺幾成，一個數字或每根手指各一個 [食, 中, 無名, 小, 大拇指]

  const g = RG[i] && RG[i].grip; if (!g) return;
  for (const d of g.digits) { d.q0 = null; const b = Array.isArray(bs) ? bs[d.fi == null ? 4 : d.fi] : bs, a = (d.ar + (d.a - d.ar) * p) * (1 - b) + d.ab * b; d.r.b.quaternion.copy(d.r.r).multiply(AQ.b.setFromAxisAngle(d.ax, a));
    if (d.tw) { const t = d.tw.a * p * (1 - b) + d.tw.ab * b; if (t) d.r.b.quaternion.multiply(AQ.b.setFromAxisAngle(d.tw.ax, t)); } }
}
// 握杖的手怎麼擺（主控 2026-12-25：手腕從前臂的自然方向出發）：手先順著前臂、大拇指朝手肘彎的那邊（前臂中立），再照三個量轉——前臂旋前 p、手腕往拇指／小指側偏 dv、手腕屈伸 fl（定義跟人體檢查一樣）。
// 三個量都夾在握杖舒服的範圍（HAND），在範圍裡找讓拳頭的指節線最對著杖的那組；對不準的部分是杖在虎口裡轉。每格從上一格的解接著找（不會一格翻過去）
const HAND = { mx:100, br:26, p:[-15, 55], fl:[-35, 10], dv:[-27, 9], dvU:[-29, 14], sw:[-50, 50], c:[25, -15, -5, 0], wc:0.02, wk:0.3, wo:4e5, kv:0.8 };   // 度：p 旋前（拿杖舒服 -20～60）、fl 屈伸（-40～15）、dv 橈偏（-20～10），dvU：上下坡放寬到（照坡度混，人的極限 -30～20）；sw：手肘繞「肩膀→手腕」那條線再轉幾度，最多往裡多少看手臂離衣服多遠（armRoom）；c：沒差時偏好的那組；wc：偏好多重；wk：跟上一格差多少的重；br：前臂快轉到底時先慢下來（每秒靠近剩下的幾倍），不硬停；wo：手腕離衣服不夠算多重
function handFrame(gp, u, eb, med, sx, p, fl, dv){
  const D = Math.PI / 180, rr = eb.clone().multiplyScalar(Math.cos(p * D)).addScaledVector(med, Math.sin(p * D)), pn = sx < 0 ? new T.Vector3().crossVectors(u, rr) : new T.Vector3().crossVectors(rr, u);
  const F1 = u.clone().multiplyScalar(Math.cos(dv * D)).addScaledVector(rr, Math.sin(dv * D)), r1 = rr.clone().multiplyScalar(Math.cos(dv * D)).addScaledVector(u, -Math.sin(dv * D));
  const F2 = F1.clone().multiplyScalar(Math.cos(fl * D)).addScaledVector(pn, Math.sin(fl * D)), p2 = pn.clone().multiplyScalar(Math.cos(fl * D)).addScaledVector(F1, -Math.sin(fl * D));
  return new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(F2, r1, p2).multiply(gp.M0t));
}
const unW = l => { const g = l.G.clone(); g.x -= l.w || 0; return g; };   // 握的地方扣掉為了離開衣服往外的那段（接著擺時不會又加一次）
function handSolve(B, gp, A, eOf, W, pd, sx, G){   // eOf(sw)：手肘繞肩膀→手腕那條線轉 sw 度時在哪
  const H = HAND, sw = [HAND.sw[0], B.swM == null ? HAND.sw[1] : B.swM], dvR = H.dv.map((q, j) => lerp(q, H.dvU[j], B.slW || 0)), prev = B.hs, pred = prev && B.hs1 ? prev.map((q, j) => q + (q - B.hs1[j]) * H.kv) : prev, D = Math.PI / 180, mem = new Map(), fr = sw => { let g = mem.get(sw); if (g) return g; const E = eOf(sw), u = W.clone().sub(E).normalize(), a = E.clone().sub(A).normalize(), eb = a.clone().negate(); eb.addScaledVector(u, -eb.dot(u)); if (eb.lengthSq() < 1e-6) eb.set(0, 0, -1).addScaledVector(u, -u.z); eb.normalize(); g = { E, u, eb, med:new T.Vector3().crossVectors(u, eb).multiplyScalar(-sx) }; mem.set(sw, g); return g; };   // mem：同一個 sw 手肘在哪只算一次（省時間，答案一樣）
 
  const tg = [NaN, 0, 0, NaN, 0, 0, NaN, 0, 0];   // 速度（2026-12-29）：三個角度上一次算的 cos、sin
  const qOf = x => { const g = fr(x[3]); return handFrame(gp, g.u, g.eb, g.med, sx, x[0], x[1], x[2]); };
  const cost = x => { const { u, eb:e, med:m } = fr(x[3]); if (x[0] !== tg[0]) { tg[0] = x[0]; tg[1] = Math.cos(x[0] * D); tg[2] = Math.sin(x[0] * D); } if (x[1] !== tg[3]) { tg[3] = x[1]; tg[4] = Math.cos(x[1] * D); tg[5] = Math.sin(x[1] * D); } if (x[2] !== tg[6]) { tg[6] = x[2]; tg[7] = Math.cos(x[2] * D); tg[8] = Math.sin(x[2] * D); } const cp = tg[1], sp = tg[2], cf = tg[4], sf = tg[5], cd = tg[7], sd = tg[8];   // 跟 handFrame 同一條公式，直接用數字算（一格要算幾百次，不建向量）
    const rx = e.x * cp + m.x * sp, ry = e.y * cp + m.y * sp, rz = e.z * cp + m.z * sp, nx = (ry * u.z - rz * u.y) * sx, ny = (rz * u.x - rx * u.z) * sx, nz = (rx * u.y - ry * u.x) * sx, fx = u.x * cd + rx * sd, fy = u.y * cd + ry * sd, fz = u.z * cd + rz * sd, bx = rx * cd - u.x * sd, by = ry * cd - u.y * sd, bz = rz * cd - u.z * sd;
    const kx = K0.x, ky = K0.y, kz = K0.z, an = Math.acos(clamp(((fx * cf + nx * sf) * kx + bx * ky + (nx * cf - fx * sf) * kz) * pd.x + ((fy * cf + ny * sf) * kx + by * ky + (ny * cf - fy * sf) * kz) * pd.y + ((fz * cf + nz * sf) * kx + bz * ky + (nz * cf - fz * sf) * kz) * pd.z, -1, 1)) / D; let c = an * an; if (B.wX > 0 && G) { const o = B.wX - sx * (G.x - ((fx * cf + nx * sf) * O0.x + bx * O0.y + (nx * cf - fx * sf) * O0.z)); if (o > 0) c += H.wo * o * o; } for (let j = 0; j < 4; j++) { c += H.wc * (x[j] - H.c[j]) ** 2; if (prev) c += H.wk * (x[j] - pred[j]) ** 2; } return c; };
  const K0 = gp.kax.clone().applyMatrix4(gp.M0t), O0 = gp.off.clone().applyMatrix4(gp.M0t), lm = H.mx * clamp(B.dt || 0, 0, 0.1), box = [H.p, H.fl, dvR, sw].map((r, j) => { if (!prev || prev.length !== 4 || !(lm > 0)) return r; const c = clamp(pred[j], r[0], r[1]); const b = [Math.max(r[0], c - lm), Math.min(r[1], c + lm)]; if (!j) { const g = 1 - Math.exp(-H.br * B.dt); b[1] = Math.min(b[1], prev[0] + (r[1] - prev[0]) * g); b[0] = Math.max(b[0], prev[0] - (prev[0] - r[0]) * g); if (b[0] > b[1]) b[0] = b[1]; } return b; }); let x = prev && prev.length === 4 ? prev.map((q, j) => clamp(q, box[j][0], box[j][1])) : null, best;
  if (!x) x = H.c.map((q, j) => clamp(q, box[j][0], box[j][1]));   // 沒有上一格：一律從放鬆的樣子開始找，同一個姿勢只會有一個答案（以前挑分數最低的格子，差一點點就換到另一個答案，手腕差 12 度）
 
  best = cost(x); for (let st = 4; st > 0.05; st /= 2) for (let pass = 0; pass < 3; pass++) { let imp = false; for (let j = 0; j < 4; j++) for (const sg of [1, -1]) { const yj = clamp(x[j] + sg * st, box[j][0], box[j][1]); if (yj === x[j]) continue; const y = x.slice(); y[j] = yj; const c = cost(y); if (c < best - 1e-9) { best = c; x = y; imp = true; } } if (!imp) break; }
  const q = qOf(x); B.hsA = Math.acos(clamp(gp.kax.clone().applyQuaternion(q).dot(pd), -1, 1)) / D; return { x, q };
}
// 跟著目標 r 走、位置和速度都不會一格跳：m 記上一格的目標、位置、速度；w 一秒收多快；算式跟一秒幾格無關
function sprTo(m, r, w, dt){
  if (!m.x || !(dt > 0) || dt > 0.12) { m.x = r.clone(); m.r = r.clone(); m.v = new T.Vector3(); return r.clone(); }
  const vr = r.clone().sub(m.r).divideScalar(dt), e0 = m.x.clone().sub(m.r), e1 = m.v.clone().sub(vr).addScaledVector(e0, w), x = Math.exp(-w * dt);
  const e = e0.addScaledVector(e1, dt).multiplyScalar(x); m.v = vr.add(e1.multiplyScalar(x)).addScaledVector(e, -w); m.r = r.clone(); m.x = r.clone().add(e); return m.x.clone();
}
// ───────── 手離衣服（主控 2026-12-27）：手腕、拳頭、杖不擦進大腿和衣服。穿什麼都同一條算法：換衣服時量一次，每格只算挑出來的幾十個點，不掃網格
// wearSetup：身上的衣服（身體網格＋穿著的雨衣這類跟著骨頭彎的）左右兩邊，3 公分一格只留最外面那一點＝衣服多寬；手腕、手掌、袖口一圈最突出的點＝手多粗；杖、背包、帽子、頭燈不是衣服，不算（skip）
const WEAR = { gap:0.015, arm:0.05, armV:150, cell:0.03, wrist:0.16, palm:0.1, max:0.06, far:0.08, fing:0.012, pole:[0.1, 0.2, 0.3], poleR:0.012, skip:['pole', 'hat', 'lamp'] };   // gap：至少留的縫（公尺）；arm：手肘附近（上臂下半、前臂）的骨頭離衣服至少多遠，armV：能收多少每秒最多變幾度；背包只算跟著骨盆、脊椎的（腰帶、肩帶），背包本體在背後不算； 量法的格子大小；手腕往手肘、往手掌各量多遠；far：衣服比握把裡面超過這麼多就不用算；至少留的縫跟做動作時共用 ACLR.gap；POLE.wearN＝離那個縫多近開始慢慢往外（公尺），wearS＝往外、收回來的彈簧（跟 spr 同一種，越大越快），wearIn＝手腕平常比握把靠裡面多少
function wearSetup(RG){
  const t0 = performance.now(), GR = H3.gear || {}, ms = [RG.skin], seen = new Set([RG.skin.geometry]);
  for (const sl in GR) if (GR[sl] && !WEAR.skip.includes(sl)) for (const o of GR[sl].objs) if (o.isSkinnedMesh && !seen.has(o.geometry)) { seen.add(o.geometry); ms.push(o); }
  const toH = new T.Matrix4().copy(H3.g.matrixWorld).invert().multiply(RG.root.matrixWorld), v = new T.Vector3(), C = { b:[], s:[{ ob:new Map(), hp:new Map() }, { ob:new Map(), hp:new Map() }] }, keep = (M, key, r, e) => { const o = M.get(key); if (!o || r > o.r) { e.r = r; M.set(key, e); } };
  for (const m of ms) { const g = m.geometry, P = g.attributes.position, I = g.attributes.skinIndex, W = g.attributes.skinWeight, sk = m.skeleton, bs = sk.bones, kind = bs.map(b => /^(Hips|Spine\d*|Chest)(_fix)?$/.test(b.name) ? 1 : /^(Left|Right)UpLeg(_fix)?$/.test(b.name) ? 1 : /^(Left|Right)(ForeArm|Hand)(_fix)?$/.test(b.name) ? 2 : 0), rest = bs.map(b => RG.rest.has(b) ? new T.Matrix4().copy(toH).multiply(RG.rest.get(b)) : null), bind = sk.boneInverses.map(q => new T.Matrix4().copy(q).multiply(m.bindMatrix));
    const get = (A, i, j) => j === 0 ? A.getX(i) : j === 1 ? A.getY(i) : j === 2 ? A.getZ(i) : A.getW(i);
    for (let i = 0; i < P.count; i++) { let d = -1, dw = 0; for (let j = 0; j < 4; j++) { const w = get(W, i, j); if (w > dw) { dw = w; d = get(I, i, j); } } const kd = d < 0 ? 0 : kind[d]; if (!kd || !rest[d]) continue;
      const p = v.fromBufferAttribute(P, i).applyMatrix4(bind[d]).applyMatrix4(rest[d]).clone(), e = () => { const w = []; for (let j = 0; j < 4; j++) { const q = get(W, i, j), b = get(I, i, j); if (q > 0.02) w.push([bs[b], q, new T.Vector3().fromBufferAttribute(P, i).applyMatrix4(bind[b])]); } return { p, w }; };
      if (kd === 1) { for (let a = 0; a < 2; a++) { const x = p.x * Math.sign(RG[a].handR.p.x); if (x > 0.03) keep(C.s[a].ob, bs[d].name + Math.round(p.y / WEAR.cell) + ',' + Math.round(p.z / WEAR.cell), x, e()); } }
      else { const a = Math.abs(p.x - RG[0].handR.p.x) < Math.abs(p.x - RG[1].handR.p.x) ? 0 : 1, B = RG[a]; if (!B.grip) continue; const ax = B.grip.fa0, q = p.clone().sub(B.handR.p), u = q.dot(ax); if (u < -WEAR.wrist || u > WEAR.palm) continue; q.addScaledVector(ax, -u); keep(C.s[a].hp, Math.round(u / WEAR.cell) + ',' + Math.round(Math.atan2(q.dot(B.grip.pl0), q.dot(B.grip.r0)) * 4 / Math.PI + 4) % 8, q.length(), e()); } } }
  const used = new Set(), bones = L => { const o = new Set(); for (const e of L) for (const w of e.w) { o.add(w[0]); used.add(w[0]); } return [...o]; }; C.s = C.s.map(S => { let ob = [...S.ob.values()]; ob = ob.filter(a => !ob.some(b => b !== a && b.r - Math.max(0, Math.hypot(b.p.y - a.p.y, b.p.z - a.p.z) - WEAR.cell / 2) > a.r)); const hp = [...S.hp.values()]; return { ob, hp, obB:bones(ob), hpB:bones(hp) }; });   // 被旁邊更外面的點蓋過的不用算
  C.m = new Map([...used].map(b => [b, new T.Matrix4()])); C.ms = performance.now() - t0; return C;
}
const wearKey = () => { const G = H3.gear || {}; let k = ''; for (const s in G) if (!WEAR.skip.includes(s) && G[s] && G[s].objs.length) k += s + G[s].file; return k; };
// 這一格的骨頭擺好後，那些點在哪（登山客座標）
function wearAt(L, M, out){ const v = AQ.v3 || (AQ.v3 = new T.Vector3()); L.forEach((e, i) => { const o = out[i] || (out[i] = new T.Vector3()); o.set(0, 0, 0); let s = 0; for (const w of e.w) { o.addScaledVector(v.copy(w[2]).applyMatrix4(M.get(w[0])), w[1]); s += w[1]; } o.multiplyScalar(1 / s); }); out.length = L.length; return out; }
// 手肘最多往裡收幾度（HAND.sw 的上限）：從最裡面往外試，到手臂離衣服、腰帶夠遠為止；at(sw)＝[手肘, 手腕]
function armRoom(B, A, at, k){
  const O = B.wO, need = WEAR.arm * k, hi = HAND.sw[1], n = 10, a = new T.Vector3(), u = new T.Vector3(), v = new T.Vector3(); if (!O || !O.length) return hi;
  const seg = (p, q) => { u.copy(q).sub(p); const l = u.lengthSq(); let m = 1e9; for (const o of O) { v.copy(o).sub(p); const t = clamp(v.dot(u) / l, 0, 1); m = Math.min(m, v.addScaledVector(u, -t).lengthSq()); } return Math.sqrt(m); };
  const room = sw => { const [E, W] = at(sw); return Math.min(seg(a.copy(A).lerp(E, 0.5), E), seg(E, W)) - need; };
  let r1 = room(hi), x = hi; for (let j = 1; r1 < 0 && j <= n; j++) { const s = hi * (1 - j / n), r0 = room(s); if (r0 >= 0) { x = s + hi / n * r0 / (r0 - r1); break; } r1 = r0; x = s; }
  const lm = WEAR.armV * clamp(B.dt || 0, 0, 0.1); return B.swM == null || !(lm > 0) ? x : B.swM + clamp(x - B.swM, -lm, lm);
}
function wearBones(C, L){ const I = (C.inv || (C.inv = new T.Matrix4())).copy(H3.g.matrixWorld).invert(); for (const b of L) { b.updateWorldMatrix(true, false); C.m.get(b).multiplyMatrices(I, b.matrixWorld); } }
// 手腕、握把最少要離中線多遠才不碰衣服（登山客座標、往外為正）：[手腕, 握把]。手的點用上一格手的樣子；衣服的點往旁邊每遠 1 公分就窄 1 公分，所以手慢慢靠近時是慢慢往外，不會一格跳出去
function wearNeed(RG, i, sx, W, G, k){
  const B = RG[i], H = B.wH, O = B.wO, r0 = WEAR.cell / 2 * k, out = [sx * G.x - WEAR.far * k, sx * G.x - WEAR.far * k]; if (!H || !O) return null;
  for (const h of H) { const j = h.g, C = j ? G : W, y = C.y + h.y, z = C.z + h.z, c = h.c; for (const o of O) { const e = sx * o.x + c; if (e <= out[j]) continue; const dy = o.y - y, dz = o.z - z, q = Math.sqrt(dy * dy + dz * dz) - r0, v = q > 0 ? e - q : e; if (v > out[j]) out[j] = v; } }
  return out;
}
const softPos = (x, n) => x <= -n ? 0 : x >= n ? x : (x + n) * (x + n) / (4 * n);   // 正的部分，轉折的地方圓滑
function wearHand(RG, i, W, G, d, k){   // 這一格手擺好後記住：手腕、手掌離手腕關節多遠（g:0），手指、杖離握的地方多遠（g:1），下一格用
  const C = RG.wear, B = RG[i]; if (!C) return; wearBones(C, C.s[i].hpB); const H = wearAt(C.s[i].hp, C.m, []); for (const p of H) { p.sub(W); p.r = 0; p.g = 0; }
  for (const q of B.grip.digits) { const p = H3.g.worldToLocal(q.r.b.getWorldPosition(new T.Vector3())).sub(G); p.r = WEAR.fing; p.g = 1; H.push(p); }
  for (const t of WEAR.pole) { const p = d.clone().multiplyScalar(t * k); p.r = WEAR.poleR; p.g = 1; H.push(p); }
  const sx = Math.sign(B.handR.p.x); for (const p of H) p.c = p.r * k + WEAR.gap * k - sx * p.x;   // c：這一點要衣服再往裡多少
  B.wH = H.filter((p, x) => !H.some((q, y) => { const u = q.c - p.c; if (q === p || q.g !== p.g || u < 0 || (u === 0 && y > x)) return false; const dy = q.y - p.y, dz = q.z - p.z; return u * u >= dy * dy + dz * dz; }));   // 旁邊有更靠身體的點，就一定是那點先碰到，這點不用算
}
// 手臂和杖看的坡度：過階梯的邊時量到的坡度會一格變很多，照走的距離慢慢換，手肘才不會一格跳出去。g：量到的坡度；w：扣掉立面的坡度（跟腿用同一個，走在階梯上不算斜坡）
const POLEGD = { d:0.07 };   // d：走多遠（公尺，登山客大小）換到只剩三分之一。照走的距離算，手機掉到 30 格、加速走路結果都一樣
function poleGd(RG){ const c = H3.odo || 0, o = RG.gS, q = !o || H3.warm ? 1 : 1 - Math.exp(-Math.abs(c - o.c) / (POLEGD.d * RG.k)), n = o || (RG.gS = { g:0, w:0 }); n.g += ((H3.gd || 0) - n.g) * q; n.w += ((H3.gdW || 0) - n.w) * q; n.c = c; return n; }
// 杖尖只有一條路（2026-12-31）：B.tp 記杖尖在哪（s 沿路、x 左右、h 高度，登山客大小的公尺，地面座標）、插著（on）還是在空中。插著完全不動；在空中從離地那一點 a 走到落點 b，
// 走路、停下、站著、起步都只能換落點 b，不能直接寫杖尖在哪。落點換了：新的路減掉現在的位置和速度，那段差（o）照彈簧收到 0，所以位置和速度都接得上。
// tMin 最快幾秒走完；v 杖尖最快每秒幾公尺（不夠快就晚一點插）；keep 快落地時（剩幾秒）不再換落點；ease 差的那段一秒收多快（連續收，落點每格微調也不會重新開始）；late 著地那段過了幾成還沒插下去，就改插下一圈的；lead 手快搆不到時提早幾秒離地（杖尖在身後才會越走越遠；還在前面就不用提早）；
// stT、stV 停下時最少幾秒、每秒幾公尺；bk 停下時杖尖落後站好的地方多少才重插（bkFree：等一下要放手的那支，落後一點點就先插好；要比插地容許的 0.08 大，不然會一直重插）；freeV：這支等身體慢到每秒幾公尺就開始插，不等腳收好；rMin 步伐幾乎停住時一秒至少走幾成；nr 杖尖離肩膀是手搆得到的幾成開始加快；jump 落點換了、照原來的進度會差超過多遠，就從現在的位置重新規劃一條（mid：半路重來的不再從靜止慢慢起步）；sl 台階前、後照多斜上下；ld 最早離台階多遠開始往上（很高的台階升得太早，手會被杖頂到肩膀、手腕翻過去）；fit 陡下坡落點最遠插在手搆得到的幾成；brk 速度一秒掉幾倍以上算正在停下來；wait 旁邊高一公尺就多等幾成；step 站著小小移一步：幾秒、抬多高
const TIPP = { tMin:0.32, v:5, keep:0.09, ease:25, late:0.6, lead:0.12, stT:0.4, stV:1.1, bk:0.25, bkFree:0.1, freeV:0.5, rMin:0.1, nr:[0.88, 0.98], jump:0.15, sl:[0.5, 1.5], ld:0.5, fit:0.96, brk:3, wait:0, step:[0.5, 0.02] };
function tipAt(T, t){   // 走到 t（0 離地、1 插下去）時在哪：沿路先慢後快再慢；高度順著地面的包絡線 env 走，頭尾接回離地、落地的高度
  const E = T.env, lg = T.mid ? 0 : T.lag, v = clamp((t - lg) / (1 - lg - T.end), 0, 1), u = T.mid ? v * (2 - v) : sm(v), s = lerp(T.a.s, T.b.s, u), q = clamp((s - E.s0) / E.d, 0, E.H.length - 1.001), i = Math.floor(q), top = lerp(E.H[i], E.H[i + 1], q - i) + T.lift * Math.sin(Math.PI * t);
  const up = t < 0.5; return { s, x:lerp(T.a.x, T.b.x, u), h:lerp(up ? T.a.h : T.b.h, top, sm(clamp((up ? t / T.up : (1 - t) / T.dn), 0, 1))) }; }
function tipPlan(T, gA, k){   // 地面的包絡線：每一階前面 sl[0]、後面 sl[1] 的斜度慢慢上下，杖尖不會撞到立面。旁邊就是高一階（離地、落地點離包絡線遠）就多花一點時間原地上下
  const P = TIPP, d = 0.01 * k, s0 = Math.min(T.a.s, T.b.s) - 0.1 * k, n = Math.ceil((Math.abs(T.b.s - T.a.s) + 0.7 * k) / d) + 1, G = new Float64Array(n), H = new Float64Array(n); for (let j = 0; j < n; j++) G[j] = gA(s0 + j * d);
  for (let j = 0; j < n; j++) for (let m = Math.max(0, j - 2); m <= Math.min(n - 1, j + 2); m++) H[j] = Math.max(m === Math.max(0, j - 2) ? -1e9 : H[j], G[m]); for (let j = n - 2, u = P.sl[0]; j >= 0; j--) { const r = G[j + 1] - G[j]; if (r > 0.08 * k) u = Math.max(P.sl[0], r / (P.ld * k)); H[j] = Math.max(H[j], H[j + 1] - u * d); } for (let j = 1; j < n; j++) H[j] = Math.max(H[j], H[j - 1] - P.sl[1] * d);
  T.env = { s0, d, H }; const at = p => Math.max(0, H[clamp(Math.round((p.s - s0) / d), 0, n - 1)] - p.h) / k; T.lag = clamp(0.04 + at(T.a) * P.wait, 0, 0.24); T.end = clamp(0.03 + at(T.b) * P.wait, 0, 0.24); T.up = 0.16 + T.lag; T.dn = 0.16 + T.end; T.min = Math.max(P.tMin, 1.5 * Math.max(at(T.a) / T.up, at(T.b) / T.dn) / P.v, 1.5 * Math.abs(T.b.s - T.a.s) / ((1 - T.lag - T.end) * P.v * k)); }
function tipPath(B, q){   // q：這一格的相位 f、插地佔幾成 pS、一圈 S、沿路 od、站著 stand、落點 goal(next)、地面 gA、手搆得到多遠 far、肩膀 A（s、x、h）、抬多高 lift
  const P = TIPP, k = q.k; B.set = false; let T = B.tp; const clk = H3.clk || 0, dt = T && !H3.warm ? clamp(clk - T.c, 0, 0.05) : 0;
  if (!T || H3.warm) { const b = q.goal(q.f >= q.pS || q.stand); T = B.tp = { c:clk, od:q.od, f:q.f, fv:0, v:0, bk:0, v0:{ s:0, x:0, h:0 }, on:q.f < q.pS || q.stand, p:b }; B.pst.kp = null; if (!T.on) { T.a = { s:b.s - q.S, x:b.x, h:q.gA(b.s - q.S) }; T.b = b; T.t = (q.f - q.pS) / (1 - q.pS); T.r = 0; T.nx = true; T.lift = q.lift; tipPlan(T, q.gA, k); T.p = tipAt(T, T.t); } return T; }
  if (dt > 0) { const g = 1 - Math.exp(-dt * 12), df = (((q.f - T.f) % 1) + 1.5) % 1 - 0.5; T.fv = T.fv > 0 ? T.fv + (Math.max(0, df / dt) - T.fv) * g : Math.max(0, df / dt); const v0 = T.v; T.v += ((q.od - T.od) / dt - T.v) * g; T.bk += (clamp((v0 - T.v) / dt / Math.max(Math.abs(T.v), 0.05 * k), 0, 12) - T.bk) * (1 - Math.exp(-dt * 10)); } const w0 = q.f < T.f - 0.5; T.c = clk; T.od = q.od; T.f = q.f;   // w0：這一格走進新的一圈
  if (!q.stand) T.still = false; else if (T.on && !T.idle) T.still = true; if (!q.idle) T.idle = false;
  if (T.on) { const p = T.p, off = b => { T.on = false; T.a = { s:p.s, x:p.x, h:p.h }; T.b = b; T.t = 0; T.mid = false; T.o = null; T.r = null; T.v0 = { s:0, x:0, h:0 }; T.lift = T.st ? P.step[1] * k : q.lift; tipPlan(T, q.gA, k); };
    const A = q.A, dn = Math.hypot(p.s - A.s, p.x - A.x, p.h - A.h) + Math.max(0, T.v) * P.lead * clamp((A.s - p.s) / (0.2 * k), 0, 1); T.st = false; B.pst.kp = null; if (q.f < q.pS) T.ea = false;   // ea：早了一點插好（這一圈還沒開始），不馬上又拔起來
    if (q.stand) { const b = q.goal(true); B.set = b.s - p.s <= (q.free ? P.bkFree : P.bk) * k; if (!B.set) off(b); else if (q.idle && !T.idle) { T.idle = true; T.st = true; const e = { s:p.s + q.idle[0], x:p.x + q.sx * q.idle[1], h:0 }; e.h = q.gA(e.s); if (Math.abs(e.h - p.h) > 0.08 * k) T.st = false; else off(e); } }
    else if ((q.f >= q.pS && !T.ea) || dn > q.far) { T.nx = true; off(q.goal(true)); } else if (T.bk > P.brk) { const b = q.goal(true); if (b.s - p.s > P.bk * k) { T.nx = true; off(b); } }
    if (T.on) return T; }
  const D0 = Math.abs(T.b.s - T.a.s); let rem = (1 - T.t) / Math.max(T.r || 0, 1e-3), rd;   // 在空中
  if (T.st) rd = 1 / P.step[0]; else if (q.stand) rd = 1 / Math.max(P.stT, D0 / (P.stV * k));
  else { if (w0) T.nx = false; else if (q.f >= q.pS || (q.f > P.late * q.pS && (1 - T.t) * T.min * T.fv > q.pS - q.f)) { if (!T.nx) B.pst.kp = null; T.nx = true; } rd = T.nx ? T.fv * (1 - T.t) / Math.max(1 - q.f, 1e-3) : 1e3; const nA = p => Math.hypot(p.s - q.A.s, p.x - q.A.x, p.h - q.A.h) / q.far, n9 = nA(T.b) < nA(T.p) ? nA(T.p) : 0; if (T.bk > P.brk) rd = Math.max(rd, 1 / Math.max(P.stT, D0 / (P.stV * k))); rd = Math.max(rd, P.rMin); rd = lerp(rd, Math.max(rd, 1 / T.min), sm(clamp((n9 - P.nr[0]) / (P.nr[1] - P.nr[0]), 0, 1))); }   // 還在空中就走進新的一圈：這一圈的落點還沒插，照插這一圈的，用最快插下去；真的來不及（插好時已經該拔）才改插下一圈。以前看擺了沒過半，半路重排過的（放開長按前後）會跳過一次，杖在身體前面懸空、手照擺到後面，手腕翻 40～79 度
  // 跟著步伐進度走（步伐慢下來杖也慢，不自己先跑到前面）；手快搆不到、而落點比較近，就快一點（落點更遠就不能快，會衝到搆不到的地方）
  rd = Math.min(rd, 1 / T.min); T.r = T.r == null ? rd : T.r + (rd - T.r) * Math.min(1, dt * 20); rem = (1 - T.t) / T.r;
  const was = T.p; let ts = T.t + T.r * dt;
  if (ts >= 1 && (Math.abs(was.s - T.b.s) > 0.08 * k || Math.abs(was.h - T.b.h) > 0.08 * k)) { ts = T.t = 0.85; T.re = true; }   // 被台階擋住、還沒到落點：晚一點插
  if (ts >= 1) { const h1 = q.gA(was.s), at = Math.abs(h1 - T.b.h) < 0.03 * k ? was : T.b; T.p = { s:at.s, x:at.x, h:q.gA(at.s) };   // 插在現在這個位置，不吸到落點（吸過去那一格杖尖會在地上滑）
    T.on = true; T.o = null; T.ea = T.nx && q.f >= q.pS; if (q.stand && q.idle) T.idle = true; B.pst.kp = null; return T; }
  if (T.re || (rem > P.keep && !(T.st && q.stand))) { const b = T.re && rem <= P.keep ? T.b : q.goal(T.nx); if (T.st && !q.stand) T.st = false; if (T.re || Math.abs(b.s - T.b.s) + Math.abs(b.x - T.b.x) + Math.abs(b.h - T.b.h) > 5e-4 * k) { const far = Math.abs(b.s - T.b.s) > 0.05 * k || Math.abs(b.h - T.b.h) > 0.03 * k; T.b = b; if (far) { tipPlan(T, q.gA, k); const m = tipAt(T, T.t); if (Math.hypot(was.s - m.s, was.h - m.h) > P.jump * k) { T.a = { s:was.s, x:was.x, h:was.h }; T.t = 0; T.mid = true; ts = T.r * dt; tipPlan(T, q.gA, k); } }
    T.re = false; const n = tipAt(T, T.t), n1 = tipAt(T, Math.min(1, T.t + T.r * dt)), o = T.o = { d:{}, v:{} }; for (const c of ['s', 'x', 'h']) { o.d[c] = was[c] - n[c]; o.v[c] = T.v0[c] - (dt > 0 ? (n1[c] - n[c]) / dt : 0); } } }
  T.t = ts; const p = tipAt(T, ts), o = T.o; if (o) { const w = P.ease, e = Math.exp(-w * dt); for (const c of ['s', 'x', 'h']) { const q1 = o.v[c] + w * o.d[c]; o.d[c] = (o.d[c] + q1 * dt) * e; o.v[c] = (o.v[c] - w * q1 * dt) * e; p[c] += o.d[c]; } }
  const g0 = q.gA(p.s); if (g0 > p.h + 0.005 * k) { const g1 = Math.max(g0, tipAt(T, ts).h); p.h = Math.min(g1, was.h + P.v * 0.7 * dt); if (g0 > p.h + 0.005 * k) p.s = was.s; T.re = true; } else p.h = Math.max(p.h, g0); if (dt > 0) for (const c of ['s', 'x', 'h']) T.v0[c] = (p[c] - was[c]) / dt; T.p = p; return T;
}
function polePose(RG, ph, mv, st, y, gm){
  const e = H3.gear && H3.gear.pole, on = !!(e && e.poles); if (RG.curled !== on) { curl(RG, on); RG.curled = on; } if (!on) { for (const B of [RG[0], RG[1]]) { B.pst = B.uf = B.pin = B.last = B.tp = null; } return; } if (!RG.gripFixed) gripFix(RG);   // 沒拿杖：擺動的記憶清掉，再拿起來從頭算
  const gS = poleGd(RG);
  const P = POLE, k = RG.k, L0 = e.len * k, sc = H3.g.scale.x, wS = sm(clamp(st / 0.4, 0, 1)), ka = sm(clamp((mv - ARMOUT.mv[0]) / (ARMOUT.mv[1] - ARMOUT.mv[0]), 0, 1)) * flatMix(1, H3.lead || 0, gS.w) * (1 - wS), S = lerp(H3.S, 2 * (H3.stL || 0.4) * (H3.kw || 1), wS) / sc * mv, h0 = H3.g.position.y, v = AQ.v, odo = H3.odo || 0;   // 杖跟腿用同一個階梯比重 wS（不再過 0.2 就整個換）
  const ground = u => { if (gm) return (y + gm(u * sc) - h0) / sc; if (st < 0.05) return (y - h0) / sc;
    let lo = 1e9; for (let i = 0; i < 2; i++) { const B = RG[i]; if (!B.foot || !B.ft) continue; B.foot.b.getWorldPosition(v); H3.g.worldToLocal(v); lo = Math.min(lo, v.y - B.ft.ay); } return lo; };
  { const q = wearKey(); if (!RG.wear || RG.wear.key !== q) { RG.wear = wearSetup(RG); RG.wear.key = q; ST.wearMs = RG.wear.ms; for (const B of [RG[0], RG[1]]) B.wH = null; } for (let i = 0; i < 2; i++) { wearBones(RG.wear, RG.wear.s[i].obB); RG[i].wO = wearAt(RG.wear.s[i].ob, RG.wear.m, RG[i].wO || []); } }
  let stUp = 0; if (gm && mv > 0) { let g0 = ground(0); const n = 32, w = 1.2 * S / mv; for (let j = 1; j <= n; j++) { const g = ground(w * j / n); if (g - g0 > 0.08) { stUp = 1; break; } g0 = g; } }   // 前面一圈多一點的路上有沒有階梯
  for (let i = 0; i < 2; i++) {
    const B = RG[i], gp = B.grip; if (!gp) continue; const sx = Math.sign(B.handR.p.x) || (i ? 1 : -1), sl = B.sl || 0, L = L0 - sl;   // sl：手在握把上往下滑了多少（握的地方到杖尖就短 sl）
    const f = ((ph / TAU + lerp(WALK.ph0, STAIR.ph0 + 1 - P.phS, wS) + (i ? 0 : 0.5)) % 1 + 1) % 1, pS = lerp(P.ps, P.psS, wS);   // 這支杖的相位：0＝著地。平地↔階梯的節拍照比重慢慢換過去（差 0.235 圈，以前一格整個跳過去，杖瞬移 16～42 公分）
    B.arm.b.getWorldPosition(v); H3.g.worldToLocal(v); const A = v.clone();
    const dnW = clamp(-gS.g / 0.15, 0, 1), upW = clamp(gS.g / 0.2, 0, 1); B.slW = Math.max(dnW, upW);
    // 杖尖插地的位置照兩邊肩膀的平均前後位置算（胸口左右轉時一邊往前一邊往後，平均起來不動）；插下去那一刻記住（B.u0），踩著地這段都照記住的，杖尖不會在地上滑
    RG[1 - i].arm.b.getWorldPosition(AQ.v); H3.g.worldToLocal(AQ.v); const Az = (A.z + AQ.v.z) / 2, x = A.x - (H3.idx || 0) + sx * (0.03 + lerp(P.out, P.outU, B.slW)) * k;   // 待機換腳時骨盆、肩膀左右移，杖尖不跟著滑
    const bkT = lerp(lerp(lerp(P.back[0], P.back[1], upW), P.back[2], dnW), P.back[3], Math.max(wS, stUp)) * k, bk = (B.bk = B.bk == null || H3.warm ? bkT : B.bk + clamp(bkT - B.bk, -1, 1) * Math.min(1, Math.abs(odo - (B.bo == null ? odo : B.bo)) / (P.backD * k))) * mv, un = -(Az - P.fwd * k) + S * pS / 2 + P.dnFwd * k * dnW - bk; if (B.uf == null || f < B.uf) B.u0 = un; B.uf = f; B.bo = odo; B.nt = { x, u:un + bk - S * pS / 2, ground };   // nt：站好時杖尖該在哪（往前 u）、地面高度怎麼查；喘氣這類自己擺的動作從這裡算，不管停下來時杖剛好插在前面還是後面
    const u0 = f < pS ? B.u0 : un;   // 著地時杖尖在身體前面多遠（下坡杖插前面一點煞車）
    const armAE = ff => { const M = P.arm, t = ff < pS ? sm(ff / pS) : 1 - sm((ff - pS) / (1 - pS)); return [lerp(M.idle[0], lerp(lerp(lerp(lerp(M.f - ARMOUT.f * ka, M.fU, upW), M.fD, dnW), M.fS, wS), lerp(M.b, M.bD, dnW * (1 - wS)), t), mv), lerp(M.idle[1], lerp(lerp(lerp(lerp(M.eF, M.eFU, upW), M.eFD, dnW), M.eFS, wS), M.eB, t), mv)]; };
    const hand = ff => { const [a, e] = armAE(ff);
      return new T.Vector3(A.x + sx * P.arm.x * k, A.y - B.L1 * Math.cos(a) - (B.L2 + gp.off.length()) * Math.cos(a + e), Az - B.L1 * Math.sin(a) - (B.L2 + gp.off.length()) * Math.sin(a + e)); };   // 握的地方在手腕再往前一個拳頭   // 手該在的地方：照上臂、手肘的角度（杖著地時手跟著身體往後到腰側，離地再往前擺）
    const uF = np => { let uL = -1e9; for (let q = 0; q < 2; q++) { const C = RG[q], X = RG.fp && RG.fp.leg[q]; if (!C.foot || (np && q === i && X && X.act && !X.on)) continue; if (X && X.act && C.ft) { uL = Math.max(uL, (X.on ? X.h : X.P1) - RG.fp.od + C.ft.au); continue; } C.foot.b.getWorldPosition(AQ.v); H3.g.worldToLocal(AQ.v); uL = Math.max(uL, -AQ.v.z); } return uL; };   // 前腳的腳踝在前面多遠：抬著的腳看它要踩的地方；np：杖插地前會踩好的腳才算（同一邊抬著的腳比杖晚落地，不算）
    const tread = (uu, uL) => { if (!gm || st < 0.05) return uu; if (uL == null) uL = uF(); const gC = ground(uL) + P.trd[0] * k; if (ground(uu) <= gC) return uu; let a = uL, b = uu; for (let j = 0; j < 14; j++) { const m = (a + b) / 2; if (ground(m) <= gC) a = m; else b = m; } return Math.max(uL, a - P.trd[1] * k); };   // 上階梯：杖尖插在前腳踩著的那一階（主控 2026-12-25），不插上一階；離那一階的邊留 trd[1]
    const lift = lerp(P.lift, P.liftS, wS), slV = lerp(P.slideV, P.slideVS, wS), ps = B.pst || (B.pst = {});
    const keep = uu => { if (!gm || st < 0.05) { ps.kp = null; return uu; } const uL = uF(), uW = uL + odo, hy = h0 / sc, m = P.trd[1] * k, K = ps.kp; let u = tread(uu, uL), g;
      const cut = (a, b, up) => { for (let q = 0; q < 14; q++) { const c = (a + b) / 2; if (up(c)) b = c; else a = c; } return [a, b]; };   // 台階邊在哪：a 這邊、b 那邊
      if (K && Math.abs(uW - K.uW) <= 1e-4) g = K.g - hy; else { g = ground(u); const uN = uF(true), gF = ground(uN); if (gF - g > 0.08 && cut(u, uN, c => ground(c) > gF - 0.08)[1] + m - u < P.step * k) g = gF; }
      if (ground(u) < g - 0.08) u = cut(u, Math.max(uL, u), c => ground(c) > g - 0.08)[1] + m; else if (ground(u) > g + 0.08) u = cut(u - 0.8 * k, u, c => ground(c) > g + 0.08)[0] - m;
      ps.kp = { uW, u:u + odo, g:g + hy }; return u; };
    const hW = h0 / sc, X0 = H3.ox || 0, Rg = (B.L1 + B.L2) * P.reach, free = !!(i && HA.free), stand = (free && B.tp && B.tp.v < TIPP.freeV * k) || H3.mvTp === 0 && (mv < POLE.standMv || !!(B.tp && !B.tp.on)), id9 = RG.idleOn ? IDLEA.tip.map(v => v / sc) : null, gA = s => ground(s - odo) + hW;
    const ahead = f => { const q = S * (1 - f), T9 = B.tp; return T9 && T9.bk > TIPP.brk ? Math.min(q, Math.max(0, T9.v) / T9.bk) : q; };   // 插下去以前身體還會往前走多遠：平常照步伐；正在停下來就照現在的速度和煞車，不能插在走不到的前面
    const near = (u, go) => { const c = go - A.z, y9 = A.y + hW + gA(odo + go) - gA(odo), far = TIPP.fit * (L + Rg), ok = q => Math.hypot(q - c, x - A.x, gA(odo + q) - y9) <= far; if (u <= c || ok(u)) return u; let a = c, b = u; for (let j = 0; j < 12; j++) { const m = (a + b) / 2; if (ok(m)) a = m; else b = m; } return a; };   // 陡下坡：落點比插下去那時手搆得到的還遠，就插近一點（不然一插下去就搆不到、馬上又拔起來）。go：插下去以前身體還會往前走多遠
    const goal = nx => { let u = stand ? tread(B.nt.u + (id9 ? id9[0] : 0)) : keep(u0 + (nx ? ahead(f) : -S * f)); if (!stand && !(gm && st >= 0.05)) u = near(u, nx ? ahead(f) : 0); return { s:odo + u, x:x + X0 + (stand && id9 ? sx * id9[1] : 0), h:gA(odo + u) }; };   // 落點：站著＝站好時杖尖該在的地方；走路＝這一圈（或下一圈）該插的地方，上階梯插在前腳那一階
    const Tp = tipPath(B, { f, pS, S, od:odo, sx, k, stand, free, idle:id9, goal, gA, A:{ s:odo - A.z, x:A.x + X0, h:A.y + hW }, far:L + Rg, lift:lift * (1 - (1 - ARMOUT.lift) * ka) * k * Math.max(mv, 0.5) }); if (!gm && Tp.on) Tp.p.h = gA(Tp.p.s); B.pin = Tp.on;
    let tip = new T.Vector3(Tp.p.x - X0, Tp.p.h - hW, odo - Tp.p.s), G; { const h = hand(f).sub(tip), yz = Math.sqrt(L * L - h.x * h.x) / Math.max(1e-6, Math.hypot(h.y, h.z)); G = tip.clone().add(new T.Vector3(h.x, h.y * yz, h.z * yz)); }   // 手往平常的位置那邊一根杖長
    { const f0 = gp.fd.clone().addScaledVector(gp.kax, -gp.fd.dot(gp.kax)).normalize(), M0 = new T.Matrix4().makeBasis(gp.kax, f0, new T.Vector3().crossVectors(gp.kax, f0)).transpose(), dv = tip.clone().sub(G).normalize(), f1 = new T.Vector3(sx * 0.2, -0.5, -1).normalize(); f1.addScaledVector(dv, -f1.dot(dv)).normalize();
      const q0 = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(dv, f1, new T.Vector3().crossVectors(dv, f1)).multiply(M0)), d = G.y - gp.off.clone().applyQuaternion(q0).y - (A.y - P.hcap * k);   // 手腕比「肩膀往下 hcap」高多少
      const st2 = clamp(sl + d / Math.max(0.3, dv.y < 0 ? -dv.y : 0.3), 0, lerp(P.slide, P.slideS, wS) * k);   // 手在握把上往下滑（最多 slide，階梯 slideS；平地、斜坡滑超過 2.2 公分手指會壓進握把），杖不縮短
      B.sl = sl + clamp(st2 - sl, -slV * k, slV * k); }   // 每格最多滑 slideV，不跳
    // 手腕的朝向：拳頭的指節那條線（食指→小指）對著杖的方向（pd，往杖尖），手指往前下
    const f0 = gp.fd.clone().addScaledVector(gp.kax, -gp.fd.dot(gp.kax)).normalize(), M0t = new T.Matrix4().makeBasis(gp.kax, f0, new T.Vector3().crossVectors(gp.kax, f0)).transpose();
    const rhOf = pd => { const f1 = new T.Vector3(sx * 0.2, -0.5, -1).normalize(); f1.addScaledVector(pd, -f1.dot(pd)).normalize(); return new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(pd, f1, new T.Vector3().crossVectors(pd, f1)).multiply(M0t)); };
    // 手伸得到的範圍（肩膀到手腕）：握在 G 時手腕要在 wr(G)；伸不到就把杖往肩膀那邊立起來一點（杖尖不動），還是不夠才讓杖尖離地
    const wr = g => g.clone().sub(gp.off.clone().applyQuaternion(rhOf(tip.clone().sub(g).normalize())));
    B.air = (B.air || 0) + ((Tp.on ? 0 : sm(clamp(Tp.t / P.env[2], 0, 1)) * sm(clamp((1 - Tp.t) / P.env[2], 0, 1))) - (B.air || 0)) * Math.min(1, (H3.warm ? 1 : 0.35)); if (gm) { const dE = E => Math.sqrt(B.L1 * B.L1 + B.L2 * B.L2 + 2 * B.L1 * B.L2 * Math.cos(E * Math.PI / 180)), dN = dE(P.nearE), dF = dE(P.nearF), dP = dE(P.nearP), h = P.nearB * k, D = wr(G).distanceTo(A), wN = B.air, wM = sm(mv);   // nearB：離那個距離多近開始慢慢停；階梯手肘最多彎 nearE、斜坡 nearF，照階梯比重混；nearP：階梯上杖插著地時最多彎幾度（要進階梯先在地面多踩一步，身體還沒升上去、杖又插得近，手會被頂到肩膀前面）
      if (D < dN + h) { const mo = d => { const x = D - d; return x >= h ? 0 : (x > -h ? (x + h) * (x + h) / (4 * h) : 0) - x; }, want = D + wM * lerp(mo(dP) * wS, lerp(mo(dF), mo(dN), wS), wN), d0 = G.clone().sub(tip), at = e => tip.clone().add(d0.clone().add(new T.Vector3(0, 0, -e)).setLength(L)); let lo = 0, hi = 0.5 * k; for (let j = 0; j < 14; j++) { const m = (lo + hi) / 2; if (wr(at(m)).distanceTo(A) < want) lo = m; else hi = m; } G = at(hi); } }
    if (wr(G).distanceTo(A) > Rg) { const d0 = G.clone().sub(tip).normalize(), dA = A.clone().sub(tip).normalize(), at = b => tip.clone().addScaledVector(d0.clone().lerp(dA, b).normalize(), L);
      if (wr(at(1)).distanceTo(A) <= Rg) { let lo = 0, hi = 1; for (let j = 0; j < 12; j++) { const m = (lo + hi) / 2; if (wr(at(m)).distanceTo(A) > Rg) lo = m; else hi = m; } G = at(hi); }
      else G = at(1); }   // 杖尖不動，握的地方離肩膀最近那邊（tipPath 會提早離地，走路時不會到這裡）
    { const M = B.sp || (B.sp = { G:{}, t:{}, w:{}, c:H3.clk }), dt = B.dt = (H3.clk || 0) - (M.c || 0); M.c = H3.clk || 0; if (H3.warm) M.G.x = null;
      const g = sprTo(M.G, G, P.spr, dt);
      G = g.sub(tip).setLength(L).add(tip);   // 杖一樣長
      if (H3.warm) M.w.x = null; const nd = B.last && wearNeed(RG, i, sx, B.last.W, G, k), q = nd ? sprTo(M.w, new T.Vector3(nd[0], nd[1], 0), P.wearS, dt) : null, n = P.wearN * k, gx = sx * G.x; B.wX = q ? q.x : 0;   // 衣服多寬照彈簧平滑；手腕要到 wX 由 handSolve 帶手肘往外，握把只跟著補（手腕本來就在握把裡面 wearIn）
      const cp = q ? clamp(Math.max(softPos(q.x + P.wearIn * k - gx, n), softPos(q.y - gx, n)), 0, Math.max(0, Math.min(WEAR.max * k, sx * tip.x - gx))) : 0; B.wP = cp;   // 杖尖不動，手最多到杖尖正上方，杖不會外八
      if (cp > 0) { G.x += sx * cp; const h = G.clone().sub(tip), u = Math.sqrt(L * L - h.x * h.x) / Math.max(1e-6, Math.hypot(h.y, h.z)); G.y = tip.y + h.y * u; G.z = tip.z + h.z * u; } }
    const pd = tip.clone().sub(G).normalize(); let Rh = rhOf(pd), Wt = G.clone().sub(gp.off.clone().applyQuaternion(Rh));   // 握的地方、杖的方向、手腕要到哪
    // 手臂兩節反算：手肘往外、往後下
    const aE = armAE(f)[0], ik = (w, sw) => { const D = w.clone().sub(A), n = Math.min(D.length(), (B.L1 + B.L2) * 0.999), dn = D.normalize(), a = (B.L1 * B.L1 - B.L2 * B.L2 + n * n) / (2 * n), hh = Math.sqrt(Math.max(0, B.L1 * B.L1 - a * a));
      const pe = new T.Vector3(sx * P.arm.pe[0], -Math.cos(aE), -Math.sin(aE)); pe.addScaledVector(dn, -pe.dot(dn)); { const bk9 = new T.Vector3().crossVectors(dn, new T.Vector3(1, 0, 0)).normalize(), c9 = ARMOUT.back - pe.dot(bk9); if (c9 > 0) pe.addScaledVector(bk9, c9); } pe.normalize(); const s2 = (sw || 0) - ARMOUT.deg * ka; if (s2) pe.applyAxisAngle(dn, sx * s2 * Math.PI / 180); return [A.clone().addScaledVector(dn, a).addScaledVector(pe, hh), A.clone().addScaledVector(dn, n)]; };   // 手肘照上臂該在的角度放（往前後擺），往外一點點；sw：再繞肩膀→手腕那條線轉幾度
    let [E, W2] = ik(Wt, B.hs ? B.hs[3] || 0 : 0);
    B.swM = armRoom(B, A, sw => ik(Wt, sw), k);
    if (gp.M0t) { let hs = null; for (let it = 0; it < 10; it++) { const Wc = W2, Wq = Wt; hs = handSolve(B, gp, A, sw => ik(Wq, sw)[0], Wc, pd, sx, G); Rh = hs.q; Wt = G.clone().sub(gp.off.clone().applyQuaternion(Rh)); [E, W2] = ik(Wt, hs.x[3]); if (it > 1 && W2.distanceTo(Wc) < 1e-3) break; } if (B.hs) B.hs1 = B.hs; B.hs = hs.x; }   // 手照前臂擺（handSolve），手腕位置變了手臂再反算
    aim(B.arm, E.x - A.x, E.y - A.y, E.z - A.z);
    if (gp.fa0) { const fa = W2.clone().sub(E).normalize(), R0 = new T.Quaternion().setFromUnitVectors(gp.fa0, fa), Q = R0.clone().invert().multiply(Rh), d = gp.fa0, tw = new T.Quaternion(d.x * (Q.x * d.x + Q.y * d.y + Q.z * d.z), d.y * (Q.x * d.x + Q.y * d.y + Q.z * d.z), d.z * (Q.x * d.x + Q.y * d.y + Q.z * d.z), Q.w).normalize(); setQ(B.fore, R0.multiply(tw)); }   // 前臂的轉（旋前）放在前臂骨上，手腕只剩屈伸、偏，不再擰
    else aim(B.fore, W2.x - E.x, W2.y - E.y, W2.z - E.z);
    setQ(B.handR, Rh);
    // 杖：握把中心放在手實際握到的地方（手臂伸不到時也是握在手裡），著地時杖往釘在地上的杖尖指
    const Ga = W2.clone().add(gp.off.clone().applyQuaternion(Rh)), pv = tip.clone().sub(Ga).normalize();
    if (H3.pdbg) H3.pdbg[i] = { f, tip:Ga.clone().addScaledVector(pv, L), G:G.clone(), Wt:Wt.clone(), W2:W2.clone(), L, k, sc };   // 測試掛鉤：杖尖、握的地方、手腕要到哪、手腕實際到哪（登山客座標）
    wearHand(RG, i, W2, Ga, pv, k);
    const wy = Ga.y + pv.y * L + h0 / sc, wt = H3.clk || 0;   // wy：杖尖離地面座標多高
    B.last = { wy, t:wt, G:Ga.clone(), d:pv.clone(), tip:Ga.clone().addScaledVector(pv, L), o:odo, w:sx * (B.wP || 0), W:W2.clone() };   // 這一格杖實際在哪（下一格接著用）
    const pl = e.poles[i], r = RG.root; H3.g.localToWorld(v.copy(Ga).addScaledVector(pv, -sl)); r.worldToLocal(v); pl.position.copy(v);   // 杖的骨頭：握把中心（手往下滑了 sl，握把中心就在手上面 sl）
    H3.g.localToWorld(v.copy(Ga).addScaledVector(pv, 1 - sl)); r.worldToLocal(v); pl.quaternion.setFromUnitVectors(AQ.v2 || (AQ.v2 = new T.Vector3(0, -1, 0)), v.sub(pl.position).normalize());
  }
}
// ───────── 登山杖腕帶套在手腕上（主人 2026-12-25：手從帶圈穿過去再握）：一條連續的扁帶，從握把頂出來 → 虎口 → 手背 → 繞過手腕靠手那端（袖口外面露出來的那段，所以穿雨衣也不用改）→ 手心 → 夾在手掌和握把之間回到握把頂。
// 照站好姿勢的手形繃著做一次，之後全靠骨頭帶著動（手掌、杖），手腕怎麼轉、杖在虎口怎麼轉都跟著，每格不用算。
// 套上幾成 RG.strapK＝[左, 右]，0～1：1＝套在手腕、0＝垂在握把旁（形狀照模型原本那條），中間＝從手腕往指尖滑出去再垂下來。動作程式每格給（試衣間 F3.rig.pose(rig, { strap:[左, 右] })，或動作回傳的 strap）；沒給就當 1。不管給多少，手離杖超過 off 就開始自動鬆開，再遠 far 公尺就全垂下
// w、th 帶子寬厚；gap 離手多遠；seg 一條分幾節；uv 貼圖上帶子的範圍；rg 握把半徑；top 帶子從握把哪裡出來（握的地方往上）；side、inn 兩股貼著握把的位置偏手背、偏手心多少。path 繞手的路線，一行＝[手腕往前幾公尺, 角度（0 手背、90 拇指、-90 小指、-180 手心）, 再鬆多少]
const STRAP = { w:0.013, th:0.0020, gap:0.002, seg:40, uv:[0.765, 0.829, 0.03, 0.73], rg:0.0205, top:0.068, side:1.2, inn:0.7, path:[[0.084, 68, 0.004], [0.068, 38, 0], [0.055, 12, 0], [0.046, -25, 0.001], [0.043, -90, 0.013], [0.047, -150, 0.004], [0.058, -178, 0.001], [0.072, -190, 0]],
  off:0.035, slip:0.05, out:0.165, loop:[0.05, 0.062], puff:0.02, mid:0.45, far:0.07, ink:0.008, inkF:0.005 };   // w 寬、th 厚、gap 離袖子、s 手背側／手心側沿手臂的位置（手腕＝0，往手指為正）、rg 握把半徑、top 上端在握把中心往上多少；off、slip：杖離開拳頭多遠（橫的、順著杖）就算不在手上（踩石階時手會沿著握把滑 4.6 公分，還握著，不能鬆）；out 滑出指尖時圈在手腕往前多遠、loop 那時圈的半徑（手心手背、拇指小指）、puff 滑過手掌時撐開多少、mid 套上幾成時剛好滑出指尖
// 腕帶每一節量好的位置：[順著手臂、往拇指、往手背（0.1 公釐）, 朝向的三個分量, 跟前臂幾成, 跟杖幾成（百分之一；剩下跟手掌）, 多寬（0.1 公釐）]，從手腕量。圈繞在手腕上（袖口和手掌根中間那一小段，2026-12-27；原本套在手掌根），多半跟前臂走，手腕怎麼彎都還圈著手腕；那一段收窄，因為袖口和手掌根中間只放得下這麼寬。照新握把和定案的手算，走路、上下石階、停步都不碰手、袖口、雨衣和握把。節數（seg）或手形改了要重算；不是 41 節就照舊算
const STRAPFIT = [[1117,703,-169,-6,-15,99,0,100,130],[1069,645,-102,-8,8,99,0,85,130],[1020,585,-39,-10,35,93,0,71,130],[970,523,21,-11,57,81,0,57,130],[909,465,76,-9,68,72,1,40,129],[838,417,128,-6,74,67,4,20,127],[758,386,179,-3,78,62,11,1,123],[668,373,221,-2,80,61,21,0,117],[573,361,252,-1,79,61,35,0,108],[481,343,282,0,76,66,50,0,99],[400,290,305,0,68,74,63,0,91],[343,218,341,0,53,85,72,0,85],[315,130,380,0,32,95,77,0,82],[304,34,404,0,8,100,79,0,81],[301,-65,397,0,-17,99,80,0,80],[300,-160,367,0,-40,92,80,0,80],[300,-247,317,0,-61,79,80,0,80],[295,-329,257,0,-78,62,80,0,80],[290,-393,176,0,-91,41,80,0,80],[285,-436,79,0,-98,18,80,0,80],[285,-447,-28,0,-100,-6,80,0,80],[285,-432,-133,0,-96,-29,80,0,80],[285,-388,-230,0,-86,-51,80,0,80],[285,-318,-312,0,-71,-70,80,0,80],[285,-233,-377,0,-52,-85,80,0,80],[286,-135,-421,0,-30,-95,80,0,80],[288,-30,-441,0,-6,-100,80,0,80],[296,74,-421,0,18,-98,78,0,81],[320,173,-388,0,41,-91,74,0,83],[384,244,-353,-2,56,-83,65,0,90],[484,267,-340,-17,58,-80,50,0,99],[586,268,-352,-23,62,-75,36,0,108],[686,262,-376,6,72,-69,21,0,117],[767,235,-356,27,83,-49,8,0,100],[833,242,-330,-22,88,-43,1,0,100],[878,292,-297,-69,60,-40,0,3,100],[909,372,-265,-92,27,-29,0,13,120],[912,474,-236,-99,-3,-14,0,33,125],[897,589,-222,-100,-4,2,0,53,130],[902,700,-238,-99,17,2,0,77,130],[924,757,-318,-98,8,16,0,100,130]];
// 手掌、手指的描邊往後推 HANDINK 公尺：拇指和手心摺縫裡的描邊本來會穿出皮膚，變成黑色碎片
const HANDINK = 0.02;
function handInk(RG){
  RG.handInk = 1; const g = RG.skin && RG.skin.geometry; if (!g) return; const sk = RG.skin.skeleton, hs = new Set(); for (let i = 0; i < 2; i++) if (RG[i] && RG[i].hand) RG[i].hand.traverse(b => { const z = sk.bones.indexOf(b); if (z >= 0) hs.add(z); });
  const n = g.attributes.position.count, A = g.attributes.inkBack || new T.BufferAttribute(new Float32Array(n), 1), si = g.attributes.skinIndex, sw = g.attributes.skinWeight, f = sw.array instanceof Uint8Array ? 255 : sw.array instanceof Uint16Array ? 65535 : 1;
  for (let q = 0; q < n; q++) { let w = 0; for (let j = 0; j < 4; j++) if (hs.has(si.array[q * 4 + j])) w += sw.array[q * 4 + j] / f; if (w > 0.5) A.array[q] = Math.max(A.array[q], HANDINK / 0.12); }
  A.needsUpdate = true; g.setAttribute('inkBack', A);
}
function strapTick(RG){
  if (!RG.handInk) handInk(RG);
  const e = H3.gear && H3.gear.pole; if (!e || !e.poles || !e.strapSrc || !RG.gripFixed) return;
  if (!H3.act && !e.strapRel) strapBuild(RG, e); if (!e.strapRel) return;
  const K = RG.strapK || (H3.act && H3.act.strap) || null;
  for (let i = 0; i < 2; i++) { const R = e.strapRel[i], hb = RG[i].hand; if (!R || !hb) continue; 
    hb.updateWorldMatrix(true, false); e.poles[i].updateWorldMatrix(true, false); const p = AQ.v.setFromMatrixPosition(e.poles[i].matrixWorld); hb.worldToLocal(p); p.sub(R.p); const a = p.dot(R.ax), far = Math.max(0, Math.abs(a) - STRAP.slip, Math.sqrt(Math.max(0, p.lengthSq() - a * a)) - STRAP.off);
    const k = Math.min(K && K[i] != null ? clamp(K[i], 0, 1) : 1, clamp(1 - far / STRAP.far, 0, 1));   // 手離杖太遠：帶子不夠長，一定要鬆開（不會被拉長）
    strapPut(RG, e, i, k); }
}
// 第 i 隻手的帶子擺成「套上 k 成」。k＝1：全靠骨頭帶（不用每格算）；其他：每一節的中心在 套著、滑出指尖、垂著 三個位置之間走一條平順的線，算好寫成跟著杖的座標
function strapPut(RG, e, i, k){
  const B = e.strapRel[i], g = e.strapOn.geometry, A = g.attributes; if (B.k === k && (k === 1 || k === 0)) return; B.k = k;
  const n0 = B.v0, n1 = B.v1, pk = B.pk; if (k === 1) { A.position.array.set(B.P, n0 * 3); A.normal.array.set(B.N, n0 * 3); A.skinIndex.array.set(B.Si, n0 * 4); A.skinWeight.array.set(B.Sw, n0 * 4); }
  else { const S = STRAP, sk = e.strapOn.skeleton, bm = e.strapOn.bindMatrix, pl = e.poles[i], v = new T.Vector3(), q = new T.Vector3(), m = new T.Matrix4(), m2 = new T.Matrix4(); pl.updateWorldMatrix(true, false); const pi = m.copy(pl.matrixWorld).invert().clone(), hb = RG[i].hand; hb.updateWorldMatrix(true, false);
    const M4 = {}, bw = b => M4[b] || (sk.bones[b].updateWorldMatrix(true, false), M4[b] = new T.Matrix4().multiplyMatrices(pi, sk.bones[b].matrixWorld).multiply(sk.boneInverses[b]).multiply(bm)), H = bw(B.hk);
    const cr = (a, b, c) => { if (k >= S.mid) { const t = (1 - k) / (1 - S.mid), h = t * t * (3 - 2 * t), d = t * t * (t - 1) * 0.5; return a.clone().multiplyScalar(1 - h).addScaledVector(b, h).addScaledVector(c, d).addScaledVector(a, -d); } const t = 1 - k / S.mid, h = t * t * (3 - 2 * t), d = t * (1 - t) * (1 - t) * 0.5; return b.clone().multiplyScalar(1 - h).addScaledVector(c, h).addScaledVector(c, d).addScaledVector(a, -d); };
    const bow = k > S.mid ? Math.sin(Math.PI * (1 - k) / (1 - S.mid)) * S.puff : 0;
    B.all.forEach(p => { const c = new T.Vector3(), nm = new T.Vector3(); for (const [b, w] of p.W) { c.addScaledVector(v.copy(p.c).applyMatrix4(bw(b)), w); nm.addScaledVector(q.copy(p.nm).transformDirection(bw(b)), w); }
      const mm = p.m.clone().applyMatrix4(H).lerp(B.top, p.e), mn = q.copy(p.nm).transformDirection(H).clone();   // 滑出指尖時：圈跟著手，兩頭拉到握把頂
      p.pc = cr(c, mm, p.h).addScaledVector(nm, bow * (1 - p.e)); p.pn = cr(nm.normalize(), mn, p.hn).normalize(); });
    strapBand(B.all.map(p => ({ c:p.pc.applyMatrix4(B.Pb), nm:p.pn.transformDirection(B.Pb), w:lerp(S.w, p.w, k) })), false).forEach(([c, q], x) => { A.position.setXYZ(n0 + x, c.x, c.y, c.z); A.normal.setXYZ(n0 + x, q.x, q.y, q.z); A.skinIndex.setXYZW(n0 + x, pk, 0, 0, 0); A.skinWeight.setXYZW(n0 + x, 1, 0, 0, 0); }); }
  for (const a of ['position', 'normal', 'skinIndex', 'skinWeight']) A[a].needsUpdate = true;
}
// 一條帶子的每一節四個角（轉角共用，描邊不會裂開）：[位置, 法線]
function strapBand(L, closed){
  const S = STRAP, n = L.length, o = []; let lb = null;
  L.forEach((p, k) => { const A = L[k ? k - 1 : closed ? n - 2 : 0].c, C = L[k < n - 1 ? k + 1 : closed ? 1 : n - 1].c, t = C.clone().sub(A).normalize(), nn = p.nm.clone().addScaledVector(t, -p.nm.dot(t)).normalize(), bb = new T.Vector3().crossVectors(t, nn); if (bb.lengthSq() < 0.5) bb.copy(lb || bb); lb = bb;
    for (const [x, y] of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) o.push([p.c.clone().addScaledVector(bb, x * (p.w || S.w) / 2).addScaledVector(nn, y * S.th / 2), bb.clone().multiplyScalar(x).addScaledVector(nn, y).normalize()]); });
  return o;
}
const TRI6 = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0.5, 0.5, 0], [0, 0.5, 0.5], [0.5, 0, 0.5], [0.34, 0.33, 0.33]];
function strapBuild(RG, e){
  const S = STRAP, body = RG.skin, sk = body.skeleton, bi = sk.boneInverses, V = (x, y, z) => new T.Vector3(x, y, z), Pv = [], Nv = [], Uv = [], Si = [], Sw = [], Ix = [], Ib = [], inv = [], nb = sk.bones.length, m4 = new T.Matrix4();
  e.strapRel = []; e.relQ = [0, 1].map(i => { const hb = RG[i] && RG[i].hand, pl = e.poles[i]; return hb && pl ? hb.getWorldQuaternion(new T.Quaternion()).invert().multiply(pl.getWorldQuaternion(new T.Quaternion())) : null; });   // 做帶子那一格（走路）手和杖的相對轉角：做動作時杖照這個跟手轉（帶子也是那一格做的，一起對得上）
  const toG = new T.Matrix4().copy(body.bindMatrix).invert();   // 骨架的站好姿勢 → 身體網格的座標
  for (let i = 0; i < 2; i++) { const B = RG[i], hk = sk.bones.indexOf(B.hand), fk = sk.bones.indexOf(B.fore.b); B.hand.updateWorldMatrix(true, true); e.poles[i].updateWorldMatrix(true, false);
    const rel = new T.Matrix4().copy(B.hand.matrixWorld).invert().multiply(e.poles[i].matrixWorld), Hb = new T.Matrix4().multiplyMatrices(toG, m4.copy(bi[hk]).invert()), Pb = Hb.clone().multiply(rel);
    inv.push(new T.Matrix4().multiplyMatrices(body.bindMatrix, Pb).invert()); const v0 = Pv.length / 3; e.strapRel[i] = { p:V().setFromMatrixPosition(rel), ax:V(0, 1, 0).transformDirection(rel) };
    const o = V().setFromMatrixPosition(Hb), G = V().setFromMatrixPosition(Pb), yb = V(0, 1, 0).transformDirection(Pb), ax = o.clone().sub(V().setFromMatrixPosition(m4.copy(bi[fk]).invert().premultiply(toG))).normalize();
    // 手的三個方向：ax 前臂往手、u 往拇指（杖頂那邊）、d 往手背。手形照現在握著杖的樣子量（換回站好姿勢、以手掌骨為準），邊上再補點才不會漏掉大三角形
    const u = yb.clone().addScaledVector(ax, -yb.dot(ax)).normalize(), d = V().crossVectors(ax, u), pts = [], v = V(), pa = body.geometry.attributes.position, ix = body.geometry.index.array, si = body.geometry.attributes.skinIndex, sw = body.geometry.attributes.skinWeight, wm = sw.array instanceof Uint8Array ? 255 : sw.array instanceof Uint16Array ? 65535 : 1, hs = new Set(), near = new Map(), toR = Hb.clone().multiply(m4.copy(B.hand.matrixWorld).invert()).multiply(body.matrixWorld); let sd = 0;
    B.hand.traverse(b => { const z = sk.bones.indexOf(b); if (z >= 0) hs.add(z); }); hs.add(fk);   // 只算手掌、手指、前臂骨頭帶的點
    for (let q = 0; q < pa.count; q++) { if (v.fromBufferAttribute(pa, q).distanceToSquared(o) > 0.04) continue; let w = 0; for (let j = 0; j < 4; j++) if (hs.has(si.array[q * 4 + j])) w += sw.array[q * 4 + j]; if (w < 0.5 * wm) continue; const c = v.clone(); body.boneTransform(q, c); c.applyMatrix4(toR); near.set(q, c); }
    const add = c => { v.copy(c).sub(o); const s = v.dot(ax); if (s < 0.03 || s > 0.13 || v.lengthSq() > 0.02) return; pts.push({ s, x:v.dot(d), y:v.dot(u) }); sd += v.dot(d) - (G.x - o.x) * d.x - (G.y - o.y) * d.y - (G.z - o.z) * d.z; };
    for (let q = 0; q < ix.length; q += 3) { const A = near.get(ix[q]), Bb = near.get(ix[q + 1]), C = near.get(ix[q + 2]); if (!A || !Bb || !C) continue; for (const [a, b, c] of TRI6) add(V().addScaledVector(A, a).addScaledVector(Bb, b).addScaledVector(C, c)); }
    if (pts.length < 8) continue; if (sd < 0) { d.negate(); pts.forEach(p => { p.x = -p.x; }); }
    // 手腕前後 s 的地方、角度 t（0 手背、90° 拇指、-90° 小指、-180° 手心）的手有多厚（外包的形狀，帶子是繃在外面的）
    const rad = (s, t) => { let r = 1e9; for (let a = -8; a <= 8; a++) { const A = t + a * 0.13, c = Math.cos(A), z = Math.sin(A); let mx = 0; for (const p of pts) { const w = Math.abs(p.s - s); if (w < S.w * 0.7) mx = Math.max(mx, p.x * c + p.y * z); } r = Math.min(r, mx / Math.cos(a * 0.13)); } return r; };
    // 路線：握把頂 → 虎口 → 手背 → 繞過手腕（小指那邊鬆鬆垂一點）→ 手心 → 手掌和握把中間 → 握把頂
    const hc = o.clone().addScaledVector(ax, 0.075).sub(G), m = hc.addScaledVector(yb, -hc.dot(yb)).normalize(), on = (y, q) => G.clone().addScaledVector(q, S.rg + S.th / 2).addScaledVector(yb, y), D = Math.PI / 180, md = m.clone().addScaledVector(d, S.side).normalize(), mi = m.clone().addScaledVector(d, -S.inn).normalize();
    const hug = S.path.map(([s, t, ex]) => { const nm = d.clone().multiplyScalar(Math.cos(t * D)).addScaledVector(u, Math.sin(t * D)); return { c:o.clone().addScaledVector(ax, s).addScaledVector(nm, rad(s, t * D) + S.gap + S.th / 2 + ex), nm }; });
    const K = [{ c:on(S.top, md), nm:md }].concat(hug, [{ c:on(0.006, mi), nm:mi }, { c:on(0.028, mi), nm:mi }, { c:on(S.top, mi), nm:mi }]), cv = new T.CatmullRomCurve3(K.map(k => k.c), false, 'centripetal'), n = S.seg, all = [], pk = nb + i;
    // 平均取點、再把彎的地方磨順
    for (let k = 0; k <= n; k++) { const t = cv.getUtoTmapping(k / n), x = Math.min(K.length - 1.0001, t * (K.length - 1)), a = Math.floor(x); all.push({ c:cv.getPoint(t), nm:K[a].nm.clone().lerp(K[a + 1].nm, x - a).normalize(), x }); }
    const nh = hug.length, out = p => { if (p.x < 0.45 || p.x > nh + 0.2) return; const q = p.c.clone().sub(o), s = q.dot(ax), x = q.dot(d), y = q.dot(u), r = Math.hypot(x, y), t = Math.atan2(y, x), R = (rad(s, t) + S.gap + S.th / 2) * (1 - 0.35 * clamp(1.1 - p.x, 0, 1)); if (r < R) p.c.addScaledVector(d, Math.cos(t) * (R - r)).addScaledVector(u, Math.sin(t) * (R - r)); };
    for (let z = 0; z < 6; z++) { all.forEach(out); const q = all.map(p => [p.c.clone(), p.nm.clone()]); for (let k = 1; k < n; k++) { all[k].c.lerp(q[k - 1][0].clone().add(q[k + 1][0]).multiplyScalar(0.5), 0.5); all[k].nm.lerp(q[k - 1][1].clone().add(q[k + 1][1]).normalize(), 0.5).normalize(); } } all.forEach(out);
    if (STRAPFIT.length === all.length) all.forEach((p, k) => { const f = STRAPFIT[k], z = (a, b, c, m) => V().addScaledVector(ax, a * m).addScaledVector(u, b * m).addScaledVector(d, c * m); p.c = z(f[0], f[1], f[2], 1e-4).add(o); p.nm = z(f[3], f[4], f[5], 1).normalize(); p.f = f[6] / 100; p.a = f[7] / 100; p.w = f[8] * 1e-4; });   // 用量好的路線
    all.forEach(p => { const fit = p.a != null, a = fit ? p.a : p.x < 1.2 ? 1 - p.x / 1.2 : clamp(p.x - nh - 2, 0, 1), f = fit ? p.f : 0; p.w = p.w || S.w; p.W = [[hk, (1 - a) * (1 - f)], [fk, (1 - a) * f], [pk, a]].filter(q => q[1] > 0); });   // 兩頭跟杖，繞手腕那圈多半跟前臂，其他跟手掌
    let len = 0; const L = all.map((p, k) => k ? (len += p.c.distanceTo(all[k - 1].c)) : 0);
    strapBand(all, false).forEach(([c, q], x) => { const p = all[x >> 2]; Pv.push(c.x, c.y, c.z); Nv.push(q.x, q.y, q.z); Uv.push((x & 3) % 3 ? S.uv[1] : S.uv[0], lerp(S.uv[2], S.uv[3], L[x >> 2] / len)); for (let j = 0; j < 4; j++) { Si.push(p.W[j] ? p.W[j][0] : 0); Sw.push(p.W[j] ? p.W[j][1] : 0); } Ib.push(p.x < 0.6 || p.x > nh + 0.3 ? S.ink / 0.12 : -S.inkF / 0.12); });   // 貼著握把那兩段的描邊往後推，貼著手的往前拉（不會被手背切成鋸齒）
    for (let k = 1; k <= n; k++) for (let j = 0; j < 4; j++) { const a = v0 + (k - 1) * 4 + j, b = v0 + (k - 1) * 4 + (j + 1) % 4; Ix.push(a, b, a + 4, b, b + 4, a + 4); }
    { const z = v0 + n * 4; Ix.push(v0, v0 + 2, v0 + 1, v0, v0 + 3, v0 + 2, z, z + 1, z + 2, z, z + 2, z + 3); }
    // 滑出指尖（m，站好姿勢的座標、跟著手）和垂著（h、hn，杖的座標）兩個形狀。垂著的照模型原本那條帶子的中線，轉到手的那一邊
    const Pi = Pb.clone().invert(), ml = m.clone().transformDirection(Pi), rot = new T.Quaternion().setFromAxisAngle(V(0, 1, 0), Math.atan2(-ml.x, -ml.z)), hl = strapHang(e.strapSrc.geometry), R = e.strapRel[i], hm = V(); hl.forEach(p => hm.add(p)); hm.divideScalar(hl.length).applyQuaternion(rot);
    const hang = t => { const x = t * (hl.length - 1), a = Math.min(hl.length - 2, Math.floor(x)); return hl[a].clone().lerp(hl[a + 1], x - a).applyQuaternion(rot); }; R.top = on(S.top, mi).applyMatrix4(Pi);
    all.forEach((p, k) => { const f = k / n, t = Math.PI / 2 - f * TAU; p.e = 1 - sm(clamp(Math.min(f, 1 - f) / 0.16, 0, 1)); p.m = o.clone().addScaledVector(ax, S.out).addScaledVector(d, Math.cos(t) * S.loop[0]).addScaledVector(u, Math.sin(t) * S.loop[1]); p.h = hang(f); p.hn = p.h.clone().sub(hm).normalize(); });
    const v1 = Pv.length / 3; Object.assign(R, { k:1, ring:all, all, Pb, hk, pk, v0, v1, P:Pv.slice(v0 * 3), N:Nv.slice(v0 * 3), Si:Si.slice(v0 * 4), Sw:Sw.slice(v0 * 4) }); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(Pv, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(Nv, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(Uv, 2)); g.setAttribute('skinIndex', new T.Uint16BufferAttribute(Si, 4)); g.setAttribute('skinWeight', new T.Float32BufferAttribute(Sw, 4)); g.setAttribute('inkBack', new T.Float32BufferAttribute(Ib, 1)); g.setIndex(Ix);
  const sk2 = new T.Skeleton(sk.bones.concat(e.poles), bi.concat(inv)), m = new T.SkinnedMesh(g, new T.MeshToonMaterial({ map:e.strapSrc.material.map, gradientMap:toonGM(), skinning:true })), ik = new T.SkinnedMesh(g, inkMat(true, HK.inkW * 0.7 / RG.k)); e.strapOn = m; e.strapMs = [m, ik];
  for (const x of e.strapMs) { x.frustumCulled = false; x.bind(sk2, body.bindMatrix); body.parent.add(x); x.position.copy(body.position); x.quaternion.copy(body.quaternion); x.scale.copy(body.scale); e.objs.push(x); }
}
// 模型原本那條帶子的中線（杖的座標）：貼圖座標 v 一樣的點是同一節；左右兩邊的 v 是對折的，左邊由上往下、右邊由下往上接成一圈
function strapHang(g){
  const p = g.attributes.position, u = g.attributes.uv, M = new Map(); for (const i of new Set(g.index.array)) { const k = Math.round(u.getY(i) * 1000); if (!M.has(k)) M.set(k, []); M.get(k).push(new T.Vector3().fromBufferAttribute(p, i)); }
  const A = [], B = [], av = a => a.reduce((s, x) => s.add(x), new T.Vector3()).divideScalar(a.length);
  Array.from(M.keys()).sort((a, b) => a - b).forEach(k => { const a = M.get(k), xs = a.map(q => q.x), wide = Math.max(...xs) - Math.min(...xs) > 0.05, n = a.filter(q => q.x < 0), r = a.filter(q => q.x >= 0); if (wide) { A.push(av(n)); B.push(av(r)); } else { const c = av(a); (c.x < 0 ? A : B).push(c); } });
  return A.concat(B.reverse());
}
let GM = null;
function toonGM(){
  if (!GM) { GM = new T.DataTexture(new Uint8Array([185, 185, 185, 228, 228, 228, 255, 255, 255, 255, 255, 255]), 4, 1, T.RGBFormat); GM.minFilter = GM.magFilter = T.NearestFilter; GM.needsUpdate = true; }
  return GM;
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
  const cs = shrinkImg(cv, TEXS.atlas), t = new T.CanvasTexture(cs); t.encoding = T.sRGBEncoding; t.anisotropy = 4; ST.texMB += cs.width * cs.height * 4 * 1.34 / 1048576;
  // 筆觸合圖：一格 116×248（最後一格純白只要一小條），先塗墊底的顏色（圖上透明的地方不會變黑）再畫裁下來的那一塊；格子布：直的橫的各蓋一層半透明的深色條
  const pv = document.createElement('canvas'), pc = {}; pv.width = 512; pv.height = 256; const pg = pv.getContext('2d');
  PAINT.forEach((a, k) => { const px = 4 + k * 124, c = psrc[k], w = a[0] === 'plain' ? 8 : 116; pg.fillStyle = a[6]; pg.fillRect(px - 4, 0, w + 8, 256); if (a[1]) pg.drawImage(c, c.width * a[2], c.height * a[3], c.width * a[4], c.height * a[5], px, 4, 116, 248);
    if (a[0] === 'plaid') { pg.fillStyle = 'rgba(50,12,14,0.52)'; for (let q = 0; q < 8; q += 2) pg.fillRect(px - 4 + q * 15.5, 0, 15.5, 256); for (let q = 0; q < 16; q += 2) pg.fillRect(px - 4, q * 16, 124, 16); }
    pc[a[0]] = { u0:(px + 2) / 512, u1:(px + w - 2) / 512, v0:1 - 248 / 256, v1:1 - 8 / 256 }; });
  const pt = new T.CanvasTexture(pv); pt.encoding = T.sRGBEncoding; ST.texMB += 512 * 256 * 4 * 1.34 / 1048576; PT = { t:pt, c:pc };
  // 樹幹、石頭、登山客：明暗分三階（像手繪上色的色塊），只畫正面（描邊靠翻面的外殼）
  MAT = new T.MeshToonMaterial({ vertexColors:true, gradientMap:toonGM(), map:pt });
  ATL = { t, c:cells }; BMAT = new T.MeshBasicMaterial({ map:t, vertexColors:true, alphaTest:0.4, side:T.DoubleSide });
  return true;
}
function init(cv){
  cv3 = document.createElement('canvas'); cv3.className = 'cv3d'; cv3.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none';
  if (!HERO) { const after = cv.parentNode.querySelector('.cvgl') || cv; after.parentNode.insertBefore(cv3, after.nextSibling); }   // 3D 登山客的畫布不放上網頁：trail.js 每格把它貼進登山畫面
  cv3.live = true;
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
// 3D 登山客：trail.js 畫到登山客時叫，把人（連腳底接觸影、身體影子）畫在一張透明的小畫布上，回傳貼在畫面哪裡。腳底的位置、每公尺幾像素照原本那個人（hero.sx、hero.sy、hero.u），
// 鏡頭平視、地平線對齊原本的畫面，所以大小、遠近跟原本的人一樣；走路、爬階梯的動作照 trail.js 算的步伐
let HGID = null, slowT = 0, slowN = 0, heroT = 0, heroS = null;   // heroS：上一次擺 3D 的人是遊戲時間第幾秒
F3.hk = function(){ return { H3, GLB, T, heroY, at, ST, tAt, cam, SH3, HA }; };   // 測試掛鉤：量登山客的關節角度、腳底位置
F3.gearTest = function(g){ if (H3) H3.gearFix = g || null; };   // 測試用：指定穿哪些裝備（null＝照存檔）
// ───────── 登山途中的動作：遊戲原本什麼時候停下來做什麼（trail.js 的 gait.act、登頂），就在那時候做 3D 的動作，不新增時機 ─────────
// on：哪些動作開著（還沒定版的先關，關著就只是站著；bench 關著時坐長椅照舊用手繪的整張圖）。of：手繪的動作圖 → 3D 動作（關著的、檔案裡還沒有的先站著待機；look：看右邊，look_l：看左邊；開心小跳、戴頭盔沒有 3D 動作，站著）
// need：這次停留從開始收腳到起步至少要幾秒才做，不夠就站著待機（0＝不管多短都做）；walk：hero.mv 小於多少算停下來；from：遊戲叫停後第幾秒，最後一步開始收腳（還在跨步時不開始，動作從這裡算第 0 秒）；fast：做一次的動作比遊戲停下來的時間長時，照比例加快到剛好做完；photo：登頂照拍歡呼做到幾成的樣子
const HA = { on:{ idle:true, cheer:true, drink:true, tired:true, wave:true, bench:false, look:true, look_l:true, wipe:false }, of:{ breath:'tired', drink:'drink', look:'look', wipe:'wipe', hop4:'idle', helmet:'idle' }, need:{ drink:2 }, no:{ drink:['pack_frame_rain'] }, walk:0.3, photo:0.4, mv:0, from:null, free:false, up:0.3, cur:null, ask:null, topped:false, end:false };   // free：右手等一下要放開杖（喝水），右杖先插到身側，插好（B.set）、身體站直到剩 up 成才開始做（動作一開始手還握著，真的放手時已經站直）；no：背這幾種包時不做（背架背包加雨衣：抽水壺時雨衣會插進背架約 2 公釐），站著休息就好；end：走到山頂了；topped：山頂的歡呼做完了
F3.act = function(id){ if (HA.on[id]) HA.ask = id; };   // 做一次某個動作（揮手：遊戲現在沒有自己揮手的時機，先留著入口）
// 山頂的歡呼還要幾秒才做完（還沒開始＝整段長度）；沒有要做（手繪的登山客、做完了、登山畫面沒在畫）是 0。登頂畫面（game.js arrive）等它做完才出來
F3.cheerLeft = function(){
  const M = SX.moves3d; if (!HERO || ST.off || !H3 || !H3.ok || !HA.end || HA.topped || !HA.on.cheer || !M.has('cheer') || performance.now() - heroT > CHEER_IDLE) return 0;
  const A = M.ACTS.find(a => a.id === 'cheer'), C = HA.cur; return Math.max(0, A.dur + A.back - (C && C.id === 'cheer' ? C.t : 0));
};
const CHEER_IDLE = 1000;   // 登山客超過幾毫秒沒畫（切到別的畫面、切到背景）就不用等歡呼
F3.sits = function(){ return HA.on.bench && !!H3 && !!H3.ok && !ST.off; };   // 坐長椅是不是也用 3D
function heroAct(s, hr, dt){
  const M = SX.moves3d, meta = id => M.ACTS.find(a => a.id === id), top = s.frac >= 0.999 && hr.mv < HA.walk, C = HA.cur;
  HA.end = s.frac >= 0.999; if (!top) HA.topped = false; if (!G.act) { HA.from = null; HA.free = false; }
  if (!(s.dt > 0) && top && HA.on.cheer && M.has('cheer')) return { act:'cheer', t:meta('cheer').dur * HA.photo };   // 登頂照：這一格直接擺歡呼的樣子，正在做的動作不動
  const hout = id => meta(id).out || M.backOut; let want = null, t = null;   // hout：這個動作收回站姿幾秒（動作自己有寫 out 就照它）
  if (s.rest) want = C && C.id === 'benchidle' || (C && C.id === 'bench' && C.t >= meta('bench').dur) ? 'benchidle' : 'bench';
  else if (G.act) { want = HA.of[G.act.replace(/^hiker_(rain_)?/, '')] || null; const B = H3.rig && H3.rig[1]; HA.free = want === 'drink'; if (HA.from == null && H3.mvTp === 0 && (!HA.free || ((H3.mvR || 0) <= HA.up && (!B || !B.tp || B.set)))) HA.from = G.actT; if (want === 'look' && G.actF) want = 'look_l'; if (want && (!(HA.on[want] && M.has(want)) || (HA.no[want] && H3.gear && H3.gear.pack && HA.no[want].includes(H3.gear.pack.id)) || G.actDur - HA.from < HA.need[want])) want = 'idle'; const A = want && meta(want);
    if (HA.from == null) want = null; else if (A && A.once) t = (G.actT - HA.from) * (A.dur + A.back) / (G.actDur - HA.from); else if (A && G.actDur - G.actT < hout(want)) want = null; }   // 還在跨步：照走，不開始。做一次的動作：從收腳開始到遊戲叫走，剛好做完；一直重複的：提早收，走起來時剛好收完
  else if (HA.ask && H3.mvTp === 0) want = HA.ask;
  else if (top) want = HA.topped ? 'idle' : 'cheer';
  else if (hr.mv < HA.walk && !(hr.mv > HA.mv)) want = 'idle';   // 正要起步（mv 往上）就不再開始待機
  HA.mv = hr.mv;
  if (want && !(HA.on[want === 'benchidle' ? 'bench' : want] && M.has(want))) want = null;
  if (C && (C.id !== want || C.out) && !(C.id === 'bench' && want === 'benchidle')) { C.t += dt; C.out = (C.out || 0) + dt; if (C.out < hout(C.id) && !(meta(C.id).once && C.t >= meta(C.id).dur + meta(C.id).back)) return { act:C.id, t:C.t, out:C.out }; HA.cur = null; return null; }   // 換動作、收到一半又要做同一個：先把現在這個收回站姿
  if (!want) { HA.cur = null; return null; }
  // 做一次的動作（喝水、擦汗）：這次停幾秒（actDur）是 trail.js 開始停的那刻就決定好的，整段（含收回站姿）照它伸縮；手臂表也查同一個 t，不另外算時間
  const N = C && C.id === want ? C : (HA.cur = { id:want, t:want === 'benchidle' && C ? meta(want).in : 0 }), A = meta(want); N.out = null; N.t = t != null ? t : N.t + dt;   // 坐下後接著坐著：不從站姿重新換過去，直接接上
  if (A.once && !s.rest && N.t >= A.dur + A.back) { HA.cur = null; if (want === HA.ask) HA.ask = null; else if (want === 'cheer') HA.topped = true; return null; }
  return { act:N.id, t:N.t };
}
// ───────── 3D 登山客的影子（疊在手繪地面上的畫法）─────────
// 腳底接觸影：每隻腳底下一小塊深的，腳離地越高越淡、越散。身體影子：整個人（含背包、登山杖）照太陽方向壓到地面上，落在每一階踏面、坡面上；
// 地面高度跟 trail.js 畫地面用同一份（tAt：階梯一階一階、坡照坡度），太陽方向、長短、陰天多淡也照 trail.js 的影子（geo().shd），跟路旁東西的影子同一個方向
// n：地面高度取幾個點（每 dz 公尺一個，登山客前後各一半）；a：身體影子多深；foot：接觸影寬、長（公尺）、多深、腳抬多高就淡掉、抬起來放大幾倍、sun 有太陽影子時留幾成（兩種疊起來才不會太黑）、rows 前後切幾排（每排貼著地面，坡地跟著斜）、edge 地面比這個還陡就是階緣，影子到那裡為止；night：晚上身體影子留幾成（只剩頭燈，沒有太陽）、contact 晚上接觸影留幾成
const SHADOW3 = { n:96, dz:0.05, a:0.55, col:0x1e140e, lift:0.003, foot:{ w:0.46, l:0.7, a:0.85, sun:0.6, fade:0.1, grow:1.8, rows:12, edge:1.5 }, night:0, nightFoot:0.7 };
let SH3 = null;
function shadowBlob(){ const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.45, 'rgba(255,255,255,0.75)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); const t = new T.CanvasTexture(c); return t; }
function shadowInit(){
  const S = SHADOW3, n4 = S.n / 4, U = { gH:{ value:Array.from({ length:n4 }, () => new T.Vector4()) }, uL:{ value:new T.Vector3(0, -1, 0) }, uM:{ value:new T.Matrix4() }, uMi:{ value:new T.Matrix4() } };
  const f = v => v.toFixed(4), pick = 'vec4(equal(vec4(float(K - K / 4 * 4)), vec4(0.0, 1.0, 2.0, 3.0)))';
  const mat = new T.MeshBasicMaterial({ color:S.col, transparent:true, opacity:S.a, depthWrite:false, depthTest:true, skinning:true, stencilWrite:true, stencilRef:1, stencilFunc:T.NotEqualStencilFunc, stencilZPass:T.ReplaceStencilOp });   // 同一個地方只壓暗一次（身體、手、背包疊在一起不會更黑）
  mat.onBeforeCompile = sh => { Object.assign(sh.uniforms, U);
    sh.vertexShader = 'uniform vec4 gH[' + n4 + '];\nuniform vec3 uL;\nuniform mat4 uM;\nuniform mat4 uMi;\n'
      + 'float gK(int K){ return dot(gH[K / 4], ' + pick + '); }\n'
      + 'float gAt(float z){ float x = clamp(z / ' + f(S.dz) + ' + ' + f(S.n / 2) + ', 0.0, ' + f(S.n - 1.001) + '); float i = floor(x); int a = int(i); return mix(gK(a), gK(a + 1), x - i); }\n'
      + sh.vertexShader.replace('#include <project_vertex>', 'vec4 pw = modelMatrix * vec4(transformed, 1.0), pl = uMi * pw; float t = pl.y - gAt(pl.z); for (int k = 0; k < 4; k++) t = pl.y - gAt(pl.z + uL.z * t); pl.xyz += uL * max(t, 0.0); pl.y = gAt(pl.z) + ' + f(S.lift) + '; vec4 mvPosition = viewMatrix * (uM * pl); gl_Position = projectionMatrix * mvPosition;');
  };
  const tex = shadowBlob(), foot = [0, 1].map(() => { const m = new T.Mesh(new T.PlaneGeometry(1, 1, 1, S.foot.rows), new T.MeshBasicMaterial({ map:tex, side:T.DoubleSide, color:new T.Color(S.col).convertSRGBToLinear(), transparent:true, depthWrite:false, depthTest:true })); m.matrixAutoUpdate = false; m.renderOrder = -3; m.frustumCulled = false; scene.add(m); return m; });   // 要比深度：人先畫好，影子不會蓋到鞋子、小腿上
  SH3 = { U, mat, foot, M:new T.Matrix4(), Mi:new T.Matrix4(), v:new T.Vector3(), w:new T.Vector3(), q:new T.Quaternion(), one:new T.Vector3(1, 1, 1), tw:new WeakSet(), h:[0, 0] };   // h：兩隻腳離地多高（測試看得到）
}
// 一隻腳的影子貼在地上：從腳踩的那一點 z0 往前、往後鋪，每一排的高度就是那裡的地面；碰到階緣就停，不跨到上一階、下一階。每排都跟階緣平行，腳的方向 yaw 用貼圖轉
function footPatch(m, cx, cz, yaw, w, l, z0, gnd){
  const F = SHADOW3.foot, n = F.rows, P = m.geometry.attributes.position, V = m.geometry.attributes.uv, c = Math.cos(yaw), s = Math.sin(yaw), hx = (Math.abs(c) * w + Math.abs(s) * l) / 2, hz = (Math.abs(s) * w + Math.abs(c) * l) / 2, st = 2 * hz / n;
  const reach = d => { const end = cz + d * hz; let z = z0, y = gnd(z0); while ((end - z) * d > 1e-6) { const z1 = d > 0 ? Math.min(end, z + st) : Math.max(end, z - st), y1 = gnd(z1);
    if (Math.abs(y1 - y) > F.edge * Math.abs(z1 - z)) { let a = z, b = z1; for (let k = 0; k < 6; k++) { const q = (a + b) / 2; if (Math.abs(gnd(q) - y) > Math.abs(y1 - y) / 2) b = q; else a = q; } return a; } z = z1; y = y1; } return end; };
  const zb = reach(-1), zf = reach(1);
  for (let r = 0; r <= n; r++) { const z = lerp(zb, zf, r / n), y = gnd(z) + SHADOW3.lift * 2, dz = z - cz; for (let e = 0; e < 2; e++) { const dx = e ? hx : -hx, i = r * 2 + e; P.setXYZ(i, cx + dx, y, z); V.setXY(i, 0.5 + (dx * c - dz * s) / w, 0.5 + (dx * s + dz * c) / l); } }
  P.needsUpdate = V.needsUpdate = true;
}
function shadowHide(){ if (!SH3) return; SH3.mat.visible = false; SH3.foot.forEach(m => { m.visible = false; }); }
// dist：登山客走到哪（公尺）；yB：畫面上登山客腳下那一點的地面高度（疊圖模式畫面的 y＝0 是這個高度）
function shadowTick(dist, yB){
  const RG = H3.rig; if (!RG || !RG.walk) { shadowHide(); return; } if (!SH3) shadowInit();
  const S = SHADOW3, g = H3.g, U = SH3.U, kw = Math.max(0.2, H3.kw || 1), sc = g.scale.x, gy = g.position.y, gnd = zl => tAt(dist - zl / kw) - yB - gy;   // 登山客座標（不含縮放，公尺）往後 zl 公尺的地面高度
  for (let i = 0; i < S.n; i++) U.gH.value[i >> 2].setComponent(i & 3, gnd((i - S.n / 2) * S.dz));
  SH3.M.compose(g.position, g.quaternion, SH3.one); SH3.Mi.copy(SH3.M).invert(); U.uM.value.copy(SH3.M); U.uMi.value.copy(SH3.Mi);
  const sd = G.shd; if (sd) U.uL.value.set(sd.dx * sd.len, -1, sd.dy * sd.len).applyQuaternion(SH3.q.copy(g.quaternion).invert());   // 太陽方向是畫面上的方向，換成登山客自己的方向（人轉彎時影子方向不跟著轉）
  SH3.mat.opacity = !sd ? 0 : S.a * clamp(sd.cast == null ? 1 : sd.cast, 0, 1.2) * (1 - (G.light || 0)) * (G.night ? S.night : 1); SH3.mat.visible = SH3.mat.opacity > 0.01;
  g.traverse(o => { if (o.isSkinnedMesh && o.material && o.material.isMeshToonMaterial && !SH3.tw.has(o)) { SH3.tw.add(o); const t = new T.SkinnedMesh(o.geometry, SH3.mat); t.bind(o.skeleton, o.bindMatrix); t.renderOrder = -2; t.frustumCulled = false; o.add(t); } });   // 身體、背包、登山杖各一個影子分身（掛在原本的網格底下，拿掉裝備時一起拿掉）
  for (let i = 0; i < 2; i++) { const B = RG[i], m = SH3.foot[i], ft = B.ft; if (!ft) { m.visible = false; continue; }
    const a = SH3.v.copy(B.foot.b.getWorldPosition(SH3.v)).applyMatrix4(SH3.Mi), t = SH3.w.copy(B.toe.b.getWorldPosition(SH3.w)).applyMatrix4(SH3.Mi);
    const h = Math.max(0, Math.min(a.y - ft.ay * sc - gnd(a.z), t.y - ft.hb * sc - gnd(t.z))), k = clamp(1 - h / S.foot.fade, 0, 1), cx = (a.x + t.x) / 2, cz = (a.z + t.z) / 2 - 0.02, yaw = Math.atan2(-(t.x - a.x), -(t.z - a.z)), gr = 1 + S.foot.grow * h;
    SH3.h[i] = h; m.material.opacity = S.foot.a * k * k * lerp(1, S.foot.sun, clamp(SH3.mat.opacity / S.a, 0, 1)) * (G.night ? S.nightFoot : 1); m.visible = m.material.opacity > 0.01;
    if (m.visible) footPatch(m, cx, cz, yaw, S.foot.w * gr, S.foot.l * gr, gnd(a.z) > gnd(t.z) ? a.z : t.z, gnd); m.matrix.copy(SH3.M); m.matrixWorldNeedsUpdate = true; }
}
const HERO_TURN = 0.25;   // 疊在 2D 畫面上的人：路在接點轉彎時，走幾公尺慢慢轉過去
// 小畫布框住人多大（公尺，從腳底量）：side 左右（含斜斜的影子）、up 往上（舉手歡呼）、down 往畫面下方（往鏡頭這邊伸的影子）；near：貼進立體地面時算在離人幾公尺的近處（踩在後面的腳、往鏡頭伸的影子才不會被地面蓋掉）
const HBOX = { side:2.1, up:2.4, down:1.7, near:1.8 };
// 太慢就換回手繪的：畫質已經自動降到最低、連續 n 格平均還是每格超過 ms 毫秒（省電模式固定每秒 30 格＝33 毫秒，不算慢）
const HSLOW = { ms:42, n:240 };
function heroReady(){   // 第一次換上 3D 的人以前：模型、臉、身上每件裝備、手臂表都好了才換，不會缺一件一件補上
  if (H3.ok) return true; const RG = H3.rig, GR = H3.gear; if (!RG || !FC || !FC.mesh || !GR || !F3.armTab) return false;
  if (F3.armTab.err) { quit('noarmtab'); return false; }   // 手臂表讀不到、指紋對不上：照舊畫手繪的（不拿沒修正過的手臂上場）
  for (const sl of GEAR3D.slots) if (GR[sl] && !GR[sl].objs.length) return false;
  return (H3.ok = true);
}
// 落在階梯中間（在階梯上接續進度、切回前景）：兩隻腳還沒有踩過的腳印。畫第一格以前，先在同一格裡把前面那 cyc 圈（一圈兩步）的姿勢擺過一遍，腳印、骨盆、杖就都是走到這裡的樣子。只補 3D 登山客自己的記憶，遊戲的距離、時間、步伐都不動
// hr.far：trail.js 說這一格一下子跳很遠（連續走不會有）；hr.fit：那裡的步伐相位和階梯比重
const PREWALK = { cyc:2, n:48, dt:0.033, rest:4 };   // 補走幾圈、一圈擺幾次、每次算幾秒；rest：坐著、睡著時一格先擺幾次
function preWalk(dist, hr){ preStart(dist, hr); preStep(hr, Infinity); H3.pre = null; }
function preStart(dist, hr){
  hr.far = false; memReset(); if (hr.fit) { hr.ph = hr.fit.ph; hr.stair = hr.fit.stair; }
  H3.pre = { dist, ph:hr.ph, stair:hr.stair, L:2 * hr.stepL, k:hr.stepL > 0 ? PREWALK.cyc * PREWALK.n : 0 };   // k：還剩幾次沒擺
}
function preStep(hr, n){   // 接著擺 n 次
  const P = H3.pre, ph = hr.ph, mv = hr.mv; hr.mv = 1;
  for (; P.k > 0 && n > 0; P.k--) { const b = P.k / PREWALK.n; if (P.dist < b * P.L) continue; n--; hr.ph = P.ph - b * TAU; H3.tn = performance.now() - PREWALK.dt * 1000; poseHiker(P.dist - b * P.L, false, true); }
  hr.ph = ph; hr.mv = mv;
}
const preSame = (dist, hr) => !!H3.pre && !hr.far && Math.abs(H3.pre.dist - dist) < 0.3 && Math.abs(H3.pre.ph - hr.ph) < 0.6 && Math.abs(H3.pre.stair - hr.stair) < 0.02;   // 備好的還是不是這裡、這個樣子（起來那一格會先走一點點）
// 坐著、睡著時（畫面上是手繪的人）每格叫一次：把起來時要補的那幾步先分開擺好。以前起來那一格一口氣擺 cyc × n 次，慢的手機會停一下
F3.resting = function(s){
  if (!H3 || !H3.ok || !R || ST.off || !(s.dt > 0) || heroS == null || !(s.t - heroS > s.dt * 1.5 + 1e-3)) return;   // 3D 的人還在畫面上（坐長椅用 3D 的人時）就不用備
  G = SX.scene.geo(); const hr = G.hero, dist = Math.max(0, s.dist || 0); if (HGID !== G.id + ':' + G.N || hr.far) return;
  if (!preSame(dist, hr)) { HA.cur = null; hr.fit = null; preStart(dist, hr); }
  preStep(hr, PREWALK.rest);
};
// 同一隻腳踩下去以後至少再走幾圈才會再踩下去（一圈＝左右各一步）：從階梯走法換成平地走法時相位會差 0.235 圈，同一次落腳不要響兩聲。正在停下就不擋、重新算：腳收到旁邊會真的放下一次，再走時也會真的再踩一次
const STEPGAP = 0.7;
// 回傳 { cv, sw, sh, x, y, w, h, near }：畫布左上角 sw × sh 像素那塊，貼在畫面 (x, y)、寬 w、高 h；回 null＝這一格照舊畫手繪的人
F3.hero = function(s){
  if (!HERO || ST.off || s.sleep) return null; if (!GLB) { if (SX.art && SX.art.ready()) libLoad(); return null; }
  if (!R && !init()) return null;
  G = SX.scene.geo(); const hr = G.hero; if (!hr.u) return null;
  if (HGID !== G.id + ':' + G.N) { HGID = G.id + ':' + G.N; buildPath(); if (H3) { H3.anc = null; H3.ryO = null; } }
  if (!H3) { const g = new T.Group(), body = new T.Group(); body.position.y = HK.py; g.add(body); scene.add(g); H3 = { g, body, sh:new T.Object3D(), am:new T.Object3D(), loft:{ ring:function(){}, pa:{}, na:{} } }; }
  if (!H3.rig) attachModel(); if (!H3.rig) { quit('norig'); return null; }
  const t0 = performance.now(), gap = t0 - heroT; heroT = t0;
  if (s.dt > 0 && gap < 250) { if (!G.qLow) slowT = slowN = 0; else { slowT += gap; if (++slowN >= HSLOW.n) { if (slowT / slowN > HSLOW.ms) { quit('slow'); return null; } slowT = slowN = 0; } } }
  const dist = Math.max(0, s.dist || 0), gs = hr.u * 100, D = G.F / gs, sc = 1.76 * 0.95 / HK.tall;   // 原本的人高 SCALE.hero × 95 公分
  const ry0 = G.hdx != null ? -Math.atan(G.hdx) : -(hr.turn || 0) * TURN.yaw, rd = H3.rdP == null ? 1e9 : Math.abs(dist - H3.rdP); H3.rdP = dist;
  const ry = H3.ryO = H3.ryO == null || rd > 2 ? ry0 : H3.ryO + (ry0 - H3.ryO) * (1 - Math.exp(-rd / HERO_TURN));   // 路的方向在路段接點會突然轉：人照走的距離慢慢轉過去；擺姿勢前先轉好，踩著的腳才照真的朝向補回來（不會在地上轉一下）
  H3.g.scale.setScalar(sc);   // 大小先定好再擺姿勢：腳印、骨盆的高度是照這個大小記的。以前擺完才設，換上 3D 那一刻大小從 1 變 0.96，記著的高度全部差 4%（爬高 91 公尺就沉 3.7 公尺）
  if (heroS != null && s.t - heroS > (s.dt || 0) * 1.5 + 1e-3) { HA.cur = null; if (preSame(dist, hr)) { preStep(hr, Infinity); H3.pre = null; } else if (!hr.far) { hr.far = true; hr.fit = null; } if (s.speed > 0.05) hr.mv = 1; } heroS = s.t;   // 中間有幾格沒擺他（坐下休息、睡覺畫的是手繪的人）：他還記著半路跨步的樣子，人其實早就停了。舊的腳印、走路比重都不算。遊戲一起來就是全速（沒有慢慢加快），所以直接擺成走著的樣子（從站好開始的話，腳還沒邁出去身體就衝走，腿會劈開），在階梯上照 preWalk 補腳印
  const rdy = heroReady(); if (rdy && hr.far) preWalk(dist, hr); poseHiker(dist, false, true, s); if (!rdy) return null;
  const y0 = heroY(dist, false), ox = (H3.ox || 0) * sc; H3.g.position.set(ox * Math.cos(ry), H3.g.position.y - y0, -ox * Math.sin(ry)); H3.g.rotation.y = ry;   // 左右晃是照登山客自己的左右（轉彎時人是斜的），踩著的腳才不會跟著晃
  H3.g.updateMatrixWorld(true); shadowTick(dist, y0);
  // 只畫人附近那一塊，畫布大小不夠才放大
  const p = G.dpr, x0 = Math.max(0, Math.floor((hr.sx - HBOX.side * gs) * p)), x1 = Math.min(Math.round(G.W * p), Math.ceil((hr.sx + HBOX.side * gs) * p)), yT = Math.max(0, Math.floor((hr.sy - HBOX.up * gs) * p)), yB = Math.min(Math.round(G.H * p), Math.ceil((hr.sy + HBOX.down * gs) * p)), w = x1 - x0, h = yB - yT;
  if (w < 2 || h < 2) return null;
  if (cv3.width < w || cv3.height < h) R.setSize(Math.max(cv3.width, w), Math.max(cv3.height, h), false);
  R.setViewport(0, cv3.height - h, w, h);
  const n = 0.1, k = n / G.F; const vy = G.view ? G.view.yaw : 0, px = -(hr.sx - G.W / 2) / gs; cam.position.set(px, (hr.sy - G.horNow) / gs, D); cam.rotation.set(0, vy, 0); if (vy) { cam.position.x = Math.cos(vy) * px + Math.sin(vy) * D; cam.position.z = Math.cos(vy) * D - Math.sin(vy) * px; }   // 轉視角：鏡頭繞著登山客轉（trail.js 的 ORB），0 度時跟原本一樣
  cam.projectionMatrix.makePerspective((x0 / p - G.W / 2) * k, (x1 / p - G.W / 2) * k, (G.horNow - yT / p) * k, (G.horNow - yB / p) * k, n, 50); cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();   // 地平線（看出去的正前方）對齊原本畫面的地平線
  const nt = G.night ? 0.4 : 1; hemi.color.setHex(0xffe9c4); hemi.groundColor.setHex(0x8a7a48); hemi.intensity = 0.85 * nt; sun.color.setHex(0xffc878); sun.intensity = 0.75 * nt; sun.position.set(3, 8, -4);   // 暖色、從前上方來的光（照原本畫面的下午陽光）
  sun.target.position.set(0, 0, 0);
  R.render(scene, cam); ST.ms = performance.now() - t0; ST.tris = R.info.render.triangles; ST.calls = R.info.render.calls;
  let step = null; for (let i = 0; i < 2; i++) { const B = H3.rig[i], q = H3.rig.ftQ && H3.rig.ftQ[i], f = q ? q.f : null; if (!(G.hero.mv > 0.5)) B.fP = null; const pq = H3.rig.ftP || 0, gp = B.fP == null ? 1 : (pq - B.fP) / TAU; if (f != null && B.fD != null && B.fD > 0.5 && f < 0.5 && !(gp >= 0 && gp < STEPGAP)) { B.fP = pq; const v = B.toe.b.getWorldPosition(new T.Vector3()).project(cam); step = { x:(x0 + (v.x + 1) / 2 * w) / p, y:(yT + (1 - v.y) / 2 * h) / p }; } B.fD = f; }   // 這一格剛落地的腳踩在畫面哪裡（trail.js 在那裡揚塵土）
  return { step, cv:cv3, sw:w, sh:h, x:x0 / p, y:yT / p, w:w / p, h:h / p, near:HBOX.near };
};
// 拍照（trail.js S.snapshot）會在別的位置多擺一格：拍以前把登山客整個記住，拍完整個還原，路上的下一格就跟沒拍過一樣。
// 記的是 H3、HA 裡全部的值和骨架每個節點的位置、轉動，不列名單（以後多記別的東西也包含在內）；模型、貼圖、表情（照時鐘走）不用記
function holdHero(hr){
  const seen = new Set(), back = [], keep = x => {
    if (!x || typeof x !== 'object' || seen.has(x) || ArrayBuffer.isView(x) || x.isMaterial || x.isBufferGeometry || x.isTexture || x.isSkeleton) return; seen.add(x);
    if (x.isObject3D) { const v = x.visible; back.push(() => { x.visible = v; }); [x.position, x.quaternion, x.rotation, x.scale].forEach(keep); x.children.forEach(keep); return; }
    if (x instanceof Map || x instanceof Set) { const v = [...x]; back.push(() => { x.clear(); v.forEach(e => x instanceof Map ? x.set(e[0], e[1]) : x.add(e)); }); v.forEach(e => x instanceof Map ? keep(e[1]) : keep(e)); return; }
    const k = Object.keys(x), v = k.map(n => x[n]), n = x.length; back.push(() => { if (Array.isArray(x)) x.length = n; for (const q of Object.keys(x)) if (k.indexOf(q) < 0) delete x[q]; k.forEach((q, i) => { x[q] = v[i]; }); }); v.forEach(keep);
  };
  keep(hr); keep(H3); keep(HA); return () => { back.forEach(q => q()); H3.g.updateMatrixWorld(true); };
}
if (SX.scene && SX.scene.snapshot) { const snap = SX.scene.snapshot;   // 試衣間、檢查沒有登山畫面，不用包
  SX.scene.snapshot = function(dist, duo){
    if (!H3 || !H3.ok || ST.off) return snap.call(this, dist, duo);
    const hr = SX.scene.geo().hero, back = holdHero(hr); if (dist != null && dist !== hr.pd) hr.pd = -1;   // 拍的不是現在站的地方：照「一下子跳很遠」重算那裡的步伐，照片裡就是走到那裡的樣子（preWalk）
    try { return snap.call(this, dist, duo); } finally { back(); }
  }; }
F3.draw = function(s, dist, dt, ok){
  if (!ok || ST.off || !T) { if (cv3) cv3.style.display = 'none'; if (fpBtn) { fpBtn.style.display = 'none'; creditEl.style.display = 'none'; } return false; }
  const cv = document.getElementById('cv'); if (!cv) return false;
  if (!R && !init(cv)) return false;
  G = SX.scene.geo(); shadowHide(); if (H3) H3.ryO = null;   // 全 3D 場景照舊用 H3.sh、照 3D 步道轉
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
