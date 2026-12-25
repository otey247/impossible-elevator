"""Turns the renders of sky.cpp into the files the floor ships.
python3 pack.py <renderDir> <W> <H> <assetDir>
clouds.webp   brightness of the cloud light, already weighted by cover; stored as log2(1 + 24 c) / LOG_MAX, the mean of the three channels
tint.webp     its colour, a quarter the size: how far each channel lies from that mean, / 0.7 + 0.5 (one channel large and three small take a third of the memory)
cover.webp    how much of the sky behind is hidden
light.webp    red: sunlight left in the low haze (shafts); green: glow of a flash inside the far storm;
              blue: how much of a cloud the haze in front lets through
gradient.bin  96 x 64 half floats, rgb: the clear sky by azimuth from the sun and sqrt(elevation)"""
import os
import sys
import numpy as np
from scipy.ndimage import gaussian_filter, zoom, median_filter
from PIL import Image

src, W, H, out = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4]
SUNK, LOG_MAX = 4.6, 7.0
raw = np.fromfile(src + '/clouds.f32', np.float32).reshape(H, W, 9)

def denoise(a, guide):
    """Path tracing noise: Open Image Denoise, as shipped inside Blender."""
    import bpy
    tmp = src + '/dn'; os.makedirs(tmp, exist_ok=True); bpy.ops.wm.read_factory_settings(use_empty=True)
    def img(n, x):
        i = bpy.data.images.new(n, W, H, alpha=False, float_buffer=True); i.colorspace_settings.name = 'Non-Color'
        i.pixels.foreach_set(np.concatenate([x[::-1], np.ones((H, W, 1), np.float32)], -1).ravel()); i.filepath_raw = f'{tmp}/{n}.exr'; i.file_format = 'OPEN_EXR'; i.save(); return i
    s = bpy.context.scene; s.render.engine = 'CYCLES'; s.cycles.samples = 1; s.render.compositor_device = 'CPU'; s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = W, H, 100; s.render.threads_mode = 'FIXED'; s.render.threads = 2
    t = bpy.data.node_groups.new('dn', 'CompositorNodeTree'); s.compositing_node_group = t
    a0, g0 = t.nodes.new('CompositorNodeImage'), t.nodes.new('CompositorNodeImage'); a0.image, g0.image = img('a', a), img('g', guide)
    d = t.nodes.new('CompositorNodeDenoise'); t.links.new(a0.outputs[0], d.inputs['Image']); t.links.new(g0.outputs[0], d.inputs['Albedo'])
    t.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor'); o = t.nodes.new('NodeGroupOutput'); t.links.new(d.outputs[0], o.inputs[0])
    s.render.image_settings.file_format = 'OPEN_EXR'; s.render.image_settings.color_depth = '32'; s.view_settings.view_transform = 'Raw'; s.render.filepath = tmp + '/out.exr'
    s.camera = bpy.data.objects.new('c', bpy.data.cameras.new('c')); s.collection.objects.link(s.camera); bpy.ops.render.render(write_still=True)
    r = bpy.data.images.load(tmp + '/out.exr'); r.colorspace_settings.name = 'Non-Color'; p = np.empty(W * H * 4, np.float32); r.pixels.foreach_get(p); return p.reshape(H, W, 4)[::-1, :, :3].copy()

def calm(x):
    """Pull single hot pixels down to their neighbours before denoising."""
    l = x.max(-1); m = median_filter(l, 3); return x * np.minimum(1, (m * 2.2 + .02) / np.maximum(l, 1e-6))[..., None]
cover = raw[..., 6]; guide = np.repeat(raw[..., 6:7], 3, -1)
cache = src + '/denoised.npy'
if os.path.exists(cache): sun, sky, cover = np.load(cache)
else:
    sun, sky = denoise(calm(raw[..., :3]), guide), denoise(calm(raw[..., 3:6]), guide); cover = denoise(np.repeat(cover[..., None], 3, -1), guide); np.save(cache, np.stack([sun, sky, cover]))
cover = np.clip(cover[..., 0], 0, 1)
# grade: hot light, cool shade
col = sun * SUNK * np.array([1.22, 1.06, 1.02]) + sky * SUNK * np.array([.70, .86, 1.34])
col = np.maximum(col, 0)
enc = np.clip(np.log2(1 + 24 * col) / LOG_MAX, 0, 1)
rng = np.random.default_rng(1)
lum = enc.mean(-1); weight = np.exp2(lum * LOG_MAX) - .98
small = lambda a: np.asarray(Image.fromarray(a.astype(np.float32), 'F').resize((W // 4, H // 4), Image.BOX))
tint = np.stack([small((enc[..., i] - lum) * weight) / small(weight) for i in range(3)], -1)
Image.fromarray(np.uint8(np.clip(lum * 255 + rng.random(lum.shape) * .9, 0, 255))).save(out + '/clouds.webp', quality=80, method=6)
Image.fromarray(np.uint8(np.clip(tint / .7 + .5, 0, 1) * 255 + .5)).save(out + '/tint.webp', quality=88, method=6)
Image.fromarray(np.uint8(np.clip(cover * 255 + .5, 0, 255))).save(out + '/cover.webp', quality=62, method=6)
sh = gaussian_filter(np.fromfile(src + '/shafts.f32', np.float32).reshape(90, 720), [.8, 1.1], mode=['nearest', 'wrap'])
b = np.fromfile(src + '/bolt.f32', np.float32).reshape(H // 3, W // 3); b = gaussian_filter(np.minimum(b, median_filter(b, 5) * 3 + 1e-3), 1.4)
LW, LH = W // 4, H // 4; up = lambda a: np.clip(zoom(a, (LH / a.shape[0], LW / a.shape[1]), order=1), 0, None)
b = up(b); print('flash peak', b.max()); L = np.zeros((LH, LW, 3)); L[..., 0] = up(sh); L[..., 1] = np.sqrt(b / b.max())
num = den = 0  # the haze is known only where there is cloud: spread it outward, ever wider
for sg, w in ((3, 1), (14, 1e-2), (60, 1e-4), (300, 1e-6)): num = num + w * gaussian_filter(raw[..., 7], sg, mode=['nearest', 'wrap']); den = den + w * gaussian_filter(raw[..., 6], sg, mode=['nearest', 'wrap'])
L[..., 2] = zoom(num / np.maximum(den, 1e-12), (LH / H, LW / W), order=1)
Image.fromarray(np.uint8(np.clip(L, 0, 1) * 255)).save(out + '/light.webp', quality=80, method=6)
np.fromfile('sky_in.f32', np.float32).astype(np.float16).tofile(out + '/gradient.bin')
print({f: os.path.getsize(f'{out}/{f}') for f in sorted(os.listdir(out))}, 'peak', col.max())
