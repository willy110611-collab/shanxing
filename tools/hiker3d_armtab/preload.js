// 做表用：讓 full3d 在這次執行裡自己算手臂表（window.__ARMTAB_BUILD），結束時把算好的表原樣存到環境變數 ARMTAB_RAW 指的檔
const vm = require('vm'), C = [], cc = vm.createContext;
vm.createContext = function(w, ...a){ if (w && typeof w === 'object') { w.__ARMTAB_BUILD = true; C.push(w); } return cc.call(this, w, ...a); };
process.on('exit', () => { const out = { fp:null, fps:30, acts:{} }; for (const w of C) { const f = w.SX && w.SX.full3d && w.SX.full3d.armTabDump; if (!f) continue; const d = f(); if (d.fp) out.fp = d.fp; out.fps = d.fps || out.fps; for (const id in d.fixT || {}) out.acts[id] = d.fixT[id]; }
  require('fs').writeFileSync(process.env.ARMTAB_RAW, JSON.stringify(out)); });
