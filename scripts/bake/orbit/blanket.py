"""
Thermal blankets. Quilted white fabric is simulated as cloth: four panels, each cut a little larger than
the frame it is sewn to, buckle against their seams and buttons. Foil is creased by folding a sheet
again and again. Normals in red and green, cavities in blue.

    PYTHONPATH=/tmp/bpyenv python3 scripts/bake/orbit/blanket.py <quilt|foil>
"""
import os, sys
import numpy as np
from scipy import ndimage as ndi
from scipy.interpolate import griddata
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import earth as e


def panel(seed, n=110, size=1.0):
    cache = f'{e.TMP}/panel{seed}.npy'
    if os.path.exists(cache): return np.load(cache)
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True)
    rng = np.random.default_rng(seed)
    g = np.linspace(-size / 2, size / 2, n)
    X, Y = np.meshgrid(g, g)
    Z = 0.012 * np.cos(X * np.pi / size) * np.cos(Y * np.pi / size) + rng.normal(0, 0.0006, X.shape)
    rim = (np.abs(X) > size / 2 - 1e-4) | (np.abs(Y) > size / 2 - 1e-4)
    for bx, by in [(-1, -1), (1, -1), (-1, 1), (1, 1)]:  # buttons
        rim |= np.hypot(X - bx * size * 0.235 - rng.normal(0, .012), Y - by * size * 0.235 - rng.normal(0, .012)) < size / n * 1.3
    Z[rim] = 0
    me = bpy.data.meshes.new('p')
    faces = [(j * n + i, j * n + i + 1, (j + 1) * n + i + 1, (j + 1) * n + i) for j in range(n - 1) for i in range(n - 1)]
    me.from_pydata(np.stack([X, Y, Z], -1).reshape(-1, 3).tolist(), [], faces)
    ob = bpy.data.objects.new('p', me); bpy.context.scene.collection.objects.link(ob)
    vg = ob.vertex_groups.new(name='pin'); vg.add(np.nonzero(rim.ravel())[0].tolist(), 1.0, 'REPLACE')
    m = ob.modifiers.new('c', 'CLOTH'); s = m.settings
    s.quality = 8; s.mass = 0.12; s.air_damping = 2
    s.tension_stiffness = s.compression_stiffness = 22; s.shear_stiffness = 14; s.bending_stiffness = 0.12
    s.vertex_group_mass = 'pin'; s.shrink_min = -0.055
    s.use_pressure = True; s.uniform_pressure_force = 0.9
    s.effector_weights.gravity = 0
    m.collision_settings.use_collision = False
    sc = bpy.context.scene
    m.point_cache.frame_end = 45
    for f in range(1, 46): sc.frame_set(f)
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
    co = np.zeros(len(ev.vertices) * 3, np.float32); ev.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    q = (np.arange(512) + 0.5) / 512 * size - size / 2
    qx, qy = np.meshgrid(q, q)
    h = griddata(co[:, :2], co[:, 2], (qx, qy), method='cubic', fill_value=0)
    print('panel', seed, h.min(), h.max(), flush=True)
    np.save(cache, h.astype(np.float32))
    return h.astype(np.float32)


def pack(h, px, strength, cavity):
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / 2 / px; gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) / 2 / px
    n = np.stack([-gx * strength, gy * strength, np.ones_like(h)], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True)
    c = sum(ndi.gaussian_filter(h, s, mode='wrap') - h for s in (4, 12, 28)) / px
    return np.dstack([n[..., 0] * 0.5 + 0.5, n[..., 1] * 0.5 + 0.5, np.clip(0.92 - np.clip(c * cavity, -0.08, 1), 0, 1)])


def quilt():
    h = np.block([[panel(1), panel(2)], [panel(3), panel(4)]])
    N = 1024; px = 2.0 / N
    y, x = np.mgrid[0:N, 0:N]
    d = np.minimum(np.minimum(x % 512, 511 - x % 512), np.minimum(y % 512, 511 - y % 512)) + 0.5
    tape = 1 - np.clip((d - 9) / 2, 0, 1)                      # bound edges, two rows of stitches
    h = h * np.clip((d - 9) / 14, 0, 1) ** 0.5 + tape * 0.0030
    run = np.where(np.minimum(x % 512, 511 - x % 512) < np.minimum(y % 512, 511 - y % 512), y, x)
    stitch = (np.abs(d - 5) < 1.0) * ((run // 5) % 2)
    h -= stitch * 0.0012
    weave = (np.sin(x * np.pi * 2 / 4) * np.sin(y * np.pi * 2 / 4)) * 0.00006
    np.save(f'{e.TMP}/quilt.npy', h)
    e.save('quilt', pack(h + weave, px, 0.9, 0.018 * 1.6), 82)


def foil():
    N = 1024; rng = np.random.default_rng(4)
    y, x = np.mgrid[0:N, 0:N] / N
    h = np.zeros((N, N), np.float32)
    # facets: distance to random points, kept periodic, folded along the edges between cells
    for cells, amp in [(5, 1.0), (11, 0.62), (23, 0.36), (47, 0.17)]:
        p = (np.stack(np.meshgrid(np.arange(cells), np.arange(cells)), -1).reshape(-1, 2) + rng.random((cells * cells, 2))) / cells
        tree = e.cKDTree(p, boxsize=1.0)
        wx, wy = (x + 0.012 * np.sin(y * 2 * np.pi * 3 + cells)) % 1, (y + 0.012 * np.sin(x * 2 * np.pi * 4 + cells)) % 1
        d, i = tree.query(np.stack([wx.ravel(), wy.ravel()], -1), k=2)
        t = rng.normal(0, 1, (cells * cells, 2)); off = rng.normal(0, 0.35, cells * cells)
        dv = np.stack([wx.ravel(), wy.ravel()], -1)[:, None] - p[i]; dv -= np.round(dv)
        plane = (dv * t[i]).sum(-1) * cells + off[i]
        k = np.clip((d[:, 1] - d[:, 0]) * cells * 9, 0, 1)                         # neighbouring facets meet in a crease
        h += amp / cells * (plane[:, 0] * (0.5 + 0.5 * k) + plane[:, 1] * (0.5 - 0.5 * k)).reshape(N, N).astype(np.float32)
    h = ndi.gaussian_filter(h, 0.8, mode='wrap')
    m = pack(h, 1 / N, 0.42, 0.0045)
    e.save('foil', (m[::2, ::2] + m[1::2, ::2] + m[::2, 1::2] + m[1::2, 1::2]) / 4, 84)


if __name__ == '__main__':
    for step in sys.argv[1:] or ['quilt', 'foil']: globals()[step]()
