# -*- coding: utf-8 -*-
"""寵物 3D 打包：主人收下的外形、貼圖、動作 → art/pets/<id>.bin（一個 gzip 檔：模型＋用到的動作）和 art/pets/<id>.webp（貼圖）。
只換存法，不改外形和動作。讀的程式是 js/pet3d.js。用法：python art/pet3d_pack.py pets3d資料夾 上好色的寵物資料夾
黑熊、石虎已經包好、還沒有外框網格的檔：python art/pet3d_pack.py 補外框 收下的pets資料夾 bear leopardcat"""
import sys, os, json, struct, gzip, hashlib, heapq, shutil, numpy as np
from scipy.spatial.transform import Rotation as Ro
from PIL import Image
P, SK = sys.argv[1:3]; OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'pets')
C = np.array([[1., 0, 0], [0, 0, 1], [0, -1, 0]])     # 原本 x 右、y 前、z 上（公分）→ x 右、y 上、-z 前（公尺）
UNIT, TEX, IDLE, EDGE = 1 / 20000., 512, 3, 0.2       # 位置一格 0.005 公分；貼圖邊長；站著等每幾格留一格（中間用內插）；外框用身體幾成的面數
HELP = {'pit': ('chest', 'fore'), 'flk': ('pelvis', 'fem'), 'wri': ('fore', 'hand'), 'hok': ('tib', 'foot'), 'pawf': ('hand', 'fing'), 'pawh': ('foot', 'toe')}   # 輔助骨：轉角是兩根骨頭的正中間，遊戲裡現算，不用存

def glb(f):
    b = open(f, 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + n]); o = 28 + n; T = {5126: '<f4', 5121: 'u1', 5123: '<u2'}; K = {'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'SCALAR': 1}
    def acc(i):
        a = j['accessors'][i]; v = j['bufferViews'][a['bufferView']]; k = K[a['type']]; return np.frombuffer(b, T[a['componentType']], a['count'] * k, o + v.get('byteOffset', 0)).reshape(-1, k)
    p = j['meshes'][0]['primitives'][0]; return {k: acc(i) for k, i in p['attributes'].items()}, acc(p['indices']).ravel()

def planes(a):                                        # 一格一格的差、高低位元組分開排：壓縮得小很多
    d = np.diff(a.reshape(len(a), -1).astype(np.int32), axis=0, prepend=0).astype('<i2').T.copy(); b = d.view('u1').reshape(-1, 2); return b[:, 0].tobytes() + b[:, 1].tobytes()

def thin(V, W, ix, part):
    """外框用的少面網格：只挑原本的點、不加新點（所以骨頭權重照用），把最不影響外形的邊一條條併掉，剩 part 成的面。回傳新的三角形"""
    _, first, same = np.unique(np.round(V / 1e-6).astype(np.int64), axis=0, return_index=True, return_inverse=True); T = same.ravel()[ix.reshape(-1, 3)]; T = T[(T[:, 0] != T[:, 1]) & (T[:, 1] != T[:, 2]) & (T[:, 2] != T[:, 0])]; X = V[first].astype(float); S = W[first]
    norm = lambda a: a / max(1e-20, np.sqrt(a @ a)); face = lambda t: np.cross(X[t[1]] - X[t[0]], X[t[2]] - X[t[0]]); T = [list(map(int, t)) for t in T]; live = [True] * len(T); near = [set() for _ in X]; Q = np.zeros((len(X), 4, 4)); ver = [0] * len(X); heap = []
    for i, t in enumerate(T):
        n = face(t); area = np.sqrt(n @ n) / 2; u = norm(n); p = np.r_[u, -u @ X[t[0]]]; q = np.outer(p, p) * area
        for a in t: near[a].add(i); Q[a] += q
    side = {}
    for t in T:
        for k in range(3): e = tuple(sorted((t[k], t[(k + 1) % 3]))); side[e] = side.get(e, 0) + 1
    rim = {a for e, c in side.items() if c != 2 for a in e}     # 開口的邊不動
    ring = lambda a: {b for i in near[a] for b in T[i]} - {a}
    def push(a):
        if a in rim: return
        for b in ring(a): h = np.r_[X[b], 1.]; d = X[a] - X[b]; heapq.heappush(heap, (float(h @ (Q[a] + Q[b]) @ h) + 1e-3 * float(d @ d) ** 2 + 1e-2 * float(d @ d) ** 2 * float(np.abs(S[a] - S[b]).sum()), a, b, ver[a], ver[b]))
    for a in range(len(X)): push(a)
    left, goal = len(T), int(len(T) * part)
    while left > goal and heap:
        _, a, b, va, vb = heapq.heappop(heap)
        if va != ver[a] or vb != ver[b] or not near[a]: continue
        gone = near[a] & near[b]; stay = near[a] - gone
        if len(gone) != 2 or len(ring(a) & ring(b)) != 2: continue
        def flips(i): t = [b if x == a else x for x in T[i]]; m, n = norm(face(T[i])), norm(face(t)); return m @ n < 0.5
        if any(flips(i) for i in stay): continue
        for i in gone:
            for x in T[i]: near[x].discard(i)
            live[i] = False
        for i in stay: T[i] = [b if x == a else x for x in T[i]]; near[b].add(i)
        near[a] = set(); Q[b] += Q[a]; ver[a] += 1; ver[b] += 1; left -= len(gone); push(b)
        for x in ring(b): push(x)
    return first[np.array([t for t, k in zip(T, live) if k])].ravel()

def order(ix):
    """三角形重排：剛算過的點盡量馬上再用，顯示卡少算幾次"""
    T = ix.reshape(-1, 3).tolist(); near = {}; out = []; done = [False] * len(T); q = []
    for i, t in enumerate(T):
        for a in t: near.setdefault(a, []).append(i)
    p = 0
    while len(out) < len(T):
        best = max(((sum(x in q for x in T[i]), -i) for a in q for i in near[a] if not done[i]), default=None)
        if best is None:
            while done[p]: p += 1
            best = (0, -p)
        i = -best[1]; done[i] = True; out.append(T[i])
        for x in T[i]:
            if x in q: q.remove(x)
            q.append(x)
        q = q[-14:]
    return np.array(out).ravel()

def pack(id_, names, par, HD, clips, info):
    HDg = np.asarray(HD, float) @ C.T * .01; at, ix = glb(f'{SK}/{id_}_skin.glb'); head = {'id': id_, 'fps': 45, 'unit': UNIT, 'bones': names, 'par': par, 'rest': np.round(HDg, 5).tolist(), 'help': {k: list(v) for k, v in HELP.items()}, 'clips': {}, **info}
    main = [i for i, n in enumerate(names) if n[:-1] not in HELP]; head['main'] = main; buf = b''
    def add(b):
        nonlocal buf; o = len(buf); buf += b + b'\0' * (-len(b) % 4); return o
    V = at['POSITION']; lo, hi = V.min(0), V.max(0); W = np.round(at['WEIGHTS_0'] * 255).astype(int); W[np.arange(len(W)), W.argmax(1)] += 255 - W.sum(1); nv = len(V); m = np.zeros(nv, dtype=[('p', '<u2', 4), ('n', 'i1', 4), ('j', 'u1', 4), ('w', 'u1', 4), ('t', '<u2', 2)])
    m['p'][:, :3] = np.round((V - lo) / (hi - lo) * 65535); m['n'][:, :3] = np.round(at['NORMAL'] * 127); m['j'] = at['JOINTS_0']; m['w'] = W; m['t'] = np.round(np.clip(at['TEXCOORD_0'], 0, 1) * 65535)
    head['mesh'] = {'nv': nv, 'ni': len(ix), 'lo': lo.tolist(), 'size': (hi - lo).tolist(), 'no': 0, 'v': add(m.tobytes()), 'i': 0}; J = np.zeros((nv, len(names))); np.add.at(J, (np.arange(nv)[:, None], at['JOINTS_0'].astype(int)), at['WEIGHTS_0']); ox = order(thin(V, J, ix, EDGE)); head['mesh'].update(no=len(ox), i=add(np.r_[order(ix), ox].astype('<u2').tobytes()))   # no：後面接著外框的三角形
    for k, (M, adv, every, q) in clips.items():
        M = np.asarray(M, float); R = C @ M[..., :3] @ C.T; pos = (np.einsum('fbij,bj->fbi', M[..., :3], np.asarray(HD, float)) + M[..., 3]) @ C.T * .01; RL, PL = R.copy(), pos.copy()
        for i, p in enumerate(par):
            if p >= 0: RL[:, i] = R[:, p].transpose(0, 2, 1) @ R[:, i]; PL[:, i] = np.einsum('fji,fj->fi', R[:, p], pos[:, i] - pos[:, p])
        n = len(M); u = Ro.from_matrix(RL.reshape(-1, 3, 3)).as_quat().reshape(n, -1, 4)
        for f in range(1, n): s = np.sign((u[f] * u[f - 1]).sum(-1)); s[s == 0] = 1; u[f] *= s[:, None]
        a = np.concatenate([np.round(u * 32767), np.round(PL / UNIT)], 2)[::every][:, main]; assert np.abs(a).max() < 32768; a = a.astype('<i2')
        head['clips'][k] = {'n': len(a), 'every': every, 'at': add(planes(a)), 'adv': [round(float(x) * .01, 6) for x in adv], **q}
    h = json.dumps(head, ensure_ascii=False, separators=(',', ':')).encode(); h += b' ' * (-(len(h) + 4) % 4); z = gzip.compress(struct.pack('<I', len(h)) + h + buf, 9, mtime=0); os.makedirs(OUT, exist_ok=True)
    open(f'{OUT}/{id_}.bin', 'wb').write(z); Image.open(f'{SK}/{id_}_skin.webp').convert('RGB').resize((TEX, TEX), Image.LANCZOS).save(f'{OUT}/{id_}.webp', quality=88, method=6)
    print(id_, '模型加動作', len(z) // 1024, 'KB、貼圖', os.path.getsize(f'{OUT}/{id_}.webp') // 1024, 'KB；', {k: v['n'] for k, v in head['clips'].items()})

def shiba():
    L = f'{P}/shiba/第3關B_骨架/'; D = json.load(open(L + '鎖定_當場算/隨時走表.json', encoding='utf-8')); z = lambda f: np.load(L + f)
    a, s, t, c, h = z('鎖定_走路小跑/動作48格.npz'), z('鎖定_站著等/站著等_動作.npz'), z('鎖定_隨時走停/隨時走停_動作.npz'), z('鎖定_換步/換步48格.npz'), z('鎖定_小跑停/out/小跑停_動作.npz'); cum = lambda x: np.r_[0, np.cumsum(x)]; r = np.arange(48) / 48
    # next：播完接哪個動作的第幾格；from：從哪個動作的第幾格進來；stride：一圈走幾公尺（照《柴犬動作總表》）
    K = {'walk': (a['走路'], r * float(a['走路步幅']), 1, {'loop': 1, 'stride': float(a['走路步幅']) / 100}), 'trot': (a['小跑'], r * float(a['小跑步幅']), 1, {'loop': 1, 'stride': float(a['小跑步幅']) / 100}), 'idle': (s['站著等'], [0], IDLE, {'loop': 1, 'stride': 0}),
         'start': (s['起步'], cum(s['起步_每格前進']), 1, {'from': ['idle', 0], 'next': ['walk', 8]}), 'w2t': (c['走路變小跑'], cum(c['走路變小跑_每格前進']), 1, {'from': ['walk', 29], 'next': ['trot', 24]}), 't2w': (c['小跑變走路'], cum(c['小跑變走路_每格前進']), 1, {'from': ['trot', 43], 'next': ['walk', 32]})}
    for k in (12, 20, 36, 44): K[f'stop{k}'] = (t[f'停{k}'], cum(t[f'停{k}_每格前進']), 1, {'from': ['walk', k], 'next': ['idle', 0]})
    for k in (7, 19, 31, 43): K[f'halt{k}'] = (h[f'小跑停{k}'], cum(h[f'小跑停{k}_每格前進']), 1, {'from': ['trot', k], 'next': ['idle', 0]})
    legs = {s0 + s: [x + s for x in b] for s0, b in (('F', ('hum', 'fore', 'hand', 'fing')), ('B', ('fem', 'tib', 'foot', 'toe'))) for s in 'LR'}
    pack('shiba', D['N'], D['PAR'], D['HD'], K, {'legs': legs, 'keep': [[k, v] for k, v in enumerate(D['剩'])]})

def outline(src, id_):
    """收下的包好的檔（外框還是整個身體的面）→ 三角形重排、後面接少面外框；點、貼圖、動作一個數字都不改"""
    b = gzip.decompress(open(f'{src}/{id_}.bin', 'rb').read()); n = struct.unpack('<I', b[:4])[0]; h = json.loads(b[4:4 + n]); d = b[4 + n:]; m = h['mesh']; assert not m.get('no') and not any(m['i'] < c['at'] < m['i'] + m['ni'] * 2 for c in h['clips'].values())
    v = np.frombuffer(d, dtype=[('p', '<u2', 4), ('n', 'i1', 4), ('j', 'u1', 4), ('w', 'u1', 4), ('t', '<u2', 2)], count=m['nv'], offset=m['v']); ix = np.frombuffer(d, '<u2', m['ni'], m['i']).astype(int)
    J = np.zeros((m['nv'], len(h['bones']))); np.add.at(J, (np.arange(m['nv'])[:, None], v['j'].astype(int)), v['w'] / 255.); ox = order(thin(v['p'][:, :3] / 65535. * m['size'] + m['lo'], J, ix, EDGE)); m.update(no=len(ox), i=len(d)); d += np.r_[order(ix), ox].astype('<u2').tobytes()
    old, end = len(d) - (m['ni'] + m['no']) * 2, m['v'] + m['nv'] * 24; at = sorted([(c['at'], c) for c in h['clips'].values()], key=lambda x: x[0]); out = d[m['v']:end]; m['v'] = 0; out += b'\0' * (-len(out) % 4); m['i'], new = len(out), d[old:]; out += new + b'\0' * (-len(new) % 4)
    for a, c in at: z = d[a:a + c['n'] * len(h['main']) * 14]; c['at'] = len(out); out += z + b'\0' * (-len(z) % 4)
    j = json.dumps(h, ensure_ascii=False, separators=(',', ':')).encode(); j += b' ' * (-(len(j) + 4) % 4); open(f'{OUT}/{id_}.bin', 'wb').write(gzip.compress(struct.pack('<I', len(j)) + j + out, 9, mtime=0)); shutil.copyfile(f'{src}/{id_}.webp', f'{OUT}/{id_}.webp')
    print(id_, '身體', m['ni'] // 3, '面、外框', m['no'] // 3, '面；模型加動作', os.path.getsize(f'{OUT}/{id_}.bin') // 1024, 'KB')

if P == '補外框': [outline(SK, k) for k in sys.argv[3:]]
else: shiba()
with open(f'{OUT}/files.json', 'w', newline='') as o: json.dump({f: hashlib.sha1(open(f'{OUT}/{f}', 'rb').read()).hexdigest()[:8] for f in sorted(os.listdir(OUT)) if f != 'files.json'}, o)   # 檔案指紋：檔換了網址才會變
