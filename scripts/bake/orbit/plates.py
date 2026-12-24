"""
Hull shielding and deck plate, as height fields: normals in red and green, tone in blue.

    PYTHONPATH=/tmp/bpyenv python3 scripts/bake/orbit/plates.py
"""
import os, sys
import numpy as np
from scipy import ndimage as ndi
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import earth as e

N = 1024


def tile_noise(cells, octaves, seed, gain=0.5, sx=1, sy=1):
    out = np.zeros((N, N), np.float32); rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:N, 0:N] / N
    for o in range(octaves):
        cy, cx = int(cells * sy * 2 ** o), int(cells * sx * 2 ** o)
        g = rng.standard_normal((max(cy, 2), max(cx, 2))).astype(np.float32)
        out += gain ** o * ndi.map_coordinates(g, [y * g.shape[0], x * g.shape[1]], order=3 if o < 3 else 1, mode='grid-wrap')
    return out


def pack(h, px, tone):
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / 2 / px; gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) / 2 / px
    n = np.stack([-gx, gy, np.ones_like(h)], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return np.dstack([n[..., 0] * 0.5 + 0.5, n[..., 1] * 0.5 + 0.5, np.clip(tone, 0, 1)])


def scratches(count, seed, length=60):
    from PIL import Image, ImageDraw
    rng = np.random.default_rng(seed); im = Image.new('L', (N, N)); d = ImageDraw.Draw(im)
    for _ in range(count):
        x, y = rng.uniform(0, N, 2); a = rng.normal(0, 0.5) + (rng.random() < 0.5) * np.pi / 2; l = rng.exponential(length)
        d.line([x, y, x + np.cos(a) * l, y + np.sin(a) * l], fill=int(rng.uniform(40, 200)))
    return np.asarray(im).astype(np.float32) / 255


def hull():
    """Two metres square: staggered shield panels, countersunk screws along every edge."""
    px = 2.0 / N; rng = np.random.default_rng(3)
    y, x = np.mgrid[0:N, 0:N].astype(np.float32)
    h = np.zeros((N, N), np.float32); tone = np.full((N, N), 0.9, np.float32)
    rects = [(0, 0, 640, 384), (640, 0, 384, 384), (0, 384, 384, 320), (384, 384, 640, 320), (0, 704, 512, 320), (512, 704, 256, 320), (768, 704, 256, 320)]
    for x0, y0, w, hh in rects:
        X, Y = (x - x0) % N, (y - y0) % N; inside = (X < w) & (Y < hh)
        d = np.minimum(np.minimum(X, w - 1 - X), np.minimum(Y, hh - 1 - Y))
        bulge = np.sin(np.clip(X / w, 0, 1) * np.pi) * np.sin(np.clip(Y / hh, 0, 1) * np.pi) * rng.uniform(-0.004, 0.005)
        p = np.clip((d - 2.5) / 3.0, 0, 1) * 0.0035 + bulge + rng.uniform(0, 0.0008)
        h = np.where(inside, p, h); tone = np.where(inside, rng.uniform(0.80, 0.96) * (1 - 0.72 * np.clip(1 - d / 3.2, 0, 1)), tone)
        for along, n, fx in [(w, round(w / 42), lambda t: (t, 13)), (w, round(w / 42), lambda t: (t, hh - 14)), (hh, round(hh / 42), lambda t: (13, t)), (hh, round(hh / 42), lambda t: (w - 14, t))]:
            for i in range(n):
                cx, cy = fx(13 + (along - 27) * i / (n - 1)); r = np.hypot(X - cx, Y - cy) * inside + 99 * ~inside
                m = np.clip(4.6 - r, 0, 1); h -= m * 0.0008 * (1 - 0.5 * np.clip(3.4 - r, 0, 1)); tone *= 1 - 0.45 * np.clip(1.4 - np.abs(r - 4.2), 0, 1) - 0.18 * np.clip(3.4 - r, 0, 1)
    s = scratches(130, 5)
    tone *= 1 + 0.035 * tile_noise(5, 5, 1) - 0.07 * np.clip(tile_noise(3, 5, 2, 0.6, 3, 0.7) - 0.7, 0, 1) - 0.12 * s
    h += tile_noise(24, 3, 7) * 0.00005
    e.save('hull', pack(h, px, tone), 80)


def deck():
    """1.2 metres square: a machined plate with lightening holes, raised rims for grip, and a bolted edge."""
    px = 1.2 / N; y, x = np.mgrid[0:N, 0:N].astype(np.float32)
    n = 12; s = N / n; row = np.floor(y / (s * 0.8571428)); rows = 14
    r = np.full((N, N), 99.0, np.float32)
    for dr in (-1, 0, 1):
        ry = np.clip(row + dr, -1, rows); cy = (ry + 0.5) * N / rows; off = (ry % 2) * 0.5
        cx = (np.round(x / s - 0.5 - off) + 0.5 + off) * s
        r = np.minimum(r, np.hypot((x - cx + N / 2) % N - N / 2, y - cy))
    d = np.minimum(np.minimum(x, N - 1 - x), np.minimum(y, N - 1 - y))
    field = np.clip((d - 46) / 2, 0, 1); hole = np.clip(20 - r, 0, 1) * field; rim = np.exp(-((r - 24) / 3.2) ** 2) * field
    h = rim * 0.0022 - hole * 0.004 + (1 - np.clip((d - 46) / 5, 0, 1)) * 0.0012 - np.clip(2.5 - d, 0, 1) * 0.003
    tone = 0.80 * (1 - 0.95 * hole) * (1 + 0.16 * rim) * (1 - 0.75 * np.clip(3.2 - d, 0, 1))
    for cx in np.linspace(24, N - 24, 9):
        for X, Y in [(cx, 24), (cx, N - 24), (24, cx), (N - 24, cx)]:
            q = np.hypot(x - X, y - Y); h += np.clip((11 - q) / 2, 0, 1) * 0.0028 - np.clip((5 - q) / 1.5, 0, 1) * 0.0028; tone *= 1 - 0.5 * np.clip(1.6 - np.abs(q - 11.5), 0, 1) - 0.45 * np.clip(5 - q, 0, 1)
    wear = np.clip(tile_noise(4, 5, 11, 0.6) * 0.5 + 0.3, 0, 1)
    tone *= 1 + 0.10 * wear * rim + 0.05 * tile_noise(6, 5, 12) + 0.10 * scratches(260, 9, 90)
    e.save('deck', pack(h, px, tone), 80)


if __name__ == '__main__':
    for step in sys.argv[1:] or ['hull', 'deck']: globals()[step]()
