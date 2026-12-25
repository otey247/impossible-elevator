"""Tiling surface detail, as grey planes stacked in one picture so lossy chroma never mixes them.

  snow.webp  768: slope x, slope z, hollows      (4.2 m of wind-packed snow, wind along +x)
  ice.webp  1024: distance to the nearest crack, trapped gas, clouding      (8 m of lake ice)
  wood.webp  768: slope along, slope across, tone  (4 m of eight strakes)
  python3 textures.py <scratch> <assets>
"""
import sys, os, numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates, distance_transform_edt, zoom
from PIL import Image
SCR, OUT = sys.argv[1:3]
smooth = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))

def field(n, lx, ly, seed, slope=2.0):
    """tileable noise with features about lx by ly pixels long"""
    g = np.random.default_rng(seed).normal(size=(n, n)); fy = np.fft.fftfreq(n)[:, None] * ly; fx = np.fft.fftfreq(n)[None] * lx
    k = 1 / (1 + (fx ** 2 + fy ** 2) * 6) ** (slope * .75); f = np.fft.ifft2(np.fft.fft2(g) * k).real; f -= f.mean(); return f / f.std()
def warp(f, dx, dy): n = f.shape[0]; y, x = np.mgrid[0:n, 0:n].astype(float); return map_coordinates(f, [y + dy, x + dx], order=1, mode='grid-wrap')
def slopes(h, metres): px = metres / h.shape[0]; return (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / (2 * px), (np.roll(h, -1, 0) - np.roll(h, 1, 0)) / (2 * px)
def save(name, planes, q): a = np.concatenate([np.clip(p * 255 + .5, 0, 255).astype(np.uint8) for p in planes], 0); f = f'{OUT}/{name}.webp'; Image.fromarray(a).save(f, quality=q, method=6); print(name, os.path.getsize(f)); return a

def snow(n=768, metres=4.2):
    s = n / metres
    a = field(n, 1.1 * s, .30 * s, 1); a = warp(a, -gaussian_filter(np.maximum(a, 0), 3, mode='wrap') * .10 * s, 0)     # crests lean downwind
    ridge = np.maximum(a - .15, 0) ** .85
    b = field(n, .42 * s, .10 * s, 2); b = warp(b, -np.maximum(b, 0) * .05 * s, 0); m = smooth(-.3, .9, field(n, 1.6 * s, .8 * s, 3))
    # small ripples across the wind, only where the crust is soft
    y, x = np.mgrid[0:n, 0:n] / n; ph = field(n, .7 * s, .5 * s, 4) * .9 + field(n, .2 * s, .2 * s, 5) * .25; rip = (np.sin((x * 34) * 2 * np.pi + ph * 2.4) * .5 + .5) ** 1.6
    h = .050 * ridge + .016 * np.maximum(b, 0) * m + .0045 * rip * (1 - m) * smooth(.4, -.4, a) + .004 * field(n, .05 * s, .03 * s, 6)
    # the crust breaks off in small plates on the windward side
    plate = smooth(.0, .06, a - .35 - .25 * field(n, .16 * s, .10 * s, 7)); h = h + .012 * gaussian_filter(plate, 1.2, mode='wrap')
    h = gaussian_filter(h, .8, mode='wrap'); gx, gz = slopes(h, metres); cav = h - gaussian_filter(h, .05 * s, mode='wrap')
    k = 1.1; print('snow slope p99', np.percentile(np.abs(gx), 99), np.percentile(np.abs(gz), 99))
    return save('snow', (gx / k * .5 + .5, gz / k * .5 + .5, cav * 22 + .5), 80)

def ice(n=1024, metres=8.0):
    rng = np.random.default_rng(12); M = n * 2; occ = np.zeros((M, M), bool); s = M / metres; lines = []
    def grow(x, y, a, length, bend, stop):
        k = 0; curve = rng.normal() * bend
        for i in range(int(length * s)):
            curve = curve * .992 + rng.normal() * bend * .11; a += curve + rng.normal() * .022; nx, ny = x + np.cos(a), y + np.sin(a); X, Y = int(nx) % M, int(ny) % M
            if stop and i > 8 and occ[Y, X]: break
            if rng.random() < .004: a += rng.normal() * .5
            lines.append((X, Y)); x, y = nx, ny; k += 1
            if i % 24 == 0:
                for q in lines[-60:-12]: occ[q[1], q[0]] = True
        for q in lines[-60:]: occ[q[1], q[0]] = True
        return x, y, a
    for i in range(6): grow(rng.random() * M, rng.random() * M, rng.random() * 6.28, rng.uniform(7, 15), .0016, False)
    for i in range(34):
        q = lines[rng.integers(len(lines))]; grow(q[0], q[1], rng.random() * 6.28, rng.uniform(.8, 5), .003, True)
    for i in range(90): q = lines[rng.integers(len(lines))]; grow(q[0], q[1], rng.random() * 6.28, rng.uniform(.05, .5), .008, True)
    w = M // 8; big = np.pad(occ, w, mode='wrap'); d = distance_transform_edt(~big)[w:-w, w:-w] / s; d = d.reshape(n, 2, n, 2).mean((1, 3)); d = np.maximum(d - .5 / s, 0)
    # flat pockets of gas, white and round, in drifting colonies
    gas = np.zeros((n, n)); yy, xx = np.mgrid[-40:41, -40:41]; col = [(rng.random() * n, rng.random() * n) for _ in range(9)]
    for i in range(420):
        c = col[rng.integers(9)]; far = rng.random() < .2; X = (rng.random() * n if far else c[0] + rng.normal() * 60) % n; Y = (rng.random() * n if far else c[1] + rng.normal() * 60) % n; r = 2 + 15 * rng.random() ** 3.2
        fx, fy = X - int(X), Y - int(Y); a = np.arctan2(yy, xx); rr = np.hypot(xx - fx, yy - fy) * (1 + .10 * np.sin(a * 2 + rng.random() * 6) + .02 * np.sin(a * 5 + rng.random() * 6)); disc = smooth(r + .8, r - .8, rr) * (.55 + .45 * smooth(r * .3, r, rr)) * rng.uniform(.5, 1)
        ix, iy = (np.arange(-40, 41) + int(X)) % n, (np.arange(-40, 41) + int(Y)) % n; gas[np.ix_(iy, ix)] = np.maximum(gas[np.ix_(iy, ix)], disc)
    c = field(n, 1.6 * n / metres, 1.1 * n / metres, 21, 1.6); c = warp(c, field(n, .9 * n / metres, .9 * n / metres, 22) * 22, field(n, .9 * n / metres, .9 * n / metres, 23) * 22)
    return save('ice', (np.sqrt(np.clip(d / .5, 0, 1)), gas, np.clip(c * .17 + .5, 0, 1)), 84)

def wood(n=768, metres=4.0):
    rng = np.random.default_rng(5); N = 8; y, x = np.mgrid[0:n, 0:n] / n; k = np.floor(y * N).astype(int); t = y * N - k
    grain = field(n, 420, 5, 31, 1.3); grain2 = field(n, 160, 2.4, 32, 1.2); off = rng.random(N); ln = rng.uniform(.42, .58, N)
    seam = smooth(0, .05, t) * smooth(1, .95, t); butt = np.ones_like(x)
    for i in range(N):
        for b in (off[i], (off[i] + ln[i]) % 1): dd = np.abs((x - b + .5) % 1 - .5); butt = np.where(k == i, np.minimum(butt, smooth(0, .0022, dd)), butt)
    lift = (rng.random(N) * .004)[k]; crown = -.003 * (2 * t - 1) ** 2; h = seam * butt * .011 + lift + crown + .0011 * grain + .0007 * grain2
    nail = np.zeros_like(x)
    for i in range(N):
        for b in np.arange(0, 1, .125):
            for ty in (.25, .75): nail = np.maximum(nail, smooth(.0042, .0026, np.hypot((x - b - off[i] / 9 + .5) % 1 - .5, (y - (i + ty) / N))))
    h -= nail * .003; h = gaussian_filter(h, .7, mode='wrap'); gx, gy = slopes(h, metres); tone = (rng.uniform(.38, .72, N))[k] + .085 * grain + .05 * grain2 + .06 * field(n, 200, 60, 33); tone = tone * (.25 + .75 * seam * butt) * (1 - .6 * nail)
    print('wood slope p99', np.percentile(np.abs(gx), 99), np.percentile(np.abs(gy), 99)); return save('wood', (gx / 1.2 * .5 + .5, gy / 1.2 * .5 + .5, np.clip(tone, 0, 1)), 76)

for f in (snow, ice, wood):
    if len(sys.argv) < 4 or f.__name__ in sys.argv[3:]: Image.fromarray(np.concatenate(np.split(f(), 3), 1)).save(f'{SCR}/tex_{f.__name__}.png')
