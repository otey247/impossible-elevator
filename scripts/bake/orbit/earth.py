"""
Low Orbit: ground, relief, city lights and weather for the strip of Earth the station flies over
(Western Desert, Nile, Sinai, Levant, eastern Mediterranean).

Sources are NASA maps of about 10 km per pixel. From 400 km up that is twenty times too coarse, so
each map is resampled into the frame of the ground track and sharpened two octaves by example:
every small patch looks for the terrain (or cloud) elsewhere on the planet that looks the same one
octave coarser, and borrows its fine structure.

    python3 scripts/bake/orbit/earth.py <day|split|relief|lights|clouds|all>
"""
import os, sys
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
from scipy.spatial import cKDTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from places import CITIES, LAKES, CANAL, ISLANDS, GULFS

Image.MAX_IMAGE_PIXELS = None
SRC = os.environ.get('EARTH_SRC', 'node_modules/three-globe/example')
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '../../../src/assets/orbit')
TMP = os.environ.get('BAKE_TMP', 'scratch/orbit')
os.makedirs(OUT, exist_ok=True); os.makedirs(TMP, exist_ok=True)

DEG = np.pi / 180
# ground track: the point under the station on arrival, and the heading (degrees east of north)
LAT, LON, HEAD = 25.0, 29.0, 38.0
A0, A1, C0, C1 = -20.0, 32.0, -20.0, 20.0  # along the track, across it (positive = right)
W, H = 3072, 2368


def frame(lat, lon, head):
    la, lo, h = lat * DEG, lon * DEG, head * DEG
    up = np.array([np.cos(la) * np.cos(lo), np.cos(la) * np.sin(lo), np.sin(la)])
    east = np.array([-np.sin(lo), np.cos(lo), 0.0]); north = np.cross(up, east)
    fwd = np.cos(h) * north + np.sin(h) * east
    return up, fwd, np.cross(fwd, up)


def grid(w, h, lat=LAT, lon=LON, head=HEAD, ahead=0.0, across=0.0, mirror=1):
    """Longitude and latitude of every texel (row 0 = left edge of the track)."""
    up, fwd, right = frame(lat, lon, head)
    a = (A0 - ahead + (np.arange(w) + 0.5) / w * (A1 - A0)) * DEG
    c = (C0 - across + (np.arange(h) + 0.5) / h * (C1 - C0)) * DEG * mirror
    a, c = np.meshgrid(a, c)
    p = (np.cos(c) * np.cos(a))[..., None] * up + (np.cos(c) * np.sin(a))[..., None] * fwd + np.sin(c)[..., None] * right
    return np.arctan2(p[..., 1], p[..., 0]), np.arcsin(np.clip(p[..., 2], -1, 1))


def texel(lat, lon, w=W, h=H):
    """Where a place falls in the strip."""
    up, fwd, right = frame(LAT, LON, HEAD)
    la, lo = np.asarray(lat) * DEG, np.asarray(lon) * DEG
    p = np.stack([np.cos(la) * np.cos(lo), np.cos(la) * np.sin(lo), np.sin(la)], -1)
    a, c = np.arctan2(p @ fwd, p @ up) / DEG, np.arcsin(p @ right) / DEG
    return (a - A0) / (A1 - A0) * w - 0.5, (c - C0) / (C1 - C0) * h - 0.5


def stamp(m, places, value):
    """Rough-edged ellipses (islands, lagoons), sizes in km."""
    km = (A1 - A0) * 111.2 / W
    for i, (la, lo, rl, rw, ang) in enumerate(places):
        x, y = texel(la, lo); n = int(max(rl, rw) / km * 1.6) + 4
        x0, y0 = int(x) - n, int(y) - n
        if x0 < 0 or y0 < 0 or x0 + 2 * n >= W or y0 + 2 * n >= H: continue
        ex, ey = texel(la, lo + 0.05); nx, ny = texel(la + 0.05, lo)  # local east and north
        e = np.array([ex - x, ey - y]); e /= np.linalg.norm(e); nn = np.array([nx - x, ny - y]); nn /= np.linalg.norm(nn)
        yy, xx = np.mgrid[y0:y0 + 2 * n, x0:x0 + 2 * n]; dx, dy = xx - x, yy - y
        E, N = (dx * e[0] + dy * e[1]) * km, (dx * nn[0] + dy * nn[1]) * km
        c, s = np.cos(ang * DEG), np.sin(ang * DEG)
        r = np.hypot((E * c + N * s) / rl, (-E * s + N * c) / rw) + fbm(2 * n, 2 * n, 5, 4, 300 + i, 0.6) * 0.16
        k = np.clip((1 - r) * min(rl, rw) / km + 0.5, 0, 1)
        m[y0:y0 + 2 * n, x0:x0 + 2 * n] = m[y0:y0 + 2 * n, x0:x0 + 2 * n] * (1 - k) + value * k


def draw_line(img, pts, width, value):
    """Anti-aliased polyline through texel coordinates."""
    for (xa, ya), (xb, yb) in zip(pts[:-1], pts[1:]):
        n = int(np.hypot(xb - xa, yb - ya) * 2) + 2; t = np.linspace(0, 1, n)
        x, y = xa + (xb - xa) * t, ya + (yb - ya) * t
        r = int(width) + 1
        for dy in range(-r, r + 1):
            for dx in range(-r, r + 1):
                X, Y = np.round(x).astype(int) + dx, np.round(y).astype(int) + dy
                ok = (X >= 0) & (Y >= 0) & (X < img.shape[1]) & (Y < img.shape[0])
                k = np.clip(width * 0.5 + 0.5 - np.hypot(X - x, Y - y), 0, 1) * (value if np.isscalar(value) else np.interp(t, np.linspace(0, 1, len(value)), value))
                np.maximum.at(img, (Y[ok], X[ok]), k[ok].astype(img.dtype))


def sample(img, lon, lat, order=3):
    h, w = img.shape[:2]
    x, y = (lon / np.pi / 2 + 0.5) * w - 0.5, (0.5 - lat / np.pi) * h - 0.5
    one = lambda ch: ndi.map_coordinates(ch, [y, x], order=order, mode='grid-wrap')
    return one(img) if img.ndim == 2 else np.stack([one(img[..., i]) for i in range(img.shape[2])], -1)


def load(name, mode='RGB'):
    return np.asarray(Image.open(f'{SRC}/{name}').convert(mode)).astype(np.float32) / 255


def each(f, img): return f(img) if img.ndim == 2 else np.stack([f(img[..., i]) for i in range(img.shape[2])], -1)
def resize(img, w, h, flt=Image.BICUBIC): return each(lambda c: np.asarray(Image.fromarray(c).resize((w, h), flt)), img.astype(np.float32))
def blur(img, s): return each(lambda c: ndi.gaussian_filter(c, s, mode='nearest'), img)
def lum(img): return img if img.ndim == 2 else img @ np.array([0.3, 0.55, 0.15], np.float32)


def patches(l, colour, n=7, step=2, off=0):
    """Low-frequency patches as features: shape with the mean removed and contrast normalised, plus tone."""
    r = n // 2
    ys, xs = np.arange(r + off, l.shape[0] - r - 1, step), np.arange(r + off, l.shape[1] - r - 1, step)
    yy, xx = np.meshgrid(ys, xs, indexing='ij'); yy = yy.ravel(); xx = xx.ravel()
    o = [(dy, dx) for dy in range(-r, r + 1) for dx in range(-r, r + 1) if dy * dy + dx * dx <= r * r + 1]
    f = np.stack([l[yy + dy, xx + dx] for dy, dx in o], -1)
    m = f.mean(-1, keepdims=True); s = f.std(-1, keepdims=True) + 0.004
    return yy, xx, (f - m) / s, s[:, 0], colour[yy, xx].reshape(len(yy), -1)


def sharpen_by_example(img, examples, gain=1.0, tone=2.0, seed=1, limit=900000):
    """Double the size of img, filling the new octave with structure found in the examples."""
    rng = np.random.default_rng(seed)
    F, S, T, P = [], [], [], []
    ex = []
    for e in examples:
        h, w = e.shape[0] // 2 * 2, e.shape[1] // 2 * 2
        e = e[:h, :w]
        lo = resize(resize(e, w // 2, h // 2, Image.BOX), w, h)
        ex.append(e - lo)
        y, x, f, s, t = patches(lum(lo), lo)
        F.append(f); S.append(s); T.append(t); P.append(np.stack([np.full_like(y, len(ex) - 1), y, x], -1))
    F, S, T, P = map(np.concatenate, (F, S, T, P))
    if len(F) > limit:
        k = rng.choice(len(F), limit, replace=False); F, S, T, P = F[k], S[k], T[k], P[k]
    mean = F.mean(0); _, _, V = np.linalg.svd(F[rng.choice(len(F), min(40000, len(F)), replace=False)] - mean, full_matrices=False)
    V = V[:9]
    key = lambda f, s, t: np.concatenate([(f - mean) @ V.T, np.log(s)[:, None] * 0.9, t * tone * 6], -1).astype(np.float32)
    tree = cKDTree(key(F, S, T), leafsize=24, balanced_tree=False)
    h, w = img.shape[0] * 2, img.shape[1] * 2
    up = resize(img, w, h)
    pad = np.pad(up, [(6, 6), (6, 6)] + [(0, 0)] * (up.ndim - 2), mode='reflect')
    y, x, f, s, t = patches(lum(pad), pad)
    out = np.zeros_like(pad); wsum = np.zeros(pad.shape[:2], np.float32)
    win = np.outer(*[np.array([0.25, 0.75, 1.0, 0.75, 0.25])] * 2).astype(np.float32)
    B = 200000
    for i in range(0, len(y), B):
        q = key(f[i:i + B], s[i:i + B], t[i:i + B])
        _, idx = tree.query(q, k=1, eps=0.6, workers=2)
        p = P[idx]; ratio = np.clip(s[i:i + B] / S[idx], 0.4, 2.2)
        for ei, hi in enumerate(ex):
            m = np.nonzero(p[:, 0] == ei)[0]
            if not len(m): continue
            for dy in range(-2, 3):
                for dx in range(-2, 3):
                    v = hi[p[m, 1] + dy, p[m, 2] + dx]
                    k = ratio[m] * win[dy + 2, dx + 2]
                    at = (y[i + m] + dy, x[i + m] + dx)
                    np.add.at(out, at, v * (k[:, None] if v.ndim == 2 else k)); np.add.at(wsum, at, win[dy + 2, dx + 2])
    res = pad + gain * out / np.maximum(wsum, 1e-3).reshape(wsum.shape + (1,) * (pad.ndim - 2))
    return res[6:-6, 6:-6]


def noise(w, h, cells, seed):
    """Smooth random field with about `cells` features across the width."""
    rng = np.random.default_rng(seed); ch = max(2, int(cells * h / w))
    g = rng.standard_normal((ch + 6, int(cells) + 6)).astype(np.float32)
    y, x = np.meshgrid(np.linspace(2, ch + 2, h), np.linspace(2, cells + 2, w), indexing='ij')
    return ndi.map_coordinates(g, [y, x], order=3)


def fbm(w, h, cells, octaves, seed, gain=0.5):
    return sum(noise(w, h, cells * 2 ** i, seed + i) * gain ** i for i in range(octaves))


def save(name, img, q=80):
    a = (np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8)
    p = f'{OUT}/{name}.webp'
    Image.fromarray(a).save(p, quality=q, method=6)
    print(name, a.shape, os.path.getsize(p) // 1024, 'KB', flush=True)


def region(img, lo0, lo1, la0, la1):
    h, w = img.shape[:2]
    return img[int((90 - la1) / 180 * h):int((90 - la0) / 180 * h), int((lo0 + 180) / 360 * w):int((lo1 + 180) / 360 * w)]


# ------------------------------------------------------------------ land and sea
def water_mask():
    """Crisp coastline: the soft edge of the source is read at sub-pixel precision, then roughened."""
    day = load('img/earth-blue-marble.jpg')
    lon, lat = grid(W // 2, H // 2)
    s = sample(day, lon, lat)
    sea = np.clip((s[..., 2] - s[..., 0] * 1.05) * 5 + 0.1, 0, 1)
    sea = resize(blur(sea, 1.0), W, H)
    # coves and headlands below the resolution of the source
    y, x = np.mgrid[0:H, 0:W].astype(np.float32)
    dx, dy = (fbm(W, H, 110, 5, s, 0.6) * 2.6 for s in (11, 31))
    m = np.clip((ndi.map_coordinates(sea, [y + dy, x + dx], order=1, mode='nearest') - 0.5) * 5 + 0.5, 0, 1)
    stamp(m, LAKES, 1.0); stamp(m, ISLANDS, 0.0)
    draw_line(m, list(zip(*texel(*np.array(CANAL).T))), 0.8, 0.8)
    gulf = np.zeros_like(m)  # the source pinches off the narrow gulfs either side of Sinai
    for pts, width in GULFS: draw_line(gulf, list(zip(*texel(*np.array(pts).T))), width, 1.0)
    gulf = ndi.map_coordinates(blur(gulf, 1.0), [y + dy, x + dx], order=1, mode='nearest')
    m = np.maximum(m, np.clip((gulf - 0.5) * 4 + 0.5, 0, 1))
    np.save(f'{TMP}/sea.npy', m.astype(np.float32))
    return m


def fill(img, bad, s=6):
    """Extend colours from good texels into bad ones, so land and sea never bleed into each other."""
    g = 1 - bad
    out = img.copy(); w = g.copy()
    acc = img * g[..., None]; ww = g.copy()
    res = np.zeros_like(img); done = np.zeros(g.shape, bool)
    for k in (1.5, 3, 6, 12, 24, 60):
        b = blur(acc, k); bw = ndi.gaussian_filter(ww, k)
        ok = (bw > 0.05) & ~done
        res[ok] = (b / np.maximum(bw, 1e-4)[..., None])[ok]; done |= ok
    res[~done] = img[~done]
    return img * g[..., None] + res * bad[..., None]


def day():
    src = load('img/earth-blue-marble.jpg')
    m = water_mask()
    w, h = W // 4, H // 4
    lon, lat = grid(w, h)
    base = np.clip(sample(src, lon, lat), 0, 1)
    sea = resize(m, w, h, Image.BOX)
    soft = np.clip(ndi.maximum_filter(sea, 3) * 1.5, 0, 1)
    land = fill(base, soft)
    water = fill(base, 1 - np.clip(ndi.minimum_filter(sea, 3) * 1.5 - 0.5, 0, 1))
    ex = [region(src, *b) for b in [(-12, 62, 14, 40), (60, 110, 28, 48), (-120, -98, 20, 42), (115, 146, -32, -18), (12, 35, -34, -16)]]
    # open water would only teach it blur: leave sea patches out by filling them with land tones
    ex = [fill(e, np.clip((e[..., 2] - e[..., 0]) * 6, 0, 1)) for e in ex]
    a = sharpen_by_example(land, ex, gain=1.5)
    print('octave 1', flush=True)
    b = sharpen_by_example(np.clip(a, 0, 1), ex, gain=1.25, seed=2)
    print('octave 2', flush=True)
    b = np.clip(b, 0, 1)
    wt = resize(blur(water, 1.0), W, H)
    np.save(f'{TMP}/land.npy', b.astype(np.float32)); np.save(f'{TMP}/water.npy', wt.astype(np.float32))
    day_out()


def day_out():
    b, wt, m = (np.load(f'{TMP}/{n}.npy') for n in ('land', 'water', 'sea'))
    # rivers write themselves into the ground: pale sand along the wadis, dark varnished rock on the ridges
    if os.path.exists(f'{TMP}/area.npy'):
        h, area = np.load(f'{TMP}/height.npy'), np.load(f'{TMP}/area.npy')
        rough = np.clip(np.sqrt(blur((h - blur(h, 6)) ** 2, 8)) / 120, 0, 1)
        bed = blur(np.clip((np.log2(area) - 3.5) / 5, 0, 1), 0.5)
        hollow = np.clip((blur(h, 3) - h) / 90, -1, 1)
        b = b * (1 + rough * (0.20 * bed + 0.18 * hollow - 0.06))[..., None]
    b = b * (1 + 0.025 * fbm(W, H, 500, 4, 44))[..., None]
    # irrigated land is a real green against the sand
    veg = np.clip((b[..., 1] * 1.12 - b[..., 0]) * 9, 0, 1)[..., None] * np.clip(1.2 - lum(b)[..., None] * 2, 0, 1)
    b = b * (1 - veg) + b * np.array([0.72, 1.22, 0.70]) * veg
    # the water in the source is a flat cartoon blue with the sea bed drawn on it: keep only a little of that,
    # and let it pale to turquoise in the shallows
    l = lum(wt)[..., None]; l0 = blur(l[..., 0], 40)[..., None]
    deep = np.array([0.030, 0.115, 0.24]) * np.clip(1 + (l / np.maximum(l0, 0.02) - 1) * 0.5, 0.6, 1.5)
    near = np.clip(blur(1 - m, 6) * 2.0, 0, 1) ** 2
    reef = np.clip(near * (0.6 + 0.6 * fbm(W, H, 120, 5, 5, 0.6)), 0, 1)[..., None]
    sea = deep * (1 - reef) + np.array([0.10, 0.36, 0.41]) * reef
    img = b * (1 - m[..., None]) + sea * m[..., None]
    Image.fromarray((np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8)).save(f'{TMP}/ground.png')
    split()


def split():
    """
    The ground as brightness at full size and colour at a third of it. That is all a WebP keeps of a picture anyway,
    and it lets the floor put brightness, relief, cloud and lights into the four channels of one image.
    """
    img = np.asarray(Image.open(f'{TMP}/ground.png').convert('RGB')).astype(np.float32) / 255
    save('ground', img @ np.array([0.299, 0.587, 0.114], np.float32), 84)
    save('tint', resize(img, W // 3, H // 3, Image.BOX), 84)


# ------------------------------------------------------------------ relief
SUN_AZ = 30.0  # where the light comes from, degrees right of the heading


def erode(h, fixed, steps, k, talus):
    import ctypes, subprocess
    so = f'{TMP}/erode.so'
    subprocess.run(['gcc', '-O2', '-shared', '-fPIC', '-o', so, f'{HERE}/erode.c', '-lm'], check=True)
    f = ctypes.CDLL(so).erode
    f.argtypes = [np.ctypeslib.ndpointer(np.float32), np.ctypeslib.ndpointer(np.uint8), np.ctypeslib.ndpointer(np.float32)] + [ctypes.c_int] * 3 + [ctypes.c_float] * 2
    h = np.ascontiguousarray(h, np.float32).copy(); area = np.zeros_like(h)
    f(h, np.ascontiguousarray(fixed, np.uint8), area, h.shape[1], h.shape[0], steps, k, talus)
    return h, area


def relief():
    """The height map is twenty kilometres per pixel: add ranges and let rivers carve them."""
    top = load('img/earth-topology.png', 'L')
    lon, lat = grid(W // 4, H // 4)
    t = np.clip(sample(blur(top, 0.6), lon, lat), 0, 1) * 6400
    sea = np.load(f'{TMP}/sea.npy')
    rough = np.sqrt(blur((t - blur(t, 5)) ** 2, 6))
    base = resize(t, W, H); rough = np.clip(resize(rough, W, H) / 260, 0, 1.6)
    # broken ground is darker in the desert, which tells ranges from sand sheets better than the coarse heights do
    land = np.load(f'{TMP}/land.npy'); l = lum(land)
    rock = np.clip((blur(l, 60) - blur(l, 5)) * 6 + 0.25, 0, 1) * np.clip(base / 500, 0.25, 1)
    amp = np.clip(rough * 0.8 + rock * 0.6, 0.03, 1.5)
    warp = [fbm(W, H, 40, 4, 70 + i, 0.55) * 16 for i in range(2)]
    y, x = np.meshgrid(np.arange(H), np.arange(W), indexing='ij')
    ridge = np.zeros((H, W), np.float32); a = 1.0
    for o in range(6):
        n = noise(W, H, 34 * 2 ** o, 90 + o)
        ridge += a * (1 - np.abs(n)) ; a *= 0.52
    ridge = ndi.map_coordinates(ridge, [y + warp[0], x + warp[1]], order=1, mode='nearest')
    h = base + (ridge - ridge.mean()) * 420 * amp
    fixed = sea > 0.5
    h[fixed] = 0; h = np.maximum(h, 1.0 * (~fixed))
    keep = blur(h, 14)
    for _ in range(5):
        h, area = erode(h, fixed, 8, 0.05, 420)
        h += (keep - blur(h, 14)) * 0.8
        h[fixed] = 0
    np.save(f'{TMP}/height.npy', h); np.save(f'{TMP}/area.npy', area)
    gy, gx = np.gradient(blur(h, 0.6))
    d = SUN_AZ * DEG
    slope = -(gx * np.cos(d) + gy * np.sin(d)) / 1880  # positive = facing the sun
    print('slope rms', slope[~fixed].std(), 'p99', np.percentile(np.abs(slope[~fixed]), 99))
    # one channel: 0 = open water, 0.3 to 1 = land leaning away from or toward the light
    v = 0.65 + 0.35 * np.tanh(slope * 15)
    save('relief', v * (1 - sea), 80)


# ------------------------------------------------------------------ city lights
def lights():
    """
    The source shows where people live to 10 km. Within each of those blocks the light is handed out
    again: to towns, to the roads that join them, and by a random cascade that clusters the way
    settlements do. The total for each block stays what the satellite measured.
    """
    w, h = 4096, 4096 * H // W
    night = load('img/earth-night.jpg')
    glow = np.clip(night[..., 0] - night[..., 2] * 0.55 - 0.045, 0, 1) * 1.6
    lon, lat = grid(w // 4, h // 4)
    coarse = np.clip(resize(np.clip(sample(glow, lon, lat, 1), 0, 1), w, h), 0, 1)
    sea = resize(np.load(f'{TMP}/sea.npy'), w, h)
    ground = resize(np.load(f'{TMP}/land.npy'), w, h)
    veg = np.clip((ground[..., 1] * 1.12 - ground[..., 0]) * 9, 0, 1) * np.clip(1.5 - lum(ground) * 3, 0, 1)
    km = (A1 - A0) * 111.2 / w
    rng = np.random.default_rng(7)

    c = np.array(CITIES); X, Y = texel(c[:, 0], c[:, 1], w, h); P = c[:, 2]
    inside = (X > 8) & (Y > 8) & (X < w - 8) & (Y < h - 8); X, Y, P = X[inside], Y[inside], P[inside]
    roads = np.zeros((h, w), np.float32)
    def wander(xa, ya, xb, yb, rough=0.09):
        pts = [(xa, ya), (xb, yb)]
        while np.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]) > 5:
            out = [pts[0]]
            for p, q in zip(pts[:-1], pts[1:]):
                d = np.hypot(p[0] - q[0], p[1] - q[1]); k = rng.normal() * rough
                out += [((p[0] + q[0]) / 2 - (q[1] - p[1]) * k, (p[1] + q[1]) / 2 + (q[0] - p[0]) * k), q]
            pts = out
        return pts
    # country roads between neighbouring towns, lit in fits and starts
    tree = cKDTree(np.stack([X, Y], -1)); dist, near = tree.query(np.stack([X, Y], -1), k=4)
    drawn = set()
    for i in range(len(X)):
        for d, j in zip(dist[i][1:], near[i][1:]):
            if (j, i) in drawn: continue
            drawn.add((i, j))
            if d * km > 420 or (d * km > 160 and P[i] + P[j] < 6): continue
            pts = wander(X[i], Y[i], X[j], Y[j])
            draw_line(roads, pts, 0.7, np.clip(rng.normal(0.2, 0.4, 60), 0.02, 1) * min(1, 0.35 + (P[i] + P[j]) / 40))
    roads *= 1 - np.clip(sea * 1.5, 0, 1)

    towns = np.zeros((h, w), np.float32)
    for x, y, p in zip(X, Y, P):
        r = 2.4 * p ** 0.36 / km; n = int(r * 3.2) + 5
        x0, y0 = int(x) - n, int(y) - n
        if x0 < 0 or y0 < 0 or x0 + 2 * n >= w or y0 + 2 * n >= h: continue
        yy, xx = np.mgrid[y0:y0 + 2 * n, x0:x0 + 2 * n]; dx, dy = xx - x, yy - y
        a = np.arctan2(dy, dx); q = np.hypot(dx, dy) / r
        arms = 1 + 0.28 * np.cos(a * rng.integers(2, 5) + rng.uniform(0, 6)) + 0.18 * np.cos(a * rng.integers(5, 9) + rng.uniform(0, 6))
        rough = 1 + 0.75 * fbm(2 * n, 2 * n, max(3, n / 1.6), 3, int(rng.integers(1e6)), 0.75)
        v = np.exp(-q * 2.0 / np.clip(arms, 0.45, 2)) * np.clip(rough, 0.1, 2) * min(1.25, 0.55 + p ** 0.3 * 0.28)
        towns[y0:y0 + 2 * n, x0:x0 + 2 * n] += v

    # clustering cascade
    cas = np.zeros((h, w), np.float32)
    for o, (cells, amp) in enumerate([(190, .55), (380, .7), (760, .85), (1500, .95), (3000, .8)]):
        cas += noise(w, h, cells, 500 + o) * amp
    cas = np.exp(cas * 1.05)
    weight = cas * (0.22 + 1.9 * veg) * (1 + roads * 5) * (1 - sea) ** 2
    share = weight / np.maximum(blur(weight, 4.5), 1e-3)
    fine = blur(coarse, 1.5) ** 1.25 * np.clip(share, 0, 9)
    # the delta and the valley are one continuous village
    lone, late = grid(w // 8, h // 8); lone, late = resize(lone / DEG, w, h), resize(late / DEG, w, h)
    nile = np.clip((late - 23.8) * 2, 0, 1) * np.clip((31.7 - late) * 4, 0, 1) * np.clip((lone - 29.6) * 3, 0, 1) * np.clip((33.1 - lone) * 3, 0, 1)
    villages = np.clip(cas - 2.3, 0, 9) * 0.13 * veg * nile
    out = fine * 0.62 + towns * 0.9 + roads * 0.30 + villages
    out *= 1 - sea * 0.985
    out = np.clip(out, 0, 2) / 2
    save('lights', resize(np.sqrt(out), W, H, Image.BOX), 82)


# ------------------------------------------------------------------ weather
# Real skies from elsewhere on the same day, laid over the track: (lat, lon, heading, shift ahead, shift across,
# mirror), then where each is used, as soft ellipses in track degrees (ahead, right, radius ahead, radius right).
SKY = [
    ((-30, 80, 0, 19, -2), [(7, -13, 11, 8), (12, -17, 9, 6)], 1.0),         # a front swinging up the Aegean
    ((-32, -20, 0, -19, 10), [(-2, -1.5, 5.5, 5.5)], 1.0),                           # cells over the dark desert below
    ((38, -45, 90, -6, 8), [(13, -1, 6, 5), (9.5, -6, 3.5, 3)], 1.0),         # thin weather over the Levant
    ((10, 130, 90, -4, -1), [(11, 10, 7, 6), (1, 16, 9, 6), (18, 9, 6, 9)], 1.0),  # storms over Arabia and the southern Red Sea
    ((-30, 80, 90, 0, 0), [(28, -6, 9, 18)], 1.0),                            # further along the track
]


def weather(w, h):
    src = np.asarray(Image.open(f'{SRC}/clouds/clouds.png').convert('RGBA'))[..., 3].astype(np.float32) / 255
    out = np.zeros((h, w), np.float32)
    a, c = np.meshgrid(A0 + (np.arange(w) + 0.5) / w * (A1 - A0), C0 + (np.arange(h) + 0.5) / h * (C1 - C0))
    wob = fbm(w, h, 9, 3, 21) * 0.14
    for where, spots, gain in SKY:
        s = np.clip(sample(src, *grid(w, h, *where), 3), 0, 1) * gain
        k = np.zeros((h, w), np.float32)
        for ca, cc, ra, rc in spots: k = np.maximum(k, np.clip(1.35 - np.hypot((a - ca) / ra, (c - cc) / rc) - wob, 0, 0.7) / 0.7)
        out = np.maximum(out, s * k * k * (3 - 2 * k))
    return src, np.clip(out, 0, 1)


def clouds():
    src, out = weather(W // 4, H // 4)
    ex = [region(src, *b) for b in [(-60, 0, -55, -10), (-60, 10, 25, 60), (120, 175, -20, 25), (40, 100, -45, -10)]]
    hi = sharpen_by_example(out, ex, gain=1.35, tone=0.5)
    hi = sharpen_by_example(np.clip(hi, 0, 1), ex, gain=1.35, tone=0.5, seed=2)
    np.save(f'{TMP}/clouds.npy', hi)
    save('clouds', hi, 78)


if __name__ == '__main__':
    what = sys.argv[1] if len(sys.argv) > 1 else 'all'
    for step in (['day', 'relief', 'lights', 'clouds'] if what == 'all' else what.split(',')):
        globals()[step]()
