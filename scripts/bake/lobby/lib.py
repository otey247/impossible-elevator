"""Small helpers for the lobby's bakes: Blender (as the module bpy) drawing walls seen square on.

x runs along the wall, z is height, and the wall faces -y, toward the camera.
"""
import math, os
import bpy
import numpy as np

SCR = os.environ.get('SCRATCH', 'scratch/lobby')
os.makedirs(SCR, exist_ok=True)


def reset(samples=48, threads=3):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'; s.cycles.device = 'CPU'; s.cycles.samples = samples; s.cycles.use_denoising = True
    s.render.threads_mode = 'FIXED'; s.render.threads = threads
    s.view_settings.view_transform = 'Raw'
    s.render.image_settings.file_format = 'OPEN_EXR'; s.render.image_settings.color_depth = '32'
    w = bpy.data.worlds.new('w'); w.use_nodes = True; s.world = w
    ambient(0)
    return s


def ambient(k, col=(1, 1, 1)):
    bg = bpy.context.scene.world.node_tree.nodes['Background']
    bg.inputs[0].default_value = (*col, 1); bg.inputs[1].default_value = k


def mat(name, col=(.5, .5, .5), rough=.8, metal=0., emit=0., emit_col=None, build=None):
    """A Principled material; `build(nodes, links, bsdf)` may wire textures into it."""
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    if emit: b.inputs['Emission Color'].default_value = (*(emit_col or col), 1); b.inputs['Emission Strength'].default_value = emit
    if build: build(m.node_tree.nodes, m.node_tree.links, b)
    return m


def link(o, m):
    bpy.context.scene.collection.objects.link(o)
    if m: o.data.materials.append(m)
    return o


def box(x0, x1, y0, y1, z0, z1, m, bevel=0.):
    me = bpy.data.meshes.new('b')
    v = [(x, y, z) for z in (z0, z1) for y in (y0, y1) for x in (x0, x1)]
    me.from_pydata(v, [], [(0, 1, 5, 4), (1, 3, 7, 5), (3, 2, 6, 7), (2, 0, 4, 6), (4, 5, 7, 6), (2, 3, 1, 0)])
    o = link(bpy.data.objects.new('b', me), m)
    if bevel: b = o.modifiers.new('b', 'BEVEL'); b.width = bevel; b.segments = 2
    return o


def lathe(profile, x, y, z, m, seg=24, smooth=True):
    """profile: [(radius, height), ...] turned round a vertical axis."""
    P, F = [], []
    for r, h in profile:
        for k in range(seg): a = 2 * math.pi * k / seg; P.append((x + r * math.cos(a), y + r * math.sin(a), z + h))
    for i in range(len(profile) - 1):
        for k in range(seg): j = (k + 1) % seg; F.append((i * seg + k, i * seg + j, (i + 1) * seg + j, (i + 1) * seg + k))
    me = bpy.data.meshes.new('l'); me.from_pydata(P, [], F)
    if smooth: me.shade_smooth()
    return link(bpy.data.objects.new('l', me), m)


def ball(x, y, z, r, m, sx=1, sy=1, sz=1):
    n = 12
    o = lathe([(r * math.sin(math.pi * i / n), -r * math.cos(math.pi * i / n)) for i in range(n + 1)], 0, 0, 0, m, 20)
    o.location = (x, y, z); o.scale = (sx, sy, sz)
    return o


def figure(x, y, z, m, seated=False, hat=True, u=None):
    """Somebody on a stool or on their feet, in coat and hat: a shape against the light."""
    base = z + (0 if seated else .42); lean = u(-.05, .05) if u else 0
    skin = mat('sk', (.35, .2, .13), .7)
    ball(x + lean, y - .02, base + 1.13, .098, skin, .9, 1.05, 1.22)
    t = lathe([(.17, 0), (.19, .2), (.185, .45), (.215, .72), (.2, .86), (.1, .95), (.055, .99), (.055, 1.05)], 0, 0, 0, m, 20); t.location = (x + lean * .5, y, base); t.scale = (1, .62, 1); t.rotation_euler = (0, lean, 0)
    for s in (-1, 1):
        a = lathe([(.05, 0), (.062, .3), (.058, .34), (.07, .62)], 0, 0, 0, m, 10); a.location = (x + s * .25, y - (.1 if seated else 0), base + .24); a.rotation_euler = ((.5 if seated else .05), -s * .13, 0)
    if hat: lathe([(.17, 0), (.175, .012), (.1, .02), (.098, .1), (.07, .115), (.0, .1)], x + lean, y, base + 1.19, m, 20)
    if not seated: lathe([(.1, 0), (.17, .5)], x, y, z, m, 14).scale = (1.2, .8, 1)


def text(s, x, y, z, size, m, font=None, extrude=.02, align='CENTER', space=1.):
    c = bpy.data.curves.new('t', 'FONT'); c.body = s; c.size = size; c.extrude = extrude; c.align_x = align; c.align_y = 'CENTER'; c.space_character = space
    if font: c.font = bpy.data.fonts.load(font)
    o = link(bpy.data.objects.new('t', c), m); o.location = (x, y, z); o.rotation_euler = (math.pi / 2, 0, 0)
    return o


def sun(d, k, col=(1, 1, 1), angle=.2):
    """Light arriving along the direction d."""
    from mathutils import Vector
    l = bpy.data.lights.new('s', 'SUN'); l.energy = k; l.color = col; l.angle = angle
    o = link(bpy.data.objects.new('s', l), None); o.rotation_euler = Vector(d).to_track_quat('-Z', 'Y').to_euler()
    return o


def lamp(x, y, z, watts, col=(1, 1, 1), size=.1):
    l = bpy.data.lights.new('p', 'POINT'); l.energy = watts; l.color = col; l.shadow_soft_size = size
    o = link(bpy.data.objects.new('p', l), None); o.location = (x, y, z)
    return o


def camera(cx, cz, width, res, ortho=True, dist=20., at_y=0.):
    """Square on to the wall. Without `ortho` the picture is `width` metres wide where y = at_y."""
    s = bpy.context.scene; s.render.resolution_x, s.render.resolution_y = res; s.render.resolution_percentage = 100
    c = bpy.data.cameras.new('c'); o = bpy.data.objects.new('c', c); s.collection.objects.link(o); s.camera = o
    o.location = (cx, at_y - dist, cz); o.rotation_euler = (math.pi / 2, 0, 0); c.clip_end = 200; c.sensor_fit = 'HORIZONTAL'
    if ortho: c.type = 'ORTHO'; c.ortho_scale = width
    else: c.angle = 2 * math.atan(width / 2 / dist)
    return o


def render(name):
    """Render and return the picture as linear floats, [row from the top, column, rgba]."""
    s = bpy.context.scene; path = os.path.abspath(f'{SCR}/{name}.exr'); s.render.filepath = path
    bpy.ops.render.render(write_still=True)
    i = bpy.data.images.load(path); i.colorspace_settings.name = 'Non-Color'
    w, h = i.size; a = np.empty(w * h * 4, np.float32); i.pixels.foreach_get(a)
    return a.reshape(h, w, 4)[::-1].copy()


def shrink(a, k):
    h, w = a.shape[0] // k, a.shape[1] // k
    return a[:h * k, :w * k].reshape(h, k, w, k, -1).mean((1, 3))


def srgb(x):
    x = np.clip(x, 0, 1)
    return np.where(x <= .0031308, x * 12.92, 1.055 * x ** (1 / 2.4) - .055)


def save(a, path, quality, gray=False):
    from PIL import Image
    a = np.uint8(np.clip(a, 0, 1) * 255 + .5)
    Image.fromarray(a if not gray else a.reshape(a.shape[0], a.shape[1])).save(path, quality=quality, method=6)
    print(path, a.shape, os.path.getsize(path))
