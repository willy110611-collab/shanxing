-- 鼓勵分享④「本週山景」（主人 2026-12-17 選）：主人在審核畫面按「選為本週山景」，那張照片在地圖上放一週（PHOTO.FEATURE_DAYS）
-- photo_featured：哪張照片、什麼時候選的。同一張再選一次就更新時間；地圖放最近選的那張（照片要還是通過的）
CREATE TABLE IF NOT EXISTS photo_featured (photo TEXT PRIMARY KEY, at INTEGER NOT NULL);
