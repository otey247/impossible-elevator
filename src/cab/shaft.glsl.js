/*
 * What is seen through the windows of the car doors. A ray leaves the eye, passes the glass, and meets a shaft that is
 * worked out here: landings close by, a rail and ropes, a wall, and whatever lies beyond the wall. There is no geometry.
 * Everything is in metres in the car's own space (door plane z = 0, the shaft at z < 0), and heights are measured from
 * the floor of the car, so it is the building that moves.
 *
 * Each surface only says what it is made of (made, facing) and what it gives off (own); it is lit once, at the end.
 * RIDE picks what may be met: 0 the building, 1 the hall of elevators, 2 the twin, 3 what lies past the last floor.
 * Every kind is a program of its own, so that an ordinary ride does not pay for the others.
 */
export const SHAFT_GLSL = /* glsl */`
uniform highp sampler2DArray tShaft;
uniform sampler2D tDoors, tGlyphs;
uniform float uS, uBlur, uTime, uDoorShift, uLost, uFrame;
uniform int uTaps;
uniform float uEdge[8];                 // heights where one kind of wall gives way to the next
uniform vec4 uLand[4];                  // landings: height, picture (-1: doors shut, -2: none), light, number
uniform vec4 uLamp[4]; uniform vec3 uLampC[4];
uniform vec4 uNum[4];                   // painted numbers: height, two glyphs, x
uniform vec3 uCarC, uAmbient, uLeak;
uniform vec4 uSky;                      // height where the sky begins, 1 / height at which it is black, the creature's x and height
uniform vec4 uHall;                     // the opening onto the hall: bottom, top, glow, clock
uniform vec4 uTwin; uniform float uTwinPace;                     // the other car: height, light, bottom and top of the opening

const float EARTH = 2.0, TIMBER = 3.0, SALT = 4.0, BOOKS = 5.0, ICE = 6.0, MARKS = 7.0;
const float FRONT = -0.187, WALL = -1.25, SIDE = 1.32;
vec2 gradX, gradY; float foot;          // how much of the wall one pixel covers, and one step of the shutter
float grain, shutter;                   // where in the exposure this look is taken
vec3 made, facing, own, hitAt;          // the surface a look ends on: colour, direction, its own light, place

float hash1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float hash2(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec3 tile(float layer, vec2 m) { return textureGrad(tShaft, vec3(m / 1.6, layer), gradX, gradY).rgb; }
/** Dirt, damp and waves: r large clouds, g small ones, b runs. Stored dark, so opened up here. */
vec3 mark(vec2 m) { return sqrt(tile(MARKS, m)); }
vec3 markLod(vec2 m, float lod) { return sqrt(textureLod(tShaft, vec3(m, MARKS), lod).rgb); }
/** 1 between a and b, with edges as soft as the pixel. */
float band(float v, float a, float b, float w) { return clamp((v - a) / w + 0.5, 0.0, 1.0) * clamp((b - v) / w + 0.5, 0.0, 1.0); }
float line(float v, float r, float w) { return clamp((r - abs(v)) / w + 0.5, 0.0, 1.0) * min(1.0, 2.0 * r / w); }

float glyph(vec2 uv, float g) {
  if (g < 0.0 || uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 0.0;
  return textureGrad(tGlyphs, vec2((mod(g, 8.0) + uv.x) / 8.0, (1.0 - floor(g / 8.0) + uv.y) / 2.0), vec2(foot / 3.0, 0.0), vec2(0.0, (foot + gradY.y * 1.6) / 2.0)).r;
}
/** A number of one or two glyphs, one unit tall, centred on the origin. */
float number(vec2 p, vec2 ab) {
  if (ab.y < 0.0) return glyph(p / vec2(0.62, 1.0) + 0.5, ab.x);
  return max(glyph((p + vec2(0.30, 0.0)) / vec2(0.62, 1.0) + 0.5, ab.x), glyph((p - vec2(0.30, 0.0)) / vec2(0.62, 1.0) + 0.5, ab.y));
}

/** The car's own light, through its windows. */
float carGlow(vec3 p) {
  float reach = -p.z + 0.06, w = 0.10 + reach * 0.75;
  return band(abs(p.x), 0.095, 0.355, w) * band(p.y, 0.62, 1.98, w) / (1.0 + reach * reach * 1.9);
}
/** Light on a surface: the car, and the lamps that go by. */
vec3 lightAt(vec3 p, vec3 n) {
  vec3 c = uCarC * carGlow(p) * max(n.z, 0.12) + uAmbient * 0.16;
  for (int i = 0; i < 4; i++) {
    vec3 l = uLamp[i].xyz - p; float d2 = dot(l, l) + 0.012;
    c += uLampC[i] * max(dot(n, l) + 0.02, 0.0) / (d2 * sqrt(d2));
  }
  return c;
}

/* ---------- a wall of dark water ---------- */
vec3 water(vec3 p, vec3 d, float s) {
  vec2 r = mark(vec2(p.x * 0.55 + 0.03 * uTime, s * 0.35 - uTime * 0.22)).rg - 0.5;
  vec2 r2 = mark(vec2(p.x * 1.7 - 0.05 * uTime, s * 1.1 - uTime * 0.5)).rg - 0.5;
  vec3 n = normalize(vec3(r * 0.5 + r2 * 0.28, 1.0));
  vec3 e = refract(d, n, 0.752);
  vec3 col = vec3(0.0); float through = 1.0;
  for (int i = 0; i < 4; i++) { // light shafts hang in it, each deeper and dimmer
    float z = 0.7 + float(i) * 1.7; vec3 q = p + e * z / max(-e.z, 0.2);
    float beam = markLod(vec2(q.x * 0.10 + q.y * 0.035 + float(i) * 0.31 + uTime * 0.006, 0.21 + float(i) * 0.17 + uTime * 0.004), 1.5).g;
    float glow = smoothstep(0.45, 0.85, beam);
    col += through * (vec3(0.004, 0.034, 0.045) + vec3(0.02, 0.30, 0.34) * glow * glow) * 0.55;
    vec2 g = vec2(q.x, q.y + s - p.y + uTime * 0.05) * (5.0 - float(i)); vec2 id = floor(g); float h = hash2(id + float(i) * 17.0);
    if (h > 0.93) col += through * vec3(0.12, 0.42, 0.42) * smoothstep(0.12, 0.0, length(fract(g) - 0.2 - 0.6 * vec2(hash1(h * 91.0), hash1(h * 37.0))));
    if (i == 1) { // something swims past
      vec2 b = q.xy - uSky.zw; float u = b.x / 2.9, tail = smoothstep(0.35, 1.0, u);
      float half_ = 0.74 * sqrt(max(1.0 - u * u, 0.0)) * (1.0 - 0.62 * tail) * (1.0 - 0.18 * u); float mid = 0.10 * sin(b.x * 0.9 + uTime * 1.4) * (0.4 + u);
      float body = smoothstep(half_ + 0.05, half_ - 0.09, abs(b.y - mid)) * step(abs(u), 1.0);
      vec2 f = b - vec2(1.0, -0.42 + mid); float fin = smoothstep(0.06, 0.0, abs(f.y + f.x * 0.55) - 0.16 * smoothstep(1.0, 0.0, abs(f.x - 0.35))) * step(abs(f.x - 0.35), 0.8);
      float lit = smoothstep(0.1, 0.75, (b.y - mid) / max(half_, 0.05)); vec2 eye = b - vec2(-2.15, 0.10 + mid);
      vec3 skin = vec3(0.004, 0.020, 0.026) + vec3(0.03, 0.16, 0.18) * lit * (0.6 + 0.8 * glow) + vec3(0.10, 0.20, 0.19) * smoothstep(-0.35, -0.9, (b.y - mid) / max(half_, 0.05)) * 0.6;
      skin = mix(skin, vec3(0.0), smoothstep(0.085, 0.055, length(eye))) + vec3(0.5, 0.8, 0.75) * smoothstep(0.022, 0.0, length(eye - vec2(0.012, 0.025)));
      float cover = max(body, fin * 0.9); col = mix(col, skin, cover * 0.94); through *= 1.0 - cover;
    }
    through *= 0.62;
  }
  vec3 h = normalize(n + vec3(0.0, 0.0, 0.35)); float shine = pow(max(dot(reflect(d, n), normalize(vec3(0.0, 0.1, 1.0))), 0.0), 40.0);
  float drip = mark(vec2(p.x * 1.3, s * 0.8 - uTime * 1.6)).b;
  return col * (0.8 + uAmbient * 0.5) + uCarC * (shine * 0.16 + 0.10 * drip * smoothstep(0.05, 0.35, r2.x + r.y)) * 0.8;
}

/* ---------- the sky over the salt, and what comes after the sky ---------- */
vec3 sky(vec3 p, vec3 d, float y) {
  float up = clamp((y - uSky.x) * uSky.y, 0.0, 1.0), el = d.y + up * 0.42 - 0.05; // the horizon sinks as we climb
  float a = max(el, 0.0), dark = smoothstep(0.35, 0.95, up);
  vec3 col = mix(vec3(1.9, 0.92, 0.42), vec3(0.62, 0.36, 0.46), smoothstep(0.0, 0.22, a)); col = mix(col, vec3(0.10, 0.15, 0.34), smoothstep(0.12, 0.6, a));
  float c = markLod(vec2(d.x * 0.45 + 0.3, a * 1.7 - up * 0.5), 1.0).r; col = mix(col, vec3(1.5, 0.75, 0.42) * (0.5 + c), smoothstep(0.52, 0.75, c) * 0.55 * smoothstep(0.0, 0.1, a));
  vec3 space = vec3(0.10, 0.34, 0.95) * 2.2 * exp(-a * 34.0) + vec3(0.02, 0.07, 0.22) * exp(-a * 9.0);
  col = mix(col, space, dark);
  if (el < 0.0) { // the salt pan, then the round Earth
    float g = markLod(vec2(d.x * 1.4, d.y * 3.0), 0.0).r;
    col = mix(vec3(1.5, 0.80, 0.45) * (0.65 + 0.35 * g), vec3(0.05, 0.14, 0.32) * (0.4 + smoothstep(0.45, 0.8, g) * 2.6), dark) * mix(1.0, exp(el * 1.5), 0.6);
  } else {
    vec2 g = d.xy / -d.z * 46.0, id = floor(g); float h = hash2(id);
    vec2 o = fract(g) - 0.15 - 0.7 * vec2(hash1(h * 71.0), hash1(h * 13.0));
    if (h > 0.62) col += dark * vec3(0.85, 0.92, 1.1) * pow((h - 0.62) / 0.38, 5.0) * 5.0 * smoothstep(0.10, 0.0, length(o));
  }
  return col;
}

#if RIDE == 3
/* ---------- past the last floor: we climb the button panel of a very much larger car ---------- */
void beyond(vec3 p, float s) {
  float k = floor(s / 2.4), y = s - (k + 0.5) * 2.4; vec2 c = vec2(p.x, y); float r = length(c), w = max(foot + gradY.y * 1.6, 0.004);
  int pick = int(mod(k, 10.0)); vec2 ab = pick == 0 ? vec2(4.0, 4.0) : pick == 1 ? vec2(2.0, 1.0) : pick == 3 ? vec2(1.0, 2.0) : pick == 4 ? vec2(9.0, -1.0) : pick == 5 ? vec2(7.0, -1.0) : pick == 6 ? vec2(2.0, -1.0) : pick == 7 ? vec2(11.0, -1.0) : vec2(1.0, 3.0);
  float amber = pick == 2 || pick > 7 ? 1.0 : 0.0;
  float dirt = mark(vec2(p.x, s) * 0.7).g, scratch = mark(vec2(p.x * 3.0, s * 0.4)).r;
  vec3 cap = vec3(0.66, 0.62, 0.54) * (0.78 + 0.3 * dirt) * (1.0 - 0.35 * smoothstep(0.62, 0.80, r));
  cap = mix(cap, vec3(0.03, 0.028, 0.025), number(c / 0.98, ab) * 0.96) * (1.0 - 0.25 * smoothstep(0.5, 0.8, scratch));
  float on = band(r, -1.0, 0.82, w), bez = band(r, 0.86, 1.02, w), curve = cos((r - 0.94) / 0.08 * 1.5) * 0.5 + 0.5;
  made = cap * 1.6 * on; own = mix(vec3(0.006, 0.006, 0.008) + uCarC * 0.05 * smoothstep(0.55, 0.95, dirt), cap * (0.10 + amber * vec3(0.95, 0.52, 0.16) * (0.75 + 0.25 * c.y)), on);
  vec3 brass = vec3(0.50, 0.42, 0.33) * (0.16 + 1.1 * pow(max(dot(normalize(c + 1e-4), vec2(0.2, 0.98)) * 0.5 + 0.5, 0.0), 3.0)) * (0.3 + 0.7 * curve);
  made = mix(made, brass * 3.0, bez); own = mix(own, brass * 0.16, bez);
  own += amber * (vec3(2.4, 1.25, 0.42) * band(r, 0.825, 0.855, w) + vec3(0.5, 0.24, 0.07) * exp(-max(r - 1.0, 0.0) * 5.0) * 0.35);
}
#endif

#if RIDE == 1
/* ---------- the hall of elevators ---------- */
/** The lit side of a car: two tall windows and what stands behind them. q: position on its face, in metres from the middle of its floor. */
vec3 carFace(vec2 q, float id, float w) {
  float glow = band(abs(q.x), 0.10, 0.62, w) * band(q.y, 0.35, 2.05, w), lampTop = smoothstep(0.3, 2.1, q.y);
  vec3 warm = hash1(id * 3.7) < 0.75 ? vec3(1.0, 0.58, 0.24) : vec3(0.72, 0.88, 1.0);
  vec3 c = vec3(0.016, 0.017, 0.020) * (1.0 + step(2.05, q.y)); vec3 lit = warm * (0.35 + 1.5 * lampTop * lampTop) * 1.35;
  if (hash1(id * 9.1) > 0.55) { float who = (hash1(id * 5.3) - 0.5) * 0.7; vec2 h = q - vec2(who, 1.62); float man = max(band(length(h * vec2(1.25, 1.0)), -1.0, 0.13, w), band(abs(q.x - who), -1.0, 0.24 - 0.10 * smoothstep(1.25, 1.52, q.y), w) * step(q.y, 1.50)); lit *= 1.0 - 0.93 * man; }
  return mix(c, lit, glow);
}
vec3 hall(vec3 o, vec3 d, float s) {
  const vec2 CELL = vec2(4.6, 5.4);
  vec3 col = vec3(0.0); float t0 = (WALL - 2.2 - o.z) / d.z, through = 1.0;
  vec3 p = o + d * t0; vec2 cell = floor(p.xz / CELL), stp = sign(d.xz), inv = 1.0 / max(abs(d.xz), 1e-4);
  vec2 tm = ((cell + max(stp, 0.0)) * CELL - p.xz) * stp * inv; float t = 0.0;
  for (int i = 0; i < 15; i++) {
    float te = min(tm.x, tm.y), dist = t0 + t, fog = exp(-dist * 0.017);
    vec2 mid = (cell + 0.5) * CELL; float h = hash2(cell + 3.7), h2 = hash1(h * 57.0);
    if (h > 0.10) {
      float way = h2 < 0.5 ? -1.0 : 1.0, span = 13.0 + 9.0 * hash1(h * 23.0), at = way * uHall.w * (1.6 + 2.6 * hash1(h * 11.0)) + h * 90.0;
      // the nearest car in this shaft to where the ray goes by
      float tc = clamp(dot(vec3(mid.x, 0.0, mid.y).xz - p.xz, d.xz) / max(dot(d.xz, d.xz), 1e-4), t, te); float yy = p.y + d.y * tc + s;
      float n = floor((yy - at) / span + 0.5), base = at + n * span - s, id = h * 41.0 + n;
      vec3 c = vec3(mid.x, base + 1.2, mid.y), hb = vec3(0.98, 1.30, 1.08), rel = p - c, m = 1.0 / (d + vec3(1e-5)), a = -m * rel - abs(m) * hb, b = -m * rel + abs(m) * hb;
      float tn = max(max(a.x, a.y), a.z), tf = min(min(b.x, b.y), b.z);
      vec3 near = rel + d * dot(-rel, d); float r2 = dot(near, near); vec3 warm = hash1(id * 3.7) < 0.75 ? vec3(1.0, 0.58, 0.24) : vec3(0.72, 0.88, 1.0);
      col += through * warm * fog * 0.050 / (0.8 + r2); // light hangs in the dusty air around each car
      // guides, and the ropes above the car
      float w = dist * foot / 1.31 + 0.004, tz = (mid.y - p.z) / d.z; vec2 g = (p + d * tz).xy;
      float bars = max(line(abs(g.x - mid.x) - 1.16, 0.045, w), max(line(g.x - mid.x, 0.012, w) * step(base + 2.4, g.y), 0.7 * line(mod(g.y + s, 3.4) - 1.7, 0.05, w) * step(abs(g.x - mid.x), 1.16)));
      if (tn < tf && tf > 0.0 && tn > -0.5) {
        vec3 q = rel + d * tn; bool front = a.z > max(a.x, a.y), top = a.y > max(a.x, a.z);
        vec3 f = top ? vec3(0.02, 0.02, 0.024) : carFace(front ? vec2(q.x, q.y + 1.2) : vec2(q.z, q.y + 1.2), id + (front ? 0.0 : 0.37), w);
        col += through * f * fog * 1.5; through = 0.0; break;
      }
      float dim = 0.35 + 1.2 * exp(-r2 * 0.12);
      col += through * bars * fog * vec3(0.070, 0.050, 0.034) * dim; through *= 1.0 - bars * 0.85;
    }
    if (tm.x < tm.y) { t = tm.x; tm.x += CELL.x * inv.x; cell.x += stp.x; } else { t = tm.y; tm.y += CELL.y * inv.y; cell.y += stp.y; }
  }
  vec3 haze = mix(vec3(0.030, 0.022, 0.020), vec3(0.012, 0.018, 0.034), clamp(d.y * 1.6 + 0.5, 0.0, 1.0)) * (0.7 + 0.6 * markLod(vec2(d.xy * 0.6 + 0.2), 2.0).r);
  return (col + through * haze) * uHall.z;
}

#endif

#if RIDE == 2
/* ---------- the twin ---------- */
float blend(float a, float b, float k) { float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }
/** Distance to the outline of somebody standing, in metres, the feet at the origin; negative inside. */
float person(vec2 q) {
  float x = abs(q.x), head = length((q - vec2(0.004, 1.635)) * vec2(1.26, 1.0)) - 0.116, neck = max(x - 0.050, abs(q.y - 1.48) - 0.07);
  float torso = max(x - 0.165 - 0.045 * smoothstep(1.05, 1.36, q.y) + 0.17 * smoothstep(1.36, 1.49, q.y), max(q.y - 1.48, 0.80 - q.y));
  vec2 a = vec2(x - 0.205 - 0.035 * smoothstep(1.35, 0.85, q.y), clamp(q.y, 0.78, 1.36)); float arms = length(vec2(a.x, q.y - a.y)) - 0.044;
  float coat = max(x - 0.165 - 0.040 * smoothstep(1.0, 0.5, q.y), max(q.y - 1.1, 0.50 - q.y)), legs = max(abs(x - 0.085) - 0.062, max(q.y - 0.6, -q.y));
  return min(blend(blend(head, neck, 0.03), blend(torso, arms, 0.035), 0.05), min(coat, legs));
}
/** Its open doorway and the lit room behind, from the other side: a car just like this one, with somebody in it. */
bool twin(vec3 o, vec3 d, vec3 eye) {
  float z0 = WALL - 0.10, t = (z0 - o.z) / d.z; vec3 p = o + d * t; float y = p.y - uTwin.x - shutter * (1.0 - uTwinPace), w = foot * 1.4 + gradY.y * 1.6 * uTwinPace + 0.002; // it keeps pace: the walls blur, it does not
  if (abs(p.x) > 1.06 || y < -0.16 || y > 2.62) return false;
  vec3 col; hitAt = p;
  if (abs(p.x) > 0.62 || y < 0.0 || y > 2.12) { // the outside of the car: steel, a lit number over the door
    float edge = max(band(abs(p.x), 0.62, 0.655, w) * step(y, 2.15), band(y, 2.12, 2.155, w) * step(abs(p.x), 0.655));
    made = vec3(0.075, 0.070, 0.064) * (1.1 + 5.9 * tile(0.0, vec2(p.x * 2.0, y * 0.3)).r); own = edge * vec3(0.27, 0.17, 0.075) * uTwin.y;
    if (abs(p.x) < 0.24 && y > 2.24 && y < 2.46) { made = vec3(0.0); own = mix(vec3(0.010, 0.007, 0.004), vec3(2.4, 1.25, 0.35) * uTwin.y, number(vec2(p.x, y - 2.35) / 0.17, uNum[3].yz) * step(0.35, sin(p.x * 520.0) * 0.25 + sin(y * 520.0) * 0.25 + 0.75)); }
    return true;
  }
  // the room: ray against its walls
  d += vec3(1.3e-5, 1.7e-5, 0.0); vec3 e = 1.0 / d; float tx = ((d.x > 0.0 ? 0.95 : -0.95) - p.x) * e.x, ty = ((d.y > 0.0 ? 2.45 : 0.0) - y) * e.y, tz = (-2.05) * e.z, tr = min(min(tx, ty), tz);
  vec3 q = vec3(p.x, y, 0.0) + d * tr; float lamp = 1.0 / (0.35 + dot(q - vec3(0.0, 2.2, -1.0), q - vec3(0.0, 2.2, -1.0)));
  float vein = tile(TIMBER, vec2(q.x + q.z, q.y * 0.35 + 0.7)).r / 0.07, joint = 1.0 - 0.75 * line(mod(q.z + 0.05, 0.68) - 0.34, 0.006, 0.01);
  vec3 wood = vec3(0.30, 0.115, 0.042) * (0.35 + 0.65 * vein) * joint;
  if (tr == ty) col = d.y > 0.0 ? (abs(q.x) < 0.62 && q.z < -0.45 && q.z > -1.6 ? vec3(4.2, 3.3, 2.3) : vec3(0.28, 0.17, 0.09)) : vec3(0.15, 0.125, 0.10) * (0.5 + 2.0 * tile(SALT, q.xz * 1.3).r) * lamp * 2.0;
  else if (tr == tz && q.y > 1.0 && abs(q.x) < 0.87) col = mix(vec3(0.46, 0.27, 0.13), vec3(0.95, 0.68, 0.40), smoothstep(1.2, 2.3, q.y)) * (0.45 + lamp * 0.7); // its mirror
  else col = wood * (0.22 + lamp * 1.7);
  if (tr != ty) col = mix(col, vec3(1.10, 0.86, 0.60) * (0.35 + lamp * 0.8), line(q.y - 0.92, 0.018, 0.012));
  // whoever stands there stands to one side of the doors, and leans when you lean
  float tp = (-0.80) * e.z; vec2 m = vec2(p.x + 0.50, y) + d.xy * tp - vec2(eye.x, eye.y - 1.62);
  float far = person(m), man = clamp(0.5 - far / (w * 1.4), 0.0, 1.0), up = clamp((person(m + vec2(-0.006, 0.014)) - far) / 0.014, 0.0, 1.0);
  vec3 cloth = mix(vec3(0.020, 0.015, 0.012) * (0.6 + 0.9 * smoothstep(0.6, 1.6, m.y)), vec3(0.055, 0.030, 0.019), smoothstep(1.49, 1.52, m.y) * smoothstep(1.70, 1.64, m.y));
  cloth += vec3(1.35, 0.85, 0.45) * up * smoothstep(-0.032, 0.0, far) * smoothstep(0.7, 1.7, m.y);
  col = mix(col, cloth, man) * 1.15;
  made = vec3(0.0); own = col * uTwin.y; return true;
}
#endif

/* ---------- walls ---------- */
void wall(vec3 p, vec3 d, float u) {
  // one kind of wall gives way to the next along a ragged border
  float s = uS + p.y, y = p.y + (mark(vec2(u * 0.7, s * 0.6)).g - 0.5) * 0.9 + (fract(grain * 7.31) - 0.5) * 0.30;
  int k = 0; for (int i = 0; i < 8; i++) if (uEdge[i] < y) k = i + 1;
  made = vec3(0.0); own = vec3(0.0);
#if RIDE == 3
  if (k == 8) { beyond(p, s); return; }
#endif
  if (k == 3) { own = water(p, d, s); return; }
  if (k == 5) { own = sky(p, d, p.y); return; }
  vec2 m = mark(vec2(u * 0.6 + 0.4, s * 0.45)).rg; float run = mark(vec2(u * 1.1, s * 0.7 + uTime * 0.9)).b; // water finds its way down
  float bay = floor(mod(s, 48.0) / 3.2), by = mod(s, 3.2); bool brick = hash1(bay + 4.0) > 0.52; // concrete and brick take turns
  float layer = k == 0 ? EARTH : k == 1 ? (brick ? 1.0 : 0.0) : k == 2 ? TIMBER : k == 4 ? SALT : k == 6 ? BOOKS : ICE;
  vec3 a = tile(layer, vec2(u + (k == 1 ? bay * 0.37 : 0.0), s));
  if (k == 0) made = a * (2.1 - 0.9 * m.r) + run * 0.16;
  else if (k == 1) {
    if (!brick) { float paint = smoothstep(0.30, 0.42, m.g + 0.3) * band(by, 0.0, 1.35, 0.01); a = mix(a, vec3(0.105, 0.150, 0.118) * (0.7 + a.g * 1.6), paint * 0.75); a = mix(a, vec3(0.05), band(by, 1.35, 1.39, 0.006) * 0.6); }
    made = a * (1.15 - 0.6 * m.r);
  } else if (k == 2) { // daylight between the planks
    float x = mod(u, 0.2), gap = 1.0 - smoothstep(0.0, 0.007 + foot, min(x, 0.2 - x));
    made = a * 1.35 + run * 0.13; own = gap * vec3(1.15, 1.25, 0.42) * smoothstep(0.42, 0.72, mark(vec2(u * 0.35, s * 0.22)).r) * 1.6;
  } else if (k == 4) { made = a * 0.8; own = a * uAmbient * (0.34 + 0.5 * m.r); }
  else if (k == 6) {
    float shelf = mod(s, 0.32) / 0.32, x = abs(mod(u + 0.8, 1.6) - 0.8), post = band(x, 0.74, 0.9, 0.006);
    made = mix(a, vec3(0.105, 0.055, 0.02), post); own = mix(a * vec3(1.0, 0.56, 0.22) * (0.34 + 0.95 * exp(-x * 2.6)) * (0.35 + shelf * 0.9), vec3(0.008, 0.004, 0.002), post);
  } else { // ice: the face, what is frozen behind it, and the light that moves through it
    vec2 deep = (vec2(u, s) + d.xy / max(-d.z, 0.3) * 0.55) / 2.7 + 0.37; vec3 b = textureLod(tShaft, vec3(deep, ICE), 2.0).rgb;
    float cur = markLod(vec2(u * 0.55 + 0.05 * sin(s * 0.8 + uTime * 0.4) + uTime * 0.012, s * 0.05), 1.0).g, dark = smoothstep(0.62, 0.30, markLod(deep * 0.31 + 0.13, 1.0).r);
    vec3 aur = mix(vec3(0.05, 1.0, 0.45), vec3(0.25, 0.35, 0.95), smoothstep(0.4, 0.7, m.r)) * smoothstep(0.46, 0.74, cur);
    made = a * 1.1; own = (a * 0.55 + b * 0.45) * uAmbient * mix(0.70, 0.16, dark) + aur * (0.10 + b.g * 0.75) * 0.85;
  }
  // numbers for the men who built it
  if (facing.z > 0.5) {
    vec2 q = vec2(9.0), ab = q; for (int i = 0; i < 3; i++) if (abs(p.y - uNum[i].x) < 0.4) { q = (p.xy - uNum[i].wx) / 0.62; ab = uNum[i].yz; }
    if (abs(q.y) < 0.6 && abs(q.x) < 0.8) { float n = number(q, ab) * smoothstep(0.30, 0.46, mark(vec2(u, s) * 1.9).g) * 0.85; made = mix(made, vec3(0.70, 0.62, 0.43), n); own = mix(own, vec3(0.004), n); }
  }
}

/** The back of closed landing doors: primer, stiffeners, and the number a fitter once stencilled on them. */
void doorBack(vec3 p, float y, vec4 land) {
  float side = p.x < 0.0 ? -1.0 : 1.0, x = p.x - side * uDoorShift, lx = abs(x) - 0.225;
  vec3 dirt = mark(vec2(x * 0.8 + side, y * 0.6)); float streak = tile(0.0, vec2(x * 1.7, y * 0.33)).r;
  vec3 a = vec3(0.135, 0.140, 0.128) * (0.55 + 1.7 * streak) * (0.65 + 0.6 * dirt.g);
  float ry = mod(y - 0.06, 0.72) - 0.36; if (y > 2.0) ry = 1.0; // three ribs, each with a shadow under it
  a *= 1.0 - 0.55 * smoothstep(0.05, 0.0, -ry - 0.045) * step(ry, -0.045);
  a *= 1.0 + (0.25 + 0.5 * smoothstep(-0.045, 0.045, ry)) * band(ry, -0.045, 0.045, 0.004);
  a = mix(a, vec3(0.120, 0.052, 0.022), smoothstep(0.60, 0.80, dirt.r + 0.35 * dirt.b) * 0.75);
  // rivets, and grease run down from the hangers
  vec2 r = vec2(abs(lx) - 0.185, mod(y - 0.06, 0.12) - 0.06); a *= 1.0 + 0.6 * smoothstep(0.009, 0.004, length(r - vec2(0.0, 0.002))) - 0.6 * smoothstep(0.011, 0.007, length(r + vec2(0.0, 0.004))) * step(0.006, length(r));
  a *= 1.0 - 0.5 * smoothstep(1.2, 2.05, y) * dirt.b;
  if (side < 0.0) {
    float wear = 0.35 + 0.65 * smoothstep(0.24, 0.50, mark(vec2(x, y) * 0.9).g); vec2 ab = vec2(floor(land.w / 16.0), mod(land.w, 16.0)) - 1.0; bool one = ab.x < 0.0;
    a = mix(a, vec3(0.70, 0.60, 0.34), number(vec2(x + (one ? 0.235 : 0.262), y - 1.50) / (one ? 0.27 : 0.21), one ? ab.yx : ab) * wear * 0.9);
  } else { // the latch and its rod
    vec2 q = vec2(x - 0.20, y - 1.52); float plate = band(abs(q.x), -1.0, 0.075, 0.003) * band(abs(q.y), -1.0, 0.11, 0.003), rod = line(q.x + 0.02, 0.008, 0.003) * step(q.y, -0.11);
    a = mix(a, vec3(0.055, 0.052, 0.048), max(plate, rod * 0.9)); a = mix(a, vec3(0.34, 0.30, 0.24), plate * (line(length(q - vec2(-0.02, 0.03)) - 0.026, 0.006, 0.003) + band(abs(q.x - 0.03), -1.0, 0.03, 0.003) * band(abs(q.y + 0.05), -1.0, 0.012, 0.003)));
  }
  // the floor beyond shows as a line of light where the doors meet, and under the head
  float seam = exp(-abs(p.x) * 260.0) * 1.6 + 0.10 * exp(-abs(p.x) * 26.0);
  made = a; own = uLeak * (seam * step(uDoorShift, 0.002) + 0.5 * exp(-abs(y - 2.092) * 220.0) + 0.05 * exp(-abs(y - 2.09) * 16.0)) * land.z;
}

vec3 pane(float i, vec2 uv, float lod) { uv = clamp(uv, vec2(0.02), vec2(0.98)); return textureLod(tDoors, vec2((i + uv.x) / 7.0, uv.y), lod).rgb; }

/** A landing: its doors, or the lit floor behind an open doorway, and the wall round it. */
void landing(vec3 p, vec3 d, float y, vec4 land) {
  bool shut = land.y < -0.5, gap = abs(p.x) < 0.45 && y > 0.0 && y < 2.1;
  if (gap && shut) { doorBack(p, y, land); return; }
  vec3 tint = shut ? vec3(0.0) : pane(land.y, vec2(0.5, 0.45), 6.0) * land.z;
  if (gap) { // the reveal of the wall, then a glimpse of the floor
    vec3 e = d / -d.z, q = p + e * 0.34, f = p + e * 1.5; float yq = q.y - land.x; made = vec3(0.0);
    if (abs(q.x) > 0.45 || yq > 2.1 || yq < 0.0) { own = vec3(0.32, 0.28, 0.23) * (0.6 + tile(0.0, q.xy).r) * tint * (yq < 0.0 ? 1.0 : 1.7); return; }
    vec3 view = pane(land.y, vec2(0.5 + f.x / 1.55, (f.y - land.x + 0.25) / 2.75), clamp(log2((foot + gradY.y * 1.6) * 90.0), 0.0, 4.0));
    own = (view * view * (3.0 - 2.0 * view) * 2.6 + view * 0.5) * land.z; return;
  }
  // the frame, the sill and the edge of the floor
  vec3 a = tile(0.0, vec2(p.x + 0.3, uS + p.y) * 1.3) * (y < 0.0 ? 1.0 : 0.72); float steel = band(y, -0.055, 0.0, 0.004) + band(y, 2.1, 2.15, 0.004) + step(abs(p.x), 0.56) * step(0.0, y) * step(y, 2.1);
  a = mix(a, vec3(0.20, 0.185, 0.165), clamp(steel, 0.0, 1.0) * 0.8);
  if (y < -0.07) a = mix(a, vec3(0.62, 0.42, 0.08), step(0.5, fract((p.x + y) * 6.0)) * 0.35 * smoothstep(0.3, 0.5, mark(vec2(p.x, y) * 2.0).g));
  made = a; own = a * tint * 1.1 * exp(-min(abs(y), abs(y - 2.1)) * 7.0);
}

/** Lamps in their cages: the bulb, and the glare around it. */
vec3 lamps(vec3 o, vec3 d) {
  vec3 c = vec3(0.0); float w = foot + gradY.y * 1.6;
  for (int i = 0; i < 4; i++) {
    float b = max(uLampC[i].r, max(uLampC[i].g, uLampC[i].b)), a = dot(uLamp[i].xyz - o, d); if (b <= 0.0 || uLamp[i].w > 0.2 || a < 0.0) continue;
    vec3 m = d * a + o - uLamp[i].xyz; float bulb = band(length(m.xy * vec2(1.0, 0.62)), -1.0, 0.036, w + 0.006), cage = 1.0 - 0.6 * max(line(m.x, 0.003, w), line(mod(m.y, 0.05) - 0.025, 0.003, w)) * step(length(m.xy), 0.09);
    c += uLampC[i] / b * (bulb * 9.0 * cage + 0.0105 / (dot(m, m) + 0.0045) * (0.35 + 0.65 * min(1.0, b * 8.0))) * min(1.0, b * 12.0);
  }
  return c;
}

vec3 scene(vec3 o, vec3 d, vec3 eye) {
  hitAt = o + d * ((FRONT - o.z) / d.z); facing = vec3(0.0, 0.0, 1.0);
  int n = -1; for (int i = 0; i < 4; i++) { float y = hitAt.y - uLand[i].x; if (uLand[i].y > -1.5 && y > -0.36 && y < 2.44) n = i; }
  if (n >= 0) { float y = hitAt.y - uLand[n].x; if (y > 2.1 || y < 0.0 || abs(hitAt.x) < 0.56) { landing(hitAt, d, y, uLand[n]); return own + made * lightAt(hitAt, facing); } }
  vec3 front = lamps(o, d); float rope = 0.0;
  // a guide rail with its brackets, and the ropes
  hitAt = o + d * ((-0.50 - o.z) / d.z); float w = foot * 0.45 + 0.0015, x = hitAt.x + 0.47, s = uS + hitAt.y;
  float by = mod(s, 2.4) - 1.2, rail = band(abs(x), -1.0, 0.045, w);
  if (rail > 0.5 || band(by, -0.05, 0.05, w + gradY.y * 1.6) * band(x, -0.55, 0.10, w) > 0.5) {
    made = rail > 0.5 ? mix(vec3(0.10, 0.092, 0.082), vec3(0.62, 0.58, 0.52), band(abs(x), -1.0, 0.012, w)) * (0.75 + 0.5 * mark(vec2(x * 4.0, s * 0.3)).g) : vec3(0.070, 0.055, 0.045);
    made *= 1.0 - 0.5 * band(abs(x), 0.012, 0.018, w); if (rail <= 0.5 && length(vec2(abs(x) - 0.06, by)) < 0.012) made = vec3(0.2);
    own = made * uAmbient * 0.12;
  } else {
    vec3 p = o + d * ((-0.82 - o.z) / d.z); x = p.x - 0.30; float k = clamp(floor(x / 0.034 + 0.5), -1.0, 2.0), r = (x - k * 0.034) / 0.0075; w = (foot * 0.6 + 0.001) / 0.0075;
    rope = line(r, 1.0, w);
    if (rope > 0.02) {
      float lay = sin((p.y - uS + r * 0.008) * 230.0 + k) * 0.5 + 0.5; lay = mix(lay, 0.5, clamp((foot + gradY.y * 1.6) * 60.0, 0.0, 1.0)); // it runs the other way
      front += rope * vec3(0.16, 0.145, 0.125) * (0.3 + 0.7 * sqrt(max(1.0 - min(r * r, 1.0), 0.0))) * (0.5 + lay) * (uCarC * carGlow(p) + uAmbient * 0.28);
    }
    // the wall, unless it has been left out
    float tb = (WALL - o.z) / d.z, ts = ((d.x > 0.0 ? SIDE : -SIDE) - o.x) / (abs(d.x) > 1e-4 ? d.x : 1e-4); bool side = ts < tb, plain = true; hitAt = p = o + d * min(ts, tb);
#if RIDE == 2
    if (!side && p.y > uTwin.z && p.y < uTwin.w) {
      plain = false;
      if (!twin(o, d, eye)) { vec3 q = o + d * ((-3.7 - o.z) / d.z); float reach = q.y - uTwin.x - 1.2; made = vec3(0.0); own = tile(0.0, vec2(q.x, uS + q.y) * 0.8) * (uCarC * 0.02 + vec3(1.0, 0.62, 0.30) * uTwin.y * 0.30 * exp(-reach * reach * 0.25)); }
      float rim = min(p.y - uTwin.z, uTwin.w - p.y); if (rim < 0.16) { made = tile(0.0, vec2(p.x, uS + p.y)) * smoothstep(0.0, 0.05, abs(rim - 0.13)); own = vec3(0.0); }
    }
#elif RIDE == 1
    if (!side && p.y > uHall.x && p.y < uHall.y) {
      plain = false; made = vec3(0.0); own = hall(o, d, uS); float rim = min(p.y - uHall.x, uHall.y - p.y);
      if (rim < 0.22) { made = vec3(0.126, 0.084, 0.060) * (0.5 + mark(vec2(p.x, uS + p.y) * 1.4).g) * (0.35 + 0.65 * smoothstep(0.0, 0.035, rim) * smoothstep(0.22, 0.185, rim)); own = made * 0.025 * uHall.z; }
    }
#endif
    if (plain) {
      if (side) { facing = vec3(-sign(d.x), 0.0, 0.0); d = normalize(vec3(d.z * sign(d.x) * 0.6, d.y, -max(abs(d.x), 0.25))); }
      wall(p, d, side ? p.z + 3.1 : p.x);
    }
  }
  return (own + made * lightAt(hitAt, facing)) * (1.0 - rope) + front;
}

/** What comes through the glass at p, seen from eye. bend: how the uneven glass turns the ray; pix: angle of one pixel. */
vec3 shaftView(vec3 p, vec3 eye, vec2 bend, float pix) {
  if (uLost > 0.99) return vec3(0.004, 0.004, 0.005);
  vec3 d = normalize(p - eye); d = normalize(vec3(d.xy + bend, min(d.z, -0.05)));
  int n = uBlur > 0.004 ? uTaps : 1; float stepLen = uBlur / float(n);
  foot = pix * 2.6 / max(-d.z, 0.3); gradX = vec2(foot / 1.6, 0.0); gradY = vec2(0.0, (foot + stepLen) / 1.6);
  grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * uFrame, vec2(0.06711056, 0.00583715))));
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 8; i++) { if (i >= n) break; shutter = n > 1 ? (float(i) + grain) * stepLen - uBlur * 0.5 : 0.0; sum += min(scene(p + vec3(0.0, shutter, 0.0), d, eye), vec3(12.0)); }
  return sum / float(n) * (1.0 - uLost);
}
`;
