"""The head of the temple's sea god, sculpted from signed distances: brow, lids, lips, snail curls, a wreath band.
   PYTHONPATH=/tmp/bpyenv python3 scripts/bake/deep/head.py [voxel]  ->  scratch/head.pkl
Worked in head heights (chin to crown = 1), face toward +z, then scaled, tilted and half buried."""
import os, sys, pickle, numpy as np
sys.path.insert(0, os.path.dirname(__file__))
from geo import *

h = float(sys.argv[1]) if len(sys.argv) > 1 else 0.0085
lo, hi = np.array([-.62, -1.02, -.72]), np.array([.62, .74, .66])
ax = [np.arange(lo[i], hi[i], h, dtype=np.float32) for i in range(3)]
X, Y, Z = np.meshgrid(*ax, indexing='ij')
A = np.abs(X) # most of the face is symmetrical


def ell(c, r, x=A):
    q = np.sqrt(((x - c[0]) / r[0]) ** 2 + ((Y - c[1]) / r[1]) ** 2 + ((Z - c[2]) / r[2]) ** 2)
    return (q - 1) * min(r) * (0.6 + 0.4 * np.clip(q, 0, 1)) if min(r) / max(r) < .5 else (q - 1) * (r[0] * r[1] * r[2]) ** (1 / 3)
def cap(a, b, ra, rb=None, x=A):
    a, b = np.float32(a), np.float32(b); d = b - a; rb = ra if rb is None else rb
    t = np.clip(((x - a[0]) * d[0] + (Y - a[1]) * d[1] + (Z - a[2]) * d[2]) / (d @ d), 0, 1)
    return np.sqrt((x - a[0] - d[0] * t) ** 2 + (Y - a[1] - d[1] * t) ** 2 + (Z - a[2] - d[2] * t) ** 2) - (ra + (rb - ra) * t)
def smax(a, b, k): return -smin(-a, -b, k)


# ---- the skull and the planes of the face ----
D = ell((0, .15, -.10), (.335, .40, .43))
D = smin(D, ell((0, -.08, .10), (.262, .40, .275)), .08)
D = smin(D, ell((0, -.33, .13), (.20, .17, .20)), .10)
D = smin(D, ell((.165, -.07, .235), (.085, .07, .085)), .09) # cheekbones
D = smin(D, ell((0, .20, .235), (.20, .13, .10)), .10) # forehead
D = smin(D, cap((0, .100, .352), (.205, .118, .258), .050, .040), .040) # brow
D = smax(D, -ell((.120, .020, .392), (.092, .062, .098)), .034) # sockets
D = smin(D, cap((0, .12, .352), (0, -.105, .452), .030, .044), .035) # straight Greek nose
D = smin(D, ell((.040, -.118, .402), (.030, .028, .040)), .022)
D = smax(D, -ell((.022, -.143, .428), (.012, .012, .018)), .008)
# eyes: ball, heavy upper lid, thin lower lid
eye = (.118, .016, .276); re = np.sqrt((A - eye[0]) ** 2 + (Y - eye[1]) ** 2 + (Z - eye[2]) ** 2)
D = np.minimum(D, re - .066)
lidU = smax(np.abs(re - .075) - .0125, -(Y - .034 + (A - .118) ** 2 * 5 + (A - .118) * .10), .006); lidL = smax(np.abs(re - .072) - .0105, (Y + .012 - (A - .118) ** 2 * 5 + (A - .118) * .05), .006)
front = -(Z - .286); D = smin(D, smax(np.minimum(lidU, lidL), front, .01), .010)
# mouth: parted lips
D = smin(D, ell((0, -.245, .325), (.115, .075, .075)), .05)
D = smin(D, cap((.018, -.220, .404), (.088, -.243, .354), .024, .012), .012)
D = smin(D, cap((0, -.292, .392), (.058, -.280, .364), .030, .016), .014)
D = smax(D, -ell((0, -.254, .410), (.092, .0115, .07)), .006)
D = smax(D, -cap((0, -.165, .424), (0, -.200, .412), .008), .012)
D = smin(D, ell((.345, -.02, -.02), (.045, .095, .065)), .02) # ears, mostly under hair
D = smin(D, cap((0, -.35, -.06), (0, -.95, -.14), .205, .235, X), .08) # neck

# ---- hair ----
rng = np.random.default_rng(8)
def near(c, r):
    s = tuple(slice(max(0, int((c[i] - r - lo[i]) / h)), max(0, int((c[i] + r - lo[i]) / h) + 2)) for i in range(3)); return s
def curl(D, c, r, n, turn=1, depth=.30):
    """A snail curl: a dome with a spiral groove, facing n."""
    c, n = np.asarray(c, float), unit(np.asarray(n, float)); s = near(c, r * 1.7); d = np.stack([X[s] - c[0], Y[s] - c[1], Z[s] - c[2]], -1)
    if d.size == 0: return
    u = unit(np.cross([.1, 1, .05], n)); v = np.cross(n, u); px, py = d @ u, d @ v; rr = np.hypot(px, py); a = np.arctan2(py, px)
    groove = np.cos(a * turn - rr / r * 7.2) * np.clip(rr / r * 2.5, 0, 1)
    f = np.sqrt((d ** 2).sum(-1) + 1e-9) - r * (1 + depth * .5 * groove)
    D[s] = smin(D[s], f.astype(np.float32), r * .16)
def lock(D, pts, r0, r1, k=.012):
    """A wavy strand tapering along its points, with a groove down the middle."""
    pts = np.asarray(pts, float); n = len(pts) - 1
    for i in range(n):
        a, b = pts[i], pts[i + 1]; ra, rb = r0 + (r1 - r0) * i / n, r0 + (r1 - r0) * (i + 1) / n
        c = (a + b) / 2; s = near(c, np.linalg.norm(b - a) / 2 + max(ra, rb) * 1.8); d = b - a; q = [X[s] - a[0], Y[s] - a[1], Z[s] - a[2]]
        if q[0].size == 0: continue
        t = np.clip((q[0] * d[0] + q[1] * d[1] + q[2] * d[2]) / (d @ d), 0, 1); f = np.sqrt(sum((q[j] - d[j] * t) ** 2 for j in range(3))) - (ra + (rb - ra) * t)
        D[s] = smin(D[s], f.astype(np.float32), k)

# the cap of hair: waves combed from the crown to the band
C0 = np.array([0, .17, -.12]); R0 = np.array([.385, .425, .485])
q = np.stack([(X - C0[0]) / R0[0], (Y - C0[1]) / R0[1], (Z - C0[2]) / R0[2]], -1); ql = np.linalg.norm(q, axis=-1) + 1e-6
crown = unit(np.array([0, .92, -.40])); cosc = np.clip((q @ crown) / ql, -1, 1); lat = np.arccos(cosc)
e1 = unit(np.cross(crown, [1, 0, 0])); e2 = np.cross(crown, e1); lon = np.arctan2(q @ e1, q @ e2)
wave = np.sin(lon * 21 + 1.1 * np.sin(lat * 9.0) + .5 * np.sin(lat * 21 + lon * 2)); fine = np.sin(lon * 63 + 3.3 * np.sin(lat * 9.0))
hair = (ql - 1) * .42 - (.013 * wave + .005 * fine) * np.clip(lat * 3, 0, 1)
hairline = Z - .205 - .55 * (Y - .30) * (Y > .30) + 1.1 * np.clip(.18 - Y, 0, 1) * 1.0 # nothing grows on the face
hair = smax(hair, hairline.astype(np.float32), .03)
hair = smax(hair, -(Y + .30), .05)
D = smin(D, hair.astype(np.float32), .018)
# the band
tilt = Y - .275 + .20 * (Z + .1); band = np.maximum(np.abs(tilt) - .030, np.abs((ql - 1.035) * .42) - .030)
D = smin(D, band.astype(np.float32), .008); D = np.maximum(D, -(np.sqrt((tilt - .0) ** 2 + ((ql - 1.115) * .42) ** 2) - .010))
del q, ql, lat, lon, wave, fine, hair, band, cosc, tilt
# two rows of curls along the brow, then long locks beside the face
for row, (rad, y0, r, n) in enumerate([(1.0, .262, .050, 13), (.985, .195, .044, 12)]):
    for i in range(n):
        a = (i + .5 * (row == 1) - (n - 1) / 2) / (n - 1) * 2.75; p = np.array([np.sin(a) * .355 * rad, y0 - .13 * (1 - np.cos(a)) * (.6 + row * .9), -.10 + np.cos(a) * .435 * rad])
        if row == 1 and abs(a) < .62: continue # the forehead stays open
        curl(D, p, r * rng.uniform(.88, 1.12), [np.sin(a), .15, np.cos(a)], 1 if i % 2 else -1)
D = smin(D, ell((.27, -.13, -.13), (.13, .42, .22)), .06) # the mass behind the locks
for side in (1, -1):
    for j in range(6):
        z0 = .10 - j * .085; x0 = .335 + .03 * np.sin(j); pts = []; ph = rng.uniform(0, 6)
        for t in np.linspace(0, 1, 9): pts.append([side * (x0 + .035 * np.sin(t * 9 + ph) - .05 * t + .02 * (j == 0)), .12 - t * (.58 + .05 * j) , z0 + .030 * np.cos(t * 9 + ph) - .02 * t])
        lock(D, pts, .052, .030); lock(D, [[p[0] * 1.10, p[1] - .02, p[2] + .042] for p in pts], .026, .014)
        curl(D, np.array(pts[-1]) + [0, -.02, 0], .042, [side, -.1, .5], side)

# ---- beard and moustache ----
beard = smin(ell((0, -.46, .155), (.225, .25, .19), X), ell((.17, -.27, .13), (.10, .20, .16)), .06)
beard = smax(beard, -ell((0, -.235, .40), (.125, .085, .12)), .03)
D = smin(D, beard.astype(np.float32), .03)
for row in range(6):
    y = -.20 - row * .088; n = [9, 9, 9, 8, 6, 4][row]; wid = [1.55, 1.45, 1.35, 1.25, 1.1, .8][row]; rx = [.275, .268, .250, .225, .185, .12][row]; rz = [.285, .285, .272, .250, .215, .16][row]
    for i in range(n):
        a = (i + .5 * (row % 2) - (n - 1) / 2) / max(n - 1, 1) * 2 * wid; p = np.array([np.sin(a) * rx, y - .02 * np.cos(a * 2), .085 + np.cos(a) * rz])
        if abs(p[0]) < .135 and y > -.335: continue
        curl(D, p, rng.uniform(.044, .056), [np.sin(a), -.15, np.cos(a)], 1 if p[0] > 0 else -1)
for side in (1, -1):
    for k, (r0, dy) in enumerate([(.026, 0), (.019, .020)]):
        pts = [[side * (.010 + t * .165), -.186 + dy - .105 * t ** 1.3 + .012 * np.sin(t * 7 + k), .412 - .135 * t ** 1.6] for t in np.linspace(0, 1, 7)]; lock(D, pts, r0, r0 * .7, .010)
    curl(D, [side * .185, -.318, .262], .040, [side, -.2, .8], side)

# ---- a few thousand years ----
P = np.stack([X, Y, Z], -1)
def bite(c, r, seed): # a piece knocked off along a rough plane
    global D
    c = np.float32(c); s = near(c, r * 1.5); p = P[s]; d = np.linalg.norm(p - c, axis=-1) - r - noise3(p * 9, seed) * .05 - noise3(p * 26, seed + 1) * .014; D[s] = np.maximum(D[s], -d.astype(np.float32))
bite((.030, -.150, .530), .050, 3) # tip of the nose
bite((-.36, .52, .10), .20, 5); bite((.33, -.62, .24), .15, 7); bite((.20, .16, .42), .055, 9); bite((-.10, -.74, .32), .13, 11)
crack = np.abs(X + .23 - .28 * (Y - .10) + .05 * noise3(P * 5, 21)) - .009 * np.clip(1.2 - np.abs(Y - .05) * 2.2, 0, 1); D = np.where((Z > 0) & (Y > -.42), np.maximum(D, -np.maximum(crack, -(D + .028))), D)
D = np.maximum(D, (-(Y + .80 + .16 * noise3(P * 3.1, 31) + .05 * noise3(P * 9, 32) + .25 * X))) # broken at the neck
D += .0045 * noise3(P * 11, 41) + .0022 * noise3(P * 27, 42) # worn
V, F = surface_nets(D.astype(np.float32), lo, h); print('raw', len(V), len(F))

fresh()
mesh = decimate((V, F, np.zeros((len(V), 3))), 16000); V, F, C = mesh
# normals from the field itself keep the carving crisp on the coarse mesh
from scipy.ndimage import map_coordinates
g = np.stack([map_coordinates(np.gradient(D, h, axis=a), ((V - lo) / h).T, order=1, mode='nearest') for a in range(3)], -1); N = unit(unit(g) * .8 + normals(V, F) * .4)
# keep the largest piece only
import scipy.sparse as sp; from scipy.sparse.csgraph import connected_components
n, lab = connected_components(sp.coo_matrix((np.ones(len(F) * 2), (np.r_[F[:, 0], F[:, 1]], np.r_[F[:, 1], F[:, 2]])), shape=(len(V),) * 2), directed=False); keep = lab == np.bincount(lab).argmax()
idx = np.cumsum(keep) - 1; F = idx[F[keep[F].all(1)]]; V, N, C = V[keep], N[keep], C[keep]
# lies tipped back on its neck, turned a little on its cheek
rot = lambda a, b, t: (lambda m: (m.__setitem__((a, a), np.cos(t)), m.__setitem__((a, b), -np.sin(t)), m.__setitem__((b, a), np.sin(t)), m.__setitem__((b, b), np.cos(t)), m)[-1])(np.eye(3))
SIZE = 3.0
m = rot(0, 1, -.30) @ rot(1, 2, -.52); V = V @ m.T * SIZE; N = N @ m.T
ao = occlusion((V, F, C), floor=float(np.percentile(V[:, 1], 14)), dist=1.6, samples=40); print('final', len(V), len(F), np.ptp(V, 0).round(2), V.min(0).round(2), V.max(0).round(2))
pickle.dump({'head': ((V, F, C), ao, None, N)}, open('scratch/head.pkl', 'wb')); np.save('scratch/head_m.npy', m)
