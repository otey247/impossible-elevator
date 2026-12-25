// Stream-power landscape evolution with a slope limit: the process that carves alpine ridges.
// Uplift raises the massif, rivers cut down in proportion to the area they drain, and faces
// steeper than the rock can hold break back. Called from mountains.py through ctypes.
#include <math.h>
#include <stdlib.h>
#include <string.h>

static unsigned rs = 1234567u;
static float rnd(void) { rs ^= rs << 13; rs ^= rs >> 17; rs ^= rs << 5; return (rs & 0xffffff) / 16777216.0f; }

// h: height (m), up: uplift per step (m), hard: 0..1 rock strength (scales the slope limit), dx: cell (m)
void evolve(float *h, const float *up, const float *hard, int n, float dx, int iters, float K, float m, float tanLo, float tanHi) {
  int N = n * n;
  int *rec = malloc(N * sizeof(int)), *ndon = malloc((N + 1) * sizeof(int)), *don = malloc(N * sizeof(int)), *stack = malloc(N * sizeof(int)), *work = malloc(N * sizeof(int));
  float *A = malloc(N * sizeof(float)), *len = malloc(N * sizeof(float));
  static const int ox[8] = {1, 1, 0, -1, -1, -1, 0, 1}, oy[8] = {0, 1, 1, 1, 0, -1, -1, -1};
  for (int it = 0; it < iters; it++) {
    for (int y = 0; y < n; y++) for (int x = 0; x < n; x++) {
      int i = y * n + x, best = i; float bs = 0, bl = dx;
      if (x > 0 && y > 0 && x < n - 1 && y < n - 1 && up[i] > 0) for (int k = 0; k < 8; k++) {
        int j = i + ox[k] + oy[k] * n; float l = (k & 1) ? dx * 1.41421356f : dx;
        float s = (h[i] - h[j]) / l * (0.85f + 0.3f * rnd()); // a little chance keeps channels off the grid axes
        if (s > bs) { bs = s; best = j; bl = l; }
      }
      rec[i] = best; len[i] = bl;
    }
    memset(ndon, 0, (N + 1) * sizeof(int));
    for (int i = 0; i < N; i++) if (rec[i] != i) ndon[rec[i] + 1]++;
    for (int i = 0; i < N; i++) ndon[i + 1] += ndon[i];
    memcpy(work, ndon, N * sizeof(int));
    for (int i = 0; i < N; i++) if (rec[i] != i) don[work[rec[i]]++] = i;
    int sp = 0;
    for (int i = 0; i < N; i++) if (rec[i] == i) { // depth-first from every outlet: donors always come later
      int head = sp; stack[sp++] = i;
      while (head < sp) { int c = stack[head++]; for (int d = ndon[c]; d < ndon[c + 1]; d++) stack[sp++] = don[d]; }
    }
    for (int i = 0; i < N; i++) A[i] = dx * dx;
    for (int k = sp - 1; k >= 0; k--) { int i = stack[k]; if (rec[i] != i) A[rec[i]] += A[i]; }
    for (int k = 0; k < sp; k++) {
      int i = stack[k], r = rec[i];
      if (up[i] <= 0) { h[i] = 0; continue; }
      if (r == i) { h[i] += up[i]; continue; }
      float F = K * powf(A[i], m) / len[i];
      float v = (h[i] + up[i] + F * h[r]) / (1 + F);
      float lim = h[r] + (tanLo + (tanHi - tanLo) * hard[i]) * len[i];
      h[i] = v > lim ? lim : v;
    }
  }
  free(rec); free(ndon); free(don); free(stack); free(work); free(A); free(len);
}

// Loose snow slides until it rests: deposits on benches and in gullies, sheds from steep faces.
void settle(const float *rock, float *snow, int n, float dx, int iters, float tanRest) {
  static const int ox[8] = {1, 1, 0, -1, -1, -1, 0, 1}, oy[8] = {0, 1, 1, 1, 0, -1, -1, -1};
  for (int it = 0; it < iters; it++) for (int pass = 0; pass < n * n; pass++) {
    int i = (it & 1) ? n * n - 1 - pass : pass, x = i % n, y = i / n;
    if (x < 1 || y < 1 || x > n - 2 || y > n - 2 || snow[i] <= 0) continue;
    float hi = rock[i] + snow[i], bs = 0; int b = -1; float bl = dx;
    for (int k = 0; k < 8; k++) { int j = i + ox[k] + oy[k] * n; float l = (k & 1) ? dx * 1.41421356f : dx, s = (hi - rock[j] - snow[j]) / l; if (s > bs) { bs = s; b = j; bl = l; } }
    if (b >= 0 && bs > tanRest) { float mv = 0.5f * (bs - tanRest) * bl; if (mv > snow[i]) mv = snow[i]; snow[i] -= mv; snow[b] += mv; }
  }
}
