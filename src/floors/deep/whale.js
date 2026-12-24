import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { patchUnderwater, animatedDepthMaterial, TANGENT_GLSL } from './env.js';
const ni = (g) => (g.index ? g.toNonIndexed() : g);

/* ---------------- humpback whale: 17 m, snout at +x (scripts/bake/deep/whale.py) ---------------- */
// the swimming wave runs down the body; long flippers scull slowly, the tips of the flukes lag behind
const WHALE_PARS = /* glsl */`
  attribute vec4 aM; // y: along the flipper, z: side, w: along the fluke
  uniform float uWT; varying vec2 vWhaleUv; varying float vAlong;
  float whaleAmp(float s) { return 0.05 + 0.95 * pow(smoothstep(0.25, 1.0, s), 1.6); }
`;
const WHALE_NORMAL = /* glsl */`
  {
    float s = 0.5 - position.x / 17.0, a = atan(whaleAmp(s) * cos(uWT - s * 4.0) * 4.0 / 17.0), c = cos(a), sn = sin(a);
    objectNormal = vec3(c * objectNormal.x - sn * objectNormal.y, sn * objectNormal.x + c * objectNormal.y, objectNormal.z);
  }
`;
const WHALE_BEGIN = /* glsl */`
  {
    float s = 0.5 - position.x / 17.0;
    transformed.y += whaleAmp(s) * sin(uWT - s * 4.0);
    transformed.y += aM.w * aM.w * 0.55 * sin(uWT - 5.3);
    float scull = sin(uWT * 0.5 + (aM.z - 0.5) * 0.5);
    transformed += vec3(cos(uWT * 0.5) * 0.35, scull * 0.75 + 0.25, -scull * 0.25 * (aM.z * 2.0 - 1.0)) * pow(aM.y, 1.5);
    vWhaleUv = uv; vAlong = s;
  }
`;

export function buildWhale({ tex, geo }) {
  const uniforms = { uWT: { value: 0 }, uSkin: { value: tex.whale }, uSkinN: { value: tex.whaleN } };
  const mat = patchUnderwater(new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0 }), {
    vertexPars: WHALE_PARS, normalBegin: WHALE_NORMAL, vertexBegin: WHALE_BEGIN, uniforms, fogScale: 0.8,
    fragPars: `varying vec2 vWhaleUv; varying float vAlong; uniform sampler2D uSkin, uSkinN; ${TANGENT_GLSL}`,
    fragColor: 'vec3 hide = texture2D(uSkinN, vWhaleUv).rgb; diffuseColor.rgb = texture2D(uSkin, vWhaleUv).rgb * 1.15; deepAO = hide.b;',
    fragNormal: 'normal = deepTangent(-vViewPosition, normal, vWhaleUv, (hide.rg * 2.0 - 1.0) * 1.3);',
    fragRough: 'roughnessFactor = mix(0.75, 0.40, hide.b);',
  });
  const mesh = new THREE.Mesh(geo.whale, mat);
  mesh.castShadow = true; mesh.receiveShadow = false;
  mesh.customDepthMaterial = animatedDepthMaterial({ vertexPars: WHALE_PARS, vertexBegin: WHALE_BEGIN, uniforms });
  mesh.frustumCulled = false;
  mesh.name = 'whale';
  return { mesh, uniforms };
}

/* ---------------- manta ray ---------------- */
export function mantaGeometry() {
  const NW = 44, NC = 16, SPAN = 2.5;
  const xle = (w) => 0.95 - 1.45 * Math.pow(w / SPAN, 1.25);
  const xte = (w) => -0.95 + 0.4 * Math.pow(w / SPAN, 2.2);
  const pos = [], idx = [];
  const grid = (top) => {
    const base = pos.length / 3;
    for (let i = 0; i <= NW; i++) {
      const v = (i / NW) * 2 - 1;
      const w = Math.abs(v) * SPAN;
      for (let j = 0; j <= NC; j++) {
        const u = j / NC;
        const x = xte(w) + (xle(w) - xte(w)) * u;
        const th = 0.34 * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(v), 1.4)), 0.9) * Math.pow(Math.sin(Math.PI * u), 0.7);
        const y = top ? th * 0.62 : -th * 0.38;
        pos.push(x, y, v * SPAN);
      }
    }
    for (let i = 0; i < NW; i++) for (let j = 0; j < NC; j++) {
      const a = base + i * (NC + 1) + j, b = a + NC + 1;
      if (top) idx.push(a, a + 1, b, a + 1, b + 1, b); else idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  };
  grid(true); grid(false);
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g = ni(g);
  const parts = [g];
  // cephalic lobes
  for (const s of [1, -1]) {
    const lobe = new THREE.CylinderGeometry(0.03, 0.07, 0.42, 6, 2);
    lobe.rotateZ(-Math.PI / 2 + 0.25);
    lobe.translate(1.08, -0.02, s * 0.3);
    const lp = ni(lobe);
    lp.deleteAttribute('uv');
    parts.push(lp);
  }
  // tail
  {
    const tail = new THREE.CylinderGeometry(0.008, 0.035, 1.3, 5, 4);
    tail.rotateZ(Math.PI / 2);
    tail.translate(-1.55, 0.0, 0);
    const tp = ni(tail);
    tp.deleteAttribute('uv');
    parts.push(tp);
  }
  return mergeGeometries(parts);
}

const MANTA_PARS = 'uniform float uMT; varying vec3 vMP;';
const MANTA_BEGIN = /* glsl */`
  {
    vMP = position;
    float w = abs(position.z) / 2.5;
    float ph = uMT - w * 1.3;
    transformed.y += sin(ph) * 0.62 * pow(w, 1.5) - sin(uMT) * 0.04;
    transformed.x += cos(ph) * 0.06 * w;
    if (position.x < -0.9) transformed.z += sin(uMT * 1.3 + position.x * 2.0) * 0.08 * (-0.9 - position.x);
  }
`;
export function buildManta() {
  const geo = mantaGeometry();
  const uniforms = { uMT: { value: 0 } };
  const mat = patchUnderwater(new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0, side: THREE.DoubleSide }), {
    vertexPars: MANTA_PARS, vertexBegin: MANTA_BEGIN, uniforms, causticScale: 0.9,
    fragPars: 'varying vec3 vMP;',
    fragColor: /* glsl */`{
      vec2 p = vec2(vMP.x, abs(vMP.z)); float n = texture2D(uLight, vMP.xz * 0.35 + 0.2).b, fine = texture2D(uLight, vMP.xz * 1.1).b;
      // charcoal back with pale shoulders; white belly, dusky toward the wing tips, with gills and a few freckles
      vec3 back = mix(vec3(0.030, 0.036, 0.042), vec3(0.50, 0.52, 0.50), smoothstep(0.25, 0.75, 1.1 - length((p - vec2(0.18, 0.72)) / vec2(0.42, 0.50)) + (n - 0.5) * 0.9));
      vec3 belly = mix(vec3(0.58, 0.66, 0.68), vec3(0.07, 0.08, 0.09), smoothstep(0.45, 0.75, p.y / 2.5 + (n - 0.5) * 0.5));
      belly = mix(belly, vec3(0.06), smoothstep(0.68, 0.74, fine) * smoothstep(0.8, 0.3, p.y) * step(p.x, -0.1) * 0.8);
      float g = (p.x - 0.16 + p.y * 0.15) / 0.115, slit = smoothstep(0.32, 0.10, abs(fract(g) - 0.5)) * step(0.0, g) * step(g, 5.0) * smoothstep(0.07, 0.03, abs(p.y - 0.33) - 0.07);
      belly = mix(belly, vec3(0.05, 0.035, 0.035), slit);
      diffuseColor.rgb = mix(belly, back, smoothstep(-0.004, 0.012, vMP.y));
    }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.customDepthMaterial = animatedDepthMaterial({ vertexPars: MANTA_PARS, vertexBegin: MANTA_BEGIN, uniforms });
  mesh.frustumCulled = false;
  mesh.name = 'manta';
  return { mesh, uniforms };
}

/** Orient an object (local +x forward) along a curve with banking. */
export function orientAlong(obj, curve, u, bankK = 1.0, lookAhead = 0.004) {
  const p = curve.getPointAt(((u % 1) + 1) % 1);
  const p2 = curve.getPointAt((((u + lookAhead) % 1) + 1) % 1);
  const p0 = curve.getPointAt((((u - lookAhead) % 1) + 1) % 1);
  const F = new THREE.Vector3().subVectors(p2, p0).normalize();
  const turn = new THREE.Vector3().subVectors(p2, p).normalize().cross(new THREE.Vector3().subVectors(p, p0).normalize()).y;
  const Z = new THREE.Vector3().crossVectors(F, new THREE.Vector3(0, 1, 0)).normalize();
  const U = new THREE.Vector3().crossVectors(Z, F);
  const roll = THREE.MathUtils.clamp(-turn * 40 * bankK, -0.6, 0.6);
  const m = new THREE.Matrix4().makeBasis(F, U, Z);
  obj.quaternion.setFromRotationMatrix(m);
  obj.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), roll));
  obj.position.copy(p);
  return F;
}
