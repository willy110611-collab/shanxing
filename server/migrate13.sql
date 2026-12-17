-- 鼓勵分享②「謝謝分享」（主人 2026-12-17 同意）
-- photo_thanks：誰對哪張照片說了謝謝分享（只拿來算人數，每週小卡告訴拍照的人「幾位山友謝謝你分享」，不說是誰）
CREATE TABLE IF NOT EXISTS photo_thanks (photo TEXT NOT NULL, player TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (photo, player));
