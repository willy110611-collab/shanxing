// 真的走路，登山客也走快一點（主人 2026-12-22 選 B）：手機的動作感應數腳步，GPS 有允許時拿來排除坐車騎車。
// 只在畫面開著時算（網頁的規定：鎖螢幕、切到別的 App，瀏覽器就不給感應器和定位）；步數和位置只在手機裡算，不上傳、不進雲端存檔。
// 數字都寫在 SX.WALK 這裡；偵測是純函式（SX.walkDetector），tools/check.js 用 tools/walk-samples 的感應資料測走路、坐車、搖手機。
(function (root) {
  const SX = root.SX || (root.SX = {});
  const WALK = {
    MUL: 1.5,              // 真的在走路時，登山客的速度倍率（不多耗體力；跟長按加速取比較大的，不相乘）
    STEP_MIN_S: 0.40,      // 兩步之間最短幾秒（每秒 2.5 步）：更快的是搖手機
    STEP_MAX_S: 0.72,      // 兩步之間最長幾秒（每秒 1.4 步）：更慢的不算連續走
    STREAK: 4,             // 連續幾步、節奏穩定，才算在走路
    EVEN: 0.2,             // 節奏穩定：最近幾步間隔的變異係數（標準差 ÷ 平均）低於這個
    PEAK: 1.0,             // 一步的晃動至少多大（公尺／秒²，扣掉重力）
    SHAKE: 12,             // 晃動超過這個是搖手機，不是走路
    STOP_S: 3,             // 停下幾秒後開始恢復平常速度
    UP_S: 1.5,             // 開始走路後，幾秒內加到滿
    DOWN_S: 5,             // 停下 STOP_S 秒後，再幾秒內慢慢回到平常速度
    CAR_MPS: 3,            // GPS 速度超過這個（每秒公尺）＝坐車、騎車，不算
    CAR_HOLD_S: 20,        // 量到太快以後，多久之內都不算
    GRAV_S: 1.0,           // 估重力的平滑時間（秒）
    SMOOTH_S: 0.06,        // 晃動訊號的平滑時間（秒）
    NO_DATA_S: 3,          // 開著走路加速、在登山畫面這麼久都沒收到感應資料：請玩家按一下允許
  };
  SX.WALK = WALK;

  // 偵測器：feed(毫秒, x, y, z) 餵加速度（含重力），gps(毫秒, 公尺／秒) 餵速度，level(毫秒) 回傳 0～1（1 = 滿倍率）
  SX.walkDetector = function () {
    let grav = null, sm = 0, prev = 0, armed = true, rising = false, peakV = 0, peakT = 0;
    let steps = [], lastStep = -1e9, walking = false, lv = 0, lvT = null, carUntil = -1e9, count = 0;
    const ema = (a, b, dt, tau) => a + (b - a) * Math.min(1, dt / tau);
    function step(t, amp) {
      if (amp > WALK.SHAKE) { steps = []; walking = false; return; }
      const gap = (t - lastStep) / 1000;
      lastStep = t;
      if (gap < WALK.STEP_MIN_S || gap > WALK.STEP_MAX_S) { steps = [t]; walking = false; return; }
      steps.push(t); if (steps.length > WALK.STREAK + 1) steps.shift();
      if (steps.length < WALK.STREAK + 1) return;
      const g = steps.slice(1).map((x, i) => x - steps[i]), avg = g.reduce((a, b) => a + b, 0) / g.length;
      const sd = Math.sqrt(g.reduce((a, b) => a + (b - avg) * (b - avg), 0) / g.length);
      const was = walking;
      walking = sd / avg < WALK.EVEN && t >= carUntil;
      if (walking) count += was ? 1 : WALK.STREAK;   // 剛確定在走：前面那幾步也算進今天的步數
    }
    return {
      feed(t, x, y, z) {
        const mag = Math.sqrt(x * x + y * y + z * z);
        if (grav === null) { grav = mag; prev = t; return; }
        const dt = Math.max(0, (t - prev) / 1000); prev = t;
        grav = ema(grav, mag, dt, WALK.GRAV_S);
        const was = sm; sm = ema(sm, mag - grav, dt, WALK.SMOOTH_S);
        if (armed) {
          if (sm > WALK.PEAK && sm >= was) { rising = true; if (sm > peakV) { peakV = sm; peakT = t; } }
          else if (rising && sm < was) { step(peakT, peakV); armed = false; rising = false; }
        } else if (sm < 0) { armed = true; peakV = 0; }
      },
      gps(t, mps) { if (mps > WALK.CAR_MPS) { carUntil = t + WALK.CAR_HOLD_S * 1000; walking = false; steps = []; } },
      level(t) {
        const dt = lvT === null ? 0 : Math.max(0, (t - lvT) / 1000); lvT = t;
        const idle = (t - lastStep) / 1000 > WALK.STOP_S || t < carUntil;
        if (idle) walking = false;
        if (walking) lv = Math.min(1, lv + dt / WALK.UP_S);
        else if (idle) lv = Math.max(0, lv - dt / WALK.DOWN_S);
        return lv;
      },
      get walking() { return walking; },
      get steps() { return count; },
    };
  };
  SX.walkMul = lv => 1 + (WALK.MUL - 1) * lv;
  if (typeof module !== 'undefined' && module.exports) module.exports = SX;
})(typeof window !== 'undefined' ? window : globalThis);
