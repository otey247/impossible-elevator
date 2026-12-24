"""Sand and stone for The Deep. Each tile holds its normal in RG and a shade map in B; colour is given in the shader.
   PYTHONPATH=/tmp/bpyenv python3 scripts/bake/deep/ground.py  ->  src/assets/deep/sand.webp, stone.webp"""
import numpy as np
from scipy.ndimage import gaussian_filter
from scipy.spatial import cKDTree
from PIL import Image

rng = np.random.default_rng(3)
N = 1024
TAU = 2 * np.pi
t = np.arange(N) / N
X, Y = np.meshgrid(t, t)
fx = np.fft.fftfreq(N, 1 / N); KX, KY = np.meshgrid(fx, fx); K = np.hypot(KX, KY)


def smooth(a, b, x): q = np.clip((x - a) / (b - a), 0, 1); return q * q * (3 - 2 * q)
def spectrum(filt, complex_=False):
    f = np.fft.fft2(rng.standard_normal((N, N))) * filt
    r = np.fft.ifft2(f); return r if complex_ else r.real / r.real.std()
def cloud(lo, hi, p=1.6): return spectrum(np.where((K >= lo) & (K <= hi), 1 / np.maximum(K, 1) ** p, 0))
def blur(a, s): return gaussian_filter(a, s, mode='wrap')


def save(h, shade, metres, depth, name, q, size):
    k = N / metres * depth
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5 * k; gy = (np.roll(h, 1, 0) - np.roll(h, -1, 0)) * 0.5 * k # image up is +v
    l = np.sqrt(1 + gx * gx + gy * gy)
    img = np.stack([0.5 - gx / l * 0.5, 0.5 - gy / l * 0.5, np.clip(shade, 0, 1)], -1)
    Image.fromarray((np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8)).resize((size, size), Image.LANCZOS).save(f'src/assets/deep/{name}.webp', quality=q, method=6)
    print(name, 'slope rms', np.sqrt((gx ** 2 + gy ** 2).mean()).round(3))


def splats(n, r0, r1, shape):
    """Scatter n small round features (periodic); shape(d) is the profile, d = distance / radius."""
    out = np.zeros((N, N)); hue = np.zeros((N, N))
    for _ in range(n):
        r = rng.uniform(r0, r1); cx, cy = rng.uniform(0, N, 2); m = int(r * 1.6) + 2; ang = rng.uniform(0, TAU); el = rng.uniform(0.55, 1)
        yy, xx = np.mgrid[-m:m + 1, -m:m + 1]; u = xx * np.cos(ang) + yy * np.sin(ang); v = (-xx * np.sin(ang) + yy * np.cos(ang)) / el
        s = shape(np.hypot(u, v) / r); iy = (yy + int(cy)) % N; ix = (xx + int(cx)) % N
        big = np.abs(s) > np.abs(out[iy, ix]); out[iy, ix] = np.where(big, s, out[iy, ix]); hue[iy, ix] = np.where(big & (np.abs(s) > 0.05), rng.uniform(-1, 1), hue[iy, ix])
    return out, hue


# ---- sand, 3.6 m: current ripples that fork and die out, over grain and shell grit ----
A = np.arctan2(KY, KX); off = np.abs(np.angle(np.exp(2j * (A - 0.22)))) / 2
wave = spectrum(np.exp(-((K - 27) / 4.2) ** 2) * np.exp(-(off / 0.17) ** 2) * (KX > 0), True)
amp = np.abs(wave); amp /= amp.mean(); phase = np.angle(wave)
crest = np.cos(phase) * 0.62 + np.cos(2 * phase + 0.9) * 0.2 + np.cos(3 * phase + 1.6) * 0.06 # steeper on the lee side
calm = smooth(-1.1, 0.7, cloud(1, 4, 1.2))
rip = crest * np.clip(amp, 0, 1.5) * (0.25 + 0.75 * calm)
lump = cloud(3, 30, 1.7); grain = blur(rng.standard_normal((N, N)), 0.85); grain /= grain.std()
grit, tone = splats(700, 1.6, 5.5, lambda d: np.clip(1 - d ** 2.5, 0, 1))
pit, _ = splats(60, 7, 16, lambda d: np.exp(-(d * 1.1) ** 2) * -1 + 0.8 * np.exp(-((d - 1) / 0.22) ** 2))
h = rip * 0.011 + lump * 0.004 + grain * 0.0007 + grit * 0.004 + pit * 0.006
shade = 0.62 + 0.10 * np.clip(rip, -1, 1) + 0.035 * lump + 0.05 * grain * 0.6 + grit * tone * 0.3
save(h, shade, 3.6, 1.0, 'sand', 74, 768)

# ---- limestone, 2 m: worn bedding, solution pits, cracks, clusters of borer holes ----
base = cloud(2, 60, 1.5); fine = cloud(20, 300, 1.0); band = cloud(1, 5, 1.0)
pts = rng.uniform(0, 1, (46, 2)); P = np.concatenate([pts + [i, j] for i in (-1, 0, 1) for j in (-1, 0, 1)])
warp = np.stack([X + cloud(2, 40, 1.4) * 0.03, Y + cloud(2, 40, 1.4) * 0.03], -1).reshape(-1, 2)
d, _ = cKDTree(P).query(warp, k=2); crack = (d[:, 1] - d[:, 0]).reshape(N, N)
where = smooth(0.55, 1.3, cloud(2, 7, 1.0)); cracks = np.exp(-(crack / 0.003) ** 2) * where
pits = smooth(0.75, 2.1, cloud(18, 46, 0.6)) * smooth(-0.7, 0.5, cloud(2, 8, 1.0))
def bore(d): return -smooth(1.0, 0.75, d)
holes, _ = splats(420, 3.2, 8.5, bore); holes *= smooth(0.2, 0.9, cloud(2, 6, 1.0))
h = base * 0.008 + fine * 0.0008 + 0.004 * np.sin(Y * TAU * 9 + band * 2.2) - pits * 0.012 - cracks * 0.012 + holes * 0.016
cav = blur(h, 7) - h; cav /= cav.std()
shade = 0.62 - 0.10 * np.clip(cav, -2, 3) + 0.05 * base + 0.03 * fine - 0.35 * -holes - 0.3 * cracks
save(h, shade, 2.0, 1.0, 'stone', 72, 640)
