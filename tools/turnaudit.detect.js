// 山行小日子：登山畫面「地形破圖」偵測（瀏覽器的 tools/turnaudit.page.js 和 node 都用這一份）
// 同一格畫三次（拍照模式 dt = 0，畫面完全一樣）：n＝正常、a＝背景整片換黑、b＝背景整片換白（SX.scene.auditSky）。
// a、b 差多少＝這個像素露出背景（天空、遠山、雲海）的比例 m（0＝地面、路、樹蓋住，1＝完全是背景）。
// 找四種破圖：
//   edge：地面和背景的交界（m 在 2 像素內從 0 跳到 1）在正常畫面上顏色也一下子跳很多，而且是一條很長很直的線
//         （正常的地面外緣會淡進霧裡：交界兩邊顏色接得起來；破圖是地面像貼紙一樣被切掉，硬邊浮在雲海、天空前面）
//   seam：地面中間一條一兩像素寬、露出背景的細縫，兩邊都是地面（路緣、階梯、草地帶子之間沒接好）
//   jag：正常畫面上地面的明暗交界是一格一格的直角階梯（一段完全水平、一段完全垂直一直重複），見 jag()
//   alpha：畫布透明（什麼都沒畫）。地面中間零碎露出背景分不出是破洞還是樹葉之間的天空，不算；路面、階梯的破洞由 turnaudit.page.js 用記錄下來的形狀檢查
(function (root) {
  'use strict';
  const P = {
    dc: 34,        // 硬邊：交界兩邊（正常畫面）顏色差至少這麼多（RGB 距離）
    run: 60,       // 硬邊：沿同一條直線連續（空隙 ≤ gap）至少這麼多像素
    gap: 4,
    vert: 14,      // 接近垂直（±幾度）的直線不算：樹幹的邊本來就是直的
    seamRun: 30,   // 細縫：連續、筆直至少這麼多像素（樹葉之間露出的天空是零碎的，不會連成長直線）
    alpha: 40,     // 畫布透明的像素超過這麼多
    jagDc: 16, jagMin: 7, jagMax: 80, jagTol: 8, jagN: 2   // 鋸齒：交界兩側顏色差、每段直邊長度範圍、端點接多近算接在一起、一串至少幾段兩頭都接好的垂直直邊（見 jag）
  };
  const at = (d, o) => [d[o], d[o + 1], d[o + 2]];
  const cd = (x, y) => Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
  function longestRun(ts) {
    ts.sort((a, b) => a - b); let best = 0, s = ts[0], prev = ts[0];
    for (let i = 1; i < ts.length; i++) { if (ts[i] - prev > P.gap) { best = Math.max(best, prev - s); s = ts[i]; } prev = ts[i]; }
    return Math.max(best, prev - s);
  }
  function lines(pts, w, h, minRun, skipVert) {   // pts: [x,y,...]；用 Hough 找夠長、連續的直線
    if (pts.length < minRun) return [];
    const NT = 90, diag = Math.ceil(Math.hypot(w, h)), R = 2 * diag + 1, acc = new Uint16Array(NT * R), cs = [], sn = [];
    for (let t = 0; t < NT; t++) { const a = t * Math.PI / NT; cs.push(Math.cos(a)); sn.push(Math.sin(a)); }
    for (let i = 0; i < pts.length; i += 2) for (let t = 0; t < NT; t++) acc[t * R + Math.round(pts[i] * cs[t] + pts[i + 1] * sn[t]) + diag]++;
    const out = [];
    for (let t = 0; t < NT; t++) {
      const lineDeg = (t * 180 / NT + 90) % 180;   // 直線本身的角度（0＝水平、90＝垂直）
      if (skipVert && Math.abs(lineDeg - 90) < P.vert) continue;
      for (let r = 0; r < R; r++) {
        const v = acc[t * R + r]; if (v < minRun * 0.6) continue;
        let peak = true; for (let dt = -1; dt <= 1 && peak; dt++) for (let dr = -2; dr <= 2; dr++) { if (!dt && !dr) continue; const tt = (t + dt + NT) % NT, rr = r + dr; if (rr >= 0 && rr < R && acc[tt * R + rr] > v) { peak = false; break; } }
        if (!peak) continue;
        const ts = [], rho = r - diag; let sx = 0, sy = 0;
        for (let i = 0; i < pts.length; i += 2) if (Math.abs(pts[i] * cs[t] + pts[i + 1] * sn[t] - rho) <= 1.2) { ts.push(-pts[i] * sn[t] + pts[i + 1] * cs[t]); sx += pts[i]; sy += pts[i + 1]; }
        if (ts.length < minRun * 0.6) continue;
        const len = longestRun(ts); if (len >= minRun) out.push({ deg: Math.round(lineDeg), len: Math.round(len), x: Math.round(sx / ts.length * 2) / 2, y: Math.round(sy / ts.length * 2) / 2 });
      }
    }
    return out;
  }
  // n、a、b：同一格的三張 RGBA；opt.top／bottom：只看這段高度
  function detect(n, a, b, w, h, opt) {
    const o = Object.assign({ top: 0, bottom: h }, opt || {}), M = new Float32Array(w * h), edge = [], seam = [];
    let alpha = 0;
    for (let i = 0, p = 0; i < w * h; i++, p += 4) { M[i] = (Math.abs(a[p] - b[p]) + Math.abs(a[p + 1] - b[p + 1]) + Math.abs(a[p + 2] - b[p + 2])) / 765; if (n[p + 3] < 250) alpha++; }
    const m = (x, y) => M[y * w + x];
    for (let y = o.top + 6; y < o.bottom - 6; y++) for (let x = 6; x < w - 6; x++) {
      const p = (y * w + x) * 4;
      for (const [dx, dy] of [[1, 0], [0, 1]]) {
        // 硬邊：這裡是地面（m < 0.1）、2 像素外是背景（m > 0.9），或反過來；正常畫面兩邊顏色差很多
        const m0 = m(x, y), m2 = m(x + 2 * dx, y + 2 * dy);
        // o.sprite（遊戲畫的遮罩 SX.scene.gmask([3])，1＝路旁植物、道具的圖蓋住這一點）：植物、道具的輪廓不是地形，跟背景之間的直邊（芒草的直莖）不算
        if (((m0 < 0.1 && m2 > 0.9) || (m0 > 0.9 && m2 < 0.1)) && !(o.sprite && (o.sprite[y * w + x] || o.sprite[(y + 2 * dy) * w + x + 2 * dx]))) {
          if (cd(at(n, p), at(n, ((y + 2 * dy) * w + x + 2 * dx) * 4)) >= P.dc) edge.push(x + dx, y + dy);
        }
        // 細縫：這裡露出背景、兩側 2 像素外都是地面
        if (m0 > 0.5 && m(x - 2 * dx, y - 2 * dy) < 0.05 && m(x + 2 * dx, y + 2 * dy) < 0.05) seam.push(x, y);
      }
    }
    return { edges: lines(edge, w, h, P.run, true), seams: lines(seam, w, h, P.seamRun, false), alpha: alpha > P.alpha ? alpha : 0, jags: jag(n, w, h, o) };
  }
  // 鋸齒：正常畫面上一條明暗交界是一格一格的直角階梯（一段完全水平、一段完全垂直，一直重複），例如一塊塊霧的直邊蓋在地面上
  // 找法：完全垂直、完全水平、長 jagMin～jagMax 像素的顏色交界（兩側顏色差 ≥ jagDc），一段垂直一段水平端點接在一起（jagTol 像素內）、
  // 而且是同一條交界（垂直那段左右兩側的顏色跟水平那段上下兩側的顏色對得起來）、轉角都朝同一個方向（L 形，不是十字、T 字）就連成一串；一串裡至少 jagN 階完整的才算
  // （招牌、長椅的長方形只有各兩段；斜線的反鋸齒每段只有 1、2 像素；手繪的圖案兩側顏色一直變，對不起來）
  function jag(n, w, h, o) {
    const T = P.jagDc, top = o.top + 4, bot = o.bottom - 4, runs = [];
    const D = (x0, y0, x1, y1) => cd(at(n, (y0 * w + x0) * 4), at(n, (y1 * w + x1) * 4));
    const avg = (x0, y0, dx, dy, L) => { const c = [0, 0, 0]; for (let i = 0; i < L; i++) { const q = at(n, ((y0 + i * dy) * w + x0 + i * dx) * 4); c[0] += q[0]; c[1] += q[1]; c[2] += q[2]; } return c.map(v => v / L); };
    for (let pass = 0; pass < 2; pass++) {   // 0：垂直的交界（左右顏色不同）、1：水平的交界（上下顏色不同）
      const A = pass ? w : bot - top, B = pass ? bot - top : w;   // 沿著交界走 A、跨過交界 B
      const e = (a, b) => pass ? D(a, top + b - 1, a, top + b + 1) : D(b - 1, top + a, b + 1, top + a);   // 第 b 條（跨過去的方向）第 a 個像素的 2 像素差
      const isE = (a, b) => { const v = e(a, b); return v >= T && v >= e(a, b - 1) && v > e(a, b + 1); };
      for (let b = 4; b < B - 4; b++) {
        let s = -1;
        for (let a = 0; a <= A; a++) {
          const on = a < A && isE(a, b);
          if (on && s < 0) s = a;
          if (!on && s >= 0) {
            const L = a - s;
            if (L >= P.jagMin && L <= P.jagMax) {   // 兩側各往外 3 像素的平均顏色（a：左／上，b：右／下）；兩頭各少算 2 像素（轉角附近顏色混在一起）
              const k = Math.max(1, L - 4);
              const r = pass ? { v:0, x0:s, x1:a - 1, y0:top + b, y1:top + b, a:avg(s + 2, top + b - 3, 1, 0, k), b:avg(s + 2, top + b + 3, 1, 0, k) }
                : { v:1, x0:b, x1:b, y0:top + s, y1:top + a - 1, a:avg(b - 3, top + s + 2, 0, 1, k), b:avg(b + 3, top + s + 2, 0, 1, k) };
              if (cd(r.a, r.b) >= T) runs.push(r);   // 兩側 3 像素外顏色也不一樣：兩塊不同的區域的交界（不是一條細的墨線）
            }
            s = -1;
          }
        }
      }
    }
    // 轉角分兩種方向：往右上（垂直那段的上端接水平那段的左端、下端接右端）、往左上（上端接右端、下端接左端）
    const t = P.jagTol, near = (ax, ay, bx, by) => Math.abs(ax - bx) <= t && Math.abs(ay - by) <= t;
    // 同一條交界、同一邊是同一塊：往右上的鋸齒，垂直那段的左邊＝水平那段的上面；往左上的，垂直那段的右邊＝水平那段的上面
    const same = (R, Q, dir) => { const c = Math.min(cd(R.a, R.b), cd(Q.a, Q.b)) * 0.5; return dir ? cd(R.b, Q.a) < c && cd(R.a, Q.b) < c : cd(R.a, Q.a) < c && cd(R.b, Q.b) < c; };
    const vs = runs.filter(r => r.v), hs = runs.filter(r => !r.v), links = [];
    for (const R of vs) for (const Q of hs) {
      if (Q.x0 > R.x0 + t || Q.x1 < R.x0 - t || Q.y0 < R.y0 - t || Q.y0 > R.y1 + t) continue;
      const tl = near(R.x0, R.y0, Q.x0, Q.y0), tr = near(R.x0, R.y0, Q.x1, Q.y0), bl = near(R.x0, R.y1, Q.x0, Q.y0), br = near(R.x0, R.y1, Q.x1, Q.y0);
      // 記下每一頭接到哪邊：垂直那段上端（u）、下端（d）接到左（L）或右（R）；水平那段左端（l）、右端（r）接到上（U）或下（D）
      if (tl) { R.uL = Q.lD = true; } if (tr) { R.uR = Q.rD = true; } if (bl) { R.dL = Q.lU = true; } if (br) { R.dR = Q.rU = true; }
      if ((tl || br) && same(R, Q, 0)) links.push([R, Q, 0]);
      if ((tr || bl) && same(R, Q, 1)) links.push([R, Q, 1]);
    }
    // 一階完整的鋸齒：垂直那段兩頭都接到同一方向的轉角（往右上：上端接左、下端接右），水平那段也是（往右上：左端接下、右端接上）。
    // 一串裡兩頭都接好的垂直至少 2 段、水平至少 1 段（＝連續 4 個以上同方向的直角）才算；十字、T 字（同一頭往兩邊都接，例如杖、腿跨過階梯的邊）整段不算
    const cross = r => (r.uL && r.uR) || (r.dL && r.dR) || (r.lU && r.lD) || (r.rU && r.rD);
    const both = (r, dir) => !cross(r) && (r.v ? (dir ? r.uR && r.dL : r.uL && r.dR) : (dir ? r.rD && r.lU : r.lD && r.rU));
    const out = [];
    for (let dir = 0; dir < 2; dir++) {
      const par = new Map(), f = r => { let q = r; while (par.get(q) !== q) q = par.get(q); return q; };
      for (const [R, Q, d] of links) { if (d !== dir || !both(R, dir) || !both(Q, dir)) continue; if (!par.has(R)) par.set(R, R); if (!par.has(Q)) par.set(Q, Q); par.set(f(R), f(Q)); }
      const grp = new Map(); for (const r of par.keys()) { const k = f(r), g = grp.get(k) || { v:0, h:0, x:0, y:0, n:0 }; grp.set(k, g); g[r.v ? 'v' : 'h']++; g.x += r.x0; g.y += r.y0; g.n++; }
      for (const g of grp.values()) if (g.v >= P.jagN && g.h >= 1) out.push({ steps: g.v + 1, x: Math.round(g.x / g.n), y: Math.round(g.y / g.n) });
    }
    return out;
  }
  const api = { detect, lines, jag, P };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.TurnDetect = api;
})(typeof window !== 'undefined' ? window : this);
