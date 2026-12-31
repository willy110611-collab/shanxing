// 實際遊戲用的真實上下坡：給山的 id，產生 art/terrain/<id>.route.json（每 1 公尺的高度＋OSM 標成石階的區段）
// 用法：node art/terrain/build-route.js <山的 id> [OSM 步道 json] [--query]
//   （routes.json 寫 service:true 的山，連碎石車道 highway=service 一起抓，例如合歡主峰步道）
//   --at 緯度,經度[;緯度,經度…]：另外印出路線上離這些地點最近的點（第幾公尺、離多遠、高度），核對山屋等已知海拔的地點
//   --query：只印出要向 overpass-api.de 抓的查詢（範圍照 routes.json 的 bbox：步道線，加上山頂、登山口的點方便核對位置），不產生檔案
//   OSM json 沒給的話用 <暫存>/terrain/<id>/osm.json（環境變數 TERRAIN_TMP 可指定 <暫存>）
// 登山口、山頂、範圍、偏好的步道名字寫在 art/terrain/routes.json
// 地形：主人電腦裡的 5 公尺地形格子（環境變數 DEM 可指定資料夾，預設 D:/##Claude##/山行/97/dem），原始大檔不進版控
// 路線：© OpenStreetMap contributors（ODbL）
// 算法跟 build-xiangshan.js 的路線那段一樣（象山用兩支工具算出來的高度一致）：OSM 步道接起來取最便宜的路、每 1 公尺一點、高度沿路取 9 公尺平均、一公尺最多往下 0.6
// trail.js 只用到高度和石階，所以只存這兩樣：h0 起點高度（公分）、d 每公尺的高度差（公分）、st 石階區段 [起, 迄]（含兩端，單位：第幾公尺）
'use strict';
const fs = require('fs'), path = require('path');
const args = process.argv.slice(2), ID = args[0], QUERY = args.includes('--query');
// 環境變數 ROUTES：另一份設定檔（build-all.js 整批跑時自動產生的設定放這裡）；OUTD：輸出資料夾（預設 art/terrain）
const CFG = JSON.parse(fs.readFileSync(process.env.ROUTES || __dirname + '/routes.json', 'utf8'))[ID];
if (!CFG) { console.error('routes.json 沒有這座山：' + ID); process.exit(1); }
const bb = CFG.bbox;
if (QUERY) { console.log(`[out:json][timeout:90];(way["highway"~"${CFG.service ? 'path|footway|steps|track|pedestrian|service' : 'path|footway|steps|track|pedestrian'}"](${bb.join(',')});node["natural"="peak"](${bb.join(',')});node["highway"="trailhead"](${bb.join(',')}););out geom tags;`); process.exit(0); }
const TMP = process.env.TERRAIN_TMP || path.join(require('os').tmpdir(), 'terrain');
const OSM = args[1] && !args[1].startsWith('--') ? args[1] : path.join(TMP, ID, 'osm.json');
const DEM = process.env.DEM || 'D:/##Claude##/山行/97/dem';

// ── 經緯度 → TWD97 TM2（中央經線 121°，k 0.9999，東偏 250000）──
function tm2(lat, lon){ const a = 6378137, f = 1 / 298.257222101, k0 = 0.9999, e2 = f * (2 - f), ep2 = e2 / (1 - e2), p = lat * Math.PI / 180, l = (lon - 121) * Math.PI / 180;
  const N = a / Math.sqrt(1 - e2 * Math.sin(p) ** 2), T = Math.tan(p) ** 2, C = ep2 * Math.cos(p) ** 2, A = Math.cos(p) * l;
  const M = a * ((1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 ** 3 / 256) * p - (3 * e2 / 8 + 3 * e2 * e2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * p) + (15 * e2 * e2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * p) - (35 * e2 ** 3 / 3072) * Math.sin(6 * p));
  return [250000 + k0 * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5 / 120), k0 * (M + N * Math.tan(p) * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24 + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6 / 720))]; }

// ── 5 公尺地形格子（ESRI 二進位格子，Float32 大端，每塊 4×256 格）。檔案順序 2026-12-21 對過接縫 ──
const hd = fs.readFileSync(DEM + '/hdr.adf'), bd = fs.readFileSync(DEM + '/dblbnd.adf');
const BPR = hd.readInt32BE(288), LLX = bd.readDoubleBE(0), URY = bd.readDoubleBE(24), CS = hd.readDoubleBE(256);
const FILES = ['w001001', 'w001000', 'z001001', 'z001002', 'z001003', 'z001004', 'z001005', 'z001006', 'z001007'], FH = {};
const fh = i => FH[i] || (FH[i] = { ix:fs.readFileSync(`${DEM}/${FILES[i]}x.adf`), fd:fs.openSync(`${DEM}/${FILES[i]}.adf`, 'r') });
const blk = Buffer.alloc(4098), cache = new Map();
function tile(br, bc){ const key = br * BPR + bc; let t = cache.get(key); if (t) return t;
  const F = fh(Math.floor(br / 2372)), k = (br % 2372) * BPR + bc, off = F.ix.readInt32BE(100 + k * 8) * 2, sz = F.ix.readInt32BE(104 + k * 8) * 2; t = new Float32Array(1024).fill(NaN);
  if (sz === 4096) { fs.readSync(F.fd, blk, 0, 4098, off); for (let i = 0; i < 1024; i++) { const v = blk.readFloatBE(2 + i * 4); t[i] = v < -1e30 ? NaN : v; } }
  if (cache.size > 4000) cache.clear(); cache.set(key, t); return t; }
const raw = (r, c) => tile(r >> 2, c >> 8)[(r & 3) * 256 + (c & 255)];
// 原始檔有地方沒有資料卻記成 0（雪山西稜 230 林道那邊有一整列，橫著約 5 公里），路線一穿過去高度就掉到谷底再跳回來。
// 山裡的 0：往北、往南 HOLE 格內都找得到 50 公尺以上的高度，就照兩邊的高度接直線；海邊真的 0 不動
const HOLE = 3;
function cell(r, c){ const v = raw(r, c); if (v !== 0) return v; const end = d => { for (let k = 1; k <= HOLE; k++) { const h = raw(r + d * k, c); if (h > 50) return [k, h]; } return null; }, a = end(-1), b = end(1); return a && b ? (a[1] * b[0] + b[1] * a[0]) / (a[0] + b[0]) : v; }
// 雙線性內插（格子中心）
function H(x, y){ const u = (x - LLX) / CS - 0.5, v = (URY - y) / CS - 0.5, i = Math.floor(v), j = Math.floor(u), fu = u - j, fv = v - i;
  return (cell(i, j) * (1 - fu) + cell(i, j + 1) * fu) * (1 - fv) + (cell(i + 1, j) * (1 - fu) + cell(i + 1, j + 1) * fu) * fv; }

// ── 路線：OSM 步道接起來（Dijkstra，偏好的步道名字比較便宜）──
// 全台路網抽出來的檔（osm-extract.js）步道種類比較多、範圍比較大：照 bbox 和步道種類篩（overpass 抓的本來就篩過，結果不變）
const HWOK = new RegExp('^(' + (CFG.service ? 'path|footway|steps|track|pedestrian|service' : 'path|footway|steps|track|pedestrian') + ')$');
const inBB = p => p.lat >= bb[0] && p.lat <= bb[2] && p.lon >= bb[1] && p.lon <= bb[3];
const osm0 = JSON.parse(fs.readFileSync(OSM, 'utf8')), osm = { elements:osm0.elements.filter(w => !w.geometry || (w.tags && HWOK.test(w.tags.highway) && w.geometry.some(inBB))) }, key = p => p.lat.toFixed(7) + ',' + p.lon.toFixed(7), ND = new Map(), ED = new Map();
const node = p => { const k = key(p); if (!ND.has(k)) { const t = tm2(p.lat, p.lon); ND.set(k, { k, x:t[0], y:t[1] }); ED.set(k, []); } return ND.get(k); };
const PREF = (CFG.pref || []).map(([re, c]) => [new RegExp(re), c]);
for (const w of osm.elements) { if (!w.geometry) continue; const g = w.geometry, nm = (w.tags && w.tags.name) || '', st = w.tags && w.tags.highway === 'steps';
  let pref = 4; for (const [re, c] of PREF) if (re.test(nm)) { pref = c; break; }
  for (let i = 1; i < g.length; i++) { const a = node(g[i - 1]), b = node(g[i]), L = Math.hypot(a.x - b.x, a.y - b.y); ED.get(a.k).push({ b:b.k, c:L * pref, st, nm }); ED.get(b.k).push({ b:a.k, c:L * pref, st, nm }); } }
const nearest = ll => { const t = tm2(ll[0], ll[1]); let best = null, bd2 = 1e9; for (const n of ND.values()) { const d = Math.hypot(n.x - t[0], n.y - t[1]); if (d < bd2) { bd2 = d; best = n; } } return [best, bd2]; };
let [S, sGap] = CFG.start ? nearest(CFG.start) : [null, 0]; let [E, eGap] = nearest(CFG.end);
// endHigh：OSM 沒有這座山的山頂點、data.js 經緯度又只到小數兩三位時，取 endHigh 公尺內步道上地形最高的點當山頂
if (CFG.endHigh) { const t = tm2(CFG.end[0], CFG.end[1]); let bh = -1e9; for (const n of ND.values()) { if (Math.hypot(n.x - t[0], n.y - t[1]) > CFG.endHigh) continue; const h = H(n.x, n.y); if (h > bh) { bh = h; E = n; } } eGap = 0; }
// 自動找登山口（build-all.js 給 auto：{ est 大概位置, alt data.js 起點海拔, dist data.js 長度 }）：從山頂往外把接得到的步道都走一遍，
// 在大概位置 2.5 公里內挑「離大概位置近、地形高度接近起點海拔、走到山頂的長度接近 data.js」的點
if (!S) { const A = CFG.auto, t = tm2(A.est[0], A.est[1]), dd = new Map([[E.k, 0]]), ll = new Map([[E.k, 0]]), dn = new Set(), hp = [];
  const hpush = (d, k) => { hp.push([d, k]); let i = hp.length - 1; while (i) { const p = (i - 1) >> 1; if (hp[p][0] <= hp[i][0]) break; [hp[p], hp[i]] = [hp[i], hp[p]]; i = p; } };
  const hpop = () => { const r = hp[0], l = hp.pop(); if (hp.length) { hp[0] = l; let i = 0; for (;;) { const a = 2 * i + 1, b = a + 1; let m = i; if (a < hp.length && hp[a][0] < hp[m][0]) m = a; if (b < hp.length && hp[b][0] < hp[m][0]) m = b; if (m === i) break; [hp[m], hp[i]] = [hp[i], hp[m]]; i = m; } } return r; };
  hpush(0, E.k); while (hp.length) { const [ud, u] = hpop(); if (dn.has(u)) continue; dn.add(u); const n = ND.get(u);
    for (const e of ED.get(u)) { const nd = ud + e.c; if (nd < (dd.has(e.b) ? dd.get(e.b) : 1e18)) { dd.set(e.b, nd); const m = ND.get(e.b); ll.set(e.b, ll.get(u) + Math.hypot(m.x - n.x, m.y - n.y)); hpush(nd, e.b); } } }
  let best = null, bs = 1e18; for (const k of dn) { const n = ND.get(k), de = Math.hypot(n.x - t[0], n.y - t[1]); if (de > 2500) continue; const h = H(n.x, n.y); if (h !== h) continue;
    const sc = de / 300 + Math.abs(h - A.alt) / 40 + Math.abs(ll.get(k) - A.dist) / A.dist * 8; if (sc < bs) { bs = sc; best = n; } }
  if (!best) { console.error('自動找登山口：大概位置 2.5 公里內沒有接得到山頂的步道'); process.exit(2); }
  S = best; sGap = 0; }
// 小根堆
const heap = [], push = (d, k) => { heap.push([d, k]); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
const pop = () => { const t = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; let i = 0; for (;;) { const a = 2 * i + 1, b = a + 1; let m = i; if (a < heap.length && heap[a][0] < heap[m][0]) m = a; if (b < heap.length && heap[b][0] < heap[m][0]) m = b; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return t; };
// 一段 Dijkstra：A 走到 B（偏好的步道名字比較便宜）。接不到回傳 null 和 A 走得到的範圍
function legOSM(A, B){ heap.length = 0; const dist = new Map([[A.k, 0]]), prev = new Map(), done = new Set(); push(0, A.k);
  while (heap.length) { const [ud, u] = pop(); if (done.has(u)) continue; if (u === B.k) break; done.add(u);
    for (const e of ED.get(u)) { const nd = ud + e.c; if (nd < (dist.has(e.b) ? dist.get(e.b) : 1e18)) { dist.set(e.b, nd); prev.set(e.b, { k:u, st:e.st, nm:e.nm }); push(nd, e.b); } } }
  const back = T => { const p = []; for (let k = T; k; ) { const n = ND.get(k), q = prev.get(k); p.push({ x:n.x, y:n.y, st:!!(q && q.st), nm:q ? q.nm : '' }); k = q && q.k; } return p.reverse(); };
  return dist.has(B.k) ? { pth:back(B.k) } : { pth:null, done, back }; }
// OSM 沒有連通的步道（探勘型路線）：主人 2026-12-22「一律用 5M DEM 修正成真實路線」。
// 用兩邊 OSM 片段最靠近的兩點，在 5 公尺地形上找一條「距離短、坡度緩」的線接起來（10 公尺格子 A*，坡度越陡越貴，超過 100% 幾乎不走）。
// 這段標成「依地形推定」，總表另外列，不當成真實步道。routes.json 寫 demLink:true 才做（預設照舊：接不通就停）
let EST = 0;
function legDEM(a, b){ const G = 10, pad = 1000, x0 = Math.min(a.x, b.x) - pad, y0 = Math.min(a.y, b.y) - pad, W = Math.ceil((Math.abs(a.x - b.x) + 2 * pad) / G), Hh = Math.ceil((Math.abs(a.y - b.y) + 2 * pad) / G);
  const id = (i, j) => j * W + i, hz = new Float32Array(W * Hh); for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) hz[id(i, j)] = H(x0 + i * G, y0 + j * G);
  const si = Math.round((a.x - x0) / G), sj = Math.round((a.y - y0) / G), ti = Math.round((b.x - x0) / G), tj = Math.round((b.y - y0) / G);
  const g = new Float64Array(W * Hh).fill(1e18), from = new Int32Array(W * Hh).fill(-1), cl = new Uint8Array(W * Hh); g[id(si, sj)] = 0; heap.length = 0; push(0, id(si, sj));
  while (heap.length) { const [, u] = pop(); if (cl[u]) continue; cl[u] = 1; if (u === id(ti, tj)) break; const ui = u % W, uj = (u / W) | 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { if (!di && !dj) continue; const vi = ui + di, vj = uj + dj; if (vi < 0 || vj < 0 || vi >= W || vj >= Hh) continue; const v = id(vi, vj), L = G * Math.hypot(di, dj), dh = hz[v] - hz[u]; if (dh !== dh) continue;
      const gr = Math.abs(dh) / L, c = L * (1 + (gr / 0.3) ** 2 + (gr > 1 ? 50 : 0)), nd = g[u] + c; if (nd < g[v]) { g[v] = nd; from[v] = u; push(nd + Math.hypot(vi - ti, vj - tj) * G, v); } } }
  if (from[id(ti, tj)] < 0) return null; const p = []; for (let u = id(ti, tj); u >= 0; u = from[u]) p.push({ x:x0 + (u % W) * G, y:y0 + ((u / W) | 0) * G, st:false, nm:'（依地形推定）' }); p.reverse();
  for (let i = 1; i < p.length; i++) EST += Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y); p[0] = { ...p[0], x:a.x, y:a.y }; p[p.length - 1] = { ...p[p.length - 1], x:b.x, y:b.y }; return p; }
function leg(A, B){ const r = legOSM(A, B); if (r.pth) return r.pth;
  if (!CFG.demLink) { console.error('OSM 步道從登山口接不到山頂（路線有斷點）'); process.exit(2); }
  // B 那一側走得到的範圍，找兩側最靠近的兩點
  const rb = legOSM(B, A), bs = [...rb.done]; let best = null, bd = 1e18;
  const grid = new Map(), cs = 200; for (const k of r.done) { const n = ND.get(k), gk = Math.floor(n.x / cs) + ',' + Math.floor(n.y / cs); if (!grid.has(gk)) grid.set(gk, []); grid.get(gk).push(n); }
  for (let R = 1; R <= 40 && !best; R *= 2) for (const k of bs) { const n = ND.get(k), gx = Math.floor(n.x / cs), gy = Math.floor(n.y / cs); for (let dx = -R; dx <= R; dx++) for (let dy = -R; dy <= R; dy++) for (const m of grid.get((gx + dx) + ',' + (gy + dy)) || []) { const d = Math.hypot(m.x - n.x, m.y - n.y); if (d < bd) { bd = d; best = [m, n]; } } }
  if (!best) { console.error('兩側步道太遠，接不起來'); process.exit(2); }
  const mid = legDEM(best[0], best[1]); if (!mid) { console.error('地形推定也接不起來'); process.exit(2); }
  const p1 = r.back(best[0].k), p2 = rb.back(best[1].k).reverse(); return p1.concat(mid.slice(1, -1), p2); }
// via：一定要經過的點（data.js 沿途的山屋、山頭），依序一段一段接
const VIA = (CFG.via || []).map(ll => nearest(ll)[0]), STOPS = [S, ...VIA, E]; let pth = [];
for (let i = 1; i < STOPS.length; i++) { const p = leg(STOPS[i - 1], STOPS[i]); pth = pth.length ? pth.concat(p.slice(1)) : p; }
// 路線經過的步道名字（依序，核對用）
const NAMES = []; { let acc2 = 0; for (let i = 1; i < pth.length; i++) { acc2 += Math.hypot(pth[i].x - pth[i - 1].x, pth[i].y - pth[i - 1].y); const nm = pth[i].nm || '（沒名字）'; if (!NAMES.length || NAMES[NAMES.length - 1][0] !== nm) NAMES.push([nm, Math.round(acc2)]); else NAMES[NAMES.length - 1][1] = Math.round(acc2); } }

// 每 1 公尺一點，海拔沿路取平均（5 公尺格子在窄稜上會忽高忽低），一公尺最多往下 0.6（DEM 小凹洞不要變成坑）
const pts = []; let acc = 0;
for (let i = 1; i < pth.length; i++) { const a = pth[i - 1], b = pth[i], L = Math.hypot(b.x - a.x, b.y - a.y);
  for (; acc <= L; acc += 1) { const t = acc / L; pts.push([a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, b.st ? 1 : 0]); } acc -= L; }
// smooth：前後各取幾公尺平均（routes.json 可改，預設 4＝9 公尺）。高山長路線在陡坡山腰上，OSM 線差幾公尺高度就差很多，用 15（31 公尺平均）
const SM = CFG.smooth || 4;
// snap：OSM 線的水平位置偏幾公尺（山腰步道鑿在山壁上），高度就會取到山溝底或山壁上，出現一下陡下一下陡上的尖刺。
// 修位置不修高度：每 5 公尺一個取樣點，在路線左右 snap 公尺內找候選位置，用動態規劃選一條線，
// 讓「高度變化跟這一帶的大致坡度最接近、離原線最近、左右挪動最少」，起點和山頂不挪。大致坡度用 101 公尺中位數算（尖刺不影響），
// 所以真的陡的長段（碎石坡、下切）照樣保留，只有幾十公尺內忽上忽下的尖刺會被拉回來。routes.json 沒寫 snap 就不做（原本的結果完全不變）
const SNAP = CFG.snap || 0, offs = new Float64Array(pts.length);
if (SNAP) {
  const STEP = 5, K = Math.floor((pts.length - 1) / STEP) + 1, R = SNAP, NO = 2 * R + 1, LD = 0.08, LS = 0.4, LH = 1;
  const h0r = pts.map(p => H(p[0], p[1])), med = h0r.map((_, i) => { const w = h0r.slice(Math.max(0, i - 50), i + 51).sort((a, b) => a - b); return w[w.length >> 1]; });
  const at = k => Math.min(k * STEP, pts.length - 1), nrm = k => { const a = pts[Math.max(0, at(k) - 5)], b = pts[Math.min(pts.length - 1, at(k) + 5)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [-(b[1] - a[1]) / L, (b[0] - a[0]) / L]; };
  const hc = []; for (let k = 0; k < K; k++) { const p = pts[at(k)], n = nrm(k), row = new Float64Array(NO); for (let o = 0; o < NO; o++) row[o] = H(p[0] + n[0] * (o - R), p[1] + n[1] * (o - R)); hc.push(row); }
  const cost = [new Float64Array(NO).fill(1e18)], from = [new Int16Array(NO)]; cost[0][R] = 0;
  for (let k = 1; k < K; k++) { const c = new Float64Array(NO).fill(1e18), f = new Int16Array(NO), g = med[at(k)] - med[at(k - 1)], last = k === K - 1;
    for (let o = 0; o < NO; o++) { if (last && o !== R) continue;
      for (let q = Math.max(0, o - 2); q <= Math.min(NO - 1, o + 2); q++) { const v = cost[k - 1][q] + LS * (o - q) ** 2 + LH * Math.abs(hc[k][o] - hc[k - 1][q] - g); if (v < c[o]) { c[o] = v; f[o] = q; } }
      c[o] += LD * Math.abs(o - R); }
    cost.push(c); from.push(f); }
  const ok = new Int16Array(K); ok[K - 1] = R; for (let k = K - 1; k > 0; k--) ok[k - 1] = from[k][ok[k]];
  const ns = []; for (let k = 0; k < K; k++) ns.push(nrm(k));
  for (let i = 0; i < pts.length; i++) { const k = Math.min(K - 2, Math.floor(i / STEP)), t = Math.min(1, (i - at(k)) / Math.max(1, at(k + 1) - at(k))), o = (ok[k] - R) * (1 - t) + (ok[k + 1] - R) * t, n = ns[k];
    offs[i] = o; pts[i] = [pts[i][0] + n[0] * o, pts[i][1] + n[1] * o, pts[i][2]]; }
}
const hraw = pts.map(p => H(p[0], p[1])), hs = hraw.map((_, i) => { let s = 0, c = 0; for (let k = -SM; k <= SM; k++) { const v = hraw[i + k]; if (v !== undefined) { s += v; c++; } } return s / c; });
for (let i = 1; i < hs.length; i++) if (hs[i] < hs[i - 1] - 0.6) hs[i] = hs[i - 1] - 0.6;
// 一公尺高低差超過 JUMP 公尺：真的山路取過平均以後不會這樣（107 座最陡的一公尺約 1.9），是地形格子壞了，不產生檔案
const JUMP = 3, jump = hs.findIndex((h, i) => i && !(Math.abs(h - hs[i - 1]) <= JUMP)); if (jump > 0) { console.error(`第 ${jump} 公尺高度突然跳（${hs[jump - 1].toFixed(1)} → ${hs[jump].toFixed(1)}）：地形格子有壞的地方，先查原始資料`); process.exit(2); }
const cm = hs.map(h => Math.round(h * 100)), d = cm.slice(1).map((v, i) => v - cm[i]), st = [];
for (let i = 0; i < pts.length; i++) if (pts[i][2]) { if (st.length && st[st.length - 1][1] === i - 1) st[st.length - 1][1] = i; else st.push([i, i]); }
const out = { v:1, src:{ dem:'主人提供的 5 公尺數值地形資料（向政府購買）', route:'© OpenStreetMap contributors (ODbL)' }, len:pts.length - 1, h0:cm[0], d, st };
const OUT = path.join(process.env.OUTD || __dirname, ID + '.route.json');
fs.writeFileSync(OUT, JSON.stringify(out));

// ── 核對：起點、最高點、總爬升；斷點、折返、高度不合理的地方列出來（不修，交給人判斷）──
let up = 0, dn = 0, top = 0; for (let i = 1; i < hs.length; i++) { const x = hs[i] - hs[i - 1]; if (x > 0) up += x; else dn -= x; if (hs[i] > hs[top]) top = i; }
const warn = [];
if (hraw.some(v => v !== v)) warn.push('路線上有地形格子沒資料的地方');
if (sGap > 30) warn.push(`登山口離最近的 OSM 步道 ${sGap.toFixed(0)} 公尺`);
if (eGap > 30) warn.push(`山頂離最近的 OSM 步道 ${eGap.toFixed(0)} 公尺`);
// OSM 同一條線上兩點相距 80 公尺以上：點比較疏，中間照直線取高度（不是斷點：路網只沿著同一條線或共用的點相連，不會硬接）。只記段數
let sparse = 0; for (let i = 1; i < pth.length; i++) if (Math.hypot(pth[i].x - pth[i - 1].x, pth[i].y - pth[i - 1].y) > 80) sparse++;
// 折返：走了 60 公尺以上又回到 8 公尺內的同一個地方
for (let i = 0, last = -1e9; i < pts.length; i += 5) for (let j = i + 60; j < pts.length; j += 5) if (Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]) < 8 && i - last > 100) { warn.push(`第 ${i} 公尺和第 ${j} 公尺是同一個地方（折返）`); last = i; break; }
// 高度不合理：10 公尺內坡度超過 100%
for (let i = 10, last = -1e9; i < hs.length; i++) { const g = Math.abs(hs[i] - hs[i - 10]) / 10; if (g > 1 && i - last > 50) { warn.push(`第 ${i - 10}～${i} 公尺坡度 ${(g * 100).toFixed(0)}%`); last = i; } }
// 20 公尺一段的陡上（>60%）、陡下（<-30%）段數，和左右挪了多少
let su = 0, sd = 0; for (let i = 0; i + 20 < hs.length; i += 10) { const g = (hs[i + 20] - hs[i]) / 20; if (g > 0.6) su++; if (g < -0.3) sd++; }
let om = 0, ox = 0; for (const o of offs) { om += Math.abs(o) / offs.length; ox = Math.max(ox, Math.abs(o)); }
const AT = args.includes('--at') ? args[args.indexOf('--at') + 1].split(';').map(q => q.split(',').map(Number)) : [];
const near = AT.map(ll => { const t = tm2(ll[0], ll[1]); let bi = 0, bd3 = 1e9; pts.forEach((p, i) => { const dd = Math.hypot(p[0] - t[0], p[1] - t[1]); if (dd < bd3) { bd3 = dd; bi = i; } }); return { at:ll, m:bi, off:Math.round(bd3), h:+hs[bi].toFixed(0), demHere:+H(t[0], t[1]).toFixed(0) }; });
const toLL = n => { const k = n.k.split(','); return [+k[0], +k[1]]; };
const estGap = CFG.auto ? (t => Math.round(Math.hypot(S.x - t[0], S.y - t[1])))(tm2(CFG.auto.est[0], CFG.auto.est[1])) : 0;
console.log(JSON.stringify({ id:ID, est:Math.round(EST), sparse, geo:pts.filter((_, i) => i % 20 === 0 || i === pts.length - 1).map(p => [Math.round(p[0]), Math.round(p[1])]), names:NAMES.filter(n => n[0] !== '（沒名字）' || true).map(n => n[0] + '→' + n[1]).join(' / '), startLL:toLL(S), endLL:toLL(E), gap:{ start:Math.round(sGap), end:Math.round(eGap), est:estGap }, near, steep20:{ up60:su, down30:sd }, snap:SNAP ? { mean:+om.toFixed(1), max:+ox.toFixed(1) } : 0, len:out.len, start:+hs[0].toFixed(1), end:+hs[hs.length - 1].toFixed(1), top:+hs[top].toFixed(1), topAt:top, up:Math.round(up), down:Math.round(dn), stairs:st.length, bytes:fs.statSync(OUT).size, warn }, null, 1));
