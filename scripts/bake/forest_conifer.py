"""Conifer atlas, 1024 x 1024: a redwood spray (needle by needle), a whole limb from above and from the
side; and four complete trees for the far rows, all built from the same spray."""
import sys; sys.path.insert(0, __file__.rsplit('/', 1)[0])
from forest_lib import *

R = np.random.default_rng(12)
U = lambda a, b: a + (b - a) * R.random()
DEEP, MID, NEW = rgb(40, 66, 34), rgb(62, 92, 42), rgb(116, 142, 62)


def twig(g, p, d, up, ln, age, fine, r=R):
    """One shoot: a thin stem with two flat ranks of needles, shorter at both ends."""
    d = norm(np.asarray(d, float)); s = norm(np.cross(d, up)); n = np.cross(s, d)
    step = 0.0036 if fine else 0.0105; m = max(3, int(ln / step)); u = (np.arange(m) + 0.5) / m
    path = lambda x: np.asarray(p, float) + d * (x * ln)[..., None] - np.array([0, 0, 1.0]) * (0.18 * ln * x ** 2)[..., None]
    tube(g, path(np.linspace(0, 1, 5)), 0.0011 + 0.0012 * ln, 0.0006, rgb(96, 84, 46), 0.1, 4)
    for sd in (-1, 1):
        nl = (0.0165 if fine else 0.021) * np.clip(np.sin(np.pi * np.clip(u * 0.86 + 0.12, 0, 1)) ** 0.55, 0.3, 1) * (0.85 + 0.3 * r.random(m))
        a = np.radians(62 - 26 * u + r.normal(0, 6, m)); lift = r.normal(0.12, 0.16, m)
        dd = d * np.cos(a)[:, None] + s * (sd * np.sin(a))[:, None] + n * lift[:, None]
        w = 0.00105 if fine else 0.0032; side = norm(np.cross(dd, n)); b = path(u)
        c = (DEEP * (1 - age) + MID * age) * (0.75 + 0.5 * r.random((m, 1))); c = c * (1 - (u ** 3)[:, None] * age) + NEW * (u ** 3)[:, None] * age
        tt = np.array([0, 0.35, 0.8, 1.0] if fine else [0, 0.6, 1.0]); ww = np.array([0.6, 1.0, 0.85, 0.15] if fine else [0.8, 1.0, 0.3])
        P = b[:, None, None] + dd[:, None, None] * (nl[:, None] * tt)[..., None, None] - n * (0.12 * nl[:, None] * tt ** 2)[..., None, None] \
            + side[:, None, None] * (ww[:, None] * np.array([-w, w]))[None, ..., None]
        k = len(tt); idx = np.arange(m * k * 2).reshape(m, k, 2) + g.n
        f = np.stack([idx[:, :-1, 0], idx[:, 1:, 0], idx[:, 1:, 1], idx[:, :-1, 1]], -1).reshape(-1, 4)
        col = np.empty((m, k, 2, 4)); col[..., :3] = c[:, None, None]; col[..., 3] = 0.6 + 0.35 * age
        g.P.append(P.reshape(-1, 3)); g.C.append(col.reshape(-1, 4)); g.F.append(f); g.n += m * k * 2


def spray(L=1.0, half=0.27, fine=True, seed=0):
    """A flat bough spray along +Y: alternate side shoots, each forking again."""
    g = Geo(); r = np.random.default_rng(seed); up = np.array([0, 0, 1.0]); n = 26 if fine else 17
    ax = lambda t: np.array([0.02 * math.sin(t * 5 + seed) * L, t * L, -0.10 * L * t * t])
    tube(g, np.array([ax(t) for t in np.linspace(0, 0.97, 16)]), 0.0042 * L, 0.0012 * L, rgb(88, 66, 44), 0.0, 5)
    for i in range(n):
        t = 0.07 + 0.90 * i / n; sd = 1 if i % 2 else -1
        ln = half * (math.sin(math.pi * min(1, 0.16 + t * 0.80)) ** 0.8) * (0.8 + 0.35 * r.random()) * (1.0 if t < 0.8 else 0.8)
        a = math.radians(66 - 34 * t + r.normal(0, 5)); d = np.array([sd * math.sin(a), math.cos(a), r.normal(-0.06, 0.10)])
        twig(g, ax(t), d, up, ln, 0.25 + 0.5 * t, fine, r)
        m = int(ln / 0.034)
        for k in range(1, m):
            u = k / m; q = 1 if (k + i) % 2 else -1; b = a - q * 0.0 + q * sd * math.radians(-46 + 10 * u)
            l2 = ln * 0.42 * (1 - u * 0.75) * (0.75 + 0.5 * r.random())
            if l2 < 0.016: continue
            twig(g, ax(t) + norm(d) * ln * u - [0, 0, 0.18 * ln * u * u + 0.002], [sd * math.sin(b), math.cos(b), r.normal(-0.05, 0.12)], up, l2, 0.45 + 0.5 * max(u, t * 0.6), fine, r)
    twig(g, ax(0.96), ax(1.0) - ax(0.93), up, 0.09 * L, 1.0, fine, r)
    return g


def place(sc, me, M, off, s=1.0):
    from mathutils import Matrix
    ob = bpy.data.objects.new('i', me); m = np.eye(4); m[:3, :3] = np.asarray(M) * s; m[:3, 3] = off
    ob.matrix_world = Matrix(m.tolist()); sc.collection.objects.link(ob); return ob


def frame(d, up):
    """Columns that take the spray's (x across, y along, z up) into a direction."""
    y = norm(np.asarray(d, float)); x = norm(np.cross(y, up)); return np.stack([x, y, np.cross(x, y)], 1)


def limb(sc, sprays, L, base, d, up, r, dens=1.0, wood=None, hang=0.35, size=1.0):
    """A drooping branch with sprays along both sides and hanging from beneath."""
    d = norm(np.asarray(d, float)); s = norm(np.cross(d, up)); dr = r.uniform(0.10, 0.28)
    pt = lambda t: np.asarray(base, float) + d * (t * L) - up * (dr * L * t ** 1.8) + s * (0.05 * L * math.sin(t * 4 + r.random() * 0.1))
    if wood is not None: tube(wood, np.array([pt(t) for t in np.linspace(0, 0.96, 9)]), 0.016 * L, 0.003 * L, rgb(84, 66, 52), 0, 6)
    n = int((8 + 6 * L) * dens)
    for k in range(n):
        t = 0.16 + 0.84 * (k + r.random()) / n; sd = 1 if k % 2 else -1
        ln = size * (0.55 + 0.9 * math.sin(math.pi * min(1, t * 0.9 + 0.08))) * r.uniform(0.7, 1.2) * min(1.0, 0.35 + L / 5)
        dd = d * r.uniform(0.35, 1.0) + s * sd * r.uniform(0.5, 1.1) - up * r.uniform(0.0, 0.5 + hang)
        M = frame(dd, up + s * r.normal(0, 0.35)); place(sc, sprays[r.integers(len(sprays))], M, pt(t), ln)


def feather(sc, sprays, L, base, d, up, r, wood, hang):
    """A limb seen close: narrow fronds set apart along both sides, so sky shows between them.
    hang 0 = held flat, 1 = hanging like a curtain."""
    d = norm(np.asarray(d, float)); s = norm(np.cross(d, up)); base = np.asarray(base, float)
    pt = lambda t: base + d * (t * L) - up * (0.05 * L * t ** 2) + s * (0.035 * L * math.sin(t * 5.2))
    tube(wood, np.array([pt(t) for t in np.linspace(0, 0.97, 14)]), 0.011 * L, 0.0018 * L, rgb(84, 66, 52), 0, 7)
    n = int(L * 4.6)
    for k in range(n):
        t = 0.13 + 0.85 * (k + 0.5 * r.random()) / n; sd = 1 if k % 2 else -1
        if r.random() < 0.13: continue
        ln = (0.55 + 1.25 * math.sin(math.pi * min(1, 0.12 + t * 0.86)) ** 0.8) * r.uniform(0.62, 1.15)
        a = math.radians(68 - 36 * t + r.normal(0, 7)); flat = d * math.cos(a) + s * (sd * math.sin(a))
        dd = norm(flat * (1 - hang) + hang * (0.55 * d * r.uniform(0.2, 1.1) + 0.25 * s * sd - up)) + up * r.normal(-0.08, 0.10)
        M = frame(dd, up * (1 - hang) + s * (hang + r.normal(0, 0.25))) * np.array([0.62 * r.uniform(0.8, 1.2), 1, 1]); place(sc, sprays[r.integers(len(sprays))], M, pt(t), ln)
    place(sc, sprays[0], frame(pt(1.0) - pt(0.9), up) * np.array([0.7, 1, 1]), pt(0.93), 0.75)


def tree(sc, sprays, wood, x, H, r, kind):
    """A whole tree lying in the XY plane, trunk along +Y. kind: old (bare below, broken) or young (full spire)."""
    old = kind == 'old'; R0 = H * (0.021 if old else 0.0105); up = np.array([0, 1.0, 0])
    y = np.linspace(-1, H, 40); rad = R0 * (1 - (0.86 if old else 0.96) * np.clip(y / H, 0, 1)) + R0 * 0.9 * np.exp(-np.clip(y, 0, None) / (R0 * 2.2))
    a = np.linspace(0, 2 * np.pi, 20, endpoint=False); lean = r.normal(0, 0.012) * H
    P = np.stack([x + lean * (y[:, None] / H) ** 2 + rad[:, None] * np.cos(a), np.repeat(y[:, None], 20, 1), rad[:, None] * np.sin(a)], -1)
    streak = 0.75 + 0.5 * r.random(20)[None, :, None]; wood.grid(P, np.clip(rgb(92, 72, 60) * streak, 0, 1), 0, wrap=True)
    y0 = H * (r.uniform(0.34, 0.45) if old else 0.05); n = int(H * (1.7 if old else 2.9))
    for k in range(n):
        t = (k + r.random()) / n; yy = y0 + (H * 0.985 - y0) * t; az = k * 2.4 + r.normal(0, 0.5)
        if old and r.random() < 0.22: continue
        L = (H * 0.095 * (0.55 + 0.75 * math.sin(math.pi * min(1, t * 0.8 + 0.18))) * r.uniform(0.5, 1.25) if old else H * 0.135 * (1 - t) ** 0.8 * r.uniform(0.75, 1.15) + 0.5)
        d = np.array([math.cos(az), 0.10 + 0.5 * t - (0.2 if not old else 0), math.sin(az)]); rr = np.interp(yy, y, rad)
        limb(sc, sprays, L, [x + lean * (yy / H) ** 2 + d[0] * rr * 0.8, yy, d[2] * rr * 0.8], d, up, r, dens=0.62, wood=wood, hang=0.6, size=1.5 if old else 1.35)


def bake(sc, name, w, h, W, H, spp, ao, q, qn, zfill):
    ortho(sc, w / 2, h / 2, w, h, W, H)
    c, a = render(sc, material('colour', ao=ao[0], ao_dist=ao[1]), spp, name + '_c')
    n, _ = render(sc, material('normal'), max(12, spp // 3), name + '_n'); t, _ = render(sc, material('trans'), 8, name + '_t')
    np.savez_compressed(os.path.join(TMP, name + '.npz'), c=c.astype(np.float16), a=a.astype(np.float16), n=n.astype(np.float16), t=t.astype(np.float16))
    return c, a, n, t


if __name__ == '__main__':
    what = sys.argv[1:] or ['boughs', 'trees']
    if 'boughs' in what:
        sc = reset(); r = np.random.default_rng(3); k = 1.0 / 1.18  # the spray cell is 0.5 x 1 units and shows 0.59 x 1.18 m
        g = spray(1.12, 0.33, True, 4); place(sc, g.mesh('fine'), np.eye(3), (0.25, 0.012, 0), k)
        light = [spray(1.0, 0.30, False, i).mesh('l%d' % i) for i in range(3)]; wood = Geo(); z = 0.5 / 5.4
        # the limb seen from above and from the side, 5.4 m to a cell
        def limb_cell(ox, oy, up, hang):
            from mathutils import Matrix
            wd = Geo(); n0 = len(sc.collection.objects); feather(sc, light, 5.1, [2.7, 0.06, 0], [0.0, 1, 0.0], up, r, wd, hang)
            for o in list(sc.collection.objects)[n0:]: o.matrix_world = Matrix.Translation((ox, oy, 0)) @ Matrix.Scale(z, 4) @ o.matrix_world
            ob = bpy.data.objects.new('w', wd.mesh()); sc.collection.objects.link(ob); ob.scale = (z,) * 3; ob.location = (ox, oy, 0)
        limb_cell(0.5, 0.5, np.array([0, 0.0, 1.0]), 0.0)
        # seen from the side: the curtain hangs toward -x of the cell
        limb_cell(0.5 + 0.13, 0.0, np.array([1.0, 0, 0.12]), 0.86)
        c, a, n, t = bake(sc, 'conifer', 1, 1, 1024, 1024, 48, (0.8, 0.02), 78, 75, 0)
        save('conifer_c', dilate(c, a, 0.3), a, q=76)
        d = dilate(np.dstack([n[..., 0], n[..., 1], t[..., 0]]), a, 0.3, fill=np.array([0.5, 0.5, 0.6])).reshape(512, 2, 512, 2, 3).mean((1, 3)); save('conifer_n', d, q=74, linear=False)
    if 'trees' in what:
        sc = reset(); r = np.random.default_rng(8); light = [spray(1.0, 0.30, False, i).mesh('l%d' % i) for i in range(3)]; wood = Geo()
        # four cells, each 15 x 60 m
        for i, (kind, H) in enumerate([('old', 58), ('old', 53), ('young', 46), ('young', 34)]): tree(sc, light, wood, 7.5 + 15 * i, H, r, kind)
        sc.collection.objects.link(bpy.data.objects.new('w', wood.mesh())); print('objects', len(sc.collection.objects), flush=True)
        c, a, n, t = bake(sc, 'trees', 60, 60, 1024, 1024, 40, (0.85, 1.6), 78, 75, 0)
        save('trees_c', dilate(c, a, 0.3), a, q=74)
        d = dilate(np.dstack([n[..., 0], n[..., 1], t[..., 0]]), a, 0.3, fill=np.array([0.5, 0.5, 0.6])).reshape(256, 4, 256, 4, 3).mean((1, 3)); save('trees_n', d, q=74, linear=False)
