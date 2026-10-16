import * as THREE from 'three';
import { clipShader } from '../common.js';

/*
 * Aurora curtains standing on the night side, just in front of the limb to the left of the
 * sunrise. Built in the camera-relative frame used by the planet (positions in world space
 * around the Earth's centre, rendered without translation so there is no parallax).
 */
export function buildAurora({ C, R, Ld, dirAE, limbEl, surfacePoint }) {
  const KM = R / 6371;
  const N = 420;
  const curtains = [
    { az0: -78, az1: -24, back: 2.6, amp: 1.3, h0: 95, h1: 300, seed: 0.0, I: 1.0 },
    { az0: -70, az1: -38, back: 4.2, amp: 1.0, h0: 100, h1: 240, seed: 3.7, I: 0.55 },
  ];
  const pos = [], uv = [], idx = [], aI = [];
  const DEG = Math.PI / 180;
  let base = 0;
  for (const c of curtains) {
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      const az = (c.az0 + (c.az1 - c.az0) * u) * DEG;
      // footprint: a little in front of the limb, folding back and forth
      const fold = Math.sin(u * 17.0 + c.seed) * 0.6 + Math.sin(u * 41.0 + c.seed * 2.0) * 0.25 + Math.sin(u * 6.0 + c.seed) * 0.8;
      const el = limbEl(az) - (c.back + fold * c.amp) * DEG;
      const n = surfacePoint(dirAE(az, el)).sub(C).normalize();
      const night = THREE.MathUtils.smoothstep(-n.dot(Ld), 0.02, 0.16);
      const ends = Math.sin(Math.PI * u);
      for (const [hk, v] of [[c.h0, 0], [c.h1, 1]]) {
        const p = n.clone().multiplyScalar(R + hk * KM).add(C);
        pos.push(p.x, p.y, p.z);
        uv.push(u * (c.az1 - c.az0) / 10 + c.seed, v);
        aI.push(c.I * night * Math.pow(ends, 0.6));
      }
      if (i < N) { const a = base + i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    base += (N + 1) * 2;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aI', new THREE.Float32BufferAttribute(aI, 1));
  g.setIndex(idx);
  const mat = clipShader({
    uniforms: { uTime: { value: 0 }, uI: { value: 1.0 } },
    vertexShader: /* glsl */`
      attribute float aI;
      varying vec2 vUv; varying float vI;
      void main(){
        vUv = uv; vI = aI;
        vec3 wp = (modelMatrix * vec4(position, 1.0)).xyz;
        vec4 mvPosition = vec4(mat3(viewMatrix) * wp, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime, uI;
      varying vec2 vUv; varying float vI;
      float h1(float x){ return fract(sin(x * 127.1) * 43758.5453); }
      float vn(float x){ float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h1(i), h1(i + 1.0), f); }
      void main(){
        float x = vUv.x, y = vUv.y, t = uTime;
        // fine vertical rays drifting along the curtain, plus slow brightness waves
        float rays = vn(x * 70.0 + t * 0.3) * 0.5 + vn(x * 190.0 - t * 0.5) * 0.3 + vn(x * 17.0 + t * 0.1) * 0.6;
        rays = 0.3 + 0.7 * pow(clamp(rays / 1.4, 0.0, 1.0), 1.8);
        float wave = 0.25 + 0.75 * pow(vn(x * 3.0 - t * 0.07), 1.5) * (0.65 + 0.35 * sin(x * 1.7 + t * 0.19));
        // sharp lower edge, curtain height varying along the band, soft ray tips
        float hgt = 0.35 + 0.65 * vn(x * 2.2 + 3.0) * (0.75 + 0.25 * vn(x * 37.0));
        float vert = smoothstep(0.0, 0.05, y) * pow(1.0 - smoothstep(0.0, hgt, y), 1.4);
        vec3 green = vec3(0.12, 1.0, 0.38);
        vec3 red = vec3(0.6, 0.08, 0.35);
        vec3 col = mix(green, red, smoothstep(0.2, 0.7, y / hgt));
        float I = vI * uI * rays * wave * vert * 0.32;
        I += vI * uI * wave * exp(-y * 22.0) * 0.12; // brighter lower rim
        gl_FragColor = vec4(col * I, 1.0);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -890;
  mesh.name = 'aurora';
  return { mesh, update: (t) => { mat.uniforms.uTime.value = t; } };
}
