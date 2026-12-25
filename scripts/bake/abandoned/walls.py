"""How the veneer and the metal of floor -3 have aged -> src/assets/abandoned/walls.webp and grime.webp
python3 scripts/bake/abandoned/walls.py

walls.webp, two grey pictures one above the other, seamless from side to side (2.08 m wide, 2.45 m tall):
  peel   how far the glue has let go: above one half the veneer is gone
  stain  mid grey is clean; darker is water, tide marks and mould, lighter is bleached and dried out
grime.webp, four seamless grey pictures (two by two): corrosion, fine pits, runs of water, crazed glaze."""
import os
import numpy as np
from PIL import Image
from scipy import ndimage
from lib import OUT, spectral, smooth, grey

N = 1024
MX, MY = 2.08, 2.45
rng = np.random.default_rng(5)
yy, xx = np.mgrid[0:N, 0:N]
u, y = (xx + 0.5) / N, (1 - (yy + 0.5) / N) * MY  # metres above the floor


def runs(count, seed, spread=(1.0, 4.0), top=lambda r: 0.0, length=(0.2, 1.0), split=0.004):
    """Water running down: drops wander, slow, split, and leave most behind along their edges."""
    r = np.random.default_rng(seed)
    out = np.zeros((N, N))
    todo = [(r.uniform(0, N), top(r) * N, r.lognormal(np.log(spread[0]), 0.6), r.uniform(*length) * N, r.uniform(0.4, 1)) for _ in range(count)]
    while todo:
        x, y0, w, n, s = todo.pop()
        n = int(n)
        v = ndimage.gaussian_filter1d(r.normal(0, 1, n + 1), 14) * 0.9
        for j in range(n):
            yj = int(y0) + j
            if yj >= N:
                break
            x += v[j]
            k = smooth(1, 0.35, j / n) * s
            ww = min(w * (1 + 0.35 * np.sin(j * 0.05 + x * 0.1)), spread[1] * 2)
            a = np.arange(int(x - ww * 2 - 3), int(x + ww * 2 + 4))
            q = np.abs(a - x)
            out[yj, a % N] = np.maximum(out[yj, a % N], k * (0.45 * np.exp(-((q / ww) ** 2)) + 0.75 * np.exp(-(((q - ww * 1.2) / (0.8 + ww * 0.12)) ** 2))))
            if r.uniform() < split and w > 1.2 and n - j > 60:
                todo.append((x, yj, w * 0.6, (n - j) * r.uniform(0.3, 0.8), s * 0.8))
    return out


# ---------------------------------------------------------------- damp: rises from the floor, falls from the ceiling
big, mid = spectral(N, N, 1, 1.9, 1, 9), spectral(N, N, 2, 1.4, 4, 60)
fine = spectral(N, N, 3, 0.9, 20, 160)
damp = 0.95 * smooth(1.25, 0.05, y + 0.22 * big) + 0.62 * smooth(1.75, 2.45, y + 0.20 * mid)

# ---------------------------------------------------------------- peel
# veneer splits along the grain into tongues, and each tongue breaks off at its own height
lean = 0.010 * np.interp(np.arange(N), np.linspace(0, N, 9), rng.normal(size=9))[:, None] + 0.0012 * spectral(N, N, 7, 1.6, 3, 40)
edges = [0.0]
while edges[-1] < 1:
    edges.append(edges[-1] + rng.lognormal(np.log(0.020), 0.75))
edges = np.array(edges) / edges[-1]
wide = np.diff(edges)
at = (u + lean) % 1
which = np.clip(np.searchsorted(edges, at, side='right') - 1, 0, len(wide) - 1)
across = (at - edges[which]) / wide[which]  # 0..1 across the tongue
shift = ndimage.gaussian_filter1d(rng.normal(size=len(wide)), 0.7, mode='wrap') * 0.30
tip = rng.uniform(0.15, 0.85, len(wide))[which]
point = np.where(across < tip, 1 - across / tip, (across - tip) / (1 - tip))  # broken ends run to a point
form = spectral(N, N, 14, 2.0, 1, 7, 1.7, 0.8)
rows = np.clip(yy + (shift[which] + (point - 0.4) * np.minimum(wide[which] * 2.6, 0.09)) * N * 0.55, 0, N - 1)
peel = ndimage.map_coordinates(form, [rows, (edges[which] + wide[which] / 2) * N], order=1, mode='wrap')
lift = ndimage.map_coordinates(damp, [rows, (edges[which] + wide[which] / 2) * N], order=1, mode='wrap')
peel = 0.20 + 0.135 * peel + 0.27 * lift + rng.normal(0, 0.030, len(wide))[which] + 0.012 * fine
peel += 0.10 * smooth(0.035, 0.0, np.abs((u * 3 + 0.5) % 1 - 0.5) / 3)  # panel joints go first
peel = np.clip(peel, 0, 1)

# ---------------------------------------------------------------- stain
water = 0.58 * big + 0.22 * spectral(N, N, 15, 1.7, 3, 26) + 1.5 * (y / MY - 0.32)
stain = np.zeros((N, N))
for level, k, w in ((-0.62, 0.7, 0.14), (-0.18, 1.0, 0.16), (0.05, 0.5, 0.08), (0.46, 0.8, 0.16), (0.75, 0.35, 0.1), (1.9, 0.8, -0.16), (1.5, 0.45, -0.12)):
    # each flood leaves a dark rim where it stopped, fading back to where it came from
    s = (level - water) * np.sign(w)
    stain += k * np.where(s > 0, np.exp(-s / 0.022) * 0.75 + np.exp(-s / abs(w)) * 0.35 + 0.06, np.exp(s / 0.010) * 0.95)
drip = runs(30, 21, (2.6, 8), length=(0.2, 0.95), split=0.002) + 0.7 * runs(34, 22, (1.2, 4), top=lambda r: r.uniform(0, 0.5), length=(0.08, 0.5))
stain = 0.40 * np.clip(stain, 0, 1.6) + 0.34 * np.clip(drip, 0, 1.2) + 0.30 * smooth(0.7, 0.0, y + 0.15 * big)

# mould: specks crowd together where it stays wet, and join up
colony = spectral(N, N, 16, 1.2, 5, 40)
seat = 1.15 * damp + 0.45 * colony + 0.5 * stain - 1.35
mould = np.zeros((N, N))
for lo, hi, seed, k in ((60, 150, 17, 1.0), (24, 70, 18, 0.8)):
    speck = spectral(N, N, seed, 0.3, lo, hi)
    mould = np.maximum(mould, k * smooth(0.0, 0.7, speck - 2.0 + 1.5 * np.clip(seat, -1, 1.3)))
mould = np.clip(mould + 0.45 * smooth(0.1, 1.2, seat), 0, 1)
bleach = smooth(0.2, 1.8, 0.9 * mid - 0.8 * big) * smooth(0.35, 0.9, y) * smooth(2.4, 1.6, y)
salt = smooth(0.8, 1.6, 0.8 * colony + 2.2 * smooth(0.12, 0.0, np.abs(water + 0.14)) - 0.8 + 0.35 * fine)  # white bloom where the water dried
picture = 0.52 - 0.40 * np.clip(stain, 0, 1.0) - 0.34 * mould + 0.16 * bleach + 0.17 * salt * (1 - mould) + 0.008 * fine
picture = np.clip(picture, 0.02, 0.98)

sheet = np.vstack([peel, picture])
path = os.path.join(OUT, 'walls.webp')
Image.fromarray(grey(sheet)).convert('RGB').save(path, quality=42, method=6)
print('walls.webp', sheet.shape[::-1], f'{os.path.getsize(path) / 1024:.1f} KB')

# ---------------------------------------------------------------- grime: seamless both ways, for everything else
N = 512
rng = np.random.default_rng(9)
a, b, c = spectral(N, N, 31, 1.6, 2), spectral(N, N, 32, 1.0, 10, 90), spectral(N, N, 33, 1.3, 4, 60)
rust = 0.42 + 0.155 * a + 0.055 * b - 0.10 * np.abs(c)  # islands with lacy rims
yy, xx = np.mgrid[0:N, 0:N]


def cells(count, seed):
    """Distance to the nearest and second nearest of some scattered points, wrapped."""
    p = np.random.default_rng(seed).uniform(0, N, (count, 2))
    p = np.vstack([p + np.array([i, j]) * N for i in (-1, 0, 1) for j in (-1, 0, 1)])
    p = p[(p > -90).all(1) & (p < N + 90).all(1)]
    from scipy.spatial import cKDTree
    q = np.stack([yy + 0.5 + 4.5 * spectral(N, N, seed + 1, 1.5, 6, 30), xx + 0.5 + 4.5 * spectral(N, N, seed + 2, 1.5, 6, 30)], -1)
    d, _ = cKDTree(p).query(q.reshape(-1, 2), k=2)
    return d[:, 0].reshape(N, N), d[:, 1].reshape(N, N)


pits = 0.62 + 0.11 * spectral(N, N, 41, 0.7, 16, 80)
for count, seed, r0 in ((420, 51, 4.4), (1800, 52, 2.0)):
    d1, _ = cells(count, seed)
    keep = spectral(N, N, seed + 7, 1.2, 3) > -0.2
    pits -= 0.34 * smooth(r0, 0.4, d1) * keep
wet = np.zeros((N, N))
for s in range(70):
    x, y0, w, n, k = rng.uniform(0, N), rng.uniform(0, N), rng.lognormal(0.5, 0.6), int(rng.uniform(60, 420)), rng.uniform(0.3, 1)
    v = ndimage.gaussian_filter1d(rng.normal(0, 1, n), 16) * 0.35
    for j in range(n):
        x += v[j]
        q = np.arange(int(x - 14), int(x + 15))
        e = np.abs(q - x)
        yj = int(y0 + j) % N
        wet[yj, q % N] = np.maximum(wet[yj, q % N], k * smooth(1, 0.2, j / n) * smooth(0, 0.05, j / n) * (0.5 * np.exp(-((e / w) ** 2)) + 0.6 * np.exp(-(((e - 1.4 * w) / 0.9) ** 2))))
craze = np.ones((N, N))
for count, seed, w, k in ((34, 61, 1.5, 0.85), (190, 62, 0.9, 0.5)):
    d1, d2 = cells(count, seed)
    craze = np.minimum(craze, 1 - k * smooth(w + 0.9, w - 0.9, d2 - d1))
sheet = np.vstack([np.hstack([rust, pits]), np.hstack([np.clip(wet, 0, 1), craze])])
path = os.path.join(OUT, 'grime.webp')
Image.fromarray(grey(sheet)).convert('RGB').save(path, quality=38, method=6)
print('grime.webp', sheet.shape[::-1], f'{os.path.getsize(path) / 1024:.1f} KB')
