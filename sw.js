// 山行小日子：離線快取。程式與頁面「先抓網路、失敗才用快取」，所以更新會馬上生效；音樂圖示則先用快取。
// 三個快取：CACHE 放程式和頁面，每次改版換新名字；ART_CACHE 放美術圖和聲音，名字永遠不變，改版也不清掉，
// 玩家只會下載有換過的圖和新圖（美術圖網址帶 ?v=檔案指紋，圖換了網址才會變）。
// FONT_CACHE 放手寫字型（fonts/ 底下，檔名帶內容指紋，由 tools/fonts.js 產生），一樣永遠不變名字，改版時只補新檔、清掉沒用的舊檔。
const CACHE = 'shanxing-v184';
const ART_CACHE = 'shanxing-art';
const FONT_CACHE = 'shanxing-fonts';
// PREP_CACHE：js/art.js 存的「量好的格子、鏡射補光圖、網頁用裁邊小圖」，每張圖只在第一次（或圖換了）做；改版不清掉（art.js 自己清掉沒用的）
const PREP_CACHE = 'shanxing-prep';
const isArt = u => /\/(audio|art)\//.test(u.pathname) && !/\.json$/.test(u.pathname);   // manifest.json、t/thumbs.json 每次都問網路
const isFont = u => /\/fonts\/[^/]+\.woff2$/.test(u.pathname);
// 安裝：先把開遊戲要的整套（首頁、index.html 列著的 js 和 css、圖的清單）存進這一版的快取，全部存好才接手、才清掉舊版。
// 中途斷線就算沒裝成，舊版照樣能離線玩，下次開遊戲再裝。清單從 index.html 讀，不另外寫一份。
self.addEventListener('install', e => { e.waitUntil(saveShell().then(() => self.skipWaiting())); });
const HOME = 'index.html';
async function saveShell(){
  const res = await fetch('./', { cache:'no-cache' }); if (!res.ok) throw new Error('home ' + res.status);
  const html = await res.text(), files = [...html.matchAll(/(?:src|href)="((?:js|css)\/[^"]+)"/g)].map(m => m[1]);
  if (!files.some(f => f.endsWith('?v=' + CACHE.split('-v')[1]))) throw new Error('home is another version');   // 伺服器還在換檔，首頁和這支不同版：先不裝
  const c = await caches.open(CACHE);
  // js、css 剛開頁面時才下載過、網址相同，直接用瀏覽器的暫存；圖的清單網址沒有版本，問一次有沒有換。addAll 是全部抓齊才一次存進去
  await c.addAll(files.concat(['art/manifest.json', 'art/t/thumbs.json'].map(u => new Request(u, { cache:'no-cache' }))));
  await c.put(HOME, new Response(html, { headers:{ 'Content-Type':'text/html; charset=utf-8' } }));   // 首頁最後存：有首頁就代表整套都在
}
const isHome = u => { const r = new URL(self.registration.scope).pathname; return u.pathname === r || u.pathname === r + HOME; };
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k !== ART_CACHE && k !== FONT_CACHE && k !== PREP_CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()).then(() => Promise.all([pruneArt().catch(() => {}), syncFonts().catch(() => {})])));   // 先接手畫面，整理快取慢慢做，網路慢也不會卡住
});
// 字型快取：css/fonts.css 列著的字型檔全部先存好（沒顯示過的字離線也是手寫字），沒列著的舊檔清掉
async function syncFonts(){
  const css = await (await fetch('css/fonts.css', { cache:'no-store' })).text();
  const want = new Set([...css.matchAll(/url\(\.\.\/(fonts\/[^)]+\.woff2)\)/g)].map(m => new URL(m[1], self.registration.scope).href));
  if (!want.size) return;
  const c = await caches.open(FONT_CACHE), have = new Set((await c.keys()).map(r => r.url));
  for (const u of have) if (!want.has(u)) await c.delete(u);
  for (const u of want) if (!have.has(u)) { const res = await fetch(u); if (res.ok && res.status === 200) await c.put(u, res); }
}
// 美術快取整理：art/ 只留這一版 manifest 還列著的網址（刪掉的圖、舊版的圖清掉）；
// 聲音網址沒有版本號，改版時用 HEAD（不下載內容）問伺服器檔案有沒有換，換了才清掉、下次用到再下載
async function pruneArt(){
  const c = await caches.open(ART_CACHE), keys = await c.keys();
  const list = await (await fetch('art/manifest.json', { cache:'no-store' })).json();
  const keep = new Set(list.map(it => new URL('art/' + it.file + '?v=' + it.v, self.registration.scope).href));
  // 先做好的裁邊小圖（art/t/，js/art.js）：thumbs.json 還列著的那一版就留（哪一版能用由 js/art.js 判斷）
  const th = await fetch('art/t/thumbs.json', { cache:'no-store' }).then(r => r.ok ? r.json() : {}).catch(() => ({}));
  for (const id in th) if (typeof th[id] === 'string') keep.add(new URL('art/t/' + id + '.webp?v=' + th[id], self.registration.scope).href);
  // 3D 登山客的模型、裝備（js/full3d.js 用 art/hiker3d_files.json 的指紋當網址）：表上還列著的那一版就留
  const h3 = await fetch('art/hiker3d_files.json', { cache:'no-store' }).then(r => r.ok ? r.json() : {}).catch(() => ({}));
  for (const f in h3) keep.add(new URL('art/' + f + '?v=' + h3[f], self.registration.scope).href);
  // 3D 寵物的模型（js/pet3d.js 用 art/pets/files.json 的指紋當網址）一樣
  const p3 = await fetch('art/pets/files.json', { cache:'no-store' }).then(r => r.ok ? r.json() : {}).catch(() => ({}));
  for (const f in p3) keep.add(new URL('art/pets/' + f + '?v=' + p3[f], self.registration.scope).href);
  await Promise.all(keys.map(async req => {
    const u = new URL(req.url);
    if (/\/art\//.test(u.pathname)) { if (!keep.has(u.href)) await c.delete(req); return; }
    const old = await c.match(req), head = await fetch(req.url, { method:'HEAD', cache:'no-store' });
    if (!old || !head.ok) return;
    const tag = r => r.headers.get('etag') || r.headers.get('last-modified') || r.headers.get('content-length');
    if (tag(head) && tag(head) !== tag(old)) await c.delete(req);
  }));
}
// 存新的一張圖時，同一個檔案的舊版本（?v= 不同）一起清掉
async function putArt(c, req, res){
  const u = new URL(req.url);
  await c.put(req, res);
  for (const k of await c.keys()) { const ku = new URL(k.url); if (ku.pathname === u.pathname && ku.href !== u.href) await c.delete(k); }
}
self.addEventListener('fetch', e => {
  const req = e.request, u = new URL(req.url);
  if (req.method !== 'GET' || u.origin !== location.origin) return;
  if (isArt(u)) {
    e.respondWith(caches.open(ART_CACHE).then(c => c.match(req).then(hit => hit || fetch(req).then(res => { if (res.ok && res.status === 200) putArt(c, req, res.clone()).catch(() => {}); return res; }))));
  } else if (isFont(u)) {
    e.respondWith(caches.open(FONT_CACHE).then(c => c.match(req, { ignoreSearch:true }).then(hit => hit || fetch(req).then(res => { if (res.ok && res.status === 200) c.put(req.url.split('?')[0], res.clone()); return res; }))));
  } else if (/\/icons\//.test(u.pathname)) {
    e.respondWith(caches.open(CACHE).then(c => c.match(req).then(hit => hit || fetch(req).then(res => { if (res.ok && res.status === 200) c.put(req, res.clone()); return res; }))));
  } else if (isHome(u)) {
    // 首頁只由安裝時存：新版首頁先存進舊快取的話，更新到一半斷線就會變成「新首頁配舊程式」打不開。網址後面帶了別的字也認得。no-cache：每次都問伺服器，不會拿到瀏覽器暫存的舊首頁
    e.respondWith(fetch(req, { cache:'no-cache' }).catch(() => caches.open(CACHE).then(c => c.match(HOME)).then(hit => hit || Response.error())));
  } else {
    e.respondWith(fetch(req).then(res => { if (res.ok) { const cp = res.clone(); caches.open(CACHE).then(c => c.put(req, cp)); } return res; }).catch(() => caches.match(req)));
  }
});
// 推播：伺服器只負責叫醒（不帶內容），這裡用自己的訂閱網址去拿通知內容再顯示
importScripts('js/config.js');
self.addEventListener('push', e => {
  e.waitUntil((async () => {
    let notes = [];
    try { const sub = await self.registration.pushManager.getSubscription(); if (sub) notes = (await (await fetch(self.SX_API + '/push/pending?e=' + encodeURIComponent(sub.endpoint))).json()).notes || []; } catch (x) {}
    if (!notes.length) notes = [{ title: '森呼吸', body: '山上有新消息，打開看看吧。' }];
    for (const n of notes) await self.registration.showNotification(n.title, { body: n.body, tag: n.tag || undefined, icon: 'icons/shiba-192.png', badge: 'icons/shiba-192.png' });
  })());
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(ws => { for (const w of ws) if ('focus' in w) return w.focus(); return clients.openWindow('./'); }));
});
