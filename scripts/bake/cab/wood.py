"""Walnut veneer for the walls of the car, and the marks that sixty years of hands and polish leave.

python3 scripts/bake/cab/wood.py [wood] [wear]      (needs numpy, scipy, Pillow)

wood.webp  two leaves of veneer side by side, each 0.68 m wide and 2.2 m tall; wraps from top to bottom.
wear.webp  grey, two tiles: left, a quarter metre of finger marks and wiped smears; right, 0.4 m of hairline scratches.
"""
import os, sys
import numpy as np
from PIL import Image
from lib import *

ROOT = os.path.abspath(f'{os.path.dirname(__file__)}/../../..')


def save(a, name, q):
    os.makedirs(f'{ROOT}/src/assets/cab', exist_ok=True)
    path = f'{ROOT}/src/assets/cab/{name}.webp'
    Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)).save(path, quality=q, method=6)
    print(name, os.path.getsize(path) // 1024, 'KB')


def leaf(seed, x0, d0, swing):
    """One leaf, sliced past the heart of the log: where the cut runs through the year rings at a shallow angle they open into arches."""
    W, H = 0.68, 2.2; r = np.random.default_rng(seed)
    y, x = np.mgrid[0:N, 0:N].astype(float) / N
    slow = lambda s, b=3.4, sy=3.0: field(b, seed * 10 + s, 1.0, sy, low=0.5)
    X = x * W; Y = y * H; t = 2 * np.pi * y
    # the heart wanders as the tree grew, and the saw does not follow it
    hx = x0 + 0.030 * np.sin(t + r.uniform(0, 6)) + 0.012 * np.sin(2 * t + r.uniform(0, 6))
    d = d0 + swing * (np.sin(t + r.uniform(0, 6)) + 0.35 * np.sin(2 * t + r.uniform(0, 6)))
    rad = np.hypot(X - hx + 0.010 * slow(1), d + 0.006 * slow(2)) + 0.0032 * slow(3) + 0.0010 * slow(4, 2.4, 9.0)
    # rings are not equally wide: read the radius through a crooked ruler
    rr = np.linspace(0, 1.2, 4096); g = np.cumsum(np.exp(0.42 * np.interp(rr, np.linspace(0, 1.2, 260), r.standard_normal(260)))); g /= g[-1]
    ring = np.interp(rad, rr, g) * 1.2 / 0.0115
    f = ring % 1.0; idx = np.floor(ring)
    late = smooth(0.25, 0.95, f) * (1 - smooth(0.955, 1.0, f))            # darkens through the year, then starts again
    strength = 0.35 + 0.65 * np.random.default_rng(seed + 1).random(4000)[(idx % 4000).astype(int)]
    late = blur(late * strength, 0.8)
    band = unit(slow(5, 3.0, 8.0))                                       # broad smoky streaks
    fibre = field(0.7, seed * 10 + 6, 1.0, 90.0); fibre2 = field(1.4, seed * 10 + 7, 1.0, 30.0)
    silk = unit(field(2.6, seed * 10 + 8, 4.0, 1.0, low=14))              # the faint ripple across the grain that moves with the light
    col = mix([0.188, 0.080, 0.031], [0.046, 0.0185, 0.0085], np.clip(late * 0.80 + 0.30 * smooth(0.55, 0.9, band), 0, 1))
    col = mix(col, [0.245, 0.112, 0.045], 0.5 * smooth(0.45, 0.1, band))
    col = col * (1 + 0.10 * fibre + 0.07 * fibre2 + 0.16 * (silk - 0.5))[..., None]
    # pores: short dark dashes, thickest where the ring begins
    p = field(0.2, seed * 10 + 9, 1.0, 16.0) + 1.1 * smooth(0.5, 0.0, f)
    col = col * (1 - 0.42 * smooth(1.7, 2.6, p))[..., None]
    return np.clip(col, 0, 1)


def wood():
    a = [leaf(11, 0.36, 0.055, 0.030), leaf(23, 0.10, 0.075, 0.034)]
    full = np.concatenate([v.reshape(N, N // 2, 2, 3).mean(2) for v in a], 1)
    save(srgb(full), 'wood', 62)


def wear():
    n = 512; r = np.random.default_rng(5); k = 2; m = n * k; out = np.zeros((m, m))
    yy, xx = np.mgrid[0:m, 0:m].astype(float); mm = 250.0 / m             # millimetres per pixel
    patch = unit(field(2.2, 301)); fine = unit(field(1.2, 302))
    def put(cx, cy, ang, w, h, seed, power, drag=0.0):
        dx = ((xx - cx + m / 2) % m - m / 2) * mm; dy = ((yy - cy + m / 2) % m - m / 2) * mm
        c, s = np.cos(ang), np.sin(ang); u, v = dx * c + dy * s, -dx * s + dy * c
        rs = np.random.default_rng(seed); wob = 1.6 * np.sin(u * 0.35 + rs.uniform(0, 6)) + 1.2 * np.sin(v * 0.28 + rs.uniform(0, 6))
        ridge = np.sin(2 * np.pi / 1.05 * (np.hypot(u * 1.15, (v - 2.0) * (0.75 if rs.random() < 0.6 else 0.45)) + wob * 0.5)) * 0.5 + 0.5
        inside = smooth(1.0, 0.72, np.hypot(u / w, np.where(v > 0, v / (h * (1 + drag)), v / h)))
        press = np.clip(0.35 + 1.1 * (np.roll(patch, seed * 37, (0, 1)) - 0.25), 0, 1)
        fade = 1 if drag == 0 else np.clip(1 - np.maximum(v, 0) / (h * (1 + drag)), 0, 1)
        return inside * press * power * fade * (0.42 + 0.58 * ridge * (1 if drag == 0 else 0.4))
    for i in range(7):                                                    # hands leave marks in groups
        cx, cy, a = r.uniform(0, m, 2).tolist() + [r.uniform(-0.6, 0.6)]
        for j in range(r.integers(1, 5)):
            ang = a + r.uniform(-0.15, 0.15); px = cx + (j * 21 + r.uniform(-3, 3)) / mm * np.cos(a); py = cy + (j * 21 * np.sin(a) + [0, -9, -7, 3][j] + r.uniform(-3, 3)) / mm
            out = np.maximum(out, put(px, py, ang, 7.5, 10.5, 40 + i * 5 + j, r.uniform(0.5, 1.0), drag=r.choice([0, 0, 0, 1.6])))
    # the cloth has been over it in arcs, and missed a little
    arcs = np.zeros((m, m))
    for i in range(5):
        cx, cy, rad = r.uniform(0, m), r.uniform(0, m), r.uniform(0.25, 0.6) * m
        dx = (xx - cx + m / 2) % m - m / 2; dy = (yy - cy + m / 2) % m - m / 2; q = np.hypot(dx, dy); th = np.arctan2(dy, dx)
        lines = np.interp((q * 0.5) % 256, np.arange(256), unit(field(1.0, 310 + i, n=256)[0], 1.5))
        arcs = np.maximum(arcs, smooth(34, 8, np.abs(q - rad * 0.7)) * lines * smooth(1.5, 0.5, np.abs(((th - r.uniform(0, 6) + np.pi) % (2 * np.pi)) - np.pi)))
    left = np.clip(out * 0.9 + arcs * 0.22 + 0.10 * smooth(0.5, 0.9, patch) * fine, 0, 1)
    # hairlines: most follow the cloth, a few were keys, rings and trolleys
    paths = []
    for i in range(420):
        x, y, a, L = r.uniform(0, m), r.uniform(0, m), r.normal(0.35, 0.7), r.gamma(2, 45); bend = r.normal(0, 0.25); w = 0.55 if i > 16 else 1.1
        pts = [(x + L * s * np.cos(a + bend * s), y + L * s * np.sin(a + bend * s), w) for s in np.linspace(0, 1, 6)]
        paths.append(pts)
    best, _, along, _ = strokes(paths, m); weight = np.interp(np.arange(4096), np.arange(4096), r.uniform(0.25, 1, 4096))
    right = np.exp(-(best * 0.9) ** 2) * (0.35 + 0.65 * unit(field(1.8, 320)))
    sheet = np.concatenate([half(left)[..., 0], half(right)[..., 0]], 1)
    save(sheet, 'wear', 45)


if __name__ == '__main__':
    todo = sys.argv[1:] or ['wood', 'wear']
    for t in todo: {'wood': wood, 'wear': wear}[t]()
