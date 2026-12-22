// 產生走路偵測的測試資料（node tools/walk-samples/make.js）：這些是「照常見手機感應數字合成」的資料，不是真手機錄的。
// 走路每秒 1.5～2 步、晃動 2～6 公尺／秒²；坐車是不規則的路面震動加 GPS 時速 40 公里；騎車踩踏有節奏但 GPS 每秒 5 公尺；搖手機很快或很大力。
// 每個檔：{ note, expect:'walk'|'none', a:[[毫秒,x,y,z]…], gps:[[毫秒,公尺/秒]…], stopAt?（從這個時間起停下） }
const fs = require('fs'), path = require('path');
const HZ = 50, G = 9.81;
let seed = 1;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(2 * Math.PI * rnd());
// tilt：手機怎麼放（重力分到三軸）；dyn(t)：沿重力方向的晃動
function trace(sec, tilt, dyn, noise) {
  const [gx, gy, gz] = tilt, n = Math.hypot(gx, gy, gz), out = [];
  for (let i = 0; i < sec * HZ; i++) {
    const t = Math.round(i * 1000 / HZ), v = G + dyn(t / 1000);
    out.push([t, +(gx / n * v + gauss() * noise).toFixed(2), +(gy / n * v + gauss() * noise).toFixed(2), +(gz / n * v + gauss() * noise).toFixed(2)]);
  }
  return out;
}
// 走路：每一步一個腳跟著地的尖峰，接著一個小的反彈
function stepper(hz, amp, jitter, until) {
  const beats = []; let t = 0.3;
  while (t < 60) { beats.push(t); t += (1 / hz) * (1 + (rnd() - 0.5) * 2 * jitter); }
  return s => {
    if (until != null && s >= until) return 0;
    let v = 0;
    for (const b of beats) { const p = s - b; if (p < -0.3 || p > 0.6) continue; v += amp * Math.exp(-(((p - 0.05) / 0.06) ** 2)) - amp * 0.45 * Math.exp(-(((p - 0.25) / 0.09) ** 2)); }
    return v;
  };
}
const bumps = (n, amp) => { const at = Array.from({ length: n }, () => [rnd() * 20, amp * (0.5 + rnd())]); return s => at.reduce((v, [b, a]) => v + a * Math.exp(-(((s - b) / 0.05) ** 2)), 0) + 0.5 * Math.sin(s * 2 * Math.PI * 11) * 0.3; };
const gpsAt = mps => Array.from({ length: 20 }, (_, i) => [i * 1000, mps]);
const S = {
  'walk-hand':   { note:'拿在手上看著走，每秒 1.8 步', expect:'walk', a: trace(20, [0.2, 6, 7], stepper(1.8, 2.5, 0.04), 0.25) },
  'walk-pocket': { note:'放褲子口袋走，每秒 1.9 步、晃比較大', expect:'walk', a: trace(20, [8, 1, 3], stepper(1.9, 5.5, 0.05), 0.4) },
  'walk-slow':   { note:'慢慢走，每秒 1.5 步、晃比較小', expect:'walk', a: trace(20, [0.5, 7, 6], stepper(1.5, 1.8, 0.05), 0.2) },
  'walk-gps':    { note:'走路、GPS 有開（每秒 1.3 公尺）', expect:'walk', a: trace(20, [0.2, 6, 7], stepper(1.8, 2.5, 0.04), 0.25), gps: gpsAt(1.3) },
  'walk-stop':   { note:'走 10 秒停下來', expect:'walk', stopAt: 10000, a: trace(20, [0.2, 6, 7], stepper(1.8, 2.5, 0.04, 10), 0.25) },
  'car-gps':     { note:'坐車，GPS 時速 40 公里', expect:'none', a: trace(20, [0.3, 5, 8], bumps(40, 2.5), 0.5), gps: gpsAt(11) },
  'car-nogps':   { note:'坐車，沒有 GPS（不規則的路面震動）', expect:'none', a: trace(20, [0.3, 5, 8], bumps(40, 2.5), 0.5) },
  'bike-gps':    { note:'騎腳踏車，踩踏每秒 1.6 下，GPS 每秒 5 公尺', expect:'none', a: trace(20, [6, 2, 6], stepper(1.6, 2, 0.04), 0.4), gps: gpsAt(5) },
  'shake-fast':  { note:'用力快速搖手機，每秒 4 下', expect:'none', a: trace(20, [0.2, 6, 7], stepper(4, 8, 0.05), 0.5) },
  'shake-hard':  { note:'照走路的節奏大力甩手機（每秒 2 下、很大力）', expect:'none', a: trace(20, [0.2, 6, 7], stepper(2, 22, 0.05), 0.5) },
  'desk':        { note:'放在桌上', expect:'none', a: trace(20, [0, 0, 1], () => 0, 0.05) },
};
for (const [k, v] of Object.entries(S)) fs.writeFileSync(path.join(__dirname, k + '.json'), JSON.stringify(v));
console.log('寫了 ' + Object.keys(S).length + ' 個');
