"""The frozen barque, built from curves the way a shipwright would loft her.

Ship frame: x along the keel (bow +x), y up from the ice, z to starboard, metres. build() returns
merged arrays, the running rigging as (a, b, radius) segments and the icicles.
"""
import numpy as np
HULL, WOOD, CANVAS, SNOW, IRON, GLASS, LAMP, PAINT, ROPE, TRIM = range(10)
sm = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((np.asarray(x, float) - a) / (b - a), 0, 1))
rng = np.random.default_rng(44)
V = lambda *a: np.array(a, float)
def unit(v): v = np.asarray(v, float); return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)

class Mesh:
    def __init__(s): s.P, s.N, s.UV, s.F, s.M, s.n = [], [], [], [], [], 0
    def add(s, P, F, mat, UV=None, N=None):
        P = np.asarray(P, float).reshape(-1, 3); F = np.asarray(F, int).reshape(-1, 3)
        if N is None:
            fn = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]]); N = np.zeros_like(P)
            for k in range(3): np.add.at(N, F[:, k], fn)
            N = unit(N)
        UV = np.zeros((len(P), 2)) if UV is None else np.asarray(UV, float).reshape(-1, 2)
        s.P.append(P); s.N.append(N); s.UV.append(UV); s.F.append(F + s.n); s.M.append(np.full(len(P), mat)); s.n += len(P)
    def out(s): return [np.concatenate(a) for a in (s.P, s.N, s.UV, s.F, s.M)]
G = Mesh(); ropes, icicles = [], []

def grid(P, mat, UV=None, face=(0, 1, 0), core=None):
    """a sheet of points [i][j]; its front looks along `face`, or away from the points `core`"""
    P = np.asarray(P, float); a, b = P.shape[:2]; i, j = np.mgrid[0:a - 1, 0:b - 1]; q = (i * b + j).ravel()
    F = np.concatenate([np.stack([q, q + 1, q + b], -1), np.stack([q + 1, q + b + 1, q + b], -1)]); X = P.reshape(-1, 3)
    n = np.cross(X[F[:, 1]] - X[F[:, 0]], X[F[:, 2]] - X[F[:, 0]]); d = np.asarray(face, float)[None] if core is None else (P - core).reshape(-1, 3)[F[:, 0]]
    G.add(P, F[:, ::-1] if (n * d).sum() < 0 else F, mat, UV)
def box(c, size, mat, R=None, uv=1.0, taper=1.0):
    """box centred on c; R rows are its axes; taper narrows the top"""
    R = np.eye(3) if R is None else np.asarray(R, float); h = np.asarray(size, float) / 2; P, N, UV, F = [], [], [], []
    for ax in range(3):
        for sg in (-1, 1):
            u, v = (ax + 1) % 3, (ax + 2) % 3; n = len(P)
            for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                p = np.zeros(3); p[ax] = sg * h[ax]; p[u] = a * h[u]; p[v] = b * h[v]
                if p[1] > 0: p[0] *= taper; p[2] *= taper
                P.append(p); nn = np.zeros(3); nn[ax] = sg; N.append(nn)
                l = (u, v) if size[u] > size[v] else (v, u); UV.append([p[l[0]] * uv / 4, p[l[1]] * uv / 2.24])
            F += [[n, n + 1, n + 2], [n, n + 2, n + 3]] if sg > 0 else [[n, n + 2, n + 1], [n, n + 3, n + 2]]
    F = np.array(F); F = F[:, ::-1] if np.linalg.det(R) < 0 else F # a mirrored frame turns the faces inside out
    G.add(np.array(P) @ R + np.asarray(c, float), F, mat, UV, np.array(N) @ R)
def frames(pts):
    pts = np.asarray(pts, float); t = np.gradient(pts, axis=0); t = unit(t); up = np.where(np.abs(t[:, 1:2]) > 0.9, [[1.0, 0, 0]], [[0, 1.0, 0]])
    a = unit(np.cross(up, t)); return pts, t, a, np.cross(t, a)
def tube(pts, r, mat, seg=8, cap=True, uvs=1.0, squash=None):
    pts, t, a, b = frames(pts); r = np.broadcast_to(np.asarray(r, float), (len(pts),)); th = np.arange(seg + 1) / seg * 2 * np.pi
    ca, sb = np.cos(th), np.sin(th)
    if squash is not None: sb = sb * squash
    P = pts[:, None] + r[:, None, None] * (ca[None, :, None] * a[:, None] + sb[None, :, None] * b[:, None])
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))])
    UV = np.stack(np.broadcast_arrays(L[:, None] / 4 * uvs, (th / (2 * np.pi))[None] * 0.25), -1)
    grid(P, mat, UV, core=pts[:, None])
    if cap:
        for e, f in ((0, False), (-1, True)):
            c = np.vstack([P[e][:-1], pts[e][None]]); k = np.arange(seg); F = np.stack([k, (k + 1) % seg, np.full(seg, seg)], -1); w = np.cross(c[F[0, 1]] - c[F[0, 0]], c[seg] - c[F[0, 0]]) @ t[e] * (1 if f else -1); G.add(c, F if w > 0 else F[:, ::-1], mat)
def spar(a, b, r0, r1, mat=WOOD, seg=8, n=2): t = np.linspace(0, 1, n)[:, None]; tube(np.asarray(a) * (1 - t) + np.asarray(b) * t, np.linspace(r0, r1, n), mat, seg)
def strip(pts, nrm, w, h, mat):
    """a square timber w wide (outward) and h high following the points on the hull"""
    pts, nrm = np.asarray(pts, float), np.asarray(nrm, float); up = V(0, 1, 0)
    ring = [pts - up * h / 2, pts - up * h / 2 + nrm * w, pts + up * h / 2 + nrm * w, pts + up * h / 2]
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))]) / 4
    for k in range(3): grid(np.stack([ring[k], ring[k + 1]], 1), mat, np.stack([np.stack([L, L * 0 + k * .1], -1), np.stack([L, L * 0 + k * .1 + .1], -1)], 1), core=(pts + nrm * w / 2)[:, None])

# ---------- hull ----------
def sheer(x): return 2.9 + 0.9 * (x / 17) ** 2 + np.where(x > 0, 0.75 * np.abs(x / 17) ** 3, 0.2 * np.abs(x / 17) ** 3)
def rail(x): return sheer(x) + 0.95 + 0.85 * sm(-8.7, -9.1, x) + 0.45 * sm(10.6, 11.0, x)
def beam(x): return np.where(x >= 0, 4.1 * np.maximum(1 - np.abs(x / 17.05) ** 2.4, 0) ** 0.72, 4.1 * (1 - 0.32 * np.abs(x / 17) ** 3))
YB, YW = -1.6, 1.75
def half(x, y):
    H = beam(x); u = (y - YW) / (rail(x) - YW); v = np.clip((YW - y) / (YW - YB), 0, 1)
    a = 0.3 + 0.62 * sm(4, 17, x) + 0.66 * sm(-7, -17, x); p = 1.7 - 0.6 * sm(4, 17, x) - 0.75 * sm(-7, -17, x)
    return np.where(y >= YW, H * (1 - 0.07 * np.clip(u, 0, 1) ** 2 * (1 - sm(8, 15, x))), H * (1 - a * v ** p)) + 0.02
def shift(x, y):
    st = sm(-11, -17, x); bw = sm(9, 17, x)
    return x - st * 0.24 * np.maximum(y - 1.15, 0) + st * np.maximum(1.15 - y, 0) * 1.5 + bw * (0.16 * (y - 1) + 0.035 * np.maximum(y, 0) ** 2)
def hull(x, y, side): x, y = np.broadcast_arrays(np.asarray(x, float), np.asarray(y, float)); return np.stack([shift(x, y), y, side * half(x, y)], -1)
def hull_n(x, y, side):
    e = 0.05; n = np.cross(hull(np.asarray(x) + e, y, side) - hull(np.asarray(x) - e, y, side), hull(x, np.asarray(y) + e, side) - hull(x, np.asarray(y) - e, side)); return unit(n) * side
XS = np.concatenate([np.linspace(-17, -9.05, 22), np.linspace(-8.75, 10.6, 44), np.linspace(10.95, 17, 20)]); NY = 22
for sd in (-1, 1):
    t = np.linspace(0, 1, NY + 1); Y = YB + (rail(XS)[:, None] - YB) * t[None]; P = hull(XS[:, None], Y, sd)
    UV = np.stack([np.broadcast_to(XS[:, None] / 4, Y.shape), np.broadcast_to(t[None] * 3, Y.shape)], -1); grid(P, HULL, UV, face=(0, 0, sd))
    # inside of the bulwark
    t2 = np.linspace(0, 1, 4); Yi = (sheer(XS) + 0.9 * (XS < -8.9) + 0.45 * (XS > 10.8))[:, None] * (1 - t2) + rail(XS)[:, None] * t2; Pi = hull(XS[:, None], Yi, sd); Pi[..., 2] -= sd * np.minimum(0.16, np.abs(Pi[..., 2]))
    grid(Pi, WOOD, np.stack([np.broadcast_to(XS[:, None] / 4, Yi.shape), np.broadcast_to(t2 * .4, Yi.shape)], -1), face=(0, 0, -sd))
    # wales, sheer strake, cap rail
    for ty, w, h, m in ((lambda x: 1.62 + 0.10 * sheer(x), 0.10, 0.26, HULL), (lambda x: 2.05 + 0.10 * sheer(x), 0.08, 0.2, HULL), (lambda x: sheer(x) - 0.12, 0.07, 0.16, TRIM), (lambda x: 0.5 * sheer(x) - 0.35, 0.06, 0.16, HULL)):
        y = ty(XS); strip(hull(XS, y, sd), hull_n(XS, y, sd), w, h, m)
    p = hull(XS, rail(XS) + 0.03, sd); n = hull_n(XS, rail(XS), sd); n[:, 1] = 0; n = unit(n); strip(p - n * 0.24, n, 0.34, 0.1, TRIM)
    # snow lying on the cap rail
    k = np.interp(np.arange(0, len(XS) - 1, 0.5), np.arange(len(XS)), XS); hh = 0.05 + 0.13 * rng.random(len(k)); c = hull(k, rail(k) + 0.08, sd); nn = np.stack([np.interp(k, XS, n[:, i]) for i in range(3)], -1)
    prof = [(-0.23, 0), (-0.16, .8), (0, 1), (0.10, .7), (0.13, -0.15)]
    grid(np.stack([c + nn * (a - 0.02) + np.outer(hh * b, [0, 1, 0]) for a, b in prof], 1), SNOW)
# transom
TY = np.linspace(YB, float(rail(np.array(-17.0))), NY + 1); TS = np.linspace(-1, 1, 21)
def transom(s, y):
    s, y = np.broadcast_arrays(np.asarray(s, float), np.asarray(y, float)); b = half(np.full(s.shape, -17.0), y)
    top = 0.35 * (1 - s ** 2) * sm(4.6, 5.9, y)
    return np.stack([shift(np.full(s.shape, -17.0), y) - 0.32 * (1 - s ** 2), y + top, s * b], -1)
grid(transom(TS[None], TY[:, None]), HULL, np.stack(np.broadcast_arrays(TS[None] * 0.7, TY[:, None] / 2.24), -1), face=(-1, 0, 0))
def tframe(s, y): # local axes on the transom: right (+z), up, out
    e = 0.02; r = unit(transom(s + e, y) - transom(s - e, y)); u = unit(transom(s, y + e) - transom(s, y - e)); n = unit(np.cross(u, r)); n = -n if n[0] > 0 else n; return transom(s, y), np.stack([r, u, n])
WY = 3.72
for i, s in enumerate(np.linspace(-0.74, 0.74, 5)):
    p, R = tframe(s, WY); w, h = 0.70, 1.06
    q = np.array([[-w / 2, -h / 2, 0.015], [w / 2, -h / 2, 0.015], [w / 2, h / 2, 0.015], [-w / 2, h / 2, 0.015]]) @ R + p
    G.add(q, [[0, 2, 1], [0, 3, 2]], GLASS, [[0, 0], [1, 0], [1, 1], [0, 1]], np.tile(R[2], (4, 1)))
    for cx, cy, sx, sy in ((-w / 2 - .05, 0, .11, h + .2), (w / 2 + .05, 0, .11, h + .2), (0, -h / 2 - .05, w + .2, .1), (0, h / 2 + .05, w + .2, .1)): box(p + V(cx, cy, .04) @ R, (sx, sy, .12), TRIM, R)
    for cx, cy, sx, sy in ((-w / 6, 0, .025, h), (w / 6, 0, .025, h), (0, -h / 6, w, .025), (0, h / 6, w, .025)): box(p + V(cx, cy, .025) @ R, (sx, sy, .035), TRIM, R)
for y, o, h in ((2.95, .16, .16), (4.5, .2, .18), (5.05, .1, .12), (2.35, .10, .14)):
    s = np.linspace(-1.02, 1.02, 15); p = transom(s, y); n = np.tile(V(-1, 0.15, 0), (15, 1)); strip(p[::-1], unit(n), o, h, TRIM)
s = np.linspace(-1.0, 1.0, 21); p = transom(s, float(rail(np.array(-17.0)))); strip(p[::-1] + V(.2, .05, 0), np.tile(V(-1, 0, 0), (21, 1)), .42, .12, TRIM)
hh = 0.06 + 0.15 * rng.random(21); grid(np.stack([p + V(.2 - a, .1, 0) + np.outer(hh * b, [0, 1, 0]) for a, b in ((0, 0), (.08, .8), (.22, 1), (.36, .75), (.43, -.1))], 1), SNOW)
box(transom(0., 2.62) + V(-.05, 0, 0), (.06, .34, 3.0), PAINT) # name board
# side lights of the great cabin, both sides
for sd in (-1, 1):
    for x, y, w, h in ((-14.6, 3.75, .62, .82), (-12.6, 3.62, .46, .5), (-10.9, 3.5, .46, .5)):
        p = hull(x, y, sd); n = hull_n(x, y, sd); r = unit(V(1, 0.02, 0) - n * n[0]); u = np.cross(n, r) * 1.0; u = u if u[1] > 0 else -u; R = np.stack([r, u, n])
        q = np.array([[-w / 2, -h / 2, 0.03], [w / 2, -h / 2, 0.03], [w / 2, h / 2, 0.03], [-w / 2, h / 2, 0.03]]) @ R + p
        G.add(q, [[0, 1, 2], [0, 2, 3]] if sd > 0 else [[0, 2, 1], [0, 3, 2]], GLASS, [[0, 0], [1, 0], [1, 1], [0, 1]], np.tile(n, (4, 1)))
        for cx, cy, sx, sy in ((-w / 2 - .04, 0, .1, h + .16), (w / 2 + .04, 0, .1, h + .16), (0, -h / 2 - .04, w, .1), (0, h / 2 + .04, w, .1), (0, 0, .03, h), (0, 0, w, .03)): box(p + V(cx, cy, .05) @ R, (sx, sy, .1), TRIM, R)
# rudder and sternpost
box((-15.6, 0.0, 0), (0.9, 3.0, 0.22), HULL, uv=.6)

# ---------- decks (under drifted snow) ----------
def deck(x0, x1, dy, n):
    x = np.linspace(x0, x1, n); zf = np.linspace(-1, 1, 11); b = half(x, sheer(x) + dy + .2) - 0.12
    y = (sheer(x) + dy)[:, None] + 0.10 + 0.28 * np.abs(zf)[None] ** 3 + 0.07 * np.sin(x[:, None] * 1.9 + zf * 3) * np.cos(zf * 5 + x[:, None])
    grid(np.stack(np.broadcast_arrays(shift(x, sheer(x) + dy)[:, None], y, b[:, None] * zf), -1), SNOW)
deck(-17.0, -8.9, 0.9, 16); deck(-9.0, 10.9, 0, 36); deck(10.7, 16.7, 0.45, 12)
for x, dy, w in ((-8.9, .9, 1), (10.8, .45, 1)): b = float(half(np.array(x), sheer(x) + .4)) - .12; box((x, float(sheer(x)) + dy / 2, 0), (.12, dy + .1, 2 * b), WOOD)
def mound(c, r, mat=SNOW, n=12):
    th = np.linspace(0, 2 * np.pi, n + 1); ph = np.linspace(0, 1, 6)
    P = np.array([[c[0] + r[0] * np.cos(a) * np.cos(f * np.pi / 2) ** .6, c[1] + r[1] * np.sin(f * np.pi / 2), c[2] + r[2] * np.sin(a) * np.cos(f * np.pi / 2) ** .6] for f in ph for a in th]).reshape(6, n + 1, 3); grid(P, mat)
# deckhouse with two lit windows a side, hatch, skylight, windlass, chimney
y0 = float(sheer(np.array(4.6)))
box((4.8, y0 + 1.0, 0), (4.0, 2.0, 3.0), WOOD); box((4.8, y0 + 2.06, 0), (4.5, .12, 3.5), TRIM); mound((4.8, y0 + 2.1, 0), (2.25, .34, 1.75), n=16)
for sd in (-1, 1):
    for x in (3.8, 5.8):
        q = np.array([[x - .3, y0 + 1.0, sd * 1.515], [x + .3, y0 + 1.0, sd * 1.515], [x + .3, y0 + 1.55, sd * 1.515], [x - .3, y0 + 1.55, sd * 1.515]]); G.add(q, [[0, 1, 2], [0, 2, 3]] if sd > 0 else [[0, 2, 1], [0, 3, 2]], GLASS, [[0, 0], [1, 0], [1, 1], [0, 1]], np.tile(V(0, 0, sd), (4, 1)))
        for a, b, c, d in ((x, y0 + 1.6, .74, .09), (x, y0 + .95, .74, .09), (x - .34, y0 + 1.27, .08, .6), (x + .34, y0 + 1.27, .08, .6), (x, y0 + 1.27, .03, .55)): box((a, b, sd * 1.53), (c, d, .07), TRIM)
tube([V(6.3, y0 + 2, .7), V(6.3, y0 + 3.0, .7)], .12, IRON); tube([V(6.3, y0 + 3.0, .7), V(6.3, y0 + 3.1, .7)], [.2, .05], SNOW)
yh = float(sheer(np.array(-4.2))); box((-4.4, yh + .35, 0), (2.6, .7, 2.2), WOOD); mound((-4.4, yh + .65, 0), (1.45, .3, 1.25))
yp = float(sheer(np.array(-12.5))) + .9; box((-12.4, yp + .4, 0), (1.7, .7, 1.3), TRIM, taper=.75); mound((-12.4, yp + .74, 0), (.75, .16, .55))
tube([V(13.2, float(sheer(np.array(13.2))) + .95, -1.1), V(13.2, float(sheer(np.array(13.2))) + .95, 1.1)], .3, WOOD, 10)
# ship's wheel
wc = V(-14.9, yp + .95, 0); th = np.linspace(0, 2 * np.pi, 17); tube(np.stack([th * 0 + wc[0], wc[1] + .5 * np.sin(th), wc[2] + .5 * np.cos(th)], -1), .035, WOOD, 5, cap=False)
for a in th[:-1:2]: ropes.append((wc, wc + V(0, .68 * np.sin(a), .68 * np.cos(a)), .02))
box(wc + V(.15, -.45, 0), (.2, .9, .3), WOOD)
# a whaleboat keel-up on skids, starboard
def boat(c, L, B, H, yaw=0):
    u = np.linspace(-1, 1, 19); a = np.linspace(-np.pi / 2, np.pi / 2, 11); w = np.maximum(1 - np.abs(u) ** 2.3, 0) ** .75 * B / 2 + .01; h = H * (1 - .25 * np.abs(u) ** 3)
    P = np.stack(np.broadcast_arrays(u[:, None] * L / 2, h[:, None] * np.cos(a) ** .8, w[:, None] * np.sin(a)), -1); R = np.array([[np.cos(yaw), 0, -np.sin(yaw)], [0, 1, 0], [np.sin(yaw), 0, np.cos(yaw)]])
    grid(P @ R + c, PAINT, np.stack(np.broadcast_arrays(u[:, None] * L / 8, a / 4), -1)); k = np.stack([u * L / 2, h + .03 + .05 * rng.random(19), 0 * u], -1) @ R + c; tube(k, .16, SNOW, 6)
boat(V(-1.2, float(sheer(np.array(-1.2))) + 1.02, 2.35), 6.2, 1.75, .8, .02); boat(V(-1.2, float(sheer(np.array(-1.2))) + 1.02, -2.35), 6.2, 1.75, .8, -.02)
for x in (-3, .6): box((x, float(sheer(np.array(x))) + .95, 0), (.18, .14, 7.4), WOOD)

# ---------- spars, sails, rigging ----------
def rope(a, b, r=.018, sag=.012, n=4):
    a, b = np.asarray(a, float), np.asarray(b, float); t = np.linspace(0, 1, n + 1); d = np.linalg.norm(b - a); p = a + (b - a) * t[:, None]; p[:, 1] -= np.sin(np.pi * t) * d * sag
    for i in range(n): ropes.append((p[i], p[i + 1], r))
def deckedge(x, sd, up=0.0): p = hull(x, rail(np.array(float(x))) + up, sd); return p
MASTS = [dict(x=9.4, k=.94, rake=-.01), dict(x=.4, k=1.0, rake=-.03), dict(x=-9.6, k=.80, rake=-.06)]
def furled(c, ax, half_l, r, heavy):
    """canvas rolled under a yard: bulging between the gaskets, snow along the top"""
    u = np.linspace(-1, 1, 41) * half_l * .92; gask = np.abs(np.sin(u / .95 * np.pi)); fat = r * (1 - .35 * (np.abs(u) / half_l) ** 2) * (.72 + .38 * gask ** .6) * (1 + .15 * rng.normal(size=41).clip(-1, 1))
    droop = heavy * (.35 + .65 * gask) * (1 - (np.abs(u) / half_l) ** 2 * .6)
    pts = c + np.outer(u, ax) + np.outer(-(fat * .75 + droop * .5 + .05), [0, 1, 0]); tube(pts, fat, CANVAS, 9, squash=1.15 + heavy)
    top = pts + np.outer(fat * .8, [0, 1, 0]) + V(0, .16, 0); tube(c + np.outer(u, ax) + np.outer(.10 + .05 * rng.random(41), [0, 1, 0]), .05 + .07 * rng.random(41), SNOW, 6)
    for g in np.arange(-half_l * .88, half_l * .9, .95):
        p = c + ax * g; tube([p + V(.0, .14, 0), p + V(0, -r * 1.3, 0) + np.cross(ax, V(0, 1, 0)) * r * 1.02], .02, ROPE, 4)
    for g in np.arange(-half_l * .95, half_l * .95, .3):
        if rng.random() < .55: icicles.append((*(c + ax * g + V(0, -r * 1.7 - heavy * .8, 0)), .15 + .55 * rng.random() ** 2, .02 + .02 * rng.random()))
yardarms = {}
for mi, m in enumerate(MASTS):
    k, x = m['k'], m['x']; b = V(x, float(sheer(np.array(x))) + (.9 if x < -8.9 else 0), 0); d = unit(V(m['rake'], 1, 0)); at = lambda h, off=0.0, b=b, d=d, k=k: b + d * h * k + V(off, 0, 0); m['at'] = at
    spar(at(-.5 / k), at(11.6), .34, .27, seg=12, n=4); spar(at(10.4, .28), at(17.8, .28), .20, .14, seg=9, n=3); spar(at(16.8, .05), at(22.6, .05), .12, .05, seg=7, n=3)
    for hh in (2.0, 5.0, 8.0): tube([at(hh), at(hh + .14)], .37, IRON, 12)
    # fighting top and crosstrees
    P = at(10.9); box(P + V(.1, 0, 0), (1.9, .12, 3.0), WOOD); mound(P + V(.1, .06, 0), (.95, .16, 1.45)); box(P + V(.1, -.3, 0), (.2, .5, .9), WOOD); box(at(17.2) + V(.1, 0, 0), (.9, .07, 1.7), WOOD)
    m['yards'] = []
    lv = [(8.7, 6.9, .15, .33, .22), (13.4, 5.6, .12, .29, .15), (18.4, 3.9, .085, .22, .06)] if mi < 2 else [(12.2, 4.6, .10, 0, 0), (16.2, 3.4, .08, .2, .06)]
    for j, (hh, hl, r, sr, heavy) in enumerate(lv):
        hl *= k; br = [.16, -.10, .06][mi] + (rng.random() - .5) * .08; tilt = (rng.random() - .5) * .05 + (.09 if (mi, j) == (0, 1) else 0); ax = unit(V(np.sin(br), tilt, np.cos(br))); c = at(hh, .42 if hh < 17 else .2)
        spar(c - ax * hl, c, r * .5, r, n=3); spar(c, c + ax * hl, r, r * .5, n=3); m['yards'].append((c, ax, hl))
        if sr and not (mi == 0 and j == 1): furled(c, ax, hl, sr, heavy)
        elif not sr: tube(c + np.outer(np.linspace(-hl, hl, 21), ax) + np.outer(.09 + .04 * rng.random(21), [0, 1, 0]), .04 + .05 * rng.random(21), SNOW, 6)
        for sd in (-1, 1):
            rope(c + ax * hl * .97 * sd, at(hh + (3.4 if hh < 17 else 2.4)), .014); f = [c + ax * hl * q * sd + V(0, -.12 - .55 * np.sin(np.pi * abs((q - .1) / .85)), 0) + V(.1, 0, 0) for q in np.linspace(.1, .95, 6)]
            for a, e in zip(f[:-1], f[1:]): ropes.append((a, e, .012))
    # shrouds with ratlines, topmast shrouds, backstays
    for sd in (-1, 1):
        feet = [x - 1.9 + i * .72 for i in range(5)]; tops = [at(10.7) + V(-.35 + i * .16, 0, sd * .32) for i in range(5)]; low = [deckedge(f, sd, .18) + V(0, 0, sd * .12) for f in feet]
        for f, t, l in zip(feet, tops, low): rope(l, t, .022, .004); box(l + V(0, -.02, 0), (.15, .3, .1), IRON); ropes.append((l, hull(f, float(sheer(np.array(f))) - .5, sd) + V(0, 0, sd * .1), .025))
        ch = np.array([hull(f, float(sheer(np.array(f))) + .1, sd) for f in np.linspace(feet[0] - .3, feet[-1] + .3, 6)]); strip(ch, np.tile(V(0, 0, sd), (6, 1)), .3, .08, WOOD)
        for y in np.arange(.05, .93, .038):
            a, e = low[0] + (tops[0] - low[0]) * y, low[-1] + (tops[-1] - low[-1]) * y
            ropes.append((a, e, .010))
        for i in range(3): rope(at(10.95) + V(-.6 + i * .6, 0, sd * 1.4), at(17.0, .28) + V(0, 0, sd * .1), .014, .004, 2); rope(at(17.25) + V(-.2 + i * .25, 0, sd * .8), at(21.8, .05), .010, .004, 2) if i < 2 else None
        for q, h in ((2.6, 17), (3.5, 21.8)): rope(at(h), deckedge(x - q, sd, .05), .014, .006, 5)
# braces
for mi in (0, 1):
    for j, (c, ax, hl) in enumerate(MASTS[mi]['yards']):
        to = MASTS[mi + 1]['at']([6.5, 10.6, 16][j])
        for sd in (-1, 1): rope(c + ax * hl * .96 * sd, to + V(0, 0, sd * .3), .011, .02, 5)
# the fore topsail has broken out of its gaskets and frozen as it hangs
c, ax, hl = MASTS[0]['yards'][1]; U = np.linspace(-1, 1, 45); W = np.linspace(0, 1, 23); UU, WW = np.meshgrid(U, W, indexing='ij')
foot = .78 + .10 * np.sin(UU * 5 + 1) + .10 * np.sin(UU * 13) + .05 * np.sin(UU * 31) - .55 * np.exp(-((UU - .32) / .045) ** 2) - .42 * np.exp(-((UU + .55) / .03) ** 2) - .3 * np.exp(-((UU + .05) / .02) ** 2) - .4 * sm(.75, 1, UU)
Hs = WW * np.maximum(foot, .1) * 4.3; belly = np.sin(np.pi * np.clip(Hs / 5, 0, 1)) * (.55 + .25 * np.sin(UU * 3)) + .10 * np.sin(UU * 26 + Hs * 1.1) * np.minimum(Hs, 1); fwd = unit(np.cross(V(0, 1, 0), ax))
P = c + UU[..., None] * hl * (.93 - .05 * WW[..., None]) * ax + np.stack([0 * Hs, -.12 - Hs, 0 * Hs], -1) + belly[..., None] * fwd
grid(P, CANVAS, np.stack([UU * 1.2, Hs / 4], -1), face=fwd); grid(P + fwd * -.012, CANVAS, np.stack([UU * 1.2, Hs / 4], -1), face=-fwd)
tube(c + np.outer(np.linspace(-hl, hl, 31), ax) + np.outer(.12 + .05 * rng.random(31), [0, 1, 0]), .05 + .07 * rng.random(31), SNOW, 6)
for i in range(0, 45, 1):
    if rng.random() < .5: icicles.append((*P[i, -1], .15 + .5 * rng.random() ** 2, .02))
# spanker gaff and boom with the sail brailed up
mz = MASTS[2]['at']; bm = [mz(2.6) + V(-.4, 0, 0), mz(2.6) + V(-9.6, .75, 0)]; gf = [mz(9.6) + V(-.3, 0, 0), mz(9.6) + V(-6.4, 3.1, 0)]
spar(*bm, .15, .09, n=4); spar(*gf, .12, .07, n=4); t = np.linspace(.04, .95, 26)[:, None]
tube(bm[0] * (1 - t) + bm[1] * t + V(0, .3, 0), .16 + .1 * np.abs(np.sin(t[:, 0] * 30)), CANVAS, 8); tube(bm[0] * (1 - t) + bm[1] * t + V(0, .52, 0), .10 + .05 * rng.random(26), SNOW, 6)
rope(gf[1], bm[1], .012); rope(gf[1], MASTS[2]['at'](16.5), .012); [rope(bm[1], deckedge(-16.4, sd), .014) for sd in (-1, 1)]
for g in np.linspace(.1, 1, 22): icicles.append((*(bm[0] * (1 - g) + bm[1] * g + V(0, -.1, 0)), .12 + .6 * rng.random() ** 2, .022))
# bowsprit, jib-boom, dolphin striker and head stays
s0 = V(16.2, float(rail(np.array(16.6))) - .1, 0); sd_ = unit(V(1, .33, 0)); s1, s2 = s0 + sd_ * 6.4, s0 + sd_ * 11.2
spar(s0 - sd_ * 2, s1, .30, .2, seg=11, n=5); spar(s1 - sd_ * 1.6 + V(0, .3, 0), s2 + V(0, .3, 0), .13, .06, n=3); spar(s1, s1 + V(-.2, -2.0, 0), .08, .05)
tube((s0 - sd_ * 1) + np.outer(np.linspace(0, 9.5, 31), sd_) + np.outer(.26 - .012 * np.arange(31) * .6 + .05 * rng.random(31), [0, 1, 0]), .06 + .07 * rng.random(31), SNOW, 6)
fm, mm, zm = (m['at'] for m in MASTS); ds = s1 + V(-.2, -2.0, 0); stem = hull(16.9, 1.6, 1) * V(1, 1, 0)
for a, b_, r in ((fm(10.7), s0 + sd_ * 2.5, .03), (fm(11), s1, .024), (fm(17), s1 + sd_ * 2.2, .016), (fm(17.4), s2, .016), (fm(21.8), s2, .012), (mm(10.7), fm(.8), .03), (mm(17), fm(10.8), .018), (mm(21.8), fm(17.4), .013), (zm(10.7), mm(1), .024), (zm(17), mm(10.8), .015), (zm(21.5), mm(16), .012), (ds, s2, .015), (ds, stem, .015), (s1, stem, .024)): rope(a, b_, r, .008, 6)
for sd in (-1, 1): rope(s1, hull(14.5, 3.4, sd), .018); rope(s2, hull(13.8, 4.4, sd), .012)
for g in np.linspace(0, 1, 46):
    if rng.random() < .85: icicles.append((*(s0 + sd_ * 10.8 * g + V(0, -.22 + .1 * g, (rng.random() - .5) * .15)), (.2 + 1.0 * rng.random() ** 2) * (1 - .5 * g), .03 + .03 * rng.random()))
# icicles under the rails, wales and the stern cornice
for sd in (-1, 1):
    for x in np.arange(-16.5, 15.5, .21):
        if rng.random() < .62: icicles.append((*(hull(x, float(rail(np.array(x))) - .02, sd) + V(0, 0, sd * .07)), .1 + .85 * rng.random() ** 3, .018 + .025 * rng.random()))
        if rng.random() < .3: icicles.append((*(hull(x, 1.92, sd) + V(0, 0, sd * .1)), .1 + .6 * rng.random() ** 2, .02 + .02 * rng.random()))
for s in np.arange(-.98, .98, .035):
    if rng.random() < .7: icicles.append((*(transom(s, 4.42) + V(-.18, 0, 0)), .08 + .5 * rng.random() ** 2.5, .016 + .016 * rng.random()))
    if rng.random() < .7: icicles.append((*(transom(s, 2.28) + V(-.08, 0, 0)), .1 + .9 * rng.random() ** 2, .02 + .025 * rng.random()))

# ---------- lanterns ----------
lamps = []
def lantern(p, s=1.0, hang=False):
    p = np.asarray(p, float); a = np.arange(7) / 6 * 2 * np.pi; ring = lambda r, y: p + np.stack([r * np.cos(a), a * 0 + y, r * np.sin(a)], -1) * s
    grid(np.stack([ring(.15, 0), ring(.21, .46)], 0), LAMP, np.stack([np.stack([a, a * 0], -1), np.stack([a, a * 0 + 1], -1)], 0), core=p + V(0, .23 * s, 0))
    grid(np.stack([ring(.24, .46), ring(.17, .58), ring(.05, .70), ring(.03, .8)], 0), IRON, core=p + V(0, .4 * s, 0)); grid(np.stack([ring(.0, -.08), ring(.17, -.06), ring(.17, .0)], 0), IRON, core=p + V(0, .2 * s, 0))
    for i in range(6): tube([ring(.16, 0)[i], ring(.22, .46)[i]], .014 * s, IRON, 4)
    tube([p + V(0, .54 * s, 0), p + V(0, .68 * s, 0)], [.2 * s, .07 * s], SNOW, 7); lamps.append((*(p + V(0, .23 * s, 0)), s))
ty = float(rail(np.array(-17.0)))
for s, k in ((-.78, 1.05), (0, 1.5), (.78, 1.05)):
    b = transom(s, ty) + V(-.12, .1, 0); tube([b, b + V(-.25, .35, 0), b + V(-.32, .75, 0)], .04, IRON, 6); lantern(b + V(-.32, .83, 0), k)
lantern(MASTS[1]['at'](4.6) + V(.55, -.2, 0), .9); box(MASTS[1]['at'](4.6) + V(.35, .55, 0), (.7, .05, .05), IRON)
lantern(MASTS[0]['at'](4.0) + V(-.6, -.2, .1), .8); box(MASTS[0]['at'](4.0) + V(-.35, .47, .1), (.7, .05, .05), IRON)

# ---------- on the ice by her side ----------
# she lies heeled over, the camp does not: model it level, then turn it back into her frame
HEEL, TRIM_ = 0.075, 0.02; ch_, sh_, cp, sp = np.cos(HEEL), np.sin(HEEL), np.cos(TRIM_), np.sin(TRIM_)
LV = np.array([[1, 0, 0], [0, ch_, -sh_], [0, sh_, ch_]]) @ np.array([[cp, -sp, 0], [sp, cp, 0], [0, 0, 1]]); mark = (len(G.P), len(ropes), len(lamps)); GL = .40
GX = -4.0; gy = float(rail(np.array(GX))); top = LV @ (hull(GX, gy, 1) + V(0, -.75, .1)); foot_ = V(GX - 1.2, GL, 10.6); n = 15
ax = unit(foot_ - top); side_ = unit(np.cross(ax, V(0, 1, 0))); R = np.stack([side_, np.cross(side_, ax), ax]); Lg = np.linalg.norm(foot_ - top); box((top + foot_) / 2, (.95, .07, Lg), WOOD, R)
for i in range(n): box(top + ax * Lg * (i + .5) / n + V(0, .06, 0), (.95, .05, .06), WOOD, R)
for sd in (-1, 1):
    ps = [top + ax * Lg * q + side_ * .5 * sd for q in (0.02, .35, .68, .98)]
    for p in ps: tube([p, p + V(0, 1.0, 0)], .03, WOOD, 6)
    for a, e in zip(ps[:-1], ps[1:]): rope(a + V(0, .95, 0), e + V(0, .95, 0), .016, .05)
pole = foot_ + V(1.5, -.3, .6); tube([pole, pole + V(.05, 2.5, 0)], .05, WOOD, 7); tube([pole + V(.03, 2.35, 0), pole + V(-.45, 2.4, .1)], .03, WOOD, 5); lantern(pole + V(-.42, 1.62, .1), .95); ropes.append((pole + V(-.42, 2.4, .1), pole + V(-.42, 2.2, .1), .012))
def crate(c, s, yaw): R = np.array([[np.cos(yaw), 0, -np.sin(yaw)], [0, 1, 0], [np.sin(yaw), 0, np.cos(yaw)]]); s = np.array(s); box(c, s, WOOD, R, uv=1.6); box(np.asarray(c) + V(0, s[1] / 2 + .035, 0), (s[0] * .96, .07, s[2] * .96), SNOW, R); [box(np.asarray(c) + (V(q * s[0] * .5, 0, 0) @ R), (.05, s[1], s[2] + .04), TRIM, R) for q in (-.85, .85)]
f = foot_; crate(f + V(3.2, .2, -1.0), (.9, .62, .62), .3); crate(f + V(4.1, .18, -.4), (.8, .55, .6), -.5); crate(f + V(3.45, .78, -.85), (.7, .5, .5), .75)
tube([f + V(2.5, -.1, -1.7), f + V(2.5, .28, -1.7), f + V(2.5, .68, -1.7)], [.26, .31, .26], WOOD, 12); tube([f + V(2.5, .68, -1.7), f + V(2.5, .76, -1.7)], [.25, .12], SNOW, 10)
# sledge
sc = f + V(-2.4, .02, .9); yw = .5; Rz = np.array([[np.cos(yw), 0, -np.sin(yw)], [0, 1, 0], [np.sin(yw), 0, np.cos(yw)]])
for q in (-.34, .34): u = np.linspace(0, 1, 9); tube(np.stack([-1.3 + 2.9 * u, .04 + .38 * sm(.72, 1, u), q + 0 * u], -1) @ Rz + sc, .035, WOOD, 6)
for u in np.linspace(-1.1, .8, 5): box(V(u, .27, 0) @ Rz + sc, (.1, .05, .85), WOOD, Rz); [box(V(u, .15, q) @ Rz + sc, (.05, .22, .04), WOOD, Rz) for q in (-.34, .34)]
box(V(-.2, .5, 0) @ Rz + sc, (1.5, .42, .62), CANVAS, Rz, taper=.8); mound(V(-.2, .68, 0) @ Rz + sc, (.72, .12, .34)); rope(V(1.55, .4, .3) @ Rz + sc, V(3.6, .03, .5) @ Rz + sc, .014, .03)

for i in range(mark[0], len(G.P)): G.P[i] = G.P[i] @ LV; G.N[i] = G.N[i] @ LV
ropes[mark[1]:] = [(a @ LV, e @ LV, r) for a, e, r in ropes[mark[1]:]]; lamps[mark[2]:] = [(*(np.array(l[:3]) @ LV), l[3]) for l in lamps[mark[2]:]]

def build():
    P, N, UV, F, M = G.out(); return dict(P=P, N=N, UV=UV, F=F, M=M, ropes=np.array([np.concatenate([a, b, [r]]) for a, b, r in ropes]), icicles=np.array(icicles), lamps=np.array(lamps))
if __name__ == '__main__':
    d = build(); print({k: v.shape for k, v in d.items()}, 'tris', len(d['F']), np.isnan(d['P']).sum())
