import * as THREE from 'three';
import { clipShader } from '../../common.js';
import { CITY, ROAD, KIND } from './plan.js';

/*
 * How the city looks: one shader for walls, roofs, pavements and road. It is lit by what lights a street at night: the
 * lamps along the kerb, shop windows, neon, and a sky that glows a little. The wet road reflects a picture
 * of the fronts along the avenue, taken once when the floor is built.
 */

/** Uniforms shared by everything out there. */
export const shared = () => ({
  uTime: { value: 0 },
  uFold: { value: 0 },                                   // 0: a flat city; 1: its other half hangs overhead
  uRain: { value: 0 },                                   // the rain's own clock, which may slow down
  uHaze: { value: new THREE.Vector4(0.062, 0.04, 0.037, 0.0062) }, // colour of the lit mist, and how thick it is
  uNear: { value: new THREE.Vector4(0, 0, 0, 0) },       // spare light at a point on the ground: x, z, strength, warmth
});

const f = (x) => x.toFixed(3);

export const NOISE = /* glsl */`
  float h11(float p){ p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
  float h21(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  vec2 h22(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
  float vn(vec2 p){ vec2 i = floor(p), u = fract(p); u = u * u * (3.0 - 2.0 * u); return mix(mix(h21(i), h21(i + vec2(1, 0)), u.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), u.x), u.y); }
`;

/** Mist, lit from the streets below it. Distance is taken after the land has bent. */
export const MIST = /* glsl */`
  uniform vec4 uHaze; uniform float uFold;
  vec3 mist(vec3 c, float h) {
    c *= 1.0 + 1.5 * uFold / (1.0 + 4.0 * max(c.r, max(c.g, c.b))); // each half of the turned city lights the other
    float k = 1.0 - exp(-uHaze.w * (1.0 - 0.80 * uFold) / gl_FragCoord.w); // it clears as the city turns over
    return mix(c, uHaze.rgb * (0.42 + 1.05 * exp(-max(h, 0.0) * 0.035)), k);
  }
`;

/** Light of the kerbside lamps at p, on a surface facing n. */
export const LAMPS = /* glsl */`
  const vec3 LAMP = vec3(1.0, 0.60, 0.27);
  vec2 lampAt(vec3 p) { // the row of lamps that matters here: along the avenue, or along the street before the hotel
    float ax = abs(p.x);
    if (ax < 14.0 && p.z < ${f(CITY.front + 3)}) return vec2(sign(p.x) * ${f(CITY.curb + 0.75)}, ${f(CITY.front)} - ${f(CITY.lamp)} * (floor((${f(CITY.front)} - p.z) / ${f(CITY.lamp)}) + 0.5));
    if (ax < 14.0) return vec2(1e3);
    float q = mod(${f(CITY.front + CITY.street)} - p.z, ${f(CITY.period)});
    return vec2((floor(p.x / 21.5 + 0.2) + 0.3) * 21.5, p.z + q - (q < ${f(CITY.street / 2)} ? ${f(CITY.kerbs[0])} : ${f(CITY.kerbs[1])}));
  }
  float lampLight(vec3 p, vec3 n) {
    vec2 l = lampAt(p); vec3 d = vec3(l.x, 4.3, l.y) - p; float d2 = dot(d, d);
    float e = max(dot(d, n) / sqrt(d2) + 0.12, 0.0) / (1.4 + d2);
    d.z = d.z > 0.0 ? d.z - ${f(CITY.lamp)} : d.z + ${f(CITY.lamp)}; if (abs(p.x) < 14.0) { d2 = dot(d, d); e += max(dot(d, n) / sqrt(d2) + 0.12, 0.0) / (1.4 + d2); }
    return e * 11.0;
  }
`;

const VERTEX = /* glsl */`
  attribute vec4 aWall, aTag;
  varying vec3 vP, vN, vEye; varying vec4 vWall; flat varying vec4 vTag;
  void main() {
    vP = position; vN = normal; vWall = aWall; vTag = aTag;
    vEye = eyeFrom(position);
    vec4 mvPosition = viewMatrix * vec4(position, 1.0);
    // @clip
    gl_Position = projectionMatrix * mvPosition;
  }`;

const FRAGMENT = /* glsl */`
  precision highp sampler2DArray;
  uniform sampler2DArray tFront, tRoom, tShop; uniform sampler2D tStrip;
  uniform float uTime, uRain;
  varying vec3 vP, vN, vEye; varying vec4 vWall; flat varying vec4 vTag;
  ${NOISE} ${MIST} ${LAMPS}

  vec3 paint(float seed, int style) { // what the wall is made of
    float a = h11(seed + 3.7), b = h11(seed * 1.7 + 11.0);
    if (style == 0 || style == 5) return mix(vec3(0.42, 0.17, 0.10), vec3(0.24, 0.12, 0.09), a) * (0.7 + 0.5 * b);
    if (style == 2) return mix(vec3(0.62, 0.47, 0.30), vec3(0.50, 0.40, 0.32), a) * (0.8 + 0.3 * b);
    if (style == 3) return mix(vec3(0.34, 0.36, 0.35), vec3(0.50, 0.44, 0.36), a);
    return mix(vec3(0.62, 0.56, 0.48), vec3(0.44, 0.42, 0.42), a);
  }
  vec3 neon(float k) { return k < 0.28 ? vec3(1.0, 0.10, 0.30) : k < 0.5 ? vec3(1.0, 0.30, 0.05) : k < 0.68 ? vec3(0.05, 0.75, 0.85) : k < 0.84 ? vec3(0.12, 0.9, 0.25) : vec3(0.15, 0.25, 1.0); }
  /** Coloured light from the signs, a different one every plot or so. */
  vec3 signLight(float along, float side, float y) {
    float c = along / 17.0, i = floor(c), u = fract(c); vec3 s = vec3(0.0);
    for (int k = -1; k <= 1; k++) { float h = h21(vec2(i + float(k), side * 7.0 + 3.0)), d = (u - float(k) - 0.5) * 17.0; s += neon(fract(h * 7.3)) * step(0.35, h) * h / (1.0 + (d * d + (y - 6.5) * (y - 6.5)) * 0.045); }
    return s;
  }

  vec3 wall(vec3 V, vec3 N, out float shine) {
    int style = int(vTag.y + 0.5), kind = int(vTag.x + 0.5); float seed = vTag.z, u = vWall.x, v = vWall.y, W = vWall.z, top = vWall.w;
    bool blind = kind == ${KIND.blind}, flood = kind == ${KIND.flood}; float shop = blind || flood ? 0.0 : vTag.w;
    float along = abs(N.x) > 0.5 ? vP.z : vP.x, side = abs(N.x) > 0.5 ? sign(N.x) + floor(vP.x / 40.0) : 5.0 + floor(vP.z / 40.0);
    shine = 0.0;
    vec3 T = vec3(N.z, 0.0, -N.x), base = paint(seed, style);
    float lamp = lampLight(vP, N); vec3 colour = signLight(along, side, vP.y);
    float open = blind ? 0.25 : 1.0; // light wells are darker than streets
    if (shop > 0.5 && v < 4.4) {
      float n = max(1.0, floor(W / 8.0 + 0.5)), c = u / W * n, i = floor(c), pick = mod(vTag.w - 1.0 + i * 3.0 + floor(seed / 9.0), 8.0);
      vec2 q = vec2(fract(c), v / 4.4), g = vec2(n / W, 1.0 / 4.4);
      vec3 s = textureGrad(tShop, vec3(q, pick), g * dFdx(vWall.xy), g * dFdy(vWall.xy)).rgb; s *= s;
      return s * 2.1 + s * colour * 0.25 + base * lamp * 0.01;
    }
    float raise = shop > 0.5 ? 4.4 : 0.55; vec2 p = vec2(u - (W - floor(W / 3.2) * 3.2) * 0.5, v - raise), bay = vec2(3.2, 3.6), cell = floor(p / bay), q = p / bay - cell;
    bool inside = p.x > 0.0 && p.x < floor(W / 3.2) * 3.2 && p.y > 0.0 && vP.y < top - 1.1 && (kind == ${KIND.wall} || (flood ? vTag.w < 0.5 : h21(vec2(seed, 1.0)) > 0.4));
    vec4 t = textureGrad(tFront, vec3(p / (bay * 2.0), float(style)), dFdx(vWall.xy) / 6.4, dFdy(vWall.xy) / 7.2); t.xy *= t.xy; if (!inside) t = vec4(style == 0 || style == 2 || style == 5 ? vec2(0.2, 0.3) : vec2(0.32, 0.42), 0.0, 1.0);
    // soot and rain streaks; the stone darkens where water runs
    float wear = vn(vec2(u * 1.7 + seed, v * 0.16)) * 0.6 + vn(vec2(u * 0.23, v * 0.31 + seed)) * 0.4; base *= 0.55 + 0.75 * wear;
    float glowUp = exp(-vP.y * 0.055);
    vec3 light = LAMP * lamp * open * (1.0 + 0.8 * uFold) + colour * 0.34 * open + vec3(1.0, 0.62, 0.36) * 0.075 * glowUp * open; // street light, from below
    if (flood) { // floodlights stand on every ledge
      base = vec3(0.72, 0.62, 0.48) * (0.7 + 0.4 * wear);
      if (vTag.z > 5.5) { float rib = abs(fract(u / W * 18.0) - 0.5) * 2.0; base = mix(vec3(0.10, 0.24, 0.19), vec3(0.20, 0.42, 0.34), wear) * (0.45 + 0.75 * smoothstep(0.0, 0.35, rib)) * (0.75 + 0.25 * step(0.12, fract(v / 1.7))); }
      light += vec3(1.0, 0.56, 0.24) * (1.15 * exp(-max(v, N.y * 60.0) * 0.062) + 0.07) * (vTag.w > 0.5 ? 1.0 : 0.6);
    }
    vec3 above = mix(vec3(0.020, 0.017, 0.024), vec3(0.16, 0.112, 0.095), uFold);
    vec3 c = base * (t.x * light * 1.9 + t.y * above);
    if (t.z > 0.01) { // glass
      float h = h21(cell + seed * 1.31 + side * 17.0), lit = step(h, 0.18 + 0.36 * h11(seed * 0.77)) , hour = h21(cell * 1.7 + seed);
      vec3 g = vec3(0.004, 0.005, 0.008) + colour * 0.012 + LAMP * lamp * 0.006;
      if (lit > 0.5) {
        // the room lies behind the glass, so it slides as the eye moves
        vec3 to = -V; vec2 slip = vec2(dot(to, T), to.y) / max(-dot(to, N), 0.22) * 0.13;
        vec2 r = clamp(vec2(h > 0.1 ? q.x : 1.0 - q.x, (q.y - 0.16) / 0.74) + slip, 0.03, 0.97); float id = floor(hour * 15.99);
        vec3 room = textureGrad(tRoom, vec3(r, id), dFdx(vWall.xy) / 2.9, dFdy(vWall.xy) / 2.7).rgb; room *= room;
        float off = step(0.97, h21(cell + floor(uTime * 0.05 + h * 40.0))); // somebody goes to bed
        g = room * (1.1 + 2.6 * h11(h * 91.0)) * mix(vec3(1.0), vec3(1.0, 0.82, 0.62), hour) * (1.0 - off);
      } else shine = 1.0;
      c = mix(c, g, t.z);
    }
    return c;
  }

  vec3 roof() {
    vec2 p = vP.xz; float patchy = vn(p * 0.32 + vTag.z) * 0.6 + vn(p * 2.1) * 0.4, seam = 1.0 - smoothstep(0.0, 0.05, abs(fract(p.x / 2.4 + 0.1 * vn(p * 0.4)) - 0.5) * 2.4);
    vec3 c = mix(vec3(0.05, 0.05, 0.055), vec3(0.15, 0.135, 0.125), patchy * h11(vTag.z)) * (1.0 - 0.35 * seam);
    float pool = smoothstep(0.50, 0.85, vn(p * 0.31 + 9.0 + vTag.z) * 0.7 + vn(p * 1.9) * 0.3);
    vec3 above = mix(vec3(0.028, 0.022, 0.026), vec3(0.62, 0.43, 0.35), uFold);
    return c * above * (1.0 - 0.45 * pool) + pool * above * 0.045;
  }

  /** What a ray leaving the wet road meets: the fronts along the avenue, or those across from the hotel. rough: 0 a puddle, 1 bare stone. */
  vec3 mirrored(vec3 p, vec3 R, float rough) {
    float t = 1e4, row = 0.0, along = 0.0; vec3 q; if (abs(p.x) > ${f(CITY.half + 0.5)} && p.z < ${f(CITY.front)}) return uHaze.rgb;
    if (p.z > ${f(CITY.front)} && R.z < -1e-3) { t = (${f(CITY.front)} - p.z) / R.z; q = p + R * t; row = 2.0; along = (q.x + 86.0) / 172.0; }
    if (p.z <= ${f(CITY.front)} || abs(p.x + R.x * t) < ${f(CITY.half)}) { t = (sign(R.x) * ${f(CITY.half)} - p.x) / R.x; q = p + R * t; if (q.z > ${f(CITY.front)}) return uHaze.rgb; row = R.x > 0.0 ? 1.0 : 0.0; along = (${f(CITY.front)} - q.z) / ${f(CITY.period * 4)}; along = 1.0 - abs(1.0 - mod(along, 2.0)); if (row > 0.5) along = 1.0 - along; }
    if (t > 900.0) return uHaze.rgb * 0.8;
    float lod = clamp(log2(1.0 + t * (0.03 + 0.12 * rough)) + rough * 1.6, 0.0, 6.0), y = q.y; vec3 c = vec3(0.0); float w = 0.0;
    for (int i = 0; i < 4; i++) { // rain-wet stone smears what it shows, far more up and down than sideways
      float k = (float(i) - 1.5) * (0.10 + 0.34 * rough), g = exp(-k * k * 2.0), yy = y * (1.0 + k) + k * 2.0;
      vec2 uv = vec2(along, (row + clamp(yy / 48.0, 0.012, 0.985)) / 3.0);
      c += textureLod(tStrip, uv, lod).rgb * g * step(0.0, yy); w += g;
    }
    float fade = 1.0 - exp(-t * uHaze.w); return mix(c / w, uHaze.rgb, fade);
  }

  float ripples(vec2 p) {
    float a = 0.0;
    for (int k = 0; k < 2; k++) { vec2 q = p * (k == 0 ? 2.3 : 3.4) + float(k) * 7.3, id = floor(q), g = fract(q) - 0.5, o = h22(id) - 0.5; float ph = fract(uRain * (0.8 + h21(id + 3.0) * 0.6) + h21(id)), r = length(g - o * 0.6); a += smoothstep(0.035, 0.0, abs(r - ph * 0.42)) * (1.0 - ph) * sign(r - ph * 0.42); }
    return a;
  }

  vec3 ground(vec3 V) {
    vec2 p = vP.xz; float d = length(vEye - vP), raised = vTag.w, ax = abs(p.x), detail = exp(-d * 0.035);
    if (raised > 1.5) { vec3 k = vec3(0.16, 0.15, 0.14) * (0.7 + 0.3 * vn(p * 5.0)); return k * (LAMP * lampLight(vP, vN) + 0.03); } // the kerb's edge
    float big = vn(p * 0.21) * 0.6 + vn(p * 0.9) * 0.4, fine = vn(p * 11.0) * 0.5 + vn(p * 31.0) * 0.5, wet, rough, bump = 0.0; vec3 c;
    bool avenue = ax < ${f(CITY.half)} && p.y < ${f(CITY.front)};
    if (raised > 0.5) { // paving slabs, chipped and sunk
      vec2 s = p / 1.52, id = floor(s), g = abs(fract(s) - 0.5); float joint = smoothstep(0.478, 0.494, max(g.x, g.y)) * detail, h = h21(id);
      c = vec3(0.125, 0.12, 0.112) * (0.62 + 0.5 * h) * (0.75 + 0.5 * mix(0.5, fine, detail)); c *= 1.0 - 0.65 * joint;
      float sunk = smoothstep(0.50, 0.70, big + (h - 0.5) * 0.25); wet = mix(0.45, 1.0, sunk) * (1.0 - 0.6 * joint); rough = mix(0.8, 0.06, sunk) ; bump = (h21(id + 5.0) - 0.5) * 0.02;
    } else { // asphalt; stone setts between the tram rails
      float setts = avenue ? 1.0 - smoothstep(2.75, 2.8, ax) : 0.0, pat = step(0.80, h21(floor(p / vec2(3.7, 5.3)))); c = vec3(0.036, 0.036, 0.040) * (0.72 + 0.7 * mix(0.5, fine, detail)) * (1.0 - 0.3 * pat);
      float pool = smoothstep(0.52, 0.68, big + 0.13 * smoothstep(1.4, 0.0, abs((avenue ? ax : 0.0) - ${f(CITY.curb)}))); wet = mix(0.72, 1.0, pool); rough = mix(0.62, 0.05, pool);
      if (setts > 0.0) { vec2 s = p / vec2(0.21, 0.13); s.x += 0.5 * mod(floor(s.y), 2.0); vec2 id = floor(s), g = abs(fract(s) - 0.5); float j = smoothstep(0.36, 0.5, max(g.x, g.y)) * detail, h = h21(id); c = mix(c, vec3(0.05, 0.048, 0.046) * (0.5 + h) * (1.0 - 0.7 * j), setts); bump = (h - 0.5) * 0.10 * detail; wet = mix(wet, 0.9 * (1.0 - 0.7 * j), setts); rough = mix(rough, 0.4, setts); }
      if (avenue) for (int i = 0; i < 2; i++) { float r = abs(abs(ax - 1.6) - 0.72); float rail = smoothstep(0.045, 0.03, r) * exp(-d * 0.004); c = mix(c, vec3(0.10), rail); rough = mix(rough, 0.22, rail); wet = mix(wet, 1.0, rail); }
      vec2 m = vec2(mod(p.x + 4.4, 8.8) - 4.4, mod(p.y + 9.0, 28.0) - 14.0); float mh = length(m - vec2(0.9, 0.0)); if (!avenue || ax > 3.2) c *= 1.0 - 0.6 * smoothstep(0.03, 0.0, abs(mh - 0.36)) * detail;
      float q = mod(${f(CITY.front + CITY.street)} - p.y, ${f(CITY.period)}); if (ax < ${f(CITY.curb)}) { float l = max(smoothstep(0.09, 0.06, abs(q - 3.0)), smoothstep(0.09, 0.06, abs(q - 13.2))); c = mix(c, vec3(0.26), l * 0.7 * smoothstep(0.25, 0.6, fine * 0.5 + big * 0.7)); }
    }
    float rip = ripples(p) * exp(-d * 0.11) * smoothstep(0.55, 0.05, rough); vec2 slope = (vec2(vn(p * 7.0 + 3.0), vn(p * 7.0 + 17.0)) - 0.5) * 0.10 * rough * detail + bump + rip * 0.05;
    vec3 N = normalize(vec3(slope.x, 1.0, slope.y)), R = reflect(-V, N); R.y = abs(R.y) + 1e-3;
    float nv = clamp(dot(N, V), 0.0, 1.0), fres = 0.03 + 0.97 * pow(1.0 - nv, 5.0); fres = mix(fres, fres * 0.55 + 0.02, rough) * wet;
    vec3 light = LAMP * lampLight(vP, vec3(0.0, 1.0, 0.0)) * (1.0 + 1.6 * uFold) + signLight(p.y, sign(p.x), 0.5) * (avenue ? 0.30 : 0.05) + vec3(1.0, 0.66, 0.4) * 0.35 * smoothstep(6.0, 0.0, abs(ax - ${f(CITY.half)})) * (avenue ? 1.0 : 0.0) + mix(vec3(0.03, 0.026, 0.034), vec3(0.95, 0.66, 0.52), uFold);
    if (p.y > ${f(CITY.front - 1)}) light += vec3(1.0, 0.66, 0.4) * 0.5 * smoothstep(8.0, 0.0, p.y - ${f(CITY.front)}) * smoothstep(${f(CITY.half - 1)}, ${f(CITY.half + 2)}, ax);
    vec3 up = mix(vec3(0.05, 0.034, 0.036), vec3(0.55, 0.36, 0.26) * (0.35 + 1.3 * pow(vn(p * 1.3 + R.xz * 6.0), 3.0)), uFold) ; // the sky, or what hangs in its place
    vec3 refl = mirrored(vP, R, rough); refl = mix(refl, up, smoothstep(0.35, 0.8, R.y));
    return c * light * (1.0 - 0.35 * wet) + refl * fres * 1.5;
  }

  void main() {
    int kind = int(vTag.x + 0.5); vec3 N = normalize(vN), V = normalize(vEye - vP), c;
    if (kind == ${KIND.ground}) c = ground(V);
    else if (kind == ${KIND.roof}) c = roof();
    else if (kind == ${KIND.glow}) c = vTag.z == 7.0 ? vec3(1.0, 0.66, 0.36) * vTag.w * 0.022 : vec3(1.0, 0.70, 0.38) * vTag.w * 0.028;
    else if (kind == ${KIND.trim} || kind == ${KIND.dark}) {
      vec3 base = kind == ${KIND.dark} ? (vTag.z > 100.0 ? vec3(0.15, 0.085, 0.045) * (0.6 + 0.6 * h11(floor(vWall.x * 5.0) + vTag.z)) : vec3(0.05)) : paint(vTag.z, int(vTag.y + 0.5));
      base *= 0.55 + 0.6 * vn(vec2(vWall.x * 1.3, vWall.y * 0.7) + vTag.z); vec3 above = mix(vec3(0.020, 0.017, 0.024), vec3(0.11, 0.075, 0.06), uFold);
      c = base * (LAMP * lampLight(vP, N) * 0.8 + vec3(1.0, 0.62, 0.36) * 0.05 * exp(-vP.y * 0.055) * max(0.0, 0.7 - N.y) + above * (0.6 + 0.4 * N.y));
      vec3 R = reflect(-V, N); c += LAMP * pow(max(dot(R, normalize(vec3(lampAt(vP).x, 4.3, lampAt(vP).y) - vP)), 0.0), 40.0) * lampLight(vP, N) * 0.25;
    } else {
      float shine; c = wall(V, N, shine);
      if (shine > 0.0) { float fr = 0.04 + 0.6 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 4.0); c += fr * uHaze.rgb * (0.4 + 0.6 * vn(vP.zy * vec2(0.3, 0.5) + V.xy * 5.0)) * shine * 0.7; }
    }
    gl_FragColor = vec4(mist(c, vP.y), 1.0);
  }`;

/** `strip`: the uniform that will hold what takeStrip returns. */
export function cityMaterial(U, { fronts, rooms, shops, strip }) {
  return clipShader({ uniforms: { ...U, tFront: { value: fronts }, tRoom: { value: rooms }, tShop: { value: shops }, tStrip: strip }, vertexShader: VERTEX, fragmentShader: FRAGMENT });
}

/** A sheet of equal pictures becomes a texture with one layer each, so that they can repeat and shrink without running into one another. */
export function layers(img, cols, rows, { gray = 0, repeat = false, aniso = 8 } = {}) {
  const w = img.width / cols, h = img.height / rows, cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
  const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0); const src = g.getImageData(0, 0, img.width, img.height).data;
  // `gray`: the rows of the sheet are channels of the same picture
  const n = gray ? cols : cols * rows, out = new Uint8Array(w * h * 4 * n), from = new Uint32Array(src.buffer), to = new Uint32Array(out.buffer);
  for (let l = 0; l < n; l++) for (let y = 0; y < h; y++) {
    let o = (l * h + y) * w;
    if (gray) { for (let x = 0; x < w; x++, o++) for (let c = 0; c < gray; c++) out[o * 4 + c] = src[(((c + 1) * h - 1 - y) * img.width + l * w + x) * 4]; } else { const s = ((Math.floor(l / cols) + 1) * h - 1 - y) * img.width + (l % cols) * w; to.set(from.subarray(s, s + w), o); }
  }
  const t = new THREE.DataArrayTexture(out, w, h, n);
  t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = aniso;
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping; t.needsUpdate = true;
  return t;
}

/** The fronts along the avenue (left, right) and across from the hotel, flat on, for the wet road to reflect. */
export function takeStrip(renderer, scene) {
  const rt = new THREE.WebGLRenderTarget(1024, 384, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, depthBuffer: true, stencilBuffer: false });
  rt.texture.wrapS = THREE.ClampToEdgeWrapping;
  const L = CITY.period * 4, target = renderer.getRenderTarget(), auto = renderer.autoClear, cam = new THREE.OrthographicCamera(-L / 2, L / 2, 48, 0, 0.1, 40);
  renderer.autoClear = false; renderer.setRenderTarget(rt); renderer.clear(true, true, false);
  const shot = (row) => { rt.viewport.set(0, row * 128, 1024, 128); rt.scissor.set(0, row * 128, 1024, 128); rt.scissorTest = true; renderer.setRenderTarget(rt); cam.updateMatrixWorld(true); renderer.render(scene, cam); };
  cam.position.set(0, 0, CITY.front - L / 2); // the left picture runs from the hotel into the distance, the right one the other way
  cam.rotation.y = Math.PI / 2; shot(0);
  cam.rotation.y = -Math.PI / 2; shot(1);
  cam.position.set(0, 0, CITY.front + 7); cam.rotation.y = 0; cam.left = -86; cam.right = 86; cam.updateProjectionMatrix(); shot(2);
  renderer.setRenderTarget(target); renderer.autoClear = auto;
  return rt.texture;
}
