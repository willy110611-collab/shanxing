// 森呼吸：把爬階梯的 10 格圖（hiker_stairs10）拼出來
// 用法：node art/stairs10.js          （之後照常跑 art\process.ps1 轉檔）
// 來源（放在 art\raw\_src_stairs10，process.ps1 不會直接處理這個資料夾）：
//   hk_stairs_1.jpg ～ hk_stairs_5.jpg：左腳上一階（腳往前伸 → 踩上上一階 → 身體前傾 → 撐到一半 → 快撐直）
//   hk_stairs_6.jpg ～ hk_stairs_10.jpg：右腳上一階，一張對一張（主人 2026-12-08 決定請 Gemini 畫右腳，不用左右翻轉）
// 十張已經對齊成一樣大（同一個畫布、頭頂和中心線一致）：這裡十張裁同一個範圍（十張的人合起來的外框），不各自置中，對齊才不會跑掉
// 輸出：art\raw\01.風格\hiker_stairs10.png，一排 10 格、洋紅底
'use strict';
const { execFileSync } = require('child_process'), path = require('path'), fs = require('fs');
const SRC = path.join(__dirname, 'raw', '_src_stairs10'), OUT = path.join(__dirname, 'raw', '01.風格', 'hiker_stairs10.png');
const N = 10, BG = [255, 0, 255], NEAR = 110, PAD = 40, CELL_H = 760;   // 離洋紅多近算背景；外框四邊留白幾像素（原圖大小）；輸出每格多高
const file = n => path.join(SRC, `hk_stairs_${n}.jpg`);
const size = f => execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', f]).toString().trim().split(',').map(Number);
const read = (f, vf) => execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-vf', vf, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer:1 << 30 });
const [w, h] = size(file(1));
let x0 = w, y0 = h, x1 = -1, y1 = -1;
for (let n = 1; n <= N; n++) {
  const s = size(file(n)); if (s[0] !== w || s[1] !== h) throw new Error(`hk_stairs_${n} 大小是 ${s.join('×')}，跟第 1 張 ${w}×${h} 不一樣：十張要先對齊成一樣大`);
  const d = read(file(n), 'null');
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = (y * w + x) * 3; if (Math.hypot(d[o] - BG[0], d[o + 1] - BG[1], d[o + 2] - BG[2]) >= NEAR) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
}
x0 = Math.max(0, x0 - PAD); y0 = Math.max(0, y0 - PAD); x1 = Math.min(w - 1, x1 + PAD); y1 = Math.min(h - 1, y1 + PAD);
const cw = x1 - x0 + 1, ch = y1 - y0 + 1, CW = Math.round(cw * CELL_H / ch / 2) * 2;
const args = ['-v', 'error', '-y']; for (let n = 1; n <= N; n++) args.push('-i', file(n));
args.push('-filter_complex', Array.from({ length:N }, (_, i) => `[${i}]crop=${cw}:${ch}:${x0}:${y0},scale=${CW}:${CELL_H}:flags=lanczos[c${i}]`).join(';') + ';' + Array.from({ length:N }, (_, i) => `[c${i}]`).join('') + `hstack=inputs=${N}`, OUT);
fs.mkdirSync(path.dirname(OUT), { recursive:true });
execFileSync('ffmpeg', args);
console.log(`完成 ${path.relative(path.join(__dirname, '..'), OUT)}：${N} 格，每格 ${CW}×${CELL_H}`);
