"""Salt crust of floor 9: a tiling height map (10 m, 2048 px) of polygons with raised, crumbling ridges.
PYTHONPATH=/tmp/bpyenv python3 salt.py <out.webp>"""
import sys
import numpy as np
from scipy.spatial import cKDTree
from PIL import Image

N, L = 2048, 10.0
rng = np.random.default_rng(9)

def noise(lo, hi, slope=-1.0, seed=0):
    """Periodic noise holding wavelengths lo..hi metres, unit deviation."""
    r = np.random.default_rng(seed); f = np.fft.fftfreq(N, L / N); k = np.hypot(*np.meshgrid(f, f)); k[0, 0] = 1e-6
    a = k ** slope * np.exp(-(k * lo * .8) ** 4) * (1 - np.exp(-(k * hi * 1.2) ** 4))
    n = np.fft.ifft2(np.fft.fft2(r.standard_normal((N, N))) * a).real
    return (n - n.mean()) / n.std()

g = (np.arange(N) + .5) / N * L
X, Y = np.meshgrid(g, g)

def cells(count, warp, seed):
    """Distance in metres to the nearest border between cells, and a random value per cell."""
    r = np.random.default_rng(seed); p = r.random((count, 2)) * L
    for _ in range(6):  # push points apart so that no cell is a sliver
        t = cKDTree(p, boxsize=L); d, i = t.query(p, k=5); v = p[:, None] - p[i[:, 1:]]; v -= L * np.round(v / L)
        p = (p + (v / (d[:, 1:, None] ** 2 + 1e-3)).sum(1) * .035 * (L * L / count)) % L
    x = X + warp * noise(.25, 2.2, -1.4, seed + 1) + warp * .22 * noise(.04, .22, -1, seed + 5); y = Y + warp * noise(.25, 2.2, -1.4, seed + 2) + warp * .22 * noise(.04, .22, -1, seed + 6)
    q = np.stack([x, y], -1) % L; d, i = cKDTree(p, boxsize=L).query(q, k=6, workers=2)
    a = p[i[..., 0]]; e = np.full((N, N), 9.)
    for k in range(1, 6):
        b = p[i[..., k]]; ab = b - a; ab -= L * np.round(ab / L); qa = q - a; qa -= L * np.round(qa / L); l = np.hypot(ab[..., 0], ab[..., 1])
        e = np.minimum(e, l / 2 - (qa * ab).sum(-1) / l)
    return e, r.random(count)[i[..., 0]]

e, cid = cells(74, .055, 3)
e2, cid2 = cells(620, .035, 8)
grain = noise(.004, .03, -.4, 21); lumps = noise(.02, .12, -1, 22); broad = noise(.4, 3, -1.2, 23); patchy = noise(.5, 2.5, -1, 24)
w = np.clip(.030 + .011 * noise(.12, .8, -1, 25) + .006 * lumps, .012, .07)
crest = np.exp(-(e / w) ** 1.6) * np.clip(.82 + .30 * noise(.1, .7, -1, 26), .2, 1.4)
slab = np.exp(-(e / .16) ** 1.3)                                    # plates tilt up toward the ridge
split = np.exp(-(e / .0045) ** 2) * (noise(.1, .6, -1, 27) > -.1)     # a hairline runs along the crest
fine = np.exp(-(e2 / .010) ** 1.5) * np.clip(patchy * .6 + .15, 0, 1)
h = .62 * crest + .16 * slab + .13 * fine + .035 * broad + (cid - .5) * .05
h += (.020 + .075 * crest) * grain + (.022 + .10 * crest) * lumps - .22 * split * crest
h = np.clip((h + .16) / 1.12, 0, 1)
print('height', h.min(), h.mean(), h.max())
Image.fromarray(np.uint8(h * 255 + rng.random((N, N)))).save(sys.argv[1], quality=int(sys.argv[2]) if len(sys.argv) > 2 else 72, method=6)
if len(sys.argv) > 3:
    dy, dx = np.gradient(h * 10); sh = np.clip(.5 - dx * .8 - dy * .4, 0, 1); Image.fromarray(np.uint8(np.concatenate([h, sh], 1)[::2, ::2] * 255)).save(sys.argv[3])
