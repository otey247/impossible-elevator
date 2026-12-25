import * as THREE from 'three';
import { mulberry32 } from '../../core/noise.js';
import { clipShader } from '../common.js';
import { AF, SD, BOARDS, ROWS, ROWH } from './build.js';
import { FOG_TINT_GLSL as FOG_TINT } from './lamps.js';

/* ------------------------------------------------------------------ */
/* shelved books: one InstancedMesh, spines from the atlas             */
/* ------------------------------------------------------------------ */

/** A book in a unit box: rounded spine on -z (faces the room), covers on +-x, page block on top. */
function bookGeometry() {
  const pos = [], uv = [], face = [], idx = [];
  const v = (x, y, z, u, w, f) => { pos.push(x, y, z); uv.push(u, w); face.push(f); return pos.length / 3 - 1; };
  // spine: 4 segments, bulging out
  const NS = 4, bulge = 0.07;
  const row0 = [], row1 = [];
  for (let i = 0; i <= NS; i++) {
    const t = i / NS, x = 0.5 - t;
    const z = -0.5 - bulge * Math.sin(Math.PI * t);
    row0.push(v(x, -0.5, z, t, 0, 0)); row1.push(v(x, 0.5, z, t, 1, 0));
  }
  for (let i = 0; i < NS; i++) idx.push(row0[i], row1[i], row0[i + 1], row0[i + 1], row1[i], row1[i + 1]);
  // covers (+x and -x), u = 0 at the spine
  for (const s of [1, -1]) {
    const a = v(0.5 * s, -0.5, -0.5, 0, 0, 1), b = v(0.5 * s, 0.5, -0.5, 0, 1, 1), c = v(0.5 * s, 0.5, 0.5, 1, 1, 1), d = v(0.5 * s, -0.5, 0.5, 1, 0, 1);
    if (s > 0) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d);
  }
  // top (page block framed by the boards)
  {
    const a = v(-0.5, 0.5, -0.5 - bulge * 0.6, 0, 0, 2), b = v(0.5, 0.5, -0.5 - bulge * 0.6, 1, 0, 2), c = v(0.5, 0.5, 0.5, 1, 1, 2), d = v(-0.5, 0.5, 0.5, 0, 1, 2);
    idx.push(a, d, c, a, c, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aFace', new THREE.Float32BufferAttribute(face, 1));
  for (let i = 0; i < idx.length; i += 3) [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]];
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * Fill shelf runs with books. runs: [{ m: Matrix4 (side frame -> world), s0, s1, nb, bw }]
 * in side-0 coordinates (shelf front at z = AF, room toward -z).
 */
export function layoutBooks(runs, atlas, seed = 5) {
  const rnd = mulberry32(seed);
  const mats = [], data = [];
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), T = new THREE.Vector3(), E = new THREE.Euler();
  const cells = atlas.cols * atlas.rows;
  const push = (run, x, y, z, t, h, d, rz, ry, cell, tint) => {
    E.set(0, ry, rz); Q.setFromEuler(E); S.set(t, h, d); T.set(x, y, z);
    M.compose(T, Q, S).premultiply(run.m);
    mats.push(M.clone());
    const L = atlas.designs[cell].L;
    data.push(cell, L[0] * tint, L[1] * tint, L[2] * tint);
  };
  for (const run of runs) {
    for (let r = 0; r < ROWS; r++) {
      const y0 = BOARDS[r], clear = BOARDS[r + 1] - 0.032 - y0;
      const bottom = r === 0;
      for (let k = 0; k < run.nb; k++) {
        const xs = run.s0 + k * run.bw + 0.0225, xe = run.s0 + (k + 1) * run.bw - 0.0225;
        let x = xs + 0.003 + rnd() * 0.01;
        let series = 0, sCell = 0, sH = 0, sT = 0, sD = 0;
        const newSize = () => clear * (bottom ? 0.8 + rnd() * 0.15 : 0.6 + rnd() * 0.32);
        let sizeH = newSize();
        // shelves at the very top hold some flat stacks and are sparser
        while (x < xe - 0.02) {
          const p = rnd();
          if (series <= 0 && p < 0.025) { x += 0.04 + rnd() * 0.1; continue; } // gap
          if (series <= 0 && p < 0.07 && xe - x > 0.3) {
            // a stack of books lying flat
            const n = 2 + Math.floor(rnd() * 4);
            const sw = 0.2 + rnd() * 0.12;
            let yy = y0;
            for (let q = 0; q < n && yy < y0 + clear - 0.06; q++) {
              const th = 0.025 + rnd() * 0.035, d = 0.15 + rnd() * 0.08, len = sw * (1 - q * 0.06);
              push(run, x + sw / 2 + (rnd() - 0.5) * 0.02, yy + th / 2, AF + 0.012 + d / 2, th, len, d, Math.PI / 2, (rnd() - 0.5) * 0.08, Math.floor(rnd() * cells), 0.85 + rnd() * 0.3);
              yy += th;
            }
            x += sw + 0.01;
            continue;
          }
          if (series <= 0) {
            if (rnd() < 0.3) { series = 3 + Math.floor(rnd() * 9); sCell = Math.floor(rnd() * cells); sT = 0.03 + rnd() * 0.03; sH = Math.min(clear - 0.03, sizeH * (0.9 + rnd() * 0.25)); sD = Math.min(SD - 0.03, sH * (0.62 + rnd() * 0.12)); }
            else series = -1;
          }
          let t, h, d, cell, tint;
          if (series > 0) { t = sT * (0.96 + rnd() * 0.08); h = sH; d = sD; cell = sCell; tint = 0.95 + rnd() * 0.08; series--; }
          else {
            t = 0.018 + Math.pow(rnd(), 1.6) * 0.06;
            h = Math.min(clear - 0.02, sizeH * (0.86 + rnd() * 0.24));
            d = Math.min(SD - 0.025, h * (0.6 + rnd() * 0.16));
            cell = Math.floor(rnd() * cells); tint = 0.8 + rnd() * 0.4;
            if (rnd() < 0.12) sizeH = newSize();
            series = 0;
          }
          if (x + t > xe) {
            // lean the last book into the remaining space
            const room = xe - x;
            if (room > 0.035 && h < clear - 0.02) {
              const a = Math.min(0.42, Math.asin(Math.min(1, (room - t * 0.6) / h)));
              if (a > 0.05) push(run, x + room / 2, y0 + (h * Math.cos(a) + t * Math.sin(a)) / 2, AF + 0.012 + d / 2, t, h, d, -a, 0, cell, tint);
            }
            break;
          }
          const pull = rnd() < 0.05 ? -(0.02 + rnd() * 0.06) : rnd() * 0.012;
          push(run, x + t / 2, y0 + h / 2, AF + 0.012 + pull + d / 2, t, h, d, 0, (rnd() - 0.5) * 0.03, cell, tint);
          x += t + (rnd() < 0.15 ? 0.002 + rnd() * 0.004 : 0.0006);
        }
      }
    }
  }
  return { mats, data: new Float32Array(data) };
}

export function shelvedBooks(layout, atlas, lamp) {
  const geo = bookGeometry();
  const n = layout.mats.length;
  geo.setAttribute('aBook', new THREE.InstancedBufferAttribute(layout.data, 4));
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0 });
  const U = { uAtlas: { value: atlas.map }, uGold: { value: atlas.mask } };
  lamp.patch(mat, (s) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aFace; attribute vec4 aBook;
        varying float vFace; varying vec4 vBook; varying vec2 vBUv; varying vec3 vDim;`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        vFace = aFace; vBook = aBook; vBUv = uv;
        vDim = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uAtlas, uGold;
        varying float vFace; varying vec4 vBook; varying vec2 vBUv; varying vec3 vDim;
        float bh21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float bn21(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(bh21(i), bh21(i + vec2(1, 0)), f.x), mix(bh21(i + vec2(0, 1)), bh21(i + vec2(1, 1)), f.x), f.y); }`)
      .replace('#include <map_fragment>', `
        float goldM = 0.0, bRough = 0.62;
        {
          vec3 leather = vBook.yzw;
          float lum = dot(leather, vec3(0.3, 0.5, 0.2));
          if (vFace < 0.5) {
            float cell = vBook.x;
            float col = mod(cell, 16.0), row = floor(cell / 16.0 + 0.001);
            vec2 auv = vec2((col + clamp(vBUv.x, 0.03, 0.97)) / 16.0, (3.0 - row + clamp(vBUv.y, 0.004, 0.996)) / 4.0);
            vec3 a = texture2D(uAtlas, auv).rgb;
            goldM = texture2D(uGold, auv).r;
            diffuseColor.rgb = a * (1.0 + goldM * 0.6);
            bRough = lum > 0.5 ? 0.75 : 0.5;
          } else if (vFace < 1.5) {
            float g = bn21(vBUv * vec2(vDim.z, vDim.y) * 260.0) * 0.5 + bn21(vBUv * vec2(vDim.z, vDim.y) * 40.0) * 0.5;
            float edge = smoothstep(0.004, 0.0, vBUv.y * vDim.y) + smoothstep(vDim.y - 0.004, vDim.y, vBUv.y * vDim.y);
            diffuseColor.rgb = leather * (0.8 + 0.3 * g) * mix(1.0, 0.35, smoothstep(0.08, 0.9, vBUv.x)) * (1.0 + edge * 0.5);
          } else {
            float bx = 0.0035 / vDim.x, bz = 0.006 / vDim.z;
            float cover = max(step(vBUv.x, bx) + step(1.0 - bx, vBUv.x), step(vBUv.y, bz));
            float lines = 0.86 + 0.14 * sin(vBUv.x * vDim.x * 3000.0 + bn21(vBUv * 30.0) * 3.0);
            vec3 page = vec3(0.5, 0.42, 0.29) * lines * (0.8 + 0.2 * bn21(vBUv * vec2(vDim.x, vDim.z) * 90.0));
            page = mix(page, vec3(0.3, 0.27, 0.23), 0.35); // dust
            diffuseColor.rgb = mix(page * mix(1.0, 0.5, vBUv.y), leather, cover);
          }
          // shelf occlusion: darker just under the board above, and deep inside the gaps
          float rowF = fract((vLW.y - 0.12) / ${ROWH.toFixed(5)});
          diffuseColor.rgb *= mix(1.0, 0.45, smoothstep(0.62, 0.98, rowF));
        }`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor = goldM * 0.85; roughnessFactor = mix(bRough, 0.26, goldM);`);
  }, 'books');
  const mesh = new THREE.InstancedMesh(geo, mat, n);
  for (let i = 0; i < n; i++) mesh.setMatrixAt(i, layout.mats[i]);
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.name = 'books';
  return mesh;
}

/* ------------------------------------------------------------------ */
/* the flock: books flying up the shaft, covers beating like wings     */
/* ------------------------------------------------------------------ */
export function buildFlock({ center, count = 120, seed = 77, lampsLocal, lampColor, skyColor, pitch, fog }) {
  // per-vertex parametrisation: aP = (part, side, s, z), aL = layer
  const P = [], L = [], idx = [];
  const vtx = (part, side, s, z, layer) => { P.push(part, side, s, z); L.push(layer); return L.length - 1; };
  const quadStrip = (part, side, layer, ns, s0, s1, z0, z1) => {
    const a = [], b = [];
    for (let i = 0; i <= ns; i++) { const s = s0 + (s1 - s0) * i / ns; a.push(vtx(part, side, s, z0, layer)); b.push(vtx(part, side, s, z1, layer)); }
    for (let i = 0; i < ns; i++) idx.push(a[i], b[i], a[i + 1], a[i + 1], b[i], b[i + 1]);
  };
  for (const side of [-1, 1]) {
    quadStrip(0, side, 0, 1, 0, 1, -0.5, 0.5);               // cover
    for (let k = 0; k < 3; k++) quadStrip(1, side, k, 3, 0, 0.94, -0.47, 0.47); // pages
  }
  quadStrip(2, 1, 0, 1, -1, 1, -0.5, 0.5);                   // spine
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(L.length * 3), 3));
  geo.setAttribute('aP', new THREE.Float32BufferAttribute(P, 4));
  geo.setAttribute('aL', new THREE.Float32BufferAttribute(L, 1));
  geo.setIndex(idx);
  const rnd = mulberry32(seed);
  const I1 = new Float32Array(count * 4), I2 = new Float32Array(count * 4), I3 = new Float32Array(count * 4);
  const leathers = [[0.36, 0.06, 0.05], [0.05, 0.17, 0.1], [0.06, 0.08, 0.17], [0.45, 0.28, 0.13], [0.3, 0.05, 0.04], [0.72, 0.62, 0.44], [0.08, 0.2, 0.13], [0.5, 0.36, 0.1]];
  for (let i = 0; i < count; i++) {
    const stream = i >= count * 0.62 ? 1 : 0;
    const g = () => (rnd() + rnd() + rnd() - 1.5) / 1.5;
    if (!stream) { I1.set([g() * 2.2, 0.36, 1.0 + rnd() * 1.6, g() * 2.8], i * 4); }
    else { I1.set([rnd() * Math.PI * 2, 0.24 + rnd() * 0.12, 1.4 + rnd() * 1.1, rnd() * 96], i * 4); }
    const c = leathers[Math.floor(rnd() * leathers.length)];
    I2.set([c[0], c[1], c[2], 0.8 + rnd() * 0.45], i * 4);
    I3.set([2.0 + rnd() * 1.5, rnd() * Math.PI * 2, stream, rnd()], i * 4);
  }
  geo.setAttribute('aI1', new THREE.InstancedBufferAttribute(I1, 4));
  geo.setAttribute('aI2', new THREE.InstancedBufferAttribute(I2, 4));
  geo.setAttribute('aI3', new THREE.InstancedBufferAttribute(I3, 4));
  geo.instanceCount = count;
  const U = {
    uTime: { value: 0 }, uC: { value: center.clone() },
    uLamp: { value: lampsLocal.map((v) => v.clone()) }, uLampC: { value: lampColor.clone() }, uSky: { value: skyColor }, uPitch: { value: pitch },
    uFogC: { value: fog.color }, uFogD: { value: fog.density },
  };
  const mat = clipShader({
    uniforms: U,
    vertexShader: /* glsl */`
      attribute vec4 aP; attribute float aL;
      attribute vec4 aI1, aI2, aI3;
      uniform float uTime; uniform vec3 uC;
      varying vec3 vN, vW, vCol; varying vec2 vUv; varying float vPart, vFog, vSide;
      vec3 flockPos(float t) {
        if (aI3.z < 0.5) {
          float A = 0.36 * t + aI1.x + 0.22 * sin(0.47 * t + aI3.w * 6.28);
          float yc = 2.9 + 2.3 * sin(0.061 * t) + 0.8 * sin(0.17 * t + 1.0);
          float r = aI1.z + 0.25 * sin(0.33 * t + aI3.w * 9.0);
          return uC + vec3(sin(A) * r, yc + aI1.w + 0.45 * sin(0.9 * t + aI3.w * 17.0), cos(A) * r);
        } else {
          float A = aI1.y * t + aI1.x;
          float y = mod(aI1.w + 0.55 * t, 96.0) - 44.0;
          float r = aI1.z + 0.3 * sin(0.4 * t + aI3.w * 11.0);
          return uC + vec3(sin(A) * r, y, cos(A) * r);
        }
      }
      void main(){
        float t = uTime;
        vec3 p0 = flockPos(t), p1 = flockPos(t + 0.06);
        vec3 fwd = normalize(p1 - p0);
        vec3 toC = normalize(vec3(uC.x - p0.x, 0.0, uC.z - p0.z));
        vec3 up0 = vec3(0.0, 1.0, 0.0);
        vec3 right = normalize(cross(fwd, up0));
        vec3 up = normalize(cross(right, fwd));
        // bank into the turn
        float bank = 0.38;
        up = normalize(up + toC * bank);
        right = normalize(cross(fwd, up));
        float size = aI2.w;
        float w = 0.16 * size, h = 0.24 * size, sh = 0.018 * size;
        float ph = 6.2832 * aI3.x * t + aI3.y;
        float glide = smoothstep(-0.35, 0.6, sin(0.37 * t + aI3.w * 20.0));
        float amp = 0.18 + 0.62 * glide;
        float thc = 0.05 + amp * sin(ph);
        float part = aP.x, side = aP.y, s = aP.z, z = aP.w;
        vec3 lp; vec3 ln;
        if (part < 0.5) {
          lp = vec3(side * (sh + s * w * cos(thc)), s * w * sin(thc), z * h);
          ln = vec3(-side * sin(thc), cos(thc), 0.0);
        } else if (part < 1.5) {
          float k = (aL + 1.0) / 4.0;
          float lag = 0.5 + aL * 0.45;
          float thp = mix(0.05 + amp * sin(ph - lag), -1.35, 0.25 + k * 0.5) + 0.12 * sin(ph * 1.7 + aL * 2.0 + side);
          float bend = -0.5 - 0.35 * sin(ph - lag - 0.6);
          float a = thp + bend * s;
          // integrate the curled page approximately
          float sa = s * w * 0.98;
          lp = vec3(side * (sh * 0.5 + sa * cos(thp + bend * s * 0.5)), sa * sin(thp + bend * s * 0.5) - 0.004, z * h);
          ln = vec3(-side * sin(a), cos(a), 0.0);
        } else {
          lp = vec3(s * sh, 0.006 * (1.0 - s * s), z * h);
          ln = vec3(0.0, 1.0, 0.0);
        }
        vec3 wp = p0 + right * lp.x + up * lp.y + fwd * lp.z + up * 0.03 * sin(ph + 1.8) * amp;
        vN = right * ln.x + up * ln.y + fwd * ln.z;
        vW = wp;
        vCol = aI2.rgb;
        vUv = vec2(s, z + 0.5);
        vPart = part; vSide = side;
        // fade where the endless stream wraps
        vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
        // @clip
        vFog = -mvPosition.z;
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uLamp[${lampsLocal.length}]; uniform vec3 uLampC, uSky; uniform float uPitch;
      uniform vec3 uFogC; uniform float uFogD;
      varying vec3 vN, vW, vCol; varying vec2 vUv; varying float vPart, vFog, vSide;
      ${FOG_TINT}
      float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      void main(){
        vec3 V = normalize(cameraPosition - vW);
        vec3 N = normalize(vN);
        float front = dot(N, V) >= 0.0 ? 1.0 : -1.0;
        N *= front;
        // outside of covers (normal side) is leather; inside and pages are paper
        bool outer = vPart > 1.5 || (vPart < 0.5 && front > 0.0);
        vec3 alb; float gold = 0.0;
        if (outer) {
          alb = vCol;
          float fx = abs(vUv.x - 0.5), fz = abs(vUv.y - 0.5);
          if (vPart < 0.5) {
            float frame = step(abs(vUv.x - 0.86), 0.012) + step(abs(vUv.x - 0.14), 0.012) * step(fz, 0.4) + step(abs(fz - 0.4), 0.008) * step(abs(vUv.x - 0.5), 0.36);
            gold = clamp(frame, 0.0, 1.0) * (vCol.r > 0.6 ? 0.0 : 1.0);
          }
          alb = mix(alb, vec3(0.78, 0.52, 0.2), gold);
        } else if (vPart < 0.5) {
          // inside of a cover: leather turn-ins framing a marbled endpaper
          float turn = step(0.88, vUv.x) + step(abs(vUv.y - 0.5), 0.0) + step(0.44, abs(vUv.y - 0.5));
          vec2 q = vUv * vec2(5.0, 7.0);
          float m = sin(q.x * 3.0 + sin(q.y * 2.3 + sin(q.x * 1.7) * 2.0) * 2.5);
          vec3 c2 = fract(vCol.gbr * 7.3 + 0.2) * vec3(0.25, 0.2, 0.3) + 0.04;
          vec3 marb = mix(vCol * 0.9 + 0.02, c2, smoothstep(-0.5, 0.5, m));
          marb = mix(marb, vec3(0.5, 0.42, 0.28), 0.35 + 0.4 * smoothstep(0.8, 0.97, abs(m)));
          alb = mix(marb, vCol * 0.8, clamp(turn, 0.0, 1.0));
        } else {
          float line = step(0.5, fract(vUv.y * 46.0)) * step(0.1, vUv.x) * step(vUv.x, 0.88) * step(0.08, vUv.y) * step(vUv.y, 0.92) * step(0.25, h21(floor(vec2(vUv.x * 14.0, vUv.y * 46.0))));
          alb = vec3(0.58, 0.5, 0.35) * (1.0 - 0.4 * line);
        }
        // light: the two globes of the gallery the book is passing, pale light from above, glow from the shelves
        float lvl = floor((vW.y + 0.25) / uPitch);
        vec3 col = alb * (vec3(0.16, 0.105, 0.06) + uSky * 0.3183 * (max(N.y, 0.0) + (outer ? 0.0 : 0.5 * max(-N.y, 0.0))));
        for (int k = 0; k < ${lampsLocal.length}; k++) {
          for (int j = -1; j < 2; j++) {
            vec3 lp = uLamp[k] + vec3(0.0, (lvl + float(j)) * uPitch, 0.0);
            vec3 d = lp - vW; float d2 = dot(d, d); vec3 L = d * inversesqrt(d2);
            float upw = mix(1.0, 0.3, smoothstep(-0.15, 0.7, -L.y));
            float ndl = dot(N, L);
            float diff = max(ndl, 0.0) + (outer ? 0.0 : max(-ndl, 0.0) * 0.45);
            vec3 Hh = normalize(L + V);
            float spec = pow(max(dot(N, Hh), 0.0), gold > 0.5 ? 60.0 : 18.0) * (gold > 0.5 ? 3.0 : (outer ? 0.25 : 0.05));
            col += uLampC * upw / max(d2, 2.0) * (alb * diff * 0.3183 + spec * 0.25 * mix(vec3(1.0), vec3(1.0, 0.75, 0.4), gold));
          }
        }
        float ff = 1.0 - exp(-uFogD * uFogD * vFog * vFog);
        col = mix(col, uFogC * libFogTint(vW.y - cameraPosition.y), ff);
        gl_FragColor = vec4(col, 1.0);
      }`,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.name = 'flock';
  // CPU mirror of the flock centre, for the positional sound
  const centreAt = (t, out) => {
    const A = 0.36 * t, yc = 2.9 + 2.3 * Math.sin(0.061 * t) + 0.8 * Math.sin(0.17 * t + 1.0);
    return out.set(center.x + Math.sin(A) * 1.7, yc, center.z + Math.cos(A) * 1.7);
  };
  return { mesh, uniforms: U, centreAt };
}

/* ------------------------------------------------------------------ */
/* dust motes hanging in the lamplight                                 */
/* ------------------------------------------------------------------ */
export function buildDust({ count = 3000, box, lamps, lampColor, skyColor, shaft, pitch, fog, seed = 9 }) {
  const rnd = mulberry32(seed);
  const pos = new Float32Array(count * 3), rr = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = box.min.x + rnd() * (box.max.x - box.min.x);
    pos[i * 3 + 1] = box.min.y + rnd() * (box.max.y - box.min.y);
    pos[i * 3 + 2] = box.min.z + rnd() * (box.max.z - box.min.z);
    rr[i] = rnd();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aR', new THREE.BufferAttribute(rr, 1));
  const U = {
    uTime: { value: 0 }, uPR: { value: 1 }, uLamp: { value: lamps.map((v) => v.clone()) }, uLampC: { value: lampColor.clone() }, uSky: { value: skyColor }, uShaft: { value: shaft },
    uPitch: { value: pitch }, uY0: { value: box.min.y }, uYH: { value: box.max.y - box.min.y },
    uFogC: { value: fog.color }, uFogD: { value: fog.density },
  };
  const mat = clipShader({
    uniforms: U,
    vertexShader: /* glsl */`
      attribute float aR;
      uniform float uTime, uPR, uY0, uYH, uPitch;
      uniform vec3 uLamp[${lamps.length}]; uniform vec3 uLampC, uSky, uShaft;
      varying vec3 vC; varying float vA;
      void main(){
        vec3 p = position;
        float t = uTime * (0.6 + aR * 0.8);
        p.x += sin(t * 0.13 + aR * 40.0) * 0.35 + sin(t * 0.31 + aR * 13.0) * 0.12;
        p.z += cos(t * 0.11 + aR * 27.0) * 0.35 + cos(t * 0.27 + aR * 7.0) * 0.12;
        p.y = uY0 + mod(p.y - uY0 + sin(t * 0.2 + aR * 9.0) * 0.3 - uTime * 0.012, uYH);
        float lvl = floor((p.y + 0.25) / uPitch);
        vec3 lit = uSky * smoothstep(uShaft.y, uShaft.y - 0.5, distance(p.xz, uShaft.xz));
        vec3 V = normalize(p - cameraPosition);
        for (int i = 0; i < ${lamps.length}; i++) {
          vec3 lp = uLamp[i] + vec3(0.0, lvl * uPitch, 0.0);
          vec3 d = lp - p; float d2 = dot(d, d);
          float fwd = pow(max(dot(normalize(d), V), 0.0), 6.0);
          lit += uLampC / max(d2, 0.2) * (0.25 + 2.5 * fwd);
        }
        vec4 mvPosition = viewMatrix * vec4(p, 1.0);
        // @clip
        float dist = -mvPosition.z;
        float tw = 0.6 + 0.4 * sin(uTime * (1.0 + aR * 2.0) + aR * 60.0);
        vC = lit * 0.034 * tw;
        vA = smoothstep(0.25, 0.9, dist) * (1.0 - smoothstep(9.0, 16.0, dist));
        gl_PointSize = clamp((0.9 + aR * 1.4) * uPR * 7.0 / dist, 1.0, 5.0 * uPR);
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vC; varying float vA;
      void main(){
        vec2 q = gl_PointCoord - 0.5;
        float a = smoothstep(0.5, 0.0, length(q)) * vA;
        if (a < 0.01) discard;
        gl_FragColor = vec4(vC * a, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false;
  pts.name = 'dust';
  return { points: pts, uniforms: U };
}

/* ------------------------------------------------------------------ */
/* haze halos around every lamp, up and down the shaft                 */
/* ------------------------------------------------------------------ */
export function buildHalos(positions, { size = 1.6, color, fog }) {
  const n = positions.length;
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const off = new Float32Array(n * 4);
  positions.forEach((p, i) => off.set([p.x, p.y, p.z, p.w ?? 1], i * 4));
  geo.setAttribute('aO', new THREE.InstancedBufferAttribute(off, 4));
  geo.instanceCount = n;
  const mat = clipShader({
    uniforms: { uSize: { value: size }, uCol: { value: color.clone() }, uFogC: { value: fog.color }, uFogD: { value: fog.density } },
    vertexShader: /* glsl */`
      attribute vec4 aO;
      uniform float uSize;
      varying vec2 vQ; varying float vF, vK;
      void main(){
        vQ = position.xy;
        vec4 c = viewMatrix * vec4(aO.xyz, 1.0);
        float s = uSize * aO.w;
        vec4 mvPosition = c + vec4(position.xy * s, 0.0, 0.0);
        // @clip
        vF = -c.z;
        vK = aO.w;
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uCol; uniform vec3 uFogC; uniform float uFogD;
      varying vec2 vQ; varying float vF, vK;
      void main(){
        float r = length(vQ);
        float a = exp(-r * r * 5.0) * 0.8 + exp(-r * r * 40.0) * 0.6;
        a *= smoothstep(1.0, 0.7, r);
        float ff = exp(-uFogD * uFogD * vF * vF * 0.6);
        float near = smoothstep(1.5, 9.0, vF);
        gl_FragColor = vec4(uCol * a * ff * near, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  mesh.name = 'halos';
  return mesh;
}
