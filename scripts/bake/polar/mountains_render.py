"""Path-traces the eroded massifs as seen from the elevator gate, once per kind of light.

The fjord is never closer than a kilometre and nobody walks further than 100 m, so the walls are
kept as three concentric matte layers: each stores how much moonlight, open-sky light and aurora
light every spot sends back (R, G, B), its coverage (A), and a coarse table of distances.
World axes: x right, y up, -z ahead of the gate; in Blender X = x, Y = -z, Z = y.

  PYTHONPATH=/tmp/bpyenv python3 mountains_render.py <scratch dir> <asset dir> [scale] [layer,layer]
Naming layers renders only those and keeps the others from the last run.
"""
import bpy, sys, os, json, math, numpy as np
SCR, OUT = sys.argv[1:3]; SC = float(sys.argv[3]) if len(sys.argv) > 3 else 1.0
W = int(6144 * SC); DEG = W / 360
ONLY = sys.argv[4].split(',') if len(sys.argv) > 4 else None
EL0 = -0.25
rad = math.radians
# name, massif, azimuth (deg, + right), distance, height scale, horizontal scale, heading (deg), mirrored
PLACE = [
  ('near', 'wall', -66, 2150, 1.12, 1.0, 10, False), ('near', 'isle', -139, 2500, 1.05, 1.0, 40, True),
  ('mid', 'isle', 55, 3750, 1.22, 1.15, 20, False), ('mid', 'wall2', 106, 2900, 1.08, 1.0, -14, False), ('mid', 'wall', 172, 3900, 1.0, 1.1, 185, True),
  ('far', 'wall2', -27, 8200, 1.0, 1.5, 22, False), ('far', 'isle', 6, 8800, 0.8, 1.6, 100, False), ('far', 'wall', 30, 8000, 0.85, 1.5, 160, False), ('far', 'wall2', 78, 7800, 1.1, 1.5, 180, True),
  ('far', 'isle', 128, 7600, 1.2, 1.7, 10, False), ('far', 'wall', -104, 7300, 1.15, 1.5, 4, True), ('far', 'wall2', -165, 7600, 1.1, 1.5, 190, False),
]
ROWS = {'near': 384, 'mid': 272, 'far': 168}
MOON = (math.sin(rad(44)) * math.cos(rad(14.5)), math.sin(rad(14.5)), -math.cos(rad(44)) * math.cos(rad(14.5)))

bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene; S.render.engine = 'CYCLES'; S.cycles.device = 'CPU'
S.render.threads_mode = 'FIXED'; S.render.threads = 2
S.view_settings.view_transform = 'Raw'; S.render.film_transparent = True
S.cycles.max_bounces = 4; S.cycles.diffuse_bounces = 3

def terrain_material():
    """Snow wherever it can hold, rock where the wall is too steep, and between them dusted ledges."""
    m = bpy.data.materials.new('alp'); m.use_nodes = True; N = m.node_tree.nodes; L = m.node_tree.links; N.clear()
    out = N.new('ShaderNodeOutputMaterial'); bs = N.new('ShaderNodeBsdfDiffuse'); bs.inputs['Roughness'].default_value = 0.6
    geo = N.new('ShaderNodeNewGeometry'); at = N.new('ShaderNodeAttribute'); at.attribute_name = 'snow'
    def noise(scale, detail=8, rough=0.6, stretch=None, warp=0.0):
        n = N.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = detail; n.inputs['Roughness'].default_value = rough; n.inputs['Distortion'].default_value = warp
        src = geo.outputs['Position']
        if stretch: mp = N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = stretch; L.new(src, mp.inputs[0]); src = mp.outputs[0]
        L.new(src, n.inputs['Vector']); return n.outputs['Fac']
    def math_(op, a, b=0.0, c=0.0):
        n = N.new('ShaderNodeMath'); n.operation = op
        for i, v in enumerate((a, b, c)):
            if hasattr(v, 'links'): L.new(v, n.inputs[i])
            else: n.inputs[i].default_value = v
        return n.outputs[0]
    def ramp(x, lo, hi, smooth=False): r = N.new('ShaderNodeMapRange'); r.interpolation_type = 'SMOOTHSTEP' if smooth else 'LINEAR'; L.new(x, r.inputs[0]); r.inputs[1].default_value = lo; r.inputs[2].default_value = hi; return r.outputs[0]
    def mix(f, a, b):
        n = N.new('ShaderNodeMix'); n.data_type = 'RGBA'; L.new(f, n.inputs[0])
        for i, v in ((6, a), (7, b)):
            if hasattr(v, 'links'): L.new(v, n.inputs[i])
            else: n.inputs[i].default_value = (v, v, v, 1)
        return n.outputs[2]
    sep = N.new('ShaderNodeSeparateXYZ'); L.new(geo.outputs['Normal'], sep.inputs[0]); nz = sep.outputs[2]
    broad, fine = noise(0.012, 6), noise(0.055, 12, 0.72)
    gully = noise(0.05, 7, 0.62, (1.0, 1.0, 0.16), 0.6)          # chutes and ribs run down the fall line
    ledge = noise(0.045, 9, 0.7, (0.30, 0.30, 2.6), 0.4)         # strata lie nearly level
    hold = math_('ADD', math_('MULTIPLY', at.outputs['Fac'], 0.35), math_('MULTIPLY', nz, 1.25))
    hold = math_('ADD', hold, math_('MULTIPLY_ADD', broad, 0.55, -0.27)); hold = math_('ADD', hold, math_('MULTIPLY_ADD', gully, 0.95, -0.47)); hold = math_('ADD', hold, math_('MULTIPLY_ADD', fine, 0.55, -0.27))
    solid = ramp(hold, 0.99, 1.09)
    dust = math_('MULTIPLY', ramp(math_('ADD', ledge, math_('MULTIPLY', hold, 0.32)), 0.80, 0.93), 0.85)
    snow = math_('MAXIMUM', solid, dust)
    rock = mix(noise(0.02, 9, 0.7, (0.25, 0.25, 3.0), 0.8), 0.045, 0.21)
    rough = math_('ADD', math_('MULTIPLY', fine, 0.55), math_('ADD', math_('MULTIPLY', gully, 0.65), math_('MULTIPLY', ledge, 0.30)))
    b1 = N.new('ShaderNodeBump'); b1.inputs['Strength'].default_value = 1.0; b1.inputs['Distance'].default_value = 26.0; L.new(rough, b1.inputs['Height'])
    b2 = N.new('ShaderNodeBump'); b2.inputs['Strength'].default_value = 0.8; b2.inputs['Distance'].default_value = 9.0; L.new(rough, b2.inputs['Height'])
    nm = N.new('ShaderNodeMix'); nm.data_type = 'VECTOR'; L.new(solid, nm.inputs[0]); L.new(b1.outputs[0], nm.inputs[4]); L.new(b2.outputs[0], nm.inputs[5])
    L.new(mix(snow, rock, 0.86), bs.inputs['Color']); L.new(nm.outputs[1], bs.inputs['Normal']); L.new(bs.outputs[0], out.inputs[0])
    return m

def grid_mesh(name, step):
    d = np.load(f'{SCR}/massif_{name}.npz'); h = (d['rock'] + d['snow'])[::step, ::step]; sn = d['snow'][::step, ::step]; dx = float(d['dx']) * step; n = h.shape[0]
    h = np.where(d['rock'][::step, ::step] <= 0.5, -4, h)
    yy, xx = np.mgrid[0:n, 0:n]; co = np.stack([(xx - n / 2) * dx, (yy - n / 2) * dx, h], -1).reshape(-1, 3).astype(np.float32)
    i = (yy[:-1, :-1] * n + xx[:-1, :-1]).ravel(); quads = np.stack([i, i + 1, i + n + 1, i + n], -1)
    zmax = np.maximum.reduce([h.ravel()[quads[:, k]] for k in range(4)]); quads = quads[zmax > -3].astype(np.int32)
    me = bpy.data.meshes.new(name); me.vertices.add(len(co)); me.vertices.foreach_set('co', co.ravel())
    me.loops.add(quads.size); me.loops.foreach_set('vertex_index', quads.ravel())
    me.polygons.add(len(quads)); me.polygons.foreach_set('loop_start', np.arange(0, quads.size, 4, dtype=np.int32))
    me.update(calc_edges=True); me.shade_smooth()
    a = me.attributes.new('snow', 'FLOAT', 'POINT'); a.data.foreach_set('value', np.clip(sn.ravel() / 6.0, 0, 1).astype(np.float32))
    me.materials.append(mat); return me

mat = terrain_material()
meshes = {'wall': grid_mesh('wall', 1), 'isle': grid_mesh('isle', 2), 'wall2': grid_mesh('wall2', 2)}
objs = {'near': [], 'mid': [], 'far': []}
for layer, m, az, dist, sh, sxy, head, mir in PLACE:
    o = bpy.data.objects.new(f'{layer}_{m}', meshes[m]); S.collection.objects.link(o)
    o.location = (math.sin(rad(az)) * dist, math.cos(rad(az)) * dist, 0)
    o.rotation_euler = (0, 0, rad(head - az)); o.scale = (-sxy if mir else sxy, sxy, sh * sxy ** 0.5)
    objs[layer].append(o)
bpy.ops.mesh.primitive_plane_add(size=40000, location=(0, 0, 0)); ice = bpy.context.object
im = bpy.data.materials.new('ice'); im.use_nodes = True; im.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.7, .7, .7, 1); im.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 1; ice.data.materials.append(im)
ice.visible_camera = False

cd = bpy.data.cameras.new('c'); cam = bpy.data.objects.new('c', cd); S.collection.objects.link(cam); S.camera = cam
cam.location = (0, 0, 1.7); cam.rotation_euler = (math.pi / 2, 0, 0); cd.type = 'PANO'; cd.clip_start = 1; cd.clip_end = 60000
pc = cd if hasattr(cd, 'panorama_type') else cd.cycles
pc.panorama_type = 'EQUIRECTANGULAR'; pc.longitude_min = -math.pi; pc.longitude_max = math.pi

ld = bpy.data.lights.new('moon', 'SUN'); ld.angle = rad(1.2); moon = bpy.data.objects.new('moon', ld); S.collection.objects.link(moon)
from mathutils import Vector
moon.rotation_euler = Vector((MOON[0], -MOON[2], MOON[1])).to_track_quat('Z', 'Y').to_euler()

def sky_world(fn):
    H = 64; w = bpy.data.worlds.new('w'); w.use_nodes = True; N = w.node_tree.nodes; L = w.node_tree.links
    img = bpy.data.images.new('sky', 2 * H, H, float_buffer=True); img.colorspace_settings.name = 'Non-Color'
    el = (np.arange(H) + 0.5) / H * 180 - 90; az = (np.arange(2 * H) + 0.5) / (2 * H) * 360 - 90  # azimuth 0 (+Y) sits a quarter of the way across
    E, A = np.meshgrid(el, az, indexing='ij'); v = fn(E, A).astype(np.float32)
    px = np.ones((H, 2 * H, 4), np.float32); px[..., :3] = v[..., None]; img.pixels.foreach_set(px.ravel())
    tx = N.new('ShaderNodeTexEnvironment'); tx.image = img
    L.new(tx.outputs[0], N['Background'].inputs[0]); return w

def smooth(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
LIGHTS = {
  'moon': (None, 3.0, 20),
  'sky': (sky_world(lambda E, A: np.where(E > 0, 0.75 + 0.5 * np.exp(-np.maximum(E, 0) / 12), 0.0)), 0, 24),
  'aur': (sky_world(lambda E, A: np.where(E > 0, np.exp(-((E - 24) / 17) ** 2) * (0.35 + 1.5 * smooth(-0.2, 0.9, np.cos(np.radians(A)))) + 0.5 * smooth(45, 80, E), 0.0)), 0, 24),
}
dark = bpy.data.worlds.new('dark'); dark.use_nodes = True; dark.node_tree.nodes['Background'].inputs[0].default_value = (0, 0, 0, 1)

def render(path):
    S.render.image_settings.file_format = 'OPEN_EXR'; S.render.image_settings.color_depth = '32'; S.render.image_settings.color_mode = 'RGBA'
    S.render.filepath = path; bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(path, check_existing=False); im.colorspace_settings.name = 'Non-Color'
    a = np.empty(im.size[0] * im.size[1] * 4, np.float32); im.pixels.foreach_get(a); a = a.reshape(im.size[1], im.size[0], 4)[::-1]; bpy.data.images.remove(im); return a

pm = bpy.data.materials.new('pos'); pm.use_nodes = True; N = pm.node_tree.nodes; N.clear(); o = N.new('ShaderNodeOutputMaterial'); e = N.new('ShaderNodeEmission'); g = N.new('ShaderNodeNewGeometry'); pm.node_tree.links.new(g.outputs['Position'], e.inputs[0]); pm.node_tree.links.new(e.outputs[0], o.inputs[0])

res = dict(np.load(f'{SCR}/mountains.npz')) if ONLY else {}
for layer, rows in ROWS.items():
    if ONLY and layer not in ONLY: continue
    rows = int(rows * SC); S.render.resolution_x = W; S.render.resolution_y = rows; S.render.resolution_percentage = 100
    pc.latitude_min = rad(EL0); pc.latitude_max = rad(EL0 + rows / DEG)
    for k, lst in objs.items():
        for ob in lst: ob.visible_camera = k == layer
    for name, (w, en, spp) in LIGHTS.items():
        S.world = w or dark; ld.energy = en; S.cycles.samples = spp; S.cycles.use_denoising = True; S.cycles.denoiser = 'OPENIMAGEDENOISE'
        res[f'{layer}_{name}'] = render(f'{SCR}/r_{layer}_{name}.exr')[..., [0, 3]]
    S.world = dark; ld.energy = 0; S.cycles.samples = 1; S.cycles.use_denoising = False; bpy.context.view_layer.material_override = pm
    p = render(f'{SCR}/r_{layer}_pos.exr'); bpy.context.view_layer.material_override = None
    res[f'{layer}_dist'] = np.hypot(p[..., 0], p[..., 1]) * (p[..., 3] > 0.5)
    print('layer', layer, flush=True)
np.savez(f'{SCR}/mountains.npz', **res)
