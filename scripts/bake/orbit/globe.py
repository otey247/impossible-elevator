"""
Low Orbit: the whole Earth, for when it is seen from far enough away to be a marble. Same frame as the strip maps
(first axis along the ground track, second across it), so the two run into each other without a seam.
Top half: the ground by day. Bottom half: cloud in red, city lights in green.

    python3 scripts/bake/orbit/globe.py
"""
import os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import earth as e
from PIL import Image

w, h = 1024, 512
a = ((np.arange(w * 2) + 0.5) / (w * 2) * 360 - 180) * e.DEG
c = ((np.arange(h * 2) + 0.5) / (h * 2) * 180 - 90) * e.DEG
a, c = np.meshgrid(a, c)
up, fwd, right = e.frame(e.LAT, e.LON, e.HEAD)
p = (np.cos(c) * np.cos(a))[..., None] * up + (np.cos(c) * np.sin(a))[..., None] * fwd + np.sin(c)[..., None] * right
lon, lat = np.arctan2(p[..., 1], p[..., 0]), np.arcsin(np.clip(p[..., 2], -1, 1))

day = np.clip(e.sample(e.load('img/earth-blue-marble.jpg'), lon, lat, 1), 0, 1)
sea = np.clip((day[..., 2] - day[..., 0] * 1.05) * 5 + 0.1, 0, 1) * np.clip(2.2 - e.lum(day) * 5, 0, 1)
veg = (np.clip((day[..., 1] * 1.12 - day[..., 0]) * 9, 0, 1) * np.clip(1.2 - e.lum(day) * 2, 0, 1))[..., None]
land = day * (1 - veg) + day * np.array([0.72, 1.22, 0.70]) * veg
img = land * (1 - sea[..., None]) + np.array([0.030, 0.115, 0.24]) * sea[..., None]

cloud = np.asarray(Image.open(f'{e.SRC}/clouds/clouds.png').convert('RGBA'))[..., 3].astype(np.float32) / 255
cloud = np.clip(e.sample(cloud, lon, lat, 1), 0, 1)
night = e.load('img/earth-night.jpg')
glow = np.clip(night[..., 0] - night[..., 2] * 0.55 - 0.045, 0, 1) * 1.6
glow = np.sqrt(np.clip(e.sample(glow, lon, lat, 1), 0, 1)) * (1 - sea)

half = lambda m: e.resize(m, w, h, Image.BOX)
e.save('globe', np.concatenate([half(img), half(np.stack([cloud, glow, cloud * 0.5 + glow * 0.5], -1))]), 72)
