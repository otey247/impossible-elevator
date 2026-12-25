import * as THREE from 'three';
import { Portal } from '../../core/portal.js';
import { distanceOnly } from '../../core/post.js';
import { mulberry32 } from '../../core/noise.js';
import { aged, channels, U } from './age.js';

const sm = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);
const GRAVITY = 9.8;

/**
 * The mirror: a real reflection (a doorway linked to itself) behind a pane of old glass. The pane carries the cracks,
 * the dead silvering, the dirt and the painted words; pieces that fell out leave the backing board in view and lie on
 * the floor, or hang loose and reflect the car at an angle of their own.
 */
export function buildMirror(world, { glass, sheet, pieces, portalDepth, enabled }) {
  const [mw, mh] = glass.size, rnd = mulberry32(12);
  const at = glass.matrix.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, -0.0075)).multiply(new THREE.Matrix4().makeRotationY(Math.PI));
  const portal = new Portal(world, at, mw, mh, { name: 'mirror', mirror: true, traversable: false, maxDepth: portalDepth, enabled });
  portal.link = portal;
  const group = new THREE.Group();
  group.name = 'mirror';
  group.applyMatrix4(at);
  world.add(group);
  const origin = new THREE.Vector3().setFromMatrixPosition(at);

  const tMirror = channels(sheet, [[0, 0, 1024, 768], [0, 768, 1024, 768], [0, 1536, 512, 384], [512, 1536, 512, 384]], 1024, 768);
  const tWhen = channels(sheet, [[0, 1920, 512, 384]], 512, 384);
  const uniforms = {
    tMirror: { value: tMirror }, tWhen: { value: tWhen }, uTint: { value: glass.tint }, uVeil: { value: glass.veil },
    uWrite: { value: 1.1 }, uBreath: { value: 0 }, uWet: { value: 0 }, uHit: { value: new THREE.Vector2(...pieces.hit) }, uNick: { value: 0 },
  };
  const PAINT = /* glsl */`
    uniform sampler2D tMirror, tWhen; uniform float uWrite, uWet;
    /** The words: colour in rgb, cover in a. */
    vec4 paint(vec2 uv, float age, float grain) {
      float there = texture2D(tMirror, uv).g * smoothstep(0.0, 0.012, uWrite - texture2D(tWhen, uv).r);
      float thin = smoothstep(0.10, 0.75, there);
      there *= 1.0 - 0.65 * age * smoothstep(0.56, 0.70, grain) - 0.35 * age * (1.0 - thin);
      return vec4(mix(mix(vec3(0.62, 0.030, 0.016), vec3(0.42, 0.010, 0.006), thin), mix(vec3(0.66, 0.080, 0.040), vec3(0.50, 0.034, 0.018), thin), age), there);
    }`;

  /* ---------------- the pane ---------------- */
  const pane = new THREE.MeshStandardMaterial({ transparent: true, depthWrite: false, roughness: 0.35 });
  pane.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vPane;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvPane = uv;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 vPane; uniform vec3 uTint; uniform float uVeil, uBreath, uNick; uniform vec2 uHit;
      vec4 layers = vec4(0.0); float wetness = 0.0;
      void lay(vec3 c, float a) { layers = vec4(mix(layers.rgb, c, a), a + layers.a * (1.0 - a)); }
      ${PAINT}`)
      .replace('#include <roughnessmap_fragment>', `
        vec4 m = texture2D(tMirror, vPane);
        float gone = smoothstep(mix(1.0, 0.30, K), mix(1.25, 0.62, K), m.b + (G2.r - 0.42) * 0.55);
        lay(mix(vec3(0.085, 0.060, 0.036), vec3(0.010, 0.009, 0.008), smoothstep(0.1, 0.7, gone)), gone * 0.97);
        float film = clamp((m.a - 0.12) * 0.62 + (G2.r - 0.42) * 0.22, 0.02, 0.85) * K;
        lay(vec3(0.135, 0.118, 0.092), film);
        // a crack is a slit of air in the glass: dark on one side, catching the light on the other
        float d = m.r * 18.0, px = length(vec2(dFdx(vPane.x), dFdy(vPane.x))) * 1740.0; // both in millimetres
        float w = max(0.55, px * 0.42), thin = clamp(2.8 / px, 0.45, 1.0), old = smoothstep(0.15, 0.7, K);
        vec2 slope = vec2(dFdx(m.r), dFdy(m.r));
        float line = smoothstep(w + px * 0.55, w - px * 0.45, d) * old, side = smoothstep(max(3.2, px * 1.6), 0.0, d) * old;
        float lit = smoothstep(-0.4, 0.9, (slope.x + slope.y) / (length(slope) + 1e-5)) * smoothstep(0.30, 0.52, G.r);
        lay(vec3(0.015, 0.019, 0.018), side * 0.62 * thin);
        lay(mix(vec3(0.02, 0.026, 0.025), vec3(0.55, 0.64, 0.62), lit), line * (0.25 + 0.75 * thin));
        // the first crack, as thin as a hair, before all of it goes
        float r = length((vPane - uHit) * vec2(1.74, 1.305));
        lay(vec3(0.7, 0.75, 0.73), smoothstep(w + px * 0.55, w - px * 0.45, d) * smoothstep(uNick, uNick - 0.02, r) * (1.0 - K) * 0.8);
        // breath on the far side of the glass
        vec2 o = (vPane - vec2(0.47, 0.50)) / vec2(0.46, 0.34);
        lay(vec3(0.62, 0.60, 0.56), uBreath * 0.55 * smoothstep(1.15, 0.15, length(o) + (G.r - 0.42) * 0.45) * (0.7 + 0.5 * G2.g));
        vec4 words = paint(vPane, smoothstep(0.1, 0.9, K), G2.r * 0.6 + G2.g * 0.4);
        lay(words.rgb, words.a * 0.97);
        diffuseColor = layers;
        rust = 1.0; wetness = words.a * uWet;
        float roughnessFactor = roughness;`)
      .replace('#include <opaque_fragment>', `
        outgoingLight += vec3(0.5) * wetness * reflectedLight.directSpecular;
        // as new it is only the bronze tint over the reflection
        float veil = uVeil * (1.0 - K);
        outgoingLight = mix(uTint, outgoingLight, diffuseColor.a / max(1.0 - (1.0 - diffuseColor.a) * (1.0 - veil), 1e-3));
        diffuseColor.a = 1.0 - (1.0 - diffuseColor.a) * (1.0 - veil);
        #include <opaque_fragment>`);
  };
  aged(pane, 'pane');
  const paneMesh = new THREE.Mesh(new THREE.PlaneGeometry(mw, mh).translate(0, 0, 0.0012), pane);
  paneMesh.renderOrder = 2;
  group.add(paneMesh);
  const far = distanceOnly(paneMesh.geometry); // haze and contact shading stop at the glass
  far.renderOrder = 2.5;
  group.add(far);

  /* ---------------- gaps and shards ---------------- */
  const shards = pieces.shards.map(({ p, s }) => {
    const pts = [];
    for (let i = 0; i < p.length; i += 2) pts.push([(p[i] - 0.5) * mw, (p[i + 1] - 0.5) * mh]);
    const c = pts.reduce((a, v) => [a[0] + v[0] / pts.length, a[1] + v[1] / pts.length], [0, 0]);
    return { pts, c, uv: p, fell: s === 2, size: Math.max(...pts.map((v) => Math.hypot(v[0] - c[0], v[1] - c[1]))) };
  });
  const hit = new THREE.Vector3((pieces.hit[0] - 0.5) * mw, (pieces.hit[1] - 0.5) * mh, 0);

  // the board behind the glass, one fan of triangles a gap; aGap 0 folds the fan up when the glass is whole
  const gapPos = [], gapEdge = [], gapOf = [];
  shards.forEach((s, k) => s.pts.forEach((a, i) => {
    const b = s.pts[(i + 1) % s.pts.length];
    for (const [v, e] of [[s.c, 0], [a, 1], [b, 1]]) { gapPos.push(v[0], v[1], 0.0006); gapEdge.push(e); gapOf.push(k); }
  }));
  const gapGeo = new THREE.BufferGeometry();
  gapGeo.setAttribute('position', new THREE.Float32BufferAttribute(gapPos, 3));
  gapGeo.setAttribute('normal', new THREE.Float32BufferAttribute(gapPos.map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
  gapGeo.setAttribute('aEdge', new THREE.Float32BufferAttribute(gapEdge, 1));
  gapGeo.setAttribute('aGap', new THREE.Float32BufferAttribute(new Float32Array(gapOf.length).fill(1), 1));
  const board = aged(new THREE.MeshStandardMaterial({ roughness: 0.95 }), 'board', {
    pars: 'attribute float aEdge, aGap; varying float vEdge;',
    move: 'vEdge = aEdge; vec3 moved = position; moved.z -= 0.01 * (1.0 - aGap);',
  });
  const boardMesh = new THREE.Mesh(gapGeo, board);
  boardMesh.receiveShadow = true;
  group.add(boardMesh);

  // each piece: a mirrored face, a painted back and a rim of green glass
  const THICK = 0.0035, pos = [], nor = [], uv = [], face = [];
  for (const s of shards) {
    s.from = pos.length / 3; s.local = []; s.dirs = [];
    const put = (x, y, z, n, u, f) => { s.local.push(x - s.c[0], y - s.c[1], z); s.dirs.push(...n); pos.push(0, 0, 0); nor.push(0, 0, 1); uv.push(...u); face.push(f); };
    const U0 = [s.c[0] / mw + 0.5, s.c[1] / mh + 0.5];
    s.pts.forEach((a, i) => {
      const j = (i + 1) % s.pts.length, b = s.pts[j], ua = [s.uv[i * 2], s.uv[i * 2 + 1]], ub = [s.uv[j * 2], s.uv[j * 2 + 1]];
      put(...s.c, 0, [0, 0, 1], U0, 0); put(...a, 0, [0, 0, 1], ua, 0); put(...b, 0, [0, 0, 1], ub, 0);
      put(...s.c, -THICK, [0, 0, -1], U0, 1); put(...b, -THICK, [0, 0, -1], ub, 1); put(...a, -THICK, [0, 0, -1], ua, 1);
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, n = [(b[1] - a[1]) / l, -(b[0] - a[0]) / l, 0];
      for (const [v, z] of [[a, 0], [a, -THICK], [b, 0], [b, 0], [a, -THICK], [b, -THICK]]) put(...v, z, n, ua, 2);
    });
    s.count = pos.length / 3 - s.from;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('aFace', new THREE.Float32BufferAttribute(face, 1));
  const silver = new THREE.MeshStandardMaterial({ color: 0xd8d2c6, metalness: 1, roughness: 0.05 });
  silver.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aFace; varying float vFace; varying vec2 vPane;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvPane = uv; vFace = aFace;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vFace; varying vec2 vPane; float dull = 0.0;\n${PAINT}`)
      .replace('#include <roughnessmap_fragment>', `
        if (vFace < 0.5) {
          vec4 m = texture2D(tMirror, vPane), words = paint(vPane, 1.0, G2.r * 0.6 + G2.g * 0.4);
          float film = K * clamp((m.a - 0.10) * 0.7 + 0.25 * G2.r, 0.0, 0.8), gone = K * smoothstep(0.30, 0.62, m.b + (G2.r - 0.42) * 0.55);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012), gone);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.12, 0.105, 0.082), film); diffuseColor.rgb = mix(diffuseColor.rgb, words.rgb, words.a);
          dull = max(max(film * film, gone * 0.9), words.a); // a thin film dims the reflection long before it shows itself
        } else if (vFace < 1.5) { diffuseColor.rgb = vec3(0.045, 0.038, 0.032) * (0.6 + G2.g); dull = 1.0; }
        else { diffuseColor.rgb = vec3(0.10, 0.19, 0.16); dull = 0.75; }
        rust = dull;
        #include <roughnessmap_fragment>`);
  };
  aged(silver, 'piece');
  const shardMesh = new THREE.Mesh(geo, silver);
  shardMesh.frustumCulled = false; shardMesh.castShadow = false; shardMesh.receiveShadow = true;
  group.add(shardMesh);

  // where each piece has come to rest: most lie under the mirror, some lean on the skirting
  const Q = () => new THREE.Quaternion(), E = new THREE.Euler();
  for (const s of shards) {
    s.slot = new THREE.Vector3(s.c[0], s.c[1], 0.0046);
    s.reach = Math.hypot(s.c[0] - hit.x, s.c[1] - hit.y); // how far from the blow
    s.spin = new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize();
    s.turn = 4 + rnd() * 9; s.late = rnd();
    if (s.fell) {
      const out = 0.05 + Math.pow(rnd(), 1.6) * 0.75, lean = s.size > 0.05 && rnd() < 0.3;
      s.rest = new THREE.Vector3(THREE.MathUtils.clamp(s.c[0] + (rnd() - 0.5) * 0.9, -0.86, 0.86), 0, out);
      E.set(lean ? -0.35 - rnd() * 0.3 : -Math.PI / 2 + (rnd() - 0.5) * 0.12, lean ? 0 : (rnd() - 0.5) * 0.12, rnd() * 6.28, 'XYZ');
      s.q1 = Q().setFromEuler(E);
      let low = 9; // the lowest corner touches the floor
      const v = new THREE.Vector3();
      for (let i = 0; i < s.local.length; i += 3) low = Math.min(low, v.fromArray(s.local, i).applyQuaternion(s.q1).y);
      s.rest.y = -origin.y + 0.004 - low;
      if (lean) s.rest.z = 0.04 + s.size * 0.4;
      s.fall = Math.sqrt((2 * Math.max(0.05, s.slot.y - s.rest.y)) / GRAVITY);
    } else {
      E.set((rnd() - 0.5) * 0.16, (rnd() - 0.5) * 0.16, (rnd() - 0.5) * 0.05);
      s.q1 = Q().setFromEuler(E);
      s.rest = s.slot.clone().add(new THREE.Vector3((rnd() - 0.5) * 0.004, -0.002 - rnd() * 0.006, 0.002 + s.size * 0.09));
    }
  }

  const p = new THREE.Vector3(), q = new THREE.Quaternion(), qs = new THREE.Quaternion(), v = new THREE.Vector3(), ONE = new THREE.Quaternion();
  const P = geo.attributes.position, N = geo.attributes.normal, gap = gapGeo.attributes.aGap;
  const place = (s, k, show) => {
    for (let i = 0; i < s.count; i++) {
      if (!show) { P.setXYZ(s.from + i, 0, 0, -0.05); continue; }
      v.fromArray(s.local, i * 3).applyQuaternion(q).add(p); P.setXYZ(s.from + i, v.x, v.y, v.z);
      v.fromArray(s.dirs, i * 3).applyQuaternion(q); N.setXYZ(s.from + i, v.x, v.y, v.z);
    }
  };
  let still = false;

  /**
   * t: seconds into the moment, or -1 at rest. healsAt(distance to the point of the blow) and breakAt: when the front
   * reaches a piece, and when the glass goes again.
   */
  function pose(t, healsAt, breakAt) {
    if (t < 0 && still) return;
    still = t < 0;
    shards.forEach((s, k) => {
      const land = healsAt(s), off = breakAt + s.reach * 0.22 + (s.fell ? Math.pow(s.late, 4) * 1.6 : 0);
      let open = true, show = true;
      if (t >= 0 && t > land && t < off) { open = false; show = false; } else if (t >= 0 && t <= land) {
        // back up through the air, slow to wake and quick to land
        const f = s.fell ? 1.5 + s.late * 0.9 : 0.5, k0 = THREE.MathUtils.clamp((t - land + f) / f, 0, 1), k1 = k0 * k0 * (3 - 2 * k0);
        p.lerpVectors(s.rest, s.slot, s.fell ? k1 * k1 * 0.35 + k1 * 0.65 : k1);
        if (s.fell) { p.z += Math.sin(Math.PI * k1) * (0.10 + 0.16 * s.late); p.x += Math.sin(Math.PI * k1) * (s.late - 0.5) * 0.3; }
        q.slerpQuaternions(s.q1, ONE, k1);
        if (s.fell) q.premultiply(qs.setFromAxisAngle(s.spin, Math.sin(Math.PI * k1) * s.turn * 0.35));
      } else if (t >= off && t >= 0) {
        const g = t - off;
        if (s.fell) {
          const f = Math.min(1, g / s.fall), y = Math.max(s.rest.y, s.slot.y - 0.5 * GRAVITY * g * g);
          p.lerpVectors(s.slot, s.rest, f); p.y = y;
          const hop = g > s.fall ? Math.max(0, Math.sin(((g - s.fall) / 0.22) * Math.PI)) * 0.03 * (g < s.fall + 0.22 ? 1 : 0) : 0;
          p.y += hop;
          q.slerpQuaternions(ONE, s.q1, sm(0, 1, f)).premultiply(qs.setFromAxisAngle(s.spin, Math.sin(Math.PI * f) * s.turn * 0.4));
        } else {
          const f = Math.min(1, g / 0.18), ring = Math.exp(-g * 5) * Math.sin(g * 34) * 0.35;
          p.lerpVectors(s.slot, s.rest, f); q.slerpQuaternions(ONE, s.q1, THREE.MathUtils.clamp(f + ring * f, 0, 1.3));
        }
      } else { p.copy(s.rest); q.copy(s.q1); }
      place(s, k, show);
      s.open = open;
    });
    P.needsUpdate = N.needsUpdate = true;
    for (let i = 0; i < gapOf.length; i++) gap.array[i] = shards[gapOf[i]].open ? 1 : 0;
    gap.needsUpdate = true;
  }
  pose(-1, () => 0, 0);
  // distance from where front A starts, for healsAt
  for (const s of shards) { const A = U.uFrontA.value; s.away = Math.hypot(origin.x + s.c[0] - A.x, origin.y + s.c[1] - A.y, origin.z - A.z); }

  return { portal, group, uniforms, pose, shards, origin, hit: hit.clone().add(origin) };
}
