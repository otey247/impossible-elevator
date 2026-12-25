import * as THREE from 'three';
import { clipShader } from '../common.js';
import { PASS_GLSL, R, ALT } from './earth.js';
import { PAINT_GLSL } from './car.js';

/* What shines beyond the Earth: stars, the Moon, the glare of the Sun, the aurora. All of it is drawn as if infinitely far away. */

export const GALAXY = { centre: new THREE.Vector3(-0.90, 0.36, 0.25).normalize(), pole: new THREE.Vector3(0.30, 0.10, 0.95).normalize() };

/** Stars by magnitude: each step fainter there are three times as many, crowding toward the galactic plane. */
export function buildStars(over, paint, count) {
  let s = 7;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const pos = new Float32Array(count * 3), light = new Float32Array(count * 4), v = new THREE.Vector3(), c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    do {
      const y = rnd() * 2 - 1, a = rnd() * Math.PI * 2, r = Math.sqrt(1 - y * y);
      v.set(r * Math.cos(a), y, r * Math.sin(a));
    } while (rnd() > 0.22 + 0.78 * Math.exp(-((v.dot(GALAXY.pole) / 0.22) ** 2)));
    v.multiplyScalar(2500).toArray(pos, i * 3);
    const mag = 6.6 + Math.log10(Math.max(rnd(), 2e-4)) / 0.62; // 6.6 = faintest shown, about -0.1 = brightest
    // surface temperature: most are white, the bright ones are often blue giants or orange ones
    const t = rnd(), hot = t < 0.3 ? 1 : t > 0.8 ? -1 : 0, k = 0.35 + 0.65 * rnd();
    if (hot > 0) c.setRGB(1 - 0.34 * k, 1 - 0.16 * k, 1.12); else if (hot < 0) c.setRGB(1.12, 1 - 0.26 * k, 1 - 0.56 * k); else c.setRGB(1, 0.98, 0.95);
    light.set([c.r, c.g, c.b, 10 ** (-0.4 * mag)], i * 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aLight', new THREE.BufferAttribute(light, 4));
  const mat = clipShader({
    uniforms: { uUp: over.up, uEye: over.eye, uHere: paint.uHere, uHome: paint.uHome, uPart: paint.uPart, uPR: { value: Math.min(devicePixelRatio, 2) }, uI: { value: 1 }, uShimmer: { value: new THREE.Vector2(0, 0.22) } },
    vertexShader: /* glsl */`
      attribute vec4 aLight; uniform float uPR, uI; uniform vec2 uShimmer; varying vec3 vCol;
      ${PASS_GLSL}
      ${PAINT_GLSL}
      void main() {
        vec3 dir = painted(normalize(position)); bool away = dir.z > 1.5;
        vec4 mvPosition = vec4(mat3(viewMatrix) * dir * 2500.0, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition;
        // bright stars grow a little instead of only getting brighter, as they do on film
        float flux = pow(aLight.a * 90.0, 0.95), size = clamp(1.6 + flux * 0.5, 1.8, 4.4);
        flux *= 1.0 + uShimmer.y * sin(uShimmer.x * (2.0 + fract(position.x * 0.37) * 3.0) + position.y); // the visor is never quite still
        float alt = passHeight(dir);
        vCol = aLight.rgb * flux * 1.1 / (size * size * 0.32) * uI * smoothstep(8.0, 70.0, alt);
        gl_PointSize = size * uPR;
        if (alt < 0.0 || away) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vCol;
      void main() { vec2 c = gl_PointCoord * 2.0 - 1.0; gl_FragColor = vec4(vCol * exp(-dot(c, c) * 3.2), 1.0); }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  });
  const p = new THREE.Points(g, mat);
  p.frustumCulled = false; p.renderOrder = -999; p.name = 'stars';
  return p;
}

/** The glare of the Sun in a visor: a tight core, a faint veil and thin diffraction spikes. No coloured ghosts. */
export function buildGlare() {
  const mat = clipShader({
    uniforms: { uDir: { value: new THREE.Vector3(0, 0, -1) }, uI: { value: 1 }, uCol: { value: new THREE.Color(1, 1, 1) } },
    vertexShader: /* glsl */`
      uniform vec3 uDir; varying vec2 vUv;
      void main() {
        vUv = position.xy * 2.0;
        vec4 mvPosition = vec4(mat3(viewMatrix) * (uDir * 2000.0), 1.0);
        mvPosition.xy += position.xy * 2000.0 * 0.9;
        // @clip
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */`
      uniform float uI; uniform vec3 uCol; varying vec2 vUv;
      float spike(vec2 p, float a, float reach) {
        vec2 d = vec2(cos(a), sin(a)); float along = abs(dot(p, d)), across = abs(dot(p, vec2(-d.y, d.x)));
        return exp(-across * 260.0 / (1.0 + along * 14.0)) * exp(-along * reach);
      }
      void main() {
        float r = length(vUv);
        float g = exp(-r * 75.0) * 3.4 + exp(-r * 20.0) * 0.30 + exp(-r * 6.0) * 0.045;
        for (int i = 0; i < 3; i++) g += spike(vUv, 0.35 + float(i) * 1.0471976, 13.0) * 0.7;
        g += (spike(vUv, 0.87, 17.0) + spike(vUv, 1.92, 17.0) + spike(vUv, 2.97, 17.0)) * 0.35;
        vec3 tint = mix(vec3(1.0, 0.62, 0.32), vec3(1.0, 0.95, 0.88), clamp(g * 1.4, 0.0, 1.0)); // the veil is warmer than the core
        gl_FragColor = vec4(uCol * tint * g * uI * smoothstep(1.0, 0.55, r), 1.0);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, fog: false,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  m.frustumCulled = false; m.renderOrder = 1000; m.name = 'sun-glare';
  return m;
}

/** The Moon, a day short of full, from NASA's map of its near side. */
export function buildMoon(map, dir, sun) {
  const mat = clipShader({
    uniforms: { tMap: { value: map }, uDir: { value: dir }, uSun: { value: sun } },
    vertexShader: /* glsl */`
      uniform vec3 uDir; varying vec2 vUv;
      void main() {
        vUv = position.xy;
        vec4 mvPosition = vec4(mat3(viewMatrix) * (uDir * 2400.0), 1.0);
        mvPosition.xy += position.xy * 2400.0 * 0.0085; // twice life size: the eye expects it larger than it is
        // @clip
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D tMap; varying vec2 vUv;
      void main() {
        float r = length(vUv), edge = 1.0 - smoothstep(1.0 - fwidth(r) * 1.5, 1.0, r);
        if (edge <= 0.0) discard;
        float z = sqrt(max(1.0 - r * r, 0.0));
        float lit = smoothstep(-0.05, 0.35, dot(vec3(vUv, z), normalize(vec3(-0.45, 0.2, 0.86))));
        gl_FragColor = vec4(texture2D(tMap, vUv * 0.5 + 0.5).rgb * vec3(1.0, 0.97, 0.92) * lit * 2.6 * edge, edge);
      }`,
    transparent: true, depthWrite: false, fog: false,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.1), mat);
  m.frustumCulled = false; m.renderOrder = -950; m.name = 'moon';
  return m;
}

/**
 * Aurora standing beyond the northern horizon during a strong storm: only the tops of the curtains
 * clear the edge of the Earth. Built in kilometres round the Earth, seen from the station's height.
 */
export function buildAurora(space, over, light) {
  const { up, fwd, right } = space, DEG = Math.PI / 180, N = 360;
  const curtains = [
    { from: -112, to: -36, out: 25.2, fold: 0.9, base: 105, top: 420, seed: 0, gain: 1 },
    { from: -96, to: -48, out: 23.0, fold: 0.7, base: 100, top: 330, seed: 4.3, gain: 0.8 },
  ];
  const pos = [], uv = [], gain = [], index = [];
  const n = new THREE.Vector3(), out = new THREE.Vector3();
  for (const c of curtains) for (let i = 0; i <= N; i++) {
    const u = i / N, az = (c.from + (c.to - c.from) * u) * DEG;
    const arc = (c.out + c.fold * (Math.sin(u * 19 + c.seed) * 0.6 + Math.sin(u * 47 + c.seed * 2) * 0.22 + Math.sin(u * 7 + c.seed))) * DEG;
    out.copy(fwd).multiplyScalar(Math.cos(az)).addScaledVector(right, Math.sin(az));
    n.copy(up).multiplyScalar(Math.cos(arc)).addScaledVector(out, Math.sin(arc));
    const g = c.gain * Math.sin(Math.PI * u) ** 0.7 * THREE.MathUtils.smoothstep(-n.dot(light), -0.02, 0.12);
    const k = pos.length / 3;
    for (const [h, v] of [[c.base, 0], [c.top, 1]]) {
      const p = n.clone().multiplyScalar(R + h).addScaledVector(up, -(R + ALT));
      pos.push(p.x, p.y, p.z); uv.push(u * (c.to - c.from) / 10 + c.seed, v); gain.push(g);
    }
    if (i < N) index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aGain', new THREE.Float32BufferAttribute(gain, 1));
  g.setIndex(index);
  const mat = clipShader({
    uniforms: { uTime: { value: 0 }, uUp: over.up, uEye: over.eye, uGain: { value: 1 } },
    vertexShader: /* glsl */`
      attribute float aGain; varying vec2 vUv; varying float vGain; varying vec3 vDir;
      void main() {
        vUv = uv; vGain = aGain; vDir = position;
        vec4 mvPosition = vec4(mat3(viewMatrix) * position, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime, uGain; varying vec2 vUv; varying float vGain; varying vec3 vDir;
      ${PASS_GLSL}
      float h1(float x) { return fract(sin(x * 127.1) * 43758.5453); }
      float vn(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h1(i), h1(i + 1.0), f); }
      void main() {
        float x = vUv.x, y = vUv.y, t = uTime;
        float rays = vn(x * 34.0 + t * 0.16) * 0.5 + vn(x * 90.0 - t * 0.25) * 0.28 + vn(x * 9.0 + t * 0.05) * 0.6;
        rays = 0.2 + 0.8 * pow(clamp(rays / 1.3, 0.0, 1.0), 2.0);
        float wave = 0.3 + 0.7 * pow(vn(x * 1.8 - t * 0.04), 1.4);
        float tall = 0.45 + 0.55 * vn(x * 2.2 + 3.0);
        float v = smoothstep(0.0, 0.04, y) * exp(-y / tall * 3.4) * smoothstep(1.0, 0.6, y);
        vec3 col = mix(vec3(0.10, 0.85, 0.36), vec3(0.62, 0.10, 0.30), smoothstep(0.12, 0.62, y / tall));
        gl_FragColor = vec4(col * uGain * vGain * rays * wave * v * 0.42 * smoothstep(0.0, 45.0, passHeight(normalize(vDir))), 1.0);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: true, side: THREE.DoubleSide, fog: false,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false; mesh.renderOrder = -990; mesh.name = 'aurora';
  return { mesh, uniforms: mat.uniforms, update: (t) => { mat.uniforms.uTime.value = t; } };
}
