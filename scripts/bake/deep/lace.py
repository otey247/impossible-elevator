"""Fine living patterns for The Deep.
   lace.webp   1024x640 mask: two sea fans grown by space colonisation, and a feather-star arm along the bottom
   detail.webp 512x512 tile: R polyps, G brain-coral meanders, B fur
   PYTHONPATH=/tmp/bpyenv python3 scripts/bake/deep/lace.py"""
import numpy as np
from scipy.ndimage import gaussian_filter
from scipy.spatial import cKDTree
from PIL import Image, ImageDraw

rng = np.random.default_rng(8)
SS = 3


def fan(seed, n=5200, step=0.009, kill=0.0125, reach=0.075, lobes=3):
    """A flat fan: branches reach for scattered food, and thicken by what they carry."""
    g = np.random.default_rng(seed)
    pts = []
    while len(pts) < n:
        p = g.uniform((-0.5, 0.05), (0.5, 0.98)); a = np.arctan2(p[0], p[1] - 0.02); r = np.hypot(p[0], p[1] - 0.02)
        edge = 0.93 * np.cos(a * 0.72) ** 0.5 * (0.90 + 0.09 * np.cos(a * lobes * 2 + seed) + 0.04 * np.cos(a * 11 + seed)) if abs(a) < 1.45 else 0
        if r < edge: pts.append(p)
    food = np.array(pts); P = [np.array([0, 0.0])]; par = [-1]
    for i in range(9): P.append(P[-1] + [0.002 * np.sin(i), step]); par.append(len(P) - 2)
    alive = np.ones(len(food), bool)
    for _ in range(330):
        if not alive.any(): break
        T = cKDTree(np.array(P)); d, i = T.query(food[alive]); near = d < (reach if _ > 30 else 1.0)
        f = food[alive][near]; i = i[near]
        if not len(f): break
        pull = {}
        for q, k in zip(f, i): v = q - P[k]; pull[k] = pull.get(k, 0) + v / (np.linalg.norm(v) + 1e-9)
        for k, v in pull.items():
            v = v / (np.linalg.norm(v) + 1e-9) + g.standard_normal(2) * 0.22; q = P[k] + v / np.linalg.norm(v) * step
            P.append(q); par.append(k)
        d, _i = cKDTree(np.array(P)).query(food); alive &= d > kill
    P = np.array(P); load = np.ones(len(P))
    for k in range(len(P) - 1, 0, -1): load[par[k]] += load[k]
    return P, np.array(par), load


def draw_fan(img, seed, x0, size, lobes):
    P, par, load = fan(seed, lobes=lobes); d = ImageDraw.Draw(img)
    to = lambda p: ((x0 + 0.5 * size + p[0] * size * 0.97) * SS, (size - p[1] * size) * SS)
    for k in range(1, len(P)):
        w = (0.8 + 0.30 * load[k] ** 0.46) * SS; a, b = to(P[par[k]]), to(P[k])
        d.line([a, b], fill=255, width=max(1, int(round(w)))); r = w / 2; d.ellipse([b[0] - r, b[1] - r, b[0] + r, b[1] + r], fill=255)
    # cross-links make the net
    T = cKDTree(P)
    for a, b in T.query_pairs(0.02):
        if abs(a - b) > 12 and rng.random() < 0.10: d.line([to(P[a]), to(P[b])], fill=255, width=SS)
    print('fan', seed, len(P))


W, H = 1024, 640
img = Image.new('L', (W * SS, H * SS)); draw_fan(img, 1, 0, 512, 3); draw_fan(img, 2, 512, 512, 2)
d = ImageDraw.Draw(img); y0 = 576
d.line([(0, y0 * SS), (W * SS, y0 * SS)], fill=255, width=7 * SS)
for i in range(150):
    t = i / 150; x = t * W; L = 58 * min(1, t * 9 + 0.15) * min(1, (1 - t) * 3.2 + 0.05) * rng.uniform(0.86, 1)
    for s in (-1, 1):
        p = [(x + (k / 6) ** 1.3 * L * 0.55, y0 + s * L * np.sin(k / 6 * 1.35)) for k in range(7)]
        for k in range(6): d.line([(p[k][0] * SS, p[k][1] * SS), (p[k + 1][0] * SS, p[k + 1][1] * SS)], fill=255, width=int((3.2 - 0.25 * k) * SS))
img.resize((W, H), Image.LANCZOS).save('src/assets/deep/lace.webp', quality=62, method=6)

# ---- detail tile ----
N = 512
pts = []
while len(pts) < 1500: # evenly spread polyps
    c = rng.uniform(0, 1, (12, 2))
    if pts: dd = np.abs(c[:, None] - np.array(pts)[None]); dd = np.minimum(dd, 1 - dd); c = c[np.argmax(np.hypot(dd[..., 0], dd[..., 1]).min(1))]
    else: c = c[0]
    pts.append(c)
pts = np.array(pts); P = np.concatenate([pts + [i, j] for i in (-1, 0, 1) for j in (-1, 0, 1)])
X, Y = np.meshgrid((np.arange(N) + .5) / N, (np.arange(N) + .5) / N); dist, _ = cKDTree(P).query(np.stack([X, Y], -1).reshape(-1, 2)); dist = dist.reshape(N, N) * np.sqrt(1500)
polyp = np.clip(1 - (dist / 0.52) ** 2, 0, 1) ** 0.7 - 0.55 * np.exp(-(dist / 0.17) ** 2)
M = 256; U = np.ones((M, M)); V = np.zeros((M, M)); V[rng.random((M, M)) < 0.03] = 0.6; V = gaussian_filter(V, 1.5, mode='wrap') * 3; U -= V * 0.5
lap = lambda a: 0.2 * (np.roll(a, 1, 0) + np.roll(a, -1, 0) + np.roll(a, 1, 1) + np.roll(a, -1, 1)) + 0.05 * (np.roll(a, (1, 1), (0, 1)) + np.roll(a, (1, -1), (0, 1)) + np.roll(a, (-1, 1), (0, 1)) + np.roll(a, (-1, -1), (0, 1))) - a
for _ in range(9000): r = U * V * V; U += 1.0 * lap(U) - r + 0.0545 * (1 - U); V += 0.5 * lap(V) + r - (0.0545 + 0.062) * V
m = (V - np.percentile(V, 4)) / (np.percentile(V, 96) - np.percentile(V, 4)); m = np.clip(m, 0, 1)
m = np.asarray(Image.fromarray((np.tile(m, (3, 3)) * 255).astype(np.uint8)).resize((N * 3, N * 3), Image.BICUBIC), float)[N:2 * N, N:2 * N] / 255
fur = gaussian_filter(rng.standard_normal((N, N)), (1.0, 1.0), mode='wrap') + 2.2 * gaussian_filter(rng.standard_normal((N, N)), 2.6, mode='wrap'); fur = np.clip(0.5 + fur / fur.std() * 0.2, 0, 1)
Image.fromarray((np.stack([np.clip(polyp, 0, 1), m, fur], -1) * 255 + .5).astype(np.uint8)).save('src/assets/deep/detail.webp', quality=66, method=6)
