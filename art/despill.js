// 山行小日子：洋紅底的圖去背（唯一的去背算法；art/process.ps1 轉檔、角色繪圖包匯出都用這支）
// 用法：node art/despill.js <原圖> <輸出.webp|.png> [長邊上限]
//   .webp：給遊戲用（縮到上限、存透明 webp）；.png：原尺寸透明 png（給人看、給 Gemini 參考）
//   圖的名字（決定是不是粉紅花的圖）取輸出檔名
// 為什麼在轉檔時做、不在遊戲載入時做：
//   1. 縮小圖時，透明處底下的洋紅色會被平均進邊緣（縮圖不管透明度），先清乾淨再縮，邊緣才不會帶粉紅
//   2. webp 的顏色是兩格兩格共用的，透明處底下留洋紅，壓縮後會滲進旁邊一格；這裡把透明處填成最近的圖的顏色
//   3. 原尺寸的邊緣資訊最多；手機載入時也不用再花時間處理
// 算法：邊緣的每一點都當成「圖的顏色」和「洋紅底 M」照比例混出來的。圖的顏色用兩種候選：
//   F：最近的乾淨點的顏色（帽子的卡其、睡墊的橘），K：這張圖的墨線顏色（細細的墨線常常整條都混到洋紅，旁邊找不到乾淨的墨線）
//   解 C − M ＝ α(F − M) ＋ β(K − M)（最小平方），α＋β ＝ 圖占幾成 → 透明度；顏色把混進去的那份洋紅換回圖的顏色
//   （以前只扣「紅、藍各比綠多的部分」，卡其帽沿、橘色睡墊這種紅多藍少的邊，紅色扣不夠，留一圈粉紅褐色）
//   兩種候選都對不上（例如被畫成淡紫的登山杖）：紅、藍一起扣掉高出綠的部分，變回灰色
'use strict';
const { execFileSync } = require('child_process');

// 真的有粉紅花的圖：圖裡面的粉紅是花，不洗；邊緣照樣解混色（花瓣邊的參考色就是旁邊的花瓣）
// 其他圖裡面的粉紅、紫紅一律當成洋紅染到的洗掉（2026-11-24：草叢的粉紫葉尖是洋紅滲進去的，用「粉紅多不多」自動判斷會把它當成花）
const PINK_ART = /^(bush_rhodo|tree_sakura|plant_melastoma)$/;   // 第 38 批：野牡丹是綠底圖（art/greenkey.js 去背），粉紫花瓣不算洋紅
// 第 38 批最後再洗一次：blue＝藍紫的花留著（藍比紅多 45 以上），紅藍差不多的粉紫（莖、葉縫）拉回灰綠；warm＝紅、橙留著，藍比綠多的一律扣回（虎杖的莖、月桃的莖本來是紅褐、綠）
const POST_WASH = { plant_bluebell:'blue', plant_knotweed:'warm', plant_shellginger:'warm' };
// 葉子細細一片的樹（2026-12-22 第 35 批步道兩旁的樹）：葉尖常常整片混到洋紅，旁邊找不到乾淨的葉子當參考色。
// 這幾張對不上時改成假設「本來是葉子色（紅、藍都不比綠多）」：照洋紅的量扣到紅、藍不再比綠多；只動紅、藍都比綠多的點，紅褐樹幹（藍比綠少）不動
const LEAF_ART = /^(tree_(acacia|bamboo|cedar|redpine|hemlock|fir|maple|trochodendron|hemlock_snow|fir_snow|juniper_snow)|plant_(birdnest|hydrangea|lily|rose|edelweiss|knotweed|shellginger))$/;
const NO_RED_ART = /^tree_bamboo$/;
const GREEN_ART = /^(tree_(acacia|bamboo|cedar|redpine|hemlock|fir|trochodendron|hemlock_snow|fir_snow)|plant_birdnest)$/;   // 5a 只取綠葉當參考色的圖（相思樹葉尖旁邊是粉褐色細枝，取到它葉尖還是粉褐）；楓香取旁邊乾淨的紅葉   // 整張沒有紅褐色的圖（竹叢：竹竿、葉子都是黃綠）：最後紅比綠多的點一律拉回黃綠（參考色本身被洋紅染成鮭魚粉時，上面的解混色洗不掉）
const LEAF_S = 10;    // 葉子的圖：min(紅, 藍) − 綠 超過這個才當成混到洋紅
// 參數（判斷用的門檻只寫在這裡；像素數以 Gemini 原圖尺寸算）
const BG = 60;        // 跟洋紅底的距離小於這個：就是底，直接透明
const CLEAN_S = 12;   // min(紅, 藍) − 綠 不超過這個：沒有洋紅味（紅格子襯衫、紅安全帽藍很少，不會被當成洋紅）
const CLEAN_D = 150;  // 乾淨的點也要離洋紅底夠遠
const BAND = 5;       // 離底幾像素內算邊緣（只有邊緣會變透明）
const REACH = 8;      // 邊緣的點往內最多找幾像素的乾淨點
const RIM = 4;        // 最外面幾圈：一律解混色、不當參考色（看起來不紫也常混了一點洋紅）
const HOLE_S = 40;    // 圖裡面 min(紅, 藍) − 綠 超過這個：是洋紅透出來（縫隙、光暈），照邊緣的方法解混色
const WARM = 0.5;     // 對不上時假設的顏色：藍比綠少的量 ≥ 紅比綠多的量 × WARM
const FIT = 40;     // 混色算出來跟實際顏色差多少以內才算對得上
const PAD = 16;       // 透明處離圖幾像素內填圖的顏色（縮成 720 寬時，縮圖會用到原圖周圍十來個像素）

function clean(d, w, h, pink, leafArt, green){
  const N = w * h;
  const sOf = i => Math.min(d[i], d[i + 2]) - d[i + 1];
  // 1. 洋紅底的實際顏色：四周邊框上像洋紅的點平均（Gemini 的洋紅常常不是純 #FF00FF）
  let mr = 0, mg = 0, mb = 0, mn = 0;
  const eb = Math.max(4, Math.round(Math.min(w, h) * 0.02));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (x >= eb && x < w - eb && y >= eb && y < h - eb) continue;
    const i = (y * w + x) * 4;
    if (d[i] > 120 && d[i + 2] > 120 && sOf(i) > 80) { mr += d[i]; mg += d[i + 1]; mb += d[i + 2]; mn++; }
  }
  const M = mn > 100 ? [mr / mn, mg / mn, mb / mn] : [255, 0, 255];
  const dm = i => Math.hypot(d[i] - M[0], d[i + 1] - M[1], d[i + 2] - M[2]);
  const spill = i => Math.max(0, Math.min((d[i] - d[i + 1]) / (M[0] - M[1]), (d[i + 2] - d[i + 1]) / (M[2] - M[1])));
  const raw = leafArt ? new Float32Array(N) : null; if (raw) for (let p = 0; p < N; p++) raw[p] = spill(p * 4);   // 原圖每一點混了幾成洋紅（5a 用）
  // 2. 底：離洋紅很近的點。dist：離底幾像素（BAND＋1 以上算圖裡面）
  const dist = new Uint8Array(N), q = new Int32Array(N); let qh = 0, qt = 0;
  for (let p = 0; p < N; p++) {
    if (d[p * 4 + 3] <= 8 || dm(p * 4) < BG) { dist[p] = 0; q[qt++] = p; } else dist[p] = 255;
  }
  while (qh < qt) {
    const s = q[qh++], k = dist[s] + 1, sx = s % w; if (k > BAND + 1) continue;
    if (sx > 0 && dist[s - 1] > k) { dist[s - 1] = k; q[qt++] = s - 1; }
    if (sx < w - 1 && dist[s + 1] > k) { dist[s + 1] = k; q[qt++] = s + 1; }
    if (s >= w && dist[s - w] > k) { dist[s - w] = k; q[qt++] = s - w; }
    if (s < N - w && dist[s + w] > k) { dist[s + w] = k; q[qt++] = s + w; }
  }
  // 3. 乾淨的點（沒有洋紅味）；墨線顏色 K ＝ 邊緣附近乾淨的深色點平均
  //    最外面 RIM 圈的點就算看起來不紫，也常混了一點洋紅（卡其＋洋紅＝粉紅褐，藍還是比綠少），所以不拿來當參考色、一律解混色
  const has = new Uint8Array(N), F = new Float32Array(N * 3), ok = new Uint8Array(N);
  let kr = 0, kg = 0, kb = 0, kn = 0;
  for (let p = 0; p < N; p++) {
    const i = p * 4; if (!dist[p]) continue;
    if (d[i + 3] > 240 && dm(i) > CLEAN_D && (sOf(i) <= CLEAN_S || (pink && dist[p] > BAND))) {
      ok[p] = 1;
      if (dist[p] <= BAND + 1 && d[i] + d[i + 1] + d[i + 2] < 180) { kr += d[i]; kg += d[i + 1]; kb += d[i + 2]; kn++; }
    }
  }
  const K = kn > 50 ? [kr / kn, kg / kn, kb / kn] : [40, 32, 30];
  // 4. 參考色 F：一圈一圈往外傳，取旁邊已經有 F 的點的平均（最近的乾淨顏色）
  //    先從裡面（離底 RIM 圈以外）的乾淨點傳；細的東西（草葉、登山杖）裡面沒有這種點，再從最外圈的乾淨點補傳
  const grow = front => {
    for (let k = 0; k < REACH && front.length; k++) {
      const next = [];
      for (const s of front) {
        const sx = s % w;
        for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) {
          const p = s + v * w + u; if (sx + u < 0 || sx + u >= w || p < 0 || p >= N || has[p] || !dist[p]) continue;
          has[p] = 2; next.push(p);
        }
      }
      for (const p of next) {
        const px = p % w; let r = 0, g = 0, b = 0, n = 0;
        for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) {
          const s = p + v * w + u; if (px + u < 0 || px + u >= w || s < 0 || s >= N || has[s] !== 1) continue;
          r += F[s * 3]; g += F[s * 3 + 1]; b += F[s * 3 + 2]; n++;
        }
        F[p * 3] = r / n; F[p * 3 + 1] = g / n; F[p * 3 + 2] = b / n;
      }
      for (const p of next) has[p] = 1;
      front = next;
    }
  };
  const seed = deep => { const fr = []; for (let p = 0; p < N; p++) if (ok[p] && !has[p] && (dist[p] > RIM) === deep) { has[p] = 1; const i = p * 4; F[p * 3] = d[i]; F[p * 3 + 1] = d[i + 1]; F[p * 3 + 2] = d[i + 2]; fr.push(p); } return fr; };
  grow(seed(true));
  grow(seed(false));
  // 5. 解混色
  const kv = [K[0] - M[0], K[1] - M[1], K[2] - M[2]], kk = kv[0] * kv[0] + kv[1] * kv[1] + kv[2] * kv[2];
  const set = (i, r, g, b) => { d[i] = Math.max(0, Math.min(255, Math.round(r))); d[i + 1] = Math.max(0, Math.min(255, Math.round(g))); d[i + 2] = Math.max(0, Math.min(255, Math.round(b))); };
  const cover = a => Math.max(0, Math.min(1, (a - 0.06) / 0.88));
  // 暖色假設：圖本來的顏色是「暖色或灰色」——紅比綠多多少，藍就至少比綠少 WARM 倍那麼多（卡其、橘、褐、灰都是；粉紅、紫不是）
  // 紅比綠多、又不合這個假設的點（粉紅、珊瑚色：洋紅混進卡其、橘色光暈）：扣掉剛好讓它變回暖色的洋紅量 t，顏色 ＝ (C − t·M)/(1−t)；alpha 為真時透明度也 ×(1−t)
  const warm = (i, alpha) => {
    if (d[i] <= d[i + 1]) return false;   // 綠比紅多（綠葉、藍天）：不是暖色，不套
    const t = Math.min(0.95, ((d[i + 2] - d[i + 1]) + WARM * (d[i] - d[i + 1])) / ((M[2] - M[1]) + WARM * (M[0] - M[1])));
    if (t <= 0) return false;
    set(i, (d[i] - t * M[0]) / (1 - t), (d[i + 1] - t * M[1]) / (1 - t), (d[i + 2] - t * M[2]) / (1 - t));
    if (alpha) d[i + 3] = Math.round(d[i + 3] * cover(1 - t));
    return true;
  };
  // 葉子色假設（只給 LEAF_ART）：扣掉剛好讓紅、藍都不比綠多的洋紅量 t
  const leaf = (i, alpha) => {
    if (sOf(i) <= LEAF_S) return false;
    const t = Math.min(0.95, Math.max((d[i] - d[i + 1] - 8) / (M[0] - M[1] - 8), (d[i + 2] - d[i + 1]) / (M[2] - M[1])));
    if (t <= 0) return false;
    set(i, (d[i] - t * M[0]) / (1 - t), (d[i + 1] - t * M[1]) / (1 - t), (d[i + 2] - t * M[2]) / (1 - t));
    if (alpha) d[i + 3] = Math.round(d[i + 3] * cover(1 - t));
    return true;
  };
  const tint = (i, alpha) => leafArt ? (leaf(i, alpha) || warm(i, alpha)) : warm(i, alpha);
  let fit = 0, gray = 0;
  for (let p = 0; p < N; p++) {
    const i = p * 4;
    if (!dist[p]) { d[i + 3] = 0; continue; }
    const s = sOf(i), edge = dist[p] <= BAND;
    if (ok[p] && dist[p] > RIM) continue;                     // 乾淨的點（最外圈以外）不動
    // 圖裡面：洋紅味很重的（葉子縫、光暈透出洋紅底）跟邊緣一樣解混色；淡淡的只洗顏色、不變透明（紅格子襯衫的暗處不會被挖洞）
    // 粉紅花的圖裡面是花，不動
    if (!edge && (pink || s <= HOLE_S)) { if (!pink) tint(i, false); continue; }
    // 圖的顏色用 F、K、F＋K 三種候選，取混出來最接近實際顏色的
    const c0 = d[i] - M[0], c1 = d[i + 1] - M[1], c2 = d[i + 2] - M[2];
    const ck = c0 * kv[0] + c1 * kv[1] + c2 * kv[2];
    const fv = has[p] ? [F[p * 3] - M[0], F[p * 3 + 1] - M[1], F[p * 3 + 2] - M[2]] : [0, 0, 0];
    const ff = fv[0] * fv[0] + fv[1] * fv[1] + fv[2] * fv[2];
    const cands = [[0, ck / kk]];
    if (ff > 1600) {
      const cf = c0 * fv[0] + c1 * fv[1] + c2 * fv[2], fk = fv[0] * kv[0] + fv[1] * kv[1] + fv[2] * kv[2], det = ff * kk - fk * fk;
      cands.push([cf / ff, 0]);
      if (det > 1e-3 * ff * kk) cands.push([(cf * kk - ck * fk) / det, (ff * ck - fk * cf) / det]);
    }
    let best = null;
    for (const cd of cands) {
      let [al, be] = cd; if (al < 0 || be < 0 || al + be <= 0) continue;
      if (al + be > 1) { const t = al + be; al /= t; be /= t; }
      const err = Math.hypot(c0 - al * fv[0] - be * kv[0], c1 - al * fv[1] - be * kv[1], c2 - al * fv[2] - be * kv[2]);
      if (!best || err < best.err) best = { al, be, err };
    }
    if (best && best.err <= FIT) {
      // 圖的顏色 G ＝ (αF＋βK)/(α＋β)；把 (1−α−β) 份洋紅換成 G，透明度 ＝ α＋β
      const a = best.al + best.be, t = 1 - a;
      for (let c = 0; c < 3; c++) d[i + c] = Math.max(0, Math.min(255, Math.round(d[i + c] + t * ((best.al * (fv[c] + M[c]) + best.be * K[c]) / a - M[c]))));
      d[i + 3] = Math.round(d[i + 3] * cover(a));
      if (!pink) tint(i, false);   // 參考色本身帶一點粉（例如最外圈的乾淨點）：顏色再洗一次
      fit++;
    } else if (pink) {
      // 粉紅花的圖對不上：紅藍差很多的是花瓣，不動；紅藍差不多的照洋紅的量變透明一點
      if (s > 0 && Math.abs(d[i] - d[i + 2]) <= 40) { d[i + 3] = Math.round(d[i + 3] * cover(1 - spill(i))); gray++; }
    } else if (tint(i, true)) gray++;   // 對不上（被畫成淡紫的登山杖、光暈透出洋紅底，旁邊沒有同色的乾淨點）
  }
  // 5b. 雜點：跟圖不相連、又小又淡的一小團（Gemini 右下角浮水印、底邊壓縮痕跡去背後的殘渣）整團變透明
  //    留著的話遊戲裁透明邊（art.js bounds）會把它算進圖的範圍：2026-11-24 選中的分頁木牌右下角 1 顆雜點，整張沒裁到、木框縮小偏左上
  //    圖裡真的要的小東西（花瓣、光點）都畫得很實，最淡的也比 SPECK_A 濃，不會被清掉
  // 5a. 葉子細的樹（LEAF_ART）：邊緣一圈的顏色往樹內側取（2026-12-22 主控：相思樹葉尖一圈粉紅褐色，夏天看起來像枯葉）
  //    葉尖整片混到洋紅，上面解混色時參考色本身也帶粉，解出來是粉紅褐色。改成：原圖混到洋紅的點（不管在邊緣還是葉縫），
  //    （綠樹另外：邊緣的粉橘亮邊、樹冠裡粉紅褐的墨線和細枝，也換成附近葉子的顏色）顏色換成附近原圖沒混到洋紅的點的平均顏色（亮度照原本的點），透明度不動。楓香附近乾淨的點是紅的就取紅；樹幹的紅褐（藍比綠少）不算混到洋紅
  const inside = leafArt ? edgeFromInside(d, w, h, raw, green, dist) : 0;
  if (leafArt === 2) for (let i = 0; i < d.length; i += 4) if (d[i + 3] && d[i] > d[i + 1] + 8) { d[i] = d[i + 1] + 8 + Math.round((d[i] - d[i + 1] - 8) * 0.15); if (d[i + 2] > d[i + 1]) d[i + 2] = d[i + 1]; }
  speck(d, w, h);
  // 6. 透明處的顏色：靠近圖的 PAD 像素內填成最近的圖的顏色（縮圖、webp 壓縮把透明處混進邊緣時，混進來的是圖自己的顏色，不是洋紅）；
  //    更遠的填黑（縮圖碰不到，整片同色 webp 也比較小）
  qh = qt = 0;
  const far = new Uint8Array(N);
  for (let p = 0; p < N; p++) if (d[p * 4 + 3]) { far[p] = 1; q[qt++] = p; } else { const i = p * 4; d[i] = d[i + 1] = d[i + 2] = 0; }
  while (qh < qt) {
    const s = q[qh++], sx = s % w, si = s * 4; if (far[s] > PAD) continue;
    for (const p of [sx > 0 ? s - 1 : -1, sx < w - 1 ? s + 1 : -1, s - w, s + w]) {
      if (p < 0 || p >= N || far[p]) continue;
      far[p] = far[s] + 1; const i = p * 4; d[i] = d[si]; d[i + 1] = d[si + 1]; d[i + 2] = d[si + 2]; q[qt++] = p;
    }
  }
  return { M:M.map(Math.round), K:K.map(Math.round), pink:!!pink, fit, gray, inside };
}

const SPECK_N = 2000;   // 一團不到這麼多像素（原圖尺寸）……
const SPECK_A = 160;    // ……而且最濃的一點也不到這個透明度：當成雜點
// 相連（八方向）的不透明點分團，小又淡的整團清成透明；回傳清掉幾團（tools/artscan.js 用同一套判斷檢查輸出的圖）
const IN_R = 12, IN_R2 = 32, IN_N = 6, IN_T = 0.03, IN_C = 0.02, IN_L = 85, IN_K = 70;   // 往附近找多遠（像素，找不到夠多點再放大）、至少幾點、原圖混到幾成洋紅才換、幾成以下算乾淨、比這個暗的不當參考（墨線）、比這個暗的點只取一半顏色（墨線、細枝）
// 參考色兩層：先找附近的綠葉（green 的圖才有這層），找不到再找附近任何乾淨的點（樹幹、楓香的紅葉）。紫紅的點（藍比綠多）不當參考
// 粉橘、鮭魚色：色相 330～30 度、紅比綠多 25 以上、夠鮮豔、夠亮
const leafHue = (r, g, b) => { const mx = Math.max(r, g, b), c = mx - Math.min(r, g, b); if (c < 0.12 * mx || mx === b) return false; const hh = mx === r ? 60 * (g - b) / c : 120 + 60 * (b - r) / c; return hh >= 38 && hh <= 160; };   // 色相 38～160 度：黃到綠
const mauve = (r, g, b) => r >= 90 && r - g >= 20 && b >= g - 8;   // 粉紅褐、紫褐（紅比綠多、藍跟綠差不多）：Gemini 把相思樹葉尖的墨線、細枝畫成這個色，在綠葉裡看起來粉粉的
const IN_CROWN = 60;   // 圖裡面的粉紅褐點：附近（IN_R 內）至少這麼多葉子色的點（在樹冠裡）才換，樹幹的紅褐不動
const salmon = (r, g, b) => { const mx = Math.max(r, g, b), c = mx - Math.min(r, g, b); return mx === r && mx >= 140 && c >= 0.25 * mx && r - g >= 25 && b >= g - 0.45 * (r - g); };
function edgeFromInside(d, w, h, raw, green, dist){
  const W1 = w + 1, sz = W1 * (h + 1), mk = () => [0, 1, 2, 3].map(() => new Float64Array(sz)), SG = mk(), SA = mk();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x, i = p * 4, o = (y + 1) * W1 + x + 1;
    const ok = raw[p] <= IN_C && d[i + 3] > 200 && 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2] > IN_L && d[i + 2] <= d[i + 1] + 4;   // 原圖沒混到洋紅、不透明、不是墨線、不紫
    const gr = ok && green && leafHue(d[i], d[i + 1], d[i + 2]);   // 葉子色：黃到綠（向陽那一面的葉子是暖黃綠，紅比綠多一點也算）
    for (let c = 0; c < 4; c++) {
      const v = c < 3 ? d[i + c] : 1;
      SA[c][o] = (ok ? v : 0) + SA[c][o - 1] + SA[c][o - W1] - SA[c][o - W1 - 1];
      SG[c][o] = (gr ? v : 0) + SG[c][o - 1] + SG[c][o - W1] - SG[c][o - W1 - 1];
    }
  }
  const box = (S, x, y, r, c) => { const x0 = Math.max(0, x - r), y0 = Math.max(0, y - r), x1 = Math.min(w, x + r + 1), y1 = Math.min(h, y + r + 1);
    return S[c][y1 * W1 + x1] - S[c][y0 * W1 + x1] - S[c][y1 * W1 + x0] + S[c][y0 * W1 + x0]; };
  const lum = (r, g, b) => 0.3 * r + 0.59 * g + 0.11 * b;
  let n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x, i = p * 4; if (!d[i + 3]) continue;
    const warmEdge = green && raw[p] < IN_T && (dist[p] <= BAND ? salmon(d[i], d[i + 1], d[i + 2]) : mauve(d[i], d[i + 1], d[i + 2]));   // 綠樹邊緣畫成粉橘色的亮邊（Gemini 畫的右上方暖色亮邊，在綠葉上看起來像枯掉的粉紅褐葉尖）：只在附近有綠葉時換成葉子色
    if (raw[p] < IN_T && !warmEdge) continue;
    let S = null, r = 0, cnt = 0;
    for (const [T, rr, need] of (warmEdge ? [[SG, IN_R, dist[p] <= BAND ? IN_N : IN_CROWN]] : green ? [[SG, IN_R], [SG, IN_R2], [SA, IN_R], [SA, IN_R2]] : [[SA, IN_R], [SA, IN_R2]])) { cnt = box(T, x, y, rr, 3); if (cnt >= (need || IN_N)) { S = T; r = rr; break; } }
    if (!S) continue;
    const ar = box(S, x, y, r, 0) / cnt, ag = box(S, x, y, r, 1) / cnt, ab = box(S, x, y, r, 2) / cnt;
    const L0 = lum(d[i], d[i + 1], d[i + 2]), k = Math.max(0.25, Math.min(1.4, L0 / Math.max(1, lum(ar, ag, ab)))), m = L0 < IN_K ? 0.5 : 1;   // 暗的點（墨線、細枝）只取一半的顏色，另一半是同亮度的暗褐灰：綠樹變深橄欖、楓香變深紅褐，不會變成鮮綠或粉紅的線
    const br = [L0 * 1.12, L0, L0 * 0.78];   // 暗的點另一半用暗褐灰（藍比綠少，不會偏粉紫）
    for (let c = 0; c < 3; c++) d[i + c] = Math.min(255, Math.round([ar, ag, ab][c] * k * m + br[c] * (1 - m)));
    n++;
  }
  return n;
}

function speck(d, w, h, dry){
  const N = w * h, lab = new Uint8Array(N), q = new Int32Array(N); let gone = 0;
  for (let p = 0; p < N; p++) {
    if (lab[p] || !d[p * 4 + 3]) continue;
    let qt = 0, qh = 0, am = 0; q[qt++] = p; lab[p] = 1;
    while (qh < qt && qt <= SPECK_N) {
      const s = q[qh++], x = s % w, y = (s - x) / w; if (d[s * 4 + 3] > am) am = d[s * 4 + 3];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
        const t = Y * w + X; if (!lab[t] && d[t * 4 + 3]) { lab[t] = 1; q[qt++] = t; }
      }
    }
    if (qt > SPECK_N) {   // 大團（圖本身）：剩下沒走完的點標起來就好，不用再數
      while (qh < qt) { const s = q[qh++], x = s % w, y = (s - x) / w;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const t = Y * w + X; if (!lab[t] && d[t * 4 + 3]) { lab[t] = 1; q[qt++] = t; } } }
      continue;
    }
    for (let k = 0; k < qt; k++) if (d[q[k] * 4 + 3] > am) am = d[q[k] * 4 + 3];
    if (am >= SPECK_A) continue;
    gone++; if (!dry) for (let k = 0; k < qt; k++) d[q[k] * 4 + 3] = 0;
  }
  return gone;
}
function probe(f){
  const o = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', f]).toString().trim().split(',');
  return [+o[0], +o[1]];
}
function decode(f, w, h){
  return execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer:w * h * 4 + (1 << 20) });
}
function run(inp, out, max){
  const [w, h] = probe(inp), d = decode(inp, w, h);
  const name = require('path').basename(out).replace(/\.[a-z]+$/i, '');
  const info = clean(d, w, h, PINK_ART.test(name), NO_RED_ART.test(name) ? 2 : LEAF_ART.test(name), GREEN_ART.test(name));
  const pw = POST_WASH[name]; if (pw) for (let i = 0; i < d.length; i += 4) { if (!d[i + 3]) continue; const r = d[i], g = d[i + 1], b = d[i + 2];
    if (pw === 'blue') { if (r > g + 6 && b > g + 6 && b < r + 45) { d[i] = g + Math.round((r - g) * 0.15); d[i + 2] = g + Math.round((b - g) * 0.15); } }
    else if (b > g) { d[i + 2] = g; if (r > g + 6 && r - g < (b - g) * 2.2) d[i] = g + Math.round((r - g) * 0.6); } }
  const args = ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', w + 'x' + h, '-i', '-'];
  // webp：縮圖後透明度只留 16 階（幾乎不透明的算全不透明、幾乎透明的算全透明）。邊緣是柔的，透明度一格一格的值很多，
  // webp 的透明度是無損存的，不分階的話每張大三成；16 階在手機上看不出差別
  if (!/\.webp$/i.test(out)) { args.push(out); execFileSync('ffmpeg', args, { input:d, maxBuffer:1 << 24 }); return info; }
  args.push('-vf', `scale='min(${max || 720},iw)':-2,lutrgb=a='if(gte(val,240),255,if(lte(val,10),0,round(val/17)*17))'`, '-c:v', 'libwebp');
  // webp 壓縮自己也會冒出洋紅點（2026-12-17 奇萊主峰的章：原圖解乾淨了，紅線旁邊壓出一格 2×2 的粉紫）。存完解開來數，有就把畫質往上調重存，到沒有為止
  writeWebp(args, d, out);
  return info;
}
// 洋紅＝不透明度 ≥ 8、紅和藍都比綠多 40 以上、紅藍差不到 60（tools/artscan.js 的檢查也用這一支，兩邊數的一定一樣）
const isMagenta = (r, g, b, a) => a >= 8 && r - g > 40 && b - g > 40 && Math.abs(r - b) < 60;
function magentaCount(f){ const [w, h] = probe(f), px = decode(f, w, h); let n = 0; for (let i = 0; i < px.length; i += 4) if (isMagenta(px[i], px[i + 1], px[i + 2], px[i + 3])) n++; return n; }
const WEBP_Q = [82, 90, 96, 'lossless'];   // webp 畫質：平常 82；壓出洋紅點的那張才往上調
// 存 webp 只走這一支（去背後縮圖、art/trim.js 裁透明邊後重存）：args 是 ffmpeg 到 -c:v libwebp 為止的參數，px 是要餵進去的像素
function writeWebp(args, px, out){
  const pink = PINK_ART.test(require('path').basename(out).replace(/\..*$/, ''));
  for (const q of WEBP_Q) {
    execFileSync('ffmpeg', args.concat(q === 'lossless' ? ['-lossless', '1'] : ['-quality', String(q)], ['-f', 'webp', out]), { input:px, maxBuffer:1 << 24 });
    if (pink || !magentaCount(out)) break;
  }
}
module.exports = { clean, run, speck, PINK_ART, LEAF_ART, magentaCount, writeWebp };
if (require.main === module) {
  const [inp, out, max] = process.argv.slice(2);
  if (!inp || !out) { console.error('用法：node art/despill.js <原圖> <輸出.webp|.png> [長邊上限]'); process.exit(1); }
  console.log(JSON.stringify(run(inp, out, +max || 0)));
}
