// 3D 寵物：登山畫面裡自己帶的那一隻（檔案由 art/pet3d_pack.py 做：外形、骨頭、動作都是收下的，這裡只播，不改）。
// 走多遠播多遠，腳才不會滑；平地照原本的動作，坡整隻傾斜，只有階梯上才逐隻腳調高低（腿最長、最短不超過原本動作裡出現過的）。
// 這個檔只算「牠在哪裡、骨頭怎麼擺」；畫在 gl2d.js 的 actor，站的位置和地面高度由 trail.js 給。載不到、裝置不支援：ready 一直是 false，trail.js 照舊畫手繪的
(function(){
'use strict';
const SX = window.SX = window.SX || {};
const PET3D = {
  own:{ leopardcat:{ splay:[0.055, 1.5, 0.045], belly:{ gap:0.015, near:[0, 0.03, 0.11], slope:1.2 }, up:0.48, down:0.38 } },   // 身材不一樣的寵物自己的數字，沒寫的就用下面共用的
  on:true,                        // 總開關：改成 false 就全部用手繪的，3D 的檔也不下載
  ids:['shiba', 'bear', 'leopardcat'],
  lag:0.15,                       // 走路時站在手繪位置後面幾公尺：停下來還會往前走一點，前後各差這麼多，不會全部往前跑
  up:0.45, down:0.34, hold:0.6,   // 每秒幾公尺換成小跑、換回走路（照原本步調寫，用的時候乘 data.js 的 SX.PACE）；要連續這麼多秒才換（中間留一段，不會來回切）
  rush:[3.6, 3.2],                // 平常走時，一秒要走超過這麼多輪（四隻腳各一步算一輪）才跟得上，步子太急，沒長按也換小跑；少於第二個數就換回走路
  gain:1.5, over:[0.6, 1.5],      // 離位置差 1 公尺時每秒多走幾公尺；最慢、最快是登山客的幾倍
  rate:{ start:2.4, min:0.35, max:4 }, ease:4,   // 動作播多快（原本速度的幾倍；start、max 照原本的走路節奏寫，走路變快會跟著乘，不然起步、走換小跑時會被登山客拋在後面）；停下來時多快回到原本速度
  fine:1,                         // 一次最多算動作的幾格：手機畫面慢的時候分幾小步算，結果跟快的時候一樣
  same:0.005,                     // 換步走到一半要停：四隻腳跟走路（小跑）的某一格差不到幾公尺，就直接退回那一格去停
  jump:2,                         // 一下差超過幾公尺（換山、補進度）就直接站過去
  paw:{ F:[0.03, 0.09, 0.09], B:[0.03, 0.14, 0.1] },   // 階梯上離這一階後緣、前緣至少幾公尺（整個腳掌踩在同一階），離前緣剩不到第三個數就直接跨上去；前腳留得夠胸口才不會頂到下一階，後腳的膝蓋比腳掌前面，要再多一點
  rise:0.85, fold:0.035,           // 上一階：前腳（後腳）跨出去的這一段路裡，肩膀（屁股）先抬上去；腳最多比肩膀先抬高幾公尺
  give:[-0.006, 0.012],             // 前高後低時，肩膀、屁股各放低幾公尺（負的是墊高），腿的長短才不超過原本動作
  look:[0.7, 0.35],               // 階梯上身體斜著時，頭轉回來幾成、最多幾弧度（眼睛還是看前面的路）
  nod:{ gap:0.02, max:1, back:0.08 },   // 前面那一階比頭高：頭抬起來往後讓，離階邊至少幾公尺；最多抬幾弧度、走多遠慢慢放回來
  tail:{ keep:0.9, soft:2, gap:0.02, max:2.2, back:0.25 },   // 長尾巴在階梯上：身體斜多少就轉回來幾成；前幾節分著轉；離階梯至少幾公尺；最多再抬幾弧度、走多遠慢慢放回來
  splay:[0.04, 1.4, 0.03],      // 前腳折得很短、手肘會折進階梯時，手肘往外讓：離踏面至少幾公尺，最多張幾弧度（剛好讓開就好），往前看幾公尺
  kink:[0.12, 0.002],             // 坡度突然變的地方：腳前後幾公尺內地面比身體的線高出幾公尺以上，整隻墊高，腳尖才不會陷進去
  low:[0.06, 0.5, 0.03, 60, 1.7],   // 階梯上肩膀至少比前腳踩的那一階高幾公尺（不然手肘、胸口會折進階梯裡）；墊高時肩膀那頭分幾成；離不到第三個數時抬快一點（差 1 公尺快幾倍、最多幾倍）
  // 兩腳站的：腿只有一階那麼長，跨不上去，走到階邊前面兩腳輪流跳上去。tip：起跳前趾節離階邊多遠（肚子和手才不會碰到上一階）；near：站著不動時多遠就夠；quick：跳的時候動作最多播多快（照原本的走路節奏寫，走路變快會跟著乘）；ahead：跳上去會超過該站的位置這麼多就先原地踏一步等登山客；heel：跳上去後趾節離階邊多遠（腳跟踩得下）；n：跳幾格；end：落地前幾格就跳完；high：跳到幾成就到高度；fwd：到幾成才全速往前（先往上再往前，身體才不會撞到階邊）；up：跳過頭多高；
  // pace：每秒最多走幾輪（左右各一步算一輪），再快就把步子放大；big：最多放大幾倍
  // stop：停下時照原本的幾成往前走；reach：前面多遠有階邊就開始調步子；toe：腳尖在趾節前面多遠；lean：下坡越陡，上半身往後靠幾成的坡度、最多幾弧度；steep：一階比幾公尺高時早一點跳到高度（每高 1 公尺早幾成）；sink、lift：上坡越陡身體放低一點、下坡抬高一點（前後腳一高一低，腿才夠長）；short、least：坡越陡步子越小，最小到幾成
  two:{ tip:0.135, near:0.135, ahead:0.1, quick:2, heel:0.108, n:20, end:1, high:0.62, fwd:0.9, up:0.035, stop:[0, 0.6], reach:1.2, toe:0.045, lean:[0.25, 0.2], steep:[0.32, 0.6], sink:0.06, lift:0.1, short:0.6, least:0.5, pace:1.5, big:1.4 },
  hop:10,                         // 旁邊那隻腳已經踩在上一階：這隻幾格之內跟上去
  fit:[0.02, 0.25, 0.06],         // 腿長不夠時身體上下讓一點：走多遠讓到位、走多遠回來、最多讓多少（公尺）
  // 怎麼畫（每隻寵物共用）。see：往下看幾度（手繪登山客差不多這個角度）；level：階梯上身體斜著，再放平幾成；flat：跟地面比遠近時整隻算在後腳往鏡頭幾公尺、自己前後留幾成；
  // leg：踩地的腳跟著路面走時，腳最多挪幾公尺（靠膝蓋彎直去挪，骨頭長度不變）；sag：腿伸不夠長時身體放低一點去補，最多幾公尺、走多遠放到位、走多遠回來
  // soft：毛的花紋淡掉幾成、模糊到多粗；shade：背光、側光剩幾成；ink：外框的顏色和多粗（公尺，跟 3D 登山客同樣粗細）
  // night：晚上身上的光剩幾成（紅、綠、藍），之後再跟整個畫面一起調暗。3D 登山客晚上燈光調暗（js/full3d.js），量出來身上就是剩這麼多，走在旁邊才一樣暗。登山客換成手繪的時候（坐下、睡覺）沒有多暗這一層，寵物也不套
  paint:{ see:10, level:0.6, leg:0.07, sag:[0.05, 0.03, 3], flat:[0.15, 0.1], soft:[0.45, 2.5], shade:[0.72, 0.89], night:[0.62, 0.63, 0.68], ink:[0.29, 0.208, 0.141, 0.0086] },
  tone:{ shiba:[0.95, 0.79, 0.62, 1.06, 0.96, 0.8], bear:[1, 1, 1, 1.36, 1.16, 1.01], leopardcat:[1.18, 1.1, 0.95, 1.14, 1.05, 0.92] },   // 毛色往手繪那隻靠：深色的毛乘多少（紅、綠、藍）、淺色的毛乘多少
  dark:{ bear:{ back:[0.19, 0.17, 0.155], shade:[0.58, 0.86], rim:1.18, glow:0 }, leopardcat:{ shade:[0.72, 0.89], rim:1, soft:[0, 0] } },   // 深色的毛：逆光混進去的顏色、背光側光剩幾成；soft：花紋淡化改用自己的（石虎的斑點要清楚）；rim：金邊照畫面上離邊緣多近算（寬度是手繪的幾倍），平的頭頂、背不會整片亮；glow：金邊多亮（1＝照光線設定）。黑熊的毛跟描邊一樣深，金邊會變成一整圈金線，所以不畫，只留跟柴犬同一種的深色描邊
  buried:0.4,   // 很陡的下坡，鏡頭後面的地面比鏡頭還高，會把牠整隻蓋掉：鏡頭快低於地面時（還差這麼多公尺就開始）慢慢把牠算在最前面，跟轉視角時同一套
  lags:{ bear:0.06 },             // 不一樣的 lag：熊停下來多走的比較少
  back:[0.7, 0.06],               // 腿伸太長、胸口快頂到下一階時，身體前後讓一點：讓幾成、最多幾公尺
  belly:{ gap:0.015, near:[0, 0.03, 0.06], slope:1.2 },   // 階梯上肚子跟階邊至少留幾公尺；階邊前後幾公尺內就先慢慢抬、慢慢放，抬放多陡
  climb:5.5,                      // 階梯上每往前走 1 公尺，肩膀、屁股最多抬高（放低）幾公尺
  // 四隻腳的上階梯：整隻跳上去，落地後前後腳都在同一階。min：一階比幾公尺高才跳；back、front：站在踏面上時後腳的位置離這一階後緣、離下一階階邊幾公尺（胸口才不會頂到）；walk：踏面上剩下的路比幾公尺短就不走，站在中間接著跳；
  // ready：起跳前走多遠把腳收攏、最慢幾秒；hold：跳之前、落地後腳踩著不動走多遠；quick：跳一次最快、最慢幾秒；low：起跳前、落地時身體蹲低幾公尺；lean：跳的時候身體斜階高的幾成、最多幾弧度；up：跳過頭多高；high、fwd：跳到幾成就到高度、到幾成才開始往前；
  // rear：一階比第一個數高（到第二個數全滿），踏面上站不下平平的身體，頭會頂進上一階：接著跳的時候前身抬著幾弧度、前腳收著；停下來幾秒內放平
  // lift：後腳到幾成才離地；land：前腳到幾成落地；tuck：收起來的前腳、後腳在肩膀（屁股）下面幾公尺、前面幾公尺、腳掌垂幾弧度；grip：腳離階邊至少幾公尺；near：腳離該站的位置幾公尺內就不挪；off：跳完走多遠換回走路；least：腿最多折到原本動作最短的幾成
  leap:{ min:0.1, back:0.03, front:0.48, walk:0.2, ready:[0.08, 0.12], hold:0.06, quick:[0.22, 0.5], low:0, lean:[0.7, 0.42], up:0.04, high:0.7, fwd:0.1, lift:0.14, land:0.84, tuck:{ F:[0.16, 0.02, -0.5], B:[0.24, -0.02, -0.1] }, grip:[0.045, 0.06], near:0.03, off:0.12, least:0.75, step:0.02, nod:0.5, rear:[0.28, 0.36, 0.62, 0.2] },
  carry:0.8,                      // 腳踩的地方往前後挪時，身體跟著挪幾成
  turnIn:0.04                     // 走上階梯時，走多遠從「整隻傾斜」換成「逐隻腳」
};
const FPS = 45, clamp = (v, a, b) => v < a ? a : v > b ? b : v, ease = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
// ───────── 轉角（四個數）和向量 ─────────
const qmul = (a, b) => [a[3]*b[0] + a[0]*b[3] + a[1]*b[2] - a[2]*b[1], a[3]*b[1] - a[0]*b[2] + a[1]*b[3] + a[2]*b[0], a[3]*b[2] + a[0]*b[1] - a[1]*b[0] + a[2]*b[3], a[3]*b[3] - a[0]*b[0] - a[1]*b[1] - a[2]*b[2]];
const qnorm = q => { const l = 1 / Math.hypot(q[0], q[1], q[2], q[3]); return [q[0]*l, q[1]*l, q[2]*l, q[3]*l]; };
const qmix = (a, b, t) => { const s = a[0]*b[0] + a[1]*b[1] + a[2]*b[2] + a[3]*b[3] < 0 ? -t : t, u = 1 - t; return qnorm([a[0]*u + b[0]*s, a[1]*u + b[1]*s, a[2]*u + b[2]*s, a[3]*u + b[3]*s]); };
const qrot = (q, v) => { const x = q[0], y = q[1], z = q[2], w = q[3], a = 2*(y*v[2] - z*v[1]), b = 2*(z*v[0] - x*v[2]), c = 2*(x*v[1] - y*v[0]); return [v[0] + w*a + y*c - z*b, v[1] + w*b + z*a - x*c, v[2] + w*c + x*b - y*a]; };
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], mul = (a, k) => [a[0]*k, a[1]*k, a[2]*k], dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2], len = a => Math.hypot(a[0], a[1], a[2]);
const vmix = (a, b, t) => [a[0] + (b[0] - a[0])*t, a[1] + (b[1] - a[1])*t, a[2] + (b[2] - a[2])*t];
const qfrom = (a, b) => { const k = 1 / (len(a) * len(b)), w = 1 + dot(a, b) * k; return qnorm([(a[1]*b[2] - a[2]*b[1])*k, (a[2]*b[0] - a[0]*b[2])*k, (a[0]*b[1] - a[1]*b[0])*k, w]); };
const rx = t => [Math.sin(t / 2), 0, 0, Math.cos(t / 2)];

// ───────── 讀檔 ─────────
const own = (D, k) => (PET3D.own[D.id] || PET3D)[k] || PET3D[k];
const pace = () => SX.PACE || 1;   // 走路節奏的總倍率（data.js），沒有就是 1
function decode(ab){
  const hl = new DataView(ab).getUint32(0, true), D = JSON.parse(new TextDecoder().decode(new Uint8Array(ab, 4, hl))), base = 4 + hl, nb = D.bones.length, nm = D.main.length, ch = nm * 7;
  D.ix = {}; D.bones.forEach((n, i) => D.ix[n] = i);
  for (const k in D.clips) {   // 每個數字存的是「跟前一格差多少」，低位元組、高位元組分開放
    const c = D.clips[k], N = c.n, b = new Uint8Array(ab, base + c.at, N * ch * 2), F = c.F = new Int16Array(N * ch), T = N * ch;
    for (let q = 0; q < ch; q++) { let v = 0; for (let f = 0; f < N; f++) { const o = q * N + f; v = (v + (b[o] | b[T + o] << 8)) << 16 >> 16; F[f * ch + q] = v; } }
    c.len = c.loop ? N * c.every : N - 1; if (c.adv.length < 2) c.adv = null;
  }
  const M = D.mesh; M.vb = new Uint8Array(ab, base + M.v, M.nv * 24); M.ib = new Uint16Array(ab, base + M.i, M.ni + M.no); M.skin = M.bag ? M.bag.v : M.nv;   // 前 ni 個是身體，後 no 個是外框（面數少很多，外形一樣）；前 skin 個點是身體，後面是背包：走路、階梯只照身體量
  D.legIx = Object.keys(D.legs).map(k => ({ k, fore:k[0] === 'F', b:D.legs[k].map(n => D.ix[n]) }));
  D.helpIx = []; for (const h in D.help) for (const s of 'LR') { const [a, b] = D.help[h]; D.helpIx.push([D.ix[h + s], D.ix[a] != null ? D.ix[a] : D.ix[a + s], D.ix[b + s]]); }
  D.hindZ = D.rest[D.legIx.find(l => l.k === 'BL').b[3]][2]; D.span = D.stand ? 0.12 : D.hindZ - D.rest[D.legIx.find(l => l.k === 'FL').b[3]][2];   // 後腳的位置（前面是 -z）、前後腳離多遠
  D.hip = D.rest[D.legIx.find(l => l.k === 'BL').b[0]][1]; D.neck = ['neck1', 'neck2', 'neck', 'head', 'jaw'].map(n => D.ix[n]).filter(b => b != null); D.move = D.clips.walk ? 'walk' : 'trot'; D.go = c => D.first ? 'start' + D.first[Math.round(c) % D.first.length] : 'start'; D.sho = D.stand ? 0 : D.rest[D.legIx.find(l => l.k === 'FL').b[0]][1]; if (D.stand) { D.spine = ['spine1', 'spine2', 'spine3'].map(n => D.ix[n]); const up = b => b < 0 || b == null ? 0 : up(D.par[b]) + D.spine.includes(b); D.back = D.main.filter(b => up(b)); D.backK = D.back.map(up); D.neck.push(D.ix.earL, D.ix.earR); } D.neckK = D.neck.map((b, i) => D.stand ? (i ? 1 : 0.5) : Math.min(1, (i + 1) / 3)); D.nb = nb; D.hang = D.ix.tail6 != null ? [1, 2, 3, 4, 5, 6].map(i => D.ix['tail' + i]) : null; D.under = underside(D); if (D.hang) D.drop = tailLow(D); D.face = face(D); scan(D); return D;
}
// 身體下緣的樣子（不算腿、頭、尾巴）：從後腳往前每 2 公分一點 [往前幾公尺, 離地多高]
function underside(D){
  const M = D.mesh, v = new DataView(M.vb.buffer, M.vb.byteOffset), body = new Set(['pelvis', 'loin', 'spine1', 'spine2', 'chest', 'pitL', 'pitR', 'flkL', 'flkR'].map(n => D.ix[n])), at = (o, k) => M.lo[k] + v.getUint16(o + k * 2, true) / 65535 * M.size[k], low = {};
  for (let i = 0; i < M.skin; i++) { const o = i * 24; let m = 0; for (let k = 1; k < 4; k++) if (v.getUint8(o + 16 + k) > v.getUint8(o + 16 + m)) m = k; if (!body.has(v.getUint8(o + 12 + m))) continue; const n = Math.round((D.hindZ - at(o, 2)) / 0.02), y = at(o, 1); if (!(low[n] <= y)) low[n] = y; }
  return Object.keys(low).map(n => [n * 0.02, low[n]]).sort((a, b) => a[0] - b[0]);
}
// 垂著的長尾巴：每根骨頭底下、後面最突出的點 [第幾節, 從那根骨頭算的位置]
function tailLow(D){
  const M = D.mesh, v = new DataView(M.vb.buffer, M.vb.byteOffset), best = {};
  for (let i = 0; i < M.skin; i++) { const o = i * 24; let m = 0; for (let k = 1; k < 4; k++) if (v.getUint8(o + 16 + k) > v.getUint8(o + 16 + m)) m = k; const n = D.hang.indexOf(v.getUint8(o + 12 + m)); if (n < 0) continue;
    const p = [0, 1, 2].map(k => M.lo[k] + v.getUint16(o + k * 2, true) / 65535 * M.size[k]); [[0, -1], [0.7, -0.7], [1, 0], [0.7, 0.7], [-0.7, -0.7], [-1, 0]].forEach((d, j) => { const e = p[2] * d[0] + p[1] * d[1], q = n * 6 + j; if (!best[q] || e > best[q][0]) best[q] = [e, n, sub(p, D.rest[D.hang[n]])]; }); }
  return Object.values(best).map(b => [b[1], b[2]]);
}
// 頭往前、往下最突出的幾點：[哪根骨頭, 從那根骨頭算的位置]
function face(D){
  const M = D.mesh, v = new DataView(M.vb.buffer, M.vb.byteOffset), out = [];
  for (let a = -90; a <= 75; a += 15) { const y = Math.sin(a * Math.PI / 180), z = -Math.cos(a * Math.PI / 180); let far = -9, pt = null;
    for (let i = 0; i < M.skin; i++) { const o = i * 24; let m = 0; for (let k = 1; k < 4; k++) if (v.getUint8(o + 16 + k) > v.getUint8(o + 16 + m)) m = k; const b = v.getUint8(o + 12 + m); if (b !== D.ix.head && b !== D.ix.jaw) continue;
      const p = [0, 1, 2].map(k => M.lo[k] + v.getUint16(o + k * 2, true) / 65535 * M.size[k]), d = p[1] * y + p[2] * z; if (d > far) { far = d; pt = [b, sub(p, D.rest[b])]; } }
    out.push(pt); }
  return out;
}
// 動作第 c 格（可以是小數）每根骨頭跟父骨頭比的轉角、位置
function local(D, k, c, Q, P){
  const C = D.clips[k], ch = D.main.length * 7, x = c / C.every, a = Math.floor(x), t = x - a, i = C.loop ? a % C.n : Math.min(a, C.n - 1), j = C.loop ? (i + 1) % C.n : Math.min(i + 1, C.n - 1), F = C.F, u = D.unit;
  D.main.forEach((b, m) => { const o = i * ch + m * 7, p = j * ch + m * 7;
    Q[b] = qmix([F[o], F[o + 1], F[o + 2], F[o + 3]], [F[p], F[p + 1], F[p + 2], F[p + 3]], t); P[b] = [(F[o + 4] + (F[p + 4] - F[o + 4]) * t) * u, (F[o + 5] + (F[p + 5] - F[o + 5]) * t) * u, (F[o + 6] + (F[p + 6] - F[o + 6]) * t) * u]; });
}
function world(D, Q, P, W, O){ for (const b of D.main) { const p = D.par[b]; if (p < 0) { W[b] = Q[b]; O[b] = P[b]; } else { W[b] = qmul(W[p], Q[b]); O[b] = add(O[p], qrot(W[p], P[b])); } } }
const advAt = (C, c) => { if (!C.adv) return 0; const n = Math.floor(c / C.len), x = C.loop ? c - n * C.len : Math.min(c, C.len), i = Math.floor(x), a = C.adv[Math.min(i, C.adv.length - 1)], b = i + 1 < C.adv.length ? C.adv[i + 1] : C.loop ? C.stride : a; return a + (b - a) * (x - i) + (C.loop ? n * C.stride : 0); };
const pitch = (a, t) => Math.atan2(a[2] - t[2], a[1] - t[1]);   // 腳踝在腳尖的上面偏多少（踮腳）
// 先把每個動作走一遍：每隻腳哪幾格踩著地、還有幾格踩下去、踩在前面多遠；腿最短、最長、踮腳最多是多少
function scan(D){
  const Q = [], P = [], W = [], O = []; D.reach = {}; D.tip = {}; for (const l of D.legIx) { D.reach[l.k] = [9, 0]; D.tip[l.k] = [9, -9]; }
  for (const k in D.clips) { const C = D.clips[k], n = C.loop ? C.len : C.len + 1; C.paw = D.legIx.map(() => ({ x:new Float32Array(n), y:new Float32Array(n), on:new Uint8Array(n), rem:new Float32Array(n), land:new Float32Array(n) }));
    for (let i = 0; i < n; i++) { local(D, k, i, Q, P); world(D, Q, P, W, O); D.legIx.forEach((l, q) => { const o = O[l.b[3]], d = len(sub(O[l.b[2]], O[l.b[0]])), r = D.reach[l.k], p = C.paw[q]; p.x[i] = D.hindZ - o[2]; p.y[i] = o[1]; r[0] = Math.min(r[0], d); r[1] = Math.max(r[1], d); const e = pitch(O[l.b[2]], o), z = D.tip[l.k]; z[0] = Math.min(z[0], e); z[1] = Math.max(z[1], e); }); } }
  for (const k in D.clips) { const C = D.clips[k]; C.paw.forEach(p => { const n = p.x.length; for (let i = 0; i < n; i++) { const w = i + 1 < n || C.loop, a = w ? i : i - 1, b = (a + 1) % n, mv = p.x[b] + (b ? advAt(C, b) : C.stride || 0) - p.x[a] - advAt(C, a); p.on[i] = Math.abs(mv) < 0.0006 && Math.abs(p.y[b] - p.y[a]) < 0.0012 ? 1 : 0; } }); }
  for (const k in D.clips) { const C = D.clips[k]; C.paw.forEach((p, q) => { for (let i = 0; i < p.x.length; i++) { if (p.on[i]) continue;
    let K = k, c = i, go = 0, f = 0; for (; f < 200; f++) { const Z = D.clips[K]; if (Z.paw[q].on[c]) break; go += advAt(Z, c + 1) - advAt(Z, c); c++; if (Z.loop) c %= Z.len; else if (c >= Z.len) { K = Z.next[0]; c = Math.round(Z.next[1]); } }
    p.rem[i] = f; p.land[i] = go + D.clips[K].paw[q].x[c]; } }); }
  if (D.stand) { for (const k in D.clips) { const C = D.clips[k]; C.paw.forEach(p => { const n = p.on.length; for (const v of [1, 0]) for (let i = 0; i < n; i++) if (p.on[i] === v) { let a = 1; while (a < n && p.on[(i + a) % n] === v && (C.loop || i + a < n)) a++; const edge = !C.loop && (i === 0 || i + a >= n), first = p.on[(i + n - 1) % n] !== v; if (first && a <= 2 && !edge) for (let j = 0; j < a; j++) p.on[(i + j) % n] = 1 - v; } }); }   // 只有一兩格的不算：腳跟先碰地、腳掌還在放平
    for (const k in D.clips) { const C = D.clips[k]; C.paw.forEach((p, q) => { p.to = []; p.go = []; p.lx = []; for (let i = 0; i < p.on.length; i++) { let K = k, c = i, go = 0, f = 0, was = p.on[i]; for (; f < 200; f++) { const Z = D.clips[K]; if (K === 'idle') { f = 200; break; } go += advAt(Z, c + 1) - advAt(Z, c); c++; if (Z.loop) c %= Z.len; else if (c >= Z.len) { K = Z.next[0]; c = Math.round(Z.next[1]); } const o = D.clips[K].paw[q].on[c]; if (o && !was) { f++; break; } was = o; } p.to[i] = f; p.go[i] = go; p.lx[i] = D.clips[K].paw[q].x[c]; } }); } }   // 每一格：這隻腳還有幾格落地、身體還要走多遠、落在身體前面多遠
  for (const k in D.clips) if (/^start/.test(k)) D.clips[k].plant = Math.min(...D.clips[k].paw.map(p => p.on.indexOf(0))) - 1;
  for (const k in D.clips) { const C = D.clips[k]; if (C.loop || !D.clips[C.next[0]].loop || C.next[0] === 'idle') continue; C.same = [];   // 起步、換步的每一格，像走路或小跑的哪一格
    for (let i = 0; i < C.len; i++) { let b = [PET3D.same, null]; for (const K of ['walk', 'trot'].filter(K => D.clips[K])) for (let j = 0; j < D.clips[K].len; j++) { const m = Math.max(...C.paw.map((p, q) => { const r = D.clips[K].paw[q]; return Math.hypot(p.x[i] - r.x[j], p.y[i] - r.y[j]); })); if (m < b[0]) b = [m, [K, j]]; } C.same[i] = b[1]; } }
}

// 會踩到階邊：往旁邊挪幾公尺，整個腳掌才踩在同一階（e：那一階從哪到哪）
const inside = (e, x, A) => !e ? 0 : x - A[0] < e[0] ? e[0] + A[0] - x : x + A[1] > e[1] ? e[1] - A[1] - x : 0;

// x 踩的那一階從哪到哪；兩頭接著平地、斜坡（沒有高低差）的不算階邊
const tread = (gd, x) => gd.edge(x).map((e, i) => Math.abs(e) < 1e8 && Math.abs(gd.lvl(e + 0.002) - gd.lvl(e - 0.002)) > 0.02 ? e : i ? 1e9 : -1e9);

// ───────── 牠走到哪、在做哪個動作 ─────────
function Walker(D){ this.D = D; this.reset(0); }
Walker.prototype = {
  // s：後腳在路上幾公尺；k、c：動作、第幾格；go：起步時從「站著等」的第幾格開始（上半身慢慢接過去）
  reset(s){ this.s = s; this.k = 'idle'; this.c = 0; this.r = 1; this.tl = 0; this.ts = s; this.go = -1; this.fast = 0; this.th = 0; this.w = this.py = this.sh = this.bx = this.bk = 0; this.fx = [0, 0]; this.big = 1; this.top = null; this.dev = 0; this.pl = this.sl = null; this.sg = this.kx = 1; this.leap = 0; this.J = null; this.jw = this.ex = 0; this.wall = 1e9; this.floor = -1e9; this.rl = 1; this.nod = 0; this.ns = s; this.seg = 0; this.legs = this.D.legIx.map(() => ({ on:1, lv:null, nx:null, u:0, el:0, dx:0, d0:0, d1:0, up:0 })); },
  enter(k, c){ const g = this.D.clips.idle.segs; this.k = k; this.c = k === 'idle' && c === 0 && g ? g[this.seg++ % g.length] : c; },   // 站著等有幾段的：每次停下來輪下一段
  // pressing：玩家正在長按（true／false；沒給就照速度猜）。長按就小跑，平常就用走的，除非用走的會太急
  // home：手繪站的位置（公尺）；v：登山客每秒幾公尺；want：要走還是要停；gd：地面 { lin 平順的高度, lvl 踏面的高度, stair 是不是階梯, edge 那一階從哪到哪 }
  step(dt, home, v, want, gd, pressing){
    const D = this.D, A = PET3D; dt = Math.min(dt, 0.1); this.home = home;
    if (Math.abs(home - this.s) > A.jump) { this.reset(home); if (want) this.enter(this.D.move, 0); }
    const back = this.k === 'idle' ? 0 : A.lags[D.id] || A.lag, err = home - back - this.s, vt = want ? clamp(v + err * A.gain, v * A.over[0], v * A.over[1] + 0.05) : 0; this.dev = this.s - home;
    const up = pressing == null ? own(D, 'up') * pace() : pressing ? -1 : A.rush[0] * D.clips[D.move].stride, down = pressing == null ? own(D, 'down') * pace() : pressing ? -1 : A.rush[1] * D.clips[D.move].stride;
    this.fast = want && (this.trot() ? v < down : v > up) ? this.fast + dt : 0;
    if (D.stand) { const T = A.two, b = want ? clamp(vt / D.clips.walk.stride / T.pace, 1, T.big) : 1; this.big += (b - this.big) * Math.min(1, dt * A.ease); }
    let left = dt;
    for (let g = 0; g < 60 && left > 1e-6; g++) {
      const C = D.clips[this.k], idle = this.k === 'idle';
      if (idle && want && err > -(A.lags[D.id] || A.lag) * 0.5) { this.go = this.c; this.enter(D.go(this.c), 0); continue; }
      const twin = !want && C.same && C.same[Math.round(this.c)]; if (twin) { this.enter(twin[0], twin[1]); this.go = -1; continue; }
      if (/^start/.test(this.k) && !want && this.c <= C.plant) { const c0 = this.c, s0 = this.s, dc = Math.min(c0, left * FPS * this.r); this.want = want; this.dt = dc / (FPS * this.r); this.c -= dc; left = c0 > dc ? 0 : left - dc / (FPS * this.r); this.s += advAt(C, this.c) - advAt(C, c0); this.feet(gd, 0); this.body(gd, this.s - s0); if (this.c <= 0) { this.enter('idle', Math.max(0, this.go)); this.go = -1; } continue; }   // 剛起步、四隻腳都還沒離地就要停：倒回去站好
      const halt = /^(stop|halt)/.test(this.k), sp = idle ? 0 : (advAt(C, this.c + 0.5) - advAt(C, Math.max(0, this.c - 0.5))) * FPS / (this.c < 0.5 ? 0.5 + this.c : 1) * (D.stand ? this.kx : 1);
      if (idle) this.r = 1; else if (halt || !want) this.r += ((C.r || 1) - this.r) * Math.min(1, left * A.ease) * (this.r > (C.r || 1) ? 1 : 0); else this.r = clamp(sp > 0.01 ? vt / sp : 1.5, A.rate.min, C.loop || !C.from || !/^start/.test(this.k) ? (C.loop ? 99 : A.rate.max * pace()) : A.rate.start * pace());
      if (D.stand && this.pl && this.pl.hi != null) this.r = Math.min(this.r, A.two.quick * pace());
      let dc = Math.min(left * FPS * this.r, idle ? 99 : A.fine), to = C.loop ? Infinity : C.len, nk = C.next;
      if (C.loop && !idle) for (const k in D.clips) { const f = D.clips[k].from; if (!f || f[0] !== this.k) continue;   // 等走到能接的那一格：停下來，或換走路、小跑
        if (/^(stop|halt)/.test(k) ? want || D.stand && !this.canStop(gd, D.clips[k]) : !want || this.fast < A.hold) continue; let e = f[1] - this.c; if (e < -1e-6) e += C.len; if (this.c + e < to) { to = this.c + e; nk = [k, 0]; } }
      const end = this.c + dc >= to; if (end) dc = Math.max(0, to - this.c); const c0 = this.c, s0 = this.s, sg = D.stand ? this.plan(gd) : 1; this.c += dc; left -= dc / (FPS * this.r);
      this.s += (advAt(C, this.c) - advAt(C, c0)) * sg * (1 + (Math.cos(this.th) - 1) * (1 - this.w));
      this.gd = gd; this.want = want; this.dt = dc / (FPS * this.r); this.feet(gd, dc); this.body(gd, this.s - s0);
      if (end) { if (/2/.test(nk[0]) && !/^(stop|halt)/.test(nk[0])) this.fast = 0; this.enter(nk[0], nk[1]); if (!/^start/.test(nk[0])) this.go = -1; } else if (C.loop) this.c %= C.len;
    }
  },
  trot(){ return this.k === 'trot' || this.k === 'w2t'; },
  // ── 兩腳站的 ──
  // 前面第一個往上的階邊在哪裡（reach 公尺內沒有就回 null）
  riser(gd, x){ let e = x; for (let n = 0; n < 9; n++) { e = gd.edge(e + 1e-4)[1]; if (e > x + PET3D.two.reach) return null; if (gd.lvl(e + 0.002) - gd.lvl(e - 0.002) > 0.02) return e; } return null; },
  // 停下來最多走多遠，腳尖才不會頂到上一階；不夠停就先跳上去再停
  canStop(gd, C){ const T = PET3D.two, d = C.adv[C.adv.length - 1]; if (this.leap) return false; const x = this.s, f = Math.max(...this.legs.map(L => L.on ? L.px : -1e9)), e = this.riser(gd, f), back = gd.stair(f) ? gd.edge(f)[0] + T.heel - x : -9; let k = Math.max(T.stop[1], Math.min(1, back / d)); if (e != null) k = Math.min(k, (e - T.near - x) / d); if (k < T.stop[0]) return false; this.sg = k; return true; },
  // 這一步要落在哪裡：離階邊還遠就照原本的步子；快到了把剩下的路平分成幾步，最後一步剛好停在階邊前面，下一步跳上去。回傳身體要走快（慢）幾倍才會剛好落在那裡
  plan(gd){
    const D = this.D, C = D.clips[this.k], T = PET3D.two; if (this.k === 'idle' || /^stop/.test(this.k)) { this.pl = null; return this.k === 'idle' ? 1 : this.sg * this.kx; }
    const n = C.paw[0].on.length, i = Math.floor(this.c) % n, fr = this.c - Math.floor(this.c), b = C.paw[0].to[i] <= C.paw[1].to[i] ? 0 : 1, p = C.paw[b], go = p.go[i] - (advAt(C, Math.floor(this.c) + fr) - advAt(C, Math.floor(this.c))), step = D.clips.walk.stride / 2;
    if (!this.pl || this.pl.b !== b) { const A = this.legs[b ^ 1], at = A.px == null ? this.s + C.paw[b ^ 1].x[i] : A.px, e = this.riser(gd, at), P = this.pl = { b, X:null }; if (e != null) { const d = e - T.tip - at; if (d < step * 0.5 && e + T.heel - this.home > T.ahead) { P.X = at; P.wait = 1; } else if (d < step * 0.5) { P.X = e + T.heel; P.lo = gd.lvl(e - 0.002); P.hi = gd.lvl(e + 0.002); P.n = clamp(p.to[i] - fr - T.end, 1, T.n); } else P.X = at + d / Math.max(1, Math.round(d / step)); } }
    const P = this.pl; P.rem = p.to[i] - fr; return P.X == null || go < 1e-4 ? this.kx : clamp((P.X - p.lx[i] * this.kx - this.s) / go * (P.hi == null || !this.leap ? 1 : ease(this.leap / T.fwd)), P.hi == null && !P.wait ? 0.3 : 0, 6);
  },
  feet2(gd, dc){
    const D = this.D, C = D.clips[this.k], T = PET3D.two, n = C.paw[0].on.length, f = Math.floor(this.c), i = C.loop ? f % n : Math.min(f, n - 1), j = C.loop ? (i + 1) % n : Math.min(i + 1, n - 1), fr = this.c - f, P = this.pl;
    let jump = P && P.hi != null; if (jump && C.paw[P.b].to[i] - fr > P.rem + 1) { jump = false; this.pl = null; }   // 落地了
    this.leap = jump ? clamp((P.n + T.end - (C.paw[P.b].to[i] - fr)) / P.n, 0, 1) : 0;
    if (this.legs[0].y == null) { const e = gd.edge(this.s); this.s = clamp(this.s, e[0] + T.heel, e[1] - T.tip); }   // 剛出現：站在踏面中間，不跨在階邊上
    const ft = Math.max(...this.legs.map(L => L.on ? L.px : -1e9)), t = this.leap, g = t > 0 ? P.lo + (P.hi - P.lo) * ease(t / clamp(T.high - (P.hi - P.lo - T.steep[0]) * T.steep[1], 0.5, T.high)) + T.up * 4 * t * (1 - t) : jump ? P.lo : gd.lvl(ft > -1e8 && gd.stair(ft) ? ft : this.s), sl = gd.stair(this.s) ? 0 : (gd.lin(this.s + 0.1) - gd.lin(this.s - 0.1)) / 0.2; this.sl = this.sl == null ? sl : this.sl + (sl - this.sl) * (1 - Math.exp(-dc / 8)); this.base = g - this.sl * (this.sl > 0 ? T.sink : T.lift); this.kx = clamp(1 - Math.abs(this.sl) * T.short, T.least, 1) * this.big;
    this.legs.forEach((L, q) => { const p = C.paw[q], c0 = p.x[i] + (p.x[j] - p.x[i]) * fr, x = this.s + c0 * this.kx, on = p.on[i] && !(t > 0 && t < 1) && !L.fly; L.sx = c0 * (this.kx - 1);
      if (L.y == null) { L.a = 0; const e = gd.edge(this.s), to = clamp(x, e[0] + T.heel, e[1] - T.near); if (p.on[i]) L.px = to; L.dx = to - x; L.y = L.y1 = gd.lvl(x + L.dx); L.d0 = L.dx; L.y0 = L.y; L.a0 = 0; }
      if (on) { if (!L.on || L.px == null) { if (L.px == null || L.on === 0) L.px = x + L.dx; }
        L.on = 1; L.dx = L.px - x; [L.a, L.y] = this.sole(gd, L.px); L.lv = L.nx = L.y; L.u = L.el = 0; L.d0 = L.dx; L.y0 = L.y; L.a0 = L.a; }
      else { if (L.on) { L.on = 0; L.fly = t > 0 && t < 1 ? 1 : 0; } if (!p.on[i]) L.fly = 0; L.el += dc; const rem = Math.max(0, p.to[i] - fr), xl = this.s + (p.go[i] + p.lx[i]) * this.kx, u = L.u = Math.max(L.u, L.el / Math.max(1e-3, L.el + rem)), k = ease(u), [na, nx] = this.sole(gd, P && P.X != null && P.b === q ? P.X : xl), up = this.lift2(u);
        L.dx = L.d0 * (1 - k) + (P && P.X != null && P.b === q ? clamp(P.X - xl, -0.12, 0.12) : 0) * k; L.y = t > 0 ? Math.max(L.y0, g) : jump ? L.y0 : Math.max(L.y0 + (nx - L.y0) * up, gd.lvl(x + L.dx)); if (t > 0) L.y0 = Math.max(L.y0, L.y); L.a = L.a0 * (1 - k) + na * k; } });
  },
  // 腳掌踩在 x：回傳斜幾度、多高。斜坡照腳跟到腳尖那一段的坡度；中間鼓起來的地方墊高，整個腳掌都不陷進去
  sole(gd, x){ if (gd.stair(x)) return [0, gd.lvl(x)]; const T = PET3D.two, h = [-T.heel, -T.heel / 2, 0, T.toe].map(d => [d, gd.lin(x + d)]), k = (h[3][1] - h[0][1]) / (T.toe + T.heel); return [Math.atan(k), Math.max(...h.map(v => v[1] - k * v[0]))]; },
  lift2(u){ return ease(u / PET3D.rise); },
  // 兩腳站的身體：直直的，跟著腳底下的地面；腿不夠長（太長）就慢慢放低（墊高）一點
  body2(gd, ds){
    const q0 = Math.exp(-Math.abs(ds) / PET3D.fit[0]), q1 = Math.exp(-Math.abs(ds) / PET3D.fit[1]); let a = 0, b = 0; for (const L of this.legs) if (L.on && L.off) { a = Math.min(a, L.fix); b = Math.max(b, L.fix); }
    this.fx[1] = clamp(this.fx[1] * q1 + (a < -5e-4 ? a : b) * (1 - q0), -PET3D.fit[2], PET3D.fit[2]); this.hF = this.hB = this.base + this.fx[1]; this.th = this.w = this.py = this.sh = 0; this.top = [this.hF, this.hB];
  },
  // ── 四隻腳的跳上階梯 ──
  // 前面那一階從哪裡起跳、落在哪裡（後腳的位置）：踏面夠長就走一段，不夠長就站在中間接著跳
  rung(gd, e){
    const Z = PET3D.leap, a = tread(gd, e - 1e-3)[0], up = x => gd.lvl(x + 0.002) - gd.lvl(x - 0.002), n = this.riser(gd, e + 1e-3), at = (b, f) => f - Z.front - b - Z.back < Z.walk ? (b + Z.back + f - Z.front) / 2 : null, K = up(a) > Z.min ? at(a, e) : null, L = n != null && up(n) > Z.min ? at(e, n) : null;
    return { e, a, n, K:K == null ? e - Z.front : K, L:L == null ? e + Z.back : L, lo:gd.lvl(e - 0.002), hi:gd.lvl(e + 0.002) };
  },
  hipAt(){ const h = this.D.hip - this.py; return [this.s - h * Math.sin(this.th) + this.sh, this.hB + this.py + h * Math.cos(this.th), this.th]; },
  // 現在能不能不接著跳、留在這一階走別的方向：腳都在地上（還沒起跳）才行，回 true；身體從現在的樣子慢慢放平
  land(){
    if (this.leap || this.legs.some(L => L.hop)) return false; const D = this.D, J = this.J; if (!J || J.g < 0.05) { this.J = null; return true; }
    if (J.g < 1 || J.t > 0.08) return false; const C = D.clips[this.k], n = C.paw[0].x.length, i = Math.min(Math.floor(this.c), n - 1), h = this.hipAt(); this.hold = [h[0] - this.s, h[1], h[2]]; this.ex = 1; this.J = null;
    this.legs.forEach((L, q) => { const x = this.s + C.paw[q].x[i]; L.x = x; L.on = 1; L.lv = L.nx = L.y0 = L.r0 = J.y0; L.tx = J.feet[q].xk; L.dx = L.d0 = L.d1 = L.tx - x; L.st = true; L.u = L.el = L.up = L.held = 0; L.at = null; L.off = 0; L.hop = C.paw[q].on[i] && Math.abs(L.dx) > PET3D.leap.near ? { flat:1, dx:L.dx, x1:0, lv:J.y0 + PET3D.leap.step, up:0, t:0 } : null; }); return true;
  },
  // 走到階邊：收攏腳、跳、落地。腳由這裡管的時候回傳 true
  jump(gd, dc){
    const D = this.D, Z = PET3D.leap, grip = (x, a, b) => clamp(x, a + Z.grip[0], Math.max(a + Z.grip[0], b - Z.grip[1])), dt = this.dt || 0; let J = this.J;
    if (J && J.t >= 1 && this.s >= J.L) { const x = this.riser(gd, J.e + 1e-3), R = x != null && gd.lvl(x + 0.002) - gd.lvl(x - 0.002) > Z.min ? this.rung(gd, x) : null, feet = J.feet;   // 落地了：接著跳下一階，或換回走路
      if (R && R.K <= this.s + 1e-6) { J = this.J = { ...R, g:1, t:0, s:this.s, from:null, feet:feet.map((w, q) => ({ x0:w.x1, y0:w.y1, xk:w.x1 })) }; this.aim(gd, J, grip); }
      else { this.J = null; this.wall = R ? R.e : 1e9; this.floor = J.e; this.ex = 1; this.hold = [J.L - this.s, J.y1 + D.hip - Z.low, J.th1]; const C = D.clips[this.k], i = Math.min(Math.floor(this.c), C.paw[0].x.length - 1) % C.paw[0].x.length;
        this.legs.forEach((L, q) => { const x = this.s + C.paw[q].x[i], to = inside([J.e, J.n == null ? 1e9 : J.n], x, PET3D.paw[D.legIx[q].k[0]]); L.x = x; L.on = 1; L.lv = L.nx = L.y0 = L.r0 = feet[q].y1; L.dx = L.d0 = L.d1 = feet[q].x1 - x; L.tx = feet[q].x1; L.st = true; L.u = L.el = L.up = L.held = 0; L.at = null; L.off = 0; L.hop = C.paw[q].on[i] && Math.abs(L.dx - to) > Z.near ? { flat:1, dx:L.dx, x1:to, lv:feet[q].y1 + Z.step, up:0, t:0 } : null; }); return false; } }
    if (!J) { const now = !this.top, x = this.riser(gd, this.s - Z.back - 0.3); let R = null; this.wall = 1e9; for (let e = x, n = 0; e != null && n < 4 && !R; n++) { if (gd.lvl(e + 0.002) - gd.lvl(e - 0.002) > Z.min) { const r = this.rung(gd, e); if (this.s < r.L) { if (this.s >= r.K - Z.ready[0]) R = r; this.wall = e; break; } } e = this.riser(gd, e + 1e-3); }
      if (!R) return false; J = this.J = { ...R, g:now ? 1 : 0, t:now && this.s > (R.K + R.L) / 2 ? 1 : 0, s:this.s, from:now ? null : this.hipAt() };
      J.feet = this.legs.map((L, q) => { const f = D.legIx[q].fore, to = J.K + (f ? D.span : 0), x = now || L.tx == null ? to : L.on && !L.hop ? L.tx : L.x + L.dx, y = now || L.lv == null ? J.lo : L.on ? L.lv : L.y0 + (L.nx - L.y0) * L.up, stay = !now && L.on && !L.hop && Math.abs(L.lv - gd.lvl(L.tx)) < 0.01; return { x0:x, y0:y, xk:grip(stay ? clamp(x, to - Z.near, to + Z.near) : to, J.a, J.e) }; }); this.aim(gd, J, grip); this.ex = 0; if (now) this.top = [J.lo, J.lo]; }
    J.g = clamp(J.g + Math.max((this.s - J.s) / Z.ready[0], dt / Z.ready[1]), 0, 1); J.s = this.s;
    this.rl = clamp(this.rl + (this.want && this.k !== 'idle' || J.t > 0 && J.t < 1 ? dt : -dt) / Z.rear[3], 0, 1);
    if (J.g >= 1 && (J.t > 0 || this.want && this.k !== 'idle')) { const to = (this.s - J.K - Z.hold) / (J.L - J.K - 2 * Z.hold); J.t = clamp(to, J.t + (J.t > 0 ? dt / Z.quick[1] : 0), J.t + dt / Z.quick[0]); J.t = clamp(J.t, 0, 1); }
    this.legs.forEach((L, q) => { const w = J.feet[q], f = D.legIx[q].fore, a = f ? 0 : Z.lift, b = f ? Z.land : 1, down = J.t >= b && J.t > 0; w.u = clamp((J.t - a) / (b - a), 0, 1); const step = J.g < 1 && Math.abs(w.xk - w.x0) + Math.abs(w.y0 - w.yk) > 1e-3; L.hop = null; L.st = true; L.off = 0; w.up = f ? (down ? J.r1 : J.r0) * this.rl : 0;
      L.on = !step && w.up < 0.05 && (w.u <= 0 || down) ? 1 : 0; L.u = step ? J.g : w.u; L.lv = L.nx = L.y0 = L.r0 = down ? w.y1 : w.yk; L.tx = down ? w.x1 : w.xk; L.dx = 0; });
    this.jw = Math.max(this.jw, ease(J.g)); return this.st = true;
  },
  // 起跳、落地時四隻腳踩的位置和那裡的地面高度；前後腳一高一低（階梯接著斜坡），身體跟著斜
  aim(gd, J, grip){ const D = this.D; J.feet.forEach((w, q) => { w.x1 = grip(J.L + (D.legIx[q].fore ? D.span : 0), J.e, J.n == null ? 1e9 : J.n); w.y1 = gd.lvl(w.x1); w.yk = gd.lvl(w.xk); });
    const tilt = y => { const m = f => { let a = 0, n = 0; J.feet.forEach((w, q) => { if (D.legIx[q].fore === f) { a += w[y]; n++; } }); return a / n; }, a = m(true), b = m(false); return [b, Math.atan((a - b) / D.span)]; }; [J.y0, J.th0] = tilt('yk'); [J.y1, J.th1] = tilt('y1');
    const Z = PET3D.leap, rear = e => ease((gd.lvl(e + 0.002) - gd.lvl(e - 0.002) - Z.rear[0]) / (Z.rear[1] - Z.rear[0])); J.r0 = rear(J.e); J.r1 = J.n != null && this.rung(gd, J.n).K <= J.L + 1e-6 ? rear(J.n) : 0; },
  // 跳的時候身體在哪裡：先蹲低，往上抬、前面抬高，再往前，落地前放平
  fly(gd){
    const D = this.D, J = this.J, Z = PET3D.leap, t = J.t, h = J.y1 - J.y0, low = Z.low * (1 - ease(t / Z.lift) + ease((t - Z.land) / (1 - Z.land)));
    let p = [J.K + (J.L - J.K) * ease((t - Z.fwd) / (1 - Z.fwd)), J.y0 + h * ease((t - 0.08) / (Z.high - 0.08)) + Z.up * 4 * t * (1 - t) + D.hip - low, Math.min(Z.lean[1], Math.atan(h / D.span) * Z.lean[0]) * ease(t / 0.3) * (1 - ease((t - 0.4) / (Z.land - 0.4)))]; const r0 = Math.max(J.th0, J.r0 * this.rl * Z.rear[2]), r1 = Math.max(J.th1, J.r1 * this.rl * Z.rear[2]); p[2] = Math.max(p[2], r0 * (1 - ease(t / 0.3)) + r1 * ease((t - 0.4) / (Z.land - 0.4)));
    if (J.from && J.g < 1) { const k = ease(J.g), F = J.from; p = [F[0] + (p[0] - F[0]) * k, F[1] + (p[1] - F[1]) * k, F[2] + (p[2] - F[2]) * k]; }
    this.sit(p); const B = own(D, 'belly'), c = Math.cos(this.th), s = Math.sin(this.th); let need = 0;
    for (const [u, y] of D.under) { const x = p[0] + u * c - (y - D.hip) * s; need = Math.max(need, gd.lvl(x) + B.gap - (p[1] + (y - D.hip) * c + u * s)); }
    if (need > 0 && t > 0 && t < 1) { p[1] += need * Math.min(1, t / 0.15, (1 - t) / 0.1); this.sit(p); }
    this.bx = this.bk = 0; this.fx = [0, 0]; this.top = [this.hF, this.hB];
  },
  // 屁股的關節放在 p（路上幾公尺、多高），身體斜 p[2]
  sit(p){ const D = this.D; this.py = D.hip; this.th = p[2]; this.sh = p[0] - this.s; this.hB = p[1] - D.hip; this.hF = this.hB + Math.tan(p[2]) * D.span; },
  // 每隻腳現在踩的那一塊多高（lv）、下一腳要踩多高（nx）、腳抬到哪了（u：0 剛離地、1 踩下去）
  feet(gd, dc){
    if (this.D.stand) return this.feet2(gd, dc);
    if (this.jump(gd, dc)) return;
    const C = this.D.clips[this.k], i = Math.min(Math.floor(this.c), C.paw[0].x.length - 1) % C.paw[0].x.length; let st = false;
    const D = this.D; this.legs.forEach((L, q) => { const A = PET3D.paw[D.legIx[q].k[0]], p = C.paw[q], fr = this.c - Math.floor(this.c), n = p.x.length, x = this.s + p.x[i] + (p.x[C.loop ? (i + 1) % n : Math.min(i + 1, n - 1)] - p.x[i]) * fr; L.x = x;
      if (!p.on[i] && L.hop) { L.lv += (L.hop.lv - L.lv) * L.hop.up; L.d0 = L.dx; L.hop = null; }
      if (p.on[i]) { if (!L.on || L.lv == null) { L.dx = L.lv == null ? inside(gd.stair(x) ? tread(gd, x) : null, x, A) : L.d1; L.lv = gd.lvl(x + L.dx); L.st = gd.stair(x + L.dx); } else if (!L.st && !L.hop) L.lv = gd.lvl(x + L.dx); L.on = 1; L.nx = L.y0 = L.r0 = L.lv; L.u = L.el = L.up = L.held = 0; L.d0 = L.d1 = L.dx; L.tx = x + L.dx; }
      else { if (L.lv == null) L.lv = L.nx = gd.lvl(x); if (L.on) { L.y0 = L.r0 = L.nx = L.lv; L.ub = 0; } L.on = 0; L.el += dc; const rem = Math.max(0, p.rem[i] - (fr)), x0 = this.s + p.land[i], xl = Math.min(Math.max(x0, this.floor + A[0]), this.wall - A[2]); L.u = Math.max(L.u, L.el / Math.max(1e-3, L.el + rem)); L.ns = gd.stair(xl);
        const kept = L.u > 0.5 && L.at && Math.abs(L.at.xl - xl) < 0.02;   // 抬過一半就不再改踩哪一階（停下來、換動作時落點真的變了才改）
        let e = kept ? L.at.e : L.ns || L.st ? tread(gd, xl) : null; if (!kept && e && e[1] < this.wall - 1e-3 && e[1] - xl < A[2] && gd.lvl(e[1] + 0.01) > gd.lvl(xl) + 0.02) e = tread(gd, e[1] + 0.01);   // 太靠近上一階：直接跨上去
        const mt = this.legs[q ^ 1]; if (!kept && e && mt.tx != null && mt.tx > e[1] && gd.lvl(mt.tx) > gd.lvl(xl) + 0.02) e = tread(gd, mt.tx);   // 旁邊那隻腳已經在上一階：跟上去
        if (!kept) L.at = { xl, e };
        L.d1 = inside(e, xl, A) + xl - x0;
        L.tx = x0 + L.d1; const nx = gd.lvl(L.tx); if (Math.abs(nx - L.nx) > 0.005 && L.u > 0) { L.y0 += (L.nx - L.y0) * L.up; L.r0 += (L.nx - L.r0) * this.lift(L); L.ub = Math.min(L.u, 0.8); L.up = 0; }   // 抬到一半改踩別階：從現在的高度接過去，身體和腳都不會跳一下
        L.nx = nx; const rise = nx - L.y0;
        L.up = Math.max(L.up, Math.min(this.lift(L), rise > 0.01 && this.top ? clamp((this.top[D.legIx[q].fore ? 0 : 1] + PET3D.fold - L.y0) / rise, 0, 1) : 1));
        const want = L.d0 + (L.d1 - L.d0) * ease(L.u), stop = e && rise > 0.01 && L.up < 0.97 && x + L.dx < e[0] ? e[0] - A[1] - x : 9;   // 還沒抬到夠高：先停在階邊前面，抬過了再往前伸
        L.dx = want > stop ? Math.min(L.dx, stop) : L.dx + (want - L.dx) * Math.min(1, L.held ? dc / Math.max(dc, rem * 0.6) : 1); if (want > stop) L.held = 1; }
      if (L.st || !L.on && L.ns || L.hop || Math.abs(L.dx) > 1e-3) st = true; });   // 腳還踩在挪過的地方：先不換回平地的算法，不然腳會滑回去
    // 一階很高，兩隻腳不能一上一下站著：一隻跨上去，身體抬高時另一隻跟著跳上同一階，踩在旁邊
    this.legs.forEach((L, q) => { const m = this.legs[q ^ 1], A = PET3D.paw[D.legIx[q].k[0]]; if (!L.on || !this.top) return; if (!L.hop && L.lv != null && m.tx != null && m.nx > L.lv + 0.02 && m.tx > L.tx && (m.st || m.ns)) { const e = gd.edge(m.tx)[0]; if (L.tx < e) { const x1 = Math.max(L.dx, e + A[0] - L.x); L.hop = { dx:L.dx, x1, lv:gd.lvl(L.x + x1), e, up:0, t:0 }; } } const h = L.hop; if (!h) return;
      if (h.flat) { h.t = clamp(h.t + dc / PET3D.hop, 0, 1); h.up = Math.sin(Math.PI * h.t); L.dx = h.dx + (h.x1 - h.dx) * ease(h.t); L.tx = L.x + L.dx; if (h.t >= 1) { L.hop = null; L.d0 = L.d1 = L.dx; } return; }   // 跳完落地的腳離走路該踩的地方太遠：小小抬一下挪過去
      const t = h.t = clamp(m.on ? h.t + dc / PET3D.hop : Math.max(h.t, (m.u - 0.15) / 0.85), 0, 1), x1 = h.x1, stop = h.e - A[1] - L.x; h.up = Math.max(h.up, Math.min(ease(t / 0.65), clamp((this.top[D.legIx[q].fore ? 0 : 1] + PET3D.fold - L.lv) / (h.lv - L.lv), 0, 1)));
      const want = h.dx + (x1 - h.dx) * ease((t - 0.3) / 0.7); L.dx = h.up < 0.97 ? Math.max(h.dx, Math.min(want, Math.max(stop, h.dx))) : want; if (t >= 1 && h.up > 0.97) { L.lv = L.nx = L.y0 = L.r0 = h.lv; L.dx = x1; L.tx = L.x + x1; L.st = gd.stair(L.tx); L.hop = null; } });
    this.st = st;
  },
  // 這一腳跨到現在，肩膀（屁股）該抬到幾成
  lift(L){ return L.on ? 1 : ease((L.u - L.ub) / (1 - L.ub) / PET3D.rise); },
  body(gd, ds){
    if (this.J) { this.w += (1 - this.w) * (1 - Math.exp(-Math.abs(ds) / PET3D.turnIn)); return this.fly(gd); }
    this.walk(gd, ds); if (!(this.ex > 0)) return;
    this.ex = Math.max(0, this.ex - Math.max(Math.abs(ds) / PET3D.leap.off, this.k === 'idle' ? this.dt * 2 : 0)); const k = this.jw = ease(this.ex), n = this.hipAt(), F = this.hold; if (this.ex > 0) this.sit([n[0] + F[0] * k, n[1] + (F[1] - n[1]) * k, n[2] + (F[2] - n[2]) * k]);   // 跳完換回走路：身體慢慢接過去
  },
  walk(gd, ds){
    const D = this.D, now = !this.top, p0 = [this.hF, this.hB], part = m => now ? 1 : 1 - Math.exp(-Math.abs(ds) / m);   // now：剛站過來，直接擺好
    this.w += ((this.st ? 1 : 0) - this.w) * part(PET3D.turnIn); if (this.w < 0.002) this.w = 0;
    if (D.stand) return this.body2(gd, ds);
    const lin = [gd.lin(this.s + D.span), gd.lin(this.s)], K = PET3D.kink, kink = Math.max(0, ...[-K[0], K[0], D.span - K[0], D.span + K[0]].map(d => gd.lin(this.s + d) - lin[1] - (lin[0] - lin[1]) * d / D.span)) - K[1]; if (kink > 0) { lin[0] += kink; lin[1] += kink; } const h = [-1e9, -1e9]; this.legs.forEach((L, q) => { const z = D.legIx[q].fore ? 0 : 1; h[z] = Math.max(h[z], L.r0 + (L.nx - L.r0) * this.lift(L)); });
    this.top = [lin[0] + (h[0] - lin[0]) * this.w, lin[1] + (h[1] - lin[1]) * this.w];
    const q0 = Math.exp(-Math.abs(ds) / PET3D.fit[0]), q1 = Math.exp(-Math.abs(ds) / PET3D.fit[1]);   // 上一格有腿伸得太長、折得太短：肩膀或屁股慢慢放低、墊高，之後再慢慢回來
    for (const z of [0, 1]) { let a = 0, b = 0; this.legs.forEach((L, q) => { if (D.legIx[q].fore === (z === 0) && L.on && !L.hop && L.off) { a = Math.min(a, L.fix); b = Math.max(b, L.fix); } }); this.fx[z] = clamp(this.fx[z] * q1 + (a + b) * (1 - q0), -PET3D.fit[2], PET3D.fit[2]); h[z] += this.fx[z]; }
    const up = Math.max(0, h[0] - h[1]); h[0] -= Math.min(PET3D.give[0], up / 2); h[1] -= Math.min(PET3D.give[1], up / 2);
    this.hF = lin[0] + (h[0] - lin[0]) * this.w; this.hB = lin[1] + (h[1] - lin[1]) * this.w; this.th = Math.atan2(this.hF - this.hB, D.span);
    let sx = 0; for (const L of this.legs) sx += L.dx / 4; this.bx += (sx * PET3D.carry - this.bx) * part(PET3D.turnIn);   // 腳往前挪了，身體跟著挪一些
    this.py = this.w * D.hip; const lean = () => { this.sh = this.w * (this.bx + this.bk + D.span * 0.5 * (1 - Math.cos(this.th))); };
    const R = PET3D.back, toe = this.s + D.under[D.under.length - 1][0] + this.bx + own(D, 'belly').near[2], ahead = this.w && gd.stair(toe) && gd.lvl(toe) > this.legs.reduce((m, L, q) => D.legIx[q].fore ? Math.max(m, L.lv, L.nx) : m, -1e9) + 0.02 ? toe - gd.edge(toe)[0] + own(D, 'belly').gap : 0;
    let bk = -ahead; if (!ahead) { let a = 0, b = 0; for (const L of this.legs) if (L.on && !L.hop && L.off) { a = Math.min(a, L.far); b = Math.max(b, L.far); } bk = this.bk + (a + b) * R[0]; }
    bk = clamp(bk, -R[1], R[1]); this.bk += ((ahead || Math.abs(bk) > Math.abs(this.bk) ? bk : 0) - this.bk) * (now ? 1 : 1 - Math.exp(-Math.abs(ds) / PET3D.fit[ahead || Math.abs(bk) > Math.abs(this.bk) ? 0 : 1])); lean();   // 坡：繞著腳底斜；階梯：繞著屁股的關節斜，肩膀還在前腳正上方
    const tread = this.legs.reduce((m, L, q) => D.legIx[q].fore && L.on && !L.hop ? Math.max(m, L.lv) : m, -1e9);
    if (this.w > 0) for (let n = 0; n < 6; n++) {   // 肚子會碰到階邊：看碰在身體的前面還是後面，那一頭抬高多一點
      const B = own(D, 'belly'), c = Math.cos(this.th), s = Math.sin(this.th); let need = 0, k = 0;
      for (const [u, y] of D.under) { const x = this.s + u * c - (y - this.py) * s + this.sh, h = this.hB + this.py + (y - this.py) * c + u * s; let g = -1e9; for (const d of B.near) g = Math.max(g, gd.lvl(x + d) - d * B.slope, gd.lvl(x - d) - d * B.slope); if (g + B.gap - h > need) { need = g + B.gap - h; k = clamp(u / D.span, 0, 1); } }
      const y = this.hB + this.py + (D.sho - this.py) * c + D.span * s; if (tread + PET3D.low[0] - y > need) { need = tread + PET3D.low[0] - y; k = PET3D.low[1]; }
      if (need < 5e-4) break; const q = need * this.w / (k * k + (1 - k) * (1 - k)); this.hF += q * k; this.hB += q * (1 - k); this.th = Math.atan2(this.hF - this.hB, D.span); lean();
    }
    if (!now && this.w > 0) { const at = f => this.hB * (1 - f) + p0[1] * f + this.py + (D.sho - this.py) * Math.cos(this.th) + D.span * Math.sin(this.th), m = Math.abs(ds) * PET3D.climb * Math.min(PET3D.low[4], 1 + PET3D.low[3] * Math.max(0, PET3D.low[2] + tread - at(1))), go = (v, v0) => clamp(v, v0 - m, v0 + m); this.hF = go(this.hF, p0[0]); this.hB = go(this.hB, p0[1]); this.th = Math.atan2(this.hF - this.hB, D.span); lean(); }   // 肚子快碰到階邊、換踩另一階那一刻，身體不一格抬上去
  },
  // 擺姿勢：每根骨頭在「牠自己」座標裡的轉角 W、關節位置 O；整隻的高度 hB、傾斜 th 另外給畫圖的人用
  pose(){
    const gd = this.gd;
    const D = this.D, Q = [], P = [], W = [], O = []; local(D, this.k, this.c, Q, P); world(D, Q, P, W, O);
    const n = D.keep.length, go = this.go >= 0 && /^start/.test(this.k) && this.c < n, J = this.J, w = J || this.ex > 0 ? 1 : this.w; let paws = D.legIx.map(l => [W[l.b[2]], O[l.b[2]], W[l.b[3]], O[l.b[3]]]);
    const bend = D.legIx.map(l => sub(O[l.b[1]], O[l.b[0]]).map((v, i) => v - (O[l.b[2]][i] - O[l.b[0]][i]) * 0.5));
    const cut = go || w > 0 || D.stand;
    if (D.stand && this.sl < 0) { const T = PET3D.two, a = Math.min(-this.sl * T.lean[0], T.lean[1]), n = D.spine.length, W0 = D.back.map(b => W[b]); D.back.forEach((b, i) => { const p = D.par[b]; O[b] = add(O[p], qrot(W[p], P[b])); W[b] = qmul(rx(a * D.backK[i] / n), W0[i]); }); }   // 下陡坡：上半身往後靠一點
    if (go) { const q2 = [], p2 = [], i = Math.floor(this.c), k0 = D.keep[i][1], k1 = i + 1 < n ? D.keep[i + 1][1] : 0, t = k0 + (k1 - k0) * (this.c - i); local(D, 'idle', this.go + this.c, q2, p2); for (const b of D.main) { Q[b] = qmix(Q[b], q2[b], t); P[b] = vmix(P[b], p2[b], t); } world(D, Q, P, W, O); }
    if (this.jw > 0 && !D.stand) { const A = D.calm || (D.calm = (q => { const p = [], W = [], O = []; local(D, 'idle', 0, q, p); world(D, q, p, W, O); return { Q:q, P:p, W, O }; })([])), t = this.k === 'idle' ? 0 : this.jw; for (const b of D.main) { Q[b] = qmix(Q[b], A.Q[b], t); P[b] = vmix(P[b], A.P[b], t); } world(D, Q, P, W, O); }   // 跳的時候身體用站著的樣子，腿另外擺
    const wn = D.stand ? 1 : w;
    if (wn > 0) { const a0 = -Math.sign(this.th) * Math.min(Math.abs(this.th) * PET3D.look[0], PET3D.look[1]) * w, W0 = D.neck.map(b => W[b]), V = PET3D.nod, Z = PET3D.leap, c = Math.cos(this.th), s = Math.sin(this.th);
      const set = a => D.neck.forEach((b, i) => { const p = D.par[b]; O[b] = add(O[p], qrot(W[p], P[b])); W[b] = qmul(rx(a * D.neckK[i]), W0[i]); });
      const hit = a => { set(a0 + a); return D.face.some(([b, v]) => { const p = add(O[b], qrot(W[b], v)), u = D.hindZ - p[2], y = p[1] - this.py; return gd.lvl(this.s + u * c - y * s + this.sh + V.gap) > this.hB + this.py + y * c + u * s; }); };
      let k = 0; if (gd && hit(0)) { let lo = 0; const top = D.stand ? V.max : Z.nod; for (k = 0.1; k < top && hit(k); k += 0.1) lo = k; for (let n = 0; n < 5; n++) { const m = (lo + k) / 2; if (hit(m)) lo = m; else k = m; } }   // 剛好讓開就好，不多抬
      this.nod = Math.max(k, this.nod * Math.exp(-Math.abs(this.s - this.ns) / V.back)) * wn; this.ns = this.s; set(a0 + this.nod); }
    if (D.hang && w > 0 && gd) {   // 垂著的長尾巴：身體斜著時照身體轉回來幾成，還會碰到階梯就再抬高，剛好讓開
      const V = PET3D.tail, B = D.hang, W0 = B.map(b => W[b]), c = Math.cos(this.th), s = Math.sin(this.th), a0 = -this.th * V.keep * w, set = a => B.forEach((b, i) => { const p = D.par[b]; O[b] = add(O[p], qrot(W[p], P[b])); W[b] = qmul(rx(a0 + a * Math.min(1, (i + 1) / V.soft)), W0[i]); });
      const hit = a => { set(a); return D.drop.some(([n, v]) => { const p = add(O[B[n]], qrot(W[B[n]], v)), u = D.hindZ - p[2], y = p[1] - this.py; return gd.lvl(this.s + u * c - y * s + this.sh) + V.gap > this.hB + this.py + y * c + u * s; }); };
      let k = 0; if (hit(0)) { let lo = 0; for (k = 0.1; k < V.max && hit(-k); k += 0.1) lo = k; for (let n = 0; n < 5; n++) { const m = (lo + k) / 2; if (hit(-m)) lo = m; else k = m; } }
      this.tl = Math.max(k, this.tl * Math.exp(-Math.abs(this.s - this.ts) / V.back)) * w; this.ts = this.s; set(-this.tl); }
    if (cut) D.legIx.forEach((l, q) => {
      let [q3, a, q4, t4] = paws[q]; const L = this.legs[q], H = O[l.b[0]];
      if (D.stand) { const off = L.y - this.hB, y0 = v => [v[0], v[1] + off, v[2] - L.dx - L.sx], pv = [t4[0], off, t4[2] - L.dx - L.sx], tl = v => add(pv, qrot(rx(L.a), sub(y0(v), pv))); a = tl(a); t4 = tl(t4); q3 = qmul(rx(L.a), q3); q4 = qmul(rx(L.a), q4);
        const r = D.reach[l.k], m0 = len(sub(a, H));
        if (!this.leap && (m0 < r[0] || m0 > r[1])) { const w0 = m0 < r[0] ? r[0] : r[1], z = D.tip[l.k], up = rx(-L.a), now = pitch(qrot(up, sub(a, t4)), [0, 0, 0]), far = m0 < r[0] ? Math.max(0, now - Math.max(z[0], pitch(D.rest[l.b[2]], D.rest[l.b[3]]))) : Math.min(0, now - z[1]), turn = v => { const q = rx(v); return add(pv, qrot(q, sub(a, pv))); };   // 腿太短、太長：先放低、踮高腳跟，腳掌還是貼著地
          let lo = 0, hi = 1; if ((len(sub(turn(far), H)) - w0) * (m0 - w0) < 0) for (let n = 0; n < 12; n++) { const c = (lo + hi) / 2; if ((len(sub(turn(far * c), H)) - w0) * (m0 - w0) > 0) lo = c; else hi = c; } const v = far * hi; a = turn(v); q3 = qmul(rx(v), q3); }
        const d = sub(a, H), m = len(d), g = clamp(m, r[0], r[1]); if (Math.abs(g - m) > 2e-4) { const v = mul(d, g / m - 1); if (v[1] > 0) { a = add(a, v); t4 = add(t4, v); } /* 太近：腳掌留在地面，膝蓋多折一點，不把腳往地裡推 */ L.off = len(v); L.fix = -v[1]; } else L.off = L.fix = 0; }
      if (J) [a, q3, t4, q4] = this.tuck(l, J.feet[q], H);
      else if (w > 0) {   // 階梯：腳掌照平的踩在那一階上，換到傾斜的身體座標裡
        const off = (L.hop ? L.lv + (L.hop.lv - L.lv) * L.hop.up : L.on ? L.lv : L.y0 + (L.nx - L.y0) * L.up) - this.hB - this.py, c = Math.cos(this.th), s = Math.sin(this.th), z0 = D.hindZ, inv = rx(-this.th), f = v => { const d = z0 - v[2] + L.dx - this.sh, y = v[1] + off; return [v[0], this.py - d * s + y * c, z0 - (d * c + y * s)]; }, a2 = f(a), r = D.reach[l.k];
        a = vmix(a, a2, w); t4 = vmix(t4, f(t4), w); q3 = qmix(q3, qmul(inv, q3), w); q4 = qmix(q4, qmul(inv, q4), w);
        let d = sub(a, H), m = len(d), g = clamp(m, r[0], r[1]); const bent = m < r[0], bent0 = [a, q3, t4];
        if (g !== m) {   // 伸不到：腳尖留在原地，先踮腳（或放平），最多到原本動作裡有過的角度
          const p0 = pitch(paws[q][1], paws[q][3]), e = sub(a, t4), turn = f => add(t4, qrot(rx(f), e)), miss = f => Math.abs(len(sub(turn(f), H)) - g); let f = 0;
          for (const end of [D.tip[l.k][0] - p0, D.tip[l.k][1] - p0]) { let lo = 0, hi = end; for (let n = 0; n < 9; n++) { const a1 = lo + (hi - lo) / 3, a2 = hi - (hi - lo) / 3; if (miss(a1) < miss(a2)) hi = a2; else lo = a1; } const x = (lo + hi) / 2; if (miss(x) < miss(f) - 1e-5) f = x; }
          a = turn(f); q3 = qmul(rx(f), q3); d = sub(a, H); m = len(d); g = clamp(m, r[0], r[1]);
        }
        if (Math.abs(g - m) > 2e-4) { const up = [0, c, -s], b = dot(d, up), e = b * b - m * m + g * g, k = e > 0 ? -b + (b < 0 ? -1 : 1) * Math.sqrt(e) : 0, fw = [0, s, c], bf = dot(d, fw), ef = bf * bf - m * m + g * g, kf = ef > 0 ? -bf + Math.sign(bf) * Math.sqrt(ef) : 0, v = e > 0 && Math.abs(k) < PET3D.fold ? mul(up, k) : ef > 0 && bf ? mul(fw, kf) : mul(d, g / m - 1); a = add(a, v); t4 = add(t4, v); L.off = len(v); L.fix = -dot(v, up); L.far = dot(sub(a, H), [0, -s, -c]) * Math.min(1, L.off / 0.03); } else L.off = 0;   // fix：身體要墊高（放低）多少，這隻腳才剛好踩到
        if (bent || L.off && dot(sub(a, bent0[0]), [0, c, -s]) < -1e-4) [a, q3, t4] = bent0;   // 太近：腳掌留在踏面上，膝蓋多折一點；不管怎麼樣都不把腳往踏面下面推
        d = sub(a, H); m = len(d); if (m > r[1]) { const v = mul(d, r[1] / m - 1); a = add(a, v); t4 = add(t4, v); }   // 腿再怎麼樣都不超過原本動作的最長
      }
      let bd = bend[q]; if (w > 0 && l.fore && this.gd) { const c = Math.cos(this.th), s = Math.sin(this.th), R = own(D, 'splay'), side = Math.sign(D.rest[l.b[0]][0]) * len(bd), open = f => add(mul(bend[q], Math.cos(f)), [side * Math.sin(f), 0, 0]);
        const hit = f => { const k = knee(l.b, a, O, open(f)), u = D.hindZ - k[2], y = k[1] - this.py; return this.gd.lvl(this.s + u * c - y * s + this.sh + R[2]) + R[0] > this.hB + this.py + y * c + u * s; };
        if (hit(0)) { let lo = 0, hi = R[1]; for (let n = 0; n < 6; n++) { const m = (lo + hi) / 2; if (hit(m)) lo = m; else hi = m; } bd = open(hi * w); } }
      solve(l.b, a, q3, t4, q4, W, O, bd);
    });
    helpers(D, W, O);
    return { W, O };
  },
  // 跳的時候一隻腳放哪裡：踩著、收起來、伸出去踩下一階
  tuck(l, w, H){
    const D = this.D, J = this.J, Z = PET3D.leap, A = D.calm, c = Math.cos(this.th), s = Math.sin(this.th), a0 = A.O[l.b[2]], t0 = A.O[l.b[3]], K = Z.tuck[l.k[0]], r = D.reach[l.k], out = v => { const u = D.hindZ - v[2], y = v[1] - this.py; return [this.s + u * c - y * s + this.sh, this.hB + this.py + y * c + u * s]; }, back = (x, y) => { const d = x - this.s - this.sh, e = y - this.hB - this.py; return [this.py - d * s + e * c, D.hindZ - (d * c + e * s)]; };
    const hang = l.fore ? [J.r0 * this.rl, J.r1 * this.rl] : [0, 0], h0 = ease(J.g) * hang[0], fold = out([0, H[1] - K[0], H[2] - K[1]]), lift = (x, y, k) => [x + (fold[0] - x) * k, y + (fold[1] - y) * k];
    const free = (e, y) => e - Z.grip[1] + Math.max(0, y - this.gd.lvl(e + 0.002) - t0[1] + 0.04) * 6;   // 腳還沒抬過階邊以前，不伸進那一階裡
    let X, Y, turn = 0; const u = w.u;
    if (J.g < 1) { const k = ease(J.g), go = Math.abs(w.xk - w.x0) + Math.abs(w.y0 - w.yk) > 1e-3; X = w.x0 + (w.xk - w.x0) * k; Y = w.y0 + (w.yk - w.y0) * k + t0[1] + (go ? Z.step * Math.sin(Math.PI * J.g) : 0); [X, Y] = lift(X, Y, h0); turn = K[2] * h0; }
    else if (u <= 0) { [X, Y] = lift(w.xk, w.yk + t0[1], h0); turn = K[2] * h0; } else if (u >= 1) { [X, Y] = lift(w.x1, w.y1 + t0[1], hang[1]); turn = K[2] * hang[1]; }
    else { const k1 = h0 + (1 - h0) * ease(u / 0.45), k2 = (1 - hang[1]) * ease((u - 0.5) / 0.5); [X, Y] = lift(w.xk, w.yk + t0[1], k1); X += (w.x1 - X) * k2; Y += (w.y1 + t0[1] - Y) * k2; turn = K[2] * k1 * (1 - k2); }
    if (u < 1) X = Math.min(X, free(J.e, Y)); if (J.n != null) X = Math.min(X, free(J.n, Y)); if (u > 0 && u < 1) Y = Math.max(Y, Math.max(this.gd.lvl(X - 0.03), this.gd.lvl(X + Z.grip[1] - 0.01)) + t0[1]);
    const put = (x, y, z) => { const p = back(y, z); return [x, p[0], p[1]]; }, e = qrot(rx(turn), sub(a0, t0)), q = rx(turn - this.th); let t4 = put(t0[0], X, Y), a = put(a0[0], X - e[2], Y + e[1]); const d = sub(a, H), m = len(d), g = clamp(m, r[0] * Z.least, r[1]);
    if (g !== m) { const v = mul(d, g / m - 1); a = add(a, v); t4 = add(t4, v); }
    return [a, qmul(q, A.W[l.b[2]]), t4, qmul(q, A.W[l.b[3]])];
  }
};
// 兩節腿：腳踝放在 a，膝蓋（手肘）照原本彎的那一邊
function knee(b, a, O, bend){
  const H = O[b[0]], l1 = len(sub(O[b[1]], H)), l2 = len(sub(O[b[2]], O[b[1]])), d = sub(a, H), m = Math.min(len(d), (l1 + l2) * 0.9995), n = mul(d, 1 / len(d)), e = sub(bend, mul(n, dot(bend, n))), x = (m * m + l1 * l1 - l2 * l2) / (2 * m), y = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  return add(H, add(mul(n, x), mul(e, y / Math.max(1e-6, len(e)))));
}
function solve(b, a, q3, t4, q4, W, O, bend){
  const H = O[b[0]], K = O[b[1]], A = O[b[2]], k = knee(b, a, O, bend);
  W[b[0]] = qmul(qfrom(sub(K, H), sub(k, H)), W[b[0]]); W[b[1]] = qmul(qfrom(sub(A, K), sub(a, k)), W[b[1]]); O[b[1]] = k; O[b[2]] = a; W[b[2]] = q3; O[b[3]] = t4; W[b[3]] = q4;
}
// 腳挪 v：大腿、小腿只轉不拉長。伸不到就只挪到伸得到的地方：腳寧可滑一點，也不拉長腿
function nudge(D, l, v, W, O){
  const [h, k, f, t] = l.b, H = O[h], A = O[f], full = (len(sub(O[k], H)) + len(sub(A, O[k]))) * 0.9995, m0 = len(sub(A, H)), R = D.reach && D.reach[l.k] || [m0, full], lo = Math.min(m0, R[0]) * 0.8, hi = Math.min(full, Math.max(m0, R[1]));
  const bend = sub(O[k], mul(add(H, A), 0.5)); let a = add(A, v), t4 = add(O[t], v);
  const d = sub(a, H), m = len(d), g = clamp(m, lo, hi); if (g !== m) { const u = mul(d, g / m - 1); a = add(a, u); t4 = add(t4, u); }
  solve(l.b, a, W[f], t4, W[t], W, O, bend);
}
// 關節旁邊的小骨頭：跟著前後兩根各一半
function helpers(D, W, O){ for (const [b, p, c] of D.helpIx || []) { const q = W[b] = qmix(W[p], W[c], 0.5), r = D.rest; O[b] = mul(add(add(O[p], qrot(W[p], sub(r[b], r[p]))), add(O[c], qrot(W[c], sub(r[b], r[c])))), 0.5); } }
// 每根骨頭的 3×4 矩陣，直接換到鏡頭座標：at ＝ { x, y, z（後腳中間的位置，離鏡頭多遠）, yaw }
function matrices(D, pose, B, at, out){
  const yw = [0, Math.sin(at.yaw / 2), 0, Math.cos(at.yaw / 2)], q = qmul(yw, rx(B.th));
  for (let b = 0; b < D.nb; b++) { const w = qmul(q, pose.W[b]), o = pose.O[b], r = D.rest[b], p = add(add(qrot(q, [o[0], o[1] - B.py, o[2] - D.hindZ]), qrot(yw, [0, B.py, -B.sh])), mul(qrot(w, r), -1)), X = qrot(w, [1, 0, 0]), Y = qrot(w, [0, 1, 0]), Z = qrot(w, [0, 0, 1]), k = b * 12;
    out[k] = X[0]; out[k + 1] = Y[0]; out[k + 2] = Z[0]; out[k + 3] = p[0] + at.x; out[k + 4] = X[1]; out[k + 5] = Y[1]; out[k + 6] = Z[1]; out[k + 7] = p[1] + at.y; out[k + 8] = -X[2]; out[k + 9] = -Y[2]; out[k + 10] = -Z[2]; out[k + 11] = -p[2] + at.z; }
  return out;
}

// ───────── 坐下、坐著、趴下睡覺、起來（art/pets/<id>_rest.bin）─────────
// 骨頭的動作跟 .bin 同一種存法；多一份「皮的小形狀」：腿摺起來時皮碰到皮要擠開，只靠骨頭帶皮會穿過去，所以每個點另外存離開多少（跟著它最主要的那根骨頭轉）。
// 起來＝同一段倒著播。這段時間身體的點在這裡算好，直接交鏡頭座標給顯示卡，顯示卡程式不用改。
// 背包的點跟自己的骨頭走，再加上底下那塊皮（三個身體點照比例）的小形狀，皮擠到哪背包就跟到哪
const LAY = { up:1.6, mix:0.4, turn:8, still:1e-4, slice:2 };   // up：起來比坐下快幾倍；mix：從呼吸的任一格換過去幾秒接順；turn：坐到一半改主意，多快換方向；still：位置和鏡頭差不到這麼多就當沒動；slice：解檔一格最多做幾毫秒
// 一小塊一小塊解：每個 yield 是可以先停的地方，由 bySlice 決定停不停。全部解完才放進 D.lay
function* decodeRest(D, ab){
  const hl = new DataView(ab).getUint32(0, true), X = JSON.parse(new TextDecoder().decode(new Uint8Array(ab, 4, hl))), base = 4 + hl;
  const row = (b, T, N, ch, F, q0, q1) => { for (let q = q0; q < q1; q++) { let v = 0; for (let f = 0; f < N; f++) { const o = q * N + f; v = (v + (b[o] | b[T + o] << 8)) << 16 >> 16; F[f * ch + q] = v; } } };
  const planes = function*(at, N, ch){ const T = N * ch, b = new Uint8Array(ab, base + at, T * 2), F = new Int16Array(T), n = Math.ceil(4096 / N); for (let q = 0; q < ch; q += n) { row(b, T, N, ch, F, q, Math.min(ch, q + n)); yield; } return F; };
  const mv = X.move = new Uint16Array(ab.slice(base + X.moveAt, base + X.moveAt + X.nm * 2)), weld = (X.dom = new Uint8Array(ab, base + X.domAt, X.nw), X.weld = new Uint16Array(ab.slice(base + X.weldAt, base + X.weldAt + D.mesh.skin * 2)));
  const pool = yield* planes(X.pool[1], X.pool[0], X.nm * 3);
  for (const k in X.clips) { const c = X.clips[k]; c.F = yield* planes(c.at, c.n, D.main.length * 7); c.len = c.loop ? c.n * c.every : (c.n - 1) * c.every; }
  X.pool = pool;
  // 焊起來的點：站姿位置、跟哪幾根骨頭、各幾成、最主要的那根
  const M = D.mesh, v = new DataView(M.vb.buffer, M.vb.byteOffset), all = new Uint16Array(M.nv), under = []; let nw = X.nw; all.set(weld); X.weld = all;
  if (M.bag) { const at = {}; for (let i = M.skin; i < M.nv; i++) { if (i % 128 === 0) yield; const o = i * 24, k = [0, 2, 4].map(q => v.getUint16(o + q, true)).join(); if (at[k] == null) { at[k] = nw++; under.push(i - M.skin); } all[i] = at[k]; } }   // 背包自己焊，接在身體後面
  X.on = new Uint16Array(under.length * 3); X.by = new Float32Array(under.length * 3); under.forEach((b, i) => { for (let k = 0; k < 3; k++) { X.on[i * 3 + k] = weld[M.bag.on[b * 3 + k]]; X.by[i * 3 + k] = M.bag.by[b * 3 + k] / 255; } });
  X.nt = nw; X.mv = new Float32Array(X.nw * 3); const V = X.V = new Float32Array(nw * 3), J = X.J = new Uint8Array(nw * 4), G = X.G = new Float32Array(nw * 4), seen = new Uint8Array(nw);
  yield; for (let i = 0; i < M.nv; i++) { if (i % 512 === 0) yield; const w = all[i], o = i * 24; if (seen[w]) continue; seen[w] = 1; for (let k = 0; k < 4; k++) { if (k < 3) V[w * 3 + k] = M.lo[k] + v.getUint16(o + k * 2, true) / 65535 * M.size[k]; J[w * 4 + k] = v.getUint8(o + 12 + k); G[w * 4 + k] = v.getUint8(o + 16 + k) / 255; } }
  // 石虎的長尾巴：走路時尾巴的皮有一半跟著骨盆，繞到身邊會拉扁；坐趴時這些點改跟尾巴的骨頭（檔頭 wv：[從哪開始, 幾個點]，後面接哪些點、四根骨頭、四個份量）
  if (X.wv) { yield; const n = X.wv[1], a = base + X.wv[0], id = new Uint16Array(ab.slice(a, a + n * 2)), b = new Uint8Array(ab, a + n * 2, n * 8), slot = new Int32Array(X.nw).fill(-1); X.move.forEach((w, m) => slot[w] = m);
    X.swap = Array.from(id, (w, i) => { const o = { w, m:slot[w], J:J.slice(w * 4, w * 4 + 4), G:G.slice(w * 4, w * 4 + 4) }; for (let k = 0; k < 4; k++) { J[w * 4 + k] = b[i * 4 + k]; G[w * 4 + k] = b[n * 4 + i * 4 + k] / 255; } o.J2 = J.slice(w * 4, w * 4 + 4); o.G2 = G.slice(w * 4, w * 4 + 4); return o; }); }
  X.D = Object.create(D); X.D.clips = X.clips;   // local() 照用
  for (const k of ['sit', 'lie']) { const C = X.clips[k], n = C.len + 1, Q = [], P = [], W = [], O = [], at = D.legIx.map(() => []); for (let i = 0; i < n; i++) { local(X.D, k, i, Q, P); world(X.D, Q, P, W, O); D.legIx.forEach((l, q) => at[q].push(O[l.b[3]])); yield; }
    C.foot = at.map(a => { const go = a.map((p, i) => len(sub(p, a[Math.max(0, i - 1)])) > 0.0006 || len(sub(p, a[Math.min(n - 1, i + 1)])) > 0.0006), u = new Float32Array(n).fill(-1); for (let i = 0; i < n; i++) if (go[i]) { let e = i; while (e < n && go[e]) e++; for (let j = i; j < e; j++) u[j] = (j - i) / Math.max(1, e - 1 - i); i = e; } return u; }); }   // 每隻腳：-1＝踩著，0～1＝抬起來走到哪
  X.mesh = { nv:M.nv, ni:M.ni, no:M.no, ib:M.ib, vb:M.vb.slice(), lo:[0, 0, 0], size:[1, 1, 1], live:1 }; X.id = new Float32Array(D.bones.length * 12); X.id[0] = X.id[5] = X.id[10] = 1;
  yield; const U = X.out = new Uint32Array(X.mesh.vb.buffer); for (let i = 0; i < M.nv; i++) { U[i * 6 + 3] = 0; U[i * 6 + 4] = 255; }
  // 算皮要用的都先換成「第幾個數字」，每格少乘很多次：J 骨頭從哪開始、H 這點跟幾根骨頭（從最重的排）、weld／tri 第幾個數字、flag 法線第 4 個數
  yield; { const j2 = new Uint16Array(nw * 4), H = X.H = new Uint8Array(nw); for (let i = 0; i < nw; i++) { if (i % 512 === 0) yield; let c = 0; for (let k = i * 4; k < i * 4 + 4; k++) if (G[k] > 0) { const g = G[k], j = J[k]; G[i * 4 + c] = g; j2[i * 4 + c++] = j * 12; } H[i] = c; } X.J = j2; }
  yield; X.weld = all.map(w => w * 3); X.flag = new Uint32Array(M.nv); for (let i = 0; i < M.nv; i++) X.flag[i] = U[i * 6 + 2] & 0xff000000; X.pack = new Uint32Array(nw * 3);
  X.p = new Float32Array(nw * 3); X.q = new Float32Array(nw * 3); X.tri = new Uint16Array(M.ni); for (let i = 0; i < M.ni; i++) { if (i % 4096 === 0) yield; X.tri[i] = X.weld[M.ib[i]]; } D.lay = X;
}
// 每格只做 LAY.slice 毫秒，其他留給畫面；ok()＝還要不要（換一隻寵物就不解了）
const bySlice = (g, ok) => new Promise((done, no) => { const f = () => { if (!ok()) return; const t = performance.now(); try { while (performance.now() - t < LAY.slice) if (g.next().done) return done(); } catch (e) { return no(e); } requestAnimationFrame(f); }; requestAnimationFrame(f); });
// lvl：0 站、1 坐、2 趴睡。k 是 null＝站著（交回 Walker）
function Lay(D){ this.D = D; this.X = D.lay; this.k = null; this.c = 0; this.v = 0; this.old = null; this.m = 0; this.turn = 0; this.drawn = this.eye = null; }
Lay.prototype = {
  go(k, c, fade){ if (fade) { this.old = this.now(); this.m = 1; } this.k = k; this.c = c; },
  // 直接擺好，不演過去的動作（剛進畫面、從手繪換過來）
  put(lvl, W){ this.k = [null, 'sitidle', 'sleep'][lvl]; this.c = this.v = this.m = 0; this.old = null; this.feet(W); },
  // W：Walker（站著等）。回 true＝這一格由這裡擺姿勢
  step(dt, lvl, W){
    const C = this.X.clips; dt = Math.min(dt, 0.1);
    if (!this.k) { if (!lvl || W.k !== 'idle') return false; const D = this.D, Q = [], P = []; local(D, 'idle', W.c, Q, P); this.old = { Q, P, S:this.keep(Q, P) }; this.m = 1; this.k = 'sit'; this.c = 0; this.v = 0; }
    if (this.m > 0) this.m = Math.max(0, this.m - dt / LAY.mix);
    if (C[this.k].loop) { const want = this.k === 'sleep' ? 2 : 1; if (lvl === want) { this.c = (this.c + dt * FPS) % C[this.k].len; } else { this.v = 0; if (this.k === 'sleep') this.go('lie', C.lie.len, 1); else if (lvl > 1) this.go('lie', 0, 1); else this.go('sit', C.sit.len, 1); } }
    if (!C[this.k].loop) { const need = this.k === 'sit' ? 1 : 2, to = lvl >= need ? 1 : -LAY.up; this.v += clamp(to - this.v, -LAY.turn * dt, LAY.turn * dt); this.c += this.v * dt * FPS;
      if (this.c >= C[this.k].len) { const x = this.c - C[this.k].len; if (this.k === 'sit' && lvl > 1) this.go('lie', x); else this.go(this.k === 'sit' ? 'sitidle' : 'sleep', x); }
      else if (this.c <= 0) { if (this.k === 'lie') { if (lvl === 1) this.go('sitidle', 0); else this.go('sit', C.sit.len + this.c); } else if (this.v < 0) { this.k = null; W.enter('idle', 0); W.go = -1; this.feet(W); return false; } else this.c = 0; } }
    this.feet(W); return true;
  },
  feet(W){ const C = this.k && this.X.clips[this.k]; W.legs.forEach((L, q) => { const u = C && C.foot ? C.foot[q][Math.round(clamp(this.c, 0, C.len))] : -1; L.on = u < 0 ? 1 : 0; L.u = u < 0 ? 0 : this.v < 0 ? 1 - u : u; }); },
  // 眼睛要不要閉：睡著、或正在趴下而頭快放好（檔頭的 shut＝lie 第幾格），用閉眼那張貼圖；起來一抬頭就張開
  shut(){ const s = this.X.shut; return s != null && (this.k === 'sleep' || this.k === 'lie' && this.c >= s); },
  // 現在每根骨頭（跟父骨頭比）和小形狀
  now(){ const X = this.X, C = X.clips[this.k], Q = [], P = []; local(X.D, this.k, this.c, Q, P); const n = X.nm * 3, S = new Float32Array(n), K = C.skey; let g = 0; while (g < K.length - 2 && this.c >= K[g + 1]) g++; const t = clamp((this.c - K[g]) / (K[g + 1] - K[g]), 0, 1), i = C.sid[g] * n, j = C.sid[g + 1] * n; for (let k = 0; k < n; k++) S[k] = (X.pool[i + k] * (1 - t) + X.pool[j + k] * t) * X.step;
    if (this.m > 0 && this.old) { const o = this.old, e = ease(this.m); for (const b of this.D.main) { Q[b] = qmix(Q[b], o.Q[b], e); P[b] = vmix(P[b], o.P[b], e); } for (let k = 0; k < n; k++) S[k] += ((o.S ? o.S[k] : 0) - S[k]) * e; }
    return { Q, P, S }; },
  pose(){ const { Q, P, S } = this.now(); this.S = S; return this.full(Q, P); },
  full(Q, P){ const D = this.D, W = [], O = []; world(D, Q, P, W, O); helpers(D, W, O); return { W, O }; },
  // 從站著等開始坐：改跟尾巴骨頭的點，先補回原本的樣子，再慢慢換過去（才不會跳一下）
  keep(Q, P){ const X = this.X; if (!X.swap) return null; const { W, O } = this.full(Q, P), r = this.D.rest, S = new Float32Array(X.nm * 3), at = (v, J, G) => { let p = [0, 0, 0]; for (let k = 0; k < 4; k++) if (G[k]) p = add(p, mul(add(O[J[k]], qrot(W[J[k]], sub(v, r[J[k]]))), G[k])); return p; };
    for (const o of X.swap) { const i = o.w * 3, v = [X.V[i], X.V[i + 1], X.V[i + 2]], d = sub(at(v, o.J, o.G), at(v, o.J2, o.G2)), q = W[X.dom[o.w]]; S.set(qrot([-q[0], -q[1], -q[2], q[3]], d), o.m * 3); } return S; },
  // mat：place() 算完的骨頭（鏡頭座標）→ 身體每個點直接放到鏡頭座標。分三步：移點、算法線、收成顯示卡的格式
  // 睡著只有呼吸，很慢：一格做一步，三格更新一次；鏡頭動了、坐著（頭和尾巴會動）、在坐下或起來，就一格全部做完
  // eye：站在哪、鏡頭怎麼看（place() 給的一排數字）
  skin(mat, eye){
    const X = this.X, last = this.eye, calm = this.k === 'sleep' && !(this.m > 0) && this.drawn === this.k && last && eye.every((v, i) => Math.abs(v - last[i]) <= LAY.still);
    if (!calm) { this.eye = eye; this.move(mat); this.norm(); this.fill(); this.turn = 0; this.drawn = this.k; X.mesh.live = 1; return X.mesh; }
    if (this.turn === 0) this.move(mat); else if (this.turn === 1) this.norm(); else this.fill(); X.mesh.live = this.turn === 2 ? 1 : 0; this.turn = (this.turn + 1) % 3; return X.mesh;
  },
  move(mat){
    const X = this.X, p = X.p, V = X.V, J = X.J, G = X.G, H = X.H, n = X.nt * 3, S = this.S, mv = X.mv, on = X.on, by = X.by, dom = X.dom, move = X.move, nm = X.nm, nb = X.nw * 3;
    for (let i = 0, k = 0, h = 0; i < n; i += 3, k += 4, h++) {
      const x = V[i], y = V[i + 1], z = V[i + 2], c = H[h]; let o = J[k], w = G[k], a = w * (mat[o] * x + mat[o + 1] * y + mat[o + 2] * z + mat[o + 3]), b = w * (mat[o + 4] * x + mat[o + 5] * y + mat[o + 6] * z + mat[o + 7]), d = w * (mat[o + 8] * x + mat[o + 9] * y + mat[o + 10] * z + mat[o + 11]);
      for (let e = k + 1; e < k + c; e++) { o = J[e]; w = G[e]; a += w * (mat[o] * x + mat[o + 1] * y + mat[o + 2] * z + mat[o + 3]); b += w * (mat[o + 4] * x + mat[o + 5] * y + mat[o + 6] * z + mat[o + 7]); d += w * (mat[o + 8] * x + mat[o + 9] * y + mat[o + 10] * z + mat[o + 11]); }
      p[i] = a; p[i + 1] = b; p[i + 2] = d; }
    for (let m = 0, s = 0; m < nm; m++, s += 3) { const v = move[m], i = v * 3, o = dom[v] * 12, x = S[s], y = S[s + 1], z = S[s + 2]; p[i] += mv[i] = mat[o] * x + mat[o + 1] * y + mat[o + 2] * z; p[i + 1] += mv[i + 1] = mat[o + 4] * x + mat[o + 5] * y + mat[o + 6] * z; p[i + 2] += mv[i + 2] = mat[o + 8] * x + mat[o + 9] * y + mat[o + 10] * z; }
    for (let i = 0, o = nb; i < on.length; i++) { const a = on[i] * 3, w = by[i]; p[o] += mv[a] * w; p[o + 1] += mv[a + 1] * w; p[o + 2] += mv[a + 2] * w; if (i % 3 === 2) o += 3; }
  },
  norm(){
    const X = this.X, p = X.p, q = X.q, T = X.tri, n = T.length; q.fill(0);   // 鏡頭座標左右手相反，叉積反過來乘
    for (let t = 0; t < n; t += 3) { const a = T[t], b = T[t + 1], c = T[t + 2], px = p[a], py = p[a + 1], pz = p[a + 2], ux = p[b] - px, uy = p[b + 1] - py, uz = p[b + 2] - pz, vx = p[c] - px, vy = p[c + 1] - py, vz = p[c + 2] - pz, x = uz * vy - uy * vz, y = ux * vz - uz * vx, z = uy * vx - ux * vy; q[a] += x; q[a + 1] += y; q[a + 2] += z; q[b] += x; q[b + 1] += y; q[b + 2] += z; q[c] += x; q[c + 1] += y; q[c + 2] += z; }
  },
  fill(){
    const X = this.X, M = X.mesh, p = X.p, q = X.q, K = X.pack, n = X.nt * 3; let ax = 1e9, ay = 1e9, az = 1e9, bx = -1e9, by = -1e9, bz = -1e9;
    for (let i = 0; i < n; i += 3) { const x = p[i], y = p[i + 1], z = p[i + 2]; if (x < ax) ax = x; if (x > bx) bx = x; if (y < ay) ay = y; if (y > by) by = y; if (z < az) az = z; if (z > bz) bz = z; }
    M.lo[0] = ax; M.lo[1] = ay; M.lo[2] = az; M.size[0] = bx - ax; M.size[1] = by - ay; M.size[2] = bz - az; const kx = 65535 / M.size[0], ky = 65535 / M.size[1], kz = 65535 / M.size[2];
    for (let i = 0; i < n; i += 3) { const x = q[i], y = q[i + 1], z = q[i + 2], l = 127 / (Math.sqrt(x * x + y * y + z * z) || 1); K[i] = (p[i] - ax) * kx + 0.5 | ((p[i + 1] - ay) * ky + 0.5) << 16; K[i + 1] = (p[i + 2] - az) * kz + 0.5; K[i + 2] = (x * l + 127.5 | 0) - 127 & 255 | ((y * l + 127.5 | 0) - 127 & 255) << 8 | ((z * l + 127.5 | 0) - 127 & 255) << 16; }
    const U = X.out, F = X.flag, w = X.weld, m = M.nv; for (let i = 0, o = 0; i < m; i++, o += 6) { const k = w[i]; U[o] = K[k]; U[o + 1] = K[k + 1]; U[o + 2] = K[k + 2] | F[i]; }
  }
};

// ───────── 載入：只載正在帶的那一隻 ─────────
const S = { id:null, D:null, img:null, shut:null, W:null, lay:null, bad:{} }, MAT = new Float32Array(53 * 12);   // 骨頭最多的是石虎 53 根，跟 gl2d.js 的 uM 一樣
const warm = () => !SX.gl2d || SX.gl2d.warmActor(), compiled = () => new Promise(ok => { const f = () => warm() ? ok() : setTimeout(f, 30); f(); });   // 顯示卡程式也編好才算載好，換上 3D 那一格才不會卡
function load(id){
  if (S.id === id || S.bad[id]) return; S.id = id; S.D = S.img = S.shut = S.W = S.lay = null;
  warm();
  const unzip = r => new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(), get = u => fetch('art/pets/' + u).then(r => { if (!r.ok) throw new Error(u); return r; }), im = new Image(); im.noAtlas = true;   // 自己一張貼圖，不放進圖集
  get('files.json').then(r => r.json()).then(ver => { const u = f => f + '?v=' + ver[f], rest = id + '_rest.bin';
    return Promise.all([get(u(id + '.bin')).then(unzip), new Promise((ok, no) => { im.onload = ok; im.onerror = no; im.src = 'art/pets/' + u(id + '.webp'); }).then(() => im.decode()), compiled()]).then(([ab]) => { if (S.id !== id) return; const D = decode(ab); S.D = D; S.img = im; S.W = new Walker(D);
      if (ver[rest]) get(u(rest)).then(unzip).then(ab => bySlice(decodeRest(D, ab), () => S.D === D)).then(() => { if (S.D === D) S.lay = new Lay(D); }).catch(() => {}); });   // 坐下、趴睡的動作晚一點載，走路不用等它；沒有這個檔、載不到就照舊畫手繪的。閉眼的貼圖畫好以後也在這裡載進 S.shut
  }).catch(() => { S.bad[id] = 1; if (S.id === id) S.id = null; });
}
const can = id => PET3D.on && PET3D.ids.includes(id) && typeof DecompressionStream === 'function', ready = id => S.id === id && !!S.W;
// want：出發前先載好（game.js 準備登山畫面的圖時一起叫），第一格就是 3D。
// has：這隻現在能用 3D 畫嗎，載好了才算有。還在載的時候 trail.js 當作沒有 3D、照舊手繪；載好的那一格跟剛進這座山一樣直接站好、從走路接上，不用等登山客停下來
SX.pet3d = { cfg:PET3D, decode, Walker, matrices, state:S, want:id => { if (can(id)) load(id); }, has:id => can(id) && ready(id), load, ready,
  // canRest：這隻有沒有坐下（1）、趴睡（2）的動作，載好了才算有。rest：休息、睡覺和起來時每格叫一次（lvl 0 起來、1 坐、2 睡），動作還在做回 true；now：直接擺好
  canRest:(id, lvl) => can(id) && ready(id) && !!S.lay && !!S.lay.X.clips[lvl > 1 ? 'sleep' : 'sitidle'],
  // box：坐著（1）、趴睡（2）整隻佔多大，[左, 後, 右, 前] 公尺，從後腳中間量（沒轉身時）。從模型量一次就記著
  box(lvl){ const L = S.lay, X = L.X, k = lvl > 1 ? 'sleep' : 'sitidle', all = X.box = X.box || {}; if (all[k]) return all[k]; const Y = new Lay(S.D), M = new Float32Array(MAT.length), a = [9, 9, -9, -9]; Y.k = k;
    for (const f of [0, 0.5]) { Y.c = X.clips[k].len * f; matrices(S.D, Y.pose(), { th:0, py:0, sh:0 }, { x:0, y:0, z:0, yaw:0 }, M); Y.move(M); for (let i = 0; i < X.nt * 3; i += 3) { const x = X.p[i], z = X.p[i + 2]; a[0] = Math.min(a[0], x); a[1] = Math.min(a[1], z); a[2] = Math.max(a[2], x); a[3] = Math.max(a[3], z); } }
    L.eye = null; return all[k] = a; },
  low:() => !!S.lay && /^(lie|sleep)$/.test(S.lay.k),   // 還趴著、正從趴著起來
  rest(dt, lvl, now){ const L = S.lay; if (!L) return false; if (now) { L.put(lvl, S.W); return lvl > 0; } return L.step(dt, lvl, S.W); },
  // 擺好骨頭，再把整隻繞四隻腳正中間轉到從 paint.see 度往下看的樣子（跟登山客的畫法一致，階梯上再放平一點）。只用身體的高度和斜度算，兩個都是慢慢變的，所以角度也是。
  // gnd(z)：那裡踏面多高。回傳：腳底下的地面 paw（up：離地多高）、身體底下從後腳到前腳 body，都是轉過以後的位置，給影子用
  // vw：轉視角時鏡頭怎麼轉（[c, s, tx, tz] 跟地面網格同一套；up：鏡頭比平常高幾公尺），沒轉就不給。姿勢和踏面先照沒轉過的算，再整隻換過去，最後才對著鏡頭放平
  place(at, gnd, vw){ const D = S.D, W = S.W, V = PET3D.paint, rise = W.hF - W.hB, pose = S.lay && S.lay.k ? S.lay.pose() : W.pose(); matrices(D, pose, W, at, MAT);
    S.eye = [at.x, at.y, at.z, at.yaw || 0, W.th, W.py, W.sh, W.hF, W.hB, W.w, ...(vw ? [vw.c, vw.s, vw.tx, vw.tz, vw.up] : [1, 0, 0, 0, 0])];
    const flat = [[at.x, at.y, at.z], [at.x, at.y + rise, at.z + D.span]], ctr = [at.x, at.y + rise / 2, at.z + D.span / 2];
    // 一個鏡頭看過去：go 換到那個鏡頭，turn 再繞四隻腳正中間放平，off 放平以後在畫面上差多少。放平多少照平常的鏡頭高度算，玩家把鏡頭抬高就真的看到背上；「階梯上再放平」是前後方向的，轉到側面就沒有、正面反過來
    const look = (q, up = 0) => { const go = q ? v => [q.c * v[0] + q.s * v[2] + q.tx, v[1], q.c * v[2] - q.s * v[0] + q.tz] : v => v, [, y0, z0] = go([ctr[0], ctr[1] + up, ctr[2]]), see = y => Math.max(0, Math.atan2(-y, z0) - V.see * Math.PI / 180), d = (q ? Math.min(see(y0), see(y0 + q.up)) : see(y0)) + Math.max(0, W.th) * W.w * V.level * (q ? q.c : 1), c = Math.cos(d), s = Math.sin(d);
      const turn = v => { const y = v[1] - y0, z = v[2] - z0; return [v[0], y0 + y * c - z * s, z0 + y * s + z * c]; };
      return { go, turn, y0, z0, c, s, off:v => { const t = turn(v); return [t[0] / t[2] - v[0] / v[2], t[1] / t[2] - v[1] / v[2]]; } }; };
    const { go, turn, y0, z0, c, s, off } = look(vw);
    const paw = D.legIx.map(l => { const r = D.rest[l.b[3]], k = l.b[3] * 12, p = [0, 4, 8].map(o => MAT[k + o] * r[0] + MAT[k + o + 2] * r[2] + MAT[k + o + 3]), y = gnd(p[2]); return { g:turn(go([p[0], y, p[2]])), p:go(p), up:p[1] - y }; });
    // 轉過以後，腳在畫面上走得比路面慢，看起來像在滑：踩著地的腳跟著路面走（差多少從踩下去那刻記著），膝蓋跟著彎直一點；抬著的時候慢慢換到下一步的位置
    const body = flat.map(go);
    // 鏡頭跟上一格不一樣：踩下去那刻記的差距跟著換成新鏡頭看到的，不然站著轉視角，腿會被拉歪
    const v0 = S.vw, same = !vw && !v0 || vw && v0 && ['c', 's', 'tx', 'tz', 'up'].every(k => vw[k] === v0[k]); S.vw = vw;
    if (!same) { const y = (vw ? vw.up : 0) - (v0 ? v0.up : 0), L0 = look(v0, y); D.legIx.forEach((l, q) => { const L = W.legs[q]; if (!L.keep) return; const f = flat[l.fore ? 1 : 0], a = off(go(f)), b = L0.off(L0.go([f[0], f[1] + y, f[2]])); L.keep = [0, 1].map(i => L.keep[i] + a[i] - b[i]); }); }
    const want = [], lay = S.lay && S.lay.k ? S.lay : null, hold = lay ? ease(lay.m) : 1;   // hold：坐下、趴睡的姿勢是收下的，腳不再跟路面挪，剛坐下時慢慢放掉；起來站好從 0 開始記
    D.legIx.forEach((l, q) => { const L = W.legs[q], w = paw[q], rest = off(body[l.fore ? 1 : 0]), now = off(w.p), z = turn(w.p)[2], on = L.on && !L.hop; if (!L.keep) { L.keep = rest; L.ku = 0; } if (lay && !(lay.m > 0)) L.keep = now;
      if (!on) { const u = L.hop ? L.hop.t : L.u, k = L.ku < 1 ? clamp((u - L.ku) / (1 - L.ku), 0, 1) : 1; L.keep = [0, 1].map(i => L.keep[i] + (rest[i] - L.keep[i]) * k); L.ku = Math.max(L.ku, u); } else L.ku = 0;
      const k = (l.fore ? 1 - W.w : 1) * (1 - (W.jw || 0)) * (1 - ease(Math.min(W.leap || 0, 1 - (W.leap || 0)) * 5)), e = [0, 1].map(i => V.leg * Math.tanh((L.keep[i] - now[i]) * z * k / V.leg) * hold), u = [e[0], e[1] * c, -e[1] * s]; want[q] = vw ? [vw.c * u[0] - vw.s * u[2], u[1], vw.s * u[0] + vw.c * u[2]] : u; });
    // 畫面上的方向換回牠自己的方向，再彎膝蓋。踩著地的腿伸不夠長：身體慢慢放低一點（走過去再慢慢回來）；坐下、趴睡時不放低
    const inPet = (b, v) => { const o = b * 12; return qrot(pose.W[b], [0, 1, 2].map(j => MAT[o + j] * v[0] + MAT[o + 4 + j] * v[1] + MAT[o + 8 + j] * v[2])); }, ds = W.sags == null ? 0 : Math.abs(W.s - W.sags), G = V.sag; W.sags = W.s; let low = 0;
    if (lay && !(lay.m > 0)) W.sag = 0; else if (!lay && D.reach && W.w < 1 && !W.J) D.legIx.forEach((l, q) => { const L = W.legs[q], O = pose.O; if (!L.on || L.hop) return; const up = inPet(l.b[3], [0, 1, 0]), d = add(sub(O[l.b[2]], O[l.b[0]]), inPet(l.b[3], want[q])), b = dot(d, up), m = len(d), g = D.reach[l.k][1], e = b * b - m * m + g * g; if (m > g) low = Math.max(low, e > 0 ? -b - Math.sqrt(e) : G[0]); });
    low = clamp(low, 0, G[0]); W.sag = W.sag || 0; if (!lay) W.sag = low > W.sag ? W.sag + (low - W.sag) * (1 - Math.exp(-ds / G[1])) : low + (W.sag - low) * Math.exp(-ds / G[2]);
    const sag = W.sag * (1 - W.w) * hold, at1 = { ...at, y:at.y - sag }; D.legIx.forEach((l, q) => nudge(D, l, inPet(l.b[3], add(want[q], [0, sag, 0])), pose.W, pose.O));
    helpers(D, pose.W, pose.O); matrices(D, pose, W, at1, MAT);
    if (vw) for (let k = 0; k < D.nb * 12; k += 12) for (let j = 0; j < 4; j++) { const x = MAT[k + j], z = MAT[k + 8 + j]; MAT[k + j] = vw.c * x + vw.s * z + (j === 3 ? vw.tx : 0); MAT[k + 8 + j] = vw.c * z - vw.s * x + (j === 3 ? vw.tz : 0); }
    for (let k = 0; k < D.nb * 12; k += 12) for (let j = 0; j < 4; j++) { const e = j === 3 ? 1 : 0, y = MAT[k + 4 + j] - e * y0, z = MAT[k + 8 + j] - e * z0; MAT[k + 4 + j] = y * c - z * s + e * y0; MAT[k + 8 + j] = y * s + z * c + e * z0; }
    D.legIx.forEach((l, q) => { const r = D.rest[l.b[3]], o = l.b[3] * 12, p = turn(paw[q].p), f = i => MAT[o + i] * r[0] + MAT[o + i + 1] * r[1] + MAT[o + i + 2] * r[2] + MAT[o + i + 3]; paw[q].g[0] += f(0) - p[0]; paw[q].g[1] += f(4) - p[1]; });   // 腳底的影子跟著腳真的挪了多少
    S.near = ease(1 + gnd(0) / PET3D.buried);
    S.flat = [Math.min(body[0][2], vw ? body[1][2] : 1e9) - V.flat[0], V.flat[1]]; return { paw, body:body.map(turn) }; },
  draw(c, k, lit){ const V = PET3D.paint, K = PET3D.dark[S.id] || V, L = S.lay && S.lay.k ? S.lay : null, G = SX.scene.geo(); return c.actor({ mesh:L ? L.skin(MAT, S.eye) : S.D.mesh, img:L && L.shut() && S.shut || S.img, mat:L ? L.X.id : MAT, k, flat:S.flat, tone:PET3D.tone[S.id], fur:[(K.soft || V.soft)[0], K.shade[0], K.shade[1], (K.soft || V.soft)[1]], ink:V.ink, dim:G.night && G.hero.g3 ? V.night : [1, 1, 1], ...lit, rim:[...lit.rim.slice(0, 3), lit.rim[3] * (K.glow ?? 1)], near:Math.max(lit.near || 0, S.near), back:K.back ? [...K.back, lit.back[3]] : lit.back, edge:(K.rim || 0) * SX.look.rimW * S.D.mesh.size[1] }); } };
})();
