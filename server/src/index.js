// 山行小日子 後端（Cloudflare Workers + D1 + Durable Objects）
// 帳號：訪客暱稱＋裝置上的登入碼（token）。token 同時是換手機用的復原碼，伺服器只存它的雜湊。
// 換手機也可以用「登入名＋密碼」（可選）：伺服器只存密碼的 PBKDF2 雜湊，登入後這支手機拿到自己的 token（sessions 表）。
import { DurableObject } from 'cloudflare:workers';

const MAX_PHOTO = 450 * 1024;      // 單張照片上限（遊戲端已縮到 720px）
const DAILY_PHOTOS = 20;           // 每人每天最多上傳幾張
const FRIEND_MAX = 999;            // 好友上限（唯一的定義；好友清單會把它一起回給遊戲端，遊戲端不另外寫死。測試時可用環境變數 FRIEND_MAX 改小）
const PLAZA_CAP = 50;              // 一個登山口廣場最多幾人
const PLAZA_MAX = 40;              // 最多開到第幾個廣場
const SAY_MAX = 40;                // 廣場說話一次最多幾個字（頭上冒字用；hello 會告訴遊戲端，輸入框照這個限制）
const PARTY_SAVE_MS = 60 * 1000;   // 一起爬：隊友最新進度多久最多存一次（存起來給離線時看；斷線時一定再存一次）
const PACE_MAX = 30;               // 一起爬：遊戲端給的步調最多幾公尺／秒（開發者快速模式約 20 倍，再大就是怪資料）
// 同山遇見山友：同一座山一個房間（mt:山 id），位置只轉給前後 MT_NEAR 公尺內的人（唯一的定義；hello 會告訴遊戲端，遊戲端照這個範圍畫）
// 遊戲端每 10 秒（js/social.js 的 PARTY_STATE_MS）送一次；比 MT_STATE_MIN_MS 還快的直接丟掉。這個房間不寫儲存
const MT_NEAR = 200, MT_STATE_MIN_MS = 5000;
// 心跳：要跟 js/social.js 的 PING／PONG 一字不差。房間用 setWebSocketAutoResponse 直接回 PONG，不叫醒房間、不算錢
const PING = JSON.stringify({ type: 'ping' }), PONG = JSON.stringify({ type: 'pong' });

// ───────── 熱門山每日入園名額 ─────────
// 名額表只寫在這裡（遊戲端打開山的卡片時跟 GET /api/quota 拿）。不在表裡的山一律不限人數。
// 數字照真實世界每天的入園總量，不跟玩家人數縮放。peaks：遊戲裡哪些山（js/data.js 的 id）出發時要佔這個名額
const QUOTA = {
  // 玉山主峰：排雲山莊 136 床（2026-09-01 起由 116 床增加）＋單攻 60 人＝每天 196。來源：udn.com/news/story/7266/9655516
  yushan: { name: '玉山主峰', cap: 196, peaks: ['yushan'] },
  // 嘉明湖（向陽步道：走到嘉明湖、向陽山、三叉山都算）：每天 176。來源：台東林管處較早的總量管制報導 thenewslens.com/article/58242（可能已經過時，要再查新的公告）
  jiaming: { name: '嘉明湖', cap: 176, peaks: ['jiaming', 'xiangyang', 'sancha'] },
  // 雪山主峰：雪山登山口每天 160 人（平日、假日一樣，官方入園總量）。來源：hike.taiwan.gov.tw/bed_1.aspx（宿營地與床位概況）
  xueshan: { name: '雪山主峰', cap: 160, peaks: ['xueshan'] },
};
const QUOTA_OF = {};   // 山 id → 名額代號（由上面的表算出來，不另外寫）
for (const [k, q] of Object.entries(QUOTA)) for (const id of q.peaks) QUOTA_OF[id] = k;
const QUOTA_RL_WINDOW = 10 * 60 * 1000, QUOTA_RL_MAX = 20;   // 登記名額：每人 10 分鐘最多送 20 次（同一天同一座山本來就只算一次，這只是擋亂送）
// 台灣日期（UTC+8），半夜 12 點換日；名額每天重新算
const twDay = t => new Date(t + 8 * 3600e3).toISOString().slice(0, 10);
// 測試用時鐘：只有本機 wrangler dev 加 --var TEST_CLOCK:1 時，才看 X-Test-Now 標頭（正式環境沒有這個變數，永遠用真的時間）
const clock = (env, req) => (env.TEST_CLOCK === '1' && +req.headers.get('X-Test-Now')) || now();
// 登記名額：一句有條件的新增（今天人數還沒滿才寫進去；同一人同一天同一座山已經有就不重寫），人數由資料表的 trigger 跟著加一
// 一句 SQL 在 D1 裡是一次做完的，兩個人同時搶最後一格也只會有一個成功
// players：一起登記的人（自己出發就是 [我]；好友跟隨的隊長出發時是全隊）。一群人要「今天已經用掉的＋這群人還沒登記的人數」不超過名額才整批寫進去（g 那一段），
// 不夠全隊用就一個都不寫（全有或全無）；每寫進一人，用掉的 +1、還沒登記的 −1，兩個加起來不變，所以同一句裡每一列的判斷都一樣
async function quotaClaim(env, key, players, t){
  const day = twDay(t), cap = QUOTA[key].cap;
  const r = await env.DB.prepare(`INSERT INTO quota_spots (day, quota, player, at) SELECT ?1, ?2, j.value, ?4 FROM json_each(?3) j
      JOIN (SELECT COALESCE((SELECT n FROM quota_count WHERE day = ?1 AND quota = ?2), 0) + (SELECT COUNT(*) FROM json_each(?3) x WHERE NOT EXISTS (SELECT 1 FROM quota_spots s WHERE s.day = ?1 AND s.quota = ?2 AND s.player = x.value)) AS need) g ON g.need <= ?5
      WHERE COALESCE((SELECT n FROM quota_count WHERE day = ?1 AND quota = ?2), 0) < ?5 ON CONFLICT(day, quota, player) DO NOTHING`)
    .bind(day, key, JSON.stringify(players), t, cap).run();
  const c = await env.DB.prepare(`SELECT COALESCE((SELECT n FROM quota_count WHERE day = ?1 AND quota = ?2), 0) AS used,
      (SELECT COUNT(*) FROM json_each(?3) x WHERE NOT EXISTS (SELECT 1 FROM quota_spots s WHERE s.day = ?1 AND s.quota = ?2 AND s.player = x.value)) AS miss`).bind(day, key, JSON.stringify(players)).first();
  const used = Math.min(c.used, cap);
  if (c.miss) return { ok: false, full: true, used, cap, miss: c.miss };
  return r.meta.changes ? { ok: true, used, cap } : { ok: true, used, cap, again: true };
}

// ───────── 好友好感度 ─────────
// 規則只寫在這裡：等級門檻、每種事件加多少、每天上限、一起走幾公尺算一次。好友清單（GET /api/friends）會把規則（aff）和每位好友的好感一起回給遊戲端，
// 遊戲端不另外寫這些數字；js/data.js 的 SX.AFF_REWARDS 只寫每一級的獎勵（跟 LV 一樣多級）
// 一對好友在 affinity 只有一列（lo＝兩人 id 小的、hi＝大的），兩人看到同一個數字；刪除好友這列留著（好感只增不減），加回來接著算
const AFF = {
  LV: [0, 10, 30, 60, 100, 160, 240, 340, 470, 640],   // Lv1～Lv10 的累計好感門檻
  WALK_M: 3000, WALK_PTS: 1, WALK_CAP: 8,              // 一起走（同一隊、同一座山、兩人都在走）：每 3 公里 +1，每天每位好友最多 +8
  TOP_PTS: 5,                                          // 一起登頂（同一隊、同一座山，兩人都登頂）：+5，同一座山一天一次
  GIFT_PTS: 2,                                         // 幫同隊的好友修裝備：+2，每位好友每天一次（gear_gifts 的唯一鍵擋）
  LIKE_PTS: 1, LIKE_CAP: 3,                            // 按對方照片的愛心：+1，每天最多 +3（同一張照片只算一次）
  DAY_CAP: 20,                                         // 每天每位好友最多 +20（台灣日期換日）
  WALK_CALL_MAX: 6000,                                 // 一次回報跟一位隊友一起走最多算幾公尺（遊戲端滿 WALK_M 就送，多的當怪資料丟掉）
  RL_WINDOW: 10 * 60 * 1000, RL_MAX: 30,               // 回報好感：每人 10 分鐘最多 30 次
};
const AFF_RULES = { lv: AFF.LV, walkM: AFF.WALK_M, walkMax: AFF.WALK_CALL_MAX, walkPts: AFF.WALK_PTS, walkCap: AFF.WALK_CAP, top: AFF.TOP_PTS, like: AFF.LIKE_PTS, likeCap: AFF.LIKE_CAP, day: AFF.DAY_CAP };   // 給遊戲端畫「怎麼增加」「還差多少」
const affLv = pts => AFF.LV.filter(x => pts >= x).length;
const affPair = (a, b) => a < b ? [a, b] : [b, a];
// 一位好友的好感（好友清單用）：r 是 LEFT JOIN affinity 的欄位（還沒有這列就是 0）
function affPub(r, day){
  const pts = r.a_pts || 0, lv = affLv(pts);
  return { pts, lv, next: lv < AFF.LV.length ? AFF.LV[lv] : null, km: Math.round(Math.min(r.a_mlo || 0, r.a_mhi || 0) / 10) / 100, tops: r.a_tops || 0, today: r.a_day === day ? r.a_dtot || 0 : 0, lv10: r.a_lv10 || null, since: r.f_created || null };   // lv10、since：好感最高等級的紀念日（到 Lv10 那天、成為好友那天）
}
// 加好感：一句有條件的 UPDATE 做完（讀舊值、換日歸零、算這次能加幾點、夾在這種事件和整天的上限內、寫回；第一次到最高等級（?12）記下那天 lv10，紀念日用），兩支手機同時送也不會超過上限
// kind：walk（meters＝我這邊回報跟他一起走的公尺數；一起走的距離取兩人回報較小的那個，單方面亂報加不了分）／top／like
const AFF_SQL = `UPDATE affinity SET pts = pts + c.g, day = ?3,
  d_walk = c.dw + CASE WHEN ?4 = 'walk' THEN c.g ELSE 0 END, d_like = c.dl + CASE WHEN ?4 = 'like' THEN c.g ELSE 0 END,
  d_top = c.dp + CASE WHEN ?4 = 'top' THEN c.g ELSE 0 END, d_tot = c.dt + c.g,
  lv10 = CASE WHEN lv10 IS NULL AND pts + c.g >= ?12 THEN ?3 ELSE lv10 END,
  m_lo = c.mlo, m_hi = c.mhi, w_units = CASE WHEN ?4 = 'walk' THEN c.wu ELSE w_units END, tops = tops + CASE WHEN ?4 = 'top' THEN 1 ELSE 0 END
  FROM (SELECT x.*, MAX(0, MIN(x.raw, ?8 - x.used, ?9 - x.dt)) AS g FROM (SELECT
    CASE WHEN day = ?3 THEN d_walk ELSE 0 END AS dw, CASE WHEN day = ?3 THEN d_like ELSE 0 END AS dl,
    CASE WHEN day = ?3 THEN d_top ELSE 0 END AS dp, CASE WHEN day = ?3 THEN d_tot ELSE 0 END AS dt,
    m_lo + ?5 AS mlo, m_hi + ?6 AS mhi, CAST(MIN(m_lo + ?5, m_hi + ?6) / ?10 AS INTEGER) AS wu,
    CASE WHEN ?4 = 'walk' THEN MAX(0, CAST(MIN(m_lo + ?5, m_hi + ?6) / ?10 AS INTEGER) - w_units) * ?11 ELSE ?7 END AS raw,
    CASE WHEN day != ?3 THEN 0 WHEN ?4 = 'walk' THEN d_walk WHEN ?4 = 'like' THEN d_like ELSE 0 END AS used
    FROM affinity WHERE lo = ?1 AND hi = ?2) x) AS c
  WHERE affinity.lo = ?1 AND affinity.hi = ?2 RETURNING pts, d_tot`;
async function affGain(env, me, mate, kind, day, meters = 0){
  const [lo, hi] = affPair(me, mate), mine = me === lo, m = kind === 'walk' ? meters : 0;
  const fixed = kind === 'top' ? AFF.TOP_PTS : kind === 'like' ? AFF.LIKE_PTS : kind === 'gift' ? AFF.GIFT_PTS : 0;
  const kindCap = kind === 'walk' ? AFF.WALK_CAP : kind === 'like' ? AFF.LIKE_CAP : AFF.DAY_CAP;
  // 只有好友才有這一列（第一次加分時才建）；不是好友就什麼都不做
  await env.DB.prepare('INSERT INTO affinity (lo, hi) SELECT ?1, ?2 WHERE EXISTS (SELECT 1 FROM friends WHERE a = ?1 AND b = ?2) ON CONFLICT(lo, hi) DO NOTHING').bind(lo, hi).run();
  return env.DB.prepare(AFF_SQL).bind(lo, hi, day, kind, mine ? m : 0, mine ? 0 : m, fixed, kindCap, AFF.DAY_CAP, AFF.WALK_M, AFF.WALK_PTS, AFF.LV[AFF.LV.length - 1]).first();
}
// 一起登頂：兩人各自回報；第二個人回報時（兩邊都登頂了）才加分，granted 從 0 變 1 只會成功一次，同一座山一天只加一次
async function affTop(env, me, mate, mountain, day){
  const [lo, hi] = affPair(me, mate), mine = me === lo;
  const r = await env.DB.prepare('INSERT INTO aff_tops (lo, hi, day, mountain, by_lo, by_hi) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT(lo, hi, day, mountain) DO UPDATE SET by_lo = MAX(by_lo, excluded.by_lo), by_hi = MAX(by_hi, excluded.by_hi) RETURNING by_lo, by_hi, granted')
    .bind(lo, hi, day, mountain, mine ? 1 : 0, mine ? 0 : 1).first();
  if (!r || !r.by_lo || !r.by_hi || r.granted) return;
  const g = await env.DB.prepare('UPDATE aff_tops SET granted = 1 WHERE lo = ? AND hi = ? AND day = ? AND mountain = ? AND granted = 0').bind(lo, hi, day, mountain).run();
  if (g.meta.changes) {
    await env.DB.prepare('INSERT OR IGNORE INTO aff_album (lo, hi, day, mountain) VALUES (?, ?, ?, ?)').bind(lo, hi, day, mountain).run();   // 合照相簿：一起登頂一張，一直留著
    await affGain(env, me, mate, 'top', day);
  }
}
// 同一隊：同一支隊伍、同一趟（同一座山）一起出發的兩個人（team_runs 有兩人的那一趟；離開隊伍後，之前一起走完的那幾趟照樣算）
// 個人通知：往這位玩家的個人房間（u:玩家 id）送一句，他開著遊戲就馬上收到；沒開著就沒人收，不影響原本的流程
const poke = (env, player, type) => env.ROOM.get(env.ROOM.idFromName('u:' + player)).fetch(new Request('https://room/poke', { method: 'POST', headers: { 'X-Kind': 'poke', 'X-Poke': type } })).catch(() => {});
const sameParty = (env, a, b, mountain) => env.DB.prepare(`SELECT 1 FROM team_runs ra JOIN team_runs rb ON rb.team = ra.team AND rb.trip = ra.trip
    JOIN team_trips t ON t.team = ra.team AND t.trip = ra.trip WHERE ra.player = ?1 AND rb.player = ?2 AND t.mountain = ?3 AND t.started > ?4 LIMIT 1`)
  .bind(a, b, mountain, now() - INVITE_MS).first();
// 回報好感送太快：每人 AFF.RL_WINDOW 內最多 AFF.RL_MAX 次（跟入園名額同一張 rate_limits 表，一句 SQL 算次數）
const affLimited = async (env, me) => { const r = await env.DB.prepare('INSERT INTO rate_limits (k, n, first) VALUES (?1, 1, ?2) ON CONFLICT(k) DO UPDATE SET n = CASE WHEN ?2 - first >= ?3 THEN 1 ELSE n + 1 END, first = CASE WHEN ?2 - first >= ?3 THEN ?2 ELSE first END RETURNING n').bind('aff:' + me.id, now(), AFF.RL_WINDOW).first(); return !!r && r.n > AFF.RL_MAX; };
const INVITE_MS = 7 * 864e5;   // 邀請多久內有效（邀請清單和好感度的「同一隊」都看這個）

// ───────── 好友跟隨（隊伍）─────────
// 規格：docs/好友跟隨與好感度.md 第二節。隊伍的狀態只存在伺服器（teams、team_members、team_trips、team_runs），遊戲端只照這裡回的畫
// 一個人同時只能在一支隊伍（team_members 用 player 當主鍵）；隊長也是 team_members 的一列
// 一趟（trip）＝隊長選好一座山全隊一起出發；出發時的隊員名單寫死在 team_trips.members（寶物怎麼分，每支手機照這份名單算，才會一樣）
// 每人每趟一列 team_runs：最後回報走到哪（dist、at）、預估登頂時間（eta，關著遊戲也照這個時間算登頂）、登頂了沒（summited）
const TEAM = {
  MAX: 6,                               // 一隊最多幾人（隊長＋5 位隊員；唯一的定義，GET /api/team 會一起回給遊戲端）
  LEADER_AWAY_MS: 48 * 3600 * 1000,     // 隊長超過 48 小時沒上線，隊長自動交給最近上線的隊員
  RL_WINDOW: 10 * 60 * 1000, RL_MAX: 60, // 隊伍的動作和進度回報：每人 10 分鐘最多 60 次（遊戲端每 45～60 秒回報一次）
  TRIPS: 6,                             // 回最近幾趟給遊戲端（關著遊戲時隊長帶著走完的那幾趟，打開時補算）
  UNLOCK_KEYS: 200, UNLOCK_MIN_MAX: 3 * 24 * 60,   // 能爬的山最多收幾座、自己走上去最多記幾分鐘
};
const teamLimited = async (env, me) => { const r = await env.DB.prepare('INSERT INTO rate_limits (k, n, first) VALUES (?1, 1, ?2) ON CONFLICT(k) DO UPDATE SET n = CASE WHEN ?2 - first >= ?3 THEN 1 ELSE n + 1 END, first = CASE WHEN ?2 - first >= ?3 THEN ?2 ELSE first END RETURNING n').bind('team:' + me.id, now(), TEAM.RL_WINDOW).first(); return !!r && r.n > TEAM.RL_MAX; };

// ───────── 實景照片：看過、喜歡、開拓者 ─────────
// 規則只寫在這裡；GET /api/photos/stats 會把 slot、seasons 回給遊戲端（拍立得牆「這裡還沒有○天的照片」照同一格、同一套季節算），遊戲端不另外寫
// SLOT：開拓者的「這裡」＝步道每幾公尺一格；SEASONS：台灣的季節（照片沒有拍攝日期，用上傳日期的台灣月份）
// SEEN_MAX：一次最多記幾張看過；SEEN_RL_*：每人多久內最多送幾次看過（擋亂送）；VIEWS_KEEP_DAYS：看過的紀錄留幾天
const PHOTO = { SLOT: 100, SEASONS: { '春': [3, 4, 5], '夏': [6, 7, 8], '秋': [9, 10, 11], '冬': [12, 1, 2] }, SEEN_MAX: 30, SEEN_RL_WINDOW: 10 * 60 * 1000, SEEN_RL_MAX: 60, VIEWS_KEEP_DAYS: 35, FEATURE_DAYS: 7 };   // FEATURE_DAYS：主人選的本週山景在地圖上放幾天
const twSeason = t => { const mo = new Date(t + 8 * 3600e3).getUTCMonth() + 1; return Object.keys(PHOTO.SEASONS).find(k => PHOTO.SEASONS[k].includes(mo)); };
const twWeek = t => twDay(t - ((new Date(t + 8 * 3600e3).getUTCDay() + 6) % 7) * 864e5);   // 台灣時間那週的週一
const seenLimited = async (env, me) => { const r = await env.DB.prepare('INSERT INTO rate_limits (k, n, first) VALUES (?1, 1, ?2) ON CONFLICT(k) DO UPDATE SET n = CASE WHEN ?2 - first >= ?3 THEN 1 ELSE n + 1 END, first = CASE WHEN ?2 - first >= ?3 THEN ?2 ELSE first END RETURNING n').bind('seen:' + me.id, now(), PHOTO.SEEN_RL_WINDOW).first(); return !!r && r.n > PHOTO.SEEN_RL_MAX; };
// ───────── 照片審核規則（主人 2026-12-17 定案）─────────
// REASONS：退回的原因（label 主人審核時的按鈕、msg 上傳的人在相簿看到的話）。審核畫面、相簿都跟伺服器拿，遊戲端不另外寫
// 一直被退回：PAUSE_WINDOW 內被退回 PAUSE_N 張就暫停上傳 PAUSE_MS（刪除的不算；上傳的人自己拿掉被退回的照片也照算）；每次暫停可以申訴一次，最多 APPEAL_MAX 字
const REVIEW = {
  REASONS: {
    fake: { label: '不是在這座山拍的實景', msg: '這張看起來不是在這座山拍的（網路圖、截圖、AI 圖或別的地方）。下次在這裡拍一張再傳吧。' },
    people: { label: '照片裡有人，或有車牌、門牌', msg: '這裡只放山的風景，照片裡不能有人（自己和同伴也一樣），也不能有車牌、門牌。換一張只有風景的再傳就好。' },
    ad: { label: '有廣告、QR code、電話或網址', msg: '照片裡有廣告、QR code、電話或網址，這裡只放山上的風景。' },
    danger: { label: '危險或傷害山林的行為', msg: '照片裡有越過護欄、踩踏植被、餵野生動物或亂丟垃圾的畫面，怕別的山友跟著做。' },
    nsfw: { label: '不雅或讓人不舒服', msg: '這張照片可能讓其他山友不舒服，所以沒有放上去。' },
    dark: { label: '幾乎全黑、太糊，看不出是什麼', msg: '這張太暗或太糊，看不出拍的是什麼。晚上的星空、夜景看得出來就沒問題，換一張清楚一點的吧。' },
  },
  CUT_MSG: '旁邊那句話不適合，已經拿掉了，照片有放上去。',
  PAUSE_N: 5, PAUSE_WINDOW: 30 * 864e5, PAUSE_MS: 30 * 864e5, APPEAL_MAX: 40,
};
// 現在有沒有暫停上傳（沒有回 null）
const pauseOf = async (env, id) => { const p = await env.DB.prepare('SELECT since, until, state FROM photo_pause WHERE player = ? AND until > ?').bind(id, now()).first(); return p ? Object.assign(p, { max: REVIEW.APPEAL_MAX }) : null; };   // max：申訴最多幾個字（遊戲端照這個限制輸入框）
// 退回之後：這次暫停之後（沒暫停過就是最近 PAUSE_WINDOW 內）被退回滿 PAUSE_N 張就暫停上傳
async function pauseCheck(env, id){
  const old = await env.DB.prepare('SELECT since, until FROM photo_pause WHERE player = ?').bind(id).first();
  if (old && old.until > now()) return;
  const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM photo_rejects WHERE player = ? AND at > ? AND at > ?').bind(id, now() - REVIEW.PAUSE_WINDOW, old ? old.since : 0).first();
  if (r.n >= REVIEW.PAUSE_N) await env.DB.prepare("INSERT OR REPLACE INTO photo_pause (player, since, until, appeal, state) VALUES (?, ?, ?, NULL, '')").bind(id, now(), now() + REVIEW.PAUSE_MS).run();
}
// 開拓者：照片審核通過時，這座山這一格這一季還沒有人就給拍照的人（主鍵擋住第二位；之後照片收起、刪掉也不拿走）
const pioneerStmt = (env, p) => env.DB.prepare('INSERT OR IGNORE INTO pioneers (mountain, slot, season, player, photo, at) VALUES (?, ?, ?, ?, ?, ?)').bind(p.mountain, Math.floor(p.m / PHOTO.SLOT), twSeason(p.created), p.owner, p.id, now());

// ───────── 社交四項（migrate10）：好友送禮、隊伍每週目標、全服排行 ─────────
// 規則（每天能送幾件、週目標每人幾次、排行列幾名）只寫在這裡，跟著資料回給遊戲端；收到時給多少山幣寫在 js/data.js 的 SX.SOCIAL（山幣是遊戲端的東西）
// 送禮：小補給（supply）和明信片（card）每位好友每天選一樣（gifts_daily 唯一索引擋）；多出來的寶物（treasure）所有好友加起來每天 TREASURE_DAY 件
// 收下：POST /api/gifts/ack 只回這次真的從「沒收」變「收了」的那幾件，遊戲端照這份給東西（兩支手機同時收也只給一次）
const GIFT = {
  TREASURE_DAY: 3,                      // 多出來的寶物每天最多送幾件（所有好友加起來）
  IMG_MAX: 160 * 1024,                  // 明信片圖（遊戲端拍的拍立得，data:image 字串）最大幾個字
  LIST: 20,                             // 一次最多回幾份還沒收的禮物
  KEEP_DAYS: 30,                        // 送禮紀錄留幾天（收下後圖先清掉）
  KINDS: ['supply', 'card', 'treasure'],
  RL_WINDOW: 10 * 60 * 1000, RL_MAX: 40, // 每人 10 分鐘最多送 40 次
};
const GOAL = { PER: 3, MIN: 2 };          // 隊伍每週目標：每位隊員 PER 次登頂（目標＝PER×人數）；至少 MIN 人的隊伍才有目標
const RANK = { TOP: 50, CACHE_MS: 10 * 60 * 1000, BY: { summits: 'summits', enc: 'enc' } };   // 全服排行：前幾名、多久重算一次、可以照哪一欄排
const rankCache = {};                     // { 排哪一欄: { t, rows } }：同一台伺服器 10 分鐘內共用（不同台各算各的，最多差 10 分鐘）
const TREASURE_ID = /^t_[a-z0-9_]{1,40}$/;
const giftLimited = async (env, me) => { const r = await env.DB.prepare('INSERT INTO rate_limits (k, n, first) VALUES (?1, 1, ?2) ON CONFLICT(k) DO UPDATE SET n = CASE WHEN ?2 - first >= ?3 THEN 1 ELSE n + 1 END, first = CASE WHEN ?2 - first >= ?3 THEN ?2 ELSE first END RETURNING n').bind('gift:' + me.id, now(), GIFT.RL_WINDOW).first(); return !!r && r.n > GIFT.RL_MAX; };
// 本週登頂次數（players 的 sm_wk 不是這週＝這週還沒回報過＝0）
const weekTops = p => p.sm_wk === weekNo() ? Math.max(0, (p.summits || 0) - (p.sm_base || 0)) : 0;
// 隊伍每週目標（隊伍畫面資料用）：目前隊員這週各自的登頂加起來
async function teamGoal(env, team, me){
  const mem = (await env.DB.prepare('SELECT p.id, p.summits, p.sm_wk, p.sm_base FROM team_members m JOIN players p ON p.id = m.player WHERE m.team = ?').bind(team).all()).results;
  if (mem.length < GOAL.MIN) return null;
  const wk = weekNo(), per = mem.map(p => ({ id: p.id, n: weekTops(p) }));
  const claimed = !!await env.DB.prepare('SELECT 1 FROM team_goal_claims WHERE player = ? AND week = ?').bind(me, wk).first();
  return { need: GOAL.PER * mem.length, have: per.reduce((a, x) => a + x.n, 0), per, week: wk, claimed };
}
// 遊戲端回報「我能爬哪幾座山」：{ 山 id: 關著遊戲自己從登山口走到山頂要幾分鐘 }（遊戲端照自己的解鎖規則和體能算；伺服器只收乾淨的數字）
function cleanUnlocks(o){
  if (!o || typeof o !== 'object') return null;
  const out = {};
  for (const [k, v] of Object.entries(o).slice(0, TEAM.UNLOCK_KEYS)) if (/^[a-z0-9_]{1,24}$/.test(k)) out[k] = Math.max(1, Math.min(TEAM.UNLOCK_MIN_MAX, Math.round(+v) || 1));
  return JSON.stringify(out);
}
const unlockMap = p => { try { return JSON.parse(p.unlocks || '{}') || {}; } catch (e) { return {}; } };
// 能選的山：每位隊員自己能爬的山取交集（照權限最小的人）。交集只在這裡算：隊伍畫面（GET）和出發（POST /api/team/go）都用這個
// 回 { ok:[大家都能爬的山], lack:{ 山: [還沒解鎖的人名] } }；離線的隊員用他最後一次回報的
function teamPick(members){
  const maps = members.map(unlockMap), ok = [], lack = {};
  for (const id of new Set(maps.flatMap(o => Object.keys(o)))) {
    const no = members.filter((p, i) => !(id in maps[i])).map(p => p.name);
    if (no.length) lack[id] = no; else ok.push(id);
  }
  return { ok, lack };
}
// 裝備系統（試作）：隊員回報自己的裝備狀況 { warn:[{ id, dur }] 該修理的, carry:[id] 帶著的隊伍裝備 }，存在 team_members.gear；只收代號和數字，裝備清單和價格在遊戲端 js/data.js
const GEAR_ID = /^[a-z_]{2,24}$/;
function gearClean(x){
  if (!x || typeof x !== 'object') return null;
  const warn = (Array.isArray(x.warn) ? x.warn : []).filter(w => w && typeof w.id === 'string' && GEAR_ID.test(w.id)).slice(0, 8).map(w => ({ id: w.id, dur: Math.max(0, Math.min(100, Math.round(+w.dur || 0))) }));
  const carry = (Array.isArray(x.carry) ? x.carry : []).filter(s => typeof s === 'string' && GEAR_ID.test(s)).slice(0, 4);
  return JSON.stringify({ warn, carry });
}
const gearRead = s => { try { const g = s ? JSON.parse(s) : null; return g && Array.isArray(g.warn) && Array.isArray(g.carry) ? g : null; } catch (e) { return null; } };
const myTeam = (env, pid) => env.DB.prepare('SELECT t.* FROM team_members m JOIN teams t ON t.id = m.team WHERE m.player = ?').bind(pid).first();
const teamMembers = (env, team) => env.DB.prepare('SELECT p.id, p.name, p.mountain, p.dist, p.unlocks, m.joined, m.gear FROM team_members m JOIN players p ON p.id = m.player WHERE m.team = ? ORDER BY m.joined').bind(team).all().then(r => r.results);
// 這一趟全員登頂了：done 從 0 變時間只會成功一次，成功的那一次通知隊長
async function teamDone(env, team, t){
  const r = await env.DB.prepare(`UPDATE team_trips SET done = ?2 WHERE team = ?1 AND done = 0 AND trip = (SELECT trip FROM teams WHERE id = ?1)
    AND NOT EXISTS (SELECT 1 FROM team_runs r WHERE r.team = ?1 AND r.trip = team_trips.trip AND r.summited = 0) RETURNING trip`).bind(team, t).first();
  if (!r) return;
  const tm = await env.DB.prepare('SELECT leader FROM teams WHERE id = ?').bind(team).first();
  if (tm) await notify(env, tm.leader, '全隊登頂了，選下一座山吧', '打開山友大廳的「好友」，在「我的隊伍」選下一座山，全隊一起出發。', 'team');
}
// 隊長超過 TEAM.LEADER_AWAY_MS 沒上線：一句有條件的 UPDATE 交給最近上線的隊員（要比原隊長更近上線才換）；原隊長變隊員，回來時告訴他（handed_from）
async function teamHandover(env, team, t){
  const r = await env.DB.prepare(`UPDATE teams SET leader = n.player, handed_from = teams.leader FROM (SELECT m.player, p.seen FROM team_members m JOIN players p ON p.id = m.player
      WHERE m.team = ?1 AND m.player != (SELECT leader FROM teams WHERE id = ?1) ORDER BY p.seen DESC LIMIT 1) AS n
    WHERE teams.id = ?1 AND (SELECT seen FROM players WHERE id = teams.leader) < ?2 - ?3 AND n.seen > (SELECT seen FROM players WHERE id = teams.leader) RETURNING leader, handed_from`)
    .bind(team, t, TEAM.LEADER_AWAY_MS).first();
  if (!r) return;
  const old = await env.DB.prepare('SELECT name FROM players WHERE id = ?').bind(r.handed_from).first();
  await notify(env, r.leader, '你接手當隊長了', `${old ? old.name : '隊長'}超過兩天沒上線，現在由你帶隊。`, 'team');
}
// 讀隊伍前先把時間到了的事做完：預估時間到了的人算登頂、全員登頂通知隊長、隊長太久沒上線就交接（排程每 5 分鐘也會做一次）
async function teamTick(env, team, t){
  await env.DB.prepare('UPDATE team_runs SET summited = eta WHERE team = ? AND summited = 0 AND eta > 0 AND eta <= ?').bind(team, t).run();
  await teamDone(env, team, t);
  await teamHandover(env, team, t);
}
// 給遊戲端的隊伍畫面資料（GET /api/team、各個隊伍動作都回這個）
async function teamPayload(env, me, t){
  const invites = (await env.DB.prepare(`SELECT i.id, i.host, i.team, i.created, h.name AS host_name FROM invites i JOIN players h ON h.id = i.host
    WHERE i.guest = ? AND i.status = 'pending' AND i.team IS NOT NULL AND i.created > ? ORDER BY i.created DESC LIMIT 10`).bind(me.id, t - INVITE_MS).all()).results;
  let tm = await myTeam(env, me.id);
  if (tm) { await teamTick(env, tm.id, t); tm = await myTeam(env, me.id); }
  if (!tm) return { team: null, invites, max: TEAM.MAX, now: t };
  let handover = null;
  if (tm.handed_from === me.id) {   // 我是原隊長：回來時說一次「某某接手當隊長了」
    const c = await env.DB.prepare('UPDATE teams SET handed_from = NULL WHERE id = ? AND handed_from = ?').bind(tm.id, me.id).run();
    if (c.meta.changes) handover = ((await env.DB.prepare('SELECT name FROM players WHERE id = ?').bind(tm.leader).first()) || {}).name || '隊友';
  }
  const mem = await teamMembers(env, tm.id);
  const trips = (await env.DB.prepare('SELECT trip, mountain, day, started, done, members FROM team_trips WHERE team = ? ORDER BY trip DESC LIMIT ?').bind(tm.id, TEAM.TRIPS).all()).results;
  const runs = trips.length ? (await env.DB.prepare('SELECT trip, player, dist, at, eta, summited FROM team_runs WHERE team = ? AND trip >= ?').bind(tm.id, trips[trips.length - 1].trip).all()).results : [];
  const cur = trips.find(x => x.trip === tm.trip) || null;
  const gifts = (await env.DB.prepare('SELECT g.id, g.item, p.name AS from_name FROM gear_gifts g JOIN players p ON p.id = g.frm WHERE g.dst = ? AND g.taken = 0 ORDER BY g.at LIMIT 10').bind(me.id).all()).results;   // 隊友幫我修好的裝備（還沒收到的）
  return { gifts, team: {
    id: tm.id, leader: tm.leader, trip: tm.trip,
    members: mem.map(p => ({ id: p.id, name: p.name, mountain: p.mountain, dist: p.dist, gear: gearRead(p.gear), run: (cur && runs.find(r => r.trip === cur.trip && r.player === p.id)) || null })),
    trips: trips.map(x => ({ trip: x.trip, mountain: x.mountain, day: x.day, started: x.started, done: x.done, members: JSON.parse(x.members || '[]'), mine: runs.find(r => r.trip === x.trip && r.player === me.id) || null })),
    pick: tm.leader === me.id && (!cur || cur.done) ? teamPick(mem) : null,   // 隊長要選下一座山時才算
    goal: await teamGoal(env, tm.id, me.id),   // 隊伍每週目標（人數不到 GOAL.MIN 是 null）
  }, invites, max: TEAM.MAX, now: t, handover };
}

// ───────── 小工具 ─────────
const now = () => Date.now();
const rid = (n = 16) => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
async function sha(s){ const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join(''); }
const CODE_CH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const friendCode = () => [...crypto.getRandomValues(new Uint8Array(6))].map(b => CODE_CH[b % CODE_CH.length]).join('');
const cleanName = s => String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 12);
// 暱稱不能跟別人重複（英文不分大小寫）；預設名「山友」不擋，不然第二個沒取名字的人就進不了大廳。已經重複的舊帳號不動
const NAME_DEFAULT = '山友', NAME_TAKEN = '此暱稱已被使用';
const nameTaken = (env, name, id) => name === NAME_DEFAULT ? null : env.DB.prepare('SELECT 1 FROM players WHERE lower(name) = lower(?) AND id != ? LIMIT 1').bind(name, id || '').first();
const cleanText = s => String(s || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 200);

// ───────── 換手機用的密碼（登入名＋密碼）─────────
// 伺服器只存 PBKDF2-SHA256 算出來的雜湊：每人一組隨機鹽、反覆算 PW_ITER 次。密碼本身不存、不寫進紀錄。
// PW_ITER = 100000：Workers 的 WebCrypto 最多只准 10 萬次；實測一次約 14 ms CPU，只有登入、設密碼時算一次，
// 又有下面的猜密碼限制（每個登入名 15 分鐘內錯 5 次就鎖），偷到資料庫也要每組密碼各算 10 萬次才猜得到。
const PW_ITER = 100000, PW_MIN = 6, PW_MAX = 64;
const LOGIN_WINDOW = 15 * 60 * 1000;   // 猜密碼限制：這段時間內
const FAIL_NAME = 5;                   // 同一個登入名錯 5 次就鎖到時間到
const FAIL_IP = 20;                    // 同一個網路位址錯 20 次就鎖（手機網路常常很多人共用一個位址，所以放寬一點）
const LOGIN_BAD = '名字或密碼不對';     // 不管是沒有這個名字還是密碼錯，都回同一句話
const LOGIN_LOCK = '試太多次了，請 15 分鐘後再試';
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const unhex = s => new Uint8Array((s.match(/../g) || []).map(h => parseInt(h, 16)));
// 登入名：全形半形統一、英文不分大小寫、拿掉空白（「Ａ山」和「a 山」算同一個）
const loginKey = s => cleanName(String(s || '').normalize('NFKC').toLowerCase().replace(/\s+/g, ''));
async function pbkdf2(pw, salt, iter){
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, k, 256));
}
// 比對雜湊：每個位元組都比完才回答（不會因為前面就不一樣而比較快回）
function sameBytes(a, b){
  let d = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a[i] | 0) ^ (b[i] | 0);
  return d === 0;
}
async function hashPw(pw){
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { pw_hash: hex(await pbkdf2(pw, salt, PW_ITER)), pw_salt: hex(salt), pw_iter: PW_ITER };
}
const DUMMY_SALT = new Uint8Array(16);
async function checkPw(p, pw){
  // 沒有這個人或還沒設密碼：照樣算一次，回答時間跟密碼錯一樣，猜不出名字存不存在
  if (!p || !p.pw_hash) { await pbkdf2(pw, DUMMY_SALT, PW_ITER); return false; }
  return sameBytes(await pbkdf2(pw, unhex(p.pw_salt), p.pw_iter || PW_ITER), unhex(p.pw_hash));
}
// 猜錯次數限制（login_fails：n:登入名、ip:來源、adm:管理金鑰的來源），每個 key 記試了幾次、從什麼時候開始算。
// 先記一次再比對：一句 SQL 加完次數並回傳，同時送很多次也一次都不會漏算；回 true＝超過上限，這一次不比對
async function failHit(env, keys){
  const t = now();
  const rs = await env.DB.batch(keys.map(([k]) => env.DB.prepare(
    'INSERT INTO login_fails (k, n, first) VALUES (?1, 1, ?2) ON CONFLICT(k) DO UPDATE SET n = CASE WHEN ?2 - first >= ?3 THEN 1 ELSE n + 1 END, first = CASE WHEN ?2 - first >= ?3 THEN ?2 ELSE first END RETURNING n'
  ).bind(k, t, LOGIN_WINDOW)));
  return keys.some(([, max], i) => rs[i].results[0].n > max);
}
// 比對通過：把剛剛先記的那一次還回去（正常使用不會累積）。回傳還沒執行的那一句，叫的人自己 run 或放進 batch
const failUndo = (env, k) => env.DB.prepare('UPDATE login_fails SET n = MAX(0, n - 1) WHERE k = ?').bind(k);
// 同一個來源：IPv4 就是位址；IPv6 取前 64 位元（一個家用網路拿到的是一整段，後半可以自己隨便換）
const ipOf = req => {
  const ip = req.headers.get('CF-Connecting-IP') || 'local';
  if (!ip.includes(':')) return ip;
  const [a, b] = ip.split('::'), h = a ? a.split(':') : [], t = b ? b.split(':') : [];
  if (b !== undefined) while (h.length + t.length < 8) h.push('0');
  return h.concat(t).slice(0, 4).map(x => x.toLowerCase().replace(/^0+(?=.)/, '')).join(':') + '::/64';
};
// 一句 SQL 算次數（rate_limits）：回傳這段時間內第幾次
const rlHit = async (env, k, win) => (await env.DB.prepare('INSERT INTO rate_limits (k, n, first) VALUES (?1, 1, ?2) ON CONFLICT(k) DO UPDATE SET n = CASE WHEN ?2 - first >= ?3 THEN 1 ELSE n + 1 END, first = CASE WHEN ?2 - first >= ?3 THEN ?2 ELSE first END RETURNING n').bind(k, now(), win).first()).n;
// 開新帳號：同一個來源一小時、一天各最多幾次（暱稱重複被退回的也算一次；一家人、一間教室共用網路夠用，整批灌假帳號會被擋）
const REG = { HOUR: 3600e3, HOUR_MAX: 10, DAY: 864e5, DAY_MAX: 30, MSG: '這個網路開太多新帳號了，晚點再試' };

// ───────── 管理金鑰 ─────────
// 金鑰只在「換通行碼」（POST /api/admin/session，標頭 X-Admin-Key）收一次，不收網址上的；同一個來源 LOGIN_WINDOW 內錯 ADMIN_FAIL 次就鎖。
// 換到的通行碼（標頭 X-Admin-Token）有效 ADMIN_TTL：到期時間＋用金鑰簽的章，伺服器不用存；換了金鑰舊的通行碼全部失效。
const ADMIN_FAIL = 10, ADMIN_TTL = 3600e3;
const adminSig = async (env, exp) => hex(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', new TextEncoder().encode(env.ADMIN_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), new TextEncoder().encode('admin-session:' + exp)));
async function adminSession(env, req){
  const k = req.headers.get('X-Admin-Key');
  if (!env.ADMIN_KEY || !k) return E(env, req, 'forbidden', 403);
  const fk = 'adm:' + ipOf(req);
  if (await failHit(env, [[fk, ADMIN_FAIL]])) return E(env, req, LOGIN_LOCK, 429);
  if (!sameBytes(unhex(await sha(k)), unhex(await sha(env.ADMIN_KEY)))) return E(env, req, 'forbidden', 403);
  await failUndo(env, fk).run();
  const exp = now() + ADMIN_TTL;
  return J(env, req, { token: exp + '.' + await adminSig(env, exp), ttl: ADMIN_TTL });
}
async function isAdmin(env, req){
  const m = /^(\d{13,16})\.([0-9a-f]{64})$/.exec(req.headers.get('X-Admin-Token') || '');
  return !!env.ADMIN_KEY && !!m && +m[1] > now() && sameBytes(unhex(m[2]), unhex(await adminSig(env, m[1])));
}

function cors(env, req){
  const o = req.headers.get('Origin') || '';
  const ok = (env.ALLOW_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  const allow = ok.includes(o) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o) ? o : ok[0] || '*';
  return { 'Access-Control-Allow-Origin': allow, 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Admin-Key, X-Admin-Token', 'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS', 'Vary': 'Origin' };
}
const J = (env, req, data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...cors(env, req) } });
const E = (env, req, msg, status = 400) => J(env, req, { error: msg }, status);

async function auth(env, req, token){
  const t = token || (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!t || t.length < 20) return null;
  const h = await sha(t);
  // 先找帳號本來的登入碼（＝復原碼）；找不到再找「用名字＋密碼登入」的手機各自拿到的登入碼（sessions）
  const p = await env.DB.prepare('SELECT * FROM players WHERE token_hash = ?').bind(h).first()
    || await env.DB.prepare('SELECT p.* FROM sessions s JOIN players p ON p.id = s.player WHERE s.token_hash = ?').bind(h).first();
  if (!p || p.banned) return null;
  p.tokenHash = h;
  return p;
}
// 維修模式：資料庫 maint 只有一列（start 開始、eta 預計好）；整修中只放行 MAINT_OPEN 這幾條，其他一律 503，玩家的手機顯示「山屋整修中」
// 每個請求都要知道現在是不是整修中：記在這支程式的記憶體裡 MAINT_TTL 毫秒，不用每次都查資料庫（開始、結束最多晚這麼久生效）
const MAINT_TTL = 15000, MAINT_OPEN = /^\/api\/(maint$|admin\/|health$)/;
let maintC = null, maintT = 0;
async function maintGet(env, fresh){
  if (!fresh && maintC !== null && now() - maintT < MAINT_TTL) return maintC;
  const r = await env.DB.prepare('SELECT start, eta FROM maint WHERE id = 1').first().catch(() => null);
  maintC = r ? { start: r.start, eta: r.eta } : false; maintT = now(); return maintC;
}
// 台灣時間每週一 00:00 換週
const weekNo = () => Math.floor((now() + 8 * 3600e3 - 4 * 864e5) / (7 * 864e5));
const friendMax = env => +env.FRIEND_MAX > 0 ? +env.FRIEND_MAX : FRIEND_MAX;
const pub = p => ({ id: p.id, name: p.name, code: p.code, mountain: p.mountain, dist: p.dist, pet: p.pet,
  walked: Math.round(p.walked || 0), summits: p.summits || 0, week: p.wk === weekNo() ? Math.max(0, Math.round((p.walked || 0) - (p.wk_base || 0))) : 0 });
// 「多久以前在線」只給好友看：只有好友清單（friendPub）會帶 ago（距離上次動靜幾毫秒，由伺服器算，不受手機時鐘影響），其他地方（廣場、自己、陌生人）一律不帶
const friendPub = p => ({ ...pub(p), ago: Math.max(0, now() - (p.seen || 0)) });
const MAX_SAVE = 400 * 1024;

// ───────── 推播通知 ─────────
// 推播本身不帶內容（不用做內容加密）：先把通知存進 push_queue，再叫醒手機；手機的 sw.js 收到後用自己的 endpoint 來拿內容。
// VAPID 金鑰：VAPID_PUBLIC（給瀏覽器訂閱用）、VAPID_PRIVATE（JWK，用來簽名），都是 secret。
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
let vapidKey = null;
async function vapidJwt(env, endpoint){
  if (!vapidKey) vapidKey = await crypto.subtle.importKey('jwk', JSON.parse(env.VAPID_PRIVATE), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const enc = o => b64u(new TextEncoder().encode(JSON.stringify(o)));
  const head = enc({ typ: 'JWT', alg: 'ES256' }), body = enc({ aud: new URL(endpoint).origin, exp: Math.floor(now() / 1000) + 12 * 3600, sub: 'https://willy110611-collab.github.io/shanxing/' });
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, vapidKey, new TextEncoder().encode(head + '.' + body));
  return head + '.' + body + '.' + b64u(sig);
}
async function wake(env, endpoint){
  if (!env.VAPID_PRIVATE || !env.VAPID_PUBLIC) return;
  try {
    const r = await fetch(endpoint, { method: 'POST', headers: { TTL: '86400', Urgency: 'normal', Authorization: `vapid t=${await vapidJwt(env, endpoint)}, k=${env.VAPID_PUBLIC}`, 'Content-Length': '0' } });
    if (r.status === 404 || r.status === 410) await env.DB.batch([env.DB.prepare('DELETE FROM push_subs WHERE endpoint = ?').bind(endpoint), env.DB.prepare('DELETE FROM push_queue WHERE endpoint = ?').bind(endpoint)]);   // 手機取消訂閱了
  } catch (e) {}
}
// 通知某位玩家（他所有訂閱過的手機）
async function notify(env, player, title, body, tag){
  const subs = (await env.DB.prepare('SELECT endpoint FROM push_subs WHERE player = ?').bind(player).all()).results;
  for (const s of subs) {
    await env.DB.prepare('INSERT INTO push_queue (endpoint, title, body, tag, created) VALUES (?, ?, ?, ?, ?)').bind(s.endpoint, title, body, tag || null, now()).run();
    await wake(env, s.endpoint);
  }
}

// ───────── 路由 ─────────
export default {
  // 排程（每 5 分鐘）：關掉遊戲的玩家，登山客快走到山頂了就通知；清掉放太久沒人拿的通知
  async scheduled(ev, env){
    const due = (await env.DB.prepare('SELECT * FROM eta WHERE sent = 0 AND at <= ? LIMIT 200').bind(now()).all()).results;
    for (const e of due) {
      await env.DB.prepare('UPDATE eta SET sent = 1 WHERE player = ?').bind(e.player).run();
      await notify(env, e.player, `快到${e.name}山頂了！`, '只差最後幾步了，回來一起見證登頂吧。', 'summit');
    }
    await env.DB.prepare('DELETE FROM push_queue WHERE created < ?').bind(now() - 3 * 864e5).run();
    await env.DB.prepare('DELETE FROM login_fails WHERE first < ?').bind(now() - LOGIN_WINDOW).run();   // 猜密碼紀錄過了時間就清掉
    await env.DB.prepare('DELETE FROM gifts WHERE at < ?').bind(now() - GIFT.KEEP_DAYS * 864e5).run();   // 好友送禮：太久以前的紀錄（沒收的明信片圖也一起清掉）
    const old = twDay(now() - 3 * 864e5);   // 入園名額：三天前的紀錄用不到了
    await env.DB.batch([env.DB.prepare('DELETE FROM quota_spots WHERE day < ?').bind(old), env.DB.prepare('DELETE FROM quota_count WHERE day < ?').bind(old), env.DB.prepare('DELETE FROM rate_limits WHERE first < ?').bind(now() - Math.max(QUOTA_RL_WINDOW, AFF.RL_WINDOW, TEAM.RL_WINDOW, PHOTO.SEEN_RL_WINDOW, GIFT.RL_WINDOW, REG.DAY)), env.DB.prepare('DELETE FROM aff_tops WHERE day < ?').bind(old), env.DB.prepare('DELETE FROM photo_views WHERE week < ?').bind(twDay(now() - PHOTO.VIEWS_KEEP_DAYS * 864e5))]);   // 一起登頂的紀錄也只留三天
    // 好友跟隨：關著遊戲的隊員預估時間到了就算登頂 → 全員登頂的隊伍通知隊長 → 隊長太久沒上線的交接；很久以前走完的那幾趟清掉
    const t = now();
    await env.DB.prepare('UPDATE team_runs SET summited = eta WHERE summited = 0 AND eta > 0 AND eta <= ?').bind(t).run();
    const open = (await env.DB.prepare(`SELECT x.team FROM team_trips x JOIN teams tm ON tm.id = x.team AND tm.trip = x.trip WHERE x.done = 0
      AND NOT EXISTS (SELECT 1 FROM team_runs r WHERE r.team = x.team AND r.trip = x.trip AND r.summited = 0) LIMIT 100`).all()).results;
    for (const o of open) await teamDone(env, o.team, t);
    const away = (await env.DB.prepare('SELECT tm.id FROM teams tm JOIN players p ON p.id = tm.leader WHERE p.seen < ? LIMIT 100').bind(t - TEAM.LEADER_AWAY_MS).all()).results;
    for (const o of away) await teamHandover(env, o.id, t);
    await env.DB.batch([env.DB.prepare('DELETE FROM team_trips WHERE (done > 0 AND done < ?1) OR (started < ?1 AND NOT EXISTS (SELECT 1 FROM teams WHERE id = team_trips.team))').bind(t - INVITE_MS),
      env.DB.prepare('DELETE FROM team_runs WHERE NOT EXISTS (SELECT 1 FROM team_trips x WHERE x.team = team_runs.team AND x.trip = team_runs.trip)')]);
  },
  async fetch(req, env){
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors(env, req) });
    const url = new URL(req.url), path = url.pathname.replace(/\/+$/, ''), M = req.method;
    try {
      if (path === '/api/health') return J(env, req, { ok: true, t: now() });
      // 維修：誰都可以問現在有沒有預約／整修中（遊戲開著每分鐘問一次）；整修中其他請求一律擋下
      if (path === '/api/maint' && M === 'GET') { const m = await maintGet(env); return J(env, req, m ? { start: m.start, eta: m.eta, now: now() } : { now: now() }); }
      if (!MAINT_OPEN.test(path)) { const m = await maintGet(env); if (m && now() >= m.start) return J(env, req, { error: '山屋整修中，晚點再來', maint: true }, 503); }

      // 註冊：給一個暱稱，回傳 token（請存好，換手機用）
      if (path === '/api/register' && M === 'POST') {
        const src = ipOf(req);
        if (await rlHit(env, 'regh:' + src, REG.HOUR) > REG.HOUR_MAX || await rlHit(env, 'regd:' + src, REG.DAY) > REG.DAY_MAX) return E(env, req, REG.MSG, 429);
        const b = await req.json().catch(() => ({}));
        const name = cleanName(b.name) || NAME_DEFAULT;
        if (await nameTaken(env, name)) return E(env, req, NAME_TAKEN, 409);
        const token = rid(24), id = rid(8);
        let code = friendCode();
        for (let i = 0; i < 5; i++) { if (!await env.DB.prepare('SELECT 1 FROM players WHERE code = ?').bind(code).first()) break; code = friendCode(); }
        await env.DB.prepare('INSERT INTO players (id, token_hash, name, code, created, seen) VALUES (?, ?, ?, ?, ?, ?)').bind(id, await sha(token), name, code, now(), now()).run();
        return J(env, req, { id, token, name, code });
      }

      // 換手機：用登入名＋密碼登入，回傳這支手機自己的登入碼（跟用復原碼登入一樣是 token）
      if (path === '/api/login' && M === 'POST') {
        const b = await req.json().catch(() => ({}));
        const login = loginKey(b.name), pw = String(b.password || '');
        const ipk = 'ip:' + ipOf(req), keys = [[ipk, FAIL_IP]];
        if (login) keys.unshift(['n:' + login, FAIL_NAME]);
        if (await failHit(env, keys)) return E(env, req, LOGIN_LOCK, 429);
        const p = login && pw.length <= PW_MAX ? await env.DB.prepare('SELECT * FROM players WHERE login = ?').bind(login).first() : null;
        const ok = await checkPw(p, pw.slice(0, PW_MAX));
        if (!ok || p.banned) return E(env, req, LOGIN_BAD, 400);
        await env.DB.batch([env.DB.prepare('DELETE FROM login_fails WHERE k = ?').bind('n:' + login), failUndo(env, ipk)]);
        const token = rid(24);
        await env.DB.batch([
          env.DB.prepare('INSERT INTO sessions (token_hash, player, created) VALUES (?, ?, ?)').bind(await sha(token), p.id, now()),
          // 每個帳號最多留 10 支用密碼登入的手機，太舊的自動登出
          env.DB.prepare('DELETE FROM sessions WHERE player = ? AND token_hash NOT IN (SELECT token_hash FROM sessions WHERE player = ? ORDER BY created DESC LIMIT 10)').bind(p.id, p.id),
        ]);
        return J(env, req, { id: p.id, token, name: p.name, code: p.code, login: p.login });
      }

      // 公開：照片圖檔（通過審核的；審核中的要管理金鑰或擁有者 token）
      let m;
      if ((m = path.match(/^\/api\/photo\/([0-9a-f]{16,40})$/)) && M === 'GET') {
        const ph = await env.DB.prepare('SELECT owner, status FROM photos WHERE id = ?').bind(m[1]).first();
        if (!ph) return E(env, req, 'not found', 404);
        if (ph.status !== 'ok' && !await isAdmin(env, req)) {
          const me = await auth(env, req, url.searchParams.get('t'));
          if (!me || me.id !== ph.owner) return E(env, req, 'not found', 404);
        }
        const blob = await env.DB.prepare('SELECT type, data FROM photo_blobs WHERE id = ?').bind(m[1]).first();
        if (!blob) return E(env, req, 'not found', 404);
        return new Response(new Uint8Array(blob.data), { headers: { 'Content-Type': blob.type, 'Cache-Control': ph.status === 'ok' ? 'public, max-age=604800' : 'private, no-store', ...cors(env, req) } });
      }

      // 管理（照片審核）
      if (path.startsWith('/api/admin/')) {
        if (path === '/api/admin/session' && M === 'POST') return adminSession(env, req);
        if (!await isAdmin(env, req)) return E(env, req, 'forbidden', 403);
        // 維修：預約／立刻開始（start、eta 毫秒時間，start 填現在就是立刻開始）、結束或取消（DELETE）
        if (path === '/api/admin/maint' && M === 'POST') {
          const b = await req.json().catch(() => ({})), st = Math.round(+b.start), eta = Math.round(+b.eta);
          if (!(st > 0) || !(eta > st)) return E(env, req, '時間不對：預計好的時間要比開始晚');
          await env.DB.prepare('INSERT INTO maint (id, start, eta) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET start = excluded.start, eta = excluded.eta').bind(st, eta).run();
          return J(env, req, await maintGet(env, true));
        }
        if (path === '/api/admin/maint' && M === 'DELETE') { await env.DB.prepare('DELETE FROM maint WHERE id = 1').run(); await maintGet(env, true); return J(env, req, { ok: true }); }
        if (path === '/api/admin/photos' && M === 'GET') {
          const st = url.searchParams.get('status') || 'pending';
          // feat：這張是不是現在地圖上的本週山景（已公開那頁的「選為本週山景」鈕用）
        const r = await env.DB.prepare('SELECT p.*, pl.name AS by, (SELECT f.photo FROM photo_featured f JOIN photos q ON q.id = f.photo AND q.status = \'ok\' WHERE f.at > ?3 ORDER BY f.at DESC LIMIT 1) = p.id AS feat FROM photos p LEFT JOIN players pl ON pl.id = p.owner WHERE p.status = ?1 OR (?2 = \'reported\' AND p.reports > 0 AND p.status = \'ok\') ORDER BY p.created DESC LIMIT 100').bind(st, st, now() - PHOTO.FEATURE_DAYS * 864e5).all();
          const ap = await env.DB.prepare("SELECT COUNT(*) AS n FROM photo_pause WHERE state = 'appeal' AND until > ?").bind(now()).first();
          return J(env, req, { photos: r.results, reasons: Object.fromEntries(Object.entries(REVIEW.REASONS).map(([k, v]) => [k, v.label])), appeals: ap.n });
        }
        // 申訴：暫停上傳的人送來的話；解除（馬上能上傳）或維持
        if (path === '/api/admin/appeals' && M === 'GET') {
          const r = await env.DB.prepare("SELECT pp.player, pp.since, pp.until, pp.appeal, pl.name AS by, (SELECT COUNT(*) FROM photo_rejects x WHERE x.player = pp.player AND x.at > ?) AS rejects FROM photo_pause pp LEFT JOIN players pl ON pl.id = pp.player WHERE pp.state = 'appeal' AND pp.until > ? ORDER BY pp.since").bind(now() - REVIEW.PAUSE_WINDOW, now()).all();
          return J(env, req, { appeals: r.results });
        }
        if ((m = path.match(/^\/api\/admin\/appeal\/([0-9a-f]+)$/)) && M === 'POST') {
          const b = await req.json().catch(() => ({}));
          if (b.action === 'lift') await env.DB.prepare("UPDATE photo_pause SET until = ?, state = 'lifted' WHERE player = ?").bind(now(), m[1]).run();
          else if (b.action === 'keep') await env.DB.prepare("UPDATE photo_pause SET state = 'kept' WHERE player = ?").bind(m[1]).run();
          else return E(env, req, 'bad action');
          return J(env, req, { ok: true });
        }
        if ((m = path.match(/^\/api\/admin\/photo\/([0-9a-f]+)$/)) && M === 'POST') {
          const b = await req.json().catch(() => ({}));
          if (b.status === 'delete') { await env.DB.batch([env.DB.prepare('DELETE FROM photos WHERE id = ?').bind(m[1]), env.DB.prepare('DELETE FROM photo_blobs WHERE id = ?').bind(m[1])]); return J(env, req, { ok: true }); }
          if (b.cut) {   // 拿掉這句話：照片照樣審，只拿掉旁邊那句話（上傳的人在相簿看得到）
            await env.DB.prepare("UPDATE photos SET caption = '', cap_cut = 1 WHERE id = ?").bind(m[1]).run();
            if (!b.status) return J(env, req, { ok: true });
          }
          if (!['ok', 'hidden', 'pending'].includes(b.status)) return E(env, req, 'bad status');
          const why = b.status === 'hidden' && REVIEW.REASONS[b.reason] ? b.reason : null;   // 退回（選了原因）；舊的審核畫面按「隱藏」沒有原因，不算退回
          await env.DB.prepare('UPDATE photos SET status = ?, reason = ?, reports = CASE WHEN ? = \'ok\' THEN 0 ELSE reports END WHERE id = ?').bind(b.status, why, b.status, m[1]).run();
          if (why) { const o = await env.DB.prepare('SELECT owner FROM photos WHERE id = ?').bind(m[1]).first(); if (o) { await env.DB.prepare('INSERT OR IGNORE INTO photo_rejects (photo, player, at) VALUES (?, ?, ?)').bind(m[1], o.owner, now()).run(); await pauseCheck(env, o.owner); } }
          else await env.DB.prepare('DELETE FROM photo_rejects WHERE photo = ?').bind(m[1]).run();   // 改判通過或放回待審核：這次不算退回
          const ph = b.status === 'ok' && await env.DB.prepare('SELECT id, owner, mountain, m, created FROM photos WHERE id = ?').bind(m[1]).first();
          if (ph) await pioneerStmt(env, ph).run();
          return J(env, req, { ok: true });
        }
        // 本週山景：選（只能選已經通過的；同一張再選就從現在重新算一週）、取消
        if ((m = path.match(/^\/api\/admin\/featured\/([0-9a-f]+)$/)) && M === 'POST') {
          const r = await env.DB.prepare("INSERT INTO photo_featured (photo, at) SELECT id, ?2 FROM photos WHERE id = ?1 AND status = 'ok' ON CONFLICT(photo) DO UPDATE SET at = excluded.at").bind(m[1], now()).run();
          return r.meta.changes ? J(env, req, { ok: true }) : E(env, req, '只能選已經通過的照片');
        }
        if ((m = path.match(/^\/api\/admin\/featured\/([0-9a-f]+)$/)) && M === 'DELETE') { await env.DB.prepare('DELETE FROM photo_featured WHERE photo = ?').bind(m[1]).run(); return J(env, req, { ok: true }); }
        // 開拓者補算：已經通過的照片照上傳先後，每格每季給最早那位（已經有人的不動；跑幾次都一樣）
        if (path === '/api/admin/pioneers/backfill' && M === 'POST') {
          const r = await env.DB.prepare("SELECT id, owner, mountain, m, created FROM photos WHERE status = 'ok' ORDER BY created ASC").all();
          const L = r.results.map(p => pioneerStmt(env, p));
          let n = 0;
          for (let i = 0; i < L.length; i += 50) for (const x of await env.DB.batch(L.slice(i, i + 50))) n += x.meta.changes;
          return J(env, req, { ok: true, photos: L.length, added: n });
        }
        if ((m = path.match(/^\/api\/admin\/ban\/([0-9a-f]+)$/)) && M === 'POST') {
          await env.DB.prepare('UPDATE players SET banned = 1 WHERE id = ?').bind(m[1]).run();
          await env.DB.prepare('UPDATE photos SET status = \'hidden\' WHERE owner = ?').bind(m[1]).run();
          return J(env, req, { ok: true });
        }
        return E(env, req, 'not found', 404);
      }

      // 公開：本週山景（主人最近選的、還在 FEATURE_DAYS 天內、照片還是通過的）。只給照片、山、拍照的人的暱稱和那句話，不給道具
      // 有帶登入碼、而且是自己的照片：mine（遊戲端跳一次「你的照片被選為本週山景」）
      if (path === '/api/photos/featured' && M === 'GET') {
        const f = await env.DB.prepare("SELECT p.id, p.owner, p.mountain, p.alt, p.caption, p.shot, f.at, pl.name AS by FROM photo_featured f JOIN photos p ON p.id = f.photo AND p.status = 'ok' LEFT JOIN players pl ON pl.id = p.owner WHERE f.at > ? ORDER BY f.at DESC LIMIT 1").bind(now() - PHOTO.FEATURE_DAYS * 864e5).first();
        if (!f) return J(env, req, { photo: null });
        const me = req.headers.get('Authorization') ? await auth(env, req) : null, { owner, ...photo } = f;
        return J(env, req, { photo, mine: !!me && me.id === owner });
      }

      // 推播：公開金鑰（瀏覽器訂閱用）、手機收到推播後來拿通知內容（用自己的 endpoint 當鑰匙，拿完就刪）
      if (path === '/api/push/key' && M === 'GET') return J(env, req, { key: env.VAPID_PUBLIC || null });
      if (path === '/api/push/pending' && M === 'GET') {
        const ep = url.searchParams.get('e') || '';
        const r = (await env.DB.prepare('SELECT id, title, body, tag FROM push_queue WHERE endpoint = ? ORDER BY id LIMIT 10').bind(ep).all()).results;
        if (r.length) await env.DB.prepare('DELETE FROM push_queue WHERE endpoint = ? AND id <= ?').bind(ep, r[r.length - 1].id).run();
        return J(env, req, { notes: r });
      }

      // 即時房間（大廳／一起爬）：WebSocket
      if (path === '/api/ws') {
        if (req.headers.get('Upgrade') !== 'websocket') return E(env, req, 'need websocket', 426);
        const me = await auth(env, req, url.searchParams.get('t'));
        if (!me) return E(env, req, 'unauthorized', 401);
        const room = (url.searchParams.get('room') || 'lobby').replace(/[^a-z0-9:_-]/gi, '').slice(0, 48);
        if (room.startsWith('party:')) {
          // 隊伍房間（party:隊伍代號）：只有這支隊伍的人進得來
          if (!await env.DB.prepare('SELECT 1 FROM team_members WHERE player = ? AND team = ?').bind(me.id, room.slice(6)).first()) return E(env, req, 'forbidden', 403);
        } else if (room.startsWith('mt:')) {
          // 同山遇見山友（mt:山 id）：在登山畫面的人都能進；只轉暱稱、寵物和在這座山走到哪
          if (!/^mt:[a-z0-9_]{1,24}$/.test(room)) return E(env, req, 'bad room');
        } else if (room.startsWith('u:')) {
          // 個人通知（u:自己的玩家 id）：只有本人連得上。伺服器有事要馬上告訴他（有人邀他跟隨）就往這裡送一句，遊戲端再照原本的路去拿資料
          if (room !== 'u:' + me.id) return E(env, req, 'forbidden', 403);
        } else if (room !== 'lobby') return E(env, req, 'bad room');
        const qp = url.searchParams.get('pet'), pet = qp !== null ? (/^[a-z]{1,16}$/.test(qp) ? qp : null) : me.pet;   // 現在帶著的寵物（廣場上跟在身邊）
        // 房間種類（X-Kind）和廣場編號（X-Plaza）只由這裡給：遊戲端自己帶的同名標頭先拿掉
        const kind = room.startsWith('mt:') ? 'mt' : room.startsWith('u:') ? 'me' : room === 'lobby' ? 'lobby' : 'party';
        const fwd = () => { const f = new Request(req.url, req); f.headers.set('X-Player', JSON.stringify({ id: me.id, name: me.name, pet })); f.headers.set('X-Kind', kind); f.headers.delete('X-Plaza'); return f; };
        if (room !== 'lobby') return env.ROOM.get(env.ROOM.idFromName(room)).fetch(fwd());
        // 登山口廣場：一個廣場最多 PLAZA_CAP 人，滿了就依序開到廣場 2、3…（房間自己判斷滿了沒，不會兩個人同時擠進最後一格）
        for (let n = 1; n <= PLAZA_MAX; n++) {
          const f = fwd(); f.headers.set('X-Plaza', String(n));
          const r = await env.ROOM.get(env.ROOM.idFromName(n === 1 ? 'lobby' : 'lobby' + n)).fetch(f);
          if (r.status !== 409) return r;
        }
        return E(env, req, '廣場都客滿了，等一下再來', 503);
      }

      // 熱門山入園名額：名額表＋今天用了幾個（不用登入也能看）；有帶登入碼的話多回「我今天已經登記了哪幾座」
      if (path === '/api/quota' && M === 'GET') {
        const t = clock(env, req), day = twDay(t), keys = Object.keys(QUOTA);
        const used = {}; for (const r of (await env.DB.prepare('SELECT quota, n FROM quota_count WHERE day = ?').bind(day).all()).results) used[r.quota] = r.n;
        const who = req.headers.get('Authorization') ? await auth(env, req) : null;
        const mine = who ? (await env.DB.prepare(`SELECT quota FROM quota_spots WHERE day = ? AND player = ? AND quota IN (${keys.map(() => '?').join(',')})`).bind(day, who.id, ...keys).all()).results.map(r => r.quota) : [];
        return J(env, req, { day, quotas: keys.map(k => ({ id: k, name: QUOTA[k].name, cap: QUOTA[k].cap, used: Math.min(used[k] || 0, QUOTA[k].cap), peaks: QUOTA[k].peaks })), mine });
      }

      // 以下都要登入
      const me = await auth(env, req);
      if (!me) return E(env, req, 'unauthorized', 401);

      if (path === '/api/me' && M === 'GET') {
        await env.DB.prepare('UPDATE players SET seen = ? WHERE id = ?').bind(now(), me.id).run();
        return J(env, req, { ...pub(me), login: me.pw_hash ? me.login : null });   // login 只回給自己：有設密碼才有
      }
      // 設定／更改換手機用的密碼：登入名不能跟別人重複（登入時才找得到唯一的帳號）
      if (path === '/api/password' && M === 'POST') {
        const b = await req.json().catch(() => ({}));
        const login = loginKey(b.login), pw = String(b.password || '');
        if (login.length < 2) return E(env, req, '登入名至少 2 個字');
        if (pw.length < PW_MIN) return E(env, req, `密碼至少 ${PW_MIN} 個字`);
        if (pw.length > PW_MAX) return E(env, req, `密碼最多 ${PW_MAX} 個字`);
        if (await env.DB.prepare('SELECT 1 FROM players WHERE login = ? AND id != ?').bind(login, me.id).first()) return E(env, req, '這個登入名已經有人用了，換一個（例如加上數字）', 409);
        const h = await hashPw(pw);
        try {
          await env.DB.batch([
            env.DB.prepare('UPDATE players SET login = ?, pw_hash = ?, pw_salt = ?, pw_iter = ? WHERE id = ?').bind(login, h.pw_hash, h.pw_salt, h.pw_iter, me.id),
            // 改密碼後，其他用密碼登入的手機要重新登入（這支手機和復原碼不受影響）
            env.DB.prepare('DELETE FROM sessions WHERE player = ? AND token_hash != ?').bind(me.id, me.tokenHash),
          ]);
        } catch (e) { if (!/UNIQUE/i.test(String(e && e.message))) throw e; return E(env, req, '這個登入名已經有人用了，換一個（例如加上數字）', 409); }   // 兩個人同時搶同一個名字：資料庫的唯一索引擋下來
        return J(env, req, { ok: true, login });
      }
      if (path === '/api/me' && M === 'POST') {
        const b = await req.json().catch(() => ({}));
        const name = b.name !== undefined ? (cleanName(b.name) || me.name) : me.name;
        if (name !== me.name && await nameTaken(env, name, me.id)) return E(env, req, NAME_TAKEN, 409);
        // 累積距離只會往上加（避免換手機、清存檔把排行洗掉）；換週時把本週起點設成上週結束時的累積值
        const walked = Math.max(me.walked || 0, Math.min(+b.walked || 0, 5e7)), summits = Math.max(me.summits || 0, Math.min(+b.summits || 0, 1e5));
        const wk = weekNo(), wkBase = me.wk === wk ? (me.wk_base || 0) : (me.walked || 0);
        // 全服排行的奇遇總次數（只增不減，舊版遊戲端不帶就不變）；隊伍每週目標：換週時把本週登頂起點設成上週結束時的登頂次數；第一次回報（還沒有起點）從現在開始算，以前的登頂不算進這週
        const enc = Math.max(me.enc || 0, Math.min(+b.enc || 0, 1e6)), smBase = me.sm_wk === wk ? (me.sm_base || 0) : me.sm_wk ? (me.summits || 0) : summits;
        // unlocks：我能爬的山（好友跟隨的隊長選山時取全隊交集），遊戲端有變才帶
        await env.DB.prepare('UPDATE players SET name = ?, mountain = ?, dist = ?, pet = ?, seen = ?, walked = ?, summits = ?, wk = ?, wk_base = ?, enc = ?, sm_wk = ?, sm_base = ?, unlocks = COALESCE(?, unlocks) WHERE id = ?')
          .bind(name, b.mountain === undefined ? me.mountain : (b.mountain ? String(b.mountain).slice(0, 24) : null), +b.dist >= 0 ? +b.dist : me.dist, b.pet === undefined ? me.pet : (b.pet ? String(b.pet).slice(0, 16) : null), now(), walked, summits, wk, wkBase, enc, wk, smBase, cleanUnlocks(b.unlocks), me.id).run();
        return J(env, req, { ok: true, name, week: Math.round(walked - wkBase) });
      }

      // 熱門山入園名額：出發時登記（同一天同一座山再出發不會多算）。不在名額表的山直接放行，不寫資料庫
      // 離線時出發的，遊戲端之後補送（帶 day）：只收今天的，滿了就算了
      if (path === '/api/quota/claim' && M === 'POST') {
        const b = await req.json().catch(() => ({}));
        const key = QUOTA_OF[String(b.mountain || '')], t = clock(env, req);
        if (!key) return J(env, req, { ok: true, open: true });
        if (b.day && b.day !== twDay(t)) return J(env, req, { ok: false, stale: true });
        const rl = await env.DB.prepare('INSERT INTO rate_limits (k, n, first) VALUES (?1, 1, ?2) ON CONFLICT(k) DO UPDATE SET n = CASE WHEN ?2 - first >= ?3 THEN 1 ELSE n + 1 END, first = CASE WHEN ?2 - first >= ?3 THEN ?2 ELSE first END RETURNING n')
          .bind('quota:' + me.id, now(), QUOTA_RL_WINDOW).first();
        if (rl && rl.n > QUOTA_RL_MAX) return E(env, req, '按太快了，等幾分鐘再試', 429);
        return J(env, req, Object.assign({ quota: key, name: QUOTA[key].name }, await quotaClaim(env, key, [me.id], t)));
      }

      // 雲端存檔（不含照片圖檔）
      if (path === '/api/save' && M === 'GET') {
        const s = await env.DB.prepare('SELECT data, updated FROM saves WHERE id = ?').bind(me.id).first();
        return J(env, req, s ? { data: s.data, updated: s.updated } : { data: null });
      }
      if (path === '/api/save' && M === 'POST') {
        const txt = await req.text();
        if (txt.length > MAX_SAVE) return E(env, req, '存檔太大');
        try { JSON.parse(txt); } catch (e) { return E(env, req, '存檔格式不對'); }
        await env.DB.prepare('INSERT INTO saves (id, data, updated) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated = excluded.updated').bind(me.id, txt, now()).run();
        return J(env, req, { ok: true, updated: now() });
      }

      // 推播訂閱（設定頁的「通知」開關）
      if (path === '/api/push/sub' && (M === 'POST' || M === 'DELETE')) {
        const b = await req.json().catch(() => ({})), ep = String(b.endpoint || '');
        if (!/^https:\/\/[^\s]{10,800}$/.test(ep)) return E(env, req, '訂閱資料不對');
        if (M === 'DELETE') { await env.DB.prepare('DELETE FROM push_subs WHERE endpoint = ? AND player = ?').bind(ep, me.id).run(); return J(env, req, { ok: true }); }
        await env.DB.prepare('INSERT INTO push_subs (endpoint, player, created) VALUES (?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET player = excluded.player').bind(ep, me.id, now()).run();
        return J(env, req, { ok: true });
      }
      // 關掉遊戲時：登山客預計走到山頂前的時間（at 為空＝取消，例如玩家回到遊戲了）
      if (path === '/api/eta' && M === 'POST') {
        const b = await req.json().catch(() => ({}));
        if (!b.at) { await env.DB.prepare('DELETE FROM eta WHERE player = ?').bind(me.id).run(); return J(env, req, { ok: true }); }
        const at = Math.max(now() + 60e3, Math.min(+b.at || 0, now() + 3 * 864e5));
        await env.DB.prepare('INSERT INTO eta (player, mountain, name, at, sent) VALUES (?, ?, ?, ?, 0) ON CONFLICT(player) DO UPDATE SET mountain = excluded.mountain, name = excluded.name, at = excluded.at, sent = 0')
          .bind(me.id, String(b.mountain || '').slice(0, 24), cleanName(b.name) || '山', at).run();
        return J(env, req, { ok: true });
      }

      // 好友
      if (path === '/api/friends' && M === 'GET') {
        // 每位好友的好感一起回（一對好友一列 affinity：lo＝id 小的、hi＝大的）；aff＝規則（等級門檻、怎麼加），遊戲端照這個畫「還差多少」
        const r = await env.DB.prepare(`SELECT p.*, a.pts AS a_pts, a.m_lo AS a_mlo, a.m_hi AS a_mhi, a.tops AS a_tops, a.day AS a_day, a.d_tot AS a_dtot, a.lv10 AS a_lv10, f.created AS f_created
          FROM friends f JOIN players p ON p.id = f.b LEFT JOIN affinity a ON a.lo = MIN(f.a, f.b) AND a.hi = MAX(f.a, f.b)
          WHERE f.a = ? AND p.banned = 0 ORDER BY p.seen DESC`).bind(me.id).all();
        const day = twDay(clock(env, req));
        return J(env, req, { friends: r.results.map(p => ({ ...friendPub(p), aff: affPub(p, day) })), max: friendMax(env), aff: AFF_RULES });
      }
      if (path === '/api/friends' && M === 'POST') {
        const b = await req.json().catch(() => ({}));
        // 用好友碼加，或在登山口廣場點對方角色直接加（給對方的 id）
        const code = String(b.code || '').toUpperCase().replace(/[^A-Z0-9]/g, ''), pid = String(b.id || '').replace(/[^0-9a-f]/g, '');
        const f = pid ? await env.DB.prepare('SELECT * FROM players WHERE id = ? AND banned = 0').bind(pid).first()
          : await env.DB.prepare('SELECT * FROM players WHERE code = ? AND banned = 0').bind(code).first();
        if (!f) return E(env, req, pid ? '找不到這位山友' : '找不到這個好友碼', 404);
        if (f.id === me.id) return E(env, req, '這是你自己的好友碼');
        // 好友上限：已經是好友就不再算；兩邊（加的人、被加的人）都要沒滿
        if (!await env.DB.prepare('SELECT 1 FROM friends WHERE a = ? AND b = ?').bind(me.id, f.id).first()) {
          const cnt = await env.DB.prepare('SELECT (SELECT COUNT(*) FROM friends WHERE a = ?) AS mine, (SELECT COUNT(*) FROM friends WHERE a = ?) AS theirs').bind(me.id, f.id).first();
          if (cnt.mine >= friendMax(env) || cnt.theirs >= friendMax(env)) return E(env, req, `好友已經 ${friendMax(env)} 位了，先整理一下再加`, 409);
        }
        await env.DB.batch([
          env.DB.prepare('INSERT OR IGNORE INTO friends (a, b, created) VALUES (?, ?, ?)').bind(me.id, f.id, now()),
          env.DB.prepare('INSERT OR IGNORE INTO friends (a, b, created) VALUES (?, ?, ?)').bind(f.id, me.id, now())
        ]);
        return J(env, req, { friend: friendPub(f) });
      }
      if ((m = path.match(/^\/api\/friends\/([0-9a-f]+)$/)) && M === 'DELETE') {
        // 移除好友：兩個方向一起刪；兩人之間還沒回覆的邀請一併取消。已經接受、正在一起爬的邀請不動（爬到一半隊伍不會散）
        // 好感度留著（affinity、aff_tops 不刪）：不是好友時加不了（affAdd 要先有 friends），再加回來接著算
        await env.DB.batch([
          env.DB.prepare('DELETE FROM friends WHERE a = ? AND b = ?').bind(me.id, m[1]),
          env.DB.prepare('DELETE FROM friends WHERE a = ? AND b = ?').bind(m[1], me.id),
          env.DB.prepare("DELETE FROM invites WHERE status = 'pending' AND ((host = ? AND guest = ?) OR (host = ? AND guest = ?))").bind(me.id, m[1], m[1], me.id)
        ]);
        return J(env, req, { ok: true });
      }

      // 好友好感度：一起爬時回報（一起走的公尺數、登頂了）。之後的「好友跟隨」也走這一條
      // { mountain, walk:{ 隊友 id: 公尺 }, top:true, mates:[隊友 id] }：每位隊友要跟我同一隊、同一座山才算；公尺數一次最多 AFF.WALK_CALL_MAX
      if (path === '/api/affinity' && M === 'POST') {
        const b = await req.json().catch(() => ({}));
        if (await affLimited(env, me)) return E(env, req, '按太快了，等幾分鐘再試', 429);
        const mt = String(b.mountain || '').slice(0, 24), day = twDay(clock(env, req));
        const walk = b.walk && typeof b.walk === 'object' ? b.walk : {};
        const ids = [...new Set([...Object.keys(walk), ...(b.top && Array.isArray(b.mates) ? b.mates : [])])].map(String).filter(id => /^[0-9a-f]{16}$/.test(id) && id !== me.id).slice(0, 5);
        const done = [];
        for (const id of ids) {
          if (!mt || !await sameParty(env, me.id, id, mt)) continue;
          const meters = Math.max(0, Math.min(AFF.WALK_CALL_MAX, +walk[id] || 0));
          if (meters > 0) await affGain(env, me.id, id, 'walk', day, meters);
          if (b.top) await affTop(env, me.id, id, mt, day);
          done.push(id);
        }
        return J(env, req, { ok: true, counted: done });
      }
      // 按好友照片的愛心：照片主人是好友才算；同一張照片只算一次（取消再按不再加）
      if (path === '/api/affinity/like' && M === 'POST') {
        const b = await req.json().catch(() => ({}));
        if (await affLimited(env, me)) return E(env, req, '按太快了，等幾分鐘再試', 429);
        const pid = String(b.photo || '').replace(/[^0-9a-f]/g, '').slice(0, 40), ph = pid && await env.DB.prepare("SELECT owner FROM photos WHERE id = ? AND status = 'ok'").bind(pid).first();
        if (ph && ph.owner !== me.id) await env.DB.prepare('INSERT OR IGNORE INTO photo_likes (photo, player, created) VALUES (?, ?, ?)').bind(pid, me.id, now()).run();   // 實景照片：每週告訴拍照的人有幾位按了喜歡（不分是不是好友）
        if (!ph || ph.owner === me.id || !await env.DB.prepare('SELECT 1 FROM friends WHERE a = ? AND b = ?').bind(me.id, ph.owner).first()) return J(env, req, { ok: true, counted: false });
        const ins = await env.DB.prepare('INSERT OR IGNORE INTO aff_likes (player, photo, created) VALUES (?, ?, ?)').bind(me.id, pid, now()).run();
        if (ins.meta.changes) await affGain(env, me.id, ph.owner, 'like', twDay(clock(env, req)));
        return J(env, req, { ok: true, counted: !!ins.meta.changes });
      }

      // 一起爬：邀請
      if (path === '/api/invites' && M === 'GET') {
        const r = await env.DB.prepare(`SELECT i.*, h.name AS host_name, g.name AS guest_name FROM invites i
          JOIN players h ON h.id = i.host JOIN players g ON g.id = i.guest
          WHERE (i.guest = ? OR i.host = ? OR (i.status = 'accepted' AND EXISTS (SELECT 1 FROM invites j WHERE j.guest = ? AND j.status = 'accepted' AND j.host = i.host AND j.mountain = i.mountain)))
          AND i.created > ? ORDER BY i.created DESC LIMIT 20`).bind(me.id, me.id, me.id, now() - INVITE_MS).all();   // 也列出同隊其他隊友接受的邀請：被邀的人才知道隊伍有幾個人
        return J(env, req, { invites: r.results });
      }
      // 好友跟隨：隊長「邀請跟隨」好友（還沒有隊伍就先建一支，自己當隊長）
      if (path === '/api/invites' && M === 'POST') {
        const b = await req.json().catch(() => ({})), fid = String(b.friend || '');
        if (await teamLimited(env, me)) return E(env, req, '按太快了，等幾分鐘再試', 429);
        const fr = await env.DB.prepare('SELECT 1 FROM friends WHERE a = ? AND b = ?').bind(me.id, fid).first();
        if (!fr) return E(env, req, '只能邀請好友');
        let tm = await myTeam(env, me.id);
        if (tm && tm.leader !== me.id) return E(env, req, '只有隊長可以邀請跟隨', 403);
        if (!tm) {   // 建隊：先寫自己這一列（一個人只能在一隊，主鍵擋住同時按兩次），成功才建隊伍
          const id = rid(8), j = await env.DB.prepare('INSERT INTO team_members (player, team, joined) VALUES (?, ?, ?) ON CONFLICT(player) DO NOTHING').bind(me.id, id, now()).run();
          if (j.meta.changes) await env.DB.prepare('INSERT INTO teams (id, leader, trip, created) VALUES (?, ?, 0, ?)').bind(id, me.id, now()).run();
          tm = await myTeam(env, me.id);
          if (!tm) return E(env, req, '隊伍建不起來，等一下再試', 409);
        }
        const n = await env.DB.prepare('SELECT COUNT(*) AS n, SUM(player = ?2) AS has FROM team_members WHERE team = ?1').bind(tm.id, fid).first();
        if (n.has) return E(env, req, '已經在你的隊伍裡了');
        if (n.n >= TEAM.MAX) return E(env, req, `隊伍已經 ${TEAM.MAX} 人滿了`, 409);
        const id = rid(8);
        await env.DB.batch([
          env.DB.prepare("DELETE FROM invites WHERE host = ? AND guest = ? AND status = 'pending'").bind(me.id, fid),   // 同一位好友只留最新的一張
          env.DB.prepare('INSERT INTO invites (id, host, guest, mountain, created, team) VALUES (?, ?, ?, ?, ?, ?)').bind(id, me.id, fid, '', now(), tm.id),
        ]);
        await poke(env, fid, 'invite');   // 對方遊戲開著：馬上跳邀請小視窗（不用等他下一次來拿）。要排在手機推播前面：推播要等一秒左右
        await notify(env, fid, `${me.name} 邀你跟隨`, '打開山友大廳的「好友」，看看要不要加入隊伍一起爬。', 'invite');
        return J(env, req, { id });
      }
      // 回覆邀請：接受＝加入隊伍。一句有條件的新增：隊伍還在、還沒滿 TEAM.MAX、這張邀請還沒回覆、我還沒在別的隊伍，才加得進去
      if ((m = path.match(/^\/api\/invites\/([0-9a-f]+)$/)) && M === 'POST') {
        const b = await req.json().catch(() => ({}));
        if (await teamLimited(env, me)) return E(env, req, '按太快了，等幾分鐘再試', 429);
        const inv = await env.DB.prepare('SELECT * FROM invites WHERE id = ?').bind(m[1]).first();
        if (!inv || inv.guest !== me.id) return E(env, req, 'not found', 404);
        if (!b.accept || !inv.team) { await env.DB.prepare("UPDATE invites SET status = 'declined' WHERE id = ? AND status = 'pending'").bind(m[1]).run(); return J(env, req, Object.assign({ ok: true, status: 'declined' }, await teamPayload(env, me, clock(env, req)))); }
        const mine = await myTeam(env, me.id);
        if (mine && mine.id !== inv.team) {   // 自己建了隊伍但還沒有人加入：直接收掉，跟去別人的隊伍
          const c = await env.DB.prepare('SELECT COUNT(*) AS n FROM team_members WHERE team = ?').bind(mine.id).first();
          if (mine.leader !== me.id || c.n > 1) return E(env, req, '你已經在別的隊伍了，先離開再加入', 409);
          await env.DB.batch([env.DB.prepare('DELETE FROM team_members WHERE team = ?').bind(mine.id), env.DB.prepare('DELETE FROM teams WHERE id = ?').bind(mine.id), env.DB.prepare("DELETE FROM invites WHERE team = ? AND status = 'pending'").bind(mine.id)]);
        }
        const j = await env.DB.prepare(`INSERT INTO team_members (player, team, joined) SELECT ?1, ?2, ?3 WHERE (SELECT COUNT(*) FROM team_members WHERE team = ?2) < ?4
            AND EXISTS (SELECT 1 FROM teams WHERE id = ?2) AND EXISTS (SELECT 1 FROM invites WHERE id = ?5 AND guest = ?1 AND team = ?2 AND status = 'pending') ON CONFLICT(player) DO NOTHING`)
          .bind(me.id, inv.team, now(), TEAM.MAX, inv.id).run();
        if (!j.meta.changes) {
          const st = await env.DB.prepare('SELECT (SELECT COUNT(*) FROM team_members WHERE team = ?1) AS n, EXISTS (SELECT 1 FROM teams WHERE id = ?1) AS live').bind(inv.team).first();
          if (!st.live) await env.DB.prepare("UPDATE invites SET status = 'declined' WHERE id = ?").bind(inv.id).run();
          return E(env, req, !st.live ? '這支隊伍已經解散了' : st.n >= TEAM.MAX ? `隊伍已經 ${TEAM.MAX} 人滿了` : '這張邀請已經用過了', 409);
        }
        await env.DB.prepare("UPDATE invites SET status = 'accepted' WHERE id = ?").bind(inv.id).run();
        await notify(env, inv.host, `${me.name} 加入你的隊伍了`, '人到齊了，就在「我的隊伍」選一座山，全隊一起出發。', 'invite');
        return J(env, req, Object.assign({ ok: true, status: 'accepted' }, await teamPayload(env, me, clock(env, req))));
      }

      // 好友跟隨：我的隊伍（隊員、這一趟每個人走到哪、最近幾趟、隊長能選哪幾座山、收到的邀請）
      if (path === '/api/team' && M === 'GET') return J(env, req, await teamPayload(env, me, clock(env, req)));
      // 回報這一趟的進度：{ trip, dist, eta（關著遊戲時預估幾點登頂）, top（登頂了）}；回傳最新的隊伍資料
      if (path === '/api/team/sync' && M === 'POST') {
        const b = await req.json().catch(() => ({})), t = clock(env, req);
        if (await teamLimited(env, me)) return E(env, req, '按太快了，等幾分鐘再試', 429);
        const tm = await myTeam(env, me.id), trip = Math.floor(+b.trip) || 0;
        if (tm && b.gear !== undefined) await env.DB.prepare('UPDATE team_members SET gear = ? WHERE player = ?').bind(gearClean(b.gear), me.id).run();   // 遊戲端只在裝備狀況變了才送
        if (tm && trip > 0) {
          const eta = +b.eta > 0 ? Math.max(t, Math.min(t + 3 * 864e5, +b.eta)) : 0;
          await env.DB.prepare(`UPDATE team_runs SET dist = MAX(dist, ?4), at = ?5, eta = CASE WHEN ?6 > 0 THEN ?6 ELSE eta END,
              summited = CASE WHEN summited = 0 AND ?7 = 1 THEN ?5 ELSE summited END WHERE team = ?1 AND trip = ?2 AND player = ?3`)
            .bind(tm.id, trip, me.id, Math.max(0, Math.min(1e5, +b.dist || 0)), t, eta, b.top ? 1 : 0).run();
        }
        return J(env, req, await teamPayload(env, me, t));
      }
      // 幫隊友修裝備：同一隊、他回報過這件該修理了才行；每位隊友每天一次。記一筆 gear_gifts，對方下次拿隊伍資料時收到、修好、回報收到（ack）；兩人是好友的話好感 +GIFT_PTS
      if (path === '/api/team/gearfix' && M === 'POST') {
        const b = await req.json().catch(() => ({})), t = clock(env, req), to = String(b.to || ''), item = String(b.item || '');
        if (await teamLimited(env, me)) return E(env, req, '按太快了，等幾分鐘再試', 429);
        const tm = await myTeam(env, me.id), dst = tm && to !== me.id ? (await teamMembers(env, tm.id)).find(p => p.id === to) : null, g = dst && gearRead(dst.gear);
        if (!g || !g.warn.some(w => w.id === item)) return E(env, req, '這位山友的裝備已經沒問題了', 409);
        const day = twDay(t), r = await env.DB.prepare('INSERT INTO gear_gifts (id, frm, dst, item, day, at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(frm, dst, day) DO NOTHING').bind(crypto.randomUUID(), me.id, to, item, day, t).run();
        if (!r.meta.changes) return E(env, req, '今天已經幫過這位山友了，明天再來', 409);
        g.warn = g.warn.filter(w => w.id !== item);
        await env.DB.prepare('UPDATE team_members SET gear = ? WHERE player = ?').bind(JSON.stringify(g), to).run();
        await affGain(env, me.id, to, 'gift', day);
        return J(env, req, await teamPayload(env, me, t));
      }
      if (path === '/api/team/gearfix/ack' && M === 'POST') {
        const b = await req.json().catch(() => ({})), ids = (Array.isArray(b.ids) ? b.ids : []).map(String).filter(x => /^[0-9a-f-]{36}$/.test(x)).slice(0, 10);
        for (const id of ids) await env.DB.prepare('UPDATE gear_gifts SET taken = 1 WHERE id = ? AND dst = ?').bind(id, me.id).run();
        return J(env, req, { ok: true });
      }
      // 隊長選下一座山，全隊一起出發：上一趟要全員登頂、這座山要全隊都能爬（teamPick）、熱門山幫全隊一次登記名額（不夠全隊用就不能出發）
      if (path === '/api/team/go' && M === 'POST') {
        const b = await req.json().catch(() => ({})), t = clock(env, req), mt = String(b.mountain || '');
        if (await teamLimited(env, me)) return E(env, req, '按太快了，等幾分鐘再試', 429);
        if (!/^[a-z0-9_]{1,24}$/.test(mt)) return E(env, req, '沒有這座山');
        if (b.unlocks) await env.DB.prepare('UPDATE players SET unlocks = COALESCE(?, unlocks) WHERE id = ?').bind(cleanUnlocks(b.unlocks), me.id).run();   // 隊長最新的解鎖
        let tm = await myTeam(env, me.id);
        if (!tm) return E(env, req, '你還沒有隊伍');
        await teamTick(env, tm.id, t); tm = await myTeam(env, me.id);
        if (tm.leader !== me.id) return E(env, req, '只有隊長可以選山', 403);
        const cur = tm.trip ? await env.DB.prepare('SELECT done FROM team_trips WHERE team = ? AND trip = ?').bind(tm.id, tm.trip).first() : null;
        if (cur && !cur.done) return E(env, req, '還有隊友沒登頂，全員登頂後才能選下一座', 409);
        const mem = await teamMembers(env, tm.id), pk = teamPick(mem);
        if (!pk.ok.includes(mt)) return E(env, req, `${(pk.lack[mt] || ['大家']).join('、')}還沒解鎖這座山`, 409);
        const key = QUOTA_OF[mt];
        if (key) { const q = await quotaClaim(env, key, mem.map(p => p.id), t); if (!q.ok) return J(env, req, { ok: false, full: true, name: QUOTA[key].name, left: Math.max(0, q.cap - q.used), need: q.miss, size: mem.length }); }
        // 出發：一句有條件的 UPDATE（還是我當隊長、還在同一趟、隊伍還是剛剛算交集的那幾個人），成功才寫這一趟
        const ids = mem.map(p => p.id).sort();
        const up = await env.DB.prepare('UPDATE teams SET trip = trip + 1 WHERE id = ?1 AND leader = ?2 AND trip = ?3 AND (SELECT COUNT(*) FROM team_members WHERE team = ?1) = ?4 RETURNING trip').bind(tm.id, me.id, tm.trip, ids.length).first();
        if (!up) return E(env, req, '隊伍剛剛有變動，再選一次', 409);
        const maps = mem.map(unlockMap);
        await env.DB.batch([
          env.DB.prepare('INSERT INTO team_trips (team, trip, mountain, day, started, members) VALUES (?, ?, ?, ?, ?, ?)').bind(tm.id, up.trip, mt, twDay(t), t, JSON.stringify(ids)),
          ...mem.map((p, i) => env.DB.prepare('INSERT INTO team_runs (team, trip, player, dist, at, eta) VALUES (?, ?, ?, 0, ?, ?)').bind(tm.id, up.trip, p.id, t, maps[i][mt] ? t + maps[i][mt] * 60e3 : 0)),
        ]);
        const nm = cleanName(b.name) || '下一座山';
        for (const p of mem) if (p.id !== me.id) await notify(env, p.id, '隊長帶大家出發了', `${me.name}選了${nm}，你會照自己的速度跟著走。`, 'team');
        return J(env, req, Object.assign({ ok: true }, await teamPayload(env, me, t)));
      }
      // 隊員離開隊伍（隊長要用解散）：還沒走完的那一趟不算他了，其他人都登頂的話就算這一趟完成
      if (path === '/api/team/leave' && M === 'POST') {
        const t = clock(env, req);
        if (await teamLimited(env, me)) return E(env, req, '按太快了，等幾分鐘再試', 429);
        const tm = await myTeam(env, me.id);
        if (tm && tm.leader === me.id) return E(env, req, '隊長要用「解散隊伍」');
        if (tm) {
          await env.DB.batch([
            env.DB.prepare('DELETE FROM team_members WHERE player = ? AND team = ?').bind(me.id, tm.id),
            env.DB.prepare('DELETE FROM team_runs WHERE team = ? AND player = ? AND trip IN (SELECT trip FROM team_trips WHERE team = ? AND done = 0)').bind(tm.id, me.id, tm.id),
          ]);
          await teamDone(env, tm.id, t);
          await notify(env, tm.leader, `${me.name} 離開隊伍了`, '打開山友大廳的「好友」看看隊伍。', 'team');
        }
        return J(env, req, await teamPayload(env, me, t));
      }
      // 隊長解散隊伍：先刪隊伍那一列（確定是我當隊長），之後誰都加不進來，再清掉隊員和還沒回覆的邀請
      if (path === '/api/team/disband' && M === 'POST') {
        const t = clock(env, req);
        if (await teamLimited(env, me)) return E(env, req, '按太快了，等幾分鐘再試', 429);
        const tm = await myTeam(env, me.id);
        if (!tm) return J(env, req, await teamPayload(env, me, t));
        const del = await env.DB.prepare('DELETE FROM teams WHERE id = ? AND leader = ? RETURNING id').bind(tm.id, me.id).first();
        if (!del) return E(env, req, '只有隊長可以解散隊伍', 403);
        const mem = await teamMembers(env, tm.id);
        await env.DB.batch([
          env.DB.prepare('DELETE FROM team_members WHERE team = ?').bind(tm.id),
          env.DB.prepare("DELETE FROM invites WHERE team = ? AND status = 'pending'").bind(tm.id),
          env.DB.prepare('DELETE FROM team_runs WHERE team = ? AND trip IN (SELECT trip FROM team_trips WHERE team = ? AND done = 0)').bind(tm.id, tm.id),
        ]);
        for (const p of mem) if (p.id !== me.id) await notify(env, p.id, '隊伍解散了', `${me.name}解散了隊伍，接下來自己慢慢走。`, 'team');
        return J(env, req, await teamPayload(env, me, t));
      }

      // 照片：上傳（原始 jpeg 位元組放在 body，其他資訊放網址參數）
      if (path === '/api/photos' && M === 'POST') {
        const type = req.headers.get('Content-Type') || '';
        if (!/^image\/(jpeg|webp|png)$/.test(type)) return E(env, req, '只接受 jpg / webp / png');
        const buf = await req.arrayBuffer();
        if (buf.byteLength > MAX_PHOTO) return E(env, req, '照片太大了');
        if (buf.byteLength < 2000) return E(env, req, '照片太小了');
        const day = await env.DB.prepare('SELECT COUNT(*) AS n FROM photos WHERE owner = ? AND created > ?').bind(me.id, now() - 864e5).first();
        if (day.n >= DAILY_PHOTOS) return E(env, req, `今天已經上傳 ${DAILY_PHOTOS} 張了，明天再來`);
        const pz = await pauseOf(env, me.id);
        if (pz) return J(env, req, { error: `上傳照片暫停到 ${+twDay(pz.until).slice(5, 7)}/${+twDay(pz.until).slice(8)}`, pause: pz }, 403);
        const mt = String(url.searchParams.get('mountain') || '').slice(0, 24), mm = Math.max(0, +url.searchParams.get('m') || 0);
        const alt = Math.round(+url.searchParams.get('alt') || 0), cap = cleanText(url.searchParams.get('caption')).slice(0, 40);
        const sq = String(url.searchParams.get('shot') || ''), shot = /^\d{4}-\d{2}-\d{2}$/.test(sq) && !isNaN(Date.parse(sq)) && sq <= twDay(now()) ? sq : null;   // 拍攝日期：不能是以後的日子，格式不對就當沒寫
        if (!mt) return E(env, req, '缺少山的名稱');
        const id = rid(10), band = Math.floor(mm / 500);
        await env.DB.batch([
          env.DB.prepare('INSERT INTO photos (id, owner, mountain, m, alt, band, caption, shot, status, bytes, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, \'pending\', ?, ?)').bind(id, me.id, mt, mm, alt, band, cap, shot, buf.byteLength, now()),
          env.DB.prepare('INSERT INTO photo_blobs (id, type, data) VALUES (?, ?, ?)').bind(id, type, buf)
        ]);
        return J(env, req, { id, status: 'pending', band });
      }
      // 照片：某座山某一段（每 500 公尺一組）
      if (path === '/api/photos' && M === 'GET') {
        const mt = String(url.searchParams.get('mountain') || ''), band = url.searchParams.get('band');
        let r;
        if (band !== null) r = await env.DB.prepare('SELECT p.id, p.owner, p.mountain, p.m, p.alt, p.band, p.caption, p.shot, p.status, p.created, pl.name AS by FROM photos p LEFT JOIN players pl ON pl.id = p.owner WHERE p.mountain = ? AND p.band = ? AND (p.status = \'ok\' OR p.owner = ?) ORDER BY p.created DESC LIMIT 30').bind(mt, +band, me.id).all();
        else if (url.searchParams.get('mine')) {   // 我上傳的（seen：一共被看過幾次，我的分享地圖用）：退回的寫原因（why），那句話被拿掉的也說（cut）；pause：現在有沒有暫停上傳
          r = await env.DB.prepare('SELECT id, mountain, m, alt, band, caption, shot, seen, status, reason, cap_cut, created FROM photos WHERE owner = ? ORDER BY created DESC LIMIT 100').bind(me.id).all();
          return J(env, req, { photos: r.results.map(({ reason, cap_cut, ...p }) => Object.assign(p, reason && REVIEW.REASONS[reason] ? { why: REVIEW.REASONS[reason].msg } : {}, cap_cut ? { cut: REVIEW.CUT_MSG } : {})), pause: await pauseOf(env, me.id) });
        }
        else r = await env.DB.prepare('SELECT band, COUNT(*) AS n FROM photos WHERE mountain = ? AND status = \'ok\' GROUP BY band').bind(mt).all();
        return J(env, req, { photos: r.results });
      }
      // ───── 好友送禮（規則在上面的 GIFT）─────
      // 今天我送了誰什麼（送禮視窗畫「今天送過了」「寶物還能送幾件」）
      const giftSent = async day => {
        const r = (await env.DB.prepare('SELECT dst, kind FROM gifts WHERE frm = ? AND day = ?').bind(me.id, day).all()).results;
        return { daily: r.filter(x => x.kind !== 'treasure').map(x => x.dst), treasure: r.filter(x => x.kind === 'treasure').length, max: GIFT.TREASURE_DAY };
      };
      if (path === '/api/gifts' && M === 'GET') {
        const day = twDay(clock(env, req));
        const g = (await env.DB.prepare('SELECT g.id, g.frm, g.kind, g.item, g.img, g.cap, g.at, p.name AS from_name FROM gifts g JOIN players p ON p.id = g.frm WHERE g.dst = ? AND g.taken = 0 ORDER BY g.at LIMIT ?').bind(me.id, GIFT.LIST).all()).results;
        return J(env, req, { gifts: g, sent: await giftSent(day) });
      }
      // { to, kind, item（寶物 id；明信片是哪座山的山 id）, img、cap（明信片）}：對方要是好友；送的東西遊戲端先檢查（寶物一定留一件），伺服器擋次數
      if (path === '/api/gift' && M === 'POST') {
        const b = await req.json().catch(() => ({}));
        if (await giftLimited(env, me)) return E(env, req, '送太快了，等幾分鐘再試', 429);
        const to = String(b.to || ''), kind = String(b.kind || ''), day = twDay(clock(env, req));
        if (!GIFT.KINDS.includes(kind) || to === me.id || !await env.DB.prepare('SELECT 1 FROM friends WHERE a = ? AND b = ?').bind(me.id, to).first()) return E(env, req, '只能送給好友');
        const id = rid(8), t = now();
        if (kind === 'treasure') {
          const item = String(b.item || '');
          if (!TREASURE_ID.test(item)) return E(env, req, '這件寶物不能送');
          // 一句 SQL 數今天送了幾件再寫入：兩支手機同時送也不會超過
          const r = await env.DB.prepare("INSERT INTO gifts (id, frm, dst, kind, item, day, at) SELECT ?1, ?2, ?3, 'treasure', ?4, ?5, ?6 WHERE (SELECT COUNT(*) FROM gifts WHERE frm = ?2 AND day = ?5 AND kind = 'treasure') < ?7")
            .bind(id, me.id, to, item, day, t, GIFT.TREASURE_DAY).run();
          if (!r.meta.changes) return E(env, req, `今天的寶物送完了（每天 ${GIFT.TREASURE_DAY} 件），明天再送`, 409);
        } else {
          const img = kind === 'card' ? String(b.img || '') : null;
          if (kind === 'card' && (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(img) || img.length > GIFT.IMG_MAX)) return E(env, req, '這張明信片寄不出去，換一張試試');
          try { await env.DB.prepare('INSERT INTO gifts (id, frm, dst, kind, item, img, cap, day, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(id, me.id, to, kind, kind === 'card' && /^[a-z0-9_]{1,24}$/.test(String(b.item || '')) ? String(b.item) : null, img, kind === 'card' ? cleanText(b.cap).slice(0, 40) : null, day, t).run(); }
          catch (e) { if (!/UNIQUE/i.test(String(e && e.message))) throw e; return E(env, req, '今天已經送過他了，明天再送', 409); }
        }
        poke(env, to, 'gift');   // 對方開著遊戲就馬上跳「收到禮物」
        return J(env, req, { ok: true, sent: await giftSent(day) });
      }
      // 收下：{ ids }；只回這次真的收下的那幾件（遊戲端照這份給東西，兩支手機同時按也只給一次）；收下後明信片的圖在伺服器清掉
      if (path === '/api/gifts/ack' && M === 'POST') {
        const b = await req.json().catch(() => ({}));
        const ids = (Array.isArray(b.ids) ? b.ids : []).map(String).filter(x => /^[0-9a-f]{16}$/.test(x)).slice(0, GIFT.LIST);
        if (!ids.length) return J(env, req, { ok: true, ids: [] });
        const r = await env.DB.prepare(`UPDATE gifts SET taken = 1, img = NULL WHERE dst = ? AND taken = 0 AND id IN (${ids.map(() => '?').join(',')}) RETURNING id`).bind(me.id, ...ids).all();
        return J(env, req, { ok: true, ids: r.results.map(x => x.id) });
      }
      // ───── 隊伍每週目標：達成後每位隊員各領一次（一人一週一次；山幣在遊戲端給）─────
      if (path === '/api/team/goal/claim' && M === 'POST') {
        const tm = await myTeam(env, me.id), g = tm && await teamGoal(env, tm.id, me.id);
        if (!g || g.have < g.need) return E(env, req, '這週的隊伍目標還沒達成', 409);
        const r = await env.DB.prepare('INSERT OR IGNORE INTO team_goal_claims (player, week, team, at) VALUES (?, ?, ?, ?)').bind(me.id, g.week, tm.id, now()).run();
        return J(env, req, { ok: true, granted: !!r.meta.changes, week: g.week });
      }
      // ───── 全服排行：?by=summits（登頂次數）／enc（奇遇次數），都是累積總數 ─────
      if (path === '/api/rank' && M === 'GET') {
        const by = RANK.BY[url.searchParams.get('by')] ? url.searchParams.get('by') : 'summits', col = RANK.BY[by], t = now();
        let c = rankCache[by];
        if (!c || t - c.t > RANK.CACHE_MS) {
          const rows = (await env.DB.prepare(`SELECT id, name, ${col} AS n FROM players WHERE banned = 0 AND ${col} > 0 ORDER BY ${col} DESC, created LIMIT ?`).bind(RANK.TOP).all()).results;
          rows.forEach((x, i) => x.rank = i && x.n === rows[i - 1].n ? rows[i - 1].rank : i + 1);   // 一樣多的同名次
          c = rankCache[by] = { t, rows };
        }
        const mine = me[col] || 0, above = mine ? (await env.DB.prepare(`SELECT COUNT(*) AS k FROM players WHERE banned = 0 AND ${col} > ?`).bind(mine).first()).k : null;
        return J(env, req, { by, top: c.rows.map(x => ({ rank: x.rank, name: x.name, n: x.n, me: x.id === me.id })), me: { n: mine, rank: mine ? above + 1 : null }, max: RANK.TOP, every: RANK.CACHE_MS });
      }
      // ───── 好感最高等級：合照相簿（兩人每次一起登頂一張；aff_album 從這版開始記）─────
      if (path === '/api/friends/album' && M === 'GET') {
        const fid = String(url.searchParams.get('id') || '');
        if (!await env.DB.prepare('SELECT 1 FROM friends WHERE a = ? AND b = ?').bind(me.id, fid).first()) return E(env, req, '只能看好友的');
        const [lo, hi] = affPair(me.id, fid);
        const r = (await env.DB.prepare('SELECT day, mountain FROM aff_album WHERE lo = ? AND hi = ? ORDER BY day DESC LIMIT 200').bind(lo, hi).all()).results;
        const first = await env.DB.prepare('SELECT day, mountain FROM aff_album WHERE lo = ? AND hi = ? ORDER BY day LIMIT 1').bind(lo, hi).first();
        return J(env, req, { album: r, first: first || null });
      }
      // ───── 回憶錄：和誰一起登頂（只讀，不改資料）。讀 aff_album：兩人都回報、真的加到好感才有一列，不會被清（aff_tops 幾天後就清掉）；不是好友了也照樣列 ─────
      if (path === '/api/memo/tops' && M === 'GET') {
        const r = (await env.DB.prepare('SELECT t.day, t.mountain, p.name FROM aff_album t JOIN players p ON p.id = (CASE WHEN t.lo = ?1 THEN t.hi ELSE t.lo END) WHERE t.lo = ?1 OR t.hi = ?1 ORDER BY t.day DESC LIMIT 1000').bind(me.id).all()).results;
        return J(env, req, { tops: r });
      }
      // 實景照片：打開拍立得牆看到的照片記「看過」（只記審核通過、不是自己的；同一人同一張一週一次）
      if (path === '/api/photos/seen' && M === 'POST') {
        const b = await req.json().catch(() => ({}));
        const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map(x => String(x).replace(/[^0-9a-f]/g, '').slice(0, 40)).filter(Boolean))].slice(0, PHOTO.SEEN_MAX);
        if (!ids.length) return J(env, req, { ok: true, n: 0 });
        if (await seenLimited(env, me)) return E(env, req, '按太快了，等幾分鐘再試', 429);
        const r = await env.DB.prepare("INSERT OR IGNORE INTO photo_views (photo, player, week) SELECT p.id, ?1, ?2 FROM photos p WHERE p.id IN (SELECT value FROM json_each(?3)) AND p.status = 'ok' AND p.owner != ?1").bind(me.id, twWeek(clock(env, req)), JSON.stringify(ids)).run();
        return J(env, req, { ok: true, n: r.meta.changes });
      }
      // 實景照片：看大圖按「謝謝分享」（只收審核通過、不是自己的；同一人同一張只算一次，跟「看過」共用防亂送的次數）
      if ((m = path.match(/^\/api\/photos\/([0-9a-f]+)\/thanks$/)) && M === 'POST') {
        if (await seenLimited(env, me)) return E(env, req, '按太快了，等幾分鐘再試', 429);
        const r = await env.DB.prepare("INSERT OR IGNORE INTO photo_thanks (photo, player, created) SELECT id, ?2, ?3 FROM photos WHERE id = ?1 AND status = 'ok' AND owner != ?2").bind(m[1], me.id, now()).run();
        return J(env, req, { ok: true, n: r.meta.changes });
      }
      // 實景照片：我的照片某一週（不給就是上週）有幾位山友看過、幾位按了喜歡、幾位說謝謝分享（只有人數，不說是誰），和我拿到的開拓者
      if (path === '/api/photos/stats' && M === 'GET') {
        const q = url.searchParams.get('week') || '', wk = /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : twWeek(clock(env, req) - 7 * 864e5);
        const from = Date.parse(wk + 'T00:00:00+08:00');
        const r = await env.DB.prepare(`SELECT * FROM (SELECT p.id, p.mountain, p.m, p.caption,
            (SELECT COUNT(*) FROM photo_views v WHERE v.photo = p.id AND v.week = ?2) AS views,
            (SELECT COUNT(*) FROM photo_likes l WHERE l.photo = p.id AND l.created >= ?3 AND l.created < ?4) AS likes,
            (SELECT COUNT(*) FROM photo_thanks t WHERE t.photo = p.id AND t.created >= ?3 AND t.created < ?4) AS thanks
          FROM photos p WHERE p.owner = ?1 AND p.status = 'ok') WHERE views > 0 OR likes > 0 OR thanks > 0 ORDER BY views + likes + thanks DESC LIMIT 10`).bind(me.id, wk, from, from + 7 * 864e5).all();
        const pi = await env.DB.prepare('SELECT mountain, slot, season, at FROM pioneers WHERE player = ? ORDER BY at').bind(me.id).all();
        return J(env, req, { week: wk, photos: r.results, pioneers: pi.results, slot: PHOTO.SLOT, seasons: PHOTO.SEASONS, pause: await pauseOf(env, me.id) });
      }
      // 暫停上傳的申訴：每次暫停一次，寫一句話給主人
      if (path === '/api/photos/appeal' && M === 'POST') {
        const b = await req.json().catch(() => ({})), t = cleanText(b.text).slice(0, REVIEW.APPEAL_MAX);
        if (!t) return E(env, req, '寫一句話給主人');
        const r = await env.DB.prepare("UPDATE photo_pause SET appeal = ?, state = 'appeal' WHERE player = ? AND until > ? AND state = ''").bind(t, me.id, now()).run();
        if (!r.meta.changes) return E(env, req, '這次暫停已經申訴過了');
        return J(env, req, { ok: true });
      }
      if ((m = path.match(/^\/api\/photos\/([0-9a-f]+)\/report$/)) && M === 'POST') {
        const ins = await env.DB.prepare('INSERT OR IGNORE INTO reports (photo, reporter, created) VALUES (?, ?, ?)').bind(m[1], me.id, now()).run();
        if (ins.meta.changes) await env.DB.prepare('UPDATE photos SET reports = reports + 1, status = CASE WHEN reports + 1 >= 3 THEN \'pending\' ELSE status END WHERE id = ?').bind(m[1]).run();
        return J(env, req, { ok: true });
      }
      if ((m = path.match(/^\/api\/photos\/([0-9a-f]+)$/)) && M === 'DELETE') {
        const ph = await env.DB.prepare('SELECT owner FROM photos WHERE id = ?').bind(m[1]).first();
        if (!ph || ph.owner !== me.id) return E(env, req, 'not found', 404);
        await env.DB.batch([env.DB.prepare('DELETE FROM photos WHERE id = ?').bind(m[1]), env.DB.prepare('DELETE FROM photo_blobs WHERE id = ?').bind(m[1])]);
        return J(env, req, { ok: true });
      }

      return E(env, req, 'not found', 404);
    } catch (err) {
      return E(env, req, 'server error: ' + (err && err.message || err), 500);
    }
  }
};

// ───────── 即時房間：大廳聊天、一起爬的同步、同山遇見山友 ─────────
// 用 WebSocket Hibernation，沒人說話時不計費。
// 同山遇見山友（mt 房間）的額度估計：每人在登山畫面每 10 秒送一筆位置（WebSocket 收 20 筆算 1 次請求）＝每分鐘 0.3 次；
// 轉給別人的訊息不算請求、不寫儲存、心跳自動回覆不叫醒房間；進房間 1 次。每天 1000 人各爬 10 分鐘 ≈ 1000 ×（3＋1）＝ 4000 次（免費每天 10 萬次）。
// 時間（GB-s）：每筆只醒來幾毫秒，兩筆之間沒事做就能休眠，不算時間
export class Room extends DurableObject {
  constructor(ctx, env){
    super(ctx, env);
    // 廣場和一起爬都是這個房間：收到一字不差的 PING，Cloudflare 直接回 PONG，不會叫醒房間（webSocketMessage 不會跑）
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
  }
  async fetch(req){
    // 個人通知：伺服器自己送進來的一句（X-Kind 只由上面的路由給，遊戲端帶不進來），轉給這位玩家連著的每個分頁
    if (req.headers.get('X-Kind') === 'poke') { this.broadcast({ type: String(req.headers.get('X-Poke') || '') }); return new Response('ok'); }
    const who = JSON.parse(req.headers.get('X-Player') || '{}'), plaza = +req.headers.get('X-Plaza') || 0, mt = req.headers.get('X-Kind') === 'mt', own = req.headers.get('X-Kind') === 'me';
    // 廣場客滿（同一個人重連不算）：回 409，讓外面改試下一個廣場
    if (plaza) { const ppl = this.people(); if (ppl.length >= PLAZA_CAP && !ppl.some(p => p.id === who.id)) return new Response('full', { status: 409 }); }
    const pair = new WebSocketPair(), [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    // 廣場上的起點：入口附近隨機一點（x 0～1 左右，y 0～1 遠到近）
    const pos = { x: 0.3 + Math.random() * 0.4, y: 0.72 + Math.random() * 0.2 };
    server.serializeAttachment({ ...who, last: 0, lastMv: 0, lastEm: 0, state: null, pos, party: !plaza && !mt && !own, mt, own, saved: 0 });
    // 個人通知：只等伺服器送話，不給名單、不廣播、不寫儲存
    if (own) { server.send(JSON.stringify({ type: 'hello', you: who.id, now: Date.now() })); return new Response(null, { status: 101, webSocket: client }); }
    // 同山遇見山友：不給名單、不廣播誰進來（陌生人只看得到前後 MT_NEAR 公尺內的人，第一次回報位置時才收到附近名單）
    if (mt) { server.send(JSON.stringify({ type: 'hello', you: who.id, mt: true, near: MT_NEAR, now: Date.now() })); return new Response(null, { status: 101, webSocket: client }); }
    const hist = plaza ? (await this.ctx.storage.get('hist')) || [] : [];
    // 一起爬：away＝存起來、現在沒連著的隊友最後進度（遊戲端照這個估計離線隊友走到哪）；now 給遊戲端對時
    const away = plaza ? undefined : await this.away();
    server.send(JSON.stringify({ type: 'hello', you: who.id, plaza, sayMax: SAY_MAX, history: hist, people: this.people(), away, now: Date.now() }));
    this.broadcast({ type: 'join', who: { id: who.id, name: who.name, pet: who.pet, pos } }, server);
    return new Response(null, { status: 101, webSocket: client });
  }
  people(){
    const seen = {}, out = [];
    for (const ws of this.ctx.getWebSockets()) { const a = ws.deserializeAttachment() || {}; if (!a.id || seen[a.id]) continue; seen[a.id] = 1; out.push({ id: a.id, name: a.name, pet: a.pet, state: a.state, pos: a.pos }); }
    return out;
  }
  // 一起爬：存起來的隊友最後進度（一人一列 m:<玩家 id>），扣掉現在連著的人
  async away(){
    const on = new Set(this.people().map(p => p.id)), out = [];
    for (const [, v] of await this.ctx.storage.list({ prefix: 'm:' })) if (v && v.id && !on.has(v.id)) out.push(v);
    return out;
  }
  // 一起爬：把這個人的最新進度存起來（只寫他自己那一列；同一筆進度不重複寫）
  async keep(ws, a){
    if (!a.party || !a.id || !a.state || a.saved === a.state.t) return;
    a.saved = a.state.t; try { ws.serializeAttachment(a); } catch (e) {}
    await this.ctx.storage.put('m:' + a.id, { id: a.id, name: a.name, state: a.state });
  }
  // 斷線：一起爬先存最後進度，再告訴隊友他離線了（off＋state）；同一個人還開著別的分頁就只說 stay，不算離線
  // 舊版遊戲只看 type:'leave'，多的欄位不影響
  async gone(ws){
    const a = ws.deserializeAttachment() || {}; try { ws.close(); } catch (e) {}
    if (a.own) return;
    await this.keep(ws, a);
    const still = this.ctx.getWebSockets().some(x => x !== ws && (x.deserializeAttachment() || {}).id === a.id);
    if (a.mt) { if (!still && a.state) this.nearSend({ type: 'leave', who: { id: a.id } }, ws, a.state.dist); return; }   // 同山：只告訴附近的人
    this.broadcast({ type: 'leave', who: { id: a.id, name: a.name }, ...(still ? { stay: true } : a.party && a.state ? { off: true, state: a.state, now: Date.now() } : {}) }, ws);
  }
  broadcast(msg, except){ const s = JSON.stringify(msg); for (const ws of this.ctx.getWebSockets()) if (ws !== except) { try { ws.send(s); } catch (e) {} } }
  // 同山遇見山友：只送給在 d0（或 d1）前後 MT_NEAR 公尺內的人
  nearSend(msg, except, d0, d1 = d0){
    const s = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except) continue;
      const b = ws.deserializeAttachment() || {};
      if (b.state && (Math.abs(b.state.dist - d0) <= MT_NEAR || Math.abs(b.state.dist - d1) <= MT_NEAR)) { try { ws.send(s); } catch (e) {} }
    }
  }
  // 同山遇見山友：收到位置（只有距離、休息中）→ 轉給前後 MT_NEAR 公尺內的人（新、舊位置附近都送，走遠的人那邊才知道他離開了）；
  // 第一次回報時回給他一份附近的人，不用等別人的下一筆
  mtState(ws, a, d){
    const t = Date.now(), old = a.state;
    if (old && t - old.t < MT_STATE_MIN_MS) return;
    a.state = { dist: Math.max(0, Math.min(1e6, +d.dist || 0)), rest: !!d.rest, t };
    ws.serializeAttachment(a);
    const who = { id: a.id, name: a.name, pet: a.pet || null };
    this.nearSend({ type: 'state', who, state: a.state }, ws, a.state.dist, old ? old.dist : a.state.dist);
    if (old) return;
    const near = [];
    for (const x of this.ctx.getWebSockets()) {
      const b = x === ws ? null : x.deserializeAttachment() || {};
      if (b && b.id && b.id !== a.id && b.state && Math.abs(b.state.dist - a.state.dist) <= MT_NEAR) near.push({ who: { id: b.id, name: b.name, pet: b.pet || null }, state: b.state });
    }
    try { ws.send(JSON.stringify({ type: 'near', people: near })); } catch (e) {}
  }
  async webSocketMessage(ws, raw){
    let d; try { d = JSON.parse(raw); } catch (e) { return; }
    const a = ws.deserializeAttachment() || {};
    if (a.own) { if (d.type === 'ping') ws.send(PONG); return; }   // 個人通知：遊戲端說什麼都不轉
    if (a.mt) {
      // 同山遇見山友：只收位置和打招呼（打招呼只送給被點的那個人），不聊天、不寫儲存
      if (d.type === 'state') this.mtState(ws, a, d);
      else if (d.type === 'emote') {
        const t = Date.now(), k = String(d.k || ''), to = String(d.to || ''); if (t - (a.lastEm || 0) < 800 || !/^[a-z]{1,10}$/.test(k) || !to) return;
        a.lastEm = t; ws.serializeAttachment(a);
        const s = JSON.stringify({ type: 'emote', who: { id: a.id, name: a.name }, k });
        for (const x of this.ctx.getWebSockets()) if ((x.deserializeAttachment() || {}).id === to) { try { x.send(s); } catch (e) {} }
      } else if (d.type === 'ping') ws.send(PONG);
      return;
    }
    if (d.type === 'chat') {
      // 廣場和隊伍聊天（爬山聊天泡泡）同一套：每秒最多一句、最多 SAY_MAX 個字、cleanText 過濾；只有廣場存最近 60 句，隊伍聊天不寫儲存
      const t = Date.now(); if (t - (a.last || 0) < 900) return;   // 防洗版：每秒最多一句
      const text = cleanText(d.text).slice(0, SAY_MAX); if (!text) return;
      a.last = t; ws.serializeAttachment(a);
      const msg = { type: 'chat', id: rid(6), who: { id: a.id, name: a.name }, text, t };
      if (!a.party) { const hist = (await this.ctx.storage.get('hist')) || []; hist.push(msg); while (hist.length > 60) hist.shift(); await this.ctx.storage.put('hist', hist); }
      this.broadcast(msg);
    } else if (d.type === 'state') {
      // 一起爬：回報自己的山、距離、體力、是否在休息、遊戲關著時走多快（pace）
      const t = Date.now(), old = a.state, mountain = String(d.mountain || '').slice(0, 24), dist = Math.max(0, +d.dist || 0);
      let pace = +d.pace;
      if (!(pace >= 0 && pace <= PACE_MAX))   // 舊版遊戲沒送 pace：用前後兩筆的距離差÷時間（最多 8 m/s），跟上一次的平均
        pace = old && old.mountain === mountain && t > old.t && t - old.t < 120000 ? Math.min(8, Math.max(0, (dist - old.dist) / ((t - old.t) / 1000))) * 0.5 + (old.pace || 0) * 0.5 : (old && old.pace) || 0;
      a.state = { mountain, dist, stam: +d.stam || 0, rest: !!d.rest, t, pace: Math.round(pace * 1000) / 1000 };
      ws.serializeAttachment(a);
      this.broadcast({ type: 'state', who: { id: a.id, name: a.name }, state: a.state }, ws);
      if (a.party && t - (a.saved || 0) >= PARTY_SAVE_MS) await this.keep(ws, a);   // 存起來最多每分鐘一次，中間的進度只轉給隊友、不寫儲存
    } else if (d.type === 'move') {
      // 廣場：點地面要走去的位置（只在點的那一下傳，不是每格畫面都傳）
      const t = Date.now(); if (t - (a.lastMv || 0) < 150) return;
      const cl = v => Math.max(0, Math.min(1, +v || 0));
      a.lastMv = t; a.pos = { x: cl(d.x), y: cl(d.y) }; ws.serializeAttachment(a);
      this.broadcast({ type: 'move', who: { id: a.id }, x: a.pos.x, y: a.pos.y }, ws);
    } else if (d.type === 'emote') {
      // 廣場：打招呼動作（代號由遊戲端決定，這裡只擋掉怪字和連按）
      const t = Date.now(), k = String(d.k || ''); if (t - (a.lastEm || 0) < 800 || !/^[a-z]{1,10}$/.test(k)) return;
      a.lastEm = t; ws.serializeAttachment(a);
      this.broadcast({ type: 'emote', who: { id: a.id }, k }, ws);
    } else if (d.type === 'cheer') {
      this.broadcast({ type: 'cheer', who: { id: a.id, name: a.name }, to: String(d.to || '').slice(0, 20) }, ws);
    } else if (d.type === 'ping') ws.send(PONG);   // 字串跟 PING 不完全一樣的舊版遊戲（例如多了空白）還是照樣回
  }
  async webSocketClose(ws){ await this.gone(ws); }
  async webSocketError(ws){ await this.gone(ws); }
}
