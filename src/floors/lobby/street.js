import * as THREE from 'three';
import { clipShader } from '../common.js';
import { loadTexture } from '../../core/assets.js';
import { NOISE, shared, layers, cityMaterial, takeStrip } from './city/look.js';
import { buildCity, CITY } from './city/plan.js';
import { buildLife, LANES } from './city/life.js';
import frontsUrl from '../../assets/lobby/facades.webp?url';
import roomsUrl from '../../assets/lobby/rooms.webp?url';
import shopsUrl from '../../assets/lobby/shops.webp?url';
import signsUrl from '../../assets/lobby/signs.webp?url';

/* The rainy night outside Halcyon House: everything here lives beyond z = -21.3 (see city/plan.js for the lie of the land). */

const picture = async (url) => { const i = new Image(); i.src = url; await i.decode(); return i; };
export async function loadStreet() {
  const [fronts, rooms, shops, signs] = await Promise.all([picture(frontsUrl), picture(roomsUrl), picture(shopsUrl), loadTexture(signsUrl, { srgb: false })]);
  return { fronts: layers(fronts, 6, 3, { gray: 3, repeat: true }), rooms: layers(rooms, 4, 4), shops: layers(shops, 2, 4), signs };
}

export function buildStreet(world, { renderer, assets, quality }) {
  const group = new THREE.Group(), U = shared(), strip = { value: null }, high = quality === 'high'; group.name = 'street';
  const city = buildCity(), ground = new THREE.Mesh(city.geometry, cityMaterial(U, { ...assets, strip }));
  ground.name = 'city'; ground.frustumCulled = false;
  const life = buildLife(U, { ...city, maps: { ...assets, strip }, high });
  group.add(ground, life.group, buildSky(U)); world.scene.add(group);

  // out along the avenue, a pause, and back to the end of the line in front of the hotel, where it waits
  let line = 0; const tram = (s) => { s %= 150; const go = THREE.MathUtils.smootherstep(s, 8, 66), back = THREE.MathUtils.smootherstep(s, 78, 142); return 440 * (go - back); };
  const gone = life.drive.uGone.value, trams = life.drive.uTram.value, fall = life.rain.uFall.value, pace = { rain: 1, back: 1, cars: 1 };
  return {
    U, group,
    /** What the wet road reflects: the fronts and their signs, without anything that moves. Taken once everything else is in the scene, so that this and later pictures are drawn by the same programs. */
    mirrorFronts() {
      const hidden = [...world.scene.children.filter((o) => o !== group && !o.isLight && !o.isLightProbeGrid), ...life.group.children.filter((o) => o.name !== 'neon'), group.getObjectByName('sky')].filter((o) => o.visible);
      for (const o of hidden) o.visible = false;
      strip.value = takeStrip(renderer, world.scene);
      for (const o of hidden) o.visible = true;
    },
    pace, // the moment may slow the rain, turn part of it round, or hold up the traffic
    update(dt, t) {
      const drops = Math.max(Math.abs(pace.rain), Math.abs(pace.back));
      U.uTime.value = t; U.uRain.value += dt * drops; fall.x += dt * 9 * pace.rain; fall.y += dt * 9 * pace.back; life.rain.uStreak.value = Math.min(1, drops);
      gone.x += dt * LANES[0].speed * pace.cars; gone.y += dt * LANES[1].speed * pace.cars; gone.z += dt * LANES[2].speed * pace.cars;
      line += dt * pace.cars; trams.set(tram(line), tram(line + 92));
    },
    /** How far along the street the car is that passes the hotel. */
    passing: () => (gone.z + life.start[2][0]) % LANES[2].length - LANES[2].length / 2,
    /** The car that is about to swing round the corner, or just did, with its headlights on the hotel: metres past the corner. */
    turning() {
      let best = -1e3; for (const s of life.start[0]) { const a = (gone.x + s) % LANES[0].length - LANES[0].straight; if (Math.abs(a + 10) < Math.abs(best + 10)) best = a; }
      return best;
    },
  };
}

/** A low deck of cloud, lit from below by the city. */
function buildSky(U) {
  const sky = new THREE.Mesh(new THREE.SphereGeometry(3000, 32, 16), clipShader({
    defines: { NO_BEND: '' }, uniforms: U, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: /* glsl */`
      varying vec3 vDir; void main() { vDir = position; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition; }`,
    fragmentShader: /* glsl */`
      ${NOISE} uniform float uTime; uniform vec4 uHaze; varying vec3 vDir;
      float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * vn(p); p *= 2.03; a *= 0.5; } return s; }
      void main() {
        vec3 d = normalize(vDir); float y = max(d.y, 0.0); vec2 p = d.xz / (y + 0.10) * 1.4 + vec2(uTime * 0.012, uTime * 0.004);
        float c = fbm(p) * 0.75 + fbm(p * 2.9 + 3.1) * 0.35; vec3 lit = mix(uHaze.rgb * 1.25, vec3(0.036, 0.024, 0.030), smoothstep(0.0, 0.6, y));
        gl_FragColor = vec4(mix(lit * 0.55, lit * 1.15, smoothstep(0.30, 0.78, c)), 1.0); }`,
  }));
  sky.renderOrder = -1000; sky.frustumCulled = false; sky.name = 'sky';
  return sky;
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
      ${NOISE}
      varying vec3 vW; uniform float uTime;
      // static beads: returns (mask, vertical offset inside the bead)
      vec2 beads(vec2 p, float scale, float t){
        vec2 q = p * scale; vec2 id = floor(q); vec2 f = fract(q) - 0.5;
        vec2 o = (h22(id) - 0.5) * 0.6;
        float r = 0.08 + h21(id + 7.0) * 0.2;
        float life = fract(t * 0.05 + h21(id + 3.0));
        r *= smoothstep(0.0, 0.05, life) * smoothstep(1.0, 0.7, life) * step(0.35, h21(id + 11.0));
        vec2 d = (f - o) * vec2(1.0, 0.85);
        float m = r > 0.002 ? 1.0 - smoothstep(r * 0.6, r, length(d)) : 0.0;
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
        float head = (1.0 - smoothstep(0.003, 0.009, length(vec2(lx, (fy - 0.02) * 0.7)))) * on;
        float trail = (1.0 - smoothstep(0.0015, 0.004, abs(lx))) * (1.0 - smoothstep(0.05, 1.4, fy)) * step(0.03, fy) * on;
        trail *= step(0.4, fract(fy * 28.0 + rnd));
        return vec2(head, trail);
      }
      void main(){
        vec2 p = vW.xy;
        float t = uTime;
        float px = length(fwidth(p));                 // metres per pixel
        float detail = 1.0 - smoothstep(0.002, 0.008, px);  // fade fine drops when far away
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
