"""Redwood bark, a 2.0 x 4.0 m tile. The furrows are the zero lines of very stretched band-limited noise, so
they run for metres, fork and rejoin; finer sets split the ridges into strips, and wandering fibres run
along everything. Simulated at 2 mm a texel."""
import sys; sys.path.insert(0, __file__.rsplit('/', 1)[0])
from forest_lib import *

W, H, TW, TH = 1024, 2048, 2.0, 4.0
X, Y = np.meshgrid((np.arange(W) + 0.5) / W * TW, (np.arange(H) + 0.5) / H * TH)


def noise(sx, sy, seed, gain=1.0):
    """Tiling gaussian noise whose features are about sx by sy metres."""
    r = np.random.default_rng(seed); fx = np.fft.fftfreq(W, TW / W)[None]; fy = np.fft.fftfreq(H, TH / H)[:, None]
    q = np.hypot(fx * sx, fy * sy); amp = np.where(q > 0, 1 / (1 + (q * 2.2) ** 2) ** (1.0 / gain + 0.35), 0) * np.exp(-0.0 * q)
    v = np.fft.ifft2(np.fft.fft2(r.normal(size=(H, W))) * amp).real; return v / v.std()


def lines(sx, sy, seed, dx=0.0, band=0.45):
    """|noise| with ridges about sx apart that stay whole for about sy; sampled with a sideways shift (metres)."""
    r = np.random.default_rng(seed); fx = np.abs(np.fft.fftfreq(W, TW / W))[None]; fy = np.fft.fftfreq(H, TH / H)[:, None]
    amp = np.exp(-((fx * 2 * sx - 1) / band) ** 2) * np.exp(-(fy * sy * 1.6) ** 2)
    v = np.fft.ifft2(np.fft.fft2(r.normal(size=(H, W))) * amp).real; v = v / v.std()
    if np.ndim(dx) == 0: return np.abs(v)
    q = X[0][None] / TW * W + dx / TW * W; i = np.floor(q).astype(int); f = q - i; row = np.arange(H)[:, None]
    return np.abs(v[row, i % W] * (1 - f) + v[row, (i + 1) % W] * f)


wx = 0.035 * noise(0.6, 1.1, 1) + 0.012 * noise(0.10, 0.30, 2) + 0.0035 * noise(0.022, 0.05, 3)
depth = np.clip(1.0 + 0.45 * noise(0.25, 0.8, 6), 0.25, 1.8)  # furrows deepen and close along their length
f1 = lines(0.105, 1.5, 21, wx); f2 = lines(0.046, 0.75, 22, wx * 1.1); f3 = lines(0.019, 0.38, 23, wx * 1.2, 0.6)
big = smooth(0.0, 0.85, f1 / depth ** 0.6) ** 0.75
mid = smooth(0.0, 0.55, f2); fine = smooth(0.0, 0.7, f3)
fib = lambda sx, sy, seed: (lambda v: v[np.arange(H)[:, None], (X[0][None] / TW * W + wx * 1.1 / TW * W).round().astype(int) % W])(noise(sx, sy, seed, 0.8))
fibre = 0.55 * fib(0.0085, 0.55, 9) + 0.55 * fib(0.004, 0.20, 10) + 0.25 * noise(0.004, 0.012, 16, 0.8)
strands = smooth(0.8, 2.0, fib(0.013, 0.7, 11))  # loose strips standing proud
flat = noise(0.07, 0.16, 12); v = 0.5 + 0.28 * noise(0.16, 1.4, 17); v2 = 0.5 + 0.28 * noise(0.05, 0.5, 18)
rim = np.clip(big, 0, 1)
h = 0.92 * rim * (0.82 + 0.30 * v) - 0.21 * (1 - mid) * (0.30 + 0.70 * rim) - 0.08 * (1 - fine) * (0.3 + 0.7 * rim) + 0.045 * fibre * (0.45 + 0.55 * rim) + 0.08 * strands * rim + 0.04 * flat * rim
h = (h - np.percentile(h, 0.2)) / (np.percentile(h, 99.8) - np.percentile(h, 0.2)); h = np.clip(h, 0, 1)
blur = lambda a, s: ndimage.gaussian_filter(a, (s * 1.3, s), mode='wrap')
ao = np.clip(1 - 2.3 * np.clip(blur(h, 7) - h, 0, 1) - 1.2 * np.clip(blur(h, 26) - h, 0, 1), 0, 1) * smooth(-0.15, 0.40, h)

mixc = lambda a, b, t: a + (b - a) * t[..., None]
c = mixc(np.broadcast_to(rgb(66, 34, 24), h.shape + (3,)), rgb(126, 80, 57), smooth(0.06, 0.55, h))
grey = smooth(0.45, 0.85, h) * smooth(-0.7, 1.0, noise(0.35, 0.9, 13) + 0.4 * flat); c = mixc(c, rgb(146, 126, 110), np.clip(grey, 0, 1) * 0.62)
red = smooth(0.2, 1.3, noise(0.05, 0.7, 14)) * smooth(0.25, 0.6, h) * (1 - 0.6 * grey); c = mixc(c, rgb(166, 90, 56), red * 0.42)
c = c * (1 + 0.26 * np.clip(fibre, -2.2, 2.4) + 0.25 * strands)[..., None] * (0.88 + 0.24 * v)[..., None] * (0.92 + 0.16 * v2)[..., None]
alga = smooth(0.8, 2.0, noise(0.12, 0.3, 15)) * smooth(0.5, 0.8, h); c = mixc(c, rgb(120, 128, 92), alga * 0.35)
c = np.clip(c * (0.16 + 0.84 * ao[..., None] ** 0.85), 0, 1)
np.savez_compressed(os.path.join(TMP, 'bark.npz'), c=c.astype(np.float16), h=h.astype(np.float16))
half = lambda a: (a[0::2] + a[1::2]) / 2
save('bark_c', half(c), q=68)
p = os.path.join(OUT, 'bark_h.webp'); Image.fromarray((half(h) * 255 + 0.5).astype(np.uint8)).save(p, quality=66, method=6); print('bark_h', os.path.getsize(p) // 1024, 'KB')
