// 山行小日子：純綠底的圖去背（只給 plant_melastoma 野牡丹用；其他圖一律洋紅底走 art/despill.js）
// 用法：node art/greenkey.js <原圖> <輸出.webp|.png> [長邊上限]
// 為什麼另外一支：野牡丹的花是粉紫，跟洋紅底分不開（2026-12-23 洋紅底版本葉緣、花瓣都洗不乾淨），所以請 Gemini 改畫純綠底。
//   葉子也是綠的，但是是橄欖綠（綠只比紅、藍多 0～40），底是螢光綠（綠比紅、藍多 240 以上），用「綠比紅、藍多多少」分得開
// 算法跟 despill.js 一樣：邊緣的點當成「圖的顏色 F」和「綠底 B」照比例混出來的，F 取最近的乾淨點；
//   α＝(C−B)·(F−B)/|F−B|² → 透明度；顏色把混進去的那份綠換回來，綠比紅、藍多的量不超過 F 的
'use strict';
const { execFileSync } = require('child_process');
const { writeWebp } = require('./despill.js');
const BG_S = 200, BG_D = 90;   // 綠比紅藍多 200 以上、跟底色差 90 以內：就是底
const CLEAN_S = 45;            // 綠比紅藍多不超過這個：乾淨的圖（葉子、莖、花）
const CLEAN_D = 160;           // 乾淨的點也要離底夠遠
const REACH = 8, PAD = 16;
const sOf = (r, g, b) => g - Math.max(r, b);
const isGreenFringe = (r, g, b, a) => a >= 8 && sOf(r, g, b) > 60;   // 綠邊：看得見又螢光綠
function probe(f){ const o = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', f]).toString().trim().split(','); return [+o[0], +o[1]]; }
function decode(f, w, h){ return execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer:w * h * 4 + (1 << 20) }); }
function clean(d, w, h){
  const n = w * h, cs = [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]].map(([x, y]) => (y * w + x) * 4);
  const B = [0, 1, 2].map(k => cs.map(i => d[i + k]).sort((a, b) => a - b)[1]);
  const dist2 = i => (d[i] - B[0]) ** 2 + (d[i + 1] - B[1]) ** 2 + (d[i + 2] - B[2]) ** 2;
  const kind = new Uint8Array(n);   // 0 混色 1 底 2 乾淨
  for (let p = 0; p < n; p++) { const i = p * 4, s = sOf(d[i], d[i + 1], d[i + 2]), dd = dist2(i);
    kind[p] = s > BG_S && dd < BG_D * BG_D ? 1 : s <= CLEAN_S && dd > CLEAN_D * CLEAN_D ? 2 : 0; }
  // 每個混色點找最近的乾淨點（一圈一圈往外擴，最多 REACH 圈）
  const src = new Int32Array(n).fill(-1); let front = [];
  for (let p = 0; p < n; p++) if (kind[p] === 2) { src[p] = p; front.push(p); }
  for (let r = 0; r < REACH && front.length; r++) { const nx = [];
    for (const p of front) { const x = p % w, y = (p / w) | 0;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) if (q >= 0 && src[q] < 0 && kind[q] !== 2) { src[q] = src[p]; nx.push(q); } }
    front = nx; }
  const out = Buffer.from(d); let gone = 0;
  for (let p = 0; p < n; p++) { const i = p * 4;
    if (kind[p] === 2) continue;
    if (kind[p] === 1) { out[i + 3] = 0; gone++; continue; }
    const C = [d[i], d[i + 1], d[i + 2]];
    let F, a;
    if (src[p] >= 0) { const j = src[p] * 4; F = [d[j], d[j + 1], d[j + 2]];
      const v = [0, 1, 2].map(k => F[k] - B[k]), u = [0, 1, 2].map(k => C[k] - B[k]);
      a = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (v[0] * v[0] + v[1] * v[1] + v[2] * v[2] || 1);
    } else { const s = sOf(...C); a = (240 - s) / 200; F = null; }
    // 原圖墨線外面有一圈半綠的光暈（Gemini 綠底常見）：透明度收緊，0.35 以下全透明、0.85 以上全不透明
    a = Math.max(0, Math.min(1, (a - 0.35) / 0.5)); a = a * a * (3 - 2 * a);
    if (a < 0.06) { out[i + 3] = 0; gone++; continue; }
    // 半透明的邊直接用最近乾淨點的顏色（解混色扣綠常扣過頭，邊緣變一圈粉紫）；幾乎不透明的才解混色，紅、藍不能比參考色多出綠以外的量
    let c = [0, 1, 2].map(k => Math.max(0, Math.min(255, (C[k] - (1 - a) * B[k]) / a)));
    if (F && (a < 0.95 || sOf(...c) < sOf(...F) - 15)) c = F.slice();
    const cap = Math.max(c[0], c[2]) + (F ? Math.max(0, sOf(...F)) + 6 : 30);
    if (c[1] > cap) c[1] = cap;
    if (!F) { const m = Math.min(c[0], c[2]); if (m > c[1]) { c[0] -= m - c[1]; c[2] -= m - c[1]; } }
    out[i] = Math.round(c[0]); out[i + 1] = Math.round(c[1]); out[i + 2] = Math.round(c[2]); out[i + 3] = Math.round(d[i + 3] * a);
  }
  // 透明處填附近圖的顏色（縮圖時才不會把綠平均進邊緣）
  let fr = []; const fill = new Uint8Array(n);
  for (let p = 0; p < n; p++) if (out[p * 4 + 3] > 0) { fill[p] = 1; fr.push(p); }
  for (let r = 0; r < PAD && fr.length; r++) { const nx = [];
    for (const p of fr) { const x = p % w, y = (p / w) | 0;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) if (q >= 0 && !fill[q]) { fill[q] = 1; out[q * 4] = out[p * 4]; out[q * 4 + 1] = out[p * 4 + 1]; out[q * 4 + 2] = out[p * 4 + 2]; nx.push(q); } }
    fr = nx; }
  for (let p = 0; p < n; p++) if (!fill[p]) { out[p * 4] = 60; out[p * 4 + 1] = 70; out[p * 4 + 2] = 40; }
  out.copy(d);
  return { gone };
}
function run(inp, outF, max){
  const [w, h] = probe(inp), d = decode(inp, w, h);
  const info = clean(d, w, h);
  const args = ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', w + 'x' + h, '-i', '-'];
  if (!/\.webp$/i.test(outF)) { args.push(outF); execFileSync('ffmpeg', args, { input:d, maxBuffer:1 << 24 }); return info; }
  args.push('-vf', `scale='min(${max || 720},iw)':-2,lutrgb=a='if(gte(val,240),255,if(lte(val,10),0,round(val/17)*17))'`, '-c:v', 'libwebp');
  writeWebp(args, d, outF);
  return info;
}
function greenCount(f){ const [w, h] = probe(f), px = decode(f, w, h); let n = 0; for (let i = 0; i < px.length; i += 4) if (isGreenFringe(px[i], px[i + 1], px[i + 2], px[i + 3])) n++; return n; }
module.exports = { run, clean, greenCount, isGreenFringe };
if (require.main === module) { const [, , a, b, m] = process.argv; const info = run(a, b, +m || 0); console.log(JSON.stringify(info), /\.webp$/i.test(b) ? 'green ' + greenCount(b) : ''); }
