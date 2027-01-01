// 山行小日子：Gemini 美術素材載入
// art/manifest.json 由 art/process.ps1 自動產生，列出已處理好的圖（例如 "tree_pine.png"）。
// 畫面程式用 SX.art.get('名字') 拿圖；圖還沒到就回 null，畫面照舊用程式畫。
// 去背的圖會自動裁掉四周透明處；多格連續動作（走路、爬階梯、小跳）照下面 SHEETS 表切格並對齊腳底。
(function(){
'use strict';
const SX = window.SX = window.SX || {};
const A = SX.art = {};
let loaded = false;
// 多格動作圖怎麼切：名字符合哪一條就切成 欄 × 列 格（由左到右、上排再下排）。新的動作圖只改這張表
// air：有跳起來的格子（hiker_hop4）：每格保留離地的高度、不把腳底拉到同一條線；畫的高度以最後一格（站直）為準
// order：Gemini 畫的格子順序不對（左右腳沒輪流）時，播放順序照這串（0 起算的原圖格號；~i 是第 i 格左右鏡射）
// hiker_walk16 原圖左右腳不平均（左腳在前只有 4 格、右腳在前 12 格）：量了每格兩腳的前後差，挑出「左腳在前 → 右腳跨到最前」的 8 格照順序排，
// 後半步用同樣 8 格左右鏡射（~i 表示第 i 格鏡射）。原圖沒有兩腳並排那一格，換腳時會跳一下：要畫一張只有「一步」8 格、含兩腳並排的圖才會順
const WALK16 = [0, 5, 1, 2, 4, 6, 7, 3, ~0, ~5, ~1, ~2, ~4, ~6, ~7, ~3];
// hiker_stairs16：原圖後半（右腳那步）第 11、13 格抬的其實是左腳，播起來像小碎步。只用前半「左腳上一階」8 格，右腳那步整組鏡射；
// 第 8 格（站齊）挪到最前面，第 7 格（左腳踩穩）落在第 8、16 拍，對齊爬階梯節奏（八格圖是第 4、8 格踩上去）
const STAIRS16 = [7, 0, 1, 2, 3, 4, 5, 6, ~7, ~0, ~1, ~2, ~3, ~4, ~5, ~6];
// hiker_stairs10：左腳上一階 5 格＋右腳上一階 5 格（腳往前伸、踩上上一階、身體前傾、撐到一半、快撐直），照原順序。圖是 art/stairs10.js 拼的；播哪一格看 trail.js 的 stairs10Frame
// hiker_step8：Gemini 只畫「右腳跨一步」8 格，後半步（左腳）整組左右鏡射：兩步一模一樣，換腳有兩腳並排那一格，不會小碎步
const STEP8 = [0, 1, 2, 3, 4, 5, 6, 7, ~0, ~1, ~2, ~3, ~4, ~5, ~6, ~7];
// hiker_tired_step8：第 8 格幾乎就是第 1 格左右對調，照 STEP8 接會有兩格一樣（頓一下），所以每半步只用前 7 格、共 14 格
const TIRED14 = [0, 1, 2, 3, 4, 5, 6, ~0, ~1, ~2, ~3, ~4, ~5, ~6];
// 寵物走路、藍鵲飛行的播放順序（量過每格後挑的，見 INCIDENTS 2026-11-23 寵物新圖）
// 柴犬、黑熊：Gemini 其實畫了「右腳一步＋左腳一步」整個循環（第 6、7、8 格≈第 3、2、1 格鏡射），照原順序播；像登山客那樣鏡射接成 16 格會變成倒著走
// 石虎：尾巴第 3、5、6 格在左、其他在右，照原順序尾巴一直左右閃；改成右腳抬高（1、2、3）→ 放下（5、6）→ 兩腳並排（4）→ 左腳（7、8），尾巴一輪只換邊兩次
// 藍鵲：兩列六格是一整輪拍翅（第 4、10 格、第 5、9 格是同一個姿勢：翅膀往下、再往上經過），照原順序、不鏡射；翅膀往上時身體低一點，保留不拉齊
const PET_ORDER = {
  shiba:[0, 1, 2, 3, 4, 5, 6, 7],
  bear:[0, 1, 2, 3, 4, 5, 6, 7],
  leopardcat:[0, 1, 2, 4, 5, 3, 6, 7],
  redgirl:[0, 1, 2, 3, 5, 6, 7, 4],   // 紅衣小女孩：第 4、5 格都是雙腳併攏，第 5 格挪到最後（左右兩步各一格併攏，走起來不頓）
  magpie:[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
};
const SHEETS = [
  [/_(walk|stairs)8$/, 4, 2],     // hiker_walk8、hiker_stairs8、hiker_tired_walk8、hiker_turn_walk8、hiker_front_walk8、hiker_side_walk8，和各自的雨衣版
  [/_walk$/, 4, 1],               // hiker_walk、hiker_rain_walk、pet_<id>_walk、pet_<id>_rain_walk
  [/_hop4$/, 4, 1, { air:true }],
  [/_jump4$/, 4, 1, { air:true }], // hiker_front_jump4、hiker_side_jump4：廣場面向鏡頭、往旁邊的跳一下 // hiker_hop4：蹲 → 跳起來 → 落地 → 站直
  [/_walk16$/, 8, 2, { order:WALK16 }],  // hiker_walk16、hiker_rain_walk16（兩張姿勢相同）
  [/_tired_step8$/, 8, 1, { order:TIRED14 }],   // hiker_tired_step8、hiker_rain_tired_step8（要排在 _step8 前面）
  // 寵物（要排在 _step8 前面）：PET_ORDER 是每隻的播放順序；air：Gemini 畫的頭頂每格同一高度、腳照遠近上下，身體固定不拉齊腳底（拉齊的話整隻每格上下跳）
  // wide：格子放不下「以身體置中」的寬度時（石虎尾巴一下左一下右），只裁掉格子外面、畫的時候照身體位置放，不把這格往旁邊推
  [/^pet_shiba(_rain)?_step8$/, 8, 1, { order:PET_ORDER.shiba, air:true, wide:true }],
  [/^pet_bear(_rain)?_step8$/, 8, 1, { order:PET_ORDER.bear, air:true, wide:true }],
  [/^pet_leopardcat(_rain)?_step8$/, 8, 1, { order:PET_ORDER.leopardcat, air:true, wide:true }],
  [/^pet_redgirl_step8$/, 8, 1, { order:PET_ORDER.redgirl, air:true, wide:true }],   // 紅衣小女孩
  [/^pet_magpie(_rain)?_fly12$/, 6, 2, { order:PET_ORDER.magpie, air:true, wide:true }],
  [/_step8$/, 8, 1, { order:STEP8 }],    // hiker_step8、hiker_rain_step8
  [/_stairs10$/, 10, 1], // hiker_stairs10（雨衣版還沒畫：下雨天照舊用 hiker_rain_stairs16）
  [/_stairs16$/, 8, 2, { order:STAIRS16 }], // hiker_stairs16、hiker_rain_stairs16（兩張姿勢相同）
  [/_turn16$/, 8, 2]   // hiker_turn16、hiker_rain_turn16：斜後方往右前方走，16 格就是完整的左右兩步，照原順序播（左彎整張鏡射）
];
const POSE = /^hiker_/;
// STRAY：Gemini 畫的格子太擠，隔壁那格的手、登山杖越過格線伸進這格（hiker_turn16 第 3～7、10～15 格的左邊緣），切格時會跟著這格一起畫出來，
// 登山客轉彎時旁邊浮著一截手（主人 2026-12-23 同意「清掉」）。符合的圖在量格子時把這種碎片擦掉（原圖不動）
const STRAY = /_turn16$/;
// STRAY_BOX：小跳、跳一下（hop4、jump4）也有隔壁格的登山杖伸進第 2、3 格。只擦掉畫出來的碎片，格子外框、大小、位置照擦之前量（主控 2026-12-23：左右一個像素都不能移）
const STRAY_BOX = /_(hop4|jump4)$/;
// 每格找不透明的相連團（8 方向）：最大那團是人；碰到格子邊、又比人的 1/10 小的團是隔壁漏進來的，清掉。
// 本來就跟身體分開、但沒碰到格線的小東西（杖尖、甩出去的水滴）不動。d 會被改（擦掉的 alpha 歸零），回傳擦掉的橫條 [x, y, 長度]
function stray(d, W, H, cols, rows){
  const cw = Math.floor(W / cols), ch = Math.floor(H / rows), runs = [], lab = new Int32Array(cw * ch), q = new Int32Array(cw * ch);
  for (let i = 0; i < cols * rows; i++) {
    const x0 = (i % cols) * cw, y0 = Math.floor(i / cols) * ch, cs = []; let qt = 0; lab.fill(0);
    for (let p = 0; p < cw * ch; p++) {
      if (lab[p] || !d[((y0 + (p / cw | 0)) * W + x0 + p % cw) * 4 + 3]) continue;
      const s0 = qt; let qh = qt, edge = false; q[qt++] = p; lab[p] = cs.length + 1;
      while (qh < qt) { const s = q[qh++], x = s % cw, y = (s - x) / cw; if (x === 0 || y === 0 || x === cw - 1 || y === ch - 1) edge = true;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= cw || Y >= ch) continue; const t = Y * cw + X; if (!lab[t] && d[((y0 + Y) * W + x0 + X) * 4 + 3]) { lab[t] = cs.length + 1; q[qt++] = t; } } }
      cs.push({ a:s0, b:qt, edge });
    }
    if (cs.length < 2) continue;
    const big = cs.reduce((m, c) => c.b - c.a > m.b - m.a ? c : m);
    for (const c of cs) { if (c === big || !c.edge || (c.b - c.a) * 10 >= big.b - big.a) continue;
      for (let k = c.a; k < c.b; k++) { const x = q[k] % cw, y = (q[k] - x) / cw; d[((y0 + y) * W + x0 + x) * 4 + 3] = 0; runs.push([x0 + x, y0 + y, 1]); } }
  }
  runs.sort((a, b) => a[1] - b[1] || a[0] - b[0]); const out = [];
  for (const r of runs) { const l = out[out.length - 1]; if (l && l[1] === r[1] && l[0] + l[2] === r[0]) l[2]++; else out.push(r); }
  return out;
}
// 把擦掉的橫條在畫布上擦掉（destination-out，只擦不改顏色）
function erase(g, runs){ g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000'; for (const r of runs) g.fillRect(r[0], r[1], r[2], 1); g.globalCompositeOperation = 'source-over'; }   // 登山客的圖：單張動作也用上半身置中（見 prep）
function sheetOf(id){ for (let i = 0; i < SHEETS.length; i++) if (SHEETS[i][0].test(id)) return SHEETS[i]; return null; }

// 掃描不透明範圍（alpha > 24）：d 是整張圖（寬 W）的像素，掃 (x0, y0) 起 w×h 這一塊（直接用去背時讀出來的像素，不再讀一次畫布）
function bounds(d, W, x0, y0, w, h){
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) { const row = ((y0 + y) * W + x0) * 4 + 3; for (let x = 0; x < w; x++) {
    if (d[row + x * 4] > 24) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  } }
  return maxX < 0 ? null : { x:x0 + minX, y:y0 + minY, w:maxX - minX + 1, h:maxY - minY + 1 };
}
// 處理完的圖轉成 ImageBitmap 再拿去畫，處理用的畫布馬上釋放：
// 去背用的「常常讀像素」畫布放在 CPU 記憶體，直接拿來畫的話，每格都要把整張圖重新傳給顯示晶片（登山客、地圖每格都在畫）
// 不支援 createImageBitmap 的舊瀏覽器照舊用畫布
function toBitmap(c){
  if (typeof createImageBitmap !== 'function') return Promise.resolve(c);
  return createImageBitmap(c).then(b => { c.width = c.height = 0; return b; }, () => c);
}
const isBitmap = x => typeof ImageBitmap !== 'undefined' && x instanceof ImageBitmap;
// 鏡射補光圖存成 PNG（無損：下次開遊戲解開來跟這次做的一模一樣）
const pngOf = c => new Promise(res => { try { c.toBlob(b => res(b || null), 'image/png'); } catch (e) { res(null); } });
// 量一張圖：每一格的範圍、腳底和身體對齊，要鏡射畫的再做一份補光圖（relit）。
// 只在這張圖第一次載入（或圖換了、這裡的算法改了）時做，結果存起來（見下面「存起來」），之後開遊戲直接用、不再讀像素。
// img：解開的圖（ImageBitmap；不支援的舊瀏覽器是 <img>）。回傳 { img, imgM?, w, h, frames, opaque, hk?, relitPng? }
function prep(name, img){
  const opaque = /\.jpg$/i.test(name.file), bmp = isBitmap(img);
  const c = document.createElement('canvas'); c.width = img.naturalWidth || img.width; c.height = img.naturalHeight || img.height;
  if (opaque) { const e = { img:c, w:c.width, h:c.height, frames:[{ x:0, y:0, w:c.width, h:c.height }], opaque }; if (bmp) { e.img = img; c.width = c.height = 0; return Promise.resolve(e); } c.getContext('2d').drawImage(img, 0, 0); return toBitmap(c).then(b => { e.img = b; return e; }); }
  const g = c.getContext('2d', { willReadFrequently:true }); g.drawImage(img, 0, 0);
  const e = { img:c, w:c.width, h:c.height, frames:[], opaque };
  // 洋紅底在轉檔時（art/despill.js）就清乾淨了，這裡只讀像素來找每格的範圍
  const px = g.getImageData(0, 0, c.width, c.height).data;
  const sh = sheetOf(name.id), cols = sh ? sh[1] : 1, rows = sh ? sh[2] : 1, n = cols * rows, air = !!(sh && sh[3] && sh[3].air);
  if (STRAY.test(name.id) || STRAY_BOX.test(name.id)) { const er = stray(STRAY_BOX.test(name.id) ? px.slice() : px, c.width, c.height, cols, rows); if (er.length) { erase(g, er); e.er = er; } }   // 隔壁漏進來的碎片：先擦掉再量格子
  const cw = Math.floor(c.width / cols), ch = Math.floor(c.height / rows), fr = [];
  for (let i = 0; i < n; i++) { const x0 = (i % cols) * cw, y0 = Math.floor(i / cols) * ch; fr.push(bounds(px, c.width, x0, y0, cw, ch) || { x:x0, y:y0, w:cw, h:ch }); }
  // 多格動作：每格用同樣的寬高，腳底對齊；左右用「身體（上半身那一段）的重心」對齊，不用整格外框的中心：
  // 外框會跟著登山杖、跨出去的腳變寬變窄，用外框置中的話身體每格左右跳
  // 登山客的單張動作（喘氣、喝水、看風景…）也用身體置中：跟走路圖互換時人不會往旁邊跳（外框被往旁邊伸的登山杖拉偏）
  if (n > 1 || POSE.test(name.id)) {
    const cxs = fr.map(f => torsoX(px, c.width, f));
    // air：地面線取所有格裡腳最低的那個（跳起來那格腳下留空），每格從同一條地面線往上切同樣高度
    const y0s = fr.map((f, i) => Math.floor(i / cols) * ch), gl = air ? Math.max.apply(null, fr.map((f, i) => f.y + f.h - y0s[i])) : 0;
    const bys = fr.map((f, i) => air ? y0s[i] + gl : f.y + f.h), stand = fr[n - 1].h;
    const W = Math.max.apply(null, fr.map((f, i) => Math.ceil(2 * Math.max(cxs[i] - f.x, f.x + f.w - cxs[i])))), H = Math.max.apply(null, fr.map((f, i) => bys[i] - f.y));
    const wide = !!(sh && sh[3] && sh[3].wide);
    fr.forEach((f, i) => {
      const x0 = (i % cols) * cw, w = Math.min(W, cw), by = bys[i];
      if (wide) { const l = Math.max(x0, Math.round(cxs[i] - W / 2)); f.w = Math.min(x0 + cw, Math.round(cxs[i] + W / 2)) - l; f.x = l; f.cx = cxs[i]; }   // f.cx：身體在原圖的位置（put 照這個對齊）
      else { f.x = Math.round(clampN(cxs[i] - w / 2, x0, x0 + cw - w)); f.w = w; }
      f.y = Math.max(y0s[i], by - H); f.h = by - f.y;
    });
    if (air) e.hk = fr[0].h / stand;   // 畫的時候給的高度是「人站直多高」：整格要再放大這麼多倍（多出來的是跳起來的空間）
  }
  e.frames = sh && sh[3] && sh[3].order ? sh[3].order.map(i => i < 0 ? Object.assign({}, fr[~i], { mx:true }) : fr[i]) : fr;
  const m = RELIT.test(name.id) ? relit(c, px, c.width, c.height, fr) : null;
  const mb = m ? pngOf(m).then(p => { e.relitPng = p; return toBitmap(m); }) : null;
  const b0 = bmp && !e.er ? (c.width = c.height = 0, img) : toBitmap(c);   // 有擦過的要用擦過的畫布   // 已經是 ImageBitmap：直接用（量完的畫布馬上釋放）
  return Promise.all([b0, mb]).then(([b, bm]) => { e.img = b; if (bm) e.imgM = bm; return e; });
}
// 鏡射畫的時候光要照樣從右上來：Gemini 的人物、寵物光都從右上照，背影右半邊比左半邊亮（約一成，階梯圖約三成）。
// 走路的左腳那步是右腳那步左右鏡射（STEP8、PET_ORDER 的 ~i），直接鏡射亮面就跑到左邊，每一步亮面左右換一次（晚上沒有輪廓光時最明顯）。
// 這裡先做一份「左右鏡射時用」的圖：每一格量身體（外框 15%～65% 高）左右兩半的平均亮度 Lo、Ro，每個像素乘上左右平滑變的倍數 k = c·e^(g·t)
// （t：中線 0、最右 1、最左 −1），g、c 用這一格每一直行的亮度直接解：鏡射畫出來左半平均＝Lo、右半平均＝Ro（左右亮暗、整格亮度都跟原本那格一樣）
// 2026-11-24 晚上爬階梯還是一步左一步右亮：以前變亮那邊是「相加一層灰」（照整格平均估），連墨線、暗處都加亮，
// 階梯圖左右差大，鏡射格整格亮約 6%、右半又多亮約一成。現在是真的「乘倍數」：變暗疊一層黑（source-atop，透明度不動）、變亮把原圖再加一次（lighter）
// 寵物大頭照只在網頁上顯示、不會鏡射畫，不做（2026-11-24 iPhone 記憶體：這份鏡射圖每張都多佔一倍）。廣場的動作會鏡射畫，照樣做（光線才不會跟著人翻過來）
const RELIT = /^(hiker|pet)_(?!.*_face$)/, RELIT_S = 16;   // RELIT_S：左右漸層分幾段
function relit(c, px, Wd, Hd, fr){
  const m = document.createElement('canvas'); m.width = Wd; m.height = Hd; const g = m.getContext('2d'); g.drawImage(c, 0, 0);
  const t = document.createElement('canvas'), seen = {}, blk = v => 'rgba(0,0,0,' + Math.max(0, Math.min(1, v)).toFixed(4) + ')';
  for (const f of fr) {
    const key = f.x + ',' + f.y; if (seen[key]) continue; seen[key] = 1;
    const ctr = f.cx == null ? f.x + f.w / 2 : f.cx, half = Math.max(1, Math.max(ctr - f.x, f.x + f.w - ctr)), tOf = x => Math.max(-1, Math.min(1, (x - ctr) / half));
    const col = new Float64Array(f.w), semi = new Float64Array(f.w);   // 每一直行身體那段的亮度和（semi：半透明的邊，變亮那邊加不上去）
    let L = 0, nl = 0, Rr = 0, nr = 0;
    for (let y = Math.round(f.y + f.h * 0.15), ye = Math.round(f.y + f.h * 0.65); y < ye; y++) for (let x = f.x; x < f.x + f.w; x++) {
      const i = (y * Wd + x) * 4; if (px[i + 3] < 160) continue; const v = px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11;
      (px[i + 3] < 255 ? semi : col)[x - f.x] += v; if (x < ctr) { L += v; nl++; } else { Rr += v; nr++; }
    }
    if (nl < 20 || nr < 20 || !L || !Rr) continue;
    const Lo = L / nl, Ro = Rr / nr, want = Lo / Ro;   // 這張圖（鏡射前）右半要變成 Lo、左半變成 Ro
    const sum = (gg, right, sm) => { let a = 0; for (let x = 0; x < f.w; x++) if ((f.x + x < ctr) !== right) { const k = Math.exp(gg * tOf(f.x + x + 0.5)); a += col[x] * k + semi[x] * (sm ? Math.min(1, k) : k); } return a; };   // sm：照半透明的邊加不上去算（算整格亮度 c 用）
    let lo = -2, hi = 2;   // 右半／左半 隨 g 變大而變大：二分法找 g
    for (let it = 0; it < 30; it++) { const md = (lo + hi) / 2; if ((sum(md, true) / nr) / (sum(md, false) / nl) < want) lo = md; else hi = md; }
    const gg = (lo + hi) / 2, k0 = (Lo * nr / sum(gg, true, 1) + Ro * nl / sum(gg, false, 1)) / 2;
    if (Math.abs(gg) < 0.005) continue;
    t.width = f.w; t.height = f.h; const tg = t.getContext('2d');
    const dk = g.createLinearGradient(f.x, 0, f.x + f.w, 0), up = tg.createLinearGradient(0, 0, f.w, 0);
    for (let s = 0; s <= RELIT_S; s++) { const k = k0 * Math.exp(gg * tOf(f.x + f.w * s / RELIT_S)); dk.addColorStop(s / RELIT_S, blk(1 - k)); up.addColorStop(s / RELIT_S, blk(k - 1)); }
    g.globalCompositeOperation = 'source-atop'; g.fillStyle = dk; g.fillRect(f.x, f.y, f.w, f.h);   // 變暗：顏色 × k
    tg.drawImage(c, f.x, f.y, f.w, f.h, 0, 0, f.w, f.h); tg.globalCompositeOperation = 'destination-in'; tg.fillStyle = up; tg.fillRect(0, 0, f.w, f.h);
    g.globalCompositeOperation = 'lighter'; g.drawImage(t, f.x, f.y);   // 變亮：原圖 ×(k − 1) 再加上去＝顏色 × k
  }
  g.globalCompositeOperation = 'source-over'; t.width = t.height = 0;
  return m;
}
// 一格裡身體的左右重心：只看外框高度 20%～55% 那一段（頭到腰，不含腳和登山杖尖），用不透明度加權
function torsoX(d, Wd, f){
  let s = 0, m = 0;
  for (let y = Math.round(f.y + f.h * 0.2), ye = Math.round(f.y + f.h * 0.55); y < ye; y++) for (let x = f.x; x < f.x + f.w; x++) { const a = d[(y * Wd + x) * 4 + 3]; if (a > 24) { s += a; m += a * x; } }
  return s ? m / s : f.x + f.w / 2;
}
function clampN(v, a, b){ return b < a ? a : Math.max(a, Math.min(b, v)); }
// 動畫調整台（美術總覽頁的桌面程式）存的調整表 art/adjust.json：{ anim:{ 圖名:{ seq:[{ i, mx, ox, oy, box, n }] } } }
// seq：新的播放順序，每一格用「自動量好的第 i 格」；mx：這一格要不要左右鏡射（省略＝照原本）；ox、oy：畫的時候往右、往下移幾個原圖像素；
// box：[x, y, w, h] 手動改的切格範圍（原圖像素）；n：這一格連播幾拍（停久一點）。沒調整的圖照舊自動量的結果。
// 格數寫死在登山畫面程式裡的（爬階梯 10 格、小跳 4 格）只能換格子、不能改格數，格數對不上就整組不套用
const ADJ_FIXED = /_(stairs10|hop4|jump4)$/;
function applyAdj(id, fr, a){
  if (!a || !Array.isArray(a.seq) || !a.seq.length) return fr;
  const out = [];
  for (const s of a.seq) {
    const b = s && fr[s.i]; if (!b) continue;
    const f = Object.assign({}, b);
    if (s.mx === true) f.mx = true; else if (s.mx === false) delete f.mx;
    if (Array.isArray(s.box) && s.box.length === 4 && s.box[2] > 0 && s.box[3] > 0) { f.x = Math.round(s.box[0]); f.y = Math.round(s.box[1]); f.w = Math.round(s.box[2]); f.h = Math.round(s.box[3]); if (f.cx != null) f.cx = clampN(f.cx, f.x, f.x + f.w); }
    if (+s.ox) f.ox = +s.ox; if (+s.oy) f.oy = +s.oy;
    for (let k = Math.max(1, Math.min(8, s.n | 0 || 1)); k > 0; k--) out.push(f);
  }
  if (!out.length || (ADJ_FIXED.test(id) && out.length !== fr.length)) return fr;
  return out;
}

// 解開的圖（e.live）才拿得到；離開畫面一分鐘後放掉的圖拿不到（跟還沒載到一樣），回到那個畫面前會先解開（js/game.js 的 go）
A.prepTest = prep;   // 測試用（tools/check.js 的「每格只有一個人」）：照遊戲量格子的流程跑一張圖
A.get = function(id){ const e = lib[id]; return e && e.live ? e : null; };
// 給 HTML 用的圖片網址（背包、寵物選擇等）；沒有這張圖回 null
// 去背圖用「裁掉透明邊」的版本，不然格子裡的圖會很小。js/artgroups.js 的 HTML 那些圖第一次做好就存起來（見「存起來」），
// 之後開遊戲直接讀，不用為了一個小圖示把整張圖解開；其他的圖第一次用到才做
const urls = {}, trimmed = {};
// 先做好的裁邊小圖（art/t/，tools/thumbs.js 用這支程式的 A.url 在電腦上做好存檔，跟遊戲裡做出來的同一張）：
// 第一次開遊戲不用為了做小圖把幾十張圖解開（手機上約省 6 秒），<img> 要顯示時才下載。
// art/t/thumbs.json 記每張小圖是照哪一版原圖（manifest 的 v）做的；對不上（原圖換了還沒重做）就照舊在遊戲裡做。網址加 ?nothumb=1 不用（tools/thumbs.js 做圖時用）
let thumbs = {};
let adj = {};   // 動畫調整台的調整表（art/adjust.json，見 applyAdj）
A.adjust = function(){ return adj; };
// 小圖是第 0 格裁出來的（A.crop 只看那一格用原本第幾格、切格範圍），所以小圖的版本＝原圖版本＋調整表裡第 0 格的這兩樣；
// 主人在動畫調整台改了第 0 格，先做好的小圖、存起來的小圖都對不上，就照新的格子重做
const iconV = id => { const a = adj.anim && adj.anim[id], q = a && Array.isArray(a.seq) && a.seq[0], v = items[id].v;
  if (!q || (q.i === 0 && !Array.isArray(q.box))) return v;
  let h = 0x811c9dc5; for (const ch of JSON.stringify([q.i, q.box || null])) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return v + '~' + h.toString(36); };
A.iconV = id => items[id] ? iconV(id) : null;
const thumbOk = id => !!(items[id] && thumbs[id] && thumbs[id] === iconV(id));
const thumbUrl = id => 'art/t/' + id + '.webp?v=' + iconV(id);
const OUT = (() => { try { const c = document.createElement('canvas'); c.width = c.height = 1; return c.toDataURL('image/webp').startsWith('data:image/webp') ? 'image/webp' : 'image/png'; } catch (e) { return 'image/png'; } })();
A.fileUrl = id => lib[id] && lib[id].live ? null : urls[id] || null;   // 還沒解開的圖的網址（js/hero3d.js 提早下載用）
A.url = function(id){
  const e = lib[id]; if (!urls[id]) return null;
  if (e && e.lazy) return urls[id];
  if (thumbOk(id)) return thumbUrl(id);
  if (trimmed[id]) return trimmed[id];
  if (!e || !e.live) return null;
  if (e.opaque) return urls[id];
  const c = A.crop(id, 0); trimmed[id] = c.toDataURL(OUT, 0.9); c.width = c.height = 0;   // 暫用的畫布馬上釋放
  return trimmed[id];
};
// 整張的 jpg（不用去背、不用裁邊）：檔案網址和 manifest 記的資料（地圖的投影 fit），不用解開、不在那個畫面也拿得到，<img> 自己載
// 「我的分享地圖」（js/social.js）在山友大廳畫台灣地圖用；沒有這張圖回 null
A.file = function(id){ const it = items[id]; return it && /\.jpg$/i.test(it.file) ? urls[id] : null; };
A.fit = function(id){ const it = items[id]; return (it && it.fit) || null; };
// 有圖就回 <img>，沒有就回 fallback（原本程式畫的 SVG）
A.img = function(id, fallback, cls){ const u = A.url(id); return u ? `<img class="${cls || 'artImg'}" src="${u}" alt="" draggable="false">` : fallback; };
A.has = function(id){ return !!items[id]; };
A.ready = function(){ return loaded; };
// 圖到了之後通知畫面重建（例如步道的樹、石頭貼圖）
// screen 省略：開遊戲的圖處理完時叫一次；給 'map'／'lobby'／'climb'：那個畫面的圖第一次解開好時叫一次（之後再解開不會再叫）
const listeners = [], firstDone = {};
function callL(L){ try { L.fn(); } catch (e) {} }
A.onLoad = function(fn, screen){ const L = { fn, s:screen || null }; listeners.push(L); if (screen ? firstDone[screen] : loaded) callL(L); };
function screenDone(s){ if (firstDone[s]) return; firstDone[s] = true; listeners.filter(L => L.s === s).forEach(callL); }
// 開場讀取畫面用：whenReady 在開遊戲要的圖處理完（或沒有圖、清單讀不到）時呼叫一次；onProgress(已完成, 總數)
const readyFns = [], progFns = []; let prog = [0, 0];
A.whenReady = function(fn){ if (loaded) fn(); else readyFns.push(fn); };
A.onProgress = function(fn){ progFns.push(fn); fn(prog[0], prog[1]); };
function setProg(d, t){ prog = [d, t]; progFns.forEach(fn => { try { fn(d, t); } catch (e) {} }); }
function finish(){ loaded = true; readyFns.splice(0).forEach(fn => { try { fn(); } catch (e) {} }); }
// 套了濾鏡（例如換衣服色調的 hue-rotate）的整張圖：第一次用到才做一張存起來
// 每次畫都在畫布上設 ctx.filter 在手機上非常慢（整塊畫面都要多算一次）
function filtered(e, fl){
  const fx = e.fx || (e.fx = {});
  if (!fx[fl]) { const c = document.createElement('canvas'); c.width = e.img.width; c.height = e.img.height; const g = c.getContext('2d'); g.filter = fl; g.drawImage(e.img, 0, 0); fx[fl] = c; }
  return fx[fl];
}
// 給別的畫面用：某張圖套了濾鏡的版本（例如地圖上還不能爬的山路標褪色）；沒有這張圖回 null
A.filtered = function(id, fl){ const e = A.get(id); return e ? filtered(e, fl) : null; };
// 把某一格畫到 ctx：(cx, by) 是腳底中心，h 是要畫的高度（像素）；fl：要套的濾鏡（可省略）
function frameOf(e, i){ return e.frames[((i % e.frames.length) + e.frames.length) % e.frames.length]; }
// 畫一格（drawFrame、drawOver 共用，位置、大小、鏡射只算在這裡）：來源圖 img 是「原圖的 k 倍大、往下偏 oy」的同樣排法；
// u0～u1、v0～v1：只畫這一格的一小塊（0～1，以沒鏡射的這一格來算）
function put(ctx, e, f, img, oy, k, cx, by, h, flip, u0, v0, u1, v1){
  h *= e.hk || 1; const w = h * f.w / f.h, c0 = f.cx == null ? w / 2 : (f.cx - f.x) * h / f.h;   // c0：(cx, by) 對到這一格的哪裡（沒有 f.cx 就是正中間）
  const sx = (f.x + f.w * u0) * k, sy = oy + (f.y + f.h * v0) * k, sw = f.w * (u1 - u0) * k, sh = f.h * (v1 - v0) * k;
  const dx = -c0 + w * u0 + (f.ox || 0) * h / f.h, dy = by - h + h * v0 + (f.oy || 0) * h / f.h, dw = w * (u1 - u0), dh = h * (v1 - v0);   // f.ox、f.oy：動畫調整台移的位置（原圖像素，見 applyAdj）
  if (flip) { ctx.save(); ctx.translate(cx, 0); ctx.scale(-1, 1); ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh); ctx.restore(); }
  else ctx.drawImage(img, sx, sy, sw, sh, cx + dx, dy, dw, dh);
}
A.drawFrame = function(ctx, id, i, cx, by, h, flip, fl){
  const e = A.get(id); if (!e) return false;
  const f = frameOf(e, i), mir = f.mx ? !flip : flip, img = fl ? filtered(e, fl) : mir && e.imgM ? e.imgM : e.img;   // 鏡射畫的用 imgM（光照樣從右邊來，見 relit）
  put(ctx, e, f, img, 0, 1, cx, by, h, mir, 0, 0, 1, 1);   // f.mx：這一格本身是鏡射格（SHEETS 的 order 用 ~i）
  return true;
};
// 這一格畫出來是不是左右鏡射的（自己要鏡射、或這一格本身是鏡射格）：疊光線貼圖時挑「朝哪邊的輪廓光」用
A.mirrored = function(id, i, flip){ const e = lib[id]; return !!(e && e.frames.length && (frameOf(e, i).mx ? !flip : flip)); };
// 在同一格的位置疊一張「跟原圖同樣排法」的圖（trail.js 的光線貼圖：剪影、輪廓光）：img 是原圖的 k 倍大、這一組從 oy 開始；
// part：[u0, v0, u1, v1] 只疊這一格的一小塊（省略＝整格）
A.drawOver = function(ctx, id, i, cx, by, h, flip, img, oy, k, part){
  const e = A.get(id); if (!e || !img) return false;
  const f = frameOf(e, i), p = part || FULL;
  put(ctx, e, f, img, oy, k, cx, by, h, f.mx ? !flip : flip, p[0], p[1], p[2], p[3]);
  return true;
};
const FULL = [0, 0, 1, 1];
// 把第一格裁成單獨一張 canvas（給需要整張圖的地方）
A.crop = function(id, i){
  const e = A.get(id); if (!e) return null;
  const f = e.frames[i || 0], c = document.createElement('canvas'); c.width = f.w; c.height = f.h;
  c.getContext('2d').drawImage(e.img, f.x, f.y, f.w, f.h, 0, 0, f.w, f.h);
  return c;
};

// ───────── 存起來：量好的格子、鏡射補光圖、網頁用的裁邊小圖（Cache Storage，sw.js 改版時不清掉）─────────
// 2026-11-24：以前每次開遊戲都把 157 張圖讀一次像素、量格子、做補光圖（電腦上約 3 秒 CPU，手機更久、發燙）。
// 現在每張圖只在第一次（或圖換了、這支程式量圖的算法改了）做一次：KEY 是量圖相關程式碼和瀏覽器版本的指紋，
// 圖的指紋是 manifest 的 v，兩個都一樣才用存起來的結果；不一樣就重新量（照樣是 prep、relit 這一套，沒有第二份算法）
const STORE = 'shanxing-prep';
const KEY = (() => {
  const src = [prep, relit, torsoX, bounds, sheetOf, stray, erase, decode1, A.crop].map(String).join('\n') + JSON.stringify(SHEETS.map(s => [s[0].source, s[1], s[2], s[3]]))
    + POSE.source + STRAY.source + STRAY_BOX.source + RELIT.source + RELIT_S + OUT + (navigator.userAgent || '');
  let h = 0x811c9dc5; for (let i = 0; i < src.length; i++) { h ^= src.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16);
})();
const sk = (kind, id, v) => 'art-prep/' + KEY + '/' + kind + '/' + id + '?v=' + v;
let storeP = null, meta = {}, metaDirty = 0;
function store(){
  if (!storeP) storeP = (typeof caches !== 'undefined' && caches.open ? caches.open(STORE).catch(() => null) : Promise.resolve(null));
  return storeP;
}
function sGet(k){ return store().then(c => c ? c.match(k) : null).then(r => r ? r.blob() : null).catch(() => null); }
function sPut(k, blob, type){ return store().then(c => c && blob ? c.put(k, new Response(blob, { headers:{ 'Content-Type':type } })) : null).catch(() => null); }
// 量好的格子全部放一份 meta.json：開遊戲讀一次就有全部
function saveMeta(){ if (metaDirty) return; metaDirty = setTimeout(() => { metaDirty = 0; sPut('art-prep/' + KEY + '/meta.json', new Blob([JSON.stringify(meta)]), 'application/json'); }, 800); }

// ───────── 解開、釋放 ─────────
const items = {}, lib = {};    // items：manifest 的每一張圖；lib：量好的圖 { img, imgM, w, h, frames, opaque, hk, fit, live }
let all = [];                  // 開遊戲會用到的圖名（不含 lazy）
const GR = SX.ART_GROUPS;
const IDLE_MS = 60000;         // 不在用的圖放多久才釋放（回到剛剛的畫面不用重新解開）
const st = { prepMs:0, hits:0, miss:0, decodes:0, boot:0, bootAt:0 };
let EMPTY = null;              // 釋放後換上的 1×1 透明圖：手上還拿著舊 e 的畫面畫到也只是什麼都沒有，不會出錯
const frees = [];              // 釋放時通知（trail.js 刪掉 WebGL 貼圖）
A.onFree = function(fn){ frees.push(fn); };
function dropImg(img){ if (!img) return; frees.forEach(fn => { try { fn(img); } catch (e) {} }); if (img.close) img.close(); else { img.width = img.height = 0; } }
function release(id){
  const e = lib[id]; if (!e || !e.live) return;
  dropImg(e.img); dropImg(e.imgM); if (e.fx) for (const k in e.fx) dropImg(e.fx[k]);
  if (!EMPTY) { EMPTY = document.createElement('canvas'); EMPTY.width = EMPTY.height = 1; }
  e.img = EMPTY; e.imgM = null; e.fx = null; e.live = false; e.off = 0;
}
const decodeBlob = b => createImageBitmap(b, { premultiplyAlpha:'premultiply' }).catch(() => createImageBitmap(b));
// 舊瀏覽器（沒有 createImageBitmap）：照以前用 <img> 解
const viaImg = u => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = u; });
function install(id, m, img, imgM){
  const e = lib[id] || (lib[id] = { fit:items[id].fit || null });
  e.w = m.w; e.h = m.h; e.frames = applyAdj(id, m.frames, adj.anim && adj.anim[id]); e.opaque = m.opaque; if (m.hk) e.hk = m.hk;
  e.img = img; e.imgM = imgM || null; e.fx = null; e.live = true; e.off = needed.has(id) ? 0 : performance.now();
}
// 解開一張圖：量過的直接解開（補光圖也是存好的那張）；沒量過的照 prep 量一次、存起來
function decode1(id){
  const it = items[id], u = urls[id], m0 = meta[id] && meta[id].v === it.v ? meta[id] : null, wantM = RELIT.test(id) && !/\.jpg$/i.test(it.file);
  const bmpOK = typeof createImageBitmap === 'function';
  const src = bmpOK ? fetch(u).then(r => { if (!r.ok) throw 0; return r.blob(); }).then(decodeBlob) : viaImg(u);
  return src.then(img => {
    st.decodes++;
    if (m0 && bmpOK && (!wantM || m0.rel)) {
      const mp = wantM ? sGet(sk('relit', id, it.v)).then(b => b ? decodeBlob(b) : null) : Promise.resolve(null);
      return mp.then(imgM => { if (wantM && !imgM) return measure(id, it, img); st.hits++;
        if (!m0.er) return install(id, m0, img, imgM);
        const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0); erase(g, m0.er);   // 存起來的是原圖：量格子時擦掉的碎片再擦一次
        return toBitmap(c).then(b => install(id, m0, b, imgM)); });
    }
    return measure(id, it, img);
  }).then(() => trimFor(id), () => { failed[id] = 1; });
}
function measure(id, it, img){
  const t0 = performance.now(); let p;
  try { p = prep({ id, file:it.file }, img); } finally { st.prepMs += performance.now() - t0; }
  st.miss++;
  return p.then(e => {
    const m = { v:it.v, w:e.w, h:e.h, frames:e.frames, opaque:e.opaque }; if (e.hk) m.hk = e.hk; if (e.er) m.er = e.er;
    if (e.relitPng) { m.rel = 1; sPut(sk('relit', id, it.v), e.relitPng, 'image/png'); }
    meta[id] = m; saveMeta(); install(id, m, e.img, e.imgM);
  });
}
// 網頁用的裁邊小圖（js/artgroups.js 的 HTML）：做一次存起來
// 就是 A.url 那一個 data: 網址（toDataURL；toBlob 編出來的 webp 跟它不一樣，不用），整串存起來
function trimFor(id){
  const e = lib[id]; if (!GR.HTML.test(id) || trimmed[id] || thumbOk(id) || !e || !e.live || e.opaque) return;
  const t0 = performance.now(), u = A.url(id);
  st.prepMs += performance.now() - t0;
  if (u) sPut(sk('trim', id, iconV(id)), new Blob([u]), 'text/plain');
}
// 排隊解開：開遊戲時一次 4 張；進遊戲以後每一格最多開始 2 張（在背景解開，不讓畫面頓一下）
const queue = [], pending = {}, failed = {};
let running = 0, booting = true, rush = 0;   // rush：有畫面停著在等（切畫面、出發），一次多解開幾張
function want(id, hi){
  if (lib[id] && lib[id].live || failed[id] || !items[id] || items[id].lazy) return Promise.resolve();
  let p = pending[id];
  if (!p) { let r; const pr = new Promise(res => { r = res; }); p = pending[id] = { pr, res:r, started:false }; }
  if (!p.started) { const q = queue.indexOf(id); if (q >= 0) queue.splice(q, 1); if (hi) queue.unshift(id); else queue.push(id); }
  pump();
  return p.pr;
}
const later = fn => (booting || rush || document.hidden || typeof requestAnimationFrame !== 'function') ? setTimeout(fn, 0) : requestAnimationFrame(fn);
function pump(){
  while (queue.length && running < (booting || rush ? 6 : 2)) {
    const id = queue.shift(), p = pending[id]; if (!p || p.started) continue; p.started = true; running++;
    decode1(id).then(() => { running--; delete pending[id]; p.res(); later(pump); });
  }
}
// 每一組「要用的圖」（screen：現在的畫面、prefetch：馬上可能要去的畫面、mates：登山畫面上隊友帶的寵物）
const needs = {}; let needed = new Set();
function recompute(){
  const now = performance.now(); needed = new Set();
  for (const k in needs) needs[k].forEach(id => needed.add(id));
  for (const id in lib) { const e = lib[id]; if (!e.live) continue; if (needed.has(id) || GR.WARM.test(id)) e.off = 0; else if (!e.off) e.off = now; }
}
function need(key, ids){
  needs[key] = ids.filter(id => items[id] && !items[id].lazy); recompute();
  return Promise.all(needs[key].map(id => want(id, key !== 'prefetch'))).then(() => {});
}
const isReady = ids => ids.every(id => !items[id] || items[id].lazy || failed[id] || (lib[id] && lib[id].live));
// 不在用、超過 IDLE_MS 的圖放掉（常駐的 WARM 不放）
function sweep(){ const now = performance.now(); for (const id in lib) { const e = lib[id]; if (e.live && e.off && now - e.off > IDLE_MS && !needed.has(id) && !GR.WARM.test(id)) release(id); } }
// 換一座山爬：上一座山專用、這座山用不到的圖馬上放掉，不等 IDLE_MS（不然兩座山專用的圖會同時留在記憶體）
function dropOtherMt(){ for (const id in lib) if (lib[id].live && !needed.has(id) && GR.mtOnly(id)) release(id); }
// ───────── 給畫面用 ─────────
let rainNow = false;
// 某個畫面要解開哪些圖（o：{ pets:[寵物 id], rain, mt:登山畫面是哪座山 }）
A.ids = function(screen, o){ return GR.ids(screen, all, o); };
// 這個畫面的圖都解開好了沒
A.isReady = function(screen, o){ return isReady(A.ids(screen, o)); };
// 切到某個畫面：宣告要用哪些圖（其他的一分鐘後放掉），回傳全部解開好的 Promise。已經好了的話同步通知「第一次好」
A.want = function(screen, o){
  if (screen === 'climb') rainNow = !!(o && o.rain);
  const ids = GR.SCREENS.includes(screen) ? A.ids(screen, o) : [];
  needs.prefetch = []; needs.next = []; const p = need('screen', ids); if (screen === 'climb') dropOtherMt();
  if (isReady(ids)) { if (GR.SCREENS.includes(screen)) screenDone(screen); return Promise.resolve(); }
  return p.then(() => { if (GR.SCREENS.includes(screen)) screenDone(screen); });
};
// 馬上可能要去的畫面：先在背景解開（按下按鈕、打開路線卡時），沒去的話一分鐘後放掉。
// urgent：正在等著切過去（排在最前面）；現在這個畫面的圖照樣留著，等真的切過去（A.want）才開始算一分鐘
A.prefetch = function(screen, o, urgent){
  if (!GR.SCREENS.includes(screen)) return Promise.resolve();
  if (screen === 'climb' && urgent) rainNow = !!(o && o.rain);
  if (!urgent) { const q = need('prefetch', A.ids(screen, o)); if (screen === 'climb') dropOtherMt(); return q; }
  rush++; const p = need('next', A.ids(screen, o)); if (screen === 'climb') dropOtherMt(); p.then(() => { rush--; }); return p;
};
// 登山畫面上隊友帶的寵物（js/social.js 給隊友清單時）：解開好才回
A.pets = function(key, pets){ const ids = all.filter(id => GR.petOf(id) && GR.on('climb', id, pets, rainNow)); return { ready:isReady(ids), p:need(key, ids) }; };
// 解開進度（0～1）：登山前的小山讀取畫面用
A.progress = function(screen, o){ const ids = A.ids(screen, o); return ids.length ? ids.filter(id => isReady([id])).length / ids.length : 1; };
// 用到才下載的圖（例如 load_default）：下載、解開一張，用完由呼叫的人 close()
A.lazyBitmap = function(id){
  const u = urls[id]; if (!u || typeof createImageBitmap !== 'function') return Promise.resolve(null);
  return fetch(u).then(r => r.ok ? r.blob() : null).then(b => b ? decodeBlob(b) : null).catch(() => null);
};
// 測試、量測用（不顯示在玩家畫面）：解開了多少 MB（原圖＋鏡射補光圖，跟 tools/check.js 同一種算法）、量圖花了多少 CPU
A.stats = function(){
  let mb = 0, n = 0; for (const id in lib) { const e = lib[id]; if (e.live) { n++; mb += e.w * e.h * 4 * (e.imgM ? 2 : 1); } }
  let wait = 0, bad = 0; needed.forEach(id => { if (failed[id]) bad++; else if (!(lib[id] && lib[id].live)) wait++; });   // 現在畫面要用的圖：還沒解開的、讀不到的各幾張
  return { live:n, wait, failed:bad, liveMB:Math.round(mb / 1e6), prepMs:Math.round(st.prepMs), hits:st.hits, miss:st.miss, decodes:st.decodes, bootMs:Math.round(st.boot), key:KEY };
};

// 開遊戲：先讀 manifest 和存起來的結果，等 game.js 說要進哪個畫面（A.boot），只解開那個畫面的圖
let bootReq = null, bootGo = null;
A.boot = function(screen, o){ bootReq = { screen, o }; if (bootGo) bootGo(); };
const hadSw = !!(navigator.serviceWorker && navigator.serviceWorker.controller);   // 這次開頁面是不是一開始就有 sw.js 在存檔
if (performance.setResourceTimingBufferSize) performance.setResourceTimingBufferSize(3000);   // 載入紀錄預設只記 250 筆，圖比這多（idleWork 補存要看）
function load(){
  const T0 = performance.now(); try { performance.mark('art-boot-start'); } catch (e) {}
  const man = fetch('art/manifest.json', { cache:'no-cache' }).then(r => r.ok ? r.json() : []).catch(() => []);
  const mp = sGet('art-prep/' + KEY + '/meta.json').then(b => b ? b.text() : null).then(t => { if (t) meta = JSON.parse(t) || {}; }).catch(() => {});
  const tj = /[?&]nothumb=1/.test(location.search) ? Promise.resolve() : fetch('art/t/thumbs.json', { cache:'no-cache' }).then(r => r.ok ? r.json() : null).then(t => { if (t && typeof t === 'object') thumbs = t; }).catch(() => {});
  const aj = fetch('art/adjust.json', { cache:'no-cache' }).then(r => r.ok ? r.json() : null).then(t => { if (t && typeof t === 'object') adj = t; }).catch(() => {});
  Promise.all([man, mp, tj, aj]).then(([list]) => {
    if (!Array.isArray(list) || !list.length) { finish(); return; }
    list.forEach(it => { const id = it.file.replace(/\.[a-z]+$/i, ''); items[id] = it; urls[id] = 'art/' + it.file + '?v=' + it.v; });   // v 是檔案內容指紋：圖換了網址才變，沒換的圖手機不用重新下載
    // 讀取畫面的標題換成封面上的同一個標誌（title_logo），跟地圖左上角一致；沒有這張圖就照舊用字
    if (urls.title_logo) { const t = document.querySelector('.ldTitle'); if (t) t.innerHTML = `<img src="${urls.title_logo}" alt="森呼吸">`; }
    // lazy：只在卡片上顯示的大插圖（奇遇、登頂），開遊戲時不下載，<img> 顯示時瀏覽器才去拿
    list.filter(it => it.lazy).forEach(it => { const id = it.file.replace(/\.[a-z]+$/i, ''); lib[id] = { img:null, w:0, h:0, frames:[], opaque:true, lazy:true }; });
    all = list.filter(it => !it.lazy).map(it => it.file.replace(/\.[a-z]+$/i, ''));
    // 網頁用的裁邊小圖：存過的直接讀；沒存過的開遊戲時解開做一次（做完不在這個畫面用的就馬上放掉）
    const html = all.filter(id => GR.HTML.test(id) && !/\.jpg$/i.test(items[id].file) && !thumbOk(id));
    const tr = Promise.all(html.map(id => sGet(sk('trim', id, iconV(id))).then(b => b ? b.text() : null).then(u => { if (u && u.startsWith('data:')) trimmed[id] = u; })));
    return Promise.all([tr, new Promise(res => { bootGo = res; if (bootReq) res(); })]).then(() => {
      const pre = list.filter(it => it.lazy && it.pre), bootIds = A.ids(bootReq.screen, bootReq.o), extra = html.filter(id => !trimmed[id] && bootIds.indexOf(id) < 0);
      if (bootReq.screen === 'climb') rainNow = !!(bootReq.o && bootReq.o.rain);
      const total = bootIds.length + extra.length + pre.length; let done = 0; const tick = () => setProg(++done, total);
      setProg(0, total);
      // pre：介面的按鈕、木框、圖示（lazy 但每個畫面都看得到）：讀取畫面時就先下載進快取（sw.js 的美術快取），只下載、不解開放記憶體，進遊戲時馬上顯示
      const preDone = pre.map(it => fetch('art/' + it.file + '?v=' + it.v).then(r => r.blob(), () => null).catch(() => null).then(tick));
      needs.screen = bootIds.slice(); recompute();
      const a = bootIds.map(id => want(id, true).then(tick));
      const b = extra.map(id => want(id, false).then(() => { if (!needed.has(id)) release(id); tick(); }));
      return Promise.all(preDone.concat(a, b));
    }).then(() => {
      booting = false; st.boot = performance.now() - T0;
      try { performance.mark('art-boot-end'); performance.measure('art-boot', 'art-boot-start', 'art-boot-end'); } catch (e) {}
      firstDone[bootReq.screen] = true;
      listeners.filter(L => !L.s || L.s === bootReq.screen).forEach(callL);   // 先讓各畫面換上美術圖，再收起讀取畫面
      finish();
      setInterval(sweep, 10000);
      idleWork(list);
    });
  });
}
// 進遊戲以後慢慢做：別的畫面的圖先下載進美術快取（離線也看得到、切畫面不用等網路），舊的存檔結果清掉
function idleWork(list){
  const rest = all.filter(id => !lib[id] && !(GR.ONDEMAND && GR.ONDEMAND.test(id))).map(id => urls[id]).concat(all.filter(thumbOk).map(thumbUrl));   // 林相的樹只在用得到的山才下載；先做好的小圖也存進美術快取（之後打開背包不用等網路）
  const next = () => { const u = rest.shift(); if (!u) return; fetch(u).then(r => r.blob()).catch(() => null).then(() => setTimeout(next, 50)); };
  // 要經過 sw.js 才會存進快取：第一次開遊戲時 sw.js 還沒接手，等它接手（controllerchange）再做，不然之後離線打開會是破圖。
  // 接手前已經載過的圖、3D 模型和程式（瀏覽器的載入紀錄）也補存；網址相同，多半直接拿瀏覽器的暫存
  const sw = navigator.serviceWorker; let going = false;
  const start = () => { if (!going) { going = true; next(); } };
  const missed = async () => {
    const seen = new Set(performance.getEntriesByType('resource').map(r => r.name).filter(u => u.startsWith(location.origin + '/') && /\/(art|audio|js|vendor|icons)\//.test(u)));
    for (const u of seen) if (!await caches.match(u)) await fetch(u).then(r => r.blob()).catch(() => null);
  };
  const onSw = () => setTimeout(() => missed().catch(() => {}).then(start), 2000);
  if (sw && typeof caches !== 'undefined') { if (sw.controller) { if (hadSw) setTimeout(start, 2000); else onSw(); } sw.addEventListener('controllerchange', onSw); }
  setTimeout(() => store().then(c => c && c.keys().then(ks => {
    const ok = new Set(); all.forEach(id => { ok.add(sk('relit', id, items[id].v)); ok.add(sk('trim', id, iconV(id))); });
    ks.forEach(r => { const u = new URL(r.url), p = u.pathname.slice(u.pathname.indexOf('art-prep/')) + u.search; if (p !== 'art-prep/' + KEY + '/meta.json' && !ok.has(p)) c.delete(r); });
  })).catch(() => {}), 5000);
}
load();
})();
