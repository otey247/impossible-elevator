/* Stream-power erosion on a grid (after Braun & Willett 2013). gcc -O2 -shared -fPIC -o erode.so erode.c -lm */
#include <math.h>
#include <stdlib.h>
/* h: heights (m), fixed: 1 where water holds the level, area: upstream cells out. k: strength per step. */
void erode(float *h, const unsigned char *fixed, float *area, int w, int hh, int steps, float k, float talus) {
  int n = w * hh;
  int *rec = malloc(n * 4), *cnt = malloc((n + 1) * 4), *don = malloc(n * 4), *stack = malloc(n * 4);
  const int dx[8] = {1, 1, 0, -1, -1, -1, 0, 1}, dy[8] = {0, 1, 1, 1, 0, -1, -1, -1};
  for (int s = 0; s < steps; s++) {
    for (int i = 0; i < n; i++) {
      int x = i % w, y = i / w; rec[i] = i; float best = 0;
      if (fixed[i]) continue;
      for (int d = 0; d < 8; d++) {
        int X = x + dx[d], Y = y + dy[d]; if (X < 0 || Y < 0 || X >= w || Y >= hh) continue;
        float g = (h[i] - h[Y * w + X]) * ((d & 1) ? 0.7071f : 1.f);
        if (g > best) { best = g; rec[i] = Y * w + X; }
      }
    }
    for (int i = 0; i <= n; i++) cnt[i] = 0;
    for (int i = 0; i < n; i++) if (rec[i] != i) cnt[rec[i] + 1]++;
    for (int i = 0; i < n; i++) cnt[i + 1] += cnt[i];
    int *pos = malloc(n * 4); for (int i = 0; i < n; i++) pos[i] = cnt[i];
    for (int i = 0; i < n; i++) if (rec[i] != i) don[pos[rec[i]]++] = i;
    free(pos);
    int top = 0; for (int i = 0; i < n; i++) if (rec[i] == i) stack[top++] = i;
    for (int q = 0; q < top; q++) { int i = stack[q]; for (int j = cnt[i]; j < cnt[i + 1]; j++) stack[top++] = don[j]; }
    for (int i = 0; i < n; i++) area[i] = 1;
    for (int q = top - 1; q >= 0; q--) { int i = stack[q]; if (rec[i] != i) area[rec[i]] += area[i]; }
    for (int q = 0; q < top; q++) { int i = stack[q], r = rec[i]; if (r == i) continue; float F = k * sqrtf(area[i]); h[i] = (h[i] + F * h[r]) / (1 + F); }
    if (talus > 0) for (int i = 0; i < n; i++) { int r = rec[i]; float g = h[i] - h[r]; if (g > talus) { float m = (g - talus) * 0.25f; h[i] -= m; h[r] += fixed[r] ? 0 : m; } }
  }
  free(rec); free(cnt); free(don); free(stack);
}
