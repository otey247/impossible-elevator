"""Mesh helpers shared by the bakes of The Deep: tubes, surface nets, ambient occlusion, a compact file.
Meshes are (V[n,3], F[m,3], C[n,3]) with y up; C holds painted masks (0..1)."""
import gzip, json, numpy as np
import bpy

TAU = np.pi * 2


def unit(v): return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


def merge(parts):
    V, F, C, o = [], [], [], 0
    for v, f, c in parts:
        V.append(v); F.append(f + o); C.append(c); o += len(v)
    return np.concatenate(V), np.concatenate(F), np.concatenate(C)


def tube(path, radii, sides=6, mask=None, cap=True, squash=None, start=0.0):
    """Skin a polyline. mask: per point (3,) colours. squash: ellipse ratio across the first frame axis."""
    P = np.asarray(path, float); R = np.asarray(radii, float); n = len(P)
    T = unit(np.gradient(P, axis=0))
    a = np.array([1.0, 0, 0]) if abs(T[0][0]) < 0.8 else np.array([0, 0, 1.0])
    N = np.zeros_like(P); N[0] = unit(np.cross(T[0], np.cross(a, T[0])))
    for i in range(1, n): N[i] = unit(N[i - 1] - T[i] * np.dot(N[i - 1], T[i]))
    B = np.cross(T, N)
    ang = np.arange(sides) / sides * TAU + start
    s = 1.0 if squash is None else squash
    ring = np.cos(ang)[None, :, None] * N[:, None] * s + np.sin(ang)[None, :, None] * B[:, None]
    V = (P[:, None] + ring * R[:, None, None]).reshape(-1, 3)
    M = np.zeros((n, 3)) if mask is None else np.asarray(mask, float)
    C = np.repeat(M, sides, 0)
    i, j = np.meshgrid(np.arange(n - 1), np.arange(sides), indexing='ij')
    a0 = (i * sides + j).ravel(); a1 = (i * sides + (j + 1) % sides).ravel()
    F = np.concatenate([np.stack([a0, a1, a0 + sides], 1), np.stack([a1, a1 + sides, a0 + sides], 1)])
    if cap:
        V = np.concatenate([V, (P[-1] + T[-1] * R[-1] * 0.75)[None]]); C = np.concatenate([C, M[-1:]])
        k = (n - 1) * sides
        F = np.concatenate([F, np.stack([k + np.arange(sides), k + (np.arange(sides) + 1) % sides, np.full(sides, len(V) - 1)], 1)])
    return V, F, C


def surface_nets(D, origin, h):
    """Zero set of a sampled signed distance (negative inside) as a smooth quad mesh, split to triangles."""
    s = D < 0
    nx, ny, nz = D.shape
    cnt = np.zeros((nx - 1, ny - 1, nz - 1)); acc = np.zeros((nx - 1, ny - 1, nz - 1, 3))
    corner = [(i, j, k) for i in (0, 1) for j in (0, 1) for k in (0, 1)]
    sl = lambda o: tuple(slice(q, q + m - 1) for q, m in zip(o, D.shape))
    for a in corner:
        for ax in range(3):
            if a[ax]: continue
            b = list(a); b[ax] = 1; b = tuple(b)
            Da, Db = D[sl(a)], D[sl(b)]
            cross = s[sl(a)] != s[sl(b)]
            t = np.where(cross, Da / np.where(cross, Da - Db, 1), 0)
            for q in range(3): acc[..., q] += np.where(cross, a[q] + (t if q == ax else 0), 0)
            cnt += cross
    act = cnt > 0
    idx = np.full(act.shape, -1); idx[act] = np.arange(act.sum())
    cell = np.argwhere(act)
    V = np.asarray(origin) + (cell + acc[act] / cnt[act][:, None]) * h
    F = []
    for ax in range(3):
        u, v = (ax + 1) % 3, (ax + 2) % 3
        lo = [slice(None)] * 3; hi = [slice(None)] * 3; lo[ax] = slice(0, -1); hi[ax] = slice(1, None)
        cr = s[tuple(lo)] != s[tuple(hi)]
        e = np.argwhere(cr); ok = (e[:, u] > 0) & (e[:, v] > 0) & (e[:, u] < D.shape[u] - 1) & (e[:, v] < D.shape[v] - 1)
        e = e[ok]
        inside = s[e[:, 0], e[:, 1], e[:, 2]]
        def at(du, dv):
            c = e.copy(); c[:, u] -= du; c[:, v] -= dv
            return idx[c[:, 0], c[:, 1], c[:, 2]]
        q = np.stack([at(1, 1), at(0, 1), at(0, 0), at(1, 0)], 1)
        q[~inside] = q[~inside][:, ::-1]
        F += [q[:, [0, 1, 2]], q[:, [0, 2, 3]]]
    return V, np.concatenate(F)


def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


# ---------- through Blender ----------

def to_blender(name, V, F, C=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([(x, -z, y) for x, y, z in V.tolist()], [], F.tolist())
    me.update()
    if C is not None:
        at = me.color_attributes.new('mask', 'FLOAT_COLOR', 'POINT')
        at.data.foreach_set('color', np.concatenate([C, np.ones((len(C), 1))], 1).astype(np.float32).ravel())
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    return ob


def from_blender(ob):
    dg = bpy.context.evaluated_depsgraph_get(); ev = ob.evaluated_get(dg); me = ev.to_mesh()
    me.calc_loop_triangles()
    n = len(me.vertices)
    V = np.empty(n * 3, np.float32); me.vertices.foreach_get('co', V); V = V.reshape(-1, 3)[:, [0, 2, 1]] * [1, 1, -1]
    F = np.empty(len(me.loop_triangles) * 3, np.int32); me.loop_triangles.foreach_get('vertices', F)
    C = np.zeros((n, 4), np.float32)
    if 'mask' in me.color_attributes:
        c = np.empty(n * 4, np.float32); me.color_attributes['mask'].data.foreach_get('color', c); C = c.reshape(-1, 4)
    ev.to_mesh_clear()
    return V.astype(float), F.reshape(-1, 3), C[:, :3].astype(float)


def decimate(mesh, tris):
    V, F, C = mesh
    if len(F) <= tris: return mesh
    ob = to_blender('dec', V, F, C)
    m = ob.modifiers.new('d', 'DECIMATE'); m.ratio = tris / len(F); m.use_collapse_triangulate = True
    out = from_blender(ob); bpy.data.objects.remove(ob, do_unlink=True)
    return out


def normals(V, F):
    n = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    N = np.zeros_like(V)
    for k in range(3): np.add.at(N, F[:, k], n)
    N = unit(N); N[~np.isfinite(N).all(1) | (np.abs(N).sum(1) < 1e-6)] = (0, 1, 0)
    return N


def occlusion(mesh, floor=True, dist=1.0, samples=48, two_sided=False):
    """Share of the open water each vertex sees (Cycles rays), with the sea floor under it."""
    V, F, C = mesh
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    N = normals(V, F)
    vs = [tuple(v) for v in V]; fs = [tuple(f) for f in F]
    if floor:
        b = len(vs); y = float(V[:, 1].min()) + 0.02 if floor is True else floor
        vs += [(-9, y, -9), (9, y, -9), (9, y, 9), (-9, y, 9)]; fs += [(b, b + 2, b + 1), (b, b + 3, b + 2)]
    tree = BVHTree.FromPolygons(vs, fs)
    rng = np.random.default_rng(1)
    i = np.arange(samples) + 0.5
    z = 1 - 2 * i / samples; r = np.sqrt(1 - z * z); a = i * 2.39996
    D = np.stack([r * np.cos(a), z, r * np.sin(a)], 1)
    ao = np.empty(len(V)); eps = np.ptp(V, 0).max() * 0.004
    for q in range(len(V)):
        n = N[q]; tot = hit = 0.0; o = V[q] + n * eps
        for d in D:
            w = float(d @ n)
            if w <= 0.02:
                if not two_sided: continue
                w = -w
            w *= 0.6 + 0.4 * d[1] # most light comes from above
            tot += w
            res = tree.ray_cast(Vector(o), Vector(d), dist)
            if res[0] is not None: hit += w * (1 - 0.5 * res[3] / dist)
        ao[q] = 1 - hit / max(tot, 1e-6)
    return ao


# ---------- file ----------

class Pack:
    """Quantised meshes in one gzip: a JSON header, then delta-coded planes (see src/floors/deep/assets.js)."""
    def __init__(self): self.head, self.body, self.size = [], [], 0

    def _put(self, a):
        b = a.tobytes(); self.body.append(b); self.size += len(b)

    def add(self, name, mesh, ao, uv=None, N=None):
        V, F, C = mesh
        if N is None: N = normals(V, F)
        # order vertices by first use so that deltas stay small
        _, first = np.unique(F.ravel(), return_index=True)
        order = F.ravel()[np.sort(first)]; inv = np.full(len(V), -1); inv[order] = np.arange(len(order))
        V, N, C, ao, F = V[order], N[order], C[order], ao[order], inv[F]
        if uv is not None: uv = uv[order]
        lo, hi = V.min(0), V.max(0); scale = np.maximum(hi - lo, 1e-6)
        q = np.round((V - lo) / scale * 65535).astype(np.int64)
        s = N / np.abs(N).sum(1, keepdims=True); o = s[:, [0, 2]].copy(); neg = s[:, 1] < 0
        fold = (1 - np.abs(o[:, ::-1])) * np.where(o >= 0, 1, -1); o[neg] = fold[neg]
        o = np.round(o * 127).astype(np.int64)
        c = np.round(np.clip(np.column_stack([ao, C]), 0, 1) * 255).astype(np.int64)
        def wide(q):
            d = ((np.diff(q, prepend=0) + 32768) & 65535) - 32768
            z = (((d << 1) ^ (d >> 63)) & 0xffff).astype(np.uint16)
            self._put((z & 255).astype(np.uint8)); self._put((z >> 8).astype(np.uint8))
        for k in range(3): wide(q[:, k])
        if uv is not None:
            for k in range(2): wide(np.round(np.clip(uv[:, k], 0, 1) * 65535).astype(np.int64))
        for a in (o[:, 0], o[:, 1], *c.T): self._put(np.diff(a, prepend=0).astype(np.int64).astype(np.uint8))
        f = F.ravel(); hiw = np.maximum.accumulate(np.concatenate([[-1], f[:-1]])) + 1 # next new vertex
        g = (hiw - f).astype(np.uint16)
        self._put((g & 255).astype(np.uint8)); self._put((g >> 8).astype(np.uint8))
        self.head.append({'n': name, 'v': len(V), 'f': len(F), 'lo': [round(float(x), 5) for x in lo], 's': [round(float(x), 6) for x in scale], **({'uv': 1} if uv is not None else {})})
        print(f'  {name}: {len(V)} verts {len(F)} tris')

    def write(self, path):
        h = json.dumps(self.head, separators=(',', ':')).encode(); h += b' ' * (-len(h) % 4)
        raw = len(h).to_bytes(4, 'little') + h + b''.join(self.body)
        z = gzip.compress(raw, 9, mtime=0); open(path, 'wb').write(z)
        print(path, len(raw), '->', len(z))


def fresh():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene; s.render.engine = 'CYCLES'; s.render.threads_mode = 'FIXED'; s.render.threads = 2
    return s


# ---------- noise ----------

def noise3(P, seed=0):
    """Gradient noise in 3D, vectorised; roughly -1..1."""
    r = np.random.default_rng(seed); perm = r.permutation(256); perm = np.concatenate([perm, perm, perm]); G = unit(r.standard_normal((256, 3)))
    I = np.floor(P).astype(int); f = P - I; I &= 255; w = f * f * f * (f * (f * 6 - 15) + 10); out = 0
    for i in (0, 1):
        for j in (0, 1):
            for k in (0, 1):
                g = G[perm[perm[perm[(I[..., 0] + i) & 255] + ((I[..., 1] + j) & 255)] + ((I[..., 2] + k) & 255)]]
                d = (g * (f - [i, j, k])).sum(-1)
                out = out + d * (w[..., 0] if i else 1 - w[..., 0]) * (w[..., 1] if j else 1 - w[..., 1]) * (w[..., 2] if k else 1 - w[..., 2])
    return out * 1.6


def fbm3(P, octaves=4, seed=0):
    return sum(noise3(P * 2 ** o + o * 17.3, seed + o) * 0.5 ** o for o in range(octaves)) / (2 - 0.5 ** (octaves - 1))


def smoothstep(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
