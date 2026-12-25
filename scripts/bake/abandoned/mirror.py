"""The shattered mirror of floor -3 -> src/assets/abandoned/mirror.webp and mirror.json
python3 scripts/bake/abandoned/mirror.py

mirror.webp is a sheet of five grey pictures of the glass: distance to the nearest crack and painted words, one above the
other, then (half size) silvering eaten away, dirt, and when each bit of paint was put on. mirror.json holds the pieces
that fell or came loose (0..1 across, 0..1 up)."""
import json
import os
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
from lib import OUT, spectral, smooth, grey

W, H = 1024, 768
SX, SY = 1.74, 1.305  # metres
rng = np.random.default_rng(31)
HIT = np.array([1.30, 0.80])  # metres from the lower left corner

# ---------------------------------------------------------------- the break: rays from the blow, rings between them
rays = 17
ang = np.sort((np.arange(rays) + rng.uniform(-0.36, 0.36, rays)) / rays * 2 * np.pi)
rings = np.array([0.0, 0.045, 0.11, 0.21, 0.36, 0.60, 0.98, 1.7])
wander = np.cumsum(rng.normal(0, 0.035, (rays, len(rings))), axis=1)
ringj = 1 + rng.uniform(-0.17, 0.17, (rays, len(rings)))
# not every ring runs all the way round: where it is missing, two pieces stay one
present = rng.uniform(size=(rays, len(rings))) < np.array([0, 0.95, 0.9, 0.75, 0.6, 0.45, 0.3, 0])[None]


def on_ray(i, k, f=0.0):
    i %= rays
    r = rings[k] * ringj[i, k] * (1 - f) + (rings[k + 1] * ringj[i, k + 1] * f if f else 0)
    a = ang[i] + wander[i, k] * (1 - f) + (wander[i, k + 1] * f if f else 0)
    if 0 < f < 1:
        a += 0.018 * np.sin(i * 7.7 + k * 3.1)
    return HIT + r * np.array([np.cos(a), np.sin(a)])


def arc(i, k):
    a, b = on_ray(i, k), on_ray(i + 1, k)
    m = (a + b) / 2
    out = m - HIT
    n = np.linalg.norm(out)
    bend = 0.10 * np.linalg.norm(b - a) * np.sin(i * 5.3 + k * 2.7)
    return [a, m + out / max(n, 1e-6) * bend, b]


def clip(poly):
    for axis, lim, sign in ((0, 0, 1), (0, SX, -1), (1, 0, 1), (1, SY, -1)):
        out = []
        for a, b in zip(poly, poly[1:] + poly[:1]):
            da, db = (a[axis] - lim) * sign, (b[axis] - lim) * sign
            if da >= 0:
                out.append(a)
            if (da >= 0) != (db >= 0):
                out.append(a + (b - a) * (da / (da - db)))
        poly = out
        if not poly:
            break
    return poly


def area(p):
    x, y = np.array(p).T
    return 0.5 * np.sum(x * np.roll(y, -1) - np.roll(x, -1) * y)


shards, cracks = [], []
for i in range(rays):
    start = 0
    for k in range(1, len(rings)):
        last = k == len(rings) - 1
        if not (present[i, k] or last):
            continue
        side_a, side_b = [], []
        for j in range(start, k):
            side_a += [on_ray(i, j), on_ray(i, j, 0.5)]
            side_b += [on_ray(i + 1, j), on_ray(i + 1, j, 0.5)]
        lower = [] if start == 0 else arc(i, start)[1:2]
        poly = side_a + arc(i, k)[:2] + [on_ray(i + 1, k)] + side_b[::-1] + lower[::-1]
        if start == 0:
            poly = poly[:-1]  # both sides start at the blow
        p = clip([np.array(v) for v in poly])
        if len(p) >= 3 and abs(area(p)) > 2e-5:
            if area(p) < 0:
                p = p[::-1]
            shards.append(np.array(p))
        start = k
    for k in range(len(rings) - 1):
        cracks += [(on_ray(i, k), on_ray(i, k, 0.5), k), (on_ray(i, k, 0.5), on_ray(i, k + 1), k)]
        if present[i, k]:
            a = arc(i, k)
            cracks += [(a[0], a[1], k), (a[1], a[2], k)]

# which pieces have fallen out: most of those by the blow, a few further out
c = np.array([s.mean(0) for s in shards])
d = np.linalg.norm(c - HIT, axis=1)
size = np.array([abs(area(s)) for s in shards])
gone = (d < 0.13) | ((d < 0.42) & (rng.uniform(size=len(shards)) < 0.36))
gone |= (c[:, 0] > 1.28) & (c[:, 1] < 0.42) & (rng.uniform(size=len(shards)) < 0.55)
gone &= size < 0.09
loose = ~gone & (d < 0.75) & (size < 0.05) & (rng.uniform(size=len(shards)) < 0.42)
print(len(shards), 'shards,', int(gone.sum()), 'gone,', int(loose.sum()), 'loose')

# ---------------------------------------------------------------- pictures
yy, xx = np.mgrid[0:H, 0:W]
px = (xx + 0.5) / W * SX
py = (1 - (yy + 0.5) / H) * SY
dist = np.full((H, W), 9.0)
for a, b, k in cracks:
    ab = b - a
    L = ab @ ab
    if L < 1e-9:
        continue
    lo, hi = np.minimum(a, b) - 0.03, np.maximum(a, b) + 0.03
    x0, x1 = int(np.clip(lo[0] / SX * W, 0, W)), int(np.clip(hi[0] / SX * W + 1, 0, W))
    y0, y1 = int(np.clip((1 - hi[1] / SY) * H, 0, H)), int(np.clip((1 - lo[1] / SY) * H + 1, 0, H))
    if x1 <= x0 or y1 <= y0:
        continue
    qx, qy = px[y0:y1, x0:x1] - a[0], py[y0:y1, x0:x1] - a[1]
    t = np.clip((qx * ab[0] + qy * ab[1]) / L, 0, 1)
    dd = np.hypot(qx - ab[0] * t, qy - ab[1] * t)
    dist[y0:y1, x0:x1] = np.minimum(dist[y0:y1, x0:x1], dd)
crack = np.clip(dist / 0.018, 0, 1)  # full white 18 mm away

holes = np.zeros((H, W), bool)
im = Image.new('L', (W, H))
dr = ImageDraw.Draw(im)
for s, g in zip(shards, gone):
    if g:
        dr.polygon([(x / SX * W, (1 - y / SY) * H) for x, y in s], fill=255)
holes = np.array(im) > 0
to_hole = ndimage.distance_transform_edt(~holes) / W * SX

edge = np.minimum(np.minimum(px, SX - px), np.minimum(py * 0.8, (SY - py) * 1.1))
n1, n2, n3 = spectral(H, W, 11, 1.5, 2), spectral(H, W, 12, 1.0, 14), spectral(H, W, 13, 0.55, 60)
reach = 0.020 + 0.027 * n1 + 0.011 * n2
rot = smooth(-0.03, 0.03, reach - edge * 0.62)  # a wide ramp: the shader sharpens it and adds the finest grain
rot = np.maximum(rot, smooth(-0.022, 0.026, 0.008 + 0.010 * n1 + 0.009 * n2 - to_hole * 0.5) * 0.9)
spots = np.zeros((H, W))
for _ in range(900):
    # freckles gather toward the edges
    e = rng.uniform() ** 2.2 * 0.5
    side = rng.integers(4)
    u, v = (e, rng.uniform()) if side == 0 else (1 - e, rng.uniform()) if side == 1 else (rng.uniform(), e) if side == 2 else (rng.uniform(), 1 - e)
    r = rng.lognormal(0.5, 0.65)
    x, y, R = u * W, v * H, int(r * 2 + 3)
    sl = np.s_[max(0, int(y) - R):int(y) + R + 1, max(0, int(x) - R):int(x) + R + 1]
    g = np.hypot(xx[sl] - x, yy[sl] - y) + n3[sl] * r * 0.3
    spots[sl] = np.maximum(spots[sl], smooth(r + 0.8, r - 0.8, g) * rng.uniform(0.5, 1))
rot = np.clip(np.maximum(rot, spots * 0.85), 0, 1)

# dirt: a film that thickens downward and in the corners, washed by runs of water
film = 0.30 + 0.09 * spectral(H, W, 21, 1.4, 2) + 0.035 * spectral(H, W, 22, 0.6, 30)
film += 0.30 * smooth(0.35, 0.0, py) + 0.16 * smooth(0.25, 0, np.minimum(px, SX - px))
wash = np.zeros((H, W))
for _ in range(46):
    x, y, w0 = rng.uniform(0, W), rng.uniform(0, H * 0.3) * (rng.uniform() < 0.4), rng.lognormal(0.75, 0.55)
    length, s = rng.uniform(0.15, 0.9) ** 1.3 * H, rng.uniform(0.15, 0.7) ** 1.4
    n = int(length)
    drift = np.cumsum(rng.normal(0, 0.22, n))
    drift = ndimage.gaussian_filter1d(drift, 6)
    for j in range(n):
        yj = int(y) + j
        if yj >= H:
            break
        X = x + drift[j]
        a, b = int(max(0, X - 16)), int(min(W, X + 17))
        q = np.abs(np.arange(a, b) - X)
        # clean in the middle, with the dirt it pushed aside along both edges
        wash[yj, a:b] += s * (np.exp(-((q / w0) ** 2)) * -0.32 + np.exp(-(((q - w0 * 1.5) / 1.1) ** 2)) * 0.22) * smooth(1, 0.5, j / n) * (0.7 + 0.3 * np.sin(j * 0.031 + x))
dirt = np.clip(film + wash, 0, 1)

# ---------------------------------------------------------------- the words, painted by hand
# strokes on a 0..1 square per letter, y up; written fast by somebody who had done it before
GLYPH = {
    'W': [[(0, 1), (.2, .02)], [(.2, .02), (.48, .78)], [(.5, .8), (.74, 0)], [(.74, 0), (1.04, 1.03)]],
    'H': [[(.06, 1.02), (.03, 0)], [(.9, 1), (.86, -.05)], [(.04, .5), (.9, .56)]],
    'I': [[(.5, 1.02), (.46, -.02)]],
    'C': [[(.94, .86), (.6, 1.02), (.14, .78), (.06, .36), (.34, .0), (.92, .12)]],
    'F': [[(.12, 1.0), (.08, -.06)], [(.08, .98), (.96, 1.04)], [(.1, .53), (.72, .57)]],
    'L': [[(.12, 1.04), (.06, .04)], [(.06, .04), (.9, .0)]],
    'O': [[(.56, 1.0), (.14, .82), (.04, .4), (.34, .0), (.8, .14), (.98, .58), (.72, .98), (.42, .99)]],
    'R': [[(.1, 1), (.06, -.04)], [(.08, .98), (.66, 1.0), (.88, .76), (.56, .5), (.1, .46)], [(.42, .48), (.96, -.05)]],
    'S': [[(.9, .88), (.5, 1.02), (.14, .8), (.44, .54), (.84, .34), (.62, .02), (.06, .1)]],
    'T': [[(.0, .98), (1.0, 1.02)], [(.52, 1.0), (.47, -.05)]],
    'E': [[(.12, 1), (.08, 0)], [(.1, .99), (.86, 1.03)], [(.1, .52), (.7, .55)], [(.08, .01), (.92, -.02)]],
    'A': [[(.5, 1.02), (.02, -.02)], [(.5, 1.02), (.98, -.04)], [(.18, .36), (.84, .38)]],
    'N': [[(.08, 0), (.1, 1)], [(.1, 1), (.86, .0)], [(.86, .0), (.92, 1.04)]],
    '?': [[(.06, .78), (.36, 1.03), (.82, .86), (.74, .56), (.46, .42), (.46, .24)], [(.46, .02), (.48, -.03)]],
}
WIDTH = {'I': 0.32, 'W': 1.12, 'O': 0.95, '?': 0.66, 'S': 0.76, 'E': 0.72, 'F': 0.72, 'L': 0.68, 'T': 0.84}
S = 2
cov, when = np.zeros((H * S, W * S)), np.full((H * S, W * S), 2.0)
Y, X = np.mgrid[0:H * S, 0:W * S]


def catmull(p, n):
    p = np.array(p, float)
    if len(p) == 2:
        mid = p.mean(0) + rng.normal(0, 0.006, 2)  # metres
        p = np.array([p[0], mid, p[1]])
    q = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    out = []
    for i in range(1, len(q) - 2):
        t = np.linspace(0, 1, n, endpoint=False)[:, None]
        a, b, c0, e = q[i - 1], q[i], q[i + 1], q[i + 2]
        out.append(0.5 * (2 * b + (c0 - a) * t + (2 * a - 5 * b + 4 * c0 - e) * t ** 2 + (3 * b - a - 3 * c0 + e) * t ** 3))
    return np.vstack(out + [p[-1:]])


strokes = []
for text, x0, y0, h, slope in (('WHICH FLOOR', 0.13, 0.74, 0.205, 0.035), ('IS THE REAL ONE?', 0.12, 0.43, 0.165, 0.028)):
    x = x0
    for ch in text:
        if ch == ' ':
            x += h * 0.40
            continue
        w = WIDTH.get(ch, 0.8) * h * 0.62
        s, dy, tilt = rng.uniform(0.93, 1.08), rng.normal(0, 0.007), rng.normal(0, 0.03)
        for g in GLYPH[ch]:
            p = np.array(g) + rng.normal(0, 0.022, (len(g), 2))
            q = np.stack([x + (p[:, 0] + p[:, 1] * tilt) * w * s, y0 + (x - x0) * slope + dy + p[:, 1] * h * s], 1)
            strokes.append(q)
        x += w + h * 0.185
    print(text, 'ends at', round(x, 2), 'm')
lengths = [np.sum(np.linalg.norm(np.diff(s, axis=0), axis=1)) + 0.07 for s in strokes]  # lifting the brush takes time too
total, clock, load = sum(lengths), 0.0, 1.0
END = 0.80  # the last stroke is done here; after that only drips move


def stamp(x, y, r, a, t):
    x0, x1, y0, y1 = int(max(0, x - r - 2)), int(min(W * S, x + r + 3)), int(max(0, y - r - 2)), int(min(H * S, y + r + 3))
    if x1 <= x0 or y1 <= y0:
        return
    g = smooth(r + 0.9, r - 0.9, np.hypot(X[y0:y1, x0:x1] - x, Y[y0:y1, x0:x1] - y)) * a
    cov[y0:y1, x0:x1] = np.maximum(cov[y0:y1, x0:x1], g)
    w = when[y0:y1, x0:x1]
    w[(g > 0.02) & (w > t)] = t


def drip(x, y, r, length, t0, t1):
    n = max(4, int(length))
    wob = ndimage.gaussian_filter1d(np.cumsum(rng.normal(0, 0.10, n)), 5)
    for j in range(n):
        f = j / n
        stamp(x + wob[j], y + j, r * (0.62 + 0.38 * (1 - f) ** 2) if j < n - 3 else r * 0.95, 0.94, t0 + (t1 - t0) * f ** 1.7)


for s, L in zip(strokes, lengths):
    if rng.uniform() < 0.24 or load < 0.42:
        load = 1.0  # back to the tin
    p = catmull(s, 44) / np.array([SX, SY]) * np.array([W, H]) * S
    p[:, 1] = H * S - p[:, 1]
    seg = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    n = int(seg[-1] / 1.1)
    f = np.linspace(0, 1, n)
    q = np.stack([np.interp(f * seg[-1], seg, p[:, k]) for k in (0, 1)], 1)
    tang = np.gradient(q, axis=0)
    tang /= np.linalg.norm(tang, axis=1)[:, None] + 1e-6
    # a flat brush held at a constant slant: strokes across it are thin
    nx = np.stack([-tang[:, 1], tang[:, 0]], 1)
    brush = 10.8 * S * (0.80 + 0.20 * np.abs(nx @ np.array([0.86, 0.5])))
    press = (0.70 + 0.30 * smooth(0, 0.12, f)) * (1 - 0.42 * smooth(0.78, 1.0, f))
    bristles = 21
    phase = rng.uniform(0, 1, bristles)
    carry = rng.uniform(0.55, 1.25, bristles) * load
    streak = ndimage.gaussian_filter1d(rng.normal(size=(bristles, n)), 16, axis=1) * 4.0
    for b in range(bristles):
        o = (b + 0.5) / bristles * 2 - 1
        for j in range(0, n, 2):
            wet = carry[b] - f[j] * 0.62 * (0.7 + 0.6 * abs(o)) + streak[b, j] * 0.13 * (1.4 - load)
            if wet < 0.14:
                continue
            r = (0.60 + 0.9 * min(wet, 1)) * S
            c0 = q[j] + nx[j] * o * brush[j] * press[j] * 0.5
            stamp(c0[0], c0[1], r, min(1, 0.55 + wet * 0.62), (clock + L * f[j] * 0.85) / total * END)
    # heavy starts and low ends run
    if load > 0.62:
        for _ in range(rng.integers(0, 3)):
            j = int(rng.choice([0.02, 0.08, 0.9, 0.98, 0.5]) * (n - 1))
            t0 = (clock + L * f[j]) / total * END
            drip(q[j, 0] + rng.normal(0, 4 * S), q[j, 1], rng.uniform(1.3, 2.5) * S, rng.uniform(16, 130) * S * load, t0 + 0.02, min(1, t0 + 0.24))
    load *= 1 - 0.55 * L / 0.35
    clock += L
cov = np.array(Image.fromarray(grey(cov)).resize((W, H), Image.LANCZOS)) / 255
when = when[::S, ::S]
idx = ndimage.distance_transform_edt(when > 1.5, return_distances=False, return_indices=True)  # carry the time past the edge of the paint
when = np.clip(when[tuple(idx)], 0, 1)

half = lambda a: np.array(Image.fromarray(grey(a)).resize((W // 2, H // 2), Image.LANCZOS)) / 255
sheet = np.vstack([crack, cov, np.hstack([half(rot), half(dirt)]), np.hstack([half(when), np.zeros((H // 2, W // 2))])])
path = os.path.join(OUT, 'mirror.webp')
Image.fromarray(grey(sheet)).convert('RGB').save(path, quality=52, method=6)
print('mirror.webp', sheet.shape[::-1], f'{os.path.getsize(path) / 1024:.1f} KB')
data = {
    'hit': [round(HIT[0] / SX, 4), round(HIT[1] / SY, 4)],
    'shards': [{'p': [round(float(v), 4) for v in (s / [SX, SY]).ravel()], 's': 2 if g else 1 if l else 0} for s, g, l in zip(shards, gone, loose) if g or l],
}
path = os.path.join(OUT, 'mirror.json')
with open(path, 'w') as fh:
    json.dump(data, fh, separators=(',', ':'))
print('mirror.json', f'{os.path.getsize(path) / 1024:.1f} KB')
