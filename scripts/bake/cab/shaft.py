"""What the lift shaft is made of: eight tiles for src/cab/shaft.js, each 1.6 m wide and wrapping both ways.

    python3 scripts/bake/cab/shaft.py            writes src/assets/cab/shaft.webp (4 x 2 tiles of 512) and scratch/cab/*.png
"""
import os, sys
import numpy as np
from PIL import Image
sys.path.insert(0, os.path.dirname(__file__))
from lib import *
from scipy import ndimage as ndi

ROOT = os.path.join(os.path.dirname(__file__), '../../..')
M = 1.6
Y, X = np.mgrid[0:N, 0:N].astype(float)
P = lambda metres: metres / M * N    # metres to pixels
rng = np.random.default_rng(5)


def cells(n, seed, jitter=0.9, sx=1.0, sy=1.0):
    """Nearest and second nearest of n scattered points (wrapping), and which one is nearest."""
    from scipy.spatial import cKDTree
    r = np.random.default_rng(seed)
    pts = r.random((n, 2)) * N
    all_, ids = [], []
    for ox in (-N, 0, N):
        for oy in (-N, 0, N): all_.append(pts + [ox, oy]); ids.append(np.arange(n))
    all_ = np.concatenate(all_); ids = np.concatenate(ids)
    d, i = cKDTree(all_ * [sx, sy]).query(np.stack([X.ravel() * sx, Y.ravel() * sy], -1), k=2)
    return d[:, 0].reshape(N, N), d[:, 1].reshape(N, N), ids[i[:, 0]].reshape(N, N), all_[i[:, 0]].reshape(N, N, 2)


def concrete():
    """Cast against rough boards: their edges, their grain, tie holes, and decades of water."""
    board = P(0.16); wob = field(3, 1, 3, 1) * 1.2
    row = np.floor((Y + wob) / board).astype(int) % 10; v = ((Y + wob) % board) / board
    tone = np.random.default_rng(3).random(10)[row]
    grain = field(1.6, 4, 14, 1); big = field(2.8, 5); fine = field(0.7, 6)
    step = np.random.default_rng(8).normal(0, 0.0016, 10)[row]
    fin = np.exp(-((np.minimum(v, 1 - v) * board) / 1.6) ** 2)
    h = step + grain * 0.00035 + fine * 0.00018 + fin * 0.0028 * (0.4 + 0.6 * unit(field(2, 9, 4, 1)))
    holes = smooth(1.5, 2.6, field(1.4, 10, low=30)); h -= holes * 0.0016
    for cx, cy in ((0.27, 0.22), (0.77, 0.22), (0.27, 0.72), (0.77, 0.72)):
        d = np.hypot(X - cx * N, Y - cy * N); h -= smooth(P(0.017), P(0.012), d) * 0.012; tone = tone - 0.35 * np.exp(-(d / P(0.035)) ** 2)
    streak = unit(field(2.2, 11, 1, 9)); damp = smooth(0.52, 0.85, unit(big) * 0.6 + streak * 0.5)
    lime = smooth(0.66, 0.9, unit(field(2.0, 12, 1, 7)) * 0.7 + unit(field(3, 13)) * 0.35)
    a = mix([0.200, 0.186, 0.165], [0.310, 0.292, 0.262], unit(big * 0.5 + fine * 0.35 + (tone - 0.5) * 2.2 + grain * 0.3))
    a = mix(a, [0.085, 0.074, 0.060], damp * 0.72); a = mix(a, [0.46, 0.44, 0.40], lime * 0.5)
    rust = smooth(0.80, 0.97, unit(field(2.2, 14, 1, 12)) * 0.75 + unit(field(3, 15)) * 0.35); a = mix(a, [0.20, 0.085, 0.032], rust * 0.6)
    return lit(a, h, M, 1.1, 0.5)


def brick():
    """Fletton brick in English bond, sooty, with lime mortar that has washed out here and there."""
    ch = N / 20; bw = N / 7
    wob = field(3, 21) * 1.6; yy = Y + wob; xx = X + field(3, 22) * 1.6
    c = np.floor(yy / ch).astype(int); header = c % 2 == 0
    w = np.where(header, bw / 2, bw); off = np.where(header, bw / 4, 0)
    k = np.floor((xx + off) / w).astype(int); u = ((xx + off) % w); v = yy % ch
    nid = np.where(header, 14, 7); ident = (c % 20) * 31 + (k % nid)
    r = np.random.default_rng(23); tone = r.random(4000)[ident]; tilt = r.normal(0, 1, 4000)[ident]; proud = r.normal(0, 0.0014, 4000)[ident]
    edge = np.minimum(np.minimum(u, w - u), np.minimum(v, ch - v)) + field(1.8, 24) * 1.3
    joint = smooth(6.5, 3.4, edge); fine = field(0.8, 25); mid = field(2.0, 26)
    pits = smooth(1.3, 2.4, field(1.2, 27, low=20))
    lost = smooth(0.62, 0.8, unit(field(2.6, 28)))
    h = (1 - joint) * (0.007 + proud + tilt * 0.0012 * (v / ch - 0.5)) + fine * 0.00035 + mid * 0.0005 - pits * 0.002 * (1 - joint) - joint * lost * 0.007
    a = mix([0.175, 0.066, 0.036], [0.305, 0.130, 0.068], tone)
    a = mix(a, [0.105, 0.050, 0.040], smooth(0.75, 0.95, tone) * 0.8) * (1 + 0.16 * fine + 0.12 * mid)[..., None]
    a = mix(a, mix([0.27, 0.25, 0.215], [0.18, 0.165, 0.14], unit(mid)), joint)
    soot = smooth(0.42, 0.9, unit(field(2.8, 29)) * 0.7 + unit(field(2, 30, 1, 6)) * 0.42); a = mix(a, [0.040, 0.034, 0.028], soot * 0.72)
    bloom = smooth(0.70, 0.95, unit(field(2.4, 31)) * 0.75 + unit(fine) * 0.3) * (1 - soot); a = mix(a, [0.42, 0.37, 0.32], bloom * 0.42)
    return lit(a, h, M, 1.0, 0.5)


def wander(r, x, y, ang, w, steps, step=16, bend=0.22, pull=None, taper=0.97, fork=0.0, out=None):
    """A root: it wanders, thins out and forks."""
    out = [] if out is None else out; p = [(x, y, w)]
    for i in range(steps):
        ang += r.normal(0, bend)
        if pull is not None: ang += (pull - ang) * 0.07
        x += np.cos(ang) * step; y += np.sin(ang) * step; w = max(w * taper, 1.2); p.append((x, y, w))
        if r.random() < fork and w > 2.2 and len(out) < 400: wander(r, x, y, ang + r.choice([-1, 1]) * r.uniform(0.4, 0.9), w * r.uniform(0.45, 0.75), int(steps * 0.7), step, bend * 1.2, pull, taper, fork * 0.7, out)
    out.append(np.array(p)); return out


def bark(k, w, along, side, seed):
    """Round roots with ridges that run along them: relief in metres, and a tint."""
    px = M / N; body = np.sqrt(np.clip(1 - np.minimum(k, 1) ** 2, 0, 1)) * w * px
    ridge = np.sin(side * 7 + 2.3 * np.sin(along * 0.035) + field(2, seed) * 1.8) * 0.5 + 0.5
    return body + (k < 1) * (ridge * 0.0011 + field(1, seed + 1) * 0.0003), ridge


def earth():
    """The cut face of the ground: loam in layers, stones, and roots that found their way in."""
    r = np.random.default_rng(41)
    big = field(3.0, 42); lay = Y + warp(field(3, 43, 5, 1) * 26, 0 * X, 0 * X)
    band = unit(np.sin(lay / N * 2 * np.pi * 3) * 0.9 + np.sin(lay / N * 2 * np.pi * 7 + 1) * 0.5 + field(2, 44, 7, 1) * 0.7, 2.2)
    crumb = field(1.5, 45, low=6); fine = field(0.7, 46)
    d0, d1, ident, at = cells(170, 47, sy=1.45)
    size = r.gamma(2.2, 7, 170).clip(5, 46)[ident]; d0 = d0 + field(2, 48) * 2.2
    stone = smooth(size, size - 3, d0) * (d1 - d0 > 2.5)
    dome = np.sqrt(np.clip(1 - (d0 / size) ** 2, 0, 1)) * size * M / N * 0.55
    h = crumb * 0.0022 + fine * 0.0006 + big * 0.0035
    h = np.where(stone > 0.3, np.maximum(h, h * 0.3 + dome), h) - smooth(3, 0, np.abs(d0 - size)) * 0.002
    a = mix([0.046, 0.030, 0.018], [0.155, 0.100, 0.058], band) * (0.8 + 0.28 * crumb.clip(-1.6, 2) + 0.1 * fine)[..., None].clip(0.25, 2)
    clay = smooth(0.62, 0.8, unit(field(2.6, 49, 4, 1))); a = mix(a, [0.215, 0.125, 0.062], clay * 0.6)
    tone = r.random(170)[ident]; a = mix(a, mix([0.120, 0.112, 0.100], [0.300, 0.275, 0.240], tone) * (1 + 0.2 * fine)[..., None], stone * 0.9)
    paths = []
    for _ in range(9): wander(r, r.random() * N, r.random() * N, np.pi / 2 + r.normal(0, 0.5), r.uniform(5, 15), 46, 16, 0.24, np.pi / 2 + r.normal(0, 0.5), 0.965, 0.10, paths)
    for _ in range(26): wander(r, r.random() * N, r.random() * N, r.random() * 6.3, r.uniform(1.6, 3), 20, 12, 0.4, None, 0.95, 0.06, paths)
    k, w, along, side = strokes(paths); rh, ridge = bark(k, w, along, side, 50)
    m = smooth(1.03, 0.95, k); h = np.where(m > 0.5, np.maximum(h, 0) + rh, h - 0.004 * np.exp(-((k - 1) * w / 5).clip(0) ** 2))
    a = mix(a, mix([0.085, 0.052, 0.030], [0.225, 0.155, 0.095], ridge * 0.7 + 0.3 * unit(fine)), m)
    wet = smooth(0.5, 0.8, unit(field(2.6, 51, 1, 5))); a = a * (1 - 0.45 * wet)[..., None]
    return lit(a, h, M, 1.0, 0.55, gloss=wet * 0.10)


def timber():
    """Wet planks, green in the joints, with the forest growing through. Eight planks to a tile; the shader lights the gaps."""
    r = np.random.default_rng(61); pw = N / 8
    k = np.floor(X / pw).astype(int) % 8; u = (X % pw) / pw
    shift = r.random(8)[k] * N; yy = Y + shift
    g = field(2.0, 62, 1, 16); f2 = field(1.2, 63, 1, 22); fine = field(0.7, 64)
    knot = np.zeros((N, N)); push = np.zeros((N, N))
    for i in range(8):
        for _ in range(2):
            cx, cy = (i + r.uniform(0.25, 0.75)) * pw, r.random() * N; dy = (Y - cy + N / 2) % N - N / 2
            d = np.hypot((X - cx) * 1.5, dy * 0.6); knot = np.maximum(knot, smooth(P(0.022), P(0.010), d)); push += np.sign(X - cx) * 26 * np.exp(-(d / P(0.06)) ** 2) * (np.abs(X - cx) < pw)
    ring = np.sin((u * 9 + g * 0.9 + push * 0.09 + r.random(8)[k] * 6) * np.pi * 2) * 0.5 + 0.5
    gap = smooth(0.030, 0.012, np.minimum(u, 1 - u) + field(2.4, 65, 1, 6) * 0.004)
    h = r.normal(0, 0.004, 8)[k] + ring * 0.0016 + f2 * 0.0007 - gap * 0.02 - knot * 0.002 - smooth(0.10, 0.0, np.minimum(u, 1 - u)) * 0.003
    split = smooth(1.75, 2.3, field(1.7, 66, 1, 26)); h -= split * 0.005
    a = mix([0.050, 0.033, 0.020], [0.175, 0.118, 0.070], np.clip(ring * 0.75 + 0.18 * f2 + (r.random(8)[k] - 0.5) * 0.7, 0, 1)); a = mix(a, [0.030, 0.018, 0.011], np.maximum(knot, split) * 0.8)
    grey = smooth(0.45, 0.8, unit(field(2.4, 67, 1, 3))); a = mix(a, [0.155, 0.145, 0.120], grey * 0.42)
    paths = []
    for _ in range(6): wander(r, r.random() * N, r.random() * N, np.pi / 2 + r.normal(0, 0.4), r.uniform(9, 24), 52, 16, 0.2, np.pi / 2 + r.normal(0, 0.35), 0.972, 0.11, paths)
    kk, w, along, side = strokes(paths); rh, ridge = bark(kk, w, along, side, 68); m = smooth(1.03, 0.95, kk)
    shadow = np.exp(-((kk - 1) * w / 9).clip(0) ** 2) * (1 - m); h = np.where(m > 0.5, np.maximum(h, 0) + rh, h)
    a = mix(a, mix([0.060, 0.040, 0.025], [0.190, 0.135, 0.085], ridge), m) * (1 - 0.6 * shadow)[..., None]
    lush = unit(field(2.6, 69)) * 0.62 + 0.30 * smooth(0.12, 0.0, np.minimum(u, 1 - u)) + 0.22 * m * ridge + 0.10 * unit(fine)
    moss = smooth(0.52, 0.72, lush); tuft = field(1.1, 70, low=14); h += moss * (0.004 + 0.0022 * tuft)
    a = mix(a, mix([0.030, 0.050, 0.012], [0.150, 0.205, 0.045], unit(tuft + 0.3 * fine, 1.6)), moss * 0.95)
    wet = 1 - moss
    return lit(a, h, M, 1.0, 0.5, gloss=wet * smooth(0.4, 0.8, unit(field(2.4, 71, 1, 6))) * 0.16)


def salt():
    """Salt laid down by an evaporating sea: white, grey and rose bands, broken into crystals."""
    r = np.random.default_rng(81); lay = Y + field(3, 82, 6, 1) * 15
    band = np.sin(lay / N * 2 * np.pi * 4) * 0.55 + np.sin(lay / N * 2 * np.pi * 9 + 2) * 0.4 + field(1.8, 83, 12, 1) * 0.5
    d0, d1, i0, at = cells(2600, 84, sy=1.5); e0, e1, i1, at1 = cells(90, 85, sy=2.2)
    rr = np.random.default_rng(86); t0 = rr.normal(0, 1, (2600, 3))[i0]; t1 = rr.normal(0, 1, (90, 3))[i1]
    facet = ((X - at[..., 0]) * t0[..., 0] + (Y - at[..., 1]) * t0[..., 1]) * M / N * 0.30
    slab = ((X - at1[..., 0]) * t1[..., 0] + (Y - at1[..., 1]) * t1[..., 1]) * M / N * 0.05 + t1[..., 2] * 0.0022
    crack = smooth(2.6, 0.4, (e1 - e0) + field(2, 87) * 1.1) * smooth(0.45, 0.6, unit(field(2.6, 91)))
    ledge = np.clip(band, -1, 1) * 0.006
    h = facet + slab + ledge - crack * 0.008 + field(1, 88) * 0.0002
    a = mix([0.52, 0.50, 0.485], [0.86, 0.85, 0.83], np.clip(0.5 + band * 0.42 + t0[..., 2] * 0.10, 0, 1))
    rose = smooth(0.55, 0.85, unit(field(2.4, 89, 9, 1))); a = mix(a, [0.70, 0.46, 0.40], rose * 0.5)
    clay = smooth(0.72, 0.9, unit(np.sin(lay / N * 2 * np.pi * 9 + 5) + field(2, 90, 9, 1) * 0.4, 1.6)); a = mix(a, [0.27, 0.225, 0.19], clay * 0.6)
    a = mix(a, a * [0.55, 0.56, 0.62], crack * 0.7)
    return lit(a, h, M, 0.8, 0.5, gloss=(t0[..., 2] > 1.0) * 0.5)


def books():
    """Five shelves of old books, tight and slightly uneven."""
    r = np.random.default_rng(101); sh = N / 5; a = np.zeros((N, N, 3)); h = np.full((N, N), -0.16)
    a[:] = [0.012, 0.008, 0.005]
    dyes = np.array([[0.165, 0.030, 0.022], [0.060, 0.072, 0.030], [0.030, 0.048, 0.080], [0.205, 0.115, 0.045], [0.105, 0.052, 0.024], [0.048, 0.026, 0.018], [0.250, 0.205, 0.135], [0.120, 0.022, 0.030], [0.042, 0.062, 0.058]])
    fine = field(0.8, 102); worn = field(1.8, 103); stre = field(1.6, 104, 1, 14)
    for s in range(5):
        top = s * sh; plank = P(0.026)
        y0, y1 = int(top), int(top + plank)
        a[y0:y1] = mix([0.075, 0.036, 0.016], [0.150, 0.080, 0.038], unit(field(1.6, 105 + s, 12, 1)[y0:y1])); h[y0:y1] = 0.012
        x = 0.0
        while x < N - 3:
            w = P(r.choice([0.018, 0.024, 0.030, 0.038, 0.050], p=[0.22, 0.28, 0.24, 0.17, 0.09]) * r.uniform(0.85, 1.15))
            if N - x - w < P(0.014): w = N - x
            tall = min((sh - plank) * r.uniform(0.70, 0.96), sh - plank - 3); x0, x1 = int(x), int(min(x + w, N)); yb = int(top + sh); yt = int(yb - tall)
            x += w
            if r.random() < 0.035: continue
            u = ((np.arange(x0, x1) + 0.5 - x0) / max(x1 - x0, 1)) * 2 - 1; v = (np.arange(yt, yb) + 0.5 - yt) / (yb - yt); U, V = np.meshgrid(u, v)
            dye = dyes[r.integers(len(dyes))] * r.uniform(0.6, 1.35); col = np.repeat(np.repeat(dye[None, None], len(v), 0), len(u), 1)
            gold = np.zeros_like(U); rib = np.zeros_like(U)
            style = r.integers(4)
            if style < 3:
                for q in np.linspace(0.12, 0.88, r.integers(4, 7)): rib += np.exp(-((V - q) * tall / 3.2) ** 2); gold += (np.abs(np.abs(V - q) * tall - 7) < 1.1) * (style > 0)
            if style > 0:
                q0 = r.uniform(0.2, 0.3); lab = (np.abs(V - q0 - 0.05) < 0.075) & (np.abs(U) < 0.8); col[lab] = dyes[r.integers(len(dyes))] * r.uniform(0.3, 1.0)
                lines = lab & (np.sin(V * tall * 0.62) > 0.25) & (np.abs(U) < 0.60) & (np.sin(U * w * 1.1 + r.random() * 9) > -0.55); gold = np.maximum(gold, lines)
                gold = np.maximum(gold, (np.abs(np.abs(V - q0 - 0.05) - 0.075) * tall < 1.2) & (np.abs(U) < 0.85))
            else: # a paper label
                lab = (np.abs(V - 0.78) < 0.06) & (np.abs(U) < 0.7); col[lab] = [0.42, 0.36, 0.25]
            k = (slice(yt, yb), slice(x0, x1))
            rub = np.clip(np.maximum(np.abs(U) ** 5, smooth(0.05, 0.0, V)) * 0.8 + worn[k] * 0.12, 0, 1); col = mix(col, dye * 1.4 + 0.045, rub * 0.7) * (1 + 0.10 * fine[k] + 0.10 * stre[k])[..., None]
            a[k] = mix(col, [0.52, 0.36, 0.13], np.clip(gold, 0, 1) * (0.55 + 0.25 * np.clip(worn[k], -1, 1))); back = r.uniform(-0.028, -0.006)
            h[k] = back + np.sqrt(np.clip(1 - U ** 2 * 0.92, 0, 1)) * w * M / N * 0.24 + rib * 0.0012
    out = lit(a, h, M, 1.0, 0.45, gloss=0.05)
    v = (Y % sh) / sh; return out * (0.55 + 0.75 * smooth(0.10, 0.45, v) * smooth(1.02, 0.7, v))[..., None] * (1 - 0.65 * smooth(0.30, 0.09, v) * (v > 0.08))[..., None]


def ice():
    """Old ice: milky where air is trapped, blue where it is clear, crossed by healed cracks."""
    r = np.random.default_rng(121); big = field(3, 122); fine = field(0.8, 123); mid = field(2.2, 124)
    def cracks(n, seed, wide, bend):
        d0, d1, i, at = cells(n, seed); return np.clip(1 - np.abs(d1 - d0 + field(2.4, seed + 1) * bend) / wide, 0, 1)
    dx, dy = field(2.8, 125) * 22, field(2.8, 126) * 22
    c0, c1, c2 = (warp(c, dx, dy) for c in (cracks(16, 127, 6, 2), cracks(70, 129, 3.2, 1.5), cracks(380, 131, 2.2, 1)))
    veil = np.zeros((N, N)); 
    for i in range(16): # planes of frozen air behind the face
        cx, cy, an, L = r.random() * N, r.random() * N, r.random() * np.pi, r.uniform(70, 230); xx, yy = (X - cx + N / 2) % N - N / 2, (Y - cy + N / 2) % N - N / 2
        s, t = xx * np.cos(an) + yy * np.sin(an), -xx * np.sin(an) + yy * np.cos(an); veil += r.uniform(0.3, 0.9) * smooth(L, L * 0.6, np.abs(s) + 14 * mid) * np.where(t > 0, np.exp(-t / r.uniform(20, 70)), 0)
    bub = np.zeros((N, N)); d0, d1, i, at = cells(900, 133); rad = r.gamma(1.5, 1.7, 900).clip(1, 9)[i]; bub = smooth(rad, rad - 1.3, d0) * (unit(field(2.4, 134)) > 0.55)
    a = mix([0.012, 0.075, 0.110], [0.085, 0.300, 0.360], unit(big * 0.8 + mid * 0.45))
    a = mix(a, [0.44, 0.64, 0.68], np.clip(veil * 0.42 * (0.7 + 0.4 * unit(fine)), 0, 0.85)); a = mix(a, [0.70, 0.86, 0.88], np.clip(c0 * 0.75 + c1 * 0.42 + c2 * 0.10 * unit(mid), 0, 1)); a = mix(a, [0.62, 0.80, 0.84], bub * 0.55)
    rime = smooth(0.62, 0.82, unit(field(2.2, 135)) * 0.8 + 0.2 * unit(fine)); a = mix(a, [0.66, 0.76, 0.80], rime * 0.6)
    h = big * 0.006 + mid * 0.0022 + rime * 0.002 + fine * rime * 0.0008 - c0 * 0.003
    return lit(a, h, M, 0.7, 0.4, gloss=0.10 * (1 - rime))


def marks():
    """Not a picture: r large clouds, g small ones, b runs and drips. Used by the shader for dirt, wet and waves."""
    drip = np.zeros((N, N)); r = np.random.default_rng(141)
    for _ in range(150):
        x, y, L, w = r.random() * N, r.random() * N, r.gamma(2, 110), r.uniform(1.5, 6); dy = (Y - y) % N; dx = (X - x - 3 * np.sin(Y / 40 + x) + N / 2) % N - N / 2
        drip = np.maximum(drip, np.exp(-(dx / w) ** 2) * smooth(L, L * 0.2, dy) * r.uniform(0.4, 1))
    return np.stack([unit(field(3.0, 142)), unit(field(2.0, 143, low=5)), drip], -1)


if __name__ == '__main__':
    os.makedirs(f'{ROOT}/scratch/cab', exist_ok=True); os.makedirs(f'{ROOT}/src/assets/cab', exist_ok=True)
    tiles = [concrete, brick, earth, timber, salt, books, ice, marks]; only = sys.argv[1:]
    sheet = Image.new('RGB', (2048, 1024))
    for i, t in enumerate(tiles):
        path = f'{ROOT}/scratch/cab/{t.__name__}.png'
        if not only or t.__name__ in only or not os.path.exists(path):
            c = half(t()); Image.fromarray((np.clip(c if t is marks else srgb(c), 0, 1) * 255 + 0.5).astype(np.uint8)).save(path)
        tile = np.asarray(Image.open(path)).astype(float); soft = {salt: 0.75, ice: 0.75, earth: 0.4, timber: 0.4, marks: 1.0}.get(t, 0) # grain costs bytes, and the glass hides it
        if soft: tile = ndi.gaussian_filter(tile, (soft, soft, 0), mode='wrap')
        sheet.paste(Image.fromarray(np.clip(tile + 0.5, 0, 255).astype(np.uint8)), (i % 4 * 512, i // 4 * 512))
    sheet.save(f'{ROOT}/scratch/cab/shaft.png'); out = f'{ROOT}/src/assets/cab/shaft.webp'; sheet.save(out, quality=34, method=6); print(os.path.getsize(out) // 1024, 'KB')
