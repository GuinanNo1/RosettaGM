// CircuitVST: small DSP pieces shared by the synth, the sample tracks and the mixer.
#pragma once
#include <cmath>
#include <cstdint>
#include <cstring>
#include <algorithm>
#include <vector>

namespace cvst {
constexpr int CHUNK = 16;                       // longest run between control updates, in samples
constexpr float kPi = 3.14159265358979f;
template <class T> inline T clampv(T v, T lo, T hi) { return v < lo ? lo : v > hi ? hi : v; }
inline float db2lin(float d) { return std::exp(d * 0.11512925465f); }
inline float fracf(float x) { return x - std::floor(x); }
struct Pt { float x, y; };
template <int N> inline float interp(const Pt (&t)[N], float x) {      // linear, held at both ends
  if (x <= t[0].x) return t[0].y;
  for (int i = 1; i < N; i++) if (x <= t[i].x) return t[i - 1].y + (t[i].y - t[i - 1].y) * (x - t[i - 1].x) / (t[i].x - t[i - 1].x);
  return t[N - 1].y;
}
template <int N> inline float interpLog(const Pt (&t)[N], float x) {   // linear in log(y)
  if (x <= t[0].x) return t[0].y;
  for (int i = 1; i < N; i++) if (x <= t[i].x) {
    const float a = std::log(t[i - 1].y), b = std::log(t[i].y);
    return std::exp(a + (b - a) * (x - t[i - 1].x) / (t[i].x - t[i - 1].x));
  }
  return t[N - 1].y;
}

// A value that follows its target with a time constant (Web Audio's setTargetAtTime).
struct Smooth {
  float v = 0, target = 0;
  void snap(float t) { v = target = t; }
  void step(float k) { v += (target - v) * k; if (std::fabs(target - v) < 1e-6f) v = target; }
};
inline float tauK(float seconds, float sr, int n) { return 1.f - std::exp(-(float)n / (seconds * sr)); }

// State-variable filter (trapezoidal): the same responses as the RBJ biquads of Web Audio, but
// steady while its cutoff moves every sample.
struct Svf {
  float s1 = 0, s2 = 0;
  void reset() { s1 = s2 = 0; }
  // type 0 low-pass, 1 band-pass (0 dB peak), 2 high-pass; g = tan(pi f / sr), k = 1 / Q
  inline float run(float x, float g, float k, int type) {
    const float a1 = 1.f / (1.f + g * (g + k));
    const float hp = (x - (g + k) * s1 - s2) * a1;
    const float v1 = g * hp, bp = v1 + s1;
    s1 = bp + v1;
    const float v2 = g * bp, lp = v2 + s2;
    s2 = lp + v2;
    return type == 0 ? lp : type == 1 ? k * bp : hp;
  }
};
inline float svfG(float hz, float sr) { return std::tan(kPi * clampv(hz, 1.f, sr * 0.495f) / sr); }

struct Biquad {
  float b0 = 1, b1 = 0, b2 = 0, a1 = 0, a2 = 0, z1 = 0, z2 = 0;
  void reset() { z1 = z2 = 0; }
  inline float run(float x) { const float y = b0 * x + z1; z1 = b1 * x - a1 * y + z2; z2 = b2 * x - a2 * y; return y; }
  void set(float B0, float B1, float B2, float A0, float A1, float A2) { const float i = 1.f / A0; b0 = B0 * i; b1 = B1 * i; b2 = B2 * i; a1 = A1 * i; a2 = A2 * i; }
  void copy(const Biquad& o) { b0 = o.b0; b1 = o.b1; b2 = o.b2; a1 = o.a1; a2 = o.a2; }
  void lowShelf(float hz, float db, float sr) {
    const float A = std::pow(10.f, db / 40), w = 2 * kPi * hz / sr, c = std::cos(w), al = std::sin(w) / 2 * 1.41421356f, r = 2 * std::sqrt(A) * al;
    set(A * ((A + 1) - (A - 1) * c + r), 2 * A * ((A - 1) - (A + 1) * c), A * ((A + 1) - (A - 1) * c - r),
        (A + 1) + (A - 1) * c + r, -2 * ((A - 1) + (A + 1) * c), (A + 1) + (A - 1) * c - r);
  }
  void highShelf(float hz, float db, float sr) {
    const float A = std::pow(10.f, db / 40), w = 2 * kPi * hz / sr, c = std::cos(w), al = std::sin(w) / 2 * 1.41421356f, r = 2 * std::sqrt(A) * al;
    set(A * ((A + 1) + (A - 1) * c + r), -2 * A * ((A - 1) + (A + 1) * c), A * ((A + 1) + (A - 1) * c - r),
        (A + 1) - (A - 1) * c + r, 2 * ((A - 1) - (A + 1) * c), (A + 1) - (A - 1) * c - r);
  }
  void peaking(float hz, float db, float q, float sr) {
    const float A = std::pow(10.f, db / 40), w = 2 * kPi * hz / sr, c = std::cos(w), al = std::sin(w) / (2 * q);
    set(1 + al * A, -2 * c, 1 - al * A, 1 + al / A, -2 * c, 1 - al / A);
  }
  void allpass(float hz, float q, float sr) {
    const float w = 2 * kPi * clampv(hz, 10.f, sr * 0.49f) / sr, c = std::cos(w), al = std::sin(w) / (2 * q);
    set(1 - al, -2 * c, 1 + al, 1 + al, -2 * c, 1 - al);
  }
};

// Two-times oversampling around a waveshaper: a 31-tap half-band filter each way.
struct Over2 {
  static constexpr int T = 8;                    // non-zero taps on each side of the centre
  float up[2 * T] = {}, dn[2 * T] = {}, dc[2 * T] = {};
  int pu = 0, pd = 0;
  static const float* taps() {
    static float h[T]; static bool ready = [] {
      float sum = 0;
      for (int i = 0; i < T; i++) { const float n = 2 * i + 1; h[i] = std::sin(kPi * n / 2) / (kPi * n / 2) * (0.54f + 0.46f * std::cos(kPi * n / (2 * T))); sum += h[i]; }
      for (int i = 0; i < T; i++) h[i] *= 0.5f / sum;       // 2 * sum = 1
      return true;
    }(); (void)ready; return h;
  }
  void reset() { std::memset(this, 0, sizeof(*this)); }
  template <class F> inline float run(float x, F&& f) {
    const float* h = taps();
    constexpr int M = 2 * T - 1;
    up[pu] = x;
    float mid = 0;
    for (int i = 0; i < T; i++) mid += h[i] * (up[(pu - (T - 1 - i)) & M] + up[(pu - (T + i)) & M]);
    const float even = up[(pu - T) & M];           // the sample just before the midpoint
    pu = (pu + 1) & M;
    const float a = f(even), b = f(mid);           // in time order: even, then the midpoint after it
    dn[pd] = b; dc[pd] = a;
    float s = 0;
    for (int i = 0; i < T; i++) s += h[i] * (dn[(pd - (T - 1 - i)) & M] + dn[(pd - (T + i)) & M]);
    const float y = 0.5f * (dc[(pd - (T - 1)) & M] + s);
    pd = (pd + 1) & M;
    return y;
  }
};

struct DelayLine {
  std::vector<float> b; int w = 0, mask = 0;
  void init(int need) { int n = 16; while (n < need + 4) n *= 2; b.assign(n, 0.f); mask = n - 1; w = 0; }
  void clear() { std::fill(b.begin(), b.end(), 0.f); }
  inline void push(float x) { b[w] = x; w = (w + 1) & mask; }
  // d samples before the newest one pushed
  inline float read(float d) const { const int i = (int)d; const float f = d - i; const float a = b[(w - 1 - i) & mask], c = b[(w - 2 - i) & mask]; return a + (c - a) * f; }
};

// The browser's DynamicsCompressor (its static curve and make-up gain) as TracksDECK uses it,
// without the look-ahead.
struct Comp {
  float th = -6, knee = 6, ratio = 12, k = 1, lt = 0.5f, yKnee = 0, makeup = 1, env = 1, aA = 0, aR = 0;
  float gainFor(float x) const {                  // output / input for a linear input level
    if (x <= lt) return 1;
    const float xdb = 20 * std::log10(x);
    if (xdb <= th + knee) return (lt + (1 - std::exp(-k * (x - lt))) / k) / x;
    return db2lin(yKnee + (xdb - (th + knee)) / ratio) / x;
  }
  void init(float sr, float threshold, float kneeDb, float rat, float attack, float release) {
    th = threshold; knee = kneeDb; ratio = rat; lt = db2lin(th);
    const float xe = db2lin(th + knee), x2 = xe * 1.001f;
    float lo = 0.1f, hi = 10000;
    auto curve = [&](float x, float kk) { return lt + (1 - std::exp(-kk * (x - lt))) / kk; };
    for (int i = 0; i < 40; i++) {
      const float m = std::sqrt(lo * hi);
      const float slope = (20 * std::log10(curve(x2, m)) - 20 * std::log10(curve(xe, m))) / (20 * std::log10(x2 / xe));
      if (slope < 1 / ratio) hi = m; else lo = m;
    }
    k = std::sqrt(lo * hi);
    yKnee = 20 * std::log10(curve(xe, k));
    makeup = std::pow(1 / gainFor(1.f), 0.6f);
    aA = tauK(attack, sr, 1); aR = tauK(release, sr, 1); env = 1;
  }
  inline void run(float& l, float& r) {
    const float p = std::max(std::fabs(l), std::fabs(r));
    const float g = p > lt ? gainFor(p) : 1.f;
    env += (g - env) * (g < env ? aA : aR);
    l *= env * makeup; r *= env * makeup;
  }
};

// In place, up to 4096 points; the twiddles come from one table.
struct Twiddles { float c[2048], s[2048]; Twiddles() { for (int i = 0; i < 2048; i++) { const double a = 2 * 3.14159265358979323846 * i / 4096; c[i] = (float)std::cos(a); s[i] = (float)std::sin(a); } } };
inline void fft(float* re, float* im, int n, bool inverse) {
  static const Twiddles tw;
  for (int i = 1, j = 0; i < n; i++) { int bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { std::swap(re[i], re[j]); std::swap(im[i], im[j]); } }
  const float sign = inverse ? 1.f : -1.f;
  for (int half = 1; half < n; half *= 2) {
    float wr[2048], wi[2048]; const int step = 2048 / half;
    for (int k = 0; k < half; k++) { wr[k] = tw.c[k * step]; wi[k] = sign * tw.s[k * step]; }
    for (int i = 0; i < n; i += 2 * half) {
      float *ar = re + i, *ai = im + i, *br = ar + half, *bi = ai + half;
      for (int k = 0; k < half; k++) { const float tr = br[k] * wr[k] - bi[k] * wi[k], ti = br[k] * wi[k] + bi[k] * wr[k]; br[k] = ar[k] - tr; bi[k] = ai[k] - ti; ar[k] += tr; ai[k] += ti; }
    }
  }
}
}
