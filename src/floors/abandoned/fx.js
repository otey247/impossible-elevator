import * as THREE from 'three';
import { clipShader } from '../common.js';
import { mulberry32 } from '../../core/noise.js';

const HASH = /* glsl */`
  float h21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
  float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
`;
const FOGV = '#include <fog_pars_vertex>';
const FOGF = '#include <fog_pars_fragment>';
const fogU = () => THREE.UniformsUtils.clone(THREE.UniformsLib.fog);

/**
 * The drowned floor: old terrazzo under a film of black water. Where it is wet the floor lets the mirrored
 * car below show through (more at a glancing angle); each drip sends rings across it.
 */
export function wetFloor({ map, drip, x, z }) {
  const uniforms = { uTime: { value: 0 }, uDrips: { value: [-99, -99, -99, -99, -99, -99] }, uDripPos: { value: new THREE.Vector2(drip.x, drip.z) } };
  const mat = new THREE.MeshStandardMaterial({ map, color: new THREE.Color(0.34, 0.33, 0.3), roughness: 0.8, transparent: true });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vWPos; uniform float uTime, uDrips[6]; uniform vec2 uDripPos;
      ${HASH}
      float wet = 0.0; vec2 ripple = vec2(0.0);`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      {
        vec2 p = vWPos.xz;
        float low = vn(p * 1.7 + 3.0) * 0.55 + vn(p * 4.3) * 0.3 + vn(p * 11.0) * 0.15; // the floor sags toward the drip
        low += 0.38 * smoothstep(1.3, 0.1, length(p - uDripPos));
        wet = smoothstep(0.46, 0.60, low);
        for (int i = 0; i < 6; i++) {
          float age = uTime - uDrips[i];
          if (age < 0.0 || age > 3.5) continue;
          vec2 d = p - uDripPos; float r = length(d) + 1e-4, front = age * 0.32;
          float env = exp(-age * 1.1) * smoothstep(front + 0.03, front - 0.02, r) * smoothstep(0.0, 0.03, r);
          ripple += (d / r) * cos((r - front) * 70.0) * env / (1.0 + r * 6.0);
        }
        ripple += (vec2(vn(p * 14.0 + uTime * 0.6), vn(p * 14.0 - uTime * 0.5)) - 0.5) * 0.02;
        float damp = smoothstep(0.30, 0.50, low);
        diffuseColor.rgb *= mix(1.0, 0.42, damp);
        vec3 V = normalize(cameraPosition - vWPos), N = normalize(vec3(-ripple.x, 1.0, -ripple.y));
        float mirror = 0.16 + 0.84 * pow(1.0 - max(dot(N, V), 0.0), 3.0);
        diffuseColor.a = 1.0 - wet * clamp(mirror * (1.0 + dot(ripple, V.xz) * 3.0), 0.0, 0.94);
      }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = mix(mix(roughnessFactor, 0.34, smoothstep(0.0, 0.5, wet)), 0.05, wet);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      normal = normalize(normal + (viewMatrix * vec4(-ripple.x, 0.0, -ripple.y, 0.0)).xyz * wet * 0.6);`);
  };
  const g = new THREE.PlaneGeometry(x[1] - x[0], z[1] - z[0]).rotateX(-Math.PI / 2).translate((x[0] + x[1]) / 2, 0.001, (z[0] + z[1]) / 2);
  const m = new THREE.Mesh(g, mat);
  m.receiveShadow = true;
  m.renderOrder = -1;
  m.name = 'wet-floor';
  let head = 0;
  return { mesh: m, uniforms, drip(t) { uniforms.uDrips.value[head] = t; head = (head + 1) % 6; } };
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
    ...fogU(), uTime: { value: 0 }, uK: { value: 1 }, uScale: { value: 500 }, uBeam: { value: new THREE.Vector3(beam.x, 0, beam.z) },
    uTube: { value: new THREE.Vector3() }, uDoorK: { value: 0 },
  };
  const mat = clipShader({
    uniforms,
    vertexShader: /* glsl */`
      ${FOGV}
      attribute float aSeed; uniform float uTime, uK, uScale, uDoorK; uniform vec3 uBeam, uTube;
      varying float vA; varying vec3 vC;
      void main(){
        vec3 p = position;
        float s = aSeed * 6.2831;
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
        vC = vec3(0.65, 0.8, 1.0) * (inBeam * 0.9 + tube) + vec3(1.0, 0.75, 0.5) * door;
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
  const uniforms = { ...fogU(), uMap: { value: map }, uTime: { value: 0 }, uY0: { value: y0 }, uK: { value: 1 } };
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
      uniform sampler2D uMap; uniform float uTime, uY0, uK;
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
