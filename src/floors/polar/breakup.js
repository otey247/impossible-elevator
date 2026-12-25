import * as THREE from 'three';
import { clipShader } from '../common.js';
import { ease } from '../../core/moment.js';
import { mulberry32 } from '../../core/noise.js';
import { LEADS, SHIP, shipW, shipLocal } from './layout.js';
import { T } from './course.js';
import { hullAt } from './hull.js';
import { slab, floeMaterial } from './terrain.js';

/*
 * What the ice does when she goes: a crack that runs out to the visitor, floes heaved up round her berth, slabs
 * that hang on to her hull and drop off one by one, the dust of all that, and the water she carries up with her.
 */
const sm = THREE.MathUtils.smoothstep, G = 9.81, CRACK = 1.5; // the crack takes that long to arrive

export function buildBreakup(env, assets, light) {
  const high = env.quality === 'high', field = assets.field, ground = (x, z) => Math.max(0, field.depth(x, z)), objects = [], U = { uAt: { value: -1 }, uRun: { value: 0 }, uFade: { value: 1 }, uShip: { value: new THREE.Matrix4() }, uVel: { value: new THREE.Vector3() } };
  const GLOW = /* glsl */`vec3 lit(vec3 P, float fwd){ // light on something small and white
    vec3 d = uHull.xyz + vec3(0.0, 9.0, 0.0) - P, a = uLampA - P, b = uLampB - P;
    return uMoonCol * (0.05 + 0.30 * fwd) + uSkyCol * 1.1 + uAurCol * uAur * 1.2 + vec3(0.03, 0.62, 0.27) * uShine * 26.0 / (60.0 + dot(d, d)) + uLampCol * uLampK * (0.10 / (1.0 + dot(a, a)) + 0.08 / (1.0 + dot(b, b))); }`;

  /* ---------- floes ---------- */
  const rnd = mulberry32(4412), ring = [], held = [];
  for (let i = 0; i < (high ? 58 : 40); i++) { // round the berth, hinged on their outer edge
    const s = i % 2 ? 1 : -1, lx = -16.5 + 34.5 * ((i >> 1) + rnd() * 0.8) / (high ? 29 : 20), size = 1.7 + 3.6 * rnd() ** 1.5, w = Math.abs(hullAt(lx, 0, 1).z), near = w + 0.5 + rnd() * 1.4;
    ring.push({ lx, lz: s * near, s, size, thick: 0.28 + 0.3 * rnd(), turn: rnd() * 6.28, tilt: 0.4 + 0.85 * rnd(), rest: (rnd() - 0.5) * 0.5, lag: rnd() * 1.6 + Math.abs(lx) * 0.03, seed: rnd() });
  }
  for (let i = 0; i < (high ? 46 : 28); i++) { // frozen to her below the waterline
    const s = rnd() < 0.5 ? 1 : -1, x = -14 + 27 * rnd(), y = -0.6 - 2.5 * rnd(), n = new THREE.Vector3(), p = hullAt(x, y, s), a = hullAt(x, y + 0.3, s).sub(hullAt(x, y - 0.3, s)), size = 0.7 + 2.3 * rnd() ** 1.4;
    n.crossVectors(new THREE.Vector3(1, 0, 0), a).multiplyScalar(s).normalize();
    held.push({ p: p.addScaledVector(n, 0.05), q: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 6.28)), size, long: 0.7 + 0.6 * rnd(), thick: 0.3 + 0.55 * rnd(), when: T.free - 0.2 + 12.5 * (i / (high ? 46 : 28)) ** 1.25 + rnd() * 0.6, spin: new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize(), rate: 0.6 + 2.2 * rnd(), seed: 1 + rnd(), from: new THREE.Vector3(), vel: new THREE.Vector3(), turned: new THREE.Quaternion(), lands: 0, floor: 0, wet: false });
  }
  const mat = floeMaterial(env, light, true), all = [...ring, ...held], sets = [0, 1, 2].map((k) => {
    const mine = all.filter((_, i) => i % 3 === k), g = slab(rnd, high ? 3 : 2), im = new THREE.InstancedMesh(g, mat, mine.length); g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(new Float32Array(mine.map((f) => f.seed)), 1));
    im.castShadow = im.receiveShadow = true; im.frustumCulled = false; im.name = 'floes'; objects.push(im); if (env.quality !== 'low') { const m = env.reflect(im); im.userData.twin.frustumCulled = false; objects.push(m); }
    return { im, mine };
  });

  /* ---------- the crack ---------- */
  const SEG = 260, SIDE = 26, BR = 14, nv = (SEG + 1 + SIDE * (BR + 1)) * 2, cp = new Float32Array(nv * 3), ci = new Float32Array(nv * 3), cx = [];
  for (let i = 0; i < SEG; i++) { const k = i * 2; cx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
  for (let b = 0; b < SIDE; b++) for (let i = 0; i < BR; i++) { const k = (SEG + 1 + b * (BR + 1) + i) * 2; cx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
  const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.BufferAttribute(cp, 3)); cg.setAttribute('aC', new THREE.BufferAttribute(ci, 3)); cg.setIndex(cx);
  const crack = new THREE.Mesh(cg, clipShader({
    uniforms: { ...env.U, ...U }, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    vertexShader: /* glsl */`
      attribute vec3 aC; varying vec3 vC; varying vec3 vW;
      void main(){ vC = aC; vW = position; vec4 mvPosition = viewMatrix * vec4(position, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition; }`,
    fragmentShader: /* glsl */`
      uniform float uRun, uFade; varying vec3 vC; varying vec3 vW;
      ${env.GLSL}
      ${GLOW}
      void main(){ // aC: metres from the ship, across (metres), width of the gap
        if (vC.x > uRun) discard;
        float d = distance(vW, cameraPosition), px = fwidth(vC.y), x = abs(vC.y), tip = smoothstep(0.0, 5.0, uRun - vC.x), bare = smoothstep(0.03, -0.01, snowDepth(vW.xz));
        float w = vC.z * mix(1.0, 0.22, bare * smoothstep(8.0, 14.0, vC.x)) * tip * uFade * (0.7 + 0.6 * pN2(vW.xz * 1.7)), gap = smoothstep(w + px, w - px * 0.5, x) * min(1.0, w / max(px, 1e-4) * 1.4);
        // the glassy break on either side of it, flaked where it ran
        float flake = pN2(vW.xz * 3.1) * 0.5 + pN2(vW.xz * 11.0) * 0.5, r = max((0.02 + 0.30 * flake * flake * flake) * (0.4 + vC.z * 14.0), px * 1.2), torn = max(smoothstep(r, r * 0.3, x) * (0.15 + 0.65 * pN2(vW.xz * 27.0)), smoothstep(max(0.003 + 0.020 * flake, px * 1.2), 0.0, x) * (0.25 + 0.75 * smoothstep(0.3, 0.6, pN2(vW.xz * 5.0))));
        vec3 l = lit(vW, 0.12); vec3 white = l * mix(vec3(0.75, 0.85, 0.95), vec3(0.95), 1.0 - bare) * (1.0 + 1.0 * flake), dark = vec3(0.002, 0.010, 0.015) + l * vec3(0.01, 0.05, 0.07);
        float a = torn * mix(0.30, 0.95, bare) * tip * uFade; vec3 c = mix(white, dark, gap); a = max(a, gap * 0.95);
        gl_FragColor = vec4(polarAir(c, vW), a); }`,
  })); crack.frustumCulled = false; crack.renderOrder = 11; crack.visible = false; crack.name = 'crack'; objects.push(crack);
  let run = 1;
  const layCrack = (aim) => { // from her stern down the lead, then to the visitor's feet
    const R = mulberry32(17), stern = shipW(-15.5, 0.5), pts = [new THREE.Vector3(stern[0], 0, stern[1])];
    for (const [x, z] of [...LEADS[0]].reverse()) if (z > stern[1] + 4 && z < aim.z - 7 && z > -75) pts.push(new THREE.Vector3(x + (R() - 0.5) * 3.2, 0, z));
    const last = pts[pts.length - 1], to = new THREE.Vector3(aim.x, 0, aim.z), d = to.clone().sub(last).setY(0), l = d.length(); pts.push(last.clone().addScaledVector(d, Math.max(0.2, l - (aim.car ? 3.1 : 2.1)) / l).add(new THREE.Vector3(aim.car ? -0.35 : 0, 0, 0)));
    const c = new THREE.CatmullRomCurve3(pts, false, 'centripetal'), L = c.getLength(), p = new THREE.Vector3(), t = new THREE.Vector3(), line = []; run = L;
    let o0 = 0, o1 = 0, i0 = 0, i1 = 1; // ice breaks in straight runs with sharp turns
    const put = (k, x, z, nx, nz, s, half, gap) => { for (const e of [0, 1]) { const o = (k * 2 + e) * 3, v = e ? half : -half; cp[o] = x + nx * v; cp[o + 2] = z + nz * v; cp[o + 1] = ground(cp[o], cp[o + 2]) + 0.012; ci[o] = s; ci[o + 1] = v; ci[o + 2] = gap; } };
    for (let i = 0; i <= SEG; i++) {
      const u = i / SEG; c.getPointAt(u, p); c.getTangentAt(u, t); if (i >= i1) { o0 = o1; o1 = (R() - 0.5) * (R() < 0.25 ? 1.5 : 0.6); i0 = i; i1 = i + 1 + Math.floor(R() * 6); } const o = (o0 + (o1 - o0) * (i - i0) / (i1 - i0)) * sm(i, 0, 8) * (1 - sm(i, SEG - 12, SEG));
      const gap = (0.020 + 0.035 * R()) * (1 - 0.75 * sm(u, 0.93, 1)) + 0.10 * (1 - sm(u, 0, 0.12)); line.push([p.x - t.z * o, p.z + t.x * o, t.x, t.z, u * L]); put(i, p.x - t.z * o, p.z + t.x * o, -t.z, t.x, u * L, 0.55, gap);
    }
    for (let b = 0; b < SIDE; b++) {
      const [x, z, tx, tz, s] = line[Math.floor((0.05 + 0.93 * (b + R()) / SIDE) * SEG)], turn = (R() < 0.5 ? 1 : -1) * (0.45 + 0.9 * R()), len = (1.2 + 6 * R() ** 2) * (1 - 0.5 * sm(s / L, 0.9, 1)); let a = Math.atan2(tz, tx) + turn, X = x, Z = z;
      for (let i = 0; i <= BR; i++) { const f = i / BR; put(SEG + 1 + b * (BR + 1) + i, X, Z, -Math.sin(a), Math.cos(a), s + f * len * 1.6, 0.30, 0.016 * (1 - f) + 0.002); if (R() < 0.45) a += (R() - 0.5) * 1.3; X += Math.cos(a) * len / BR; Z += Math.sin(a) * len / BR; }
    }
    cg.attributes.position.needsUpdate = cg.attributes.aC.needsUpdate = true;
    return line;
  };

  /* ---------- dust and frost smoke ---------- */
  const MAXP = high ? 430 : 250, pa = [new Float32Array(MAXP * 4), new Float32Array(MAXP * 4), new Float32Array(MAXP * 4)];
  const quad = (count, attrs) => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3)); g.setIndex([0, 1, 2, 2, 1, 3]); for (const [k, a] of attrs) g.setAttribute(k, new THREE.InstancedBufferAttribute(a, 4)); g.instanceCount = count; return g; };
  const pg = quad(0, [['aP', pa[0]], ['aB', pa[1]], ['aK', pa[2]]]);
  const puffs = new THREE.Mesh(pg, clipShader({
    uniforms: { ...env.U, ...U }, transparent: true, depthWrite: false, fog: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */`
      attribute vec4 aP, aB, aK; uniform float uAt; varying vec2 vC; varying vec3 vW; varying vec4 vI;
      void main(){ // aP: place, second it is raised; aB: life, size, rise, thickness; aK: seed, drift x, z, sinks
        float age = uAt - aP.w, u = age / aB.x; vC = position.xy; vI = vec4(u, aK.x, aB.w, aB.y);
        if (u <= 0.0 || u >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        float out_ = 1.0 - exp(-age * 2.2), s = aB.y * (0.30 + 0.9 * out_ + 0.5 * u);
        vec3 p = aP.xyz + vec3(aK.y, 0.0, aK.z) * (out_ * 0.45 + age * 0.35); p.y += aB.z * out_ - aK.w * age * age * 0.12; p.y = max(p.y, s * 0.18);
        vec4 mvPosition = viewMatrix * vec4(p, 1.0); vec2 o = position.xy * s * vec2(1.5, 0.8); mvPosition.xy += o; vW = p + transpose(mat3(viewMatrix)) * vec3(o, 0.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition; }`,
    fragmentShader: /* glsl */`
      varying vec2 vC; varying vec3 vW; varying vec4 vI;
      ${env.GLSL}
      ${GLOW}
      void main(){
        float r = length(vC), u = vI.x; vec2 q = vC * vec2(2.4, 1.3) + vI.y * 37.0; q += (vec2(pN2(q * 1.4 + uTime * 0.12), pN2(q * 1.4 + 7.0)) - 0.5) * 1.3;
        float f = pN2(q * 1.6) * 0.5 + pN2(q * 3.7 - u * 1.5) * 0.3 + pN2(q * 8.0) * 0.2, a = smoothstep(1.0, 0.1, r + (f - 0.5) * 1.3) * smoothstep(0.24 + 0.40 * u, 0.80 + 0.2 * u, f + 0.34 * (1.0 - r));
        vec3 V = vW - cameraPosition; float d = length(V); a *= vI.z * smoothstep(0.0, 0.03, u) * (1.0 - u) * smoothstep(-0.02, 0.5, vW.y) * smoothstep(0.6, 2.5, d);
        if (a < 0.003) discard;
        vec3 c = lit(vW, pow(max(dot(V / d, uMoonDir), 0.0), 3.0)) * (0.75 + 0.7 * f);
        gl_FragColor = vec4(polarAir(c, vW) * a, a); }`,
  })); puffs.frustumCulled = false; puffs.renderOrder = 13; puffs.visible = false; puffs.name = 'ice-dust'; objects.push(puffs);

  /* ---------- water off her keel, powder off her yards, chips off the ice ---------- */
  const NG = high ? 4600 : 2200, NC = high ? 520 : 260, ga = [new Float32Array((NG + NC) * 4), new Float32Array((NG + NC) * 4)];
  for (let i = 0; i < NG; i++) { // shed by the ship: aA place on her and kind (1 water, 2 snow), aD life, phase, thickness, share
    const water = rnd() < 0.72, x = -15 + 29 * rnd(), s = rnd() < 0.5 ? 1 : -1, y = water ? (rnd() < 0.35 ? -4.5 + 0.7 * rnd() : -3.6 + 4.6 * rnd()) : (rnd() < 0.4 ? 3 + rnd() : 8 + 14 * rnd()), p = water ? hullAt(x, Math.max(y, -4.3), y < -3.9 ? s * 0.6 : s) : new THREE.Vector3(x * 0.8, y, (rnd() - 0.5) * 11 * (1 - y / 30));
    ga[0].set([p.x, water ? y : p.y, p.z * (y < -3.9 ? 0.4 : 1), water ? 1 : 2], i * 4); ga[1].set([water ? 1.1 + 0.9 * rnd() : 2.6 + 2.2 * rnd(), rnd() * 9, rnd(), rnd()], i * 4);
  }
  const grains = new THREE.Mesh(quad(NG + NC, [['aA', ga[0]], ['aD', ga[1]]]), clipShader({
    uniforms: { ...env.U, ...U, uPx: { value: 0.0011 } }, transparent: true, depthWrite: false, fog: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */`
      attribute vec4 aA, aD; uniform float uAt, uPx; uniform mat4 uShip; uniform vec3 uVel;
      ${env.GLSL}
      ${GLOW}
      varying vec2 vC; varying vec4 vCol; varying vec2 vThread;
      float pour(float t){ return smoothstep(${(T.free - 1.4).toFixed(1)}, ${T.free.toFixed(1)}, t) * (0.10 + 0.90 * (1.0 - smoothstep(11.5, 21.0, t))) * (1.0 - smoothstep(38.0, 46.0, t)); }
      float shed(float t){ return smoothstep(${T.heave.toFixed(1)}, ${(T.heave + 0.5).toFixed(1)}, t) * (0.25 + 0.75 * (1.0 - smoothstep(16.0, 24.0, t)) + 0.35 * smoothstep(25.0, 27.0, t)) * (1.0 - smoothstep(36.0, 44.0, t)); }
      void main(){
        vec3 p, v; float w, soft = 0.0, fade = 1.0; vC = position.xy; vThread = vec2(0.0);
        if (aA.w < 0.5) { // a chip thrown off the crack: aD second, speed up, thickness, heading
          float age = uAt - aD.x; if (age <= 0.0 || age > 1.6) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          v = vec3(cos(aD.w * 6.283) * 0.5, aD.y, sin(aD.w * 6.283) * 0.5); p = aA.xyz + v * age - vec3(0.0, 4.9 * age * age, 0.0); v.y -= 9.8 * age; w = 0.003 + 0.007 * aD.z; if (p.y < 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        } else {
          float turn = floor((uAt + aD.y) / aD.x), born = turn * aD.x - aD.y, age = uAt - born, r = pH2(vec2(aD.w * 91.0, turn)); bool water = aA.w < 1.5;
          if (r > (water ? pour(born) : shed(born)) || uAt < 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          p = (uShip * vec4(aA.xyz + (vec3(pH2(vec2(turn, aD.z * 7.0)), 0.0, pH2(vec2(aD.z * 5.0, turn))) - 0.5) * vec3(1.6, 0.0, 0.3), 1.0)).xyz;
          if (water) { p += -uVel * age * 0.55; v = vec3(-uVel.x * 0.3, -9.8 * age - 0.4, -uVel.z * 0.3); p.y -= 4.9 * age * age; w = (0.010 + 0.060 * aD.z * aD.z) * (0.25 + distance(p, cameraPosition) / 45.0); if (aD.w > 0.55) { w = (0.12 + 0.34 * aD.z) * smoothstep(-4.0, 30.0, distance(p, cameraPosition)); vThread = vec2(aD.z * 40.0 + turn, age); fade = smoothstep(0.0, 0.25, age) * smoothstep(aD.x, aD.x * 0.5, age) * 0.6; } }
          else { float k = 1.0 - exp(-age * 1.6); v = vec3(uWindDir.x * 1.6, -2.0, uWindDir.z * 1.6); p += -uVel * age * 0.92 + vec3(uWindDir.x, 0.0, uWindDir.z) * age * 1.3 + vec3(sin(age * 2.0 + aD.z * 40.0), 0.0, cos(age * 1.7 + aD.w * 40.0)) * 0.35 * k; p.y -= 1.9 * (age - k / 1.6); w = 0.010 + 0.022 * aD.z; soft = 1.0; fade = smoothstep(0.0, 0.3, age) * smoothstep(aD.x, aD.x * 0.6, age); }
          if (p.y < 0.02) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        }
        vec3 e = p - cameraPosition; float d = length(e), wide = max(w, d * uPx * 0.8); vec4 mvPosition = viewMatrix * vec4(p, 1.0); vec3 sv = mat3(viewMatrix) * v; vec2 dir = normalize(sv.xy + vec2(1e-4, 0.0));
        float long_ = wide + (soft > 0.5 ? 0.0 : length(sv.xy) * (vThread.x > 0.0 ? 0.14 : 0.030)); mvPosition.xy += dir * position.y * long_ + vec2(dir.y, -dir.x) * position.x * wide;
        // @clip
        gl_Position = projectionMatrix * mvPosition;
        float a = min(1.0, w / wide) * fade * smoothstep(0.5, 2.0, d) * (soft > 0.5 ? 0.7 : 0.8); vec3 c = lit(p, pow(max(dot(e / d, uMoonDir), 0.0), 2.0)) * (soft > 0.5 ? 1.5 : 1.15); vCol = vec4(polarAir(c, p) * a, a * 0.7); }`,
    fragmentShader: /* glsl */`
      varying vec2 vC; varying vec4 vCol; varying vec2 vThread; uniform float uTime;
      float h(vec2 q){ vec3 a = fract(vec3(q.xyx) * 0.1031); a += dot(a, a.yzx + 33.33); return fract((a.x + a.y) * a.z); }
      float n(vec2 q){ vec2 i = floor(q), f = fract(q); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main(){
        float a = max(1.0 - dot(vC, vC), 0.0);
        if (vThread.x > 0.0) { vec2 q = vec2(vC.x * 6.0 + vThread.x, vC.y * 2.2); a *= smoothstep(0.42, 0.85, n(q) * 0.55 + n(q * vec2(2.7, 3.4)) * 0.45) * 1.3; } // torn into threads
        gl_FragColor = vCol * a; }`,
  })); grains.frustumCulled = false; grains.renderOrder = 13; grains.visible = false; grains.name = 'spray'; objects.push(grains);

  /* ---------- one voyage ---------- */
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), ax = new THREE.Vector3(), e = new THREE.Vector3(), NONE = new THREE.Quaternion(), pose = {}, pose2 = {};
  const begin = (course, aim) => {
    const line = layCrack(aim), R = mulberry32(5), P = [], share = high ? 1 : 0.58, puff = (x, y, z, t0, life, size, rise, thick, dx = 0, dz = 0, sink = 0) => { if (P.length < MAXP) P.push([x, y, z, t0, life, size, rise, thick, R(), dx, dz, sink]); };
    for (const h of held) { // each lets go where she will be by then, with the way she has on her
      course.frame(h.when, m); h.from.copy(h.p).applyMatrix4(m); q.setFromRotationMatrix(m); h.turned.copy(q).multiply(h.q); course.at(h.when, pose); course.at(h.when + 0.05, pose2); h.vel.set(pose2.x - pose.x, pose2.y - pose.y, pose2.z - pose.z).multiplyScalar(20);
      const y0 = Math.max(0.05, h.from.y); h.lands = (h.vel.y + Math.sqrt(Math.max(0, h.vel.y ** 2 + 2 * G * y0))) / G; const x = h.from.x + h.vel.x * h.lands, z = h.from.z + h.vel.z * h.lands, [lx, lz] = shipLocal(x, z);
      h.gone = Math.hypot(x - aim.x, z - aim.z) < 8; h.wet = Math.abs(lx) < 17 && Math.abs(lz) < 4.4; h.floor = ground(x, z);
      if (!h.gone) for (let i = 0; i < 3 * share; i++) puff(x + (R() - 0.5) * h.size, h.floor, z + (R() - 0.5) * h.size, h.when + h.lands - 0.03, 1.8 + 2.5 * R(), h.size * (0.7 + 0.8 * R()), 0.4 + 0.9 * R(), 0.55, (R() - 0.5) * 3, (R() - 0.5) * 3, 0.6);
    }
    for (let i = 0; i < 120 * share; i++) { const l = line[Math.floor(R() ** 0.8 * SEG)], near = Math.hypot(l[0] - aim.x, l[1] - aim.z); puff(l[0], 0, l[1], T.crack + CRACK * l[4] / run, 1.0 + 1.9 * R(), (0.12 + 0.30 * R()) * (1 + 0.012 * near), 0.12 + 0.5 * R() ** 2, 0.5, (R() - 0.5) * 1.2 + 0.5, (R() - 0.5) * 1.2 + 0.3, 0.5); }
    for (let i = 0; i < 96 * share; i++) { const f = ring[Math.floor(R() * ring.length)], [x, z] = shipW(f.lx, f.lz), o = R(); puff(x, 0, z, T.heave - 0.2 + (o < 0.6 ? 0.7 * R() : 0.8 + 3.4 * R()), 2.5 + 3.5 * R(), 1.2 + 2.4 * R(), 0.8 + 3.4 * R() ** 1.5, 0.7, (R() - 0.5) * 2 + f.s * 1.2, (R() - 0.5) * 2 + f.s * 1.2, 0.4); }
    for (let i = 0; i < 60 * share; i++) { const [x, z] = shipW(-15 + 30 * R(), (R() - 0.5) * 6); puff(x, 0, z, T.free + 1.5 + 41 * (i + R()) / (60 * share), 7 + 7 * R(), 3.2 + 3.4 * R(), 1.4 + 2.4 * R(), 0.20, 1.0, 0.7, -0.05); } // the open water smokes in the cold
    for (let i = 0; i < 46 * share; i++) { const [x, z] = shipW(-16 + 32 * R(), (R() < 0.5 ? -1 : 1) * (3.5 + 2 * R())); puff(x, 0, z, T.home - 3.2 + 2.6 * R(), 2.5 + 3 * R(), 1.2 + 2.2 * R(), 0.8 + 1.6 * R(), 0.6, (R() - 0.5) * 4, (R() - 0.5) * 4, 0.4); }
    P.forEach((v, i) => { for (let k = 0; k < 3; k++) for (let j = 0; j < 4; j++) pa[k][i * 4 + j] = v[k * 4 + j]; }); pg.instanceCount = P.length; for (const k of ['aP', 'aB', 'aK']) pg.attributes[k].needsUpdate = true;
    for (let i = 0; i < NC; i++) { const l = line[Math.floor(R() ** 0.45 * SEG)]; ga[0].set([l[0] + (R() - 0.5) * 0.15, ground(l[0], l[1]), l[1] + (R() - 0.5) * 0.15, 0], (NG + i) * 4); ga[1].set([T.crack + CRACK * l[4] / run + R() * 0.12, 0.6 + 2.6 * R() ** 2, R(), R()], (NG + i) * 4); }
    for (const k of ['aA', 'aD']) grains.geometry.attributes[k].needsUpdate = true;
  };

  const play = (t, course, frame) => {
    U.uAt.value = t; U.uRun.value = Math.max(0, t - T.crack) / CRACK * run; U.uFade.value = 1 - ease(T.home - 12, T.end - 1.5, t); U.uShip.value.copy(frame);
    course.at(t, pose); course.at(t + 0.05, pose2); U.uVel.value.set(pose2.x - pose.x, pose2.y - pose.y, pose2.z - pose.z).multiplyScalar(20);
    crack.visible = t > T.crack && t < T.end - 1.5; puffs.visible = t > T.crack; grains.visible = t > T.crack && t < 47;
    const on = t > T.heave - 0.4 && t < T.end - 0.2;
    for (const { im } of sets) { im.visible = on; if (im.userData.twin) im.userData.twin.visible = on; }
    if (!on) return;
    for (const f of ring) { // up on edge as she heaves, down again behind her, awash until the berth freezes over
      const h = t - (T.heave + f.lag * 0.5), kick = ease(0, 0.5 + f.lag * 0.3, h), fall = ease(T.free + 0.4 + f.lag, T.free + 1.5 + f.lag, t), back = ease(T.home - 1.2 + f.lag * 0.4, T.home - 0.2 + f.lag * 0.4, t) * 0.45, sunk = ease(T.end - 4.5 + f.lag * 0.8, T.end - 1.2 + f.lag * 0.4, t);
      const heave = Math.sin(t * 3.4 + f.lx * 0.12) * f.s * 0.10 * ease(T.heave, T.heave + 1, t) * (1 - fall), up_ = Math.max(kick * (1 - fall), back * (1 - sunk));
      const a = f.tilt * up_ + heave + f.rest * fall * (1 - sunk) * (0.6 + 0.4 * Math.sin(t * 0.9 + f.seed * 20)), [x, z] = shipW(f.lx, f.lz + f.s * (0.7 * kick + 0.25 * back));
      e.set(Math.cos(SHIP.yaw), 0, -Math.sin(SHIP.yaw)); q.setFromAxisAngle(up, f.turn); q2.setFromAxisAngle(e, a * f.s); q.premultiply(q2);
      f.m = (f.m || new THREE.Matrix4()).compose(p.set(x, -0.5 - f.thick * 0.5 + 0.5 * kick + Math.sin(Math.max(a, 0)) * f.size * 0.30 + 0.04 * Math.sin(t * 1.3 + f.seed * 30) * fall - 0.9 * sunk, z), q, s.set(f.size, f.thick, f.size));
    }
    for (const h of held) {
      h.m = h.m || new THREE.Matrix4(); const f = t - h.when;
      if (h.gone && f > 0) h.m.makeScale(0, 0, 0);
      else if (f < 0) { h.m.compose(h.p, h.q, s.set(h.size, h.thick, h.size * h.long)).premultiply(frame); }
      else {
        const k = Math.min(f, h.lands), rest = f - h.lands; p.copy(h.from).addScaledVector(h.vel, k); p.y -= 4.905 * k * k;
        q.setFromAxisAngle(h.spin, h.rate * k).multiply(h.turned);
        if (rest > 0) { // into the water, or flat on the ice, where the snow has it by the time anyone looks again
          ax.set(0, 1, 0).applyQuaternion(q); q2.setFromUnitVectors(ax, e.set(0, ax.y < 0 ? -1 : 1, 0)); q.premultiply(q2.slerp(NONE, 1 - ease(0, 0.22, rest) * 0.93));
          p.y = h.wet ? -0.3 - h.thick * 0.3 - 1.4 * ease(0, 0.7, rest) + 1.5 * ease(0.7, 2.2, rest) - 1.6 * ease(T.home - 9, T.home - 3, t) : h.floor + h.thick * 0.32 - (h.thick + 0.3) * ease(35, 47, t);
        }
        h.m.compose(p, q, s.set(h.size, h.thick, h.size * h.long));
      }
    }
    for (const { im, mine } of sets) { mine.forEach((f, i) => im.setMatrixAt(i, f.m)); im.instanceMatrix.needsUpdate = true; }
  };
  const rest = () => { U.uAt.value = -1; for (const o of [crack, puffs, grains]) o.visible = false; for (const { im } of sets) { im.visible = false; if (im.userData.twin) im.userData.twin.visible = false; } };
  rest();
  return { objects, begin, play, rest };
}
