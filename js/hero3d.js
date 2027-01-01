// 3D 登山客的入口（小檔，開場就載）：準備登山畫面（js/game.js heroLoad：打開遊戲時正在爬山、打開路線卡）或第一次要畫人、而且開場的圖都載好了，才去下載 js/full3d.js（畫人的程式），再由它下載 three.js 和模型。
// 還沒載好或載不到：F3.hero 回 null，trail.js 照舊畫手繪的登山客。js/full3d.js 載好後會換掉這裡的 hero、draw、stats。
(function(){
'use strict';
const SX = window.SX = window.SX || {};
const VQ = ((document.currentScript && document.currentScript.src || '').match(/\?v=\d+/) || [''])[0];   // 跟這個檔同一版
let on = false;
function load(){ if (on) return; on = true; const s = document.createElement('script'); s.src = 'js/full3d.js' + VQ; document.head.appendChild(s); }
const F3 = SX.full3d = { hero:function(){ if (SX.art && SX.art.ready()) load(); return null; } };
// 真實上下坡（畫面照原本的畫法）：trail.js 換到有地形檔的山時叫 F3.loadReal，art/terrain/<id>.route.json 在這裡讀，讀好交給 trail.js（S.realXS）；trail.js 每格都在跑，不自己連線
const realP = {};
// 回傳的 promise 讀好或讀不到都會結束（出發前等它，最多等 6 秒）；讀不到記下來，海拔照舊直線算
F3.loadReal = function(id){ if (!realP[id]) { const fail = function(){ realP[id] = null; if (SX.scene && SX.scene.realFail) SX.scene.realFail(id); };
  realP[id] = Promise.race([fetch('art/terrain/' + id + '.route.json').then(r => r.json()).then(function(j){ if (SX.scene && SX.scene.realXS) SX.scene.realXS(id, j); }), new Promise(function(_, no){ setTimeout(no, 6000); })]).catch(fail); }
  return realP[id] || Promise.resolve(); };
// 提早準備（主人 2027-01-01：第一次出發不要蓋著雲等）：封面顯示後就在背景一件一件做，按「出發」時人已經好了，不用蓋雲。
// 一、檔案用最低優先一個接一個下載（只進瀏覽器的暫存）；二、跑程式、解開模型、開 3D 畫布、接骨架和裝備；三、每個零件各先畫一次（顯示卡程式在這時編好）。
// 二、三每件會卡一下（幾十到兩三百毫秒），只在 o.ok() 說可以時做（封面或雲蓋著、路線卡或出發前檢查開著），看地圖時不做。o.stop()：進了登山畫面，剩下的由登山畫面自己接。
// 用的是一條假的平路（F3.hero 向 SX.scene.geo 要資料），擺好站姿就好；真的出發時 full3d 看到山不一樣、隔了很久沒擺，會照走到的位置重擺。
const slowNet = () => { const c = navigator.connection; return !!(c && (c.saveData || /2g|3g/.test(c.effectiveType || ''))) || navigator.deviceMemory < 3; };   // 省流量、很慢的網路、記憶體小的手機：不提早，照舊打開路線卡才載
const gearIds = () => { const g = SX.gearSave && SX.gearSave(); return ['pack', 'pole', 'hat'].map(s => g && SX.gearOn && SX.gearWorn ? SX.gearWorn(g, s) : SX.gearBase && SX.gearBase(s)).filter(Boolean).map(x => x.id); };
const get = u => fetch(u, { priority:'low' }).then(r => r.ok ? r.arrayBuffer() : null).catch(() => null), row = us => us.reduce((p, u) => p.then(() => get(u)), Promise.resolve());   // row：一個接一個，不搶地圖要的圖
function files(){
  return fetch('art/hiker3d_files.json').then(r => r.json()).catch(() => ({})).then(v => row(['js/full3d.js' + VQ, 'vendor/three.min.js', 'js/moves3d.js' + VQ, 'vendor/GLTFLoader.js']
    .concat(['hiker3d.glb'].concat(['normal', 'blink', 'happy', 'tired'].map(k => 'hiker3d_face_' + k + '.webp'), gearIds().map(k => 'gear3d/' + k + '.glb')).map(f => 'art/' + f + (v[f] ? '?v=' + v[f] : '')), 'art/hiker3d_armtab.json')));
}
const FLAT = 8, zero = new Float32Array(FLAT + 3);
function flatPose(o, u){   // 在假的平路上擺一次、畫一次；u 給 0 只開 3D 畫布
  const sc = SX.scene, real = sc.geo, sd = sc.stride, g = real(), wx = SX.gearWx, w = o.wx();
  const geo = Object.assign({}, g, { id:'early', N:FLAT, SEG:g.SEG || 1.6, elev:zero, head:zero, stepF:zero, W:375, H:812, F:400, horNow:250, view:null, hdx:0, act:null, light:0, qLow:false, night:!!w && w.time === 'night', shd:Object.assign({}, g.shd, { cast:1 }), hero:Object.assign({}, g.hero, { u, sx:187, sy:600 }) });
  sc.geo = () => geo; sc.stride = () => null; SX.gearWx = w;
  try { return F3.hero({ t:-1e6, dt:0, dist:0, speed:0 }); } finally { sc.geo = real; sc.stride = sd; SX.gearWx = wx; }
}
let early = null;
F3.early = function(o, now){   // now：打開路線卡了，不管網路快慢都開始
  if (early) return; if (!now && slowNet()) return;
  early = now ? Promise.resolve() : files();
  const idle = fn => window.requestIdleCallback ? requestIdleCallback(fn, { timeout:500 }) : setTimeout(fn, 60), hk = () => F3.hk && F3.hk();
  let gl = false, parts = null, asked = 0;
  const step = () => {
    if (o.stop() || F3.on === false || F3.stats && F3.stats().off) { early = null; return; }
    const h = hk();
    if (!o.ok() || !(SX.art && SX.art.ready())) { setTimeout(step, 100); return; }
    if (!h || !h.GLB) { if (asked < (h ? 2 : 1)) { asked = h ? 2 : 1; F3.hero({ dt:0 }); } setTimeout(step, 60); return; }   // 程式，再來模型
    if (!gl) { gl = true; flatPose(o, 0); idle(step); return; }
    if (!h.H3 || !h.H3.ok || !parts) {
      const m = h.cam.layers.mask; h.cam.layers.mask = 0;   // 先擺姿勢、接裝備，不畫
      try { flatPose(o, 0.75); } finally { h.cam.layers.mask = m; }
      const H = hk().H3; if (H && H.ok) { parts = []; let s = H.g; while (s.parent) s = s.parent; s.traverse(x => { if (x.isMesh) parts.push(x); }); }
      setTimeout(() => idle(step), parts ? 0 : 60); return;
    }
    const x = parts.shift(); if (!x) { early = null; F3.ready3 = true; return; }
    const all = []; let s = h.H3.g; while (s.parent) s = s.parent; s.traverse(y => { if (y.isMesh) { all.push([y, y.layers.mask]); if (y !== x) y.layers.mask = 0; } });
    try { flatPose(o, 0.75); } finally { all.forEach(a => { a[0].layers.mask = a[1]; }); }
    idle(step);
  };
  if (!now) early.then(() => { const q = o.urls(); for (let i = 0; i < 4; i++) row(q.filter((_, k) => k % 4 === i)); });   // 人的檔案好了，接著下載登山畫面要的圖（只下載、不解開）
  early.then(step);
};
if (/[?&]g3d=full\b/.test(location.search)) load();   // 全 3D 試作的測試網址：一開始就要
})();
