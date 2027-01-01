# -*- coding: utf-8 -*-
"""寵物的小背包：照手繪的樣子做成實體，接在 art/pets/<id>.bin 身體的後面，貼圖接在 <id>.webp 右邊。身體的點、三角形、動作都不動。
黑熊：背上一個卡其黃背包，兩條肩帶繞過肩膀、從腋下回來；柴犬：左右各一個紅包，胸前、肚子各一圈背帶。
每個點跟著它底下那塊皮的骨頭走，所以身體怎麼彎背包就怎麼彎。貼圖全部從 Gemini 畫的背包圖裁（art/raw/05.寵物）。
用法：python art/pet3d_bag.py 05.寵物資料夾 還沒背包的pets資料夾 bear shiba=坐睡動作檔
坐睡動作檔（<id>_rest.bin）可以不給；給了，背帶會連趴下、睡著的每一格一起比，碰到皮的那一小段才墊高"""
import sys, os, json, struct, gzip, hashlib, heapq, numpy as np, cv2
from PIL import Image
from scipy.spatial import cKDTree
from scipy.spatial.transform import Rotation
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, 'pets')
DT = np.dtype([('p', '<u2', 4), ('n', 'i1', 4), ('j', 'u1', 4), ('w', 'u1', 4), ('t', '<u2', 2)])
STRIP = 128                                                  # 貼圖右邊多接幾點寬
# at：包身中間（左右、上下、前後，公尺）；half：半寬、半高；deep：多厚；gap：包身離皮膚（背帶從底下過）；r：圓角；grid：切幾格；bump：口袋鼓起來 [哪一面, 左右從到, 上下從到, 高]
BAG = {
    'bear': dict(axis=2, at=(0, .334), half=(.070, .082), deep=.052, gap=.0058, r=.018, grid=(10, 12, 5), sides=(1,), bump=[('front', -.66, .66, -.72, -.02, .008), ('side', -.62, .62, -.80, .0, .007)], strap=(.0085, .0020, .0026), path=[(.034, .388, .205), (.052, .43, .15), (.062, .385, .085), (.075, .345, .08), (.09, .345, .13), (.042, .285, .205)], limb=('humerus', 'forearm', 'hand', 'finger', 'femur', 'tibia', 'foot', 'toe')),
    'shiba': dict(axis=0, at=(.317, .293), half=(.044, .048), deep=.050, gap=.0058, r=.016, grid=(8, 9, 4), sides=(-1, 1), bump=[], strap=(.0065, .0020, .0026), limb=('hum', 'fore', 'hand', 'fing', 'fem', 'tib', 'foot', 'toe')),
}
ATLAS = {'front': (2, 2, 124, 150), 'side': (2, 156, 124, 150), 'cloth': (2, 310, 60, 60), 'strap': (70, 310, 28, 198)}   # 右邊那條裡面：左、上、寬、高

# 法線第四個數 -127＝背包，js/gl2d.js 不套毛色
def load(f):
    b = gzip.decompress(open(f, 'rb').read()); n = struct.unpack('<I', b[:4])[0]; h = json.loads(b[4:4 + n]); d = b[4 + n:]; m = h['mesh']; assert 'bag' not in m, '已經有背包了，請給還沒背包的檔'
    v = np.frombuffer(d, DT, m['nv'], m['v']); ix = np.frombuffer(d, '<u2', m['ni'] + m['no'], m['i']).astype(int); return h, d, v, ix[:m['ni']], ix[m['ni']:]

def cross(V, T, E):
    """哪些邊戳進哪些三角形（共用點的不算）：回傳 邊的編號、三角形的編號"""
    q = V[T]; c = q.mean(1); r = np.linalg.norm(q - c[:, None], axis=2).max(1); a, b = V[E[:, 0]], V[E[:, 1]]; J = cKDTree(c).query_ball_point((a + b) / 2, np.linalg.norm(b - a, axis=1) / 2 + r.max()); e = np.repeat(np.arange(len(E)), [len(x) for x in J]); t = np.array([i for x in J for i in x], int)
    k = ~(T[t][:, :, None] == E[e][:, None, :]).any((1, 2)); e, t = e[k], t[k]; p, d = a[e], b[e]; t0, t1, t2 = q[t, 0], q[t, 1], q[t, 2]; vol = lambda a, b, c, d: ((b - a) * np.cross(c - a, d - a)).sum(1); x = np.array([vol(p, d, t0, t1), vol(p, d, t1, t2), vol(p, d, t2, t0)]); k = (vol(t0, t1, t2, p) * vol(t0, t1, t2, d) < 0) & ((x > 0).all(0) | (x < 0).all(0)); return e[k], t[k]
def edges(T): return np.unique(np.sort(np.r_[T[:, :2], T[:, 1:], T[:, [2, 0]]], 1), axis=0)

class Rest:
    """坐下、趴睡時皮在哪裡（跟 js/pet3d.js 播坐睡動作同一套算法）：骨頭帶著走，再加每個點自己的小位移"""
    def __init__(s, h, S, f, every=3):
        b = gzip.decompress(open(f, 'rb').read()); n = struct.unpack('<I', b[:4])[0]; X = json.loads(b[4:4 + n]); d = b[4 + n:]; ch = len(h['main']) * 7
        def plane(at, N, c): a = np.frombuffer(d, 'u1', N * c * 2, at).astype(np.int32); t = N * c; return np.cumsum((a[:t] | a[t:] << 8).reshape(c, N), 1).astype(np.int16).T
        weld = np.frombuffer(d, '<u2', len(S.P), X['weldAt']).astype(int); move = np.frombuffer(d, '<u2', X['nm'], X['moveAt']).astype(int); dom = np.frombuffer(d, 'u1', X['nw'], X['domAt']).astype(int); pool = plane(X['pool'][1], X['pool'][0], X['nm'] * 3); s.f = []
        for c in X['clips'].values():
            F = plane(c['at'], c['n'], ch).reshape(c['n'], -1, 7); K, I = c['skey'], c['sid']
            for i in range(0, c['n'], every):
                A = s.bones(h, F[i]); x = i * c['every']; j = int(np.clip(np.searchsorted(K, x, 'right') - 1, 0, len(K) - 2)); t = np.clip((x - K[j]) / (K[j + 1] - K[j]), 0, 1); u = np.zeros((X['nw'], 3)); u[move] = ((pool[I[j]] * (1 - t) + pool[I[j + 1]] * t) * X['step']).reshape(-1, 3); u = np.einsum('vij,vj->vi', A[dom][:, :, :3], u)[weld]; s.f.append((A, u, s.go(A, S.P, four(S.W)) + u))
    def bones(s, h, F):
        B = h['bones']; I = {n: i for i, n in enumerate(B)}; rest = np.array(h['rest']); R = [None] * len(B); O = np.zeros((len(B), 3))
        for m, b in enumerate(h['main']): q = Rotation.from_quat(F[m, :4] / 32767.); p = F[m, 4:] * h['unit']; a = h['par'][b]; R[b], O[b] = (q, p) if a < 0 else (R[a] * q, O[a] + R[a].apply(p))
        for H, (a, b) in (h.get('help') or {}).items():
            for x in 'LR':
                if H + x not in I: continue
                p, c, n = I[a] if a in I else I[a + x], I[b + x], I[H + x]; q = np.array([R[p].as_quat(), R[c].as_quat()]); q[1] *= -1 if q[0] @ q[1] < 0 else 1; R[n] = Rotation.from_quat(q.sum(0)); O[n] = (O[p] + R[p].apply(rest[n] - rest[p]) + O[c] + R[c].apply(rest[n] - rest[c])) / 2
        Q = np.array([r.as_matrix() for r in R]); return np.concatenate([Q, (O - np.einsum('bij,bj->bi', Q, rest))[:, :, None]], 2)
    def go(s, A, P, W): M = np.einsum('vb,bij->vij', W, A); return np.einsum('vij,vj->vi', M[:, :, :3], P) + M[:, :, 3]
    def walk(s, h, d, S):
        """走路、起步、停步那幾段也一起比"""
        for c in h['clips'].values(): N, ch = c['n'], len(h['main']) * 7; t = N * ch; a = np.frombuffer(d, 'u1', t * 2, c['at']).astype(np.int32); F = np.cumsum((a[:t] | a[t:] << 8).reshape(ch, N), 1).astype(np.int16).T.reshape(N, -1, 7); s.f += [(A, np.zeros_like(S.P), s.go(A, S.P, four(S.W))) for A in (s.bones(h, F[i]) for i in range(0, N, 3))]
    def poses(s, P, W, on):
        """這件東西和身體在每一格的位置"""
        for A, u, Q in s.f: yield s.go(A, P, four(W)) + (u[on[:, :3].astype(int)] * on[:, 3:, None]).sum(1), Q

def four(W):
    """每個點只留最大的四根骨頭（檔案裡就是這樣存）"""
    W = np.where(W >= -np.sort(-W, 1)[:, 3:4], W, 0); return W / W.sum(1, keepdims=True)

class Skin:
    """身體的皮：找最近的點、那裡朝哪、跟哪幾根骨頭"""
    def __init__(s, h, v, ix, limb):
        m = h['mesh']; s.P = v['p'][:, :3] / 65535. * m['size'] + m['lo']; s.T = ix.reshape(-1, 3); s.W = np.zeros((len(v), len(h['bones']))); np.add.at(s.W, (np.arange(len(v))[:, None], v['j'].astype(int)), v['w'] / 255.); s.B = h['bones']
        s.limb = np.array([any(b.startswith(x) for x in limb) for b in s.B]); s.N = v['n'][:, :3] / 127.; s.use(np.ones(len(s.T), bool)); s.rest = None
    def use(s, keep): s.K = s.T[keep]; q = s.P[s.K]; s.q = q; s.kd = cKDTree(q.mean(1)); s.rad = np.linalg.norm(q - q.mean(1)[:, None], axis=2).max()
    def near(s, X):
        """X 最近的皮：(位置, 朝外, 骨頭權重, 那塊三角形的三個身體點和各佔幾成)"""
        X = np.atleast_2d(X); _, c = s.kd.query(X, 40); out = []
        for x, cs in zip(X, c):
            a, b, d = s.q[cs, 0], s.q[cs, 1], s.q[cs, 2]; best = (9, 0, 0)
            e, f = b - a, d - a; n = np.cross(e, f); n2 = (n * n).sum(1) + 1e-20; r = x - a; g = (np.cross(e, r) * n).sum(1) / n2; w = (np.cross(r, f) * n).sum(1) / n2; ba = np.c_[1 - g - w, w, g]
            cand = [np.where((ba >= 0).all(1)[:, None], ba, np.nan)]
            for i, j in ((0, 1), (1, 2), (2, 0)): p, q = s.q[cs, i], s.q[cs, j]; t = np.clip(((x - p) * (q - p)).sum(1) / (((q - p) ** 2).sum(1) + 1e-20), 0, 1); z = np.zeros((len(cs), 3)); z[:, i] = 1 - t; z[:, j] = t; cand.append(z)
            for z in cand:
                p = np.einsum('ij,ijk->ik', z, s.q[cs]); l = np.linalg.norm(p - x, axis=1); l = np.where(np.isnan(l), 9, l); i = l.argmin()
                if l[i] < best[0]: best = (l[i], cs[i], z[i])
            t = s.K[best[1]]; z = best[2]; n = z @ s.N[t]; out.append((z @ s.P[t], n / np.linalg.norm(n), z @ s.W[t], np.r_[t, z]))
        return [np.array(k) for k in zip(*out)]
    def ray(s, o, d):
        a, b, c = s.P[s.T[:, 0]], s.P[s.T[:, 1]], s.P[s.T[:, 2]]; e, f = b - a, c - a; q = np.cross(d, f); k = (e * q).sum(1); k = np.where(abs(k) < 1e-14, 1e-14, k); r = o - a; u = (r * q).sum(1) / k; g = np.cross(r, e); w = (g @ d) / k; t = (f * g).sum(1) / k; ok = (u >= 0) & (w >= 0) & (u + w <= 1); return t[ok].min() if ok.any() else None

def box(S, C, sg):
    """一個包身。回傳 點、三角形、貼圖位置（同一個點在不同面各一份）、權重、貼著哪個身體點"""
    nx, ny, nz = C['grid']; hw, hh = C['half']; D = C['deep']; r = C['r']; ax = C['axis']; out = np.zeros(3); out[ax] = sg; P = []; UV = []; T = []; key = []
    def put(face, i, j, k):
        u, v, w = i / nx * 2 - 1, j / ny * 2 - 1, k / nz; p = np.array([u * hw, v * hh, w * D]); q = np.array([np.clip(p[0], -hw + r, hw - r), np.clip(p[1], -hh + r, hh - r), np.clip(p[2], r * .6, D - r)]); e = p - q; e[2] *= 1 if e[2] > 0 else 1 / .6; l = np.linalg.norm(e)
        if l > 1e-9: e /= l; p = q + e * [r, r, r if e[2] > 0 else r * .6]
        bump = 0
        for f, a, b, c, d, hgt in C['bump']:
            x = u if f == 'front' else w * 2 - 1
            if f == ('front' if k == nz else 'side' if i in (0, nx) else ''): s = lambda t: np.clip(t, 0, 1) ** 2 * (3 - 2 * np.clip(t, 0, 1)); bump += hgt * s((x - a) / .16) * s((b - x) / .16) * s((v - c) / .14) * s((d - v) / .10)
        if k == nz: p[2] += bump
        elif i in (0, nx): p[0] += bump * np.sign(u)
        x0, y0, W, H = ATLAS['front' if face == 'front' else 'side' if face == 'side' and C['bump'] else 'cloth']; a, b = (p[0] / hw, p[1] / hh) if face in ('front', 'back') else (w * 2 - 1, v) if face == 'side' else (u, w * 2 - 1)
        P.append(p); key.append((i, j, k)); UV.append((x0 + (np.clip(a, -1, 1) + 1) / 2 * W, y0 + (1 - np.clip(b, -1, 1)) / 2 * H)); return len(P) - 1
    for face, na, nb, at in (('front', nx, ny, lambda a, b: (a, b, nz)), ('back', nx, ny, lambda a, b: (nx - a, b, 0)), ('side', nz, ny, lambda a, b: (nx, b, nz - a)), ('side', nz, ny, lambda a, b: (0, b, a)), ('top', nx, nz, lambda a, b: (a, ny, nz - b)), ('top', nx, nz, lambda a, b: (a, 0, b))):
        g = [[put(face, *at(a, b)) for a in range(na + 1)] for b in range(nb + 1)]
        for b in range(nb):
            for a in range(na): c = (g[b][a], g[b][a + 1], g[b + 1][a + 1], g[b + 1][a]); T += [(c[0], c[1], c[2]), (c[0], c[2], c[3])] if (a + b) % 2 else [(c[0], c[1], c[3]), (c[1], c[2], c[3])]
    P = np.array(P); T = np.array(T); hit = {}; X = np.zeros_like(P); W = []; on = []; H = []
    # 背／側腹：每個位置往身體方向打一條線，看皮在多外面
    side = 1 if ax == 2 else 0; along = 0 if ax == 2 else 2; flip = 1 if ax == 2 else -sg
    base = np.zeros((len(P), 3)); base[:, along] = C['at'][0] * (ax == 0) + P[:, 0] * flip; base[:, 1] = C['at'][1] + P[:, 1]
    for i, p in enumerate(base):
        k = tuple(np.round(p, 6))
        if k not in hit: o = p.copy(); o[ax] = sg * 1.; t = S.ray(o, -out); hit[k] = 1 - t
        H.append(hit[k])
    H = np.array(H); A = np.c_[np.ones(len(P)), P[:, 0], P[:, 1]]; plane = A @ np.linalg.lstsq(A, H, rcond=None)[0]; over = max(0, (H - plane).max()); w = np.clip(P[:, 2] / D, 0, None)
    q = base.copy(); q[:, ax] = sg * H; _, qn, W, on = S.near(q); air = C['gap'] / np.clip(qn[:, ax] * sg, .55, 1)   # 空隙照皮的垂直方向算，皮斜的地方要讓多一點
    X = base.copy(); X[:, ax] = sg * ((H + air) * (1 - w) + (plane + over * .5 + C['gap'] + D) * w); W = W * ~S.limb
    d = np.linalg.norm(P[:, None, :2] - P[None, :, :2], axis=2); G = np.exp(-(d / .016) ** 2 / 2); W = G @ W; W /= W.sum(1, keepdims=True)   # 相鄰的平均一下：包身是一整塊，不會照著每塊皮扭
    if sg * (1 if ax == 2 else 1) * np.linalg.det(np.array([np.eye(3)[along] * flip, [0, 1, 0], out])) < 0: T = T[:, ::-1]
    if S.rest: X = tuck(S, X, T, W, on, out, w)
    return X, T, np.array(UV), W, on, key

def tuck(S, X, T, W, on, out, w):
    """包身貼背的那一面：坐睡時碰到皮的地方往包裡縮，外面看不出來"""
    e, k = edges(T), edges(S.T) + len(X); t = S.T + len(X); up = np.zeros(len(X)); d = np.linalg.norm(X[:, None] - X[None], axis=2); G = np.maximum(1 - d / .03, 0); best = (1e9, X)
    for r in range(24):
        Y = X + out * (up * np.clip(1 - w, 0, 1))[:, None]; z = np.zeros(len(X)); c = 0
        for p, s in [(Y, S.P), *S.rest.poses(Y, W, on)]: q = np.r_[p, s]; a = cross(q, t, e)[0]; b = cross(q, T, k)[1]; z[e[a].ravel()] = 1; z[T[b].ravel()] = 1; c += len(a) + len(b)
        print('包身', r, '還碰到', c, '最多縮', round(up.max() * 100, 2), flush=True)
        if c < best[0]: best = (c, Y)
        if not c: break
        up = np.minimum(up + (G * z).max(1) * .0012, .03)
    return best[1]

def tape(S, C, path, closed, wide=None):
    """一條背帶：path 是大概經過的點，貼到皮上、順一順，再照寬和厚長出來"""
    hw, off, th = C['strap']; X = np.asarray(path, float)
    def even(X, n): Y = np.r_[X, X[:1]] if closed else X; l = np.r_[0, np.cumsum(np.linalg.norm(np.diff(Y, axis=0), axis=1))]; t = np.linspace(0, l[-1], n + 1 if closed else n); Z = np.c_[[np.interp(t, l, Y[:, i]) for i in range(3)]].T; return (Z[:-1] if closed else Z), l[-1]
    _, L = even(X, 50); n = int(round(L / .01)); X, _ = even(X, n)
    for _ in range(40):
        a, b = np.roll(X, 1, 0), np.roll(X, -1, 0); Y = X * .5 + (a + b) * .25
        if not closed: Y[0], Y[-1] = X[0], X[-1]
        X = S.near(Y)[0]
        if _ % 8 == 7: X, _l = even(X, n)
    X, N, _, _ = S.near(X); t = np.roll(X, -1, 0) - np.roll(X, 1, 0)
    if not closed: t[0] = X[1] - X[0]; t[-1] = X[-1] - X[-2]
    for _ in range(3): N = N + np.roll(N, 1, 0) + np.roll(N, -1, 0) if closed else np.r_[N[:1], N[:-2] + N[1:-1] + N[2:], N[-1:]]; N /= np.linalg.norm(N, axis=1)[:, None]
    if wide is not None: S.use(wide)   # 中線只走軀幹，兩邊可以貼到腋下的皺褶
    B = np.cross(t, N); B /= np.linalg.norm(B, axis=1)[:, None]; up, wd = np.zeros(n), np.ones(n)
    for _ in range(12):   # 還碰到皮的那一段：再浮起來一點、收窄一點，直到不碰
        P, T, UV, W, on = grow(S, X, N, B, L, n, up, wd, C['strap'], closed); t = S.T + len(P); e, k = edges(T), edges(t); hit = []
        for p, s in [(P, S.P), *(S.rest.poses(P, W, on) if S.rest else [])]: q = np.r_[p, s]; hit += [*e[cross(q, t, e)[0]].ravel(), *T[cross(q, T, k)[1]].ravel()]
        hit = np.unique(np.array(hit, int) // 6 % n)
        if not len(hit): break
        z = np.zeros(n); z[hit] = 1
        for _ in range(2): z = np.maximum(z, .5 * np.maximum(np.roll(z, 1), np.roll(z, -1)))
        up += z * .0006; wd = np.maximum(wd - z * .06, .6)
    else: raise SystemExit('背帶還是碰到皮')
    return P, T, UV, W, on

def line(S, C, pts, keep, wide, sg):
    """黑熊的肩帶中線：沿著軀幹走；右邊照左邊鏡射，貼圖才對得上（熊的皮左右共用同一塊貼圖）"""
    def even(X, n): l = np.r_[0, np.cumsum(np.linalg.norm(np.diff(X, axis=0), axis=1))]; t = np.linspace(0, l[-1], n); return np.c_[[np.interp(t, l, X[:, i]) for i in range(3)]].T, l[-1]
    S.use(keep); X = shortest(S, pts, keep); L = even(X, 50)[1]; n = int(round(L / .01)); X = even(X, n)[0]
    for k in range(40):
        Y = X.copy(); Y[1:-1] = X[1:-1] * .5 + (X[2:] + X[:-2]) * .25; X = S.near(Y)[0]
        if k % 8 == 7: X = even(X, n)[0]
    X, L = even(X, n); X, N, _, _ = S.near(X * [sg, 1, 1]); t = np.gradient(X, axis=0)
    for _ in range(3): N = np.r_[N[:1], N[:-2] + N[1:-1] + N[2:], N[-1:]]; N /= np.linalg.norm(N, axis=1)[:, None]
    B = np.cross(t, N) * sg; B /= np.linalg.norm(B, axis=1)[:, None]; return X, N, B, L, n

def straps(S, C, two, wide):
    """立體的肩帶只做坐、睡、走路都碰不到皮的那幾排；夾緊的那幾排印在皮上。兩頭慢慢變薄，接到印的那段"""
    S.use(wide); hw, off, th = C['strap']; n = two[0][4]; cut = np.zeros(n, bool); up = np.zeros(n)
    for r in range(24):
        ends = np.array([min([abs(i - j) for j in np.nonzero(cut)[0]] or [9]) for i in range(n)]); flat = np.where(ends <= 1, .55, np.where(ends == 2, .8, 1.)); z = np.zeros(n); lift = np.convolve(np.r_[up[:1], up, up[-1:]], [.25, .5, .25], 'valid'); out = []
        for (X, N, B, L, _), sg in zip(two, (1, -1)):
            P, T, UV, W, on = grow(S, X, N, B, L, n, lift, np.ones(n), (hw, off, th, flat, cut), False); 
            if sg < 0: UV[:, 0] = 2 * ATLAS['strap'][0] + ATLAS['strap'][2] - UV[:, 0]
            t = S.T + len(P); e, k = edges(T), edges(t); hit = np.zeros(n)
            for p, s in [(P, S.P), *(S.rest.poses(P, W, on) if S.rest else [])]: q = np.r_[p, s]; hit[np.unique(np.r_[e[cross(q, t, e)[0]].ravel(), T[cross(q, T, k)[1]].ravel()] // 6 % n)] += 1
            z += hit; u = np.unique(T); m = np.zeros(len(P), int); m[u] = np.arange(len(u)); out.append((P[u], m[T], UV[u], W[u], on[u]))
        print('肩帶', r, {int(i): int(z[i]) for i in np.nonzero(z)[0]}, '印在皮上', np.nonzero(cut)[0].tolist(), flush=True)
        if not z.any(): return out, (two, cut)
        if r < 7: up += (z > 0) * .0005
        else:
            cut |= z > 0
            for i in range(n):   # 太短的立體段不留
                if not cut[i]: a = i; b = i
                while not cut[i] and a > 0 and not cut[a - 1]: a -= 1
                while not cut[i] and b < n - 1 and not cut[b + 1]: b += 1
                if not cut[i] and a > 0 and b < n - 1 and b - a < 14: cut[a:b + 1] = 1
    raise SystemExit('肩帶還是碰到皮')

def printed(S, v, ti, im, art, paint, size):
    """把夾緊的那幾排印到皮的貼圖上：貼圖每一點換回身體上的位置，看它在肩帶的第幾公分、離中線多遠"""
    two, cut = paint; X, N, B, L, n = two[0]; hw = C_HW = BAG['bear']['strap'][0]; H, w0 = im.shape[:2]; K = 4; big = np.zeros((H * K, w0 * K, 4), 'f4'); uv = v['t'] / 65535. * [w0 * K, H * K]; x0, y0, sw, sh = ATLAS['strap']; ds = L / (n - 1); own = np.zeros((H * K, w0 * K), 'u1'); [cv2.fillConvexPoly(own, np.round(uv[t] - .5).astype(np.int32), 1) for t in ti.reshape(-1, 3)]   # 有皮在用的地方
    for t in ti.reshape(-1, 3):
        q = S.P[t]
        if np.linalg.norm(X[:, None] - q[None], axis=2).min() > .03 or q[:, 0].mean() < 0: continue
        a = uv[t]; lo = np.maximum(np.floor(a.min(0)).astype(int) - 6, 0); hi = np.minimum(np.ceil(a.max(0)).astype(int) + 7, [w0 * K, H * K]); gx, gy = np.meshgrid(np.arange(lo[0], hi[0]) + .5, np.arange(lo[1], hi[1]) + .5); d = (a[1, 0] - a[0, 0]) * (a[2, 1] - a[0, 1]) - (a[2, 0] - a[0, 0]) * (a[1, 1] - a[0, 1])
        if abs(d) < 1e-6: continue
        b1 = ((gx - a[0, 0]) * (a[2, 1] - a[0, 1]) - (a[2, 0] - a[0, 0]) * (gy - a[0, 1])) / d; b2 = ((a[1, 0] - a[0, 0]) * (gy - a[0, 1]) - (gx - a[0, 0]) * (a[1, 1] - a[0, 1])) / d; ba = np.stack([1 - b1 - b2, b1, b2], -1); inside = ba.min(-1) >= 0; near = np.clip(ba, 0, 1); near /= near.sum(-1, keepdims=True); dist = np.hypot(*(np.einsum('ijk,kl->ijl', near, a) - np.stack([gx, gy], -1)).transpose(2, 0, 1)); ok = inside | ((dist < 6) & (own[lo[1]:hi[1], lo[0]:hi[0]] == 0))   # 接縫外面多塗一點點，只塗沒有皮在用的空白
        p = np.einsum('ijk,kl->ijl', ba, q)[ok]; best = np.full(len(p), 9.); s = np.zeros(len(p)); c = np.zeros(len(p))
        for i in range(n - 1):
            e = X[i + 1] - X[i]; u = np.clip(((p - X[i]) @ e) / (e @ e), 0, 1); r = p - X[i] - u[:, None] * e; l = np.linalg.norm(r, axis=1); m = l < best; b = B[i] * (1 - u)[:, None] + B[i + 1] * u[:, None]; best[m] = l[m]; s[m] = (i + u[m]) * ds; c[m] = (r[m] * b[m]).sum(1)
        row = s / ds; ri = np.clip(np.round(row).astype(int), 0, n - 1); on = (abs(c) <= hw) & (best < hw * 1.3) & (cut[ri] | cut[np.maximum(ri - 1, 0)] | cut[np.minimum(ri + 1, n - 1)]); y = s * n / (n - 1) / .09 % 2; y = np.where(y < 1, y, 2 - y); tx = np.clip((c / hw + 1) / 2 * sw, 0, sw - 1.01); ty = np.clip(y * sh, 0, sh - 1.01); ix, iy = tx.astype(int), ty.astype(int); col = art[y0 + iy, x0 + ix]
        yy, xx = np.nonzero(ok); yy, xx = yy[on] + lo[1], xx[on] + lo[0]; ins = inside[ok][on]; w = np.where(ins, 1., .5); m = big[yy, xx, 3] < w; big[yy[m], xx[m], :3] = col[on][m]; big[yy[m], xx[m], 3] = w[m]
    al = (big[..., 3] > 0).astype('f4'); A = al.reshape(H, K, w0, K).mean((1, 3)); Cc = (big[..., :3] * al[..., None]).reshape(H, K, w0, K, 3).sum((1, 3)) / np.maximum(al.reshape(H, K, w0, K).sum((1, 3)), 1)[..., None]
    want = im * (1 - A[..., None]) + Cc * A[..., None]; o = want.copy()
    for _ in range(4): o += (want - (o * .55 + cv2.blur(o, (6, 6)) * .45)) * .5 * (A > .5)[..., None]   # 畫的時候毛會糊掉一點，先補回一半
    return np.clip(np.where(A[..., None] > 0, o, im), 0, 255).round().astype('u1')

def grow(S, X, N, B, L, n, up, wd, size, closed):
    hw, off, th = size[:3]; flat = size[3] if len(size) > 3 else np.ones(n); cut = size[4] if len(size) > 4 else np.zeros(n, bool); P, UV, W, on, T, cols = [], [], [], [], [], []; x0, y0, w, h = ATLAS['strap']
    for c in (-1, 0, 1): cols.append(S.near(X + B * hw * c * wd[:, None]))
    prof = [(0, off, 0), (1, off, .5), (2, off, 1), (2, off + th * .75, 1), (1, off + th, .5), (0, off + th * .75, 0)]; rows = n + 1 if closed else n; dist = np.arange(rows) * L / n
    for i in range(rows):
        for c, o, a in prof: q, qn, qw, qo = (k[i % n] for k in cols[c]); nn = qn * .5 + N[i % n] * .5; nn /= np.linalg.norm(nn); P.append(q + nn * (o * flat[i % n] + up[i % n]) / max(.8, nn @ qn)); W.append(qw); on.append(qo); y = dist[i] / .09 % 2; UV.append((x0 + a * w, y0 + (y if y < 1 else 2 - y) * h))
    k = len(prof)
    for i in range(rows - 1):
        if cut[i % n] or cut[(i + 1) % n]: continue
        for a in range(k): b = (a + 1) % k; p, q, r, s = i * k + a, i * k + b, (i + 1) * k + b, (i + 1) * k + a; T += [(p, q, r), (p, r, s)]
    if not closed:
        for o, f in [(i * k, 1) for i in range(rows) if not cut[i] and (i == 0 or cut[i - 1])] + [(i * k, -1) for i in range(rows) if not cut[i] and (i == rows - 1 or cut[i + 1])]: T += [(o, o + 5, o + 1)[::f], (o + 1, o + 5, o + 4)[::f], (o + 1, o + 4, o + 2)[::f], (o + 2, o + 4, o + 3)[::f]]
    P, T = np.array(P), np.array(T); f = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]])
    # 朝外：外側那一面的法線要跟皮同方向
    if sum(f[i * 2 * k + 6] @ N[i] for i in range(rows - 1 if closed or not cut.any() else np.nonzero(cut)[0].min() - 1)) < 0: T = T[:, ::-1]
    return P, T, np.array(UV), np.array(W), np.array(on)

def shortest(S, pts, keep):
    """沿著皮走：依序經過 pts，只走 keep 的三角形"""
    P = S.P; _, inv = np.unique(np.round(P, 6), axis=0, return_inverse=True); inv = inv.ravel(); X = np.zeros((inv.max() + 1, 3)); X[inv] = P; T = inv[S.T[keep]]; nb = {}
    for t in T:
        for i in range(3): a, b = int(t[i]), int(t[i - 2]); l = float(np.linalg.norm(X[a] - X[b])); nb.setdefault(a, {})[b] = l; nb.setdefault(b, {})[a] = l
    ids = np.array(list(nb)); at = [int(ids[np.linalg.norm(X[ids] - p, axis=1).argmin()]) for p in pts]; out = []
    for a, b in zip(at, at[1:]):
        D = {a: 0}; pre = {}; q = [(0, a)]
        while q:
            d, u = heapq.heappop(q)
            if u == b: break
            if d > D[u]: continue
            for v, l in nb[u].items():
                if d + l < D.get(v, 9): D[v] = d + l; pre[v] = u; heapq.heappush(q, (d + l, v))
        r = [b]
        while r[-1] != a: r.append(pre[r[-1]])
        out += r[::-1][bool(out):]
    return X[out]

def loop(S, p, n, near):
    """皮被一個平面切開的那一圈（離 near 最近的）"""
    q = S.P[S.T]; s = (q - p) @ n; seg = []
    for t, d in zip(q, s):
        c = [t[i] + (t[j] - t[i]) * d[i] / (d[i] - d[j]) for i, j in ((0, 1), (1, 2), (2, 0)) if (d[i] < 0) != (d[j] < 0)]
        if len(c) == 2: seg.append(c)
    seg = np.array(seg); ends = {}; k = lambda x: tuple(np.round(x, 5)); [ends.setdefault(k(e), []).append(i) for i, g in enumerate(seg) for e in g]; left = set(range(len(seg))); best = None
    while left:
        i = left.pop(); r = [seg[i][0], seg[i][1]]
        while True:
            j = [x for x in ends[k(r[-1])] if x in left]
            if not j: break
            left.discard(j[0]); a, b = seg[j[0]]; r.append(b if k(a) == k(r[-1]) else a)
        r = np.array(r); d = np.linalg.norm(r - near, axis=1).min()
        if best is None or d < best[0]: best = (d, r)
    return best[1][:-1]

def warp(im, quad, w, h, flip=False):
    q = np.float32(quad if not flip else [quad[1], quad[0], quad[3], quad[2]]); M = cv2.getPerspectiveTransform(q, np.float32([[0, 0], [w * 4, 0], [w * 4, h * 4], [0, h * 4]])); a = cv2.warpPerspective(im, M, (w * 4, h * 4), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    white = cv2.dilate((a.min(2) > 235).astype('u1'), np.ones((5, 5))); lab = cv2.connectedComponents(white)[1]; edge = set(np.r_[lab[0], lab[-1], lab[:, 0], lab[:, -1]]) - {0}; out = np.isin(lab, list(edge)) & (white > 0)   # 圖外面的白底：用旁邊的顏色補滿
    if out.any(): i = cv2.distanceTransformWithLabels(out.astype('u1'), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)[1]; c = np.zeros((i.max() + 1, 3), 'u1'); c[i[~out]] = a[~out]; a[out] = c[i[out]]
    return cv2.resize(a, (w, h), interpolation=cv2.INTER_AREA)

def strip(id_, raw, H):
    rd = lambda n: np.asarray(Image.open(f'{raw}/{n}.png').convert('RGB')); s = np.zeros((H, STRIP, 3)); A = ATLAS
    if id_ == 'bear':
        b, d = rd('pet_bear_3d_back'), rd('pet_bear_pack_side'); sc = 860 / 616; e = lambda *p: [(150 + (x - 670) * sc, 80 + y * sc) for x, y in p]; g = lambda *p: [(350 + x / 2, 230 + y / 2) for x, y in p]
        im = {'front': (b, g((158, 98), (497, 98), (530, 560), (121, 560))), 'side': (d, e((862, 140), (1036, 140), (1058, 590), (848, 590))), 'cloth': (d, e((900, 262), (1000, 262), (1000, 332), (900, 332))), 'strap': (d, e((742, 292), (772, 304), (738, 446), (709, 440)))}
    else:
        b, d = rd('pet_shiba_bag_side'), rd('pet_shiba_strap_front'); g = lambda *p: [(170 + (x - 1160) * 680 / 620, 160 + y * 700 / 638) for x, y in p]; m = d.min(2) < 200; y, x = np.where(m); x0, x1, y0, y1 = x.min() + 6, x.max() - 6, y.min(), y.max()
        im = {'front': (b, g((1188, 22), (1757, 22), (1757, 616), (1188, 616))), 'side': None, 'cloth': (b, g((1300, 70), (1660, 70), (1660, 230), (1300, 230))), 'strap': (d, [(x0, y1), (x0, y0), (x0 + (x1 - x0) * .55, y0), (x0 + (x1 - x0) * .55, y1)])}
    for k, v in im.items():
        if v is None: continue
        x, y, w, h = A[k]; p = 2; a = warp(v[0], v[1], w, h); s[y - p:y + h + p, x - p:x + w + p] = np.pad(a, ((p, p), (p, p), (0, 0)), 'edge')
    return s.astype('u1')

def pack(id_, raw, src, rest=None):
    C = BAG[id_]; h, d, v, ti, to = load(f'{src}/{id_}.bin'); m = h['mesh']; S = Skin(h, v, ti, C['limb']); S.rest = Rest(h, S, rest) if rest else None; parts = []; paint = None
    for sg in C['sides']: parts.append(box(S, C, sg)[:5])
    dom = np.array(h['bones'])[S.W.argmax(1)]
    if id_ == 'bear':
        arm = np.array([x.startswith(C['limb'][:4]) for x in dom]); keep = ~arm[S.T].any(1); wide = ~arm[S.T].all(1); two = [line(S, C, C['path'], keep, wide, s) for s in (1, -1)]
        if S.rest: S.rest.walk(h, d, S)
        st, paint = straps(S, C, two, wide); parts += st
    else:
        parts.append(tape(S, C, loop(S, np.array([0, .3, .318]), np.array([0, 0, 1.]), np.array([0, .355, .318])), True))
        a, b = np.array([0, .362, .283]), np.array([0, .215, .10]); e = np.cross([1., 0, 0], b - a); parts.append(tape(S, C, loop(S, a, e / np.linalg.norm(e), a), True))
    P, T, UV, W, on = [], [], [], [], []; n = 0
    for p, t, u, w, o in parts: P.append(p); T.append(t + n); UV.append(u); W.append(w); on.append(o); n += len(p)
    P, T, UV, W, on = map(np.concatenate, (P, T, UV, W, on)); _, inv = np.unique(np.round(P, 6), axis=0, return_inverse=True); inv = inv.ravel(); f = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); T = T[np.linalg.norm(f, axis=1) > 1e-10]; f = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); N = np.zeros((inv.max() + 1, 3)); [np.add.at(N, inv[T[:, i]], f) for i in range(3)]; N = N[inv]; N /= np.maximum(np.linalg.norm(N, axis=1), 1e-12)[:, None]
    # 身體的位置換成包得住背包的大小重記一次（差不到 0.01 公分）；貼圖左右位置照新寬度縮
    lo, hi = np.minimum(P.min(0), m['lo']), np.maximum(P.max(0), np.add(m['lo'], m['size'])); im = Image.open(f'{src}/{id_}.webp').convert('RGB'); w0, H = im.size; w1 = w0 + STRIP; o = np.zeros(m['nv'] + len(P), DT); o[:m['nv']] = v; q = m['nv']
    o['p'][:, :3] = np.round((np.r_[S.P, P] - lo) / (hi - lo) * 65535); o['t'][:q, 0] = np.round(v['t'][:, 0] * (w0 / w1)); o['n'][q:, :3] = np.round(N * 127); o['n'][q:, 3] = -127; J = np.argsort(-W, 1)[:, :4]; g = np.take_along_axis(W, J, 1); g = np.round(g / g.sum(1, keepdims=True) * 255).astype(int); g[:, 0] += 255 - g.sum(1); o['j'][q:] = J; o['w'][q:] = g
    o['t'][q:] = np.round(np.c_[(w0 + UV[:, 0]) / w1, UV[:, 1] / H] * 65535); T = T.ravel() + q; out = o.tobytes(); m.update(nv=len(o), lo=lo.tolist(), size=(hi - lo).tolist(), v=0, bag={'v': q, 'i': len(ti), 'o': len(to), 'on': on[:, :3].astype(int).ravel().tolist(), 'by': np.round(on[:, 3:] * 255).astype(int).ravel().tolist()})
    old = {k: (c['at'], c['n'] * len(h['main']) * 14) for k, c in h['clips'].items()}; m.update(ni=len(ti) + len(T), no=len(to) + len(T), i=len(out)); out += np.r_[ti, T, to, T].astype('<u2').tobytes(); out += b'\0' * (-len(out) % 4)   # bag：從第幾個點、身體第幾個三角形數、外框第幾個以後是背包；on、by：每個背包點底下那塊皮的三個身體點、各佔幾成（255 分）
    for k, (a, l) in sorted(old.items(), key=lambda x: x[1]): h['clips'][k]['at'] = len(out); out += d[a:a + l]; out += b'\0' * (-len(out) % 4)
    j = json.dumps(h, ensure_ascii=False, separators=(',', ':')).encode(); j += b' ' * (-(len(j) + 4) % 4); open(f'{OUT}/{id_}.bin', 'wb').write(gzip.compress(struct.pack('<I', len(j)) + j + out, 9, mtime=0))
    art = strip(id_, raw, H); body = np.asarray(im); body = printed(S, v, ti, body, art, paint, (w0, H)) if paint else body; a = np.hstack([body, art]); Image.fromarray(a).save(f'{OUT}/{id_}.webp', quality=90, method=6)
    sz = lambda p: sum(os.path.getsize(f'{p}/{id_}.{e}') for e in ('bin', 'webp')); print(id_, '背包', len(P), '點', len(T) // 3, '面；檔案', sz(src) // 1024, '→', sz(OUT) // 1024, 'KB')

if __name__ == '__main__':
    raw, src = sys.argv[1:3]
    for k in sys.argv[3:]: pack(*(k.split('=')[:1]), raw, src, *k.split('=')[1:])
    with open(f'{OUT}/files.json', 'w', newline='') as o: json.dump({f: hashlib.sha1(open(f'{OUT}/{f}', 'rb').read()).hexdigest()[:8] for f in sorted(os.listdir(OUT)) if f != 'files.json'}, o)
