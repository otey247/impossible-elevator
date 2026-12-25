"""What shows behind lit windows across the street: sixteen small rooms, seen square on.

PYTHONPATH=<bpy> python3 scripts/bake/lobby/rooms.py
Writes src/assets/lobby/rooms.webp, 4 x 4 cells of 112 x 144 pixels, stored as the square root of the light.
"""
import os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *

CW, CH, K = 112, 144, 2
W, H, D = 2.3, 2.95, 3.2  # what one cell shows of a room, in metres
rng = np.random.default_rng(5)
u = lambda a, b: float(rng.uniform(a, b))
WARM, PALE, COOL = (1., .62, .3), (1., .8, .55), (.72, .86, 1.)


def curtains(m, open_, z1=H - .1, x=W / 2):
    for s in (-1, 1):
        n = 14; w = (x - open_) if open_ < x else .1
        for i in range(n): c = open_ + w * (i + .5) / n; box(s * c - w / n * .62, s * c + w / n * .62, .1 + .05 * math.sin(i * 1.9), .16 + .05 * math.sin(i * 1.9), .1, z1, m)


def blind(z0, m, slats=False):
    if slats:
        z = H
        while z > z0: o = box(-W / 2, W / 2, -.02, .02, -.004, .004, m); o.location = (0, .1, z); o.rotation_euler = (.6, 0, 0); z -= .055
    else: box(-W / 2, W / 2, .1, .11, z0, H, m); box(-W / 2, W / 2, .09, .12, z0 - .04, z0, m)


def pendant(x, y, z, col, watts, shade):
    box(x - .006, x + .006, y - .006, y + .006, z, H + .2, shade); lathe([(.05, .2), (.08, .16), (.24, 0), (.23, 0), (.07, .15)], x, y, z, shade)
    ball(x, y, z + .02, .06, mat('b', col, emit=30, emit_col=col)); lamp(x, y, z - .08, watts, col, .06)


def table_lamp(x, y, z, col, watts, shade_col):
    lathe([(.09, 0), (.04, .03), (.06, .14), (.03, .26), (.015, .3)], x, y, z, mat('p', (.25, .18, .12), .3))
    lathe([(.2, .28), (.13, .56)], x, y, z, mat('s', shade_col, emit=3.4, emit_col=col)); lamp(x, y, z + .42, watts, col, .08); lamp(x, y, z + .66, watts * .5, col, .05)


def person(x, y, z, m, sit=False): figure(x, y, z, m, sit, hat=False, u=u)


def frames(m, back):
    for _ in range(int(u(1, 4))): x, z, w, h = u(-.8, .8), u(1.5, 2.1), u(.12, .3), u(.14, .32); box(x - w, x + w, back - .04, back, z - h, z + h, mat('f', (.12, .07, .03), .4)); box(x - w * .8, x + w * .8, back - .05, back, z - h * .8, z + h * .8, mat('q', (u(.1, .6), u(.1, .5), u(.1, .5))))


def shelves(x0, x1, z0, z1, back):
    wood = mat('w', (.16, .08, .035), .5); z = z0
    while z < z1:
        box(x0, x1, back - .3, back, z, z + .03, wood); x = x0 + .02
        while x < x1 - .05:
            w, h = u(.025, .06), u(.18, .3)
            if u(0, 1) < .88: c = u(0, 1); box(x, x + w * .92, back - .24, back - .02, z + .03, z + .03 + h, mat('k', (u(.05, .5), u(.04, .3) * (1 - c * .4), u(.03, .25)), .7))
            x += w
        z += .37
    for x in (x0, x1): box(x - .02, x + .02, back - .3, back, z0 - .4, z1 + .05, wood)


def room(i):
    wall = [(.55, .42, .26), (.42, .30, .22), (.32, .40, .34), (.6, .5, .4), (.5, .25, .18), (.34, .36, .46), (.62, .56, .42), (.45, .36, .2)][i % 8]
    paper = mat('wall', wall, .9); floor = mat('floor', (.18, .09, .04), .4); white = mat('ceil', (.7, .66, .58), .9); back = D * (.62 if i % 3 else .95)
    hw = 2.3
    box(-hw, hw, back, back + .1, 0, H + .3, paper); box(-hw, hw, 0, back, -.1, 0, floor); box(-hw, hw, 0, back, H + .3, H + .4, white)
    for s in (-1, 1): box(s * hw - .05, s * hw + .05, 0, back, 0, H + .3, paper)
    box(-hw, hw, back - .03, back, 0, .16, white); box(-hw, hw, back - .04, back, 2.35, 2.4, mat('rail', (.2, .1, .05), .4))
    dark, brass = mat('dark', (.02, .015, .015), .8), mat('brass', (.5, .3, .1), .3, 1)
    k = i
    if k == 0: pendant(.1, 1.4, 1.95, WARM, 90, mat('sh', (.05, .2, .1), .4)); frames(0, back); curtains(mat('c', (.6, .5, .36), .9), .72); box(-.6, .7, 1.0, 1.7, .7, .75, mat('t', (.2, .1, .05), .3)); person(.75, 1.5, .55, dark, True)
    if k == 1: table_lamp(-.45, .9, .8, WARM, 40, (1, .7, .4)); box(-.9, .1, .6, 1.1, 0, .8, mat('t', (.15, .07, .03), .4)); shelves(.1, 1.5, .5, 2.4, back); curtains(mat('c', (.3, .05, .04), .9), .86)
    if k == 2: pendant(0, 1.0, 2.3, PALE, 120, brass); blind(1.75, mat('bl', (.8, .68, .45), .8, emit=.25, emit_col=(1, .7, .4)))
    if k == 3: blind(.1, mat('bl', (.85, .7, .42), .8, emit=.9, emit_col=(1, .66, .32))); o = person(.25, .4, 0, dark)
    if k == 4: pendant(-.3, 1.7, 2.0, WARM, 110, mat('sh', (.4, .1, .05), .4)); shelves(-1.6, 1.6, .3, 2.6, back)
    if k == 5: lamp(1.8, .8, 1.6, 45, COOL, .3); frames(0, back); person(-.2, 1.5, 0, dark); curtains(mat('c', (.45, .45, .5), .9), .8)
    if k == 6: table_lamp(.5, 1.2, .75, WARM, 60, (1, .55, .25)); box(.1, 1.2, .9, 1.5, 0, .75, mat('t', (.15, .07, .03), .4)); frames(0, back); curtains(mat('c', (.55, .42, .25), .9, emit=.05, emit_col=(1, .6, .3)), .45)
    if k == 7: pendant(.5, 1.2, 2.1, PALE, 100, mat('sh', (.6, .55, .45), .4)); blind(.4, mat('sl', (.55, .5, .42), .6), True)
    if k == 8:  # a stair hall
        lamp(-.6, 1.0, 2.5, 100, PALE, .1); [box(-1.4 + .2 * n, 1.6, 1.0, 1.9, .17 * n, .17 * n + .17, mat('st', (.4, .36, .3), .7)) for n in range(14)]; [box(-1.3 + .2 * n, -1.28 + .2 * n, .95, .97, .17 * n + .17, .17 * n + 1., dark) for n in range(14)]
    if k == 9: curtains(mat('c', (.75, .62, .42), .95, emit=.32, emit_col=(1, .62, .3)), .06); lamp(.3, 1, 1.5, 60, WARM)
    if k == 10: pendant(0, .9, 2.35, PALE, 90, brass); pendant(.9, 1.6, 2.35, PALE, 60, brass); [box(-1.6 + .8 * n, -1.05 + .8 * n, 1.2, 1.7, .7, .74, mat('dk', (.25, .14, .07), .4)) for n in range(4)]; person(-.5, 1.5, .5, dark, True); box(-.2, .3, 1.3, 1.6, .74, 1.1, dark)
    if k == 11: table_lamp(-.6, .5, .95, (1, .5, .2), 26, (.9, .3, .12)); box(-1.2, 0, .3, .8, 0, .95, mat('t', (.1, .05, .02), .4)); [lathe([(.0, 0), (.02, .3), (.0, .7)], .55 + .05 * math.cos(n), .35, .75, mat('g', (.06, .2, .05), .8)).__setattr__('rotation_euler', (0, u(-.8, .8), u(0, 6))) for n in range(16)]; lathe([(.12, 0), (.15, .22)], .55, .35, .55, mat('pt', (.4, .15, .07)))
    if k == 12: pendant(-.4, 1.2, 2.1, WARM, 80, mat('sh', (.7, .5, .3), .4)); blind(2.2, mat('bl', (.7, .55, .35), .8, emit=.2, emit_col=(1, .7, .4))); person(-.55, 1.4, 0, dark); person(.35, 1.5, 0, mat('d2', (.05, .03, .02))); frames(0, back)
    if k == 13: lamp(0, 1.2, 2.8, 150, COOL, .5); shelves(-1.6, -.2, .3, 2.2, back); curtains(mat('c', (.5, .55, .6), .9), .95)
    if k == 14: lamp(1.6, 1.6, .9, 26, (1, .45, .18), .3); frames(0, back); curtains(mat('c', (.35, .1, .08), .9), .6)
    if k == 15: pendant(.2, 1.3, 2.0, WARM, 100, mat('sh', (.7, .6, .4), .4)); blind(1.2, mat('sl', (.6, .55, .45), .6), True); box(-.8, .9, 1.0, 1.6, .7, .75, mat('t', (.2, .1, .05), .3)); [ball(-.5 + .3 * n, 1.2, .8, .06, brass) for n in range(4)]


sheet = np.zeros((4 * CH, 4 * CW, 3))
for i in range(16):
    s = reset(40); room(i)
    camera(0, H / 2 + .05, W, (CW * K, CH * K), ortho=False, dist=4.2)
    a = shrink(render('room'), K)[..., :3]; lum = a.mean()
    a = a * (.21 / max(lum, 1e-3)) ** .75  # rooms differ, but none is a searchlight
    a = a / (1 + a * .35)
    r, c = divmod(i, 4); sheet[r * CH:(r + 1) * CH, c * CW:(c + 1) * CW] = np.sqrt(np.clip(a, 0, 1)); print(i, lum, flush=True)
save(sheet, 'src/assets/lobby/rooms.webp', int(os.environ.get('Q', 66)))
