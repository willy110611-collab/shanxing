// 實際遊戲用的真實上下坡：給山的 id，產生 art/terrain/<id>.route.json（每 1 公尺的高度＋OSM 標成石階的區段）
// 用法：node art/terrain/build-route.js <山的 id> [OSM 步道 json] [--query]
//   （routes.json 寫 service:true 的山，連碎石車道 highway=service 一起抓，例如合歡主峰步道）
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
const CFG = JSON.parse(fs.readFileSync(__dirname + '/routes.json', 'utf8'))[ID];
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
const cell = (r, c) => tile(r >> 2, c >> 8)[(r & 3) * 256 + (c & 255)];
// 雙線性內插（格子中心）
function H(x, y){ const u = (x - LLX) / CS - 0.5, v = (URY - y) / CS - 0.5, i = Math.floor(v), j = Math.floor(u), fu = u - j, fv = v - i;
  return (cell(i, j) * (1 - fu) + cell(i, j + 1) * fu) * (1 - fv) + (cell(i + 1, j) * (1 - fu) + cell(i + 1, j + 1) * fu) * fv; }

// ── 路線：OSM 步道接起來（Dijkstra，偏好的步道名字比較便宜）──
const osm = JSON.parse(fs.readFileSync(OSM, 'utf8')), key = p => p.lat.toFixed(7) + ',' + p.lon.toFixed(7), ND = new Map(), ED = new Map();
const node = p => { const k = key(p); if (!ND.has(k)) { const t = tm2(p.lat, p.lon); ND.set(k, { k, x:t[0], y:t[1] }); ED.set(k, []); } return ND.get(k); };
const PREF = (CFG.pref || []).map(([re, c]) => [new RegExp(re), c]);
for (const w of osm.elements) { if (!w.geometry) continue; const g = w.geometry, nm = (w.tags && w.tags.name) || '', st = w.tags && w.tags.highway === 'steps';
  let pref = 4; for (const [re, c] of PREF) if (re.test(nm)) { pref = c; break; }
  for (let i = 1; i < g.length; i++) { const a = node(g[i - 1]), b = node(g[i]), L = Math.hypot(a.x - b.x, a.y - b.y); ED.get(a.k).push({ b:b.k, c:L * pref, st }); ED.get(b.k).push({ b:a.k, c:L * pref, st }); } }
const nearest = ll => { const t = tm2(ll[0], ll[1]); let best = null, bd2 = 1e9; for (const n of ND.values()) { const d = Math.hypot(n.x - t[0], n.y - t[1]); if (d < bd2) { bd2 = d; best = n; } } return [best, bd2]; };
const [S, sGap] = nearest(CFG.start), [E, eGap] = nearest(CFG.end);
// 小根堆
const heap = [], push = (d, k) => { heap.push([d, k]); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
const pop = () => { const t = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; let i = 0; for (;;) { const a = 2 * i + 1, b = a + 1; let m = i; if (a < heap.length && heap[a][0] < heap[m][0]) m = a; if (b < heap.length && heap[b][0] < heap[m][0]) m = b; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return t; };
const dist = new Map([[S.k, 0]]), prev = new Map(), done = new Set(); push(0, S.k);
while (heap.length) { const [ud, u] = pop(); if (done.has(u)) continue; if (u === E.k) break; done.add(u);
  for (const e of ED.get(u)) { const nd = ud + e.c; if (nd < (dist.has(e.b) ? dist.get(e.b) : 1e18)) { dist.set(e.b, nd); prev.set(e.b, { k:u, st:e.st }); push(nd, e.b); } } }
if (!dist.has(E.k)) { console.error('OSM 步道從登山口接不到山頂（路線有斷點）'); process.exit(2); }
const pth = []; for (let k = E.k; k; ) { const n = ND.get(k), p = prev.get(k); pth.push({ x:n.x, y:n.y, st:!!(p && p.st) }); k = p && p.k; } pth.reverse();

// 每 1 公尺一點，海拔沿路取平均（5 公尺格子在窄稜上會忽高忽低），一公尺最多往下 0.6（DEM 小凹洞不要變成坑）
const pts = []; let acc = 0;
for (let i = 1; i < pth.length; i++) { const a = pth[i - 1], b = pth[i], L = Math.hypot(b.x - a.x, b.y - a.y);
  for (; acc <= L; acc += 1) { const t = acc / L; pts.push([a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, b.st ? 1 : 0]); } acc -= L; }
// smooth：前後各取幾公尺平均（routes.json 可改，預設 4＝9 公尺）。高山長路線在陡坡山腰上，OSM 線差幾公尺高度就差很多，用 15（31 公尺平均）
const SM = CFG.smooth || 4;
const hraw = pts.map(p => H(p[0], p[1])), hs = hraw.map((_, i) => { let s = 0, c = 0; for (let k = -SM; k <= SM; k++) { const v = hraw[i + k]; if (v !== undefined) { s += v; c++; } } return s / c; });
for (let i = 1; i < hs.length; i++) if (hs[i] < hs[i - 1] - 0.6) hs[i] = hs[i - 1] - 0.6;
const cm = hs.map(h => Math.round(h * 100)), d = cm.slice(1).map((v, i) => v - cm[i]), st = [];
for (let i = 0; i < pts.length; i++) if (pts[i][2]) { if (st.length && st[st.length - 1][1] === i - 1) st[st.length - 1][1] = i; else st.push([i, i]); }
const out = { v:1, src:{ dem:'主人提供的 5 公尺數值地形資料（向政府購買）', route:'© OpenStreetMap contributors (ODbL)' }, len:pts.length - 1, h0:cm[0], d, st };
const OUT = path.join(__dirname, ID + '.route.json');
fs.writeFileSync(OUT, JSON.stringify(out));

// ── 核對：起點、最高點、總爬升；斷點、折返、高度不合理的地方列出來（不修，交給人判斷）──
let up = 0, dn = 0, top = 0; for (let i = 1; i < hs.length; i++) { const x = hs[i] - hs[i - 1]; if (x > 0) up += x; else dn -= x; if (hs[i] > hs[top]) top = i; }
const warn = [];
if (hraw.some(v => v !== v)) warn.push('路線上有地形格子沒資料的地方');
if (sGap > 30) warn.push(`登山口離最近的 OSM 步道 ${sGap.toFixed(0)} 公尺`);
if (eGap > 30) warn.push(`山頂離最近的 OSM 步道 ${eGap.toFixed(0)} 公尺`);
for (let i = 1; i < pth.length; i++) { const L = Math.hypot(pth[i].x - pth[i - 1].x, pth[i].y - pth[i - 1].y); if (L > 80) warn.push(`第 ${Math.round(pts.findIndex(p => Math.hypot(p[0] - pth[i - 1].x, p[1] - pth[i - 1].y) < 1))} 公尺附近 OSM 兩點相距 ${L.toFixed(0)} 公尺（可能是斷點硬接）`); }
// 折返：走了 60 公尺以上又回到 8 公尺內的同一個地方
for (let i = 0, last = -1e9; i < pts.length; i += 5) for (let j = i + 60; j < pts.length; j += 5) if (Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]) < 8 && i - last > 100) { warn.push(`第 ${i} 公尺和第 ${j} 公尺是同一個地方（折返）`); last = i; break; }
// 高度不合理：10 公尺內坡度超過 100%
for (let i = 10, last = -1e9; i < hs.length; i++) { const g = Math.abs(hs[i] - hs[i - 10]) / 10; if (g > 1 && i - last > 50) { warn.push(`第 ${i - 10}～${i} 公尺坡度 ${(g * 100).toFixed(0)}%`); last = i; } }
console.log(JSON.stringify({ id:ID, len:out.len, start:+hs[0].toFixed(1), end:+hs[hs.length - 1].toFixed(1), top:+hs[top].toFixed(1), topAt:top, up:Math.round(up), down:Math.round(dn), stairs:st.length, bytes:fs.statSync(OUT).size, warn }, null, 1));
