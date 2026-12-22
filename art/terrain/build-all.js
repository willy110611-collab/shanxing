// 整批產生真實上下坡（主人 2026-12-22：「把所有的山都依照這個標準去製作」）
// 用法：node art/terrain/build-all.js <osm-extract.js 抽出的檔> <報告資料夾> (<山的 id>… | --group <山群>…) [--write] [--redo]
//   沒寫 --write 只試跑、出總表，不動 art/terrain；--write 時合格的山才寫進 art/terrain/<id>.route.json、routes.json、data.js 的 SX.TERRAIN_IDS
//   已經在 routes.json 的山照原本的設定重跑核對，不覆寫（--redo 才覆寫）
// 每座山自動設定：山頂＝data.js 經緯度 600 公尺內的 OSM 山頂點（名字相同的優先）；登山口＝build-route.js 自動找
//   （大概位置用 data.js 路線形狀和長度推回去）；範圍＝山頂到大概登山口外加一圈；偏好名字含山名的步道；起點 2000 公尺以上的山高度取 31 公尺平均，其他 9 公尺；一律 snap 18
//   接不通再試一次連碎石車道（highway=service）
// 合格條件（不合格維持原本程式算的坡，列出原因，不硬湊）：
//   接得通；山頂離 OSM 步道 60 公尺內；山頂（路線終點）和 data.js 海拔差 20 公尺內；長度和 data.js 差 15% 內（原定 10%，但 OSM 線一向比官方里程短：
//   玉山 −8%、雪山 −9%、雪山東峰 −14%，官方里程含之字坡、里程牌位置取整數）；
//   OSM 沒有名字相同的山頂點時，山頂取 data.js 經緯度 800 公尺內步道上地形最高的點（data.js 經緯度常只到小數兩位）；
//   起點海拔和 data.js startAlt 差 150 公尺內（startAlt 多半是山友記錄的整數，已做的 5 座差到 87 公尺）；自動找的登山口離大概位置 1.5 公里內
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process');
const argv = process.argv.slice(2), [OSM, REP] = argv, WRITE = argv.includes('--write'), REDO = argv.includes('--redo');
global.window = global; global.SX = {}; require(path.join(__dirname, '../../js/data.js'));
let ids = []; for (let i = 2; i < argv.length; i++) { const a = argv[i]; if (a === '--group') { const g = argv[++i]; ids.push(...SX.MOUNTAINS.filter(m => (m.group || '-') === g).map(m => m.id)); } else if (!a.startsWith('--')) ids.push(a); }
ids = [...new Set(ids)];
const RJ = path.join(__dirname, 'routes.json'), ROUTES = JSON.parse(fs.readFileSync(RJ, 'utf8'));
const HINTS = JSON.parse(fs.readFileSync(path.join(__dirname, 'route-hints.json'), 'utf8'));   // 依山群或 id 補充優先走的步道名字
// 同一個鍵可能同時是山群名和山的 id（xiugu、jiaming…）：寫了 _id:true 的只給那座山用，不套到同山群的其他山
const hintOf = m => { const g = HINTS[m.group], i = HINTS[m.id]; return { ...(g && !g._id ? g : {}), ...(i || {}) }; };
const osm = JSON.parse(fs.readFileSync(OSM, 'utf8')), PEAKS = osm.elements.filter(e => e.type === 'node' && e.tags && e.tags.natural === 'peak');
const STG = path.join(REP, 'stage'); fs.mkdirSync(STG, { recursive:true });
const dm = (a, b) => Math.hypot((a[0] - b[0]) * 110950, (a[1] - b[1]) * 111320 * Math.cos(a[0] * Math.PI / 180));
const core = nm => { const c = nm.replace(/(主峰|主山|大山|山|峰)$/, ''); return c.length >= 2 ? c : nm; };

function tm2(lat, lon){ const a = 6378137, f = 1 / 298.257222101, k0 = 0.9999, e2 = f * (2 - f), ep2 = e2 / (1 - e2), p = lat * Math.PI / 180, l = (lon - 121) * Math.PI / 180;
  const N = a / Math.sqrt(1 - e2 * Math.sin(p) ** 2), T = Math.tan(p) ** 2, C = ep2 * Math.cos(p) ** 2, A = Math.cos(p) * l;
  const M = a * ((1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 ** 3 / 256) * p - (3 * e2 / 8 + 3 * e2 * e2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * p) + (15 * e2 * e2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * p) - (35 * e2 ** 3 / 3072) * Math.sin(6 * p));
  return [250000 + k0 * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5 / 120), k0 * (M + N * Math.tan(p) * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24 + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6 / 720))]; }
// ── 獨立核對（主控 2026-12-22）：自動找登山口是照 startAlt、dist 挑的，再用同樣兩個數字驗收會「挑錯路也合格」，
//    所以另外用沒參與挑選的資料核對三項：登山口名稱、路線形狀、沿途有名字的點 ──
const NAMED = osm.elements.filter(e => e.type === 'node' && e.tags && e.tags.name).map(e => ({ nm:e.tags.name.replace(/\s/g, ''), t:tm2(e.lat, e.lon), ll:[e.lat, e.lon] }));
const bare = x => { x = x.replace(/\s/g, '').replace(/[（(].*?[)）]/g, '').replace(/(登山口|步道口|入口|停車場|登山步道|步道|路線|山徑)/g, ''); const y = x.replace(/山/g, ''); return y.length >= 2 ? y : x; };   // 去掉「山」後剩不到兩個字就保留（雪山登山口＝雪山）
const share = (a, b) => share1(bare(a), bare(b)) || share1(bare0(a), bare0(b));
const bare0 = x => x.replace(/\s/g, '').replace(/[（(].*?[)）]/g, '').replace(/(登山口|步道口|入口|停車場|登山步道|步道|路線|山徑)/g, '');
const share1 = (a, b) => { if (a.length < 2 || b.length < 2) return false; for (let i = 0; i + 2 <= a.length; i++) if (b.includes(a.slice(i, i + 2))) return true; return false; };
const wpNodes = (name, E0) => { const wn = bare(name); if (wn.length < 2) return []; return NAMED.filter(n => { const b2 = bare(n.nm); return b2.length >= 2 && (b2 === wn || (b2.includes(wn) && wn.length >= 3) || (wn.includes(b2) && b2.length >= 3)) && Math.hypot(n.t[0] - E0[0], n.t[1] - E0[1]) < 8000; }); };
// via:'auto'：data.js 沿途有名字的點，在 OSM 上找得到的（離山頂最近的同名點）就當成一定要經過的點。這樣第 3 項核對就不算獨立，總表會註明
function autoVia(m, end){ const E0 = tm2(end[0], end[1]), v = [];
  for (const w of (m.waypoints || []).slice(1, -1)) { const ns = wpNodes(w.name, E0); if (!ns.length) continue; ns.sort((a, b) => Math.hypot(a.t[0] - E0[0], a.t[1] - E0[1]) - Math.hypot(b.t[0] - E0[0], b.t[1] - E0[1])); v.push(ns[0].ll); }
  return v; }
function verify(m, o){
  const G = o.geo, S0 = G[0], E0 = G[G.length - 1], wp = m.waypoints || [], r = {};
  const dpath = t => { let b = 1e9, bi = 0; G.forEach((g, i) => { const d = Math.hypot(g[0] - t[0], g[1] - t[1]); if (d < b) { b = d; bi = i; } }); return [b, Math.min(1, bi * 20 / o.len)]; };
  // 1. 登山口名稱：data.js 第一個點（例：池有山登山口）和 OSM 起點 1 公里內有名字的點、前 4 公里經過的步道名字（林道入口常要走一段才接上有名字的林道），有兩個字一樣就算對上
  const th = (wp[0] && wp[0].name) || '', cand = [];
  for (const n of NAMED) if (Math.hypot(n.t[0] - S0[0], n.t[1] - S0[1]) < 1000) cand.push(n.nm);
  for (const x of (o.names || '').split(' / ')) { const k = x.lastIndexOf('→'), nm = x.slice(0, k); if (nm !== '（沒名字）') cand.push(nm); if (+x.slice(k + 1) > 4000) break; }
  const al = (HINTS._alias || {})[th] || []; const hit = cand.find(c => share(th, c) || al.some(a => share(a, c)));
  r.th = { ok:!!hit, txt:hit ? th + '＝' + hit : th + '（附近：' + ([...new Set(cand)].slice(0, 3).join('、') || '沒有名字') + '）' };
  // 2. 路線形狀：data.js 的 0～1 路線（x 往東、y 往南）頭尾對齊真實路線的登山口和山頂（平移、旋轉、縮放），量每一點離真實路線最遠多少
  //    （只對齊終點再照長度縮放的話，長度不同就會整條偏掉；頭尾對齊只看中間走的是不是同一條路）
  const R = m.route, P = R.map(p => [p[0], -p[1]]), pa = P[0], pb = P[P.length - 1], qa = S0, qb = E0;
  const vx = pb[0] - pa[0], vy = pb[1] - pa[1], wx = qb[0] - qa[0], wy = qb[1] - qa[1], vv = vx * vx + vy * vy || 1;
  const cr = (vx * wx + vy * wy) / vv, ci = (vx * wy - vy * wx) / vv;   // 複數 w/v：旋轉加縮放
  let dev = 0, devAt = 0;
  P.forEach((p, i) => { const dx = p[0] - pa[0], dy = p[1] - pa[1], t = [qa[0] + cr * dx - ci * dy, qa[1] + ci * dx + cr * dy], d = dpath(t)[0]; if (d > dev) { dev = d; devAt = i / (P.length - 1); } });
  const lim = Math.max(300, o.len * 0.06); r.shape = { ok:dev <= lim, txt:`頭尾對齊後最大偏離 ${Math.round(dev)} 公尺（約全程 ${Math.round(devAt * 100)}% 處；容許 ${Math.round(lim)}）` };
  // 3. 沿途有名字的點（山屋、營地、前峰、叉路…）：OSM 上找得到同名的點（山頂 8 公里內），看離路線多遠、在路線上的位置和 data.js 差多少
  const fd = [], bad = [];
  for (const w of wp.slice(1, -1)) { const wn = bare(w.name); if (wn.length < 2) continue;
    const ns = wpNodes(w.name, E0);
    if (!ns.length) continue; let best = null; for (const n of ns) { const [d, fr] = dpath(n.t); if (!best || d < best.d) best = { d, fr }; }
    const want = w.m / m.dist, okp = best.d <= 150 && Math.abs(best.fr - want) <= 0.15; fd.push(w.name); if (!okp) bad.push(`${w.name}離路線 ${Math.round(best.d)} 公尺、位置 ${Math.round(best.fr * 100)}%（data.js ${Math.round(want * 100)}%）`); }
  r.wp = { ok:fd.length > 0 && bad.length <= fd.length / 2, na:!fd.length, txt:!fd.length ? 'OSM 找不到同名的點' : `對上 ${fd.length - bad.length}／${fd.length}` + (bad.length ? '：' + bad.join('；') : '') };
  if (o.viaAuto) { r.wp.txt += '（沿途點拿來指定路線，這項不算獨立）'; r.wp.ok = false; r.wp.na = true; }
  r.n = [r.th, r.shape, r.wp].filter(x => x.ok).length; return r; }

// route-hints 其他欄位（via、demLink、end、smooth…）直接帶進設定；via:'auto' 換成 data.js 沿途點在 OSM 上的位置
function hintRest(m, end){ const H = hintOf(m), o = {};
  for (const k in H) if (!['pref', 'start', 'official', 'checked', 'checkedAll', 'viaShape', '_id', '_說明'].includes(k)) o[k] = H[k];
  if (o.end) o.endHigh = 0;   // 指定了終點就不要再往附近最高點爬
  if (o.via === 'auto') o.via = autoVia(m, o.end || end); return o; }
function autoCfg(m){
  // 山頂
  // 先找 3 公里內名字一樣的山頂點（「山」字不算：合歡北峰＝合歡山北峰）（data.js 經緯度有時差幾百公尺），沒有再找 600 公尺內最近的
  let end = [m.lat, m.lon], best = 1e9; const nm = p => (p.tags.name || '').replace(/\s/g, '');
  for (const p of PEAKS) { const d = dm([p.lat, p.lon], [m.lat, m.lon]); if (nm(p).replace(/山/g, '') === m.name.replace(/山/g, '') && d < 3000 && d < best) { best = d; end = [p.lat, p.lon]; } }
  let named = best < 1e9; if (!named) for (const p of PEAKS) { const d = dm([p.lat, p.lon], [m.lat, m.lon]); if (d < 600 && d < best) { best = d; end = [p.lat, p.lon]; } }
  // 大概的登山口：data.js 的路線形狀（0～1 正規化）和每點公尺數（routeM），比例尺＝總公尺／形狀總長
  const r = m.route, M = m.routeM; let L = 0; for (let i = 1; i < r.length; i++) L += Math.hypot(r[i][0] - r[i - 1][0], r[i][1] - r[i - 1][1]);
  const s = M[M.length - 1] / L, a = r[0], b = r[r.length - 1], dx = (a[0] - b[0]) * s, dy = (a[1] - b[1]) * s;
  const est = [end[0] - dy / 110950, end[1] + dx / (111320 * Math.cos(end[0] * Math.PI / 180))];
  const span = Math.max(Math.abs(est[0] - end[0]), Math.abs(est[1] - end[1])), pad = 0.025 + span * 0.35;
  return { end, bbox:[Math.min(est[0], end[0]) - pad, Math.min(est[1], end[1]) - pad, Math.max(est[0], end[0]) + pad, Math.max(est[1], end[1]) + pad].map(v => +v.toFixed(4)),
    ...(named ? {} : { endHigh:800 }), ...(hintOf(m).start ? { start:hintOf(m).start } : {}), pref:(hintOf(m).pref || []).concat([[core(m.name), 1.5]]), ...hintRest(m, end), smooth:m.startAlt >= 2000 ? 15 : 4, snap:18, auto:{ est:est.map(v => +v.toFixed(5)), alt:m.startAlt, dist:m.dist } };
}
function run(id, cfg){ const tmp = path.join(STG, id + '.cfg.json'); fs.writeFileSync(tmp, JSON.stringify({ [id]:cfg }));
  const r = cp.spawnSync(process.execPath, [path.join(__dirname, 'build-route.js'), id, OSM], { env:{ ...process.env, ROUTES:tmp, OUTD:STG }, encoding:'utf8', maxBuffer:1 << 26 });
  if (r.status !== 0) return { err:(r.stderr || '').trim().split('\n').pop() || '失敗' }; return JSON.parse(r.stdout); }

const rows = [];   // --redo：照自動設定重做，不用 routes.json 原本的設定
for (const id of ids) { const m = SX.M[id]; if (!m) { rows.push({ id, fail:['data.js 沒有這座山'] }); continue; }
  const have = !!ROUTES[id] && !REDO, cfg = have ? ROUTES[id] : autoCfg(m);
  // route-hints 指定的起點、終點、via 要在範圍內（data.js 經緯度只到小數兩位時，自動範圍會漏掉）
  if (!have) for (const p of [cfg.start, cfg.end, ...(Array.isArray(cfg.via) ? cfg.via : [])].filter(Boolean)) { const b = cfg.bbox; b[0] = Math.min(b[0], p[0] - 0.02); b[1] = Math.min(b[1], p[1] - 0.02); b[2] = Math.max(b[2], p[0] + 0.02); b[3] = Math.max(b[3], p[1] + 0.02); } let o = run(id, cfg), used = cfg;
  // viaShape:[0.34, …]：data.js 的路線（當初也是從 OSM 走出來的）頭尾對齊這次的登山口和山頂，取那幾個位置當一定要經過的點再跑一次
  const VS = !have && hintOf(m).viaShape; if (VS && !o.err) { const k = 110950, kx = 111320 * Math.cos(o.endLL[0] * Math.PI / 180), R = m.route, P = R.map(p => [p[0], -p[1]]), pa = P[0], pb = P[P.length - 1];
    const qa = [o.startLL[1] * kx, o.startLL[0] * k], qb = [o.endLL[1] * kx, o.endLL[0] * k], vx = pb[0] - pa[0], vy = pb[1] - pa[1], wx = qb[0] - qa[0], wy = qb[1] - qa[1], vv = vx * vx + vy * vy, cr = (vx * wx + vy * wy) / vv, ci = (vx * wy - vy * wx) / vv;
    const via = VS.map(fr => { const p = P[Math.round(fr * (P.length - 1))], dx = p[0] - pa[0], dy = p[1] - pa[1]; return [+((qa[1] + ci * dx + cr * dy) / k).toFixed(6), +((qa[0] + cr * dx - ci * dy) / kx).toFixed(6)]; });
    const c2 = { ...cfg, start:o.startLL, via:(cfg.via || []).concat(via) }; delete c2.auto; const o2 = run(id, c2); if (!o2.err) { o = o2; used = c2; } }
  if (o.err && !have && /斷點|接不到/.test(o.err)) { const c2 = { ...cfg, service:true }; const o2 = run(id, c2); if (!o2.err) { o = o2; used = c2; } }
  const row = { id, name:m.name, have, data:{ start:m.startAlt, alt:+m.alt.toFixed(1), dist:m.dist } };
  if (o.err) { row.fail = ['接不通：' + o.err]; rows.push(row); continue; }
  Object.assign(row, { len:o.len, start:o.start, top:o.top, end:o.end, up:o.up, down:o.down, steep:o.steep20, bytes:o.bytes, gap:o.gap, warn:o.warn, startLL:o.startLL, endLL:o.endLL, service:!!used.service });
  const f = [];
  if (o.gap.end > 60) f.push(`山頂離步道 ${o.gap.end} 公尺`);
  if (Math.abs(o.end - m.alt) > 20) f.push(`山頂 ${o.end.toFixed(0)}，data.js ${m.alt.toFixed(0)}，差 ${(o.end - m.alt).toFixed(0)}`);
  if (o.top - o.end > 20) row.warn = [`途中最高 ${o.top.toFixed(0)}（比山頂高，先翻過別的山）`].concat(o.warn);
  // 長度差不單獨當不合格（遊戲把真實路線等比放進 data.js 的長度，data.js 長度也可能不準）：獨立核對三項兩項對上才合格；長度差超過 15% 要三項都對上，或 route-hints 寫了官方里程
  const V = row.verify = verify(m, { ...o, viaAuto:hintOf(m).via === 'auto' }), far = Math.abs(o.len - m.dist) / m.dist > 0.15, H0 = hintOf(m);
  if (far) row.lenNote = `長度 ${o.len}，data.js ${m.dist}，差 ${Math.round((o.len - m.dist) / m.dist * 100)}%`;
  if (H0.official) row.official = H0.official;
  if (V.n < 2) f.push(`獨立核對只對上 ${V.n} 項`); else if (far && V.n < 3 && !H0.official) f.push(`長度差超過 15%，獨立核對要三項都對上（現在 ${V.n} 項）`);
  // 起點海拔和 data.js 不同只記下來（主人 2026-12-22：data.js 跟真實不同的先列表，不直接改；startAlt 多半是山友說法、還沒核對）
  if (Math.abs(o.start - m.startAlt) > 150) row.startNote = `起點地形 ${o.start.toFixed(0)}，data.js ${m.startAlt}，差 ${(o.start - m.startAlt).toFixed(0)}（列表問主人）`;
  if (o.gap.est > 1500) row.estNote = `自動找的登山口離推算位置 ${o.gap.est} 公尺`;
  // route-hints 寫了 checked（逐座查過、說明原因）：接得通就算合格，原因寫進總表
  if (H0.checked) { row.checked = H0.checked; const by = f.filter(x => H0.checkedAll || /長度|獨立核對|起點/.test(x)); if (by.length) row.note = (row.note || []).concat(by.map(x => '（已查：' + x + '）')); for (const x of by) f.splice(f.indexOf(x), 1); }   // checked 只放行長度、核對項數、起點；山頂差要 checkedAll
  if (have && !argv.includes('--strict')) { row.note = f.slice(); f.length = 0; }   // 已經做好、主人或主控核可過的山：只列出來，不算不合格
  row.fail = f; row.ok = !f.length;
  if (WRITE && row.ok && !have) {
    fs.copyFileSync(path.join(STG, id + '.route.json'), path.join(__dirname, id + '.route.json'));
    const c = { ...used }; delete c.auto; delete c.endHigh; c.start = o.startLL; c.end = o.endLL; ROUTES[id] = c; row.written = true; }
  rows.push(row); process.stderr.write(`${id} ${row.ok ? '合格' : '不合格：' + row.fail.join('；')}\n`); }

if (WRITE) {
  fs.writeFileSync(RJ, '{\n' + Object.entries(ROUTES).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n') + '\n}\n');
  const DJ = path.join(__dirname, '../../js/data.js'); let s = fs.readFileSync(DJ, 'utf8');
  const all = new Set(SX.TERRAIN_IDS || []); rows.filter(r => r.written).forEach(r => all.add(r.id));
  s = s.replace(/SX\.TERRAIN_IDS = \[[^\]]*\];/, 'SX.TERRAIN_IDS = [' + [...all].map(x => `'${x}'`).join(', ') + '];'); fs.writeFileSync(DJ, s); }
// 總表
const pc = (a, b) => (a >= b ? '+' : '') + Math.round((a - b) / b * 100) + '%', sg = v => (v >= 0 ? '+' : '') + Math.round(v);
const md = ['| 山 | 結果 | 長度（data.js） | 起點（data.js） | 山頂（data.js） | 爬升／下降 | 陡上>60%／陡下>30% | 檔案 | 登山口名稱 | 路線形狀 | 沿途有名字的點 | 原因、警告 |', '|---|---|---|---|---|---|---|---|---|---|---|---|'];
const vc = x => (x.ok ? '對上：' : x.na ? '—：' : '對不上：') + x.txt;
for (const r of rows) md.push(r.len === undefined ? `| ${r.name || r.id} | ✗ 不換 | | | | | | | | | | ${r.fail.join('；')} |`
  : `| ${r.name} | ${r.ok ? (r.have ? '✓ 原本就有' : '✓ 換') : '✗ 不換'} | ${r.len}（${r.data.dist}，${pc(r.len, r.data.dist)}） | ${Math.round(r.start)}（${r.data.start}，${sg(r.start - r.data.start)}） | ${Math.round(r.end)}（${Math.round(r.data.alt)}，${sg(r.end - r.data.alt)}） | ${r.up}／${r.down} | ${r.steep.up60}／${r.steep.down30} | ${(r.bytes / 1024).toFixed(0)} KB | ${vc(r.verify.th)} | ${vc(r.verify.shape)} | ${vc(r.verify.wp)} | ${r.fail.concat(r.note || []).concat(r.lenNote ? [r.lenNote + (r.official ? '（官方：' + r.official + '）' : '')] : []).concat(r.startNote ? [r.startNote] : []).concat(r.estNote ? [r.estNote] : []).concat(r.checked ? ['逐座查過：' + r.checked] : []).concat(r.warn.slice(0, 3)).concat(r.service ? ['連碎石車道'] : []).join('；')} |`);
fs.writeFileSync(path.join(REP, 'summary.md'), md.join('\n') + '\n'); fs.writeFileSync(path.join(REP, 'summary.json'), JSON.stringify(rows, null, 1));
console.log(md.join('\n')); console.log(`\n合格 ${rows.filter(r => r.ok).length}／${rows.length}`);
