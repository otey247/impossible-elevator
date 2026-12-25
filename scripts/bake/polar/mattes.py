"""Packs the path-traced mountains and icebergs for the floor.   python3 mattes.py <scratch> <assets> [quality]

  mountains.webp  three layers stacked (near, mid, far), 360 degrees wide: moonlight, sky light, aurora light, coverage
  mountains.bin   distances of a coarse relief per layer, metres, 16 bit
  bergs.webp      moonlit colour on the left, sky-lit colour on the right, coverage; rectangles go to matte_rects.js
"""
import sys, os, numpy as np
from scipy.ndimage import distance_transform_edt, gaussian_filter
from PIL import Image
SCR, OUT = sys.argv[1:3]; Q = int(sys.argv[3]) if len(sys.argv) > 3 else 78
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../..'))
def bleed(c, a, reach=24):  # carry colour past the outline so filtering never pulls in black
    ok = a > .6; d, (iy, ix) = distance_transform_edt(~ok, return_indices=True); u = c / np.maximum(a, .02)[..., None]; u = np.where(ok[..., None], u, u[iy, ix]); return np.where((d < reach)[..., None], u, 0)
enc = lambda v: np.clip(np.sqrt(np.clip(v, 0, 1)) * 255 + .5, 0, 255).astype(np.uint8)
def save(name, a, q): Image.fromarray(a, 'RGBA').save(f'{OUT}/{name}.webp', quality=q, method=6, alpha_quality=70); print(name, a.shape, os.path.getsize(f'{OUT}/{name}.webp'))

R = np.load(f'{SCR}/mountains.npz'); rows, relief, js = [], [], []; COLS, RR = 240, 5; y = 0
for l in ('near', 'mid', 'far'):
    a = np.mean([R[f'{l}_{k}'][..., 1] for k in ('moon', 'sky', 'aur')], 0); c = np.stack([R[f'{l}_{k}'][..., 0] for k in ('moon', 'sky', 'aur')], -1); H, W = a.shape
    # the lowest pixels look across flat ice: keep the coverage solid there
    rows.append(np.dstack([enc(bleed(c, a)), np.clip(a * 255, 0, 255).astype(np.uint8)])); d = R[f'{l}_dist']; ok = d > 1; lo = d[ok].min() if ok.any() else 1; mid = np.median(d[ok])
    t = np.zeros((RR, COLS)); cw = W / COLS
    for j in range(COLS):
        cols = (np.arange(int((j - .5) * cw), int((j + 1.5) * cw)) % W); s = d[:, cols]
        for i in range(RR): y0 = int((1 - (i + .5) / (RR - 1)) * H); w = s[max(0, y0):min(H, y0 + H // (RR - 1) + 1)]; w = w[w > 1]; t[i, j] = np.median(w) if w.size else np.nan
    for j in range(COLS): # above the skyline carry the last distance straight up
        for i in range(1, RR): t[i, j] = t[i - 1, j] if np.isnan(t[i, j]) else max(t[i, j], t[i - 1, j])
    bad = np.isnan(t); ii = distance_transform_edt(np.concatenate([bad] * 3, 1), return_distances=False, return_indices=True); t = np.concatenate([t] * 3, 1)[ii[0], ii[1]]; t = gaussian_filter(t, (0, 1.2), mode='wrap')[:, COLS:2 * COLS]
    relief.append(np.round(t).astype(np.uint16)); js.append((y, H)); y += H; print(l, 'distance', lo, mid, t.min(), t.max())
A = np.concatenate(rows); save('mountains', A, Q); np.concatenate([r.ravel() for r in relief]).astype('<u2').tofile(f'{OUT}/mountains.bin')

B = np.load(f'{SCR}/bergs.npz'); ks = [k[:-5] for k in B.files if k.endswith('_moon')]; W = max(B[k + '_moon'].shape[1] for k in ks) + 4; ks.sort(key=lambda k: -B[k + '_moon'].shape[0]); x = yy = rowh = 0; place = {}
SW = 1024 # shelf packing
for k in ks:
    h, w = B[k + '_moon'].shape[:2]
    if x + w + 4 > SW: x = 0; yy += rowh; rowh = 0
    place[k] = (x + 2, yy + 2, w, h); x += w + 4; rowh = max(rowh, h + 4)
HH = int(np.ceil((yy + rowh) / 4) * 4); S = np.zeros((HH, SW * 2, 4), np.uint8)
for k, (px, py, w, h) in place.items():
    for off, n in ((0, 'moon'), (SW, 'sky')): v = B[f'{k}_{n}']; al = v[..., 3]; S[py:py + h, px + off:px + off + w, :3] = enc(bleed(v[..., :3], al, 9)); S[py:py + h, px + off:px + off + w, 3] = np.clip(al * 255, 0, 255) if off == 0 else 255
save('bergs', S, 84)
r = lambda a: '[' + ', '.join(f'{float(q):.3f}'.rstrip('0').rstrip('.') for q in a) + ']'
open(f'{ROOT}/src/floors/polar/matte_rects.js', 'w').write("/* Written by scripts/bake/polar/mattes.py: where each path-traced matte sits in its picture. */\n"
  f"export const RANGES = {{ width: {A.shape[1]}, height: {A.shape[0]}, cols: {COLS}, rows: {RR}, from: -0.25, layers: [{', '.join(f'[{a}, {b}]' for a, b in js)}] }}; // [first row, rows]\n"
  f"export const BERGS = {{ width: {SW * 2}, height: {HH}, items: [ // [left, right, bottom, top] degrees, distance, [x, y, w, h] pixels\n" + ''.join(f"  {{ deg: {r(B[k + '_rect'][:4])}, dist: {B[k + '_rect'][4]:.0f}, px: {r(place[k])} }}, // {k}\n" for k in ks) + "] };\n")
