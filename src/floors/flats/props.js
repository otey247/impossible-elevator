import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GLSL_NOISE, mulberry32, Simplex } from '../../core/noise.js';
import { clipShader } from '../common.js';
import { GRADIENT_GLSL, SKY_U } from './sky.js';

const { uGrad, uRing, uBelow, uGlow } = SKY_U, HAZE_U = { uGrad, uRing, uBelow, uGlow };

const ni = (g) => (g.index ? g.toNonIndexed() : g);
const TAU = Math.PI * 2;
const V = (x, y, z) => new THREE.Vector3(x, y, z);

/* ---------------------------------- geometry kit ---------------------------------- */

/** Ready for merging: position, normal and one colour per part. */
function part(g, color) {
  g = ni(g);
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  const n = g.attributes.position.count, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.set(color, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}
const at = (g, x, y, z, rx = 0, ry = 0, rz = 0) => { g.rotateX(rx); g.rotateY(ry); g.rotateZ(rz); g.translate(x, y, z); return g; };
const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
const lathe = (pts, seg = 28) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
/** A tube through points; `radius` is a number or a function of 0..1 along it. */
function tube(pts, radius, seg = 24, radial = 8, closed = false) {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => (p.isVector3 ? p : V(...p))), closed, 'centripetal');
  const g = new THREE.TubeGeometry(curve, seg, 1, radial, closed), p = g.attributes.position, r = typeof radius === 'function' ? radius : () => radius, c = V();
  for (let i = 0; i <= seg; i++) {
    curve.getPointAt(closed ? (i / seg) % 1 : i / seg, c);
    const k = r(i / seg);
    for (let j = 0; j <= radial; j++) { const n = i * (radial + 1) + j; p.setXYZ(n, c.x + (p.getX(n) - c.x) * k, c.y + (p.getY(n) - c.y) * k, c.z + (p.getZ(n) - c.z) * k); }
  }
  g.computeVertexNormals();
  return g;
}

/* ---------------------------------- material kit ---------------------------------- */

/**
 * Adds to a standard material: haze that takes the colour of the sky behind it, optional low sun
 * shining through thin cloth or feathers, and shader snippets for surface and movement.
 */
export function prop(mat, { color = '', pars = '', vPars = '', vBegin = '', nBegin = '', through = 0, uniforms = {}, noise = false } = {}) {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, HAZE_U, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vLP; varying vec3 vWorld;\n${vPars}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${nBegin}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${vBegin}\nvLP = transformed;`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n{ vec4 wp = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\nwp = instanceMatrix * wp;\n#endif\nvWorld = (modelMatrix * wp).xyz; }`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vLP; varying vec3 vWorld;\n${noise ? GLSL_NOISE : ''}\n${GRADIENT_GLSL}\n${pars}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${color}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        ${through ? `{ vec3 wn = inverseTransformDirection(normal, viewMatrix); totalEmissiveRadiance += diffuseColor.rgb * vec3(1.5, 0.50, 0.17) * ${through.toFixed(2)} * (1.0 - smoothstep(-0.9, 0.15, dot(wn, vec3(FL_SUNXZ.x, 0.02, FL_SUNXZ.y)))) * flDay(flNight(vWorld)); }` : ''}`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
        { vec3 toP = vWorld - cameraPosition; float d = length(toP); vec3 dir = toP / d; dir.y = 0.008 + abs(dir.y); dir = normalize(dir); float night = flNight(vWorld);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, flGradient(dir) * flDay(night) + flNightSky(dir) * night, (1.0 - exp(-d * 0.0011)) * gl_FragColor.a); }`);
  };
  const key = 'flats' + JSON.stringify([color, pars, vPars, vBegin, nBegin, through, noise]);
  mat.customProgramCacheKey = () => key;
  mat.fog = false;
  return mat;
}

const WOOD = /* glsl */`{
  vec3 q = vLP * vec3(1.0, 1.0, 1.0); float a = snoise(q * vec3(34.0, 7.0, 34.0)), b = snoise(q * vec3(120.0, 26.0, 120.0) + 5.0);
  diffuseColor.rgb *= 0.86 + 0.16 * a + 0.10 * b; }`;

/* ---------------------------------- a table for two ---------------------------------- */

/** A bentwood cafe chair, facing -z. */
function chairParts(wood, cane) {
  const out = [], mir = (a) => [...a, ...a.slice(0, -1).reverse().map(([x, y, z]) => [-x, y, z])];
  out.push(part(tube(mir([[-0.205, 0, 0.255], [-0.190, 0.25, 0.212], [-0.178, 0.46, 0.186], [-0.186, 0.66, 0.226], [-0.158, 0.83, 0.268], [-0.085, 0.905, 0.287], [0, 0.922, 0.291]]), (t) => 0.0125 + 0.0045 * Math.min(1, Math.min(t, 1 - t) * 6), 64, 8), wood));
  out.push(part(tube(mir([[-0.100, 0.455, 0.178], [-0.112, 0.60, 0.206], [-0.088, 0.74, 0.240], [-0.045, 0.805, 0.256], [0, 0.822, 0.260]]), 0.0095, 40, 7), wood));
  for (const s of [-1, 1]) out.push(part(tube([[s * 0.150, 0.455, -0.130], [s * 0.172, 0.22, -0.166], [s * 0.196, 0, -0.205]], (t) => 0.0175 - 0.006 * t, 10, 8), wood));
  const ring = (r, y, k, z = 0) => tube(Array.from({ length: 12 }, (_, i) => [Math.cos(i / 12 * TAU) * r, y, Math.sin(i / 12 * TAU) * r * 0.98 + z]), k, 44, 8, true);
  out.push(part(ring(0.198, 0.458, 0.019), wood));
  out.push(part(ring(0.166, 0.235, 0.0075, 0.012), wood));
  const seat = new THREE.CircleGeometry(0.192, 36); seat.rotateX(-Math.PI / 2);
  const p = seat.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, 0.466 - 0.012 * (1 - Math.hypot(p.getX(i), p.getZ(i)) / 0.192));
  out.push(part(seat, cane));
  return out;
}

export const CANDLE = V(0.03, 1.165, 0.02);

/**
 * Laid for two: long linen, bentwood chairs turned a little from the table, bread, wine, one candle.
 * Everything is in the set's own frame, chairs left and right.
 */
export function tableForTwo(cloth, timeU) {
  const group = new THREE.Group();
  group.name = 'table-for-two';
  const add = (g, m, order = 0) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = !m.transparent; o.renderOrder = order; group.add(o); return o; };

  // linen: a simulated drape, thin enough for the sun behind it to glow through
  {
    const n = Math.round(Math.sqrt(cloth.length / 3)), pos = new Float32Array(cloth.length), idx = [];
    for (let i = 0; i < pos.length; i++) pos[i] = cloth[i] / 32767;
    for (let y = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) { const a = y * n + x; idx.push(a, a + 1, a + n, a + 1, a + n + 1, a + n); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const uv = new Float32Array(n * n * 2); for (let i = 0; i < n * n; i++) { uv[i * 2] = (i % n) / (n - 1); uv[i * 2 + 1] = Math.floor(i / n) / (n - 1); }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    add(g, prop(new THREE.MeshStandardMaterial({ color: 0xe9e3d8, roughness: 0.95, side: THREE.DoubleSide }), {
      through: 0.42, pars: 'varying vec2 vCloth;', vPars: 'varying vec2 vCloth;', vBegin: 'vCloth = uv;',
      color: `{ vec2 e = 0.5 - abs(vCloth - 0.5); float hem = min(e.x, e.y), w = max(fwidth(hem), 1e-4);
        diffuseColor.rgb *= 1.0 - 0.16 * smoothstep(0.0016 + w, 0.0016, abs(hem - 0.022)) - 0.07 * step(hem, 0.022);
        vec2 t = vCloth * 1420.0; float weave = sin(t.x) * sin(t.y); diffuseColor.rgb *= 1.0 + 0.05 * weave * smoothstep(1.2, 0.2, fwidth(t.x)); }`,
    }));
  }

  const wood = [], WALNUT = [0.105, 0.046, 0.022], CANE = [0.46, 0.32, 0.16];
  wood.push(part(at(new THREE.CylinderGeometry(0.455, 0.455, 0.03, 48), 0, 0.728, 0), WALNUT));
  wood.push(part(lathe([[0.03, 0], [0.036, 0.1], [0.05, 0.16], [0.034, 0.24], [0.03, 0.5], [0.045, 0.62], [0.10, 0.71]], 18), WALNUT));
  for (let i = 0; i < 3; i++) { const a = i / 3 * TAU + 0.5; wood.push(part(tube([[0, 0.20, 0], [Math.cos(a) * 0.16, 0.13, Math.sin(a) * 0.16], [Math.cos(a) * 0.31, 0.0, Math.sin(a) * 0.31]], (t) => 0.024 - 0.008 * t, 10, 8), WALNUT)); }
  // left chair drawn up to the table, right one pushed back by whoever stood up
  const seats = [[-0.80, 0.03, -Math.PI / 2 - 0.10], [0.93, 0.16, Math.PI / 2 + 0.42]];
  for (const [x, z, yaw] of seats) { const g = mergeGeometries(chairParts(WALNUT, CANE)); g.rotateY(yaw); g.translate(x, 0, z); wood.push(g); }
  add(mergeGeometries(wood), prop(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.3, side: THREE.DoubleSide }), { noise: true, color: WOOD }));

  // on the table
  const Y = 0.7555, china = [], silver = [], glass = [], linen = [];
  const plate = () => lathe([[0, 0.002], [0.062, 0.002], [0.068, 0], [0.074, 0.004], [0.104, 0.015], [0.133, 0.021], [0.1345, 0.0225], [0.132, 0.024], [0.103, 0.018], [0.074, 0.0075], [0, 0.0065]], 48);
  for (const s of [-1, 1]) {
    const x = s * 0.27;
    china.push(part(plate().translate(x, Y, 0), [0.86, 0.84, 0.80]));
    china.push(part(plate().scale(0.66, 0.8, 0.66).translate(x, Y + 0.012, 0), [0.88, 0.86, 0.82]));
    silver.push(part(tube([[x - 0.10, Y + 0.004, s * 0.165], [x, Y + 0.005, s * 0.168], [x + 0.10, Y + 0.004, s * 0.165]], (t) => 0.0032 + 0.004 * Math.max(0, (s > 0 ? t : 1 - t) - 0.72) * 3, 14, 6), [0.86, 0.85, 0.83]));
    silver.push(part(tube([[x - 0.095, Y + 0.004, s * -0.158], [x, Y + 0.005, s * -0.160], [x + 0.095, Y + 0.004, s * -0.158]], (t) => 0.0032 + 0.0035 * Math.max(0, (s > 0 ? t : 1 - t) - 0.72) * 3, 14, 6), [0.86, 0.85, 0.83]));
    // a napkin folded to a peak on the plate
    const nap = new THREE.ConeGeometry(0.045, 0.105, 4, 5); nap.scale(1, 1, 0.5); nap.rotateY(s * 0.3); nap.translate(x, Y + 0.078, 0); if (s < 0) linen.push(part(nap, [0.80, 0.76, 0.70]));
    const cup = lathe([[0, 0.002], [0.034, 0.003], [0.035, 0.0045], [0.010, 0.010], [0.0042, 0.022], [0.0040, 0.085], [0.010, 0.096], [0.030, 0.118], [0.041, 0.150], [0.040, 0.185], [0.0345, 0.218], [0.0332, 0.218], [0.0385, 0.185], [0.0395, 0.150], [0.028, 0.120], [0, 0.100]], 28);
    glass.push(part(cup.translate(s * 0.135, Y, s * 0.20 - 0.02), [1, 1, 1]));
  }
  // the one they were eating with is thrown down beside the plate
  { const g = new THREE.PlaneGeometry(0.2, 0.15, 14, 10), p = g.attributes.position, sim = new Simplex(5); g.rotateX(-Math.PI / 2); for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setXYZ(i, x * (1 - 0.25 * Math.abs(z) * 6), 0.012 + 0.022 * Math.abs(sim.noise2(x * 14, z * 14)), z + sim.noise2(x * 9, 3) * 0.02); } g.computeVertexNormals(); linen.push(part(g.rotateY(0.5).translate(0.30, Y, -0.24), [0.80, 0.76, 0.70])); }
  const loaf = new THREE.SphereGeometry(1, 20, 12); { const p = loaf.attributes.position, sim = new Simplex(6); for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + 0.05 * sim.noise3(x * 3, y * 3, z * 3) - 0.09 * Math.max(0, 1 - Math.abs(Math.sin(x * 6 + z * 1.2)) * 6) * (y > 0.3 ? 1 : 0); p.setXYZ(i, x * 0.105 * k, Math.max(-0.5, y) * 0.042 * k, z * 0.05 * k); } loaf.computeVertexNormals(); }
  const crust = [part(loaf.rotateY(0.6).translate(-0.05, Y + 0.040, 0.27), [0.42, 0.20, 0.075]), part(box(0.31, 0.016, 0.155).rotateY(0.6).translate(-0.05, Y + 0.008, 0.27), [0.16, 0.075, 0.035]), part(box(0.09, 0.016, 0.034).rotateY(0.6).translate(-0.05 + 0.195 * Math.cos(0.6), Y + 0.008, 0.27 - 0.195 * Math.sin(0.6)), [0.16, 0.075, 0.035])];
  add(mergeGeometries([...china, ...crust]), prop(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.34, clearcoat: 0.6, clearcoatRoughness: 0.12 })));
  add(mergeGeometries(linen), prop(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }), { through: 0.35 }));

  // candlestick, taper and wick
  const [cx, cy, cz] = CANDLE.toArray(), wax = Y + 0.205;
  silver.push(part(lathe([[0, 0], [0.056, 0], [0.058, 0.006], [0.046, 0.014], [0.018, 0.022], [0.010, 0.035], [0.017, 0.052], [0.009, 0.066], [0.0075, 0.13], [0.014, 0.150], [0.009, 0.162], [0.012, 0.176], [0.030, 0.186], [0.031, 0.190], [0.0135, 0.192], [0.0135, 0.206], [0, 0.206]], 28).translate(cx, Y, cz), [0.84, 0.58, 0.27]));
  add(mergeGeometries(silver), prop(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.2, metalness: 1 })));
  const taper = lathe([[0.0112, 0], [0.0105, cy - wax - 0.02], [0.0098, cy - wax - 0.012], [0.006, cy - wax - 0.014], [0, cy - wax - 0.016]], 16).translate(cx, wax, cz);
  add(taper, prop(new THREE.MeshStandardMaterial({ color: 0xf3e6c8, roughness: 0.5 }), { pars: 'uniform float uFlicker;', uniforms: { uFlicker: (timeU.flicker ??= { value: 1 }) }, color: '', through: 0.5 })).material.emissive.setRGB(0.32, 0.12, 0.03);

  // bottle and glasses: dark glass, and glass that is mostly its edges
  add(mergeGeometries([part(lathe([[0, 0.012], [0.030, 0], [0.037, 0.004], [0.0375, 0.185], [0.034, 0.212], [0.018, 0.244], [0.0145, 0.262], [0.0140, 0.300], [0.0165, 0.302], [0.0165, 0.314], [0, 0.314]], 28).translate(0.10, Y, 0.245), [0.012, 0.030, 0.014]), part(new THREE.CylinderGeometry(0.0379, 0.0379, 0.085, 24, 1, true, 0.4, 4.2).translate(0.10, Y + 0.098, 0.245), [0.62, 0.56, 0.44]),
    part(lathe([[0, 0.1015], [0.0275, 0.1205], [0.0375, 0.145], [0.0388, 0.153], [0, 0.153]], 24).translate(-0.135, Y, -0.22), [0.055, 0.003, 0.006])]), prop(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.03 })));
  const gm = prop(new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.03, transparent: true, depthWrite: false }), {
    color: '{ float rim = 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))); diffuseColor.rgb *= 0.05; diffuseColor.a = mix(0.10, 0.85, rim * rim * rim); }' });
  add(mergeGeometries(glass), gm, 12);

  // the flame, always turned to the eye, and its bloom in the damp air
  const sprite = (w, h, y, body) => {
    const m = clipShader({
      uniforms: { uTime: timeU.time, uFlicker: timeU.flicker },
      vertexShader: /* glsl */`
        varying vec2 vUv; uniform float uTime;
        void main() {
          vUv = uv; vec4 mvPosition = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          vec3 up = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), right = normalize(cross(up, mvPosition.xyz));
          vec2 q = (uv - vec2(0.5, ${y.toFixed(2)})) * vec2(${w}, ${h}); q.x += (sin(uTime * 5.1) * 0.05 + sin(uTime * 8.7) * 0.03) * q.y;
          mvPosition.xyz += right * q.x + up * q.y;
          // @clip
          gl_Position = projectionMatrix * mvPosition;
        }`,
      fragmentShader: `varying vec2 vUv; uniform float uFlicker; void main() { ${body} }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    const o = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m); o.position.copy(CANDLE); o.frustumCulled = false; o.renderOrder = 13; group.add(o);
  };
  sprite(0.024, 0.058, 0.08, `float y = vUv.y, w = 0.5 * sin(3.14159 * pow(y, 0.62)) * (1.0 - y * 0.42), d = abs(vUv.x - 0.5) / max(w, 1e-3), a = smoothstep(1.0, 0.5, d) * smoothstep(0.0, 0.06, y) * smoothstep(1.0, 0.8, y);
    vec3 c = mix(vec3(0.35, 0.5, 1.6), vec3(7.0, 2.9, 0.7), smoothstep(0.06, 0.3, y)); c = mix(c, vec3(13.0, 8.0, 3.4), smoothstep(0.75, 0.0, d) * smoothstep(0.16, 0.5, y)); gl_FragColor = vec4(c * a * uFlicker, a);`);
  sprite(0.7, 0.7, 0.5, 'float d = length(vUv - 0.5) * 2.0; gl_FragColor = vec4(vec3(1.0, 0.44, 0.13) * 0.20 * exp(-d * d * 8.0) * (1.0 - smoothstep(0.7, 1.0, d)) * uFlicker, 0.0);');
  return group;
}

/** Two pairs of shoes, stepped out of and left side by side. */
export function shoes() {
  const parts = [];
  const shoe = (side, L, w0, leather, heel) => {
    const up = new THREE.SphereGeometry(1, 28, 18), p = up.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const sx = p.getX(i), sy = p.getY(i), sz = p.getZ(i), t = sz * 0.5 + 0.5; // 0 toe .. 1 heel
      const w = w0 * (0.80 + 0.34 * Math.sin(Math.PI * Math.min(1, t * 1.55)) - 0.26 * Math.max(0, t - 0.62) / 0.38), rise = heel * THREE.MathUtils.smoothstep(t, 0.35, 0.85);
      let y = Math.max(0, sy) * (0.040 + 0.055 * Math.min(1, t * 1.5) ** 1.4); const mouth = Math.max(0, 1 - ((t - 0.70) / 0.23) ** 2 - (sx / 0.8) ** 2); if (sy > 0) y -= mouth * 0.075;
      p.setXYZ(i, sx * w + side * 0.007 * (1 - t) ** 2, 0.012 + y + rise + Math.min(0, sy) * 0.008, sz * L);
    }
    up.computeVertexNormals();
    const shell = part(up, leather), c = shell.attributes.color, sp = shell.attributes.position; // worn lining shows in the mouth of the shoe
    for (let i = 0; i < c.count; i++) { const t = (sp.getZ(i) / L) * 0.5 + 0.5, in01 = 1 - ((t - 0.70) / 0.21) ** 2 - (sp.getX(i) / (w0 * 0.78)) ** 2; if (in01 > 0) c.setXYZ(i, 0.16, 0.10, 0.06); }
    const out = [shell], sole = new THREE.CylinderGeometry(1, 1, 0.011, 26), q = sole.attributes.position;
    for (let i = 0; i < q.count; i++) { const z = q.getZ(i), t = z * 0.5 + 0.5; q.setXYZ(i, q.getX(i) * w0 * (0.86 + 0.34 * Math.sin(Math.PI * Math.min(1, t * 1.55)) - 0.26 * Math.max(0, t - 0.62) / 0.38), q.getY(i) + 0.008 + heel * THREE.MathUtils.smoothstep(t, 0.35, 0.85), z * L * 1.02); }
    sole.computeVertexNormals(); out.push(part(sole, [0.05, 0.028, 0.017]));
    out.push(part(new THREE.CylinderGeometry(w0 * 0.72, w0 * 0.6, heel + 0.012, 16).translate(0, (heel + 0.012) / 2, L * 0.70), [0.03, 0.018, 0.012]));
    if (heel < 0.03) for (let k = 0; k < 4; k++) out.push(part(at(new THREE.CapsuleGeometry(0.0018, 0.030 - k * 0.002, 3, 6), 0, 0.066 + k * 0.0085, -0.018 + k * 0.016, 0, 0, Math.PI / 2 + 0.12), [0.05, 0.035, 0.03]));
    return out;
  };
  const put = (list, x, z, yaw) => list.forEach((g) => parts.push(g.rotateY(yaw).translate(x, 0, z)));
  put(shoe(-1, 0.142, 0.047, [0.085, 0.036, 0.017], 0.02), -0.26, 0.02, 0.10); put(shoe(1, 0.142, 0.047, [0.085, 0.036, 0.017], 0.02), -0.13, 0.05, -0.05);
  put(shoe(-1, 0.118, 0.037, [0.22, 0.016, 0.020], 0.045), 0.10, 0.0, -0.12); put(shoe(1, 0.118, 0.037, [0.22, 0.016, 0.020], 0.045), 0.215, -0.045, -0.42);
  const m = new THREE.Mesh(mergeGeometries(parts), prop(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.55, clearcoat: 0.22, clearcoatRoughness: 0.35 })));
  m.name = 'shoes';
  return m;
}

/* ---------------------------------- telegraph line ---------------------------------- */

/**
 * Poles marching out over the flat and never arriving. `from` is the first pole, `az` the direction in
 * radians (0 = -z, positive right). Returns the meshes and the pole positions.
 */
export function telegraphLine({ from, az, count, gap }) {
  const rnd = mulberry32(12), wood = [0.105, 0.078, 0.060], dark = [0.07, 0.052, 0.042], glassy = [0.22, 0.30, 0.28];
  const H = 7.4, parts = [part(new THREE.CylinderGeometry(0.085, 0.135, H + 0.4, 10).translate(0, H / 2 - 0.2, 0), wood)];
  const pins = [];
  for (const [y, w, n] of [[H - 0.42, 2.1, 4], [H - 1.12, 1.5, 2]]) {
    parts.push(part(box(w, 0.105, 0.085).translate(0, y, 0.11), dark));
    for (const s of [-1, 1]) parts.push(part(at(box(0.62, 0.03, 0.012), s * 0.27, y - 0.24, 0.13, 0, 0, s * 0.82), dark));
    for (let i = 0; i < n; i++) { const x = (i / (n - 1) - 0.5) * (w - 0.18); pins.push(V(x, y + 0.215, 0.11)); parts.push(part(lathe([[0.012, 0], [0.012, 0.06], [0.040, 0.065], [0.043, 0.10], [0.028, 0.115], [0.036, 0.135], [0.020, 0.170], [0, 0.174]], 9).translate(x, y + 0.05, 0.11), glassy)); }
  }
  // steps up the side of the pole
  for (let i = 0; i < 9; i++) parts.push(part(at(new THREE.CylinderGeometry(0.009, 0.009, 0.26, 5), (i % 2 ? 1 : -1) * 0.14, 2.3 + i * 0.42, 0, 0, 0, Math.PI / 2), dark));
  const im = new THREE.InstancedMesh(mergeGeometries(parts), prop(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 }), { noise: true,
    color: '{ float a = snoise(vLP * vec3(22.0, 1.1, 22.0)), b = snoise(vLP * vec3(60.0, 3.0, 60.0)); diffuseColor.rgb *= 0.85 + 0.25 * a + 0.15 * b; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.60, 0.57), smoothstep(0.75, 0.05, vLP.y + a * 0.25) * 0.85); }' }), count);
  const dir = V(Math.sin(az), 0, -Math.cos(az)), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = V(1, 1, 1), spots = [], wires = [], mats = [];
  for (let i = 0; i < count; i++) {
    const p = from.clone().addScaledVector(dir, i * gap); p.x += (rnd() - 0.5) * 0.5; p.y = -0.02 - rnd() * 0.25;
    e.set((rnd() - 0.5) * 0.05, -az + (rnd() - 0.5) * 0.06, (rnd() - 0.5) * 0.07 + (i === 2 ? 0.10 : 0), 'YXZ');
    m.compose(p, q.setFromEuler(e), one); im.setMatrixAt(i, m); mats.push(m.clone()); spots.push(p);
  }
  im.computeBoundingSphere(); im.name = 'poles';
  const a = V(), b = V(), SEG = 10;
  for (let i = 0; i < count - 1; i++) pins.forEach((pin, k) => {
    if (i === 1 && k === 3) return; // one has come down
    a.copy(pin).applyMatrix4(mats[i]); b.copy(pin).applyMatrix4(mats[i + 1]);
    const sag = 0.55 + 0.35 * ((k * 7 + i * 3) % 5) / 5, n = i < 8 ? SEG : 4;
    for (let j = 0; j < n; j++) for (const t of [j / n, (j + 1) / n]) wires.push(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t - sag * 4 * t * (1 - t), a.z + (b.z - a.z) * t);
  });
  // a wire is far thinner than a pixel: draw one pixel and thin out its weight instead
  const wire = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(wires, 3)), clipShader({
    uniforms: HAZE_U,
    vertexShader: `varying vec3 vP; varying float vW; void main() { vP = position; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
      // @clip
      vW = min(1.0, 16.0 / -mvPosition.z); gl_Position = projectionMatrix * mvPosition; }`,
    fragmentShader: `varying vec3 vP; varying float vW; ${GRADIENT_GLSL}
      void main() { vec3 d = normalize(vP - cameraPosition); gl_FragColor = vec4(mix(vec3(0.02, 0.014, 0.018), flGradient(vec3(d.x, 0.02, d.z)), 0.18 + 0.12 * max(dot(d.xz, FL_SUNXZ), 0.0)) * (1.0 - 0.85 * flNight(vP)), vW * 0.85); }`,
    transparent: true, depthWrite: false,
  }));
  wire.name = 'wires'; wire.renderOrder = 11;
  return { group: new THREE.Group().add(im, wire), spots };
}

/* ---------------------------------- a bank of other elevators ---------------------------------- */

/** Gates nobody has called for a long time, settling into the salt. `spots`: [x, z, yaw, lean, sink, open 0..1]. */
export function lostGates(spots) {
  const parts = [], glow = [], STONE = [0.045, 0.043, 0.048], BRASS = [0.30, 0.19, 0.08], STEEL = [0.23, 0.23, 0.25];
  const W = 1.0, H = 2.15, GW = 2.2, GH = 2.9, D = 0.34, F = -D / 2, col = (GW - W) / 2;
  for (const [x, z, yaw, lean, sink, open] of spots) {
    const one = [], put = (g, c) => one.push(part(g, c));
    for (const s of [-1, 1]) {
      put(box(col, GH, D).translate(s * (W + col) / 2, GH / 2, 0), STONE);
      put(box(0.07, H + 0.035, 0.05).translate(s * (W / 2 + 0.035), (H + 0.035) / 2, F - 0.015), BRASS);
      put(box(0.05, GH + 0.06, 0.06).translate(s * (GW / 2 - 0.02), GH / 2, F - 0.01), BRASS);
      const dx = s * (W / 4 + open * W / 2 * 0.93); // each leaf: a sheet with two raised panels
      put(box(W / 2 + 0.01, H, 0.03).translate(dx, H / 2, 0), STEEL);
      for (const [y, h] of [[0.52, 0.80], [1.52, 0.98]]) put(box(W / 2 - 0.13, h, 0.022).translate(dx, y, -0.018), STEEL);
    }
    put(box(W + 0.02, GH - H, D).translate(0, (GH + H) / 2, 0), STONE); put(box(W + 0.14, 0.07, 0.05).translate(0, H + 0.035, F - 0.015), BRASS);
    put(box(GW + 0.16, 0.13, D + 0.14).translate(0, GH + 0.065, 0), STONE); put(box(GW + 0.04, 0.05, D + 0.05).translate(0, GH - 0.03, 0), BRASS);
    // a half-moon dial over the door, its hand stopped at some floor; call buttons beside it
    put(new THREE.CylinderGeometry(0.27, 0.27, 0.04, 28, 1, false, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2).translate(0, H + 0.20, F - 0.012), BRASS);
    put(new THREE.CylinderGeometry(0.225, 0.225, 0.05, 28, 1, false, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2).translate(0, H + 0.215, F - 0.012), [0.32, 0.28, 0.21]);
    put(box(0.014, 0.19, 0.02).translate(0, 0.095, 0).rotateZ((x * 7.3 % 1) * 1.1).translate(0, H + 0.22, F - 0.045), [0.01, 0.01, 0.01]);
    put(box(0.10, 0.26, 0.025).translate(-(W / 2 + 0.27), 1.12, F - 0.01), BRASS);
    for (const y of [1.06, 1.18]) put(new THREE.CylinderGeometry(0.024, 0.024, 0.03, 14).rotateX(Math.PI / 2).translate(-(W / 2 + 0.27), y, F - 0.02), [0.55, 0.52, 0.45]);
    put(box(W, H, 0.02).translate(0, H / 2, 0.12), [0.006, 0.006, 0.008]);
    const m = new THREE.Matrix4().makeRotationY(yaw).multiply(new THREE.Matrix4().makeRotationZ(lean)).multiply(new THREE.Matrix4().makeRotationX(lean * 0.6)).setPosition(x, -sink, z);
    parts.push(mergeGeometries(one).applyMatrix4(m));
    if (open > 0.05) glow.push(new THREE.PlaneGeometry(open * W * 0.93, H).rotateY(Math.PI).translate(0, H / 2, 0.02).applyMatrix4(m));
  }
  const group = new THREE.Group();
  group.name = 'lost-gates';
  group.add(new THREE.Mesh(mergeGeometries(parts), prop(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.2 }), { noise: true,
    color: `{ float a = snoise(vLP * 1.7), b = snoise(vLP * 7.0), c = snoise(vLP * 31.0), d = snoise(vLP * vec3(26.0, 1.6, 26.0)); diffuseColor.rgb *= 0.95 + 0.25 * b + 0.18 * c + 0.12 * d;
      // salt has climbed the stone as high as the water ever stood, dried in tide lines, and flowers from the joints above
      float line = vLP.y + a * 0.10 + b * 0.05 + c * 0.025, crust = smoothstep(0.40, 0.22, line) * (0.86 + 0.14 * smoothstep(-0.5, 0.5, c + b)) + 0.5 * smoothstep(0.025, 0.0, abs(line - 0.52)) + 0.55 * smoothstep(0.62, 0.95, b * 0.6 + c * 0.45 + d * 0.25);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.50, 0.48, 0.47) * (0.90 + 0.10 * c + 0.10 * b), min(crust, 0.94)); totalEmissiveRadiance += diffuseColor.rgb * vec3(0.012, 0.017, 0.032); }` })));
  if (glow.length) group.add(new THREE.Mesh(mergeGeometries(glow), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 1.05, 0.46), fog: false })));
  return group;
}

/* ---------------------------------- salt heaps ---------------------------------- */

export function saltHeaps(spots, fine) {
  const g = new THREE.SphereGeometry(1, fine ? 26 : 16, fine ? 11 : 7, 0, TAU, 0, Math.PI / 2), sim = new Simplex(31), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getZ(i), p.getX(i)), r0 = Math.hypot(p.getX(i), p.getZ(i)), t = r0; // shovelled cones: straight sides, a blunt tip, a skirt that has slumped
    const y = 0.98 * (1 - Math.pow(t, 1.12)) * (1 - 0.10 * Math.exp(-49 * t * t)), k = 1 + 0.10 * sim.noise2(Math.cos(a) * 1.6 + 4, Math.sin(a) * 1.6 + t) + 0.05 * sim.noise2(Math.cos(a) * 5, Math.sin(a) * 5 + t * 5);
    p.setXYZ(i, Math.cos(a) * r0 * 0.92 * k, y + 0.03 * sim.noise2(Math.cos(a) * 4 + 9, t * 6), Math.sin(a) * r0 * 0.92 * k);
  }
  g.computeVertexNormals();
  const im = new THREE.InstancedMesh(g, prop(new THREE.MeshStandardMaterial({ color: 0xf4f2f0, roughness: 0.96 }), { noise: true, through: 0.20,
    color: `{ float a = snoise(vLP * 9.0), b = snoise(vLP * 34.0); diffuseColor.rgb *= 0.92 + 0.09 * a + 0.08 * b; diffuseColor.rgb *= mix(vec3(0.50, 0.56, 0.66), vec3(1.0), smoothstep(0.0, 0.10, vLP.y));
      totalEmissiveRadiance += diffuseColor.rgb * vec3(0.040, 0.056, 0.105); }` }), spots.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), rnd = mulberry32(8), up = V(0, 1, 0);
  spots.forEach(([x, z, s], i) => { const w = s * (0.9 + rnd() * 0.25); im.setMatrixAt(i, m.compose(V(x, -0.02, z), q.setFromAxisAngle(up, rnd() * TAU), V(w, s * (0.8 + rnd() * 0.3), w))); });
  im.computeBoundingSphere(); im.name = 'salt-heaps';
  return im;
}

/* ---------------------------------- an old clinker-built rowing boat ---------------------------------- */

export function rowboat() {
  const L = 4.3, NU = 44, NV = 30, STRAKES = 7;
  const halfBeam = (u) => 0.68 * Math.pow(Math.sin(Math.PI * (0.16 + 0.84 * u)), 0.62);
  const sheer = (u) => 0.56 + 0.2 * Math.pow((u - 0.42) / 0.58, 2);
  const keel = (u) => 0.32 * Math.pow(Math.max(0, (u - 0.72) / 0.28), 1.7) + 0.05 * Math.pow(Math.max(0, (0.12 - u) / 0.12), 2);
  // v in [-1,1]: -1 port gunwale, 0 keel, 1 starboard gunwale
  const hull = (u, v, inset) => {
    const b = Math.max(0.004, halfBeam(u) - inset), k = keel(u) + inset * 0.8, s = sheer(u);
    const th = v * Math.PI / 2;
    const sv = Math.sin(th), cv = Math.cos(th);
    const av = Math.abs(v);
    // clinker step: each strake's lower edge stands proud of the next one
    const st = Math.min(STRAKES - 1e-4, av * STRAKES);
    const step = inset > 0 ? 0 : 0.011 * (1 - (st - Math.floor(st))) * (av > 0.08 ? 1 : 0);
    const x = Math.sign(sv) * Math.pow(Math.abs(sv), 0.72) * (b + step);
    const y = k + (s - k) * (1 - Math.pow(Math.abs(cv), 0.62)) - step * 0.3;
    const z = (0.5 - u) * L; // bow toward -z
    return [x, y, z];
  };
  const build = (inset, flip) => {
    const pos = [], idx = [], col = [];
    for (let i = 0; i <= NU; i++) for (let j = 0; j <= NV; j++) {
      const u = i / NU, v = j / NV * 2 - 1;
      const [x, y, z] = hull(u, v, inset);
      pos.push(x, y, z);
      col.push(u, v, inset > 0 ? 1 : 0);
    }
    for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) {
      const a = i * (NV + 1) + j, b = a + NV + 1;
      if (flip) idx.push(a, a + 1, b, a + 1, b + 1, b); else idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aHull', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return ni(g);
  };
  const outer = build(0, false), inner = build(0.035, true);
  // gunwale rail capping the two shells + transom + ribs + thwarts
  const extra = [];
  const addExtra = (g, kind) => {
    g = ni(g);
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    const n = g.attributes.position.count;
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = 0.5; a[i * 3 + 1] = 0; a[i * 3 + 2] = kind; }
    g.setAttribute('aHull', new THREE.BufferAttribute(a, 3));
    extra.push(g);
  };
  for (const side of [-1, 1]) {
    const pts = [];
    for (let i = 0; i <= NU; i++) { const u = i / NU; const [x, y, z] = hull(u, side, 0.017); pts.push(new THREE.Vector3(x, y + 0.012, z)); }
    addExtra(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 44, 0.028, 5, false), 2);
  }
  // transom (stern board)
  {
    const sh = new THREE.Shape();
    const n = 16;
    for (let j = 0; j <= n; j++) { const v = j / n * 2 - 1; const [x, y] = hull(0.0, v, 0); if (j === 0) sh.moveTo(x, y); else sh.lineTo(x, y); }
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.04, bevelEnabled: false });
    g.translate(0, 0, L * 0.5 - 0.02);
    addExtra(g, 3);
  }
  // ribs
  for (let k = 1; k <= 9; k++) {
    const u = 0.08 + k * 0.085;
    const pts = [];
    for (let j = 0; j <= 12; j++) { const v = j / 12 * 2 - 1; const [x, y, z] = hull(u, v * 0.97, 0.05); pts.push(new THREE.Vector3(x, y, z)); }
    addExtra(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.016, 4, false), 1);
  }
  // bottom boards, above the brine that has got in
  {
    const y = 0.17, wide = (u) => { let w = 0; for (let v = 0; v <= 1; v += 0.02) { const p = hull(u, v, 0.035); if (p[1] <= y) w = p[0]; } return w; };
    for (let k = -3; k < 3; k++) for (let i = 0; i < 14; i++) {
      const u0 = 0.03 + i * 0.056, u1 = u0 + 0.056, a = wide(u0) / 3, b = wide(u1) / 3, z0 = (0.5 - u0) * L, z1 = (0.5 - u1) * L, e = 0.006;
      addExtra(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([k * a + e, y, z0, (k + 1) * a - e, y, z0, (k + 1) * b - e, y, z1, k * a + e, y, z0, (k + 1) * b - e, y, z1, k * b + e, y, z1], 3)).setAttribute('normal', new THREE.Float32BufferAttribute(Array(6).fill([0, 1, 0]).flat(), 3)), 1);
      if (!k) addExtra(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-3 * a, y - 0.02, z0, 3 * a, y - 0.02, z0, 3 * b, y - 0.02, z1, -3 * a, y - 0.02, z0, 3 * b, y - 0.02, z1, -3 * b, y - 0.02, z1], 3)).setAttribute('normal', new THREE.Float32BufferAttribute(Array(6).fill([0, 1, 0]).flat(), 3)), 4);
    }
  }
  // thwarts (seats)
  for (const u of [0.3, 0.58]) {
    const b = halfBeam(u) * 1.72, y = sheer(u) - 0.16, z = (0.5 - u) * L;
    addExtra(new THREE.BoxGeometry(b, 0.035, 0.22).translate(0, y, z), 1);
  }
  // oar lying across the thwarts
  {
    const shaft = new THREE.CylinderGeometry(0.022, 0.022, 2.3, 8);
    shaft.rotateZ(Math.PI / 2); shaft.rotateY(0.25); shaft.translate(0.1, sheer(0.45) - 0.1, (0.5 - 0.45) * L);
    const blade = new THREE.BoxGeometry(0.5, 0.012, 0.14); blade.rotateY(0.25); blade.translate(1.25, sheer(0.45) - 0.1, (0.5 - 0.45) * L - 0.32);
    addExtra(shaft, 1); addExtra(blade, 1);
  }
  const g = mergeGeometries([outer, inner, ...extra]);
  const mat = prop(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }), {
    noise: true,
    vPars: 'attribute vec3 aHull; varying vec3 vHull;',
    vBegin: 'vHull = aHull;',
    pars: 'varying vec3 vHull;',
    color: /* glsl */`
      {
        vec3 p = vLP;
        float n1 = snoise(p * 3.0), n2 = snoise(p * 11.0 + 4.0), n3 = snoise(vec3(p.x * 30.0, p.y * 30.0, p.z * 2.5));
        // weathered grey-brown wood with grain running along the boat
        vec3 wood = mix(vec3(0.32, 0.26, 0.2), vec3(0.46, 0.4, 0.33), n1 * 0.5 + 0.5) * (0.85 + 0.15 * n3);
        vec3 c = wood;
        float kind = vHull.z;
        if (kind < 0.5) {
          // outside: old teal paint, peeling, with a faded red band under the gunwale
          float vv = abs(vHull.y);
          vec3 paint = mix(vec3(0.07, 0.3, 0.33), vec3(0.12, 0.38, 0.4), n2 * 0.5 + 0.5);
          paint = mix(paint, vec3(0.5, 0.12, 0.08), smoothstep(0.84, 0.86, vv) * (1.0 - smoothstep(0.93, 0.95, vv)));
          paint = mix(paint, vec3(0.8, 0.78, 0.7), smoothstep(0.955, 0.965, vv));
          // paint worn through in small flakes, mostly along the plank edges and the keel
          float plank = abs(fract(vv * 7.0) - 0.5);
          float peel = smoothstep(0.62, 0.8, n2 * 0.55 + n3 * 0.35 + smoothstep(0.32, 0.5, plank) * 0.35 + (1.0 - vv) * 0.15);
          c = mix(paint * (0.85 + 0.15 * n3), wood * 0.8, peel * 0.8);
          // salt crust creeping up the bottom planks
          c = mix(c, vec3(0.78, 0.76, 0.72), smoothstep(0.35, 0.05, p.y + n2 * 0.06) * 0.8);
        } else if (kind < 1.5) {
          c = wood * 0.9;
        } else if (kind < 2.5) {
          c = mix(vec3(0.5, 0.13, 0.09), wood, smoothstep(0.0, 0.4, n2 + 0.1));
        } else if (kind > 3.5) {
          c = vec3(0.012);
        } else {
          // transom: the same teal, flaking in small patches, a painted waterline at the bottom
          vec3 paint = mix(vec3(0.07, 0.3, 0.33), vec3(0.12, 0.38, 0.4), n2 * 0.5 + 0.5) * (0.85 + 0.15 * n3);
          c = mix(paint, wood * 0.8, smoothstep(0.58, 0.78, n2 * 0.6 + n3 * 0.4));
          c = mix(c, vec3(0.78, 0.76, 0.72), smoothstep(0.32, 0.12, p.y + n2 * 0.05) * 0.75);
        }
        diffuseColor.rgb = c;
      }`,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'rowboat';
  return mesh;
}
