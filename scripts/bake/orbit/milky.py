"""
The Milky Way as a panorama in galactic coordinates (centre of the galaxy in the middle of the image):
star clouds, the bulge, the dark rift of dust, a few nebulae and the Magellanic Clouds.

    PYTHONPATH=/tmp/bpyenv python3 scripts/bake/orbit/milky.py
"""
import os, sys
import numpy as np
from scipy import ndimage as ndi
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import earth as e

w, h, REACH = 2048, 597, 52.5  # the map stops this many degrees either side of the plane
rng = np.random.default_rng(12)
l = ((np.arange(w) + 0.5) / w * 2 - 1) * 180; b = (1 - (np.arange(h) + 0.5) / h * 2) * REACH
L, B = np.meshgrid(l, b)
P = np.stack([np.cos(B * e.DEG) * np.cos(L * e.DEG), np.cos(B * e.DEG) * np.sin(L * e.DEG), np.sin(B * e.DEG)], -1)


def field(scale, octaves, seed, gain=0.5):
    """Noise on the sphere, so the panorama has no seam."""
    out = np.zeros((h, w), np.float32); r = np.random.default_rng(seed)
    for o in range(octaves):
        n = 64; g = r.standard_normal((n, n, n)).astype(np.float32); s = scale * 2 ** o
        q = P * s + r.uniform(0, n, 3)
        out += gain ** o * ndi.map_coordinates(g, [q[..., i] for i in range(3)], order=1 if o > 3 else 3, mode='grid-wrap')
    return out


def ridges(scale, octaves, seed, gain=0.55):
    """Thin branching filaments: the creases of folded noise."""
    out = np.zeros((h, w), np.float32); weight = 1.0
    for o in range(octaves):
        f = (1 - np.abs(field(scale * 2 ** o, 1, seed + o)) * 1.25).clip(0, 1) ** 2
        out += gain ** o * f * weight; weight = np.clip(f * 1.6, 0.25, 1)
    return out


big, mid, fine = field(2.2, 4, 1), field(6, 4, 2, 0.5), field(22, 4, 3, 0.55)
bend = B - 1.2 * np.sin(L * e.DEG * 1.3) + big * 0.9
core = np.exp(-(np.abs(L) / 42) ** 1.7)
disc = np.exp(-np.abs(bend / (4.0 + 4.6 * core)) ** 1.25) * (0.30 + 0.70 * np.exp(-(np.abs(L) / 75) ** 2))
bulge = np.exp(-np.hypot(L / 15, (B + 1.5) / 8.0) ** 1.35) * 1.35
glow = disc * np.clip(0.85 + 0.30 * mid + 0.13 * fine, 0.15, 2.2) + bulge * np.clip(0.95 + 0.10 * mid + 0.07 * fine, 0.3, 2)
# the rift: dust hugging the plane, splitting the band from Cygnus to Centaurus, with filaments reaching out of it
web = ridges(5, 6, 20) + 0.6 * ridges(13, 5, 40)
d = np.abs(bend - 0.8 - 1.1 * big) / (1.7 + 3.0 * np.exp(-(np.abs(L - 12) / 60) ** 2))
dust = np.clip(1.2 - d + 0.40 * (web - 0.8) + 0.42 * mid + 0.24 * fine, 0, 2.2) * np.clip(1.25 - np.abs(L - 5) / 170, 0.25, 1) * 1.5
dust += np.clip(web * 0.6 + 0.35 * mid + 0.2 * fine - 0.75, 0, 1) * np.exp(-(B / 14) ** 2) * 1.2
T = np.exp(-dust[..., None] * np.array([1.0, 1.18, 1.38]))
warm = np.clip(core * 1.0 - np.abs(B) / 45, 0, 1)[..., None]
light = glow[..., None] * (np.array([0.84, 0.92, 1.08]) * (1 - warm) + np.array([1.16, 0.98, 0.76]) * warm) * T
# much of that light is stars just too faint to pick out: thousands of single points, crowded where the glow is
many = rng.random((h, w)) ** 26 * np.clip(rng.normal(1, 0.5, (h, w)), 0.2, 3)
tone = np.clip(1 + rng.normal(0, 0.22, (h, w, 1)) * np.array([1.0, 0.1, -1.1]), 0.4, 1.7)
col = light * 0.95 + light ** 0.8 * (many[..., None] * tone) * 0.9
# hydrogen clouds, and the two small galaxies of the southern sky
for x, y, r, k in [(6, -1.2, 1.6, .5), (17, .8, 1.2, .4), (-73, -.7, 2.4, .8), (80, 1.5, 3.4, .35), (110, 3, 2.2, .25), (-6, .5, 1.2, .3), (-151, -19, 1.6, .5), (134, 1, 2, .25), (49, -.4, 1.2, .3)]:
    g = np.exp(-(((L - x) * np.cos(y * e.DEG)) ** 2 + (B - y) ** 2) / r ** 2 * np.clip(1 + 0.8 * mid, .3, 3)) * 0.7
    col += g[..., None] * np.array([1.0, 0.30, 0.42]) * k
for x, y, r, k in [(-79.5, -32.9, 3.6, .55), (-57.2, -44.3, 1.9, .35)]:
    g = np.exp(-(np.hypot((L - x) * np.cos(y * e.DEG), B - y) / r) ** 1.4) * np.clip(1 + 0.4 * fine, .2, 2)
    col += g[..., None] * np.array([0.85, 0.92, 1.1]) * k
col *= np.clip((REACH - np.abs(B)) / 8, 0, 1)[..., None]
col = np.clip(col, 0, None) * 0.5
col = col / (1 + col * 0.35)
e.save('milky', np.where(col < 0.0031308, col * 12.92, 1.055 * np.maximum(col, 1e-9) ** (1 / 2.4) - 0.055), 88)
