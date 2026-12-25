import * as THREE from 'three';
import { clipShader } from '../common.js';
import { mulberry32 } from '../../core/noise.js';
import { SHIP } from './layout.js';
import { T } from './course.js';
import { KEEL, underbody, copperMaterial } from './hull.js';
import { YARDS, GAFF, sailGeometry, sailMaterial } from './sails.js';

/*
 * The barque, modelled and lit offline (scripts/bake/polar/ship_model.py, ship_bake.py). Every
 * point of her carries the light of her own lanterns and how much open sky it sees, so the warm
 * pools under the lamps and the dark under the bowsprit cost nothing here. Moon and aurora are live.
 *
 * She can leave (voyage.js): `move` puts everything that belongs to her somewhere else, with its reflection.
 * What stands on the ice beside her stays there, and the gangway drops when she pulls away from it.
 */
const CAMP = 120876, GANGWAY = 122028, FROM = { camp: 742, gangway: 766 }; // where these begin in the baked lists: faces of the gangway, of the camp; ropes
const SKIN = /* glsl */`
  flat varying float vMat; varying vec2 vBaked; varying vec2 vUv2; varying vec3 vLocal; varying vec3 vRest;
  float shSnow, shGlow;`;

export function buildShip(env, assets, light) {
  const { ship } = assets, frame = new THREE.Matrix4().compose(
    new THREE.Vector3(SHIP.x, SHIP.y, SHIP.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(SHIP.roll, SHIP.yaw, SHIP.pitch, 'YXZ')), new THREE.Vector3(1, 1, 1));
  const rest = frame.clone(), restInv = rest.clone().invert(), MM = new THREE.Vector3(0.001, 0.001, 0.001);
  const out = [], hers = [], at = (p) => new THREE.Vector3(p[0], p[1], p[2]).applyMatrix4(rest), S = { uRest: { value: rest }, uGather: { value: 0 }, uAt: { value: -1 } };
  const twin = (m) => { out.push(m); if (env.quality !== 'low' || m.name === 'ship') out.push(env.reflect(m)); };

  /* ---------- hull, spars, sails ---------- */
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(ship.position, 4)); g.setAttribute('normal', new THREE.BufferAttribute(ship.normal, 4, true));
  g.setAttribute('aUv', new THREE.BufferAttribute(ship.uv, 2)); g.setAttribute('aLight', new THREE.BufferAttribute(ship.light, 4)); g.setAttribute('aGather', new THREE.BufferAttribute(gathers(ship), 4));
  const part = (index) => { const q = new THREE.BufferGeometry(); for (const k in g.attributes) q.setAttribute(k, g.attributes[k]); q.setIndex(new THREE.BufferAttribute(index, 1)); q.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 9000, 0), 31000); return q; }; // millimetres
  const mat = env.patch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }), {
    key: 'ship', side: 'above',
    uniforms: { uWoodT: env.U.uWoodT, uRest: S.uRest, uGather: S.uGather },
    attrs: 'attribute vec2 aUv; attribute vec4 aLight, aGather; uniform mat4 uRest; uniform float uGather; flat varying float vMat; varying vec2 vBaked; varying vec2 vUv2; varying vec3 vLocal, vRest;',
    move: 'transformed = mix(transformed, aGather.xyz, uGather * aGather.w);', // rolled canvas gives itself to the sails
    vertex: 'vMat = aLight.z; vBaked = aLight.xy / 255.0; vUv2 = aUv / 1024.0; vLocal = position * 0.001; vRest = (uRest * vec4(vLocal, 1.0)).xyz;',
    pars: `${light}\nuniform sampler2D uWoodT;\n${SKIN}`,
    surface: /* glsl */`
      vec3 nW = toWorld(normalize(vNormal)); int id = int(vMat + 0.5);
      vec3 wd = texture2D(uWoodT, vUv2).rgb; float grain = 0.5 + (wd.b - 0.5) * 0.55;
      // every plank its own shade, dark caulked seams, butt joints and rusty bolts
      float row = floor(vUv2.y * 8.0), pu = vUv2.x * 0.62 + pH2(vec2(row, 3.0)), plank = pH2(vec2(row, floor(pu))), sw = fwidth(vUv2.y) * 8.0, fy = abs(fract(vUv2.y * 8.0) - 0.5) * 2.0;
      float seam = smoothstep(0.90 - sw, 1.0, fy) * smoothstep(0.9, 0.2, sw), butt = smoothstep(0.004 + fwidth(pu), 0.0, abs(fract(pu) - 0.5)) * 0.8;
      float n1 = pN2(vRest.xz * 1.9 + vRest.y * 1.3), n2 = pN2(vec2(vRest.x + vRest.z, vRest.y) * 6.5), n3 = pN2(vec2((vLocal.x + vLocal.z) * 5.0, vLocal.y * 0.55)), mist = n1 * 0.6 + n2 * 0.4;
      vec3 base = vec3(0.2); float rough = 0.85, snowy = 0.0; shGlow = 0.0;
      if (id == 0) { base = mix(vec3(0.026, 0.023, 0.022), vec3(0.085, 0.068, 0.056), grain) * (0.65 + 0.7 * plank) * (1.0 - 0.75 * max(seam, butt)); rough = 0.62; }
      else if (id == 1) base = mix(vec3(0.10, 0.068, 0.045), vec3(0.27, 0.19, 0.125), grain);
      else if (id == 2) base = vec3(0.44, 0.42, 0.38) * (0.75 + 0.4 * n2);
      else if (id == 3) { base = vec3(0.86, 0.90, 0.95); snowy = 1.0; }
      else if (id == 4) { base = vec3(0.035, 0.036, 0.040); rough = 0.5; }
      else if (id == 5) shGlow = 1.0;
      else if (id == 6) shGlow = 2.0;
      else if (id == 7) base = vec3(0.50, 0.44, 0.34) * (0.55 + 0.6 * grain);
      else if (id == 8) base = vec3(0.17, 0.135, 0.095);
      else base = mix(vec3(0.13, 0.075, 0.035), vec3(0.30, 0.19, 0.09), grain);
      // a century of rime: snow on whatever faces up, frost in the grain, thick ice at the waterline
      float up_ = smoothstep(0.42, 0.78, nW.y + (mist - 0.5) * 0.7);
      float open0 = smoothstep(0.0, 4.0, vRest.y), rime = smoothstep(0.50, 0.92, mist + 0.28 * (1.0 - grain) + 0.18 * nW.y) * 0.42;
      float foot = smoothstep(2.3, 0.1, vRest.y - n3 * 1.3 - n1 * 0.6);
      float drip = smoothstep(0.70, 0.86, pN2(vec2((vLocal.x + vLocal.z) * 15.0, vLocal.y * 0.7 + row * 0.02))) * smoothstep(0.35, 0.65, n1) * 0.6 + seam * 0.35 * smoothstep(0.45, 0.8, n1);
      if (id == 0) rime = smoothstep(0.50, 0.78, n2 * 0.34 + pN2(vec2((vLocal.x + vLocal.z) * 24.0, vLocal.y * 11.0)) * 0.36 + pN2(vec2(vLocal.x + vLocal.z, vLocal.y) * 41.0) * 0.18 + seam * 0.22 + 0.16 * (1.0 - open0)) * (0.25 + 0.5 * n1);
      if (vRest.y < 0.4) { // what lay under the ice: tar and weed, with ice still gripping it in patches
        vec2 on = vec2(vLocal.x + vLocal.z * 0.3, vLocal.y); float grip = pN2(on * vec2(0.8, 1.1)) * 0.40 + pN2(on * vec2(3.1, 2.2)) * 0.28 + pN2(on * vec2(11.0, 4.0)) * 0.20 + pN2(on * 29.0) * 0.12, low = smoothstep(0.4, -0.5, vRest.y - n3 * 0.5);
        foot = mix(foot, smoothstep(0.50, 0.57, grip), low); base = mix(base, vec3(0.035, 0.050, 0.026), low * 0.6 * smoothstep(0.45, 0.6, pN2(on * vec2(5.0, 1.3) + 3.0))); n2 = mix(n2, clamp((grip - 0.50) * 3.4 + 0.5 * pN2(on * 17.0) - 0.05, 0.0, 1.0), low); rime *= 1.0 - 0.7 * low; }
      float glaze = id == 0 || id == 7 || id == 9 ? clamp(foot + drip, 0.0, 1.0) : 0.0;
      shSnow = shGlow > 0.5 ? 0.0 : max(snowy, max(up_, rime * (id == 0 ? 1.0 : id == 2 ? 1.7 : 1.0)));
      base = mix(base, mix(vec3(0.16, 0.33, 0.40), vec3(0.62, 0.74, 0.82), n2), glaze * 0.85);
      diffuseColor.rgb = mix(base, vec3(0.84, 0.885, 0.94), shSnow);
      roughnessFactor = mix(mix(rough, 0.22 + 0.4 * n2, glaze), 0.8, shSnow);`,
    normal: /* glsl */`if (shGlow < 0.5) { // plank seams and grain, in the frame of the texture
      vec3 px = dFdx(vWPos), py = dFdy(vWPos), n = nW; vec2 ux = dFdx(vUv2), uy = dFdy(vUv2);
      vec3 t = cross(py, n) * ux.x + cross(n, px) * uy.x, b = cross(py, n) * ux.y + cross(n, px) * uy.y; float k = inversesqrt(max(dot(t, t), dot(b, b)) + 1e-12);
      vec2 sl = (wd.xy - 0.5) * 2.4 * (1.0 - 0.75 * shSnow) * (id < 2 || id == 7 || id == 9 ? 1.0 : 0.0);
      vec3 lump = (vec3(pN2(vRest.yz * 5.0), 0.5, pN2(vRest.xy * 5.0 + 7.0)) - 0.5) * 0.55 * max(shSnow, glaze);
      normal = toView(normalize(n - (t * sl.x + b * sl.y) * k + lump)); }`,
    light: /* glsl */`{
      float lan = vBaked.x * vBaked.x * 2.0; lan *= lan / (lan + 0.012) * uLampK; float open_ = vBaked.y * vBaked.y; vec3 n = nW, V = normalize(cameraPosition - vWPos);
      reflectedLight.indirectDiffuse = (reflectedLight.indirectDiffuse + diffuseColor.rgb * auroraOn(n)) * open_; reflectedLight.indirectSpecular *= open_;
      reflectedLight.directDiffuse += diffuseColor.rgb * uLampCol * lan;
      if (id == 2) reflectedLight.directDiffuse += vec3(0.30, 0.28, 0.24) * uMoonCol * max(dot(-n, uMoonDir), 0.0) * 0.05 * open_; // canvas lets some moon through
      if (id == 3 || shSnow > 0.5) reflectedLight.directDiffuse += uMoonCol * pow(max(dot(-V, uMoonDir), 0.0), 4.0) * 0.015 * open_; }`,
    final: /* glsl */`
      if (shGlow > 1.5) outgoingLight = vec3(1.0, 0.56, 0.20) * sqrt(uLampK) * mix(3.4, 8.0, smoothstep(0.75, 0.2, abs(fract(vUv2.y) - 0.45) * 2.0));
      else if (shGlow > 0.5) { // lamplight behind frosted panes
        float fr = pN2(vRest.xy * 9.0 + vRest.z * 5.0) * 0.6 + pN2(vRest.xy * 27.0) * 0.4; outgoingLight = mix(vec3(1.0, 0.50, 0.17), vec3(1.0, 0.72, 0.42), fr) * (0.7 + 2.0 * fr * fr) * 1.15 * uLampK; }`,
  });
  mat.side = THREE.DoubleSide; mat.shadowSide = THREE.DoubleSide;
  const piece = (from, to, name) => {
    const m = new THREE.Mesh(part(ship.index.subarray(from, to)), mat); m.matrixAutoUpdate = false; m.matrix.copy(rest).scale(MM); m.matrixWorldNeedsUpdate = true;
    m.castShadow = m.receiveShadow = true; m.name = name; twin(m); return m;
  };
  const hull = piece(0, CAMP, 'ship'), gangway = piece(CAMP, GANGWAY, 'gangway'); piece(GANGWAY, ship.index.length, 'camp');
  hers.push([hull, MM]);

  /* ---------- rigging: ribbons that turn to the eye and never get thinner than a pixel ---------- */
  const drop = rest.clone(), uPlace = { value: [frame, drop, rest] };
  {
    const n = ship.ropes.length, A = new Float32Array(n * 4), B = new Float32Array(n * 4);
    ship.ropes.forEach((r, i) => { A.set([r[0], r[1], r[2], r[6]], i * 4); B.set([r[3], r[4], r[5], i < FROM.camp ? 0 : i < FROM.gangway ? 1 : 2], i * 4); });
    const rope = (flip) => {
      const rg = new THREE.InstancedBufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0], 3)); rg.setIndex([0, 1, 2, 2, 1, 3]);
      rg.setAttribute('aA', new THREE.InstancedBufferAttribute(A, 4)); rg.setAttribute('aB', new THREE.InstancedBufferAttribute(B, 4)); rg.instanceCount = n;
      const m = new THREE.Mesh(rg, clipShader({
        uniforms: { ...env.U, uPx: { value: 0.0011 }, uPlace }, side: THREE.DoubleSide, alphaToCoverage: true, fog: false,
        vertexShader: /* glsl */`
          attribute vec4 aA, aB; uniform mat4 uPlace[3]; uniform float uPx; varying vec3 vW; varying float vA, vS;
          void main(){
            mat4 on = uPlace[int(aB.w + 0.5)]; vec3 a = (on * vec4(aA.xyz, 1.0)).xyz, b = (on * vec4(aB.xyz, 1.0)).xyz; ${flip ? 'a.y = -a.y; b.y = -b.y;' : ''}
            vec3 p = mix(a, b, position.x), t = normalize(b - a), e = cameraPosition - p; float d = length(e);
            vec3 s = normalize(cross(t, e)); s *= s.y < 0.0 ? -1.0 : 1.0;
            float w = max(aA.w * 1.5, d * uPx); vA = aA.w * 1.5 / w; vS = position.y; vW = p + s * w * position.y;
            vec4 mvPosition = viewMatrix * vec4(vW, 1.0);
            // @clip
            gl_Position = projectionMatrix * mvPosition; }`,
        fragmentShader: /* glsl */`
          #undef ALPHA_TO_COVERAGE // see matte() in sky.js
          ${env.GLSL}
          varying vec3 vW; varying float vA, vS;
          void main(){
            ${flip ? 'if (vW.y > 0.0) discard;' : ''}
            float frost = smoothstep(-0.3, 0.6, vS) * 0.8; vec3 alb = mix(vec3(0.05, 0.042, 0.034), vec3(0.62, 0.68, 0.74), frost);
            vec3 c = alb * (uMoonCol * 0.055 + uSkyCol * 0.9 + uAurCol * uAur * 0.8);
            gl_FragColor = vec4(polarAir(c, vW), clamp(vA, 0.3, 1.0)); }`,
      }));
      m.frustumCulled = false; m.name = 'rigging'; return m;
    };
    out.push(rope(false)); if (env.quality === 'high') out.push(rope(true));
  }

  /* ---------- icicles ---------- */
  const icicleMat = env.patch(new THREE.MeshStandardMaterial({ color: new THREE.Color(0.42, 0.60, 0.68), roughness: 0.10 }), {
    key: 'icicle', side: 'above', pars: light, uniforms: { uAt: S.uAt }, attrs: 'attribute vec2 aIce; uniform float uAt;',
    // shaken off her one by one, and grown again by the time she has frozen in: aIce is the length and when it lets go
    move: `if (aIce.y > 0.0 && uAt > aIce.y) { float f = uAt - aIce.y; transformed.y -= 4.9 * f * f / aIce.x; if (f > 3.5) transformed = position * smoothstep(${(T.home + 0.4).toFixed(1)} + fract(aIce.y * 7.0) * 2.0, ${(T.end - 0.4).toFixed(1)}, uAt); }`, light: /* glsl */`{
      vec3 V = normalize(cameraPosition - vWPos), n = toWorld(normalize(vNormal)); float back = pow(max(dot(-V, uMoonDir), 0.0), 2.0), edge = pow(1.0 - abs(dot(n, V)), 2.0);
      reflectedLight.indirectDiffuse += diffuseColor.rgb * auroraOn(n) + aurora(refract(-V, n, 0.763), 3.0) * uAur * 0.35;
      reflectedLight.directDiffuse += uMoonCol * vec3(0.55, 0.85, 1.0) * (0.03 + 0.25 * back + 0.10 * edge) + uLampCol * shipLight(vWPos.xz).r * vec3(0.7, 0.8, 0.9); }`,
  });
  const cone = icicleGeometry();
  const icicles = (list, name, on = null) => { // [x, y, z, length, radius, second it falls (0: never)] in world space; `on`: inverse of the frame they hang in
    const geo = cone.clone(), im = new THREE.InstancedMesh(geo, icicleMat, list.length), m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), yAx = new THREE.Vector3(0, 1, 0), own = new Float32Array(list.length * 2);
    list.forEach(([x, y, z, l, r, when = 0], i) => { m.compose(p.set(x, y, z), q.setFromAxisAngle(yAx, i * 2.4), s.set(r, l, r)); im.setMatrixAt(i, on ? m.premultiply(on) : m); own[i * 2] = l; own[i * 2 + 1] = when; });
    geo.setAttribute('aIce', new THREE.InstancedBufferAttribute(own, 2)); im.computeBoundingSphere(); im.name = name; return im;
  };
  const rnd = mulberry32(441), hung = icicles(ship.icicles.map((i) => { const p = at(i); return [p.x, p.y, p.z, i[3], i[4], rnd() < 0.8 ? T.heave + (i[1] > 5 ? 4 : 0) + 8 * rnd() ** 1.6 : 0]; }), 'icicles', restInv);
  hung.matrixAutoUpdate = false; twin(hung); hers.push([hung]);

  /* ---------- what only shows when she leaves: her bottom, and her sails ---------- */
  const bottom = new THREE.Mesh(underbody(env.quality), copperMaterial(env, light, assets.copper)); bottom.castShadow = bottom.receiveShadow = true; bottom.name = 'underbody';
  const { mat: silk, depth, U: sail } = sailMaterial(env, light), sails = new THREE.Mesh(sailGeometry(env.quality), silk); sails.customDepthMaterial = depth; sails.castShadow = true; sails.name = 'sails';
  for (const m of [bottom, sails]) { m.matrixAutoUpdate = false; m.visible = false; twin(m); hers.push([m]); }

  const lamps = ship.lamps.map((l) => ({ p: at(l), s: l[3] })), local = (i) => new THREE.Vector3(...ship.lamps[i].slice(0, 3));
  const stern = local(0).lerp(local(2), 0.5), deck = local(3).lerp(local(4), 0.5), foot = new THREE.Vector3(-5.2, 0.4, 10.6), across = new THREE.Vector3(6.46, 0, 1.14).normalize(); // the gangway hinges where it stands on the ice
  const { uLampA, uLampB, uHull, uHead } = env.U, m4 = new THREE.Matrix4(), v3 = new THREE.Vector3();

  /** Put her where `m` says. fallen: the gangway, 0 against her rail .. 1 on the ice. */
  const move = (m, fallen = 0) => {
    frame.copy(m); for (const [mesh, scale] of hers) env.place(mesh, scale ? m4.copy(m).scale(scale) : m);
    uLampA.value.copy(stern).applyMatrix4(m); uLampB.value.copy(deck).applyMatrix4(m);
    v3.set(0, KEEL, 0).applyMatrix4(m); const e = m.elements; uHull.value.set(e[12], e[13], e[14], v3.y); uHead.value.set(e[0], e[2]).normalize();
    drop.copy(rest).multiply(m4.makeTranslation(foot)).multiply(m4.makeRotationAxis(across, -0.30 * fallen)).multiply(m4.makeTranslation(v3.copy(foot).negate()));
    env.place(gangway, m4.copy(drop).scale(MM));
  };
  /** second: of the voyage, -1 at rest. set, fill, flap, glow: her sails. */
  const dress = (second, { set = 0, fill = 0, flap = 1, glow = 0 } = {}) => {
    S.uAt.value = second; S.uGather.value = Math.min(1, set * 2.2); sail.uSet.value = set; sail.uFill.value = fill; sail.uFlap.value = flap; sail.uGlow.value = glow;
    sails.visible = set > 0.001; bottom.visible = second >= T.heave; for (const m of [sails, bottom]) if (m.userData.twin) m.userData.twin.visible = m.visible;
  };
  move(rest);
  return { objects: out, lamps, icicles, move, dress, rest, hull: at([0, 1.5, 0]), rig: at([0, 14, 0]) };
}

/** For every point of the furled canvas, the place on its spar where it ends up once that sail is set (w 1); w 0 for everything that is not canvas. */
function gathers({ position: P, light }) {
  const n = P.length / 4, G = new Int16Array(P.length), spars = YARDS.flat().map(([c, a, l]) => [new THREE.Vector3(...a).multiplyScalar(-l).add(new THREE.Vector3(...c)), new THREE.Vector3(...a).multiplyScalar(l).add(new THREE.Vector3(...c))]).concat([GAFF]);
  const p = new THREE.Vector3(), q = new THREE.Vector3(), line = new THREE.Line3(), best = new THREE.Vector3();
  for (let i = 0; i < n; i++) if (light[i * 4 + 2] === 2) {
    p.set(P[i * 4], P[i * 4 + 1], P[i * 4 + 2]).multiplyScalar(0.001); let d = 1e9;
    for (const [a, b] of spars) { line.set(a, b).closestPointToPoint(p, true, q); const e = p.distanceTo(q) + (q.y < p.y - 0.7 ? 20 : 0); if (e < d) { d = e; best.copy(q); } } // rags hang from the spar above them
    G.set([best.x * 1000, best.y * 1000, best.z * 1000, 1], i * 4);
  }
  return G;
}

/** A drooping, slightly knotted cone that hangs from its origin. */
function icicleGeometry() {
  const pts = [[1, 0], [0.80, 0.16], [0.54, 0.44], [0.38, 0.62], [0, 1]].map(([r, y]) => new THREE.Vector2(r, -y));
  return new THREE.LatheGeometry(pts.reverse(), 5);
}
