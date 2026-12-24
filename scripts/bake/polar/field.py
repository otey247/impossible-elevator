"""Snow depth over the fjord ice, 160 m square: negative where the wind has swept the ice bare.

Writes src/assets/polar/field.bin (deflated second differences of depth in 5 mm steps, 16 bit)
and scratch/field.npy for the ship bake.   python3 field.py <scratch> <assets>
"""
import json, subprocess, sys, os, zlib, numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates, distance_transform_edt, zoom
SCR, OUT = sys.argv[1:3]
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../..'))
L = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', f"import * as L from '{ROOT}/src/floors/polar/layout.js'; console.log(JSON.stringify(L))"]))
F = L['FIELD']; N = F['n']; SS = 2; STEP = 0.005; M = N * SS
ax = (np.arange(M) + 0.5) / SS - 0.5
X = F['x'] + (ax / (N - 1) - 0.5) * F['size']; Z = F['z'] + (ax / (N - 1) - 0.5) * F['size']
X, Z = np.meshgrid(X, Z)            # rows are z, columns are x
W = np.array(L['WIND'])[[0, 2]]; W = W / np.hypot(*W)
A, B = X * W[0] + Z * W[1], -X * W[1] + Z * W[0]   # along and across the wind
smooth = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))

def vnoise(u, v, seed):
    g = np.random.default_rng(seed).random((256, 256))
    return map_coordinates(g, [np.mod(v, 256), np.mod(u, 256)], order=3, mode='grid-wrap')
def fbm(u, v, seed, o=4, gain=0.5):
    s = a = 0; k = 1.0
    for i in range(o): s = s + k * vnoise(u * 2 ** i + 7 * i, v * 2 ** i, seed + i); a += k; k *= gain
    return s / a

def polyline(pts):
    """distance to a polyline and the interpolated third value along it"""
    best = np.full(X.shape, 1e9); val = np.zeros(X.shape)
    for p, q in zip(pts[:-1], pts[1:]):
        dx, dz = q[0] - p[0], q[1] - p[1]; t = np.clip(((X - p[0]) * dx + (Z - p[1]) * dz) / (dx * dx + dz * dz), 0, 1)
        d = np.hypot(X - p[0] - dx * t, Z - p[1] - dz * t); m = d < best
        best = np.where(m, d, best)
        if len(p) > 2: val = np.where(m, p[2] + (q[2] - p[2]) * t, val)
    return best, val

# bare ice: signed metres inside the edge, ragged along the wind
edge = (fbm(A * 0.045, B * 0.16, 3, 5, 0.55) - 0.5) * 11 + (fbm(A * 0.25, B * 0.8, 9, 3) - 0.5) * 2.2
ice = np.full(X.shape, -1e9)
for lead in L['LEADS']:
    d, w = polyline(lead); ice = np.maximum(ice, w - d)
ice = ice + edge
# tongues of drift creep over the ice, thin and long
streak = fbm(A * 0.03, B * 0.42, 31, 3); tongue = smooth(0.60, 0.72, streak) * smooth(0.45, 0.62, fbm(A * 0.05, B * 0.05, 40, 2))
# but the middle of the great lead stays open: it is the mirror one sees from the gate
mid = polyline(L['LEADS'][0])[0]; tongue = tongue * smooth(4.5, 8.5, mid)
sheet = ice; ice = ice - tongue * 9   # `sheet` remembers where the bare ice would be: drift stays thin over it

# drifts: wind pushes the crests downwind, so lee faces are steep
def dune(la, lb, seed, push):
    n = vnoise(A / la, B / lb, seed)
    return np.clip(vnoise((A - n * push) / la, B / lb, seed), 0, 1)
d1 = dune(15, 5.5, 50, 7.0); d2 = dune(6.0, 1.9, 60, 3.2); d3 = dune(2.6, 0.75, 70, 1.3)
patch = smooth(0.38, 0.7, fbm(A * 0.03, B * 0.06, 80, 2))
dunes = 0.10 + 0.75 * d1 ** 1.7 + 0.30 * np.maximum(d2 - 0.35, 0) * (0.35 + patch) + 0.20 * np.maximum(d3 - 0.45, 0) * patch

def hyp(px, pz, kz=1): return np.hypot(X - px, (Z - pz) * kz)
gate, door = hyp(0, -0.6, 1.2), hyp(L['DOOR']['x'], L['DOOR']['z'])
# snow banked along the pressure ridges
for r in L['RIDGES']:
    d, _ = polyline(r['pts']); w = r['width'] * (0.55 + 0.9 * fbm(X * 0.09, Z * 0.09, 88, 3))
    bank = (1.15 if r.get('hero') or r.get('bow') else 1.5) * r['size'] / 1.5
    dunes = dunes + bank * smooth(w * 1.5, w * 0.1, d) ** 1.3 * (0.1 + 1.5 * smooth(0.25, 0.75, fbm(X * 0.14, Z * 0.14, 90, 3)))
    ice = np.minimum(ice, d - w * 0.62)
# the ship: scoured on the windward side, long drift tails in its lee
S = L['SHIP']; c, s = np.cos(S['yaw']), np.sin(S['yaw'])
dx, dz = X - S['x'], Z - S['z']; lx, lz = dx * c - dz * s, dx * s + dz * c
hb = 4.1 * np.sqrt(np.clip(1 - (np.abs(lx) / 17.6) ** 2.6, 0, 1)); side = np.abs(lz) - hb; along = np.abs(lx) - 17
out = np.where(np.abs(lx) < 17, side, np.hypot(np.maximum(along, 0), np.maximum(np.abs(lz) - 1.5, 0)))
bank = smooth(6.5, 0.2, out) * (0.75 + 0.8 * fbm(X * 0.2, Z * 0.2, 95, 3)) + smooth(1.3, 0, out) * 0.35
bank = bank * (1 - 0.35 * smooth(0.0, 5, lz))
dunes = dunes + bank; soft = gaussian_filter(dunes, 1.6 * M / F['size']); dunes = dunes + (np.maximum(dunes, soft) - dunes) * smooth(11, 6, out)  # no pits against her side
ice = np.minimum(ice, out - 3.2 + (fbm(X * 0.3, Z * 0.3, 97, 2) - 0.5) * 3)
# the crew kept the foot of the gangway clear
clear = np.hypot((lx + 4.2) / 6.5, (lz - 10.6) / 4.6); dunes = np.where(clear < 1.6, dunes + (0.24 + 0.10 * d3 - dunes) * smooth(1.45, 0.75, clear), dunes)
# lee tails downwind of the gate and the doorway
for px, pz, k in ((0, 0.3, 0.55), (L['DOOR']['x'], L['DOOR']['z'], 0.5)):
    a, b = (X - px) * W[0] + (Z - pz) * W[1], -(X - px) * W[1] + (Z - pz) * W[0]
    dunes = dunes + k * smooth(0.4, 2.2, a) * np.exp(-np.maximum(a, 0) / 5.5) * np.exp(-(b / (0.75 + 0.05 * np.maximum(a, 0))) ** 2)

# a trodden way, slightly sunk
way = np.full(X.shape, 1e9)
for t in L['TRAILS']: way = np.minimum(way, polyline(t)[0])
dunes = dunes * (1 - 0.45 * smooth(1.6, 0.4, way))
flat = smooth(1.7, 6.0, gate) * smooth(1.5, 4.5, door)
dunes = 0.03 + (dunes - 0.03) * flat
ice = np.minimum(ice, np.minimum(np.minimum((gate - 2.7) * 2.0, (door - 3.2) * 2.0), (way - 0.9 + (fbm(X * 0.8, Z * 0.8, 120, 3) - 0.5) * 2.2) * 1.6))

# the snow ends in a low wind-cut lip
dunes = np.maximum(dunes, 0.07 * smooth(2.2, 1.0, way))
depth = np.where(ice < 0, dunes * (0.07 + 0.93 * smooth(0, 9.0, -np.minimum(np.maximum(ice, sheet), 0))) * smooth(-0.1, 2.0, -ice) + 0.05 * smooth(0.0, 0.8, -ice), 0)
snow = np.where(ice < 0, np.maximum(depth, 0.012 * smooth(0, 0.2, -ice) + 0.004), -np.minimum(ice, 2.0) * 0.1)
border = smooth(0, 9, np.minimum.reduce([X - X.min(), X.max() - X, Z - Z.min(), Z.max() - Z]))
snow = np.where(snow > 0, 0.15 + (snow - 0.15) * border, 0.15 + (snow - 0.15) * border)
f = snow.reshape(N, SS, N, SS).mean((1, 3)).astype(np.float32)
q = np.round((f + 0.5) / STEP).astype(np.int32)
np.save(f'{SCR}/field.npy', q * STEP - 0.5)
e = q.copy(); e[:, 1:] -= q[:, :-1]; g = e.copy(); g[1:] -= e[:-1]
raw = g.astype(np.int16); by = raw.view(np.uint8).reshape(-1, 2)
z = zlib.compress(by[:, 0].tobytes() + by[:, 1].tobytes(), 9)
open(f'{OUT}/field.bin', 'wb').write(z)
print('field', len(z), 'bytes; depth', f.min(), f.max(), 'ice', (f < 0).mean())
if __name__ == '__main__':
    from PIL import Image
    gy, gx = np.gradient(np.maximum(f, 0), F['size'] / (N - 1)); m = np.array(L['MOON']); n = np.stack([-gx, np.ones_like(gx), -gy], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True)
    sh = np.clip(n @ m, 0, 1) * 1.6; img = np.where((f < 0)[..., None], np.array([0.02, 0.06, 0.1]), sh[..., None] * np.array([0.8, 0.9, 1.0]))
    Image.fromarray((np.clip(img, 0, 1) ** 0.6 * 255).astype(np.uint8)).resize((1024, 1024)).save(f'{SCR}/field.jpg')
