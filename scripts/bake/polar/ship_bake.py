"""Bakes lantern light and open-sky light into the ship and the snow round her, and packs both.

  PYTHONPATH=/tmp/bpyenv python3 ship_bake.py <scratch> <assets> [preview]
Writes ship.bin (geometry, light per point, rigging, icicles) and shiplight.webp (R lantern light, G sky).
"""
import bpy, sys, os, json, math, subprocess, zlib, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ship_model as SM
SCR, OUT = sys.argv[1:3]; PREVIEW = 'preview' in sys.argv
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../..'))
L = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', f"import * as L from '{ROOT}/src/floors/polar/layout.js'; console.log(JSON.stringify(L))"]))
S = L['SHIP']; cy, sy, cx, sx, cz, sz = math.cos(S['yaw']), math.sin(S['yaw']), math.cos(S['roll']), math.sin(S['roll']), math.cos(S['pitch']), math.sin(S['pitch'])
RY = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]]); RX = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]]); RZ = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
R = RY @ RX @ RZ; T = np.array([S['x'], S['y'], S['z']])
bl = lambda P: np.stack([P[..., 0], -P[..., 2], P[..., 1]], -1)     # y-up to z-up
d = SM.build(); Pw = bl(d['P'] @ R.T + T); lampsW = bl(d['lamps'][:, :3] @ R.T + T)

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.render.threads_mode = 'FIXED'; sc.render.threads = 2; sc.view_settings.view_transform = 'Raw'
def material(name, col, emit=0):
    m = bpy.data.materials.new(name); m.use_nodes = True; N = m.node_tree.nodes; N.clear(); o = N.new('ShaderNodeOutputMaterial')
    if emit: e = N.new('ShaderNodeEmission'); e.inputs[0].default_value = (1, 1, 1, 1); e.inputs[1].default_value = emit
    else: e = N.new('ShaderNodeBsdfDiffuse'); e.inputs[0].default_value = (col, col, col, 1)
    m.node_tree.links.new(e.outputs[0], o.inputs[0]); im = N.new('ShaderNodeTexImage'); N.active = im; return m
def mesh(name, P, F, mats, idx=None, N=None):
    me = bpy.data.meshes.new(name); me.vertices.add(len(P)); me.vertices.foreach_set('co', P.astype(np.float32).ravel()); F = F.astype(np.int32)
    me.loops.add(F.size); me.loops.foreach_set('vertex_index', F.ravel()); me.polygons.add(len(F)); me.polygons.foreach_set('loop_start', np.arange(0, F.size, 3, dtype=np.int32)); me.update(calc_edges=True); me.shade_smooth()
    for m in mats: me.materials.append(m)
    if idx is not None: me.polygons.foreach_set('material_index', idx.astype(np.int32))
    if N is not None: me.normals_split_custom_set_from_vertices(N.astype(np.float32))
    o = bpy.data.objects.new(name, me); sc.collection.objects.link(o); return o
alb = {SM.HULL: .12, SM.WOOD: .22, SM.CANVAS: .5, SM.SNOW: .85, SM.IRON: .06, SM.GLASS: 0, SM.LAMP: 0, SM.PAINT: .45, SM.ROPE: .3, SM.TRIM: .25}
mats = [material(f'm{i}', alb[i], {SM.GLASS: 7.0, SM.LAMP: 34.0}.get(i, 0)) for i in range(10)]
ship = mesh('ship', Pw, d['F'], mats, d['M'][d['F'][:, 0]], bl(d['N'] @ R.T))
# the snow around her, from the same survey the floor walks on
f = np.maximum(np.load(f'{SCR}/field.npy'), 0); F = L['FIELD']; n = F['n']; step = F['size'] / (n - 1)
LM = 60.0; LC = (S['x'], S['z'] + 4); i0 = lambda c, o: int(round((c - LM / 2 - o + F['size'] / 2) / step))
ix, iz = i0(LC[0], F['x']), i0(LC[1], F['z']); k = int(round(LM / step)); ix = max(ix, 0); iz = max(iz, 0); k = min(k, n - 1 - max(ix, iz)); sub = f[iz:iz + k + 1, ix:ix + k + 1]
gx = F['x'] - F['size'] / 2 + (ix + np.arange(k + 1)) * step; gz = F['z'] - F['size'] / 2 + (iz + np.arange(k + 1)) * step; GX, GZ = np.meshgrid(gx, gz)
P = bl(np.stack([GX, sub, GZ], -1).reshape(-1, 3)); a, b = np.mgrid[0:k, 0:k]; q = (a * (k + 1) + b).ravel(); Fg = np.concatenate([np.stack([q, q + k + 1, q + 1], -1), np.stack([q + 1, q + k + 1, q + k + 2], -1)])
ground = mesh('ground', P, Fg, [material('snow', .82)])
rect = [float(gx[0]), float(gz[0]), float(gx[-1] - gx[0])]; print('light map covers', rect)
uv = ground.data.uv_layers.new(name='uv'); vi = Fg.ravel(); uv.data.foreach_set('uv', np.stack([(GX.ravel()[vi] - rect[0]) / rect[2], (GZ.ravel()[vi] - rect[1]) / rect[2]], -1).astype(np.float32).ravel())
w = bpy.data.worlds.new('w'); w.use_nodes = True; bg = w.node_tree.nodes['Background']; bg.inputs[0].default_value = (1, 1, 1, 1); sc.world = w

if PREVIEW:
    cd = bpy.data.cameras.new('c'); cam = bpy.data.objects.new('c', cd); sc.collection.objects.link(cam); sc.camera = cam
    from mathutils import Vector
    views = {'gate': ((0, 0, 1.7), (-2, 92, 9), 28), 'near': ((-3, 62, 2.2), (-8, 86, 5), 65), 'side': ((16, 70, 3), (0, 92, 7), 75), 'stern': ((-19, 68, 4.5), (-11, 82, 4.5), 50)}
    sun = bpy.data.lights.new('s', 'SUN'); sun.energy = 1.6; so = bpy.data.objects.new('s', sun); sc.collection.objects.link(so); m = L['MOON']; so.rotation_euler = Vector((m[0], -m[2], m[1])).to_track_quat('Z', 'Y').to_euler()
    bg.inputs[1].default_value = .12; sc.cycles.samples = 24; sc.cycles.use_denoising = True; sc.render.resolution_x, sc.render.resolution_y = 900, 600; sc.view_settings.view_transform = 'AgX'
    for nme, (p, t, fov) in views.items():
        if len(sys.argv) > 4 and nme not in sys.argv[4].split(','): continue
        cam.location = p; cam.rotation_euler = (Vector(t) - Vector(p)).to_track_quat('-Z', 'Y').to_euler(); cd.angle = math.radians(fov); sc.render.filepath = f'{SCR}/ship_{nme}.png'; bpy.ops.render.render(write_still=True)
    sys.exit()

def bake_points(obj, samples):
    me = obj.data; a = me.color_attributes.new('b', 'FLOAT_COLOR', 'POINT'); me.color_attributes.active_color = a
    bpy.ops.object.select_all(action='DESELECT'); obj.select_set(True); bpy.context.view_layer.objects.active = obj; sc.cycles.samples = samples
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, target='VERTEX_COLORS'); v = np.empty(len(me.vertices) * 4, np.float32); a.data.foreach_get('color', v); me.color_attributes.remove(a); return v.reshape(-1, 4)[:, 0]
def bake_image(obj, size, samples):
    im = bpy.data.images.new('b', size, size, float_buffer=True); im.colorspace_settings.name = 'Non-Color'
    for m in obj.data.materials: m.node_tree.nodes.active.image = im
    bpy.ops.object.select_all(action='DESELECT'); obj.select_set(True); bpy.context.view_layer.objects.active = obj; sc.cycles.samples = samples
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, margin=2); v = np.empty(size * size * 4, np.float32); im.pixels.foreach_get(v); return v.reshape(size, size, 4)[..., 0]
sc.cycles.max_bounces = 5; SZ = 512
if 'pack' in sys.argv: # reuse the last bake
    B = np.load(f'{SCR}/shipbake.npz'); warm, sky, gwarm, gsky = (B[k] for k in ('warm', 'sky', 'gwarm', 'gsky'))
else:
  bg.inputs[1].default_value = 0; warm = bake_points(ship, 700); gwarm = bake_image(ground, SZ, 260)
  for i in (SM.GLASS, SM.LAMP): [setattr(nd.inputs[1], 'default_value', 0) for nd in mats[i].node_tree.nodes if nd.type == 'EMISSION']
  bg.inputs[1].default_value = 1; sky = bake_points(ship, 90); gsky = bake_image(ground, SZ, 48)
  np.savez(f'{SCR}/shipbake.npz', warm=warm, sky=sky, gwarm=gwarm, gsky=gsky, rect=rect)
print('warm', np.percentile(warm, [50, 90, 99, 99.9]), 'ground', np.percentile(gwarm, [50, 90, 99, 100]), 'sky', np.percentile(sky, [5, 50, 95]))

# the hull is dark and close to the lamps, so its sampling noise shows: average it along the planks
f = d['F'][d['M'][d['F'][:, 0]] == SM.HULL]; e = np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]]); e = np.concatenate([e, e[:, ::-1]]); _, weld = np.unique(np.round(d['P'], 3), axis=0, return_inverse=True); weld = weld.ravel()
def calm(v, rounds):
    v = v.astype(float).copy(); ok = np.zeros(len(v), bool); ok[f] = True
    for _ in range(rounds):
        s = np.bincount(e[:, 0], v[e[:, 1]], len(v)); c = np.bincount(e[:, 0], minlength=len(v)); v = np.where(ok & (c > 0), 0.4 * v + 0.6 * s / np.maximum(c, 1), v)
    return v
sky = calm(sky, 5)

# ---------- pack ----------
def split(a, bytes_):   # deltas, low bytes then high bytes: deflate likes that
    a = np.asarray(a, np.int64); e = np.diff(a, prepend=0).astype(np.int64) & (0xffff if bytes_ == 2 else 0xff); return b''.join(((e >> (8 * i)) & 255).astype(np.uint8).tobytes() for i in range(bytes_))
def oct_(n): n = n / np.abs(n).sum(-1, keepdims=True); xy = n[:, :2]; w = (1 - np.abs(xy[:, ::-1])) * np.where(xy >= 0, 1, -1); return np.where(n[:, 2:] < 0, w, xy)
WARM_MAX = 2.0; enc = lambda v, m: np.round(np.sqrt(np.clip(v / m, 0, 1)) * 255).astype(int)
q = np.round(d['P'] * 1000).astype(int); o = np.round(np.nan_to_num(oct_(d['N'])) * 127).astype(int); uvq = np.round(d['UV'] * 1024).astype(int); ro = np.round(d['ropes'][:, :6] * 1000).astype(int); ic = np.round(d['icicles'] * 1000).astype(int)
glow = np.isin(d['M'], (SM.GLASS, SM.LAMP)); ws = np.where(glow, 0, warm)
body = b''.join([split(q[:, i], 2) for i in range(3)] + [split(o[:, i], 1) for i in range(2)] + [split(uvq[:, i], 2) for i in range(2)] + [split(d['M'], 1), split(enc(ws, WARM_MAX), 1), split(enc(sky, 1.0), 1)]
  + [split(d['F'].ravel(), 2)] + [split(ro[:, i], 2) for i in range(6)] + [split(np.round(d['ropes'][:, 6] * 1000), 1)] + [split(ic[:, i], 2) for i in range(5)] + [split(np.round(d['lamps'][:, i] * 1000), 2) for i in range(4)])
head = np.array([len(q), d['F'].size, len(ro), len(ic), len(d['lamps'])], np.int32).tobytes(); z = zlib.compress(head + body, 9); open(f'{OUT}/ship.bin', 'wb').write(z)
from PIL import Image
from scipy.ndimage import binary_dilation, distance_transform_edt, gaussian_filter
dark = binary_dilation(gsky < .04, iterations=3); _, (jy, jx) = distance_transform_edt(dark, return_indices=True); gsky, gwarm = gaussian_filter(gsky[jy, jx], 1.6), gaussian_filter(gwarm[jy, jx], 0.7)  # under the hull: carry the light at her side inward, so no black line shows
im = np.zeros((SZ, SZ, 3), np.uint8); im[..., 0] = enc(gwarm, WARM_MAX); im[..., 1] = enc(gsky, 1.0); im[..., 2] = im[..., 1]; Image.fromarray(im).save(f'{OUT}/shiplight.webp', quality=88, method=6)
print('ship.bin', len(z), 'shiplight.webp', os.path.getsize(f'{OUT}/shiplight.webp'))
