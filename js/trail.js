// 山行小日子 — 步道視角渲染器（偽 3D 山徑 + 手繪墨線 + 賽璐璐上色）
// 取代 js/scene.js，對外提供 window.SX.scene。光線設定讀 js/look.js（SX.look，要在這個檔之前載入），其他不依賴（需在 game.js 之前載入）。
(function(){
'use strict';
const SX = window.SX = window.SX || {};
const S = SX.scene = {};
const LOOK = SX.look;   // 光線設定（飽和度、對比、逆光、輪廓光、影子方向、人身上的光斑、各級畫質開關）只寫在 js/look.js

// ═════════ 常數與狀態 ═════════
const INK = '#3a2a20', TAU = Math.PI * 2;
const SEG = 1.6;        // 每段路長（公尺）
const DRAW = 150;       // 繪製段數（約 240 m）
const HORF = 0.34, FOOTF = 0.42;   // 地平線在畫面 34% 高、登山客腳底在 34%+42%=76%：鏡頭比較低、接近平視，狀態面板下面留得出一條天空和遠山
const HZ = 4.2;         // 登山客在鏡頭前方幾公尺（鏡頭拉近、整個人要在畫面裡；原本 6）
const RW = 1.3;         // 步道標準半寬（每段真正的路寬在 rwA：緩坡草地寬一點、貼著石頭窄一點，畫的時候一律用 rwAt／rwF）
const ROAD_UC = RW;     // 路面貼圖的中心對齊位置（固定，不跟著路寬伸縮，路寬變的時候貼圖花紋不會被拉長）
const GW = 30;          // 稜線地面半寬
const FOGN = 48;        // 霧色階數（以前 24 階：一大片遠處山坡每走幾公尺就整片跳一階顏色，看得出一塊一塊；色表只在換山、積雪變化時重做，多幾階不影響每格的效能）
const STRIDE = 1.45;    // 一個完整步伐循環（兩步）的距離
const NEAR_Z = 1.2;     // 地面最近畫到鏡頭前幾公尺（畫面最下緣大約是 2.7 公尺，1.2 公尺一定在畫面外）。最近那段的近端被推到這裡時，貼圖要用 zAt() 算真正的世界位置，不然會被擠壓、走路時畫面最下面一段一段跳
const CREST = 0.00045; // 遠處地面往下彎（每公尺平方掉幾公尺，從登山客那裡開始算）：遠方的路像翻過一個坡頂，後面露出天空和遠山，不會一路往上蓋滿畫面
const TWL = 720;        // 背景圖塊邏輯寬度
const FONT = getComputedStyle(document.documentElement).getPropertyValue('--fontB').trim() || 'sans-serif';   // 字型在 css/style.css 的 --fontB
const LW = 0.032;       // 道具墨線粗細（公尺）
const HIT = { note:1, btree:1, cairn:1, bench:1, view:1, treasure:1, twig:1 };
const PXO = { note:RW+0.55, btree:RW+1.9, cairn:RW+0.6, bench:RW+1.0, view:RW+2.3, treasure:RW+0.4, twig:RW-0.55, ribbon:RW+1.0, girl:RW-0.8, fire:0, sign:RW+0.7, summit:RW-0.8, mycairn:RW+0.35, fall:RW+3.2, hut:RW+7.8, hut369:RW+6, hutjm:RW+4, shrine:RW+1.5, station:RW+3.6, rockwall:RW+2.2, axle:RW+1.1, railend:RW+1.7, ridgerock:RW+1.5, boulderA:RW+1.3, boulderB:RW+1.6, boulderC:RW+1.5, streamrock:RW+1.6, susptower:RW+0.5, logA:0, logB:0, streamhead:0 };   // 地標放在圖寬一半以外，不會蓋到步道
const DEFWX = { kind:'sunny', time:'day' };

let cv = null, ctx = null, W = 375, H = 812, DPR = 1, F = 450, HOR = 276, HOR0 = 276, CAMH = 5, U = 1;
let ocv = null, glc = null, c2d = null;   // ocv：真正顯示的畫布（WebGL 時是 gl2d 另外做的那張，Canvas 2D 時就是 #cv）；glc：WebGL 畫筆；c2d：Canvas 2D 畫筆
let OX = 0, OY = 0;   // 畫進遠景快取時整張往右下挪多少（畫面外多留一圈，跨出畫面邊緣的東西不會被切掉）
let M = null, TH = {}, seed = 1, N = 0, total = 1;
let curve = null, elev = null, head = null, stepF = null;
let props = [], cairns = [], AP = [];
let SPR = {}, signSpr = {}, VG = {}, hazeCss = '#dfe6e2', hazeRgb = [223,230,226];
let smallTab = [], treeTab = [], edgeTab = [], hedgeTab = [], stairTab = [];
const EDGE_J = 40, EDGE_P = 0.55;   // 路緣草叢：幾段以內畫、每邊每段出現的機率
const PASS_P = 0.035, PASS_IN = 0.9;   // 鏡頭前掠過的芒草／蕨類：每段出現的機率（約 45 公尺一叢）、內緣離路中心至少幾公尺（在登山客那個深度已經在他身邊，不會擋到人）
const TRUNK_GAP = 6;     // 同一邊兩根貼近鏡頭的高樹幹至少隔幾段（兩根幾乎並排時中間夾出一條筆直的細縫，像破圖；轉彎巡檢在阿里山抓到）
function trunkNear(i){ const sd = Hh(i, 231) < 0.5; for (let q = 1; q < TRUNK_GAP; q++) if (Hh(i - q, 230) < TRUNK_P * wallAt(i - q) && (Hh(i - q, 231) < 0.5) === sd) return true; return false; }
const HEDGE_J = 38, HEDGE_N = 3, HEDGE_P = 1, TRUNK_P = 0.14;   // TRUNK_P：森林步道每段有貼近鏡頭高樹幹的機率（再乘上 theme.wall）
   // 植物牆：幾段以內畫、每段幾個位置、每個位置出現的機率（再乘上 theme.wall）
// 尺寸表（公尺，畫在畫面上的高度）：全部對照登山客（1.76 公尺）訂的，路旁東西的大小只改這裡（check 會檢查畫圖時沒有另外寫數字）
// 長椅：椅面約 0.45 公尺高（圖裡椅面在圖高 47% 左右）；石頭、路標、欄杆約 1.1 公尺；樹比人高很多
const SCALE = {
  hero:1.76, heroSit:1.6, heroBench:1.8, heroSleep:1.0, heroSummit:1.96, heroBreath:1.5, heroPose:1.74,   // heroBreath：彎腰喘氣比站著矮；heroPose：喝水、擦汗、看風景（站著）
  bench:0.96, benchBack:0.95, benchSeat:0.45, rail:1.1, sign:1.2, summit:1.5, rock:0.9, cairn:0.95, mycairn:0.45, note:1.4, treasure:0.6, view:1.75, fall:4.2, twig:0.35, ribbon:0.62, girl:1.1, fire:0.5,
  pine:8.2, broad:6.4, bigtree:12.5, sakura:5.6, wishtree:4.4,
  rhodo:1.5, bamboo:1.3, fern:0.75, grass:0.55,   // 2026-11-24 回報石頭、蕨類比例跟登山客對不上：路旁的長苔石頭 1.1 → 0.9 公尺（check 規定 0.9～1.3）、蕨類 0.9 → 0.75 公尺
  flower:0.5, silver:1.9,
  taro:1.2, cyathea:5.5, mound:0.8, sulfur:1.0, mosslog:0.7, stump:1.3, juniper:3.2, snag:6.5,   // 照海拔帶的招牌植物（公尺高）：姑婆芋、筆筒樹／草丘、硫磺岩／長苔倒木、樹樁／玉山圓柏、白木林
  trocho:8, acacia:5.2, bambooC:6.5, cedar:10.5, redpine:9, hemlock:10, fir:9.5, maple:7.5,   // 林相的樹（第 35 批，公尺高）：相思樹、竹叢、柳杉、台灣二葉松、鐵杉、冷杉、楓香（比闊葉樹 6.4、松樹 8.2 高一點的照真實比例，神木 12.5 還是最高；相思樹樹冠跟高一樣寬，5.2 公尺高時寬約 5.25 公尺，跟闊葉樹（6.4 公尺高、5.25 公尺寬）一樣寬：2026-12-22 主控看到 7 公尺時路旁的相思樹伸到登山客身上，被淡成一大片灰霧）
  ridgerock:0.95,                           // 稜線步道路邊的岩石（公尺高）
  boulderA:1.15, boulderB:1.0, boulderC:0.6, streamrock:0.8, streamhead:2.3, susptower:4.2, log:0.85,   // 石瀑的三種大石、小溪裡的石頭、吊橋的橋塔、橫在路上的倒木（公尺高）
  axle:0.62, railend:0.5,                   // 舊鐵道枕木路路邊：台車輪軸、岔出去的舊軌道（公尺高）
  chainPost:1.15,                           // 鐵鍊的鐵柱（chain_post：含底下的石頭座）
  railPost:1.16, railBar:0.09,              // 欄杆柱子比扶手高一點點；扶手是一根約 9 公分粗的圓木
  clump:0.32, postGrass:0.26,               // 石階邊緣、欄杆柱腳的小草叢（grass_clumps 切開的一小叢）
  edgeStone:0.14,                           // 石階邊上卡著的石頭（rock_moss 縮小；每顆再乘 0.6～1.4 倍）
  hedgeFern:1.1, bambooTall:2.4, trunk:12,  // 植物牆：蕨類叢約 1 公尺、高的箭竹約 2.4 公尺；貼近鏡頭的樹幹很高（樹冠在畫面上緣以外）
  hut:7.5, shrine:1.2, station:3.6, rockwall:6,   // 路旁地標：排雲山莊（三層木屋）、西峰山神廟、北峰氣象站、東峰岩壁
  hut369:4.5, hutjm:3.0                          // 369 山莊（長長一層、黃屋頂，含屋頂約 4.5 公尺）、嘉明湖避難山屋（一層小屋約 3 公尺）
};
// 休息（2026-11-24 回報）：坐在路邊石頭上（hiker_rest）坐在路的 side 那一側、離路緣 in 公尺，不擋在階梯正中間，鏡頭往那邊移 pan 公尺；
// 坐長椅（hiker_bench）時寵物在長椅旁邊 petBench 公分；休息時鏡頭往上抬畫面高的 lift 倍（下面的休息選單不會蓋到坐著的人）；長椅前面 benchClr 公尺內、長椅那一邊不種會擋住人的植物
// 登山客鞋底的接觸陰影：寬、高（公分）、裡面那層多深（2026-11-24 回報登山客像貼在階梯上，沒有腳底的影子）
const FOOT = { w:58, h:14, a:0.8 };
const REST = { side:1, in:0.5, pan:0.5, petBench:-95, lift:0.07, benchClr:9 };
const RAIL_J = 64, RAIL_H = SCALE.rail, RAIL_GAP = 0.12;   // 欄杆：幾段以內畫、高度、離路緣多遠（公尺；路寬每段不一樣，離路中心多遠看 railD）
const RAIL_ART_J = 44;   // 美術圖欄杆畫到幾段（再遠只剩一兩像素的細線，最後 10 段淡出，省效能）
let PAL = null, tileSets = {}, palA = 'day', palB = 'day', palK = 0;
let LUT = [], lutKey = -1, snowAmt = 0, snowFall = 0;   // snowAmt：地上積雪多少；snowFall：正在下的雪有多密（兩個都會慢慢變化）
let fogD = 300, fogD0 = 36, raysA = 0.5, sunVis = 1, isNight = false, isRain = false, isFog = false, isCloudy = false, isSnow = false;
const cSkyT = [0,0,0], cSkyB = [0,0,0], cGrade = [255,255,255], cSun = [0.8,0.12], cSunCol = [255,246,216];
let SHADOW = null, CONTACT = null, CAST = null, CANOPY = [], DAPPLE = null, GLOW = null, SUNB = null, RAYS = null, FG = [], vig = null, WARM = null;
// 晚上的星星（2026-11-24 回報晴朗的晚上幾乎沒有星星：以前 70 顆 1～2 像素的點散在整片天空，大半被遠山蓋掉，又被晚上的整體調色壓暗）：
// 只撒在遠山上面那片天空（地平線往上 top 倍 U 以上），n 顆、大小亮暗不一、最亮的幾顆帶一圈光暈；做成兩張圖（換尺寸才重做），晚上兩張輪流亮暗，每格只貼兩次
const STAR = { n:190, top:140, glow:0.3, tw:0.9, cloudy:0.35 };
let starC = null;
function drawStars(t){
  const sa = isCloudy ? STAR.cloudy : isRain || isFog || isSnow ? 0 : 1;   // 晴朗的晚上滿天星星；陰天少一點；雨、霧、雪看不到
  if (sa > 0.01 && starC) for (let k = 0; k < 2; k++) { ctx.globalAlpha = sa * (0.65 + 0.35 * Math.sin(t * STAR.tw + k * Math.PI)); ctx.drawImage(starC[k], 0, 0, W, starC[k].hh); }   // 兩層輪流亮暗（一閃一閃）
  ctx.globalAlpha = 1;
}
function buildStars(){
  if (starC) starC.forEach(free);
  const hh = Math.max(20, HOR - STAR.top * U), r = mkrng(777);
  starC = [0, 1].map(function(){ const c = mk(W * DPR, hh * DPR); c.hh = hh; return c; });
  for (let i = 0; i < STAR.n; i++) {
    const g = starC[i & 1].getContext('2d'), x = r() * W * DPR, y = Math.pow(r(), 1.3) * hh * DPR, b = r(), sz = (0.6 + b * b * 1.6) * DPR, a = 0.45 + 0.55 * b;
    g.globalAlpha = a; g.fillStyle = b > 0.85 ? '#fff6d8' : '#ffffff'; g.beginPath(); g.arc(x, y, sz, 0, TAU); g.fill();
    if (b > 0.6 && r() < STAR.glow) { g.globalAlpha = 0.35 * a; g.drawImage(GLOW, x - sz * 5, y - sz * 5, sz * 10, sz * 10); }
  }
  starC.forEach(function(c){ const g = c.getContext('2d'), gr = g.createLinearGradient(0, c.height * 0.6, 0, c.height); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,1)'); g.globalAlpha = 1; g.globalCompositeOperation = 'destination-out'; g.fillStyle = gr; g.fillRect(0, c.height * 0.6, c.width, c.height * 0.4); });   // 下緣淡掉，接近遠山的地方星星慢慢變少
}
const SHOW_FG = false;   // 畫面上下兩端的前景花草（frame_top／frame_bottom）：玩家意見先拿掉，想恢復改成 true
const WARM_A = 0.5;     // 午後暖光濾鏡強度（soft-light，再乘上太陽可見度）
const RIM_A = 0.75;     // 前景框（杜鵑、蕨葉）輪廓光強度
let FGRIM = {};         // 前景框輪廓光貼圖快取（依尺寸）
// 投影暫存（每幀重用）
const OB = 130;         // 轉視角時，登山客後面多算幾段（約 208 公尺）
const pC = new Float32Array(DRAW + OB + 3), pW = new Float32Array(DRAW + OB + 3), pZ = new Float32Array(DRAW + OB + 3),
      pS = new Float32Array(DRAW + OB + 3), pX = new Float32Array(DRAW + OB + 3), pY = new Float32Array(DRAW + OB + 3);
let bG = 0, camX = 0, camY = 0, gx = 0, gy = 0, gs = 1, gz = 1, gf = 0, gj = 0, jhG = 3, fhG = 0, offG = 0;
const hits = []; let hitN = 0;
const hero = { ph:0, pd:-1, stair:0, up:0, walkV:0, gr:0, crK:0, crD:0, pan:0, lift:0, mv:0, py:0, pv:0, mga:0, mgv:0, lean:0, turn:0, st:-1, stepL:0, pph:0, fly:1, fitK:1, far1:1, sx:187, sy:650, u:0.75, top:520 };
const TURN_LOOK = 5, TURN_FULL = 0.02, TURN_X = 0.07;   // 轉彎：看腳下往前幾段的彎度、彎到多少算全彎、腳往內側偏幾公尺（身體不傾斜，正背面的人一歪就很怪）
const RMOT = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;   // 系統設定「減少動態」：鏡頭不跟著步伐晃
// 自動畫質：量「真正兩格之間隔了多久」（requestAnimationFrame 到下一次畫的時間，含顯示卡真的把圖畫出來的時間，不是只量程式跑多久）
// 最近 win 格裡慢的那四分之一（p75）超過這個目標格數的預算就降一級；最慢的一成都在順的範圍內、順了一陣子才升一級
// 兩次調整至少隔 gap 秒，升上去又變慢的話下次等久一倍。走路要 60 格、休息 30 格，預算跟著目標格數算
// 第 0 級最好；往下依序：解析度 2→1.5→1.25→1→0.85 倍（畫布小一點、交給瀏覽器放大，手繪風看不太出來；狀態列是網頁文字不受影響）、
// 遠處植物少一點、草叢畫近一點、樹影和光斑不畫。後面三項都是慢慢淡掉，不會一下子不見
const QUAL = {
  slow:1.2, ok:1.06,                  // 慢的四分之一超過「一格該花的時間」的 1.2 倍算太慢；最慢的一成都在 1.06 倍內算順
  win:90, gap:3, upAfter:8, upMax:64, // 看最近幾格、最少隔幾秒、順了幾秒才升一級（最多等幾秒）
  dpr:[2, 1.5, 1.25, 1.25, 1, 0.85],
  plant:[0, 0, 0.5, 1, 1, 1], plantJ:55, hedgeCut:10,   // 第 2 級起：55 段（約 90 公尺）以外每段少畫兩個植物位置、植物牆少畫 10 段
  turf:[0, 0, 0, 1, 1, 1], turfCut:10, turfRowJ:8,      // 第 3 級起：草叢少畫 10 段、8 段以外每段 4 排只留 2 排
  light:[0, 0, 0, 0, 1, 1],              // 第 4 級起：樹影、光斑不畫
  phone:1,                            // 手機（觸控＋小螢幕）從第 1 級（1.5 倍）開始，順的話才往上升
  ease:0.8                            // 植物、草叢、光影跟著畫質慢慢變（每秒變多少）
};
const PHONE = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && Math.min(screen.width || 9999, screen.height || 9999) <= 540;
const qs = { lvl:PHONE ? QUAL.phone : 0, ring:new Float32Array(90), n:0, i:0, chgT:-99, okT:0, wait:8, upT:-99, cnt:0, plant:0, turf:0, light:0, sort:new Float32Array(90), last:0, fps:60 };
function turfJ(){ return TURF_J - qs.turf * QUAL.turfCut; }
function qualSet(l, now){
  if (l === qs.lvl) return;
  if (l > qs.lvl && now - qs.upT < 10) qs.wait = Math.min(QUAL.upMax, qs.wait * 2);   // 剛升上去又變慢：下次等久一點再升
  if (l < qs.lvl) qs.upT = now;
  qs.lvl = l; qs.chgT = now; qs.n = 0; qs.okT = 0;
  S.resize();   // 解析度跟著換（這一格馬上重畫，畫面不會閃）
}
// 每畫一格量一次：離上一次畫隔了幾毫秒（從 requestAnimationFrame 呼叫進來，所以就是真正的畫面間隔）；fps：遊戲現在要的格數（走路 60、休息 30）
function qualTick(fps, dt){
  const nowMs = performance.now(), now = nowMs / 1000, Q = QUAL, ft = qs.last ? nowMs - qs.last : 0;
  qs.last = nowMs;
  qs.plant += (Q.plant[qs.lvl] - qs.plant) * Math.min(1, dt * Q.ease);
  qs.turf += (Q.turf[qs.lvl] - qs.turf) * Math.min(1, dt * Q.ease);
  qs.light += (Q.light[qs.lvl] - qs.light) * Math.min(1, dt * Q.ease);
  if (fps !== qs.fps) { qs.fps = fps; qs.n = 0; qs.okT = 0; }   // 走路和休息的目標不同：換了就重新量
  if (!(ft > 0) || ft > 250) return;   // 切回分頁、暫停後的第一格不算
  qs.ring[qs.i] = ft; qs.i = (qs.i + 1) % Q.win; if (qs.n < Q.win) qs.n++;
  if (++qs.cnt % 15 || qs.n < 60 || now - qs.chgT < Q.gap) return;
  const a = qs.sort.subarray(0, qs.n), per = 1000 / (fps || 60); a.set(qs.ring.subarray(0, qs.n)); a.sort();
  const p75 = a[Math.floor(qs.n * 0.75)], p90 = a[Math.floor(qs.n * 0.9)];
  if (p75 > per * Q.slow && qs.lvl < Q.dpr.length - 1) { qualSet(qs.lvl + 1, now); return; }
  qs.okT = p90 < per * Q.ok ? qs.okT + 15 * ft / 1000 : 0;
  if (qs.okT > qs.wait && qs.lvl > 0) qualSet(qs.lvl - 1, now);
}
// 換山後把用得到的縮圖、合成影子、貼圖縮小版、路標牌子先做好：每格只花 WARM_MS 毫秒慢慢做，走到哪裡第一次看到時不會卡一下
const WARM_MS = 3;
let warmQ = [];
function warmBuild(){
  // WebGL：同時把圖先傳上顯示卡（prep），第一次看到時不用等上傳
  const up = (c, rep) => { if (ctx.gpu && c) ctx.prep(c, rep); };
  const q = [], spr = sp => { if (!sp || !sp.c) return; q.push(function(){ mip(sp.c, 1); up(sp.c); }); if (sp.h) q.push(function(){ const h = hzOf(sp); mip(h, 1); up(h); }); q.push(function(){ if (!sp.sd) sprShadow(sp); up(sp.sd.c); }); };
  for (const k in SPR) { const a = SPR[k]; if (Array.isArray(a)) a.forEach(spr); }
  TURF.forEach(function(n){ n.forEach(function(v){ v.forEach(spr); }); });
  for (const k in TEX) { const T = TEX[k]; if (T && T.lv) { q.push(function(){ up(T.c, true); }); for (let nx = 0; nx <= 3; nx++) for (let ny = nx; ny <= 6; ny++) if (nx || ny) q.push(function(){ up(texLevel(T, nx, ny).c, true); }); } }
  props.forEach(function(o){ if (o.type === 'sign') q.push(function(){ getSign(o.text); }); });
  LITE_WARM.forEach(function(id){ q.push(function(){ const L = liteOf(id); if (L) up(L.c); const e = ART.get(id); if (e && e.imgM) up(e.imgM); }); });   // 登山客的光線貼圖（逆光、輪廓光），和鏡射步用的補光圖（art.js relit）
  if (curS && curS.pet) { const P = petIds(curS.pet); [P.step, P.stepR, P.fly, P.flyR].forEach(function(id){ if (id) q.push(function(){ const L = liteOf(id); if (L) up(L.c); }); }); }   // 帶著的寵物走路、飛行圖也先做
  warmQ = q.reverse();
}
function warmStep(){ if (!warmQ.length) return; const t0 = performance.now(); while (warmQ.length && performance.now() - t0 < WARM_MS) warmQ.pop()(); }
S.quality = function(l){ if (l != null) { qualSet(l, performance.now() / 1000); qs.plant = QUAL.plant[l]; qs.turf = QUAL.turf[l]; qs.light = QUAL.light[l]; } return { lvl:qs.lvl, dpr:DPR, wait:qs.wait }; };   // 測試掛鉤：看現在在第幾級（給數字就直接換到那一級）
// 自己這個登山客走路的樣子（隊友、廣場的山友照舊）：門檻和頻率只寫在這張表。秒數都是「真的在走路」的時間（停下來、長按快走不算）
const GAIT = {
  tired:50, veryTired:20,               // 體力低於幾 % 換累的走路圖；再低更慢
  stopAt:0.001,                         // 離停點不到幾公尺就算到了（直接停住）
  stopW:6,                              // 停下、起步時速度每秒收多快
  pace:[1, 0.8, 0.66],                  // 前進速度倍率：正常／累／很累（步伐頻率跟著慢，腳不會在地上滑）
  stride:[1, 0.92, 0.86],               // 步幅倍率：累的時候步子小一點、拖著走
  breath:[null, [70, 120], [35, 60]],   // 累的時候隔多久停下來喘口氣（秒，最短～最長）
  breathDur:[2.2, 3],
  gap:20,                               // 節奏（2026-12-08 主人同意）：兩件小事（泡泡、小跳、喝水擦汗、看風景、喘氣）至少隔幾秒；大事（隨機遭遇、小目標打勾、拍立得）前後也安靜這麼久。喘氣、看風景不會被擋
  happy:70, hop:[60, 120], hopDur:1.1,  // 體力 70% 以上：每 1～2 分鐘開心小跳一下（系統設定減少動態就不跳）
  idle:[100, 180], idleDur:[2, 3], drinkDur:4.2, drinkAt:[2, 3, 0.08],   // 偶爾停下來喝口水或擦汗；drinkAt：後面、前面幾公尺內沒有階梯，而且坡度不超過多少才喝水（階梯、陡坡停下來只擦汗）；drinkDur：喝水那一次停幾秒（收腳要先用掉約半秒，太短 3D 喝不完）
  wipe:[0.35, 0.3, 0.25],               // 停下來時擦汗的機率：基本＋大太陽＋爬坡（其餘是喝水）
  look:6, lookDur:[2.2, 3],             // 觀景台、路線地標在前面幾公尺內：停下來轉頭看
  bendIn:0.034, bendOut:0.02,           // 轉身走路圖只在真的彎道（中彎、大彎；路上每隔幾十公尺就有的小彎不算）：腳下往前 8 公尺的平均彎度超過 bendIn 換上、低於 bendOut 才算彎完（直線上的小擺動不會換）
  bendHold:1 / SX.PACE,                 // 彎度要連續超過門檻這麼多秒（真的在走路的時間；步調快一倍秒數就減半，走進彎道一樣遠才換）才換轉身圖
  stairIn:0.45, stairOut:0.25,          // 爬階梯傾身多大換階梯走路圖（換回來的門檻小一點，不會在階梯段頭尾來回換）
  fit:{ far:4, ease:0.4, near:0.3, max:0.12, still:0.01 },   // 進階梯前對拍子：入口前 far 公尺開始，把差的分散到每一步（步子大小最多差 max 成），走到第一階剛好對上；ease：花幾公尺慢慢換過去；最後 near 公尺不再改；停到 hero.mv 剩不到 still（站定了）就回到平常的步子
  upFull:0.35, upStride:0.75, upPace:1,   // 上坡（不是階梯）：坡度到 35% 算最陡，最陡時步子只剩 0.75。前進速度不在這裡減（真實長度以後坡度快慢由 SX.speedAt 的坡度倍率決定，這裡再減會重複變慢）
  // 步頻方案（主人 2026-12-22 選 C）：速度慢的時候怎麼走
  //   A：每秒步數固定 walkHz，步子跟著變小（小碎步，現在的樣子）
  //   B：一步最小 0.45 公尺，再慢就減少每秒步數（不會碎步，慢的山看起來偏慢動作）
  //   C：一步最小 0.38 公尺，再慢才減少每秒步數（兩者之間）
  cadence:'C', minStep:{ A:0, B:0.45, C:0.38 },
  walkHz:1.1 * SX.PACE,                 // 平路每秒走幾步（每秒 2.2 步；總倍率在 data.js 的 SX.PACE，步速也乘同一個）：每座山都一樣（山友紀錄的速度從每秒 0.24 到 0.83 公尺都有，步數固定、步子大小跟著速度變，走路的樣子才不會一座山快、一座山像慢動作）
  stairHz:1.15 * SX.PACE,               // 爬階梯每秒踩幾階（每秒 2.3 階）：每座山都一樣（但不會比平路走得快：慢的山照原本速度）
  farK:1.15,                            // 長按走平路：步子放大幾倍；剩下的靠步頻（SX.BOOST ÷ farK 倍，見 fastFlat），兩個乘起來剛好是 SX.BOOST。全靠步子放大腿不夠長，身體每一步會沉 25 公分
  stairMax:1.5 * SX.PACE,               // 長按時階梯每秒最多踩幾階（每秒 3 階）：一步只能踩一階，步子不能變大，只好踩快一點（最多快 SX.BOOST 倍）；再快就像用跑的
  stairPace:0.85,                       // 爬階梯：前進速度只剩這麼多（背大背包一階一階往上，約一秒一步多一點）
  tiredOut:4,                           // 累了以後體力要回到 tired + 4 % 才換回一般走路圖
  hold:1.5,                             // 換了一種走路圖以後，至少用這麼多秒才能再換（不會一閃一閃）
  fade:0.25                             // 換圖時兩張交叉淡換幾秒（不會一下子跳成另一張）
};
// 走路圖的高度修正：每張圖量「帽頂到鞋底」佔整格多高（量出來都在 97～100%），用一般走路圖當基準換算，換圖時人不會忽大忽小。重畫了圖要重新量
// 一般走路：hiker_step8（右腳一步 8 格＋鏡射成左腳一步，art.js 的 STEP8），換腳有兩腳並排那一格
const WALK_DRY = 'hiker_step8', WALK_RAIN = 'hiker_rain_step8';
const GAIT_H = { hiker_tired_step8:1, hiker_rain_tired_step8:1, hiker_walk:1, hiker_rain_walk:1, hiker_step8:1, hiker_rain_step8:1, hiker_walk16:1, hiker_rain_walk16:1, hiker_stairs16:1, hiker_rain_stairs16:1, hiker_walk8:1, hiker_rain_walk8:1, hiker_stairs8:1, hiker_rain_stairs8:0.995, hiker_tired_walk8:1, hiker_rain_tired_walk8:1.013, hiker_turn_walk8:1.005, hiker_turn16:1, hiker_rain_turn16:1 };
const gait = { act:null, at:0, dur:0, aflip:false, sid:'', sf:false, tB:90, tH:90, tI:140, lookM:-1, lvl:0, pace:1, mode:'walk', modeT:9, modeF:false, bendT:0, tired:false, pd:0, hx:null, hw:6, vf:1, ask:false, hold:false, cur:'', curF:false, prev:'', prevF:false, k:1 };
const parts = [], flyers = []; let pIdx = 0;
let curS = null, curT = 0, heroDone = false;
// 擋到登山客的東西變透明：這一輪畫世界時登山客已經畫了（heroFront），之後畫的東西都在他前面；蓋住他身體多少，就淡掉多少（最多淡掉 HIDE_A）。
// 急彎時路旁的樹、彎道的大樹會掃過鏡頭和登山客之間，整片蓋住人；所有路旁東西都經過 drawSpr，所以只在這裡處理一次
const HIDE_A = 0.8, HIDE_MAX = 0.35;   // 好幾叢疊在一起時合起來最多還蓋住他 HIDE_MAX（越近的越先讓）
let heroFront = false, heroCov = 0;   // heroCov：這一格擋在登山客前面的東西合起來還蓋住他幾成（巡檢用）

// ═════════ 小工具 ═════════
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
function rgb(h){ if (typeof h !== 'string') return h; if (h.charCodeAt(0) === 114) { const m = h.match(/[\d.]+/g); return [+m[0], +m[1], +m[2]]; } h = h.replace('#',''); if (h.length === 3) h = h[0]+h[0]+h[1]+h[1]+h[2]+h[2]; const n = parseInt(h, 16); return [n>>16&255, n>>8&255, n&255]; }
function css(c){ return 'rgb(' + (c[0]|0) + ',' + (c[1]|0) + ',' + (c[2]|0) + ')'; }
function mix(a, b, t){ a = rgb(a); b = rgb(b); return [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t, a[2]+(b[2]-a[2])*t]; }
function mixs(a, b, t){ return css(mix(a, b, t)); }
function rgba(c, a){ c = rgb(c); return 'rgba(' + (c[0]|0) + ',' + (c[1]|0) + ',' + (c[2]|0) + ',' + a + ')'; }
function LT(c, t){ return mixs(c, '#fff4c8', t == null ? 0.2 : t); }     // 受光色
function SH(c, t){ return mixs(c, '#33305a', t == null ? 0.3 : t); }     // 陰影色（偏藍紫）
function mkrng(s){ s = (s >>> 0) || 1; return function(){ s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
function hashStr(str){ let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
// 整數雜湊 → 0..1（不配置記憶體，用於每幀的路旁植物）
function Hh(i, k){ let n = (Math.imul(i, 374761393) + Math.imul(k, 668265263) + seed) | 0; n = Math.imul(n ^ (n >>> 15), 2246822519); n = Math.imul(n ^ (n >>> 13), 3266489917); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; }
function vn(x, k){ const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return Hh(i, k) * (1 - u) + Hh(i + 1, k) * u; }
function mk(w, h){ const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; }
// 縮圖鏈：大圖要縮很小畫的時候，改用預先縮成一半、四分之一…的版本（第一次用到才做），最後一步最多只縮兩倍
// 手機每格要畫上千張貼圖，直接把幾百像素的原圖縮成幾十像素會大量跳著讀記憶體，是步道畫面最慢的地方
function mip(c, px){
  if (ctx.gpu) return c;   // WebGL：顯示卡自己有縮小版（mipmap）
  const L = c._mip || (c._mip = [c]);
  let k = 0;
  while (L[k].width >= 16 && L[k].width * 0.5 >= px) {
    if (!L[k + 1]) { const s = L[k], h = mk(s.width / 2, s.height / 2); h.getContext('2d').drawImage(s, 0, 0, h.width, h.height); L[k + 1] = h; }
    k++;
  }
  return L[k];
}
function cAt(i){ return (i < 0 || i > N) ? 0 : curve[i]; }
function eAt(i){ return i <= 0 ? 0 : (i > N + 1 ? elev[N + 1] : elev[i]); }
function sAt(i){ return (i < 0 || i > N) ? 0 : stepF[i]; }
function headAt(d){ const x = clamp(d / SEG, 0, N), i = Math.floor(x); return head[i] + (head[i + 1] - head[i]) * (x - i); }

// Path2D 產生器
function pE(x, y, rx, ry, rot){ const p = new Path2D(); p.ellipse(x, y, rx, ry, rot || 0, 0, TAU); return p; }
function pR(x, y, w, h, r){ const p = new Path2D(); r = Math.min(r, w / 2, h / 2); p.moveTo(x + r, y); p.arcTo(x + w, y, x + w, y + h, r); p.arcTo(x + w, y + h, x, y + h, r); p.arcTo(x, y + h, x, y, r); p.arcTo(x, y, x + w, y, r); p.closePath(); return p; }
function pP(pts){ const p = new Path2D(); p.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) p.lineTo(pts[i], pts[i + 1]); p.closePath(); return p; }
// 花邊樹叢輪廓
function pBlob(cx, cy, rx, ry, n, r, jit){
  const p = new Path2D(), pts = [];
  for (let i = 0; i < n; i++) { const a = i / n * TAU, k = 1 + (r() - 0.5) * jit; pts.push(cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k); }
  p.moveTo(pts[0], pts[1]);
  for (let i = 0; i < n; i++) { const j = (i + 1) % n, mx = (pts[i*2] + pts[j*2]) / 2, my = (pts[i*2+1] + pts[j*2+1]) / 2; p.quadraticCurveTo(cx + (mx - cx) * 1.38, cy + (my - cy) * 1.38, pts[j*2], pts[j*2+1]); }
  p.closePath(); return p;
}
// 賽璐璐：先鋪陰影色，再把受光色往右上偏移（光從右上來），最後描墨線
function cel(c, p, lt, sh, dx, dy, lw){
  c.fillStyle = sh; c.fill(p);
  c.save(); c.clip(p); c.translate(dx, dy); c.fillStyle = lt; c.fill(p); c.restore();
  if (lw) { c.lineWidth = lw; c.strokeStyle = INK; c.stroke(p); }
}
function dot(c, x, y, r, col){ c.beginPath(); c.ellipse(x, y, r, r, 0, 0, TAU); c.fillStyle = col; c.fill(); }
function seg(c, x1, y1, x2, y2){ c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); }
function sText(g, txt, x, y, size, col){ g.save(); g.translate(x, y); g.scale(size / 40, size / 40); g.font = '700 40px ' + FONT; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = col; g.fillText(txt, 0, 0); g.restore(); }

// ═════════ 道具貼圖（預先畫好；另存一份霧化剪影做空氣透視） ═════════
function sprite(wm, hm, ppm, fn, sink){
  const s = sink || 0; let c = mk(wm * ppm, hm * ppm); const g = c.getContext('2d');
  g.scale(ppm, ppm); g.translate(wm / 2, hm - 0.03); g.lineJoin = g.lineCap = 'round';
  fn(g);
  // 整體柔和漸層：右上暖光、左下冷影
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-atop';
  const gr = g.createLinearGradient(c.width, 0, 0, c.height);
  gr.addColorStop(0, 'rgba(255,238,190,0.24)'); gr.addColorStop(0.5, 'rgba(255,238,190,0)'); gr.addColorStop(1, 'rgba(40,36,80,0.2)');
  g.fillStyle = gr; g.fillRect(0, 0, c.width, c.height);
  c = sunk(c, s);
  const o = { c:c };
  return { c:c, h:hazed(o), o:o, w:wm, hm:hm * (1 - s), ax:0.5 };
}
// Gemini 美術圖做成同樣格式的貼圖；hm 是實際高度（公尺）。沒有這張圖就回 null
const ART = SX.art || { get(){ return null; }, crop(){ return null; }, drawFrame(){ return false; }, drawOver(){ return false; }, mirrored(){ return false; }, onLoad(){} };
if (ART.onFree) ART.onFree(function(img){ if (glc) glc.drop(img); });   // 美術圖放掉時（一分鐘沒在用，見 js/artgroups.js）WebGL 的貼圖一起刪
// 跟哪座山無關的貼圖（美術圖裁好、底部壓暗的版本、路面貼圖）只做一次，換山時重複用
// 以前每換一座山就重做一百多張大畫布（約 50 MB），手機要等回收才放掉，越玩越吃記憶體、越卡
const KEEP = {};
// 蓋一座山要半秒：拆成一段一段（function* 每個 yield 停一下），可以一次做完（runAll），也可以趁玩家在看出發前檢查時慢慢做（S.mountainAhead）
const runAll = g => { let r; do r = g.next(); while (!r.done); return r.value; };
function keep(key, make){ let v = KEEP[key]; if (!v) { v = make(); if (v) KEEP[key] = v; } return v; }
// 不再用的畫布馬上釋放（連同縮圖鏈）：iPhone 的畫布記憶體有上限，等自動回收太慢
function free(c){ if (!c || !c.getContext) return; if (glc) glc.drop(c); if (c._mip) for (let i = 1; i < c._mip.length; i++) c._mip[i].width = c._mip[i].height = 0; c._mip = null; c.width = c.height = 0; }   // WebGL 的貼圖一起刪
// 霧化剪影：跟著這座山的霧色，霧色換了才重做（舊的那張釋放）
function hazed(o){
  if (o.hk !== hazeCss) {
    free(o.h);
    const c = o.c, h = mk(c.width / 2, c.height / 2), hg = h.getContext('2d');
    hg.drawImage(c, 0, 0, h.width, h.height); hg.globalCompositeOperation = 'source-atop'; hg.fillStyle = hazeCss; hg.fillRect(0, 0, h.width, h.height);
    o.h = h; o.hk = hazeCss;
  }
  return o.h;
}
// 植物頂上的積雪（2026-11-24 回報只有路上有雪、旁邊的植物沒有）：每張圖第一次在下雪時畫到才做一張「朝上那一圈邊」的白色貼圖（圖形塗白，
// 再挖掉正上方 SNOWCAP.d 倍圖高以內也有東西的像素，只剩朝上的邊），之後地上有積雪就疊上去（積雪多寡跟著 snowAmt 淡入）
const SNOWCAP = { d:0.035, col:'#f4f8fc', a:0.92, from:0.45, to:0.75, stop:3 };   // stop：雪停了以後天上的雪多快停（每秒；地上的積雪照樣慢慢融）
let snowCapA = 0;
function snowCap(o){
  if (o.snc !== undefined) return o.snc;
  const c = o.c; if (!c || !c.width) return (o.snc = null);
  const t = mk(c.width, c.height), g = t.getContext('2d'), d = Math.max(2, Math.round(c.height * SNOWCAP.d));
  g.drawImage(c, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = SNOWCAP.col; g.fillRect(0, 0, t.width, t.height);
  g.globalCompositeOperation = 'destination-out'; g.drawImage(c, 0, d);
  g.globalCompositeOperation = 'destination-in'; g.globalAlpha = SNOWCAP.a; g.drawImage(c, 0, 0);
  return (o.snc = t);
}
// 霧化剪影：時段換了霧色（hazeUpd）之後第一次畫到才重做（o 是存原圖和剪影的那個物件）
function hzOf(sp){ return sp.o ? hazed(sp.o) : sp.h; }
function artSpr(id, hm, v){
  const sv = SEASON_VEG[seasonId], vt = VEG_TINT[id], sk = seasonK(), va = vt && v != null ? v : -1;
  const o = keep('spr:' + id + (sv && vt ? ':' + seasonId + sk : '') + (va >= 0 ? ':v' + va : ''), function(){ const c0 = ART.crop(id); if (!c0) return null; const k = 1 - (SINK[id] || 0), c = sunk(c0, SINK[id] || 0); if (sv && vt) seasonTint(c, sv[0], sv[1] * vt * sk * (va >= 0 ? VEG_VAR[va].k : 1)); if (va >= 0) vegShade(c, va); groundShade(c); if (SOFT_BASE[id]) softBase(c, hashStr(id)); return { c:c, k:k }; });
  return o ? { c:o.c, h:hazed(o), o:o, w:hm * o.k * o.c.width / o.c.height, hm:hm * o.k, ax:0.5, shared:true } : null;   // shared：換山時不能釋放；埋進土裡的那截不算高度，寬度照原比例
}
// 左右鏡射的美術圖貼圖（長椅背面左右各一張，都朝前方）：做一次存起來
function artSprM(id, hm){
  const o = keep('sprM:' + id, function(){ const a = artSpr(id, hm); if (!a) return null; const c = mk(a.c.width, a.c.height), g = c.getContext('2d'); g.translate(c.width, 0); g.scale(-1, 1); g.drawImage(a.c, 0, 0); return { c:c, k:a.hm / hm }; });
  return o ? { c:o.c, h:hazed(o), o:o, w:hm * o.k * o.c.width / o.c.height, hm:hm * o.k, ax:0.5, shared:true } : null;
}
// 樹埋進土裡：Gemini 的樹圖底部畫了一整圈樹根，照圖底貼在地面上，樹根就整片浮在地表上。
// 每張圖往下埋「圖高的幾成」（量的是樹幹和樹根交界往下多少，只留樹幹底和樹根最上面一點點）；沒列的圖不埋。
// 程式畫的樹沒有樹根，只埋一點點（SINK_DEF），樹幹底才不會像切齊的紙片
// 2026-11-24 玩家回報樹根整片露在地上：重新量每張圖底部每一列的寬度（裁掉透明邊後，從最下面往上每 2% 一列），
// 樹根往外張開的那段到「寬度回到樹幹寬」為止：松樹約 7%、闊葉樹約 17%、大樹約 26%、櫻花約 9%、祈福樹約 5%；埋到只剩最上面一小截（約四分之一）
const HILL_ALT = 1000;   // 山頂海拔低於這個算郊山（象山、觀音山）
const SINK = { tree_pine:0.07, tree_pine_snow:0.07, tree_broad:0.155, tree_big:0.215, tree_sakura:0.085, wish_tree:0.045, bush_rhodo:0.03, rock_moss:0.03, trunk_close:0.01, tree_acacia:0.12, tree_maple:0.12, tree_cedar:0.05, tree_redpine:0.06, tree_hemlock:0.06, tree_fir:0.04, tree_bamboo:0.01 };   // 第 35 批的樹：照圖底樹根張開的高度估的
const SINK_DEF = 0.03;
const SINK_SOFT = 0.04;   // 切口往上這麼高（佔留下來的高度）慢慢變透明，像被土和草蓋住，不會有一條切齊的線
// 把圖底部 s 那一截切掉（只做一次，存起來；原圖釋放），切口淡出
function sunk(c, s){
  if (!(s > 0)) return c;
  const h = Math.max(2, Math.round(c.height * (1 - s))), d = mk(c.width, h), g = d.getContext('2d'), fh = Math.max(2, h * SINK_SOFT);
  g.drawImage(c, 0, 0);
  const gr = g.createLinearGradient(0, h - fh, 0, h);
  gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.85)');
  g.globalCompositeOperation = 'destination-out'; g.fillStyle = gr; g.fillRect(0, h - fh, c.width, fh);
  free(c);
  return d;
}
// 草、花、蕨類的根部（美術圖底部是切齊的一條橫線，像貼紙被剪掉下緣）：每一欄淡掉的高度不一樣（圖高 4～13%，左右高低起伏），
// 再在根部後面墊一團深褐綠的接觸陰影（只在透明的地方看得到），根像長在草皮、石縫裡。每張圖做一次存起來，畫的時候不用多花時間
const SOFT_BASE = { grass_tuft:1, flowers:1, fern:1, grass_clumps:1 };
function softBase(c, seedK){
  const w = c.width, h = c.height; if (w < 4 || h < 8) return;
  const g = softFade(c, seedK);
  const ew = w * 0.42, eh = Math.max(2, h * 0.07), cy = h - eh * 1.15;
  g.save(); g.globalCompositeOperation = 'destination-over'; g.translate(w / 2, cy); g.scale(1, eh / ew);
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, ew); gr.addColorStop(0, 'rgba(44,46,22,0.5)'); gr.addColorStop(0.6, 'rgba(44,46,22,0.22)'); gr.addColorStop(1, 'rgba(44,46,22,0)');
  g.fillStyle = gr; g.fillRect(-ew, -ew, ew * 2, ew * 2); g.restore();
}
// 只做根部每一欄淡出高度不一樣（不墊陰影）：一整排好幾叢的草帶用（陰影每叢自己畫；整條墊一大團會變成一條橫帶）
function softFade(c, seedK){
  const w = c.width, h = c.height, g = c.getContext('2d'); if (w < 4 || h < 8) return g;
  const im = g.getImageData(0, 0, w, h), d = im.data, r = mkrng(seedK), kn = [], n = Math.max(3, Math.round(w / 24));
  for (let q = 0; q <= n; q++) kn.push(r());
  for (let x = 0; x < w; x++) {
    const u = x / (w - 1) * n, i = Math.min(n - 1, u | 0), t = u - i, sm = t * t * (3 - 2 * t), v = kn[i] * (1 - sm) + kn[i + 1] * sm;
    const hc = h * (0.04 + 0.09 * v), cut = hc * 0.3;
    for (let y = Math.max(0, Math.floor(h - hc)); y < h; y++) {
      const e = clamp((h - y - cut) / (hc - cut), 0, 1), p = (y * w + x) * 4 + 3;
      d[p] *= e * e * (3 - 2 * e);
    }
  }
  g.putImageData(im, 0, 0);
  return g;
}
// 底部壓暗：物件靠近地面的地方比較暗（環境遮蔽），才不會像貼在地上的紙片
function groundShade(c){
  const g = c.getContext('2d'), gr = g.createLinearGradient(0, c.height, 0, c.height * 0.78);
  gr.addColorStop(0, 'rgba(40,30,46,0.42)'); gr.addColorStop(1, 'rgba(40,30,46,0)');
  g.save(); g.globalCompositeOperation = 'source-atop'; g.fillStyle = gr; g.fillRect(0, c.height * 0.78, c.width, c.height * 0.22); g.restore();
}
// 有美術圖就用圖（一張），沒有就用程式畫的那組
function artOr(id, hm, list){ if (VEG_TINT[id]) { const vs = VEG_VAR.map((_, v) => artSpr(id, hm, v)); return vs[0] ? vs : list; } const a = artSpr(id, hm); return a ? [a] : list; }   // 植物：深淺幾個版本；其他一張
// 貼近鏡頭的高樹幹：trunk_close 只畫了一小截（約 2 公尺），去掉上下切口、一截正一截倒疊成整棵樹那麼高（只做一次）
// 樹冠在畫面上緣外面，所以只在樹幹頂端超出畫面上緣時才看得到（畫的時候依頂端位置慢慢淡入）
const TRUNK_TILES = 11;
function trunkSpr(hm){
  const o = keep('trunk:tall', function(){
    const e = ART.get('trunk_close'); if (!e) return null;
    const f = e.frames[0], sy = f.y + f.h * 0.09, sh = f.h * 0.84, w = Math.round(Math.min(160, f.w)), th = Math.round(w * sh / f.w), c = mk(w, th * TRUNK_TILES), g = c.getContext('2d');
    for (let k = 0; k < TRUNK_TILES; k++) { g.save(); g.translate(0, k * th + (k & 1 ? th : 0)); g.scale(1, k & 1 ? -1 : 1); g.drawImage(e.img, f.x, sy, f.w, sh, 0, 0, w, th); g.restore(); }
    return { c:sunk(c, SINK.trunk_close), k:1 - SINK.trunk_close };
  });
  return o ? { c:o.c, h:hazed(o), o:o, w:hm * o.k * o.c.width / o.c.height, hm:hm * o.k, ax:0.5, shared:true } : null;
}
// 路面／草地貼圖（俯視、可無縫拼接）：m 是一張圖代表幾公尺
const TRAIL_TEX = { dirt:'ground_dirt', stairs:'ground_stone', scree:'ground_scree' };
let TEX = {};
// 木棧道的木板路面（給立體地面用）：一張可以直向無縫重複的圖，PLANK_N 片木板，每片深淺不一、幾條木紋、板縫一條暗線加一條受光的板邊（顏色跟舊畫法一樣）
const PLANK_N = 16, PLANK_PX = 256, PLANK_COL = '#c2925e';
function plankTex(){
  if (!ctx) return null;
  const T = keep('texp:plank', function(){
    if (!patOK()) return null;
    const m = RW * 2, w = PLANK_PX, ph = w * SEG / PLANKS / m, h = Math.round(ph * PLANK_N), c = mk(w, h), g = c.getContext('2d'), lw = Math.max(1, ph * 0.05);
    g.fillStyle = PLANK_COL; g.fillRect(0, 0, w, h);
    for (let k = 0; k < PLANK_N; k++) {
      const y0 = k * h / PLANK_N, y1 = (k + 1) * h / PLANK_N, v = Hh(k, 162) - 0.5, a = Math.abs(v) * WOOD_VAR * (v > 0 ? 0.55 : 1);
      g.fillStyle = v > 0 ? 'rgba(255,226,170,' + a + ')' : 'rgba(60,36,22,' + a + ')'; g.fillRect(0, y0, w, y1 - y0);
      g.strokeStyle = 'rgba(70,44,28,0.16)'; g.lineWidth = 1; g.beginPath();
      for (let q = 0; q < 4; q++) { const x = Hh(k, 170 + q) * w, y = lerp(y0, y1, 0.2 + 0.6 * Hh(k, 174 + q)), L = (0.25 + 0.3 * Hh(k, 178 + q)) * w * 0.4; g.moveTo(x, y); g.lineTo(x + L, y); g.moveTo(x - w, y); g.lineTo(x + L - w, y); }
      g.stroke();
      g.fillStyle = 'rgba(52,34,24,0.55)'; g.fillRect(0, y0, w, lw); g.fillStyle = 'rgba(255,236,196,0.35)'; g.fillRect(0, y0 + lw, w, lw * 0.6);
    }
    return { w:w, c:c, lv:{} };
  });
  return T ? { T:T, w:T.w, m:RW * 2, c:T.c, lv:T.lv } : null;
}
function mkTex(id, m){
  if (!ctx) return null;
  const T = keep('tex:' + id, function(){ const c = ART.crop(id); if (!c) return null; return patOK() ? { w:c.width, c:c, lv:{} } : null; });
  return T ? { T:T, w:T.w, m:m, c:T.c, lv:T.lv } : null;
}
// 貼圖的縮小版（橫、直各自縮 2^nx、2^ny 倍；用重複貼圖去縮，接縫才接得起來）：遠處的路面、草地一個像素蓋好幾個貼圖點時用
function texLevel(T, nx, ny){
  const key = nx * 16 + ny; let L = T.lv[key];
  if (!L) {
    // 一次只縮一半（從上一級縮），每一級都是前一級的平均：一次縮很多倍會跳著取樣、顆粒感跟相鄰一級不同，遠處路面換級時會看到一條明暗分界跟著走
    const px = nx > 0 ? nx - 1 : 0, py = nx > 0 ? ny : ny - 1, src = px || py ? texLevel(T, px, py).c : T.c, c = T.c;
    const w = Math.max(1, Math.round(c.width / (1 << nx))), h = Math.max(1, Math.round(c.height / (1 << ny))), d = mk(w, h), g = d.getContext('2d');
    g.scale(w / src.width, h / src.height); g.fillStyle = g.createPattern(src, 'repeat'); g.fillRect(0, 0, src.width, src.height);
    L = T.lv[key] = { sx:c.width / w, sy:c.height / h, c:d };
  }
  return L;
}
const TEX_MTX = typeof DOMMatrix === 'function' ? new DOMMatrix() : null;
// 重複貼圖的「圖案」跟著畫筆走：WebGL 畫筆和 Canvas 2D 各存一份（換畫筆時不會拿到另一邊的）。o 是有 c（畫布）的貼圖或縮小版
function patOf(o){ return ctx.gpu ? (o.pg || (o.pg = ctx.createPattern(o.c, 'repeat'))) : (o.p2 || (o.p2 = ctx.createPattern(o.c, 'repeat'))); }
// 圖案能不能自己設變換（很舊的瀏覽器不行，地面就不貼圖）；WebGL 畫筆一定可以
let patOk = null;
function patOK(){ if (patOk == null) { const p = mk(1, 1).getContext('2d').createPattern(mk(1, 1), 'repeat'); patOk = !!(p && p.setTransform); } return patOk; }   // 每段路都要對一次貼圖，重複用同一個矩陣不另外配置
// 不能無縫拼接的圖（例如苔蘚石板、木頭階梯）先鏡射拼成可以無縫重複的一張（只做一次，換山時重複用）
// r：要用的那一塊（佔原圖的比例 [x0, y0, x1, y1]）；mx、my：左右、上下要不要鏡射；px：每一塊縮成多寬（像素，省記憶體）
function mirTex(id, m, r, mx, my, px){
  if (!ctx) return null;
  const T = keep('texm:' + id, function(){
    const e = ART.get(id); if (!e) return null;
    const f = e.frames[0], sx = f.x + f.w * r[0], sy = f.y + f.h * r[1], sw = f.w * (r[2] - r[0]), sh = f.h * (r[3] - r[1]);
    const w = Math.round(Math.min(px, sw)), h = Math.round(w * sh / sw), c = mk(w * (mx ? 2 : 1), h * (my ? 2 : 1)), g = c.getContext('2d');
    for (let a = 0; a < (mx ? 2 : 1); a++) for (let b = 0; b < (my ? 2 : 1); b++) {
      g.save(); g.translate(a ? w * 2 : 0, b ? h * 2 : 0); g.scale(a ? -1 : 1, b ? -1 : 1); g.drawImage(e.img, sx, sy, sw, sh, 0, 0, w, h); g.restore();
    }
    return patOK() ? { w:c.width, c:c, lv:{} } : null;
  });
  return T ? { T:T, w:T.w, m:m, c:T.c, lv:T.lv } : null;
}
// 草地貼圖：ground_grass 一張代表 4 公尺，同一張一直重複，山坡上看得出一格一格的方塊。先做一張 2×2 的大圖（代表 8 公尺，只做一次）：
// 底下是原圖 2×2，上面疊一張錯開半格的原圖，用一張大範圍、會循環的雜訊決定哪裡露出哪一張，再疊一層大範圍的明暗起伏。
// 兩張都是無縫的、雜訊也照 8 公尺循環，所以大圖本身還是無縫；重複的距離變成兩倍，格子的規律被打散。畫的時候跟以前一樣一次貼完，不多花時間
const GRASS_TILE = 512;   // 大圖每一格幾像素（整張 1024，顯示卡剛好是 2 的次方）
// 2026-11-23 玩家回報草地一塊一塊。原圖本身是同一小張 2×2 拼成的，裡面深綠葉叢和黃綠草地排成整齊的格子（每格約 0.7 公尺，亮暗差到 114～158，顏色也一深綠一黃綠），
// 鋪在山坡上就是一格一格的方塊。先把這種「大塊的顏色明暗」紅綠藍各自往整張的平均拉平（只留草葉、小花這種細節），再做下面的 2×2 大圖
const GRASS_FLAT = { cell:8, r:2, k:1 };   // 大塊顏色取樣每格幾像素、模糊半徑幾格（橫直各做兩次）、拉平幾成（1＝大塊的顏色差完全拉平）
function* grassFlat(c0, S){
  const t = mk(S, S), g = t.getContext('2d'); g.drawImage(c0, 0, 0, S, S);
  const P = GRASS_FLAT, n = S / P.cell, im = g.getImageData(0, 0, S, S), d = im.data, tmp = new Float32Array(n * n), L = [], mean = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    yield; const l = L[c] = new Float32Array(n * n);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) l[((y / P.cell) | 0) * n + ((x / P.cell) | 0)] += d[(y * S + x) * 4 + c];
    for (let k = 0; k < n * n; k++) { l[k] /= P.cell * P.cell; mean[c] += l[k] / (n * n); }
    for (let pass = 0; pass < 4; pass++) {   // 頭尾繞回來模糊，貼圖照樣無縫
      const hz = !(pass & 1), src = pass & 1 ? tmp : l, dst = pass & 1 ? l : tmp;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let s = 0; for (let o = -P.r; o <= P.r; o++) s += hz ? src[j * n + (i + o + n) % n] : src[((j + o + n) % n) * n + i]; dst[j * n + i] = s / (P.r * 2 + 1); }
    }
  }
  yield;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {   // 每點周圍的大塊顏色（雙線性、頭尾繞回）跟平均差多少，就補回多少
    const fx = x / P.cell - 0.5, fy = y / P.cell - 0.5, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy, a = (iy + n) % n * n, b = (iy + 1) % n * n, i0 = (ix + n) % n, i1 = (ix + 1) % n, p = (y * S + x) * 4;
    for (let c = 0; c < 3; c++) { const l = L[c]; d[p + c] += (mean[c] - lerp(lerp(l[a + i0], l[a + i1], tx), lerp(l[b + i0], l[b + i1], tx), ty)) * P.k; }
  }
  g.putImageData(im, 0, 0);
  return t;
}
function grassTex(){
  if (!ctx) return null;
  const T = keep(grassKey(), () => runAll(grassBake()));
  return T ? { T:T, w:T.w, m:8, c:T.c, lv:T.lv } : null;
}
const grassKey = () => 'texg:ground_grass' + seasonKey();
function* grassBake(){
    const cr = grassCrop(); if (!cr || !patOK()) return null; yield;
    const S = GRASS_TILE, W2 = S * 2, a = mk(W2, W2), b = mk(W2, W2), ga = a.getContext('2d'), gb = b.getContext('2d'), ox = S * 0.5, oy = S * 0.37, c0 = yield* grassFlat(cr, S);
    free(cr); yield;
    for (let x = 0; x < 2; x++) for (let y = 0; y < 2; y++) ga.drawImage(c0, x * S, y * S, S, S);
    for (let x = -1; x < 2; x++) for (let y = -1; y < 2; y++) gb.drawImage(c0, x * S + ox, y * S + oy, S, S);
    // 第三張：左右鏡射、再錯開另一個位置（2026-11-24 玩家意見：草地看得出斜斜排列的格子）。原圖的草叢排成斜的格子，錯開的那張還是同一個方向；
    // 鏡射那張的斜格子方向相反，用另一張雜訊一片一片混進來，斜線排列就被打散（鏡射的無縫圖還是無縫，整張照樣可以一直重複）
    const cM = mk(W2, W2), gm = cM.getContext('2d'), ox2 = S * 0.27, oy2 = S * 0.71;
    gm.scale(-1, 1); for (let x = -2; x < 2; x++) for (let y = -1; y < 2; y++) gm.drawImage(c0, x * S - ox2, y * S + oy2, S, S);
    free(c0); yield;
    const A = ga.getImageData(0, 0, W2, W2), B = gb.getImageData(0, 0, W2, W2), CM = gm.getImageData(0, 0, W2, W2), d = A.data, e = B.data, fM = CM.data, r = mkrng(0x6a5d), L1 = 4, L2 = 8, n1 = [], n2 = [], n3 = [];
    for (let k = 0; k < L1 * L1; k++) n1.push(r()); for (let k = 0; k < L2 * L2; k++) n2.push(r()); for (let k = 0; k < L1 * L1; k++) n3.push(r());
    free(cM);
    const pn = (n, L, x, y) => { const fx = x / W2 * L, fy = y / W2 * L, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy, sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty), i0 = ix % L, i1 = (ix + 1) % L, j0 = iy % L, j1 = (iy + 1) % L;
      return lerp(lerp(n[j0 * L + i0], n[j0 * L + i1], sx), lerp(n[j1 * L + i0], n[j1 * L + i1], sx), sy); };   // 會循環的雜訊（每 L 格繞回來）
    const mix = (y0, y1) => { for (let y = y0; y < y1; y++) for (let x = 0; x < W2; x++) {
      const m = clamp((pn(n1, L1, x, y) - 0.35) / 0.3, 0, 1), k = 0.92 + 0.16 * pn(n2, L2, x, y), p = (y * W2 + x) * 4;
      const q = clamp((pn(n3, L1, x, y) - 0.38) / 0.28, 0, 1) * 0.9;   // 鏡射那張混進來多少
      for (let c = 0; c < 3; c++) { const v = d[p + c] + (e[p + c] - d[p + c]) * m; d[p + c] = (v + (fM[p + c] - v) * q) * k; }
    } };
    for (let y = 0; y < W2; y += W2 / 8) { yield; mix(y, y + W2 / 8); }
    yield* grassDestreak(d, W2); yield;
    ga.putImageData(A, 0, 0); free(b);
    return { w:W2, c:a, lv:{} };
}
// 草地大圖裡「橫向很長、上下很窄」的明暗條紋拿掉（只做一次）：遠處山坡的貼圖上下壓扁十幾倍、左右只壓幾倍，原圖裡一排草叢、一條稍暗的橫帶
// 壓扁以後就是畫面上一條細細的橫線（2026-11-24 掃描：合歡山 900、香山 400、七星山 1100…，每段貼圖接得起來以後一條線一路橫過整片坡）。
// 做法：每一列先左右平均（GRASS_STREAK.w 像素，循環），再上下平均（h 像素），兩者的差就是橫條紋，每個顏色各自減掉；草葉、花這種上下長或一小點的細節不動
const GRASS_STREAK = { w:128, h:64 };
function* grassDestreak(d, S){
  const w = GRASS_STREAK.w, h = GRASS_STREAK.h, m = S - 1, R = new Float32Array(S * S), V = new Float32Array(S * S), acc = new Float32Array(S);   // S 是 2 的次方：循環用 & m
  for (let c = 0; c < 3; c++) {
    yield; for (let p = 0, q = c; p < S * S; p++, q += 4) V[p] = d[q];
    for (let y = 0; y < S; y++) {   // 左右平均（循環）
      const o = y * S; let s = 0;
      for (let x = -w / 2; x < w / 2; x++) s += V[o + (x & m)];
      for (let x = 0; x < S; x++) { R[o + x] = s / w; s += V[o + ((x + w / 2) & m)] - V[o + ((x - w / 2) & m)]; }
    }
    yield;
    acc.fill(0);   // 再上下平均（循環，一整列一起算），減掉兩者的差
    for (let y = -h / 2; y < h / 2; y++) { const o = (y & m) * S; for (let x = 0; x < S; x++) acc[x] += R[o + x]; }
    for (let y = 0; y < S; y++) {
      const o = y * S, a = ((y + h / 2) & m) * S, b = ((y - h / 2) & m) * S;
      for (let x = 0; x < S; x++) { const p = o + x; d[p * 4 + c] = V[p] - R[p] + acc[x] / h; acc[x] += R[a + x] - R[b + x]; }
    }
  }
}
// 大範圍的草色起伏（2026-11-24 玩家意見：草地不要看得出重複的方塊）：一張 64×64 的柔和雜訊（代表 GMAC.m 公尺，跟草地貼圖的 8 公尺不成倍數，
// 兩張疊起來要好幾百公尺才重複一次），一片偏暖金（午後的光）、一片偏深綠（背光的草）、中間透明，疊在草地貼圖上。第一次用到時做一次存起來，每格只貼
const GMAC = { m:27, a:1, sub:90, near:14, far:110, n:[4, 9], dark:[44, 74, 40, 0.26], warm:[255, 226, 140, 0.18] };
function macroTex(){
  if (!ctx) return null;
  const K = keep('grassmacro', function(){
    if (!patOK()) return null;
    const S = 64, c = mk(S, S), g = c.getContext('2d'), im = g.createImageData(S, S), d = im.data, r = mkrng(0x51ac);
    const L1 = GMAC.n[0], L2 = GMAC.n[1], n1 = [], n2 = [];
    for (let k = 0; k < L1 * L1; k++) n1.push(r()); for (let k = 0; k < L2 * L2; k++) n2.push(r());
    const pn = (n, L, x, y) => { const fx = x / S * L, fy = y / S * L, ix = Math.floor(fx), iy = Math.floor(fy), tx = ease01(fx - ix), ty = ease01(fy - iy), i0 = ix % L, i1 = (ix + 1) % L, j0 = iy % L, j1 = (iy + 1) % L;
      return lerp(lerp(n[j0 * L + i0], n[j0 * L + i1], tx), lerp(n[j1 * L + i0], n[j1 * L + i1], tx), ty); };   // 會循環的雜訊：左右上下接得起來
    const D = GMAC.dark, Wm = GMAC.warm;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const v = pn(n1, L1, x, y) * 0.7 + pn(n2, L2, x, y) * 0.3, p = (y * S + x) * 4, dk = ease01((0.47 - v) / 0.2), wm = ease01((v - 0.53) / 0.2);
      const C = dk > wm ? D : Wm, k = Math.max(dk, wm);
      d[p] = C[0]; d[p + 1] = C[1]; d[p + 2] = C[2]; d[p + 3] = 255 * C[3] * k;
    }
    g.putImageData(im, 0, 0);
    return { w:S, c:c, lv:{} };
  });
  return K ? { T:K, w:K.w, m:GMAC.m, c:K.c, lv:K.lv } : null;
}
// 階梯立面（面對鏡頭那一面）的貼圖：石階用花崗岩石塊（約 5 排石頭）、土路和木棧道的陡段用木頭階梯（約 3 根橫木）
// m：圖寬代表幾公尺（石頭一排約 0.25 公尺高，跟一階差不多）；rows：圖裡有幾排，每階隨機對齊其中一排
const RISER_J = 22;
const RISER = { stairs:{ id:'ground_riser_stone', m:2.2, rows:5 }, wood:{ id:'ground_riser_wood', m:2.6, rows:3, r:[0.16, 0.3, 0.86, 0.95], hx:2.2 } };
// ───────── 地面貼圖打散重複（2026-11-24 核准，不用新圖）─────────
// 路面每 2.6 公尺就是同一張圖，走路時看得出一格一格重複。換山時把這座山用到的路面貼圖各做一張「打散版」（只做一次，換山時放掉沒用到的）：
// 底下照原圖鋪滿，上面蓋 VARY.n 片「同一張圖轉 180 度（俯視、方向不重要的再加轉 90 度）、左右鏡射、錯開位置」的版本，每片用一塊邊緣很柔、會繞回來的圓形遮罩混進來。
// 原圖是無縫的，轉 90 度倍數、鏡射、平移以後還是同一個週期的無縫圖，遮罩也在整張上繞回來，所以打散版照樣無縫：texRun、texRunAB、texSide、grassUV 的貼圖座標算法都不變，
// 只是一張代表的公尺數變成 grow 倍（768 像素的圖做成 2×2 張大、重複距離變兩倍；本來就很大的鏡射圖照原大小，只打散裡面）。大範圍明暗、色調起伏另外用 macroTex 蓋（路面也蓋）
const VARY = { n:7, r:[0.16, 0.3], solid:0.42, big:768, road:0.5, roadJ:60 };   // solid：遮罩中心多大一圈是全蓋；big：寬不超過這麼多像素的圖做成 2×2；road：路面蓋 macroTex 的濃度（草地的幾成）
let VT = {}, vtUsed = {};
function varyTex(key, T, rot90){
  if (!T || !T.c || !TEX_MTX) return T;
  vtUsed[key] = 1;
  let V = VT[key];
  if (!V) {
    const s = T.c.width, g2 = s <= VARY.big && T.c.height === s ? 2 : 1, S2 = s * g2, H2 = T.c.height * g2, c = mk(S2, H2), g = c.getContext('2d'), tmp = mk(S2, H2), gt = tmp.getContext('2d'), msk = mk(S2, H2), gm = msk.getContext('2d'), r = mkrng(hashStr(key));
    const p0 = g.createPattern(T.c, 'repeat'); g.fillStyle = p0; g.fillRect(0, 0, S2, H2);
    const sq = T.c.width === T.c.height;
    for (let k = 0; k < VARY.n; k++) {
      const rot = sq ? (rot90 ? (r() * 4) | 0 : (r() < 0.5 ? 0 : 2)) : (r() < 0.5 ? 0 : 2), flip = r() < 0.5, ox = r() * s, oy = r() * T.c.height, cx = r() * S2, cy = r() * H2, rad = lerp(VARY.r[0], VARY.r[1], r()) * Math.min(S2, H2);
      const p = gt.createPattern(T.c, 'repeat'), M = new DOMMatrix().translateSelf(ox, oy).rotateSelf(rot * 90).scaleSelf(flip ? -1 : 1, 1);
      p.setTransform(M); gt.globalCompositeOperation = 'copy'; gt.fillStyle = p; gt.fillRect(0, 0, S2, H2);
      gm.globalCompositeOperation = 'copy'; gm.fillStyle = 'rgba(0,0,0,0)'; gm.fillRect(0, 0, S2, H2); gm.globalCompositeOperation = 'lighter';
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {   // 遮罩在整張上繞回來（跨過邊的那一片從對邊接回來）
        const x = cx + dx * S2, y = cy + dy * H2; if (x + rad < 0 || x - rad > S2 || y + rad < 0 || y - rad > H2) continue;
        const gr = gm.createRadialGradient(x, y, 0, x, y, rad);
        for (let q = 0; q <= 6; q++) { const t = q / 6; gr.addColorStop(t, 'rgba(0,0,0,' + (t < VARY.solid ? 1 : ease01(1 - (t - VARY.solid) / (1 - VARY.solid))).toFixed(3) + ')'); }
        gm.fillStyle = gr; gm.fillRect(x - rad, y - rad, rad * 2, rad * 2);
      }
      gt.globalCompositeOperation = 'destination-in'; gt.drawImage(msk, 0, 0);
      g.drawImage(tmp, 0, 0);
    }
    free(tmp); free(msk);
    V = VT[key] = { w:S2, c:c, lv:{}, g:g2 };
  }
  return { T:V, w:V.w, m:T.m * V.g, c:V.c, lv:V.lv };
}
// 換山時：這座山沒用到的打散版（和它的縮小版）放掉，iPhone 的畫布記憶體才不會一座山一座山累積
function varyFree(){ for (const k in VT) if (!vtUsed[k]) { const V = VT[k]; for (const q in V.lv) free(V.lv[q].c); free(V.c); delete VT[k]; } }
function buildTex(){
  const tr = TH.trail || 'dirt', rs = tr === 'stairs' ? RISER.stairs : tr === 'scree' ? null : RISER.wood;
  vtUsed = {};
  TEX = { road:varyTex('road:' + tr, tr === 'scree' ? mirTex(TRAIL_TEX[tr], RW * 4, [0, 0, 1, 1], true, true, 768) : mkTex(TRAIL_TEX[tr], RW * 2), tr !== 'stairs'),   // 石板路有方向（石塊順著路排），只轉 180 度、鏡射；土路、碎石路再加轉 90 度   // 碎石路那張上面亮、下面暗（上下緣差很多），每 2.4 公尺路面一條明暗分界：鏡射拼成無縫的一組
    grass:varyTex('grass' + seasonKey(), grassTex(), false), snow:TH.snow ? varyTex('snow', mirTex('ground_snow', RW * 4, [0, 0, 1, 1], true, true, 512), true) : mirTex('ground_snow', RW * 4, [0, 0, 1, 1], true, true, 512),   // 會下雪的山雪地也打散（只有那幾座做，省記憶體）   // 雪地那張上下左右接不起來（每 2.6 公尺一條明暗分界），鏡射拼成無縫的一組
    steps:tr === 'stairs' ? null : mkTex('ground_steps', RW * 2),   // 土路、碎石路偶爾一小段很陡的階梯：木頭階梯（石階步道照舊用石板）
    moss:tr === 'stairs' && !TH.alpine ? mirTex('ground_stone_moss', RW * 4.4, [0, 0, 1, 1], true, true, 512) : null,   // 鏡射拼成的一組 5.7 公尺寬：一半就比路寬，鏡射的對稱軸不會落在踏面中間   // 森林裡的石階：踏面一階石板、一階苔蘚石塊，才不會每階都同一種鋪面
    plank:tr === 'wood' ? plankTex() : null,   // 木棧道沒有路面圖（舊畫法是程式一片一片畫木板）：立體地面用的木板路面，程式畫成一張
    riser:rs ? (rs.r ? mirTex(rs.id, rs.m, rs.r, true, false, 640) : mkTex(rs.id, rs.m)) : null };
  if (TEX.riser) { TEX.riser.rows = rs.rows; TEX.riser.hx = rs.hx || 1; }   // hx：橫向拉長幾倍（木頭橫木左右鏡射拼成的圖，拉長後一階只露出其中一半，看不出左右對稱）
  RSH = roadShade();
  if (TH.contour) TEX.ct = { road:[varyTex('ct:dirt_leaf', mkTex('ground_dirt_leaf', RW * 2), true), varyTex('ct:gravel', mkTex('ground_gravel', RW * 2), true), railFrom() != null ? mirTex('ground_rail', RW * 2, [0, 0, 1, 1], false, true, 768) : null], rock:ctRockSpr(1), tall:ctTallSpr(CT.tallH), can:ctCanSpr(CT.canH, false), canM:ctCanSpr(CT.canH, true) };   // 山腰步道：兩種路面、石壁、陡降邊的高草、伸到路上的樹枝（左右各一張）
  TEX.rim = ctTallSpr(CT.tallH);   // 往下掉的邊上那排高草（山腰步道、稜線邊緣、稜線步道共用同一組）
  TEX.sf = sfKinds.length ? sfKinds.map(k => mkTex(SURF[k].art, RW * 2)) : null;   // 特殊路面（棧橋、小溪上的橋、石瀑、吊橋）：這座山用到的那幾種
  TEX.water = sfKinds.some(k => SURF[k].water) ? mkTex(SURF_WATER.art, SURF_WATER.w * 2) : null;
  varyFree();
  TEX.bank = tr === 'wood' && !TH.contour ? null : mirTex('trail_bank', BANK_M, [0.14, 0.32, 0.87, 0.68], true, true, 512);   // 上下也鏡射一份：山腰台階的高土坎比一張圖高時，往下接鏡射的那一份（無縫，不會把土層拉長）   // 路肩土坎切面：泥土、石頭、樹根（木棧道沒有土坎）
}
// 土坎切面貼圖：圖寬代表沿路 BANK_M 公尺、圖高代表 BANK_H 公尺（土坎約 0.05～0.13 公尺高：以前 0.12～0.28，路和草地之間那一面土坎在近處是一條很寬的直帶，看起來像兩層貼起來），BANK_J 段以內才貼（最後 6 段淡入）
const BANK_M = 2.6, BANK_H = 0.32, BANK_HMAX = 0.55, BANK_J = 12;
// 切面是一片斜斜往遠處延伸的四邊形：貼圖橫向沿著路往前、直向從土坎上緣往下（用這一段近端的兩個點和遠端上緣的點對齊）
// mw、mh：圖寬、圖高代表幾公尺（不給＝土坎貼圖：寬 BANK_M，高剛好鋪滿土坎，山腰台階的高土坎整張土層撐開，不上下重複出一條接縫）
function bankFill(T, side, z0, bh, a, mw, mh){
  mw = mw || BANK_M;
  const ux = (tX2[1] - tX1[1]) / SEG, uy = (tY2[1] - tY1[1]) / SEG, vx = (tX1[0] - tX1[1]) / bh, vy = (tY1[0] - tY1[1]) / bh;
  const kx = mw / T.w, ky = (mh || 2 * clamp(bh, BANK_H, BANK_HMAX)) / T.c.height;   // 圖有上下鏡射兩份：一份剛好鋪滿土坎（最多撐到 BANK_HMAX），更高的往下接鏡射那份
  const nx = Math.min(6, Math.max(0, Math.floor(-Math.log2(Math.hypot(ux, uy) * kx * DPR)))), ny = Math.min(6, Math.max(0, Math.floor(-Math.log2(Math.hypot(vx, vy) * ky * DPR))));
  const L = nx || ny ? texLevel(T, nx, ny) : null, p = patOf(L || T.T || T), sx = L ? L.sx : 1, sy = L ? L.sy : 1, ph = (((z0 % mw) + mw) % mw) / mw * T.w;
  const m = TEX_MTX || new DOMMatrix();
  m.a = ux * kx * sx; m.b = uy * kx * sx; m.c = vx * ky * sy; m.d = vy * ky * sy; m.e = tX1[1] - ph * ux * kx; m.f = tY1[1] - ph * uy * kx;
  p.setTransform(m);
  ctx.fillStyle = p; ctx.globalAlpha = a;
}
// 碎石路的石壁（rock_wall_slope 是一長條）：照原圖比例切成 CT.rockN 塊互相重疊的一段段（每塊寬高比跟原圖一樣，不拉長），左右兩邊淡掉（沒有切齊的直邊）；
// hm＝1（畫的時候乘那裡石壁的高度）。切好存起來（只做一次）
function ctRockSpr(hm){
  const L = keep('ctRock', function(){
    const c0 = ART.crop('rock_wall_slope'); if (!c0) return null;
    const n = CT.rockN, pw = Math.round(c0.width * 2 / (n + 1)), st = (c0.width - pw) / (n - 1), out = [];
    for (let k = 0; k < n; k++) {
      const c = mk(pw, c0.height), g = c.getContext('2d'); g.drawImage(c0, -Math.round(k * st), 0);
      g.globalCompositeOperation = 'destination-out';
      for (let e = 0; e < 2; e++) { const x0 = e ? pw : 0, x1 = e ? pw * 0.8 : pw * 0.2, gr = g.createLinearGradient(x0, 0, x1, 0); gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(Math.min(x0, x1), 0, pw * 0.2, c.height); }
      out.push({ c:c });
    }
    return out;
  });
  return L ? L.map(o => ({ c:o.c, h:hazed(o), o:o, w:hm * o.c.width / o.c.height, hm:hm, ax:0.5, shared:true })) : null;
}
// 一塊石壁：底邊貼在路緣（石壁腳），往上坡那邊伸出去；高度＝這裡石壁（土坎）的高度再高一點（上緣的草叢露出來），寬度照圖的比例
function ctRock(sp, i, j, f, side, fq, a){
  const bh = lerp(bankH(i, side), bankH(i + 1, side), f) * CT.rockK, sc = gs * bh, dw = sp.w * sc, x = gx + side * (rwF(i, f) * gs + dw * 0.5);
  drawSpr(sp, x, gy, sc, fq, 0.3, a);
}
// 陡降那一邊路緣的高草和矮灌木（grass_tall_slope 是一長條）：切成 CT.tallN 叢互相重疊的一段段，左右兩邊淡掉（沒有切齊的直邊）、根部每一欄淡出高度不一樣，
// 當成植物一叢一叢種在陡降的邊上（plantAt：接觸陰影、跟著地形），面向鏡頭：草葉不會被壓扁成一排籬笆。切好存起來（只做一次）
function ctTallSpr(hm){
  const L = keep('ctTall', function(){
    const c0 = ART.crop('grass_tall_slope'); if (!c0) return null;
    const n = CT.tallN, pw = Math.round(c0.width * 2 / (n + 1)), st = (c0.width - pw) / (n - 1), out = [];
    for (let k = 0; k < n; k++) {
      const c = mk(pw, c0.height), g = c.getContext('2d'); g.drawImage(c0, -Math.round(k * st), 0);
      g.globalCompositeOperation = 'destination-out';
      for (let e = 0; e < 2; e++) { const x0 = e ? pw : 0, x1 = e ? pw * 0.68 : pw * 0.32, gr = g.createLinearGradient(x0, 0, x1, 0); gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(Math.min(x0, x1), 0, pw * 0.32, c.height); }
      g.globalCompositeOperation = 'source-over'; softFade(c, hashStr('ctTall') + k);
      out.push({ c:c });
    }
    return out;
  });
  return L ? L.map(o => ({ c:o.c, h:hazed(o), o:o, w:hm * o.c.width / o.c.height, hm:hm, ax:0.5, shared:true })) : null;
}
// 樹枝圖（canopy_branch）的葉子一路長到圖的上、下、右邊緣：直接貼會有切齊的橫線、直線（2026-11-24 截圖：右上角一塊亮的方框）。
// 做一次存起來：四邊各留 CT.canFade 那麼寬慢慢淡掉（右邊是枝幹伸進來的地方，淡進後面的樹叢），mirror：上坡在左邊用的左右鏡射版
function ctCanSpr(hm, mirror){
  const o = keep('ctCan' + (mirror ? 'M' : ''), function(){
    const c0 = ART.crop('canopy_branch'); if (!c0) return null;
    const w = c0.width, h = c0.height, c = mk(w, h), g = c.getContext('2d'), F = CT.canFade;
    if (mirror) { g.translate(w, 0); g.scale(-1, 1); } g.drawImage(c0, 0, 0); g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'destination-out';
    const edge = (x0, y0, x1, y1, rx, ry, rw, rh) => { const gr = g.createLinearGradient(x0, y0, x1, y1); gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(rx, ry, rw, rh); };
    const fx = w * F[0], ft = h * F[1], fb = h * F[2];
    if (mirror) edge(0, 0, fx, 0, 0, 0, fx, h); else edge(w, 0, w - fx, 0, w - fx, 0, fx, h);   // 枝幹伸進來的那一邊
    edge(0, 0, 0, ft, 0, 0, w, ft); edge(0, h, 0, h - fb, 0, h - fb, w, fb);   // 上、下
    groundShade(c);
    return { c:c };
  });
  return o ? { c:o.c, h:hazed(o), o:o, w:hm * o.c.width / o.c.height, hm:hm, ax:0.5, shared:true } : null;
}
// 泥土小徑上坡的闊葉樹枝（canopy_branch：枝幹從圖的右邊伸進來；上坡在左邊用鏡射那張）：樹長在上坡、枝葉伸到路的上方，下緣離路面 CT.canB 公尺（比登山客的頭高，不會擋到人）
// 不是種在地上的東西（不畫接觸陰影）；位置照上坡那邊真正的地面（seatAt）；遠處跟著霧淡掉
function ctCanopy(i, j, f, fq, a){
  const side = ctUp(i), sp = side > 0 ? TEX.ct.can : TEX.ct.canM; if (!sp || !side || a < 0.01) return;
  proj(j, f, false);
  const ry = gy, P = seatAt(i, side, rwAt(i) + 0.9 + 0.9 * Hh(i, 977), 0.3), sc = gs * (0.85 + 0.35 * Hh(i, 978)), dw = sp.w * sc, dh = sp.hm * sc;
  if (ORB.on) { const y1 = Math.min(ry - CT.canB * gs, P.y - 1.2 * gs); orbAdd(sp, P.x + side * (0.8 * gs - dw * 0.5), y1, sc, -1, a); return; }
  const x0 = side > 0 ? P.x + 0.8 * gs - dw : P.x - 0.8 * gs, y0 = Math.min(ry - CT.canB * gs, P.y - 1.2 * gs) - dh;
  const k = a * clamp((dh - 2) / 2.5, 0, 1) * (gz > NEAR_GZ ? 1 : 0); if (k < 0.01 || offView(x0, y0, dw, dh)) return;
  const px = dw * DPR;
  if (fq < 0.96) { ctx.globalAlpha = k; ctx.drawImage(mip(sp.c, px), x0, y0, dw, dh); }
  if (fq > 0.04) { ctx.globalAlpha = k * fq; ctx.drawImage(mip(hzOf(sp), px), x0, y0, dw, dh); }
}
// 山腰台階的高土坎（bankFace）：上緣垂下一整條連續的苔蘚（一條一條長短不一往下垂，沿路無縫重複，不是一塊一塊貼上去的），
// 底下露出土層，近處再有幾條從上面草根垂下來、扭來扭去的樹根。苔蘚貼圖第一次用到時做一次存起來，每格只貼
const BANK_JT = 22;   // 高土坎（0.3 公尺以上）的切面貼圖多畫幾段
const BFACE = { min:0.16, mossM:1.9, mossH:1.6, rootJ:20, rootP:0.55, rootN:3, rootW:[0.022, 0.008], rootCol:'#4a3122', rootLit:'rgba(214,176,120,0.55)' };
function mossTex(){
  const K = keep('mossdrape', function(){
    if (!patOK()) return null;
    const w = 128, h = 96, c = mk(w, h), g = c.getContext('2d'), im = g.createImageData(w, h), d = im.data, r = mkrng(0x3a17);
    const ph = [r() * TAU, r() * TAU, r() * TAU, r() * TAU], tip = 7;
    const len = x => { const u = x / w * TAU; return h * 0.55 * (0.16 + 0.07 * Math.sin(u * 2 + ph[0]) + 0.05 * Math.sin(u * 5 + ph[1]) + 0.04 * Math.sin(u * 9 + ph[2]) + 0.06 * Math.max(0, Math.sin(u * 13 + ph[3])) ** 6); };   // 整數倍頻率：左右頭尾接得起來；偶爾一條特別長的垂下來
    const top = [58, 78, 30], mid = [104, 128, 52], lit = [150, 160, 70];
    for (let x = 0; x < w; x++) {
      const L = len(x);
      for (let y = 0; y < h; y++) {
        const p = (y * w + x) * 4, v = y / L, sp = Hh(x * 131 + y, 77);   // sp：一點一點的苔蘚顆粒
        if (y > L) { d[p + 3] = 0; continue; }
        const col = v < 0.5 ? mix(top, mid, v * 2) : mix(mid, lit, (v - 0.5) * 2), k = 0.85 + 0.3 * sp;
        d[p] = col[0] * k; d[p + 1] = col[1] * k; d[p + 2] = col[2] * k; d[p + 3] = 255 * clamp((L - y) / tip, 0, 1) * (0.8 + 0.2 * sp);
      }
    }
    g.putImageData(im, 0, 0);
    return { w:w, c:c, lv:{} };
  });
  return K ? { T:K, w:K.w, c:K.c, lv:K.lv } : null;
}
// 第 i 段、side 那一邊的高土坎（切面四邊形在 tX1/tY1/tX2/tY2 的第 0、1 點）：苔蘚垂掛 → 樹根；a：切面貼圖的不透明度
function bankFace(i, j, side, z0, bh, a){
  const fh = tY1[0] - tY1[1], k = a * clamp((bh - BFACE.min) / 0.14, 0, 1) * clamp((fh - 3) / 3, 0, 1); if (k < 0.03) return;   // fh：近端切面在畫面上多高（像素）；只剩幾像素時苔蘚看不出來，不畫
  const T = mossTex();
  if (T) { bankFill(T, side, z0, bh, k, BFACE.mossM, BFACE.mossH); quad(tX1[0], tY1[0], tX1[1], tY1[1], tX2[1], tY2[1], tX2[0], tY2[0]); }
  if (j >= BFACE.rootJ || fh < 10) return;
  const ra = k * clamp((fh - 10) / 10, 0, 1) * farA(j, BFACE.rootJ, 6), hs = side > 0 ? 960 : 950;
  if (ra < 0.03) return;
  // 每條樹根畫成一條越往下越細的彎彎長條（填色，不用描線：WebGL 描粗線每個轉角都要補一個圓，很貴）
  const s = pS[j], w0 = Math.max(0.8, s * BFACE.rootW[0]);
  ctx.globalAlpha = ra;
  for (let pass = 0; pass < 2; pass++) {   // 樹根本身（深褐）→ 右上受光的一條細亮邊
    ctx.beginPath();
    for (let q = 0; q < BFACE.rootN; q++) {
      if (Hh(i, hs + q * 4) > BFACE.rootP) continue;
      const u0 = 0.1 + 0.8 * Hh(i, hs + q * 4 + 1), u1 = clamp(u0 + (Hh(i, hs + q * 4 + 2) - 0.5) * 0.5, 0, 1), v1 = 0.45 + 0.45 * Hh(i, hs + q * 4 + 3), um = (u0 + u1) * 0.5 + (Hh(i, hs + q * 4 + 5) - 0.5) * 0.25;
      const ax = faceX(u0, 0.06), ay = faceY(u0, 0.06), bx = faceX(um, v1 * 0.55), by = faceY(um, v1 * 0.55), cx = faceX(u1, v1), cy = faceY(u1, v1);
      for (let e = 0; e <= ROOT_N; e++) {   // 左邊一路往下 → 右邊一路回來
        const t = e / ROOT_N, a = (1 - t) * (1 - t), b = 2 * t * (1 - t), c = t * t;
        RT[e * 2] = a * ax + b * bx + c * cx; RT[e * 2 + 1] = a * ay + b * by + c * cy;
      }
      const ox = pass ? 0.5 * w0 : 0, oy = pass ? -0.4 * w0 : 0, kw = (pass ? 0.35 : 1) * w0 * 0.5;
      for (let e = 0; e < ROOT_N; e++) {   // 一小節一個四邊形（WebGL 從第一點放射切三角形：整條彎的多邊形會切錯，一節一節都是凸的）
        const wa = kw * (1 - 0.7 * e / ROOT_N), wb = kw * (1 - 0.7 * (e + 1) / ROOT_N), xa = RT[e * 2] + ox, ya = RT[e * 2 + 1] + oy, xb = RT[e * 2 + 2] + ox, yb = RT[e * 2 + 3] + oy;
        ctx.moveTo(xa - wa, ya); ctx.lineTo(xb - wb, yb); ctx.lineTo(xb + wb, yb); ctx.lineTo(xa + wa, ya); ctx.closePath();
      }
    }
    ctx.fillStyle = pass ? BFACE.rootLit : BFACE.rootCol; ctx.fill();
  }
}
const ROOT_N = 4, RT = new Float32Array((ROOT_N + 1) * 2);
// 切面上一點：u 沿路（0 近端～1 遠端）、v 從上緣往下（0～1）
function faceX(u, v){ const t = lerp(tX1[1], tX2[1], u); return t + (lerp(tX1[0], tX2[0], u) - t) * v; }
function faceY(u, v){ const t = lerp(tY1[1], tY2[1], u); return t + (lerp(tY1[0], tY2[0], u) - t) * v; }
// 立面貼圖：xl 左緣、yt 上緣（螢幕座標）、s 這個深度每公尺幾像素；k 決定這一階對齊圖裡第幾排、左右錯開多少
function riserFill(T, xl, yt, s, k, a){
  const kx = s * T.m / T.w, n = Math.min(6, Math.max(0, Math.floor(-Math.log2(kx * DPR))));
  const L = n ? texLevel(T, n, n) : null, p = patOf(L || T.T || T), hx = T.hx || 1, ax = (L ? kx * L.sx : kx) * hx, ay = L ? kx * L.sy : kx;
  const rowPx = T.c.height / T.rows, row = (Hh(k, 181) * T.rows) | 0, u = Hh(k, 182) * T.w;   // 每階橫向隨機錯開
  const m = TEX_MTX || new DOMMatrix();
  m.a = ax; m.b = 0; m.c = 0; m.d = ay; m.e = xl - u * kx * hx; m.f = yt - row * rowPx * kx;
  p.setTransform(m);
  ctx.fillStyle = p; ctx.globalAlpha = a;
}
// 連續的地面貼圖（路面、踏面、草地都用這個）：A 近端、B 遠端是中心線在畫面上的 x、y 和那裡每公尺幾像素 s，zA 是近端的世界位置（公尺）
// uc：中心線在貼圖上離貼圖左緣幾公尺（路面＝RW，草地＝0）。path(ta, tb)：畫出這一條（0～1 的畫面比例）的形狀
// 透視下「1/距離」在畫面上是線性的：一段切成幾條約 SUB_PX 高的薄橫條，每條各自算縮放、跟著中心線斜切，
// 相鄰兩條、相鄰兩段在接縫上位置、比例都對得起來（以前一段只用近端的比例貼到底，遠端比下一段大好幾倍，近處一段一段像拼起來的色塊）
// 橫條的上下緣對齊整數像素：半透明的貼圖兩條各蓋半個像素時會透出一條細線
const SUB_PX = 8, SUB_GRASS = 36, SUB_LIP = 64;   // 路面、踏面每條約 8 像素；草地貼圖本來就亂，切粗一點（省效能）；草唇很窄、兩邊各切一次，再粗一點
const TEX_MINPX = 0.8;   // 一段路在畫面上低於這麼多像素時，地面貼圖開始淡掉（再低一倍就不畫）
// 第 q 條分界：對齊整數像素後換回 0～1 的比例（獨立的函式，不在每段路產生新的小函式）
// y0：從畫面上哪裡開始切（近端在畫面下緣外面時，只切看得到的那一截）
function texSnap(yA, y0, yB, h, q, n){ return h > 0.01 ? (yA - Math.round(lerp(y0, yB, q / n) * DPR) / DPR) / h : q / n; }
// 每條貼圖用同一個橫向比例，條與條交界在路緣那邊會錯開「條高 × 0.26」像素左右（路中間不錯開）：近處花紋大看得出來（像撕開的紙），
// 所以近處（每公尺超過 SUB_NEAR_S 像素）的路面切細一點；一段最多切 SUB_MAX 條，畫面下緣以外那截不切
const RISER_K = 1.04;   // 立面（和看不到踏面時接起立面的那一面）比踏面寬幾倍，傾斜一起乘：同一條線上，只是兩端多伸出一點
const SUB_MAX = 64, SUB_PX_NEAR = 4, SUB_NEAR_S = 100;
let TR_A0 = 0, TR_B1 = 1;
// TR_AB：下一次 texRun 遠端的不透明度（texRunAB 設好、texRun 用完清掉；不給＝跟近端一樣）：山腰步道頭尾的路面一段之內慢慢換，不會一段一段跳
let TR_AB = null;
function texRunAB(T, uc, xA, yA, sA, xB, yB, sB, zA, a, aB, path){ TR_AB = aB; texRun(T, uc, xA, yA, sA, xB, yB, sB, zA, a, path); }
function texRun(T, uc, xA, yA, sA, xB, yB, sB, zA, a, path, sub, tv){
  const h = yA - yB, hk = clamp((h - TEX_MINPX) / TEX_MINPX, 0, 1);
  let aB = TR_AB; TR_AB = null;
  a *= hk; aB = aB == null ? a : aB * hk;   // 遠處這段在畫面上不到一兩個像素高：貼圖的花紋已經看不出來，慢慢淡掉不畫（省效能）
  if (!T || Math.max(a, aB) < 0.01) return;
  // 從畫面哪裡開始切：中心線進了畫面下緣的那裡。路旁坡面往上升時，坡面的邊比中心線早進畫面：tv（0～1）是坡面最早進畫面的比例，切點跟著往近端挪。
  // 中心線整段都在畫面下緣以外、坡面也沒進來（y0 ≤ yB）就不畫：以前會反方向切一條 y0→yB 的橫條，距離差變負的、貼圖被拉成一條條直紋
  const yc = Math.min(yA, H + 2), y0 = tv == null ? yc : Math.min(yA, Math.max(yc, lerp(yA, yB, clamp(tv, 0, 1))));
  if (y0 <= yB) return;
  const n = clamp(Math.ceil((y0 - yB) / (sub || (sA > SUB_NEAR_S ? SUB_PX_NEAR : SUB_PX))), 1, SUB_MAX), dzA = F / sA;   // 畫面下緣以外的那截不切（看不到）
  let tp = texSnap(yA, y0, yB, h, 0, n);
  TR_A0 = tp; TR_B1 = texSnap(yA, y0, yB, h, n, n);   // 第一條、最後一條的頭尾（對齊像素後不一定剛好是 0、1）：lipPath 靠這個認出頭尾那條，不切
  for (let q = 1; q <= n; q++) {
    const t = texSnap(yA, y0, yB, h, q, n);
    const xa = lerp(xA, xB, tp), ya = lerp(yA, yB, tp), sa = lerp(sA, sB, tp), xb = lerp(xA, xB, t), yb = lerp(yA, yB, t), sb = lerp(sA, sB, t);
    const za = zA + F / sa - dzA, zb = zA + F / sb - dzA, aq = a === aB ? a : lerp(a, aB, (tp + t) * 0.5), w = texAff(T, uc, xa, ya, sa, xb, yb, sb, za, zb, aq, 0);
    ctx.beginPath(); path(tp, t); ctx.fill();
    if (w > 0.04) { texAff(T, uc, xa, ya, sa, xb, yb, sb, za, zb, aq, 1); ctx.fill(); }   // 縮圖換級的地方兩級交叉淡換（以前在固定的距離有一條明暗分界跟著畫面走）
    tp = t;
  }
}
// 路面的一條（中心線兩邊各 wA～wB 公尺，路寬每段不一樣）：重複用同一個函式和暫存，不每段產生新的
// kA、kB：兩端的右端往下幾像素（彎道上的階梯踏面跟著路轉，見 stairTilt；平路是 0）
const RP = new Float32Array(10);
function roadPath(xA, yA, sA, xB, yB, sB, wA, wB, kA, kB){ RP[0] = xA; RP[1] = yA; RP[2] = sA; RP[3] = xB; RP[4] = yB; RP[5] = sB; RP[6] = wA; RP[7] = wB; RP[8] = kA || 0; RP[9] = kB || 0; return roadPathFn; }
function roadPathFn(a, b){
  const xa = lerp(RP[0], RP[3], a), ya = lerp(RP[1], RP[4], a), wa = lerp(RP[6], RP[7], a) * lerp(RP[2], RP[5], a), xb = lerp(RP[0], RP[3], b), yb = lerp(RP[1], RP[4], b), wb = lerp(RP[6], RP[7], b) * lerp(RP[2], RP[5], b);
  const ka = lerp(RP[8], RP[9], a), kb = lerp(RP[8], RP[9], b);
  ctx.moveTo(xa - wa, ya - ka); ctx.lineTo(xa + wa, ya + ka); ctx.lineTo(xb + wb, yb + kb); ctx.lineTo(xb - wb, yb - kb); ctx.closePath();
}
// 路面橫向明暗（左緣暗一點、中間微亮、右緣土坎的影子）：一條 128 像素寬的漸層，貼滿路寬
let RSH = null;
function roadShade(){
  return keep('roadshade', function(){
    if (!ctx) return null;
    const c = mk(128, 2), g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 128, 0);
    gr.addColorStop(0, 'rgba(46,30,24,0.2)'); gr.addColorStop(0.12, 'rgba(46,30,24,0.04)'); gr.addColorStop(0.3, 'rgba(255,240,205,0)'); gr.addColorStop(0.45, 'rgba(255,240,205,0.1)');
    gr.addColorStop(0.62, 'rgba(255,240,205,0.06)'); gr.addColorStop(0.76, 'rgba(46,30,48,0)'); gr.addColorStop(0.9, 'rgba(46,30,48,0.13)'); gr.addColorStop(1, 'rgba(46,30,48,0.18)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 2);
    return patOK() ? { w:128, c:c, lv:{}, m:RW * 2 } : null;
  });
}
function rshAff(w, xn, yn, sn, xf, yf, sf, zn, zf, a){ RSH.m = w * 2; return texAff(RSH, w, xn, yn, sn, xf, yf, sf, zn, zf, a, 0); }   // 路面明暗漸層剛好貼滿這裡的路寬
const mipN = k =>Math.min(6, Math.max(0, Math.floor(-Math.log2(k * DPR))));
// 一條橫條的貼圖對齊：近端中心 (xn, yn) 對到世界位置 zn，遠端 (xf, yf) 對到 zf；橫向比例取兩端平均，跟著中心線斜切
// step：0＝這一級（回傳要跟下一級交叉淡換多少 w），1＝下一級（疊在上面）。兩次的不透明度算好，讓底色露出來的比例跟只畫一次一樣
function texAff(T, uc, xn, yn, sn, xf, yf, sf, zn, zf, a, step){
  const r = T.w / T.m, dv = Math.max(1e-4, (zf - zn) * r), kx = (sn + sf) * 0.5 / r, d = -(yn - yf) / dv, c = (xf - xn) / dv;
  const fy = clamp(-Math.log2(-d * DPR), 0, 6), ny0 = Math.floor(fy), w = ny0 === 0 ? clamp((fy - 0.8) / 0.2, 0, 1) : 0;   // 只有最近那一次換級（原圖→縮一半）交叉淡換：那條分界在登山客腳邊最明顯，更遠的換級只剩幾像素看不出來（省效能）
  const nx = mipN(kx), ny = ny0 + (step ? 1 : 0), L = nx || ny ? texLevel(T, nx, ny) : null, p = patOf(L || T.T || T), sx = L ? L.sx : 1, sy = L ? L.sy : 1;
  const v0 = (((zn % T.m) + T.m) % T.m) * r, u0 = uc * r, m = TEX_MTX || new DOMMatrix();
  m.a = kx * sx; m.b = 0; m.c = c * sy; m.d = d * sy; m.e = xn - kx * u0 - c * v0; m.f = yn - d * v0;
  p.setTransform(m);
  ctx.fillStyle = p; ctx.globalAlpha = step ? a * w / (1 - a + a * w) : w > 0.04 ? a * (1 - w) : a;
  return w;
}
// ───────── 立體草叢：一條一條站起來的草葉（預先畫好幾條「草帶」，每幀沿地面蓋章） ─────────
// 平鋪的俯視草地貼圖看起來像地毯；低角度看草地應該看到草葉站起來：根部暗、葉尖亮、邊緣毛毛的
const GRASS_A = 0.62;     // 草地貼圖疊在底色上的不透明度（草葉顏色也照這個比例混，才會跟地面同色）
const TEX_A = 0.85;       // 地面貼圖整體不透明度
const TURF_J = 26;        // 幾段以內蓋草（約 40 公尺；再遠草葉只剩幾個像素，貼圖就夠了，也省手機效能）
const TURF_NEAR = 14;     // 這段以內用近景草帶（草葉大、少），以外用遠景草帶（寬、密）；交界前後各 1.5 段交叉淡換，不會一條線整排換掉
const TURF_R = 4;         // 每段固定 4 排（位置永遠一樣）；遠處排距很擠時，多出來的排慢慢變透明，不是突然少掉
const TURF_RANK = [0, 2, 1, 3];   // 遠處先留第 0、2 排，第 1、3 排先淡掉
let TURF = [];            // [近/遠][明暗 0..2] → 幾張變化
function texAvg(id){ const gr = id === 'ground_grass'; return keep('avg:' + id + (gr ? seasonKey() : ''), function(){ return texAvg0(id, gr); }); }
function texAvg0(id, gr){
  const c = gr ? grassCrop() : ART.crop(id); if (!c) return null;
  const t = mk(8, 8), g = t.getContext('2d'); g.drawImage(c, 0, 0, 8, 8);
  const d = g.getImageData(0, 0, 8, 8).data, s = [0, 0, 0];
  for (let k = 0; k < d.length; k += 4) { s[0] += d[k]; s[1] += d[k + 1]; s[2] += d[k + 2]; }
  return [s[0] / 64, s[1] / 64, s[2] / 64];
}
// core：草根分布寬度；左右各留 pad 給往外斜的葉尖，才不會在貼圖邊緣被切成直線
function turfSpr(core, hm, ppm, n, base, lv, r){
  const pad = hm * 0.5, wm = core + pad * 2, c = mk(wm * ppm, hm * ppm), g = c.getContext('2d');
  g.scale(ppm, ppm); g.translate(wm / 2, hm); g.lineJoin = g.lineCap = 'round';
  const dk = css(tone(mix(base, '#1d3a34', 0.3), lv)), md = css(tone(base, lv)), lt = css(tone(mix(base, '#f6f0a8', 0.32), lv));
  // 草葉聚成一叢一叢（中間留空隙露出地面），每叢：底下一小片影子 → 後面暗葉 → 前面亮葉，像扇子一樣張開
  const nc = Math.max(2, Math.round(core / (hm * 0.9)));
  for (let c0 = 0; c0 < nc; c0++) {
    const cx = ((c0 + 0.2 + r() * 0.6) / nc - 0.5) * core, sz = 0.65 + r() * 0.35, m = Math.round(n / nc * sz), lean = (r() - 0.5) * 0.3 + 0.1;
    g.fillStyle = 'rgba(36,32,58,0.22)'; g.beginPath(); g.ellipse(cx - hm * 0.04, -hm * 0.1, hm * 0.4 * sz, hm * 0.09, 0, 0, TAU); g.fill();   // 影子整團留在圖裡（以前下半被圖的下緣切成一條直線，一排草帶排起來山坡上一條一條橫紋）
    for (let p = 0; p < 2; p++) for (let q = 0; q < (p ? Math.round(m * 0.6) : m); q++) {
      const t = (r() - 0.5), x = cx + t * hm * 0.45 * sz, a = lean + t * 1.5, L = hm * sz * (p ? 0.5 + r() * 0.35 : 0.7 + r() * 0.3) * (1 - Math.abs(t) * 0.5);
      blade(g, x, a, L, hm * (0.035 + r() * 0.025), p ? (r() < 0.5 ? md : lt) : dk, p && r() < 0.25 ? hm * 0.012 : 0);
    }
  }
  // 根部壓暗（環境遮蔽），草叢才像從地裡長出來
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-atop';
  const gr = g.createLinearGradient(0, c.height, 0, c.height * 0.4);
  gr.addColorStop(0, 'rgba(36,32,58,0.42)'); gr.addColorStop(1, 'rgba(36,32,58,0)');
  g.fillStyle = gr; g.fillRect(0, 0, c.width, c.height);
  softFade(c, (r() * 1e9) | 0);   // 根部每一欄淡出高度不一樣，草葉根部不是切齊的一條線
  return { c:c, w:wm, hm:hm, core:core };
}
// grass_clumps 切開的一叢做成路旁貼圖：染上這座山的草色、底部壓暗（每座山做一次）
function clumpSpr(s, hm){
  const c = mk(s.width, s.height), g = c.getContext('2d');
  g.drawImage(s, 0, 0); g.globalCompositeOperation = 'source-atop'; g.globalAlpha = 0.4; g.fillStyle = VG.grassL; g.fillRect(0, 0, c.width, c.height);
  if (ES.dry > 0) { g.globalAlpha = ES.dry * EDGE_DRY_A * seasonK(); g.fillStyle = EDGE_DRY; g.fillRect(0, 0, c.width, c.height); }   // 秋冬：枯黃
  if (seasonId === 'winter' && TH.alpine) { g.globalAlpha = EDGE_FROST_A; g.fillStyle = EDGE_FROST; g.fillRect(0, 0, c.width, c.height); }   // 高山冬天：結霜
  g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  groundShade(c);
  const o = { c:c };
  return { c:c, h:hazed(o), o:o, w:hm * c.width / c.height, hm:hm };
}
function* buildTurf(){
  const r = mkrng(seed ^ 0x2b1d), near = TH.near || '#86c06a', av = texAvg('ground_grass');
  const base = av ? mix(near, av, GRASS_A * TEX_A) : rgb(near);
  TURF.forEach(a => a.forEach(b => b.forEach(s => free(s.c)))); TURF = [];   // 上一座山的草帶（顏色不同）釋放
  const cl = clumps(), out = [], D = [[0.9, 0.3, 240, 26], [2.4, 0.26, 90, 60]];
  for (let far = 0; far < 2; far++) { const d = D[far], a = out[far] = [];
    for (let lv = 0; lv < 3; lv++) { const v = a[lv] = [];
      for (let k = 0; k < 4; k++) { yield; v.push(turfSpr(d[0], d[1], d[2], d[3], base, lv, r)); }   // 每種明暗 4 種草叢，排起來才不會一直重複
      if (cl && !far) for (let k = 0; k < CLUMP_N; k++) { yield; v.push(clumpStrip(cl, d[0], d[1], d[2], base, lv, r)); }   // 近景再加幾條美術圖草叢
    } }
  TURF = out;
}
// 美術圖草叢 grass_clumps：一排好幾叢，照透明的空隙切開（只做一次）
const CLUMP_N = 2;
function clumps(){
  return keep('clumps', function(){
    const c = ART.crop('grass_clumps'); if (!c) return null;
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, col = x => { for (let y = 0; y < c.height; y++) if (d[(y * c.width + x) * 4 + 3] > 40) return true; return false; }, out = [];
    let x0 = -1;
    for (let x = 0; x <= c.width; x++) { const on = x < c.width && col(x); if (on && x0 < 0) x0 = x; if (!on && x0 >= 0) { if (x - x0 > 6) {
        let y0 = c.height, y1 = 0; for (let y = 0; y < c.height; y++) for (let xx = x0; xx < x; xx++) if (d[(y * c.width + xx) * 4 + 3] > 40) { if (y < y0) y0 = y; y1 = y; break; }   // 每一叢裁到自己的上下範圍（根部才貼著圖的下緣，淡出才淡得到根）
        const hh = Math.max(1, y1 - y0 + 1), s = mk(x - x0, hh); s.getContext('2d').drawImage(c, x0, y0, x - x0, hh, 0, 0, x - x0, hh); softBase(s, x0 + 7); out.push(s);
      } x0 = -1; } }
    free(c);
    return out.length ? out : null;
  });
}
// 跟程式畫的草帶一樣大小的一條：三叢美術圖草排在草根範圍裡，再染上這座山、這個明暗的草色（美術圖顏色才跟地面一致）
function clumpStrip(cl, core, hm, ppm, base, lv, r){
  const pad = hm * 0.5, wm = core + pad * 2, c = mk(wm * ppm, hm * ppm), g = c.getContext('2d');
  for (let k = 0; k < 3; k++) {
    const s = cl[(r() * cl.length) | 0], h = hm * ppm * (0.65 + r() * 0.35), w = h * s.width / s.height, x = (pad + core * (k + 0.2 + r() * 0.6) / 3) * ppm;
    g.drawImage(s, 0, 0, s.width, s.height, x - w / 2, c.height - h, w, h);
  }
  g.globalCompositeOperation = 'source-atop'; g.globalAlpha = 0.5; g.fillStyle = css(tone(base, lv)); g.fillRect(0, 0, c.width, c.height); g.globalAlpha = 1;
  const gr = g.createLinearGradient(0, c.height, 0, c.height * 0.4);
  gr.addColorStop(0, 'rgba(36,32,58,0.42)'); gr.addColorStop(1, 'rgba(36,32,58,0)');
  g.fillStyle = gr; g.fillRect(0, 0, c.width, c.height);
  softFade(c, (r() * 1e9) | 0);   // 根部每一欄淡出高度不一樣：一排排草叢的底不是切齊的深色橫線（以前遠處山坡上一條條暗線）
  return { c:c, w:wm, hm:hm, core:core };
}
// 一段路兩側蓋草帶：固定 4 排，每排從路邊往外蓋到畫面外或稜線邊；明暗跟著所在那格坡面
// 每一叢的位置、大小、樣式只跟「這段路是第幾段（世界位置）」有關，跟離鏡頭幾段無關，走近時不會重新洗牌
// 近景草帶每個位置一叢；遠景草帶（比較寬）每三個位置一叢、放在三個位置的中間
function drawTurf(i, j, y1, y2, s1, fq, fade, DS, dW, gw){   // dW：這段路比標準路寬寬多少（DS 那幾條帶子跟著往外推）
  const TN = TURF[0], TF = TURF[1], spN = TN[1][0], spF = TF[1][0], step = spN.core * 0.8, nS = DS.length, zj = pZ[j] / SEG;
  const base = fade * (1 - snowAmt) * (1 - fq) * clamp((turfJ() - zj) / 8, 0, 1);   // 遠處草葉跟著霧淡掉、最後 8 段慢慢消失
  if (base < 0.01) return;
  const nw = clamp((TURF_NEAR + 1.5 - zj) / 3, 0, 1), rowsW = (y1 - y2) / (0.6 * spN.hm * s1);   // nw：近景草帶佔幾成；rowsW：這段在畫面上排得下幾排
  for (let q = TURF_R - 1; q >= 0; q--) {
    const rk = TURF_RANK[q], ra = (rk ? clamp(rowsW - rk, 0, 1) : 1) * (rk >= 2 ? 1 - qs.turf * clamp((zj - QUAL.turfRowJ) / 4, 0, 1) : 1), aN = base * ra * nw, aF = base * ra * (1 - nw);
    if (aN + aF < 0.01) continue;
    const sn = aN < 0.01 ? 3 : 1;   // 只剩遠景草帶時，只走每三個位置（位置還是同一組）
    for (let side = -1; side <= 1; side += 2) {
      let k = 1, n = 0;
      for (let d0 = rwAt(i) + bankWd(i, side) + spN.core * 0.5 - 0.12; d0 < gw - 0.4; d0 += step * sn, n += sn) {
        // 野地的草不整齊：一片密一片疏（patch 每幾段、每兩叢換一次）、有的位置空著露出地面，大小也不一樣；第一叢貼著路邊不跳
        const patch = Hh((i >> 2) * 13 + side, (n >> 1) + 70);
        if (n && Hh(i * 11 + q, n * 3 + side + 90) > 0.12 + 0.8 * patch * patch) continue;   // 一片密一片疏更明顯（成叢、中間空地），不會排成整齊的格子
        // 大小混著：多數 0.5～1.2 倍，偶爾一叢特別大（1.7 倍），山坡上的草才不會一樣高一樣大
        const sc = (0.5 + 0.7 * Hh(i * 13 + q, n + side * 30)) * (Hh(i * 13 + q, n + side * 30 + 7) < 0.14 ? 1.7 : 1), far = aF > 0.01 && n % 3 === 0;
        if (aN < 0.01 && !far) continue;
        proj(j, clamp((q - 0.35 + 1.7 * Hh(i * 3 + q, n + side * 50)) / TURF_R, 0, 1), false);   // 前後排互相交錯（以前每排固定在一條線上，平台上看得出一排一排的格子）
        const d = d0 + (n ? (Hh(i * 5 + q, n + side * 40) - 0.5) * step * 1.8 : 0), x = gx + side * d * gs, dwN = spN.w * gs * sc, dwF = far ? spF.w * gs * sc : 0;
        const tm = cullPad(Math.max(dwN, dwF), Math.max(spN.hm, spF.hm) * gs * sc);   // 往外整排都出了畫面（含安全邊）才停
        if (side < 0 ? x + Math.max(dwN * 0.5, dwF * 0.5 - step * gs) + tm < 0 : x - Math.max(dwN * 0.5, dwF * 0.5 + step * gs) - tm > W) break;
        while (k < nS - 2 && d >= DS[k + 1] + dW) k++;
        const lv = tLvS[(side + 1) * 4 + k], y = gy - terrH(i, side, d) * gs;
        if (aN >= 0.01) {
          const dh = spN.hm * gs * sc, v = TN[lv], sp = v[(Hh(i * 7 + q, n) * v.length) | 0];
          if (!offView(x - dwN * 0.5, y - dh, dwN, dh)) { ctx.globalAlpha = aN; ctx.drawImage(mip(sp.c, dwN * DPR), x - dwN * 0.5, y - dh, dwN, dh); }
        }
        if (far) {
          const dF = d + step, xF = gx + side * dF * gs, yF = gy - terrH(i, side, dF) * gs, dh = spF.hm * gs * sc, v = TF[lv], sp = v[(Hh(i * 7 + q, n) * v.length) | 0];
          if (!offView(xF - dwF * 0.5, yF - dh, dwF, dh)) { ctx.globalAlpha = aF; ctx.drawImage(mip(sp.c, dwF * DPR), xF - dwF * 0.5, yF - dh, dwF, dh); }
        }
      }
    }
  }
  ctx.globalAlpha = fade;
}
function blade(g, x, ang, len, wid, col, lw){
  const tx = x + Math.sin(ang) * len, ty = -Math.cos(ang) * len, mx = x + Math.sin(ang * 0.4) * len * 0.55, my = -Math.cos(ang * 0.4) * len * 0.55;
  g.beginPath(); g.moveTo(x - wid, 0); g.quadraticCurveTo(mx - wid, my, tx, ty); g.quadraticCurveTo(mx + wid, my, x + wid, 0); g.closePath();
  g.fillStyle = col; g.fill(); if (lw) { g.lineWidth = lw; g.strokeStyle = INK; g.stroke(); }
}
function flower(g, x, y, s, col){
  dot(g, x, y, s * 1.25, SH(col, 0.35)); g.lineWidth = LW * 0.6; g.strokeStyle = INK; g.stroke();
  for (let k = 0; k < 5; k++) { const a = k / 5 * TAU - 0.4; dot(g, x + Math.cos(a) * s * 0.62, y + Math.sin(a) * s * 0.62, s * 0.55, k === 3 || k === 2 ? SH(col, 0.14) : col); }
  dot(g, x, y, s * 0.3, '#ffe9a0');
}
function pConifer(g, r, lt, sh){
  const hT = 5.2 + r() * 1.1;
  cel(g, pR(-0.14, -1.3, 0.28, 1.3, 0.05), '#8a6648', '#5e4334', 0.07, 0, LW);
  for (let i = 0; i < 5; i++) {
    const t = i / 4, yb = -0.8 - t * (hT - 1.9), w = 1.55 * (1 - t * 0.72) * (0.9 + r() * 0.2), yt = yb - (1.5 - t * 0.5), n = 5;
    const pts = [0, yt, w * 0.55, yb - 0.45, w, yb];
    for (let k = 1; k <= n; k++) { const x = w - 2 * w * k / n; pts.push(x + w / n, yb - 0.2 - r() * 0.08, x, yb + (k < n ? (r() - 0.5) * 0.12 : 0)); }
    pts.push(-w * 0.55, yb - 0.45);
    cel(g, pP(pts), lt, sh, w * 0.24, -0.05, LW);
  }
}
function pBroad(g, r){
  const tr = new Path2D(); tr.moveTo(-0.22, 0); tr.quadraticCurveTo(-0.1, -1.2, -0.16, -2.3); tr.lineTo(0.14, -2.3); tr.quadraticCurveTo(0.12, -1.2, 0.26, 0); tr.closePath();
  cel(g, tr, '#94684a', '#5f4236', 0.08, 0, LW);
  const bl = [[-0.75, -2.5, 0.85, 0.7], [0.8, -2.7, 0.85, 0.72], [0, -3.35, 1.1, 0.9]];
  for (let i = 0; i < 3; i++) { const b = bl[i]; cel(g, pBlob(b[0], b[1], b[2] * (0.9 + r() * 0.2), b[3], 9, r, 0.22), VG.bushL, VG.treeS, 0.2, -0.14, LW); }
  g.strokeStyle = rgba(INK, 0.35); g.lineWidth = LW * 0.7;
  for (let i = 0; i < 8; i++) { const x = (r() - 0.5) * 2.4, y = -2.3 - r() * 1.5; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 0.1, y - 0.12, x + 0.22, y - 0.03); g.stroke(); }
}
function pBigTree(g, r){
  const tr = new Path2D(); tr.moveTo(-1.05, 0); tr.quadraticCurveTo(-0.55, -0.6, -0.6, -3); tr.lineTo(-0.5, -6.2); tr.lineTo(0.5, -6.2); tr.lineTo(0.62, -3); tr.quadraticCurveTo(0.6, -0.6, 1.15, 0); tr.closePath();
  cel(g, tr, '#a8684a', '#6e4038', 0.3, 0, LW * 1.4);
  g.strokeStyle = rgba(INK, 0.45); g.lineWidth = LW;
  for (let i = 0; i < 7; i++) { const x = -0.42 + i * 0.14; seg(g, x, -0.4 - r(), x + (r() - 0.5) * 0.1, -2.4 - r() * 3); }
  const bl = [[-1.3, -6.3, 1.4, 1.05], [1.3, -6.6, 1.4, 1.1], [0, -7.5, 1.9, 1.4], [-0.8, -8.5, 1.25, 0.95], [0.75, -8.8, 1.15, 0.85]];
  for (let i = 0; i < bl.length; i++) { const b = bl[i]; cel(g, pBlob(b[0], b[1], b[2], b[3], 9, r, 0.2), VG.treeL, VG.treeS, 0.3, -0.2, LW * 1.4); }
}
function pSakura(g, r){
  const tr = new Path2D(); tr.moveTo(-0.2, 0); tr.quadraticCurveTo(-0.25, -1, 0.05, -1.9); tr.lineTo(0.3, -1.85); tr.quadraticCurveTo(0.05, -1, 0.22, 0); tr.closePath();
  cel(g, tr, '#7a5a52', '#4e3838', 0.07, 0, LW);
  const bl = [[-0.8, -2.2, 0.9, 0.7], [0.9, -2.3, 0.9, 0.7], [0.1, -3.0, 1.15, 0.9]];
  for (let i = 0; i < 3; i++) { const b = bl[i]; cel(g, pBlob(b[0], b[1], b[2], b[3], 10, r, 0.2), '#fbd3df', '#e79ab8', 0.2, -0.14, LW); }
  for (let i = 0; i < 22; i++) dot(g, (r() - 0.5) * 3, -1.9 - r() * 1.8, 0.05 + r() * 0.04, r() < 0.5 ? '#fff0f4' : '#f3a9c2');
}
function pRhodo(g, r, fl){
  cel(g, pBlob(0, -0.55, 0.8, 0.52, 9, r, 0.25), VG.bushL, VG.bushS, 0.16, -0.12, LW);
  g.strokeStyle = rgba(INK, 0.35); g.lineWidth = LW * 0.7;
  for (let i = 0; i < 6; i++) { const x = (r() - 0.5) * 1.1, y = -0.3 - r() * 0.6; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 0.08, y - 0.1, x + 0.16, y - 0.04); g.stroke(); }
  for (let i = 0; i < 7; i++) flower(g, (r() - 0.5) * 1.3, -0.35 - r() * 0.65, 0.085 + r() * 0.03, fl);
}
function pRock(g, r){
  const n = 7, pts = [], rx = 0.42 + r() * 0.2, ry = 0.3 + r() * 0.12;
  for (let i = 0; i < n; i++) { const a = Math.PI + i / (n - 1) * Math.PI, k = 0.82 + r() * 0.36; pts.push(Math.cos(a) * rx * k, Math.sin(a) * ry * k - 0.02); }
  pts[1] = 0; pts[n * 2 - 1] = 0;
  cel(g, pP(pts), '#cfc6b8', '#8f8794', 0.12, -0.07, LW);
  g.strokeStyle = rgba(INK, 0.4); g.lineWidth = LW * 0.7; seg(g, -0.1, -0.2, 0.02, -0.08); seg(g, 0.02, -0.08, 0.14, -0.1);
  cel(g, pE(rx * 0.85, -0.07, 0.14, 0.09, 0), '#c4baac', '#878090', 0.04, -0.03, LW);
  blade(g, -rx * 0.8, -0.5, 0.2, 0.025, VG.grassL, LW * 0.6); blade(g, -rx * 0.7, 0.3, 0.24, 0.025, VG.grassS, LW * 0.6);
}
function pTuft(g, r, n, hgt, spread, wid, a, b){
  for (let i = 0; i < n; i++) { const t = n > 1 ? i / (n - 1) : 0.5; blade(g, (t - 0.5) * 0.3 + (r() - 0.5) * 0.08, (t - 0.5) * spread + (r() - 0.5) * 0.25, hgt * (0.6 + r() * 0.4), wid, i % 2 ? a : b, LW * 0.6); }
}
function pFern(g, r){
  for (let i = 0; i < 6; i++) {
    const a = (i / 5 - 0.5) * 2.5 + (r() - 0.5) * 0.2, len = 0.5 + r() * 0.2, ex = Math.sin(a) * len, ey = -Math.cos(a) * len * 0.75 - 0.05, mx = ex * 0.35, my = ey * 1.15 - 0.12;
    for (let k = 1; k <= 8; k++) {
      const t = k / 8.5, u = 1 - t, x = 2 * u * t * mx + t * t * ex, y = 2 * u * t * my + t * t * ey, tx = 2 * u * mx + 2 * t * (ex - mx), ty = 2 * u * my + 2 * t * (ey - my), an = Math.atan2(ty, tx), L = 0.1 * (1 - t * 0.7);
      for (let sd = -1; sd <= 1; sd += 2) { g.beginPath(); g.ellipse(x + Math.cos(an + sd * 1.25) * L, y + Math.sin(an + sd * 1.25) * L, L, L * 0.36, an + sd * 1.25, 0, TAU); g.fillStyle = sd * ex > 0 ? VG.grassL : VG.bushS; g.fill(); g.lineWidth = LW * 0.45; g.strokeStyle = rgba(INK, 0.55); g.stroke(); }
    }
    g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(mx, my, ex, ey); g.lineWidth = LW * 0.8; g.strokeStyle = INK; g.stroke();
  }
}
function pSilver(g, r){
  pTuft(g, r, 9, 1.3, 1.5, 0.028, VG.grassL, VG.grassS);
  for (let i = 0; i < 4; i++) { const a = (i / 3 - 0.5) * 0.9 + (r() - 0.5) * 0.2, L = 1.2 + r() * 0.35, x = Math.sin(a) * L, y = -Math.cos(a) * L; g.strokeStyle = INK; g.lineWidth = LW * 0.7; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(x * 0.3, y * 0.7, x, y); g.stroke(); cel(g, pE(x + Math.sin(a + 0.5) * 0.14, y - 0.1, 0.07, 0.22, a + 0.5), '#fbf1d8', '#d9c4a0', 0.02, -0.02, LW * 0.6); }
}
function pFlowers(g, r, col){
  pTuft(g, r, 5, 0.26, 1.6, 0.02, VG.grassL, VG.grassS);
  for (let i = 0; i < 4; i++) { const x = (r() - 0.5) * 0.5, y = -0.14 - r() * 0.2; g.strokeStyle = INK; g.lineWidth = LW * 0.5; seg(g, x * 0.4, 0, x, y); flower(g, x, y, 0.045, col); }
}
function wood(g, p, lt){ cel(g, p, lt || '#c99a66', '#8a5f42', 0.03, -0.03, LW); }
function pSign(g, txt){
  wood(g, pR(-0.06, -1.4, 0.12, 1.4, 0.03), '#b98a5a');
  wood(g, pP([-0.6, -1.3, 0.52, -1.33, 0.62, -1.12, 0.5, -0.9, -0.58, -0.88]), '#e2bd86');
  g.strokeStyle = rgba(INK, 0.3); g.lineWidth = LW * 0.6; seg(g, -0.5, -1.2, 0.45, -1.22); seg(g, -0.5, -0.98, 0.4, -0.99);
  dot(g, -0.5, -1.1, 0.02, INK); dot(g, 0.47, -1.11, 0.02, INK);
  sText(g, txt, -0.03, -1.1, 0.2, INK);
}
function pSummit(g, name){
  cel(g, pE(-0.25, -0.06, 0.26, 0.11, 0), '#cfc6b8', '#8f8794', 0.06, -0.04, LW); cel(g, pE(0.3, -0.05, 0.2, 0.09, 0), '#c4baac', '#878090', 0.05, -0.03, LW);
  cel(g, pR(-0.2, -1.5, 0.4, 1.5, 0.05), '#e4ddcf', '#a59cab', 0.09, -0.02, LW);
  cel(g, pR(-0.2, -1.5, 0.4, 0.12, 0.04), '#e0664a', '#aa4038', 0.06, -0.02, LW);
  const n = Math.min(4, name.length); for (let i = 0; i < n; i++) sText(g, name[i], 0, -1.2 + i * 0.27, 0.24, INK);
}
function pNote(g){
  wood(g, pR(-0.05, -1.1, 0.1, 1.1, 0.03), '#b98a5a');
  wood(g, pR(-0.3, -1.3, 0.6, 0.5, 0.04), '#d9b27c');
  g.save(); g.translate(0.01, -1.05); g.rotate(-0.07);
  cel(g, pR(-0.2, -0.18, 0.4, 0.34, 0.015), '#fff8e2', '#e6d6b0', 0.03, -0.02, LW * 0.8);
  g.strokeStyle = rgba(INK, 0.5); g.lineWidth = LW * 0.6; seg(g, -0.13, -0.08, 0.12, -0.08); seg(g, -0.13, 0, 0.1, 0); seg(g, -0.13, 0.08, 0.04, 0.08);
  dot(g, 0, -0.15, 0.035, '#e0553f'); g.lineWidth = LW * 0.6; g.strokeStyle = INK; g.stroke();
  g.restore();
}
function pBTree(g, r){
  const tr = new Path2D(); tr.moveTo(-0.24, 0); tr.quadraticCurveTo(-0.05, -0.9, -0.2, -1.7); tr.lineTo(0.12, -1.7); tr.quadraticCurveTo(0.14, -0.9, 0.3, 0); tr.closePath();
  cel(g, tr, '#94684a', '#5f4236', 0.08, 0, LW);
  const bl = [[-0.7, -1.95, 0.75, 0.6], [0.72, -2.05, 0.75, 0.6], [0, -2.6, 1.0, 0.8]];
  for (let i = 0; i < 3; i++) { const b = bl[i]; cel(g, pBlob(b[0], b[1], b[2], b[3], 9, r, 0.2), VG.bushL, VG.treeS, 0.18, -0.12, LW); }
  const cols = ['#e0604a', '#fff3d6', '#f0b44c', '#e98aa8', '#fff3d6', '#e0604a', '#8fc0d8'];
  for (let i = 0; i < 7; i++) {
    const x = -1.05 + i * 0.35 + (r() - 0.5) * 0.1, y = -1.5 - Math.sin(i / 6 * Math.PI) * 0.12 + r() * 0.2, L = 0.18 + r() * 0.16;
    g.strokeStyle = INK; g.lineWidth = LW * 0.5; seg(g, x, y - 0.2, x, y + L);
    g.save(); g.translate(x, y + L); g.rotate((r() - 0.5) * 0.3); cel(g, pR(-0.08, 0, 0.16, 0.22, 0.02), cols[i], SH(cols[i], 0.25), 0.02, -0.02, LW * 0.7); g.restore();
  }
}
function pCairn(g, big){
  const st = big ? [[0, -0.13, 0.36, 0.14], [-0.03, -0.34, 0.28, 0.12], [0.03, -0.53, 0.2, 0.1], [0, -0.68, 0.12, 0.075]] : [[0, -0.07, 0.19, 0.08], [0.01, -0.19, 0.13, 0.065], [-0.01, -0.29, 0.08, 0.05]];
  for (let i = 0; i < st.length; i++) {
    const s = st[i];
    if (big && i === 3) { g.save(); g.translate(0.1, -0.6); g.rotate(0.2); cel(g, pR(-0.02, -0.04, 0.24, 0.16, 0.01), '#fff8e2', '#e6d6b0', 0.02, -0.01, LW * 0.7); g.restore(); }
    cel(g, pE(s[0], s[1], s[2], s[3], (i % 2 ? 0.06 : -0.05)), i % 2 ? '#d6cdbf' : '#c6bcae', '#8a8290', s[2] * 0.2, -s[3] * 0.3, LW);
  }
}
function pBench(g){
  wood(g, pR(-0.72, -0.42, 0.13, 0.42, 0.03), '#a87a52'); wood(g, pR(0.59, -0.42, 0.13, 0.42, 0.03), '#a87a52');
  wood(g, pR(-0.85, -0.52, 1.7, 0.13, 0.03), '#b0845a');
  wood(g, pP([-0.85, -0.52, 0.85, -0.52, 0.76, -0.74, -0.76, -0.74]), '#e2bd86');
  g.strokeStyle = rgba(INK, 0.4); g.lineWidth = LW * 0.6; seg(g, -0.8, -0.63, 0.8, -0.63);
  dot(g, -0.66, -0.57, 0.018, INK); dot(g, 0.66, -0.57, 0.018, INK);
}
function pView(g){
  for (let i = -1; i <= 1; i++) wood(g, pR(i * 1.3 - 0.08, -0.2, 0.16, 0.2, 0.02), '#8f6848');
  const px = [-1.45, -0.72, 0, 0.72, 1.45];
  for (let i = 0; i < 5; i++) wood(g, pR(px[i] - 0.05, -1.5, 0.1, 0.9, 0.02), '#b98a5a');
  wood(g, pR(-1.52, -1.56, 3.04, 0.11, 0.04), '#e2bd86'); wood(g, pR(-1.48, -1.12, 2.96, 0.08, 0.03), '#c99a66');
  wood(g, pR(-1.7, -0.3, 3.4, 0.2, 0.03), '#a87a52');
  wood(g, pP([-1.7, -0.3, 1.7, -0.3, 1.47, -0.68, -1.47, -0.68]), '#e2bd86');
  g.strokeStyle = rgba(INK, 0.4); g.lineWidth = LW * 0.6;
  for (let i = -3; i <= 3; i++) seg(g, i * 0.46, -0.3, i * 0.4, -0.68);
  wood(g, pR(-0.36, -1.44, 0.72, 0.28, 0.03), '#f0d9a8'); sText(g, '觀景台', 0, -1.3, 0.18, INK);
}
function pTreasure(g){
  cel(g, pR(-0.22, -0.26, 0.44, 0.26, 0.04), '#c58a4a', '#8a5a3a', 0.05, -0.03, LW);
  cel(g, pR(-0.245, -0.42, 0.49, 0.2, 0.09), '#e0a858', '#a8703f', 0.05, -0.03, LW);
  g.fillStyle = '#f6d36a'; g.fillRect(-0.04, -0.42, 0.08, 0.42); g.strokeStyle = INK; g.lineWidth = LW * 0.6; g.strokeRect(-0.04, -0.42, 0.08, 0.42);
  cel(g, pR(-0.055, -0.3, 0.11, 0.11, 0.02), '#ffe9a0', '#d9a83f', 0.02, -0.01, LW * 0.7);
}
// 路上撿的樹枝（美術圖 item_twig 到了就換）
function pTwig(g){
  g.beginPath(); g.moveTo(-0.42, -0.06); g.lineTo(0.4, -0.16); g.moveTo(-0.08, -0.1); g.lineTo(0.06, -0.27); g.moveTo(0.18, -0.13); g.lineTo(0.32, -0.03);
  g.strokeStyle = INK; g.lineWidth = 0.1; g.stroke(); g.strokeStyle = '#c08a52'; g.lineWidth = 0.06; g.stroke();   // 淺一點的木頭色：在泥土、枕木上也看得出來
}
// 長椅上的紅色小緞帶
function pRibbon(g){
  g.translate(0, -0.36);   // 綁在椅面前緣（約 0.4 公尺高）
  cel(g, pR(-0.16, -0.24, 0.13, 0.12, 0.05), '#e0463c', '#a82c28', 0.02, -0.01, LW * 0.7); cel(g, pR(0.03, -0.24, 0.13, 0.12, 0.05), '#e0463c', '#a82c28', 0.02, -0.01, LW * 0.7);
  cel(g, pR(-0.12, -0.14, 0.06, 0.14, 0.02), '#d8403a', '#a82c28', 0.01, 0, LW * 0.6); cel(g, pR(0.06, -0.14, 0.06, 0.14, 0.02), '#d8403a', '#a82c28', 0.01, 0, LW * 0.6);
  cel(g, pR(-0.04, -0.23, 0.08, 0.1, 0.03), '#f05a4c', '#b8322c', 0.01, 0, LW * 0.7);
}
// 小營火：一圈石頭、三根交叉的樹枝、小小的火
function pFire(g){
  for (let k = 0; k < 7; k++) { const a = k / 7 * Math.PI * 2, x = Math.cos(a) * 0.26, y = -0.04 + Math.sin(a) * 0.07; cel(g, pR(x - 0.06, y - 0.05, 0.12, 0.08, 0.04), '#a9a59a', '#6f6b62', 0.02, -0.01, LW * 0.6); }
  g.strokeStyle = '#6b4428'; g.lineWidth = 0.05; g.beginPath(); g.moveTo(-0.18, -0.02); g.lineTo(0.12, -0.22); g.moveTo(0.18, -0.02); g.lineTo(-0.12, -0.22); g.moveTo(0, 0); g.lineTo(0, -0.24); g.stroke();
  const f = new Path2D(); f.moveTo(-0.12, -0.08); f.quadraticCurveTo(-0.14, -0.3, 0, -0.46); f.quadraticCurveTo(0.14, -0.3, 0.12, -0.08); f.closePath(); cel(g, f, '#ffb347', '#f06a2a', 0.02, -0.02, LW * 0.6);
  const f2 = new Path2D(); f2.moveTo(-0.05, -0.1); f2.quadraticCurveTo(-0.06, -0.24, 0, -0.32); f2.quadraticCurveTo(0.06, -0.24, 0.05, -0.1); f2.closePath(); g.fillStyle = '#ffe9a0'; g.fill(f2);
}
// 遠處的紅衣小女孩（站著的背影，畫在 (0,0) 腳底，高 1 單位＝SCALE.girl 公尺；夥伴走路用 drawGirl）
function girlShape(g, k, sw){
  const H = k, leg = Math.sin(sw || 0) * 0.04 * H;
  g.fillStyle = '#2f2a2a'; g.fillRect(-0.09 * H + leg, -0.2 * H, 0.07 * H, 0.2 * H); g.fillRect(0.02 * H - leg, -0.2 * H, 0.07 * H, 0.2 * H);   // 黑色雨鞋
  const c = new Path2D(); c.moveTo(-0.2 * H, -0.2 * H); c.quadraticCurveTo(-0.16 * H, -0.62 * H, -0.1 * H, -0.68 * H); c.lineTo(0.1 * H, -0.68 * H); c.quadraticCurveTo(0.16 * H, -0.62 * H, 0.2 * H, -0.2 * H); c.closePath();
  cel(g, c, '#e0463c', '#a82c28', 0.03 * H, -0.02 * H, LW * H);   // 紅色雨衣
  const h = new Path2D(); h.arc(0, -0.8 * H, 0.15 * H, 0, Math.PI * 2); cel(g, h, '#e5503f', '#aa2e29', 0.03 * H, -0.02 * H, LW * H);   // 帽兜（從背後看）
  g.strokeStyle = 'rgba(120,30,28,0.6)'; g.lineWidth = 0.012 * H; g.beginPath(); g.moveTo(0, -0.66 * H); g.lineTo(0, -0.3 * H); g.stroke();
}
function pGirl(g){ girlShape(g, 1); }
function mkTab(list){ let sum = 0; for (let i = 0; i < list.length; i++) sum += list[i][1]; let acc = 0; return list.map(function(e){ acc += e[1] / sum; return { p:acc, arr:e[0] }; }); }
function pick(tab, r){ for (let i = 0; i < tab.length; i++) if (r < tab[i].p) return tab[i].arr; return tab[tab.length - 1].arr; }
// 美術圖山頂三角點（summit_marker）：石柱正面直寫山名。正面位置是照這張圖量的（裁掉透明邊後的比例）
const SUMMIT_FACE = { x:0.4, y0:0.3, y1:0.8, w:0.34 };
// 路標、三角點的底圖（裁好、底部壓暗）只做一次，每塊牌子再抄一份寫字
function shadedArt(id){ return keep('base:' + id, function(){ const c = ART.crop(id); if (c) groundShade(c); return c; }); }
function artSummitSpr(name){
  const c0 = shadedArt('summit_marker'); if (!c0) return null;
  const c = mk(c0.width, c0.height), g = c.getContext('2d'), B = SUMMIT_FACE, n = Math.min(4, name.length); g.drawImage(c0, 0, 0);
  const fs = Math.min(c.width * B.w * 0.85, (B.y1 - B.y0) * c.height / n * 0.82);
  g.font = '700 ' + fs + 'px ' + FONT; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = 'rgba(120,30,26,.85)';
  for (let i = 0; i < n; i++) g.fillText(name[i], c.width * B.x, c.height * B.y0 + fs * (i + 0.6));
  const o = { c:c };
  return { c:c, h:hazed(o), o:o, w:SCALE.summit * c.width / c.height, hm:SCALE.summit, ax:0.5 };
}
function getSign(txt){ return signSpr[txt] || (signSpr[txt] = artSignSpr(txt) || sprite(SCALE.sign * 0.93, SCALE.sign, 80, function(g){ pSign(g, txt); })); }
// 美術圖路標（sign_wood）：上面那塊箭頭木板寫字。木板位置是照這張圖量的（裁掉透明邊後的比例）
const SIGN_BOARD = { x:0.54, y:0.175, w:0.62, h:0.075, rot:-0.07 };
function artSignSpr(txt){
  const c0 = shadedArt('sign_wood'); if (!c0) return null;
  const c = mk(c0.width, c0.height), g = c.getContext('2d'), B = SIGN_BOARD; g.drawImage(c0, 0, 0);
  g.save(); g.translate(c.width * B.x, c.height * B.y); g.rotate(B.rot);
  let fs = c.height * B.h; g.font = '700 ' + fs + 'px ' + FONT; const tw = g.measureText(txt).width; if (tw > c.width * B.w) { fs *= c.width * B.w / tw; g.font = '700 ' + fs + 'px ' + FONT; }
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = 'rgba(58,36,22,.88)'; g.fillText(txt, 0, 0); g.restore();
  const o = { c:c };
  return { c:c, h:hazed(o), o:o, w:SCALE.sign * c.width / c.height, hm:SCALE.sign, ax:0.5 };
}
function* buildSprites(){
  const r = mkrng(seed ^ 0x7f4a7c15), th = TH, a = [];
  // 上一座山專用的貼圖（寫了字的路標、三角點、程式畫的植物）用完就釋放；共用的美術圖留著
  const dropSpr = s => { if (s && s.c && !s.shared) { free(s.c); free(s.h); if (s.o) { free(s.o.h); free(s.o.snc); } } };
  for (const k in signSpr) dropSpr(signSpr[k]);
  for (const k in SPR) if (Array.isArray(SPR[k])) SPR[k].forEach(dropSpr);
  SPR = {}; signSpr = {};
  const tL = VG.treeL, tS = VG.treeS;
  yield; SPR.conifer = artOr('tree_pine', SCALE.pine, [0, 1, 2].map(function(){ return sprite(SCALE.pine * 0.53, SCALE.pine, 44, function(g){ pConifer(g, r, tL, tS); }, SINK_DEF); }));
  yield; texAvg('ground_grass'); yield; clumps();   // 草帶要用的平均色、切開的草叢
  yield; const gk = grassKey(); if (ctx && !KEEP[gk]) { const T = yield* grassBake(); if (T) KEEP[gk] = T; }   // 草地大圖最花時間：先分段做好，buildTex 直接拿
  yield; buildTex(); yield; yield* buildTurf();
  yield; if (th.snow) SPR.coniferS = artOr('tree_pine_snow', SCALE.pine, ART.get('tree_pine') ? null : [0, 1].map(function(){ return sprite(SCALE.pine * 0.53, SCALE.pine, 44, function(g){ pConifer(g, r, '#f4f8fb', mixs(tS, '#9fb4cc', 0.5)); }, SINK_DEF); }));
  if (SPR.coniferS) SPR.coniferS.forEach(function(sp){ sp.noSnow = true; });   // 積雪的松樹圖本來就有雪
  yield; SPR.broad = artOr('tree_broad', SCALE.broad, [0, 1].map(function(){ return sprite(SCALE.broad * 0.875, SCALE.broad, 44, function(g){ pBroad(g, r); }, SINK_DEF); }));
  yield; if (th.bigtree) SPR.bigtree = artOr('tree_big', SCALE.bigtree, [sprite(SCALE.bigtree * 0.68, SCALE.bigtree, 26, function(g){ pBigTree(g, r); }, SINK_DEF)]);
  yield; if (th.sakura) SPR.sakura = artOr('tree_sakura', SCALE.sakura, [sprite(SCALE.sakura * 1.05, SCALE.sakura, 44, function(g){ pSakura(g, r); }, SINK_DEF)]);
  yield; SPR.rhodo = !rhodoOn ? null : artOr('bush_rhodo', SCALE.rhodo, ['#f08fb0', '#f7b4c8', '#e9769e'].map(function(col){ return sprite(SCALE.rhodo * 1.64, SCALE.rhodo, 80, function(g){ pRhodo(g, r, col); }); }));
  yield; SPR.edgeRock = artOr('rock_moss', SCALE.edgeStone, null);   // 石階邊上卡著的小石頭（只有美術圖）
  yield; SPR.rock = artOr('rock_moss', SCALE.rock, [0, 1, 2].map(function(){ return sprite(SCALE.rock * 2.1, SCALE.rock, 80, function(g){ pRock(g, r); }); }));
  yield; SPR.bamboo = artOr('bamboo_dwarf', SCALE.bamboo, [0, 1].map(function(){ return sprite(SCALE.bamboo * 1.25, SCALE.bamboo, 80, function(g){ pTuft(g, r, 13, 1.05, 2.0, 0.03, mixs(VG.grassL, '#e4dc7a', 0.3), VG.grassS); }); }));
  yield; SPR.fern = artOr('fern', SCALE.fern, [0, 1].map(function(){ return sprite(SCALE.fern * 1.9, SCALE.fern, 80, function(g){ pFern(g, r); }); }));
  yield; SPR.grass = artOr('grass_tuft', SCALE.grass, [0, 1].map(function(){ return sprite(SCALE.grass * 1.64, SCALE.grass, 80, function(g){ pTuft(g, r, 7, 0.45, 1.7, 0.024, VG.grassL, VG.grassS); }); }));
  yield; SPR.flower = artOr('flowers', SCALE.flower, ['#ffe07a', '#ffffff', '#b99ae6'].map(function(col){ return sprite(SCALE.flower * 1.6, SCALE.flower, 80, function(g){ pFlowers(g, r, col); }); }));
  yield; SPR.silver = artOr('grass_silver', SCALE.silver, [0, 1].map(function(){ return sprite(SCALE.silver, SCALE.silver, 80, function(g){ pSilver(g, r); }); }));
  yield; SPR.note = artOr('note_post', SCALE.note, [sprite(SCALE.note * 0.6, SCALE.note, 80, pNote)]);
  yield; SPR.btree = artOr('wish_tree', SCALE.wishtree, [sprite(SCALE.wishtree * 0.97, SCALE.wishtree, 60, function(g){ pBTree(g, r); }, SINK_DEF)]);
  yield; SPR.cairn = artOr('cairn', SCALE.cairn, [sprite(SCALE.cairn * 1.05, SCALE.cairn, 80, function(g){ pCairn(g, true); })]);
  yield; SPR.mycairn = artOr('cairn', SCALE.mycairn, [sprite(SCALE.mycairn * 1.33, SCALE.mycairn, 80, function(g){ pCairn(g, false); })]);
  yield; SPR.bench = artOr('bench_back', SCALE.benchBack, artOr('bench', SCALE.bench, [sprite(SCALE.bench * 2.1, SCALE.bench, 80, pBench)]));   // 空長椅：背對鏡頭（坐的人面向前方的風景）
  const bl = artSprM('bench_back', SCALE.benchBack); SPR.benchL = bl ? [bl] : null;
  yield; SPR.view = artOr('deck_view', SCALE.view, [sprite(SCALE.view * 2.1, SCALE.view, 70, pView)]);
  yield; SPR.fall = artOr('waterfall', SCALE.fall, []);      // 只有美術圖：路旁小瀑布
  yield; SPR.chainPost = artOr('chain_post', SCALE.chainPost, null);   // 鐵鍊的鐵柱：有美術圖用圖，沒有就程式畫
  yield; SPR.railPost = artOr('rail_post', SCALE.railPost, null); SPR.railBar = artOr('rail_bar', SCALE.railBar, null);   // 兩張都有才用美術圖欄杆，不然照舊程式畫
  yield; SPR.hut = artOr('hut_paiyun', SCALE.hut, null); SPR.hut369 = artOr('hut_369', SCALE.hut369, null); SPR.hutjm = artOr('hut_jiaming', SCALE.hutjm, null); SPR.shrine = artOr('shrine_small', SCALE.shrine, null); SPR.station = artOr('weather_station', SCALE.station, null); SPR.rockwall = artOr('rock_wall', SCALE.rockwall, null); SPR.axle = artOr('rail_axle', SCALE.axle, null); SPR.railend = artOr('rail_broken', SCALE.railend, null); SPR.ridgerock = artOr('ridge_rock', SCALE.ridgerock, null); SPR.boulderA = artOr('boulder_a', SCALE.boulderA, null); SPR.boulderB = artOr('boulder_b', SCALE.boulderB, null); SPR.boulderC = artOr('boulder_c', SCALE.boulderC, null); SPR.streamrock = artOr('stream_rocks', SCALE.streamrock, null); SPR.streamhead = artOr('stream_bridge', SCALE.streamhead, null); SPR.susptower = artOr('susp_tower', SCALE.susptower, null); SPR.logA = artOr('log_cross', SCALE.log, null); SPR.logB = artOr('log_cross2', SCALE.log, null);   // 路旁地標（只有美術圖）
  yield; SPR.hedgeFern = artOr('hedge_fern', SCALE.hedgeFern, null); SPR.bambooT = artOr('bamboo_tall', SCALE.bambooTall, null);   // 植物牆：森林的蕨類叢、高山的高箭竹（只有美術圖）
  const tk = TH.alpine ? null : trunkSpr(SCALE.trunk); SPR.trunk = tk ? [tk] : null;   // 森林步道貼近鏡頭的高樹幹
  yield; SPR.treasure = artOr('treasure_box', SCALE.treasure, [sprite(SCALE.treasure * 1.17, SCALE.treasure, 80, pTreasure)]);
  yield; SPR.twig = artOr('item_twig', SCALE.twig, [sprite(SCALE.twig * 2.4, SCALE.twig, 110, pTwig)]); SPR.ribbon = artOr('item_ribbon', SCALE.ribbon, [sprite(SCALE.ribbon * 0.6, SCALE.ribbon, 110, pRibbon)]);   // 路上的樹枝、長椅上的紅色小緞帶（S.extras）
  yield; SPR.fire = artOr('item_campfire', SCALE.fire, [sprite(SCALE.fire * 1.5, SCALE.fire, 100, pFire)]); SPR.girl = artOr('redgirl_back', SCALE.girl, [sprite(SCALE.girl * 0.6, SCALE.girl, 90, pGirl)]);   // 小營火、遠處的紅衣小女孩背影
  yield; SPR.summit = [artSummitSpr((M && M.name) || '山頂') || sprite(SCALE.summit * 0.76, SCALE.summit, 80, function(g){ pSummit(g, (M && M.name) || '山頂'); })];
  // 依山的主題決定路旁植物比例
  const al = th.alpine;
  const smallL = [[SPR.rhodo, al ? 3 : 1.4], [SPR.rock, (al || th.rocks || th.trail === 'scree') ? 3 : 1], [SPR.bamboo, al ? 3 : 0.5], [SPR.fern, al ? 0.3 : 2.5], [SPR.grass, 3], [SPR.flower, 1.5], [SPR.silver, th.grass ? 3 : 0.3]].filter(e => e[0]);
  smallTab = mkTab(smallL);
  yield; const cl = clumps(); SPR.clump = cl ? cl.slice(0, CLUMP_V).map(function(c){ return clumpSpr(c, SCALE.clump); }) : null;   // 美術圖切開的小草叢（石階邊緣、欄杆柱腳），染上這座山的草色
  stairTab = mkTab([[SPR.clump, 4], [SPR.grass, 2], [SPR.fern, al ? 0.5 : 2]].filter(e => e[0]));   // 從石階兩側長進石頭上的苔草、蕨類
  edgeTab = mkTab([[SPR.grass, 3], [SPR.fern, al ? 0.6 : 2], [SPR.flower, ES.fl]].filter(e => e[1] > 0));   // 蓋過路緣的矮草（不放灌木、石頭，才不會擋路）
  // 路旁植物牆：森林是蕨類＋灌木＋箭竹擠成一道綠牆；高山是玉山箭竹＋杜鵑貼著步道
  const hedgeL = (al ? [[SPR.bamboo, 5], [SPR.bambooT, 2.5], [SPR.rhodo, 2], [SPR.rock, th.trail === 'scree' ? 1.5 : 0.6], [SPR.grass, 1], [SPR.silver, th.grass ? 1.5 : 0]]
    : [[SPR.fern, 4], [SPR.hedgeFern, 3.5], [SPR.bamboo, 1.6], [SPR.rhodo, 1.1], [SPR.silver, th.grass ? 2 : 0.4], [SPR.grass, 1], [SPR.rock, th.rocks ? 0.8 : 0.3]]).filter(e => e[0]);   // 沒有美術圖的那幾種拿掉
  // 照海拔帶的招牌植物（2026-12-08 主人同意；只有美術圖，沒有圖就不放）：
  //   郊山（HILL_ALT 公尺以下、不是下面三種）：姑婆芋、筆筒樹；火山草原（theme.grass，不是高山）：草丘，會冒煙的山（theme.steam）再加硫磺岩；
  //   霧林（theme.bigtree）：長苔倒木、樹樁；高山（theme.alpine）：玉山圓柏、白木林
  const zone = al ? 'alpine' : th.bigtree ? 'cloud' : th.grass ? 'meadow' : ((M && M.alt) || 0) < HILL_ALT ? 'hill' : '';
  const zs = [], zw = [], zt = [], zAdd = (list, id, h, w) => { const sp = artOr(id, h, null); if (sp) list.push([sp, w]); };
  if (zone === 'hill') { zAdd(zs, 'bush_taro', SCALE.taro, 2.2); zAdd(zt, 'tree_cyathea', SCALE.cyathea, 1.6); }
  if (zone === 'meadow') { zAdd(zs, 'grass_mound', SCALE.mound, 2.5); if (th.steam) zAdd(zs, 'rock_sulfur', SCALE.sulfur, 1.2); }
  if (zone === 'cloud') { zAdd(zw, 'log_moss', SCALE.mosslog, 1.1); zAdd(zs, 'stump_moss', SCALE.stump, 1.1); }
  if (zone === 'alpine') { zAdd(zt, 'tree_juniper', SCALE.juniper, 1.2); zAdd(zt, 'tree_snag', SCALE.snag, 0.7); }
  (SX.FLORA || []).forEach(F => { SPR['fl_' + F.k] = artOr('plant_' + F.k, F.h, null); });   // 路旁的花草：只有美術圖（js/artgroups.js 照海拔、月份才下載）
  if (FT_P) { SPR.trocho = artOr('tree_trochodendron', SCALE.trocho, null); if (th.snow) [['hemlock', 'hemlock'], ['fir', 'fir'], ['juniper', 'juniper']].forEach(e => { SPR[e[0] + 'S'] = artOr('tree_' + e[1] + '_snow', SCALE[e[0]], null); }); }   // 昆欄樹；鐵杉、冷杉、圓柏各自的積雪圖
  if (FT_P) { SPR.cyathea = artOr('tree_cyathea', SCALE.cyathea, null); SPR.juniper = artOr('tree_juniper', SCALE.juniper, null); SPR.snag = artOr('tree_snag', SCALE.snag, null); [['acacia', 'acacia'], ['bambooC', 'bamboo'], ['cedar', 'cedar'], ['redpine', 'redpine'], ['hemlock', 'hemlock'], ['fir', 'fir'], ['maple', 'maple']].forEach(e => { SPR[e[0]] = artOr('tree_' + e[1], SCALE[e[0]], null); }); }   // 林相整理：筆筒樹、圓柏、白木林、第 35 批的樹照海拔挑，不分山的主題（竹叢叫 bambooC：SPR.bamboo 是原本的矮箭竹）
  if (zs.length || zw.length) smallTab = mkTab(smallL.concat(zs, zw));   // zw：橫著很寬的（倒木），不排進貼著步道的植物牆，才不會壓到路
  hedgeTab = mkTab(hedgeL.concat(zs));   // 招牌的矮植物也排進貼著步道的那道植物牆，走過去才看得到
  const paintedPine =!!ART.get('tree_pine') && !ART.get('tree_broad');   // 手繪松樹旁邊放太多卡通圓樹會很不搭
  a.push([SPR.conifer, al ? 3 : (paintedPine ? 3 : 1.6)], [SPR.broad, al ? 0.01 : (paintedPine ? 0.5 : 2.4)]);
  if (SPR.bigtree) a.push([SPR.bigtree, 0.5]);
  if (SPR.sakura) a.push([SPR.sakura, 1.3]);
  zt.forEach(e => a.push(e));
  treeTab = mkTab(a);
  if (FT_P) ftBuild();
}

// ═════════ 林相整理（主人 2026-12-22「調整現在我的一些樹木種類過於雜亂問題」，看過預覽後同意做進去；測試網址 ?forest=old 看原本隨機抽的樣子） ═════════
// 原本每一棵樹各自從整座山的樹種表隨機抽，松樹、闊葉樹、神木、筆筒樹一棵一棵亂插。改成：
//   1. 照每段路的海拔分帶（蘇鴻傑 1984 台灣植群垂直分帶），每帶一種主角樹、一到兩種配角；
//   2. 配角一叢一叢長（約 60～90 公尺一叢），換帶的地方用很慢的雜訊把交界打散成一塊一塊，不是一棵一棵換；
//   3. 樹線以上不長高樹，只剩稀疏的玉山圓柏；
//   4. 深淺三個版本也跟著一叢一叢變，旁邊的樹顏色接近；
//   5. 以箭竹草坡出名的山（FT_GRASS）草坡段維持開闊：只有零星一小片樹，其餘只長矮灌木和草。
// 建世界時每段算一次存起來（ftK 樹種、ftV 深淺），畫的時候只查表，不多花力氣
const FT_P = !/[?&]forest=old\b/.test(location.search);
const FT_KEYS = [null, 'broad', 'conifer', 'bigtree', 'sakura', 'cyathea', 'juniper', 'snag', 'acacia', 'bambooC', 'cedar', 'redpine', 'hemlock', 'fir', 'maple', 'trocho'];   // ftK 的編號；0：這段不長高樹
// 海拔上限（公尺）、主角、配角：低海拔榕楠林帶 / 楠櫧林帶（闊葉樹＋筆筒樹，偶爾一片柳杉造林）/ 櫟林帶＝霧林（柳杉、檜木）/ 鐵杉雲杉林帶 / 冷杉林帶（白木林）/ 樹線以上
// 海拔上限（公尺）、主角（一段路一種；有兩種時照很慢的雜訊一大段換一種）、配角（一叢一叢）。js/artgroups.js 的 FOREST 照這張表決定哪座山要下載哪幾張樹（改這裡要一起改）
//   榕楠林帶：闊葉樹、相思樹，筆筒樹、竹叢 / 楠櫧林帶：闊葉樹，筆筒樹、竹叢、偶爾一片柳杉造林 / 櫟林帶＝霧林：柳杉、針葉樹，闊葉樹（向陽一小片二葉松，在 ftBuild）
//   鐵杉雲杉林帶：鐵杉，二葉松、白木林 / 冷杉林帶：冷杉，白木林 / 樹線以上：稀疏圓柏
const FT_BAND = [[500, ['broad', 'acacia'], ['cyathea', 'bambooC']], [1500, ['broad'], ['cyathea', 'bambooC', 'cedar']], [2500, ['cedar', 'conifer'], ['broad']], [3100, ['hemlock'], ['redpine', 'snag']], [3500, ['fir'], ['snag']], [1e9, ['juniper'], []]];
const FT_FALL = { trocho:'broad', acacia:'broad', cedar:'conifer', hemlock:'conifer', fir:'conifer', redpine:'conifer' };   // 圖還沒到（或沒下載）時用哪一種代替
const FT_SNOWY = ['conifer', 'cedar', 'redpine', 'hemlock', 'fir'];   // 地上積雪時換成積雪的松樹（tree_pine_snow；沒有各自的積雪圖）
const FT = { trocho:0.87, clump:75, sup:0.66, mix:240, edge:180, line:0.45, main:350, pine:0.86, maple:0.84, mapleP:12, mapleTop:1800 };   // main：兩種主角時一種長多遠（公尺）；pine：霧林向陽一小片二葉松的雜訊門檻；maple：秋天楓香一叢的雜訊門檻   // clump：配角一叢多長（公尺）；sup：雜訊超過多少換配角；mix：換帶交界打散的高度（公尺）；edge：交界雜訊一塊多長（公尺）；line：樹線以上幾成的地方有圓柏
// 草坡例外（主人 2026-12-22 同意）：山的 id → 從幾公尺海拔起是草坡（0：整條路）。只放查得到可靠資料的山，查不到的照一般海拔規則。
//   合歡主峰、合歡東峰、合歡北峰、合歡西峰、石門山（登山口都在 3000 公尺以上）：林業及自然保育署合歡山國家森林遊樂區介紹，植群以冷杉林和玉山箭竹草原為代表，
//     箭竹長在冷杉林之上、風大土淺的稜線（https://hehuanline.forest.gov.tw/basic/?node=10198）；整條路是草坡，夾零星的冷杉林。
//   七星山（小油坑登山口 805 公尺起）：陽明山國家公園管理處簡報把「芒草箭竹草原」列為七星山的代表植被（另一種是昆欄樹純林）；
//     清代定期燒山、只長芒草，所以叫草山。資料沒寫草坡從幾公尺開始，遊戲的路線從小油坑起算，整條算草坡
//     （https://www.taiwan.nps.gov.tw/upload/file/2026-02-26/55126cfa-cf8c-4dc7-beb3-103838142277/永續草山保育前瞻簡報.pdf）。
//   奇萊南峰、南華山：只查到遊記，沒有寫出草坡從哪裡開始的可靠資料，照一般規則。
const FT_GRASS = { hehuan:0, hh_east:0, hh_north:0, hh_west:0, hh_shimen:0, qixing:0 };
// 昆欄樹（第 38 批）：陽明山國家公園管理處介紹昆欄樹在陽明山很常見、長得比別處低（https://www.ymsnp.gov.tw/cp.aspx?n=18110）；
//   林業及自然保育署太平山國家森林遊樂區介紹 1000～1800 公尺有昆欄樹（https://tps.forest.gov.tw/TPSWeb/wSite/ct?xItem=3016&ctNode=236）；一般長在 1000～2500 公尺的霧林帶。
//   七星山：草坡上零星的小片樹約一半是昆欄樹；霧林的山（theme.bigtree）在櫟林帶偶爾一小群（FT.trocho 雜訊門檻）
const FT_TROCHO = { qixing:0.5 };
const FT_GP = { patch:90, keep:0.72 };   // 草坡上的零星小片樹：雜訊一塊約 90 公尺，超過 keep 的地方才有樹（約一兩成的路段）
let ftK = null, ftV = null, ftRdy = null;
// 第 z 公尺的海拔：全遊戲統一用 SX.altAt（有地形檔的山照真實高度；開新山視窗 claude/terrain-5 加的），還沒有這個函式時照登山口到山頂的直線
function ftAlt(z, a0, a1){ const f = clamp(z / total, 0, 1); return SX.altAt ? SX.altAt(M, f) : lerp(a0, a1, f); }
function ftRdyNow(){ return !!(SX.altReady && M && SX.altReady(M)); }
// 地形檔是晚一點才讀好的：讀好之後（SX.altReady 變了）照真實高度重算一次林相（drawWorld 每格只比一個布林值）
function ftCheck(){ if (ftK && ftRdy !== ftRdyNow()) ftBuild(); }
function ftNoise(z, p, k){ const x = z / p, a = Math.floor(x), f = x - a, s = f * f * (3 - 2 * f); return lerp(Hh(a, k), Hh(a + 1, k), s); }
function ftBuild(){
  ftK = new Uint8Array(N + 1); ftV = new Uint8Array(N + 1); ftRdy = ftRdyNow();
  FT_KEYS.forEach(k => { if (k && SPR[k]) SPR[k].ft = 1; });   // 這幾種樹的深淺跟著一叢一叢變（treeVar）
  FT_SNOWY.forEach(k => { if (SPR[k]) SPR[k].snowy = 1; });
  ['hemlock', 'fir', 'juniper'].forEach(k => { if (SPR[k] && SPR[k + 'S']) SPR[k].snowS = SPR[k + 'S']; });   // 積雪時換成自己的積雪圖（沒有的照舊換 tree_pine_snow）
  const has = k => !!(SPR[k] && SPR[k].length), use = k => has(k) ? k : FT_FALL[k] && has(FT_FALL[k]) ? FT_FALL[k] : null;
  const a0 = (M && M.startAlt) || 0, a1 = (M && M.alt) || a0, gFrom = M && FT_GRASS[M.id];
  for (let i = 0; i <= N; i++) {
    const z = i * SEG, alt0 = ftAlt(z, a0, a1), alt = alt0 + (ftNoise(z, FT.edge, 9101) - 0.5) * FT.mix;
    let b = 0; while (alt > FT_BAND[b][0]) b++;
    const B = FT_BAND[b], mains = B[1].map(use).filter(Boolean), main = mains.length ? mains[ftNoise(z, FT.main, 9106) < 0.5 ? 0 : mains.length - 1] : 'broad';
    let sup = B[2].slice();
    if (b === 2) { if (TH.bigtree) sup = ['bigtree'].concat(sup); if (TH.sakura) sup = ['bigtree', 'sakura']; }   // 霧林的山：檜木神木；阿里山：神木＋櫻花（季節特色保留）
    sup = sup.map(use).filter((k, n, A) => k && k !== main && A.indexOf(k) === n);
    const c = ftNoise(z, FT.clump, 9102), n2 = ftNoise(z, FT.clump * 2.3, 9103);
    let key = !sup.length || c < FT.sup ? main : sup[Math.min(sup.length - 1, sup.length === 2 ? (n2 < 0.55 ? 0 : 1) : (n2 * sup.length) | 0)];
    if (b === 2 && has('redpine') && ftNoise(z, FT.clump * 1.7, 9107) > FT.pine) key = 'redpine';   // 霧林偶爾一小片二葉松（沒有坡向資料，照雜訊零星放）
    if (alt < FT.mapleTop && seasonId === 'autumn' && has('maple') && (key === 'broad' || key === 'acacia') && ftNoise(z, FT.mapleP, 9108) > FT.maple) key = 'maple';   // 秋天：1800 公尺以下零星幾叢楓香紅葉，只換闊葉樹、相思樹（筆筒樹、竹叢不換），一叢約 FT.mapleP 公尺（2026-12-22 主人：象山連成一大片太多，改成零星幾叢，約闊葉樹的一到兩成）
    if (b === 2 && TH.bigtree && has('trocho') && ftNoise(z, FT.clump * 1.3, 9109) > FT.trocho) key = 'trocho';   // 霧林：偶爾一小群昆欄樹
    if (M && FT_TROCHO[M.id] && has('trocho') && ftNoise(z, 60, 9110) < FT_TROCHO[M.id]) key = 'trocho';   // 七星山：草坡上的小片樹一半是昆欄樹
    ftK[i] = main === 'juniper' && c > FT.line ? 0 : Math.max(0, FT_KEYS.indexOf(has(key) ? key : main));
    if (gFrom != null && alt0 >= gFrom && ftNoise(z, FT_GP.patch, 9105) < FT_GP.keep) ftK[i] = 0;   // 草坡：大部分路段不長高樹
    ftV[i] = Math.min(2, (ftNoise(z, 40, 9104) * 3) | 0);
  }
  flBuild(a0, a1);
}
// ═════════ 路旁的花草（主人 2026-12-22「可，照你建議」，第 38 批；表在 js/data.js SX.FLORA） ═════════
// 每段路照海拔、地面、遊戲的月份，先列出可以長的花草；每 FLC.sec 公尺一大段最多挑兩種（照雜訊），一小叢一小叢長（約 FLC.clump 公尺一叢、雜訊超過 FLC.on 才有）。
// 地面：碎石坡、鐵鍊岩石段、3600 公尺以上算岩石；不長高樹的地方（草坡、樹線以上）算開闊草坡；其他算樹林。建世界時算一次存成 flK（0：沒有），畫的時候只查表
const FLC = { sec:260, skip:0.35, clump:6, on:0.84, n:3, near:0.15, spread:1.2, lead:5 };   // lead：花草前面（靠近登山客那邊）幾段的植物牆也讓開，不然近處的草叢會把花擋掉   // skip：每一大段有幾成整段不長花草（留空，才不會一路都是）
let flK = null, flC = null;   // flC：這一段哪一邊要讓給花草（1 左、2 右）
function flShow(){ return !isSnow && snowAmt < 0.9; }   // 正在下雪或整片蓋滿雪時不畫花草（高山平常的殘雪照樣開花）
function flSide(i){ return ftNoise(i * SEG, FLC.clump, 9203) < 0.5 ? -1 : 1; }   // 這一叢長在路的哪一邊（植物牆在這一邊讓開，花草才看得到）
function flHab(i, alt){ return TH.trail === 'scree' || chainOn(i) || alt > 3600 ? 'rock' : (ftK && ftK[i] === 0) || TH.grass ? 'open' : 'forest'; }
function flBuild(a0, a1){
  flK = new Uint8Array(N + 1); flC = new Uint8Array(N + 1); const FL = SX.FLORA || [];
  for (let i = 0; i <= N; i++) {
    const z = i * SEG; if (ftNoise(z, FLC.clump, 9201) < FLC.on) continue;
    const sec = Math.floor(z / FLC.sec); if (Hh(sec, 9299) < FLC.skip) continue;
    const alt = ftAlt(z, a0, a1), hab = flHab(i, alt);
    const can = FL.map((F, n) => n).filter(n => SPR['fl_' + FL[n].k] && FL[n].hab.includes(hab) && SX.floraOn(FL[n], alt, monthNow));
    if (!can.length) continue;
    can.sort((p, q) => Hh(sec, 9300 + p) - Hh(sec, 9300 + q));   // 這一大段挑哪兩種：每段固定的亂數排序，取前兩個
    const two = can.slice(0, 2); flK[i] = two[two.length > 1 && ftNoise(z, FLC.clump * 3, 9202) > 0.5 ? 1 : 0] + 1;
    const b = flSide(i) < 0 ? 1 : 2; for (let q = Math.max(0, i - FLC.lead); q <= i; q++) flC[q] |= b;
  }
}
// 測試掛鉤：整條路每種花草有幾段；flNext(m)：第 m 公尺以後下一叢花草在第幾公尺、是哪一種
S.flCfg = FLC;   // 測試掛鉤
S.flNext = function(m, name){ if (flK) for (let i = Math.max(0, Math.floor(m / SEG)); i <= N; i++) if (flK[i] && (!name || SX.FLORA[flK[i] - 1].name === name)) return { m:i * SEG, name:SX.FLORA[flK[i] - 1].name }; return null; };
S.flStat = function(){ const o = {}; if (flK) for (let i = 0; i <= N; i++) if (flK[i]) { const k = SX.FLORA[flK[i] - 1].name; o[k] = (o[k] || 0) + 1; } return o; };
function ftOk(i){ return !ftK || ftK[i] > 0; }
// 測試掛鉤：從第 a 公尺起往前 len 公尺（約一個畫面看得到的路旁樹）照路旁植物的固定亂數數樹種，回傳 改前／改後 各種幾棵
S.ftStat = function(a, len){
  const name = arr => { const x = arr && arr[0]; for (const k of FT_KEYS) { const y = k && SPR[k] && SPR[k][0]; if (y && x && (x === y || (x.o && x.o === y.o))) return k; } return '?'; };
  const out = { before:{}, after:{} }, i0 = Math.floor(a / SEG), i1 = Math.min(N, Math.floor((a + (len || 60)) / SEG));
  for (let i = i0; i <= i1; i++) for (let k = 0; k < 3; k++) {
    if (Hh(i, k * 8 + 1) > 0.62) continue;
    const wl = wallAt(i), rw = rwAt(i), al = TH.alpine, treeP = al ? lerp(0.5, 0.06, clamp(i * SEG / total, 0, 1)) : lerp(TH.bigtree ? 0.55 : 0.42, 0.8, wl), u = Hh(i, k * 8 + 3), xo = rw + 0.5 + u * u * 26 * (1 - 0.6 * wl);
    if (!(xo > rw + 2.8 - wl && Hh(i, k * 8 + 5) < treeP)) continue;
    const b = name(pick(treeTab, Hh(i, k * 8 + 6))); out.before[b] = (out.before[b] || 0) + 1;
    if (ftK && ftK[i]) { const f = FT_KEYS[ftK[i]]; out.after[f] = (out.after[f] || 0) + 1; }
  }
  return out;
};
function treePick(i, r){ const k = ftK ? FT_KEYS[ftK[i]] : null, a = k && SPR[k]; return a && a.length ? a : pick(treeTab, r); }
function treeVar(arr, i, r){ return ftK && arr.ft && arr.length === 3 ? clamp(ftV[i] + (r < 0.15 ? -1 : r > 0.85 ? 1 : 0), 0, 2) : (r * arr.length) | 0; }   // 深淺：跟著那一叢，少數差一級

// ═════════ 世界生成：彎道、坡度、道具位置（每座山固定） ═════════
// 步道的彎全部來自這座山的路線（m.route，右上地圖畫的也是這條）：SX.routeTurns 把地圖上每個轉角變成步道上同一個公尺數、同一個方向的彎，
// 地圖是直的地方步道就是直的（不再自己亂加「地形彎」，不然畫面會在地圖沒轉的地方轉彎）。只多疊一點極小的低頻擺動（WOBBLE，不到 1 度），像人踩出來的小路。
// 全部只存成每段的彎度 curve（方向的變化），畫面上由彎度累加成方向、再累加成位置：內插的是方向不是位置，轉彎一定平順、沒有折角。
const WOBBLE = 0.0022;    // 低頻小擺動（每段彎度）：遠低於轉身門檻 GAIT.bendIn，直路上登山客不會一直傾身
const ROUTE_CALM = 0.006; // 每公尺轉超過這麼多弧度＝路線正在轉彎（連續同方向的一段算一個彎，給彎道旁的景物用）
let bends = [];           // 每個彎：{ i:彎頂那一段, side:往哪邊彎（＝內側：1 右、-1 左）, ang:轉幾弧度（絕對值） }
function buildCurves(m){
  const e = Math.floor(total / SEG), cs = SX.routeTurns(m, SEG, N); let i, run = 0, pk = 0, pv = 0;
  bends = [];
  const flush = () => { if (run && pk < e) bends.push({ i:pk, side:run < 0 ? -1 : 1, ang:Math.abs(run) }); };
  for (i = 0; i < N; i++) {
    const c = cs[i], hot = Math.abs(c) / SEG > ROUTE_CALM, x = i * SEG, w = (vn(x / 23, 91) - 0.5) * 1.3 + (vn(x / 9, 92) - 0.5) * 0.7;
    curve[i] = c * SEG + WOBBLE * w;
    if (hot && (!run || run * c > 0)) { run += c; if (Math.abs(c) > pv) { pv = Math.abs(c); pk = i; } }
    else { flush(); run = hot ? c : 0; pv = Math.abs(run); pk = i; }
  }
  flush();
  for (i = e; i <= N; i++) curve[i] *= Math.max(0, 1 - (i - e) / 20);   // 山頂之後拉直
  head[0] = 0; for (i = 0; i <= N; i++) head[i + 1] = head[i] + curve[i] / SEG;
}
// 畫面上的坡度（只影響畫面，不影響海拔數字）：真實平均坡度只有 1～15%，照實畫看起來像平路
// 所以整體坡度乘上 CLIMB，再穿插一長段一長段的陡階梯（STAIR_SL），從背後看才會一階一階往上疊到天空
const CLIMB = 1.7;
// 山頂過後：路再走 road 公尺後花 fade 公尺慢慢長滿草；plat 公尺內是平的山頂，再過去地面往下掉（每公尺掉 drop 公尺），前面只剩天空和遠山
// 山頂（2026-11-24 回報階梯一路接到山頂、山頂只是路中間一根小柱子）：山頂前 land 公尺坡度收平、階梯在這裡結束；路從山頂前 4 公尺慢慢變寬成一小塊平台（plat 倍寬）；
// 三角點立在平台上、山頂前方 mark 公尺
const TOP = { road:3, fade:8, plat:16, drop:1.4, land:12, wide:2.4, mark:3.2 };
function endK(i){ return clamp((i * SEG - total - TOP.road) / TOP.fade, 0, 1); }   // 0＝還在路上、1＝山頂過後已經沒有路
const STAIR_SL = [0.34, 0.6];   // 連續階梯段的坡度範圍（真實石階大約 0.5～0.7）
const STAIR_RUN = { stairs:0.36, wood:0.56, dirt:0.62, scree:0.66 };   // 長段落雜訊超過這個值就是連續階梯（越小＝階梯越多）
function buildElev(m){
  const tr = TH.trail || 'dirt', base = clamp(((m.alt || 0) - (m.startAlt || 0)) / total, 0.05, 0.3) * 1.25 * CLIMB, e = Math.floor(total / SEG);
  elev[0] = 0; let sl = base * 0.5;
  for (let i = 0; i <= N; i++) {
    const ck = ctA[i], fl = sfOf(i, 'flat'), stairy = vn(i * 0.028, 11) > STAIR_RUN[tr] && ck < 0.5 && fl < 0.5;          // 約 30～90 公尺一段的連續階梯（山腰步道那幾段沒有階梯）
    let tg = stairy ? lerp(STAIR_SL[0], STAIR_SL[1], vn(i * 0.05, 12)) : clamp(base * (0.3 + 1.4 * vn(i * 0.035, 7)) + 0.05 * (vn(i * 0.21, 8) - 0.3), 0.04, 0.4);
    if (ck > 0) tg = lerp(tg, Math.min(tg, CT.slope), ck);   // 山腰步道：橫著繞山腰，坡度收成緩坡
    if (fl > 0) tg = lerp(tg, Math.min(tg, SURF_SLOPE), fl);   // 棧橋、橋、吊橋：幾乎平的
    const dip = !stairy && i > 20 ? clamp((vn(i * 0.017, 13) - 0.74) * 5, 0, 1) : 0;   // 偶爾一小段往下（約 30～60 公尺）：先下坡再爬，路才有起伏
    if (dip > 0) tg = lerp(tg, -0.09, dip);
    if (i * SEG > total - TOP.land) tg = Math.min(tg, 0);   // 山頂前 TOP.land 公尺：階梯在這裡結束，接一小段平的走上山頂平台
    if (i >= e) tg = i * SEG < total + TOP.plat ? 0 : -TOP.drop * clamp((i * SEG - total - TOP.plat) / 12, 0, 1);   // 山頂：平平的一小塊，再過去地面圓圓地往下掉，前面只剩天空和遠山
    sl += (tg - sl) * 0.3;                                       // 坡度慢慢變，階梯段的起訖才不會折成一個尖角
    elev[i + 1] = elev[i] + sl * SEG;
    stepF[i] = fl < 0.5 && ((stairy && sl > 0.16) || sl > 0.3) ? 1 : 0;      // 很陡的土坡也做成階梯（真實步道陡處都有木頭或石頭階梯）
  }
}
function buildProps(){
  const r = mkrng(seed ^ 0x51ed27), lim = total - 18, TT = ['note', 'btree', 'cairn']; let m, o;
  props = [];
  function put(type, mm, side){
    mm = Math.round(mm);
    for (let k = 0; k < props.length; k++) if (Math.abs(props[k].m - mm) < 14) { mm += 16; k = -1; }
    while (sfOf(Math.floor(mm / SEG), 'dip') > 0.2) mm += 4;   // 棧橋、橋、吊橋兩邊是空的：往前挪到過了橋
    if (mm < 25 || mm > lim) return null;
    const p = { type:type, m:mm, side:side, text:'' }; props.push(p); return p;
  }
  for (m = 45 + r() * 60; m < lim; m += 150 + r() * 110) put(TT[Math.floor(r() * 3)], m, r() < 0.5 ? -1 : 1);
  for (m = 160 + r() * 120; m < lim; m += 300 + r() * 150) put('bench', m, r() < 0.5 ? -1 : 1);
  for (m = 420 + r() * 250; m < lim; m += 700 + r() * 300) put('view', m, r() < 0.5 ? -1 : 1);
  const TG = SX.TREASURE_GAP;   // 寶物多久一個：寫在 data.js（好友跟隨分寶物的「每人平均幾件」也照這個算）
  for (m = TG.first + r() * TG.firstVar; m < lim; m += TG.step + r() * TG.stepVar) put('treasure', m, r() < 0.5 ? -1 : 1);
  for (m = 500; m < lim; m += 500) { o = put('sign', m, 1); if (o) { const left = total - m; o.text = left >= 1000 ? '山頂 ' + (left / 1000).toFixed(1) + 'K' : '山頂 ' + Math.round(left / 10) * 10 + 'm'; } }
  // 只有美術圖才有的景物，放在最後（不影響上面固定道具的位置）：小瀑布（中低海拔）。欄杆改成沿路連續畫（railOn）
  if (ART.get('waterfall') && !TH.alpine) for (m = 600 + r() * 400; m < lim; m += 900 + r() * 600) put('fall', m, r() < 0.5 ? -1 : 1);
  props.push({ type:'summit', m:total + TOP.mark, side:1, text:'' });   // 三角點立在山頂平台上、登山客右前方（PXO.summit：平台邊緣往內 0.8 公尺）
  landmarks();
  props.forEach(function(p){ if (p.type === 'bench') for (let i = Math.max(0, Math.floor((p.m - REST.benchClr) / SEG)); i <= Math.min(N, Math.ceil((p.m + 1.5) / SEG)); i++) clrS[i] |= p.side < 0 ? 1 : 2; });   // 長椅前面（鏡頭這邊）那一側清空，坐著的人不會被樹叢擋住
  buildBendProps(); buildWidth(); buildSoft(); buildShade();
  mergeProps();
}
// 路旁地標（只有美術圖才放）：位置照這座山的路線地標（SX.REC 的 waypoints）
// hut：排雲山莊的三層木屋，玉山群峰經過排雲山莊時、向陽山屋也用它；hut369：雪山 369 山莊（黃屋頂長長一層）；hutjm：嘉明湖避難山屋（灰綠色一層小屋）
const LANDMARK = SX.TRAIL.LANDMARK;
// 鐵鍊（只是看得到，走法照舊；2026-12-08 主人同意）：只放在真實路線有鐵鍊的路段，從那個地標一路到山頂。查證（2026-12-08）：
//   玉山主峰：風口（主北叉路）到山頂沿路有鐵鍊和柱子（玉山國家公園管理處維護紀錄）；玉山東峰：最後的岩溝、碎石坡扶著鐵鍊登頂（山友紀錄）。
//   合歡西峰：稜線上查不到固定繩索（拉繩在往華岡下切的路，不在遊戲路線上），不放
// 鐵柱用美術圖 chain_post（沒有圖時程式畫）；兩柱之間垂下來的鍊子是程式畫的。rope_post、rope_bar（拉繩的木樁和繩子）已經轉檔放著：遊戲路線上還沒有查證過的拉繩路段，沒用到
const CHAIN = SX.TRAIL.CHAIN;
const CHAIN_LOOK = { h:1, sag:0.22, gap:2, j:40, w:0.05, pw:0.055, post:'#4a4d54', lit:'#b4b8c0', link:'#4f5259', hi:'#c3c7cf' };   // 柱高、鍊子中間垂多少（公尺）、每幾段一根柱子、幾段以內畫
let chainFrom = null, chainSide = 1;
function chainOn(i){ return chainFrom != null && i * SEG >= chainFrom && endK(i) <= 0; }
function drawChain(i, j, fade, fq){
  const L = CHAIN_LOOK; if (i % L.gap) return;
  const A = fade * farA(j, L.j, 8), side = chainSide; if (A < 0.01) return;
  const pt = (t, up) => { const x = t * L.gap, k = Math.min(Math.floor(x), L.gap - 1), f = x - k, ii = i + k; proj(j + k, f, false); return [gx + side * lerp(railD(ii), railD(ii + 1), f) * gs, gy - (lerp(terrH(ii, side, railD(ii)), terrH(ii + 1, side, railD(ii + 1)), f) + up) * gs, gs]; };
  if (ORB.on && chainOn(i + L.gap)) { for (let q = 0; q < 8; q++) { const P = pt(q / 8, L.h - L.sag * 4 * (q / 8) * (1 - q / 8)), z0 = gZ, Q = pt((q + 1) / 8, L.h - L.sag * 4 * ((q + 1) / 8) * (1 - (q + 1) / 8)); orbLine(P, z0, Q, gZ, L, A); } }
  else if (chainOn(i + L.gap) && j + L.gap <= DRAW - 1) {
    ctx.globalAlpha = A; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (let pass = 0; pass < 2; pass++) {   // 深色的鍊子，上緣一條細的反光
      ctx.strokeStyle = pass ? L.hi : L.link; ctx.beginPath();
      for (let q = 0; q <= 8; q++) { const t = q / 8, P = pt(t, L.h - L.sag * 4 * t * (1 - t)), lw = clamp(P[2] * L.w, 1, 5); if (q) ctx.lineTo(P[0], P[1] - (pass ? lw * 0.3 : 0)); else { ctx.lineWidth = pass ? lw * 0.3 : lw; ctx.moveTo(P[0], P[1] - (pass ? lw * 0.3 : 0)); } }
      ctx.stroke();
    }
  }
  const a = pt(0, 0), pw = Math.max(1, L.pw * a[2]), top = a[1] - (L.h + 0.06) * a[2];
  if (SPR.chainPost) { drawSpr(SPR.chainPost[0], a[0], a[1], a[2], fq, 0.5 * farA(j, 24, 6), A); ctx.globalAlpha = fade; return; }
  ctx.globalAlpha = A; ctx.fillStyle = L.post; ctx.fillRect(a[0] - pw, top, pw * 2, a[1] - top);
  ctx.fillStyle = L.lit; ctx.fillRect(a[0], top, pw * 0.8, a[1] - top);   // 光從右上：柱子朝右那半邊受光
  ctx.globalAlpha = fade;
}
let helmetFrom = null;   // 從這裡（公尺）以後停下來站著的登山客戴頭盔（hiker_helmet 只有一個站姿，走路照舊）
let clrS = new Uint8Array(1);   // 地標前面 2.5×clear 到後面 clear 公尺內（前面的會擋住它，留長一點）、那一邊不種路旁植物（不然山神廟會被箭竹整個擋住）：1＝左邊、2＝右邊
function landmarks(){
  const wp = (M && M.waypoints) || [], at = name => { for (let k = 0; k < wp.length; k++) if (wp[k].name === name) return wp[k].m; return null; };
  clrS = new Uint8Array(N + 1); helmetFrom = null;
  { const C = CHAIN[M.id]; chainFrom = C ? at(C.from) : null; chainSide = C ? C.side : 1; if (chainFrom != null) for (let i = Math.floor(chainFrom / SEG); i <= N; i++) clrS[i] |= chainSide < 0 ? 1 : 2; }   // 有鐵鍊那一側路邊不種植物（不然鍊子整條被擋住）
  const add = (type, m, side, L) => {
    if (!L.surf && sfOf(Math.floor(m / SEG), 'dip') > 0.3) return;   // 棧橋、橋、吊橋兩邊是空的，不放別的地標
    props.push({ type:type, m:m, side:side, text:'' });
    for (let i = Math.max(0, Math.floor((m - L.clear * 2.5) / SEG)); i <= Math.min(N, Math.ceil((m + L.clear) / SEG)); i++) clrS[i] |= side < 0 ? 1 : 2;
  };
  for (const type in LANDMARK) {
    const L = LANDMARK[type]; if (!ART.get(L.art) || (L.peak && M.id !== L.peak)) continue;
    if (L.wp) L.wp.forEach(n => { const m = at(n); if (m != null && m > 0 && m < total) add(type, m, L.side, L); });
    if (L.top) add(type, total + L.top, L.side, L);
    if (L.rail) { const m0 = railFrom(); if (m0 != null) for (let m = m0 + L.off, k = 0; m < total - 30; m += L.every, k++) add(type, m, ctUp(Math.floor(m / SEG)) || 1, L); }   // 放在上坡那一邊（陡降那邊會被高草擋住、掉到坡下看不到）
    if (L.surf) sfRuns.forEach(r => {
      if (r.k !== L.surf) return;
      if (L.gate != null) [r.a - L.gate, r.b + L.gate].forEach(m => add(type, m, 1, L));
      else if (L.ends) [r.a - L.ends, r.b + L.ends].forEach(m => { add(type, m, -1, L); add(type, m, 1, L); });
      else if (L.mid) { add(type, (r.a + r.b) / 2 - 1, -1, L); add(type, (r.a + r.b) / 2 + 1, 1, L); }
      else for (let m = r.a + L.off, k = L.flip || 0; m < r.b - 2; m += L.every, k++) add(type, m, k & 1 ? 1 : -1, L);
    });
    if (L.log != null) runsOf(LOG_RUN).forEach(r => {   // 兩種照同一串位置輪流；剛好落在階梯、特殊路面上就往前挪到平路
      for (let m = r[0] + LOG.off, k = 0; m < Math.min(r[1], total) - 30; m += lerp(LOG.every[0], LOG.every[1], Hh(k, 611)), k++) {
        if ((k & 1) !== L.log) continue;
        let q = Math.floor(m / SEG), n = 0; while (n < LOG.seek && (sAt(q) === 1 || sAt(q + 1) === 1 || sfAt(q) > 0)) { q++; n++; }
        if (n < LOG.seek) props.push({ type:type, m:q * SEG + SEG / 2, side:1, text:'' });
      }
    });
    if (L.ridge) rdRuns.forEach(r => { for (let m = r[0] + L.off, k = 0; m < Math.min(r[1], total) - 10; m += L.every, k++) add(type, m, k & 1 ? 1 : -1, L); });
    if (L.from) { const m0 = at(L.from); if (m0 != null && L.helmet) helmetFrom = m0; if (m0 != null) for (let m = m0, k = 0; m < total - 8; m += L.every, k++) add(type, m, k & 1 ? 1 : -1, L); }
  }
}
// 路上的樹影、陽光光束只在真的有樹的地方（2026-11-24 回報：開闊草原的階梯上也有一條一條樹影）：
// 照畫路旁植物同一套固定亂數，算出每段路旁 SHADE_D 公尺內有沒有種樹（路旁四個位置、植物牆、彎道內側的大樹、貼近鏡頭的樹幹）；
// 太陽在前方，樹影往鏡頭這邊落：前面 SHADE_AHEAD 段內有樹，這段路上才有樹影。treeD：每段附近多像森林（0～1，光束的強弱）。換山時算一次
const SHADE_D = 7, SHADE_AHEAD = 4, SHADE_SPAN = 12;
let treeSh = new Uint8Array(1), treeD = new Float32Array(1);
function treeAt(i){
  if (i < 0 || i > N) return false;
  const wl = wallAt(i), al = TH.alpine, rw = rwAt(i), z0 = i * SEG, treeP = al ? lerp(0.5, 0.06, clamp(z0 / total, 0, 1)) : lerp(TH.bigtree ? 0.55 : 0.42, 0.8, wl), spread = 26 * (1 - 0.6 * wl);
  for (let k = 0; k < 3; k++) {   // 跟 drawWorld 路旁植物同一套亂數（第 4 個位置只有矮灌木）
    if (Hh(i, k * 8 + 1) > 0.62) continue;
    const side = Hh(i, k * 8 + 2) < 0.5 ? -1 : 1, u = Hh(i, k * 8 + 3), xo = rw + 0.5 + u * u * spread;
    if (!cleared(i, side) && xo > rw + 2.8 - wl && Hh(i, k * 8 + 5) < treeP && xo < rw + SHADE_D && ftOk(i)) return true;
  }
  for (let k = 0; k < HEDGE_N; k++) { const h0 = 200 + k * 9; if (Hh(i, h0) <= wl * HEDGE_P && !al && Hh(i, h0 + 2) > 0.5 && Hh(i, h0 + 4) < 0.45 * wl && !cleared(i, Hh(i, h0 + 1) < 0.5 ? -1 : 1)) return true; }
  const B = bendO[i]; if (B && ftOk(i)) for (let k = 0; k < B.length; k++) if (BEND_TREE[B[k].key]) return true;
  if (ctAt(i) > 0.4 && !ctGv(i) && Hh(i, 975) < CT.canP && ftOk(i)) return true;   // 泥土小徑：上坡的樹枝伸到路上方（drawWorld 畫 canopy_branch 的同一個判斷）
  return !al && Hh(i, 230) < TRUNK_P * wl && ftOk(i);
}
function buildShade(){
  const t = new Uint8Array(N + 1); treeSh = new Uint8Array(N + 1); treeD = new Float32Array(N + 1);
  for (let i = 0; i <= N; i++) t[i] = treeAt(i) ? 1 : 0;
  for (let i = 0; i <= N; i++) { let s = 0, d = 0; for (let k = 0; k <= SHADE_AHEAD; k++) s |= i + k <= N ? t[i + k] : 0; for (let k = -SHADE_SPAN; k <= SHADE_SPAN; k++) d += i + k >= 0 && i + k <= N ? t[i + k] : 0; treeSh[i] = s; treeD[i] = Math.min(1, d / SHADE_SPAN); }
}
// 地標、長椅前面那一側（clrS）：路緣的小草叢、蕨類也不長（不然會蓋住坐在長椅上的人、擋住山神廟）
function clrAt(i, side){ return i >= 0 && i <= N && (clrS[i] & (side < 0 ? 1 : 2)) !== 0; }
function cleared(i, side){ return i * SEG > total - TOP.land || (i >= 0 && i <= N && (clrS[i] & (side < 0 ? 1 : 2)) !== 0); }   // 山頂再過去（往下掉的那面）不種東西
function mergeProps(){ AP = props.concat(cairns, EXTRA); AP.sort(function(a, b){ return a.m - b.m; }); }
// 遊戲端放到路上的小東西（game.js 決定放哪、什麼時候拿掉）：twig 樹枝（點了撿起來）、ribbon 長椅上的紅色小緞帶、girl 遠處的紅衣小女孩背影（a 不透明度）、fire 休息時的小營火
// list：[{ type, m, side, a }]；同一份清單再給一次不重做
let EXTRA = [], extraKey = '';
S.extras = function(list){
  const k = list.map(function(o){ return o.type + o.m + (o.side || 1); }).join(',');
  if (k === extraKey) { let ch = false; for (let i = 0; i < list.length; i++) { const a = list[i].a == null ? 1 : list[i].a; if (EXTRA[i] && EXTRA[i].a !== a) { EXTRA[i].a = a; ch = true; } } if (ch) farReset(); return; }   // 只變不透明度（小女孩淡出，約一秒）：不用重排，遠景快取重畫
  extraKey = k; EXTRA = list.map(function(o){ return { type:o.type, m:o.m, side:o.side || 1, text:'', a:o.a == null ? 1 : o.a, ex:true }; }); mergeProps(); farReset();
};
// 彎道內側擋著一棵大樹、一顆長苔的大石頭、一片岩壁或一叢高箭竹：看起來路是為了繞過它才轉彎。
// 大彎再沿著內側多種幾叢灌木：擋住彎過去那一段路，要走到彎裡才慢慢看到前面的路（只靠前後順序和位置，不多畫一層）
const BEND_MIN = 0.17;          // 轉超過這麼多弧度（約 10 度）的彎才放
const BEND_BIG = 0.45;          // 超過這麼多弧度（約 26 度）算大彎：東西更貼著路、再加幾叢灌木擋視線
const BEND_P = [0.8, 0.95];     // 放的機率：一般彎、大彎
const BEND_TREE = { bigtree:1, conifer:1, broad:1 }, BEND_TRUNK = 0.5;   // 樹：樹幹中心離路緣 BEND_TRUNK 公尺（樹冠可以伸到路上方）；其他東西整個放在路緣外
let bendO = [];                 // 每段一個清單（多數是 null）：{ key:SPR 名稱或 'hedge', r:挑哪一張, f:段內位置, side, gap:離路緣幾公尺, sc:大小倍率, solid:石頭／岩壁／箭竹（路會被擠窄） }
// 這座山的彎道可以放哪些東西：照這座山原本路旁植物的比例（高山才有高箭竹，森林才有闊葉樹，多石的山石頭、岩壁多一點）
function bendKinds(){
  const al = TH.alpine, rocky = al || TH.rocks || TH.trail === 'scree', a = [];
  if (TH.bigtree && ART.get('tree_big')) a.push(['bigtree', 3]);
  a.push(['conifer', al ? 3 : 1.5]);
  if (!al) a.push(['broad', 2]);
  a.push(['rock', rocky ? 3 : 1.2]);
  if (rocky && ART.get('rock_wall')) a.push(['rockwall', 1.2]);
  if (al && ART.get('bamboo_tall')) a.push(['bambooT', 2]);
  return mkTab(a);
}
function buildBendProps(){
  bendO = new Array(N + 1);
  const tab = bendKinds(), r = mkrng(seed ^ 0x2b1f3c5d);
  const add = (i, o) => { if (i >= 0 && i <= N && !cleared(i, o.side)) (bendO[i] || (bendO[i] = [])).push(o); };
  for (let n = 0; n < bends.length; n++) {
    const b = bends[n], r1 = r(), r2 = r(), r3 = r(), r4 = r(), r5 = r();   // 每個彎固定用掉 5 個亂數（換美術圖時位置不變）
    const big = b.ang > BEND_BIG;
    if (b.ang < BEND_MIN || r1 > BEND_P[big ? 1 : 0]) continue;
    const i = b.i + Math.round((r2 - 0.4) * 3), side = b.side, key = pick(tab, r3);
    if (key === 'bambooT') for (let q = 0; q < 3; q++) add(i - 1 + q, { key:key, r:Hh(i, 600 + q), f:Hh(i, 603 + q), side:side, gap:0.05 + 0.2 * Hh(i, 606 + q), sc:0.95 + 0.35 * Hh(i, 609 + q), solid:true });   // 一大叢高箭竹
    else add(i, { key:key, r:r4, f:0.5, side:side, gap:big ? 0.08 : 0.3, sc:0.9 + 0.3 * r5, solid:!BEND_TREE[key] });
    if (big) for (let q = 0; q < 3; q++) add(i - 3 + q * 3, { key:'hedge', r:Hh(i, 620 + q), f:Hh(i, 623 + q), side:side, gap:0.05 + 0.25 * Hh(i, 626 + q), sc:1.1 + 0.5 * Hh(i, 629 + q), solid:false });
  }
}
// 路寬跟著地形變：緩坡草地寬一點、貼著石頭、岩壁、樹根、稜線邊緣窄一點；前後來回各推一次慢慢變（不會一格一格跳）。木棧道寬度固定
const WIDE = 1.15, NARROW = 0.84, ROOTW = 0.88, WIDTH_EASE = 0.2;
let rwA = new Float32Array(2);   // 每段近端的路半寬（公尺）：畫路面、階梯、草地、路旁東西都從這裡讀
function rwAt(i){ return rwA[i < 0 ? 0 : i > N + 1 ? N + 1 : i]; }
function rwF(i, f){ return lerp(rwAt(i), rwAt(i + 1), f); }
function buildWidth(){
  const t = new Float32Array(N + 2), wood = TH.trail === 'wood';
  rwA = new Float32Array(N + 2);
  for (let i = 0; i <= N + 1; i++) {
    const q = Math.min(i, N);
    if (wood) { t[i] = lerp(1, CT.w[ctV[i]], ctA[i]); continue; }   // 山腰步道：泥土小徑窄一點、碎石路寬一點
    const sl = (eAt(q + 1) - eAt(q)) / SEG, grassy = TH.grass ? 1 : 1 - 0.6 * wallAt(q);
    let w = sAt(q) === 1 ? 1 : lerp(1, WIDE, clamp((0.14 - sl) / 0.08, 0, 1) * grassy);
    if (edgeK[q] > 0.3) w = Math.min(w, lerp(1, NARROW + 0.04, clamp((edgeK[q] - 0.3) * 2, 0, 1)));
    if (TH.trail === 'dirt' && Hh(q, 80) < 0.14) w = Math.min(w, ROOTW);   // 有樹根橫過的那段（root 畫的位置）
    w = lerp(w, CT.w[ctV[i]], ctA[i]);
    w = lerp(w, Math.min(w, NARROW), tnA[i] || 0);   // 箭竹隧道：路窄一點
    w *= lerp(1, TOP.wide, clamp((q * SEG - total + 4) / 4, 0, 1));   // 山頂平台
    t[i] = w;
  }
  for (let i = 0; i <= N; i++) { const L = bendO[i]; if (L) for (let k = 0; k < L.length; k++) if (L[k].solid) for (let d = -3; d <= 3; d++) if (i + d >= 0 && i + d <= N + 1) t[i + d] = Math.min(t[i + d], NARROW); }
  let v = t[0];
  for (let i = 0; i <= N + 1; i++) { v += (t[i] - v) * WIDTH_EASE; rwA[i] = v; }
  v = rwA[N + 1];
  for (let i = N + 1; i >= 0; i--) { v += (rwA[i] - v) * WIDTH_EASE; rwA[i] = RW * v; }
  buildSqueeze(wood);
}
// 有些段的草皮只從一邊長進路面（左邊或右邊吃進來一截），路變窄、而且偏一邊：
// 每座山固定（用這座山的亂數），一段長 SQ_LEN 段、頭尾各 SQ_RAMP 段慢慢長進來又退回去；木棧道、有欄杆的路段、山頂過後不吃
// 只存成「路中心往旁邊挪多少」coA ＋ 原本的半寬 rwA 縮多少（兩邊各自的路緣 = 中心 ± 半寬），畫的東西照舊只讀 rwAt／coAt
const SQ_P = 0.55, SQ_GAP = [12, 34], SQ_LEN = [7, 16], SQ_RAMP = 5, SQ_E = [0.26, 0.48], SQ_MIN = 0.62;   // 出現機率、兩段之間隔幾段、長幾段、頭尾漸變幾段、吃進來幾公尺、半寬最少剩標準的幾成
const SQ_HERO = 0.5;   // 路中心挪動時，登山客在畫面上跟著挪幾成（其餘由鏡頭跟過去）：只要看得出微微讓開，不要整個人左右晃
let coA = new Float32Array(2);   // 每段近端路中心往右挪幾公尺（負的往左）：草皮從左邊長進來，路就往右偏
function coAt(i){ return coA[i < 0 ? 0 : i > N + 1 ? N + 1 : i]; }
function coF(i, f){ return lerp(coAt(i), coAt(i + 1), f); }
function buildSqueeze(wood){
  const eL = new Float32Array(N + 2), eR = new Float32Array(N + 2), r = mkrng(seed ^ 0x51de0a77);
  coA = new Float32Array(N + 2);
  for (let i = 6; i <= N; ) {
    const r1 = r(), r2 = r(), r3 = r(), r4 = r(), r5 = r();   // 每段固定用掉 5 個亂數（改機率、長度時其他段的位置不會全部洗牌）
    const len = Math.round(lerp(SQ_LEN[0], SQ_LEN[1], r2)), e = lerp(SQ_E[0], SQ_E[1], r4), E = r3 < 0.5 ? eL : eR;
    if (r1 < SQ_P && !wood) for (let q = -SQ_RAMP; q <= len + SQ_RAMP; q++) {
      const k = i + q; if (k < 0 || k > N + 1) continue;
      const u = q < 0 ? ease01((q + SQ_RAMP) / SQ_RAMP) : q > len ? ease01((len + SQ_RAMP - q) / SQ_RAMP) : 1;
      E[k] = Math.max(E[k], e * u * (railOn(Math.min(k, N)) || endK(k) > 0 ? 0 : 1));
    }
    i += len + 2 * SQ_RAMP + Math.round(lerp(SQ_GAP[0], SQ_GAP[1], r5));
  }
  // 有欄杆、山頂那幾段是 0：前後來回各推一次，接到 0 的地方也是慢慢退回去（不會一段突然跳回原寬）
  for (const E of [eL, eR]) { let v = 0; for (let i = 0; i <= N + 1; i++) { v += (E[i] - v) * 0.35; E[i] = Math.min(E[i], v * 1.6); } v = 0; for (let i = N + 1; i >= 0; i--) { v += (E[i] - v) * 0.35; E[i] = Math.min(E[i], v * 1.6); } }
  for (let i = 0; i <= N + 1; i++) {
    let a = eL[i], b = eR[i]; const room = rwA[i] - RW * SQ_MIN;   // 已經很窄的地方（貼著石頭、稜線邊）少吃一點
    if (a + b > 0 && (a + b) / 2 > room) { const k = Math.max(0, room) * 2 / (a + b); a *= k; b *= k; }
    rwA[i] -= (a + b) / 2; coA[i] = (a - b) / 2;
  }
}

// ═════════ 色盤、地面色表、背景圖塊 ═════════
function buildPalettes(){
  const sky = TH.sky || ['#9fd3ee', '#fbe7c6'];
  PAL = {
    day:    { skyT:rgb(sky[0]), skyB:rgb(sky[1]), grade:[255,255,255], sun:[0.80,0.11], sunCol:[255,246,216], rays:0.42, cloudL:'#ffffff', cloudS:'#c4d4e8', tint:'#ffffff', tk:0 },
    sunset: { skyT:rgb('#6f7fc0'), skyB:rgb('#ffc98a'), grade:[255,222,190], sun:[0.72,0.295], sunCol:[255,214,130], rays:0.55, cloudL:'#ffe2bc', cloudS:'#d294a4', tint:'#8a5f92', tk:0.42 },
    dawn:   { skyT:rgb('#8fa9de'), skyB:rgb('#ffdccc'), grade:[246,226,230], sun:[0.76,0.30], sunCol:[255,240,210], rays:0.4,  cloudL:'#fff2ec', cloudS:'#c9b6d8', tint:'#8f93c4', tk:0.32 },
    dusk:   { skyT:rgb('#565a9a'), skyB:rgb('#f59a68'), grade:[236,190,160], sun:[0.70,0.32], sunCol:[255,160,96],  rays:0.38, cloudL:'#f9c0a0', cloudS:'#8f6ea0', tint:'#5d4c86', tk:0.5 },
    night:  { skyT:rgb('#27306a'), skyB:rgb('#5868a8'), grade:[96,112,170],  sun:[0.78,0.13], sunCol:[244,240,216], rays:0,    cloudL:'#d4dcf6', cloudS:'#8690c4', tint:'#3d4a84', tk:0.45 }
  };
  for (const k in PAL) PAL[k].valley = mixs(PAL[k].cloudS, mix(TH.mid || '#5a8a5f', PAL[k].tint, PAL[k].tk), 0.3);
}
function wxMix(t, r, g, b){ cSkyT[0] = lerp(cSkyT[0], r, t); cSkyT[1] = lerp(cSkyT[1], g, t); cSkyT[2] = lerp(cSkyT[2], b, t); t *= 0.8; cSkyB[0] = lerp(cSkyB[0], r + 18, t); cSkyB[1] = lerp(cSkyB[1], g + 18, t); cSkyB[2] = lerp(cSkyB[2], b + 18, t); }
function updPalette(wx, frac, dt){
  const tm = wx.time, kind = wx.kind; let a, b, k, i;
  if (!PAL[tm] || tm === 'day') {            // 白天：隨爬升比例從午後晴空漸變到雲海夕照
    a = 'day'; b = 'sunset'; k = clamp(frac, 0, 1); if (TH.sunset) k = 0.35 + 0.65 * k;
    k = k * k * (3 - 2 * k); if (k < 0.02) { k = 0; b = 'day'; }
  } else { a = b = tm; k = 0; }
  palA = a; palB = b; palK = k;
  const A = PAL[a], B = PAL[b];
  for (i = 0; i < 3; i++) { cSkyT[i] = lerp(A.skyT[i], B.skyT[i], k); cSkyB[i] = lerp(A.skyB[i], B.skyB[i], k); cGrade[i] = lerp(A.grade[i], B.grade[i], k); cSunCol[i] = lerp(A.sunCol[i], B.sunCol[i], k); }
  cSun[0] = lerp(A.sun[0], B.sun[0], k); cSun[1] = lerp(A.sun[1], B.sun[1], k);
  raysA = lerp(A.rays, B.rays, k); sunVis = 1; fogD = 300;
  isNight = a === 'night'; isRain = kind === 'rain'; isFog = kind === 'fog'; isCloudy = kind === 'cloudy'; isSnow = kind === 'snow';
  if (isCloudy) { wxMix(0.5, 176, 184, 196); cGrade[0] *= 0.86; cGrade[1] *= 0.88; cGrade[2] *= 0.92; raysA *= 0.25; sunVis = 0.45; fogD = 240; }
  else if (isRain) { wxMix(0.75, 138, 148, 164); cGrade[0] *= 0.7; cGrade[1] *= 0.74; cGrade[2] *= 0.82; raysA = 0; sunVis = 0; fogD = 170; }
  else if (isFog) { wxMix(0.6, 222, 228, 230); cGrade[0] *= 0.95; cGrade[1] *= 0.96; cGrade[2] *= 0.97; raysA *= 0.5; sunVis = 0.5; fogD = 80; }
  else if (isSnow) { wxMix(0.7, 204, 213, 228); cGrade[0] *= 0.9; cGrade[1] *= 0.93; cGrade[2] *= 0.99; raysA = 0; sunVis = 0.2; fogD = 150; }   // 下雪：灰白偏藍的天空、遠處朦朧
  fogD0 = fogD * 0.12;
  const sAmt = Math.max(TH.snow ? clamp((frac - 0.4) / 0.35, 0, 1) * (isRain ? 0.3 : 1) * ((tm === 'night' || tm === 'dawn') ? 1 : 0.85) : 0,
    isSnow ? clamp((frac - 0.2) / 0.2, 0, 1) : 0);   // 高山本來就有殘雪；正在下雪時整片蓋滿
  const ease = lutKey < 0 ? 1 : Math.min(1, (dt || 0) * 0.5);   // 天氣變了：雪慢慢積起來、慢慢融掉（剛進山直接到位）
  snowAmt += (sAmt - snowAmt) * ease; snowCapA = clamp((snowAmt - SNOWCAP.from) / (SNOWCAP.to - SNOWCAP.from), 0, 1); snowFall = isRain ? 0 : isSnow ? snowFall + (1 - snowFall) * ease : snowFall * (1 - Math.min(1, (dt || 0) * SNOWCAP.stop));   // 天上飄的雪只有下雪天才有（雨天一定沒有）；地上的積雪（snowAmt）照季節、高度
  const key = Math.round(snowAmt * 8) + (isRain ? 100 : 0), hz = hazeUpd();   // 下雨：地面濕了（色表另做一份）
  if (key !== lutKey || hz) { lutKey = key; buildLUT((key % 100) / 8, isRain); }
}
// 地面色表：種類(7) × 明暗(3) × 霧階(FOGN)，只在積雪量改變時重建
// 下雨天地面濕了（2026-11-24 回報雨天看起來很乾）：路面、土往深色拉 WET.road、草地往深綠拉 WET.grass（色表多做一份，下雨才換，不是每格多畫一層）
const WET = { road:0.22, grass:0.12, roadCol:'#4a3e34', grassCol:'#2c4430', puddle:0.38 };
function buildLUT(sn, wet){
  const th = TH, tr = th.trail || 'dirt', near0 = th.near || '#86c06a', mid = th.mid || '#5a8a5f', near = wet ? mix(near0, WET.grassCol, WET.grass) : near0;
  const road0 = tr === 'stairs' ? '#d2c6ae' : tr === 'wood' ? '#c2925e' : tr === 'scree' ? '#bdb5a8' : '#cfad7c', road = wet ? mix(road0, WET.roadCol, WET.road) : road0, wt = c => wet ? mix(c, WET.roadCol, WET.road) : rgb(c);
  const base = [
    mix(near, '#f2f6fa', sn * 0.88), mix(mix(near, mid, 0.22), '#e6eef6', sn * 0.88),             // 0,1 草地
    mix(road, '#eef2f6', sn * 0.5), mix(mix(road, INK, 0.07), '#eef2f6', sn * 0.5),                // 2,3 路面
    mix(road, INK, 0.5),                                                                         // 4 路緣／墨色
    (tr === 'dirt' || tr === 'scree') ? rgb('#8f6644') : mix(road, INK, 0.34),                     // 5 階梯立面
    mix(mid, '#22382f', 0.45),                                                                   // 6 稜線邊坡
    mix(tr === 'scree' ? '#968b80' : tr === 'stairs' ? '#86725c' : '#8a6446', '#eef2f6', sn * 0.6), // 7 路肩土坎的切面
    mix('#c8c0b2', '#eef2f6', sn * 0.5),                                                         // 8 路上的石頭
    mix('#b58658', '#eef2f6', sn * 0.4), mix('#7a5238', '#c8d2de', sn * 0.4),                      // 9,10 欄杆木頭（受光／背光）
    mix(texAvg('ground_riser_stone') || mix(road, INK, 0.34), '#2c2a30', 0.3),                    // 11 石階埋進土裡露出來的石頭側面（立面石塊的平均色、背光）
    mix('#4a3e26', '#2f4424', 0.45),                                                             // 12 石階邊的土（深褐綠）
    mix(mix(mix(near, texAvg('ground_grass') || near, GRASS_A * TEX_A), '#d8c690', 0.45), '#eef2f6', sn * 0.88),   // 13 路緣外面被踩過的草（草色往淺的土黃綠拉）
    mix(mix(tr === 'scree' ? '#968b80' : tr === 'stairs' ? '#86725c' : '#8a6446', '#4a3e26', 0.5), '#eef2f6', sn * 0.6),   // 14 一般路面路緣的土（土坎的土色往深褐綠拉一半）
    mix(wt((th.contour && texAvg('ground_dirt_leaf')) || '#a07c55'), '#eef2f6', sn * 0.5), mix(wt((th.contour && texAvg('ground_gravel')) || '#bcb8b0'), '#eef2f6', sn * 0.5),   // 15,16 山腰步道的路面（泥土小徑、碎石路；CT.lut）；沒有山腰步道的山不去解開那幾張圖
    mix((th.contour && texAvg('rock_wall_slope')) || '#b8b4aa', '#eef2f6', sn * 0.6),   // 17 碎石路上坡的石壁
    mix('#8a6446', '#eef2f6', sn * 0.6)   // 18 山腰步道的土坎、路緣的土（石階、木棧道的山也是泥土色）
  ];
  LUT.length = 0;
  for (let k = 0; k < base.length; k++) for (let lv = 0; lv < 3; lv++) {
    const c = tone(base[k], lv);
    for (let f = 0; f < FOGN; f++) LUT.push(css(mix(c, hazeRgb, f / (FOGN - 1))));
  }
  // 草地坡面的連續明暗（-GRS_L～GRS_L 共 2×GRS_L+1 階 × 霧階；以前只有 -10～10、每階一跳 14%，相鄰兩段坡面差一階就看得到一條橫的明暗分界）：背光往暗色、向陽往暖色，越陡越深；底色直接用這個顏色，不用另外蓋一層
  GRS.length = 0;
  const g0 = tone(base[0], 0), g1 = tone(base[0], 1), g2 = tone(base[0], 2); GRS_RAW[0] = g0; GRS_RAW[1] = g1; GRS_RAW[2] = g2; GRB.clear();
  for (let f = 0; f < FOGN; f++) for (let q = -GRS_L; q <= GRS_L; q++) GRS.push(css(mix(q < 0 ? mix(g1, g0, Math.min(1, -q / GRS_L * 1.4)) : mix(g1, g2, Math.min(1, q / GRS_L * 1.4)), hazeRgb, f / (FOGN - 1))));
}
const GRS = [], GRS_L = 20;
// 草地第 fi 階霧、明暗 c（-GRS_L～GRS_L）的底色；grsC：坡面明暗（-1～1）換成第幾階
function grs(fi, c){ return GRS[fi * (GRS_L * 2 + 1) + clamp(c, -GRS_L, GRS_L) + GRS_L]; }
function grsC(v){ return Math.round(v * GRS_L); }
// 草地貼圖這一段畫多濃（0～1）：路緣那條線在畫面上 h 像素，低於 TEX_MINPX 不畫、兩倍以上全畫。texSide 和底色（grb）都用這一個
function texF(h){ return clamp((h - TEX_MINPX) / TEX_MINPX, 0, 1); }
// 遠處貼圖淡掉的坡面底色：把「少掉的那幾成貼圖」的平均色、和沒蓋上去的坡面陰影（shcBand）直接混進底色，
// 看起來跟旁邊貼好貼圖、蓋好陰影的那段一樣深（2026-11-24 掃描抓到：地平線附近有貼圖和沒貼圖的兩段中間一條亮的細線，三叉山、合歡西峰、太平山…）
// fi 霧階、c 明暗階（grsC）、q 要併進來的陰影（shcQ，0＝不併）、m 少掉幾成貼圖（0～1）；結果記起來，不每格產生新字串
const GRS_RAW = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], GRB = new Map(), GRB_M = 8;
function grb(fi, c, q, m){
  const mq = Math.round(m * GRB_M), key = ((fi * (GRS_L * 2 + 1) + c + GRS_L) * 81 + q + 40) * (GRB_M + 1) + mq;
  let v = GRB.get(key); if (v) return v;
  const f = fi / (FOGN - 1), cc = clamp(c, -GRS_L, GRS_L), ga = texAvg('ground_grass');
  let col = cc < 0 ? mix(GRS_RAW[1], GRS_RAW[0], Math.min(1, -cc / GRS_L * 1.4)) : mix(GRS_RAW[1], GRS_RAW[2], Math.min(1, cc / GRS_L * 1.4));
  col = mix(col, hazeRgb, f);
  if (ga && mq) col = mix(col, ga, GRASS_A * TEX_A * (1 - f) * mq / GRB_M);
  if (q) col = mix(col, q < 0 ? [34, 40, 80] : [255, 236, 186], Math.abs(q) / 40 * (q < 0 ? 0.42 : 0.34) * (1 - f * 0.8));
  v = css(col); GRB.set(key, v); return v;
}
// 明暗三階：0 背光（偏藍紫）、1 原色、2 向陽（暖黃）。地面色表和草叢貼圖共用，草才會跟地面同色
function tone(c, lv){ return lv === 0 ? mix(c, '#2c3560', 0.27) : lv === 2 ? mix(c, '#fff0b4', 0.2) : rgb(c); }
function addPoly(L, pts, ox){ L.moveTo(pts[0] + ox, pts[1]); for (let i = 2; i < pts.length; i += 2) L.lineTo(pts[i] + ox, pts[i + 1]); L.closePath(); }
// 遠山圖塊（左右無縫）：右坡受光、左坡陰影、墨線稜線、山腳霧氣
function ridgeTile(k, P){
  const TS = 1.25, hT = [150, 130, 115][k], c = mk(TWL * TS, hT * TS), g = c.getContext('2d'), r = mkrng(seed + k * 7919 + 13), th = TH;
  g.scale(TS, TS); g.lineJoin = 'round';
  let base = k === 0 ? rgb(th.far || '#8fb3a8') : k === 1 ? mix(th.far || '#8fb3a8', th.mid || '#5a8a5f', 0.55) : mix(th.mid || '#5a8a5f', '#2f5a48', 0.3);
  base = mix(base, P.tint, P.tk);
  const hz = mix(P.skyB, P.cloudL, 0.5), bh = mix(base, hz, [0.45, 0.25, 0.08][k]);
  const lt = mixs(bh, '#fff2c4', 0.22), sh = mixs(bh, '#3a3868', 0.26);
  const n = TWL / 4, hs = new Float32Array(n + 1), ph = [], amp = [[34,22,14,9,5],[26,20,13,8,5],[20,16,12,8,5]][k], fr = [2,3,5,8,13];
  let i, mn = 1e9, mx = -1e9;
  for (i = 0; i < 5; i++) ph.push(r() * TAU, r() * Math.PI);
  for (i = 0; i <= n; i++) { const x = i / n; let v = 0; for (let q = 0; q < 5; q++) v += amp[q] * 0.45 * Math.sin(x * TAU * fr[q] + ph[q * 2]) + amp[q] * 0.75 * (1 - Math.abs(Math.sin(x * Math.PI * fr[q] + ph[q * 2 + 1]))); hs[i] = v; if (v < mn) mn = v; if (v > mx) mx = v; }
  for (i = 0; i <= n; i++) hs[i] = lerp(hT * 0.74, 8, (hs[i] - mn) / (mx - mn));
  hs[n] = hs[0];
  const R = new Path2D(); R.moveTo(0, hT); for (i = 0; i <= n; i++) R.lineTo(i * 4, hs[i]); R.lineTo(TWL, hT); R.closePath();
  g.fillStyle = sh; g.fill(R);
  const L = new Path2D();
  for (i = 0; i < n; i++) {
    if (!(hs[i] < hs[(i - 1 + n) % n] && hs[i] <= hs[i + 1])) continue;       // 只處理山峰
    let j = i; const pts = [i * 4, hs[i]];
    while (j - i < n && hs[(j + 1) % n] > hs[j % n]) { j++; pts.push(j * 4, hs[j % n]); }
    if (hs[j % n] - hs[i] < 5) continue;
    pts.push(j * 4 - 2, hT);
    let sx = i * 4, sy = hs[i], q = 0; const sp = [];
    while (sy < hT) { sy += 9 + r() * 8; sx += (q % 2 ? 7 : -9) - 2 + r() * 3; q++; sp.push(sx, sy); }
    for (let q2 = sp.length - 2; q2 >= 0; q2 -= 2) pts.push(sp[q2], sp[q2 + 1]);
    addPoly(L, pts, 0); addPoly(L, pts, -TWL);
  }
  g.save(); g.clip(R); g.fillStyle = lt; g.fill(L);
  if (th.snow && k < 2) {                    // 高山雪線
    const Z = new Path2D(), sl = hT * 0.36;
    Z.moveTo(0, 0); Z.lineTo(TWL, 0); for (let x = TWL; x >= 0; x -= 12) Z.lineTo(x, sl + ((x / 12) % 2 ? 6 : -4)); Z.closePath();
    g.clip(Z); g.fillStyle = mixs('#b4c4e0', hz, 0.2); g.fillRect(0, 0, TWL, hT); g.fillStyle = mixs('#fbfdff', hz, 0.1); g.fill(L);
  }
  g.restore();
  g.beginPath(); g.moveTo(0, hs[0]); for (i = 1; i <= n; i++) g.lineTo(i * 4, hs[i]);
  g.strokeStyle = css(mix(INK, hz, [0.55, 0.35, 0.15][k])); g.lineWidth = [1, 1.3, 1.6][k]; g.stroke();
  const gr = g.createLinearGradient(0, hT * 0.45, 0, hT); gr.addColorStop(0, rgba(hz, 0)); gr.addColorStop(1, rgba(hz, [0.95, 0.9, 0.75][k]));
  g.globalCompositeOperation = 'source-atop'; g.fillStyle = gr; g.fillRect(0, 0, TWL, hT);
  return c;
}
// 雲海圖塊：一球一球的雲頂，上亮下暗
function cloudTile(k, P){
  const TS = 1.25, hT = k ? 120 : 84, c = mk(TWL * TS, hT * TS), g = c.getContext('2d'), r = mkrng(seed + k * 104729 + 77), sc = k ? 1 : 0.62;
  g.scale(TS, TS);
  const line = rgba(mix(INK, P.cloudS, 0.6), 0.5), OX = [0, -TWL, TWL];
  let fy = 0;   // 最後一排雲的中線（下緣從這裡開始淡出）
  for (let row = 0; row < 3; row++) {
    const by = (28 + row * 20) * sc + (k ? 4 : 2), lit = mixs(P.cloudL, P.cloudS, 0.22 * (2 - row)), sh = mixs(P.cloudS, P.cloudL, 0.15 * row), puffs = [];
    let x = r() * 30;
    while (x < TWL) { const rad = (15 + r() * 17) * sc * (1 + row * 0.12); puffs.push(x, by - rad * 0.25 + (r() - 0.5) * 8 * sc, rad); x += rad * (1.05 + r() * 0.5); }
    for (let pass = 0; pass < 2; pass++) for (let i = 0; i < puffs.length; i += 3) for (let o = 0; o < 3; o++) {
      const px = puffs[i] + OX[o], py = puffs[i + 1], rad = puffs[i + 2];
      if (px + rad < 0 || px - rad > TWL) continue;
      if (pass === 0) { dot(g, px, py, rad, sh); g.beginPath(); g.arc(px, py, rad, Math.PI * 1.08, Math.PI * 1.92); g.strokeStyle = line; g.lineWidth = 1; g.stroke(); }
      else dot(g, px + rad * 0.16, py - rad * 0.14, rad * 0.84, lit);
    }
    fy = by;
    if (row === 2) break;   // 最後一排底下不再填整片：保留一球一球圓圓的雲底（填色的上緣是一條直線，會把雲的下半部切掉）
    const gr = g.createLinearGradient(0, by + 8 * sc, 0, hT); gr.addColorStop(0, mixs(lit, sh, 0.45)); gr.addColorStop(1, sh);
    g.fillStyle = gr; g.fillRect(0, by + 8 * sc, TWL, hT);   // 前兩排底下的填色會被下一排的雲球蓋住
  }
  // 2026-11-23 玩家回報雲的下半部被切掉：以前最後一排雲底下也整片填色到圖的下緣（當雲海時被山和地面蓋住），
  // 陰天的高空雲、霧帶是整張露出來的，填色的上緣就是一條橫切過雲球的直線。現在最後一排留著圓的雲底，再從那排的中線往下慢慢淡到全透明
  const fg = g.createLinearGradient(0, fy, 0, hT);
  easeStops(fg, 0, 1); g.globalCompositeOperation = 'destination-out'; g.fillStyle = fg; g.fillRect(0, fy, TWL, hT - fy);
  return c;
}
function freeTiles(T){ if (T) T.r.concat(T.c).forEach(free); }
function getTiles(key){
  let T = tileSets[key]; if (T) return T;
  const ks = Object.keys(tileSets);
  if (ks.length >= 3) for (let i = 0; i < ks.length; i++) if (ks[i] !== palA && ks[i] !== palB) { freeTiles(tileSets[ks[i]]); delete tileSets[ks[i]]; }
  const P = PAL[key];
  T = tileSets[key] = { r:[ridgeTile(0, P), ridgeTile(1, P), ridgeTile(2, P)], c:[cloudTile(0, P), cloudTile(1, P)] };
  return T;
}
function tile(img, off, y, h, a){
  if (a <= 0.01) return;
  const w = TWL * U; off -= orbTurn(w); let x = -(((off % w) + w) % w);
  ctx.globalAlpha = a; for (; x < W; x += w) ctx.drawImage(img, x, y, w + 1, h); ctx.globalAlpha = 1;
}
function layer(TA, TB, grp, idx, off, y, h){ tile(TA[grp][idx], off, y, h, 1); if (TB) tile(TB[grp][idx], off, y, h, palK); }
// 遠景美術圖：依時段挑一張；轉彎時跟著視差平移。左右接續用 skyTile 預先做好的「頭尾交疊淡換」那一張，一張接一張看不出縫
const SKY_ART = { day:'sky_day', sunset:'sky_sunset', dusk:'sky_sunset', dawn:'sky_dawn', night:'sky_night' };
function skyArt(key){ const e = ART.get(SKY_ART[key]); return e && e.frames.length ? e : null; }
// 遠景分三層視差：天空＋最遠的山、中間的山、近的山＋雲海，轉彎時越近的層移得越快，爬得越高近的層越往下沉
// 每層是天空圖的一條（上緣羽化），層與層之間蓋一條很淡的霧，錯開的山稜線才不會疊成兩條
// [圖高從幾成、到幾成、上緣羽化幾成, 轉彎平移比例, 爬到山頂時往下沉幾像素]
// 2026-11-23 玩家回報天空圖跟圖之間的縫很明顯。以前左右用鏡射接（接縫兩邊對稱，山稜線折成 V 字）、上下羽化只有一成又蓋一條直的霧帶（一條橫線）
const PLX = [[0, 0.56, 0, 0.16, 0], [0.27, 0.76, 0.2, 0.36, 10], [0.46, 1, 0.2, 0.62, 26]];
const SKY_OV = 0.3;       // 左右接縫：圖的最後這幾成跟開頭交疊淡換（淡換寬度越寬越看不出來，但重疊的山會有一點點雙重）
let PLXC = {};            // 這座山用的各層圖（依時段），換山時釋放
let MIST = null;          // 霧（上下淡、中間濃，用這座山的霧色），換山時重做
// 平滑的 0→1（頭尾斜率是 0）：羽化、淡換都用它，才不會在淡換開始和結束的地方看到一條折線
function ease01(x){ x = clamp(x, 0, 1); return x * x * (3 - 2 * x); }
function easeStops(gr, a0, a1){ for (let q = 0; q <= 8; q++) gr.addColorStop(q / 8, 'rgba(0,0,0,' + lerp(a0, a1, ease01(q / 8)).toFixed(3) + ')'); }
// 一層：從天空圖切出 [p0, p1] 那一條，做成左右頭尾接得起來的一張（寬度少了 SKY_OV）：
// 開頭那 SKY_OV 寬蓋上圖尾那一截（左邊完全是圖尾、往右慢慢換回開頭），所以這張的最後一欄後面接開頭第一欄，顏色、山稜線都是連續的
function skyTile(e, p){
  const f = e.frames[0], h = Math.round(f.h * (p[1] - p[0])), ov = Math.round(f.w * SKY_OV), tw = f.w - ov, sy = f.y + f.h * p[0];
  const d = mk(tw, h), g = d.getContext('2d'), t = mk(ov, h), tg = t.getContext('2d');
  g.drawImage(e.img, f.x, sy, tw, h, 0, 0, tw, h);
  tg.drawImage(e.img, f.x + tw, sy, ov, h, 0, 0, ov, h);
  let gr = tg.createLinearGradient(0, 0, ov, 0); easeStops(gr, 1, 0);
  tg.globalCompositeOperation = 'destination-in'; tg.fillStyle = gr; tg.fillRect(0, 0, ov, h);
  g.drawImage(t, 0, 0); free(t);
  if (p[2] > 0) {   // 上緣羽化（平滑曲線，不是直線漸層：開始和結束的地方不會有一條折線）
    const fh = f.h * p[2]; gr = g.createLinearGradient(0, 0, 0, fh); easeStops(gr, 1, 0);
    g.globalCompositeOperation = 'destination-out'; g.fillStyle = gr; g.fillRect(0, 0, tw, fh);
  }
  return d;
}
function plxLayers(key, e){
  let L = PLXC[key]; if (L) return L;
  const ks = Object.keys(PLXC);
  if (ks.length >= 3) for (const k of ks) if (k !== palA && k !== palB) { PLXC[k].forEach(l => free(l.c)); delete PLXC[k]; }
  L = PLXC[key] = PLX.map(function(p){ return { c:skyTile(e, p), p:p }; });
  return L;
}
function freePlx(){ for (const k in PLXC) PLXC[k].forEach(l => free(l.c)); PLXC = {}; free(MIST); MIST = null; }
function mist(){
  if (MIST) return MIST;
  const c = MIST = mk(4, 64), g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 64);
  for (let q = 0; q <= 8; q++) gr.addColorStop(q / 8, rgba(hazeRgb, 0.3 * Math.sin(Math.PI * q / 8) ** 2));   // 中間最濃 0.3、上下很長的尾巴（以前 0.55、三角形的濃淡，看得出一條橫帶）
  g.fillStyle = gr; g.fillRect(0, 0, 4, 64);
  return c;
}
// 遠景第 n 層跟著坡度上下挪幾像素（上坡往下沉、下坡浮上來；地平線和路不動）：每格直接挪位置畫，不重做任何快取
const SKY_DN = 150;   // 天空圖畫到地平線下幾像素
function skyBot(){ return SKY_DN - Math.max.apply(null, LOOK.climb.farPx); }   // 天空圖下緣最高會在地平線下幾像素（下坡時遠景往上浮）
function plxDy(n){ return LOOK.climb.farPx[n] * hero.gr * U; }
function drawSkyArt(e, key, hd, a, frac, only){
  if (a <= 0.01) return;
  const f = e.frames[0], h = HOR + SKY_DN * U, sx = Math.max(W * 1.05, h * f.w / f.h) / f.w, L = plxLayers(key, e), M = mist();   // sx：原圖每像素畫多寬
  ctx.globalAlpha = a;
  for (let n = 0; n < L.length; n++) {
    if (only != null && n !== only) continue;
    const p = L[n].p, c = L[n].c, w = c.width * sx, dy = plxDy(n), y0 = h * p[0] + p[4] * U * frac + (n ? dy : 0), lh = h * (p[1] - p[0]) + (n ? 0 : dy), off = hd * p[3] - orbTurn(w);   // 最上層（天空）頂端不動，只把下緣的遠山拉下來一點
    if (n) ctx.drawImage(M, 0, 0, 4, 64, 0, y0 - 10 * U, W, h * p[2] + 30 * U);   // 很淡的霧蓋在上一層的接縫上
    // 一張接一張（同方向，不鏡射）：頭尾已經淡換好。左右邊對齊到螢幕像素、剛好相接不重疊：
    // 以前每張多畫 1 像素重疊，上緣羽化半透明的地方重疊那一欄被畫兩次，接縫就是一條深色細線
    for (let x = -(((off % w) + w) % w); x < W; x += w) { const xa = Math.round(x * DPR) / DPR, xb = Math.round((x + w) * DPR) / DPR; ctx.drawImage(c, 0, 0, c.width, c.height, xa, y0, xb - xa, lh); }
  }
  ctx.globalAlpha = 1;
}
// 山腰步道陡降那一邊看得到地平線底下很遠的地方（平常都被地面蓋住）：天空圖畫到地平線下 150 像素就結束，底下是一整片山谷底色，
// 中間一條筆直的橫線（2026-11-24 截圖）。天空圖下緣往下淡進霧色、再下面整片霧：像山谷裡的雲霧，不是破洞。霧色換了才重做（4×64）
// 每座山都畫（平常被地面蓋住）：真實地形有下坡，哪一座山都可能看到地平線底下（2026-12-23 巡檢：頭鷹山、光頭山、東郡大山、內嶺爾山）
const VMIST = { a:90 };   // 地平線下幾像素開始變霧；到天空圖下緣（skyBot）全是霧：坡度讓遠景往上浮的時候下緣也不會露出來
let vmC = null;
function valleyMist(){
  if (!vmC || vmC.hk !== hazeCss) {
    free(vmC); vmC = mk(4, 64); const g = vmC.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 64);
    for (let q = 0; q <= 8; q++) gr.addColorStop(q / 8, rgba(hazeRgb, ease01(q / 8).toFixed(3)));
    g.fillStyle = gr; g.fillRect(0, 0, 4, 64); vmC.hk = hazeCss;
  }
  ctx.globalAlpha = 1; ctx.drawImage(vmC, 0, 0, 4, 64, 0, HOR + VMIST.a * U, W, (skyBot() - VMIST.a) * U + 1);
  ctx.fillStyle = hazeCss; ctx.fillRect(0, HOR + skyBot() * U, W, H);
}
function drawBG(t, dist){
  if (ORB.on && !ORB.bg) { orbBG(t, dist); return; }
  const SA = skyArt(palA);
  if (SA) {
    const SB = palB !== palA ? skyArt(palB) : null, hd = headAt(dist) * F, fr = clamp(dist / total, 0, 1);
    ctx.fillStyle = PAL[palA].valley; ctx.fillRect(0, 0, W, H);
    if (ORB.on && SB) for (let n = 0; n < PLX.length; n++) { drawSkyArt(SA, palA, hd, 1, fr, n); drawSkyArt(SB, palB, hd, palK, fr, n); }
    else { drawSkyArt(SA, palA, hd, 1, fr); if (SB) drawSkyArt(SB, palB, hd, palK, fr); }
    valleyMist();
    if (isNight) drawStars(t);
    if (isCloudy || isRain || isSnow) tile(getTiles(palA).c[1], hd + t * 5, -40 * U, 190 * U, 0.62);
    if (snowFall > 0.02) { ctx.globalAlpha = snowFall * 0.5; ctx.fillStyle = '#d6dee9'; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }   // 下雪：天空蓋一層灰白
    return;
  }
  const g = ctx.createLinearGradient(0, 0, 0, HOR + 30 * U);
  g.addColorStop(0, css(cSkyT)); g.addColorStop(1, css(cSkyB)); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const sx = cSun[0] * W, sy = cSun[1] * H; let i;
  if (isNight) {
    ctx.fillStyle = '#ffffff';
    drawStars(t);
    ctx.globalAlpha = sunVis;
    dot(ctx, sx, sy, 17 * U, '#f6f2dc'); dot(ctx, sx - 5 * U, sy - 3 * U, 3.2 * U, '#dcd8c4'); dot(ctx, sx + 6 * U, sy + 5 * U, 2.2 * U, '#dcd8c4');
    ctx.globalAlpha = 1;
  } else if (sunVis > 0) {
    const R = 64 * U, gr = ctx.createRadialGradient(sx, sy, 0, sx, sy, R);
    gr.addColorStop(0, '#fffdf2'); gr.addColorStop(0.26, rgba(cSunCol, 1)); gr.addColorStop(0.3, rgba(cSunCol, 0.42)); gr.addColorStop(1, rgba(cSunCol, 0));
    ctx.globalAlpha = sunVis; ctx.fillStyle = gr; ctx.fillRect(sx - R, sy - R, R * 2, R * 2); ctx.globalAlpha = 1;
  }
  const TA = getTiles(palA), TB = (palB !== palA && palK > 0.01) ? getTiles(palB) : null;
  const hd = headAt(dist) * F, hv = Math.sin(t * 0.5) * 3 * U;        // 視差：依累積轉向角平移
  if (isCloudy || isRain || isSnow) tile(TA.c[1], hd * 0.3 + t * 5, -40 * U, 190 * U, 0.62);   // 高空厚雲
  layer(TA, TB, 'r', 0, hd * 0.5, HOR - 136 * U + plxDy(0), 150 * U);
  layer(TA, TB, 'c', 0, hd * 0.6 + t * 3, HOR - 52 * U + hv * 0.5 + plxDy(1), 84 * U);
  layer(TA, TB, 'r', 1, hd * 0.7, HOR - 92 * U + plxDy(1), 130 * U);
  layer(TA, TB, 'r', 2, hd * 0.85, HOR - 56 * U + plxDy(2), 115 * U);
  ctx.fillStyle = PAL[palA].valley; ctx.fillRect(0, HOR + 54 * U, W, H);
  layer(TA, TB, 'c', 1, hd + t * 7, HOR - 34 * U - hv + plxDy(2), 120 * U);
}

// ═════════ 一次性素材：影子、光點、神光、前景散景葉、暗角 ═════════
function buildStatic(){
  SHADOW = mk(64, 32); let g = SHADOW.getContext('2d'); g.scale(1, 0.5);
  let gr = g.createRadialGradient(32, 32, 2, 32, 32, 32); gr.addColorStop(0, 'rgba(25,35,20,0.45)'); gr.addColorStop(0.55, 'rgba(25,35,20,0.24)'); gr.addColorStop(1, 'rgba(25,35,20,0)');   // 接觸陰影：深褐綠（跟草地同色系，不會像灰色貼紙）
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  // 投影（跟著太陽拉長的那一截，castFlush 畫）：同樣的顏色，中間深一點、拉長了才看得出來
  CAST = mk(64, 32); g = CAST.getContext('2d'); g.scale(1, 0.5);
  const ca = LOOK.shadow.castA;
  gr = g.createRadialGradient(32, 32, 1, 32, 32, 32); gr.addColorStop(0, 'rgba(25,35,20,' + ca + ')'); gr.addColorStop(0.5, 'rgba(25,35,20,' + (ca * 0.7).toFixed(3) + ')'); gr.addColorStop(1, 'rgba(25,35,20,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  // 接觸陰影：貼著底部、比較小比較深的一片，石頭、灌木、長椅才像壓在地上（不是浮著的貼紙）
  CONTACT = mk(64, 32); g = CONTACT.getContext('2d'); g.scale(1, 0.5);
  gr = g.createRadialGradient(32, 32, 1, 32, 32, 32); gr.addColorStop(0, 'rgba(34,32,14,0.72)'); gr.addColorStop(0.45, 'rgba(38,36,16,0.42)'); gr.addColorStop(1, 'rgba(40,38,18,0)');   // 深褐綠（跟土、苔蘚同色系，不是灰色）
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  // 樹影：幾團疊在一起的深色橢圓，先畫在小畫布上，畫的時候放大就是柔和的邊（不用濾鏡）
  const rr = mkrng(5150);
  CANOPY = [0, 1, 2].map(function(){
    const c = mk(48, 24), cg = c.getContext('2d');   // 每團都留在畫布裡面（以前貼著邊被切掉，路上的樹影有一條直直的硬邊）
    for (let q = 0; q < 16; q++) { const rx = 3 + rr() * 5, ry = 2 + rr() * 2.5, px = rx + 1 + rr() * (46 - 2 * rx), py = ry + 1 + rr() * (22 - 2 * ry); cg.fillStyle = 'rgba(30,34,52,0.22)'; cg.beginPath(); cg.ellipse(px, py, rx, ry, rr() * 3, 0, TAU); cg.fill(); }
    cg.globalCompositeOperation = 'destination-out';   // 樹葉縫隙透光
    for (let q = 0; q < 5; q++) { cg.fillStyle = 'rgba(0,0,0,0.5)'; cg.beginPath(); cg.ellipse(8 + rr() * 32, 5 + rr() * 14, 1.5 + rr() * 2, 1 + rr() * 1.5, 0, 0, TAU); cg.fill(); }
    return c;
  });
  // 光斑：暖色、邊緣很柔的一小片
  DAPPLE = mk(32, 32); g = DAPPLE.getContext('2d');
  gr = g.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, 'rgba(255,236,170,0.9)'); gr.addColorStop(0.45, 'rgba(255,226,150,0.5)'); gr.addColorStop(1, 'rgba(255,220,140,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 32, 32);
  // 陽光光束（LOOK.sun）：一條直的暖光，左右邊緣很柔、上面淡入、往下慢慢淡掉；畫的時候斜放、拉長（每格只貼這張圖，不另外算）
  const B = LOOK.sun.col;
  SUNB = mk(32, 128); g = SUNB.getContext('2d');
  gr = g.createLinearGradient(0, 0, 32, 0); gr.addColorStop(0, rgba(B, 0)); gr.addColorStop(0.5, rgba(B, 1)); gr.addColorStop(1, rgba(B, 0));
  g.fillStyle = gr; g.fillRect(0, 0, 32, 128);
  g.globalCompositeOperation = 'destination-in';
  gr = g.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.18, 'rgba(0,0,0,1)'); gr.addColorStop(0.6, 'rgba(0,0,0,0.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 32, 128);
  GLOW = mk(48, 48); g = GLOW.getContext('2d');
  gr = g.createRadialGradient(24, 24, 0, 24, 24, 24); gr.addColorStop(0, 'rgba(255,244,200,1)'); gr.addColorStop(0.25, 'rgba(255,222,140,0.7)'); gr.addColorStop(1, 'rgba(255,200,90,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 48, 48);
}
function buildRays(){
  const w = Math.ceil(W / 2), h = Math.ceil(H / 2), r = mkrng(4242), L = Math.hypot(w, h) * 1.05;
  RAYS = mk(w, h); const g = RAYS.getContext('2d');
  g.translate(w * 1.04, -h * 0.06);
  for (let i = 0; i < 7; i++) {
    const a = Math.PI * (0.6 + i * 0.045 + r() * 0.02), wd = L * (0.02 + r() * 0.035), gr = g.createLinearGradient(0, 0, L, 0);
    gr.addColorStop(0, 'rgba(255,226,150,0.5)'); gr.addColorStop(0.55, 'rgba(255,226,150,0.2)'); gr.addColorStop(1, 'rgba(255,226,150,0)');
    g.save(); g.rotate(a); g.fillStyle = gr; g.beginPath(); g.moveTo(0, 0); g.lineTo(L, -wd); g.lineTo(L, wd); g.closePath(); g.fill(); g.restore();
  }
}
function fgFrond(g, x, y, ang, len){
  const ex = x + Math.sin(ang) * len, ey = y - Math.cos(ang) * len * 0.8, mx = x + Math.sin(ang * 0.5) * len * 0.5, my = y - Math.cos(ang * 0.5) * len * 0.75;
  for (let k = 1; k <= 11; k++) {
    const t = k / 11.5, u = 1 - t, px = u * u * x + 2 * u * t * mx + t * t * ex, py = u * u * y + 2 * u * t * my + t * t * ey, an = Math.atan2(2 * u * (my - y) + 2 * t * (ey - my), 2 * u * (mx - x) + 2 * t * (ex - mx)), L = len * 0.13 * (1 - t * 0.75);
    for (let sd = -1; sd <= 1; sd += 2) { g.beginPath(); g.ellipse(px + Math.cos(an + sd * 1.2) * L, py + Math.sin(an + sd * 1.2) * L, L, L * 0.34, an + sd * 1.2, 0, TAU); g.fillStyle = sd > 0 ? '#3a6a4c' : '#2b5040'; g.fill(); g.lineWidth = 1.6; g.strokeStyle = INK; g.stroke(); }
  }
  g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(mx, my, ex, ey); g.lineWidth = 2.4; g.strokeStyle = INK; g.stroke();
}
function fgWhorl(g, x, y, rad, r, fl){
  const a0 = r() * TAU;
  for (let i = 0; i < 7; i++) { const a = a0 + i / 7 * TAU; g.beginPath(); g.ellipse(x + Math.cos(a) * rad * 0.55, y + Math.sin(a) * rad * 0.55, rad * 0.5, rad * 0.17, a, 0, TAU); g.fillStyle = i % 2 ? '#2f5a44' : '#3f7352'; g.fill(); g.lineWidth = 2; g.strokeStyle = INK; g.stroke(); }
  if (fl) for (let i = 0; i < 5; i++) { const a = i / 5 * TAU; dot(g, x + Math.cos(a) * rad * 0.2, y + Math.sin(a) * rad * 0.2, rad * 0.17, i % 2 ? '#f7b4c8' : '#f08fb0'); g.lineWidth = 1.4; g.strokeStyle = INK; g.stroke(); }
}
function buildFG(){
  FG = []; const r = mkrng(90210), defs = [[0.4, 0.34], [0.36, 0.28], [0.5, 0.17]];
  for (let k = 0; k < 3; k++) {
    const w = Math.ceil(W * defs[k][0]), h = Math.ceil(H * defs[k][1]), big = mk(w, h), g = big.getContext('2d'); let i;
    g.lineJoin = g.lineCap = 'round';
    if (k === 0) {        // 左下：蕨葉 + 杜鵑
      for (i = 0; i < 5; i++) { const an = 0.05 + i * 0.26 + r() * 0.1; fgFrond(g, w * 0.03, h * 1.02, an, Math.min(h * (0.5 + r() * 0.3), w * 0.8 / Math.max(0.3, Math.sin(an)))); }
      fgWhorl(g, w * 0.06, h * 0.34, w * 0.26, r, false); fgWhorl(g, w * 0.14, h * 0.6, w * 0.27, r, true); fgWhorl(g, w * 0.3, h * 0.86, w * 0.25, r, true);
    } else if (k === 1) { // 右下：蕨葉 + 葉叢
      for (i = 0; i < 5; i++) { const an = 0.05 + i * 0.27 + r() * 0.1; fgFrond(g, w * 0.97, h * 1.02, -an, Math.min(h * (0.5 + r() * 0.3), w * 0.8 / Math.max(0.3, Math.sin(an)))); }
      fgWhorl(g, w * 0.86, h * 0.62, w * 0.3, r, true); fgWhorl(g, w * 0.66, h * 0.9, w * 0.26, r, false);
    } else {              // 左上：伸進畫面的枝條
      g.beginPath(); g.moveTo(-6, h * 0.12); g.quadraticCurveTo(w * 0.4, h * 0.1, w * 0.86, h * 0.62);
      g.lineWidth = 8; g.strokeStyle = INK; g.stroke(); g.lineWidth = 4.5; g.strokeStyle = '#6a4a3c'; g.stroke();
      const ts = [0.2, 0.42, 0.64, 0.84];
      for (i = 0; i < 4; i++) { const t = ts[i], u = 1 - t; fgWhorl(g, 2 * u * t * w * 0.4 + t * t * w * 0.86, u * u * h * 0.12 + 2 * u * t * h * 0.1 + t * t * h * 0.62 + h * 0.06, w * (0.17 - i * 0.015), r, i === 2); }
    }
    // 先縮小再放大 → 景深模糊
    const s1 = mk(w / 2, h / 2); s1.getContext('2d').drawImage(big, 0, 0, s1.width, s1.height);
    const s2 = mk(w / 3.4, h / 3.4); s2.getContext('2d').drawImage(s1, 0, 0, s2.width, s2.height);
    FG.push({ c:s2, w:w, h:h });
  }
}
// 前景美術圖（frame_top：上方垂下的枝葉；frame_bottom：下方兩角的花草），寬度撐滿畫面
function drawFGArt(id, top, t){
  const e = ART.get(id); if (!e) return false;
  const f = e.frames[0], w = W + 16, h = Math.min(H * (top ? 0.32 : 0.36), w * f.h / f.w);
  ctx.save(); ctx.translate(W / 2, top ? 0 : H); ctx.rotate(Math.sin(t * (top ? 0.6 : 0.8)) * 0.012);
  ctx.drawImage(e.img, f.x, f.y, f.w, f.h, -w / 2, top ? -6 : -h + 6, w, h);
  const ra = isNight ? 0 : RIM_A * sunVis;
  if (ra > 0.02) {                            // 葉子、花瓣朝右上的邊緣加一圈暖色輪廓光，跟主光同方向
    const key = id + w + 'x' + h, rim = FGRIM[key] || (FGRIM[key] = rimOf(e, f, w, h));
    ctx.globalAlpha = ra; ctx.drawImage(rim, -w / 2, top ? -6 : -h + 6, w, h); ctx.globalAlpha = 1;
  }
  ctx.restore();
  return true;
}
// 輪廓光貼圖：圖形本身塗成暖金色，再挖掉「右上方鄰居也有東西」的像素，只剩朝右上那一圈邊（換尺寸才重做）
function rimOf(e, f, w, h){
  const c = mk(w * DPR, h * DPR), g = c.getContext('2d'), d = Math.max(2, 4.5 * U * DPR);
  g.drawImage(e.img, f.x, f.y, f.w, f.h, 0, 0, c.width, c.height);
  g.globalCompositeOperation = 'source-in'; g.fillStyle = 'rgb(255,208,132)'; g.fillRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = 'destination-out'; g.drawImage(e.img, f.x, f.y, f.w, f.h, -d, d, c.width, c.height);
  return c;
}
function drawFG(t){
  if (FG.length < 3) return;
  let f;
  if (!drawFGArt('frame_bottom', false, t)) {
    f = FG[0];
    ctx.save(); ctx.translate(0, H); ctx.rotate(Math.sin(t * 0.8) * 0.018); ctx.drawImage(f.c, -6, -f.h + 6, f.w, f.h); ctx.restore();
    f = FG[1];
    ctx.save(); ctx.translate(W, H); ctx.rotate(Math.sin(t * 0.7 + 1.3) * 0.02); ctx.drawImage(f.c, -f.w + 6, -f.h + 6, f.w, f.h); ctx.restore();
  }
  if (!drawFGArt('frame_top', true, t)) {
    f = FG[2];
    ctx.save(); ctx.rotate(Math.sin(t * 0.6 + 2.1) * 0.015); ctx.drawImage(f.c, -6, -6, f.w, f.h); ctx.restore();
  }
}

// ═════════ 對外：初始化／尺寸／換山 ═════════
// 畫筆：能用 WebGL 就用（js/gl2d.js，一格幾十批送顯示卡），不支援或建立失敗就用 Canvas 2D（跟以前一樣）
// 網址加 ?gl=0（或 localStorage sx_gl = '0'）強制用 Canvas 2D：開發者測試、比對兩邊畫面用，玩家看不到
// 立體地面（方案 B）：地面（路、階梯、兩側山坡）改成一整片真正的 3D 網格，植物、人物、天空照舊。要顯示卡（WebGL）：退回 Canvas 2D 的手機照舊畫
// 每座山都用立體地面（2026-12-08 主人決定：其他 13 座也換過來）。G3D_OFF：先退回舊畫法的山（換過去有問題、還沒修好的才放，平常是空的）。舊畫法留著給沒有 WebGL 的裝置
// 測試用網址（玩家看不到）：?g3d=0 全部用舊的地面
const G3D_OFF = [];
const G3D_P = /[?&]g3d=0(&|$)/.test(location.search) ? '0' : '', g3Id = id => G3D_P !== '0' && G3D_OFF.indexOf(id) < 0;
function g3Mt(){ return !!M && g3Id(M.id); }   // 這座山是不是排定用立體地面（不管這台裝置畫不畫得出來）
function g3On(){ return ctx && ctx.gpu && ctx.hasDepth && g3Mt(); }
const GL_OFF = /[?&]gl=0\b/.test(location.search) || (function(){ try { return localStorage.getItem('sx_gl') === '0'; } catch (e) { return false; } })();
S.init = function(canvas){
  cv = canvas; if (!SHADOW) buildStatic();
  glc = !GL_OFF && SX.gl2d ? SX.gl2d.create(cv, { depth:true }) : null;   // 遠近緩衝一律要（立體地面的山才用得到；其他山不開遠近比較，畫面不變）
  if (glc) { glc.onLost = function(){ useGL(false); }; glc.onRestored = function(){ useGL(true); }; }   // 顯示卡掉了：馬上換 Canvas 2D 接著畫；恢復了再換回來
  useGL(!!glc);
};
// 換畫筆：顯示哪一張畫布、ctx 指向誰；漸層、遠景快取跟著重做
function useGL(on){
  on = !!(on && glc && !glc.lost);
  ctx = on ? glc : (c2d || (c2d = cv.getContext('2d')));
  ocv = on ? glc.canvas : cv;
  if (glc) glc.canvas.style.display = on ? '' : 'none';
  FGRIM = {}; RAYS = null; farReset(); S.resize();
}
// 全 3D 試作（js/full3d.js）：測試網址 ?g3d=full 才開，只有象山，玩家看不到。步態、速度照舊在這裡算（updHero），full3d 只負責畫
// S.geo：這座山的路線資料給 full3d 蓋場景（每段的高度、方向、階梯、路寬、兩側地形），跟舊畫法同一份資料
const F3D_P = /[?&]g3d=full\b/.test(location.search), F3D_IDS = ['xiangshan'];
S.geo = function(){ return { id:M && M.id, N, SEG, total, HZ, CAMH, F, HOR:HOR0, horNow:HOR, W, H, elev, head, stepF, TH, hero, haze:hazeRgb, night:isNight, stairUp:STAIR_UP, stairLift, rwAt, terrH, stepsOf, stairSteps, railOn, wallAt, endK, Hh,
  view:ORB.on ? { yaw:ORB.a, d:ORB.d } : null, shd:SHD, light:qs.light, hdx:(pC[jhG + 1] - pC[jhG]) / SEG, dpr:DPR, qLow:qs.lvl >= QUAL.dpr.length - 1, act:gait.act, actF:gait.aflip, actT:gait.at, actDur:gait.dur }; };   // 給 3D 登山客：太陽影子方向和深淺、腳下的路在畫面上往右偏多少（每往前一公尺）、解析度、畫質是不是已經最低、正在做哪個小動作（actF：左右相反；做到第幾秒、總共幾秒）
S.g3d = g3Id;   // 測試掛鉤（轉彎巡檢）：這座山有 WebGL 時是不是用立體地面
S.gl = function(on, trim){ if (on != null) useGL(on); if (trim != null && glc) glc.trim(trim); return { on:!!(ctx && ctx.gpu), ok:!!glc, stats:ctx && ctx.gpu ? ctx.stats() : null }; };   // trim：測試用，馬上卸下這麼多毫秒沒畫到的貼圖（平常 gl2d 自己 30 秒卸一次）   // 測試掛鉤：現在用哪一種畫筆、這一格送了幾批（給 true／false 直接換）
S.resize = function(){
  if (!cv || !ocv) return;
  const p = cv.parentElement, bw = p ? p.clientWidth : 0, bh = p ? p.clientHeight : 0, rc = (bw && bh) ? null : cv.getBoundingClientRect();
  const w = Math.max(1, Math.round(bw || (rc && rc.width) || 375)), h = Math.max(1, Math.round(bh || (rc && rc.height) || 812));
  const d = Math.min(Math.max(QUAL.dpr[qs.lvl], snapDpr), window.devicePixelRatio || 1);   // 解析度：自動畫質那一級的上限（最高 2 倍）；拍照那一格至少 snapDpr
  if (w === W && h === H && d === DPR && RAYS && ocv.width === Math.round(w * d)) return;
  W = w; H = h; DPR = d; ocv.width = Math.round(W * DPR); ocv.height = Math.round(H * DPR);
  if (ocv !== cv && cv.width > 1) cv.width = cv.height = 1;   // 用 WebGL 時 #cv 只接點擊，不佔記憶體
  F = Math.min(W * 1.2, H * 0.62); HOR0 = HOR = Math.round(H * HORF); CAMH = FOOTF * H * HZ / F; U = H / 812;   // 鏡頭高度由「登山客腳底在畫面的位置」反推
  buildRays(); if (SHOW_FG) buildFG(); FGRIM = {}; farReset();   // 尺寸變了：遠景快取重做
  // 暗角：中心放在登山客和前方步道之間，四角壓暗一點，視線自然落在人和路上
  vig = ctx.createRadialGradient(W / 2, H * 0.55, H * 0.3, W / 2, H * 0.55, H * 0.74);
  vig.addColorStop(0, 'rgba(48,30,24,0)'); vig.addColorStop(0.6, 'rgba(48,30,24,0.14)'); vig.addColorStop(1, 'rgba(48,30,24,0.46)');
  // 午後暖光：右上最亮的暖金，往左下淡掉
  WARM = ctx.createRadialGradient(W * 0.92, -H * 0.05, 0, W * 0.92, -H * 0.05, H * 1.15);
  WARM.addColorStop(0, 'rgba(255,214,140,1)'); WARM.addColorStop(0.55, 'rgba(255,200,130,0.55)'); WARM.addColorStop(1, 'rgba(255,190,120,0)');
  buildStars();
};
// 路邊開花的杜鵑叢：只有杜鵑季（SX.SEASONS 的 rhodo 那段日期）才放；花季以外不放，位置讓給箭竹、石頭、草。o.rhodo 由遊戲傳進來
let rhodoOn = false;
// 路邊長進步道的草叢跟著四季變（o.season 由遊戲傳進來：spring／summer／autumn／winter，照台灣時間的月份）。
//   n：多密（乘在出現機率上）、s：多大、fl：小花佔幾倍、dry：草叢染成枯黃幾成；高山冬天再蓋一層霜（EDGE_FROST）
const EDGE_SEASON = { spring:{ n:1, s:0.95, fl:3, dry:0 }, summer:{ n:1.2, s:1.1, fl:1, dry:0 }, autumn:{ n:0.8, s:1, fl:0.3, dry:0.4 }, winter:{ n:0.6, s:0.85, fl:0, dry:0.7 } };
const EDGE_DRY = '#c9b46a', EDGE_DRY_A = 0.6, EDGE_FROST = '#eef2f4', EDGE_FROST_A = 0.3;
const EDGE_SCREE = 0.35, EDGE_CHAIN = 0.3, EDGE_ALP_FERN = 0.3;   // 碎石坡的山、鐵鍊岩石段草叢剩幾成；高山蕨類剩幾成
let seasonId = 'summer', ES = EDGE_SEASON.summer, monthNow = 7;   // monthNow：遊戲的月份（台灣時間；路旁花草照這個開花）
// 地面草皮和樹也跟著四季變（2026-12-17 主人決定「一起變」）：[染成什麼顏色, 染幾成]；夏天不染。高山冬天草地帶霜色（SEASON_GROUND_ALP）
const SEASON_GROUND = { spring:['#a8e070', 0.15], autumn:['#c9b46a', 0.3], winter:['#b9ad7c', 0.5] }, SEASON_GROUND_ALP = ['#cfd3c0', 0.55];
const SEASON_VEG = { spring:['#b8e07a', 0.12], autumn:['#d9a441', 0.28], winter:['#b7a878', 0.4] };
const VEG_TINT = { tree_broad:1, tree_big:1, grass_tuft:1, grass_silver:1, fern:1, hedge_fern:1, bamboo_dwarf:0.6, bamboo_tall:0.6, wish_tree:0.6, tree_pine:0.3, tree_acacia:1, tree_bamboo:0.6, tree_cedar:0.3, tree_redpine:0.3, tree_hemlock:0.3, tree_fir:0.3 };   // 哪些植物美術圖跟著季節染色、染幾成（針葉樹四季常綠，只染一點）
function seasonGround(){ const s = seasonId === 'winter' && TH.alpine ? SEASON_GROUND_ALP : SEASON_GROUND[seasonId]; return s ? [s[0], s[1] * seasonK()] : null; }
function seasonKey(){ return seasonGround() ? ':' + seasonId + (TH.alpine ? 'a' : '') + seasonK() : ''; }
// 染色只換色相和鮮豔度、明暗照原圖（'color' 混色）：深的地方還是深、淺的還是淺，不會整片蓋成同一個顏色。透明的地方用原圖的形狀切回來
function seasonTint(c, col, a){
  if (!(a > 0)) return c;
  const m = mk(c.width, c.height); m.getContext('2d').drawImage(c, 0, 0);
  const g = c.getContext('2d'); g.globalCompositeOperation = 'color'; g.globalAlpha = Math.min(1, a); g.fillStyle = col; g.fillRect(0, 0, c.width, c.height);
  g.globalAlpha = 1; g.globalCompositeOperation = 'destination-in'; g.drawImage(m, 0, 0); g.globalCompositeOperation = 'source-over'; free(m); return c;
}
// 同一種樹、同一種草有深有淺（主人 2026-12-17：森林裡的樹都是綠色但有深有淺）：每種植物美術圖做 VEG_VAR.length 個版本，種的時候隨機挑。
//   k：季節染色乘幾倍；col、a：再疊一層很淡的深綠或黃綠（四季都有，夏天也是）
const VEG_VAR = [{ k:0.45, col:'#1f3a2a', a:0.16 }, { k:1, col:null, a:0 }, { k:1.45, col:'#e6f08a', a:0.12 }];
const WINTER_LOW = 0.3, WINTER_MID = 0.6, ALT_MID = 1000, ALT_HIGH = 2500;   // 冬天變色的力道：低山（不到 ALT_MID 公尺）只變一點、中海拔六成、高山全變（主人 2026-12-17）
function seasonK(){ if (seasonId !== 'winter') return 1; const alt = (M && M.alt) || 0; return TH.alpine || alt >= ALT_HIGH ? 1 : alt >= ALT_MID ? WINTER_MID : WINTER_LOW; }
function vegShade(c, v){ const V = VEG_VAR[v]; if (!V || !V.col) return c; const g = c.getContext('2d'); g.globalCompositeOperation = 'source-atop'; g.globalAlpha = V.a; g.fillStyle = V.col; g.fillRect(0, 0, c.width, c.height); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; return c; }
function seasonCol(col){ const s = seasonGround(); return s ? mixs(col, s[0], s[1]) : col; }
function grassCrop(){ const c = ART.crop('ground_grass'), s = seasonGround(); return c && s ? seasonTint(c, s[0], s[1]) : c; }   // 草地美術圖：照季節染過的
function edgeDens(i){ return ES.n * (1 - sfOf(i, 'dip')) * (TH.trail === 'scree' ? EDGE_SCREE : 1) * (chainOn(i) ? EDGE_CHAIN : 1); }   // 這一段路邊草叢多密：季節 × 橋上沒有 × 碎石坡、岩石段少
// mtJob：蓋到一半的山。S.mountainAhead 一次做一小段，蓋完回 true；出發時 S.setMountain 從那裡接著做完，不會重來
let mtJob = null;
const MT_SLICE_MS = 8, MT_RUSH_MS = 40, mtKey = (m, o) => [m.id, !!(o && o.rhodo), o && o.season, o && o.month].join();
S.mountainAhead = function(m, o, rush){   // rush：玩家已經按出發在等，一次多做一點
  const k = mtKey(m, o); if (!mtJob || mtJob.k !== k) mtJob = { k, g:setMt(m, o) };
  const t0 = performance.now(); do { if (mtJob.g.next().done) { mtJob = null; return true; } } while (performance.now() - t0 < (rush ? MT_RUSH_MS : MT_SLICE_MS)); return false;
};
S.setMountain = function(m, o){ const j = mtJob && mtJob.k === mtKey(m, o) ? mtJob.g : setMt(m, o); mtJob = null; runAll(j); };
function* setMt(m, o){
  const ro = !!(o && o.rhodo), sn = (o && EDGE_SEASON[o.season]) ? o.season : 'summer', mo = (o && o.month >= 1 && o.month <= 12) ? o.month | 0 : 7;
  hero.fitK = 1;   // 換山、重新開始：步子大小從平常的算起
  EXTRA = []; extraKey = '';   // 路上的小東西跟著山換（遊戲端下一次 S.extras 再放）
  if (M === m && ro === rhodoOn && sn === seasonId && mo === monthNow && curve && PAL && SPR.conifer) { cairns = []; mergeProps(); hero.st = -1; hitN = 0; gaitReset(); return; }   // 同一座山：不重畫貼圖和背景
  M = m; rhodoOn = ro; seasonId = sn; monthNow = mo; ES = EDGE_SEASON[sn]; TH = m.theme || {}; if (seasonGround()) TH = Object.assign({}, TH, { near:seasonCol(TH.near || '#86c06a'), mid:seasonCol(TH.mid || '#5a8a5f') }); seed = hashStr(String(m.id || m.name || 'x')); total = Math.max(50, m.dist || 1000);
  N = Math.ceil((total + 320) / SEG);
  curve = new Float32Array(N + 1); elev = new Float32Array(N + 2); head = new Float64Array(N + 2); stepF = new Uint8Array(N + 1);
  const mid = TH.mid || '#5a8a5f', near = TH.near || '#86c06a';
  setHaze();
  VG = { treeL:mixs(mid, '#4f9060', 0.35), treeS:mixs(mid, '#243f4a', 0.55), bushL:mixs(near, '#4f9a58', 0.5), bushS:mixs(mid, '#28484a', 0.45), grassL:mixs(near, '#d8e07a', 0.25), grassS:mixs(near, '#3f6f50', 0.5) };
  yield; buildCurves(m); buildSlopes(); buildRidge(); buildSurf(); buildContour(); yield; buildElev(m); if (XSR_P && REAL_IDS.includes(m.id) && !XSR[m.id] && SX.full3d && SX.full3d.loadReal) SX.full3d.loadReal(m.id); realXS(); cairns = []; yield; buildProps(); buildPalettes(); yield; yield* buildSprites(); yield;
  for (const k in tileSets) freeTiles(tileSets[k]);
  freePlx();
  tileSets = {}; lutKey = -1; hero.st = -1; hitN = 0; initFlyers(); gaitReset(); warmBuild(); farReset();
}
// 實際地形（主人 2026-12-21：象山做進實際遊戲；2026-12-22：推到其他山）：路的上下坡照真實路線的高度（art/terrain/<id>.route.json，build-route.js 產生，© OpenStreetMap contributors），
// 真實路線長度等比放大成遊戲的長度（坡的角度不變，例如象山 748 公尺）；有石階標記又夠陡的地方畫成階梯。彎照舊由 buildCurves 從 m.route 算（跟右上地圖同一條）。山頂前那一小段和山頂平台照舊。樹、花草、天空、光線全部照原本的畫法
const XSR_P = !/[?&]terrain=old\b/.test(location.search), XSR = {};   // 測試網址 ?terrain=old 照舊用程式算的坡；XSR：讀好的山（id → 每公尺 [高度, 石階]）
const REAL_IDS = SX.TERRAIN_IDS || [];   // 有地形檔的山（清單在 data.js），其他山照舊用程式算的坡
// 海拔（主人 2026-12-22 同意 A 案）：全遊戲只在這裡算「走到全程幾成時的海拔」。海拔牌、拍照記的海拔、圖鑑、天色、冷不冷、林相分帶都叫 SX.altAt。
// 有地形檔的山照真實路線的高度：起點、山頂對齊 data.js 的 startAlt、alt（真實高度加一條從起點到山頂慢慢變的修正），中間的上下坡照實，下坡時數字變小，
// 中途可能比起點還低（奇萊北峰在黑水塘附近）。沒有地形檔的山、地形檔讀不到、測試網址 ?terrain=old 照舊直線算（SX.altLin）。
// 「爬升」紀錄（登頂紀錄、每日紀錄）一律用 SX.altLin，不因下坡扣數字。
const XSF = {};   // 地形檔讀失敗的山：照舊直線算
SX.altLin = (m, f) => m.startAlt + (m.alt - m.startAlt) * clamp(f, 0, 1);
SX.altHas = m => XSR_P && !!m && REAL_IDS.includes(m.id);
SX.altReady = m => !SX.altHas(m) || !!XSR[m.id] || !!XSF[m.id];
SX.altLoad = m => SX.altReady(m) || !SX.full3d || !SX.full3d.loadReal ? Promise.resolve() : SX.full3d.loadReal(m.id);
SX.altAt = (m, f) => { const X = XSR_P && XSR[m.id]; if (!X) return SX.altLin(m, f); f = clamp(f, 0, 1);
  const h0 = X.route[0][0], h1 = X.route[X.len][0]; return xsrP(X, f * X.len)[0] + (m.startAlt - h0) * (1 - f) + (m.alt - h1) * f; };
S.realFail = id => { XSF[id] = 1; };
// 路線資料由 js/hero3d.js 讀進來交給 S.realXS（這個檔每格都在跑，不自己連線）。檔案：h0 起點高度、d 每公尺高度差（公分）、st 石階區段
S.realXS = function(id, j){ const n = j.len + 1, r = new Array(n), st = new Uint8Array(n); let h = j.h0;
  for (const s of j.st) for (let i = s[0]; i <= s[1]; i++) st[i] = 1;
  for (let i = 0; i < n; i++) { if (i) h += j.d[i - 1]; r[i] = [h / 100, st[i]]; }
  XSR[id] = { len:j.len, route:r }; if (M && M.id === id) { buildElev(M); realXS(); buildProps(); farReset(); warmBuild(); } };
function xsrP(X, s){ const r = X.route, len = X.len; s = clamp(s, 0, len); const q = Math.min(Math.floor(s), len - 1), f = s - q, a = r[q], b = r[q + 1]; return [lerp(a[0], b[0], f), f < 0.5 ? a[1] : b[1]]; }
function realXS(){
  const X = M && XSR[M.id]; if (!XSR_P || !X) return;
  const r = X.route, len = X.len, k = len / total, e = Math.floor((total - TOP.land) / SEG), P = s => xsrP(X, s);
  const z0 = r[0][0], d0 = elev[e + 1];
  for (let i = 0; i <= e; i++) { const a = P(i * SEG * k), b = P((i + 1) * SEG * k), sl = (b[0] - a[0]) / (SEG * k); elev[i] = (a[0] - z0) / k; elev[i + 1] = (b[0] - z0) / k; stepF[i] = (sl > 0.3 || (a[1] && sl > 0.12)) ? 1 : 0; }
  for (let i = e + 2; i <= N + 1; i++) elev[i] += elev[e + 1] - d0;
}
// 美術圖晚一點才載完：已經在山上的話，把路旁貼圖換成美術圖
ART.onLoad(function(){ FGRIM = {}; if (M && TH) { setHaze(); freePlx(); lutKey = -1; buildProps(); runAll(buildSprites()); warmBuild(); farReset(); } }, 'climb');   // 登山畫面的圖第一次解開好時（js/artgroups.js）
// 空氣透視的霧色：取白天天空圖「地平線那一條」的平均色（暖金／淡青），遠處的樹、草、地面才會融進遠山和雲海
// 沒有天空圖就用這座山的遠山色調淡
// 霧色跟著時段（白天、夕陽、清晨、晚上）換：遠處的地面、樹淡進去的顏色要跟背後的遠山、雲海（PAL 的地平線色）一樣，
// 不然夕陽時遠處山坡淡成白綠色，貼在橘粉色的天空前面像一塊塊浮在空中的板子（2026-11-24 回報）
// hazeBase：這座山自己的霧色；每個時段再往那個時段地平線的顏色混 HAZE_SKY。爬升時白天慢慢混到夕陽，霧色分 HAZE_STEP 階換（換一階才重做色表、霧化剪影）
const HAZE_SKY = 0.5, HAZE_STEP = 4;
let hazeBase = [223, 230, 226], hazeK = '';
// 天空圖地平線那一條的平均色（沒有圖、還沒解碼好回 null）
function skyHorizon(key){
  const e = ART.get(SKY_ART[key]), f = e && e.frames[0]; if (!f || !e.img || e.img.complete === false) return null;
  const t = mk(16, 1), g = t.getContext('2d'), py = HOR / (HOR + SKY_DN * U);
  g.drawImage(e.img, f.x, f.y + f.h * (py - 0.03), f.w, f.h * 0.06, 0, 0, 16, 1);
  const d = g.getImageData(0, 0, 16, 1).data; let a = 0; const sky = [0, 0, 0];
  for (let k = 0; k < 64; k += 4) { sky[0] += d[k] / 16; sky[1] += d[k + 1] / 16; sky[2] += d[k + 2] / 16; a += d[k + 3]; }
  return a < 16 * 200 ? null : sky;   // 圖還沒解碼好（透明）就先不用，等美術圖載完會再算一次
}
let hazeSky = {};   // 每個時段天空圖地平線的顏色（有天空圖時，霧色往這個混）
function setHaze(){
  const base = mix(TH.far || '#8fb3a8', '#f4f1e6', 0.5), sky = skyHorizon('day');
  hazeSky = {}; for (const k in SKY_ART) hazeSky[k] = skyHorizon(k);
  hazeBase = sky ? mix(base, sky, 0.6) : base; hazeRgb = hazeBase; hazeCss = css(hazeRgb); hazeK = '';
}
// 某個時段的霧色：有天空圖就往那個時段天空圖地平線的顏色混，沒有就往遠山山腳、雲海的顏色（ridgeTile 的 hz）混
function hazeOf(key){ const P = PAL && PAL[key], hs = hazeSky[key]; return hs ? mix(mix(TH.far || '#8fb3a8', '#f4f1e6', 0.5), hs, 0.6) : P ? mix(hazeBase, mix(P.skyB, P.cloudL, 0.5), HAZE_SKY) : hazeBase; }
// 每格叫：時段變了才換霧色（回傳 true＝換了，色表要重做）
function hazeUpd(){
  const q = Math.round(palK * HAZE_STEP) / HAZE_STEP, k = palA + palB + q;
  if (k === hazeK) return false;
  hazeK = k; hazeRgb = mix(hazeOf(palA), hazeOf(palB), q); hazeCss = css(hazeRgb);
  return true;
}
S.props = function(fromM, toM){
  const out = [];
  for (let i = 0; i < AP.length; i++) { const o = AP[i]; if (o.m >= fromM && o.m <= toM && HIT[o.type]) out.push({ type:o.type, m:o.m, side:o.side }); }
  return out;
};
S.allProps = function(){ return AP.map(function(o){ return { type:o.type, m:o.m, side:o.side, text:o.text }; }); };   // 測試用：目前這座山所有路旁道具
S.stepAt = function(){ const out = []; for (let i = 0; i < N; i++) if (stepF[i] && !stepF[i - 1]) out.push(i * SEG); return out; };   // 測試用：階梯段起點（公尺）
S.edgeAt = function(){ const out = []; for (let i = 1; i <= N; i++) if (edgeK[i] > 0.5 && !(edgeK[i - 1] > 0.5)) out.push({ m:i * SEG, side:dropS[i] }); return out; };   // 測試用：貼著稜線邊緣那幾段的起點（公尺）與往下掉的那一邊
S.squeezeAt = function(){ const out = []; for (let i = 1; i <= N; i++) { const c = coAt(i); if (Math.abs(c) > 0.08 && Math.abs(c) >= Math.abs(coAt(i - 1)) && Math.abs(c) > Math.abs(coAt(i + 1))) out.push({ m:Math.round(i * SEG), side:c > 0 ? -1 : 1, co:+c.toFixed(2), rw:+rwAt(i).toFixed(2) }); } return out; };   // 測試用：草皮從一邊吃進路面的地方（公尺、從哪一邊吃進來、路中心挪多少、剩下的半寬）
S.passAt = function(){ const out = []; for (let i = 0; i <= N; i++) if (Hh(i, 300) < PASS_P && !railOn(i)) out.push(Math.round(i * SEG)); return out; };   // 測試用：鏡頭前掠過的芒草／蕨類在哪裡（公尺）
S.curveAt = function(m){ return cAt(Math.floor(m / SEG)); };   // 測試用：某個位置（公尺）的彎度（0＝直線，正的＝右彎）
S.turn = function(){ return hero.turn; };                     // 測試用：登山客現在轉彎傾身多少（-1～1）
S.roadAt = function(){ const out = []; for (let j = 0; j <= DRAW; j++) out.push([pX[j], pY[j], pS[j] * rwAt(bG + j)]); return out; };   // 測試用：上一格每段路面在畫面上的中心 x、上下 y、半寬（css 像素），掃描地面縫時把路面（木頭階梯的橫木）排除
// 測試用：地面遮罩（tools/edgescan 掃地面縫只看真正的地面，不靠顏色猜）。用 Canvas 2D 照上一格的位置整段現場再畫一格到透明的畫布上：
// 地面那幾層（坡面底色、草地貼圖、土坎、路面、階梯、路緣、地上的光斑和投影，gmk(1)）照常畫；其他（隊友、霧、前景框 gmk(0)，草叢、石頭、墨線 gmk(2)，路旁的植物和道具 gmk(3)，drawHero 畫的（登山客自己、柴犬、站前排的隊友）gmk(4)）
// 改成擦掉（destination-out，擋住多少就擦掉多少），天空不畫。回傳 { w, h, m }：每個裝置像素的不透明度（0～255）＝這一點有幾成是看得到的地面。
// paint：改成照原本的顏色畫、不是地面的那幾類直接不畫（查一條線是地面自己畫出來的、還是植物草叢墨線疊出來的），回傳 { w, h, d }（RGBA）。
// 平常 GMK 是 null，gmk() 只多一個判斷
let GMK = null;
const GMK_DRAW = { fill:1, stroke:1, drawImage:1, fillRect:1, strokeRect:1, fillText:1, strokeText:1 };
let LYR = 0;   // 現在畫的是哪一類（跟 gmk 同一套編號）
function gmk(k){ LYR = k; if (GMK) { GMK.k = k; if (!GMK.paint) c2d.globalCompositeOperation = GMK.g[k] ? 'source-over' : 'destination-out'; } }
S.gmask = function(as, paint){   // as：哪幾類算地面（預設 [1]；查是誰擋住地面時用 [1, 2]、[0, 1, 2]）
  if (!curS || !cv) return null;
  const gl0 = !!(ctx && ctx.gpu);
  if (gl0) useGL(false);
  S.resize();
  let out = null;
  const st = { k:0, g:[0, 1, 0, 0], paint:!!paint }, fn = {}, nop = function(){};
  if (as) { st.g = [0, 0, 0, 0]; as.forEach(function(k){ st.g[k] = 1; }); }
  // 擦掉的那幾層裡，程式自己換混色方式（例如發光的 lighter、畫完換回 source-over）不算數，一律照擦掉畫
  const px = new Proxy(c2d, {
    get(t, p){ const v = t[p]; if (typeof v !== 'function') return v; if (st.paint && !st.g[st.k] && GMK_DRAW[p]) return nop; return fn[p] || (fn[p] = v.bind(t)); },
    set(t, p, v){ if (p !== 'globalCompositeOperation' || st.paint || st.g[st.k]) t[p] = v; return true; }
  });
  try {
    GMK = st; ctx = px; gmk(0); S.render(Object.assign({}, curS, { dt:0 }));
    const d = c2d.getImageData(0, 0, cv.width, cv.height).data, m = paint ? null : new Uint8Array(cv.width * cv.height);
    if (m) for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3];
    out = paint ? { w:cv.width, h:cv.height, d:d } : { w:cv.width, h:cv.height, m:m };
  } finally { GMK = null; ctx = c2d; c2d.globalCompositeOperation = 'source-over'; if (gl0) useGL(true); }
  return out;
};
S.addCairn = function(m, side){ cairns.push({ type:'mycairn', m:Math.max(0, +m || 0), side:side < 0 ? -1 : 1, text:'' }); mergeProps(); };
S.setCairns = function(list){
  cairns = [];
  if (list) for (let i = 0; i < list.length; i++) { const c = list[i]; if (c) cairns.push({ type:'mycairn', m:Math.max(0, +(c.m != null ? c.m : c[0]) || 0), side:(c.side != null ? c.side : c[1]) < 0 ? -1 : 1, text:'' }); }
  mergeProps();
};

// ═════════ 角色：登山客（背影）與柴犬 ═════════
let JK_L = '#ee8458', JK_S = '#bb5540', PANT_L = '#6a8a9c', PANT_S = '#44607a', BOOT_L = '#8a5c40', BOOT_S = '#5a3a2c', SOLE_L = '#57423a', SOLE_S = '#3a2a24';
let BAG_L = '#f4bd58', BAG_S = '#c98a3c', LID_L = '#e9a244', LID_S = '#b9742f', BGP_L = '#f7cf7c', BGP_S = '#cf9a48', MAT_L = '#9cc4ac', MAT_S = '#628e80';
let BOT_L = '#8fd0e4', BOT_S = '#5398b8', MUG_L = '#e2e6e8', MUG_S = '#9aa4b0', HAT_L = '#f7e8c0', HAT_S = '#cfb38a', HAIR_L = '#6a4632', HAIR_S = '#4a2f24', SKIN = '#f6cba6';
let PON_L = '#f6d968', PON_S = '#cba740', DOG_L = '#e9a55c', DOG_S = '#b9743f', CRM_L = '#fff3de', CRM_S = '#dcc3a0';
const LEAFC = ['#8fbf5a', '#d9a441', '#c9703f', '#6fa85a'];

// 平路一個步伐循環（兩步）走幾公尺：這座山平常的速度 ÷ 每秒步數（每座山步數一樣、步子大小不一樣）
let vRef = 0;
// 平路一個循環（兩步）走幾公尺：每秒 walkHz 步，步子跟著速度變；一步小於 minStep（步頻方案 C：0.38 公尺）就不再變小，改成每秒步數變少（主人 2026-12-22 選 C）
// 3D 登山客、寵物都照這個（S.stride()），兩邊不各算一套
function flatCycle(){ return strideOf() * GAIT.stride[gait.lvl] * (1 - (1 - GAIT.upStride) * hero.up) * (hero.fitK || 1) * (hero.far1 || 1); } function stairStepOf(n){ return SEG / (n * stairSteps(n)); }   // 平地、坡現在一個循環走幾公尺（步子大小、上坡縮短都算進去）；下面算相位和交給 3D 登山客的是同一個；stairStepOf：一段有 n 階時，爬階梯一步走幾公尺（跟 flatCycle 同一行，人體檢查是一行一行剪去跑的）
// 腳下這一段和往前三段各自一個循環走幾公尺（階梯段＝兩步，其他＝flatCycle）；at：那一段的起點離現在幾公尺。只交給 3D 登山客看
function cycAhead(){ const si = Math.floor(hero.pd / SEG), a = []; for (let k = 0; k <= 3; k++) { const r = sAt(si + k) === 1 ? eAt(si + k + 1) - eAt(si + k) : 0, n = r > 0 ? stepsOf(r) : 0; a.push({ at:(si + k) * SEG - hero.pd, stair:n > 0, cycle:n ? 2 * stairStepOf(n) : flatCycle() }); } return a; }
function strideOf(){ return vRef > 0 ? 2 * Math.max(GAIT.minStep[GAIT.cadence] || 0, vRef / GAIT.walkHz) : STRIDE; }
function fastFlat(){ return SX.BOOST / GAIT.farK; }   // 長按走平路每秒步數是平常的幾倍
S.stride = () => ({ cycle:strideOf(), flat:flatCycle(), far:hero.far1, now:hero.stepL > 0 ? 2 * hero.stepL : flatCycle(), ahead:cycAhead(), step:strideOf() / 2, hz:vRef > 0 ? vRef / (strideOf() / 2) : GAIT.walkHz, stairHz:GAIT.stairHz });   // cycle：hero.ph 走 2π 前進幾公尺；far：長按現在把平路的步子放大幾倍；step：一步幾公尺；hz：現在每秒幾步
// 階梯上前進速度倍率：每秒踩 stairHz 階 → 速度 = stairHz × 一階的長度，換成這座山平常速度的倍數；最多 1（不會比平路快）
function stairK(stepL){ return vRef > 0 ? Math.min(1, GAIT.stairHz * stepL / vRef) : GAIT.stairPace; }
// 腳步聲（js/audio.js）：腳踩到地的那一格播一步。3D 登山客照他真的落地的那一格，手繪的（和看不到自己的第一視角）照步伐相位
S.stepSound = function(s){ if (s.dt > 0 && SX.audio && SX.audio.step) SX.audio.step(); };
function updHero(s, t, dt, dist, sp){
  if (s.vBase > 0) vRef = s.vBase;
  if (sp > 0.05 && !s.rest && !s.sleep) hero.walkV += (sp - hero.walkV) * Math.min(1, dt * 0.5);   // 自己平常走路的速度（隊友剛出現時拿來當他的步調）
  const mv = (sp > 0.05 && !s.rest && !s.sleep) ? 1 : 0, dw = dt * SX.PACE;   // dw：跟著路和步伐慢慢變的東西（上坡、階梯、轉彎的身體，背包、鋼杯的晃動）用這個時間，步調快一倍也跟著快一倍，走一樣遠看起來才一樣
  hero.mv += (mv - hero.mv) * Math.min(1, dt * 8);
  // 步伐：平路每秒 walkHz 步（每座山一樣，一個循環走 strideOf() 公尺）；階梯上一步踩一階、每秒 stairHz 階，身體往前傾一點
  // 階梯上步伐相位跟畫面上的踏面對齊：第 4、8 格腳踩上下一階的踏面時，身體剛好開始升上那一階（heroGround）
  const si = Math.floor(dist / SEG), rise = sAt(si) === 1 ? eAt(si + 1) - eAt(si) : 0, nSt = rise > 0 ? stepsOf(rise) : 0;
  const sm = stairSteps(nSt), stepL = nSt ? stairStepOf(nSt) : 0, dd = dist - hero.pd;
  hero.stepL = stepL;
  if (!stepL) gait.fast = Math.min(gait.fast, fastFlat());   // 長按走下階梯：階梯上踩得比平路快的那一份不帶到平路，才不會有幾步特別急
  // 上坡多陡（0～1）：看腳下往前三段的平均坡度，階梯段不算（階梯有自己的節奏）；慢慢變
  const gr = nSt ? 0 : (eAt(si + 3) - eAt(si)) / (3 * SEG);
  hero.up += (clamp(gr / GAIT.upFull, 0, 1) - hero.up) * Math.min(1, dw * 2);
  climbUpd(si, dw);
  const stT = nSt ? clamp(rise / SEG / 0.45, 0.4, 1) : 0, phErr = ph => { const u = (dist / SEG - si) * nSt * sm, e = u - Math.floor(u), r = Math.PI * (e - STAIR_UP + STAIR_PLANT) - ph; return r - Math.PI * Math.round(r / Math.PI); };   // stT：這裡的階梯比重；phErr：階梯上這一步走到哪（0～1）→ 相位該在哪，差多少
  if (dd < 0 || hero.mv < GAIT.fit.still) hero.fitK = 1; else if (dd > 0 && dd < 3 && hero.pd >= 0) {   // 進階梯前：照現在的步子走到第一階時相位差多少，分散到剩下的路上（以前進了階梯才補，拍子一下慢到三分之一，腳留在原地、下一腳要跨兩階）
    const E = GAIT.fit, K = hero.fitK || 1; let D = 0, want = 1;
    if (!nSt) for (let k = 1; k * SEG - SEG < E.far && !D; k++) if (sAt(si + k) === 1 && eAt(si + k + 1) > eAt(si + k)) D = (si + k) * SEG - dist;
    if (D > 0 && D < E.near) want = K;
    else if (D > 0 && D <= E.far) { const n = D / (flatCycle() / K) * TAU, r = Math.PI * (STAIR_PLANT - STAIR_UP) - hero.ph - n, e = r - Math.PI * Math.round(r / Math.PI); want = clamp(n / (n + e), 1 - E.max, 1 + E.max); }
    hero.fitK = K + (want - K) * Math.min(1, dd / E.ease);
  }
  if (Math.abs(dd) < 3 && hero.pd >= 0) {
    let inc = dd / (nSt ? 2 * stepL : flatCycle()) * TAU;
    if (nSt && dd > 0) {
      // 差多少在接下來半步內慢慢補上（只往前補，腳不會倒著走），從一般走路圖換過來步伐接得上
      const err = phErr(hero.ph + inc);
      inc = Math.max(inc * 0.35, inc + err * Math.min(1, dd / stepL * 2));
    }
    hero.ph += inc;
    if (s.pet) hero.pph += dd / petStride(s.pet) * TAU;   // 寵物步伐：每座山一樣的節奏（PET_GAIT）
  } else { hero.fitK = 1; hero.ph = dist / strideOf() * TAU; if (s.pet) hero.pph = dist / petStride(s.pet) * TAU; hero.far = true; hero.fit = { ph:hero.ph + (nSt ? phErr(hero.ph) : 0), stair:stT }; }   // 一下子跳很遠（換山、補進度）就直接重算。far、fit 只給 3D 登山客：第一格就擺成走到這裡的樣子
  hero.pd = dist;
  // 會飛的寵物：休息、睡覺時慢慢飛下來停在旁邊，走了再飛回肩膀旁邊（暫停喝水、看風景不下來）
  const fy = s.rest || s.sleep ? 0 : 1; hero.fly = fy > hero.fly ? Math.min(fy, hero.fly + dt / PET_FLY.land) : Math.max(fy, hero.fly - dt / PET_FLY.land);
  hero.stair += (stT - hero.stair) * Math.min(1, dw * 3);
  // 背包（阻尼彈簧，跟著步伐上下彈）、鋼杯（單擺）：手機慢、一格很久時分幾小步算，不會越晃越大
  const tgt = -Math.abs(Math.sin(hero.ph)) * 3 * hero.mv, nq = Math.max(1, Math.ceil(dw / 0.05)), dq = dw / nq;
  for (let q = 0; q < nq; q++) {
    hero.pv += ((tgt - hero.py) * 140 - hero.pv * 14) * dq; hero.py += hero.pv * dq;
    hero.mgv += (-hero.mga * 60 - hero.mgv * 3 + Math.cos(hero.ph) * 14 * hero.mv + Math.sin(t * 1.3) * 0.6) * dq;
    hero.mga = clamp(hero.mga + hero.mgv * dq, -0.9, 0.9);
  }
  hero.lean += ((s.boost && mv ? 1 : mv ? 0.45 + 0.4 * Math.max(hero.stair, hero.up) : 0) - hero.lean) * Math.min(1, dw * 5);
  // 轉彎：看腳下到前方幾公尺的彎度，身體慢慢往彎的內側傾、腳往內側偏一點；直線上回到正好 0；系統設定減少動態就不傾
  let kc = 0; for (let q = 0; q < TURN_LOOK; q++) kc += cAt(si + q); kc /= TURN_LOOK;
  const tg = RMOT && RMOT.matches ? 0 : clamp(kc / TURN_FULL, -1, 1) * Math.max(mv, 0.4);
  hero.turn += (tg - hero.turn) * Math.min(1, dw * 2.5); if (!tg && Math.abs(hero.turn) < 0.002) hero.turn = 0;
  // 每次落腳揚起一點塵土
  const st = Math.floor(hero.ph / Math.PI + 0.5);
  hero.dst = mv && !isRain && !isSnow;
  if (st !== hero.st) { if (hero.st !== -1 && mv && (!hero.g3 || !hero.drew) && S.stepSound) S.stepSound(s); if (hero.st !== -1 && hero.dst && !hero.g3) S.burst(hero.sx + ((st & 1) ? 10 : -10) * hero.u, hero.sy - 2, 'dust', 2); hero.st = st; }
  hero.drew = false;
  updGait(s, dt, dist);
}
// 爬坡感（地平線不動）：參數在 LOOK.climb
// gr：腳下往前幾段的坡度（-1 下坡～1 上坡，慢慢變），遠山跟著上下挪幾像素；系統設定減少動態就是 0
// crK、crD：前方有坡頂（路先往上、翻過去往下掉）時，坡頂前的路提早往下彎多少（0～1）、坡頂離登山客幾公尺（都慢慢變，不會一下子跳）
const CRS = { k:0, d:0 };
function crestOf(si){
  const C = LOOK.climb, n0 = Math.round(C.look[0] / SEG), n1 = Math.round(C.look[1] / SEG), e0 = eAt(si);
  let pk = si, pe = e0;
  for (let q = 1; q <= n1; q++) { const e = eAt(si + q); if (e > pe) { pe = e; pk = si + q; } }
  const dk = pk - si;
  CRS.d = dk * SEG;
  CRS.k = dk < n0 || dk >= n1 ? 0 : clamp((pe - eAt(pk + Math.round(C.after / SEG))) / C.drop, 0, 1) * clamp((pe - e0) / C.rise, 0, 1) * clamp((n1 - dk) / (n1 * 0.3), 0, 1);   // 太近（已經到頂）、太遠、翻過去沒往下掉、沒比腳下高都不算
  return CRS;
}
function climbUpd(si, dt){
  const C = LOOK.climb, e = Math.min(1, dt * C.ease), g = (eAt(si + 4) - eAt(si)) / (4 * SEG), still = RMOT && RMOT.matches;
  hero.gr += ((still ? 0 : clamp(g / C.gradeFull, -1, 1)) - hero.gr) * e;
  const c = crestOf(si);
  hero.crK += (c.k - hero.crK) * e;
  if (c.k > 0) hero.crD += (c.d - hero.crD) * (hero.crK < 0.02 ? 1 : Math.min(1, e * 2));   // 剛出現的坡頂直接對準位置（那時候還沒彎），之後慢慢跟
}
S.climb = function(){ return { gr:hero.gr, crK:hero.crK, crD:hero.crD }; };   // 測試用：現在的坡度、坡頂前多彎多少、坡頂多遠
S.crestAt = function(){ const out = []; let last = -99; for (let i = 0; i < N; i++) { const c = crestOf(i); if (c.k > 0.6 && i + c.d / SEG - last > 20) { last = i + c.d / SEG; out.push(Math.round(i * SEG)); } } return out; };   // 測試用：走到哪裡（公尺）前方開始有明顯的坡頂
// ───────── 步態：累了慢慢走、偶爾停下來喘氣／喝水／擦汗／看風景、開心時小跳、上階梯和轉彎換圖 ─────────
function rnd(r){ return r[0] + Math.random() * (r[1] - r[0]); }
function gaitReset(){ gait.fast = hero.far1 = 1; gait.boost = false; gait.act = null; gait.pace = 1; gait.tB = rnd(GAIT.breath[1]); gait.tH = rnd(GAIT.hop); gait.tI = rnd(GAIT.idle); gait.lookM = -1; gait.cur = ''; gait.prev = ''; gait.k = 1; gait.mode = 'walk'; gait.modeT = 9; gait.bendT = 0; gait.tired = false; }
// 單張動作（看風景、喘氣、擦汗、喝水、開心跳、休息、睡覺、登頂、戴頭盔）的雨衣版：名字一律是 hiker_rain_＋原本的後半段，有圖就用
// 下雨天沒有雨衣版的路上小動作先不做（不會走一走突然換回沒穿雨衣的樣子）
const rainAct = id => isRain ? id.replace(/^hiker_/, 'hiker_rain_') : id;
function gaitStart(id, dur, flip){ id = rainAct(id); if (!ART.get(id)) return; gait.act = id; gait.at = 0; gait.hx = null; gait.ask = gait.hold = false; gait.dur = dur; gait.aflip = !!flip; }
// 前面幾公尺內有沒有觀景台或路線地標（登山口、終點不算）；每個只看一次
function lookAhead(dist){
  for (let i = 0; i < AP.length; i++) { const o = AP[i]; if (o.m > dist + GAIT.look) break; if (o.type === 'view' && o.m > dist && o.m > gait.lookM) { gait.lookM = o.m; return o.side; } }
  const wp = (M && M.waypoints) || [];
  for (let k = 0; k < wp.length; k++) { const m = wp[k].m; if (m > 30 && m < total - 30 && m > dist && m <= dist + GAIT.look && m > gait.lookM) { gait.lookM = m; return Hh(Math.round(m), 440) < 0.5 ? -1 : 1; } }
  return 0;
}
// 還要安靜幾秒才能排下一件小事（calmT）。game.js 的泡泡也看這個：S.calm() 問還剩幾秒，S.calm(true) 從現在起安靜 GAIT.gap 秒
function drinkOk(dist){
  const [b, f, sl] = GAIT.drinkAt, e = Math.ceil((dist + f) / SEG);
  for (let i = Math.floor((dist - b) / SEG); i < e; i++) if (sAt(i) || Math.abs(eAt(i + 1) - eAt(i)) > sl * SEG) return false;
  return true;
}
let calmT = 0;
S.calm = function(on){ if (on) calmT = Math.max(calmT, GAIT.gap); return calmT; };
S.CALM = GAIT.gap;
function updGait(s, dt, dist){
  const v = dt > 0 ? (dist - gait.pd) / dt : 0; gait.pd = dist;   // v：這一格一秒走幾公尺
  if (calmT > 0) calmT -= dt;
  const G = GAIT, stam = s.stam == null ? 100 : s.stam, lvl = stam < G.veryTired ? 2 : stam < G.tired ? 1 : 0;
  if (lvl !== gait.lvl) { gait.tB = lvl ? Math.min(gait.tB, rnd(G.breath[lvl])) : rnd(G.breath[1]); gait.lvl = lvl; }
  // 長按快走、休息、睡覺、快到山頂、東峰岩溝（戴頭盔那段）都不停下來做動作
  const free = !s.boost && !s.rest && !s.sleep && (s.frac == null || s.frac < 0.985) && !(helmetFrom != null && dist >= helmetFrom) && dist > 15;
  if (gait.act) { if (!gait.hold) gait.at += dt; if (!free || gait.at >= gait.dur) { gait.act = null; S.calm(true); } }
  else if (free && hero.mv > 0.6) {
    gait.tB -= dt; gait.tH -= dt; gait.tI -= dt;
    const hot = !isNight && !isRain && !isSnow && !isFog && sunVis > 0.6, side = lookAhead(dist);
    if (side) gaitStart('hiker_look', rnd(G.lookDur), side < 0);   // 圖是往右看：景在左邊就鏡射
    else if (lvl && gait.tB <= 0) { gaitStart('hiker_breath', rnd(G.breathDur)); gait.tB = rnd(G.breath[lvl]); }
    else if (gait.tI <= 0 && calmT <= 0) { const wipe = !drinkOk(dist) || Math.random() < G.wipe[0] + (hot ? G.wipe[1] : 0) + (hero.stair > 0.3 ? G.wipe[2] : 0); gaitStart(wipe ? 'hiker_wipe' : 'hiker_drink', wipe ? rnd(G.idleDur) : G.drinkDur); gait.tI = rnd(G.idle); }
    else if (gait.tH <= 0 && calmT <= 0 && stam >= G.happy && hero.stair < 0.2 && Math.abs(hero.turn) < 0.2) { if (!(RMOT && RMOT.matches)) gaitStart('hiker_hop4', G.hopDur); gait.tH = rnd(G.hop); }
  }
  // 前進速度：做動作時停下來，累了慢慢走；長按快走照原本的速度。慢慢變，不會一下子停住
  const cad = hero.stepL ? stairK(hero.stepL) : 1;   // 階梯：每秒踩 stairHz 階（每座山一樣），一步踩一階
  const up = 1 - (1 - G.upPace) * hero.up;   // 上坡越陡走越慢
  // 停下來做動作：剛開始那一格問 3D 登山客停在哪裡兩腳剛好靠在一起（hx，沿路公尺；沒有就照原本的減速），先照常走，到了再用一樣的快慢減速，剛好停在那裡
  if (!gait.act) { gait.hx = null; gait.ask = gait.hold = false; } else if (!gait.ask) { gait.ask = true; const F = SX.full3d, x = F && F.haltAt && v > 0.05 && v < 6 ? F.haltAt(dist, v, G.stopW) : null; gait.hx = x; gait.hold = x != null; if (x != null) gait.hw = Math.max(G.stopW, v / (x - dist)); }   // hold：還在走向停點、沒開始減速，動作的時間先不算；一開始減速就放掉，之後不再回頭（不拿「走多快」去猜到了沒：停住以後會永遠猜成還沒到）
  if (v < 0) { gait.hx = null; gait.hold = false; }   // 位置被往回拉：原本的停點不算了，直接就地停下
  const tg = gait.act && gait.hx == null ? 0 : (s.boost ? 1 : G.pace[lvl]) * cad * up, p0 = gait.pace;
  gait.pace += (tg - gait.pace) * Math.min(1, dt * G.stopW);
  if (gait.hx != null) { if (v > 0.02 && p0 > 0.02) gait.vf = v / p0; const left = gait.hx - dist, top = left > G.stopAt ? left * gait.hw / gait.vf : 0; if (top <= gait.pace) { gait.hold = false; gait.pace = top; } }   // vf：pace 是 1 的時候一秒走幾公尺
  // 長按：平路一部分靠步子變大（far1，flatCycle 也乘它），一部分靠踩快一點（gait.fast）；階梯只靠踩快一點（最多每秒 stairMax 階）。前進速度乘同樣這兩個數字，一起慢慢變
  hero.far1 += ((s.boost && !gait.act && !hero.stepL ? GAIT.farK : 1) - hero.far1) * Math.min(1, dt * 6);
  gait.fast += ((!s.boost ? 1 : !hero.stepL ? (gait.act ? 1 : fastFlat()) : vRef > 0 ? clamp(G.stairMax * hero.stepL / (vRef * cad), 1, SX.BOOST) : 1) - gait.fast) * Math.min(1, dt * 6); gait.boost = !!s.boost;
  if (gait.k < 1) gait.k = Math.min(1, gait.k + dt / G.fade);
  gaitMode(dt, dist, stam);
}
// 現在用哪一種走路圖：階梯 > 真的彎道 > 累了 > 一般。每種都有進出兩個門檻，換了以後至少用 GAIT.hold 秒
const BEND_WIN = [-4, 0];   // 彎道判斷看哪幾段：腳下往回 4 段（約 6 公尺）到腳下
function gaitMode(dt, dist, stam){
  const G = GAIT, walking = hero.mv > 0.6 && !gait.act;
  gait.modeT += dt;
  const stair = hero.stair > (gait.mode === 'stairs' ? G.stairOut : G.stairIn);
  gait.tired = stam < G.tired + (gait.tired ? G.tiredOut : 0);
  // 彎道：腳下往前 8 公尺的平均彎度（跟轉彎傾身同一段路），超過門檻而且連續走了 bendHold 秒才算；階梯段、系統設定減少動態都不算
  // 看腳下和剛走過的幾段（BEND_WIN），不看前面：人真的走進彎道才換斜身圖（2026-11-24 回報還沒進彎就先斜了）
  const si = Math.floor(dist / SEG); let kc = 0; for (let q = BEND_WIN[0]; q <= BEND_WIN[1]; q++) kc += cAt(si + q); kc /= BEND_WIN[1] - BEND_WIN[0] + 1;
  const bendOn = gait.mode === 'turn', ak = Math.abs(kc), flat = hero.stair < 0.1 && !(RMOT && RMOT.matches);
  if (walking && flat && ak > (bendOn ? G.bendOut : G.bendIn)) gait.bendT += dt; else if (!bendOn || ak < G.bendOut || !flat) gait.bendT = 0;
  const want = stair || (gait.mode === 'turn' && hero.stair >= 0.1) ? 'stairs' : gait.bendT >= G.bendHold ? 'turn' : gait.tired ? 'tired' : 'walk';
  // 走上階梯時轉身圖馬上換掉（階梯上不轉身）；轉身圖畫的是往右前方：左彎鏡射（換上的那一刻決定，彎完以前不會翻面）
  if (want !== gait.mode && (gait.modeT >= G.hold || (want === 'stairs' && gait.mode === 'turn'))) { gait.mode = want; gait.modeT = 0; gait.modeF = kc < 0; }
  // S 形彎：還在彎道模式、但腳下已經是反方向的彎（超過 bendIn）就馬上換邊（交叉淡換），不會左彎之後的右彎還斜向左邊
  else if (gait.mode === 'turn' && want === 'turn' && (kc < 0) !== gait.modeF && ak > G.bendIn) { gait.modeF = kc < 0; gait.modeT = 0; }
}
S.pace = function(){ return gait.pace * hero.far1 * gait.fast / (gait.boost ? SX.BOOST : 1); };   // 遊戲長按時已經乘了 SX.BOOST，這裡換成現在真的快幾倍
// 測試用：這座山整條路因為上坡和爬階梯變慢，畫面開著時要多花幾 %（不算階梯、不算慢慢變的過渡）
S.upStat = function(){ let a = 0, b = 0; for (let i = 0; i < N; i++) { const rise = eAt(i + 1) - eAt(i), st = sAt(i) === 1 && rise > 0, gr = st ? 0 : (eAt(i + 3) - eAt(i)) / (3 * SEG), u = clamp(gr / GAIT.upFull, 0, 1), ns = st ? stepsOf(rise) : 0; a += 1; b += 1 / ((1 - (1 - GAIT.upPace) * u) * (st ? stairK(SEG / (ns * stairSteps(ns))) : 1)); } return Math.round((b / a - 1) * 1000) / 10; };
S.gait = function(){ return { g:gait, stair:hero.stair, turn:hero.turn, mv:hero.mv, ph:hero.ph, stepL:hero.stepL }; };   // 測試掛鉤：看現在的步態、把計時器歸零來測試各種動作
// 現在要用哪一張走路圖、要不要鏡射（寫在 gait.sid、gait.sf；每格都會跑，不產生新的陣列、字串）
const RAIN_OF = { hiker_turn16:'hiker_rain_turn16', hiker_tired_step8:'hiker_rain_tired_step8', hiker_stairs10:'hiker_rain_stairs10', hiker_stairs16:'hiker_rain_stairs16', hiker_stairs8:'hiker_rain_stairs8', hiker_tired_walk8:'hiker_rain_tired_walk8' };   // 下雨天：有穿雨衣的版本就用
function rainy(id){ const r = RAIN_OF[id]; return isRain && r && ART.get(r) ? r : id; }
// 爬階梯用哪張圖：新的 10 格（hiker_stairs10：左腳 5 格、右腳 5 格）→ 16 格 → 舊的 8 格，有哪張用哪張；下雨天先挑有雨衣版的
const STAIR_SHEETS = ['hiker_stairs10', 'hiker_stairs16', 'hiker_stairs8'];
function stairSheet(){
  if (isRain) for (const id of STAIR_SHEETS) { const r = RAIN_OF[id]; if (r && ART.get(r)) return r; }
  for (const id of STAIR_SHEETS) if (ART.get(id)) return id;
  return null;
}
// 10 格爬階梯圖現在播第幾格（0～4 左腳上一階、5～9 右腳上一階）：一階的五格平均分在那一階裡，從這一階的起點（updHero 把步伐相位 STAIR_PLANT 對在一階的 STAIR_UP）開始。
// 停下來時用正在踩的那隻腳的「快撐直」那一格（這張圖沒有兩腳站齊的姿勢）
const STAIR_PLANT = 0.75;
// 小實驗（只有測試網址 ?lab=1 才開，玩家平常看不到）：爬階梯每一階身體先沉一下再撐上去（腳踩上去那一拍最低，LAB_DIP 公分）
const LAB = /[?&]lab=1/.test(location.search), LAB_DIP = 3;
const STAIR10_N = 5;
function stairs10Frame(){
  const t = hero.ph / Math.PI - STAIR_PLANT + STAIR_UP, st = Math.floor(t);
  return (hero.mv > 0.3 ? Math.min(STAIR10_N - 1, Math.floor((t - st) * STAIR10_N)) : STAIR10_N - 1) + (st & 1 ? STAIR10_N : 0);
}
// 走到某個位置時，階梯步伐的相位該是多少（跟 updHero 對自己做的一樣：一階的 STAIR_UP 對在 STAIR_PLANT）；這裡不是往上的階梯回 null。
// 隊友用：每個人照自己腳下那一階播格子，左右腳照「從登山口算起第幾階」輪流
let stairCum = null, stairCumOf = null;
function stairPhAt(dist){
  const si = Math.floor(dist / SEG), rise = sAt(si) === 1 ? eAt(si + 1) - eAt(si) : 0; if (!(rise > 0)) return null;
  if (stairCumOf !== stepF) { stairCumOf = stepF; stairCum = new Int32Array(N + 2); for (let i = 0, c = 0; i <= N; i++) { stairCum[i] = c; const r = sAt(i) === 1 ? eAt(i + 1) - eAt(i) : 0; if (r > 0) { const n = stepsOf(r); c += n * stairSteps(n); } } }
  const n = stepsOf(rise), u = (dist / SEG - si) * n * stairSteps(n);
  return Math.PI * (stairCum[si] + u - STAIR_UP + STAIR_PLANT);
}
function gaitSheet(){
  gait.sf = false;
  if (gait.act) { gait.sid = gait.act; gait.sf = gait.aflip; return; }
  // 一般走路：正背面十六格圖（WALK_DRY／WALK_RAIN），下雨天穿黃色雨衣
  const walk = isRain && ART.get(WALK_RAIN) ? WALK_RAIN : WALK_DRY;
  // 階梯、累了：重畫成正背面直直走的版本（雨天換雨衣版）；彎道：斜後方走路圖 hiker_turn16（往右前方、身體往彎道內側斜，左彎鏡射；雨天換雨衣版），跟一般走路同一個步頻、同一個步伐相位
  const m = gait.mode, id = m === 'turn' ? rainy('hiker_turn16') : m === 'stairs' ? stairSheet() : m === 'tired' ? rainy(ART.get('hiker_tired_step8') ? 'hiker_tired_step8' : 'hiker_tired_walk8') : null;   // 累了：彎腰拖步（右腳一步 7 格＋鏡射，art.js 的 TIRED14），雨天穿跟平路一樣的雨衣
  if (id && ART.get(id)) { gait.sid = id; gait.sf = m === 'turn' && gait.modeF; }
  else gait.sid = walk;
}
// 某張圖現在畫第幾格、畫多高：走路類跟著步伐相位（換圖時步伐接得上），小跳照動作進度，單張動作只有一格
// 斜身走路圖（hiker_turn16）每一排 8 格就已經是完整的左右兩步（量過每格兩腳張開的寬度：第 1、5、8 格最開），兩排幾乎一樣；
// 照 16 格播等於腳步快一倍、跟身體前進對不上，看起來會閃（2026-11-24 回報），所以只播第一排 8 格當一個完整步伐循環
const TURN_ROW = /_turn16$/;
function gaitDraw(c, id, flip, fl){
  const e = ART.get(id); if (!e) return false;
  let i = 0, h = SCALE.hero * 100 * (GAIT_H[id] || 1), dy = 0;
  if (/_hop4$/.test(id)) { i = id === gait.act ? Math.min(3, Math.floor(gait.at / gait.dur * 4)) : 3; h *= e.frames[i].h / e.frames[3].h; }   // 跳起來那格的外框含離地空隙：照站著那格的比例畫，人不會忽大忽小
  else if (/_breath$/.test(id)) h = SCALE.heroBreath * 100;
  else if (e.frames.length === 1) h = SCALE.heroPose * 100;
  else { i = /_stairs10$/.test(id) ? stairs10Frame() : walkFrame(TURN_ROW.test(id) ? 8 : e.frames.length); dy = -Math.abs(Math.sin(hero.ph)) * 1.5 * hero.mv; if (LAB && /_stairsd+$/.test(id)) dy += LAB_DIP * (1 + Math.cos(TAU * (hero.ph / Math.PI - STAIR_PLANT))) / 2 * hero.mv; }
  return artFrame(c, id, i, 0, dy, h, flip, fl);
}
function heroGait(c, s, t, fl){
  gaitSheet();
  if (gait.sid !== gait.cur || gait.sf !== gait.curF) { if (gait.cur) { gait.prev = gait.cur; gait.prevF = gait.curF; gait.k = 0; } gait.cur = gait.sid; gait.curF = gait.sf; }   // 換圖：記下上一張，交叉淡換
  const a0 = c.globalAlpha, k = gait.k;
  if (k < 1 && gait.prev) {   // 上一張慢慢淡掉、這一張很快浮上來（中間不會整個人變半透明）
    c.globalAlpha = a0 * (1 - k); gaitDraw(c, gait.prev, gait.prevF, fl);
    c.globalAlpha = a0 * Math.min(1, k * 2);
  }
  const ok = gaitDraw(c, gait.cur, gait.curF, fl);
  c.globalAlpha = a0;
  return ok;
}
function limb(c, x1, y1, qx, qy, x2, y2, w, lt, sh){
  c.beginPath(); c.moveTo(x1, y1); c.quadraticCurveTo(qx, qy, x2, y2);
  c.strokeStyle = INK; c.lineWidth = w + 3.6; c.stroke(); c.strokeStyle = sh; c.lineWidth = w; c.stroke();
  c.beginPath(); c.moveTo(x1 + w * 0.16, y1); c.quadraticCurveTo(qx + w * 0.16, qy, x2 + w * 0.16, y2); c.strokeStyle = lt; c.lineWidth = w * 0.56; c.stroke();
}
// f：腳往前(+)／往後(-)；lift：擺動中抬起的高度
function leg(c, side, f, lift){
  const hx = side * 9, hy = -64, k = 1 - f * 0.07, fx = side * 10, fy = -f * 9 - lift * 6;
  limb(c, hx, hy, side * (11 + lift * 2), (hy + fy) / 2 - lift * 5 - (f > 0 ? f * 3 : 0), fx, fy - 12 * k, 13 * k, PANT_L, PANT_S);
  if (f < -0.15 && lift > 0.15) {           // 後腳抬起：看得到鞋底
    cel(c, pE(fx, fy - 7, 7.5 * k, 9.5 * k, side * 0.12), SOLE_L, SOLE_S, 1.5, -1.5, 2);
    c.strokeStyle = 'rgba(240,220,190,0.5)'; c.lineWidth = 1.3;
    for (let q = -1; q <= 1; q++) seg(c, fx - 4.5, fy - 7 + q * 4.5, fx + 4.5, fy - 7 + q * 4.5);
  } else cel(c, pR(fx - 7.5 * k, fy - 13 * k, 15 * k, 13 * k, 5 * k), BOOT_L, BOOT_S, 2, -1.5, 2);
}
function pole(c, side, hx, hy, fwd, lift){
  const tx = side * 37, ty = -fwd * 13 - lift * 4 + 1;
  c.strokeStyle = INK; c.lineWidth = 3.6; seg(c, hx, hy, tx, ty); c.strokeStyle = '#cfd4d8'; c.lineWidth = 1.8; seg(c, hx, hy, tx, ty);
  dot(c, tx + (hx - tx) * 0.08, ty + (hy - ty) * 0.08, 2.6, INK);
  c.strokeStyle = INK; c.lineWidth = 5.6; seg(c, hx, hy, hx + (tx - hx) * 0.13, hy + (ty - hy) * 0.13); c.strokeStyle = '#6a4a3c'; c.lineWidth = 3; seg(c, hx, hy, hx + (tx - hx) * 0.13, hy + (ty - hy) * 0.13);
}
function drawHat(c, y, tilt){
  c.save(); c.translate(0, y); c.rotate(tilt);
  cel(c, pE(0, 0, 30, 12.5, 0), HAT_L, HAT_S, 4, -2.5, 2.4);
  cel(c, pE(0, -6, 15.5, 11.5, 0), HAT_L, HAT_S, 3, -2.5, 2.2);
  c.beginPath(); c.ellipse(0, -3.5, 15.6, 8.5, 0, 0.12 * Math.PI, 0.88 * Math.PI);
  c.strokeStyle = INK; c.lineWidth = 5; c.stroke(); c.strokeStyle = '#c8553f'; c.lineWidth = 3; c.stroke();
  c.restore();
}
// 大背包（以背著時的座標畫：頂 -132、底 -49）
function drawPack(c, rain){
  cel(c, pR(-27, -64, 54, 15, 7.5), MAT_L, MAT_S, 2, -2, 2.2);                    // 睡墊
  c.strokeStyle = rgba(INK, 0.6); c.lineWidth = 1.2; c.beginPath(); c.ellipse(-21.5, -56.5, 3.2, 5, 0, 0, TAU); c.stroke();
  c.strokeStyle = INK; c.lineWidth = 4; seg(c, -11, -65, -11, -49.5); seg(c, 11, -65, 11, -49.5);
  c.strokeStyle = '#7a5a44'; c.lineWidth = 2; seg(c, -11, -65, -11, -49.5); seg(c, 11, -65, 11, -49.5);
  if (rain) {                                                                     // 雨衣罩住背包
    const p = new Path2D(); p.moveTo(-17, -134); p.lineTo(17, -134); p.quadraticCurveTo(34, -112, 35, -70); p.quadraticCurveTo(26, -64, 17, -69); p.quadraticCurveTo(8, -63, 0, -68); p.quadraticCurveTo(-9, -63, -18, -69); p.quadraticCurveTo(-27, -64, -35, -70); p.quadraticCurveTo(-34, -112, -17, -134); p.closePath();
    cel(c, p, PON_L, PON_S, 4, -3, 2.4);
    c.strokeStyle = rgba(INK, 0.35); c.lineWidth = 1.4; seg(c, -8, -120, -12, -76); seg(c, 10, -118, 14, -78);
    return;
  }
  cel(c, pR(21, -98, 11, 24, 4), BOT_L, BOT_S, 1.5, -1, 2); cel(c, pR(23, -103, 7, 6, 2), '#eef2f4', '#aab4bc', 1, -1, 1.8);   // 水壺
  cel(c, pR(19.5, -86, 13, 15, 3), BGP_L, BGP_S, 1.5, -1, 2);                     // 側袋
  cel(c, pR(-23, -124, 46, 62, 13), BAG_L, BAG_S, 4, -3, 2.4);                    // 主袋
  cel(c, pR(-24.5, -132, 49, 22, 10), LID_L, LID_S, 4, -2.5, 2.4);                // 頂蓋
  c.strokeStyle = INK; c.lineWidth = 5.4; seg(c, 0, -112, 0, -101); c.strokeStyle = '#7a5a44'; c.lineWidth = 3; seg(c, 0, -112, 0, -101);
  cel(c, pR(-3.5, -108, 7, 5, 1.2), '#d8dde0', '#9aa4ad', 0.8, -0.6, 1.4);
  cel(c, pR(-14, -98, 28, 26, 7), BGP_L, BGP_S, 2.5, -2, 2.2);                    // 前袋
  c.strokeStyle = rgba(INK, 0.55); c.lineWidth = 1.3; c.beginPath(); c.moveTo(-9, -90); c.quadraticCurveTo(0, -93, 9, -90); c.stroke();
  cel(c, pR(-30, -73, 60, 8, 4), '#8a664c', '#5e4436', 2, -1, 2);                 // 腰帶
  c.save(); c.translate(-24, -106); c.rotate(hero.mga);                          // 鋼杯吊飾
  c.strokeStyle = INK; c.lineWidth = 1.4; seg(c, 0, 0, 0, 9);
  c.beginPath(); c.arc(-6.5, 14, 3, Math.PI * 0.5, Math.PI * 1.5); c.lineWidth = 1.8; c.stroke();
  cel(c, pR(-5.5, 9, 11, 10, 2.5), MUG_L, MUG_S, 1.5, -1, 1.8);
  c.restore();
}
function heroWalk(c, t){
  const ph = hero.ph, mv = hero.mv, sn = Math.sin(ph), cs = Math.cos(ph), br = Math.sin(t * 2.2) * (1 - mv), rain = isRain;
  // 遠的（往前伸的）那隻腳先畫
  if (sn > 0) { leg(c, -1, sn * mv, Math.max(0, cs) * mv); leg(c, 1, -sn * mv, Math.max(0, -cs) * mv); }
  else { leg(c, 1, -sn * mv, Math.max(0, -cs) * mv); leg(c, -1, sn * mv, Math.max(0, cs) * mv); }
  c.save(); c.translate(sn * 1.6 * mv, -hero.lean * 3 + br * 0.6 - Math.abs(cs) * 1.6 * mv); c.rotate(sn * 0.022 * mv); c.scale(1, 1 - hero.lean * 0.035);
  const aL = -sn * mv, aR = sn * mv, hyL = -86 - aL * 6, hyR = -86 - aR * 6;     // 手與對側腳同步
  pole(c, -1, -28, hyL, aL, Math.max(0, -cs) * mv); pole(c, 1, 28, hyR, aR, Math.max(0, cs) * mv);
  cel(c, pR(-21, -127, 42, 64, 15), rain ? PON_L : JK_L, rain ? PON_S : JK_S, 4, -3, 2.4);
  limb(c, -19, -119, -28, -104, -28, hyL, 9.5, rain ? PON_L : JK_L, rain ? PON_S : JK_S); dot(c, -28, hyL, 4.4, SKIN); c.lineWidth = 1.6; c.strokeStyle = INK; c.stroke();
  limb(c, 19, -119, 28, -104, 28, hyR, 9.5, rain ? PON_L : JK_L, rain ? PON_S : JK_S); dot(c, 28, hyR, 4.4, SKIN); c.lineWidth = 1.6; c.strokeStyle = INK; c.stroke();
  cel(c, pE(0, -134, 9.5, 8.5, 0), HAIR_L, HAIR_S, 2, -2, 2);
  c.save(); c.translate(0, hero.py); c.rotate(-sn * 0.02 * mv); drawPack(c, rain); c.restore();
  drawHat(c, -147 + br * 0.4, sn * 0.03 * mv);
  c.restore();
}
function sitLegs(c){
  cel(c, pE(-20, -9, 16, 9, -0.2), PANT_L, PANT_S, 2, -2, 2.2); cel(c, pE(20, -9, 16, 9, 0.2), PANT_L, PANT_S, 2, -2, 2.2);
  cel(c, pE(-36, -5, 6.5, 5, 0), BOOT_L, BOOT_S, 1.5, -1, 2); cel(c, pE(36, -5, 6.5, 5, 0), BOOT_L, BOOT_S, 1.5, -1, 2);
}
function heroRest(c, t){
  const br = Math.sin(t * 2) * 0.8, lt = isRain ? PON_L : JK_L, sh = isRain ? PON_S : JK_S;
  c.strokeStyle = INK; c.lineWidth = 3.6; seg(c, -86, -2, -68, -104); seg(c, -92, -2, -80, -100);
  c.strokeStyle = '#cfd4d8'; c.lineWidth = 1.8; seg(c, -86, -2, -68, -104); seg(c, -92, -2, -80, -100);
  c.save(); c.translate(-58, 48); c.rotate(-0.05); drawPack(c, false); c.restore();      // 背包放在旁邊
  sitLegs(c);
  c.save(); c.translate(0, br);
  cel(c, pR(-21, -70, 42, 64, 16), lt, sh, 4, -3, 2.4);
  limb(c, -19, -60, -29, -42, -23, -24, 9.5, lt, sh);
  limb(c, 19, -60, 31, -50, 33, -37, 9.5, lt, sh); dot(c, 33, -37, 4.4, SKIN); c.lineWidth = 1.6; c.strokeStyle = INK; c.stroke();
  cel(c, pR(28, -49, 11, 11, 2.5), MUG_L, MUG_S, 1.5, -1, 1.8);
  for (let k = 0; k < 3; k++) { const yy = (t * 13 + k * 9) % 27; c.globalAlpha = (1 - yy / 27) * 0.55; dot(c, 33.5 + Math.sin(t * 2 + k * 2) * 3, -53 - yy, 2.6 + yy * 0.12, '#ffffff'); }   // 熱氣
  c.globalAlpha = 1;
  cel(c, pE(0, -77, 9.5, 8.5, 0), HAIR_L, HAIR_S, 2, -2, 2);
  drawHat(c, -90, Math.sin(t * 0.7) * 0.04);
  c.restore();
}
function heroSleep(c, t){
  const lt = isRain ? PON_L : JK_L, sh = isRain ? PON_S : JK_S;
  c.save(); c.translate(-44, 48); c.rotate(-0.04); drawPack(c, false); c.restore();      // 靠著背包睡
  sitLegs(c);
  c.save(); c.rotate(-0.24); c.translate(0, Math.sin(t * 1.4) * 0.8);
  cel(c, pR(-21, -70, 42, 64, 16), lt, sh, 4, -3, 2.4);
  limb(c, -19, -60, -28, -40, -21, -22, 9.5, lt, sh); limb(c, 19, -60, 28, -40, 22, -22, 9.5, lt, sh);
  cel(c, pE(0, -77, 9.5, 8.5, 0), HAIR_L, HAIR_S, 2, -2, 2);
  drawHat(c, -88, -0.22);
  c.restore();
  c.font = '700 16px ' + FONT; c.textAlign = 'center'; c.textBaseline = 'middle';
  for (let k = 0; k < 3; k++) {
    const p = (t * 0.45 + k / 3) % 1, z = 0.6 + p * 0.7;
    c.globalAlpha = Math.sin(p * Math.PI); c.save(); c.translate(8 + p * 30 + Math.sin(t * 2 + k) * 3, -104 - p * 44); c.scale(z, z);
    c.strokeStyle = INK; c.lineWidth = 3; c.strokeText('z', 0, 0); c.fillStyle = '#fff8e6'; c.fillText('z', 0, 0); c.restore();
  }
  c.globalAlpha = 1;
}
function dogLeg(c, x, yb, lift, k){ cel(c, pR(x - 3.4 * k, yb - 17 * k - lift, 6.8 * k, 17 * k, 3), DOG_L, DOG_S, 1.2, -1, 1.8); cel(c, pR(x - 3.8 * k, yb - 5 * k - lift, 7.6 * k, 5 * k, 2.4), CRM_L, CRM_S, 1, -0.8, 1.6); }
function dogBags(c, y){
  c.beginPath(); c.moveTo(-14, y); c.quadraticCurveTo(0, y - 7, 14, y); c.strokeStyle = INK; c.lineWidth = 4.4; c.stroke(); c.strokeStyle = '#7a5a44'; c.lineWidth = 2.4; c.stroke();
  cel(c, pR(-20, y - 3, 8.5, 12, 3), '#e0664a', '#a8433a', 1, -1, 1.8); cel(c, pR(11.5, y - 3, 8.5, 12, 3), '#e0664a', '#a8433a', 1, -1, 1.8);
}
function dogHead(c, y){
  cel(c, pP([-10, y - 3, -9.5, y - 15, -2.5, y - 8]), DOG_L, DOG_S, 1, -1, 1.8); cel(c, pP([10, y - 3, 9.5, y - 15, 2.5, y - 8]), DOG_L, DOG_S, 1, -1, 1.8);
  cel(c, pE(0, y, 10.5, 9.5, 0), DOG_L, DOG_S, 2.5, -2, 2);
  cel(c, pE(-9.5, y + 3.5, 3.2, 3, 0), CRM_L, CRM_S, 0.6, -0.6, 1.5); cel(c, pE(9.5, y + 3.5, 3.2, 3, 0), CRM_L, CRM_S, 0.6, -0.6, 1.5);
}
function drawDog(x, y, u, s, t){
  const c = ctx, mv = hero.mv, wag = Math.sin(t * (mv > 0.5 ? 9 : 13)) * 0.4;
  c.drawImage(SHADOW, x - 27 * u, y - 10 * u, 50 * u, 20 * u);
  c.save(); c.translate(x, y); c.scale(u, u);
  if (s.sleep) {                              // 趴下睡覺
    cel(c, pE(0, -9, 22, 10, 0), DOG_L, DOG_S, 3, -2, 2);
    cel(c, pE(15, -13, 6, 5.5, 0), CRM_L, CRM_S, 1.5, -1, 1.8);
    cel(c, pP([-27, -13, -26, -22, -20, -16]), DOG_L, DOG_S, 1, -1, 1.8); cel(c, pP([-17, -17, -13, -24, -10, -14]), DOG_L, DOG_S, 1, -1, 1.8);
    cel(c, pE(-19, -9, 10, 8.5, 0), DOG_L, DOG_S, 2, -2, 2);
  } else if (mv < 0.3) {                      // 坐下搖尾巴
    c.save(); c.translate(7, -6); c.rotate(wag); cel(c, pE(6, -2, 7.5, 6, 0), CRM_L, CRM_S, 1.5, -1, 1.8); c.restore();
    cel(c, pE(-11, -6, 7.5, 6.5, 0), DOG_L, DOG_S, 1.5, -1, 2); cel(c, pE(11, -6, 7.5, 6.5, 0), DOG_L, DOG_S, 1.5, -1, 2);
    cel(c, pE(0, -18, 13.5, 16, 0), DOG_L, DOG_S, 3, -2.5, 2);
    dogBags(c, -22); dogHead(c, -41 + Math.sin(t * 2.2) * 0.6);
  } else {                                    // 小跑步：對角腳同步
    const a = Math.sin(hero.ph * 2), l1 = Math.max(0, a) * 5, l2 = Math.max(0, -a) * 5, bob = Math.abs(Math.cos(hero.ph * 2)) * 1.4;
    dogHead(c, -43 - bob * 1.2);
    dogLeg(c, -8.5, -5, l2, 0.85); dogLeg(c, 8.5, -5, l1, 0.85);
    cel(c, pE(0, -25 - bob, 13.5, 12.5, 0), DOG_L, DOG_S, 3, -2.5, 2);
    dogLeg(c, -8, 0, l1, 1); dogLeg(c, 8, 0, l2, 1);
    dogBags(c, -28 - bob);
    c.save(); c.translate(1, -35 - bob); c.rotate(wag * 0.7); cel(c, pE(2, -5, 6.5, 6.5, 0), CRM_L, CRM_S, 1.5, -1.2, 1.8);
    c.strokeStyle = rgba(INK, 0.5); c.lineWidth = 1.2; c.beginPath(); c.arc(2, -5, 3, 0.5, 4.2); c.stroke(); c.restore();
  }
  c.restore();
}
// ───────── 一起爬的隊友：換一套衣服顏色，用同一套走路動畫畫在他實際走到的位置 ─────────
// 隊友的進度大約 10 秒才來一次：用前後兩次算出他的步調 v，中間照這個步調往前走（腳步跟著動），
// 再慢慢修正到「最新回報＋這段時間該走的路」，不會一下衝過去、再站著等下一次
const TAG_U = [0.12, 0.2];   // 隊友、山友的名牌：人在畫面上每公分幾像素（u）從 TAG_U[0] 到 TAG_U[1] 慢慢淡入（約 21～35 像素高的人）
const MATE_VMAX = 8;      // 估出來的步調最多幾公尺／秒（切到背景回來時間差很大，估太快就壓住）
const MATE_CATCH = 8;     // 落差幾秒路程內慢慢追：走快一點或慢一點（最慢 MATE_SLOW 倍、最快 MATE_FAST 倍），不會站著等、也不會衝過去
const MATE_SLOW = 0.4, MATE_FAST = 2.5;
const MATE_SNAP = 150;    // 差這麼多公尺（剛重連、隊友長按加速很久）就直接站過去；但只要他或要去的地方在畫面裡就不跳，用最快步調走過去
const MATE_OFF_A = 0.5;   // 離線隊友畫多透明（位置是估的）
const STRANGER_A = 0.55;  // 同山遇見的山友（不是隊友）畫多透明
// 隊伍出發站位：自己站在路中間（鏡頭跟著自己），隊友照入隊先後站好（social.js 給 slot 1～5；沒有 slot 的照舊）
// FORM[slot]＝[左右（-1 左、+1 右、0 正中間）, 前後幾公尺（+ 前、- 後）]：1 左前、2 右前、3 左後、4 右後、5 正後方
// 鏡頭在自己後面 HZ 公尺：後排只退一點點（不然站到鏡頭旁邊就淡掉、看不到），正後方那位再退一點
// 左右一直保持（路窄、階梯時往中間收，離路緣至少 FORM_EDGE，不站到草裡）；前後只在出發的前 FORM_FADE 公尺慢慢收掉，之後就是他真正走到哪（SX.mateGuess／回報的距離）
const FORM = [null, [-1, 1.6], [1, 1.6], [-1, -0.35], [1, -0.35], [0, -0.7]];
const FORM_LAT = 0.42, FORM_FADE = 30, FORM_EDGE = 0.3, FORM_STAIR = 0.75, FORM_BLOCK_A = 0.42;   // FORM_BLOCK_A：後面的隊友整個擋在自己身上時畫多淡
const formLon = mt => { const s = FORM[mt.slot], k = clamp(1 - mt.d / FORM_FADE, 0, 1); return s ? s[1] * k * k * (3 - 2 * k) : 0; };   // 前後差幾公尺（照他走了多遠平滑收掉）
let mates = [];
// list：[{ id, dist, name, rest, off, v, pet, ghost }]；pet＝隊友的寵物（好友好感 Lv3 以上才帶，跟著他走）；off＝離線（dist 是遊戲端估的位置、v 是估計的步調，每秒更新一次）
// ghost＝同山遇見的山友（半透明、只有名牌，點得到）；id 給聊天泡泡、打招呼、點人用
S.setMates = function(list){
  const now = performance.now() / 1000;
  mates = (list || []).map(m => {
    const key = m.id || m.name, old = mates.find(o => o.key === key), tg = Math.max(0, +m.dist || 0), rest = !!m.rest, off = !!m.off;
    const mt = { key, id: m.id || null, ghost: !!m.ghost, slot: FORM[m.slot] ? m.slot : 0, name: String(m.name || '山友').slice(0, 12), target: tg, d: old ? old.d : tg, rest, off, v: old ? old.v : 0, at: old ? old.at : now, pet: PET_H[m.pet] ? m.pet : null, seen: old ? old.seen : 0, sx: old ? old.sx : 0, sy: old ? old.sy : 0, ty: old ? old.ty : 0, u: old ? old.u : 0 };
    if (off) { mt.v = Math.max(0, +m.v || 0); mt.at = now; }   // 離線：步調由遊戲端估好（休息中、到山頂是 0）
    else if (old && old.off) { mt.v = old.v || hero.walkV; mt.at = now; }   // 剛上線：先照離線時的步調走，等下一筆回報再算他真正的步調，不會一上線就衝過去
    else {
      if (old && tg !== old.target) { mt.v = clamp((tg - old.target) / Math.max(1, now - old.at), 0, MATE_VMAX); mt.at = now; }
      if (!old || !mt.v) mt.v = hero.walkV;   // 還算不出他的步調（剛出現）：先照自己走路的速度走，不會站在原地等下一筆進度
    }
    if (rest) mt.v = 0;
    return mt;
  });
};
function stepMates(dt){
  const now = performance.now() / 1000, d0 = curS ? curS.dist || 0 : 0, seen = x => x > d0 - 5 && x < d0 + DRAW * SEG;   // seen：這個位置在畫面裡
  for (const mt of mates) {
    const aim = mt.target + mt.v * Math.min(now - mt.at, 15), gap = aim - mt.d;   // 估計他現在走到哪（最多往前估 15 秒，斷線時不會一直走下去）
    if (Math.abs(gap) > MATE_SNAP) {
      if (!seen(mt.d) && (!seen(aim) || gap < 0)) { mt.d = aim; continue; }   // 他本來就不在畫面裡：直接換過去
      if (gap < 0) continue;   // 看得到他、但他其實在後面：先站著等他追上，不往回走
      if (!seen(mt.d)) mt.d = Math.max(mt.d, d0 - 5);   // 他在鏡頭後面很遠：從鏡頭後面走進來，不會憑空冒出來
      mt.d += MATE_FAST * (mt.v || hero.walkV || 0.5) * dt; continue;   // 用最快步調走過去
    }
    if (!mt.v) { mt.d += Math.max(0, gap) * Math.min(1, dt / 2); continue; }   // 在休息：慢慢走到他停下的地方就站著
    mt.d += mt.v * clamp(1 + gap / (mt.v * MATE_CATCH), MATE_SLOW, MATE_FAST) * dt;   // 一直照他的步調走，只調快慢來追上（估過頭就走慢一點，不會停住再順移）
  }
  for (const mt of mates) mt.fd = mt.d + formLon(mt);   // 畫在哪：出發站位的前後差（前 FORM_FADE 公尺；登山口後面也有路，站得下）
}
// 隊友畫在他那一段的最後（比同一段的植物、道具近）；但跟自己同一段、又在自己前面的，要在畫自己之前先畫掉（pre＝這一格已經畫過）
function mateAhead(t){
  const z0 = (bG + jhG) * SEG;
  for (const mt of mates) { const fd = mt.fd != null ? mt.fd : mt.d, f = (fd - z0) / SEG; if (f > fhG && f < 1 && mt.seen !== talkF) { drawMate(mt, jhG, f, t, 1); mt.pre = talkF; } }   // seen：這一格已經在段落裡畫過（自己最後才畫的時候）就不再畫
}
function drawMate(mt, j, f, t, fade){
  if (ORB.on && !ORB.pass) { proj(j, f, false); orbPut(null, 0, 0, 1, -1, fade, gX, gZ).mt = [mt, j, f]; return; }
  const fd = mt.fd != null ? mt.fd : mt.d, d0 = curS ? curS.dist || 0 : 0, near = Math.abs(fd - d0) < 1.6;
  proj(j, f, false);
  const ms = Math.floor(fd / SEG), mf = fd / SEG - ms, rw = rwF(ms, mf), onSt = sAt(ms) === 1;   // 隊友腳下這段的路半寬、是不是階梯
  // 站在路的哪裡（公尺）：隊友照出發站位左右站開，路窄、階梯往中間收；正後方那位出發站位收完（前 FORM_FADE 公尺之後）又走到自己旁邊時才讓到右邊；同山的山友照舊
  const fl = FORM[mt.slot], lim = Math.max(0, rw - FORM_EDGE) * (onSt ? FORM_STAIR : 1);
  const lat = !fl ? (near ? 0.5 : -0.25) * rw : fl[0] ? clamp(fl[0] * FORM_LAT, -lim, lim) : near && mt.d >= FORM_FADE ? Math.min(0.5 * rw, lim) : 0;
  const sph = onSt ? stairPhAt(fd) : null;   // 隊友在往上的階梯上：站在自己那一階（跟自己一樣一階一階升上去，不是沿著斜線滑），步伐對自己腳下那一階
  const X = gx + lat * gs * (ORB.on ? ORB.c : 1), Y = sph != null ? HOR - (stairLift(pW[j], pW[j + 1], true, f, !!mt.rest) - camY) * gs : gy, u = gs / 100, na = clamp((gz - 1.2) / 1.6, 0, 1) * clamp((u - 0.06) / 0.04, 0, 1);   // 走到鏡頭旁邊、或遠到很小的時候慢慢淡掉，不會突然不見
  if (Y - 200 * u > H || na <= 0) return;   // 整個人（含名牌）都在畫面下緣以外才不畫
  fade *= na * (mt.off ? MATE_OFF_A : mt.ghost ? STRANGER_A : 1);   // 離線的隊友、同山遇見的山友半透明（名牌也是）
  if (fd < d0 && !mt.ghost) fade *= lerp(FORM_BLOCK_A, 1, clamp(Math.abs(X - hero.sx) / (60 * u), 0, 1));   // 站在自己後面（離鏡頭近）又擋到自己的隊友畫淡一點（跟擋在登山客前面的樹叢變透明一樣），自己一直看得到
  const sv = { ph:hero.ph, mv:hero.mv, lean:hero.lean, py:hero.py, mga:hero.mga };
  const cols = [JK_L, JK_S, BAG_L, BAG_S, LID_L, LID_S, HAT_L, HAT_S];
  JK_L = '#5f9fd6'; JK_S = '#3c6f9e'; BAG_L = '#9ac46a'; BAG_S = '#6a9446'; LID_L = '#86b45a'; LID_S = '#5c8a3e'; HAT_L = '#f2c94c'; HAT_S = '#c49a34';
  hero.ph = sph != null ? sph : mt.d / strideOf() * TAU + 1.3; hero.mv = mt.rest || mt.still ? 0 : 1; hero.lean = mt.rest ? 0 : 0.45; hero.py = 0; hero.mga = Math.sin(t * 2) * 0.3;
  ctx.globalAlpha = fade;
  footShadow(X, Y, u, 86, 34, SCALE.hero * 100, 1, j);
  ctx.save(); ctx.translate(X, Y); ctx.scale(u, u);
  try {
    LIT.on = true;   // 隊友跟自己一樣上光（逆光、輪廓光）
    const em = mt.id && emos[mt.id], pose = em && performance.now() - em.t < em.e.ms && em.e.pose && ART.get(em.e.pose) ? em.e : null;   // 同山的山友跟你打招呼：換上廣場那套揮手、鞠躬、歡呼圖
    const drawn = pose ? artFrame(ctx, pose.pose, 0, 0, 0, pose.poseCm, false) : heroArt(ctx, { rest:mt.rest, stair:onSt, frac:mt.still ? 1 : 0 }, t);   // still：合照時站著（山頂舉杖）；隊友不換色（整張換色調連臉和靴子都變色很怪），靠名牌分辨
    if (!drawn) on2D(function(c){ if (mt.rest) heroRest(c, t); else heroWalk(c, t); });
  } finally {
    LIT.on = false;
    ctx.restore();
    [JK_L, JK_S, BAG_L, BAG_S, LID_L, LID_S, HAT_L, HAT_S] = cols;
  }
  // 隊友的寵物（好感 Lv3）：跟自己的寵物一樣畫在他右邊，步伐照他走了多遠
  if (mt.pet) { LIT.on = true; try { drawPet({ pet:mt.pet, rest:mt.rest || mt.still }, X + 68 * u, Y - 6 * u, u, t, mt.d / petStride(mt.pet) * TAU); } finally { LIT.on = false; } }
  Object.assign(hero, sv);
  // 名牌（離線隊友的名牌只淡一點，字要看得清楚）
  if (mt.off || mt.ghost) ctx.globalAlpha = fade / (mt.off ? MATE_OFF_A : STRANGER_A) * 0.85;   // 同山的山友：人淡、名牌照樣看得清楚
  ctx.globalAlpha *= clamp((u - TAG_U[0]) / (TAG_U[1] - TAG_U[0]), 0, 1);   // 遠處很小的人不掛名牌（2026-11-24 回報：遠處半透明的小人頭上一塊清楚的白牌子，看起來像一塊小白牌浮在階梯中間）
  const ty = Y - (mt.rest ? 118 : 182) * u - 6, fs = clamp(22 * u, 9, 14);
  ctx.font = `${fs}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const tag = mt.off ? mt.name + '・離線' : mt.name, w = ctx.measureText(tag).width + 12;
  ctx.fillStyle = 'rgba(255,248,230,.92)'; ctx.strokeStyle = INK; ctx.lineWidth = 1.5;
  ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(X - w / 2, ty - fs * 0.8, w, fs * 1.6, fs * 0.8); else ctx.rect(X - w / 2, ty - fs * 0.8, w, fs * 1.6); ctx.fill(); ctx.stroke();
  ctx.fillStyle = INK; ctx.fillText(tag, X, ty + 0.5);
  ctx.globalAlpha = 1;
  // 記下這一格畫在哪：聊天泡泡畫在名牌上面、點同山的山友用（遠景快取那一次畫的位置會晚幾格，差幾像素）
  mt.seen = talkF; mt.sx = X; mt.sy = Y; mt.ty = ty - fs * 0.8; mt.u = u;
}
// ───────── 爬山聊天泡泡、同山山友打招呼 ─────────
// 規則（冒幾秒、對話框長相）跟廣場同一份：SX.plaza.bubble／SX.plaza.SAY_MS；動作表是 SX.plaza.EMO
const talk = {}, emos = {};   // talk：誰（隊友 id，自己是 'me'）說了什麼；emos：誰在做打招呼動作
let talkF = 1;                // 第幾格（每格 +1）
const SEEN_F = 8;             // 最近幾格內有畫到才算「在畫面裡」（遠的人畫進遠景快取，幾格才畫一次）
S.say = function(id, text){ talk[id] = { s:String(text || ''), t:performance.now() }; };
S.emote = function(id, k){ const e = SX.plaza && SX.plaza.EMO.find(x => x.k === k); if (e) emos[id] = { e, t:performance.now() }; };
// 這位隊友現在畫在畫面裡嗎（聊天時不在畫面裡就改在畫面邊緣提示）
function onScr(mt){ return mt.seen > 0 && talkF - mt.seen <= SEEN_F && mt.sx > 0 && mt.sx < W && mt.ty > 0 && mt.sy < H; }
S.mateSeen = function(id){ const mt = mates.find(m => m.id === id); return !!mt && onScr(mt); };
// 一格畫完、調色之後才畫泡泡（夜晚、霧裡字也看得清楚）；沒有人在說話時什麼都不做
function drawTalk(){
  const P = SX.plaza; if (!P) return;
  const now = performance.now();
  for (const id in talk) {
    const k = talk[id], age = now - k.t;
    if (age >= P.SAY_MS) { delete talk[id]; continue; }
    if (id === 'me') { P.bubble(ctx, k, k.s, age, hero.sx, hero.top - 4, true, W); continue; }
    const mt = mates.find(m => m.id === id);
    if (mt && onScr(mt)) P.bubble(ctx, k, k.s, age, mt.sx, mt.ty - 2, false, W);
  }
}
// ───────── 寵物：柴犬原樣；黑熊、石虎先用換色的四腳獸，藍鵲畫一隻跳著走的小鳥（之後換成 Gemini 美術） ─────────
const PET_COL = {
  bear:       ['#4a413c', '#2a2422', '#f1e6cf', '#c9b89a'],
  leopardcat: ['#d2a464', '#9a7040', '#fbf0dc', '#d8c2a0'],
};
// 寵物美術圖：pet_<id>_step8（一列八格，播放順序在 art.js PET_ORDER）；沒有就用舊的四格 pet_<id>_walk；柴犬也接受第一批的 shiba_walk／shiba_sit。高度單位公分
// 2026-11-24 回報寵物大小不一致（柴犬比黑熊大很多、藍鵲像一個藍色小人）：大小只寫在這裡，照真實比例 小黑熊 > 柴犬 ≈ 石虎 > 藍鵲（登山客 176 公分）；
// 藍鵲飛的時候翅膀張開，飛行圖畫 PET_FLY.k 倍高；坐著的圖都畫 PET_SIT 倍高（別的地方不准另外寫寵物的高度）
const PET_H = { bear:72, shiba:50, leopardcat:48, magpie:28, redgirl:100 }, PET_SIT = 0.95;   // 紅衣小女孩：六歲左右的小孩
// 寵物步伐：跟登山客一樣照「走了多遠」換格（腳不會在地上滑），節奏從登山客的步頻來：照這座山平常速度走時，登山客每秒走 GAIT.walkHz 步（半個循環），
// 寵物每秒走完「登山客的循環數 × 這個倍數」個循環（八格一輪）。小狗腿短步子碎、黑熊慢吞吞、石虎輕快；登山客累了、爬階梯變慢時寵物跟著慢
// （2026-11-24 回報寵物走路怪：以前每秒固定 0.85～1.25 輪，跟登山客的步伐不搭，柴犬看起來在原地狂踩）
const PET_GAIT = { shiba:1.7, bear:1.2, leopardcat:1.5, redgirl:1.6 };
// 藍鵲：在登山客右邊飛（約肩膀到頭的高度），一直拍翅膀、輕輕上下浮、左右飄；休息、睡覺時慢慢飛下來停在旁邊（pet_magpie_sit）
// x：比地上寵物的位置再往右幾公分；y：飛的時候圖的下緣離地幾公分（飛在登山客肩膀上方，看得出是鳥）；k：飛行圖畫 PET_H.magpie 的幾倍高（翅膀張開）；hz：每秒拍幾下翅膀（十二格一輪）；bob、drift：上下、左右飄幾公分，幾秒一輪；land：飛下來、飛回去要幾秒
const PET_FLY = { ids:{ magpie:1 }, x:-6, y:128, k:1.6, hz:2.1, bob:4, bobT:2.3, drift:5, driftT:5.5, land:1.2 };
const PET_IDS = {};   // 每隻寵物的圖名（第一次用到組一次，每格不產生新字串）
function petIds(id){
  return PET_IDS[id] || (PET_IDS[id] = { step:'pet_' + id + '_step8', stepR:'pet_' + id + '_rain_step8', walk:'pet_' + id + '_walk', walkR:'pet_' + id + '_rain_walk', sit:'pet_' + id + '_sit',
    fly:PET_FLY.ids[id] ? 'pet_' + id + '_fly12' : null, flyR:'pet_' + id + '_rain_fly12' });
}
// 寵物步伐相位：一個循環走幾公尺（這座山平常速度 ÷ 每秒循環數）
function petStride(id){ return (vRef > 0 ? vRef : 0.5) / (GAIT.walkHz / 2 * (PET_GAIT[id] || 1.5)); }
function petArt(s, x, y, u, t, ph){
  const id = s.pet, P = petIds(id);
  if (P.fly && petFly(s, P, x, y, u, t)) return true;
  const step = isRain && ART.get(P.stepR) ? P.stepR : ART.get(P.step) ? P.step : null;   // 下雨天：有穿雨衣的就用
  const walk = step || (isRain && ART.get(P.walkR) ? P.walkR : ART.get(P.walk) ? P.walk : (id === 'shiba' && ART.get('shiba_walk') ? 'shiba_walk' : null));
  if (!walk) return false;
  const sitting = hero.mv < 0.3 || s.sleep, h = PET_H[id] || 44;
  const sit = !sitting ? null : ART.get(P.sit) ? P.sit : (id === 'shiba' && ART.get('shiba_sit') ? 'shiba_sit' : null);   // 坐姿：pet_<id>_sit，柴犬也接受第一批的 shiba_sit
  if (LIT.on) { footShadow(x, y, u, 50, 20, h, 1, jhG); ctx.drawImage(CONTACT, x - 18 * u, y - 4 * u, 36 * u, 8 * u); }   // 登山畫面：影子跟著太陽；腳底再一小片接觸陰影
  else ctx.drawImage(SHADOW, x - 27 * u, y - 10 * u, 50 * u, 20 * u);   // 廣場
  ctx.save(); ctx.translate(x, y); ctx.scale(u, u);
  if (sit) artFrame(ctx, sit, 0, 0, 0, h * PET_SIT);
  else if (step) artFrame(ctx, step, sitting ? 0 : Math.floor(ph / TAU * ART.get(step).frames.length), 0, 0, h);
  else artFrame(ctx, walk, sitting ? 0 : Math.floor(hero.ph / TAU * 8), 0, 0, h);   // 舊的四格圖：一個步伐循環跑兩輪
  ctx.restore();
  return true;
}
// 會飛的寵物（藍鵲）：(x, y) 是停下來時站的地方；hero.fly 1＝在飛、0＝停好（updHero 慢慢變）。沒有飛行圖回 false（照舊用走路圖）
function petFly(s, P, x, y, u, t){
  const fly = isRain && ART.get(P.flyR) ? P.flyR : ART.get(P.fly) ? P.fly : null;
  if (!fly) return false;
  const F = PET_FLY, k = hero.fly, e = k * k * (3 - 2 * k), still = RMOT && RMOT.matches ? 0 : 1;   // e：飛下來的路線前後慢、中間快
  const sit = ART.get(P.sit) && k < 0.02 ? P.sit : null;
  if (sit) {   // 停好了：跟地上寵物一樣的坐姿和影子
    if (LIT.on) footShadow(x, y, u, 34, 14, PET_H.magpie, 1, jhG); else ctx.drawImage(SHADOW, x - 17 * u, y - 7 * u, 34 * u, 14 * u);
    ctx.save(); ctx.translate(x, y); ctx.scale(u, u); artFrame(ctx, sit, 0, 0, 0, PET_H.magpie * PET_SIT); ctx.restore();
    return true;
  }
  const bx = x + (F.x + Math.sin(t * TAU / F.driftT) * F.drift * still) * e * u, alt = (F.y + Math.sin(t * TAU / F.bobT) * F.bob * still) * e;
  // 影子在地上、不黏著鳥：飛越高越小越淡，往背光那邊偏一點
  const a0 = ctx.globalAlpha, sw = 44 - 14 * e, ox = (LIT.sunR ? -1 : 1) * 10 * e;
  ctx.globalAlpha = a0 * (1 - 0.3 * e); ctx.drawImage(SHADOW, bx + (ox - sw * 0.5) * u, y - sw * 0.2 * u, sw * u, sw * 0.4 * u); ctx.globalAlpha = a0;
  ctx.save(); ctx.translate(bx, y - alt * u); ctx.scale(u, u);
  artFrame(ctx, fly, Math.floor(t * F.hz * ART.get(fly).frames.length), 0, 0, PET_H.magpie * F.k);
  ctx.restore();
  return true;
}
// 紅衣小女孩（沒有美術圖時）：程式畫的背影，邊走邊輕輕上下、雨鞋一前一後
function drawGirl(x, y, u, s, ph){
  const H = PET_H.redgirl * u, walk = !(s.rest || s.sleep) && hero.mv > 0.3, sw = walk ? ph : 0, bob = walk ? Math.abs(Math.sin(ph)) * 2 * u : 0;
  if (LIT.on) footShadow(x, y, u, 40, 16, PET_H.redgirl, 1, jhG); else ctx.drawImage(SHADOW, x - 20 * u, y - 8 * u, 40 * u, 16 * u);
  on2D(function(){ ctx.save(); ctx.translate(x, y - bob); ctx.lineJoin = ctx.lineCap = 'round'; girlShape(ctx, H, sw); ctx.restore(); });
}
// 紅衣小女孩當夥伴：走在登山客後面一點（離鏡頭近一點、旁邊一點）；走一陣子會一閃不見，幾秒後從前面冒出來，再慢慢落回後面
// next 下一次不見是幾秒後 [最短, 最長]；out 淡出幾秒；gone 不見幾秒；back 從前面落回後面要幾秒；behind／ahead：(x 公分, y 公分, 大小倍數)
const GIRL = { next:[40, 90], out:0.35, gone:2.6, back:5, behind:[62, 16, 0.96], ahead:[30, -70, 0.8] };
const girlS = { at:-1, ph:0 };   // at：這一段開始的時間；ph 0 跟在後面、1 淡出、2 不見、3 從前面落回來
function girlPos(t, moving){
  const G = GIRL, R = RMOT && RMOT.matches;
  if (girlS.at < 0 || t < girlS.at) { girlS.at = t; girlS.ph = 0; girlS.wait = G.next[0] + Math.random() * (G.next[1] - G.next[0]); }
  const e = t - girlS.at, bh = G.behind, ah = G.ahead;
  if (girlS.ph === 0 && e > girlS.wait && moving && !R) { girlS.ph = 1; girlS.at = t; return girlPos(t, moving); }
  if (girlS.ph === 1) { if (e > G.out) { girlS.ph = 2; girlS.at = t; } return [bh[0], bh[1], bh[2], 1 - e / G.out]; }
  if (girlS.ph === 2) { if (e > G.gone) { girlS.ph = 3; girlS.at = t; } return [0, 0, 1, 0]; }
  if (girlS.ph === 3) { const k = Math.min(1, e / G.back), q = k * k * (3 - 2 * k); if (k >= 1) { girlS.ph = 0; girlS.at = t; girlS.wait = G.next[0] + Math.random() * (G.next[1] - G.next[0]); } return [ah[0] + (bh[0] - ah[0]) * q, ah[1] + (bh[1] - ah[1]) * q, ah[2] + (bh[2] - ah[2]) * q, Math.min(1, e / 0.4)]; }
  return [bh[0], bh[1], bh[2], 1];
}
// 3D 寵物（js/pet3d.js）：登山畫面自己帶的那一隻，走路和短暫停下用；坐著、睡覺看牠有沒有 3D 的動作（下面的 p3Can）；坐長椅、下雨（3D 沒有雨衣）、隊友的、廣場的照舊手繪。
// 位置照手繪：登山客右邊同一個地方、同一個大小；腳踩的地面跟畫面上的踏面同一套（stepsOf）。回 false 就照舊畫手繪的
// on：上一格就是 3D。能用 3D 的那一格就直接換（剛出發、走到一半才載好、雨停了、換回這隻寵物都一樣）：站到登山客右邊，登山客在走就從走路接上，不等登山客停下來
// free：休息、睡覺和起來跟上的這段，牠自己走（位置不跟著登山客）：x 離路中心幾公尺、psi 身體往右轉幾弧度；lay：姿勢由坐下、趴睡的動作擺；hand：上一格是手繪的坐著、睡著；at：在階梯旁邊坐下、睡覺時那個位置（p3Place），起來轉正以後才清掉；box：畫面上牠佔哪裡 [左, 右, 上]，對話框才不會蓋到牠
const P3D = { on:false, free:false, x:0, psi:0, lay:false, hand:false, lvl:0, go:0, to:0, over:false, at:null, box:null, cx:null, cv:0, cp:false, ct:false };   // cx：正在從登山客前面走到右邊，身體朝右轉幾弧度（null 還沒決定、0 不走或走完了）；cv：那時每秒幾公尺；cp：正在轉過去；ct：到右邊了，正在轉正
// 休息、睡覺時牠待在登山客旁邊、靠鏡頭這一側，斜著身體朝登山客，看得到側臉。sit 看下面的 p3SitX；sleep：[離路中心幾公尺, 在登山客前面幾公尺（負的＝靠鏡頭）, 身體往右轉幾弧度]，後腳的位置。
// go：登山客換成坐著（躺著）的同一格，牠換到離那裡幾公尺的地方走過去；halt：剩幾公尺開始停；clear：離路中心這麼遠就不擋登山客；lead：跑到登山客前面幾公尺才從前面換到右邊（整隻不會碰到他和登山杖）；v：自己走每秒幾公尺（跟著登山客的步速 SX.PACE）；
// yaw、k：最多轉幾弧度、每走 1 公尺最多轉幾弧度（踩著的腳才幾乎不動）；up：起來快幾倍（登山客一起來就是全速，牠要跟得上）；spin：起來時一邊把身體轉正，每秒幾弧度；wake：登山客快醒前幾秒先起來；run：落後時最多比登山客快幾成；far：前後這麼遠以內有階梯就直接站到定點（不走過去）；stair：階梯上 [離階邊至少幾公尺, 斜著走最多轉幾弧度, 坡度超過多少也照階梯的站法, 坐下的地方最多在登山客前面幾公尺, 登山客睡覺時背包外緣離路中心幾公尺]
// cross：坐在左邊起來時，馬上從登山客前面走到右邊。v：每秒最少、最多幾公尺；near：登山客（連登山杖）離牠至少幾公尺；pass：過了路中心幾公尺才算讓開；stand：站起來（或轉過去）要幾秒；spin：轉身每秒幾弧度；run：跑到前面去時最多比登山客快幾倍；k：換好邊把身體轉正，每走 1 公尺轉幾弧度；rear：階梯上轉到剩幾弧度時，前身先抬起來準備跳上一階（不然頭會頂進去）
const P3R = { sit:{ z:[1, 1.5], low:0.355, a:0.785, bag:0.7, gap:0.62, half:0.3, edge:0.15 }, sleep:[0.85, -0.6, -0.9], go:0.75, halt:0.28, clear:0.45, lead:1, v:0.4 * SX.PACE, yaw:0.9, k:0.35, up:3.8, spin:2.8, wake:3, run:0.5, far:[-2.5, 2.5], stair:[0.02, 0.4, 0.06, 2, 0.6], cross:{ v:[1.1, 2], near:0.55, pass:0.35, stand:0.35, spin:4, run:1, k:1.2, rear:1 } };
const p3G = {
  lin(x){ const q = x / SEG, i = Math.floor(q); return lerp(eAt(i), eAt(i + 1), q - i); },
  step(x){ const q = x / SEG, i = Math.floor(q), r = sAt(i) === 1 ? eAt(i + 1) - eAt(i) : 0; return r > 0 ? { i, r, n:stepsOf(r), f:q - i } : null; },
  stair(x){ return !!p3G.step(x); },
  lvl(x){ const s = p3G.step(x); return s ? eAt(s.i) + s.r * Math.floor(s.f * s.n) / s.n : p3G.lin(x); },
  edge(x){ const s = p3G.step(x), i = Math.floor(x / SEG); if (s) { const k = Math.floor(s.f * s.n); return [(s.i + k / s.n) * SEG, (s.i + (k + 1) / s.n) * SEG]; } return [p3G.stair((i - 0.5) * SEG) ? i * SEG : -1e9, p3G.stair((i + 1.5) * SEG) ? (i + 1) * SEG : 1e9]; },
};
const p3Lvl = s => s.sleep ? 2 : s.rest ? 1 : 0;   // 0 站著走著、1 坐下休息、2 睡覺
// 坐下的地方：石頭對面、登山客前面一點，離他的背包 gap 公尺，整隻才不會被休息面板蓋住、被背包擋住。回 { x 離路中心幾公尺, z 在登山客前面幾公尺, fit 路夠寬, ok 放得下 }，路太窄、下坡太陡就放不下
// sit 的 z：最近、最遠幾公尺（下坡時路面往下掉，要遠一點才高過面板）；low：腳底最多在地平線下面多少（畫面高的幾成，照面板最高的那種算）；a：身體往登山客轉幾弧度；bag：背包外緣離石頭中心幾公尺；half：牠坐著斜斜的從中間到外緣幾公尺；edge：可以超出路緣幾公尺
function p3SitX(s){
  const q = s.dist / SEG, i = Math.floor(q), rw = rwF(i, q - i), P = P3R.sit, x = rw - REST.in - P.bag - P.gap - P.half, g = p3G.lin(s.dist);
  let z = P.z[0], low; while ((low = (CAMH + g - p3G.lin(s.dist + z)) * F / (HZ + z) > P.low * H) && z < P.z[1]) z += 0.1;
  const fit = x - P.half >= -rw - P.edge; return { x:REST.side * x, z, fit, ok:fit && !low };
}
// 手繪的寵物（腳邊有階梯、下雨）休息、睡覺時的位置跟 3D 的用同一組數字；坐下時站在前面那一階的中間，不會懸空。回 { x, y, k 每公尺幾像素 }（畫面上）；路太窄就回 null（留在原來的地方）
function petRestAt(s, gy){
  const q = s.dist / SEG, i = Math.floor(q), P = P3R.sit;
  if (s.sleep) { const x = P3R.sleep[0]; return x + P.half <= rwF(i, q - i) + P.edge ? { x:gx + x * gs, y:gy, k:gs } : null; }
  const at = p3SitX(s); if (!at.fit) return null;
  let d = s.dist + at.z; if (p3G.stair(d)) { const e = p3G.edge(d); if (e[0] > d - SEG && e[1] < d + SEG) d = (e[0] + e[1]) / 2; }
  const z = HZ + d - s.dist, j = clamp(d / SEG - bG, 0, DRAW), a = Math.floor(j), bend = lerp(pW[a], pW[a + 1], j - a) - p3G.lin(d), k = F / z;
  return { x:W / 2 + (p3Mid(z) + at.x - camX) * k, y:HOR - (p3G.lvl(d) + bend - camY) * k, k };
}
// 坐下、睡覺的位置和轉多少。旁邊沒有階梯也不陡：照 p3SitX、sleep。有階梯：整隻放在同一階裡面，階面不夠深就多轉一點，最多橫著；面板會蓋到就再往前一階（最多到 z 公尺）。
// 回 { x, s 後腳中間在哪裡, a 轉幾弧度, mid 放牠的中間在哪裡, hind 轉正以後後腳站哪裡（階面淺就靠後面，前面留給頭）, gd 牠腳下的地面（照身體轉的方向量，身體才貼著坡） }；放不下回 null
function p3Place(s, lvl){
  const R = P3R, P = R.sit, at = lvl > 1 ? null : p3SitX(s), [x0, z0, a0] = at ? [at.x, at.z, P.a * REST.side] : R.sleep; let step = false;
  for (let x = R.far[0]; x <= R.far[1]; x += SEG / 4) step = step || p3G.stair(s.dist + x); const near = step || Math.abs(p3G.lin(s.dist + 1) - p3G.lin(s.dist - 1)) / 2 > R.stair[2];
  if (!near) return at && !at.fit ? null : { x:x0, s:s.dist + z0, a:a0, gd:null };
  const b = SX.pet3d.box(lvl), L = b[3] - b[1], B = b[2] - b[0], mz = (b[1] + b[3]) / 2, mx = (b[0] + b[2]) / 2, q = s.dist / SEG, i = Math.floor(q), rw = rwF(i, q - i), sg = Math.sign(a0), turn = a => [mz * Math.sin(a) + mx * Math.cos(a), mz * Math.cos(a) - mx * Math.sin(a)], t0 = turn(a0), side = !at && step;   // side：睡在登山客同一階、背包外側（往下一階會太低，被下面的字蓋住）；路窄放不下就睡上一階、靠路邊
  for (let d = side ? s.dist : s.dist + z0 + t0[1], n = 0; n < 9; n++) {
    const e = p3G.edge(d); let k = Math.abs(a0), deep; while ((deep = L * Math.cos(k) + B * Math.sin(k) + 2 * R.stair[0]) > e[1] - e[0] && k < Math.PI / 2) k = Math.min(Math.PI / 2, k + 0.05);
    if (deep > e[1] - e[0]) return null;
    const a = k * sg, t = turn(a), c = clamp(d, e[0] + deep / 2, e[1] - deep / 2), half = (L * Math.sin(k) + B * Math.cos(k)) / 2, hi = at ? rw - REST.in - P.bag - half : rw + P.edge - half, lo = !side ? half - rw - P.edge : n ? hi : R.stair[4] + half;
    if (lo > hi) { if (!side) return null; d = Math.min(e[1] + 0.05, s.dist + R.stair[3] / 2); continue; }
    if (at && c < s.dist + R.stair[3] && (CAMH + p3G.lin(s.dist) - p3G.lvl(c)) * F / (HZ + c - s.dist) > P.low * H) { d = e[1] < 1e8 ? e[1] + 0.05 : d + 0.2; continue; }
    const m = (at ? REST.side : 1), x = m * clamp(m * (x0 + t0[0]), lo, hi) - t[0], hs = c - t[1], on = p3G.stair(c);
    return { x, s:hs, a, step, ...p3Tread(c, e, b[3], on) };
  }
  return null;
}
// 整隻待在中間 c 這一階（e 階邊、front 頭在後腳前面多遠）：gd 站著、坐著時腳下的地面，walk 橫著走時用的（同一階，當平地走）
function p3Tread(c, e, front, on){
  const lv = p3G.lvl(c), w = SX.pet3d.state.W, g = on ? () => lv : v => p3G.lin(w.s + (v - w.s) * Math.cos(P3D.psi)), edge = () => [-1e9, 1e9];
  return { mid:c, hind:sp => Math.min(c - sp / 2, Math.max(e[0] + P3R.stair[0], e[1] - front)), gd:{ lin:g, lvl:g, stair:() => on, edge }, walk:{ lin:g, lvl:g, stair:() => false, edge } };
}
// 這一格的寵物可不可以用 3D（畫之前、轉視角、算牠擋住誰，三個地方都問這裡）：走路站著都可以；坐著、睡覺要 js/pet3d.js 說這隻有那個動作，而且那裡放得下（p3Place）；坐長椅還沒有
function p3Can(s){
  if (benchO) return false; const lvl = p3Lvl(s), E = SX.pet3d; if (!lvl) return true;
  const ok = !!(E && E.canRest && E.rest && E.canRest(s.pet, lvl) && p3Place(s, lvl));
  if (!ok) P3D.hand = true; return ok;
}
// 分兩步：pet3dGo 決定這一格能不能用 3D、把走路狀態往前算（一格只叫一次，轉不轉視角、第一視角都叫，步子才連續）；pet3dDraw 只管畫。
// 轉視角時（ORB.on）：位置、姿勢、踏面照沒轉過的鏡頭算好，再整隻換到轉過的鏡頭（跟地面網格同一套轉法），影子也照轉過的位置
function pet3dGo(s){
  const E = SX.pet3d; if (!E || GMK) return false;   // 測試用的地面遮罩（S.gmask）那一格畫手繪的，走路狀態留著
  if (!ctx.gpu || !ctx.hasDepth) return P3D.on = false;
  E.want(s.pet); if (isRain || !E.has(s.pet)) return P3D.on = false;
  const w = E.state.W, home = s.dist + HZ * (1 / (1 - 0.06 / CAMH) - 1);   // 手繪的腳底畫在登山客腳底往上 6 公分：換成在地面上往前多遠
  const lvl = p3Lvl(s); if (P3D.free && !lvl && home < w.s - 4 || lvl && P3D.hand) P3D.on = false;   // 換山、往回跳；或手繪坐著時 3D 才載好
  if (!P3D.on) {   // 拍照、暫停的那一格時間不動，腳還沒踩好，不換
    if (!(s.dt > 0)) return false; if (lvl || P3D.free) E.rest(0, lvl, true); P3D.free = P3D.lay = lvl > 0; P3D.psi = 0; P3D.x = p3Home(); P3D.lvl = lvl;
    P3D.at = null; w.reset(home); if (lvl) p3Spot(s, w, lvl, 0); else if (hero.mv > 0.3) w.enter('walk', 0); P3D.on = true;
  }
  P3D.hand = false; if (!(s.dt > 0)) return true;
  if (lvl !== P3D.lvl) { P3D.lvl = lvl; if (lvl) { if (P3D.lay) E.rest(0, 0, true); P3D.free = true; P3D.lay = false; p3Spot(s, w, lvl, lvl > 1 ? P3R.go : 0); } }
  if (P3D.free) p3Free(s, w, home, lvl); else w.step(s.dt, home, s.speed || 0, p3Go(s, w, home), p3G, !!s.boost);   // 最後一個：玩家正在長按（寵物照它決定走或小跑）
  return true;
}
const p3Home = () => 0.68 + hero.turn * TURN_X;   // 平常站在登山客右邊：離路中心幾公尺
const p3Stand = (w, g) => { w.gd = g; w.top = null; w.feet(g, 0); w.body(g, 0); };   // 照腳下的地面直接站好
// 牠站到離休息的地方還有 go 公尺的路上（走過去時身體慢慢轉到位）；go 0＝直接擺好
function p3Spot(s, w, lvl, go){
  const R = P3R, P = p3Place(s, lvl), end = P.a, n = 30; let x = P.x, z = P.s - s.dist, a = end; if (P.gd) go = 0;
  for (let i = 0; i < n * (go > 0 ? 1 : 0); i++) { x -= Math.sin(a) * go / n; z -= Math.cos(a) * go / n; a -= Math.sign(end) * R.k * go / n; }
  w.reset(s.dist + z); P3D.x = x; P3D.psi = a; P3D.to = end; P3D.go = go; P3D.at = P.gd ? P : null; P3D.cx = null; P3D.over = false; if (go > 0) w.enter('walk', 0); else p3Stand(w, P.gd || p3G);
}
// 休息、睡覺：走到要待的地方 → 停好 → 坐下（趴下）。起來：一邊起來一邊轉正 → 跟登山客同時往前走；在他左邊的話，先跑到前面再換到右邊 → 回到平常
// 登山客在走：要停下來做動作時，他走到開始減速的地方，寵物才一起停；牠離自己的停點還超過 halt 就再走一點
const p3Go = (s, w, home) => s.speed > 0.05 && (!gait.act || gait.hold || gait.hx != null && w.k !== 'idle' && gait.hx + home - s.dist - w.s > P3R.halt);
const p3Turn = (w, a) => { const c = SX.pet3d.state.D.span / 2, p = P3D.psi; P3D.x += c * (Math.sin(p) - Math.sin(a)); w.s += c * (Math.cos(p) - Math.cos(a)); P3D.psi = a; };   // 繞著身體中間轉
// 在左邊、登山客在走：能不能現在就從他前面走到右邊。回身體朝右轉幾弧度（階梯上橫著走，留在同一階；平路、斜坡斜著走，往前的速度跟登山客一樣），來不及就回 0（再往前跑一點）
function p3Cross(s, w){
  const C = P3R.cross, vh = s.speed || 0, c = SX.pet3d.state.D.span / 2, far = C.pass - P3D.x - c * Math.sin(P3D.psi) + c; if (P3D.x > -P3R.clear) return 0;
  if (!P3D.at || !P3D.at.step) { const v = P3D.cv = clamp(vh * 1.6, C.v[0], C.v[1]), a = Math.acos(Math.min(vh / v, 0.8)); return vh * C.stand > w.s - s.dist - C.near ? 0 : a; }
  P3D.cv = C.v[1]; return (far / C.v[1] + C.stand) * vh > w.s + c * Math.cos(P3D.psi) - s.dist - C.near ? 0 : Math.PI / 2;
}
// 跑到登山客前面、來得及了：平路斜著過去；階梯上等腳剛好都在地上，在這一階橫著過去
function p3Hop(s, w){
  const c = w.s + SX.pet3d.state.D.span / 2; if (!p3G.stair(c)) { for (let x = -0.5; x < 2; x += 0.25) if (p3G.stair(w.s + x)) return 0; return p3Cross(s, w); }   // 平路：附近沒有階梯才斜著走
  const e = p3G.edge(c), b = SX.pet3d.box(1), h = (b[2] - b[0]) / 2 + P3R.stair[0]; if (e[1] - e[0] < 2 * h) return 0;
  P3D.at = { step:true, ...p3Tread(clamp(c, e[0] + h, e[1] - h), e, b[3], true) }; const a = p3Cross(s, w); if (a && w.land()) return a; P3D.at = null; return 0;
}
function p3Free(s, w, home, lvl){
  const E = SX.pet3d, R = P3R, right = p3Home(), rel = w.s - s.dist, up = !lvl || s.wake != null && s.wake < R.wake;   // up：該起來了（登山客快醒了就先起來，走到他前面等）
  if (!lvl && P3D.lay && P3D.cx == null) { P3D.cx = p3Cross(s, w); P3D.ct = P3D.cp = false; }
  if (!lvl && !P3D.lay && !P3D.at && !P3D.cx && !P3D.over && P3D.x < -R.clear && (P3D.cx = p3Hop(s, w))) { P3D.cp = true; P3D.ct = false; }
  const spin = up && (P3D.lay && !(P3D.at && E.low()) || !P3D.lay && (w.k === 'idle' || P3D.at) && (Math.abs(P3D.psi) > 0.05 || P3D.at)); if (spin && !(P3D.cx && !P3D.lay)) p3Turn(w, P3D.psi - clamp(P3D.psi - (P3D.cx || 0), -R.spin * s.dt, R.spin * s.dt));
  const sp = E.state.D.span, pin = (v, gd) => { const a = P3D.at, s1 = w.s; w.step(s.dt, s1 + E.cfg.jump * 0.95, v, true, gd, false); const ds = Math.max(0, w.s - s1); w.s = s1 + clamp(lerp(a.mid, a.hind(sp), Math.cos(P3D.psi)) - s1, -0.6 * s.dt, 0.6 * s.dt); return ds; };   // pin：踏步，但前後留在這一階
  if (up && P3D.at && !(P3D.cx && !P3D.lay)) {   // 階梯上：先站起來，再在那一階轉正，然後開始走
    if (!P3D.lay && P3D.at.step && Math.abs(P3D.psi) < R.cross.rear) pin(R.v, p3G);
    else { w.s += clamp(lerp(P3D.at.mid, P3D.at.hind(sp), Math.cos(P3D.psi)) - w.s, -0.6 * s.dt, 0.6 * s.dt); p3Stand(w, P3D.at.gd); }
    if (!P3D.lay && Math.abs(P3D.psi) < 0.05) P3D.at = null;
  }
  if (P3D.lay && (P3D.lay = E.rest(up ? s.dt * R.up : s.dt, up ? 0 : lvl))) return;
  if (P3D.cx && P3D.at && !P3D.at.step) P3D.at = null;   // 沒有階梯的斜坡：跟平路一樣斜著走
  if (P3D.cx) {   // 照 p3Cross 的方向直直走過去，腳下還是同一階；到了右邊，階梯上原地踏步轉正，再接著往上走
    if (P3D.cp) { p3Turn(w, Math.min(P3D.cx, P3D.psi + R.cross.spin * s.dt)); if (P3D.psi > P3D.cx - 1e-6) P3D.cp = false; }   // 先轉過去
    const c = P3D.psi, at = P3D.at, s1 = w.s, rem = right - P3D.x - sp / 2 * Math.sin(P3D.psi), turn = at && (P3D.ct = P3D.ct || rem < 0.03);
    if (turn || rem > 0.1 || at) {
      if (at) {
        if (P3D.cp && w.ex > 0.5 && P3D.psi < R.cross.rear) w.ex = 1;   // 轉過去以前前身先不放下
        const ds = pin(turn ? R.v : P3D.cv, turn && P3D.psi < R.cross.rear ? p3G : at.walk);
        if (!turn) P3D.x += Math.sin(c) * ds; else { p3Turn(w, Math.max(0, P3D.psi - R.cross.spin * s.dt)); if (P3D.psi < 1e-6) { P3D.at = null; P3D.cx = 0; } }
      } else { w.step(s.dt, s1 + E.cfg.jump * 0.95, P3D.cv, true, p3G, true); const ds = Math.max(0, w.s - s1); w.s = s1 + Math.cos(c) * ds; P3D.x += Math.sin(c) * ds; }
      P3D.over = true; return;
    }
    P3D.cx = 0;
  }
  if (P3D.at && !P3D.lay && up) return;
  let tx = right, to = home, v = s.speed || 0, want, hurry = false; const go = p3Go(s, w, home), near = !lvl && !P3D.over && P3D.x < -R.clear;   // near：還沒換邊，快跑到前面去
  if (lvl && !up) {
    want = P3D.go > R.halt; v = R.v; to = w.s + 0.3;
    if (!want && w.k === 'idle' && (P3D.lay = E.rest(s.dt, lvl))) return;
  } else {
    if (rel < -HZ - 0.3) { w.reset(s.dist - HZ - 0.3); w.enter('walk', 0); }   // 登山客走很快、牠已經在鏡頭後面看不到：從畫面下緣跟上來
    if (lvl) { tx = P3D.x; to = s.dist + R.lead; want = to - w.s > 0.3; }   // 登山客還沒醒：在原本那一側走到他前面等（他一醒就是全速，牠起步要一下子）
    else if (P3D.x >= R.clear) want = go || home - w.s > 0.5;
    else { to = s.dist + R.lead + 0.35 + (near ? 1 : 0); if (near || rel < (P3D.over ? R.lead - 0.3 : R.lead)) tx = P3D.x; want = go || tx === right; }   // 在左邊：先走到登山客前面，再從前面換到右邊；被追近就先往前、不再靠過去。開始換邊就走完，登山客停下來也不停在他正前方
    P3D.over = tx === right;
    if (want) { v = Math.max(v, R.v); const d = to - w.s; hurry = d > 0.6; v *= 1 + (near ? R.cross.run : R.run) * clamp((d - 0.3) / 0.6, 0, 1); }   // 落後就小跑跟上
    to = clamp(to, w.s - E.cfg.jump * 0.95, w.s + E.cfg.jump * 0.95);
  }
  const turnK = P3D.cx === 0 && P3D.over ? R.cross.k : R.k, s0 = w.s; w.step(s.dt, to, v, want, p3G, !!s.boost || hurry); const ds = Math.max(0, w.s - s0);
  P3D.go -= ds; const c = E.state.D.span / 2, p0 = P3D.psi, dx = tx - P3D.x - c * Math.sin(p0), p1 = p0 + clamp((lvl && !up ? P3D.to : Math.sign(dx) * Math.min(w.w ? R.stair[1] : R.yaw, Math.sqrt(1.6 * R.k * Math.abs(dx)), 4 * Math.abs(dx))) - p0, -turnK * ds, turnK * ds);   // 彎一定的弧度慢慢轉，剛好到位時轉正；繞著身體中間轉，踩著的腳才幾乎不動
  P3D.x += Math.sin(p1) * ds; p3Turn(w, p1);
  if (!w.w) w.s -= (1 - Math.cos(P3D.psi)) * ds;   // 斜著走：往前的路變少，腳才不會滑
  if (!lvl && Math.abs(P3D.x - right) < 0.005 && Math.abs(P3D.psi) < 0.01 && Math.abs(home - w.s) < 0.5) P3D.free = false;
}
const p3Mid = z0 => { const k = clamp(z0 / SEG + offG, 0, DRAW + (ORB.on ? OB : 0)), a = Math.floor(k); return lerp(pC[a], pC[a + 1], k - a); };   // 離鏡頭 z0 公尺那裡的路中心（還沒減 camX）
const p3Side = () => (P3D.free ? P3D.x : p3Home()) - camX;   // 離鏡頭中線往右多遠：轉視角時、自己走的時候用（平常跟傳進來的 x 同一個位置）
function pet3dDraw(s, x, y, u, t){
  const E = SX.pet3d, w = E.state.W, cam = s.dist - HZ, orb = ORB.on;
  const span = E.state.D.span, z = w.s - cam, q = clamp(w.s / SEG - bG, 0, DRAW + (orb ? OB : 0)), j = Math.floor(q), bend = pW[j] + (pW[j + 1] - pW[j]) * (q - j) - p3G.lin(w.s);
  const mid = p3Mid, side = orb || P3D.free ? p3Side() : (x - W / 2) * HZ / F - mid(HZ);
  const { paw, body } = E.place({ x:mid(z) + side, y:w.hB + bend - camY, z, yaw:-Math.atan2(mid(z + span) - mid(z), span) - (P3D.free ? P3D.psi : 0) }, z1 => p3G.lvl(z1 + cam) + bend - camY, orb ? { c:ORB.c, s:ORB.s, tx:ORB.tx, tz:ORB.tz, up:ORB.eye - CAMH } : null), at = v => [W / 2 + v[0] * F / v[2], HOR - v[1] * F / v[2], F / v[2] / 100, v[2]];
  // 影子（方向、濃淡跟登山客同一套）：身體底下一片，從後腳蓋到前腳；四隻腳底下各一小片，腳抬高就變淡
  const [b0, b1] = body.map(at), v = (b0[2] + b1[2]) / 2, a0 = ctx.globalAlpha;
  const dx = SHD.dx, dy = SHD.dy; if (orb) { SHD.dx = ORB.c * dx - ORB.s * dy; SHD.dy = ORB.s * dx + ORB.c * dy; ctx.depthAt(Math.min(b0[3], b1[3]) - 0.35); }   // 太陽不動、鏡頭在轉（跟路旁東西同一套）；影子比牠自己再往鏡頭伸一點，不被腳下的地面切掉
  footShadow((b0[0] + b1[0]) / 2, (b0[1] + b1[1]) / 2, v, orb ? 50 * Math.abs(ORB.c) + (Math.abs(b0[0] - b1[0]) / v + 26) * Math.abs(ORB.s) : 50, Math.abs(b0[1] - b1[1]) / v + 26, PET_H[s.pet], LOOK.shadow.hero, jhG);
  SHD.dx = dx; SHD.dy = dy; if (P3D.lay && !orb) { const m = (b0[0] + b1[0]) / 2; P3D.box = [m - 35 * v, m + 35 * v, Math.min(b0[1], b1[1]) - PET_H[s.pet] * PET_SIT * v]; }
  for (const f of paw) { const p = at(f.g); ctx.globalAlpha = a0 * clamp(1 - f.up / 0.1, 0, 1); for (let n = 0; n < 2; n++) ctx.drawImage(CONTACT, p[0] - 11 * p[2], p[1] - 4 * p[2], 22 * p[2], 8 * p[2]); } ctx.globalAlpha = a0;
  const col = (c, a) => [c[0] / 255, c[1] / 255, c[2] / 255, a];
  const lx = LIT.sunR ? 0.5 : -0.5, light = orb ? [ORB.c * lx - ORB.s * 0.43, 0.75, Math.abs(ORB.c * 0.43 + ORB.s * lx)] : [lx, 0.75, 0.43];   // 轉視角：光左右跟著轉，但一直從鏡頭這一面照過來，轉到正面臉才不會整張在暗處
  E.draw(ctx, [2 * F / W, 2 * F / H, 1 - 2 * HOR / H], { light, near:orb ? ORB.w1 : 0, back:col(LOOK.backCol, LIT.back), rim:col(LOOK.rimCol, LIT.rim) });
  return true;
}
function drawPet(s, x, y, u, t, ph){
  if (!s.pet) return;
  if (petArt(s, x, y, u, t, ph || 0)) return;
  if (s.pet === 'shiba') { on2D(function(){ drawDog(x, y, u * 0.98, s, t); }); return; }
  if (s.pet === 'magpie') { on2D(function(){ drawBird(x, y, u, s, t); }); return; }
  if (s.pet === 'redgirl') { drawGirl(x, y, u, s, ph || 0); return; }
  const pc = PET_COL[s.pet]; if (!pc) return;
  const keep = [DOG_L, DOG_S, CRM_L, CRM_S];
  [DOG_L, DOG_S, CRM_L, CRM_S] = pc;
  try { on2D(function(){ drawDog(x, y, u * (s.pet === 'bear' ? 1.12 : 0.92), s, t); }); } finally { [DOG_L, DOG_S, CRM_L, CRM_S] = keep; }
}
// 沒有美術圖時程式畫的角色（備用畫法）用到 Path2D、clip，WebGL 畫筆不做這些：
// 先畫在一張跟畫面一樣大的 2D 畫布（變換、不透明度照 WebGL 畫筆現在的），再整張貼上。Canvas 2D 時直接畫
let SCR = null;
function on2D(fn){
  if (!ctx.gpu) return fn(ctx);
  const gc = ctx, w = ocv.width, h = ocv.height, m = gc.m;
  if (!SCR || SCR.width !== w || SCR.height !== h) { free(SCR); SCR = mk(w, h); }
  const g = SCR.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, h); g.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
  g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.lineJoin = g.lineCap = 'round';
  let r; ctx = g;
  try { r = fn(g); } finally { ctx = gc; }
  gc.drop(SCR);   // 內容每次都不一樣：重新傳
  gc.save(); gc.setTransform(1, 0, 0, 1, 0, 0); gc.drawImage(SCR, 0, 0); gc.restore();
  return r;
}
function drawBird(x, y, u, s, t){
  const c = ctx, mv = hero.mv, hop = mv > 0.3 ? Math.abs(Math.sin(hero.ph * 1.5)) * 9 : Math.abs(Math.sin(t * 1.7)) * 2;
  c.drawImage(SHADOW, x - 16 * u, y - 6 * u, 30 * u, 12 * u);
  c.save(); c.translate(x, y - hop * u); c.scale(u, u);
  // 長尾巴（藍色帶白尖）
  c.save(); c.translate(0, -14); c.rotate(0.15 + Math.sin(t * 3) * 0.08);
  cel(c, pR(-3.2, -2, 6.4, 30, 3), '#3f73c9', '#2a4f94', 1, -1, 1.8); cel(c, pR(-3.2, 24, 6.4, 6, 3), '#ffffff', '#cfd6e0', 0.6, -0.6, 1.5);
  c.restore();
  cel(c, pE(0, -16, 10, 9, 0), '#4a84d8', '#2c58a2', 2, -1.5, 2);              // 身體
  cel(c, pE(-7, -16, 4, 7, 0.3), '#2c58a2', '#1f3f78', 1, -1, 1.6);             // 翅膀
  cel(c, pE(0, -27, 7, 6.5, 0), '#22252e', '#111318', 1.5, -1, 1.8);            // 黑色頭
  cel(c, pP([4.5, -27, 11, -25.5, 4.5, -24]), '#e2463a', '#a62c24', 0.6, -0.6, 1.5);   // 紅嘴
  c.fillStyle = '#ffe9a0'; c.beginPath(); c.arc(2.5, -28.5, 1.2, 0, TAU); c.fill();
  c.strokeStyle = '#e2463a'; c.lineWidth = 2.2; seg(c, -2.5, -8, -3.5, -1); seg(c, 2.5, -8, 3.5, -1);   // 紅腳
  c.restore();
}
// 走路循環的第幾格（n 格 = 一個完整步伐循環，四格或八格看美術圖）；停下來時用第一格
function walkFrame(n){ return hero.mv > 0.3 ? Math.floor(hero.ph / TAU * (n || 4)) : 0; }
// 用 Gemini 畫的登山客（以公分為單位畫在 (0,0) 腳底）；沒有圖就回 false
// fl：換衣服色調的濾鏡（隊友、廣場上的山友），自己是 undefined
const artRain = id => { const r = rainAct(id); return r !== id && ART.get(r) ? r : id; };   // 休息、睡覺這種一定要畫的：沒有雨衣版就先用原本的
function heroArt(c, s, t, fl, me){
  if (s.sleep) return artFrame(c, artRain('hiker_sleep'), 0, 0, 0, SCALE.heroSleep * 100, false, fl);
  if (s.rest && benchArt && ART.get('hiker_bench')) return artFrame(c, artRain('hiker_bench'), 0, 0, 0, SCALE.heroBench * 100, false, fl);   // 坐長椅（背對鏡頭，長椅在圖裡）
  if (s.rest) return artFrame(c, artRain('hiker_rest'), 0, 0, Math.sin(t * 2) * 0.8, SCALE.heroSit * 100, !!me && REST.side < 0, fl);   // 坐在路邊石頭上（圖是往右看：坐在左邊時鏡射）
  if (s.frac >= 0.999 && hero.mv < 0.3 && ART.get('hiker_summit')) return artFrame(c, artRain('hiker_summit'), 0, 0, 0, SCALE.heroSummit * 100, false, fl);   // 站上山頂：舉起登山杖歡呼
  if (me && hero.mv < 0.3 && helmetFrom != null && s.dist >= helmetFrom && ART.get('hiker_helmet')) return artFrame(c, artRain('hiker_helmet'), 0, 0, 0, SCALE.hero * 100, false, fl);   // 東峰岩溝停下來：戴頭盔站著
  if (me) return heroGait(c, s, t, fl);   // 自己：累了、上階梯、轉彎、停下來喝水看風景、開心小跳（隊友、廣場照舊用一般走路圖）
  const fw = s.face === 'front' ? 'hiker_front_walk8' : s.face === 'side' ? 'hiker_side_walk8' : null;   // 廣場：往鏡頭走用正面、往旁邊走用側面（plaza.js 決定方向、往左時整個人鏡射），停下來面向鏡頭
  if (fw && ART.get(fw)) return artFrame(c, fw, walkFrame(8), 0, -Math.abs(Math.sin(hero.ph)) * 1.5 * hero.mv, SCALE.hero * 100, false, fl);
  const st16 = s.stair ? stairSheet() : null;   // 隊友走到階梯段：用爬階梯圖（跟自己同一張）
  const walk = st16 || (isRain && ART.get(WALK_RAIN) ? WALK_RAIN : WALK_DRY);   // 下雨天穿黃色雨衣
  const e = ART.get(walk);
  return artFrame(c, walk, /_stairs10$/.test(walk) ? stairs10Frame() : walkFrame(e && e.frames.length), 0, -Math.abs(Math.sin(hero.ph)) * 1.5 * hero.mv, SCALE.hero * 100, false, fl);
}
const tintFilter = k => 'hue-rotate(' + (150 + k % 3 * 60) + 'deg)';   // 美術圖版本：隊友換個衣服色調，跟自己分得出來
// 登山客站的地面高度：階梯上腳踩住不動、後腳離開才升上去（stairLift），坐下時就坐在那一階
function heroGround(){
  const j = jhG, i = bG + j;
  return stairLift(pW[j], pW[j + 1], sAt(i) === 1, fhG, !!(curS && (curS.rest || curS.sleep)));
}
// 休息時坐的長椅：長椅在停下來的地方前面一點（遊戲走到長椅前 1 公尺停），找得到就坐在椅面上
function restBench(s, dist){
  if (!s.rest) return null;
  for (let i = 0; i < AP.length; i++) { const o = AP[i]; if (o.type === 'bench' && o.m >= dist - 0.5 && o.m <= dist + 3) return o; }
  return null;
}
let benchO = null;
// bx、by、bs：坐在長椅上時，椅面中間的畫面位置和那裡的比例（每公尺幾像素）；沒給就站在路中間
// bart：坐長椅的美術圖（hiker_bench：長椅、背包、登山杖都在圖裡），(bx, by) 是長椅腳底；沒有 bart 時 (bx, by) 是椅面（舊的長椅圖＋坐著的人）
// 登山客自己記成第 4 類（S.gmask([4]) 只留他：巡檢用來知道哪些點是登山客，不是地面）
function drawHero(s, t, bx, by, bs, bart){ const k0 = GMK ? GMK.k : 0; gmk(4); try { drawHeroBody(s, t, bx, by, bs, bart); } finally { gmk(k0); } }
function drawHeroBody(s, t, bx, by, bs, bart){
  mateAhead(t);   // 跟自己同一段、站在自己前面一點的隊友（出發站位的前排）先畫，不會蓋到自己
  proj(jhG, fhG, false);
  const onB = bx != null, sit = s.rest || s.sleep, rock = s.rest && !s.sleep && !onB, tn = onB || sit ? 0 : hero.turn;   // tn：轉彎時腳往內側偏（坐著不偏）；rock：坐在路邊石頭上
  const X = onB ? bx : rock ? gx + REST.side * (rwF(bG + jhG, fhG) - REST.in) * gs : gx + tn * TURN_X * gs, Y = onB ? by : HOR - (heroGround() - camY) * gs, u = (onB ? bs : gs) / 100;     // 角色座標單位：公分
  hero.sx = X; hero.sy = Y; hero.u = u; hero.top = Y - (bart ? SCALE.heroBench : sit ? SCALE.heroSit : SCALE.hero) * 95 * u;
  ctx.globalAlpha = 1;
  LIT.on = true; benchArt = !!bart;   // 自己和寵物照登山畫面的陽光上光（artFrame）
  let late = false; P3D.box = null;
  if (s.pet === 'redgirl' && !onB && !rock && !sit) { const g = girlPos(t, hero.mv > 0.3); if (g[3] > 0.01) { const a0 = ctx.globalAlpha; ctx.globalAlpha = a0 * g[3]; drawPet(s, X + g[0] * u, Y + g[1] * u - 6 * u, u * g[2], t, hero.pph); ctx.globalAlpha = a0; } }   // 紅衣小女孩：跟在後面、偶爾一閃不見從前面冒出來（girlPos）
  else if (!ORB.on && p3Can(s) && pet3dGo(s)) { if (!(late = P3D.free && SX.pet3d.state.W.s < s.dist - 0.25)) pet3dDraw(s, X + 68 * u, Y, u, t); }   // 牠比登山客靠鏡頭：等登山客畫好再畫，才不會被蓋住
  else if (!ORB.on) { const r = sit && !onB ? petRestAt(s, Y) : null, pu = r ? r.k / 100 : u; if (r) P3D.box = [r.x - 30 * pu, r.x + 30 * pu, r.y - (PET_H[s.pet] || 44) * PET_SIT * pu]; drawPet(s, bart ? X + REST.petBench * u : r ? r.x : rock ? X - REST.side * 70 * u : X + 68 * u, (r ? r.y : onB && !bart ? Y + SCALE.benchSeat * 100 * u : Y) - 6 * pu, pu, t, hero.pph); }   // 坐長椅：寵物在長椅旁邊；坐石頭：在靠路中間那一側、背包外面
  // 腳底影子：跨步時兩腳前後張開，影子前後拉長一點、左右縮一點；再疊一個貼著鞋底的小深影（坐在長椅上就只有椅面上一小片）
  const sd = sit ? 0 : Math.abs(Math.sin(hero.ph)) * hero.mv, sw = 86 * (1 - 0.06 * sd), sh = 34 * (1 + 0.3 * sd);
  const h3 = (!sit && !onB) || (bart && SX.full3d && SX.full3d.sits && SX.full3d.sits()) ? SX.full3d && SX.full3d.hero && SX.full3d.hero(s) : null;   // 3D 登山客（js/full3d.js）：畫好的人和他的影子；沒有就畫手繪的
  if (!sit && !onB) ORB.h3 = !!h3;
  hero.g3 = !!h3; hero.drew = true; if (h3 && h3.step) S.stepSound(s); if (h3 && h3.step && hero.dst) S.burst(h3.step.x, h3.step.y - 2, 'dust', 2);   // 3D 登山客：腳真正落地那一格、那隻腳的位置揚塵土
  if (h3) { /* 影子跟人畫在同一張（照兩隻腳和太陽方向） */ }
  else if (bart) footShadow(X, Y, u, 170, 46, SCALE.bench * 100, 1, jhG);   // 長椅連人一整片壓在地上
  else if (onB) ctx.drawImage(CONTACT, X - 34 * u, Y - 8 * u, 68 * u, 14 * u);
  else footShadow(X, Y, u, sw, sh, SCALE.hero * 100, LOOK.shadow.hero, jhG);   // 跟著太陽拉長，比一般影子深一點
  if (!sit && !h3) { ctx.drawImage(CONTACT, X - FOOT.w * 0.5 * u, Y - FOOT.h * 0.55 * u, FOOT.w * u, FOOT.h * u); ctx.globalAlpha = FOOT.a; ctx.drawImage(CONTACT, X - FOOT.w * 0.35 * u, Y - FOOT.h * 0.4 * u, FOOT.w * 0.7 * u, FOOT.h * 0.7 * u); ctx.globalAlpha = 1; }   // 鞋底下一小片深的接觸陰影（兩層：外圈淡、腳底最深），人才像踩在階梯上
  if (h3) { if (ctx.gpu) { ctx.fresh(h3.cv); if (g3On()) ctx.depthAt(ORB.on ? lerp(HZ - h3.near, 0, ORB.w1) : HZ - h3.near); } drawDust(); ctx.drawImage(h3.cv, 0, 0, h3.sw, h3.sh, h3.x, h3.y, h3.w, h3.h); if (ctx.gpu && g3On()) ctx.depthAt(DEPQ); if (late) pet3dDraw(s, X + 68 * u, Y, u, t); LIT.on = false; heroFront = !bart; return; }
  ctx.save(); ctx.translate(X, Y); ctx.scale(u, u * (1 - 0.05 * hero.stair * hero.mv));   // 爬階梯：身體往前傾，從背後看起來矮一點點
  heroDapUpd(t);   // 森林裡地上的光斑走到身上（只有自己）
  if (!heroArt(ctx, s, t, undefined, true)) on2D(function(c){ if (s.sleep) heroSleep(c, t); else if (s.rest) heroRest(c, t); else heroWalk(c, t); });
  ctx.restore();
  if (late) pet3dDraw(s, X + 68 * u, Y, u, t);
  LIT.on = false; LIT.dap = 0; benchArt = false;
  heroFront = !bart;   // 之後畫的都在登山客前面（坐長椅的整張圖本身就含長椅，不算）
}
let benchArt = false;   // 這一次畫的是坐長椅的美術圖（drawHero 叫 heroArt 時用）

// 給登山口廣場用：在別的畫布 c 的 (X, Y) 腳底畫一個登山客（u：每公分幾像素）
// p：{ ph 步伐相位, mv 0～1 走動程度, sit 坐下, tint 衣服色調（-1＝自己原色，0～2＝隊友那三種）, pet, flip }
const TINT_COLS = [['#5f9fd6', '#3c6f9e', '#9ac46a', '#6a9446', '#f2c94c', '#c49a34'], ['#9a7ad0', '#6c519c', '#e88a9a', '#b25a6a', '#f7e8c0', '#cfb38a'], ['#5fbfa0', '#3c8a72', '#e0a050', '#a8723a', '#e88a6a', '#b0583e']];
S.drawPerson = function(c, X, Y, u, p, t){
  if (!SHADOW) buildStatic();
  const keepCtx = ctx, keepRain = isRain, sv = { ph:hero.ph, mv:hero.mv, lean:hero.lean, py:hero.py, mga:hero.mga };
  const cols = [JK_L, JK_S, BAG_L, BAG_S, HAT_L, HAT_S];
  ctx = c; isRain = false;
  hero.ph = p.ph || 0; hero.mv = p.mv || 0; hero.lean = p.mv ? 0.3 : 0; hero.py = -Math.abs(Math.sin(hero.ph)) * 2 * hero.mv; hero.mga = Math.sin(t * 2 + (p.ph || 0)) * 0.3;
  try {
    if (p.tint >= 0) [JK_L, JK_S, BAG_L, BAG_S, HAT_L, HAT_S] = TINT_COLS[p.tint % 3];
    if (p.pet) drawPet({ pet:p.pet, rest:p.sit }, X + (p.flip ? -62 : 62) * u, Y - 4 * u, u * 0.95, t, hero.ph * 2);   // 廣場：寵物步伐跟著山友的步伐（一步兩個循環）
    c.drawImage(SHADOW, X - 48 * u, Y - 17 * u, 86 * u, 34 * u);
    c.save(); c.translate(X, Y); c.scale(p.flip ? -u : u, u);
    const fl = p.tint >= 0 ? tintFilter(p.tint) : undefined, s = { rest:!!p.sit, face:p.face };   // 美術圖版本：換衣服色調
    // p.pose：{ id, cm } 廣場打招呼的動作美術圖（揮手、鞠躬、歡呼），寵物和影子照樣畫
    const posed = p.pose && ART.get(p.pose.id) ? ART.drawFrame(c, p.pose.id, p.pose.i || 0, 0, 0, p.pose.cm, false, fl) : false;
    const drawn = posed || heroArt(c, s, t, fl);
    if (!drawn) { if (p.sit) heroRest(c, t); else heroWalk(c, t); }
    c.restore();
    if (posed) return p.pose.cm;
  } finally {
    ctx = keepCtx; isRain = keepRain; Object.assign(hero, sv);
    [JK_L, JK_S, BAG_L, BAG_S, HAT_L, HAT_S] = cols;
  }
  return p.sit ? 118 : 182;     // 頭頂高度（公分），給名牌和對話框對位
};
S.hashStr = hashStr;

// ═════════ 轉視角：以登山客為中心旋轉、第一視角（主人 2026-12-27） ═════════
// 只有立體地面（WebGL）的山、而且真的轉開了才走這裡；角度 0 時 orbOn 回 false，照原本那一套畫，一個像素都不變。
// 做法：地面網格在顯示卡裡整片繞著登山客轉（gl2d mesh 的 view）；路旁東西照原本的程式決定種在哪裡（proj 給的是沒轉過的位置），
// 記下真正的位置（orbAdd），再換算到轉過的鏡頭、由遠到近排好，先畫所有影子、再畫所有東西（一直面向鏡頭的手繪圖）
// drag：每像素轉幾弧度、高低幾公尺；eye：鏡頭離腳底多高的範圍（公尺）；clear：鏡頭和視線離地面至少多高；chest：視線要看得到的登山客高度；
// near：離鏡頭幾公尺內的東西慢慢淡掉；gap：鏡頭和登山客之間的東西離登山客還有幾公尺時開始淡
const ORBC = { drag:[0.0075, 0.012], eye:[0.5, 5.6], maxEye:8.5, clear:0.12, foot:0.05, w1:[0.05, 0.4], sun:[0.6, 1.65], ease:14, near:[0.9, 2.2], hide:0.1, gap:34, fpEye:1.58, fpF:0.8, fpHor:0.47, fpLook:[-260, 300], fpT:0.45, fpDrag:0.0045, haze:[9, 26], hem:110, rise:[50, 170], tuft:[0.4, 0.75], wall:0.85, riser:0.8, lamp:[0.2, 0.6], canopy:[0.2, 0.6], back:7, side:46, land:320 };
const ORB = { on:false, snap:false, fp:false, fpK:0, yawT:0, yaw:0, hT:0, h:0, lookT:0, look:0, w:1, up:0, d:HZ, c:1, s:0, tx:0, tz:0, m:[1, 0, 0, 0, 0, 0], h3:false, w1:0, hb:[0, 0, 0, 0], pb:[0, 0, 0, 0], pz:0, eye:0, kh:1, sun:1, pass:0, bg:false, trunk:false, prop:null, a0:0, a:0, h0:0, l0:0, vis:new Uint8Array(DRAW + OB + 3), lo:0, hi:0, it:[], ix:[], n:0, hor:0 };
let gX = 0, gZ = 0;   // 轉視角時 proj 記下的位置（沒轉過的鏡頭座標：右、前）
S.view = {
  drag:function(dx, dy){ if (!S.view.ok()) return false; ORB.yawT -= dx * (ORB.fp ? -ORBC.fpDrag : ORBC.drag[0]); if (ORB.fp) ORB.lookT = clamp(ORB.lookT + dy, ORBC.fpLook[0], ORBC.fpLook[1]); else ORB.hT = clamp(ORB.hT + dy * ORBC.drag[1], ORBC.eye[0] - CAMH, ORBC.eye[1] - CAMH); return true; },
  reset:function(){ const n = Math.round(ORB.yawT / TAU) * TAU; ORB.yawT -= n; ORB.yaw -= n; ORB.yawT = 0; ORB.hT = ORB.lookT = 0; },
  start:function(){ ORB.yawT = ORB.yaw = ORB.hT = ORB.h = ORB.lookT = ORB.look = ORB.fpK = ORB.up = 0; ORB.fp = false; },
  fp:function(on){ if (on != null && (!on || S.view.ok())) { ORB.fp = !!on; ORB.yawT = Math.atan2(Math.sin(ORB.yawT), Math.cos(ORB.yawT)); ORB.yaw = Math.atan2(Math.sin(ORB.yaw), Math.cos(ORB.yaw)); if (ORB.fp) { ORB.yawT = 0; ORB.lookT = 0; } } return ORB.fp; },
  ok:function(){ return !!g3On() && ORB.h3; }, get:function(){ return { yaw:ORB.yaw, h:ORB.h, fp:ORB.fp, on:ORB.a !== 0 || ORB.h0 !== 0 || ORB.fpK > 0, eye:ORB.eye, up:ORB.up, n:ORB.n }; },
  set:function(yaw, h, fp){ ORB.yaw = ORB.yawT = yaw; ORB.h = ORB.hT = h || 0; ORB.fp = !!fp; ORB.fpK = fp ? 1 : 0; ORB.look = ORB.lookT = 0; }   // 測試用：直接擺到某個角度
};
// 這一格要不要用轉過的鏡頭；休息、睡覺先慢慢轉回原本的視角，走起來再轉回玩家選的角度
function orbOn(s, dt){
  if (ORB.snap || !g3On() || GMK) return false;
  const e = Math.min(1, dt * ORBC.ease), hold = s.rest || s.sleep || benchO || !ORB.h3;   // 3D 的人還沒接上（或手機太慢退回手繪）也轉回背後：手繪的人只有背面
  ORB.yaw += (ORB.yawT - ORB.yaw) * e; if (Math.abs(ORB.yawT - ORB.yaw) < 1e-4) ORB.yaw = ORB.yawT;
  ORB.h += (ORB.hT - ORB.h) * e; if (Math.abs(ORB.hT - ORB.h) < 1e-3) ORB.h = ORB.hT;
  ORB.look += (ORB.lookT - ORB.look) * e;
  ORB.w = clamp(ORB.w + (hold ? -1 : 1) * dt / 0.7, 0, 1); ORB.fpK = clamp(ORB.fpK + (ORB.fp && !hold ? 1 : -1) * dt / ORBC.fpT, 0, 1);
  const w = ease01(ORB.w); ORB.a = Math.atan2(Math.sin(ORB.yaw), Math.cos(ORB.yaw)) * w; ORB.h0 = ORB.h * w;
  ORB.w1 = Math.max(ease01((Math.abs(ORB.a) - ORBC.w1[0]) / (ORBC.w1[1] - ORBC.w1[0])), ease01(ORB.fpK));   // 轉開多少：貼圖、淡掉擋住的東西這些跟原本不一樣的地方，頭 20 度裡慢慢換過去，不會一轉就跳
  return Math.abs(ORB.a) > 1e-3 || Math.abs(ORB.h0) > 4e-3 || ORB.fpK > 0;
}
const orbSide = () => ORB.on ? Math.abs(Math.sin(ORB.a)) * ORB.w1 : 0;   // 看側面看多少（0～1）
const orbFade = r => ORB.on ? 1 - ease01((Math.abs(ORB.a) - r[0]) / (r[1] - r[0])) : 1;   // 只給背後看的東西（頭燈的光、伸到頭上的樹枝）：轉開時慢慢淡掉
function orbTurn(w){ return ORB.on ? ORB.a / TAU * Math.max(1, Math.round(TAU * F / w)) * w : 0; }   // 遠景圖跟著轉：整圈剛好接回同一張
// 某個位置（沒轉過的鏡頭座標）的地面高度，跟網格畫的一樣
function orbGround(X, Z){
  const q = clamp(Z / SEG + offG, 0, DRAW + OB), j = Math.min(Math.floor(q), DRAW + OB), f = q - j, i = bG + j, d = X - (lerp(pC[j], pC[j + 1], f) - camX), ad = Math.abs(d), y = lerp(pW[j], pW[j + 1], f);
  return ad <= rwAt(i) ? y : y + g3Ht(i, f, d < 0 ? -1 : 1, ad);
}
function orbProj(j, f, flat){
  const X = pC[j] + (pC[j + 1] - pC[j]) * f - camX, Y = (flat ? pW[j] : pW[j] + (pW[j + 1] - pW[j]) * f) - camY, Z = (j - offG + f) * SEG;
  if (!ORB.pass) { gX = X; gZ = Z; gz = 1000; gs = F / (pZ[j] + (pZ[j + 1] - pZ[j]) * f); gx = W / 2 + X * gs; gy = HOR - Y * gs; return; }
  gz = Math.max(0.05, ORB.c * Z - ORB.s * X + ORB.tz); gs = F / gz; gx = W / 2 + (ORB.c * X + ORB.s * Z + ORB.tx) * gs; gy = HOR - Y * gs;
}
function orbPut(sp, yr, yg, m, sh, a, X, Z){
  const zp = ORB.c * Z - ORB.s * X + ORB.tz; let o = ORB.it[ORB.n]; if (!o) o = ORB.it[ORB.n] = {};
  o.sp = sp; o.z = zp; o.k = F / Math.max(zp, 0.05); o.x = W / 2 + (ORB.c * X + ORB.s * Z + ORB.tx) * o.k; o.yr = yr; o.yg = yg; o.m = m; o.sh = sh; o.a = a; o.mt = o.prop = o.ln = null; o.kind = 0; ORB.n++;
  return o;
}
// 路旁東西：x、y、sc 是照沒轉過的位置算的，換回公尺，再換到轉過的鏡頭
function orbAdd(sp, x, y, sc, sh, a){
  if (a < 0.01) return;
  const X = (x - W / 2) / gs, zp = ORB.c * gZ - ORB.s * X + ORB.tz; if (zp < 0.06) return;
  const k = F / zp, xs = W / 2 + (ORB.c * X + ORB.s * gZ + ORB.tx) * k, m = sc / gs, yr = (HOR - y) / gs, dw = sp.w * m * k, dh = sp.hm * m * k, ys = HOR - yr * k;
  if (offView(xs - dw * 0.5, ys - dh, dw, dh)) return;
  a *= orbHide(xs - dw * 0.5, ys - dh, xs + dw * 0.5, ys, zp);
  if (ORB.trunk) a *= clamp((dh - ys - 40 * U) / (50 * U), 0, 1);   // 只有樹幹的圖：頂端超出畫面上緣才看得到
  if (a < 0.01) return;
  const o = orbPut(sp, yr, (HOR - gy) / gs, m, sh, a, X, gZ); o.prop = ORB.prop;
}
// 擋在鏡頭和登山客中間的東西淡掉：貼著鏡頭的、畫面上蓋到（或快蓋到）登山客的。照離多遠連續變，不會突然不見
function orbHide(x0, y0, x1, y1, z){
  let k = clamp((z - ORBC.near[0]) / (ORBC.near[1] - ORBC.near[0]), 0, 1); const B = ORB.hb;
  if (ORB.d > 1.2 && z < ORB.d) { const g = Math.max(B[0] - x1, x0 - B[2], B[1] - y1, y0 - B[3]) / (ORBC.gap * U); k = Math.min(k, lerp(1, lerp(ORBC.hide, 1, ease01(g)), clamp((ORB.d - z) / 0.5, 0, 1))); }
  if (ORB.pz > 0 && z < ORB.pz) { const P = ORB.pb, g = Math.max(P[0] - x1, x0 - P[2], P[1] - y1, y0 - P[3]) / (ORBC.gap * U); k = Math.min(k, lerp(1, lerp(ORBC.hide, 1, ease01(g)), clamp((ORB.pz - z) / 0.5, 0, 1))); }   // 3D 寵物也一樣
  return lerp(1, k, ORB.w1);
}
function orbRail(p, q){   // 一根柱子或橫木（兩端，沒轉過的鏡頭座標）
  if (ORB.w1 < 0.001) return 1; let a = 1;
  for (let e = 0; e <= 6; e++) { const u = e / 6, X = lerp(p[0], q[0], u), Y = lerp(p[1], q[1], u), Z = lerp(p[2], q[2], u), z = ORB.c * Z - ORB.s * X + ORB.tz; if (z < 0.1) continue; const k = F / z, x = W / 2 + (ORB.c * X + ORB.s * Z + ORB.tx) * k, y = HOR - Y * k, r = 0.07 * k; if (x < -W * 0.5 || x > W * 1.5) continue; a = Math.min(a, orbHide(x - r, y - r, x + r, y + r, z)); }
  return a;
}
function orbLine(P, z0, Q, z1, L, a){   // 鐵鍊的一小段
  const X0 = (P[0] - W / 2) / P[2], X1 = (Q[0] - W / 2) / Q[2], o = orbPut(null, 0, 0, 1, -1, a, (X0 + X1) / 2, (z0 + z1) / 2); o.kind = 3;
  const pt = (X, Y, Z) => { const zp = Math.max(0.3, ORB.c * Z - ORB.s * X + ORB.tz), k = F / zp; return [W / 2 + (ORB.c * X + ORB.s * Z + ORB.tx) * k, HOR - Y * k, k]; };
  o.ln = [pt(X0, (HOR - P[1]) / P[2], z0), pt(X1, (HOR - Q[1]) / Q[2], z1), L];
}
function orbFog(d){ const fx = clamp((d - fogD0) / (fogD - fogD0), 0, 1), fz = clamp(((DRAW - 1) * SEG - d) / (FAR_FADE * SEG), 0, 1); return 1 - (1 - fx * (2 - fx)) * ease01((fz - FAR_FADE_H) / (1 - FAR_FADE_H)); }
const orbCmp = (p, q) => ORB.it[q].z - ORB.it[p].z;
function orbFlush(s, t){
  const p3 = !!s.pet && s.pet !== 'redgirl' && p3Can(s) && pet3dGo(s);   // 第一視角不畫寵物，但走路狀態照樣往前算，轉回來才接得上
  if (ORB.d > 1.2) {   // 登山客和寵物也排進去（第一視角不畫）
    orbPut(null, 0, 0, 1, -1, 1, 0, HZ).kind = 1; ORB.it[ORB.n - 1].z = ORB.d;
    if (s.pet && s.pet !== 'redgirl') { const Y = heroGround() - camY; const o = orbPut(null, Y, Y, 1, -1, 1, 0.68, HZ); o.kind = 2; if (p3) { const D = SX.pet3d.state, z = D.W.s + D.D.span / 2 - s.dist + HZ; o.z = ORB.c * z - ORB.s * (p3Mid(z) + p3Side()) + ORB.tz; } }   // 3D 的排遠近看身體正中間
  }
  const IX = ORB.ix; IX.length = ORB.n; for (let q = 0; q < ORB.n; q++) IX[q] = q; IX.sort(orbCmp);
  const dx = SHD.dx, dy = SHD.dy; SHD.dx = ORB.c * dx - ORB.s * dy; SHD.dy = ORB.s * dx + ORB.c * dy;   // 太陽不動、鏡頭在轉：影子在畫面上的方向跟著轉
  for (let ps = 1; ps <= 2; ps++) {
    ORB.pass = ps; if (ps === 2) { SHD.dx = dx; SHD.dy = dy; }
    for (let q = 0; q < ORB.n; q++) {
      const o = ORB.it[IX[q]]; if (ps === 1 && (!o.sp || o.sh < 0)) continue;
      ctx.globalAlpha = 1; ctx.depthAt(DEPQ = o.z * 0.995); gz = o.z; gs = o.k; gx = o.x; gy = HOR - o.yg * o.k;
      if (o.sp) { const y = HOR - o.yr * o.k; drawSpr(o.sp, o.x, y, o.m * o.k, orbFog(o.z), Math.max(0, o.sh), o.a); if (ps === 2 && o.prop) orbProp(o, y, t); }
      else if (o.mt) drawMate(o.mt[0], o.mt[1], o.mt[2], t, o.a);
      else if (o.kind === 1) drawHero(s, t);
      else if (o.kind === 2 && p3) { LIT.on = true; pet3dDraw(s, o.x, HOR - o.yr * o.k, o.k / 100, t); LIT.on = false; }
      else if (o.kind === 2) { LIT.on = true; drawPet(s, o.x, HOR - o.yr * o.k - 6 * o.k / 100, o.k / 100, t, hero.pph); LIT.on = false; }
      else if (o.kind === 3) { const A = o.ln[0], B = o.ln[1], L = o.ln[2]; ctx.lineCap = 'round'; for (let e = 0; e < 2; e++) { const lw = clamp(A[2] * L.w, 1, 5); ctx.globalAlpha = o.a; ctx.strokeStyle = e ? L.hi : L.link; ctx.lineWidth = e ? lw * 0.3 : lw; ctx.beginPath(); ctx.moveTo(A[0], A[1] - (e ? lw * 0.3 : 0)); ctx.lineTo(B[0], B[1] - (e ? lw * 0.3 : 0)); ctx.stroke(); } }
    }
  }
  ORB.pass = 0; ctx.globalAlpha = 1;
}
function orbProp(o, y, t){
  const p = o.prop, sp = o.sp, dw = sp.w * o.k, dh = sp.hm * o.k; ctx.globalAlpha = o.a;
  if (p.ex && p.type === 'fire' && (isNight || sunVis < 0.5)) fireGlow(o.x, y - dh * 0.4, o.k, t);
  ctx.globalAlpha = o.a * clamp((dh - 2) / 2.5, 0, 1); if ((p.type === 'treasure' || p.type === 'twig') && ctx.globalAlpha > 0.01) sparkle(o.x, y - dh * 0.6, o.k, t, p.m);
  propHit(p, o.x, y, dw, dh);
}
// 哪些路段在畫面裡：路旁東西看兩側 side 公尺、地面看兩側 land 公尺
const ORB_LAT = [0, 4, 8, 13, 19, 26, 34, 46, 62, 84, 115, 160, 220, 320];
function orbRange(){
  const n = DRAW + OB, k = W / 2 / F; let lo = n, hi = 0;
  for (let j = 0; j <= n; j++) {
    const X0 = pC[j] - camX, Z = (j - offG) * SEG; let v = 0;
    for (let q = 0; q < ORB_LAT.length && v < 2; q++) for (let sd = -1; sd <= 1; sd += 2) {
      const la = ORB_LAT[q], X = X0 + sd * la, z = ORB.c * Z - ORB.s * X + ORB.tz; if (z < -3) continue;
      if (Math.abs(ORB.c * X + ORB.s * Z + ORB.tx) < z * k + 8 + la * 0.22) { if (la <= ORBC.side) v = 2; else v = Math.max(v, 1); }
    }
    ORB.vis[j] = v === 2 ? 1 : 0; if (v) { if (j < lo) lo = j; if (j > hi) hi = j; }
  }
  ORB.lo = Math.max(0, lo - 2); ORB.hi = Math.min(n, Math.max(hi + 2, ORB.lo + 1));
}
// 天空圖的下緣慢慢淡進霧色（往上 hem 那麼高），不留一條橫線
function orbHem(y){
  const c = hazeRgb.map(q => Math.round(q)).join(), hh = ORBC.hem * U, g = ctx.createLinearGradient(0, y - hh, 0, y); g.addColorStop(0, 'rgba(' + c + ',0)'); g.addColorStop(0.5, 'rgba(' + c + ',0.5)'); g.addColorStop(1, 'rgba(' + c + ',1)');
  ctx.fillStyle = g; ctx.fillRect(0, y - hh, W, hh + 1); ctx.fillStyle = hazeCss; ctx.fillRect(0, y, W, H);
}
function orbBG(t, dist){
  ORB.bg = true; const h = HOR;
  if (h < ORB.hor) { HOR = ORB.hor; ctx.save(); ctx.translate(0, h - HOR); drawBG(t, dist); ctx.restore(); HOR = h; ctx.globalAlpha = 1; orbHem(h + skyBot() * U); }   // 鏡頭抬高往下看：遠景整張往上移，不壓扁
  else drawBG(t, dist);
  ORB.bg = false;
}
// 天際線那一段霧：跟平常一樣從網格量，只是用轉過的位置
// 每一直行多記天際線那一點離鏡頭多遠：站在側面時近處坡頂就在眼前，不蓋霧（ORBC.haze：這麼近完全沒有～這麼遠照平常）
let orbPX = null, orbSZ = null, orbSA = null, orbSB = null;
function orbEdge(A, xa, ya, za, xb, yb, zb){
  if (xa > xb) { let q = xa; xa = xb; xb = q; q = ya; ya = yb; yb = q; q = za; za = zb; zb = q; }
  const bw = W / HZK, a = Math.max(0, Math.ceil(xa / bw)), b = Math.min(HZK, Math.floor(xb / bw)), d = xb - xa;
  for (let k = a; k <= b; k++) { const u = d > 1e-6 ? (k * bw - xa) / d : 0, y = ya + (yb - ya) * u; if (y < A[k]) { A[k] = y; orbSZ[k] = za + (zb - za) * u; } }
}
function orbBand(rows, nc){
  const V = G3M.v, SK = G3SK, far = DRAW * SEG; SK.fill(Infinity); let yT = Infinity, zT = Infinity, P = (orbPX || (orbSZ = new Float32Array(HZK + 1), orbSA = new Float32Array(HZK + 1), orbSB = new Float32Array(HZK + 1), orbPX = new Float32Array(nc * 3))).fill(NaN);
  for (let r = 0; r < rows; r++) {
    let lx = NaN, ly = 0, lz = 0;
    for (let c = 0; c < nc; c++) {
      const o = (r * nc + c) * G3_VS, X = V[o], Z = V[o + 2], z = ORB.c * Z - ORB.s * X + ORB.tz; let x = NaN, y = 0;
      if (z >= HZB.z && (1 - ease01((z - 0.7 * far) / (0.3 * far))) * V[o + 7] > 0.5) { const k = F / z; x = W / 2 + (ORB.c * X + ORB.s * Z + ORB.tx) * k; y = HOR - V[o + 1] * k; }
      if (x === x) { if (lx === lx) { orbEdge(SK, lx, ly, lz, x, y, z); if (y < yT && x > -W * 0.2 && x < W * 1.2) { yT = y; zT = z; } } const u = P[c * 3]; if (u === u) orbEdge(SK, u, P[c * 3 + 1], P[c * 3 + 2], x, y, z); }
      lx = x; ly = y; lz = z; P[c * 3] = x; P[c * 3 + 1] = y; P[c * 3 + 2] = z;
    }
  }
  // 先往兩旁縮兩格、再平均五格：近處坡頂和遠處山坡接在一起的地方，霧左右慢慢淡，不切一條直邊
  const kz = k => SK[k = clamp(k, 0, HZK)] < Infinity ? orbSZ[k] : 999;
  for (let k = 0; k <= HZK; k++) { let m = 999; for (let q = -2; q <= 2; q++) m = Math.min(m, kz(k + q)); orbSB[k] = ease01((m - ORBC.haze[0]) / (ORBC.haze[1] - ORBC.haze[0])) * (SK[k] < Infinity ? 1 - ease01(((HOR - SK[k]) / U - ORBC.rise[0]) / (ORBC.rise[1] - ORBC.rise[0])) : 1); }   // 坡頂高出地平線很多（旁邊的高坡）：那是近處的坡，不蓋霧，不然天上一團暗霧
  for (let k = 0; k <= HZK; k++) { let m = 0; for (let q = -2; q <= 2; q++) m += orbSB[clamp(k + q, 0, HZK)]; orbSA[k] = lerp(1, m / 5, ORB.w1); }
  if (yT < H) horizonBand(yT, HZB.a, SK, zT, 0, orbSA);
}
// 轉過的鏡頭畫一格。進來時 pC、pW、camX、camY、HOR 都是原本鏡頭的（render 算好的）
function orbRender(s, t, dt, sp, dist, b, off, x, crX, crS, bob){
  const F0 = F, hor0 = HOR, n = DRAW + OB, A = ORB.a, fk = ease01(ORB.fpK); let j;
  ORB.on = true; ORB.pass = 0; ORB.n = 0; ORB.yawS = A;
  // 登山客後面那段路：把整段往後挪 OB 段，往回照同一條彎道接下去
  pC.copyWithin(OB, 0, DRAW + 2); pW.copyWithin(OB, 0, DRAW + 2);
  { let x0 = 0, dx = -off * cAt(b); for (let k = 1; k <= OB; k++) { dx -= cAt(b - k); x0 -= dx; const dc = (k + off) * SEG; pC[OB - k] = x0 + coAt(b - k); pW[OB - k] = eAt(b - k) - CREST * dc * dc; } }
  jhG += OB; offG = off + OB; bG = b - OB;
  F = F0 * lerp(1, ORBC.fpF, fk);
  ORB.c = Math.cos(A); ORB.s = Math.sin(A); ORB.d = HZ * (1 - fk);
  // 鏡頭高度：玩家拖的高低；鏡頭和鏡頭到登山客那條線要高過中間的山坡（擋到就自動抬高）
  const gh = camY - CAMH; let eye = clamp(CAMH + ORB.h0, ORBC.eye[0], ORBC.eye[1]), need = eye;
  for (let q = 2; q <= 14; q++) { const u = q / 14, g = orbGround(ORB.s * HZ * u, HZ - ORB.c * HZ * u) - gh; need = Math.max(need, ORBC.foot + (g + ORBC.clear + 0.35 * u - ORBC.foot) / u); }   // 從腳底連到鏡頭的那條線，每一點都要高過地面
  const upT = Math.min(need, ORBC.maxEye) - eye; ORB.up += (upT - ORB.up) * (dt > 0 ? Math.min(1, dt * (upT > ORB.up ? 9 : 2.5)) : 1); eye += Math.max(ORB.up, 0);
  const horB = hor0 - hero.pitch * (1 - ORB.c); ORB.hor = horB;
  const dc = Math.max(ORB.d, 1.4), hor3 = horB + CAMH * F / HZ - eye * F / dc + (F0 - F) * CAMH / HZ, horF = H * ORBC.fpHor + hero.pitch * ORB.c * 0.8 + ORB.look;
  HOR = Math.round(lerp(hor3, horF, fk)); eye = lerp(eye, ORBC.fpEye + Math.abs(Math.sin(hero.ph)) * 0.02 * bob, fk); camY = gh + eye; ORB.eye = eye; ORB.kh = clamp(eye / CAMH * HZ / Math.max(ORB.d, HZ), 0.35, 2);
  ORB.tx = -ORB.s * HZ; ORB.tz = ORB.d - ORB.c * HZ; ORB.m[0] = ORB.c; ORB.m[1] = ORB.s; ORB.m[2] = ORB.tx; ORB.m[3] = ORB.tz; ORB.m[4] = ORB.w1; ORB.m[5] = camY; ORB.sun = 1 - ease01((Math.abs(A) - ORBC.sun[0]) / (ORBC.sun[1] - ORBC.sun[0]));
  { const k = F / Math.max(ORB.d, 1.4), fy = HOR + eye * k, B = ORB.hb; B[0] = W / 2 - 0.42 * k; B[2] = W / 2 + 0.42 * k; B[1] = fy - 1.85 * k; B[3] = fy + 0.12 * k; }   // 登山客在畫面上的範圍
  ORB.pz = 0; if (ORB.d > 1.2 && P3D.on && p3Can(s) && SX.pet3d.ready(s.pet)) {   // 3D 寵物在畫面上的範圍（pz：離鏡頭多遠，0＝沒有）
    const D = SX.pet3d.state, z0 = D.W.s + D.D.span / 2 - s.dist + HZ, x0 = p3Mid(z0) + p3Side(), z = ORB.c * z0 - ORB.s * x0 + ORB.tz, k = F / Math.max(z, 0.5), x = W / 2 + (ORB.c * x0 + ORB.s * z0 + ORB.tx) * k, y = HOR - (heroGround() - camY) * k, B = ORB.pb;
    ORB.pz = z; B[0] = x - 0.42 * k; B[2] = x + 0.42 * k; B[1] = y - 0.75 * k; B[3] = y + 0.15 * k;
  }
  for (j = 0; j <= n + 1; j++) { const X = pC[j] - camX, Z = (j - offG) * SEG, xr = ORB.c * X + ORB.s * Z + ORB.tx, zr = ORB.c * Z - ORB.s * X + ORB.tz, zq = Math.max(zr, 0.05); pZ[j] = Math.max(NEAR_Z, Math.hypot(xr, zr)); pS[j] = F / pZ[j]; pX[j] = W / 2 + xr * F / zq; pY[j] = HOR - (pW[j] - camY) * F / zq; }
  orbRange();
  drawBG(t, dist); hitN = 0; ctx.setTransform(DPR, 0, 0, DPR, 0, 0); SKY_OK = false;
  meshGround(bG); ctx.depth3(true); drawWorld(bG, t, ORB.hi - 1, ORB.lo, false); orbFlush(s, t); ctx.depth3(false); ctx.depthAt(0);
  if (ORB.d <= 1.2) { if (SX.full3d && SX.full3d.hero && !s.rest && !s.sleep) { hero.u = F0 / HZ / 100; hero.sx = W / 2; hero.sy = H * 0.76; SX.full3d.hero(s); } hero.u = F / HZ / 100; hero.sx = W / 2; hero.sy = H; hero.top = H * 0.6; }   // 第一視角：自己的對話泡泡放在畫面中下
  drawAfter(s, t, dt, sp, dist);
  ORB.on = false; F = F0;
}

// ═════════ 世界繪製（由遠到近） ═════════
// 深度用真正的距離算（不用 pZ 那個「最近 1.2 公尺」的下限）：鏡頭旁邊、後面的東西才會一路被推出畫面邊緣，
// 不會卡在 1.2 公尺不動、下一段才突然消失。gz：這個點離鏡頭幾公尺（物件靠太近時拿來淡出）
function proj(j, f, flat){
  gf = f; gj = j; if (ORB.on) { orbProj(j, f, flat); return; }
  const dz = Math.max(0.05, (j - offG + f) * SEG); gz = dz; gs = F / dz;
  gx = W / 2 + (pC[j] + (pC[j + 1] - pC[j]) * f - camX) * gs;
  gy = HOR - ((flat ? pW[j] : pW[j] + (pW[j + 1] - pW[j]) * f) - camY) * gs;
}
function quad(x1, y1, x2, y2, x3, y3, x4, y4){ ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.lineTo(x4, y4); ctx.fill(); }
function gwAt(dz){ return GW * (1 - 0.6 * clamp((dz - 40) / 120, 0, 1)); }   // 稜線越遠越窄，兩側露出山谷與雲海
// 兩側地形（每座山固定）：路邊一圈微微高起的土肩，讓步道像踩出來的凹槽；離路越遠起伏越大
// 振幅負的＝往下掉的山坡、正的＝靠著山壁；高山稜線大多往兩邊掉
// 森林步道（wallAt 高）兩邊大多是往上長的山壁，步道像走在一條凹下去的綠色走廊裡；高山稜線照舊往兩邊掉
function terrAmp(i, side){
  const v = vn(i * 0.016 + (side > 0 ? 71.3 : 13.7), 29), a = TH.alpine ? clamp((v - 0.66) * 16, -9, 2.5) : clamp((v - 0.45) * 13, -7, 4.5), w = wallAt(i);
  const r = w > 0.6 ? lerp(a, 1.2 + 4 * v, (w - 0.6) / 0.4) : a;
  return r > 0 ? r * (1 - endK(i)) : r;   // 山頂過後兩邊沒有比山頂高的山壁
}
// 這一段路兩側被植物包住的程度：theme.wall = [登山口, 山頂]，沿路線性變化
function wallAt(i){ const wl = TH.wall || (TH.alpine ? [0.5, 0.3] : [1, 1]), q = Math.round(i); return clamp(lerp(wl[0], wl[1], clamp(i * SEG / total, 0, 1)) * (1 - RIDGE.wall * rdAt(q)) * (1 - sfOf(q, 'dip')) + tnAt(q), 0, 1); }   // 稜線步道上植物少一點（視野開）；箭竹隧道整個包住
// 路肩土坎：步道是踩出來的凹槽，兩邊有一道幾乎垂直的土坎（高度沿路慢慢變）。木棧道是鋪在地上的，只留一點點邊
const BANKW = 0.08;
const STEP_H = 0.28;      // 一階最高幾公尺（原本 0.2；遠處橫木太密像百葉窗，間距拉開約 1.4 倍）
// 爬階梯的節奏（階梯走路圖八格：1～4 左腳抬起、跨上下一階、踩穩，5～8 右腳一樣）：
// 每一步走到 STAIR_UP（0～1）時腳踩上下一階的踏面（第 4、8 格）；步伐相位對在這一拍（updHero）
const STAIR_UP = 0.72;
// 登山客腳下的高度（舊畫法、立體地面、全 3D 共用）。h0、h1：這一段起點、終點的高度；st：這一段是不是階梯；f：走到這一段的哪裡（0～1）；rest：坐著（坐在那一階上）
// 腳踩住就不動（2026-12-15 主人決定，取代 12-08 的「整階慢慢升」：那樣踩在下面那一階的腳會跟著身體往上飄）。
// 爬階梯圖一階五格：前三格兩隻腳都踩著（後腳在這一階、前腳已經踩上下一階），身體不升；後兩格後腳離開、收上來，身體才升上去。
// 圖是用最低的那隻腳對齊的，所以前三格腳下的高度不動；後兩格照 0.5 − 0.5·cos 的弧線升，一格一個高度（跟著換圖一起動，同一格裡腳不會滑）。
// 每一階頭尾都剛好接上。每一步多久、步頻、爬多快都沒變
const STAIR_HOLD = (STAIR10_N - 2) / STAIR10_N;
function stairLift(h0, h1, st, f, rest){
  const rise = h1 - h0;
  if (!st || !(rise > 0)) return h0 + rise * f;
  const n = stepsOf(rise), x = f * n, k = Math.floor(x);
  const q = (Math.floor((x - k) * STAIR10_N) + 0.5) / STAIR10_N, u = clamp((q - STAIR_HOLD) / (1 - STAIR_HOLD), 0, 1);   // 這一格的中間走到這一階的哪裡 → 後腳離開以後升了多少
  return h0 + rise * (k + (rest ? 0 : 0.5 - 0.5 * Math.cos(Math.PI * u))) / n;
}
// 一段路分成 n 階；只有一階時（很緩的長踏面）一階走兩步，其他都一步一階
function stairSteps(n){ return n === 1 ? 2 : 1; }
const PLANKS = 4;         // 木棧道每段幾片木板
const RISER_DK = 0.42;    // 階梯立面再壓暗多少（立面面對鏡頭、背光，要明顯比踏面暗，階梯才讀得出一階一階；2026-11-24 回報階梯看起來平平的，0.3 → 0.42）
// 階梯的立體感（2026-11-24 回報階梯平平的、像斜坡貼在草地上）：踏面前緣一條亮邊（NOSE）、上一階投在這一階踏面靠裡面那一截的影子（STEP_SH）、
// 每一階兩端露出土切面和立面的端頭（CHEEK：幾段以內畫、端頭伸出幾公尺）；階梯段兩旁的土坎高一點（STAIR_BANK 公尺，前後兩段慢慢變），草唇只垂到一半，露出土
const NOSE = { h:0.03, a:0.75, col:'#fff3d6' };
// 木頭（土路、木棧道）階梯的前緣：不是一條亮白的線，是橫木的深褐切面＋底下一條接觸陰影（2026-11-24 玩家意見：亮線很刺、像貼上去的）
const NOSE_W = { h:0.035, a:0.6, col:'#5c3d27', lit:'rgba(214,170,118,0.35)', sh:0.045, shCol:'rgba(24,15,10,0.32)', ink:0.45 };
const STEP_SH = { len:0.32, col:'rgba(30,20,14,0.42)' };
const CHEEK = { j:40, out:0.07 };
const STAIR_BANK = 0.2, STAIR_LIP = 0.55;
// 用立體地面的山：一般路面路邊的土坎只留一點點（原本高度的 BANK_G3 倍），路面和草地幾乎一樣高，交界在著色器裡融掉（gl2d.js EDGE_*）。
// 2026-12-08 主人看過示意後決定：邊界要看不出來。山腰步道上坡那邊切進山坡的那一截（shelfU）是真的地形，不壓；階梯兩旁多切的那一截（STAIR_BANK）也不壓：草坡要高過踏面、蓋住階梯兩端，不然兩側會露出一階一階的鋸齒（壓平過，轉彎巡檢在雪山東峰抓到）
const BANK_G3 = 0.12;
const STAIR_TUCK = 0.07;   // 階梯（立面、踏面底下的土、土切面）兩端往外多伸幾公尺，塞進土坎底下
const NQ_V = 11, NQ = { a:new Float32Array(NQ_V * 8), n:0 };   // 這段木頭階梯每一階：近端 x、y、半寬、右端往下、比例、兩端接觸陰影伸到哪，遠端 x、y、半寬、右端往下、接觸陰影伸到哪（像素）
const STEP_END = { col:'rgb(40,28,18)', a:0.38 };   // 木頭階梯兩端貼著土坎的深褐接觸陰影
// 彎道上的階梯（2026-11-24 回報每一階都是水平的一條，沒有跟著路轉）：每一階跟路的方向垂直，右端離鏡頭近一點／遠一點 → 畫面上低／高幾像素（左端相反）
// h 這條邊的高度、s 這裡每公尺幾像素、w 路半寬（公尺）、dc 路對鏡頭每往前一公尺往右偏幾公尺；回傳右端往下幾像素
// 一階的邊在彎道上左右兩端一前一後（路斜著走）：前後差 w × dc 公尺，用一階導數近似成畫面上的傾斜。
// 前後差最多只算到這條邊離鏡頭距離的 STAIR_TILT_Z 倍：超過時近似失準，踏面、立面會扭成交叉的帶子（急彎時近處的階梯）；
// 每條邊只看自己的距離來限制，所以相鄰兩階共用的邊算出來一樣，不會錯開
const STAIR_TILT_Z = 0.4;
// 傾斜最多是這條邊半寬的 STAIR_TILT_W 倍：鏡頭比階梯高很多（往下看遠處、急彎橫著走的那一段階梯）時，上面那個限制還是會讓一階的邊斜得比自己的寬還多，
// 踏面扭成一條斜帶子（2026-11-24 轉彎巡檢：雪山 3654 公尺轉角後 15 公尺，前面十幾段每段第一階）。一樣只看這條邊自己的高度、比例、路寬，相鄰兩階共用的邊照樣算出同一個傾斜
const STAIR_TILT_W = 0.8;
// 路在這一段 f 處對鏡頭的橫向斜率：段與段交界取前後兩段的平均、段內線性內插（相鄰兩段共用的那一階邊，傾斜算出來一樣，急彎時不會一段一段錯開露縫）
function dcAt(j, f){ const a = (pC[j + 1] - pC[Math.max(0, j - 1)]) / ((j > 0 ? 2 : 1) * SEG), b = (pC[j + 2] - pC[j]) / (2 * SEG); return a + (b - a) * f; }
function stairTilt(h, s, w, dc){ const z = F / s, dh = Math.abs(camY - h), m = Math.min(STAIR_TILT_Z * z, dh > 1e-6 ? STAIR_TILT_W * w * F / (dh * s) : Infinity), d = clamp(w * dc, -m, m); return (camY - h) * s * s * d / F; }
// 一條邊 A（中心 xA、yA、半寬 wA 像素、右端往下 kA）到另一條邊 B 圍成的四邊形
function quadE(xA, yA, wA, kA, xB, yB, wB, kB){ quad(xA - wA, yA - kA, xA + wA, yA + kA, xB + wB, yB + kB, xB - wB, yB - kB); }
const WOOD_VAR = 0.5;     // 每塊木頭／石階深淺變化的強度
const WOOD_SH = 0.35;    // 木棧道投在左邊草地上的影子寬（公尺）
function bankH0(i, side){ return (0.05 + 0.08 * vn(i * 0.13 + (side > 0 ? 5.1 : 0), 53) * (TH.trail === 'wood' ? ctAt(i) : 1)) * (1 - endK(i)); }   // 山頂過後沒有路，路邊的土坎也跟著消失；木棧道只留一點點邊（山腰步道那幾段是土路，照一般路面）
let bankA = new Float32Array(2);   // 每段兩邊的土坎高度（換山時算一次；地形、路緣每格要查很多次）
function bankH(i, side){ return i >= 0 && i <= N + 1 ? bankA[i * 2 + (side > 0 ? 1 : 0)] : bankH0(i, side); }
// ───────── 山腰台階（2026-11-24 玩家意見：路兩邊不要永遠跟路一樣高）─────────
// 每段一個左右高低 k（-1～1，正的＝右邊高）：沿路平滑變化、走一段會換邊，多半跟著橫坡（xSlope）——山壁那一側切出一道土坎、上面是苔草平台，
// 山谷那一側往下是一片緩坡；同一邊的高度再沿路慢慢起伏（一段是高土坎、再過去變成矮土坎）。
// 換山時 buildShelf 算一次：shelfU＝高的那一邊土坎多切多高（加進 bankA，木棧道沒有土坎＝0），shelfS＝離開路緣以後地面再慢慢升高（正）或往下（負）多少。
// terrH、bankH 只查這兩張表，路旁的草、芒草、蕨類、灌木、石頭、道具都種在 terrH 上，跟著高低走
const SHELF = { cut:0.85, rise:0.4, drop:0.8, alpine:0.6, run:2.8, fq:0.021, dead:0.08, full:0.55, slope:0.6, noise:1.7, vary:0.8, wob:0.3 };   // dead～full：k 從 0 慢慢變到全高（兩邊一樣高的地方很短，一下就過去）
const WALL_CAP = [1.1, 0.55, 2.5, 0.25, 0.2];   // 路緣外的地面最多比土坎頂高多少（公尺）：高的那一邊 WALL_CAP[0]，離路 WALL_CAP[2] 公尺以外每公尺再多 WALL_CAP[1]；
// 不是高的那一邊（低的、或兩邊差不多）最多只高 WALL_CAP[3]、往外每公尺多 WALL_CAP[4]：兩邊不會同時高起來，步道不會像走在一條溝裡（2026-11-24 玩家意見）
const BANK_RUN = [0.5, 0.4];   // 高土坎的切面往外斜出去多寬：土坎高度 × BANK_RUN[0]，最多 BANK_RUN[1] 公尺（不能超過第 2 條帶子 RW + 0.6）
const SHELF_LIP = [0.04, 0.2], SHELF_SOIL = 0.08, SHELF_TONGUE = 0.2, SHELF_BUMP = 0.08;   // SHELF_BUMP：土坎上緣苔蘚凸起最多多高（公尺）   // 高土坎：苔草從上緣垂下多長、路邊的土邊蓋到土坎多高（公尺）
let shelfU = new Float32Array(2), shelfS = new Float32Array(2), shelfV = new Float32Array(2), bankR = new Float32Array(2);   // shelfV：這一邊多像「高的那一邊」（0～1）；bankR：土坎切面往外斜出去多寬（公尺，高土坎不是垂直的牆，是一道斜的土堤）
function shelfK0(i){
  const q = clamp(i, 0, N), t = lerp(clamp(xSlope[q] / 0.25, -1, 1) * SHELF.slope + (vn(i * SHELF.fq, 63) * 2 - 1) * SHELF.noise, ctU[q], ctA[q]), a = Math.abs(t);   // 山腰步道：整段推滿到上坡那邊
  return (t < 0 ? -1 : 1) * ease01((a - SHELF.dead) / (SHELF.full - SHELF.dead));
}
function buildShelf(){
  shelfU = new Float32Array((N + 2) * 2); shelfS = new Float32Array((N + 2) * 2); shelfV = new Float32Array((N + 2) * 2); bankR = new Float32Array((N + 2) * 2);
  const wood = TH.trail === 'wood';
  for (let i = 0; i <= N + 1; i++) {
    const k = shelfK0(i), e = (1 - endK(i)) * (TH.alpine ? SHELF.alpine : 1), c = ctAt(i), wd = wood ? 1 - c : 0, rock = ctGv(i);   // 山頂過後沒有路，兩邊回到一樣高；高山稜線（不是靠著山腰走）台階矮一點；wd：多像木棧道（山腰步道那幾段是土路、碎石路，有土坎）
    for (let s = 0; s < 2; s++) {
      const side = s ? 1 : -1, v = k * side, amp = lerp(1 - SHELF.vary, 1, ease01((vn(i * 0.08 + s * 19.3, 64) - 0.25) / 0.5)), wob = 1 + SHELF.wob * (vn(i * 0.55 + s * 7.1, 65) * 2 - 1);   // 同一邊的高度沿路再起伏（高土坎 → 矮土坎）；wob：土坎上緣每兩三公尺高低不一，不是一條直線
      const cut = (1 - wd) * SHELF.cut * Math.max(0, v) * amp * wob * e;
      shelfU[i * 2 + s] = rock && side === ctUp(i) ? lerp(cut, lerp(CT.wall[0], CT.wall[1], vn(i * 0.07 + s * 3.3, 974)) * e, c) : cut;   // 碎石路：上坡切出一道 CT.wall 公尺高的石壁
      shelfS[i * 2 + s] = (v > 0 ? SHELF.rise * v * lerp(1, 1.6, wd) : SHELF.drop * v * (1 - c)) * amp * e;   // 山腰步道陡降那一邊不要平台往下的緩坡（路緣外先一小段平的，再陡降，見 terrH）
      shelfV[i * 2 + s] = clamp(v / 0.5, 0, 1) * e;
      bankR[i * 2 + s] = Math.min(BANK_RUN[1], BANK_RUN[0] * shelfU[i * 2 + s]) * (0.7 + 0.3 * vn(i * 0.3 + s * 4.4, 66));
    }
  }
}
function shelfAt(i, side){ return i >= 0 && i <= N + 1 ? shelfS[i * 2 + (side > 0 ? 1 : 0)] : 0; }
function shelfCut(i, sd){ return i >= 0 && i <= N + 1 ? shelfU[i * 2 + sd] : 0; }   // sd：0 左、1 右
function bankWd(i, side){ return BANKW + (i >= 0 && i <= N + 1 ? bankR[i * 2 + (side > 0 ? 1 : 0)] : 0); }   // 土坎切面的寬（公尺）：高土坎是往外斜的土堤
function shelfHi(i, side){ return i >= 0 && i <= N + 1 ? shelfV[i * 2 + (side > 0 ? 1 : 0)] : 0; }
const WEARK = new Float32Array([1, 1]);   // 這段兩邊路緣磨損草色帶的濃度（高土坎那邊淡掉）
const WEARM = new Float32Array([1, 1]), WEARS = new Float32Array([0, 0]), WEARF = new Float32Array([1, 1]);   // 路緣苔蘚土色帶、高土坎投在路面的影子：這段兩邊各多濃
const LIP_FEATHER = 0.75, LIP_FEATHER_J = 10, MOSS_SOIL = 37, MOSS_SHADE = 36, STAIR_PAD = 43, CURB_IN = 0.16, CURB_MOSS = 0.55, BANK_SHADE = 0.55;   // 路緣最多往路面裡吃進來幾公尺（蜿蜒）；路緣苔蘚帶多濃；高土坎投在路面的影子最濃多少（再乘土坎高度、有沒有太陽）
// STAIR_PAD：木頭階梯兩端墊的土（色表第 14 種「路緣的土」原色）：跟土坎切面同一個褐色系，不用苔蘚陰影的深青綠（2026-11-24 回報看起來像一條漆上去的深綠帶）
// 某一段 f 處那一邊蜿蜒路緣離路中心幾公尺（路面、階梯本身照 rwF 畫，路緣的土邊、草唇、苔蘚帶從這裡量，蓋過路面的邊）
function rwSide(i, side, f){ const g = Math.max(0, Math.min((N + 2) * SOFT_K, Math.round((i + f) * SOFT_K))); return rwF(i, f) - softE[(g * 2 + (side > 0 ? 1 : 0)) * SOFT_V + 11]; }
// 立體地面的山的草地小起伏（G3B：這座山這一格用立體地面才有）：路緣土坎外半公尺內慢慢長出來，幾公尺一個的小凸小凹（約 ±0.2 公尺），網格明暗照坡面朝向就有深淺陰影；
// 加在 terrH 本身，所以路旁植物、欄杆、座位也跟著站在同一個起伏上。舊畫法（Canvas 2D）的山不加，畫面不變
let G3B = false; const G3_PJ = 6, G3_PITCH = 0.05;   // 鏡頭抬頭：看前面幾段的坡度、坡度 1（45 度）時地平線往下移畫面高的幾成
const G3_BUMP = [0.3, 0.12];
function vn2(x, y, k){ const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), r = iy * 7919;
  return lerp(lerp(Hh(ix + r, k), Hh(ix + 1 + r, k), u), lerp(Hh(ix + r + 7919, k), Hh(ix + 1 + r + 7919, k), u), v); }
function gBump(i, side, d, e){ const k = side > 0 ? 61 : 67; return ease01(e) * (G3_BUMP[0] * (vn2(i * 0.36, d * 0.42, k) * 2 - 1) + G3_BUMP[1] * (vn2(i * 0.9, d * 1.1, k + 2) * 2 - 1)); }
function g3b(i, side, d){ if (!G3B) return 0; const e = (d - rwAt(i) - bankWd(i, side)) / 0.5; return e > 0 ? gBump(i, side, d, e) : 0; }
// 兩側地形的大起伏（2026-12-08 主人同意）：十幾公尺一個的小丘和凹地，離開土坎頂 SWELL.in 公尺後才完整出現（路緣、土坎不動）；
// 路邊偶爾一塊鼓起來的大石頭基座（每 rockN 段一格，一格裡 rockP 的機率有一塊，圓頂）。這是地形的形狀：每座山、舊畫法、立體地面、全 3D 都吃得到
const SWELL = { len:14, wide:9, h:1, in:2.5, rockN:26, rockP:0.5, rockH:[0.5, 0.9], rockR:1.7, rockD:[1.4, 3] };
function terrSwell(i, side, de){   // de：離土坎頂多遠（公尺）
  if (!(de > 0)) return 0;
  const k = side > 0 ? 131 : 137, c = Math.floor(i / SWELL.rockN);
  let r = SWELL.h * (vn2(i * SEG / SWELL.len, de / SWELL.wide, k) * 2 - 1) * ease01(de / SWELL.in);
  if (Hh(c, k + 3) < SWELL.rockP) {
    const dz = (i - (c + 0.25 + 0.5 * Hh(c, k + 4)) * SWELL.rockN) * SEG, dx = de - lerp(SWELL.rockD[0], SWELL.rockD[1], Hh(c, k + 5)), q = (dz * dz + dx * dx) / (SWELL.rockR * SWELL.rockR);
    if (q < 1) r += lerp(SWELL.rockH[0], SWELL.rockH[1], Hh(c, k + 6)) * (1 - q) * (1 - q);
  }
  return r;
}
// 特殊路面兩邊往下掉的（棧橋、橋、吊橋）：路緣外 SURF_EDGE 公尺內掉到底。de：離路緣幾公尺，h：原本的地形高度
function sfDrop(i, de, h){ const q = sfQ(i), k = sfK[q]; if (!k || !(sfA[q] > 0)) return h; const D = SURF[sfKinds[k - 1]]; return D.dip ? lerp(h, -D.dip * ease01(de / SURF_EDGE), sfA[q]) : h; }
function terrH(i, side, d){
  const rw = rwAt(i);   // 這一段的路半寬（每段不一樣，地形從路緣量起）
  if (d <= rw) return 0;
  const bh = bankH(i, side), bw = bankWd(i, side);
  if (d < rw + bw) return sfDrop(i, d - rw, bh * (d - rw) / bw);
  const u = clamp((d - rw - bw) / 9, 0, 1), sm = u * u * (3 - 2 * u), q = i < 0 ? 0 : i > N ? N : i, dd = Math.min(d - rw - bw, 14);
  // 橫坡：一邊往上是山壁、一邊往下是山谷；貼著稜線邊緣那幾段，掉下去的那一側離路一公尺外就陡降
  const cr = side * xSlope[q] * dd * Math.min(1, dd / 1.5), dr = side === dropS[q] ? -edgeK[q] * Math.max(0, dd - 0.8) * 1.1 : 0;
  const nz = (vn(i * 0.09 + d * 0.21, side > 0 ? 43 : 47) - 0.5) * 0.9 * Math.min(1, (d - rw) / 2), sh = shelfAt(i, side) * ease01((d - rw - bw) / SHELF.run), c = ctA[q], up = side === ctU[q], cw = up ? c : Math.max(c, ctD[q]);
  const sw = terrSwell(i, side, d - rw - bw);
  let r = sh + terrAmp(i, side) * sm + cr + dr + nz + sw;
  // 山腰步道：上坡那邊離開土坎頂以後約 40 度往上（CT.rise）；陡降那邊路緣外 CT.rim 公尺平的（長高草）、再約 45 度往下（CT.drop），一路掉到稜線外緣（不在 14 公尺停住變成谷底平地）
  if (cw > 0) { const de = d - rw - bw; r = lerp(r, sh + (up ? CT.rise * de : -CT.drop * Math.max(0, de - CT.rim)) + (nz + sw) * 0.5, cw); }
  const rd = rdA[q] || 0;   // 稜線步道：兩邊路緣外 RIDGE.rim 公尺平的，再往下掉（每邊陡的程度沿路慢慢變，不會兩邊一模一樣）
  if (rd > 0) r = lerp(r, -RIDGE.drop * (0.75 + 0.5 * vn(i * 0.02, side > 0 ? 151 : 157)) * Math.max(0, d - rw - bw - RIDGE.rim) + (nz + sw) * 0.5, rd);
  if (r <= 0) return sfDrop(i, d - rw, bh + r + g3b(i, side, d));
  // 路邊幾公尺內的山坡不高過眼睛（2026-11-24 玩家意見：山坡上一塊塊邊是直線的貼片）：近處的坡一高過登山客的視線，就會把後面那段坡上的灌木下半截蓋掉，
  // 蓋住的那條邊是每段地面的直邊。往上的部分用平滑的上限壓住（tanh，不會出現折角），離路越遠上限越高，森林步道兩旁的山壁照樣在遠一點的地方長高
  const hv = shelfHi(i, side), cap = lerp(lerp(WALL_CAP[3], WALL_CAP[0], hv) + lerp(WALL_CAP[4], WALL_CAP[1], hv) * Math.max(0, d - rw - WALL_CAP[2]), CT.cap[0] + CT.cap[1] * Math.max(0, d - rw - CT.cap[2]), up ? c : 0);   // 低的那一邊（或兩邊差不多高）壓得很低：兩邊不會同時高起來；山腰步道的上坡壓得鬆一點（約 40 度的山坡）
  return sfDrop(i, d - rw, bh + cap * Math.tanh(r / cap) + g3b(i, side, d));
}
// 每段的橫坡（正的＝右邊往上）、稜線邊緣程度（0～1）、往下掉的是哪一邊：每座山算一次存起來，畫的時候直接查
let xSlope = new Float32Array(1), edgeK = new Float32Array(1), dropS = new Int8Array(1);
function buildSlopes(){
  xSlope = new Float32Array(N + 1); edgeK = new Float32Array(N + 1); dropS = new Int8Array(N + 1);
  const al = !!TH.alpine;
  for (let i = 0; i <= N; i++) {
    xSlope[i] = (vn(i * 0.011, 33) * 2 - 1) * (al ? 0.32 : 0.5);
    edgeK[i] = clamp((vn(i * 0.006, 34) - (al ? 0.6 : 0.72)) * 6, 0, 1);       // 高山稜線比較常走在邊緣上
    dropS[i] = vn(i * 0.003, 35) < 0.5 ? -1 : 1;
    if (edgeK[i] > 0 && Math.sign(xSlope[i]) === dropS[i]) xSlope[i] *= 1 - edgeK[i];   // 掉下去那一側不會同時是往上的山壁
  }
}
// 往下掉的邊（貼著稜線邊緣的那一側、稜線步道的兩側）：邊上一排高草（2026-12-23 巡檢 頭鷹山 9382、光頭山 7988 公尺：真實地形的陡坡上，
// 掉下去的那面草坡像一道綠牆，外緣一條直的硬邊貼在山谷的霧前面）。rim：高草種在土坎頂外幾公尺；tufts：每段幾叢。地面本身不往外淡掉：2026-12-24 整輪巡檢，淡掉以後鹿山、卑南主山、馬博拉斯山陡坡的坡頂線直接貼在霧前面
const EDGE = { rim:0.8, tufts:2 };
function edgeW(i, side){ const q = i < 0 ? 0 : i > N ? N : i; return Math.max(rdA[q] || 0, side === dropS[q] ? edgeK[q] : 0); }   // 這一側多像往下掉的邊（0～1）
// ───────── 山腰步道（2026-11-24 核准的新路型）─────────
// theme.contour 的山（觀音山、七星山、抹茶山、太平山）：路線上幾段沿著山腰走，一邊約 45 度陡降、看得到山谷和遠山，一邊約 40 度陡升。兩種：
// 泥土小徑（落葉土路；上坡雜草＋闊葉樹枝伸到路上方、路上斑駁樹影）、碎石路＋石壁（淺灰碎石路；上坡是灰白石灰岩壁，縫裡長草）。陡降那一邊路緣一排高草和灌木。
// 換山時 buildContour 算一次：ctA 每段多像山腰步道（0～1，頭尾 CT.ramp 段慢慢換，跟原本的鋪面、階梯交替）、ctV 哪一種（0 泥土、1 碎石）、ctU 上坡在哪一邊（1 右、-1 左）。
// 位置照真實路線（m.route 的彎）：彎來彎去（沿著等高線繞）的地方，先挑本來就不是連續階梯的路段；階梯太多（觀音山、七星山九成是石階）挑不到 CT.cover 那麼長時才放寬，
// 那幾段的坡度在 buildElev 收成緩坡（CT.slope，山腰路本來就是橫著繞），不做階梯。同一座山每次一樣。上坡那邊照原本地形的橫坡（xSlope），一段一段會換邊。
// 地形不另外做一套：橫坡 xSlope、山腰台階（shelfK0 → shelfU 土坎、shelfS 平台）都往上坡那邊推滿，terrH 再加上陡升、陡降（CT.rise、CT.drop）；碎石路上坡的土坎切得很高（CT.wall），切面貼石壁
const CT = { len:[22, 52], gap:[12, 34], ramp:7, edge:7, from:12, win:14, sin:0.7, cover:[0.2, 0.3], slope:0.12, keep:40, tail:40, gw:5.5, rockN:5, rockP:2, rockK:1.12, rockJ:32, tallN:4, tallH:1.05, tallP:2, tallJ:40, canH:2.5, canB:2.9, canP:0.5, canJ:46, canFade:[0.16, 0.12, 0.22], xs:0.35, rise:0.84, drop:1.15, rim:0.5, wall:[1.7, 2.3], cap:[1.7, 0.75, 1.5], w:[0.88, 1.06, 1], lut:[46, 49] };   // cap：上坡最多比土坎頂高多少（WALL_CAP 的山腰步道版：近處 cap[0]、離路 cap[2] 公尺以外每公尺多 cap[1]）；w：兩種路的半寬倍率；lut：路面底色在色表第幾格
let ctA = new Float32Array(2), ctD = new Float32Array(2), ctV = new Uint8Array(2), ctU = new Int8Array(2), ctRuns = [];   // ctD：陡降那一邊的山坡多陡（比 ctA 前後多延伸 CT.tail 段：還沒走到、剛走過的路旁也看得到同一面山坡往下掉，山谷看得開）
function ctAt(i){ return i >= 0 && i <= N + 1 ? ctA[i] : 0; }
function ctUp(i){ return ctU[i < 0 ? 0 : i > N + 1 ? N + 1 : i]; }
function ctGv(i){ return i >= 0 && i <= N + 1 && ctV[i] === 1; }
function ctKind(i){ return ctV[i < 0 ? 0 : i > N + 1 ? N + 1 : i]; }   // 路面是哪一種：0 落葉土路、1 碎石路、2 舊鐵道枕木路
// 舊鐵道枕木路（2026-12-08 主人同意的新地形）：只放在真實路線是舊運材鐵道的路段。查證（2026-12-08）：太平山見晴懷古步道由見晴線運材軌道整建，沿線留著鐵軌、枕木、台車輪軸。
// 鐵道是沿著山腰鋪的：做成山腰步道的第三種路面（ctV 2），從那個地標一路到終點前都是；一邊往上、一邊看得到山谷，坡度平緩、沒有階梯、沒有欄杆，其他照落葉土路
const RAILBED = SX.TRAIL.RAILBED;
function wpM(name){ const wp = (M && M.waypoints) || []; for (let k = 0; k < wp.length; k++) if (wp[k].name === name) return wp[k].m; return null; }   // 這座山的路線地標在第幾公尺
function railFrom(){ const R = M && RAILBED[M.id]; return R ? wpM(R.from) : null; }
// 稜線步道（2026-12-08 主人同意的新地形）：兩邊的地面都往下掉，左右都看得到山谷、雲海和遠山。只放在真實路線走在稜線上的路段（起點地標 → 終點地標，沒寫終點＝到山頂）。查證（2026-12-08）：
//   合歡北峰：上到反射板以後沿著草原稜線到山頂；合歡西峰：北峰到西峰是起伏的長稜線；向陽山：向陽山叉路以後上稜線；三叉山、嘉明湖：過了嘉明湖避難山屋，向陽山到三叉山之間一段長稜線；
//   雪山東峰、雪山主峰：爬完哭坡以後沿著稜線到東峰。玉山東峰查不到，不放
// rdA：每段多像稜線（0～1，頭尾 RIDGE.ramp 段慢慢換，中間照一條很慢的雜訊在 RIDGE.lo～1 之間起伏：有的地方寬一點像草原、有的地方很窄）。地形不另外做一套：terrH 把兩邊都換成往下的坡
const RIDGE = { drop:0.55, rim:1.4, ramp:14, gw:9, wall:0.6, lo:0.5 };   // 往下多陡、路緣外幾公尺平的、地面畫到離路多遠（再出去是山谷和遠山）、路旁植物牆少幾成
const RIDGE_RUN = SX.TRAIL.RIDGE_RUN;
// 箭竹隧道（2026-12-08 主人同意的新地形）：兩邊高箭竹（bamboo_tall，比人高）貼著路、路變窄，走出去才又開闊。只放在查得到箭竹區的路段。查證（2026-12-08）：
//   合歡西峰：北峰到西峰途中有箭竹區（山友裝備建議寫戴手套過箭竹區、路線上有箭竹營地），放在華岡岔路到箭竹稜線鞍部。合歡北峰、石門山、向陽山、嘉明湖查到的是低矮的箭竹草原，不放
const TUNNEL = { n:2, d:[0.25, 0.9], sc:[1.05, 1.35], ramp:8 };   // 每段每邊幾叢、離路緣幾公尺、放大幾倍
const TUNNEL_RUN = SX.TRAIL.TUNNEL_RUN;
let rdA = new Float32Array(2), tnA = new Float32Array(2), rdRuns = [], tnRuns = [];
function rdAt(i){ return i >= 0 && i < rdA.length ? rdA[i] : 0; }
function tnAt(i){ return i >= 0 && i < tnA.length ? tnA[i] : 0; }
function runsOf(T){ const out = []; ((M && T[M.id]) || []).forEach(r => { const a = wpM(r[0]), b = r[1] ? wpM(r[1]) : (N + 2) * SEG; if (a != null && b != null && b > a) out.push([a, b]); }); return out; }
function buildRidge(){
  rdA = new Float32Array(N + 2); tnA = new Float32Array(N + 2); rdRuns = runsOf(RIDGE_RUN); tnRuns = runsOf(TUNNEL_RUN);
  const fill = (A, R, ramp, mod) => R.forEach(r => { const a = r[0] / SEG, b = r[1] / SEG; for (let i = Math.max(0, Math.floor(a)); i <= Math.min(N + 1, Math.ceil(b)); i++) A[i] = Math.max(A[i], ease01(Math.min((i - a) / ramp, (b - i) / ramp, 1)) * (mod ? mod(i) : 1)); });
  fill(tnA, tnRuns, TUNNEL.ramp);
  fill(rdA, rdRuns, RIDGE.ramp, i => lerp(RIDGE.lo, 1, vn(i * 0.012, 141)) * (1 - tnA[i]));   // 箭竹隧道那一段不算稜線（走在鞍部的箭竹裡，兩邊被包住）
  for (let i = 0; i <= N; i++) if (rdA[i] > 0) edgeK[i] *= 1 - rdA[i];   // 原本「只有一邊陡降」的稜線邊緣讓給兩邊都往下的稜線
}
S.ridgeAt = function(){ const f = R => R.map(r => ({ m0:Math.round(r[0]), m1:Math.round(Math.min(r[1], total)) })); return { ridge:f(rdRuns), tunnel:f(tnRuns) }; };   // 測試用：稜線步道、箭竹隧道每一段的起訖（公尺）
// ───────── 特殊路面（2026-12-08 主人同意的新地形：棧橋、小溪和小木橋、石瀑、吊橋）─────────
// 一小段路的路面換一張圖，兩邊地形照種類變。零件和位置分開：SURF 是零件，SURF_RUN 寫每座山放在哪（之後開新山只要填位置）。走路、爬階梯的節奏都不動
// flat：這段收成幾乎平的、不做階梯；rail：兩邊有欄杆；dip：兩邊路緣外往下掉幾公尺；gw：兩邊地面只畫到離路多遠（再出去是山谷）；water：兩邊鋪一片水；ramp：頭尾幾段慢慢換
// 查證（2026-12-08）：
//   棧橋：玉山主線（塔塔加登山口到排雲山莊）沿線很多座木棧橋，查不到官方的座數和每座的位置：照 every 的間隔放，五座山共用的前段位置一樣（surfHash 不跟山走）
//   小溪：抹茶山走完產業道路、過了通天橋才是登山步道，橋在聖母山莊前約 1.6 公里
//   石瀑：玉山前峰最後約 500 公尺是連續爬升的石瀑區（玉山國家公園管理處）。雪山黑森林的石瀑查不到位置，不放
//   吊橋：太平山見晴懷古步道接近終點有 1 號、2 號吊橋（主人 2026-12-08 決定：照完整步道放）
// 立體地面的著色器只有兩格換路面的圖（山腰步道的兩種路面也用這兩格）：有山腰步道的山在立體地面上不畫特殊路面；一座山在立體地面上最多兩種特殊路面
const SURF = {
  bridge:{ art:'ground_bridge', flat:true, dip:4.5, rail:true, ramp:1.5 },
  stream:{ art:'ground_bridge', flat:true, dip:0.9, water:true, ramp:1.5 },
  boulder:{ art:'ground_boulder', ramp:6 },
  susp:{ art:'ground_susp', flat:true, dip:7, gw:0.15, ramp:2 }
};
const SURF_EDGE = 0.9, SURF_SLOPE = 0.03, SURF_WATER = { art:'ground_stream', y:0.45, w:10 };   // 水面在路面下幾公尺、往兩邊鋪多寬
const SURF_RUN = SX.TRAIL.SURF_RUN;
// 倒木橫路（2026-12-08 主人決定：這種森林真的常見就可以放，不用查到固定地點）：一根長苔的倒木橫在路中間，登山客照原本的步伐走過去。
//   太平山見晴懷古步道（檜木霧林，倒木是這條步道的特色）、雪山黑森林（冷杉林）、玉山主線前峰登山口到白木林（鐵杉、冷杉林）。阿里山是整理過的觀光步道，不放
const LOG_RUN = SX.TRAIL.LOG_RUN;
const LOG = { off:70, every:[150, 240], seek:25 };   // 第一根離起點多遠、每隔幾公尺一根、落在階梯上時最多往前找幾段
let sfA = new Float32Array(2), sfK = new Uint8Array(2), sfRuns = [], sfKinds = [], sfOpen = false;   // sfA：每段多像特殊路面（0～1）；sfK：哪一種（sfKinds 的第幾個 + 1，0 沒有）；sfOpen：有沒有兩邊看得到山谷的
function sfQ(i){ return i < 0 ? 0 : i > N + 1 ? N + 1 : i; }
function sfAt(i){ return sfA[sfQ(i)] || 0; }
function sfDef(i){ const k = sfK[sfQ(i)]; return k ? SURF[sfKinds[k - 1]] : null; }
function sfOf(i, key){ const D = sfDef(i); return D && D[key] ? sfA[sfQ(i)] : 0; }   // 這一段多像「有這個性質的特殊路面」
function surfHash(n){ let h = Math.imul(n + 1, 2654435761); h = Math.imul(h ^ (h >>> 15), 2246822519); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; }   // 不跟山走的固定亂數（共用路段每座山位置一樣）
function buildSurf(){
  sfA = new Float32Array(N + 2); sfK = new Uint8Array(N + 2); sfRuns = []; sfKinds = [];
  const wp = (M && M.waypoints) || [], put = (k, a, b) => { if (b > a && a > 20 && b <= total) sfRuns.push({ k:k, a:a, b:b }); };
  ((M && SURF_RUN[M.id]) || []).forEach(R => {
    if (R.every) {
      const a0 = wpM(R.from), b0 = wpM(R.to); if (a0 == null || b0 == null) return;
      for (let m = a0 + R.every[0] / 2, n = 0; m < b0 - R.clear; m += lerp(R.every[0], R.every[1], surfHash(n * 2)), n++) {
        const len = lerp(R.len[0], R.len[1], surfHash(n * 2 + 1));
        if (!wp.some(w => w.m > m - R.clear && w.m < m + len + R.clear)) put(R.k, m, m + len);
      }
    } else { const e = wpM(R.before); if (e != null) put(R.k, e - R.back, R.len ? e - R.back + R.len : e); }
  });
  sfRuns.forEach(r => {
    let ki = sfKinds.indexOf(r.k); if (ki < 0) ki = sfKinds.push(r.k) - 1;
    const D = SURF[r.k], a = r.a / SEG, b = r.b / SEG;
    for (let i = Math.max(0, Math.floor(a - D.ramp)); i <= Math.min(N + 1, Math.ceil(b + D.ramp)); i++) { const w = ease01(Math.min((i - a) / D.ramp + 0.5, (b - i) / D.ramp + 0.5, 1)); if (w > sfA[i]) { sfA[i] = w; sfK[i] = ki + 1; } }
  });
  sfOpen = sfRuns.some(r => SURF[r.k].gw != null);
  for (let i = 0; i <= N + 1; i++) { const o = sfOf(i, 'dip'); if (o > 0) { rdA[i] *= 1 - o; tnA[i] *= 1 - o; } }   // 橋上不算稜線、箭竹隧道
}
S.surfAt = function(){ return sfRuns.map(r => ({ kind:r.k, m0:Math.round(r.a), m1:Math.round(r.b) })); };   // 測試用：特殊路面每一段的起訖（公尺）、哪一種
// 這一邊地面畫到離路多遠（gw 是平常的寬）：山腰步道陡降那一邊只畫到 CT.gw 公尺（路緣外再陡降約四公尺），再出去是霧和背景的山谷、遠山、雲海（valleyMist）
// （外緣照樣淡進霧裡：skirtEdge／skirtIn）。路往上爬，不收窄的話前面幾十公尺陡降的山坡會一路蓋到地平線上，看不到山谷
function ctGw(gw, i, side){ const q = i < 0 ? 0 : i > N + 1 ? N + 1 : i, d = side === -ctU[q] ? ctD[q] : 0, r = rdA[q] || 0, g = d > 0 ? lerp(gw, Math.min(gw, CT.gw), d) : gw; const g2 = r > 0 ? lerp(g, Math.min(g, RIDGE.gw), r) : g, D = sfDef(q); return D && D.gw != null ? lerp(g2, Math.min(g2, D.gw), sfA[q]) : g2; }   // 稜線步道兩邊都收窄；吊橋兩邊是空的
// 土坎切面、路緣土邊的顏色在色表從第幾格開始（+0 背光、+1 一般、+2 受光）：一般是這座山的土坎色；山腰步道那幾段換成泥土色，碎石路上坡換成石壁的灰白
function soilIx(i, side){ return ctAt(i) > 0.5 ? (ctGv(i) && ctUp(i) === side ? 51 : 54) : 21; }
function buildContour(){
  ctA = new Float32Array(N + 2); ctD = new Float32Array(N + 2); ctV = new Uint8Array(N + 2); ctU = new Int8Array(N + 2); ctRuns = [];
  const C = TH.contour; if (!C) return;
  const e = Math.floor(total / SEG) - 16, ok = new Uint8Array(N + 2), sn = new Float32Array(N + 2), pG = (C.gravel || 0) / ((C.dirt || 0) + (C.gravel || 0));
  const st = i => vn(i * 0.028, 11) > STAIR_RUN[TH.trail || 'dirt'];   // 跟 buildElev 同一個判斷：這裡本來是不是連續階梯
  for (let i = CT.from; i < e; i++) {   // 前後 CT.edge 段都不是連續階梯；路線在這附近彎來彎去的程度（真實路線的彎，不含極小的擺動）
    let s = 0; for (let d = -CT.edge; d <= CT.edge; d++) s |= st(i + d) ? 1 : 0;
    ok[i] = s ? 0 : 1; s = 0;
    for (let d = -CT.win; d <= CT.win; d++) { const q = clamp(i + d, 0, N); s += Math.abs(curve[q]); }
    sn[i] = s;
  }
  const L = []; for (let i = CT.from; i < e; i++) L.push(sn[i]); L.sort((a, b) => a - b);
  const thr = L.length ? L[(L.length * 0.35) | 0] * CT.sin : 0;   // 比這座山三成五的路段彎：看起來沿著山腰繞
  // lv 0：不是階梯＋彎；1：不是階梯；2：彎（階梯收成緩坡）；3：都不看。挑到的總長夠 CT.cover 就停
  const pick = lv => {
    const out = []; let i = CT.from;
    while (i < e) {
      let run = 0; while (i + run < e && (lv >= 2 || ok[i + run])) run++;
      const len = Math.round(lerp(CT.len[0], CT.len[1], Hh(i, 971))), n = Math.min(run, len);
      if (run >= CT.len[0] && (lv === 1 || lv === 3 || sn[i + (n >> 1)] >= thr)) { out.push([i, i + n]); i += n + Math.round(lerp(CT.gap[0], CT.gap[1], Hh(i, 972))); }
      else i += run < CT.len[0] ? run + 1 : 1;
    }
    return out;
  };
  let R = [];
  const covOf = A => A.reduce((a, r) => a + r[1] - r[0], 0);
  for (let lv = 0; lv < 4; lv++) { R = pick(lv); if (covOf(R) >= CT.cover[0] * e) break; }
  while (R.length > 1 && covOf(R) > CT.cover[1] * e) {   // 太多：拿掉最不彎的那一段（原本的鋪面、階梯還是主角）
    let b = 0; for (let k = 1; k < R.length; k++) if (sn[(R[k][0] + R[k][1]) >> 1] < sn[(R[b][0] + R[b][1]) >> 1]) b = k;
    R.splice(b, 1);
  }
  let nG = 0, prevU = 0;
  for (let k = 0; k < R.length; k++) {
    const a = R[k][0], b = R[k][1];
    let g = k === 0 ? (pG > 0.5 ? 1 : 0) : (Hh(a, 973) < pG ? 1 : 0);
    if (k === R.length - 1 && R.length >= 3 && (nG === 0 || nG === R.length - 1)) g = nG === 0 ? 1 : 0;   // 兩種都至少一段
    nG += g;
    let xs = 0; for (let i = a; i < b; i++) xs += xSlope[Math.min(i, N)];
    xs /= b - a;
    const u = k && a - R[k - 1][1] < CT.keep ? prevU : Math.abs(xs) < 0.06 ? (prevU ? -prevU : 1) : (xs > 0 ? 1 : -1); prevU = u;   // 上坡跟著原本的橫坡（分不出來就跟上一段反邊）；離上一段不到 CT.keep 段＝還在同一面山坡，同一邊
    ctRuns.push({ a:a, b:b, v:g, u:u });
    for (let i = Math.max(0, a - CT.tail); i <= Math.min(N + 1, b + CT.tail); i++) {
      const w = ease01(Math.min((i - a + CT.ramp) / (2 * CT.ramp), (b + CT.ramp - i) / (2 * CT.ramp), 1)), wd = ease01(Math.min((i - a + CT.tail) / CT.tail, (b + CT.tail - i) / CT.tail, 1));   // 頭尾各 2×CT.ramp 段（約 20 公尺）慢慢換；陡降的山坡再往外延伸 CT.tail 段
      if (wd > ctD[i]) { ctD[i] = wd; if (!(ctA[i] > 0)) ctU[i] = u; }
      if (w > ctA[i]) { ctA[i] = w; ctV[i] = g; ctU[i] = u; }
    }
  }
  const rb = railFrom();
  if (rb != null) {   // 舊鐵道枕木路：整段一種路面（蓋掉這段裡原本挑的落葉土路、碎石路），上坡照這段平均的橫坡固定在同一邊
    const a = Math.floor(rb / SEG), b = e; let xs = 0; for (let i = a; i < b; i++) xs += xSlope[Math.min(i, N)];
    const u = xs >= 0 ? 1 : -1;
    ctRuns = ctRuns.filter(r => r.a < a); ctRuns.forEach(r => { r.b = Math.min(r.b, a); }); ctRuns.push({ a:a, b:b, v:2, u:u });
    for (let i = Math.max(0, a - CT.tail); i <= Math.min(N + 1, b + CT.tail); i++) {
      const w = ease01(Math.min((i - a + CT.ramp) / (2 * CT.ramp), (b + CT.ramp - i) / (2 * CT.ramp), 1)), wd = ease01(Math.min((i - a + CT.tail) / CT.tail, (b + CT.tail - i) / CT.tail, 1));
      if (wd > ctD[i]) { ctD[i] = wd; if (!(ctA[i] > 0)) ctU[i] = u; }
      if (w > 0 && w >= ctA[i]) { ctA[i] = w; ctV[i] = 2; ctU[i] = u; }
    }
  }
  for (let i = 0; i <= N + 1; i++) { const o = sfOf(i, 'dip'); if (o > 0) { ctA[i] *= 1 - o; ctD[i] *= 1 - o; } }   // 橋、吊橋那一小段不算山腰步道（兩邊都是空的）
  for (let i = 0; i <= N; i++) {   // 橫坡往上坡那邊推、稜線邊緣（edgeK 的陡降）讓給山腰步道自己的陡降
    const c = ctA[i]; if (c <= 0) continue;
    xSlope[i] = lerp(xSlope[i], ctU[i] * CT.xs, c); edgeK[i] *= 1 - c;
  }
}
S.contourAt = function(){ return ctRuns.map(r => ({ m0:Math.round(r.a * SEG), m1:Math.round(r.b * SEG), kind:['dirt', 'gravel', 'rail'][r.v], up:r.u })); };   // 測試用：山腰步道每一段的起訖（公尺）、哪一種、上坡在哪邊（1 右、-1 左）
const TDN = [RW, RW + BANKW, RW + 0.6, RW + 1.8, RW + 4.5, RW + 10, 0], TDF = [RW, RW + BANKW, RW + 3, RW + 10, 0];   // 第一格＝土坎切面；近處切細、遠處切粗（最後一格＝稜線邊緣）
// TDF_J 段以外改用遠處切法。以前在第 60 段直接換：那一段兩側山坡的輪廓、明暗一下子變另一個形狀，走路時遠處一段一段跳。
// 現在換之前 TD_MORPH 段開始，近處切法多出來的兩條帶子（TDM 是 -1 的）高度慢慢拉成兩旁的直線、第 3 條移到遠處切法的位置，
// 到換的那一段時形狀已經跟遠處切法一模一樣（只是多兩個在直線上的點）
const TDF_J = 60, TD_MORPH = 8, TDM = [0, 0, -1, RW + 3, -1, 0, 0];
function tdMorph(z){ return clamp((z / SEG - (TDF_J - 1 - TD_MORPH)) / TD_MORPH, 0, 1); }
const FAR_FADE = 30, FAR_FADE_A = 0.65, FAR_FADE_H = 0.35;   // 最遠幾段淡出；透明度在最遠的 65% 裡變、霧色在最遠 35% 以內已經全是霧
// 地面的外緣一律淡進霧裡（2026-11-24 回報：遠處山坡像硬邊貼紙浮在雲海上、灰綠色的多邊形浮在天空）：
// 以前稜線外緣接一片 10×16 公尺的深色「往下掉的山坡」，下緣又是一條硬邊，底下直接露出雲海；往上長的山壁外緣也是一條硬邊貼著天空。
// 現在兩側地面的最外緣（離路 gwAt 公尺那條線）兩邊各蓋一段霧色漸層：往外 out 公尺從霧到透明（畫面上最多 px 像素，skirtEdge）、地面那邊往內 in 公尺從霧到透明（skirtIn），
// 地面不論往下掉還是往上長，邊緣都融進霧和雲海。霧色貼圖一張（換霧色才重做），每段每邊只多畫幾個三角形，WebGL 同一批
// 往外是順著最外那條帶子（離路 RW+10 公尺 → 外緣）的方向延伸，不是畫面上的正上、正下（2026-11-24 玉山急轉角遠處地面一格一格的直角鋸齒）：
// 以前上下兩塊是左右兩邊垂直的平行四邊形，急彎時外緣在畫面上斜得很厲害，往下那塊會蓋到這一段自己的地面，一段一段的直邊排成階梯。
// 現在每一頭的延伸只看這一頭（相鄰兩段共用的那一頭算出一樣的點），一段一段的霧剛好接成一條，不蓋到自己的地面
const SKIRT = { out:9, px:110, in:2, a:0.85 };   // in：地面那邊從最外緣往內幾公尺淡進霧（skirtIn）
// 霧色貼圖 4×64：第 32～64 列上緣是霧、往下淡到透明（外緣對到第 32.5 列，往外 out 公尺／往內 in 公尺對到第 63.5 列）
let skirtC = null;
function skirtTex(){
  if (skirtC && skirtC.hk === hazeCss) return skirtC;
  free(skirtC); const c = mk(4, 64), g = c.getContext('2d');
  for (let h = 0; h < 2; h++) { const gr = g.createLinearGradient(0, h * 32, 0, h * 32 + 32); for (let q = 0; q <= 8; q++) gr.addColorStop(q / 8, rgba(hazeRgb, ease01(h ? 1 - q / 8 : q / 8).toFixed(3))); g.fillStyle = gr; g.fillRect(0, h * 32, 4, 32); }
  c.hk = hazeCss; return (skirtC = c);
}
// 一頭（第 n1 條＝外緣、第 n1-1 條＝離路 RW+10 公尺）往外延伸到哪裡：沿著這條帶子的方向，每公尺多少像素照這一頭自己的透視；太近鏡頭時整體縮到 px 像素
// 近端（near）的 tY1 往下多蓋了 SEAM_Y 像素，扣回真正的邊：相鄰兩段共用的那一頭才算出同一個點（霧不會疊兩層、也不會一階一階）
const SKP = new Float32Array(8);
function skirtEnd(X, Y, D, n1, o, near){
  const sy = near ? SEAM_Y : 0, qx = X[n1], qy = Y[n1] - sy, px = X[n1 - 1], py = Y[n1 - 1] - sy;
  const L = Math.max(0.05, D[n1] - D[n1 - 1]), vx = (qx - px) / L, vy = (qy - py) / L;
  const f = Math.min(1, SKIRT.px * U / Math.max(1e-3, Math.hypot(vx, vy) * SKIRT.out));
  SKP[o] = qx; SKP[o + 1] = qy; SKP[o + 2] = qx + vx * SKIRT.out * f; SKP[o + 3] = qy + vy * SKIRT.out * f;
}
// 這一段一邊的外緣（近端 tX1/tY1/tD1、遠端 tX2/tY2/tD2 的第 n1 條）：外緣→外側一塊四邊形，切兩個三角形各自對好貼圖（四個角的漸層位置都對）
function skirtEdge(xa, ya, xb, yb, n1, a){
  if (a < 0.01 || !TEX_MTX) return;
  skirtEnd(tX1, tY1, tD1, n1, 0, true); skirtEnd(tX2, tY2, tD2, n1, 4, false);
  const iax = SKP[0], iay = SKP[1], oax = SKP[2], oay = SKP[3], ibx = SKP[4], iby = SKP[5], obx = SKP[6], oby = SKP[7];
  if (Math.max(iax, oax, ibx, obx) < -2 || Math.min(iax, oax, ibx, obx) > W + 2 || Math.max(iay, oay, iby, oby) < -2 || Math.min(iay, oay, iby, oby) > H + 2) return;
  const T = skirtTex(), o = T.po || (T.po = { c:T }), p = patOf(o), m = TEX_MTX, k = 1 / 31;
  ctx.globalAlpha = a; ctx.fillStyle = p;
  for (let t = 0; t < 2; t++) {   // 貼圖座標：x 0～4 是這一段從近到遠，y 32.5～63.5 是外緣到外側
    if (t === 0) { m.a = (ibx - iax) / 4; m.b = (iby - iay) / 4; m.c = (obx - ibx) * k; m.d = (oby - iby) * k; }
    else { m.a = (obx - oax) / 4; m.b = (oby - oay) / 4; m.c = (oax - iax) * k; m.d = (oay - iay) * k; }
    m.e = iax - m.c * 32.5; m.f = iay - m.d * 32.5; p.setTransform(m);
    ctx.beginPath(); ctx.moveTo(iax, iay);
    if (t === 0) { ctx.lineTo(ibx, iby); ctx.lineTo(obx, oby); } else { ctx.lineTo(obx, oby); ctx.lineTo(oax, oay); }
    ctx.closePath(); ctx.fill();
  }
}
// 地面最外緣往內 SKIRT.in 公尺這一條（沿著這段最外面那條帶子）從透明慢慢變成霧：用離路中心幾公尺量，不是畫面上的上下，
// 前後兩段共用的那條邊兩端是同一個位置、同一個濃淡，一路接得起來。近端用真正的邊（tY1 扣掉 SEAM_Y），不跟前一段的霧疊兩次
const SKUV = new Float64Array(8);
function skirtIn(n1, a){
  const k = n1 - 1, Dk1 = tD1[k], Dn1 = tD1[n1], Dk2 = tD2[k], Dn2 = tD2[n1];
  if (a < 0.01 || !(Dn1 > Dk1) || !(Dn2 > Dk2)) return;
  const xo1 = tX1[n1], yo1 = tY1[n1] - SEAM_Y, xo2 = tX2[n1], yo2 = tY2[n1];
  if (Math.max(xo1, xo2, tX1[k], tX2[k]) < -2 || Math.min(xo1, xo2, tX1[k], tX2[k]) > W + 2 || Math.max(yo1, yo2, tY1[k], tY2[k]) < 0 || Math.min(yo1, yo2, tY1[k] - SEAM_Y, tY2[k]) > H) return;
  const D1 = Math.max(Dk1, Dn1 - SKIRT.in), D2 = Math.max(Dk2, Dn2 - SKIRT.in), u1 = (D1 - Dk1) / (Dn1 - Dk1), u2 = (D2 - Dk2) / (Dn2 - Dk2);
  const xi1 = lerp(tX1[k], xo1, u1), yi1 = lerp(tY1[k] - SEAM_Y, yo1, u1), xi2 = lerp(tX2[k], xo2, u2), yi2 = lerp(tY2[k], yo2, u2);
  // 貼圖第二半（第 32～64 列）：上緣是霧、往下淡到透明。外緣對到第 32.5 列、往內 SKIRT.in 公尺對到第 63.5 列（不夠寬就照比例）
  const v1 = (32.5 + 31 * (Dn1 - D1) / SKIRT.in) / 64, v2 = (32.5 + 31 * (Dn2 - D2) / SKIRT.in) / 64, T = skirtTex(), o = T.po || (T.po = { c:T });
  ctx.globalAlpha = a; ctx.fillStyle = patOf(o);
  if (ctx.gpu) { const U2 = SKUV; U2[0] = 0.5; U2[1] = v1; U2[2] = 0.5; U2[3] = 32.5 / 64; U2[4] = 0.5; U2[5] = 32.5 / 64; U2[6] = 0.5; U2[7] = v2; ctx.uvs = U2; }
  else {   // Canvas 2D：三個角（內近、外近、外遠）決定一個仿射
    const m = TEX_MTX || new DOMMatrix(), cy = (yo1 - yi1) / (64 * (32.5 / 64 - v1)), cx = (xo1 - xi1) / (64 * (32.5 / 64 - v1));
    m.a = (xo2 - xo1) / 4; m.b = (yo2 - yo1) / 4; m.c = cx; m.d = cy; m.e = xi1 - cx * v1 * 64; m.f = yi1 - cy * v1 * 64; o.p2.setTransform(m);
  }
  ctx.beginPath(); ctx.moveTo(xi1, yi1); ctx.lineTo(xo1, yo1); ctx.lineTo(xo2, yo2); ctx.lineTo(xi2, yi2); ctx.closePath(); ctx.fill();
  ctx.uvs = null;
}
// 遠處地面和天空的交界（2026-11-24 回報：開闊草原跟天空之間一條筆直的地平線）：離鏡頭 HZB.z 公尺以外的地面畫完時，
// 在那些地面最高的地方（畫面上最上面那條，通常是翻過坡頂那條線）蓋一條起伏的霧帶：往上淡進天空、往下淡進遠處的地面。
// 比較近的地面、樹之後才畫，不會被霧蓋到。霧帶貼圖一張（上緣高高低低，換霧色才重做）
// 霧帶沿著畫面寬切 HZK 格，每一格跟著那裡 HZB.z 公尺以外地面最高的地方（sky：每條格線上遠處地面最高到哪裡）。以前整條霧帶只放在最高的那一點的高度：
// 轉彎時遠處的山只在畫面一邊比較高，另一邊比較低的坡頂整條沒有霧，草地和遠山之間一條筆直的硬邊（2026-11-24 轉彎巡檢 玉山東峰 3755 公尺）
const HZB = { z:6, zf:60, fMin:0.3, up:30, dn:40, a:0.75, w:300, k:0.85 }, HZK = 24;   // z：這麼遠以外的地面才算進霧帶的高度（以前 60 公尺：近一點的坡頂整條沒有霧，草地和遠山之間一條硬邊，2026-11-24 轉彎巡檢 玉山東峰 3755、玉山前峰 846 公尺；10 公尺時稜線上往外掉的陡坡，離鏡頭 6～10 公尺那一截跟天空之間還是一條筆直的硬邊，嘉明湖 4496 公尺）；坡頂比 zf 近時霧帶整條縮小（最小 fMin 倍），不會一大片霧蓋在近處的樹叢上
// 第二條霧帶 gap：比較近的坡頂跟後面更遠的地面之間隔著一段露出背景（轉彎時遠處的地面只在畫面一邊，中間是山谷），那個坡頂也是一條地面和背景的交界，也蓋一段霧
// （2026-11-24 轉彎巡檢 玉山東峰 782 公尺：以前這種坡頂被舊的外緣霧一塊塊蓋住，外緣霧改順著帶子方向以後露出一條硬邊）
const hzA = () => ({ y:Infinity, on:false, zd:0, sky:new Float32Array(HZK + 1), bot:new Float32Array(HZK + 1), lx:0, ly:0, nx:0, ny:0, z:Infinity });
const GAPN = new Float32Array(HZK + 1);   // 這一段新露出來的坡頂（畫完這段的地面馬上蓋霧，在這段的樹、草叢底下，不會一條霧蓋在樹上）
const HZS = [hzA(), hzA()];   // 現場畫、遠景快取各一份（快取一格只畫一截）
const SGT = new Float32Array(HZK + 1), SGB = new Float32Array(HZK + 1);   // 這一段地面在每條格線上的上緣（遠端的邊）、下緣（近端的邊）
// 一條邊 (xa,ya)→(xb,yb) 蓋過的格線上，A 記最上面（hi）或最下面（lo）
function edgeAt(A, xa, ya, xb, yb, lo){
  if (xb < xa) { let t = xa; xa = xb; xb = t; t = ya; ya = yb; yb = t; }
  const bw = W / HZK, k0 = Math.max(0, Math.ceil(xa / bw)), k1 = Math.min(HZK, Math.floor(xb / bw)), d = xb - xa;
  for (let k = k0; k <= k1; k++) { const y = d > 1e-3 ? ya + (yb - ya) * (k * bw - xa) / d : (lo ? Math.max(ya, yb) : Math.min(ya, yb)); if (lo ? y > A[k] : y < A[k]) A[k] = y; }
}
// 這一段的地面畫完：併進霧帶的記錄。比目前最上面還高＝新的天際線（最後整條一起蓋）；比目前最下面還低、中間隔開＝露出背景的坡頂，回傳 true（GAPN 有值，馬上蓋）
function skyMerge(S, z){
  let any = false; GAPN.fill(Infinity);
  for (let k = 0; k <= HZK; k++) {
    const t = SGT[k], b = SGB[k]; if (!(t < Infinity && b > -Infinity)) continue;
    if (!(S.sky[k] < Infinity)) { S.sky[k] = t; S.bot[k] = b; if (z < S.z) S.z = z; continue; }
    if (t < S.sky[k]) { S.sky[k] = t; if (z < S.z) S.z = z; }
    if (t > S.bot[k] + 2) { GAPN[k] = t; any = true; }
    if (b > S.bot[k]) S.bot[k] = b;
  }
  return any;
}
// 霧帶在由遠到近畫到離鏡頭幾公尺時蓋上去（hzPlan）。以前固定等到離鏡頭 HZB.z 公尺才蓋：天際線在幾十公尺外時，中間那幾十公尺路旁的樹、芒草、草叢都已經畫好，
// 整條霧蓋在它們上面，再被更近的樹切出一條平的邊，像一層放錯位置的霧（2026-11-25 回報：晚上阿里山坡頂前，霧色比夜裡的樹亮很多，特別明顯）。
// 現在先量一遍遠處地面的上緣：霧帶的範圍（天際線往下 HZB.dn 像素、照遠近縮小）碰得到的地面裡最近的那一段一畫完就蓋，
// 霧帶底下的地面跟以前一樣全部都在霧的下面，比那一段近的樹和草叢畫在霧的上面
const HZT = new Float32Array(DRAW * (HZK + 1)), HZR = Array.from({ length:DRAW }, (_, j) => HZT.subarray(j * (HZK + 1), (j + 1) * (HZK + 1))), HZP = new Float32Array(HZK + 1);
function hzPlan(b, jHi){
  let j, k, side, z = Infinity, j0 = jHi + 1; HZP.fill(Infinity);
  for (j = jHi; j >= 0 && pZ[j] >= HZB.z; j--) {   // 跟 drawWorld 同一套條件：哪幾段的地面算進天際線
    const R = HZR[j]; R.fill(Infinity); j0 = j;
    const y2 = pY[j + 1], s2 = pS[j + 1], x2 = pX[j + 1];
    if (ease01(farA(j, DRAW - 1, FAR_FADE) / FAR_FADE_A) <= 0.05 || y2 - 0.6 * s2 > H + 80 || !(pY[j] - y2 > 0.2)) continue;
    const i = b + j, DS = j < TDF_J ? TDN : TDF, nS = DS.length, gw2 = gwAt(pZ[j + 1]), mo2 = DS === TDN ? tdMorph(pZ[j + 1]) : 0, dW2 = rwAt(i + 1) - RW;
    let lx = 0, ly = 0;
    for (side = -1; side <= 1; side += 2) {
      bandEnd(i + 1, side, DS, nS, dW2, gw2, mo2, x2, y2, s2, tX2, tY2, tD2, tH2);
      for (k = 0; k < nS - 1; k++) edgeAt(R, tX2[k], tY2[k], tX2[k + 1], tY2[k + 1], false);
      if (side > 0) edgeAt(R, lx, ly, tX2[0], tY2[0], false); else { lx = tX2[0]; ly = tY2[0]; }
    }
    for (k = 0; k <= HZK; k++) if (R[k] < HZP[k]) { HZP[k] = R[k]; if (pZ[j + 1] < z) z = pZ[j + 1]; }
  }
  const dn = HZB.dn * U * clamp((z - HZB.z) / (HZB.zf - HZB.z), HZB.fMin, 1);   // 霧帶下緣離天際線幾像素（跟 horizonBand 同一個縮放）
  for (j = j0; j <= jHi; j++) { const R = HZR[j]; for (k = 0; k <= HZK; k++) if (R[k] < HZP[k] + dn) return pZ[j]; }
  return HZB.z;
}
let hzbC = null;
function hzbTex(){
  if (hzbC && hzbC.hk === hazeCss) return hzbC;
  free(hzbC); const w = 256, h = 64, c = mk(w, h), g = c.getContext('2d'), im = g.createImageData(w, h), d = im.data, cy = h * HZB.up / (HZB.up + HZB.dn), hr = hazeRgb;
  for (let x = 0; x < w; x++) {
    const u = x / w * TAU, off = (Math.sin(u * 2 + 1.1) * 0.5 + Math.sin(u * 5 + 0.3) * 0.3 + Math.sin(u * 11 + 2.2) * 0.2) * 7, amp = 0.82 + 0.18 * Math.sin(u * 3 + 0.7);   // 整數倍頻率：左右頭尾接得起來
    for (let y = 0; y < h; y++) {
      const t = y - (cy + off), v = t < 0 ? ease01(1 + t / (cy + off)) : ease01(1 - t / (h - cy - off)), p = (y * w + x) * 4;
      d[p] = hr[0]; d[p + 1] = hr[1]; d[p + 2] = hr[2]; d[p + 3] = 255 * amp * v;
    }
  }
  g.putImageData(im, 0, 0); c.hk = hazeCss; return (hzbC = c);
}
// 一格一格斜貼（格線對齊實際像素：相鄰兩格的直邊不會反鋸齒疊出細線）；貼圖橫向照世界方向捲動，跨過貼圖頭尾的那一格切兩塊
function horizonBand(y, a, sky, z, lim, ka){
  if (!(y < H) || a < 0.01) return;
  const f = clamp((z - HZB.z) / (HZB.zf - HZB.z), HZB.fMin, 1), T = hzbTex(), w = HZB.w * U, up = HZB.up * U * f, hh = (HZB.up + HZB.dn) * U * f, off = headAt((bG + jhG + fhG) * SEG) * F * HZB.k, bw = W / HZK, tw = T.width, th = T.height;
  ctx.globalAlpha = a;
  for (let k = 0; k < HZK; k++) {
    const ya = sky[k], yb = sky[k + 1]; if (!(ya < H + up && yb < H + up) || (lim && Math.abs(ya - yb) > lim * bw)) continue;   // lim：第二條霧帶相鄰兩格高差太大就是不同的坡頂，不接起來
    if (ka) { const q = Math.min(ka[k], ka[k + 1]); if (q < 0.01) continue; ctx.globalAlpha = a * q; }   // 轉視角：近處的坡頂不蓋霧
    const xa = Math.round(k * bw * DPR) / DPR, xb = Math.round((k + 1) * bw * DPR) / DPR, ua = ((((xa + off) % w) + w) % w) / w * tw, du = (xb - xa) / w * tw;
    const cut = Math.min(du, tw - ua), xm = xa + (xb - xa) * cut / du;
    hzPiece(T, xa, ya - up, xm, lerp(ya, yb, cut / du) - up, ua, cut, hh, th);
    if (cut < du - 1e-3) hzPiece(T, xm, lerp(ya, yb, cut / du) - up, xb, yb - up, 0, du - cut, hh, th);
  }
  ctx.setTransform(DPR, 0, 0, DPR, OX, OY);
}
function hzPiece(T, xa, ya, xb, yb, sx, sw, hh, th){
  if (sw < 1e-3) return;
  ctx.setTransform(DPR * (xb - xa) / sw, DPR * (yb - ya) / sw, 0, DPR * hh / th, DPR * xa + OX, DPR * ya + OY); ctx.drawImage(T, sx, 0, sw, th, 0, 0, sw, th);
}
const tX1 = new Float32Array(8), tY1 = new Float32Array(8), tX2 = new Float32Array(8), tY2 = new Float32Array(8), tSh = new Float32Array(8);
const tD1 = new Float32Array(8), tH1 = new Float32Array(8), tD2 = new Float32Array(8), tH2 = new Float32Array(8);   // 帶子每一條離路中心幾公尺、地面多高
// 一端（第 i 段近端）兩側山坡帶子的位置：D 離路中心、Ht 地形高度、X/Y 畫面位置。mo：換成遠處切法前壓平到哪裡（0～1）
function bandEnd(i, side, DS, nS, dW, gw, mo, x, y, s, X, Y, D, Ht){
  let k; gw = ctGw(gw, i, side);   // 山腰步道陡降那一邊地面收窄
  for (k = 0; k < nS; k++) { D[k] = k === nS - 1 ? gw : (mo > 0 && TDM[k] > 0 ? lerp(DS[k], TDM[k], mo) : DS[k]) + dW + (k === 1 ? bankWd(i, side) - BANKW : 0); if (gw < GW * 0.4 && k < nS - 1) D[k] = Math.min(D[k], gw - (nS - 1 - k) * 0.6); Ht[k] = terrH(i, side, D[k]); }   // 外緣收窄到比平常最窄還窄（山腰步道陡降那一邊 ctGw）時，裡面的帶子一條一條往內讓，不會疊過外緣   // 第 1 條（土坎頂）跟著斜土堤的寬往外
  if (mo > 0) for (k = 1; k < nS - 1; k++) if (TDM[k] < 0) Ht[k] = lerp(Ht[k], lerp(Ht[k - 1], Ht[k + 1], (D[k] - D[k - 1]) / (D[k + 1] - D[k - 1])), mo);
  for (k = 0; k < nS; k++) { X[k] = x + side * D[k] * s; Y[k] = y - Ht[k] * s; }
}
const tLvS = new Int8Array(16);
// 這一邊草地那幾條帶子在 a～b 這一截的形狀（給 texRun；重複用同一個函式，不每段每邊產生新的小函式，少一點記憶體回收的停頓）
let gNS = 0;
// 這一側坡面的貼圖要從這段的幾成開始切（0＝近端、1＝遠端）：每一小塊坡面（兩條相鄰的帶子）上緣進畫面下緣的比例，取最早的；整塊在畫面左右以外的不算
function grassVisT(nS){
  let t = 1;
  for (let k = 1; k < nS - 1; k++) {
    if (Math.max(tX1[k], tX1[k + 1], tX2[k], tX2[k + 1]) < 0 || Math.min(tX1[k], tX1[k + 1], tX2[k], tX2[k + 1]) > W) continue;
    const m1 = Math.min(tY1[k], tY1[k + 1]), m2 = Math.min(tY2[k], tY2[k + 1]), tk = m1 <= H + 2 ? 0 : m2 >= H + 2 ? 1 : (m1 - H - 2) / (m1 - m2);
    if (tk < t) t = tk;
  }
  return t;
}
// 坡面帶子的近端（tY1）往下多畫了 SEAM_Y 像素（yb：底色跟前一段之間不留縫）；半透明的貼圖、陰影照這個畫會跟前一段疊兩次，每段交界一條橫線，畫的時候扣回來
const SEAM_Y = 1.5;   // 以前 0.7：2D 畫布有貼圖的那段遠端往內縮 1 像素（gIn），0.7 蓋不滿，每段交界留 0.3 像素的縫透出後面（2026-11-24 掃描）
// 坡面底色、土坎切面（不透明、負責蓋滿）的近端：不是一律往下多蓋 SEAM_Y，而是往「前一段（更近的那段）的近端」那個方向多蓋（離這段近端那條線至少 SEAM_Y 像素、不超過前一段）。
// 急轉彎時遠處的路橫著走，一段一段的坡面在畫面上是往旁邊排、交界是斜的陡線：一律往下推等於往這段自己裡面縮，每段交界留一條斜縫透出後面的天空，
// 遠處山坡一條條斜紋（2026-11-24 轉彎巡檢：玉山 3091、9199、10119，玉山前峰 851，玉山西峰 4525…）。用前一段真正的位置定方向：橫著走、翻過坡頂摺回來都蓋得到。
// 前面幾段路中心沒有高度（y1 - y2 不到 0.2，整段不畫，連坡面也沒畫）時：近端一路伸到再往近處第一段真的有畫的那段的近端，把中間沒畫的那幾段一起蓋住；連著兩段以上時，每一點只蓋中間那幾段都朝著鏡頭的（三叉山 2588 翻過坡頂那一面不蓋）。
// 彎道裡翻過一個小坡頂，路中心連著好幾段沒有高度、兩旁的坡面卻還看得到（2026-11-24 轉彎巡檢：玉山東峰 857、3933，玉山 3523，玉山北峰 6643 公尺）
// tX1、tY1 本身不動（貼圖、陰影、霧照舊扣掉 SEAM_Y 用真正的邊）
const EX1 = new Float64Array(16), EY1 = new Float64Array(16), tXP = new Float64Array(16), tYP = new Float64Array(16), tDP = new Float64Array(16), tHP = new Float64Array(16);
const tXQ = new Float64Array(16), tYQ = new Float64Array(16), tDQ = new Float64Array(16), tHQ = new Float64Array(16), tFF = new Uint8Array(16), tLY = new Float64Array(16);   // nearExt 檢查中間沒畫的那幾段用
const gSkip = q => q >= 0 && !(pY[q] - pY[q + 1] > 0.2);   // 第 q 段的地面因為路中心沒有高度整段不畫
// jp、ip：前一段近端是第幾段（畫面上）、哪一段的地形（-1＝沒有前一段，照舊往下）
function nearExt(nS, side, DS, jp, ip){
  const j0 = jp, i0 = ip; let span = 0;
  while (gSkip(jp)) { span++; jp--; ip--; }   // 一路往近處找到第一段真的有畫的（找不到 jp 變 -1，照舊往下）
  if (jp >= 0) bandEnd(ip, side, DS, nS, rwAt(ip) - RW, gwAt(pZ[jp]), DS === TDN ? tdMorph(pZ[jp]) : 0, pX[jp], pY[jp], pS[jp], tXP, tYP, tDP, tHP);
  if (span > 1) {   // 連著好幾段沒畫：每一點只在中間那幾段都朝著鏡頭（越近的邊在畫面上越低）時才蓋過去；翻過坡頂背著鏡頭的那一面不蓋（不然遠處坡面接著坡頂浮在天空）
    for (let k = 0; k < nS; k++) { tFF[k] = 1; tLY[k] = tY1[k]; }
    for (let q = j0, iq = i0; q >= jp && q >= 0; q--, iq--) {
      if (q === jp) { for (let k = 0; k < nS; k++) if (tYP[k] < tLY[k] - 0.2) tFF[k] = 0; break; }
      bandEnd(iq, side, DS, nS, rwAt(iq) - RW, gwAt(pZ[q]), DS === TDN ? tdMorph(pZ[q]) : 0, pX[q], pY[q], pS[q], tXQ, tYQ, tDQ, tHQ);
      for (let k = 0; k < nS; k++) { if (tYQ[k] < tLY[k] - 0.2) tFF[k] = 0; tLY[k] = tYQ[k]; }
    }
  }
  for (let k = 0; k < nS; k++) {
    const x = tX1[k], y = tY1[k] - SEAM_Y, vx = jp >= 0 ? tXP[k] - x : 0, vy = jp >= 0 ? tYP[k] - y : 1, L = Math.hypot(vx, vy);
    if (jp < 0 || L < 0.05 || (span > 1 && !tFF[k])) { EX1[k] = tX1[k]; EY1[k] = tY1[k]; continue; }
    // 往前一段的方向伸到離左右兩條邊（這段近端那條線）都至少 SEAM_Y 像素：只看往下幾像素不夠，順便往旁邊移的那幾像素在斜的邊上會把邊抬回去，
    // 寬平台上前一段的點往旁邊散得很開時每段交界一條細縫（雪山 7302）；前後段往旁邊排（急轉彎）時邊是陡線，這樣量也只伸 SEAM_Y 左右
    let need = 0;
    for (let m = k - 1; m <= k + 1; m += 2) {
      if (m < 0 || m >= nS) continue;
      const ex = tX1[m] - tX1[k], ey = tY1[m] - tY1[k], el = Math.hypot(ex, ey);
      if (el < 0.05) continue;
      const vn = Math.abs(ex * vy - ey * vx) / el;   // 往前一段那個方向每走一單位，離這條邊多遠
      need = Math.max(need, SEAM_Y / Math.max(vn, 1e-3));
    }
    const f = span ? 1 : Math.min(need || SEAM_Y / Math.max(Math.abs(vy), 1e-3), 1);
    EX1[k] = x + vx * f; EY1[k] = y + vy * f;
  }
}
function grassPath(a, b){
  if (a <= TR_A0 + 1e-6) a = 0; if (b >= TR_B1 - 1e-6) b = 1;   // 頭尾那條一定從這段的近端畫到遠端：跟前後段的邊完全同一條線（對齊像素的那一點點差，會留一條透出底色的細縫）
  for (let k = 1; k < gNS - 1; k++) { ctx.moveTo(lerp(tX1[k], tX2[k], a), lerp(tY1[k] - SEAM_Y, tY2[k], a)); ctx.lineTo(lerp(tX1[k + 1], tX2[k + 1], a), lerp(tY1[k + 1] - SEAM_Y, tY2[k + 1], a)); ctx.lineTo(lerp(tX1[k + 1], tX2[k + 1], b), lerp(tY1[k + 1] - SEAM_Y, tY2[k + 1], b)); ctx.lineTo(lerp(tX1[k], tX2[k], b), lerp(tY1[k] - SEAM_Y, tY2[k], b)); ctx.closePath(); }
  if (GUV.T) grassUV(a, b);
}
// WebGL：坡面貼圖每個角自己的貼圖座標（離路中心幾公尺、世界位置 z），跟 grassPath 的點同順序。
// 以前整條只用一個仿射（對準第 1 條和第 kC 條帶子），外面幾條帶子高低不一樣，貼圖座標是推出去的：這段遠端和下一段近端在同一條線上卻對到貼圖不同的地方，
// 遠處山坡每段一條亮暗的橫紋（2026-11-24 掃描：三叉山 2975 右邊、合歡石門…，大範圍草色起伏那張最明顯）。每個角照實際位置給座標，共用的邊兩端一樣，接得起來
const GUV = { T:null, side:1, sA:1, sB:1, zA:0, uv:new Float64Array(64) };
function grassUV(a, b){
  const T = GUV.T, r = T.w / T.m, kv = r / T.c.height, ku = GUV.side * r / T.w, dzA = F / GUV.sA;
  const za = GUV.zA + F / lerp(GUV.sA, GUV.sB, a) - dzA, zb = GUV.zA + F / lerp(GUV.sA, GUV.sB, b) - dzA, z0 = Math.floor(za / T.m) * T.m, va = (za - z0) * kv, vb = (zb - z0) * kv, U = GUV.uv;
  for (let k = 1, o = 0; k < gNS - 1; k++, o += 8) {
    U[o] = lerp(tD1[k], tD2[k], a) * ku; U[o + 1] = va; U[o + 2] = lerp(tD1[k + 1], tD2[k + 1], a) * ku; U[o + 3] = va;
    U[o + 4] = lerp(tD1[k + 1], tD2[k + 1], b) * ku; U[o + 5] = vb; U[o + 6] = lerp(tD1[k], tD2[k], b) * ku; U[o + 7] = vb;
  }
}   // 兩側各自的坡面明暗（畫草叢時查）
function lvc(i, side){ return clamp((vn(i * 0.11 + side * 37.7, 21) - 0.5) / 0.14, -1, 1); }   // 世界固定的光影斑塊（-1 暗～1 亮，連續）
// 坡面陰影的顏色（-1～1 分 81 階，先做好不每幀產生字串）：背光偏藍紫、向陽暖黃
const SHC = []; for (let q = -40; q <= 40; q++) SHC.push(q < 0 ? 'rgba(34,40,80,' + (-q / 40 * 0.42).toFixed(3) + ')' : 'rgba(255,236,186,' + (q / 40 * 0.34).toFixed(3) + ')');
// 這一段近端在世界上的位置（公尺）：鏡頭前最近那段的近端被推到 NEAR_Z 時也算對，貼圖才不會在畫面最下面被擠壓、跳動
function zAt(j){ return (bG + offG) * SEG + pZ[j]; }
// 路旁貼圖：a 是整體不透明度（遠處淡入、貼近鏡頭淡出都乘在這裡），sh 是影子的不透明度（0＝不畫）
// 遠處很小的東西不是「小於幾像素就不畫」，而是在 2～4.5 像素之間慢慢淡入；離鏡頭不到 1.5 公尺的慢慢淡出（gz 由 proj 算好）
// 一種東西的地面影子：貼著底部的深色接觸陰影（最寬約 1.3 公尺：樹只壓在樹幹底下，石頭、灌木、長椅整個底部都壓著）＋腳下一圈淡淡的腳印影子，
// 合成一張存在這張圖上（單位：公尺，畫的時候乘上比例；跟太陽方向無關，做一次就好）；影子本來就是模糊的，每公尺 24 像素就夠
// 跟著太陽拉長的那一截（投影）另外畫：往鏡頭這邊（畫面下方）伸過去的部分會落在「比較近、比較晚畫」的地面上，
// 要等那幾段地面畫完才畫（castQ 排隊，castFlush 在那段地面畫完時畫），不然會被近處的地面蓋掉
const SHD_PPM = 24;
const SHD = { dx:-0.48, dy:0.88, len:0.32, cast:1 };
const AO_MIN = 0.55, AO_PX = 20;   // AO_PX：圖在畫面上不到這麼高（遠處）就不另外畫（接觸陰影只剩一兩個像素，看不出來，省效能）；每一棵植物、每一顆石頭根部的接觸陰影至少這麼濃（就算這一種不畫影子）：像長在土和石縫裡，不是貼紙浮在地上
function shdUpd(){
  const L = LOOK.shadow, ax = clamp((cSun[0] - 0.5) * L.azK, -0.95, 0.95);
  SHD.dx = -ax; SHD.dy = Math.sqrt(1 - ax * ax);   // 太陽在右前方 → 影子往左、往鏡頭這邊（畫面下方）
  SHD.len = lerp(L.len[0], L.len[1], clamp((cSun[1] - L.hi) / (L.lo - L.hi), 0, 1));
  SHD.cast = lookT(L.cast) * clamp(0.25 + sunVis * 0.75, 0, 1);   // 陰天、雨天看不太到太陽：投影淡，只剩接觸陰影壓著
}
// 投影的形狀：從腳印（寬 sw、高 shh 的橢圓）往影子方向伸出 E（物體高 ht × 影子長度），畫成一個轉了角度的橢圓
// G：中心 (cx, cy)（從腳底量）、角度 ang、長 L、寬 wd（單位跟傳進來的一樣）
// dz：離鏡頭幾公尺。往鏡頭這邊的影子是躺在地上的，越遠看起來越扁（最多 LOOK.shadow.flat）：遠處的樹影只往左邊斜，不會在畫面上拉成一條直直往下的黑帶
const G_CAST = { cx:0, cy:0, ang:0, L:0, wd:0, E:0 };
function castGeo(sw, shh, ht, dz){
  const ux0 = SHD.dx, uy0 = SHD.dy * Math.min(LOOK.shadow.flat, CAMH / Math.max(dz, 0.5)), m = Math.hypot(ux0, uy0) || 1, ux = ux0 / m, uy = uy0 / m, G = G_CAST;
  const hd = Math.hypot(sw * 0.5 * ux, shh * 0.5 * uy), E = SHD.len * ht * m;
  G.E = E; G.ang = Math.atan2(uy, ux); G.L = E + hd; G.wd = 2 * Math.hypot(sw * 0.5 * uy, shh * 0.5 * ux) * 0.9; G.cx = ux * E * 0.5; G.cy = uy * E * 0.5;
  return G;
}
// 投影排隊：[中心 x, 中心 y, 角度, 長, 寬, 不透明度, 要在第幾段地面畫完後畫]（畫面像素）；每次畫世界（drawWorld）開始清空、結束時剩下的全部畫掉
const CQ = { a:new Float32Array(7 * 1024), n:0, j:0, lo:0 };
// 腳底在畫面 (x, y)、比例 sc（每單位幾像素）、腳印 sw × shh、高 ht、不透明度 a、站在第 j 段
function castQ(x, y, sc, sw, shh, ht, a, j, dz, hg){   // x, y：主人的根部（腳底）在畫面上的位置
  if (!(a > 0.01) || qs.light > 0.99 || CQ.n >= 1024) return;   // 畫質最低那兩級不畫投影，只留接觸陰影
  const G = castGeo(sw, shh, ht, dz); if (G.E * sc < 2) return;
  if (ORB.on) { const up = -(G.cy * sc - Math.abs(Math.sin(G.ang)) * G.L * sc / 2), vk = G.cy < 0 && up > 0 ? Math.min(1, (Math.max(0, y - HOR) * 0.7 + 14 * U) / up) : 1, a0 = ctx.globalAlpha; ctx.save(); ctx.translate(x + G.cx * sc, y + G.cy * sc * vk); ctx.scale(1, vk); ctx.rotate(G.ang); ctx.globalAlpha = a * (1 - qs.light); ctx.drawImage(CAST, -G.L * sc / 2, -G.wd * sc / 2, G.L * sc, G.wd * sc); ctx.restore(); ctx.globalAlpha = a0; return; }
  const cx = x + G.cx * sc, cy = y + G.cy * sc, L = G.L * sc, wd = G.wd * sc, ye = cy + Math.abs(Math.sin(G.ang)) * L / 2 + Math.abs(Math.cos(G.ang)) * wd / 2;
  const ca = Math.cos(G.ang) * L / 2, hh = shRise(cx - ca, cx + ca, hg);   // hg：影子落在的地面比路高幾公尺（山腰台階、山坡）：那裡的地面在畫面上比路高，要多等幾段才畫，不然被比較近的那段地面蓋掉一角，留一條筆直的邊
  let t = j; while (t > CQ.lo && pY[t] - hh * pS[t] < ye) t--;   // 影子伸到哪一段：那段（和中間幾段）的地面畫完才畫
  if (rootHid(x, y, j)) { const a0 = ctx.globalAlpha; ctx.save(); ctx.translate(cx, cy); ctx.rotate(G.ang); ctx.globalAlpha = a * (1 - qs.light); ctx.drawImage(CAST, -L / 2, -wd / 2, L, wd); ctx.restore(); ctx.globalAlpha = a0; SHLOG && SHLOG.push([x, y, j, 0, pZ[j]]); return; }   // 主人的根部被比較近的地面擋住：影子跟主人一起現在畫（同一個遠近），被同一塊地面擋住
  SHLOG && SHLOG.push([x, y, j, 1, pZ[j]]);
  const o = CQ.n++ * 7, q = CQ.a;
  q[o] = cx; q[o + 1] = cy; q[o + 2] = G.ang; q[o + 3] = L; q[o + 4] = wd; q[o + 5] = a * (1 - qs.light); q[o + 6] = t;
}
// 第 j 段地面畫完：輪到的投影畫上去（j 給 -Infinity 就全部畫掉）。同一張影子圖，WebGL 是同一批
// 路旁東西腳下那一圈地面影子（sprShadow 合成的那張）：影子往鏡頭這邊伸出去的那一截落在比較近、比較晚畫的地面上，
// 以前馬上畫，被近一段的地面蓋掉一角，留一條筆直的邊（2026-11-24 玩家意見：山坡上一塊塊亮暗不同、邊是直線的貼片；山坡往上斜時那條邊是斜的）。
// 影子整個落在這一段以內就馬上畫；伸出去的排隊，等它伸到的那一段（看那裡的地面高度）畫完再畫，跟投影一樣
const FQ = { c:[], a:new Float32Array(6 * 512), n:0 };
// 影子蓋到的地面最高比路高幾公尺：東西本身站的地面（hg）和影子兩端（畫面 x 換回這一段離路中心幾公尺）的地形取最高。
// 影子往左下伸（太陽在右上），山坡往左升高時影子落在更高的地面上，那裡在畫面上更高、會被更近的那幾段地面蓋到
function shRise(xa, xb, hg){
  const j = CQ.j, s = pS[j], xc = pX[j], i = bG + j;
  let h = hg > 0 ? hg : 0;
  for (let q = 0; q < 2; q++) { const d = ((q ? xb : xa) - xc) / s, ad = Math.abs(d); if (ad > rwAt(i)) h = Math.max(h, terrH(i, d < 0 ? -1 : 1, ad)); }
  return Math.min(h, 6);
}
// 黑橢圓（2026-12-22 主人：「畫面會有很多異常黑橢圓」）：影子伸到比較近的地面上要等那段地面畫完才畫（不然被切出一條直邊），
// 但如果主人（植物、石頭、道具）的根部本身被比較近的地面（山坡、坡頂、土坎）擋住，主人看不到、影子卻後畫蓋在近處地面上，就變成旁邊沒有東西的黑橢圓。
// rootHid：根部 (x, y) 在畫面上有沒有被比第 j 段近的哪一段地面擋住（那段在這一直行的地面頂端比根部高 1.5 像素以上）。擋住就不排隊：影子跟主人一起畫，被同一塊地面擋住
let SHFIX0 = !/[?&]shadow=old\b/.test(location.search); S.shadowTest = v => { SHFIX0 = !!v; };   // ?shadow=old：照舊排隊（拍改前用）
// 立體地面的山：照這一格真的畫出來的地面網格（skyBuild 記的「比第 j 段近的地面在每一直行最高到畫面哪裡」）判斷，跟畫面完全一致；舊畫法的山照地形公式算
let RHST = null; S.rhStats = on => { const a = RHST; RHST = on ? { n:0, ms:0, rows:0, sky:0, mesh:0 } : null; return a; };   // 測試用：量 rootHid 花多少時間
function rootHid(x, y, j){
  if (!SHFIX0) return false;
  if (RHST) { const t0 = performance.now(); const h = rootHid0(x, y, j); RHST.n++; RHST.ms += performance.now() - t0; return h; }
  return rootHid0(x, y, j);
}
function rootHid0(x, y, j){
  if (SKY_OK) return skyHid(x, y, j);
  for (let r = j - 1; r >= 0; r--) {
    const s = pS[r]; if (pZ[r] <= NEAR_Z || pY[r] - 6 * s > y) continue;   // 地形最多高出路 6 公尺（shRise 同一個上限）：這段不可能擋到
    const d = (x - pX[r]) / s, ad = Math.abs(d), i = bG + r, h = ad > rwAt(i) ? Math.min(terrH(i, d < 0 ? -1 : 1, ad), 6) : 0;
    if (pY[r] - h * s < y - 1.5) return true;
  }
  return false;
}
// skyBuild：這一格的地面網格每一排投影到畫面上（RHX、RHY），記每排最高到哪（RHM）、第 j 段從第幾排開始（RHR），和比第 j 段近的所有排最高到哪（RHP，大部分影子看這個就知道沒被擋）
let SKY_OK = false, RHROWS = 0, RHNC = 0, RHX = new Float32Array(0), RHY = new Float32Array(0), RHM = new Float32Array(0), RHR = new Int32Array(DRAW + 3), RHP = new Float32Array(DRAW + 3);
// 投影併進地面明暗那一圈（每個點本來就要讀一次，記憶體已經讀進來，幾乎不多花時間）：skyBegin → 每排 skyRow → 那排每個點寫 RHX、RHY → skyRowEnd → skyEnd
// 另外把畫面切成 16 像素寬的直條：每排在每一條最高到哪（RHMB，用那排兩點之間的線段端點，一定不會比真的低），和比第 j 段近的所有排在每一條最高到哪（RHPB）
const RH_BW = 16; let RHk = 0, RHm = Infinity, RHlast = -1, RHpm = Infinity, RHNB = 0, RHMB = new Float32Array(0), RHPB = new Float32Array(0), RHCB = new Float32Array(0), RHSB = new Float32Array(0), RHjr = 0;   // RHSB：每一段（同一段的幾排）在每一條最高到哪
function skyBegin(rows, nc){ const n = rows * nc; if (RHX.length < n) { RHX = new Float32Array(n); RHY = new Float32Array(n); } if (RHM.length < rows) RHM = new Float32Array(rows); RHROWS = rows; RHNC = nc; RHlast = -1; RHpm = Infinity;
  RHNB = Math.ceil(W / RH_BW) + 1; if (RHMB.length < rows * RHNB) RHMB = new Float32Array(rows * RHNB + 64 * RHNB); if (RHPB.length < (DRAW + 3) * RHNB) RHPB = new Float32Array((DRAW + 3) * RHNB); if (RHCB.length < RHNB) RHCB = new Float32Array(RHNB); RHCB.fill(Infinity, 0, RHNB);
  if (RHSB.length < (DRAW + 3) * RHNB) RHSB = new Float32Array((DRAW + 3) * RHNB); RHSB.fill(Infinity, 0, (DRAW + 3) * RHNB); }
function skyRow(V, r, nc){
  const z = V[r * nc * G3_VS + 2], jr = Math.floor(z / SEG + offG + 1e-4);
  if (jr > RHlast) { for (let jj = Math.max(0, RHlast + 1); jj <= Math.min(jr, DRAW + 2); jj++) { RHR[jj] = r; RHP[jj] = RHpm; RHPB.set(RHCB.subarray(0, RHNB), jj * RHNB); } RHlast = jr; }
  RHk = z > NEAR_Z ? F / z : 0; RHm = Infinity; RHjr = Math.min(Math.max(jr, 0), DRAW + 2);
}
function skyRowEnd(r){
  RHM[r] = RHm; if (RHm < RHpm) RHpm = RHm;
  const nb = RHNB, ob = r * nb, MB = RHMB, CB = RHCB, SB = RHSB, os = RHjr * nb, X = RHX, Y = RHY, iw = 1 / RH_BW; MB.fill(Infinity, ob, ob + nb); if (!RHk) return;
  const nc = RHNC, o = r * nc;
  for (let c = 0; c < nc - 1; c++) {
    const xa = X[o + c], xb = X[o + c + 1], ya = Y[o + c], yb = Y[o + c + 1], y = ya < yb ? ya : yb;
    let b0 = ((xa < xb ? xa : xb) * iw) | 0, b1 = ((xa < xb ? xb : xa) * iw) | 0; if (xa < 0 && xb < 0) continue; if (b0 >= nb) continue;
    if (b0 < 0) b0 = 0; if (b1 >= nb) b1 = nb - 1;
    for (let bb = b0; bb <= b1; bb++) { if (y < MB[ob + bb]) MB[ob + bb] = y; if (y < CB[bb]) CB[bb] = y; if (y < SB[os + bb]) SB[os + bb] = y; }
  }
}
function skyEnd(rows){ for (let jj = Math.max(0, RHlast + 1); jj <= DRAW + 2; jj++) { RHR[jj] = rows; RHP[jj] = RHpm; RHPB.set(RHCB.subarray(0, RHNB), jj * RHNB); } SKY_OK = true; }
function skyBuild(V, rows, nc){ skyBegin(rows, nc); for (let r = 0; r < rows; r++) { skyRow(V, r, nc); if (RHk) for (let c = 0; c < nc; c++) { const o = (r * nc + c) * G3_VS, q = r * nc + c, yy = HOR - V[o + 1] * RHk; RHX[q] = W / 2 + V[o] * RHk; RHY[q] = yy; if (yy < RHm) RHm = yy; } skyRowEnd(r); } skyEnd(rows); }   // 測試、量時間用（正式畫面走下面併在明暗那一圈裡）
// 根部 (x, y) 有沒有被比第 j 段近的網格擋住：那幾排在 x 這一直行的地面頂端（排上兩點之間直線內插，x 由左到右一定遞增：二分搜）比 y 高 1.5 像素以上
function skyHid(x, y, j){
  const jj = Math.min(Math.max(j, 0), DRAW + 2), ye = y - 1.5; if (!(RHP[jj] < ye)) return false;
  const nb = RHNB, bb = Math.floor(x / RH_BW); if (bb < 0 || bb >= nb || !(RHPB[jj * nb + bb] < ye)) return false;
  const nc = RHNC, SB = RHSB, MB = RHMB, X = RHX, Y = RHY;
  for (let sg = 0; sg < jj; sg++) { if (!(SB[sg * nb + bb] < ye)) continue;   // 這一段在這一條沒有比根部高的地方：整段跳過
  for (let r = RHR[sg], R = RHR[sg + 1]; r < R; r++) {
    if (!(MB[r * nb + bb] < ye)) continue; if (RHST) RHST.rows++;
    const o = r * nc; if (x < RHX[o] || x > RHX[o + nc - 1]) continue;
    let lo = 0, hi = nc - 1; while (hi - lo > 1) { const md = (lo + hi) >> 1; if (RHX[o + md] <= x) lo = md; else hi = md; }
    const xa = RHX[o + lo], xb = RHX[o + hi], t = xb > xa ? (x - xa) / (xb - xa) : 0;
    if (RHY[o + lo] + (RHY[o + hi] - RHY[o + lo]) * t < ye) return true;
  } }
  return false;
}
S.skyBench = n => { const t0 = performance.now(); for (let i = 0; i < n; i++) skyBuild(G3M.v, G3ROWS, G3_NC); return (performance.now() - t0) / n; };   // 測試用：量一次 skyBuild 多久
S.rootHidT = (x, y, j) => rootHid(x, y, j);
let SHLOG = null; S.shadowLog = on => { const a = SHLOG; SHLOG = on ? [] : null; return a; };   // 測試用：記下這一格要排隊的影子 [根部 x, y, 第幾段, 1＝排隊、0＝根部被擋住改成現在畫]
function footQ(c, x, y, w, h, a, hg, rx, ry){   // rx, ry：主人的根部在畫面上的位置
  if (!(a > 0.01)) return;
  if (ORB.on) { ctx.globalAlpha = a; const kh = ORB.kh; ctx.drawImage(c, x, ry + (y - ry) * kh, w, h * kh); return; }
  const ye = y + h, hh = shRise(x, x + w, hg);
  let t = CQ.j; while (t > CQ.lo && pY[t] - hh * pS[t] < ye) t--;
  const hid = t < CQ.j && rootHid(rx, ry, CQ.j); if (t < CQ.j && SHLOG) SHLOG.push([rx, ry, CQ.j, hid ? 0 : 1, pZ[CQ.j]]);
  if (t === CQ.j || hid || FQ.n >= 512) { const k0 = GMK ? GMK.k : 0; gmk(1); ctx.globalAlpha = a; ctx.drawImage(c, x, y, w, h); gmk(k0); return; }
  const o = FQ.n * 6, q = FQ.a; FQ.c[FQ.n++] = c;
  q[o] = x; q[o + 1] = y; q[o + 2] = w; q[o + 3] = h; q[o + 4] = a; q[o + 5] = t;
}
function castFlush(j){
  if (FQ.n) {
    const q = FQ.a, a0 = ctx.globalAlpha; let w = 0;
    for (let r = 0; r < FQ.n; r++) {
      const o = r * 6;
      if (q[o + 5] < j) { if (w !== r) { q.copyWithin(w * 6, o, o + 6); FQ.c[w] = FQ.c[r]; } w++; continue; }
      ctx.globalAlpha = q[o + 4]; ctx.drawImage(FQ.c[r], q[o], q[o + 1], q[o + 2], q[o + 3]);
    }
    for (let r = w; r < FQ.n; r++) FQ.c[r] = null;
    FQ.n = w; ctx.globalAlpha = a0;
  }
  if (!CQ.n) return;
  const q = CQ.a, a0 = ctx.globalAlpha; let w = 0;
  for (let r = 0; r < CQ.n; r++) {
    const o = r * 7;
    if (q[o + 6] < j) { if (w !== r) q.copyWithin(w * 7, o, o + 7); w++; continue; }
    ctx.save(); ctx.translate(q[o], q[o + 1]); ctx.rotate(q[o + 2]); ctx.globalAlpha = q[o + 5];
    ctx.drawImage(CAST, -q[o + 3] / 2, -q[o + 4] / 2, q[o + 3], q[o + 4]); ctx.restore();
  }
  CQ.n = w; ctx.globalAlpha = a0;
}
// 人、寵物腳下的影子（腳底 (X, Y)、u：每公分幾像素、腳印 sw × shh 公分、身高 ht 公分、站在第 j 段）：腳印馬上畫，投影排隊；dark：深淺倍數，超過 1 再疊一層
function footShadow(X, Y, u, sw, shh, ht, dark, j){
  const a0 = ctx.globalAlpha;
  ctx.drawImage(SHADOW, X - sw * 0.5 * u, Y - shh * 0.5 * u, sw * u, shh * u);
  if (dark > 1) { ctx.globalAlpha = a0 * Math.min(1, dark - 1); ctx.drawImage(SHADOW, X - sw * 0.5 * u, Y - shh * 0.5 * u, sw * u, shh * u); ctx.globalAlpha = a0; }
  castQ(X, Y, u, sw, shh, ht, a0 * SHD.cast * Math.min(dark, 1.6), j, F / (u * 100));
}
// 接觸陰影的大小位置（每種東西算一次）
function sprContact(sp){ if (!sp.ct) { const cw = Math.min(sp.w * 0.78, 1.3), ch = Math.min(cw * 0.3, sp.hm * 0.3); sp.ct = { x:-cw * 0.55, y:-ch * 0.62, w:cw, h:ch }; } return sp.ct; }
function sprShadow(sp){
  const dw = sp.w, dh = sp.hm, sw = dw * 0.8, shh = Math.min(sw * 0.24, dh * 0.3, 0.6), ct = sprContact(sp);
  const x0 = Math.min(-sw * 0.5, ct.x), y0 = Math.min(-shh * 0.55, ct.y), x1 = Math.max(sw * 0.5, ct.x + ct.w), y1 = Math.max(shh * 0.45, ct.y + ct.h);
  const c = mk((x1 - x0) * SHD_PPM, (y1 - y0) * SHD_PPM), g = c.getContext('2d'), kx = c.width / (x1 - x0), ky = c.height / (y1 - y0);
  g.globalAlpha = 0.7; g.drawImage(SHADOW, (-sw * 0.5 - x0) * kx, (-shh * 0.55 - y0) * ky, sw * kx, shh * ky);
  g.globalAlpha = 0.85; g.drawImage(CONTACT, (ct.x - x0) * kx, (ct.y - y0) * ky, ct.w * kx, ct.h * ky);
  return (sp.sd = { c:c, x:x0, y:y0, w:x1 - x0, h:y1 - y0, sw:sw, shh:shh });
}
// 伸進路面的植物走到登山客旁邊時慢慢變透明（從他身後 1 公尺到身前 0.2 公尺），才不會擋到人；以前是一走到他前面就整株消失。要在 proj 之後叫（用 gz）
function intrA(rw, xo, w){ const k = clamp((rw + 0.3 - (xo - w * 0.5)) / 0.4, 0, 1); return 1 - k * (1 - clamp((gz - HZ + 0.2) / 1.2, 0, 1)); }
function heroCover(x0, y0, w, h){   // 這個範圍蓋住登山客身體（腳底到頭頂、左右各 45 公分）的幾成
  const hu = hero.u * 45, ix = Math.min(x0 + w, hero.sx + hu) - Math.max(x0, hero.sx - hu), iy = Math.min(y0 + h, hero.sy) - Math.max(y0, hero.top);
  return ix > 0 && iy > 0 ? ix * iy / (2 * hu * Math.max(1, hero.sy - hero.top)) : 0;
}
// 路旁的植物、石頭、道具種在哪裡（proj 之後叫）：那一邊離路中心 xo 公尺的真正地面高度（terrH：山腰台階、橫坡、土坎都算進去）。
// 山腰台階切出高土坎的那一邊，根部不能懸在土坎外面（圖的底邊會在半空中露出一條直線）：往平台裡面挪，最多讓半寬的 1 - SEAT_IN 垂到土坎上。
// hw：這張圖畫出來的半寬（公尺）。結果放在 SEAT（x、y 畫面位置，xo 挪過以後離路中心幾公尺）
const SEAT_IN = 0.85, SEAT_UP = 0.6, SEAT = { x:0, y:0, xo:0 };
const SEAT_SINK = [0.14, 0.12];   // 根部埋進土裡一點（2026-11-26：花草樹木、石頭不能浮在地上）：往下沉 半寬 × 第一個數，最多第二個數（公尺）
function seatAt(i, side, xo, hw){
  const sd = side > 0 ? 1 : 0, k = clamp((Math.max(shelfCut(i, sd), shelfCut(i + 1, sd)) - 0.04) / 0.16, 0, 1), rw = rwAt(i);
  const bw = bankWd(i, side);
  if (k > 0) { const lo = rw + bw + hw * SEAT_IN; if (xo < lo) xo = lerp(xo, lo, k); }
  if (G3B) { SEAT.xo = xo; SEAT.x = gx + side * xo * gs; SEAT.y = HOR - (pW[gj] + (pW[gj + 1] - pW[gj]) * gf + g3Ht(i, gf, side, Math.max(xo, rw + bw)) - Math.min(hw * SEAT_SINK[0], SEAT_SINK[1]) - camY) * gs; return SEAT; }   // 立體地面：照網格畫出來的地面高度種（同一段前後兩排、左右兩個格點之間照直線內插，跟顯示卡畫的一樣），階梯段兩旁也照平順的斜坡（不是踏面高度）；有深度遮擋所以不用往外抬（2026-11-25 回報植物漂浮）
  const hc = terrH(i, side, Math.max(xo, rw + bw)), ho = terrH(i, side, Math.max(xo + hw * SEAT_UP, rw + bw));   // ho：往外半個身寬那裡的地面（山坡往外升高時，大叢的植物外側那半邊不會埋進坡裡、被近一段的坡面切成一條直線）
  SEAT.xo = xo; SEAT.x = gx + side * xo * gs; SEAT.y = gy - (Math.max(hc, ho) - Math.min(hw * SEAT_SINK[0], SEAT_SINK[1])) * gs;
  return SEAT;
}
// 路旁植物（一律經過 seatAt 種在地面上）：m 大小倍率，其他同 drawSpr
// fadeNear：伸進路面的植物走到登山客旁邊時要不要變透明（intrA）；用挪到平台上以後的位置算（挪出路面的就不用透明）
function plantAt(sp, i, side, xo, m, fq, sh, a, fadeNear){ const P = seatAt(i, side, xo, sp.w * m * 0.5); drawSpr(sp, P.x, P.y, gs * m, fq, sh, fadeNear ? a * intrA(rwAt(i), P.xo, sp.w * m) : a); }
function drawSpr(sp, x, y, sc, fq, sh, a){
  if (AUD.bare && LYR === 3) return; if (ORB.on && !ORB.pass) { orbAdd(sp, x, y, sc, sh, a); return; }
  // 只有在鏡頭後面（真正的距離被 proj 壓到下限）才不畫；鏡頭前再近都照原本大小畫，自己滑出畫面（以前離鏡頭 1.5 公尺內慢慢變透明，畫面邊緣的東西會提早不見）
  const dw = sp.w * sc, dh = sp.hm * sc; let k = a * clamp((dh - 2) / 2.5, 0, 1) * (gz > NEAR_GZ ? 1 : 0); if (k < 0.01) return;
  const x0 = x - dw * 0.5; if (offView(x0, y - dh, dw, dh)) return;
  if (heroFront && ORB.pass !== 1) { const c = heroCover(x0, y - dh, dw, dh); if (c > 0) { k = Math.min(k * (1 - HIDE_A * c), Math.max(0, 1 - (1 - HIDE_MAX) / (1 - heroCov)) / c + Math.max(0, 1 - c / 0.15)); heroCov = 1 - (1 - heroCov) * (1 - k * c); if (k < 0.01) return; } }   // 只擦到一點邊的不會整株突然不見
  if (ORB.pass !== 2 && sh > 0.01) {   // 地面影子＋接觸陰影：每種東西先合成一張（sprShadow），一次畫完（以前每棵樹、每叢草都要畫兩次）；跟著太陽伸出去的投影排隊（castQ）
    const lc = qs.light;   // 畫質最低那兩級只留接觸陰影（一張小圖），不畫腳印和投影；換級時兩種交叉淡換
    if (lc < 0.99) {
      const d = sp.sd || sprShadow(sp);
      footQ(d.c, x + d.x * sc, y + d.y * sc, d.w * sc, d.h * sc, k * sh * (1 - lc), (gy - y) / gs, x, y);
      castQ(x, y, sc, d.sw, d.shh, sp.hm, k * sh * SHD.cast, CQ.j, F / sc, (gy - y) / gs);
    }
    if (lc > 0.01) { const ct = sprContact(sp); ctx.globalAlpha = k * sh * lc * 0.85; ctx.drawImage(CONTACT, x + ct.x * sc, y + ct.y * sc, ct.w * sc, ct.h * sc); }
  }
  if (ORB.pass !== 2 && sh < AO_MIN && sp.hm * sc > AO_PX) { const ct = sprContact(sp); ctx.globalAlpha = k * (AO_MIN - Math.max(0, sh)) * 0.85; ctx.drawImage(CONTACT, x + ct.x * sc, y + ct.y * sc, ct.w * sc, ct.h * sc); }   // 不畫影子的（石階邊的苔草、路緣小草叢、遠處的植物）也一定有一圈根部的接觸陰影，像長在土裡
  if (ORB.pass === 1) return;
  const px = dw * DPR;
  ctx.globalAlpha = k;
  if (fq < 0.96) ctx.drawImage(mip(sp.c, px), x0, y - dh, dw, dh);
  if (snowCapA > 0.01 && fq < 0.96 && sp.o && !sp.noSnow) { const sc2 = snowCap(sp.o); if (sc2) { ctx.globalAlpha = k * snowCapA * (1 - fq); ctx.drawImage(mip(sc2, px), x0, y - dh, dw, dh); ctx.globalAlpha = k; } }   // 地上有積雪：植物頂上也蓋一層雪
  if (fq > 0.04) { ctx.globalAlpha = k * fq; ctx.drawImage(mip(hzOf(sp), px), x0, y - dh, dw, dh); }
}
// 遠端淡入：離鏡頭 J 段以外看不到，往內 n 段慢慢出現。用連續的距離（pZ）算，不是用段號：段號每走 1.6 公尺跳一格，淡入也會一格一格跳
// 階梯：第 j 段 f 處的比例（每公尺幾像素）和畫面 x
// 畫面外判斷：用畫出來的整個範圍（含影子）外面再多留 寬高較大者 × 0.6 + 120 像素，整個東西都在那之外才不畫（check 會檢查）
const CULL_K = 0.6, CULL_PAD = 120, NEAR_GZ = 0.06;
function cullPad(w, h){ return Math.max(w, h) * CULL_K + CULL_PAD; }
function offView(x0, y0, w, h){ const m = cullPad(w, h); return x0 - m > W || x0 + w + m < 0 || y0 - m > H || y0 + h + m < 0; }
function stepS(j, f){ return F / (pZ[j] + f * (pZ[j + 1] - pZ[j])); }
function stepX(j, f, s){ return W / 2 + (pC[j] + (pC[j + 1] - pC[j]) * f - camX) * s; }
// ───────── 立體地面試作（方案 B）─────────
// 每一段的近端（階梯段再切成一階一階：踏面平的、立面直的）一排點，左右從路中間往外：路面幾個點、路緣、土坎、山坡越外面越疏，到 gwAt 為止
// 高度：路面用路的高度（階梯是一階一階的），路外面用 terrH（跟路旁植物種的地面同一個）。貼圖座標用公尺（走路時貼圖跟著地面不會滑）
// 長段連續階梯（每階 4 排點）看得到很遠時一格要 6 萬個點以上：以前 6 萬個點就停，最遠的地面、立體欄杆畫不出來
const G3_VS = SX.MESH_VS;   // 每個點幾個數（gl2d.js 定的）
const G3M = { v:new Float32Array(G3_VS * 120000), idx:new Uint32Array(720000) };
const G3_RISER = 0.5;   // 階梯立面的明暗（沒有立面圖時：積雪）
// 立體階梯：每一階的立面貼橫木（土路）／石塊（石階、碎石路）立面圖，一階用圖上的一排（每階隨機挑一排，看不出重複）；立面上緣亮、下緣暗（踏面前緣受光、腳下陰影），看得出每一階的厚度
const G3_RTOP = 0.95, G3_RBOT = 0.6;
function g3Riser(){
  if (snowAmt > 0.5) return null;
  if (TEX.riser) return TEX.riser.c ? TEX.riser : null;
  if (TH.trail !== 'scree') return null;
  if (!TEX.riser3) { const R = RISER.stairs, t = mkTex(R.id, R.m); if (t) { t.rows = R.rows; t.hx = 1; } TEX.riser3 = t; }   // 碎石路舊畫法沒有立面圖：立體地面借石階的石塊立面
  return TEX.riser3;
}
const G3_ROAD = [0.45, 0.85, 1], G3_SIDE = [0.2, 0.5, 0.9, 1.4, 2.1, 3, 4.2, 5.6, 7.4, 9.6, 12.2, 15.2, 18.6, 22.4, 26.6, 31];
// 地面最外緣再往外延伸幾圈（GW 的幾倍，最外約 300 公尺，多半已在畫面外），照最外那段的坡度繼續升或降、坡度慢慢變緩，再加上大片的起伏（遠處的小山頭）；
// 不再變透明（2026-11-25 決定：照人眼看到的，地面一路連到遠處），遠的地方由 gl2d 著色器照真正的距離越來越霧（空氣透視：變淡、偏霧色、明暗差變小）
const G3_EXT = [1.6, 2.5, 4, 6.5, 10];
const G3_NS = G3_ROAD.length + 2 + G3_SIDE.length + G3_EXT.length, G3_NC = 1 + G3_NS * 2;   // 每一排幾個點
// 每一段近端那一排：每個點離路中心多遠（d）、比路面高多少（地形 terrH，跟鏡頭無關）。只在第一次用到那一段時算一次存起來（換山清掉），
// 每格只做位置換算：以前每格每個點都重算 terrH，整格一半以上的時間花在這裡
const G3C = { id:null, m:new Map() }, G3_EL = [8, 30], G3_FALL = 0.3;
function g3Seg(i){
  let e = G3C.m.get(i); if (e) return e;
  e = new Float32Array(G3_NC * 4); const rw = rwAt(i);   // 每個點：離路中心多遠、多高、草地小起伏
  for (let c = 0; c < G3_NC; c++) {
    const k = c - G3_NS, side = k < 0 ? -1 : 1, q = Math.abs(k) - 1;
    let d, h = 0;
    if (k === 0) d = 0;
    else if (q < G3_ROAD.length) d = G3_ROAD[q] * rw;
    else {
      const bw = bankWd(i, side), r = q - G3_ROAD.length, ext = r - 2 - G3_SIDE.length;
      if (ext < 0) { d = r === 0 ? rw + bw * 0.5 : r === 1 ? rw + bw : rw + bw + G3_SIDE[r - 2]; h = terrH(i, side, d); }
      else { const ge = rw + bw + G3_SIDE[G3_SIDE.length - 1], h1 = terrH(i, side, ge), h0 = terrH(i, side, ge * 0.85); d = GW * G3_EXT[ext]; const x = d - ge, sl = clamp((h1 - h0) / (ge * 0.15), -1.2, 1.2); let L; L = sl > 0 ? G3_EL[0] : G3_EL[1]; h = h1 + sl * L * (1 - Math.exp(-x / L)) - G3_FALL * x * ease01(x / 60) + (vn2(i * 0.03, d * 0.015, side > 0 ? 83 : 89) - 0.5) * 0.12 * x; }   // 外緣延伸：照最外那段的坡度、越外越緩，再往外慢慢降下去（人在山上，遠處的地在腳下：畫好的遠山、雲海照樣露出來，不會被一大片草地蓋住），加一點小起伏
    }
    e[c * 2] = d; e[c * 2 + 1] = h; e[G3_NC * 2 + c] = G3B && k !== 0 && q >= G3_ROAD.length ? g3b(i, side, d) : 0;   // 草地小起伏多高（低窪處壓暗用）
  }
  for (let sd = -1; sd <= 1; sd += 2) for (let q = 1, a = 0; q <= G3_NS; q++) { const c = G3_NS + sd * q, p = c - sd; a += Math.hypot(e[c * 2] - e[p * 2], e[c * 2 + 1] - e[p * 2 + 1]); e[G3_NC * 3 + c] = sd * a; }   // 貼著坡面離路中心幾公尺
  if (G3C.m.size > 600) for (const key of G3C.m.keys()) if (key < bG - 4) G3C.m.delete(key);
  G3C.m.set(i, e); return e;
}
// 立體地面網格上某一點的地面高度（比路面高多少）：第 i 段近端那一排和下一排，各自在 d 兩邊的格點之間直線內插，再照段內位置 f 內插（跟 meshGround 畫的一樣）
function g3Col(A, side, d){ let p = G3_NS, pd = 0, ph = 0; for (let q = 0; q < G3_NS; q++) { const c = G3_NS + side * (q + 1), cd = A[c * 2], ch = A[c * 2 + 1]; if (cd >= d) return cd > pd ? lerp(ph, ch, (d - pd) / (cd - pd)) : ch; pd = cd; ph = ch; p = c; } return ph; }
function g3Ht(i, f, side, d){ return lerp(g3Col(g3Seg(i), side, d), g3Col(g3Seg(i + 1), side, d), f); }
// 這一段的路面換成哪一格、換多少（給 meshGround）：特殊路面比山腰步道濃的地方用特殊路面
const G3SL = [], G3CT = [-1, -1, -1], G3SF = [], G3CS = new Float32Array(8);
let sK = -1, sW = 0;
function meshGround(b){
  const RD = TEX.road || TEX.plank, RT = snowAmt > 0.5 && TEX.snow ? TEX.snow : RD, GT = TEX.grass;   // 木棧道的山：路面是程式畫的木板
  if (!RT || !GT || !RT.c || !GT.c) return;
  if (G3C.id !== M.id) { G3C.id = M.id; G3C.m.clear(); }
  const V = G3M.v, I = G3M.idx, nSide = G3_NS, nc = G3_NC, off = offG, RZ = g3Riser();
  // 換路面的那幾格（gl2d 著色器一共 SX.MESH_SLOTS 格）：山腰步道的路面（落葉土路、碎石路、舊鐵道枕木路；下雪蓋成雪地時不用），再來是特殊路面（棧橋、橋、石瀑、吊橋；高處的殘雪蓋不住橋面和大石頭，積雪時照樣畫）
  const SL = G3SL; SL.length = 0; G3CT[0] = G3CT[1] = G3CT[2] = -1; G3SF.length = 0;
  if (RT === RD && TEX.ct) for (let k = 0; k < 3; k++) { const T = TEX.ct.road[k]; if (T && T.c && SL.length < SX.MESH_SLOTS) { G3CT[k] = SL.length; SL.push(T); } }
  if (TEX.sf) for (let k = 0; k < TEX.sf.length; k++) { const T = TEX.sf[k]; G3SF[k] = T && T.c && SL.length < SX.MESH_SLOTS ? SL.push(T) - 1 : -1; }
  const CTM = G3CT[0] >= 0 || G3CT[1] >= 0 || G3CT[2] >= 0;
  let nv = 0, ni = 0, prev = -1;
  function surf(i){
    const s = G3SF.length ? sfAt(i) : 0, c = CTM ? ctAt(i) : 0;
    if (s > 0.01 && s >= c) { const k = G3SF[sfK[sfQ(i)] - 1]; if (k >= 0) { sK = k; sW = s; return; } }
    if (c > 0) { const k = G3CT[ctKind(i)]; if (k >= 0) { sK = k; sW = c; return; } }
    sK = -1; sW = 0;
  }
  // rs：階梯立面那兩排（同一個遠近、上下兩個高度）：路面那幾點標成立面（整面暗），不用猜
  // 兩側地面的點不再跟著遠近收窄（以前照 gwAt 切）：gwAt 以外由 gl2d 著色器慢慢淡掉
  // rv：立面那兩排在立面圖上的直向位置（上緣、下緣）
  function row(j, f, hr, rs, rv){
    if ((nv + nc) * G3_VS > V.length) return;
    const i = b + j, A = g3Seg(i), B = f > 0 ? g3Seg(i + 1) : A, rwr = lerp(rwAt(i), rwAt(i + 1), f), zr = (j + f - off) * SEG, xc = lerp(pC[j], pC[j + 1], f), ht = lerp(pW[j], pW[j + 1], f), za = (i + f) * SEG;
    const fz = farA(j, DRAW - 1, FAR_FADE), fade = ease01(fz / FAR_FADE_A), base = nv;
    surf(i); let kk = sK, ww = sW;
    if (f > 0) { const kN = sK, wN = sW; surf(i + 1); kk = wN >= sW && kN >= 0 ? kN : sK >= 0 ? sK : kN; ww = lerp(wN, sW, f); }
    else if (kk < 0) { surf(i + 1); if (sK < 0) surf(i - 1); kk = sK; ww = 0; }   // 這一排自己沒換路面：跟著前後有換的那一排用同一格（著色器一個三角形只看一個點的格子，淡入淡出那一段才不會貼到別張圖）
    const ck = kk < 0 ? 0 : kk * 2 + clamp(ww, 0, 1);   // 這一排多像山腰步道（正：落葉土路，負：碎石路），著色器照這個把路面換過去
    for (let c = 0; c < nc; c++) {
      const k = c - nSide, side = k < 0 ? -1 : 1, q = Math.abs(k) - 1, road = q < G3_ROAD.length, o = nv * G3_VS;
      const d = lerp(A[c * 2], B[c * 2], f), h = road ? hr : ht + lerp(A[c * 2 + 1], B[c * 2 + 1], f);   // 階梯兩旁的山坡是平順的斜坡（不跟著一階一階：2026-11-25 主人說真的步道旁草皮不會長成一階一階）；階梯比坡面低一點點，像切進山坡裡，交界是土坎
      const w = k === 0 ? 1 : road ? (q === G3_ROAD.length - 1 ? 0.5 : 1) : 0;
      V[o] = xc + side * d - camX; V[o + 1] = h - camY; V[o + 2] = zr; V[o + 3] = side * d; V[o + 4] = za - h; V[o + 5] = w + (rs && (road || q === G3_ROAD.length) ? 2 : 0); V[o + 6] = 1;   // 立面那兩排：路緣外第一個點也標成立面（路面比例 0）。以前只標到路緣，路緣到土坎那一格裡「是不是立面」從中間切一刀，每一階兩端各多出一塊深色的方塊伸到草地上（夜晚特別明顯，2026-11-26 回報的圖層錯位）
      V[o + 7] = fade; V[o + 8] = rs ? rv || 0 : ck; V[o + 9] = rwr - d; V[o + 10] = lerp(A[nc * 3 + c], B[nc * 3 + c], f); G3BV[nv] = lerp(A[nc * 2 + c], B[nc * 2 + c], f);
      nv++;
    }
    if (prev >= 0) for (let c = 0; c < nc - 1; c++) { const a = prev + c, a2 = a + 1, d0 = base + c, d1 = d0 + 1; I[ni++] = a; I[ni++] = a2; I[ni++] = d1; I[ni++] = a; I[ni++] = d1; I[ni++] = d0; }
    prev = base;
  }
  const jA = ORB.on ? ORB.lo : 0, jB = ORB.on ? ORB.hi : DRAW;
  for (let j = jA; j < jB; j++) {
    const i = b + j;
    if (sAt(i) !== 1) { row(j, 0, pW[j]); continue; }
    const n = stairN(j), rise = pW[j + 1] - pW[j];
    for (let q = 0; q < n; q++) {
      const h = pW[j] + rise * q / n, h2 = pW[j] + rise * (q + 1) / n, fb = (q + 1) / n, rh = RZ ? 1 / RZ.rows : 0, rk = RZ ? ((Hh(i * 5 + q, 917) * RZ.rows) | 0) * rh : 0;
      row(j, q / n, h); row(j, fb, h); row(j, fb, h, true, rk + rh * 0.97); row(j, fb, h2, true, rk + rh * 0.03);
    }   // 踏面兩排、立面兩排（同位置的兩排之間面積是 0，不會畫出東西）
  }
  row(jB, 0, pW[jB]);
  // 明暗：每個點的坡面朝向（左右、前後的高度差）對著右上來的光
  const SHFIX = SHFIX0 && !ORB.on;   // 轉視角：影子不排隊，不用算每一直行地面多高
  const rows = nv / nc, Lx = 0.6, Ly = 0.8; G3ROWS = rows; if (SHFIX) skyBegin(rows, nc); const rhx = RHX, rhy = RHY, rw2 = W / 2, hor = HOR;
  for (let r = 0; r < rows; r++) { if (SHFIX) skyRow(V, r, nc); for (let c = 0; c < nc; c++) {
    const o = (r * nc + c) * G3_VS;
    if (RHk && SHFIX) { const q = r * nc + c, yy = hor - V[o + 1] * RHk; rhx[q] = rw2 + V[o] * RHk; rhy[q] = yy; if (yy < RHm) RHm = yy; }
    const oL = (r * nc + Math.max(0, c - 1)) * G3_VS, oR = (r * nc + Math.min(nc - 1, c + 1)) * G3_VS, oB = (Math.max(0, r - 1) * nc + c) * G3_VS, oF = (Math.min(rows - 1, r + 1) * nc + c) * G3_VS;
    const dx = V[oR] - V[oL], dy = V[oR + 1] - V[oL + 1], gx = Math.abs(dx) > 1e-4 ? dy / dx : 0, dz = V[oF + 2] - V[oB + 2], gz = dz > 0.02 ? (V[oF + 1] - V[oB + 1]) / dz : 0;   // 階梯立面那幾排（同一個遠近）：明暗交給著色器（立面整面暗）
    const nl = 1 / Math.sqrt(gx * gx + 1 + gz * gz), dt = (-gx * Lx + Ly) * nl;
    V[o + 6] = V[o + 5] > 2.01 ? (RZ ? (V[o + 8] * RZ.rows % 1 < 0.5 ? G3_RTOP : G3_RBOT) : G3_RISER) : clamp((1 + 0.6 * (dt - Ly)) * (1 + G3_AO * G3BV[r * nc + c]), 0.42, 1.25); if (ORB.on) { const q = Math.abs(c - nSide) - G3_ROAD.length; if (q >= 0 && q < 3 && V[o + 5] < 2.01) V[o + 6] = lerp(V[o + 6], Math.max(V[o + 6], ORBC.wall), ORB.w1); else if (!RZ && V[o + 5] > 2.01) V[o + 6] = lerp(V[o + 6], ORBC.riser, ORB.w1); }   // 草地小起伏：凹下去的地方暗一點、凸起來的亮一點
  } if (SHFIX) skyRowEnd(r); }
  if (SHFIX) skyEnd(rows); if (RHST) RHST.sky++;
  if (!AUD.bare && g3RailOk()) { const r = g3Rails(b, V, I, nv, ni); nv = r[0]; ni = r[1]; }
  const hz = hazeRgb, RP = g3RailOk();
  for (let k = 0; k < SX.MESH_SLOTS; k++) { const T = SL[k]; G3CS[k * 2] = T ? 1 / T.m : 1; G3CS[k * 2 + 1] = T ? T.c.width / (T.m * T.c.height) : 1; }
  ctx.mesh({ v:V, nv, idx:I, ni, road:RT.c, grass:GT.c, ct:SL, cs:G3CS, riser:RZ ? RZ.c : null, ss:RZ ? 1 / (RZ.m * RZ.hx) : 1, post:RP ? SPR.railPost[0].c : null, bar:RP ? SPR.railBar[0].c : null, rs:[1 / RT.m, RT.c.width / (RT.m * RT.c.height), 1 / GT.m, GT.c.width / (GT.m * GT.c.height)],
    k:[2 * F / W, 2 * F / H, 1 - 2 * HOR / H], gw:GW, far:DRAW * SEG, fog:[hz[0] / 255, hz[1] / 255, hz[2] / 255, 0.85], fd:[fogD0, fogD], soil:[0.46, 0.36, 0.26], seam:seamOn(), view:ORB.on ? ORB.m : null });
  if (ORB.on) { orbBand(rows, nc); return; }
  // 地平線霧帶：跟舊畫法同一條 horizonBand，天際線（每條格線上地面最上緣）改從網格量。坡頂、高原邊緣跟天空、雲海的交界蓋一段霧，不會切出一條直的硬邊
  const SK = G3SK; SK.fill(Infinity); let yT = Infinity, zT = Infinity;
  const far = DRAW * SEG; let PX = G3PX, PY = G3PY, QX = G3QX, QY = G3QY, pr = false;
  for (let r = 0; r < rows; r++) {
    const o0 = r * nc * G3_VS, Z = V[o0 + 2]; if (Z < HZB.z) { pr = false; continue; }   // 跟舊畫法一樣：這麼近的地面不算進霧帶
    const fz = 1 - ease01((Z - 0.7 * far) / (0.3 * far)), k = F / Z;
    for (let c = 0; c < nc; c++) { const o = o0 + c * G3_VS; PX[c] = fz * V[o + 7] > 0.5 ? W / 2 + V[o] * k : NaN; PY[c] = HOR - V[o + 1] * k; }   // 跟著色器同一套淡出（只有最遠那段）：看得到一半以上的點才算天際線
    for (let c = 0; c < nc - 1; c++) { if (PX[c] !== PX[c] || PX[c + 1] !== PX[c + 1]) continue; edgeAt(SK, PX[c], PY[c], PX[c + 1], PY[c + 1], false); if (PY[c] < yT) { yT = PY[c]; zT = Z; } }
    // 網格每個三角形另外兩條邊（前後兩排同一行、斜的那條）也量：往旁邊升高的草坡，天際線是前後排連起來的那條邊，只量橫的會量低，霧帶就蓋在草地邊的下面
    if (pr) for (let c = 0; c < nc; c++) { if (QX[c] !== QX[c]) continue; if (PX[c] === PX[c]) edgeAt(SK, QX[c], QY[c], PX[c], PY[c], false); if (c < nc - 1 && PX[c + 1] === PX[c + 1]) edgeAt(SK, QX[c], QY[c], PX[c + 1], PY[c + 1], false); }
    { const tx = PX, ty = PY; PX = QX; PY = QY; QX = tx; QY = ty; pr = true; }
  }
  if (yT < H) horizonBand(yT, HZB.a, SK, zT);
}
const G3BV = new Float32Array(120000), G3_AO = 1.5;
// 新銜接（2026-12-22 主人：路和草之間沒有硬直的線，看不出是拼起來的）：先只有象山，其他山等主人看過再決定；畫法在 gl2d.js 著色器的 uSeam。測試網址 ?seam=old 看原本的銜接
const SEAM_IDS = ['xiangshan'], SEAM_P = !/[?&]seam=old\b/.test(location.search);
const seamOn = () => SEAM_P && !!M && SEAM_IDS.indexOf(M.id) >= 0;
// 測試用：上一格立體地面每一排在畫面上的位置 [離鏡頭幾公尺, x0, y0, x1, y1, …]（跟著色器同一套投影），檢查影子主人的根部有沒有被近處地面擋住
let G3ROWS = 0; S.meshScreen = () => { if (!g3On()) return null; const V = G3M.v, nc = G3_NC, out = []; for (let r = 0; r < G3ROWS; r++) { const z = V[r * nc * G3_VS + 2]; if (!(z > 0.05)) continue; const a = [z], k = F / z; for (let c = 0; c < nc; c++) { const o = (r * nc + c) * G3_VS; a.push(+(W / 2 + V[o] * k).toFixed(1), +(HOR - V[o + 1] * k).toFixed(1)); } out.push(a); } return out; };
const G3SK = new Float32Array(HZK + 1), G3PX = new Float32Array(G3_NC), G3PY = new Float32Array(G3_NC), G3QX = new Float32Array(G3_NC), G3QY = new Float32Array(G3_NC);
// 立體欄杆（立體地面的山）：柱子、扶手、中間橫木做成真的圓木（八角柱），貼 Gemini 畫的 rail_post／rail_bar（從正面看就是原圖），跟地面一起比遠近；
// 柱子位置、間距照 railArt（每兩段一根、欄杆起點終點一定有），RAIL_ART_J 段以內（最後 10 段淡出）；明暗照圓柱每一面朝向右上的光
const G3_RN = 8, G3_PR = 0.09, G3_BR = 0.045, G3_PU = [0.06, 0.94], G3_BU = [0.04, 0.96];
const G3L = (function(){ const x = 0.6, y = 0.75, z = -0.28, l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; })();
function g3RailOk(){ return !!(SPR.railPost && SPR.railBar && SPR.railPost[0].c && SPR.railBar[0].c); }
function g3Rails(b, V, I, nv, ni){
  const off = offG, PH = RAIL_H + 0.06;
  const at = (j, i, side, up) => { const d = railD(i); return [pC[j] + side * d - camX, pW[j] + terrH(i, side, d) + up - camY, (j - off) * SEG, side * d]; };
  // 一根圓木：a、e 兩端中心（[x, y, z, 離路中心]），post：柱子（橫向繞一圈、直向沿著柱子）／橫木（橫向沿著木頭、直向繞一圈）
  function cyl(a, e, r, post, al, cap){
    if (al < 0.01) return;
    if ((nv + (G3_RN + 1) * 2 + 1) * G3_VS > V.length || ni + G3_RN * 9 > I.length) return;
    const ax = e[0] - a[0], ay = e[1] - a[1], az = e[2] - a[2], L = Math.hypot(ax, ay, az) || 1, tx = ax / L, ty = ay / L, tz = az / L;
    let px = -ty * tx, py = 1 - ty * ty, pz = -ty * tz, l = Math.hypot(px, py, pz);
    if (l < 1e-3) { px = 0; py = 0; pz = -1; l = 1; }   // 直立的柱子：第一個方向朝鏡頭
    px /= l; py /= l; pz /= l;
    const qx = ty * pz - tz * py, qy = tz * px - tx * pz, qz = tx * py - ty * px, base = nv;
    for (let s = 0; s < 2; s++) {
      const c = s ? e : a;
      for (let k = 0; k <= G3_RN; k++) {
        const an = k / G3_RN * TAU, cs = Math.cos(an), sn = Math.sin(an), nx = cs * px + sn * qx, ny = cs * py + sn * qy, nz = cs * pz + sn * qz, o = nv * G3_VS;
        V[o] = c[0] + nx * r; V[o + 1] = c[1] + ny * r; V[o + 2] = c[2] + nz * r; V[o + 3] = c[3];
        if (post) { V[o + 4] = s ? 0.02 : 0.98; V[o + 8] = lerp(G3_PU[0], G3_PU[1], 0.5 - 0.5 * sn); }   // 從正面看：圖的左右＝柱子的左右（投影貼上去）
        else { V[o + 4] = 0.5 - 0.45 * cs; V[o + 8] = lerp(G3_BU[0], G3_BU[1], s); }
        V[o + 5] = post ? 4 : 5; V[o + 6] = clamp(0.8 + 0.35 * (nx * G3L[0] + ny * G3L[1] + nz * G3L[2]), 0.55, 1.12); V[o + 7] = al;
        nv++;
      }
    }
    for (let k = 0; k < G3_RN; k++) { const a0 = base + k, a1 = a0 + 1, b0 = a0 + G3_RN + 1, b1 = b0 + 1; I[ni++] = a0; I[ni++] = a1; I[ni++] = b1; I[ni++] = a0; I[ni++] = b1; I[ni++] = b0; }
    if (cap) {   // 柱子頂：蓋起來（鏡頭比柱子高，看得到頂面），用柱子頂端那一圈的顏色
      const o = nv * G3_VS, t0 = (base + G3_RN + 1) * G3_VS; V[o] = e[0]; V[o + 1] = e[1]; V[o + 2] = e[2]; V[o + 3] = e[3]; V[o + 4] = 0.03; V[o + 5] = 4; V[o + 6] = 1.05; V[o + 7] = al; V[o + 8] = 0.5; nv++;
      for (let k = 0; k < G3_RN; k++) { I[ni++] = nv - 1; I[ni++] = t0 / G3_VS + k; I[ni++] = t0 / G3_VS + k + 1; }
    }
  }
  const rA = (p, q, al) => ORB.on ? al * orbRail(p, q) : al;
  const J = ORB.on ? ORB.hi : Math.min(DRAW - 2, RAIL_ART_J);
  for (let j = ORB.on ? ORB.lo : 0; j < J; j++) {
    const i = b + j; if (!railOn(i)) continue;
    const A = farA(j, RAIL_ART_J, 10); if (A < 0.01) continue;
    const half = i & 1, post = !railOn(i - 1) || !half, sp = !half && railOn(i + 1) ? 2 : 1;
    for (let side = -1; side <= 1; side += 2) {
      if (post) {
        { const p0 = at(j, i, side, -0.05), p1 = at(j, i, side, PH); cyl(p0, p1, G3_PR, true, rA(p0, p1, A), true); }
        for (let q = 0; q < 2; q++) { const hk = q ? RAIL_H * 0.5 : RAIL_H; const p0 = at(j, i, side, hk), p1 = at(j + sp, i + sp, side, hk); cyl(p0, p1, G3_BR, false, rA(p0, p1, q ? A * farA(j, 30, 6) : A), false); }
      }
      if (!railOn(i + 1)) { const p0 = at(j + 1, i + 1, side, -0.05), p1 = at(j + 1, i + 1, side, PH); cyl(p0, p1, G3_PR, true, rA(p0, p1, A), true); }   // 欄杆終點
    }
  }
  return [nv, ni];
}
function farA(j, J, n){ return clamp((J * SEG - pZ[j]) / (n * SEG), 0, 1); }
// 樹影與光斑：右上來的陽光被路邊的樹擋住，路上落下一片一片柔和的樹影（往左下斜）；森林段再有幾個慢慢飄動的光斑
// 位置只跟這段路是第幾段有關（走近時不會重新洗牌）；遠處跟著霧淡掉、70 段外慢慢淡出
function groundLight(i, j, t, fq, a){
  const wl = wallAt(i), al = TH.alpine, A = a * (1 - fq) * farA(j, 70, 10);
  if (A < 0.01) return;
  if (i >= 0 && i <= N && treeSh[i] && Hh(i, 410) < 0.3 + 0.3 * wl) {   // 前面幾段路旁有樹才有樹影（buildShade）
    const f0 = Hh(i, 411) * 0.7, f1 = f0 + 0.6 + Hh(i, 412) * 0.8, cx = -0.5 + Hh(i, 413) * 1.3, w = 2.4 + Hh(i, 414) * 1.8;
    proj(j, f1, false); const yF = gy;
    proj(j, f0, false);
    if (gy - yF > 0.5) { ctx.globalAlpha = A * 0.55; ctx.drawImage(CANOPY[(Hh(i, 415) * 3) | 0], gx + (cx - w * 0.5) * gs, yF, w * gs, gy - yF); }
  }
  const da = A * clamp((wl - 0.5) * 3, 0, 1) * (al ? 0 : 1) * farA(j, 40, 8);
  if (da > 0.01) {
    ctx.globalCompositeOperation = 'lighter';
    for (let q = 0; q < 2; q++) {
      if (Hh(i, 420 + q) > 0.4) continue;
      proj(j, Hh(i, 422 + q), false);
      const ph = Hh(i, 426 + q) * TAU, x = gx + ((Hh(i, 424 + q) - 0.5) * 1.8 * rwAt(i) + Math.sin(t * 0.35 + ph) * 0.14) * gs, r = (0.22 + 0.2 * Hh(i, 428 + q)) * gs, fl = Math.min(1, CAMH / gz);   // 平躺在地上：越遠越扁
      ctx.globalAlpha = da * (0.16 + 0.1 * Math.sin(t * 0.8 + ph)); ctx.drawImage(DAPPLE, x - r, gy - r * fl, r * 2, r * 2 * fl);
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  // 陽光灑在路上的一小片暖光（LOOK.sun.pool）：森林裡明顯、空曠稜線上淡；位置只跟這是第幾段有關，慢慢呼吸
  const P = LOOK.sun.pool, pa = A * SUN.pool * farA(j, P.j, 8);
  if (pa > 0.01 && Hh(i, 430) < P.p) {
    proj(j, Hh(i, 431), false);
    const fl = Math.min(1, CAMH / gz) * P.flat, ln = lerp(P.len[0], P.len[1], Hh(i, 432)) * gs, wd = lerp(P.wid[0], P.wid[1], Hh(i, 433)) * rwAt(i) * gs, x = gx + (Hh(i, 434) - 0.5) * 0.8 * rwAt(i) * gs;
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = pa * (0.85 + 0.15 * Math.sin(t * 0.5 + Hh(i, 435) * TAU));
    ctx.drawImage(DAPPLE, x - wd, gy - ln * fl * 0.5, wd * 2, ln * fl);
    ctx.globalCompositeOperation = 'source-over';
  }
  ctx.globalAlpha = a;
}
// 土坎細節：上緣一條斷斷續續的墨線（讓切面讀得出來），偶爾露出一顆石頭
function bankDetail(i, j, side, fade, fi){
  const a = fade * clamp(1 - pZ[j] / (52 * SEG), 0, 1), s1 = pS[j], la = softOn() ? 0 : 1 - ctAt(i);   // 一般路面的路緣不描線（路和草地的分界只靠顏色、明暗變化，像同一片畫出來的地面）；木棧道的土坎才描
  if (Hh(i, 51 + side) < 0.8 && la > 0.01) {
    ctx.globalAlpha = a * 0.6 * la; ctx.strokeStyle = INK; ctx.lineWidth = clamp(s1 * 0.016, 0.5, 1.8);
    ctx.beginPath(); ctx.moveTo(tX1[1], tY1[1]); ctx.lineTo(tX2[1], tY2[1]); ctx.stroke();
  }
  const bh = bankH(i, side);
  const sa = farA(j, 30, 6);   // 土坎上的石頭：30 段以內，最後 6 段淡入
  if (sa > 0 && bh > 0.1 && Hh(i, 55 + side) < 0.3) {
    proj(j, Hh(i, 56 + side), false);
    const r = (0.05 + 0.04 * Hh(i, 57 + side)) * gs, x = gx + side * (rwAt(i) + BANKW * 0.5) * gs, y = gy - bh * 0.45 * gs;
    ctx.globalAlpha = a * sa; ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.7, 0, 0, TAU); ctx.fillStyle = LUT[(24 + (side < 0 ? 2 : 0)) * FOGN + fi]; ctx.fill();
    ctx.lineWidth = clamp(gs * 0.012, 0.5, 1.4); ctx.strokeStyle = INK; ctx.stroke();
  }
  ctx.globalAlpha = fade;
}
// 石階嵌進土裡（石階步道 ground_stone／ground_stone_moss／ground_riser_stone）：每一階左右兩端
// 踏面外緣接一條不規則的土邊、貼著石頭一條深褐綠接觸陰影，近處立面再往外多伸出一截石頭側面（外側往下斜，像埋進土裡）。
// 階梯畫的時候把每階的位置記在 SEQ，整段所有階、兩邊一起畫成 2～3 筆（不是每階每邊各畫好幾筆，省效能）
const SE_J = 24;                       // 幾段以內畫（最後 8 段淡入）
const SE_SOIL = [0.06, 0.2];           // 土邊伸進草地多寬（公尺，每階每邊不一樣）
const SE_ROCK_J = 14;                  // 石頭側面只畫到幾段（再遠只剩一兩個像素）
const SE_EXT = [0.05, 0.13];            // 石頭側面伸出踏面外多少（公尺）
const SEG_G = new Float32Array(7);     // 這段地面的近端、遠端（給石階邊的草皮貼圖對齊）
const SEQ_N = 12, SEQ = new Float32Array(SEQ_N * 4);   // 這段每一階：近端 x、y、半寬、比例，遠端 x、y（踏面）、立面上緣 y、半寬、比例，近端、遠端踏面、立面上緣的右端往下幾像素（彎道，stairTilt；左端相反）
const SE_PLANT_J = 18, SE_PLANT_P = 0.9, SE_FAR = 0.6;   // 石階邊的苔草：幾段以內畫、每階每邊長一叢的機率、最遠那幾段縮到幾成大
const SE_LEAF = 3, SE_LEAF_J = 22;     // 石階每段多撒幾片落葉、松針；幾段以內才撒（再遠只剩一個像素）
const CLUMP_V = 4;                     // 小草叢只用前幾種（每種是一張貼圖，種類越多 WebGL 越常要換圖）
function stoneSE(){ return TH.trail === 'stairs' && snowAmt < 0.5; }
function woodSE(){ return TH.trail !== 'stairs' && snowAmt < 0.5; }   // 木頭階梯（土路、木棧道的橫木階梯）：兩端嵌進土裡的苔草、落葉、前緣的橫木切面
// 一般路面（石階以外的每種路面，木棧道除外）的路緣融進草地：不再畫筆直的深色路緣帶和墨線，換成
// 寬窄不一的土邊（從路面往內吃進一點、蓋住土坎下半截）→ 草地從土坎上緣垂下來（有長有短、有的垂到路面上、有的沒垂露出土）→
// 草唇下一條深褐綠接觸陰影 → 路邊散落小石子。每段每邊切 SOFT_K 小截，節點的寬窄換山時算一次存在 softE；
// 所有段兩邊的同一層合成一筆畫（土邊每邊一筆、陰影一筆、草唇一筆、石子三筆）
const SOFT_K = 4;                      // 每段每邊切幾小截（節點跟前後段共用，接得起來）
const SOFT_J = 26, SOFT_FADE = 8;      // 幾段以內畫（最後幾段淡入；再遠路緣只剩一兩個像素）
const SOFT_IN = [0.01, 0.12];           // 土邊吃進路面多少（公尺）
const SOFT_SPILL = 0.3;                // 草唇蓋進路面最多多少（公尺，乘上超過 1 的部分）
const SOFT_PEB_J = 20, SOFT_PEB_N = 3, SOFT_PEB_P = 0.45;   // 路邊小石子：幾段以內、每邊每段最多幾顆、每顆出現的機率
const SOFT_TUFT_J = 24, SOFT_TUFT_P = 0.4, CURB_J = 16, CURB_N = 4, CURB_P = 0.75, CURB_FERN = 0.35, CQV = new Float32Array(4 * 5 * 2);                  // 長進路面的小草叢：幾段以內、每邊每段出現的機率
function softOn(){ return TH.trail !== 'wood'; }
const SOFT_V = 12;                     // 每個節點每邊存幾個數（見 buildSoft）
const SOFT_FQ = 0.3;                   // 路緣寬窄起伏多快：每個節點（0.4 公尺）走雜訊的幾格（0.3 ≈ 每 1.3 公尺起伏一次）
const SOFT_JOG = 0.02;                 // 草唇下緣每一截中間那一點最多再往路面多伸幾公尺（以前 0.1：每 0.4 公尺鼓出一個尖角，近處放大成一排一排的鋸齒，看起來像一階一階的方塊）
const SOFT_U_MIN = 1.05, SOFT_U_RND = 0.35;   // 草唇每個節點至少垂多低（再加 0～SOFT_U_RND 平滑起伏）：一定垂過土坎、蓋進路面一點。以前最少 0.9（有的節點沒垂到底、露出土坎），近處土坎切面有幾十像素高，草唇下緣在土坎上上下下，路緣看起來是一階一階的方塊缺口
const SOFT_COVER = 0.08;               // 草唇下緣至少比土邊上緣再低多少（土坎高度的比例）：兩層一定疊到，土坎那一面不會露出一段直直的切面
let softE = new Float32Array(SOFT_V * 2);
let stairB = new Float32Array(2);   // 每段多像階梯段（0～1，前後兩段慢慢變）：土坎加高、草唇只垂一半
// 每個節點（段 × SOFT_K + 第幾截，跟前後段共用）每邊：土邊吃進路面多少（公尺）、草唇垂多低（0 沒垂、1 垂到路面、超過 1 蓋進路面）、
// 這一截草尖多長（公尺）、草唇上緣往外蓋多少（公尺）、這一截有幾叢草尖（0～2，0＝這一截是空隙）、
// 土邊外緣蓋到土坎多高（0～1）、這一截中間那一點土邊吃進路面多少（公尺）、中間那一點外緣蓋到土坎多高、
// 這一截中間那一點草唇至少要比兩端連線再多垂多少（土坎高度的比例，蓋過土邊用）、中間那一點再往路面多伸幾公尺（草唇下緣每 0.2 公尺轉一次，不會一直線）
// 草唇一定蓋過土邊上緣（SOFT_COVER）：土坎露出來的只有凹凸的土邊，沒有一段筆直的土坎切面
function buildSoft(){
  bankA = new Float32Array((N + 2) * 2);
  stairB = new Float32Array(N + 2);
  for (let i = 0; i <= N + 1; i++) { let k = 0; if (TH.trail !== 'wood') for (let d = -2; d <= 2; d++) k += sAt(i + d) === 1 ? 0.2 : 0; stairB[i] = k * (1 - endK(i)); }   // 階梯段（前後兩段慢慢變）
  buildShelf();
  for (let i = 0; i <= N + 1; i++) { const bk = g3Mt() ? BANK_G3 : 1; bankA[i * 2] = bankH0(i, -1) * bk + STAIR_BANK * stairB[i] + shelfU[i * 2]; bankA[i * 2 + 1] = bankH0(i, 1) * bk + STAIR_BANK * stairB[i] + shelfU[i * 2 + 1]; }
  const n = (N + 2) * SOFT_K + 1, V = SOFT_V; softE = new Float32Array(n * 2 * V); const kcN = new Float32Array(n * 2);   // kcN：每個節點、每邊多像山腰台階的高土坎（0～1）
  for (let g = 0; g < n; g++) for (let s = 0; s < 2; s++) {
    const o = (g * 2 + s) * V, hc = Hh(g, 813 + s);
    softE[o] = lerp(SOFT_IN[0], SOFT_IN[1], vn(g * SOFT_FQ + s * 17.3, 801));   // 這些寬窄、高低都用平滑的雜訊（相鄰節點接著變），不用每個節點各自亂數：近處一個節點間隔放大成幾十像素，各自亂跳就是一格一格的鋸齒
    softE[o + 1] = clamp(0.5 + vn(g * 0.17 + s * 29.1, 805) * 1.5 + (vn(g * SOFT_FQ + s * 7.7, 807) - 0.5) * 0.4, 0, 2.2);   // 多半垂到土坎下半截、有時蓋進路面（一兩公尺一次慢慢起伏：路緣整條跟著蜿蜒，不是平行路面的直線）
    softE[o + 2] = 0.08 + 0.12 * Hh(g, 809 + s);
    softE[o + 3] = 0.02 + 0.1 * Hh(g, 811 + s);
    softE[o + 4] = hc < 0.22 ? 0 : hc < 0.72 ? 1 : 2;   // 草尖一叢一叢的，中間有空隙（不是一整排流蘇）
    softE[o + 5] = 0.1 + 0.45 * vn(g * SOFT_FQ + s * 11.1, 815);
    softE[o + 6] = lerp(SOFT_IN[0], SOFT_IN[1], vn((g + 0.5) * SOFT_FQ + s * 17.3, 801));   // 中間那一點跟兩端在同一條平滑曲線上
    softE[o + 7] = 0.1 + 0.45 * vn((g + 0.5) * SOFT_FQ + s * 11.1, 815);
    softE[o + 8] = 0;
    softE[o + 9] = SOFT_JOG * vn((g + 0.5) * SOFT_FQ + s * 3.3, 823);
    softE[o + 11] = CURB_IN * (0.2 + 0.8 * ease01((0.65 * vn(g * 0.11 + s * 21.7, 841) + 0.35 * vn(g * 0.37 + s * 5.3, 843) - 0.3) / 0.4));   // 路緣往路面裡吃進來多少（公尺）：左右各自一條慢慢蜿蜒的線（每 3～8 公尺起伏一次），路緣不是平行路面的直線
  }
  for (let g = 0; g < n; g++) for (let s = 0; s < 2; s++) {   // 草唇蓋過土邊：節點上看這一點，中間那一點看前後兩端的平均
    const o = (g * 2 + s) * V;
    softE[o + 1] = Math.max(softE[o + 1], 1 - softE[o + 5] + SOFT_COVER, SOFT_U_MIN + SOFT_U_RND * vn(g * SOFT_FQ + s * 5.5, 825));   // 每個節點都至少垂到路緣附近、長短不一：沒有蓋進路面的那一段，草唇下緣也不會貼著土坎排成一直線
    // 山腰台階切出來的高土坎：草唇（苔草）只從上緣垂下一小段（公尺，長短不一），下面露出土層、樹根；土邊照樣蓋住土坎下緣
    const i = Math.min(N + 1, (g / SOFT_K) | 0), f = g / SOFT_K - i, i2 = Math.min(N + 1, i + 1), cut = lerp(shelfU[i * 2 + s], shelfU[i2 * 2 + s], f);
    if (cut > 0.04) {
      const bh = lerp(bankA[i * 2 + s], bankA[i2 * 2 + s], f), lipM = lerp(SHELF_LIP[0], SHELF_LIP[1], ease01(((0.55 * vn(g * SOFT_FQ * 0.7 + s * 13.1, 827) + 0.45 * vn(g * 0.65 + s * 2.9, 828)) - 0.3) / 0.4)) + SHELF_TONGUE * clamp((vn(g * 0.9 + s * 3.7, 829) - 0.55) / 0.35, 0, 1);   // 偶爾一條苔蘚垂得特別長（舌頭形），土坎上緣不是一條直線
      const kc = kcN[g * 2 + s] = clamp((cut - 0.04) / 0.16, 0, 1), soil = SHELF_SOIL * (0.5 + 1.5 * vn(g * 0.6 + s * 5.9, 831)) / bh;   // 土坎下緣的碎土堆高高低低
      softE[o + 1] = lerp(softE[o + 1], Math.min(softE[o + 1], lipM / bh), kc);
      softE[o + 5] = lerp(softE[o + 5], Math.min(softE[o + 5], soil), kc); softE[o + 7] = lerp(softE[o + 7], Math.min(softE[o + 7], soil), kc);
      softE[o + 3] += kc * 0.1 * vn(g * 0.8 + s * 2.3, 833);   // 苔草往外翻出去多寬也不一樣（上緣那條線凹凸）
      softE[o + 10] = kc * SHELF_BUMP * clamp(vn(g * 0.45 + s * 3.1, 835) * 1.6 - 0.45, 0, 1) * (0.6 + 0.4 * vn(g * 1.3 + s * 8.7, 837));   // 土坎上緣一團一團凸起的苔蘚（每 1～2 公尺高低不一，平滑的雜訊不會抖）
      softE[o] += kc * 0.07 * vn(g * 0.5 + s * 6.6, 839); softE[o + 6] += kc * 0.07 * vn((g + 0.5) * 0.5 + s * 6.6, 839);   // 坎腳的土往路面散出來多寬也不一樣（坎腳不是一條直線）
    }
  }
  for (let g = 0; g < n - 1; g++) for (let s = 0; s < 2; s++) {
    const o = (g * 2 + s) * V, q = o + V * 2, m = (Math.min(1, softE[o + 1]) + Math.min(1, softE[q + 1])) * 0.5;
    softE[o + 8] = Math.max(softE[o + 8], 1 - softE[o + 7] + SOFT_COVER - m) * (1 - Math.max(kcN[g * 2 + s], kcN[(g + 1) * 2 + s]));   // 高土坎不用蓋住土邊（土層本來就要露出來），中間那一點不往下垂
  }
  // 土邊吃進路面的寬度從草唇蓋進路面的地方再往內量：草唇蓋過來多少，土邊就跟著往內多少（土邊一定露在草唇外面，整條路緣一起蜿蜒）
  const sp = u => Math.max(0, u - 1) * SOFT_SPILL;
  for (let g = 0; g < n; g++) for (let s = 0; s < 2; s++) {
    const o = (g * 2 + s) * V, q = g < n - 1 ? o + V * 2 : o;
    softE[o + 6] += (sp(softE[o + 1]) + sp(softE[q + 1])) * 0.5 + softE[o + 9];
    softE[o] += sp(softE[o + 1]);
  }
}
const SOFT_PN = 12, SOFT_P = new Float32Array((SOFT_K + 1) * 2 * SOFT_PN);   // 這段每個節點、每邊：路緣 x、y、比例、土邊內緣 x、土坎上緣 x、y、草唇下緣 x、y、草唇往外 x、y、草地第二條線（離土坎上緣 SBAND[8] 公尺）x、y
const SBAND = new Float32Array(18);   // 兩邊草地第一、二條線的近端、遠端 x、y 和兩條線相距幾公尺（drawWorld 畫草地時記下來，路緣的磨損草色帶照這個貼在地形上）
const softSH = new Int8Array(2);       // 兩邊草地第一條蓋的陡坡陰影／受光是第幾階（0＝沒蓋）：草唇蓋同一層，草唇和草地之間不會有一條明暗交界
// 很陡的坡蓋的那層陰影／受光是第幾階（SHC 的 -40～40；緩坡 0 不蓋）
// 第 k 條坡面帶子蓋的陰影／受光（q）：跟前一條（qp）差很多時，一開始那段先從前一條的濃度一小階一小階換成自己的，
// 以前整條帶子一整塊同濃度，兩條交界是一條筆直的斜硬邊（亮的平坡接到暗的陡坡，路邊草地上最明顯）
const SHC_RAMP_MIN = 6, SHC_RAMP_N = 2, SHC_RAMP_W = 0.8;   // 差幾階以上才漸層、分幾小條、漸層佔這條帶子寬的幾成
// 坡面每條帶子的明暗 tSh（2026-11-24 玩家意見：山腰台階的平台上一塊塊亮暗不同的多邊形，邊是筆直的線）。
// 根本原因：每條帶子各自用自己的坡度上一個平塗的顏色，台階邊緣的地形一轉彎（平台 → 往上的緩坡），相鄰兩條明暗差好幾階，交界就是一條直線。
// 現在坡度先跟左右兩條一起平均（1:2:1），相鄰兩條的明暗最多差 SHADE_STEP（不到兩階，貼圖蓋上去看不出來）；最外面的大帶子一條一條慢慢接近自己真正的明暗
const tG = new Float32Array(8), SHADE_STEP = 0.08, SHC_BAKE = 1;   // SHC_BAKE：遠處沒貼草地貼圖的陡坡，陡坡陰影直接併進不透明的底色（加深這麼多倍），不另外蓋半透明的一層
function shadeBands(side, lvS, nS){
  const n = nS - 1;
  tSh[0] = clamp(-side * tG[0] * 1.8 + lvS * 0.15 - 0.5, -1, 1);   // 第 0 條是土坎切面（土色，另外畫），照舊
  for (let k = 1; k < n; k++) {
    const g = (tG[Math.max(1, k - 1)] + 2 * tG[k] + tG[Math.min(n - 1, k + 1)]) * 0.25, v = clamp(-side * g * 1.8 + lvS * 0.15, -1, 1);
    tSh[k] = k === 1 ? v : clamp(v, tSh[k - 1] - SHADE_STEP, tSh[k - 1] + SHADE_STEP);
  }
}
function shcBand(k, q, qp){
  if (!q && !qp) return;
  const y0 = tY1[k] - SEAM_Y, y1 = tY1[k + 1] - SEAM_Y;   // 近端不多蓋那 SEAM_Y 像素：半透明的陰影跟前一段疊兩次，每段交界一條深色的橫線
  let u0 = 0;
  if (Math.abs(q - qp) >= SHC_RAMP_MIN) {
    for (let m = 0; m < SHC_RAMP_N; m++) {
      const ua = SHC_RAMP_W * m / SHC_RAMP_N, ub = SHC_RAMP_W * (m + 1) / SHC_RAMP_N, qm = Math.round(qp + (q - qp) * (m + 0.5) / SHC_RAMP_N);
      if (!qm) continue;
      ctx.fillStyle = SHC[qm + 40];
      quad(lerp(tX1[k], tX1[k + 1], ua), lerp(y0, y1, ua), lerp(tX1[k], tX1[k + 1], ub), lerp(y0, y1, ub), lerp(tX2[k], tX2[k + 1], ub), lerp(tY2[k], tY2[k + 1], ub), lerp(tX2[k], tX2[k + 1], ua), lerp(tY2[k], tY2[k + 1], ua));
    }
    u0 = SHC_RAMP_W;
  }
  if (!q) return;
  ctx.fillStyle = SHC[q + 40];
  quad(lerp(tX1[k], tX1[k + 1], u0), lerp(y0, y1, u0), tX1[k + 1], y1, tX2[k + 1], tY2[k + 1], lerp(tX2[k], tX2[k + 1], u0), lerp(tY2[k], tY2[k + 1], u0));
}
function shcQ(t){ const v = Math.abs(t); return v <= 0.3 ? 0 : Math.round((v - 0.3) / 0.7 * 40) * (t < 0 ? -1 : 1); }
const softG = new Int8Array(2);        // 兩邊草地第一條的明暗（drawWorld 畫草地時記下來，草唇用同一個顏色）
// 一段平路兩邊的路緣（路面畫完之後叫）：x1、yb、s1 近端，x2、y2、s2 遠端，w1、w2 兩端的路半寬（像素），a 不透明度，ta 草地貼圖的不透明度，zA 這段近端的世界位置
function softEdge(i, j, x1, y1, yb, s1, x2, y2, s2, w1, w2, fi, a, ta, zA, stp){
  const P = SOFT_P;
  for (let k = 0; k <= SOFT_K; k++) {
    const f = k / SOFT_K, ak = f * s2 / ((1 - f) * s1 + f * s2), s = 1 / ((1 - f) / s1 + f / s2);   // 世界上固定的位置（走近時土邊不會滑動）換成畫面上的比例
    const x = lerp(x1, x2, ak), y = lerp(yb, y2, ak), hw = lerp(w1, w2, ak), g = i * SOFT_K + k;
    for (let sd = 0; sd < 2; sd++) {
      const side = sd ? 1 : -1, o = (k * 2 + sd) * SOFT_PN, e = (g * 2 + sd) * SOFT_V, sk = lerp(stairB[clamp(i, 0, N + 1)], stairB[clamp(i + 1, 0, N + 1)], f), u = lerp(softE[e + 1], Math.min(softE[e + 1], STAIR_LIP), sk), out = softE[e + 3];   // 階梯段：草唇只垂到土坎一半，露出土切面
      const bh = lerp(bankH(i, side), bankH(i + 1, side), f), ex = x + side * (hw - softE[e + 11] * s), tx = x + side * hw + side * lerp(bankWd(i, side), bankWd(i + 1, side), f) * s, ty = y - bh * s;   // ex：蜿蜒的路緣（土邊、草唇、磨損帶都從這裡量）；tx：土坎上緣照真正的路寬
      P[o] = ex; P[o + 1] = y; P[o + 2] = s; P[o + 3] = ex - side * softE[e] * s; P[o + 4] = tx; P[o + 5] = ty;
      if (u <= 1) { P[o + 6] = lerp(tx, ex, u); P[o + 7] = lerp(ty, y, u); } else { P[o + 6] = ex - side * (u - 1) * SOFT_SPILL * s; P[o + 7] = y; }
      P[o + 8] = tx + side * out * s; P[o + 9] = ty - (out * 0.3 + softE[e + 10]) * s;   // 草唇上緣往外多蓋一點（寬窄不一），蓋掉土坎上緣那條直線
      const b = sd * 9; P[o + 10] = lerp(SBAND[b + 4], SBAND[b + 6], ak); P[o + 11] = lerp(SBAND[b + 5], SBAND[b + 7], ak);
    }
  }
  // 路面靠邊那一圈漸漸變成土色：越靠邊越濃（一條平滑的漸層，像顏料暈開，不是一條硬邊）
  // 沿著蜿蜒路緣一條連續的苔蘚＋土色帶（半透明漸層，跟前後段接得起來），高土坎那一邊再加一條土坎投在路面上的影子
  for (let sd = 0; sd < 2; sd++) { const c = Math.max(shelfCut(i, sd), shelfCut(i + 1, sd)); WEARM[sd] = CURB_MOSS * (stp ? 0.6 : 1); WEARS[sd] = BANK_SHADE * clamp((c - 0.08) / 0.4, 0, 1) * (isNight ? 0.4 : 0.6 + 0.4 * sunVis); }
  if (!stp) for (let sd = 0; sd < 2; sd++) wearRun(0, LUT[(WEARS[sd] > 0.18 ? MOSS_SHADE : MOSS_SOIL) * FOGN + fi], a, s1, s2, sd);   // 路面靠路緣那一圈苔蘚土色帶（沿路連續）；高土坎那一邊換成深一階的顏色＝土坎投在路面上的影子（併在同一條，不多畫一層）
  if (stp) wearRun(2, LUT[37 * FOGN + fi], a, s1, s2);   // 階梯段沒有上面那條：另外一條窄的苔蘚土色帶蓋住階梯兩端
  // 土邊：路面邊緣往內吃進一點 → 土坎半截，內緣、外緣都凹凸不平。顏色跟那一邊的土坎一樣（左邊受光、右邊背光），土坎和土邊連成一片，
  // 路面和土坎之間那條直線換成凹凸的土邊內緣；土坎上緣那條直線由草唇蓋掉
  ctx.globalAlpha = a * SOFT_SOIL_A;   // 半透明：吃進路面那一截透出底下的路面花紋，土邊像顏料暈在路面上，不是一條平塗的土色直帶
  if (!stp) for (let sd = 0; sd < 2; sd++) {
    ctx.globalAlpha = a * lerp(SOFT_SOIL_A, 0.9, clamp((Math.max(shelfCut(i, sd), shelfCut(i + 1, sd)) - 0.04) / 0.16, 0, 1));   // 高土坎腳下的土邊幾乎不透明：蓋掉土坎切面下緣那條直線，留下蜿蜒的土邊
    ctx.beginPath();
    for (let k = 0; k < SOFT_K; k++) {
      const o = (k * 2 + sd) * SOFT_PN, q = o + SOFT_PN * 2;
      const e = ((i * SOFT_K + k) * 2 + sd) * SOFT_V, side = sd ? 1 : -1, ha = softE[e + 5], hb = softE[e + 5 + SOFT_V * 2], hm = softE[e + 7];
      const sm = (P[o + 2] + P[q + 2]) * 0.5, mx = (P[o] + P[q]) * 0.5, my = (P[o + 1] + P[q + 1]) * 0.5, ix = mx - side * softE[e + 6] * sm, ox = lerp(mx, (P[o + 4] + P[q + 4]) * 0.5, hm), oy = lerp(my, (P[o + 5] + P[q + 5]) * 0.5, hm);   // 這一截中間再一點：內緣、外緣各自再凹凸一次
      const oa = lerp(P[o], P[o + 4], ha), ya = lerp(P[o + 1], P[o + 5], ha), ob = lerp(P[q], P[q + 4], hb), yb2 = lerp(P[q + 1], P[q + 5], hb);
      ctx.moveTo(P[o + 3], P[o + 1]); ctx.lineTo(oa, ya); ctx.lineTo(ox, oy); ctx.lineTo(ix, my); ctx.closePath();   // 兩小塊四邊形（WebGL 從第一點放射切三角形）
      ctx.moveTo(ix, my); ctx.lineTo(ox, oy); ctx.lineTo(ob, yb2); ctx.lineTo(P[q + 3], P[q + 1]); ctx.closePath();
    }
    ctx.fillStyle = LUT[(soilIx(i, sd ? 1 : -1) + (sd ? 0 : 2)) * FOGN + fi]; ctx.fill();
  }
  ctx.globalAlpha = a;
  // 草唇下緣每一截中間那一點（比兩端連線再往路面垂一點，草唇下緣不會一直線）
  for (let k = 0; k < SOFT_K; k++) for (let sd = 0; sd < 2; sd++) {
    const o = (k * 2 + sd) * SOFT_PN, q = o + SOFT_PN * 2, e = ((i * SOFT_K + k) * 2 + sd) * SOFT_V, d = softE[e + 8] * 0.5, m = (k * 2 + sd) * 2, jg = softE[e + 9] * (P[o + 2] + P[q + 2]) * 0.5;
    LIPM[m] = (P[o + 6] + P[q + 6]) * 0.5 + (P[o] - P[o + 4] + P[q] - P[q + 4]) * d - (sd ? jg : -jg); LIPM[m + 1] = (P[o + 7] + P[q + 7]) * 0.5 + (P[o + 1] - P[o + 5] + P[q + 1] - P[q + 5]) * d + jg * 0.4;
  }
  // 草唇下的接觸陰影（深褐綠）：貼著草唇下緣往路面那一側一小條（跟著草尖一起往下），草唇沒垂下來的地方就沒有
  ctx.beginPath();
  for (let sd = 0; sd < 2; sd++) for (let k = 0; k < SOFT_K; k++) softLip(i, k, sd, 1);
  ctx.fillStyle = 'rgba(40,42,18,0.3)'; ctx.fill();
  // 草尖：一叢一叢（每截 0～2 叢、中間有空隙），每叢幾根往兩邊散開、長短粗細不一；近處分三種深淺（後面一層暗的、草唇同色、前面一層亮的），
  // 尖端另外一筆半透明（像筆刷收尾變淡，不是剪紙的硬尖），偶爾一根特別長的蓋到路面上。位置、長短都從節點的雜湊算，走近時不會跳
  const nb = j < 8 ? SOFT_NB : j < 14 ? 2 : 1, soft = j < 14;   // 每叢幾根：近處多、遠處少（遠處一根只剩一兩個像素）；近處才分深淺、畫半透明尖端
  let nB = 0;
  for (let sd = 0; sd < 2; sd++) for (let k = 0; k < SOFT_K; k++) nB = softBlades(i, k, sd, nb, soft, nB);
  if (soft) for (let sd = 0; sd < 2; sd++) bladeFill(nB, sd, 0, 0, grs(fi, softG[sd] - GRS_L / 2));   // 暗的那層在草唇後面
  // 草唇：從土坎上緣往外一點，垂到草唇下緣（底色＝旁邊草地那一條的顏色，再蓋同一張草地貼圖，跟草地接得起來）
  for (let sd = 0; sd < 2; sd++) {
    ctx.beginPath();
    for (let k = 0; k < SOFT_K; k++) softLip(i, k, sd, 0);
    bladePath(nB, sd, 1, 0);
    ctx.fillStyle = grs(fi, softG[sd]); ctx.fill();   // 跟旁邊草地同一個顏色（不壓暗：草唇不會變成一圈深色的邊）
  }
  // 草唇的草地貼圖：跟旁邊草地用同一個對齊（texSide，那一邊的地形上），切薄橫條各自對齊透視。以前整段只用一個比例貼，近處一段跨好幾百像素，
  // 草唇的花紋比旁邊草地大一截、每段交界跳一次，路邊看起來是一塊一塊貼上去的（2026-11-23 玩家回報草皮一塊一塊）
  if (TEX.grass && ta > 0.03) for (let sd = 0; sd < 2; sd++) { LIPY[0] = GA[sd * 12 + 1]; LIPY[1] = GA[sd * 12 + 3]; LIPS = sd; texSide(TEX.grass, sd, s1, s2, zA, ta * GRASS_A, lipPath, SUB_GRASS); ctx.globalAlpha = a; }
  for (let sd = 0; sd < 2; sd++) if (softSH[sd]) {   // 陡坡：跟旁邊草地蓋同一層陰影／受光
    ctx.beginPath(); for (let k = 0; k < SOFT_K; k++) softLip(i, k, sd, 0); bladePath(nB, sd, 1, 0);
    ctx.globalAlpha = a * (1 - 0.8 * fi / (FOGN - 1)); ctx.fillStyle = SHC[softSH[sd] + 40]; ctx.fill(); ctx.globalAlpha = a;
  }
  // 草唇蓋在路面上的下緣慢慢淡掉：下緣再往路面一圈越來越淡的草色漸層（WEAR_P[4]，不是一刀切齊的邊）
  const fA = stp ? 0 : farA(j, LIP_FEATHER_J, 4); if (fA > 0) {   // 階梯段不畫：草唇的位置照整段斜面算，跟一階一階的踏面對不上，會變成一條浮在階梯上的半透明直帶
    WEARF[0] = WEARF[1] = LIP_FEATHER * fA; wearRun(4, grs(fi, (softG[0] + softG[1]) >> 1), a, s1, s2); }   // 遠處草唇只剩幾像素，不畫（省效能）
  ctx.globalAlpha = a;
  // 路緣外面被踩過的草：從草唇下緣往外，草色往淺的土黃綠拉，越靠路越淺（一條平滑的漸層，外緣看不出邊）
  for (let sd = 0; sd < 2; sd++) { const c = Math.max(shelfCut(i, sd), shelfCut(i + 1, sd)); WEARK[sd] = 1 - clamp((c - 0.04) / 0.12, 0, 1); }
  wearRun(1, LUT[40 * FOGN + fi], a, s1, s2);
  ctx.globalAlpha = a;
  if (soft) for (let sd = 0; sd < 2; sd++) {   // 亮的那層在最前面，最後每根的尖端半透明一筆（三種深淺的草尖一起）
    const c = softG[sd];
    bladeFill(nB, sd, 2, 0, grs(fi, c + GRS_L / 2));
    ctx.globalAlpha = a * SOFT_TIP_A; bladeFill(nB, sd, -1, 1, grs(fi, c + GRS_L / 5)); ctx.globalAlpha = a;
  }
  // 路邊的小石子：散在土邊上、路面邊緣（影子 → 石身 → 右上受光，各一筆）
  const pa = stp ? 0 : a * farA(j, SOFT_PEB_J, 6);
  if (pa > 0.01) {
    let n = 0;
    for (let sd = 0; sd < 2; sd++) for (let q = 0; q < SOFT_PEB_N; q++) {
      const h = 820 + sd * 8 + q * 2; if (Hh(i, h) > SOFT_PEB_P + 0.45 * (1 - WEARK[sd])) continue;   // 高土坎腳下多一些掉下來的碎土、小石子
      const f = Hh(i, h + 1), k = Math.min(SOFT_K - 1, (f * SOFT_K) | 0), t = f * SOFT_K - k, o = (k * 2 + sd) * SOFT_PN, p = o + SOFT_PN * 2, side = sd ? 1 : -1;
      const s = lerp(P[o + 2], P[p + 2], t), r = (0.022 + 0.045 * Hh(i, h + 17)) * s; if (r < 0.8) continue;
      PEB[n] = lerp(P[o], P[p], t) - side * (0.02 + 0.16 * Hh(i, h + 33)) * s; PEB[n + 1] = lerp(P[o + 1], P[p + 1], t); PEB[n + 2] = r; n += 3;
    }
    if (n) {
      ctx.globalAlpha = pa;
      for (let pass = 0; pass < 3; pass++) {
        ctx.beginPath();
        for (let m = 0; m < n; m += 3) { const r = PEB[m + 2]; if (pass === 0) hexP(PEB[m] - r * 0.2, PEB[m + 1] + r * 0.1, r * 1.2, r * 0.5); else if (pass === 1) hexP(PEB[m], PEB[m + 1] - r * 0.2, r, r * 0.58); else hexP(PEB[m] + r * 0.2, PEB[m + 1] - r * 0.4, r * 0.5, r * 0.24); }
        ctx.fillStyle = pass === 0 ? 'rgba(36,30,24,0.4)' : LUT[(pass === 1 ? 24 : 25) * FOGN + fi]; ctx.fill();
      }
    }
  }
  ctx.globalAlpha = a;
}
// 草唇第 k 截（sd 哪一邊）：what 0＝草唇本身（土坎上緣往外 → 下緣，下緣中間多轉一個點）、1＝下緣底下的接觸陰影
function softLip(i, k, sd, what){
  const P = SOFT_P, o = (k * 2 + sd) * SOFT_PN, q = o + SOFT_PN * 2, side = sd ? 1 : -1, m = (k * 2 + sd) * 2, mx = LIPM[m], my = LIPM[m + 1];
  if (what === 0) { ctx.moveTo(P[o + 8], P[o + 9]); ctx.lineTo(P[q + 8], P[q + 9]); ctx.lineTo(P[q + 6], P[q + 7]); ctx.lineTo(mx, my); ctx.lineTo(P[o + 6], P[o + 7]); ctx.closePath(); return; }
  const e = ((i * SOFT_K + k) * 2 + sd) * SOFT_V, sa = P[o + 2], sb = P[q + 2];
  const da = Math.min(1, softE[e + 1] * 3) * 0.09 * sa, db = Math.min(1, softE[e + 1 + SOFT_V * 2] * 3) * 0.09 * sb, dm = (da + db) * 0.5;   // 陰影：草唇下緣往路面那邊、往下偏一小段
  ctx.moveTo(P[o + 6], P[o + 7]); ctx.lineTo(mx, my); ctx.lineTo(P[q + 6], P[q + 7]); ctx.lineTo(P[q + 6] - side * db, P[q + 7] + db * 0.5); ctx.lineTo(mx - side * dm, my + dm * 0.5); ctx.lineTo(P[o + 6] - side * da, Math.min(P[o + 7] + da * 0.5, P[sd * SOFT_PN + 1])); ctx.closePath();   // 不超過這段近端（近一段晚畫，會切成橫的直線）
}
const LIPM = new Float32Array(SOFT_K * 2 * 2);   // 這段每一截、每邊草唇下緣中間那一點 x、y
const SOFT_TIP_A = 0.5;                // 草尖尖端那一筆的不透明度（筆刷收尾變淡）
const SOFT_SOIL_A = 0.55;               // 土邊的不透明度
const SOFT_LONG_P = 0.2;             // 一根草是特別長、蓋到路面上那種的機率（近處才有）
const SOFT_NB = 5;                     // 近處每叢最多幾根（每截最多 2 叢）
const BLN = 14, BL = new Float32Array(SOFT_K * 2 * 2 * SOFT_NB * BLN);   // 這段每根草尖：哪一邊、哪一層（0 暗、1 草唇同色、2 亮）、根部兩點、草身尖端、半透明尖端三點
// 第 k 截 sd 那邊的草尖算好放進 BL（每截 0～2 叢、每叢 nb 根），回傳放到第幾根。soft：近處分三種深淺、尖端另外一筆半透明
function softBlades(i, k, sd, nb, soft, n){
  const P = SOFT_P, o = (k * 2 + sd) * SOFT_PN, q = o + SOFT_PN * 2, side = sd ? 1 : -1, g = i * SOFT_K + k, e = (g * 2 + sd) * SOFT_V, nc = softE[e + 4];
  if (!nc) return n;   // 這一截是兩叢之間的空隙
  const m = (k * 2 + sd) * 2, mx = LIPM[m], my = LIPM[m + 1], ax = P[o + 6], ay = P[o + 7], bx0 = P[q + 6], by0 = P[q + 7];
  let ux = bx0 - ax, uy = by0 - ay; const ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;   // 沿著草唇下緣的方向（草叢往兩邊散開用）
  const tl = softE[e + 2] * (1 - 0.5 * snowAmt), sa = P[o + 2], sb = P[q + 2], yN = P[sd * SOFT_PN + 1] - 0.5;   // 積雪時草尖被雪壓短、不長出特別長的那種（不然像一排冰柱）
  for (let c = 0; c < nc; c++) {
    const hc = Hh(g * 4 + c, 840 + sd), cm = (c + 0.2 + 0.6 * hc) / nc, cw = 0.1 + 0.16 * ((hc * 7.31) % 1);   // 這一叢在這一截的哪裡、多寬
    for (let b = 0; b < nb; b++) {
      const h = Hh((g * 4 + c) * 8 + b, 842 + sd), h2 = (h * 7.31) % 1, h3 = (h * 13.7) % 1, h4 = (h * 29.3) % 1, h5 = (h * 53.9) % 1, h6 = (h * 97.1) % 1;   // 一根只算一次雜湊，其他從它拆出來（省時間）
      const off = nb > 1 ? b / (nb - 1) - 0.5 : 0, am = clamp(cm + off * cw + (h2 - 0.5) * 0.04, 0.02, 0.98), lg = soft && snowAmt < 0.5 && h5 < SOFT_LONG_P;
      const bx = am < 0.5 ? lerp(ax, mx, am * 2) : lerp(mx, bx0, am * 2 - 1), by = am < 0.5 ? lerp(ay, my, am * 2) : lerp(my, by0, am * 2 - 1), sm = lerp(sa, sb, am);
      const cls = !soft ? 1 : lg ? 2 : h6 < 0.3 ? 0 : h6 < 0.68 ? 1 : 2;
      const L = tl * (0.55 + 0.75 * h4) * (1 - 0.5 * Math.abs(off)) * (lg ? 2 : cls === 0 ? 1.15 : 1) * sm, lean = clamp((h - 0.5) * 0.5 + (lg ? 0.35 : 0), -0.4, 0.8);   // 叢中間的長、兩邊的短；暗的那層在後面，長一點才露得出來
      const bw = (0.012 + 0.016 * h3) * sm * (lg ? 0.75 : 1), sp = off * 0.9 * L;   // 根部半寬；往兩邊散開多少
      const rx = bx, ry = by - L * 0.15;
      let tx = bx - side * L * (0.6 + lean) + ux * sp, ty = by + L * (0.5 - lean * 0.5) + uy * sp;   // 草尖往路面那邊、往下垂，叢兩邊的往兩邊散
      if (ty > yN) { const f = (yN - ry) / (ty - ry); if (f < 0.35) continue; tx = rx + (tx - rx) * f; ty = yN; }   // 垂過這段近端的草尖縮短：近一段的路面晚畫，會把它切成一條橫的直線
      const p = n * BLN, ke = soft ? 0.72 : 1;
      BL[p] = sd; BL[p + 1] = cls; BL[p + 2] = rx - ux * bw; BL[p + 3] = ry - uy * bw; BL[p + 4] = rx + ux * bw; BL[p + 5] = ry + uy * bw;
      BL[p + 6] = lerp(rx, tx, ke); BL[p + 7] = lerp(ry, ty, ke);
      BL[p + 8] = lerp(rx - ux * bw, tx, 0.45); BL[p + 9] = lerp(ry - uy * bw, ty, 0.45); BL[p + 10] = lerp(rx + ux * bw, tx, 0.45); BL[p + 11] = lerp(ry + uy * bw, ty, 0.45); BL[p + 12] = tx; BL[p + 13] = ty;
      n++;
    }
  }
  return n;
}
// 把 sd 那邊、cls 那一層（-1＝每一層）的草尖加進目前的路徑：part 0＝草身、1＝半透明尖端
function bladePath(n, sd, cls, part){
  for (let m = 0; m < n; m++) {
    const p = m * BLN; if (BL[p] !== sd || (cls >= 0 && BL[p + 1] !== cls)) continue;
    if (part === 0) { ctx.moveTo(BL[p + 2], BL[p + 3]); ctx.lineTo(BL[p + 4], BL[p + 5]); ctx.lineTo(BL[p + 6], BL[p + 7]); ctx.closePath(); }
    else { ctx.moveTo(BL[p + 8], BL[p + 9]); ctx.lineTo(BL[p + 10], BL[p + 11]); ctx.lineTo(BL[p + 12], BL[p + 13]); ctx.closePath(); }
  }
}
function bladeFill(n, sd, cls, part, col){ ctx.beginPath(); bladePath(n, sd, cls, part); ctx.fillStyle = col; ctx.fill(); }
// 路緣兩條漸層色帶（what 0＝路面那側往內漸漸變土色、1＝草地那側從草唇下緣往外漸漸變回草色）：
// 2026-11-23 玩家回報步道兩側草皮一塊一塊。以前每條是兩層半透明的平塗色塊疊起來、每個節點寬窄亂跳，外緣是硬邊：
// 近處一段跨好幾百像素，就是一塊一塊顏色不一樣的補丁。現在每條只畫一層，用一張很小的漸層貼圖（離路緣幾公尺 → 多濃），
// 外緣濃度慢慢降到 0（看不出邊）。貼圖橫向對齊「離路緣的距離」：一段切成約 WEAR_SUB 像素高的薄橫條，每條用自己那裡的比例（跟草地貼圖一樣，近處不會走樣）
// d：離路緣幾公尺（往草地那邊為正）；[貼圖從 d 幾公尺到幾公尺, 從哪裡開始變濃／變淡到哪裡, 色塊畫到哪裡]
const WEAR_P = [{ lo:-0.7, hi:0.1, r0:-0.55, r1:-0.06, up:true, poly:-0.6 }, { lo:-0.6, hi:1, r0:0.1, r1:0.7, up:false, poly:0.85 },
  { lo:-0.42, hi:0.12, r0:-0.34, r1:-0.02, up:true, poly:-0.38 },    // 2：路緣蜿蜒那條線往路面裡一條半透明的苔蘚＋土色帶（沿著路緣連續，跟磨損帶一樣接得起來）
  { lo:-0.62, hi:0.06, r0:-0.55, r1:0, up:true, poly:-0.58 },
  { lo:-0.5, hi:0.2, r0:-0.18, r1:0.02, up:true, poly:0.14 }];      // 4：草唇下緣往路面淡掉的那一圈（poly：往路面幾公尺）      // 3：高土坎那一邊投在路面上的影子（越靠土坎越深）
const WEAR_A = 0.42, WEAR_TW = 64, WEAR_SUB = 48, WEAR_SUB2 = 140;   // 最濃多少（以前兩層 0.24 疊起來）、漸層貼圖多寬（像素）、每條橫條約幾像素高
const WEARC = new Map();               // 漸層貼圖（依顏色：霧越濃顏色越淡，用到哪個才做哪個，最多留 48 張：一格最多用到十幾張，不會每格重做）
function wearTex(what, col){
  const key = what + col; let o = WEARC.get(key);
  if (o) return o;
  if (WEARC.size >= 48) { const k0 = WEARC.keys().next().value; free(WEARC.get(k0).c); WEARC.delete(k0); }
  const p = WEAR_P[what], c = mk(WEAR_TW, 1), g = c.getContext('2d');
  g.fillStyle = col;
  for (let u = 0; u < WEAR_TW; u++) { const d = lerp(p.lo, p.hi, (u + 0.5) / WEAR_TW), e = ease01((d - p.r0) / (p.r1 - p.r0)); g.globalAlpha = WEAR_A * (p.up ? e : 1 - e); g.fillRect(u, 0, 1, 1); }
  o = { c:c, w:WEAR_TW };
  WEARC.set(key, o);
  return o;
}
// 一邊的色帶形狀（畫面座標，放進 dst，回傳幾個點）：what 1 從草唇下緣（節點、每截中間那一點）往外到 WEAR_P.poly 公尺（土坎上緣那個高度）；
// what 0 從路緣往路面裡 WEAR_P.poly 公尺
function wearPoly(what, sd, dst){
  const P = SOFT_P, side = sd ? 1 : -1, w = WEAR_P[what].poly; let n = 0;
  if (what === 1) {
    for (let k = 0; k <= SOFT_K; k++) {
      const o = (k * 2 + sd) * SOFT_PN; dst[n++] = P[o + 6]; dst[n++] = P[o + 7];
      if (k < SOFT_K) { const m = (k * 2 + sd) * 2; dst[n++] = LIPM[m]; dst[n++] = LIPM[m + 1]; }
    }
    for (let k = SOFT_K; k >= 0; k--) { const o = (k * 2 + sd) * SOFT_PN; dst[n++] = P[o] + side * w * P[o + 2]; dst[n++] = P[o + 5]; }
  } else if (what === 4) {   // 草唇下緣 → 往路面 w 公尺（草唇淡進路面的那一圈）；不超過這段近端
    const yN = P[sd * SOFT_PN + 1];
    for (let k = 0; k <= SOFT_K; k++) {
      const o = (k * 2 + sd) * SOFT_PN; dst[n++] = P[o + 6]; dst[n++] = P[o + 7];
      if (k < SOFT_K) { const m = (k * 2 + sd) * 2; dst[n++] = LIPM[m]; dst[n++] = LIPM[m + 1]; }
    }
    for (let k = SOFT_K; k >= 0; k--) { const o = (k * 2 + sd) * SOFT_PN, d = w * P[o + 2]; dst[n++] = P[o + 6] - side * d; dst[n++] = Math.min(P[o + 7] + d * 0.3, yN); }
  } else {
    for (let k = 0; k <= SOFT_K; k++) { const o = (k * 2 + sd) * SOFT_PN; dst[n++] = P[o]; dst[n++] = P[o + 1]; }
    for (let k = SOFT_K; k >= 0; k--) { const o = (k * 2 + sd) * SOFT_PN; dst[n++] = P[o] + side * w * P[o + 2]; dst[n++] = P[o + 1]; }
  }
  return n >> 1;
}
// 草唇的形狀（給草地貼圖用）：土坎上緣往外那條 → 草唇下緣（含每截中間那一點）倒回來
function lipPoly(sd, dst){
  const P = SOFT_P; let n = 0;
  for (let k = 0; k <= SOFT_K; k++) { const o = (k * 2 + sd) * SOFT_PN; dst[n++] = P[o + 8]; dst[n++] = P[o + 9]; }
  for (let k = SOFT_K; k >= 0; k--) {
    const o = (k * 2 + sd) * SOFT_PN; dst[n++] = P[o + 6]; dst[n++] = P[o + 7];
    if (k) { const m = ((k - 1) * 2 + sd) * 2; dst[n++] = LIPM[m]; dst[n++] = LIPM[m + 1]; }
  }
  return n >> 1;
}
// 多邊形只留 y 在 [yHi, yLo] 之間的部分（Sutherland–Hodgman，上下各切一刀），加進目前的路徑
const CLA = new Float32Array(64), CLB = new Float32Array(64), CLC = new Float32Array(64);
function clipY(src, n, dst, yc, below){
  let m = 0;
  for (let k = 0; k < n; k++) {
    const ax = src[k * 2], ay = src[k * 2 + 1], q = (k + 1) % n, bx = src[q * 2], by = src[q * 2 + 1];
    const ina = below ? ay <= yc : ay >= yc, inb = below ? by <= yc : by >= yc;
    if (ina) { dst[m++] = ax; dst[m++] = ay; }
    if (ina !== inb) { const t = (yc - ay) / (by - ay); dst[m++] = ax + (bx - ax) * t; dst[m++] = yc; }
  }
  return m >> 1;
}
function slabPath(src, n, yHi, yLo){
  n = clipY(src, n, CLB, yLo, true); if (n < 3) return;
  n = clipY(CLB, n, CLC, yHi, false); if (n < 3) return;
  ctx.moveTo(CLC[0], CLC[1]); for (let k = 1; k < n; k++) ctx.lineTo(CLC[k * 2], CLC[k * 2 + 1]); ctx.closePath();
}
// texSide 切的第 a～b 條：LIPS 那一邊草唇在這條裡面的部分（用土坎上緣那條線的高度切）。第一條往下、最後一條往上不切（草唇比這段的頭尾多出一點點，不能被切成直線）
const LIPY = new Float32Array(2); let LIPS = 0;   // LIPS：這次切哪一邊的草唇
// ───────── 一邊草地的貼圖對齊（texSide）─────────
// 2026-11-24 玩家意見：草地不要看得出一格一格的方塊、一條條斜縫。根本原因：以前草地貼圖每一條（texRun）都照「路面中心線」對齊透視，
// 地面比路面高（陡坡、山腰台階高起來的那一邊）的地方，相鄰兩條的縮放不一樣、花紋就錯開一截（高 0.5 公尺在近處錯開半公尺以上），每一條接縫都是一條縫。
// 現在每一邊用那一邊地形上的三個點對齊：土坎上緣那條線（第 1 條帶子）在這一條的頭尾、外面那條帶子（kC）在頭的那一點。
// 「跟路一樣遠」的那條線上不管地面多高，貼圖的前後位置都一樣：相鄰兩條、相鄰兩段的接縫對得起來。草唇用同一組點，跟旁邊草地接得起來
const GA = new Float32Array(24);   // 兩邊各 12 個：第 1 條帶子近端 x、y、遠端 x、y，第 kC 條近端 x、y、遠端 x、y，兩條離路中心幾公尺（近、遠、近、遠）
function gaSet(sd, kC){
  const o = sd * 12;
  GA[o] = tX1[1]; GA[o + 1] = tY1[1] - SEAM_Y; GA[o + 2] = tX2[1]; GA[o + 3] = tY2[1]; GA[o + 4] = tX1[kC]; GA[o + 5] = tY1[kC] - SEAM_Y; GA[o + 6] = tX2[kC]; GA[o + 7] = tY2[kC];
  GA[o + 8] = tD1[1]; GA[o + 9] = tD2[1]; GA[o + 10] = tD1[kC]; GA[o + 11] = tD2[kC];
}
// 跟 texRun 一樣切薄橫條（用第 1 條帶子那條線的高度切，每條上下緣對齊整數像素），每條用 sideAff 對齊
function texSide(T, sd, sA, sB, zA, a, path, sub, tv){
  const o = sd * 12, yA = GA[o + 1], yB = GA[o + 3], h = yA - yB;
  a *= texF(h);
  if (!T || a < 0.01) return;
  const yc = Math.min(yA, H + 2), y0 = tv == null ? yc : Math.min(yA, Math.max(yc, lerp(yA, yB, clamp(tv, 0, 1))));
  if (y0 <= yB) return;
  const n = clamp(Math.ceil((y0 - yB) / sub), 1, SUB_MAX), dzA = F / sA;
  let tp = texSnap(yA, y0, yB, h, 0, n);
  TR_A0 = tp; TR_B1 = texSnap(yA, y0, yB, h, n, n);
  if (ctx.gpu && path === grassPath) { GUV.T = T; GUV.side = sd ? 1 : -1; GUV.sA = sA; GUV.sB = sB; GUV.zA = zA; ctx.uvs = GUV.uv; }   // WebGL：每個角自己的貼圖座標（grassUV）
  for (let q = 1; q <= n; q++) {
    const t = texSnap(yA, y0, yB, h, q, n), za = zA + F / lerp(sA, sB, tp) - dzA, zb = zA + F / lerp(sA, sB, t) - dzA;
    const w = sideAff(T, o, sd ? 1 : -1, tp, t, za, zb, a, 0);
    ctx.beginPath(); path(tp, t); ctx.fill();
    if (w > 0.04) { sideAff(T, o, sd ? 1 : -1, tp, t, za, zb, a, 1); ctx.fill(); }   // 縮圖換級的地方兩級交叉淡換（同 texAff）
    tp = t;
  }
  if (GUV.T) { GUV.T = null; ctx.uvs = null; }
}
// 第 ta～tb 條的對齊：第 1 條帶子在 ta → (離路中心 d1, za)、在 tb → (d1, zb)，第 kC 條在 ta → (dC, za)；三個點剛好決定一個仿射。step 同 texAff
function sideAff(T, o, side, ta, tb, za, zb, a, step){
  const r = T.w / T.m, x0 = lerp(GA[o], GA[o + 2], ta), y0 = lerp(GA[o + 1], GA[o + 3], ta), x1 = lerp(GA[o], GA[o + 2], tb), y1 = lerp(GA[o + 1], GA[o + 3], tb), x2 = lerp(GA[o + 4], GA[o + 6], ta), y2 = lerp(GA[o + 5], GA[o + 7], ta);
  const u0 = side * lerp(GA[o + 8], GA[o + 9], ta) * r, du = side * (lerp(GA[o + 10], GA[o + 11], ta) - lerp(GA[o + 8], GA[o + 9], ta)) * r, dv = Math.max(1e-4, (zb - za) * r), v0 = (((za % T.m) + T.m) % T.m) * r;
  const A = (x2 - x0) / du, B = (y2 - y0) / du, C = (x1 - x0) / dv, D = (y1 - y0) / dv;
  const fy = clamp(-Math.log2(Math.hypot(C, D) * DPR), 0, 6), ny0 = Math.floor(fy), w = ny0 === 0 ? clamp((fy - 0.8) / 0.2, 0, 1) : 0;
  const nx = mipN(Math.hypot(A, B)), ny = ny0 + (step ? 1 : 0), L = nx || ny ? texLevel(T, nx, ny) : null, p = patOf(L || T.T || T), sx = L ? L.sx : 1, sy = L ? L.sy : 1, m = TEX_MTX || new DOMMatrix();
  m.a = A * sx; m.b = B * sx; m.c = C * sy; m.d = D * sy; m.e = x0 - A * u0 - C * v0; m.f = y0 - B * u0 - D * v0;
  p.setTransform(m);
  ctx.fillStyle = p; ctx.globalAlpha = step ? a * w / (1 - a + a * w) : w > 0.04 ? a * (1 - w) : a;
  return w;
}
function lipPath(a, b){
  const yLo = a <= TR_A0 + 1e-6 ? 1e9 : lerp(LIPY[0], LIPY[1], a), yHi = b >= TR_B1 - 1e-6 ? -1e9 : lerp(LIPY[0], LIPY[1], b);
  slabPath(CLA, lipPoly(LIPS, CLA), yHi, yLo);
}
// 畫 what 那條漸層色帶（兩邊）：sA、sB 這段近端、遠端每公尺幾像素
function wearRun(what, col, a, sA, sB, only){   // only：只畫這一邊（0 左、1 右；不給＝兩邊）
  const P = SOFT_P, T = wearTex(what, col), p = patOf(T), pw = WEAR_P[what], span = pw.hi - pw.lo, m = TEX_MTX || new DOMMatrix();
  const yA = P[1], yB = P[SOFT_K * 2 * SOFT_PN + 1], yS = Math.min(yA, H + 2);
  if (yS <= yB) return;
  const n = clamp(Math.ceil((yS - yB) / (what >= 2 ? WEAR_SUB2 : WEAR_SUB)), 1, 16);   // 新加的三條（苔蘚帶、土坎影子、草唇淡出）切粗一點：顏色很淡、看不出條與條之間的差別，少畫很多筆
  ctx.fillStyle = p; ctx.globalAlpha = a;
  for (let sd = 0; sd < 2; sd++) {
    if (only != null && sd !== only) continue;
    const K = what === 1 ? WEARK : what === 2 ? WEARM : what === 3 ? WEARS : what === 4 ? WEARF : null;
    if (K) { if (K[sd] < 0.02) continue; ctx.globalAlpha = a * K[sd]; }   // 山腰台階切出高土坎的那一邊：路邊沒有被踩過的草（色帶會蓋到土坎切面上），慢慢淡掉
    const side = sd ? 1 : -1, o0 = sd * SOFT_PN, oK = (SOFT_K * 2 + sd) * SOFT_PN, dy = P[oK + 1] - P[o0 + 1], gx = Math.abs(dy) > 0.01 ? (P[oK] - P[o0]) / dy : 0;   // 路緣在這段是一條直線：每往上 1 像素往旁邊 gx 像素
    const np = wearPoly(what, sd, CLA);
    let ya = yS;
    for (let q = 1; q <= n; q++) {
      const yb = q === n ? yB : Math.round(lerp(yS, yB, q / n) * DPR) / DPR, ym = (ya + yb) * 0.5, s = lerp(sA, sB, clamp((yA - ym) / Math.max(0.01, yA - yB), 0, 1));
      // 貼圖（U 橫向、V 往下）→ 畫面：X = 路緣在 Y 的位置 + 往外 d 公尺 × s，Y = ym + V
      m.a = side * s * span / WEAR_TW; m.b = 0; m.c = gx; m.d = 1; m.e = P[o0] + gx * (ym - P[o0 + 1]) + side * s * pw.lo; m.f = ym;
      p.setTransform(m);
      ctx.beginPath(); slabPath(CLA, np, q === n ? -1e9 : yb, q === 1 ? 1e9 : ya); ctx.fill();
      ya = yb;
    }
  }
}
const PEB = new Float32Array(SOFT_PEB_N * 2 * 3);
// 六個點的扁圓（小石子用；畫成多邊形，WebGL 不用切幾十個三角形）
function hexP(x, y, rx, ry){ ctx.moveTo(x + rx, y); ctx.lineTo(x + rx * 0.5, y + ry); ctx.lineTo(x - rx * 0.5, y + ry); ctx.lineTo(x - rx, y); ctx.lineTo(x - rx * 0.5, y - ry); ctx.lineTo(x + rx * 0.5, y - ry); ctx.closePath(); }
// 一段階梯分成幾階（每階最高 STEP_H）：登山客踩階梯的節奏、畫階梯、石階邊的草和落葉都用這個
function stepsOf(rise){ return clamp(Math.ceil(rise / STEP_H), 1, 4); }
function stairN(j){ return stepsOf(pW[j + 1] - pW[j]); }
// 階梯第 j 段 f 處那一階踏面在畫面上的 y（要先 proj(j, f)）：踏面是平的，不是沿著斜坡
// 遠處每階立面只剩幾像素時，中間幾階的高度跟著距離慢慢壓扁（tm 1→0），壓到 0 就跟整段一階一樣
function stairTm(j, n){ return n > 1 ? clamp(((pW[j + 1] - pW[j]) * pS[j + 1] / n - 3) / 2, 0, 1) : 0; }
function treadY(j, f, n){ return HOR - (pW[j] + (pW[j + 1] - pW[j]) * stairTm(j, n) * Math.min(n - 1, Math.floor(f * n)) / n - camY) * gs; }
// 每一階每邊：土邊從踏面邊緣往內吃進一點（內緣凹凸不平，不再是一條直線），外緣伸進草地；外緣貼一條草唇下的接觸陰影；
// 近處立面往外伸出一截石頭側面；有的階草皮從外面蓋進踏面邊緣（舌頭形，跟草地同色、蓋同一張草地貼圖），
// 有的階在邊上卡一顆大小、高矮不一的石頭（美術圖 rock_moss 縮小，一半在踏面上、一半凸進草地）
// 土邊、陰影、石頭側面各一筆；草皮左右各一筆（顏色跟各自那邊的草地一樣）再各蓋一層貼圖；所有階一起畫
const SE_IN = [0.02, 0.12];            // 土邊吃進踏面多少（公尺）
const SE_STONE_P = 0.4, SE_TURF_P = 0.36;    // 每階每邊卡一顆石頭、草皮蓋進來的機率（其他的什麼都沒有）
function seEdge(q, side, u){ const o = q * SEQ_N; return lerp(SEQ[o] + side * SEQ[o + 2], SEQ[o + 4] + side * SEQ[o + 7], u); }   // 第 q 階踏面邊緣在 u（0 近端～1 遠端）的畫面 x
// G：這段的地面（近端 x、y、比例，遠端 x、y、比例，近端世界位置），給草皮貼圖對齊；ta 草地貼圖的不透明度
function stoneEdges(i, j, n, fi, a, rock, G, ta, fq){
  for (let pass = 0; pass < 5; pass++) {
    if (pass === 2 && rock <= 0.01) continue;
    ctx.beginPath();
    for (let q = 0; q < n; q++) {
      const o = q * SEQ_N, xa = SEQ[o], wa = SEQ[o + 2], sa = SEQ[o + 3], xb = SEQ[o + 4], wb = SEQ[o + 7], sb = SEQ[o + 8], id = i * 8 + q;
      if (SEQ[o + 1] - SEQ[o + 6] < 0.6) continue;
      for (let side = -1; side <= 1; side += 2) {
        const h = side < 0 ? 0 : 4, kind = Hh(id, 716 + h);
        if (pass >= 3) { if ((pass === 3) === (side < 0) && kind >= SE_STONE_P && kind < SE_STONE_P + SE_TURF_P) seTongue(q, side, id, h); continue; }
        const ya = SEQ[o + 1] + side * SEQ[o + 9], yt = SEQ[o + 5] + side * SEQ[o + 10], yr = SEQ[o + 6] + side * SEQ[o + 11];   // 這一邊的踏面、立面（彎道上兩端高低不同）
        const ea = xa + side * wa, eb = xb + side * wb, em = (ea + eb) * 0.5, ym = (ya + yt) * 0.5, sm = (sa + sb) * 0.5;
        const kA = lerp(SE_SOIL[0], SE_SOIL[1], Hh(id, 710 + h)), kM = lerp(SE_SOIL[0], SE_SOIL[1], Hh(id, 711 + h)) * 1.3, kB = lerp(SE_SOIL[0], SE_SOIL[1], Hh(id, 712 + h)), kQ = lerp(SE_SOIL[0], SE_SOIL[1], Hh(id, 714 + h)) * 0.7;
        const iA = lerp(SE_IN[0], SE_IN[1], Hh(id, 720 + h)), iQ = lerp(SE_IN[0], SE_IN[1], Hh(id, 721 + h)), iM = lerp(SE_IN[0], SE_IN[1], Hh(id, 722 + h)), iB = lerp(SE_IN[0], SE_IN[1], Hh(id, 723 + h));
        const eq = lerp(ea, eb, 0.3), yq = lerp(ya, yt, 0.3), sq = lerp(sa, sb, 0.3);
        if (pass === 0) {        // 土邊：內緣吃進踏面、外緣伸進草地，切成三塊四邊形（WebGL 從第一點放射切三角形）
          ctx.moveTo(ea - side * iA * sa, ya); ctx.lineTo(ea + side * kA * sa, ya); ctx.lineTo(eq + side * kQ * sq, yq); ctx.lineTo(eq - side * iQ * sq, yq); ctx.closePath();
          ctx.moveTo(eq - side * iQ * sq, yq); ctx.lineTo(eq + side * kQ * sq, yq); ctx.lineTo(em + side * kM * sm, ym); ctx.lineTo(em - side * iM * sm, ym); ctx.closePath();
          ctx.moveTo(em - side * iM * sm, ym); ctx.lineTo(em + side * kM * sm, ym); ctx.lineTo(eb + side * kB * sb, yt); ctx.lineTo(eb - side * iB * sb, yt); ctx.closePath();
        } else if (pass === 1) { // 接觸陰影：貼著土邊外緣（草地蓋過來的地方）往內一小條
          ctx.moveTo(ea + side * kA * 0.55 * sa, ya); ctx.lineTo(ea + side * kA * sa, ya); ctx.lineTo(em + side * kM * sm, ym); ctx.lineTo(em + side * kM * 0.55 * sm, ym); ctx.closePath();
          ctx.moveTo(em + side * kM * 0.55 * sm, ym); ctx.lineTo(em + side * kM * sm, ym); ctx.lineTo(eb + side * kB * sb, yt); ctx.lineTo(eb + side * kB * 0.55 * sb, yt); ctx.closePath();
        } else if (yt - yr > 0.8) {   // 石頭側面：立面往外伸出一截，外側上緣往下斜
          const rx = xb + side * wb * RISER_K, ext = lerp(SE_EXT[0], SE_EXT[1], Hh(id, 713 + h)) * sb;
          ctx.moveTo(rx, yr); ctx.lineTo(rx + side * ext * 0.8, yr + (yt - yr) * 0.12); ctx.lineTo(rx + side * ext, yr + (yt - yr) * 0.55); ctx.lineTo(rx + side * ext * 0.7, yt + 0.7); ctx.lineTo(rx, yt + 0.7); ctx.closePath();   // 外側往下斜、圓鈍，像一塊石頭的端面
        }
      }
    }
    ctx.globalAlpha = pass === 2 ? rock : a;
    ctx.fillStyle = pass === 0 ? LUT[43 * FOGN + fi] : pass === 1 ? 'rgba(40,42,18,0.42)' : pass === 2 ? LUT[33 * FOGN + fi] : grs(fi, softG[pass - 3] - GRS_L / 5);
    ctx.fill();
    if (pass >= 3 && TEX.grass && ta > 0.03) { texAff(TEX.grass, 0, G[0], G[1], G[2], G[3], G[4], G[5], G[6], G[6] + F / G[5] - F / G[2], ta * GRASS_A, 0); ctx.fill(); }   // 草皮蓋同一張草地貼圖，跟旁邊草地接得起來
  }
  ctx.globalAlpha = a;
}
// 石階邊上卡著的石頭（美術圖）：畫在草唇之後（石頭蓋在垂下來的草上），近處才放（再遠只剩幾個像素）；SEQ 是這段剛畫完的每一階
function stoneRocks(i, j, n, fq, ra){
  if (!SPR.edgeRock || ra <= 0.01) return;
  for (let q = 0; q < n; q++) {
    const o = q * SEQ_N, sa = SEQ[o + 3], sb = SEQ[o + 8], id = i * 8 + q;
    if (SEQ[o + 1] - SEQ[o + 6] < 0.6) continue;
    for (let side = -1; side <= 1; side += 2) {
      const h = side < 0 ? 0 : 4; if (Hh(id, 716 + h) >= SE_STONE_P) continue;
      const ya = SEQ[o + 1] + side * SEQ[o + 9], yt = SEQ[o + 5] + side * SEQ[o + 10];
      const u = 0.2 + 0.55 * Hh(id, 724 + h), sp = SPR.edgeRock[0], m = 0.6 + 0.8 * Hh(id, 725 + h), f = (q + u) / n;
      proj(j, f, false);   // 只為了 gz（drawSpr 判斷在不在鏡頭後面）；位置照踏面算
      const s = lerp(sa, sb, u), x = seEdge(q, side, u) + side * sp.w * m * s * (0.1 + 0.3 * Hh(id, 726 + h));
      drawSpr(sp, x, lerp(ya, yt, u) + 0.02 * s, s * m, fq, 0, ra);
    }
  }
}
// 草皮從外面蓋進第 q 階踏面邊緣：舌頭形（外緣在草地裡一點點，往內最深 8～24 公分，最深的地方偏前或偏後）
function seTongue(q, side, id, h){
  const o = q * SEQ_N, ya = SEQ[o + 1] + side * SEQ[o + 9], sa = SEQ[o + 3], yt = SEQ[o + 5] + side * SEQ[o + 10], sb = SEQ[o + 8];
  const u0 = 0.1 + 0.35 * Hh(id, 728 + h), u1 = Math.min(0.95, u0 + 0.3 + 0.35 * Hh(id, 729 + h)), d = 0.08 + 0.16 * Hh(id, 730 + h), um = lerp(u0, u1, 0.35 + 0.3 * Hh(id, 731 + h)), uh = lerp(u0, um, 0.5);
  ctx.moveTo(seEdge(q, side, u0) + side * 0.06 * lerp(sa, sb, u0), lerp(ya, yt, u0)); ctx.lineTo(seEdge(q, side, uh) - side * d * 0.6 * lerp(sa, sb, uh), lerp(ya, yt, uh));
  ctx.lineTo(seEdge(q, side, um) - side * d * lerp(sa, sb, um), lerp(ya, yt, um)); ctx.lineTo(seEdge(q, side, u1) + side * 0.06 * lerp(sa, sb, u1), lerp(ya, yt, u1)); ctx.closePath();
}
// 路面上的石頭：接觸陰影＋石身＋右上受光，近的描墨線（不是平貼在地上的圓點）
function stone(x, y, r, fi){
  ctx.fillStyle = 'rgba(40,28,40,0.3)'; ctx.beginPath(); ctx.ellipse(x - r * 0.2, y + r * 0.1, r * 1.15, r * 0.5, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = LUT[25 * FOGN + fi]; ctx.beginPath(); ctx.ellipse(x, y - r * 0.2, r, r * 0.6, 0, 0, TAU); ctx.fill();
  if (r > 2.5) { ctx.lineWidth = clamp(r * 0.12, 0.5, 1.3); ctx.strokeStyle = INK; ctx.stroke(); }
  ctx.fillStyle = LUT[26 * FOGN + fi]; ctx.beginPath(); ctx.ellipse(x + r * 0.22, y - r * 0.42, r * 0.5, r * 0.25, 0, 0, TAU); ctx.fill();
}
// 木頭／石頭每一塊深淺不一：用固定亂數決定這塊偏亮（暖黃）還是偏暗（深褐），蓋一層淡淡的顏色
// kind：0 階梯橫木、1 階梯踏面、2 棧道木板
function woodTint(id, kind, x1, y1, x2, y2, x3, y3, x4, y4, m){
  const v = Hh(id, 160 + kind) - 0.5, a = Math.abs(v) * WOOD_VAR * (v > 0 ? 0.55 : 1) * (m == null ? 1 : m);   // 變亮的幅度小一點，石階才不會像積雪發白；m：淡入用
  if (a < 0.02) return;
  ctx.fillStyle = v > 0 ? 'rgba(255,226,170,' + a + ')' : 'rgba(60,36,22,' + a + ')'; quad(x1, y1, x2, y2, x3, y3, x4, y4);
}
// 樹根橫過土路：從路邊伸進來一小段，深色根＋上緣受光
// 2026-11-24 回報路上一根根筆直的細棕線（像畫上去的線）：以前是一條從路緣橫過去的等粗弧線，遠處只剩一條水平細線。
// 現在畫成一段倒在路邊的樹枝：從路緣斜斜伸進路面（不是水平），中間彎一下，根部粗、尖端細，分出一根小枝；路上離鏡頭近一點才畫（遠處只剩一兩個像素就不畫）
const BR = { j:24, len:[0.5, 1.1], w:[0.05, 0.012], ang:0.55, bend:0.12, twig:[0.5, 0.2, 0.6], col:'#5e4232', lit:'rgba(226,192,140,0.5)' };
const BRP = new Float32Array(8), BRW = new Float32Array(4);
function root(i, j, fade){
  const a = fade * farA(j, BR.j, 8); if (a < 0.01) return;
  const side = Hh(i, 82) < 0.5 ? -1 : 1, L = lerp(BR.len[0], BR.len[1], Hh(i, 83)), ang = (Hh(i, 84) - 0.5) * 2 * BR.ang, bend = (Hh(i, 85) - 0.5) * 2 * BR.bend, f0 = Hh(i, 81) * 0.7, rw = rwAt(i);
  for (let k = 0; k < 4; k++) {   // 四個節點：路緣外一點 → 往路面伸進去（沿路的方向斜一點、中間彎一下）
    const t = k / 3, lat = rw + 0.1 - L * t * Math.cos(ang), dep = f0 + (L * t * Math.sin(ang) + bend * Math.sin(Math.PI * t)) / SEG;
    proj(j, dep, false); BRP[k * 2] = gx + side * lat * gs; BRP[k * 2 + 1] = gy; BRW[k] = lerp(BR.w[0], BR.w[1], t) * gs * Math.min(1, CAMH / gz + 0.35);   // 躺在地上：越遠越扁一點
  }
  if (Math.abs(BRP[6] - BRP[0]) + Math.abs(BRP[7] - BRP[1]) < 6) return;
  ctx.globalAlpha = a; ctx.fillStyle = BR.col; ctx.beginPath();
  for (let k = 0; k < 4; k++) { const p = Math.max(0, k - 1) * 2, q = Math.min(3, k + 1) * 2, dx = BRP[q] - BRP[p], dy = BRP[q + 1] - BRP[p + 1], m = Math.hypot(dx, dy) || 1; if (k) ctx.lineTo(BRP[k * 2] + dy / m * BRW[k], BRP[k * 2 + 1] - dx / m * BRW[k]); else ctx.moveTo(BRP[0] + dy / m * BRW[0], BRP[1] - dx / m * BRW[0]); }
  for (let k = 3; k >= 0; k--) { const p = Math.max(0, k - 1) * 2, q = Math.min(3, k + 1) * 2, dx = BRP[q] - BRP[p], dy = BRP[q + 1] - BRP[p + 1], m = Math.hypot(dx, dy) || 1; ctx.lineTo(BRP[k * 2] - dy / m * BRW[k], BRP[k * 2 + 1] + dx / m * BRW[k]); }
  ctx.closePath(); ctx.fill();
  // 小枝：從中間分出去一根細的，往另一邊斜
  const tw = BR.twig, u = tw[0], bx = lerp(BRP[2], BRP[4], u * 1.5 - 0.5), by = lerp(BRP[3], BRP[5], u * 1.5 - 0.5), dx = BRP[4] - BRP[2], dy = BRP[5] - BRP[3], m = Math.hypot(dx, dy) || 1;
  const c = Math.cos(tw[2] * (Hh(i, 86) < 0.5 ? -1 : 1)), sn = Math.sin(tw[2] * (Hh(i, 86) < 0.5 ? -1 : 1)), ex = bx + (dx * c - dy * sn) / m * tw[1] * gs, ey = by + (dx * sn + dy * c) / m * tw[1] * gs * 0.6, ww = BRW[2] * 0.45;
  ctx.beginPath(); ctx.moveTo(bx - dy / m * ww, by + dx / m * ww); ctx.lineTo(bx + dy / m * ww, by - dx / m * ww); ctx.lineTo(ex, ey); ctx.closePath(); ctx.fill();
  if (BRW[0] > 1.6) {   // 近處：上緣一條受光的邊
    ctx.strokeStyle = BR.lit; ctx.lineWidth = Math.max(0.5, BRW[0] * 0.35); ctx.beginPath();
    for (let k = 0; k < 3; k++) { const x = BRP[k * 2], y = BRP[k * 2 + 1] - BRW[k] * 0.55; if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
    ctx.stroke();
  }
  ctx.globalAlpha = fade;
}
// 連續欄杆：木棧道整條都有、石階步道在階梯段才有，兩邊都架。每段一根柱子，柱頂之間連扶手＋中間一根橫木，跟著坡度往上斜
function railD(i){ return rwAt(i) + RAIL_GAP; }
function railOn(i){ return endK(i) <= 0 && (sfOf(i, 'rail') > 0.5 || sfOf(i + 1, 'rail') > 0.5 || (ctAt(i) < 0.3 && (TH.trail === 'wood' || (TH.trail === 'stairs' && (sAt(i) === 1 || sAt(i + 1) === 1))))); }   // 棧橋兩邊也有欄杆
// g3：立體地面的山，柱子和橫木已經在地面網格裡畫成立體圓木（g3Rails），這裡只畫柱腳的土、陰影和小草
function drawRail(i, j, fi, fade, fq, g3){
  if (SPR.railPost && SPR.railBar) { railArt(i, j, fade, fq, g3); return; }
  const lit = LUT[28 * FOGN + fi], dk = LUT[31 * FOGN + fi], ink = farA(j, 30, 6), A = fade * farA(j, RAIL_J, 10), AI = A * ink;   // 遠處整道欄杆慢慢淡入，近處才加的墨線也是淡入
  for (let side = -1; side <= 1; side += 2) {
    proj(j + 1, 0, false); const xb = gx + side * railD(i + 1) * gs, yb = gy - terrH(i + 1, side, railD(i + 1)) * gs, sb = gs;
    proj(j, 0, false); const xa = gx + side * railD(i) * gs, ya = gy - terrH(i, side, railD(i)) * gs, sa = gs;
    const rm = cullPad(RAIL_H * Math.max(sa, sb), RAIL_H * Math.max(sa, sb));
    if (side < 0 ? Math.max(xa, xb) < -rm : Math.min(xa, xb) > W + rm) continue;
    const ta = Math.max(1, 0.07 * sa), tb = Math.max(0.8, 0.07 * sb);
    for (let q = 0; q < 2; q++) {               // 扶手（亮）＋中間橫木（暗）
      const hk = q ? RAIL_H * 0.5 : RAIL_H, ha = ya - hk * sa, hb = yb - hk * sb;
      ctx.globalAlpha = A; ctx.fillStyle = q ? dk : lit; quad(xa, ha - ta, xb, hb - tb, xb, hb + tb, xa, ha + ta);
      if (AI > 0.01) { ctx.globalAlpha = AI; ctx.strokeStyle = INK; ctx.lineWidth = clamp(sa * 0.012, 0.5, 1.6); ctx.beginPath(); ctx.moveTo(xa, ha + ta); ctx.lineTo(xb, hb + tb); ctx.stroke(); }
    }
    if (!railOn(i + 1)) railPost(xb, yb, sb, lit, dk, A, AI);                 // 欄杆終點
    if (!railOn(i - 1) || (i & 1) === 0) railPost(xa, ya, sa, lit, dk, A, AI); // 每兩段一根；欄杆起點一定有
  }
  ctx.globalAlpha = fade;
}
// 美術圖欄杆：柱子（rail_post）照原本的間距，扶手和中間橫木（rail_bar）從這段起點拉到終點、跟著坡度斜
// 一根橫木從一根柱子拉到下一根柱子（通常跨兩段），整根畫一次
function railArt(i, j, fade, fq, feet){
  const A = fade * farA(j, RAIL_ART_J, 10), P = SPR.railPost[0], B = SPR.railBar[0], half = i & 1;
  const post = !railOn(i - 1) || !half;   // 這段起點有沒有柱子：每兩段一根，欄杆起點一定有
  if (A < 0.01) return;
  for (let side = -1; side <= 1; side += 2) {
    proj(j + 1, 0, false); const x1 = gx + side * railD(i + 1) * gs, y1 = gy - terrH(i + 1, side, railD(i + 1)) * gs, s1 = gs;
    proj(j, 0, false); const xa = gx + side * railD(i) * gs, ya = gy - terrH(i, side, railD(i)) * gs, sa = gs;
    const rm = cullPad(RAIL_H * Math.max(sa, s1), RAIL_H * Math.max(sa, s1));
    if (!ORB.on && (side < 0 ? Math.max(xa, x1) < -rm : Math.min(xa, x1) > W + rm)) continue;
    if (post && !feet) {   // 從這根柱子拉一整根橫木到下一根柱子（一根圖畫一次，柱子之間是直的）
      const sp = !half && railOn(i + 1) ? 2 : 1;
      proj(j + sp, 0, false); const xb = gx + side * railD(i + sp) * gs, yb = gy - terrH(i + sp, side, railD(i + sp)) * gs, sb = gs;
      const th = SCALE.railBar * (sa + sb) * 0.5, len = Math.hypot(xb - xa, yb - ya);
      for (let q = 0; q < 2; q++) {               // 扶手＋中間橫木（中間橫木遠處只剩一條線，30 段以外慢慢淡掉，省效能）
        const hk = q ? RAIL_H * 0.5 : RAIL_H, ha = ya - hk * sa, hb = yb - hk * sb, qa = q ? A * farA(j, 30, 6) : A;
        for (let hz = 0; hz < 2; hz++) {          // 原色＋霧化剪影（遠處融進霧裡）
          if (hz ? fq <= 0.04 : fq >= 0.96) continue;
          const a = hz ? qa * fq : qa; if (a < 0.01) continue;
          const img = mip(hz ? hzOf(B) : B.c, len * DPR), sw = img.width, sh = img.height;
          ctx.globalAlpha = a;
          ctx.setTransform(DPR * (xb - xa) / sw, DPR * (hb - ha) / sw, 0, DPR * th / sh, DPR * xa + OX, DPR * (ha - th * 0.5) + OY);
          ctx.drawImage(img, 0, 0);
        }
      }
      ctx.setTransform(DPR, 0, 0, DPR, OX, OY);
    }
    const ps = 0.5 * farA(j, 24, 6);   // 柱子的影子只畫近處（遠處柱子細到看不出影子）
    if (!railOn(i + 1)) { proj(j + 1, 0, false); postFoot(x1, y1, s1, A, j); if (!feet) drawSpr(P, x1, y1, s1, fq, ps, A); postGrass(i + 1, side, x1, y1, s1, fq, A, j); }   // 欄杆終點
    if (post) { proj(j, 0, false); postFoot(xa, ya, sa, A, j); if (!feet) drawSpr(P, xa, ya, sa, fq, ps, A); postGrass(i, side, xa, ya, sa, fq, A, j); }
  }
  ctx.globalAlpha = fade;
}
// 欄杆柱子站在土裡：柱腳一圈深色的土和接觸陰影（畫在柱子前面），柱子前面再長一小叢草或苔；近處才畫（遠處柱子細到看不出來）
const PF_J = 30, PF_SH = 0.34;   // 幾段以內畫（最後 6 段淡入）、柱腳陰影多寬（公尺）
function postFoot(x, y, s, a, j){
  const k = a * farA(j, PF_J, 6), w = PF_SH * s; if (k < 0.01 || w < 2 || ORB.on) return;
  ctx.globalAlpha = k; ctx.drawImage(CONTACT, x - w * 0.5, y - w * 0.16, w, w * 0.34);
}
function postGrass(i, side, x, y, s, fq, a, j){
  const k = a * farA(j, PF_J, 6); if (k < 0.01 || !SPR.clump) return;
  const h = side < 0 ? 0 : 3, sp = SPR.clump[(Hh(i, 750 + h) * SPR.clump.length) | 0], m = SCALE.postGrass / SCALE.clump * (0.8 + 0.4 * Hh(i, 751 + h));
  drawSpr(sp, x + (Hh(i, 752 + h) - 0.5) * 0.08 * s, y + 0.02 * s, s * m, fq, 0, k);
}
function railPost(x, y, s, lit, dk, A, AI){
  const pw = Math.max(1, 0.09 * s), top = y - (RAIL_H + 0.06) * s;
  ctx.globalAlpha = A; ctx.fillStyle = dk; ctx.fillRect(x - pw, top, pw * 2, y - top);
  ctx.fillStyle = lit; ctx.fillRect(x - pw * 0.1, top, pw * 1.1, y - top);   // 光從右上：柱子朝右那半邊受光
  if (AI > 0.01) { ctx.globalAlpha = AI; ctx.strokeStyle = INK; ctx.lineWidth = clamp(s * 0.012, 0.5, 1.6); ctx.strokeRect(x - pw, top, pw * 2, y - top); }
}
// 路緣的落葉：堆在路邊內側（被踩過的地方掃到兩邊），讓路面和草地的交界不是一條乾淨的線
// 一片落葉：細長的菱形（四個點；以前畫橢圓，WebGL 要切成幾十個三角形，路邊落葉一多就很吃力）
function leaf(x, y, r, a){ const cx = Math.cos(a) * r, sy = Math.sin(a) * r, nx = -Math.sin(a) * r * 0.42, ny = Math.cos(a) * r * 0.42; quad(x - cx, y - sy, x + nx, y + ny, x + cx, y + sy, x - nx, y - ny); }
function edgeLeaves(i, j, stp, n){
  if (stp && n && (stoneSE() || woodSE()) && pZ[j] < SE_LEAF_J * SEG) for (let q = 0; q < SE_LEAF; q++) {   // 石階：落葉、松針多一點，卡在每階接縫兩邊
    if (Hh(i, 760 + q) > 0.75) continue;
    const k = (Hh(i, 765 + q) * n) | 0, f = (k + 0.75 + 0.2 * Hh(i, 770 + q)) / n, side = Hh(i, 775 + q) < 0.5 ? -1 : 1;
    proj(j, f, false); gy = treadY(j, f, n);
    const x = gx + side * (rwF(i, f) - 0.02 - 0.3 * Hh(i, 780 + q)) * gs, r = Math.max(1, 0.055 * gs), a = Hh(i, 785 + q) * TAU;
    ctx.fillStyle = LEAFC[(Hh(i, 790 + q) * 4) | 0]; leaf(x, gy, r, a);
  }
  for (let q = 0; q < 3; q++) {
    if (Hh(i, 140 + q) > 0.6) continue;
    proj(j, Hh(i, 143 + q), stp);
    const side = Hh(i, 146 + q) < 0.5 ? -1 : 1, x = gx + side * (rwSide(i, side, Hh(i, 143 + q)) - 0.02 - 0.25 * Hh(i, 149 + q)) * gs, r = Math.max(1, 0.06 * gs), a = Hh(i, 152 + q) * TAU;
    ctx.fillStyle = LEAFC[(Hh(i, 155 + q) * 4) | 0]; leaf(x, gy, r, a);   // 不描黑邊：夜晚葉子變暗後只剩一圈黑線，像路邊的黑色小記號
  }
}
function sparkle(x, y, sc, t, m){
  const p = 0.6 + 0.4 * Math.sin(t * 4 + m), r = Math.max(7, sc * 0.5) * p;
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(GLOW, x - r, y - r, r * 2, r * 2);
  ctx.strokeStyle = 'rgba(255,246,200,0.9)'; ctx.lineWidth = Math.max(1, r * 0.08);
  ctx.beginPath(); ctx.moveTo(x - r * 0.9, y); ctx.lineTo(x + r * 0.9, y); ctx.moveTo(x, y - r * 0.9); ctx.lineTo(x, y + r * 0.9); ctx.stroke(); ctx.restore();
}
// 彎道內側的東西（bendO）：樹的樹幹貼著路緣，其他東西整個放在路緣外（gap 公尺）；美術圖晚載入時照當下有的圖挑
function drawBend(o, i, j, fq, fade, snowTrees){
  if (ftK && BEND_TREE[o.key] && !ftK[i]) return;   // 林相整理：這段不長高樹（樹線以上、草坡），彎道也不放樹
  let arr = o.key === 'hedge' ? pick(hedgeTab, o.r) : (ftK && BEND_TREE[o.key] ? treePick(i, o.r) : SPR[o.key]) || SPR.rock;   // 彎道的樹也照這段的林相
  if (snowTrees && (arr.snowS || arr === SPR.conifer || arr.snowy)) arr = arr.snowS || SPR.coniferS;
  if (!arr || !arr.length) return;
  const sp = arr[((o.r * 9.7) % 1 * arr.length) | 0], rw = rwF(i, o.f), tree = BEND_TREE[o.key];
  const xo = rw + o.gap + (tree ? BEND_TRUNK : sp.w * o.sc * 0.42);
  proj(j, o.f, false);
  plantAt(sp, i, o.side, xo, o.sc, fq, farA(j, 64, 8), fade, !tree);
}
// 營火的暖光：一圈會輕輕閃的橘色光（疊亮）
function fireGlow(x, y, gs, t){
  const r = gs * (2.2 + 0.15 * Math.sin(t * 7) + 0.1 * Math.sin(t * 13)), a0 = ctx.globalAlpha, op = ctx.globalCompositeOperation;
  ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = a0 * 0.5; ctx.drawImage(GLOW_W(), x - r, y - r, r * 2, r * 2); ctx.globalAlpha = a0; ctx.globalCompositeOperation = op;
}
let glowW = null;
function GLOW_W(){ if (glowW) return glowW; glowW = mk(64, 64); const g = glowW.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,190,90,0.9)'); gr.addColorStop(0.4, 'rgba(255,140,50,0.35)'); gr.addColorStop(1, 'rgba(255,120,40,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return glowW; }
function drawProp(o, i, j, f, fq, t, fade){
  const sp = o.type === 'sign' ? getSign(o.text) : o.type === 'bench' && o.side < 0 && SPR.benchL ? SPR.benchL[0] : (SPR[o.type] && SPR[o.type][0]); if (!sp) return;   // 長椅背面的圖是斜的：左邊那張鏡射，兩邊都朝前方的風景
  proj(j, f, false);
  const road = o.ex && (o.type === 'twig' || o.type === 'girl');   // 遊戲放在路面上的小東西（樹枝、遠處的小女孩）：跟隊友一樣照路面（階梯踏面）的高度放，不經過路旁的 seatAt
  const mid = PXO[o.type] === 0 || road, P = mid ? null : seatAt(i, o.side, PXO[o.type] - RW + rwAt(i), sp.w * 0.5), x = road ? gx + o.side * (PXO[o.type] - RW + rwAt(i)) * gs : mid ? gx : P.x, y = road && sAt(i) === 1 ? HOR - (stairLift(pW[j], pW[j + 1], true, f, false) - camY) * gs : mid ? gy : P.y, dw = sp.w * gs, dh = sp.hm * gs;   // 離路 0 的（倒木）：橫在路中間
  if (ORB.on) { if (o.ex && o.a <= 0.01) return; ORB.prop = o; drawSpr(sp, x, y, gs, fq, 1, fade * (o.ex && o.a < 1 ? o.a : 1)); ORB.prop = null; return; }
  if (o.ex && o.type === 'fire' && (isNight || sunVis < 0.5)) fireGlow(x, y - dh * 0.4, gs, t);   // 小營火：天暗了有一圈暖光
  if (o.ex && o.a < 1) { if (o.a <= 0.01) return; ctx.globalAlpha = fade * o.a; }
  const bArt = o === benchO && !heroDone && !!ART.get('hiker_bench');   // 坐長椅休息：整張「人坐在長椅上」的圖取代空長椅
  if (bArt && SX.full3d && SX.full3d.sits && SX.full3d.sits()) drawSpr(sp, x, y, gs, fq, 1, fade);   // 3D 登山客坐長椅：3D 只畫人，空長椅照畫
  if (bArt) { drawHero(curS, t, x, y, gs, true); heroDone = true; ctx.globalAlpha = fade; }
  else drawSpr(sp, x, y, gs, fq, 1, fade);
  if (o === benchO && !heroDone && !bArt) { drawHero(curS, t, x, y - SCALE.benchSeat * 1.12 * gs, gs); heroDone = true; ctx.globalAlpha = fade; }   // 坐在長椅上：畫在長椅前面（椅面在圖高 47%，椅面中間再往後一點）
  ctx.globalAlpha = fade * clamp((dh - 2) / 2.5, 0, 1);
  if ((o.type === 'treasure' || o.type === 'twig') && ctx.globalAlpha > 0.01) sparkle(x, y - dh * 0.6, gs, t, o.m);
  ctx.globalAlpha = fade;
  propHit(o, x, y, dw, dh);
}
function propHit(o, x, y, dw, dh){
  if (HIT[o.type] && dh > 14 && x > -dw && x < W + dw && y > 0 && y - dh < H) {
    const h = hits[hitN] || (hits[hitN] = { o:{ type:'', m:0 }, x:0, y:0, w:0, h:0, cx:0, top:0 }); hitN++;
    const hw = Math.max(dw, 44), hh = Math.max(dh, 44);
    h.o.type = o.type; h.o.m = o.m; h.x = x - hw / 2; h.y = y - dh / 2 - hh / 2; h.w = hw; h.h = hh; h.cx = x; h.top = y - dh;
  }
}
// 遠處地面合成兩段畫：暫時把第 j 段的近端換成第 j-1 段的近端（畫完地面馬上換回來）
let DEPQ = 0;   // 現在畫的這一段在立體地面的哪個遠近（畫完 3D 登山客換回來）
const LOD_PX = 1.5, LODV = new Float64Array(6); let lodSkip = false;
// 每段地面、路面的遠端往近處縮幾像素（近端往近處多畫 0.7 像素）：縮 1 像素時兩段之間留 0.3 像素的縫，遠處草地貼圖淡掉後，
// 彎道上的開闊草原會露出一條條背景的亮線；縮 0.6 像素兩段剛好疊 0.1 像素，底色幾乎不會蓋到後面那段的貼圖
const SEAM_IN = 0.6;
function lodSave(j){ LODV[0] = pX[j]; LODV[1] = pY[j]; LODV[2] = pS[j]; LODV[3] = pZ[j]; LODV[4] = pC[j]; LODV[5] = pW[j]; pX[j] = pX[j - 1]; pY[j] = pY[j - 1]; pS[j] = pS[j - 1]; pZ[j] = pZ[j - 1]; pC[j] = pC[j - 1]; pW[j] = pW[j - 1]; }
function lodRestore(j){ pX[j] = LODV[0]; pY[j] = LODV[1]; pS[j] = LODV[2]; pZ[j] = LODV[3]; pC[j] = LODV[4]; pW[j] = LODV[5]; }
// 畫第 jHi 段到第 jLo 段（由遠到近）。far：畫進遠景快取（見 FAR），不畫登山客，最近那段的地面往下多畫 FAR_BLEED 像素，跟現場畫的近景接起來不會露縫
function drawWorld(b, t, jHi, jLo, far){
  ftCheck();
  const s = curS, isWood = TH.trail === 'wood', nPeb = TH.trail === 'scree' ? 4 : 2, al = TH.alpine, treeBase = TH.bigtree ? 0.55 : 0.42, G3 = g3On();
  const snowTrees = snowAmt > 0.5 && SPR.coniferS;
  const lightA = (isNight || isRain || isFog || isSnow) ? 0 : clamp((sunVis - 0.3) / 0.5, 0, 1) * (1 - qs.light);   // 樹影、光斑：要有太陽才畫
  let j, k, pi = AP.length - 1;
  heroDone = !!far || ORB.on; heroFront = false; if (!far) heroCov = 0; lodSkip = false; CQ.n = 0; FQ.n = 0; CQ.lo = jLo;   // 投影排隊從這次畫世界開始
  const HS = HZS[far ? 1 : 0];   // 遠處地平線的霧帶：從最遠那段開始畫的這一輪才畫（現場畫接在遠景快取後面時，霧帶已經在快取裡）
  if (jHi === DRAW - 1) { HS.y = Infinity; HS.on = true; HS.sky.fill(Infinity); HS.bot.fill(-Infinity); HS.z = Infinity; } else if (!far) HS.on = false;
  if (G3) HS.on = false;   // 立體地面試作：地平線霧帶跟著舊的地面畫法，不畫
  HS.zd = HS.on && !far ? hzPlan(b, jHi) : HZB.z;   // 這一輪霧帶畫到離鏡頭幾公尺時蓋（遠景快取一格只畫一截、照舊）
  for (j = jHi; j >= jLo; j--) {
    if (ORB.on && !ORB.vis[j]) { while (pi >= 0 && AP[pi].m >= (b + j) * SEG) pi--; continue; }
    gmk(0); if (HS.on && pZ[j] < HS.zd) { HS.on = false; horizonBand(HS.y, HZB.a, HS.sky, HS.z); }
    if (G3) ctx.depthAt(DEPQ = pZ[j] * 0.995);   // 立體地面試作：這段的東西在這個遠近（比它近的地面擋得住它）
    // 遠處兩段地面在畫面上加起來不到 LOD_PX 像素高：合成一段畫（在比較遠的那段畫、近的那段跳過），地面的填色少一半，看起來一樣
    const skipG = lodSkip; lodSkip = false; CQ.j = j;
    // 彎道上這三個點不在一條直線上（中間那點偏開超過半個像素）就不合併：合成一段會切掉彎的外側，露出一條條背景的細縫
    const lod = !ORB.on && j > jLo && ((b + j) & 1) === 1 && pY[j - 1] - pY[j + 1] < LOD_PX && pY[j - 1] - pY[j + 1] > 0 && sAt(b + j) !== 1 && sAt(b + j - 1) !== 1
      && Math.abs((pX[j - 1] + pX[j + 1]) / 2 - pX[j]) + gwAt(pZ[j]) * Math.abs((pS[j - 1] + pS[j + 1]) / 2 - pS[j]) + Math.abs((pY[j - 1] + pY[j + 1]) / 2 - pY[j]) < 0.5;
    if (lod) { lodSave(j); lodSkip = true; }
    // 整段地面都在畫面下緣以外：不畫地面，但路旁的樹、草叢照畫（高的樹根部在畫面外、樹冠還看得到），讓它們自己滑出畫面邊緣
    const y2 = pY[j + 1], below = y2 - 0.6 * pS[j + 1] > H + 80;   // 遠端往上 0.6 公尺（路邊的草叢、土坎）也在畫面下緣以外才算
    if (!heroDone && !benchO && j < jhG) { drawHero(s, t); heroDone = true; }
    const i = b + j, y1 = pY[j], s1 = pS[j], s2 = pS[j + 1], x1 = pX[j], x2 = pX[j + 1], z0 = i * SEG, zj = pZ[j] / SEG, rw = rwAt(i), iN = lod ? i - 1 : i, dW1 = rwAt(iN) - RW, dW2 = rwAt(i + 1) - RW;   // zj：這段離鏡頭幾段（連續的，給淡入淡出用）
    const cN = ctAt(i), cF = ctAt(i + 1), cA = (cN + cF) * 0.5, cU = ctUp(i), cV = ctGv(i) ? 1 : 0;   // 山腰步道：這段近端、遠端多像（0～1）、上坡在哪邊、哪一種
    // iN：近端那條邊是哪一段的地形。遠處兩段合成一段畫（lod）時，近端那條邊已經換成前一段的位置（lodSave），地形高度、路寬也要用前一段的，
    // 不然兩邊山坡的帶子跟更近那段的遠端對不起來，地平線附近的坡上多一條亮的細縫（2026-11-24 掃描抓到，玉山西峰、三叉山、合歡西峰）
    // 最遠那 FAR_FADE 段（畫到哪裡為止的前面）：先變成霧的顏色、再慢慢變透明（平滑曲線）。以前只有透明度從 1 降到 0：
    // 遠處的地面帶子、土坎、路面各自半透明疊在一起，看起來是一塊一塊半透明的板子，而且每走一段就多冒出一塊
    const fz = farA(j, DRAW - 1, FAR_FADE), fade = ease01(fz / FAR_FADE_A);
    const fx = clamp((pZ[j] - fogD0) / (fogD - fogD0), 0, 1), fq = 1 - (1 - fx * (2 - fx)) * ease01((fz - FAR_FADE_H) / (1 - FAR_FADE_H)), fi = (fq * (FOGN - 1)) | 0;   // 空氣透視：中景就開始變淡（先快後慢），山坡才會融進遠山
    if (fade < 0.005) { if (lod) { lodRestore(j); lodSkip = false; } continue; }
    ctx.globalAlpha = fade;
    if (!G3 && !below && !skipG && y1 - y2 > 0.2) {
      gmk(1);
      if (HS.on && fade > 0.05 && y2 < HS.y) HS.y = y2;   // 遠處地面最高到畫面哪裡（地平線霧帶的位置）
      const yb = y1 + SEAM_Y + (far && j === jLo ? FAR_BLEED : 0), lvL = lvc(i, -1), lvR = lvc(i, 1), zA = zAt(j);   // 光影斑塊用連續的值（以前每段 0／1／2 三階跳，相鄰兩段亮暗一格一格）；zA：這段近端的世界位置（貼圖接得起來）
      const g1 = gwAt(pZ[j]) * s1, g2 = gwAt(pZ[j + 1]) * s2, gl1 = x1 - g1, gl2 = x2 - g2, gr1 = x1 + g1, gr2 = x2 + g2;
      // 兩側山坡：沿著離路的距離切幾條帶子，每條依地形高度抬升或下降，依坡向（光從右上來）分亮暗
      const ta = fade * (1 - fq) * TEX_A, DS = j < TDF_J ? TDN : TDF, nS = DS.length, gw1 = gwAt(pZ[j]), gw2 = gwAt(pZ[j + 1]);
      const mo1 = DS === TDN ? tdMorph(pZ[j]) : 0, mo2 = DS === TDN ? tdMorph(pZ[j + 1]) : 0;   // 快換成遠處切法的那幾段：多出來的帶子慢慢壓平（不會一段一段突然換形狀）
      for (let side = -1; side <= 1; side += 2) {
        const lvS = side < 0 ? lvL : lvR;
        bandEnd(iN, side, DS, nS, dW1, gw1, mo1, x1, yb, s1, tX1, tY1, tD1, tH1);   // 路寬每段不一樣：帶子從這段的路緣量起
        bandEnd(i + 1, side, DS, nS, dW2, gw2, mo2, x2, y2, s2, tX2, tY2, tD2, tH2);
        if (HS.on && fade > 0.05) {   // 地平線霧帶：這段遠端、近端那兩條邊（兩側山坡、中間的路）在每條格線上的高度
          if (side < 0) { SGT.fill(Infinity); SGB.fill(-Infinity); }
          for (k = 0; k < nS - 1; k++) { edgeAt(SGT, tX2[k], tY2[k], tX2[k + 1], tY2[k + 1], false); edgeAt(SGB, tX1[k], tY1[k], tX1[k + 1], tY1[k + 1], true); }
          if (side > 0) { edgeAt(SGT, HS.lx, HS.ly, tX2[0], tY2[0], false); edgeAt(SGB, HS.nx, HS.ny, tX1[0], tY1[0], true); if (skyMerge(HS, pZ[j + 1])) { gmk(0); horizonBand(HS.y, HZB.a * fade, GAPN, pZ[j + 1], 1.5); ctx.globalAlpha = fade; gmk(1); } } else { HS.lx = tX2[0]; HS.ly = tY2[0]; HS.nx = tX1[0]; HS.ny = tY1[0]; }
        }
        for (k = 0; k < nS - 1; k++) {           // 坡向：往外升高的那一面朝向哪裡（tSh 連續，地面明暗不分階；tLvS 只給草叢挑顏色）
          const g = tG[k] = (tH1[k + 1] - tH1[k]) / Math.max(0.3, tD1[k + 1] - tD1[k]);
          tLvS[(side + 1) * 4 + k] = clamp(Math.round(1 + lvS * 0.5 - side * g * 2.4), 0, 2);
        }
        shadeBands(side, lvS, nS);
        softG[(side + 1) >> 1] = grsC(tSh[1]); softSH[(side + 1) >> 1] = shcQ(tSh[1]);   // 路緣草唇跟草地第一條同色
        { const b = ((side + 1) >> 1) * 9; SBAND[b] = tX1[1]; SBAND[b + 1] = tY1[1]; SBAND[b + 2] = tX2[1]; SBAND[b + 3] = tY2[1]; SBAND[b + 4] = tX1[2]; SBAND[b + 5] = tY1[2]; SBAND[b + 6] = tX2[2]; SBAND[b + 7] = tY2[2]; SBAND[b + 8] = DS[2] - DS[1]; }   // 路緣磨損草色帶貼在真正的地形上
        const n1 = nS - 1;
        gaSet((side + 1) >> 1, DS === TDN ? 3 : 2); nearExt(nS, side, DS, lod ? j - 2 : j - 1, iN - 1);   // 這一邊草地貼圖（和草唇）對齊的三個點：近處切法第 3 條在換切法前慢慢移到遠處切法第 2 條的位置（TDM），換的時候對齊點不跳
        // 土坎切面（第 0 格）：土色；左邊那面朝右、迎著右上來的光，右邊那面背光
        const cRock = cV && cU === side ? cA : 0, cDrop = cU === -side ? cA : 0;   // 碎石路上坡的石壁、山腰步道陡降那一邊
        ctx.fillStyle = LUT[(soilIx(i, side) + (side < 0 ? 2 : 0)) * FOGN + fi]; quad(EX1[0], EY1[0], EX1[1], EY1[1], tX2[1], tY2[1], tX2[0], tY2[0]);
        const bh0 = bankH(i, side), bA = TEX.bank && (!isWood || cA > 0) ? ta * farA(j, BANK_J + BANK_JT * clamp(bh0 / 0.3, 0, 1), 4) * (1 - snowAmt) * clamp((Math.abs(tX1[0] - tX1[1]) + tY1[0] - tY1[1] - 3) / 3, 0, 1) : 0;   // 切面在畫面上不到幾像素時慢慢淡掉；山腰台階的高土坎遠一點也看得到，畫遠一點
        if (bA > 0.03) {   // 土坎切面貼圖；高土坎再蓋苔蘚、樹根（bankFace）；右邊那面背光再壓暗一點
          bankFill(TEX.bank, side, zA, bh0, bA * (1 - cRock)); quad(tX1[0], tY1[0], tX1[1], tY1[1], tX2[1], tY2[1], tX2[0], tY2[0]);
          if (bh0 > BFACE.min && cRock < 0.99) bankFace(i, j, side, zA, bh0, bA * (1 - cRock));   // 石壁不垂苔蘚、樹根
          if (side > 0) { ctx.globalAlpha = bA * lerp(0.35, 0.16, clamp(bh0 / 0.3, 0, 1)); ctx.fillStyle = '#2c3560'; quad(tX1[0], tY1[0], tX1[1], tY1[1], tX2[1], tY2[1], tX2[0], tY2[0]); }   // 高土坎背光那面不要壓太暗（午後的光在四周反射，土層、樹根還看得出來）
          ctx.globalAlpha = fade;
        }
        // 草地底色：依坡面明暗連續變（以前每兩段換一次深淺、每格坡面只分三階，一段一段像色塊）
        // 遠端往內縮 SEAM_IN 像素：底色的反鋸齒邊不會蓋到後面那段已經貼好的草地（以前每段交界有一條淡淡的亮線）
        // 相鄰幾條顏色一樣（遠處坡面明暗差不多）就合成一筆畫
        // 遠端往內縮 1 像素只在這段會貼草地貼圖時：貼圖畫不出來的遠處陡坡（路緣那條線不到兩像素高、坡面卻很高）改成往外多蓋 0.6 像素，
        // 不然每段交界留一條細縫露出後面的天空，遠處陡坡上一條條橫線（2026-11-24 玩家意見：草地一條條的縫）
        // WebGL（多重取樣）兩段的邊完全同一條線就不會有縫，遠端不內縮；Canvas 2D 的反鋸齒邊會蓋到後面那段的草地貼圖，照舊內縮 1 像素
        // tf：這段草地貼圖畫多濃（texF，跟 texSide 同一個算法）；texOn：全畫（坡面陰影另外蓋一層 shcBand）。沒全畫的那幾成貼圖、沒蓋的陰影併進底色（grb）
        const gT = TEX.grass && ta > 0.03, tf = gT ? texF(tY1[1] - SEAM_Y - tY2[1]) : 0, texOn = gT && tf >= 1, gIn = texOn && !ctx.gpu ? 1 : 0, tm = gT ? 1 - tf : 0;
        for (k = 1; k < nS - 1;) {
          const e = side * 0.8, c = grsC(texOn ? tSh[k] : clamp(tSh[k] * SHC_BAKE, -1, 1)), q = gT && !texOn ? shcQ(tSh[k]) : 0; ctx.fillStyle = q || tm > 0 ? grb(fi, c, q, tm) : grs(fi, c); ctx.beginPath();
          do { ctx.moveTo(EX1[k] - e, EY1[k]); ctx.lineTo(EX1[k + 1] + e, EY1[k + 1]); ctx.lineTo(tX2[k + 1] + e, tY2[k + 1] + gIn); ctx.lineTo(tX2[k] - e, tY2[k] + gIn); k++; } while (k < nS - 1 && grsC(texOn ? tSh[k] : clamp(tSh[k] * SHC_BAKE, -1, 1)) === c && (gT && !texOn ? shcQ(tSh[k]) : 0) === q);
          ctx.fill();
        }
        if (TEX.grass && ta > 0.03) {   // 草地貼圖：近處切成薄橫條各自對齊透視，跟前後段接得起來（下雪時淡掉，露出底下積雪的白色坡面）
          gNS = nS; const MT = macroTex(); texSide(TEX.grass, (side + 1) >> 1, s1, s2, zA, ta * GRASS_A * (1 - snowFall * snowAmt * 0.85), grassPath, SUB_GRASS, grassVisT(nS));
          const ma = MT ? ta * GMAC.a * (1 - snowAmt) * clamp((pZ[j] - GMAC.near) / GMAC.near, 0, 1) * clamp((GMAC.far - pZ[j]) / 20, 0, 1) : 0;   // 近處不蓋（一眼看不到兩格重複的草地，也省每格現場畫的份量），GMAC.near～兩倍遠慢慢出現；GMAC.far 以外已經淡進霧裡，不蓋（省效能）
          if (ma > 0.01) texSide(MT, (side + 1) >> 1, s1, s2, zA, ma * (isNight ? 0.5 : 1), grassPath, GMAC.sub, grassVisT(nS));   // 大範圍的草色起伏（一片偏暖亮、一片偏深綠），蓋掉草地貼圖每 8 公尺重複一次的規律
          ctx.globalAlpha = fade;
        }
        // 很陡的坡再蓋一層陰影／受光（蓋在貼圖上，從 0.3 開始由 0 慢慢加深，不會突然出現；遠處跟著霧變淡）。緩坡只靠底色，少蓋一層省效能
        ctx.globalAlpha = fade * (1 - fq * 0.8);
        for (k = 1; k < nS - 1; k++) {
          if (texOn) shcBand(k, shcQ(tSh[k]), k > 1 ? shcQ(tSh[k - 1]) : shcQ(tSh[k]));   // 貼圖畫不出來的遠處陡坡：陰影已經併進底色（SHC_BAKE），不另外蓋半透明的一層（每段交界一條橫線）
        }
        ctx.globalAlpha = fade;
        if (isWood && side < 0 && cA < 0.99) {                // 木棧道架在地面上：光從右上來，左邊草地上落一條棧道的影子（山腰步道那幾段是土路，淡掉）
          const u = (WOOD_SH - BANKW) / (DS[2] - DS[1]);
          ctx.globalAlpha = fade * (1 - cA); ctx.fillStyle = 'rgba(34,40,70,0.3)'; quad(tX1[0], tY1[0], lerp(tX1[1], tX1[2], u), lerp(tY1[1], tY1[2], u), lerp(tX2[1], tX2[2], u), lerp(tY2[1], tY2[2], u), tX2[0], tY2[0]);
        }
        if (farA(j, 52, 52) > 0) { gmk(2); bankDetail(i, j, side, fade, fi); gmk(1); }
        // 陡坡上的手繪等高線（斷斷續續、只畫在很陡的地方）
        if (i % 4 === 0 && farA(j, 44, 44) > 0) {
          gmk(2); ctx.strokeStyle = INK; ctx.lineWidth = clamp(s1 * 0.011, 0.4, 1.2); ctx.globalAlpha = fade * 0.16 * farA(j, 44, 44); ctx.beginPath();
          for (k = 1; k < nS - 1; k++) if (Math.abs(tY1[k + 1] - tY1[k]) > 0.35 * s1 && Hh(i, 70 + k) < 0.6) { const mx = (tX1[k] + tX1[k + 1]) / 2, my = (tY1[k] + tY1[k + 1]) / 2; ctx.moveTo(lerp(tX1[k], mx, 0.25), lerp(tY1[k], my, 0.25)); ctx.lineTo(lerp(tX1[k + 1], mx, 0.2), lerp(tY1[k + 1], my, 0.2)); }
          ctx.stroke(); ctx.globalAlpha = fade; gmk(1);
        }
        const dq = fade * fade;   // 最遠那幾段：外緣的霧跟著淡掉（不會一片一片半透明的霧板疊在遠方）
        gmk(0); skirtEdge(tX1[n1], tY1[n1], tX2[n1], tY2[n1], n1, dq * SKIRT.a); gmk(1); skirtIn(n1, dq * SKIRT.a);   // 稜線外緣：往外一段霧（順著帶子方向）、地面那邊最外面幾公尺淡進霧，地面淡進雲海，不是一條硬邊
        ctx.globalAlpha = fade;
      }
      const RT = snowAmt > 0.5 && TEX.snow ? TEX.snow : TEX.road;
      // 步道
      const cw = isWood ? 1.07 : 1, w1 = rw * s1, w2 = rwAt(i + 1) * s2, e1 = w1 * lerp(cw, 1, cA) + 0.6, e2 = w2 * lerp(cw, 1, cA) + 0.6, stp = sAt(i) === 1;   // cw：路面底下多墊出去的那一圈（木棧道是看得到的深色木板邊；其他路面只墊 0.6 像素補反鋸齒的縫，以前墊出 7% 路寬，就是那條筆直的深灰路緣帶）   // 路面底色整條同一色（以前一段深一段淺，像一格一格的磁磚）
      const curbC = isWood && cA < 0.5 ? LUT[13 * FOGN + fi] : LUT[(soilIx(i, 0) + 1) * FOGN + fi];   // 路面底下多墊出去的那一圈：木棧道是深色的木板邊；其他路面是跟土坎同色的土（以前是一條深灰褐的直線路緣帶）
      if (stp) {
        // 階梯底下先墊一層土（比路寬一點）：彎道上每一階兩端跟著路一前一後地斜，階梯兩端和路旁土坎之間不會露出後面的天空、雲海
        ctx.fillStyle = curbC; quad(x1 - e1 * 1.06 - 1.5, yb, x1 + e1 * 1.06 + 1.5, yb, x2 + e2 * 1.06 + 1.5, y2 + SEAM_IN, x2 - e2 * 1.06 - 1.5, y2 + SEAM_IN);
        // 一段路切成好幾階（每階最高 STEP_H），由遠到近畫：上一階的立面 → 這一階的踏面
        // 遠處每階立面只剩幾像素時合併成一階（省效能、不糊成百葉窗）。合併不是一下子跳：中間幾階的高度跟著距離慢慢壓扁（tm 1→0），
        // 壓到 0 時跟「整段一階」長得一模一樣，才換成只畫一階
        const rise = pW[j + 1] - pW[j], nMax = stairN(j), tm = stairTm(j, nMax), n = tm > 0 ? nMax : 1;   // tm：一階立面 3 像素以下開始壓扁、5 像素以上完整
        const ST = snowAmt > 0.5 || TH.trail === 'scree' || TH.trail === 'stairs' || (TEX.riser && RT) ? RT : (TEX.steps || RT);   // 踏面：石階、碎石用路面貼圖；土路的立面已經是橫木貼圖，踏面就用同一條土路（ground_steps 那張本身畫了好幾根橫木，貼在踏面上會變成階梯裡又有階梯）；木棧道沒有路面貼圖才用木頭階梯
        const RS = snowAmt > 0.5 ? null : TEX.riser, ra = RS ? ta * farA(j, RISER_J, 8) : 0;   // 立面貼圖：積雪時不用；RISER_J 段以外立面只剩幾像素，不貼（最後 8 段淡出，省效能）
        // （這一段 f 處的畫面 x 和比例：stepS 直接算，不每階產生新的陣列）
        const sd = farA(j, 70, 10);   // 遠處只剩幾像素的階梯：每塊深淺、陰影這些細節慢慢淡掉、最後不畫（省效能），階梯本身照畫
        const seA = stoneSE() ? fade * farA(j, SE_J, 8) * (1 - snowAmt) : 0;   // 石階嵌進土裡的邊（近處才畫）
        const stPrev = sAt(i - 1) === 1, stNext = sAt(i + 1) === 1, cka = fade * farA(j, CHEEK.j, 8), stk = lerp(0.35, 1, clamp((stairB[clamp(i, 0, N + 1)] - 0.4) / 0.6, 0, 1));   // stk：一段階梯的頭兩段壓暗、影子慢慢加深（2026-11-24 回報土路接階梯的地方路面一下子換顏色，一條硬的接縫）；每一階跟著路轉的傾斜見 dcAt、stairTilt；cka：每階兩側土切面
        // 每條邊右端往下（左端往上）幾像素。接平路的那一頭，傾斜照這條邊在這段的位置 f 慢慢收到 0（平路的邊是水平的，斜了會露縫）：
        // 同一條邊不管從哪一階算都一樣。以前只把接平路的那一條邊設成 0、旁邊那條邊照樣很斜，急彎時那一階的立面扭成交叉的帶子
        const rmp = f => Math.min(1, stPrev ? 1 : 2 * f, stNext ? 1 : 2 * (1 - f));
        const wEnd = cka > 0.01 && seA <= 0.01 && !isWood;   // 木棧道是架在地上的，兩邊沒有土坎可以塞，不墊土   // 木頭（土路、木棧道）階梯：兩端墊土、接觸陰影、前緣橫木切面整段每種一筆畫完（每階各畫一筆太多筆）
        if (wEnd) {
          // 階梯兩端的土（立面、踏面之前先墊）：從踏面邊往裡 STAIR_TUCK、往外兩倍，從每一階踏面一直墊到立面頂（下一階踏面的前緣），
          // 立面和踏面再蓋上去：階梯兩端跟土坎之間不管怎麼斜都不會露出後面的天空或一個亮的小三角形
          ctx.globalAlpha = cka; ctx.fillStyle = LUT[STAIR_PAD * FOGN + fi]; ctx.beginPath();
          for (let q = 0; q < n; q++) {
            const fa = q / n, fb = (q + 1) / n, h0 = pW[j] + rise * fa * tm, h1 = q === n - 1 ? pW[j] + rise : pW[j] + rise * fb * tm;
            const sa = stepS(j, fa), xa = stepX(j, fa, sa), sb = stepS(j, fb), xb = stepX(j, fb, sb), ya = (q === 0 ? yb : HOR - (h0 - camY) * sa), yr = HOR - (h1 - camY) * sb;
            const Ma = STAIR_TUCK * sa, Mb = STAIR_TUCK * sb, wa = rwF(i, fa) * sa, wb = rwF(i, fb) * sb, W4 = wb * RISER_K + Mb;
            const ka = stairTilt(h0, sa, rwF(i, fa), dcAt(j, fa)) * rmp(fa), kr = stairTilt(h1, sb, rwF(i, fb), dcAt(j, fb)) * rmp(fb);
            for (let side = -1; side <= 1; side += 2) {
              ctx.moveTo(xa + side * (wa - Ma), ya + side * ka + 0.7); ctx.lineTo(xa + side * (wa + Ma * 2), ya + side * ka + 0.7); ctx.lineTo(xb + side * (W4 + Mb), yr + side * kr); ctx.lineTo(xb + side * (wb - Mb), yr + side * kr); ctx.closePath();
            }
          }
          ctx.fill(); ctx.globalAlpha = fade;
        }
        for (let q = n - 1; q >= 0; q--) {
          const fa = q / n, fb = (q + 1) / n, h0 = pW[j] + rise * fa * tm, h1 = q === n - 1 ? pW[j] + rise : pW[j] + rise * fb * tm, mid = q < n - 1 ? tm : 1;   // mid：中間那幾階的細節（墨線、壓暗）跟著高度一起淡出
          const sa = stepS(j, fa), xa = stepX(j, fa, sa), sb = stepS(j, fb), xb = stepX(j, fb, sb);
          const ya = (q === 0 ? yb : HOR - (h0 - camY) * sa), yt = HOR - (h0 - camY) * sb, yr = HOR - (h1 - camY) * sb;
          const tk = isWood ? 0 : STAIR_TUCK, Ma = tk * sa, Mb = tk * sb;   // 階梯兩端往外多伸 STAIR_TUCK 公尺（乘這裡的比例，遠近一樣是幾公分），塞進土坎底下：兩端跟土坎之間不會露出一個小三角形的縫
          const wa = rwF(i, fa) * sa, wb = rwF(i, fb) * sb, W4 = wb * RISER_K + Mb;   // 立面比踏面寬（RISER_K 倍、兩端再伸進土坎 Mb）：傾斜也一起乘 W4 / wb（kr4、kt4），立面上下緣才跟踏面的邊在同一條線上（以前兩條線斜率不同，彎道上兩端露出細縫）
          const ka = stairTilt(h0, sa, rwF(i, fa), dcAt(j, fa)) * rmp(fa), kt = stairTilt(h0, sb, rwF(i, fb), dcAt(j, fb)) * rmp(fb), kr = stairTilt(h1, sb, rwF(i, fb), dcAt(j, fb)) * rmp(fb);
          const rk = W4 / Math.max(1e-3, wb), kr4 = kr * rk, kt4 = kt * rk;
          if (seA > 0.01) { const o = q * SEQ_N; SEQ[o] = xa; SEQ[o + 1] = ya; SEQ[o + 2] = wa; SEQ[o + 3] = sa; SEQ[o + 4] = xb; SEQ[o + 5] = yt; SEQ[o + 6] = yr; SEQ[o + 7] = wb; SEQ[o + 8] = sb; SEQ[o + 9] = ka; SEQ[o + 10] = kt; SEQ[o + 11] = kr; }
          ctx.globalAlpha = fade;
          // 立面（往上的那一階的正面）：比踏面暗，上緣一條受光的邊。往下走的階梯立面背對鏡頭（上緣反而比下緣低），看不到就不畫
          const rv = Math.min((yt - kt4) - (yr - kr4), (yt + kt4) - (yr + kr4)), riser = rv > 0;
          if (riser) {
          ctx.fillStyle = LUT[16 * FOGN + fi]; quadE(xb, yr, W4, kr4, xb, yt + 0.7, W4, kt4);
          const rA = ra * mid * clamp((yt - yr - 1.5) / 2, 0, 1);   // 立面矮到兩三像素時慢慢淡掉
          if (rA > 0.03) { riserFill(RS, xb - W4, yr, sb, i * 8 + (q + 1) % n, rA); quadE(xb, yr, W4, kr4, xb, yt + 0.7, W4, kt4); ctx.globalAlpha = fade; }   // 立面貼圖（石塊或橫木），下面照舊壓暗、加唇下陰影
          if (sd > 0) {
            const yh = yt - (yt - yr) * 0.35, kh = lerp(kt4, kr4, 0.35);
            ctx.globalAlpha = fade * sd * (1 - fq); ctx.fillStyle = 'rgba(30,22,30,0.22)'; quadE(xb, yh, W4, kh, xb, yt + 0.7, W4, kt4);
            ctx.globalAlpha = fade; woodTint(i * 8 + (q + 1) % n, 0, xb - W4, yr - kr4, xb + W4, yr + kr4, xb + W4, yt + kt4, xb - W4, yt - kt4, sd);
            // 上一階踏面的前緣（唇）下面一條深色陰影：光從上面來，唇擋住立面最上面那一截
            const lh = Math.max(0.8, (yt - yr) * 0.24);
            ctx.globalAlpha = fade * sd * mid * (1 - fq); ctx.fillStyle = 'rgba(24,16,20,0.5)'; quadE(xb, yr, W4, kr4, xb, yr + lh, W4, kr4);
          }   // 每根橫木深淺不一（最上面那根不管分幾階都是同一個顏色）
          ctx.globalAlpha = fade * RISER_DK * stk * (1 - fq); ctx.fillStyle = '#2a1e22'; quadE(xb, yr, W4, kr4, xb, yt + 0.7, W4, kt4);   // 立面整面比踏面暗（面對鏡頭、背著光）；遠處跟著霧變淡（以前沒有：遠處霧裡的階梯剩一排深色的短線浮在霧上）
          }
          // 兩側土切面：階梯是挖進坡裡的，每一階兩端露出一小塊三角形的土（上一階的高度往下到這一階的踏面），從背後看得出一階一階的厚度
          // 再往外伸出一小截立面的端頭（橫木、石塊埋進土坎裡），石階另外畫石頭側面（stoneEdges）
          if (riser && cka > 0.01 && yt - yr > 1) for (let side = -1; side <= 1; side += 2) {
            const xe = xb + side * W4, yB = yt + side * kt4 + 0.7, yC = yr + side * kr4, xo = xe + side * CHEEK.out * sb;
            // 土切面：從伸出去的踏面近端角到立面端頭（伸進土坎的那一截）整塊蓋滿，用背光的深褐土色（以前用受光那邊的淺土色，跟土坎之間像一個亮的小三角形）
            if (seA > 0.01) { ctx.globalAlpha = cka; ctx.fillStyle = LUT[(21 + (side < 0 ? 2 : 0)) * FOGN + fi]; quad(xa + side * wa, ya + side * ka, xe, yB, xe, yC, xe, yC); continue; }   // 石階：三角形的土切面（木頭階梯的已經在前面墊的土裡）
            ctx.globalAlpha = cka;
            ctx.fillStyle = LUT[16 * FOGN + fi]; quad(xe, yC, xo, lerp(yC, yB, 0.3), xo - side * CHEEK.out * 0.3 * sb, yB, xe, yB);
            ctx.globalAlpha = cka * RISER_DK * (1 - fq); ctx.fillStyle = '#2a1e22'; quad(xe, yC, xo, lerp(yC, yB, 0.3), xo - side * CHEEK.out * 0.3 * sb, yB, xe, yB);
          }
          ctx.globalAlpha = fade;
          // 踏面：比眼睛高的階梯從下面看過去，踏面朝著另一邊（近的那條邊反而比遠的那條邊高），看不到就不畫
          // （不然一片倒過來的踏面蓋在立面上，扭成一條帶子）
          // 一頭看得到、一頭看不到（急彎接平路那一階：近的那條邊和遠的那條邊傾斜差得比踏面還高，兩條邊在中間交叉）：只畫看得到的那一截（從交叉的地方切開）。
          // 以前整階不畫，看得到的那一截露出底下墊的土，像一條楔形的縫（2026-11-24 轉彎巡檢 玉山 3905 公尺等）
          const dL = (ya - ka) - (yt - kt), dR = (ya + ka) - (yt + kt);
          if (dL > 0 || dR > 0) {
            const sx = dL > 0 && dR > 0 ? 0 : (dL + dR) / (dL - dR), lo = dL > 0 ? -1 : sx, hi = dR > 0 ? 1 : sx, tc = (lo + hi) * 0.5, th = (hi - lo) * 0.5;   // 看得到的那一截在路寬上的範圍（-1 左緣～1 右緣）
            const tXA = xa + tc * wa, tYA = ya + tc * ka, tWA = wa * th, tKA = ka * th, tXB = xb + tc * wb, tYT = yt + tc * kt, tWB = wb * th, tKT = kt * th;
            ctx.fillStyle = curbC; quadE(tXA, tYA, tWA * cw + 0.6 + Ma * 0.5, tKA, tXB, tYT, tWB * cw + 0.6 + Mb * 0.5, tKT);   // 踏面底下墊的土也往外多伸一點（兩端塞進土坎底下）
            ctx.fillStyle = LUT[7 * FOGN + fi]; quadE(tXA, tYA, tWA, tKA, tXB, tYT, tWB, tKT);
            if (AUD.geo && fade > 0.5) AUD.geo.push({ t:1, i, q, xa:tXA, ya:tYA, wa:tWA, ka:tKA, xb:tXB, yt:tYT, wb:tWB, kt:tKT, riser:false }, { t:2, i, q, xb, yt, yr, kr4, kt4, W4, riser });   // 測試用：這一階的踏面（只畫看得到的那一截時是那一截）、立面（tools/turnaudit.js 檢查階梯有沒有扭轉、倒過來）
            const TT = TEX.moss && ST === TEX.road && Hh(i * 8 + q, 190) < 0.45 ? TEX.moss : ST;   // 森林石階：有的階踏面換成苔蘚石塊
            if (TT && ta > 0.03) { texRun(TT, ROAD_UC + tc * rwF(i, (fa + fb) * 0.5), tXA, (q === 0 ? y1 : ya) + tc * ka, sa, tXB, tYT, sb, zA + (F / sa - F / s1), ta, roadPath(tXA, (q === 0 ? y1 : ya) + tc * ka, sa, tXB, tYT, sb, rwF(i, fa) * th, rwF(i, fb) * th, tKA, tKT)); ctx.globalAlpha = fade; }   // 踏面貼圖（跟路面一樣連續對齊）
            if (sd > 0) {
              if (q) woodTint(i * 8, 1, tXA - tWA, tYA - tKA, tXA + tWA, tYA + tKA, tXB + tWB, tYT + tKT, tXB - tWB, tYT - tKT, (1 - tm) * sd);   // 每階踏面深淺不一：剛分出來的那幾階先跟第一階同色，再慢慢換成自己的顏色
              woodTint(i * 8 + q, 1, tXA - tWA, tYA - tKA, tXA + tWA, tYA + tKA, tXB + tWB, tYT + tKT, tXB - tWB, tYT - tKT, (q ? tm : 1) * sd);
              // 上一階的影子落在這一階踏面靠裡面那一截（光從前上方來，立面擋住），橫木也才像嵌在地上而不是浮在上面
              const ye = tYT + (tYA - tYT) * STEP_SH.len, ke = lerp(tKT, tKA, STEP_SH.len), xe = lerp(tXB, tXA, STEP_SH.len), we = lerp(tWB, tWA, STEP_SH.len);
              ctx.globalAlpha = fade * mid * sd * stk; ctx.fillStyle = STEP_SH.col; quadE(tXB, tYT, tWB, tKT, xe, ye, we, ke);
            }
            if (RSH) { const rw2 = rwF(i, (fa + fb) * 0.5); RSH.m = rw2 * 2; texAff(RSH, rw2 * (1 + tc), tXA, tYA, sa, tXB, tYT, sb, 0, 1, fade, 0); quadE(tXA, tYA, tWA, tKA, tXB, tYT, tWB, tKT); }   // 踏面橫向明暗（右邊土坎的影子），跟路面同一條柔和漸層
          } else {
            // 整片踏面都在眼睛上面（遠處爬上稜線的階梯、從下面往上看）：看到的是整塊階梯朝向鏡頭的那一面，跟立面同色，把上一階立面的上緣和這一階立面的下緣接起來。
            // 以前什麼都不畫：路橫著走的時候一根根立面左右錯開，中間露出後面的地面、天空，遠遠看是一排虛線
            const wa4 = wa * RISER_K + Ma, ka4 = ka * wa4 / Math.max(1e-3, wa);   // 跟立面一樣寬（RISER_K、兩端伸進土坎 Ma），傾斜一起乘：以前用踏面寬，路橫著走時兩側一階凸一階凹，像梳子（2026-11-24 太平山 893 公尺）
            ctx.fillStyle = LUT[16 * FOGN + fi]; quadE(xa, ya, wa4, ka4, xb, yt, W4, kt4);
            ctx.globalAlpha = fade * RISER_DK * stk * (1 - fq); ctx.fillStyle = '#2a1e22'; quadE(xa, ya, wa4, ka4, xb, yt, W4, kt4); ctx.globalAlpha = fade;
            if (AUD.geo && fade > 0.5) { AUD.geo.push({ t:3, i, q, xa, ya, wa:wa4, ka:ka4, xb, yt, wb:W4, kt:kt4 }); AUD.geo.push({ t:2, i, q, xb, yt, yr, kr4, kt4, W4, riser }); }   // 測試用：看不到踏面的那一階（立面、接起來的那一面）
          }
          const a = farA(j, 52, 52);
          if (a > 0) {
            const nh = Math.max(1, sa * NOSE.h);
            if (woodSE()) { if (q === 0 || tm > 0.5) { const o = NQ.n++ * NQ_V, A = NQ.a; A[o] = xa; A[o + 1] = ya; A[o + 2] = wa; A[o + 3] = ka; A[o + 4] = sa; A[o + 5] = wa + Ma * 1.6; A[o + 6] = xb; A[o + 7] = yt; A[o + 8] = wb; A[o + 9] = kt; A[o + 10] = wb + Mb * 1.6; } }   // 木頭階梯的前緣、兩端接觸陰影：記下來，整段一起畫（見迴圈後）
            else { ctx.globalAlpha = fade * a * NOSE.a * (q ? tm : 1); ctx.fillStyle = NOSE.col; quadE(xa, ya - nh, wa, ka, xa, ya, wa, ka); }   // 石階：踏面前緣受光（一條亮的邊，階梯才讀得出一階一階）
            ctx.globalAlpha = fade * a * mid * (woodSE() ? NOSE_W.ink : 1); ctx.strokeStyle = INK; ctx.lineWidth = clamp(sb * 0.02, 0.5, 2.2);
            if (riser) { ctx.beginPath(); ctx.moveTo(xb - W4, yr - kr4); ctx.lineTo(xb + W4, yr + kr4); ctx.moveTo(xb - W4, yt - kt4); ctx.lineTo(xb + W4, yt + kt4); ctx.stroke(); } ctx.globalAlpha = fade;
          }
        }
        if (NQ.n) {   // 木頭階梯：前緣一條橫木的深褐切面（上緣一絲暖光）、底下一條接觸陰影，兩端貼著土坎一條深褐的接觸陰影（土坎咬進階梯）；整段每種一筆
          const A = NQ.a, na = fade * farA(j, 52, 52);
          for (let pass = 0; pass < 4; pass++) {
            ctx.beginPath();
            for (let r = 0; r < NQ.n; r++) {
              const o = r * NQ_V, xa = A[o], ya = A[o + 1], wa = A[o + 2], ka = A[o + 3], wh = Math.max(1, A[o + 4] * NOSE_W.h), sh2 = Math.max(1, A[o + 4] * NOSE_W.sh);
              if (pass === 0) { ctx.moveTo(xa - wa, ya - wh - ka); ctx.lineTo(xa + wa, ya - wh + ka); ctx.lineTo(xa + wa, ya + ka); ctx.lineTo(xa - wa, ya - ka); ctx.closePath(); }
              else if (pass === 1) { ctx.moveTo(xa - wa, ya - wh - ka); ctx.lineTo(xa + wa, ya - wh + ka); ctx.lineTo(xa + wa, ya - wh * 0.7 + ka); ctx.lineTo(xa - wa, ya - wh * 0.7 - ka); ctx.closePath(); }
              else if (pass === 2) { ctx.moveTo(xa - wa, ya - ka); ctx.lineTo(xa + wa, ya + ka); ctx.lineTo(xa + wa, ya + sh2 + ka); ctx.lineTo(xa - wa, ya + sh2 - ka); ctx.closePath(); }
              else for (let side = -1; side <= 1; side += 2) {   // 這一階踏面兩端（近端到遠端）往外一條
                const xb = A[o + 6], yt = A[o + 7], wb = A[o + 8], kt = A[o + 9];
                ctx.moveTo(xa + side * wa, ya + side * ka); ctx.lineTo(xa + side * A[o + 5], ya + side * ka); ctx.lineTo(xb + side * A[o + 10], yt + side * kt); ctx.lineTo(xb + side * wb, yt + side * kt); ctx.closePath();
              }
            }
            ctx.globalAlpha = pass === 3 ? cka * STEP_END.a : pass === 0 ? na * NOSE_W.a : na; ctx.fillStyle = pass === 0 ? NOSE_W.col : pass === 1 ? NOSE_W.lit : pass === 2 ? NOSE_W.shCol : STEP_END.col; ctx.fill();
          }
          NQ.n = 0; ctx.globalAlpha = fade;
        }
        if (seA > 0.01) { SEG_G[0] = x1; SEG_G[1] = y1; SEG_G[2] = s1; SEG_G[3] = x2; SEG_G[4] = y2; SEG_G[5] = s2; SEG_G[6] = zA; stoneEdges(i, j, n, fi, seA, seA * farA(j, SE_ROCK_J, 4), SEG_G, ta * seA / fade, fq); }   // 每一階左右兩端嵌進土裡（土邊、接觸陰影、石頭側面），所有階一起畫
      } else {
        if (TEX.water && ta > 0.03) { const wN = sfOf(i, 'water'), wF = sfOf(i + 1, 'water'), wy1 = y1 + SURF_WATER.y * s1, wy2 = y2 + SURF_WATER.y * s2; if (wN > 0.01 || wF > 0.01) { texRunAB(TEX.water, 0, x1, wy1, s1, x2, wy2, s2, zA, ta * wN, ta * wF, roadPath(x1, wy1, s1, x2, wy2, s2, SURF_WATER.w, SURF_WATER.w)); ctx.globalAlpha = fade; } }   // 小溪：橋下往兩邊鋪一片水（比路面低一點）
        ctx.fillStyle = curbC; quad(x1 - e1, yb, x1 + e1, yb, x2 + e2, y2 + SEAM_IN, x2 - e2, y2 + SEAM_IN);   // 遠端同樣往內縮 1 像素（不蓋到後面那段的路面貼圖）
        ctx.fillStyle = LUT[7 * FOGN + fi]; quad(x1 - w1, yb, x1 + w1, yb, x2 + w2, y2 + SEAM_IN, x2 - w2, y2 + SEAM_IN);
        if (AUD.geo && fade > 0.5) AUD.geo.push({ t:0, i, x1, y1:yb, w1, x2, y2:y2 + 1, w2 });   // 測試用：這一段的路面（tools/turnaudit.js 檢查路面接縫、破洞）
        if (cA > 0.01) { ctx.globalAlpha = fade * cA; ctx.fillStyle = LUT[CT.lut[cV] * FOGN + fi]; quad(x1 - w1, yb, x1 + w1, yb, x2 + w2, y2 + SEAM_IN, x2 - w2, y2 + SEAM_IN); ctx.globalAlpha = fade; }   // 山腰步道的路面底色（頭尾慢慢蓋上去）
        if (RT && ta > 0.03 && cA < 0.99) { texRunAB(RT, ROAD_UC, x1, y1, s1, x2, y2, s2, zA, ta * (1 - cN), ta * (1 - cF), roadPath(x1, y1, s1, x2, y2, s2, rw, rwAt(i + 1))); ctx.globalAlpha = fade; }
        if (cA > 0.01 && TEX.ct && ta > 0.03) { texRunAB(TEX.ct.road[ctKind(cN >= cF ? i : i + 1)] || TEX.ct.road[0], ROAD_UC, x1, y1, s1, x2, y2, s2, zA, ta * cN, ta * cF, roadPath(x1, y1, s1, x2, y2, s2, rw, rwAt(i + 1))); ctx.globalAlpha = fade; }   // 落葉土路／碎石路貼圖：近端、遠端各自多濃，一段之內慢慢換（不會一段一段跳）
        if (TEX.sf && ta > 0.03) { const sN = sfAt(i), sF = sfAt(i + 1), ST = sN > 0.01 || sF > 0.01 ? TEX.sf[sfK[sfQ(sN >= sF ? i : i + 1)] - 1] : null; if (ST) { texRunAB(ST, ROAD_UC, x1, y1, s1, x2, y2, s2, zA, ta * sN, ta * sF, roadPath(x1, y1, s1, x2, y2, s2, rw, rwAt(i + 1))); ctx.globalAlpha = fade; } }   // 特殊路面（棧橋、橋、石瀑、吊橋）蓋在原本的路面上
        const rmA = ta * VARY.road * GMAC.a * (1 - snowAmt) * farA(j, VARY.roadJ, 10), RMT = rmA > 0.01 ? macroTex() : null;
        if (RMT) { texRun(RMT, ROAD_UC, x1, y1, s1, x2, y2, s2, zA, rmA * (isNight ? 0.5 : 1), roadPath(x1, y1, s1, x2, y2, s2, rw, rwAt(i + 1)), GMAC.sub); ctx.globalAlpha = fade; }   // 路面也蓋大範圍的明暗、色調起伏（跟草地同一張 macroTex，比較淡）：重複的路面每幾公尺看起來不一樣
        const wA = isWood ? farA(j, 60, 10) * (1 - cA) * (1 - Math.max(sfAt(i), sfAt(i + 1))) : 0;
        if (wA > 0) for (k = 0; k < PLANKS; k++) {   // 木棧道：每片木板深淺不一，近處再加幾條木紋（遠處淡入）
          proj(j, k / PLANKS, false); const xa = gx, ya = k ? gy : yb, wa = rw * gs;
          proj(j, (k + 1) / PLANKS, false);
          woodTint(i * PLANKS + k, 2, xa - wa, ya, xa + wa, ya, gx + rw * gs, gy, gx - rw * gs, gy, wA);
          const ga = farA(j, 14, 4);
          if (ga > 0) {
            ctx.globalAlpha = fade * ga; ctx.strokeStyle = 'rgba(70,44,28,0.16)'; ctx.lineWidth = 1; ctx.beginPath();
            for (let q = 0; q < 3; q++) { const u = Hh(i * PLANKS + k, 170 + q) * 1.3 - 0.9, v = 0.25 + 0.5 * Hh(i * PLANKS + k, 173 + q), y = lerp(ya, gy, v), x = lerp(xa, gx, v) + u * lerp(wa, rw * gs, v), L = (0.25 + 0.3 * Hh(i, 176 + q)) * gs; ctx.moveTo(x, y); ctx.lineTo(x + L, y); }
            ctx.stroke(); ctx.globalAlpha = fade;
          }
        }
        const sha = farA(j, 40, 8);   // 路面橫向明暗：40 段以外路窄到看不出來，慢慢淡掉（省效能）
        if (sha > 0 && RSH) {
          // 路面立體感：右邊土坎擋住右上來的光投下影子，左邊貼著土坎暗一點，中間微微受光。用一條橫向漸層（邊緣柔和），以前三塊硬邊色塊會在路上畫出直條紋
          rshAff((rw + rwAt(i + 1)) * 0.5, x1, y1, s1, x2, y2, s2, zA, zA + SEG, fade * sha); quad(x1 - w1, yb, x1 + w1, yb, x2 + w2, y2, x2 - w2, y2);
          ctx.globalAlpha = fade;
        }
        const ia = isWood ? farA(j, 48, 48) * (1 - cA) : 0;
        if (ia > 0 && Hh(i, 50) < 0.62) {             // 斷斷續續的手繪墨線路緣（只剩木棧道：木板邊本來就是一條直線；其他路面的路緣是土和草，不描線）
          ctx.globalAlpha = fade * 0.55 * ia; ctx.strokeStyle = INK; ctx.lineWidth = clamp(s1 * 0.02, 0.5, 2);
          ctx.beginPath(); ctx.moveTo(x1 - w1, y1); ctx.lineTo(x2 - w2, y2); ctx.moveTo(x1 + w1, y1); ctx.lineTo(x2 + w2, y2); ctx.stroke(); ctx.globalAlpha = fade;
        }
      }
      const soK = softOn() ? 1 : cA, soA = soK > 0 ? fade * farA(j, SOFT_J, SOFT_FADE) * (1 - endK(i)) * soK : 0;   // 路緣融進草地（土邊、草唇、接觸陰影、小石子）；階梯段只畫草唇（土邊、石子由每一階自己畫）
      if (soA > 0.01) softEdge(i, j, x1, y1, yb, s1, x2, y2, s2, w1, w2, fi, soA, ta * soA / fade * (1 - snowFall * snowAmt * 0.85), zA, stp);
      if (stp && stoneSE()) { gmk(2); stoneRocks(i, j, stairTm(j, stairN(j)) > 0 ? stairN(j) : 1, fq, fade * farA(j, SE_ROCK_J, 4) * (1 - snowAmt)); ctx.globalAlpha = fade; gmk(1); }
      const ek = endK(i);
      if (ek > 0) {   // 山頂過後：路慢慢長滿草，融進山頂的草地（蓋一層跟兩旁一樣的草地底色和貼圖），不會一路通到天邊
        ctx.globalAlpha = fade * ek; ctx.fillStyle = grs(fi, 0); quad(x1 - e1, yb, x1 + e1, yb, x2 + e2, y2 + SEAM_IN, x2 - e2, y2 + SEAM_IN);
        if (TEX.grass && ta > 0.03) texRun(TEX.grass, 0, x1, y1, s1, x2, y2, s2, zA, ta * ek * GRASS_A * (1 - snowFall * snowAmt * 0.85), roadPath(x1, y1, s1, x2, y2, s2, rw, rwAt(i + 1)), SUB_GRASS);
        ctx.globalAlpha = fade;
      }
      const dA = fade * farA(j, 34, 8) * (1 - ek);   // 路面小細節（石子、落葉、水窪、木板縫）：遠處慢慢淡入；山頂過後跟著路一起淡掉
      if (dA > 0.01) {
        gmk(2); ctx.globalAlpha = dA;
        if (isWood && cA < 0.5 && !(stp && TEX.steps)) {          // 木棧道的木板縫（陡的那段換成木頭階梯貼圖時不畫；山腰步道那幾段淡掉）：上緣一條暗縫、下緣一條受光的板邊
          const lw = clamp(s1 * 0.02, 0.6, 2.2); ctx.globalAlpha = dA * (1 - 2 * cA);
          ctx.strokeStyle = 'rgba(52,34,24,0.55)'; ctx.lineWidth = lw; ctx.beginPath();
          for (k = 1; k <= PLANKS; k++) { proj(j, k / PLANKS, stp); ctx.moveTo(gx - rw * gs, gy); ctx.lineTo(gx + rw * gs, gy); }
          ctx.stroke();
          ctx.strokeStyle = 'rgba(255,236,196,0.35)'; ctx.lineWidth = lw * 0.6; ctx.beginPath();
          for (k = 1; k <= PLANKS; k++) { proj(j, k / PLANKS, stp); ctx.moveTo(gx - rw * gs, gy + lw); ctx.lineTo(gx + rw * gs, gy + lw); }
          ctx.stroke();
        } else if (!TEX.road && !isWood) for (k = 0; k < nPeb; k++) {            // 程式畫的小石子：只在路面貼圖還沒載好時畫。貼圖本身已經畫了石子；程式畫的是淺色橢圓加黑框，白天混在淺色路面裡看不出來，夜晚路面變暗後變成一顆顆黑框白點（2026-11-25 合歡北峰、11-26 夜晚道路回報「很多黑點」）
          if (Hh(i, 60 + k * 4) > 0.7) continue;
          proj(j, Hh(i, 61 + k * 4), stp);
          const pr = (0.035 + 0.05 * Hh(i, 62 + k * 4)) * gs;
          stone(gx + (Hh(i, 63 + k * 4) - 0.5) * 1.7 * rw * gs, gy, pr, fi);
        }
        if (TH.trail === 'dirt' && !stp && Hh(i, 80) < 0.14) { root(i, j, fade); ctx.globalAlpha = dA; }
        if (snowAmt < 0.5) edgeLeaves(i, j, stp, stp ? stairN(j) : 0);
        if (isRain && Hh(i, 40) < WET.puddle) {        // 雨天水窪：一片深色的濕地、上面映著天空的亮光，偶爾閃一下
          proj(j, 0.5, stp); const pr = (0.3 + 0.25 * Hh(i, 42)) * gs, fl = 0.5 * Math.min(1, CAMH / pZ[j]), px = gx + (Hh(i, 41) - 0.5) * rw * gs;
          ctx.fillStyle = 'rgba(36,40,48,0.28)'; ctx.beginPath(); ctx.ellipse(px, gy, pr, pr * fl, 0, 0, TAU); ctx.fill();
          ctx.fillStyle = 'rgba(225,238,255,0.32)'; ctx.beginPath(); ctx.ellipse(px + pr * 0.12, gy - pr * fl * 0.15, pr * 0.72, pr * fl * 0.55, 0, 0, TAU); ctx.fill();
          const gl = Math.sin(curT * 2.3 + Hh(i, 43) * TAU); if (gl > 0.6 && pr > 3) { ctx.globalAlpha = dA * (gl - 0.6) * 2; ctx.drawImage(GLOW, px + pr * 0.3 - pr * 0.25, gy - pr * fl * 0.3 - pr * 0.25, pr * 0.5, pr * 0.5); ctx.globalAlpha = dA; }
        }
        ctx.globalAlpha = fade; gmk(1);
      }
      if (farA(j, turfJ(), 8) > 0 && TURF.length && snowAmt < 0.9) { gmk(2); drawTurf(i, j, y1, y2, s1, fq, fade, DS, dW1, Math.min(ctGw(gw1, i, -cU), rw + lerp(30, 7, wallAt(i)))); gmk(1); } if (lightA > 0.01) groundLight(i, j, t, fq, fade * lightA);   // 森林步道外側被植物牆擋住，草叢只蓋到路邊幾公尺（省效能）   // 畫在路面之後：路邊第一排草會垂到土坎上
    }
    gmk(1); castFlush(j); gmk(3);   // 這段地面畫完：落在這段（和更遠幾段）的投影畫上去，再畫這段的植物、道具
    if (lod) lodRestore(j);   // 植物、道具照原本這一段的位置畫
    // 路旁植物：每段 4 個固定亂數位置（由遠到近）；森林步道的樹離路比較近、比較密，兩邊像一道樹牆
    const wl = wallAt(i), treeP = al ? lerp(0.5, 0.06, clamp(z0 / total, 0, 1)) : lerp(treeBase, 0.8, wl), spread = 26 * (1 - 0.6 * wl);
    for (k = 0; k < 4; k++) {
      const pa = (k === 3 ? farA(j, 60, 8) : 1) * (k === 1 || k === 2 ? 1 - qs.plant * (1 - farA(j, QUAL.plantJ, 12)) : 1);   // 第 4 個位置的矮灌木只畫到 60 段，最後 8 段慢慢淡入
      if (pa <= 0) continue;
      if (Hh(i, k * 8 + 1) > (k === 3 ? 0.75 : 0.62)) continue;
      const side = Hh(i, k * 8 + 2) < 0.5 ? -1 : 1, u = Hh(i, k * 8 + 3), f = (3 - k + Hh(i, k * 8 + 4)) / 4;
      if (cleared(i, side)) continue;
      let xo, arr;
      if (k === 3) { xo = rw + 0.3 + u * 2.2; arr = pick(smallTab, Hh(i, k * 8 + 6)); }
      else { xo = rw + 0.5 + u * u * spread; arr = (xo > rw + 2.8 - wl && Hh(i, k * 8 + 5) < treeP && ftOk(i)) ? treePick(i, Hh(i, k * 8 + 6)) : pick(smallTab, Hh(i, k * 8 + 6)); }
      if (side === -cU && xo > rw + CT.rim + 0.3 && Hh(i, k * 8 + 9) < cA) continue;   // 山腰步道陡降那一邊：只留路緣的矮植物，山谷看得開
      const ea = clamp((ctGw(gwAt(pZ[j]), i, side) - 0.6 - xo) / 1.5, 0, 1);   // 稜線越遠越窄：快超出稜線邊的植物跟著稜線寬度慢慢淡入（山腰步道陡降那一邊更窄），不是寬度一到就冒出來
      if (ea <= 0) continue;
      if (snowTrees && (arr.snowS || arr === SPR.conifer || arr.snowy)) arr = arr.snowS || SPR.coniferS;
      const sp = arr[treeVar(arr, i, Hh(i, k * 8 + 7))];
      if (!heroDone && !benchO && j === jhG && f <= fhG) { drawHero(s, t); heroDone = true; ctx.globalAlpha = fade; }
      proj(j, f, false);
      plantAt(sp, i, side, xo, 0.8 + 0.45 * Hh(i, k * 8 + 8), fq, farA(j, 64, 8), fade * pa * ea);   // 種在真正的地面高度；影子 64 段以外不畫（慢慢淡掉）
    }
    // 植物牆：貼著路邊 0.3～4 公尺擠滿蕨類、灌木、箭竹（越包越密），森林步道再夾幾棵貼著路的樹幹，像走在綠色隧道裡
    const hA = fade * farA(j, HEDGE_J - qs.plant * QUAL.hedgeCut, 8);   // 植物牆畫到 HEDGE_J 段，最後 8 段慢慢淡入；靠近鏡頭的不再特別砍掉，讓它自己滑出畫面
    if (hA > 0.005) for (k = HEDGE_N - 1; k >= 0; k--) {
      const h0 = 200 + k * 9;
      if (Hh(i, h0) > wl * HEDGE_P) continue;
      const side = Hh(i, h0 + 1) < 0.5 ? -1 : 1, u = Hh(i, h0 + 2), f = (k + Hh(i, h0 + 3)) / HEDGE_N;
      if (cleared(i, side)) continue;
      const tree = !al && u > 0.5 && Hh(i, h0 + 4) < 0.45 * wl && ftOk(i);   // 是樹還是灌木只看這個位置本身，不看它離登山客幾段（以前走近時樹會突然換成蕨類）
      const xo = tree ? rw + 1.1 + u * 2.6 : rw + 0.35 + u * u * 3.6, arr = tree ? treePick(i, Hh(i, h0 + 5)) : pick(hedgeTab, Hh(i, h0 + 5));
      if (side === -cU && Hh(i, h0 + 8) < cA) continue;   // 山腰步道陡降那一邊沒有植物牆（路緣有一排高草）
      if (flC && (flC[i] & (side < 0 ? 1 : 2)) && (!tree || xo < rw + 2.2) && flShow()) continue;   // 這裡（或前面幾段）有一叢花草：同一邊的植物牆和貼著路的樹讓開
      const sp = arr[tree ? treeVar(arr, i, Hh(i, h0 + 6)) : (Hh(i, h0 + 6) * arr.length) | 0], sc = tree ? 0.85 + 0.4 * Hh(i, h0 + 7) : (al ? 0.85 : 1.05) + 0.6 * Hh(i, h0 + 7);
      const front = j < jhG || (j === jhG && f <= fhG);
      if (!heroDone && !benchO && front) { drawHero(s, t); heroDone = true; ctx.globalAlpha = fade; }
      proj(j, f, false);
      // 伸進路面的植物走到登山客旁邊時慢慢變透明（從他身後 1 公尺到身前 0.2 公尺），才不會擋到人；以前是一走到他前面就整株消失

      plantAt(sp, i, side, xo, sc, fq, farA(j, 50, 8), hA, true);
    }
    const fk = flK ? flK[i] : 0, flS = fk && SPR['fl_' + SX.FLORA[fk - 1].k];   // 路旁的花草：一叢在路的同一邊，貼著路緣
    if (flS && hA > 0.005 && flShow()) { const fs = flSide(i);
      for (k = FLC.n - 1; k >= 0; k--) { const h0 = 1400 + k * 7, side = Hh(i, h0) < 0.8 ? fs : -fs, f = (k + Hh(i, h0 + 1)) / FLC.n;
        if (cleared(i, side) || (side === -cU && Hh(i, h0 + 2) < cA)) continue;
        if (!heroDone && !benchO && (j < jhG || (j === jhG && f <= fhG))) { drawHero(s, t); heroDone = true; ctx.globalAlpha = fade; }
        proj(j, f, false);
        plantAt(flS[(Hh(i, h0 + 3) * flS.length) | 0], i, side, rw + FLC.near + Hh(i, h0 + 4) * FLC.spread, (0.8 + 0.4 * Hh(i, h0 + 5)) * (FLC.big || 1), fq, farA(j, 50, 8), hA, true); } }
    const tn = tnAt(i);   // 箭竹隧道：兩邊貼著路緣一叢叢高箭竹（比人高），頭尾慢慢變密
    if (tn > 0.02 && SPR.bambooT && hA > 0.005) for (k = TUNNEL.n * 2 - 1; k >= 0; k--) {
      const h0 = 1200 + k * 7, side = k & 1 ? 1 : -1, f = ((k >> 1) + Hh(i, h0)) / TUNNEL.n;
      if (cleared(i, side) || Hh(i, h0 + 1) > tn) continue;
      if (!heroDone && !benchO && (j < jhG || (j === jhG && f <= fhG))) { drawHero(s, t); heroDone = true; ctx.globalAlpha = fade; }
      proj(j, f, false);
      plantAt(SPR.bambooT[0], i, side, rw + lerp(TUNNEL.d[0], TUNNEL.d[1], Hh(i, h0 + 2)), lerp(TUNNEL.sc[0], TUNNEL.sc[1], Hh(i, h0 + 3)), fq, farA(j, 50, 8), hA, true);
    }
    // 碎石路上坡的石壁：rock_wall_slope 照原圖比例切成一塊塊（ctRockSpr），面向鏡頭沿著路排（每段 CT.rockP 塊、前後交疊），高度＝那裡石壁的高度、寬度照圖的比例：
    // 石塊、草叢不會被拉長（2026-11-24 回報：以前整張圖貼在沿路斜著看的切面上，被透視壓成一條條直條）。底下的切面只剩灰白底色，接縫看不出來
    const rkA = cV && cU && cA > 0.05 && TEX.ct && TEX.ct.rock ? fade * cA * farA(j, CT.rockJ, 8) : 0;
    if (rkA > 0.01) for (k = CT.rockP - 1; k >= 0; k--) {
      const h0 = 990 + k * 6, side = cU, f = (k + 0.2 + 0.6 * Hh(i, h0)) / CT.rockP, arr = TEX.ct.rock, sp = arr[(Hh(i, h0 + 1) * arr.length) | 0];
      if (!heroDone && !benchO && (j < jhG || (j === jhG && f <= fhG))) { drawHero(s, t); heroDone = true; ctx.globalAlpha = fade; }
      proj(j, f, false);
      ctRock(sp, i, j, f, side, fq, rkA);
    }
    // 山腰步道陡降那一邊：路緣外開始往下掉的地方一叢一叢高草、矮灌木（每段 CT.tallP 叢，大小、前後不一，根部往外一點、垂過陡降的邊）
    const tlA = cA > 0.05 && cU && TEX.ct && TEX.ct.tall ? fade * cA * farA(j, CT.tallJ, 8) : 0;
    if (tlA > 0.01) for (k = CT.tallP - 1; k >= 0; k--) {
      const h0 = 980 + k * 6, side = -cU, f = (k + 0.15 + 0.7 * Hh(i, h0)) / CT.tallP, arr = TEX.ct.tall, sp = arr[(Hh(i, h0 + 1) * arr.length) | 0], sc = 0.75 + 0.55 * Hh(i, h0 + 2);
      if (!heroDone && !benchO && (j < jhG || (j === jhG && f <= fhG))) { drawHero(s, t); heroDone = true; ctx.globalAlpha = fade; }
      proj(j, f, false);
      plantAt(sp, i, side, rw + bankWd(i, side) + CT.rim * (0.7 + 0.8 * Hh(i, h0 + 3)) * (1 - ORBC.tuft[1] * orbSide()), sc * (1 + ORBC.tuft[0] * orbSide()), fq, farA(j, 30, 8), tlA, true);
    }
    // 往下掉的邊（稜線邊緣那一側、稜線步道兩側）：邊上也是一叢一叢高草（山腰步道陡降那一邊上面已經種了，不重複）
    if (TEX.rim) for (let sd = -1; sd <= 1; sd += 2) {
      const ew = tlA > 0.01 && sd === -cU ? 0 : edgeW(i, sd), rmA = ew > 0.05 ? fade * ew * farA(j, CT.tallJ, 8) : 0;
      if (rmA > 0.01) for (k = EDGE.tufts - 1; k >= 0; k--) {
        const h0 = (sd > 0 ? 940 : 950) + k * 4, f = (k + 0.15 + 0.7 * Hh(i, h0)) / EDGE.tufts, arr = TEX.rim, sp = arr[(Hh(i, h0 + 1) * arr.length) | 0], sc = 0.75 + 0.55 * Hh(i, h0 + 2);
        if (!heroDone && !benchO && (j < jhG || (j === jhG && f <= fhG))) { drawHero(s, t); heroDone = true; ctx.globalAlpha = fade; }
        proj(j, f, false);
        plantAt(sp, i, sd, rw + bankWd(i, sd) + EDGE.rim * (0.7 + 0.8 * Hh(i, h0 + 3)) * (1 - ORBC.tuft[1] * orbSide()), sc * (1 + ORBC.tuft[0] * orbSide()), fq, farA(j, 30, 8), rmA, true);
      }
    }
    // 彎道內側的大樹、巨石、岩壁、高箭竹（大彎再加幾叢灌木）：路繞過它轉彎，也擋住彎過去的那段路
    const BO = bendO[i];
    if (BO) for (k = 0; k < BO.length; k++) {
      const o = BO[k];
      if (!heroDone && !benchO && (j < jhG || (j === jhG && o.f <= fhG))) { drawHero(s, t); heroDone = true; ctx.globalAlpha = fade; }
      drawBend(o, i, j, fq, fade, snowTrees);
    }
    // 森林步道貼近鏡頭的高樹幹：樹冠在畫面外，只有樹幹頂端超出畫面上緣時才看得到（依頂端離畫面上緣多遠慢慢淡入，不會突然冒出來）
    if (TEX.ct && ctAt(i) > 0.4 && !ctGv(i) && Hh(i, 975) < CT.canP && ftOk(i)) {   // 泥土小徑：上坡的闊葉樹枝伸到路上方（treeAt 同一個判斷，路上才有樹影）
      const f = Hh(i, 976);
      if (!heroDone && !benchO && (j < jhG || (j === jhG && f <= fhG))) { drawHero(s, t); heroDone = true; ctx.globalAlpha = fade; }
      ctCanopy(i, j, f, fq, fade * clamp((ctAt(i) - 0.4) / 0.3, 0, 1) * farA(j, CT.canJ, 8) * orbFade(ORBC.canopy));
    }
    if (SPR.trunk && hA > 0.005 && Hh(i, 230) < TRUNK_P * wl && ftOk(i) && !trunkNear(i) && !cleared(i, Hh(i, 231) < 0.5 ? -1 : 1) && !((Hh(i, 231) < 0.5 ? -1 : 1) === -cU && cA > 0.3)) {
      const sp = SPR.trunk[0], side = Hh(i, 231) < 0.5 ? -1 : 1, xo = rw + 1.5 + Hh(i, 232) * 2.4, f = Hh(i, 233);
      if (!heroDone && !benchO && (j < jhG || (j === jhG && f <= fhG))) { drawHero(s, t); heroDone = true; ctx.globalAlpha = fade; }
      proj(j, f, false);
      const m = 0.9 + 0.25 * Hh(i, 234), P = seatAt(i, side, xo, sp.w * m * 0.5), ta = clamp((sp.hm * m * gs - P.y) / (90 * U), 0, 1);
      if (ORB.on) { ORB.trunk = true; drawSpr(sp, P.x, P.y, gs * m, fq, farA(j, 50, 8), hA); ORB.trunk = false; } else if (ta > 0.01) drawSpr(sp, P.x, P.y, gs * m, fq, farA(j, 50, 8), hA * ta);
    }
    if (chainOn(i)) drawChain(i, j, fade, fq);
    if (farA(j, RAIL_J, 10) > 0 && railOn(i) && !AUD.bare) drawRail(i, j, fi, fade, fq, G3 && g3RailOk());   // 欄杆有一公尺多高：這段地面在畫面下面時欄杆可能還看得到，照畫（畫面外判斷在 drawRail 裡）
    // 路緣的草叢／蕨類：故意往路面內側蓋過路緣 15～25% 的寬度，路邊才不會是一條筆直的線
    const eA = cleared(i, 0) && z0 > total ? 0 : fade * farA(j, EDGE_J, 8);   // 路緣草叢：最遠 8 段慢慢淡入；山頂再過去沒有
    if (eA > 0.005) for (let side = -1; side <= 1; side += 2) {
      const h0 = side < 0 ? 120 : 130;
      if (Hh(i, h0) > EDGE_P * edgeDens(i) || clrAt(i, side)) continue;
      const arr = pick(edgeTab, Hh(i, h0 + 1)), sp = arr[(Hh(i, h0 + 2) * arr.length) | 0], m = 0.75 + 0.35 * Hh(i, h0 + 3), f = Hh(i, h0 + 4);
      const xo = rw + sp.w * m * (0.5 - (0.15 + 0.1 * Hh(i, h0 + 5)));
      if (!heroDone && !benchO && j === jhG && f <= fhG) { drawHero(s, t); heroDone = true; ctx.globalAlpha = fade; }
      proj(j, f, false);
      plantAt(sp, i, side, xo, m, fq, 1, eA);
    }
    // 石階兩側的苔草、蕨類：每階接縫兩邊長進石頭 15～25%，打斷筆直的石階邊；越遠越小（遠處的階梯不會被蓋掉）
    const sPA = sAt(i) === 1 && (stoneSE() || woodSE()) && stairTab.length ? fade * farA(j, SE_PLANT_J, 6) : 0;
    if (sPA > 0.01) {
      const n = stairN(j), shrink = lerp(1, SE_FAR, clamp(pZ[j] / (SE_PLANT_J * SEG), 0, 1));
      for (let q = 0; q < n; q++) for (let side = -1; side <= 1; side += 2) {
        const id = i * 8 + q, h = side < 0 ? 0 : 6;
        if (Hh(id, 730 + h) > SE_PLANT_P * edgeDens(i) || clrAt(i, side)) continue;   // 木頭階梯兩端少一點（省效能，也不會每階都一叢）
        const arr = pick(stairTab, Hh(id, 731 + h)), sp = arr[(Hh(id, 732 + h) * arr.length) | 0], f = (q + 0.55 + 0.4 * Hh(id, 733 + h)) / n;
        const m = (0.9 + 0.6 * Hh(id, 734 + h)) * shrink, rw = rwF(i, f), xo = rw + sp.w * m * (0.5 - (0.15 + 0.1 * Hh(id, 735 + h)));
        if (!heroDone && !benchO && j === jhG && f <= fhG) { drawHero(s, t); heroDone = true; ctx.globalAlpha = fade; }
        proj(j, f, false);
        drawSpr(sp, gx + side * xo * gs, treadY(j, f, n), gs * m, fq, 0, sPA);   // 矮矮貼著石階邊，不會擋到走在中間的登山客
      }
    }
    // 長進路面的小草叢（路緣融進草地）：每邊每段偶爾一叢，根部在路面邊緣往內 5～17 公分（蓋過路寬 10～25% 的那一圈），跟著距離變小
    // 沿著蜿蜒路緣一路長的小草叢、蕨類（2026-11-24 玩家意見：平台上一格一格的草叢）：每邊每段最多 CURB_N 叢，位置、大小、種類、離路緣多遠都不一樣，
    // 一片密一片疏（低頻雜訊），前後交錯；長在路面上的貼著路面，長在路緣外的種在那裡的地面上（plantAt）。由遠到近畫
    const tA = sAt(i) !== 1 && SPR.clump ? fade * farA(j, CURB_J, 6) * (1 - endK(i)) * (1 - snowAmt) : 0;
    if (tA > 0.01) {
      let nc = 0;
      for (let side = -1; side <= 1; side += 2) {
        const sd = side > 0 ? 1 : 0, dens = CURB_P * edgeDens(i) * (0.35 + 1.1 * vn(i * 0.23 + sd * 9.1, 851)), tall = clamp((Math.max(shelfCut(i, sd), shelfCut(i + 1, sd)) - 0.04) / 0.16, 0, 1);
        for (let q = 0; q < CURB_N; q++) {
          const h0 = 860 + sd * 16 + q * 5; if (Hh(i, h0) > dens) continue;
          const fern = SPR.fern && Hh(i, h0 + 1) < CURB_FERN * (TH.alpine ? EDGE_ALP_FERN : 1), arr = fern ? SPR.fern : SPR.clump;
          CQV[nc * 5] = Hh(i, h0 + 2); CQV[nc * 5 + 1] = side; CQV[nc * 5 + 2] = ES.s * (fern ? 0.45 + 0.4 * Hh(i, h0 + 3) : 0.6 + 0.8 * Hh(i, h0 + 3));
          CQV[nc * 5 + 3] = lerp(-0.3, lerp(0.3, 0.04, tall), Hh(i, h0 + 4)); CQV[nc * 5 + 4] = (fern ? 1000 : 0) + ((Hh(i, h0 + 1) * 997) | 0) % arr.length; nc++;
        }
      }
      for (let r = 0; r < nc; r++) {   // 由遠到近（f 大的先畫）
        let b = r; for (let q = r + 1; q < nc; q++) if (CQV[q * 5] > CQV[b * 5]) b = q;
        if (b !== r) for (let c = 0; c < 5; c++) { const v = CQV[r * 5 + c]; CQV[r * 5 + c] = CQV[b * 5 + c]; CQV[b * 5 + c] = v; }
        const f = CQV[r * 5], side = CQV[r * 5 + 1], m = CQV[r * 5 + 2], id = CQV[r * 5 + 4], sp = id >= 1000 ? SPR.fern[id - 1000] : SPR.clump[id];
        if (!heroDone && !benchO && j === jhG && f <= fhG) { drawHero(s, t); heroDone = true; ctx.globalAlpha = fade; }
        proj(j, f, false);
        const xc = rwSide(i, side, f) + CQV[r * 5 + 3];
        if (xc <= rwF(i, f)) drawSpr(sp, gx + side * xc * gs, gy, gs * m, fq, 0, tA); else plantAt(sp, i, side, xc, m, fq, 0, tA, true);
      }
    }
    // 偶爾一叢芒草或蕨類長在路緣、往路面斜：從遠處慢慢靠近，走過時比背景快很多地從畫面邊緣滑出去（離鏡頭很近，大半被畫面切掉）
    const pA = fade * farA(j, 30, 6);
    if (pA > 0.005 && !railOn(i) && z0 < total && Hh(i, 300) < PASS_P && !clrAt(i, Hh(i, 301) < 0.5 ? -1 : 1)) {
      const side = Hh(i, 301) < 0.5 ? -1 : 1, arr = (TH.alpine || TH.grass || Hh(i, 302) < 0.5) ? SPR.silver : SPR.fern, sp = arr[(Hh(i, 303) * arr.length) | 0];
      const sc = 1.1 + 0.35 * Hh(i, 304), xo = PASS_IN + sp.w * sc * 0.5, f = Hh(i, 305);
      if (!heroDone && !benchO && j === jhG && f <= fhG) { drawHero(s, t); heroDone = true; ctx.globalAlpha = fade; }
      proj(j, f, false);
      plantAt(sp, i, side, xo, sc, fq, 0.6, pA);
    }
    // 互動道具與路標
    while (pi >= 0 && AP[pi].m >= z0) { const o = AP[pi--]; if (o.m < z0 + SEG) drawProp(o, i, j, (o.m - z0) / SEG, fq, t, fade); }
    // 一起爬的隊友（在自己這一段畫）
    for (k = 0; k < mates.length; k++) { const mt = mates[k], fd = mt.fd != null ? mt.fd : mt.d; if (fd >= z0 && fd < z0 + SEG && mt.pre !== talkF) drawMate(mt, j, (fd - z0) / SEG, t, fade); }
  }
  gmk(0); if (!heroDone) { drawHero(s, t); heroDone = true; }
  gmk(1); castFlush(-Infinity); gmk(0);   // 還沒輪到的投影（伸到畫面最下面那段之外）全部畫掉
  ctx.globalAlpha = 1;
}

// ═════════ 遠景快取：離鏡頭 FAR_Z 公尺以外的地面、植物、道具先畫進一張圖 ═════════
// 遠處那一百多段每段都要畫好幾十筆（地面色帶、貼圖、草叢、樹），是手機最吃力的地方；但它們在畫面上移動很慢
// 做法：照「開始做的那一刻」的鏡頭位置，每格只畫一截（份量 FAR_W）進後台那張，畫完整張才換上；
// 每格畫的時候，用三個地面上的點（快取那段的路中心、右邊 10 公尺、更遠的路中心）算出舊鏡頭→新鏡頭的位移縮放，把整張貼上去，
// 再照常由遠到近現場畫近景（近景一定蓋在遠景上面，前後順序跟以前一樣）。接縫那段遠景的地面往下多畫一點點，被近景蓋住，不會露縫
const FAR_Z = 20;        // 幾公尺以外放進快取
const FAR_W = 50;       // 每格畫進後台那張的份量：近的段東西多（草叢、植物牆、細節），一段算好幾份（farW），全部約 240 份、五格做完一張（份量小一點每格比較輕，但遠景比較舊、位移估計的誤差比較大）
function farW(j){ return j < TURF_J ? 5 : j < HEDGE_J + 2 ? 3.5 : j < RAIL_J ? 2 : 1; }
const FAR_BLEED = 2;     // 快取最近那段的地面往下多畫幾像素
const FAR_MINJ = 3;      // 鏡頭走近到快取邊界剩不到幾段：這張太舊不用，整段現場畫
const FAR_AGE = 0.5;     // 鏡頭沒動（休息、停下來看風景）時，隔幾秒重做一次（光斑、寶箱閃光才會動）
function farSnap(){ return { pC:new Float32Array(DRAW + OB + 3), pW:new Float32Array(DRAW + OB + 3), pZ:new Float32Array(DRAW + OB + 3), pS:new Float32Array(DRAW + OB + 3), pX:new Float32Array(DRAW + OB + 3), pY:new Float32Array(DRAW + OB + 3), b:0, off:0, camX:0, camY:0, t:0, iK:0, hits:[] }; }
const FAR = { on:true, fc:null, bc:null, front:null, back:farSnap(), live:farSnap(), cur:-1, jK:0, age:0, ok:false, A:new Float64Array(6) };
FAR.front = farSnap();
function farCopy(d, s){ d.pC.set(s.pC); d.pW.set(s.pW); d.pZ.set(s.pZ); d.pS.set(s.pS); d.pX.set(s.pX); d.pY.set(s.pY); d.b = s.b; d.off = s.off; d.camX = s.camX; d.camY = s.camY; }
const LIVE = { get pC(){ return pC; }, get pW(){ return pW; }, get pZ(){ return pZ; }, get pS(){ return pS; }, get pX(){ return pX; }, get pY(){ return pY; }, get b(){ return bG; }, get off(){ return offG; }, get camX(){ return camX; }, get camY(){ return camY; } };
function farUse(S0){ pC.set(S0.pC); pW.set(S0.pW); pZ.set(S0.pZ); pS.set(S0.pS); pX.set(S0.pX); pY.set(S0.pY); bG = S0.b; offG = S0.off; camX = S0.camX; camY = S0.camY; }
function farReset(){ FAR.cur = -1; FAR.ok = false; }
// 遠景快取的畫布比畫面四邊各大 FAR_PAD（CSS 像素）：跨出畫面邊緣的樹、草不會在快取的邊上被切掉，鏡頭移動後貼上去也不會露出切口
const FAR_PAD = 48;
function farPadPx(){ return Math.round(FAR_PAD * DPR); }
function farCanvas(c){ const p = farPadPx() * 2; if (!c || c.width !== cv.width + p || c.height !== cv.height + p) { free(c); c = mk(cv.width + p, cv.height + p); } return c; }
// 舊鏡頭的一點 (x0,y0) 對到新鏡頭 (x1,y1)：三組點解出 a b c d e f（x' = a x + c y + e、y' = b x + d y + f）
function farFit(){
  const F0 = FAR.front, jo = F0.iK - F0.b, jc = F0.iK - bG;
  if (jc < FAR_MINJ || jc > DRAW - 2 || jo < 0 || jo > DRAW - 2) return false;
  const ox = F0.pX[jo], oy = F0.pY[jo], nx = pX[jc], ny = pY[jc];
  let best = 0, ux2 = 0, uy2 = 0, vx2 = 0, vy2 = 0;
  for (let q = 0; q < 4; q++) {   // 更遠那一點：挑舊鏡頭裡跟接縫上下差最多的
    const m = [10, 24, 44, 80][q]; if (jo + m > DRAW + 1 || jc + m > DRAW + 1) break;
    const dy = F0.pY[jo + m] - oy; if (Math.abs(dy) > Math.abs(best)) { best = dy; ux2 = F0.pX[jo + m] - ox; uy2 = dy; vx2 = pX[jc + m] - nx; vy2 = pY[jc + m] - ny; }
  }
  if (Math.abs(best) < 2) { ux2 = 0; uy2 = -10 * F0.pS[jo]; vx2 = 0; vy2 = -10 * pS[jc]; }   // 遠處幾乎跟接縫同高（翻過坡頂）：改用接縫正上方 10 公尺那一點
  const ux1 = 10 * F0.pS[jo], vx1 = 10 * pS[jc], det = ux1 * uy2;   // 第二點：接縫那段往右 10 公尺（同一條橫線，uy1 = vy1 = 0）
  if (Math.abs(det) < 1e-6) return false;
  const A = FAR.A, a = vx1 / ux1, c = (vx2 - a * ux2) / uy2, d = vy2 / uy2;   // [a c; b d] 把 (ux1,0)→(vx1,0)、(ux2,uy2)→(vx2,vy2)
  if (!(a > 0.8 && a < 1.25 && d > 0.8 && d < 1.25 && Math.abs(c) < 0.3)) return false;
  A[0] = a; A[1] = 0; A[2] = c; A[3] = d; A[4] = nx - a * ox - c * oy; A[5] = ny - d * oy;
  return true;
}
// 這一格：貼上遠景快取，回傳現場要從第幾段開始畫（沒有可用的快取就回 DRAW - 1，整段現場畫）
function farBlit(){
  if (ctx.gpu || !FAR.on || !FAR.ok || !FAR.fc || FAR.fc.width !== cv.width + farPadPx() * 2 || FAR.fc.height !== cv.height + farPadPx() * 2 || !farFit()) return DRAW - 1;   // WebGL 一格整段現場畫就夠快，不用快取（也沒有快取的位移誤差）
  const A = FAR.A, F0 = FAR.front;
  ctx.globalAlpha = 1; ctx.transform(A[0], A[1], A[2], A[3], A[4], A[5]); ctx.drawImage(FAR.fc, -FAR_PAD, -FAR_PAD, W + FAR_PAD * 2, H + FAR_PAD * 2); ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  for (let k = 0; k < F0.hits.length; k++) {   // 遠處道具的點擊範圍跟著位移
    const o = F0.hits[k], h = hits[hitN] || (hits[hitN] = { o:{ type:'', m:0 }, x:0, y:0, w:0, h:0, cx:0, top:0 }); hitN++;
    h.o.type = o.type; h.o.m = o.m; h.x = A[0] * o.x + A[2] * o.y + A[4]; h.y = A[3] * o.y + A[5]; h.w = o.w * A[0]; h.h = o.h * A[3]; h.cx = A[0] * o.cx + A[2] * o.top + A[4]; h.top = A[3] * o.top + A[5];
  }
  return F0.iK - bG - 1;
}
// 畫完這一格之後：後台那張再畫一截（鏡頭有動、或這張太舊才開始做新的）
function farStep(t, dt){
  if (ctx.gpu || !FAR.on || !cv) return;
  FAR.age += dt;
  if (FAR.cur < 0) {
    const F0 = FAR.front, moved = !FAR.ok || F0.b !== bG || Math.abs(F0.off - offG) > 1e-4 || Math.abs(F0.camX - camX) > 1e-4 || Math.abs(F0.camY - camY) > 1e-4;
    if (!moved && FAR.age < FAR_AGE) return;
    let jK = 1; while (jK < DRAW - 1 && pZ[jK] < FAR_Z) jK++;
    FAR.bc = farCanvas(FAR.bc); const g = FAR.bc.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, FAR.bc.width, FAR.bc.height);
    farCopy(FAR.back, LIVE); FAR.back.t = t; FAR.back.iK = bG + jK; FAR.back.hits.length = 0; FAR.jK = jK; FAR.cur = DRAW - 1;
  }
  let jLo = FAR.cur, w = farW(jLo); while (jLo > FAR.jK && w + farW(jLo - 1) <= FAR_W) w += farW(--jLo);
  const B = FAR.back, mainCtx = ctx, h0 = hitN;
  farCopy(FAR.live, LIVE); farUse(B);
  ctx = FAR.bc.getContext('2d');
  try {
    OX = OY = farPadPx();
    ctx.setTransform(DPR, 0, 0, DPR, OX, OY); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.lineJoin = ctx.lineCap = 'round';
    drawWorld(B.b, B.t, FAR.cur, jLo, true);
    for (let k = h0; k < hitN; k++) { const h = hits[k]; B.hits.push({ type:h.o.type, m:h.o.m, x:h.x, y:h.y, w:h.w, h:h.h, cx:h.cx, top:h.top }); }
  } finally { ctx = mainCtx; hitN = h0; OX = OY = 0; farUse(FAR.live); }
  FAR.cur = jLo - 1;
  if (FAR.cur < FAR.jK) {   // 這張畫完了：換上去
    const c = FAR.fc; FAR.fc = FAR.bc; FAR.bc = c;
    const s0 = FAR.front; FAR.front = FAR.back; FAR.back = s0;
    FAR.ok = true; FAR.cur = -1; FAR.age = 0;
  }
}
const AUD = { sky:null, geo:null };
S.auditBare = function(on){ AUD.bare = !!on; };   // 測試掛鉤（tools/turnaudit.js）：路邊的樹、道具和欄杆先不畫，只留地面，用來分辨硬邊、細縫是地面的還是樹和欄杆的
S.auditSky = function(col){ AUD.sky = col || null; };   // 測試掛鉤（tools/turnaudit.js 找地形破圖）：背景（天空、遠山、雲海）整片換成一個純色；null 恢復
S.auditCov = function(){ return heroCov; };   // 測試掛鉤：上一格擋在登山客前面的東西還蓋住他幾成（0～1）
S.auditGeo = function(on){ const g = AUD.geo; AUD.geo = on ? [] : null; return g; };   // 測試掛鉤：開始記錄下一次畫的路面、每一階階梯的形狀（true），或收回記錄（false）
S.far = function(on){ if (on != null) { FAR.on = !!on; farReset(); } return { on:FAR.on, ok:FAR.ok, jK:FAR.jK }; };   // 測試掛鉤：開關遠景快取（比對畫面、量效能）

// ═════════ 氣氛：飛葉／花瓣／光點、神光、雨、霧、粒子 ═════════
function respawn(f, far){ f.z = far ? 22 + Math.random() * 18 : 2 + Math.random() * 38; f.x = (Math.random() - 0.5) * 18; f.y = 0.2 + Math.random() * 4.2; }
function initFlyers(){
  flyers.length = 0;
  const nLeaf = TH.sakura ? 6 : 12, nPet = TH.sakura ? 16 : 0;
  for (let i = 0; i < nLeaf + nPet + 12; i++) {
    const k = i < nLeaf ? 0 : i < nLeaf + nPet ? 1 : 2, f = { x:0, y:0, z:0, k:k, ph:Math.random() * TAU, c:k === 1 ? (i % 2 ? '#f9c4d4' : '#fde4ec') : LEAFC[i % 4] };
    respawn(f, false); flyers.push(f);
  }
}
// 飄落的葉子、花瓣（2026-11-24 回報：高山上葉子變成白色小點，看起來像晴天在下雪；空曠草原的天空中一片橘色葉子停在半空）：
// 葉子只在附近有樹的地方飄（buildShade 的 treeD），地上有積雪、下雪天不飄；葉子一直往下掉（LEAF_FALL 公尺／秒，左右晃），落到地上就換一片。天上飄的雪只由 drawSnow 畫
const LEAF_FALL = 0.45;
function drawFlyers(t, dt, sp){
  const si = Math.floor(((curS && curS.dist) || 0) / SEG), la = (si >= 0 && si <= N ? clamp(treeD[si] * 1.5, 0, 1) : 0) * (1 - clamp((snowAmt - 0.3) / 0.3, 0, 1)) * (isSnow ? 0 : 1);
  for (let i = 0; i < flyers.length; i++) {
    const f = flyers[i], mote = f.k === 2;
    f.z -= (sp + (mote ? 0.3 : 2.2)) * dt; f.x -= (mote ? 0.1 : 0.9) * dt; f.y += (Math.sin(t * 1.3 + f.ph) * 0.3 - (mote ? -0.04 : LEAF_FALL)) * dt;
    const sc = F / Math.max(f.z, 0.5), sx = W / 2 + f.x * sc, sy = HOR + (ORB.on ? ORB.eye - f.y : CAMH - f.y) * sc;
    if (f.z < 1.3 || sy > H + 20 || sx < -30 || f.y > 6 || f.y < 0) { respawn(f, true); continue; }
    if (mote || la < 0.02) continue;
    const rx = Math.max(1.2, 0.07 * sc);
    ctx.globalAlpha = la; ctx.fillStyle = f.c; ctx.beginPath();
    ctx.ellipse(sx, sy, rx, rx * (0.2 + 0.6 * Math.abs(Math.sin(t * 3 + f.ph))), t * 2 + f.ph, 0, TAU); ctx.fill();
    if (rx > 3) { ctx.strokeStyle = INK; ctx.lineWidth = 0.8; ctx.stroke(); }
  }
  ctx.globalAlpha = 1;
}
// 陽光灑落（LOOK.sun）：這一格光束、路上暖光多亮。看時間（晚上一定 0）、太陽看得到多少（陰天雨天變淡）、霧、
// 腳下是森林還是空曠稜線（森林裡最明顯）、自動畫質那一級開不開（開關跟著畫質慢慢淡入淡出）
const SUN = { k:0, pool:0, mote:0, q:1, qm:1, f:-1 };
function sunUpd(dt){
  const L = LOOK.sun, Q = LOOK.q, lv = qs.lvl, e = Math.min(1, dt * QUAL.ease), si = Math.floor(((curS && curS.dist) || 0) / SEG);
  const f = (si >= 0 && si <= N ? treeD[si] : 0) * (TH.alpine ? L.alpine : 1);   // 附近真的有樹才有穿過樹林的光束（buildShade）
  SUN.f = SUN.f < 0 || !(dt > 0) ? f : SUN.f + (f - SUN.f) * e;
  SUN.q += (Q.shaft[lv] - SUN.q) * (dt > 0 ? e : 1); SUN.qm += (Q.mote[lv] - SUN.qm) * (dt > 0 ? e : 1);
  const base = isNight || isRain || isSnow ? 0 : lookT(L.a) * clamp((sunVis - 0.3) / 0.7, 0, 1) * (isFog ? L.fog : 1) * lerp(L.open, 1, SUN.f);
  SUN.k = base * SUN.q; SUN.mote = base * SUN.qm; SUN.pool = Q.pool[lv] ? base * L.pool.a : 0;   // 路上暖光另外有畫質第 4 級起的淡出（groundLight 的 qs.light）
}
S.sun = function(){ return { k:SUN.k, pool:SUN.pool, mote:SUN.mote, forest:SUN.f }; };   // 測試用：這一格陽光光束、路上暖光、小光點多亮，腳下多像森林
// 光束：從右上方太陽那邊斜斜照下來，幾條寬窄不同、慢慢左右飄、輕輕呼吸；裡面幾顆金色小光點慢慢往下飄
function drawSun(t){
  const L = LOOK.sun, n = L.n, M = L.mote;
  if (SUN.k < 0.01 && SUN.mote < 0.01) return;
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) / n, ph = i * 2.39, ang = L.tilt + (u - 0.5) * L.spread + Math.sin(t * 0.07 + ph) * 0.02;
    const x0 = W * (L.x[0] + (L.x[1] - L.x[0]) * u + Math.sin(t * L.drift + ph) * 0.04), y0 = -H * 0.04, len = H * L.len, w = W * lerp(L.w[0], L.w[1], (Math.sin(ph * 3.1) + 1) / 2);
    const c = Math.cos(ang), s = Math.sin(ang);   // 光束方向：往下、往左斜 ang
    if (SUN.k >= 0.01) {
      ctx.globalAlpha = clamp(SUN.k * (0.7 + 0.3 * Math.sin(t * 0.31 + ph * 1.7)), 0, 1);
      ctx.save(); ctx.translate(x0, y0); ctx.rotate(ang); ctx.drawImage(SUNB, -w / 2, 0, w, len); ctx.restore();
    }
    if (SUN.mote < 0.01) continue;
    for (let q = 0; q < M.n; q++) {
      const p = (t * M.v + q / M.n + i * 0.37) % 1, d = len * (0.15 + 0.6 * p), side = Math.sin(t * 0.6 + q * 2 + ph) * w * 0.25, r = lerp(M.r[0], M.r[1], (q + i) % 3 / 2) * U;
      ctx.globalAlpha = clamp(SUN.mote * M.a * Math.sin(p * Math.PI) * (0.6 + 0.4 * Math.sin(t * 2.3 + q + ph)), 0, 1);
      ctx.drawImage(GLOW, x0 - s * d + c * side - r, y0 + c * d + s * side - r, r * 2, r * 2);
    }
  }
}
// 頭燈（2026-12-17 玩家回報：光團飄到坡頂後面的樹叢上）：光只畫在路面上，一條一條照著路面的位置畫，所以跟著路轉彎、跟著坡上下；
// 被比較近的路面（坡頂）擋住的那一截不畫，登山客帽子以下也不畫（人身上不亮）。d：光圈中心最近在前方幾公尺（被人擋住時往前挪到剛好看得到的地方）；
// r：光圈沿著路的半徑（公尺）；rx：橫向半徑（公尺，再寬也只到路緣）；a：多亮；far：光圈中心超過這麼遠開始變淡、far2 完全看不到；fade：帽頂往上幾公尺慢慢亮起來（沒有一條硬邊）
const LAMP = { d:3.5, r:2.4, rx:1.6, a:0.42, far:8, far2:14, fade:0.5, sub:4 };
const LAMPV = new Float32Array(7 * 160);   // 每一條：[上緣的路中心 x, 上緣 y, 下緣 y（已經扣掉被擋住的）, 離登山客幾公尺, 路半寬（像素）, 每公尺幾像素, 下緣的路中心 x]
function drawLamp(){
  const h0 = jhG + fhG, n = LAMP.sub, jMax = Math.min(DRAW, jhG + Math.ceil((LAMP.far2 + LAMP.r * 2) / SEG) + 1), capY = hero.top;
  let occ = capY, m = 0, dVis = -1, yN = pY[jhG], xN = pX[jhG];
  for (let j = jhG; j < jMax && m < 160; j++) {
    const w0 = pS[j] * rwAt(bG + j), w1 = pS[j + 1] * rwAt(bG + j + 1);
    for (let q = 1; q <= n; q++) {
      const f = q / n, yF = pY[j] + (pY[j + 1] - pY[j]) * f, xF = pX[j] + (pX[j + 1] - pX[j]) * f, dm = (j + f - h0) * SEG;
      if (dm <= 0) { yN = yF; xN = xF; continue; }
      const bot = Math.min(yN, occ);
      if (yF < bot - 0.25) { const o = m++ * 7, fm = f - 0.5 / n; LAMPV[o] = xF; LAMPV[o + 6] = xF + (xN - xF) * (bot - yF) / Math.max(yN - yF, 0.01); LAMPV[o + 1] = yF; LAMPV[o + 2] = bot; LAMPV[o + 3] = dm; LAMPV[o + 4] = w0 + (w1 - w0) * fm; LAMPV[o + 5] = pS[j] + (pS[j + 1] - pS[j]) * fm; if (dVis < 0) dVis = dm; }
      occ = Math.min(occ, yF); yN = yF; xN = xF;
    }
  }
  if (dVis < 0) return;
  const dc = Math.max(LAMP.d, dVis + LAMP.r * 0.35), att = 1 - clamp((dc - LAMP.far) / (LAMP.far2 - LAMP.far), 0, 1); if (att <= 0) return;
  for (let r = 0; r < m; r++) {
    const o = r * 7, x = LAMPV[o], y0 = LAMPV[o + 1], y1 = LAMPV[o + 2], u = (LAMPV[o + 3] - dc) / LAMP.r, ppm = LAMPV[o + 5];
    const a = LAMP.a * att * orbFade(ORBC.lamp) * Math.exp(-u * u) * clamp((capY - (y0 + y1) / 2) / Math.max(1, LAMP.fade * ppm), 0, 1); if (a < 0.005) continue;
    const hx = Math.min(LAMPV[o + 4], LAMP.rx * ppm), sw = 48 * hx / (LAMP.rx * ppm);   // 橫向：光圈半徑 rx 公尺，超出路緣的切掉
    ctx.save(); ctx.translate(x, y0); ctx.transform(1, 0, (LAMPV[o + 6] - x) / (y1 - y0), 1, 0, 0);   // 斜一點：上下兩條邊各對準路中心，彎道上光的邊緣順著路緣，不會一格一格像樓梯
    ctx.globalAlpha = a; ctx.drawImage(GLOW, 24 - sw / 2, 23.5, sw, 1, -hx, 0, hx * 2, y1 - y0); ctx.restore();
  }
}
function drawLights(t){
  ctx.globalCompositeOperation = 'lighter'; const raysA0 = raysA, sunK0 = SUN.k; if (ORB.on) { raysA *= ORB.sun; SUN.k *= ORB.sun; }   // 背對太陽時看不到太陽光暈和光束
  drawSun(t);
  if (!isNight && sunVis > 0 && raysA > 0.01) { const sx = cSun[0] * W, sy = cSun[1] * H, R = 170 * U; ctx.globalAlpha = clamp(0.2 * sunVis * (0.6 + raysA * 0.5), 0, 1); ctx.drawImage(GLOW, sx - R, sy - R, R * 2, R * 2); }   // 太陽光暈
  if (raysA > 0.01 && RAYS) {                 // 右上方斜射的神光，輕輕搖曳
    ctx.save(); ctx.globalAlpha = clamp(raysA * (0.8 + 0.2 * Math.sin(t * 0.6)), 0, 1); ctx.translate(W, 0); ctx.rotate(Math.sin(t * 0.23) * 0.03); ctx.drawImage(RAYS, -W, 0, W, H); ctx.restore();
  }
  if (!isRain && !isSnow) for (let i = 0; i < flyers.length; i++) {      // 金色光點
    const f = flyers[i]; if (f.k !== 2) continue;
    const sc = F / Math.max(f.z, 0.5), r = Math.max(2.5, 0.1 * sc);
    ctx.globalAlpha = (0.45 + 0.45 * Math.sin(t * 2 + f.ph)) * (isNight ? 1 : 0.75);
    ctx.drawImage(GLOW, W / 2 + f.x * sc - r, HOR + ((ORB.on ? ORB.eye : CAMH) - f.y) * sc - r, r * 2, r * 2);
  }
  raysA = raysA0; SUN.k = sunK0; if (isNight && curS && !curS.sleep && (!ORB.on || Math.abs(ORB.a) < ORBC.lamp[1])) drawLamp();   // 頭燈：從背後看不到燈本身，只畫照到前方路面上的光
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
}
function drawRain(t){
  const ww = W + 120, hh = H + 60;
  ctx.strokeStyle = 'rgba(220,234,255,0.42)'; ctx.lineWidth = 1.2; ctx.beginPath();
  for (let i = 0; i < 80; i++) {
    const x = (((i * 97.3 - t * 190) % ww) + ww) % ww - 40, y = ((i * 53.7 + t * (820 + (i * 37 % 7) * 60)) % hh) - 30, L = 14 + (i % 5) * 3;
    ctx.moveTo(x, y); ctx.lineTo(x - L * 0.22, y + L);
  }
  ctx.stroke();
}
// 下雪：三層遠近不同的雪花，大的在近處、落得快，左右輕輕飄；a 是雪下得多密（0～1，跟著 snowFall 淡入淡出）
function drawSnow(t, a){
  const ww = W + 40, hh = H + 40, n = Math.round(120 * a);
  ctx.fillStyle = '#ffffff';
  for (let i = 0; i < n; i++) {
    const L = i % 3, r = (1.6 + L * 1.6) * U, v = 34 + L * 30 + (i * 13 % 7) * 4;
    const x = (((i * 71.3 + Math.sin(t * (0.6 + L * 0.2) + i) * 18 * U - t * (8 + L * 6)) % ww) + ww) % ww - 20, y = ((i * 47.9 + t * v) % hh) - 20;
    ctx.globalAlpha = (0.55 + L * 0.2) * Math.min(1, a * 1.5); ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;
}
const FOG_TINT = 'rgb(232,238,238)', FOG_TA = 0.2;   // 霧天整片蓋一層灰白（WebGL 時併進最後的整體調色，少畫一次全螢幕）
function fogBands(t, dist){
  if (!ctx.gpu) { ctx.globalAlpha = FOG_TA; ctx.fillStyle = FOG_TINT; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }
  const T = tileSets[palA]; if (!T) return;
  for (let k = 0; k < 3; k++) tile(T.c[0], t * (6 + k * 4) + k * 211 + headAt(dist) * F, HOR - 70 * U + k * 95 * U, 200 * U, 0.3);
}
for (let i = 0; i < 90; i++) parts.push({ on:0, x:0, y:0, vx:0, vy:0, life:0, max:1, kind:0, rot:0, vr:0, sz:4, col:'' });
const PK = { dust:0, leaf:1, star:2, heart:3 };
S.burst = function(x, y, kind, n){
  const kd = PK[kind]; if (kd == null) return;
  n = n || 6;
  for (let q = 0; q < n; q++) {
    const p = parts[pIdx], a = Math.random() * TAU, v = Math.random(); pIdx = (pIdx + 1) % parts.length;
    p.on = 1; p.kind = kd; p.x = x + (Math.random() - 0.5) * 8; p.y = y + (Math.random() - 0.5) * 6; p.rot = a; p.vr = (Math.random() - 0.5) * 8;
    if (kd === 0) { p.vx = Math.cos(a) * 14; p.vy = -8 - v * 16; p.max = 0.55; p.sz = 3 + v * 4; }
    else if (kd === 1) { p.vx = Math.cos(a) * 60; p.vy = -40 - v * 70; p.max = 1.1; p.sz = 4 + v * 3; p.col = LEAFC[(v * 4) | 0]; }
    else if (kd === 2) { p.vx = Math.cos(a) * (30 + v * 60); p.vy = Math.sin(a) * (30 + v * 60) - 20; p.max = 0.7; p.sz = 4 + v * 5; }
    else { p.vx = Math.cos(a) * 18; p.vy = -40 - v * 30; p.max = 1; p.sz = 7 + v * 5; }
    p.life = p.max;
  }
};
// 粒子畫在整體調色之後（調色不會再乘到它們）：塵土的顏色自己乘上這一格的時間天氣調色，晚上才不會在暗暗的路上亮亮的發光
const DUSTC = [0, 0, 0];
const dustA = night => LOOK.dust.a * (night ? LOOK.dust.night : 1);
function dustDot(p, dA, col){ const k = p.life / p.max; ctx.globalAlpha = k * dA; dot(ctx, p.x, p.y, p.sz * (1.8 - k), col); }
// 3D 登山客：腳邊的塵土畫在人的後面（鞋子才不會被蓋得像半透明）。畫在整體調色之前，顏色不用自己先乘調色；這一格 drawParts 就不再畫塵土
let dustUnder = false;
function drawDust(){ const dA = dustA(isNight), c = css(LOOK.dust.col); for (const p of parts) if (p.on && p.kind === PK.dust) dustDot(p, dA, c); ctx.globalAlpha = 1; dustUnder = true; }
function drawParts(dt){
  const D = LOOK.dust, dA = dustA(isNight), under = dustUnder; dustUnder = false;
  for (let c = 0; c < 3; c++) DUSTC[c] = D.col[c] * cGrade[c] / 255;
  const dCss = css(DUSTC);
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i]; if (!p.on) continue;
    p.life -= dt; if (p.life <= 0) { p.on = 0; continue; }
    const k = p.life / p.max; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
    if (p.kind === 0) { if (!under) dustDot(p, dA, dCss); }   // 一般混色（不是加亮）
    else if (p.kind === 1) {
      p.vy += 160 * dt; ctx.globalAlpha = Math.min(1, k * 2); ctx.fillStyle = p.col;
      ctx.beginPath(); ctx.ellipse(p.x, p.y, p.sz, p.sz * 0.45, p.rot, 0, TAU); ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 0.8; ctx.stroke();
    } else if (p.kind === 2) {
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = k; ctx.fillStyle = '#fff2b0'; ctx.beginPath();
      for (let q = 0; q < 8; q++) { const r = (q % 2 ? 0.35 : 1) * p.sz * (0.5 + k * 0.5), an = p.rot + q * Math.PI / 4; ctx.lineTo(p.x + Math.cos(an) * r, p.y + Math.sin(an) * r); }
      ctx.closePath(); ctx.fill(); ctx.globalCompositeOperation = 'source-over';
    } else {
      const z = p.sz / 10 * (1.3 - k * 0.3);
      ctx.globalAlpha = Math.min(1, k * 2); ctx.save(); ctx.translate(p.x, p.y); ctx.scale(z, z);
      ctx.beginPath(); ctx.moveTo(0, 3); ctx.bezierCurveTo(-10, -4, -5, -11, 0, -5); ctx.bezierCurveTo(5, -11, 10, -4, 0, 3); ctx.closePath();
      ctx.fillStyle = '#f58aa5'; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.2; ctx.stroke(); ctx.restore();
    }
  }
  ctx.globalAlpha = 1;
}

// ═════════ 光線（設定只在 js/look.js） ═════════
// 照時間取 look.js 表裡的值：白天爬高時從 day 混到 sunset（palA、palB、palK 跟 PAL 調色同一組）
function lookT(tab){ return lerp(tab[palA], tab[palB], palK); }
// 這一格的飽和度、對比：時間那一組，霧天換成霧那一組
const gSC = [1, 1];
function gradeSC(){
  const g = LOOK.grade, w = isFog ? g.fog : isRain ? g.rain : null, a = w || g[palA], b = w || g[palB];   // 霧天、雨天各一組
  gSC[0] = lerp(a.sat, b.sat, palK); gSC[1] = lerp(a.con, b.con, palK);
}
// Canvas 2D 版的飽和度、對比：只用合成模式蓋全螢幕的層（不逐點讀像素）。跟 gl2d.js 調色著色器同一種算法：
// 降飽和＝saturation 模式蓋灰色；加飽和＝saturation 模式蓋純色（往最飽和那頭推一點，近似）；加對比＝畫面自己 overlay 自己（S 曲線）；降對比＝往中灰混
function grade2D(sat, con){
  const c = ctx;
  if (sat < 0.996) { c.globalCompositeOperation = 'saturation'; c.globalAlpha = 1 - sat; c.fillStyle = '#808080'; c.fillRect(0, 0, W, H); }
  else if (sat > 1.004) { c.globalCompositeOperation = 'saturation'; c.globalAlpha = Math.min(1, (sat - 1) * 0.45); c.fillStyle = '#ff0000'; c.fillRect(0, 0, W, H); }
  if (con > 1.004) { c.globalCompositeOperation = 'overlay'; c.globalAlpha = Math.min(1, con - 1); c.drawImage(ocv, 0, 0, W, H); }
  else if (con < 0.996) { c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1 - con; c.fillStyle = '#808080'; c.fillRect(0, 0, W, H); }
  c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
}
// 登山客、寵物、隊友站在同一片陽光裡：太陽在前方天空，他們是逆光的 → 整個人壓暗一點偏冷一點（back），朝太陽那一側的邊緣一圈金色輪廓光（rim）。
// 晚上、雨天沒有太陽：兩個都是 0（晚上人身上不准發光）。只在登山畫面畫人的時候開（LIT.on），廣場照舊
const LIT = { on:false, back:0, rim:0, sunR:true, dap:0, du:0.5, dv:0.5 };
function litUpd(){
  const ok = LOOK.q.rim[qs.lvl] ? 1 : 0, sv = clamp(sunVis, 0, 1);
  LIT.back = isNight ? 0 : lookT(LOOK.back) * sv * ok;
  LIT.rim = isNight ? 0 : lookT(LOOK.rim) * sv * ok;   // 晚上輪廓光一定關（check 會檢查）
  LIT.sunR = cSun[0] >= 0.5;
}
// 光線貼圖：每張美術圖第一次用到時做一次存在 LITE（每格只是多貼兩三張圖，不再算）。跟原圖同樣排法、縮成 LOOK.liteRes 倍，上下疊四組：
// 0 剪影（逆光的顏色）、1 輪廓光朝右上、2 輪廓光朝左上（鏡射格畫出來就變朝右上）、3 剪影（光斑的暖色）
// 輪廓光的做法跟前景框的 rimOf 一樣：圖形塗成金色，再挖掉「朝光那邊的鄰居也有東西」的像素，只剩朝光那一圈邊
const LITE = {};
function liteOf(id){
  if (LITE[id] !== undefined) return LITE[id];
  if (!ART.get(id)) return null;   // 美術圖還沒到：先不記，圖到了再做
  return (LITE[id] = liteBuild(id));
}
function liteBuild(id){
  const e = ART.get(id); if (!e.img || e.opaque) return null;
  const k = LOOK.liteRes, rh = Math.ceil(e.img.height * k), c = mk(e.img.width * k, rh * 4), g = c.getContext('2d'), t = mk(4, 4), tg = t.getContext('2d');
  const col = [css(LOOK.backCol), css(LOOK.rimCol), css(LOOK.rimCol), css(LOOK.dapple.col)], seen = {};
  for (const f of e.frames) {
    const key = f.x + ',' + f.y; if (seen[key]) continue; seen[key] = 1;   // 鏡射格跟原格是同一塊圖
    const w = Math.max(1, Math.round(f.w * k)), h = Math.max(1, Math.round(f.h * k)), d = Math.max(1, LOOK.rimW * h);
    t.width = w; t.height = h;
    for (let r = 0; r < 4; r++) {
      tg.globalCompositeOperation = 'source-over'; tg.clearRect(0, 0, w, h); tg.drawImage(e.img, f.x, f.y, f.w, f.h, 0, 0, w, h);
      tg.globalCompositeOperation = 'source-in'; tg.fillStyle = col[r]; tg.fillRect(0, 0, w, h);
      if (r === 1 || r === 2) {
        const sx = r === 1 ? 1 : -1;
        tg.globalCompositeOperation = 'destination-out'; tg.drawImage(e.img, f.x, f.y, f.w, f.h, -d * sx, d, w, h);   // 朝光那邊的鄰居有東西 → 不是邊
        tg.globalCompositeOperation = 'destination-in'; tg.drawImage(e.img, f.x, f.y, f.w, f.h, d * sx, -d, w, h);    // 背光那邊的鄰居也是空的（登山杖、帽繩這種細的）→ 不上光，不然整根變金色
      }
      g.drawImage(t, f.x * k, rh * r + f.y * k, f.w * k, f.h * k);
    }
  }
  free(t);
  return { c:c, k:k, rh:rh };
}
// 換山後先做好的光線貼圖（自己的走路圖、雨衣、階梯、累了；其他動作第一次用到才做）
const LITE_WARM = [WALK_DRY, WALK_RAIN, 'hiker_stairs16', 'hiker_rain_stairs16', 'hiker_tired_step8', 'hiker_rain_tired_step8'];
// 畫一格美術圖（登山客、寵物、隊友都經過這裡）：照 LIT 疊上逆光、輪廓光、光斑（光線貼圖是存好的，這裡只貼圖）
function artFrame(c, id, i, cx, by, h, flip, fl){
  if (!ART.drawFrame(c, id, i, cx, by, h, flip, fl)) return false;
  if (!LIT.on || !(LIT.back > 0.01 || LIT.rim > 0.01 || LIT.dap > 0.01)) return true;
  const L = liteOf(id); if (!L) return true;
  const a0 = c.globalAlpha, g0 = c.globalCompositeOperation;
  if (LIT.back > 0.01) { c.globalAlpha = a0 * LIT.back; ART.drawOver(c, id, i, cx, by, h, flip, L.c, 0, L.k); }
  if (LIT.rim > 0.01) { c.globalAlpha = a0 * LIT.rim; ART.drawOver(c, id, i, cx, by, h, flip, L.c, L.rh * (LIT.sunR !== ART.mirrored(id, i, flip) ? 1 : 2), L.k); }
  if (LIT.dap > 0.01) heroDapple(c, id, i, cx, by, h, flip, L, a0);
  c.globalAlpha = a0; c.globalCompositeOperation = g0;
  return true;
}
// 人身上的光斑：光線貼圖第 3 組（暖色剪影）只貼光斑那一帶，所以只亮在人身上；位置 LIT.du、LIT.dv（0～1）
// 2026-11-24 回報爬階梯時登山客身上、身後的階梯上有一塊方方正正的亮框：以前光斑是「剪影貼圖切三個由大到小的長方形」用加亮疊上去，
// 長方形的邊就是硬邊（身上看得到方框），WebGL 的加亮又把切出來那塊的空白處也加亮一點（身後的階梯上一個淡淡的亮框）。
// 現在切成 DAP_N 條細橫條，每條的濃度照橢圓的高度平滑變（上下沒有硬邊），每條再疊兩層寬窄不同的（左右也是慢慢淡掉）；用一般混色蓋上去，剪影外面一定是空的
const DAP_N = 10, DAP_R = [0.42, 0.22], DAP_P = [0, 0, 0, 0];   // 幾條、光斑橢圓的半寬、半高（這一格圖寬、高的幾成）
function heroDapple(c, id, i, cx, by, h, flip, L, a0){
  const u = ART.mirrored(id, i, flip) ? 1 - LIT.du : LIT.du, v = LIT.dv, ry = DAP_R[1];
  c.globalCompositeOperation = 'source-over';
  for (let s = 0; s < DAP_N; s++) {
    const t = (s + 0.5) / DAP_N * 2 - 1, k = (1 - t * t) * (1 - t * t), hw = DAP_R[0] * Math.sqrt(1 - t * t);   // 這一條在橢圓的哪裡：中間最亮最寬
    DAP_P[1] = clamp(v - ry + 2 * ry * s / DAP_N, 0, 1); DAP_P[3] = clamp(v - ry + 2 * ry * (s + 1) / DAP_N, 0, 1); if (DAP_P[3] - DAP_P[1] < 0.005) continue;
    for (let q = 0; q < 2; q++) {
      const ww = hw * (q ? 0.55 : 1); DAP_P[0] = clamp(u - ww, 0, 1); DAP_P[2] = clamp(u + ww, 0, 1); if (DAP_P[2] - DAP_P[0] < 0.01) continue;
      c.globalAlpha = a0 * LIT.dap * k * 0.5; ART.drawOver(c, id, i, cx, by, h, flip, L.c, L.rh * 3, L.k, DAP_P);
    }
  }
}
// 地上的光斑（groundLight 第二部分，同一組亂數）走到登山客身上：在光斑前後 LOOK.dapple.span 公尺內，光從頭頂滑到腳底；左右照光斑在路上的位置
let dapForce = null;
S.dapple = function(v){ dapForce = v || null; };   // 測試掛鉤：固定人身上的光斑 { a 多亮, u 左右, v 上下（0～1） }，不給就回到照地上的光斑算
function heroDapUpd(t){
  LIT.dap = 0;
  if (dapForce) { LIT.dap = dapForce.a; LIT.du = dapForce.u; LIT.dv = dapForce.v; return; }
  if (!LOOK.q.dapple[qs.lvl] || isNight || isRain || isFog || isSnow || TH.alpine) return;
  const lightA = clamp((sunVis - 0.3) / 0.5, 0, 1) * (1 - qs.light), D = LOOK.dapple, hd = (bG + jhG + fhG) * SEG;
  if (lightA < 0.01) return;
  for (let i = bG + jhG - 1; i <= bG + jhG + 1; i++) {
    const da = clamp((wallAt(i) - 0.5) * 3, 0, 1); if (da < 0.01) continue;
    for (let q = 0; q < 2; q++) {
      if (Hh(i, 420 + q) > 0.4) continue;
      const p = (hd - (i + Hh(i, 422 + q)) * SEG) / D.span + 0.5; if (p <= 0 || p >= 1) continue;
      const k = lightA * da * Math.sin(p * Math.PI) * (0.8 + 0.2 * Math.sin(t * 0.8 + Hh(i, 426 + q) * TAU));
      if (k * D.a <= LIT.dap) continue;
      LIT.dap = k * D.a; LIT.dv = p;
      LIT.du = clamp(0.5 + ((Hh(i, 424 + q) - 0.5) * 1.8 * rwAt(i) - TURN_X * hero.turn) / 0.9, 0.15, 0.85);   // 光斑離登山客左右多遠（人約 0.9 公尺寬）
    }
  }
}

// ═════════ 主繪製 ═════════
S.render = function(s){
  if (!ctx || !M || !s) return;
  if (!RAYS) S.resize();
  { const g = !!g3On(); if (g !== G3B) { G3B = g; G3C.m.clear(); } }   // 草地小起伏跟著立體地面開關（換山、退回 Canvas 2D 時）；地形快取一起清掉
  const t = s.t || 0, dt = s.dt === 0 ? 0 : clamp(s.dt || 0.016, 0, 0.05), dist = Math.max(0, s.dist || 0), sp = s.speed || 0, wx = s.wx || DEFWX;
  const frac = s.frac != null ? s.frac : dist / total;
  curS = s; curT = t;
  if (s.dt > 0) qualTick(s.fps, dt); else qs.last = 0;   // 拍照時重畫那一格（dt = 0）不算，下一格也不拿來比
  updPalette(wx, frac, dt); litUpd(); shdUpd(); sunUpd(s.dt); updHero(s, t, dt, dist, sp); stepMates(dt); talkF++;
  if (F3D_P && SX.full3d && SX.full3d.draw && SX.full3d.draw(s, dist, dt, F3D_IDS.indexOf(M.id) >= 0)) return;   // 全 3D 試作畫了這一格（別座山、畫不了、太慢退回時回 false，照舊往下畫）
  if (ctx.gpu) ctx.begin();
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.lineJoin = ctx.lineCap = 'round';
  // 鏡頭：在登山客後上方，x 對準登山客所在深度的路中心
  const camZ = dist - HZ, b = Math.floor(camZ / SEG), off = camZ / SEG - b; offG = off; bG = b;
  // 坐長椅休息：鏡頭慢慢往長椅那邊移一點，看得到人坐在椅子上；走起來再慢慢移回來
  benchO = restBench(s, dist);
  hero.lift += ((s.rest || s.sleep ? REST.lift * H : 0) - hero.lift) * Math.min(1, dt * 2); HOR = HOR0 - Math.round(hero.lift);   // 休息時整個畫面往上抬一點（地平線跟著），坐著的人在休息選單上面
  const panT = benchO ? benchO.side * PXO.bench * 0.7 : s.rest && !s.sleep ? REST.side * REST.pan : 0;   // 坐長椅、坐路邊石頭：鏡頭往那邊移一點
  hero.pan += (panT - hero.pan) * Math.min(1, dt * 2); if (!panT && Math.abs(hero.pan) < 0.002) hero.pan = 0;   // 離開長椅後鏡頭回到正中間：剩一點點就直接歸零（不會永遠偏一點點）
  const bob = RMOT && RMOT.matches ? 0 : hero.mv;   // 鏡頭跟著步伐極輕微上下晃（一步一次）；系統設定減少動態就不晃
  let j, x = 0, dx = -off * cAt(b);
  const crX = CREST * LOOK.climb.k * hero.crK, crS = hero.crD * LOOK.climb.lead;   // 前方有坡頂：從登山客到坡頂這段的 lead 成開始，路再多往下彎（坡頂提早、清楚地翻過去）
  for (j = 0; j <= DRAW + 1; j++) { const dc = Math.max(0, (j - off) * SEG - HZ), dr = Math.max(0, dc - crS); pC[j] = x + coAt(b + j); pW[j] = eAt(b + j) - CREST * dc * dc - crX * dr * dr; x += dx; dx += cAt(b + j); }   // pC：每段路中心（彎道累積的橫向位置 ＋ 草皮從一邊吃進來時中心挪多少 coAt）
  const hj = HZ / SEG + off; jhG = Math.floor(hj); fhG = hj - jhG;
  camX = lerp(pC[jhG], pC[jhG + 1], fhG) - SQ_HERO * coF(b + jhG, fhG) + hero.pan + Math.sin(hero.ph) * 0.012 * bob;   // 鏡頭只跟一半的 coAt：路一邊變窄時登山客（走在剩下的路中間）在畫面上微微往另一邊移（SQ_HERO）
  camY = lerp(pW[jhG], pW[jhG + 1], fhG) + CAMH - Math.abs(Math.sin(hero.ph)) * 0.022 * bob;
  // 立體地面的山：鏡頭跟著前面十公尺的坡度微微抬頭（上坡、上石階）或低頭（下坡），慢慢轉過去；地平線跟著上下移，爬階梯時看得出在往上爬。舊畫法的山不轉
  { const g = G3B ? clamp((eAt(b + jhG + G3_PJ) - eAt(b + jhG)) / (G3_PJ * SEG), -0.6, 0.8) : 0; hero.pitch = (hero.pitch || 0) + (g * G3_PITCH * H - (hero.pitch || 0)) * Math.min(1, dt * SX.PACE * 1.5); HOR = HOR0 - Math.round(hero.lift) + Math.round(hero.pitch); }
  if (orbOn(s, dt)) { orbRender(s, t, dt, sp, dist, b, off, x, crX, crS, bob); return; }
  for (j = 0; j <= DRAW + 1; j++) {
    const dz = Math.max((j - off) * SEG, NEAR_Z), sc = F / dz;
    pZ[j] = dz; pS[j] = sc; pX[j] = W / 2 + (pC[j] - camX) * sc; pY[j] = HOR - (pW[j] - camY) * sc;
  }
  if (GMK && !GMK.paint) c2d.clearRect(0, 0, W, H); else drawBG(t, dist);   // 地面遮罩（S.gmask）：天空不畫（透明）
  if (AUD.sky) { ctx.globalAlpha = 1; ctx.fillStyle = AUD.sky; ctx.fillRect(0, 0, W, H); }   // 測試用（tools/turnaudit.js）：背景換成一個純色，兩張比對就知道哪裡露出背景
  hitN = 0; ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  SKY_OK = false; if (g3On()) { const mg0 = RHST ? performance.now() : 0; meshGround(b); if (RHST) RHST.mesh += performance.now() - mg0; ctx.depth3(true); drawWorld(b, t, DRAW - 1, 0, false); ctx.depth3(false); ctx.depthAt(0); }   // 立體地面試作：先畫整片地形網格，路旁東西照遠近被前面的山坡擋住
  else drawWorld(b, t, s.dt > 0 ? farBlit() : DRAW - 1, 0, false);   // 拍照那一格（dt = 0，鏡頭焦距不一樣）整段現場畫
  drawAfter(s, t, dt, sp, dist);
};
// 世界畫完以後：飄的東西、霧、整體調色、光、雨雪、粒子、暗角、泡泡（平常和轉視角共用）
function drawAfter(s, t, dt, sp, dist){
  drawFlyers(t, dt, sp);
  if (isFog && !GMK) fogBands(t, dist);
  if (SHOW_FG) drawFG(t);
  if (GMK) return;   // 地面遮罩（S.gmask）：調色、光、雨雪、暗角這些蓋滿整個畫面的不畫
  // 整體調色（時間／天氣），之後再疊發光的東西
  // 午後暖光濾鏡：整個世界（含前景框）蓋一層從右上來的暖金柔光，不同批美術圖才會在同一個色溫裡；晚上、雨天不加
  const wa = isNight ? 0 : WARM_A * sunVis;
  gradeSC();
  if (ctx.gpu) ctx.grade(cGrade, isFog ? FOG_TA : 0, FOG_TINT, wa, WARM, DPR, gSC[0], gSC[1]);   // WebGL：霧的灰白、時間天氣調色、暖光、飽和度對比一次全螢幕處理
  else {
    if (cGrade[0] < 250 || cGrade[1] < 250 || cGrade[2] < 250) { ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = css(cGrade); ctx.fillRect(0, 0, W, H); ctx.globalCompositeOperation = 'source-over'; }
    if (wa > 0.01 && WARM) { ctx.globalCompositeOperation = 'soft-light'; ctx.globalAlpha = wa; ctx.fillStyle = WARM; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; }
    if (LOOK.q.grade2d[qs.lvl]) grade2D(gSC[0], gSC[1]);
  }
  drawLights(t);
  if (isRain) drawRain(t);
  if (snowFall > 0.02) drawSnow(t, snowFall);
  drawParts(dt);
  if (vig) { ctx.fillStyle = vig; ctx.fillRect(0, 0, W, H); }
  drawTalk();   // 爬山聊天泡泡（隊友、自己頭上）
  if (ctx.gpu) ctx.flush();   // WebGL：這一格剩下的一次送出去
  if (s.dt > 0) { if (!ORB.on) farStep(t, dt); warmStep(); }   // 畫完這一格：遠景快取再畫一截、剩下的時間慢慢預先做之後會用到的圖
}

// ═════════ 對外：查詢與互動 ═════════
S.hitTest = function(x, y){
  // 同山遇見的山友：點他（身體到名牌）→ 打招呼、加好友的小卡
  for (const mt of mates) if (mt.ghost && onScr(mt) && Math.abs(x - mt.sx) < Math.max(22, 40 * mt.u) && y > mt.ty - 6 && y < mt.sy + 6) return { who:{ id:mt.id, name:mt.name } };
  for (let i = hitN - 1; i >= 0; i--) { const h = hits[i]; if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) return { o:{ type:h.o.type, m:h.o.m } }; }
  return null;
};
S.nearby = function(){
  const d = curS ? (curS.dist || 0) : 0; let best = null;
  for (let i = 0; i < hitN; i++) {
    const h = hits[i], ty = h.o.type;
    if (ty !== 'bench' && ty !== 'view' && ty !== 'treasure' && ty !== 'twig') continue;
    if (h.o.m < d - 1.5 || h.cx < 12 || h.cx > W - 12 || h.top < HOR - 60 || h.top > H - 40) continue;
    if (!best || h.o.m < best.o.m) best = h;
  }
  return best ? { type:best.o.type, m:best.o.m, x:best.cx, y:best.top } : null;
};
S.petBox = function(){ return P3D.box; };   // 休息、睡覺的寵物在畫面上佔哪裡 [左, 右, 上]，沒有就是 null
S.charPos = function(){ return { x:hero.sx, y:hero.top }; };
// 拍立得的比例（寬 / 高）：要跟 css 的 .pol img aspect-ratio 一樣（check 會檢查）
const PHOTO_AR = 36 / 26;
S.PHOTO_AR = PHOTO_AR;   // 山頂時刻拍的照片用同一個比例（game.js topView）
// 構圖：lens 鏡頭焦距倍數（小於 1 是廣角，登山客變小、拍進更多風景）、zw 取景寬度（佔畫面寬的比例）、
//       fx 登山客在照片左右的位置、fy 腳底在照片上下的位置（0 頂、1 底）
const PHOTO_COMPS = [
  { lens:0.55, zw:1, fx:0.5, fy:0.62 },    // 寬景：登山客小小的，多一點天空和遠山（登頂也用這張，山頂標誌拍得進來）
  { lens:0.8, zw:0.8, fx:0.5, fy:0.88 },   // 中景：登山客在正中間
  { lens:0.7, zw:0.75, fx:0.34, fy:0.86 },  // 登山客偏左，右邊留風景
  { lens:0.7, zw:0.75, fx:0.66, fy:0.86 },  // 登山客偏右，左邊留風景
];
// 拍照：先用「這一刻的位置」重畫一格再取畫面（遊戲在背景補進度、或不在登山畫面時，畫布可能是空的 → 拍出全黑）
const SNAP_DPR = 1.5;   // 拍照那一格的解析度至少這麼多倍（自動畫質把畫面降到 1 倍以下時，照片才不會糊）
let snapDpr = 0;
// duo：{ name, pet }＝兩人合照（好友好感 Lv5）：只為這張照片讓這位好友站在登山客旁邊，拍完換回原本的隊友
S.snapshot = function(dist, duo){
  if (!ocv || !curS) return '';
  const F0 = F, keep = mates; ORB.snap = true;   // 拍照一律用原本的視角
  try {
    if (duo) mates = [{ name:String(duo.name || '山友').slice(0, 12), d:Math.max(0, (dist != null ? dist : curS.dist) - 0.4), target:0, rest:false, off:false, still:true, v:0, at:0, pet:PET_H[duo.pet] ? duo.pet : null }];
    if (DPR < SNAP_DPR) { snapDpr = SNAP_DPR; S.resize(); }
    // 構圖依拍照的位置固定挑一種（同一個地方拍，構圖每次一樣）：寬景、中景、登山客偏左／偏右；登頂用寬景把山頂標誌拍進去
    const d = dist != null ? dist : curS.dist, comp = d >= total - 1 ? PHOTO_COMPS[0] : PHOTO_COMPS[Math.abs(Math.round(d / 100) * 7919) % PHOTO_COMPS.length];
    F = F0 * comp.lens;   // 只為這張照片換鏡頭，下面 finally 一定換回來，下一格畫面照舊
    S.render(Object.assign({}, curS, { dt:0, dist:d, frac:d / total }));
    // 照片比例跟相簿拍立得框（css .pol img 的 aspect-ratio）一樣，框裡才不會再被裁掉、只剩頭和背包
    const sw = ocv.width, sh = ocv.height;
    const fx = hero.sx * DPR, fy = hero.sy * DPR, hh = (hero.sy - hero.top) * DPR;   // 腳底位置、身高（畫布像素）
    const need = hh * PHOTO_AR / (sw * (comp.fy - 0.08));                              // 整個人（頭頂留 8%）放得進去的最小寬度比例
    const cw = Math.round(sw * clamp(Math.max(comp.zw, need), 0.4, 1)), ch = Math.min(sh, Math.round(cw / PHOTO_AR));
    const left = clamp(Math.round(fx - comp.fx * cw), 0, sw - cw), top = clamp(Math.round(fy - comp.fy * ch), 0, sh - ch);
    const ow = Math.min(600, cw), oh = Math.round(ow / PHOTO_AR), c = mk(ow, oh), g = c.getContext('2d');
    g.drawImage(ocv, left, top, cw, ch, 0, 0, ow, oh);   // WebGL 畫布：同一段程式裡剛畫完、還沒交給螢幕，讀得到這一格
    // 檢查有沒有畫出東西改讀這張小照片，不讀登山畫面本身：一直從主畫布讀像素，瀏覽器可能把它改成較慢的繪製方式
    const px = g.getImageData(ow >> 1, oh >> 2, 1, 1).data;
    const url = px[3] === 0 ? '' : c.toDataURL('image/jpeg', 0.74);   // 還是沒畫出東西：不要存一張黑照片
    free(c);
    return url;
  } catch (e) { return ''; } finally { ORB.snap = false; F = F0; mates = keep; if (snapDpr) { snapDpr = 0; S.resize(); } }
};
S.SEG = SEG;
})();
