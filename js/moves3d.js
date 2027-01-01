// 3D 登山客的新動作（主人 2026-12-23：試衣間新增動作）：喝水、坐長椅、喘氣、揮手、歡呼、待機……
// 動作來源：Mesh2Motion（CC0），由 tools/moves3d.py 換算到登山客的骨架，存成 art/moves3d/<id>.json（每秒 15 格，遊戲裡內插）。
// 用法：SX.moves3d.ready().then(...)；SX.moves3d.apply(RG, id, t) 在擺好站姿之後呼叫（RG＝登山客的 rig），回傳 { y, pole, prop }。
//   once（做一次）：t 從 0 到 dur＋back，頭 BLEND_IN 秒從站姿慢慢換過去，dur 之後 back 秒慢慢接回站姿；loop（循環）：t 照 loop 秒繞圈。
//   腳底：擺動作之前先記下站姿兩隻腳的位置和朝向，擺完再用兩節腿反算放回去（腳不滑、不浮；坐下時膝蓋自己彎）。
//   登山杖 pole（不收起來）：'hold' 照站姿握著、'oneL' 左手握兩支、'raise' 跟著手舉起來、'slide' 各自撐在身體前面（full3d.js actPose 擺）。
//   prop：手上拿背包上的東西（喝水：右手拿側袋的水壺），{ id, hand:'L'|'R', w }，w＝在手上幾成（0＝在背包上、1＝在手上）。
(function(){
  const SX = window.SX || (window.SX = {});
  const HIPK = { idle:[1, 1, 1] };
  // 待機的身體（主控 2026-12-26）：看得到呼吸（胸口往後仰一點、肩膀跟著起來）、慢慢換重心；支撐腳膝蓋 knee[0] 度（骨盆高度照這個算，不照動作檔往下放），另一腳至少彎 knee[1] 度（腳一定踩得到地；彎多少看腳放多遠）
  //   per：呼吸、換重心各幾秒一次（跟待機一圈一樣長，整段接得起來）；chest：胸口仰幾度；sway：骨盆左右移幾公尺
  const IDLEB = { acts:['idle'], per:[2.542, 5.084], chest:2.75, clav:1.5, sway:0.025, knee:[8, 14], soft:0.01, h2:0.004, com:0.03 };
  //   clav：肩膀跟著呼吸抬幾度；knee[1]：另一腳至少彎幾度（腿最多伸到 REACH 成，大約 12 度，再直就搆不到地）；soft：兩個高度限制之間平滑接（公尺），h2：哪隻是支撐腳慢慢換（腳離骨盆正下方的水平距離平方差，公尺²）
  //   com：骨盆（重心）最少離兩腳連線兩端多少公尺（主控 2026-12-26：人體檢查重心要在兩腳圍起來的範圍裡）
  // 膝蓋對著腳尖（主控 2026-12-26：待機左膝左右歪 13.5 度，膝要在第二趾正上方、腳不動）：膝蓋往「骨盆前面和腳尖方向的中間」彎（跟人體檢查量膝左右歪用的前方一樣），大腿自己外轉補過去
  const KNEE = { acts:['idle'] };   // 骨盆照動作檔移動時，各方向乘多少（主控 2026-12-26：待機動作左膝左右歪 16.4 度、左踝 23 度，骨盆往下放太多、膝蓋彎太深）
  const DIR = 'art/moves3d/', BLEND_IN = 0.35, BACK_OUT = 0.6, REACH = 0.995;   // REACH：腿最多伸直到幾成（全直膝蓋會卡住）
  // <ACTS> 由 tools/moves3d.py 產生，不要手改
  const ACTS = [{"id":"idle", "name":"待機", "group":"停下來", "loop":2.542, "in":0.6}, {"id":"drink", "name":"喝水", "group":"停下來", "once":true, "dur":3.2, "back":0, "out":3.2}, {"id":"bench", "name":"坐長椅", "group":"停下來", "once":true, "dur":2.8, "back":0}, {"id":"benchidle", "name":"坐著", "group":"停下來", "loop":3, "in":0.6, "out":2.7}, {"id":"tired", "name":"喘氣", "group":"停下來", "loop":2.56, "in":0.8, "out":0.8}, {"id":"look", "name":"看風景", "group":"停下來", "loop":5.084, "in":0.6}, {"id":"look_l", "name":"看風景（左邊）", "group":"停下來", "loop":5.084, "in":0.6}, {"id":"wave", "name":"揮手", "group":"互動", "once":true, "dur":5.1, "back":0, "out":0.8}, {"id":"cheer", "name":"歡呼", "group":"互動", "once":true, "dur":3.433, "back":1.4, "blend":0.9}];
  // </ACTS>
  const META = {}; for (const a of ACTS) META[a.id] = a;
  const DATA = {}; let REST = null, readyP = null;
  const get = u => fetch(u).then(r => r.ok ? r.json() : null).catch(() => null);
  function ready(){
    if (!readyP) readyP = Promise.all([get(DIR + 'rig.json').then(r => { REST = r; })].concat(ACTS.filter(a => !SELF[a.id] && !LOOK.side[a.id]).map(a => get(DIR + a.id + '.json').then(d => { if (d) DATA[a.id] = d; })))).then(() => !!REST);
    return readyP;
  }
  const sm = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
  // 骨名 → 骨頭（每個 rig 記一次）
  function bones(RG){
    if (RG._mv) return RG._mv; const m = {}; let r = RG.hips.b; while (r.parent && r !== RG.root) r = r.parent;   // 只找這個登山客自己的骨頭（同場景別的模型不算）
    r.traverse(o => { if (o.isBone) m[o.name] = o; }); const inAll = new Set(RG.all.map(x => x.b));
    return (RG._mv = { m, root:r, inAll });
  }
  function qAt(D, b, i, j, f, Q, t1, t2){
    const a = D.q[b]; if (!a) return null; if (a.length === 4) return Q.set(a[0] / 1e4, a[1] / 1e4, a[2] / 1e4, a[3] / 1e4).normalize();
    t1.set(a[i * 4] / 1e4, a[i * 4 + 1] / 1e4, a[i * 4 + 2] / 1e4, a[i * 4 + 3] / 1e4).normalize(); t2.set(a[j * 4] / 1e4, a[j * 4 + 1] / 1e4, a[j * 4 + 2] / 1e4, a[j * 4 + 3] / 1e4).normalize();
    return Q.copy(t1).slerp(t2, f);
  }
  // 兩節腿反算：腳踝放到 P（世界），腳掌世界朝向 W；膝蓋往 pole 那邊彎（腳尖的方向），大腿、小腿順著自己的軸轉到膝蓋正面也朝 pole（tw：轉幾成，0＝不轉）
  function legIK(th, sh, ft, P, W, pole, fT, fS, tw, V, Q){
    const wp = o => o.getWorldPosition(new V()), wq = o => o.getWorldQuaternion(new Q());
    const setW = (o, q) => { o.quaternion.copy(wq(o.parent).invert().multiply(q)); o.updateMatrixWorld(true); };
    const arc = (a, b) => new Q().setFromUnitVectors(a.clone().normalize(), b.clone().normalize());
    const twist = (o, ax, f) => { if (!f || tw <= 0) return; const c = f.clone().applyQuaternion(wq(o)), g = pole.clone(); c.addScaledVector(ax, -c.dot(ax)); g.addScaledVector(ax, -g.dot(ax)); if (c.lengthSq() < 1e-8 || g.lengthSq() < 1e-8) return; c.normalize(); g.normalize();
      const ang = Math.atan2(new V().crossVectors(c, g).dot(ax), c.dot(g)) * tw; setW(o, new Q().setFromAxisAngle(ax, ang).multiply(wq(o))); };
    const H = wp(th), K = wp(sh), L1 = H.distanceTo(K), L2 = K.distanceTo(wp(ft)), d = P.clone().sub(H), dist = Math.min(d.length(), (L1 + L2) * 0.9999), dn = d.normalize();
    const a = (L1 * L1 - L2 * L2 + dist * dist) / (2 * dist), h = Math.sqrt(Math.max(0, L1 * L1 - a * a)), Kn = H.clone().addScaledVector(dn, a).addScaledVector(pole, h);
    setW(th, arc(K.clone().sub(H), Kn.clone().sub(H)).multiply(wq(th))); twist(th, Kn.clone().sub(H).normalize(), fT);
    const K2 = wp(sh), A2 = wp(ft), Pt = H.clone().addScaledVector(dn, dist); setW(sh, arc(A2.sub(K2), Pt.clone().sub(K2)).multiply(wq(sh))); twist(sh, Pt.sub(K2).normalize(), fS);
    setW(ft, W);
  }
  // 兩個轉角之間照固定的那條路轉（three 的 slerp 每次挑近的那邊，差不多 180 度時這格往左下格往右，會整隻手臂跳過去）
  function slerpS(o, a, b, sg, w){
    const bx = b.x * sg, by = b.y * sg, bz = b.z * sg, bw = b.w * sg, c = Math.max(-1, Math.min(1, a.x * bx + a.y * by + a.z * bz + a.w * bw)), th = Math.acos(c), s = Math.sin(th);
    const ka = s < 1e-5 ? 1 - w : Math.sin((1 - w) * th) / s, kb = s < 1e-5 ? w : Math.sin(w * th) / s;
    return o.set(a.x * ka + bx * kb, a.y * ka + by * kb, a.z * ka + bz * kb, a.w * ka + bw * kb).normalize();
  }
  // 動作的份量（0＝站姿、1＝整個動作）：一開始都從站姿慢慢換過去（循環的也是，t 不要先繞圈）；做一次的最後 back 秒接回站姿；out：喊停之後幾秒（循環的要停時用，BACK_OUT 秒接回站姿）
  // 動作檔某一段放慢（主控 2026-12-26：歡呼舉手那段多 0.3 秒）：[從動作檔第幾秒、到第幾秒、多幾秒]。ACTS 的 dur 已經加上多的秒數；中間用頭尾速度、加速度都連續的曲線，前後沒有接縫
  const SLOW = { cheer:[0.1, 0.75, 0.3] }, sm5 = x => { x = Math.min(1, Math.max(0, x)); return x * x * x * (x * (6 * x - 15) + 10); };
  function slowT(id, t){ const s = SLOW[id]; return s ? t - s[2] * sm5((t - s[0]) / (s[1] + s[2] - s[0])) : t; }
  function weight(A, t, out){ let w = A.loop ? sm(t / A.in) : sm(t / (A.blend || BLEND_IN)) * (1 - sm((t - A.dur) / A.back)); if (out != null) w *= 1 - sm(out / BACK_OUT); return w; }
  // 頭加脖子往前低最多幾度（主控 2026-12-25 第二次：所有動作一起套）：超過的直接收掉（脖子、頭各轉回 hn），不搬到別的地方，脊椎、胸口、手臂、杖都不動。
  // 只管往前低，仰頭、轉頭、歪頭照動作檔。w：接近上限那段用平滑的曲線接（上限減 w 以下完全不動、上限加 w 以上就是上限），頭不會一格突然被擋住
  const NECK = { max:7.5, w:3, hn:0.5 };
  function neckFE(B, V, Q){ const m = B.m, rq = n => new Q(REST.q[n][0], REST.q[n][1], REST.q[n][2], REST.q[n][3]), AL = m.Hips.parent.quaternion.clone().multiply(rq('Hips').multiply(rq('Spine')).multiply(rq('Spine1')).multiply(rq('Chest')));
    const rel = AL.clone().multiply(m.Neck.quaternion).multiply(m.Head.quaternion).multiply(rq('Head').invert()).multiply(rq('Neck').invert()).multiply(AL.clone().invert()), y = new V(0, 1, 0).applyQuaternion(rel); return -Math.atan2(-y.z, y.y) * 180 / Math.PI; }   // 跟人體檢查「頸前彎」一樣量：頭相對胸口、扣掉站好時的轉角，往前低幾度
  function neckCap(B, V, Q){
    const m = B.m; if (!m.Chest || !m.Head || !m.Neck || !m.Hips || !REST.q.Head) return; const fe = neckFE(B, V, Q), M = NECK.max, W = NECK.w; if (!(fe > M - W)) return;
    const to = fe >= M + W ? M : fe - (fe - M + W) ** 2 / (4 * W), ex = fe - to; if (!(ex > 1e-4)) return;
    B.root.updateMatrixWorld(true); const ax = new V(1, 0, 0).applyQuaternion(m.Chest.getWorldQuaternion(new Q())).normalize();
    const turn = (o, deg) => { const p = o.parent.getWorldQuaternion(new Q()), w = o.getWorldQuaternion(new Q()); o.quaternion.copy(p.invert().multiply(new Q().setFromAxisAngle(ax, deg * Math.PI / 180).multiply(w))); o.updateMatrixWorld(true); };
    turn(m.Neck, 1); const sg = neckFE(B, V, Q) < fe ? 1 : -1; turn(m.Neck, -1);   // 哪個方向是抬頭：試轉一度看頸前彎變小還是變大
    turn(m.Neck, sg * ex * (1 - NECK.hn)); turn(m.Head, sg * ex * NECK.hn);
  }
  // 肩膀骨扶正（主控 2026-12-25，主人：身體和大臂的銜接點很怪）：動作檔的肩膀骨（LeftShoulder、RightShoulder）一直歪 47～57 度，手臂根部被抬高約 8 公分，像聳肩。
  // 這幾個動作的肩膀骨先回到綁定姿勢，再照上臂方向加鎖骨（雨衣視窗的小函式 clav.js 的數字和做法：舉手才抬、往前往後送一點）。
  // 手：握著水壺、手插腰握著兩支杖（oneL 的左手）、喘氣撐在膝蓋上（pin 裡的動作，兩隻手）留在原地，其他的手讓上臂、前臂保持原本的世界方向，整隻手跟著肩膀移（杖照手重擺，杖尖還在地上）
  const SHFIX = { acts:['idle', 'cheer'], pin:['idle'], out:['idle', 'drink'], up:36, from:25, to:150, fwd:9, back:12, roll:8 };
  function clavAngle(lat, up, fwd, mx){ const D = Math.PI / 180, C = SHFIX, n = Math.hypot(lat, up, fwd) || 1; lat /= n; up /= n; fwd /= n;
    const el = Math.acos(Math.min(1, Math.max(-1, -up))) / D, s = sm((el - C.from) / (C.to - C.from));   // el：0＝垂手、90＝平舉、180＝舉過頭
    return { up:(mx || C.up) * s * D, fwd:(C.fwd * fwd - C.back * s * Math.max(0, 1 - 1.2 * Math.max(0, fwd))) * D, roll:C.roll * s * D }; }
  function shoulderFix(RG, id, info, w, V, Q){
    if (!RG.chest || !RG.rest || !RG.root || !(w > 1e-4)) return; const wq = b => b.getWorldQuaternion(new Q()), wp = b => b.getWorldPosition(new V());
    const rq = m => { const q = new Q(), p = new V(), z = new V(); m.decompose(p, q, z); return q; }, gq = wq(RG.root).multiply(rq(RG.rest.get(RG.chest.b))).multiply(RG.chest.q.clone().invert());   // 登山客自己的座標（站好時胸口的方向回推）
    const M = wq(RG.chest.b).multiply(gq.clone().multiply(RG.chest.q).invert()).multiply(gq), set = (b, q) => { b.quaternion.copy(wq(b.parent).invert().multiply(q)); b.updateMatrixWorld(true); };
    for (let i = 0; i < 2; i++) { const L = RG[i]; if (!L || !L.arm || !L.fore || !L.hand) continue; const a = L.arm.b, f = L.fore.b, h = L.hand, c = a.parent; if (!c || !c.isBone || c === RG.chest.b) continue;
      const pin = SHFIX.pin.includes(bodyOf(id)) || (info.pole === 'oneL' && i === 0) || (info.prop && info.prop.w > 0.01 && ((info.prop.hand === 'R') === (i === 1)));
      const A = wp(a), E = wp(f), W = wp(h), qa = wq(a), qf = wq(f), qh = wq(h), q0 = c.quaternion.clone(), k = i ? 1 : -1;
      c.quaternion.copy(rq(RG.rest.get(c.parent).clone().invert().multiply(RG.rest.get(c)))); c.updateMatrixWorld(true);
      const d = E.clone().sub(wp(a)).normalize().applyQuaternion(M.clone().invert()), cr = clavAngle(d.x * k, d.y, -d.z, ARMS[id] && ARMS[id].clav);
      const v = new V(cr.roll, k * cr.fwd, k * cr.up), n = v.length(); if (n > 1e-9) set(c, M.clone().multiply(new Q().setFromAxisAngle(v.divideScalar(n), n)).multiply(M.clone().invert()).multiply(wq(c)));
      c.quaternion.copy(q0.clone().slerp(c.quaternion, w)); c.updateMatrixWorld(true);   // 照動作的份量換過去（剛開始、結束時接回原本的樣子）
      if (!pin) { set(a, qa); set(f, qf); set(h, qh); continue; }   // 手跟著肩膀移：上臂、前臂、手的世界方向都不變
      const A2 = wp(a), L1 = A.distanceTo(E), L2 = E.distanceTo(W), x = W.clone().sub(A2), dist = Math.min(x.length(), (L1 + L2) * 0.9995); x.normalize();   // 手留在原地：兩節手臂反算，手肘留在原來那一側
      const al = (L1 * L1 - L2 * L2 + dist * dist) / (2 * dist), ht = Math.sqrt(Math.max(0, L1 * L1 - al * al)), hn = SHFIX.out.includes(id) && (i === 0 || id === 'idle') ? new V(k * ARMS.elb[0], ARMS.elb[1], ARMS.elb[2]).applyQuaternion(gq) : E.clone().sub(A2); hn.addScaledVector(x, -hn.dot(x)).normalize();   // 待機、揮手拿杖的手：手肘往外、往後一點點（不往後頂）
      const E2 = A2.clone().addScaledVector(x, al).addScaledVector(hn, ht), W2 = A2.clone().addScaledVector(x, dist), turn = (u, t) => new Q().setFromUnitVectors(u.clone().normalize(), t.clone().normalize());
      set(a, turn(E.clone().sub(A), E2.clone().sub(A2)).multiply(qa)); set(f, turn(W.clone().sub(E), W2.clone().sub(wp(f))).multiply(qf)); set(h, qh); }
  }
  // 手臂姿勢照設定圖（主控 2026-12-25，vP1）。角度都在登山客自己的座標量：上臂離垂直往下幾度（0＝垂手、90＝平舉、180＝舉直），dir＝上臂方向（外、上、前），bend＝手肘彎幾度
  //   歡呼 cheer：兩手往上舉成 V 字，上臂在水平以上 55 度（離垂直往下 145 度）、往前一點，手肘留 25 度微彎（往身體這邊彎，杖斜斜往外）
  //   揮手 wave：揮的右手手肘放低靠近身體（上臂離垂直往下 48 度），前臂往上（照動作檔左右擺），手在帽簷高度；拿兩支杖的左手放回站姿握杖的地方（腰側前方、手肘微彎、杖尖著地）
  //   拄杖的手（待機兩隻手、揮手和喝水拿兩支杖的左手；主控 2026-12-26 第二次）：上臂貼著身體側邊接近垂直，手肘朝後下方，前臂往前，手在身體前側、約與肩同寬，手肘照需要彎。
  //     待機：杖尖釘在站姿的地方不動，杖頂往前斜，手放在握把上；揮手、喝水（oneL）：手放在站姿握杖的地方往前 fwd，杖照拳頭擺（full3d）
  //   from、to：動作檔的手（肩到手）離垂直往下幾度時開始換、換完（動作剛開始、結束手還垂著的時候照動作檔）
  const ARMS = { cheer:{ el:135, fwd:0.43, bend:19, turn:100, clav:14.5, from:40, to:125 }, handle:0.07, up:[0.08, 0.17], fore:0.25, elb:[0.25, -0.45, 0.85] };   // up：拄杖那隻手上臂往外、往前多少（對往下 1）；fore：前臂往下多少（對往前 1）；elb：拄杖那隻手手肘朝哪（外、上、後；上臂貼身體側邊、手肘朝後下方）   // sw：揮手前臂左右擺（中間往外多少、擺多少、幾秒一下；動作檔的前臂幾乎不動，只有手腕在動）；handle：握把可以握的長度（公尺，照杖的比例），待機手可以往下滑到握把下段
  function armPose(RG, id, pre, t, V, Q){
    const C = ARMS[id], D = Math.PI / 180; if (!C && id !== 'idle' && id !== 'drink') return; const wq = b => b.getWorldQuaternion(new Q()), wp = b => b.getWorldPosition(new V());
    const set = (b, q) => { b.quaternion.copy(wq(b.parent).invert().multiply(q)); b.updateMatrixWorld(true); }, aim = (b, kid, d) => set(b, new Q().setFromUnitVectors(wp(kid).sub(wp(b)).normalize(), d.clone().normalize()).multiply(wq(b)));
    const rq = m => { const q = new Q(), p = new V(), z = new V(); m.decompose(p, q, z); return q; }, gq = wq(RG.root).multiply(rq(RG.rest.get(RG.chest.b))).multiply(RG.chest.q.clone().invert()), toW = v => v.applyQuaternion(gq), toB = v => v.applyQuaternion(gq.clone().invert());
    const reach = (L0, W, qh, side, el) => { const L = Object.assign({}, L0, { side, el }); const a = L.arm.b, f = L.fore.b, A = wp(a), E = wp(f), L1 = A.distanceTo(E), L2 = E.distanceTo(wp(L.hand)), x = W.clone().sub(A), dist = Math.min(x.length(), (L1 + L2) * 0.9995); x.normalize();   // 兩節手臂反算到 W，手肘留在原來那一側
      const al = (L1 * L1 - L2 * L2 + dist * dist) / (2 * dist), ht = Math.sqrt(Math.max(0, L1 * L1 - al * al)), hn = E.clone().sub(A); if (L.el) hn.copy(toW(new V(L.side * L.el[0], L.el[1], L.el[2]))); else if (L.side != null) hn.copy(toW(new V(L.side * 0.85, -0.2, 0.3)));   // el：手肘朝哪
      hn.addScaledVector(x, -hn.dot(x)); if (hn.lengthSq() < 1e-10) hn.copy(toW(new V(0, -1, 0.3))).addScaledVector(x, -x.dot(toW(new V(0, -1, 0.3)))); hn.normalize();
      aim(a, f, x.clone().multiplyScalar(al).addScaledVector(hn, ht)); aim(f, L.hand, A.clone().addScaledVector(x, dist).sub(wp(f))); if (qh) set(L.hand, qh); };
    const poleHand = (i, L) => { const p = pre[i], kk = i ? 1 : -1; if (!p) return; const A = wp(L.arm.b), L1 = A.distanceTo(wp(L.fore.b)), L2 = wp(L.fore.b).distanceTo(wp(L.hand)), u = toW(new V(kk * ARMS.up[0], -1, -ARMS.up[1]).normalize()), f = toW(new V(0, -ARMS.fore, -1).normalize());   // 上臂貼身體側邊、往前一點點，前臂往前
      let W = A.clone().addScaledVector(u, L1).addScaledVector(f, L2);
      if (id === 'idle' && p.tip) W = p.tip.clone().add(W.sub(p.tip).setLength(p.len));   // 待機：杖尖不動、杖長不變，握把往前斜到手那裡
      reach(L, W, p.Q, kk, ARMS.elb); };
    if (id === 'idle') { for (let i = 0; i < 2; i++) if (RG[i]) poleHand(i, RG[i]); return; }
    if (id === 'drink') { if (RG[0]) poleHand(0, RG[0]); return; }   // 喝水：拿兩支杖的左手（右手照動作檔，喝的時候 full3d 把手拉到嘴邊）
    for (let i = 0; i < 2; i++) { const L = RG[i]; if (!L || !L.arm || !L.fore || !L.hand) continue; const k = i ? 1 : -1;   // 登山客自己的座標：左手在 -x（外＝k）
      if (C.arm != null && i !== C.arm) { poleHand(i, L); continue; }   // 揮手：拿兩支杖的左手
      const A = wp(L.arm.b), hd = toB(wp(L.hand).sub(A)).normalize(), r = sm((Math.acos(Math.max(-1, Math.min(1, -hd.y))) / D - C.from) / (C.to - C.from));
      if (C.arm != null && pre[i]) reach(L, pre[i].P, pre[i].Q, k);   // 揮的那隻手：沒舉起來的時候垂在身體旁邊（站姿的位置），不照動作檔插腰
      if (!(r > 1e-4)) continue;
      const fd = toB(wp(L.hand).sub(wp(L.fore.b))).normalize(), e = C.el * D, s = Math.sqrt(Math.max(0, 1 - C.fwd * C.fwd)), ut = toW(new V(k * Math.sin(e) * s, -Math.cos(e), -Math.sin(e) * C.fwd).normalize());
      const ud = wp(L.fore.b).sub(A).normalize(); aim(L.arm.b, L.fore.b, ud.clone().applyQuaternion(new Q().slerp(new Q().setFromUnitVectors(ud, ut), r)));   // 上臂：從動作檔的方向換到設定圖的方向（換幾成照手舉多高）
      let ft; if (id === 'cheer') { const n = new V().crossVectors(ut, toW(new V(0, 0, -1))).normalize(); if (n.clone().cross(ut).dot(toW(new V(k, 0, 0))) > 0) n.negate(); ft = ut.clone().applyAxisAngle(n.applyAxisAngle(ut, k * C.turn * D), C.bend * D); }   // 手肘彎 bend 度：turn 0＝往身體那邊彎，90＝往前彎，中間照角度
      else { const sx = k * (C.sw[0] + C.sw[1] * Math.sin(2 * Math.PI * t / C.sw[2])); ft = toW(new V(sx, Math.sqrt(Math.max(0.1, 1 - sx * sx - C.upF * C.upF)), -C.upF).normalize()); }   // 揮手：前臂往上、左右擺
      const fc = wp(L.hand).sub(wp(L.fore.b)).normalize(); aim(L.fore.b, L.hand, fc.clone().applyQuaternion(new Q().slerp(new Q().setFromUnitVectors(fc, ft), r))); }
  }
  // ───────── 自己擺的動作（主控 2026-12-26）：喘氣 tired、坐長椅 bench（坐下→坐著→站起來，一次做完）、坐著 benchidle（t 從 0 起先坐下、一直坐著呼吸；喊停 out 之後站起來）
  // 不用動作檔。每個動作只寫「第 t 秒身體、手該在哪」，全部用頭尾速度、加速度都是 0 的曲線（sm5），所以不會一格突然動一下。
  // 回傳：w 腳和手接手幾成；hip 骨盆離兩腳踝中間的位置 [往後, 腳踝上面多高]（公尺；null＝照膝蓋彎 knee 度算高度）、hw 骨盆位置換過去幾成；
  //   lean 往前彎幾度 [骨盆, 脊椎, 脊椎1, 胸口]；nk 低頭幾度（脖子＋頭，負的＝抬頭）；clav 肩膀抬幾度；
  //   hands：a 杖往前點地幾成（0＝站姿）、tip 杖尖點在站姿杖尖的哪裡 [往外, 往前]、lift 點地途中杖尖抬多高、th 杖尖比握把往前幾度、ox 往外幾度、el 手肘朝哪 [外, 上, 後]、roll 手繞握把轉幾度；c 坐穩後把杖收回來靠膝蓋幾成、stow 收回來的樣子（跟 tip、th、ox、el、roll 同意思；slide 手順著杖往下滑幾公尺）；rel 手放開杖幾成（杖留在原地，靠在膝蓋外側）、rest 放開後手放在大腿上的哪裡（at 手腕 [外, 離地, 後]、bump 途中往外往後繞多少、pitch 指尖往下幾度、yaw 指尖往內幾度、tilt 手心往內側翻幾度、open 手指還彎幾成、el 手肘朝哪）
  const mix = (a, b, f) => a + (b - a) * f, PI2 = Math.PI * 2;
  const brOf = (t, T) => 0.5 - 0.5 * Math.cos(PI2 * t / T);   // 呼吸 0（吐完）～1（吸飽）
  const PANT = { per:1.28, back:0.055, knee:[17, 13], lean:[10, 4, 5, 6], inh:[0, -1, -3, -5], nk:[2, -4], clav:[0, 6.5], tip:[-0.03, 0.33], lift:0.03, th:-1, ox:4, el:[0.2, -0.75, 0.6], roll:0 };
  const SIT = { hip:[0.36, 0.4885],  per:3, lean:[-2, 3, 3, 3], hinge:[16, 6, 5, 4], rise:[16, 5, 4, 3], inh:[0, -0.5, -1.2, -1.8], nk:[0, -1.5], clav:[0, 1.5], tip:[-0.03, 0.44], lift:0.03, th:[0, 20, -1], ox:4.5, el:[0.2, -0.8, 0.5], roll:0, stow:{ tip:[-0.05, 0.1], th:10, ox:9, el:[0.3, -0.85, 0.3], roll:-8, slide:0 }, rest:{ at:[0.16, 0.68, 0.24], bump:[0.18, 0, 0.045], pitch:14, yaw:24, tilt:30, open:.1, el:[0.35, -0.5, 0.7] } };
  Object.assign(META.bench, { out:META.benchidle.out, back:META.benchidle.out });   // 坐到一半就喊停：也要這麼久才站得回來
  // 喝水：lean、nk 喝的時候往後仰；ret 右肩往後收幾度；pole 杖靠到身側的斜度；g 拳頭握在水壺中心下面多少 [側袋, 嘴邊]；o 手腕到拳頭往哪、el 手肘朝哪、cap 瓶蓋朝哪；side 側袋時拳頭離水壺中心多少 [外, 上, 後]、out 拳頭中心離手心多少（瓶子比杖粗）、close 在側袋時手指包幾成、seat 抽出來以後壺坐進手心：out、fw 壺中心離手心、往指尖多少，curl 每根手指包幾成 [食, 中, 無名, 小, 大拇指]，thumb 大拇指轉到對面幾度、lip 嘴在頭骨下面、前面多少；roll 手轉的角度前臂分幾成；sip 喝的那一口：做到第幾秒停在嘴邊、停幾秒（跟其他動作一起照遊戲給的總秒數縮放）、仰瓶花幾秒；tilt 喝的時候瓶底抬高幾度（只動瓶子和手，頭不動）（x 右、y 上、z 後）
  // 沒有動作檔、照時間算的動作，要給檢查和手臂表看的資料（格式跟動作檔一樣）。release＝右手第幾格放開杖、第幾格握回（主人 2026-12-26 同意，喝水；2026-12-28 同意揮手）
  //   格數不手抄：照每個動作自己的時間公式掃一遍（下面 SELF 後面）
  const HOLD = 0.1, letGo = f => f > HOLD;   // 手指張開超過一成＝放開杖；收到一成以內才算握住（主控 2026-12-29）
  const SIP = { lean:[0, 0, -2, -3], nk:-6, ret:10, pole:{ th:-5.2, ox:8.2, el:[0.3, -0.5, 0.8] }, out:0.06, side:[0.014, 0, 0], close:[0.3], seat:{ out:0.025, fw:0.006, curl:[0.3, 0.61, 0.69, 0.36, 1], thumb:[-36, 56, -45] }, lip:[0.046, 0.173], g:[0.1, 0.074], roll:0.5, unfold:-0.17, take:0.72, put:2.48, sip:[1.6, 0.9, 0.35], tilt:16, rim:0.0025,
    pocket:{cap:[-0.954,0.513,-0.969], o:[-0.155,-0.468,0.144], el:[0.659,0.605,0.131]}, mouth:{ cap:[-0.543, -0.403, 0.736], o:[-0.908, 0.409, -0.094], el:[0.8, -0.97, 0.76] },
    leave:[0.08, 0, 0.01], wide:[1.5, 0.85, 1.17, 0.22], thumb:[-27.5, 18.5, 11.5], pull:{h:0.1395, hs:{ pack_light:0.165, pack_light_rain:0.165 }, loose:0, turn:0.9, sit:0.1, piv:0.12, path:{ pack_old:[[0, -0.0004, -0.0007, -0.0011, -0.0014, -0.0018, -0.0021, -0.0025, -0.0028, 0.042], [0, -0.001, -0.0021, -0.0031, -0.0041, -0.0052, -0.0062, -0.0072, -0.0083, -0.003], [0, 0, 0, 0, 0, 0, 0, 0, 0, -0.4], [0, 0, 0, 0, 0, 0, 0, 0, 0, -0.253]], pack_light:[[0, 0.0002, 0.0005, 0.0007, 0.001, 0.0012, 0.0015, 0.0017, 0.002, 0.042], [0, 0.0001, 0.0002, 0.0002, 0.0003, 0.0004, 0.0005, 0.0005, 0.0006, -0.003], [0, 0, 0, 0, 0, 0, 0, 0, 0, -0.4], [0, 0, 0, 0, 0, 0, 0, 0, 0, -0.253]], pack_frame:[[0, 0.0001, 0.0002, 0.0002, 0.0003, 0.0004, 0.0005, 0.0005, 0.0006, 0.055], [0, 0.001, 0.002, 0.003, 0.004, 0.0051, 0.0061, 0.0071, 0.0081, -0.003], [0, 0, 0, 0, 0, 0, 0, 0, 0, -0.4], [0, 0, 0, 0, 0, 0, 0, 0, 0, -0.253]], pack_old_rain:[[0, 0.0016, 0.0033, 0.0029, 0.0026, 0.0022, 0.0019, 0.0015, 0.0012, 0.042], [0, -0.001, -0.0021, -0.0031, -0.0041, -0.0052, -0.0062, -0.0072, -0.0083, -0.003], [0, 0, 0, 0, 0, 0, 0, 0, 0, -0.4], [0, 0, 0, 0, 0, 0, 0, 0, 0, -0.253]], pack_light_rain:[[0, 0.0002, 0.0005, 0.0007, 0.001, 0.0012, 0.0015, 0.0017, 0.002, 0.042], [0, 0.0001, 0.0002, 0.0002, 0.0003, 0.0004, 0.0005, 0.0005, 0.0006, -0.003], [0, 0, 0, 0, 0, 0, 0, 0, 0, -0.509], [0, 0, 0, 0, 0, 0, 0, 0, 0, -0.253]], pack_frame_rain:[[0, 0.0001, 0.0002, 0.0002, 0.0003, 0.0004, 0.0005, 0.0005, 0.0006, 0.055], [0, 0.001, 0.002, 0.003, 0.004, 0.0051, 0.0061, 0.0071, 0.0081, -0.003], [0, 0, 0, 0, 0, 0, 0, 0, 0, -0.4], [0, 0, 0, 0, 0, 0, 0, 0, 0, -0.253]] }, el:[0.566,0.55,0.215], to:0.25, at:0.235, grip:0.7},   // unfold：放開杖時手肘已經側折一點，伸手的時候補回來幾弧度；thumb：離開、回來握杖時大拇指多張開幾度（手的座標三個軸），不然會擦過握把；leave：揮手放開杖時手先往外讓多少；wide：水壺坐進手心時大拇指先讓開（張開幾倍、從第幾秒、到第幾秒、花幾秒；放回去時倒著做）；pull：水壺順著瓶身抽出 h 公尺（壺底高過袋口；hs：這幾種包的側袋比較深，用自己的高度），path 是抽的時候邊往外、往後挪幾公尺，繞左右軸、前後軸斜幾弧度（從側袋到抽出來平均分 10 點，以瓶身中心下面 piv 公尺為中心；每種包一條，量過不擦到袋子）；抽到 to 為止，走過 at 就開始往嘴邊；el 抽出來時手肘朝哪；to 到 grip 之間瓶身轉到跟拳頭對正，先鬆 loose 成、前 turn 成轉正，過了 sit 成才坐進手心包緊
    via:[[{d:[0.144, 0.059, 0.057], r:0.6, el:[0.196, 0.38, 0.93]}, {d:[0.098, -0.132, -0.124], r:1, el:[0.436, -0.019, 0.774]}], [{d:[0.33, -0.15, -0.3], r:0.086, el:[0.753, -0.565, 0.503]}, {d:[-0.004, -0.125, 0.015], r:1, el:[0.39, -0.207, -0.103]}]],   // via：途中的點，[去側袋, 去嘴邊] 各兩個：d 離起點、離終點多遠，r 手的轉角走到幾成，el 手肘朝哪
    even:{ a:[0, 0.021, 0.047, 0.085, 0.13, 0.183, 0.248, 0.333, 0.42, 0.5, 0.571, 0.634, 0.689, 0.739, 0.786, 0.828, 0.868, 0.904, 0.939, 0.97, 1],
      b:[0, 0.085, 0.17, 0.217, 0.228, 0.238, 0.248, 0.292, 0.345, 0.395, 0.439, 0.479, 0.517, 0.553, 0.59, 0.63, 0.676, 0.732, 0.8, 0.9, 1] } };   // even：時間攤平表（tools 量出來的）
  // 揮手：右杖靠到身側（跟喝水一樣）、右手放開舉起來左右揮、再握回杖。arm 上臂 [離垂直往下幾度, 往前]，fore 前臂 [中間往外, 左右擺, 往前]，per 幾秒一下，palm 手心往外轉幾度，roll 手轉的角度前臂分幾成；via 途中（上臂方向、前臂方向、手指方向、手心方向，外、上、前）
  const WAVE = { arm:[62, 0.3], fore:[0.3, 0.2, 0.12], per:0.8, palm:0, roll:0.7, via:[[0.45, -1, 0.1], [0.5, 0.1, 1], [0.4, 0.3, 1], [-1, 0, 0]], up:[0.51, 0.8], down:[1.43, 0.92] };
  META.drink.dur += SIP.sip[1]; META.drink.out = META.drink.dur;   // 停在嘴邊那一段加進總長
  const SELF = {
    wave:(t, out) => { const E = META.wave.dur, S = (a, d) => sm5((t - a) / d), k = out != null ? 1 - sm5(out / META.wave.out) : 1, W = WAVE, a = S(W.up[0], W.up[1]) * (1 - S(E - W.down[0], W.down[1])) * k, f = S(0.4, 0.24) * (1 - S(E - 0.64, 0.24)) * k, th = (S(0.4, 0.2) * (1 - S(0.73, 0.28)) + S(E - 1.01, 0.28) * (1 - S(E - 0.6, 0.2))) * k, c = S(0, 0.42) * (1 - S(E - 0.42, 0.42)) * k;
      return { pole:'self', w:c, hw:0, hip:[0, null], knee:0, lean:[0, 0, 0, 0], nk:0, clav:0, ret:0, hands:{ a:c, tip:[0, 0], lift:0, th:SIP.pole.th, ox:SIP.pole.ox, el:SIP.pole.el, roll:0 },
        drink:Object.assign({}, SIP, { a:0, b:0, c, f, e:0, th, free:letGo(f), hold:false, hang:false, wave:Object.assign({ a, s:Math.sin(PI2 * (t - W.up[0] - 0.4) / W.per) * S(W.up[0] + 0.3, 0.6) * (1 - S(E - W.down[0] - 0.4, 0.6)) }, W) }) }; },
    drink:t0 => { const C = SIP, [at, len, sw] = C.sip, t = t0 < at ? t0 : Math.max(at, t0 - len), sip = sm5((t0 - at) / sw) * (1 - sm5((t0 - at - len + sw) / sw)), S = (a, d) => sm5((t - a) / d), wide = x => sm5((x - C.wide[1]) / C.wide[3]) * (1 - sm5((x - C.wide[2]) / C.wide[3])), H = (x, r) => { const p = 1 / (1 - r), h = x > 0.5 ? 1 - x : x, u = h / r, v = p * (h < r ? r * u * u * u * (1 - u / 2) : h - r / 2); return x > 0.5 ? 1 - v : v; }, E = (a, d, r = 0.29) => H(Math.min(1, Math.max(0, (t - a) / d)), r), a = E(C.take - 0.46, 0.46) * (1 - E(C.put, 0.46)), b = E(C.take, 0.82, 0.17) * (1 - E(C.put - 0.82, 0.82, 0.17)), f = S(0.2, 0.34) * (1 - S(2.65, 0.36)), th = S(0.1, 0.27) * (1 - S(0.5, 0.28)) + S(2.46, 0.3) * (1 - S(2.82, 0.28)) + C.wide[0] * (wide(t) + wide(C.take + C.put - t)), e = S(0.44, 0.3) * (1 - S(2.54, 0.3)), c = S(0, 0.28) * (1 - S(2.92, 0.28)), w = c;
      return { pole:'self', w, hw:0, hip:[0, null], knee:0, lean:C.lean.map(v => v * b), nk:C.nk * b, clav:0, ret:C.ret * a * (1 - b), hands:{ a:c, tip:[0, 0], lift:0, th:C.pole.th, ox:C.pole.ox, el:C.pole.el, roll:0 },
        drink:Object.assign({}, C, { a, b, c, sipK:sip, f, e, th, free:letGo(f), hold:t >= C.take && t <= C.put, hang:false }) }; },
    tired:(t, out) => { const C = PANT, w = sm5(t / META.tired.in) * (out != null ? 1 - sm5(out / META.tired.out) : 1), b = brOf(t, C.per);
      return { pole:'self', w, hw:w, hip:[C.back, null], knee:mix(C.knee[0], C.knee[1], b), lean:C.lean.map((v, i) => (v + C.inh[i] * b) * w), nk:mix(C.nk[0], C.nk[1], b) * w, clav:mix(C.clav[0], C.clav[1], b) * w,
        hands:{ a:w, tip:C.tip, lift:C.lift, th:C.th, ox:C.ox, el:C.el, roll:C.roll * w } }; },
    bench:(t, out) => sitAt(t, out || 0),   // 坐下；做完停在坐好的樣子
    benchidle:(t, out) => sitAt(META.bench.dur + t - META.benchidle.in, out || 0),   // 坐著：從第 in 秒接，姿勢就是坐下的最後一格；喊停 out 之後站起來
  };
  const SELFDATA = {}; for (const id of ['drink', 'wave']) { const fps = 30, n = Math.round(META[id].dur * fps) + 1, F = Array.from({ length:n }, (x, j) => SELF[id](j / fps).drink.free); SELFDATA[id] = { id, fps, n, release:[{ hand:'R', from:F.indexOf(true) - 1, to:F.lastIndexOf(true) + 1 }] }; }   // from 最後一格還握著、to 第一格又握住
  // 坐：t 坐下開始幾秒、u 站起來開始幾秒（0＝還沒要站）
  function sitAt(t, u){
    const C = SIT, S = (x, a, d) => sm5((x - a) / d);
    const zb = S(t, 0.15, 1.2) * (1 - S(u, 1.25, 1.15)), yb = S(t, 0.35, 1.3) * (1 - S(u, 1.27, 1.1));   // 骨盆往後、往下各幾成：坐下先往後再往下；站起來先往前彎，屁股離開椅子才往上
    const h1 = S(t, 0.05, 0.75) * (1 - S(t, 0.95, 0.75)), st = S(t, 0.95, 0.75) * (1 - S(u, 0.85, 0.6)), h2 = S(u, 0.85, 0.6) * (1 - S(u, 1.6, 0.9));   // 坐下途中往前彎、坐好的樣子、站起來先往前彎
    const w = S(t, 0, 0.5) * (1 - S(u, META.benchidle.out - 0.5, 0.5)), b = brOf(t - META.bench.dur, C.per) * st;
    const a = S(t, 0, 0.95) * (1 - S(u, META.benchidle.out - 0.9, 0.9)), c = S(t, 1.25, 0.85) * (1 - S(u, 0.5, 0.75)), rel = S(t, 1.8,1.0) * (1 - S(u, 0, 0.55)), fing = S(t, 1.8,0.4) * (1 - S(u, 0.4, 0.3));   // a 杖點到前面撐著坐下；c 坐穩了把杖收回來靠膝蓋；rel 放手。站起來倒過來：先握住、點到前面、再撐著起身
    return { pole:'self', w, hw:1, hip:[C.hip[0], C.hip[1]], zb, yb, knee:null, lean:C.lean.map((v, i) => v * st + C.hinge[i] * h1 + C.rise[i] * h2 + C.inh[i] * b), nk:mix(C.nk[0], C.nk[1], b) * w, clav:mix(C.clav[0], C.clav[1], b) * w,
      hands:{ a, tip:C.tip, lift:C.lift, th:mix(C.th[0], C.th[1], (zb + yb) / 2) + C.th[2] * h2, ox:C.ox, el:C.el, roll:C.roll * a, c, stow:C.stow, rel, fing, rest:C.rest } };
  }
  // 登山客自己的座標（站好時胸口的方向回推；x 右、y 上、-z 前）
  function selfFrame(RG, V, Q){ const p = new V(), z = new V(), q = new Q(); RG.rest.get(RG.chest.b).decompose(p, q, z); return RG.root.getWorldQuaternion(new Q()).multiply(q).multiply(RG.chest.q.clone().invert()); }
  // 上半身：從站姿一節一節往前彎，繞登山客的左右軸轉（世界方向），骨盆放開頭那一格的位置，高度最後再算
  function selfBody(RG, B, SB, legs, V, Q){
    const m = B.m, D = Math.PI / 180, gq = selfFrame(RG, V, Q), ax = new V(1, 0, 0).applyQuaternion(gq), wq = o => o.getWorldQuaternion(new Q());
    const turn = (o, a, deg) => { if (!o || !deg) return; const w = wq(o), p = wq(o.parent); o.quaternion.copy(p.invert().multiply(new Q().setFromAxisAngle(a, deg * D).multiply(w))); o.updateMatrixWorld(true); };
    [m.Hips, m.Spine, m.Spine1, m.Chest].forEach((o, i) => turn(o, ax, -SB.lean[i])); turn(m.Neck, ax, -SB.nk * 0.5); turn(m.Head, ax, -SB.nk * 0.5);
    const cz = new V(0, 0, -1).applyQuaternion(wq(m.Chest).multiply(RG.chest.q.clone().invert()));   // 肩膀：鎖骨繞胸口的前後軸往上抬
    for (let i = 0; i < 2; i++) { const a = RG[i] && RG[i].arm && RG[i].arm.b, c = a && a.parent; if (!c || !c.isBone || c === m.Chest) continue; const y0 = a.getWorldPosition(new V()).y, q0 = c.quaternion.clone(); turn(c, cz, 1); const sg = a.getWorldPosition(new V()).y > y0 ? 1 : -1; c.quaternion.copy(q0); c.updateMatrixWorld(true); turn(c, cz, sg * SB.clav); if (i === 1 && SB.ret) turn(c, new V(0, 1, 0).applyQuaternion(gq), -SB.ret); }
  }
  // 骨盆的位置：兩腳踝中間往後 hip[0]、往上 hip[1]；喘氣時高度照支撐膝蓋彎幾度算
  function selfHips(RG, B, SB, legs, V){
    const hp = B.m.Hips, Q = hp.quaternion.constructor, gq = selfFrame(RG, V, Q), bk = new V(0, 0, 1).applyQuaternion(gq); if (!legs[0] || !legs[1]) return;
    const J = [0, 1].map(i => RG[i].thigh.b.getWorldPosition(new V())), mid = J[0].clone().add(J[1]).multiplyScalar(0.5), F = legs[0].P.clone().add(legs[1].P).multiplyScalar(0.5), sd = new V(1, 0, 0).applyQuaternion(gq), sc = RG.root.getWorldScale(new V()).y / (RG.k || 1) || 1;
    const st = SB.zb != null, a = st ? SB.zb : SB.hw, cx = st ? Math.max(SB.zb, SB.yb) : SB.hw;   // 左右：慢慢移到兩腳正中間
    let T = mid.clone(); const off = mid.clone().sub(F); T.addScaledVector(sd, -off.dot(sd) * cx).addScaledVector(bk, (SB.hip[0] * sc - off.dot(bk)) * a);
    if (SB.hip[1] != null) T.y = mid.y + (F.y + SB.hip[1] * sc - mid.y) * SB.yb;
    else { const ys = [0, 1].map(i => { const L = RG[i], H = J[i].clone().add(T).sub(mid), l1 = J[i].distanceTo(L.shin.b.getWorldPosition(new V())), l2 = L.shin.b.getWorldPosition(new V()).distanceTo(L.foot.b.getWorldPosition(new V())), P = legs[i].P, d2 = l1 * l1 + l2 * l2 + 2 * l1 * l2 * Math.cos(SB.knee * Math.PI / 180), h2 = (P.x - H.x) ** 2 + (P.z - H.z) ** 2; return P.y + Math.sqrt(Math.max(0, d2 - h2)) - H.y; }); T.y = mid.y + (ys[0] + ys[1]) / 2 * SB.hw; }
    hp.position.copy(hp.parent.worldToLocal(hp.getWorldPosition(new V()).add(T).sub(mid))); B.root.updateMatrixWorld(true);
  }
  // 看風景（主控 2026-12-26）：待機加上頭和上背慢慢左右看，手臂不動。yaw：第 t 秒轉幾度（正＝先看的那一邊；up：頭比待機抬高幾度，看遠的地方；遊戲停 2.2～3 秒，side＝景在哪邊，1 右、-1 左）；part：上背、脖子、頭各分幾成
  const LOOK = { side:{ look:1, look_l:-1 }, base:'idle', part:[0.2, 0.35, 0.45], up:7, yaw:(t, side) => 32 * sm5((t - 0.05) / 0.95) - (side < 0 ? 40 : 54) * sm5((t - 1.3) / 1.3),
    base_l:[-50, 12, 8, 8] };   // base_l：待機的骨盆、胸口、頭本來就偏右（25、19、11 度），看左邊時換成一樣多的偏左 [骨盆, 上背, 脖子, 頭]；看左邊停住後只帶回中間附近
  function lookTurn(RG, B, deg, w1, V, Q, side){
    const m = B.m, rt = new V(1, 0, 0).applyQuaternion(m.Chest.getWorldQuaternion(new Q()).multiply(RG.chest.q.clone().invert())), up = new V(0, 1, 0).applyQuaternion(selfFrame(RG, V, Q)); [m.Hips, m.Chest, m.Neck, m.Head].forEach((o, n) => { const i = n - 1, a = (n ? deg * LOOK.part[i] : 0) + (side < 0 ? LOOK.base_l[n] * w1 : 0); if (!o || !a && !n) return; const w = o.getWorldQuaternion(new Q()), p = o.parent.getWorldQuaternion(new Q()); o.quaternion.copy(p.invert().multiply(new Q().setFromAxisAngle(up, -a * Math.PI / 180)).multiply(new Q().setFromAxisAngle(rt, i > 0 ? LOOK.up / 2 * w1 * Math.PI / 180 : 0)).multiply(w)); o.updateMatrixWorld(true); });
  }
  // 這個動作的身體用哪個動作檔（data、看風景的 LOOK.base）；IDLEB、KNEE、SHFIX.pin 照這個判斷，身體用待機的都套待機的修正，不一個個列名字
  const bodyOf = id => (META[id] && META[id].data) || (LOOK.side[id] ? LOOK.base : id);
  // 腳尖朝哪（水平方向）：照腳掌的左右軸算，腳跟抬多高都一樣。直接看腳趾在腳踝的哪邊，腳跟抬到 50 度時會偏到旁邊，靴子跟著往外撇
  function footFwd(RG, L, V, Q){ const a = RG.rest && L.toe && RG.rest.get(L.foot.b), b = a && RG.rest.get(L.toe.b); if (!b) return null; const up = new V(0, 1, 0), z = new V(), p = new V(), qa = new Q(), t = new V().setFromMatrixPosition(b); a.decompose(p, qa, z); t.sub(p).transformDirection(RG.root.matrixWorld); t.y = 0; if (t.lengthSq() < 1e-10) return null;
    const s = new V().crossVectors(up, t).applyQuaternion(L.foot.b.getWorldQuaternion(new Q()).multiply(RG.root.getWorldQuaternion(new Q()).multiply(qa).invert())); s.y = 0; return s.lengthSq() < 1e-10 ? null : s.cross(up); }
  // 身體站定幾成（k）才接手幾成：彎腰、低頭、肩膀、骨盆、兩隻手全部照同一個份量
  const selfK = (S, k) => { if (!S || k >= 1) return S; const c = (o, ks) => { const n = Object.assign({}, o); for (const x of ks) if (n[x] != null) n[x] *= k; return n; };
    const h = o => c(o, ['a', 'c', 'rel', 'roll']); return Object.assign(c(S, ['w', 'hw', 'zb', 'yb', 'nk', 'clav']), { lean:S.lean.map(v => v * k), hands:Array.isArray(S.hands) ? S.hands.map(o => o && h(o)) : S.hands && h(S.hands) }); };
  function apply(RG, id, t, ctx){
    const kS = ctx && ctx.k != null ? ctx.k : 1, A = META[id], SB = SELF[id] ? selfK(SELF[id](t, ctx && ctx.out), kS) : null, D = SB ? SB : DATA[id]; if (!A || !D || !REST || !RG || !RG.hips) return null;
    const w = SB ? SB.w : (ctx && ctx.w != null ? ctx.w : weight(A, t, ctx && ctx.out)) * kS, info = { y:0, w, pole:w > 1e-4 ? D.pole || 'hold' : 'hold', ph:D.prop || null, prop:null };
    const x = (A.loop ? ((t % A.loop) + A.loop) % A.loop : Math.min(Math.max(slowT(id, t), 0), A.dur - (SLOW[id] ? SLOW[id][2] : 0))) * D.fps, n = D.n;
    if (D.prop) { const p = D.prop, tt = x / D.fps; info.prop = { id:p.id, hand:p.hand, w:sm((tt - p.grab + 0.1) / 0.2) * (1 - sm((tt - p.rel + 0.1) / 0.2)), m:p.mouth ? sm((tt - p.mouth[0]) / (p.mouth[1] - p.mouth[0])) * (1 - sm((tt - p.mouth[2]) / (p.mouth[3] - p.mouth[2]))) : 0 }; }   // m：水壺口對著嘴喝（0～1）
    if (w <= 1e-4) return info;   // 份量 0：站姿原封不動（第一格、做完那格跟站好時一模一樣）
    const B = bones(RG), Q = RG.hips.b.quaternion.constructor, V = RG.hips.b.position.constructor, q = new Q(), t1 = new Q(), t2 = new Q();
    B.root.updateMatrixWorld(true);
    const pre = [0, 1].map(i => { const h = RG[i] && RG[i].hand; return h ? { P:h.getWorldPosition(new V()), Q:h.getWorldQuaternion(new Q()) } : null; }), pls = [];
    for (const c of B.root.children) for (const x of c.children || []) { const sk = x.isSkinnedMesh && x.skeleton; if (!sk || sk.bones.length !== 2 || !sk.bones.every(b => b.parent === B.root) || !x.geometry) continue; if (!x.geometry.boundingBox) x.geometry.computeBoundingBox(); const len = -x.geometry.boundingBox.min.y;   // 杖（只讀，full3d 掛在登山客底下的兩根骨頭）：握把位置、杖尖、杖長
      for (const b of sk.bones) { const G = b.getWorldPosition(new V()), tp = b.localToWorld(new V(0, -len, 0)), lw = tp.distanceTo(G); pls.push({ G, tip:tp, len:lw, sc:lw / len }); } }
    if (ctx && ctx.poles) ctx.poles.forEach(e => e && pls.push({ G:e.G, tip:e.tip, len:e.L, sc:1 }));   // full3d 傳來的杖（站姿：握把、杖尖、杖長）
    pre.forEach(p => { if (!p) return; let b = null; for (const e of pls) if (!b || e.G.distanceTo(p.P) < b.G.distanceTo(p.P)) b = e; if (b && b.G.distanceTo(p.P) < 0.25) { p.tip = b.tip; p.len = b.len; p.sc = b.sc; } });   // 站姿兩隻手握杖的位置和朝向（待機、揮手拿杖的手放回這裡）
    // 站姿先記下來：兩隻腳的位置和朝向、膝蓋往哪邊彎、腳尖朝哪（大腿、小腿自己的座標裡），擺完動作再照這些把腿放回去
    const legs = [0, 1].map(i => { const L = RG[i]; if (!L || !L.foot || !L.thigh || !L.shin) return null;
      const wp = o => o.getWorldPosition(new V()), H = wp(L.thigh.b), K = wp(L.shin.b), Af = wp(L.foot.b), dn = Af.clone().sub(H).normalize(), kp = K.clone().sub(H); kp.addScaledVector(dn, -kp.dot(dn));
      const fw = footFwd(RG, L, V, Q) || (L.toe ? wp(L.toe.b).sub(Af) : new V(0, 0, 1).applyQuaternion(L.foot.b.getWorldQuaternion(new Q()))); fw.y = 0; fw.normalize();
      return { P:Af.clone(), r0:Math.max(REACH, Af.distanceTo(H) / (H.distanceTo(K) + K.distanceTo(Af))), W:L.foot.b.getWorldQuaternion(new Q()), toe:L.toe, kp:kp.lengthSq() > 1e-6 ? kp.normalize() : null, fw, fT:fw.clone().applyQuaternion(L.thigh.b.getWorldQuaternion(new Q()).invert()), fS:fw.clone().applyQuaternion(L.shin.b.getWorldQuaternion(new Q()).invert()) }; });
    const keep = new Set(); for (let k = 0; k < 2; k++) { const L = RG[k]; if (legs[k]) [L.thigh, L.shin, L.foot, L.toe].forEach(o => o && keep.add(o.b)); }   // 腿照站姿的轉角出發，等一下反算（動作檔的大腿轉角帶著扭轉，照抄會 O 型腿）
    const pm = D.pole || 'hold', fr = new RegExp('^(' + [pm !== 'oneL' || D.prop ? 'Right' : '', 'Left'].filter(Boolean).join('|') + ')Digit');   // 握著杖（或水壺）的手，手指照站姿握著不打開
    for (const name in D.q) if (fr.test(name) && B.m[name]) keep.add(B.m[name]);
    let i = Math.floor(x), f = x - i, j; if (A.loop) { i %= n; j = (i + 1) % n; } else { i = Math.min(i, n - 1); j = Math.min(i + 1, n - 1); if (i === n - 1) f = 0; }
    for (const name in D.q) { const b = B.m[name]; if (!b || keep.has(b)) continue; const a0 = D.q[name];
      const base = t1.copy(b.quaternion), tg = qAt(D, name, i, j, f, q, t2, new Q()); if (!tg) continue;   // 從畫面上現在的樣子慢慢換過去（手握杖、手指彎著也是）
      const sg = base.x * a0[0] + base.y * a0[1] + base.z * a0[2] + base.w * a0[3] < 0 ? -1 : 1;   // 走哪條路照動作第一格決定，整個動作都一樣
      slerpS(b.quaternion, base, tg, sg, w); }
    if (SB) selfBody(RG, B, SB, legs, V, Q);
    neckCap(B, V, Q);
    if (ctx && ctx.look) lookTurn(RG, B, LOOK.yaw(t, ctx.look) * ctx.look * w, w, V, Q, ctx.look);
    const hp = B.m.Hips, H0 = REST.hips, hv = k => SB ? 0 : (D.hips[i * 3 + k] * (1 - f) + D.hips[j * 3 + k] * f) / 1e4;
    const hk = HIPK[id] || [1, 1, 1]; if (hp && !SB) hp.position.set(hp.position.x + (hv(0) - H0[0]) * w * hk[0], hp.position.y + (hv(1) - H0[1]) * w * hk[1], hp.position.z + (hv(2) - H0[2]) * w * hk[2]);   // 骨盆從站姿現在的位置加上動作的移動
    B.root.updateMatrixWorld(true);
    if (IDLEB.acts.includes(bodyOf(id)) && hp && RG[0] && RG[1] && RG[0].thigh && RG[1].thigh) { const hl = RG[0].thigh.b.getWorldPosition(new V()).sub(RG[1].thigh.b.getWorldPosition(new V())); hl.y = 0;
      if (hl.lengthSq() > 1e-10) { hl.normalize(); const p = hp.getWorldPosition(new V()).addScaledVector(hl, IDLEB.sway * Math.sin(2 * Math.PI * t / IDLEB.per[1]) * w); hp.position.copy(hp.parent.worldToLocal(p)); }
      const br = (0.5 - 0.5 * Math.cos(2 * Math.PI * t / IDLEB.per[0])) * w; if (RG.chest) { RG.chest.b.quaternion.multiply(new Q().setFromAxisAngle(new V(1, 0, 0), -IDLEB.chest * Math.PI / 180 * br)); RG.chest.b.updateMatrixWorld(true); }
      for (let i = 0; i < 2; i++) { const a = RG[i] && RG[i].arm && RG[i].arm.b, c = a && a.parent; if (!c || !c.isBone) continue; const y0 = a.getWorldPosition(new V()).y, q0 = c.quaternion.clone(), ax = new V(0, 0, 1), dq = sg => new Q().setFromAxisAngle(ax, sg * IDLEB.clav * Math.PI / 180 * br);
        c.quaternion.copy(q0).multiply(dq(1)); c.updateMatrixWorld(true); const up = a.getWorldPosition(new V()).y >= y0; c.quaternion.copy(q0).multiply(dq(up ? 1 : -1)); c.updateMatrixWorld(true); }
      B.root.updateMatrixWorld(true); }
    if ((SB || IDLEB.acts.includes(bodyOf(id))) && RG.rest && RG.root && legs[0] && legs[1]) { const rq = M => { const q = new Q(), p = new V(), z = new V(); M.decompose(p, q, z); return q; }, rp = M => new V().setFromMatrixPosition(M), Rw = RG.root.matrixWorld, gy = [];   // 鞋底踩平（主控 2026-12-26：正面有幾格靴子外側翹起來）
      for (let k = 0; k < 2; k++) { const L = RG[k], g = legs[k], mf = RG.rest.get(L.foot.b); if (!mf) continue; const fr = rp(mf).applyMatrix4(Rw), tr = g.toe && RG.rest.get(g.toe.b) ? rp(RG.rest.get(g.toe.b)).applyMatrix4(Rw).sub(fr) : null; if (!tr) continue; tr.y = 0; if (tr.lengthSq() < 1e-10) continue; tr.normalize();
        const yaw = new Q().setFromUnitVectors(tr, g.fw), Wf = yaw.multiply(RG.root.getWorldQuaternion(new Q()).multiply(rq(mf))); g.W = g.W.clone().slerp(Wf, w); gy.push(g.P.y - (fr.y - RG.root.getWorldPosition(new V()).y)); g.hA = fr.y - RG.root.getWorldPosition(new V()).y; }
      if (gy.length === 2) { const g0 = Math.min(gy[0], gy[1]); for (let k = 0; k < 2; k++) if (legs[k].hA != null) legs[k].P.y += (g0 + legs[k].hA - legs[k].P.y) * w; } }
    if (SB) selfHips(RG, B, SB, legs, V);
    // 腳搆不到（彎腰、往後坐時骨盆往後跑）：骨盆往下放到兩隻腳都踩得到
    const reach = () => { if (!hp) return; let dr = 0;   // 腿最多伸到幾成：從站姿現在伸到幾成（r0）照份量換到 REACH（膝蓋角度跟「少伸幾成」的平方根成正比）。以前份量快到 0 還照 REACH，動作一結束膝蓋一格打直 5～7 度
      const cl = g => 1 - (Math.sqrt(Math.max(0, 1 - g.r0)) * (1 - w) + Math.sqrt(1 - REACH) * w) ** 2; for (let k = 0; k < 2; k++) { const L = RG[k]; if (!legs[k]) continue;
        const H = L.thigh.b.getWorldPosition(new V()), K = L.shin.b.getWorldPosition(new V()), Af = L.foot.b.getWorldPosition(new V()), R = (H.distanceTo(K) + K.distanceTo(Af)) * cl(legs[k]), P = legs[k].P, h2 = (P.x - H.x) ** 2 + (P.z - H.z) ** 2;
        if (H.distanceTo(P) > R && h2 < R * R) dr = Math.max(dr, H.y - P.y - Math.sqrt(R * R - h2)); }
      if (dr > 0) { const p = hp.getWorldPosition(new V()); p.y -= dr; hp.position.copy(hp.parent.worldToLocal(p)); B.root.updateMatrixWorld(true); } }; reach();
    if (hp && IDLEB.acts.includes(bodyOf(id)) && legs[0] && legs[1]) { const P0 = legs[0].P, P1 = legs[1].P, d = new V(P1.x - P0.x, 0, P1.z - P0.z), L2 = d.lengthSq(), p = hp.getWorldPosition(new V());
      if (L2 > 4 * IDLEB.com * IDLEB.com) { const s = ((p.x - P0.x) * d.x + (p.z - P0.z) * d.z) / L2, mn = IDLEB.com / Math.sqrt(L2), sc = Math.min(1 - mn, Math.max(mn, s)); if (sc !== s) { p.x += (sc - s) * d.x * w; p.z += (sc - s) * d.z * w; hp.position.copy(hp.parent.worldToLocal(p)); B.root.updateMatrixWorld(true); } } }
    if (hp && IDLEB.acts.includes(bodyOf(id)) && legs[0] && legs[1]) { const Dg = Math.PI / 180, ys = [0, 1].map(k => { const L = RG[k], H = L.thigh.b.getWorldPosition(new V()), l1 = H.distanceTo(L.shin.b.getWorldPosition(new V())), l2 = L.shin.b.getWorldPosition(new V()).distanceTo(L.foot.b.getWorldPosition(new V())), P = legs[k].P, h2 = (P.x - H.x) ** 2 + (P.z - H.z) ** 2;
        return { H, h2, y:th => { const d = Math.sqrt(l1 * l1 + l2 * l2 + 2 * l1 * l2 * Math.cos(th * Dg)); return d * d > h2 ? P.y + Math.sqrt(d * d - h2) : -1e9; } }; });
      const a0 = Math.min(1, Math.max(0, 0.5 + (ys[1].h2 - ys[0].h2) / (2 * IDLEB.h2))), a = a0 * a0 * (3 - 2 * a0), yS = a * ys[0].y(IDLEB.knee[0]) + (1 - a) * ys[1].y(IDLEB.knee[0]), yF = a * ys[1].y(IDLEB.knee[1]) + (1 - a) * ys[0].y(IDLEB.knee[1]), k = IDLEB.soft;   // a：左腳是支撐腳的成數（腳在骨盆正下方比較近的那隻）
      const lo = Math.min(yS, yF), yT = lo - k * Math.log(Math.exp((lo - yS) / k) + Math.exp((lo - yF) / k)), Hy = a * ys[0].H.y + (1 - a) * ys[1].H.y, dy = (yT - Hy) * w;
      if (yT > -1e8) { const p = hp.getWorldPosition(new V()); p.y += dy; hp.position.copy(hp.parent.worldToLocal(p)); B.root.updateMatrixWorld(true); } }
    if (ctx && ctx.look) reach();   // 看風景：骨盆會轉，待機算完高度後再確認一次兩隻腳都踩得到
    for (let k = 0; k < 2; k++) { const L = RG[k], g = legs[k]; if (!g) continue;
      const H = L.thigh.b.getWorldPosition(new V()), dn = g.P.clone().sub(H).normalize(), fq = g.fw.clone(); if ((SB || KNEE.acts.includes(bodyOf(id))) && RG[0] && RG[1] && RG[0].thigh && RG[1].thigh) { const hl = RG[0].thigh.b.getWorldPosition(new V()).sub(RG[1].thigh.b.getWorldPosition(new V())), pf = new V(-hl.z, 0, hl.x); if (pf.lengthSq() > 1e-10) { pf.normalize(); if (pf.dot(g.fw) < 0) pf.negate(); fq.add(pf).normalize(); } }
      const fp = fq.addScaledVector(dn, -fq.dot(dn)).normalize();   // 膝蓋往腳尖那邊彎
      const pole = g.kp ? g.kp.clone().multiplyScalar(1 - w).addScaledVector(fp, w) : fp; pole.addScaledVector(dn, -pole.dot(dn)); if (pole.lengthSq() < 1e-8) pole.copy(fp); pole.normalize();
      legIK(L.thigh.b, L.shin.b, L.foot.b, g.P, g.W, pole, g.fT, g.fS, w, V, Q); }
    if (!SB && w > 1e-4 && RG.rest && RG.chest) armPose(RG, id, pre, t, V, Q);
    if (SHFIX.acts.includes(id)) shoulderFix(RG, id, info, w, V, Q);
    if (SB) { info.hands = SB.hands; info.drink = SB.drink; }
    return info;
  }
  // 動作結束：手指、肩膀這些站姿不會重擺的骨頭放回原位，骨盆放回站好的位置
  function reset(RG){
    if (!REST || !RG || !RG.hips) return; const B = bones(RG);
    for (const name in REST.q) { const b = B.m[name]; if (b && !B.inAll.has(b)) { const r = REST.q[name]; b.quaternion.set(r[0], r[1], r[2], r[3]); } }
    if (B.m.Hips) B.m.Hips.position.set(REST.hips[0], REST.hips[1], REST.hips[2]);
  }
  SX.moves3d = { ACTS, backOut:BACK_OUT, ready, apply, reset, has:id => !!DATA[id] || !!SELF[id] || !!LOOK.side[id], self:id => !!SELF[id], LOOK, dataKey:() => JSON.stringify([REST, ACTS, ACTS.map(a => SELFDATA[a.id] || DATA[a.id] || null)]) };   // dataKey：手臂表核對動作資料的指紋用
})();
