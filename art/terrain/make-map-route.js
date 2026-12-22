// 右上地圖和登山畫面的彎（m.route）換成真實路線的形狀（主控 2026-12-22 轉主人：「每座山都請一律用我5MDEM去修正成真實路線」，地圖形狀和畫面的彎也要是真實的）
// 用法：node art/terrain/make-map-route.js <geo 資料夾> [--write] [ids]
//   geo 資料夾：每座山跑一次 build-route.js（照 routes.json，跟地形檔同一次）的輸出 <id>.out.json，裡面的 geo 是真實路線每 20 公尺一點（TWD97 平面座標）
//   不加 --write：只印每座山用哪一級平滑、點數、轉彎同步檢查的結果
// 做法：
//   1. 真實路線（OSM 步道）每 5 公尺取一點，用高斯平滑把密集的之字彎磨圓（σ 從 SIGMAS 由小到大試，取第一個通過轉彎同步檢查的；
//      畫面的彎照現在的規則 SX.routeTurns，最急多少不變）
//   2. 再用 Douglas–Peucker 簡化：點數至少每 50 公尺一點（check.js 的規定），直線上不會留等距的點
//   3. 沿途站點釘在真實位置（點的第三個值＝站點名字），起點、終點是 0 和全長
//   4. 正規化到 0～1（等比例，東＝x 往右、北＝上），寫進 js/data.js 的 SX.REC.<id>.route
//   5. 地形檔 <id>.route.json 記 plan：這條 route 的指紋。check.js 檢查 data.js 的 route 和地形檔是同一次產生的（不會一份新一份舊）
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '../..'), GEO = process.argv[2], WRITE = process.argv.includes('--write');
const ONLY = (process.argv.slice(3).find(a => !a.startsWith('--')) || '').split(',').filter(Boolean);
const DJ = path.join(ROOT, 'js/data.js');
const load = () => { const sb = { window:{}, console }; sb.window = sb; vm.createContext(sb); vm.runInContext(fs.readFileSync(DJ, 'utf8'), sb); return sb.SX; };
const SX = load();
const SIGMAS = [0, 6, 10, 15, 20, 28, 38, 50, 65];
const PAD = 0.06;
const fnv = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
SX.routeKey = fnv;

// 每 5 公尺一點（照真實里程 0～L）
function resample(G, L){
  const cum = [0]; for (let i = 1; i < G.length; i++) cum.push(cum[i - 1] + Math.hypot(G[i][0] - G[i - 1][0], G[i][1] - G[i - 1][1]));
  const k = L / cum[cum.length - 1], out = [];
  for (let s = 0, j = 0; s <= L + 1e-6; s += 5) { const c = s / k; while (j < G.length - 2 && cum[j + 1] < c) j++; const t = Math.min(1, Math.max(0, (c - cum[j]) / ((cum[j + 1] - cum[j]) || 1))); out.push([G[j][0] + (G[j + 1][0] - G[j][0]) * t, G[j][1] + (G[j + 1][1] - G[j][1]) * t, s]); }
  if (out[out.length - 1][2] < L) out.push([G[G.length - 1][0], G[G.length - 1][1], L]);
  return out;
}
function smooth(P, sigma){
  if (!sigma) return P.map(p => p.slice());
  const r = Math.ceil(sigma * 2.5 / 5), w = []; for (let i = -r; i <= r; i++) w.push(Math.exp(-((i * 5) ** 2) / (2 * sigma * sigma)));
  return P.map((p, i) => { if (i === 0 || i === P.length - 1) return p.slice(); let x = 0, y = 0, s = 0; for (let k = -r; k <= r; k++) { const q = P[Math.max(0, Math.min(P.length - 1, i + k))], ww = w[k + r]; x += q[0] * ww; y += q[1] * ww; s += ww; } return [x / s, y / s, p[2]]; });
}
// Douglas–Peucker，keep：一定要留的點（站點）
function dp(P, tol, keep){
  const on = new Uint8Array(P.length); on[0] = on[P.length - 1] = 1; keep.forEach(i => on[i] = 1);
  const ks = [...new Set([0, ...keep, P.length - 1])].sort((a, b) => a - b), st = [];
  for (let i = 1; i < ks.length; i++) st.push([ks[i - 1], ks[i]]);
  while (st.length) { const [a, b] = st.pop(); if (b - a < 2) continue; const ax = P[a][0], ay = P[a][1], dx = P[b][0] - ax, dy = P[b][1] - ay, L = Math.hypot(dx, dy) || 1; let mx = -1, mi = -1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((P[i][0] - ax) * dy - (P[i][1] - ay) * dx) / L; if (d > mx) { mx = d; mi = i; } }
    if (mx > tol) { on[mi] = 1; st.push([a, mi], [mi, b]); } }
  return P.filter((_, i) => on[i]);
}
// check.js「路線和轉彎同步」第 2、3 項同一套算法（點數、直線補點、地圖和里程對得上、轉彎同步），回傳問題清單
function audit(m){
  const out = [], rt = m.route, rm = m.routeM, n = rt.length, deg = 180 / Math.PI, SEGC = 1.6;
  if (rm.some((v, i) => i && !(v > rm[i - 1]))) return ['routeM 沒有一路變大'];
  if (n < Math.ceil(m.dist / 50)) out.push('點太少');
  let fill = 0; for (let i = 1; i < n - 1; i++) { const ax = rt[i][0] - rt[i - 1][0], ay = rt[i][1] - rt[i - 1][1], bx = rt[i + 1][0] - rt[i][0], by = rt[i + 1][1] - rt[i][1], la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
    if (la && lb && Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by)) < 0.5 / deg && Math.abs(la - lb) / Math.max(la, lb) < 0.05) fill++; }
  if (fill >= 3 && fill / (n - 2) > 0.1) out.push('直線等距點太多');
  const cum = [0]; for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(rt[i][0] - rt[i - 1][0], rt[i][1] - rt[i - 1][1]));
  for (let i = 0; i < n; i++) if (Math.abs(cum[i] / cum[n - 1] - rm[i] / m.dist) > 0.1) { out.push('地圖和里程差超過 10%'); break; }
  const N = Math.ceil((m.dist + 320) / SEGC), cs = SX.routeTurns(m, SEGC, N), H = new Float64Array(N + 1);
  for (let j = 0; j < N; j++) H[j + 1] = H[j] + cs[j];
  const hv = x => H[Math.max(0, Math.min(N, Math.round(x / SEGC)))];
  const tv = []; for (let i = 1; i < n - 1; i++) { const ax = rt[i][0] - rt[i - 1][0], ay = rt[i][1] - rt[i - 1][1], bx = rt[i + 1][0] - rt[i][0], by = rt[i + 1][1] - rt[i][1]; tv.push({ m:rm[i], a:Math.atan2(ax * by - ay * bx, ax * bx + ay * by) }); }
  const radar = (a, b) => tv.reduce((s, v) => s + (v.m > a && v.m <= b ? v.a : 0), 0);
  const st = SX.ROUTE_TURN.styles[SX.ROUTE_TURN.style], ext = v => Math.abs(v.a) / (Math.PI / 2) * st.len / 2 + 2 * st.smooth + 3;
  let bad = 0;
  for (const v of tv) {
    if (Math.abs(v.a) * deg < 40) continue;
    const w = Math.max(10, ext(v)), view = hv(v.m + w) - hv(v.m - w), r = radar(v.m - w, v.m + w);
    if (view * r <= 0 || Math.abs(view - r) * deg > Math.max(15, Math.abs(r) * deg * 0.25)) bad++;
    if (!tv.some(o => o !== v && Math.abs(o.m - v.m) < ext(v) + ext(o) + 5 && Math.abs(o.a) * deg >= 10)) {
      let sw = 0, sm = 0; for (let x = v.m - ext(v) - 5; x <= v.m + ext(v) + 5; x += SEGC) { const j = Math.round(x / SEGC); if (j >= 0 && j < N && cs[j] * v.a > 0) { sw += Math.abs(cs[j]); sm += Math.abs(cs[j]) * x; } }
      if (sw && Math.abs(sm / sw - v.m) > 10) bad++;
    }
  }
  for (let x = 0; x <= m.dist; x += 5) if (!tv.some(v => Math.abs(v.m - x) <= 5 + ext(v) && Math.abs(v.a) * deg >= 2) && Math.abs(hv(x + 5) - hv(x - 5)) * deg > 3) bad++;
  if (bad) out.push('轉彎同步 ' + bad + ' 處');
  // 最急：畫面上每 10 公尺最多轉幾度（給主控看最急的 10 座）
  let mx = 0; for (let x = 0; x + 10 <= m.dist; x += 5) mx = Math.max(mx, Math.abs(hv(x + 10) - hv(x)) * deg);
  out.max10 = mx; let tot = 0; for (let j = 0; j < N; j++) tot += Math.abs(cs[j]); out.perKm = tot * deg / (m.dist / 1000);
  return out;
}
function build(m, o, sigma){
  const L = m.dist, P = smooth(resample(o.geo, L), sigma);
  const wps = m.waypoints.slice(1, -1).map(w => ({ name:w.name, i:Math.max(1, Math.min(P.length - 2, Math.round(w.m / 5))) }));
  const keep = wps.map(w => w.i), need = Math.ceil(L / 50);
  let lo = 0.01, hi = 50, Q = null;   // 容許誤差（公尺）：找點數剛好夠（需要的 1～1.3 倍）
  for (let k = 0; k < 40; k++) { const t = Math.sqrt(lo * hi), q = dp(P, t, keep); if (q.length < need) hi = t; else { Q = q; lo = t; if (q.length <= need * 1.3) break; } }
  if (!Q) Q = P;
  let x0 = 1e18, x1 = -1e18, y0 = 1e18, y1 = -1e18; Q.forEach(p => { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); });
  const ext = Math.max(x1 - x0, y1 - y0) / (1 - 2 * PAD), ox = (x0 + x1) / 2 - ext / 2, oy = (y0 + y1) / 2 + ext / 2;
  const route = Q.map(p => { const r = [+((p[0] - ox) / ext).toFixed(4), +((oy - p[1]) / ext).toFixed(4)]; const w = wps.find(w => P[w.i] === p); if (w) r.push(w.name); return r; });
  for (let i = route.length - 1; i > 0; i--) if (route[i][0] === route[i - 1][0] && route[i][1] === route[i - 1][1] && !route[i][2]) route.splice(i, 1);   // 四捨五入後重疊的點
  const mm = Object.assign(Object.create(m), { route });
  mm.routeM = SX.routeMeters(mm);
  return mm;
}

const res = [];
let src = fs.readFileSync(DJ, 'utf8');
for (const m of SX.MOUNTAINS) {
  if (ONLY.length && !ONLY.includes(m.id)) continue;
  const o = JSON.parse(fs.readFileSync(path.join(GEO, m.id + '.out.json'), 'utf8'));
  let best = null;
  for (const s of SIGMAS) { const mm = build(m, o, s), a = audit(mm); if (!a.length) { best = { s, mm, a }; break; } if (!best || a.length < best.a.length) best = { s, mm, a }; }
  res.push({ id:m.id, name:m.name, sigma:best.s, n:best.mm.route.length, need:Math.ceil(m.dist / 50), bad:best.a.join('、'), max10:+best.a.max10.toFixed(1), perKm:+best.a.perKm.toFixed(0), old:m.route.length });
  console.log(`${m.name} σ=${best.s} 點 ${best.mm.route.length}（舊 ${m.route.length}） 每 10 公尺最多轉 ${best.a.max10.toFixed(0)}° ${best.a.length ? '✗ ' + best.a.join('、') : '✓'}`);
  if (WRITE) {
    const ri = src.indexOf(`\n  ${m.id}: { recMin:`); if (ri < 0) throw new Error(m.id + ' 找不到 SX.REC');
    const nx = /\n  \S/g; nx.lastIndex = ri + 1; const re = nx.exec(src).index; let blk = src.slice(ri, re);
    const js = JSON.stringify(best.mm.route).replace(/"/g, "'");
    if (/routeSrc:'osm', route:\[/.test(blk)) blk = blk.replace(/routeSrc:'osm', route:\[.*?\]\],/s, `routeSrc:'osm', route:${js},`);
    else if (/\broute:\[/.test(blk)) blk = blk.replace(/\broute:\[.*?\]\],/s, `routeSrc:'osm', route:${js},`);
    else blk = blk.replace(/(dist:\d+,)/, `$1\n    routeSrc:'osm', route:${js},`);
    src = src.slice(0, ri) + blk + src.slice(re);
    const rf = path.join(__dirname, m.id + '.route.json'), J = JSON.parse(fs.readFileSync(rf, 'utf8'));
    J.plan = fnv(js); fs.writeFileSync(rf, JSON.stringify(J));
  }
}
if (WRITE) fs.writeFileSync(DJ, src);
fs.writeFileSync(path.join(GEO, 'map-route-report.json'), JSON.stringify(res, null, 1));
console.log('沒過：', res.filter(r => r.bad).map(r => r.name + '（' + r.bad + '）').join('，') || '沒有');
