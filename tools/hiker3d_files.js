// 3D 登山客的檔案指紋：算 art/hiker3d.glb、art/gear3d/*.glb、五官四張圖的指紋，寫進 art/hiker3d_files.json，
// 遊戲下載時網址帶 ?v=指紋（js/full3d.js 的 art3），改版時 sw.js 照這張表留下沒換過的檔、清掉舊的，玩家只重新下載換掉的那個。
// 換了任何一個檔就跑一次：node tools/hiker3d_files.js（指紋跟 art/manifest.json 的 v 同一種算法；五官四張圖順便更新 manifest 的 v）
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const ART = path.join(__dirname, '..', 'art'), fp = f => crypto.createHash('sha1').update(fs.readFileSync(path.join(ART, f))).digest('hex').slice(0, 8);
const faces = fs.readdirSync(ART).filter(f => /^hiker3d_face_.*\.webp$/.test(f)), list = ['hiker3d.glb', ...faces, ...fs.readdirSync(path.join(ART, 'gear3d')).filter(f => /\.glb$/.test(f)).map(f => 'gear3d/' + f)];
const out = {}; for (const f of list) out[f] = fp(f);
fs.writeFileSync(path.join(ART, 'hiker3d_files.json'), JSON.stringify(out, null, 1) + '\n');
const mf = path.join(ART, 'manifest.json'); let m = fs.readFileSync(mf, 'utf8');
for (const f of faces) m = m.replace(new RegExp('("file":\\s*"' + f.replace('.', '\\.') + '",\\s*"v":\\s*")[0-9a-f]{8}"(,"lazy":1)?'), '$1' + out[f] + '","lazy":1');   // lazy：開場不下載，登山時 js/full3d.js 自己讀
fs.writeFileSync(mf, m);
console.log(list.length + ' 個檔，共 ' + Math.round(list.reduce((a, f) => a + fs.statSync(path.join(ART, f)).size, 0) / 1024) + ' KB');
