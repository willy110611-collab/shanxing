-- 山行小日子 後端資料表（Cloudflare D1）
CREATE TABLE IF NOT EXISTS players (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,          -- 好友碼（6 碼）
  created INTEGER NOT NULL,
  seen INTEGER NOT NULL,
  mountain TEXT, dist REAL DEFAULT 0, -- 目前在爬的山與進度（給好友看）
  pet TEXT,
  walked REAL DEFAULT 0, summits INTEGER DEFAULT 0,  -- 累積走了幾公尺、登頂幾次
  wk INTEGER DEFAULT 0, wk_base REAL DEFAULT 0,        -- 本週起點（週排行 = walked - wk_base）
  banned INTEGER DEFAULT 0,
  login TEXT,                          -- 換手機用的登入名（設密碼時才有；不分大小寫、不重複）
  pw_hash TEXT, pw_salt TEXT, pw_iter INTEGER,  -- 密碼的 PBKDF2-SHA256 雜湊、隨機鹽、次數（不存密碼本身）
  unlocks TEXT,                        -- 能爬的山 { 山 id: 關著遊戲自己走上去要幾分鐘 }（好友跟隨選山取交集用）
  enc INTEGER DEFAULT 0,               -- 奇遇總次數（全服排行）
  sm_wk INTEGER DEFAULT 0, sm_base INTEGER DEFAULT 0  -- 本週登頂的起點（隊伍每週目標 = summits - sm_base）
);
CREATE UNIQUE INDEX IF NOT EXISTS players_login ON players (login);
-- 用登入名＋密碼登入的手機：每支手機自己的登入碼雜湊
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, player TEXT NOT NULL, created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_player ON sessions (player, created);
-- 猜密碼限制：每個登入名（n:）、每個網路位址（ip:）錯了幾次、從什麼時候開始算
CREATE TABLE IF NOT EXISTS login_fails (
  k TEXT PRIMARY KEY, n INTEGER NOT NULL, first INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS friends (
  a TEXT NOT NULL, b TEXT NOT NULL, created INTEGER NOT NULL,
  PRIMARY KEY (a, b)
);
CREATE TABLE IF NOT EXISTS photos (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  mountain TEXT NOT NULL,
  m REAL NOT NULL,                    -- 在步道上的公尺數
  alt INTEGER NOT NULL,               -- 海拔
  band INTEGER NOT NULL,              -- 每 500 公尺一組：0 = 0~500m，在 500m 處顯示
  caption TEXT,
  status TEXT NOT NULL DEFAULT 'pending', -- pending / ok / hidden
  reports INTEGER NOT NULL DEFAULT 0,
  bytes INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL,
  reason TEXT,                        -- 退回原因（migrate12）
  cap_cut INTEGER NOT NULL DEFAULT 0, -- 旁邊那句話被拿掉了（migrate12）
  shot TEXT,                          -- 拍攝日期 YYYY-MM-DD（上傳的人留的紀念；沒有就是 NULL，migrate13）
  seen INTEGER NOT NULL DEFAULT 0     -- 一共被看過幾次（photo_views 每多一筆就加一，那張表只留幾週；migrate13）
);
CREATE INDEX IF NOT EXISTS photos_mb ON photos (mountain, band, status);
CREATE INDEX IF NOT EXISTS photos_owner ON photos (owner, created);
CREATE TABLE IF NOT EXISTS photo_blobs (
  id TEXT PRIMARY KEY, type TEXT NOT NULL, data BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS reports (
  photo TEXT NOT NULL, reporter TEXT NOT NULL, created INTEGER NOT NULL,
  PRIMARY KEY (photo, reporter)
);
CREATE TABLE IF NOT EXISTS invites (
  id TEXT PRIMARY KEY,
  host TEXT NOT NULL, guest TEXT NOT NULL,
  mountain TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', -- pending / accepted / declined
  created INTEGER NOT NULL,
  team TEXT                           -- 好友跟隨：邀進哪一支隊伍
);
CREATE INDEX IF NOT EXISTS invites_guest ON invites (guest, status);

-- v2：雲端存檔、累積距離（好友週排行）
CREATE TABLE IF NOT EXISTS saves (
  id TEXT PRIMARY KEY, data TEXT NOT NULL, updated INTEGER NOT NULL
);

-- v5：熱門山每日入園名額（名額表在 server/src/index.js 的 QUOTA；已經在跑的資料庫跑 migrate5.sql）
-- 每一個名額：哪一天（台灣日期）、哪座山的名額、誰；同一人同一天同一座山只有一列
CREATE TABLE IF NOT EXISTS quota_spots (day TEXT NOT NULL, quota TEXT NOT NULL, player TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (day, quota, player));
-- 每天每座山已經用了幾個（只由下面的 trigger 加，不另外寫）
CREATE TABLE IF NOT EXISTS quota_count (day TEXT NOT NULL, quota TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, quota));
CREATE TRIGGER IF NOT EXISTS quota_spots_count AFTER INSERT ON quota_spots BEGIN INSERT INTO quota_count (day, quota, n) VALUES (NEW.day, NEW.quota, 1) ON CONFLICT(day, quota) DO UPDATE SET n = n + 1; END;
-- 送太快的限制：每個 key 在這段時間內送了幾次、從什麼時候開始算
CREATE TABLE IF NOT EXISTS rate_limits (k TEXT PRIMARY KEY, n INTEGER NOT NULL, first INTEGER NOT NULL);

-- v6：好友好感度（規則在 server/src/index.js 的 AFF；已經在跑的資料庫跑 migrate6.sql）
-- 一對好友只有一列（lo＝兩人 id 小的那個、hi＝大的那個），兩人看到同一個數字；刪除好友就刪掉這列（歸零）
CREATE TABLE IF NOT EXISTS affinity (
  lo TEXT NOT NULL, hi TEXT NOT NULL,
  pts INTEGER NOT NULL DEFAULT 0,                 -- 累計好感
  m_lo REAL NOT NULL DEFAULT 0, m_hi REAL NOT NULL DEFAULT 0,  -- 兩人各自回報「跟對方一起走」的公尺數；一起走的距離取兩邊較小的那個
  w_units INTEGER NOT NULL DEFAULT 0,             -- 一起走已經算過幾個單位（超過每天上限的也算過，不會隔天補）
  tops INTEGER NOT NULL DEFAULT 0,                -- 一起登頂幾次
  day TEXT NOT NULL DEFAULT '',                   -- 下面幾個「今天」的數字是哪一天（台灣日期）
  d_walk INTEGER NOT NULL DEFAULT 0, d_like INTEGER NOT NULL DEFAULT 0, d_top INTEGER NOT NULL DEFAULT 0, d_tot INTEGER NOT NULL DEFAULT 0,
  lv10 TEXT,                                      -- 到 Lv10 那天（台灣日期）
  PRIMARY KEY (lo, hi), CHECK (lo < hi)
);
-- 一起登頂：同一對、同一天、同一座山一列；兩人都回報登頂了才加分（granted 只會從 0 變 1 一次）
CREATE TABLE IF NOT EXISTS aff_tops (lo TEXT NOT NULL, hi TEXT NOT NULL, day TEXT NOT NULL, mountain TEXT NOT NULL, by_lo INTEGER NOT NULL DEFAULT 0, by_hi INTEGER NOT NULL DEFAULT 0, granted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (lo, hi, day, mountain));
-- 按好友照片的愛心：同一個人按同一張照片只算一次（取消再按不會再加）
CREATE TABLE IF NOT EXISTS aff_likes (player TEXT NOT NULL, photo TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (player, photo));

-- v3：推播通知（已經在跑的資料庫跑 migrate3.sql）
-- push_subs：每支手機的推播訂閱（endpoint 是瀏覽器給的網址，本身就很難猜）
CREATE TABLE IF NOT EXISTS push_subs (endpoint TEXT PRIMARY KEY, player TEXT NOT NULL, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS push_subs_player ON push_subs(player);
-- push_queue：等手機來拿的通知內容（推播本身不帶內容，手機收到後再來拿，就不用做內容加密）
CREATE TABLE IF NOT EXISTS push_queue (id INTEGER PRIMARY KEY AUTOINCREMENT, endpoint TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, tag TEXT, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS push_queue_ep ON push_queue(endpoint);
-- eta：關掉遊戲時，登山客預計走到山頂前的時間（排程每 5 分鐘檢查一次）
CREATE TABLE IF NOT EXISTS eta (player TEXT PRIMARY KEY, mountain TEXT NOT NULL, name TEXT NOT NULL, at INTEGER NOT NULL, sent INTEGER NOT NULL DEFAULT 0);

-- v7：好友跟隨（隊伍）（規則在 server/src/index.js 的 TEAM；已經在跑的資料庫跑 migrate7.sql）
-- 隊伍：隊長、現在是第幾趟（0＝還沒出發過）、隊長交接後原隊長是誰（他回來時告訴他一次）
CREATE TABLE IF NOT EXISTS teams (id TEXT PRIMARY KEY, leader TEXT NOT NULL, trip INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, handed_from TEXT);
-- 隊員（隊長也在這裡）：一個人同時只能在一支隊伍，所以用 player 當主鍵
CREATE TABLE IF NOT EXISTS team_members (player TEXT PRIMARY KEY, team TEXT NOT NULL, joined INTEGER NOT NULL, gear TEXT);   -- gear：裝備系統，這位隊員回報的裝備狀況（JSON）
-- 幫隊友修裝備：誰幫誰修了哪一件；同一個人一天只能幫同一位隊友一次；taken＝對方收到了
CREATE TABLE IF NOT EXISTS gear_gifts (id TEXT PRIMARY KEY, frm TEXT NOT NULL, dst TEXT NOT NULL, item TEXT NOT NULL, day TEXT NOT NULL, at INTEGER NOT NULL, taken INTEGER NOT NULL DEFAULT 0, UNIQUE (frm, dst, day));
CREATE INDEX IF NOT EXISTS gear_gifts_dst ON gear_gifts (dst, taken);
CREATE INDEX IF NOT EXISTS team_members_team ON team_members (team);
-- 每一趟：哪座山、哪天出發（台灣日期，寶物分配的亂數種子用）、出發時的隊員名單（寫死，大家照這份算寶物）、全員登頂的時間（0＝還沒）
CREATE TABLE IF NOT EXISTS team_trips (team TEXT NOT NULL, trip INTEGER NOT NULL, mountain TEXT NOT NULL, day TEXT NOT NULL, started INTEGER NOT NULL, members TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (team, trip));
-- 每人每趟：最後回報走到哪、什麼時候；預估登頂時間（關著遊戲也照這個算登頂）；登頂時間（0＝還沒）
CREATE TABLE IF NOT EXISTS team_runs (team TEXT NOT NULL, trip INTEGER NOT NULL, player TEXT NOT NULL, dist REAL NOT NULL DEFAULT 0, at INTEGER NOT NULL, eta INTEGER NOT NULL DEFAULT 0, summited INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (team, trip, player));
CREATE INDEX IF NOT EXISTS team_runs_player ON team_runs (player);
CREATE INDEX IF NOT EXISTS team_runs_open ON team_runs (summited, eta);
-- 維修模式（migrate8）：只有一列，start 幾點開始、eta 預計幾點好；沒有這一列＝沒有維修
CREATE TABLE IF NOT EXISTS maint (id INTEGER PRIMARY KEY CHECK (id = 1), start INTEGER NOT NULL, eta INTEGER NOT NULL);
-- 實景照片（migrate11）：看過、喜歡、開拓者
CREATE TABLE IF NOT EXISTS photo_views (photo TEXT NOT NULL, player TEXT NOT NULL, week TEXT NOT NULL, PRIMARY KEY (photo, player, week));
CREATE TABLE IF NOT EXISTS photo_likes (photo TEXT NOT NULL, player TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (photo, player));
CREATE TRIGGER IF NOT EXISTS photo_views_seen AFTER INSERT ON photo_views BEGIN UPDATE photos SET seen = seen + 1 WHERE id = NEW.photo; END;
CREATE TABLE IF NOT EXISTS photo_thanks (photo TEXT NOT NULL, player TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (photo, player));
-- 本週山景：主人選的照片和選的時間（地圖上放最近選的那張一週，見 PHOTO.FEATURE_DAYS）
CREATE TABLE IF NOT EXISTS photo_featured (photo TEXT PRIMARY KEY, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS pioneers (mountain TEXT NOT NULL, slot INTEGER NOT NULL, season TEXT NOT NULL, player TEXT NOT NULL, photo TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (mountain, slot, season));
CREATE INDEX IF NOT EXISTS pioneers_player ON pioneers (player);
-- 社交四項（migrate10）：送禮、全服排行、隊伍每週目標、好感 Lv10 的紀念日和合照相簿
-- 好友送禮：kind＝supply 小補給／card 明信片／treasure 寶物；item＝寶物 id；img、cap＝明信片的圖和說明（收下後清掉圖）
CREATE TABLE IF NOT EXISTS gifts (id TEXT PRIMARY KEY, frm TEXT NOT NULL, dst TEXT NOT NULL, kind TEXT NOT NULL, item TEXT, img TEXT, cap TEXT, day TEXT NOT NULL, at INTEGER NOT NULL, taken INTEGER NOT NULL DEFAULT 0);
-- 小補給和明信片：每人每天對同一位好友只能送一樣（兩支手機同時送也擋得住）
CREATE UNIQUE INDEX IF NOT EXISTS gifts_daily ON gifts (frm, dst, day) WHERE kind != 'treasure';
CREATE INDEX IF NOT EXISTS gifts_dst ON gifts (dst, taken);
CREATE INDEX IF NOT EXISTS gifts_frm ON gifts (frm, day);
CREATE INDEX IF NOT EXISTS players_summits ON players (summits);
CREATE INDEX IF NOT EXISTS players_enc ON players (enc);
-- 隊伍每週目標：誰哪一週領過獎勵（一人一週一次）
CREATE TABLE IF NOT EXISTS team_goal_claims (player TEXT NOT NULL, week INTEGER NOT NULL, team TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (player, week));
-- 合照相簿：每一對好友每次一起登頂一列，一直留著（aff_tops 只留三天）
CREATE TABLE IF NOT EXISTS aff_album (lo TEXT NOT NULL, hi TEXT NOT NULL, day TEXT NOT NULL, mountain TEXT NOT NULL, PRIMARY KEY (lo, hi, day, mountain));
-- 照片審核（migrate12）：退回紀錄、暫停上傳＋申訴
CREATE TABLE IF NOT EXISTS photo_rejects (photo TEXT PRIMARY KEY, player TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS photo_rejects_player ON photo_rejects (player, at);
CREATE TABLE IF NOT EXISTS photo_pause (player TEXT PRIMARY KEY, since INTEGER NOT NULL, until INTEGER NOT NULL, appeal TEXT, state TEXT NOT NULL DEFAULT '');
