"""Neon for the streets outside the lobby.

python3 scripts/bake/lobby/signs.py
Writes src/assets/lobby/signs.webp (1024 x 448): six upright signs of 128 x 448 pixels, then seven lying ones of
256 x 64, as the square root of the light they give: glass tubes drawn from a thin typeface, with the glow they
throw on the board behind them.
"""
import math, os
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import distance_transform_edt, gaussian_filter

K = 4
FONTS = '/usr/share/fonts'
find = lambda name: next(os.path.join(d, name) for d, _, f in os.walk(FONTS) if name in f)
THIN, BLACK = find('Inter-Thin.otf'), find('Inter-Black.otf')
rng = np.random.default_rng(3)
PINK, RED, AMBER, GREEN, CYAN, BLUE, WHITE = (1, .12, .42), (1, .07, .035), (1, .42, .05), (.08, 1, .28), (.1, .85, 1), (.12, .28, 1), (1, .8, .58)


class Sign:
    def __init__(s, w, h): s.w, s.h, s.light = w, h, np.zeros((h, w, 3))
    def _tubes(s, img, col, r, k):
        """Tubes of radius r (pixels) along the strokes in img: white hot inside, coloured glass round it."""
        m = np.asarray(img) > 127
        if not m.any(): return
        d = distance_transform_edt(~m) / K; col = np.array(col)
        # brightness wanders a little along the glass, and falls off behind the bends
        n = gaussian_filter(rng.normal(size=m.shape), 9 * K); n = 1 + .22 * n / n.std() * .5
        core = np.clip(1 - (d / r) ** 2, 0, 1); glow = np.exp(-d / (r * 2.2)) * .30 + np.exp(-d / (r * 9)) * .075
        a = (core[..., None] * (col * .95 + .13) + glow[..., None] * col) * n[..., None] * k
        s.light += a.reshape(s.h, K, s.w, K, 3).mean((1, 3))
    def sheet(s): im = Image.new('L', (s.w * K, s.h * K)); return im, ImageDraw.Draw(im)
    def text(s, t, x, y, size, col, r=1.1, k=1., font=None, space=0, sx=1.):
        """Single stroke letters, centred at x, y."""
        f = ImageFont.truetype(font or THIN, int(size * K)); w = sum(f.getlength(c) for c in t) + space * K * (len(t) - 1)
        lay = Image.new('L', (int(w) + 40 * K, int(size * K * 1.6))); d = ImageDraw.Draw(lay); q = 20 * K
        for c in t: d.text((q, lay.height / 2), c, 255, f, anchor='lm'); q += f.getlength(c) + space * K
        lay = lay.resize((int(lay.width * sx), lay.height)); im, _ = s.sheet(); im.paste(lay, (int(x * K - lay.width / 2), int(y * K - lay.height / 2)))
        s._tubes(im, col, r, k); return s
    def outline(s, t, x, y, size, col, r=1.1, k=1., font=None):
        """Letters drawn round their edge."""
        f = ImageFont.truetype(font or BLACK, int(size * K)); im, d = s.sheet(); d.text((x * K, y * K), t, 255, f, anchor='mm')
        m = np.asarray(im) > 127; e = distance_transform_edt(m); im = Image.fromarray(np.uint8((e > .5) & (e < 2.5)) * 255); s._tubes(im, col, r, k); return s
    def line(s, pts, col, r=1.1, k=1., close=False):
        im, d = s.sheet(); p = [(a * K, b * K) for a, b in pts]; d.line(p + p[:1] if close else p, 255, 2); s._tubes(im, col, r, k); return s
    def frame(s, inset, col, cut=6, **a): i, w, h, c = inset, s.w, s.h, cut; return s.line([(i + c, i), (w - i - c, i), (w - i, i + c), (w - i, h - i - c), (w - i - c, h - i), (i + c, h - i), (i, h - i - c), (i, i + c)], col, close=True, **a)
    def arc(s, x, y, rx, ry, a0, a1, col, **k): return s.line([(x + rx * math.cos(a0 + (a1 - a0) * i / 40), y + ry * math.sin(a0 + (a1 - a0) * i / 40)) for i in range(41)], col, **k)


def stack(s, t, col, top, step, size, outline=False, **a):
    for i, c in enumerate(t): (s.outline if outline else s.text)(c, s.w / 2, top + step * i, size, col, **a)
    return s


V, L = lambda: Sign(128, 448), lambda: Sign(256, 64)
roxy = stack(V(), 'ROXY', PINK, 92, 92, 86, True, r=1.7, k=1.1); stack(roxy, 'ROXY', WHITE, 92, 92, 66, r=1.0, k=.55); [roxy.line([(14 + 7 * i, 34 - 6 * i), (114 - 7 * i, 34 - 6 * i)], AMBER, r=1.2) for i in range(4)]; [roxy.line([(14 + 7 * i, 418 + 6 * i), (114 - 7 * i, 418 + 6 * i)], AMBER, r=1.2) for i in range(4)]
hotel = stack(V().frame(8, BLUE, r=1.2), 'HOTEL', RED, 62, 72, 68, r=1.9); hotel.text('VACANCY', 64, 408, 19, WHITE, r=.9, k=.8)
bar = stack(V(), 'BAR', CYAN, 186, 92, 88, True, r=1.7)
bar.line([(30, 34), (98, 34), (64, 80), (30, 34)], WHITE, r=1.4).line([(64, 80), (64, 124)], WHITE, r=1.4).line([(42, 126), (86, 126)], WHITE, r=1.4).line([(40, 48), (88, 48)], GREEN, r=1.2).arc(84, 30, 7, 7, 0, 6.3, RED, r=1.2).frame(6, CYAN, r=1.0, k=.6)
drugs = stack(V().frame(8, AMBER, r=1.1), 'DRUGS', GREEN, 62, 81, 72, r=2.0)
loans = stack(V(), 'LOANS', AMBER, 128, 66, 62, r=1.8); [loans.arc(x, y, 13, 13, 0, 6.3, AMBER, r=1.7) for x, y in ((40, 34), (88, 34), (64, 66))]; loans.frame(6, RED, r=1.1)
jazz = stack(V(), 'JAZZ', BLUE, 78, 84, 84, True, r=1.7); jazz.line([(20, 376), (44, 400), (30, 400), (64, 436), (98, 400), (84, 400), (108, 376)], PINK, r=1.5, close=True); [jazz.arc(64, 30, 20 + 9 * i, 14 + 7 * i, 3.4, 6.0, PINK, r=1.1) for i in range(3)]
open_ = L().text('OPEN ALL NIGHT', 128, 33, 27, RED, r=1.25, space=1.5).frame(5, RED, 8, r=.9, k=.7)
chop = L().outline('CHOP HOUSE', 128, 33, 35, AMBER, r=1.1)
bill = L().text('BILLIARDS', 140, 32, 38, GREEN, r=1.5, space=1).arc(20, 32, 12, 12, 0, 6.3, WHITE, r=1.3)
coffee = L().text('Coffee', 150, 32, 47, WHITE, r=1.6, space=1); coffee.arc(42, 34, 17, 17, 0, 3.14, AMBER, r=1.4).line([(23, 34), (61, 34)], AMBER, r=1.4).arc(62, 40, 7, 6, -1.4, 1.5, AMBER, r=1.2); [coffee.line([(34 + 9 * i + 2.5 * math.sin(k * .8), 28 - k * 1.7) for k in range(12)], WHITE, r=.8, k=.7) for i in range(3)]
rooms = L().text('ROOMS', 98, 33, 43, RED, r=1.6, space=4).text('75¢', 218, 33, 31, WHITE, r=1.2)
dance = L().outline('DANCING', 128, 33, 45, PINK, r=1.2).line([(6, 59), (250, 59)], CYAN, r=1.1).line([(6, 6), (250, 6)], CYAN, r=1.1)
hats = L().text('HATS', 64, 33, 40, CYAN, r=1.5, space=2).text('FURS', 194, 33, 40, AMBER, r=1.5, space=2)
sheet = np.concatenate([v.light for v in (roxy, hotel, bar, drugs, loans, jazz)] + [np.concatenate([h.light for h in (open_, chop, bill, coffee, rooms, dance, hats)], 0)], 1)
out = np.uint8(np.sqrt(np.clip(sheet / 1.25, 0, 1)) * 255 + .5); path = 'src/assets/lobby/signs.webp'
Image.fromarray(out).save(path, quality=int(os.environ.get('Q', 72)), method=6); print(path, out.shape, os.path.getsize(path))
