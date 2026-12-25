import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { woodTextures, brushedTextures, terrazzoTextures, labelTexture, placardTexture, DotMatrix, canvas, toTexture, FONT_DISPLAY, FONT_MONO } from './textures.js';
import { mulberry32 } from '../core/noise.js';
import { createCarLight, receiveCarLight } from './carlight.js';
import { Shaft, WINDOW } from './shaft.js';

// Cab dimensions (metres). Door plane is z = 0, interior extends to +z.
export const CAB = {
  W: 1.9, D: 2.2, H: 2.45,
  wall: 0.1, front: 0.12,
  doorW: 0.9, doorH: 2.1,
};
CAB.halfW = CAB.W / 2;

export const BUTTON_LAYOUT = [
  ['44', '21'],
  ['13', '12'],
  ['9', '7'],
  ['2', 'L'],
  ['-3', 'KEY'],
  ['OPEN', 'CLOSE'],
  ['ALARM', 'PHONE'],
];

function box(parent, w, h, d, mat, x, y, z, opts = {}) {
  const g = opts.round ? new RoundedBoxGeometry(w, h, d, 2, opts.round) : new THREE.BoxGeometry(w, h, d);
  const m = new THREE.Mesh(g, mat);
  m.position.set(x, y, z);
  m.castShadow = opts.cast ?? false;
  m.receiveShadow = opts.receive ?? true;
  if (opts.name) m.name = opts.name;
  parent.add(m);
  return m;
}

/** Outline of a rectangle with rounded corners, for shapes and the holes in them. */
function rounded(path, x0, y0, x1, y1, r) {
  path.moveTo(x0 + r, y0); path.lineTo(x1 - r, y0); path.absarc(x1 - r, y0 + r, r, -Math.PI / 2, 0, false);
  path.lineTo(x1, y1 - r); path.absarc(x1 - r, y1 - r, r, 0, Math.PI / 2, false);
  path.lineTo(x0 + r, y1); path.absarc(x0 + r, y1 - r, r, Math.PI / 2, Math.PI, false);
  path.lineTo(x0, y0 + r); path.absarc(x0 + r, y0 + r, r, Math.PI, Math.PI * 1.5, false);
  return path;
}

/** Pivot group: children are expressed relative to a hinge line. */
function hinge(parent, x, y, z) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

export function buildCab({ decay = 0, seed = 1 } = {}) {
  const rand = mulberry32(seed + 77);
  const { W, D, H, wall, front, doorW, doorH, halfW } = CAB;
  const root = new THREE.Group();
  root.name = decay > 0 ? 'cab-decayed' : 'cab';

  /* ---------- materials ---------- */
  const wood = woodTextures({ decay, seed: seed + 1 });
  const woodMat = new THREE.MeshPhysicalMaterial({
    map: wood.map, roughnessMap: wood.roughnessMap, normalMap: wood.normalMap,
    normalScale: new THREE.Vector2(0.4, 0.4), roughness: 1, clearcoat: decay > 0 ? 0.05 : 0.55, clearcoatRoughness: 0.25,
  });
  // satin graphite-bronze steel for the door wall; bright steel for rails and bezels
  const steelT = brushedTextures({ decay, tone: decay > 0 ? [118, 112, 104] : [186, 174, 158], seed: seed + 2 });
  const steelMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, map: steelT.map, roughnessMap: steelT.roughnessMap, metalness: 1, roughness: 1.55,
    anisotropy: decay > 0 ? 0 : 0.35, anisotropyRotation: Math.PI / 2,
  });
  const doorMat = steelMat.clone(); // the leaves hang right under the lamp: a darker finish keeps them from glaring beside the windows
  if (decay === 0) { doorMat.color.setHex(0x96918a); doorMat.roughness = 1.4; }
  const railT = brushedTextures({ decay, tone: [210, 210, 214], seed: seed + 5 });
  const railMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: railT.map, roughnessMap: railT.roughnessMap, metalness: 1, roughness: 1.2 });
  const brassT = brushedTextures({ decay, tone: [214, 172, 112], seed: seed + 3 });
  const brassMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, map: brassT.map, roughnessMap: brassT.roughnessMap, metalness: 1, roughness: 0.9,
  });
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x1a1a1c, metalness: 0.6, roughness: 0.45 });
  const blackMat = new THREE.MeshStandardMaterial({ color: 0x0b0b0c, metalness: 0.2, roughness: 0.6 });
  const shellMat = new THREE.MeshStandardMaterial({ color: decay > 0 ? 0x3a352e : 0x2c2e31, metalness: 0.7, roughness: 0.55 });
  const terr = terrazzoTextures({ decay, seed: seed + 4 });
  terr.map.repeat.set(1.2, 1.4); terr.roughnessMap.repeat.set(1.2, 1.4);
  const floorMat = new THREE.MeshPhysicalMaterial({ map: terr.map, roughnessMap: terr.roughnessMap, roughness: 1, clearcoat: decay > 0 ? 0 : 0.35, clearcoatRoughness: 0.3 });
  const ceilingMat = new THREE.MeshStandardMaterial(decay > 0 ? { color: 0x25221e, roughness: 0.85, metalness: 0.1 } : { color: 0x8a7660, roughness: 0.32, metalness: 1 });
  // warm light in the gaps between the veneer panels (just brass, once the lamps have died)
  const revealMat = decay > 0 ? brassMat : new THREE.MeshStandardMaterial({ color: 0x000000, emissive: new THREE.Color(1.0, 0.66, 0.36), emissiveIntensity: 1.7, roughness: 1 });
  const mirrorMat = new THREE.MeshPhysicalMaterial({ color: decay > 0 ? 0x4a4038 : 0x9a8670, metalness: 1, roughness: decay > 0 ? 0.42 : 0.07 });
  const diffuserMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: new THREE.Color(1.0, 0.86, 0.68), emissiveIntensity: decay > 0 ? 0.0 : 2.4, roughness: 1 });
  const downlightMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: new THREE.Color(1.0, 0.85, 0.65), emissiveIntensity: decay > 0 ? 0 : 6, roughness: 1 });

  const mats = { woodMat, steelMat, doorMat, railMat, brassMat, darkMetal, blackMat, shellMat, floorMat, ceilingMat, mirrorMat, diffuserMat, downlightMat, revealMat };

  /* ---------- the shaft outside, and the light that comes in from it ---------- */
  const carLight = createCarLight(), shaft = new Shaft(carLight);

  /* ---------- floor (static) ---------- */
  const floor = new THREE.Group();
  root.add(floor);
  box(floor, W + wall * 2, 0.08, D + 0.02, shellMat, 0, -0.04 - 0.005, D / 2, { receive: true });
  const floorTop = new THREE.Mesh(new THREE.PlaneGeometry(W, D - front), floorMat);
  floorTop.rotation.x = -Math.PI / 2;
  floorTop.position.set(0, 0.001, front + (D - front) / 2);
  floorTop.receiveShadow = true;
  floor.add(floorTop);
  // brass inlay border
  const inl = 0.012, inset = 0.09;
  box(floor, W - inset * 2, 0.003, inl, brassMat, 0, 0.002, front + inset);
  box(floor, W - inset * 2, 0.003, inl, brassMat, 0, 0.002, D - inset);
  box(floor, inl, 0.003, D - front - inset * 2, brassMat, -halfW + inset, 0.002, front + (D - front) / 2);
  box(floor, inl, 0.003, D - front - inset * 2, brassMat, halfW - inset, 0.002, front + (D - front) / 2);
  // threshold sill (grooved aluminium)
  const sill = new THREE.Group();
  floor.add(sill);
  box(sill, doorW + 0.04, 0.012, front, steelMat, 0, 0.006 - 0.004, front / 2);
  for (let i = 0; i < 3; i++) box(sill, doorW + 0.04, 0.004, 0.006, darkMetal, 0, 0.0085, 0.025 + i * 0.03);

  /* ---------- walls (hinged for the unfold) ---------- */
  const walls = {};
  const innerH = H;

  // Helper that lays out the wood panels of a side wall in local coords where the wall's
  // interior face is +X, hinge at the bottom outer edge.
  function sideWall(sign) {
    const hg = hinge(root, sign * (halfW + wall), 0, 0);
    // all children in hinge-local space: interior face at x = -sign*wall
    const g = new THREE.Group();
    hg.add(g);
    const fx = -sign * wall; // interior face x
    // structural shell
    box(g, wall, innerH, D, shellMat, -sign * wall / 2, innerH / 2, D / 2);
    // exterior ribs
    for (let i = 0; i < 4; i++) box(g, 0.03, innerH - 0.1, 0.06, darkMetal, sign * 0.012, innerH / 2, 0.3 + i * 0.55);
    // wood panels with brass reveals
    const panelZ0 = front + 0.02, panelZ1 = D - 0.02, n = 3;
    const pw = (panelZ1 - panelZ0) / n;
    for (let i = 0; i < n; i++) {
      const zc = panelZ0 + pw * (i + 0.5);
      const p = box(g, 0.018, innerH - 0.28, pw - 0.012, woodMat, fx - sign * 0.009, 0.14 + (innerH - 0.28) / 2 + 0.02, zc);
      p.castShadow = false;
      // reveal (shadow gap) behind
      box(g, 0.004, innerH - 0.28, 0.012, revealMat, fx - sign * 0.004, 0.16 + (innerH - 0.28) / 2, panelZ0 + pw * i);
    }
    // skirting (black) and crown (brass)
    box(g, 0.02, 0.14, D - front, blackMat, fx - sign * 0.01, 0.07, front + (D - front) / 2);
    box(g, 0.02, 0.05, D - front, brassMat, fx - sign * 0.01, innerH - 0.12, front + (D - front) / 2);
    // handrail
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, D - front - 0.36, 24), railMat);
    rail.rotation.x = Math.PI / 2;
    rail.position.set(fx - sign * 0.075, 0.92, front + (D - front) / 2 + 0.05);
    rail.castShadow = true;
    g.add(rail);
    for (const z of [front + 0.28, D - 0.14]) {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.075, 12), railMat);
      b.rotation.z = Math.PI / 2;
      b.position.set(fx - sign * 0.038, 0.92, z);
      g.add(b);
    }
    return hg;
  }
  walls.left = sideWall(-1);
  walls.right = sideWall(1);

  // back wall: hinge along bottom edge at z = D + wall
  {
    const hg = hinge(root, 0, 0, D + wall);
    const g = new THREE.Group();
    hg.add(g);
    const fz = -wall; // interior face z (local)
    box(g, W + wall * 2, innerH, wall, shellMat, 0, innerH / 2, -wall / 2);
    for (let i = 0; i < 4; i++) box(g, 0.06, innerH - 0.1, 0.03, darkMetal, -0.7 + i * 0.47, innerH / 2, 0.012);
    // lower wood
    box(g, W - 0.04, 0.78, 0.018, woodMat, 0, 0.14 + 0.39 + 0.02, fz - 0.009);
    box(g, W, 0.14, 0.02, blackMat, 0, 0.07, fz - 0.01);
    // mirror upper with brass frame
    const mH = innerH - 0.12 - 0.97 - 0.06, mY = 0.97 + mH / 2 + 0.02;
    const mirror = box(g, W - 0.16, mH, 0.01, mirrorMat, 0, mY, fz - 0.012);
    mirror.name = 'mirror';
    mirror.userData.size = [W - 0.16, mH];
    if (decay === 0) {
      // smoked-bronze tint laid over the live reflection (the mirror itself is a portal, see main.js)
      const tint = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.16, mH), new THREE.MeshBasicMaterial({ color: 0x3a2c1c, transparent: true, opacity: 0.24, depthWrite: false }));
      tint.position.set(0, mY, fz - 0.0195);
      tint.rotation.y = Math.PI;
      tint.name = 'mirror-tint';
      g.add(tint);
    }
    box(g, W - 0.12, 0.02, 0.022, brassMat, 0, mY + mH / 2 + 0.01, fz - 0.011);
    box(g, W - 0.12, 0.02, 0.022, brassMat, 0, mY - mH / 2 - 0.01, fz - 0.011);
    box(g, 0.02, mH + 0.04, 0.022, brassMat, -(W - 0.14) / 2, mY, fz - 0.011);
    box(g, 0.02, mH + 0.04, 0.022, brassMat, (W - 0.14) / 2, mY, fz - 0.011);
    box(g, W, 0.05, 0.02, brassMat, 0, innerH - 0.12, fz - 0.01);
    // handrail
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, W - 0.36, 24), railMat);
    rail.rotation.z = Math.PI / 2;
    rail.position.set(0, 0.92, fz - 0.075);
    rail.castShadow = true;
    g.add(rail);
    for (const x of [-(W / 2 - 0.22), W / 2 - 0.22]) {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.075, 12), railMat);
      b.rotation.x = Math.PI / 2;
      b.position.set(x, 0.92, fz - 0.038);
      g.add(b);
    }
    if (decay > 0) {
      // graffiti + crack overlay on the mirror
      const c = canvas(1024, 512), ctx = c.getContext('2d');
      ctx.strokeStyle = 'rgba(230,230,230,0.55)'; ctx.lineWidth = 2;
      const cx = 640, cy = 210;
      for (let i = 0; i < 14; i++) {
        let x = cx, y = cy; const a = (i / 14) * Math.PI * 2 + rand() * 0.3;
        ctx.beginPath(); ctx.moveTo(x, y);
        for (let k = 0; k < 6; k++) { x += Math.cos(a + (rand() - 0.5) * 0.6) * (30 + rand() * 50); y += Math.sin(a + (rand() - 0.5) * 0.6) * (20 + rand() * 40); ctx.lineTo(x, y); }
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(180,30,24,0.82)';
      ctx.font = `700 92px ${FONT_DISPLAY}`;
      ctx.save(); ctx.translate(120, 360); ctx.rotate(-0.08);
      ctx.fillText('WHICH FLOOR', 0, 0);
      ctx.font = `700 64px ${FONT_DISPLAY}`;
      ctx.fillText('IS THE REAL ONE?', 20, 86);
      ctx.restore();
      const overlay = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.16, mH), new THREE.MeshBasicMaterial({ map: toTexture(c), transparent: true, depthWrite: false }));
      overlay.rotation.y = Math.PI;
      overlay.position.set(0, mY, fz - 0.019);
      g.add(overlay);
    }
    walls.back = hg;
  }

  // front wall: hinge along bottom edge at z = 0 (falls toward -z)
  const doors = {};
  let panel, display;
  {
    const hg = hinge(root, 0, 0, 0);
    const g = new THREE.Group();
    hg.add(g);
    const secW = (W - doorW) / 2; // width of each side section
    const sideX = doorW / 2 + secW / 2;
    // outer skin and inner skin (door pocket between)
    for (const s of [-1, 1]) {
      box(g, secW + wall, innerH, 0.03, shellMat, s * (sideX + wall / 2), innerH / 2, 0.015);
      const inner = box(g, secW, doorH - 0.14, 0.03, steelMat, s * sideX, 0.14 + (doorH - 0.14) / 2, front - 0.015); // up to the header, which has the same face
      inner.name = s < 0 ? 'front-left' : 'front-right';
      box(g, secW, 0.14, 0.03, blackMat, s * sideX, 0.07, front - 0.015);
      // jamb return (brushed steel edge of opening)
      box(g, 0.02, doorH, front, darkMetal, s * (doorW / 2 + 0.01), doorH / 2, front / 2);
    }
    // header
    box(g, W + wall * 2, innerH - doorH, 0.03, shellMat, 0, doorH + (innerH - doorH) / 2, 0.015);
    box(g, W, innerH - doorH, 0.03, steelMat, 0, doorH + (innerH - doorH) / 2, front - 0.015);
    box(g, doorW + 0.04, 0.02, front, darkMetal, 0, doorH + 0.01, front / 2);
    box(g, W, 0.05, 0.02, brassMat, 0, innerH - 0.12, front + 0.0);

    // car doors (slide into the pockets)
    const dw = doorW / 2 + 0.012;
    for (const s of [-1, 1]) {
      const dg = new THREE.Group();
      g.add(dg);
      dg.userData.closedX = s * dw / 2 - s * 0.006;
      dg.userData.openX = s * (doorW / 2 + dw / 2 - 0.01);
      // a tall window in each leaf: a hole in the steel, a brass bead round it, and wired glass in a black gasket
      const wx = [s * WINDOW.x0, s * WINDOW.x1].map((x) => x - dg.userData.closedX).sort((a, b) => a - b), wy = [WINDOW.y0, WINDOW.y1];
      const shape = rounded(new THREE.Shape(), -dw / 2 + 0.003, 0.003, dw / 2 - 0.003, doorH - 0.008, 0.002);
      shape.holes.push(rounded(new THREE.Path(), wx[0], wy[0], wx[1], wy[1], 0.022));
      const steel = new THREE.ExtrudeGeometry(shape, { depth: 0.024, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.002, bevelSegments: 2, curveSegments: 6 }).translate(0, 0.003, -0.012);
      const uv = steel.attributes.uv, at = steel.attributes.position;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (at.getX(i) + at.getZ(i)) / dw + 0.5, (at.getY(i) + at.getZ(i)) / doorH); // depth counts too, or the edges have no grain direction and shine white
      const leaf = new THREE.Mesh(steel, doorMat);
      leaf.castShadow = leaf.receiveShadow = true;
      dg.add(leaf);
      const ring = (grow, wide, depth, mat) => {
        const o = rounded(new THREE.Shape(), wx[0] - grow - wide, wy[0] - grow - wide, wx[1] + grow + wide, wy[1] + grow + wide, 0.022 + grow + wide);
        o.holes.push(rounded(new THREE.Path(), wx[0] - grow, wy[0] - grow, wx[1] + grow, wy[1] + grow, 0.022 + grow));
        const m = new THREE.Mesh(new THREE.ExtrudeGeometry(o, { depth, bevelEnabled: true, bevelSize: 0.0015, bevelThickness: 0.0015, bevelSegments: 2, curveSegments: 6 }), mat);
        m.receiveShadow = true; dg.add(m); return m;
      };
      ring(-0.0005, 0.012, 0.002, brassMat).position.z = 0.0125;
      ring(-0.006, 0.006, 0.003, blackMat).position.z = 0.0005;
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(wx[1] - wx[0], wy[1] - wy[0]), shaft.material);
      pane.position.set((wx[0] + wx[1]) / 2, (wy[0] + wy[1]) / 2, 0);
      pane.name = 'window';
      dg.add(pane); dg.userData.pane = pane; shaft.panes.push(pane);
      // rubber along the edge where the leaves meet
      box(dg, 0.006, doorH - 0.01, 0.03, blackMat, -s * (dw / 2 - 0.003), doorH / 2, 0);
      dg.position.set(dg.userData.closedX, 0, front / 2);
      doors[s < 0 ? 'left' : 'right'] = dg;
    }

    // ----- button panel -----
    panel = buildPanel({ decay, mats, rand });
    panel.group.position.set(sideX, 1.22, front + 0.004);
    g.add(panel.group);

    // ----- floor indicator -----
    display = buildDisplay({ decay, mats });
    display.group.position.set(0, doorH + (innerH - 0.12 - doorH) / 2 + 0.005, front + 0.002);
    g.add(display.group);

    // capacity plate under the panel
    const capTex = placardTexture([
      { text: 'HALCYON LIFT CO.', size: 0.13, weight: 800, tracking: 6 },
      { text: 'CAR Nº ∞  ·  4 PERSONS  ·  320 KG', size: 0.075, weight: 600, mono: true, alpha: 0.8, gap: 0.2 },
    ], { w: 1024, h: 256, bg: '#121212', fg: '#cdb486', decay });
    const cap = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.065), new THREE.MeshStandardMaterial({ map: capTex, metalness: 0.5, roughness: 0.4 }));
    cap.position.set(sideX, 0.74, front + 0.003);
    g.add(cap);

    walls.front = hg;
  }

  /* ---------- ceiling (two flaps hinged on the side walls' top edges) ---------- */
  const ceiling = {};
  for (const s of [-1, 1]) {
    const wallHg = s < 0 ? walls.left : walls.right;
    const hg = new THREE.Group();
    hg.position.set(0, innerH, 0); // relative to the side wall hinge
    wallHg.children[0].add(hg);
    const g = new THREE.Group();
    hg.add(g);
    // flap spans from the wall (x=-s*wall) to the cab centre (x=-s*(halfW+wall))
    const span = halfW + wall;
    const cx = -s * (span / 2);
    box(g, span, 0.06, D + wall, ceilingMat, cx, 0.03, (D + wall) / 2 - wall / 2);
    // diffuser half
    const diff = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 1.1), diffuserMat);
    diff.rotation.x = Math.PI / 2;
    diff.position.set(-s * (span - 0.31), -0.002, front + (D - front) / 2);
    diff.name = 'diffuser';
    g.add(diff);
    // diffuser frame
    box(g, 0.012, 0.012, 1.12, brassMat, -s * (span - 0.625), -0.004, front + (D - front) / 2);
    // downlights
    for (const z of [front + 0.28, D - 0.28]) {
      const dl = new THREE.Mesh(new THREE.CircleGeometry(0.035, 24), downlightMat);
      dl.rotation.x = Math.PI / 2;
      dl.position.set(-s * (span - 0.42), -0.003, z);
      g.add(dl);
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.035, 0.045, 32), brassMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(-s * (span - 0.42), -0.0035, z);
      g.add(ring);
    }
    ceiling[s < 0 ? 'left' : 'right'] = hg;
  }

  // CCTV dome in the back-right corner
  {
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.05, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: 0x050505, roughness: 0.05, metalness: 0, transmission: 0, clearcoat: 1 }));
    dome.rotation.x = Math.PI;
    // placed on the right ceiling flap so it unfolds with it
    dome.position.set(-0.12, -0.005, D - 0.15);
    ceiling.right.children[0].add(dome);
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.005, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff2a1a }));
    led.position.set(-0.12, -0.02, D - 0.18);
    led.name = 'cctv-led';
    ceiling.right.children[0].add(led);
  }

  // certificate on the left wall
  {
    const certTex = placardTexture(decay > 0 ? [
      { text: 'CERTIFICATE OF OPERATION', size: 0.07, weight: 800, tracking: 4 },
      { text: 'HALCYON LIFT CO.', size: 0.05, weight: 600, alpha: 0.7 },
      { text: 'EXPIRED', size: 0.16, weight: 900, gap: 0.2 },
      { text: 'LAST INSPECTION  14 · III · 1987', size: 0.045, mono: true, alpha: 0.6, gap: 0.16 },
    ] : [
      { text: 'CERTIFICATE OF OPERATION', size: 0.07, weight: 800, tracking: 4 },
      { text: 'HALCYON LIFT CO.  ·  CAR Nº ∞', size: 0.05, weight: 600, alpha: 0.7 },
      { text: 'Valid for all floors,', size: 0.065, weight: 500, gap: 0.12 },
      { text: 'including those that do not exist.', size: 0.065, weight: 500, gap: 0.16 },
      { text: 'INSPECTOR  ________  Nº 0013', size: 0.04, mono: true, alpha: 0.55 },
    ], { w: 800, h: 1000, bg: '#efe9dc', fg: '#2a2620', decay: decay * 0.9 });
    const frame = new THREE.Group();
    box(frame, 0.012, 0.37, 0.3, blackMat, 0, 0, 0);
    const paper = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.3), new THREE.MeshStandardMaterial({ map: certTex, roughness: 0.6 }));
    paper.rotation.y = Math.PI / 2;
    paper.position.x = 0.0065;
    frame.add(paper);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.35), new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.12, depthWrite: false }));
    glass.rotation.y = Math.PI / 2;
    glass.position.x = 0.0075;
    frame.add(glass);
    // left hinge-local space: the interior face sits at x = +wall
    frame.position.set(wall + 0.026, 1.5, 1.35);
    if (decay > 0) frame.rotation.x = 0.12; // hangs crooked
    walls.left.children[0].add(frame);
  }

  /* ---------- lights ---------- */
  const lights = new THREE.Group();
  root.add(lights);
  const key = new THREE.PointLight(0xffd8a8, decay > 0 ? 0 : 2.2, 6, 2);
  key.position.set(0, innerH - 0.25, 1.2);
  key.castShadow = decay === 0;
  key.shadow.mapSize.set(512, 512);
  key.shadow.bias = -0.002;
  key.shadow.radius = 4;
  lights.add(key);
  const fill = new THREE.PointLight(0xffe2c0, decay > 0 ? 0 : 1.1, 5, 2);
  fill.position.set(0, 1.3, 1.9);
  lights.add(fill);
  // decayed: a single dying fluorescent tube
  let tube = null, tubeLight = null;
  if (decay > 0) {
    tubeLight = new THREE.PointLight(0xc8e6ff, 1.2, 5, 2);
    tubeLight.position.set(0.3, innerH - 0.3, 1.0);
    lights.add(tubeLight);
    tube = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.9, 12), new THREE.MeshStandardMaterial({ color: 0x000000, emissive: new THREE.Color(0.8, 0.92, 1.0), emissiveIntensity: 3 }));
    tube.rotation.x = Math.PI / 2;
    tube.rotation.z = 0.18;
    tube.position.set(0.3, innerH - 0.12, 1.0);
    root.add(tube);
    addDecayDressing(root, { rand, mats });
  }

  root.traverse((o) => { if (o.isMesh && o.material !== shaft.material) receiveCarLight(o.material, carLight); });

  /* ---------- api ---------- */
  const api = {
    root, walls, ceiling, doors, panel, display, lights: { key, fill, tubeLight }, mats, tube, shaft, carLight,
    doorOpen: 0,
    setDoors(t) {
      api.doorOpen = t;
      const e = t; // already eased by caller
      for (const d of [doors.left, doors.right]) { d.position.x = THREE.MathUtils.lerp(d.userData.closedX, d.userData.openX, e); d.userData.pane.visible = e < 0.999; } // wide open, the glass is inside the wall
    },
    grid: null, // bounced light (core/gi.js), set by whoever puts the car in a world
    level: 1, bounce: 1,
    /** How much of the lamps' light the walls throw back: less as they fold away. */
    setBounce(b) { api.bounce = b; if (api.grid) api.grid.level = api.level * b; },
    setLightLevel(k) {
      api.level = k;
      api.setBounce(api.bounce);
      key.intensity = 3.4 * k; fill.intensity = 1.5 * k;
      revealMat.emissiveIntensity = 1.7 * k;
      diffuserMat.emissiveIntensity = 1.5 * k; downlightMat.emissiveIntensity = 6 * k;
    },
    /** 0 = assembled, 1 = fully unfolded flat. Staged: ceiling flaps, then walls. */
    unfold: 0,
    setUnfold(u) {
      api.unfold = u;
      const cu = THREE.MathUtils.smoothstep(u, 0, 0.35);
      const wu = THREE.MathUtils.smoothstep(u, 0.2, 1.0);
      const ease = (x) => 1 - Math.pow(1 - x, 3);
      // lids swing up until they continue the wall plane, so the cab lies flat as a net
      ceiling.left.rotation.z = ease(cu) * Math.PI / 2;
      ceiling.right.rotation.z = -ease(cu) * Math.PI / 2;
      const a = ease(wu) * Math.PI / 2;
      walls.left.rotation.z = a;
      walls.right.rotation.z = -a;
      walls.back.rotation.x = a;
      walls.front.rotation.x = -a;
    },
  };
  return api;
}

/* ------------------------------------------------------------------ */

/** Numbers for floors; drawn symbols for the rest, so they look the same on every device. */
function buttonTexture(id) {
  const icon = {
    OPEN: ['M46 48 16 128l30 80z', 'M210 48l30 80-30 80z', 'M112 40h32v176h-32z'],
    CLOSE: ['M20 48l64 80-64 80z', 'M236 48l-64 80 64 80z', 'M112 40h32v176h-32z'],
    ALARM: ['M128 30c-42 0-66 32-66 74v48l-22 32h176l-22-32v-48c0-42-24-74-66-74z', 'M100 198h56a28 28 0 0 1-56 0z'],
    PHONE: ['M84 34 48 48c-14 6-18 20-14 36 18 70 68 120 138 138 16 4 30 0 36-14l14-36-52-32-24 24c-28-12-42-26-54-54l24-24z'],
  }[id];
  if (!icon) return labelTexture(id, { size: 256, fontScale: id.length > 1 ? 0.68 : 0.82, color: '#ffffff', weight: 800 });
  const c = canvas(256, 256), ctx = c.getContext('2d');
  ctx.translate(38, 38); ctx.scale(0.7, 0.7);
  ctx.fillStyle = '#ffffff';
  for (const d of icon) ctx.fill(new Path2D(d));
  return toTexture(c);
}

function buildPanel({ decay, mats, rand }) {
  const group = new THREE.Group();
  const plateW = 0.3, plateH = 0.76;
  const plate = new THREE.Mesh(new RoundedBoxGeometry(plateW, plateH, 0.012, 2, 0.004), mats.brassMat);
  plate.position.z = 0.006;
  group.add(plate);
  // black glass inlay
  const inlay = new THREE.Mesh(new THREE.PlaneGeometry(plateW - 0.04, plateH - 0.04), new THREE.MeshPhysicalMaterial({ color: 0x050506, roughness: 0.12, metalness: 0.2, clearcoat: 1 }));
  inlay.position.z = 0.0125;
  group.add(inlay);

  const buttons = {};
  const colX = [-0.062, 0.062];
  const rowY0 = 0.285, rowStep = -0.092;
  const capGeo = new THREE.CylinderGeometry(0.033, 0.033, 0.012, 48);
  capGeo.rotateX(Math.PI / 2);
  const bezelGeo = new THREE.TorusGeometry(0.0385, 0.004, 12, 48);
  const ringGeo = new THREE.RingGeometry(0.0338, 0.0378, 48);
  const labelGeo = new THREE.PlaneGeometry(0.056, 0.056);

  BUTTON_LAYOUT.forEach((row, ri) => {
    row.forEach((id, ci) => {
      const x = colX[ci], y = rowY0 + ri * rowStep;
      if (id === 'KEY') {
        // decorative fire-service key switch
        const k = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.01, 32), mats.brassMat);
        k.rotation.x = Math.PI / 2; k.position.set(x, y + 0.004, 0.016); group.add(k);
        const slot = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.016, 0.004), mats.blackMat);
        slot.position.set(x, y + 0.004, 0.022); slot.rotation.z = 0.5; group.add(slot);
        const t = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.016), new THREE.MeshBasicMaterial({ map: labelTexture('SERVICE', { size: 256, fontScale: 0.22, color: '#bdb6a8', weight: 700 }), transparent: true, depthWrite: false }));
        t.scale.set(1, 3.6, 1); t.scale.y = 1;
        t.geometry = new THREE.PlaneGeometry(0.07, 0.07);
        t.position.set(x, y - 0.034, 0.0128); group.add(t);
        return;
      }
      const g = new THREE.Group();
      g.position.set(x, y, 0.012);
      group.add(g);
      const bezel = new THREE.Mesh(bezelGeo, mats.railMat);
      g.add(bezel);
      const ringMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: new THREE.Color(1.0, 0.78, 0.5), emissiveIntensity: 0.0, roughness: 1, toneMapped: true });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.z = 0.002;
      g.add(ring);
      // pale enamel caps with black numbers: readable from the doors and in every floor's light
      const capMat = decay > 0
        ? new THREE.MeshPhysicalMaterial({ color: 0x6b665d, metalness: 1, roughness: 0.7 })
        : new THREE.MeshPhysicalMaterial({ color: 0xf2eee6, metalness: 0, roughness: 0.55, emissive: new THREE.Color(1.0, 0.62, 0.2), emissiveIntensity: 0 });
      const cap = new THREE.Mesh(capGeo, capMat);
      cap.position.z = 0.006;
      g.add(cap);
      const labelMat = new THREE.MeshStandardMaterial({
        map: buttonTexture(id), transparent: true, depthWrite: false, color: decay > 0 ? 0x2a2723 : 0x000000, roughness: 0.9,
      });
      const label = new THREE.Mesh(labelGeo, labelMat);
      label.position.z = 0.0122;
      g.add(label);
      // hit target slightly larger than the cap
      const hit = new THREE.Mesh(new THREE.CircleGeometry(0.045, 20), new THREE.MeshBasicMaterial({ visible: false }));
      hit.position.z = 0.014;
      g.add(hit);
      const special = id === 'ALARM' || id === 'ALARM';
      buttons[id] = { id, group: g, cap, capMat, ring, ringMat, label, hit, lit: 0, target: 0, press: 0, hidden: false, special };
    });
  });

  // Braille-ish dots beside the numbers (detail)
  const dotGeo = new THREE.SphereGeometry(0.0012, 6, 4);
  for (const b of Object.values(buttons)) {
    for (let i = 0; i < 3; i++) {
      const d = new THREE.Mesh(dotGeo, mats.steelMat);
      d.position.set(b.group.position.x + (b.group.position.x < 0 ? -0.052 : 0.052), b.group.position.y + 0.008 - i * 0.006, 0.0135);
      group.add(d);
    }
  }

  const api = {
    group, buttons,
    setLit(id, on) { const b = buttons[id]; if (b) b.target = on ? 1 : 0; },
    press(id) { const b = buttons[id]; if (b) b.press = 1; },
    update(dt, t, flicker = 1) {
      for (const b of Object.values(buttons)) {
        b.lit += (b.target - b.lit) * (1 - Math.exp(-dt * 14));
        b.press = Math.max(0, b.press - dt * 5);
        const e = b.lit * flicker;
        b.ringMat.emissiveIntensity = e * 5.0 + (b.hover ? 0.6 : 0);
        b.capMat.emissiveIntensity = decay > 0 ? 0 : e * 0.9;
        b.cap.position.z = 0.006 - Math.sin(Math.min(1, b.press) * Math.PI) * 0.004;
        b.label.position.z = b.cap.position.z + 0.0062;
      }
    },
  };
  return api;
}

function buildDisplay({ decay, mats }) {
  const group = new THREE.Group();
  const w = 0.62, h = 0.17;
  const bezel = new THREE.Mesh(new RoundedBoxGeometry(w + 0.03, h + 0.03, 0.014, 2, 0.004), mats.blackMat);
  bezel.position.z = 0.007;
  group.add(bezel);
  const dm = new DotMatrix({ cols: 120, rows: 30, dot: 8, on: decay > 0 ? '#5a3a14' : '#ffb547' });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({
    map: dm.texture, color: new THREE.Color().setScalar(decay > 0 ? 0.25 : 2.2), // unlit, so the ceiling light can't wash it out
  }));
  screen.position.z = 0.0145;
  group.add(screen);

  const state = { floor: 'L', dir: 0, name: '', mode: 'normal', glitch: 0 };
  function render(t) {
    const arrowPhase = Math.floor(t * 3) % 3;
    const key = `${state.floor}|${state.dir}|${arrowPhase}|${state.name}|${state.mode}|${state.glitch > 0 ? Math.floor(t * 20) : 0}`;
    dm.draw(key, (ctx, cols, rows) => {
      if (state.mode === 'off') return;
      // arrow (animated chevrons)
      if (state.dir !== 0) {
        ctx.save();
        ctx.translate(10, rows / 2);
        if (state.dir < 0) ctx.scale(1, -1);
        for (let i = 0; i < 2; i++) {
          const yy = 6 - ((arrowPhase + i * 1.5) % 3) * 4;
          ctx.beginPath();
          ctx.moveTo(-7, yy + 4); ctx.lineTo(0, yy - 3); ctx.lineTo(7, yy + 4); ctx.lineTo(7, yy + 7); ctx.lineTo(0, yy); ctx.lineTo(-7, yy + 7);
          ctx.closePath(); ctx.fill();
        }
        ctx.restore();
      }
      // floor number, big
      ctx.font = `800 26px ${FONT_DISPLAY}`;
      ctx.textAlign = 'center';
      let f = state.floor;
      if (state.glitch > 0) {
        const opts = ['13', '1̷3', '∞', '??', 'ERR', '12', '-0', '⌀'];
        f = opts[Math.floor(Math.random() * opts.length)];
      }
      ctx.fillText(f, 36, 26);
      if (state.name) {
        // the whole name at once, on as many lines as it needs
        ctx.textAlign = 'left';
        const x = 58, avail = cols - x - 1;
        for (let size = 13; size >= 7; size--) {
          ctx.font = `800 ${size}px ${FONT_DISPLAY}`;
          const lines = [];
          for (const word of state.name.split(' ')) {
            const joined = lines.length ? `${lines[lines.length - 1]} ${word}` : word;
            if (lines.length && ctx.measureText(joined).width <= avail) lines[lines.length - 1] = joined; else lines.push(word);
          }
          const step = size * 0.92;
          if (size > 7 && (lines.length * step > rows - 2 || lines.some((l) => ctx.measureText(l).width > avail))) continue;
          lines.forEach((l, i) => ctx.fillText(l, x, rows / 2 + size * 0.36 + (i - (lines.length - 1) / 2) * step));
          break;
        }
      }
    });
  }
  return {
    group, state, dm,
    set(o) { Object.assign(state, o); },
    update(dt, t) { render(t); },
  };
}

/* decayed dressing: debris, vines, puddle, dust */
function addDecayDressing(root, { rand, mats }) {
  const { W, D, H } = CAB;
  const g = new THREE.Group();
  root.add(g);
  // papers & debris
  const paperMat = new THREE.MeshStandardMaterial({ color: 0xb8ad94, roughness: 0.95, side: THREE.DoubleSide });
  for (let i = 0; i < 26; i++) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.14 + rand() * 0.1, 0.2 + rand() * 0.08), paperMat);
    p.rotation.set(-Math.PI / 2 + (rand() - 0.5) * 0.3, 0, rand() * 6.28);
    p.position.set((rand() - 0.5) * (W - 0.3), 0.004 + i * 0.0006, 0.4 + rand() * (D - 0.6));
    p.receiveShadow = true;
    g.add(p);
  }
  // fallen ceiling tile + chunks
  const tile = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.02, 0.5), mats.ceilingMat);
  tile.position.set(-0.35, 0.03, 1.5); tile.rotation.set(0.12, 0.6, 0.18);
  g.add(tile);
  const rubbleMat = new THREE.MeshStandardMaterial({ color: 0x5c564c, roughness: 1 });
  for (let i = 0; i < 40; i++) {
    const s = 0.01 + rand() * 0.04;
    const r = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), rubbleMat);
    r.position.set(-0.35 + (rand() - 0.5) * 0.9, s * 0.6, 1.5 + (rand() - 0.5) * 0.8);
    r.rotation.set(rand() * 6, rand() * 6, rand() * 6);
    g.add(r);
  }
  // hanging cables from the ceiling hole
  const cableMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.6 });
  for (let i = 0; i < 4; i++) {
    const x0 = -0.5 + rand() * 0.3, z0 = 1.3 + rand() * 0.4, len = 0.4 + rand() * 0.7;
    const pts = [];
    for (let k = 0; k <= 8; k++) { const t = k / 8; pts.push(new THREE.Vector3(x0 + Math.sin(t * 3 + i) * 0.05, H - t * len, z0 + t * 0.08)); }
    const c = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.006, 6), cableMat);
    c.name = 'cable';
    g.add(c);
  }
  // vines creeping in from the corners
  const vineMat = new THREE.MeshStandardMaterial({ color: 0x2c3a1c, roughness: 0.9 });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x3f5a22, roughness: 0.8, side: THREE.DoubleSide });
  const leafGeo = new THREE.CircleGeometry(0.03, 6); leafGeo.scale(1, 1.6, 1);
  const leafInst = new THREE.InstancedMesh(leafGeo, leafMat, 420);
  let li = 0;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), pos = new THREE.Vector3();
  const corners = [[-W / 2 + 0.02, D - 0.02], [W / 2 - 0.02, D - 0.02], [-W / 2 + 0.02, 0.14]];
  corners.forEach(([cx, cz], ci) => {
    for (let v = 0; v < 3; v++) {
      const pts = [];
      let x = cx, z = cz, y = 0;
      const top = 1.2 + rand() * 1.2;
      for (let k = 0; k <= 12; k++) {
        y = (k / 12) * top;
        x = cx + Math.sin(k * 0.8 + v * 2 + ci) * 0.06 * (cx > 0 ? -1 : 1);
        z = cz + Math.cos(k * 0.7 + v) * 0.06 * (cz > 1 ? -1 : 1);
        pts.push(new THREE.Vector3(x, y, z));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 40, 0.006, 5), vineMat));
      for (let k = 0; k < 40 && li < 420; k++) {
        curve.getPointAt(rand(), pos);
        e.set(rand() * 6.28, rand() * 6.28, rand() * 6.28); q.setFromEuler(e);
        const sc = 0.6 + rand() * 0.9; s.set(sc, sc, sc);
        m4.compose(pos, q, s); leafInst.setMatrixAt(li++, m4);
      }
    }
  });
  leafInst.count = li;
  g.add(leafInst);
}
