// 山行小日子 — 連線功能：帳號、山友大廳聊天、好友、一起爬、共享照片牆、照片審核
// 後端：Cloudflare Workers（server/ 資料夾）。帳號只存在這支手機上，另外給一組復原碼換手機用。
(function(){
  const API = self.SX_API;                 // 後端網址寫在 js/config.js（sw.js 也要用）
  const WS = API.replace(/^http/, 'ws') + '/ws';
  // 連線的節奏都在這裡。心跳字串要跟 server/src/index.js 的 PING／PONG 一字不差（伺服器用 setWebSocketAutoResponse 直接回，不叫醒房間）
  const PING = JSON.stringify({ type: 'ping' }), PONG = JSON.stringify({ type: 'pong' });
  const PING_MS = 25000;            // 心跳間隔
  const LOBBY_REFRESH_MS = 60000;   // 大廳畫面多久重新拿一次好友、邀請（打開大廳、切到好友分頁、加好友、送邀請、回覆邀請時會立刻拿）
  const PARTY_STATE_MS = 10000;     // 一起爬：多久回報一次自己的進度（隊友在登山畫面上照估計的步調慢慢走，不會跳）
  const REPORT_MS = 60000;          // 回報在爬哪座山、累積距離、拿回本週公里數（/me）：只有 report 這一處在送
  const KEY = 'shanxing-net-v1', KEY_TEAM = 'shanxing-team-v1', KEY_ADMIN = 'shanxing-admin-key', KEY_AFFSENT = 'shanxing-aff-sent-v1', KEY_INVSEEN = 'shanxing-inv-seen-v1';
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch(e){ return d; } };
  const store = (k, v) => { if (FAKE && k === KEY) return;   // 假帳號不存進手機
    try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch(e){} };
  const A = () => SX.audio || {};
  const MO = SX.motion;   // 介面動態效果（js/motion.js）：吐司、搖晃、骨架、下拉更新
  const toast = (msg, ms = 2400) => MO.toast(msg, ms);
  // 浮動標籤的輸入框：提示字聚焦時縮小移到框線上（樣式 .fl）
  const flIn = (attrs, label) => `<label class="fl"><input ${attrs} placeholder=" "><span><b>${label}</b></span></label>`;
  // 復原碼不對：輸入框變紅、整排搖一下；再打字就恢復
  const badCode = (form, input) => { input.classList.add('bad'); MO.shake(form); input.addEventListener('input', () => input.classList.remove('bad'), { once:true }); };
  const G = () => window.SXG || {};
  const mName = id => (SX.M[id] && SX.M[id].name) || id || '';
  const km = m => (Math.max(0, m || 0) / 1000).toFixed(2) + ' km';
  // 伺服器、隊伍房間、同山房間的位置都是舊長度的公尺：送出前 sOut、收到時 sIn（都只叫 SX.toServerM／SX.fromServerM），這個檔案其他地方直接用遊戲的公尺
  const sOut = (id, x) => SX.toServerM(SX.M[id], x), sIn = (id, x) => SX.fromServerM(SX.M[id], x);
  const stIn = s => s && SX.M[s.mountain] ? Object.assign({}, s, { dist: sIn(s.mountain, +s.dist || 0), pace: s.pace != null ? sIn(s.mountain, +s.pace) : s.pace }) : s;   // 隊友傳來的狀態（位置、平路步速）

  // 開發測試用：網址加 ?fakenet=1（或 localStorage 的 sx_fakenet 設成 '1'）就完全不連伺服器，
  // 用一個假帳號和假的好友、邀請、照片（晚 0.8 秒才回來，看得到骨架畫面和下拉更新；加 &fakems=8000 等更久）。玩家看不到入口；進入方式寫在管理手冊
  const FAKE = /[?&]fakenet=1\b/.test(location.search) || (() => { try { return localStorage.getItem('sx_fakenet') === '1'; } catch(e){ return false; } })();
  // 再加 &fakenew=1：一開始沒有帳號，看取暱稱、換手機登入的卡片
  const FAKE_ACCT = { id: 'dev', token: 'dev0123456789abcdef0123456789abcdef0123456789ab', name: '測試山友', code: 'TEST0001', login: null };
  let acct = FAKE ? (/[?&]fakenew=1\b/.test(location.search) ? null : Object.assign({}, FAKE_ACCT)) : load(KEY, null);   // { id, token, name, code, login }（假帳號不存進手機）
  // 好友跟隨（隊伍）：隊伍的狀態只在伺服器（GET /team），這裡存一份最後拿到的（沒網路時登山畫面也知道隊友是誰）
  // team：{ id, leader, trip（現在第幾趟）, members:[{ id, name, mountain, dist, run（這一趟的進度）}], trips:[最近幾趟], pick（隊長能選哪幾座山）}
  // party＝隊伍現在這一趟（登山畫面的隊友、好感度、雪季組隊人數用），從 team 算出來，不另外存
  let team = load(KEY_TEAM, null), teamMax = 0, teamGone = false, party = null;
  let invMt = null;   // 從山的卡片按「邀請山友」來的：好友分頁上面提醒一下要爬哪座

  // ───────── API ─────────
  // 假伺服器（只有 FAKE 時用）：每次拿好友清單，大家本週的公里數都會變一點，看得出下拉更新有重新拿
  const fakeTrip = /[?&]faketeam=2\b/.test(location.search), fakeT0 = Date.now();
  let fakeN = 0, fakeQ = null, fakeMine = [], fakeFixed = false; const fakeGone = [];   // 假伺服器：被移除的好友、假的入園名額
  const FAKE_MS = +(location.search.match(/[?&]fakems=(\d+)/) || [])[1] || 800;   // 網址加 &fakems=8000：假伺服器要等 8 秒才回，慢慢看骨架畫面
  const FAKE_PICS = ['scene_descend', 'summit_alishan', 'summit_hehuan', 'summit_jiaming'];
  async function fakeApi(path, opt){
    await new Promise(r => setTimeout(r, FAKE_MS));   // 假裝網路要等一下（只有開發測試會走到這裡）
    const q = new URLSearchParams(path.split('?')[1] || ''), p = path.split('?')[0];
    // 好感：假的規則和等級（數字故意跟伺服器不同，只看畫面用；真的規則只在伺服器）
    const fA = (lv, pts, km, tops) => ({ lv, pts, next: lv < 10 ? pts + 7 : null, km, tops, today: 3 });
    if (p === '/friends' && !opt.body) { fakeN++; const MIN = 60e3, H = 60 * MIN, D = 24 * H; return { max: 999, aff: { lv: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], walkM: 1000, walkPts: 1, walkCap: 2, top: 2, like: 1, likeCap: 1, day: 5 }, friends: [
      { id: 'f1', name: '阿山', ago: 20e3, mountain: fakeTrip ? SX.MOUNTAINS[1].id : 'xiangshan', dist: 820 + fakeN * 40, week: 5200 + fakeN * 130, pet: 'shiba', aff: fA(10, 99, 210.4, 31) },
      { id: 'f2', name: '小溪', ago: 12 * MIN, week: 1200 + fakeN * 20, aff: fA(4, 30, 18.2, 3) },
      { id: 'f3', name: '雲雀', ago: 2 * MIN, week: 9800 + fakeN * 60, pet: 'bear', aff: fA(2, 6, 3, 1) },
      { id: 'f4', name: '大雪', ago: 3 * H, week: 800 },
      { id: 'f5', name: '阿水', ago: 30 * H, week: 400 },
      { id: 'f6', name: '小石', ago: 5 * D, week: 300 },
      { id: 'f7', name: '老楊', ago: 45 * D, week: 0 }].filter(x => !fakeGone.includes(x.id)) }; }
    if (p.startsWith('/friends/') && opt.method === 'DELETE') { fakeGone.push(p.slice(9)); return { ok: true }; }
    if (p === '/friends') return { friend: { name: '新朋友' } };
    if (p === '/invites') return { invites: [] };
    // 假伺服器：沒有隊伍（隊伍要用本機的真伺服器測）。網址再加 &faketeam=1：我是隊長、帶著阿山和雲雀（還沒選山），另外小溪邀我跟隨，看好友視窗和好友分頁的隊伍、邀請長什麼樣子
    // &faketeam=2：隊伍正在一起爬象山，阿山在線但沒在看登山畫面（他自己回報的還是別座山）：看上方那一條、我的隊伍、好友清單對阿山的說法是不是同一個
    const fakeTeam = /[?&]faketeam=[12]\b/.test(location.search);
    if (fakeTrip && (p.startsWith('/team') || p.startsWith('/invites/'))) { const t = Date.now(); return { max: 6, now: t, invites: [],
      team: { id: 'tdev', leader: acct.id, trip: 1, trips: [{ trip: 1, mountain: 'xiangshan', day: SX.twDay(t), started: fakeT0, done: 0, members: [acct.id, 'f1'], mine: null }], pick: null,
        members: [{ id: acct.id, name: acct.name, run: { dist: 0, at: fakeT0 } }, { id: 'f1', name: '阿山', mountain: SX.MOUNTAINS[1].id, dist: 170, run: { dist: 60, at: t - 30000, eta: t + 36e5 } }] } }; }
    if (fakeTeam && p === '/team/gearfix/ack') return { ok: true };
    if (fakeTeam && p === '/team/gearfix') fakeFixed = true;   // 假伺服器：幫阿山修好了，隊伍提醒就不見
    if (fakeTeam && (p.startsWith('/team') || p.startsWith('/invites/'))) return { max: 6, now: Date.now(), invites: [{ id: 'i1', host: 'f2', host_name: '小溪' }],
      team: { id: 'tdev', leader: acct.id, trip: 0, trips: [], pick: { ok: SX.MOUNTAINS.map(m => m.id), lack: {} }, members: [{ id: acct.id, name: acct.name }, { id: 'f1', name: '阿山', gear: { warn: fakeFixed ? [] : [{ id: 'lamp_led', dur: 8 }], carry: ['tent'] } }, { id: 'f3', name: '雲雀' }] } };
    if (p.startsWith('/team')) return { team: null, invites: [], max: 6, now: Date.now() };
    if (p.startsWith('/affinity')) return { ok: true };
    if (p === '/me') return opt.body ? { week: 3400 + fakeN * 50, name: acct.name } : acct;
    const b = opt.body ? JSON.parse(opt.body) : {};
    if (p === '/register') return Object.assign({}, FAKE_ACCT, { name: b.name });
    if (p === '/login') { if (String(b.password).length < 6) throw new Error('名字或密碼不對'); return Object.assign({}, FAKE_ACCT, { login: b.name }); }   // 假伺服器：密碼少於 6 個字就當作打錯
    if (p === '/password') return { ok: true, login: String(b.login).toLowerCase() };
    // 入園名額：假的名額表（數字故意跟伺服器不同，只看畫面用）。玉山 5／12 還有位子；嘉明湖 8／8 滿了；加 &fakequota=open 兩座都有位子
    if (p === '/quota') { fakeQ = fakeQ || [{ id: 'yushan', name: '玉山主峰', cap: 12, used: 5, peaks: ['yushan'] }, { id: 'jiaming', name: '嘉明湖', cap: 8, used: /[?&]fakequota=open\b/.test(location.search) ? 3 : 8, peaks: ['jiaming', 'xiangyang', 'sancha'] }];
      return { day: '', quotas: fakeQ.map(q => Object.assign({}, q)), mine: fakeMine.slice() }; }
    if (p === '/quota/claim') { const q = (fakeQ || []).find(x => x.peaks.includes(b.mountain)); if (!q) return { ok: true, open: true };
      if (fakeMine.includes(q.id)) return { ok: true, used: q.used, cap: q.cap, again: true };
      if (q.used >= q.cap) return { ok: false, full: true, used: q.used, cap: q.cap };
      q.used++; fakeMine.push(q.id); return { ok: true, used: q.used, cap: q.cap }; }
    if (p === '/photos' && !opt.body) fakeN++;   // 照片也是：每拿一次，海拔、審核狀態變一點
    if (p === '/photos' && q.get('mine')) return { photos: [{ id: 'd1', mountain: 'xiangshan', alt: 183, status: 'ok', shot: '2026-11-03', seen: 41, cut: '旁邊那句話不適合，已經拿掉了，照片有放上去。' }, { id: 'd2', mountain: 'qixing', alt: 1020, status: fakeN % 2 ? 'ok' : 'pending', seen: 6 }, { id: 'd6', mountain: 'hehuan', alt: 3417, status: 'ok', shot: '2026-10-18', seen: 12 }, { id: 'd5', mountain: 'guanyin', alt: 420, status: 'hidden', why: '這裡只放山的風景，照片裡不能有人（自己和同伴也一樣），也不能有車牌、門牌。換一張只有風景的再傳就好。' }] };
    // 走到那裡看照片：不帶 band 是「每一段有幾張」；帶 band 是那一段的清單（每段 0.3 km 附近有一叢，看木牌和拍立得牆用）
    if (p === '/photos' && !opt.body && q.get('band') === null) return { photos: [0, 1, 2, 3, 4, 5].map(b => ({ band: b, n: 7 })) };
    if (p === '/photos' && !opt.body && q.get('mountain')) { const b = +q.get('band'), who = ['小溪', '阿山', '雲雀', '山羌', '登山小白', '老鷹', '阿山'], caps = ['雨後的台北，霧在 101 腰上', '', '雲海整片鋪開', '', '稜線上的風很舒服', '', ''];
      return { photos: who.map((by, i) => ({ id: 'e' + i + b, by, owner: 'f' + (i % 6), m: b * 500 + 280 + i * 9, alt: 120 + b * 40 + i, status: 'ok', caption: caps[i], shot: i % 2 ? '' : '2026-11-0' + (i + 1), created: Date.now() - (i * 41 + b * 7) * 864e5 })) }; }
    // 實景照片：看過、每週「你的照片幫了山友」、開拓者（假伺服器每次給一樣的；季節、一格多寬跟真的伺服器一起回）
    if (p === '/photos/seen') return { ok: true, n: 0 };
    if (/^\/photos\/[^/]+\/thanks$/.test(p)) return { ok: true, n: 1 };
    if (p === '/photos/appeal') return { ok: true };
    if (p === '/photos/featured') return { photo: { id: 'd5', mountain: 'hehuan', alt: 3417, caption: '雲海一下子就散了', shot: '2026-11-03', by: '阿杉', at: Date.now() }, mine: /featmine/.test(location.search) };
    if (p === '/photos/stats') return { week: '2026-12-07', photos: [{ id: 'd1', mountain: 'xiangshan', m: 600, caption: '雨後的台北', views: 37, likes: 12, thanks: 5 }, { id: 'd2', mountain: 'qixing', m: 1500, caption: '', views: 8, likes: 3, thanks: 0 }],
      pioneers: [{ mountain: 'xiangshan', slot: 2, season: '冬', at: Date.now() }], slot: 100, seasons: { '春': [3, 4, 5], '夏': [6, 7, 8], '秋': [9, 10, 11], '冬': [12, 1, 2] } };
    if (p === '/photos' && !opt.body) return { photos: [{ id: 'd3', by: '阿山', alt: 160 + fakeN, status: 'ok', owner: 'f1' }, { id: 'd4', by: '雲雀', alt: 230, status: 'ok', owner: 'f3' }].slice(0, 1 + (fakeN % 2)) };
    return {};
  }
  // 山友分享的照片網址（假伺服器用遊戲裡的插圖代替）
  const photoUrl = (id, mine) => FAKE ? SX.art.url(FAKE_PICS[id.charCodeAt(1) % FAKE_PICS.length]) : `${API}/photo/${id}${mine ? `?t=${encodeURIComponent(acct.token)}` : ''}`;
  async function api(path, opt = {}){
    if (FAKE) { if (opt.json !== undefined) opt.body = JSON.stringify(opt.json); return fakeApi(path, opt); }
    const h = Object.assign({}, opt.headers || {});
    if (acct && acct.token) h.Authorization = 'Bearer ' + acct.token;
    if (opt.json !== undefined) { h['Content-Type'] = 'application/json'; opt.body = JSON.stringify(opt.json); }
    let r;
    try { r = await fetch(API + path, { method: opt.method || (opt.body ? 'POST' : 'GET'), headers: h, body: opt.body }); }
    catch(e){ throw new Error('連不上伺服器，檢查一下網路'); }
    const d = await r.json().catch(() => ({}));
    if (r.status === 401 && acct) { throw new Error('登入失效，請到「我的帳號」用名字＋密碼或復原碼重新登入'); }
    if (!r.ok) { const e = new Error(d.error || ('連線出了點狀況（' + r.status + '），晚點再試')); e.status = r.status; e.data = d; throw e; }   // status：舊伺服器沒有新網址（404）時，新功能自己藏起來；data：伺服器回的整包（例如暫停上傳的 pause）
    return d;
  }
  async function register(name){
    const d = await api('/register', { json: { name } });
    acct = { id: d.id, token: d.token, name: d.name, code: d.code }; store(KEY, acct); meConnect();
    return acct;
  }
  async function restore(token){
    const old = acct; acct = { token: token.trim() };
    try { const me = await api('/me'); acct = { id: me.id, token: token.trim(), name: me.name, code: me.code, login: me.login || null }; store(KEY, acct); meConnect(); return acct; }
    catch(e){ acct = old; throw new Error('復原碼不對，或帳號已停用'); }
  }
  // 換手機：登入名＋密碼（伺服器給這支手機自己的登入碼，之後跟復原碼登入一樣）
  async function loginPw(name, password){
    const old = acct; acct = null;   // 不帶舊帳號的登入碼
    try { const d = await api('/login', { json: { name, password } }); acct = { id: d.id, token: d.token, name: d.name, code: d.code, login: d.login || null }; store(KEY, acct); meConnect(); return acct; }
    catch(e){ acct = old; throw e; }
  }
  // 換手機登入的表單（大廳歡迎卡、我的帳號共用）：先給「名字＋密碼」，沒設密碼的人再點開「貼上復原碼」
  // sfx：同一個畫面上表單的代號；done：登入成功後要做的事
  const loginHtml = sfx => `<form class="lgF" id="lgF${sfx}">${flIn(`id="lgN${sfx}" class="txtIn" maxlength="12" autocomplete="username"`, '登入名')}
      <div class="pw">${flIn(`id="lgP${sfx}" type="password" maxlength="64" autocomplete="current-password"`, '密碼')}<button class="cbtn sm">登入</button></div></form>
    <button class="linkBtn" id="rsT${sfx}">沒設密碼？改貼復原碼</button>
    <form class="pw" id="rsF${sfx}" hidden>${flIn(`id="rsIn${sfx}"`, '貼上復原碼')}<button class="cbtn sm">登入</button></form>`;
  function bindLogin(sfx, done){
    $('#rsT' + sfx).onclick = () => { $('#rsF' + sfx).hidden = false; $('#rsT' + sfx).hidden = true; $('#rsIn' + sfx).focus(); };
    $('#lgF' + sfx).onsubmit = async e => { e.preventDefault();
      const n = $('#lgN' + sfx).value.trim(), p = $('#lgP' + sfx).value; if (!n || !p) { toast('名字和密碼都要填'); return; }
      try { await loginPw(n, p); toast(`歡迎回來，${acct.name}`); done(); } catch(err){ toast(err.message, 3000); badCode($('#lgF' + sfx), $('#lgP' + sfx)); } };
    $('#rsF' + sfx).onsubmit = async e => { e.preventDefault(); const v = $('#rsIn' + sfx).value.trim(); if (!v) return;
      try { await restore(v); toast(`歡迎回來，${acct.name}`); done(); } catch(err){ toast(err.message, 3000); badCode($('#rsF' + sfx), $('#rsIn' + sfx)); } };
  }

  // ───────── 即時房間（WebSocket，自動重連）─────────
  function room(name, on){
    // 假伺服器：一個空的廣場；一起爬房間裡隊友都是離線的（一分鐘前在你前面一點，第二位在休息），看離線隊友長什麼樣子
    const fakeAway = () => party && name === 'party:' + party.id ? party.mates.map((x, i) => ({ id: x.id, name: x.name, state: { mountain: party.mountain, dist: (G().st ? G().st.dist : 0) + 60 + i * 40, rest: i === 1, t: Date.now() - 60000 } })) : undefined;
    if (FAKE) { Promise.resolve().then(() => on({ type: 'hello', history: [], people: [], plaza: 1, away: fakeAway(), now: Date.now() })); return { send(){}, close(){}, open: true }; }
    let ws = null, alive = true, tries = 0, ping = null;
    const R = { send: d => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(d)); }, close: () => { alive = false; clearInterval(ping); if (ws) try { ws.close(); } catch(e){} }, get open(){ return !!ws && ws.readyState === 1; } };
    const connect = () => {
      if (!alive || !acct) return;
      const pet = (name === 'lobby' || name.startsWith('mt:')) && SX.game && SX.game.pet ? `&pet=${encodeURIComponent(SX.game.pet() || '')}` : '';   // 廣場、同山遇見山友：帶著現在的寵物
      ws = new WebSocket(`${WS}?room=${encodeURIComponent(name)}&t=${encodeURIComponent(acct.token)}${pet}`);
      ws.onopen = () => { tries = 0; clearInterval(ping); ping = setInterval(() => { if (ws && ws.readyState === 1) ws.send(PING); }, PING_MS); on({ type: 'open' }); };
      ws.onmessage = e => { if (e.data === PONG) return; let d; try { d = JSON.parse(e.data); } catch(_){ return; } on(d); };
      ws.onclose = () => { clearInterval(ping); on({ type: 'closed' }); if (alive) setTimeout(connect, Math.min(15000, 1000 * 2 ** tries++)); };
      ws.onerror = () => {};
    };
    connect();
    return R;
  }

  // ───────── 大廳畫面 ─────────
  let netReady = false;   // 好友、邀請第一次從伺服器拿回來了沒（還沒就先放骨架畫面）
  let affRule = null;   // 好友好感度的規則（等級門檻、怎麼加）：只從伺服器的好友清單拿（GET /friends 的 aff），遊戲端不寫數字
  let tab = 'plaza', lobby = null, msgs = [], people = [], friends = [], friendMax = 0, friendsAt = 0, invites = [], plazaNo = 0, sayMax = 40, logOpen = false, chatHid = false;   // chatHid：廣場聊天框收起來，只剩一顆「聊天」小牌
  const PZ = () => SX.plaza;
  // 還沒有帳號：大廳裡面放一張「取暱稱」的木牌卡（不用蓋住整個畫面的彈出視窗，上面的「← 地圖」永遠按得到）
  // 不想取名字可以按「先不要」回地圖，之後想來再來。取好暱稱就直接進大廳開始玩（不跳復原碼卡，換手機的方法收在「我的帳號」）
  // 換手機的人在這張卡用「名字＋密碼」登入，沒設密碼的再點開「貼上復原碼」
  function renderWelcome(){
    const body = $('#lobbyBody'); if (!body) return;
    if (PZ()) PZ().unmount();
    body.classList.remove('plazaMode');
    body.innerHTML = `<div class="mCard lbWelcome"><h3>第一次來到山友大廳</h3>
      <p class="summitBig">取個暱稱，其他山友會看到這個名字。不急的話，可以先不要。</p>
      ${flIn('id="nmIn" class="txtIn" maxlength="12"', '暱稱（最多 12 個字）')}
      <div class="mBtns"><button class="cbtn" id="nmNo">先不要</button><button class="cbtn go" id="nmOk">進入大廳</button></div>
      <p class="tiny">已經有帳號（換新手機）？用名字＋密碼登入：</p>
      ${loginHtml('0')}</div>`;
    $('#nmNo').onclick = () => { const b = document.querySelector('#scrLobby [data-back]'); if (b) b.click(); };   // 先不要＝回到剛剛的畫面（登山中就回步道）
    $('#nmOk').onclick = async () => {
      const v = $('#nmIn').value.trim(); if (!v) { toast('先取個暱稱吧'); return; }
      $('#nmOk').disabled = true;
      try { await register(v); open(); askPassword(); } catch(e){ toast(e.message, 3200); $('#nmOk').disabled = false; $('#nmIn').focus(); $('#nmIn').select(); }   // 名字重複：伺服器回「此暱稱已被使用」，留在格子裡重打
    };
    bindLogin('0', () => { open(); offerCloudLoad(); });
  }
  // 剛取好暱稱時跳一次：提醒設密碼（沒設密碼、清了瀏覽器，帳號就找不回來）。不想要這張，拿掉上面 register 後面的 askPassword() 就好
  function askPassword(){
    $('#mCard').innerHTML = `<h3>歡迎，${esc(acct.name)}！</h3>
      <p class="summitBig">帳號存在這支手機上。換手機、清瀏覽器之前，先設一組密碼，之後用「名字＋密碼」就能把好友和存檔帶走。</p>
      <div class="mBtns"><button class="cbtn" id="apNo">之後再說</button><button class="cbtn go" id="apOk">現在設密碼</button></div>
      <p class="tiny">之後也可以在「我的帳號」設定。</p>`;
    $('#modal').classList.add('on');
    $('#apNo').onclick = () => $('#modal').classList.remove('on');
    $('#apOk').onclick = () => showPassword();
  }
  // 「我的帳號」按「顯示復原碼」才出現（備用的換手機方法，不強迫）
  function showRecovery(){
    const mc = $('#mCard'); mc.innerHTML = `<h3>我的復原碼</h3>
      <p class="summitBig">沒設密碼也能換手機的備用方法：換手機或清掉瀏覽器資料時，貼上這組碼就能找回帳號。不要給別人。</p>
      <div class="codeBox" id="rcBox">${esc(acct.token)}</div>
      <div class="mBtns"><button class="cbtn" id="rcCopy">複製</button><button class="cbtn" id="rcSave">存到手機</button><button class="cbtn go" id="rcOk">關閉</button></div>`;
    $('#modal').classList.add('on');
    $('#rcCopy').onclick = () => copyCode();
    $('#rcSave').onclick = () => saveCode();
    $('#rcOk').onclick = () => $('#modal').classList.remove('on');
  }
  const CODE_TITLE = '森呼吸 復原碼';
  const codeText = () => `${CODE_TITLE}\n${acct.token}\n換手機時到「山友大廳」貼上這組碼，就能找回帳號。不要給別人。`;
  function copyCode(){ navigator.clipboard && navigator.clipboard.writeText(acct.token).then(() => toast('已複製'), () => toast('請長按文字複製')); }
  // 復原碼畫成一張小卡（羊皮紙底），存進手機相簿最不會弄丟
  function codeCard(){
    const c = document.createElement('canvas'), W = 640, H = 300; c.width = W; c.height = H;
    const x = c.getContext('2d'), F = getComputedStyle(document.documentElement);
    const fT = F.getPropertyValue('--fontT').trim() || 'serif', fB = F.getPropertyValue('--fontB').trim() || 'sans-serif';
    x.fillStyle = '#f6ead0'; x.fillRect(0, 0, W, H);
    x.strokeStyle = '#4a3423'; x.lineWidth = 6; x.strokeRect(10, 10, W - 20, H - 20);
    x.fillStyle = '#4a3423'; x.textAlign = 'center';
    x.font = `34px ${fT}`; x.fillText(CODE_TITLE, W / 2, 70);
    x.font = '26px ui-monospace, Consolas, monospace';
    const t = acct.token, half = Math.ceil(t.length / 2);
    x.fillText(t.slice(0, half), W / 2, 135); x.fillText(t.slice(half), W / 2, 172);
    x.font = `20px ${fB}`; x.fillStyle = '#6b5440';
    x.fillText('換手機時到「山友大廳」貼上這組碼，就能找回帳號。', W / 2, 228);
    x.fillText('不要給別人。', W / 2, 258);
    return c;
  }
  // 「存到手機」：能分享圖片就分享（iPhone 可以直接「儲存影像」到相簿）→ 只能分享文字就分享文字 → 都不行就複製＋下載小卡
  async function saveCode(){
    const c = codeCard(), name = '森呼吸-復原碼.png';
    const blob = await new Promise(r => c.toBlob(r, 'image/png'));
    const file = blob && typeof File === 'function' ? new File([blob], name, { type: 'image/png' }) : null;
    try {
      if (file && navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: CODE_TITLE }); return; }
      if (navigator.share) { await navigator.share({ title: CODE_TITLE, text: codeText() }); return; }
    } catch(e){ if (e && e.name === 'AbortError') return; }   // 自己按取消就算了
    if (navigator.clipboard) navigator.clipboard.writeText(codeText()).catch(() => {});
    const a = document.createElement('a'); a.href = c.toDataURL('image/png'); a.download = name; a.click();
    toast('已複製，也下載了一張復原碼小卡', 3000);
  }
  // 設定／更改換手機用的密碼：登入名（預設是暱稱，不能跟別人重複）＋密碼打兩次
  function showPassword(){
    const mc = $('#mCard'), has = !!acct.login;
    mc.innerHTML = `<h3>${has ? '更改換手機用的密碼' : '設定換手機用的密碼'}</h3>
      <p class="summitBig">換新手機時，輸入「登入名」和「密碼」就能找回帳號。登入名不會給其他山友看到。</p>
      <form id="pwF" class="pwF">
        ${flIn(`id="pwN" class="txtIn" maxlength="12" autocomplete="username" value="${esc(acct.login || acct.name)}"`, '登入名（2～12 個字）')}
        ${flIn('id="pwP" class="txtIn" type="password" maxlength="64" autocomplete="new-password"', '密碼（至少 6 個字）')}
        ${flIn('id="pwP2" class="txtIn" type="password" maxlength="64" autocomplete="new-password"', '再輸入一次密碼')}
        <div class="mBtns"><button type="button" class="cbtn" id="pwNo">取消</button><button class="cbtn go" id="pwOk">存好密碼</button></div>
      </form>`;
    $('#modal').classList.add('on');
    $('#pwNo').onclick = () => $('#modal').classList.remove('on');
    $('#pwF').onsubmit = async e => { e.preventDefault();
      const n = $('#pwN').value.trim(), p = $('#pwP').value, p2 = $('#pwP2').value;
      if (n.length < 2) { toast('登入名至少 2 個字'); badCode($('#pwF'), $('#pwN')); return; }
      if (p.length < 6) { toast('密碼至少 6 個字'); badCode($('#pwF'), $('#pwP')); return; }
      if (p !== p2) { toast('兩次密碼不一樣'); badCode($('#pwF'), $('#pwP2')); return; }
      $('#pwOk').disabled = true;
      try { const d = await api('/password', { json: { login: n, password: p } }); acct.login = d.login; store(KEY, acct);
        $('#modal').classList.remove('on'); toast(`設好了！換手機時用「${d.login}」和密碼登入`, 3600); renderMe(); }
      catch(err){ toast(err.message, 3200); badCode($('#pwF'), $('#pwN')); $('#pwOk').disabled = false; }
    };
  }
  function open(){
    render(); if (!acct) return;
    refresh();
    if (!lobby) lobby = room('lobby', onLobby);
    clearInterval(open._t); open._t = setInterval(refresh, LOBBY_REFRESH_MS);
  }
  function close(){ clearInterval(open._t); if (PZ()) PZ().unmount(); if (lobby) { lobby.close(); lobby = null; } }
  // 登山口廣場：伺服器傳來的事件同步到畫面
  function onLobby(d){
    const pz = PZ();
    if (d.type === 'hello') { msgs = d.history || []; people = d.people || []; plazaNo = d.plaza || 1; sayMax = d.sayMax || sayMax; pz.reset(people, acct.id); }
    else if (d.type === 'chat') { msgs.push(d); if (msgs.length > 80) msgs.shift(); pz.say(d.who.id, d.text); if (d.who.id !== acct.id && A().pop) A().pop(); }
    else if (d.type === 'join') { people = people.filter(p => p.id !== d.who.id); people.push(d.who); pz.join(d.who); }
    else if (d.type === 'leave') { people = people.filter(p => p.id !== d.who.id); pz.leave(d.who.id); }
    else if (d.type === 'move') pz.move(d.who.id, d.x, d.y);
    else if (d.type === 'emote') pz.emote(d.who.id, d.k);
    if (tab === 'plaza' && (d.type === 'chat' || d.type === 'hello')) renderLog();
    onlineTag();
  }
  function onlineTag(){ const on = $('#lbOnline'); if (on) on.textContent = lobby && lobby.open ? `廣場 ${plazaNo}・${people.length} 人` : '連線中…'; }
  async function refresh(){
    if (!acct) return;
    try {
      // 好友清單和隊伍（含收到的邀請）一起拿；我的本週公里數（/me）由 report 每分鐘拿，這裡不重複拿
      const [f] = await Promise.all([api('/friends'), teamFetch(true)]);
      friends = f.friends || []; friendMax = f.max || 0; friendsAt = Date.now(); affRule = f.aff || affRule;
      affSync();
      renderFriends();
      giftPull(); annCheck();   // 收到的禮物、今天是不是最高等級好友的紀念日
      updateBadge();
    } catch(e){ if (tab !== 'plaza') toast(e.message, 3000); }
    if (!netReady) { netReady = true; renderFriends(); }
  }
  function updateBadge(){
    const n = invites.length;   // 隊伍資料回來的 invites 都是別人邀我、還沒回覆的
    $$('[data-go="lobby"],#frBtn').forEach(b => b.dataset.badge = n ? String(n) : '');   // 大廳（地圖選單裡）和登山畫面的「好友」
  }
  function render(){
    $$('#scrLobby .tab').forEach(b => { b.classList.toggle('on', b.dataset.lt === tab); b.onclick = () => { if (A().pop) A().pop(); tab = b.dataset.lt; render(); if (tab === 'friends') refresh(); }; });
    if (!acct) return renderWelcome();   // 沒有帳號時每個分頁都先顯示取暱稱的卡（好友、帳號分頁都要有帳號）
    const body = $('#lobbyBody'); if (body) body.classList.toggle('plazaMode', tab === 'plaza');
    if (tab !== 'plaza' && PZ()) PZ().unmount();
    if (tab === 'plaza') renderPlaza(); else if (tab === 'friends') renderFriends(); else if (tab === 'rank') renderRank(); else renderMe();
  }
  // 廣場分頁：整塊是廣場畫面，左下角聊天框，右下角打招呼
  function renderPlaza(){
    const body = $('#lobbyBody'); if (!body) return;
    body.innerHTML = `<div class="plzChat${logOpen ? ' open' : ''}${chatHid ? ' hid' : ''}" id="plzChat"><button class="plzChatTog" id="chatTog" type="button">${chatHid ? '聊天 ▴' : '收起 ▾'}</button><div class="plzLog" id="chatList"></div>
        <form class="chatIn" id="chatForm"><input id="chatTxt" maxlength="${sayMax}" placeholder="說點什麼…" autocomplete="off" enterkeyhint="send"><button class="cbtn go sm">送出</button></form></div>
      <button class="plzEmoBtn" id="emoBtn" aria-label="打招呼">👋</button>
      <div class="plzEmoMenu" id="emoMenu">${PZ().EMO.map(e => `<button class="cbtn sm" data-emo="${e.k}"><span>${SX.art ? SX.art.img(PZ().emoArt(e.k), e.icon) : e.icon}</span>${e.label}</button>`).join('')}</div>`;
    PZ().mount(body, {
      onMove: (x, y) => { if (lobby) lobby.send({ type: 'move', x, y }); $('#emoMenu').classList.remove('on'); },
      onTapPerson: personCard,
    });
    $('#chatForm').onsubmit = e => {
      e.preventDefault(); const v = $('#chatTxt').value.trim(); if (!v) return;
      if (!lobby || !lobby.open) { toast('還在連線，等一下'); return; }
      lobby.send({ type: 'chat', text: v }); $('#chatTxt').value = ''; if (SX.game) SX.game.daily('chat');
    };
    $('#chatTog').onclick = () => { chatHid = !chatHid; $('#plzChat').classList.toggle('hid', chatHid); $('#chatTog').textContent = chatHid ? '聊天 ▴' : '收起 ▾'; if (A().pop) A().pop(); };
    $('#chatList').onclick = () => { logOpen = !logOpen; $('#plzChat').classList.toggle('open', logOpen); renderLog(); };
    $('#emoBtn').onclick = () => { if (A().pop) A().pop(); $('#emoMenu').classList.toggle('on'); };
    $$('[data-emo]').forEach(b => b.onclick = () => {
      const k = b.dataset.emo; $('#emoMenu').classList.remove('on');
      PZ().emote(acct.id, k); if (lobby) lobby.send({ type: 'emote', k });
    });
    renderLog(); onlineTag();
  }
  // 聊天紀錄：平常只露最近 3 句，點一下展開看全部
  function renderLog(){
    const L = $('#chatList'); if (!L) return;
    const list = logOpen ? msgs : msgs.slice(-3);
    L.innerHTML = list.length ? list.map(m => `<div class="lg${m.who.id === acct.id ? ' me' : ''}"><b>${esc(m.who.name)}</b>${esc(m.text)}</div>`).join('')
      : '<div class="lg tip">點地面走走，跟山友打聲招呼吧</div>';
    L.scrollTop = L.scrollHeight;
  }
  // 點了廣場上的別人：加好友、邀請跟隨
  function personCard(p){
    const fr = friends.find(f => f.id === p.id), inTeam = team && team.members.some(x => x.id === p.id), canInv = !team || team.leader === acct.id;
    const mc = $('#mCard'); $('#modal').classList.add('on');
    mc.innerHTML = `<h3>${esc(p.name)}</h3>
      ${!fr ? `<p class="summitBig">加好友後，就能邀對方跟著你一起爬山。</p>
        <div class="mBtns"><button class="cbtn" id="pcX">先不用</button><button class="cbtn go" id="pcAdd">加好友</button></div>`
      : inTeam ? `<p class="summitBig">你們是好友，也是隊友。</p><div class="mBtns"><button class="cbtn go" id="pcX">好</button></div>`
      : canInv ? `<p class="summitBig">你們是好友。邀對方跟隨，對方接受就加入你的隊伍，你選山、全隊一起出發。</p>
        <div class="mBtns"><button class="cbtn" id="pcX">先不用</button><button class="cbtn go" id="pcInv">邀請跟隨</button></div>`
      : `<p class="summitBig">你們是好友。只有隊長可以邀請跟隨。</p><div class="mBtns"><button class="cbtn go" id="pcX">好</button></div>`}`;
    $('#pcX').onclick = () => $('#modal').classList.remove('on');
    if ($('#pcAdd')) $('#pcAdd').onclick = () => addFriend(p, () => personCard(p));
    if ($('#pcInv')) $('#pcInv').onclick = () => { $('#modal').classList.remove('on'); teamInvite(p.id); };
  }
  // 用 id 加好友（廣場點人、登山畫面點同山的山友都走這裡）；after：加好之後重畫小卡
  async function addFriend(p, after){
    try { await api('/friends', { json: { id: p.id } }); toast(`和 ${p.name} 成為好友了！`); if (A().sparkle) A().sparkle(); await refresh(); after(); } catch(e){ toast(e.message, 3000); }
  }
  // 好友多久以前在線（ago＝伺服器回的毫秒數，再加上拿到之後過了多久）
  const ONLINE_AGO = 5 * 60e3;
  const agoOf = f => (f.ago || 0) + (Date.now() - friendsAt);
  function agoText(ms){
    const m = Math.floor(ms / 60e3), h = Math.floor(ms / 36e5), d = Math.floor(ms / 864e5);
    return ms < ONLINE_AGO ? '在線上' : m < 60 ? `${m} 分鐘前` : h < 24 ? `${h} 小時前` : d < 2 ? '昨天' : d <= 30 ? `${d} 天前` : '好久不見';
  }
  // 好友資訊卡（點好友名單上的名字）：在不在線、正在爬哪座山、帶的夥伴、登山紀錄、跟我的好感。
  // 資料都是好友清單已經拿回來的（伺服器 friendPub＋affPub），不另外問伺服器；刪除好友照舊放在名單上，不放進卡片
  function friendCard(f){
    const on = isOn(f.id), w = on && placeOf(f.id), canInv = !team || team.leader === acct.id, mate = team && team.members.some(x => x.id === f.id);
    const pet = f.pet && SX.PETS.find(p => p.id === f.pet), a = f.aff;
    const now = on ? (w ? `正在爬<b>${esc(mName(w.id))}</b>・${km(w.dist)}` : '在線上') : (t => t === '好久不見' ? t : t + '在線')(agoText(agoOf(f)));
    const mc = $('#mCard'); $('#modal').classList.add('on');
    mc.innerHTML = `<button class="cbtn sm mBack" id="fcX">← 返回</button><h3>${esc(f.name)}</h3>
      <p class="frNow"><i class="dot${on ? ' on' : ''}"></i>${now}</p>
      ${pet ? `<div class="frPet">${SX.art.img('pet_' + pet.id + '_face', '', 'frPetImg')}<span>夥伴：<b>${esc(pet.name)}</b></span></div>` : ''}
      <div class="affStats frStats"><span>總共走了<b>${km(f.walked)}</b></span><span>登頂<b>${f.summits || 0} 次</b></span><span>本週<b>${km(f.week)}</b></span></div>
      ${a ? `<div class="frAff"><span class="affTag${SX.affHas(a.lv, 'heart') ? ' pink' : ''}">♥ Lv${a.lv}</span><span>一起走了 <b>${(a.km || 0).toFixed(1)} km</b>・一起登頂 <b>${a.tops || 0} 次</b></span><button class="cbtn sm" id="fcAff">好感詳情</button></div>` : ''}
      <div class="mBtns">${mate ? '<span class="tmTag">隊友</span>' : canInv ? '<button class="cbtn go" id="fcInv">邀請跟隨</button>' : ''}${giftOk !== false ? '<button class="cbtn" id="fcGift">送禮物</button>' : ''}<button class="cbtn" id="fcOk">關閉</button></div>`;
    const close = () => $('#modal').classList.remove('on');
    $('#fcX').onclick = close; $('#fcOk').onclick = close;
    if ($('#fcAff')) $('#fcAff').onclick = () => affCard(f);
    if ($('#fcInv')) $('#fcInv').onclick = () => { close(); teamInvite(f.id); };
    if ($('#fcGift')) $('#fcGift').onclick = () => { if (A().pop) A().pop(); giftCard(f); };
  }
  // 移除好友：先問一下；伺服器兩邊一起刪，兩人之間還沒回覆的邀請也取消，已經在一起爬的隊伍不受影響
  function removeCard(f){
    const mc = $('#mCard'); $('#modal').classList.add('on');
    mc.innerHTML = `<h3>移除好友</h3><p class="summitBig">要把${esc(f.name)}從好友移除嗎？</p>
      <div class="mBtns"><button class="cbtn" id="rmX">先不要</button><button class="cbtn red" id="rmOk">移除</button></div>`;
    $('#rmX').onclick = () => $('#modal').classList.remove('on');
    $('#rmOk').onclick = async () => {
      $('#rmOk').disabled = true;
      try {
        await api('/friends/' + f.id, { method: 'DELETE' });
        friends = friends.filter(x => x.id !== f.id); invites = invites.filter(v => v.host !== f.id);
        $('#modal').classList.remove('on'); toast(`已把${f.name}從好友移除`); renderFriends(); updateBadge(); refresh();
      } catch(e){ toast(e.message, 3000); $('#rmOk').disabled = false; }
    };
  }
  // 好友名單畫成網頁：山友大廳的「好友」分頁、登山畫面的「好友」視窗都用這一份（不要另外再寫一套）
  // full＝大廳好友分頁（多了從山的卡片來的提醒、好友碼、本週誰走最多、刪除好友）；登山畫面的好友視窗只放我的隊伍、收到的邀請、好友清單，
  // 邀請下面多一句「加入後等隊長選山」
  function friendsHtml(full){
    if (!netReady) return `<div class="setRow">${MO.skeleton(1, 40)}</div><div class="setRow">${MO.skeleton(3, 34)}</div>`;
    const canInv = !team || team.leader === acct.id, mateOf = id => team && team.members.some(x => x.id === id);
    return `${full && invMt && canInv ? `<div class="setRow"><h4>邀山友一起爬${esc(mName(invMt))}</h4><p>在下面的好友旁按「邀請跟隨」，對方接受就加入你的隊伍；人到齊了，在「我的隊伍」選這座山，全隊一起出發。</p></div>` : ''}
      ${invites.length ? `<div class="setRow"><h4>收到的邀請</h4>${invites.map(v => `<div class="frRow"><span><b>${esc(v.host_name)}</b> 邀你跟隨</span>
        <span><button class="cbtn go sm" data-acc="${v.id}">接受</button><button class="cbtn sm" data-dec="${v.id}">拒絕</button></span></div>`).join('')}${full ? '' : '<p class="tiny">加入後，等隊長選好山，全隊一起出發。</p>'}</div>` : ''}
      ${teamHtml()}
      ${full ? `<div class="setRow"><h4>我的好友碼 <span class="codeTag">${esc(acct.code)}</span></h4>
        <p>把好友碼給朋友，對方輸入後就成為好友。</p>
        <form class="pw" data-addf><input data-fc maxlength="8" placeholder="輸入朋友的好友碼" autocapitalize="characters"><button class="cbtn sm">加好友</button></form></div>` : ''}
      ${full && friends.length ? `<div class="setRow"><h4>本週誰走最多</h4>${[{ id: acct.id, name: acct.name + '（我）', week: myWeek }, ...friends].sort((a, b) => (b.week || 0) - (a.week || 0)).slice(0, 10)
        .map((p, i) => `<div class="rankRow${p.id === acct.id ? ' me' : ''}"><i>${i + 1}</i><b>${esc(p.name)}</b><span>${((p.week || 0) / 1000).toFixed(1)} km</span></div>`).join('')}
        <p class="tiny">每週一凌晨重新計算。</p></div>` : ''}
      <div class="setRow"><h4>好友（${friends.length}${friendMax ? ` / ${friendMax}` : ''}）</h4>
        ${friends.length ? [...friends].sort((a, b) => agoOf(a) - agoOf(b)).map(f => { const on = isOn(f.id), w = on && placeOf(f.id); return `<div class="frRow"><span class="frWho" data-fr="${esc(f.id)}" role="button" tabindex="0" aria-label="看${esc(f.name)}的資訊"><i class="dot${on ? ' on' : ''}"></i><b>${esc(f.name)}</b>${affTag(f)}
          <small>${w ? `在${esc(mName(w.id))}・${km(w.dist)}` : on ? agoText(0) : agoText(agoOf(f))}${full ? `<button class="frDel" data-del="${f.id}">刪除</button>` : ''}</small></span>
          <span>${mateOf(f.id) ? '<i class="tmTag">隊友</i>' : canInv ? `<button class="cbtn sm" data-inv="${f.id}">邀請跟隨</button>` : ''}</span></div>`; }).join('')
        : `<p>${full ? '還沒有好友，先把好友碼傳給朋友吧。' : '還沒有好友。到山友大廳的「好友」，把好友碼傳給朋友吧。'}</p>`}</div>`;
  }
  // 好友名單上的按鈕（只找 root 裡面的，大廳和登山畫面的視窗同時在網頁裡也不會綁錯）
  function friendsBind(root){
    const q = s => [...root.querySelectorAll(s)], f1 = root.querySelector('[data-addf]');
    if (f1) f1.onsubmit = async e => { e.preventDefault(); const v = f1.querySelector('[data-fc]').value.trim(); if (!v) return;
      try { const d = await api('/friends', { json: { code: v } }); toast(`和 ${d.friend.name} 成為好友了！`); if (A().sparkle) A().sparkle(); refresh(); } catch(err){ toast(err.message, 3000); } };
    q('[data-inv]').forEach(b => b.onclick = () => teamInvite(b.dataset.inv));
    q('[data-del]').forEach(b => b.onclick = () => { const f = friends.find(x => x.id === b.dataset.del); if (f) removeCard(f); });
    q('[data-aff]').forEach(b => b.onclick = () => { const f = friends.find(x => x.id === b.dataset.aff); if (f) affCard(f); });
    q('[data-fr]').forEach(el => el.onclick = e => { if (e.target.closest('button')) return; const f = friends.find(x => x.id === el.dataset.fr); if (f) { if (A().pop) A().pop(); friendCard(f); } });   // 點好友名字：好友資訊卡（按到好感、刪除按鈕照原本的）
    q('[data-acc]').forEach(b => b.onclick = () => answer(b.dataset.acc, true));
    q('[data-dec]').forEach(b => b.onclick = () => answer(b.dataset.dec, false));
    q('[data-tm="pick"]').forEach(b => b.onclick = () => { if (A().pop) A().pop(); teamPicker(); });
    q('[data-tm="end"]').forEach(b => b.onclick = () => { if (A().pop) A().pop(); teamQuit(team.leader === acct.id); });
  }
  // 好友名單有變（拿到新的好友、隊伍、邀請，或按了加入、刪除）：大廳在好友分頁就重畫，登山畫面的好友視窗開著也重畫
  function renderFriends(){
    const body = $('#lobbyBody');
    if (body && acct && tab === 'friends') { body.innerHTML = friendsHtml(true); friendsBind(body); }
    frRender();
  }

  // ───────── 登山畫面的「好友」視窗（不離開登山畫面，從下面滑上來；登山客照樣走）─────────
  // 內容跟大廳好友分頁同一份（friendsHtml）；沒有暱稱時放一顆「去取暱稱」到大廳取
  let frOn = false;
  function frRender(){
    const b = $('#frBody'); if (!frOn || !b) return;
    if (!acct) { b.innerHTML = '<div class="setRow"><h4>還沒有暱稱</h4><p>取個暱稱，就能加好友、一起爬山。</p><div class="mBtns"><button class="cbtn go sm" data-go="lobby">去取暱稱</button></div></div>'; return; }
    b.innerHTML = friendsHtml(false); friendsBind(b);
  }
  function frOpen(){
    const s = $('#frSheet'); if (!s || frOn) return;
    frOn = true; s.classList.add('on'); $('#frShade').classList.add('on'); $('#frBody').scrollTop = 0;
    frRender(); if (acct) refresh();
  }
  function frClose(){ const s = $('#frSheet'); if (!s || !frOn) return; frOn = false; s.classList.remove('on'); $('#frShade').classList.remove('on'); }
  { const fb = $('#frBtn'); if (fb) fb.onclick = () => { if (A().unlock) A().unlock(); if (A().pop) A().pop(); frOn ? frClose() : frOpen(); }; }
  { const fs = $('#frSheet'); if (fs) fs.addEventListener('click', e => { if (e.target.closest('[data-go]')) frClose(); }); }   // 好友視窗上的「山友大廳」（地圖按鈕簡化後，登山中從這裡進大廳）：先收起好友視窗
  { const x = $('#frX'); if (x) x.onclick = () => { if (A().pop) A().pop(); frClose(); }; }
  { const sh = $('#frShade'); if (sh) sh.addEventListener('pointerdown', frClose); }
  document.addEventListener('click', e => { if (e.target.closest('[data-go],[data-back]')) frClose(); });   // 換到別的畫面（含「去取暱稱」）就收起來


  // ───────── 好友跟隨（隊伍）─────────
  // 規格：docs/好友跟隨與好感度.md 第二節。人數上限、能選哪幾座山（交集）、隊長交接都由伺服器算；這裡只畫、只送玩家按的動作
  const tripNow = T => (T && T.trips && T.trips.find(x => x.trip === T.trip)) || null;
  // 隊伍現在這一趟（我有在出發名單裡才算）→ 登山畫面的隊友、好感度用的 party
  function partyOf(T){
    const tr = tripNow(T), me = acct && acct.id;
    if (!tr || !me || !tr.members.includes(me)) return null;
    const names = {}; T.members.forEach(x => { names[x.id] = x.name; });
    return { id: T.id, trip: tr.trip, key: T.id + ':' + tr.trip, mountain: tr.mountain, host: T.leader, mates: tr.members.filter(id => id !== me && names[id]).map(id => ({ id, name: names[id] })) };
  }
  party = partyOf(team);
  // 這一趟我走到哪（還沒登頂才送）：伺服器拿來畫給隊友看、照 eta（關著遊戲時預估幾點登頂）算我登頂
  function teamProgress(){
    const S = G().SV, q = party && S && S.prog[party.mountain];
    if (!q || q.team !== party.key || q.fin || !SX.game) return null;
    const e = SX.game.summitEta();
    return { trip: party.trip, dist: Math.round(sOut(party.mountain, q.dist)), eta: (e && e.mountain === party.mountain ? e.at : Date.now()) + skew };
  }
  // 拿隊伍：還在走這一趟就順便回報進度（POST /team/sync），不然只拿（GET /team）。大廳每 LOBBY_REFRESH_MS、其他畫面每 45 秒一次，不會每格送
  let teamP = null, gearSent = null;   // gearSent：上次送給伺服器的裝備狀況
  function teamFetch(){
    if (!acct) return Promise.resolve();
    if (!teamP) {
      // 裝備系統：在隊伍裡、裝備狀況變了才順便送（不每次送，省伺服器寫入）
      const gn = team && SX.game && SX.game.gearNote ? SX.game.gearNote() : null, gs = gn ? JSON.stringify(gn) : null, send = gs && gs !== gearSent;
      const b = teamProgress() || (send ? {} : null); if (b && send) b.gear = gn;
      teamP = (b ? api('/team/sync', { json: b }) : api('/team')).then(d => { if (send) gearSent = gs; teamApply(d); }).catch(() => {}).finally(() => { teamP = null; });
    }
    return teamP;
  }
  // 伺服器回來的隊伍資料：存起來、換這一趟的 party、交給 game.js 補算（新的一趟出發、關著遊戲時隊長帶著走完的那幾趟）
  function teamApply(d){
    if (!d || !('team' in d)) return;
    const had = team, T = d.team, me = acct.id;
    team = T; teamMax = d.max || teamMax; invites = d.invites || []; if (d.now) skew = d.now - Date.now();
    store(KEY_TEAM, T);
    // 不是玩家自己按出來的消息走 game.js 的背景通知排隊（視窗、徽章卡收起來才跳）
    const bgNote = (m, ms) => SX.game && SX.game.notice ? SX.game.notice(m, ms) : toast(m, ms);
    if (had && !T && !teamGone) bgNote('隊伍解散了，接下來自己慢慢走', 3600);
    teamGone = false;
    if (d.handover) bgNote(`${d.handover}接手當隊長了`, 4200);
    goalClaim();   // 隊伍每週目標達成了還沒領：領一次（一人一週一次）
    const p = partyOf(T);
    if (JSON.stringify(p) !== JSON.stringify(party)) setParty(p);
    // 裝備系統：同一趟的隊友帶著的隊伍裝備（帳篷、爐具）我也有效；隊友幫我修好的裝備收下來、回報收到
    const tripMates = p ? p.mates.map(x => x.id) : [], carry = T ? T.members.filter(x => tripMates.includes(x.id) && x.gear).flatMap(x => x.gear.carry || []) : [];
    SX.gearTeamCarry = () => carry;
    if (d.gifts && d.gifts.length && SX.game && SX.game.gearGift) { const ids = SX.game.gearGift(d.gifts); if (ids.length) api('/team/gearfix/ack', { json: { ids } }).catch(() => {}); }
    if (SX.game && SX.game.follow) {
      const lead = !T || T.leader === me ? '' : (T.members.find(x => x.id === T.leader) || {}).name || '隊長';   // 我自己是隊長：空字串
      SX.game.follow(T ? T.trips.filter(x => x.members.includes(me)).sort((a, b) => a.trip - b.trip).map(x => ({ key: T.id + ':' + x.trip, team: T.id, trip: x.trip, mountain: x.mountain, day: x.day,
        started: x.started - skew, members: x.members, current: x.trip === T.trip, summited: x.mine && x.mine.summited ? x.mine.summited - skew : 0 })) : [], lead);
    }
    seedMates(); updateBadge(); invPop();
    if ((tab === 'friends' && $('#scrLobby.on')) || frOn) renderFriends();
  }
  // 離線、還沒連進隊伍房間的隊友：先照伺服器的這一趟進度（最後回報的距離、預估登頂時間）放在登山畫面上，房間連上後換成即時的
  function seedMates(){
    const M = party && SX.M[party.mountain]; if (!M || !team) return;
    team.members.forEach(x => {
      const r = x.run, s = mates[x.id]; if (!r || x.id === acct.id || (s && !s.seed)) return;
      const sec = (r.eta - r.at) / 1000;
      const d0 = r.summited ? M.dist : Math.min(M.dist, sIn(M.id, r.dist));
      mates[x.id] = { seed: true, off: true, mountain: party.mountain, dist: d0, rest: false, t: r.at, pace: !r.summited && sec > 0 ? SX.walkSec(M, d0, M.dist, 1) / sec : 0 };   // pace：平路步速，照坡度走到山頂剛好是預估登頂時間
    });
  }
  // 隊員現在大概走到哪（沒在線上的用最後回報的距離和預估登頂時間，照時間比例往前推）
  function teamEst(r, M){ const T = Date.now() + skew, d0 = Math.min(M.dist, sIn(M.id, r.dist)); return !r.eta || r.eta <= r.at ? d0 : SX.walkFor(M, d0, SX.walkSec(M, d0, M.dist, 1) * Math.min(1, Math.max(0, (T - r.at) / (r.eta - r.at))), 1); }   // 照時間比例往前推，坡度跟自己走的同一套
  // ── 在不在線、人在哪座山走到哪：只在下面這兩個地方算。上方「和 某某 一起爬」那一條、我的隊伍、好友清單、好友資訊卡都問這裡，不各算各的 ──
  // 在線＝正和我在同一個登山畫面（隊伍房間連著），或是好友而且 ONLINE_AGO 內有動靜（不是我好友的隊員伺服器不給「多久以前在線」，只看前者）
  const mateLive = id => { const s = mates[id]; return !!s && !s.off; };
  const isOn = id => mateLive(id) || (f => !!f && agoOf(f) < ONLINE_AGO)(friends.find(y => y.id === id));
  // 在哪：隊伍這一趟還在走、他也在出發名單裡 → 就是隊伍這座山（登山畫面上有他就用畫面上那個位置，沒有就照伺服器這一趟的進度估）；
  // 其他好友 → 他自己回報的山。都沒有回 null
  function placeOf(id){
    const tr = tripNow(team), M = tr && !tr.done && SX.M[tr.mountain], x = M && tr.members.includes(id) ? team.members.find(y => y.id === id) : null, r = x && x.run;
    if (r) {
      const s = mates[id], p = r.summited ? M.dist : s ? mateAt(s, M, Date.now() + skew) : null;
      return { id: M.id, dist: p != null ? p : teamEst(r, M) };
    }
    const f = friends.find(y => y.id === id);
    return f && f.mountain && SX.M[f.mountain] ? { id: f.mountain, dist: sIn(f.mountain, f.dist) } : null;
  }
  function memberLine(x){
    const tr = tripNow(team), M = tr && SX.M[tr.mountain], r = x.run, me = x.id === acct.id, f = friends.find(y => y.id === x.id), on = me || isOn(x.id);
    if (M && r) {
      if (r.summited) return tr.done ? `登頂${M.name}了` : `在${M.name}山頂等大家`;
      const S = G().SV, d = me ? (S && S.prog[M.id] ? S.prog[M.id].dist : 0) : placeOf(x.id).dist;
      return me ? `在${M.name}・${km(d)}` : on ? `在線・在${M.name}・${km(d)}` : `跟隨中${f ? '・' + agoText(agoOf(f)) : ''}・約在 ${km(d)}`;   // 不是我好友的隊員不給「多久以前在線」
    }
    if (tr && !tr.done && !tr.members.includes(x.id)) return '下一座一起出發';
    return me ? '' : on ? agoText(0) : f ? agoText(agoOf(f)) : '';
  }
  // 「我的隊伍（N／6）」卡片：隊長（👑）在最前面，每人一列狀態；下面是隊長選山／解散、隊員離開
  function teamHtml(){
    if (!team) return '';
    const T = team, lead = T.leader === acct.id, tr = tripNow(T), inTrip = tr ? T.members.filter(x => tr.members.includes(x.id)) : [], tops = inTrip.filter(x => x.run && x.run.summited).length;
    const head = !tr ? (lead ? '人到齊了，就選一座山，全隊一起出發。' : '等隊長選山出發。')
      : tr.done ? (lead ? `全隊登頂${mName(tr.mountain)}了，選下一座山吧。` : `全隊登頂${mName(tr.mountain)}了，等隊長選下一座山。`)
      : `這一趟：${mName(tr.mountain)}・${tops}／${inTrip.length} 人登頂。大家照自己的速度走，先到的在山頂等。`;
    const L = [...T.members].sort((a, b) => (b.id === T.leader) - (a.id === T.leader));
    return `<div class="setRow tmCard"><h4>我的隊伍（${T.members.length}／${teamMax}）</h4><p>${esc(head)}</p>
      ${L.map(x => `<div class="frRow"><span><b>${x.id === T.leader ? '👑 ' : ''}${esc(x.name)}</b>${x.id === acct.id ? '（我）' : ''}<small>${esc(memberLine(x))}</small></span></div>`).join('')}
      ${goalHtml(T)}
      <div class="mBtns tmBtns">${lead && T.pick ? `<button class="cbtn go sm" data-tm="pick">${tr ? '選下一座山' : '選山出發'}</button>` : ''}<button class="cbtn sm${lead ? ' red' : ''}" data-tm="end">${lead ? '解散隊伍' : '離開隊伍'}</button></div></div>`;
  }
  // 隊長選山：每一座列出來，大家都能爬的才能按；不能選的寫原因（誰還沒解鎖、雪季要幾人以上組隊）
  function teamPicker(){
    const T = team, P = T && T.pick; if (!P) return;
    const n = T.members.length, now = new Date();
    const why = m => { const lack = P.lack[m.id], pm = SX.permitNeed(m.id, now);
      return !P.ok.includes(m.id) ? (lack ? `${lack.join('、')}還沒解鎖${pm ? '或沒帶冰爪' : ''}` : '大家都還沒解鎖') : pm && n < pm.minParty ? `${pm.reason}（目前 ${n} 人）` : ''; };
    const L = SX.MOUNTAINS.map(m => ({ m, w: why(m) })).sort((a, b) => !!a.w - !!b.w);
    const mc = $('#mCard'); $('#modal').classList.add('on'); mc.scrollTop = 0;
    mc.innerHTML = `<button class="cbtn sm mBack" id="tpX">← 返回</button><h3>選下一座山</h3>
      <p class="summitBig">全隊都能爬的山才能選。大家照自己的速度走，全員登頂後再選下一座。</p>
      <div class="pkList tpList">${L.map(({ m, w }) => `<button class="pkRow paper${w ? ' lk' : ''}" data-tp="${m.id}"><span class="pkN"><b>${esc(m.name)}</b><small>${esc(w || `${(m.dist / 1000).toFixed(1)} km`)}</small></span><span class="pkS">${w ? '' : '<i class="pkGo">›</i>'}</span></button>`).join('')}</div>`;
    $('#tpX').onclick = () => $('#modal').classList.remove('on');
    $$('[data-tp]').forEach(b => b.onclick = () => { const x = L.find(y => y.m.id === b.dataset.tp); if (x.w) { MO.shake(b); toast(x.w, 3000); return; } teamGo(x.m.id, b); });
  }
  // 隊長出發：伺服器檢查全員登頂、交集、熱門山幫全隊一次登記名額（不夠全隊用就不能出發）
  async function teamGo(id, btn){
    if (btn) btn.disabled = true;
    try {
      const d = await api('/team/go', { json: { mountain: id, name: mName(id), unlocks: SX.game ? SX.game.teamUnlocks() : undefined } });
      if (d.full) { toast(`${d.name}今天的名額不夠全隊用（還剩 ${d.left} 個，隊伍要 ${d.need} 個），明天再來`, 4600); if (btn) btn.disabled = false; return; }
      $('#modal').classList.remove('on');
      teamApply(d);   // game.js 會照這一趟幫我出發
      toast(`全隊出發去${mName(id)}！`, 3000); if (A().chime) A().chime();
      if (G().startClimb) G().startClimb(id);
    } catch(e){ toast(e.message, 3600); if (btn) btn.disabled = false; }
  }
  async function teamInvite(fid){
    try { await api('/invites', { json: { friend: fid } }); toast('邀請送出了，對方接受後就會跟著你走', 3000); refresh(); } catch(e){ toast(e.message, 3000); }
  }
  // 隊員離開／隊長解散：先問一下
  function teamQuit(disband){
    const mc = $('#mCard'); $('#modal').classList.add('on');
    mc.innerHTML = `<h3>${disband ? '解散隊伍' : '離開隊伍'}</h3><p class="summitBig">${disband ? '解散以後，大家接下來各自慢慢走。' : '離開以後就不再跟著隊長走，正在爬的這座接著自己走。'}</p>
      <div class="mBtns"><button class="cbtn" id="tqX">先不要</button><button class="cbtn red" id="tqOk">${disband ? '解散' : '離開'}</button></div>`;
    $('#tqX').onclick = () => $('#modal').classList.remove('on');
    $('#tqOk').onclick = async () => {
      $('#tqOk').disabled = true;
      try { teamGone = true; const d = await api(disband ? '/team/disband' : '/team/leave', { json: {} }); $('#modal').classList.remove('on'); teamApply(d); toast(disband ? '隊伍解散了' : '離開隊伍了', 2600); }
      catch(e){ teamGone = false; toast(e.message, 3000); $('#tqOk').disabled = false; }
    };
  }
  // 收到邀請的小視窗：拿到新的邀請就跳「某某 邀你跟隨」，可以接受或拒絕（跟好友清單「收到的邀請」同一個 answer）。
  // 同一張邀請只跳一次（跳過的記在手機裡）；讀取畫面或封面還在、別的視窗或徽章卡開著就先等，每秒再看一次（tick）
  const INV_SEEN_MAX = 40;   // 手機裡記最近幾張跳過的邀請
  function invPop(){
    if (!acct || !invites.length) return;
    const seen = load(KEY_INVSEEN, []), v = invites.find(x => !seen.includes(x.id)), L0 = $('#loading');
    if (!v || (L0 && !L0.classList.contains('done')) || $('#cover.on') || $('#modal').classList.contains('on') || $('#badgePop')) return;
    seen.push(v.id); store(KEY_INVSEEN, seen.slice(-INV_SEEN_MAX));
    const mc = $('#mCard'); $('#modal').classList.add('on'); if (A().chime) A().chime();
    mc.innerHTML = `<h3>${esc(v.host_name)} 邀你跟隨</h3><p class="summitBig">接受就加入隊伍。等隊長選好山，全隊一起出發。</p>
      <div class="mBtns"><button class="cbtn" id="ivNo">拒絕</button><button class="cbtn go" id="ivYes">接受</button></div>`;
    const done = yes => { $('#modal').classList.remove('on'); answer(v.id, yes); };
    $('#ivNo').onclick = () => done(false); $('#ivYes').onclick = () => done(true);
  }
  // 個人通知連線（u:自己的玩家 id）：伺服器說「有人邀你」就馬上去拿隊伍和邀請（拿回來 teamApply 會跳小視窗）。
  // 遊戲切到背景就斷、回來再連，回來時也順便拿一次；原本每 45 秒拿一次的照舊，當備援
  let meRoom = null;
  function meConnect(){
    if (meRoom) { meRoom.close(); meRoom = null; }
    if (!acct || !acct.id || document.hidden) return;
    const pull = () => teamFetch();
    meRoom = room('u:' + acct.id, d => { if (d.type === 'invite') teamP ? teamP.then(pull) : pull(); if (d.type === 'gift') giftPull(); });   // gift：好友送了禮物
  }
  document.addEventListener('visibilitychange', () => { meConnect(); if (!document.hidden && acct) teamFetch(); });
  meConnect();
  async function answer(id, yes){
    try {
      const d = await api('/invites/' + id, { json: { accept: yes } });
      teamApply(d);
      if (yes) { toast('加入隊伍了！隊長選好山，就會帶你一起出發', 3600); if (A().sparkle) A().sparkle(); }
      else renderFriends();
    } catch(e){ toast(e.message, 3600); teamFetch(); }
  }
  // 雪季組隊看的人數：隊伍有幾個人（自己＋隊友；寵物不算）
  const partySize = () => team ? team.members.length : 1;
  // 在隊伍裡就跟著隊長選的山走：自己從山的卡片出發別座山時，game.js 問這裡要擋下來的原因
  // 裝備系統：隊友（不含自己）回報該修理的裝備；幫其中一位修
  const teamGear = () => team && acct ? team.members.filter(x => x.id !== acct.id && x.gear && x.gear.warn && x.gear.warn.length).map(x => ({ id: x.id, warn: x.gear.warn })) : [];
  const gearHelp = (to, item) => api('/team/gearfix', { json: { to, item } }).then(teamApply);
  const teamBlock = () => !team ? null : team.leader === acct.id ? '你在帶隊：到山友大廳「好友」的「我的隊伍」選山，全隊一起出發' : '你在隊伍裡，跟著隊長選的山走；想自己爬，先到「我的隊伍」離開隊伍';
  // 登頂了（自己看著登頂，或關著遊戲時隊長帶著走完、在背景算的那一趟）：告訴伺服器；背景算的那一趟順便回報一起登頂、一起走的好感
  function teamTop(info, bg){
    if (!acct || FAKE || !info) return;
    if (team && team.id === info.team) api('/team/sync', { json: { trip: info.trip, top: true, dist: SX.M[info.mountain] ? sOut(info.mountain, SX.M[info.mountain].dist) : 0 } }).then(teamApply).catch(() => {});
    if (bg) affFlush(true, false, { key: info.key, mountain: info.mountain, mates: info.members.filter(id => id !== acct.id).map(id => ({ id })) });
  }
  // 山的卡片按「邀請山友」：打開山友大廳的好友分頁
  function openInvite(mid){ invMt = mid; tab = 'friends'; if (G().go) G().go('lobby'); }
  function setParty(p){
    if (party && (!p || p.key !== party.key)) affFlush(false);   // 換一趟、離開隊伍前，一起走的距離先送出去
    party = p; if (pRoom) { pRoom.close(); pRoom = null; mates = {}; } affSync(); partyBox();
  }
  const pwState = () => acct.login ? `已設定。換新手機時，用登入名「${acct.login}」和密碼登入。` : '還沒設定。設了以後，換新手機只要輸入名字和密碼。';
  function renderMe(){
    const body = $('#lobbyBody'); if (!body) return;
    body.innerHTML = `
      <div class="setRow"><h4>暱稱</h4><form class="pw" id="nmF">${flIn(`id="nmIn2" maxlength="12" value="${esc(acct.name)}"`, '暱稱')}<button class="cbtn sm">改名</button></form></div>
      <div class="setRow"><h4>換手機用的密碼</h4><p id="pwSt">${esc(pwState())}</p>
        <div class="mBtns" style="justify-content:flex-start"><button class="cbtn sm" id="pwSet">${acct.login ? '更改密碼' : '設定換手機用的密碼'}</button></div></div>
      <div class="setRow"><h4>備用：復原碼</h4><p>不用記密碼的另一個方法。存到手機裡，不要給別人。</p>
        <div class="mBtns" style="justify-content:flex-start"><button class="cbtn sm" id="showRc">顯示復原碼</button><button class="cbtn sm" id="saveRc">存到手機</button></div></div>
      <div class="setRow"><h4>換手機：登入原本的帳號</h4>${loginHtml('')}</div>
      <div class="setRow"><h4>雲端存檔</h4><p>進度每 3 分鐘自動備份到雲端（照片不備份），換手機登入後就能載回來。</p>
        <div class="mBtns" style="justify-content:flex-start"><button class="cbtn sm" id="cdUp">立刻備份</button><button class="cbtn sm" id="cdDown">從雲端載入</button></div></div>
      <div class="setRow"><h4>我上傳的照片</h4><div id="myPh">${MO.skeletonGrid(2)}</div></div>`;
    $('#nmF').onsubmit = async e => { e.preventDefault(); const v = $('#nmIn2').value.trim(); if (!v) return;
      try { const d = await api('/me', { json: { name: v } }); acct.name = d.name; store(KEY, acct); toast('改好了'); } catch(err){ toast(err.message, 3000); $('#nmIn2').focus(); $('#nmIn2').select(); } };
    $('#showRc').onclick = () => showRecovery();
    $('#saveRc').onclick = () => saveCode();
    $('#pwSet').onclick = () => showPassword();
    bindLogin('', () => { report(); if (lobby) { lobby.close(); lobby = room('lobby', onLobby); } refresh(); renderMe(); setTimeout(offerCloudLoad, 600); });
    // 舊帳號、別的手機設過密碼：跟伺服器問一下現在有沒有設密碼
    if (!FAKE) api('/me').then(me => { if ((me.login || null) === (acct.login || null)) return; acct.login = me.login || null; store(KEY, acct);
      const st = $('#pwSt'), bt = $('#pwSet'); if (st) st.textContent = pwState(); if (bt) bt.textContent = acct.login ? '更改密碼' : '設定換手機用的密碼'; }).catch(() => {});
    $('#cdUp').onclick = () => { lastSaved = ''; cloudSave(false); toast('備份好了'); };
    $('#cdDown').onclick = () => offerCloudLoad();
    myPhotos();
  }
  // 「我上傳的照片」：跟伺服器拿（帳號分頁往下拉也會重新拿）
  function myPhotos(){
    const el0 = $('#myPh'); if (!el0) return Promise.resolve();
    el0.innerHTML = MO.skeletonGrid(2);
    return api('/photos?mine=1').then(d => {
      const L = d.photos || [], st = { pending: '審核中', ok: '已公開', hidden: '沒通過' }, el = $('#myPh'); if (!el) return;
      const sh = p => p.shot ? `・${shotTxt(p.shot)}` : '';
      if ('pause' in d) pause = d.pause;
      // 沒通過的寫原因（why，點照片看大圖），看大圖時可以自己拿掉（data-sdel）；那句話被主人拿掉的也說（cut）
      el.innerHTML = L.length ? shareMap(L) + '<div class="grid">' + L.map(p => `<div class="pol${likedOf('s:' + p.id)}" data-pv-t="${esc(mName(p.mountain))}" data-pv-s="${esc(`我上傳的・海拔 ${p.alt} m${sh(p)}・${st[p.status] || p.status}${p.why ? `\n沒通過的原因：${p.why}` : ''}${p.cut ? `\n${p.cut}` : ''}`)}" data-like="s:${esc(p.id)}"${p.status === 'hidden' ? ` data-sdel="${esc(p.id)}"` : ''}><img src="${photoUrl(p.id, true)}" loading="lazy"><p>${p.status === 'hidden' ? `<span class="myNo">沒通過</span>・點照片看原因` : `${esc(mName(p.mountain))}・${p.alt} m・${st[p.status] || p.status}`}</p></div>`).join('') + '</div>'
        : '<p>還沒有上傳過。休息時按「上傳照片」，審核通過後，走到同一段的山友就看得到。</p>';
    }).catch(e => { const el = $('#myPh'); if (el) el.innerHTML = `<p>${esc(e.message)}</p>`; });
  }
  // 我的分享地圖（鼓勵分享③）：台灣地圖像一張貼在本子上的照片；放過通過照片的山放一枚銅色相機徽章（不只一張寫張數），
  // 爬過（有章）但還沒放的山是淡淡的灰色小徽章；下面寫幾座山、幾張、一共被看過幾次
  // 地圖用整張 jpg 的檔案（不用等地圖畫面解開），相機圖 icon_camera 是 lazy 的圖，在大廳也拿得到；沒有地圖圖或投影資料（SX.mapFrac 回 null）就不畫
  function shareMap(L){
    const ok = L.filter(p => p.status === 'ok'), u = SX.art.file(SX.MAP_ART), S = window.SXG && SXG.SV;
    if (!ok.length || !u || !SX.mapFrac) return '';
    const n = {}; ok.forEach(p => n[p.mountain] = (n[p.mountain] || 0) + 1);
    const mts = Object.keys(n), seen = ok.reduce((s, p) => s + (p.seen || 0), 0), cam = SX.art.url('icon_camera');
    const coin = cam ? `<img src="${cam}" alt="">` : '';
    const pin = (id, cls) => { const m = SX.M[id], f = m && SX.mapFrac(m.lon, m.lat); if (!f) return '';
      return `<i class="${cls}" style="left:${(f[0] * 100).toFixed(2)}%;top:${(f[1] * 100).toFixed(2)}%">${coin}${n[id] > 1 ? `<b>${n[id]}</b>` : ''}</i>`; };
    // 南邊的山後畫，蓋在北邊的上面（近的在前）
    const bySouth = ids => ids.filter(id => SX.M[id]).sort((a, b) => SX.M[b].lat - SX.M[a].lat);
    const climbed = S && S.stamps ? bySouth(Object.keys(S.stamps).filter(id => !n[id])) : [];
    return `<div class="shMap"><h4>我的分享地圖</h4><div class="shArt"><div class="shIn"><img src="${u}" alt="">${climbed.map(id => pin(id, 'shO')).join('')}${bySouth(mts).map(id => pin(id, 'shP')).join('')}</div></div>
      <div class="shSum">${coin}<p>放過照片的山 <b>${mts.length}</b> 座・共 <b>${ok.length}</b> 張<br>山友一共看過 <b>${seen}</b> 次</p></div><p class="tiny shKey"><i class="shP">${coin}</i>有你的照片　<i class="shO">${coin}</i>爬過、還沒放</p></div>`;
  }
  // 拍攝日期（上傳的人留的紀念，YYYY-MM-DD）寫成「2026/11/3 拍的」；拍立得牆、看大圖、審核畫面都用這個
  const shotTxt = s => `${s.slice(0, 4)}/${+s.slice(5, 7)}/${+s.slice(8, 10)} 拍的`;
  // 看大圖按過「我喜歡」的照片，格子右上角有小愛心（記號存在遊戲存檔 SV.likes）
  const likedOf = k => { const S = window.SXG && SXG.SV; return S && S.likes && S.likes[k] ? ' liked' : ''; };

  // ───────── 一起爬：登山畫面上的隊友面板 ─────────
  let pRoom = null, mates = {}, stateT = 0, skew = 0;   // mates：隊友 id → 最新進度（off：已離線）；skew：伺服器時間 − 手機時間
  const MATE_NEAR = 50;   // 離線隊友估計在你前後幾公尺內，就說「大約就在你附近」
  // 隊友現在在哪：在線就是最新回報；離線用 SX.mateGuess 估（照他遊戲關著時走的速度，休息中不動、最多到山頂）；不在這座山回 null
  const mateAt = (s, M, T) => !s.off ? s.dist : s.mountain && s.mountain !== M.id ? null : SX.mateGuess(M, s, T);
  function partyBox(){
    let el = $('#partyBox');
    const M = G().M, on = party && M && M.id === party.mountain && $('#scrClimb.on');
    if (!on) { if (el) el.classList.remove('on'); teamDraw = []; drawMates(); chatUi(false); return; }
    if (!el) {
      el = document.createElement('div'); el.id = 'partyBox'; el.className = 'partyBox'; $('#scrClimb').appendChild(el);
      el.innerHTML = '<div class="pbTxt"><b id="pbName"></b><span id="pbInfo"></span></div><button class="cbtn sm" id="cheerBtn">幫他加油</button>';   // 左邊兩行字（和誰一起爬／隊友狀態）、右邊加油鈕
      $('#cheerBtn').onclick = () => {
        if (!party) return; const t = Date.now(); if (t - (partyBox._c || 0) < 3000) { toast('剛剛才加油過，等一下下'); return; } partyBox._c = t;
        if (pRoom) pRoom.send({ type: 'cheer' }); if (A().sparkle) A().sparkle(); toast('加油送出了！'); if (SX.game) SX.game.daily('cheer');
      };
    }
    el.classList.add('on');
    // 隊友有好幾位時，面板顯示走最前面的那位；登山畫面上每位隊友都畫出來
    // 面板先講在線的隊友；大家都離線才講離線的（「阿山 離線中・大約在你前面 0.3 km」）
    const me = G().st, many = party.mates.length > 1, T = Date.now() + skew, pos = {};
    party.mates.forEach(x => { const s = mates[x.id], p = s ? mateAt(s, M, T) : null; if (p != null) pos[x.id] = p; });
    const on2 = party.mates.filter(x => x.id in pos), live = on2.filter(x => !mates[x.id].off);
    const lead = (live.length ? live : on2).slice().sort((a, b) => pos[b.id] - pos[a.id])[0], mate = lead && mates[lead.id], p = lead && pos[lead.id], d = mate && me ? p - me.dist : null;
    $('#pbName').textContent = `和 ${party.mates.map(x => x.name).join('、')} 一起爬`;
    $('#cheerBtn').textContent = many ? '幫大家加油' : '幫他加油';
    $('#pbInfo').textContent = !pRoom || !pRoom.open ? '連線中…' : !mate ? '等隊友上線…'
      : mate.off ? `${lead.name} ${isOn(lead.id) ? '在線' : '離線中'}・${p >= M.dist ? '已到山頂' : d == null ? km(p) : Math.abs(d) < MATE_NEAR ? '大約就在你附近' : `大約在你${d > 0 ? '前面' : '後面'} ${(Math.abs(d) / 1000).toFixed(1)} km`}${mate.rest ? '・休息中' : ''}`
      : `${many ? lead.name + ' ' : ''}${km(mate.dist)}・${d > 5 ? `領先你 ${Math.round(d)} m` : d < -5 ? `落後你 ${Math.round(-d)} m` : '就在你旁邊'}${mate.rest ? '・休息中' : ''}`;
    // 離線的隊友：畫半透明、名牌加「・離線」；v＝估計他一秒走多少（休息中、到山頂就是 0），登山畫面照這個步調走
    // slot：出發站位（trail.js FORM），照入隊先後（伺服器 team.members 依加入時間排）算，自己不佔位：第 1 位左前、2 右前、3 左後、4 右後、5 正後方
    const order = team ? team.members.map(y => y.id).filter(id => id !== acct.id) : [];
    teamDraw = me ? on2.map(x => { const s = mates[x.id];
      const af = affOf(x.id);
      return { id: x.id, dist: pos[x.id], name: x.name, rest: !!s.rest, off: !isOn(x.id), v: s.off ? SX.mateGuess(M, s, T + 1000) - pos[x.id] : undefined, pet: af && SX.affHas(af.lv, 'pet') ? af.pet : null, slot: order.indexOf(x.id) + 1 }; }) : [];
    drawMates(); chatUi(true);
  }
  // 登山畫面上畫的人：隊友（teamDraw，partyBox 算）＋同山遇見的山友（strangerDraw 算），一起交給 trail.js（每秒一次）
  let teamDraw = [];
  // 隊友帶的寵物：那隻寵物的圖解開好才把名單交出去（不會先閃一下程式畫的寵物；js/artgroups.js 只解開有帶的寵物）
  let mateWait = false;
  function drawMates(){
    if (!SX.scene || !SX.scene.setMates) return;
    const list = teamDraw.concat(strangerDraw()), pets = [...new Set(list.map(m => m.pet).filter(Boolean))];
    const a = SX.art && SX.art.pets ? SX.art.pets('mates', pets) : { ready:true };
    if (a.ready) { SX.scene.setMates(list); return; }
    if (!mateWait) { mateWait = true; a.p.then(() => { mateWait = false; drawMates(); }); }
  }

  // ───────── 爬山聊天泡泡（隊伍聊天）─────────
  // 走隊伍房間（party:隊伍代號）的 chat，規則跟廣場同一套：字數上限是伺服器 hello 給的 sayMax（SAY_MAX）、每秒一句、伺服器過濾；
  // 頭上冒字、冒幾秒用 SX.plaza 的同一份（trail.js 的 drawTalk）。說話的隊友不在畫面裡 → 畫面上緣（在你前面）或下緣（在你後面）跳一行提示
  const TALK_LOG = 20;   // 手機裡留最近幾句（收起來時只露最後 3 句，跟廣場一樣）
  let tLog = [], tOpen = false, tUnread = 0;
  function chatUi(on){
    let b = $('#tcBtn');
    if (!on) { if (b) { b.classList.remove('on'); $('#tcPanel').classList.remove('on'); } return; }
    if (!b) {
      const sc = $('#scrClimb');
      b = document.createElement('button'); b.id = 'tcBtn'; b.className = 'tcBtn'; b.type = 'button'; b.setAttribute('aria-label', '隊伍聊天'); b.textContent = '💬'; sc.appendChild(b);
      const pn = document.createElement('div'); pn.id = 'tcPanel'; pn.className = 'tcPanel';
      pn.innerHTML = `<div class="plzLog" id="tcLog"></div><form class="chatIn" id="tcForm"><input id="tcTxt" maxlength="${sayMax}" placeholder="跟隊友說…" autocomplete="off" enterkeyhint="send"><button class="cbtn go sm">送出</button></form>`;
      sc.appendChild(pn);
      b.onclick = () => { if (A().pop) A().pop(); tOpen = !tOpen; pn.classList.toggle('on', tOpen); if (tOpen) { tUnread = 0; tcLog(); $('#tcTxt').focus(); } chatUi(true); };
      $('#tcForm').onsubmit = e => {
        e.preventDefault(); const v = $('#tcTxt').value.trim(); if (!v) return;
        if (!pRoom || !pRoom.open) { toast('還在連線，等一下'); return; }
        pRoom.send({ type: 'chat', text: v }); $('#tcTxt').value = '';
      };
    }
    b.classList.add('on'); b.dataset.badge = tUnread && !tOpen ? String(Math.min(9, tUnread)) : '';
    $('#tcTxt').maxLength = sayMax;
  }
  function tcLog(){
    const L = $('#tcLog'); if (!L) return;
    L.innerHTML = tLog.length ? tLog.slice(-3).map(m => `<div class="lg${m.who.id === acct.id ? ' me' : ''}"><b>${esc(m.who.name)}</b>${esc(m.text)}</div>`).join('') : '<div class="lg tip">說的話會冒在你頭上，隊友都看得到</div>';
    L.scrollTop = L.scrollHeight;
  }
  function onTalk(d){
    tLog.push(d); if (tLog.length > TALK_LOG) tLog.shift(); tcLog();
    const mine = d.who.id === acct.id;
    if (SX.scene && SX.scene.say) SX.scene.say(mine ? 'me' : d.who.id, d.text);
    if (mine) return;
    if (!tOpen) { tUnread++; chatUi(true); }
    if (A().pop) A().pop();
    if (SX.scene && SX.scene.mateSeen && !SX.scene.mateSeen(d.who.id)) edgeHint(d);
  }
  // 說話的隊友不在畫面裡：在他那一邊的畫面邊緣跳「小明：加油！」，跟頭上冒字一樣久
  function edgeHint(d){
    const M = G().M, me = G().st, s = mates[d.who.id], p = s && M ? mateAt(s, M, Date.now() + skew) : null;
    const up = p == null || !me || p >= me.dist, sc = $('#scrClimb');
    let el = $('#tcHint' + (up ? 'U' : 'D'));
    if (!el) { el = document.createElement('div'); el.id = 'tcHint' + (up ? 'U' : 'D'); el.className = 'tcHint ' + (up ? 'up' : 'down'); sc.appendChild(el); }
    el.textContent = `${up ? '▲' : '▼'} ${d.who.name}：${d.text}`;
    el.classList.add('on'); el._until = Date.now() + SX.plaza.SAY_MS;   // 收起來由 tick（每秒）看時間
  }
  const hintTick = () => $$('.tcHint.on').forEach(el => { if (Date.now() >= el._until || !$('#scrClimb.on')) el.classList.remove('on'); });

  // ───────── 同山遇見山友 ─────────
  // 同一座山一個房間（mt:山 id），在登山畫面時才連、離開或切到背景就斷。每 PARTY_STATE_MS 送一次自己走到哪（距離、休息中）；
  // 伺服器只轉來前後 near 公尺（伺服器的 MT_NEAR，hello 給）內的人。這裡挑最近的 STRANGER_MAX 位畫出來（隊友不重複），太久沒更新的不畫
  const STRANGER_MAX = 3;            // 登山畫面上同時最多畫幾位同山的山友
  const STRANGER_STALE_MS = 120000;  // 多久沒收到他的位置就不畫（離線、斷線）
  let mRoom = null, mRoomMt = null, mNear = 0, mStateT = 0, strangers = {};   // strangers：id → { name, pet, dist, rest, at（手機收到的時間）}
  function strangerDraw(){
    const M = G().M, me = G().st; if (!mRoom || !M || !me || !mNear) return [];
    const T = Date.now(), skip = new Set(team ? team.members.map(x => x.id) : []);
    return Object.keys(strangers).map(id => Object.assign({ id }, strangers[id]))
      .filter(x => x.id !== acct.id && !skip.has(x.id) && T - x.at < STRANGER_STALE_MS && Math.abs(x.dist - me.dist) <= mNear)
      .sort((a, b) => Math.abs(a.dist - me.dist) - Math.abs(b.dist - me.dist)).slice(0, STRANGER_MAX)
      .map(x => ({ id: x.id, dist: x.dist, name: x.name, rest: x.rest, ghost: true, pet: x.pet }));
  }
  function mtClose(){ if (mRoom) { mRoom.close(); mRoom = null; } mRoomMt = null; strangers = {}; mNear = 0; }
  function mtSend(M, st){ mStateT = Date.now(); if (mRoom) mRoom.send({ type: 'state', dist: Math.round(sOut(M.id, st.dist) * 10) / 10, rest: !!(st.rest || st.sleep) }); }
  function mtTick(M, st, climbing){
    if (!climbing || !acct || FAKE || document.hidden) { if (mRoom) { mtClose(); drawMates(); } return; }
    if (mRoom && mRoomMt !== M.id) mtClose();
    if (!mRoom) {
      mRoomMt = M.id;
      mRoom = room('mt:' + M.id, d => {
        const st2 = G().st, M2 = G().M;
        if (d.type === 'open' && st2 && M2) mtSend(M2, st2);   // 連上（含重連）馬上送一次位置，伺服器回附近的人
        else if (d.type === 'hello') { mNear = d.near || 0; if (mRoomMt) mNear = sIn(mRoomMt, mNear); }   // 伺服器的範圍是舊長度的公尺
        else if (d.type === 'near') { strangers = {}; (d.people || []).forEach(x => { strangers[x.who.id] = { name: x.who.name, pet: x.who.pet, dist: mRoomMt ? sIn(mRoomMt, x.state.dist) : x.state.dist, rest: x.state.rest, at: Date.now() }; }); drawMates(); }
        else if (d.type === 'state') { strangers[d.who.id] = { name: d.who.name, pet: d.who.pet, dist: mRoomMt ? sIn(mRoomMt, d.state.dist) : d.state.dist, rest: d.state.rest, at: Date.now() }; }
        else if (d.type === 'leave') { delete strangers[d.who.id]; drawMates(); }
        else if (d.type === 'emote') {
          const e = SX.plaza.EMO.find(x => x.k === d.k); if (!e) return;
          if (SX.scene && SX.scene.emote) SX.scene.emote(d.who.id, d.k);
          toast(`${d.who.name} 跟你${e.label}`); if (A().chime) A().chime();
        }
      });
    }
    if (Date.now() - mStateT >= PARTY_STATE_MS) mtSend(M, st);
  }
  // 點了同山的山友：打招呼（廣場那套揮手、鞠躬、歡呼）、加好友
  const GREET = ['wave', 'bow', 'cheer'];
  function strangerCard(p){
    if (!acct || !p || !p.id) return;
    const fr = friends.find(f => f.id === p.id), mc = $('#mCard'); $('#modal').classList.add('on');
    const EM = SX.plaza.EMO.filter(e => GREET.includes(e.k));
    mc.innerHTML = `<h3>${esc(p.name)}</h3><p class="summitBig">${fr ? '你們是好友，也在這座山上。' : '也在這座山上的山友。'}</p>
      <div class="mBtns greetBtns">${EM.map(e => `<button class="cbtn sm" data-greet="${e.k}"><span>${SX.art ? SX.art.img(SX.plaza.emoArt(e.k), e.icon) : e.icon}</span>${e.label}</button>`).join('')}</div>
      <div class="mBtns">${fr ? '<button class="cbtn" id="pcX">好</button>' : '<button class="cbtn" id="pcX">先不用</button><button class="cbtn go" id="pcAdd">加好友</button>'}</div>`;
    $('#pcX').onclick = () => $('#modal').classList.remove('on');
    $$('[data-greet]').forEach(b => b.onclick = () => {
      const e = EM.find(x => x.k === b.dataset.greet); $('#modal').classList.remove('on');
      if (mRoom) mRoom.send({ type: 'emote', k: e.k, to: p.id });
      toast(`跟 ${p.name} ${e.label}了`); if (A().sparkle) A().sparkle();
    });
    if ($('#pcAdd')) $('#pcAdd').onclick = () => addFriend(p, () => strangerCard(p));
  }
  // ───────── 好友好感度 ─────────
  // 規則（等級門檻、一起走幾公尺算一次、每天上限）只在伺服器，從好友清單的 aff 拿；獎勵表在 data.js 的 SX.AFF_REWARDS
  // 一起走：每秒看一次，自己在走（不是休息、打瞌睡、離線補走那種一下跳很遠）而且隊友在線、在同一座山、也在走，就把自己走的這一段記給這位隊友；
  // 累積滿 affRule.walkM 公尺、登頂、離開登山畫面、關掉遊戲時才送一次（不會每格、每秒送）。伺服器取兩人回報較小的那個，單方面亂報加不了分
  const AFF_STEP_MAX = 30;      // 一秒最多算幾公尺（再多就是離線補走或換山，不算一起走）
  const AFF_FRESH = 30000;      // 隊友的進度多久以內算「現在也在走」（進度每 PARTY_STATE_MS 送一次）
  let affAcc = {}, affLastD = null, affBoostNow = { mt: null, v: 0 }, affLife = 0;
  const affOf = id => { const f = friends.find(x => x.id === id); return f && f.aff ? Object.assign({ id: f.id, name: f.name, pet: f.pet || null }, f.aff) : null; };
  // 隊伍裡是好友的隊友（含好感等級）：mid 是隊伍這座山才有
  const affMates = mid => party && mid && party.mountain === mid ? party.mates.map(x => affOf(x.id)).filter(Boolean) : [];
  // 好友清單、隊伍變了才重算：一輩子的山友有幾位（體能上限）、這座山的加速（取最高、不疊加）、稱號和徽章
  const LIFE_KEY = 'shanxing-life-v1';
  function affSync(){
    // 一輩子的山友記在這支手機（LIFE_KEY）：好友後來刪掉了，體能上限也不收回（已經擁有的不會被拿走）
    let life = []; try { life = JSON.parse(localStorage.getItem(LIFE_KEY) || '[]'); } catch(e){}
    if (!Array.isArray(life)) life = [];
    friends.forEach(f => { if (f.aff && SX.affHas(f.aff.lv, 'life') && !life.includes(f.id)) life.push(f.id); });
    try { localStorage.setItem(LIFE_KEY, JSON.stringify(life)); } catch(e){}
    affLife = life.length;
    affBoostNow = { mt: party ? party.mountain : null, v: SX.affBoost(affMates(party && party.mountain).map(f => f.lv)) };
    if (SX.game && SX.game.affSync && friends.length) SX.game.affSync(friends.map(f => (f.aff && f.aff.lv) || 1));
  }
  SX.lifeMates = () => affLife;
  SX.partyBoost = m => m && m.id === affBoostNow.mt ? affBoostNow.v : 0;   // 每格會讀：只回算好的數字
  function affWalk(M, st){
    const d = st.dist, dd = affLastD == null ? 0 : d - affLastD; affLastD = d;
    if (!(dd > 0 && dd <= AFF_STEP_MAX) || st.rest || st.sleep) return;
    const T = Date.now() + skew;
    party.mates.forEach(x => { const s = mates[x.id]; if (s && !s.off && !s.rest && s.mountain === M.id && T - s.t < AFF_FRESH) affAcc[x.id] = (affAcc[x.id] || 0) + dd; });
    if (affRule && Object.keys(affAcc).some(k => affAcc[k] >= affRule.walkM)) affFlush(false);
  }
  // 送出一起走的距離（top：我登頂了；leaving：關掉遊戲，用 keepalive 送）。好友跟隨也走這一條（POST /affinity）
  // trip：不是現在這一趟（關著遊戲時隊長帶著走完、在背景算登頂的那一趟）{ key, mountain, mates }，不給就是現在的 party
  // 跟隨也算一起走：登頂時，這一趟跟每位隊友還沒報過的距離一次補上（整座山都是一起走的）；已經報過多少記在手機裡（KEY_AFFSENT），關掉再開也不會重報
  // 一次最多報幾公尺照伺服器給的 affRule.walkMax（AFF.WALK_CALL_MAX），多的拆成好幾次送
  const affSentOf = key => (load(KEY_AFFSENT, {})[key]) || {};
  const affSentSave = (key, v) => { const all = load(KEY_AFFSENT, {}); all[key] = v; const ks = Object.keys(all); ks.slice(0, Math.max(0, ks.length - 12)).forEach(k => delete all[k]); store(KEY_AFFSENT, all); };
  function affFlush(top, leaving, trip){
    const P0 = trip || party;
    if (!acct || !P0 || FAKE) { if (!trip) affAcc = {}; return; }
    const walk = {};
    if (!trip) { Object.keys(affAcc).forEach(k => { if (affAcc[k] >= 1) walk[k] = Math.round(affAcc[k]); }); affAcc = {}; }
    const sent = affSentOf(P0.key), M = SX.M[P0.mountain];
    if (top && M) P0.mates.forEach(x => { const rem = Math.round(M.dist - (sent[x.id] || 0) - (walk[x.id] || 0)); if (rem > 0) walk[x.id] = (walk[x.id] || 0) + rem; });
    if (!top && !Object.keys(walk).length) return;
    Object.keys(walk).forEach(k => { sent[k] = (sent[k] || 0) + walk[k]; }); affSentSave(P0.key, sent);
    const cap = (affRule && affRule.walkMax) || Infinity, bodies = [], left = Object.assign({}, walk);
    do { const w = {}; Object.keys(left).forEach(k => { const v = Math.min(cap, left[k]); if (v > 0) w[k] = v; left[k] -= v; });
      bodies.push({ mountain: P0.mountain, walk: w, top: !!top && !bodies.length, mates: P0.mates.map(x => x.id) }); } while (Object.keys(left).some(k => left[k] > 0));
    if (leaving) { bodies.forEach(body => fetch(API + '/affinity', { method: 'POST', keepalive: true, headers: { Authorization: 'Bearer ' + acct.token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {})); return; }
    bodies.reduce((p, body) => p.then(() => api('/affinity', { json: body })), Promise.resolve()).then(() => refresh())
      .catch(() => { const s = affSentOf(P0.key); Object.keys(walk).forEach(k => { s[k] = Math.max(0, (s[k] || 0) - walk[k]); if (!trip) affAcc[k] = (affAcc[k] || 0) + walk[k]; }); affSentSave(P0.key, s); });   // 沒送成功：距離留著下次再送
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    mtClose();   // 同山遇見山友：切到背景就離開房間（回來時 tick 再連）
    affFlush(false, true);
    // 關掉遊戲：告訴伺服器這一趟我走到哪、預估幾點登頂（關著遊戲也照這個時間算登頂）
    const b = acct && !FAKE && teamProgress();
    if (b) fetch(API + '/team/sync', { method: 'POST', keepalive: true, headers: { Authorization: 'Bearer ' + acct.token, 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).catch(() => {});
  });
  const affTop = mid => { if (party && party.mountain === mid) affFlush(true); };
  // 按好友照片的愛心（看大圖的「我喜歡」）：伺服器判斷是不是好友的照片、同一張只算一次、每天上限
  const affLike = id => { if (acct && !FAKE) api('/affinity/like', { json: { photo: id } }).then(d => { if (d.counted) refresh(); }).catch(() => {}); };
  // 好感 Lv6 的專屬聊天：有這個獎勵的隊友在線、就在旁邊（MATE_NEAR 公尺內）
  function affNear(M, key){
    if (!M || !party || party.mountain !== M.id) return null;
    const me = G().st; if (!me) return null;
    return affMates(M.id).find(f => { const s = mates[f.id]; return SX.affHas(f.lv, key) && s && !s.off && s.mountain === M.id && Math.abs(s.dist - me.dist) < MATE_NEAR; }) || null;
  }
  // 好友名字旁的「♥ LvN」（Lv2 起愛心變粉紅）
  const affTag = f => f.aff ? `<button class="affTag${SX.affHas(f.aff.lv, 'heart') ? ' pink' : ''}" data-aff="${esc(f.id)}" aria-label="和${esc(f.name)}的好感度">♥ Lv${f.aff.lv}</button>` : '';
  // 點愛心：好感小卡（一起走了幾 km、一起登頂幾次、下一級還差多少、每一級的獎勵）
  function affCard(f){
    const a = f.aff, R = affRule, L = (R && R.lv) || [], top = a.next == null, base = L[a.lv - 1] || 0;
    const pct = top ? 100 : Math.max(0, Math.min(100, (a.pts - base) / Math.max(1, a.next - base) * 100));
    const mc = $('#mCard'); $('#modal').classList.add('on');
    mc.innerHTML = `<button class="cbtn sm mBack" id="afX">← 返回</button><h3>和${esc(f.name)}的好感</h3>
      <div class="affHead"><span class="affTag big${SX.affHas(a.lv, 'heart') ? ' pink' : ''}">♥ Lv${a.lv}</span><span>好感 <b>${a.pts}</b>${top ? '・已經是最高等級' : `・下一級還差 <b>${a.next - a.pts}</b>`}</span></div>
      <div class="dyBar"><i style="width:${pct}%"></i></div>
      <div class="affStats"><span>一起走了<b>${(a.km || 0).toFixed(1)} km</b></span><span>一起登頂<b>${a.tops || 0} 次</b></span>${R ? `<span>今天<b>+${a.today || 0}</b></span>` : ''}</div>
      ${affTopHtml(f)}
      <ul class="affList">${SX.AFF_REWARDS.map(r => `<li class="${r.lv <= a.lv ? 'on' : ''}"><i>Lv${r.lv}</i><span>${esc(r.text)}</span>${L[r.lv - 1] != null ? `<small>${L[r.lv - 1]}</small>` : ''}</li>`).join('')}</ul>
      ${R ? `<p class="tiny">怎麼增加：一起爬時一起走每 ${R.walkM / 1000} km +${R.walkPts}（每天最多 +${R.walkCap}）、一起登頂 +${R.top}（同一座山一天一次）、按對方照片的愛心 +${R.like}（每天最多 +${R.likeCap}）；每天每位好友最多 +${R.day}。刪除好友後好感會留著，再加回來接著算。</p>` : ''}`;
    MO.progress(mc);
    if (a.lv >= LV_TOP() && a.since) affAlbum(f);   // 最高等級：合照相簿從伺服器拿
    $('#afX').onclick = () => $('#modal').classList.remove('on');
  }
  function tick(){
    const M = G().M, st = G().st, climbing = M && st && $('#scrClimb.on');
    // 一起爬：連到隊伍房間，每 PARTY_STATE_MS 回報自己的進度
    if (party && climbing && M.id === party.mountain) {
      if (!pRoom) seedMates();   // 還沒連上房間：離線的隊友先照伺服器的這一趟進度放上去
      if (!pRoom) pRoom = room('party:' + party.id, d => {
        if (d.type === 'chat') { onTalk(d); return; }   // 爬山聊天泡泡
        if (d.type === 'hello') {
          if (d.now) skew = d.now - Date.now();
          sayMax = d.sayMax || sayMax;
          // 存起來的離線隊友最後進度（比伺服器那一趟的進度舊、或是別座山的就不用）
          (d.away || []).forEach(x => { const c = mates[x.id]; if (x.id !== acct.id && x.state && (!c || !c.seed || (x.state.mountain === party.mountain && x.state.t >= c.t))) mates[x.id] = Object.assign(stIn(x.state), { off: true }); });
          (d.people || []).forEach(x => { if (x.id !== acct.id && x.state) mates[x.id] = stIn(x.state); });
        }
        else if (d.type === 'state' && d.who.id !== acct.id) mates[d.who.id] = stIn(d.state);
        else if (d.type === 'cheer' && d.who.id !== acct.id) { toast(`${d.who.name} 幫你加油！體力 +5`, 2600); if (st) st.stam = Math.min(100, st.stam + 5); if (A().chime) A().chime(); }
        else if (d.type === 'leave' && d.who.id !== acct.id && d.off && d.state) { if (d.now) skew = d.now - Date.now(); mates[d.who.id] = Object.assign(stIn(d.state), { off: true }); }   // 隊友關掉遊戲：留著最後的進度，之後照估計走
        else if (d.type === 'leave' && d.who.id !== acct.id && mates[d.who.id] && !d.off && !d.stay) mates[d.who.id] = Object.assign({}, mates[d.who.id], { rest: true });   // 舊版伺服器：只知道他走了
        partyBox();
      });
      if (Date.now() - stateT >= PARTY_STATE_MS) { stateT = Date.now(); pRoom.send({ type: 'state', mountain: M.id, dist: sOut(M.id, st.dist), stam: st.stam, rest: !!(st.rest || st.sleep), pace: SX.game.awayPace(M) }); }
      affWalk(M, st);
    } else if (pRoom && !climbing) { affFlush(false); pRoom.close(); pRoom = null; mates = {}; affLastD = null; tLog = []; tOpen = false; tUnread = 0; }
    mtTick(M, st, climbing);   // 同山遇見山友
    partyBox(); hintTick(); invPop();
  }
  setInterval(tick, 1000);
  // ───────── 社交四項：好友送禮、隊伍每週目標、全服排行、好感最高等級的紀念日和合照相簿 ─────────
  // 次數規則（每天送幾件、週目標每人幾次、排行列幾名）只在伺服器，跟著資料回來；收到時給多少山幣在 data.js 的 SX.SOCIAL。
  // 舊伺服器沒有這些網址（回 404）：送禮鈕、相簿不出現，排行分頁寫「暫時看不到」，隊伍沒有目標那一塊
  const KEY_ANNIV = 'shanxing-anniv-v1';   // 跳過的紀念日小卡：{ 好友 id:第幾天 }
  let giftOk = null, giftSent = null, giftBusy = false, giftShown = {}, goalBusy = false, annSeen = load(KEY_ANNIV, {});
  const LV_TOP = () => SX.AFF_REWARDS.length;   // 好感最高等級（Lv10）
  const notFound = e => e && e.status === 404;
  // 視窗、讀取畫面、封面、山的卡片都沒開：可以跳收到禮物、紀念日這種小卡（不然等一下再看）
  const cardFree = () => { const L = $('#loading'); return !$('#modal').classList.contains('on') && !(L && !L.classList.contains('done')) && !$('#cover').classList.contains('on') && !$('#routeCard').classList.contains('on'); };
  const cardQ = [];
  function cardPump(){ if (!cardQ.length) return; if (!cardFree()) { setTimeout(cardPump, 1500); return; } cardQ.shift()(); }
  const cardPush = fn => { cardQ.push(fn); cardPump(); };
  async function giftPull(){
    if (!acct || giftBusy || giftOk === false) return; giftBusy = true;
    try {
      const d = await api('/gifts'); giftOk = true; giftSent = d.sent || giftSent;
      const fresh = (d.gifts || []).filter(g => !giftShown[g.id]);
      if (fresh.length) { fresh.forEach(g => giftShown[g.id] = 1); cardPush(() => giftRecv(fresh)); }
    } catch(e){ if (notFound(e)) giftOk = false; }
    finally { giftBusy = false; }
  }
  const giftRow = (icon, name, sub, btn) => `<div class="gOpt${btn === null ? ' off' : ''}"><i>${icon}</i><span>${name}<small>${sub}</small></span>${btn || ''}</div>`;
  // 收到禮物的小卡：按「收下」才真的收（伺服器回真的收下的那幾件，兩支手機不會收兩次）
  function giftRecv(list){
    const who = [...new Set(list.map(g => g.from_name || '山友'))], one = who.length === 1 ? list[0].frm : null;
    const mc = $('#mCard'); $('#modal').classList.add('on'); mc.scrollTop = 0;
    mc.innerHTML = `<h3>${who.length === 1 ? `${esc(who[0])}寄來${list.length === 1 ? '一份' : ` ${list.length} 份`}禮物` : `收到 ${list.length} 份禮物`}</h3>
      ${list.map(g => g.kind === 'card' && g.img ? `<div class="pol"><img src="${esc(g.img)}" alt=""><p>${esc(g.cap || '明信片')}・${esc(g.from_name || '山友')}寄的</p></div>`
        : g.kind === 'supply' ? `<div class="gList">${giftRow('🎒', '小補給', `${esc(g.from_name || '山友')}送的・${SX.SOCIAL.SUPPLY_COIN} ${SX.COIN.NAME}`)}</div>`
        : (t => t ? `<div class="gList">${giftRow(SX.game.trImg(t), `${esc(t.name)}（${t.rarity}）`, `${esc(g.from_name || '山友')}多出來的寶物送你`)}</div>` : '')(SX.TREASURES.find(t => t.id === g.item))).join('')}
      <div class="mBtns"><button class="cbtn go" id="gvOk">收下</button>${one && friends.some(f => f.id === one) ? '<button class="cbtn" id="gvBack">回送一份</button>' : ''}</div>`;
    const take = async () => {
      $('#gvOk').disabled = true; if ($('#gvBack')) $('#gvBack').disabled = true;
      try {
        const d = await api('/gifts/ack', { json: { ids: list.map(g => g.id) } });
        const got = SX.game.giftIn(list.filter(g => d.ids.includes(g.id)));
        if (got.length) { toast(got.join('、'), 3600); if (A().chime) A().chime(); }
        return true;
      } catch(e){ toast(e.message, 3000); $('#gvOk').disabled = false; if ($('#gvBack')) $('#gvBack').disabled = false; return false; }
    };
    $('#gvOk').onclick = async () => { if (await take()) { $('#modal').classList.remove('on'); cardPump(); } };
    if ($('#gvBack')) $('#gvBack').onclick = async () => { if (await take()) { const f = friends.find(x => x.id === one); if (f) giftCard(f); else $('#modal').classList.remove('on'); } };
  }
  // 送禮物視窗（好友資訊卡的「送禮物」）
  async function giftCard(f, mode){
    const mc = $('#mCard'); $('#modal').classList.add('on'); mc.scrollTop = 0;
    if (!giftSent) { mc.innerHTML = `<h3>送禮物給${esc(f.name)}</h3><div class="setRow">${MO.skeleton(3, 34)}</div>`; await giftPull(); if (!giftSent) { $('#modal').classList.remove('on'); toast('現在送不了禮物，晚點再試', 3000); return; } }
    const S = giftSent, dailyDone = S.daily.includes(f.id), tLeft = Math.max(0, S.max - S.treasure);
    if (mode === 'card') {   // 從相簿挑一張明信片
      const P = SX.game.giftPhotos().slice(0, 30);
      mc.innerHTML = `<button class="cbtn sm mBack" id="gfBack">← 返回</button><h3>挑一張明信片寄給${esc(f.name)}</h3>
        ${P.length ? `<div class="gPick">${P.map(p => `<button class="pol" data-gp="${p.i}"><img src="${esc(p.img)}" alt=""><p>${esc(p.cap || '')}</p></button>`).join('')}</div>` : '<p class="summitBig">相簿裡還沒有照片，爬山時拍一張吧。</p>'}`;
      $('#gfBack').onclick = () => giftCard(f);
      $$('[data-gp]').forEach(b => b.onclick = () => { const p = P.find(x => x.i === +b.dataset.gp); if (p) giftSend(f, { kind: 'card', img: p.img, cap: p.cap, item: p.mt }, b); });
      return;
    }
    const dups = SX.game.giftDups();
    mc.innerHTML = `<button class="cbtn sm mBack" id="gfX">← 返回</button><h3>送禮物給${esc(f.name)}</h3>
      <div class="gList">
        ${giftRow('🎒', '小補給', `${esc(f.name)}收到 ${SX.SOCIAL.SUPPLY_COIN} ${SX.COIN.NAME}（不用花你的${SX.COIN.NAME}）`, dailyDone ? null : '<button class="cbtn sm go" id="gfSup">送</button>')}
        ${giftRow('📮', '明信片', '從你的相簿挑一張寄給他', dailyDone ? null : '<button class="cbtn sm" id="gfCard">挑一張</button>')}
      </div>
      <p class="tiny gNote">${dailyDone ? `今天已經送過${esc(f.name)}了，明天再送。` : '小補給和明信片：每位好友每天選一樣送。'}</p>
      <h3 class="gH">送多出來的寶物</h3>
      <div class="gList">${dups.length ? dups.map(x => giftRow(SX.game.trImg(x.tr), `${esc(x.tr.name)}（${x.tr.rarity}）`, `你有 ${x.n} 件，送 1 件後還有 ${x.n - 1} 件`, tLeft ? `<button class="cbtn sm" data-gt="${x.tr.id}">送 1 件</button>` : null)).join('')
        : '<p class="tiny gNote">沒有多出來的寶物。同一件拿到兩件以上，多的才能送（第一件永遠留著）。</p>'}</div>
      <p class="tiny gNote">${tLeft ? `寶物每天最多送 ${S.max} 件（所有好友加起來），今天還能送 ${tLeft} 件。` : `今天的寶物送完了（每天 ${S.max} 件），明天再送。`}</p>`;
    $('#gfX').onclick = () => friendCard(f);
    if ($('#gfSup')) $('#gfSup').onclick = e => giftSend(f, { kind: 'supply' }, e.currentTarget);
    if ($('#gfCard')) $('#gfCard').onclick = () => giftCard(f, 'card');
    $$('[data-gt]').forEach(b => b.onclick = () => giftSend(f, { kind: 'treasure', item: b.dataset.gt }, b));
  }
  async function giftSend(f, g, btn){
    if (g.kind === 'treasure' && !SX.game.giftDups().some(x => x.tr.id === g.item)) return;   // 已經只剩一件了
    if (btn) btn.disabled = true;
    try {
      const d = await api('/gift', { json: Object.assign({ to: f.id }, g) });
      giftSent = d.sent || giftSent;
      if (g.kind === 'treasure') SX.game.giftOut(g.item);   // 伺服器收下了才從背包拿出來
      const what = g.kind === 'supply' ? '小補給' : g.kind === 'card' ? '明信片' : ((SX.TREASURES.find(t => t.id === g.item) || {}).name || '寶物');
      toast(`把${what}送給${f.name}了`, 2600); if (A().sparkle) A().sparkle();
      giftCard(f);
    } catch(e){ toast(e.message, 3200); if (btn) btn.disabled = false; if (e.status === 409) { giftSent = null; giftPull(); } }
  }
  // 隊伍每週目標：卡片上那一塊（人數不到伺服器的下限就沒有 goal）
  function goalHtml(T){
    const g = T && T.goal; if (!g) return '';
    const done = g.have >= g.need, name = id => id === acct.id ? '我' : ((T.members.find(x => x.id === id) || {}).name || '隊友');
    return `<div class="goal"><b>本週隊伍目標：一起登頂 ${g.need} 次</b><div class="dyBar"><i style="width:${Math.min(100, g.have / g.need * 100)}%"></i></div>
      <span>${done ? `達成了！${g.claimed ? `每人 ${SX.SOCIAL.GOAL_COIN} ${SX.COIN.NAME}已經收到` : '正在送獎勵…'}` : `目前 ${g.have}／${g.need}・還差 ${g.need - g.have} 次`}・週一早上重新開始</span><br>
      <span class="tiny">${g.per.map(x => `${esc(name(x.id))} ${x.n}`).join('・')}</span><br><span>達成：全隊每人 ${SX.SOCIAL.GOAL_COIN} ${SX.COIN.NAME}</span></div>`;
  }
  async function goalClaim(){
    const g = team && team.goal; if (!g || g.have < g.need || g.claimed || goalBusy) return; goalBusy = true;
    try {
      const d = await api('/team/goal/claim', { json: {} });
      if (team && team.goal) team.goal.claimed = true;
      if (d.granted) { SX.game.coinAdd(SX.SOCIAL.GOAL_COIN); (SX.game.notice || toast)(`隊伍本週目標達成！拿到 ${SX.SOCIAL.GOAL_COIN} ${SX.COIN.NAME}`, 4200); }
      renderFriends();
    } catch(e){} finally { goalBusy = false; }
  }
  // 全服排行分頁：登頂次數／奇遇次數（都是累積總數）
  let rankBy = 'summits';
  async function renderRank(){
    const body = $('#lobbyBody'); if (!body) return;
    const head = `<div class="seg">${[['summits', '登頂次數'], ['enc', '奇遇次數']].map(([k, t]) => `<button class="tab${rankBy === k ? ' on' : ''}" data-rk="${k}">${t}</button>`).join('')}</div>`;
    body.innerHTML = head + `<div class="setRow">${MO.skeleton(6, 28)}</div>`;
    const bind = () => $$('[data-rk]').forEach(b => b.onclick = () => { if (A().pop) A().pop(); rankBy = b.dataset.rk; renderRank(); });
    bind();
    const by = rankBy, unit = '次';
    try {
      await report();   // 先把自己最新的次數送上去，名次才是現在的
      const d = await api('/rank?by=' + by);
      if (tab !== 'rank' || by !== rankBy) return;
      body.innerHTML = head + `<div class="setRow"><h4>全服${by === 'enc' ? '奇遇' : '登頂'}排行</h4>
        ${d.top.length ? d.top.map(x => `<div class="rankRow${x.me ? ' me' : ''}"><i>${x.rank}</i><b>${esc(x.name)}${x.me ? '（我）' : ''}</b><span>${x.n.toLocaleString('en-US')} ${unit}</span></div>`).join('') : '<p>還沒有人排上。</p>'}
        <p class="tiny">前 ${d.max} 名。大約每 ${Math.round(d.every / 60000)} 分鐘更新一次。</p></div>
        <div class="rankMe"><i>${d.me.rank ? `第 ${d.me.rank.toLocaleString('en-US')} 名` : '還沒排上'}</i><b>${esc(acct.name)}（我）</b><span>${(d.me.n || 0).toLocaleString('en-US')} ${unit}</span></div>`;
      bind();
    } catch(e){
      if (tab !== 'rank') return;
      body.innerHTML = head + `<div class="setRow"><p>${notFound(e) ? '排行暫時看不到，過幾天再來看看。' : esc(e.message)}</p></div>`; bind();
    }
  }
  // 好感最高等級：紀念日（成為好友那天、第一次一起登頂、到 Lv10 那天、下一個紀念日）和合照相簿
  const twDayNo = t => Math.floor((t + 8 * 3600e3) / 864e5);   // 台灣日期的第幾天（算「成為好友第幾天」）
  const dayText = s => { const d = new Date(typeof s === 'number' ? s + 8 * 3600e3 : s + 'T00:00:00Z'); return `${d.getUTCFullYear()}/${d.getUTCMonth() + 1}/${d.getUTCDate()}`; };
  // 今天是不是紀念日、下一個紀念日：每 SX.SOCIAL.ANNIV_DAYS 天一次，加上每年成為好友的那一天
  function annOf(since, t = Date.now()){
    const days = twDayNo(t) - twDayNo(since), a = new Date(since + 8 * 3600e3), n = new Date(t + 8 * 3600e3);
    const yrs = n.getUTCFullYear() - a.getUTCFullYear(), sameMD = n.getUTCMonth() === a.getUTCMonth() && n.getUTCDate() === a.getUTCDate();
    const today = days > 0 && sameMD && yrs > 0 ? `${yrs} 週年` : days > 0 && days % SX.SOCIAL.ANNIV_DAYS === 0 ? `${days} 天` : null;
    let ny = Date.UTC(n.getUTCFullYear(), a.getUTCMonth(), a.getUTCDate()); if (twDayNo(ny - 8 * 3600e3) <= twDayNo(t)) ny = Date.UTC(n.getUTCFullYear() + 1, a.getUTCMonth(), a.getUTCDate());
    const toY = twDayNo(ny - 8 * 3600e3) - twDayNo(t), toH = SX.SOCIAL.ANNIV_DAYS - days % SX.SOCIAL.ANNIV_DAYS;
    const next = toY <= toH ? { name: `好友 ${new Date(ny).getUTCFullYear() - a.getUTCFullYear()} 週年`, left: toY } : { name: `好友 ${days + toH} 天`, left: toH };
    return { days, today, next };
  }
  // 打開遊戲（好友清單拿回來）時：今天是最高等級好友的紀念日，跳一張小卡（同一天只跳一次）
  function annCheck(){
    friends.filter(f => f.aff && f.aff.lv >= LV_TOP() && f.aff.since).forEach(f => {
      const a = annOf(f.aff.since); if (!a.today || annSeen[f.id] === a.days) return;
      annSeen[f.id] = a.days; store(KEY_ANNIV, annSeen);
      cardPush(() => { const mc = $('#mCard'); $('#modal').classList.add('on');
        mc.innerHTML = `<h3>今天是紀念日</h3><p class="summitBig">今天是你和${esc(f.name)}成為好友<br><b>${a.today}</b><br>謝謝一路上有彼此。</p>
          <div class="mBtns"><button class="cbtn go" id="anOk">好</button><button class="cbtn" id="anSee">看合照相簿</button></div>`;
        $('#anOk').onclick = () => { $('#modal').classList.remove('on'); cardPump(); };
        $('#anSee').onclick = () => affCard(f); });
    });
  }
  // 好感卡最高等級多兩塊：先畫紀念日、相簿骨架，再去伺服器拿合照清單
  function affTopHtml(f){
    const a = f.aff; if (!a || a.lv < LV_TOP() || !a.since) return '';
    const n = annOf(a.since);
    return `<div class="setRow affAnn"><h4>我們的紀念日</h4><ul class="annList">
        <li><span>成為好友</span><small>${dayText(a.since)}・已經 ${n.days} 天</small></li>
        <li id="annFirst" hidden></li>
        ${a.lv10 ? `<li><span>一輩子的山友（Lv${LV_TOP()}）</span><small>${dayText(a.lv10)}</small></li>` : ''}
        <li><span>下一個：${n.next.name}</span><small>還有 ${n.next.left} 天</small></li></ul></div>
      <div class="setRow affAlbum"><h4>合照相簿 <small class="tiny" id="albN"></small></h4><div id="albBody">${MO.skeleton(2, 60)}</div></div>`;
  }
  const duoPol = (x, big) => `<button class="pol duoPol${big ? ' big' : ''}" data-alb="${esc(x.day)}|${esc(x.mountain)}"><div class="duoPh"><i></i><i></i></div><p>${esc(mName(x.mountain))}・${esc(dayText(x.day).replace(/^\d+\//, ''))}</p></button>`;
  async function affAlbum(f){
    try {
      const d = await api('/friends/album?id=' + encodeURIComponent(f.id)), box = $('#albBody'); if (!box) return;
      if (d.first && $('#annFirst')) { const li = $('#annFirst'); li.hidden = false; li.innerHTML = `<span>第一次一起登頂（${esc(mName(d.first.mountain))}）</span><small>${dayText(d.first.day)}</small>`; }
      $('#albN').textContent = d.album.length ? `${d.album.length} 張` : '';
      box.innerHTML = d.album.length ? `<div class="duo">${d.album.map(x => duoPol(x)).join('')}</div><p class="tiny">點一張看大圖。</p>` : `<p>下次和${esc(f.name)}一起登頂，就會多一張合照。</p>`;
      $$('[data-alb]').forEach(b => b.onclick = () => { const [day, mountain] = b.dataset.alb.split('|'); if (A().pop) A().pop();
        $('#mCard').innerHTML = `<button class="cbtn sm mBack" id="albX">← 返回</button><h3>和${esc(f.name)}的合照</h3>${duoPol({ day, mountain }, true)}<p class="summitBig">${dayText(day)}・一起登頂${esc(mName(mountain))}</p>`;
        $('#albX').onclick = () => affCard(f); });
    } catch(e){ const box = $('#albBody'); if (box) { if (notFound(e)) box.closest('.setRow').remove(); else box.innerHTML = `<p>${esc(e.message)}</p>`; } }
  }
  // 每分鐘回報一次：在爬哪座山、累積距離、登頂次數（好友列表與週排行用）
  let myWeek = 0, ulSent = '';
  function report(){
    if (!acct || !SX.game) return Promise.resolve();
    const M = G().M, st = G().st, climbing = M && st && $('#scrClimb.on');
    const body = { walked: Math.round(SX.game.stats().walked || 0), summits: SX.game.summits(), enc: SX.game.encTotal ? SX.game.encTotal() : undefined };   // enc：全服排行的奇遇總次數
    const ul = SX.game.teamUnlocks ? JSON.stringify(SX.game.teamUnlocks()) : ulSent; if (ul !== ulSent) body.unlocks = JSON.parse(ul);   // 我能爬哪幾座山（好友跟隨選山用）：有變才送
    // 現在在哪座山：看著登山畫面就是那座；在地圖、大廳時是還在路上的那座（沒有就清掉，好友那邊不會一直看到上一座山）
    const tr = climbing ? M.id : SX.game.onTrail ? SX.game.onTrail() : undefined;
    if (tr !== undefined) { body.mountain = tr; body.dist = tr ? Math.round(sOut(tr, climbing ? st.dist : G().SV.prog[tr].dist)) : 0; }
    return api('/me', { json: body }).then(d => { myWeek = d.week || 0; if (body.unlocks) ulSent = ul; }).catch(() => {});
  }
  setInterval(report, REPORT_MS);

  // ───────── 雲端存檔：有帳號就每 3 分鐘、離開畫面時備份一次（不含照片圖檔）─────────
  let lastSaved = '';
  function cloudSave(keep){
    if (!acct || !SX.game || FAKE) return;
    const txt = SX.game.getSave(); if (txt === lastSaved || txt.length > 390 * 1024) return;
    lastSaved = txt;
    fetch(API + '/save', { method: 'POST', headers: { Authorization: 'Bearer ' + acct.token, 'Content-Type': 'application/json' }, body: txt, keepalive: !!keep && txt.length < 60000 }).catch(() => { lastSaved = ''; });
  }
  setInterval(() => cloudSave(false), 180000);
  document.addEventListener('visibilitychange', () => { if (document.hidden) cloudSave(true); });
  async function offerCloudLoad(){
    try {
      const d = await api('/save'); if (!d.data) { toast('雲端沒有存檔，從現在開始會自動備份'); return; }
      if (confirm(`雲端有 ${new Date(d.updated).toLocaleString('zh-TW')} 的存檔，要載入嗎？\n（會取代這支手機的進度，照片不會搬過來）`)) SX.game.applySave(d.data);
    } catch(e){ toast(e.message, 3000); }
  }
  // 不在大廳時：每 45 秒拿一次隊伍和邀請（在大廳時跟著 refresh）。一起爬而且有隊友沒在登山畫面上：好友清單也一起拿，他在不在線才不會過期
  setInterval(() => { if (!acct || $('#scrLobby.on')) return; party && party.mates.some(x => !mateLive(x.id)) ? refresh() : teamFetch(); }, 45000);

  // ───────── 共享照片：上傳、500 m 照片牆、檢舉 ─────────
  function uploadPhoto(canvas, rec){
    if (!acct) { toast('照片存在手機裡；到山友大廳建帳號，上傳的照片才會分享給山友', 3600); return; }
    canvas.toBlob(async blob => {
      if (!blob) return;
      try {
        const q = `?mountain=${encodeURIComponent(rec.mountainId)}&m=${Math.round(sOut(rec.mountainId, rec.m))}&alt=${rec.alt}${rec.cap ? `&caption=${encodeURIComponent(rec.cap)}` : ''}${rec.shot ? `&shot=${rec.shot}` : ''}`;
        await api('/photos' + q, { method: 'POST', body: blob, headers: { 'Content-Type': 'image/jpeg' } });
        toast('照片送出了，審核通過後，走到這一段的山友就看得到', 3600);
      } catch(e){ if (e.data && e.data.pause) { pause = e.data.pause; if (SX.game && SX.game.photoPause) return SX.game.photoPause(); } toast('分享沒成功：' + e.message, 3600); }
    }, 'image/jpeg', 0.75);
  }
  // 拍照視窗裡「其他山友在這一段拍的」：跟伺服器拿；整塊放在 .svWall 裡（沒有照片時是空的），視窗往下拉會重新拿
  async function fillWall(mountainId, mark, root){
    if (!acct || !root) return;
    let box = root.querySelector('.svWall');
    if (!box) { box = document.createElement('div'); box.className = 'svWall'; const at = root.querySelector('.mBtns'); at ? root.insertBefore(box, at) : root.appendChild(box); }
    box.dataset.mt = mountainId; box.dataset.mark = mark;
    box.innerHTML = MO.skeletonGrid(2);
    try {
      const L = (await bandPhotos(mountainId, Math.max(0, Math.ceil(mark / 500) - 1))).filter(p => p.status === 'ok' && p.owner !== acct.id);
      if (!box.isConnected) return;
      const mt = SX.M[mountainId], where = mt && mark >= mt.dist ? '山頂' : `${mark - 500}–${mark} m`;
      box.innerHTML = L.length ? `<h3>其他山友在這一段拍的</h3><div class="grid">${L.map(p => `<div class="pol${likedOf('s:' + p.id)}" data-pv-t="${esc(`${mName(mountainId)}・${where}`)}" data-pv-s="${esc(`${p.by || '山友'}・海拔 ${p.alt} m${p.shot ? `・${shotTxt(p.shot)}` : ''}`)}" data-like="s:${esc(p.id)}"><img src="${photoUrl(p.id)}" loading="lazy"><p>${esc(p.by || '山友')}・${p.alt} m <button class="repBtn" data-rep="${p.id}">檢舉</button></p></div>`).join('')}</div>` : '';
      box.querySelectorAll('[data-rep]').forEach(b => b.onclick = async () => { if (!confirm('這張照片不恰當，要檢舉嗎？')) return; try { await api(`/photos/${b.dataset.rep}/report`, { method: 'POST' }); b.textContent = '已檢舉'; b.disabled = true; } catch(e){ toast(e.message); } });
    } catch(e){ if (box.isConnected) box.innerHTML = ''; }
  }

  // ───────── 走到那裡看照片：登山時跟伺服器拿這座山審核通過的照片（伺服器本來就有的兩種清單）─────────
  // spotBands：這座山哪幾個 500 公尺區段有照片（區段＝離登山口公尺數 ÷ 500 取整數）；spotList：某一段的照片（不含自己的），拿過的記 10 分鐘
  const SPOT_KEEP = 10 * 60e3, spotMemo = {};
  // 伺服器的區段是舊長度的 500 公尺（band＝舊公尺 ÷ 500）；這裡回的區段一律是遊戲（真實長度）的 500 公尺：伺服器那一段蓋到的遊戲區段都算有
  const SEG = 500;
  const bandsIn = (id, b) => { const a = Math.floor(sIn(id, b * SEG) / SEG), z = Math.floor(Math.max(0, sIn(id, (b + 1) * SEG) - 0.01) / SEG), o = []; for (let k = a; k <= z; k++) o.push(k); return o; };
  const bandsOut = (id, b) => { const a = Math.floor(sOut(id, b * SEG) / SEG), z = Math.floor(Math.max(0, sOut(id, (b + 1) * SEG) - 0.01) / SEG), o = []; for (let k = a; k <= z; k++) o.push(k); return o; };
  function spotBands(mountainId){
    if (!acct) return Promise.resolve(null);
    return api(`/photos?mountain=${encodeURIComponent(mountainId)}`).then(d => new Set([].concat(...(d.photos || []).filter(r => r.n > 0).map(r => bandsIn(mountainId, +r.band))))).catch(() => null);
  }
  // 某一段（遊戲的區段）的照片：跟伺服器拿蓋到這一段的舊區段，照片位置換成遊戲公尺，只留這一段裡的
  function bandPhotos(mountainId, band){
    return Promise.all(bandsOut(mountainId, band).map(b => api(`/photos?mountain=${encodeURIComponent(mountainId)}&band=${b}`).then(d => d.photos || [])))
      .then(Ls => [].concat(...Ls).map(p => Object.assign({}, p, { m: sIn(mountainId, +p.m || 0) })).filter(p => Math.floor(p.m / SEG) === band));
  }
  function spotList(mountainId, band){
    const k = mountainId + ':' + band, o = spotMemo[k];
    if (o && Date.now() - o.at < SPOT_KEEP) return o.p;
    const pr = bandPhotos(mountainId, band)
      .then(L => L.filter(p => p.status === 'ok' && acct && p.owner !== acct.id).map(p => Object.assign({}, p, { url: photoUrl(p.id) })))
      .catch(() => { delete spotMemo[k]; return []; });
    spotMemo[k] = { at: Date.now(), p: pr };
    return pr;
  }
  const reportPhoto = id => api(`/photos/${encodeURIComponent(id)}/report`, { method: 'POST' });
  const thankPhoto = id => api(`/photos/${encodeURIComponent(id)}/thanks`, { method: 'POST' });   // 看大圖按「謝謝分享」：伺服器只記人數，每週小卡告訴拍照的人
  // 實景照片：打開拍立得牆看到的照片記「看過」；photoStats：上週我的照片幾位看過、幾位喜歡，和我拿到的開拓者
  // 舊伺服器沒有這兩個端點：失敗就安靜不理（photoStats 回 null）。photoRule：伺服器回的「一格幾公尺、季節」，拍立得牆照這個寫季節空缺
  let photoRule = null, pause = null;   // pause：暫停上傳（伺服器回的 { until 到期, state 申訴狀態, max 申訴最多幾個字 }；沒有是 null）
  const photosSeen = ids => acct && ids.length ? api('/photos/seen', { json: { ids } }).catch(() => null) : Promise.resolve(null);
  const deleteMine = id => api(`/photos/${encodeURIComponent(id)}`, { method: 'DELETE' }).then(() => myPhotos());   // 沒通過的照片，自己從「我上傳的照片」拿掉
  const photoAppeal = text => api('/photos/appeal', { json: { text } }).then(() => { if (pause) pause.state = 'appeal'; });
  // 本週山景（鼓勵分享④）：主人最近選的山友照片（沒帳號也拿得到）；沒有選、或舊伺服器沒有這個網址就回 null
  const featured = () => api('/photos/featured').then(d => d && d.photo ? d : null).catch(() => null);
  const photoStats = () => acct ? api('/photos/stats').then(d => { if (d && d.slot && d.seasons) photoRule = { slot: d.slot, seasons: d.seasons }; if (d && 'pause' in d) pause = d.pause; return d && d.week ? d : null; }).catch(() => null) : Promise.resolve(null);

  // ───────── 管理金鑰（照片審核、山屋整修都用這一份）─────────
  // 第一次用時問一次、存在這支手機；伺服器說不對就清掉。存了金鑰的手機＝開發者的手機（整修中不擋，見 js/maint.js）
  function adminKey(){
    let k = load(KEY_ADMIN, '');
    if (!k) { k = (prompt('輸入管理金鑰（在 server\\.dev.vars 裡的 ADMIN_KEY）') || '').trim(); if (k) store(KEY_ADMIN, k); }
    return k;
  }
  // 金鑰只送一次去換通行碼（放標頭，不放網址）；之後的管理動作都帶通行碼，過期了自動再換
  let admTok = null;
  async function adminToken(){
    if (admTok && admTok.until > Date.now()) return admTok.t;
    const k = adminKey(); if (!k) throw new Error('沒有輸入管理金鑰');
    const r = await fetch(API + '/admin/session', { method: 'POST', headers: { 'X-Admin-Key': k } }), d = await r.json().catch(() => ({}));
    if (r.status === 403) { store(KEY_ADMIN, null); throw new Error('管理金鑰不對'); }
    if (!r.ok || !d.token) throw new Error(d.error || `沒成功（${r.status}）`);
    admTok = { t: d.token, until: Date.now() + d.ttl / 2 };
    return admTok.t;
  }
  // url：完整網址（管理用的網址，或審核中的照片圖檔）
  async function adminFetch(url, opt = {}){
    const go = async () => { const h = { 'X-Admin-Token': await adminToken() }; if (opt.json !== undefined) h['Content-Type'] = 'application/json';
      return fetch(url, { method: opt.method || (opt.json !== undefined ? 'POST' : 'GET'), headers: h, body: opt.json !== undefined ? JSON.stringify(opt.json) : undefined }); };
    let r = await go();
    if (r.status === 403 && admTok) { admTok = null; r = await go(); }
    return r;
  }
  async function adminApi(path, opt = {}){
    const r = await adminFetch(API + '/admin' + path, opt);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || `沒成功（${r.status}）`);
    return d;
  }
  const isAdminDevice = () => !!load(KEY_ADMIN, '');

  // ───────── 照片審核（開發者選項裡）─────────
  async function review(status = 'pending'){
    if (!adminKey()) return;
    const mc = $('#mCard'); $('#modal').classList.add('on'); mc.innerHTML = '<h3>照片審核</h3><p>讀取中…</p>';
    try {
      const D = await adminApi(`/photos?status=${status}`), L = D.photos || [], RS = D.reasons || null;   // reasons：退回的原因（伺服器的審核規則）；舊伺服器沒有，就照舊只有「隱藏」
      const post = (path, body) => adminFetch(`${API}/admin/${path}`, { json: body });
      const tabs = `<div class="mBtns"><button class="cbtn sm" data-st="pending">待審核</button><button class="cbtn sm" data-st="ok">已公開</button><button class="cbtn sm" data-st="reported">被檢舉</button><button class="cbtn sm" data-st="hidden">${RS ? '已退回' : '已隱藏'}</button>${RS ? `<button class="cbtn sm" data-st="appeal">申訴${D.appeals ? ' ' + D.appeals : ''}</button>` : ''}</div>`;
      if (status === 'appeal') {   // 申訴：暫停上傳的人寫來的話
        const A = (await adminApi('/appeals')).appeals || [];
        const md = t => { const x = new Date(t + 8 * 3600e3); return `${x.getUTCMonth() + 1}/${x.getUTCDate()}`; };
        mc.innerHTML = `<h3>照片審核</h3>${tabs}${A.length ? A.map(a => `<div class="revRow" data-p="${esc(a.player)}"><div><b>${esc(a.by || '山友')}</b>・最近退回 ${a.rejects} 張・暫停到 ${md(a.until)}<p class="revAp">「${esc(a.appeal || '')}」</p>
          <div class="mBtns"><button class="cbtn go sm" data-ap="lift">解除</button><button class="cbtn sm" data-ap="keep">維持</button></div></div></div>`).join('') : '<p class="summitBig">沒有申訴。</p>'}
          <div class="mBtns"><button class="cbtn" id="revX">← 返回</button></div>`;
        mc.querySelectorAll('[data-ap]').forEach(b => b.onclick = async () => { const row = b.closest('.revRow'); if ((await post(`appeal/${row.dataset.p}`, { action: b.dataset.ap })).ok) row.remove(); else toast('沒成功'); });
      } else {
        mc.innerHTML = `<h3>照片審核</h3>${tabs}
        ${L.length ? L.map(p => `<div class="revRow" data-id="${p.id}"><img alt=""><div><b>${esc(mName(p.mountain))}</b>・${p.alt} m・${esc(p.by || '')}${p.shot ? `・${shotTxt(p.shot)}` : ''}${p.reports ? `・檢舉 ${p.reports}` : ''}${p.reason && RS && RS[p.reason] ? `<br>退回：${esc(RS[p.reason])}` : ''}${p.feat ? '<br><b class="revFeat">現在的本週山景</b>' : ''}
          ${p.caption ? `<p class="revCap">「${esc(p.caption)}」${RS ? ' <button class="revCut" data-cut>拿掉這句話</button>' : ''}</p>` : ''}
          <div class="mBtns"><button class="cbtn go sm" data-a="ok">通過</button>${RS ? '<button class="cbtn sm" data-why>退回 ▾</button>' : '<button class="cbtn sm" data-a="hidden">隱藏</button>'}<button class="cbtn red sm" data-a="delete">刪除</button>${status === 'ok' ? `<button class="cbtn sm" data-feat="${p.feat ? 'off' : 'on'}">${p.feat ? '取消本週山景' : '選為本週山景'}</button>` : ''}</div>
          ${RS ? `<div class="revWhy" hidden><p>退回的原因（上傳的人會看到）</p>${Object.entries(RS).map(([c, t]) => `<button class="revChip" data-a="hidden" data-r="${esc(c)}">${esc(t)}</button>`).join('')}</div>` : ''}</div></div>`).join('') : '<p class="summitBig">沒有要處理的照片。</p>'}
        <div class="mBtns"><button class="cbtn" id="revX">← 返回</button></div>`;
        // 圖檔帶通行碼去拿（審核中的照片外人看不到），拿到再放進畫面
        mc.querySelectorAll('.revRow[data-id] > img').forEach(async im => { try { const r = await adminFetch(`${API}/photo/${im.parentNode.dataset.id}`); if (r.ok) { im.onload = () => URL.revokeObjectURL(im.src); im.src = URL.createObjectURL(await r.blob()); } } catch(e){} });
        mc.querySelectorAll('.revRow [data-a]').forEach(b => b.onclick = async () => {
          const row = b.closest('.revRow');
          if ((await post(`photo/${row.dataset.id}`, { status: b.dataset.a, reason: b.dataset.r })).ok) row.remove(); else toast('沒成功');
        });
        // 本週山景：選了之後地圖上放一週（伺服器 PHOTO.FEATURE_DAYS），再選別張就換成那張
        mc.querySelectorAll('[data-feat]').forEach(b => b.onclick = async () => {
          const r = await adminFetch(`${API}/admin/featured/${b.closest('.revRow').dataset.id}`, { method: b.dataset.feat === 'on' ? 'POST' : 'DELETE' });
          if (r.ok) { toast(b.dataset.feat === 'on' ? '選好了，地圖上會放一週' : '取消了'); review('ok'); } else toast((await r.json().catch(() => ({}))).error || '沒成功');
        });
        mc.querySelectorAll('[data-why]').forEach(b => b.onclick = () => { const w = b.closest('.revRow').querySelector('.revWhy'); w.hidden = !w.hidden; });
        mc.querySelectorAll('[data-cut]').forEach(b => b.onclick = async () => { if ((await post(`photo/${b.closest('.revRow').dataset.id}`, { cut: true })).ok) b.closest('.revCap').remove(); else toast('沒成功'); });
      }
      mc.querySelectorAll('[data-st]').forEach(b => b.onclick = () => review(b.dataset.st));
      $('#revX').onclick = () => $('#modal').classList.remove('on');
    } catch(e){ mc.innerHTML = `<h3>照片審核</h3><p>${esc(e.message)}</p><div class="mBtns"><button class="cbtn" id="revX">← 返回</button></div>`; $('#revX').onclick = () => $('#modal').classList.remove('on'); }
  }

  // ───────── 推播通知：設定頁的「通知」開關 ─────────
  // 開關狀態只存在這裡（KEY_PUSH）；關掉遊戲時把「登山客快到山頂的時間」告訴伺服器，排程到時間就推播
  const KEY_PUSH = 'shanxing-push-v1';
  let pushOn = !!load(KEY_PUSH, false);
  const b64u8 = s => { const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)); return Uint8Array.from(b, c => c.charCodeAt(0)); };
  // 通知被拒絕時，怎麼到手機設定重新打開
  const PUSH_DENIED_HELP = (ios, home) => ios
    ? '通知被關掉了，手機不會再問。要打開：iPhone「設定」→「通知」→ 找到「森呼吸」→ 允許通知，再回來打開這個開關'
    : '通知被封鎖了，手機不會再問。要打開：點網址列左邊的鎖頭（或「⋮」→ 網站設定）→ 通知 → 允許，再回來打開這個開關';
  // 允許視窗被關掉、沒有選（permission 還是 default）：手機下次還會再問，不是被封鎖
  const PUSH_DISMISSED = '這次沒有允許，下次打開開關時還會再問一次';
  // 跳出允許視窗：新版瀏覽器回傳 Promise，舊版 Safari 只會呼叫 callback，兩種都接
  const askPermission = () => new Promise(res => {
    const p = Notification.requestPermission(res);
    if (p && p.then) p.then(res, () => res(Notification.permission));
  });
  async function pushSet(on){
    if (!acct) throw new Error('先到山友大廳取個暱稱建帳號，才能收通知');
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent), home = window.matchMedia && matchMedia('(display-mode: standalone)').matches;
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window))
      throw new Error(ios && !home ? 'iPhone 要先按分享 →「加入主畫面」，從主畫面打開遊戲才能收通知' : '這個瀏覽器不支援通知');
    // 要開：先在按下的這一刻跳出允許視窗（iPhone 規定要緊接著點擊；先等別的東西會卡住）
    // 之前按過「不允許」，手機不會再問，只能到設定裡打開：直接說明步驟
    if (on && Notification.permission === 'denied') throw new Error(PUSH_DENIED_HELP(ios, home));
    const asked = on ? askPermission() : null;
    // 用 getRegistration（馬上回答），不用 serviceWorker.ready（背景程式沒裝好時會永遠等下去）
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) throw new Error('遊戲還在準備，關掉重開再試一次');
    let sub = await reg.pushManager.getSubscription();
    if (!on) {
      if (sub) { await api('/push/sub', { method: 'DELETE', json: { endpoint: sub.endpoint } }).catch(() => {}); await sub.unsubscribe().catch(() => {}); }
      pushOn = false; store(KEY_PUSH, false); return false;
    }
    const ans = await asked;
    if (ans === 'denied') throw new Error(PUSH_DENIED_HELP(ios, home));
    if (ans !== 'granted') throw new Error(PUSH_DISMISSED);
    const key = await api('/push/key').then(d => d.key).catch(() => null); if (!key) throw new Error('通知服務還沒準備好，晚點再試');
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u8(key) });
    await api('/push/sub', { json: { endpoint: sub.endpoint } });
    pushOn = true; store(KEY_PUSH, true); return true;
  }
  function sendEta(leaving){
    if (!acct || !pushOn || FAKE) return;
    const e = leaving && SX.game && SX.game.summitEta ? SX.game.summitEta() : null;
    fetch(API + '/eta', { method: 'POST', keepalive: true, headers: { Authorization: 'Bearer ' + acct.token, 'Content-Type': 'application/json' }, body: JSON.stringify(e || { at: null }) }).catch(() => {});
  }
  document.addEventListener('visibilitychange', () => sendEta(document.hidden));

  // 下拉更新：好友分頁（好友、邀請）、帳號分頁（我上傳的照片）、拍照視窗裡的山友照片牆，都是跟伺服器拿的
  { const lb = $('#lobbyBody'); if (lb) MO.pull(lb, () => !!acct && (tab === 'friends' || tab === 'me'), () => tab === 'me' ? myPhotos() : refresh()); }
  { const mc = $('#mCard'); if (mc) MO.pull(mc, () => !!acct && !!mc.querySelector('.svWall') && $('#modal').classList.contains('on'), () => { const w = mc.querySelector('.svWall'); return w && fillWall(w.dataset.mt, +w.dataset.mark, mc); }); }
  // ───────── 熱門山每日入園名額 ─────────
  // 哪幾座山有名額、每天幾個，只寫在伺服器（server/src/index.js 的 QUOTA）；這裡跟 GET /quota 拿，快取 QUOTA_MS
  // 出發時登記一個名額（POST /quota/claim）：同一天同一座山再出發不多算。連不上伺服器就照樣出發，之後再補送（只補今天的）
  const QUOTA_MS = 60000, QUOTA_WAIT = 4000, KEY_QLATE = 'shanxing-quota-late-v1';
  let quota = null, quotaAt = 0, quotaP = null;   // quota：{ day, quotas:[{ id, name, cap, used, peaks }], mine:[名額代號] }
  const twDay = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);   // 台灣日期（只用來丟掉不是今天的補送）
  const withWait = p => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('連不上伺服器')), QUOTA_WAIT))]);
  function quotaLoad(fresh){
    if (quota && !fresh && Date.now() - quotaAt < QUOTA_MS) return Promise.resolve(quota);
    if (!quotaP) quotaP = withWait(api('/quota')).then(d => { quota = d; quotaAt = Date.now(); quotaLate(); return d; }).catch(() => quota).finally(() => { quotaP = null; });
    return quotaP;
  }
  const quotaOf = id => quota && (quota.quotas || []).find(q => q.peaks.includes(id)) || null;
  // 卡片用：這座山有名額的話回 { name, cap, used, mine, full }；沒有名額（或還沒拿到名額表）回 null
  function quotaInfo(id){
    const q = quotaOf(id); if (!q) return null;
    const mine = (quota.mine || []).includes(q.id);
    return { name: q.name, cap: q.cap, used: q.used, mine, full: !mine && q.used >= q.cap };
  }
  // 出發前登記：{ ok }（可以出發，包含連不上時先放行）／{ full }（今天滿了）／{ needAcct }（還沒有暱稱帳號）
  async function quotaClaim(id){
    if (!quotaOf(id)) { await quotaLoad(); if (!quotaOf(id)) return { ok: true }; }   // 不是有名額的山（或拿不到名額表）：直接出發
    const q = quotaOf(id);
    if ((quota.mine || []).includes(q.id)) return { ok: true };
    if (!acct) return { needAcct: true };
    try {
      const d = await withWait(api('/quota/claim', { json: { mountain: id } }));
      q.used = Math.max(q.used, d.used || 0);
      if (d.full) return { full: true };
      if (!quota.mine) quota.mine = [];
      if (!quota.mine.includes(q.id)) quota.mine.push(q.id);
      return { ok: true };
    } catch(e){
      // 連不上：先出發，記下來之後補送（best effort）
      const late = load(KEY_QLATE, []).filter(x => x.day === twDay()); late.push({ m: id, day: twDay() }); store(KEY_QLATE, late);
      return { ok: true, offline: true };
    }
  }
  // 補送離線時出發的登記：拿到名額表（表示連得上）時送；昨天以前的直接丟掉
  function quotaLate(){
    const late = load(KEY_QLATE, []); if (!late.length || !acct) return;
    store(KEY_QLATE, null);
    late.filter(x => x.day === twDay()).forEach(x => api('/quota/claim', { json: { mountain: x.m, day: x.day } }).catch(() => {}));
  }
  // 還沒有帳號的人要爬有名額的山：取個暱稱就好（跟大廳一樣的帳號）
  async function quickRegister(name){ return register(name); }

  let memoTopsP = null;
  function memoTops(){
    if (!acct) return Promise.resolve(null);
    return memoTopsP || (memoTopsP = api('/memo/tops').then(d => Array.isArray(d.tops) ? d.tops : null).catch(() => (memoTopsP = null)));   // 這次打開遊戲只問一次；失敗了下次再問
  }
  SX.social = { open, close, frClose, uploadPhoto, fillWall, spotBands, spotList, reportPhoto, thankPhoto, photosSeen, shotTxt, photoStats, featured, photoUrl, get photoRule(){ return photoRule; }, get photoPause(){ return pause && pause.until > Date.now() ? pause : null; }, photoAppeal, deleteMine, review, adminApi, isAdminDevice, pushSet, get pushOn(){ return pushOn; }, get acct(){ return acct; }, get party(){ return party; }, partySize, openInvite,
    teamBlock, teamTop, teamGear, gearHelp,   // 好友跟隨：在隊伍裡不能自己出發別座山的原因、登頂了告訴伺服器
    strangerCard,         // 同山遇見山友：登山畫面點了他
   
    memoTops,   // 回憶錄：以前和誰一起登頂（舊伺服器沒有這個網址、沒帳號、連不上：回 null，回憶錄照舊只排手機裡的）
    affMates, affTop, affLike, affNear,   // 好友好感度：同隊好友的等級、登頂回報、按照片愛心、休息時旁邊的好友
    quotaLoad, quotaInfo, quotaClaim, register };   // register：還沒有帳號的人要爬有名額的山，取個暱稱就好（跟大廳一樣的帳號）
  if (acct) { refresh(); report(); }
})();
