// 山行小日子：美術圖分組——每個畫面要解開哪些圖（只寫在這裡）
// js/art.js 照這裡決定要解開、要釋放哪些圖；tools/check.js 照這裡算每個畫面最多佔多少記憶體（iPhone 記憶體那條規則）
// 2026-11-24：以前開遊戲就把 157 張圖全部解開（約 470 MB），iPhone 很燙、很耗電，還差一點就整頁當掉。
// 現在只解開「現在這個畫面」用得到的圖，離開那個畫面一分鐘後放掉（登山客走路、爬階梯一直留著，每個畫面都看得到）
(function(){
'use strict';
const SX = window.SX = window.SX || {};
const G = SX.ART_GROUPS = {};
// 一直留著、不釋放：登山客平常走路、爬階梯（登山畫面、廣場都在畫）
G.WARM = /^hiker_(step8|stairs16)$/;
// 也會在網頁上顯示（<img>、樣式表、日記小圖示、新手教學）的圖：裁掉透明邊的版本只做一次存起來，
// 不在這個畫面也拿得到（js/art.js 的 A.url）。新的圖要放進網頁（SX.art.img / url）就加在這裡（tools/check.js 會檢查）
G.HTML = /^(gear_|gearme_|icon_coin$|face_|pet_[a-z]+_face$|emo_|wx_|icon_lock$|cairn$|hut_|note_|deck_view$|bench$|treasure_box$|hiker_walk$|sign_wood$|summit_marker$|map_pin$|zk_|item_)/;   // zk_ 圖鑑小圖、item_ 收集品（樹枝、紅檜香枝、緞帶、營火）
// 不畫在畫布上的圖：開遊戲的讀取畫面小柴犬（css 直接用檔案）、寵物大頭照（只在網頁上）
G.NONE = /^(shiba_run$|pet_[a-z]+_face$|zk_|item_cedar$|hiker3d_face_)/;   // zk_ 圖鑑小圖、紅檜香枝只在背包、圖鑑頁；hiker3d_face_ 全 3D 登山客的五官（js/full3d.js 自己讀）
// 地圖：立體地圖、雲、路標、鎖頭、右上天氣小圖、登山口的人（下雨穿雨衣）＋帶著的寵物走路圖
const MAP = /^(map_|icon_lock$|wx_|hiker_(rain_)?walk$)/;
// 山友大廳：廣場背景、面向鏡頭／往旁邊走的人、坐下和打招呼的動作、頭上的表情
const LOBBY = /^(plaza_bg$|emo_|hiker_(front|side)_|hiker_(back_sit|bow|cheer|wave|hop4|rest)$)/;
// 登山畫面：除了只在地圖、大廳用的圖以外全部（路旁的景物、地面、天空、登山客所有動作、狀態臉、天氣小圖、疊石小遊戲的石頭）
// 天空四張都要：霧色是用四個時段天空圖地平線的顏色算的（trail.js setHaze），少一張霧色就變了
// 同山的山友打招呼會用廣場那套背對鏡頭的揮手、鞠躬、歡呼（trail.js drawMates），所以那幾張登山畫面也要
// 只有某些山才畫的圖（山腰步道、特殊路面、山屋…）也在這組，但只在那些山解開：看下面的 MT
const NOT_CLIMB = /^(map_|plaza_bg$|emo_|icon_lock$|hiker_(front|side)_|hiker_(rain_)?walk$)/;
// 寵物的圖：pet_<寵物>_…，柴犬還有第一批的 shiba_walk、shiba_sit；只解開帶著的寵物（和登山畫面上隊友帶的寵物）
const PET = /^pet_([a-z]+)_|^(shiba)_(walk|sit)$/;
// 雨衣版：只在下雨（或快要下雨）時解開
const RAIN = /_rain_/;
// 只有某些山才畫的圖（登山畫面）：[哪些圖, 這座山要不要]。沒列在這裡的圖每座山都解開。
// 「這座山要不要」只看山的資料（js/data.js：theme、路線地標、SX.TRAIL 的位置表），跟 js/trail.js 決定畫不畫看的是同一份
// 新圖只有某些山用：加一行在這裡；條件寫不出來（要看路旁植物實際種了什麼）就不要加，每座山都解開最保險
const th = (m, k) => !!(m.theme && m.theme[k]), road = m => (m.theme && m.theme.trail) || 'dirt';
const TR = k => (SX.TRAIL && SX.TRAIL[k]) || {};
const surf = (m, k) => (TR('SURF_RUN')[m.id] || []).some(r => r.k === k);
// 路旁地標（SX.TRAIL.LANDMARK）：這座山放不放得到這個地標
const lmOn = (m, L) => (!L.peak || m.id === L.peak) && (!L.wp || (m.waypoints || []).some(w => L.wp.indexOf(w.name) >= 0)) && (!L.rail || !!TR('RAILBED')[m.id])
  && (!L.ridge || !!TR('RIDGE_RUN')[m.id]) && (!L.surf || surf(m, L.surf)) && (L.log == null || !!TR('LOG_RUN')[m.id]);
const lmArt = (m, id) => { const LM = TR('LANDMARK'); for (const k in LM) if (LM[k].art === id && lmOn(m, LM[k])) return true; return false; };
// 林相的樹（第 35 批）：照 js/trail.js FT_BAND 的海拔帶，這座山從登山口到山頂（前後各多算 FOREST_MIX 公尺，換帶交界會打散）碰得到那一帶才要。楓香只在中低海拔
const FOREST_MIX = 240, FOREST = { acacia:[0, 500], bamboo:[0, 1500], cedar:[500, 2500], redpine:[1500, 3100], hemlock:[2500, 3100], fir:[3100, 3500], maple:[0, 1800], cyathea:[0, 1500], snag:[2500, 3500], juniper:[3500, 1e9] };   // 筆筒樹、白木林、圓柏原本每座山都解開，林相照海拔分帶後也只有碰得到那一帶的山才用（省下的記憶體抵掉新的樹）
const forestOn = (m, id) => { const r = FOREST[id.slice(5)], lo = Math.min(m.startAlt || 0, m.alt || 0), hi = Math.max(m.startAlt || 0, m.alt || 0); return !!r && lo < r[1] + FOREST_MIX && hi > r[0] - FOREST_MIX; };
// 只在用得到的山才下載（進遊戲後背景先下載別的畫面的圖時跳過這幾張，js/art.js idleWork）
G.ONDEMAND = /^(tree_(acacia|bamboo|cedar|redpine|hemlock|fir|maple|trochodendron|hemlock_snow|fir_snow|juniper_snow)|plant_[a-z]+)$/;
// 第 38 批：路旁的花草（js/data.js SX.FLORA）只在登山口到山頂碰得到那個海拔、而且這個月會開（SX.nowMonth，遊戲的月份）才下載；
//   鐵杉、冷杉、圓柏的積雪圖：會積雪的山（theme.snow）而且碰得到那種樹；昆欄樹：七星山和霧林的山（theme.bigtree）碰得到 1500～2500 公尺
const floraOn = (m, id) => { const F = (SX.FLORA || []).find(f => 'plant_' + f.k === id); if (!F) return false; const lo = Math.min(m.startAlt || 0, m.alt || 0), hi = Math.max(m.startAlt || 0, m.alt || 0), mon = SX.nowMonth ? SX.nowMonth() : new Date().getMonth() + 1;
  for (let a = Math.max(lo, F.lo); a <= Math.min(hi, F.hi); a += 50) if (SX.floraOn(F, a, mon)) return true; return SX.floraOn(F, Math.min(hi, F.hi), mon) && hi >= F.lo && lo <= F.hi; };
const MT = [
  [/^plant_[a-z]+$/, floraOn], [/^tree_(hemlock|fir|juniper)_snow$/, (m, id) => th(m, 'snow') && forestOn(m, id.replace('_snow', ''))],
  [/^tree_trochodendron$/, m => m.id === 'qixing' || (th(m, 'bigtree') && Math.min(m.startAlt || 0, m.alt || 0) < 2500 + FOREST_MIX && Math.max(m.startAlt || 0, m.alt || 0) > 1500 - FOREST_MIX)],
  [/^tree_(acacia|bamboo|cedar|redpine|hemlock|fir|maple)$/, forestOn], [/^tree_(cyathea|snag|juniper)$/, forestOn],
  [/^tree_pine_snow$/, m => th(m, 'snow')], [/^tree_big$/, m => th(m, 'bigtree')], [/^tree_sakura$/, m => th(m, 'sakura')], [/^rock_sulfur$/, m => th(m, 'steam')],
  [/^waterfall$/, m => !th(m, 'alpine')],
  [/^(ground_dirt_leaf|ground_gravel|canopy_branch|rock_wall_slope)$/, m => th(m, 'contour')],   // 山腰步道（陡降邊的高草 grass_tall_slope 每座山都用：稜線邊緣也種）
  [/^ground_dirt$/, m => road(m) === 'dirt'], [/^ground_stone$/, m => road(m) === 'stairs'], [/^ground_scree$/, m => road(m) === 'scree'],   // 路面：一座山一種
  [/^ground_steps$/, m => road(m) !== 'stairs'], [/^ground_stone_moss$/, m => road(m) === 'stairs' && !th(m, 'alpine')],
  [/^ground_riser_stone$/, m => road(m) === 'stairs'], [/^ground_riser_wood$/, m => road(m) !== 'stairs' && road(m) !== 'scree'],
  [/^ground_rail$/, m => !!TR('RAILBED')[m.id]], [/^chain_post$/, m => !!TR('CHAIN')[m.id]],   // 舊鐵道枕木路、鐵鍊
  [/^ground_bridge$/, m => surf(m, 'bridge') || surf(m, 'stream')], [/^(ground_stream|stream_bridge)$/, m => surf(m, 'stream')],   // 特殊路面
  [/^ground_boulder$/, m => surf(m, 'boulder')], [/^ground_susp$/, m => surf(m, 'susp')],
  [/^(redgirl_back|item_ribbon)$/, m => SX.REDGIRL.mountains.includes(SX.groupOf(m.id))],   // 紅衣小女孩：只在她出現的那幾座山
  [/^(hut_[a-z0-9]+|shrine_small|weather_station|rail_axle|rail_broken|ridge_rock|boulder_[abc]|stream_rocks|susp_tower|log_cross2?)$/, lmArt]   // 只當路旁地標用的圖
];
// 這張是不是「只有某些山才畫」的圖
G.mtOnly = id => MT.some(r => r[0].test(id));
// 這座山要不要這張圖（m：SX.M 的那座山；沒給就當作要）
G.mtOn = (id, m) => !m || MT.every(r => !r[0].test(id) || r[1](m, id));
G.SCREENS = ['map', 'lobby', 'climb'];
// 這張圖在這個畫面要不要解開；pets：要哪些寵物的圖，rain：要不要雨衣版，mt：登山畫面是哪座山（沒給＝每座山的圖都要）
G.on = function(screen, id, pets, rain, mt){
  if (G.WARM.test(id)) return true;
  if (G.NONE.test(id)) return false;
  if (RAIN.test(id) && !rain) return false;
  const pm = id.match(PET);
  if (pm) { if ((pets || []).indexOf(pm[1] || pm[2]) < 0) return false; return screen === 'map' ? /_walk$/.test(id) : screen === 'climb'; }
  if (screen === 'map') return MAP.test(id);
  if (screen === 'lobby') return LOBBY.test(id);
  if (screen === 'climb') return !NOT_CLIMB.test(id) && G.mtOn(id, mt);
  return false;
};
// 這張是不是寵物的圖（是的話回寵物 id）
G.petOf = function(id){ if (G.NONE.test(id)) return null; const pm = id.match(PET); return pm ? pm[1] || pm[2] : null; };
// all：manifest 裡開遊戲會用到的圖名（不含 lazy）；o：{ pets:[寵物 id], rain:true/false, mt:哪座山 }
G.ids = function(screen, all, o){ o = o || {}; return all.filter(id => G.on(screen, id, o.pets || [], !!o.rain, o.mt)); };
})();
