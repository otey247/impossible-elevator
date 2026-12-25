"""Understory atlas, 2048 x 1024 at about 1 mm a texel: sword fern, lady fern, huckleberry, vine maple,
redwood sorrel, hanging moss. Cells are listed in src/floors/forest/atlas.js."""
import sys; sys.path.insert(0, __file__.rsplit('/', 1)[0])
from forest_lib import *

R = np.random.default_rng(7)
U = lambda a, b: a + (b - a) * R.random()
MM = 0.001
G = Geo()
# every plant is built around the bottom centre of its cell; `at` moves it into place on the sheet
at = lambda g, x, y, **k: G.add(g, off=((x) * MM, (y) * MM, 0), **k)
jit = lambda c, k=0.12: np.asarray(c) * (1 + (R.random(3) - 0.5) * k) * U(1 - k, 1 + k)


def sword(L=0.99, half=0.085, pairs=62, green=(rgb(46, 78, 30), rgb(82, 116, 44)), dead=0.0, droop=0.0):
    g = Geo()
    t = np.linspace(0, 1, 60); wob = lambda t: 0.008 * np.sin(t * 5 + 1) * t
    pts = np.stack([wob(t), t * L, 0.004 * np.sin(t * 9)], -1)
    tube(g, pts, 0.0032, 0.0006, rgb(120, 116, 62) if not dead else rgb(110, 76, 44), 0.1)
    for i in range(pairs):
        t = 0.09 + 0.91 * (i + 0.5) / pairs
        prof = min(1, (max(t - 0.05, 0) / 0.22) ** 0.6) * (1 - t ** 3.2) ** 0.75
        for sd in (-1, 1):
            if R.random() < 0.015 + dead * 0.12: continue
            ln = half * (prof * 0.97 + 0.03) * U(0.9, 1.04)
            ang = math.radians(84 - 34 * t + U(-5, 5)); d = np.array([sd * math.sin(ang), math.cos(ang), U(-0.12, 0.10) - droop])
            c = green[0] * (1 - t) + green[1] * t; c = jit(c, 0.16)
            brown = dead > R.random() or (R.random() < 0.02)
            if brown: c = jit(rgb(122, 82, 46), 0.25)
            w = (0.0062 + 0.0008 * prof) * (0.45 + 0.55 * prof)
            roll = U(-0.3, 0.3) + sd * 0.12
            n = rot(d, roll) @ np.array([0, 0, 1.0])
            # broad at the stalk with a small upward ear, then a long even taper to a point
            pr = lambda u: (np.clip(1.12 - 0.35 * u - 0.6 * np.clip(u - 0.55, 0, 1) ** 1.3 * 2.0, 0.02, 2)) * smooth(-0.04, 0.06, u)
            tooth = lambda tt, uu, ph=U(0, 6): 0.16 * np.sin(tt * 60 + ph)
            blade(g, [wob(t) + sd * 0.0015, t * L + sd * 0.002, U(0, 0.004)], d, n, ln, w, pr, c, rib=c * 1.45 + 0.004, trans=0.75 if not brown else 0.45,
                  nl=22, nw=5, cup=0.35, bend=U(0.05, 0.22) + dead * 0.5, sweep=-sd * U(0.06, 0.16), edge=tooth)
            if prof > 0.25:  # the ear, pointing to the tip of the frond
                blade(g, [wob(t) + sd * 0.003, t * L + 0.003, 0.003], [sd * 0.35, 1, 0.1], [0, 0, 1], 0.0085 * prof, 0.0036, lambda u: np.sin(np.pi * np.clip(u * 0.85 + 0.12, 0, 1)), c * 1.05, trans=0.7, nl=5, nw=3)
    return g


def lady(L=0.97, half=0.145):
    g = Geo(); t = np.linspace(0, 1, 50); wob = lambda t: 0.012 * np.sin(t * 4) * t
    tube(g, np.stack([wob(t), t * L, 0 * t], -1), 0.003, 0.0006, rgb(140, 150, 70), 0.2)
    pairs = 27
    for i in range(pairs):
        t = 0.1 + 0.9 * (i + 0.5) / pairs; prof = np.sin(np.pi * min(1, t * 0.86 + 0.1)) ** 0.8 * (1 - t ** 5)
        for sd in (-1, 1):
            ln = half * (prof + 0.03) * U(0.9, 1.05); ang = math.radians(80 - 32 * t + U(-5, 5))
            d = np.array([sd * math.sin(ang), math.cos(ang), U(-0.1, 0.1)]); d = norm(d); s = np.cross([0, 0, 1.0], d)
            base = np.array([wob(t), t * L + sd * 0.004, U(0, 0.006)])
            c0 = jit(rgb(76, 116, 40) * (1 - t) + rgb(112, 146, 58) * t, 0.12)
            sag = lambda u: base + d * (ln * u) + np.array([0, 0.12 * ln * u * u, -0.12 * ln * u * u])
            tube(g, np.array([sag(u) for u in np.linspace(0, 1, 8)]), 0.0011, 0.0003, c0 * 1.3, 0.3, 4)
            m = max(4, int(ln / 0.0078))
            for k in range(m):
                u = (k + 0.4) / m; pl = 0.021 * (1 - u ** 1.6 * 0.86) * (0.55 + 0.45 * prof) * U(0.9, 1.1)
                for q in (-1, 1):
                    dd = d * 0.55 + s * q; c = jit(c0, 0.14)
                    lobes = lambda tt, uu, ph=U(0, 6): 0.34 * np.sin(tt * 26 + ph)
                    blade(g, sag(u) + np.array([0, 0, U(-0.001, 0.002)]), dd + np.array([0, 0, U(-0.2, 0.15)]), [U(-0.2, 0.2), U(-0.2, 0.2), 1], pl, 0.0036 * (0.6 + 0.4 * (1 - u)),
                          lambda x: np.sin(np.pi * np.clip(x * 0.8 + 0.2, 0, 1)) ** 0.7, c, rib=c * 1.25, trans=0.95, nl=11, nw=3, cup=0.2, bend=0.1, edge=lobes)
    return g


OVAL = lambda u: np.sin(np.pi * np.clip(u, 0.0, 1) ** 0.82) ** 0.8
def huckle(H=0.5, seed=1):
    g = Geo(); r = np.random.default_rng(seed)
    def stem(p, ang, ln, th, depth):
        n = max(4, int(ln / 0.017)); pts = [np.array(p, float)]; sd = 1
        for k in range(n):
            u = k / n; a = ang + 0.16 * sd; ang += r.normal(0, 0.05) - 0.012 * np.sign(ang) * -1
            q = pts[-1] + np.array([math.sin(a), math.cos(a), r.normal(0, 0.1)]) * ln / n
            red = rgb(120, 58, 44) * (1 - u) + rgb(120, 120, 60) * u
            tube(g, [pts[-1], (pts[-1] + q) / 2, q], th * (1 - u * 0.7), th * (1 - (u + 1 / n) * 0.7), red, 0.1, 5)
            if depth < 2 and 0.12 < u < 0.75 and r.random() < (0.5 if depth == 0 else 0.22):
                stem(q, a + sd * (0.55 + r.random() * 0.35), ln * (0.55 - 0.3 * u) * (0.8 + 0.4 * r.random()), th * 0.6, depth + 1)
            if u > 0.08 or depth:
                young = u ** 2
                c = (rgb(50, 82, 32) * (1 - young) + rgb(116, 134, 52) * young) * (0.8 + 0.4 * r.random())
                if r.random() < 0.05: c = rgb(150, 74, 44)
                la = a + sd * (0.85 + 0.4 * r.random()); l = (0.024 + 0.008 * r.random()) * (1 - 0.35 * u)
                blade(g, q + np.array([0, 0, 0.001]), [math.sin(la), math.cos(la), r.normal(-0.1, 0.25)], [r.normal(0, 0.3), r.normal(0, 0.3), 1], l, l * 0.27, OVAL, c, rib=c * 1.5, trans=0.8, nl=9, nw=5, cup=0.35, bend=0.1)
            pts.append(q); sd = -sd
    stem([r.normal(0, 0.004), 0.002, 0], r.normal(0, 0.1), H * 0.93, 0.0024, 0)
    return g


def palmate(g, c, size, yaw, tilt, col, lobes=7, r=R):
    """Vine maple leaf: ribs fan from the stalk, blade pleated between them, toothed edge."""
    span = math.radians(292); na, nr = 113, 9
    th = np.linspace(-span / 2, span / 2, na); k = th / span * (lobes) ; f = np.abs((k + 0.5) % 1 - 0.5) * 2  # 0 on a rib, 1 between
    env = 0.62 + 0.38 * np.cos(th * 0.55); teeth = 0.045 * (np.abs((th * 21) % 1 - 0.5) * 2 - 0.5)
    rad = size * env * (1 - 0.42 * f ** 1.25 + teeth) * (1 - 0.04 * np.sin(th * 3 + yaw))
    u = np.linspace(0.02, 1, nr)[None, :]; rr = rad[:, None] * u
    z = -0.10 * size * f[:, None] * u * 0.8 - 0.22 * size * u ** 2.2 + 0.03 * size * np.sin(th[:, None] * 5 + 2 * u)
    P = np.stack([np.sin(th)[:, None] * rr, np.cos(th)[:, None] * rr, z], -1)
    M = rot([math.cos(yaw), math.sin(yaw), 0], tilt) @ rot([0, 0, 1], -yaw)
    cc = np.broadcast_to(col, (na, nr, 3)) * (1 + 0.35 * smooth(0.18, 0.0, f)[:, None, None] - 0.10 * u[..., None])
    g.grid(P @ M.T + np.asarray(c), cc, 0.95)


def maple(seed=3, H=0.56):
    """A flat spray: opposite side twigs, each ending in a pair and a terminal leaf."""
    g = Geo(); r = np.random.default_rng(seed); wood = rgb(104, 92, 52)
    def leaf(e, pa, size):
        pl = 0.022 + 0.018 * r.random(); tip = e + np.array([math.sin(pa) * pl, math.cos(pa) * pl, 0.008 + 0.035 * r.random()])
        tube(g, [e, (e + tip) / 2 + [0, 0, 0.004], tip], 0.0008, 0.0005, rgb(150, 100, 60), 0.3, 4)
        hue = r.random(); c = (rgb(84, 118, 40) * (1 - hue) + rgb(128, 146, 54) * hue) * (0.8 + 0.3 * r.random())
        palmate(g, tip, size * (0.85 + 0.3 * r.random()), pa + r.normal(0, 0.3), r.normal(0, 0.42), c, 7, r)
    def twig(p, ang, ln, nodes, th, sub):
        q = np.array(p, float)
        for k in range(1, nodes + 1):
            u = k / nodes; a = ang * (1 - 0.3 * u) + r.normal(0, 0.08); e = q + np.array([math.sin(a), math.cos(a), r.normal(0, 0.05)]) * ln / nodes
            tube(g, [q, (q + e) / 2 + [0, 0, 0.002], e], th * (1 - 0.6 * (u - 1 / nodes)), th * (1 - 0.6 * u), wood, 0.0, 5)
            for sd in (-1, 1):
                if sub and k < nodes: twig(e, a + sd * (0.95 - 0.25 * u), ln * (0.52 - 0.32 * u), 2 if u < 0.7 else 1, th * 0.6, False)
                else: leaf(e, a + sd * (0.75 + 0.35 * r.random()), 0.046)
            q = e
        leaf(q, ang * 0.7, 0.054)
    twig([0, 0.005, 0], 0.06, H * 0.82, 5, 0.0032, True)
    return g


def trefoil(size=0.036, col=(rgb(58, 98, 34), rgb(96, 136, 48)), fold=0.5, seed=0):
    g = Geo(); r = np.random.default_rng(seed); y0 = r.random() * 2
    for j in range(3):
        a = y0 + j * 2 * np.pi / 3 + r.normal(0, 0.06); nl, nw = 18, 15
        t = np.linspace(0, 1, nl)[:, None]; u = np.linspace(-1, 1, nw)[None, :]
        # heart shape, notch outward: the length depends on u as much as the width on t
        w = size * 0.60 * np.sin(np.pi * np.clip(t * 0.86, 0, 1) ** 0.85 * 0.62)
        y = size * t * (0.86 + 0.16 * np.sin(np.pi * np.clip(np.abs(u) * 1.15, 0, 1)) - 0.10 * np.abs(u) ** 4)
        x = w * u; z = -fold * np.abs(x) + 0.0 * t - 0.14 * size * t ** 2 + 0.02 * size * np.sin(9 * t + 3 * u)
        P = np.stack([x, y, z], -1); M = rot([0, 0, 1], a) @ rot([1, 0, 0], r.normal(-0.05, 0.12))
        c = col[0] * (1 - t[..., None]) + col[1] * t[..., None]
        vein = 0.10 * np.maximum(0, np.cos((t * 6 - np.abs(u) * 2.2) * 2 * np.pi)) ** 6
        blotch = 0.55 * np.exp(-((np.abs(u) - 0.16) / 0.14) ** 2 - ((t - 0.42) / 0.26) ** 2)
        c = c * (1 + vein[..., None] + blotch[..., None] * np.array([1.0, 0.8, 1.4])) * (1 + 0.5 * np.exp(-(u / 0.05) ** 2))[..., None] * (0.9 + 0.2 * r.random())
        g.grid(P @ M.T, np.broadcast_to(c, (nl, nw, 3)), 0.9)
    tube(g, [[0, 0, -0.004], [0, 0, 0], [0, 0, 0.0012]], 0.0012, 0.001, rgb(150, 110, 70), 0.2, 6)
    return g


def deadleaf(seed=4):
    g = Geo(); palmate(g, [0, 0, 0], 0.036, 0.3, 0.15, rgb(134, 86, 44), 7, np.random.default_rng(seed)); return g


def drape(W=0.17, H=0.98, seed=1, n=26):
    """Cat-tail moss: ropes of tiny overlapping shoots hanging from a limb, dense at the top, wispy below."""
    g = Geo(); r = np.random.default_rng(seed)
    for i in range(n):
        x0 = (i / (n - 1) - 0.5) * W * 0.9 + r.normal(0, 0.004); ln = H * (0.18 + 0.8 * r.random() ** 1.3) * (1 - 0.5 * abs(x0 / (W * 0.5)) ** 2)
        m = int(ln / 0.0065); ph = r.random() * 6; pts = []
        for k in range(m + 1):
            u = k / m; pts.append([x0 * (1 - 0.25 * u) + 0.007 * math.sin(ph + u * 6) * u, H - u * ln, r.random() * 0.01 + 0.004 * math.sin(k * 0.4 + ph)])
        pts = np.array(pts); tube(g, pts, 0.0012, 0.0005, rgb(92, 84, 40), 0.3, 4)
        for k in range(m):
            u = k / m; fl = 0.013 * (1 - 0.75 * u ** 2) * (0.5 + r.random())
            for q in (-1, 1):
                a = q * (0.5 + 0.7 * r.random()); c = (rgb(76, 88, 30) * (1 - u) + rgb(140, 146, 60) * u) * (0.7 + 0.6 * r.random())
                blade(g, pts[k], [math.sin(a), -math.cos(a), r.normal(0, 0.4)], [r.normal(0, 0.4), 0.2, 1], fl, 0.0021, lambda x: np.sin(np.pi * np.clip(x * 0.8 + 0.15, 0, 1)), c, trans=0.85, nl=4, nw=3, cup=0.2, bend=0.15)
    return g


if __name__ == '__main__':
    at(sword(), 96, 8)
    at(sword(half=0.08, pairs=56, green=(rgb(54, 86, 32), rgb(104, 132, 50))), 288, 8)
    at(sword(half=0.07, pairs=50, green=(rgb(96, 82, 40), rgb(120, 96, 46)), dead=0.8, droop=0.15), 480, 8)
    at(lady(), 736, 10)
    squeeze = np.diag([0.66, 0.96, 0.8])
    at(huckle(seed=5), 1046, 516, M=squeeze); at(huckle(seed=21), 940, 4, M=squeeze)
    at(maple(), 1408, 516, M=np.eye(3) * 0.9)
    k = np.eye(3) * 3.05  # sorrel is drawn at about 0.33 mm a texel
    at(trefoil(seed=1), 1280, 384, M=k)
    at(trefoil(seed=2, col=(rgb(42, 78, 30), rgb(66, 104, 40)), fold=0.35), 1536, 384, M=k)
    at(trefoil(seed=3, col=(rgb(92, 116, 40), rgb(136, 154, 62)), fold=0.8), 1280, 128, M=k)
    at(deadleaf(), 1536, 118, M=k)
    at(drape(seed=1), 1760, 30); at(drape(seed=9, n=18), 1952, 30)
    sc = reset(); ob = bpy.data.objects.new('sheet', G.mesh()); sc.collection.objects.link(ob); print('verts', G.n, flush=True)
    W, H = 2048, 1024
    ortho(sc, W / 2 * MM, H / 2 * MM, W * MM, H * MM, W, H)
    c, a = render(sc, material('colour', ao=0.75, ao_dist=0.02), 48, 'under_c')
    n, _ = render(sc, material('normal'), 24, 'under_n'); t, _ = render(sc, material('trans'), 12, 'under_t')
    np.savez_compressed(os.path.join(TMP, 'under.npz'), c=c.astype(np.float16), a=a.astype(np.float16), n=n.astype(np.float16), t=t.astype(np.float16))
    save('understory_c', dilate(c, a), a, q=78)
    d = dilate(np.dstack([n[..., 0], n[..., 1], t[..., 0]]), a, fill=np.array([0.5, 0.5, 0.6]))
    d = d.reshape(H // 2, 2, W // 2, 2, 3).mean((1, 3))
    save('understory_n', d, q=78, linear=False)
