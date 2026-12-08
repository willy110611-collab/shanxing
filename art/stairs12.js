// 森呼吸：把爬階梯的 12 格圖（hiker_stairs12）拼出來
// 用法：node art/stairs12.js          （之後照常跑 art\process.ps1 轉檔）
// 來源（都放在 art\raw\_src_stairs12，process.ps1 不會直接處理這個資料夾）：
//   hiker_stairs16.jpg：原本的爬階梯圖，用上排「左腳上一階」的第 1～5 格（站齊 → 抬膝最高）和第 8 格（站齊）
//   hk_stairs_1.jpg ～ hk_stairs_5.jpg：Gemini 畫的五個新姿勢（腳往前伸 → 踩上上一階 → 身體前傾 → 撐到一半 → 快撐直）
// 輸出：art\raw\01.風格\hiker_stairs12.png，一排 11 格、洋紅底：站齊、抬腳 4 格、新圖 5 格、站齊。
//   原圖第 6、7 格（左腳放回原地）不用：新圖裡左腳已經踩在上一階，再接「左腳放下」會變成小碎步
// 新圖比原圖大很多：照「站著的人多高」縮成跟原圖一樣大，再排進同樣大小的格子（每格的人腳底對齊、左右置中；遊戲載入時還會再對一次）
'use strict';
const { execFileSync } = require('child_process'), path = require('path'), fs = require('fs');
const SRC = path.join(__dirname, 'raw', '_src_stairs12'), OUT = path.join(__dirname, 'raw', '01.風格', 'hiker_stairs12.png');
const OLD = { file:'hiker_stairs16.jpg', cols:8, rows:2, use:[0, 1, 2, 3, 4], stand:7 }, NEW = [1, 2, 3, 4, 5].map(n => `hk_stairs_${n}.jpg`);
const BG = [255, 0, 255], NEAR = 110, PAD = 14;   // 離洋紅多近算背景；每格四邊留白幾像素
const size = f => execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', f]).toString().trim().split(',').map(Number);
const read = (f, vf, w, h) => ({ w, h, d:execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-vf', vf, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer:1 << 30 }) });
const isBg = (d, o) => Math.hypot(d[o] - BG[0], d[o + 1] - BG[1], d[o + 2] - BG[2]) < NEAR;
function bbox(im){
  let x0 = im.w, y0 = im.h, x1 = -1, y1 = -1;
  for (let y = 0; y < im.h; y++) for (let x = 0; x < im.w; x++) if (!isBg(im.d, (y * im.w + x) * 3)) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return { x:x0, y:y0, w:x1 - x0 + 1, h:y1 - y0 + 1 };
}
// 原圖：切出要用的格子
const oldF = path.join(SRC, OLD.file), [ow, oh] = size(oldF), cw = Math.floor(ow / OLD.cols), ch = Math.floor(oh / OLD.rows);
const cell = i => read(oldF, `crop=${cw}:${ch}:${i * cw}:0`, cw, ch);
const olds = OLD.use.map(cell), stand = cell(OLD.stand), standH = bbox(olds[0]).h;
// 新圖：第 1 張（左腳往前伸、身體還站著）的人多高 → 縮放倍率，五張用同一個倍率
const newSize = size(path.join(SRC, NEW[0])), first = read(path.join(SRC, NEW[0]), 'null', newSize[0], newSize[1]), k = standH / bbox(first).h;
const news = NEW.map(n => { const [w, h] = size(path.join(SRC, n)), W = Math.round(w * k), H = Math.round(h * k); return read(path.join(SRC, n), `scale=${W}:${H}:flags=lanczos`, W, H); });
const frames = olds.concat(news, [stand]).map(im => ({ im, b:bbox(im) }));
const CW = Math.max(...frames.map(f => f.b.w)) + PAD * 2, CH = Math.max(...frames.map(f => f.b.h)) + PAD * 2, W = CW * frames.length;
const out = Buffer.alloc(W * CH * 3); for (let o = 0; o < out.length; o += 3) { out[o] = BG[0]; out[o + 1] = BG[1]; out[o + 2] = BG[2]; }
frames.forEach((f, n) => {
  const dx = n * CW + Math.round((CW - f.b.w) / 2), dy = CH - PAD - f.b.h;
  for (let y = 0; y < f.b.h; y++) f.im.d.copy(out, ((dy + y) * W + dx) * 3, ((f.b.y + y) * f.im.w + f.b.x) * 3, ((f.b.y + y) * f.im.w + f.b.x + f.b.w) * 3);
});
fs.mkdirSync(path.dirname(OUT), { recursive:true });
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${CH}`, '-i', '-', OUT], { input:out, maxBuffer:1 << 30 });
console.log(`完成 ${path.relative(path.join(__dirname, '..'), OUT)}：${frames.length} 格，每格 ${CW}×${CH}，新圖縮成 ${(k * 100).toFixed(1)}%`);
