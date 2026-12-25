import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clipShader } from '../common.js';
import { mulberry32 } from '../../core/noise.js';
import { FONT_DISPLAY } from '../../cab/textures.js';
import { M, canvas, tex } from './kit.js';
import { std, cutout, clear } from './materials.js';

/* Signs that people were here a minute ago: a wet mat and the footprints leading off it, umbrellas dripping in their stand, a coat over a chair, tonight's paper, coffee that still steams. */

const SHEET = 1024;
const AT = { mat: [0, 0, 1024, 500], news: [0, 510, 370, 514], letter: [380, 510, 240, 150], book: [630, 510, 394, 270], sole: [380, 670, 110, 300], pool: [500, 670, 120, 120] }; // x, y, w, h in the sheet

function sheet() {
  const c = canvas(SHEET, SHEET), g = c.getContext('2d'), r = mulberry32(7);
  const into = (name, draw) => { const [x, y, w, h] = AT[name]; g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); draw(w, h); g.restore(); };
  into('mat', (w, h) => { // coir, trodden dark and wet down the middle
    g.fillStyle = '#43301e'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) { const x = r() * w, y = r() * h, l = 3 + r() * 6, a = r() * 6.3, v = 60 + r() * 95; g.strokeStyle = `rgba(${v * 1.15},${v * 0.8},${v * 0.48},0.55)`; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }
    g.strokeStyle = 'rgba(8,6,5,0.9)'; g.lineWidth = 26; g.strokeRect(13, 13, w - 26, h - 26); g.lineWidth = 6; g.strokeRect(48, 48, w - 96, h - 96);
    g.fillStyle = 'rgba(8,6,5,0.88)'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `800 104px ${FONT_DISPLAY}`; g.letterSpacing = '18px'; g.fillText('HALCYON', w / 2 + 9, h * 0.42); g.font = `700 62px ${FONT_DISPLAY}`; g.letterSpacing = '40px'; g.fillText('HOUSE', w / 2 + 20, h * 0.66); g.letterSpacing = '0px';
    for (let i = 0; i < 26; i++) { const x = w * (0.2 + 0.6 * r()), y = h * (0.1 + 0.8 * r()), s = 30 + r() * 90, q = g.createRadialGradient(x, y, 0, x, y, s); q.addColorStop(0, 'rgba(4,3,3,0.42)'); q.addColorStop(1, 'rgba(4,3,3,0)'); g.fillStyle = q; g.fillRect(x - s, y - s, s * 2, s * 2); }
  });
  into('news', (w, h) => {
    g.fillStyle = '#cfc4a8'; g.fillRect(0, 0, w, h); g.fillStyle = '#17130e'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    g.font = '700 38px Georgia, "Times New Roman", serif'; g.fillText('The Evening Halcyon', w / 2, 44); g.fillRect(14, 54, w - 28, 2); g.font = '12px Georgia, serif'; g.fillText('LATE CITY EDITION  ·  RAIN, TURNING OVER BY MIDNIGHT  ·  THREE CENTS', w / 2, 70); g.fillRect(14, 77, w - 28, 1.5);
    g.font = '900 47px Georgia, "Times New Roman", serif'; g.fillText('CITY TO RISE', w / 2, 122); g.font = '700 22px Georgia, serif'; g.fillText('STREETS WILL FOLD, SAYS MAYOR', w / 2, 150);
    g.fillStyle = '#4a4439'; g.fillRect(118, 166, w - 236, 150); g.fillStyle = '#a59a80'; for (let i = 0; i < 12; i++) { const bw = 6 + r() * 8, bh = 20 + r() * 74; g.fillRect(122 + i * 10.6, 316 - bh, bw, bh); g.fillRect(122 + i * 10.6, 166, bw, 12 + r() * 40); } // houses above, houses below
    g.fillStyle = 'rgba(30,26,20,0.62)'; for (let k = 0; k < 3; k++) for (let y = k === 1 ? 328 : 170; y < h - 16; y += 6.2) g.fillRect(14 + k * 117, y, (k === 1 ? 108 : 98) * (r() < 0.12 ? 0.5 : 0.93 + r() * 0.07), 2.4);
  });
  into('letter', (w, h) => { g.fillStyle = '#d6cbb2'; g.fillRect(0, 0, w, h); g.strokeStyle = 'rgba(90,70,45,0.45)'; g.lineWidth = 2; g.strokeRect(1, 1, w - 2, h - 2); g.fillStyle = '#7c2018'; g.fillRect(w - 46, 12, 34, 40); g.strokeStyle = '#1d2436'; for (let i = 0; i < 3; i++) { g.beginPath(); for (let x = 0; x < 100 - i * 18; x += 4) g.lineTo(62 + x, 72 + i * 20 + (r() - 0.5) * 9); g.stroke(); } });
  into('book', (w, h) => { g.fillStyle = '#d9ceb2'; g.fillRect(0, 0, w, h); const q = g.createLinearGradient(w / 2 - 30, 0, w / 2 + 30, 0); q.addColorStop(0, 'rgba(60,40,20,0)'); q.addColorStop(0.5, 'rgba(60,40,20,0.55)'); q.addColorStop(1, 'rgba(60,40,20,0)'); g.fillStyle = q; g.fillRect(0, 0, w, h); for (let y = 26; y < h - 8; y += 14) { g.strokeStyle = 'rgba(70,90,120,0.35)'; g.lineWidth = 1; g.beginPath(); g.moveTo(8, y); g.lineTo(w - 8, y); g.stroke(); for (const x0 of [16, w / 2 + 16]) if (y < (x0 > 100 ? 130 : 260)) { g.strokeStyle = 'rgba(20,26,48,0.85)'; g.beginPath(); const e = 60 + r() * 90; for (let x = 0; x < e; x += 3) g.lineTo(x0 + x, y - 3 + (r() - 0.5) * 7); g.stroke(); } } });
  into('sole', (w, h) => { // rainwater in the shape of a shoe
    g.fillStyle = 'rgba(120,116,108,0.34)'; g.beginPath(); g.ellipse(w / 2, h * 0.30, w * 0.33, h * 0.25, 0, 0, 7); g.ellipse(w * 0.48, h * 0.5, w * 0.23, h * 0.16, 0, 0, 7); g.fill(); g.beginPath(); g.ellipse(w * 0.48, h * 0.82, w * 0.26, h * 0.115, 0, 0, 7); g.fill();
    g.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 70; i++) { g.fillStyle = `rgba(0,0,0,${r() * 0.7})`; g.beginPath(); g.arc(r() * w, r() * h, 2 + r() * 11, 0, 7); g.fill(); } g.globalCompositeOperation = 'source-over';
  });
  into('pool', (w, h) => { const q = g.createRadialGradient(w / 2, h / 2, w * 0.2, w / 2, h / 2, w * 0.5); q.addColorStop(0, 'rgba(30,28,26,0.75)'); q.addColorStop(0.8, 'rgba(60,56,50,0.45)'); q.addColorStop(1, 'rgba(60,56,50,0)'); g.fillStyle = q; g.fillRect(0, 0, w, h); });
  return tex(c, { clamp: true });
}

/** A flat card showing one picture of the sheet, lying face up. */
function lay(name, w, d, x, y, z, turn = 0, tilt = 0) {
  const [sx, sy, sw, sh] = AT[name], g = new THREE.PlaneGeometry(w, d, tilt ? 8 : 1, 1), uv = g.attributes.uv, p = g.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (sx + 1 + uv.getX(i) * (sw - 2)) / SHEET, 1 - (sy + 1 + (1 - uv.getY(i)) * (sh - 2)) / SHEET);
  if (tilt) for (let i = 0; i < p.count; i++) p.setZ(i, tilt * Math.abs(Math.sin(p.getX(i) / w * Math.PI * 2)) * w * 0.12); // paper that has been folded does not lie flat
  g.computeVertexNormals(); g.rotateX(-Math.PI / 2); g.applyMatrix4(M(x, y, z, 0, turn, 0)); return g.toNonIndexed();
}

const cloth = (x) => (Math.sin(x * 9.1) + Math.sin(x * 21.7 + 1.3) * 0.5 + Math.sin(x * 47.3 + 0.4) * 0.22) / 1.7;

/** An overcoat thrown over the back of a chair; the chair stands at the origin and faces +z. */
function coat() {
  const path = [[0.66, -0.15], [0.84, -0.18], [0.97, -0.21], [1.02, -0.27], [1.035, -0.35], [1.0, -0.435], [0.86, -0.475], [0.66, -0.50], [0.44, -0.53], [0.20, -0.55]], nu = 22, nv = 36, g = new THREE.PlaneGeometry(1, 1, nu, nv), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i), v = 0.5 - p.getY(i), k = Math.min(v * (path.length - 1), path.length - 1.001), j = Math.floor(k), f = k - j, a = path[j], b = path[j + 1], hang = Math.max(0, v - 0.42) / 0.58;
    const fold = cloth(u * 1.4 + v * 0.35) * (0.012 + 0.032 * hang), hem = 0.03 * cloth(u * 2.0 + 4.0) * hang;
    p.setXYZ(i, u * (0.60 + 0.12 * hang) + 0.02 * cloth(v * 1.7) + 0.05 * hang, a[0] + (b[0] - a[0]) * f + hem, a[1] + (b[1] - a[1]) * f - Math.abs(fold) - 0.012);
  }
  g.computeVertexNormals();
  const parts = [g.toNonIndexed()];
  for (const s of [-1, 1]) { // sleeves: they grow out of the shoulder, flatten against the back and end in a cuff
    const n = 14, len = s < 0 ? 0.60 : 0.52, t = new THREE.CylinderGeometry(1, 1, 1, 14, n, true), q = t.attributes.position;
    for (let i = 0; i < q.count; i++) {
      const d = 0.5 - q.getY(i), w = (0.072 - 0.022 * d) * Math.min(1, 0.25 + d * 4) * (1 + 0.10 * cloth(d * 1.9 + s)), cuff = d > 0.9 ? 1.1 : 1, wrinkle = 0.008 * Math.sin(d * 34 + s * 2) * Math.exp(-4 * Math.abs(d - 0.45));
      q.setXYZ(i, s * (0.235 + 0.05 * d + 0.02 * Math.sin(d * 5)) + q.getX(i) * w * cuff, 0.90 - d * len + 0.012 * q.getX(i), -0.478 - 0.055 * d + q.getZ(i) * w * 0.42 * cuff - 0.012 + wrinkle);
    }
    t.computeVertexNormals(); parts.push(t.toNonIndexed());
  }
  { // the collar, folded over along the top of the back
    const c = new THREE.PlaneGeometry(1, 1, 16, 5), q = c.attributes.position;
    for (let i = 0; i < q.count; i++) { const u = q.getX(i), v = 0.5 - q.getY(i); q.setXYZ(i, u * (0.30 + 0.10 * v), 1.035 - 0.012 * Math.cos(u * 6) - 0.10 * v * (0.75 + Math.abs(u)), -0.40 - 0.085 * Math.pow(v, 0.6) - 0.02 * Math.sin(v * Math.PI) - 0.012); }
    c.computeVertexNormals(); parts.push(c.toNonIndexed());
  }
  return mergeGeometries(parts);
}

/** Steam (or smoke): a card that rises from each of `at` = [x, y, z, height, strength] and turns to the eye. */
function steam(at) {
  const base = new THREE.PlaneGeometry(1, 1); base.translate(0, 0.5, 0);
  const g = new THREE.InstancedBufferGeometry(); g.index = base.index; for (const k of ['position', 'uv']) g.setAttribute(k, base.attributes[k]);
  g.setAttribute('aAt', new THREE.InstancedBufferAttribute(new Float32Array(at.flat()), 4)); g.instanceCount = at.length;
  const uTime = { value: 0 }, m = new THREE.Mesh(g, clipShader({
    uniforms: { uTime }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`attribute vec4 aAt; varying vec2 vUv; varying float vSeed; void main() { vUv = uv; vSeed = aAt.x; vec3 side = normalize(vec3(cameraPosition.z - aAt.z, 0.0, aAt.x - cameraPosition.x)); vec4 mvPosition = viewMatrix * vec4(aAt.xyz + side * position.x * aAt.w * 0.5 + vec3(0.0, position.y * aAt.w, 0.0), 1.0);
      // @clip
      gl_Position = projectionMatrix * mvPosition; }`,
    fragmentShader: /* glsl */`varying vec2 vUv; varying float vSeed; uniform float uTime;
      float h(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
      float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main() { float y = vUv.y, x = vUv.x - 0.5 + (n(vec2(vSeed * 7.0, y * 3.0 - uTime * 0.55)) - 0.5) * 0.7 * y; float a = (1.0 - smoothstep(0.0, 0.05 + 0.22 * y, abs(x + 0.05 * sin(y * 9.0 - uTime)))) * smoothstep(0.0, 0.12, y) * (1.0 - smoothstep(0.25, 1.0, y));
        a *= smoothstep(0.12, 0.7, n(vec2(x * 14.0 + vSeed * 3.0, y * 5.0 - uTime * 0.9))); gl_FragColor = vec4(vec3(0.62, 0.50, 0.37) * a, 1.0); }`,
  }));
  m.name = 'steam'; m.frustumCulled = false; m.renderOrder = 3; return { mesh: m, uTime };
}

export function furnishLived({ B, add, cyl, mats, room, world, blob, addBlob, chair, L }) {
  const map = sheet(), flat = [], film = [];
  mats.coat = cutout({ color: new THREE.Color(0.115, 0.078, 0.046), roughness: 0.95 }); mats.china = std({ color: new THREE.Color(0.74, 0.70, 0.62), roughness: 0.18 }); mats.felt = std({ color: new THREE.Color(0.055, 0.045, 0.04), roughness: 0.95 });

  /* the way in: a mat inside the revolving door, and the last guest's footprints, drying as they go */
  const mz = -18.55; flat.push(lay('mat', 2.5, 1.22, 0, 0.012, mz)); add('felt', new THREE.BoxGeometry(2.52, 0.011, 1.24), M(0, 0.0055, mz));
  for (let i = 0, x = 0.2, z = mz + 0.75, a = 0.42; i < 13; i++) { const s = i % 2 ? 1 : -1; film.push([lay('sole', 0.105, 0.29, x + Math.cos(a) * s * 0.10, 0.0065, z - Math.sin(a) * s * 0.10, -a - s * 0.10), 0.95 * (1 - i / 14)]); a -= 0.012 * i; x -= Math.sin(a) * 0.58; z += Math.cos(a) * 0.58; }

  /* umbrellas */
  { const x = 4.5, z = -20.35; add('gold', new THREE.CylinderGeometry(0.155, 0.135, 0.56, 28, 1, true), M(x, 0.29, z)); add('gold', new THREE.TorusGeometry(0.155, 0.011, 6, 28), M(x, 0.57, z, Math.PI / 2)); add('felt', new THREE.CylinderGeometry(0.15, 0.135, 0.50, 24), M(x, 0.27, z));
    [['felt', -0.06, 0.03, 0.10, 0.06], ['velvet', 0.07, 0.04, -0.06, -0.15], ['drape', 0.0, -0.07, -0.13, 0.05]].forEach(([key, dx, dz, tx, tz]) => {
      const m = M(x + dx, 0.1, z + dz, tx, dx * 30, tz), P = (k, g, y) => add(k, g.translate(0, y, 0), m), r = Array.from({ length: 15 }, (_, i) => new THREE.Vector2(0.012 + 0.042 * Math.sin(Math.min(1, i / 14 * 1.15) * Math.PI * 0.82), i / 14 * 0.62)), c = new THREE.LatheGeometry(r, 24), p = c.attributes.position;
      for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)), k = 1 + 0.22 * Math.cos(a * 8 + p.getY(i) * 7); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); } c.computeVertexNormals();
      P(key, c, 0.08); P('gold', new THREE.CylinderGeometry(0.006, 0.006, 0.86, 8), 0.45); P('trunk', new THREE.TorusGeometry(0.042, 0.011, 7, 16, Math.PI).translate(0.042, 0, 0), 0.88);
    });
    film.push([lay('pool', 0.75, 0.62, x - 0.05, 0.005, z + 0.1), 0.9]); addBlob(room, blob, x, z, 0.6, 0.6, 0.7); world.addCircle(x, z, 0.2); }

  /* the lounge: a coat, a hat, the paper, coffee */
  const [cx, cz] = [6.2, -11], ty = 0.468, on = new THREE.Matrix4().makeRotationY(chair.ry).setPosition(chair.x, 0, chair.z);
  B.add('coat', coat(), on);
  { const g = new THREE.LatheGeometry([[0.0, 0.125], [0.035, 0.118], [0.075, 0.13], [0.092, 0.11], [0.098, 0.03], [0.10, 0.012], [0.155, 0.004], [0.165, 0.012]].map(([a, b]) => new THREE.Vector2(a, b)), 28).scale(1, 1, 1.18); add('coat', g, M(cx - 0.02, ty, cz - 0.27, 0, 0.7, 0)); add('felt', new THREE.CylinderGeometry(0.101, 0.103, 0.028, 28).scale(1, 1, 1.18), M(cx - 0.02, ty + 0.026, cz - 0.27, 0, 0.7, 0)); }
  flat.push(lay('news', 0.29, 0.40, cx - 0.13, ty + 0.009, cz + 0.09, 0.42, 0.35)); add('paper', new THREE.BoxGeometry(0.285, 0.008, 0.395), M(cx - 0.13, ty + 0.002, cz + 0.09, 0, 0.42, 0));
  const cup = (x, y, z) => {
    add('china', new THREE.LatheGeometry([[0, 0.004], [0.035, 0.004], [0.066, 0.014], [0.068, 0.016], [0.035, 0.008], [0.0, 0.008]].map(([a, b]) => new THREE.Vector2(a, b)), 24), M(x, y, z));
    add('china', new THREE.LatheGeometry([[0, 0.012], [0.022, 0.012], [0.034, 0.03], [0.041, 0.062], [0.0385, 0.062], [0.032, 0.032], [0.0, 0.03]].map(([a, b]) => new THREE.Vector2(a, b)), 24), M(x, y, z));
    add('china', new THREE.TorusGeometry(0.016, 0.0035, 6, 14, Math.PI * 1.2), M(x + 0.043, y + 0.038, z, 0, 0, -Math.PI / 2 - 0.3)); add('soil', new THREE.CircleGeometry(0.037, 20).rotateX(-Math.PI / 2), M(x, y + 0.052, z)); add('gold', new THREE.CylinderGeometry(0.0022, 0.0022, 0.10, 6), M(x - 0.045, y + 0.02, z + 0.02, 0, 0.5, Math.PI / 2 - 0.1));
    return [x, y + 0.05, z, 0.34];
  };
  const vapour = steam([cup(cx + 0.2, ty, cz + 0.2), cup(-6.86, 1.13, -11.98), [cx + 0.215, ty + 0.03, cz - 0.10, 0.5]]); room.add(vapour.mesh);
  add('paper', new THREE.CylinderGeometry(0.0038, 0.0038, 0.07, 8), M(cx + 0.19, ty + 0.03, cz - 0.11, 0, 0.6, Math.PI / 2 - 0.25)); // a cigarette left burning

  /* the reception desk: tonight's register, the late post, a pair of spectacles, somebody's bag */
  const dy = 1.131; flat.push(lay('book', 0.32, 0.42 * 0.72, -6.985, dy + 0.0145, -11.55, Math.PI / 2));
  for (let i = 0; i < 5; i++) flat.push(lay('letter', 0.19, 0.12, -6.93 + (i % 3) * 0.012, dy + 0.004 + i * 0.0035, -10.98 + (i % 2) * 0.015, 1.25 + i * 0.13));
  flat.push(lay('letter', 0.19, 0.12, -6.80, dy + 0.004, -11.18, 0.5), lay('news', 0.26, 0.36, -7.06, dy + 0.004, -12.35, 1.75, 0.15));
  for (const s of [-1, 1]) add('gold', new THREE.TorusGeometry(0.021, 0.0016, 5, 18), M(-6.80 + s * 0.012, dy + 0.024, -11.42 + s * 0.026, 0, Math.PI / 2 - 0.4, 0)); add('gold', new THREE.CylinderGeometry(0.0013, 0.0013, 0.11, 4), M(-6.86, dy + 0.02, -11.40, 0, 0.2, Math.PI / 2 - 0.15));
  { const x = -6.02, z = -9.55, r = 0.9; add('suitcase', new THREE.CapsuleGeometry(0.135, 0.20, 5, 18).rotateZ(Math.PI / 2).scale(1, 1.05, 0.82), M(x, 0.15, z, 0, r, 0)); add('gold', new THREE.BoxGeometry(0.30, 0.012, 0.02), M(x, 0.288, z, 0, r, 0)); add('suitcase', new THREE.TorusGeometry(0.075, 0.009, 6, 18, Math.PI), M(x, 0.285, z, 0, r, 0)); for (const s of [-1, 1]) add('suitcase2', new THREE.CylinderGeometry(0.139, 0.139, 0.028, 18).rotateZ(Math.PI / 2).scale(1, 1.05, 0.82), M(x + s * 0.09 * Math.cos(r), 0.15, z - s * 0.09 * Math.sin(r), 0, r, 0)); addBlob(room, blob, x, z, 0.75, 0.5, 0.7, r); world.addCircle(x, z, 0.22); }

  const papers = new THREE.Mesh(mergeGeometries(flat), std({ map, roughness: 0.85 })); papers.receiveShadow = true; papers.name = 'papers'; room.add(papers);
  const wet = new THREE.Mesh(mergeGeometries(film.map(([g, k]) => { g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 4).fill(1).map((v, i) => (i % 4 === 3 ? k : v)), 4)); return g; })), clear({ map, vertexColors: true, roughness: 0.12, depthWrite: false })); wet.name = 'footprints'; wet.renderOrder = 3; room.add(wet);
  return vapour.uTime;
}
