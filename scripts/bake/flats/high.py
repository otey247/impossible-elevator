"""High ice clouds and the Milky Way of floor 9.
PYTHONPATH=/tmp/bpyenv python3 high.py <assetDir> [preview.png]
cirrus.webp, alto.webp: tiling 1536 maps of thickness. milky.webp: the band, unrolled."""
import sys
import numpy as np
from scipy.ndimage import map_coordinates, gaussian_filter
from scipy.spatial import cKDTree
from PIL import Image

N = 1536; K = N / 1024
def spec(seed, f, shape=(N, N)):
    r = np.random.default_rng(seed); ky, kx = np.meshgrid(np.fft.fftfreq(shape[0]) * shape[0], np.fft.fftfreq(shape[1]) * shape[1], indexing='ij')
    ky *= shape[1] / shape[0]; a = np.nan_to_num(f(kx, ky)); a[0, 0] = 0; n = np.fft.ifft2(np.fft.fft2(r.standard_normal(shape)) * a).real; return n / n.std()
band = lambda lo, hi, p=-1.5: (lambda x, y: np.where((k := np.hypot(x, y)) > 0, (k + 1e-9) ** p, 0) * np.exp(-(k / hi) ** 4) * (1 - np.exp(-(k / lo) ** 4)))
gy, gx = np.meshgrid(np.arange(N), np.arange(N), indexing='ij')
def warp(a, dx, dy): return map_coordinates(a, [gy + dy, gx + dx], order=1, mode='grid-wrap')
step = lambda a, b, x: (t := np.clip((x - a) / (b - a), 0, 1)) * t * (3 - 2 * t)

# cirrus: ice falling out of small heads and combed into long hooked tails
flow_x, flow_y = spec(1, band(1, 5)), spec(2, band(1, 5))
fib = spec(3, lambda x, y: (np.hypot(x * 9, y) + 3.) ** -1.15 * np.exp(-(np.hypot(x * 3, y) / 420) ** 2))
fine = spec(4, lambda x, y: (np.hypot(x * 16, y) + 20.) ** -.7 * np.exp(-(np.hypot(x * 4, y) / 480) ** 2))
fib = warp(fib, flow_x * 34 * K, flow_y * 30 * K); fine = warp(fine, flow_x * 34 * K, flow_y * 30 * K)
tuft = warp(spec(5, band(2, 14, -1.2)), flow_x * 40 * K, flow_y * 40 * K); veil = spec(6, band(1, 4))
ci = np.clip((fib * .62 + fine * .30 + tuft * .50 + veil * .62 + .55) / 3.6, 0, 1) ** 1.7
ci = np.clip(ci + .07 * step(-.6, 1.8, veil), 0, 1)

# altocumulus: a rippled sheet broken into rows of small rolls, thick in the middle of each patch
r = np.random.default_rng(8); M = 92; iy, ix = np.meshgrid(np.arange(M), np.arange(M), indexing='ij')
p = np.stack([(iy + .5 + (r.random((M, M)) - .5) * .8), (ix + .5 * (iy % 2) + (r.random((M, M)) - .5) * .8)], -1).reshape(-1, 2) / M * N; size = (.50 + .42 * r.random(M * M)) * N / M
big, small = spec(11, band(1, 8)), spec(12, band(1, 8)); rag, rag2 = spec(15, band(20, 200, -1.3)), spec(17, band(20, 200, -1.3)); patch = spec(16, band(1, 5, -1.2))
q = np.stack([gy + big * 24 * K + rag * 2.4 * K, gx + small * 24 * K + rag2 * 2.4 * K], -1) % N
d, i = cKDTree(p % N, boxsize=N).query(q, k=3, workers=2)
puff = np.sqrt(np.clip(1 - (d / size[i]) ** 2, 0, 1)); puff = 1 - (1 - puff[..., 0]) * (1 - .55 * puff[..., 1]) * (1 - .4 * puff[..., 2])
row = .5 + .5 * np.sin((gy * 15 + gx * 5) / N * 2 * np.pi + big * 1.9)
m = step(-.1, 2.1, patch + .40 * small); ac = np.clip(puff * (.34 + .70 * m) + .20 * row * m + .07 * rag - (.40 - .16 * m), 0, 1) * step(.0, .40, m)
ac = np.clip(gaussian_filter(ac, .9, mode='wrap') * 1.15, 0, 1)
for n, a in (('cirrus', ci), ('alto', ac)): Image.fromarray(np.uint8(a * 255)).save(f'{sys.argv[1]}/{n}.webp', quality=62, method=6)

# Milky Way: along x 200 degrees, across y +-24 degrees; brightness only, the shader colours it
W, H = 1024, 256; s = (H, W)
y = np.linspace(-1, 1, H)[:, None]; x = np.linspace(0, 1, W)[None]
def tile(a): return a  # the ends fade out below the horizon, no wrap needed
big, mid, sm = spec(21, band(2, 14, -1.4), s), spec(22, band(8, 60, -1.3), s), spec(23, band(30, 240, -1.0), s)
yy = y + .05 * np.sin(x * 7) + .05 * big
core = np.exp(-((x - .42) / .13) ** 2)
glow = np.exp(-(yy / (.26 + .14 * core)) ** 2) * (.55 + .75 * core) + .16 * np.exp(-(yy / .62) ** 2)
glow *= 1 + .22 * mid + .14 * sm
d = yy - .03 - .05 * np.sin(x * 11 + 1); n = mid * .55 + big * .45 + sm * .4; dust = np.exp(-(d / (.10 + .05 * core)) ** 2) * (.5 + .5 * np.tanh(n * 1.1 + .1)) + .45 * np.exp(-(yy / .3) ** 2) * (.5 + .5 * np.tanh(n * 1.6 - 1.5))
mw = np.clip(glow * np.exp(-2.1 * dust), 0, 2) * (1 - np.abs(y) ** 6)
mw += np.clip(np.random.default_rng(4).standard_normal(s) - 2.6, 0, 1) * .5 * np.exp(-(yy / .4) ** 2)
Image.fromarray(np.uint8(np.clip(mw / 1.5, 0, 1) ** .7 * 255)).save(sys.argv[1] + '/milky.webp', quality=66, method=6)
if len(sys.argv) > 2:
    Image.fromarray(np.uint8(np.concatenate([np.concatenate([ci, ac], 1), np.pad(np.repeat(np.clip(mw / 1.5, 0, 1) ** .7, 2, 1), ((0, 0), (0, 0)))]) * 255)).save(sys.argv[2])
