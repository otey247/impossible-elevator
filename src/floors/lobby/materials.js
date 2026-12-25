import * as THREE from 'three';
import { tex, canvas } from './kit.js';
import { floorLayoutCanvas } from './textures.js';
import { loadTextures } from '../../core/assets.js';
import neroUrl from '../../assets/lobby/nero.webp?url';
import veinsUrl from '../../assets/lobby/veins.webp?url';
import travertineUrl from '../../assets/lobby/travertine.webp?url';
import ebonyUrl from '../../assets/lobby/ebony.webp?url';
import onyxUrl from '../../assets/lobby/onyx.webp?url';

export const loadStones = () => loadTextures(Object.fromEntries(Object.entries({ nero: neroUrl, veins: veinsUrl, travertine: travertineUrl, ebony: ebonyUrl, onyx: onyxUrl }).map(([k, url]) => [k, [url, { repeat: true, srgb: k !== 'veins' }]])));

/*
 * Every different set of features is another program to compile, which is most of the time this floor takes to build.
 * So plain materials carry a white picture where others have a real one, and the whole hall gets by with a handful.
 */
const WHITE = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); WHITE.colorSpace = THREE.SRGBColorSpace; WHITE.needsUpdate = true;
const smudges = { value: WHITE };
/** Handled metal: cloudy where it was wiped, tarnished in patches, bright at the height hands reach. Off (wear 0) for the rest. */
function handled(m, wear = 0) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWear = { value: wear }; sh.uniforms.uSmudge = smudges;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <project_vertex>', '#include <project_vertex>\nvAt = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt; uniform float uWear; uniform sampler2D uSmudge;').replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      if (uWear > 0.0) {
        vec2 q = vec2(vAt.x + vAt.z * 0.83, vAt.y);
        float wiped = textureLod(uSmudge, q * vec2(0.9, 0.55), 4.5).r, dabs = textureLod(uSmudge, q.yx * 2.3 + 0.31, 3.6).r, hand = exp(-pow((vAt.y - 1.05) * 2.2, 2.0));
        float dull = clamp(smoothstep(0.08, 0.34, wiped) * 0.75 + smoothstep(0.12, 0.42, dabs) * 0.45 - hand * 0.3, 0.0, 1.0);
        roughnessFactor = clamp(roughnessFactor + uWear * (dull * 0.34 - 0.05), 0.08, 1.0);
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.62, 0.50, 0.40), uWear * dull * 0.6);
      }`);
  };
  m.customProgramCacheKey = () => 'lobby-std';
  return m;
}
export const std = ({ wear, ...o }) => handled(new THREE.MeshStandardMaterial({ map: WHITE, emissiveMap: WHITE, ...o }), wear);
export const cutout = (o) => std({ alphaTest: 0.45, side: THREE.DoubleSide, ...o }); // also for thin things seen from both sides
export const clear = (o) => std({ transparent: true, side: THREE.DoubleSide, forceSinglePass: true, ...o });
/** Let a material made elsewhere share the program of the plain ones. */
export const likePlain = (m) => { if (m.type === 'MeshStandardMaterial' && !m.map) { m.map = m.emissiveMap = WHITE; handled(m); } };
export const lacquered = (o) => new THREE.MeshPhysicalMaterial({ map: WHITE, clearcoat: 1, ...o });

/** All shared lobby materials. Linear colours via setRGB. `stones`: what loadStones gave. */
export function lobbyMaterials(L, stones) {
  const c = (r, g, b) => new THREE.Color().setRGB(r, g, b);

  const { nero, travertine: trav, ebony: eb, onyx: onyxT, veins } = stones; smudges.value = veins;
  const stoneBlack = lacquered({ map: nero, roughness: 0.16, metalness: 0, clearcoat: 0.7, clearcoatRoughness: 0.06 });

  const gold = std({ color: c(1.0, 0.72, 0.36), metalness: 1, roughness: 0.22, wear: 1 });
  const goldSatin = std({ color: c(0.92, 0.66, 0.34), metalness: 1, roughness: 0.40, wear: 0.8 });
  // brass strips set into the marble: foot-worn, so they glint rather than mirror the chandelier
  const inlay = std({ color: c(0.8, 0.58, 0.3), metalness: 1, roughness: 0.4 });

  const travertine = std({ map: trav, roughness: 0.62, color: c(0.92, 0.86, 0.8) });

  const ebony = lacquered({ map: eb, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1 });

  const plaster = std({ color: c(0.55, 0.45, 0.33), roughness: 0.88 });
  const plasterDark = std({ color: c(0.2, 0.15, 0.11), roughness: 0.85 });

  const onyx = std({ map: onyxT, emissiveMap: onyxT, emissive: c(1, 0.82, 0.6), emissiveIntensity: 0.38, roughness: 0.42, color: c(0.4, 0.3, 0.2) });

  const bulb = new THREE.MeshBasicMaterial({ color: c(3.4, 2.25, 1.3) });
  const opal = std({ color: c(0.1, 0.08, 0.06), emissive: c(1, 0.78, 0.52), emissiveIntensity: 2.0, roughness: 0.4 });
  const leather = lacquered({ color: c(0.1, 0.022, 0.015), roughness: 0.6, clearcoat: 0.35, clearcoatRoughness: 0.42 });
  const lacquer = lacquered({ color: c(0.008, 0.007, 0.007), roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.05 });
  const velvet = std({ color: c(0.2, 0.012, 0.02), roughness: 0.95 });
  const drape = cutout({ color: c(0.025, 0.08, 0.06), roughness: 0.9 });
  const paper = std({ color: c(0.78, 0.72, 0.6), roughness: 0.9 });
  const glassDark = lacquered({ color: c(0.02, 0.03, 0.03), roughness: 0.05, metalness: 0.2, clearcoat: 1 });
  const greenGlass = lacquered({ color: c(0.01, 0.12, 0.05), emissive: c(0.05, 0.4, 0.15), emissiveIntensity: 0.6, roughness: 0.1, clearcoat: 1 });
  const bakelite = lacquered({ color: c(0.01, 0.008, 0.006), roughness: 0.3, clearcoat: 0.8 });
  const soil = std({ color: c(0.03, 0.02, 0.015), roughness: 1 });
  const trunk = std({ color: c(0.12, 0.08, 0.045), roughness: 0.9 });
  const suitcase = std({ color: c(0.28, 0.14, 0.06), roughness: 0.6 });
  const suitcase2 = std({ color: c(0.07, 0.11, 0.1), roughness: 0.6 });

  /* -------- marble floor with inlay layout, veining, grout and fake planar reflection -------- */
  const layout = tex(floorLayoutCanvas(L), { aniso: 16 });
  layout.wrapS = layout.wrapT = THREE.ClampToEdgeWrapping;
  const floor = new THREE.MeshStandardMaterial({ map: layout, roughness: 0.14, metalness: 0, transparent: true });
  floor.onBeforeCompile = (sh) => {
    sh.uniforms.uVein = { value: veins };
    sh.uniforms.uColZ = { value: new THREE.Vector4(...L.colZ) };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWPos;
        uniform sampler2D uVein;
        uniform vec4 uColZ;
        float fh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float gridLines(vec2 q, float w){ vec2 f = fract(q); vec2 fw = fwidth(q); vec2 a = smoothstep(vec2(0.0), fw * 1.2 + w, f) * smoothstep(vec2(0.0), fw * 1.2 + w, 1.0 - f); return 1.0 - a.x * a.y; }
        float groutMask = 0.0;
        float floorRefl = 0.0;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec2 fp = vWPos.xz;
          vec3 base = diffuseColor.rgb;
          float lum = dot(base, vec3(0.2126, 0.7152, 0.0722));
          float dark = 1.0 - smoothstep(0.015, 0.09, lum);
          float v1 = texture2D(uVein, fp * 0.41).r;
          float v2 = texture2D(uVein, fp * 0.16 + vec2(0.37, 0.71)).r;
          float ax = abs(fp.x);
          // aisles: diagonal harlequin checker in two creams
          float aisle = step(${(L.naveW + 0.35).toFixed(2)}, ax) * step(ax, ${(8.4 - 0.02).toFixed(2)}) * step(fp.y, -0.62) * step(-20.38, fp.y);
          for (int i = 0; i < 4; i++) { float cz = uColZ[i]; if (abs(ax - ${L.colX.toFixed(2)}) < 0.77 && abs(fp.y - cz) < 0.77) aisle = 0.0; }
          vec2 dg = vec2(fp.x + fp.y, fp.x - fp.y) * 0.70710678 / 0.62;
          vec2 dc = floor(dg);
          float chk = mod(dc.x + dc.y, 2.0);
          // nave: square slabs
          float nave = step(ax, ${(L.naveW - 0.33).toFixed(2)}) * step(fp.y, -0.62) * step(-20.38, fp.y);
          float dm = length(fp - vec2(0.0, ${L.medZ.toFixed(2)}));
          float df = length(fp - vec2(0.0, ${L.fanZ.toFixed(2)}));
          nave *= step(${(L.medR + 0.03).toFixed(2)}, dm) * step(${(L.fanR + 0.02).toFixed(2)}, df);
          ${L.rosZ.map((z) => `nave *= step(0.64, length(fp - vec2(0.0, ${z.toFixed(2)})));`).join('\n')}
          vec2 nq = vec2(fp.x / 0.78 + 0.5, fp.y / 0.78);
          float slab = aisle > 0.5 ? fh(dc) : (nave > 0.5 ? fh(floor(nq)) : 0.5);
          base *= 0.94 + slab * 0.1;
          base = mix(base, base * vec3(0.8, 0.74, 0.66), chk * aisle);
          // veining
          base += dark * vec3(0.5, 0.49, 0.46) * pow(v1, 1.6) * 0.42;
          base *= 1.0 - (1.0 - dark) * (v2 * 0.22 + v1 * 0.1);
          groutMask = gridLines(dg, 0.006) * aisle + gridLines(nq, 0.004) * nave;
          base = mix(base, vec3(0.05, 0.045, 0.04) * (0.4 + (1.0 - dark)), groutMask * 0.55);
          diffuseColor.rgb = base;
          // reflectivity: polished black stone mirrors more; grazing angles mirror more
          vec3 Vd = normalize(cameraPosition - vWPos);
          float fres = pow(1.0 - clamp(Vd.y, 0.0, 1.0), 5.0);
          float refl = mix(0.13, 0.5, dark);
          refl = mix(refl, 0.8, fres * 0.85);
          refl *= 1.0 - groutMask * 0.7;
          floorRefl = refl;
          diffuseColor.a = 1.0 - refl;
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.5, groutMask);`)
      // the mirrored room already shows every lamp in the stone: keep only a soft sheen of direct specular
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.directSpecular *= 0.06;`);
  };
  floor.customProgramCacheKey = () => 'lobby-floor';

  return {
    stoneBlack, gold, goldSatin, inlay, travertine, ebony, plaster, plasterDark, onyx, bulb, opal, leather, lacquer, velvet, drape, paper,
    glassDark, greenGlass, bakelite, soil, trunk, suitcase, suitcase2, floor,
  };
}

/** Soft radial blob (contact shadow) material. */
export function blobMaterial() {
  const s = 128, cv = canvas(s, s), ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(0,0,0,0.75)'); g.addColorStop(0.5, 'rgba(0,0,0,0.35)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, s, s);
  const t = tex(cv, { clamp: true });
  return new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, color: 0x000000, opacity: 1 });
}
