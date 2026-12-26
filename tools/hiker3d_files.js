// 3D 登山客的檔案指紋：算 art/hiker3d.glb、art/gear3d/*.glb、五官四張圖的指紋，寫進 art/hiker3d_files.json，
// 遊戲下載時網址帶 ?v=指紋（js/full3d.js 的 art3），改版時 sw.js 照這張表留下沒換過的檔、清掉舊的，玩家只重新下載換掉的那個。
// 身體貼圖比遊戲實際用的大（js/full3d.js 的 TEXS.body）就先縮到那個大小、寫回 glb，玩家少下載；縮過身體指紋會變，手臂表要接著重做。
// 換了任何一個檔就跑一次：node tools/hiker3d_files.js（指紋跟 art/manifest.json 的 v 同一種算法；五官四張圖順便更新 manifest 的 v）
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const ART = path.join(__dirname, '..', 'art'), fp = f => crypto.createHash('sha1').update(fs.readFileSync(path.join(ART, f))).digest('hex').slice(0, 8);
// 把 glb 裡的貼圖縮到長邊 px（PNG），其他資料原樣搬過去
function shrinkGlb(file, px){
  const b = fs.readFileSync(file), jl = b.readUInt32LE(12), j = JSON.parse(b.slice(20, 20 + jl)), bin = b.slice(28 + jl), of = i => { const v = j.bufferViews[i], o = v.byteOffset || 0; return bin.slice(o, o + v.byteLength); }, rep = {};
  for (const im of j.images || []) { const d = of(im.bufferView); if (im.mimeType !== 'image/png' || Math.max(d.readUInt32BE(16), d.readUInt32BE(20)) <= px) continue;
    rep[im.bufferView] = require('child_process').execFileSync('ffmpeg', ['-v', 'error', '-i', '-', '-vf', `scale='if(gt(iw,ih),${px},-1)':'if(gt(iw,ih),-1,${px})':flags=area`, '-pix_fmt', 'rgb24', '-compression_level', '9', '-pred', 'mixed', '-f', 'image2pipe', '-c:v', 'png', '-'], { input:d, maxBuffer:1 << 26 }); }
  if (!Object.keys(rep).length) return false;
  const parts = []; let at = 0; j.bufferViews.forEach((v, i) => { const d = rep[i] || Buffer.from(of(i)), pad = Buffer.alloc((4 - d.length % 4) % 4); v.byteOffset = at; v.byteLength = d.length; parts.push(d, pad); at += d.length + pad.length; }); j.buffers[0].byteLength = at;
  let js = Buffer.from(JSON.stringify(j)); js = Buffer.concat([js, Buffer.alloc((4 - js.length % 4) % 4, 32)]); const h = Buffer.alloc(20), bh = Buffer.alloc(8);
  h.write('glTF', 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + js.length + at, 8); h.writeUInt32LE(js.length, 12); h.write('JSON', 16); bh.writeUInt32LE(at, 0); bh.write('BIN\0', 4);
  fs.writeFileSync(file, Buffer.concat([h, js, bh, ...parts])); return true;
}
const BODY_PX = +/const TEXS = \{ body:(\d+)/.exec(fs.readFileSync(path.join(ART, '..', 'js', 'full3d.js'), 'utf8'))[1];
if (shrinkGlb(path.join(ART, 'hiker3d.glb'), BODY_PX)) console.log('身體貼圖縮成 ' + BODY_PX + '：手臂表要重做（node tools/hiker3d_armtab/做表.js）');
const faces = fs.readdirSync(ART).filter(f => /^hiker3d_face_.*\.webp$/.test(f)), list = ['hiker3d.glb', ...faces, ...fs.readdirSync(path.join(ART, 'gear3d')).filter(f => /\.glb$/.test(f)).map(f => 'gear3d/' + f)];
const out = {}; for (const f of list) out[f] = fp(f);
fs.writeFileSync(path.join(ART, 'hiker3d_files.json'), JSON.stringify(out, null, 1) + '\n');
const mf = path.join(ART, 'manifest.json'); let m = fs.readFileSync(mf, 'utf8');
for (const f of faces) m = m.replace(new RegExp('("file":\\s*"' + f.replace('.', '\\.') + '",\\s*"v":\\s*")[0-9a-f]{8}"(,"lazy":1)?'), '$1' + out[f] + '","lazy":1');   // lazy：開場不下載，登山時 js/full3d.js 自己讀
fs.writeFileSync(mf, m);
console.log(list.length + ' 個檔，共 ' + Math.round(list.reduce((a, f) => a + fs.statSync(path.join(ART, f)).size, 0) / 1024) + ' KB');
