// 防止別的網站把遊戲包進框裡（蓋一層假畫面騙玩家點）。放在 index.html 最前面，比畫面先跑。
// 被包進框裡就整頁不顯示，並試著讓最外層直接換成遊戲本身。
// 只放行一種情況：在本機開發（localhost）、而且外層跟遊戲是同一個來源（美術調整工具用框開遊戲）。
// 正式網址上任何外層都不放行：同一個網域底下還有別的網站。
(function(){
  'use strict';
  if (window.self === window.top) return;
  var ok = false;
  try { ok = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && window.top.location.origin === location.origin; } catch (e) {}
  if (ok) return;
  document.documentElement.style.display = 'none';
  try { window.top.location = window.self.location.href; } catch (e) {}
})();
