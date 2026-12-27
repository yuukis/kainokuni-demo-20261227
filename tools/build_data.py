"""点群・DSM・遠方地形から、アプリが読む軽量データ (public/data) を作る。
使い方: python tools/build_data.py <キャッシュ用ディレクトリ>   (要 numpy, pillow)
不足ファイルは自動でダウンロードする。MMS (約1GB) は図書館周辺だけをストリームで抜き出す。
"""
import io, json, math, os, struct, sys, urllib.request, zipfile, zlib
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image

S3 = 'https://japan-pointcloud.s3.ap-northeast-1.amazonaws.com/Yamanashi/2024'
CACHE = sys.argv[1]
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'data')
OX, OY = 6326.08, -36785.98          # ローカル原点 (EPSG:6676)
LAT, LON = 35.66865, 138.57005
GROUND = 278.15                      # 図書館西側の地盤高 (航空LP Class2 の中央値)
FL1, FL2 = 278.2, 283.2              # 床高。2階は階高5mの仮定
LAS_MESH = ['2114', '2115', '2124', '2125', '2126', '2134', '2135']


def cached(path, url):
    p = os.path.join(CACHE, path)
    if not os.path.exists(p):
        os.makedirs(os.path.dirname(p), exist_ok=True)
        urllib.request.urlretrieve(url, p + '.part'); os.rename(p + '.part', p)
    return p


# ---------- 点群 ----------
def read_lp(m):
    z = zipfile.ZipFile(cached(f'las/{m}.zip', f'{S3}/01/LP/Original/LAS/08/LE/21/08LE{m}.zip'))
    b = z.read([n for n in z.namelist() if n.lower().endswith('.las')][0])
    off, = struct.unpack_from('<I', b, 96); n, = struct.unpack_from('<I', b, 107)
    sc = struct.unpack_from('<3d', b, 131); of = struct.unpack_from('<3d', b, 155)
    a = np.frombuffer(b, np.dtype({'names': ['x', 'y', 'z', 'rgb'], 'formats': ['<i4', '<i4', '<i4', ('<u2', (3,))],
                                   'offsets': [0, 4, 8, 28], 'itemsize': 34}), n, off)
    x = a['x'] * sc[0] + of[0] - OX; y = a['y'] * sc[1] + of[1] - OY
    q = np.hypot(x - 19, y - 26) < 300
    return np.column_stack([x[q], y[q], a['z'][q] * sc[2] + of[2]]).astype('f4'), (a['rgb'][q] >> 8).astype('u1')


def read_mms():
    p = os.path.join(CACHE, 'mms/lib.npz')
    if not os.path.exists(p):
        r = urllib.request.urlopen(f'{S3}/01/MMS/Original/LAS/08/LE/21/08LE2125.zip', timeout=120)
        h = r.read(30); nl, el = struct.unpack_from('<HH', h, 26); r.read(nl + el)
        z = zlib.decompressobj(-15); buf = b''; P = []; C = []; hdr = None; seen = 0
        while not z.eof:
            buf += z.decompress(r.read(1 << 20))
            if hdr is None and len(buf) > 375:
                off, = struct.unpack_from('<I', buf, 96); n, = struct.unpack_from('<I', buf, 107)
                hdr = struct.unpack_from('<3d', buf, 131), struct.unpack_from('<3d', buf, 155); skip = off
            if hdr and skip:
                c = min(skip, len(buf)); buf = buf[c:]; skip -= c
            if hdr and not skip and (len(buf) > 1 << 24 or z.eof):
                c = min(len(buf) // 34, n - seen); seen += c
                a = np.frombuffer(buf, np.dtype({'names': ['x', 'y', 'z', 'rgb'], 'formats': ['<i4', '<i4', '<i4', ('<u2', (3,))],
                                                 'offsets': [0, 4, 8, 28], 'itemsize': 34}), c); buf = buf[c * 34:]
                (sx, sy, sz), (ox, oy, oz) = hdr
                x = a['x'] * sx + ox - OX; y = a['y'] * sy + oy - OY
                q = (x > -31.08) & (x < 73.92) & (y > -29.02) & (y < 85.98)
                P.append(np.column_stack([x[q], y[q], a['z'][q] * sz + oz]).astype('f4')); C.append((a['rgb'][q] >> 8).astype('u1'))
        os.makedirs(os.path.dirname(p), exist_ok=True); np.savez(p, p=np.concatenate(P), c=np.concatenate(C))
    d = np.load(p); return d['p'], d['c']


def thin(p, c, s):
    k = np.floor(p / s).astype('i8'); k -= k.min(0)
    _, i = np.unique(k[:, 0] * 4_000_000_000 + k[:, 1] * 40_000 + k[:, 2], return_index=True)
    return p[i], c[i]


# ---------- 標高グリッド ----------
def read_tif(path):
    z = zipfile.ZipFile(path); b = z.read([n for n in z.namelist() if n.lower().endswith('.tif')][0])
    return np.asarray(Image.open(io.BytesIO(b))).astype('f4')


def mosaic():
    """行=南→北, 列=西→東, 0.5m。範囲 x:4000-6800 y:-37800〜-36000"""
    g = np.full((3600, 5600), np.nan, 'f4')
    def one(rc):
        r, c = rc
        a = read_tif(cached(f'dsm/{r}{c}.zip', f'{S3}/01/LP/Grid/TIFF/08/LE/21/08LE21{r}{c}.zip'))
        assert a.shape == (600, 800), a.shape
        g[3600 - (r + 1) * 600:3600 - r * 600, c * 800:(c + 1) * 800] = a[::-1]
    with ThreadPoolExecutor(4) as e: list(e.map(one, [(r, c) for r in range(6) for c in range(7)]))
    g[(g < -100) | (g > 4000)] = np.nan
    return g


# ---------- 遠方の稜線 (地理院 標高タイル) ----------
def horizon():
    def get(a):
        return a, urllib.request.urlopen('https://cyberjapandata.gsi.go.jp/xyz/dem_png/%d/%d/%d.png' % a, timeout=30).read()
    az = np.radians(np.arange(0, 360, .5)); best = np.full(az.size, -9.)
    for z, d in ((13, np.arange(1000, 8000, 15)), (10, np.arange(8000, 70000, 100))):
        D, A = np.meshgrid(d, az); R = 6371000
        la = math.radians(LAT) + D * np.cos(A) / R; lo = math.radians(LON) + D * np.sin(A) / (R * math.cos(math.radians(LAT)))
        n = 256 * 2 ** z
        X = ((lo + math.pi) / (2 * math.pi) * n).astype(int); Y = ((1 - np.arcsinh(np.tan(la)) / math.pi) / 2 * n).astype(int)
        with ThreadPoolExecutor(6) as e: T = dict(e.map(get, {(z, int(a), int(b)) for a, b in np.unique(np.stack([X.ravel() >> 8, Y.ravel() >> 8], 1), axis=0)}))
        E = np.zeros(X.shape)
        for k, b in T.items():
            i = np.asarray(Image.open(io.BytesIO(b)).convert('RGB')).astype(int); q = i[..., 0] * 65536 + i[..., 1] * 256 + i[..., 2]
            g = np.where(q < 2 ** 23, q * .01, np.where(q == 2 ** 23, 0, (q - 2 ** 24) * .01))
            m = ((X >> 8) == k[1]) & ((Y >> 8) == k[2]); E[m] = g[Y[m] & 255, X[m] & 255]
        a = np.degrees(np.arctan2(E - (GROUND + 1.5) - D ** 2 * .87 / (2 * R), D)).max(1); best = np.maximum(best, a)
    return best


# ---------- 部屋 ----------
# 建物軸: 1階の後退壁 (MMS) に RANSAC でフィット。v は北向き、u は東向き。
TILT0 = np.arctan2(21.55, 69.78)
def uv0(u, v): return np.array([u * math.cos(TILT0) + v * math.sin(TILT0), -u * math.sin(TILT0) + v * math.cos(TILT0)])
AXIS = TILT0 + math.radians(1.3)
EU = np.array([math.cos(AXIS), -math.sin(AXIS)]); EV = np.array([math.sin(AXIS), math.cos(AXIS)])

def room(id, name, floor, z0, win_s, win_n, depth_s, depth_n, inner_s, inner_n, w0, w1, src):
    """win_s/win_n: 外壁の窓面の南端/北端。depth: そこから東壁までの図面寸法。
    inner_s/inner_n: 南北の設備スペースの厚み。w0,w1: 南端から測った窓の範囲[m]"""
    a, b = np.array(win_s), np.array(win_n); L = np.linalg.norm(b - a); d = (b - a) / L
    p = lambda s: a + d * s
    se, ne = a + EU * depth_s, b + EU * depth_n
    f = lambda s: se + (ne - se) * s / L
    poly = [p(inner_s), f(inner_s), f(L - inner_n), p(L - inner_n)]
    r2 = lambda q: [round(float(t), 3) for t in q]
    return dict(id=id, name=name, storey=floor, floor=z0, poly=[r2(q) for q in poly], window=[r2(p(w0)), r2(p(w1))],
                sill=0.05, head=3.0, normalAz=round(math.degrees(math.atan2(-d[1], d[0])) % 360, 2), source=src)

def rooms():
    m101 = (3.85 - 2.99) / 11.0                                  # 実測した窓面の傾き
    u101 = lambda v: 2.99 + m101 * (v - 28)
    s101, n101 = uv0(u101(28.3), 28.3), uv0(u101(38.15), 38.15)
    # 201 は東壁が 101 と揃うとみなし、図面寸法で外壁位置を置く (実測点なし)
    e101s = s101 + EU * 7.86
    s201 = e101s + EV * 1.0 - EU * 7.56; n201 = e101s + EV * 6.7 - EU * 7.22
    return [
        room('101', '交流ルーム101', 1, FL1, s101, n101, 7.86, 7.25, 1.4, 0, 1.45, 9.6, '外壁の一部を点群で実測＋図面'),
        room('102', '交流ルーム102', 1, FL1, uv0(3.99, 46.27), uv0(3.85, 56.07), 6.80, 7.115, 0, 1.2, .2, 7.0, '外壁を点群で実測＋図面'),
        room('103', '交流ルーム103', 1, FL1, uv0(3.79, 64.44), uv0(3.39, 69.54), 6.07, 6.58, .45, .5, .5, 3.2, '外壁を点群で実測＋図面'),
        room('201', '交流ルーム201', 2, FL2, s201, n201, 7.56, 7.22, .7, .1, 1.45, 5.4, '図面から推定（外壁の実測なし）'),
    ]


def main():
    os.makedirs(OUT, exist_ok=True)
    mp, mc = read_mms()
    with ThreadPoolExecutor(2) as e: L = list(e.map(read_lp, LAS_MESH))
    lp, lc = (np.concatenate(i) for i in zip(*L))
    g = mosaic(); H = horizon(); R = rooms()

    # 図書館の範囲 (建物軸座標)。ここは遮蔽計算の DSM から除く (窓の外側に庇がないことは点群で確認)
    o = uv0(4.79, 39.31)
    def lib_mask(E, N):
        dx, dy = E - o[0], N - o[1]; u = dx * EU[0] + dy * EU[1]; v = dx * EV[0] + dy * EV[1]
        return (u > -2.6) & (u < 52) & (v > -43) & (v < 34)

    def grid(x0, x1, y0, y1, cell):
        k = int(cell / .5); c0 = int((x0 + OX - 4000) * 2 + .5); r0 = int((y0 + OY + 37800) * 2 + .5)
        w, h = int((x1 - x0) / cell), int((y1 - y0) / cell)
        a = g[r0:r0 + h * k, c0:c0 + w * k].reshape(h, k, w, k)
        a = np.nanmax(a, axis=(1, 3)); return np.where(np.isnan(a), 250, a)
    meta = {}
    enc = lambda a: np.clip((a - 200) * 100, 0, 65535).astype('<u2')
    # 原点を 0.5m グリッドに揃える
    ax, ay = -(OX % 1), -(OY % 1)
    near = [ax - 140, ax + 40, ay - 90, ay + 170]; far = [ax - 1300, ax + 40, ay - 900, ay + 700]; disp = [ax - 300, ax + 340, ay - 290, ay + 350]
    N = grid(*near, .5); h, w = N.shape
    E_, N_ = np.meshgrid(near[0] + (np.arange(w) + .5) * .5, near[2] + (np.arange(h) + .5) * .5)
    # 位置合わせの検証: 点群の最高点と DSM が一致すること (グリッドの原点ずれを検出する)
    i = ((lp[:, 0] - near[0]) / .5).astype(int); j = ((lp[:, 1] - near[2]) / .5).astype(int); m = (i >= 0) & (i < w) & (j >= 0) & (j < h)
    top = np.full(w * h, -9e9); np.maximum.at(top, j[m] * w + i[m], lp[m, 2]); ok = top > 0
    T_ = top.reshape(h, w)[4:-4, 4:-4]; ok = ok.reshape(h, w)[4:-4, 4:-4]
    fit = {(di, dj): float((np.abs(T_ - N[4 + dj:h - 4 + dj, 4 + di:w - 4 + di])[ok] < .5).mean()) for di in (-4, -2, -1, 0, 1, 2, 4) for dj in (-4, -2, -1, 0, 1, 2, 4)}
    med = float(np.median(np.abs(T_ - N[4:-4, 4:-4])[ok])); o2 = sorted(fit.items(), key=lambda t: -t[1])
    print('DSMと点群の差 中央値 %.3fm, 50cm以内の割合が高いずらし量:' % med, o2[:3])
    assert o2[0][0] == (0, 0) and med < .1, 'DSM と点群の位置がずれている'
    # 航空LPに存在しない MMS のゴースト (宙に浮いた樹冠など) を除く
    pad = np.pad(N, 2, mode='edge'); mx = np.max([pad[a:a + h, b:b + w] for a in range(5) for b in range(5)], axis=0)
    i = ((mp[:, 0] - near[0]) / .5).astype(int).clip(0, w - 1); j = ((mp[:, 1] - near[2]) / .5).astype(int).clip(0, h - 1)
    keep = mp[:, 2] < mx[j, i] + .7; print('MMSゴースト除去', int((~keep).sum())); mp, mc = mp[keep], mc[keep]
    N[lib_mask(E_, N_)] = GROUND
    # 屋根付き駐輪場・樹冠など「下が抜けている」セルの下端を MMS から求める
    base = np.zeros_like(N); ix = ((mp[:, 0] - near[0]) / .5).astype(int); iy = ((mp[:, 1] - near[2]) / .5).astype(int)
    q = (ix >= 0) & (ix < w) & (iy >= 0) & (iy < h); cell = iy[q] * w + ix[q]; z = mp[q, 2]
    lo = z < GROUND + .5
    ng = np.bincount(cell[lo], minlength=w * h).reshape(h, w)
    bz = np.full(w * h, 9e9); np.minimum.at(bz, cell[~lo], z[~lo]); bz = bz.reshape(h, w)
    gap = (ng >= 5) & (bz < 9e8) & (bz > GROUND + 1.0) & (N > bz)
    base[gap] = bz[gap]; print('下が抜けたセル', int(gap.sum()))
    F = grid(*far, 1.); D = grid(*disp, 1.)
    enc(N).tofile(f'{OUT}/near.bin'); enc(base).tofile(f'{OUT}/base.bin'); enc(F).tofile(f'{OUT}/far.bin'); enc(D).tofile(f'{OUT}/disp.bin')
    for n, a, b, c in (('near', N, near, .5), ('far', F, far, 1.), ('disp', D, disp, 1.)):
        meta[n] = dict(x0=b[0], y0=b[2], cell=c, w=a.shape[1], h=a.shape[0], max=round(float(a.max()), 2))

    d = np.hypot(lp[:, 0] - 19, lp[:, 1] - 26)
    a1, b1 = thin(lp[d < 110], lc[d < 110], .45); a2, b2 = thin(lp[d >= 110], lc[d >= 110], .9)
    q = (mp[:, 2] < 300) & (mp[:, 2] > 276); a3, b3 = thin(mp[q], mc[q], .22)
    P = np.concatenate([a1, a2, a3]); C = np.concatenate([b1, b2, b3]); i = np.random.default_rng(0).permutation(len(P)); P, C = P[i], C[i]
    pq = np.clip((P - [-330, -330, 200]) * 80, 0, 65535).astype('<u2')
    with open(f'{OUT}/points.bin', 'wb') as f: f.write(pq.tobytes()); f.write(C.tobytes())
    meta.update(points=dict(n=len(P), off=[-330, -330, 200], scale=1 / 80), horizon=[round(float(x), 2) for x in H], rooms=R,
                lat=LAT, lon=LON, ground=GROUND, axisDeg=round(math.degrees(AXIS), 2))
    json.dump(meta, open(f'{OUT}/meta.json', 'w'), ensure_ascii=False)
    print('points', len(P), len(a1), len(a2), len(a3)); [print(r['id'], r['window'], r['normalAz'], r['poly']) for r in R]


main()
