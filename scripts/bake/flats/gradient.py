"""The painted part of the sky: colour by angle from the sun and by height, in scene units (linear, 1 = bright white).
Writes sky_in.f32 (64 x 96 x 3, elevation 90*(j/63)^2, azimuth from the sun 0..180) for sky.cpp and pack.py."""
import sys
import numpy as np
from scipy.interpolate import PchipInterpolator

EL = [0, 2, 5, 10, 18, 30, 50, 90]
Z = (.0060, .0125, .055)
KNOTS = {
    0:   [(3.0, .78, .10), (2.4, .70, .12), (1.45, .52, .145), (.68, .310, .165), (.250, .158, .172), (.066, .078, .152), (.017, .036, .102), Z],
    25:  [(2.0, .50, .10), (1.65, .47, .12), (1.08, .385, .145), (.56, .262, .172), (.215, .142, .172), (.058, .073, .148), (.016, .035, .100), Z],
    55:  [(.92, .250, .12), (.90, .255, .135), (.70, .260, .155), (.42, .202, .178), (.160, .114, .166), (.044, .061, .135), (.0135, .030, .092), Z],
    95:  [(.36, .160, .170), (.46, .188, .180), (.49, .222, .195), (.32, .175, .205), (.118, .096, .170), (.032, .050, .124), (.0115, .026, .083), Z],
    135: [(.085, .094, .165), (.145, .110, .178), (.33, .160, .190), (.29, .152, .195), (.100, .082, .156), (.024, .040, .106), (.0090, .0210, .070), Z],
    180: [(.042, .066, .138), (.062, .075, .150), (.19, .108, .168), (.29, .145, .188), (.102, .078, .146), (.020, .033, .093), (.0078, .0180, .063), Z],
}
az = np.array(list(KNOTS)); k = np.log(np.array(list(KNOTS.values())))            # az, el, rgb
x = np.linspace(0, 180, 96); y = np.linspace(0, 1, 64)                              # y = sqrt(el / 90)
a = PchipInterpolator(np.sqrt(np.array(EL) / 90), k, axis=1)(y)                     # az, 64, rgb
# even in azimuth at both ends, so there is no crease through the sun
aa = np.concatenate([-az[1:][::-1], az, 360 - az[:-1][::-1]]); ka = np.concatenate([a[1:][::-1], a, a[:-1][::-1]])
g = np.exp(PchipInterpolator(aa, ka, axis=0)(x)).transpose(1, 0, 2)
g.astype(np.float32).tofile(sys.argv[1] + '/sky_in.f32')
