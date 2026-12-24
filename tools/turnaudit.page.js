// 山行小日子：轉彎破圖巡檢（在瀏覽器裡跑；由 tools/turnaudit.js 注入，不會出現在玩家的畫面）
// 每座山、地圖上每個 40 度以上的轉角，在轉角前 15 公尺、轉角、轉角後 5 公尺（剛轉過去，轉角後的路面、地面橫在眼前）、轉角後 15 公尺各拍一格（白天晴天全部；夜晚／霧／雨輪流），
// 用 TurnDetect（tools/turnaudit.detect.js）找地形和背景之間的硬邊、細縫、破洞、地面明暗的直角鋸齒；用畫面記錄下來的路面、每一階的形狀找路面接縫、階梯扭轉倒置、路面破洞。
// 結果一格一筆送回 tools/turnaudit.js；有問題的那一格存成 PNG。
// 照玩家看到的驗（2026-11-25 決定）：用立體地面的山（SX.scene.g3d）用 WebGL 畫、抓畫面上看得到的那張畫布驗；其他山用 Canvas 2D 驗（跟以前一樣）。
// 用立體地面的山另外用 Canvas 2D 再跑一次（手機沒有 WebGL 時退回的畫法），結果標成 fallback，另外列出來、不算進零問題
(async function () {
  'use strict';
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const Q = new URLSearchParams(location.search), TAG = 'run=' + Q.get('run') + '&g=' + (Q.get('g') || '0') + '&tab=' + Math.random().toString(36).slice(2);   // 這一輪的識別碼、第幾組、這個瀏覽器分頁：伺服器只收對的
  const post = async (url, body) => { const r = await fetch(url + (url.includes('?') ? '&' : '?') + TAG, { method:'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }); if (!r.ok) { document.title = 'turnaudit rejected'; throw new Error('轉彎巡檢：伺服器不收這個瀏覽器的結果（不是這一輪的，或這一組已經有別的瀏覽器在跑），停止'); } };
  const only = (Q.get('ids') || '').split(',').filter(Boolean);
  while (!(window.SXG && window.SX && SX.scene && SX.scene.auditSky)) await sleep(200);
  while (document.querySelector('#loading:not(.done)')) await sleep(200);   // 讀取畫面收起來才開始：美術圖沒快取時遊戲收起讀取畫面會自己跳去山友大廳，蓋掉巡檢開的登山畫面
  await sleep(1500);
  const st = document.createElement('style'); st.textContent = '#toast,.segGoal,#bubble{display:none!important}'; document.head.appendChild(st);
  SXG.SV.unlockAll = true;
  const S = SX.scene, orig = S.render; let last = null;
  S.render = function (s) { last = s; return orig.call(this, s); };
  let cv = document.getElementById('cv'), W = 0, H = 0;   // 畫布要每次重抓：換山／剛開機時遊戲可能換掉 #cv，抓舊的會量到 0 寬
  const tmp = document.createElement('canvas'), tg = tmp.getContext('2d', { willReadFrequently:true });
  const size = () => { cv = (S.gl().on && [...document.querySelectorAll('canvas.cvgl')].find(c => c.style.display !== 'none' && c.width > 1)) || document.getElementById('cv'); W = cv.clientWidth; H = cv.clientHeight; if (tmp.width !== W || tmp.height !== H) { tmp.width = msk.width = W; tmp.height = msk.height = H; } };   // 登山畫面打開以後才量得到大小
  const SAME = { deg:12, off:6, along:0.75 };   // 兩張「同一個位置」：方向差幾度內、垂直離幾像素內、沿著線離多遠（線長的幾倍）內
  const grab = () => { tg.clearRect(0, 0, W, H); tg.drawImage(cv, 0, 0, W, H); return tg.getImageData(0, 0, W, H).data; };
  const deg = 180 / Math.PI;
  function corners(m) {
    const rt = m.route, rm = m.routeM, out = [];
    for (let i = 1; i < rt.length - 1; i++) {
      const ax = rt[i][0] - rt[i - 1][0], ay = rt[i][1] - rt[i - 1][1], bx = rt[i + 1][0] - rt[i][0], by = rt[i + 1][1] - rt[i][1];
      const a = Math.atan2(ax * by - ay * bx, ax * bx + ay * by) * deg;
      if (Math.abs(a) >= 40) out.push({ m: Math.round(rm[i]), a: Math.round(a) });
    }
    return out;
  }
  // 直角鋸齒落在階梯那幾段路面的左右兩邊上（離 STEP_EDGE 像素內）不算：階梯本來就是一階一階的直角，兩端露出來不是破圖（2026-12-17 主人同意；加利山 5550 公尺石階被誤判）。
  // 其他地方的直角鋸齒（例如一塊塊方形的霧蓋在地面上）照算。stepEdges：剛畫的這一格裡，階梯段左右路緣在畫面上的線段
  const STEP_EDGE = 10;
  function stepEdges(pos) {
    const G = S.geo(), R = S.roadAt(), b = Math.floor((pos - G.HZ) / G.SEG), out = [];
    for (let j = 0; j + 1 < R.length; j++) {
      if (!(G.stepF[b + j] || G.stepF[b + j + 1])) continue;
      const p = R[j], q = R[j + 1]; if (![p[0], p[1], p[2], q[0], q[1], q[2]].every(isFinite)) continue;
      for (let s = -1; s <= 1; s += 2) out.push([p[0] + s * p[2], p[1], q[0] + s * q[2], q[1]]);
    }
    return out;
  }
  function onStepEdge(q, segs) {
    for (const [x1, y1, x2, y2] of segs) { const dx = x2 - x1, dy = y2 - y1, L = dx * dx + dy * dy, u = L > 0 ? Math.max(0, Math.min(1, ((q.x - x1) * dx + (q.y - y1) * dy) / L)) : 0; if (Math.hypot(q.x - x1 - u * dx, q.y - y1 - u * dy) <= STEP_EDGE) return true; }
    return false;
  }
  // 直角鋸齒落在登山客身上不算（2026-12-19 主人同意；雪山主峰 3446 公尺夜晚被誤判）：登山客每一拍的走路姿勢不一樣，褲管、登山杖的直線偶爾跟後面階梯的橫線湊成樓梯形，那是人不是地面。
  // 登山客蓋住哪些點由遊戲照同一格再畫一次（只留第 4 類：SX.scene.gmask([4])）；姿勢每畫一次會差一點，所以看「這一排登山客最左到最右」的範圍，外加 HERO_PAD 像素。
  // 只有這一格真的有直角鋸齒時才畫這張遮罩；登山客範圍以外的直角鋸齒、硬邊、細縫、破洞照算
  const HERO_PAD = 6;
  function heroSpan() {
    const R = S.gmask([4]); if (!R) return null;
    const out = new Array(H).fill(null), kx = R.w / W, ky = R.h / H;
    for (let y = 0; y < H; y++) { const o = Math.min(R.h - 1, Math.floor((y + 0.5) * ky)) * R.w; let a = -1, b = -1; for (let x = 0; x < W; x++) if (R.m[o + Math.min(R.w - 1, Math.floor((x + 0.5) * kx))] >= 128) { if (a < 0) a = x; b = x; } if (a >= 0) out[y] = [a, b]; }
    return out;
  }
  function onHero(q, hs) {
    for (let y = Math.max(0, Math.round(q.y) - HERO_PAD); y <= Math.min(H - 1, Math.round(q.y) + HERO_PAD); y++) { const r = hs[y]; if (r && q.x >= r[0] - HERO_PAD && q.x <= r[1] + HERO_PAD) return true; }
    return false;
  }
  // 記錄下來的路面、階梯形狀：檢查接縫、扭轉、倒置，再把路面整片塗出來找細縫、破洞
  const msk = document.createElement('canvas'), mg = msk.getContext('2d', { willReadFrequently:true });
  let gmk = [];   // 圖解用（2026-12-17 主人同意）：每個問題在畫面上的位置，只拿來畫紅圈，不影響判定
  function geoCheck(geo) {
    const bad = [], road = {}; gmk = [];
    mg.clearRect(0, 0, W, H); mg.fillStyle = '#000';
    mg.strokeStyle = '#000'; mg.lineWidth = 1; mg.lineJoin = 'round';   // 每塊往外描半個像素：不到 1 像素的接縫（段與段交界故意留的、上面有貼圖蓋住）不算，1 像素以上才算細縫
    const polys = []; let cur = 0;   // 每一塊的形狀和它是第幾段（找細縫時看兩邊是不是前後相鄰的段）
    const q4 = (a, b, c, d) => { polys.push([a, b, c, d, cur]); mg.beginPath(); mg.moveTo(a[0], a[1]); mg.lineTo(b[0], b[1]); mg.lineTo(c[0], c[1]); mg.lineTo(d[0], d[1]); mg.closePath(); mg.fill(); mg.stroke(); };
    for (const g of geo) {
      cur = g.i;
      if (g.t === 0) {
        road[g.i] = g;
        if (!(g.w1 > 0 && g.w2 > 0)) { bad.push(`路面第 ${g.i} 段寬度 ≤ 0`); gmk.push({ k:'road', x:(g.x1 + g.x2) / 2, y:(g.y1 + g.y2) / 2 }); }
        q4([g.x1 - g.w1, g.y1], [g.x1 + g.w1, g.y1], [g.x2 + g.w2, g.y2], [g.x2 - g.w2, g.y2]);
      } else if (g.t === 3) {   // 整片在眼睛上面、看不到的踏面：畫成跟立面同色的一面（接起上下兩根立面），只算進路面範圍，不檢查扭轉
        q4([g.xa - g.wa, g.ya - g.ka], [g.xa + g.wa, g.ya + g.ka], [g.xb + g.wb, g.yt + g.kt], [g.xb - g.wb, g.yt - g.kt]);
      } else {
        const tw = s => (g.ya + s * g.ka) - (g.yt + s * g.kt), rs = s => (g.yt + s * g.kt4) - (g.yr + s * g.kr4);   // 踏面靠鏡頭那邊一定在遠的那邊下面、立面下緣一定在上緣下面（不然扭成一條帶子）
        if (g.t === 1) {   // 畫出來的踏面（t 2＝看不到踏面、只畫立面的那一階）
          if (tw(-1) < -0.75 || tw(1) < -0.75) { bad.push(`第 ${g.i} 段第 ${g.q} 階踏面扭轉（${tw(-1).toFixed(1)}／${tw(1).toFixed(1)} 像素）`); gmk.push({ k:'twist', x:(g.xa + g.xb) / 2, y:(g.ya + g.yt) / 2 }); }
          if (!(g.wa > 0 && g.wb > 0) || Math.abs(g.ka) > g.wa || Math.abs(g.kt) > g.wb) { bad.push(`第 ${g.i} 段第 ${g.q} 階歪成斜帶子（傾斜大於寬度）`); gmk.push({ k:'tilt', x:(g.xa + g.xb) / 2, y:(g.ya + g.yt) / 2 }); }
          q4([g.xa - g.wa, g.ya - g.ka], [g.xa + g.wa, g.ya + g.ka], [g.xb + g.wb, g.yt + g.kt], [g.xb - g.wb, g.yt - g.kt]);   // 踏面
        }
        if (g.riser === false) continue;   // 背對鏡頭、沒畫的立面不檢查
        if (rs(-1) < -0.75 || rs(1) < -0.75) { bad.push(`第 ${g.i} 段第 ${g.q} 階立面扭轉（${rs(-1).toFixed(1)}／${rs(1).toFixed(1)} 像素）`); gmk.push({ k:'riser', x:g.xb, y:(g.yr + g.yt) / 2 }); }
        if (g.yr - g.yt > 1.5) { bad.push(`第 ${g.i} 段第 ${g.q} 階立面倒過來（上緣比下緣低 ${(g.yr - g.yt).toFixed(1)} 像素）`); gmk.push({ k:'riserInv', x:g.xb, y:(g.yr + g.yt) / 2 }); }
        q4([g.xb - g.W4, g.yr - g.kr4], [g.xb + g.W4, g.yr + g.kr4], [g.xb + g.W4, g.yt + 0.7 + g.kt4], [g.xb - g.W4, g.yt + 0.7 - g.kt4]);   // 立面
      }
    }
    for (const k in road) {   // 前後兩段路面接得起來（遠端＝下一段的近端）
      const a = road[k], b = road[+k + 1]; if (!b || a.y2 - b.y1 > 2.5) continue;
      if (Math.abs(a.x2 - b.x1) > 1.5 || Math.abs(a.w2 - b.w1) > 1.5) { bad.push(`路面第 ${k}／${+k + 1} 段接縫錯開 ${Math.abs(a.x2 - b.x1).toFixed(1)} 像素`); gmk.push({ k:'joint', x:(a.x2 + b.x1) / 2, y:(a.y2 + b.y1) / 2 }); }
    }
    const m = mg.getImageData(0, 0, W, H).data, A = (x, y) => m[(y * W + x) * 4 + 3] > 128;
    // 細縫要是同一條路前後相鄰（差不到 2 段）的兩塊之間的縫；遠處兩段不同的路（之字形山路的上下兩截）在畫面上靠在一起，中間那條是地面，不是縫
    const inq = (P, x, y) => { let c = false; for (let a = 0, b = 3; a < 4; b = a++) { const [xa, ya] = P[a], [xb, yb] = P[b]; if ((ya > y) !== (yb > y) && x < (xb - xa) * (y - ya) / (yb - ya) + xa) c = !c; } return c; };
    // 很遠、幾乎側著看的路面一段只剩不到 1 像素高：像素中心落不進去，但遮罩上它那一圈描邊（半像素）有塗到。找「這個像素是誰塗的」也要算描邊（離邊 0.75 像素內），
    // 不然兩條不相干的路（之字形山路上下兩截）中間那條地面會被當成同一條路的細縫（2026-11-24 向陽山 2415 公尺）
    const dseg = (px, py, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0; return Math.hypot(px - ax - t * dx, py - ay - t * dy); };
    const nearP = (P, x, y) => { for (let a = 0, b = 3; a < 4; b = a++) if (dseg(x, y, P[a][0], P[a][1], P[b][0], P[b][1]) <= 0.75) return true; return false; };
    const ids = (x, y) => polys.filter(P => inq(P, x + 0.5, y + 0.5) || nearP(P, x + 0.5, y + 0.5) || inq(P, x - 0.5, y + 0.5) || inq(P, x + 1.5, y + 0.5) || inq(P, x + 0.5, y - 0.5) || inq(P, x + 0.5, y + 1.5)).map(P => P[4]);   // 這個像素（和上下左右一像素內）蓋到的塊
    const adj = (xa, ya, xb, yb) => { const L = ids(xa, ya), R = ids(xb, yb); return !L.length || !R.length || L.some(a => R.some(b => Math.abs(a - b) <= 2)); };
    const seam = []; let holes = 0, hx = 0, hy = 0;
    for (let y = 6; y < H - 6; y++) for (let x = 6; x < W - 6; x++) {
      if (A(x, y)) continue;
      // 縫要夾在路面中間：沿著縫的方向往兩頭 3 像素也要有路面。只在路面最外緣那一欄（邊緣反鋸齒一格塗到一格沒塗）不算縫，那是路的外緣，外面本來就是地面
      // （2026-11-24 主人同意：太平山 893 公尺階梯橫著走時右緣每一階差零點幾像素，最外那一欄一格有一格沒有，被當成一排細縫）
      const inH = (A(x - 2, y - 3) || A(x + 2, y - 3)) && (A(x - 2, y + 3) || A(x + 2, y + 3)), inV = (A(x - 3, y - 2) || A(x - 3, y + 2)) && (A(x + 3, y - 2) || A(x + 3, y + 2));
      if ((A(x - 2, y) && A(x + 2, y) && inH && adj(x - 2, y, x + 2, y)) || (A(x, y - 2) && A(x, y + 2) && inV && adj(x, y - 2, x, y + 2))) seam.push(x, y);
      // 破洞：四周都是同一條路（上下、左右兩邊都是前後相鄰的段）才算。之字形急彎兩截路中間夾的那一小塊是地面，不是破洞（2026-11-24 主人同意：雪山 141 公尺）
      if (A(x - 6, y) && A(x + 6, y) && A(x, y - 6) && A(x, y + 6) && adj(x - 6, y, x + 6, y) && adj(x, y - 6, x, y + 6)) { holes++; hx += x; hy += y; }
    }
    const sl = seam.length >= 24 ? TurnDetect.lines(seam, W, H, 12, false) : [];
    if (sl.length) { bad.push(`路面／階梯之間有細縫 ${sl.length} 條（最長 ${Math.max(...sl.map(l => l.len))} 像素，在 ${sl[0].x},${sl[0].y}）`); for (const l of sl) gmk.push(Object.assign({ k:'rseam' }, l)); }
    if (holes > 20) { bad.push(`路面／階梯中間破洞 ${holes} 像素`); gmk.push({ k:'hole', x:hx / holes, y:hy / holes, len:2 * Math.sqrt(holes) }); }
    return bad;
  }
  // 路旁植物、道具的圖蓋住哪些點（遊戲照同一格再畫一次，只留第 3 類：SX.scene.gmask([3])，裝置像素 → 這裡的 W×H）：這些點的硬邊不算地形破圖
  function spriteMask() {
    const R = S.gmask([3]); if (!R) return null;
    const out = new Uint8Array(W * H), kx = R.w / W, ky = R.h / H;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) out[y * W + x] = R.m[Math.min(R.h - 1, Math.floor((y + 0.5) * ky)) * R.w + Math.min(R.w - 1, Math.floor((x + 0.5) * kx))] >= 128 ? 1 : 0;
    return out;
  }
  // ── 一格怎麼拍、怎麼判（正式那一次和重拍都用這一個，判法完全一樣）──
  // 測試模式（只有 node tools/turnaudit.js 加 --fake= 時網址才有 fake=，正式巡檢沒有）：名字是 FAKE 的那一格，每拍一次有 FAKEP 的機會在偵測看的畫面上畫一塊樓梯形的方塊，
  // 用來試圖解和重拍（原本那一次一定畫，重拍時才照機率）；有假格子的那一輪伺服器不寫正式結果
  const FAKE = Q.get('fake') || '', FAKEP = Math.min(1, Math.max(0, +(Q.get('fakep') || 0.4)));
  const fakeStairs = (g, k) => { g.save(); g.scale(k, k); g.fillStyle = '#5a8c3c'; g.fillRect(20, 290, 110, 100); g.fillStyle = '#ece6d6'; g.beginPath(); g.moveTo(30, 300); g.lineTo(110, 300); for (let i = 0; i < 4; i++) { g.lineTo(110 - i * 18, 318 + i * 18); g.lineTo(92 - i * 18, 318 + i * 18); } g.lineTo(30, 372); g.closePath(); g.fill(); g.restore(); };
  async function shoot(pos, name, again) {
    SXG.st.dist = pos; document.querySelector('#modal').classList.remove('on'); await sleep(350);
    if (!last) return null;
    size(); const s = Object.assign({}, last, { dist: pos, frac: pos / M.dist, dt: 0 });
    S.auditSky(null); S.auditGeo(true); S.render(s); let n = grab(); const geo = S.auditGeo(false), cov = S.auditCov();
    const fake = !!FAKE && name === FAKE && (!again || Math.random() < FAKEP); if (fake) { fakeStairs(tg, 1); n = tg.getImageData(0, 0, W, H).data; }
    S.auditSky('#000000'); S.render(s); const a = grab();
    S.auditSky('#ffffff'); S.render(s); const b = grab();
    S.auditSky(null); const sprite = spriteMask(); S.render(s);
    const r = TurnDetect.detect(n, a, b, W, H, { sprite }), g = geoCheck(geo || []), gm = gmk;
    // 硬邊、細縫：路邊的樹、道具和欄杆拿掉再拍一次，同一個位置還判得到才算（樹幹之間的縫、欄杆的直邊不是地面破圖）
    if (r.edges.length || r.seams.length) {
      S.auditBare(true); S.auditSky(null); S.render(s); const n2 = grab(); S.auditSky('#000000'); S.render(s); const a2 = grab(); S.auditSky('#ffffff'); S.render(s); const b2 = grab(); S.auditSky(null); S.auditBare(false); S.render(s);
      const r2 = TurnDetect.detect(n2, a2, b2, W, H, {}), same = (L, l) => L.some(q => { const da = Math.min(Math.abs(q.deg - l.deg), 180 - Math.abs(q.deg - l.deg)), an = l.deg * Math.PI / 180, dx = q.x - l.x, dy = q.y - l.y; return da <= SAME.deg && Math.abs(-dx * Math.sin(an) + dy * Math.cos(an)) <= SAME.off && Math.hypot(dx, dy) <= SAME.along * Math.max(l.len, q.len); });
      r.edges = r.edges.filter(l => same(r2.edges, l)); r.seams = r.seams.filter(l => same(r2.seams, l));
    }
    const se = stepEdges(pos); r.jags = r.jags.filter(q => !onStepEdge(q, se));
    if (r.jags.length) { const hs = heroSpan(); S.render(s); if (hs) r.jags = r.jags.filter(q => !onHero(q, hs)); }
    const fail = [], marks = [];
    if (r.edges.length) { fail.push(`地形和背景之間有硬邊 ${r.edges.length} 條（最長 ${Math.max(...r.edges.map(l => l.len))} 像素，在 ${r.edges[0].x},${r.edges[0].y}）`); for (const l of r.edges) marks.push(Object.assign({ k:'edge' }, l)); }
    if (r.seams.length) { fail.push(`地面露出背景的細縫 ${r.seams.length} 條（在 ${r.seams[0].x},${r.seams[0].y}，長 ${r.seams[0].len} 像素）`); for (const l of r.seams) marks.push(Object.assign({ k:'seam' }, l)); }
    if (r.alpha) { fail.push(`畫布透明 ${r.alpha} 像素`); marks.push({ k:'alpha' }); }
    if (r.jags.length) { fail.push(`地面明暗有直角鋸齒 ${r.jags.length} 處（最多 ${Math.max(...r.jags.map(q => q.steps))} 階，在 ${r.jags[0].x},${r.jags[0].y}）`); for (const q of r.jags) marks.push({ k:'jag', x:q.x, y:q.y, len:q.steps * 14 }); }
    fail.push(...g); marks.push(...gm);
    if (cov > 0.5) { fail.push(`登山客被擋在前面的樹叢、道具蓋住 ${Math.round(cov * 100)}%（擋在他前面的東西要變透明）`); marks.push({ k:'cov' }); }
    return { fail, marks, geo, fake };
  }
  // ── 重拍（2026-12-17 主人同意）：有問題的那一格，照原本的走法（先站到前一格的位置，再走到這一格）重拍 RETEST 次，數幾次被判到。只是多給資訊：原本那一次判到就算數，照樣擋發布 ──
  const RETEST = 120;
  async function retest(pos, prev, name, kinds) {
    let hit = 0, same = 0;
    for (let i = 0; i < RETEST; i++) {
      SXG.st.dist = prev; document.querySelector('#modal').classList.remove('on'); await sleep(350);
      const R = await shoot(pos, name, true); if (!R) continue;
      if (R.fail.length) { hit++; if (R.marks.some(m => kinds.has(m.k))) same++; }
    }
    return { n: RETEST, hit, same };
  }
  // ── 圖解（2026-12-17 主人同意）：實拍畫面畫上紅圈、紅圈放大、一句白話、重拍結果，存成 *_圖解.png ──
  const KIND = {
    edge:['地面邊緣硬邊', '地面像貼紙被剪掉，邊緣是一條又長又直的硬線，直接貼在天空或遠山前面。'],
    seam:['地面細縫', '地面中間裂開一條細縫，看得到後面的天空或遠山。'],
    alpha:['畫面透明', '畫面上有一塊什麼都沒畫到，是透明的。'],
    jag:['直角鋸齒', '地面亮暗的交界變成一格一格的樓梯形直角，像方塊疊出來的。'],
    road:['路面翻過去', '有一段路面的寬度變成零或負的，路面翻過去了。'],
    twist:['階梯踏面扭轉', '一階階梯的踏面（踩的那一面）扭成一條帶子。'],
    tilt:['階梯歪斜', '一階階梯歪得太斜，斜的程度比它本身還寬。'],
    riser:['階梯立面扭轉', '一階階梯的立面（直的那一面）扭成一條帶子。'],
    riserInv:['階梯立面顛倒', '一階階梯的立面上下顛倒了。'],
    joint:['路面接縫錯開', '前後兩段路面沒有對齊，接的地方錯開了。'],
    rseam:['路面細縫', '路面或階梯之間沒接好，有一條細縫。'],
    hole:['路面破洞', '路面中間破了一個洞。'],
    cov:['登山客被擋住', '登山客被擋在他前面的樹叢或道具蓋住一半以上。']
  };
  const WXN = { 'sunny/day':'晴天白天', 'sunny/night':'晴天夜晚', 'fog/day':'起霧', 'rain/day':'下雨' };
  const explainOf = marks => [...new Set(marks.map(m => m.k))].map(k => KIND[k][1]).join('');
  const ratioOf = (rt, fb) => {
    const p = Math.round(rt.hit / rt.n * 100), out = [`重拍 ${rt.n} 次：${rt.hit} 次被判到（${p}%），${rt.n - rt.hit} 次沒有`];
    out.push(rt.hit === rt.n ? '每次都判到：幾乎可以確定畫面真的有問題，要修好。' : rt.hit === 0 ? '重拍都沒有再判到：很可能是偶發的誤判（例如動畫剛好停在某個樣子）。' : '時有時無：可能是偶發的誤判，也可能是偶爾才出現的破圖，要看圖決定。');
    out.push(fb ? '這一格是「退回平面畫法」的結果：只記錄，不擋發布。' : '照規則：原本那一次判到就不能發布，這個比例只是給主人參考。');
    return out;
  };
  const loadImg = src => new Promise(r => { const im = new Image(); im.onload = () => r(im); im.src = src; });
  async function diagram(png, fake, row, marks, MM, fb) {
    const base = await loadImg(png), k = base.width / W;
    if (fake) { const c = document.createElement('canvas'); c.width = base.width; c.height = base.height; const g = c.getContext('2d'); g.drawImage(base, 0, 0); fakeStairs(g, k); base.src = c.toDataURL(); await new Promise(r => base.complete ? r() : (base.onload = r)); }
    const PAD = 36, CW = 546, OW = PAD * 3 + CW * 2, sc = CW / W, SH = Math.round(H * sc), FONT = '"Microsoft JhengHei","Noto Sans TC","PingFang TC",sans-serif';
    const pts = [];   // 同一種問題、離不到 24 像素的合成一個紅圈
    for (const m of marks) if (isFinite(m.x) && isFinite(m.y) && !pts.some(p => p.k === m.k && Math.hypot(p.x - m.x, p.y - m.y) < 24)) pts.push(m);
    const shown = pts.slice(0, 6);
    const rad = m => Math.max(16, (m.len || 0) / 2 + 8);
    const tmpc = document.createElement('canvas').getContext('2d');
    const wrap = (txt, px, bold, w) => { tmpc.font = `${bold ? 'bold ' : ''}${px}px ${FONT}`; const out = []; let cur = ''; for (const ch of txt) { if (tmpc.measureText(cur + ch).width > w && cur) { out.push(cur); cur = ch; } else cur += ch; } if (cur) out.push(cur); return out; };
    const offT = row.off < 0 ? `轉角前 ${-row.off} 公尺` : row.off === 0 ? '轉角上' : `轉角後 ${row.off} 公尺`;
    const title = `轉彎巡檢圖解：${MM.name || MM.id} ${row.corner} 公尺（${offT}，${WXN[row.wx] || row.wx}）`;
    const sub = (row.mode === '3d' ? '立體地面（玩家看到的畫法）' : fb ? '平面畫法（立體地面的山在沒有 WebGL 的手機上退回的畫法）' : '平面畫法') + (fake ? '　※ 測試用的假問題格子' : '');
    const kinds = [...new Set(marks.map(m => m.k))];
    const lines = [];   // [文字, 大小, 粗體, 顏色, 前面空多少]
    lines.push(['這一格被判到什麼', 30, true, '#2b2b2b', 10]);
    kinds.forEach(kk => { const nums = shown.map((m, i) => m.k === kk ? i + 1 : 0).filter(Boolean); wrap(`● ${KIND[kk][0]}${nums.length ? '（紅圈 ' + nums.join('、') + '）' : ''}：${KIND[kk][1]}`, 26, false, OW - PAD * 2).forEach((t, i) => lines.push([t, 26, false, '#2b2b2b', i ? 2 : 8])); });
    if (pts.length > shown.length) lines.push([`（還有 ${pts.length - shown.length} 處沒有畫紅圈）`, 22, false, '#6b6b6b', 6]);
    if (row.retest) ratioOf(row.retest, fb).forEach((t, i) => wrap(t, i ? 26 : 32, !i, OW - PAD * 2).forEach((u, j) => lines.push([u, i ? 26 : 32, !i, i === 0 ? '#c62828' : i === 2 ? '#6b6b6b' : '#2b2b2b', i === 0 && !j ? 26 : 6])));
    const tl = wrap(title, 34, true, OW - PAD * 2), top = 56 + tl.length * 44 + 80, textY = top + SH + 40;
    let OH = textY; for (const l of lines) OH += l[4] + l[1] * 1.45; OH = Math.round(OH + PAD);
    const c = document.createElement('canvas'); c.width = OW; c.height = OH; const g = c.getContext('2d');
    g.fillStyle = '#f3efe4'; g.fillRect(0, 0, OW, OH); g.textBaseline = 'alphabetic';
    const txt = (t, x, y, px, bold, col) => { g.font = `${bold ? 'bold ' : ''}${px}px ${FONT}`; g.fillStyle = col; g.fillText(t, x, y); };
    let ty = 56; tl.forEach(t => { txt(t, PAD, ty, 34, true, '#2b2b2b'); ty += 44; });
    txt(sub, PAD, ty + 4, 24, false, '#4b4b4b');
    txt('① 實拍畫面（紅圈＝被判到的地方）', PAD, top - 14, 26, true, '#2b2b2b');
    txt('② 紅圈放大', PAD * 2 + CW, top - 14, 26, true, '#2b2b2b');
    g.drawImage(base, PAD, top, CW, SH); g.strokeStyle = '#9b8b6b'; g.lineWidth = 2; g.strokeRect(PAD, top, CW, SH);
    const ring = (cx, cy, r, i, lw, tag) => { g.strokeStyle = '#e02020'; g.lineWidth = lw; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke(); if (!tag) return; const bx = cx + r * 0.72, by = cy - r * 0.72; g.fillStyle = '#e02020'; g.beginPath(); g.arc(bx, by, 15, 0, Math.PI * 2); g.fill(); g.font = `bold 20px ${FONT}`; g.fillStyle = '#fff'; g.textAlign = 'center'; g.fillText(String(i + 1), bx, by + 7); g.textAlign = 'left'; };
    shown.forEach((m, i) => ring(PAD + m.x * sc, top + m.y * sc, rad(m) * sc, i, 4, true));
    if (!shown.length) txt('（這種問題沒有固定位置，看下面的說明）', PAD * 2 + CW, top + 40, 24, false, '#6b6b6b');
    shown.slice(0, 2).forEach((m, i) => {   // 放大：紅圈附近（至少 90 像素見方）放大到 546 寬，像素放大不模糊化
      const side = Math.max(90, rad(m) * 2 + 24), sx = Math.max(0, Math.min(W - side, m.x - side / 2)), sy = Math.max(0, Math.min(H - side, m.y - side / 2)), y0 = top + i * (CW + 64), z = CW / side;
      g.imageSmoothingEnabled = false; g.drawImage(base, sx * k, sy * k, side * k, side * k, PAD * 2 + CW, y0, CW, CW); g.imageSmoothingEnabled = true;
      g.strokeStyle = '#9b8b6b'; g.lineWidth = 2; g.strokeRect(PAD * 2 + CW, y0, CW, CW);
      g.save(); g.beginPath(); g.rect(PAD * 2 + CW, y0, CW, CW); g.clip(); ring(PAD * 2 + CW + (m.x - sx) * z, y0 + (m.y - sy) * z, rad(m) * z, i, 5, false); g.restore();
      txt(`紅圈 ${i + 1}：${KIND[m.k][0]}`, PAD * 2 + CW, y0 + CW + 34, 24, false, '#2b2b2b');
    });
    let y = textY; for (const [t, px, bold, col, gap] of lines) { y += gap + px * 1.1; txt(t, PAD, y, px, bold, col); y += px * 0.35; }
    return c.toDataURL('image/png');
  }
  const res = [];
  const mts =SX.MOUNTAINS.filter(m => !only.length || only.includes(m.id));
  const WX = [['sunny', 'day'], ['sunny', 'night'], ['fog', 'day'], ['rain', 'day']];
  const hasGL = S.gl().ok;
  // 中斷再接上（2026-12-18 主人要求）：伺服器記著哪些轉角已經跑完（同一份程式、同樣的山），這裡直接跳過；只跑一半的轉角整個重拍。
  // 每個轉角用「山｜畫法｜天氣｜第幾個轉角」當名字；開始前先算總共幾格、之前跑完幾格回報給伺服器（印總格數和預計幾點跑完）
  let M = null;
  const DONE = new Set(await (await fetch('/__progress?' + TAG)).json());
  const modes = M => hasGL && S.g3d(M.id) ? [true, false] : [false];
  const csOf = M => { const cs = corners(M); if (!cs.length) cs.push({ m: Math.round(M.dist / 2), a: 0 }); cs.forEach((c, k) => c.k = k); return cs; };
  const lists = cs => WX.map((x, w) => w === 0 ? cs : cs.filter((c, k) => k % 3 === w - 1));   // 白天全部；夜晚、霧、雨各輪三分之一的轉角
  const bk = (M, gl, fb, w, c) => [M.id, gl ? '3d' : fb ? 'fb' : '2d', WX[w].join('/'), c.k].join('|');
  { let total = 0, skip = 0; for (const M of mts) for (const gl of modes(M)) { const fb = gl === false && hasGL && S.g3d(M.id); lists(csOf(M)).forEach((list, w) => list.forEach(c => { total += 4; if (DONE.has(bk(M, gl, fb, w, c))) skip += 4; })); } await post('/__plan', { total, skip }); }
  for (M of mts) for (const gl of modes(M)) {
    const fb = gl === false && hasGL && S.g3d(M.id);   // 用立體地面的山退回 Canvas 2D 的那一輪
    const cs = csOf(M), LS = lists(cs);
    if (LS.every((list, w) => list.every(c => DONE.has(bk(M, gl, fb, w, c))))) continue;   // 這座山這種畫法上次全部跑完了
    S.gl(gl);
    SXG.startClimb(M.id, true);
    while (!(SXG.st && SXG.M && SXG.M.id === M.id)) await sleep(200);   // 這座山的登山畫面圖解開好、真的換到這座山才開始（美術圖沒快取時小山讀取畫面要等比較久，固定等幾秒會碰到 SXG.st 還是空的）
    await sleep(2500); document.querySelector('#modal').classList.remove('on');
    for (let w = 0; w < WX.length; w++) {
      const list = LS[w].filter(c => !DONE.has(bk(M, gl, fb, w, c)));   // 上次跑完的轉角不重拍
      if (!list.length) continue;
      SXG.wx(WX[w][0], WX[w][1]); SXG.st.dist = Math.max(5, list[0].m - 15); await sleep(3500);   // 換天氣：等顏色轉完
      let prev = SXG.st.dist;   // 前一格站的位置（重拍時照原本的走法，先站到這裡再走過去）
      for (const c of list) { const blk = bk(M, gl, fb, w, c); for (const off of [-15, 0, 5, 15]) {
        const pos = Math.max(5, Math.min(M.dist - 5, c.m + off));
        const name = `${M.id}_${c.m}_${off >= 0 ? '+' : ''}${off}_${WX[w].join('-')}${gl ? '_3d' : fb ? '_fb' : ''}`;
        const R = await shoot(pos, name); if (!R) continue;
        const { fail, marks, geo } = R;
        const row = { id: M.id, corner: c.m, turn: c.a, off, wx: WX[w].join('/'), mode: gl ? '3d' : '2d', steps: (geo || []).filter(x => x.t === 1).length, fail, blk };
        if (fb) row.fallback = true;
        if (fail.length) {
          row.shot = name + '.png'; const png = cv.toDataURL('image/png');
          { const q = S.quality(), a = SX.art.stats(); row.env = { lvl:q.lvl, dpr:q.dpr, px:cv.width + 'x' + cv.height, artWait:a.wait, artFailed:a.failed, artLive:a.live }; }   // 只記下當時的狀況（畫質等級、畫面解析度、還沒解開和讀不到的圖各幾張），不影響判定
          row.explain = explainOf(marks);
          row.retest = await retest(pos, prev, name, new Set(marks.map(m => m.k)));
          row.diagram = name + '_圖解.png';
          await post('/__shot?f=' + encodeURIComponent(row.shot), png);
          await post('/__shot?f=' + encodeURIComponent(row.diagram), await diagram(png, R.fake, row, marks, M, fb));
        }
        res.push(row); await post('/__r', row);
        prev = pos;
      }
      await post('/__blk', { k: blk }); }   // 這個轉角四格都交了：記成跑完
    }
  }
  await post('/__done', { frames: res.length, fails: res.filter(r => r.fail.length).length });
  document.title = 'turnaudit done';
})();
