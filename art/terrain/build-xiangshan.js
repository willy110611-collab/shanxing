// 全 3D 試作的真實地形（象山）：把本機的原始資料處理成遊戲用的小檔 art/terrain/xiangshan.json、xiangshan.bin
// 用法：node art/terrain/build-xiangshan.js <5 公尺地形剪好的檔（不含副檔名）> <30 公里遠山檔> <OSM 步道 json> <WorldCover tif>
// 原始大檔不進版控（地形放在「參考資料/地形」，OSM、WorldCover 放在暫存資料夾）。
// 座標：TWD97 TM2（中央經線 121°，k 0.9999，東偏 250000）。遊戲裡的座標以步道入口為原點：x 往東、z 往南（-北）、y 是海拔（公尺）
// 路線：OSM 的「象山自然步道(主線)」「象山一線天步道」從象山步道入口接到象山山頂（偏好名字有象山的步道），© OpenStreetMap contributors（ODbL）
// 地面種類：ESA WorldCover 10 m 2021 v200（CC BY 4.0），© ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021)
'use strict';
const fs = require('fs'), zlib = require('zlib');
const [NEAR, FAR, OSM, WC] = process.argv.slice(2);
const OUT = __dirname + '/xiangshan';
const START = [25.02735, 121.57073], END = [25.02654, 121.57554];   // 象山步道入口（信義路五段 150 巷）、象山山頂
const MID = { step:20, pad:500 }, SIDE = { step:5, pad:80 }, FARG = { step:200, half:8000 }, LC = { step:10 };

// ── 經緯度 → TM2 ──
function tm2(lat, lon){ const a = 6378137, f = 1 / 298.257222101, k0 = 0.9999, e2 = f * (2 - f), ep2 = e2 / (1 - e2), p = lat * Math.PI / 180, l = (lon - 121) * Math.PI / 180;
  const N = a / Math.sqrt(1 - e2 * Math.sin(p) ** 2), T = Math.tan(p) ** 2, C = ep2 * Math.cos(p) ** 2, A = Math.cos(p) * l;
  const M = a * ((1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 ** 3 / 256) * p - (3 * e2 / 8 + 3 * e2 * e2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * p) + (15 * e2 * e2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * p) - (35 * e2 ** 3 / 3072) * Math.sin(6 * p));
  return [250000 + k0 * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5 / 120), k0 * (M + N * Math.tan(p) * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24 + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6 / 720))]; }
// ── 剪好的地形格子（.f32 + .json），雙線性內插 ──
function grid(f){ const m = JSON.parse(fs.readFileSync(f + '.json')), z = new Float32Array(fs.readFileSync(f + '.f32').buffer.slice(0)), n = m.n;
  m.at = (x, y) => { const u = (x - m.x0) / m.step - 0.5, v = (m.y0 - y) / m.step - 0.5, i = Math.floor(v), j = Math.floor(u), fu = u - j, fv = v - i, g = (a, b) => z[Math.max(0, Math.min(n - 1, a)) * n + Math.max(0, Math.min(n - 1, b))];
    return (g(i, j) * (1 - fu) + g(i, j + 1) * fu) * (1 - fv) + (g(i + 1, j) * (1 - fu) + g(i + 1, j + 1) * fu) * fv; };
  return m; }
const near = grid(NEAR), far = grid(FAR);
const H = (x, y) => { const u = (x - near.x0) / near.step, v = (near.y0 - y) / near.step; return u > 1 && v > 1 && u < near.n - 2 && v < near.n - 2 ? near.at(x, y) : far.at(x, y); };

// ── 路線：OSM 步道接起來（Dijkstra，名字有象山的步道比較便宜）──
const osm = JSON.parse(fs.readFileSync(OSM)), key = p => p.lat.toFixed(7) + ',' + p.lon.toFixed(7), ND = new Map(), ED = new Map();
const node = p => { const k = key(p); if (!ND.has(k)) { const t = tm2(p.lat, p.lon); ND.set(k, { k, x:t[0], y:t[1] }); ED.set(k, []); } return ND.get(k); };
for (const w of osm.elements) { if (!w.geometry) continue; const g = w.geometry, nm = (w.tags && w.tags.name) || '', pref = /象山自然步道|一線天/.test(nm) ? 1 : /象山/.test(nm) ? 1.5 : 4, st = w.tags && w.tags.highway === 'steps';
  for (let i = 1; i < g.length; i++) { const a = node(g[i - 1]), b = node(g[i]), L = Math.hypot(a.x - b.x, a.y - b.y); ED.get(a.k).push({ b:b.k, c:L * pref, st }); ED.get(b.k).push({ b:a.k, c:L * pref, st }); } }
const nearest = ll => { const t = tm2(ll[0], ll[1]); let best = null, bd = 1e9; for (const n of ND.values()) { const d = Math.hypot(n.x - t[0], n.y - t[1]); if (d < bd) { bd = d; best = n; } } return best; };
const S = nearest(START), E = nearest(END), dist = new Map([[S.k, 0]]), prev = new Map(), done = new Set();
for (;;) { let u = null, ud = 1e18; for (const [k, d] of dist) if (!done.has(k) && d < ud) { ud = d; u = k; } if (!u || u === E.k) break; done.add(u);
  for (const e of ED.get(u)) { const nd = ud + e.c; if (nd < (dist.has(e.b) ? dist.get(e.b) : 1e18)) { dist.set(e.b, nd); prev.set(e.b, { k:u, st:e.st }); } } }
const path = []; for (let k = E.k; k; ) { const n = ND.get(k), p = prev.get(k); path.push({ x:n.x, y:n.y, st:!!(p && p.st) }); k = p && p.k; } path.reverse();
const E0 = path[0].x, N0 = path[0].y, H0 = H(E0, N0);
// 每 1 公尺一點：[x, z, 海拔, 這一公尺是不是 OSM 標的階梯]。海拔沿路取 9 公尺平均（5 公尺格子在窄稜上會忽高忽低）
const pts = []; let acc = 0;
for (let i = 1; i < path.length; i++) { const a = path[i - 1], b = path[i], L = Math.hypot(b.x - a.x, b.y - a.y);
  for (; acc <= L; acc += 1) { const t = acc / L; pts.push([a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, b.st ? 1 : 0]); } acc -= L; }
const hraw = pts.map(p => H(p[0], p[1])), hs = hraw.map((_, i) => { let s = 0, c = 0; for (let k = -4; k <= 4; k++) { const v = hraw[i + k]; if (v !== undefined) { s += v; c++; } } return s / c; });
for (let i = 1; i < hs.length; i++) if (hs[i] < hs[i - 1] - 0.6) hs[i] = hs[i - 1] - 0.6;   // 一公尺最多往下 0.6（DEM 小凹洞不要變成坑）
const route = pts.map((p, i) => [+(p[0] - E0).toFixed(2), +(-(p[1] - N0)).toFixed(2), +hs[i].toFixed(2), p[2]]);

// ── 格子：以步道入口為原點；mid 20 公尺（看得到的中景地面）、side 5 公尺（步道兩側推算用）、far 200 公尺（遠山）、lc 10 公尺（地面種類）──
let minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9; for (const r of route) { minx = Math.min(minx, r[0]); maxx = Math.max(maxx, r[0]); minz = Math.min(minz, r[1]); maxz = Math.max(maxz, r[1]); }
function mk(step, x0, z0, x1, z1, fn, Arr, sc){ const nx = Math.ceil((x1 - x0) / step) + 1, nz = Math.ceil((z1 - z0) / step) + 1, a = new Arr(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) a[j * nx + i] = Math.round(fn(x0 + i * step, z0 + j * step) * sc); return { x0, z0, step, nx, nz, a }; }
const hAtXZ = (x, z) => H(E0 + x, N0 - z);
const mid = mk(MID.step, Math.floor((minx - MID.pad) / MID.step) * MID.step, Math.floor((minz - MID.pad) / MID.step) * MID.step, maxx + MID.pad, maxz + MID.pad, hAtXZ, Int16Array, 10);
const side = mk(SIDE.step, Math.floor((minx - SIDE.pad) / 5) * 5, Math.floor((minz - SIDE.pad) / 5) * 5, maxx + SIDE.pad, maxz + SIDE.pad, hAtXZ, Int16Array, 10);
const farg = mk(FARG.step, -FARG.half, -FARG.half, FARG.half, FARG.half, (x, z) => Math.max(0, far.at(E0 + x, N0 - z)), Int16Array, 1);

// ── 地面種類（WorldCover：10 樹、20 灌木、30 草地、40 農地、50 建物、60 裸地、80 水、90 濕地、95 紅樹林、100 苔蘚）──
const fd = fs.openSync(WC, 'r'), hd = Buffer.alloc(32768); fs.readSync(fd, hd, 0, 32768, 0);
const ifd = hd.readUInt32LE(4), nt = hd.readUInt16LE(ifd), TG = {}; for (let i = 0; i < nt; i++) { const o = ifd + 2 + i * 12; TG[hd.readUInt16LE(o)] = { c:hd.readUInt32LE(o + 4), v:hd.readUInt32LE(o + 8), s:hd.readUInt16LE(o + 8) }; }
const TW = TG[322].s, TPR = Math.ceil(TG[256].s / TW), offs = TG[324].v, cnts = TG[325].v, tiles = new Map();
const rd32 = o => { const b = Buffer.alloc(4); fs.readSync(fd, b, 0, 4, o); return b.readUInt32LE(0); };
function wcPix(lat, lon){ const r = Math.floor((27 - lat) * 12000), c = Math.floor((lon - 120) * 12000), t = Math.floor(r / TW) * TPR + Math.floor(c / TW);
  let px = tiles.get(t); if (!px) { const o = rd32(offs + t * 4), n = rd32(cnts + t * 4), b = Buffer.alloc(n); fs.readSync(fd, b, 0, n, o); px = zlib.inflateSync(b); tiles.set(t, px); }
  return px[(r % TW) * TW + (c % TW)]; }
// 遊戲座標 → 經緯度：在入口附近用線性近似（1.5 公里內誤差不到 1 公尺）
const dd = 1e-4, b0 = tm2(START[0], START[1]), bLat = tm2(START[0] + dd, START[1]), bLon = tm2(START[0], START[1] + dd);
const J = [[(bLon[0] - b0[0]) / dd, (bLat[0] - b0[0]) / dd], [(bLon[1] - b0[1]) / dd, (bLat[1] - b0[1]) / dd]], det = J[0][0] * J[1][1] - J[0][1] * J[1][0];
const llOf = (x, z) => { const dE = E0 + x - b0[0], dN = N0 - z - b0[1]; return [START[0] + (-J[1][0] * dE + J[0][0] * dN) / det, START[1] + (J[1][1] * dE - J[0][1] * dN) / det]; };
const lc = mk(LC.step, mid.x0, mid.z0, mid.x0 + (mid.nx - 1) * mid.step, mid.z0 + (mid.nz - 1) * mid.step, (x, z) => { const l = llOf(x, z); return wcPix(l[0], l[1]); }, Uint8Array, 1);

// ── 寫檔（2026-12-22 主人：地形資料是向政府買的，能不能公開散布還不知道）──
// xiangshan.json（公開，遊戲要用）：只放路線每公尺的高度和石階標記（路線形狀取自 OpenStreetMap）
// xiangshan-grids.json＋xiangshan.bin（只放本機，.gitignore 擋掉，試玩站和正式版都不放）：兩側、遠山的地形格子和地面種類，只有 ?g3d=full 用
// bin 依序放 mid、side、far（Int16 小端；mid、side 是公寸，far 是公尺）、lc（Uint8）
const parts = [mid, side, farg, lc], bufs = [], meta = { v:2, src:{ dem:'地形高度：主人提供的 5 公尺數值地形資料（向政府購買）', route:'路線：© OpenStreetMap contributors (ODbL)' }, len:route.length - 1, route };
const gm = { v:2, src:{ landcover:'ESA WorldCover 10 m 2021 v200 (CC BY 4.0)' }, origin:{ E:+E0.toFixed(1), N:+N0.toFixed(1), H:+H0.toFixed(1) }, grids:{} };
let off = 0; ['mid', 'side', 'far', 'lc'].forEach((nm, k) => { const g = parts[k], b = Buffer.from(g.a.buffer); gm.grids[nm] = { x0:g.x0, z0:g.z0, step:g.step, nx:g.nx, nz:g.nz, off, bytes:b.length, type:g.a.BYTES_PER_ELEMENT === 1 ? 'u8' : 'i16', scale:nm === 'mid' || nm === 'side' ? 0.1 : 1 }; bufs.push(b); off += b.length; while (off % 4) { bufs.push(Buffer.alloc(1)); off++; } });
fs.writeFileSync(OUT + '.bin', Buffer.concat(bufs)); fs.writeFileSync(OUT + '.json', JSON.stringify(meta)); fs.writeFileSync(OUT + '-grids.json', JSON.stringify(gm));
const cnt = {}; for (const v of lc.a) cnt[v] = (cnt[v] || 0) + 1;
console.log('路線', meta.len, '公尺，海拔', hs[0].toFixed(1), '→', hs[hs.length - 1].toFixed(1), '；bin', off, 'bytes；json', fs.statSync(OUT + '.json').size, 'bytes；地面種類', JSON.stringify(cnt));
