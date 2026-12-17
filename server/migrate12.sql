-- 照片審核規則（主人 2026-12-17 定案）：退回原因、拿掉不適合的那句話、一直被退回就暫停上傳＋申訴
-- reason：退回原因代號（意思寫在 src/index.js 的 REVIEW.REASONS）；cap_cut：旁邊那句話被主人拿掉了（照片照樣通過，上傳的人看得到）
ALTER TABLE photos ADD COLUMN reason TEXT;
ALTER TABLE photos ADD COLUMN cap_cut INTEGER NOT NULL DEFAULT 0;
-- photo_rejects：每次「退回」記一筆（上傳的人自己把照片拿掉也還在，暫停上傳照這張表算）
CREATE TABLE IF NOT EXISTS photo_rejects (photo TEXT PRIMARY KEY, player TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS photo_rejects_player ON photo_rejects (player, at);
-- photo_pause：暫停上傳。since 開始、until 到期；appeal 申訴那句話；state：''＝沒申訴、appeal＝等主人看、kept＝維持、lifted＝提早解除
CREATE TABLE IF NOT EXISTS photo_pause (player TEXT PRIMARY KEY, since INTEGER NOT NULL, until INTEGER NOT NULL, appeal TEXT, state TEXT NOT NULL DEFAULT '');
