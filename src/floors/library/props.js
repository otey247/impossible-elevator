import * as THREE from 'three';
import { clipShader } from '../common.js';
import { mulberry32 } from '../../core/noise.js';
import { P, HC, AF, SD, BOARDS, ZC, T30, PW, HW, HZM, STAIR, ARCH, Batch, box, shelfRun, quad } from './build.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const T = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);

function wb(w, h, d, x, y, z) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv, pos = g.attributes.position, nor = g.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i));
    const px = pos.getX(i) + x, py = pos.getY(i) + y, pz = pos.getZ(i) + z;
    const along = w >= h && w >= d ? px : h >= d ? py : pz;
    const across = nx > 0.5 ? (w >= h && w >= d ? py : pz) : ny > 0.5 ? (w >= d ? pz : px) : (w >= h ? py : px);
    uv.setXY(i, across * 0.9, along * 0.35);
  }
  g.translate(x, y, z);
  return g;
}
const cyl = (r0, r1, h, seg, x, y, z) => new THREE.CylinderGeometry(r0, r1, h, seg).translate(x, y, z);
const lathe = (prof, seg) => new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), seg);

/**
 * The wall that holds the elevator: shelving either side of the gate, walnut pilasters forming a
 * niche, a cornice, a clock above the doors and two sconces. World coordinates (gallery 0, level 0).
 * Returns shelf runs for real books and the sconce light positions.
 */
export function buildGateWall(M, B) {
  const R = T(0, 0, ZC);
  const zw = ZC + 7.5; // back wall plane (gate face) = -0.34
  // back wall around the gate
  const wq = (x0, x1, y0, y1) => {
    const pts = [V3(x0, y0, zw), V3(x1, y0, zw), V3(x1, y1, zw), V3(x0, y1, zw)];
    B.add(M.wall, quad(pts, pts.map((p) => [p.x / 2, p.y / 2]), V3(0, 0, -1)));
  };
  const half = 7.5 * T30;
  wq(-half, -1.1, 0, HC); wq(1.1, half, 0, HC); wq(-1.1, 1.1, 2.9, HC);
  const xa = -(AF * T30 - PW), xb = AF * T30 - PW;
  const runs = [];
  for (const [s0, s1] of [[xa, -1.42], [1.42, xb]]) {
    const r = shelfRun(M, B, null, R, s0, s1, { proxy: false });
    runs.push({ m: R.clone(), s0, s1, nb: r.nb, bw: r.bw });
  }
  // pilasters forming the niche
  const zf = ZC + AF; // shelf fronts (-0.68)
  for (const s of [-1, 1]) {
    const x = s * 1.26;
    B.add(M.walnut, wb(0.32, HC, 0.42, x, HC / 2, zw - 0.21));
    B.add(M.walnut, wb(0.38, 0.2, 0.48, x, 0.1, zw - 0.24));
    B.add(M.walnut, wb(0.38, 0.12, 0.48, x, 3.28, zw - 0.24));
    // fluting
    for (const dx of [-0.08, 0, 0.08]) B.add(M.dark, box(0.03, 2.7, 0.01, x + dx, 1.65, zw - 0.425));
    B.add(M.brass, box(0.3, 0.018, 0.012, x, 2.95, zw - 0.426));
    B.add(M.brass, box(0.3, 0.018, 0.012, x, 0.3, zw - 0.426));
  }
  // cornice band across the niche
  B.add(M.walnut, wb(2.2, 0.26, 0.4, 0, 3.47, zw - 0.2));
  B.add(M.walnut, wb(2.24, 0.05, 0.46, 0, 3.335, zw - 0.23));
  B.add(M.walnut, wb(2.2, 0.44, 0.04, 0, 3.12, zw - 0.02));
  // sconces
  const lamps = [];
  for (const s of [-1, 1]) {
    const x = s * 1.26, z0 = zw - 0.42;
    B.add(M.brass, cyl(0.055, 0.055, 0.012, 20, 0, 0, 0).rotateX(Math.PI / 2).translate(x, 2.12, z0 - 0.006));
    const arm = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(V3(x, 2.12, z0 - 0.01), V3(x, 2.12, z0 - 0.2), V3(x, 2.3, z0 - 0.22)), 12, 0.009, 6, false);
    B.add(M.brass, arm);
    B.add(M.brass, cyl(0.02, 0.028, 0.035, 12, x, 2.31, z0 - 0.22));
    B.add(M.shade, lathe([[0.02, 0], [0.05, 0.02], [0.075, 0.08], [0.085, 0.13], [0.08, 0.135]], 20).translate(x, 2.32, z0 - 0.22));
    B.add(M.bulb, new THREE.SphereGeometry(0.03, 10, 8).translate(x, 2.37, z0 - 0.22));
    lamps.push(V3(x, 2.4, z0 - 0.22));
  }
  return { runs, lamps };
}

/** Clock above the gate; returns the hands to animate. */
export function buildClock(M, world) {
  const c = V3(0, 3.18, ZC + 7.5 - 0.47);
  const g = new THREE.Group();
  g.position.copy(c);
  world.add(g);
  const B = new Batch();
  B.add(M.brass, new THREE.TorusGeometry(0.25, 0.022, 10, 48));
  B.add(M.walnut, cyl(0.24, 0.24, 0.05, 40, 0, 0, 0).rotateX(Math.PI / 2).translate(0, 0, 0.03));
  B.add(M.brass, cyl(0.015, 0.015, 0.03, 10, 0, 0, 0).rotateX(Math.PI / 2).translate(0, 0, -0.03));
  B.meshes(g);
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.235, 48), M.clockFace);
  face.rotation.y = Math.PI; face.position.z = -0.002;
  g.add(face);
  const hand = (len, w, z, mat) => {
    const geo = new THREE.BoxGeometry(w, len, 0.004).translate(0, len / 2 - 0.03, 0);
    const m = new THREE.Mesh(geo, mat);
    m.position.z = z;
    g.add(m);
    return m;
  };
  const hour = hand(0.13, 0.014, -0.012, M.iron), minute = hand(0.2, 0.009, -0.017, M.iron), second = hand(0.21, 0.003, -0.022, M.oxblood);
  return { group: g, centre: c, hour, minute, second };
}

/** Reading table with a green banker's lamp, a chair, an open book. World coords. */
export function buildReadingTable(M, B, x, z, rot, ls = 1) {
  const m = new THREE.Matrix4().makeRotationY(rot).premultiply(T(x, 0, z));
  const add = (mat, g) => B.add(mat, g, m);
  const W = 1.35, D = 0.72, H = 0.76;
  add(M.walnut, wb(W, 0.045, D, 0, H - 0.0225, 0));
  add(M.leather, new THREE.PlaneGeometry(W - 0.16, D - 0.14).rotateX(-Math.PI / 2).translate(0, H + 0.0005, 0));
  add(M.walnut, wb(W - 0.1, 0.1, 0.03, 0, H - 0.095, D / 2 - 0.05));
  add(M.walnut, wb(W - 0.1, 0.1, 0.03, 0, H - 0.095, -D / 2 + 0.05));
  const leg = lathe([[0.035, 0], [0.028, 0.06], [0.022, 0.25], [0.034, 0.42], [0.024, 0.58], [0.03, 0.62], [0.03, H - 0.05], [0, H - 0.05]], 10);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(M.walnut, leg.clone().translate(sx * (W / 2 - 0.08), 0, sz * (D / 2 - 0.08)));
  // banker's lamp
  const lx = 0.36 * ls, lz = 0.12;
  add(M.brass, cyl(0.075, 0.085, 0.025, 24, lx, H + 0.0125, lz));
  add(M.brass, cyl(0.012, 0.012, 0.3, 8, lx, H + 0.16, lz));
  add(M.brass, new THREE.TorusGeometry(0.06, 0.008, 6, 20, Math.PI).rotateY(Math.PI / 2).translate(lx, H + 0.33, lz));
  const shade = new THREE.CylinderGeometry(0.075, 0.075, 0.32, 20, 1, true, 0, Math.PI);
  shade.rotateZ(Math.PI / 2);
  shade.scale(1, 0.62, 1);
  add(M.greenGlass, shade.translate(lx, H + 0.39, lz));
  add(M.bulb, new THREE.CylinderGeometry(0.012, 0.012, 0.26, 8).rotateZ(Math.PI / 2).translate(lx, H + 0.375, lz));
  // open book, a stack, an inkwell
  const pg = new THREE.PlaneGeometry(0.36, 0.24, 8, 1);
  const pos = pg.attributes.position;
  for (let i = 0; i < pos.count; i++) { const f = Math.abs(pos.getX(i)) / 0.18; pos.setZ(i, 0.022 * Math.sqrt(f) * (1 - 0.45 * f) - 0.003); }
  pg.computeVertexNormals();
  pg.rotateX(-Math.PI / 2).rotateY(0.18 * ls).translate(-0.12 * ls, H + 0.018, 0.04);
  add(M.page, pg);
  add(M.oxblood, box(0.38, 0.012, 0.26, 0, 0, 0).rotateY(0.18 * ls).translate(-0.12 * ls, H + 0.006, 0.04));
  for (let k = 0; k < 3; k++) add([M.oxblood, M.greenBook, M.navy][k], box(0.25 - k * 0.02, 0.04, 0.18 - k * 0.012, 0, 0, 0).rotateY((0.3 * k - 0.4) * ls).translate(-0.48 * ls, H + 0.02 + k * 0.04, -0.14));
  add(M.iron, cyl(0.03, 0.035, 0.05, 12, 0.08 * ls, H + 0.025, -0.2));
  // chair behind the table, facing the shaft
  const cz = -0.62;
  add(M.walnut, wb(0.5, 0.05, 0.46, 0, 0.46, cz));
  add(M.oxblood, box(0.44, 0.04, 0.4, 0, 0.5, cz));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(M.walnut, wb(0.04, 0.46, 0.04, sx * 0.22, 0.23, cz + sz * 0.2));
  for (const sx of [-1, 1]) add(M.walnut, wb(0.04, 0.55, 0.04, sx * 0.22, 0.75, cz - 0.21));
  add(M.walnut, wb(0.48, 0.14, 0.03, 0, 0.92, cz - 0.215));
  add(M.oxblood, box(0.38, 0.26, 0.02, 0, 0.72, cz - 0.2));
  const lamp = V3(lx, H + 0.37, lz).applyMatrix4(m);
  return { lamp, collider: { m: m.clone(), size: V3(W + 0.1, 1, D + 1.2), off: V3(0, 0.5, -0.25) } };
}

/** A rolling library ladder leaning on the brass rail of side `i`, at side-local x. */
export function buildLadder(M, B, sideMatrix, x) {
  const add = (mat, g) => B.add(mat, g, sideMatrix);
  const zt = AF - 0.09, zb = AF - 0.95, yt = 3.06, len = Math.hypot(yt, zt - zb);
  const ang = Math.atan2(zt - zb, yt);
  const lean = new THREE.Matrix4().makeRotationX(ang).premultiply(T(0, 0, zb));
  for (const s of [-1, 1]) B.add(M.walnut, wb(0.045, len, 0.06, x + s * 0.22, len / 2, 0).applyMatrix4(lean), sideMatrix);
  for (let k = 1; k <= 10; k++) {
    const y = k * len / 11;
    B.add(M.brass, new THREE.CylinderGeometry(0.014, 0.014, 0.44, 8).rotateZ(Math.PI / 2).translate(x, y, 0.005).applyMatrix4(lean), sideMatrix);
  }
  for (const s of [-1, 1]) {
    B.add(M.brass, new THREE.TorusGeometry(0.03, 0.007, 6, 12, Math.PI).rotateY(Math.PI / 2).translate(x + s * 0.22, len + 0.0, 0.035).applyMatrix4(lean), sideMatrix);
    add(M.brass, cyl(0.03, 0.03, 0.02, 12, 0, 0, 0).rotateZ(Math.PI / 2).translate(x + s * 0.22, 0.03, zb));
  }
}

/** Velvet rope across the arch to the stair. */
export function buildRope(M, B) {
  const x = HW / 2 - 0.18, za = STAIR.z + ARCH.w / 2 + 0.05, zb = STAIR.z - ARCH.w / 2 - 0.05;
  for (const z of [za, zb]) {
    B.add(M.brass, lathe([[0.13, 0], [0.13, 0.02], [0.05, 0.05], [0.02, 0.1], [0.018, 0.9], [0.03, 0.92], [0.035, 0.96], [0.0, 1.0]], 16).translate(x, 0, z));
  }
  const curve = new THREE.CatmullRomCurve3([V3(x, 0.9, za), V3(x, 0.72, (za + zb) / 2), V3(x, 0.9, zb)]);
  B.add(M.velvet, new THREE.TubeGeometry(curve, 24, 0.02, 8, false));
}

/**
 * What librarians and readers leave behind: a typed card in a brass holder on the edge of a shelf in every bay, and here and
 * there a slip of paper between the pages of a book. All of it one draw call.
 */
export function buildSlips(runs, layout, stays, lamp) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256; const x = c.getContext('2d'), rnd = mulberry32(404);
  const subjects = ['MAPS OF ISLANDS NOT YET FOUND', 'LETTERS, UNSENT', 'WHALES - see also: CLOUDS', 'ALL THE WRONG NUMBERS', 'WEATHER, 1200-1201', 'DREAMS A-F', 'KEYS & WHAT THEY OPENED', 'APOLOGIES, VOL. 1-90', 'LIFTS, HISTORY OF', 'THIS SHELF INTENTIONALLY FULL', 'DO NOT RE-SHELVE', 'BIOGRAPHIES OF STRANGERS'];
  subjects.forEach((s, i) => { // twelve cards, 128 x 48
    const X = i % 4 * 128, Y = Math.floor(i / 4) * 48; x.fillStyle = '#8a6426'; x.fillRect(X, Y, 128, 48); x.fillStyle = '#c69a4c'; x.fillRect(X + 1, Y + 1, 126, 2); x.fillStyle = '#5c3f14'; x.fillRect(X + 6, Y + 6, 116, 36); x.fillStyle = ['#cdbd95', '#c2ae80', '#d3c6a4'][i % 3]; x.fillRect(X + 7, Y + 8, 114, 33);
    x.fillStyle = '#2b221a'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '600 11px "Courier New", monospace'; const w = s.split(' '), h = Math.ceil(w.length / 2); x.fillText(w.slice(0, h).join(' '), X + 64, Y + 18, 108); x.fillText(w.slice(h).join(' '), X + 64, Y + 31, 108);
    x.fillStyle = 'rgba(90,55,20,0.16)'; for (let k = 0; k < 7; k++) x.fillRect(X + 7 + rnd() * 100, Y + 8 + rnd() * 28, rnd() * 14, rnd() * 5);
  });
  ['#cfc3a3', '#b98d84', '#92a3a6', '#d8cfb6', '#c7b372', '#b9ad90', '#a86a52', '#cbc0a6'].forEach((s, i) => { const X = i * 64; x.fillStyle = s; x.fillRect(X, 144, 64, 112); x.fillStyle = 'rgba(60,40,20,0.35)'; if (i % 2) for (let k = 0; k < 5; k++) x.fillRect(X + 12, 156 + k * 9, 22 + rnd() * 22, 2); });
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const mats = [], cell = [], m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = V3(0, 0, 0), s = V3(1, 1, 1);
  const put = (base, at, turn, w, h, u, v, du, dv) => { mats.push(m.compose(p.copy(at), q.setFromEuler(turn), s.set(w, h, 1)).premultiply(base).clone()); cell.push(u, v, du, dv); };
  for (const run of runs) for (let k = 0; k < run.nb; k++) { const i = Math.floor(rnd() * 12), r = 3 + Math.floor(rnd() * 2); put(run.m, V3(run.s0 + (k + 0.5) * run.bw + (rnd() - 0.5) * 0.2, BOARDS[r] - 0.016, AF - 0.004), e.set(0, Math.PI, (rnd() - 0.5) * 0.03), 0.082, 0.031, i % 4 / 4, 1 - (Math.floor(i / 4) + 1) * 48 / 256, 0.25, 48 / 256); }
  const X = V3(0, 0, 0), Y = V3(0, 0, 0), Z = V3(0, 0, 0), I = new THREE.Matrix4();
  for (let i = 0; i < layout.mats.length; i++) {
    if (layout.flat[i] || !stays(i) || rnd() > 0.02) continue;
    const M = layout.mats[i]; M.extractBasis(X, Y, Z); const h = Y.length(), d = Z.length(), long = 0.05 + rnd() * 0.03, out = 0.012 + rnd() * 0.028; // most of it is inside the book
    const base = I.makeBasis(X.normalize(), Y.normalize(), Z.normalize()).setPosition(p.setFromMatrixPosition(M)); put(base, V3(0, h / 2 + out - long / 2, -d * (0.1 + rnd() * 0.3)), e.set((rnd() - 0.5) * 0.3, Math.PI / 2 + (rnd() - 0.5) * 0.5, (rnd() - 0.5) * 0.25), 0.014 + rnd() * 0.022, long, Math.floor(rnd() * 8) / 8 + 0.004, 0.01, 0.115, 0.42);
  }
  const g = new THREE.PlaneGeometry(1, 1), mat = lamp.patch(new THREE.MeshStandardMaterial({ map, roughness: 0.8, side: THREE.DoubleSide }), (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aCell;').replace('#include <uv_vertex>', '#include <uv_vertex>\n\tvMapUv = aCell.xy + uv * aCell.zw;'); }, 'slips');
  g.setAttribute('aCell', new THREE.InstancedBufferAttribute(new Float32Array(cell), 4));
  const mesh = new THREE.InstancedMesh(g, mat, mats.length); mats.forEach((a, i) => mesh.setMatrixAt(i, a)); mesh.computeBoundingSphere(); mesh.name = 'slips'; return mesh;
}

/** Cold light from the doorway to the Polar Night, pooled on the floor (additive). */
export function doorwayGlow(x, z, color) {
  const mat = clipShader({
    uniforms: { uC: { value: color.clone() }, uTime: { value: 0 } },
    vertexShader: /* glsl */`
      varying vec2 vP;
      void main(){
        vP = position.xy;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uC; uniform float uTime; varying vec2 vP;
      void main(){
        // vP.x: distance out from the wall (0..2.2), vP.y: along the wall (-1.4..1.4)
        float out_ = vP.x;
        float spread = 0.55 + out_ * 0.35;
        float a = exp(-pow(vP.y / spread, 2.0)) * exp(-out_ * 1.25) * smoothstep(0.0, 0.08, out_);
        a *= 0.92 + 0.08 * sin(uTime * 0.7 + vP.y * 2.0);
        gl_FragColor = vec4(uC * a, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const g = new THREE.PlaneGeometry(2.2, 2.8).translate(1.1, 0, 0);
  const m = new THREE.Mesh(g, mat);
  m.rotation.x = -Math.PI / 2;
  // after rotating -90 about x: local x -> world x, local y -> world -z
  m.position.set(x, 0.012, z);
  m.renderOrder = 4;
  m.name = 'doorway-glow';
  return m;
}

/**
 * A faint volumetric wedge of cold light falling out of a doorway in a wall facing +x at `x`.
 * Built as a few nested open frusta (sides + top) rendered additively; each face fades where it
 * is seen edge-on and with distance from the opening, so the stack reads as lit air with dust.
 */
export function doorBeam(x, z, color, { w = 0.9, h = 2.1, len = 2.3, spread = 0.55, drop = 0.35 } = {}) {
  const pos = [], uvs = [];
  const shells = [1.0, 0.82, 0.62];
  for (const k of shells) {
    const hw0 = w / 2 * k, h0 = h * (0.5 + 0.5 * k);
    const hw1 = hw0 + spread * k, h1 = h0 + 0.25 * k;
    // corners at the opening (s=0) and at the far end (s=1); the far end sinks a little (light falls)
    const A = [[x, 0, z - hw0], [x, h0, z - hw0], [x, h0, z + hw0], [x, 0, z + hw0]];
    const B = [[x + len, 0, z - hw1], [x + len, h1 - drop, z - hw1], [x + len, h1 - drop, z + hw1], [x + len, 0, z + hw1]];
    const face = (a0, a1, b1, b0, v0, v1) => {
      const P = [a0, a1, b1, a0, b1, b0], U = [[0, v0], [0, v1], [1, v1], [0, v0], [1, v1], [1, v0]];
      for (let i = 0; i < 6; i++) { pos.push(...P[i]); uvs.push(...U[i]); }
    };
    face(A[0], A[1], B[1], B[0], 0, 1); // -z side
    face(A[1], A[2], B[2], B[1], 0, 1); // top
    face(A[3], A[2], B[2], B[3], 0, 1); // +z side
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.computeVertexNormals();
  const mat = clipShader({
    uniforms: { uC: { value: color.clone() }, uTime: { value: 0 } },
    vertexShader: /* glsl */`
      varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying vec3 vW;
      void main(){
        vUv = uv;
        vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        vV = cameraPosition - w.xyz;
        vec4 mvPosition = viewMatrix * w;
        // @clip
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uC; uniform float uTime;
      varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying vec3 vW;
      float h3(vec3 p){ return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
      void main(){
        float s = vUv.x;
        float facing = abs(dot(normalize(vN), normalize(vV)));
        float a = pow(facing, 1.5) * pow(1.0 - s, 1.8) * smoothstep(0.0, 0.06, s);
        // fade near the floor and close to the camera so it never becomes a visible sheet
        a *= smoothstep(0.0, 0.5, vW.y) * smoothstep(0.4, 1.6, length(vV));
        // slow drifting density
        float n = 0.75 + 0.25 * sin(vW.x * 3.1 + vW.y * 2.3 - uTime * 0.35) * sin(vW.z * 4.0 + uTime * 0.21);
        gl_FragColor = vec4(uC * a * n, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
  });
  const m = new THREE.Mesh(g, mat);
  m.renderOrder = 5;
  m.name = 'doorway-beam';
  return m;
}

export { P, HC, SD };
