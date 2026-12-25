"""Shared helpers for the textures of floor -3."""
import os
import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../..'))
OUT = os.path.join(ROOT, 'src/assets/abandoned')


def spectral(h, w, seed, beta=1.0, lo=1.0, hi=None, ax=1.0, ay=1.0):
    """Seamless noise, mean 0 and deviation 1: power falls with frequency^beta between lo and hi cycles per tile.
    ax, ay stretch it: ax=8 squeezes the detail eight times finer across than along."""
    rng = np.random.default_rng(seed)
    fy = np.fft.fftfreq(h)[:, None] * h / ay
    fx = np.fft.rfftfreq(w)[None, :] * w / ax
    f = np.hypot(fx, fy)
    a = np.where(f >= lo * 0.999, 1.0 / np.maximum(f, 1e-6) ** beta, 0.0)
    if hi:
        a = a * np.exp(-((f / hi) ** 4))
    n = np.fft.irfft2(np.fft.rfft2(rng.standard_normal((h, w))) * a, s=(h, w))
    return (n - n.mean()) / n.std()


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def grey(a):
    return np.clip(a * 255 + 0.5, 0, 255).astype(np.uint8)
