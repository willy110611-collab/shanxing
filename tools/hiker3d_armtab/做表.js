// 手臂表做表（主控 2026-12-26）：離線把「手臂三條規則同一張表」算好，存成 art/hiker3d_armtab.json，遊戲只讀表。
//   node 做表.js --ver <版本資料夾（有 js/、art/）> --checker <品管檢查程式資料夾（有 檢查.js）> [--scenes cheer,idle_w] [--out <表的路徑>]
// 每個場景用檢查程式跑一次（每次限 15 分鐘），full3d 在 __ARMTAB_BUILD 時自己算表；這支只把算好的表壓縮、寫檔，順便核對壓縮後跟原表差多少。
// 動作檔（js/moves3d.js、動作資料）或身體（art/hiker3d.glb）改了就要重跑；遊戲裡指紋對不上會報錯、不用表。
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process'), crypto = require('crypto');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const V = path.resolve(arg('ver')), CK = path.resolve(arg('checker')), scenes = arg('scenes', 'cheer,idle_w').split(','), OUT = path.resolve(arg('out', path.join(V, 'art', 'hiker3d_armtab.json')));
// u：存的整數一格幾度；tol：直線內插跟原表最多差幾度（手到肩膀約 60 公分，0.01 度約 0.01 公分）；st：隔幾格存一次，從大的試
const Q = { u:0.002, tol:0.01, st:[8, 6, 4, 3, 2, 1] };
const md5 = f => crypto.createHash('md5').update(fs.readFileSync(f)).digest('hex').slice(0, 8);
const t0 = Date.now(), lg = m => console.log(((Date.now() - t0) / 1000).toFixed(0) + ' 秒 ' + m);
const raw = { fp:null, fps:30, acts:{} };
for (const sc of scenes) { const tmp = path.join(require('os').tmpdir(), 'armtab_' + process.pid + '_' + sc); lg('算 ' + sc + '（檢查程式跑一次）');
  const r = cp.spawnSync(process.execPath, ['-r', path.join(__dirname, 'preload.js'), path.join(CK, '檢查.js'), '--ver', V, '--js', path.join(V, 'js', 'full3d.js'), '--moves', path.join(V, 'js', 'moves3d.js'), '--gear-file', 'pack_old=' + path.join(V, 'art', 'gear3d', 'pack_old.glb'), '--do', sc, '--out', tmp + '_rep'],
    { cwd:CK, env:Object.assign({}, process.env, { ARMTAB_RAW:tmp + '.json' }), timeout:900000, stdio:['ignore', 'ignore', 'inherit'] });
  if (r.error || !fs.existsSync(tmp + '.json')) { console.error(sc + ' 沒算出來：' + (r.error ? r.error.message : '沒有輸出')); process.exit(1); }
  const d = JSON.parse(fs.readFileSync(tmp + '.json', 'utf8')); fs.rmSync(tmp + '.json'); fs.rmSync(tmp + '_rep', { recursive:true, force:true });
  if (raw.fp && d.fp && JSON.stringify(raw.fp) !== JSON.stringify(d.fp)) { console.error('兩次指紋不一樣'); process.exit(1); } raw.fp = d.fp || raw.fp; raw.fps = d.fps; Object.assign(raw.acts, d.acts); lg(sc + ' 好了：' + Object.keys(d.acts).join(',')); }
if (!raw.fp) { console.error('沒拿到指紋'); process.exit(1); }
// 壓縮一欄：回傳存的東西、還原後最多差幾度
function pack(col){ const k = col.map(v => Math.round(v / Q.u)), n = k.length; if (k.every(x => x === k[0])) return { c:k[0], e:Math.max(...col.map(v => Math.abs(v - k[0] * Q.u))) };
  for (const st of Q.st) { const idx = []; for (let j = 0; j < n; j += st) idx.push(j); if (idx[idx.length - 1] !== n - 1) idx.push(n - 1); let e = 0;
    for (let q = 0; q + 1 < idx.length; q++) for (let j = idx[q]; j <= idx[q + 1]; j++) { const f = (j - idx[q]) / (idx[q + 1] - idx[q] || 1), v = (k[idx[q]] + (k[idx[q + 1]] - k[idx[q]]) * f) * Q.u; e = Math.max(e, Math.abs(v - col[j])); }
    if (e <= Q.tol || st === 1) { const sm = idx.map(j => k[j]); return { c:[st, sm[0], ...sm.slice(1).map((x, q) => x - sm[q])], e }; } } }
const J = { 說明:'手臂表（tools/hiker3d_armtab/做表.js 做的）：每個動作每格兩隻手臂各 5 欄（手肘、手、前臂、上臂四個轉角、鎖骨收幾度），單位度。動作檔或身體改了要重做', v:1, u:Q.u, fps:raw.fps, fp:raw.fp,
  檔:{ 'js/moves3d.js':md5(path.join(V, 'js', 'moves3d.js')), 'art/hiker3d.glb':md5(path.join(V, 'art', 'hiker3d.glb')), 'js/full3d.js':md5(path.join(V, 'js', 'full3d.js')) }, acts:{} };
let emax = 0; for (const id in raw.acts) { const A = raw.acts[id], n = A[0].length; J.acts[id] = { n, c:A.map(arm => [0, 1, 2, 3, 4].map(q => { const p = pack(arm.map(r => r[q])); emax = Math.max(emax, p.e); return p.c; })) }; }
const txt = JSON.stringify(J); fs.writeFileSync(OUT, txt); lg('寫好 ' + OUT + '：' + (txt.length / 1024).toFixed(1) + ' KB，動作 ' + Object.keys(J.acts).join(',') + '，壓縮後跟原表最多差 ' + emax.toFixed(4) + ' 度');
fs.writeFileSync(path.join(__dirname, '原表_最近一次.json'), JSON.stringify(raw));   // 沒壓縮的原表，只留在工具這裡對照用，不放進遊戲
