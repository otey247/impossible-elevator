"""The ground floors across the street: eight shop fronts at night, seen square on.

PYTHONPATH=<bpy> python3 scripts/bake/lobby/shops.py [only this one]
Writes src/assets/lobby/shops.webp, 2 x 4 cells of 384 x 212 pixels (8 m x 4.4 m), stored as the square root of
the light. Every shop has its own front, a window with things in it, and a room behind.
"""
import os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
import lib

CW, CH, K = 384, 212, 2
W, H = 8.0, 4.4
BOLD = '/usr/share/fonts/X11/Type1/c0632bt_.pfb'
WARM, PALE, COOL = (1., .64, .32), (1., .82, .58), (.7, .88, 1.)
only = int(sys.argv[1]) if len(sys.argv) > 1 else None


def rngs(i): r = np.random.default_rng(100 + i); return lambda a, b: float(r.uniform(a, b))


def glass_bottle(x, y, z, u, m): h = u(.18, .34); r = u(.03, .05); lathe([(0, 0), (r, 0), (r, h * .6), (r * .35, h * .75), (r * .35, h)], x, y, z, m, 10)


def front(style, sign, u, door=1.9, bulk=.55, top=3.1, fascia=(.02, .03, .025), letters=(.9, .62, .25), lit=1.5, size=.42, x0=-3.6, x1=3.6, name_font=BOLD, mull=1.8):
    """Pilasters, stall riser, mullions, a door set back, transom lights and a painted fascia with the name."""
    f = mat('front', style, .35); f2 = mat('front2', tuple(c * .55 for c in style), .5); brass = mat('br', (.6, .38, .14), .28, 1)
    stone = mat('pier', (.2, .18, .16), .8)
    for s in (-1, 1): box(s * 4.0 - .22 if s > 0 else -4.0, 4.0 if s > 0 else -4.0 + .22, -.08, .5, 0, H, stone, .02); box(*(sorted((s * 3.78, s * 3.55))), -.12, .4, 0, top + .1, f, .015)
    d0, d1 = door - .55, door + .55
    for a, b in ((x0, d0), (d1, x1)):
        if b - a < .3: continue
        box(a, b, -.02, .3, 0, bulk, f); n = max(1, round((b - a) / 1.0))
        for i in range(n): c = a + (b - a) * (i + .5) / n; w = (b - a) / n * .4; box(c - w, c + w, -.045, 0, .12, bulk - .1, f2, .012)
        box(a, b, -.08, .3, bulk, bulk + .06, brass)
        n = max(1, round((b - a) / mull))
        for i in range(n + 1): c = a + (b - a) * i / n; box(c - .035, c + .035, -.03, .06, bulk, top, brass)
    box(x0, x1, -.03, .08, 2.42, 2.5, f); box(x0, x1, -.03, .08, top - .06, top, f)
    for i in range(int((x1 - x0) / .6)): c = x0 + .6 * i; box(c - .012, c + .012, .0, .04, 2.5, top, f)
    for s in (d0, d1): box(s - .05, s + .05, -.03, .9, 0, top, f)
    # the door, set back
    box(d0, d1, .8, .86, 0, .42, f); box(d0, d1, .8, .86, 2.1, 2.2, f); [box(c - .05, c + .05, .8, .86, 0, 2.2, f) for c in (d0 + .06, d1 - .06)]; box(d0 + .12, d0 + .2, .76, .8, .95, 1.35, brass)
    box(d0, d1, -.05, .8, -.02, .06, stone)
    # fascia and cornice
    box(-3.8, 3.8, -.14, .4, top, top + .82, mat('fa', fascia, .3)); box(-3.95, 3.95, -.3, .4, top + .82, top + .98, f, .02); box(-3.85, 3.85, -.2, .4, top + .06, top + .1, brass)
    if sign: text(sign, 0, -.16, top + .47, size, mat('le', letters, .35, .3, emit=lit * .16, emit_col=letters), name_font, .015, space=1.15)
    # light spilling on the front from the street lamp and from a lamp over the sign
    for x in (-2.4, 0, 2.4): lamp(x, -.7, top + .95, 9, PALE, .05); lathe([(.02, .1), (.12, 0)], x, -.7, top + 1.0, brass, 12)
    box(-8, 8, 3.9, 4.0, 0, 5, mat('bw', (.4, .3, .2))); box(-4, 4, .3, 4, -.1, 0, mat('fl', (.2, .12, .07), .3)); box(-4, 4, .3, 4, 3.3, 3.4, mat('ce', (.6, .55, .45)))
    for s in (-1, 1): box(s * 3.9 - .06, s * 3.9 + .06, .3, 4, 0, 3.4, mat('sw', (.42, .32, .22)))
    return brass


def globe(x, y, z, col, watts, r=.13, k=9): ball(x, y, z, r, mat('gl', col, emit=k, emit_col=col)); lamp(x, y, z - r - .05, watts, col, .1); box(x - .01, x + .01, y - .01, y + .01, z + r, 3.4, mat('rod', (.05, .04, .03)))


def stool(x, y, m, seat): lathe([(.16, 0), (.03, .03), (.025, .7), (.17, .72), (.17, .8), (.0, .81)], x, y, 0, m, 16)


def diner(u):
    b = front((.35, .03, .025), 'ELEVENTH HOUR DINER', u, fascia=(.05, .008, .008), letters=(1, .8, .5), size=.4, door=2.5, bulk=.5)
    dark = mat('d', (.03, .025, .03), .9); grey = mat('g', (.09, .08, .075), .9); brown = mat('br2', (.1, .05, .025), .9); chrome = mat('ch', (.7, .7, .7), .15, 1); red = mat('rd', (.4, .02, .02), .3)
    box(-3.5, 1.4, 1.5, 2.0, 0, 1.02, chrome); box(-3.55, 1.45, 1.4, 2.05, 1.02, 1.08, mat('ct', (.6, .5, .4), .15))
    for i in range(7): stool(-3.1 + .68 * i, 1.1, chrome, red)
    figure(-3.1, 1.05, .62, dark, True, u=u); figure(-1.75, 1.05, .62, grey, True, u=u); figure(-1.05, 1.05, .62, brown, True, hat=False, u=u); figure(.95, 1.05, .62, dark, True, u=u); figure(-.3, 2.5, 0, mat('wh', (.75, .72, .65), .8), hat=True, u=u)
    box(-3.6, 1.6, 3.5, 3.8, 1.2, 1.25, chrome); box(-3.6, 1.6, 3.5, 3.8, 1.75, 1.8, chrome)
    for i in range(34): lathe([(.05, 0), (.07, .12), (.06, .12)], -3.5 + i * .15, 3.6, 1.25 if i % 2 else 1.8, mat('cup', (.7, .66, .6), .3), 10)
    lathe([(.2, 0), (.2, .5), (.14, .62), (.05, .68)], .6, 3.0, 1.0, chrome, 20)
    for x in (-3.0, -1.8, -.6, .6, 1.8): globe(x, 1.7, 2.55, PALE, 75)
    lamp(0, 3, 3.1, 160, PALE, .4)
    for i in range(3): lathe([(.13, 0), (.13, .02), (.02, .03), (.02, .12), (.14, .13), (.14, .3), (.0, .34)], -3.2 + i * .5, 1.8, 1.08, mat('pie', (.7, .45, .2), .4), 16)


def pharmacy(u):
    b = front((.04, .12, .07), 'APOTHECARY', u, fascia=(.012, .04, .025), door=-2.4, size=.5, letters=(1, .78, .36))
    wood = mat('w', (.2, .1, .045), .4)
    for z in (.9, 1.3, 1.7, 2.1, 2.5): box(-3.7, 3.7, 3.4, 3.8, z, z + .03, wood); [glass_bottle(-3.6 + .13 * i, 3.55, z + .03, u, mat('gb', [(.5, .2, .04), (.05, .25, .1), (.04, .1, .35), (.6, .55, .5), (.35, .04, .03)][int(u(0, 5))], .15, emit=.03)) for i in range(56)]
    for x, c in ((-1.0, (.9, .06, .03)), (.6, (.04, .7, .2)), (2.4, (.05, .2, .95))):  # show globes, the sign of the trade
        lathe([(.12, 0), (.05, .06), (.05, .16), (.2, .34), (.24, .5), (.18, .68), (.06, .78), (.06, .86), (.1, .92), (.0, 1.05)], x, .45, .62, mat('show', c, .1, emit=2.1, emit_col=c)); lamp(x, .3, 1.1, 14, c, .1)
    for i in range(30): x = -1.5 + 4.9 * i / 30; box(x, x + .12, .5 + u(0, .2), .7, .62, .62 + u(.12, .3), mat('bx', (u(.3, .8), u(.2, .6), u(.1, .4)), .6))
    box(-1.2, 3.4, 2.0, 2.5, 0, 1.0, wood); figure(1.2, 2.8, 0, mat('wh', (.8, .78, .72), .8), hat=False, u=u)
    for x in (-2, 0, 2): globe(x, 2.2, 2.7, PALE, 110, .16)


def bar(u):
    b = front((.03, .06, .07), 'BAR & GRILL', u, fascia=(.008, .02, .024), door=0, size=.5, letters=(1, .74, .34), bulk=.85)
    wood = mat('w', (.12, .05, .02), .3)
    cloth = mat('cu', (.03, .1, .1), .95)
    for a, c in ((-3.5, -.6), (.6, 3.5)):
        for i in range(40): x = a + (c - a) * i / 40; box(x, x + (c - a) / 40 * 1.2, .2 + .025 * math.sin(i * 1.7), .24 + .025 * math.sin(i * 1.7), .9, 1.55, cloth)
        box(a, c, .18, .2, 1.55, 1.58, b)
    box(-3.4, 3.4, 3.3, 3.8, 1.0, 1.05, wood)
    for z in (1.1, 1.5, 1.9): [glass_bottle(-3.2 + .15 * i, 3.55, z, u, mat('bt', [(.6, .22, .03), (.1, .3, .08), (.7, .4, .1), (.4, .08, .03)][int(u(0, 4))], .1, emit=.12)) for i in range(43)]; box(-3.4, 3.4, 3.4, 3.8, z - .04, z, mat('sh', (.9, .5, .2), .2, emit=.6, emit_col=(1, .6, .25)))
    for x in (-2.6, -1.5, 1.4, 2.7): figure(x, 1.9, .5, mat('d', (.02, .018, .02), .9), True, u=u)
    for x in (-2.8, -1.2, 1.2, 2.8): globe(x, 1.4, 2.3, (1, .5, .2), 34, .1, 14)


def tailor(u):
    b = front((.09, .05, .03), 'GENTLEMEN\'S OUTFITTERS', u, fascia=(.02, .014, .01), door=2.6, size=.33, letters=(1, .8, .45), bulk=.45)
    for i, x in enumerate((-3.0, -2.0, -1.0, 0, 1.0)):
        c = [(.06, .065, .09), (.16, .13, .1), (.035, .03, .03), (.2, .16, .1), (.08, .09, .07)][i]; m = mat('suit', c, .9)
        lathe([(.16, 0), (.03, .03), (.025, .75)], x, .9, .5, b, 14); t = lathe([(.02, 0), (.2, .02), (.21, .2), (.18, .45), (.23, .72), (.21, .86), (.09, .95), (.06, 1.02)], x, .9, 1.2, m, 20); t.scale = (1, .6, 1)
        for s in (-1, 1): a = lathe([(.055, 0), (.075, .6)], 0, 0, 0, m, 10); a.location = (x + s * .24, .9, 1.42); a.rotation_euler = (.0, -s * .1, 0)
        box(x - .035, x + .035, .74, .78, 1.62, 2.12, mat('tie', (u(.1, .5), .03, .04), .5)); box(x - .07, x + .07, .755, .79, 1.7, 2.13, mat('shirt', (.85, .82, .76), .8)); lamp(x, .35, 3.0, 34, PALE, .06)
        if i % 2: lathe([(.17, 0), (.175, .012), (.1, .02), (.1, .11), (0, .1)], x, .9, 2.3, m)
    box(-3.6, 1.9, .4, 1.4, .3, .5, mat('st', (.3, .16, .07), .4)); box(-3.7, 2, 1.5, 1.55, 0, 3.4, mat('scr', (.16, .035, .03), .95))
    globe(2.6, 2.0, 2.7, WARM, 60)


def grocer(u):
    b = front((.05, .14, .04), 'FRUIT  &  FLOWERS', u, fascia=(.01, .035, .012), door=-.2, size=.44, letters=(1, .85, .5), bulk=.4)
    for side in (-1, 1):
        for t in range(4):
            for n in range(5):
                x = side * (.85 + n * .56) - (0 if side > 0 else 0); y, z = .45 + t * .38, .5 + t * .28; c = [(.8, .25, .03), (.6, .04, .03), (.75, .6, .08), (.2, .45, .06), (.45, .12, .3), (.7, .4, .1)][int(u(0, 6))]
                box(x - .27, x + .27, y - .19, y + .19, z - .12, z, mat('cr', (.3, .18, .08), .8)); m = mat('fr', c, .45); [ball(x + u(-.21, .21), y + u(-.14, .14), z + u(0, .08), .052, m) for _ in range(20)]
    for x in (-3.3, -2.7, 2.7, 3.3):
        for _ in range(46): g = u(0, 1); ball(x + u(-.3, .3), .8 + u(-.2, .2), 1.9 + u(-.3, .55), u(.025, .07), mat('fl', (.1, .3, .05) if g < .5 else [(.85, .1, .2), (.9, .6, .1), (.9, .85, .8), (.6, .1, .5)][int(u(0, 4))], .7))
    for x in (-2.6, -1.2, 1.2, 2.6): globe(x, 1.4, 2.8, PALE, 95, .1, 20)
    figure(-.2, 2.6, 0, mat('ap', (.12, .2, .12), .8), u=u)


def closed(u):
    b = front((.1, .1, .1), 'FIRST TRUST', u, fascia=(.05, .05, .048), door=0, size=.5, letters=(.8, .72, .55), lit=.3, bulk=.7)
    m = mat('gr', (.03, .03, .03), .4, .6)
    for a, c in ((-3.5, -.6), (.6, 3.5)):
        n = 22
        for i in range(n): x = a + (c - a) * i / n; box(x - .012, x + .012, .1, .125, .7, 3.05, m)
        for z in (1.2, 1.9, 2.6): box(a, c, .09, .13, z, z + .03, m)
    globe(-1.8, 2.6, 2.5, WARM, 26, .12, 5); box(-3, 3, 2.4, 2.9, 0, 1.2, mat('ct', (.3, .28, .25), .3)); lathe([(.9, 0), (.95, .05)], 0, 3.7, 1.6, b)


def books(u):
    b = front((.14, .06, .025), 'BOOKS  ·  MAPS', u, fascia=(.03, .012, .006), door=2.0, size=.46, letters=(1, .8, .42), bulk=.5)
    wood = mat('w', (.18, .09, .04), .5)
    for z in np.arange(.2, 3.0, .42):
        box(-3.8, 3.8, 3.4, 3.8, z, z + .03, wood); x = -3.7
        while x < 3.7: w, h = u(.04, .09), u(.24, .36); box(x, x + w * .9, 3.45, 3.7, z + .03, z + .03 + h, mat('bk', (u(.05, .5), u(.04, .3), u(.03, .22)), .7)); x += w
    for i in range(16): x = -3.4 + i * .3; o = box(-.11, .11, -.012, .012, 0, .32, mat('bk', (u(.1, .7), u(.05, .5), u(.04, .4)), .6)); o.location = (x, .55 + .25 * (i % 2), .56 + .2 * (i % 2)); o.rotation_euler = (-.25, 0, u(-.2, .2))
    lathe([(.02, 0), (.2, .02), (.03, .06), (.03, .2)], .7, .8, .56, b); ball(.7, .8, 1.02, .27, mat('globe', (.3, .4, .32), .35))
    figure(-2.4, 2.4, 0, mat('d', (.06, .045, .04), .9), u=u); box(-1.4, .8, 2.2, 2.9, 0, .85, wood)
    for x in (-2.7, -1, .8): globe(x, 1.7, 2.6, WARM, 100, .13, 12)


def hall(u):
    b = front((.12, .1, .07), 'THE ORPHEUM', u, fascia=(.04, .006, .006), door=0, size=.56, letters=(1, .85, .5), lit=3, bulk=.3, mull=1.0)
    red = mat('cu', (.35, .02, .02), .9)
    box(-3.9, 3.9, 3.2, 3.3, 0, 3.4, red)
    for i in range(60): box(-3.8 + i * .127, -3.72 + i * .127, 3.1 + .04 * math.sin(i * 2), 3.2, 0, 3.3, red)
    for x in (-2.6, 2.6): box(x - .5, x + .5, .32, .36, .75, 2.2, mat('po', (.5, .34, .16), .6, emit=.45, emit_col=(1, .7, .4))); box(x - .36, x + .36, .3, .32, 1.15, 1.95, mat('p2', (.12, .05, .07), .6)); ball(x, .3, 1.62, .16, mat('p3', (.6, .3, .15), .6), 1, .2, 1.25)
    for i in range(5):
        for j in range(2): globe(-3 + 1.5 * i, 1 + 1.3 * j, 3.0, PALE, 50, .1, 16)
    figure(-1.0, 1.6, 0, mat('d', (.03, .03, .035), .9), u=u); figure(1.4, 2.2, 0, mat('d', (.12, .02, .02), .9), hat=False, u=u)


SHOPS = [diner, pharmacy, bar, tailor, grocer, closed, books, hall]
sheet = np.zeros((4 * CH, 2 * CW, 3))
for i, shop in enumerate(SHOPS):
    if only is not None and i != only: continue
    s = reset(48); shop(rngs(i)); ambient(.05, (.5, .6, 1.)); s.cycles.max_bounces = 4
    camera(0, H / 2, W, (CW * K, CH * K), ortho=False, dist=15)
    a = shrink(render('shop'), K)[..., :3]; print(i, shop.__name__, a.mean(), np.percentile(a, 98), flush=True)
    a = a * .62 / max(np.percentile(a, 98), 1e-3) if shop is not closed else a * .5; a = a / (1 + a * .22)
    r, c = divmod(i, 2); sheet[r * CH:(r + 1) * CH, c * CW:(c + 1) * CW] = np.sqrt(np.clip(a, 0, 1))
save(sheet, f'{SCR}/shops.webp' if only is not None else 'src/assets/lobby/shops.webp', int(os.environ.get('Q', 62)))
