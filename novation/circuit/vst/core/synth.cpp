#include "synth.hpp"

namespace cvst {
// ------------------------------------------------------------------ measured curves (engine.js, params.js)
static const Pt RES_LNQ1[] = {{0,-0.301105f},{20,0.04879f},{40,0.41871f},{60,0.951658f},{80,1.589235f},{100,2.70805f},{127,3.555348f}};
static const Pt RES_LNQ2[] = {{0,-0.301105f},{20,0.029559f},{40,0.405465f},{60,0.951658f},{80,1.481605f},{100,1.648659f},{127,1.774952f}};
static const Pt RES_GAIN_DB[] = {{0,0},{20,-0.8f},{40,-1.3f},{60,-2.3f},{80,-3},{100,-4.1f},{127,-5.7f}};
static const Pt F0_HZ[] = {{0,12},{8,21},{16,41},{24,64},{32,100},{40,164},{48,258},{56,416},{64,659},{72,1043},{80,1652},{88,2613},{96,4137},{104,6527},{112,10310},{120,16427},{127,24000}};
static const Pt HP24_TOP[] = {{100,0},{105,2},{110,3},{127,3.5f}};
static const Pt HP12_TOP[] = {{110,0},{120,1.5f},{127,5}};
static const Pt RES_HI_DB[] = {{1700,0},{2600,-3.4f},{4100,-3.2f},{6500,-6.8f},{10300,-7},{16400,-7.2f}};
static const Pt QNORM_DB[] = {{0,3.6f},{32,2.4f},{64,0},{96,-2.4f},{127,-4.3f}};
static const Pt LP24_RES_DB[] = {{0,0},{20,0},{40,-0.5f},{70,-1.4f},{90,-3.5f},{127,-4.5f}};
static const Pt BP12_RES_DB[] = {{0,0},{70,-0.1f},{90,-2.1f},{127,-3}};
static const Pt BP12_LOW_DB[] = {{0,-1},{65,-1},{80,0},{127,0}};
static const Pt CHORUS_MEAN_MS[] = {{0,2},{29,4.5f},{64,9.5f},{127,14.1f}};
static const Pt COMP_DB[] = {{0,10.9f},{64,4.8f},{100,0},{127,-7.2f}};
static const Pt EQ_DB[3][5] = {{{0,-25},{32,-8},{64,0},{96,7},{127,12.6f}},{{0,-41},{32,-12},{64,0},{96,7.4f},{127,12.2f}},{{0,-18},{32,-7},{64,0},{96,6},{127,11}}};
static const Pt EQ_BASS_HZ[] = {{0,80},{64,320},{127,550}};
static const Pt EQ_MID_HZ[] = {{0,453},{16,640},{32,905},{48,1100},{64,1280},{80,1500},{96,1810},{112,2000},{127,2200}};
static const Pt EQ_TREBLE_HZ[] = {{0,1100},{16,1300},{32,2000},{48,2600},{64,3600},{80,4500},{96,5500},{112,6500},{127,8000}};
static const float SYNC_BEATS[36] = {0,1/8.f,1/6.f,3/16.f,1/4.f,1/3.f,3/8.f,1/2.f,2/3.f,3/4.f,1,4/3.f,1.5f,2,8/3.f,3,4,16/3.f,6,8,32/3.f,12,16,64/3.f,24,32,128/3.f,48,64,256/3.f,96,128,512/3.f,192,256,320};
static float attackSeconds(int v) { return 0.208f * std::pow(10.f, (v - 64) / 31.5f); }
static float decaySeconds(int v) { return 0.445f * std::pow(10.f, (v - 64) / 31.5f); }
static float delaySeconds(int v) { return v <= 0 ? 0 : 0.148f * std::pow(10.f, (v - 50) / 42.4f); }
static float depthSteps(float a) { return a + a * a * a / 4300; }
static float pitchSemis(float d) { return d * d * d / 2048 + d * 0.005f; }
static float stepsHz(float v, int ftype) {
  const float c = clampv(v, 0.f, 127.f), adj = ftype == 5 ? interp(HP24_TOP, c) : ftype == 4 ? interp(HP12_TOP, c) : 0;
  return std::min(23900.f, interpLog(F0_HZ, c - adj));
}
static float capOct(float v, int ftype, float ds) { return std::log2(stepsHz(v + ds, ftype) / stepsHz(v, ftype)); }
constexpr float NOISE_GAIN = 0.46f, RING_GAIN = 0.384f, OSC2_PHASE = 0.25f, DRIVE_REF = 0.5f, DIST_REF = 0.175f, HEADROOM = 4;

void initPatch(uint8_t* b) {
  std::memset(b, 0, PATCH_SIZE);
  for (const auto& p : PINFO) b[p.addr] = p.def;
  for (int s = 0; s < MOD_SLOTS; s++) b[MOD_BASE + 4 * s + 2] = 64;
  for (int k = 0; k < 8; k++) for (int r = 0; r < 4; r++) { uint8_t* o = b + MACRO_BASE + 17 * k + 1 + 4 * r; o[2] = 127; o[3] = 64; }
  std::memcpy(b, "Initial Patch   ", 16);
}
void sanitisePatch(uint8_t* b) {
  uint8_t lo[PATCH_SIZE], hi[PATCH_SIZE]; std::memset(lo, 0, sizeof lo); std::memset(hi, 127, sizeof hi);
  for (const auto& p : PINFO) { lo[p.addr] = p.lo; hi[p.addr] = p.hi; }
  for (int a = MOD_BASE; a < MACRO_BASE; a++) { const int f = (a - MOD_BASE) % 4; hi[a] = f == 3 ? 17 : f == 2 ? 127 : 12; }
  for (int a = MACRO_BASE; a < PATCH_SIZE; a++) { const int f = (a - MACRO_BASE) % 17; if (f && (f - 1) % 4 == 0) hi[a] = 70; }
  for (int a = 0; a < PATCH_SIZE; a++) {
    b[a] &= 0x7f;
    if (a < 16) { if (b[a] < 32 || b[a] > 126) b[a] = 32; }
    else b[a] = clampv(b[a], lo[a], hi[a]);
  }
}

// ------------------------------------------------------------------ oscillator shapes
const int WaveSet::H[LEVELS] = {400, 300, 220, 160, 120, 90, 68, 50, 38, 28, 21, 16, 12, 9, 6, 4, 3, 2, 1};
WaveSet::WaveSet() {
  int total = 0;
  for (int l = 0; l < LEVELS; l++) { size[l] = H[l] > 100 ? 4096 : H[l] > 16 ? 2048 : 512; at[l] = total; total += size[l] + 1; have[l] = false; }
  data.assign(total, 0.f);
}
void WaveSet::build(int wave, int index, int interpolate, int vsync) {
  constexpr int N = 4096;
  static thread_local float t[N], s[N];
  const float x = index / 127.f;
  float pos = x * 8;
  if (interpolate <= 63) pos = std::round(pos);
  const int lo = (int)pos; const float f = pos - lo, duty = x;
  auto saw = [](float p) { return 2 * fracf(p + 0.5f) - 1; };
  auto pulse = [](float p, float d) { return fracf(p - 0.5f + d) < d ? 1.f : -1.f; };
  bool measured = false;
  if (wave <= 13) for (int i = 0; i < N; i++) {
    const float p = (float)i / N;
    if (wave == 0) t[i] = std::sin(2 * kPi * p);
    else if (wave == 1) t[i] = 1 - 4 * std::fabs(fracf(p + 0.25f) - 0.5f);
    else if (wave == 2) t[i] = saw(p);
    else if (wave <= 11) { const float pw = (wave - 2) / 10.f; t[i] = (1 - pw) * saw(p) + pw * pulse(p, duty); }
    else t[i] = pulse(p, wave == 12 ? duty : 0.5f);
  } else {
    measured = true;
    std::memset(t, 0, sizeof t); std::memset(s, 0, sizeof s);
    auto put = [&](int row, float g) {
      if (g == 0) return;
      const WtRow& r = WT_ROWS[(wave - 14) * 9 + row];
      // sum of re cos - im sin: the real part of (re + i im) e^(i a)
      for (int h = 0; h < r.n; h++) { t[h + 1] += g * WT_DATA[2 * (r.at + h)] / 1000.f; s[h + 1] += g * WT_DATA[2 * (r.at + h) + 1] / 1000.f; }
    };
    put(std::min(lo, 8), 1 - f);
    if (lo < 8) put(lo + 1, f);
    fft(t, s, N, true);
  }
  if (vsync > 0) {
    const float ratio = 1 + vsync / 16.f;
    std::memcpy(s, t, sizeof t);
    for (int i = 0; i < N; i++) t[i] = s[(int)(fracf((float)i / N * ratio) * N) & (N - 1)];
    if (!measured) { float peak = 0; for (float v : t) peak = std::max(peak, std::fabs(v)); if (peak > 0) for (float& v : t) v /= peak; }
  }
  std::memset(s, 0, sizeof s);
  fft(t, s, N, false);
  for (int h = 1; h <= HMAX; h++) { re[h] = t[h] / N * 2; im[h] = s[h] / N * 2; }
  for (bool& h : have) h = false;
}
const float* WaveSet::level(int l) {
  float* d = data.data() + at[l];
  if (!have[l]) {
    static thread_local float s[4096];
    const int n = size[l];
    std::memset(d, 0, n * sizeof(float)); std::memset(s, 0, n * sizeof(float));
    for (int h = 1; h <= H[l]; h++) { d[h] = re[h]; s[h] = im[h]; }
    fft(d, s, n, true);
    d[n] = d[0];
    have[l] = true;
  }
  return d;
}
int WaveCache::keyOf(int wave, int index, int interpolate, int vsync) {
  const bool usesIndex = wave >= 3 && wave != 13;
  return wave | (usesIndex ? index : 64) << 5 | (usesIndex && interpolate <= 63 ? 0 : 1) << 12 | vsync << 13;
}
void WaveCache::build(WaveSet& s, int key) { s.build(key & 31, key >> 5 & 127, key >> 12 & 1 ? 127 : 0, key >> 13); }
WaveSet* WaveCache::get(int key) {
  WaveSet* old = &sets[0];
  for (auto& s : sets) { if (s.key == key) { s.used = ++clock; return &s; } if (s.used < old->used) old = &s; }
  old->key = key; old->used = ++clock;
  build(*old, key);
  return old;
}
WaveSet* WaveCache::take(int key, int osc) {
  for (auto& s : sets) {
    int is = WaveSet::FREE;
    if (s.key.load(std::memory_order_relaxed) != key || !s.state.compare_exchange_strong(is, WaveSet::HELD, std::memory_order_acquire)) continue;
    if (s.key.load(std::memory_order_relaxed) == key) { s.used = ++clock; return &s; }
    s.state.store(WaveSet::FREE, std::memory_order_release);          // it was just made into another one
  }
  missing[osc].store(key); return nullptr;
}
bool WaveCache::make(int key) {
  WaveSet* old = nullptr;
  for (auto& s : sets) { if (s.key == key) return false; if (s.state == WaveSet::FREE && (!old || s.used < old->used)) old = &s; }
  int is = WaveSet::FREE;
  if (!old || !old->state.compare_exchange_strong(is, WaveSet::BUILDING, std::memory_order_acquire)) return false;
  old->key = -1; build(*old, key); for (int l = 0; l < WaveSet::LEVELS; l++) old->level(l);
  old->used = clock.load(); old->key = key; old->state.store(WaveSet::FREE, std::memory_order_release);
  return true;
}

// ------------------------------------------------------------------ LFO shapes, -1..1
float lfoValue(int wave, double phase, bool once) {
  const bool sh = wave == 4 || wave == 5;
  if (once && phase >= (sh ? 64 : 1)) return 0;
  const float p = float(phase - std::floor(phase));
  switch (wave) {
    case 0: return std::sin(2 * kPi * p);
    case 1: return 1 - 4 * std::fabs(fracf(p + 0.25f) - 0.5f);
    case 2: return 1 - 2 * p;
    case 3: return p < 0.5f ? 1.f : -1.f;
    case 4: case 5: { const float v = LFO_SH[(int64_t)std::floor(phase) & 63]; return wave == 4 ? v : v >= 0 ? 1.f : -1.f; }
    case 6: return std::exp(-p / 0.15f) - 1;
  }
  return LFO_STEP[clampv(wave - 7, 0, 30)][std::min(47, (int)(p * 48))];
}

// ------------------------------------------------------------------ phaser
// Fitted at 48 kHz (js/pw/phaser-worklet.js phaserCoef); at another rate each all-pass turns at the same frequency.
float Phaser::coef(float at, float sr) {
  const float a = 0.6178f - (0.957f + 0.451f * at) * at;
  if (sr == 48000) return a;
  const float t = std::tan(std::min(2 * std::atan((1 - a) / (1 + a)) * 48000 / sr, 0.98f * kPi) / 2);
  return (1 - t) / (1 + t);
}

// ------------------------------------------------------------------ synth
void Synth::prepare(float sr) {
  sr_ = sr;
  noise_.resize((size_t)(sr * 2));
  // White noise through a 2-pole low-pass at 13 kHz, back at white noise's level (measured).
  uint32_t s = 12345; Biquad b;
  { const float w = 2 * kPi * std::min(13000.f, sr * 0.45f) / sr, al = std::sin(w) / (2 * 0.707f), c = std::cos(w); b.set((1 - c) / 2, 1 - c, (1 - c) / 2, 1 + al, -2 * c, 1 - al); }
  double sum = 0;
  for (float& x : noise_) { s = s * 1664525u + 1013904223u; x = b.run((float)s / 2147483648.f - 1.f); sum += x * x; }
  const float k = float(std::sqrt(1 / 3.0) / std::sqrt(sum / noise_.size()));
  for (float& x : noise_) x *= k;
  for (auto& d : ch_) d.init((int)(0.1f * sr) + 8);
  for (auto& p : ph_) p.prepare(sr);
  comp_.init(sr, -6, 6, 12, 0.0003f, 0.15f);
  if (!bytes_[MACRO_BASE + 3]) initPatch(bytes_);
  reset();
}
void Synth::reset() {
  for (auto& v : v_) v.on = false;
  for (auto& d : ch_) d.clear();
  for (auto& p : ph_) p.reset();
  for (auto& e : eq_) for (auto& b : e) b.reset();
  over_.reset(); comp_.env = 1; lastNote_ = -1; snap_ = true; dirty_ = true; lfoPh_[0] = lfoPh_[1] = 0; chPh_ = phPh_ = 0; idle_ = 1 << 30;
}
void Synth::setPatch(const uint8_t* b) { std::memcpy(bytes_, b, PATCH_SIZE); dirty_ = true; }

float Synth::lfoRate(int n) const {
  const int sync = val(n ? p_lfo2_rate_sync : p_lfo1_rate_sync);
  if (sync > 0) return bpm_ / 60 / SYNC_BEATS[std::min(sync, 35)];
  return 3.39f * std::pow(2.f, (val(n ? p_lfo2_rate : p_lfo1_rate) - 64) / 12.f);
}

void Synth::updateShaper(bool drive) {
  const int type = clampv<int>(bytes_[PINFO[drive ? p_filter_drive_type : p_distortion_type].addr], 0, 6);
  const int level = val(drive ? p_filter_drive : p_distortion_level), compV = drive ? 100 : val(p_distortion_compensation);
  bool& on = drive ? driveOn_ : distOn_; int& key = drive ? driveKey_ : distKey_;
  on = level > 0;
  const int k = type | level << 4 | compV << 12;
  if (!on || k == key) return;
  key = k;
  const float ref = drive ? DRIVE_REF : DIST_REF;
  const float g = drive ? 1.f : db2lin(interp(COMP_DB, (float)compV) * std::min(1.f, level / 96.f));
  const ShHead& h = drive ? SH_DRIVE_HEAD[type] : SH_DIST_HEAD[type];
  const ShRow* rows = (drive ? SH_DRIVE : SH_DIST) + h.at;
  constexpr int M = 128;
  float y[M + 1];
  const ShRow *a = nullptr, *b = &rows[0];
  for (int i = 0; i < h.n; i++) if (level >= rows[i].level) { a = &rows[i]; b = i + 1 < h.n ? &rows[i + 1] : a; }
  const int lo = a ? a->level : 0;
  const float f = b == a ? 0 : (float)(level - lo) / (b->level - lo);
  for (int i = 0; i <= M; i++) { const float ya = a ? a->y[i] : (float)i / M * 2 - 1; y[i] = ya + (b->y[i] - ya) * f; }
  const float sTop = (y[M] - y[M - 1]) * M / 2, sBot = (y[1] - y[0]) * M / 2;
  float* c = drive ? drive_ : dist_;
  for (int i = 0; i < 4096; i++) {
    const float x = ((i / 4095.f) * 2 - 1) * HEADROOM / ref;
    if (drive && type == 5) {   // the bit reducer's own law, as TracksDECK's bitReducer (js/pw/engine.js)
      const float w = 0.01024f * level, h = w * (1 - 0.00255f * level);
      c[i] = (std::floor(std::min(std::fabs(x), 1.f) / w) + 0.5f) * (x < 0 ? -h : h) * ref; continue;
    }
    float v;
    if (x > 1) v = y[M] + sTop * 3 * std::tanh((x - 1) / 3);
    else if (x < -1) v = y[0] - sBot * 3 * std::tanh((-1 - x) / 3);
    else { const float p = (x + 1) / 2 * M; const int j = std::min(M - 1, (int)p); v = y[j] + (y[j + 1] - y[j]) * (p - j); }
    c[i] = v * ref * g;
  }
}
static inline float shape(const float* c, float x) {
  const float p = clampv((x / HEADROOM + 1) * 0.5f, 0.f, 1.f) * 4095; const int i = std::min(4094, (int)p);
  return c[i] + (c[i + 1] - c[i]) * (p - i);
}

float Synth::qPlain(int stages, int ftype) const {
  const float r = (float)val(p_filter_resonance);
  const float q = std::exp(stages > 1 ? interp(RES_LNQ2, r) : interp(RES_LNQ1, r));
  const float hi = interp(RES_HI_DB, interpLog(F0_HZ, (float)val(p_filter_frequency))) * (ftype >= 4 ? 0.4f : ftype >= 2 ? 0.3f : 1.f);
  return 0.74f + (q - 0.74f) * db2lin(interp(QNORM_DB, (float)val(p_filter_q_normalise)) + hi);
}

void patchValues(const uint8_t* bytes, const int16_t* macros, int* vals, float* add) {
  std::fill(add, add + P_COUNT + MOD_SLOTS, 0.f);
  for (int k = 0; k < 8; k++) {
    const int pos = macros[k] >= 0 ? macros[k] : bytes[MACRO_BASE + 17 * k];
    for (int r = 0; r < 4; r++) {
      const uint8_t* o = bytes + MACRO_BASE + 17 * k + 1 + 4 * r;
      const int id = o[0] <= 70 ? MACRO_DEST[o[0]] : -1, depth = o[3] - 64;
      if (id < 0 || !depth || o[2] <= o[1]) continue;
      add[id] += clampv((float)(pos - o[1]) / (o[2] - o[1]), 0.f, 1.f) * depth * 2;
    }
  }
  for (int i = 0; i < P_COUNT; i++) vals[i] = clampv((int)std::floor(bytes[PINFO[i].addr] + add[i] + 0.5f), (int)PINFO[i].lo, (int)PINFO[i].hi);
}
int waveKey(const int* v, int n) { return WaveCache::keyOf(v[n ? p_osc2_wave : p_osc1_wave], v[n ? p_osc2_pw : p_osc1_pw], v[n ? p_osc2_interpolate : p_osc1_interpolate], v[n ? p_osc2_vsync : p_osc1_vsync]); }

// Everything that follows from the patch bytes and the macro positions.
void Synth::refresh() {
  dirty_ = false;
  float add[P_COUNT + MOD_SLOTS]; patchValues(bytes_, macro_, vals_, add);
  nMods_ = 0;
  for (int s = 0; s < MOD_SLOTS; s++) {
    const uint8_t* m = bytes_ + MOD_BASE + 4 * s;
    const float d = clampv(m[2] - 64 + add[P_COUNT + s], -64.f, 63.f);
    if (d != 0) mods_[nMods_++] = {m[0], m[1], m[3], d};
  }
  t1_ = val(p_osc1_level) / 127.f * 0.5f; t2_ = val(p_osc2_level) / 127.f * 0.5f;
  tn_ = val(p_noise_level) / 127.f * NOISE_GAIN; tr_ = val(p_ring_level) / 127.f * RING_GAIN;
  tpre_ = db2lin((float)val(p_pre_fx_level) - 64);
  if (cache_.background) {                              // the shapes it had, until the new ones are ready
    for (int n = 0; n < 2; n++) {
      const int key = waveKey(vals_, n); if (ws_[n] && ws_[n]->key == key) continue;
      WaveSet* const mine = ws_[1 - n]; WaveSet* s = mine && mine->key == key ? mine : cache_.take(key, n);
      if (!s) { dirty_ = true; continue; }
      if (ws_[n] != mine) cache_.give(ws_[n]);
      ws_[n] = s;
    }
  } else for (int n = 0; n < 2; n++) ws_[n] = cache_.get(waveKey(vals_, n));
  for (int n = 0; n < 2; n++) {
    density_[n] = val(n ? p_osc2_density : p_osc1_density) / 127.f;
    spread_[n] = val(n ? p_osc2_density_detune : p_osc1_density_detune) / 127.f * 45;
    stack_[n] = density_[n] > 0 && spread_[n] > 0.5f;
  }
  updateShaper(true); updateShaper(false);
  // chorus / phaser, EQ, output level
  const bool chorus = val(p_chorus_type) == 1;
  const int csync = val(p_chorus_rate_sync), cr = val(p_chorus_rate), cd = val(p_chorus_depth), cl = val(p_chorus_level), cdl = val(p_chorus_delay);
  const float synced = csync > 0 ? bpm_ / 60 / SYNC_BEATS[std::min(csync, 35)] : 0;
  const float swing = cd > 0 ? (0.1365f * cd + 1.2f) / 2 : 0;
  sRate_.target = std::min(40.f, csync > 0 ? synced : chorus ? std::max(0.02f, 0.000317f * cr * cr) : 0.0003177f * cr * cr);
  sMean_.target = std::max(interp(CHORUS_MEAN_MS, (float)cdl), swing + 0.3f) / 1000; sSwing_.target = swing / 1000;
  sFb_.target = chorus ? clampv((val(p_chorus_feedback) - 64) / 64.f, -1.f, 1.f) * 0.85f : 0;
  sWet_.target = chorus && cl > 0 ? std::pow(cl / 127.f, 0.82f) : 0;
  sPhWet_.target = chorus ? 0 : cl / 128.f; sPhFb_.target = clampv((val(p_chorus_feedback) - 64) / 64.f, -1.f, 1.f) * 0.9f;
  sPhAt_.target = 0.526f * (1 - cd / 128.f) * (cdl - 64) / 63.5f; sPhSwing_.target = cd / 256.f;
  sEq_[0].target = interp(EQ_BASS_HZ, (float)val(p_eq_bass_freq)); sEq_[1].target = interp(EQ_DB[0], (float)val(p_eq_bass_level));
  sEq_[2].target = interp(EQ_MID_HZ, (float)val(p_eq_mid_freq)); sEq_[3].target = interp(EQ_DB[1], (float)val(p_eq_mid_level));
  sEq_[4].target = interp(EQ_TREBLE_HZ, (float)val(p_eq_treble_freq)); sEq_[5].target = interp(EQ_DB[2], (float)val(p_eq_treble_level));
  sPost_.target = db2lin((float)std::min(val(p_post_fx_level), 76) - 64);
  if (snap_) {
    for (Smooth* s : {&sRate_, &sMean_, &sSwing_, &sFb_, &sWet_, &sPhWet_, &sPhFb_, &sPhAt_, &sPhSwing_, &sPost_}) s->v = s->target;
    for (auto& s : sEq_) s.v = s.target;
    eqLast_[0] = -1; snap_ = false;
  }
}

void Synth::startEnv(Voice& v, int n, float peak) {
  static const int A[3] = {p_env1_attack, p_env2_attack, p_env3_attack}, D[3] = {p_env1_decay, p_env2_decay, p_env3_decay},
    S[3] = {p_env1_sustain, p_env2_sustain, p_env3_sustain}, R[3] = {p_env1_release, p_env2_release, p_env3_release};
  Env& e = v.env[n]; e = Env();
  e.del = n == 2 ? delaySeconds(val(p_env3_delay)) : 0;
  e.a = std::max(0.0015f, attackSeconds(val(A[n])));
  e.dTau = std::max(0.003f, decaySeconds(val(D[n])) / 6.9f);
  const float s = val(S[n]) / 127.f; e.sus = n == 0 ? s * s : s;      // the amp envelope's sustain is squared
  e.rTau = std::max(0.003f, decaySeconds(val(R[n])) / 6.9f);
  e.peak = peak;
}

void Synth::noteOn(int note, int velocity, double duration) {
  if (dirty_) refresh();
  const int mode = val(p_poly_mode), porta = val(p_portamento);
  float glideFrom = -1000;
  const float glideTime = porta > 0 ? 0.185f * std::pow(2.f, (porta - 100) / 11.7f) : 0;
  if (mode < 2) {
    bool overlap = false; for (auto& v : v_) overlap |= v.on && !v.released;
    if (porta > 0 && lastNote_ >= 0 && lastNote_ != note && (mode == 0 || overlap)) glideFrom = (float)lastNote_;
    for (auto& v : v_) if (v.on) release(v, 0.006f);
  } else {
    // Six voices: the oldest one gives way, faded over a few milliseconds.
    int n = 0; Voice* old = nullptr;
    for (auto& v : v_) if (v.on && v.endAt > 1e20) { n++; if (!old || v.order < old->order) old = &v; }
    for (auto& v : v_) if (v.on && v.endAt < 1e20 && v.endAt - v.age > 0.03) { n++; if (!old || v.order < old->order) old = &v; }
    if (n >= 6 && old) release(*old, 0.002f);
  }
  const int pre = val(p_pre_glide) - 64;
  if (glideFrom < -500 && pre && porta > 0) glideFrom = (float)(note + pre);
  lastNote_ = note;

  Voice* v = nullptr;
  for (auto& c : v_) if (!c.on) { v = &c; break; }
  if (!v) { v = &v_[0]; for (auto& c : v_) if (c.order < v->order) v = &c; }
  *v = Voice();
  v->on = true; v->note = note; v->order = ++order_;
  const float vel = clampv(velocity, 1, 127) / 127.f;
  v->vel2 = vel * vel; v->kb = (note - 60) / 64.f; v->velCurve = 0.015f + 0.985f * vel * vel;
  if (glideFrom > -500 && glideTime > 0.002f) { v->glide = std::pow(2.f, (glideFrom - note) / 12) - 1; v->glideTau = glideTime / 2; }
  for (float& p : v->ph[1]) p = 1 - OSC2_PHASE;
  v->ftype = val(p_filter_type); v->routing = val(p_filter_routing);
  if (v->ftype == 1 || v->ftype == 3 || v->ftype == 5) v->stages = 2; else v->stages = 1;
  v->l1.v = t1_; v->l2.v = t2_; v->ln.v = tn_; v->lr.v = tr_; v->pre.v = tpre_;
  rnd_ = rnd_ * 1664525u + 1013904223u; v->noisePos = int((uint64_t)rnd_ * (uint64_t)(sr_) >> 32);
  for (int n = 0; n < 2; n++) {
    const int fl = val(n ? p_lfo2_flags : p_lfo1_flags);
    v->lfoSync[n] = fl & 2; v->lfoOnce[n] = (fl & 1) && (fl & 2);
    v->lfoPh[n] = v->lfoSync[n] ? val(n ? p_lfo2_phase : p_lfo1_phase) / 120.0 : 0;
    v->lfoDly[n] = delaySeconds(val(n ? p_lfo2_delay : p_lfo1_delay));
  }
  // Envelopes 1 and 2 keep their velocity setting as mod sources; the amp works on half scale.
  startEnv(*v, 0, envVel(p_env1_velocity, v->velCurve));
  startEnv(*v, 1, envVel(p_env2_velocity, v->velCurve));
  startEnv(*v, 2, 1);
  if (duration >= 0) v->offAt = std::max(0.01, duration / sr_);
  idle_ = 0;
}
void Synth::release(Voice& v, float forceTau) {
  if (!v.on) return;
  for (Env& e : v.env) {
    const float now = e.at(v.age);
    e.rel = true; e.tr = v.age; e.relV = now; if (forceTau > 0) e.rTau = forceTau;
  }
  v.released = true; v.offAt = -1;
  v.endAt = v.age + std::min(30.f, v.env[0].rTau * 7) ;
}
void Synth::noteOff(int note) { for (auto& v : v_) if (v.on && !v.released && v.note == note && v.offAt < 0) release(v); }
void Synth::allNotesOff() { for (auto& v : v_) if (v.on) release(v, 0.01f); }

void Synth::renderVoice(Voice& v, float* out, int n) {
  const float dt = n / sr_, kSm = tauK(0.015f, sr_, n);
  if (v.offAt >= 0 && v.age + dt > v.offAt) release(v);
  v.age += dt;
  // --- modulation sources at the end of this run
  float src[13]; for (float& s : src) s = 1;
  src[4] = v.vel2; src[5] = v.kb;
  for (int i = 0; i < 2; i++) {
    double ph = lfoPh_[i];
    if (v.lfoSync[i]) { v.lfoPh[i] += lfoRate(i) * dt; ph = v.lfoPh[i]; }
    const float x = lfoValue(val(i ? p_lfo2_wave : p_lfo1_wave), ph, v.lfoOnce[i]);
    float fade = 1;
    if (v.lfoDly[i] > 0.01f) {
      const int fm = val(i ? p_lfo2_flags : p_lfo1_flags) >> 4 & 3;
      const float a = clampv(float(v.age) / v.lfoDly[i], 0.f, 1.f);
      fade = fm == 0 ? a : fm == 1 ? 1 - a : fm == 2 ? (a >= 1 ? 1.f : 0.f) : (a >= 1 ? 0.f : 1.f);
    }
    src[6 + 2 * i] = (x + 1) * 0.5f * fade; src[7 + 2 * i] = x * 0.5f * fade;
  }
  for (int i = 0; i < 3; i++) src[10 + i] = v.env[i].at(v.age);
  // --- destinations
  const float steps = val(p_filter_frequency) + (v.note - 60) * val(p_filter_tracking) / 127.f;
  if (v.fresh) { v.fsteps.v = steps; }
  v.fsteps.target = steps; v.fsteps.step(kSm);
  float semis[2] = {0, 0}, lv[4] = {0, 0, 0, 0}, oct = 0, resAdd = 0;
  v.l1.target = t1_; v.l2.target = t2_; v.ln.target = tn_; v.lr.target = tr_; v.pre.target = tpre_;
  Smooth* L[4] = {&v.l1, &v.l2, &v.ln, &v.lr};
  for (Smooth* s : L) s->step(kSm);
  v.pre.step(kSm);
  const float envAmt = val(p_env2_to_filter) - 64.f;
  if (envAmt != 0) oct += capOct(steps, v.ftype, depthSteps(envAmt) * envVel(p_env2_velocity, v.velCurve)) * (v.env[1].peak > 0 ? src[11] / v.env[1].peak : 0);
  for (int i = 0; i < nMods_; i++) {
    const ModSlot& m = mods_[i];
    const float a = m.s1 <= 12 ? src[m.s1] : 1, b = m.s2 <= 12 ? src[m.s2] : 1;
    const bool still = !(m.s1 >= 6 && m.s1 <= 12) && !(m.s2 >= 6 && m.s2 <= 12);
    const float x = a * b;
    switch (m.dest) {
      case 0: semis[0] += pitchSemis(m.depth) * x; semis[1] += pitchSemis(m.depth) * x; break;
      case 1: semis[0] += pitchSemis(m.depth) * x; break;
      case 2: semis[1] += pitchSemis(m.depth) * x; break;
      case 7: case 8: case 9: case 10: {
        const int d = m.dest - 7; float s = m.depth / 64 * (d == 2 ? 0.4f : 0.5f) * x;
        if (still) s = std::max(s, -L[d]->target);         // a constant stops at silence
        lv[d] += s; break;
      }
      case 12: oct += capOct(steps, v.ftype, depthSteps(m.depth)) * x; break;
      case 13: resAdd += m.depth / 64 * 12 * x; break;
      default: break;
    }
  }
  const float gl = v.glide != 0 ? v.glide * std::exp(-float(v.age) / v.glideTau) : 0;
  float inc[2][3];
  for (int o = 0; o < 2; o++) {
    const float s = v.note - 69 + val(o ? p_osc2_semitones : p_osc1_semitones) - 64 + (val(o ? p_osc2_cents : p_osc1_cents) - 64) / 100.f
      + semis[o] + bend_ * (val(o ? p_osc2_bend : p_osc1_bend) - 64);
    const float f = 440 * std::exp2(s / 12) * (1 + gl) / sr_;
    inc[o][0] = std::min(0.49f, f);
    const float r = std::exp2(spread_[o] / 1200);
    inc[o][1] = std::min(0.49f, f * r); inc[o][2] = std::min(0.49f, f / r);
  }
  float qlin = 1;
  {
    const float q = qPlain(v.stages, v.ftype);
    const bool bp = v.ftype == 2 || v.ftype == 3;
    v.q.target = q; if (v.fresh) v.q.v = q; v.q.step(kSm);
    qlin = bp ? std::max(0.05f, v.q.v + resAdd) : v.q.v * db2lin(resAdd);
    const float r = (float)val(p_filter_resonance);
    const float extra = v.ftype == 1 || v.ftype == 5 ? interp(LP24_RES_DB, r) : v.ftype == 3 ? interp(BP12_RES_DB, r) + interp(BP12_LOW_DB, (float)val(p_filter_frequency)) : 0;
    float g = db2lin(interp(RES_GAIN_DB, r) + extra); if (bp) g *= std::pow(q, (float)v.stages);
    v.fg.target = g; if (v.fresh) v.fg.v = g; v.fg.step(kSm);
  }
  const float hz = clampv(stepsHz(v.fsteps.v, v.ftype), 20.f, 23900.f) * std::exp2(clampv(oct, -12.f, 12.f));
  const float g1 = svfG(hz, sr_), k1 = 1 / qlin, amp1 = 0.5f * src[10];
  for (int i = 0; i < 4; i++) lv[i] += L[i]->v;
  if (v.fresh) { v.fresh = false; std::memcpy(v.inc, inc, sizeof inc); std::memcpy(v.lv, lv, sizeof lv); v.g = g1; v.k = k1; v.amp = 0; }
  // --- samples, with everything ramped across the run
  const float in = 1.f / n;
  float o1[CHUNK], o2[CHUNK];
  const bool needRing = lv[3] != 0 || v.lv[3] != 0;
  for (int o = 0; o < 2; o++) {
    float* d = o ? o2 : o1;
    if (!ws_[o] || (!needRing && lv[o] == 0 && v.lv[o] == 0)) {           // silent: keep its phase moving
      for (int c = 0; c < 3; c++) v.ph[o][c] = fracf(v.ph[o][c] + inc[o][c] * n);
      std::memset(d, 0, n * sizeof(float)); continue;
    }
    const int copies = stack_[o] ? 3 : 1;
    const float g = stack_[o] ? 1 / std::sqrt(1 + 2 * density_[o] * density_[o]) : 1 - 0.32f * density_[o];
    std::memset(d, 0, n * sizeof(float));
    for (int c = 0; c < copies; c++) {
      const float top = std::max(inc[o][c], v.inc[o][c]);
      int l = 0; while (l < WaveSet::LEVELS - 1 && WaveSet::H[l] * top > 0.47f) l++;
      const float* t = ws_[o]->level(l); const int size = ws_[o]->size[l];
      float p = v.ph[o][c], di = v.inc[o][c]; const float dd = (inc[o][c] - di) * in, cg = c ? g * density_[o] : g;
      for (int i = 0; i < n; i++) {
        const float x = p * size; const int j = (int)x;
        d[i] += cg * (t[j] + (t[j + 1] - t[j]) * (x - j));
        di += dd; p += di; if (p >= 1) p -= 1;
      }
      v.ph[o][c] = p;
    }
    for (int c = copies; c < 3; c++) v.ph[o][c] = v.ph[o][0];
  }
  float a1 = v.lv[0], a2 = v.lv[1], an = v.lv[2], ar = v.lv[3], g = v.g, k = v.k, amp = v.amp;
  const float d1 = (lv[0] - a1) * in, d2 = (lv[1] - a2) * in, dn = (lv[2] - an) * in, dr = (lv[3] - ar) * in, dg = (g1 - g) * in, dk = (k1 - k) * in, da = (amp1 - amp) * in;
  const int type = v.ftype >> 1; const float pre = v.pre.v, fg = v.fg.v;
  const int nz = (int)noise_.size();
  for (int i = 0; i < n; i++) {
    a1 += d1; a2 += d2; an += dn; ar += dr; g += dg; k += dk; amp += da;
    const float x1 = o1[i] * a1, x2 = o2[i] * a2;
    float mix = noise_[v.noisePos] * an + o1[i] * o2[i] * ar, by = 0;
    if (++v.noisePos >= nz) v.noisePos = 0;
    if (v.routing >= 1) by += x1; else mix += x1;
    if (v.routing >= 2) by += x2; else mix += x2;
    mix *= pre;
    if (driveOn_) mix = shape(drive_, mix);
    mix = v.f[0].run(mix, g, k, type);
    if (v.stages > 1) mix = v.f[1].run(mix, g, k, type);
    out[i] += (mix * fg + by) * amp;
  }
  std::memcpy(v.inc, inc, sizeof inc); std::memcpy(v.lv, lv, sizeof lv); v.g = g1; v.k = k1; v.amp = amp1;
  if (v.age >= v.endAt) v.on = false;
}

static float triangle(double p) { const float x = float(p - std::floor(p)); return x < 0.25f ? 4 * x : x < 0.75f ? 2 - 4 * x : 4 * x - 4; }

void Synth::render(float* l, float* r, int total) {
  if (dirty_) refresh();
  const float tr2 = 0.8f;
  for (int at = 0; at < total;) {
    const int n = std::min(CHUNK, total - at);
    for (int i = 0; i < 2; i++) { lfoPh_[i] += lfoRate(i) * n / sr_; if (lfoPh_[i] >= 64) lfoPh_[i] -= 64; }
    float bus[CHUNK] = {};
    bool any = false;
    for (auto& v : v_) if (v.on) { renderVoice(v, bus, n); any = true; }
    if (any) idle_ = 0; else if (idle_ < 1 << 29) idle_ += n;
    if (!active()) { std::memset(l + at, 0, n * sizeof(float)); std::memset(r + at, 0, n * sizeof(float)); at += n; continue; }
    const float k = tauK(0.015f, sr_, n);
    for (Smooth* s : {&sRate_, &sMean_, &sSwing_, &sFb_, &sWet_, &sPhWet_, &sPhFb_, &sPhAt_, &sPhSwing_, &sPost_}) s->step(k);
    bool eqMove = false;
    for (int i = 0; i < 6; i++) { sEq_[i].step(k); eqMove |= std::fabs(sEq_[i].v - eqLast_[i]) > 1e-3f; }
    if (eqMove) {
      for (int i = 0; i < 6; i++) eqLast_[i] = sEq_[i].v;
      eq_[0][0].lowShelf(sEq_[0].v, sEq_[1].v, sr_); eq_[1][0].peaking(sEq_[2].v, sEq_[3].v, 1.4f, sr_); eq_[2][0].highShelf(sEq_[4].v, sEq_[5].v, sr_);
      for (auto& e : eq_) e[1].copy(e[0]);
    }
    const bool phaser = sPhWet_.v > 1e-4f;
    // The two sides swept against each other, the coefficients in a straight line across the chunk.
    float pa[2] = {}, da[2] = {};
    const float sw0 = triangle(phPh_) * sPhSwing_.v;
    phPh_ += sRate_.v * n / sr_; if (phPh_ > 1) phPh_ -= 1;
    if (phaser) {
      const float sw1 = triangle(phPh_) * sPhSwing_.v;
      for (int c = 0; c < 2; c++) { const float sg = c ? -1.f : 1.f; pa[c] = Phaser::coef(sPhAt_.v + sg * sw0, sr_); da[c] = (Phaser::coef(sPhAt_.v + sg * sw1, sr_) - pa[c]) / n; }
    }
    const float dch = sRate_.v / sr_, post = sPost_.v * tr2;
    for (int i = 0; i < n; i++) {
      float x = bus[i] * 0.7f;
      if (distOn_) x = over_.run(x, [this](float s) { return shape(dist_, s); });
      float L = x, R = x;
      chPh_ += dch; if (chPh_ > 1) chPh_ -= 1;
      if (sWet_.v > 1e-4f) {
        const float tri = triangle(chPh_) * sSwing_.v;
        const float w0 = ch_[0].read(std::max(1.f, (sMean_.v + tri) * sr_) - 1), w1 = ch_[1].read(std::max(1.f, (sMean_.v - tri) * sr_) - 1);
        ch_[0].push(x + w0 * sFb_.v); ch_[1].push(x + w1 * sFb_.v);
        L += w0 * sWet_.v; R += w1 * sWet_.v;
      } else { ch_[0].push(x); ch_[1].push(x); }
      if (phaser) { L += ph_[0].run(x, pa[0], sPhFb_.v) * sPhWet_.v; R += ph_[1].run(x, pa[1], sPhFb_.v) * sPhWet_.v; pa[0] += da[0]; pa[1] += da[1]; }
      for (auto& e : eq_) { L = e[0].run(L); R = e[1].run(R); }
      L *= post; R *= post;
      if (!dry) comp_.run(L, R);
      l[at + i] = L; r[at + i] = R;
    }
    at += n;
  }
}
}
