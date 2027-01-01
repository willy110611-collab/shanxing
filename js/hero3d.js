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
if (/[?&]g3d=full\b/.test(location.search)) load();   // 全 3D 試作的測試網址：一開始就要
})();
