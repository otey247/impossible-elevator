import * as THREE from 'three';
import { clipShader } from '../common.js';
import { loadTexture, loadBytes } from '../../core/assets.js';
import cloudsUrl from '../../assets/flats/clouds.webp?url';
import tintUrl from '../../assets/flats/tint.webp?url';
import coverUrl from '../../assets/flats/cover.webp?url';
import lightUrl from '../../assets/flats/light.webp?url';
import cirrusUrl from '../../assets/flats/cirrus.webp?url';
import altoUrl from '../../assets/flats/alto.webp?url';
import milkyUrl from '../../assets/flats/milky.webp?url';
import saltUrl from '../../assets/flats/salt.webp?url';
import gradientUrl from '../../assets/flats/gradient.bin?url';

/*
 * The last minute of sunset. The storms are a path-traced panorama (scripts/bake/flats): their light
 * and how much sky they hide are separate, so they drift in front of a live sky of gradient, stars,
 * Milky Way, ice cloud and sun. Everything is a function of direction and symmetrical about the
 * horizon, so the water can ask for exactly the sky it reflects.
 */

const D2R = Math.PI / 180;
// azimuth 0 = straight out of the elevator (-z), +90 = right (+x)
export const dirAzEl = (az, el) => new THREE.Vector3(Math.cos(el * D2R) * Math.sin(az * D2R), Math.sin(el * D2R), -Math.cos(el * D2R) * Math.cos(az * D2R));
export const SUN_AZ = -4;
export const SUN = dirAzEl(SUN_AZ, 0.34);
const EL0 = -0.6, EL1 = 38; // heights the panorama covers

/** An image kept to one channel, shrunk when the device or the quality level asks for it. */
async function gray(url, { repeat = false, aniso = 8, width = 0 } = {}) {
  const t = width ? await fitted(url, width) : await loadTexture(url, { srgb: false, repeat, aniso, flipY: false });
  t.format = THREE.RedFormat;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
async function fitted(url, width, aniso = 8) {
  const t = await loadTexture(url, { srgb: false, aniso, flipY: false });
  if (t.image.width > width) {
    const c = document.createElement('canvas');
    c.width = width; c.height = Math.round(t.image.height * width / t.image.width);
    const x = c.getContext('2d');
    x.imageSmoothingQuality = 'high';
    x.drawImage(t.image, 0, 0, c.width, c.height);
    t.image = c;
  }
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

export async function loadSky({ renderer, quality }) {
  const wide = Math.min(renderer.capabilities.maxTextureSize, quality === 'high' ? 6144 : 3072);
  const [clouds, tint, cover, light, cirrus, alto, milky, salt, bytes] = await Promise.all([
    gray(cloudsUrl, { width: wide }), fitted(tintUrl, wide), gray(coverUrl, { width: wide }), fitted(lightUrl, wide),
    gray(cirrusUrl, { repeat: true }), gray(altoUrl, { repeat: true }), gray(milkyUrl), gray(saltUrl, { repeat: true, aniso: 16, width: quality === 'high' ? 0 : 1024 }),
    loadBytes(gradientUrl),
  ]);
  salt.wrapS = salt.wrapT = THREE.RepeatWrapping;
  const rgb = new Uint16Array(bytes), rgba = new Uint16Array(96 * 64 * 4).fill(0x3c00);
  for (let i = 0; i < 96 * 64; i++) for (let k = 0; k < 3; k++) rgba[i * 4 + k] = rgb[i * 3 + k];
  const gradient = new THREE.DataTexture(rgba, 96, 64, THREE.RGBAFormat, THREE.HalfFloatType);
  gradient.minFilter = gradient.magFilter = THREE.LinearFilter;
  gradient.needsUpdate = true;
  return { clouds, tint, cover, light, cirrus, alto, milky, salt, gradient };
}

export const SKY_U = {
  uGrad: { value: null }, uClouds: { value: null }, uTint: { value: null }, uCover: { value: null }, uLight: { value: null }, uCirrus: { value: null }, uAlto: { value: null }, uMilky: { value: null },
  uTime: { value: 0 }, uDrift: { value: 0 }, uFlash: { value: 0 },
  // the other place (see trade.js)
  uRing: { value: new THREE.Vector4(0, 0, -100, 1) }, uBelow: { value: 0 }, uHem: { value: -1 }, uGlow: { value: 0 },
};
export function bindSky(a) {
  Object.assign(SKY_U.uGrad, { value: a.gradient }); SKY_U.uClouds.value = a.clouds; SKY_U.uTint.value = a.tint; SKY_U.uCover.value = a.cover; SKY_U.uLight.value = a.light;
  SKY_U.uCirrus.value = a.cirrus; SKY_U.uAlto.value = a.alto; SKY_U.uMilky.value = a.milky;
}

const f = (x) => x.toFixed(6);
/** Clear sky by direction, by day and by night: enough for haze on distant things. */
export const GRADIENT_GLSL = /* glsl */`
uniform sampler2D uGrad;
uniform vec4 uRing;  // the ring that swaps the world above with the one in the water: its middle (x, z), how far it has run, how wide it is
uniform float uBelow, uGlow; // night in the water outside the ring, 0..1; how many of the city's lights are on
float flInside(vec2 p) { return smoothstep(-uRing.w, uRing.w, uRing.z - length(p - uRing.xy)); }
/** Where the water shows the point P to an eye below it (which is how the mirror is drawn). */
vec2 flCrossing(vec3 P) { return mix(cameraPosition.xz, P.xz, clamp(cameraPosition.y / (cameraPosition.y - max(P.y, 0.0)), 0.0, 1.0)); }
/** How much night there is at P: above the water inside the ring, in the water outside it. */
float flNight(vec3 P) { return cameraPosition.y < 0.0 ? uBelow * (1.0 - flInside(flCrossing(P))) : flInside(P.xz); }
vec3 flNightSky(vec3 d) { float y = abs(d.y); return mix(vec3(0.030, 0.038, 0.086), vec3(0.0030, 0.0052, 0.018), pow(y, 0.45)) + vec3(0.225, 0.118, 0.088) * uGlow * exp(-y * 7.0); }
float flDay(float night) { return (1.0 - night) * exp(-4.5 * night); }
const vec2 FL_SUNXZ = vec2(${f(Math.sin(SUN_AZ * D2R))}, ${f(-Math.cos(SUN_AZ * D2R))});
vec3 flGradient(vec3 d) {
  vec2 h = normalize(d.xz + vec2(1e-6));
  float s = acos(clamp(dot(h, FL_SUNXZ), -1.0, 1.0)) / 3.14159265, e = sqrt(asin(clamp(abs(d.y), 0.0, 1.0)) / 1.5707963);
  return textureLod(uGrad, vec2(s * (95.0 / 96.0) + 0.5 / 96.0, e * (63.0 / 64.0) + 0.5 / 64.0), 0.0).rgb;
}`;

export const SKY_GLSL = /* glsl */`
${GRADIENT_GLSL}
uniform sampler2D uTint, uClouds, uCover, uLight, uCirrus, uAlto, uMilky;
uniform float uTime, uDrift, uFlash;
const vec3 FL_SUN = vec3(${f(SUN.x)}, ${f(SUN.y)}, ${f(SUN.z)});
float flHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float flHash1(float n) { return fract(sin(n) * 43758.5453); }
float flWave(float x) { float i = floor(x), t = fract(x); return mix(flHash1(i), flHash1(i + 1.0), t * t * (3.0 - 2.0 * t)); }

/** Far hills, by azimuth in degrees; height in degrees. They leave the sun a clean horizon. */
float flHills(float az) {
  float x = az * 0.16, a = flWave(x) * 0.5 + flWave(x * 2.7 + 9.0) * 0.28 + flWave(x * 7.3 + 4.0) * 0.14 + flWave(x * 19.0) * 0.08;
  float gap = smoothstep(16.0, 40.0, abs(az + 1.0)) * smoothstep(0.3, 0.62, flWave(az * 0.035 + 7.0));
  return a * 0.95 * gap;
}

/**
 * Light from direction d. blur 0..1 smears it upward, as rough water does; stars 0/1; disc scales the sun itself; night 0..1.
 */
vec3 flSky(vec3 d, float blur, float stars, float disc, float night) {
  float day = flDay(night), moon = 0.055 * smoothstep(0.2, 1.0, night);
  d.y = abs(d.y);
  float az = degrees(atan(d.x, -d.z)), el = degrees(asin(clamp(d.y, 0.0, 1.0)));
  // every derivative is taken here, outside the branches
  vec2 uv = vec2((az + uDrift) / 360.0 + 0.5, (${f(EL1)} - el) / ${f(EL1 - EL0)}), gx = dFdx(uv), gy = dFdy(uv);
  gx.x -= floor(gx.x + 0.5); gy.x -= floor(gy.x + 0.5); // no seam where the azimuth wraps
  float spread = dot(fwidth(d), vec3(0.6)), fine = max(fwidth(el), 0.004);
  vec3 col = flGradient(d) * day + flNightSky(d) * night;
  vec2 hz = normalize(d.xz + vec2(1e-6));
  float cs = dot(hz, FL_SUNXZ), side = cs * 0.5 + 0.5;
  float th = degrees(sqrt(max(2.0 - 2.0 * dot(d, FL_SUN), 0.0)));
  float dark = max(1.0 - smoothstep(0.035, 0.16, max(col.r, max(col.g, col.b))), smoothstep(0.35, 0.95, night) * smoothstep(0.0, 0.16, d.y + 0.03));

  // stars and the Milky Way, wherever the sky has grown dark enough
  if (stars * dark > 0.0) {
    vec3 band = vec3(${f(-0.5735)}, ${f(0.3420)}, ${f(-0.7443)});       // pole of the galaxy's plane
    vec3 along = normalize(vec3(-0.12, 0.35, 0.25) - band * dot(vec3(-0.12, 0.35, 0.25), band)), across = cross(band, along);
    // the night in the other place is another night: its Milky Way stands over the sunset
    float other = step(0.32, night), shown = other > 0.5 ? smoothstep(0.35, 0.95, night) : 1.0 - smoothstep(0.0, 0.3, night); vec3 e = other > 0.5 ? vec3(-0.36 * d.z - 0.933 * d.x, d.y, 0.36 * d.x - 0.933 * d.z) : d;
    float lat = degrees(asin(clamp(dot(e, band), -1.0, 1.0))), lon = degrees(atan(dot(e, across), dot(e, along)));
    float m = texture2D(uMilky, vec2(lon / 200.0 + 0.46, lat / 48.0 + 0.5)).r * (1.0 - smoothstep(15.0, 24.0, abs(lat))) * (1.0 - smoothstep(70.0, 100.0, abs(lon)));
    if (other > 0.5) m *= 0.66 + 0.8 * texture2D(uAlto, vec2(lon, lat) * 0.043).r; // dust and knots
    dark *= shown;
    float back = max(1.0 - smoothstep(-0.55, 0.35, cs), other);
    col += mix(vec3(0.20, 0.24, 0.42), vec3(0.62, 0.46, 0.36), m * m) * pow(m, 2.6) * (0.62 + 0.15 * other) * dark * back;
    for (int k = 0; k < 2; k++) {
      vec3 p = e * (k == 0 ? 150.0 : 340.0), c = floor(p); float h = flHash(c + float(k) * 31.0), cut = k == 0 ? 0.984 - 0.006 * other : 0.976 - m * (0.05 + 0.12 * other) - 0.012 * other;
      if (h > cut) {
        vec3 at = vec3(flHash(c + 3.1), flHash(c + 7.7), flHash(c + 1.9)) * 0.5 + 0.25;
        float mag = (h - cut) / (1.0 - cut), px = spread * (k == 0 ? 150.0 : 340.0), r = max(0.055, px), q = length(fract(p) - at) / r;
        float tw = 0.8 + 0.2 * sin(uTime * (1.5 + h * 40.0) + h * 900.0);
        col += mix(vec3(0.75, 0.86, 1.25), vec3(1.25, 0.95, 0.72), flHash(c + 5.5)) * (1.0 - smoothstep(0.0, 1.0, q)) * (0.18 + 3.6 * mag * mag * mag) * pow(0.055 / r, 1.4) * dark * tw * (k == 0 ? 2.4 : 1.0) * (1.0 + 1.6 * other);
      }
    }
  }

  // the sun's glow in the haze, cut into shafts where storms stand in its way
  vec4 extra = texture2D(uLight, vec2(az / 360.0 + 0.5, (${f(EL1)} - el) / ${f(EL1 - EL0)}));
  float lit = el < ${f(EL1)} ? extra.r : 1.0;
  col += (vec3(2.6, 1.02, 0.24) * exp(-th / 1.9) + vec3(0.42, 0.135, 0.03) * exp(-th / 8.5)) * mix(0.35, 1.0, lit) * day;
  col *= 1.0 - 0.62 * day * (1.0 - lit) * exp(-th * 0.022) * smoothstep(0.0, 0.8, side) * exp(-el * 0.045);

  vec3 clear = col; // what stands behind a storm, seen through the haze in front of it

  // high ice cloud and a rippled sheet below it, still in full light; planes overhead, so they really move
  if (el > 2.5) {
    vec2 q = d.xz / (d.y + 0.055);
    float fade = smoothstep(3.0, 15.0, el);
    vec3 hot = mix(vec3(0.34, 0.150, 0.18), vec3(1.25, 0.47, 0.20), smoothstep(0.30, 1.0, side)), cool = mix(vec3(0.044, 0.050, 0.105), vec3(0.20, 0.125, 0.155), side);
    hot = hot * day + dot(hot, vec3(0.4)) * vec3(0.42, 0.55, 1.0) * moon; cool = cool * day + vec3(0.42, 0.55, 1.0) * 0.12 * moon;
    // cirrus gathers in a few long banners and leaves clear sky between them
    float calm = smoothstep(0.10, 0.27, textureLod(uCirrus, q * 0.026 + vec2(0.34, 0.10), 6.4).r);
    vec2 u = mat2(0.86, 0.51, -0.51, 0.86) * q * 0.105 + vec2(0.13, 0.36) + uTime * vec2(5e-5, 2e-5);
    float ci = texture2D(uCirrus, u).r; ci *= (0.35 + 0.65 * ci) * fade * calm * mix(0.3, 1.0, smoothstep(-0.6, 0.5, cs));
    col = mix(col, mix(cool, hot, 0.72) * (1.0 + 0.6 * exp(-th / 25.0)), min(ci * 1.1, 0.85));
    u = q * 0.2 + vec2(0.0, 0.9219) + uTime * vec2(1.4e-4, 5e-5);
    float haze = textureLod(uAlto, u, 5.0).r * fade * smoothstep(-0.75, 0.05, cs); // a veil joins the rows of puffs
    col = mix(col, mix(cool, hot, 0.38), smoothstep(0.02, 0.5, haze) * 0.62);
    float a0 = texture2D(uAlto, u).r, cover = a0 * fade * smoothstep(-0.75, 0.05, cs);
    if (cover > 0.003) {
      float a1 = texture2D(uAlto, u + FL_SUNXZ * 0.008).r;
      float face = clamp(0.46 + (a0 - a1) * 1.7 + 0.25 * (0.6 - a0), 0.0, 1.0);
      col = mix(col, mix(cool, hot, face) * (1.0 + 0.8 * exp(-th / 20.0)), smoothstep(0.0, 0.8, cover) * 0.66);
    }
  }

  // the sun, a little larger than life, flattened by the air it shines through
  if (disc > 0.0 && th < 2.0) {
    vec2 s = vec2(az - ${f(SUN_AZ)}, (el - ${f(Math.asin(SUN.y) / D2R)}) * 1.12);
    float r = length(s) / 0.78;
    col += mix(vec3(5.5, 1.35, 0.14), vec3(11.0, 4.6, 0.95), clamp(s.y * 0.8 + 0.5, 0.0, 1.0)) * (1.0 - smoothstep(0.97, 1.03, r)) * (0.65 + 0.35 * sqrt(max(1.0 - r * r, 0.0))) * disc * day;
  }

  // the storms
  if (el < ${f(EL1 - 0.05)}) {
    gy.y += blur * 0.035;
    float hide = textureGrad(uCover, uv, gx, gy).r;
    if (hide > 0.004) { // extra.b: how much of the storm the haze lets through
      vec3 c = (exp2(clamp(textureGrad(uClouds, uv, gx, gy).r + (textureGrad(uTint, uv, gx, gy).rgb - 0.5) * 0.7, 0.0, 1.0) * 7.0) - 1.0) / 24.0;
      c = c * day + dot(c, vec3(0.4)) * (vec3(0.42, 0.55, 1.0) * moon * 0.8 + vec3(0.13, 0.070, 0.048) * uGlow * exp(-el * 0.13)) * night;
      c += vec3(0.62, 0.66, 1.15) * uFlash * extra.g * extra.g;
      float haze = mix(extra.b, sqrt(extra.b), exp(-th / 26.0)); // near the sun, dark against the glow
      col = mix(col, clear, hide) * (1.0 - hide * haze) + c;
    }
  }

  // hills on the horizon, deep in the haze
  if (el < 1.2 && abs(az) > 14.0) {
    float h = flHills(az), w = fine;
    vec3 low = flGradient(vec3(d.x, 0.012, d.z)) * day + flNightSky(vec3(d.x, 0.012, d.z)) * night;
    col = mix(col, low * vec3(0.44, 0.45, 0.62) + vec3(0.010, 0.010, 0.022), (1.0 - smoothstep(h - w, h + w, el)) * step(0.01, h) * (0.9 - 0.25 * side));
  }
  return col;
}
`;

const DOME_VERT = /* glsl */`
  varying vec3 vDir;
  void main() {
    vDir = position;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    // @clip
    gl_Position = projectionMatrix * mvPosition;
  }`;

export function flatsSky() {
  const mat = clipShader({
    uniforms: SKY_U,
    vertexShader: DOME_VERT,
    fragmentShader: /* glsl */`
      varying vec3 vDir; uniform float uHem;
      ${SKY_GLSL}
      void main() { // when the ring reaches the horizon, night is drawn up from there like a curtain, its hem still glowing
        vec3 d = normalize(vDir); float hem = uHem + 0.035 * (flWave(atan(d.x, -d.z) * 5.0 + 40.0 + uTime * 0.2) - 0.5) - d.y, night = smoothstep(-0.05, 0.05, hem);
        gl_FragColor = vec4(flSky(d, 0.0, 1.0, 1.0, night) + vec3(0.30, 0.22, 0.42) * exp(-hem * hem * 900.0) * (1.0 - smoothstep(0.7, 1.0, uHem)), 1.0);
      }`,
    side: THREE.BackSide, depthWrite: false, fog: false,
  });
  // just past the horizon is enough: the water covers the rest
  const m = new THREE.Mesh(new THREE.SphereGeometry(3900, 64, 24, 0, Math.PI * 2, 0, Math.PI * 0.503), mat);
  m.renderOrder = -1000;
  m.frustumCulled = false;
  m.name = 'sky';
  return m;
}

/** Image-based light for the props: the whole sky, and its reflection from below, without the sun itself. */
export function skyEnvironment(pmrem) {
  const scene = new THREE.Scene();
  const mat = new THREE.ShaderMaterial({
    uniforms: SKY_U,
    vertexShader: DOME_VERT.replace('// @clip', ''),
    fragmentShader: /* glsl */`
      varying vec3 vDir;
      ${SKY_GLSL}
      void main() { vec3 d = normalize(vDir); gl_FragColor = vec4(flSky(d, 0.0, 0.0, 0.0, 0.0) * (d.y < 0.0 ? 0.72 : 1.0), 1.0); }`,
    side: THREE.BackSide, depthWrite: false,
  });
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), mat));
  const rt = pmrem.fromScene(scene, 0.02, 0.1, 500);
  mat.dispose();
  return rt.texture;
}

/** Average light falling on level ground, and the pull of colour toward the sunset, read from the painted sky. */
export function skyAmbient(gradient) {
  const d = gradient.image.data, all = new THREE.Vector3(), side = new THREE.Vector3(), v = (i) => THREE.DataUtils.fromHalfFloat(d[i]);
  let w = 0;
  for (let j = 0; j < 64; j++) for (let i = 0; i < 96; i++) {
    const el = (j / 63) ** 2 * Math.PI / 2, az = i / 95 * Math.PI, solid = Math.cos(el) * (2 * j / 63) , k = (j * 96 + i) * 4;
    const c = new THREE.Vector3(v(k), v(k + 1), v(k + 2));
    all.addScaledVector(c, solid * Math.sin(el)); side.addScaledVector(c, solid * Math.cos(el) * Math.cos(az)); w += solid * Math.sin(el);
  }
  return { ambient: all.divideScalar(w), side: side.divideScalar(w) };
}
