"""Shared helpers for the forest bakes: numpy geometry -> Blender mesh -> orthographic passes -> webp.

Every atlas is a sheet of modelled plants laid flat in the XY plane (1 unit = 1 m) and rendered from
straight above, so colour, alpha, normal, thickness and height line up exactly.
Run with: PYTHONPATH=/tmp/bpyenv nice python3 scripts/bake/forest_<name>.py
"""
import os, math, tempfile
import numpy as np
import bpy
from PIL import Image
from scipy import ndimage

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'src/assets/forest')
TMP = os.path.join(tempfile.gettempdir(), 'forest_bake')
os.makedirs(OUT, exist_ok=True); os.makedirs(TMP, exist_ok=True)

srgb = lambda c: np.where(np.asarray(c) <= 0.04045, np.asarray(c) / 12.92, ((np.asarray(c) + 0.055) / 1.055) ** 2.4)
tosrgb = lambda c: np.where(c <= 0.0031308, c * 12.92, 1.055 * np.clip(c, 0, None) ** (1 / 2.4) - 0.055)
rgb = lambda r, g, b: srgb(np.array([r, g, b], float) / 255)
smooth = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((np.asarray(x, float) - a) / (b - a), 0, 1))
norm = lambda v: v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-12)


class Geo:
    """Quads with a colour and a translucency per vertex."""
    def __init__(self):
        self.P, self.C, self.F, self.n = [], [], [], 0

    def grid(self, P, col, trans=0.5, wrap=False):
        nu, nv = P.shape[:2]
        c = np.empty((nu, nv, 4)); c[..., :3] = col; c[..., 3] = trans
        i = np.arange(nu * nv).reshape(nu, nv) + self.n
        a, b, c2, d = i[:-1, :-1], i[1:, :-1], i[1:, 1:], i[:-1, 1:]
        f = np.stack([a, b, c2, d], -1).reshape(-1, 4)
        if wrap:
            f = np.concatenate([f, np.stack([i[:-1, -1], i[1:, -1], i[1:, 0], i[:-1, 0]], -1)])
        self.P.append(P.reshape(-1, 3)); self.C.append(c.reshape(-1, 4)); self.F.append(f); self.n += nu * nv

    def add(self, g, M=None, tint=None, off=(0, 0, 0)):
        P, C, F = g.arrays()
        if M is not None: P = P @ np.asarray(M).T
        P = P + np.asarray(off)
        if tint is not None: C = C * np.append(np.asarray(tint), 1)
        self.P.append(P); self.C.append(C); self.F.append(F + self.n); self.n += len(P)

    def arrays(self):
        if len(self.P) > 1: self.P, self.C, self.F = [np.concatenate(self.P)], [np.concatenate(self.C)], [np.concatenate(self.F)]
        return self.P[0], self.C[0], self.F[0]

    def mesh(self, name='m'):
        P, C, F = self.arrays()
        me = bpy.data.meshes.new(name)
        me.vertices.add(len(P)); me.vertices.foreach_set('co', P.astype(np.float32).ravel())
        me.loops.add(len(F) * 4); me.loops.foreach_set('vertex_index', F.astype(np.int32).ravel())
        me.polygons.add(len(F)); me.polygons.foreach_set('loop_start', np.arange(len(F), dtype=np.int32) * 4)
        me.polygons.foreach_set('use_smooth', np.ones(len(F), bool))
        a = me.attributes.new('col', 'FLOAT_COLOR', 'POINT'); a.data.foreach_set('color', C.astype(np.float32).ravel())
        me.update(calc_edges=True)
        return me


def rot(axis, a):
    x, y, z = norm(np.asarray(axis, float)); c, s = math.cos(a), math.sin(a); C = 1 - c
    return np.array([[c + x * x * C, x * y * C - z * s, x * z * C + y * s], [y * x * C + z * s, c + y * y * C, y * z * C - x * s], [z * x * C - y * s, z * y * C + x * s, c + z * z * C]])


def tube(g, pts, r0, r1, col, trans=0.0, sides=6):
    pts = np.asarray(pts, float); n = len(pts)
    T = norm(np.gradient(pts, axis=0)); up = np.array([0.0, 0.0, 1.0])
    S = np.cross(T, up); S = np.where(np.linalg.norm(S, axis=1, keepdims=True) < 1e-4, np.array([1.0, 0, 0]), S); S = norm(S); N = np.cross(S, T)
    a = np.linspace(0, 2 * np.pi, sides, endpoint=False); r = np.linspace(r0, r1, n)[:, None, None]
    P = pts[:, None] + r * (S[:, None] * np.cos(a)[None, :, None] + N[:, None] * np.sin(a)[None, :, None])
    g.grid(P, np.broadcast_to(np.asarray(col)[..., None, :] if np.ndim(col) == 2 else col, (n, sides, 3)), trans, wrap=True)


def blade(g, base, d, nrm, L, W, prof, col, rib=None, trans=0.7, nl=8, nw=5, cup=0.25, bend=0.0, sweep=0.0, edge=None, twist=0.0):
    """A leaf: `prof(t)` half-width along the length, cupped across, bent down, swept sideways."""
    d = norm(np.asarray(d, float)); nrm = np.asarray(nrm, float); s = norm(np.cross(d, nrm)); n = np.cross(s, d)
    t = np.linspace(0, 1, nl)[:, None]; u = np.linspace(-1, 1, nw)[None, :]
    w = W * prof(t)
    if edge is not None: w = w * (1 + edge(t, u) * (np.abs(u) > 0.99))
    x = w * u; z = -cup * np.abs(x) * np.abs(u) + cup * 0.2 * w - bend * L * t ** 2 + twist * x * t
    P = np.asarray(base, float) + d * (t * L)[..., None] + s * (x + sweep * L * t ** 2)[..., None] + n * z[..., None]
    c = np.broadcast_to(np.asarray(col, float), (nl, nw, 3)).copy()
    if rib is not None: c[:, nw // 2] = rib
    c *= (0.93 + 0.1 * np.abs(u) + 0.05 * t)[..., None]
    g.grid(P, c, trans)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'
    sc.render.threads_mode = 'FIXED'; sc.render.threads = 2
    sc.cycles.max_bounces = 0; sc.cycles.use_denoising = False; sc.cycles.use_adaptive_sampling = False
    sc.render.film_transparent = True
    sc.cycles.pixel_filter_type = 'GAUSSIAN'; sc.cycles.filter_width = 1.1
    sc.view_settings.view_transform = 'Raw'
    return sc


def material(kind, ao=0.0, ao_dist=0.05, zr=(0, 1)):
    m = bpy.data.materials.new(kind); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear(); N, L = nt.nodes.new, nt.links.new
    out = N('ShaderNodeOutputMaterial'); em = N('ShaderNodeEmission'); L(em.outputs[0], out.inputs[0])
    if kind == 'colour':
        at = N('ShaderNodeAttribute'); at.attribute_name = 'col'
        if ao > 0:
            a = N('ShaderNodeAmbientOcclusion'); a.samples = 4; a.inputs['Distance'].default_value = ao_dist
            mr = N('ShaderNodeMapRange'); mr.inputs['To Min'].default_value = 1 - ao; L(a.outputs['AO'], mr.inputs['Value'])
            mx = N('ShaderNodeVectorMath'); mx.operation = 'SCALE'; L(at.outputs['Color'], mx.inputs[0]); L(mr.outputs[0], mx.inputs['Scale']); L(mx.outputs[0], em.inputs[0])
        else: L(at.outputs['Color'], em.inputs[0])
    elif kind == 'normal':
        ge = N('ShaderNodeNewGeometry'); mx = N('ShaderNodeVectorMath'); mx.operation = 'MULTIPLY_ADD'
        mx.inputs[1].default_value = (0.5,) * 3; mx.inputs[2].default_value = (0.5,) * 3
        L(ge.outputs['Normal'], mx.inputs[0]); L(mx.outputs[0], em.inputs[0])
    elif kind == 'trans':
        at = N('ShaderNodeAttribute'); at.attribute_name = 'col'; L(at.outputs['Alpha'], em.inputs[0])
    elif kind == 'height':
        ge = N('ShaderNodeNewGeometry'); sp = N('ShaderNodeSeparateXYZ'); mr = N('ShaderNodeMapRange')
        mr.inputs['From Min'].default_value, mr.inputs['From Max'].default_value = zr
        L(ge.outputs['Position'], sp.inputs[0]); L(sp.outputs['Z'], mr.inputs['Value']); L(mr.outputs[0], em.inputs[0])
    return m


def ortho(sc, cx, cy, w, h, resx, resy):
    cam = bpy.data.cameras.new('cam'); cam.type = 'ORTHO'; cam.ortho_scale = max(w, h); cam.clip_end = 100
    ob = bpy.data.objects.new('cam', cam); ob.location = (cx, cy, 20); sc.collection.objects.link(ob); sc.camera = ob
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = resx, resy, 100


def render(sc, mat, spp, name):
    """Render everything with one material; returns unpremultiplied linear RGB and alpha, top row first."""
    for vl in sc.view_layers: vl.material_override = mat
    sc.cycles.samples = spp
    sc.render.image_settings.file_format = 'OPEN_EXR'; sc.render.image_settings.color_depth = '32'; sc.render.image_settings.color_mode = 'RGBA'
    p = os.path.join(TMP, name + '.exr'); sc.render.filepath = p
    bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(p, check_existing=False); im.colorspace_settings.name = 'Non-Color'
    w, h = im.size; a = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(a); bpy.data.images.remove(im)
    a = a.reshape(h, w, 4)[::-1]
    al = a[..., 3:4]
    return np.where(al > 1e-4, a[..., :3] / np.maximum(al, 1e-4), 0), al[..., 0]


def dilate(rgbv, alpha, cut=0.35, fill=None):
    """Spread colour outward from solid pixels so filtering and mip levels never pick up a dark fringe."""
    solid = alpha > cut
    idx = ndimage.distance_transform_edt(~solid, return_distances=False, return_indices=True)
    out = rgbv[idx[0], idx[1]]
    d = ndimage.distance_transform_edt(~solid)
    mean = rgbv[solid].mean(0) if fill is None else fill
    k = smooth(6, 40, d)[..., None]
    return np.where(solid[..., None], rgbv, out * (1 - k) + mean * k)


def save(name, rgbv, alpha=None, q=80, linear=True):
    a = np.clip(tosrgb(rgbv) if linear else rgbv, 0, 1)
    im = Image.fromarray((a * 255 + 0.5).astype(np.uint8))
    if alpha is not None: im.putalpha(Image.fromarray((np.clip(alpha, 0, 1) * 255 + 0.5).astype(np.uint8)))
    p = os.path.join(OUT, name + '.webp')
    im.save(p, quality=q, method=6, exact=True, alpha_quality=70)
    print(name, im.size, os.path.getsize(p) // 1024, 'KB', flush=True)
    return p
