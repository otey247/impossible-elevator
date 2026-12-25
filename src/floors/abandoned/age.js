import * as THREE from 'three';

/*
 * Every surface of this car knows two ages: as it left the factory, and as it is now. Which one it shows is decided
 * per pixel by two fronts that run through the room as growing, ragged spheres. Front A turns the years back, front B
 * brings them down again. With both at rest (radius below zero) the car is as old as it can get.
 */

export const REACH = 4; // a front with this radius has passed the last corner of the car
export const HATCH = { x0: 0.1, x1: 0.62, z0: -1.82, z1: -1.28, y: 2.45 };
HATCH.cx = (HATCH.x0 + HATCH.x1) / 2; HATCH.cz = (HATCH.z0 + HATCH.z1) / 2;

/** Uniforms shared by all aged materials. */
export const U = {
  uFrontA: { value: new THREE.Vector4(0, 0.02, -1.62, -1) },
  uFrontB: { value: new THREE.Vector4(0.42, 1.8, -2.14, -1) },
  uGlow: { value: 0 }, // brightness of the fronts themselves
  uPower: { value: 1 }, // the lamps of the car as new
  uTau: { value: 0 }, // the car's own clock, which can run backward
  uHatch: { value: new THREE.Vector4(HATCH.x0, HATCH.z0, HATCH.x1, HATCH.z1) },
  tWalls: { value: null }, tGrime: { value: null },
};

export const GLSL_AGE = /* glsl */`
  uniform vec4 uFrontA, uFrontB, uHatch; uniform float uGlow, uPower, uTau;
  uniform sampler2D tWalls, tGrime;
  float ageFire, ageHalo, ageRot; // the glowing line of front A, the glow around both, the dark edge of front B
  /** 1: decades old, 0: new. n (about -0.5 to 0.5) makes the front ragged. */
  float ageOf(vec3 p, float n) {
    float a = uFrontA.w - distance(p, uFrontA.xyz) + n * 0.50, b = uFrontB.w - distance(p, uFrontB.xyz) + n * 0.60;
    float gone = smoothstep(0.0, 0.40, b), fresh = smoothstep(0.0, 0.55, a) * (1.0 - gone);
    ageFire = exp(-a * a * 9000.0) + 0.16 * exp(-a * a * 420.0);
    ageHalo = exp(-abs(a) * 6.0); ageRot = smoothstep(-0.16, 0.02, b) * smoothstep(0.45, 0.05, b);
    return 1.0 - fresh;
  }
  /** Metres from the edge of the escape hatch (negative inside it). */
  float hatchEdge(vec2 xz) { vec2 d = abs(xz - (uHatch.xy + uHatch.zw) * 0.5) - (uHatch.zw - uHatch.xy) * 0.5; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
`;

/** The same rule for the parts that are moved from JavaScript. */
export function ageAt(x, y, z) {
  const A = U.uFrontA.value, B = U.uFrontB.value, s = THREE.MathUtils.smoothstep;
  const a = A.w - Math.hypot(x - A.x, y - A.y, z - A.z), b = B.w - Math.hypot(x - B.x, y - B.y, z - B.z);
  return 1 - s(a, 0, 0.55) * (1 - s(b, 0, 0.4));
}

const VERT = /* glsl */`
  { vec4 w = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    w = instanceMatrix * w;
  #endif
    vAgeP = (modelMatrix * w).xyz; }`;

const FRAG_PARS = /* glsl */`
  varying vec3 vAgeP, vAgeN;
  ${GLSL_AGE}
  float K, N01, rust, ageBump; vec2 Q; vec4 G, G2; // age here, noise, corrosion, relief in metres, a flat map of this face, grime
  vec3 ageNormal(vec3 n, float h, vec3 P) {
    vec3 sx = dFdx(P), sy = dFdy(P), r1 = cross(sy, n), r2 = cross(n, sx);
    float det = dot(sx, r1);
    return normalize(abs(det) * n - sign(det) * (clamp(dFdx(h), -0.002, 0.002) * r1 + clamp(dFdy(h), -0.002, 0.002) * r2));
  }`;

const START = /* glsl */`
  vec3 an = abs(vAgeN);
  Q = an.x > max(an.y, an.z) ? vAgeP.zy : an.z > an.y ? vAgeP.xy : vAgeP.xz;
  G = texture2D(tGrime, Q * 0.83 + vAgeN.xy * 0.21); G2 = texture2D(tGrime, Q * 3.9 + 0.31);
  N01 = (texture2D(tGrime, Q * 0.31 + vAgeN.zx * 0.37).r - 0.42) * 1.5 + (G.r - 0.42) * 0.5 + (G2.r - 0.42) * 0.10;
  K = ageOf(vAgeP, N01); rust = 0.0; ageBump = 0.0;`;

const DUST = /* glsl */`
  { diffuseColor.rgb *= mix(vec3(1.0), vec3(0.62, 0.55, 0.43) * (0.6 + 0.5 * G2.g), K);
    float lie = (0.42 + 0.45 * smoothstep(0.2, 0.9, vAgeN.y)) * (0.45 + 0.9 * G2.r) + 0.35 * smoothstep(0.5, 0.0, vAgeP.y);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.088, 0.074, 0.056) * (0.6 + 0.8 * G.r), clamp(lie, 0.0, 0.92) * K); rust = max(rust, 0.7 * K); }`;

const corrode = (extra, old) => /* glsl */`
  { float field = G.r * 0.72 + G2.r * 0.32 + 0.16 * smoothstep(1.0, 0.0, vAgeP.y) + 0.14 * G.b ${extra}, limit = mix(1.35, 0.53, K);
    rust = smoothstep(0.0, 0.07, field - limit);
    float rim = smoothstep(-0.10, 0.0, field - limit) * (1.0 - rust), deep = smoothstep(0.05, 0.30, field - limit);
    vec3 base = diffuseColor.rgb;
    ${old}
    diffuseColor.rgb = mix(base, diffuseColor.rgb, smoothstep(0.0, 0.45, K));
    ageBump = rust * (0.0004 + 0.0011 * G2.g) - 0.0005 * K * smoothstep(0.55, 0.2, G2.g);
  }`;

const STEEL = /* glsl */`
    vec3 dull = base * mix(vec3(0.34, 0.31, 0.27), vec3(0.62, 0.58, 0.52), G2.g) * (1.0 - 0.45 * rim);
    vec3 flake = mix(vec3(0.026, 0.012, 0.008), vec3(0.20, 0.072, 0.024), smoothstep(0.25, 0.85, G2.g * 0.7 + G2.r * 0.45 - deep * 0.25));
    flake = mix(flake, vec3(0.34, 0.145, 0.042), 0.55 * smoothstep(0.55, 0.85, G2.g) * (1.0 - deep));
    dull = mix(dull, vec3(0.085, 0.040, 0.019), clamp(G.b * 0.9 + rim * 0.35, 0.0, 0.8));
    diffuseColor.rgb = mix(dull, flake, rust);`;

const BRASS = /* glsl */`
    vec3 dull = base * mix(vec3(0.10, 0.085, 0.066), vec3(0.24, 0.21, 0.165), smoothstep(0.40, 0.9, G2.g)) * (1.0 - 0.4 * rim);
    vec3 green = mix(vec3(0.045, 0.115, 0.088), vec3(0.17, 0.33, 0.26), smoothstep(0.3, 0.8, G2.g));
    diffuseColor.rgb = mix(dull, mix(green, vec3(0.050, 0.030, 0.018), smoothstep(0.45, 0.62, G2.r)), rust);`;

/* The veneer: `walls.webp` says where the glue has let go and where water has been. Its thickness is real relief. */
const WOOD = /* glsl */`
  vec2 W = an.x > an.z ? vec2(sign(vAgeN.x) * (vAgeP.z + 0.12) / 2.08 + (vAgeN.x > 0.0 ? 0.03 : 0.46), vAgeP.y / 2.45) : vec2(vAgeP.x / 2.08 + 0.13, vAgeP.y / 2.45);
  const vec2 e = vec2(1.3 / 1024.0, 0.0);
  vec2 w = texture2D(tWalls, W).rg; float px = texture2D(tWalls, W + e.xy).r, py = texture2D(tWalls, W + e.yx).r;
  float limit = mix(1.02, 0.445, smoothstep(0.0, 1.0, K));
  vec3 lifted = smoothstep(vec3(limit - 0.13), vec3(limit), vec3(w.r, px, py)), torn = step(vec3(limit), vec3(w.r, px, py));
  vec3 relief = K * mix(lifted * 0.0022 + vec3(w.r, px, py) * 0.007, vec3(-0.0010), torn);
  vec2 slope = clamp((relief.yz - relief.x) / vec2(0.00264, 0.0031), -1.3, 1.3);
  vec3 fresh = diffuseColor.rgb;
  float lum = dot(fresh, vec3(0.30, 0.55, 0.15));
  float dark = clamp((0.50 - w.g) * 3.4, 0.0, 1.0), pale = clamp((w.g - 0.53) * 3.2, 0.0, 1.0) * (0.35 + 0.65 * G2.r);
  // the lacquer has gone, the sun and the damp have eaten the figure, and what is left is grey brown and uneven
  float even = dot(textureLod(map, vMapUv, 6.0).rgb, vec3(0.30, 0.55, 0.15)), worn = smoothstep(0.30, 0.62, G.r * 0.7 + G2.r * 0.3);
  float grain = mix(lum, even, 0.30 + 0.35 * worn);
  vec3 old = mix(mix(fresh, grain * vec3(1.22, 0.93, 0.70), 0.72), vec3(grain * 1.35) * vec3(1.06, 0.95, 0.82) + 0.006, worn * 0.8) * (0.50 + 0.75 * G2.g);
  old = mix(old, vec3(0.150, 0.122, 0.086), pale * 0.55);
  // under the veneer: rough core stock, the grain running across it, with the glue still on
  float core = texture2D(map, vMapUv.yx * vec2(1.9, 0.33) + 0.17).g;
  vec3 ply = mix(vec3(0.060, 0.038, 0.022), vec3(0.185, 0.125, 0.072), smoothstep(0.02, 0.22, core) * 0.7 + 0.5 * (G2.r - 0.3)) * (0.75 + 0.5 * G.g);
  ply = mix(ply, vec3(0.24, 0.20, 0.145), 0.38 * smoothstep(0.55, 0.75, G2.b + G2.g * 0.5));
  float gap = torn.x * smoothstep(0.02, 0.2, K);
  float nook = gap * (1.0 - smoothstep(limit, limit + 0.035, w.r)); // the shadow under a lifted edge
  old = mix(old, ply * (1.0 - 0.75 * nook), gap);
  old *= 1.0 - 0.55 * lifted.x * (1.0 - gap) * smoothstep(0.45, 0.7, G2.g);
  old = mix(old, vec3(0.012, 0.0105, 0.0075), dark * (0.93 - 0.18 * gap));
  diffuseColor.rgb = mix(fresh, old, smoothstep(0.0, 0.7, K));
  rust = max(gap, mix(0.0, 0.85, worn));`;

const WOOD_NORMAL = /* glsl */`
  { vec3 along = an.x > an.z ? vec3(0.0, 0.0, sign(vAgeN.x)) : vec3(1.0, 0.0, 0.0);
    normal = normalize(normal - (viewMatrix * vec4(along * slope.x + vec3(0.0, slope.y, 0.0), 0.0)).xyz); }`;

const HOLE = /* glsl */`
  float he = hatchEdge(vAgeP.xz);
  if (he < 0.0 && K > 0.5 + N01 * 0.3) discard;`;

/** What each kind of surface does to the base colour, and to the rest. */
const KINDS = {
  wood: { color: WOOD, normal: WOOD_NORMAL },
  /** Sheets of veneer that have come away (see sheets.js): walnut on the face, bare wood and glue on the back. */
  veneer: {
    vary: 'varying vec3 vSheet;',
    color: /* glsl */`
      bool under = vSheet.z > 9.0; // the bare patch the sheet has left behind
      // veneer splits cleanly along the grain and tears into tongues across it
      bool side = mod(vSheet.z, 10.0) > 2.0;
      float seed = fract(vSheet.z), grainwise = side ? vSheet.x : vSheet.y, crosswise = side ? vSheet.y : vSheet.x;
      float tongue = texture2D(tGrime, vec2(crosswise * 0.21 + seed, 0.37)).b * 0.7 + texture2D(tGrime, vec2(crosswise * 0.75 + seed, 0.61)).r * 0.5;
      float wander = texture2D(tGrime, vec2(seed, grainwise * 0.31)).r * 0.10;
      float ends = side ? min(grainwise - tongue * 0.26, 1.0 - grainwise - fract(tongue * 1.7) * 0.22) : 1.0 - grainwise - tongue * 0.36;
      float sides = (side ? 1.0 - crosswise : min(crosswise, 1.0 - crosswise)) - wander, rim = min(ends, sides);
      if ((under || K > 0.2) && rim < 0.0 || under && K < 0.35) discard;
      if (!under && K < 0.02) discard; // flat again: the wall itself is as good
      vec3 fresh = diffuseColor.rgb; float lum = dot(fresh, vec3(0.30, 0.55, 0.15));
      vec3 old = mix(fresh, lum * vec3(1.12, 0.95, 0.78), 0.55) * (0.75 + 0.5 * G2.g);
      if (under || !gl_FrontFacing) old = mix(vec3(0.075, 0.048, 0.028), vec3(0.185, 0.130, 0.080), smoothstep(0.02, 0.2, lum) * 0.5 + 0.6 * G2.g - 0.1) * (0.6 + 0.6 * G.g);
      if (under) old *= 0.25 + 0.75 * smoothstep(0.0, 0.07, rim) * smoothstep(0.0, 0.25, vSheet.y + 0.05);
      old = mix(old, vec3(dot(old, vec3(0.4))) * vec3(1.05, 0.95, 0.82), 0.35) * (1.0 - 0.6 * smoothstep(0.35, 0.7, G.r));
      diffuseColor.rgb = mix(fresh, old, smoothstep(0.0, 0.7, K)); rust = 0.8;`,
    // veneer is thin: the underside of a sheet glows with the light that falls on its face
    after: 'reflectedLight.indirectDiffuse += BRDF_Lambert(material.diffuseColor) * max(gridC[0], vec3(0.0)) * (gl_FrontFacing ? 0.3 : 4.0) * K;',
  },
  steel: { color: corrode('', STEEL), bump: true },
  brass: { color: corrode('- 0.05', BRASS), bump: true },
  ceiling: { color: HOLE + corrode('+ 0.42 * smoothstep(0.75, 0.0, he + (G.r - 0.4) * 0.7) + 0.05', STEEL), bump: true },
  paint: { color: DUST },
  /** The board behind the mirror: hardboard, with the mastic that held the glass. */
  board: {
    vary: 'varying float vEdge;',
    color: /* glsl */`
      diffuseColor.rgb = mix(vec3(0.065, 0.041, 0.024), vec3(0.165, 0.112, 0.066), G2.g * 0.6 + 0.4 * texture2D(tGrime, Q * vec2(0.7, 6.0)).r) * (0.5 + 0.8 * G2.b);
      vec4 blob = texture2D(tGrime, Q * 2.1 + 0.6);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.036, 0.032, 0.028), 0.9 * smoothstep(0.50, 0.56, blob.r));
      diffuseColor.rgb *= mix(1.0, 0.22, smoothstep(0.72, 1.0, vEdge)); rust = 1.0; ageBump = 0.0015 * smoothstep(0.48, 0.60, blob.r);`,
    bump: true,
  },
  /** Terrazzo, silt and standing water; `wet`, `ripple` and the uniforms come from fx.js. */
  floor: {
    color: /* glsl */`
      vec2 p = vAgeP.xz, toDrip = p - uDripPos;
      vec3 fresh = diffuseColor.rgb;
      float low = vn(p * 1.7 + 3.0) * 0.55 + vn(p * 4.3) * 0.3 + vn(p * 11.0) * 0.15 + 0.38 * smoothstep(1.3, 0.1, length(toDrip)); // it sags toward the drip
      low -= 0.62 * (1.0 - uWet);
      wet = smoothstep(0.47, 0.60, low) * smoothstep(0.2, 0.9, K);
      float damp = smoothstep(0.26, 0.50, low);
      // rings from the last three drops
      float last = floor((uTau - 3.1) / 3.1);
      for (int i = 0; i < 3; i++) {
        float age = uTau - (last - float(i)) * 3.1 - 3.1;
        float r = length(toDrip) + 1e-4, front = age * 0.32;
        ripple += (toDrip / r) * cos((r - front) * 70.0) * exp(-age * 1.1) * smoothstep(front + 0.03, front - 0.02, r) * smoothstep(0.0, 0.03, r) / (1.0 + r * 6.0);
      }
      ripple += (vec2(vn(p * 14.0 + uTau * 0.6), vn(p * 14.0 - uTau * 0.5)) - 0.5) * 0.02;
      float edge = min(0.95 - abs(p.x), p.y + 2.2);
      float silt = smoothstep(0.24, 0.60, G.r * 0.72 + G2.r * 0.30 + 0.30 * smoothstep(0.30, 0.0, edge) + 0.16 * (vn(p * 2.3 + 9.0) - 0.5) + 0.10 * damp);
      vec3 mud = mix(vec3(0.052, 0.041, 0.028), vec3(0.150, 0.122, 0.086), G2.r * 0.75 + 0.35 * (G2.g - 0.3));
      mud = mix(mud, vec3(0.040, 0.050, 0.018), 0.55 * smoothstep(0.34, 0.46, low) * smoothstep(0.35, 0.6, G.r)); // algae where it stays wet
      vec3 worn = mix(fresh, vec3(dot(fresh, vec3(0.33))) * vec3(1.02, 0.94, 0.82), 0.7) * (0.22 + 0.32 * G2.g);
      worn *= mix(0.12, 1.0, smoothstep(0.15, 0.9, G.a));
      vec3 old = mix(worn, mud, silt * 0.93);
      old = mix(old, vec3(0.17, 0.145, 0.105), 0.45 * smoothstep(0.035, 0.0, abs(low - 0.25)) * (1.0 - silt * 0.5)); // where the water once stood
      old *= mix(1.0, 0.34, damp);
      diffuseColor.rgb = mix(fresh, old, smoothstep(0.0, 0.7, K));
      ageBump = (silt * 0.0022 * (0.5 + G2.r) - 0.0009 * (1.0 - G.a)) * K * (1.0 - wet);
      rust = K * mix(mix(0.62, 1.0, silt), 0.30, damp);
      vec3 V = normalize(cameraPosition - vAgeP), N = normalize(vec3(-ripple.x, 1.0, -ripple.y));
      float shine = 0.42 + 0.58 * pow(1.0 - max(dot(N, V), 0.0), 3.0);
      diffuseColor.a = 1.0 - uMirror * wet * clamp(shine * (1.0 + dot(ripple, V.xz) * 3.0), 0.0, 0.95);`,
    bump: true,
    rough: 'roughnessFactor = mix(roughnessFactor, 0.05, wet);',
  },
  /** Bark, roots and moss (see growth.js). */
  plant: { color: /* glsl */`float tuft = texture2D(tGrime, vAgeP.xz * 11.0 + vAgeP.y * 7.0).g; diffuseColor.rgb *= (0.25 + 1.5 * tuft) * (0.6 + 0.8 * G2.r); rust = 0.95; ageBump = 0.0030 * tuft;`, bump: true },
  leaf: {
    vary: 'varying vec3 vLeaf; uniform sampler2D tLeaves; uniform float uBeam, uDoor;',
    color: /* glsl */`
      vec4 blade = texture2D(tLeaves, vLeaf.xy);
      blade.rgb *= mix(vec3(0.42, 0.47, 0.40), vec3(1.08, 0.96, 0.84), fract(vLeaf.z * 7.3)) * (0.65 + 0.6 * G2.g);
      blade.rgb = mix(blade.rgb, vec3(0.100, 0.088, 0.066), 0.38 * smoothstep(0.35, 0.65, G2.r)); // dust
      diffuseColor = vec4(blade.rgb, min(blade.a * 1.2, 1.0)); rust = 0.0;`,
    // light comes through a leaf: from the hatch, and from the good car
    glow: /* glsl */`{
      float drop = max(2.45 - vAgeP.y, 0.0); vec2 q = abs(vAgeP.xz - (uHatch.xy + uHatch.zw) * 0.5 - vec2(0.05, 0.12) * drop) / ((uHatch.zw - uHatch.xy) * 0.5 * (1.0 + 0.10 * drop));
      totalEmissiveRadiance += pow(diffuseColor.rgb, vec3(0.85)) * (vec3(0.50, 0.68, 0.62) * uBeam * smoothstep(1.15, 0.75, max(q.x, q.y)) + vec3(0.30, 0.17, 0.05) * uDoor * smoothstep(-2.2, 0.0, vAgeP.z));
    }`,
  },
  /** These bring their own look (see mirror.js). */
  pane: { color: '' },
  piece: { color: '', rough: 'metalnessFactor = 1.0 - rust; roughnessFactor = mix(0.05, 0.92, rust);' },
  /** Things that were not there when the car was new. */
  old: { color: /* glsl */`if (K < clamp(0.55 + N01 * 0.7, 0.05, 0.95)) discard;${DUST.replaceAll('0.92', '0.55')}` },
  /** Yellowed acrylic from the ceiling light: mottled, streaked, and letting some light through. */
  plastic: {
    color: /* glsl */`if (K < clamp(0.55 + N01 * 0.7, 0.05, 0.95)) discard;
      diffuseColor.rgb *= mix(vec3(0.16, 0.12, 0.07), vec3(0.85, 0.80, 0.70), smoothstep(0.15, 0.65, 1.0 - G.r * 0.9 - G.b * 0.6 + 0.35 * (G2.g - 0.5)));
      diffuseColor.rgb *= mix(0.4, 1.0, smoothstep(0.1, 0.5, G.a)) * mix(0.35, 1.0, smoothstep(0.0, 0.16, vAgeP.y + 0.05 * G2.r)); rust = 0.35 + 0.6 * G.r;`,
  },
  bare: { color: /* glsl */`if (K < clamp(0.55 + N01 * 0.7, 0.05, 0.95)) discard;` },
  /** Glass over a lamp: grey with dust once the lamp is dead. */
  lamp: { color: /* glsl */`diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.055, 0.047, 0.036) * (0.5 + G2.r), K); rust = K;`, lamp: true },
  /** The ceiling light: yellowed, stained, and broken away round the hatch. */
  diffuser: {
    color: /* glsl */`${HOLE}
      float shard = he + (G.r - 0.42) * 0.55 + (G2.a - 0.8) * 0.06 - 0.05;
      if (shard < 0.0 && K > 0.5) discard;
      vec3 aged = mix(vec3(0.27, 0.215, 0.125), vec3(0.105, 0.070, 0.034), smoothstep(0.25, 0.75, G.r + 0.4 * smoothstep(0.35, 0.0, shard)));
      aged *= (1.0 - 0.75 * smoothstep(0.012, 0.0, shard)) * mix(0.35, 1.0, smoothstep(0.1, 0.5, G.a)) * (0.6 + 0.6 * G2.g);
      diffuseColor.rgb = mix(diffuseColor.rgb, aged, K); rust = 0.55 * K;`,
    lamp: true,
  },
};

const ADDED = /* glsl */`
  totalEmissiveRadiance += uGlow * (ageFire * smoothstep(0.38, 0.62, G2.r) * G2.g * vec3(1.5, 0.56, 0.12) + ageHalo * diffuseColor.rgb * vec3(1.9, 0.95, 0.36));`;

/**
 * Give a material its second age. The material is changed in place: pass a clone if others use it.
 * vertex: { pars, move } moves its vertices first: `move` sets `vec3 moved` and `objectNormal`.
 */
export function aged(mat, kind, vertex = null) {
  const k = KINDS[kind], before = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  const lit = !mat.isMeshBasicMaterial;
  mat.onBeforeCompile = (sh, r) => {
    before.call(mat, sh, r);
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vAgeP, vAgeN;${vertex ? GLSL_AGE + vertex.pars : ''}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${vertex?.move ?? ''}`)
      .replace('#include <begin_vertex>', vertex ? 'vec3 transformed = moved;' : '#include <begin_vertex>')
      .replace('#include <project_vertex>', `#include <project_vertex>${VERT}\n${lit ? 'vAgeN = normalize(mat3(modelMatrix) * objectNormal);' : 'vAgeN = vec3(0.0, 0.0, 1.0);'}`);
    let f = sh.fragmentShader.replace('#include <common>', `#include <common>${FRAG_PARS}${k.vary ?? ''}`)
      .replace('#include <map_fragment>', `#include <map_fragment>\n${START}\n${k.color}\ndiffuseColor.rgb *= 1.0 - 0.8 * ageRot;`);
    if (lit) {
      f = f.replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, mix(min(roughnessFactor + 0.30, 0.8), 0.96, rust), smoothstep(0.0, 0.6, K));
        metalnessFactor *= 1.0 - max(rust * 0.94, 0.12 * K);${k.rough ?? ''}`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${k.normal || ''}${k.bump ? 'normal = ageNormal(normal, ageBump, -vViewPosition);' : ''}`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${k.lamp ? 'totalEmissiveRadiance *= pow(1.0 - K, 3.0) * uPower;' : ''}${k.glow ?? ''}${ADDED}`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
#ifdef LIGHT_GRID
${k.after ?? ''}
#endif`)
        .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        #ifdef USE_CLEARCOAT
          material.clearcoat *= 1.0 - smoothstep(0.0, 0.5, K);
        #endif`);
    } else f = f.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= mix(uPower, 0.02, K);');
    sh.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => `${key}|age:${kind}`;
  return mat;
}

/** Grey pictures laid out on one sheet become the channels of one texture. boxes: [x, y, w, h] in pixels, for r, g, b, a. */
export function channels(img, boxes, w, h, { repeat = false } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true }), n = boxes.length === 3 ? 4 : boxes.length, out = new Uint8Array(w * h * n).fill(255);
  boxes.forEach((b, k) => {
    x.drawImage(img, ...b, 0, 0, w, h);
    const d = x.getImageData(0, 0, w, h).data;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) out[((h - 1 - j) * w + i) * n + k] = d[(j * w + i) * 4]; // bottom row first
  });
  const t = new THREE.DataTexture(out, w, h, [0, THREE.RedFormat, THREE.RGFormat, 0, THREE.RGBAFormat][n]);
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.unpackAlignment = 1;
  if (repeat) { t.wrapS = THREE.RepeatWrapping; t.wrapT = repeat === 'x' ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping; }
  t.needsUpdate = true;
  return t;
}
