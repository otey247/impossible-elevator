import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clipShader } from '../common.js';

/* Things that float: lost tools tumbling past the balcony and sunlit ice crystals. */

function prep(g) {
  const ng = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(ng.attributes)) if (k !== 'position' && k !== 'normal') ng.deleteAttribute(k);
  return ng;
}

/** A few lost tools drifting on slow loops just beyond the railing, catching the sun. */
export function buildDebris(mats) {
  const items = [];
  const group = new THREE.Group();
  group.name = 'debris';
  // 1: a socket wrench with a yellow tether stub
  {
    const parts = [];
    const shaft = new THREE.BoxGeometry(0.26, 0.022, 0.012); parts.push(shaft);
    const head = new THREE.TorusGeometry(0.024, 0.01, 6, 14); head.translate(0.15, 0, 0); parts.push(head);
    const jaw = new THREE.TorusGeometry(0.026, 0.011, 6, 14, Math.PI * 1.3); jaw.rotateZ(Math.PI * 0.85); jaw.translate(-0.15, 0, 0); parts.push(jaw);
    const g = mergeGeometries(parts.map(prep));
    const m = new THREE.Mesh(g, mats.alu);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.006, 5, 12), mats.rail);
    ring.position.set(0.15, 0.04, 0);
    m.add(ring);
    items.push({ obj: m, c: new THREE.Vector3(-1.75, 1.22, -5.9), r: new THREE.Vector3(0.45, 0.16, 0.4), w: 0.05, spin: new THREE.Vector3(0.21, 0.37, 0.13), ph: 0 });
  }
  // 2: a bolt and washer pair
  {
    const parts = [];
    const sh = new THREE.CylinderGeometry(0.006, 0.006, 0.05, 8); parts.push(sh);
    const hd = new THREE.CylinderGeometry(0.012, 0.012, 0.008, 6); hd.translate(0, 0.028, 0); parts.push(hd);
    const g = mergeGeometries(parts.map(prep));
    const m = new THREE.Mesh(g, mats.alu);
    items.push({ obj: m, c: new THREE.Vector3(0.9, 1.45, -5.2), r: new THREE.Vector3(0.35, 0.18, 0.3), w: 0.08, spin: new THREE.Vector3(0.9, 0.5, 0.7), ph: 2 });
    const wsh = new THREE.Mesh(new THREE.TorusGeometry(0.013, 0.004, 4, 12), mats.alu);
    items.push({ obj: wsh, c: new THREE.Vector3(1.2, 1.55, -5.6), r: new THREE.Vector3(0.3, 0.2, 0.25), w: 0.07, spin: new THREE.Vector3(1.3, 0.4, 0.9), ph: 4 });
  }
  // 3: a gold-foil wrapped instrument cover peeled off, slowly tumbling further out
  {
    const g = new THREE.PlaneGeometry(0.3, 0.22, 10, 8);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i); p.setZ(i, Math.sin(x * 23) * 0.012 + Math.cos(y * 31 + x * 13) * 0.012 + Math.sin(x * 61 + y * 47) * 0.005 + x * x * 0.9 - y * y * 0.4); }
    g.computeVertexNormals();
    const mat = mats.gold.clone(); mat.side = THREE.DoubleSide; mat.onBeforeCompile = mats.gold.onBeforeCompile; mat.customProgramCacheKey = mats.gold.customProgramCacheKey; // clones leave these behind
    const m = new THREE.Mesh(g, mat);
    items.push({ obj: m, c: new THREE.Vector3(3.2, 2.6, -9.0), r: new THREE.Vector3(1.2, 0.5, 0.8), w: 0.02, spin: new THREE.Vector3(0.05, 0.11, 0.07), ph: 1 });
  }
  for (const it of items) { it.obj.castShadow = true; group.add(it.obj); }
  const update = (t) => {
    for (const it of items) {
      const a = t * it.w + it.ph;
      it.obj.position.set(it.c.x + Math.sin(a) * it.r.x, it.c.y + Math.sin(a * 0.73 + 1.1) * it.r.y, it.c.z + Math.cos(a * 0.89) * it.r.z);
      it.obj.rotation.set(t * it.spin.x + it.ph, t * it.spin.y, t * it.spin.z);
    }
  };
  return { group, update };
}

/** Ice crystals / outgassing particles: GPU points that flash when they catch the sun. */
export function buildSparkles(count = 90) {
  const pos = new Float32Array(count * 3), prm = new Float32Array(count * 4);
  let s = 12345;
  const rnd = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (rnd() - 0.5) * 34;
    pos[i * 3 + 1] = rnd() * 14 - 4;
    pos[i * 3 + 2] = -rnd() * 26 + 6;
    prm.set([rnd(), rnd(), rnd(), rnd()], i * 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aPrm', new THREE.BufferAttribute(prm, 4));
  const mat = clipShader({
    uniforms: { uTime: { value: 0 }, uSun: { value: new THREE.Vector3(0, 0, -1) }, uI: { value: 1 }, uPR: { value: Math.min(window.devicePixelRatio, 2) } },
    vertexShader: /* glsl */`
      attribute vec4 aPrm;
      uniform float uTime, uI, uPR; uniform vec3 uSun;
      varying float vI;
      void main(){
        vec3 p = position;
        float t = uTime;
        p += vec3(sin(t * 0.03 + aPrm.x * 40.0), sin(t * 0.021 + aPrm.y * 30.0) * 0.6, cos(t * 0.027 + aPrm.z * 50.0)) * 1.6;
        p.x += t * 0.04 * (aPrm.w - 0.5);
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition;
        vec3 wp = (modelMatrix * vec4(p, 1.0)).xyz;
        vec3 V = normalize(cameraPosition - wp);
        // forward scattering toward the sun + random facet glints as crystals tumble
        float fwd = pow(max(dot(-V, uSun), 0.0), 12.0);
        float glint = pow(max(sin(t * (0.6 + aPrm.y * 1.4) + aPrm.x * 60.0), 0.0), 24.0);
        float d = -mvPosition.z;
        vI = (fwd * 1.2 + glint * 0.5 * fwd) * uI * smoothstep(0.6, 2.0, d) * (1.0 - smoothstep(22.0, 34.0, d));
        gl_PointSize = clamp(uPR * (0.9 + aPrm.z) * 26.0 / d, 1.0, 9.0);
      }`,
    fragmentShader: /* glsl */`
      varying float vI;
      void main(){
        vec2 c = gl_PointCoord - 0.5;
        float a = exp(-dot(c, c) * 22.0);
        gl_FragColor = vec4(vec3(1.0, 0.97, 0.92) * a * vI, 1.0);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const p = new THREE.Points(g, mat);
  p.frustumCulled = false;
  p.name = 'ice-sparkles';
  return p;
}
