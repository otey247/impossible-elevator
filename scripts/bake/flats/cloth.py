"""A square linen cloth dropped over a round table, simulated in Blender.
PYTHONPATH=/tmp/bpyenv python3 cloth.py <cloth.bin>   -> (N+1)^2 int16 xyz (y up, metres / 32767), row by row"""
import math
import sys
import numpy as np
import bpy

N, SIDE, R, TOP = 60, 1.42, 0.46, 0.745
bpy.ops.wm.read_factory_settings(use_empty=True)
s = bpy.context.scene; s.frame_start, s.frame_end = 1, 130
bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=R, depth=.04, location=(0, 0, TOP - .02)); t = bpy.context.object
b = t.modifiers.new('b', 'BEVEL'); b.width = .008; b.segments = 3
t.modifiers.new('c', 'COLLISION'); t.collision.thickness_outer = .004; t.collision.cloth_friction = 18
bpy.ops.mesh.primitive_grid_add(x_subdivisions=N, y_subdivisions=N, size=SIDE, location=(.02, -.015, TOP + .03), rotation=(0, 0, math.radians(9))); c = bpy.context.object
v = np.empty(len(c.data.vertices) * 3); c.data.vertices.foreach_get('co', v); v = v.reshape(-1, 3); rng = np.random.default_rng(2)
v[:, 2] += .004 * np.sin(v[:, 0] * 21 + 1) * np.sin(v[:, 1] * 17) + rng.normal(0, .0008, len(v)); c.data.vertices.foreach_set('co', v.ravel())
m = c.modifiers.new('cloth', 'CLOTH'); q = m.settings; q.quality = 8; q.mass = .16; q.tension_stiffness = q.compression_stiffness = 22; q.shear_stiffness = 9; q.bending_stiffness = .12; q.air_damping = 1.6
m.collision_settings.distance_min = .004; m.collision_settings.use_self_collision = True; m.collision_settings.self_distance_min = .004; m.collision_settings.collision_quality = 4; m.point_cache.frame_end = 130
for f in range(1, 131): s.frame_set(f)
e = c.evaluated_get(bpy.context.evaluated_depsgraph_get()); p = np.empty(len(e.data.vertices) * 3); e.data.vertices.foreach_get('co', p); p = p.reshape(-1, 3) @ np.array(c.matrix_world)[:3, :3].T + np.array(c.matrix_world)[:3, 3]
g = p.reshape(N + 1, N + 1, 3) if len(p) == (N + 1) ** 2 else exit(f'unexpected {len(p)}')
out = np.stack([g[..., 0], g[..., 2], -g[..., 1]], -1); print('y', out[..., 1].min(), out[..., 1].max(), 'r', np.hypot(out[..., 0], out[..., 2]).max())
np.int16(np.round(out * 32767 / 1.0)).tofile(sys.argv[1])
