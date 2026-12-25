"""
Floor 12: the inside of the elevator car behind the sky, lit by its own lamps in Cycles.

car.mjs first writes the visitor's own car to scratch/orbit/car. Each of its six faces is then drawn straight on,
and the shader (src/floors/orbit/car.js) puts the pictures back on the walls of a box, so every edge moves against
every other as it should. Handrails throw their shadows here, but are drawn by the shader.

    python3 scripts/bake/orbit/car.py           writes src/assets/orbit/car.webp
"""
import json, os, sys
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '../../../src/assets/orbit')
TMP = os.path.abspath(os.path.join(os.environ.get('BAKE_TMP', 'scratch/orbit'), 'car'))
W, D, H = 1.9, 2.2, 2.45
S = 512  # pixels for each face
# name, where the camera looks, which way is up in the picture, size of the face
FACES = [('left', (-1, 0, 0), (0, 1, 0), (D, H)), ('right', (1, 0, 0), (0, 1, 0), (D, H)), ('back', (0, 0, 1), (0, 1, 0), (W, H)),
         ('front', (0, 0, -1), (0, 1, 0), (W, H)), ('floor', (0, -1, 0), (0, 0, -1), (W, D)), ('ceiling', (0, 1, 0), (0, 0, -1), (W, D))]


def build(bpy):
    car = json.load(open(f'{TMP}/car.json'))
    images = {}

    def material(key, m):
        mat = bpy.data.materials.new(key); mat.use_nodes = True
        t = mat.node_tree; n, l = t.nodes, t.links; n.clear()
        out = n.new('ShaderNodeOutputMaterial'); b = n.new('ShaderNodeBsdfPrincipled')
        l.new(b.outputs[0], out.inputs[0])

        def tex(p, data):
            if p['id'] not in images: images[p['id']] = bpy.data.images.load(f"{TMP}/{p['id']}.png")
            i = n.new('ShaderNodeTexImage'); i.image = images[p['id']].copy() if data else images[p['id']]
            i.image.colorspace_settings.name = 'Non-Color' if data else 'sRGB'
            uv, k = n.new('ShaderNodeUVMap'), n.new('ShaderNodeMapping'); uv.uv_map = 'uv'
            k.inputs['Scale'].default_value = (*p['repeat'], 1); l.new(uv.outputs[0], k.inputs[0]); l.new(k.outputs[0], i.inputs[0])
            return i
        colour = (*[min(1, c) for c in m['color']], 1)
        b.inputs['Base Color'].default_value = colour
        b.inputs['Metallic'].default_value = m['metalness']; b.inputs['Roughness'].default_value = min(1, m['roughness'])
        glow, k = m['emissive'], 0
        if m['map']:
            i = tex(m['map'], False); mul = n.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'; mul.inputs['Factor'].default_value = 1
            l.new(i.outputs[0], mul.inputs[6]); mul.inputs[7].default_value = colour; l.new(mul.outputs[2], b.inputs['Base Color'])
            if m['basic']: l.new(i.outputs[0], b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = m['color'][0]; b.inputs['Base Color'].default_value = (0, 0, 0, 1)
            if m['transparent']: l.new(i.outputs[1], b.inputs['Alpha'])
        elif m['transparent']: b.inputs['Alpha'].default_value = m['opacity']
        if 0.3 < m['coat'] < 0.4: b.inputs['Roughness'].default_value = 1; b.inputs['Specular IOR Level'].default_value = 0  # the polished floor: its reflections move with the eye, so the shader adds them
        elif m['rough']:
            i = tex(m['rough'], True); mul = n.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'; mul.use_clamp = True
            l.new(i.outputs[0], mul.inputs[0]); mul.inputs[1].default_value = m['roughness']; l.new(mul.outputs[0], b.inputs['Roughness'])
        if max(glow) > 0:
            # the ceiling panel does the work of the lamps the live car adds to it; the slits between the panels only glow
            k = 9.0 if glow[0] < 1.6 and glow[1] > 1.2 else 1.6 if glow[0] > 3 else 0.35
            b.inputs['Emission Color'].default_value = (*glow, 1); b.inputs['Emission Strength'].default_value = k
        return mat
    mats = {k: material(k, m) for k, m in car['materials'].items()}
    for i, o in enumerate(car['meshes']):
        p = np.array(o['position'], np.float32).reshape(-1, 3); M = np.array(o['matrix']).reshape(4, 4).T
        p = p @ M[:3, :3].T + M[:3, 3]
        f = np.array(o['index'] if o['index'] else range(len(p))).reshape(-1, 3)
        me = bpy.data.meshes.new(f'm{i}'); me.from_pydata(p.tolist(), [], f.tolist())
        if o['uv']:
            uv = np.array(o['uv'], np.float32).reshape(-1, 2)[f.ravel()]
            me.uv_layers.new(name='uv').data.foreach_set('uv', uv.ravel())
        me.materials.append(mats[o['material']]); me.update()
        ob = bpy.data.objects.new(o['name'] or f'm{i}', me); bpy.context.collection.objects.link(ob)
        size = p.max(0) - p.min(0)
        if 1.4 < size.max() < 2.0 and np.sort(size)[1] < 0.04 and 0.88 < p[:, 1].mean() < 0.96: ob.visible_camera = False  # handrails


def render():
    import bpy
    from mathutils import Matrix, Vector
    bpy.ops.wm.read_factory_settings(use_empty=True)
    build(bpy)
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; c = sc.cycles
    c.device = 'CPU'; c.samples = int(os.environ.get('SAMPLES', 96)); c.use_denoising = True; c.max_bounces = 10; c.diffuse_bounces = 8; c.sample_clamp_indirect = 6
    sc.render.threads_mode = 'FIXED'; sc.render.threads = int(os.environ.get('THREADS', 4))
    sc.world = bpy.data.worlds.new('night'); sc.world.color = (0, 0, 0); sc.view_settings.view_transform = 'Raw'
    sc.render.image_settings.file_format = 'OPEN_EXR'; sc.render.image_settings.color_depth = '16'
    for name, look, up, (w, h) in FACES:
        cam = bpy.data.cameras.new(name); cam.type = 'ORTHO'; cam.ortho_scale = max(w, h); cam.clip_start = 0.001
        ob = bpy.data.objects.new(name, cam); sc.collection.objects.link(ob); sc.camera = ob
        z, y = -Vector(look), Vector(up); x = y.cross(z)
        at = Vector((0, H / 2, D / 2)) + Vector(look) * {'back': 0.9, 'front': 0.8, 'floor': 1.0, 'ceiling': 1.0}.get(name, 0.7)
        ob.matrix_world = Matrix((x, y, z)).transposed().to_4x4(); ob.matrix_world.translation = at
        sc.render.resolution_y = 640; sc.render.resolution_x = round(640 * w / h)
        sc.render.filepath = f'{TMP}/{name}.exr'
        bpy.ops.render.render(write_still=True)
        im = bpy.data.images.load(sc.render.filepath); a = np.empty(im.size[0] * im.size[1] * 4, np.float32); im.pixels.foreach_get(a)
        np.save(f'{TMP}/{name}.npy', a.reshape(im.size[1], im.size[0], 4)[::-1, :, :3])


def pack():
    sheet = np.zeros((S * 2, S * 3, 3), np.float32)
    for i, (name, *_ ) in enumerate(FACES):
        a = np.load(f'{TMP}/{name}.npy')
        a = np.stack([np.asarray(Image.fromarray(a[..., k]).resize((S, S), Image.LANCZOS)) for k in range(3)], -1)
        y, x = divmod(i, 3); sheet[y * S:(y + 1) * S, x * S:(x + 1) * S] = a
    lit = np.percentile(sheet[:S, :S].mean(-1), 90); sheet = np.clip(sheet * float(os.environ.get('GAIN', 0.30 / lit)), 0, None)
    sheet = np.where(sheet < 0.6, sheet, 0.6 + 0.4 * (1 - np.exp(-(sheet - 0.6) / 0.4)))  # lamps and their highlights keep some shape
    img = np.where(sheet <= 0.0031308, sheet * 12.92, 1.055 * np.maximum(sheet, 1e-6) ** (1 / 2.4) - 0.055)
    p = f'{OUT}/car.webp'
    Image.fromarray((np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8)).save(p, quality=84, method=6)
    print('car', os.path.getsize(p) // 1024, 'KB')


if __name__ == '__main__':
    if 'pack' not in sys.argv: render()
    pack()
