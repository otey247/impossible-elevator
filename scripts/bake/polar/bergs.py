"""Icebergs out in the fjord, path-traced with light travelling through the ice, one small picture each.

  PYTHONPATH=/tmp/bpyenv python3 bergs.py <scratch> <assets> [pixels per degree] [names]
Writes bergs.npz: per berg the moonlit colour, the sky-lit colour and the coverage, seen from the gate.
"""
import bpy, sys, os, math, json, subprocess, numpy as np
from mathutils import Vector, noise as mn
SCR, OUT = sys.argv[1:3]; PPD = float(sys.argv[3]) if len(sys.argv) > 3 else 28; ONLY = sys.argv[4].split(',') if len(sys.argv) > 4 else None
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../..')); rad = math.radians
MOON = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', f"import * as L from '{ROOT}/src/floors/polar/layout.js'; console.log(JSON.stringify(L.MOON))"]))
# name: azimuth, distance, width, depth, height, kind, seed
BERGS = {'arch': (-22, 310, 92, 46, 50, 'arch', 3), 'shelf': (-43, 400, 170, 80, 30, 'table', 5), 'wedge': (21, 460, 84, 50, 30, 'wedge', 8), 'tilt': (70, 380, 120, 60, 27, 'table', 14), 'slab': (152, 340, 130, 60, 31, 'table', 21), 'spire': (-148, 390, 84, 50, 46, 'spire', 33)}
bpy.ops.wm.read_factory_settings(use_empty=True); S = bpy.context.scene; S.render.engine = 'CYCLES'; S.cycles.device = 'CPU'; S.render.threads_mode = 'FIXED'; S.render.threads = 2
S.view_settings.view_transform = 'Raw'; S.render.film_transparent = True; S.cycles.use_denoising = True; S.cycles.max_bounces = 8; S.cycles.transmission_bounces = 6

def ice_material():
    m = bpy.data.materials.new('ice'); m.use_nodes = True; N = m.node_tree.nodes; L = m.node_tree.links; b = N['Principled BSDF']; b.inputs['Roughness'].default_value = .42; b.inputs['Subsurface Weight'].default_value = 1; b.inputs['Subsurface Radius'].default_value = (.35, .95, 1.9); b.inputs['Subsurface Scale'].default_value = 2.4
    g = N.new('ShaderNodeNewGeometry'); mp = N.new('ShaderNodeMapping'); mp.vector_type = 'TEXTURE'; mp.inputs['Rotation'].default_value = (.16, .24, 0); mp.inputs['Scale'].default_value = (60, 60, 6.5); L.new(g.outputs['Position'], mp.inputs[0])
    st = N.new('ShaderNodeTexNoise'); st.inputs['Detail'].default_value = 6; st.inputs['Scale'].default_value = 1.0; L.new(mp.outputs[0], st.inputs['Vector']); r = N.new('ShaderNodeValToRGB'); L.new(st.outputs['Fac'], r.inputs[0])
    e = r.color_ramp.elements; e[0].position = .36; e[0].color = (.20, .52, .70, 1); e[1].position = .60; e[1].color = (.72, .88, .95, 1); x = e.new(.46); x.color = (.52, .79, .90, 1)
    sp = N.new('ShaderNodeSeparateXYZ'); L.new(g.outputs['Normal'], sp.inputs[0]); n = N.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = .16; n.inputs['Detail'].default_value = 8; L.new(g.outputs['Position'], n.inputs['Vector'])
    ad = N.new('ShaderNodeMath'); ad.operation = 'MULTIPLY_ADD'; L.new(n.outputs['Fac'], ad.inputs[0]); ad.inputs[1].default_value = .7; L.new(sp.outputs[2], ad.inputs[2]); sn = N.new('ShaderNodeMapRange'); L.new(ad.outputs[0], sn.inputs[0]); sn.inputs[1].default_value = .92; sn.inputs[2].default_value = 1.1
    mx = N.new('ShaderNodeMix'); mx.data_type = 'RGBA'; L.new(sn.outputs[0], mx.inputs[0]); L.new(r.outputs[0], mx.inputs[6]); mx.inputs[7].default_value = (.88, .9, .92, 1); L.new(mx.outputs[2], b.inputs['Base Color'])
    bp = N.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = .8; bp.inputs['Distance'].default_value = 1.8; L.new(n.outputs['Fac'], bp.inputs['Height']); L.new(bp.outputs[0], b.inputs['Normal']); return m
mat = ice_material()

def berg(name, az, dist, w, d, h, kind, seed):
    rng = np.random.default_rng(seed); parts = []
    def prim(op, loc, scale, rot=(0, 0, 0), **k): op(location=loc, rotation=rot, **k); o = bpy.context.object; o.scale = scale; parts.append(o); return o
    cube, ball = bpy.ops.mesh.primitive_cube_add, bpy.ops.mesh.primitive_ico_sphere_add
    if kind == 'table': prim(cube, (0, 0, h * .18), (w * .47, d * .46, h * .8), (rng.normal() * .03, rng.normal() * .04, 0)); prim(cube, (w * .3, 0, -h * .1), (w * .26, d * .4, h * .8), (.05, .16, .3))
    if kind == 'wedge': prim(cube, (0, 0, -h * .1), (w * .42, d * .42, h * .62), (.1, -.42, .2)); prim(cube, (-w * .22, 0, 0), (w * .2, d * .3, h * .7), (0, .3, .5)); prim(cube, (w * .25, 3, -h * .3), (w * .24, d * .4, h * .7), (.2, .1, -.3))
    if kind == 'spire':
        for x, y, r, k in ((-.12, 0, .26, 1.0), (.16, .1, .2, .66), (.32, -.1, .15, .4), (-.34, .05, .16, .42)): prim(ball, (x * w, y * d, 0), (r * w, r * w * .8, k * h * 1.12), (rng.normal() * .1, rng.normal() * .16, 0), subdivisions=4)
        prim(cube, (0, 0, -h * .2), (w * .46, d * .42, h * .36), (0, .05, .1))
    if kind == 'arch':
        prim(ball, (-w * .22, 0, 0), (w * .2, w * .19, h * 1.12), (.05, .16, 0), subdivisions=4); prim(ball, (-w * .30, 4, 0), (w * .16, w * .16, h * .74), (0, -.1, 0), subdivisions=4)
        prim(cube, (w * .08, 0, h * .58), (w * .30, d * .2, h * .15), (.08, .26, .06)); prim(cube, (w * .36, 0, h * .1), (w * .10, d * .24, h * .50), (.06, .16, .3)); prim(cube, (0, 0, -h * .32), (w * .48, d * .4, h * .34), (0, .03, .1))
    bpy.ops.object.select_all(action='DESELECT'); [o.select_set(True) for o in parts]; bpy.context.view_layer.objects.active = parts[0]; bpy.ops.object.join(); o = bpy.context.object
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True); m = o.modifiers.new('r', 'REMESH'); m.mode = 'VOXEL'; m.voxel_size = w / 210; bpy.ops.object.modifier_apply(modifier='r')
    me = o.data; n = len(me.vertices); P = np.empty(n * 3, np.float32); me.vertices.foreach_get('co', P); P = P.reshape(-1, 3).astype(float)
    # calving faces: planes shear corners off
    for i in range(44):
        a = rng.random() * 6.28; t = rng.uniform(-.1, .55) if kind != 'table' else rng.uniform(-.08, .12); v = np.array([math.cos(a) * math.cos(t), math.sin(a) * math.cos(t), math.sin(t)]); q = P @ v; lim = np.quantile(q, rng.uniform(.84, .98)); P -= np.maximum(q - lim, 0)[:, None] * v
    me.vertices.foreach_set('co', P.astype(np.float32).ravel()); me.update(); N = np.empty(n * 3, np.float32); me.vertex_normals.foreach_get('vector', N); N = N.reshape(-1, 3)
    def fb(p, s, o_=4): return np.array([mn.fractal(Vector(x) * s + Vector((seed, 0, 0)), 1.0, 2.0, o_) for x in p])
    D = fb(P, 3.2 / w * 2, 5) * w * .030; fl = np.array([mn.fractal(Vector((x[0] * .22, x[1] * .22, x[2] * .025 + seed)), 1, 2, 3) for x in P]); steep = np.clip(1 - np.abs(N[:, 2]) * 1.3, 0, 1); D += (np.abs(fl) - .4) * 3.0 * steep       # melt runnels down the walls
    D -= 1.6 * np.exp(-((P[:, 2] - 1.3) / 1.3) ** 2) * steep; P += N * D[:, None]; P[:, 2] = np.where(P[:, 2] > 0, P[:, 2] * h / P[:, 2].max(), P[:, 2])
    me.vertices.foreach_set('co', P.astype(np.float32).ravel()); me.update(); me.shade_smooth(); me.materials.clear(); me.materials.append(mat)
    o.location = (math.sin(rad(az)) * dist, math.cos(rad(az)) * dist, 0); o.rotation_euler = (0, 0, rad(-az)); o.name = name; return o

objs = {k: berg(k, *v) for k, v in BERGS.items() if not ONLY or k in ONLY}
bpy.ops.mesh.primitive_plane_add(size=6000, location=(0, 0, 0)); ice = bpy.context.object; im = bpy.data.materials.new('snow'); im.use_nodes = True; p = im.node_tree.nodes['Principled BSDF']; p.inputs['Base Color'].default_value = (.7, .74, .78, 1); p.inputs['Roughness'].default_value = 1; ice.data.materials.append(im); ice.visible_camera = False
cd = bpy.data.cameras.new('c'); cam = bpy.data.objects.new('c', cd); S.collection.objects.link(cam); S.camera = cam; cam.location = (0, 0, 1.7); cam.rotation_euler = (math.pi / 2, 0, 0); cd.type = 'PANO'; cd.clip_end = 20000; pc = cd if hasattr(cd, 'panorama_type') else cd.cycles; pc.panorama_type = 'EQUIRECTANGULAR'
ld = bpy.data.lights.new('moon', 'SUN'); ld.angle = rad(1.0); mo = bpy.data.objects.new('moon', ld); S.collection.objects.link(mo); mo.rotation_euler = Vector((MOON[0], -MOON[2], MOON[1])).to_track_quat('Z', 'Y').to_euler()
w = bpy.data.worlds.new('w'); w.use_nodes = True; bg = w.node_tree.nodes['Background']; bg.inputs[0].default_value = (1, 1, 1, 1); S.world = w
def render(path):
    S.render.image_settings.file_format = 'OPEN_EXR'; S.render.image_settings.color_depth = '32'; S.render.image_settings.color_mode = 'RGBA'; S.render.filepath = path; bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(path, check_existing=False); im.colorspace_settings.name = 'Non-Color'; a = np.empty(im.size[0] * im.size[1] * 4, np.float32); im.pixels.foreach_get(a); a = a.reshape(im.size[1], im.size[0], 4)[::-1]; bpy.data.images.remove(im); return a
out = {}
for k, o in objs.items():
    az, dist, wd, dp, h = BERGS[k][:5]; ha = math.degrees(math.atan(wd * .62 / dist)); top = math.degrees(math.atan(h * 1.12 / dist)); lo = -.35
    pc.longitude_min, pc.longitude_max = rad(az - ha), rad(az + ha); pc.latitude_min, pc.latitude_max = rad(lo), rad(top); S.render.resolution_x, S.render.resolution_y = round(2 * ha * PPD), round((top - lo) * PPD)
    for q in objs.values(): q.visible_camera = q is o
    ld.energy = 3.0; bg.inputs[1].default_value = 0; S.cycles.samples = 160; a = render(f'{SCR}/b_{k}_m.exr'); ld.energy = 0; bg.inputs[1].default_value = 1; S.cycles.samples = 110; b = render(f'{SCR}/b_{k}_s.exr')
    out[k + '_moon'] = a; out[k + '_sky'] = b; out[k + '_rect'] = np.array([az - ha, az + ha, lo, top, dist]); print(k, a.shape, np.percentile(a[..., :3][a[..., 3] > .5], [5, 50, 95]), np.percentile(b[..., :3][b[..., 3] > .5], [5, 50, 95]), flush=True)
np.savez(f'{SCR}/bergs.npz' if not ONLY else f'{SCR}/bergs_test.npz', **out)
