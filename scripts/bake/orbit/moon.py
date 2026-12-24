"""Near side of the Moon as a disc, from NASA's global map. python3 scripts/bake/orbit/moon.py"""
import os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import earth as e
from PIL import Image
src = np.asarray(Image.open('/tmp/npm/node_modules/globe.gl/example/moon-landing-sites/lunar_surface.jpg').convert('L').resize((2048, 1024), Image.LANCZOS)).astype(np.float32) / 255
n = 256
y, x = np.mgrid[0:n, 0:n]; x, y = (x + 0.5) / n * 2 - 1, 1 - (y + 0.5) / n * 2
r = np.hypot(x, y); s = np.where(r > 1, 1 / np.maximum(r, 1e-6), 1); x, y = x * s, y * s
z = np.sqrt(np.clip(1 - x * x - y * y, 0, 1))
e.save('moon', e.sample(src, np.arctan2(x, z), np.arcsin(np.clip(y, -1, 1)), 1), 80)
