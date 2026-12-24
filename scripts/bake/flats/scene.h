// The cloudscape: which storms stand where. Azimuth 0 is straight out of the elevator, positive to the right.

/** A cumulonimbus or a growing tower: stacked thermals leaning downwind, with younger turrets on its flank. */
static Shape storm(F H, F R, uint32_t seed, F lean = 0.12f, F flank = -1, int nf = 4, bool anvil = true, int nb = 0) {
  Shape s; s.seed = seed; s.top = H; Rng g(seed); F b = s.base;
  auto column = [&](F x0, F z0, F h, F r, F ln) {
    F y = b - 0.2f; while (y < h - r * 0.55f) { F t = (y - b) / max(h - b, 0.1f); F rr = r * (1.12f - 0.42f * t + 0.18f * t * t); int n = 3; s.ball(x0 + ln * (y - b), y + rr * 0.35f, z0, rr * 0.86f, 0.9f, 0.6f * r * 0.5f);
      for (int i = 0; i < n; i++) { F a = g.r(0, 2 * PI), q = rr * g.r(0.42f, 0.66f); s.ball(x0 + ln * (y - b) + cosf(a) * q, y + rr * g.r(0.1f, 0.7f), z0 + sinf(a) * q, rr * g.r(0.48f, 0.68f), g.r(0.85f, 1.15f), 0.18f * r); } y += rr * 0.62f; }
    F xt = x0 + ln * (h - b); s.ball(xt, h - r * 0.62f, z0, r * 0.72f, 1, 0.25f * r); for (int i = 0; i < 4; i++) { F a = g.r(0, 2 * PI); s.ball(xt + cosf(a) * r * 0.45f, h - r * g.r(0.55f, 0.85f), z0 + sinf(a) * r * 0.45f, r * g.r(0.3f, 0.46f), 1, 0.12f * r); } };
  column(0, 0, H, R, lean);
  column(R * 0.9f, R * 0.3f, H * 0.72f, R * 0.72f, lean * 0.8f); column(-R * 0.75f * -flank, -R * 0.25f, H * 0.62f, R * 0.7f, lean);
  F x = flank * R * 1.25f, h = H * 0.6f, r = R * 0.62f; for (int i = 0; i < nf; i++) { column(x, g.r(-0.6f, 0.9f) * R, h * g.r(0.85f, 1.1f), r, lean * 0.7f); x += flank * r * g.r(1.15f, 1.5f); h = b + (h - b) * g.r(0.6f, 0.78f); r *= g.r(0.72f, 0.86f); }
  x = -flank * R * 1.05f; h = H * 0.56f; r = R * 0.5f; for (int i = 0; i < nb; i++) { column(x, g.r(0.3f, 1.3f) * R, h, r, lean * 0.7f); x -= flank * r * g.r(1.2f, 1.5f); h = b + (h - b) * g.r(0.55f, 0.7f); r *= g.r(0.7f, 0.85f); }
  // a low wide shelf that all of them rise from
  for (int i = 0; i < 9; i++) { F u = g.r(-1, 1); s.ball(flank * R * 1.2f + u * R * 2.6f, b + g.r(0, 0.35f), g.r(-0.8f, 1.1f) * R, R * g.r(0.4f, 0.7f), 0.5f, 0.4f); }
  if (anvil) { s.anvil = true; s.anvC = {lean * (H - b) + R * 1.6f, H - 1.7f, 0}; s.anvR = {R * 4.6f, 1.7f, R * 2.5f}; s.anvT = {lean * (H - b), R * 1.45f, 0}; }
  return s; }
/** A field of small fair-weather cumulus over a rectangle. */
static Shape field(F X, F Z, int n, F big, uint32_t seed, F base = 1.0f) {
  Shape s; s.seed = seed; s.base = base; s.billow = 0.62f; Rng g(seed);
  for (int i = 0; i < n; i++) { F x = g.r(-X, X), z = g.r(-Z, Z), m = big * powf(g.u(), 1.7f) + 0.3f; int k = 3 + (int)(m * 5); for (int j = 0; j < k; j++) { F u = g.r(-1, 1); s.ball(x + u * m * 1.5f, base + (1 - u * u) * m * g.r(0.1f, 0.75f), z + g.r(-0.5f, 0.5f) * m, m * g.r(0.4f, 0.7f) * (1 - 0.35f * fabsf(u)), g.r(0.8f, 1), 0.2f * m); } }
  return s; }
/** Long thin bars of stratus, which cross the sun low on the horizon. */
static Shape bars(F X, F Z, int n, F y0, F y1, uint32_t seed) {
  Shape s; s.seed = seed; s.base = -5; s.billow = 0.13f; s.soft = 0.16f; s.wisp = 0.3f; Rng g(seed);
  for (int i = 0; i < n; i++) { F x = g.r(-X, X), z = g.r(-Z, Z), y = g.r(y0, y1), L = g.r(3, 13); int k = 4 + L * 0.8f; for (int j = 0; j < k; j++) { F u = (j + g.r(0.2f, 0.8f)) / k * 2 - 1; Ball b; b.c = {x + u * L, y + g.r(-0.07f, 0.07f), z + g.r(-0.6f, 0.6f)}; b.r = {L / k * g.r(1.6f, 2.6f), g.r(0.09f, 0.22f) * (1.1f - 0.6f * u * u), g.r(0.8f, 2.2f)}; b.k = 0.08f; s.balls.push_back(b); } }
  return s; }

static void scene(const string &only) {
  auto on = [&](char c) { return only.empty() || only.find(c) != string::npos; };
  // A: the storm framed by the elevator doors, a whole anvil small in the distance, spreading left over the sun
  if (on('A')) { Shape s = storm(12.8f, 3.0f, 11, -0.10f, 1, 4, true, 3); s.anvC = {-6.5f, 11.0f, 1.0f}; s.anvR = {15.5f, 1.9f, 8.5f}; s.rain = 0.26f; s.rainC = {1.6f, 0, 0.5f}; s.rainR = 5.2f;
    place('A', 6.2f, 58, -6.2f, s, {-23, -0.1f, -8}, {16, 14.6f, 10.5f}, 0.062f, -102, 2.4f, {{0.5f, 5.5f, 0}, {-0.6f, 7.5f, 0.6f}}, 0.75f, 0.9f); }
  // B: the giant on the right, near enough to fill the sky
  if (on('B')) { Shape s = storm(12.8f, 3.5f, 23, 0.14f, -1, 5); s.anvC = {6.5f, 11.0f, 0}; s.anvR = {15.5f, 1.9f, 8.3f}; s.rain = 0.42f; s.rainC = {1.5f, 0, 1}; s.rainR = 5.0f;
    place('B', 56, 31, -56, s, {-17.5f, -0.1f, -8.5f}, {23, 14.6f, 8.5f}, 0.058f, -48, 2.2f); }
  // C, D: a line of growing towers on the left
  if (on('C')) { Shape s = storm(8.8f, 1.9f, 33, 0.16f, -1, 5, false); place('C', -38, 33, 38, s, {-11.5f, -0.1f, -5}, {6.5f, 10, 5}, 0.045f, 62, 2.0f, {}, 0.85f, 0.7f); }
  if (on('D')) { Shape s = storm(12.2f, 3.0f, 47, 0.16f, 1, 5); s.anvC = {6.5f, 10.4f, 0}; s.anvR = {13, 1.7f, 7}; s.rain = 0.36f; s.rainC = {1, 0, 0}; s.rainR = 4.4f; place('D', -83, 38, 83, s, {-9, -0.1f, -7.5f}, {21, 14, 7.5f}, 0.066f, 22, 2.2f); }
  // E, F, G: behind the elevator, lit full in the face
  if (on('E')) { Shape s = storm(10.6f, 2.5f, 58, 0.24f, 1, 5, false); place('E', 152, 46, -152, s, {-7, -0.1f, -6}, {17, 12.4f, 6}, 0.06f, 36, 2.2f); }
  if (on('F')) { Shape s = storm(10.6f, 2.7f, 61, -0.12f, -1, 4); s.anvC = {-8.6f, 8.9f, 0}; s.anvR = {12.5f, 1.9f, 6.4f}; place('F', -142, 58, 142, s, {-22.5f, -0.1f, -6.5f}, {8, 12, 6.5f}, 0.075f, -34, 2.2f); }
  if (on('G')) { Shape s = storm(8.2f, 2.3f, 67, 0.12f, -1, 3, false); place('G', 108, 40, -108, s, {-11, -0.1f, -5.5f}, {7, 10, 5.5f}, 0.055f, -8, 2.0f); }
  // H..M: small cumulus and bars of stratus along the horizon
  if (on('H')) { Shape s = field(24, 5, 34, 1.0f, 71); place('H', -20, 58, 20, s, {-25.5f, 0.7f, -6.5f}, {25.5f, 3.2f, 6.5f}, 0.05f, -4, 1.4f); }
  if (on('I')) { Shape s = field(26, 5, 30, 1.2f, 73); place('I', 82, 52, -82, s, {-27, 0.7f, -6.5f}, {27, 3.4f, 6.5f}, 0.05f, -4, 1.6f); }
  if (on('J')) { Shape s = field(30, 5, 32, 1.3f, 79); place('J', -112, 56, 112, s, {-31, 0.7f, -6.5f}, {31, 3.6f, 6.5f}, 0.055f, -4, 1.8f); }
  if (on('K')) { Shape s = field(34, 5, 40, 1.4f, 83); place('K', 178, 58, -178, s, {-35, 0.7f, -6.5f}, {35, 3.8f, 6.5f}, 0.055f, -4, 1.8f); }
  if (on('L')) { Shape s = bars(26, 5, 15, 2.0f, 4.3f, 89); place('L', -7, 84, 7, s, {-38, 1.6f, -7}, {38, 4.9f, 7}, 0.06f, -4, 1.0f); }
  if (on('M')) { Shape s = bars(20, 4, 9, 2.6f, 5.2f, 97); place('M', -52, 70, 52, s, {-32, 2.2f, -6}, {32, 5.8f, 6}, 0.06f, -4, 1.2f); }
}
