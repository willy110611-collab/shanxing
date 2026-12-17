-- 鼓勵分享②「謝謝分享」（主人 2026-12-17 同意）
-- photo_thanks：誰對哪張照片說了謝謝分享（只拿來算人數，每週小卡告訴拍照的人「幾位山友謝謝你分享」，不說是誰）
CREATE TABLE IF NOT EXISTS photo_thanks (photo TEXT NOT NULL, player TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (photo, player));
-- 拍攝日期（主人 2026-12-17 同意）：上傳的人留下照片是哪一天拍的，當作紀念。只有日期，沒有時間和位置；季節空缺、開拓者照舊用上傳日期算
ALTER TABLE photos ADD COLUMN shot TEXT;
-- 我的分享地圖：每張照片一共被看過幾次。photo_views 只留幾週，所以另外記在照片上；先把現在留著的補進去，之後每多一筆看過就加一
ALTER TABLE photos ADD COLUMN seen INTEGER NOT NULL DEFAULT 0;
UPDATE photos SET seen = (SELECT COUNT(*) FROM photo_views v WHERE v.photo = photos.id);
CREATE TRIGGER IF NOT EXISTS photo_views_seen AFTER INSERT ON photo_views BEGIN UPDATE photos SET seen = seen + 1 WHERE id = NEW.photo; END;
