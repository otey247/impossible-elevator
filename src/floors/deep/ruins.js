import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Simplex, mulberry32 } from '../../core/noise.js';
import { patchUnderwater } from './env.js';
import { TILE_GLSL, WORLD_NORMAL } from './seabed.js';
import { TEMPLE, HEAD, terrainHeight } from './layout.js';

const TAU = Math.PI * 2;
const ni = (g) => (g.index ? g.toNonIndexed() : g);

/**
 * Drowned limestone: worn and bored through, stained by what runs down it, and taken over by the
 * reef from the ground up and wherever a ledge catches the light. `growth` moves that balance.
 */
export function stoneMaterial(tex, { tone = [0.60, 0.545, 0.44], growth = 0, relief = 0.9, scale = 1, vertexColors = true, mask = false } = {}) {
  return patchUnderwater(new THREE.MeshStandardMaterial({ color: new THREE.Color(...tone), vertexColors, roughness: 0.93, metalness: 0 }), {
    vertexPars: mask ? 'attribute vec4 aM; varying float vOpen;' : '', vertexEnd: mask ? 'vOpen = aM.x;' : '',
    fragPars: `${TILE_GLSL}${mask ? 'varying float vOpen;' : ''}`,
    uniforms: { uReef: { value: tex.reef }, uReefN: { value: tex.reefN }, uStone: { value: tex.stone } },
    fragColor: /* glsl */`
      {
        vec3 p = vDeepWP, n = normalize(vDeepWN), bend; float s;
        stoneTile(p * ${scale.toFixed(2)}, n, bend, s);${mask ? ' s = mix(0.72, s, 0.55);' : ''}
        float wide = texture2D(uLight, (p.xz + p.yy * vec2(0.31, 0.77)) * 0.043).b, fine = texture2D(uLight, (p.xy + p.zz * vec2(0.83, 0.37)) * 0.16).b;
        float run = texture2D(uLight, vec2(p.x * 0.8 + p.z * 0.6, p.y * 0.12) * 0.16 + 0.4).b; // stains run down
        vec3 c = diffuseColor.rgb * (0.35 + 1.05 * s);
        c *= mix(vec3(1.0), vec3(0.50, 0.47, 0.40), smoothstep(0.42, 0.68, run) * (1.0 - smoothstep(0.5, 0.9, n.y)));
        c = mix(c, vec3(0.40, 0.17, 0.21) * (0.5 + 0.9 * s), smoothstep(0.54, 0.66, wide) * 0.6 * (1.0 - smoothstep(0.4, 0.8, n.y))); // coralline pink
        // turf on ledges, then the reef itself
        float ledge = smoothstep(0.25, 0.8, n.y), low = exp(-max(p.y - 0.4, 0.0) * 0.55);
        c = mix(c, vec3(0.13, 0.155, 0.045) * (0.5 + s), ledge * smoothstep(0.35, 0.55, fine) * 0.8);
        float open = 0.55 + 0.6 * s, k = smoothstep(0.56, 0.74, fine * 0.62 + wide * 0.38 + ledge * 0.10 + low * 0.16 + ${growth.toFixed(3)});
        if (k > 0.0) {
          vec3 rc, rb; float ro;
          reefTile(p * 1.15 + 3.0, n, rc, rb, ro);
          k = smoothstep(0.30, 0.55, k * (0.5 + 0.7 * ro));
          c = mix(c, rc, k); bend = mix(bend, rb * 0.9, k); open = mix(open, ro, k);
        }
        diffuseColor.rgb = c;
        deepNW = normalize(n + bend * mix(${relief.toFixed(2)}, 0.9, k));
        ${mask ? 'open *= vOpen; diffuseColor.rgb *= 0.45 + 0.55 * vOpen;' : ''}
        #ifdef USE_COLOR
          open *= vColor.r;
        #endif
        deepAO = open;
      }`,
    fragNormal: WORLD_NORMAL,
  });
}

/* ---------------- worn geometry ---------------- */
const shade = (g, fn = () => 1) => {
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  const p = g.attributes.position, a = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) a.fill(fn(p.getX(i), p.getY(i), p.getZ(i)), i * 3, i * 3 + 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
};

/** Knock the edges off: push vertices in where noise says stone has gone. */
function erode(g, seed, amt = 0.04, freq = 2.5) {
  const S = new Simplex(seed);
  g = mergeVertices(g, 1e-4);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), len = Math.hypot(x, y, z) || 1;
    const n = S.noise3(x * freq, y * freq, z * freq) * 0.7 + S.noise3(x * freq * 3, y * freq * 3, z * freq * 3) * 0.3;
    const d = Math.min(0, n) * amt * 2 + n * amt * 0.4;
    p.setXYZ(i, x + x / len * d, y + y / len * d, z + z / len * d);
  }
  g.computeVertexNormals();
  return g;
}

let grain = 0.45; // how finely stone is cut up, set by the quality in buildRuins

/** A block of w x h x d with chipped corners: subdivided so that it wears unevenly. */
function block(w, h, d, seed, amt = 0.06) {
  const S = new Simplex(seed), seg = (l) => Math.max(1, Math.min(9, Math.round(l / grain)));
  let g = new THREE.BoxGeometry(w, h, d, seg(w), seg(h), seg(d));
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  g = mergeVertices(g, 1e-4);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const ex = Math.abs(x) > w / 2 - 1e-3, ey = Math.abs(y) > h / 2 - 1e-3, ez = Math.abs(z) > d / 2 - 1e-3, edges = ex + ey + ez;
    const n = S.noise3(x * 1.3, y * 1.3, z * 1.3), m = S.noise3(x * 4 + 9, y * 4, z * 4);
    const bite = edges > 1 ? amt * (0.35 + Math.max(0, n + m * 0.4) * (edges > 2 ? 4.2 : 2.6)) : amt * 0.35 * m;
    if (ex) x -= Math.sign(x) * bite; if (ey) y -= Math.sign(y) * bite; if (ez) z -= Math.sign(z) * bite;
    p.setXYZ(i, x, y, z);
  }
  g = ni(g); g.computeVertexNormals(); // hard faces: this is cut stone
  return shade(g);
}

/** Fluted drum of radius 1 and height 1 (base at y = 0). broken: snapped off at a slant. */
function drumGeometry(seed, { broken = 0, flutes = 20 } = {}) {
  const fine = grain < 0.6, step = fine ? 4 : 2, rows = fine ? 2 : 1;
  const S = new Simplex(seed), RS = flutes * step, HS = broken ? 5 : rows, pos = [], col = [], idx = [];
  for (let j = 0; j <= HS; j++) for (let i = 0; i <= RS; i++) {
    const a = (i % RS) / RS * TAU, cut = fine ? [0, 0.72, 1, 0.72][i % 4] : i % 2, ca = Math.cos(a), sa = Math.sin(a);
    let y = j / HS, r = 1 - 0.062 * cut;
    if (!broken || j < HS) r *= 1 - 0.028 * Math.max(0, 1 - Math.min(y, 1 - y) * 14) * (0.6 + 0.6 * S.noise2(ca * 3, sa * 3 + j)); // worn joints
    const chip = S.noise3(ca * 1.7, y * 1.4 + seed, sa * 1.7);
    if (chip > 0.42) r -= (chip - 0.42) * 0.42;
    if (broken) { const t = y * y; y += t * (broken * ca * 0.5 + S.noise2(ca, sa) * 0.4 + S.noise2(ca * 3, sa * 3) * 0.13); r *= 1 - t * 0.05; }
    pos.push(ca * r, y, sa * r); col.push(1 - 0.42 * cut);
  }
  for (let j = 0; j < HS; j++) for (let i = 0; i < RS; i++) { const a = j * (RS + 1) + i, b = a + RS + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const side = new THREE.BufferGeometry();
  side.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  side.setAttribute('color', new THREE.Float32BufferAttribute(col.flatMap((v) => [v, v, v]), 3));
  side.setIndex(idx); side.computeVertexNormals();
  // caps with their own vertices keep the rim crisp; a broken top is a rough mound
  const cap = (top) => {
    const start = top ? HS * (RS + 1) : 0, cp = [], ci = [], rings = top && broken ? [0.75, 0.4] : [0.5];
    const at = (i) => { const k = (start + (i % RS)) * 3; return [pos[k], pos[k + 1], pos[k + 2]]; };
    let cy = 0; for (let i = 0; i < RS; i++) cy += at(i)[1] / RS;
    const all = [1, ...rings, 0];
    all.forEach((f) => { for (let i = 0; i < RS; i += 2) { const [x, y, z] = at(i); cp.push(x * f, broken && top ? cy + (y - cy) * f + S.noise2(x * f * 2.4 + 5, z * f * 2.4) * 0.16 * (1 - f * f) : y, z * f); } });
    const n = RS / 2;
    for (let r = 0; r < all.length - 1; r++) for (let i = 0; i < n; i++) { const a = r * n + i, b = r * n + (i + 1) % n; if (top) ci.push(a, a + n, b, b, a + n, b + n); else ci.push(a, b, a + n, b, b + n, a + n); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3)); g.setIndex(ci);
    const f = ni(g); f.computeVertexNormals();
    f.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(f.attributes.position.count * 3).fill(0.85), 3));
    return f;
  };
  return mergeGeometries([ni(side), cap(true), cap(false)]);
}

function capitalGeometry() { // Doric, for a neck of radius 1; 1.25 high
  const prof = [[0, 0], [1, 0], [1, 0.1], [1.05, 0.13], [1.0, 0.16], [1.08, 0.24], [1.3, 0.45], [1.47, 0.62], [1.5, 0.72], [1.42, 0.8], [0, 0.8]].map(([r, y]) => new THREE.Vector2(r, y));
  const ech = shade(ni(new THREE.LatheGeometry(prof, 40)), (x, y) => (y < 0.2 ? 0.55 : 0.75 + y * 0.2));
  const ab = block(3.12, 0.45, 3.12, 5, 0.07); ab.translate(0, 1.02, 0);
  const g = mergeGeometries([ech, ab]);
  return erode(g, 9, 0.05, 1.7);
}

const M = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(sx, sy, sz));

function inst(world, geo, mat, list, cast = true, tint = null) {
  if (!list.length) return null;
  const im = new THREE.InstancedMesh(geo, mat, list.length);
  list.forEach((m, i) => { im.setMatrixAt(i, m); if (tint) im.setColorAt(i, tint()); });
  im.castShadow = cast; im.receiveShadow = true;
  im.computeBoundingSphere();
  world.add(im);
  return im;
}

/* ---------------- the temple ---------------- */
export function buildRuins(world, { tex, geo, quality }) {
  grain = quality === 'high' ? 0.45 : 0.95;
  const rnd = mulberry32(2024), T = TEMPLE, stone = stoneMaterial(tex);
  const R0 = 1.18, R1 = 0.93, DRUMS = 8, DH = 1.36, topY = T.top; // columns 11 m tall under a 1.2 m capital
  const loose = []; // one-off blocks, merged at the end
  const add = (g, m) => { g.applyMatrix4(m); loose.push(g); };

  /* ---- steps: courses of blocks, some shifted, some gone ---- */
  const slabs = [block(1, 1, 1, 3, 0.05), block(1, 1, 1, 8, 0.05)], beds = [[], []];
  const lay = (x, y, z, sx, sz, wild) => beds[rnd() < 0.5 ? 0 : 1].push(M(x + (rnd() - 0.5) * 0.05 * wild, y - rnd() * 0.05 * wild, z + (rnd() - 0.5) * 0.08 * wild, (rnd() - 0.5) * 0.02 * wild, (rnd() - 0.5) * 0.02 * wild, (rnd() - 0.5) * 0.02 * wild, sx - 0.02, T.stepH, sz - 0.02));
  for (let s = 0; s < T.steps; s++) {
    const w = T.w - s * T.stepD * 2, d = T.d - s * T.stepD * 2, y = (s + 0.5) * T.stepH, last = s === T.steps - 1, nx = Math.round(w / 2.6), nz = Math.round(d / 2.6);
    for (let i = 0; i < nx; i++) for (const e of [1, -1]) if (rnd() > 0.05) lay(T.x - w / 2 + w / nx * (i + 0.5), y, T.z + e * (d / 2 - T.stepD * 0.75), w / nx, T.stepD * 1.5, rnd() < 0.2 ? 3 : 1);
    for (let i = 0; i < nz; i++) for (const e of [1, -1]) if (rnd() > 0.05) lay(T.x + e * (w / 2 - T.stepD * 0.75), y, T.z - d / 2 + d / nz * (i + 0.5), T.stepD * 1.5, d / nz, 1);
    if (last) for (let i = 0; i < 9; i++) for (let j = 0; j < 4; j++) if (rnd() > 0.08) lay(T.x - w / 2 + 1.5 + (w - 3) / 9 * (i + 0.5), y - 0.04, T.z - d / 2 + 1.5 + (d - 3) / 4 * (j + 0.5), (w - 3) / 9, (d - 3) / 4, rnd() < 0.2 ? 3 : 1);
  }
  slabs.forEach((g, i) => inst(world, g, stone, beds[i], false));
  const core = new THREE.Mesh(shade(ni(new THREE.BoxGeometry(T.w - 3.4, T.top - 0.12, T.d - 3.4)), () => 0.5), stone);
  core.position.set(T.x, (T.top - 0.12) / 2 - 0.02, T.z); core.receiveShadow = true;
  world.add(core);

  /* ---- columns ---- */
  const lists = { a: [], b: [], x: [], y: [], cap: [] }, perches = [];
  const column = (x, z, n, { capital = false, base = topY, lean = 0, dir = 0, k = 1 } = {}) => {
    const spin = rnd() * TAU, tilt = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(Math.cos(dir) * lean, 0, Math.sin(dir) * lean)).setPosition(x, base, z);
    const place = (y, r, h, ry, slip) => tilt.clone().multiply(M((rnd() - 0.5) * slip, y, (rnd() - 0.5) * slip, 0, ry, 0, r, h, r));
    for (let i = 0; i < n; i++) lists[rnd() < 0.5 ? 'a' : 'b'].push(place(i * DH * k, k * (R0 + (R1 - R0) * i / DRUMS), DH * k, spin + (rnd() - 0.5) * 0.12, 0.05));
    let y = n * DH * k;
    const r = k * (R0 + (R1 - R0) * n / DRUMS);
    if (capital) { lists.cap.push(place(y, r, k, (rnd() - 0.5) * 0.05, 0.03)); y += 1.25 * k; } else { lists[rnd() < 0.5 ? 'x' : 'y'].push(place(y, r, DH * k * 1.1, spin, 0.05)); y += DH; }
    world.addCircle(x, z, R0 * k + 0.05, { yMax: base + y });
    if (n < 8 && base === topY) perches.push([x, z, base + y - 0.45]);
    return base + y;
  };
  const xs = [-12.25, -7.35, -2.45, 2.45, 7.35, 12.25].map((x) => x + T.x), zf = T.front - T.stepD * 2 - 1.55, zb = T.back + T.stepD * 2 + 1.55;
  const full = { capital: true };
  [[3], [8, full], [8, full], [8, full], [4], [8, full]].forEach(([n, o], i) => column(xs[i], zf, n, o));
  [[8, full], [5], [8, full], [2], [8, full], [8, full]].forEach(([n, o], i) => column(xs[i], zb, n, o));
  for (const [x, n, m] of [[xs[0], 1, 6], [xs[5], 5, 2]]) { column(x, zf - 4.7, n); column(x, zf - 9.2, m); }
  // a processional way ran on down what is now the cliff
  for (const [x, z, n, lean, dir, o] of [[-6.5, -50, 8, 0.05, 2, full], [7.5, -51, 4, 0.10, 0.6], [-7.5, -58, 6, 0.13, 3.0], [9.0, -60, 8, 0.10, 0.4, full], [-6.0, -67, 7, 0.2, 2.6]]) column(x, z, n, { base: terrainHeight(x, z) - 1.2, lean, dir, ...o });

  /* ---- entablature: architrave, frieze, cornice over the standing columns ---- */
  const ay = topY + DRUMS * DH + 1.25, W = 4.9;
  const span = (x0, x1, z, seed) => add(block(x1 - x0 - 0.06, 1.15, 2.0, seed), M((x0 + x1) / 2, ay + 0.575, z, 0, (rnd() - 0.5) * 0.02, (rnd() - 0.5) * 0.012));
  span(xs[1] - 1.5, xs[2], zf, 21); span(xs[2], xs[3] + 1.25, zf, 22); span(xs[4] - 0.4, xs[5] + 1.4, zb, 23); span(xs[4] - W + 1.6, xs[4] - 0.4, zb, 24);
  // frieze: triglyphs stand proud of recessed metopes
  const fy = ay + 1.15, f0 = xs[1] - 1.5, f1 = xs[2] + 1.9;
  add(block(f1 - f0, 1.2, 1.7, 31), M((f0 + f1) / 2, fy + 0.6, zf - 0.05, 0, 0.004, 0));
  for (let x = f0 + 0.45; x < f1; x += 1.225) for (const dx of [-0.24, 0, 0.24]) add(block(0.17, 1.16, 0.22, 40 + Math.round(x * 3 + dx * 9), 0.02), M(x + dx, fy + 0.6, zf + 0.86));
  add(block(f1 - f0 - 0.6, 0.42, 2.5, 33, 0.09), M((f0 + f1) / 2 - 0.3, fy + 1.42, zf, 0, 0.012, 0.006));
  { // one corner of the gable still stands on it
    const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.lineTo(5.4, 0); sh.lineTo(5.1, 0.7); sh.lineTo(4.3, 1.02); sh.lineTo(3.9, 1.42); sh.lineTo(0, 0.1);
    const g = shade(erode(ni(new THREE.ExtrudeGeometry(sh, { depth: 0.9, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.08, bevelSegments: 1 })), 12, 0.05, 1.4));
    add(ni(g), M(f0 + 0.2, fy + 1.64, zf - 0.6));
  }
  /* ---- what fell ---- */
  const lie = (w, h, d, seed, x, z, up, rx, ry, rz) => { add(block(w, h, d, seed, 0.09), M(x, Math.max(0, terrainHeight(x, z)) + up, z, rx, ry, rz)); world.addCircle(x, z, Math.min(w, 2.6) * 0.45, { yMax: terrainHeight(x, z) + up + h * 0.5 }); };
  add(block(5.6, 1.15, 1.9, 51, 0.09), M(xs[4] + 2.25, topY + 3.35, zf + 0.25, 0.05, 0.10, 0.86)); // leans on the broken column
  lie(4.4, 1.15, 1.9, 52, -7.6, T.front + 1.0, 0.62, 0.16, 0.42, 0.10);
  lie(2.4, 1.2, 1.7, 53, 4.9, T.front + 1.7, 0.42, 0.3, -0.5, 0.12);
  lie(1.7, 1.0, 1.4, 54, -11.8, T.front + 3.4, 0.25, 0.4, 0.9, 0.3);
  const stones = mergeGeometries(loose.map((g) => { for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k); return ni(g); }));
  const pile = new THREE.Mesh(stones, stone); pile.castShadow = pile.receiveShadow = true; world.add(pile);

  // a whole column lies in the sand, its drums rolled apart
  let p = new THREE.Vector3(7.4, 0, -22.2); const along = new THREE.Vector3(0.93, 0, 0.36).normalize();
  for (let i = 0; i < 5; i++) {
    const r = R0 + (R1 - R0) * i / DRUMS, yaw = Math.atan2(along.x, along.z) + (rnd() - 0.5) * 0.35, y = terrainHeight(p.x, p.z) + r * 0.66;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2 + (rnd() - 0.5) * 0.1, yaw, 0, 'YXZ')).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * TAU));
    lists[i % 2 ? 'a' : 'b'].push(new THREE.Matrix4().compose(new THREE.Vector3(p.x, y, p.z), q, new THREE.Vector3(r, DH, r)));
    world.addCircle(p.x + along.x * DH / 2, p.z + along.z * DH / 2, r, { yMax: y + r });
    if (i !== 2) perches.push([p.x + along.x * DH / 2, p.z + along.z * DH / 2, y + r]);
    p = p.clone().addScaledVector(along, DH + 0.12 + rnd() * 0.5); p.z += (rnd() - 0.5) * 0.5;
  }
  const bed = new THREE.Color(), tint = () => { const v = 0.78 + rnd() * 0.42, w = rnd() * 0.12; return bed.setRGB(v * (1 + w), v, v * (1 - w)); }; // no two drums from the same bed
  for (const [k, g] of [['a', drumGeometry(1)], ['b', drumGeometry(2)], ['x', drumGeometry(3, { broken: 0.9 })], ['y', drumGeometry(4, { broken: -0.7 })], ['cap', capitalGeometry()]]) inst(world, g, stone, lists[k], k.length > 1 || k > 'b', tint);
  { // plain cylinders stand in for the fluted drums while the shadow map is drawn
    const im = inst(world, new THREE.CylinderGeometry(0.99, 0.99, 1, 14, 1).translate(0, 0.5, 0), stone, [...lists.a, ...lists.b]), n = im.count;
    im.count = 0; im.onBeforeShadow = () => { im.count = n; }; im.onAfterShadow = () => { im.count = 0; };
  }

  /* ---- carvings: the head of the god, and two metopes from the frieze ---- */
  const carved = stoneMaterial(tex, { tone: [0.80, 0.735, 0.61], growth: -0.05, relief: 0.4, scale: 1.7, vertexColors: false, mask: true });
  const head = new THREE.Mesh(geo.head, carved);
  head.position.set(HEAD.x, terrainHeight(HEAD.x, HEAD.z) + 1.35, HEAD.z); head.rotation.y = 0.7;
  head.castShadow = head.receiveShadow = true;
  world.add(head);
  world.addCircle(HEAD.x, HEAD.z, HEAD.r - 0.5, { yMax: 3.4 });
  inst(world, geo.relief, carved, [M(3.7, terrainHeight(3.7, -18.6) + 0.62, -18.6, -0.42, -0.42, 0.10, 1.25, 1.25, 1.25), M(-6.9, terrainHeight(-6.9, -23.6) + 0.5, -23.6, -0.95, 0.5, -0.22, 1.25, 1.25, 1.25)]);
  world.addCircle(3.7, -18.8, 1.2, { yMax: 1.8 });

  return { stone, head, perches, frontZ: zf, backZ: zb, top: ay };
}
