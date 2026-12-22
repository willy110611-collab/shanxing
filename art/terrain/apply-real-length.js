// 把真實路線的長度、起點海拔、山頂海拔、山頂經緯度、沿途站點位置寫回 js/data.js（主人 2026-12-22：「長度不改的話不就跟實際不符了嗎？…我偏好改」）
// 用法：node art/terrain/apply-real-length.js <geo 資料夾>
//   geo 資料夾：每座山跑一次 build-route.js（照 routes.json）的輸出 <id>.out.json（有 geo、startLL、endLL、start、end）
// 只跑一次（之後 data.js 的 dist 就是真實長度）；再跑會發現 LEGACY_DIST 已經在，直接停下來，不會把舊長度蓋掉
// 寫進 data.js 的：
//   1. 每座山的 dist（只留 SX.REC 一處，基本資料那一行的 dist 拿掉）＝ 地形檔的 len
//   2. 基本資料的 startAlt ＝ 真實起點地形高度；不是百岳的 alt ＝ 真實終點地形高度；百岳的海拔寫在百岳帳（官方山頂高度），
//      5 公尺地形取平均後山頂會低幾公尺，差 20 公尺以內照官方，超過的改真實（志佳陽大山）；大霸尖山保留 3490（終點在塔底，主控 2026-12-22）
//   3. lat、lon ＝ OSM 上同名的山頂點（3 公里內），沒有的用路線終點（嘉明湖＝湖邊、太平山＝步道終點）
//   4. 沿途站點的 m：OSM 上找得到同名點、離路線 150 公尺內、順序沒亂的，用它在真實路線上的位置；其他照比例
//   5. SX.LEGACY_DIST（舊長度，只給 SX.toServerM／SX.fromServerM 換算用）、SX.SLOPE（每座山 40 段的坡度速度倍率）
'use strict';
const fs = require('fs'), path = require('path');
const GEO = process.argv[2], DJ = path.join(__dirname, '../../js/data.js');
global.window = global; global.SX = {}; require(DJ);
let src = fs.readFileSync(DJ, 'utf8');
if (/SX\.LEGACY_DIST = \{/.test(src)) { console.error('data.js 已經有 SX.LEGACY_DIST（換過真實長度了），不再跑'); process.exit(1); }
const osm = JSON.parse(fs.readFileSync(path.join(__dirname, '../../../../../參考資料/地形/osm/trails-near-peaks.json'), 'utf8'));
const NODES = osm.elements.filter(e => e.type === 'node' && e.tags && e.tags.name);
const dm = (a, b) => Math.hypot((a[0] - b[0]) * 110950, (a[1] - b[1]) * 111320 * Math.cos(a[0] * Math.PI / 180));
const bare = x => { x = x.replace(/\s/g, '').replace(/[（(].*?[)）]/g, '').replace(/(登山口|步道口|入口|停車場|登山步道|步道|路線|山徑)/g, ''); const y = x.replace(/山/g, ''); return y.length >= 2 ? y : x; };
// tm2 → 經緯度（反算，只拿來量 OSM 點離路線多遠；用正算加牛頓法，精度到公分）
const tm2 = (() => { const t = fs.readFileSync(path.join(__dirname, 'build-route.js'), 'utf8').split('\n').slice(24, 28).join('\n'); return new Function(t + '; return tm2;')(); })();
const tobler = s => Math.exp(-3.5 * Math.abs(s + 0.05)) / Math.exp(-3.5 * 0.05);   // Tobler 1993，平路＝1
const SL_N = 40, SL_LO = 0.6, SL_HI = 1.25, SL_W = 10;   // 40 段；倍率夾 0.6～1.25；坡度取前後 10 公尺

const LEG = {}, SLOPE = {}, rep = [];
for (const m of SX.MOUNTAINS) {
  const id = m.id, o = JSON.parse(fs.readFileSync(path.join(GEO, id + '.out.json'), 'utf8')), J = JSON.parse(fs.readFileSync(path.join(__dirname, id + '.route.json'), 'utf8'));
  if (o.len !== J.len) throw new Error(id + ' geo 和地形檔長度不同');
  const L = J.len, old = m.dist; LEG[id] = old;
  // 坡度倍率：每公尺 Tobler、夾上下限，每段的倍率＝段長÷段內時間，整條正規化讓總時間＝長度÷1（平均倍率 1）
  const h = [J.h0 / 100]; for (const d of J.d) h.push(h[h.length - 1] + d / 100);
  const bt = new Array(SL_N).fill(0), bl = new Array(SL_N).fill(0);
  for (let i = 0; i < L; i++) { const a = Math.max(0, i - SL_W), b = Math.min(L, i + SL_W), f = Math.min(SL_HI, Math.max(SL_LO, tobler((h[b] - h[a]) / (b - a)))), k = Math.min(SL_N - 1, Math.floor(i / L * SL_N)); bt[k] += 1 / f; bl[k] += 1; }
  let k = bl.map((l, i) => l / bt[i]); const T = bl.reduce((s, l, i) => s + l / k[i], 0) / L; k = k.map(x => x * T);
  SLOPE[id] = k.map(x => +x.toFixed(3));
  // 站點：OSM 同名點在路線上的位置
  const G = o.geo, wp = (m.waypoints || []).map(w => ({ ...w })), E0 = G[G.length - 1];
  const at = t => { let b = 1e9, bi = 0; G.forEach((g, i) => { const d = Math.hypot(g[0] - t[0], g[1] - t[1]); if (d < b) { b = d; bi = i; } }); return [b, Math.min(L, bi * 20)]; };
  const nw = wp.map((w, i) => { if (i === 0) return 0; if (i === wp.length - 1) return L; const p = Math.round(w.m / old * L), wn = bare(w.name);
    if (wn.length >= 2) { let best = null; for (const n of NODES) { const b2 = bare(n.tags.name); if (!(b2 === wn || (b2.includes(wn) && wn.length >= 3) || (wn.includes(b2) && b2.length >= 3))) continue; const t = tm2(n.lat, n.lon); if (Math.hypot(t[0] - E0[0], t[1] - E0[1]) > 8000) continue; const r = at(t); if (r[0] <= 150 && r[1] < L - 50 && (!best || r[0] < best[0])) best = r; }   // 貼到終點附近的不算（同名點不在路線上，最近的是終點） if (best) return { osm:Math.round(best[1]), p }; }
    return p; });
  const out = nw.map(x => typeof x === 'object' ? x.osm : x);
  for (let i = 1; i < out.length; i++) if (out[i] <= out[i - 1]) { const x = nw[i]; out[i] = typeof x === 'object' ? x.p : x; if (out[i] <= out[i - 1]) out[i] = out[i - 1] + 1; }   // 順序亂了就照比例
  if (id === 'liwu') { /* 起點地形 3082 比山頂 3070.6 高（從稜線上的營地出發），遊戲要起點比山頂低：起點海拔保留 data.js 的 3000 */ }
  // 山頂經緯度
  let ll = o.endLL, why = '路線終點';
  if (!['jiaming', 'taiping', 'daba'].includes(id)) { let best = 1e9; for (const n of NODES) if (n.tags.natural === 'peak' && n.tags.name.replace(/\s/g, '').replace(/山/g, '') === m.name.replace(/山/g, '')) { const d = dm([n.lat, n.lon], o.endLL); if (d < 3000 && d < best) { best = d; ll = [n.lat, n.lon]; why = 'OSM 山頂點'; } } }
  if (id === 'daba') { const n = NODES.find(n => n.tags.natural === 'peak' && n.tags.name === '大霸尖山'); if (n) { ll = [n.lat, n.lon]; why = 'OSM 山頂點（終點在塔底）'; } }
  const startAlt = id === 'liwu' ? m.startAlt : Math.round(o.start);
  const altNew = m.baiyue ? (id === 'daba' ? m.alt : Math.abs(o.end - m.alt) > 20 ? Math.round(o.end) : m.alt) : Math.round(o.end);
  rep.push({ id, name:m.name, dist:[old, L], startAlt:[m.startAlt, startAlt], alt:[+m.alt.toFixed(1), altNew], ll:[[m.lat, m.lon], ll.map(v => +v.toFixed(5)), why, Math.round(dm([m.lat, m.lon], ll))], wp:wp.map((w, i) => `${w.name} ${w.m}→${out[i]}${typeof nw[i] === 'object' ? '（OSM）' : ''}`) });

  // ── 改 data.js 文字 ──
  // 基本資料那一行：startAlt、lat、lon（百岳以外的 alt），拿掉 dist
  const bi = src.indexOf(`{ id:'${id}',`); if (bi < 0) throw new Error(id + ' 找不到基本資料');
  const be = src.indexOf('\n', bi); let line = src.slice(bi, be);
  line = line.replace(/startAlt:[\d.]+/, 'startAlt:' + startAlt).replace(/lon:[\d.]+/, 'lon:' + ll[1].toFixed(5)).replace(/lat:[\d.]+/, 'lat:' + ll[0].toFixed(5)).replace(/,\s*dist:[\d.]+/, '');
  if (!m.baiyue) line = line.replace(/\balt:[\d.]+/, 'alt:' + altNew);
  src = src.slice(0, bi) + line + src.slice(be);
  // SX.REC：dist、waypoints 的 m
  const ri = src.indexOf(`\n  ${id}: { recMin:`); if (ri < 0) throw new Error(id + ' 找不到 SX.REC');
  const nx = /\n  \S/g; nx.lastIndex = ri + 1; const re = nx.exec(src).index;   // 下一座山（SX.REC 每座山第一行縮兩格，續行縮四格）
  let blk = src.slice(ri, re);
  blk = blk.replace(/dist:[\d.]+/, 'dist:' + L);
  let wi = 0; blk = blk.replace(/waypoints:\[(.*?)\]/s, (all, inner) => 'waypoints:[' + inner.replace(/\{m:[\d.]+,/g, () => `{m:${out[wi++]},`) + ']');
  if ((m.waypoints || []).length && wi !== wp.length) throw new Error(id + ` 站點數對不上 ${wi}/${wp.length}`);
  src = src.slice(0, ri) + blk + src.slice(re);
  if (m.baiyue && altNew !== m.alt) { const ni = src.indexOf(`name:'${m.name}'`, src.indexOf('SX.BAIYUE')); const ne = src.indexOf('}', ni); src = src.slice(0, ni) + src.slice(ni, ne).replace(/alt:[\d.]+/, 'alt:' + altNew) + src.slice(ne); }
}
// 舊長度表、坡度表：放在 SX.rawSpeed 前面
const tbl = `// ───────── 真實路線長度（主人 2026-12-22）───────── 由 art/terrain/apply-real-length.js 產生
// SX.LEGACY_DIST：換真實長度以前每座山的長度（公尺）。只給 SX.toServerM／SX.fromServerM 用（伺服器和線上傳的位置一律是舊長度的公尺，
// 新舊版同隊看得懂彼此、伺服器資料不用改）；遊戲其他地方都讀 m.dist（真實長度），不准讀這張表、也不准自己乘除
SX.LEGACY_DIST = ${JSON.stringify(LEG)};
// SX.SLOPE：每座山分 ${SL_N} 段的坡度速度倍率（Tobler 1993 步行函數 v＝6·exp(−3.5·|坡度＋0.05|)，平路＝1；坡度取前後 ${SL_W} 公尺的真實高度，
// 每公尺先夾在 ${SL_LO}～${SL_HI}，再整條正規化，走完全程的時間跟不分坡度一樣＝recMin）。出處：W. Tobler, Three Presentations on Geographical Analysis and Modeling, NCGIA Technical Report 93-1 (1993)
SX.SLOPE = ${JSON.stringify(SLOPE)};
`;
const k0 = src.indexOf('SX.rawSpeed = m =>'); src = src.slice(0, k0) + tbl + src.slice(k0);
fs.writeFileSync(DJ, src);
fs.writeFileSync(path.join(GEO, 'apply-report.json'), JSON.stringify(rep, null, 1));
console.log('寫好', rep.length, '座');
