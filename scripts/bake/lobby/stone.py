"""
The stones and the wood of the lobby, each a picture that repeats: src/assets/lobby/{nero,veins,travertine,ebony,onyx}.webp
Python 3 with numpy, scipy and Pillow: python3 scripts/bake/lobby/stone.py [name ...]
"""
import os, sys
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter

OUT = os.path.join(os.path.dirname(__file__), '../../../src/assets/lobby')


def noise(w, h, fx, fy, seed, octaves=5, gain=0.5):
    """Smooth noise that repeats: fx, fy waves across the picture in the first octave."""
    r = np.random.default_rng(seed); out = np.zeros((h, w)); a = 1; total = 0
    for _ in range(octaves):
        g = r.random((fy, fx)); y, x = np.arange(h) / h * fy, np.arange(w) / w * fx
        y0, x0 = y.astype(int), x.astype(int); v, u = (y - y0)[:, None], (x - x0)[None]; u, v = u * u * (3 - 2 * u), v * v * (3 - 2 * v)
        at = lambda j, i: g[np.ix_(j % fy, i % fx)]
        out += a * ((at(y0, x0) * (1 - u) + at(y0, x0 + 1) * u) * (1 - v) + (at(y0 + 1, x0) * (1 - u) + at(y0 + 1, x0 + 1) * u) * v)
        total += a; a *= gain; fx *= 2; fy *= 2
    return out / total


def warped(img, dx, dy):
    h, w = img.shape; y, x = np.mgrid[0:h, 0:w]
    return img[(y + dy).astype(int) % h, (x + dx).astype(int) % w]


def veins(size, seed, count, heading, wander, width, branches):
    """Cracks filled with calcite: long wandering lines that swell, thin out and fork at shallow angles."""
    r = np.random.default_rng(seed); S = size * 2; im = Image.new('L', (S * 3, S * 3)); d = ImageDraw.Draw(im); lines = []

    def walk(x, y, a, n, w, depth):
        a0 = a; swell = r.random() * 6
        for i in range(n):
            a += r.normal(0, wander) + (a0 - a) * 0.05; nx, ny = x + np.cos(a) * S / 150, y + np.sin(a) * S / 150
            k = w * (0.35 + 0.65 * np.sin(i * 0.05 + swell) ** 2) * min(1, i / 12, (n - i) / 25)
            lines.append((x, y, nx, ny, k, depth))
            if depth < 2 and r.random() < branches: walk(nx, ny, a + r.choice([-1, 1]) * (0.25 + r.random() * 0.5), int(n * (0.2 + 0.3 * r.random())), w * 0.45, depth + 1)
            x, y = nx, ny

    for _ in range(count): walk(r.random() * S, r.random() * S, heading + r.normal(0, 0.35), int(150 + r.random() * 260), width * (0.25 + 1.9 * r.random() ** 2.5), 0)
    core = np.zeros((S, S))
    for level in range(3):
        im.paste(0, (0, 0, S * 3, S * 3))
        for x, y, nx, ny, k, depth in lines:
            if depth != level or k <= 0.05: continue
            v = int(255 * min(1, 0.25 + k * 0.45) * (1 - 0.3 * depth))
            for ox in range(3):
                for oy in range(3): d.line((x % S + ox * S, y % S + oy * S, x % S + nx - x + ox * S, y % S + ny - y + oy * S), fill=v, width=max(1, int(round(k * 2))))
        core = np.maximum(core, np.asarray(im)[S:2 * S, S:2 * S] / 255)
    wob = warped(core, 9 * (noise(S, S, 24, 24, seed + 1, 3) - 0.5) * size / 512, 9 * (noise(S, S, 24, 24, seed + 2, 3) - 0.5) * size / 512)
    fine = wob.reshape(size, 2, size, 2).mean((1, 3)); soft = lambda s: gaussian_filter(fine, s * size / 1024, mode='wrap')
    return np.clip(soft(0.6) * 0.95 + soft(4) * 0.45 + soft(16) * 0.5, 0, 1)


def nero():
    s = 1024; v = veins(s, 3, 15, 0.75, 0.13, 2.6, 0.012); cloud = noise(s, s, 5, 5, 8); pit = noise(s, s, 128, 128, 9, 2)
    c = 0.0040 + 0.006 * np.clip(cloud - 0.42, 0, 1) ** 1.2 * 6 + 0.0012 * pit + 0.21 * v ** 1.5 * (0.5 + 0.7 * noise(s, s, 7, 7, 12))
    return np.stack([c, c * 0.97, c * 0.93 + 0.0006], 2), 80


def veinmask():
    s = 512; v = veins(s, 5, 9, 0.7, 0.12, 2.2, 0.010) + 0.10 * noise(s, s, 5, 5, 15); return np.clip(v, 0, 1) ** 2.2, 78


def travertine():
    s = 512; bands = noise(s, s, 2, 22, 11, 5); bands = warped(bands, 0 * bands, 10 * (noise(s, s, 3, 3, 4) - 0.5)); cl = noise(s, s, 8, 8, 12, 4); t = np.clip((bands * 0.7 + cl * 0.3 - 0.5) * 1.6 + 0.5, 0, 1)
    holes = noise(s, s, 26, 90, 17, 3); holes = np.clip((holes - 0.655) * 14, 0, 1) * np.clip((noise(s, s, 3, 12, 18, 2) - 0.38) * 5, 0, 1); lip = np.clip(np.roll(holes, 2, 0) - holes, 0, 1)
    c = np.array([176, 156, 120]) + t[..., None] * np.array([46, 41, 36]); c = c * (1 - 0.22 * gaussian_filter(holes, 0.7, mode='wrap')[..., None]) + lip[..., None] * 8
    return (np.clip(c, 0, 255) / 255) ** 2.2, 72


def ebony():
    s = 512; y, x = np.mgrid[0:s, 0:s] / s; w = noise(s, s, 3, 1, 21, 4) * 2.4; t = (np.sin((x * 18 + w) * 2 * np.pi) * 0.5 + 0.5) ** 2.2 * 0.75 + (np.sin((x * 61 + w * 1.7) * 2 * np.pi) * 0.5 + 0.5) * 0.15 + noise(s, s, 256, 5, 22, 1) * 0.16
    t *= 0.75 + 0.5 * noise(s, s, 6, 2, 23, 3); pores = np.clip((noise(s, s, 200, 24, 24, 1) - 0.72) * 5, 0, 1)
    return (np.clip((np.array([18, 11, 7]) + t[..., None] * np.array([94, 56, 29])) * (1 - 0.5 * pores[..., None]), 0, 255) / 255) ** 2.2, 72


def onyx():
    s = 512; q = noise(s, s, 3, 3, 31, 4); r = noise(s, s, 4, 4, 32, 4); r = warped(r, (q - 0.5) * 300, (noise(s, s, 3, 3, 33, 4) - 0.5) * 300); y, x = np.mgrid[0:s, 0:s] / s
    t = (np.sin((r * 11 + np.sin(y * 2 * np.pi) * 0.3) * np.pi) * 0.5 + 0.5) ** 1.6 * 0.75 + noise(s, s, 24, 24, 34, 3) * 0.35
    return (np.clip(np.array([150, 104, 52]) + t[..., None] * np.array([100, 105, 90]), 0, 255) / 255) ** 2.2, 72


ALL = {'nero': nero, 'veins': veinmask, 'travertine': travertine, 'ebony': ebony, 'onyx': onyx}
for name in sys.argv[1:] or ALL:
    lin, q = ALL[name](); path = os.path.join(OUT, name + '.webp')
    srgb = np.where(lin < 0.0031308, lin * 12.92, 1.055 * np.maximum(lin, 1e-9) ** (1 / 2.4) - 0.055)
    Image.fromarray((np.clip(srgb, 0, 1) * 255 + 0.5).astype(np.uint8)).convert('RGB').save(path, quality=q, method=6)
    print(name, os.path.getsize(path))
