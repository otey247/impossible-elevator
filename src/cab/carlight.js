import * as THREE from 'three';

/**
 * Light that comes into the car from outside: from the floor beyond the open doors, and through the windows during a
 * ride. No lamp is switched on for it. Every lit material of the car works out what reaches it: how much of the bright
 * doorway it sees, and whether the line from it to a passing lamp goes through a window. Edges are as soft as the
 * source is large. All of it rests at zero, where it costs one comparison.
 */
export function createCarLight() {
  const v3 = () => new THREE.Vector3(), v4 = () => new THREE.Vector4();
  return {
    uViewC: { value: v3() }, // brightness of the floor beyond the doors
    uViewKey: { value: v4() }, // where most of its light comes from, and how large that is
    uViewStir: { value: v4() }, // it comes through moving water (x) or leaves (y); time (z); how much of it is one strong lamp or sun (w)
    uViewPic: { value: -1 }, tView: { value: null }, // its picture, for reflections
    uOpen: { value: 0 }, // half the width of the opening
    uSlide: { value: 0 }, // how far each door leaf has moved
    uPaneC: { value: v3() }, // brightness seen through the windows
    uRay: { value: [v4(), v4(), v4()] }, uRayC: { value: [v3(), v3(), v3()] }, // lamps in the shaft: place and size, colour
  };
}

const PARS = /* glsl */`
uniform vec3 uViewC, uPaneC, uRayC[3]; uniform vec4 uViewStir, uViewKey, uRay[3]; uniform float uOpen, uSlide, uViewPic; uniform sampler2D tView;
const float DOORS = 0.06;
float softBox(vec2 q, vec4 box, float w) { vec2 a = clamp((q - box.xy) / w + 0.5, 0.0, 1.0) * clamp((box.zw - q) / w + 0.5, 0.0, 1.0); a = a * a * (3.0 - 2.0 * a); return a.x * a.y; }
vec3 cornerForm(vec3 a, vec3 b) { float c = clamp(dot(a, b), -0.9999, 0.9999); float t = acos(c); return cross(a, b) * (t / sin(t)); }
/** Light from an evenly bright upright rectangle in the plane of the doors, as a fraction of what it would give up close. */
float fromBox(vec3 p, vec3 n, vec4 box) {
  vec3 a = normalize(vec3(box.xy, DOORS) - p), b = normalize(vec3(box.zy, DOORS) - p), c = normalize(vec3(box.zw, DOORS) - p), d = normalize(vec3(box.xw, DOORS) - p);
  return max(dot(cornerForm(a, b) + cornerForm(b, c) + cornerForm(c, d) + cornerForm(d, a), n), 0.0) * 0.5;
}
/** How much of a lamp at l, of radius r, can be seen from p through the doorway or the two windows. */
float through(vec3 p, vec4 l, bool doorway) {
  float k = (p.z - DOORS) / max(p.z - l.z, 1e-3); vec2 q = mix(p.xy, l.xy, k); float w = 2.0 * l.w * k + 0.004 + 0.03 * (p.z - DOORS);
  if (doorway) return softBox(q, vec4(-uOpen, 0.0, uOpen, 2.1), w);
  q.x = abs(q.x); return softBox(q, vec4(0.095 + uSlide, 0.62, 0.355 + uSlide, 1.98), w);
}
/** Light drawn into threads by the surface of water: 1 on average. */
float threads(vec2 p, float t) {
  p += 0.60 * vec2(sin(p.y * 1.3 + t * 0.9), cos(p.x * 1.1 - t * 0.7)); p += 0.34 * vec2(sin(p.y * 2.9 - t * 1.3), cos(p.x * 2.6 + t * 1.1));
  float a = 1.0 - abs(sin(p.x) + sin(p.y)) * 0.5, b = 1.0 - abs(sin(p.x * 0.7 - p.y * 0.8 + t * 0.4) + cos(p.y * 0.9 + p.x * 0.5)) * 0.5;
  a *= a; b *= b; a *= a; b *= b; return 0.25 + 1.5 * a * a + 1.1 * b * b;
}
/** Soft spots between leaves that stir. */
float leaves(vec2 p, float t) {
  p += 0.12 * vec2(sin(t * 0.8 + p.y), sin(t * 0.6 + p.x * 1.4));
  float n = sin(p.x * 1.9 + 1.7 * sin(p.y * 0.9)) + sin(p.y * 2.3 + 1.4 * sin(p.x * 1.2 + 2.0)) + 0.7 * sin(p.x * 4.7 + p.y * 3.1);
  return 0.25 + 1.7 * smoothstep(-0.2, 1.3, n);
}`;

/*
 * The two lamps of the car stand for a wide lit ceiling. That ceiling is already seen in the environment, so a lacquered
 * or glazed surface must not show them again as round spots; metal, which has no other light, keeps them.
 */
const LAMPS = THREE.ShaderChunk.lights_fragment_begin.replace(/(getPointLightInfo\([\s\S]*?)(RE_Direct\([^;]*;)/, `$1{
		vec3 seenBefore = reflectedLight.directSpecular;
		#ifdef USE_CLEARCOAT
			vec3 coatBefore = clearcoatSpecularDirect;
		#endif
		$2
		float lampSeen = mix( UNROLLED_LOOP_INDEX == 0 ? 0.10 : 0.0, UNROLLED_LOOP_INDEX == 0 ? 1.0 : 0.6, metalnessFactor );
		reflectedLight.directSpecular = mix( seenBefore, reflectedLight.directSpecular, lampSeen );
		#ifdef USE_CLEARCOAT
			clearcoatSpecularDirect = mix( coatBefore, clearcoatSpecularDirect, lampSeen );
		#endif
		}`);

const MAIN = /* glsl */`
#include <lights_fragment_begin>
#ifdef STANDARD
if (uOpen + uPaneC.x + uPaneC.y + uPaneC.z > 0.0) {
  vec3 lp = ((vec4(-vViewPosition, 1.0) - viewMatrix[3]) * viewMatrix).xyz, ln = transformDirectionByInverseViewMatrix(geometryNormal, viewMatrix);
  vec3 got = vec3(0.0);
  if (uPaneC.x + uPaneC.y + uPaneC.z > 0.0 && lp.z > DOORS + 0.02) {
    got += uPaneC * (fromBox(lp, ln, vec4(-0.355 - uSlide, 0.62, -0.095 - uSlide, 1.98)) + fromBox(lp, ln, vec4(0.095 + uSlide, 0.62, 0.355 + uSlide, 1.98)));
    for (int i = 0; i < 3; i++) {
      if (uRayC[i].x + uRayC[i].y + uRayC[i].z <= 0.0) continue;
      vec3 to = uRay[i].xyz - lp; float far2 = dot(to, to);
      directLight.color = uRayC[i] * (through(lp, uRay[i], false) / (far2 + 0.3));
      directLight.direction = normalize((viewMatrix * vec4(to, 0.0)).xyz); directLight.visible = true;
      RE_Direct(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
    }
  }
  if (uOpen > 0.0 && lp.z > 0.0) {
    vec4 gap = vec4(-uOpen, 0.0, uOpen, 2.1);
    if (lp.z > DOORS + 0.01) got += uViewC * (2.0 * fromBox(lp, ln, gap));
    vec3 to = uViewKey.xyz - lp; vec2 aim = to.xy / max(-to.z, 0.2);
    float key = 8.0 * uViewStir.w * through(lp, uViewKey, true) * max(dot(normalize(to), ln), 0.0);
    if (uViewStir.x > 0.0) key *= threads(aim * 25.0, uViewStir.z); else if (uViewStir.y > 0.0) key *= leaves(aim * 9.0, uViewStir.z);
    got += uViewC * key;
    // what polished surfaces show of the view
    vec3 r = reflect(-transformDirectionByInverseViewMatrix(geometryViewDir, viewMatrix), ln);
    if (r.z < -0.02 && lp.z > DOORS) {
      float run = (DOORS - lp.z) / r.z, rough = material.roughness; vec2 q = (lp + r * run).xy;
      #ifdef USE_CLEARCOAT
        rough = mix(rough, material.clearcoatRoughness, step(0.2, material.clearcoat));
      #endif
      float w = 0.01 + 1.5 * rough * rough * run + 0.12 * rough; float seen = softBox(q, gap, w);
      vec3 view = uViewC;
      if (uViewPic >= 0.0) { vec3 c = textureLod(tView, vec2((uViewPic + clamp(q.x / 1.15 + 0.5, 0.06, 0.94)) / 7.0, clamp(q.y / 2.3 + 0.04, 0.02, 0.98)), clamp(log2(w * 110.0), 0.0, 4.5)).rgb; view *= c * 2.6; }
      reflectedLight.directSpecular += view * seen * (material.specularColorBlended * material.dfg.x + material.specularF90 * material.dfg.y);
      #ifdef USE_CLEARCOAT
        clearcoatSpecularDirect += view * seen * (0.04 + 0.96 * pow(1.0 - saturate(dot(geometryClearcoatNormal, geometryViewDir)), 5.0));
      #endif
    }
  }
  reflectedLight.directDiffuse += got * BRDF_Lambert(material.diffuseContribution);
}
#endif`;

/** Teach a lit material of the car to receive it. */
export function receiveCarLight(mat, uniforms) {
  if (!mat.isMeshStandardMaterial || mat.userData.carLight) return;
  mat.userData.carLight = true;
  const before = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  mat.onBeforeCompile = (sh, r) => {
    before.call(mat, sh, r);
    Object.assign(sh.uniforms, uniforms);
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${PARS}`)
      .replace('#include <lights_fragment_begin>', MAIN.replace('#include <lights_fragment_begin>', LAMPS));
  };
  mat.customProgramCacheKey = () => `${key}|carlight`;
}
