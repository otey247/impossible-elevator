"""The reef builders of The Deep, grown by rule. Masks: R = growing tip or rim, G = part variation, B = polyps / hollow.
   PYTHONPATH=/tmp/bpyenv python3 scripts/bake/deep/corals.py  ->  scratch/corals.pkl (packed by pack.py)"""
import os, sys, pickle, numpy as np
sys.path.insert(0, os.path.dirname(__file__))
from geo import *

rng = np.random.default_rng(5)
R = lambda a=0.0, b=1.0: float(rng.uniform(a, b))
UP = np.array([0, 1.0, 0])


def rand_dir(up=0.0):
    v = rng.standard_normal(3); v = v / np.linalg.norm(v); v[1] += up
    return v / np.linalg.norm(v)


def staghorn(n_main=8, gens=3, length=0.23, r0=0.037, spread=0.9, up=0.55, sides=5, seed=1):
    """Acropora thicket: branches fork, bend up to the light and avoid each other."""
    global rng; rng = np.random.default_rng(seed)
    parts, tips = [], []
    def grow(p, d, L, r, g):
        n = 3 if g < gens else 2; pts = [p]; q = d
        for i in range(n):
            q = unit(q + UP * 0.10 * up + rand_dir() * 0.13); pts.append(pts[-1] + q * L / n)
        pts = np.array(pts); t = np.linspace(0, 1, n + 1)
        rr = r * (1 - 0.34 * t); last = g == gens
        if last: rr = r * (1 - 0.5 * t ** 1.5)
        k = (g + t) / (gens + 1)
        m = np.stack([np.clip((k - 0.55) / 0.45, 0, 1) ** 1.5 if last else k * 0.12, np.full(n + 1, R()), np.zeros(n + 1)], 1)
        parts.append(tube(pts, rr, max(4, sides - (1 if g > 1 else 0)), m, cap=last, start=R(0, 6)))
        tips.append(pts[-1])
        if last: return
        kids = 2 + (R() < 0.45)
        for i in range(kids):
            nd = unit(q + unit(np.cross(q, rand_dir())) * R(0.55, 1.0) * spread * 0.8 + UP * up * 0.45)
            for _ in range(5): # look for open water
                probe = pts[-1] + nd * L * 0.8
                if min(np.linalg.norm(probe - x) for x in tips[-60:]) > L * 0.42: break
                nd = unit(q + unit(np.cross(q, rand_dir())) * R(0.6, 1.2) * spread + UP * up * 0.45)
            grow(pts[-1], nd, L * R(0.62, 0.92), rr[-1], g + 1)
        if R() < 0.6: # a side twig half way
            grow(pts[1], unit(q + rand_dir(0.4) * 1.1), L * 0.5, rr[1] * 0.66, gens)
    for i in range(n_main):
        a = i / n_main * TAU + R(-0.3, 0.3); lean = R(0.25, 1.0) * spread
        grow(np.array([np.cos(a) * 0.07, -0.05, np.sin(a) * 0.07]), unit(np.array([np.cos(a) * lean, 1.0, np.sin(a) * lean])), length * R(0.8, 1.15), r0, 0)
    return merge(parts)


def table(seed=2, rad=0.75, fingers=300):
    """Table Acropora: a flat fan of fused branches carried on a foot, bristling with short upright fingers."""
    global rng; rng = np.random.default_rng(seed)
    parts = []; na, nr = 44, 7
    ph = rng.uniform(0, TAU, 5)
    edge = lambda a: rad * (1 + 0.10 * np.sin(2 * a + ph[0]) + 0.07 * np.sin(3 * a + ph[1]) + 0.05 * np.sin(7 * a + ph[2]) + 0.035 * np.sin(13 * a + ph[3]))
    lift = lambda r, a: 0.36 + 0.10 * (r / rad) ** 2 + 0.03 * np.sin(2 * a + ph[4]) * r / rad
    a = np.arange(na) / na * TAU; V = []; C = []
    for side in (0, 1):
        for j in range(nr + 1):
            f = j / nr; rr = edge(a) * (0.06 + 0.94 * f)
            y = lift(rr, a) - (0 if side == 0 else 0.05 * (1 - f) ** 0.5 + 0.008)
            V.append(np.stack([np.cos(a) * rr, y, np.sin(a) * rr], 1))
            C.append(np.stack([np.full(na, max(0, f - 0.85) / 0.15 * (0.7 if side == 0 else 0.2)), np.full(na, 0.4), np.full(na, 0.0)], 1))
    V = np.concatenate(V); C = np.concatenate(C); F = []
    for side in (0, 1):
        for j in range(nr):
            for i in range(na):
                p = (side * (nr + 1) + j) * na + i; q = (side * (nr + 1) + j) * na + (i + 1) % na
                t = [[p, q, p + na], [q, q + na, p + na]]
                F += t if side == 0 else [x[::-1] for x in t]
    for i in range(na):
        p = nr * na + i; q = nr * na + (i + 1) % na; o = (nr + 1) * na
        F += [[p, q, p + o], [q, q + o, p + o]]
    parts.append((V, np.array(F), C))
    parts.append(tube([[0.02, -0.1, 0], [0.03, 0.1, 0.01], [0, 0.26, 0], [0, 0.36, 0]], [0.13, 0.085, 0.10, 0.2], 9, np.zeros((4, 3)), cap=False))
    gold = 2.39996
    for i in range(fingers):
        a = i * gold; r = np.sqrt((i + 0.5) / fingers) * edge(a) * 0.985; f = r / rad
        h = R(0.045, 0.085) * (1.0 if f < 0.85 else 0.75); out = max(0, f - 0.7) * 2.2
        b = np.array([np.cos(a) * r, lift(r, a) - 0.006, np.sin(a) * r]); d = unit(np.array([np.cos(a) * out, 1, np.sin(a) * out]) + rand_dir() * 0.25)
        parts.append(tube([b, b + d * h * 0.55, b + d * h], [0.021, 0.016, 0.010], 4, [[0.05, R(), 0], [0.4, 0.5, 0], [1, 0.5, 0]], start=R(0, 6)))
    return merge(parts)


def bush(seed=3, n=70, rad=0.3, flat=1.6):
    """Pocillopora: a tight dome of stubby, slightly flattened lobes."""
    global rng; rng = np.random.default_rng(seed)
    parts = []
    for i in range(n):
        y = 1 - (i + 0.5) / n * 0.95; a = i * 2.39996; s = np.sqrt(1 - y * y)
        d = unit(np.array([np.cos(a) * s, y, np.sin(a) * s]) + rand_dir() * 0.16); L = rad * R(0.82, 1.08)
        p0 = d * rad * 0.25; p1 = d * L * 0.78 + rand_dir() * 0.02; p2 = d * L; v = R()
        r = rad * R(0.085, 0.115)
        parts.append(tube([p0, p1, p2], [r * 0.7, r * 1.05, r * 0.78], 6, [[0, v, 0], [0.35, v, 0], [1, v, 0]], squash=flat, start=R(0, 6)))
    return merge(parts)


def foliose(seed=4, plates=17, rad=0.5):
    """Montipora / Turbinaria: thin plates curling out of one another in whorls."""
    global rng; rng = np.random.default_rng(seed)
    parts = []
    for i in range(plates):
        f = i / plates; yaw = i * 2.39996 + R(-0.2, 0.2); size = rad * (0.62 + 0.5 * (1 - f)) * R(0.85, 1.15); width = R(1.5, 2.3); tilt = 0.18 + 1.05 * f ** 0.8 + R(-0.1, 0.1)
        nu, nv = 11, 5; ph = R(0, 6); V, C, v0 = [], [], R()
        for j in range(nv + 1):
            t = j / nv
            for k in range(nu + 1):
                u = (k / nu - 0.5); a = u * width
                wav = np.sin(a * 5 + ph) * 0.05 * t * t + np.sin(a * 11 + ph * 2) * 0.022 * t ** 3
                r = size * (0.12 + 0.88 * t) * (1 - 0.35 * (2 * abs(u)) ** 3) * (1 + 0.05 * np.sin(a * 9 + ph))
                h = r * np.sin(tilt) * (1 - 0.1 * t) + size * (wav + 0.22 * t * t)
                q = r * np.cos(tilt)
                V.append([np.cos(yaw + a) * q, f * rad * 0.35 + h, np.sin(yaw + a) * q]); C.append([max(0, t - 0.8) / 0.2, v0, 0])
        F = []
        for j in range(nv):
            for k in range(nu):
                p = j * (nu + 1) + k; F += [[p, p + 1, p + nu + 1], [p + 1, p + nu + 2, p + nu + 1]]
        parts.append((np.array(V), np.array(F), np.array(C)))
    return merge(parts)


def grid(lo, hi, h):
    ax = [np.arange(a, b + h, h) for a, b in zip(lo, hi)]
    return np.stack(np.meshgrid(*ax, indexing='ij'), -1)


def lobes(seed=5, n=26, rad=0.5, tris=1500):
    """Porites: a boulder of merged knuckles."""
    global rng; rng = np.random.default_rng(seed)
    P = grid((-0.75, -0.25, -0.75), (0.75, 0.75, 0.75), 0.03); D = np.linalg.norm(P * [1, 1.25, 1], axis=-1) - rad * 0.72
    for i in range(n):
        y = 1 - (i + 0.5) / n * 1.0; a = i * 2.39996; s = np.sqrt(1 - y * y); c = np.array([np.cos(a) * s, y * 0.8, np.sin(a) * s]) * rad * R(0.72, 0.98)
        D = smin(D, np.linalg.norm(P - c, axis=-1) - rad * R(0.17, 0.32), 0.045)
    V, F = surface_nets(D, (-0.75, -0.25, -0.75), 0.03)
    N = normals(V, F); C = np.stack([np.clip(N[:, 1], 0, 1) * 0.5, np.full(len(V), 0.5), np.zeros(len(V))], 1)
    return decimate((V, F, C), tris)


def brain(seed=6):
    """A dome for the meander texture; the groove pattern itself is drawn in the shader."""
    global rng; rng = np.random.default_rng(seed)
    P = grid((-0.7, -0.25, -0.7), (0.7, 0.65, 0.7), 0.035)
    D = np.linalg.norm(P * [1, 1.35, 1], axis=-1) - 0.52 + 0.03 * np.sin(P[..., 0] * 7 + 1) * np.cos(P[..., 2] * 6) + 0.02 * np.sin(P[..., 1] * 11 + P[..., 0] * 5)
    V, F = surface_nets(D, (-0.7, -0.25, -0.7), 0.035)
    return decimate((V, F, np.stack([np.zeros(len(V)), np.full(len(V), 0.5), np.ones(len(V))], 1)), 900)


def tubes(seed=7, n=8):
    """Aplysina / Callyspongia: a family of open pipes."""
    global rng; rng = np.random.default_rng(seed)
    parts = []
    for i in range(n):
        a = i * 2.39996; lean = R(0.05, 0.32) * (1 + i / n); L = R(0.38, 0.85) * (1 - 0.4 * i / n); r = R(0.05, 0.075); v = R()
        b = np.array([np.cos(a), 0, np.sin(a)]) * (0.03 + 0.10 * i / n) + [0, -0.05, 0]; d = unit(np.array([np.cos(a) * lean, 1, np.sin(a) * lean]))
        pts, rr, m = [], [], []; k = 7
        for j in range(k + 1):
            t = j / k; pts.append(b + d * L * t + UP * 0.06 * t * t + np.array([np.sin(t * 5 + a), 0, np.cos(t * 4 + a)]) * 0.012); rr.append(r * (0.62 + 0.5 * t ** 0.7) * (1 + 0.07 * np.sin(t * 17 + a))); m.append([t ** 3 * 0.7, v, 0])
        pts.append(pts[-1] + d * 0.012); rr.append(rr[-1] * 0.93); m.append([1, v, 0])
        pts.append(pts[-1] - d * 0.03); rr.append(rr[-1] * 0.78); m.append([0.5, v, 0.6])
        pts.append(pts[-1] - d * 0.16); rr.append(rr[-1] * 0.7); m.append([0.0, v, 1])
        # frames: the inner wall runs back down, so skin it with fixed axes
        T = d; N = unit(np.cross(T, [0.3, 0.1, 1.0])); B = np.cross(T, N); s = 9
        an = np.arange(s) / s * TAU
        V = np.concatenate([p + (np.cos(an)[:, None] * N + np.sin(an)[:, None] * B) * q for p, q in zip(pts, rr)]); C = np.repeat(np.array(m), s, 0)
        I, J = np.meshgrid(np.arange(len(pts) - 1), np.arange(s), indexing='ij'); p = (I * s + J).ravel(); q = (I * s + (J + 1) % s).ravel()
        parts.append((V, np.concatenate([np.stack([p, q, p + s], 1), np.stack([q, q + s, p + s], 1)]), C))
    return merge(parts)


def barrel(seed=8):
    """Xestospongia: a ribbed vase big enough to sit in."""
    global rng; rng = np.random.default_rng(seed)
    s = 52; an = np.arange(s) / s * TAU
    prof = [(0.20, -0.08, 0, 0), (0.27, 0.08, 0.05, 0), (0.34, 0.28, 0.1, 0), (0.385, 0.5, 0.15, 0), (0.38, 0.72, 0.3, 0), (0.33, 0.9, 0.7, 0), (0.29, 0.93, 1, 0), (0.25, 0.88, 0.5, 0.5), (0.24, 0.65, 0, 0.9), (0.2, 0.35, 0, 1), (0.0, 0.3, 0, 1)]
    V, C = [], []
    for i, (r, y, t, hol) in enumerate(prof):
        rib = 1 + (0.17 if hol == 0 else 0.04) * np.abs(np.sin(an * 6.5 + np.sin(y * 5) * 0.35)) ** 0.7 - 0.07 + 0.03 * np.sin(an * 2 + 1) + 0.02 * np.sin(an * 5 + y * 9)
        V.append(np.stack([np.cos(an) * r * rib, y + 0.02 * np.sin(an * 3) * (y > 0.5) + 0.0 * an, np.sin(an) * r * rib], 1)); C.append(np.tile([t, 0.5, hol], (s, 1)))
    V, C = np.concatenate(V), np.concatenate(C)
    I, J = np.meshgrid(np.arange(len(prof) - 1), np.arange(s), indexing='ij'); p = (I * s + J).ravel(); q = (I * s + (J + 1) % s).ravel()
    return V, np.concatenate([np.stack([p, p + s, q], 1), np.stack([q, p + s, q + s], 1)]), C


def soft(seed=9, lod=0):
    """Dendronephthya: a glassy trunk carrying clouds of bright polyps. Loose buds do not survive decimation, so each level is grown."""
    global rng; rng = np.random.default_rng(seed)
    parts = []; buds = []
    def grow(p, d, L, r, g):
        pts = [p, p + d * L * 0.5 + rand_dir() * 0.012, p + unit(d + UP * 0.15) * L]
        if lod < 2 or g < 2: parts.append(tube(pts, [r, r * 0.8, r * 0.6], [[7, 5, 4], [5, 3, 3], [3, 3, 3]][lod][g], [[0, 0.3, 0]] * 3, cap=False))
        if g == 2: buds.append(pts[-1]); return
        kids = 9 if g == 0 else 4
        for i in range(kids):
            t = 0.32 + 0.68 * (i + 1) / kids; a = i * 2.39996 + R(0, 0.5); s = unit(np.cross(d, [0.3, 0.2, 0.9])); w = np.cross(d, s)
            grow(p + d * L * t, unit(d * R(0.35, 0.8) + np.cos(a) * s + np.sin(a) * w), L * (R(0.42, 0.55) * (1.25 - 0.6 * t) if g == 0 else R(0.4, 0.6)), r * 0.45, g + 1)
    grow(np.array([0, -0.05, 0.0]), unit(np.array([0.12, 1, 0.05])), 0.5, 0.042, 0)
    ico = np.array([[0, 1, 0], [0.95, 0.1, 0], [0.0, 0.1, 0.95], [-0.95, 0.1, 0], [0, 0.1, -0.95], [0, -0.7, 0]], float)
    icf = np.array([[0, 2, 1], [0, 3, 2], [0, 4, 3], [0, 1, 4], [5, 1, 2], [5, 2, 3], [5, 3, 4], [5, 4, 1]])
    for b in buds:
        for i in range([8, 2, 1][lod]):
            r = R(0.016, 0.03) * [1, 1.9, 2.7][lod]; parts.append((ico * r + b + rand_dir(0.1) * R(0.01, 0.045), icf, np.tile([R(0.5, 1), R(), 1], (6, 1))))
    return merge(parts)


def fingers(seed=10, n=22, L=0.5):
    """Leather coral / sea whips: a clump of long soft fingers."""
    global rng; rng = np.random.default_rng(seed)
    parts = []
    for i in range(n):
        a = i * 2.39996; f = np.sqrt((i + 0.5) / n); d = unit(np.array([np.cos(a) * f * 0.8, 1, np.sin(a) * f * 0.8])); h = L * R(0.6, 1.1) * (1 - 0.35 * f); v = R()
        p = np.array([np.cos(a), 0, np.sin(a)]) * f * 0.12; pts = [p + [0, -0.04, 0]]
        for j in range(4): d = unit(d + UP * 0.12 + rand_dir() * 0.16); pts.append(pts[-1] + d * h / 4)
        parts.append(tube(pts, np.array([0.022, 0.02, 0.018, 0.016, 0.012]) * R(0.8, 1.2), 5, [[j / 4 * 0.9, v, 0] for j in range(5)]))
    return merge(parts)


def clutter(seed=11):
    """A square metre of small stuff to fill the gaps between big colonies."""
    global rng; rng = np.random.default_rng(seed)
    kinds = [lambda s: decimate(bush(s, 22, 0.2), 240), lambda s: fingers(s, 7, 0.24), lambda s: decimate(lobes(s, 14, 0.3, 500), 130), lambda s: decimate(foliose(s, 6, 0.26), 260), lambda s: staghorn(4, 2, 0.12, 0.016, sides=4, seed=s)]
    parts = []
    for i in range(13):
        a = i * 2.39996; r = 0.56 * np.sqrt((i + 0.3) / 13); v, f, c = kinds[i % 5](seed * 50 + i); s = R(0.55, 1.0); yaw = R(0, TAU)
        rot = np.array([[np.cos(yaw), 0, np.sin(yaw)], [0, 1, 0], [-np.sin(yaw), 0, np.cos(yaw)]])
        c = c.copy(); c[:, 1] = i / 13 # each piece picks its own colour from the pair
        parts.append((v @ rot.T * s + [np.cos(a) * r, -0.02, np.sin(a) * r], f, c))
    return merge(parts)


if __name__ == '__main__':
    fresh()
    out = {}
    # three levels: in reach, a few metres off (name_), and beyond (name__)
    for name, fn, mid, far in [('staghornA', lambda: staghorn(seed=1), 900, 300), ('staghornB', lambda: staghorn(7, 3, 0.26, 0.04, 1.25, 0.25, seed=21), 800, 280), ('table', table, 1000, 240),
                               ('bush', bush, 560, 170), ('foliose', foliose, 520, 180), ('lobes', lobes, 400, 110), ('brain', brain, 260, 80), ('tubes', tubes, 400, 130), ('barrel', barrel, 300, 300),
                               ('soft', soft, 620, 180), ('fingers', fingers, 360, 150), ('clutter', clutter, 800, 240)]:
        m = fn(); print(name, len(m[1]), 'size', np.ptp(m[0], 0).round(2))
        levels = (m, soft(lod=1), soft(lod=2)) if name == 'soft' else (m, decimate(m, mid), decimate(m, far)); print('   ', [len(l[1]) for l in levels])
        for suffix, lod in zip(('', '_', '__'), levels): out[name + suffix] = (lod, occlusion(lod, dist=0.6, two_sided=name == 'foliose'))
    pickle.dump(out, open('scratch/corals.pkl', 'wb'))
