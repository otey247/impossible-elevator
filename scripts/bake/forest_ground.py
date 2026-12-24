"""Tiling ground: redwood duff (2.4 m, 1024 px) and feather moss (1 m, 512 px), scattered piece by piece,
rendered from above. Colour carries the baked occlusion; the height is a separate grey image from which the
floor builds its normal map at load time."""
import sys; sys.path.insert(0, __file__.rsplit('/', 1)[0])
from forest_lib import *
from forest_understory import palmate

R = np.random.default_rng(5)


def periodic(T, n, k, seed, gain=0.55):
    """Smooth tiling noise on an n x n grid, lowest frequency k waves a tile."""
    r = np.random.default_rng(seed); f = np.fft.fftfreq(n, 1 / n); fx, fy = np.meshgrid(f, f); q = np.hypot(fx, fy)
    amp = np.where((q >= k * 0.6) & (q < k * 24), (np.maximum(q, 1) / k) ** (-1 - gain * 1.5), 0)
    v = np.fft.ifft2(np.fft.fft2(r.normal(size=(n, n))) * amp).real; return (v - v.min()) / (v.max() - v.min())


def scatter(sc, T, items, height):
    """items: (mesh, x, y, dz, yaw, tilt axis angle, scale). Copies across the edges so the tile wraps."""
    from mathutils import Matrix, Euler
    n = height.shape[0]
    for me, x, y, dz, e, s, rad in items:
        z = height[int(y / T * n) % n, int(x / T * n) % n] + dz; M = (Euler(e).to_matrix() * s).to_4x4()
        for ox in (-T, 0, T):
            for oy in (-T, 0, T):
                if -rad < x + ox < T + rad and -rad < y + oy < T + rad:
                    ob = bpy.data.objects.new('i', me); m = M.copy(); m.translation = (x + ox, y + oy, z); ob.matrix_world = m; sc.collection.objects.link(ob)


def base(sc, T, height, colfn, over=0.15):
    n = height.shape[0]; m = int(n * (1 + 2 * over)); i = (np.arange(m) - int(n * over)); X, Y = np.meshgrid(i / n * T, i / n * T)
    H = height[np.ix_(i % n, i % n)]; g = Geo(); g.grid(np.stack([X, Y, H], -1).transpose(1, 0, 2), colfn(H, X, Y).transpose(1, 0, 2), 0)
    sc.collection.objects.link(bpy.data.objects.new('base', g.mesh()))


def sprig(seed, L=0.085):
    """A shed redwood shoot: rust brown, needles half gone, slightly curled."""
    g = Geo(); r = np.random.default_rng(seed); m = int(L / 0.0030); hue = r.random()
    c0 = rgb(138, 82, 44) * (1 - hue) + rgb(112, 78, 52) * hue; bend = r.normal(0, 0.3)
    path = lambda u: np.stack([bend * L * u ** 2, u * L, 0.012 * np.sin(u * 3)], -1)
    tube(g, path(np.linspace(0, 1, 6)), 0.0011, 0.0006, rgb(104, 72, 46), 0, 4)
    for k in range(m):
        u = k / m; ln = 0.015 * math.sin(math.pi * (0.15 + 0.8 * u)) ** 0.6
        for sd in (-1, 1):
            if r.random() < 0.22: continue
            a = math.radians(58 - 20 * u + r.normal(0, 9)); blade(g, path(np.array(u)), [sd * math.sin(a), math.cos(a), r.normal(0.05, 0.25)], [0, 0, 1], ln * r.uniform(0.8, 1.15), 0.00105, lambda t: 1 - 0.75 * t ** 3, c0 * r.uniform(0.65, 1.35), trans=0, nl=3, nw=3, cup=0.3, bend=r.normal(0.1, 0.2))
    return g


def needle(seed):
    g = Geo(); r = np.random.default_rng(seed); c = [rgb(150, 92, 50), rgb(118, 74, 46), rgb(92, 66, 48), rgb(164, 118, 74)][seed % 4]
    blade(g, [0, 0, 0], [0, 1, 0], [0, 0, 1], r.uniform(0.012, 0.022), 0.0011, lambda t: 1 - 0.7 * t ** 3, c, trans=0, nl=4, nw=3, cup=0.3, bend=r.normal(0, 0.25)); return g


def stick(seed):
    g = Geo(); r = np.random.default_rng(seed); L = r.uniform(0.10, 0.42); n = 9; p = np.cumsum(np.stack([r.normal(0, 0.10, n), np.ones(n), r.normal(0, 0.05, n)], -1), 0) * L / n
    c = [rgb(108, 88, 70), rgb(82, 62, 48), rgb(130, 112, 92)][seed % 3]; w = r.uniform(0.0015, 0.0052); tube(g, p, w, w * 0.55, np.clip(np.repeat(c[None], n, 0) * r.uniform(0.8, 1.2, (n, 1)), 0, 1), 0, 7)
    if L > 0.2: tube(g, p[4] + np.outer(np.linspace(0, 1, 4), [r.choice([-1, 1]) * L * 0.25, L * 0.25, 0.01]), w * 0.6, w * 0.3, c * 0.9, 0, 5)
    return g


def cone(seed):
    """Redwood cone: an oval of wrinkled shield scales, the size of an olive."""
    g = Geo(); r = np.random.default_rng(seed); n = 30; gold = math.pi * (3 - math.sqrt(5)); c0 = rgb(98, 66, 44) * r.uniform(0.85, 1.2)
    for i in range(n):
        y = 1 - 2 * (i + 0.5) / n; q = math.sqrt(1 - y * y); d = np.array([q * math.cos(i * gold), y, q * math.sin(i * gold)]); c = d * [0.0105, 0.0135, 0.0105]
        t1 = norm(np.cross(d, [0, 1, 0.01])); t2 = np.cross(d, t1); a = np.linspace(0, 2 * np.pi, 7)[:-1]; ring = lambda s, h: c + d * h + (t1 * np.cos(a)[:, None] * 1.35 + t2 * np.sin(a)[:, None]) * s
        P = np.stack([ring(0.0046, -0.004), ring(0.0046, 0.0010), ring(0.0030, 0.0022), ring(0.0006, 0.0006)]); g.grid(P, np.stack([c0 * k for k in (0.25, 1.0, 1.35, 0.55)])[:, None], 0, wrap=True)
    return g


def flake(seed):
    g = Geo(); r = np.random.default_rng(seed); L = r.uniform(0.03, 0.10); c = rgb(126, 78, 54) * r.uniform(0.7, 1.3); ph = r.random() * 6
    blade(g, [0, 0, 0.002], [0, 1, 0], [0, 0, 1], L, L * r.uniform(0.10, 0.2), lambda t: 0.75 + 0.25 * np.sin(t * 9 + ph) - 0.5 * t ** 5, c, trans=0, nl=16, nw=7, cup=r.uniform(-0.3, 0.5), bend=0.05); return g


def frondlet(seed, L=0.034):
    """Feather moss: a flat, twice-branched shoot covered in scale leaves."""
    g = Geo(); r = np.random.default_rng(seed); n = 13
    lo, hi = rgb(58, 74, 22), rgb(150, 160, 58)
    for k in range(n):
        u = k / n; p = np.array([0, u * L, 0.10 * L * math.sin(u * 3)]); c = (lo * (1 - u) + hi * u) * r.uniform(0.75, 1.2)
        blade(g, p, [r.normal(0, 0.15), 1, 0.2], [0, 0, 1], L / n * 1.9, 0.0012, lambda t: np.sin(np.pi * np.clip(t * 0.8 + 0.18, 0, 1)), c, trans=0, nl=4, nw=3)
        for sd in (-1, 1):
            ln = L * 0.40 * math.sin(math.pi * min(1, 0.2 + u * 0.8)) * r.uniform(0.7, 1.2); a = math.radians(58 - 16 * u); m = 5
            for q in range(m):
                v = q / m; b = p + np.array([sd * math.sin(a), math.cos(a), -0.15 * v]) * ln * v; cc = (lo * (1 - v) + hi * v) * r.uniform(0.7, 1.25)
                blade(g, b, [sd * math.sin(a), math.cos(a), r.normal(0, 0.2)], [0, 0, 1], ln / m * 2.0, 0.0010 * (1.2 - 0.6 * v), lambda t: np.sin(np.pi * np.clip(t * 0.8 + 0.18, 0, 1)), cc, trans=0, nl=3, nw=3, cup=0.3)
    return g


def finish(name, sc, T, N, spp, ao, dist, zr, q, qh):
    ortho(sc, T / 2, T / 2, T, T, N, N)
    c, _ = render(sc, material('colour', ao=ao, ao_dist=dist), spp, name + '_c'); h, _ = render(sc, material('height', zr=zr), 16, name + '_h')
    h = h[..., 0]; lo, hi = np.percentile(h, [0.3, 99.7]); print(name, 'height span', (hi - lo) * (zr[1] - zr[0]), flush=True); h = np.clip((h - lo) / (hi - lo), 0, 1)
    np.savez_compressed(os.path.join(TMP, name + '.npz'), c=c.astype(np.float16), h=h.astype(np.float16))
    save(name + '_c', c, q=q); p = os.path.join(OUT, name + '_h.webp'); Image.fromarray((h * 255 + 0.5).astype(np.uint8)).save(p, quality=qh, method=6); print(name + '_h', os.path.getsize(p) // 1024, 'KB', flush=True)


def duff():
    sc = reset(); T = 2.4; n = 384; H = periodic(T, n, 3, 1) * 0.05 + periodic(T, n, 22, 2) * 0.012; mt = periodic(T, n, 5, 3)
    base(sc, T, H, lambda h, X, Y: (rgb(58, 42, 30)[None, None] * (0.6 + 0.9 * mt[np.ix_((Y[:, 0] / T * n).round().astype(int) % n, (X[0] / T * n).round().astype(int) % n)])[..., None]))
    P = lambda: (R.random() * T, R.random() * T); it = []
    ms = [needle(i).mesh('n%d' % i) for i in range(12)]; mp = [sprig(i, 0.05 + 0.012 * (i % 6)).mesh('s%d' % i) for i in range(18)]; mt_ = [stick(i).mesh('t%d' % i) for i in range(16)]
    mc = [cone(i).mesh('c%d' % i) for i in range(4)]; mf = [flake(i).mesh('f%d' % i) for i in range(12)]
    ml = []
    for i in range(6):
        g = Geo(); palmate(g, [0, 0, 0], 0.034, 0.3, 0.1, [rgb(132, 92, 50), rgb(98, 70, 46), rgb(150, 116, 58)][i % 3], 7, np.random.default_rng(i)); ml.append(g.mesh('l%d' % i))
    # clumped, not even: litter drifts into the hollows
    dens = 1 - H / H.max()
    for i in range(9000):
        x, y = P(); it.append((ms[i % 12], x, y, R.uniform(0.0, 0.012), (R.normal(0, 0.35), R.normal(0, 0.35), R.uniform(0, 6.3)), 1, 0.03))
    for i in range(3300):
        x, y = P()
        if R.random() > 0.35 + dens[int(y / T * n) % n, int(x / T * n) % n]: continue
        it.append((mp[i % 18], x, y, R.uniform(0.001, 0.018), (R.normal(0, 0.22), R.normal(0, 0.3), R.uniform(0, 6.3)), R.uniform(0.8, 1.25), 0.13))
    for i in range(170): x, y = P(); it.append((mt_[i % 16], x, y, R.uniform(0.006, 0.02), (R.normal(0, 0.06), R.uniform(0, 6), R.uniform(0, 6.3)), R.uniform(0.5, 1.1), 0.5))
    for i in range(46): x, y = P(); it.append((mc[i % 4], x, y, 0.016, (R.normal(0, 0.5), R.uniform(0, 6), R.uniform(0, 6.3)), R.uniform(0.8, 1.15), 0.03))
    for i in range(110): x, y = P(); it.append((mf[i % 12], x, y, R.uniform(0.008, 0.018), (R.normal(0, 0.12), R.normal(0, 0.2), R.uniform(0, 6.3)), 1, 0.12))
    for i in range(34): x, y = P(); it.append((ml[i % 6], x, y, 0.022, (R.normal(0, 0.2), R.normal(0, 0.3), R.uniform(0, 6.3)), R.uniform(0.8, 1.3), 0.06))
    scatter(sc, T, it, H); print('objects', len(sc.collection.objects), flush=True)
    finish('duff', sc, T, 1024, 40, 0.92, 0.035, (-0.05, 0.12), 68, 60)


def moss():
    sc = reset(); T = 1.0; n = 320; bump = periodic(T, n, 4, 9, 0.9); H = 0.05 * smooth(0.25, 0.75, bump) + 0.008 * periodic(T, n, 16, 4)
    base(sc, T, H, lambda h, X, Y: np.broadcast_to(rgb(34, 40, 16), h.shape + (3,)))
    ms = [frondlet(i, 0.026 + 0.004 * (i % 4)).mesh('m%d' % i) for i in range(14)]; it = []
    gy, gx = np.gradient(H, T / n)
    for i in range(8200):
        x, y = R.random() * T, R.random() * T; j, k = int(y / T * n) % n, int(x / T * n) % n
        dirn = math.atan2(-gy[j, k], -gx[j, k]) - math.pi / 2 + R.normal(0, 0.9); it.append((ms[i % 14], x, y, R.uniform(0, 0.006), (R.uniform(-0.1, 0.75), R.normal(0, 0.4), dirn), R.uniform(0.8, 1.3), 0.05))
    ns = [needle(i).mesh('n%d' % i) for i in range(8)]
    for i in range(90): x, y = R.random() * T, R.random() * T; it.append((ns[i % 8], x, y, 0.012, (R.normal(0, 0.3), 0, R.uniform(0, 6.3)), 1, 0.03))
    scatter(sc, T, it, H); finish('moss', sc, T, 512, 48, 0.94, 0.03, (-0.03, 0.12), 74, 62)


if __name__ == '__main__':
    for f in sys.argv[1:] or ['duff', 'moss']: globals()[f]()
