import * as THREE from 'three';
import { clipShader } from '../common.js';
import { mulberry32 } from '../../core/noise.js';
import { aged, GLSL_AGE, U } from './age.js';

const HASH = /* glsl */`
  float h21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
  float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
`;
const FOGV = '#include <fog_pars_vertex>';
const FOGF = '#include <fog_pars_fragment>';
const fogU = () => THREE.UniformsUtils.clone(THREE.UniformsLib.fog);

export const DRIP = { every: 3.1, falls: 2.4 }; // seconds of the car's clock: a drop swells, then lets go

/**
 * The floor: terrazzo crazed by frost, under silt, with a film of black water where it sags. Where it is wet it lets
 * the mirrored car below show through (more at a glancing angle); each drip sends rings across it.
 */
export function wetFloor({ geometry, material, drip }) {
  const uniforms = { uWet: { value: 1 }, uDripPos: { value: new THREE.Vector2(drip.x, drip.z) }, uMirror: { value: 0 } };
  material.transparent = true;
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (sh, r) => {
    before.call(material, sh, r);
    Object.assign(sh.uniforms, uniforms);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      uniform float uWet, uMirror; uniform vec2 uDripPos; ${HASH}
      float wet = 0.0; vec2 ripple = vec2(0.0);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      normal = normalize(normal + (viewMatrix * vec4(-ripple.x, 0.0, -ripple.y, 0.0)).xyz * wet * 0.6);`);
  };
  aged(material, 'floor');
  const m = new THREE.Mesh(geometry, material);
  m.receiveShadow = true;
  m.renderOrder = -1;
  m.name = 'wet-floor';
  return { mesh: m, uniforms };
}

/** The puddle going home: beads of water that climb from the floor to the rim of the hatch. */
export function drops({ count, from, to }) {
  const rnd = mulberry32(17), pos = new Float32Array(count * 3), info = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const a = rnd() * 6.283, d = Math.pow(rnd(), 0.7) * 0.72, e = rnd() * 4, x = e < 2 ? to.x0 + rnd() * (to.x1 - to.x0) : e < 3 ? to.x0 : to.x1, z = e < 1 ? to.z0 : e < 2 ? to.z1 : to.z0 + rnd() * (to.z1 - to.z0);
    pos.set([THREE.MathUtils.clamp(from.x + Math.cos(a) * d, -0.88, 0.88), 0.004, THREE.MathUtils.clamp(from.z + Math.sin(a) * d, -2.1, -0.2)], i * 3);
    info.set([x, z, rnd(), rnd()], i * 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aTo', new THREE.BufferAttribute(info, 4));
  const uniforms = { ...U, uRise: { value: 0 }, uScale: { value: 500 }, uBeam: { value: 1 } };
  const mat = clipShader({
    uniforms,
    vertexShader: /* glsl */`
      attribute vec4 aTo; uniform float uRise, uScale, uBeam; uniform vec4 uHatch; varying vec3 vC; varying float vA, vLong;
      void main(){
        float e = clamp((uRise * 1.75 - aTo.z * 0.95) / 0.75, 0.0, 1.0), climb = e * e;
        vec3 p = mix(position, vec3(aTo.x, 2.42, aTo.y), vec3(smoothstep(0.1, 1.0, e), climb, smoothstep(0.1, 1.0, e)));
        vA = smoothstep(0.0, 0.05, e) * smoothstep(1.0, 0.97, e); vLong = 1.0 + 1.5 * e;
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition;
        vec2 q = abs(p.xz - (uHatch.xy + uHatch.zw) * 0.5 - vec2(0.05, 0.12) * (2.45 - p.y)) / (uHatch.zw - uHatch.xy) * 2.0;
        vC = vec3(0.10, 0.115, 0.13) + vec3(0.42, 0.55, 0.75) * uBeam * smoothstep(1.3, 0.8, max(q.x, q.y));
        gl_PointSize = vA > 0.0 ? clamp((0.0035 + 0.0065 * aTo.w * aTo.w) * uScale * vLong / -mvPosition.z, 1.5, 40.0) : 0.0;
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vC; varying float vA, vLong;
      void main(){
        vec2 c = (gl_PointCoord - 0.5) * 2.0; c.x *= vLong * (1.15 - 0.35 * c.y);
        float d = length(c); if (d > 1.0 || vA <= 0.0) discard;
        // a bead shows the room upside down: bright below, dark above, with a glint
        float rim = smoothstep(0.45, 0.95, d), glint = smoothstep(0.34, 0.1, length(c - vec2(-0.25, -0.35)));
        gl_FragColor = vec4(vC * (0.35 + 1.6 * smoothstep(-0.4, 0.9, c.y) * (1.0 - rim * 0.4) + 7.0 * glint), vA * mix(0.22, 0.85, max(rim * 0.8, glint)) * smoothstep(1.0, 0.86, d));
      }`,
    transparent: true, depthWrite: false,
  });
  const points = new THREE.Points(g, mat);
  points.frustumCulled = false; points.visible = false; points.name = 'drops';
  return { points, uniforms };
}

/** Dust motes drifting in the stale air; they catch the shaft light and the tube. */
export function dust({ count = 700, box, beam }) {
  const rnd = mulberry32(31);
  const pos = new Float32Array(count * 3), seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    // a third of them live in the light shaft under the hatch
    if (i < count / 3) {
      const t = rnd();
      pos[i * 3] = beam.x + (rnd() - 0.5) * 0.6 * (1 + (1 - t) * 0.4);
      pos[i * 3 + 1] = t * 2.4;
      pos[i * 3 + 2] = beam.z + (rnd() - 0.5) * 0.6;
    } else {
      pos[i * 3] = box.min.x + rnd() * (box.max.x - box.min.x);
      pos[i * 3 + 1] = box.min.y + rnd() * (box.max.y - box.min.y);
      pos[i * 3 + 2] = box.min.z + rnd() * (box.max.z - box.min.z);
    }
    seed[i] = rnd();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const uniforms = {
    ...fogU(), ...U, uK: { value: 1 }, uBeamK: { value: 1 }, uScale: { value: 500 }, uBeam: { value: new THREE.Vector3(beam.x, 0, beam.z) },
    uTube: { value: new THREE.Vector3() }, uDoorK: { value: 0 },
  };
  const mat = clipShader({
    uniforms,
    vertexShader: /* glsl */`
      ${FOGV}
      ${GLSL_AGE}
      attribute float aSeed; uniform float uK, uScale, uDoorK, uBeamK; uniform vec3 uBeam, uTube;
      varying float vA; varying vec3 vC;
      void main(){
        vec3 p = position;
        float s = aSeed * 6.2831, uTime = uTau;
        p.x += sin(uTime * 0.07 + s * 3.0) * 0.12 + sin(uTime * 0.23 + s) * 0.03;
        p.y += sin(uTime * 0.05 + s * 2.0) * 0.1 - mod(uTime * 0.008 * (0.5 + aSeed), 0.4);
        p.z += cos(uTime * 0.06 + s * 5.0) * 0.12;
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition;
        // light: inside the hatch beam, near the tube, in the door spill
        vec2 bd = p.xz - uBeam.xz;
        float beamR = 0.3 + (2.45 - p.y) * 0.08;
        float inBeam = smoothstep(beamR, beamR * 0.5, max(abs(bd.x), abs(bd.y)));
        float tube = uK * 0.22 / (1.0 + dot(p - uTube, p - uTube) * 4.0);
        float door = uDoorK * smoothstep(-2.4, -0.2, p.z) * smoothstep(0.5, 0.1, abs(p.x)) * 0.35;
        float old = ageOf(p, 0.0);
        vC = (vec3(0.65, 0.8, 1.0) * (inBeam * 0.9 * uBeamK + tube) + vec3(1.0, 0.75, 0.5) * door) * mix(0.10, 1.0, old);
        vC += vec3(2.6, 1.25, 0.40) * uGlow * ageHalo * ageHalo; // it lights up as the years go by
        float tw = 0.6 + 0.4 * sin(uTime * (1.0 + aSeed * 2.0) + s * 7.0);
        // motes right in front of the lens fade out instead of turning into big blobs
        float zc = -mvPosition.z;
        vA = tw * smoothstep(0.15, 0.6, zc);
        gl_PointSize = clamp((0.0026 + aSeed * 0.0032) * uScale / zc, 1.0, 5.0);
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      ${FOGF}
      varying float vA; varying vec3 vC;
      void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.1, d) * vA;
        gl_FragColor = vec4(vC * a * 1.4, 1.0);
        #include <fog_fragment>
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true,
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false;
  pts.name = 'dust';
  return { points: pts, uniforms };
}

/** Sparks spat out of a dead button: a tiny CPU particle system (one draw call). */
export function sparks(n = 48) {
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array(n * 3).fill(-50), life = new Float32Array(n);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aLife', new THREE.BufferAttribute(life, 1));
  const uniforms = { uScale: { value: 500 } };
  const mat = clipShader({
    uniforms,
    vertexShader: /* glsl */`
      attribute float aLife; uniform float uScale; varying float vL;
      void main(){ vL = aLife; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = clamp((0.006 + aLife * 0.016) * uScale / -mvPosition.z, 1.5, 24.0); }`,
    fragmentShader: /* glsl */`
      varying float vL; void main(){ if (vL <= 0.0) discard; float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d);
        vec3 c = mix(vec3(2.0, 0.5, 0.1), vec3(6.0, 4.5, 2.5), vL);
        gl_FragColor = vec4(c * a * vL, 1.0); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false;
  pts.name = 'sparks';
  const vel = new Float32Array(n * 3);
  let alive = 0;
  return {
    points: pts, uniforms,
    emit(at, normal, count = 18) {
      for (let k = 0, i = 0; k < count && i < n; i++) {
        if (life[i] > 0) continue;
        pos[i * 3] = at.x; pos[i * 3 + 1] = at.y; pos[i * 3 + 2] = at.z;
        const sp = 0.6 + Math.random() * 1.6;
        vel[i * 3] = normal.x * sp + (Math.random() - 0.5) * 1.4;
        vel[i * 3 + 1] = normal.y * sp + Math.random() * 1.2;
        vel[i * 3 + 2] = normal.z * sp + (Math.random() - 0.5) * 1.4;
        life[i] = 0.6 + Math.random() * 0.4;
        k++;
      }
      alive = 1.2;
    },
    update(dt) {
      if (alive <= 0) return;
      alive -= dt;
      for (let i = 0; i < n; i++) {
        if (life[i] <= 0) continue;
        life[i] -= dt * 1.6;
        vel[i * 3 + 1] -= 9.8 * dt;
        pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
        if (pos[i * 3 + 1] < 0.005) { pos[i * 3 + 1] = 0.005; vel[i * 3 + 1] *= -0.3; vel[i * 3] *= 0.5; vel[i * 3 + 2] *= 0.5; }
        if (life[i] <= 0) life[i] = 0;
      }
      g.attributes.position.needsUpdate = true;
      g.attributes.aLife.needsUpdate = true;
    },
  };
}

/** Looking up the hoistway: concrete, a landing door every storey leaking a sliver of light,
 *  converging on one impossibly distant lamp. One BackSide box, one draw call. */
export function shaftWalls({ x0, x1, z0, z1, y0, y1, map }) {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  const uniforms = { ...fogU(), uMap: { value: map }, uY0: { value: y0 }, uK: { value: 1 } };
  const mat = clipShader({
    uniforms,
    vertexShader: /* glsl */`
      ${FOGV}
      varying vec3 vW; varying vec3 vNw;
      void main(){ vW = (modelMatrix * vec4(position, 1.0)).xyz; vNw = normal; vec4 mvPosition = viewMatrix * vec4(vW, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      ${HASH}
      ${FOGF}
      uniform sampler2D uMap; uniform float uY0, uK;
      varying vec3 vW; varying vec3 vNw;
      void main(){
        vec3 an = abs(vNw);
        vec2 uv = an.x > 0.5 ? vW.zy : (an.z > 0.5 ? vW.xy : vW.xz);
        vec3 c = texture2D(uMap, uv * vec2(0.45, 0.3)).rgb;
        float h = vW.y - uY0;
        // light from far above grazes the walls; the tube below barely reaches
        float up = 0.006 + 0.03 * exp(-h * 0.6) * uK + 0.05 * smoothstep(8.0, 60.0, h);
        vec3 col = c * up * vec3(0.8, 0.9, 1.1);
        // storey bands: a landing door on the back wall every 3.4 m, light leaking round it
        float fl = mod(h + 1.1, 3.4);
        float idx = floor((h + 1.1) / 3.4);
        float onWall = step(0.5, -vNw.z);              // shaft wall facing the car's back
        float onFront = step(0.5, vNw.z);
        float doorX = abs(vW.x) < 0.48 ? 1.0 : 0.0;
        float lit = step(0.35, h21(vec2(idx, 3.0)));
        float sill = smoothstep(0.06, 0.0, abs(fl - 0.02)) * doorX;
        float jamb = smoothstep(0.025, 0.0, abs(abs(vW.x) - 0.47)) * step(fl, 2.1);
        // a soft glow spilling onto the concrete under each lit sill
        float spill = exp(-abs(fl - 0.02) * 6.0) * smoothstep(0.9, 0.2, abs(vW.x)) * 0.12;
        float leak = (sill + jamb * 0.6 + spill) * lit * (onWall + onFront) * (0.6 + 0.4 * h21(vec2(idx, 9.0)));
        vec3 warm = mix(vec3(1.0, 0.62, 0.32), vec3(0.6, 0.75, 1.0), h21(vec2(idx, 5.0)) * 0.6);
        col += warm * leak * 3.0 / (1.0 + h * 0.02);
        // door outlines (darker recess)
        float frame = (smoothstep(0.02, 0.0, abs(abs(vW.x) - 0.5)) * step(fl, 2.2) + smoothstep(0.02, 0.0, abs(fl - 2.2)) * doorX) * (onWall + onFront);
        col *= 1.0 - frame * 0.5;
        // floor numbers stencilled beside each door (faint)
        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
      }`,
    side: THREE.BackSide, fog: true,
  });
  const m = new THREE.Mesh(g, mat);
  m.name = 'shaft';
  return { mesh: m, uniforms };
}
