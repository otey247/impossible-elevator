"""The thing that looks in at the gate: sculpted relief of the near side of its head, its hide, and its iris.
   python3 scripts/bake/deep/leviathan.py  ->  src/assets/deep/beast.bin, beast.webp, beast_n.webp, hide.webp, iris.webp
Relief is a height over the side view of the head: X metres behind the snout (0..24), y metres above the belly
(0..13.5). Forms broader than a hand's breadth go into beast.bin and become geometry (src/floors/deep/leviathan.js);
what is finer goes into the normal map (RG, with B how open the hollow is). hide.webp is a 2.6 m tile of bare skin."""
import gzip, json, os, numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.spatial import cKDTree

OUT = 'src/assets/deep/'
SW, SH, W, H = 24.0, 13.5, 2048, 1152
EYE = (10.0, 2.1) # keep in step with leviathan.js
rng = np.random.default_rng(77)
sm = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))


def noise(x, y, seed, period=None):
    """Gradient noise, roughly -1..1; repeats every `period` cells."""
    r = np.random.default_rng(seed); n = period or 256; ang = r.uniform(0, 2 * np.pi, (n, n)); gx, gy = np.cos(ang), np.sin(ang)
    i, j = np.floor(x).astype(int), np.floor(y).astype(int); f, g = x - i, y - j; u, v = f * f * f * (f * (f * 6 - 15) + 10), g * g * g * (g * (g * 6 - 15) + 10); out = 0
    for a in (0, 1):
        for b in (0, 1):
            p, q = (i + a) % n, (j + b) % n
            out = out + (gx[p, q] * (f - a) + gy[p, q] * (g - b)) * (u if a else 1 - u) * (v if b else 1 - v)
    return out * 1.5


def fbm(x, y, seed, o=4, period=None): return sum(noise(x * 2 ** k, y * 2 ** k, seed + k, period and period * 2 ** k) * 0.5 ** k for k in range(o)) / (2 - 0.5 ** (o - 1))


def save(name, a, q): Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)).save(OUT + name, quality=q, method=6); print(name, os.path.getsize(OUT + name))
def slopes(h, dx, dy=None): gy, gx = np.gradient(h); return gx / dx, gy / (dy or dx)
def shrink(a, w, h): return np.stack([np.asarray(Image.fromarray(c.astype(np.float32)).resize((w, h), Image.BOX)) for c in np.moveaxis(np.atleast_3d(a), -1, 0)], -1)


def pack_normal(gx, gy): n = np.stack([-gx, -gy, np.ones_like(gx)], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True); return n[..., 0] * 0.5 + 0.5, n[..., 1] * 0.5 + 0.5


# ---------------- the hide: creases that split the skin into plates, and plates into smaller ones ----------------
def cells(n, count, seed, stretch=(1, 1), warp=None):
    """Distance to the nearest crease (F2 - F1) of a tiling Voronoi pattern, and a number per plate."""
    r = np.random.default_rng(seed); p = r.random((count, 2)); g = (np.arange(n) + .5) / n; X, Y = np.meshgrid(g, g); U, V = X, Y
    if warp is not None: U, V = X + warp[0], Y + warp[1]
    all_ = np.concatenate([p + (i, j) for i in (-1, 0, 1) for j in (-1, 0, 1)]); s = np.array(stretch, float)
    d, k = cKDTree(all_ * s).query(np.stack([U, V], -1).reshape(-1, 2) * s, k=2)
    return ((d[:, 1] - d[:, 0]) * np.sqrt(count)).reshape(n, n), r.random(count)[k[:, 0] % count].reshape(n, n)


def hide(n=1024, out=768):
    size = 2.6; g = (np.arange(n) + .5) / n; X, Y = np.meshgrid(g, g)
    w1 = (fbm(X * 4, Y * 4, 1, 4, 4) * .060, fbm(X * 4, Y * 4, 11, 4, 4) * .060); w2 = (fbm(X * 12, Y * 12, 21, 3, 12) * .016, fbm(X * 12, Y * 12, 31, 3, 12) * .016)
    a, ka = cells(n, 70, 3, (1.0, 2.6), w1); b, kb = cells(n, 1100, 4, (1.0, 1.8), tuple(p + q for p, q in zip(w1, w2))); c, kc = cells(n, 12000, 5, (1, 1.15), w2)
    amp = np.clip(.5 + .8 * fbm(X * 3, Y * 3, 41, 3, 3), 0, 1); amp2 = np.clip(.5 + .8 * fbm(X * 5, Y * 5, 43, 3, 5), 0, 1) # slack here, drawn tight there
    pillow = lambda f, e, p: np.minimum(f / e, 1) ** p # soft between the creases, not flat: this is skin, not dried mud
    h = 0.013 * pillow(gaussian_filter(a, 3, mode='wrap'), 1.1, .62) * amp + 0.0085 * pillow(gaussian_filter(b, 1.2, mode='wrap'), .95, .70) * (.25 + amp2) + 0.0030 * pillow(c, .8, .8) * (1.15 - .5 * amp)
    h += 0.0030 * (kb - .5) * amp2 + 0.0012 * (kc - .5) + 0.010 * fbm(X * 5, Y * 5, 51, 4, 5)
    # long wrinkles run through everything, pulled along the body
    for s, kx, ky, d in ((61, 1, 11, .010), (71, -2, 24, .0055), (81, 3, 47, .003)):
        q = np.sin(np.pi * (Y * ky + X * kx + .16 * ky * fbm(X * 2, Y * 2, s + 5, 4, 2))); h += d * np.abs(q) ** .5 * sm(-.2, .5, fbm(X * 4, Y * 4, s + 7, 2, 4))
    # pores and small healed bites
    for cx, cy, r in np.c_[np.random.default_rng(8).random((320, 2)), np.random.default_rng(9).uniform(.003, .011, 320)]:
        d = np.hypot((X - cx + .5) % 1 - .5, (Y - cy + .5) % 1 - .5) / r; h -= np.where(d < 3, .0040 * np.exp(-d * d) - .0016 * np.exp(-((d - 1.5) / .4) ** 2), 0)
    dx = size / n; hp = np.pad(h, 4, mode='wrap'); gx, gy = slopes(hp, dx, -dx); r, gch = pack_normal(gx[4:-4, 4:-4] * 1.2, gy[4:-4, 4:-4] * 1.2)
    cav = np.clip(.60 + (h - gaussian_filter(h, 5, mode='wrap')) * 90 + (h - gaussian_filter(h, 20, mode='wrap')) * 45, 0, 1)
    save('hide.webp', shrink(np.stack([r, gch, cav], -1), out, out), 44)
    return h, dx


# ---------------- the head ----------------
def head():
    X, Y = np.meshgrid((np.arange(W) + .5) / W * SW, SH - (np.arange(H) + .5) / H * SH) # top row is the back
    ex, ey = X - EYE[0], Y - EYE[1]; t = -0.10; ex, ey = ex * np.cos(t) + ey * np.sin(t), -ex * np.sin(t) + ey * np.cos(t) # the front corner sits a little lower
    r = np.hypot(ex, ey); th = np.arctan2(ey, ex)
    h = .30 * fbm(X * .22, Y * .30, 1, 3) + .11 * fbm(X * .75, Y * .95, 5, 3) + .03 * fbm(X * 2.6, Y * 3.2, 9, 4)
    pale = np.zeros_like(h); dark = np.zeros_like(h); raw = np.zeros_like(h)
    warp = lambda s, k=1.0: k * fbm(X * .5, Y * .5, s, 3)
    crease = lambda d, w: np.exp(-np.abs(d) / w)          # a sharp valley between two soft rolls
    roll = lambda p: np.abs(np.sin(np.pi * p)) ** .55     # rolls of flesh, one per unit of p

    # rolls of skin round the eye, wider as they leave it, broken up by the direction they run in
    rr = r * (1 + .05 * np.sin(th * 3 + .7) + .07 * fbm(np.cos(th) * 2 + 5, np.sin(th) * 2 + 5, 15, 3)) + .10 * warp(17)
    k = 2.6 * np.log(np.maximum(rr, .5) / 2.42) / np.log(2) * 1.35 # how many rolls out from the lid
    near = sm(2.25, 2.6, rr) * sm(6.4, 3.0, rr); strength = .55 + .45 * np.clip(np.sin(th * 1 + .15), -1, 1) ** 2 + .15 * np.cos(th)
    h += near * strength * .30 * (roll(k) - .55) * (1 - .10 * k)
    h += near * .05 * (roll(k * 3.1 + warp(18, 1.6)) - .5)
    # brow: a heavy, worn shelf; and the bag under the eye
    h += .75 * np.exp(-((rr - 3.65) / .62) ** 2) * sm(.05, .75, np.sin(th)) * (1 + .35 * fbm(X * .8, Y * .8, 19, 3))
    h += .32 * np.exp(-((rr - 3.05) / .42) ** 2) * sm(-.15, -.8, np.sin(th))
    # crow's feet, fanned out behind the rear corner
    fan = np.abs(th) < 1.0; f = th * 9.5 / (1 + .10 * r) + .5 + warp(23, .8); fw = sm(2.5, 3.2, r) * sm(7.5, 3.8, r) * sm(1.0, .55, np.abs(th))
    h += fw * .16 * (roll(f) - .6)
    # the front corner drains into a groove that runs down to the mouth
    g = ey + .35 + .16 * (ex + 2.2) + .12 * warp(25); h -= .24 * crease(g, .12) * sm(-2.3, -2.9, ex) * sm(-6.0, -4.0, ex)

    # the mouth: lips pressed shut, with the folds of a jaw that has opened very wide
    lip = 2.35 - .16 * X + .010 * X * X * (X < 9) + .10 * np.sin(X * 1.1) + .06 * warp(27); d = Y - lip; on = sm(8.1, 6.4, X)
    h += on * (.30 * np.exp(-((d - .34) / .26) ** 2) + .34 * np.exp(-((d + .36) / .30) ** 2) - .55 * crease(d, .075)); dark += on * crease(d, .10)
    for s, a in ((.95, .10), (1.5, .07), (-.95, .12), (-1.45, .09)): h -= on * a * crease(d - s - .15 * warp(29 + int(s * 10)), .06)
    corner = np.hypot(X - 7.3, (Y - 1.55) * 1.2); h -= .16 * crease((corner - .9 + .2 * warp(31)), .06) * sm(.3, -.2, 7.3 - X); h -= .12 * crease(corner - 1.5 + .25 * warp(33), .06) * sm(.3, -.2, 7.3 - X)

    # neck: upright folds that bunch when it turns; belly: long pleats
    n = X * .62 + .55 * warp(35) + .05 * (Y - 6) ** 2 * .3; h += .17 * (roll(n) - .6) * sm(13.0, 14.6, X) * sm(17.6, 16.4, X) * sm(12.5, 9.5, Y)
    b = Y * 2.1 + .5 * warp(37); h += .10 * (roll(b) - .6) * sm(1.4, .5, Y) * sm(6.5, 9.0, X)
    cheek = Y * .8 + X * .5 + .9 * warp(39); h -= .07 * crease(np.sin(cheek * 1.4), .16) * sm(13.8, 11.5, X) * sm(5.2, 6.4, np.maximum(r, 5.2)) * sm(-.4, .4, warp(41, 2))

    # gills: five curtains of flesh, each hanging over the next
    for i in range(5):
        xg = 17.5 + i * 1.18 + .055 * (Y - 5.6) ** 2 * .5 + .10 * np.sin(Y * 1.3 + i) + .06 * warp(43 + i); d = X - xg; top, bot = 9.3 - i * .35, 2.1 + i * .22
        m = sm(top + .7, top - .6, Y) * sm(bot - .6, bot + .8, Y)
        flap = .30 * np.exp(np.minimum(d, 0) / .75) * (d < 0) - .75 * np.exp(-np.maximum(d, 0) / .17) * (d >= 0); h += m * flap * (1 + .12 * np.sin(Y * 5.1 + i * 2)); dark += m * np.exp(-np.maximum(d, 0) / .12) * (d > -.03); raw += m * np.exp(-((d - .10) / .10) ** 2) * .5

    # a life of fights: raked gashes, and the rings that suckers leave (each as wide as a door)
    def gash(x0, y0, ang, length, width, depth, bow=0.0):
        nonlocal h, pale
        c, s = np.cos(ang), np.sin(ang); u = (X - x0) * c + (Y - y0) * s; v = -(X - x0) * s + (Y - y0) * c - bow * (u / length) ** 2 * length + .05 * fbm(u * 1.3 + x0, u * 0 + y0, 47, 3)
        e = sm(0, .12 * length, u) * sm(length, .72 * length, u); w = width * (.5 + .5 * e); q = np.abs(v) / w
        h += e * depth * (.55 * np.exp(-((q - 1.25) / .5) ** 2) - np.exp(-(q / .75) ** 2)); pale = np.maximum(pale, e * np.exp(-(q / 1.05) ** 4) * (.75 + .25 * noise(u * 6, v * 9, 48)))
    for i in range(4): gash(11.2 + i * .42, 7.9 - i * .18, -1.02 + i * .03, 4.2 - .5 * abs(i - 1.2), .075, .11, .06)
    for i in range(3): gash(3.0 + i * .22, 6.3 - i * .34, -.30, 3.6 + .5 * i, .05, .07, -.05)
    gash(13.3, 4.4, -.35, 4.6, .11, .13, .10); gash(5.4, 9.6, .5, 5.5, .06, .08, -.08); gash(18.5, 11.3, -.15, 4.5, .08, .09, .03); gash(8.6, 5.9, 1.9, 2.4, .045, .06, .05)
    for x0, y0, R in ((2.4, 4.3, .40), (3.5, 4.95, .55), (5.0, 4.7, .33), (13.9, 8.9, .50), (15.3, 8.2, .68), (6.9, 8.4, .30), (22.7, 4.9, .52), (12.9, 10.6, .38)):
        q = np.hypot(X - x0, (Y - y0) * 1.08) / (R * (1 + .06 * noise(np.arctan2(Y - y0, X - x0) * 2 + 9, x0 + 0 * X, 49))); a = np.arctan2(Y - y0, X - x0)
        ring = np.exp(-((q - 1) / .11) ** 2) * (.55 + .45 * np.cos(a * 22) ** 2) * sm(-.35, .30, np.cos(a * 1.0 + x0 * 5) * .5 + fbm(X * 1.3, Y * 1.3, 50, 3)); h += .05 * ring - .025 * np.exp(-(q / .85) ** 6); pale = np.maximum(pale, .60 * ring)

    # the pit the eyeball sits in: hidden behind the lids
    h = h * sm(2.0, 2.5, rr) - 1.5 * sm(2.50, 2.10, rr)

    # ---- barnacles gather where the water runs quietest: brow, cheek, lip ----
    dens = np.maximum.reduce([np.exp(-(((X - a) / c) ** 2 + ((Y - b) / d) ** 2)) for a, b, c, d in ((9.2, 6.0, 2.4, .8), (12.9, 5.1, 1.1, 1.0), (4.0, 1.2, 2.6, .40), (14.4, 2.7, 1.3, 1.4), (2.0, 6.6, 1.1, .8), (17.0, 11.2, 3.2, .7), (15.8, 5.6, .6, 1.7), (6.6, 4.4, .9, .9))])
    dens = dens * sm(-.45, .25, fbm(X * .9, Y * .9, 53, 3)); shells = []
    for _ in range(26000):
        x, y = rng.uniform(.6, 23.4), rng.uniform(.5, 12.8); R = .035 + .13 * rng.random() ** 2.4; q = dens[int((SH - y) / SH * H), int(x / SW * W)]
        if q < .22 + .6 * rng.random() or np.hypot(x - EYE[0], y - EYE[1]) < 2.75: continue
        if all((x - a) ** 2 + (y - b) ** 2 > ((R + c) * .80) ** 2 for a, b, c in shells): shells.append((x, y, R))
        if len(shells) >= 460: break
    crust = np.zeros_like(h)
    for x, y, R in shells: crust = np.maximum(crust, np.exp(-(np.hypot(X - x, Y - y) / (R * 1.6)) ** 2)) if R > .05 else crust
    print('barnacles', len(shells))

    # ---- split into geometry and normal map ----
    dx = SW / W; low = gaussian_filter(h, .11 / dx); fine = h - low
    GW, GH = 193, 109; gx, gy = np.meshgrid(np.linspace(0, W - 1, GW), np.linspace(H - 1, 0, GH)); grid = map_coordinates(low, [gy, gx], order=1) # rows run upward from the belly
    q = np.round((grid + 2) / 4 * 65535).astype(np.int64); d = ((np.diff(q.ravel(), prepend=0) + 32768) & 65535) - 32768; z = (((d << 1) ^ (d >> 63)) & 0xffff).astype(np.uint16)
    sh = np.round(np.array(shells) / (SW, SH, .25) * 65535).astype('<u2')
    head_ = json.dumps({'w': GW, 'h': GH, 'sx': SW, 'sy': SH, 'lo': -2, 'range': 4, 'shells': len(shells)}).encode(); head_ += b' ' * (-len(head_) % 4)
    raw_ = len(head_).to_bytes(4, 'little') + head_ + (z & 255).astype(np.uint8).tobytes() + (z >> 8).astype(np.uint8).tobytes() + sh.T.tobytes()
    open(OUT + 'beast.bin', 'wb').write(gzip.compress(raw_, 9, mtime=0)); print('beast.bin', os.path.getsize(OUT + 'beast.bin'))

    gx, gy = slopes(gaussian_filter(fine, 1.0), dx, -dx); nr, ng = pack_normal(gx, gy)
    cav = 1.0
    for s, k in ((.05, 3.2), (.16, 1.8), (.5, .9)): cav = cav * np.clip(1 - k * (gaussian_filter(h, s / dx) - h), .05, 1.12)
    cav = np.clip(cav, 0, 1) * (1 - .85 * np.clip(dark, 0, 1)); cav *= .45 + .55 * sm(2.3, 3.0, rr)
    save('beast_n.webp', shrink(np.stack([nr, ng, cav], -1), 1024, 576), 72)

    # ---- colour ----
    mot = fbm(X * .55, Y * .6, 61, 5); spot = fbm(X * 2.4, Y * 2.4, 67, 4); C = lambda *c: np.array(c, float)
    mix = lambda a, b, k: a + (b - a) * np.clip(k, 0, 1)[..., None]
    col = mix(C(.115, .108, .098)[None, None], C(.27, .25, .215)[None, None], sm(-.35, .55, mot + .35 * spot) * .9)
    col = mix(col, C(.042, .045, .052), sm(-.05, .45, fbm(X * .7 + 9, Y * .9, 71, 5)) * .85)                    # dark marbling
    col = mix(col, C(.24, .165, .135), sm(.05, .6, fbm(X * .45 + 3, Y * .5, 75, 4)) * .55)                       # ruddy where the skin is thin
    col = mix(col, C(.36, .335, .29), sm(.30, .55, fbm(X * 4.6, Y * 4.6, 73, 3)) * .5 * sm(.1, -.4, mot))        # freckles
    col = mix(col, C(.33, .30, .26), sm(2.8, .8, Y) * .55)                                                      # paler below
    col = mix(col, C(.100, .118, .060), sm(-.1, .5, fbm(X * .9, Y * 1.3, 79, 4)) * sm(4.0, 9.5, Y) * .85)        # algae on the back
    col = mix(col, C(.06, .052, .050), sm(3.5, 2.5, rr) * .75); col = mix(col, C(.30, .17, .145), raw * .8)      # dark round the eye, raw in the gills
    col = mix(col, C(.60, .53, .47), pale * .80); col = mix(col, C(.50, .47, .40), crust * .55)
    col *= (.55 + .45 * cav[..., None]); save('beast.webp', shrink(col, 1024, 576) ** (1 / 2.2), 70)


# ---------------- the iris: angle across, pupil (0) to rim (1) down. R relief of the threads, G how deep the gaps between them, B pigment ----------------
def iris(w=4096, h=512):
    P = np.random.default_rng(5); R = (np.arange(h) + .5) / h; H_ = np.zeros((h, w)); T = np.full((h, w), .5); ring = lambda d: (d + .5) % 1 - .5
    gaps = [(P.random(), r, P.uniform(.003, .012) * (1.25 - .6 * r), P.uniform(.06, .17)) for r in np.r_[P.beta(2.2, 3.2, 48) * .7 + .10, P.uniform(.72, .9, 34)]]
    def strand(t0, wander, width, top, r0, r1, tone):
        """One thread from the pupil outward: it drifts, bows round the gaps, and lies over or under its neighbours."""
        k = P.normal(0, 1, 7); t = t0 + wander * np.interp(R, np.linspace(0, 1, 7), np.cumsum(k) - k[0])
        for a, r, s, l in gaps:
            e = np.exp(-((R - r) / l) ** 2); d = ring(t - a); t = t + np.where(np.abs(d) < 3 * s, np.sign(d + 1e-9) * s * e * np.exp(-(d / (1.3 * s)) ** 2), 0)
        wid = width * (.55 + .75 * R) * (.8 + .4 * np.interp(R, np.linspace(0, 1, 9), P.random(9))); lift = top * (.55 + .45 * np.interp(R, np.linspace(0, 1, 8), P.random(8))) * sm(r0, r0 + .05, R) * sm(r1, r1 - .10, R)
        m = int(np.ceil(wid.max() * w * 1.1)) + 1; o = np.arange(-m, m + 1); c = np.round(t * w).astype(int); x = (c[:, None] + o) % w; d = np.abs((c[:, None] + o) / w - t[:, None]) / wid[:, None]; y = np.arange(h)[:, None]
        v = lift[:, None] * np.sqrt(np.clip(1 - d * d, 0, 1)); on = v > H_[y, x]; H_[y, x] = np.where(on, v, H_[y, x]); T[y, x] = np.where(on, tone, T[y, x])
    for i in range(1500): strand(P.random(), .004, P.uniform(.0010, .0022), P.uniform(.22, .50), -.1, 1.2, P.random())          # the deep layer
    for i in range(620): strand(P.random(), .007, P.uniform(.0014, .0030), P.uniform(.55, .85), -.1, P.uniform(.4, 1.3), P.random())   # the upper one, that ends in a ragged wreath
    for i in range(170): strand(P.random(), .010, P.uniform(.0020, .0042), P.uniform(.80, 1.0), -.1, P.uniform(.28, .46), P.random())
    A, Y = np.meshgrid((np.arange(w) + .5) / w, R); g = np.zeros_like(A)
    for a, r, s, l in gaps: g = np.maximum(g, np.exp(-((ring(A - a) / (s * .9)) ** 2 + ((Y - r) / (l * .8)) ** 2) ** 1.6))
    low = gaussian_filter(H_, (1, 2.2), mode=('nearest', 'wrap')); relief = low * (1 - .55 * g)
    for q, a in ((.66, .16), (.78, .20), (.88, .14)): relief -= a * np.exp(-((Y - q - .025 * noise(A * 14, Y * 0 + q * 9, 113, 14)) / .010) ** 2) * sm(-.5, .3, noise(A * 9, Y * 0 + q, 119, 9))  # furrows that fold as it closes
    pig = np.clip(.5 + .42 * fbm(A * 7, Y * 2.2, 115, 4, 7) + .35 * (T - .5) + .25 * noise(A * 60, Y * 9, 117, 60), 0, 1)
    save('iris.webp', shrink(np.stack([relief, g * (1 - .6 * low), pig], -1), 1536, 256), 60)


if __name__ == '__main__':
    import sys
    for f in sys.argv[1:] or ('hide', 'head', 'iris'): globals()[f]()
