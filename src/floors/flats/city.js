import * as THREE from 'three';
import { clipShader } from '../common.js';
import { mulberry32 } from '../../core/noise.js';
import { GRADIENT_GLSL, SKY_U, SUN_AZ } from './sky.js';
import { MIRROR_LAYER } from './water.js';

/*
 * The other place: a city of a thousand towers standing in the same water, in the middle of its night, round a lake
 * as large as a visitor can walk. Two of its towers have no top: the elevator's own building, behind the gate, and the
 * one across the water. Everything is one draw of boxes; the shader finds windows, lifts and floodlight on them.
 */

const TOWER = 0, CROWN = 1, ENDLESS = 2, TRAIN = 3, TRACK = 4, BOAT = 5;
const D2R = Math.PI / 180, YAW = -SUN_AZ * D2R; // its main avenue runs toward the sunset
export const CITY_HEIGHT = 3700, SHORE = 300; // metres: the endless towers; the edge of the lake

function layout(high) {
  const r = mulberry32(4711), boxes = [], at = (x, z) => Math.hypot(x, z);
  // x, z, width, depth, bottom, height, kind, seed; direction and speed for what moves
  const add = (x, z, w, d, y, h, kind, seed = r(), move = [0, 0, 0, 0]) => boxes.push({ a: [x, y, z, h], b: [w, d, kind, seed], m: move, far: at(x, z) });
  const PITCH = 74, reach = high ? 25 : 19;
  for (let i = -reach; i <= reach; i++) for (let j = -reach; j <= reach; j++) {
    const x = (i + 0.5) * PITCH, z = (j + 0.5) * PITCH, d = at(x, z);
    if (d < SHORE + 30 || d > PITCH * reach) continue;
    if (Math.abs(x) < 70 && Math.abs(z) < SHORE + 90) continue; // left free for the endless towers
    // a skyline: low along the water, higher behind, in a few crowded quarters
    const inland = Math.min(1, (d - SHORE) / 420), quarter = 0.5 + 0.5 * Math.sin(i * 0.61 + 1.1) * Math.sin(j * 0.47 + 0.6), n = d < SHORE + 160 && r() < 0.6 ? 2 : 1;
    for (let k = 0; k < n; k++) {
      const w = 22 + r() * 26, dd = 22 + r() * 26, ox = n > 1 ? (k - 0.5) * 34 : (r() - 0.5) * 18, oz = (r() - 0.5) * 20, s = r();
      let h = 22 + 46 * r() + (30 + 150 * inland) * r() * (0.35 + quarter);
      if (r() < 0.05 + 0.10 * inland * quarter) h += 90 + 210 * r();
      const ww = n > 1 ? Math.min(w, 31) : w, steps = h > 120 ? (r() < 0.6 ? 3 : 2) : h > 60 && r() < 0.5 ? 2 : 1;
      let y = 0, cw = ww, cd = dd, left = h;
      for (let t = 0; t < steps; t++) { const th = t === steps - 1 ? left : left * (0.5 + r() * 0.2); add(x + ox, z + oz, cw, cd, y, th, TOWER, s); y += th; left -= th; cw *= 0.62 + r() * 0.2; cd *= 0.62 + r() * 0.2; }
      if (h > 105 && r() < 0.62) { // a floodlit crown, and often a needle on it
        const ch = 8 + r() * 16; add(x + ox, z + oz, cw, cd, y, ch, CROWN, s); y += ch;
        if (r() < 0.6) { add(x + ox, z + oz, cw * 0.55, cd * 0.55, y, ch * 0.7, CROWN, s); y += ch * 0.7; }
        if (r() < 0.8) add(x + ox, z + oz, 1.3, 1.3, y, 20 + r() * 34, CROWN, 0.999);
      }
    }
  }
  for (const s of [-1, 1]) { // the endless ones: a podium in steps, then nothing but floors
    const z = s * SHORE; add(0, z, 92, 78, 0, 24, TOWER, 0.31); add(0, z, 72, 64, 24, 30, TOWER, 0.31); add(0, z, 52, 52, 54, CITY_HEIGHT - 54, ENDLESS, 0.3 + 0.1 * s);
  }
  // trains on high tracks, and boats with a lamp at the bow
  for (const [z, y, dir, n] of [[-SHORE + 62, 27, 1, 3], [-SHORE + 52, 27, -1, 3], [SHORE - 60, 27, 1, 2], [-SHORE - 210, 58, 1, 2]]) {
    add(0, z, 3000, 5, y - 2.4, 2, TRACK); for (let x = -1480; x < 1500; x += 74) if (Math.abs(x) > 40) add(x, z, 3, 3, 0, y - 2, TRACK);
    for (let k = 0; k < n; k++) for (let c = 0; c < 7; c++) add(k / n * 2600 + c * 17.2, z, 16.4, 3.2, y, 3.6, TRAIN, 0.2 + 0.1 * k, [dir, 0, 2600, 24 + k * 3]);
  }
  for (const [x, dir] of [[-SHORE + 50, 1], [SHORE - 50, -1]]) { add(x, 0, 5, 3000, 33.6, 2, TRACK); for (let k = 0; k < 3; k++) for (let c = 0; c < 6; c++) add(x, k * 800 + c * 17.2, 3.2, 16.4, 36, 3.6, TRAIN, 0.5, [0, dir, 2400, 21]); }
  for (let k = 0; k < (high ? 110 : 60); k++) { const v = r() < 0.5, d = r() < 0.5 ? -1 : 1, lane = (r() < 0.5 ? -1 : 1) * (SHORE - 100 + r() * 90 + (r() < 0.4 ? PITCH * 4 : 0)); add(v ? lane : r() * 2400, v ? r() * 2400 : lane, 2.6, 2.6, 0.8, 1.6, BOAT, r(), v ? [0, d, 2400, 5 + r() * 8] : [d, 0, 2400, 5 + r() * 8]); }
  return boxes.sort((p, q) => p.far - q.far); // near ones first: they hide most of the rest
}

export function nightCity({ quality }) {
  const list = layout(quality === 'high'), g = new THREE.InstancedBufferGeometry(), unit = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  // the underside is never seen
  const idx = unit.index.array; g.setIndex([...idx.slice(0, 18), ...idx.slice(24)]);
  g.setAttribute('position', unit.attributes.position); g.setAttribute('normal', unit.attributes.normal);
  for (const k of ['a', 'b', 'm']) g.setAttribute(`i${k.toUpperCase()}`, new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((o) => o[k])), 4));

  const { uGrad, uRing, uBelow, uGlow, uTime } = SKY_U;
  const uniforms = { uGrad, uRing, uBelow, uGlow, uTime, uClimb: { value: 1 } };
  const m = new THREE.Mesh(g, clipShader({
    uniforms,
    vertexShader: /* glsl */`
      attribute vec4 iA, iB, iM; uniform float uTime;
      varying vec3 vP; varying vec2 vF; flat varying vec4 vK; flat varying vec3 vN; flat varying vec2 vS;
      void main() {
        vec3 size = vec3(iB.x, iA.w, iB.y), q = position * size, p = iA.xyz;
        if (iM.z > 0.0) p.xz = iM.xy * (mod(dot(iM.xy, p.xz) + uTime * iM.w, iM.z) - iM.z * 0.5) + abs(iM.yx) * p.xz; // round and round its own street
        p += q;
        vN = normal; vS = vec2(abs(normal.x) > 0.5 ? size.z : size.x, iA.w);
        vF = vec2(abs(normal.x) > 0.5 ? q.z * normal.x : -q.x * normal.z, p.y); if (abs(normal.y) > 0.5) vF = q.xz;
        vK = vec4(iB.z, iB.w, iA.y, dot(normal.xz, iM.xy));
        vec4 wp = modelMatrix * vec4(p, 1.0); vP = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        // @clip
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */`
      ${GRADIENT_GLSL}
      uniform float uTime, uClimb;
      varying vec3 vP; varying vec2 vF; flat varying vec4 vK; flat varying vec3 vN; flat varying vec2 vS;
      float h1(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
      /** Share of a pixel, w wide, that lies between lo and hi. */
      float span(float f, float lo, float hi, float w) { return clamp((min(f + w * 0.5, hi) - max(f - w * 0.5, lo)) / w, 0.0, 1.0); }
      /** The same with soft shoulders: windows are close to the size of a pixel, and hard dots would sparkle. */
      float soft(float f, float lo, float hi, float w) { return smoothstep(lo - w, lo + w, f) * (1.0 - smoothstep(hi - w, hi + w, f)); }
      vec3 lamp(float h) { return h < 0.62 ? vec3(1.0, 0.60, 0.27) : h < 0.84 ? vec3(1.0, 0.76, 0.48) : h < 0.95 ? vec3(0.70, 0.85, 1.0) : vec3(0.42, 0.62, 1.0); }

      void main() {
        float kind = vK.x, seed = vK.y; vec2 px = max(fwidth(vF), vec2(1e-3));
        // it is only where the night is: in the water beyond the ring, above it inside; and there it grows from the ground up as the ring goes by
        float edge = 0.0, inWater = step(cameraPosition.y, 0.0);
        if (inWater > 0.5) { if (length(flCrossing(vP) - uRing.xy) < uRing.z) discard; }
        else { float grown = max(uRing.z - length(vP.xz - uRing.xy), 0.0) * uClimb; if (vP.y > grown) discard; edge = exp((vP.y - grown) / (4.0 + grown * 0.03)) * (1.0 - smoothstep(2500.0, 5000.0, uRing.z)); }

        vec3 toP = vP - cameraPosition; float dist = length(toP); vec3 dir = toP / dist;
        float side = 0.62 + 0.38 * vN.x + 0.2 * vN.z, up = step(0.5, abs(vN.y));
        vec3 body = mix(vec3(0.0065, 0.0090, 0.0185), vec3(0.0165, 0.0140, 0.0170), fract(seed * 13.7)) * side, light = vec3(0.0);
        body += vec3(0.100, 0.052, 0.028) * exp(-vP.y / 13.0) * uGlow * (0.5 + 0.8 * fract(seed * 23.0)) * (1.0 - up);            // the streets shine up the walls
        body += (1.0 - inWater) * vec3(0.080, 0.028, 0.016) * exp(-vP.y / 30.0) * (0.35 + 0.65 * max(vN.z, 0.0)) * (1.0 - up); // and the day in the water does

        if (kind < 2.5 && kind != 1.0) {
          float endless = step(1.5, kind), office = step(0.55, fract(seed * 17.3));
          vec2 cell = mix(vec2(2.5 + 1.6 * fract(seed * 7.7), 3.5 + 0.5 * fract(seed * 3.1)), vec2(2.75, 4.0), endless), q = vF / cell, w = px / cell; q.x += 0.5;
          vec2 id = floor(q), f = q - id; float far = smoothstep(0.20, 0.48, max(w.x, w.y));
          float share = mix(0.10 + 0.26 * fract(seed * 5.9), 0.50, endless), rowH = h1(vec3(id.y, seed * 91.0, 3.0 + vN.x + vN.z * 2.0)), row = step(0.90 - 0.10 * office, rowH) + 0.45 * step(rowH, 0.12);
          float s2 = seed * 57.0 + vN.x * 3.0 + vN.z * 7.0, h = h1(vec3(id, s2)), b = h1(vec3(id.yx, s2 + 9.0)), c = h1(vec3(id * 1.7, s2 + 4.0));
          float on = max(step(h, share), step(1.0, row) * step(0.08, h)) * step(h1(vec3(id, s2 + 21.0)) * 0.55 + 0.42 * min(vP.y / 900.0, 1.0), uGlow * 1.01 - 0.005);
          // a dot of three by three pixels comes out of the antialiasing as a cross: small windows grow taller, and lit rows join up
          float small = smoothstep(0.09, 0.17, w.x), strip = small * step(1.0, row); small = 0.13 * (small - strip); strip *= 0.45;
          float pane = soft(f.x, 0.20 - strip, 0.80 + strip, w.x * 0.9) * soft(f.y, 0.20 - small, 0.78 + small, w.y * 0.9), split = 1.0 - 0.75 * span(f.x, 0.475, 0.525, w.x) * (1.0 - smoothstep(0.05, 0.11, w.x));
          vec3 near = lamp(mix(c, c * 0.7, step(1.0, row))) * on * pane * split * (0.16 + 1.7 * b * b * b * b + 0.22 * step(1.0, row)) * (0.55 + 0.75 * f.y);
          // too small to count: patches of more and less, no finer than the pixel
          vec2 s = exp2(ceil(log2(max(w * 2.0, 1.0)))); float patches = h1(vec3(floor(q / s), s2 + s.x)), wide = h1(vec3(floor(q / vec2(6.0, 5.0)), s2));
          vec3 mean = vec3(1.0, 0.64, 0.33) * share * 0.30 * (0.15 + 1.5 * patches * patches + 0.5 * wide) * smoothstep(0.30 * min(vP.y / 900.0, 1.0), 1.0, uGlow);
          light += mix(near, mean, far) * (1.0 - up);
          float pier = span(f.x, 0.0, 0.13, w.x) + span(f.x, 0.87, 1.0, w.x);
          body *= (1.0 + 0.9 * pier) * (0.78 + 0.22 * span(f.y, 0.0, 0.86, w.y));
          light *= step(px.x * 0.5, vS.x * 0.5 - abs(vF.x)); // dark corners

          if (endless > 0.5) {
            float band = vP.y / 64.0, bf = fract(band); // every sixteenth floor is a lit gallery
            light += vec3(1.0, 0.66, 0.36) * span(bf, 0.0, 0.034, px.y / 64.0) * 1.15 * uGlow;
            // three glass shafts up the middle of each face, a car in every stretch of them
            float sx = vF.x / 5.4 + 1.5, k = floor(sx), sf = (sx - k - 0.5) * 5.4;
            if (k >= 0.0 && k < 3.0) {
              float glass = span(sf, -2.2, 2.2, px.x), L = 210.0, y = vP.y + k * 71.0, cellY = floor(y / L), ph = h1(vec3(cellY, k + 2.0, s2));
              float t = uTime * (0.045 + 0.03 * ph) + ph * 7.0, go = abs(fract(t) * 2.0 - 1.0); go = smoothstep(0.06, 0.94, go); // it rests at both ends
              float car = (y - cellY * L) - 8.0 - go * (L - 16.0), glow = exp(-abs(car) / 7.0);
              light = mix(light, vec3(0.030, 0.034, 0.045) * (0.6 + 0.4 * step(0.5, fract(vP.y / 4.0))) + vec3(1.0, 0.70, 0.40) * glow * 0.20, glass);
              light += vec3(2.7, 1.95, 1.18) * span(sf, -1.75, 1.75, px.x) * span(car, -2.9, 2.9, px.y) * uGlow;
              light += vec3(0.55, 0.36, 0.18) * (span(sf, -2.7, -2.3, px.x) + span(sf, 2.3, 2.7, px.x)) * uGlow;
            }
          }
        } else if (kind < 1.5) { // stone under floodlight; needles end in a red lamp that breathes
          float y = vP.y - vK.z, tone = fract(seed * 29.0);
          vec3 flood = tone < 0.62 ? vec3(1.0, 0.63, 0.32) : tone < 0.80 ? vec3(0.30, 0.86, 0.78) : tone < 0.92 ? vec3(0.95, 0.24, 0.16) : vec3(0.72, 0.82, 1.0);
          light += flood * uGlow * exp(-y / 11.0) * 0.85 * (0.62 + 0.38 * cos(vF.x * 2.6) * (1.0 - smoothstep(0.6, 1.6, px.x))) * (1.0 - up);
          if (seed > 0.99) light = vec3(2.6, 0.22, 0.12) * smoothstep(vS.y - 4.5, vS.y - 1.0, y) * (0.55 + 0.45 * sin(uTime * 1.7 + vP.x)) * uGlow;
        } else if (kind < 3.5) {
          float u = (vF.x / 16.4 + 0.5) * 9.0, v = (vP.y - vK.z) / 3.6;
          light += vec3(1.0, 0.78, 0.50) * span(fract(u), 0.14, 0.86, px.x * 0.55) * span(v, 0.42, 0.80, px.y / 3.6) * 1.7 * uGlow * (1.0 - up);
        } else if (kind < 4.5) {
          light += vec3(1.0, 0.72, 0.42) * span(fract(vF.x / 24.0), 0.46, 0.54, px.x / 24.0) * 0.9 * uGlow * step(20.0, vS.x) * (1.0 - up);
        } else light += (vK.w > 0.5 ? vec3(3.0, 2.5, 1.9) : vK.w < -0.5 ? vec3(2.4, 0.22, 0.10) : vec3(0.7, 0.45, 0.22)) * uGlow;

        vec3 col = body + light + vec3(0.50, 0.42, 0.75) * edge * (1.0 - up);
        float haze = 1.0 - exp(-dist * 0.0010), high = smoothstep(1500.0, ${CITY_HEIGHT.toFixed(1)}, vP.y); // the endless ones are lost in the dark, not cut off
        dir.y = abs(dir.y) * 0.85 + 0.004;
        gl_FragColor = vec4(mix(col, flNightSky(normalize(dir)), max(haze * (1.0 - 0.45 * high), high)), 1.0);
      }`,
  }));
  m.rotation.y = YAW; m.updateMatrixWorld(true);
  m.frustumCulled = false; m.name = 'night-city'; m.renderOrder = -1001; // before the sky, so that the sky it hides costs nothing
  /** Where it can be seen: 'water', 'both' while the ring runs, 'above' or null. Nowhere still means drawing no boxes, so that its shader is ready when the time comes. */
  const show = (where) => { g.instanceCount = where ? list.length : 0; m.layers.mask = where === 'water' ? 1 << MIRROR_LAYER : where === 'above' ? 1 : 1 | (1 << MIRROR_LAYER); };
  show(null);
  return { mesh: m, uniforms, show };
}
