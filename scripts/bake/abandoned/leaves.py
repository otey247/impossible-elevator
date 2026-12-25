"""Ivy for floor -3, alive, ailing and dead -> src/assets/abandoned/leaves.webp (4 x 2 leaves, stalk at the bottom)
python3 scripts/bake/abandoned/leaves.py"""
import os
import numpy as np
from PIL import Image
from scipy import ndimage
from lib import OUT, spectral, smooth, grey

C, S = 256, 2
N = C * S
yy, xx = np.mgrid[0:N, 0:N]
X, Y = (xx + 0.5) / N * 2 - 1, 1 - (yy + 0.5) / N * 2  # -1..1, y up
JOINT = -0.52  # where the stalk meets the blade


def leaf(seed, lobes, colors, dry=0.0, holes=0, yellow=0.0):
    """lobes: (angle in degrees from the tip, length, width). colors: dark, light, vein (linear-ish 0..1)."""
    r = np.random.default_rng(seed)
    n1, n2, n3 = spectral(N, N, seed * 7 + 1, 1.8, 1, 12), spectral(N, N, seed * 7 + 2, 1.3, 6, 80), spectral(N, N, seed * 7 + 3, 0.8, 30)
    bend = 0.05 * r.normal()
    x, y = X + 0.018 * n1 + bend * (Y - JOINT) ** 2, Y - JOINT + 0.018 * np.roll(n1, 90, 0)
    f, vein, side = np.full((N, N), -1.0), np.full((N, N), 1.0), np.full((N, N), 1.0)
    for deg, L, W in lobes:
        a0 = np.radians(deg + r.normal(0, 4))
        a, b = x * np.sin(a0) + y * np.cos(a0), x * np.cos(a0) - y * np.sin(a0)
        t = np.clip(a / L, 0, 1)
        h = W * (np.maximum(t, 0) + 0.06) ** 0.55 * np.maximum(1 - t, 0) ** 0.78 * 1.55
        g = np.where((a > -0.04) & (a < L), h - np.abs(b), -np.hypot(np.minimum(a + 0.04, 0), b) - np.maximum(a - L, 0))
        k = 0.055
        m = np.maximum(k - np.abs(f - g), 0) / k
        f = np.maximum(f, g) + m * m * k * 0.25
        own = np.where((a > 0) & (a < L * 0.97), np.abs(b) - 0.013 * (1.15 - t), 1.0)
        vein = np.minimum(vein, own)
        for j in range(7):  # side veins leave the midrib and bend toward the tip
            q0 = L * (0.16 + 0.115 * j)
            for sgn in (-1, 1):
                bb = b * sgn
                curve = a - (q0 + bb * 0.75 + bb * bb * 0.9 + 0.012 * (sgn > 0))
                side = np.minimum(side, np.where((bb > 0) & (bb < h * 0.92), np.abs(curve) - 0.0045 * (1 - bb / np.maximum(h, 1e-3) * 0.7), 1.0))
    if dry:
        f = f + (0.009 * n2 + 0.010 * n1 - 0.016 * np.clip(n1, 0, 2)) * dry
    for _ in range(holes):
        th, d, rad = r.uniform(-1.4, 1.4), r.uniform(0.12, 0.6), r.uniform(0.018, 0.055)
        hx, hy = d * np.sin(th), d * np.cos(th)
        f = np.minimum(f, np.hypot(x - hx, y - hy) + 0.012 * n2 - rad)
    if dry:
        parts, _ = ndimage.label(f > 0)
        f = np.where((f > 0) & (parts != np.bincount(parts.ravel())[1:].argmax() + 1), -0.02, f)  # crumbs fall off
    stalk = np.where((y < 0.02) & (y > -0.47), 0.017 - np.abs(x - 0.03 * np.sin(y * 7)), -1.0)
    alpha = smooth(-0.004, 0.008, np.maximum(f, stalk))
    dark, light, rib = (np.array(c, float) for c in colors)
    tone = np.clip(0.45 + 0.20 * n1 + 0.10 * n2 + 0.05 * n3 + 0.30 * smooth(0.12, 0.0, side + 0.02) * 0.4, 0, 1)
    col = dark + (light - dark) * tone[..., None]
    if yellow:  # life leaves from the margin inward, and stays longest along the veins
        w = smooth(0.13, 0.0, f + 0.03 * n1 - 0.02 * n2) * yellow * smooth(0.0, 0.05, vein)
        col += (np.array([0.62, 0.50, 0.13]) - col) * np.clip(w * 1.5, 0, 1)[..., None]
        w = smooth(0.045, 0.0, f + 0.02 * n1 + 0.008 * n2) * yellow
        col += (np.array([0.25, 0.13, 0.055]) - col) * np.clip(w * 1.4, 0, 1)[..., None]
    v = np.maximum(smooth(0.008, -0.006, vein), 0.55 * smooth(0.005, -0.003, side))
    col += (rib - col) * (v * 0.75)[..., None]
    col *= (1 - 0.28 * smooth(0.0, 0.028, vein) * smooth(0.06, 0.02, vein))[..., None]  # the blade dips beside the ribs
    col *= (0.80 + 0.20 * smooth(0.0, 0.05, f))[..., None]
    if dry:
        col *= (1 - 0.35 * smooth(0.6, 1.8, n1 + 0.4 * n2))[..., None]
        fleck = smooth(1.3, 1.9, n2 + 0.3 * n3)
        col *= (1 - 0.6 * fleck)[..., None]
    # carry the colour past the edge, so small sizes do not pick up a halo
    idx = ndimage.distance_transform_edt(alpha < 0.6, return_distances=False, return_indices=True)
    col = col[tuple(idx)]
    out = np.dstack([np.clip(col, 0, 1), alpha])
    return out.reshape(C, S, C, S, 4).mean((1, 3))


FIVE = [(0, 1.40, 0.36), (-55, 1.04, 0.31), (56, 1.07, 0.31), (-114, 0.64, 0.24), (113, 0.62, 0.24)]
THREE = [(0, 1.44, 0.44), (-58, 1.00, 0.36), (59, 0.96, 0.36), (-122, 0.46, 0.25), (122, 0.48, 0.25)]
SLIM = [(0, 1.48, 0.25), (-50, 0.86, 0.19), (48, 0.90, 0.19), (-120, 0.44, 0.14), (120, 0.42, 0.14)]
G1 = ((0.055, 0.125, 0.045), (0.135, 0.235, 0.075), (0.42, 0.50, 0.25))
G2 = ((0.085, 0.165, 0.045), (0.21, 0.32, 0.095), (0.50, 0.56, 0.27))
G3 = ((0.20, 0.31, 0.075), (0.36, 0.46, 0.14), (0.60, 0.64, 0.33))
RED = ((0.27, 0.055, 0.035), (0.50, 0.15, 0.06), (0.60, 0.35, 0.16))
B1 = ((0.17, 0.095, 0.045), (0.36, 0.22, 0.11), (0.44, 0.30, 0.17))
B2 = ((0.11, 0.065, 0.038), (0.24, 0.155, 0.085), (0.30, 0.21, 0.13))
B3 = ((0.25, 0.185, 0.115), (0.43, 0.335, 0.215), (0.46, 0.37, 0.25))
cells = [
    leaf(1, FIVE, G1), leaf(2, THREE, G2, holes=1), leaf(3, SLIM, G3), leaf(4, FIVE, G2, dry=0.35, holes=2, yellow=1.0),
    leaf(5, THREE, RED, dry=0.4, yellow=0.4), leaf(6, FIVE, B1, dry=1.0, holes=1), leaf(7, THREE, B2, dry=1.4, holes=3), leaf(8, SLIM, B3, dry=1.1, holes=1),
]
sheet = np.vstack([np.hstack(cells[:4]), np.hstack(cells[4:])])
path = os.path.join(OUT, 'leaves.webp')
Image.fromarray(grey(sheet), 'RGBA').save(path, quality=58, alpha_quality=70, method=6)
print('leaves.webp', sheet.shape[1::-1], f'{os.path.getsize(path) / 1024:.1f} KB')
