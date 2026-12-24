"""Light patterns for The Deep, one tile: R sharp caustic net, G broad shafts, B soft cloudy noise.
   PYTHONPATH=/tmp/bpyenv python3 scripts/bake/deep/caustics.py [out.webp]"""
import sys, numpy as np
from scipy.ndimage import gaussian_filter
from PIL import Image

N = 512
rng = np.random.default_rng(12)
TAU = np.pi * 2


def surface_gradient(res, waves):
    t = (np.arange(res) + 0.5) / res
    x, y = np.meshgrid(t, t)
    gx = np.zeros_like(x); gy = np.zeros_like(x)
    for kx, ky, a, ph in waves:
        c = np.cos(TAU * (kx * x + ky * y) + ph) * a
        gx += c * kx; gy += c * ky
    return x, y, gx, gy


def photons(waves, focus, over=6):
    """Bend a sheet of light through a wavy, periodic surface and count where it lands."""
    x, y, gx, gy = surface_gradient(N * over, waves)
    u = ((x - gx * focus) * N) % N; v = ((y - gy * focus) * N) % N
    iu = np.floor(u).astype(int); iv = np.floor(v).astype(int); fu = u - iu; fv = v - iv
    acc = np.zeros(N * N)
    for du, dv, w in ((0, 0, (1 - fu) * (1 - fv)), (1, 0, fu * (1 - fv)), (0, 1, (1 - fu) * fv), (1, 1, fu * fv)):
        acc += np.bincount((((iv + dv) % N) * N + (iu + du) % N).ravel(), w.ravel(), N * N)
    return acc.reshape(N, N) / over ** 2


def waves(kmin, kmax, n, slope):
    out = []
    while len(out) < n:
        kx, ky = rng.integers(-kmax, kmax + 1, 2); k = np.hypot(kx, ky)
        if not kmin <= k <= kmax: continue
        out.append((kx, ky, k ** -slope * rng.uniform(0.5, 1.2), rng.uniform(0, TAU)))
    return out


net = photons(waves(3, 11, 34, 2.2), 0.030)
broad = photons(waves(2, 7, 22, 2.0), 0.045)
shaft = gaussian_filter(broad, 5, mode='wrap')
shaft = (shaft - np.percentile(shaft, 12)) / (np.percentile(shaft, 99.3) - np.percentile(shaft, 12))
shaft = np.clip(shaft, 0, 1) ** 1.35
noise = sum(gaussian_filter(rng.standard_normal((N, N)), s, mode='wrap') * s for s in (6, 13, 28, 52))
noise = (noise - noise.min()) / np.ptp(noise)
print('net mean', net.mean(), 'p50', np.median(net), 'p99', np.percentile(net, 99), 'shaft mean', shaft.mean())
img = np.stack([np.clip(net / 5.0, 0, 1) ** 0.5, shaft, noise], -1)
out = sys.argv[1] if len(sys.argv) > 1 else 'src/assets/deep/light.webp'
Image.fromarray((img * 255 + 0.5).astype(np.uint8)).save(out, quality=92, method=6)
