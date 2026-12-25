import * as THREE from 'three';
import { clipShader } from '../common.js';
import { CAR_GLSL, carUniforms } from './car.js';

/*
 * Earth, its air and the sky behind it.
 *
 * One dome is drawn around the eye and everything on it is worked out per pixel, in kilometres:
 * where the view ray meets the ground, the relief-mapped cloud deck above it, the sunlight that
 * reaches both through the air, and the light the air itself scatters. Nothing here depends on
 * where the visitor stands, so the planet never slides about as they walk.
 *
 * Ground maps cover the strip the station flies over (scripts/bake/orbit/earth.py): the first
 * axis runs along the track, the second across it. A small map of the whole planet takes over
 * outside the strip, which only shows when the Earth is seen from much further away (stage.js).
 */

export const R = 6371, ALT = 400, TOP = R + 100; // km
export const STRIP = { a0: -20, a1: 32, c0: -20, c1: 20 }; // degrees covered by the baked maps
const DEG = Math.PI / 180;
export const LIMB = Math.acos(R / (R + ALT)); // how far the edge of the Earth lies below level

/* ---------- sunlight left after crossing the air: x = sun height above level, y = altitude ---------- */

const BETA_R = [5.802e-3, 13.558e-3, 33.1e-3], BETA_M = 4.4e-3, BETA_O = [0.65e-3, 1.881e-3, 0.085e-3];
const LUT = { w: 256, h: 32, mu0: -0.25, mu1: 0.5 };

export function sunThroughAir(h, mu, out = [0, 0, 0]) {
  const r = R + h, b2 = r * r * (1 - mu * mu);
  // light that grazes the ground is cut softly: the sun has a width and the horizon has hills
  const graze = mu < 0 ? (Math.sqrt(b2) - R) / 6 : 1;
  const open = Math.min(1, Math.max(0, graze + 0.5));
  if (open <= 0) { out[0] = out[1] = out[2] = 0; return out; }
  const len = -r * mu + Math.sqrt(Math.max(TOP * TOP - b2, 0)), n = 48;
  let dr = 0, dm = 0, dz = 0;
  for (let i = 0; i < n; i++) {
    const x = (i + 0.5) / n, t = len * x, y = Math.max(0, Math.sqrt(r * r + t * t + 2 * r * mu * t) - R);
    dr += Math.exp(-y / 8); dm += Math.exp(-y / 1.2); dz += Math.max(0, 1 - Math.abs(y - 25) / 15);
  }
  const ds = len / n;
  for (let c = 0; c < 3; c++) out[c] = open * Math.exp(-(BETA_R[c] * dr + BETA_M * dm + BETA_O[c] * dz) * ds);
  return out;
}

function airTable() {
  const { w, h, mu0, mu1 } = LUT, data = new Uint16Array(w * h * 4), c = [0, 0, 0], half = THREE.DataUtils.toHalfFloat;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    sunThroughAir(100 * (j / (h - 1)) ** 2, mu0 + (mu1 - mu0) * i / (w - 1), c);
    const o = (j * w + i) * 4;
    for (let k = 0; k < 3; k++) data[o + k] = half(c[k]);
    data[o + 3] = half(1);
  }
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** Tiling detail below the 2 km of the maps: r = ground mottling, g = cloud billows, b = wind on water. */
function detailTexture(n = 512) {
  const out = new Uint8Array(n * n * 4);
  const layer = (ch, cells, octaves, gain, shape, seed, sx = 1) => {
    const f = new Float32Array(n * n); let amp = 1, sum = 0;
    for (let o = 0; o < octaves; o++) {
      const cy = cells << o, cx = Math.max(2, Math.round(cy * sx)), g = new Float32Array(cx * cy);
      let s = seed * 7919 + o * 104729 + 1;
      for (let i = 0; i < g.length; i++) { s = (s * 16807) % 2147483647; g[i] = s / 2147483647; }
      for (let y = 0; y < n; y++) {
        const v = y / n * cy, y0 = v | 0, fy = v - y0, wy = fy * fy * (3 - 2 * fy), a = y0 * cx, b = ((y0 + 1) % cy) * cx;
        for (let x = 0; x < n; x++) {
          const u = x / n * cx, x0 = u | 0, fx = u - x0, wx = fx * fx * (3 - 2 * fx), x1 = (x0 + 1) % cx;
          f[y * n + x] += amp * shape((g[a + x0] * (1 - wx) + g[a + x1] * wx) * (1 - wy) + (g[b + x0] * (1 - wx) + g[b + x1] * wx) * wy);
        }
      }
      sum += amp; amp *= gain;
    }
    let lo = 1e9, hi = -1e9;
    for (const v of f) { if (v < lo) lo = v; if (v > hi) hi = v; }
    for (let i = 0; i < f.length; i++) out[i * 4 + ch] = 255 * (f[i] - lo) / (hi - lo);
  };
  layer(0, 8, 6, 0.62, (v) => v, 3);
  layer(1, 8, 6, 0.55, (v) => 1 - Math.abs(v * 2 - 1), 5);
  layer(2, 6, 5, 0.6, (v) => v, 9, 0.34);
  for (let i = 3; i < out.length; i += 4) out[i] = 255;
  const t = new THREE.DataTexture(out, n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** Vertex shader for things infinitely far away: the camera's position is dropped. */
export const FAR_VS = /* glsl */`
  varying vec3 vDir;
  void main() {
    vDir = position;
    vec4 mvPosition = vec4(mat3(viewMatrix) * position, 1.0);
    // @clip
    gl_Position = projectionMatrix * mvPosition;
  }`;

/** Height in km at which a ray passes the ground (negative = it hits). uUp: from the centre of the Earth to the eye, uEye km away. */
export const PASS_GLSL = /* glsl */`
  uniform vec3 uUp; uniform float uEye;
  float passHeight(vec3 d) { return dot(d, uUp) < 0.0 ? uEye * length(cross(d, uUp)) - ${R.toFixed(1)} : 1e4; }`;

/**
 * `space` = { up, fwd, right }: the station's frame over the Earth, as world directions.
 * `over` = { up, eye }: uniforms for where the eye is, as a direction from the centre of the Earth and km from it.
 * `maps` = baked textures { strip, tint, globe, milky, car }.
 */
export function buildEarth(space, over, maps, quality) {
  const steps = quality === 'high' ? { relief: 9, shade: 4, shadow: 5, air: 8, limb: 14 } : { relief: 5, shade: 2, shadow: 3, air: 5, limb: 10 };
  const uniforms = {
    tStrip: { value: maps.strip }, tTint: { value: maps.tint }, tGlobe: { value: maps.globe }, tMilky: { value: maps.milky }, ...carUniforms(maps.car),
    tDetail: { value: detailTexture() }, tAir: { value: airTable() },
    uUp: over.up, uEye: over.eye, uTop: { value: space.up }, uFwd: { value: space.fwd }, uRight: { value: space.right },
    uTravel: { value: 0 }, uDrift: { value: 0 },
    uLight: { value: new THREE.Vector3(0, 0, -1) }, uGlint: { value: new THREE.Vector3(0, 0, -1) }, uSun: { value: new THREE.Vector3(0, 0, -1) }, uMoon: { value: new THREE.Vector3(0, 1, 0) },
    uCore: { value: new THREE.Vector3() }, uPole: { value: new THREE.Vector3() }, uSunColor: { value: new THREE.Color(1, 1, 1) }, uSunSize: { value: 0.0052 }, uDay: { value: 11 }, uStars: { value: 0.16 }, uAir: { value: 0.74 }, uTint: { value: new THREE.Color(1, 1, 1) }, uDisc: { value: 1 }, uBeyond: { value: 0 }, uRoom: { value: 0 }, uFar: { value: 0 },
  };
  const { a0, a1, c0, c1 } = STRIP;
  const material = clipShader({
    uniforms,
    vertexShader: FAR_VS,
    fragmentShader: /* glsl */`
      uniform sampler2D tStrip, tTint, tGlobe, tMilky, tDetail, tAir;
      uniform vec3 uCore, uPole, uTop, uFwd, uRight, uLight, uGlint, uSun, uMoon, uSunColor, uTint;
      uniform float uAir, uTravel, uDrift, uSunSize, uDay, uStars, uDisc, uBeyond, uRoom, uFar;
      varying vec3 vDir;
      const float RE = ${R.toFixed(1)}, SHELL = ${TOP.toFixed(1)}, PI = 3.14159265;
      const vec3 BETA_R = vec3(${BETA_R}), BETA_O = vec3(${BETA_O}); const float BETA_M = ${BETA_M};
      ${PASS_GLSL}

      // places on the ground are kilometres along and across the track
      vec2 track(vec3 n) { return vec2(atan(dot(n, uFwd), dot(n, uTop)) + uTravel, asin(clamp(dot(n, uRight), -1.0, 1.0))) * RE; }
      const vec2 KM0 = vec2(${(a0 * DEG * R).toFixed(2)}, ${(c0 * DEG * R).toFixed(2)}), PER_KM = 1.0 / vec2(${((a1 - a0) * DEG * R).toFixed(2)}, ${((c1 - c0) * DEG * R).toFixed(2)});
      vec2 gx, gy; // how the ground moves under one pixel, kept from before any branching
      /** How much of the fine maps is left here: all of it, except past the edges of the strip. */
      float within(vec2 uv) { vec2 e = min(uv, 1.0 - uv); return smoothstep(0.0, 0.02, min(e.x, e.y)); }
      const vec2 ROUND = vec2(${(1 / (2 * Math.PI * R)).toExponential(6)}, ${(1 / (Math.PI * R)).toExponential(6)});
      vec2 half2(vec2 km) { vec2 uv = km * ROUND + 0.5; return vec2(uv.x, clamp(uv.y, 0.002, 0.998) * 0.5); }
      vec4 wide(vec2 km, float lower) { return textureGrad(tGlobe, half2(km) + vec2(0.0, lower * 0.5), gx * ROUND * vec2(1.0, 0.5), gy * ROUND * vec2(1.0, 0.5)); }
      // brightness of the ground, relief, cloud, city lights
      vec4 strip(vec2 uv) { return textureGrad(tStrip, uv, gx * PER_KM, gy * PER_KM); }
      vec3 groundAt(vec2 km, out float rel) {
        vec2 uv = (km - KM0) * PER_KM; float k = within(uv); vec3 c = vec3(0.0); rel = 0.0;
        if (k > 0.0) { vec4 s = strip(uv); c = textureGrad(tTint, uv, gx * PER_KM, gy * PER_KM).rgb; c = pow(c * min(s.r / max(dot(c, vec3(0.299, 0.587, 0.114)), 0.02), 3.0), vec3(2.2)); rel = s.g; }
        if (k < 1.0) { vec3 g = wide(km, 0.0).rgb; c = mix(pow(g, vec3(2.2)), c, k); rel = mix(g.b > g.r * 1.25 ? 0.0 : 0.65, rel, k); }
        return c;
      }
      vec3 detail(vec2 km, float size) { return textureGrad(tDetail, km / size, gx / size, gy / size).rgb; }

      vec3 sunlight(float h, float mu) {
        return texture2D(tAir, vec2((mu - ${LUT.mu0.toFixed(2)}) / ${(LUT.mu1 - LUT.mu0).toFixed(2)} * ${((LUT.w - 1) / LUT.w).toFixed(5)} + ${(0.5 / LUT.w).toFixed(5)}, sqrt(clamp(h, 0.0, 100.0) * 0.01) * ${((LUT.h - 1) / LUT.h).toFixed(5)} + ${(0.5 / LUT.h).toFixed(5)})).rgb * uTint;
      }
      float cloudAt(vec2 km) { km -= vec2(uDrift, uDrift * 0.4); vec2 uv = (km - KM0) * PER_KM; float k = within(uv); return (k > 0.0 ? strip(uv).b * k : 0.0) + (k < 1.0 ? wide(km, 1.0).r * (1.0 - k) : 0.0); }
      float townsAt(vec2 km) { vec2 uv = (km - KM0) * PER_KM; float k = within(uv); return (k > 0.0 ? strip(uv).a * k : 0.0) + (k < 1.0 ? wide(km, 1.0).g * (1.0 - k) : 0.0); }
      float topOf(float d) { return d < 0.03 ? 0.0 : 0.8 + 11.0 * d * d * (1.5 - 0.5 * d); } // thick cloud is tall cloud

      /** The painted sky: the Milky Way behind the stars. */
      vec3 night(vec3 d) {
        vec3 g = vec3(dot(d, uCore), dot(d, uPole), dot(d, cross(uCore, uPole)));
        return textureLod(tMilky, vec2(atan(g.z, g.x) / (2.0 * PI) + 0.5, asin(clamp(g.y, -1.0, 1.0)) / ${(105 * DEG).toFixed(5)} + 0.5), 0.0).rgb * uStars;
      }
      ${CAR_GLSL}

      void main() {
        vec3 D = normalize(vDir);
        float fine = length(fwidth(D)) * 0.7;
        float down = -dot(D, uUp), pass = uEye * length(cross(D, uUp)); // closest approach to the centre
        float alt = down > 0.0 ? pass - RE : 1e4;
        float width = max(fwidth(alt), 0.05);
        // keep the ground position continuous past the edge so texture filtering has something to hold on to
        float bg = min(pass, RE * 0.999995), tg = uEye * abs(down) - sqrt(RE * RE - bg * bg);
        vec3 N = normalize(uUp * uEye + D * tg);
        vec2 km = track(N);
        gx = dFdx(km); gy = dFdy(km);
        float longest = max(length(gx), length(gy)); if (longest > 900.0) { gx *= 900.0 / longest; gy *= 900.0 / longest; }

        vec3 col = vec3(0.0);
        float onGround = down > 0.0 && alt < 60.0 ? clamp(0.5 - alt / width, 0.0, 1.0) : 0.0;

        /* ---------- beyond the Earth ---------- */
        if (onGround < 1.0) {
          if (uBeyond > 0.0) col += beyond(D, fine, fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))));
          else col += night(D) * smoothstep(10.0, 90.0, alt);
          float off = acos(clamp(dot(D, uSun), -1.0, 1.0)), r = off / uSunSize;
          col += uSunColor * uDisc * 90.0 * (1.0 - smoothstep(0.9, 1.1, r)) * (0.55 + 0.45 * sqrt(max(1.0 - r * r, 0.0)));
        }

        float tEnd = uEye * down + sqrt(max(SHELL * SHELL - pass * pass, 0.0));
        /* ---------- ground, sea and cloud ---------- */
        if (onGround > 0.0) {
          vec3 ea = normalize(cross(uRight, N)), ec = normalize(uRight - N * dot(uRight, N)); // along and across the track
          ea *= sign(dot(ea, uFwd) + 1e-6);
          float up = max(-dot(D, N), 0.045);
          vec2 lean = vec2(dot(D, ea), dot(D, ec)) / up;          // how far the ray drifts per km of height
          float mu = dot(N, uLight);
          vec2 toSun = vec2(dot(uLight, ea), dot(uLight, ec)); toSun /= max(length(toSun), 1e-3);
          float climb = max(mu, 0.012) / sqrt(max(1.0 - mu * mu, 1e-3)) + 0.004; // km the light rises per km toward the sun

          // cloud deck as a height field, met by walking down the view ray
          const float ROOF = 12.0; float h = 0.0, hp = ROOF, dp = 0.0, d = 0.0, above = ROOF; vec2 q = km;
          for (int i = 1; i <= ${steps.relief}; i++) {
            float hi = ROOF * pow(1.0 - float(i) / ${steps.relief.toFixed(1)}, 1.35);
            vec2 qi = km - lean * hi; float di = cloudAt(qi), gap = hi - topOf(di);
            if (gap <= 0.0) { float k = above / max(above - gap, 1e-4); h = mix(hp, hi, k); q = km - lean * h; d = cloudAt(q); break; }
            hp = hi; above = gap; q = qi; d = di; h = hi;
          }
          vec3 n1 = detail(q, 160.0), n2 = detail(q.yx + 31.0, 37.0);
          float wisp = (n1.g - 0.55) * 0.55 + (n2.g - 0.55) * 0.45;
          float dd = d + wisp * (0.10 + 0.5 * d) * (1.0 - d * 0.75);
          float cloud = smoothstep(0.05, 0.42, dd);

          vec3 surface = vec3(0.0);
          if (cloud < 0.995) {
            float rel; vec3 albedo = groundAt(km, rel);
            float sea = 1.0 - smoothstep(0.10, 0.27, rel);
            float tilt = (max(rel, 0.30) - 0.65) / 0.35;
            vec3 m1 = detail(km, 90.0), m2 = detail(km.yx, 19.0);
            albedo *= mix(1.0, 0.62 + 0.42 * m1.r + 0.34 * m2.r, 1.0 - sea);
            // shadows thrown by the clouds between here and the sun
            float shade = 0.0;
            for (int i = 0; i < ${steps.shadow}; i++) {
              float s = 3.0 * pow(2.1, float(i)), hs = s * climb; if (hs > ROOF) break;
              float ds = cloudAt(km + toSun * s);
              shade = max(shade, smoothstep(-0.6, 1.4, topOf(ds) - hs) * smoothstep(0.05, 0.35, ds));
            }
            float face = clamp(mu + tilt * 0.16 * sqrt(max(1.0 - mu * mu, 0.0)) * (1.0 - sea), 0.0, 1.0);
            vec3 sun = sunlight(0.4 + max(tilt, 0.0) * 1.5, mu) * uDay;
            float dusk = smoothstep(-0.11, 0.18, mu);
            vec3 skyGlow = vec3(0.30, 0.46, 0.85) * dusk * uDay * 0.045;
            surface = albedo * (sun * face * (1.0 - 0.86 * shade) + skyGlow) * 1.25;
            // moonlight on the night side, just enough to read the coast by
            surface += (albedo * (1.0 + tilt * 0.5) + sea * 0.02) * vec3(0.26, 0.44, 0.86) * 0.026 * max(dot(N, uMoon), 0.0) * (1.0 - dusk);
            // the sun's track on the water: a broad patch, streaked by the wind
            if (sea > 0.0) {
              vec3 H = normalize(uGlint - D); float nh = dot(N, H), t2 = (1.0 - nh * nh) / (nh * nh);
              float wind = 0.004 + 0.018 * m1.b * detail(km, 420.0).b;
              float F = 0.02 + 0.98 * pow(1.0 - max(dot(H, -D), 0.0), 5.0);
              float g = F * exp(-t2 / wind) / (PI * wind * 4.0 * max(up, 0.10) * nh * nh * nh * nh);
              g *= 0.35 + 1.3 * detail(km * vec2(0.3, 1.0), 60.0).b; // slicks and currents
              surface += sunlight(0.2, max(dot(N, uGlint), mu)) * vec3(1.0, 0.86, 0.66) * uDay * g * sea * (1.0 - 0.9 * shade) * 0.32;
              surface += skyGlow * (0.02 + 0.98 * pow(1.0 - up, 5.0)) * sea * 0.9;
            }
            // towns
            float night = 1.0 - smoothstep(-0.10, 0.03, mu);
            if (night > 0.0) {
              float l = townsAt(km); l *= l;
              float spark = 0.45 + 1.4 * m2.r * m2.r * 1.6;
              vec3 lamp = mix(vec3(1.0, 0.42, 0.10), vec3(1.0, 0.78, 0.50), smoothstep(0.02, 0.7, l));
              surface += lamp * l * mix(1.0, spark, clamp(1.4 - longest * 0.25, 0.0, 1.0)) * night * (7.0 + 30.0 * uFar);
            }
            surface += (albedo + vec3(0.02, 0.05, 0.10)) * uRoom * (vec3(0.10, 0.12, 0.17) + vec3(0.62, 0.42, 0.25) * max(-N.z, 0.0) + vec3(0.30, 0.19, 0.10) * max(-N.y, 0.0)); // light from the walls and the floor of the car
          }
          if (cloud > 0.0) {
            // light on the cloud: what stands between it and the sun, and which way its face leans
            float lit = 1.0, near = 0.0;
            for (int i = 0; i < ${steps.shade}; i++) {
              float s = 2.6 * pow(2.3, float(i)); float ts = topOf(cloudAt(q + toSun * s));
              if (i == 0) near = ts;
              lit = min(lit, 1.0 - 0.88 * smoothstep(-0.3, 2.2, ts - h - s * climb));
            }
            float face = clamp(0.62 + (h - near) * 0.30 + (n2.g - 0.5) * 0.7 + (n1.g - 0.5) * 0.5, 0.16, 1.35);
            float muC = mu + 0.012; // seen from up there the sun stands a little higher
            vec3 sun = sunlight(max(h, 0.5), muC) * uDay;
            float dusk = smoothstep(-0.14, 0.18, mu);
            vec3 c = sun * (lit * face * clamp(muC * 2.3 + 0.03, 0.0, 0.70)) * 1.15 + vec3(0.34, 0.48, 0.85) * dusk * uDay * 0.040 * (0.6 + 0.4 * lit);
            c += vec3(0.30, 0.44, 0.78) * 0.060 * max(dot(N, uMoon), 0.0) * (0.35 + 0.65 * face) * (1.0 - dusk);
            float night = 1.0 - smoothstep(-0.10, 0.03, mu);
            if (night > 0.0) { float l = textureLod(tStrip, (km - KM0) * PER_KM, 5.0).a; c += vec3(1.0, 0.52, 0.18) * l * l * night * 1.6; } // towns glowing through
            c += 0.45 * uRoom * (vec3(0.10, 0.12, 0.17) + vec3(0.62, 0.42, 0.25) * max(-N.z, 0.0) + vec3(0.30, 0.19, 0.10) * max(-N.y, 0.0));
            surface = mix(surface, c, cloud);
          }
          col = mix(col, surface, onGround);
          tEnd = mix(tEnd, tg, step(0.5, onGround));
        }

        /* ---------- the air ---------- */
        if (pass < SHELL && down > 0.0) {
          bool ground = onGround > 0.5;
          float t0 = max(uEye * down - sqrt(max(SHELL * SHELL - pass * pass, 0.0)), 0.0);
          float muView = dot(D, uLight), muSun = dot(D, uSun);
          float rayleigh = 0.0597 * (1.0 + muView * muView);
          float mie = 0.0796 * (1.0 - 0.62) / pow(1.0 + 0.6 - 1.55 * muSun, 1.5) + 0.02;
          vec3 depth = vec3(0.0), glow = vec3(0.0); float last = 0.0;
          int n = ground ? ${steps.air} : ${steps.limb};
          for (int i = 0; i < n; i++) {
            float x = (float(i) + 0.5) / float(n), x1 = (float(i) + 1.0) / float(n);
            float y = ground ? 1.0 - (1.0 - x) * (1.0 - x) : x, y1 = ground ? 1.0 - (1.0 - x1) * (1.0 - x1) : x1;
            float ds = (y1 - last) * (tEnd - t0); last = y1;
            vec3 p = uUp * uEye + D * (t0 + (tEnd - t0) * y); float r = length(p), h = max(r - RE, 0.0);
            float dr = exp(-h / 8.0), dm = exp(-h / 1.2);
            vec3 ext = BETA_R * dr + BETA_M * dm + BETA_O * max(0.0, 1.0 - abs(h - 25.0) / 15.0);
            depth += ext * ds * 0.5;
            vec3 s = sunlight(h, dot(p, uLight) / r) / sqrt(uTint); // the air keeps more of its own blue than the ground does
            // light that has already bounced once keeps the twilight blue
            vec3 again = vec3(0.026, 0.046, 0.082) * smoothstep(-0.13, 0.24, dot(p, uLight) / r);
            glow += exp(-depth) * (s * (BETA_R * dr * rayleigh * 1.2 + BETA_M * 0.45 * dm * mie) + again * (BETA_R * dr + BETA_M * dm * 0.6)) * ds;
            depth += ext * ds * 0.5;
          }
          col = col * exp(-depth) + glow * uDay * uAir;
          float skin = pow(clamp(pass / RE, 0.0, 1.0), 26.0) * (1.0 - smoothstep(0.0, 70.0, alt)); // the room behind shines through the air all the way round
          col += uRoom * vec3(0.16, 0.34, 0.80) * skin * (0.8 + 0.5 * dot(normalize(cross(uUp, cross(D, uUp))), vec3(0.0, 1.0, 0.0)));
        }
        // night airglow: a thin green skin 95 km up, gold beneath it
        if (down > 0.0 && alt > 0.0) {
          vec3 e = normalize(uUp * uEye + D * uEye * down);
          float dark = 1.0 - smoothstep(-0.16, 0.04, dot(e, uLight));
          col += (vec3(0.16, 0.34, 0.12) * exp(-pow((alt - 92.0) / 9.0, 2.0)) + vec3(0.10, 0.11, 0.05) * smoothstep(0.0, 60.0, alt) * (1.0 - smoothstep(80.0, 104.0, alt)) * 0.35) * 0.10 * dark;
        }
        gl_FragColor = vec4(max(col, 0.0), 1.0);
      }`,
    side: THREE.BackSide, depthWrite: false, fog: false,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(3000, 32, 16), material);
  sky.frustumCulled = false;
  sky.renderOrder = -1000;
  sky.name = 'earth-and-sky';
  return { sky, uniforms };
}
