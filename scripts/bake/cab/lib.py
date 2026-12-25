"""Small helpers shared by the scripts in this folder: noise that wraps round, distance fields, and light on relief."""
import numpy as np
from scipy import ndimage as ndi

N = 1024                    # tiles are made at this size and halved at the end


def field(beta, seed, sx=1.0, sy=1.0, n=N, low=0.0):
    """Noise with a 1/f^beta spectrum that tiles. sx, sy > 1 stretch it along x or y. Mean 0, deviation 1."""
    r = np.random.default_rng(seed)
    fy, fx = np.meshgrid(np.fft.fftfreq(n) * n, np.fft.fftfreq(n) * n, indexing='ij')
    f = np.hypot(fx * sx, fy * sy)
    amp = np.where(f > low, 1.0 / np.maximum(f, 1) ** (beta / 2), 0)
    amp[0, 0] = 0
    g = np.fft.ifft2(np.fft.fft2(r.standard_normal((n, n))) * amp).real
    return (g - g.mean()) / g.std()


def unit(a, lo=2.0):
    """Noise squeezed into 0 to 1."""
    return np.clip(a / (2 * lo) + 0.5, 0, 1)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    a, b = np.asarray(a, float), np.asarray(b, float)
    if a.ndim == 1: a = a[None, None]
    if b.ndim == 1: b = b[None, None]
    return a + (b - a) * (t[..., None] if np.ndim(t) == 2 else t)


def blur(a, s):
    return ndi.gaussian_filter(a, s, mode='wrap')


def warp(a, dx, dy):
    """Sample a at positions pushed by dx, dy pixels."""
    y, x = np.mgrid[0:a.shape[0], 0:a.shape[1]].astype(float)
    return ndi.map_coordinates(a, [y + dy, x + dx], order=1, mode='wrap')


def lit(albedo, h, metre, ao=1.0, sun=0.45, gloss=0.0, light=(-0.25, 0.75, 0.62)):
    """Albedo under soft light from above. h is the relief in metres, `metre` the size of the tile."""
    px = metre / h.shape[0]
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / (2 * px)
    gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) / (2 * px)  # rows run downward
    nz = 1 / np.sqrt(1 + gx * gx + gy * gy)
    n = np.stack([-gx * nz, gy * nz, nz], -1)
    l = np.array(light) / np.linalg.norm(light)
    shade = np.clip(n @ l, 0, None) / l[2]
    occ = np.ones_like(h)
    for s in (2, 5, 12, 28):
        occ *= np.clip(1 - ao * np.clip((blur(h, s) - h) / (s * px * 1.1), 0, 1.2) * 0.62, 0.05, 1)
    out = albedo * (occ * ((1 - sun) + sun * np.clip(shade, 0, 2.4)))[..., None]
    v = np.array([0, 0, 1.0]); hv = (l + v) / np.linalg.norm(l + v)
    out = out + (gloss * np.clip(n @ hv, 0, 1) ** 60 * occ)[..., None]
    return out


def strokes(paths, n=N):
    """Distance to, half width of, and place along the nearest of many wandering lines. paths: arrays of (x, y, halfwidth) in pixels."""
    best = np.full((n, n), 1e9); wid = np.ones((n, n)); along = np.zeros((n, n)); side = np.zeros((n, n))
    for p in paths:
        run = 0.0
        for (x0, y0, w0), (x1, y1, w1) in zip(p[:-1], p[1:]):
            L = np.hypot(x1 - x0, y1 - y0) + 1e-6
            r = max(w0, w1) * 2.2 + 3
            ix = np.arange(int(min(x0, x1) - r), int(max(x0, x1) + r) + 1); iy = np.arange(int(min(y0, y1) - r), int(max(y0, y1) + r) + 1)
            X, Y = np.meshgrid(ix, iy)
            t = np.clip(((X - x0) * (x1 - x0) + (Y - y0) * (y1 - y0)) / L ** 2, 0, 1)
            d = np.hypot(X - x0 - t * (x1 - x0), Y - y0 - t * (y1 - y0)); w = w0 + (w1 - w0) * t
            s = ((X - x0) * (y1 - y0) - (Y - y0) * (x1 - x0)) / L
            jx, jy = ix % n, iy % n
            k = d / w
            old = best[np.ix_(jy, jx)]; m = k < old
            for arr, v in ((best, k), (wid, w), (along, run + t * L), (side, s / w)):
                sub = arr[np.ix_(jy, jx)]; sub[m] = v[m] if np.ndim(v) else v; arr[np.ix_(jy, jx)] = sub
            run += L
    return best, wid, along, side


def srgb(a):
    a = np.clip(a, 0, 1)
    return np.where(a <= 0.0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - 0.055)


def half(a):
    return a.reshape(a.shape[0] // 2, 2, a.shape[1] // 2, 2, -1).mean((1, 3))
