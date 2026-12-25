"""Building fronts for the city outside the lobby.

PYTHONPATH=<bpy> python3 scripts/bake/lobby/facades.py [kind ...]   (only these again, with the rest as they were)
Writes src/assets/lobby/facades.webp: grey, 6 columns (one per kind of building) by 3 rows, each cell a patch
of wall 6.4 m wide (two bays) and 7.2 m high (two floors) that repeats: lit from the street below, lit from all
round, and where the glass is.
"""
import os, sys
import bpy
import numpy as np
from mathutils import Matrix
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *

W, H, N = 6.4, 7.2, 256
rng = np.random.default_rng(31)


def bricks(scale_w=.21, scale_h=.07, c1=(.42, .42, .42), c2=(.24, .24, .24), mortar=(.5, .5, .5), bump=.5):
    def f(n, l, b):
        t = n.new('ShaderNodeTexBrick'); g = n.new('ShaderNodeTexCoord'); m = n.new('ShaderNodeMapping')
        m.inputs['Rotation'].default_value = (-math.pi / 2, 0, 0)  # the wall stands in xz
        l.new(g.outputs['Object'], m.inputs[0]); l.new(m.outputs[0], t.inputs['Vector'])
        t.inputs['Scale'].default_value = 1; t.inputs['Brick Width'].default_value = scale_w; t.inputs['Row Height'].default_value = scale_h
        t.inputs['Mortar Size'].default_value = scale_h * .12; t.inputs['Color1'].default_value = (*c1, 1); t.inputs['Color2'].default_value = (*c2, 1); t.inputs['Mortar'].default_value = (*mortar, 1)
        l.new(t.outputs['Color'], b.inputs['Base Color'])
        u = n.new('ShaderNodeBump'); u.inputs['Strength'].default_value = bump; u.inputs['Distance'].default_value = .02; u.invert = True
        l.new(t.outputs['Fac'], u.inputs['Height']); l.new(u.outputs[0], b.inputs['Normal'])
    return f


def stone(col=(.5, .5, .5), k=.35, scale=3.):
    def f(n, l, b):
        t = n.new('ShaderNodeTexNoise'); g = n.new('ShaderNodeTexCoord'); r = n.new('ShaderNodeValToRGB')
        l.new(g.outputs['Object'], t.inputs['Vector']); t.inputs['Scale'].default_value = scale; t.inputs['Detail'].default_value = 9
        lo = [c * (1 - k) for c in col]; hi = [min(1, c * (1 + k)) for c in col]
        r.color_ramp.elements[0].position = .3; r.color_ramp.elements[0].color = (*lo, 1); r.color_ramp.elements[1].position = .7; r.color_ramp.elements[1].color = (*hi, 1)
        l.new(t.outputs['Fac'], r.inputs[0]); l.new(r.outputs[0], b.inputs['Base Color'])
        u = n.new('ShaderNodeBump'); u.inputs['Strength'].default_value = .35; u.inputs['Distance'].default_value = .02; l.new(t.outputs['Fac'], u.inputs['Height']); l.new(u.outputs[0], b.inputs['Normal'])
    return f


class Wall:
    """A wall with holes in it, built from the pieces between them."""
    def __init__(s, m, ox, oz, depth=.55): s.m, s.ox, s.oz, s.d, s.holes = m, ox, oz, depth, []
    def hole(s, x0, x1, z0, z1): s.holes.append((x0, x1, z0, z1)); return s
    def build(s):
        xs = sorted({0, W, *[h[0] for h in s.holes], *[h[1] for h in s.holes]}); zs = sorted({0, H, *[h[2] for h in s.holes], *[h[3] for h in s.holes]})
        for a, b in zip(xs, xs[1:]):
            run = None
            for c, d in zip(zs, zs[1:]):
                open_ = any(h[0] <= a and b <= h[1] and h[2] <= c and d <= h[3] for h in s.holes)
                if open_:
                    if run: box(s.ox + a, s.ox + b, 0, s.d, s.oz + run[0], s.oz + run[1], s.m); run = None
                else: run = (run[0], d) if run else (c, d)
            if run: box(s.ox + a, s.ox + b, 0, s.d, s.oz + run[0], s.oz + run[1], s.m)


def sash(x0, x1, z0, z1, G, F, y=.22, bars=1, meet=.5, w=.055):
    """A sash window: frame, meeting rail, glazing bars, and the glass."""
    box(x0, x1, y + .05, y + .06, z0, z1, G)
    for a, b in ((x0, x0 + w), (x1 - w, x1)): box(a, b, y - .03, y + .05, z0, z1, F)
    for a, b in ((z0, z0 + w * 1.3), (z1 - w, z1)): box(x0, x1, y - .03, y + .05, a, b, F)
    if meet: m = z0 + (z1 - z0) * meet; box(x0, x1, y - .02, y + .05, m - .03, m + .03, F)
    for i in range(bars): c = x0 + (x1 - x0) * (i + 1) / (bars + 1); box(c - .016, c + .016, y, y + .05, z0, z1, F)


def tenement(ox, oz, M):
    w = Wall(M['brick'], ox, oz)
    for i in range(2):
        for j in range(2):
            x, z = 1.6 + 3.2 * i, 3.6 * j + .95
            w.hole(x - .55, x + .55, z, z + 1.95)
            sash(ox + x - .55, ox + x + .55, oz + z, oz + z + 1.95, M['glass'], M['frame'])
            box(ox + x - .72, ox + x + .72, -.09, .3, oz + z - .17, oz + z, M['stone'], .015)
            box(ox + x - .75, ox + x + .75, -.05, .3, oz + z + 1.95, oz + z + 2.25, M['stone'], .015)
            box(ox + x - .12, ox + x + .12, -.09, .3, oz + z + 1.93, oz + z + 2.33, M['stone'], .015)
    w.build()
    for j in range(2): box(ox, ox + W, -.06, .1, oz + 3.6 * j + .02, oz + 3.6 * j + .14, M['stone'])


def deco(ox, oz, M):
    w = Wall(M['stone'], ox, oz)
    for i in range(2):
        for j in range(2):
            x, z = 1.6 + 3.2 * i, 3.6 * j + .75
            for s in (-1, 1):
                c = x + s * .56; w.hole(c - .47, c + .47, z, z + 2.1); sash(ox + c - .47, ox + c + .47, oz + z, oz + z + 2.1, M['glass'], M['iron'], bars=0, meet=.62, w=.045)
            # spandrel: a sunk panel with a fan
            box(ox + x - 1.0, ox + x + 1.0, -.03, .1, oz + z - .7, oz + z - .1, M['dark'])
            for k in range(-4, 5): a = k * .3; o = box(-.025, .025, -.07, 0, .06, .5, M['stone']); o.location = (ox + x, 0, oz + z - .68); o.rotation_euler = (0, a, 0)
    w.build()
    for i in range(3):
        x = 3.2 * i
        if i < 2: box(ox + x - .0, ox + x + .42, -.32, .1, oz, oz + H, M['stone'], .03); box(ox + x + .1, ox + x + .32, -.42, .1, oz, oz + H, M['stone'], .03)
        if i: box(ox + x - .42, ox + x, -.32, .1, oz, oz + H, M['stone'], .03)
        if i < 2: box(ox + x + 1.54, ox + x + 1.66, -.14, .1, oz, oz + H, M['stone'], .02)


def buff(ox, oz, M):
    w = Wall(M['buff'], ox, oz)
    for j in range(2):
        z = 3.6 * j + .9
        for x, hw, b in ((2.0, .95, 2), (5.0, .5, 0)):
            w.hole(x - hw, x + hw, z, z + 1.85); sash(ox + x - hw, ox + x + hw, oz + z, oz + z + 1.85, M['glass'], M['frame'], bars=b, meet=.7)
            box(ox + x - hw - .1, ox + x + hw + .1, -.08, .3, oz + z - .12, oz + z, M['stone'], .01)
            for k in range(int(hw * 2 / .11) + 2): c = x - hw - .08 + k * .11; box(ox + c, ox + c + .085, -.025, .2, oz + z + 1.86, oz + z + 2.1, M['brick'])
        for k in range(3): box(ox, ox + W, -.03, .1, oz + 3.6 * j + .1 + k * .2, oz + 3.6 * j + .2 + k * .2, M['buff'])
    w.build()


def loft(ox, oz, M):
    w = Wall(M['iron'], ox, oz)
    for i in range(2):
        for j in range(2):
            x, z = 3.2 * i, 3.6 * j + .7
            w.hole(x + .3, x + 2.9, z, z + 2.45); sash(ox + x + .3, ox + x + 2.9, oz + z, oz + z + 2.45, M['glass'], M['iron2'], bars=3, meet=.34, w=.06)
            for k in range(1, 3): zz = z + 2.45 * (.34 + .22 * k); box(ox + x + .3, ox + x + 2.9, .2, .27, oz + zz - .016, oz + zz + .016, M['iron2'])
            box(ox + x + .45, ox + x + 2.75, -.05, .1, oz + z - .55, oz + z - .15, M['iron'], .02)
    w.build()
    for i in range(2): lathe([(.17, 0), (.17, .16), (.12, .2), (.105, 2.9), (.15, 3.0), (.2, 3.1), (.2, 3.3), (.17, 3.6)], ox + 3.2 * i + .0, -.1, oz, M['iron'], 20); lathe([(.17, 0), (.17, .16), (.12, .2), (.105, 2.9), (.15, 3.0), (.2, 3.1), (.2, 3.3), (.17, 3.6)], ox + 3.2 * i, -.1, oz + 3.6, M['iron'], 20)
    for j in range(2): box(ox, ox + W, -.3, .1, oz + 3.6 * j, oz + 3.6 * j + .12, M['iron'], .02); box(ox, ox + W, -.22, .1, oz + 3.6 * j - .1, oz + 3.6 * j, M['iron'], .02)


def ashlar(ox, oz, M):
    w = Wall(M['stone'], ox, oz)
    for i in range(2):
        for j in range(2):
            x, z = 1.6 + 3.2 * i, 3.6 * j + .55
            w.hole(x - .6, x + .6, z, z + 2.4); sash(ox + x - .6, ox + x + .6, oz + z, oz + z + 2.4, M['glass'], M['frame'], bars=1, meet=.72)
            for s in (-1, 1): box(ox + x + s * .72 - .11, ox + x + s * .72 + .11, -.08, .2, oz + z - .1, oz + z + 2.5, M['stone'], .015)
            box(ox + x - .95, ox + x + .95, -.2, .2, oz + z + 2.5, oz + z + 2.66, M['stone'], .02); box(ox + x - .85, ox + x + .85, -.1, .2, oz + z + 2.4, oz + z + 2.5, M['stone'])
            if (i + j) % 2 == 0:  # a shallow iron balcony
                box(ox + x - .85, ox + x + .85, -.5, .1, oz + z - .2, oz + z - .1, M['stone'], .01)
                for k in range(13): c = x - .8 + k * 1.6 / 12; box(ox + c - .012, ox + c + .012, -.47, -.45, oz + z - .1, oz + z + .75, M['iron2'])
                box(ox + x - .82, ox + x + .82, -.48, -.44, oz + z + .72, oz + z + .77, M['iron2'])
            else: box(ox + x - .8, ox + x + .8, -.12, .2, oz + z - .16, oz + z - .02, M['stone'], .015)
    w.build()
    for k in range(12):  # courses, between the windows
        z = .6 * k
        for a, b in ((0, .75), (2.45, 3.95), (5.65, W)): box(ox + a, ox + b, -.012, .02, oz + z + .02, oz + z + .58, M['stone'], .012)
        for i in range(2): c = 3.2 * i + (.0 if k % 2 else .25); box(ox + c - .012, ox + c + .012, -.02, .02, oz + z, oz + z + .6, M['dark'])


def plain(ox, oz, M):
    """The side of a building that faces a light well: brick, two small windows, a pipe."""
    w = Wall(M['brick2'], ox, oz)
    for j in range(2):
        for x in (1.3, 4.6): z = 3.6 * j + 1.1; w.hole(x - .42, x + .42, z, z + 1.5); sash(ox + x - .42, ox + x + .42, oz + z, oz + z + 1.5, M['glass'], M['frame']); box(ox + x - .5, ox + x + .5, -.05, .2, oz + z - .1, oz + z, M['stone'])
    w.build()
    lathe([(.06, 0), (.06, H)], ox + 3.0, -.12, oz, M['iron'], 10)
    for k in range(4): box(ox + 2.9, ox + 3.1, -.14, .02, oz + 1.8 * k + .3, oz + 1.8 * k + .4, M['iron'])


KINDS = [tenement, deco, buff, loft, ashlar, plain]


def materials(masked):
    if masked: k = mat('k', (0, 0, 0)); g = mat('g', (0, 0, 0), emit=1, emit_col=(1, 1, 1)); return dict.fromkeys(['brick', 'brick2', 'buff', 'stone', 'dark', 'frame', 'iron', 'iron2'], k) | {'glass': g}
    return {
        'brick': mat('brick', build=bricks()), 'brick2': mat('brick2', build=bricks(c1=(.36, .36, .36), c2=(.18, .18, .18))),
        'buff': mat('buff', build=bricks(c1=(.6, .6, .6), c2=(.42, .42, .42), mortar=(.35, .35, .35), bump=.35)),
        'stone': mat('stone', build=stone((.55, .55, .55), .3, 5)), 'dark': mat('dark', build=stone((.26, .26, .26), .4, 5)),
        'frame': mat('frame', (.3, .3, .3), .5), 'iron': mat('iron', build=stone((.38, .38, .38), .25, 4)), 'iron2': mat('iron2', (.1, .1, .1), .5), 'glass': mat('glass', (0, 0, 0), .4),
    }


sheet = np.load(f'{SCR}/facades.npy') if sys.argv[1:] else np.zeros((3 * N, len(KINDS) * N))
for c, kind in enumerate(KINDS):
    if sys.argv[1:] and kind.__name__ not in sys.argv[1:]: continue
    for r, light in enumerate(('street', 'sky', 'glass')):
        s = reset(20)
        M = materials(light == 'glass')
        for i in (-1, 0, 1):
            for j in (-1, 0, 1): kind(i * W, j * H, M)
        if light == 'street': sun((.35, 1, .95), 3.2, angle=.5); ambient(.12)
        elif light == 'sky': ambient(1); sun((-.2, .8, -1), 1., angle=1.)
        else: s.cycles.samples = 8; s.cycles.use_denoising = False
        camera(W / 2, H / 2, W, (N * 2, N * 2), dist=8)
        # square pixels would crop the height: squeeze the wall into a square picture instead
        bpy.context.view_layer.update(); squeeze = Matrix.Diagonal((1, 1, W / H, 1))
        for o in s.collection.objects:
            if o.type == 'MESH': o.matrix_world = squeeze @ o.matrix_world
        s.camera.location.z = H / 2 * W / H
        a = shrink(render('facade'), 2)[..., 0]
        sheet[r * N:(r + 1) * N, c * N:(c + 1) * N] = np.clip(a, 0, 1) ** (1 / 2.2) if light != 'glass' else np.clip(a, 0, 1)
        print(kind.__name__, light, a.mean(), a.max(), flush=True)
np.save(f'{SCR}/facades.npy', sheet)
save(sheet, 'src/assets/lobby/facades.webp', int(os.environ.get('Q', 62)), gray=True)
