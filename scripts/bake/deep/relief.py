"""A fallen metope: two dolphins and a trident over a running wave, 2 m wide, broken at one corner.
   PYTHONPATH=/tmp/bpyenv python3 scripts/bake/deep/relief.py  ->  scratch/stone.pkl (front toward +z)"""
import os, sys, pickle, numpy as np
sys.path.insert(0, os.path.dirname(__file__))
from geo import *

W, H, T, h = 2.0, 1.7, 0.34, 0.0125
x = np.arange(-W / 2, W / 2 + h, h); y = np.arange(-H / 2, H / 2 + h, h); X, Y = np.meshgrid(x, y, indexing='ij')


def stroke(pts, r): # distance to a tapering line
    d = np.full(X.shape, 9.0)
    for (a, ra), (b, rb) in zip(zip(pts[:-1], r[:-1]), zip(pts[1:], r[1:])):
        a, b = np.array(a), np.array(b); e = b - a; t = np.clip(((X - a[0]) * e[0] + (Y - a[1]) * e[1]) / (e @ e), 0, 1)
        d = smin(d, np.hypot(X - a[0] - e[0] * t, Y - a[1] - e[1] * t) - (ra + (rb - ra) * t), .012)
    return d
def poly(pts): # signed distance to a polygon
    pts = np.array(pts); d = np.full(X.shape, 9.0); s = np.ones(X.shape)
    for i in range(len(pts)):
        a, b = pts[i], pts[i - 1]; e = b - a; wx, wy = X - a[0], Y - a[1]; t = np.clip((wx * e[0] + wy * e[1]) / (e @ e), 0, 1); d = np.minimum(d, np.hypot(wx - e[0] * t, wy - e[1] * t))
        c = np.stack([Y >= a[1], Y < b[1], e[0] * wy > e[1] * wx]); s = np.where(c.all(0) | (~c).all(0), -s, s)
    return s * d


Z = np.zeros(X.shape)
def raise_(d, top, k=.05): # round the figure up out of the ground
    global Z; Z = np.maximum(Z, top * np.sqrt(np.clip(-d / k, 0, 1) * (2 - np.clip(-d / k, 0, 1))))
def cut(d, depth, k=.008):
    global Z; Z = Z - depth * np.clip(1 - np.abs(d) / k, 0, 1)


def dolphin(cx, cy, s, flip, tilt):
    global Z
    a = np.linspace(0, 1, 13); ang = tilt + 1.25 - a * 2.4; px = np.cumsum(np.cos(ang)) * .085; py = np.cumsum(np.sin(ang)) * .085; px -= px.mean(); py -= py.mean() # tail to nose, arched
    f = lambda q: (cx + flip * q[0] * s, cy + q[1] * s)
    spine = np.stack([px, py], 1); body = [f(q) for q in spine]; r = np.interp(a, [0, .15, .45, .7, .85, .93, 1], [.018, .034, .098, .105, .072, .030, .018]) * s
    d = stroke(body, r); raise_(d, .115, .085 * s)
    t = unit(spine[1:] - spine[:-1]); n = np.stack([-t[:, 1], t[:, 0]], 1)
    fin = lambda i, u, v: f(spine[i] + t[min(i, 11)] * u + n[min(i, 11)] * v)
    raise_(poly([fin(7, .06, .07), fin(6, -.06, .23), fin(5, -.03, .19), fin(5, -.02, .07)]), .060, .03) # dorsal
    raise_(poly([fin(8, .04, -.05), fin(7, -.10, -.24), fin(6, -.03, -.20), fin(7, -.06, -.05)]), .125, .03) # flipper
    raise_(poly([fin(0, .02, .0), fin(0, -.10, .17), fin(0, -.17, .15), fin(0, -.08, .0), fin(0, -.17, -.13), fin(0, -.10, -.16)]), .075, .03) # flukes
    e = fin(10, -.02, .010); dd = np.hypot(X - e[0], Y - e[1]); cut(dd - .017 * s, .022, .010)
    m = stroke([fin(10, .0, -.03), fin(11, .03, -.012), fin(12, .02, -.004)], [.001] * 3); cut(m, .025, .008)


# trident between them
raise_(stroke([(0, -.42), (0, .40)], [.026, .026]), .070, .026)
raise_(stroke([(-.17, .40), (-.155, .26), (-.08, .20), (.08, .20), (.155, .26), (.17, .40)], [.018, .022, .024, .024, .022, .018]), .070, .022)
for px, py in ((0, .40), (-.17, .40), (.17, .40)): raise_(poly([(px, py + .15), (px - .055, py + .01), (px, py + .035), (px + .055, py + .01)]), .075, .02)
dolphin(-.47, .05, 1.02, 1, .05); dolphin(.47, .05, 1.02, -1, .05)
# running wave along the foot
for i in range(7):
    cx = -.84 + i * .28; th = np.arctan2(Y + .52, X - cx); rr = np.hypot(X - cx, Y + .52); sp = np.abs(((rr - .018 * (th / TAU)) / .046 + .0) % 1 - .5) * .046
    raise_(np.where(rr < .105, sp - .013, 9), .050, .012)
raise_(np.abs(Y + .645) - .018, .05, .015)
frame = np.maximum(np.abs(X) - (W / 2 - .085), np.abs(Y) - (H / 2 - .085)); raise_(-frame, .10, .02)
P = np.stack([X, Y, np.zeros_like(X)], -1)
Z += .012 * fbm3(P * 5, 3, 2) + .006 * noise3(P * 24, 5); Z = np.where(noise3(P * 2.3, 9) > .42, Z * .55, Z) # weathered away in places

# front skin + a rough slab behind it
nx, ny = X.shape; inside = (X - 1.0) * .75 + (Y - .86) < -.50 - .10 * noise3(P * 3, 12) - .03 * noise3(P * 11, 13) # the lost corner
edge = np.minimum(W / 2 - np.abs(X), H / 2 - np.abs(Y)); wear = np.clip(1 - edge / .06, 0, 1) ** 2 * (.03 + .05 * np.clip(noise3(P * 4, 17), 0, 1)); Zf = Z - wear
D = np.full((nx, ny, int((T + .22) / h)), 1.0, np.float32); zz = -T + np.arange(D.shape[2]) * h - .03
for k, z in enumerate(zz):
    d = np.maximum(z - Zf, -(z + T)); d = np.maximum(d, -edge + .02 + .02 * noise3(np.stack([X * 3, Y * 3, np.full_like(X, z * 3)], -1), 21)); d = np.where(inside, d, np.maximum(d, ((X - 1.0) * .75 + (Y - .86) + .50 + .10 * noise3(P * 3, 12) + .05 * noise3(np.stack([X * 7, Y * 7, np.full_like(X, z * 7)], -1), 14)))); D[..., k] = d
V, F = surface_nets(np.pad(D, 1, constant_values=.05), [-W / 2 - h, -H / 2 - h, zz[0] - h], h); print('raw', len(F))
fresh(); V, F, C = decimate((V, F, np.zeros((len(V), 3))), 6500)
from scipy.ndimage import map_coordinates
gx, gy = np.gradient(Z, h); q = ((V[:, :2] - [-W / 2, -H / 2]) / h).T; nf = unit(np.stack([-map_coordinates(gx, q, order=1, mode='nearest'), -map_coordinates(gy, q, order=1, mode='nearest'), np.ones(len(V))], 1))
N = normals(V, F); front = (V[:, 2] > -.06) & (N[:, 2] > .3); N[front] = nf[front]
ao = occlusion((V, F, C), floor=False, dist=.35, samples=40); print('final', len(V), len(F))
pickle.dump({'relief': ((V, F, C), ao, None, N)}, open('scratch/stone.pkl', 'wb'))
