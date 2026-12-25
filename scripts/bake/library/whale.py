"""
Floor 21: where every book sits when the flock becomes a whale.

The humpback of The Deep (src/assets/deep/meshes.bin, 17 m, nose at +x) is covered with books: scales over the body,
rows of spines for the pleats of the throat, open books for flippers and flukes. The seats are written in an order
in which any first part of the list covers the whole animal evenly, so slower machines simply take fewer.

    python3 scripts/bake/library/whale.py       writes src/assets/library/whale.bin
"""
import gzip, json, os, struct
import numpy as np
from scipy.spatial import cKDTree

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../..')
L = 17.0
SCALE, PLEAT, FLIPPER, FLUKE = range(4)
COUNT = {SCALE: 2050, PLEAT: 620, FLIPPER: 230, FLUKE: 150}
STATIONS, AROUND = 44, 18 # the dark body under the books
rng = np.random.default_rng(21)
smooth = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
unit = lambda v: v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


def read(name):
    """One mesh of scripts/bake/deep/geo.py's pack: positions, normals, [along the flipper, along the fluke, texture coordinates], triangles."""
    raw = np.frombuffer(gzip.decompress(open(f'{ROOT}/src/assets/deep/meshes.bin', 'rb').read()), np.uint8)
    n = struct.unpack('<I', raw[:4].tobytes())[0]; head = json.loads(raw[4:4 + n].tobytes()); o = 4 + n
    for h in head:
        v, f = h['v'], h['f']
        def plane(k):
            nonlocal o
            o += k; return raw[o - k:o].astype(np.int64)
        def wide(lo, s):
            z = plane(v) | (plane(v) << 8); return lo + (np.cumsum((z >> 1) ^ -(z & 1)) & 65535) / 65535 * s
        P = np.stack([wide(h['lo'][k], h['s'][k]) for k in range(3)], 1)
        uv = np.stack([wide(0, 1), wide(0, 1)], 1) if h.get('uv') else np.zeros((v, 2))
        x, z = (((np.cumsum(plane(v)) + 128) & 255) - 128 for _ in range(2)); x, z = x / 127, z / 127; y = 1 - abs(x) - abs(z)
        sx, sz = np.where(x < 0, -1, 1), np.where(z < 0, -1, 1); x, z = np.where(y < 0, (1 - abs(z)) * sx, x), np.where(y < 0, (1 - abs(x)) * sz, z)
        N = unit(np.stack([x, y, z], 1)); M = np.stack([np.cumsum(plane(v)) & 255 for _ in range(4)], 1) / 255
        c = plane(f * 3) | (plane(f * 3) << 8); I = np.empty(f * 3, np.int64); top = 0
        for i, d in enumerate(c): # indices count back from the highest one so far
            I[i] = top - d
            if d == 0: top += 1
        if h['n'] == name: return P, N, np.concatenate([M[:, [1, 3]], uv], 1), I.reshape(-1, 3)


def scatter(P, N, M, F, n):
    a, b, c = (P[F[:, k]] for k in range(3)); w = np.linalg.norm(np.cross(b - a, c - a), axis=1)
    t = rng.choice(len(F), n, p=w / w.sum()); r = rng.random((n, 2)); r = np.where(r.sum(1, keepdims=True) > 1, 1 - r, r); k = np.stack([1 - r.sum(1), r[:, 0], r[:, 1]], 1)
    at = lambda A: (A[F[t]] * k[..., None]).sum(1)
    return at(P), unit(at(N)), at(M)


def spread(X, n):
    """The n best spaced of many points, each one as far as possible from those before it."""
    d = np.full(len(X), np.inf); out = [int(rng.integers(len(X)))]
    for _ in range(n - 1): d = np.minimum(d, ((X - X[out[-1]]) ** 2).sum(1)); out.append(int(d.argmax()))
    return np.array(out)


P, N, M, F = read('whale')
s = lambda p: 0.5 - p[..., 0] / L
fin, tail = M[:, 0] > 0.004, M[:, 1] > 0.004
part = np.where(tail[F].any(1), FLUKE, np.where(fin[F].any(1), FLIPPER, SCALE))
seats = []

# ---- body ----
p, n, m = scatter(P, N, M, F[part == SCALE], 60000)
around = (1 - 0.0006 - m[:, 3]) / 0.5985 * np.pi # the skin's texture runs from the back (0) to the belly (pi)
lips = 1.62 + 0.34 * smooth(0.10, 0.215, s(p)) - 0.10 * smooth(0.05, 0.0, s(p)) # as in scripts/bake/deep/whale.py
throat = (s(p) > 0.035) & (s(p) < 0.54) & (around > np.maximum(lips + 0.16, 2.02 - 0.25 * smooth(0.5, 0.2, s(p))))
mouth = (np.abs(around - lips) < 0.11) & (s(p) < 0.217) # nothing sits on the line of the lips: the dark shows through
q = np.argmin(np.abs(s(p) - 0.226) * 3 + np.abs(around - 1.80)); eye, eyeN = (a[q] * [1, 1, np.sign(p[q, 2])] for a in (p, n))
clear = np.linalg.norm(np.stack([p[:, 0], p[:, 1], np.abs(p[:, 2])], 1) - eye, axis=1) > 0.30 # room for the lamp it sees by
side = np.abs(p[:, 2]); blowhole = (np.abs(s(p) - 0.172) < 0.014) & (side < 0.34) & (around < 1) # dark, like the mouth
ridge = (side < 0.05) & (around < 1) & (s(p) > 0.012) & (s(p) < 0.152) # spines stand along the middle of the snout, up to the blowhole
i = rng.choice(np.flatnonzero(~throat & ~mouth & clear & ~blowhole & ~((side < 0.16) & (around < 1) & (s(p) < 0.152))), 20000, replace=False); i = i[spread(p[i] * [1.25, 1, 1], COUNT[SCALE])]
back = smooth(2.15, 1.45, around[i] + rng.normal(0, 0.16, len(i))) # dark above, pale below
seats.append((p[i], n[i], np.full(len(i), SCALE), 1 - back, np.zeros(len(i))))
i = np.flatnonzero(ridge); i = i[np.argsort(p[i, 0])][np.linspace(0, len(i) - 1, 34).astype(int)]; i = i[rng.permutation(34)]
seats.append((p[i] + n[i] * 0.10, n[i], np.full(34, PLEAT), np.full(34, 0.55), np.zeros(34)))
i = np.flatnonzero(throat); i = rng.choice(i, min(len(i), 16000), replace=False)
# the pleats run along the body: books stand head to tail in rows, so a row may be crowded and its neighbour stays clear
i = i[spread(np.stack([p[i, 0] * 0.42, around[i] * np.sign(p[i, 2]) * 2.4], 1), COUNT[PLEAT])]
seats.append((p[i], n[i], np.full(len(i), PLEAT), np.clip(0.86 + rng.normal(0, 0.1, len(i)), 0, 1), np.zeros(len(i))))

# ---- fins: one layer of open books, half way between the two skins ----
for kind, col in ((FLIPPER, 0), (FLUKE, 1)):
    p, n, m = scatter(P, N, M, F[part == kind], 30000); m = m[:, col]
    up = n[:, 1] > 0; under = cKDTree(p[~up][:, [0, 2]]); d, j = under.query(p[up][:, [0, 2]]); q, h, along = p[up].copy(), n[up], m[up]
    q[:, 1] = (q[:, 1] + p[~up][j, 1]) / 2; ok = np.flatnonzero((d < 0.05) & (along > (0.05 if kind == FLIPPER else 0.0))); ok = rng.choice(ok, min(len(ok), 9000), replace=False)
    i = ok[spread(q[ok], COUNT[kind])]
    seats.append((q[i], h[i], np.full(len(i), kind), rng.random(len(i)) * (0.75 if kind == FLIPPER else 0.25), along[i]))

# one order for all of them, each part thinning out at the same rate
rank = np.concatenate([(np.arange(len(a[0])) + rng.random()) / len(a[0]) for a in seats]); order = np.argsort(rank)
pos, nor, kind, tone, along = (np.concatenate([a[k] for a in seats])[order] for k in range(5))
lo, hi = pos.min(0), pos.max(0)

# ---- the dark body: rings of points, a little inside the skin ----
p, n, _ = scatter(P, N, M, F[part == SCALE], 200000); a = np.arctan2(p[:, 2], p[:, 1]); st = np.linspace(0.004, 0.90, STATIONS); hull = np.zeros((STATIONS, AROUND, 3))
tree = cKDTree(np.stack([s(p) * 40, np.cos(a) * 2, np.sin(a) * 2], 1))
for k in range(AROUND):
    b = k / AROUND * 2 * np.pi; _, j = tree.query(np.stack([st * 40, np.full(STATIONS, np.cos(b) * 2), np.full(STATIONS, np.sin(b) * 2)], 1), k=12)
    hull[:, k] = p[j].mean(1) - n[j].mean(1) * 0.13
hull[:, :, 0] = (0.5 - st)[:, None] * L; mid = hull.mean(1, keepdims=True); hull = mid + (hull - mid) * np.minimum(1, np.linspace(0, 9, STATIONS) + 0.2)[:, None, None]

o = nor / np.abs(nor).sum(1, keepdims=True); ox, oz = o[:, 0], o[:, 2]; f = o[:, 1] < 0
ox, oz = np.where(f, (1 - abs(o[:, 2])) * np.where(o[:, 0] < 0, -1, 1), ox), np.where(f, (1 - abs(o[:, 0])) * np.where(o[:, 2] < 0, -1, 1), oz)
u16 = lambda v: np.round((v - lo) / (hi - lo) * 65535).clip(0, 65535).astype('<u2')
head = json.dumps({'n': len(pos), 'length': L, 'lo': lo.round(4).tolist(), 'hi': hi.round(4).tolist(), 'eye': eye.round(3).tolist(), 'look': eyeN.round(3).tolist(), 'rings': [STATIONS, AROUND]}, separators=(',', ':')).encode()
head += b' ' * (-(len(head) + 4) % 4)
body = u16(pos).T.tobytes() + u16(hull.reshape(-1, 3)).T.tobytes() + b''.join(a.tobytes() for a in ((ox * 127).round().astype(np.int8), (oz * 127).round().astype(np.int8), kind.astype(np.uint8), (tone * 255).round().astype(np.uint8), (along * 255).round().astype(np.uint8)))
out = f'{ROOT}/src/assets/library/whale.bin'; open(out, 'wb').write(struct.pack('<I', len(head)) + head + body)
print(len(pos), 'seats', {k: int((kind == k).sum()) for k in range(4)}, 'eye', eye.round(2), os.path.getsize(out) // 1024, 'KB')
