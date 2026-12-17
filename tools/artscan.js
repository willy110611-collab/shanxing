// 山行小日子：掃描 art/*.webp 有沒有留下洋紅色（用 ffmpeg 解成像素來數）
// 用法：node tools/artscan.js        → 印出有洋紅的圖，有的話結束碼 1
//       check.js 也會叫它（結果依 manifest.json 內容快取在 tools/.artscan.json，圖沒換就不重掃）
// 洋紅＝不透明度 ≥ 8、紅和藍都比綠多 40 以上、紅藍差不到 60（Gemini 的洋紅底和它混出來的顏色）
// （紅藍只比綠多 25～40 的灰紫：雪地、雲海、黎明天空的陰影、紫色稀有度徽章本來就有，webp 壓縮也會在深色處冒出幾個這種點，不算）
// 真的有粉紅花的圖（art/despill.js 的 PINK_ART）不掃：花瓣本來就是這種顏色
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..'), ART = path.join(ROOT, 'art'), CACHE = path.join(__dirname, '.artscan.json');
const { PINK_ART } = require(path.join(ART, 'despill.js'));

function scanFile(f){
  const o = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', f]).toString().trim().split(',');
  const w = +o[0], h = +o[1];
  const d = execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer:w * h * 4 + (1 << 20) });
  let n = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 8) continue;
    const r = d[i], g = d[i + 1], b = d[i + 2];
    if (r - g > 40 && b - g > 40 && Math.abs(r - b) < 60) n++;
  }
  return n;
}
function scan(){
  const man = fs.readFileSync(path.join(ART, 'manifest.json'));
  const key = crypto.createHash('sha1').update(man).update(fs.readFileSync(path.join(ART, 'despill.js'))).digest('hex');
  try { const c = JSON.parse(fs.readFileSync(CACHE, 'utf8')); if (c.key === key) return c.bad; } catch (_) {}
  const bad = {};
  for (const it of JSON.parse(man)) {
    if (!/\.webp$/.test(it.file)) continue;
    const id = it.file.replace(/\.webp$/, '');
    if (PINK_ART.test(id)) continue;
    const n = scanFile(path.join(ART, it.file));
    if (n) bad[id] = n;
  }
  fs.writeFileSync(CACHE, JSON.stringify({ key, bad }));
  return bad;
}
// 雜點會不會撐大裁切範圍：遊戲裁透明邊（js/art.js bounds，不透明度 > 24）時，跟圖不相連、又小又淡的一小團也算進去，
// 2026-11-24 選中的分頁木牌右下角 1 顆雜點，整張沒裁到、木框縮小偏左上。這裡比「全部算」和「不算雜點」的範圍，差超過 1 像素就是有問題
const EDGE_N = 200, EDGE_A = 160;   // 輸出尺寸：一團不到 200 像素、最濃不到 160 算雜點（跟 art/despill.js 的 SPECK 同一種判斷，換成縮圖後的尺寸）
function edgeFile(f){
  const o = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', f]).toString().trim().split(',');
  const w = +o[0], h = +o[1], d = execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer:w * h * 4 + (1 << 20) });
  const N = w * h, on = p => d[p * 4 + 3] > 24, lab = new Uint8Array(N), q = new Int32Array(N);
  const all = [w, h, -1, -1], keep = [w, h, -1, -1];
  const grow = (b, x, y) => { if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; };
  for (let p = 0; p < N; p++) {
    if (lab[p] || !on(p)) continue;
    let qh = 0, qt = 0, am = 0; q[qt++] = p; lab[p] = 1;
    while (qh < qt) { const s = q[qh++], x = s % w, y = (s - x) / w; if (d[s * 4 + 3] > am) am = d[s * 4 + 3];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const t = Y * w + X; if (!lab[t] && on(t)) { lab[t] = 1; q[qt++] = t; } } }
    const sp = qt < EDGE_N && am < EDGE_A;
    for (let k = 0; k < qt; k++) { const x = q[k] % w, y = (q[k] - x) / w; grow(all, x, y); if (!sp) grow(keep, x, y); }
  }
  if (keep[2] < 0) return 0;
  return Math.max(keep[0] - all[0], keep[1] - all[1], all[2] - keep[2], all[3] - keep[3]);
}
function scanEdge(){
  const man = fs.readFileSync(path.join(ART, 'manifest.json')), CE = path.join(__dirname, '.artedge.json');
  const key = crypto.createHash('sha1').update(man).digest('hex');
  try { const c = JSON.parse(fs.readFileSync(CE, 'utf8')); if (c.key === key) return c.bad; } catch (_) {}
  const bad = {};
  for (const it of JSON.parse(man)) { if (!/\.webp$/.test(it.file)) continue; const n = edgeFile(path.join(ART, it.file)); if (n > 1) bad[it.file.replace(/\.webp$/, '')] = n; }
  fs.writeFileSync(CE, JSON.stringify({ key, bad }));
  return bad;
}
module.exports = { scan, scanFile, scanEdge, edgeFile };
if (require.main === module) {
  const bad = scan(), ids = Object.keys(bad);
  ids.forEach(id => console.log(`${id}：${bad[id]} 個洋紅像素`));
  console.log(ids.length ? `${ids.length} 張圖有洋紅` : '沒有洋紅');
  process.exit(ids.length ? 1 : 0);
}
