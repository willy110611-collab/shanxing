// 森呼吸：把平地走路的 16 格圖（hiker_step16）拼出來
// 用法：node art/step16.js          （之後照常跑 art\process.ps1 轉檔）
// 來源：
//   art\raw\01.風格\hiker_step8.png：Gemini 畫的「右腳跨一步」8 格（一排 8 格、洋紅底）
//   art\raw\11.動作拆解\hiker_stepL_1.png ～ hiker_stepL_8.png：左腳跨一步，一張對一格
//     （主人 2026-12-22 給的：hiker_step8 第 1～8 格裁下來、左右翻、放大 CROP_K 倍，再請 Gemini 把鋼杯、水壺搬回原來那一邊；姿勢、大小、位置都沒動）
// 這裡把左腳 8 張縮回原圖大小，接在右腳那排下面：上排右腳 8 格、下排左腳 8 格，照順序播就是一整輪（art.js 的 SHEETS）
// 兩排都只留人在的那一段高度（CROP_Y 起 CROP_H 高，跟左腳圖裁的範圍一樣），轉檔後每格的解析度跟原本的 hiker_step8 一樣
// 輸出：art\raw\01.風格\hiker_step16.png，兩排各 8 格、洋紅底
'use strict';
const { execFileSync } = require('child_process'), path = require('path');
const RAW = path.join(__dirname, 'raw'), R = path.join(RAW, '01.風格', 'hiker_step8.png'), OUT = path.join(RAW, '01.風格', 'hiker_step16.png');
const L = n => path.join(RAW, '11.動作拆解', `hiker_stepL_${n}.png`);
const N = 8, CROP_K = 3, CROP_Y = 150;
const size = f => execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', f]).toString().trim().split(',').map(Number);
const [w, h] = size(R), cw = w / N;
if (cw !== Math.round(cw)) throw new Error(`hiker_step8 寬 ${w} 不能平分成 ${N} 格`);
const [lw, lh] = size(L(1)), ch = lh / CROP_K;
if (lw !== cw * CROP_K || ch !== Math.round(ch)) throw new Error(`hiker_stepL 是 ${lw}×${lh}，應該是 hiker_step8 一格（${cw} 寬）的 ${CROP_K} 倍`);
for (let n = 2; n <= N; n++) { const s = size(L(n)); if (s[0] !== lw || s[1] !== lh) throw new Error(`hiker_stepL_${n} 大小是 ${s.join('×')}，跟第 1 張 ${lw}×${lh} 不一樣`); }
if (CROP_Y + ch > h) throw new Error(`裁的範圍超出 hiker_step8 的高度 ${h}`);
const args = ['-v', 'error', '-y', '-i', R]; for (let n = 1; n <= N; n++) args.push('-i', L(n));
const fc = [`[0]format=rgb24,crop=${w}:${ch}:0:${CROP_Y}[top]`]
  .concat(Array.from({ length:N }, (_, i) => `[${i + 1}]format=rgb24,scale=${cw}:${ch}:flags=lanczos[l${i}]`))
  .concat([Array.from({ length:N }, (_, i) => `[l${i}]`).join('') + `hstack=inputs=${N}[bot]`, '[top][bot]vstack=inputs=2']);
args.push('-filter_complex', fc.join(';'), OUT);
execFileSync('ffmpeg', args);
console.log(`完成 ${path.relative(path.join(__dirname, '..'), OUT)}：上排右腳 ${N} 格、下排左腳 ${N} 格，每格 ${cw}×${ch}`);
