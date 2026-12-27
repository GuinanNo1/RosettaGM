#include "rhythmfx.hpp"

namespace cvst {
constexpr double PI = 3.14159265358979323846;
// Straight lines between points, going on past both ends as fxlaws.js does; log = on a logarithmic y.
struct Pd { double x, y; };
template <int N> static double line(const Pd (&t)[N], double x, bool log = false) {
  int i = 1; while (i < N - 1 && x > t[i].x) i++;
  const double f = (x - t[i - 1].x) / (t[i].x - t[i - 1].x), a = t[i - 1].y, b = t[i].y;
  return log ? std::exp(std::log(a) + f * (std::log(b) - std::log(a))) : a + f * (b - a);
}
static double knob(double v) { return clampv(v, 0.0, 127.0); }

float rhythmDistortion(float v) {
  static const Pd D[] = {{0,0},{8,0.0715},{16,0.156},{32,0.3455},{48,0.5575},{64,0.7525},{80,0.891},{96,0.968},{112,0.9975},{127,0.99995}};
  if (!(v > 0)) return 0;
  const double a = line(D, knob(v)); return float(a / (1 - a));
}

// ------------------------------------------------------------------ reverb
namespace {
struct Crossover {                                      // 24 dB an octave: run(x) leaves the two halves in lo and hi
  double a1, a2, bl, bh, z[8] = {}, lo = 0, hi = 0;
  Crossover(double hz, double sr) { const double w = 2 * PI * hz / sr, c = std::cos(w), al = std::sin(w) / 1.4142135623730951, a0 = 1 + al; a1 = -2 * c / a0; a2 = (1 - al) / a0; bl = (1 - c) / 2 / a0; bh = (1 + c) / 2 / a0; }
  double stage(int k, double x, double b, double sign) { const double y = b * x + z[k]; z[k] = sign * 2 * b * x - a1 * y + z[k + 1]; z[k + 1] = b * x - a2 * y; return y; }
  void run(double x) { lo = stage(2, stage(0, x, bl, 1), bl, 1); hi = stage(6, stage(4, x, bh, -1), bh, -1); }
};
struct RevType { double scale, predelay, attack, level, more; };
const RevType REV[6] = {{2.066, 0.023, 0.005, 4.5, 5}, {1.134, 0.037, 0.003, 5.8, 0}, {1, 0.011, 0.006, 6.8, 0}, {0.564, 0.051, 0.01, 5.5, 0}, {0.568, 0.025, 0.03, 6.7, 0}, {0.348, 0.133, 0.005, 3.6, 0}};
const Pd REV_DECAY[] = {{0,128.3},{32,115.6},{64,81.1},{80,59.9},{96,42},{105,34.9},{120,16.1},{127,14.9}};
const double REV_SPLITS[3] = {1500, 3000, 6500};
const Pd DAMP_RATE[3][4] = {{{32,32.4},{64,17.6},{96,5.7},{127,3.6}}, {{32,86.2},{64,62.5},{96,42.2},{127,25.9}}, {{32,189},{64,228},{96,203},{127,136}}};
const Pd DAMP_LEVEL[3][4] = {{{32,3},{64,4.8},{96,5.1},{127,3.9}}, {{32,0.3},{64,4.1},{96,5.1},{127,4.8}}, {{32,-13.7},{64,-6.8},{96,-2},{127,0}}};
constexpr double IR_MAX = 10, SHORTEST_WAIT = 0.0109;   // seconds
}
void reverbImpulse(int type, int decay, int damping, float rate, std::vector<float> (&out)[2]) {
  for (auto& o : out) o.clear();
  const RevType& t = REV[clampv(type, 0, 5)]; const double damp = knob(damping), sr = rate, dec = knob(decay);
  if (damp <= 0) return;                                // measured: Damping 0 is silent
  const double more = std::max(0.0, dec - 112) / 15, dull = std::max(0.0, 32 - damp) / 24;
  const double fall = std::pow(t.scale, 1 + 0.42 * more) * line(REV_DECAY, dec, true) + t.scale * 13 * dull;
  double rt[4] = {60 / fall}, db[4] = {t.level + 0.053 * fall + t.more * more - 5.5 * dull};
  for (int b = 0; b < 3; b++) { rt[b + 1] = 60 / (fall + t.scale * line(DAMP_RATE[b], damp, true)); db[b + 1] = db[0] + line(DAMP_LEVEL[b], damp); }
  const int pre = (int)std::lround(t.predelay * sr), body = (int)std::lround(sr * std::min(IR_MAX, rt[0] * 1.15 + 0.05)), fadeOut = std::min(body, (int)std::lround(sr * 0.2));
  const double build = std::exp(-1 / (t.attack * sr)); uint32_t seed = 22222; double step[4]; for (int b = 0; b < 4; b++) step[b] = std::exp(-6.9078 / (rt[b] * sr));
  for (auto& o : out) {
    o.assign(size_t(pre + body), 0.f); Crossover x[3] = {{REV_SPLITS[0], sr}, {REV_SPLITS[1], sr}, {REV_SPLITS[2], sr}}; const bool has[3] = {true, REV_SPLITS[1] < 0.45 * sr, REV_SPLITS[2] < 0.45 * sr};
    double g[4], grown = 0; for (int b = 0; b < 4; b++) g[b] = std::pow(10, db[b] / 20) * std::sqrt(3 / sr);
    for (int i = 0; i < body; i++) {
      seed = seed * 1664525u + 1013904223u; double hi = seed / 2147483648.0 - 1, y = 0;
      for (int b = 0; b < 3; b++) { if (!has[b]) { y += hi * g[b]; hi = 0; break; } x[b].run(hi); y += x[b].lo * g[b]; hi = x[b].hi; }
      y += hi * g[3]; for (int b = 0; b < 4; b++) g[b] *= step[b];
      grown = 1 - (1 - grown) * build; o[size_t(pre + i)] = float(y * std::sqrt(grown) * std::min(1.0, double(body - i) / fadeOut));
    }
  }
}
// Two block sizes: short ones (a) for the first 2 b samples of the tail, long ones (b) for the rest, whose
// sums are spread over the time until they are due.
Blocks::Blocks(float sr) {
  a = 32; while (a * 2 <= SHORTEST_WAIT * sr && a < 2048) a *= 2;
  b = std::min(2048, a * 8); partsA = 2 * b / a - 1; maxB = std::max(1, int(std::ceil((IR_MAX + 0.15) * sr / b)) - 1);
  auto bins = [sr](int n) { return sr <= 50000 ? n + 1 : std::min(n + 1, int(2 * n * 23000.0 / sr) + 2); };   // nothing above 23 kHz at high rates
  binsA = bins(a); binsB = bins(b);
}
static void spectrum(const float* x, int have, int n, int bins, float* re, float* im, float* out, float scale) {   // `have` samples, zeros up to 2 n
  std::fill(re, re + 2 * n, 0.f); std::fill(im, im + 2 * n, 0.f); std::copy(x, x + have, re); fft(re, im, 2 * n, false);
  for (int k = 0; k < bins; k++) { out[k] = re[k] * scale; out[bins + k] = im[k] * scale; }
}
Tail makeTail(int type, int decay, int damping, float sr) {
  Tail t; t.sr = sr; std::vector<float> ir[2]; reverbImpulse(type, decay, damping, sr, ir); if (ir[0].empty()) return t;
  const Blocks k(sr); const int len = (int)ir[0].size(); std::vector<float> re(size_t(2 * k.b)), im(size_t(2 * k.b));
  t.partsB = clampv((len + k.b - 1) / k.b - 2, 0, k.maxB); t.a.assign(size_t(k.partsA) * 4 * k.binsA, 0.f); t.b.assign(size_t(t.partsB) * 4 * k.binsB, 0.f);
  auto part = [&](int from, int n, int bins, float* to) { for (int c = 0; c < 2; c++) if (from < len) spectrum(ir[c].data() + from, std::min(n, len - from), n, bins, re.data(), im.data(), to + 2 * c * bins, 0.5f / n); };
  for (int p = 0; p < k.partsA; p++) part((p + 1) * k.a, k.a, k.binsA, &t.a[size_t(p) * 4 * k.binsA]);
  for (int p = 0; p < t.partsB; p++) part((p + 2) * k.b, k.b, k.binsB, &t.b[size_t(p) * 4 * k.binsB]);
  return t;
}
void ConvReverb::prepare(float sr) {
  if (sr != sr_) {
    sr_ = sr; k_ = Blocks(sr); fadeStep_ = 1 / (0.005f * sr); const size_t a = (size_t)k_.a, b = (size_t)k_.b;
    inA_.assign(2 * a, 0.f); inB_.assign(2 * b, 0.f); histA_.assign(size_t(k_.partsA) * 2 * k_.binsA, 0.f); histB_.assign(size_t(k_.maxB) * 2 * k_.binsB, 0.f); loudA_.assign(k_.partsA, 0); loudB_.assign(k_.maxB, 0);
    for (int c = 0; c < 2; c++) { outA_[c].assign(a, 0.f); outB_[c].assign(b, 0.f); nextB_[c].assign(b, 0.f); } sumA_.assign(size_t(4 * k_.binsA), 0.f); sum_.assign(size_t(4 * k_.binsB), 0.f); re_.assign(2 * b, 0.f); im_.assign(2 * b, 0.f);
  }
  clear(); tail_ = want_ = nullptr; fade_ = 1;
}
void ConvReverb::clear() {                              // the spectra may stay: seenA_ and seenB_ say how many count
  for (auto* v : {&inA_, &inB_, &outA_[0], &outA_[1], &outB_[0], &outB_[1], &nextB_[0], &nextB_[1]}) std::fill(v->begin(), v->end(), 0.f);
  posA_ = posB_ = headA_ = headB_ = seenA_ = seenB_ = partB_ = wantB_ = 0; busyB_ = anyB_ = false;
}
void ConvReverb::set(const Tail* t, bool snap) {
  if (t && (t->sr != sr_ || t->a.empty())) t = nullptr;
  want_ = t; if (snap) { tail_ = t; fade_ = 1; clear(); }
}
// sum += x * h, for both sides
static void addProduct(const float* x, const float* h, float* sum, int bins) {
  const float *xr = x, *xi = x + bins;
  for (int c = 0; c < 2; c++) {
    const float *hr = h + 2 * c * bins, *hi = hr + bins; float *__restrict yr = sum + 2 * c * bins, *__restrict yi = yr + bins;
    for (int k = 0; k < bins; k++) { yr[k] += xr[k] * hr[k] - xi[k] * hi[k]; yi[k] += xr[k] * hi[k] + xi[k] * hr[k]; }
  }
}
// Both sides at once: left as the real part, right as the imaginary one. The second half is the block wanted.
static void back(const float* sum, int bins, int n, float* re, float* im, float* l, float* r) {
  const float *lr = sum, *li = sum + bins, *rr = sum + 2 * bins, *ri = sum + 3 * bins; std::fill(re, re + 2 * n, 0.f); std::fill(im, im + 2 * n, 0.f);
  for (int k = 0; k < bins; k++) { re[k] = lr[k] - ri[k]; im[k] = li[k] + rr[k]; if (k && k < n) { re[2 * n - k] = lr[k] + ri[k]; im[2 * n - k] = rr[k] - li[k]; } }
  fft(re, im, 2 * n, true); std::copy(re + n, re + 2 * n, l); std::copy(im + n, im + 2 * n, r);
}
static bool keepSpectrum(std::vector<float>& in, int n, int bins, float* hist, float* re, float* im) {
  bool loud = false; for (float x : in) if (std::fabs(x) > 1e-9f) { loud = true; break; }
  if (loud) spectrum(in.data(), 2 * n, n, bins, re, im, hist, 1);
  std::copy(in.begin() + n, in.end(), in.begin()); return loud;
}
void ConvReverb::blockA() {
  headA_ = (headA_ + 1) % k_.partsA; loudA_[headA_] = keepSpectrum(inA_, k_.a, k_.binsA, &histA_[size_t(headA_) * 2 * k_.binsA], re_.data(), im_.data()); seenA_ = std::min(seenA_ + 1, k_.partsA);
  bool any = false; float* acc = sumA_.data(); std::fill(sumA_.begin(), sumA_.end(), 0.f);
  if (tail_) for (int p = 0; p < seenA_; p++) { const int h = (headA_ - p + k_.partsA) % k_.partsA; if (loudA_[h]) { addProduct(&histA_[size_t(h) * 2 * k_.binsA], &tail_->a[size_t(p) * 4 * k_.binsA], acc, k_.binsA); any = true; } }
  if (any) back(acc, k_.binsA, k_.a, re_.data(), im_.data(), outA_[0].data(), outA_[1].data()); else for (auto& o : outA_) std::fill(o.begin(), o.end(), 0.f);
}
void ConvReverb::startB() {
  if (busyB_) { workB(wantB_); finishB(); }
  std::swap(outB_[0], nextB_[0]); std::swap(outB_[1], nextB_[1]);
  headB_ = (headB_ + 1) % k_.maxB; loudB_[headB_] = keepSpectrum(inB_, k_.b, k_.binsB, &histB_[size_t(headB_) * 2 * k_.binsB], re_.data(), im_.data()); seenB_ = std::min(seenB_ + 1, k_.maxB);
  partB_ = 0; wantB_ = tail_ ? std::min(seenB_, tail_->partsB) : 0; anyB_ = false; busyB_ = true;
}
void ConvReverb::workB(int upTo) {
  for (; partB_ < upTo; partB_++) {
    const int h = (headB_ - partB_ + k_.maxB) % k_.maxB; if (!loudB_[h]) continue;
    if (!anyB_) { std::fill(sum_.begin(), sum_.end(), 0.f); anyB_ = true; }
    addProduct(&histB_[size_t(h) * 2 * k_.binsB], &tail_->b[size_t(partB_) * 4 * k_.binsB], sum_.data(), k_.binsB);
  }
}
void ConvReverb::finishB() {
  if (anyB_) back(sum_.data(), k_.binsB, k_.b, re_.data(), im_.data(), nextB_[0].data(), nextB_[1].data()); else for (auto& o : nextB_) std::fill(o.begin(), o.end(), 0.f);
  busyB_ = false;
}
void ConvReverb::run(const float* in, float* l, float* r, int n) {
  if (want_ != tail_ && (!tail_ || fade_ <= 0)) { tail_ = want_; fade_ = 1; clear(); }
  if (!tail_) { std::fill(l, l + n, 0.f); std::fill(r, r + n, 0.f); return; }
  for (int i = 0; i < n;) {
    const int m = std::min(n - i, k_.a - posA_);          // b is a whole number of a's
    std::copy(in + i, in + i + m, &inA_[size_t(k_.a + posA_)]); std::copy(in + i, in + i + m, &inB_[size_t(k_.b + posB_)]);
    for (int j = 0; j < m; j++) { l[i + j] = outA_[0][posA_ + j] + outB_[0][posB_ + j]; r[i + j] = outA_[1][posA_ + j] + outB_[1][posB_ + j]; }
    i += m; posA_ += m; posB_ += m;
    if (posA_ == k_.a) { posA_ = 0; blockA(); }
    if (posB_ == k_.b) { posB_ = 0; startB(); }
    else if (busyB_) { const int due = std::min(wantB_, 1 + int((int64_t)wantB_ * posB_ * 5 / (4 * k_.b))); if (partB_ < due) workB(due); else if (partB_ >= wantB_) finishB(); }   // done after four fifths of the block
  }
  if (want_ != tail_) for (int i = 0; i < n; i++) { fade_ = std::max(0.f, fade_ - fadeStep_); l[i] *= fade_; r[i] *= fade_; }
  else fade_ = 1;
}

// ------------------------------------------------------------------ delay
constexpr double DELAY_LONGEST = 0.678;
double rhythmDelaySeconds(int time, int sync, float bpm) {
  static const double B[20] = {0, 1/12., 1/8., 1/6., 1/4., 1/3., 3/8., 1/2., 2/3., 3/4., 1, 4/3., 3/2., 2, 8/3., 3, 4, 16/3., 6, 8};
  sync = clampv(sync, 0, 127); if (!sync) return std::max(4 / 48000.0, knob(time) * 0.005341);
  int i = sync >= 20 ? 1 : sync; while (i > 1 && B[i] * 60 / bpm > DELAY_LONGEST) i--;     // one that doesn't fit plays as the longest that does
  return std::min(DELAY_LONGEST, B[i] * 60 / bpm);
}
void RhythmDelay::prepare(float sr) { sr_ = sr; for (DelayLine* d : {&in_, &loop_[0], &loop_[1]}) d->init(int((DELAY_LONGEST + 0.01) * sr)); for (auto& s : shelf_) s.highShelf(std::min(10900.f, 0.45f * sr), -2.9f, sr); clear(); }
void RhythmDelay::clear() { in_.clear(); for (auto& d : loop_) d.clear(); for (auto& s : shelf_) s.reset(); }
void RhythmDelay::set(const int (&d)[6], float bpm, bool snap) {
  static const double R[13][2] = {{1, 1}, {1, 3/4.}, {3/4., 1}, {1, 2/3.}, {2/3., 1}, {1, 1/2.}, {1/2., 1}, {1, 1/3.}, {1/3., 1}, {1, 1/4.}, {1/4., 1}, {1, 0}, {0, 1}};
  goal_ = rhythmDelaySeconds(d[0], d[1], bpm); const double* t = R[clampv(d[4], 0, 12)]; tap_[0] = t[0]; tap_[1] = t[1];
  fb_.target = (float)knob(d[2]) / 128; cross_.target = 1 - (float)knob(d[3]) / 127;
  step_ = 0.262 * std::exp(-0.0467 * (knob(d[5]) - 64));      // seconds of delay a second
  if (snap) { now_ = goal_; fb_.v = fb_.target; cross_.v = cross_.target; }
}
void RhythmDelay::run(const float* in, float* l, float* r, int n) {
  const float k = tauK(0.015f, sr_, n); const double move = step_ / sr_; fb_.step(k); cross_.step(k); float* const out[2] = {l, r};
  for (int i = 0; i < n; i++) {
    if (now_ != goal_) now_ = now_ < goal_ ? std::min(goal_, now_ + move) : std::max(goal_, now_ - move);
    in_.push(in[i]); float s[2];
    for (int c = 0; c < 2; c++) { s[c] = in_.read(now_ * tap_[c] * sr_) - shelf_[c].run(loop_[c].read(std::max(1.0, now_ * sr_) - 1) * fb_.v) + 1e-20f; loop_[c].push(s[c]); }
    out[0][i] = s[0] + cross_.v * s[1]; out[1][i] = s[1] + cross_.v * s[0];
  }
}

// ------------------------------------------------------------------ Grid FX
namespace {
struct Rate { const char* name; double beats; };
const Rate RATES[12] = {{"1/32T", 1/12.}, {"1/32", 1/8.}, {"1/16T", 1/6.}, {"1/16", 1/4.}, {"1/8T", 1/3.}, {"1/8", 1/2.}, {"1/4T", 2/3.}, {"1/4", 1}, {"1/2T", 4/3.}, {"1/2", 2}, {"1 bar T", 8/3.}, {"1 bar", 4}};
const Rate REVERSE_RATES[4] = {{"1/16", 1/4.}, {"1/8", 1/2.}, {"1/4", 1}, {"1/2", 2}};
const Rate LFO_RATES[14] = {{"1/32", 1/8.}, {"1/16T", 1/6.}, {"1/16", 1/4.}, {"1/8T", 1/3.}, {"1/8", 1/2.}, {"1/4T", 2/3.}, {"1/4", 1}, {"1/2", 2}, {"1 bar", 4}, {"2 bars", 8}, {"4 bars", 16}, {"6 bars", 24}, {"8 bars", 32}, {"16 bars", 64}};
const Rate* rateOf(const uint8_t* fx) { return fx[0] == G_REPEAT || fx[0] == G_GATER ? &RATES[std::min<int>(fx[1], 11)] : fx[0] == G_REVERSE ? &REVERSE_RATES[std::min<int>(fx[1], 3)] : fx[0] == G_FILTER || fx[0] == G_PHASER ? &LFO_RATES[std::min<int>(fx[1], 13)] : nullptr; }
constexpr double HISTORY = 8, EDGE = 0.002, FADE = 0.005, FULL = 0.9, HISS = 2.72;      // FULL: what the engine gives a full-scale sample
const double CLICK[13] = {0.09, 0.63, 1, 0.71, 0.68, 0.48, 0.37, 0.28, 0.2, 0.17, 0.09, 0.1, 0.03};
struct Bq { double b, b1, a1, a2; };
Bq bq(int kind, double hz, double q, double rate) { const double w = 2 * PI * std::min(hz, 0.49 * rate) / rate, al = std::sin(w) / 2 / q, c = std::cos(w), a0 = 1 + al, b = (1 - kind * c) / 2 / a0; return {b, kind * 2 * b, -2 * c / a0, (1 - al) / a0}; }
double run(const Bq& f, double* z, double x) { const double y = f.b * x + z[0]; z[0] = f.b1 * x - f.a1 * y + z[1]; z[1] = f.b * x - f.a2 * y; return y; }
}
GridSet gridSettings(const uint8_t* fx) {
  GridSet s; if (fx[0] >= G_TYPES) return s;
  auto v = [fx](int i) { return knob(fx[i]); }; s.type = fx[0]; if (const Rate* r = rateOf(fx)) s.beats = r->beats;
  if (s.type == G_REPEAT) s.dry = v(2) / 127;
  else if (s.type == G_FILTER) {
    static const int KIND[4] = {0, 1, 1, 2}, STAGES[4] = {2, 1, 2, 1}; static const double DAMP[3] = {0.0078, 0.0031, 0.0089}; const int t = std::min<int>(fx[2], 3); s.kind = KIND[t]; s.stages = STAGES[t];
    s.steps = v(3); s.shape = std::min<int>(fx[4], 2); const double d = v(5) - 64; s.sweep = (d < 0 ? -1 : 1) * 2.01 * std::pow(std::fabs(d) / 32, 1.627) * 13.25;
    const double base = 787.5 * (s.kind == 0 ? 1 : 0.486); s.lo = base * std::exp2(-64 / 13.25); s.hi = base * std::exp2(63 / 13.25); s.damp = 1.41 - DAMP[s.kind] * v(6);
  } else if (s.type == G_DIGITISE) { s.step = v(1) > 0 ? (v(1) + 1) / 1000 : 0; s.hold = (v(2) + 1) / 2 / 48000; }
  else if (s.type == G_PHASER) { s.depth = v(2) * 0.01232; s.feedback = v(3) * 0.0061; s.centre = v(4) / 128; }
  else if (s.type == G_VINYL) {
    static const Pd LP[] = {{0,26300},{16,17500},{32,11900},{48,7930},{64,5285},{80,3520},{96,2380},{112,1720},{127,1506}}, HP[] = {{0,5},{16,20},{32,39},{48,63},{64,82},{80,101},{96,118},{112,134},{127,148}};
    static const Pd Q[] = {{0,0.71},{16,0.95},{32,1.1},{48,1.4},{64,1.8},{80,2.5},{96,3.45},{112,4.5},{127,5.45}}, SIDE[] = {{0,1},{16,0.82},{32,0.63},{48,0.454},{64,0.32},{80,0.218},{96,0.15},{112,0.1},{127,0.09}};
    s.lp = line(LP, v(1), true); s.hp = line(HP, v(1)); s.q = line(Q, v(1)); s.side = line(SIDE, v(1)); s.filter = v(1) > 0; s.wobble = v(2) / 127 * 0.022; s.crackle = 0.59 * std::pow(v(3) / 127, 1.35); s.hiss = 0.00266 * (v(4) / 127);
  }
  return s;
}
std::string gridName(const uint8_t* fx) {
  static const char* const N[7] = {"Beat Repeat", "Reverser", "Gater", "Auto Filter", "Digitise", "Phaser", "Vinyl Sim"}, *const F[4] = {" LP", " BP", " BP 24", " HP"};
  if (fx[0] >= G_TYPES) return "";
  std::string s = N[fx[0]]; if (fx[0] == G_FILTER) s += F[std::min<int>(fx[2], 3)];
  if (const Rate* r = rateOf(fx)) if (fx[0] != G_FILTER || fx[5] != 64) s += std::string(" ") + r->name;
  return s;
}
void GridFx::prepare(float sr) {
  rate_ = sr; size_ = (int)std::ceil(HISTORY * rate_); edge_ = std::max(1, (int)std::lround(EDGE * rate_));
  for (int c = 0; c < 2; c++) { hist_[c].assign((size_t)size_, 0.f); held_[c].assign((size_t)size_, 0.f); line_[c].assign((size_t)std::ceil(0.05 * rate_), 0.f); }
  clear();
}
void GridFx::clear() { pos_ = 0; gate_ = 1; idle_ = false; rep_ = rev_ = Piece(); repSet_ = revSet_ = gater_ = GridSet(); for (Colour& c : c_) c = Colour(); }
int GridFx::length(int type, double beats) const { return std::max(2 * edge_ + 2, std::min(type == G_REVERSE ? size_ / 2 - 2 : size_ - 1, (int)std::lround(beats * 60 / bpm_ * rate_))); }
void GridFx::renew(Piece& p, int type, const GridSet& s) {
  if (s.type < 0) { p.on = false; return; }
  const int len = length(type, s.beats);
  if (p.on && p.key == s.key && std::abs(p.len - len) * 100 <= p.len) { p.dry = s.dry; return; }     // a host's tempo that only wavers keeps its piece
  p = Piece(); p.on = true; p.key = s.key; p.len = len; p.dry = s.dry; idle_ = false;
}
void GridFx::set(const GridSet (&s)[G_TYPES]) {
  repSet_ = s[G_REPEAT]; revSet_ = s[G_REVERSE]; gater_ = s[G_GATER]; renew(rep_, G_REPEAT, repSet_); renew(rev_, G_REVERSE, revSet_);
  for (int i = G_FILTER; i < G_TYPES; i++) {
    Colour& c = c_[i]; if (s[i].type < 0) { c.off = true; continue; }
    if (!c.on) {                                        // starts afresh
      c = Colour(); c.on = true;
      if (i == G_FILTER) std::memset(af_, 0, sizeof af_); else if (i == G_DIGITISE) { dig_[0] = dig_[1] = 0; digPhase_ = 1; }
      else if (i == G_PHASER) { std::memset(ph_, 0, sizeof ph_); phLast_[0] = phLast_[1] = 0; phA_ = -9; }
      else { for (auto& l : line_) std::fill(l.begin(), l.end(), 0.f); w_ = 0; click_ = 99; delay_ = target_ = next_ = amp_ = 0; noise_[0] = noise_[1] = 0; std::memset(vz_, 0, sizeof vz_); }
    }
    c.s = s[i]; c.off = false;
  }
}
void GridFx::setBpm(double b) { if (b == bpm_ || !(b > 0)) return; bpm_ = b; if (rep_.on) renew(rep_, G_REPEAT, repSet_); if (rev_.on) renew(rev_, G_REVERSE, revSet_); }
void GridFx::stop() { idle_ = true; }
void GridFx::start() { if (!idle_) return; idle_ = false; for (Piece* p : {&rep_, &rev_}) { p->k = 0; p->first = true; } }
void GridFx::process(float* l, float* r, int n) {
  float* const y[2] = {l, r}; pieces(l, r, n);
  if (gater_.type >= 0 || gate_ < 1) gater(l, r, n);
  for (int i = G_FILTER; i < G_TYPES; i++) {
    Colour& c = c_[i]; if (!c.on) continue;
    float x[2][128]; std::copy(l, l + n, x[0]); std::copy(r, r + n, x[1]);
    if (i == G_FILTER) autoFilter(c.s, y, n); else if (i == G_DIGITISE) digitise(c.s, y, n); else if (i == G_PHASER) phaser(c.s, y, n); else vinyl(c.s, y, n);
    const double step = (c.off ? -1 : 1) / (FADE * rate_);
    for (int k = 0; k < n; k++) { c.mix = clampv(c.mix + step, 0.0, 1.0); for (int s = 0; s < 2; s++) y[s][k] = float(x[s][k] + c.mix * (y[s][k] - x[s][k])); }
    if (c.off && c.mix <= 0) c.on = false;
  }
  beat_ += n * bpm_ / 60 / rate_;
}
void GridFx::pieces(float* l, float* r, int n) {
  float* const y[2] = {l, r}; const bool rep = rep_.on && !idle_, rev = rev_.on && !idle_;
  for (int i = 0; i < n; i++) {
    if (rep) {
      const int k = rep_.k;
      if (rep_.first) for (int c = 0; c < 2; c++) held_[c][k] = y[c][i];
      else { const double g = fade(k, rep_.len) * (1 - rep_.dry); for (int c = 0; c < 2; c++) y[c][i] = float(held_[c][k] * g + y[c][i] * rep_.dry); }
      if (++rep_.k >= rep_.len) { rep_.k = 0; rep_.first = false; }
    }
    // The Reverser's past is what went into it, so Beat Repeat's output is turned round too.
    const int w = int(pos_ % size_); for (int c = 0; c < 2; c++) hist_[c][w] = y[c][i];
    if (rev) {
      if (rev_.k == 0) rev_.from = pos_;
      const int64_t p = rev_.from - 1 - rev_.k; const double g = fade(rev_.k, rev_.len); for (int c = 0; c < 2; c++) y[c][i] = p < 0 ? 0.f : float(hist_[c][p % size_] * g);
      if (++rev_.k >= rev_.len) rev_.k = 0;
    }
    pos_++;
  }
}
// Open for the first half of each cycle, shut for the second.
void GridFx::gater(float* l, float* r, int n) {
  const double step = bpm_ / 60 / rate_, e = 1.0 / edge_;
  for (int i = 0; i < n; i++) { const double open = gater_.type < 0 || phase(beat_ + i * step, gater_.beats) < 0.5 ? 1 : 0; gate_ += clampv(open - gate_, -e, e); l[i] *= (float)gate_; r[i] *= (float)gate_; }
}
void GridFx::autoFilter(const GridSet& f, float* const* y, int n) {
  const double step = bpm_ / 60 / rate_, k = f.damp;
  for (int s = 0; s < n; s += 16) {
    const double p = phase(beat_ + s * step, f.beats), wave = f.shape == 0 ? 1 - std::fabs(2 - 4 * p) : f.shape == 1 ? 1 - 2 * p : p < 0.5 ? 1 : -1;   // triangle, falling saw, square
    const double hz = std::min(0.49 * rate_, f.lo * std::pow(f.hi / f.lo, clampv(f.steps + f.sweep * wave, 0.0, 127.0) / 127)), g = std::tan(PI * hz / rate_), a = 1 / (1 + g * (g + k));
    for (int c = 0; c < 2; c++) for (int i = s; i < std::min(n, s + 16); i++) {
      double x = y[c][i];
      for (int q = 0; q < 2 * f.stages; q += 2) { double* z = af_[c] + q; const double band = a * (z[0] + g * (x - z[1])), low = z[1] + g * band; z[0] = 2 * band - z[0]; z[1] = 2 * low - z[1]; x = f.kind == 0 ? low : f.kind == 1 ? band : x - k * band - low; }
      y[c][i] = (float)x;
    }
  }
}
// Fewer samples (each held, nothing smoothed) and coarser steps, with none at zero.
void GridFx::digitise(const GridSet& f, float* const* y, int n) {
  const double hold = f.hold * rate_, q = f.step * FULL;
  for (int i = 0; i < n; i++) {
    digPhase_ += 1 / hold; const bool take = hold <= 1 || digPhase_ >= 1; if (take) digPhase_ = std::fmod(digPhase_, 1.0);
    for (int c = 0; c < 2; c++) { if (take) dig_[c] = y[c][i]; const double v = dig_[c]; y[c][i] = float(q > 0 && v != 0 ? (std::floor(v / q) + 0.5) * q : v); }
  }
}
double GridFx::phaserCoef(const GridSet& f, double beat) const {
  const double tri = 1 - std::fabs(1 - 2 * phase(beat, f.beats)), a = std::max(-0.6, 1 - f.centre - f.depth * tri * tri);
  if (rate_ == 48000 || a > 0.9999) return std::min(a, 0.9999);
  const double t = std::tan(std::min(std::atan((1 - a) / (1 + a)) * 48000 / rate_, 0.49 * PI)); return (1 - t) / (1 + t);     // turns at the same frequency
}
void GridFx::phaser(const GridSet& f, float* const* y, int n) {
  const double step = bpm_ / 60 / rate_, dry = 0.497 - 0.212 * f.feedback;
  for (int s = 0; s < n; s += 32) {
    const int m = std::min(32, n - s); const double a0 = phA_ < -1 ? phaserCoef(f, beat_ + s * step) : phA_, a1 = phaserCoef(f, beat_ + (s + m) * step);
    for (int c = 0; c < 2; c++) {
      double* z = ph_[c]; double last = phLast_[c];
      for (int i = 0; i < m; i++) { const double a = a0 + (a1 - a0) * i / m, u = y[c][s + i] + f.feedback * last; double w = u; for (int k = 0; k < 8; k++) { const double o = z[k] - a * w; z[k] = w + a * o; w = o; } last = w; y[c][s + i] = float(dry * u + 0.245 * w); }
      phLast_[c] = last;
    }
    phA_ = a1;
  }
}
// Wobble (a delay that wanders to a new place about twice a second), then the filter, which also narrows the
// sides; crackle and hiss come after it.
void GridFx::vinyl(const GridSet& f, float* const* y, int n) {
  const int N = (int)line_[0].size(); const Bq lp = bq(1, f.lp, f.q, rate_), hp = bq(-1, f.hp, f.q, rate_);
  for (int i = 0; i < n; i++) {
    if (next_-- <= 0) { next_ = (0.35 + 0.36 * random()) * rate_; target_ = random() * f.wobble; }
    delay_ += (std::min(target_, f.wobble) - delay_) / rate_;
    if (click_ >= 13 && random() < 1.54 / rate_) { click_ = 0; amp_ = random() < 0.5 ? -1 : 1; }
    const double click = click_ < 13 ? CLICK[click_++] * amp_ * f.crackle * FULL : 0, both = 0.763 * (2 * random() - 1); double s[2], hiss[2];
    const double d = delay_ * rate_; const int k = (int)d; const double t = d - k;
    for (int c = 0; c < 2; c++) {
      const float* b = line_[c].data(); line_[c][w_] = y[c][i]; auto p = [&](int j) { return (double)b[(w_ - k - j + 2 * N) % N]; }; s[c] = p(0);
      if (d > 0) { const double xm = k ? p(-1) : p(0), x0 = p(0), x1 = p(1), x2 = p(2), c1 = (x1 - xm) / 2, c2 = xm - 2.5 * x0 + 2 * x1 - x2 / 2, c3 = (x2 - xm) / 2 + 1.5 * (x0 - x1); s[c] = ((c3 * t + c2) * t + c1) * t + x0; }
      const double h = both + 0.647 * (2 * random() - 1), g = 0.8 * h + 0.2 * noise_[c], soft = (g + noise_[c]) / 2; noise_[c] = g; hiss[c] = click + soft * f.hiss * FULL * HISS;
    }
    w_ = (w_ + 1) % N;
    if (f.filter) { const double mid = (s[0] + s[1]) / 2, sd = (s[0] - s[1]) / 2 * f.side; s[0] = mid + sd; s[1] = mid - sd; for (int c = 0; c < 2; c++) s[c] = run(hp, vz_[c] + 2, run(lp, vz_[c], s[c])); }
    for (int c = 0; c < 2; c++) y[c][i] = float(s[c] + hiss[c]);
  }
}
}
