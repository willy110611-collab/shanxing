// 山行小日子：把 Gemini 畫的立體地圖（art/map_<區域>.jpg）跟真實海岸線對齊
// 用法：node tools/mapfit.js（art/process.ps1 處理完圖會自動跑）
// 做法：把圖縮小 → 分出陸地（不是藍色海、不是白雲、不是土色懸崖）→ 取最大一塊當主島
//       → 用「經緯度 → 圖上位置」的投影（8 個參數）去套海岸線，調到兩者重疊最多。
// 結果寫進 art/manifest.json 那張地圖的 fit 欄位（v 跟著圖的內容指紋，圖換了就要重跑；check 會檢查）。
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), { execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const sb = { window:{}, console }; sb.window = sb; vm.createContext(sb);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/data.js'), 'utf8'), sb);
const SX = sb.SX;
const manPath = path.join(ROOT, 'art/manifest.json');
const man = JSON.parse(fs.readFileSync(manPath, 'utf8'));
const W = 286;                       // 分析用的寬度（像素）

function fit(file, coast){
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', path.join(ROOT, 'art', file), '-vf', `scale=${W}:-2`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer:1 << 26 });
  const H = raw.length / 3 / W, land = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const r = raw[i * 3], g = raw[i * 3 + 1], b = raw[i * 3 + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    const white = mx > 200 && mx - mn < 40, blue = b > r + 15 && b >= g - 5, cliff = r - g > 28 && r < 200;
    land[i] = !white && !blue && !cliff ? 1 : 0;
  }
  // 最大的一塊陸地
  const lab = new Int32Array(W * H).fill(-1); let best = -1, bestN = 0;
  for (let s = 0, id = 0; s < W * H; s++) {
    if (!land[s] || lab[s] >= 0) continue;
    let n = 0; const st = [s]; lab[s] = id;
    while (st.length) { const p = st.pop(), x = p % W; n++;
      for (const q of [p - 1, p + 1, p - W, p + W]) if (q >= 0 && q < W * H && Math.abs(q % W - x) <= 1 && land[q] && lab[q] < 0) { lab[q] = id; st.push(q); } }
    if (n > bestN) { bestN = n; best = id; } id++;
  }
  const M = new Uint8Array(W * H); let x0 = W, x1 = 0, y0 = H, y1 = 0, mN = 0;
  for (let i = 0; i < W * H; i++) if (lab[i] === best) { M[i] = 1; mN++; const x = i % W, y = (i / W) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  let lo0 = 1e9, lo1 = -1e9, la0 = 1e9, la1 = -1e9;
  coast.forEach(p => { lo0 = Math.min(lo0, p[0]); lo1 = Math.max(lo1, p[0]); la0 = Math.min(la0, p[1]); la1 = Math.max(la1, p[1]); });
  const lonC = (lo0 + lo1) / 2, latC = (la0 + la1) / 2;
  const map = (P, lon, lat) => { const u = lon - lonC, v = lat - latC, z = P[6] * u + P[7] * v + 1; return [(P[0] * u + P[1] * v + P[2]) / z, (P[3] * u + P[4] * v + P[5]) / z]; };
  // 多邊形掃描填色（像素中心）→ 跟陸地遮罩算重疊率
  const xs = [];
  const score = P => {
    const pts = coast.map(p => map(P, p[0], p[1])); let inter = 0, pn = 0;
    for (let y = 0; y < H; y++) {
      const cy = y + 0.5; xs.length = 0;
      for (let k = 0, n = pts.length; k < n; k++) { const a = pts[k], b = pts[(k + 1) % n]; if ((a[1] <= cy) !== (b[1] <= cy)) xs.push(a[0] + (cy - a[1]) / (b[1] - a[1]) * (b[0] - a[0])); }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) { const xa = Math.max(0, Math.ceil(xs[k] - 0.5)), xb = Math.min(W - 1, Math.floor(xs[k + 1] - 0.5));
        for (let x = xa; x <= xb; x++) { pn++; if (M[y * W + x]) inter++; } }
    }
    return inter / (pn + mN - inter);
  };
  let seed = 12345; const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) | 0, (seed >>> 0) / 4294967296);
  const sx = (x1 - x0) / (lo1 - lo0), sy = (y1 - y0) / (la1 - la0);
  let P = [sx, 0, (x0 + x1) / 2, 0, -sy, (y0 + y1) / 2, 0, 0], sc = score(P);
  const step = [sx * 0.05, sx * 0.05, 3, sy * 0.05, sy * 0.05, 3, 0.01, 0.01], N = 12000;
  for (let it = 0; it < N; it++) {
    const Q = P.slice(), k = 1 - 0.95 * it / N;
    for (let j = 1 + ((rnd() * 3) | 0); j > 0; j--) { const i = (rnd() * 8) | 0; Q[i] += (rnd() * 2 - 1) * step[i] * k; }
    const s = score(Q); if (s > sc) { sc = s; P = Q; }
  }
  // 存成「圖的比例座標」（0～1），跟圖實際解析度無關
  const k = 1 / W, kh = 1 / H;
  return { score:+sc.toFixed(4), lon:lonC, lat:latC, p:[P[0] * k, P[1] * k, P[2] * k, P[3] * kh, P[4] * kh, P[5] * kh, P[6], P[7]].map(x => +x.toPrecision(7)) };
}

let n = 0;
for (const R of SX.REGIONS) {
  const ent = man.find(e => e.file.replace(/\.\w+$/, '') === 'map_' + R.id); if (!ent) continue;
  const coast = vm.runInContext(R.coast, sb);
  const f = fit(ent.file, coast);
  ent.fit = Object.assign({ v:ent.v }, f);
  console.log(`對齊 ${ent.file}：重疊 ${(f.score * 100).toFixed(1)}%`);
  if (f.score < 0.8) console.log('  注意：重疊不到 80%，地圖可能畫得跟真實形狀差很多，或陸地顏色認不出來');
  n++;
}
const items = man.map(e => JSON.stringify(e));
fs.writeFileSync(manPath, '[' + items.join(',\n ') + ']\n');
if (!n) console.log('沒有地圖圖檔（art/map_<區域>），不用對齊');
