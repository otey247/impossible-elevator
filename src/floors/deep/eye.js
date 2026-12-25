import * as THREE from 'three';
import { clipShader } from '../common.js';
import { U, WATER_GLSL } from './env.js';
import { EYE, LAMP_GLSL, HIDE_VARYINGS, hideMaterial } from './leviathan.js';

/*
 * The eye. The ball is a real dome with a cornea that bulges wherever it looks; behind the cornea the shader
 * follows the bent line of sight down to an iris that lies half a metre deeper, so it swims against the pupil as
 * you move. The lids are sheets of the same hide that slide over the dome, and swell where the cornea passes.
 *
 * Eye space: x toward the snout, y up, z out of the head; the origin is the centre of the ball.
 */
const R = EYE.r;
const SHAPE = /* glsl */`
  uniform vec3 uGaze; uniform vec3 uLids; // open 0..1, upper and lower separately, and the third lid
  const float R = ${R.toFixed(2)}, WIDE = 0.82; // half width of the slit, radians
  // the cornea stands proud of the ball: height over it, and how fast that falls away
  vec2 cornea(vec3 d) { float psi = acos(clamp(dot(d, uGaze), -1.0, 1.0)), k = min(psi / 0.60, 1.0), c = cos(k * 1.5707963); return vec2(0.30 * c * c, -0.30 * sin(k * 3.1415926) * 1.5707963 / 0.60); }
  float slit(float a) { float k = clamp(a / WIDE, -1.0, 1.0); return pow(max(1.0 - k * k, 0.0), 0.72); }
  float seam(float a) { return -0.10 - 0.09 * a * a; } // where the lids meet, as an angle over the ball
  float rim(float a, float upper) { return seam(a) + slit(a - 0.05 * upper) * mix(-0.42 * uLids.y, 0.53 * uLids.x, upper); }
`;

export function buildEye({ tex, uniforms: body }) {
  const uniforms = {
    ...U, ...body, uIris: { value: tex.iris }, uGaze: { value: new THREE.Vector3(0, 0, 1) }, uLids: { value: new THREE.Vector3(1, 1, 0) },
    uPupil: { value: 0.62 }, uShine: { value: 0 }, uVisitor: { value: new THREE.Vector3(0, 1.6, 1.6) }, uCanthus: { value: new THREE.Vector2(Math.cos(-0.10), Math.sin(-0.10)) },
  };
  const ball = new THREE.SphereGeometry(R, 72, 44, 0, Math.PI, 0.18, Math.PI - 0.36); // the half that can be seen
  const mat = clipShader({
    uniforms,
    vertexShader: /* glsl */`
      ${SHAPE} varying vec3 vL, vWP; varying vec3 vEyeL;
      void main() {
        vec3 d = normalize(position); vL = d * (R + cornea(d).x);
        vec4 w = modelMatrix * vec4(vL, 1.0); vWP = w.xyz; vEyeL = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
        vec4 mvPosition = viewMatrix * w;
        // @clip
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */`
      ${WATER_GLSL} ${LAMP_GLSL} ${SHAPE}
      uniform sampler2D uIris, uHide; uniform float uPupil, uShine, uVeil; uniform vec3 uVisitor; uniform vec2 uCanthus; uniform mat4 modelMatrix;
      varying vec3 vL, vWP, vEyeL;
      const float IRIS = 1.52, DEPTH = 2.44; // radius of the iris, and how far from the centre it lies
      vec3 toW(vec3 v) { return normalize(mat3(modelMatrix) * v); }
      float person(vec2 p) { // a figure standing in the light, feet at 0
        float head = length((p - vec2(0.0, 1.60)) * vec2(1.25, 1.0)) - 0.115, trunk = length(max(abs(p - vec2(0.0, 1.08)) - vec2(0.13 + 0.05 * smoothstep(0.9, 1.4, p.y), 0.30), 0.0)) - 0.07, legs = length(max(abs(vec2(abs(p.x) - 0.09, p.y - 0.42)) - vec2(0.035, 0.42), 0.0)) - 0.04;
        return min(head, min(trunk, legs));
      }
      void main() {
        vec3 d = normalize(vL), V = normalize(vL - vEyeL), g = uGaze; float dist = length(vWP - cameraPosition);
        vec2 cor = cornea(d); float cg = clamp(dot(d, g), -1.0, 1.0), sg = sqrt(max(1.0 - cg * cg, 1e-6)); vec3 away = (d * cg - g) / sg; // away from the gaze, along the ball
        // a living surface: the faintest swell in the tear film
        vec2 sw = vec2(texture2D(uLight, d.xy * 0.21 + uTime * 0.004).b, texture2D(uLight, d.yx * 0.23 - uTime * 0.003).b) - 0.5;
        vec3 N = normalize(d - away * cor.y / (R + cor.x) + vec3(sw, 0.0) * 0.035), Nw = toW(N), Vw = normalize(vWP - cameraPosition);
        vec3 gx = normalize(cross(vec3(0.0, 1.0, 0.0), g)), gy = cross(g, gx);
        float psi = acos(cg), limb = asin(IRIS / R);

        /* the white, which is not white */
        float net = texture2D(uLight, d.xy * vec2(0.62, 0.42) + 0.13).r, net2 = texture2D(uLight, d.yx * vec2(1.7, 1.2) + 0.4).r, skin = texture2D(uHide, d.xy * 1.3).b, blot = 0.7 * texture2D(uLight, d.xy * 0.33 + 0.7).b + 0.3 * skin, out_ = smoothstep(limb, limb + 0.42, psi);
        vec3 white = mix(vec3(0.115, 0.080, 0.056), vec3(0.34, 0.27, 0.21), out_ * (0.55 + 0.6 * blot));
        white *= 0.72 + 0.4 * skin; white = mix(white, vec3(0.24, 0.030, 0.022), (0.85 * smoothstep(0.34, 0.80, net) + 0.55 * smoothstep(0.42, 0.85, net2)) * (0.3 + 0.7 * out_)); // vessels
        white = mix(white, vec3(0.045, 0.030, 0.022), smoothstep(0.50, 0.72, texture2D(uLight, d.yx * vec2(0.9, 0.6) + 0.2).b + 0.28 * (1.0 - out_)) * 0.85); // and pigment
        vec3 amb = deepEnvDiffuse(Nw) * (1.0 - 0.55 * uGloom) * 1.3;
        vec3 col = white * amb + lamps(vWP, Nw, -Vw, white, 0.30, 0.35);

        /* the iris, seen through the cornea */
        vec3 T = refract(V, N, 0.80); float t = (DEPTH - dot(vL, g)) / min(dot(T, g), -0.05);
        vec3 H = vL + T * t; vec2 q = vec2(dot(H, gx), dot(H, gy)) / IRIS, slope = vec2(dot(T, gx), dot(T, gy)) / max(-dot(T, g), 0.05) / IRIS;
        float px = max(length(dFdx(q)), length(dFdy(q))), r = 0.0, th = 0.0, rp = uPupil, relief = 0.0, v = 0.0, lodI = 0.0;
        vec2 p = q; vec4 tx = vec4(0.0);
        for (int i = 0; i < 7; i++) { // walk down into the relief: threads stand up to a hand high
          float lay = 0.16 * (1.0 - float(i) / 6.0); p = q - slope * lay; r = length(p); th = atan(p.y, p.x) / 6.2831853;
          float edge = rp * (1.0 + 0.022 * sin(th * 6.2831853 * 11.0) + 0.030 * sin(th * 6.2831853 * 4.0 + 1.3)); v = (r - edge) / max(1.0 - edge, 0.05);
          lodI = log2(max(px * 244.0 / max(r, 0.12), px * 256.0 / max(1.0 - edge, 0.05)) + 1e-4);
          tx = textureLod(uIris, vec2(th, clamp(v, 0.004, 0.992)), max(lodI, 0.0));
          relief = (tx.r * 0.8 + 0.2 * smoothstep(0.5, 0.1, v) - 0.45 * tx.g) * smoothstep(-0.02, 0.03, v);
          if (relief * 0.16 >= lay) break;
        }
        float e = 1.2 / 1536.0 * exp2(max(lodI, 0.0)), f0 = textureLod(uIris, vec2(th - e, clamp(v, 0.004, 0.992)), max(lodI, 0.0)).r, f1 = textureLod(uIris, vec2(th + e, clamp(v, 0.004, 0.992)), max(lodI, 0.0)).r;
        vec2 ra = p / max(r, 1e-3), ta = vec2(-ra.y, ra.x);
        vec3 In = normalize(g + (gx * ta.x + gy * ta.y) * (f0 - f1) * 1.1 - (gx * ra.x + gy * ra.y) * (0.55 * smoothstep(0.10, 0.0, v) - 0.18)), Inw = toW(In);
        // old gold: rust round the pupil, amber threads, bronze gone green toward the rim
        float pig = texture2D(uLight, q * 0.11 + 0.31).b - 0.5, vv = v + (tx.b - 0.5) * 0.45 + pig * 0.5;
        vec3 thread = mix(vec3(0.33, 0.115, 0.022), vec3(0.56, 0.36, 0.085), smoothstep(0.02, 0.20, vv)); thread = mix(thread, vec3(0.52, 0.215, 0.035), smoothstep(0.24, 0.52, vv)); thread = mix(thread, vec3(0.150, 0.135, 0.060), smoothstep(0.55, 0.92, vv));
        vec3 ir = mix(vec3(0.050, 0.020, 0.008), thread, smoothstep(0.12, 0.80, tx.r)) * (0.45 + 1.0 * tx.b); ir = mix(ir, vec3(0.022, 0.020, 0.018), tx.g * 0.75);
        ir *= mix(0.30, 1.0, smoothstep(0.0, 0.05, v)); ir *= 1.0 - 0.88 * smoothstep(0.84, 1.0, r); // the frill at the pupil, the dark ring at the rim
        // the cornea is a lens: light from above gathers low in the iris, light from the car on the side away from it
        float pool = 0.35 + 1.15 * smoothstep(0.55, -0.95, p.y);
        vec4 L1 = doorLight(vWP), L2 = torchLight(vWP); vec3 l1 = transpose(mat3(modelMatrix)) * L1.xyz, l2 = transpose(mat3(modelMatrix)) * L2.xyz;
        float g1 = 1.0 + 0.9 * dot(ra, -vec2(dot(l1, gx), dot(l1, gy))) * r, g2 = 1.0 + 0.9 * dot(ra, -vec2(dot(l2, gx), dot(l2, gy))) * r;
        vec3 li = deepEnvDiffuse(vec3(0.0, 1.0, 0.0)) * (1.0 - 0.55 * uGloom) * pool * 1.15
          + (DOOR_WARM * L1.w * throughWater(vWP, vec3(0.0, 1.2, 0.0)) * (0.30 + 0.90 * max(dot(Inw, L1.xyz), 0.0)) * g1 + TORCH_WHITE * L2.w * throughWater(vWP, uTorch.xyz) * (0.30 + 0.90 * max(dot(Inw, L2.xyz), 0.0)) * g2) / 1.7;
        li /= 1.0 + 0.55 * dot(li, vec3(0.33)); // the eye of the camera gives way too
        vec3 iris = ir * li;
        // the pupil is a hole into a dark room with a mirror at the back
        vec2 back = q - slope * 1.5; float grain = texture2D(uLight, back * 0.95 + 0.3).b, cell = texture2D(uLight, back * 0.31 + 0.3).r, b2 = dot(back, back);
        float shine = uShine * exp(-b2 * 3.6) * (0.35 + 0.9 * grain) * (0.75 + 0.5 * cell) * smoothstep(0.0, -0.55, v * (1.0 - rp) / rp);
        vec3 hole = vec3(0.0012, 0.0018, 0.0022) + mix(vec3(0.62, 0.95, 0.42), vec3(0.03, 0.42, 0.40), smoothstep(0.0, 0.45, b2 + 0.25 * (grain - 0.5))) * shine;
        iris = mix(hole, iris, smoothstep(-0.012, 0.012 + px * 2.0, v));
        float inside = smoothstep(limb + 0.030, limb - 0.045, psi + 0.010 * sin(th * 44.0));
        col = mix(col, iris, inside * step(t, 3.0));

        /* the third lid: a milky sheet that wipes back from the front corner */
        float sweep = mix(1.0, -1.05, uLids.z) + 0.30 * d.y * d.y - 0.12 * d.y, over = smoothstep(sweep - 0.012, sweep + 0.012, d.x) * step(0.001, uLids.z), lip = exp(-pow((d.x - sweep - 0.03) / 0.035, 2.0)) * step(0.001, uLids.z);
        if (over + lip > 0.001) {
          float vein = texture2D(uLight, vec2(d.x - sweep, d.y) * vec2(0.5, 0.9) + 0.2).r; vec3 mil = mix(vec3(0.20, 0.215, 0.19), vec3(0.24, 0.10, 0.08), vein * vein * 0.8);
          vec3 Mn = normalize(d + vec3(-0.9, 0.0, 0.0) * lip * sign(d.x - sweep - 0.03) + vec3(sw, 0.0) * 0.12), Mw = toW(Mn);
          vec3 sheet = mil * amb + lamps(vWP, Mw, -Vw, mil, 0.25, 0.5); col = mix(col, sheet + col * vec3(0.20, 0.22, 0.19), over * mix(0.84, 0.97, lip)); N = normalize(mix(N, Mn, over)); Nw = toW(N);
        }

        /* wet: the sea overhead, the open car and whoever stands in it, on the curve of the cornea */
        vec3 flat_ = normalize(mix(N, g, 0.42 * inside)), Rw = reflect(Vw, toW(flat_)); float F = 0.035 + 0.965 * pow(1.0 - max(dot(-Vw, Nw), 0.0), 5.0);
        float ripples = texture2D(uLight, Rw.xz / (abs(Rw.y) + 0.5) * 0.12 + uTime * 0.006).r;
        vec3 env = deepWater(Rw) * 0.9 + vec3(0.55, 0.85, 0.9) * smoothstep(0.55, 0.98, Rw.y) * (0.35 + 1.6 * ripples) * (1.0 - 0.7 * uGloom);
        vec3 refl = env * (F + 0.06);
        if (uDoorLit > 0.0 && Rw.z > 0.05 && vWP.z < -0.4) {
          float k = -vWP.z / Rw.z, w = max(fwidth(k * Rw.x), 0.01) * 1.5 + 0.035; vec2 h = vWP.xy + Rw.xy * k + sw * 0.35; float pane = smoothstep(0.45 + w, 0.45 - w, abs(h.x)) * smoothstep(-w, w, h.y) * smoothstep(2.1 + w, 2.1 - w, h.y);
          vec2 far_ = vWP.xy + Rw.xy * (1.9 - vWP.z) / Rw.z; // the back wall of the car: walnut below, the ceiling light above
          vec3 room = mix(vec3(0.55, 0.24, 0.09), vec3(1.7, 1.05, 0.58), smoothstep(0.5, 2.1, far_.y)) * (0.75 + 0.25 * step(0.12, fract(far_.x * 2.2))) + vec3(4.5, 3.6, 2.5) * smoothstep(2.3, 2.6, far_.y);
          float kv = (uVisitor.z - vWP.z) / Rw.z; if (kv > 0.0) { vec2 hv = vWP.xy + Rw.xy * kv - vec2(uVisitor.x, uVisitor.y - 1.62); room *= mix(1.0, 0.03, smoothstep(w, -w, person(hv))); }
          refl += room * pane * uDoorLit * 0.5 * (1.0 - 0.8 * over);
        }
        vec3 tl = normalize(uTorch.xyz - vWP); refl += TORCH_WHITE * uTorch.w * (smoothstep(0.9975, 0.9990, dot(Rw, tl)) * 7.0 + pow(max(dot(Rw, tl), 0.0), 220.0) * 0.35);
        col += refl;

        /* the lids shade it and leave a line of water along their edge */
        vec3 c = vec3(uCanthus.x * d.x + uCanthus.y * d.y, -uCanthus.y * d.x + uCanthus.x * d.y, d.z); float al = asin(clamp(c.x, -1.0, 1.0)), be = atan(c.y, c.z);
        float up_ = (rim(al, 1.0) - be) * R, lo = (be - rim(al, 0.0)) * R;
        col *= smoothstep(0.0, 0.5, up_ + lo) * smoothstep(-0.10, 0.62, up_) * (0.35 + 0.65 * smoothstep(-0.05, 0.30, lo)) * mix(0.35, 1.0, smoothstep(0.80, 0.55, abs(al)));
        col += (deepWater(vec3(0.0, 1.0, 0.0)) * 0.55 + DOOR_WARM * L1.w * 0.22 + TORCH_WHITE * L2.w * 0.2) * smoothstep(0.1, 0.6, up_ + lo) * exp(-pow((lo - 0.045) / 0.022, 2.0)) * (0.4 + 0.6 * net2);
        col = mix(deepWater(Vw), deepFog(col, vWP, 0.45), 1.0 - uVeil);
        gl_FragColor = vec4(col, 1.0);
      }`,
    fog: false,
  });
  const eyeball = new THREE.Mesh(ball, mat); eyeball.name = 'eyeball'; eyeball.frustumCulled = false;

  /* ---- lids: u runs corner to corner and a little past them, v from the wet rim up under the fold ---- */
  const NU = 72, NV = 26, pos = [], idx = [];
  for (const s of [1, 0]) { const b = pos.length / 3; for (let i = 0; i <= NU; i++) for (let j = 0; j <= NV; j++) pos.push(i / NU * 2 - 1, j / NV, s); for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) { const k = b + i * (NV + 1) + j, m = k + NV + 1; if (s) idx.push(k, m, k + 1, k + 1, m, m + 1); else idx.push(k, k + 1, m, k + 1, m + 1, m); } }
  const lidGeo = new THREE.BufferGeometry(); lidGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); lidGeo.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 2 ? 1 : 0)), 3)); lidGeo.setIndex(idx);
  const lidMat = hideMaterial(uniforms, {
    vertexPars: /* glsl */`
      ${HIDE_VARYINGS} ${SHAPE} uniform vec2 uCanthus; float lidDown;
      vec3 lidAt(float u, float v, float upper) {
        float a = u * 1.12, r0 = rim(a, upper), s = upper * 2.0 - 1.0, far = s * 1.12, dn = pow(v, 1.9) * abs(far - r0), b = r0 + s * dn; lidDown = dn * R;
        vec3 d = vec3(sin(a), cos(a) * sin(b), cos(a) * cos(b)), w = vec3(uCanthus.x * d.x - uCanthus.y * d.y, uCanthus.y * d.x + uCanthus.x * d.y, d.z);
        float k = 1.0 - min(lidDown / 0.17, 1.0), open = mix(uLids.y, uLids.x, upper);
        float h = -0.02 + 0.21 * sqrt(max(1.0 - k * k, 0.0)) + cornea(w).x * smoothstep(0.0, 0.1, lidDown);        // a rounded, fleshy edge
        float q = lidDown + 0.10 * sin(a * 3.0 + upper) + 0.05 * sin(a * 7.3);
        h += (0.10 * pow(abs(sin(q * 5.2)), 0.6) + 0.035 * abs(sin(q * 14.0 + a * 2.0))) * smoothstep(0.12, 0.35, lidDown) * mix(0.25, 1.0, open); // it folds as it opens
        return w * (R + h);
      }`,
    normalBegin: /* glsl */`
      vec3 lp = lidAt(position.x, position.y, position.z); float down = lidDown;
      { float e = 0.006, s = position.z * 2.0 - 1.0; vec3 du = lidAt(position.x + e, position.y, position.z) - lidAt(position.x - e, position.y, position.z), dv = lidAt(position.x, min(position.y + e, 1.0), position.z) - lidAt(position.x, max(position.y - e, 0.0), position.z);
        objectNormal = normalize(cross(du, dv) * s + vec3(0.0, 0.0, 1e-5));
        vBN = objectNormal; vAhead = mat3(modelMatrix) * vec3(1.0, 0.0, 0.0);
        vB = vec3(${EYE.back.toFixed(1)} - asin(clamp(lp.x / R, -1.0, 1.0)) * R, ${EYE.y.toFixed(1)} + s * (down + 0.5), lp.z);
        vK = vec4(3.0, smoothstep(2.75, 2.05, length(lp.xy)) * 0.85 + 0.15, down, 0.0); }`,
    vertexBegin: 'transformed = lp;',
  }, THREE.DoubleSide);
  const lids = new THREE.Mesh(lidGeo, lidMat); lids.name = 'eyelids'; lids.frustumCulled = false;
  const group = new THREE.Group(); group.add(eyeball, lids); group.name = 'eye';
  return { group, uniforms };
}
