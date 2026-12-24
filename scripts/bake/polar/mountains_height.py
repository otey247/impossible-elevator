"""Eroded massifs for the polar fjord. Writes scratch/massif_<name>.npz (height, snow depth, metres per cell)."""
import ctypes, subprocess, sys, os, numpy as np
from scipy.ndimage import gaussian_filter, zoom
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = sys.argv[1]
so = os.path.join(OUT, 'erosion.so')
subprocess.check_call(['gcc', '-O3', '-march=native', '-ffast-math', '-shared', '-fPIC', '-o', so, os.path.join(HERE, 'erosion.c'), '-lm'])
C = ctypes.CDLL(so); F = np.ctypeslib.ndpointer(np.float32, flags='C')
C.evolve.argtypes = [F, F, F, ctypes.c_int, ctypes.c_float, ctypes.c_int, ctypes.c_float, ctypes.c_float, ctypes.c_float, ctypes.c_float]
C.settle.argtypes = [F, F, ctypes.c_int, ctypes.c_float, ctypes.c_int, ctypes.c_float]

def noise(n, cells, rng, octaves=5, gain=0.5):
    out = np.zeros((n, n), np.float32); a = 1.0; tot = 0
    for o in range(octaves):
        c = int(cells * 2 ** o) + 3
        g = rng.random((c, c)).astype(np.float32)
        out += a * zoom(g, n / (c - 3), order=3)[:n, :n]; tot += a; a *= gain
    return out / tot

def massif(name, seed, size, peak, shape, n0=512):
    """size: metres across; shape(u, v, rng noise) -> 0..1 uplift over the unit square."""
    rng = np.random.default_rng(seed)
    h = None
    for n, iters in ((n0, 260), (n0 * 2, 90), (n0 * 4, 26)):
        dx = size / n
        v, u = np.mgrid[0:n, 0:n] / (n - 1)
        rng2 = np.random.default_rng(seed + 1)
        big = noise(n, 3, rng2, 5)
        up = shape(u, v, big).astype(np.float32)
        hard = np.clip(gaussian_filter(noise(n, 18, np.random.default_rng(seed + 2), 4), 1) * 3.0 - 1.2 + (noise(n, 60, np.random.default_rng(seed + 3), 5, 0.75) - 0.5) * 1.8, 0, 1).astype(np.float32)
        if h is None: h = (up * 20 + noise(n, 40, rng, 3) * 18).astype(np.float32) * (up > 0)
        else: h = (zoom(h, 2, order=1)[:n, :n] + (noise(n, 90, rng, 3) - 0.5) * dx * 1.6).astype(np.float32); h[up <= 0] = 0; h = np.maximum(h, 0).astype(np.float32)
        h = np.ascontiguousarray(h)
        rate = peak / 175.0
        C.evolve(h, np.ascontiguousarray(np.where(up > 0.02, up * rate, 0).astype(np.float32)), np.ascontiguousarray(hard), n, dx, iters, 0.011 * (size / 3000) ** -1, 0.5, 0.55, 2.1)
    dx = size / n
    rock = gaussian_filter(h, 0.7)
    # strata and small crags on steep rock
    gy, gx = np.gradient(rock, dx); sl = np.hypot(gx, gy)
    crag = noise(n, 200, np.random.default_rng(seed + 5), 3) - 0.5
    rock = rock + np.clip(sl - 0.7, 0, 1.2) * crag * dx * 3.0
    rock = np.maximum(rock, 0).astype(np.float32) * (h > 0)
    snow = (np.full_like(rock, 7.0) * np.clip(1.5 - np.clip(sl, 0, 3) * 0.45, 0.12, 1.2)).astype(np.float32)
    rock = np.ascontiguousarray(rock.astype(np.float32)); snow = np.ascontiguousarray(snow)
    C.settle(rock, snow, n, dx, 40, 0.92)
    k = peak / (rock + snow).max(); rock *= k; snow *= k
    print(name, 'scale', k, 'max', rock.max(), 'slope p50/p90', np.percentile(sl[h > 5], [50, 90]))
    np.savez(os.path.join(OUT, f'massif_{name}.npz'), rock=rock, snow=snow, dx=dx)

def ridge(u, v, n):   # a long wall: ends taper, foot meets the ice on a wandering line
    c = np.abs(v - 0.5 + (n - 0.5) * 0.35) / 0.40
    e = np.minimum(u, 1 - u) / 0.16
    m = np.clip(1.15 - c ** 1.6 * 1.15, 0, 1) * np.clip(e, 0, 1) ** 0.6
    return np.where(m > 0.05, m * (0.35 + 1.3 * n), 0)
def dome(u, v, n):    # an island massif
    r = np.maximum(np.hypot((u - 0.5) * 1.05, v - 0.5) / 0.47 + (n - 0.5) * 0.7, 0)
    m = np.clip(1.15 - r ** 1.7, 0, 1)
    return np.where(m > 0.05, m * (0.35 + 1.3 * n), 0)

if __name__ == '__main__':
    for name, seed, size, peak, shape in (('wall', 11, 3400, 760, ridge), ('isle', 23, 2600, 640, dome), ('wall2', 37, 3400, 700, ridge)):
        massif(name, seed, size, peak, shape)
