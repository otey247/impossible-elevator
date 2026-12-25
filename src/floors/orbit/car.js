import * as THREE from 'three';

/*
 * What the starry sky is painted on: the two doors of an elevator car, and the car behind them.
 *
 * Everything here is measured in the metres of the visitor's own car, seen from outside: the doorway stands in the plane
 * z = 0, 0.9 wide and 2.1 high, with the car beyond it at negative z. At that scale the Earth is a ball 40 cm across.
 * `uHere` is where the visitor is, `uHome` the one place from which the painted sky looks like a sky.
 *
 * Nothing is modelled. The shader follows each ray of sight through the doorway into a box, puts baked pictures
 * (scripts/bake/orbit/car.py) on its six faces, and works out what must move with the eye: handrails, mirror, polish, haze.
 */

export const DOOR = { half: 0.45, top: 2.1 };
/** In front of the threshold, a little off the ground, as if somebody had set it down. */
export const BALL = { centre: new THREE.Vector3(-0.0196, 0.5, 0.46), radius: 0.2 };
export const LAMP = new THREE.Vector3(0, 2.4, -1.16);
export const MOTES = 7;

export const carUniforms = (tCar) => ({
  tCar: { value: tCar },
  uHere: { value: new THREE.Vector3(0, 0.6, 0.6) }, uHome: { value: new THREE.Vector3(0, 0.6, 0.6) },
  uPart: { value: 0 },    // half the gap between the doors
  uSheen: { value: 0 },   // how much the night shows that it is steel
  uPress: { value: 0 },   // the button somebody has pressed
  uMotes: { value: Array.from({ length: MOTES }, () => new THREE.Vector4()) },
});

/** A direction in the painted sky, seen from where the visitor is now. z of the result is 2 where a door has carried it out of sight. */
export const PAINT_GLSL = /* glsl */`
  uniform vec3 uHere, uHome; uniform float uPart;
  vec3 painted(vec3 d) {
    if (d.z > -0.02) return d;
    vec3 p = uHome - d * (uHome.z / d.z);
    if (abs(p.x) < ${DOOR.half} && p.y > 0.0 && p.y < ${DOOR.top}) { p.x += p.x < 0.0 ? -uPart : uPart; if (abs(p.x) > ${DOOR.half}) return vec3(0.0, 0.0, 2.0); }
    return normalize(p - uHere);
  }`;

/** Needs night(dir) and tDetail. */
export const CAR_GLSL = /* glsl */`
  uniform sampler2D tCar; uniform vec3 uHere, uHome; uniform float uPart, uSheen, uPress; uniform vec4 uMotes[${MOTES}];
  const vec3 LAMP = vec3(0.0, 2.4, -1.16), BALL = vec3(${BALL.centre.toArray().map((v) => v.toFixed(4))}); const float BALL_R = ${BALL.radius.toFixed(3)};
  const vec3 WARM = vec3(1.0, 0.70, 0.40);

  /** One of the six pictures: 0 and 1 the side walls, 2 the back, 3 the front, 4 the floor, 5 the ceiling. */
  vec3 picture(float i, vec2 uv, float lod) {
    float pad = 0.5 * exp2(max(lod, 0.0)) / 512.0; uv = clamp(uv, pad, 1.0 - pad);
    vec3 c = textureLod(tCar, (vec2(mod(i, 3.0), floor(i / 3.0)) + uv) / vec2(3.0, 2.0), lod).rgb;
    return mix(c, 0.6 - 0.4 * log(max(1.0 - (c - 0.6) / 0.4, 0.02)), step(0.6, c)); // the bake folded the highlights down
  }
  /** Where a ray inside the car ends: distance, and which face. */
  vec2 wallsAt(vec3 o, vec3 d) {
    vec3 far = vec3(d.x > 0.0 ? 0.95 : -0.95, d.y > 0.0 ? 2.45 : 0.0, d.z > 0.0 ? -0.12 : -2.2), t = (far - o) / d;
    if (t.x < t.y && t.x < t.z) return vec2(t.x, d.x > 0.0 ? 0.0 : 1.0);
    return t.y < t.z ? vec2(t.y, d.y > 0.0 ? 5.0 : 4.0) : vec2(t.z, d.z > 0.0 ? 3.0 : 2.0);
  }
  vec2 facing(float f, vec3 p) {
    vec2 s = vec2(-p.z / 2.2, 1.0 - p.y / 2.45);
    return f < 0.5 ? vec2(1.0 - s.x, s.y) : f < 1.5 ? s : f < 2.5 ? vec2(0.5 + p.x / 1.9, s.y) : f < 3.5 ? vec2(0.5 - p.x / 1.9, s.y) : f < 4.5 ? vec2(0.5 - p.x / 1.9, s.x) : vec2(0.5 + p.x / 1.9, s.x);
  }
  /** A steel bar along one axis, met by a ray whose position and direction across it are o and d: coverage and light. */
  vec4 bar(vec2 o, vec2 d, float along, float dAlong, float a0, float a1, float limit, float px) {
    float a = dot(d, d), t = -dot(o, d) / a; vec2 c = o + d * t; float r = length(c), k = along + dAlong * t;
    if (t < 0.0 || t > limit || k < a0 || k > a1) return vec4(0.0);
    float w = px * t + 0.0005, cover = 1.0 - smoothstep(0.018 - w, 0.018 + w, r);
    float up = clamp(c.y / 0.018, -1.0, 1.0);
    vec3 col = mix(vec3(0.10, 0.055, 0.03), vec3(0.34, 0.235, 0.14), smoothstep(-0.7, 0.5, up)) + vec3(1.15, 0.92, 0.64) * exp(-pow((up - 0.62) * 6.0, 2.0));
    return vec4(col, cover);
  }
  vec4 bars(vec3 o, vec3 d, float limit, float px) {
    vec4 b = bar(vec2(o.x - (d.x > 0.0 ? 0.875 : -0.875), o.y - 0.92), d.xy, -o.z, -d.z, 0.35, 2.07, limit, px);
    vec4 c = bar(vec2(o.z + 2.125, o.y - 0.92), d.zy, o.x, d.x, -0.77, 0.77, limit, px);
    return c.a > b.a ? c : b;
  }

  /** Light from the wall, floor or ceiling a ray inside the car ends on. */
  vec3 surface(float f, vec3 p, float lod) {
    if (f > 2.5 && f < 3.5 && abs(p.x) < 0.45 && p.y < 2.1) { // out through the doorway again
      return vec3(-1.0);
    }
    vec3 c = picture(f, facing(f, p), lod); float bright = dot(c, vec3(0.3, 0.55, 0.15));
    c = mix(c, bright * vec3(1.22, 0.96, 0.66), smoothstep(0.55, 1.1, bright)) * (0.42 + 0.95 * min(bright * 1.15, 1.2)); // deeper than the bake: this room is seen from the dark
    if (f > 4.5) { // the lamps
      vec2 q = vec2(abs(p.x), -p.z - 1.16);
      float soft = 0.004 * exp2(lod), panel = smoothstep(0.62 + soft, 0.62 - soft, q.x) * smoothstep(0.55 + soft, 0.55 - soft, abs(q.y));
      float spot = smoothstep(0.037 + soft, 0.033 - soft * 0.5, length(vec2(q.x - 0.42, abs(q.y) - 0.76)));
      c = mix(c, vec3(2.9, 2.25, 1.5), panel); c = mix(c, vec3(13.0, 10.2, 7.0), spot);
    }
    if (uPress > 0.0 && f > 2.5 && f < 3.5) { // a button, and what it lights around it
      vec2 q = vec2(-p.x, p.y) - vec2(0.762, 1.505); float r = length(q);
      c += (vec3(9.0, 5.2, 1.7) * smoothstep(0.043, 0.036, r) * (0.55 + 0.45 * smoothstep(0.030, 0.034, r)) + vec3(1.0, 0.55, 0.18) * 0.9 * exp(-r * 13.0)) * uPress;
    }
    return c;
  }
  /** What a polished face of the car shows: one more look around the room. */
  vec3 reflected(vec3 o, vec3 d, float blur, float px) {
    d += vec3(1.0e-5); vec2 h = wallsAt(o, d); vec3 p = o + d * h.x;
    vec3 c = surface(h.y, p, blur);
    if (c.r < 0.0) c = abs(p.x + d.x * ((-0.06 - p.z) / d.z)) > uPart ? vec3(0.20, 0.155, 0.11) * (0.8 + 0.2 * p.y) : vec3(0.003, 0.004, 0.008); // through the doorway: the backs of the doors, or the night
    vec4 b = bars(o, d, h.x, px + blur * 0.002); c = mix(c, b.rgb, b.a / (1.0 + blur));
    return c;
  }

  /** Light the lamps scatter toward the eye out of the haze, along a stretch of the ray. */
  float glowAlong(vec3 o, vec3 d, float t) {
    vec3 w = LAMP - o; float b = dot(w, d), h = sqrt(max(dot(w, w) - b * b, 0.0) + 0.10);
    return (atan((t - b) / h) + atan(b / h)) / h;
  }
  float overlap(float at, float reach, float a, float b) { return clamp((min(b, at + reach) - max(a, at - reach)) / (2.0 * reach), 0.0, 1.0); }
  /** The blade of light that comes out between the doors, with the shadow of the Earth in it. */
  float shaft(vec3 d, float limit, float grain) {
    float near = d.z < 0.0 ? max((1.5 - uHere.z) / d.z, 0.0) : 0.0, sum = 0.0, step = (limit - near) / 9.0;
    if (step <= 0.0) return 0.0;
    for (int i = 0; i < 9; i++) {
      vec3 p = uHere + d * (near + (float(i) + grain) * step), w = LAMP - p; float k = p.z / (p.z - LAMP.z);
      if (p.z <= 0.0) break;
      vec3 q = p + w * k; float far = length(w); w /= far;
      float open = overlap(q.x, 0.62 * k + 0.006, -uPart, uPart) * overlap(q.y, 0.55 * k + 0.02, 0.0, 2.1);
      vec3 e = BALL - p; float b = dot(e, w), miss = dot(e, e) - b * b;
      float shade = b > 0.0 ? smoothstep(BALL_R * BALL_R * 0.55, BALL_R * BALL_R * 1.7, miss) : 1.0;
      sum += open * shade * exp(-p.z * 2.1) / (0.4 + far * far);
    }
    return sum * step;
  }

  /** Everything the night was hiding, for a ray from uHere. px: the angle of one pixel. */
  vec3 beyond(vec3 d, float px, float grain) {
    if (d.z > -0.02) return night(d);
    d.xy += vec2(1.0e-5);
    float t0 = -uHere.z / d.z; vec3 p = uHere + d * t0, col;
    float inside = step(abs(p.x), 0.45) * step(0.0, p.y) * step(p.y, 2.1), veil = shaft(d, t0, grain);
    if (inside < 0.5) { // the wall the doors slide behind
      col = night(normalize(p - uHome));
      vec2 q = vec2(abs(p.x), p.y); float e = max(q.x - 0.45, q.y - 2.1);
      float trim = smoothstep(0.030, 0.032, e) * smoothstep(0.070, 0.068, e) * step(0.0, p.y), glint = 0.35 + 0.5 * textureLod(tDetail, vec2(p.x * 14.0, p.y * 0.2), 0.0).r + 1.4 * smoothstep(0.004, 0.0, abs(e - 0.034)) + 0.5 * smoothstep(0.004, 0.0, abs(e - 0.066));
      col = mix(col, vec3(0.115, 0.072, 0.030) * glint * (0.04 + 0.96 * smoothstep(0.0, 0.40, uPart)) * exp(-max(p.y - 0.6, 0.0) * 0.35), trim * uSheen);
      vec2 s = (p.xy - vec2(0.0, 2.52)) / vec2(0.15, 0.062); // the indicator over the door says where we are
      if (max(abs(s.x), abs(s.y)) < 1.0) col = mix(col, pow(picture(3.0, vec2(0.4355 + s.x * 0.0586, 0.0962 - s.y * 0.0308), 0.0), vec3(1.5)) * 1.1, uSheen);
      return col + WARM * veil * 0.28;
    }
    /* ---------- the doorway: jambs, lintel, sill and the edges of the doors ---------- */
    vec2 lim = vec2(d.x > 0.0 ? 0.45 : -0.45, d.y > 0.0 ? 2.1 : 0.0); vec2 ts = (lim - p.xy) / d.xy; float depth = min(ts.x, ts.y) * -d.z;
    float lit = smoothstep(0.0, 0.45, uPart);
    vec3 leaf = p + d * (-0.045 / d.z), back = p + d * (-0.075 / d.z);
    if (depth < 0.045 || abs(leaf.x) > uPart) {
      if (depth < 0.045) { // in front of the doors: only starlight and what little creeps round
        col = mix(night(normalize(p - uHome)), vec3(0.0020, 0.0024, 0.0034) + vec3(0.10, 0.066, 0.036) * lit * smoothstep(0.0, 0.045, depth), uSheen);
      } else { // the night itself, and under it brushed steel
        vec3 q = leaf; q.x -= q.x < 0.0 ? -uPart : uPart;
        float brush = textureLod(tDetail, vec2(q.x * 9.0, q.y * 0.10), 0.0).r * 0.6 + textureLod(tDetail, vec2(q.x * 31.0 + 0.3, q.y * 0.3), 0.0).r * 0.4;
        float seam = smoothstep(0.0, 0.006, abs(q.x) - 0.0016);
        vec3 steel = (vec3(0.0105, 0.0155, 0.0285) * (0.25 + 1.3 * brush * brush) * (0.30 + 1.5 * exp(-q.y * 1.3)) * (0.55 + 0.9 * exp(-pow((abs(q.x) - 0.17) * 6.0, 2.0))) + vec3(0.05, 0.034, 0.018) * exp(-abs(q.x) * 26.0) * lit) * uSheen;
        col = (night(normalize(q - vec3(0.0, 0.0, -0.045) - uHome)) * (1.0 - 0.25 * uSheen) + steel) * mix(1.0, seam, uSheen);
      }
      return col + WARM * veil * 0.28;
    }
    if (abs(back.x) > uPart && depth > 0.045) { // the edge of a door, with its rubber
      float s = clamp((uPart - abs(leaf.x)) / max(abs(back.x - leaf.x), 1e-4), 0.0, 1.0);
      return mix(vec3(0.42, 0.30, 0.19), vec3(0.030, 0.022, 0.016), smoothstep(0.25, 0.32, s) * smoothstep(0.85, 0.78, s)) * (0.5 + 0.9 * s) + WARM * veil * 0.28;
    }
    if (depth < 0.12) {
      vec3 q = p + d * (depth / -d.z); float s = depth / 0.12;
      if (q.y < 0.01) { float g = abs(fract((depth - 0.010) / 0.030) - 0.5); col = vec3(0.60, 0.47, 0.33) * (0.35 + 0.9 * s) * mix(0.18, 1.0, smoothstep(0.08, 0.12, g)); }
      else col = vec3(0.42, 0.30, 0.19) * (0.25 + 1.0 * s * s) * (q.y > 2.09 ? 0.6 : 0.75 + 0.25 * textureLod(tDetail, vec2(depth * 14.0, q.y * 0.2), 0.0).r);
      return col + WARM * veil * 0.28;
    }

    /* ---------- the car ---------- */
    vec3 o = p + d * (-0.1201 / d.z); vec2 h = wallsAt(o, d); vec3 q = o + d * h.x; float f = h.y;
    float across = f < 1.5 ? abs(d.x) : f < 3.5 ? abs(d.z) : abs(d.y), all = t0 + h.x;
    float lod = max(log2(px * all * 235.0 / sqrt(max(across, 0.08))) - 0.35, 0.0);
    bool mirror = f > 1.5 && f < 2.5 && abs(q.x) < 0.87 && q.y > 0.99 && q.y < 2.29;
    vec3 n = f < 1.5 ? vec3(-sign(d.x), 0.0, 0.0) : f < 3.5 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, -sign(d.y), 0.0);
    if (mirror) {
      float smear = textureLod(tDetail, q.xy * vec2(0.9, 0.7), 0.0).r; // somebody has wiped it, not very well
      col = reflected(q, reflect(d, n), lod + 0.8, px) * vec3(0.74, 0.62, 0.50) + vec3(0.030, 0.021, 0.013) * (0.6 + 1.2 * smear * smear);
    } else {
      col = surface(f, q, lod);
      float shine = f > 4.5 ? 0.0 : f > 3.5 ? 1.0 : 0.65, fres = shine * (0.035 + 0.8 * pow(1.0 - across, 4.0));
      if (fres > 0.03) col = mix(col, reflected(q, reflect(d, n), lod + (f > 3.5 ? 1.6 : 3.2), px), min(fres, 0.8));
    }
    vec4 b = bars(o, d, h.x, px); col = mix(col, b.rgb, b.a);
    /* ---------- the air in it: a wall is further off than any horizon ---------- */
    float thick = 1.0 - exp(-h.x * 0.10); vec3 air = vec3(0.30, 0.195, 0.115);
    col = mix(col, air, thick) + WARM * glowAlong(o, d, h.x) * 0.011;
    for (int i = 0; i < ${MOTES}; i++) { // dust
      vec4 m = uMotes[i]; vec3 w = m.xyz - o; float at = dot(w, d); vec3 c = d * at - w; float r = length(c) / m.w;
      if (at < 0.0 || at > h.x || r > 1.3) continue;
      vec2 a = vec2(dot(c, vec3(1.0, 0.0, 0.0)), dot(c, vec3(0.0, 1.0, 0.0))) / m.w;
      float lump = textureLod(tDetail, a * 0.09 + float(i) * 0.37, 0.0).g, rim = r * (0.80 + 0.55 * lump);
      float z = sqrt(max(1.0 - rim * rim, 0.0)); vec3 k = normalize(vec3(a, z)), l = normalize(LAMP - m.xyz);
      float day = clamp(dot(k, l) * 0.75 + 0.22, 0.0, 1.0) * (0.55 + 0.75 * lump);
      vec3 grey = mix(vec3(0.07, 0.046, 0.030), vec3(1.05, 0.82, 0.58), day);
      col = mix(col, mix(grey, air, 1.0 - exp(-at * 0.10)), smoothstep(1.0, 0.86, rim));
    }
    return col + WARM * veil * 0.28;
  }`;
