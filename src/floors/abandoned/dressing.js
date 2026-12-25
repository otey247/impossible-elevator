import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../../core/noise.js';
import { prepGeometry } from './bake.js';
import { aged, HATCH } from './age.js';
import { tex, newspaperCanvas, badgeCanvas, webCanvas } from './textures.js';

/* Everything in the old car that was not there when it was new, and the shaft above it. World space: the doors are at
   z = 0 and the car runs to z = -2.2. */

const M = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(s, s, s));

/** Collects geometry per material and emits one mesh per material. */
class Bucket {
  constructor() { this.map = new Map(); }
  add(mat, geo, m) { if (!this.map.has(mat)) this.map.set(mat, []); this.map.get(mat).push(prepGeometry(geo, m)); }
  build(parent, name) {
    for (const [mat, geos] of this.map) {
      const mesh = new THREE.Mesh(mergeGeometries(geos), mat);
      mesh.name = name; mesh.receiveShadow = true; mesh.castShadow = !!mat.userData.casts;
      if (mat.transparent) mesh.renderOrder = 1;
      parent.add(mesh);
    }
  }
}

export function buildDressing(world) {
  const rnd = mulberry32(64), B = new Bucket(), group = new THREE.Group(), out = {};
  group.name = 'decay';
  world.add(group);
  const { x0, x1, z0, z1, y, cx, cz } = HATCH;
  const mat = (o, kind = 'old') => aged(new THREE.MeshStandardMaterial(o), kind);
  const iron = mat({ color: 0x4a3a30, metalness: 0.7, roughness: 0.8 }), black = mat({ color: 0x0c0b0a, roughness: 0.7 }), tin = mat({ color: 0x4d463c, metalness: 0.5, roughness: 0.75, side: THREE.DoubleSide });
  iron.userData.casts = tin.userData.casts = true;

  /* ---------------- the escape hatch ---------------- */
  {
    const fr = (w, d, x, z) => B.add(iron, new THREE.BoxGeometry(w, 0.028, d), M(x, y - 0.012, z));
    fr(x1 - x0 + 0.05, 0.025, cx, z0 - 0.012); fr(x1 - x0 + 0.05, 0.025, cx, z1 + 0.012);
    fr(0.025, z1 - z0, x0 - 0.012, cz); fr(0.025, z1 - z0, x1 + 0.012, cz);
    for (const [w, d, x, z] of [[x1 - x0, 0.004, cx, z0 + 0.002], [x1 - x0, 0.004, cx, z1 - 0.002], [0.004, z1 - z0, x0 + 0.002, cz], [0.004, z1 - z0, x1 - 0.002, cz]]) B.add(tin, new THREE.BoxGeometry(w, 0.09, d), M(x, y + 0.045, z));
    B.add(tin, new THREE.BoxGeometry(x1 - x0, 0.018, z1 - z0).translate((x1 - x0) / 2, 0.009, 0), M(x0 - 0.01, y + 0.07, cz, 0, 0, 1.95)); // the lid, thrown open
    // strips of the light's frame, hanging by one end
    B.add(iron, new THREE.BoxGeometry(0.012, 0.010, 0.5), new THREE.Matrix4().multiplyMatrices(M(0.04, y - 0.006, -1.22), M(0, 0, 0, 0.75, 0.2, 0).multiply(M(0, 0, -0.25))));
    B.add(iron, new THREE.BoxGeometry(0.010, 0.012, 0.42), new THREE.Matrix4().multiplyMatrices(M(-0.55, y - 0.006, -1.70), M(0, 0, 0, 1.12, -0.3, 0).multiply(M(0, 0, -0.21))));
  }

  /* ---------------- the hoistway ---------------- */
  {
    const steel = new THREE.MeshStandardMaterial({ color: 0x2a2724, metalness: 0.8, roughness: 0.6 }), rope = new THREE.MeshStandardMaterial({ color: 0x3a3836, metalness: 0.9, roughness: 0.45 });
    B.add(steel, new THREE.BoxGeometry(2.0, 0.16, 0.12), M(0, 2.72, -1.1));
    B.add(steel, new THREE.BoxGeometry(0.3, 0.12, 0.2), M(0, 2.86, -1.1));
    for (let i = 0; i < 6; i++) B.add(rope, new THREE.CylinderGeometry(0.007, 0.007, 200, 5, 1, true), M(-0.1 + (i % 3) * 0.1, 102.9, -1.14 + Math.floor(i / 3) * 0.08));
    const pts = [];
    for (let k = 0; k <= 20; k++) { const t = k / 20; pts.push(new THREE.Vector3(0.75 - t * 0.15, 2.55 + Math.pow(t, 1.5) * 40, -0.3 - Math.sin(t * Math.PI) * 0.2)); }
    B.add(rope, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.018, 6), null);
    for (const s of [-1, 1]) {
      B.add(steel, new THREE.BoxGeometry(0.03, 200, 0.12), M(s * 1.16, 100, -1.1));
      B.add(steel, new THREE.BoxGeometry(0.12, 200, 0.02), M(s * 1.2, 100, -1.1));
      for (let h = 3.2; h < 60; h += 2.6) B.add(steel, new THREE.BoxGeometry(0.16, 0.08, 0.3), M(s * 1.24, h, -1.1));
    }
    // a beam at every storey: a ladder receding up into the haze (just above the doors that the shaft shader draws)
    for (let h = 3.8; h < 90; h += 3.4) { B.add(steel, new THREE.BoxGeometry(2.56, 0.1, 0.08), M(0, h, -2.54)); B.add(steel, new THREE.BoxGeometry(2.56, 0.1, 0.08), M(0, h, 0.3)); }
  }

  /* ---------------- somebody's lamp, put up long after the car was built, now down to one clip ---------------- */
  {
    const hx = -0.34, hz = -1.12, hy = 2.425;
    B.add(tin, new THREE.BoxGeometry(0.1, 0.045, 1.02), M(hx, hy, hz));
    B.add(iron, new THREE.BoxGeometry(0.112, 0.012, 1.04), M(hx, hy + 0.024, hz));
    const a = new THREE.Vector3(hx, 2.385, hz + 0.45), dir = new THREE.Vector3(0.05, -0.30, -0.84).normalize(), end = a.clone().addScaledVector(dir, 0.9);
    out.tubeA = a; out.tubeB = end; out.tubeCentre = a.clone().lerp(end, 0.5);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir), one = new THREE.Vector3(1, 1, 1);
    out.tubeMat = aged(new THREE.MeshStandardMaterial({ color: 0x3a3a38, emissive: 0xffffff, emissiveIntensity: 3, roughness: 0.4 }), 'bare');
    const uv = new THREE.CylinderGeometry(0.0145, 0.0145, 0.88, 14, 12);
    group.add(out.tube = new THREE.Mesh(uv, out.tubeMat));
    out.tube.position.copy(out.tubeCentre); out.tube.quaternion.copy(q);
    for (const p of [a, end]) B.add(tin, new THREE.CylinderGeometry(0.0165, 0.0165, 0.034, 12), new THREE.Matrix4().compose(p, q, one));
    const wire = (p0, p1, sag, r = 0.0018) => B.add(black, new THREE.TubeGeometry(new THREE.CatmullRomCurve3([p0, p0.clone().lerp(p1, 0.5).add(new THREE.Vector3(sag, -Math.abs(sag), sag * 0.6)), p1]), 14, r, 5), null);
    wire(new THREE.Vector3(hx - 0.01, hy - 0.02, hz - 0.40), end, 0.05); wire(new THREE.Vector3(hx + 0.015, hy - 0.02, hz - 0.43), end, -0.04);
    B.add(iron, new THREE.BoxGeometry(0.04, 0.045, 0.03), M(a.x, a.y + 0.012, a.z));
    wire(new THREE.Vector3(hx - 0.04, hy - 0.02, hz + 0.12), new THREE.Vector3(hx - 0.10, hy - 0.42, hz + 0.16), 0.03, 0.0035); // a lead torn from its box
    wire(new THREE.Vector3(x0 - 0.02, 2.46, z1 + 0.04), new THREE.Vector3(hx + 0.05, hy + 0.01, hz - 0.2), 0.20, 0.004);
    for (let i = 0; i < 3; i++) { // cables let down from the hole
      const p = [], x = x0 + 0.03 + i * 0.045, len = 0.42 + rnd() * 0.75;
      for (let k = 0; k <= 8; k++) { const t = k / 8; p.push(new THREE.Vector3(x + Math.sin(t * 3 + i) * 0.05 * t, 2.62 - t * len, z1 - 0.03 + t * t * 0.09)); }
      B.add(black, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p), 18, 0.0042, 6), null);
    }
  }

  /* ---------------- fallen things ---------------- */
  {
    // a pane of the ceiling light, propped where it came down, and crumbs of it all about
    const plastic = mat({ color: 0x9a8660, roughness: 0.4, side: THREE.DoubleSide }, 'plastic');
    const pane = new THREE.Shape([[0, 0], [0.47, 0.005], [0.455, 0.09], [0.405, 0.135], [0.385, 0.23], [0.30, 0.275], [0.225, 0.375], [0.13, 0.395], [0.085, 0.52], [0.0, 0.555]].map((v) => new THREE.Vector2(...v)));
    B.add(plastic, new THREE.ExtrudeGeometry(pane, { depth: 0.004, bevelEnabled: false }), M(-0.79, 0.004, -1.98, 0, -Math.PI / 2 - 0.12, 0).multiply(M(0, 0, 0, 0.20, 0, 0)));
    const crumb = (n, size, area, m) => {
      for (let i = 0; i < n; i++) {
        const k = 3 + Math.floor(rnd() * 3), s = size * (0.4 + rnd() * rnd() * 1.8), a0 = rnd() * 6, pts = [];
        for (let j = 0; j < k; j++) { const a = a0 + (j / k) * 6.283 + rnd() * 0.5; pts.push(new THREE.Vector2(Math.cos(a) * s, Math.sin(a) * s * (0.6 + rnd() * 0.5))); }
        const [x, z] = area();
        B.add(m, new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: 0.003 + rnd() * 0.004, bevelEnabled: false }), M(x, 0.003 + rnd() * 0.004, z, -Math.PI / 2 + (rnd() - 0.5) * 0.25, 0, rnd() * 6));
      }
    };
    crumb(26, 0.028, () => [cx + (rnd() - 0.6) * 1.0, cz + 0.12 + (rnd() - 0.5) * 0.9], plastic);
    const plaster = mat({ color: 0x6f675a, roughness: 1 });
    for (let i = 0; i < 90; i++) {
      const s = 0.004 + Math.pow(rnd(), 3) * 0.030, wall = rnd() < 0.55, x = wall ? (rnd() < 0.5 ? -1 : 1) * (0.92 - rnd() * rnd() * 0.3) : cx + (rnd() - 0.5) * 1.1, z = wall ? -0.2 - rnd() * 1.95 : cz + 0.1 + (rnd() - 0.5) * 0.9;
      const g = new THREE.DodecahedronGeometry(s, 0); g.scale(1, 0.55 + rnd() * 0.3, 0.7 + rnd() * 0.5);
      B.add(plaster, g, M(x, s * 0.35, z, rnd() * 6, rnd() * 6, rnd() * 0.6));
    }
    // twigs that came down with the leaves
    const twig = mat({ color: 0x3a2a1c, roughness: 1 });
    for (let i = 0; i < 22; i++) {
      const len = 0.05 + rnd() * 0.16, x = cx + (rnd() - 0.55) * 1.1, z = cz + 0.15 + (rnd() - 0.5) * 1.0, a = rnd() * 6.28, bend = (rnd() - 0.5) * 0.4;
      const p = [0, 0.4, 1].map((t) => new THREE.Vector3(x + Math.cos(a + bend * t) * len * t, 0.007 + rnd() * 0.012, z + Math.sin(a + bend * t) * len * t));
      B.add(twig, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p), 5, 0.0012 + rnd() * 0.0020, 4), null);
    }
  }

  /* ---------------- the newspaper and the badge that date the floor ---------------- */
  {
    const paper = mat({ map: tex(newspaperCanvas(), { aniso: 16 }), color: 0xb3a88f, roughness: 0.95, side: THREE.DoubleSide }, 'bare');
    const g = new THREE.PlaneGeometry(0.42, 0.575, 14, 18), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i), v = p.getY(i);
      p.setZ(i, 0.007 * Math.sin(u * 21 + v * 9) * Math.sin(v * 17 - u * 6) + 0.012 * Math.exp(-((v / 0.03) ** 2)) + Math.pow(Math.max(0, u + v - 0.30), 2) * 1.5 + Math.pow(Math.max(0, -u - v * 0.6 - 0.26), 2) * 1.7);
    }
    g.computeVertexNormals(); g.rotateX(-Math.PI / 2);
    B.add(paper, g, M(-0.10, 0.017, -0.62, 0, 0.34, 0));
    B.add(mat({ map: tex(badgeCanvas(), { aniso: 16 }), roughness: 0.45 }, 'bare'), new THREE.PlaneGeometry(0.086, 0.054).rotateX(-Math.PI / 2), M(-0.46, 0.012, -0.46, 0, -0.5, 0));
    const pts = [];
    for (let k = 0; k <= 14; k++) { const t = k / 14; pts.push(new THREE.Vector3(-0.48 + Math.sin(t * 5) * 0.06 - t * 0.1, 0.007, -0.49 - t * 0.28 + Math.cos(t * 4) * 0.03)); }
    B.add(mat({ color: 0x0f3b3c, roughness: 0.8 }), new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 28, 0.004, 4), null);
  }

  /* ---------------- cobwebs ---------------- */
  {
    const web = mat({ map: tex(webCanvas()), color: 0x8d8b84, transparent: true, depthWrite: false, roughness: 1, side: THREE.DoubleSide }, 'bare');
    /** A sagging sheet between three points: the corner, and an anchor along each wall. */
    const sheet = (c, a, b, sag) => {
      const n = 8, g = new THREE.PlaneGeometry(1, 1, n, n), p = g.attributes.position, uv = g.attributes.uv, A = new THREE.Vector3(...a).sub(c), D = new THREE.Vector3(...b).sub(c);
      for (let i = 0; i < p.count; i++) { const u = uv.getX(i), v = uv.getY(i), k = Math.sin(Math.min(1, u + v) * Math.PI) * sag; p.setXYZ(i, c.x + A.x * u + D.x * v, c.y + A.y * u + D.y * v - k, c.z + A.z * u + D.z * v); }
      g.computeVertexNormals();
      B.add(web, g, null);
    };
    const C = (x, y, z) => new THREE.Vector3(x, y, z);
    sheet(C(-0.93, 2.41, -2.16), [-0.93, 2.02, -1.86], [-0.46, 2.36, -2.16], 0.05);
    sheet(C(-0.93, 2.43, -0.14), [-0.93, 2.40, -0.66], [-0.52, 2.10, -0.13], 0.04);
    sheet(C(0.93, 2.43, -0.14), [0.93, 1.98, -0.30], [0.56, 2.42, -0.14], 0.05);
    sheet(C(0.93, 0.93, -2.16), [0.93, 0.60, -1.96], [0.62, 0.92, -2.09], 0.03);
    sheet(C(-0.93, 0.92, -0.55), [-0.86, 0.92, -0.95], [-0.93, 0.62, -0.60], 0.04);
    sheet(C(-0.34, 2.40, -1.60), [-0.31, 2.13, -1.42], [-0.62, 2.44, -1.66], 0.03);
  }

  B.build(group, 'decay');
  return out;
}
