-- 社交四項（2026-12-17）：已經在跑的資料庫要先跑這個，再部署新版伺服器（跟 migrate11.sql 一起跑，順序不拘）
-- 規則數字（每天送幾件、週目標每人幾次、排行列幾名）只寫在 server/src/index.js 的 GIFT、GOAL、RANK；山幣獎勵在 js/data.js 的 SX.SOCIAL
-- 好友送禮：kind＝supply 小補給／card 明信片／treasure 寶物；item＝寶物 id；img、cap＝明信片的圖和說明（收下後清掉圖）
CREATE TABLE IF NOT EXISTS gifts (id TEXT PRIMARY KEY, frm TEXT NOT NULL, dst TEXT NOT NULL, kind TEXT NOT NULL, item TEXT, img TEXT, cap TEXT, day TEXT NOT NULL, at INTEGER NOT NULL, taken INTEGER NOT NULL DEFAULT 0);
-- 小補給和明信片：每人每天對同一位好友只能送一樣（兩支手機同時送也擋得住）
CREATE UNIQUE INDEX IF NOT EXISTS gifts_daily ON gifts (frm, dst, day) WHERE kind != 'treasure';
CREATE INDEX IF NOT EXISTS gifts_dst ON gifts (dst, taken);
CREATE INDEX IF NOT EXISTS gifts_frm ON gifts (frm, day);
-- 全服排行：奇遇總次數（遊戲端回報，只增不減）
ALTER TABLE players ADD COLUMN enc INTEGER DEFAULT 0;
-- 隊伍每週目標：本週登頂次數＝summits − sm_base（sm_wk 是哪一週，跟週排行的 wk 一樣算法）
ALTER TABLE players ADD COLUMN sm_wk INTEGER DEFAULT 0;
ALTER TABLE players ADD COLUMN sm_base INTEGER DEFAULT 0;
CREATE INDEX IF NOT EXISTS players_summits ON players (summits);
CREATE INDEX IF NOT EXISTS players_enc ON players (enc);
-- 隊伍每週目標：誰哪一週領過獎勵（一人一週一次）
CREATE TABLE IF NOT EXISTS team_goal_claims (player TEXT NOT NULL, week INTEGER NOT NULL, team TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (player, week));
-- 好感 Lv10：到 Lv10 那天（台灣日期；這版以前就到 Lv10 的是空的）
ALTER TABLE affinity ADD COLUMN lv10 TEXT;
-- 合照相簿：每一對好友每次一起登頂一列，一直留著（aff_tops 只留三天）
CREATE TABLE IF NOT EXISTS aff_album (lo TEXT NOT NULL, hi TEXT NOT NULL, day TEXT NOT NULL, mountain TEXT NOT NULL, PRIMARY KEY (lo, hi, day, mountain));
