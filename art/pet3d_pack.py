# -*- coding: utf-8 -*-
"""寵物 3D 打包：主人收下的外形、貼圖、動作 → art/pets/<id>.bin（一個 gzip 檔：模型＋用到的動作）和 art/pets/<id>.webp（貼圖）。
只換存法，不改外形和動作。讀的程式是 js/pet3d.js。用法：python art/pet3d_pack.py pets3d資料夾 上好色的寵物資料夾"""
import sys, os, json, struct, gzip, hashlib, numpy as np
from scipy.spatial.transform import Rotation as Ro
from PIL import Image
P, SK = sys.argv[1:3]; OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'pets')
C = np.array([[1., 0, 0], [0, 0, 1], [0, -1, 0]])     # 原本 x 右、y 前、z 上（公分）→ x 右、y 上、-z 前（公尺）
UNIT, TEX, IDLE = 1 / 20000., 512, 3                  # 位置一格 0.005 公分；貼圖邊長；站著等每幾格留一格（中間用內插）
HELP = {'pit': ('chest', 'fore'), 'flk': ('pelvis', 'fem'), 'wri': ('fore', 'hand'), 'hok': ('tib', 'foot'), 'pawf': ('hand', 'fing'), 'pawh': ('foot', 'toe')}   # 輔助骨：轉角是兩根骨頭的正中間，遊戲裡現算，不用存

def glb(f):
    b = open(f, 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + n]); o = 28 + n; T = {5126: '<f4', 5121: 'u1', 5123: '<u2'}; K = {'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'SCALAR': 1}
    def acc(i):
        a = j['accessors'][i]; v = j['bufferViews'][a['bufferView']]; k = K[a['type']]; return np.frombuffer(b, T[a['componentType']], a['count'] * k, o + v.get('byteOffset', 0)).reshape(-1, k)
    p = j['meshes'][0]['primitives'][0]; return {k: acc(i) for k, i in p['attributes'].items()}, acc(p['indices']).ravel()

def planes(a):                                        # 一格一格的差、高低位元組分開排：壓縮得小很多
    d = np.diff(a.reshape(len(a), -1).astype(np.int32), axis=0, prepend=0).astype('<i2').T.copy(); b = d.view('u1').reshape(-1, 2); return b[:, 0].tobytes() + b[:, 1].tobytes()

def pack(id_, names, par, HD, clips, info):
    HDg = np.asarray(HD, float) @ C.T * .01; at, ix = glb(f'{SK}/{id_}_skin.glb'); head = {'id': id_, 'fps': 45, 'unit': UNIT, 'bones': names, 'par': par, 'rest': np.round(HDg, 5).tolist(), 'help': {k: list(v) for k, v in HELP.items()}, 'clips': {}, **info}
    main = [i for i, n in enumerate(names) if n[:-1] not in HELP]; head['main'] = main; buf = b''
    def add(b):
        nonlocal buf; o = len(buf); buf += b + b'\0' * (-len(b) % 4); return o
    V = at['POSITION']; lo, hi = V.min(0), V.max(0); W = np.round(at['WEIGHTS_0'] * 255).astype(int); W[np.arange(len(W)), W.argmax(1)] += 255 - W.sum(1); nv = len(V); m = np.zeros(nv, dtype=[('p', '<u2', 4), ('n', 'i1', 4), ('j', 'u1', 4), ('w', 'u1', 4), ('t', '<u2', 2)])
    m['p'][:, :3] = np.round((V - lo) / (hi - lo) * 65535); m['n'][:, :3] = np.round(at['NORMAL'] * 127); m['j'] = at['JOINTS_0']; m['w'] = W; m['t'] = np.round(np.clip(at['TEXCOORD_0'], 0, 1) * 65535)
    head['mesh'] = {'nv': nv, 'ni': len(ix), 'lo': lo.tolist(), 'size': (hi - lo).tolist(), 'v': add(m.tobytes()), 'i': add(ix.astype('<u2').tobytes())}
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
shiba()
with open(f'{OUT}/files.json', 'w', newline='') as o: json.dump({f: hashlib.sha1(open(f'{OUT}/{f}', 'rb').read()).hexdigest()[:8] for f in sorted(os.listdir(OUT)) if f != 'files.json'}, o)   # 檔案指紋：檔換了網址才會變
