// Offline sky for floor 9: a physically based sunset atmosphere, a cloudscape grown from spheres,
// and a volumetric path tracer that lights it. Writes raw float panoramas for pack.py.
//   g++ -O3 -march=native -ffast-math -fopenmp sky.cpp -o sky
//   ./sky <outDir> <width> <spp> [threads] [only=<cloud letters>]
// Units are km. x right, y up, -z straight out of the elevator; azimuth grows to the right.
#include <algorithm>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <functional>
#include <string>
#include <vector>
#include <omp.h>
using namespace std;
typedef float F;
struct V { F x, y, z; };
static inline V operator+(V a, V b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
static inline V operator-(V a, V b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
static inline V operator*(V a, F s) { return {a.x * s, a.y * s, a.z * s}; }
static inline V operator*(V a, V b) { return {a.x * b.x, a.y * b.y, a.z * b.z}; }
static inline F dot(V a, V b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static inline F len(V a) { return sqrtf(dot(a, a)); }
static inline V norm(V a) { return a * (1.f / len(a)); }
static inline V vexp(V a) { return {expf(a.x), expf(a.y), expf(a.z)}; }
static inline F clampf(F x, F a, F b) { return x < a ? a : x > b ? b : x; }
static inline F smooth(F a, F b, F x) { F t = clampf((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
static inline F mix(F a, F b, F t) { return a + (b - a) * t; }
static inline V mixv(V a, V b, F t) { return a + (b - a) * t; }
const F PI = 3.14159265f, D2R = PI / 180;
static V azel(F az, F el) { az *= D2R; el *= D2R; return {cosf(el) * sinf(az), sinf(el), -cosf(el) * cosf(az)}; }

/* ---------------------------------- random + noise ---------------------------------- */
struct Rng { uint64_t s; Rng(uint64_t x) : s(x * 0x9E3779B97F4A7C15ull + 0xD1B54A32D192ED03ull) { u(); u(); }
  inline uint32_t n() { s ^= s << 13; s ^= s >> 7; s ^= s << 17; return (uint32_t)(s >> 32); }
  inline F u() { return (n() >> 8) * (1.f / 16777216.f); }
  inline F r(F a, F b) { return a + (b - a) * u(); } };
static inline uint32_t ih(int x, int y, int z, uint32_t s) { uint32_t h = (uint32_t)x * 0x8da6b343u ^ (uint32_t)y * 0xd8163841u ^ (uint32_t)z * 0xcb1ab31fu ^ s * 0x9e3779b9u; h ^= h >> 15; h *= 0x2c1b3c6du; h ^= h >> 12; h *= 0x297a2d39u; h ^= h >> 15; return h; }
static inline F hf(uint32_t h) { return (h & 0xffffff) * (1.f / 16777216.f); }
static F vnoise(V p, uint32_t s) { // value noise, -1..1
  int x = (int)floorf(p.x), y = (int)floorf(p.y), z = (int)floorf(p.z); F fx = p.x - x, fy = p.y - y, fz = p.z - z;
  fx = fx * fx * fx * (fx * (fx * 6 - 15) + 10); fy = fy * fy * fy * (fy * (fy * 6 - 15) + 10); fz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  auto g = [&](int i, int j, int k) { return hf(ih(x + i, y + j, z + k, s)); };
  F a = mix(mix(g(0,0,0), g(1,0,0), fx), mix(g(0,1,0), g(1,1,0), fx), fy), b = mix(mix(g(0,0,1), g(1,0,1), fx), mix(g(0,1,1), g(1,1,1), fx), fy);
  return mix(a, b, fz) * 2 - 1; }
static F fbm(V p, uint32_t s, int o) { F a = 0.5f, v = 0; for (int i = 0; i < o; i++) { v += a * vnoise(p, s + i * 17); p = p * 2.03f + V{3.1f, 1.7f, 5.3f}; a *= 0.5f; } return v; }
/** Union of jittered spheres in a unit lattice, as a height 0..1: the shape of a boiling cloud top. */
static F bump(V p, uint32_t s) {
  int x = (int)floorf(p.x), y = (int)floorf(p.y), z = (int)floorf(p.z); F best = 0;
  for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    uint32_t h = ih(x + i, y + j, z + k, s);
    F dx = x + i + 0.15f + 0.7f * hf(h) - p.x, dy = y + j + 0.15f + 0.7f * hf(h * 0x9E3779B1u >> 4) - p.y, dz = z + k + 0.15f + 0.7f * hf(h * 0x85EBCA77u >> 5) - p.z;
    F R = 0.5f + 0.36f * hf(h * 0xC2B2AE3Du >> 6), q = R * R - dx * dx - dy * dy - dz * dz;
    if (q > best) best = q;
  }
  return sqrtf(best); }

/* ---------------------------------- atmosphere ---------------------------------- */
const F RG = 6360, RT = 6460;
const V BR = {5.802e-3f, 13.558e-3f, 33.1e-3f}, BO = {0.650e-3f, 1.881e-3f, 0.085e-3f};
const F MIE = 1.5f; // dust and salt haze, times clean air
const F BMS = 3.996e-3f * MIE, BMA = 0.44e-3f * MIE, HM = 1.4f;
static const V SUNE = {1.0f, 0.93f, 0.86f};
static void media(F h, V &sr, F &sm, V &ext) { F r = expf(-h / 8), m = expf(-h / HM), o = max(0.f, 1 - fabsf(h - 25) / 15); sr = BR * r; sm = BMS * m; ext = sr + V{1, 1, 1} * ((BMS + BMA) * m) + BO * o; }
static F shell(F r, F mu, F R) { F d = r * r * (mu * mu - 1) + R * R; return d < 0 ? -1 : -r * mu + sqrtf(d); }
static bool hitsGround(F r, F mu) { return mu < 0 && r * r * (mu * mu - 1) + RG * RG >= 0; }
const int TW = 256, TH = 64; static V tlut[TH][TW];
static F muOf(F u) { F s = u * 2 - 1; return s * fabsf(s); } // dense around the horizon
static F uOf(F mu) { return 0.5f + 0.5f * copysignf(sqrtf(fabsf(mu)), mu); }
static V transCalc(F r, F mu) { if (hitsGround(r, mu)) return {0, 0, 0}; F L = shell(r, mu, RT); const int N = 160; V od = {0, 0, 0}; F pt = 0;
  for (int i = 0; i < N; i++) { F t = L * powf((i + 1.f) / N, 2.f), tm = (pt + t) / 2, h = sqrtf(r * r + tm * tm + 2 * r * tm * mu) - RG; V sr, e; F sm; media(max(h, 0.f), sr, sm, e); od = od + e * (t - pt); pt = t; }
  return vexp(od * -1.f); }
static V trans(F h, F mu) { h = clampf(h, 0, 99.9f); F y = sqrtf(h / 100) * (TH - 1), x = uOf(mu) * (TW - 1); int i = min((int)x, TW - 2), j = min((int)y, TH - 2); F fx = x - i, fy = y - j;
  return mixv(mixv(tlut[j][i], tlut[j][i + 1], fx), mixv(tlut[j + 1][i], tlut[j + 1][i + 1], fx), fy); }
static F phR(F c) { return 3 / (16 * PI) * (1 + c * c); }
static F hg(F c, F g) { F d = 1 + g * g - 2 * g * c; return (1 - g * g) / (4 * PI * d * sqrtf(d)); }
static F phM(F c) { return 0.7f * hg(c, 0.8f) + 0.2f * hg(c, 0.93f) + 0.1f * hg(c, -0.3f); }
/** Sun visibility at height h with the sun at sine mu, softened over the width of the disc. */
static V sunAt(F h, F mu) { return trans(h, mu); }
const int MW = 48, MH = 32; static V mslut[MH][MW];
static V msAt(F h, F mu) { F y = sqrtf(clampf(h, 0, 99) / 100) * (MH - 1), x = uOf(mu) * (MW - 1); int i = min((int)x, MW - 2), j = min((int)y, MH - 2); F fx = x - i, fy = y - j;
  return mixv(mixv(mslut[j][i], mslut[j][i + 1], fx), mixv(mslut[j + 1][i], mslut[j + 1][i + 1], fx), fy); }
/** Multiple scattering, closed form over infinite bounces (after Hillaire 2020). */
static void buildLuts() {
  #pragma omp parallel for
  for (int j = 0; j < TH; j++) for (int i = 0; i < TW; i++) { F h = powf(j / (F)(TH - 1), 2) * 100; tlut[j][i] = transCalc(RG + max(h, 0.001f), muOf(i / (F)(TW - 1))); }
  #pragma omp parallel for
  for (int j = 0; j < MH; j++) for (int i = 0; i < MW; i++) {
    F h = max(powf(j / (F)(MH - 1), 2) * 100, 0.002f), mus = muOf(i / (F)(MW - 1)), r = RG + h; V L2 = {0, 0, 0}, fms = {0, 0, 0}; const int ND = 64, NS = 24;
    for (int d = 0; d < ND; d++) { F cz = 1 - 2 * (d + 0.5f) / ND, ph = d * 2.39996f, sz = sqrtf(1 - cz * cz), dx = sz * cosf(ph); // sun in the x,y plane
      bool gr = hitsGround(r, cz); F L = gr ? -r * cz - sqrtf(max(0.f, r * r * (cz * cz - 1) + RG * RG)) : shell(r, cz, RT); V T = {1, 1, 1}; F pt = 0; F ss = sqrtf(max(0.f, 1 - mus * mus));
      for (int k = 0; k < NS; k++) { F t = L * powf((k + 1.f) / NS, 2.f), tm = (t + pt) / 2, ds = t - pt; pt = t; F rr = sqrtf(r * r + tm * tm + 2 * r * tm * cz), hh = max(rr - RG, 0.f); V sr, e; F sm; media(hh, sr, sm, e);
        F mu2 = clampf((mus * (r + tm * cz) + ss * tm * dx) / rr, -1, 1); V st = vexp(e * -ds), sc = sr + V{1, 1, 1} * sm; V in = {(1 - st.x) / e.x, (1 - st.y) / e.y, (1 - st.z) / e.z};
        L2 = L2 + T * sc * sunAt(hh, mu2) * in * (1 / (4 * PI)); fms = fms + T * sc * in; T = T * st; }
      if (gr) { F mu2 = (mus * (r + L * cz) + ss * L * dx) / RG; if (mu2 > 0) L2 = L2 + T * sunAt(0, mu2) * (mu2 * 0.5f / PI); } }
    L2 = L2 * (1.f / ND); fms = fms * (1.f / ND); mslut[j][i] = {L2.x / (1 - fms.x), L2.y / (1 - fms.y), L2.z / (1 - fms.z)}; }
}
static V SUN; // direction to the sun for the air
/** Light scattered toward the ground-level eye along d, up to distance `far` (all the way when far < 0). */
static V skyRay(V d, F far, V *Tout = nullptr) {
  F r = RG + 0.002f, mu = d.y, L = hitsGround(r, mu) ? -r * mu - sqrtf(max(0.f, r * r * (mu * mu - 1) + RG * RG)) : shell(r, mu, RT); if (far > 0) L = min(L, far);
  V T = {1, 1, 1}, sum = {0, 0, 0}; const int N = 64; F pt = 0, c = dot(d, SUN), pr = phR(c), pm = phM(c);
  for (int k = 0; k < N; k++) { F t = L * powf((k + 1.f) / N, 2.2f), tm = (t + pt) / 2, ds = t - pt; pt = t; V p = {d.x * tm, r + d.y * tm, d.z * tm}; F rr = len(p), hh = max(rr - RG, 0.f); V sr, e; F sm; media(hh, sr, sm, e);
    F mus = dot(p, SUN) / rr; V st = vexp(e * -ds), in = {(1 - st.x) / e.x, (1 - st.y) / e.y, (1 - st.z) / e.z}; V s = sunAt(hh, mus) * (sr * pr + V{1, 1, 1} * (sm * pm)) + msAt(hh, mus) * (sr + V{1, 1, 1} * sm);
    sum = sum + T * s * in; T = T * st; }
  if (Tout) *Tout = T; return sum * SUNE; }

/** Sky panorama used as light on the clouds: azimuth from the sun 0..180, sine-spaced elevation; mirrored below (salt water). */
const int SW = 96, SH = 64; static V skyT[SH][SW];
static V skyDir(V d) { F el = fabsf(asinf(clampf(d.y, -1, 1))) / (PI / 2), az = fabsf(atan2f(d.x, -d.z) - atan2f(SUN.x, -SUN.z)); if (az > PI) az = 2 * PI - az; F x = az / PI * (SW - 1), y = sqrtf(el) * (SH - 1); int i = min((int)x, SW - 2), j = min((int)y, SH - 2); F fx = x - i, fy = y - j;
  return mixv(mixv(skyT[j][i], skyT[j][i + 1], fx), mixv(skyT[j + 1][i], skyT[j + 1][i + 1], fx), fy); }

const F SUN_AZ = -4.0f, SUN_EL = 0.9f, EL_MAX = 38; // azimuth 0 is straight out of the elevator, positive to the right
/* ---------------------------------- clouds ---------------------------------- */
const F EXT = 60; // extinction of dense cloud, per km
struct Ball { V c, r; F k; }; // ellipsoid
struct Cloud {
  char id; V o, size; F vx; int nx, ny, nz; V sun; V cx; // sun: direction used to light this cloud
  vector<uint8_t> d; vector<F> od, od2; V sun2{0, 0, 0}; F w1 = 1, w2 = 0; int ox, oy, oz; vector<uint8_t> maj; int mx, my, mz; vector<V> bolts;
  static const int B = 8;
  inline F at(int i, int j, int k) const { if ((unsigned)i >= (unsigned)nx || (unsigned)j >= (unsigned)ny || (unsigned)k >= (unsigned)nz) return 0; F v = d[((size_t)k * ny + j) * nx + i] * (1.f / 255); return v * v * EXT; }
  inline F sample(V p, Rng &g) const { V q = (p - o) * (1 / vx); return at((int)floorf(q.x + g.u() - 0.5f), (int)floorf(q.y + g.u() - 0.5f), (int)floorf(q.z + g.u() - 0.5f)); }
  inline F odAt(const vector<F> &od, V p) const { V q = (p - o) * (0.5f / vx); q = q - V{0.5f, 0.5f, 0.5f}; int i = (int)floorf(q.x), j = (int)floorf(q.y), k = (int)floorf(q.z); F fx = q.x - i, fy = q.y - j, fz = q.z - k; i = clampf(i, 0, ox - 2); j = clampf(j, 0, oy - 2); k = clampf(k, 0, oz - 2);
    const F *a = &od[((size_t)k * oy + j) * ox + i], *b = a + ox, *c = a + (size_t)ox * oy, *e = c + ox;
    return mix(mix(mix(a[0], a[1], fx), mix(b[0], b[1], fx), fy), mix(mix(c[0], c[1], fx), mix(e[0], e[1], fx), fy), fz); }
  bool box(V p, V d3, F &t0, F &t1) const { t0 = 0; t1 = 1e9; const F *a = &p.x, *b = &d3.x, *oo = &o.x, *s = &size.x; for (int i = 0; i < 3; i++) { F iv = 1 / (fabsf(b[i]) < 1e-9f ? 1e-9f : b[i]), x = (oo[i] - a[i]) * iv, y = (oo[i] + s[i] - a[i]) * iv; if (x > y) swap(x, y); t0 = max(t0, x); t1 = min(t1, y); } return t0 < t1; }
  /** Distance to the next collision along the ray (delta tracking with block majorants), or -1. `sc` scales the extinction. */
  F collide(V p, V dir, F sc, Rng &g, F limit) const {
    F t0, t1; if (!box(p, dir, t0, t1)) return -1; t1 = min(t1, limit); F t = t0 + 1e-5f; const F bs = B * vx;
    while (t < t1) { V q = p + dir * t; V b = (q - o) * (1 / bs); int i = clampf((int)b.x, 0, mx - 1), j = clampf((int)b.y, 0, my - 1), k = clampf((int)b.z, 0, mz - 1);
      F m = maj[((size_t)k * my + j) * mx + i] * (1.f / 255); m = m * m * EXT * sc;
      F ex = ((dir.x > 0 ? i + 1 : i) * bs + o.x - q.x) / (fabsf(dir.x) < 1e-9f ? 1e-9f : dir.x), ey = ((dir.y > 0 ? j + 1 : j) * bs + o.y - q.y) / (fabsf(dir.y) < 1e-9f ? 1e-9f : dir.y), ez = ((dir.z > 0 ? k + 1 : k) * bs + o.z - q.z) / (fabsf(dir.z) < 1e-9f ? 1e-9f : dir.z);
      F e = max(min(fabsf(ex), min(fabsf(ey), fabsf(ez))), 0.f) + 1e-4f;
      if (m <= 0) { t += e; continue; }
      F s = -logf(1 - g.u()) / m; if (s > e) { t += e; continue; }
      t += s; if (t >= t1) return -1; if (sample(p + dir * t, g) * sc > g.u() * m) return t; }
    return -1; }
  void finish() {
    mx = (nx + B - 1) / B; my = (ny + B - 1) / B; mz = (nz + B - 1) / B; maj.assign((size_t)mx * my * mz, 0);
    #pragma omp parallel for schedule(dynamic)
    for (int k = 0; k < mz; k++) for (int j = 0; j < my; j++) for (int i = 0; i < mx; i++) { uint8_t m = 0; for (int c = max(0, k * B - 1); c < min(nz, k * B + B + 1); c++) for (int b = max(0, j * B - 1); b < min(ny, j * B + B + 1); b++) { const uint8_t *r = &d[((size_t)c * ny + b) * nx]; for (int a = max(0, i * B - 1); a < min(nx, i * B + B + 1); a++) m = max(m, r[a]); } maj[((size_t)k * my + j) * mx + i] = m; }
    ox = (nx + 1) / 2 + 1; oy = (ny + 1) / 2 + 1; oz = (nz + 1) / 2 + 1; od.assign((size_t)ox * oy * oz, 0); if (w2 > 0) od2 = od;
    #pragma omp parallel for schedule(dynamic)
    for (int k = 0; k < oz; k++) { Rng g(k * 7919 + id); for (int j = 0; j < oy; j++) for (int i = 0; i < ox; i++) { V p = o + V{(i + 0.5f) * 2 * vx, (j + 0.5f) * 2 * vx, (k + 0.5f) * 2 * vx}; od[((size_t)k * oy + j) * ox + i] = depth(p, sun, 1.6f * vx, g); if (w2 > 0) od2[((size_t)k * oy + j) * ox + i] = depth(p, sun2, 1.6f * vx, g); } }
  }
  F depth(V p, V dir, F st, Rng &g) const { F t0, t1, s = 0; if (!box(p, dir, t0, t1)) return 0; const F bs = B * vx; F t = t0 + st * g.u();
    while (t < t1) { V q = p + dir * t; V b = (q - o) * (1 / bs); int i = clampf((int)b.x, 0, mx - 1), j = clampf((int)b.y, 0, my - 1), k = clampf((int)b.z, 0, mz - 1); if (!maj[((size_t)k * my + j) * mx + i]) { t += bs * 0.5f; continue; } s += sample(q, g) * st; if (s > 60) break; t += st; }
    return s; }
};
const F SUNK = 4.6f; // sunlight in the scene units of gradient.py
static vector<Cloud> clouds;
static const int VERSION = 7; // of density(): raise it to grow everything again

/* Shape of one storm in its own frame (centre of the base at the origin, +x downwind). */
struct Shape {
  vector<Ball> balls; F base = 1.1f; F top = 12; bool anvil = false; V anvC = {0, 0, 0}; V anvR = {1, 1, 1}; V anvT = {0, 1, 0}; F rain = 0; V rainC = {0, 0, 0}; F rainR = 2; F billow = 1; uint32_t seed = 1; F wisp = 0; F soft = 0.07f;
  void ball(F x, F y, F z, F r, F sy = 1, F k = 0.5f) { balls.push_back({{x, y, z}, {r, r * sy, r}, k}); }
  /** Rough signed distance to the stacked balls; `near` limits it to the ones that matter around p. */
  F macro(V p, const vector<Ball> &near) const { F d = 99; for (auto &b : near) { V q = {(p.x - b.c.x) / b.r.x, (p.y - b.c.y) / b.r.y, (p.z - b.c.z) / b.r.z}; F l = len(q), e = (l - 1) * min(b.r.x, b.r.y); if (e > d + b.k) continue; if (e < d - b.k) { d = e; continue; } F h = 0.5f + 0.5f * (d - e) / b.k; d = mix(d, e, h) - b.k * h * (1 - h); } return d; }
};
/** Extinction 0..1 at p in the storm's frame. */
static F density(const Shape &s, V p, const vector<Ball> &near) {
  F lift = 0.12f * fbm({p.x * 0.45f, 0, p.z * 0.45f}, s.seed + 90, 3);
  F out = 0;
  if (p.y > s.base - 0.4f) {
    V w = {fbm(p * 0.23f, s.seed + 1, 3), fbm(p * 0.23f + V{9, 2, 4}, s.seed + 2, 3), fbm(p * 0.23f + V{1, 7, 8}, s.seed + 3, 3)};
    V q = p + w * 0.9f; F d = s.macro(q, near);
    // boiling: bumps on bumps, each a little less than half the size of the last
    F f = 0.5f, amp = 1.0f * s.billow, rest = amp * 2.2f; F calm = smooth(s.base + 0.2f, s.base + 1.8f, p.y);
    amp *= 0.35f + 0.65f * calm;
    for (int o = 0; o < 7 && d < rest; o++) { if (d < -rest * 0.6f - 0.4f) break; F mod = 0.75f + 0.55f * vnoise(p * (f * 0.45f) + V{4, 4, 4}, s.seed + 70 + o); V b = q * f; d -= amp * mod * (bump(b + V{0.3f, 0.7f, 0.1f} * (F)o, s.seed + 20 + o) - 0.3f); q = q + V{vnoise(b, s.seed + 80 + o), vnoise(b, s.seed + 88 + o), vnoise(b, s.seed + 96 + o)} * (0.1f / f); f *= 2.13f; amp *= 0.53f; rest = amp * 2.4f; }
    F edge = s.soft * (1 + 3 * s.wisp); F a = clampf(-d / edge, 0, 1);
    a *= smooth(s.base + lift - 0.06f, s.base + lift + 0.1f, p.y); out = a;
    if (s.anvil) { // ice: the updraft flares into a wide shelf, hung with pouches, drawn out into fibres
      V c = p - s.anvC; F tx = p.x - s.anvT.x, tz = p.z - s.anvT.z, ang = atan2f(tz, tx), tr = sqrtf(tx * tx + tz * tz) / s.anvT.y, ca = cosf(ang), sa = sinf(ang);
      F rr = sqrtf(c.x * c.x / (s.anvR.x * s.anvR.x) + c.z * c.z / (s.anvR.z * s.anvR.z)); rr *= 1 + 0.17f * vnoise({ca * 1.8f, sa * 1.8f, 3}, s.seed + 40) + 0.16f * fbm({ca * 6, sa * 6, tr * 0.35f}, s.seed + 41, 4);
      if (rr < 1.1f) {
        F lid = powf(max(0.f, 1 - rr), 0.55f), funnel = expf(-1.7f * powf(tr, 1.25f)), thick = s.anvR.y * lid;
        F mam = (bump({p.x * 0.55f, p.y * 0.4f, p.z * 0.55f}, s.seed + 44) - 0.45f) * 0.75f + (bump({p.x * 1.25f, p.y * 0.9f, p.z * 1.25f}, s.seed + 47) - 0.45f) * 0.28f;
        F under = thick * 0.62f + 3.4f * funnel + mam * smooth(1.0f, 0.45f, rr) * (0.75f + 0.8f * funnel), y = c.y + 0.35f * fbm({p.x * 0.14f, 0, p.z * 0.14f}, s.seed + 45, 3) - 0.25f * rr;
        F top = thick * 0.42f + 0.35f * bump({p.x * 0.7f, p.y * 0.7f, p.z * 0.7f}, s.seed + 46) * smooth(2.2f, 0.6f, tr);
        F fib = clampf(0.5f + 1.5f * fbm({ca * 11, sa * 11, tr * 0.6f + y * 0.7f}, s.seed + 42, 4), 0.04f, 1), out1 = smooth(0.25f, 0.95f, rr);
        F ic = clampf(min((top - y) / 0.25f, (y + under) / 0.22f), 0, 1) * mix(1, fib, out1) * mix(0.6f, 0.016f, sqrtf(out1)); out = max(out, ic); }
    }
  }
  if (s.rain > 0 && p.y < s.base + 0.5f) { // falling rain, leaning with the wind, in curtains with gaps between
    F lean = (s.base - p.y) * 0.5f; V c = {p.x - s.rainC.x + lean, 0, p.z - s.rainC.z}; F r = len(c) / s.rainR; F m = smooth(1.15f, 0.1f, r + 0.45f * fbm({c.x * 0.55f, 1, c.z * 0.55f}, s.seed + 50, 3));
    F st = smooth(-0.12f, 0.42f, fbm({c.x * 1.5f, p.y * 0.12f, c.z * 0.5f}, s.seed + 51, 4)); F v = s.rain * m * (0.12f + st) * smooth(-0.25f, 0.55f, p.y) / EXT; out = max(out, v); }
  return out;
}
static void place(char id, F az, F dist, F rot, const Shape &s, V lo, V hi, F vx, F sunAz, F sunEl, const vector<V> &bolts = {}, F key = 1, F rim = 0) { // rim: light from the real sun behind, for silver linings
  Cloud c; c.id = id; c.w1 = key; c.w2 = rim; c.sun2 = azel(SUN_AZ, 1.6f); c.vx = vx; V ctr = azel(az, 0) * dist; F sag = dist * dist / (2 * 6371);
  F cr = cosf(rot * D2R), sr = sinf(rot * D2R); // local -> world: x' = cr x + sr z
  F X0 = 1e9, X1 = -1e9, Z0 = 1e9, Z1 = -1e9; for (int i = 0; i < 4; i++) { F x = i & 1 ? hi.x : lo.x, z = i & 2 ? hi.z : lo.z, wx = cr * x + sr * z, wz = -sr * x + cr * z; X0 = min(X0, wx); X1 = max(X1, wx); Z0 = min(Z0, wz); Z1 = max(Z1, wz); }
  c.o = {ctr.x + X0, lo.y - sag, ctr.z + Z0}; c.size = {X1 - X0, hi.y - lo.y, Z1 - Z0}; c.nx = ceilf(c.size.x / vx); c.ny = ceilf(c.size.y / vx); c.nz = ceilf(c.size.z / vx); c.size = {c.nx * vx, c.ny * vx, c.nz * vx};
  c.d.assign((size_t)c.nx * c.ny * c.nz, 0); c.sun = azel(sunAz, sunEl); double t = omp_get_wtime();
  // grown once, then kept: the shape rarely changes between runs, the light often does
  uint64_t hash = 1469598103934665603ull; auto eat = [&](const void *q, size_t n) { for (size_t i = 0; i < n; i++) hash = (hash ^ ((const uint8_t *)q)[i]) * 1099511628211ull; };
  eat(s.balls.data(), s.balls.size() * sizeof(Ball)); eat(&s.base, sizeof(Shape) - offsetof(Shape, base)); eat(&c.o, sizeof(V) * 2 + 16); eat(&rot, 4); eat(&VERSION, 4);
  char name[99]; snprintf(name, 99, "cache_%c_%016llx.bin", id, (unsigned long long)hash); FILE *f = fopen(name, "rb");
  if (f) { if (fread(c.d.data(), 1, c.d.size(), f) != c.d.size()) abort(); fclose(f); } else {
    const int Q = 8; const int bx = (c.nx + Q - 1) / Q, by = (c.ny + Q - 1) / Q, bz = (c.nz + Q - 1) / Q; const F reach = 0.87f * Q * vx + 0.75f + 1.15f * s.billow;
    #pragma omp parallel for schedule(dynamic) collapse(2)
    for (int K = 0; K < bz; K++) for (int J = 0; J < by; J++) for (int I = 0; I < bx; I++) {
      auto at = [&](F i, F j, F k) { F wx = X0 + i * vx, wz = Z0 + k * vx; return V{cr * wx - sr * wz, lo.y + j * vx, sr * wx + cr * wz}; };
      V m = at((I + 0.5f) * Q, (J + 0.5f) * Q, (K + 0.5f) * Q); F best = 1e9; vector<Ball> near;
      for (auto &b : s.balls) best = min(best, len(m - b.c) - max(b.r.x, max(b.r.y, b.r.z)));
      for (auto &b : s.balls) if (len(m - b.c) - max(b.r.x, max(b.r.y, b.r.z)) < max(best, 0.f) + reach * 1.3f) near.push_back(b);
      if (best > reach) near.clear();
      bool ice = s.anvil && fabsf(m.y - s.anvC.y) < 6.5f && hypotf((m.x - s.anvC.x) / s.anvR.x, (m.z - s.anvC.z) / s.anvR.z) < 1.4f, wet = s.rain > 0 && m.y < s.base + 1.2f && hypotf(m.x - s.rainC.x, m.z - s.rainC.z) < s.rainR * 1.6f + 1;
      if (near.empty() && !ice && !wet) continue;
      for (int k = K * Q; k < min(c.nz, K * Q + Q); k++) for (int j = J * Q; j < min(c.ny, J * Q + Q); j++) for (int i = I * Q; i < min(c.nx, I * Q + Q); i++) {
        V p = at(i + 0.5f, j + 0.5f, k + 0.5f); if (p.x < lo.x || p.x > hi.x || p.z < lo.z || p.z > hi.z) continue;
        F e = density(s, p, near); if (e > 0) c.d[((size_t)k * c.ny + j) * c.nx + i] = (uint8_t)clampf(sqrtf(e) * 255 + 0.5f, 0, 255); } }
    f = fopen(name, "wb"); fwrite(c.d.data(), 1, c.d.size(), f); fclose(f); }
  double t2 = omp_get_wtime(); c.finish(); for (V b : bolts) c.bolts.push_back({ctr.x + cr * b.x + sr * b.z, b.y - sag, ctr.z - sr * b.x + cr * b.z});
  fprintf(stderr, "cloud %c %dx%dx%d grow %.1fs light %.1fs\n", id, c.nx, c.ny, c.nz, t2 - t, omp_get_wtime() - t2); clouds.push_back(move(c)); }

#include "scene.h"

/* ---------------------------------- path tracer ---------------------------------- */
static V hgDir(V d, F g, Rng &r) { F u = r.u(), c; if (fabsf(g) < 1e-3f) c = 1 - 2 * u; else { F q = (1 - g * g) / (1 - g + 2 * g * u); c = (1 + g * g - q * q) / (2 * g); } c = clampf(c, -1, 1); F s = sqrtf(max(0.f, 1 - c * c)), ph = 2 * PI * r.u();
  V a = fabsf(d.y) < 0.99f ? norm({d.z, 0, -d.x}) : V{1, 0, 0}, b = {d.y * a.z - d.z * a.y, d.z * a.x - d.x * a.z, d.x * a.y - d.y * a.x}; return norm(d * c + a * (s * cosf(ph)) + b * (s * sinf(ph))); }
const F G1 = 0.86f, G2 = -0.12f, MIXG = 0.86f; // cloud droplets: a strong forward lobe, a little back
struct Out { V sun{0, 0, 0}, sky{0, 0, 0}; F a = 0, ah = 0, bolt = 0; };
static V airT(V p) { F d = len(p); V dir = p * (1 / d); F r = RG + 0.002f, mu = dir.y; V od = {0, 0, 0}; const int N = 8; for (int i = 0; i < N; i++) { F t = d * (i + 0.5f) / N; F h = sqrtf(r * r + t * t + 2 * r * t * mu) - RG; V sr, e; F sm; media(max(h, 0.f), sr, sm, e); od = od + (sr * 0.8f + V{1, 1, 1} * (sm * 0.32f)) * (d / N); } return vexp(od * -1.f); }
static F colMin(const V &p, const V &d, F sc, Rng &g, int &hit) { F best = 1e9; hit = -1; for (size_t i = 0; i < clouds.size(); i++) { F t = clouds[i].collide(p, d, sc, g, best); if (t >= 0 && t < best) { best = t; hit = i; } } return best; }
static void trace(V d, Rng &g, Out &o, bool bolts) {
  V p = {0, 0.002f, 0}; int c; F t = colMin(p, d, 1, g, c); if (c < 0) return;
  p = p + d * t; V T = airT(p); F haze = (T.x + T.y + T.z) / 3; o.a += 1; o.ah += haze;
  if (bolts) { // light from deep inside, spread by the cloud: wander a little, then fall off with distance
    const Cloud &C = clouds[c]; V q = p, dd = d; for (int n = 0; n < 5; n++) { dd = hgDir(dd, n ? 0 : 0.5f, g); F u = C.collide(q, dd, 0.12f, g, 1.2f); if (u < 0) break; q = q + dd * u; } for (V b : C.bolts) { F r = len(b - q); o.bolt += haze * expf(-r / 1.5f) / (r + 0.6f); } return; }
  F sc = 1; // extinction scale: after a few bounces forward scattering is folded into a thinner isotropic medium
  for (int n = 0; n < 260; n++) {
    const Cloud &C = clouds[c]; const F hh = max(p.y + (p.x * p.x + p.z * p.z) / (2 * 6371), 0.f);
    auto lit = [&](const V &sun, const vector<F> &od, F w) { F cs = dot(d, sun), ph = sc == 1 ? MIXG * hg(cs, n ? 0.6f : G1) + (1 - MIXG) * hg(cs, G2) : 1 / (4 * PI); o.sun = o.sun + T * trans(hh, sun.y + 0.012f) * SUNE * (w * ph * expf(-C.odAt(od, p) * (sc == 1 ? (n ? 0.5f : 1) : sc))); };
    lit(C.sun, C.od, C.w1); if (C.w2 > 0) lit(C.sun2, C.od2, C.w2);
    if (sc == 1) d = hgDir(d, g.u() < MIXG ? G1 : G2, g); else d = hgDir(d, 0, g);
    if (n == 3) sc = 0.2f;
    F s = colMin(p, d, sc, g, c); if (c < 0) { o.sky = o.sky + T * skyDir(d); return; }
    p = p + d * s; if (n > 60 && g.u() > 0.97f) return; if (n > 60) T = T * (1 / 0.97f); }
}

int main(int argc, char **argv) {
  string out = argc > 1 ? argv[1] : "."; int W = argc > 2 ? atoi(argv[2]) : 1024, spp = argc > 3 ? atoi(argv[3]) : 8; omp_set_num_threads(argc > 4 ? atoi(argv[4]) : 2); string only = argc > 5 ? argv[5] : "";
  SUN = azel(SUN_AZ, SUN_EL); buildLuts();
  #pragma omp parallel for schedule(dynamic)
  for (int j = 0; j < SH; j++) for (int i = 0; i < SW; i++) { F el = powf(j / (F)(SH - 1), 2) * 90, az = i / (F)(SW - 1) * 180; skyT[j][i] = skyRay(azel(SUN_AZ + az, max(el, 0.05f)), -1); }
  if (FILE *f = fopen("sky_in.f32", "rb")) { if (fread(skyT, 1, sizeof(skyT), f) != sizeof(skyT)) abort(); fclose(f); for (auto &r : skyT) for (V &v : r) v = v * (1 / SUNK); } // painted colours (gradient.py)
  auto save = [&](const string &n, const void *p, size_t b) { FILE *f = fopen((out + "/" + n).c_str(), "wb"); fwrite(p, 1, b, f); fclose(f); };
  save("sky.f32", skyT, sizeof(skyT));
  { vector<V> s(64); for (int i = 0; i < 64; i++) s[i] = trans(i * 0.25f, SUN.y + 0.012f) * SUNE; save("sunlight.f32", s.data(), 64 * sizeof(V)); }
  if (spp <= 0) return 0;
  scene(only);
  auto env = [](const char *n, F d) { const char *v = getenv(n); return v ? (F)atof(v) : d; }; // AZ0.. crops the view, for tests
  const F E0 = env("EL0", -0.6f), E1 = env("EL1", EL_MAX), A0 = env("AZ0", -180), AW = env("AZ1", 180) - A0; int H = lround(W * (E1 - E0) / AW); printf("%d %d %f %f\n", W, H, E0, E1); fflush(stdout);
  double t0 = omp_get_wtime(); int done = 0; const bool all = !getenv("FLASH_ONLY");
  if (all) { vector<F> buf((size_t)W * H * 9);
  #pragma omp parallel for schedule(dynamic)
  for (int y = 0; y < H; y++) { Rng g(y * 7349 + 11); for (int x = 0; x < W; x++) { Out o; int n = 0; const int probe = min(spp, 6);
      for (; n < spp; n++) { if (n == probe && o.a == 0) { n = probe; break; } trace(azel(((x + g.u()) / W) * AW + A0, E1 - (y + g.u()) / H * (E1 - E0)), g, o, false); }
      F k = 1.f / n; F *q = &buf[((size_t)y * W + x) * 9]; q[0] = o.sun.x * k; q[1] = o.sun.y * k; q[2] = o.sun.z * k; q[3] = o.sky.x * k; q[4] = o.sky.y * k; q[5] = o.sky.z * k; q[6] = o.a * k; q[7] = o.ah * k; q[8] = 0; }
    int dn; 
    #pragma omp atomic capture
    dn = ++done;
    if (dn % 40 == 0) { fprintf(stderr, "row %d/%d %.0fs\n", dn, H, omp_get_wtime() - t0); } }
  save("clouds.f32", buf.data(), buf.size() * 4);
  if (AW < 359) return 0; }
  // sun shafts: how much of the low haze along each line of sight the sun still reaches
  if (all) { int w = 720, h = 90; vector<F> s((size_t)w * h);
    #pragma omp parallel for schedule(dynamic)
    for (int y = 0; y < h; y++) { Rng g(y + 99); for (int x = 0; x < w; x++) { V d = azel((x + 0.5f) / w * 360 - 180, E1 - (y + 0.5f) / h * (E1 - E0)); F a = 0, b = 0; const int N = 72;
        for (int k = 0; k < N; k++) { F t = 110 * powf((k + g.u()) / N, 1.6f), wt = powf((k + 0.5f) / N, 0.6f); V p = d * t; F hh = max(p.y + t * t / (2 * 6371), 0.f); F m = wt * expf(-hh / 3.0f); F od = 0; for (auto &c : clouds) { od += c.depth(p, SUN, 0.35f, g); if (od > 8) break; } a += m; b += m * expf(-od); } s[y * w + x] = b / a; } }
    save("shafts.f32", s.data(), s.size() * 4); fprintf(stderr, "shafts done %.0fs\n", omp_get_wtime() - t0); }
  // a flash deep inside a far storm cell, as a separate mask
  { int w = W / 3, h = H / 3; vector<F> s((size_t)w * h);
    #pragma omp parallel for schedule(dynamic)
    for (int y = 0; y < h; y++) { Rng g(y + 5); for (int x = 0; x < w; x++) { Out o; int n = max(8, spp / 2); for (int i = 0; i < n; i++) { V d = azel(((x + g.u()) / w) * 360 - 180, E1 - (y + g.u()) / h * (E1 - E0)); V p = {0, 0.002f, 0}; int c; F t = colMin(p, d, 1, g, c); if (c < 0 || clouds[c].bolts.empty()) continue; Out q; Rng g2(g.n()); trace(d, g2, q, true); o.bolt += q.bolt; } s[y * w + x] = o.bolt / n; } }
    save("bolt.f32", s.data(), s.size() * 4); }
  fprintf(stderr, "total %.0fs\n", omp_get_wtime() - t0);
}
