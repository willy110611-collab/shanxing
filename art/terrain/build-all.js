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
const osm = JSON.parse(fs.readFileSync(OSM, 'utf8')), PEAKS = osm.elements.filter(e => e.type === 'node' && e.tags && e.tags.natural === 'peak');
const STG = path.join(REP, 'stage'); fs.mkdirSync(STG, { recursive:true });
const dm = (a, b) => Math.hypot((a[0] - b[0]) * 110950, (a[1] - b[1]) * 111320 * Math.cos(a[0] * Math.PI / 180));
const core = nm => { const c = nm.replace(/(主峰|主山|大山|山|峰)$/, ''); return c.length >= 2 ? c : nm; };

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
    ...(named ? {} : { endHigh:800 }), ...((HINTS[m.id] || HINTS[m.group] || {}).start ? { start:(HINTS[m.id] || HINTS[m.group]).start } : {}), pref:((HINTS[m.id] || HINTS[m.group] || {}).pref || []).concat([[core(m.name), 1.5]]), smooth:m.startAlt >= 2000 ? 15 : 4, snap:18, auto:{ est:est.map(v => +v.toFixed(5)), alt:m.startAlt, dist:m.dist } };
}
function run(id, cfg){ const tmp = path.join(STG, id + '.cfg.json'); fs.writeFileSync(tmp, JSON.stringify({ [id]:cfg }));
  const r = cp.spawnSync(process.execPath, [path.join(__dirname, 'build-route.js'), id, OSM], { env:{ ...process.env, ROUTES:tmp, OUTD:STG }, encoding:'utf8', maxBuffer:1 << 26 });
  if (r.status !== 0) return { err:(r.stderr || '').trim().split('\n').pop() || '失敗' }; return JSON.parse(r.stdout); }

const rows = [];   // --redo：照自動設定重做，不用 routes.json 原本的設定
for (const id of ids) { const m = SX.M[id]; if (!m) { rows.push({ id, fail:['data.js 沒有這座山'] }); continue; }
  const have = !!ROUTES[id] && !REDO, cfg = have ? ROUTES[id] : autoCfg(m); let o = run(id, cfg), used = cfg;
  if (o.err && !have && /斷點|接不到/.test(o.err)) { const c2 = { ...cfg, service:true }; const o2 = run(id, c2); if (!o2.err) { o = o2; used = c2; } }
  const row = { id, name:m.name, have, data:{ start:m.startAlt, alt:+m.alt.toFixed(1), dist:m.dist } };
  if (o.err) { row.fail = ['接不通：' + o.err]; rows.push(row); continue; }
  Object.assign(row, { len:o.len, start:o.start, top:o.top, end:o.end, up:o.up, down:o.down, steep:o.steep20, bytes:o.bytes, gap:o.gap, warn:o.warn, startLL:o.startLL, endLL:o.endLL, service:!!used.service });
  const f = [];
  if (o.gap.end > 60) f.push(`山頂離步道 ${o.gap.end} 公尺`);
  if (Math.abs(o.end - m.alt) > 20) f.push(`山頂 ${o.end.toFixed(0)}，data.js ${m.alt.toFixed(0)}，差 ${(o.end - m.alt).toFixed(0)}`);
  if (o.top - o.end > 20) row.warn = [`途中最高 ${o.top.toFixed(0)}（比山頂高，先翻過別的山）`].concat(o.warn);
  if (Math.abs(o.len - m.dist) / m.dist > 0.15) f.push(`長度 ${o.len}，data.js ${m.dist}，差 ${Math.round((o.len - m.dist) / m.dist * 100)}%`);
  if (Math.abs(o.start - m.startAlt) > 150) f.push(`起點 ${o.start.toFixed(0)}，data.js ${m.startAlt}，差 ${(o.start - m.startAlt).toFixed(0)}`);
  if (o.gap.est > 1500) f.push(`登山口離大概位置 ${o.gap.est} 公尺`);
  if (have) { row.note = f; f.length = 0; }   // 已經做好、主人或主控核可過的山：只列出來，不算不合格
  row.fail = f; row.ok = !f.length;
  if (WRITE && row.ok && !have) {
    fs.copyFileSync(path.join(STG, id + '.route.json'), path.join(__dirname, id + '.route.json'));
    const c = { ...used }; delete c.auto; c.start = o.startLL; c.end = o.endLL; ROUTES[id] = c; row.written = true; }
  rows.push(row); process.stderr.write(`${id} ${row.ok ? '合格' : '不合格：' + row.fail.join('；')}\n`); }

if (WRITE) {
  fs.writeFileSync(RJ, '{\n' + Object.entries(ROUTES).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n') + '\n}\n');
  const DJ = path.join(__dirname, '../../js/data.js'); let s = fs.readFileSync(DJ, 'utf8');
  const all = new Set(SX.TERRAIN_IDS || []); rows.filter(r => r.written).forEach(r => all.add(r.id));
  s = s.replace(/SX\.TERRAIN_IDS = \[[^\]]*\];/, 'SX.TERRAIN_IDS = [' + [...all].map(x => `'${x}'`).join(', ') + '];'); fs.writeFileSync(DJ, s); }
// 總表
const pc = (a, b) => (a >= b ? '+' : '') + Math.round((a - b) / b * 100) + '%', sg = v => (v >= 0 ? '+' : '') + Math.round(v);
const md = ['| 山 | 結果 | 長度（data.js） | 起點（data.js） | 山頂（data.js） | 爬升／下降 | 陡上>60%／陡下>30% | 檔案 | 原因、警告 |', '|---|---|---|---|---|---|---|---|---|'];
for (const r of rows) md.push(r.len === undefined ? `| ${r.name || r.id} | ✗ 不換 | | | | | | | ${r.fail.join('；')} |`
  : `| ${r.name} | ${r.ok ? (r.have ? '✓ 原本就有' : '✓ 換') : '✗ 不換'} | ${r.len}（${r.data.dist}，${pc(r.len, r.data.dist)}） | ${Math.round(r.start)}（${r.data.start}，${sg(r.start - r.data.start)}） | ${Math.round(r.end)}（${Math.round(r.data.alt)}，${sg(r.end - r.data.alt)}） | ${r.up}／${r.down} | ${r.steep.up60}／${r.steep.down30} | ${(r.bytes / 1024).toFixed(0)} KB | ${r.fail.concat(r.note || []).concat(r.warn.slice(0, 3)).concat(r.service ? ['連碎石車道'] : []).join('；')} |`);
fs.writeFileSync(path.join(REP, 'summary.md'), md.join('\n') + '\n'); fs.writeFileSync(path.join(REP, 'summary.json'), JSON.stringify(rows, null, 1));
console.log(md.join('\n')); console.log(`\n合格 ${rows.filter(r => r.ok).length}／${rows.length}`);
