# 山行小日子：請 Gemini 繪製的美術素材清單

畫完的圖放進 `D:\##Claude##\山行\art\raw\`，**檔名照下面表格取**（副檔名 png 或 jpg 都可以）。
放好後跟我說一聲，我會負責去背、裁切、縮圖，再疊成會前進的 2.5D 畫面，並加上光束、落葉、霧氣等動態效果。

建議先畫「第一批」（12 張），我就能先做出接近影片的版本；第二批之後再補。

---

## 共通規則（每一張都要貼在提示詞最前面）

```
Hand-painted anime film background art, warm healing mood like a Japanese animated film (original artwork, no existing characters), delicate thin dark-brown ink outlines, soft cel shading with gentle painterly gradients, rich natural detail, soft golden afternoon sunlight coming from the upper right, Taiwan high-mountain nature (Taiwan hemlock and fir trees, Yushan rhododendron with pink-white flowers, dwarf bamboo grass, silver grass, mossy rocks). No text, no letters, no logo, no watermark, no UI, no frame.
```

**去背規則**（凡是寫「洋紅底」的圖）：
- 背景必須是**整片純洋紅色 #FF00FF**。不要畫成透明格子、不要陰影落在背景上、不要有地面。
- 物件完整出現在畫面中間，四周留一點洋紅空白，不要被切到。
- 提示詞最後加上：
```
Isolated single object centered on a solid flat pure magenta #FF00FF background, the whole object fully visible with margin, no ground, no cast shadow on the background, no checkerboard.
```

**主角設定**（凡是畫登山客，都要貼這段，確保每張是同一個人）：
```
The same hiker in every image: a young adult hiker seen from directly behind, wide-brim tan safari hat, red-and-black plaid flannel shirt, khaki hiking pants, brown leather hiking boots, a large olive-green trekking backpack with a rolled orange sleeping mat strapped on top, a water bottle in the side pocket, a small tin mug hanging from the pack, holding two silver trekking poles.
```

**柴犬設定**：
```
The same dog in every image: a small cute red shiba inu with cream underside, curled tail over its back, wearing tiny red saddle bags.
```

---

## 第一批（先做這 12 張就能換上新畫風）

| 檔名 | 比例 | 內容（接在共通規則後面） |
|---|---|---|
| `sky_day` | 16:9 | Wide panoramic view from a high mountain ridge: layered blue-green mountain ranges fading into haze, a vast sea of clouds filling the valleys, soft blue sky with a few clouds, bright afternoon, golden light from the upper right. Only distant scenery, nothing in the foreground, the bottom third is mostly the cloud sea. |
| `sky_sunset` | 16:9 | Same panoramic view as above, at sunset: golden-orange sky, pink and amber cloud sea, purple distant ridges, the sun low on the right. |
| `ground_dirt` | 1:1 | Top-down view of a natural mountain dirt trail surface, packed brown earth with small stones, exposed tree roots and a few fallen leaves, seamless tileable texture, even lighting, no shadows from outside objects. |
| `ground_stone` | 1:1 | Top-down view of an old stone-slab hiking path, irregular flat grey stones with moss in the gaps, seamless tileable texture, even lighting. |
| `ground_grass` | 1:1 | Top-down view of alpine meadow grass with dwarf bamboo and tiny wildflowers, seamless tileable texture, even lighting. |
| `hiker_walk` | 16:9 | 洋紅底。The hiker (主角設定) seen from directly behind, slightly from above, full body, shown as a **4-frame walking cycle sprite sheet**: four poses side by side in a single row, evenly spaced, same size and same height in every frame, legs and poles alternating. |
| `hiker_rest` | 1:1 | 洋紅底。The hiker (主角設定) seen from behind, sitting on the ground relaxing, backpack set down beside, holding a steaming cup. |
| `shiba_walk` | 16:9 | 洋紅底。The dog (柴犬設定) seen from directly behind, slightly from above, **4-frame trotting cycle sprite sheet**: four poses side by side in one row, same size. |
| `tree_pine` | 9:16 | 洋紅底。One tall Taiwan hemlock / fir conifer tree, full tree from roots to top. |
| `bush_rhodo` | 1:1 | 洋紅底。One round Yushan rhododendron bush covered with pink-white flower clusters. |
| `rock_moss` | 1:1 | 洋紅底。One large mossy grey boulder with a few ferns at its base. |
| `frame_top` | 9:16 | 洋紅底。Overhanging tree branches and leaves hanging down from the top edge of the picture only (like looking out from under a tree), slightly blurred as if very close to the camera; the lower 70% of the picture is pure magenta. |

## 第二批（豐富沿途景物）

| 檔名 | 比例 | 內容 |
|---|---|---|
| `ground_steps` | 1:1 | Top-down view of wooden log steps on a dirt trail, seamless tileable vertically. |
| `ground_scree` | 1:1 | Top-down view of loose grey scree gravel trail, seamless tileable. |
| `ground_snow` | 1:1 | Top-down view of a snowy trail with footprints, seamless tileable. |
| `grass_silver` | 1:1 | 洋紅底。A clump of silver grass (Miscanthus) with fluffy plumes. |
| `bamboo_dwarf` | 1:1 | 洋紅底。A clump of Yushan dwarf bamboo grass. |
| `fern` | 1:1 | 洋紅底。A lush fern clump. |
| `flowers` | 1:1 | 洋紅底。Small alpine wildflowers (white and yellow) clump. |
| `sign_wood` | 9:16 | 洋紅底。A weathered wooden trail signpost with two blank arrow boards (no text). |
| `bench` | 1:1 | 洋紅底。A rustic wooden bench, 3/4 view from the front. |
| `deck_view` | 16:9 | 洋紅底。A small wooden viewing platform with railings, 3/4 view. |
| `railing` | 16:9 | 洋紅底。A short section of rustic wooden trail railing. |
| `waterfall` | 9:16 | 洋紅底。A small mossy rocky waterfall. |
| `cairn` | 1:1 | 洋紅底。A small stack of flat stones (cairn). |
| `note_post` | 9:16 | 洋紅底。A short wooden post with a paper note pinned on it. |
| `wish_tree` | 9:16 | 洋紅底。A small tree with many little paper wish cards tied on its branches. |
| `frame_bottom` | 9:16 | 洋紅底。Blurred foreground rhododendron flowers and ferns in the bottom-left and bottom-right corners only; the rest of the picture is pure magenta. |
| `hiker_sleep` | 1:1 | 洋紅底。The hiker (主角設定) from behind, napping while leaning on the backpack. |
| `shiba_sit` | 1:1 | 洋紅底。The dog (柴犬設定) from behind, sitting and looking at the view. |
| `sky_dawn` / `sky_night` | 16:9 | Same panorama at dawn (pale pink-blue) / at night (deep blue, stars, moonlit cloud sea). |

## 第三批（地圖）

| 檔名 | 比例 | 內容 |
|---|---|---|
| `map_taiwan` | 9:16 | A miniature tilt-shift diorama of the island of Taiwan seen from high above at an angle, the island as a thick board with visible soil cliff edges, green mountains with a central mountain range running north to south, highest peaks with rocky tops, conifer forests, surrounded by blue ocean with gentle waves and soft fluffy clouds drifting around, warm golden light from the upper right, soft blur at the top and bottom edges. No labels, no text, no pins. |

---

### 小提醒
- 同一批最好在**同一個 Gemini 對話**裡連續畫，風格比較一致。
- 走路連續動作（sprite sheet）如果四格大小不一樣，可以請它「make all four frames exactly the same size and aligned on the same baseline」重畫。
- 畫出來覺得不像影片，可以直接把影片截圖丟給 Gemini，說「照這張的畫風」。

---

## 第四批：背包寶物（23 張，全部 1:1、洋紅底）

每張提示詞：`Isolated single collectible item illustration for a cozy game inventory, ` + 下面的內容 + 去背規則。
同一批請在同一個對話裡畫，風格會一致。**檔名 = 前面的英文 id**（例如 `t_cloud_bottle.png`）。

| 檔名 | 名稱 | 內容 |
|---|---|---|
| `t_clean_pledge` | 環保小卡 | a small paper card with a leaf and a tiny trash bag doodle |
| `t_cairn_stone` | 石堆祝福卡 | a paper card with a drawing of a small stone cairn |
| `t_thanks_postcard` | 道謝明信片 | a handwritten thank-you postcard with a mountain doodle |
| `t_hut_stamp` | 山屋紀念章 | a round red rubber-stamp impression of a mountain hut on paper |
| `t_summit_stamp` | 登頂紀念章 | a round red rubber-stamp impression of a mountain peak with a flag |
| `t_tea_card` | 山茶花小卡 | a small card with a camellia flower and a cup of tea |
| `t_fog_note` | 霧中便條 | a slightly damp paper note in soft mist |
| `t_sunset_photo` | 夕陽照片 | a polaroid photo of a golden sunset over a cloud sea |
| `t_rain_card` | 雨後小卡 | a card with raindrops and a small rainbow over the mountains |
| `t_hiker_postcard` | 舊明信片 | an old sepia vintage postcard of hikers on a ridge |
| `t_bird_photo` | 藍鵲的一瞥 | a polaroid photo of a Taiwan blue magpie on a branch |
| `t_cone_card` | 玉山圓柏毬果圖鑑卡 | a botanical field-guide card of a juniper cone and twig |
| `t_rubbing` | 古老三角點拓印 | a charcoal rubbing on paper of an old survey triangulation marker |
| `t_bird_feather_photo` | 帝雉的尾羽照片 | a photo of a Mikado pheasant's long barred tail feathers |
| `t_deer_track_card` | 山羌足跡拓印卡 | a card with an ink rubbing of small muntjac deer hoof prints |
| `t_cloud_bottle` | 雲海瓶 | a small corked glass bottle with a swirling sea of clouds inside, glowing softly |
| `t_rhodo_card` | 高山杜鵑明信卡 | a postcard of pink-white Yushan rhododendron flowers |
| `t_lake_map` | 嘉明湖湖畔地圖 | a hand-drawn treasure-style map of an oval blue alpine lake |
| `t_angel_tear_card` | 天使的眼淚明信片 | a postcard of a sapphire-blue alpine lake shaped like a teardrop, sparkling (legendary feel, golden border) |
| `t_starlight_stamp` | 滿天星空紀念章 | a deep-blue stamp impression with a starry sky and mountain silhouette, golden glow |
| `t_old_triangle` | 百年三角點的回憶 | a weathered old stone survey marker with moss, golden glow (legendary) |
| `t_summit_dawn` | 晨光山頂照片 | a polaroid of a summit at sunrise with golden light rays (legendary) |
| `t_forest_bell` | 林間風鈴卡 | a card with a small glass wind chime hanging in a forest, sparkling (legendary) |

## 第五批：寵物（每隻 2 張，洋紅底）

每隻一張「背影走路四格」（16:9，同 `shiba_walk` 的寫法）和一張「正面大頭照」（1:1，用在寵物選擇畫面）。

| 檔名 | 內容 |
|---|---|
| `pet_shiba_walk` / `pet_shiba_face` | 柴犬（用柴犬設定） |
| `pet_bear_walk` / `pet_bear_face` | a cute Formosan black bear cub with the white V-shaped chest mark, small backpack |
| `pet_leopardcat_walk` / `pet_leopardcat_face` | a cute Taiwan leopard cat (spotted, white stripes on forehead, round ears) |
| `pet_magpie_walk` / `pet_magpie_face` | a cute Taiwan blue magpie (long blue tail, red beak), hopping / flying low |

## 第六批：介面（洋紅底，除非另外寫）

| 檔名 | 比例 | 內容 |
|---|---|---|
| `ui_panel` | 16:9 | An empty rectangular hand-crafted wooden sign board frame with rounded corners and nail heads, warm wood grain, the center is a light parchment panel, no text. |
| `ui_button` | 16:9 | An empty small rounded wooden button plank with ink outline, no text. |
| `ui_card` | 9:16 | An empty vertical wooden-framed parchment card (for a mountain info card), no text. |
| `icon_map` `icon_bag` `icon_album` `icon_settings` `icon_rest` `icon_camera` `icon_upload` | 1:1 | Each one a separate small round game icon in the same style: folded trail map / canvas hiking bag / photo album / brass gear / small tent / vintage camera / photo with an up arrow. |
| `face_happy` `face_ok` `face_tired` `face_cold` `face_sleep` | 1:1 | The hiker's face as a round portrait icon (same hat), expressions: happy smiling / calm / tired and sweating / shivering cold with blue cheeks / sleeping with Zzz. |
| `badge_quest` | 1:1 | An empty round brass medal badge with a mountain relief and laurel, no text. |
| `rarity_common` `rarity_rare` `rarity_legend` | 1:1 | Three empty item-slot frames: plain wood / silver-blue with small gems / gold with sparkles. |
| `encounter_frame` | 9:16 | An empty storybook-style illustrated frame with leaves and flowers around the edges for event cards, parchment center, no text. |
| `title_logo` | 16:9 | A title logo plate: wooden sign with carved Chinese characters 「森呼吸」, small mountain and cloud decorations. （這張可以有字；舊的「山行小日子」木牌已經不用，畫好新的才會出現在地圖左上角） |
| `cover_portrait` | 9:16 | 不用洋紅底。直版封面（開遊戲讀取完顯示，輕點進入）：森呼吸標題在上方三分之一、登山客和柴犬背影在下方、最下面 12% 只有草和步道（遊戲在那裡放一行字）。（已完成） |
| `cover_key` | 16:9 | 不用洋紅底。橫版封面（森呼吸主視覺），電腦或橫放的螢幕用。 |
| `mist_tl` `mist_tr` `mist_bl` `mist_br` | 3:4 | 洋紅底。點封面後「在雲霧裡、雲往四面散開」的四團雲（左上、右上、左下、右下）：雲占滿那個角落約七成、靠畫面中間那邊是蓬鬆不規則的雲邊，其餘洋紅。（已完成） |

## 第七批：奇遇插圖（之後再畫也可以）

奇遇卡片上方的小插圖，16:9，不用去背，每張一個場景。**檔名照下表取**，放進去就會自動出現在對應的奇遇上。

| 檔名 | 場景 |
|---|---|
| `enc_e05` | A kind elderly hiker uncle offering a tea egg to the hiker on the trail |
| `enc_e04` | A Mikado pheasant with long barred tail feathers on a mossy branch in sunlight |
| `enc_e03` | A group of Formosan macaques eating fruit in a tree, curious about the hiker's backpack |
| `enc_e02` | A Reeves's muntjac deer peeking out of the grass beside the trail |
| `enc_e09` | A sea of clouds suddenly rising up from the valley, everything turning white |
| `enc_e06` | The hiker crouching to stretch a cramped calf, pulling the toes back |
| `enc_e13` | A mountain porter carrying a big supply box up the trail, nodding hello |
| `enc_e14` | A steaming bowl of instant noodles in a wooden pavilion on the mountain |
| `enc_e10` | Thick fog on the trail, a wooden trail marker appearing through the mist |
| `enc_e08` | The hiker picking up a dropped plastic bag of litter to carry down the mountain |

（其他奇遇沒有圖時，會照舊顯示程式畫的小圖示。之後想加，檔名就是 `enc_` 加上奇遇代號。）

## 第八批：登山口廣場（山友大廳）

不用去背，整張畫。畫面下方大約 2/3 是空的石板廣場地面（山友的角色會走在上面，所以地上不要畫人、不要畫大東西擋住）。

| 檔名 | 比例 | 內容 |
|---|---|---|
| `plaza_bg` | 9:16 | A cozy Taiwan mountain trailhead plaza seen from a high angle, looking slightly down: the bottom two-thirds of the picture is an open, empty flagstone plaza floor receding into the distance (no people, no animals, nothing standing in the middle). At the far edge of the plaza: a small wooden mountain hut with warm lit windows on the left, a blank wooden trailhead sign arch in the center where the trail enters the forest, a wooden notice board on the right. Taiwan hemlock trees on both sides, layered blue-green mountains and a little cloud sea in the background, soft golden morning light. |

---

# 第九批：補圖（2026-11-22 整理）

畫面上還有這些東西是程式畫的，跟美術圖放在一起會不搭。**資料夾照現在的分類放**（沒有的資料夾就新建）。
寫「洋紅底」的照共通規則去背；畫人物的照主角設定。**全部不要有文字**（字由遊戲自己寫上去）。

## 放進 `02.素材`（步道上的東西）

| 檔名 | 比例 | 內容 |
|---|---|---|
| `tree_broad` | 9:16 | 洋紅底。One medium broadleaf tree (Taiwan camphor / beech), round full crown of leaves, visible trunk and roots, whole tree from roots to top. |
| `tree_big` | 9:16 | 洋紅底。One huge ancient Taiwan red cypress "sacred tree" with a massive gnarled trunk covered in moss and ferns, whole tree from roots to top. |
| `tree_sakura` | 9:16 | 洋紅底。One Taiwan mountain cherry tree in full bloom (deep pink flowers), whole tree from roots to top. |
| `tree_pine_snow` | 9:16 | 洋紅底。The same Taiwan hemlock / fir tree as tree_pine, but covered with fresh snow on every branch. |
| `grass_tuft` | 1:1 | 洋紅底。A small low clump of wild mountain grass, very simple, ankle height. |
| `treasure_box` | 1:1 | 洋紅底。A small old wooden treasure box with brass corners half hidden in grass, a soft golden glow coming out of the lid gap. |
| `summit_marker` | 9:16 | 洋紅底。A Taiwan mountain summit triangulation stone pillar (square white-grey stone post with a red top band), blank face with no text, a few small rocks around its base. |
| `hiker_rain_walk` | 16:9 | 洋紅底。The hiker (主角設定) seen from directly behind wearing a yellow rain poncho over the backpack, **4-frame walking cycle sprite sheet** like hiker_walk, same size and baseline in every frame. |
| `hiker_summit` | 1:1 | 洋紅底。The hiker (主角設定) seen from behind standing on a summit rock, both trekking poles raised high in celebration. |

## 放進 `03.台灣立體微縮地圖`

| 檔名 | 比例 | 內容 |
|---|---|---|
| `map_pin` | 1:1 | 洋紅底。A small wooden signpost pin stuck in the ground: one short post with a blank horizontal wooden name board and a tiny red cloth flag on top, no text. |
| `map_cloud` | 16:9 | 洋紅底。One soft fluffy white cloud puff, cel-shaded, seen slightly from above, for drifting over a map. |

## 放進 `05.寵物`（坐著的樣子，主角休息時用）

| 檔名 | 比例 | 內容 |
|---|---|---|
| `pet_bear_sit` `pet_leopardcat_sit` `pet_magpie_sit` | 1:1 | 洋紅底。Each pet (same design as its walk sheet) seen from behind, sitting calmly and looking at the view. |

## 放進 `06.介面`

| 檔名 | 比例 | 內容 |
|---|---|---|
| `ui_page` | 9:16 | Full-page background for menu screens (album, settings, lobby list): a warm wooden desk with a soft parchment sheet, gentle vignette, very calm and plain in the middle so text is readable. 不用去背。 |
| `ui_tab` / `ui_tab_on` | 16:9 | 洋紅底。A small blank wooden tab plank (light wood) / the same plank in darker warm wood with a slight glow (selected). |
| `ui_close` | 1:1 | 洋紅底。A small round wooden button with a carved X mark. |
| `ui_toggle_on` / `ui_toggle_off` | 16:9 | 洋紅底。A wooden slide switch: knob on the right with a green leaf inlay (on) / knob on the left, plain (off). |
| `ui_ribbon` | 16:9 | 洋紅底。A blank cloth ribbon banner for window titles, warm cream with brown stitched edges, no text. |
| `ui_bubble` | 16:9 | 洋紅底。A blank hand-drawn speech bubble (cream paper, brown ink outline, small tail at the bottom center). |
| `wx_sun` `wx_cloud` `wx_rain` `wx_fog` `wx_snow` `wx_night` | 1:1 | 洋紅底。Six round weather icons in the same style as the other icons: sun / cloud / rain cloud / fog / snowflake / crescent moon with stars. |
| `emo_wave` `emo_bow` `emo_jump` `emo_sit` `emo_cheer` | 1:1 | 洋紅底。Five small round emote icons: waving hand / bowing / sparkle jump / steaming cup (sit and rest) / party popper (cheer). |

## 放進 `07.奇遇`（16:9，不用去背）

| 檔名 | 場景 |
|---|---|
| `enc_e01` | A friendly hiker coming down the trail smiling and cheering the hiker on |
| `enc_e07` | A kind man sharing slices of watermelon at a trail rest spot |
| `enc_e11` | The hiker crouching to retie a loose bootlace, birds in the trees |
| `enc_e12` | A mountain hut keeper auntie airing quilts, waving with a cup of hot tea |
| `enc_e15` | A butterfly resting on the hiker's backpack |
| `enc_e16` | Looking up at swaying leaves, trying to find a singing bird |
| `enc_e17` | Sudden rain on the trail, the hiker pulling out a rain poncho, raindrops on leaves |
| `enc_e18` | A Taiwan blue magpie flying overhead with its long tail |
| `enc_e19` | A small stone cairn left by other hikers beside the trail |
| `enc_e20` | Strong wind on a summit almost blowing the hiker's hat away |
| `enc_e21` | A little kid running on the trail with the mother calling from behind |
| `enc_e22` | A big flat rock beside a clear mountain stream, perfect for resting |
| `enc_e23` | A confused foreign backpacker holding a map, asking for directions |
| `enc_e24` | Golden evening light rising from the valley over a grassy slope |
| `enc_e25` | Fireflies glowing in the grass along a night trail |
| `enc_e26` | Cherry blossom petals falling on the hiker's shoulder |
| `enc_e27` | Several hikers working together to move fallen rocks off the trail |
| `enc_e28` | The hiker putting away a phone with no signal, listening to the mountain |
| `enc_e29` | Clouds parting to reveal a clear distant mountain ridge |
| `enc_e30` | An old postcard blown onto the trail side by the wind (blank back, no readable text) |
| `enc_e31` | The hiker slipping and grabbing a tree trunk, a little scared |
| `enc_e32` | A grandpa playing Chinese chess in a trail pavilion, inviting the hiker to sit |
| `enc_es_sakura` | 季節限定（櫻花季）：A gust of wind making mountain cherry blossom petals fall like rain over a forest trail, the path turning pink |
| `enc_es_rhodo` | 季節限定（杜鵑季）：A whole alpine slope covered in blooming pink-white Yushan rhododendrons, the hiker standing at a bend in the trail |
| `enc_es_firefly` | 季節限定（螢火蟲季）：Thousands of fireflies glowing over a dark forest valley at night like fallen stars, the hiker with headlamp switched off |
| `enc_es_snow` | 季節限定（雪季）：The first light snowfall of the year on a high mountain trail, tiny snowflakes landing on the hiker's glove |

極稀有奇遇（玩很久才會遇到一次，畫得特別用心一點）：

| 檔名 | 場景 |
|---|---|
| `enc_e33` | Far across a forested valley, a Formosan black bear with the white V mark on its chest walking slowly on a sunny slope, the hiker small in the foreground watching quietly from a safe distance |
| `enc_e34` | A Brocken spectre on a high mountain ridge: the hiker's shadow cast onto a wall of mist, surrounded by a soft rainbow-colored glory ring, sun behind the hiker |
| `enc_e35` | A cloud waterfall: a sea of clouds spilling over a mountain ridge and flowing slowly down into the valley like a white waterfall, soft golden light |
| `enc_e36` | A meteor shower over the Milky Way above dark alpine ridges at night, many shooting stars, the hiker lying on the grass looking up |

## 放進 `07.奇遇`：登頂插圖（16:9，不用去背，抵達山頂時顯示）

| 檔名 | 場景 |
|---|---|
| `summit_xiangshan` | View from Elephant Mountain over the Taipei city skyline and Taipei 101 at sunset |
| `summit_qixing` | Qixing Mountain summit, silver grass, volcanic fumaroles steaming below, Taipei basin far away |
| `summit_guanyin` | Guanyin Mountain summit overlooking the Tamsui river mouth and the sea |
| `summit_matcha` | "Matcha Mountain" (Shengmu trail) bright green grassy ridge like a matcha ice cream, cloudy sea view |
| `summit_alishan` | Alishan sunrise over a sea of clouds with Yushan range silhouettes |
| `summit_taiping` | Taipingshan misty forest with old railway, mossy trees |
| `summit_hehuan` | Hehuan Mountain wide dwarf-bamboo grassland ridges under a deep blue sky |
| `summit_jiaming` | Jiaming Lake, a small deep-blue oval lake ("angel's tear") among grassy alpine slopes |
| `summit_xueshan` | Xueshan main peak with the glacial cirque and rugged rocky ridges |
| `summit_yushan` | Yushan main peak summit at dawn, rocky top, endless sea of clouds |

## 放進 `08.登山口廣場`

| 檔名 | 比例 | 內容 |
|---|---|---|
| `hiker_wave` `hiker_bow` `hiker_cheer` | 1:1 | 洋紅底。The hiker (主角設定) seen from behind: waving one hand / bowing politely / jumping with both arms up cheering. |

## 放進 `09.集印帳`（新資料夾）

| 檔名 | 比例 | 內容 |
|---|---|---|
| `stamp_xiangshan` `stamp_qixing` `stamp_guanyin` `stamp_matcha` `stamp_alishan` `stamp_taiping` `stamp_hehuan` `stamp_jiaming` `stamp_xueshan` `stamp_yushan` | 1:1 | 洋紅底。Ten round red-ink rubber stamp impressions (like Taiwanese trail commemorative stamps), each showing the silhouette of that mountain's famous view (see 登頂插圖 above), slightly uneven ink, **no text**. |

## 放進 `04.背包`、`10.小遊戲`

| 檔名 | 比例 | 內容 |
|---|---|---|
| `stone_a` `stone_b` `stone_c` | 1:1 | 洋紅底。Three different flat river stones for stacking (round grey / oval brown-grey / small pale), seen from the side. 放 `10.小遊戲` |
| `note_paper` | 1:1 | 洋紅底。A small blank wish note paper tied with string. 放 `04.背包` |

## 第十批：讓地面更立體（放進 `02.素材`）

| 檔名 | 比例 | 內容 |
|---|---|---|
| `grass_clumps` | 16:9 | 洋紅底。A row of 8 separate short wild grass clumps of different shapes (ankle height), seen slightly from above at a low angle, evenly spaced, each fully visible, same lighting from the upper right. |
| `trail_bank` | 16:9 | 洋紅底。A horizontal strip of a small soil bank at the edge of a mountain trail seen from the side: a short vertical dirt cut with exposed tree roots and small pebbles, moss on top edge, seamless tileable left-right. |
| `icon_lock` | 1:1 | 洋紅底。A small round brass padlock icon in the same style as the other round icons (warm brass, ink outline, a tiny mountain engraved on the lock body), closed shackle, no text. 放 `06.介面`（地圖上還不能爬的山用） |

## 第十一批：季節限定寶物（放進 `04.背包`，1:1、洋紅底）

只有在真實日期的季節內才拿得到的寶物（例如櫻花季 2/1～3/31 在阿里山、太平山）。畫法跟第四批一樣：
每張提示詞：`Isolated single collectible item illustration for a cozy game inventory, ` + 下面的內容 + 去背規則。**檔名 = 前面的英文 id**。
季節感要明顯（顏色、花、雪），稀有的加一點淡淡的光，傳說的加金色邊框或金光。

| 檔名 | 名稱 | 季節 | 內容 |
|---|---|---|---|
| `t_snow_crystal_stamp` | 雪季冰晶章 | 雪季 | an icy pale-blue round stamp impression shaped like a six-pointed snowflake on paper, frosty sparkles, golden glow (legendary) |
| `t_sakura_bookmark` | 阿里山櫻花書籤 | 櫻花季 | a paper bookmark printed with pink mountain cherry blossoms and a tiny red forest train, with a pink ribbon tassel |
| `t_sakura_photo` | 櫻花雨照片 | 櫻花季 | a polaroid photo of cherry blossom petals falling like rain over a forest trail, soft pink |
| `t_rhodo_pressed` | 玉山杜鵑押花 | 杜鵑季 | a small card with pressed pink-white Yushan rhododendron petals under a thin film, handwritten-style border (no readable text) |
| `t_firefly_jar` | 螢火蟲光點瓶 | 螢火蟲季 | a small corked glass jar holding a night-forest photo full of tiny glowing yellow-green dots, glowing softly, golden glow (legendary) |
| `t_cloudfall_photo` | 夏日雲瀑照片 | 夏日雲瀑 | a polaroid photo of white clouds pouring over a green mountain ridge like a waterfall after a summer afternoon storm |
| `t_maple_postcard` | 楓紅明信片 | 楓紅芒草季 | a postcard of an autumn hillside, half red maple leaves and half silvery-white silver grass |
| `t_cloudsea_card` | 冬日雲海明信片 | 雲海季 | a postcard of a calm winter dawn sea of clouds with distant blue mountain peaks like islands |

## 第 12 批：新奇遇與寶物

為了長期收集新增的奇遇和寶物。奇遇插圖跟第九批「`07.奇遇`」一樣（16:9，不用去背）；寶物跟第四批一樣（放進 `04.背包`，1:1、洋紅底，提示詞前面加 `Isolated single collectible item illustration for a cozy game inventory, `）。稀有的加一點淡淡的光，傳說的加金色邊框或金光。**檔名 = 前面的英文 id**。

### 放進 `07.奇遇`（16:9，不用去背）

| 檔名 | 場景 |
|---|---|
| `enc_e37` | Dusk on the big boulders of Elephant Mountain in Taipei, the city lights below slowly switching on, the hiker sitting on a rock watching quietly |
| `enc_e38` | A colorful Taiwan barbet (green, blue, red and yellow head) peeking out of a tree hole in a lowland forest, the hiker smiling from a distance |
| `enc_e39` | Menghuan Pond on Qixing Mountain in thin mist, small tufts of Taiwan quillwort in the shallow water, a wooden boardwalk with the hiker looking gently |
| `enc_e40` | The Lengshuikeng public foot bath steaming in light rain, a few hikers soaking their feet and chatting, misty volcanic hills behind |
| `enc_e41` | Many grey-faced buzzards circling high in the sky above Guanyin Mountain, the river mouth far below, the hiker looking up with binoculars |
| `enc_e42` | A small mountain lodge (Holy Mother Lodge) on a green ridge in drizzle, the hiker resting on a bench under the eaves with a warm cup |
| `enc_es_maple` | An autumn ridge covered in silvery-white silver grass swaying in the wind, the hiker's hat just peeking above the grass |
| `enc_e43` | The small red Alishan forest train climbing slowly through tall cypress forest, a child waving from the window, the hiker waving back from a viewpoint |
| `enc_e44` | A gigantic ancient red cypress tree beside a wooden boardwalk, sunlight falling from the high canopy, the hiker tiny at its base looking up |
| `enc_e45` | Pre-dawn at the Zhushan sunrise platform, a crowd of small figures, golden light just appearing behind a distant blue mountain ridge |
| `enc_e46` | The tiny Taipingshan bong-bong forest train rolling slowly along a forest track, smiling passengers, the hiker waving beside the rails |
| `enc_e47` | Cuifeng Lake in soft fog, the still water mirroring a cypress forest perfectly, the hiker standing on the shore |
| `enc_e48` | A small wine-red Taiwan rosefinch perched on dwarf bamboo on an alpine slope, the hiker crouching far away with a camera |
| `enc_e49` | A white-whiskered laughingthrush with golden wing patches singing at the edge of a dwarf bamboo trail, the hiker walking slowly |
| `enc_es_rime` | Fir branches covered in white rime ice like sugar frosting in a snowy mountain forest, soft fog, sparkling ice crystals |
| `enc_e50` | A few sambar deer grazing on a distant alpine grass slope at dusk, big ears turning, the hiker standing still far away |
| `enc_e51` | Night at Jiaming Lake, the deep blue oval lake (Angel's Tears) holding the reflection of a full moon, the hiker sitting quietly on the grassy shore |
| `enc_e52` | A mountain guide cooking a big pot of steaming soup outside a mountain cabin at evening, handing a bowl to the hiker |
| `enc_e53` | The Black Forest of Snow Mountain: tall dark fir trees, thick moss on the ground, misty light, the hiker walking softly |
| `enc_e54` | Sunset at the 369 Lodge with its yellow roof on a wide grassy slope, hikers sitting at the door watching the orange sky |
| `enc_e55` | A tiny glistening Taiwan salamander near a rock crevice on a misty glacial cirque scree slope, the hiker kneeling far back just watching, not touching |
| `enc_e56` | Before dawn at Paiyun Lodge, hikers with headlamps gathering at the door under the stars, ready to set off for the sunrise |
| `enc_e57` | A silvery-white forest of dead trees (white wood forest) in mist, low twisted Yushan junipers hugging the slope, the hiker walking slowly |

### 放進 `04.背包`（1:1、洋紅底）

| 檔名 | 名稱 | 內容 |
|---|---|---|
| `t_mengxiang_card` | 夢幻湖水韭圖鑑卡 | a small field-guide card illustrating tufts of Taiwan quillwort in a pond, soft glow (rare) |
| `t_sacredmother_stamp` | 聖母山莊紀念章 | a round green stamp impression of a small mountain lodge on a ridge, ink slightly blurred by rain |
| `t_train_ticket` | 小火車紀念車票 | an old-style hard cardboard train ticket printed with a small red forest train and cypress trees (no readable text) |
| `t_bongbong_ticket` | 蹦蹦車紀念車票 | a cute paper souvenir ticket printed with a tiny bong-bong forest rail car (no readable text) |
| `t_cuifeng_card` | 翠峰湖倒影明信片 | a postcard of a misty lake mirroring a cypress forest above and below, soft glow (rare) |
| `t_rosefinch_photo` | 酒紅朱雀的一瞥 | a polaroid photo of a small wine-red rosefinch on dwarf bamboo, soft glow (rare) |
| `t_whitebrow_card` | 金翼白眉圖鑑卡 | a small field-guide card of a laughingthrush with golden wing patches and music-note doodles, soft glow (rare) |
| `t_369_stamp` | 369山莊紀念章 | a round orange stamp impression of a yellow-roofed lodge on a grassy slope |
| `t_paiyun_stamp` | 排雲山莊紀念章 | a round red stamp impression of a stone mountain lodge under a high peak and stars |
| `t_whitewood_photo` | 白木林照片 | a polaroid photo of silvery-white dead trees in mist, like an ink painting, soft glow (rare) |
| `t_salamander_card` | 雪山山椒魚圖鑑卡 | a field-guide card of a tiny brown salamander beside a mossy rock crevice, golden border and golden glow (legendary) |
| `t_moon_lake_photo` | 天使的眼淚月光照片 | a polaroid photo of a deep blue alpine lake at night reflecting the full moon, silver sparkles, golden border and golden glow (legendary) |
| `t_rime_photo` | 霧淞照片 | a polaroid photo of fir branches covered in white rime ice like sugar frosting, frosty sparkles, soft glow (rare, snow season) |

## 第 13 批：階梯、欄杆與兩側植物牆（放進 `02.素材`）

目前階梯的「立面」（每一階朝向你的那一面）和欄杆都是程式用單色畫的，所以看起來很假。這批畫好後會換掉。路面貼圖不用去背（存成 jpg），欄杆和植物要洋紅底。

| 檔名 | 比例 | 內容 |
|---|---|---|
| `ground_riser_stone` | 16:9 | 不用去背。Straight-on front view at eye level of the vertical front faces of old granite stone steps on a Taiwan mountain trail: one horizontal band of rough grey cut-stone blocks of slightly different sizes, moss and tiny ferns in the joints, a worn and slightly chipped top edge, seamless tileable left-right, even soft lighting, the band fills the whole image. |
| `ground_stone_moss` | 1:1 | 不用去背。Top-down view of the flat tops of old mossy granite stone steps, irregular grey slabs with thick green moss and fallen hemlock needles in the gaps, a few small leaves, seamless tileable texture, even lighting. |
| `ground_riser_wood` | 16:9 | 不用去背。Straight-on front view at eye level of the front edges of wooden log steps on a dirt mountain trail: one horizontal band of round weathered logs held by short wooden stakes, packed brown soil behind, a little moss, seamless tileable left-right, even soft lighting, the band fills the whole image. |
| `rail_post` | 9:16 | 洋紅底。A single weathered wooden trail railing post (square timber, about waist height), slightly darker at the base, small notch at the top where a handrail rests, ink outline, lit from the upper right. |
| `rail_bar` | 16:9 | 洋紅底。One long horizontal peeled-log handrail for a mountain trail railing, smooth worn top where hands touch, visible wood grain, both ends cut flat, lit from the upper right. |
| `hedge_fern` | 1:1 | 洋紅底。A dense waist-high clump of Taiwan mountain ferns and low shrubs growing at the edge of a forest trail, wider than tall, lush and layered, lit from the upper right. |
| `bamboo_tall` | 9:16 | 洋紅底。A tall dense clump of Yushan dwarf bamboo (Yushania niitakayamensis) about two metres high, many thin stems with narrow leaves, lit from the upper right. |
| `trunk_close` | 9:16 | 洋紅底。One tall straight Taiwan hemlock trunk with rough bark, moss and a little ivy, only a few small branches near the top, whole trunk visible from roots to top, lit from the upper right. |

參考感覺：台灣步道的陡石階一路往上爬、兩側被森林包住、一側或兩側有木頭欄杆（就像你之前給的那幾張照片）。
## 第 14 批：合歡群峰登頂插圖（放進 `07.奇遇`，16:9，不用去背，抵達山頂時顯示）

合歡山拆成五座百岳（合歡群峰）。合歡主峰沿用上面的 `summit_hehuan`；下面四座還沒畫之前，遊戲會先借用 `summit_hehuan`。畫法跟上面的登頂插圖一樣。

| 檔名 | 場景 |
|---|---|
| `summit_hh_shimen` | Shimen Mountain (Hehuan range) summit: a gentle dwarf-bamboo grass slope right above a winding mountain highway, the rounded Hehuan main peak across the valley, clear blue sky |
| `summit_hh_east` | Hehuan East Peak summit after a very steep stone-step climb, looking down at a small alpine lodge far below and the jagged Qilai ridges to the east |
| `summit_hh_north` | Hehuan North Peak summit with a stone triangulation marker, wide green dwarf-bamboo ridges, pink alpine rhododendron bushes, Qilai and Xueshan ranges on the horizon |
| `summit_hh_west` | Hehuan West Peak summit at the end of a long remote bamboo ridge, a lonely triangulation stone, rolling ridgelines and a sea of clouds in the late afternoon light |

## 第 15 批：百岳第二階段（玉山群峰、雪山東峰、向陽山、三叉山）＋合歡群峰集印章

共通規則、主角設定、去背規則照最前面。檔名已定，直接照抄。集印章最後四個是合歡群峰（石門山、東峰、北峰、西峰）。

### 放進 `07.奇遇`：登頂插圖（16:9，不用去背，抵達山頂時顯示）

| 檔名 | 場景 |
|---|---|
| `summit_yushan_front` | Yushan Front Peak summit, a steep grey scree slope with a few twisted Yushan junipers, looking down on the Tataka saddle and forested ridges below, clouds rising from the valley |
| `summit_yushan_west` | Yushan West Peak summit among tall Taiwan fir trees, a tiny old stone niche by the trail, and the huge rocky face of Yushan main peak seen straight across the valley |
| `summit_yushan_north` | Yushan North Peak summit with a small white mountain weather station and wind instruments, the golden sunset-lit Yushan main peak beside it above a sea of clouds |
| `summit_yushan_east` | Yushan East Peak, a sharp jagged rocky summit with steep rock gullies, the hiker wearing a climbing helmet, dramatic deep valleys below and the Central Mountain Range in the distance |
| `summit_xueshan_east` | Xueshan East Peak, a gentle dwarf-bamboo summit with a survey marker, a long wooden-step slope behind, the Holy Ridge and the Nanhu mountains on the horizon |
| `summit_xiangyang` | Xiangyang Mountain summit on a dwarf-bamboo ridge, the huge eroded Xiangyang landslide cliff face across the valley, a small dark alpine pond below |
| `summit_sancha` | Sancha Mountain, a vast rolling golden-green alpine grassland summit with wind sweeping the grass, a tiny deep-blue oval lake visible far away, a simple stone memorial standing quietly |

（雪山主峰、玉山主峰的登頂插圖已有，不用重畫。）

### 放進 `09.集印帳`

| 檔名 | 比例 | 內容 |
|---|---|---|
| `stamp_yushan_front` `stamp_yushan_west` `stamp_yushan_north` `stamp_yushan_east` `stamp_xueshan_east` `stamp_xiangyang` `stamp_sancha` `stamp_hh_shimen` `stamp_hh_east` `stamp_hh_north` `stamp_hh_west` | 1:1 | 洋紅底。Eleven round red-ink rubber stamp impressions in the same style as the existing mountain stamps, each showing the silhouette of that peak's summit view above (stone niche / weather station / jagged rock / landslide cliff / grassland and lake), slightly uneven ink, **no text**. |

### 放進 `02.素材`（沿途新物件）

| 檔名 | 比例 | 內容 |
|---|---|---|
| `shrine_small` | 1:1 | 洋紅底。A tiny old roadside stone niche (路邊的小石龕) made of grey stone with a small slate roof and a few stacked stones in front, Taiwan high-mountain style. |
| `weather_station` | 1:1 | 洋紅底。A small white high-mountain weather station building with a wind vane, anemometer and solar panel on a rocky base. |
| `hut_paiyun` | 16:9 | 洋紅底。A two-storey mountain lodge with a grey roof and wooden porch at the edge of a fir forest, 3/4 view (Paiyun Lodge style), no text on signs. |
| `rock_wall` | 9:16 | 洋紅底。A tall steep grey rock wall with a narrow gully and a few small alpine plants in cracks, as a trail-side climbing section. |
| `hiker_helmet` | 1:1 | 洋紅底。The hiker (主角設定) seen from behind wearing a red climbing helmet over the safari hat strap, gripping a rock with one hand. |

### 放進 `04.背包`：新寶物（全部 1:1、洋紅底）

| 檔名 | 名稱 | 內容 |
|---|---|---|
| `t_front_sticker` | 「前峰不前」貼紙 | a hand-drawn round sticker of a tiny out-of-breath hiker on a steep slope |
| `t_shrine_card` | （**不需要**：這件寶物已拿掉，不用畫） | — |
| `t_weather_log` | 玉山氣象站觀測紀錄卡 | a handwritten weather observation sheet with a grid, a pencil and a small thermometer doodle |
| `t_ridge_sketch` | 十峻之首岩壁速寫 | a pencil sketch of a jagged rock face on cream paper (legendary) |
| `t_crying_slope` | 哭坡過關證書 | a small crooked handwritten certificate with a wooden-step slope doodle and a smiling face |
| `t_cirque_card` | 圈谷冰河遺跡圖鑑卡 | a field-guide card illustrating a glacial cirque bowl |
| `t_landslide_sketch` | 向陽大崩壁素描卡 | a charcoal sketch of a layered eroded cliff face |
| `t_sancha_rubbing` | 三叉山一等三角點拓印 | a charcoal rubbing on paper of a first-class survey marker stone |

### 放進 `07.奇遇`：下山插圖（16:9，不用去背，按「下山」時顯示）

| 檔名 | 場景 |
|---|---|
| `scene_descend` | The hiker (主角設定) and the shiba seen from behind, walking down old stone steps toward a forest trailhead in warm late-afternoon light, the mountain glowing gold behind them, peaceful and a little wistful |

## 第 16 批：走路更順（八格走路動作，放進 `01.風格`，跟原本 hiker_walk 同一個資料夾）

原本走路只有四格，看起來一頓一頓的。這批改成八格：**兩排、每排四格**（上排第 1～4 格，下排第 5～8 格），八格接起來剛好是完整的一步左腳、一步右腳。到了之後遊戲會自動改用八格版，四格版留著當備用。

| 檔名 | 比例 | 內容 |
|---|---|---|
| `hiker_walk8` | 16:9 | 洋紅底。The hiker (主角設定) seen from directly behind, slightly from above, full body, shown as an **8-frame walking cycle sprite sheet arranged in 2 rows of 4** (frames 1–4 on the top row, 5–8 on the bottom row, read left to right), evenly spaced in a grid, same size and same foot baseline in every frame. One full stride: left foot contact → passing → right foot contact → passing, with the trekking poles swinging opposite to the legs, the backpack bouncing slightly, natural uphill walking posture leaning a little forward. |
| `hiker_rain_walk8` | 16:9 | 洋紅底。Same as hiker_walk8 (same grid, same 8 poses, same size and baseline), but the hiker wears a yellow rain poncho over the backpack. |
| `hiker_walk16` | 16:9 | 洋紅底。16 格正背面走路循環（遊戲以 2 列 × 8 欄切）；左右腳交替，格序在 art.js SHEETS 用 order 重排。 |
| `hiker_rain_walk16` | 16:9 | 洋紅底。同 hiker_walk16，穿黃色雨衣、深綠色背包套，姿勢完全相同。 |
| `hiker_stairs16` | 16:9 | 洋紅底。16 格正背面爬石階循環（2 列 × 8 欄）：前 8 格抬左膝、後 8 格抬右膝。 |
| `hiker_rain_stairs16` | 16:9 | 洋紅底。同 hiker_stairs16，穿黃色雨衣。 |
| `hiker_step8` | 16:9 | 洋紅底。1 列 8 格正背面「右腳往前跨一步」（第 4 格兩腳並排）；遊戲把左腳那一步鏡射接上，湊成 16 格走路循環。 |
| `hiker_rain_step8` | 16:9 | 洋紅底。同 hiker_step8，穿黃色雨衣、深綠色背包套，姿勢完全相同。 |
| `hiker_tired_step8` | 16:9 | 洋紅底。1 列 8 格正背面「累了、彎腰拖一小步」右腳那一步；遊戲鏡射接成左腳那一步。 |
| `hiker_rain_tired_step8` | 16:9 | 洋紅底。同 hiker_tired_step8，雨衣＋深綠背包套跟 hiker_rain_step8 一樣，帽子 8 格一致。 |

## 第 17 批：讀取畫面跑步的柴犬（放進 `05.寵物`）

開遊戲時的讀取進度條上，會有一隻柴犬跟著進度往右跑。現在用的是背影走路圖，這張要**側面、往右跑**。

| 檔名 | 比例 | 內容 |
|---|---|---|
| `shiba_run` | 16:9 | 洋紅底。The same shiba (柴犬設定, with its small red saddlebags) seen **from the side, running to the right**, shown as a **4-frame running cycle sprite sheet**: four poses side by side in a single row, evenly spaced, same size and same ground line in every frame, ears up, tail curled, happy bouncy trot. |

## 第 18 批：人物動作細節（放進 `01.風格`，全部洋紅底，畫主角都要貼「主角設定」）

讓登山客跟著體力、地形有不同的樣子。八格的都是**兩排、每排四格**（上排 1～4、下排 5～8），每格大小、腳底線一樣；單張的就是一個姿勢。登山杖一定要**銀灰色**。

| 檔名 | 比例 | 內容 |
|---|---|---|
| `hiker_stairs8` | 16:9 | 洋紅底。The hiker (主角設定) seen from directly behind, slightly from above, **8-frame stair-climbing cycle in 2 rows of 4**: lifting each knee high to step up onto the next stone step, body leaning forward, trekking poles planted on the higher step, backpack bouncing slightly. Same size and foot baseline in every frame. Silver-grey trekking poles. |
| `hiker_tired_walk8` | 16:9 | 洋紅底。The hiker (主角設定) seen from directly behind, **8-frame tired walking cycle in 2 rows of 4**: back bent forward, head lowered, shoulders sagging under the heavy pack, short slow dragging steps, leaning on the trekking poles. Same size and foot baseline in every frame. Silver-grey trekking poles. |
| `hiker_hop4` | 16:9 | 洋紅底。The hiker (主角設定) seen from directly behind, **4-frame happy little hop in a single row**: crouch → small joyful jump with both feet off the ground and one trekking pole raised → landing → standing tall again. Same size, same ground line (the jump frame floats above it). Silver-grey trekking poles. |
| `hiker_turn_walk8` | 16:9 | 洋紅底。The hiker (主角設定) seen from behind but **turned about 25 degrees to the right**, as if walking around a right-hand bend, **8-frame walking cycle in 2 rows of 4**, body leaning slightly into the turn. Same size and foot baseline in every frame. Silver-grey trekking poles. (Left turns will mirror this.) |
| `hiker_breath` | 1:1 | 洋紅底。The hiker (主角設定) seen from behind, stopped on a slope, bent over with both hands resting on the trekking poles, catching breath, shoulders raised. Silver-grey trekking poles. |
| `hiker_drink` | 1:1 | 洋紅底。The hiker (主角設定) seen from behind and slightly to the side, standing and drinking from a water bottle, head tilted back, trekking poles held in the other hand. |
| `hiker_look` | 1:1 | 洋紅底。The hiker (主角設定) seen from behind, standing still and looking out to the side at the view, one hand shading the eyes, trekking poles in the other hand. |
| `hiker_wipe` | 1:1 | 洋紅底。The hiker (主角設定) seen from behind and slightly to the side, wiping sweat from the forehead with the back of the hand, a little tired but smiling. |

## 第 19 批：廣場正面／側面走路、雨天寵物雨衣、雨天動作（全部洋紅底）

| 檔名 | 放進 | 比例 | 內容 |
|---|---|---|---|
| `hiker_front_walk8` | `01.風格` | 16:9 | 洋紅底。The hiker (主角設定) seen **from the front, walking toward the viewer**, smiling, 8-frame walking cycle in 2 rows of 4, same size and foot baseline. Silver-grey trekking poles. |
| `hiker_side_walk8` | `01.風格` | 16:9 | 洋紅底。The hiker (主角設定) seen **from the side, walking to the right**, 8-frame walking cycle in 2 rows of 4, same size and foot baseline. Silver-grey trekking poles. |
| `hiker_rain_stairs8` | `01.風格` | 16:9 | 洋紅底。Same as hiker_stairs8 but wearing the yellow rain poncho over the backpack. |
| `hiker_rain_tired_walk8` | `01.風格` | 16:9 | 洋紅底。Same as hiker_tired_walk8 but wearing the yellow rain poncho over the backpack. |
| `pet_shiba_rain_walk` | `05.寵物` | 16:9 | 洋紅底。The shiba (柴犬設定) seen from directly behind wearing a tiny yellow hooded raincoat, 4-frame trotting cycle in one row, same size as pet_shiba_walk. |
| `pet_bear_rain_walk` | `05.寵物` | 16:9 | 洋紅底。The same small cute Formosan black bear cub as pet_bear_walk, seen from behind wearing a tiny yellow raincoat, 4-frame walking cycle in one row. |
| `pet_leopardcat_rain_walk` | `05.寵物` | 16:9 | 洋紅底。The same leopard cat as pet_leopardcat_walk, seen from behind wearing a tiny yellow raincoat, 4-frame walking cycle in one row. |
| `pet_magpie_rain_walk` | `05.寵物` | 16:9 | 洋紅底。The same Taiwan blue magpie as pet_magpie_walk, seen from behind hopping, wearing a tiny yellow rain cape, 4-frame hopping cycle in one row. |

## 第 20 批：兩座山屋、廣場背景重畫（拿掉像鳥居的木門）

| 檔名 | 放進 | 比例 | 內容 |
|---|---|---|---|
| `hut_369` | `02.素材` | 16:9 | 洋紅底。A long single-storey Taiwan high-mountain lodge in the style of Xueshan 369 Lodge: a low wooden building with a **bright yellow corrugated metal roof**, a row of small windows, a few steps up to the door, set on a grassy slope, 3/4 view, no text on signs. |
| `hut_jiaming` | `02.素材` | 16:9 | 洋紅底。A small simple one-storey Taiwan alpine refuge hut like the Jiaming Lake shelter: a low grey-green metal-and-wood cabin with a shallow roof, one door and two small windows, a few rocks around it, 3/4 view, no text on signs. |
| `plaza_bg` | `08.登山口廣場` | 9:16 | 不用去背（滿版）。Same as the current plaza background, but the gate where the trail enters the forest must be a **simple rustic Taiwanese trailhead archway made of two rough log posts and one log crossbeam with a blank wooden sign board**, NOT a Japanese torii gate (no curved top beam, no double crossbeam, no red or black shrine style). |

## 第 21 批：寵物一步八格走路、藍鵲飛行（全部洋紅底）

| 檔名 | 放進 | 比例 | 內容 |
|---|---|---|---|
| `pet_shiba_step8` | `05.寵物` | 16:9 | 洋紅底。The shiba (柴犬設定) with its small backpack seen from directly behind, 1 row × 8 frames walking, same size and same head height in every frame. |
| `pet_shiba_rain_step8` | `05.寵物` | 16:9 | 洋紅底。Same poses as pet_shiba_step8, wearing the tiny yellow hooded raincoat. |
| `pet_bear_step8` | `05.寵物` | 16:9 | 洋紅底。The Formosan black bear cub (same as pet_bear_walk, backpack) seen from directly behind, 1 row × 8 frames walking, same size and head height. |
| `pet_bear_rain_step8` | `05.寵物` | 16:9 | 洋紅底。Same poses as pet_bear_step8, wearing the yellow raincoat. |
| `pet_leopardcat_step8` | `05.寵物` | 16:9 | 洋紅底。The leopard cat (same as pet_leopardcat_walk) seen from directly behind, 1 row × 8 frames walking, same size and head height. |
| `pet_leopardcat_rain_step8` | `05.寵物` | 16:9 | 洋紅底。Same poses as pet_leopardcat_step8, wearing the yellow raincoat. |
| `pet_magpie_fly12` | `05.寵物` | 16:9 | 洋紅底。The Taiwan blue magpie seen from behind flying, 12-frame wing-flap loop in 2 rows of 6; wings never cross into the next cell. |
| `pet_magpie_rain_fly12` | `05.寵物` | 16:9 | 洋紅底。Same poses as pet_magpie_fly12, wearing the tiny yellow rain cape. |

## 第 22 批：下雨版動作、休息與長椅新姿勢（放進 `01.風格`，全部洋紅底，畫主角都要貼「主角設定」）

每張都要**上傳同名的舊圖當參考**（構圖、大小、腳底位置照舊），雨衣版另外再上傳 `hiker_rain_step8` 當雨衣參考。
**雨衣設定**（雨衣版都貼）：
```
Rain outfit, identical in every image: the same bright yellow hooded rain poncho as the reference hiker_rain_step8 (hood up under the tan safari hat, poncho reaching mid-thigh, sleeves to the wrists), a dark-green rain cover over the backpack with the orange sleeping mat still on top, khaki pants and brown boots below. Trekking poles are silver-grey (not purple).
```

| 檔名 | 比例 | 內容 |
|---|---|---|
| `hiker_rest` | 1:1 | 洋紅底。**重畫**。The hiker (主角設定) seen from behind and slightly above, sitting on a low flat trailside rock, knees bent, backpack set down leaning against the rock on the right, holding a steaming tin mug in both hands, trekking poles leaning on the backpack, shoulders relaxed. The rock is small and fully visible. |
| `hiker_rain_rest` | 1:1 | 洋紅底。Same pose and rock as hiker_rest, wearing the rain outfit (hood up), backpack in its dark-green rain cover. |
| `hiker_bench` | 1:1 | 洋紅底。The hiker (主角設定) seen **directly from behind** sitting on a simple wooden park bench that also faces away from the viewer (we see the bench's backrest and the hiker's back above it), backpack set on the ground beside the bench on the right, trekking poles leaning on the bench end, hiker looking out at the view, one hand holding a tin mug. The whole bench is fully visible. |
| `hiker_rain_bench` | 1:1 | 洋紅底。Same as hiker_bench, wearing the rain outfit (hood up), backpack in its dark-green rain cover. |
| `bench_back` | 1:1 | 洋紅底。The same empty wooden bench as in hiker_bench, seen directly from behind (backrest toward the viewer), on short legs, slightly weathered wood. |
| `hiker_rain_sleep` | 1:1 | 洋紅底。Same pose as hiker_sleep (napping while leaning on the backpack), wearing the rain outfit, hood up. |
| `hiker_rain_summit` | 1:1 | 洋紅底。Same pose as hiker_summit (standing on a summit rock, both poles raised), wearing the rain outfit. |
| `hiker_rain_helmet` | 1:1 | 洋紅底。Same pose as hiker_helmet, red climbing helmet worn over the poncho hood, rain outfit. |
| `hiker_rain_look` | 1:1 | 洋紅底。Same pose as hiker_look (looking out to the side, one hand shading the eyes), rain outfit. |
| `hiker_rain_breath` | 1:1 | 洋紅底。Same pose as hiker_breath (bent over on the poles catching breath), rain outfit. |
| `hiker_rain_wipe` | 1:1 | 洋紅底。Same pose as hiker_wipe, wiping rain and sweat from the forehead, rain outfit. |
| `hiker_rain_drink` | 1:1 | 洋紅底。Same pose as hiker_drink (drinking from a water bottle, head tilted back), rain outfit. |
| `hiker_rain_hop4` | 16:9 | 洋紅底。Exactly the same 4 frames as hiker_hop4 (crouch → small jump → landing → standing), rain outfit, hood identical in all 4 frames. |

## 第 23 批：補奇遇插圖、睡袋

### 放進 `07.奇遇`（16:9，不用去背；每張前面貼「共通規則」，畫到主角就加「主角設定」）
| 檔名 | 場景 |
|---|---|
| `enc_e58` | On the steep scree slope of Yushan Front Peak, a cheerful descending hiker grinning and pointing up at the loose rocky slope above, the hiker (主角設定) seen from behind looking up |
| `enc_e59` | Looking back from a high scree slope: Tataka saddle and Mt. Lulin spread out far below, clouds slowly creeping up from the valley, the hiker small in the foreground seen from behind |
| `enc_e61` | From Yushan West Peak, the massive face of Yushan Main Peak standing like a giant folding screen across the valley, afternoon cloud shadows sliding across it, the hiker seen from behind |
| `enc_e62` | A small mountain weather station on a rocky high peak (Yushan North Peak), a friendly weather observer in a warm jacket leaning out of the doorway chatting with the hiker, instruments and a wind vane on the roof |
| `enc_e63` | Sunset from Yushan North Peak: Yushan Main Peak glowing golden, its long shadow stretching across a sea of clouds, the hiker silhouetted on the rocks |
| `enc_e64` | At the foot of a steep rock gully, a teammate handing a red climbing helmet to the hiker, both smiling, rocky cliff and chains behind |
| `enc_e65` | Close-up of a tiny fuzzy white alpine edelweiss (Yushan Leontopodium) growing in a rock crack, soft focus mountains behind, the hiker's boot and pole tip just visible |
| `enc_e66` | On a steep wooden staircase on a high mountain slope ("Crying Slope"), an exhausted hiker sitting on a step catching breath, the hiker offering a water bottle, both laughing a little |
| `enc_e67` | From a summit triangulation stone, a clear view east to two distant great peaks standing side by side above layered ridges (Nanhu Dashan and Zhongyang Jian), the hiker seen from behind |
| `enc_e68` | A dark misty forest of tall Taiwan fir trees ("Black Forest" on Xueshan), mist drifting between the trunks with beams of light coming through, the hiker small on the trail |
| `enc_e69` | A glacial cirque of grey scree under a high peak, a small flock of alpine accentors (small brown-grey birds) hopping on the rocks close to the hiker's boots, unafraid |
| `enc_e70` | Fog suddenly parting to reveal a huge eroded landslide cliff face across the valley (Xiangyang great collapse wall), deep vertical scratches like a giant's fingers, the hiker staring in awe |
| `enc_e71` | A quiet dark mountain pond among hemlocks, a Formosan sambar deer drinking at the edge and looking up calmly at the hiker standing at a respectful distance |
| `enc_e72` | A vast high-altitude grassland on Sancha Mountain, strong wind making waves run through the dwarf bamboo grass, a tiny blue lake (Jiaming Lake) far away, the hiker's hat brim flapping |
| `enc_e73` | A simple stone memorial monument on a windy grassy ridge near a summit, a few wildflowers placed at its base, the hiker standing quietly with hat in hand, calm respectful mood, soft overcast light |

### 放進 `01.風格`（1:1、洋紅底，貼「主角設定」；`hiker_rain_sleep` 另外加「雨衣設定」）
| 檔名 | 內容 |
|---|---|
| `hiker_sleep` | **重畫**。The hiker (主角設定) seen from behind and slightly above, sleeping zipped up in a warm brown mummy sleeping bag laid on the orange sleeping mat, the safari hat tipped over the face, the backpack used as a pillow, trekking poles laid beside. Fully visible, small patch of ground under the mat. |
| `hiker_rain_sleep` | **重畫**。Same as hiker_sleep but under a small low green tarp shelter strung between the two trekking poles, raindrops on the tarp, the hiker in the sleeping bag under it, backpack in its dark-green rain cover. |

## 第 24 批：登山口廣場（大廳）各方向的動作（放進 `08.登山口廣場`，全部洋紅底、1:1，畫主角都要貼「主角設定」，但把 "seen from directly behind" 改成各張寫的方向）

廣場上的人會往前（面向鏡頭）、往旁邊、往後走，停下來時面向鏡頭。現在揮手、鞠躬、歡呼只有背影，跳一下、坐下沒有圖。這批補齊三個方向。
每張都**上傳參考圖**：正面的上傳 `hiker_front_walk8`，側面的上傳 `hiker_side_walk8`（人物大小、比例照它），動作再上傳同名的背影版（例如 `hiker_wave`）。

| 檔名 | 比例 | 內容 |
|---|---|---|
| `hiker_front_wave` | 1:1 | 洋紅底。The hiker (主角設定) seen **from the front**, standing and smiling, waving one hand high, trekking poles held in the other hand. Same size and proportions as hiker_front_walk8. |
| `hiker_front_bow` | 1:1 | 洋紅底。The hiker seen **from the front**, bowing politely from the waist, hat in one hand, poles in the other. |
| `hiker_front_cheer` | 1:1 | 洋紅底。The hiker seen **from the front**, jumping a little with both arms up cheering, big smile, poles raised. |
| `hiker_front_jump4` | 16:9 | 洋紅底。The hiker seen **from the front**, 4 frames in one row: crouch → small happy jump with both feet off the ground → landing → standing tall. Same size and ground line in every frame (the jump frame floats above it). |
| `hiker_front_sit` | 1:1 | 洋紅底。The hiker seen **from the front**, sitting cross-legged on the ground relaxing, backpack set down beside, holding a steaming tin mug, smiling. |
| `hiker_side_wave` | 1:1 | 洋紅底。The hiker seen **from the side facing right**, standing and waving one hand toward the right, poles in the other hand. Same size and proportions as hiker_side_walk8. |
| `hiker_side_bow` | 1:1 | 洋紅底。The hiker seen **from the side facing right**, bowing politely from the waist. |
| `hiker_side_cheer` | 1:1 | 洋紅底。The hiker seen **from the side facing right**, small jump with both arms up cheering. |
| `hiker_side_jump4` | 16:9 | 洋紅底。The hiker seen **from the side facing right**, 4 frames in one row: crouch → small jump → landing → standing. Same size and ground line. |
| `hiker_side_sit` | 1:1 | 洋紅底。The hiker seen **from the side facing right**, sitting on the ground with knees up, backpack beside, holding a steaming tin mug. |
| `hiker_back_sit` | 1:1 | 洋紅底。The hiker seen **from directly behind**, sitting cross-legged on the ground, backpack set down beside, looking at the view, holding a tin mug. |

背影的「跳一下」直接用現有的 `hiker_hop4`，不用另外畫。

## 第 25 批：彎道時身體斜一點（放進 `01.風格`，洋紅底、16:9，貼「主角設定」；雨衣版另外加「雨衣設定」）

轉彎時人從正背面轉成「斜後方」，看得到一點側臉和身體側面。往右彎用原圖，往左彎遊戲會整張鏡射，所以這張要**一整個完整的走路循環（左右腳都有）**，不能只畫一步。
上傳參考圖：`hiker_step8`（腳步節奏、人物大小）、`hiker_turn_walk8`（斜後方的角度）。

| 檔名 | 比例 | 內容 |
|---|---|---|
| `hiker_turn16` | 16:9 | 洋紅底。The hiker (主角設定) seen from **behind and about 30 degrees to the right (three-quarter rear view)**, walking forward and slightly to the right, **16-frame walking cycle in 2 rows of 8**: top row = the RIGHT foot steps forward (frame 4 both feet side by side), bottom row = the LEFT foot steps forward (frame 12 both feet side by side). Same size, same foot baseline, same body center in every frame; trekking poles silver-grey, alternating with the steps. Only a little of the face visible under the hat brim. |
| `hiker_rain_turn16` | 16:9 | 洋紅底。Exactly the same 16 poses and angle as hiker_turn16, wearing the rain outfit (yellow hooded poncho with hood up, dark-green backpack cover), hood identical in all 16 frames. |

**重畫（2026-11-24）**：第一次交的 `hiker_rain_turn16` 上排背包有雨套、下排沒有（露出水壺和網袋），走路時上下兩排輪流播，背包會一閃一閃。晴天版 `hiker_turn16` 第二次交的可以用。重畫雨衣版時上傳晴天版 `hiker_turn16`（姿勢）和 `hiker_rain_step8`（雨衣、雨套）當參考，提示詞在原本那段後面加：
```
Redraw hiker_rain_turn16. Copy the 16 poses exactly from the uploaded hiker_turn16. The backpack must wear the SAME dark-green rain cover in ALL 16 frames, both rows: the cover hides the side bottle pockets and mesh, only the orange sleeping mat shows on top. Do not draw any frame without the rain cover. Plain flat magenta background only, no shadows, boxes or color patches behind the figures.
```

**重畫（2026-11-25）**：`hiker_turn16`、`hiker_rain_turn16` 兩張的右手登山杖常常伸出自己那一格（每格 1/8 寬），遊戲照格子切圖時杖子被切斷，伸進下一格的那一截又出現在下一格左邊，轉彎走路時杖子一下斷一下多一截。兩張都要重畫：上傳現在的 `hiker_turn16`（姿勢）當參考，雨衣版再加上傳 `hiker_rain_step8`（雨衣、雨套）。提示詞在原本那段後面加：
```
Redraw this sprite sheet with the SAME 16 poses, but make every figure smaller so that it fits completely inside its own cell. The sheet is an exact grid of 8 columns x 2 rows of equal-size cells. In every frame the whole figure, including BOTH trekking poles from the grip to the tip, must stay inside its own cell with a clear empty magenta gap of at least 8% of the cell width on the left and on the right. No pole, foot, hat brim or backpack may touch or cross the cell border, and nothing from one frame may reach into the next cell. Keep the same foot baseline and the same body center in every frame. Plain flat magenta background only, no grid lines, shadows or boxes.
```
交圖後我會把 16 格的切法畫成對照圖（紅框＝遊戲切的範圍），確認每一格的杖子都完整、旁邊沒有別格伸過來的杖子。

## 第 26 批：出發前的小山載入畫面（放進 `02.素材`，2:1，不用洋紅底，米色紙底）

所有山共用一張（主人 2026-12-09 決定，不再每座山各畫一張）：左半只有墨線、右半上好色，兩半構圖一模一樣；遊戲把兩半疊起來，顏色從山腳像水位一樣往上漲。
這張讀不到時才用程式照那座山的真實輪廓畫。

| 檔名 | 比例 |
|---|---|
| `load_default` | 2:1 |

## 第 27 批：地圖「我的位置」按鈕（放進 `06.介面`，1:1、洋紅底）

地圖左下角一顆圓形木牌，點了地圖滑到正在爬（或上次爬）的山。現在是程式畫的木頭圓牌＋墨線準星，這張到了自動換上（跟 `icon_map`、`icon_bag` 那組小圓圖示同一個畫法）。
提示詞：先貼「共通規則」，再貼表格裡的英文，最後加「去背規則」那句。

| 檔名 | 比例 | 內容 |
|---|---|---|
| `icon_locate` | 1:1 | 洋紅底。A small round wooden badge icon in the same style as the other round game icons (icon_map, icon_bag, icon_settings): a thick disc of warm honey-brown wood with visible wood grain and a slightly darker carved rim, delicate thin dark-brown ink outline, soft cel shading lit from the upper right. In the center, a hand-inked locate symbol: a cream-white circle drawn in dark-brown ink with four short crosshair ticks pointing up, down, left and right, and a small red-orange dot in the very middle, like a compass sight on an old trail map. Flat front view, simple and readable at 50 pixels, no text, no letters, no arrow, no map pin. |
| `icon_friend` | 1:1 | 洋紅底。登山畫面下排「好友」按鈕（.i-friend）。A small game UI icon in exactly the same style as the uploaded icon set (hand-drawn ink outline, soft cel shading, warm colors, same size, line weight and framing): two cheerful hiker heads side by side, each wearing a tan bucket hat, one slightly in front of the other, with a tiny red heart between them. Simple, readable at 40 px. Plain flat magenta (#FF00FF) background only, no shadows, boxes or color patches behind the icon, no text. |

## 第 28 批：山腰步道兩種（泥土小徑、碎石路＋石壁；放進 `02.素材`）

一邊約 45 度陡降、看得到山谷遠山，另一邊約 40 度陡升。路面貼圖整張是路面、不用洋紅底；其他三張洋紅底，左右要能無縫接續。（已完成）

| 檔名 | 比例 | 底 |
|---|---|---|
| `ground_dirt_leaf` | 1:1 | 整張路面 |
| `ground_gravel` | 1:1 | 整張路面 |
| `grass_tall_slope` | 16:9 | 洋紅 |
| `canopy_branch` | 16:9 | 洋紅 |
| `rock_wall_slope` | 16:9 | 洋紅 |

## 第 29 批：裝備小圖與山幣（放進 `06.介面`，全部 1:1、洋紅底）

裝備欄（試作，網址加 `?gear=1` 才看得到）每一格和每一件裝備的小圖，加一枚山幣。現在是程式畫的圓牌寫著「帽／燈／包／雨／杖／爪」，圖到了自動換上。畫法跟背包裡的寶物小圖同一套：單一物件置中、四周留一點空、手繪墨線＋柔和賽璐璐上色、不要文字。
提示詞：先貼「共通規則」，再貼表格裡的英文，最後加「去背規則」那句。登山杖一律**銀灰或深灰色，不要粉紫色**（見美術風格統一清單）。

| 檔名 | 比例 | 內容 |
|---|---|---|
| `gear_hat_old` | 1:1 | 洋紅底。A well-worn soft canvas bucket hat in faded khaki, slightly floppy brim, a small stitched patch on the side. |
| `gear_hat_wool` | 1:1 | 洋紅底。A chunky knitted wool beanie in warm rust orange with a cream folded cuff and a small pom-pom on top. |
| `gear_hat_wind` | 1:1 | 洋紅底。A padded windproof mountaineering cap in deep teal with soft fleece ear flaps and a short brim. |
| `gear_lamp_old` | 1:1 | 洋紅底。An old-fashioned hiking headlamp with a faded olive elastic strap and a small scratched round lamp, a little dim warm glow. |
| `gear_lamp_led` | 1:1 | 洋紅底。A compact modern LED headlamp with a bright orange elastic strap and a clean white lens, a soft warm glow. |
| `gear_lamp_pro` | 1:1 | 洋紅底。A high-power hiking headlamp with a wide black-and-yellow strap, a large lens and a small battery pack at the back, a strong warm glow. |
| `gear_pack_old` | 1:1 | 洋紅底。A well-worn canvas hiking backpack in faded brown with leather straps, a rolled mat on top and a tin cup hanging at the side. |
| `gear_pack_light` | 1:1 | 洋紅底。A slim lightweight hiking backpack in fresh leaf green with thin straps and a mesh side pocket holding a water bottle. |
| `gear_pack_frame` | 1:1 | 洋紅底。A tall trekking backpack in deep forest green with a visible curved mesh ventilated back frame, padded hip belt and neatly strapped pockets. |
| `gear_rain_light` | 1:1 | 洋紅底。A folded lightweight bright yellow hooded rain poncho, neatly folded with the hood on top, a few raindrops on it. |
| `gear_rain_pro` | 1:1 | 洋紅底。A neatly folded breathable hooded rain jacket in sky blue with sealed zippers and a small chest vent, a few raindrops beading on it. |
| `gear_pole_old` | 1:1 | 洋紅底。A pair of old wooden-handled trekking poles with silver-grey shafts, worn cork grips and frayed wrist straps, crossed. |
| `gear_pole_alu` | 1:1 | 洋紅底。A pair of silver aluminium trekking poles with black foam grips and red twist locks, crossed. |
| `gear_pole_carbon` | 1:1 | 洋紅底。A pair of sleek dark charcoal carbon-fibre trekking poles with cork grips and small gold lever locks, crossed. |
| `gear_crampons` | 1:1 | 洋紅底。A pair of steel hiking crampons with orange straps and short spikes, placed side by side, a little snow on the spikes. |
| `icon_coin` | 1:1 | 洋紅底。A single round game coin of warm honey-coloured wood with a gold rim, a tiny mountain peak and a leaf engraved in the centre. |
| `gear_tent` | 1:1 | 洋紅底。A small two-person dome hiking tent in warm orange with a cream rain fly, door flap tied open, tiny guy lines and pegs. |
| `gear_stove` | 1:1 | 洋紅底。A compact camping gas stove with a small dented aluminium pot on top, a tiny blue flame and a wisp of steam. |

之後才畫（等裝備清單確定不再改）：帽子、背包、登山杖穿在身上的疊圖（步道 24 張、裝備欄正面 6 張）。

## 第 30 批：裝備欄中間的登山客（換裝備會跟著換樣子；只在裝備欄，登山畫面的人不變）

**不是一張一張獨立畫**：要在同一個 Gemini 對話裡，先畫底圖，再叫它「其他都不要動，只換帽子／背包／登山杖」，這樣每張跟底圖只差那一件、位置完全對得上（Gemini 要選 Hydrogen 模式，「自動」模式會拒絕）。7 張原圖放 `art/raw/_src_gearme/`（doll_base、doll_hat_wool、doll_hat_wind、doll_pack_light、doll_pack_frame、doll_pole_alu、doll_pole_carbon，3:4、洋紅底），跑 `node art/gearme.js` 切成下面 10 張圖層（輸出到 `06.介面`），再照常跑 `art/process.ps1`。

底圖提示詞：`Generate one portrait 3:4 image. Game character illustration: a cartoon hiker seen from directly behind, standing still and upright, full body from hat to boots, centered, holding two silver-grey trekking poles planted beside the feet; ` + 主角設定的穿著 + 畫風 + 去背規則。
換裝提示詞：`Now edit the ORIGINAL base hiker image again (the first image in this chat). Keep everything exactly identical: same pose, same position and size in the frame, … Change ONLY the hat／backpack／two trekking poles: ` + 那一款的描述（跟第 29 批小圖同一段）。

| 檔名（圖層，程式切出來的） | 內容 |
|---|---|
| `gearme_rest` | 底圖挖掉帽子、背包、登山杖三塊 |
| `gearme_hat_old` `gearme_hat_wool` `gearme_hat_wind` | 帽子那一塊：原本的寬邊帽／毛帽／防風保暖帽 |
| `gearme_pack_old` `gearme_pack_light` `gearme_pack_frame` | 背包那一塊：原本的背包／輕量背包／透氣背架背包 |
| `gearme_pole_old` `gearme_pole_alu` `gearme_pole_carbon` | 登山杖那一塊：原本的／鋁合金／碳纖維 |

## 第 29 批：登山畫面底部「每日」按鈕（放進 `06.介面`，1:1、洋紅底）

2026-12-08 登山畫面底部選單加了「每日」。主人說程式畫的圖示跟其他按鈕風格不符；這張到了自動換上，還沒到之前先用 `badge_quest`（任務獎章）代替。
做法：一張一個對話，附上 `icon_bag` 原圖，貼下面這句英文。

| 檔名 | 比例 | 內容 |
|---|---|---|
| `icon_daily` | 1:1 | 洋紅底。附 icon_bag 原圖。Keep the exact same round copper badge, lighting, ink outline and painting style as the attached icon. Replace only the backpack with a small paper daily checklist pinned to a wooden clipboard, three short lines with a green check mark on the top one, and a tiny mountain doodle in the corner. Solid magenta (#FF00FF) background outside the badge. |

## 第 30 批：第二輪改善（2026-12-08 主人同意；繪圖包已完成）

一張一個對話，附圖照繪圖包寫的。檔名在這裡登記，art/process.ps1 才認得。

| 檔名 | 放哪裡 | 內容 |
|---|---|---|
| `hk_stairs_1` `hk_stairs_2` `hk_stairs_3` `hk_stairs_4` `hk_stairs_5` | `_src_stairs10`（由 `node art/stairs10.js` 十張拼成 `hiker_stairs10`，放 `01.風格`） | 爬階梯左腳上一階五個姿勢：腳往前伸 → 踩上上一階 → 身體前傾 → 撐到一半 → 快撐直。只畫登山客，洋紅底 |
| `hk_stairs_6` `hk_stairs_7` `hk_stairs_8` `hk_stairs_9` `hk_stairs_10` | `_src_stairs10`（同上） | 第 1～5 張的右腳版，一張對一張（主人 2026-12-08 決定請 Gemini 畫右腳，不用左右翻轉）。十張要先對齊成一樣大（同一個畫布、頭頂和中心線一致）再放進來 |
| `bush_taro` `tree_cyathea` | `02.素材` | 郊山：姑婆芋、筆筒樹 |
| `grass_mound` `rock_sulfur` | `02.素材` | 火山草原：草丘、硫磺黃色岩石 |
| `log_moss` `stump_moss` | `02.素材` | 霧林：長苔的倒木、樹樁 |
| `tree_juniper` `tree_snag` | `02.素材` | 高山：玉山圓柏、白木林 |
| `rope_post` `chain_post` `rope_bar` | `02.素材` | 拉繩、鐵鍊路段的木樁和繩子（rope_bar 可做可不做） |

**重畫（2026-12-09 主人決定）**：`hk_stairs_1`～`4`、`hk_stairs_6`～`9` 抬起的腳踩在屁股外側、腳尖朝外，爬階梯看起來外八。八張各自附原圖重畫：腳收到屁股正下方、兩腳平行、腳尖朝前，其他不變（第 5、10 張不用）。提示詞和附圖在主資料夾 `_給Gemini畫圖/2_爬階梯外八重畫`。2026-12-16 八張畫好、已換進 `hiker_stairs10`（新圖高 3004，先縮成跟舊圖一樣的 1344×3000 再拼）。

## 第 31 批：新的地形跨越（2026-12-08 主人同意九種分三批做；放進 `02.素材`，一張一個對話）

查證和主人的決定：只放在真實路線查得到的路段；倒木橫路放寬成「這種森林真的常見就可以放」；石瀑做成一塊一塊踩上去的溫和版；太平山吊橋照完整的見晴懷古步道放。

| 檔名 | 比例 | 用在哪 |
|---|---|---|
| `ground_rail` | 1:1 | 舊鐵道枕木路（太平山見晴懷古步道）：俯視的枕木鐵軌路面，鐵軌由下往上 |
| `rail_axle` `rail_broken` | 1:1／16:9，洋紅底 | 舊鐵道枕木路路邊：台車輪軸、岔出去的舊軌道 |
| `ridge_rock` | 1:1，洋紅底 | 稜線步道：稜線上的岩石 |
| `ground_bridge` `bridge_trestle` | 1:1／16:9（支架洋紅底） | 棧橋（玉山主峰前段）：橋面、橋下支架。`bridge_trestle` 2026-12-09 重畫成正對著看的一片橋下支架（繪圖包已完成），還沒放進遊戲：支架要畫在橋面底下，現在路旁的東西都畫在地面上面，放了會蓋住橋面 |
| `ground_stream` `stream_bridge` `stream_rocks` | 16:9／16:9 洋紅底／1:1 洋紅底 | 小溪和小木橋（抹茶山通天橋）：溪水、小木橋、溪邊石頭。`stream_bridge` 2026-12-09 重畫成正對著看的橋頭（左右兩根柱子＋底下橫木，中間空的），放在小木橋兩頭；橋面用 `ground_bridge` |
| `log_cross` `log_cross2` | 16:9，洋紅底 | 倒木橫路（霧林）：橫在路上的倒木兩款 |
| `ground_boulder` `boulder_a` `boulder_b` `boulder_c` | 1:1／洋紅底 | 石瀑（玉山前峰、雪山主峰黑森林）：石堆路面、大石塊三款 |
| `ground_susp` `susp_tower` | 1:1／9:16 洋紅底 | 吊橋（太平山）：橋面、橋頭柱 |

## 第 32 批：百岳第三階段（南橫三星、武陵四秀、畢祿羊頭、郡大西巒）登頂插圖＋集印章

共通規則、主角設定、去背規則照最前面。檔名已定，直接照抄。一張一個對話。還沒畫之前，遊戲用登山畫面當登頂紀念照、集印帳用山群主峰的章（沒有就用程式畫的），不會擋住。

### 放進 `07.奇遇`：登頂插圖（16:9，不用去背，抵達山頂時顯示）

| 檔名 | 場景 |
|---|---|
| `summit_kuhanuo` | Kuhanuoxin Mountain summit, a small survey marker in dwarf bamboo, steep forested ridges dropping away, the huge Guanshan peak towering to the south |
| `summit_taguan` | Taguan Mountain summit, big grey boulders on a narrow rocky top, the South Cross-Island Highway winding like a thin thread far below |
| `summit_guanshanling` | Guanshanling Mountain summit, a gentle dwarf-bamboo top with a survey marker, Xiangyang Mountain and green ridges in the distance |
| `summit_taoshan` | Taoshan summit above Wuling Farm, a small wooden mountain hut just below the top, the long Holy Ridge and Xueshan across the valley |
| `summit_chiyou` | Chiyou Mountain summit in dwarf bamboo, facing the striking folded rock layers of Pintian Mountain nearby |
| `summit_kalaye` | Kalaye Mountain summit at the far end of a long bamboo ridge, looking back at Taoshan, soft rolling forested mountains |
| `summit_pintian` | Pintian Mountain summit, dramatic wavy folded rock strata like layered pastry, a steep cliff edge, the Holy Ridge peaks around |
| `summit_bilu` | Bilu Mountain summit framed by tall old Taiwan hemlock trees, Hehuan and Qilai mountains on the horizon |
| `summit_yangtou` | Yangtou Mountain summit, a simple survey marker on a forested ridge top, layers of Central Mountain Range ridges fading into blue |
| `summit_junda` | Junda Mountain summit, a grassy open top facing the whole Yushan range lined up across the valley above a sea of clouds |
| `summit_xiluan` | Xiluan Mountain summit in dwarf bamboo, Yushan and Xiuguluan mountains far away, giant red cypress forest on the slopes below |

### 放進 `09.集印帳`

| 檔名 | 比例 | 內容 |
|---|---|---|
| `stamp_kuhanuo` `stamp_taguan` `stamp_guanshanling` `stamp_taoshan` `stamp_chiyou` `stamp_kalaye` `stamp_pintian` `stamp_bilu` `stamp_yangtou` `stamp_junda` `stamp_xiluan` | 1:1 | 洋紅底，一張一個章。Round red-ink rubber stamp impression in the same style as the existing mountain stamps, showing that peak's summit view (boulders / mountain hut / folded rock layers / tall hemlocks / Yushan range across clouds), slightly uneven ink, **no text**. |


## 第 33 批：百岳第三階段第 5～25 批（北大武到南三段，75 座）登頂插圖＋集印章

共通規則、主角設定、去背規則照最前面。檔名已定，直接照抄。一張一個對話。還沒畫之前，遊戲用登山畫面當登頂紀念照、集印帳用山群主峰的章（沒有就用程式畫的），不會擋住。

### 放進 `07.奇遇`：登頂插圖（16:9，不用去背，抵達山頂時顯示）

| 檔名 | 場景 |
|---|---|
| `summit_dawu` | Beidawu Mountain summit, a small shrine and survey marker, old cypress forest below, the southern tip of Taiwan and the sea far away |
| `summit_nanhua` | Nanhua Mountain summit, wide golden grassland under blue sky, the Tianchi lodge tiny below |
| `summit_qilai_s` | Qilai South Peak summit, dwarf bamboo slopes, dark Qilai main peak and Nenggao mountain in the distance |
| `summit_zhijia` | Zhijiayang Mountain summit, steep forest ridge below, the long Xueshan west ridge across the valley |
| `summit_daba` | Dabajian Mountain, the famous barrel-shaped rock tower rising above a grassy saddle, clouds below |
| `summit_xiaoba` | Xiaobajian Mountain summit, sharp rocky top with chains, the barrel-shaped Dabajian right next to it |
| `summit_yize` | Yize Mountain summit, gentle bamboo top, Dabajian rock tower on the horizon |
| `summit_jiali` | Jiali Mountain summit, quiet forest-edge top, layers of ridges toward Dabajian |
| `summit_qilai_m` | Qilai Main Peak summit, dark jagged ridge, swirling afternoon fog, a lone hut on the ridge below |
| `summit_qilai_n` | Qilai North Peak summit, steep scree top, the dark Qilai ridge and cloud sea below |
| `summit_xiugu` | Xiuguluan Mountain summit at dawn, the whole Central Range in rows, Yushan glowing gold to the west |
| `summit_dashuiku` | Dashuiku Mountain summit, golden grassland, Xiuguluan towering nearby |
| `summit_batong` | Batongguan Mountain summit, the old Batongguan trail grassland below, Yushan to the west |
| `summit_pingfeng` | Pingfeng Mountain summit, steep ridge, the dark cliffs of Qilai North Peak across the valley |
| `summit_baigu` | Baigu Mountain summit, a first-order survey marker stone, fir forest and a calm pond below |
| `summit_liushun` | Liushun Mountain summit, quiet bamboo grassland, the Qicai lake shining below |
| `summit_dajian` | Dajian Mountain summit, cloud pouring over the ridge, the Xueshan cirque visible to the north |
| `summit_jiayang` | Jiayang Mountain summit, bamboo ridge line, Dajian and Jian mountains nearby |
| `summit_jianshan` | Jian Mountain summit, rocky sword-like ridge, Jiayang Mountain behind |
| `summit_daxue` | Daxue Mountain summit, endless sea of dwarf bamboo, the Xueshan west ridge stretching east |
| `summit_zhongxue` | Zhongxue Mountain summit, a small top in dense forest, misty valleys around |
| `summit_touying` | Touying Mountain summit, bamboo sea on all sides, Xueshan main peak far ahead |
| `summit_huoshi` | Huoshi Mountain summit, rocky top, Xueshan main peak and cirque very close |
| `summit_nenggao` | Nenggao Mountain summit, grassy ridge, the stone monument on the pass below, sea of clouds east |
| `summit_nenggao_s` | Nenggao South Peak summit, steep scree top, long grassy ridge going south |
| `summit_guangtou` | Guangtou Mountain summit, a round bald grassy top like a shaved head |
| `summit_baishi` | Baishi Mountain summit, the Baishi pond below with sambar deer drinking |
| `summit_andong` | Andongjun Mountain summit, first-order survey marker, ponds and ridges behind |
| `summit_yushan_south` | Yushan South Peak summit, saw-tooth rocky ridge with chains, Yushan main peak beside it |
| `summit_dongxiaonan` | Dongxiaonan Mountain summit, looking back at Yushan main peak and South Peak side by side |
| `summit_nanyu` | Nanyu Mountain summit, long quiet southern ridge, Yushan far to the north |
| `summit_lushan` | Lu Mountain summit, quiet forested top on the southeast edge of the Yushan range |
| `summit_yunfeng` | Yunfeng summit, highest point of the southern ridge, cloud sea below |
| `summit_nanshuang` | Nanshuang Mountain summit, twin grassy tops, Jiaming lake region behind |
| `summit_lulu` | Lulu Mountain summit, grassy valley with sambar deer, long ridge both ways |
| `summit_tafen` | Tafen Mountain summit, a small alpine pond below with deer tracks |
| `summit_dafen` | Dafenjian Mountain, a pointed hat-shaped peak top, ridges falling away |
| `summit_guan` | Guanshan summit, steep scree slopes, the whole southern ridge stretching away |
| `summit_xiaoguan` | Xiaoguan Mountain summit, short forest trail top, the Taiwan Strait far to the west |
| `summit_hainuo` | Hainuonan Mountain summit, bamboo ridge, Guanshan to the north |
| `summit_beinan` | Beinan Main Mountain summit, first-order survey marker, hemlock forest below |
| `summit_zhuoshe` | Zhuoshe Mountain summit, quiet old forest, nobody else around |
| `summit_ganzhuo` | Ganzhuowan Mountain summit, bamboo ridge, misty Ganzhuowan massif |
| `summit_mushan` | Mu Mountain summit, the Mushan pond below covered in deer tracks |
| `summit_huoshan` | Huo Mountain summit, eastern end of the Ganzhuowan massif, layered ridges |
| `summit_nanhu` | Nanhu Mountain summit, the huge glacial cirque below with a small lodge in it |
| `summit_shenma` | Shenmazhen Mountain summit, wide grassland, Nanhu cirque ahead |
| `summit_nanhu_n` | Nanhu North Mountain summit, rocky ridge, Nanhu main peak nearby |
| `summit_nanhu_e` | Nanhu East Peak summit, the Pacific Ocean visible far to the east |
| `summit_nanhu_s` | Nanhu South Peak summit, scree slope below Nanhu main peak |
| `summit_baba` | Baba Mountain summit, rocky top, Zhongyangjian peak sharp to the south |
| `summit_zhongjian` | Zhongyangjian Mountain, a sharp pointed summit reached by rope, Nanhu mountain like a castle far away |
| `summit_mabi` | Mabishan summit, quiet eastern ridge, Nanhu East Peak behind |
| `summit_xinkang` | Xinkang Mountain summit, the Pacific Ocean shining beyond the mountains |
| `summit_bulake` | Bulakesang Mountain summit, deep primeval forest on all sides |
| `summit_wuming` | Wuming Mountain summit, slippery scree top, Nanhu and Zhongyangjian far north |
| `summit_shuan` | Shuan Mountain summit, Xueshan and Nanhu both visible |
| `summit_lingming` | Lingming Mountain summit, short steep top above a long forest road |
| `summit_ganshu` | Ganshu Peak summit, narrow knife-edge ridge behind |
| `summit_xueshan_n` | Xueshan North Peak summit, the Holy Ridge stretching north to the barrel-shaped Dabajian |
| `summit_taroko` | Taroko Mountain summit, deep cloud sea, rusty old wire along the ridge |
| `summit_pan` | Panshi Mountain summit, Qilai North Peak dark behind, clouds below |
| `summit_liwu` | Liwu Main Mountain summit, the Liwu river gorge far below |
| `summit_patuolu` | Patuolu Mountain summit, eastern end of the Qilai east ridge, Pacific haze |
| `summit_mabo` | Mabolasi Mountain summit, wide top, a long ridge of peaks marching east into clouds |
| `summit_penju` | Penju Mountain summit, quiet northern ridge, Mabolasi behind |
| `summit_malijia` | Malijianan Mountain summit, long ridge, a tiny hut on the east peak below |
| `summit_maxi` | Maxi Mountain summit, eastern part of the traverse, layered blue ridges |
| `summit_kaxi` | Kaxipanan Mountain summit, easternmost peak of the traverse, Hualien valley haze |
| `summit_dongjun` | Dongjun Mountain summit, first-order survey marker, deep mossy forest below |
| `summit_wushuang` | Wushuang Mountain summit, bamboo slope, Junda river valley far below |
| `summit_dongluan` | Dongluan Mountain summit, ridge running north, cloud sea |
| `summit_yixi` | Yixiqingmazhi Mountain summit, a summit sign crowded with six characters (no readable text), hikers laughing |
| `summit_neiling` | Neilinger Mountain summit, quiet ridge camp below |
| `summit_danda` | Danda Mountain summit, the last stretch of the long southern ridge, sunrise glow |

### 放進 `09.集印帳`

| 檔名 | 比例 | 內容 |
|---|---|---|
| `stamp_dawu` `stamp_nanhua` `stamp_qilai_s` `stamp_zhijia` `stamp_daba` `stamp_xiaoba` `stamp_yize` `stamp_jiali` `stamp_qilai_m` `stamp_qilai_n` `stamp_xiugu` `stamp_dashuiku` `stamp_batong` `stamp_pingfeng` `stamp_baigu` `stamp_liushun` `stamp_dajian` `stamp_jiayang` `stamp_jianshan` `stamp_daxue` `stamp_zhongxue` `stamp_touying` `stamp_huoshi` `stamp_nenggao` `stamp_nenggao_s` `stamp_guangtou` `stamp_baishi` `stamp_andong` `stamp_yushan_south` `stamp_dongxiaonan` `stamp_nanyu` `stamp_lushan` `stamp_yunfeng` `stamp_nanshuang` `stamp_lulu` `stamp_tafen` `stamp_dafen` `stamp_guan` `stamp_xiaoguan` `stamp_hainuo` `stamp_beinan` `stamp_zhuoshe` `stamp_ganzhuo` `stamp_mushan` `stamp_huoshan` `stamp_nanhu` `stamp_shenma` `stamp_nanhu_n` `stamp_nanhu_e` `stamp_nanhu_s` `stamp_baba` `stamp_zhongjian` `stamp_mabi` `stamp_xinkang` `stamp_bulake` `stamp_wuming` `stamp_shuan` `stamp_lingming` `stamp_ganshu` `stamp_xueshan_n` `stamp_taroko` `stamp_pan` `stamp_liwu` `stamp_patuolu` `stamp_mabo` `stamp_penju` `stamp_malijia` `stamp_maxi` `stamp_kaxi` `stamp_dongjun` `stamp_wushuang` `stamp_dongluan` `stamp_yixi` `stamp_neiling` `stamp_danda` | 1:1 | 洋紅底，一張一個章。Round red-ink rubber stamp impression in the same style as the existing mountain stamps, showing that peak's summit view (use the summit scene above), slightly uneven ink, **no text**. |

## 第 34 批：紅衣小女孩、樹枝、小營火、圖鑑小圖（2026-12-16 主人核准）

一張圖開一個新對話；先貼「共通規則」，再貼表格裡那一句，洋紅底的最後加「去背規則」那句。圖沒到之前遊戲用程式畫的代替。

**紅衣小女孩設定**（畫她的每一張都先貼這段）：
```
The same little girl in every image: a shy, gentle 6-year-old girl lost in the misty mountains, wearing a bright red hooded raincoat that reaches her knees, small black rain boots, short black hair peeking out of the hood. Soft, warm and cute, not scary at all, healing mood.
```

### 放進 `05.寵物`

| 檔名 | 比例 | 內容 |
|---|---|---|
| `pet_redgirl_step8` | 16:9 | 洋紅底。The girl seen from directly behind, 1 row × 8 frames of small walking steps, same size and same head height in every frame. |
| `pet_redgirl_walk` | 16:9 | 洋紅底。Same girl from behind, 1 row × 4 frames walking (used on the world map, smaller). |
| `pet_redgirl_sit` | 1:1 | 洋紅底。The girl seen from behind, sitting on the ground hugging her knees, looking at the view. |
| `redgirl_back` | 9:16 | 洋紅底。The girl standing still seen from directly behind, small and lonely, looking down the misty trail (used far ahead on the trail before she joins you). |
| `pet_redgirl_face` | 1:1 | 洋紅底。Front view head-and-shoulders portrait of the girl, hood up, a small shy smile, rosy cheeks. |

不用畫雨天版：她本來就穿雨衣。

### 放進 `02.素材`（路上的小東西，全部 1:1、洋紅底）

| 檔名 | 內容 |
|---|---|
| `item_twig` | A single dry fallen tree branch with two small forks and a few bark details, lying flat. |
| `item_cedar` | A single fragrant red cypress (Taiwan hinoki) twig, reddish-brown bark, a little sprig of flat scale-like green leaves, a faint golden glow. |
| `item_ribbon` | A small red silk ribbon tied in a bow on a wooden bench slat, the two ends gently fluttering. |
| `item_campfire` | A tiny campfire of three crossed sticks inside a ring of small grey stones, small warm orange flames and a wisp of smoke. |

### 放進 `06.介面`：圖鑑小圖（全部 1:1、洋紅底；單一隻／一株置中，不要文字）

動物
| 檔名 | 內容 |
|---|---|
| `zk_macaque` | A Formosan rock macaque sitting on a mossy rock. |
| `zk_muntjac` | A small Reeves's muntjac deer standing in the grass, looking back. |
| `zk_squirrel` | A Pallas's squirrel with a reddish belly on a short branch. |
| `zk_bluemagpie` | A Taiwan blue magpie with its long blue-and-white tail and red beak, perched. |
| `zk_barbet` | A Taiwan barbet (green body, colourful yellow-blue-red head) on a branch. |
| `zk_whitebrow` | A white-whiskered laughingthrush (golden-winged, white eyebrow) standing on a rock. |
| `zk_rosefinch` | A vinaceous rosefinch male, wine-red, on a bamboo stem. |
| `zk_mikado` | A Mikado pheasant male, deep blue-black with a long barred tail, walking. |
| `zk_swinhoe` | A Swinhoe's pheasant male, blue body, white crest and white tail, walking. |
| `zk_sambar` | A Formosan sambar deer with antlers standing in alpine grass. |
| `zk_marten` | A yellow-throated marten, dark head and bright yellow throat, on a log. |
| `zk_flyingsquirrel` | A white-faced flying squirrel gliding, big round eyes. |

植物
| 檔名 | 內容 |
|---|---|
| `zk_pine` | A small Taiwan red pine branch with long paired needles and a cone. |
| `zk_juniper` | A twisted Yushan juniper shrub, silver-grey trunk and dense blue-green leaves. |
| `zk_fir` | A small Taiwan fir tree, dark green tiers, a few upright purple cones. |
| `zk_cypress` | A huge old red cypress (Taiwan red cedar) trunk with reddish bark, seen small. |
| `zk_bamboo` | A clump of Yushan dwarf bamboo grass. |
| `zk_silvergrass` | A clump of Taiwan silver grass with feathery silver plumes. |
| `zk_treefern` | A tall tree fern with a slender trunk and a crown of lacy fronds. |
| `zk_rhodo` | A sprig of Yushan rhododendron, pink-white flowers and leathery leaves. |
| `zk_lily` | A single Formosa lily, long white trumpet flower. |
| `zk_sakura` | A branch of Taiwan mountain cherry with deep pink bell-shaped blossoms. |
| `zk_maple` | A branch of Taiwan red maple with bright red autumn leaves. |
| `zk_edelweiss` | A small clump of Yushan edelweiss, woolly silver-white star flowers. |

昆蟲
| 檔名 | 內容 |
|---|---|
| `zk_leafbutterfly` | An orange oakleaf butterfly, wings half open showing blue and orange. |
| `zk_cicada` | A cicada clinging to a tree bark. |
| `zk_dragonfly` | A red dragonfly resting on a grass tip. |
| `zk_firefly` | A firefly with a soft glowing yellow-green tail. |
| `zk_beetle` | A Japanese rhinoceros beetle with its big horn, glossy brown. |
| `zk_swallowtail` | A Taiwan broad-tailed swallowtail, black wings with wide white-and-red tails. |
| `zk_longarm` | A Formosan long-armed scarab beetle, glossy green with very long front legs. |

步道類型、地標不用另外畫：圖鑑用遊戲裡已經有的路面和山屋圖。

## 第 35 批：重畫長椅紅緞帶、圖鑑紅檜（2026-12-17 主人決定）

第 34 批的兩張要重畫，檔名不變，畫好蓋掉舊的。一張一個新對話；先貼「共通規則」，再貼表格那一句，最後加「去背規則」那句。圖到之前遊戲照舊：緞帶用程式畫的，紅檜用現在這張。

| 檔名 | 放進 | 比例 | 內容 |
|---|---|---|---|
| `item_ribbon` | `04.背包` | 1:1 | 洋紅底。Only one small bright red silk ribbon tied in a neat bow, the two tails gently fluttering, nothing else (no bench, no wood). |
| `zk_cypress` | `12.圖鑑` | 1:1 | 洋紅底。A giant ancient Taiwan red cypress (Chamaecyparis formosensis), a conifer: very thick old trunk with reddish-brown bark in long vertical strips, tall narrow crown of flat scale-like evergreen sprays, shown small so the whole tree fits. Not a broadleaf tree. |

上次的問題：緞帶畫成整張長椅綁緞帶（遊戲自己有長椅，只要蝴蝶結）；紅檜畫成一般闊葉大樹。

## 第 36 批：山友重畫、小營火（2026-12-17 主人決定）

規則網站「管理者須知 › 美術圖要重畫」有這兩樣現在的樣子。

### 山友（廣場和一起爬的登山客）
- 現在：廣場上和一起爬時的其他登山客，都是主角那套圖換三種顏色。
- 要重畫成山友自己的樣子。造型等主人定，提示詞定了再補上。
- 要的動作和主角一樣（一張一個對話）：正面走路 8 格（對照 `hiker_front_walk8`）、揮手、鞠躬、歡呼、坐下、跳 4 格（對照 `hiker_front_wave` `hiker_front_bow` `hiker_front_cheer` `hiker_front_sit` `hiker_front_jump4`）；背面走路 8 格（對照 `hiker_walk8`，一起爬時在步道上）。
- **之後**：這一版山友定版後，再新增一個女角色（同一套動作）。

### 小營火
- 要重畫。第 34 批的 `item_campfire` 還沒交，現在遊戲用程式畫的代替（休息時生火，畫在坐著的登山客旁邊）。
- 先畫第 34 批那張；要不要另外畫「坐在營火旁」的登山客，等主人看過新營火再決定。

## 第 37 批：步道兩旁的樹（2026-12-22 主人決定，主控用 Gemini 出圖）

林相照海拔分帶（js/trail.js FT_BAND）缺的 7 種樹。提示詞在 `_給Gemini畫圖/7_步道兩旁的樹/提示詞.txt`。洋紅底、9:16、整棵樹從根到樹頂；遊戲只在用得到的山才下載（js/artgroups.js FOREST）。

| 檔名 | 放哪 | 內容 |
|---|---|---|
| `tree_hemlock` | `02.素材` | 鐵杉：平頂像傘、橫向分層的枝條（2500～3100 公尺的主角） |
| `tree_redpine` | `02.素材` | 台灣二葉松：樹幹微彎、下半光禿、一團團長針葉（霧林向陽一小片、鐵杉林的配角） |
| `tree_cedar` | `02.素材` | 柳杉：筆直紅褐樹幹、窄高圓錐樹冠（中海拔造林） |
| `tree_acacia` | `02.素材` | 相思樹：低處分叉、傘形稀疏樹冠（500 公尺以下的主角之一） |
| `tree_bamboo` | `02.素材` | 竹叢：十來根有竹節的竹竿、上半羽毛般的葉子（1500 公尺以下一叢一叢） |
| `tree_fir` | `02.素材` | 冷杉：尖塔形、灰綠針葉（3100～3500 公尺的主角） |
| `tree_maple` | `02.素材` | 楓香紅葉：只在遊戲的秋天、中低海拔零星幾叢 |

- 去背：葉子細的這 7 張用「葉子色」假設洗洋紅（art/despill.js LEAF_ART），竹叢整張沒有紅褐色，最後再把偏紅的點拉回黃綠（NO_RED_ART）。
- 冬天積雪沒有各自的圖：針葉樹（柳杉、二葉松、鐵杉、冷杉）在地上積雪時都換成 `tree_pine_snow`。

## 第 38 批：按鈕和下方功能列（2026-12-22 主人選定 A 蜜色木頭）

設計稿 `_給Gemini畫圖/10_按鈕設計/設計_A.png`，提示詞在同資料夾 `提示詞_零件.md`。洋紅底、沒有字。平常和按下去（`_dn`）兩張外框要對得上（差不到 1%）。

| 檔名 | 內容 |
|---|---|
| `btn_wood` / `btn_wood_dn` | 木頭按鈕（一般），平常／按下去 |
| `btn_go` / `btn_go_dn` | 綠色按鈕（重要的），平常／按下去 |
| `btn_red` / `btn_red_dn` | 磚紅色按鈕（刪除、取消），平常／按下去 |
| `btn_round` / `btn_round_dn` | 圓形按鈕（登頂俯瞰的拍照），平常／按下去 |
| `nav_bar` | 下方功能列的長木板 |
| `nav_map` `nav_daily` `nav_bag` `nav_album` `nav_friend` `nav_settings` | 功能列六個圖示，帶圓形凹槽 |
| `nav_camera` | 相機，沒有底盤（放在登頂俯瞰的圓形按鈕裡） |

## 第 38 批：路旁花草、積雪的樹、昆欄樹、認山遠景（2026-12-22 主人看過總覽同意「可，照你建議」）

主控用 Gemini 出圖。花草的海拔、開花月份、出處見 `docs/路旁花草.md`；種法在 js/trail.js flBuild（表在 js/data.js SX.FLORA）。

| 檔名 | 放哪 | 內容 |
|---|---|---|
| `plant_shellginger` | `02.素材` | 月桃（開花）：1200 公尺以下，4～6 月 |
| `plant_birdnest` | `02.素材` | 山蘇花：1500 公尺以下樹林、岩石，整年 |
| `plant_hydrangea` | `02.素材` | 華八仙：200～2400 公尺樹林，3～5 月 |
| `plant_lily` | `02.素材` | 台灣百合：草坡、岩壁，低海拔 4～5 月、中海拔 5～7 月、高山 7～8 月 |
| `plant_melastoma` | `02.素材` | 野牡丹：1000 公尺以下草坡，4～6 月（2026-12-23 改畫純綠底：粉紫花跟洋紅底分不開；art/greenkey.js 去背） |
| `plant_rose` | `02.素材` | 高山薔薇：2400～3100 公尺，5～7 月 |
| `plant_knotweed` | `02.素材` | 虎杖（秋天紅葉、粉紅果）：2400～3800 公尺碎石坡，9～11 月 |
| `plant_edelweiss` | `02.素材` | 玉山薄雪草：3100 公尺以上岩石，6～8 月 |
| `plant_bluebell` | `02.素材` | 高山沙參：3000 公尺以上岩石、草坡，7～9 月 |
| `tree_hemlock_snow` | `02.素材` | 鐵杉積雪 |
| `tree_fir_snow` | `02.素材` | 冷杉積雪 |
| `tree_juniper_snow` | `02.素材` | 玉山圓柏積雪 |
| `tree_trochodendron` | `02.素材` | 昆欄樹：七星山草坡的小片樹一半、霧林的山偶爾一小群 |
| `vista_plain` | `02.素材` | 認山遠景：平原農田（art/peaks/vista_plain.webp） |
| `vista_sea` | `02.素材` | 認山遠景：海（只取右上的海面，左下的沙灘、草地、崖不用；art/peaks/vista_sea.webp） |
| `vista_snow` | `02.素材` | 認山遠景：下雪的高山（art/peaks/vista_snow.webp） |
| `vista_forest_autumn` | `02.素材` | 認山遠景：秋天的中低海拔森林（art/peaks/vista_forest_autumn.webp） |

- 去背：art/despill.js。月桃、虎杖的莖本來是紅褐、綠，最後把藍比綠多的點扣回（POST_WASH warm）；高山沙參的藍紫花留著，紅藍差不多的粉紫拉回灰綠（POST_WASH blue）。
- 花草圖長邊 480（玉山薄雪草、高山沙參 360），只在登山口到山頂碰得到那個海拔、而且這個月會開才下載（js/artgroups.js floraOn）。
- 認山遠景四張不進 art/manifest.json：跟第 37 批的岩壁、樹林、草坡遠景一樣，裁四邊 5%、縮 512、去掉大明暗只留筆觸，打開認山而且看得到（海、平原）或天氣季節對上（下雪、秋天）才下載。
