"""The copper on the barque's bottom, a tile 4.8 m long and 2.8 m high: overlapping dented sheets, nailed at the edges.

  python3 copper.py <assets>
Writes copper.webp: R, G slope along the hull and up it, B how far the metal has turned (bare, brown, green, crusted).
"""
import sys, os, numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
N = 1024; OUT = 768; LX, LY = 4.8, 2.8; NX, NY = 4, 8
rng = np.random.default_rng(17); Y, X = np.mgrid[0:N, 0:N] / N
sm = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
def noise(fx, fy, seed):   # tiling value noise
    g = np.random.default_rng(seed).random((fy, fx)); g = np.pad(g, ((0, 1), (0, 1)), mode='wrap'); u, v = X * fx, Y * fy; i, j = u.astype(int), v.astype(int); f, h = u - i, v - j; f, h = f * f * (3 - 2 * f), h * h * (3 - 2 * h)
    return (g[j, i] * (1 - f) + g[j, i + 1] * f) * (1 - h) + (g[j + 1, i] * (1 - f) + g[j + 1, i + 1] * f) * h
fbm = lambda fx, fy, seed, o=4: sum(noise(fx << k, fy << k, seed + k) * .5 ** (k + 1) for k in range(o)) / (1 - .5 ** o)
wob = (fbm(5, 5, 3) - .5) * .010; y = (Y + wob) % 1 * NY; row = np.floor(y).astype(int) % NY; x = ((X + (fbm(4, 6, 9) - .5) * .006) * NX + .5 * (row % 2) + .13 * np.sin(row * 2.4)) % NX; col = np.floor(x).astype(int) % NX
fx, fy = x % 1, y % 1; ID = row * NX + col; dx, dy = np.minimum(fx, 1 - fx) * LX / NX, np.minimum(fy, 1 - fy) * LY / NY   # metres to the edge of the sheet
r = rng.random((NX * NY, 6)); tilt = lambda k: r[ID, k] - .5
h = .0022 * tilt(0) + .010 * (fx - .5) * tilt(1) + .006 * (fy - .5) * tilt(2)                                    # each lies a little askew
h += .0045 * (1 - fy) * sm(0, .02, dy) * .6 - .0040 * np.exp(-(np.minimum(dx, dy) / .0045) ** 2)               # lapped like slates, dark at the seam
h += .010 * (fbm(9, 6, 21) - .5) + .0045 * (fbm(26, 16, 31, 3) - .5)                                            # dents of a hard life
for _ in range(70):   # knocks from ice: long scores and round bruises
    cx, cy, a, L, w, d = rng.random(), rng.random(), rng.normal(0, .25), rng.uniform(.05, .5), rng.uniform(.004, .018), rng.uniform(.001, .005)
    u = ((X - cx + .5) % 1 - .5) * LX; v = ((Y - cy + .5) % 1 - .5) * LY; s, t = u * np.cos(a) + v * np.sin(a), v * np.cos(a) - u * np.sin(a); h -= d * np.exp(-(t / w) ** 2 - (s / L) ** 4)
near = np.minimum(np.abs(dx - .022), np.abs(dy - .022)); along = np.where(np.abs(dx - .022) < np.abs(dy - .022), fy * LY / NY, fx * LX / NX); nail = np.exp(-((near / .008) ** 2 + (((along / .045 + .5) % 1 - .5) * .045 / .008) ** 2) ** 2)
h += .0022 * nail
gone = (fbm(6, 5, 41) + .25 * tilt(3)) > .735; h = np.where(gone, h - .004 + .003 * noise(90, 6, 5), h)            # sheets torn away, planks under them
streak = fbm(40, 3, 51, 3); turn = .42 + .50 * tilt(4) * .6 + .55 * (fbm(5, 4, 61) - .5) + .40 * (streak - .5) - .25 * nail + .30 * np.exp(-(np.minimum(dx, dy) / .02) ** 2)
crust = sm(.60, .74, fbm(12, 8, 71) + .15 * (streak - .5)); spots = noise(170, 100, 81) * noise(120, 70, 82); h += crust * .009 * sm(.22, .5, spots); turn = np.where(gone, .02, np.clip(turn, .08, .80)); turn = turn * (1 - crust) + crust * (.86 + .14 * sm(.2, .5, spots))
gy, gx = np.gradient(gaussian_filter(h, 1.1, mode='wrap')); im = np.stack([gx / (LX / N), gy / (LY / N)], -1) * 1.9
a = np.concatenate([np.clip(im * .5 + .5, 0, 1), np.clip(turn, 0, 1)[..., None]], -1); a = np.stack([np.asarray(Image.fromarray(c.astype(np.float32)).resize((OUT, OUT), Image.BOX)) for c in np.moveaxis(a, -1, 0)], -1)
p = os.path.join(sys.argv[1], 'copper.webp'); Image.fromarray((a * 255 + .5).astype(np.uint8)).save(p, quality=50, method=6); print('copper.webp', os.path.getsize(p))
