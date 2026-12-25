import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../../core/noise.js';
import { patchUnderwater, PRESS_GLSL } from './env.js';
import { groundHeight, terrainHeight, reefness, keepClear, channelX } from './layout.js';

const TAU = Math.PI * 2;
export const CURRENT = new THREE.Vector3(0.85, 0, 0.52).normalize();

/**
 * Baked tiles laid on world space from three sides (each holds a normal in RG). `reefTile` is the
 * carpet of small colonies, `stoneTile` worn limestone. Only the sides that matter are read.
 */
export const TILE_GLSL = /* glsl */`
uniform sampler2D uReef, uReefN, uStone;
vec3 tileBend(vec2 rg, vec3 t, vec3 b) { vec2 q = rg * 2.0 - 1.0; return (t * q.x + b * q.y) / max(sqrt(max(1.0 - dot(q, q), 0.0)), 0.3); }
vec3 sideWeights(vec3 n, float k) { vec3 w = pow(abs(n), vec3(k)); w /= w.x + w.y + w.z; w = max(w - 0.12, 0.0); return w / (w.x + w.y + w.z); }
void reefTile(vec3 p, vec3 n, out vec3 col, out vec3 bend, out float open) {
  vec3 w = sideWeights(n, 3.0), s = p / 2.4, dx = dFdx(s), dy = dFdy(s), c;
  col = vec3(0.0); bend = vec3(0.0); open = 0.0;
  if (w.y > 0.0) { vec2 u = vec2(s.x, -s.z), a = vec2(dx.x, -dx.z), b = vec2(dy.x, -dy.z); col += textureGrad(uReef, u, a, b).rgb * w.y; c = textureGrad(uReefN, u, a, b).rgb; bend += tileBend(c.rg, vec3(1, 0, 0), vec3(0, 0, -1)) * w.y; open += c.b * w.y; }
  if (w.x > 0.0) { col += textureGrad(uReef, s.zy, dx.zy, dy.zy).rgb * w.x; c = textureGrad(uReefN, s.zy, dx.zy, dy.zy).rgb; bend += tileBend(c.rg, vec3(0, 0, 1), vec3(0, 1, 0)) * w.x; open += c.b * w.x; }
  if (w.z > 0.0) { vec2 o = vec2(0.37, 0.61); col += textureGrad(uReef, s.xy + o, dx.xy, dy.xy).rgb * w.z; c = textureGrad(uReefN, s.xy + o, dx.xy, dy.xy).rgb; bend += tileBend(c.rg, vec3(1, 0, 0), vec3(0, 1, 0)) * w.z; open += c.b * w.z; }
}
void stoneTile(vec3 p, vec3 n, out vec3 bend, out float shade) {
  vec3 w = sideWeights(n, 4.0), s = p / 2.0, dx = dFdx(s), dy = dFdy(s), c;
  bend = vec3(0.0); shade = 0.0;
  if (w.y > 0.0) { c = textureGrad(uStone, vec2(s.x, -s.z), vec2(dx.x, -dx.z), vec2(dy.x, -dy.z)).rgb; bend += tileBend(c.rg, vec3(1, 0, 0), vec3(0, 0, -1)) * w.y; shade += c.b * w.y; }
  if (w.x > 0.0) { c = textureGrad(uStone, s.zy, dx.zy, dy.zy).rgb; bend += tileBend(c.rg, vec3(0, 0, 1), vec3(0, 1, 0)) * w.x; shade += c.b * w.x; }
  if (w.z > 0.0) { c = textureGrad(uStone, s.xy, dx.xy, dy.xy).rgb; bend += tileBend(c.rg, vec3(1, 0, 0), vec3(0, 1, 0)) * w.z; shade += c.b * w.z; }
}
vec3 deepNW; // shading normal in world space, for hooks that bend it there
`;
export const WORLD_NORMAL = 'normal = normalize((viewMatrix * vec4(deepNW, 0.0)).xyz);';

/* ---------------- the sea floor ---------------- */

/** Grid lines: evenly fine around the visitor, then stretching away. */
function lines(from, fineFrom, fineTo, to, step, grow = 1.18) {
  const a = [];
  for (let x = fineFrom; x <= fineTo + 1e-6; x += step) a.push(x);
  for (let x = fineTo, s = step; x < to;) { s *= grow; x = Math.min(to, x + s); a.push(x); }
  for (let x = fineFrom, s = step; x > from;) { s *= grow; x = Math.max(from, x - s); a.unshift(x); }
  return a;
}

export function buildSeabed(world, { tex, quality }) {
  const step = quality === 'high' ? 0.36 : 0.6;
  const xs = lines(-170, -19, 19, 170, step), zs = [...lines(-190, -52, -28, -28, step * 2.2), ...lines(-27.5, -27, 9, 110, step)]; // the broken edge needs shape too
  const W = xs.length, H = zs.length, pos = new Float32Array(W * H * 3), reef = new Float32Array(W * H * 2), idx = new Uint32Array((W - 1) * (H - 1) * 6);
  for (let j = 0, k = 0; j < H; j++) for (let i = 0; i < W; i++, k++) {
    pos[k * 3] = xs[i]; pos[k * 3 + 1] = terrainHeight(xs[i], zs[j]); pos[k * 3 + 2] = zs[j];
    reef[k * 2] = reefness(xs[i], zs[j]);
  }
  // normals from the height field; hollows and the feet of mounds see less open water
  const nor = new Float32Array(W * H * 3);
  for (let j = 0, k = 0; j < H; j++) for (let i = 0; i < W; i++, k++) {
    const l = i > 0 ? k - 1 : k, r = i < W - 1 ? k + 1 : k, u = j > 0 ? k - W : k, d = j < H - 1 ? k + W : k, y = pos[k * 3 + 1];
    const nx = (pos[l * 3 + 1] - pos[r * 3 + 1]) / (pos[r * 3] - pos[l * 3]), nz = (pos[u * 3 + 1] - pos[d * 3 + 1]) / (pos[d * 3 + 2] - pos[u * 3 + 2]), n = 1 / Math.sqrt(nx * nx + 1 + nz * nz);
    nor[k * 3] = nx * n; nor[k * 3 + 1] = n; nor[k * 3 + 2] = nz * n;
    let rise = 0;
    for (let e = 2; e < 7; e += 3) {
      const span = xs[Math.min(W - 1, i + e)] - xs[i] || 1;
      rise += (Math.max(0, pos[(i + e < W ? k + e : k) * 3 + 1] - y) + Math.max(0, pos[(i - e >= 0 ? k - e : k) * 3 + 1] - y) + Math.max(0, pos[(j + e < H ? k + e * W : k) * 3 + 1] - y) + Math.max(0, pos[(j - e >= 0 ? k - e * W : k) * 3 + 1] - y)) / span;
    }
    reef[k * 2 + 1] = 1 - Math.min(0.6, rise * 0.13);
  }
  let q = 0;
  for (let j = 0; j < H - 1; j++) for (let i = 0; i < W - 1; i++) { const a = j * W + i, c = a + W; idx[q++] = a; idx[q++] = c; idx[q++] = a + 1; idx[q++] = a + 1; idx[q++] = c; idx[q++] = c + 1; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aReef', new THREE.BufferAttribute(reef, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  const mat = patchUnderwater(new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 }), {
    vertexPars: 'attribute vec2 aReef; varying vec2 vReef;', vertexEnd: 'vReef = aReef;',
    fragPars: `varying vec2 vReef; uniform sampler2D uSand, uDetail; ${TILE_GLSL}`,
    uniforms: { uSand: { value: tex.sand }, uDetail: { value: tex.detail }, uReef: { value: tex.reef }, uReefN: { value: tex.reefN }, uStone: { value: tex.stone } },
    fragColor: /* glsl */`
      {
        vec3 p = vDeepWP, n = normalize(vDeepWN);
        float far = length(p - cameraPosition);
        float wide = texture2D(uLight, p.xz * 0.017 + 0.31).b, fine = texture2D(uLight, p.xz * 0.071).b;
        // pale coral sand: greyer, with litter, where the reef sheds on it
        vec3 s = texture2D(uSand, vec2(p.x, -p.z) / 3.6).rgb;
        float litter = smoothstep(0.02, 0.5, vReef.x + (fine - 0.5) * 0.5);
        vec3 sand = mix(vec3(0.70, 0.585, 0.40), vec3(0.50, 0.41, 0.285), smoothstep(0.35, 0.7, wide)) * (0.32 + 1.05 * s.b);
        sand = mix(sand, sand * vec3(0.72, 0.68, 0.66), litter);
        vec3 bend = tileBend(s.rg, vec3(1, 0, 0), vec3(0, 0, -1)) * mix(1.0, 0.45, litter) * smoothstep(0.7, 0.95, n.y);
        float open = 0.62 + 0.5 * s.b;
        if (vReef.x > 0.02) {
          vec3 rc, rb; float ro;
          reefTile(p + vec3(0.0, wide * 0.7, 0.0), n, rc, rb, ro);
          // the carpet drifts from ochre to mauve to olive across the shelf, with sand caught in its hollows
          rc = max(mix(vec3(dot(rc, vec3(0.3, 0.6, 0.1))), rc, 0.95), 0.0) * mix(vec3(1.5, 1.12, 0.92), vec3(1.15, 1.12, 1.4), smoothstep(0.35, 0.68, wide)) * (0.75 + 0.6 * fine);
          // polyps, up close
          vec3 dt = texture2D(uDetail, vec2(p.x + p.y * 0.7, -p.z + p.y * 0.7) * 2.1).rgb;
          rc *= mix(1.0, (0.45 + 1.25 * dt.r) * (0.8 + 0.4 * dt.b), 1.0 - smoothstep(5.0, 14.0, far));
          // turf over most of it, and silt on every ledge
          rc = mix(rc, vec3(0.125, 0.115, 0.055) * (0.45 + 1.1 * dt.r), 0.75 * smoothstep(0.42, 0.66, texture2D(uLight, p.xz * 0.19 + p.y * 0.13).b));
          rc = mix(rc, vec3(0.38, 0.33, 0.225) * (0.7 + 0.5 * dt.b), 0.62 * smoothstep(0.55, 0.95, n.y + rb.y * 0.5) * smoothstep(0.75, 0.30, dt.r));
          float k = smoothstep(0.45, 0.56, vReef.x + (ro - 0.55) * 0.55 + (fine - 0.5) * 0.4);
          k *= 1.0 - 0.8 * smoothstep(0.62, 0.72, fine) * smoothstep(0.8, 0.95, n.y) * step(vReef.x, 0.995);
          sand = mix(sand, rc, k); bend = mix(bend, rb * 0.9, k); open = mix(open * (1.0 - 0.35 * vReef.x), ro, k);
        }
        diffuseColor.rgb = sand;
        deepNW = normalize(n + bend);
        deepAO = vReef.y * open;
      }`,
    fragNormal: WORLD_NORMAL,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = false; // the mounds are gentle: contact shading grounds them, and corals shade each other
  mesh.name = 'seabed';
  world.add(mesh);
  return mesh;
}

/* ---------------- broken coral and shells swept into the channel ---------------- */
export function buildRubble(world, { geo, quality }) {
  const rnd = mulberry32(5), count = quality === 'high' ? 420 : 200;
  // twigs of staghorn: a crooked stem with one or two stumps
  const stick = (r0, r1, l, bend, m) => { const g = new THREE.CylinderGeometry(r1, r0, l, 5, 2); g.deleteAttribute('uv'); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const t = p.getY(i) / l + 0.5; p.setX(i, p.getX(i) + Math.sin(t * 2.6) * bend); } return g.applyMatrix4(m); };
  const twig = mergeGeometries([stick(0.75, 0.32, 6, 0.9, new THREE.Matrix4()), stick(0.5, 0.2, 2.6, 0.3, new THREE.Matrix4().makeRotationZ(-0.9).setPosition(1.5, 0.6, 0)), stick(0.45, 0.2, 2, 0.2, new THREE.Matrix4().makeRotationZ(0.8).setPosition(-0.3, 1.6, 0.3))]); twig.computeVertexNormals();
  const stone = new THREE.IcosahedronGeometry(1.3, 1); stone.deleteAttribute('uv');
  const mat = patchUnderwater(new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0 }));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
  for (const [g, n, flat] of [[twig, count * 0.55, 0], [stone, count * 0.45, 1]]) {
    const im = new THREE.InstancedMesh(g, mat, n | 0);
    for (let i = 0; i < im.count;) {
      const z = 2 - rnd() * 27, side = rnd() < 0.5 ? -1 : 1, x = channelX(z) + side * (0.25 + Math.abs(rnd() + rnd() - 0.6) * 1.9);
      if (terrainHeight(x, z) > 0.9 || Math.hypot(x, z) < 0.7) continue;
      const sc = 0.008 + Math.pow(rnd(), 3) * 0.022;
      e.set(flat ? rnd() * 0.6 : Math.PI / 2 + (rnd() - 0.5) * 0.3, rnd() * TAU, flat ? rnd() * 0.6 : 0, 'YXZ'); q.setFromEuler(e);
      s.set(sc * (1 + rnd() * 0.6), sc * (flat ? 0.55 : 0.8 + rnd() * 0.9), sc);
      im.setMatrixAt(i, m.compose(p.set(x, groundHeight(x, z) + sc * 0.2, z), q, s));
      const t = rnd(); im.setColorAt(i++, t < 0.7 ? c.setRGB(0.72, 0.64, 0.52) : t < 0.9 ? c.setRGB(0.6, 0.36, 0.34) : c.setRGB(0.36, 0.31, 0.25));
    }
    im.receiveShadow = true; im.computeBoundingSphere();
    world.add(im);
  }
}

/* ---------------- seagrass ---------------- */
const GRASS_BEGIN = /* glsl */`
  {
    vec3 ip = instanceMatrix[3].xyz; mat3 im3 = mat3(instanceMatrix);
    float hh = position.y * position.y, tall = length(im3[1]);
    // long slow gusts roll through the meadow; tips lag and flutter
    float gust = 0.55 + 0.45 * sin(uTime * 0.9 - dot(ip.xz, uCurrent.xz) * 0.7 - position.y * 0.9);
    vec3 push = uCurrent * (0.16 + 0.42 * gust) + vec3(-uCurrent.z, 0.0, uCurrent.x) * sin(uTime * 1.7 + ip.x * 4.0 + ip.z * 3.0 - position.y * 2.0) * 0.07;
    push.y = -0.5 * dot(push.xz, push.xz);
    transformed += inverse(im3) * (push * hh * tall); transformed.y *= standing(ip);
    vBlade = vec2(position.y, fract(ip.x * 7.3 + ip.z * 3.1));
  }
`;
export function buildSeagrass(world, patches, { quality }) {
  const rnd = mulberry32(3), segs = quality === 'high' ? 6 : 4, dens = quality === 'high' ? 1 : 0.4;
  const pos = [], nor = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs, w = 0.0085 * (t < 0.8 ? 1 : 1 - ((t - 0.8) / 0.2) ** 2 * 0.85), bend = t * t * 0.16, roll = Math.sin(t * 3) * 0.5;
    for (const s of [-1, 1]) { pos.push(s * w * Math.cos(roll), t, bend + s * w * Math.sin(roll)); nor.push(-Math.sin(roll) * 0.6 + s * 0.35, 0.35, Math.cos(roll)); }
    if (i < segs) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const blade = new THREE.BufferGeometry();
  blade.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  blade.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  blade.setIndex(idx);
  const mats = [], q = new THREE.Quaternion(), e = new THREE.Euler();
  for (const [cx, cz, rad, n] of patches) for (let k = 0; k < n * dens; k++) {
    const a = rnd() * TAU, r = rad * Math.pow(rnd(), 0.62), x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
    if (keepClear(x, z, -0.25) || reefness(x, z) > 0.45) continue;
    const h = (0.3 + rnd() * 0.5) * (1.15 - 0.6 * (r / rad) ** 2);
    mats.push(new THREE.Matrix4().compose(new THREE.Vector3(x, groundHeight(x, z) - 0.02, z), q.setFromEuler(e.set((rnd() - 0.5) * 0.35, rnd() * TAU, (rnd() - 0.5) * 0.35)), new THREE.Vector3(0.8 + rnd() * 0.9, h, h)));
  }
  const mat = patchUnderwater(new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0, side: THREE.DoubleSide }), {
    vertexPars: `${PRESS_GLSL} uniform vec3 uCurrent; varying vec2 vBlade;`, vertexBegin: GRASS_BEGIN, uniforms: { uCurrent: { value: CURRENT } },
    fragPars: 'varying vec2 vBlade;',
    fragColor: /* glsl */`{
      float t = vBlade.x;
      vec3 c = mix(vec3(0.10, 0.13, 0.035), mix(vec3(0.20, 0.30, 0.055), vec3(0.34, 0.33, 0.07), vBlade.y), smoothstep(0.0, 0.7, t));
      c = mix(c, vec3(0.34, 0.25, 0.15), smoothstep(0.72, 1.0, t + (vBlade.y - 0.5) * 0.35) * 0.8); // old tips are brown and furred
      diffuseColor.rgb = c;
      deepAO = 0.18 + 0.82 * smoothstep(0.0, 0.75, t); deepTrans = 0.9;
    }`,
  });
  const im = new THREE.InstancedMesh(blade, mat, mats.length);
  mats.forEach((m, i) => im.setMatrixAt(i, m));
  im.receiveShadow = true;
  im.computeBoundingSphere(); im.boundingSphere.radius += 1;
  world.add(im);
  return im;
}
