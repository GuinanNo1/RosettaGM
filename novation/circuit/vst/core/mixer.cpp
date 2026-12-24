#include "mixer.hpp"
#include <memory>

namespace cvst {
constexpr float REVERB_WET = 0.3f, DELAY_MAX = 0.68f, DELAY_ECHO_GAIN = 0.70794578f;
float drumRate(float v) { return 0.25f + 0.75f * clampv(v, 0.f, 127.f) / 64; }
float drumDecaySeconds(float v) {
  static const Pt D[] = {{0,0.062f},{8,0.083f},{16,0.106f},{24,0.148f},{32,0.188f},{40,0.257f},{48,0.337f},{56,0.444f},{64,0.61f},{72,0.778f},{80,1.078f},{88,1.381f},{96,1.8f},{126,4.9f}};
  return v >= 127 ? 0 : interpLog(D, v);
}
float drumDrive(float v) { return v <= 0 ? 0 : 1 + 24 * std::pow(clampv(v, 0.f, 127.f) / 127, 5.f); }
// The Rhythm's Distortion, measured on the hardware (js/rd/fxlaws.js): out = gain * tanh(drive * in). drive 0 = off.
void rhythmDistortion(float v, float& drive, float& gain) {
  constexpr float REF = 0.5f;
  static const float DIST[10][3] = {{0, 0.18f, 1}, {8, 0.363f, 1.045f}, {16, 0.552f, 1.112f}, {32, 0.936f, 1.319f}, {48, 1.426f, 1.664f},   // value, drive, gain for quiet sounds
    {64, 2.162f, 2.371f}, {80, 3.452f, 3.748f}, {96, 6.261f, 6.912f}, {112, 14.04f, 15.74f}, {127, 42.18f, 47.63f}};
  if (!(v > 0)) { drive = 0; gain = 1; return; }
  v = std::min(v, 127.f);
  int i = 1; while (v > DIST[i][0]) i++;
  const float *a = DIST[i - 1], *b = DIST[i], f = (v - a[0]) / (b[0] - a[0]);
  const float d = a[1] * std::pow(b[1] / a[1], f), quiet = a[2] * std::pow(b[2] / a[2], f);
  drive = d / REF; gain = REF * quiet / d;
}

// ------------------------------------------------------------------ reverb
static const float LINE_MS[8] = {13.7f, 17.9f, 21.1f, 25.3f, 29.9f, 34.7f, 39.1f, 43.3f}, AP_MS[4] = {1.7f, 3.1f, 4.9f, 7.3f};
void Reverb::prepare(float sr) {
  for (int i = 0; i < 8; i++) { len_[i] = int(LINE_MS[i] * sr / 1000) | 1; d_[i].init(len_[i] + 2); }
  for (int i = 0; i < 4; i++) { apLen_[i] = int(AP_MS[i] * sr / 1000) | 1; ap_[i].init(apLen_[i] + 2); }
  k_ = 1 - std::exp(-2 * kPi * 3000 / sr); clear();
}
void Reverb::clear() { for (auto& d : d_) d.clear(); for (auto& d : ap_) d.clear(); for (float& x : lp_) x = 0; }
void Reverb::run(float inL, float inR, float& l, float& r) {
  float x[2] = {inL, inR};
  for (int i = 0; i < 4; i++) { float& v = x[i & 1]; const float d = ap_[i].read((float)apLen_[i] - 1), w = v + 0.6f * d; ap_[i].push(w); v = d - 0.6f * w; }
  float y[8], sum = 0;
  for (int i = 0; i < 8; i++) { const float d = d_[i].read((float)len_[i] - 1); lp_[i] += (d - lp_[i]) * k_; y[i] = s_.hi[i] * (d - lp_[i]) + s_.lo[i] * lp_[i]; sum += y[i]; }
  sum *= 0.25f;                                        // Householder: y - 2/N sum
  for (int i = 0; i < 8; i++) d_[i].push(y[i] - sum + x[i & 1] * ((i >> 1) & 1 ? -1.f : 1.f));
  const float a = y[0] - y[2] + y[4] - y[6] + x[0], b = y[1] - y[3] + y[5] - y[7] + x[1];
  const float m = (a + b) * 0.70710678f, sd = (a - b) * 0.70710678f;
  // The two sides `spread` apart: 0 the same, 1 independent.
  const float ks = std::sqrt(1 - s_.spread * 0.5f), kd = std::sqrt(s_.spread * 0.5f);
  l = (m * ks + sd * kd) * s_.gain; r = (m * ks - sd * kd) * s_.gain;
}
ReverbSet makeReverb(int type, int decay, int damping, float sr) {
  static const float RT[6] = {0.25f, 0.69f, 0.91f, 1.41f, 1.29f, 1.96f};
  static const Pt DEC[] = {{0,0.12f},{32,0.25f},{64,1},{96,1.67f},{127,3.67f}}, DAMP[] = {{0,1},{64,0.45f},{127,0.15f}}, DARK[] = {{0,1},{64,1},{127,0.75f}}, SPR[] = {{0,0.35f},{2,0.7f},{5,1}};
  const int ty = clampv(type, 0, 5);
  const float rt = RT[ty] * interpLog(DEC, (float)decay), hf = std::max(0.05f, interp(DAMP, (float)damping) * interp(DARK, (float)decay));
  ReverbSet s; s.spread = interp(SPR, (float)ty); s.gain = 1; s.valid = true;
  for (int i = 0; i < 8; i++) { const float d = LINE_MS[i] / 1000; s.lo[i] = std::pow(10.f, -3 * d / rt); s.hi[i] = std::pow(10.f, -3 * d / (rt * hf)); }
  // Match the energy of TracksDECK's impulse (its browser scales every impulse to the same power,
  // so the energy follows the length), by running ours once at a low rate of detail.
  auto rv = std::unique_ptr<Reverb>(new Reverb); rv->prepare(sr); rv->set(s);
  double e = 0; const int n = int(sr * clampv(rt * 0.6f, 0.1f, 2.f));
  for (int i = 0; i < n; i++) { float l, r; rv->run(i == 0, i == 0, l, r); e += (double)l * l + (double)r * r; }
  const float len = clampv(rt * 1.3f, 0.1f, 7.f), want = len * 44100 * 44100 / sr * 0.00125f * 0.00125f;
  s.gain = float(std::sqrt(want / std::max(1e-9, e / 2))) * REVERB_WET;
  return s;
}

// ------------------------------------------------------------------ mixer
void Mixer::prepare(float sr) {
  sr_ = sr; rv_.prepare(sr);
  for (auto& l : line_) l.init(int((DELAY_MAX * 2 + 0.05f) * sr));
  for (Strip& s : s_) { s.level.snap(1); s.left.snap(1); s.right.snap(1); s.mute.snap(1); }
  clear();
}
void Mixer::clear() {
  rv_.clear(); for (auto& l : line_) l.clear(); for (auto& a : fl_) for (auto& f : a) f.reset();
  for (Strip& s : s_) { for (auto& b : s.low) b.reset(); for (auto& b : s.high) b.reset(); for (auto& o : s.over) o.reset(); s.duck = 1; s.duckStage = 0; }
}
static float hold(float v) { static const Pt T[] = {{0,0.015f},{50,0.025f},{110,0.35f},{127,0.6f}}; return interpLog(T, v); }
static float duckTau(float v) { static const Pt T[] = {{0,0.004f},{20,0.008f},{70,0.044f},{120,0.2f},{127,0.24f}}; return interpLog(T, v); }
void Mixer::load(const Project& p, const ReverbSet& rv, bool snap) {
  rhythm_ = p.rhythm; fxOff_ = p.fxOff; rv_.set(rv);
  for (int t = 0; t < 8; t++) {
    Strip& s = s_[t]; const TrackMix& m = p.mix[t]; s.drum = p.kind[t] == T_DRUM;
    setKey(t, K_LEVEL, m.level, snap); setKey(t, K_PAN, m.pan, snap); setKey(t, K_REVERB, m.reverb, snap); setKey(t, K_DELAY, m.delay, snap);
    if (s.drum) { setKey(t, 3, m.knob[3], snap); setKey(t, 2, m.knob[2], snap); } else { s.drive = 0; s.sLow.snap(0); s.sHigh.snap(0); }
    Duck& d = duck_[t]; d.on = m.sc.on && m.sc.depth > 0; d.source = m.sc.source;
    d.floor = 1 - 0.991f * (clampv(m.sc.depth, 0, 127) / 127.f); d.attack = 0.003f + clampv(m.sc.attack, 0, 127) / 127.f * 0.03f; d.hold = hold((float)m.sc.hold); d.tau = duckTau((float)m.sc.decay);
  }
  std::copy(p.delay, p.delay + 6, dl_); setDelay(snap);
  setFilter(fCut_, fRes_);
}
void Mixer::setKey(int t, int key, int v, bool snap) {
  Strip& s = s_[t]; s.cur[key] = v; const float x = clampv(v, 0, 127) / 127.f;
  auto put = [&](Smooth& m, float g) { m.target = g; if (snap) m.v = g; };
  switch (key) {
    case K_LEVEL: put(s.level, x * s.trim); break;
    case K_PAN: put(s.left, v > 64 ? (127 - v) / 63.f : 1.f); put(s.right, v < 64 ? v / 64.f : 1.f); break;
    case K_REVERB: put(s.reverb, rhythm_ ? x : std::pow(x, 1.1f)); break;
    case K_DELAY: put(s.delay, rhythm_ ? x : std::pow(x, 1.1f)); break;
    case 2: if (s.drum) s.drive = drumDrive((float)v); break;
    case 3: if (s.drum) { const float q = (clampv(v, 0, 127) - 64) / 64.f; put(s.sLow, q < 0 ? -q * 9 : -q * 3); put(s.sHigh, q < 0 ? q * 15 : q * 9); } break;
    default: break;
  }
}
void Mixer::setDelay(bool snap) {
  static const float BEATS[20] = {0, 1/12.f, 1/8.f, 1/6.f, 1/4.f, 1/3.f, 3/8.f, 1/2.f, 2/3.f, 3/4.f, 1, 4/3.f, 3/2.f, 2, 8/3.f, 3, 4, 16/3.f, 6, 8};
  static const Pt FB[] = {{0,0},{64,0.5f},{100,0.79f},{127,0.995f}};
  const int sync = clampv(dl_[1], 0, 127);
  const float secs = std::min(DELAY_MAX, sync == 0 ? clampv(dl_[0], 0, 127) * 0.0053f : BEATS[sync >= 20 ? 1 : sync] * 60 / clampv(bpm_, 30.f, 300.f));
  const int v = clampv(dl_[4], 0, 127);
  const float right = v == 11 || v == 12 ? 1 : 1 + std::min(v, 10) / 12.f, gl = v == 12 ? 0.251189f : 1, gr = v == 11 ? 0.141254f : 1;
  const float w = secs > 0 ? clampv(dl_[3], 0, 127) / 127.f * DELAY_ECHO_GAIN : 0;
  dTau_ = 0.005f + clampv(dl_[5], 0, 127) / 127.f * 0.3f;
  dTime_[0].target = std::max(0.001f, secs); dTime_[1].target = std::max(0.001f, secs * right);
  dGain_[0].target = w * gl; dGain_[1].target = w * gr; dFb_.target = interp(FB, (float)dl_[2]);
  if (snap) for (Smooth* s : {&dTime_[0], &dTime_[1], &dGain_[0], &dGain_[1], &dFb_}) s->v = s->target;
}
void Mixer::setFilter(int c, int res) {
  static const Pt LP[] = {{0,20},{16,200},{32,1000},{48,4300},{60,20000}}, HP[] = {{68,20},{80,150},{96,1000},{112,5000},{127,16000}};
  static const Pt Q[] = {{0,0.55f},{64,0.75f},{100,1.9f},{127,3}}, RQ[] = {{0,0.6f},{30,0.8f},{127,3}};
  fCut_ = c; fRes_ = res; const float v = (float)c; int type = -1; float hz = 20000, q;
  if (rhythm_) {
    q = interp(RQ, (float)res);
    if (c < 64) { type = 0; hz = clampv(749 * std::exp2((v - 32) / 6.8f), 20.f, 20000.f); } else if (c > 64) { type = 2; hz = clampv(944 * std::exp2((v - 96) / 7.1f), 20.f, 20000.f); }
  } else {
    q = interp(Q, (float)res);
    if (c < 60) { type = 0; hz = interpLog(LP, v); } else if (c > 68) { type = 2; hz = interpLog(HP, v); q = 1 + (q - 1) * 0.6f; }
  }
  if (type != fMode_ && type >= 0) { fMode_ = type; fHz_.snap(std::log(hz)); fQ_.snap(q); for (auto& a : fl_) for (auto& f : a) f.reset(); }
  if (type >= 0) { fHz_.target = std::log(hz); fQ_.target = q; }
  fWet_.target = type >= 0 ? 1.f : 0.f;
}
void Mixer::trigger(int track) {
  for (int t = 0; t < 8; t++) { const Duck& d = duck_[t]; if (!d.on || d.source != track) continue; Strip& s = s_[t]; s.duckStage = 1; s.duckLeft = std::max(1, int(d.attack * sr_)); s.duckStep = (d.floor - s.duck) / s.duckLeft; }
}
void Mixer::releaseDucks() { for (Strip& s : s_) if (s.duckStage) s.duckStage = 3; }

void Mixer::run(const float (*in)[2][CHUNK], const bool* live, float* l, float* r, int n) {
  const float k = tauK(0.008f, sr_, n), kt = tauK(dTau_, sr_, n);
  float bus[2][CHUNK] = {}, rv[2][CHUNK] = {}, dl[CHUNK] = {};
  const float g1 = 1.f / n;
  for (int t = 0; t < 8; t++) {
    Strip& s = s_[t];
    const float a0[5] = {s.level.v * s.mute.v, s.left.v, s.right.v, s.reverb.v, s.delay.v};
    for (Smooth* m : {&s.level, &s.left, &s.right, &s.reverb, &s.delay, &s.mute, &s.sLow, &s.sHigh}) m->step(k);
    if (!live[t] && !s.duckStage) continue;
    const float a1[5] = {s.level.v * s.mute.v, s.left.v, s.right.v, s.reverb.v, s.delay.v};
    float x[2][CHUNK]; std::memcpy(x, in[t], sizeof x);
    if (s.drum && (s.sLow.v != 0 || s.sHigh.v != 0 || s.lowDb != 0 || s.highDb != 0)) {
      if (s.lowDb != s.sLow.v || s.highDb != s.sHigh.v) { s.lowDb = s.sLow.v; s.highDb = s.sHigh.v; for (auto& b : s.low) b.lowShelf(300, s.lowDb, sr_); for (auto& b : s.high) b.highShelf(2000, s.highDb, sr_); }
      for (int i = 0; i < n; i++) { const float y = s.high[0].run(s.low[0].run(x[0][i])); x[0][i] = x[1][i] = y; }
    }
    if (s.drum && s.drive > 0) for (int i = 0; i < n; i++) { const float d = s.drive; x[0][i] = x[1][i] = s.over[0].run(x[0][i], [d](float v) { return std::tanh(d * clampv(v, -1.f, 1.f)); }); }
    const Duck& d = duck_[t]; float pk = s.peak;
    for (int i = 0; i < n; i++) {
      if (s.duckStage) {
        if (s.duckStage == 1) { s.duck += s.duckStep; if (--s.duckLeft <= 0) { s.duckStage = 2; s.duckLeft = std::max(1, int(d.hold * sr_)); } }
        else if (s.duckStage == 2) { if (--s.duckLeft <= 0) s.duckStage = 3; }
        else { s.duck += (1 - s.duck) * (1.f / (std::max(0.004f, d.tau) * sr_)); if (s.duck > 0.9999f) { s.duck = 1; s.duckStage = 0; } }
      }
      const float f = (i + 1) * g1, g = (a0[0] + (a1[0] - a0[0]) * f) * s.duck;
      const float L = x[0][i] * g, R = x[1][i] * g;
      pk = std::max(pk, std::max(std::fabs(L), std::fabs(R)));
      bus[0][i] += L * (a0[1] + (a1[1] - a0[1]) * f); bus[1][i] += R * (a0[2] + (a1[2] - a0[2]) * f);
      const float se = a0[3] + (a1[3] - a0[3]) * f; rv[0][i] += L * se; rv[1][i] += R * se;
      dl[i] += (L + R) * 0.5f * (a0[4] + (a1[4] - a0[4]) * f);
    }
    s.peak = pk;
  }
  float fx0[2]; for (int c = 0; c < 2; c++) { fx_[c].target = fxOff_ || !fxUser_[c] ? 0.f : 1.f; fx0[c] = fx_[c].v; fx_[c].step(k); }   // reverb, delay
  const float t0[2] = {dTime_[0].v, dTime_[1].v};
  for (int c = 0; c < 2; c++) { dTime_[c].step(kt); dGain_[c].step(k); }
  dFb_.step(k); fHz_.step(k); fQ_.step(k); const float w0 = fWet_.v; fWet_.step(k);
  const bool filt = fWet_.v > 1e-5f; const float g = filt ? svfG(std::exp(fHz_.v), sr_) : 0, kq = std::exp(-fQ_.v * 0.11512925f);   // the browser's Q here is a peak in dB
  for (int i = 0; i < n; i++) {
    const float f = (i + 1) * g1, wet = fx0[0] + (fx_[0].v - fx0[0]) * f, echo = fx0[1] + (fx_[1].v - fx0[1]) * f;
    float a, b; rv_.run(rv[0][i], rv[1][i], a, b);
    float out[2] = {bus[0][i] + a * wet, bus[1][i] + b * wet};
    for (int c = 0; c < 2; c++) {
      const float e = line_[c].read(std::max(1.f, (t0[c] + (dTime_[c].v - t0[c]) * f) * sr_) - 1);
      line_[c].push(dl[i] + e * dFb_.v + 1e-20f); out[c] += e * dGain_[c].v * echo;
      if (filt) { const float w = w0 + (fWet_.v - w0) * f, y = fl_[c][1].run(fl_[c][0].run(out[c], g, kq, fMode_), g, kq, fMode_); out[c] += (y - out[c]) * w; }
    }
    l[i] = out[0]; r[i] = out[1];
  }
}
}
