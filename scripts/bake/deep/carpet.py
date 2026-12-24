"""A tile of living reef seen from straight above: thousands of small colonies, sponges and crusts grown over rock.
   PYTHONPATH=/tmp/bpyenv python3 scripts/bake/deep/carpet.py  (after corals.py)
   -> src/assets/deep/reef.webp (albedo), reef_n.webp (RG normal, B hollows)"""
import os, sys, pickle, math, numpy as np
sys.path.insert(0, os.path.dirname(__file__))
from geo import *
from scipy.ndimage import gaussian_filter
from PIL import Image

RES = int(sys.argv[1]) if len(sys.argv) > 1 else 1024
TILE = 2.4
s = fresh(); rng = np.random.default_rng(77)
R = lambda a=0.0, b=1.0: float(rng.uniform(a, b))
bank = pickle.load(open('scratch/corals.pkl', 'rb'))

# rock underneath, periodic
n = 192
def field(sig): f = gaussian_filter(rng.standard_normal((n, n)), sig, mode='wrap'); return f / f.std()
H = field(14) * 0.05 + field(5) * 0.022 + field(2) * 0.007
tint = (field(10), field(6), field(3))
t = np.arange(3 * n) / n * TILE - TILE * 1.5
X, Z = np.meshgrid(t, t, indexing='ij'); Y = np.tile(H, (3, 3))
V = np.stack([X, Y, Z], -1).reshape(-1, 3); I, J = np.meshgrid(np.arange(3 * n - 1), np.arange(3 * n - 1), indexing='ij'); p = (I * 3 * n + J).ravel()
F = np.concatenate([np.stack([p, p + 1, p + 3 * n], 1), np.stack([p + 1, p + 3 * n + 1, p + 3 * n], 1)])
def ramp(x, *stops):
    xs = [a for a, _ in stops]; return np.stack([np.interp(x, xs, [c[k] for _, c in stops]) for k in range(3)], -1)
base = ramp(tint[0] + 0.5 * tint[2], (-1.2, (0.15, 0.08, 0.085)), (-0.3, (0.24, 0.13, 0.13)), (0.3, (0.17, 0.14, 0.08)), (1.2, (0.09, 0.095, 0.045)))
base = np.where((tint[1] > 1.15)[..., None], (0.42, 0.17, 0.035), base); base = np.where((tint[1] < -1.35)[..., None], (0.30, 0.10, 0.22), base)
def build(name, V, F, col, smooth=True):
    ob = to_blender(name, V, F, col); ob.data.materials.append(mat); ob.data.shade_smooth(); return ob

mat = bpy.data.materials.new('bake'); mat.use_nodes = True; nt = mat.node_tree; nt.nodes.clear()
out = nt.nodes.new('ShaderNodeOutputMaterial'); em = nt.nodes.new('ShaderNodeEmission'); nt.links.new(em.outputs[0], out.inputs[0])
colr = nt.nodes.new('ShaderNodeAttribute'); colr.attribute_name = 'mask'
geo = nt.nodes.new('ShaderNodeNewGeometry')
nrm = nt.nodes.new('ShaderNodeVectorMath'); nrm.operation = 'MULTIPLY_ADD'; nrm.inputs[1].default_value = (0.5,) * 3; nrm.inputs[2].default_value = (0.5,) * 3; nt.links.new(geo.outputs['Normal'], nrm.inputs[0])
aon = nt.nodes.new('ShaderNodeAmbientOcclusion'); aon.inputs['Distance'].default_value = 0.16; aon.samples = 2

build('rock', V, F, np.tile(base, (3, 3, 1)).reshape(-1, 3))
A = lambda *c: np.array(c)
# [mesh, count, scale range, colour choices as (body, tip)]
OCHRE = [(A(.30, .15, .035), A(.75, .55, .25)), (A(.24, .13, .05), A(.7, .6, .42)), (A(.34, .2, .05), A(.8, .66, .3))]
PINK = [(A(.42, .12, .16), A(.85, .5, .5)), (A(.5, .16, .10), A(.9, .55, .35))]
MAUVE = [(A(.22, .11, .30), A(.62, .45, .75)), (A(.16, .13, .34), A(.5, .5, .85))]
GREEN = [(A(.13, .19, .05), A(.5, .6, .2)), (A(.07, .2, .14), A(.35, .65, .45))]
LEAF = [(A(.26, .14, .07), A(.6, .48, .36)), (A(.2, .16, .12), A(.62, .5, .5)), (A(.30, .12, .10), A(.78, .5, .4))]
SPONGE = [(A(.62, .24, .02), A(.9, .5, .08)), (A(.55, .06, .04), A(.75, .2, .1)), (A(.6, .42, .05), A(.95, .8, .25))]
plan = [('lobes', 26, .12, .26, OCHRE + GREEN + LEAF), ('foliose', 20, .1, .2, LEAF + OCHRE), ('bush', 90, .12, .34, PINK + OCHRE + LEAF + MAUVE), ('staghornB', 44, .09, .17, OCHRE + LEAF + MAUVE[:1]),
        ('table_', 16, .09, .16, OCHRE + LEAF), ('fingers', 60, .1, .26, GREEN[:1] + OCHRE + LEAF), ('soft_', 14, .16, .28, PINK + MAUVE[:1]), ('tubes_', 16, .09, .18, SPONGE + MAUVE[:1]), ('lobes_', 150, .035, .10, SPONGE + MAUVE + PINK + LEAF + LEAF), ('bush_', 220, .05, .13, PINK + OCHRE + LEAF + GREEN[:1])]
VV, FF, CC, o = [], [], [], 0
for name, cnt, a, b, cols in plan:
    (v, f, c), _ = bank[name]
    for q in range(cnt):
        x, z = R(-.5, .5) * TILE, R(-.5, .5) * TILE; k = R(a, b); yaw = R(0, TAU); body, tip = cols[rng.integers(len(cols))]; j = R(.65, 1.25)
        rot = np.array([[math.cos(yaw), 0, math.sin(yaw)], [0, 1, 0], [-math.sin(yaw), 0, math.cos(yaw)]]) @ np.array([[1, R(-.3, .3), 0], [0, 1, 0], [0, R(-.3, .3), 1]])
        y = H[int((x / TILE + .5) * n) % n, int((z / TILE + .5) * n) % n]
        w = v @ rot.T * k + [x, y - .03 * k, z]; col = (body + (tip - body) * .8 * (c[:, :1] ** .8)) * j * (1 - .8 * c[:, 2:] * (name in ('tubes_', 'barrel_')))
        for dx in (-1, 0, 1):
            for dz in (-1, 0, 1):
                if abs(x + dx * TILE) < TILE * .75 and abs(z + dz * TILE) < TILE * .75:
                    VV.append(w + [dx * TILE, 0, dz * TILE]); FF.append(f + o); CC.append(col); o += len(v)
build('life', np.concatenate(VV), np.concatenate(FF), np.concatenate(CC))
print('tris', sum(map(len, FF)))

cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; cam.ortho_scale = TILE; co = bpy.data.objects.new('c', cam); s.collection.objects.link(co); s.camera = co; co.location = (0, 0, 5)
s.render.resolution_x = s.render.resolution_y = RES; s.view_settings.view_transform = 'Raw'; s.render.image_settings.file_format = 'PNG'; s.render.image_settings.color_depth = '16'
s.cycles.use_denoising = False; s.cycles.max_bounces = 0
def shot(socket, name, samples):
    for l in list(em.inputs[0].links): nt.links.remove(l)
    nt.links.new(socket, em.inputs[0]); s.cycles.samples = samples; s.render.filepath = os.path.abspath(f'scratch/carpet_{name}.png'); bpy.ops.render.render(write_still=True)
for sock, name, smp in ((colr.outputs['Color'], 'c', 10), (nrm.outputs[0], 'n', 10), (aon.outputs['AO'], 'ao', 20)): shot(sock, name, smp)


load = lambda k: np.asarray(Image.open(f'scratch/carpet_{k}.png').convert('RGB'), float) / 255
c, nm, ao = load('c'), load('n') * 2 - 1, load('ao')[..., 0]
ao = gaussian_filter(ao, 0.7, mode='wrap'); lum = c.mean(-1, keepdims=True)
c = lum + (c - lum) * 0.86 # living colour, not paint
grain = gaussian_filter(rng.standard_normal((RES, RES)), 0.8, mode='wrap'); grain /= grain.std()
c = np.clip(c * (0.45 + 0.6 * ao[..., None]) * (1 + 0.10 * grain[..., None]), 0, 1)
srgb = np.where(c < 0.0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - 0.055)
flip = nm[..., 2] < 0; nm[flip] *= -1 # leaves seen from behind
nm = np.stack([gaussian_filter(nm[..., k], 0.6, mode='wrap') for k in range(3)], -1); nm /= np.linalg.norm(nm, axis=-1, keepdims=True)
save = lambda a, f, q: Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)).save(f, quality=q, method=6)
save(srgb, 'src/assets/deep/reef.webp', 72)
save(np.stack([nm[..., 0] * .5 + .5, nm[..., 1] * .5 + .5, ao], -1), 'src/assets/deep/reef_n.webp', 76)
