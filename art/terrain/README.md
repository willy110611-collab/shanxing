# 實際地形

- `<id>.route.json`（公開，實際遊戲用；`build-route.js` 產生，輸入寫在 `routes.json`）：路線每公尺的高度（公分差值）和石階區段，沒有地形格子。
- `xiangshan.json`、`xiangshan-grids.json`、`xiangshan.bin`（只放本機，.gitignore 擋掉；試玩站、正式版都沒有）：象山的路線平面位置、兩側和遠山的地形格子、地面種類，只有測試網址 ?g3d=full 用（`build-xiangshan.js` 產生）；讀不到就照原本的 3D 地形畫。

地形資料是向政府購買的，能不能公開散布還不知道，所以公開的檔案只放路線高度，不放地形格子。

資料出處：
- 地形高度：主人提供的 5 公尺數值地形資料（向政府購買）
- 路線：© OpenStreetMap contributors（ODbL）
- 地面種類（只在本機的格子檔）：ESA WorldCover 10 m 2021 v200（CC BY 4.0）

原始大檔（地形格子、OSM 下載、WorldCover 圖）不放進版本控制。

步道路線：全台路網檔 Geofabrik taiwan-261221.osm.pbf（2026-12-22 主人同意下載，放 參考資料/地形/osm/，不進版控）。`node art/terrain/osm-extract.js <pbf> <輸出.json>` 抽出 107 座山山頂 12 公里內的步道（約 45 MB，35 秒），`build-route.js <id> <抽出的檔>` 照 routes.json 的 bbox 篩。用全台檔重做象山、七星山、合歡、玉山、奇萊北峰，結果跟原本 overpass 抓的逐公尺一樣（差 0.00 公尺）。不再向 overpass 查詢。
