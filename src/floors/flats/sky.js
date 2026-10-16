import * as THREE from 'three';
import { clipShader } from '../common.js';
import { mulberry32, GLSL_NOISE, Simplex } from '../../core/noise.js';

/*
 * Blue hour over the salt flat. Everything in the sky is a function of view direction and is
 * mirror-symmetric about the horizon (the water reflects it perfectly): gradient, Earth's shadow and
 * Belt of Venus, cirrus, stars, a thin crescent moon, a baked range of towering cumulonimbus and
 * the distant mountains.
 */

const D2R = Math.PI / 180;
export const dirAzEl = (azDeg, elDeg) => {
  const a = azDeg * D2R, e = elDeg * D2R;
  return new THREE.Vector3(Math.cos(e) * Math.sin(a), Math.sin(e), -Math.cos(e) * Math.cos(a));
};
// az 0 = straight out of the elevator (-z), +90 = right (+x)
export const SUN = dirAzEl(122, -4.5); // just set, behind and to the right of the hero view
export const MOON = dirAzEl(80, 19); // a young crescent, high to the left of the set sun
export const GLOW = dirAzEl(122, 2.5); // where the warm light comes from

const CLOUD_EL = 28; // texture covers elevation 0..28 deg, azimuth -180..180
const CLOUD_PX = 10; // texels per degree

const GRADIENT_SRC = /* glsl */`
// plain twilight gradient (no clouds / stars), for any direction above the horizon (h = elevation sine)
vec3 NAME(vec2 hz, float h){
  vec2 sz = SUNXZ;
  float cs = dot(hz, sz);             // 1 toward the sunset, -1 opposite
  float ts = cs * 0.5 + 0.5;
  vec3 zen = vec3(0.005, 0.011, 0.055);
  vec3 horAnti = vec3(0.075, 0.07, 0.15);
  vec3 horSide = vec3(0.26, 0.12, 0.21);
  vec3 horSun = vec3(0.8, 0.32, 0.13);
  vec3 hor = mix(horAnti, horSide, smoothstep(0.05, 0.6, ts));
  hor = mix(hor, horSun, smoothstep(0.55, 1.0, ts));
  float hh = max(h, 0.0);
  // the horizon glow hugs the horizon toward the sunset and climbs higher opposite it
  vec3 col = mix(zen, hor, exp(-hh * mix(3.4, 7.0, ts)) * (1.0 - smoothstep(0.75, 1.0, hh)));
  // mid-sky blue and the purple twilight arch over the sunset
  col = mix(col, vec3(0.022, 0.04, 0.15), smoothstep(0.12, 0.45, hh) * (1.0 - smoothstep(0.45, 0.95, hh)) * 0.7 * (1.0 - ts * 0.8));
  col += vec3(0.1, 0.03, 0.12) * smoothstep(0.08, 0.28, hh) * (1.0 - smoothstep(0.3, 0.7, hh)) * pow(max(cs, 0.0), 1.5);
  // afterglow
  col += vec3(0.8, 0.3, 0.09) * pow(max(cs, 0.0), 7.0) * exp(-hh * 10.0);
  col += vec3(0.5, 0.21, 0.07) * pow(max(cs, 0.0), 2.0) * exp(-hh * 38.0);
  // Belt of Venus above the Earth's shadow, opposite the sun (wraps around faintly)
  float anti = smoothstep(-0.2, -0.95, cs) * 0.75 + 0.25 * (1.0 - ts);
  float belt = smoothstep(0.025, 0.075, hh) * (1.0 - smoothstep(0.1, 0.27, hh));
  col = mix(col, vec3(0.34, 0.15, 0.21), belt * anti * 0.8);
  float shadow = (1.0 - smoothstep(0.012, 0.065, hh)) * smoothstep(0.0, 0.8, -cs);
  col = mix(col, vec3(0.05, 0.06, 0.13), shadow * 0.85);
  return col;
}

`;
const gradientGLSL = (name, sunXZ) => GRADIENT_SRC.replace('NAME', name).replace('SUNXZ', sunXZ);

/*
 * Image-based light for every lit material on the floor, evaluated analytically (no PMREM pass):
 * the gradient sky above and its reflection below, plus the bright band of cloud ahead.
 */
export const FL_ENV_GLSL = gradientGLSL('flEnvGradient', `vec2(${(SUN.x / Math.hypot(SUN.x, SUN.z)).toFixed(5)}, ${(SUN.z / Math.hypot(SUN.x, SUN.z)).toFixed(5)})`) + /* glsl */`
vec3 flEnv(vec3 d){
  float h = abs(d.y);
  vec2 hz = normalize(d.xz + vec2(1e-5));
  vec3 c = flEnvGradient(hz, h);
  // the cloud range ahead (az -110..90): pink-lit masses between 1 and 20 degrees
  float az = atan(hz.x, -hz.y);
  float band = smoothstep(-1.95, -1.5, az) * (1.0 - smoothstep(1.3, 1.65, az)) * smoothstep(0.0, 0.05, h) * (1.0 - smoothstep(0.2, 0.36, h));
  return c + vec3(0.32, 0.17, 0.2) * band;
}
vec3 flEnvDiffuse(vec3 n){
  vec2 hz = normalize(n.xz + vec2(1e-5));
  float side = length(n.xz);
  return mix(vec3(0.045, 0.045, 0.11), flEnv(vec3(hz.x, 0.2, hz.y)) * 0.8, side * 0.65);
}
`;

export const SKY_GLSL = /* glsl */`
uniform sampler2D uClouds;
uniform vec3 uSun, uMoon;
uniform float uTime;
float fl_hash1(float n){ return fract(sin(n) * 43758.5453123); }
float fl_hash3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float fl_vn1(float x){ float i = floor(x), f = fract(x); float u = f * f * (3.0 - 2.0 * f); return mix(fl_hash1(i), fl_hash1(i + 1.0), u); }
${gradientGLSL('flGradient', 'normalize(uSun.xz)')}

// smooth (B-spline) sampling of the cloud bake: four bilinear taps, hides the texel grid up close
vec4 flCloudTex(vec2 uv){
  const vec2 ts = vec2(${360 * CLOUD_PX}.0, ${CLOUD_EL * CLOUD_PX}.0);
  vec2 st = uv * ts - 0.5;
  vec2 i = floor(st), f = st - i;
  vec2 f2 = f * f, f3 = f2 * f;
  vec2 w0 = (1.0 - 3.0 * f + 3.0 * f2 - f3) / 6.0, w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
  vec2 w2 = (1.0 + 3.0 * f + 3.0 * f2 - 3.0 * f3) / 6.0, w3 = f3 / 6.0;
  vec2 g0 = w0 + w1, g1 = w2 + w3;
  vec2 p0 = (i - 0.5 + w1 / g0) / ts, p1 = (i + 1.5 + w3 / g1) / ts;
  return g0.y * (g0.x * texture2D(uClouds, p0) + g1.x * texture2D(uClouds, vec2(p1.x, p0.y)))
       + g1.y * (g0.x * texture2D(uClouds, vec2(p0.x, p1.y)) + g1.x * texture2D(uClouds, p1));
}

float flRidge(float az, out float near){
  // far range: low, hazy, nearly all the way round with gaps
  float x = az * 9.0;
  float n = fl_vn1(x) * 0.52 + fl_vn1(x * 2.3 + 7.0) * 0.27 + fl_vn1(x * 5.1 + 3.0) * 0.13 + fl_vn1(x * 11.7 + 1.0) * 0.08;
  float mask = smoothstep(0.25, 0.45, fl_vn1(az * 2.2 + 4.0)) * (1.0 - smoothstep(2.6, 3.05, abs(az)));
  float far = (0.12 + n * 0.75) * mask;
  // nearer foothills on the left and right of the cloud range
  float m2 = smoothstep(0.4, 0.75, abs(az)) * (1.0 - smoothstep(1.6, 2.1, abs(az)));
  float n2 = fl_vn1(az * 16.0 + 11.0) * 0.6 + fl_vn1(az * 37.0) * 0.3 + fl_vn1(az * 83.0 + 5.0) * 0.1;
  near = (0.25 + n2 * 1.15) * m2;
  return far;
}

vec3 flSky(vec3 d){
  vec3 dd = d; dd.y = abs(dd.y); // the floor of the sky
  float h = dd.y;
  vec2 hz = normalize(dd.xz + vec2(1e-6));
  vec3 col = flGradient(hz, h);
  float cs = dot(hz, normalize(uSun.xz));

  // first stars
#ifndef FL_NO_DERIV
  {
    vec3 p = dd * 260.0;
    vec3 c = floor(p);
    float hs = fl_hash3(c);
    float vis = smoothstep(0.12, 0.42, h) * (1.0 - smoothstep(-0.2, 0.9, cs) * 0.75);
    if (hs > 0.972 && vis > 0.0) {
      vec3 sp = vec3(fl_hash3(c + 3.1), fl_hash3(c + 7.7), fl_hash3(c + 1.9)) * 0.5 + 0.25;
      float dist = length(fract(p) - sp);
      float px = max(fwidth(p.x), 0.02);
      float rad = max(0.06, px * 0.9);
      float mag = pow((hs - 0.972) / 0.028, 2.5);
      float tw = 0.75 + 0.25 * sin(uTime * (2.0 + hs * 9.0) + hs * 100.0);
      col += vec3(1.0, 0.95, 0.9) * mix(0.25, 4.0, mag) * smoothstep(rad, 0.0, dist) * (0.06 / rad) * vis * tw;
    }
  }
#endif
  // thin high cirrus catching the afterglow
  {
    vec2 q = dd.xz / (h + 0.06) * 0.55;
    float c1 = snoise(vec3(q.x * 0.22 + 3.0, q.y * 1.3, 0.3 + uTime * 0.004));
    float c2 = snoise(vec3(q.x * 0.5, q.y * 6.5 + 1.7, 1.1 + uTime * 0.006));
    float c3 = snoise(vec3(q.x * 1.4 + 5.0, q.y * 16.0, 2.3));
    float ci = smoothstep(0.32, 0.95, c1 * 0.7 + c2 * 0.3 + c3 * 0.12) * smoothstep(0.07, 0.2, h) * (1.0 - smoothstep(0.5, 0.9, h));
    vec3 cc = mix(vec3(0.12, 0.07, 0.14), vec3(0.9, 0.34, 0.17), pow(cs * 0.5 + 0.5, 3.0));
    col = mix(col, cc, ci * 0.32);
  }
  // crescent moon with earthshine (drawn a little larger than life, as through a long lens)
  {
    float md = dot(dd, uMoon);
    float mr = 0.0125;
    if (md > 0.99) {
      vec3 mx = normalize(cross(vec3(0.0, 1.0, 0.0), uMoon));
      vec3 my = cross(uMoon, mx);
      vec2 q = vec2(dot(dd, mx), dot(dd, my)) / mr;
      float r2 = dot(q, q);
      col += vec3(1.0, 0.8, 0.65) * 0.035 * exp(-sqrt(r2) * 0.45); // faint glow
      if (r2 < 1.0) {
        // the visible hemisphere faces the viewer (normal toward -uMoon); the sky's own light lies in front of the disc
        vec3 n = -uMoon * sqrt(1.0 - r2) + mx * q.x + my * q.y;
        float lit = smoothstep(-0.02, 0.1, dot(n, uSun));
        float edge = smoothstep(1.0, 0.86, r2);
        float mare = 0.8 + 0.2 * fl_vn1(q.x * 3.0 + q.y * 5.0 + 2.0);
        col += (vec3(0.012, 0.014, 0.022) + vec3(2.6, 2.3, 1.9) * lit * mare) * edge;
      }
    }
  }
  // the cumulonimbus range (baked lighting terms, coloured here)
  float az = atan(dd.x, -dd.z);
  float el = asin(clamp(h, 0.0, 1.0));
  {
    vec2 uv = vec2(az / 6.2831853 + 0.5, el / ${(CLOUD_EL * D2R).toFixed(6)});
    if (uv.y < 1.0) {
      vec4 c = flCloudTex(uv);
      if (c.a > 0.002) {
        float lit = c.r, amb = c.g, rim = c.b;
        float hgt = el / 0.4;
        // sunlight reddened by its long path under the horizon: rose low on the towers, peach-gold up high
        vec3 sunCol = mix(vec3(1.0, 0.3, 0.34), vec3(1.2, 0.62, 0.4), smoothstep(0.09, 0.26, el));
        sunCol = mix(sunCol, sunCol * vec3(1.0, 1.08, 1.12), smoothstep(0.5, 1.0, lit));
        vec3 ambC = mix(vec3(0.028, 0.03, 0.075), vec3(0.1, 0.095, 0.2), amb) * (0.85 + 0.5 * hgt);
        vec3 cc = ambC + sunCol * lit * 0.95 + vec3(1.4, 0.6, 0.4) * rim * 0.6;
        // atmospheric haze toward the horizon
        cc = mix(cc, flGradient(hz, 0.02), 0.35 * exp(-el * 22.0));
        col = mix(col, cc, c.a);
      }
    }
  }
  // distant mountains on the horizon
  {
    float near;
    float far = flRidge(az, near) * 0.0175; // degrees -> radians-ish
    float nearR = near * 0.0175;
#ifdef FL_NO_DERIV
    float fw = 0.0004;
#else
    float fw = fwidth(el) * 1.2 + 1e-5;
#endif
    vec3 hor = flGradient(hz, 0.0);
    vec3 farC = mix(hor * 0.55, vec3(0.1, 0.09, 0.2), 0.35);
    farC += vec3(0.25, 0.1, 0.12) * smoothstep(-0.2, -0.9, cs) * smoothstep(far * 0.5, far, el) * 0.4; // alpenglow on the far peaks
    col = mix(col, farC, smoothstep(far + fw, far - fw, el));
    vec3 nearC = mix(hor * 0.28, vec3(0.04, 0.035, 0.08), 0.5);
    col = mix(col, nearC, smoothstep(nearR + fw, nearR - fw, el));
  }
  return col;
}
`;

/* ------------------------------------------------------------------ */
/* Cloud bake: union of spherical puffs as a height field, lit on the CPU */
/* ------------------------------------------------------------------ */

function valueNoise(seed) {
  const N = 256, g = new Float32Array(N * N), r = mulberry32(seed);
  for (let i = 0; i < N * N; i++) g[i] = r();
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const fx = x - xi, fy = y - yi;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const x0 = xi & 255, y0 = yi & 255, x1 = (x0 + 1) & 255, y1 = (y0 + 1) & 255;
    const a = g[y0 * N + x0], b = g[y0 * N + x1], c = g[y1 * N + x0], d = g[y1 * N + x1];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}

export function bakeClouds() {
  const PX = CLOUD_PX;
  let W = 360 * PX, H = CLOUD_EL * PX;
  const rnd = mulberry32(1909);
  const puffs = []; // x, y (px), r (px), z (depth, px)

  const azToX = (az) => (az + 180) * PX;
  // cauliflower detail: medium puffs bulging out of a parent along a direction, small ones on those
  function detail(p, dir, spreadAng, count, depth = 2) {
    for (let k = 0; k < count; k++) {
      const a = dir + (rnd() - 0.5) * spreadAng;
      const r = p.r * (0.34 + rnd() * 0.18);
      const d = p.r * (0.7 + rnd() * 0.14);
      if (r < 1.6) continue; // below the texture's resolution
      const c = { x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d * (p.sy || 1), r, z: p.z + p.r * (0.1 + rnd() * 0.15), sy: p.sy, cut: p.cut };
      puffs.push(c);
      if (depth > 1 && r > 3) detail(c, a, 1.8, 2 + Math.floor(rnd() * 2), depth - 1);
    }
  }
  // one rising thermal: a column of puff rows with a domed head
  function column(x0, y0, W, Ht, front, lean, flat) {
    const env = (t) => {
      const body = (W / 2) * (0.8 + 0.2 * Math.sin(Math.PI * Math.min(1, t * 1.3 + 0.15)));
      const dome = t > 0.72 ? Math.sqrt(Math.max(0.04, 1 - ((t - 0.72) / 0.28) ** 2)) : 1;
      return body * dome * (flat ? 1.25 : 1);
    };
    let y = y0;
    let last = null;
    while (y < y0 + Ht) {
      const t = (y - y0) / Ht;
      const hw = env(t);
      const r = Math.max(4, Math.min(hw * (flat ? 0.32 : 0.45), W * 0.22)) * (0.88 + rnd() * 0.24);
      const cx = x0 + lean * (y - y0);
      const n = Math.max(1, Math.round((2 * hw - r * 0.8) / (r * 0.82)));
      const row = [];
      for (let k = 0; k < n; k++) {
        const u = n === 1 ? 0 : (k / (n - 1)) * 2 - 1;
        const x = cx + u * Math.max(0, hw - r * 0.6) + (rnd() - 0.5) * r * 0.3;
        const zc = Math.sqrt(Math.max(0, 1 - u * u * 0.9)) * hw * 0.8 + front;
        const p = { x, y: y + (rnd() - 0.5) * r * 0.35, r, z: zc + rnd() * r * 0.2 };
        puffs.push(p); row.push(p);
        if (rnd() < 0.7) detail(p, Math.PI / 2 + (rnd() - 0.5) * 2.6, 2.4, 1, 2);
        if (k === 0) detail(p, Math.PI * (0.8 + rnd() * 0.15), 1.5, 2 + Math.floor(rnd() * 2));
        if (k === n - 1) detail(p, Math.PI * (0.05 + rnd() * 0.15), 1.5, 2 + Math.floor(rnd() * 2));
      }
      last = row;
      y += r * (flat ? 0.45 : 0.58);
    }
    if (last) for (const p of last) detail(p, Math.PI / 2, 2.4, 3 + Math.floor(rnd() * 3));
  }
  // low, wide fair-weather cumulus: a row of small domes on a flat base
  function flatCu(az, base, width, height, front = 0) {
    const x0 = azToX(az) - (width * PX) / 2;
    let x = 0;
    while (x < width * PX) {
      const w = height * PX * (1.4 + rnd() * 1.2), h = height * (0.55 + rnd() * 0.45);
      const t = x / (width * PX);
      const hh = h * (0.5 + 0.5 * Math.sin(Math.PI * t));
      column(x0 + x + w / 2, base * PX, w, hh * PX, front * PX + rnd() * 6, (rnd() - 0.5) * 0.1, 1);
      x += w * (0.55 + rnd() * 0.25);
    }
  }
  // flat banks of stratocumulus along the horizon (squashed puffs)
  function bank(az0, az1, el0, thick, size) {
    for (let az = az0; az < az1; az += size * (0.35 + rnd() * 0.3)) {
      const r = size * PX * (0.6 + rnd() * 0.6);
      const p = { x: azToX(az), y: (el0 + rnd() * thick) * PX + r * 0.15, r, z: -r * 0.5 - 30, sy: 0.38 };
      puffs.push(p);
      if (rnd() < 0.5) detail(p, Math.PI / 2, 2.0, 2, 1);
    }
  }
  // a rounded mass packed with puffs (deg units); its upper rim boils over into cauliflower turrets
  function blob(az, el, rx, ry, { front = 0, depth = 1, base = null, size = 0.42, rim = 0.85, sy = 1 } = {}) {
    const cx = azToX(az), cy = el * PX, RX = rx * PX, RY = ry * PX;
    const r0 = Math.min(RX, RY) * size;
    const cut = base != null ? base * PX : -1e9;
    const step = r0 * 0.8;
    for (let y = Math.max(cy - RY + r0 * 0.6, cut + r0 * 0.25); y <= cy + RY - r0 * 0.45; y += step * (0.85 + rnd() * 0.3)) {
      const v = (y - cy) / RY;
      const hw = RX * Math.sqrt(Math.max(0, 1 - v * v));
      for (let x = cx - hw + r0 * 0.5; x <= cx + hw - r0 * 0.4 + 1e-3; x += step * (0.8 + rnd() * 0.4)) {
        const u = (x - cx) / RX;
        const q = Math.max(0, 1 - u * u - v * v);
        const r = r0 * (0.8 + rnd() * 0.4) * (0.75 + 0.25 * Math.sqrt(q));
        const p = { x: x + (rnd() - 0.5) * r * 0.3, y: y + (rnd() - 0.5) * r * 0.3, r, z: front * PX + Math.sqrt(q) * Math.min(RX, RY * 2.2) * 0.7 * depth + rnd() * r * 0.25, sy, cut };
        puffs.push(p);
        if (u * u + v * v > 0.4 && v > -0.35 && rnd() < rim) detail(p, Math.atan2(v / RY, u / RX) + (rnd() - 0.5) * 0.5, 1.7, 2 + Math.floor(rnd() * 2), 2);
      }
    }
  }
  // the anvil: a smooth wedge spreading downwind at the tropopause, thick over the tower, flat underneath
  function anvil(azL, azT, azR, elB, thick, front) {
    const xs = azToX(azL), xt = azToX(azT), xe = azToX(azR), T0 = thick * PX;
    const step = T0 * 0.22;
    for (let x = xs; x < xe; x += step * (0.8 + rnd() * 0.4)) {
      const d = x < xt ? (xt - x) / (xt - xs) : (x - xt) / (xe - xt);
      const down = x > xt ? d : 0;
      // the underside rises gently downwind and sags into the tower
      const cx = elB * PX + T0 * (0.06 * Math.sin(x * 0.021) + 0.3 * down * down - 0.35 * Math.max(0, 1 - d * 2.5)) + (rnd() - 0.5) * 1.2;
      const T = T0 * (0.14 + 0.86 * Math.pow(Math.max(0, 1 - d), x > xt ? 0.75 : 0.6)) * (0.9 + rnd() * 0.2);
      const r = Math.max(3, T * 0.6);
      for (let yy = cx + r * 0.3; yy < cx + T; yy += r * 0.55) {
        puffs.push({ x: x + (rnd() - 0.5) * step, y: yy + (rnd() - 0.5) * r * 0.25, r: r * (0.85 + rnd() * 0.3), z: front * PX + (1 - d) * T0 * 1.4 + rnd() * r * 0.15, sy: 0.5, cut: cx });
      }
      // low billows along the top near the tower only
      if (d < 0.45 && rnd() < 0.6) detail({ x, y: cx + T, r: r * 0.7, z: front * PX + (1 - d) * T0 * 1.5, sy: 0.55, cut: cx }, Math.PI / 2, 1.3, 1, 1);
    }
  }
  // a mature cumulonimbus (deg units, s = size): flat base, a broad boiling tower, shoulders, anvil
  function cumulonimbus(az, s, { front = 0, base = 0.6, anvilL = 10, anvilR = 28, flip = 1, overshoot = 1 } = {}) {
    const A = (d) => az + d * s * flip;
    blob(A(-1), base + 1.7 * s, 15 * s, 2.4 * s, { base, front: front + 2 * s, size: 0.55, rim: 0.5 });
    blob(A(0), base + 6.6 * s, 6.2 * s, 6.4 * s, { base, front: front + 6 * s });
    blob(A(0.4), base + 10.8 * s, 4.8 * s, 3.0 * s, { front: front + 7 * s });
    blob(A(-7.5), base + 4.2 * s, 4.4 * s, 3.8 * s, { base, front: front + 4.5 * s });
    blob(A(7.6), base + 4.8 * s, 4.6 * s, 4.4 * s, { base, front: front + 5 * s });
    blob(A(12.5), base + 2.8 * s, 3.6 * s, 2.5 * s, { base, front: front + 3 * s });
    blob(A(-13), base + 2.4 * s, 3.4 * s, 2.0 * s, { base, front: front + 1.5 * s });
    const top = base + 12.6 * s;
    blob(A(0.6), top - 1.9 * s, 6.0 * s, 1.5 * s, { front: front + 6.5 * s, size: 0.6, rim: 0.3, sy: 0.8 }); // the tower flaring into the anvil
    anvil(A(flip > 0 ? -anvilL : anvilR), A(0.3), A(flip > 0 ? anvilR : -anvilL), top - 2.0 * s, 3.9 * s, front + 6 * s);
    if (overshoot) {
      const ot = { x: azToX(A(0.3)), y: (top + 1.6 * s) * PX, r: 2.0 * s * PX, z: (front + 9 * s) * PX };
      puffs.push(ot); detail(ot, Math.PI / 2, 2.2, 4, 2);
    }
  }
  // a congestus tower without an anvil (yet)
  function congestus(az, s, { front = 0, base = 0.4, h = 1 } = {}) {
    blob(az, base + 1.3 * s, 8 * s, 1.8 * s, { base, front: front + 1.5 * s, size: 0.55, rim: 0.5 });
    blob(az + (rnd() - 0.5) * 2 * s, base + 4.5 * s * h, 4.2 * s, 4.4 * s * h, { base, front: front + 4 * s });
    blob(az - 4.5 * s, base + 2.8 * s, 3.2 * s, 2.6 * s, { base, front: front + 2.5 * s });
    blob(az + 4.8 * s, base + 3.2 * s, 3.4 * s, 3.0 * s, { base, front: front + 3 * s });
  }

  // ---- the range ahead (lit from the low sun behind-right of the viewer) ----
  // centre, framed by the open doors: one great cumulonimbus, its anvil streaming to the right
  cumulonimbus(-1.5, 0.8, { front: 3, anvilL: 11, anvilR: 27 });
  flatCu(15, 0.2, 8, 1.8, 2);
  // right: a taller, more distant storm
  cumulonimbus(44, 1.45, { front: -6, base: 0.4, anvilL: 9, anvilR: 22, overshoot: 1 });
  flatCu(70, 0.1, 12, 2.2, 0);
  congestus(84, 0.9, { h: 0.8 });
  flatCu(100, 0.1, 14, 2.0, -1);
  // left: a congestus massif, then fair-weather cumulus
  flatCu(-24, 0.15, 9, 2.4, 2);
  congestus(-38, 1.25, { front: 1, h: 1.15 });
  congestus(-52, 0.75, { h: 0.9 });
  flatCu(-68, 0.1, 16, 2.6, 0);
  congestus(-86, 0.8, { h: 0.85 });
  flatCu(-104, 0.1, 14, 2.0, -1);
  // ---- low wisps silhouetted in the afterglow (behind the viewer) ----
  bank(110, 180, 1.0, 1.4, 1.2);
  bank(-180, -150, 0.8, 1.2, 1.0);
  flatCu(150, 0.4, 8, 1.6, 0);

  // ---- rasterise the union of spheres ----
  let N = W * H;
  const hf = new Float32Array(N).fill(-1e6), al = new Float32Array(N);
  for (const p of puffs) {
    const r = p.r, r2 = r * r, sy = p.sy || 1, cut = p.cut ?? -1e9;
    const xa = Math.floor(p.x - r), xb = Math.ceil(p.x + r);
    const ya = Math.max(0, Math.floor(p.y - r * sy), Math.ceil(cut)), yb = Math.min(H - 1, Math.ceil(p.y + r * sy));
    for (let y = ya; y <= yb; y++) {
      const dy = (y - p.y) / sy, dy2 = dy * dy;
      if (dy2 > r2) continue;
      for (let x = xa; x <= xb; x++) {
        const dx = x - p.x, d2 = dx * dx + dy2;
        if (d2 >= r2) continue;
        const xi = x < 0 ? x + W : x >= W ? x - W : x, i = y * W + xi;
        const s = Math.sqrt(r2 - d2);
        const hz = p.z + s;
        const d = Math.sqrt(d2) / r;
        const a = d < 0.82 ? 1 : (1 - d) / 0.18;
        if (a > al[i]) al[i] = a;
        if (hz > hf[i]) hf[i] = hz;
      }
    }
  }
  // blurred height for ambient occlusion (separable box blur, wraps in x)
  // separable box blur, wrapping in x, clamped in y (row-major in both passes, no modulo in the loops)
  const tmps = {};
  const blur = (src, rad) => {
    const tmp = (tmps[N] ??= new Float32Array(N)), out = new Float32Array(N), inv = 1 / (2 * rad + 1);
    for (let y = 0; y < H; y++) {
      const row = y * W;
      let acc = 0;
      for (let k = -rad; k <= rad; k++) acc += src[row + ((k + W) % W)];
      for (let x = 0; x < W; x++) {
        tmp[row + x] = acc * inv;
        const xa = x + rad + 1, xr = x - rad;
        acc += src[row + (xa < W ? xa : xa - W)] - src[row + (xr >= 0 ? xr : xr + W)];
      }
    }
    const acc = new Float32Array(W);
    let cnt = 0;
    for (let k = 0; k <= rad && k < H; k++) { const r = k * W; for (let x = 0; x < W; x++) acc[x] += tmp[r + x]; cnt++; }
    for (let y = 0; y < H; y++) {
      const row = y * W, ic = 1 / cnt;
      for (let x = 0; x < W; x++) out[row + x] = acc[x] * ic;
      const ya = y + rad + 1, yr = y - rad;
      if (ya < H) { const r = ya * W; for (let x = 0; x < W; x++) acc[x] += tmp[r + x]; cnt++; }
      if (yr >= 0) { const r = yr * W; for (let x = 0; x < W; x++) acc[x] -= tmp[r + x]; cnt--; }
    }
    return out;
  };
  // (blurred at half resolution: the occlusion and broad-shape terms are smooth anyway)
  const W2 = W >> 1, H2 = H >> 1;
  const hc = new Float32Array(W2 * H2);
  for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) {
    let acc = 0;
    for (let k = 0; k < 4; k++) { const i = (y * 2 + (k >> 1)) * W + x * 2 + (k & 1); acc += al[i] > 0 ? hf[i] : -20; }
    hc[y * W2 + x] = acc * 0.25;
  }
  // (two box passes: a single box blur has kinks that would print as lines in the shading)
  const blurHalf = (rad) => { const sW = W, sH = H, sN = N; W = W2; H = H2; N = W2 * H2; const o = blur(blur(hc, rad), rad); W = sW; H = sH; N = sN; return o; };
  const hbS = blurHalf(5), hb2S = blurHalf(12);
  const hrow = (y) => Math.min(H2 - 1, y >> 1) * W2, hcol = (x) => Math.min(W2 - 1, x >> 1);

  // smoothed full-resolution height (the background plane sits at 0): its gradient gives soft,
  // creased normals instead of one hard sphere normal per puff
  let zmin = 1e9;
  for (let i = 0; i < N; i++) if (al[i] > 0 && hf[i] < zmin) zmin = hf[i];
  const hz0 = new Float32Array(N);
  for (let i = 0; i < N; i++) hz0[i] = al[i] > 0 ? hf[i] - zmin + 25 : 0;
  const hs = blur(blur(hz0, 2), 2);

  // ---- light it ----
  const vn = valueNoise(5);
  const data = new Uint8Array(N * 4);
  const sunAz = Math.atan2(SUN.x, -SUN.z);
  const termEl = 5.0 * PX, termSoft = 5.0 * PX; // Earth's shadow line on the clouds
  // per-column light direction (the sun's azimuth relative to each column) and Earth's-shadow wobble
  const cLX = new Float32Array(W), cLY = new Float32Array(W), cLZ = new Float32Array(W), cSX = new Float32Array(W), cSY = new Float32Array(W), cRise = new Float32Array(W), cTN = new Float32Array(W), cRim = new Float32Array(W);
  for (let x = 0; x < W; x++) {
    const az = (x / PX - 180) * D2R;
    const dl = sunAz - az;
    let lx = Math.sin(dl), ly = 0.07, lz = -Math.cos(dl);
    const ll = Math.hypot(lx, ly, lz); lx /= ll; ly /= ll; lz /= ll;
    const lxy = Math.hypot(lx, ly) || 1e-3;
    cLX[x] = lx; cLY[x] = ly; cLZ[x] = lz; cSX[x] = lx / lxy; cSY[x] = ly / lxy; cRise[x] = lz / lxy;
    cTN[x] = (vn(x * 0.01, 7.3) - 0.5) * 3.0 * PX + (vn(x * 0.05, 2.1) - 0.5) * 1.0 * PX;
    cRim[x] = Math.max(0, -lz) * Math.max(0, Math.cos(dl * 0.5));
  }
  // height-field self shadowing toward the light (then softened: the stepped samples are noisy)
  const shA = new Float32Array(N).fill(1);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (al[i] <= 0) continue;
      const sx = cSX[x], sy = cSY[x], rise = cRise[x], h0 = hf[i];
      let sh = 1;
      for (let s = 1; s <= 4; s++) {
        const st = s * s * 3.6;
        const yy = Math.round(y + sy * st);
        if (yy < 0 || yy >= H) break;
        let xx = Math.round(x + sx * st); xx = xx < 0 ? xx + W : xx >= W ? xx - W : xx;
        const j = yy * W + xx;
        if (al[j] <= 0) continue;
        const occ = hf[j] - (h0 + st * rise);
        if (occ > 0) sh = Math.min(sh, 1 - Math.min(1, occ / 22));
      }
      shA[i] = sh;
    }
  }
  const shS = blur(shA, 1);
  // billow bump from gradient noise (value-noise derivatives would print a grid)
  const sim = new Simplex(77);
  const bump = new Float32Array(N);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (al[i] > 0) bump[i] = sim.noise2(x * 0.1, y * 0.1) * 0.65 + sim.noise2(x * 0.24 + 31, y * 0.24) * 0.35;
  }
  for (let y = 0; y < H; y++) {
    const y0 = Math.max(0, y - 1), y1 = Math.min(H - 1, y + 1);
    const rY = hrow(y), rU = hrow(Math.min(H - 1, y + 2)), rD = hrow(Math.max(0, y - 2));
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const a = al[i];
      if (a <= 0) continue;
      const lx = cLX[x], ly = cLY[x], lz = cLZ[x];
      const xl = x >= 2 ? x - 2 : x - 2 + W, xr = x + 2 < W ? x + 2 : x + 2 - W;
      const xl1 = x >= 1 ? x - 1 : W - 1, xr1 = x + 1 < W ? x + 1 : 0;
      const f2 = vn(x * 0.16 + 50, y * 0.16), f3 = vn(x * 0.55 + 9, y * 0.55 + 3);
      const b0 = bump[i];
      const bx = al[y * W + xr1] > 0 ? (bump[y * W + xr1] - b0) * 1.7 : 0;
      const by = al[y1 * W + x] > 0 && y1 > y ? (bump[y1 * W + x] - b0) * 1.7 : 0;
      // broad shape of the whole mass (wide blur) + the creased surface (narrow blur) + billow bump
      const cx = hcol(x), gx = (hb2S[rY + hcol(xr)] - hb2S[rY + hcol(xl)]) / 4, gy = (hb2S[rU + cx] - hb2S[rD + cx]) / 4;
      let mX = -gx * 1.6, mY = -gy * 1.6, mZ = 1;
      const ml = 1 / Math.sqrt(mX * mX + mY * mY + 1); mX *= ml; mY *= ml; mZ = ml;
      let sX = -(hs[y * W + xr1] - hs[y * W + xl1]) * 0.5, sY = -(hs[y1 * W + x] - hs[y0 * W + x]) / (y1 - y0), sZ = 1;
      const sl = 1 / Math.sqrt(sX * sX + sY * sY + 1); sX *= sl; sY *= sl; sZ = sl;
      let nX = sX + mX * 0.8 - bx * 0.3, nY = sY + mY * 0.8 - by * 0.3, nZ = sZ + mZ * 0.8;
      const nl = 1 / (Math.sqrt(nX * nX + nY * nY + nZ * nZ) || 1); nX *= nl; nY *= nl; nZ *= nl;
      const ndl = nX * lx + nY * ly + nZ * lz;
      // light scattered deep into the cloud: very wrapped diffuse
      let diff = Math.max(0, (ndl + 0.3) / 1.3);
      diff = diff * diff * (3 - 2 * diff);
      const sh = shS[i];
      const h0 = hf[i];
      // (puffs bulging toward the viewer are nearer, so the shadow line climbs them a little)
      const term = Math.min(1, Math.max(0, (y - termEl - cTN[x] - (h0 - hb2S[rY + cx]) * 0.3) / termSoft + 0.5));
      const terms = term * term * (3 - 2 * term);
      const ao = Math.min(1, Math.max(0.25, 1 - (hbS[rY + cx] - h0) / 34));
      const lit = diff * (0.3 + 0.7 * sh) * terms * (0.6 + 0.4 * ao);
      const amb = ao * (0.6 + 0.4 * nY) * (0.92 + 0.08 * f3);
      // backlit silver lining (only where the sun is behind the cloud)
      const rim = cRim[x] * Math.pow(Math.max(0, 1 - a), 0.6) * (0.5 + 0.5 * terms);
      // ragged, wispy edges
      const ea = Math.min(1, Math.max(0, a * 1.15 - (f3 * 0.55 + f2 * 0.25) * (1 - a) * 1.6));
      const o = i * 4;
      data[o] = Math.min(255, lit * 255);
      data[o + 1] = Math.min(255, amb * 255);
      data[o + 2] = Math.min(255, rim * 255);
      data[o + 3] = Math.min(255, ea * 255);
    }
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export const SKY_U = {
  uClouds: { value: null },
  uSun: { value: SUN },
  uMoon: { value: MOON },
  uTime: { value: 0 },
};

/** The sky dome (both halves: the lower half is the reflection). */
export function flatsSky() {
  const mat = clipShader({
    uniforms: SKY_U,
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main(){
        vDir = position;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */`
      ${GLSL_NOISE}
      ${SKY_GLSL}
      varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir);
        vec3 col = flSky(d);
        // the reflection is a touch darker (a few percent lost to the salt below)
        if (d.y < 0.0) col *= 0.93;
        gl_FragColor = vec4(col, 1.0);
      }`,
    side: THREE.BackSide, depthWrite: false, fog: false,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(3800, 64, 48), mat);
  m.renderOrder = -1000;
  m.frustumCulled = false;
  m.name = 'flats-sky';
  // follow the camera so the horizon stays at eye level wherever the player walks
  m.onBeforeRender = (r, s, cam) => { m.position.copy(cam.position); m.updateMatrixWorld(); };
  return m;
}
