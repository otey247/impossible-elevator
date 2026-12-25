import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mulberry32 } from '../../core/noise.js';
import { solarTextures, decalTexture, windowTexture, wearTexture, DECAL } from './textures.js';

/*
 * What the station is made of: materials, and a `Kit` that collects parts by material and merges them,
 * so that thousands of pieces are drawn in a dozen calls. Texture coordinates are in metres.
 */

export const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const Y = V3(0, 1, 0);
export function M(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  return new THREE.Matrix4().compose(V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V3(sx, sy, sz));
}
/** A frame at `p` whose +Y runs along `dir`. */
export const along = (p, dir) => new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromUnitVectors(Y, dir.clone().normalize()), V3(1, 1, 1));

/** Normals packed in red and green; blue is the tone of the surface: dirt, seams, hollows. */
function relief(mat, map, scale = 1, tone = 1) {
  mat.normalMap = map; mat.normalScale.set(scale, scale);
  mat.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace(
      'vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;',
      `vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz; diffuseColor.rgb *= mix(1.0, mapN.z, ${tone.toFixed(2)}); mapN.xy = mapN.xy * 2.0 - 1.0; mapN.z = sqrt(max(1.0 - dot(mapN.xy, mapN.xy), 0.0));`));
  };
  mat.customProgramCacheKey = () => `orbit-relief${tone}`;
  return mat;
}

let wear = null;
/**
 * Paint and metal that people have worked with: grime, scratches down to the bright metal, and hand marks that only show
 * where light glances off. Laid over the part from the side each face looks to, so nothing needs texture coordinates.
 */
export function worn(mat, { grime = 0.45, scratch = 0.5, touch = 0.35, tiles = 1.1 } = {}) {
  wear ??= wearTexture();
  mat.onBeforeCompile = (s) => {
    s.uniforms.tWear = { value: wear };
    s.vertexShader = s.vertexShader.replace('void main() {', 'varying vec3 vPart, vFace;\nvoid main() {').replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvPart = position; vFace = abs(normal);');
    s.fragmentShader = s.fragmentShader
      .replace('void main() {', 'uniform sampler2D tWear; varying vec3 vPart, vFace;\nvoid main() {')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 wearAt = vFace.x > vFace.y && vFace.x > vFace.z ? vPart.zy : vFace.y > vFace.z ? vPart.xz : vPart.xy;
        vec3 used = texture2D(tWear, wearAt * ${tiles.toFixed(2)}).rgb;
        float dirt = smoothstep(0.35, 0.95, used.r);
        diffuseColor.rgb *= 1.0 - ${grime.toFixed(2)} * dirt; diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.5 + vec3(0.12), used.g * ${scratch.toFixed(2)});`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + dirt * ${(grime * 0.45).toFixed(3)} - used.g * ${(scratch * 0.25).toFixed(3)} + used.b * ${touch.toFixed(2)} * (0.75 - roughnessFactor), 0.05, 1.0);`);
  };
  mat.customProgramCacheKey = () => `orbit-worn${grime},${scratch},${touch},${tiles}`;
  return mat;
}

/** Thin film with cells on one face: sunlight that falls on the far side comes through amber. */
function solarMaterial(opts) {
  const { front, back } = solarTextures();
  const mat = new THREE.MeshStandardMaterial({ map: front, side: THREE.DoubleSide, roughness: 0.32, metalness: 0.35, ...opts });
  mat.onBeforeCompile = (s) => {
    s.uniforms.tBack = { value: back };
    s.fragmentShader = s.fragmentShader
      .replace('void main() {', 'uniform sampler2D tBack;\nvoid main() {\n\tvec3 film = texture2D(tBack, vMapUv).rgb;')
      .replace('#include <map_fragment>', '#include <map_fragment>\n\tif (!gl_FrontFacing) diffuseColor.rgb = film * 0.55;')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n#if NUM_DIR_LIGHTS > 0\n\tfloat toward = max(dot(-normalize(vViewPosition), directionalLights[0].direction), 0.0);\n\treflectedLight.directDiffuse += film * mix(film, vec3(1.0), 0.45) * directionalLights[0].color * max(-dot(normal, directionalLights[0].direction), 0.0) * (0.10 + 0.24 * toward * toward * toward);\n#endif');
  };
  return mat;
}

export function stationMaterials(env, tex) {
  const S = (o) => new THREE.MeshStandardMaterial({ envMap: env, ...o });
  const plain = { envMap: env };
  return {
    quilt: relief(S({ color: 0xbab7af, roughness: 0.86 }), tex.quilt, 0.7, 0.75),
    hull: relief(S({ color: 0xaaadb2, roughness: 0.46, metalness: 0.15 }), tex.hull, 1.0),
    gold: relief(S({ color: 0xe6a23c, roughness: 0.27, metalness: 1 }), tex.foil, 0.75),
    silver: relief(S({ color: 0xc9ccd2, roughness: 0.3, metalness: 1 }), tex.foil, 0.6),
    deck: relief(S({ color: 0x9a9da2, roughness: 0.5, metalness: 0.65 }), tex.deck, 1.0),
    suit: relief(S({ color: 0xd6d3cb, roughness: 0.9 }), tex.foil, 0.2, 0.45),
    visor: S({ color: 0xe8a13a, roughness: 0.12, metalness: 1 }),
    red: S({ color: 0x9c1f16, roughness: 0.8 }),
    grate: worn(S({ color: 0x84878c, roughness: 0.68, metalness: 0.35 }), { tiles: 0.7 }),
    alu: worn(S({ color: 0xaeb1b6, roughness: 0.42, metalness: 0.85 }), { grime: 0.4 }),
    white: worn(S({ color: 0xb4b6b9, roughness: 0.5 }), { grime: 0.42, scratch: 0.3 }),
    grey: worn(S({ color: 0x5b5e63, roughness: 0.55, metalness: 0.4 })),
    dark: worn(S({ color: 0x15161a, roughness: 0.5, metalness: 0.2 }), { grime: 0.2, scratch: 0.6 }),
    rail: worn(S({ color: 0xc28f36, roughness: 0.38, metalness: 0.8 }), { grime: 0.55, scratch: 0.6, tiles: 1.7 }),
    strap: worn(S({ color: 0x2c3f63, roughness: 0.92 }), { grime: 0.3, scratch: 0.1, touch: 0, tiles: 6 }),
    cable: S({ color: 0xb9b5a8, roughness: 0.7 }),
    solar: solarMaterial(plain),
    decal: S({ map: decalTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, roughness: 0.6 }),
    glass: S({ color: 0x07090d, roughness: 0.05, metalness: 0.9 }),
    pane: S({ color: 0x0a0e14, roughness: 0.04, metalness: 0.6, transparent: true, opacity: 0.2, depthWrite: false }),
    lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color(5.2, 5.0, 4.6) }),
    led: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.10, 0.30, 0.62) }),
    window: new THREE.MeshBasicMaterial({ map: windowTexture(), color: new THREE.Color(1.5, 1.32, 1.1) }),
    room: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }),
  };
}

/* ---------------- shapes: round things are made of fewer sides on lighter settings ---------------- */
let detail = 1;
export const setDetail = (k) => { detail = k; };
const sides = (n) => Math.max(Math.min(n, 5), Math.round(n * detail));
export function scaleUV(g, su, sv, ou = 0, ov = 0) { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su + ou, uv.getY(i) * sv + ov); return g; }
/** Texture coordinates in metres from the side each triangle faces. */
export function boxUV(g, scale = 0.5, ou = 0, ov = 0) {
  const n = g.index ? g.toNonIndexed() : g, p = n.attributes.position, uv = new Float32Array(p.count * 2), a = V3(), b = V3(), c = V3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); c.fromBufferAttribute(p, i + 2).sub(a); b.cross(c);
    const x = Math.abs(b.x), y = Math.abs(b.y), z = Math.abs(b.z), k = x > y && x > z ? 0 : y > z ? 1 : 2;
    for (let j = i; j < i + 3; j++) { a.fromBufferAttribute(p, j); uv[j * 2] = (k === 0 ? a.z : a.x) * scale + ou; uv[j * 2 + 1] = (k === 1 ? a.z : a.y) * scale + ov; }
  }
  n.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return n;
}
export const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
export const soft = (w, h, d, r = 0.05, seg = 2) => new RoundedBoxGeometry(w, h, d, detail < 1 ? 1 : seg, Math.min(r, w * 0.49, h * 0.49, d * 0.49));
export function tube(a, b, r, seg = 8, caps = false) {
  const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r, r, d.length(), sides(seg), 1, !caps);
  return g.applyMatrix4(along(a.clone().add(b).multiplyScalar(0.5), d));
}
export const cyl = (r, len, seg = 32, open = false, r2 = r) => new THREE.CylinderGeometry(r2, r, len, sides(seg), 1, open);
export const cylX = (...a) => cyl(...a).rotateZ(-Math.PI / 2);
export const cylZ = (...a) => cyl(...a).rotateX(Math.PI / 2);
export const lathe = (pts, seg = 48) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), sides(seg));
/** Square tube between two points, `n` the way one of its faces looks. */
export function beam(a, b, w, h, n = Y) {
  const d = b.clone().sub(a), z = d.clone().normalize(), x = V3().crossVectors(n, z).normalize(), y = V3().crossVectors(z, x);
  return box(w, h, d.length()).applyMatrix4(new THREE.Matrix4().makeBasis(x, y, z).setPosition(a.clone().add(b).multiplyScalar(0.5)));
}
function clean(g) {
  const n = g.attributes.position.count;
  if (!g.index) g.setIndex(new THREE.BufferAttribute(new Uint32Array(n).map((_, i) => i), 1));
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  g.morphAttributes = {}; g.clearGroups();
  return g;
}

/** Hexagonal head: six sides and a flat top, nothing underneath. */
function boltHead() {
  const g = new THREE.CylinderGeometry(1, 1, 1.1, 6, 1, true), top = new THREE.CircleGeometry(1, 6).rotateX(-Math.PI / 2).translate(0, 0.55, 0);
  return mergeGeometries([g, top]);
}

export class Kit {
  /** `lite` leaves out what only a large, sharp screen would show: most bolts, some cables, finer curves. */
  constructor(mats, seed = 1, lite = false) { this.m = mats; this.parts = new Map(); this.bolts = []; this.rnd = mulberry32(seed); this.lite = lite; }

  /** Add geometry in material `mat`, moved by `m`. */
  add(mat, g, m) { if (m) g.applyMatrix4(m); if (!this.parts.has(mat)) this.parts.set(mat, []); this.parts.get(mat).push(clean(g)); return this; }
  /** A box covered in one of the patterned materials. */
  clad(mat, g, m, scale = 0.5) { return this.add(mat, boxUV(g, scale, this.rnd(), this.rnd()), m); }
  bolt(p, n, r = 0.014) { if (!this.lite || p.lengthSq() < 90) this.bolts.push([p, n, r]); }
  boltsAlong(a, b, n, count, r) { for (let i = 0; i < count; i++) this.bolt(a.clone().lerp(b, count > 1 ? i / (count - 1) : 0.5), n, r); }
  boltRing(m, radius, count, r = 0.016) {
    const n = Y.clone().transformDirection(m);
    for (let i = 0; i < count; i++) { const a = i / count * Math.PI * 2; this.bolt(V3(Math.cos(a) * radius, 0, Math.sin(a) * radius).applyMatrix4(m), n, r); }
  }

  /** A handrail from a to b, standing `h` off the surface whose normal is `n`. */
  handrail(a, b, n, h = 0.09, r = 0.014) {
    const up = n.clone().multiplyScalar(h), d = b.clone().sub(a), e = d.clone().normalize().multiplyScalar(0.05);
    this.add(this.m.rail, tube(a.clone().add(up), b.clone().add(up), r, 8, true));
    const posts = d.length() > 1.6 ? 3 : 2;
    for (let i = 0; i < posts; i++) {
      const p = a.clone().add(e).lerp(b.clone().sub(e), i / (posts - 1));
      this.add(this.m.rail, tube(p, p.clone().add(up), r * 0.85, 6));
      this.add(this.m.alu, cyl(r * 2.4, 0.012, 10), along(p, n));
    }
  }

  /** Cables side by side through `pts`, lying on a surface with normal `n`, clamped at every point. */
  cables(pts, n, count = 3, r = 0.013, mat = this.m.cable, clamp = this.m.alu) {
    if (this.lite) count = Math.min(count, 2);
    const far = pts.length > 40;
    const across = V3().crossVectors(n, pts[1].clone().sub(pts[0])).normalize();
    for (let c = 0; c < count; c++) {
      const q = [], off = (c - (count - 1) / 2) * r * 2.5;
      pts.forEach((p, i) => {
        q.push(p.clone().addScaledVector(across, off).addScaledVector(n, r * 1.2));
        if (i < pts.length - 1 && !far) q.push(p.clone().lerp(pts[i + 1], 0.5).addScaledVector(across, off + (this.rnd() - 0.5) * r * 2.2).addScaledVector(n, r * (1.2 + this.rnd() * 1.6)));
      });
      this.add(mat, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(q), q.length * (far || this.lite ? 2 : 3), r * (0.8 + this.rnd() * 0.35), far ? 4 : 5));
    }
    const w = count * r * 2.5 + 0.03;
    for (let i = 1; i < pts.length - 1; i++) this.add(clamp, beam(pts[i].clone().addScaledVector(across, -w / 2).addScaledVector(n, r * 1.3), pts[i].clone().addScaledVector(across, w / 2).addScaledVector(n, r * 1.3), 0.03, r * 2.9, n));
  }

  /** One marking from the decal sheet; the plane faces +Z of `m`. */
  decal(name, w, m, h) {
    const [u, v, du, dv] = DECAL[name], g = new THREE.PlaneGeometry(w, h ?? w * dv / du * 0.5);
    this.add(this.m.decal, scaleUV(g, du, dv, u, v), m);
  }

  /** A marking that follows the curve of a cylinder along local X of `m`: from x0 to x1, centred at angle `a`, the top of the letters toward smaller angles. */
  wrap(name, m, r, x0, x1, a) {
    const [u, v, du, dv] = DECAL[name], w = Math.abs(x1 - x0), arc = w * dv / du * 0.5 / r, g = new THREE.PlaneGeometry(1, 1, 24, 10), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const b = a - p.getY(i) * arc; p.setXYZ(i, x0 + (p.getX(i) + 0.5) * (x1 - x0), Math.sin(b) * r, Math.cos(b) * r); }
    g.computeVertexNormals();
    this.add(this.m.decal, scaleUV(g, du, dv, u, v), m);
  }

  /** Merge into `parent`: one mesh for each material and one for all the bolts. Only what is large enough throws a shadow. */
  build(parent, { shadow = true } = {}) {
    const m = this.m, solid = new Set([m.quilt, m.hull, m.gold, m.silver, m.deck, m.alu, m.white, m.dark, m.rail, m.suit, m.grate]);
    for (const [mat, list] of this.parts) {
      const mesh = new THREE.Mesh(mergeGeometries(list, false), mat);
      mesh.castShadow = shadow && solid.has(mat); mesh.receiveShadow = true;
      if (mat === m.pane) mesh.renderOrder = 5;
      parent.add(mesh);
    }
    if (this.bolts.length) {
      const g = boltHead(), im = new THREE.InstancedMesh(g, m.alu, this.bolts.length), t = new THREE.Matrix4(), s = V3();
      this.bolts.forEach(([p, n, r], i) => im.setMatrixAt(i, t.copy(along(p, n)).scale(s.set(r, r, r))));
      im.receiveShadow = true; im.frustumCulled = false;
      parent.add(im);
    }
    this.parts.clear(); this.bolts = [];
  }
}
