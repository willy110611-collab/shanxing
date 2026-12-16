-- 實景照片：方案 1（告訴拍照的人「你的照片幫了幾位山友」）、方案 3（季節空缺懸賞：開拓者）
-- photo_views：山友打開拍立得牆看到的照片，同一人同一張一週只記一次（week＝台灣時間那週週一）
CREATE TABLE IF NOT EXISTS photo_views (photo TEXT NOT NULL, player TEXT NOT NULL, week TEXT NOT NULL, PRIMARY KEY (photo, player, week));
-- photo_likes：誰按了喜歡（只拿來算人數，不告訴拍照的人是誰；跟好友好感度的 aff_likes 分開，那張只記好友）
CREATE TABLE IF NOT EXISTS photo_likes (photo TEXT NOT NULL, player TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (photo, player));
-- pioneers：開拓者。一座山的一格（slot）一季只有一位，照片之後被收起、刪掉也不拿走
CREATE TABLE IF NOT EXISTS pioneers (mountain TEXT NOT NULL, slot INTEGER NOT NULL, season TEXT NOT NULL, player TEXT NOT NULL, photo TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (mountain, slot, season));
CREATE INDEX IF NOT EXISTS pioneers_player ON pioneers (player);
