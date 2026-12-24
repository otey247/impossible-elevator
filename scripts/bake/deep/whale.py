"""A humpback whale, 17 m, nose at +x: lofted body, knobbled flippers, serrated flukes, and its skin.
   PYTHONPATH=/tmp/bpyenv python3 scripts/bake/deep/whale.py  ->  scratch/whale.pkl, src/assets/deep/whale.webp, whale_n.webp
Skin atlas 1024x640: body half (left and right share it, back at the top edge, belly below) in the upper 384 rows,
then flipper top | flipper underside, fluke top | fluke underside, 512x128 each. Mesh masks: R fin weight, G side, B fluke."""
import os, sys, pickle, numpy as np
sys.path.insert(0, os.path.dirname(__file__))
from geo import *
from scipy.ndimage import gaussian_filter
from PIL import Image

L = 17.0
S_ = [0, .006, .016, .035, .07, .12, .18, .25, .32, .40, .48, .56, .64, .72, .80, .86, .905]
HW = [.004, .020, .031, .043, .058, .073, .088, .099, .105, .103, .093, .077, .057, .038, .022, .014, .012]
HT = [.003, .007, .010, .014, .021, .030, .044, .062, .077, .083, .080, .071, .058, .045, .032, .021, .007]
HB = [.005, .018, .029, .041, .057, .076, .092, .100, .100, .091, .077, .061, .047, .035, .026, .017, .006]
from scipy.interpolate import PchipInterpolator
hw, ht, hb = (PchipInterpolator(S_, a) for a in (HW, HT, HB))
yc = PchipInterpolator([0, .05, .15, .3, .6, .8, .905], [-.004, -.001, .002, 0, 0, .006, .010])
mouth = lambda s: 1.62 + 0.34 * smoothstep(0.10, 0.215, s) - 0.10 * smoothstep(0.05, 0.0, s) # angle from the back where the lips meet


def body(s, a):
    """Point on the skin at length fraction s, angle a from the spine (0) to the belly (pi), right side."""
    s, a = np.broadcast_arrays(s, a); c, sn = np.cos(a), np.sin(a); up = c > 0
    head = smoothstep(0.24, 0.05, s)
    n = 2.25
    z = np.sign(sn) * np.abs(sn) ** (2 / n) * hw(s)
    # the upper jaw is a narrow flat plank set into the broad lower lip
    z = z * np.where(up, 1 - head * 0.20 * np.abs(c) ** 0.8, 1 + head * 0.03)
    y = np.where(up, np.abs(c) ** (2 / n) * ht(s), -np.abs(c) ** (2 / n) * hb(s)) + yc(s)
    keel = smoothstep(0.66, 0.84, s) # tail stock: deep and narrow with a ridge
    z = z * (1 - 0.25 * keel * np.abs(c))
    y = y + smoothstep(0.585, 0.655, s) * smoothstep(0.705, 0.668, s) * 0.026 * np.exp(-(a / 0.16) ** 2) # dorsal hump
    y = y + 0.004 * keel * np.exp(-(a / 0.15) ** 2) * (0.5 + 0.5 * np.cos(s * 230)) # knuckles
    chin = np.exp(-((s - 0.022) / 0.016) ** 2) * smoothstep(2.2, 3.0, a); y = y - 0.008 * chin
    return np.stack([(0.5 - s) * L, y * L, z * L], -1)


rng = np.random.default_rng(4)
KNOBS = [(s, 0.0, .0052) for s in np.linspace(.03, .145, 6)] + [(s, .62 + .5 * (.17 - s) + rng.uniform(-.05, .05), rng.uniform(.0042, .0062)) for s in np.linspace(.018, .165, 9)] + \
        [(s, 1.18 + rng.uniform(-.06, .06), rng.uniform(.0035, .005)) for s in np.linspace(.03, .15, 8)] + [(s, 1.98 + rng.uniform(-.1, .1), rng.uniform(.0045, .0065)) for s in np.linspace(.014, .125, 9)]


def lumps(P):
    """Tubercles: height and mask at skin points."""
    h = np.zeros(P.shape[:-1]); m = np.zeros(P.shape[:-1])
    for s, a, r in KNOBS:
        d = np.linalg.norm(P - body(np.array(s), np.array(a)), axis=-1) / (r * L); k = np.clip(1 - d * d, 0, 1) ** 1.3; h = np.maximum(h, k * r * L * 0.62); m = np.maximum(m, k)
    return h, m


# ---- mesh ----
def build_body():
    s = np.concatenate([np.linspace(0, .2, 34)[:-1], np.linspace(.2, .905, 46)]); s = s ** 1.0; nr = 21
    a = np.linspace(0, np.pi, nr); parts = []
    G, A = np.meshgrid(s, a, indexing='ij'); P = body(G, A)
    n = unit(np.cross(np.gradient(P, axis=1), np.gradient(P, axis=0))); h, _ = lumps(P); P = P + n * h[..., None] * np.where(np.sin(A) > 0.02, 1, 1)[..., None]
    for side in (1, -1):
        V = P.reshape(-1, 3) * [1, 1, side]; i, j = np.meshgrid(np.arange(len(s) - 1), np.arange(nr - 1), indexing='ij'); q = (i * nr + j).ravel()
        F = np.concatenate([np.stack([q, q + 1, q + nr], 1), np.stack([q + 1, q + nr + 1, q + nr], 1)])
        if side < 0: F = F[:, ::-1]
        uv = np.stack([G / .905, 1 - 0.6 * (A / np.pi) * 0.9975 - 0.0006], -1).reshape(-1, 2)
        parts.append((V, F, np.zeros((len(V), 3)), uv))
    return parts


def foil(span_pts, chords, thick, uvs, nc=7):
    """A fin from (centre line, chord vector) sections: leading edge first. uvs maps (t, c, top) to the atlas."""
    n = len(span_pts); c = (1 - np.cos(np.linspace(0, np.pi, nc))) / 2; prof = 0.5 * thick[:, None] * (np.sin(np.pi * c ** 0.62) * 0.9 + 0.02)[None]
    Vs, Fs, Us, o = [], [], [], 0
    N = unit(np.cross(chords, np.gradient(span_pts, axis=0)))
    for top in (1, -1):
        P = span_pts[:, None] + chords[:, None] * c[None, :, None] + N[:, None] * (prof * top)[..., None]
        i, j = np.meshgrid(np.arange(n - 1), np.arange(nc - 1), indexing='ij'); q = (i * nc + j).ravel()
        F = np.concatenate([np.stack([q, q + nc, q + 1], 1), np.stack([q + 1, q + nc, q + nc + 1], 1)])
        T, C = np.meshgrid(np.linspace(0, 1, n), c, indexing='ij')
        Vs.append(P.reshape(-1, 3)); Fs.append((F if top > 0 else F[:, ::-1]) + o); Us.append(uvs(T, C, top).reshape(-1, 2)); o += n * nc
    return np.concatenate(Vs), np.concatenate(Fs), np.concatenate(Us)


def strip(x0, row): # atlas rectangles, half a texel in
    return lambda T, C, top: np.stack([(x0 + (0 if top > 0 else 512) + 2 + T * 508) / 1024, 1 - (384 + row * 128 + 3 + C * 122) / 640], -1)


def flipper(side):
    t = np.linspace(0, 1, 26); ln = 0.285 * L
    knob = 0.055 * np.clip(np.cos(t * 9.5 * TAU / 1.0 + 0.6), 0, 1) ** 1.5 * smoothstep(0.02, 0.15, t) * smoothstep(1.02, 0.9, t)
    lead = 0.10 * np.sin(t * np.pi * 0.9) + knob; width = 0.98 * (1 - 0.38 * t ** 1.4) * np.sqrt(np.clip(1 - ((t - 0.0) / 1.0) ** 7, 0.02, 1)) * (0.72 + 0.28 * smoothstep(0, 0.2, t))
    root = body(np.array(0.31), np.array(1.95)); root[2] -= 0.35
    out = unit(np.array([-0.42, -0.46, 0.78])); fwd = unit(np.array([1.0, -0.12, 0.45]) - out * np.dot([1.0, -0.12, 0.45], out)); sweep = -0.75 * t ** 2.2
    P = root + out * (t * ln)[:, None] + fwd * (lead + sweep + 0.45 * width)[:, None] + np.array([0, 1, 0]) * (0.28 * np.sin(t * np.pi) - 0.25 * t * t)[:, None]
    V, F, U = foil(P, -fwd[None] * width[:, None], 0.20 * width * (1 - 0.4 * t), strip(0, 0))
    w = np.repeat(np.tile(t[:, None], (1, 7)).ravel()[None], 2, 0).ravel()
    C = np.stack([w, np.full(len(V), float(side > 0)), np.zeros(len(V))], 1)
    return V * [1, 1, side], (F if side > 0 else F[:, ::-1]), C, U


def fluke(side):
    t = np.linspace(0, 1, 22); half = 0.158 * L
    le = -0.95 * t ** 1.25 - 0.55 * t ** 5; te = -1.15 + 0.32 * np.exp(-(t / 0.09) ** 2) - 0.10 * np.sin(t * np.pi) - 0.62 * t ** 1.6 + 0.035 * np.sin(t * 46) * smoothstep(0.05, 0.3, t)
    te = np.minimum(te, le - 0.05); x0 = body(np.array(.905), np.array(0.0))[0] + 0.62; y0 = yc(.905) * L
    P = np.stack([x0 + le, y0 + 0.10 * np.sin(t * 2.4) - 0.14 * t * t, t * half], 1); ch = np.stack([te - le, np.zeros_like(t), np.zeros_like(t)], 1)
    V, F, U = foil(P, ch, 0.34 * (1 - t) ** 0.9 + 0.03, strip(0, 1))
    C = np.stack([np.zeros(len(V)), np.full(len(V), float(side > 0)), np.repeat(np.tile(t[:, None], (1, 7)).ravel()[None], 2, 0).ravel()], 1)
    return V * [1, 1, side], (F if side > 0 else F[:, ::-1]), C, U


def stitch(parts):
    V, F, C, U, N, o = [], [], [], [], [], 0
    for v, f, c, u in parts:
        n = normals(v, f); V.append(v); F.append(f + o); C.append(c); U.append(u); N.append(n); o += len(v)
    V, F, C, U, N = map(np.concatenate, (V, F, C, U, N))
    # one normal wherever halves meet
    key = np.round(V * 400).astype(np.int64); _, inv = np.unique(key, axis=0, return_inverse=True); inv = inv.ravel(); acc = np.zeros((inv.max() + 1, 3)); np.add.at(acc, inv, N)
    return V, F[:, ::-1], C, U, -unit(acc[inv])


body_parts = build_body()
V, F, C, U, N = stitch(body_parts + [flipper(1), flipper(-1), fluke(1), fluke(-1)])
print('verts', len(V), 'tris', len(F), 'signed volume', np.einsum('ij,ij->i', V[F[:, 0]], np.cross(V[F[:, 1]], V[F[:, 2]])).sum() / 6)
os.makedirs('scratch', exist_ok=True)
pickle.dump({'whale': ((V, F, C), np.ones(len(V)), U, N)}, open('scratch/whale.pkl', 'wb'))
if 'mesh' in sys.argv: sys.exit()

# ---- skin ----
SS = 2; W, H = 1024 * SS, 384 * SS
s = (np.arange(W) + .5) / W * .905; a = (np.arange(H) + .5) / H * np.pi
G, A = np.meshgrid(s, a); P = body(G, A)
du = np.linalg.norm(np.gradient(P, axis=1), axis=-1); dv = np.linalg.norm(np.gradient(P, axis=0), axis=-1) + 1e-6
n1, n2, n3 = fbm3(P * 0.55, 4, 1), fbm3(P * 2.2, 4, 7), fbm3(P * 9, 3, 13)
h = np.zeros((H, W))
dark = np.array([.020, .027, .034]); slate = np.array([.075, .092, .108]); white = np.array([.62, .63, .60]); pink = np.array([.30, .20, .18])
col = dark + (slate - dark) * smoothstep(-.35, .55, n2 * .7 + n1 * .5 + .10 * n3)[..., None]
# white belly and throat with a torn edge, freckled with dark
bell = smoothstep(.05, .34, (A - 2.02) * .9 + n1 * .85 + n2 * .35 - .55 * smoothstep(.42, .75, G)) * smoothstep(.80, .60, G)
col = col + (white - col) * (bell * (.72 + .28 * smoothstep(-.35, .1, n2)))[..., None]
# throat pleats from chin to navel
lip = mouth(G); q = (A - lip - .10) / (np.pi - lip - .10); inside = smoothstep(0, .05, q) * smoothstep(.012, .04, G) * smoothstep(.60, .46, G + .10 * (1 - q) + .02 * n2)
ph = q * 13.5 + .16 * n1 + .05 * np.sin(G * 60); ridge = np.abs(np.sin(ph * np.pi)); val = (1 - ridge ** .42) * inside
h += (ridge ** .55 - .75) * .050 * inside; col = col * (1 - .80 * val[..., None]) + pink * (.20 * val[..., None]); 
# lips, eye, blowholes
dl = (A - lip) * dv / (np.pi / H) ; seam = np.exp(-(dl / .028) ** 2) * smoothstep(.222, .212, G); h -= seam * .07; col *= 1 - .85 * seam[..., None]
h += .03 * np.exp(-((dl - .11) / .07) ** 2) * smoothstep(.22, .17, G)
E = body(np.array(.226), np.array(1.80)); de = np.linalg.norm((P - E) * [1, 1.35, 1], axis=-1)
h += .040 * np.exp(-((de - .15) / .05) ** 2) - .05 * np.exp(-((de - .095) / .022) ** 2) + .03 * np.clip(1 - (de / .075) ** 2, 0, 1); lid = np.exp(-((de - .15) / .06) ** 2)
col = col * (1 - .5 * lid[..., None]) + slate * 1.4 * (.5 * lid[..., None]); ball = smoothstep(.082, .070, de)[..., None]; col = col * (1 - ball) + np.array([.012, .010, .008]) * ball
iris = (np.exp(-((de - .052) / .012) ** 2) * .8)[..., None]; col = col * (1 - iris) + np.array([.10, .06, .03]) * iris
B = body(np.array(.170), np.array(.0)); db = P - B; slit = np.exp(-((np.abs(db[..., 2]) - .10 - .10 * np.abs(db[..., 0])) / .022) ** 2) * smoothstep(.34, .22, np.abs(db[..., 0])) * (A < 1); h += .05 * np.exp(-(np.linalg.norm(db, axis=-1) / .42) ** 4) * (A < 1) - .06 * slit; col *= 1 - .8 * slit[..., None]
kh, km = lumps(P); h += km * .012; col = col * (1 - .30 * km[..., None]) + slate * 1.5 * (.30 * km[..., None])


def scars(col, h, P, n, seed, scale=1.0):
    """Long pale scratches and old barnacle rings."""
    r = np.random.default_rng(seed); flat = P.reshape(-1, 3)
    for _ in range(n):
        c = flat[r.integers(len(flat))]; d = unit(r.standard_normal(3) * [1.4, 1, .4]); ln = r.uniform(.25, 1.3) * scale; k = P - c; t = k @ d; off = np.linalg.norm(k - t[..., None] * d, axis=-1) + .02 * np.sin(t * 9 + r.uniform(0, 6))
        m = np.exp(-(off / r.uniform(.007, .014)) ** 2) * smoothstep(ln, ln * .7, np.abs(t)) * r.uniform(.25, .7); col += (white * .75 - col) * m[..., None]; h -= m * .004
    for _ in range(n):
        c = flat[r.integers(len(flat))]; rd = r.uniform(.02, .055); d = np.linalg.norm(P - c, axis=-1); m = np.exp(-((d - rd) / .010) ** 2) * r.uniform(.1, .4); col += (white * .8 - col) * m[..., None]
    return col, h


def barnacles(col, h, P, centres, seed):
    """Volcano cones packed in clusters: [point, radius of the cluster, how many]."""
    r = np.random.default_rng(seed)
    for c, spread, n in centres:
        near = np.linalg.norm(P - c, axis=-1) < spread * 1.7; pts = P[near]
        if not len(pts): continue
        hh, cc = h[near], col[near]
        for _ in range(n):
            o = pts[r.integers(len(pts))]
            if np.linalg.norm(o - c) > spread * (r.random() ** .5) * 1.5: continue
            rd = r.uniform(.022, .055); d = np.linalg.norm(pts - o, axis=-1) / rd; cone = np.clip(1 - d, 0, 1); pit = smoothstep(.38, .25, d); k = smoothstep(0, .25, cone)
            hh = np.maximum(hh, hh * (1 - k) + (cone ** .8 * .8 - pit * .5) * rd * k); tone = np.array([.56, .53, .46]) * r.uniform(.7, 1.05) * (.7 + .3 * np.cos(9 * np.arctan2((pts - o)[:, 1], (pts - o)[:, 0] + 1e-6)))[:, None]
            cc = cc * (1 - k[:, None]) + (tone * (1 - .85 * pit[:, None])) * k[:, None]
        h[near] = hh; col[near] = cc
    return col, h


col, h = scars(col, h, P, 90, 3)
b = lambda s, a: body(np.array(s), np.array(a))
col, h = barnacles(col, h, P, [(b(.018, 2.7), .42, 150), (b(.05, 2.1), .26, 50), (b(.10, 2.25), .3, 40), (b(.16, .1), .28, 40), (b(.03, .3), .25, 40), (b(.36, 2.9), .35, 40), (b(.27, 2.0), .24, 30)], 6)
h += n3 * .0025


def shaded(col, h, du, dv, soft=6):
    gx = np.gradient(h, axis=1) / du; gy = np.gradient(h, axis=0) / dv
    n = unit(np.stack([-gx, gy, np.ones_like(h)], -1)); cav = np.clip((gaussian_filter(h, soft) - h) / .03, 0, 1)
    return np.clip(col, 0, 1), np.concatenate([n[..., :2] * .5 + .5, (1 - .75 * cav)[..., None]], -1)


atlas = np.zeros((640 * SS, W, 3)); atlas_n = np.zeros_like(atlas)
atlas[:H], atlas_n[:H] = shaded(col, h, du, dv)
# fins: t runs out along the fin, c from leading to trailing edge
w, hh = 512 * SS, 128 * SS
T, K = np.meshgrid((np.arange(w) + .5) / w, (np.arange(hh) + .5) / hh)
for row, ln, ch, sd in ((0, .285 * L, .9, 20), (1, .158 * L, 1.0, 40)):
    for under in (0, 1):
        Q = np.stack([T * ln, K * ch, np.full_like(T, under * 7.0 + sd)], -1); a1, a2, a3 = fbm3(Q * .8, 4, sd), fbm3(Q * 3, 4, sd + 5), fbm3(Q * 11, 3, sd + 9)
        c = dark + (slate - dark) * smoothstep(-.4, .5, a2)[..., None]
        wh = smoothstep(-.05, .25, a1 * 1.0 + .35 * a2 + (.45 if under else (-.12 if row == 0 else -.75)) - (.9 * smoothstep(.80, 1.0, K) + .7 * smoothstep(.15, 0, K) * (row == 1) if under else 0)); c = c + (white - c) * wh[..., None]
        z = a3 * .002 + .006 * np.sin(K * 16 + a1 * 3) * smoothstep(.3, .9, K); c = c * (1 - .5 * smoothstep(.93, 1, K))[..., None]
        c, z = scars(c, z, Q, 14, sd + under, .8)
        spots = [(np.array([t * ln, .07 * ch, under * 7.0 + sd]), .10, 22) for t in np.linspace(.12, .95, 9 if row == 0 else 4)] + ([(np.array([ln * .96, .4 * ch, under * 7.0 + sd]), .2, 40)] if row else [])
        c, z = barnacles(c, z, Q, spots, sd + 3 + under)
        y0 = H + row * hh; atlas[y0:y0 + hh, under * w:(under + 1) * w], atlas_n[y0:y0 + hh, under * w:(under + 1) * w] = shaded(c, z, np.full_like(T, ln / w), np.full_like(T, ch / hh))
srgb = np.where(atlas < .0031308, atlas * 12.92, 1.055 * np.maximum(atlas, 1e-9) ** (1 / 2.4) - .055)
for img, name, ql in ((srgb, 'whale', 72), (atlas_n, 'whale_n', 74)):
    Image.fromarray((np.clip(img, 0, 1) * 255 + .5).astype(np.uint8)).resize((1024, 640), Image.LANCZOS).save(f'src/assets/deep/{name}.webp', quality=ql, method=6)
