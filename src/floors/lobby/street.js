import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clipShader } from '../common.js';
import { M, Batch, flutedShaft } from './kit.js';
import { facadeCanvas, neonCanvas, glowCanvas, signCanvas } from './textures.js';
import { mulberry32 } from '../../core/noise.js';

/* The rainy night street outside Halcyon House: everything here lives at z < -21.3. */

const ROAD_Y = -0.14;
export const STREET = {
  walkNear: [-21.3, -25.6], road: [-25.6, -33.8], walkFar: [-33.8, -36.6], facadeZ: -36.6,
  laneA: -28.1, laneB: -31.3,
};
const NL = 16; // light slots for the wet-road reflections

const FOG = /* glsl */`
  #include <fog_pars_fragment>
`;

/* ---------------- hash / noise snippets ---------------- */
const HASH = /* glsl */`
  float h11(float p){ p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
  float h21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
  vec2 h22(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
  float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
`;

export function buildStreet(world, { lightsInside }) {
  const scene = world.scene;
  const group = new THREE.Group(); group.name = 'street';
  scene.add(group);
  const anim = {};
  const rnd = mulberry32(77);

  /* ---------------- light sources (for road reflections + rain) ---------------- */
  const LP = [], LC = [];
  const addL = (x, y, z, r, g, b, size = 1) => { LP.push(new THREE.Vector4(x, y, z, size)); LC.push(new THREE.Vector3(r, g, b)); return LP.length - 1; };
  const lamps = [[-7.6, -25.05], [7.6, -25.05], [-19, -25.05], [19, -25.05], [-12, -34.3], [3.5, -34.3], [17, -34.3]];
  for (const [x, z] of lamps) addL(x, 4.25, z, 2.6, 1.7, 0.9, 1.4);
  const neon = {
    roxy: addL(-9.6, 7.5, -36.3, 2.8, 0.55, 1.6, 1.6),
    marq: addL(-9.6, 4.0, -35.2, 2.4, 1.6, 0.8, 2.2),
    bar: addL(9.8, 5.4, -36.3, 0.35, 2.2, 2.2, 1.6),
    diner: addL(0.5, 2.4, -36.3, 2.6, 1.2, 0.5, 2.6),
    open: addL(-2.8, 3.8, -36.3, 3.0, 0.25, 0.2, 1.2),
  };
  const carL = [addL(0, -10, 0, 0, 0, 0), addL(0, -10, 0, 0, 0, 0), addL(0, -10, 0, 0, 0, 0), addL(0, -10, 0, 0, 0, 0)];
  while (LP.length < NL) addL(0, -50, 0, 0, 0, 0);
  const uLights = { uLP: { value: LP }, uLC: { value: LC } };
  anim.lights = { LP, LC, neon, carL };

  /* ---------------- sky ---------------- */
  {
    const mat = clipShader({
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */`
        varying vec3 vDir;
        void main(){ vDir = normalize(position); vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          // @clip
          gl_Position = projectionMatrix * mvPosition; }`,
      fragmentShader: /* glsl */`
        ${HASH}
        uniform float uTime; varying vec3 vDir;
        float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++){ s += a * vn(p); p *= 2.03; a *= 0.5; } return s; }
        void main(){
          vec3 d = normalize(vDir);
          float y = max(d.y, 0.0);
          vec3 zen = vec3(0.004, 0.006, 0.012), hor = vec3(0.09, 0.05, 0.045);
          vec3 col = mix(hor, zen, pow(y, 0.45));
          // low cloud deck lit from below by the city
          vec2 uv = d.xz / (d.y + 0.08) * 1.6 + vec2(uTime * 0.012, uTime * 0.004);
          float c = fbm(uv * 0.9);
          float c2 = fbm(uv * 2.7 + 3.1);
          float cl = smoothstep(0.35, 0.8, c * 0.75 + c2 * 0.35);
          vec3 lit = mix(vec3(0.12, 0.07, 0.06), vec3(0.05, 0.035, 0.05), y);
          col = mix(col, lit, cl * smoothstep(0.0, 0.08, d.y) * 0.85);
          col += vec3(0.08, 0.04, 0.03) * exp(-y * 9.0);
          if (d.y < 0.0) col = hor * 0.6;
          gl_FragColor = vec4(col, 1.0);
        }`,
      side: THREE.BackSide, depthWrite: false, fog: false,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(3000, 32, 16), mat);
    sky.renderOrder = -1000; sky.frustumCulled = false; sky.name = 'sky';
    group.add(sky);
    anim.sky = mat;
  }

  /* ---------------- wet ground: road + sidewalks (analytic streak reflections) ---------------- */
  const groundMat = (kind) => clipShader({
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...uLights, uTime: { value: 0 }, uKind: { value: kind } },
    vertexShader: /* glsl */`
      #include <fog_pars_vertex>
      varying vec3 vW;
      void main(){ vW = (modelMatrix * vec4(position, 1.0)).xyz; vec4 mvPosition = viewMatrix * vec4(vW, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      ${HASH}
      ${FOG}
      uniform vec4 uLP[${NL}]; uniform vec3 uLC[${NL}];
      uniform float uTime, uKind;
      varying vec3 vW;
      // expanding rain ripple rings; returns ring intensity
      float ripples(vec2 p, float t){
        float acc = 0.0;
        for (int k = 0; k < 2; k++){
          vec2 q = p * (k == 0 ? 2.2 : 3.1) + float(k) * 7.3;
          vec2 id = floor(q), f = fract(q) - 0.5;
          vec2 o = h22(id) - 0.5;
          float ph = fract(t * (0.9 + h21(id + 3.0) * 0.6) + h21(id));
          float r = length(f - o * 0.6);
          float ring = smoothstep(0.03, 0.0, abs(r - ph * 0.45)) * (1.0 - ph);
          acc += ring;
        }
        return acc;
      }
      void main(){
        vec2 p = vW.xz;
        vec3 V = cameraPosition - vW;
        float dist = length(V);
        vec3 dv = -V / dist;
        float wet, base, sigA, sigE;
        vec3 col;
        float puddle = smoothstep(0.55, 0.75, vn(p * 0.35) * 0.7 + vn(p * 1.3) * 0.3);
        if (uKind < 0.5) {
          // asphalt with tram rails
          base = 0.012 + vn(p * 9.0) * 0.006;
          col = vec3(base);
          wet = mix(0.55, 1.0, puddle);
          sigA = mix(0.012, 0.004, puddle); sigE = mix(0.12, 0.05, puddle);
        } else {
          // concrete slabs, kerb line
          vec2 sl = fract(p / vec2(1.5, 1.5));
          float joint = 1.0 - smoothstep(0.0, 0.02, sl.x) * smoothstep(0.0, 0.02, sl.y) * smoothstep(1.0, 0.98, sl.x) * smoothstep(1.0, 0.98, sl.y);
          base = 0.05 + vn(p * 4.0) * 0.015 + h21(floor(p / 1.5)) * 0.012;
          col = vec3(base) * vec3(1.0, 0.97, 0.93) * (1.0 - joint * 0.5);
          wet = mix(0.35, 0.9, puddle) * (1.0 - joint * 0.5);
          sigA = mix(0.02, 0.006, puddle); sigE = mix(0.18, 0.07, puddle);
        }
        float rip = ripples(p, uTime);
        float shimmer = (vn(p * vec2(3.0, 14.0) + uTime * vec2(0.0, 1.7)) - 0.5) * 0.012;
        float az1 = atan(dv.x, dv.z);
        float el1 = asin(clamp(dv.y, -1.0, 1.0));
        vec3 refl = vec3(0.0), diff = vec3(0.0);
        for (int i = 0; i < ${NL}; i++){
          vec4 lp = uLP[i];
          if (lp.y < -5.0) continue;
          vec3 L = vec3(lp.x, ${(2 * ROAD_Y).toFixed(3)} - lp.y, lp.z);
          vec3 w = L - cameraPosition;
          float wl = length(w);
          vec3 dw = w / wl;
          float daz = az1 - atan(dw.x, dw.z) + shimmer;
          daz = mod(daz + 3.14159265, 6.2831853) - 3.14159265;
          float del = el1 - asin(clamp(dw.y, -1.0, 1.0));
          float sa = sigA * lp.w * (1.0 + 6.0 / wl);
          float s = exp(-daz * daz / (sa * sa)) * exp(-del * del / (sigE * sigE));
          refl += uLC[i] * s;
          // diffuse pool on the ground from the source
          vec3 tl = vec3(lp.x, lp.y, lp.z) - vW;
          float dd = dot(tl, tl);
          diff += uLC[i] * (lp.y > 0.0 ? 1.0 : 0.0) * clamp(tl.y / sqrt(dd), 0.0, 1.0) / (1.0 + dd * 0.6) * 0.5;
        }
        // streaks break up into ripple glints
        refl *= wet * (0.65 + rip * 1.4);
        col += diff * base * 6.0 + refl * 0.55;
        col += vec3(0.02, 0.025, 0.035) * wet * 0.4; // sky sheen
        // rails
        if (uKind < 0.5) {
          for (int r = 0; r < 4; r++){
            float rz = ${STREET.laneA.toFixed(2)} + (r < 2 ? 0.0 : ${(STREET.laneB - STREET.laneA).toFixed(2)}) + (mod(float(r), 2.0) < 0.5 ? -0.72 : 0.72);
            float rl = smoothstep(0.035, 0.0, abs(p.y - rz));
            col = mix(col, vec3(0.02) + refl * 1.6 + diff * 0.2, rl);
          }
        }
        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
      }`,
    fog: true,
  });
  {
    const roadMat = groundMat(0), walkMat = groundMat(1);
    anim.ground = [roadMat, walkMat];
    const W = 140;
    const pg = (z0, z1, y) => { const g = new THREE.PlaneGeometry(W, z0 - z1); g.rotateX(-Math.PI / 2); g.translate(0, y, (z0 + z1) / 2); return g; };
    const road = new THREE.Mesh(pg(STREET.road[0], STREET.road[1], ROAD_Y), roadMat);
    const walks = new THREE.Mesh(mergeGeometries([pg(STREET.walkNear[0], STREET.walkNear[1], 0), pg(STREET.walkFar[0], STREET.walkFar[1], 0), pg(STREET.walkFar[1], -60, 0)]), walkMat);
    for (const m of [road, walks]) { m.castShadow = true; group.add(m); }
    // kerbs
    const kerbMat = new THREE.MeshStandardMaterial({ color: 0x2a2826, roughness: 0.4 });
    const kg = [STREET.road[0], STREET.road[1]].map((z) => { const k = new THREE.BoxGeometry(W, 0.16, 0.18); k.translate(0, -0.07, z + (z === STREET.road[0] ? -0.09 : 0.09)); return k; });
    group.add(new THREE.Mesh(mergeGeometries(kg), kerbMat));
  }

  /* ---------------- facades across the street ---------------- */
  {
    const list = [
      { x: 0, w: 16, h: 26, tone: '#1d1714', lit: 0.3 },
      { x: 16, w: 12, h: 34, tone: '#2a2119', lit: 0.4, fire: true },
      { x: 28, w: 8, h: 18, tone: '#211612', lit: 0.45, shop: ['#5a7a5a', '#203520'], awning: '#14402a' },
      { x: 36, w: 8, h: 12.5, tone: '#16100e', lit: 0.2 },                      // cinema (custom front)
      { x: 44, w: 12, h: 7.6, tone: '#1b1512', lit: 0.5, shop: ['#ffcf8a', '#c47a3a'], awning: '#6a1414' }, // diner
      { x: 56, w: 8, h: 9.5, tone: '#1a1310', lit: 0.5, shop: ['#7ab0b0', '#203f44'], awning: '#0f2f30' },  // bar
      { x: 64, w: 10, h: 30, tone: '#2b2019', lit: 0.42, tower: true, fire: true },
      { x: 74, w: 12, h: 22, tone: '#1f1915', lit: 0.36, shop: ['#e0b070', '#6a4020'] },
      { x: 86, w: 14, h: 32, tone: '#241c16', lit: 0.33, tower: true },
    ];
    const blocks = { total: 100, list };
    const tex = facadeCanvas(blocks);
    const mat = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.55, 1.45, 1.35), alphaTest: 0.5, fog: true });
    const geos = [];
    const pym = 44;
    for (const b of list) {
      const g = new THREE.PlaneGeometry(b.w, b.h + 2.4);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) {
        uv.setX(i, (b.x + uv.getX(i) * b.w) / 100);
        uv.setY(i, uv.getY(i) * ((b.h + 2.4) / pym));
      }
      const depth = (b.h > 20 ? -1.2 : 0) + rnd() * 0.3;
      g.translate(b.x - 50 + b.w / 2, (b.h + 2.4) / 2, STREET.facadeZ + depth);
      geos.push(g);
      // dark side returns where depths differ
      const side = new THREE.PlaneGeometry(1.6, b.h); side.rotateY(Math.PI / 2);
      side.translate(b.x - 50, b.h / 2, STREET.facadeZ - 0.4);
      side.deleteAttribute('uv'); side.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(side.attributes.position.count * 2).fill(0.001), 2));
      geos.push(side);
    }
    const f = new THREE.Mesh(mergeGeometries(geos), mat);
    f.name = 'facades';
    group.add(f);
    // second row (taller, behind), simple dark masses with sparse lights
    anim.facades = f;
  }

  /* ---------------- distant skyline ---------------- */
  {
    const geos = [];
    const r = mulberry32(5);
    const addTower = (x, z, w, d, h, crown = 0) => {
      let g = new THREE.BoxGeometry(w, h, d); g.translate(x, h / 2, z); geos.push(g);
      // setbacks
      let hh = h, ww = w, dd = d;
      for (let k = 0; k < crown; k++) {
        ww *= 0.72; dd *= 0.72; const sh = h * 0.08;
        g = new THREE.BoxGeometry(ww, sh, dd); g.translate(x, hh + sh / 2, z); geos.push(g); hh += sh;
      }
      return hh;
    };
    for (let i = 0; i < 70; i++) {
      const x = (r() - 0.5) * 900, z = -140 - r() * 520;
      if (Math.abs(x) < 70 && z > -400) continue;
      addTower(x, z, 20 + r() * 40, 20 + r() * 40, 40 + Math.pow(r(), 2) * 160, r() < 0.3 ? 2 : 0);
    }
    // mid row just behind the street (gives the gaps depth)
    for (let i = 0; i < 26; i++) {
      const x = -130 + i * 10 + r() * 6, z = -60 - r() * 30;
      if (Math.abs(x) < 16) continue;
      addTower(x, z, 9 + r() * 8, 12, 30 + r() * 40, 0);
    }
    const g = mergeGeometries(geos.map((q) => q.toNonIndexed()));
    const mat = clipShader({
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */`
        varying vec3 vW; varying vec3 vN;
        void main(){ vW = (modelMatrix * vec4(position, 1.0)).xyz; vN = normal; vec4 mvPosition = viewMatrix * vec4(vW, 1.0);
          // @clip
          gl_Position = projectionMatrix * mvPosition; }`,
      fragmentShader: /* glsl */`
        ${HASH}
        varying vec3 vW; varying vec3 vN; uniform float uTime;
        void main(){
          vec2 q = abs(vN.x) > 0.5 ? vW.zy : vW.xy;
          vec2 cell = floor(q / vec2(3.2, 3.6));
          vec2 f = fract(q / vec2(3.2, 3.6));
          float win = step(0.2, f.x) * step(f.x, 0.8) * step(0.25, f.y) * step(f.y, 0.75);
          float lit = step(0.72, h21(cell + floor(vW.x * 0.01) * 13.0));
          vec3 wc = mix(vec3(1.0, 0.72, 0.4), vec3(0.75, 0.85, 1.0), step(0.85, h21(cell * 1.7)));
          vec3 col = vec3(0.006, 0.006, 0.009) + wc * win * lit * 0.9;
          if (abs(vN.y) > 0.5) col = vec3(0.004);
          float dist = length(vW - cameraPosition);
          float haze = 1.0 - exp(-dist * 0.0032);
          float lowMist = exp(-max(vW.y, 0.0) * 0.012);
          vec3 hz = vec3(0.075, 0.045, 0.04);
          col = mix(col, hz, clamp(haze * (0.55 + lowMist * 0.45), 0.0, 0.96));
          gl_FragColor = vec4(col, 1.0);
        }`,
      fog: false,
    });
    const sk = new THREE.Mesh(g, mat);
    sk.name = 'skyline';
    group.add(sk);
    // the hero tower: a floodlit deco crown with a spire, far away behind the street
    const hx = -60, hz = -900;
    const tg = [];
    let h = 0;
    const tb = (w, hh, d) => { const b = new THREE.BoxGeometry(w, hh, d); b.translate(hx, h + hh / 2, hz); tg.push(b.toNonIndexed()); h += hh; };
    tb(70, 120, 70); tb(52, 30, 52); tb(40, 22, 40); tb(30, 16, 30);
    const crownBase = h;
    // stepped arches of the crown
    for (let k = 0; k < 6; k++) { const w = 26 - k * 4; tb(w, 7, w); }
    const spire = new THREE.ConeGeometry(2.4, 46, 8); spire.translate(hx, h + 23, hz); tg.push(spire.toNonIndexed());
    const crownTop = h;
    const hero = new THREE.Mesh(mergeGeometries(tg), clipShader({
      uniforms: { uTime: { value: 0 }, uBase: { value: crownBase }, uTop: { value: crownTop } },
      vertexShader: /* glsl */`
        varying vec3 vW; varying vec3 vN;
        void main(){ vW = (modelMatrix * vec4(position, 1.0)).xyz; vN = normal; vec4 mvPosition = viewMatrix * vec4(vW, 1.0);
          // @clip
          gl_Position = projectionMatrix * mvPosition; }`,
      fragmentShader: /* glsl */`
        ${HASH}
        varying vec3 vW; varying vec3 vN; uniform float uTime, uBase, uTop;
        void main(){
          vec2 q = abs(vN.x) > 0.5 ? vW.zy : vW.xy;
          vec2 cell = floor(q / vec2(3.0, 3.6)); vec2 f = fract(q / vec2(3.0, 3.6));
          float win = step(0.25, f.x) * step(f.x, 0.75) * step(0.3, f.y) * step(f.y, 0.7);
          vec3 col = vec3(0.008) + vec3(1.0, 0.75, 0.45) * win * step(0.6, h21(cell)) * 0.8;
          float up = smoothstep(uBase - 30.0, uTop, vW.y);
          // floodlit crown: warm white wash, brighter toward the top, with vertical ribs
          float rib = 0.6 + 0.4 * step(0.5, fract((abs(vN.x) > 0.5 ? vW.z : vW.x) * 0.35));
          col = mix(col, vec3(1.6, 1.25, 0.85) * rib * (0.35 + up * 0.9), smoothstep(uBase - 32.0, uBase, vW.y));
          float dist = length(vW - cameraPosition);
          float haze = 1.0 - exp(-dist * 0.0021);
          col = mix(col, vec3(0.075, 0.045, 0.04), clamp(haze * (0.7 - up * 0.35), 0.0, 0.95));
          gl_FragColor = vec4(col, 1.0);
        }`,
      fog: false,
    }));
    hero.name = 'hero-tower';
    group.add(hero);
    // aviation beacon
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(1.4, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 0.4, 0.2), fog: false }));
    beacon.position.set(hx, crownTop + 47, hz);
    group.add(beacon);
    anim.beacon = beacon;
    // searchlight beams sweeping the clouds from the tower
    const beamMat = clipShader({
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */`
        varying vec2 vUv; void main(){ vUv = uv; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          // @clip
          gl_Position = projectionMatrix * mvPosition; }`,
      fragmentShader: /* glsl */`
        varying vec2 vUv; void main(){ float a = (1.0 - vUv.y) * smoothstep(0.5, 0.0, abs(vUv.x - 0.5)); gl_FragColor = vec4(vec3(0.5, 0.45, 0.38) * a * 0.32, 1.0); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    });
    anim.beams = [];
    for (let i = 0; i < 2; i++) {
      const bg = new THREE.PlaneGeometry(26, 900, 1, 1); bg.translate(0, 450, 0);
      const b = new THREE.Mesh(bg, beamMat);
      b.position.set(hx, crownTop, hz);
      group.add(b);
      anim.beams.push(b);
    }
  }

  /* ---------------- cinema, marquee, neon signs ---------------- */
  {
    const fz = STREET.facadeZ;
    const dark = new THREE.MeshStandardMaterial({ color: 0x0c0a0a, roughness: 0.5, metalness: 0.5 });
    const neonMat = (t, col, k = 3) => new THREE.MeshBasicMaterial({ map: t, color: new THREE.Color(col).multiplyScalar(k), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true });
    // ROXY vertical sign (mounted flat on the facade, angled slightly toward the hotel)
    const roxyPanel = new THREE.Mesh(new THREE.BoxGeometry(1.5, 6.4, 0.25), dark);
    roxyPanel.position.set(-9.6, 7.5, fz + 0.6); group.add(roxyPanel);
    const rc = document.createElement('canvas'); rc.width = 256; rc.height = 1024;
    const rx = rc.getContext('2d');
    rx.textAlign = 'center'; rx.textBaseline = 'middle'; rx.font = '900 190px "Inter Tight", Arial, sans-serif';
    rx.shadowColor = '#ff3a9a'; rx.shadowBlur = 40; rx.strokeStyle = '#ff3a9a'; rx.lineWidth = 12;
    ['R', 'O', 'X', 'Y'].forEach((ch, i) => { rx.strokeText(ch, 128, 140 + i * 248); });
    rx.shadowBlur = 0; rx.strokeStyle = '#fff'; rx.lineWidth = 3; ['R', 'O', 'X', 'Y'].forEach((ch, i) => rx.strokeText(ch, 128, 140 + i * 248));
    const roxyT = new THREE.CanvasTexture(rc); roxyT.colorSpace = THREE.SRGBColorSpace;
    const roxy = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 6.0), neonMat(roxyT, 0xff5ab0, 3.2));
    roxy.position.set(-9.6, 7.5, fz + 0.74); group.add(roxy);
    anim.roxy = roxy;
    // marquee canopy with chaser bulbs and letters
    const marq = new THREE.Mesh(new THREE.BoxGeometry(7.2, 1.3, 1.6), dark);
    marq.position.set(-9.6, 3.9, fz + 0.9); group.add(marq);
    const marqText = new THREE.Mesh(new THREE.PlaneGeometry(6.6, 0.95), new THREE.MeshBasicMaterial({ map: signCanvas([
      { text: 'NOW SHOWING', size: 54, y: 0.28, tracking: 14, weight: 800 }, { text: 'GRAND HOTEL', size: 96, y: 0.68, tracking: 8, weight: 900 },
    ], { w: 1024, h: 160, bg: '#f4ead2', fg: '#1a1210' }), color: new THREE.Color(1.6, 1.45, 1.2), fog: true }));
    marqText.position.set(-9.6, 3.9, fz + 1.71); group.add(marqText);
    // chaser bulbs: points with animated phase
    const bulbs = [];
    const addRow = (x0, x1, y, z) => { const n = Math.round((x1 - x0) / 0.16); for (let i = 0; i <= n; i++) bulbs.push(x0 + (x1 - x0) * i / n, y, z); };
    addRow(-13.2, -6.0, 4.58, fz + 1.72); addRow(-13.2, -6.0, 3.22, fz + 1.72);
    for (let y = 4.6; y < 10.6; y += 0.18) { bulbs.push(-10.38, y, fz + 0.75, -8.82, y, fz + 0.75); }
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.Float32BufferAttribute(bulbs, 3));
    const idx = new Float32Array(bulbs.length / 3).map((_, i) => i);
    bg.setAttribute('aIdx', new THREE.BufferAttribute(idx, 1));
    const bulbMat = clipShader({
      uniforms: { uTime: { value: 0 }, uSize: { value: 0.24 }, uScale: { value: 400 } },
      vertexShader: /* glsl */`
        attribute float aIdx; uniform float uTime, uSize, uScale; varying float vOn;
        void main(){ vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          // @clip
          gl_Position = projectionMatrix * mvPosition;
          vOn = step(0.5, fract((aIdx - uTime * 7.0) / 3.0));
          gl_PointSize = uSize * uScale / -mvPosition.z; }`,
      fragmentShader: /* glsl */`
        varying float vOn; void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d);
          gl_FragColor = vec4(vec3(2.6, 1.9, 1.1) * (0.25 + vOn * 0.75) * a * a, 1.0); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    });
    const chaser = new THREE.Points(bg, bulbMat); chaser.frustumCulled = false; group.add(chaser);
    anim.chaser = bulbMat;
    // other neon
    const sign = (text, col, x, y, w, h, opts = {}, k = 3) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), neonMat(neonCanvas(text, { color: col, ...opts }), col, k));
      m.position.set(x, y, fz + (opts.dz ?? 0.35)); group.add(m); return m;
    };
    anim.bar = sign('Bar & Grill', '#38e8e0', 9.8, 5.5, 5.2, 1.3, { size: 150, italic: true, weight: 600, tracking: 4 }, 3.0);
    anim.open = sign('OPEN ALL NIGHT', '#ff3a2a', -2.4, 4.0, 3.4, 0.85, { size: 110, weight: 800, tracking: 8, dz: 0.4 }, 3.4);
    anim.coffee = sign('COFFEE', '#ffd04a', 3.0, 6.3, 3.2, 0.8, { size: 150, weight: 900, tracking: 18 }, 2.6);
    anim.drugs = sign('DRUGS', '#5aff7a', -21.0, 5.2, 3.6, 1.0, { size: 160, weight: 900, tracking: 22 }, 2.4);
    anim.hotelSign = sign('HOTEL MAJESTIC', '#ff6a3a', 26.0, 12.0, 6.6, 1.1, { size: 120, weight: 800, tracking: 10 }, 2.2);
    // diner awning lights glow
  }

  /* ---------------- street lamps ---------------- */
  {
    const iron = new THREE.MeshStandardMaterial({ color: 0x101412, roughness: 0.45, metalness: 0.7 });
    const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(5.0, 3.6, 2.1), fog: true });
    const geos = [], gGeos = [];
    const pole = flutedShaft(0.07, 3.6, 12, 0.012, 1, 3);
    for (const [x, z] of lamps) {
      const b = new THREE.CylinderGeometry(0.18, 0.24, 0.5, 12); b.translate(x, 0.25, z); geos.push(b.toNonIndexed());
      const p = pole.clone(); p.translate(x, 0.5, z); geos.push(p.toNonIndexed());
      const c = new THREE.CylinderGeometry(0.16, 0.1, 0.12, 12); c.translate(x, 4.1, z); geos.push(c.toNonIndexed());
      const t = new THREE.ConeGeometry(0.17, 0.3, 12); t.translate(x, 4.62, z); geos.push(t.toNonIndexed());
      const s = new THREE.SphereGeometry(0.2, 16, 12); s.scale(1, 1.3, 1); s.translate(x, 4.3, z); gGeos.push(s.toNonIndexed());
    }
    const strip = (g) => { for (const n of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(n)) g.deleteAttribute(n); return g; };
    group.add(new THREE.Mesh(mergeGeometries(geos.map(strip)), iron));
    group.add(new THREE.Mesh(mergeGeometries(gGeos.map(strip)), glow));
    // rain halos
    const haloT = glowCanvas(128, [[0, 'rgba(255,255,255,0.9)'], [0.2, 'rgba(255,255,255,0.3)'], [1, 'rgba(255,255,255,0)']]);
    group.add(glowBillboards(lamps.map(([x, z]) => [x, 4.3, z, 3.2]), haloT, new THREE.Color(1.3, 0.85, 0.45)));
  }

  /* ---------------- rain ---------------- */
  {
    const count = 7000;
    const base = new THREE.PlaneGeometry(1, 1); base.translate(0, 0.5, 0);
    const g = new THREE.InstancedBufferGeometry();
    g.setIndex(base.index); g.setAttribute('position', base.attributes.position); g.setAttribute('uv', base.attributes.uv);
    const a = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      a[i * 4] = (rnd() - 0.5) * 70;
      a[i * 4 + 1] = -21.7 - rnd() * 26;
      a[i * 4 + 2] = rnd();
      a[i * 4 + 3] = 7.5 + rnd() * 3.5;
    }
    g.setAttribute('aRain', new THREE.InstancedBufferAttribute(a, 4));
    g.instanceCount = count;
    const mat = clipShader({
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...uLights, uTime: { value: 0 } },
      vertexShader: /* glsl */`
        #include <fog_pars_vertex>
        attribute vec4 aRain; uniform float uTime; uniform vec4 uLP[${NL}]; uniform vec3 uLC[${NL}];
        varying vec2 vUv; varying vec3 vCol;
        void main(){
          float H = 16.0;
          float y = mod(aRain.z * H - uTime * aRain.w, H) - 0.2;
          vec3 c = vec3(aRain.x + y * 0.06, y, aRain.y);
          vec3 toCam = cameraPosition - c; toCam.y = 0.0; toCam = normalize(toCam);
          vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toCam));
          float len = 0.42 + aRain.w * 0.03;
          vec3 wp = c + right * (position.x * 0.03) + vec3(0.06, 1.0, 0.0) * (position.y * len);
          vUv = uv;
          vec3 lit = vec3(0.07, 0.085, 0.11);
          for (int i = 0; i < ${NL}; i++){ vec4 lp = uLP[i]; if (lp.y < -5.0) continue; vec3 d = lp.xyz - c; lit += uLC[i] * lp.w / (1.0 + dot(d, d) * 0.9) * 0.6; }
          vCol = lit;
          vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
          // @clip
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */`
        ${FOG}
        varying vec2 vUv; varying vec3 vCol;
        void main(){ float a = smoothstep(0.0, 0.3, vUv.y) * smoothstep(1.0, 0.6, vUv.y) * smoothstep(0.5, 0.0, abs(vUv.x - 0.5));
          gl_FragColor = vec4(vCol * a * 1.15, 1.0);
          #include <fog_fragment>
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true,
    });
    const rain = new THREE.Mesh(g, mat);
    rain.frustumCulled = false; rain.name = 'rain';
    group.add(rain);
    anim.rain = mat;
  }

  /* ---------------- passing car (with lights) ---------------- */
  {
    const car = new THREE.Group(); car.name = 'car';
    const paint = new THREE.MeshPhysicalMaterial({ color: new THREE.Color().setRGB(0.02, 0.035, 0.03), roughness: 0.25, metalness: 0.4, clearcoat: 1, clearcoatRoughness: 0.08 });
    const chrome = new THREE.MeshStandardMaterial({ color: 0xdddddd, metalness: 1, roughness: 0.15 });
    const tyre = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.8 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x050607, roughness: 0.1, metalness: 0.5 });
    const head = new THREE.MeshBasicMaterial({ color: new THREE.Color(8, 7, 5.5), fog: true });
    const tail = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 0.25, 0.15), fog: true });
    const parts = new Map();
    const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
      const g = geo.index ? geo.toNonIndexed() : geo;
      for (const n of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(n)) g.deleteAttribute(n);
      g.applyMatrix4(M(x, y, z, rx, ry, rz));
      if (!parts.has(mat)) parts.set(mat, []);
      parts.get(mat).push(g);
    };
    add(new RoundedBoxGeometry(4.4, 0.55, 1.62, 3, 0.18), paint, 0, 0.62, 0);
    add(new RoundedBoxGeometry(2.3, 0.72, 1.46, 3, 0.22), paint, -0.35, 1.18, 0);
    add(new THREE.BoxGeometry(2.1, 0.46, 1.48), glass, -0.35, 1.2, 0);
    add(new RoundedBoxGeometry(1.4, 0.36, 1.1, 2, 0.12), paint, 1.6, 0.98, 0);
    add(new THREE.BoxGeometry(0.08, 0.5, 0.6), chrome, 2.22, 0.78, 0);
    for (const sx of [-1.45, 1.45]) for (const sz of [-0.78, 0.78]) {
      add(new THREE.CylinderGeometry(0.36, 0.36, 0.22, 20), tyre, sx, 0.36, sz, Math.PI / 2, 0, 0);
      add(new THREE.CylinderGeometry(0.5, 0.5, 0.4, 20, 1, true, Math.PI / 2, Math.PI), paint, sx, 0.4, sz, Math.PI / 2, 0, 0);
    }
    for (const sz of [-0.55, 0.55]) {
      add(new THREE.SphereGeometry(0.13, 16, 10), chrome, 2.12, 0.95, sz);
      add(new THREE.CircleGeometry(0.11, 16), head, 2.255, 0.95, sz, 0, Math.PI / 2, 0);
      add(new THREE.SphereGeometry(0.06, 10, 8), tail, -2.22, 0.85, sz);
    }
    // headlight beams through the rain
    const beamMat = clipShader({
      uniforms: {},
      vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition; }`,
      fragmentShader: /* glsl */`varying vec2 vUv; void main(){ float a = pow(vUv.y, 2.0) * 0.16; gl_FragColor = vec4(vec3(1.0, 0.92, 0.75) * a, 1.0); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    for (const sz of [-0.55, 0.55]) {
      const cg = new THREE.ConeGeometry(1.6, 12, 16, 1, true); cg.translate(0, -6, 0); cg.rotateZ(Math.PI / 2);
      add(cg, beamMat, 2.25, 0.95, sz);
    }
    for (const [mat, geos] of parts) { const m = new THREE.Mesh(mergeGeometries(geos), mat); m.castShadow = false; car.add(m); }
    car.add(glowBillboards([[2.3, 0.95, -0.55, 1.4], [2.3, 0.95, 0.55, 1.4]], glowCanvas(), new THREE.Color(1.6, 1.4, 1.1)));
    car.position.set(-200, ROAD_Y, STREET.laneA);
    car.visible = false;
    group.add(car);
    anim.car = { group: car, t: -1, next: 4, dir: 1, lane: STREET.laneA, speed: 11 };
  }

  return { group, anim, uLights };
}

/* ------------------------------------------------------------------ */
/* Rain on glass: running drops, trails and beads; outside colours seen through them. */

export function rainGlassMaterial() {
  return clipShader({
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */`
      varying vec3 vW;
      void main(){ vW = (modelMatrix * vec4(position, 1.0)).xyz; vec4 mvPosition = viewMatrix * vec4(vW, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition; }`,
    fragmentShader: /* glsl */`
      ${HASH}
      varying vec3 vW; uniform float uTime;
      // static beads: returns (mask, vertical offset inside the bead)
      vec2 beads(vec2 p, float scale, float t){
        vec2 q = p * scale; vec2 id = floor(q); vec2 f = fract(q) - 0.5;
        vec2 o = (h22(id) - 0.5) * 0.6;
        float r = 0.08 + h21(id + 7.0) * 0.2;
        float life = fract(t * 0.05 + h21(id + 3.0));
        r *= smoothstep(0.0, 0.05, life) * smoothstep(1.0, 0.7, life) * step(0.35, h21(id + 11.0));
        vec2 d = (f - o) * vec2(1.0, 0.85);
        float m = smoothstep(r, r * 0.6, length(d));
        return vec2(m, d.y / max(r, 1e-3));
      }
      // running drops in columns, with a trail of tiny beads above them
      vec2 runners(vec2 p, float t){
        float colW = 0.055;
        float cx = floor(p.x / colW);
        float rnd = h11(cx * 13.7);
        float speed = 0.06 + rnd * 0.22;
        float cyc = 3.0 + rnd * 4.0;
        float y = p.y + t * speed + rnd * 40.0;
        float seg = floor(y / cyc);
        float fy = fract(y / cyc) * cyc;              // 0..cyc, drop head near 0
        float wig = sin(p.y * 31.0 + cx) * 0.12 + sin(p.y * 9.0) * 0.15;
        float lx = (fract(p.x / colW) - 0.5 - wig * 0.4) * colW;
        float on = step(0.45, h21(vec2(cx, seg)));
        float head = smoothstep(0.012, 0.004, length(vec2(lx, (fy - 0.02) * 0.7))) * on;
        float trail = smoothstep(0.004, 0.0015, abs(lx)) * smoothstep(1.4, 0.05, fy) * step(0.03, fy) * on;
        trail *= step(0.4, fract(fy * 28.0 + rnd));
        return vec2(head, trail);
      }
      void main(){
        vec2 p = vW.xy;
        float t = uTime;
        float px = length(fwidth(p));                 // metres per pixel
        float detail = smoothstep(0.008, 0.002, px);  // fade fine drops when far away
        vec2 b1 = beads(p, 38.0, t);
        vec2 b2 = beads(p + 3.7, 70.0, t * 1.3);
        vec2 rn = runners(p, t);
        float m = max(max(b1.x, b2.x * 0.8), max(rn.x, rn.y * 0.8)) * detail;
        float oy = b1.x > b2.x ? b1.y : b2.y;
        // a drop is a tiny inverted lens: city glow below shows at its top, dark sky at its bottom
        vec3 low = vec3(0.55, 0.32, 0.22) + vec3(0.3, 0.05, 0.2) * vn(p * 1.5 + 4.0);
        vec3 sky = vec3(0.02, 0.025, 0.04);
        vec3 inner = mix(sky, low, smoothstep(0.6, -0.6, oy));
        float rim = smoothstep(0.4, 1.0, abs(oy)) * 0.6;
        vec3 col = mix(inner, vec3(0.0), rim);
        // warm specular from the lobby lights on the top-left of each bead
        col += vec3(1.0, 0.75, 0.45) * smoothstep(-0.2, -0.7, oy) * 0.4;
        float a = m * 0.75;
        // overall wet film + faint interior reflection
        vec3 V = normalize(cameraPosition - vW);
        float fres = pow(1.0 - abs(V.z), 3.0);
        vec3 film = vec3(0.06, 0.05, 0.045) + vec3(0.25, 0.16, 0.08) * fres;
        float fa = 0.07 + fres * 0.25 + (1.0 - detail) * 0.05;
        vec3 outc = mix(film, col, a);
        float oa = a + fa * (1.0 - a);
        gl_FragColor = vec4(outc, oa);
      }`,
    transparent: true, depthWrite: false,
  });
}

/* ------------------------------------------------------------------ */
/** Camera-facing additive glows in one draw call: items = [[x, y, z, size], ...] (object space). */
export function glowBillboards(items, map, color) {
  const base = new THREE.PlaneGeometry(1, 1);
  const g = new THREE.InstancedBufferGeometry();
  g.setIndex(base.index); g.setAttribute('position', base.attributes.position); g.setAttribute('uv', base.attributes.uv);
  const a = new Float32Array(items.length * 4);
  items.forEach((it, i) => a.set(it, i * 4));
  g.setAttribute('aGlow', new THREE.InstancedBufferAttribute(a, 4));
  g.instanceCount = items.length;
  const mat = clipShader({
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), map: { value: map }, uColor: { value: color } },
    vertexShader: /* glsl */`
      #include <fog_pars_vertex>
      attribute vec4 aGlow; varying vec2 vUv;
      void main(){
        vUv = uv;
        vec4 mvPosition = modelViewMatrix * vec4(aGlow.xyz, 1.0);
        mvPosition.xy += position.xy * aGlow.w;
        // @clip
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      #include <fog_pars_fragment>
      uniform sampler2D map; uniform vec3 uColor; varying vec2 vUv;
      void main(){ vec4 t = texture2D(map, vUv); gl_FragColor = vec4(uColor * t.rgb * t.a, 1.0);
        #include <fog_fragment>
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true,
  });
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false;
  return m;
}
