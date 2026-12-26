// CircuitVST: one Circuit Tracks synth, in C++.
//
// A rewrite of TracksDECK's browser synth (js/pw/engine.js), whose voice design was adapted from
// circuit-tracks-tools by Namir Sayed-Ahmad Baraza (MIT licence, see
// js/vendor/LICENSE-circuit-tracks-tools.txt). The curves are CircuitGM's hardware measurements;
// where a number has a story, the story is in engine.js beside the same constant.
#pragma once
#include "dsp.hpp"
#include "data.gen.hpp"
#include <atomic>

namespace cvst {
constexpr int PATCH_SIZE = 340, MOD_BASE = 124, MOD_SLOTS = 20, MACRO_BASE = 204;

void initPatch(uint8_t* b);
void sanitisePatch(uint8_t* b);

// One oscillator shape, band-limited: tables for falling numbers of harmonics, made when a note
// first needs them.
struct WaveSet {
  static constexpr int LEVELS = 19, HMAX = 400;
  static const int H[LEVELS];
  std::atomic<int> key{-1}; std::atomic<uint64_t> used{0};
  enum { FREE, HELD, BUILDING }; std::atomic<int> state{FREE};   // background making only: HELD by the audio thread
  float re[HMAX + 1], im[HMAX + 1];
  std::vector<float> data;                       // all levels, allocated once
  int size[LEVELS], at[LEVELS]; bool have[LEVELS];
  WaveSet();
  void build(int wave, int index, int interp, int vsync);
  const float* level(int l);
};
struct WaveCache {
  static constexpr int N = 24;
  std::vector<WaveSet> sets; std::atomic<uint64_t> clock{0};
  WaveCache() : sets(N) {}
  static int keyOf(int wave, int index, int interp, int vsync);
  WaveSet* get(int key);                         // makes it now if it has to
  // Where the audio thread may not do that much work at once (Schwung): it takes what is ready, and
  // another thread makes the rest. take() gives null, and notes what is missing, until then.
  bool background = false; std::atomic<int> missing[2] = {{-1}, {-1}};
  WaveSet* take(int key, int osc); void give(WaveSet* s) { if (s) s->state.store(WaveSet::FREE, std::memory_order_release); }
  bool make(int key);                            // the other thread: one set, all its levels
  bool work() { bool any = false; for (auto& m : missing) { const int k = m.exchange(-1); if (k >= 0) any |= make(k); } return any; }
private:
  static void build(WaveSet& s, int key);
};
// A patch's values with its macro knobs applied (positions 0-127, or -1 for the patch's own).
void patchValues(const uint8_t* bytes, const int16_t* macros, int* vals, float* add);
int waveKey(const int* vals, int osc);

float lfoValue(int wave, double phase, bool once);

// One side of the phaser, as js/pw/phaser-worklet.js: six equal one-pole all-passes and one sample
// (of 48 kHz) of delay, fed back.
struct Phaser {
  static constexpr int STAGES = 6, LINE = 32;    // LINE: enough for 1 MHz
  float z[STAGES] = {}, line[LINE] = {}; int pos = 0, whole = 1; float part = 0;
  static float coef(float at, float sr);         // at: sweep position, about -0.53..0.53
  void prepare(float sr) { const float d = clampv(sr / 48000, 1.f, LINE - 2.f); whole = (int)d; part = d - whole; reset(); }
  void reset() { std::memset(z, 0, sizeof z); std::memset(line, 0, sizeof line); pos = 0; }
  float run(float x, float a, float fb) {        // the wet signal alone
    float y = line[(pos - whole) & (LINE - 1)];
    y += (line[(pos - whole - 1) & (LINE - 1)] - y) * part;
    float u = x + fb * y;
    for (float& s : z) { const float v = s - a * u; s = u + a * v; u = v; }
    line[pos] = std::fabs(u) < 1e-20f ? 0 : u; pos = (pos + 1) & (LINE - 1);
    return y;
  }
};

class Synth {
public:
  void prepare(float sampleRate);
  void setPatch(const uint8_t* bytes);           // 340 bytes; notes carry on
  const uint8_t* patch() const { return bytes_; }
  // The eight macro knobs' positions 0-127, or -1 for the patch's own.
  void setMacro(int k, int v) { if (macro_[k] != v) { macro_[k] = (int16_t)v; dirty_ = true; } }
  int macroPos(int k) const { return macro_[k] >= 0 ? macro_[k] : bytes_[MACRO_BASE + 17 * k]; }
  void setBpm(float b) { if (b != bpm_) { bpm_ = b; dirty_ = true; } }
  void setBend(float x) { bend_ = x; }           // -1..1
  // duration in samples, or < 0: held until noteOff
  void noteOn(int note, int velocity, double duration = -1);
  void noteOff(int note);
  void allNotesOff();
  void reset();
  int voicesOn() const { int n = 0; for (auto& v : v_) n += v.on; return n; }
  bool active() const { return idle_ < int(sr_ * 2); }
  void render(float* l, float* r, int n);        // adds nothing: writes n samples
  WaveCache& waves() { return cache_; }
  void wavesInBackground() { cache_.background = true; }   // before the first note
  bool dry = false;                              // tests: leave out the output compressor
private:
  struct Env { double t = 0, tr = 0; float del = 0, a = 0, peak = 1, sus = 0, dTau = 1, rTau = 1, relV = 0; bool rel = false; float cur = 0;
    float held(double s) const { if (s <= del) return 0; if (s < del + a) return peak * float((s - del) / a); return peak * (sus + (1 - sus) * std::exp(-float(s - del - a) / dTau)); }
    float at(double s) const { return rel ? relV * std::exp(-float(s - tr) / rTau) : held(s); } };
  struct Voice {
    bool on = false, released = false; int note = 0; uint64_t order = 0; float vel2 = 0, kb = 0, velCurve = 0;
    double age = 0, offAt = -1, endAt = 1e30;    // seconds
    float glide = 0, glideTau = 0;               // Hz ratio still to go
    float ph[2][3] = {};
    double lfoPh[2] = {}; float lfoDly[2] = {}; bool lfoSync[2] = {}, lfoOnce[2] = {};
    Env env[3]; float ampPeak = 0;
    int noisePos = 0, ftype = 0, stages = 1, routing = 0;
    Svf f[2];
    Smooth l1, l2, ln, lr, pre, fsteps, q, fg;
    float inc[2][3] = {}, lv[4] = {}, g = 0, k = 1, amp = 0; bool fresh = true;
  };
  struct ModSlot { int s1, s2, dest; float depth; };
  int val(int id) const { return vals_[id]; }
  void refresh();
  void updateShaper(bool drive);
  float envVel(int id, float velCurve) const { const int v = val(id); return v >= 64 ? 1 - ((v - 64) / 63.f) * (1 - velCurve) : std::max(0.0075f, 1 - ((64 - v) / 64.f) * velCurve); }
  void startEnv(Voice& v, int n, float peak);
  void release(Voice& v, float forceTau = 0);
  void renderVoice(Voice& v, float* out, int n);
  float lfoRate(int n) const;
  float qPlain(int stages, int ftype) const;

  float sr_ = 48000, bpm_ = 120, bend_ = 0;
  uint8_t bytes_[PATCH_SIZE] = {}; int16_t macro_[8] = {-1, -1, -1, -1, -1, -1, -1, -1};
  int vals_[P_COUNT + MOD_SLOTS] = {}; bool dirty_ = true; ModSlot mods_[MOD_SLOTS]; int nMods_ = 0;
  Voice v_[12]; uint64_t order_ = 0; int lastNote_ = -1; int idle_ = 1 << 30; uint32_t rnd_ = 1;
  WaveCache cache_; WaveSet* ws_[2] = {}; float density_[2] = {}, spread_[2] = {}; bool stack_[2] = {};
  float t1_ = 0, t2_ = 0, tn_ = 0, tr_ = 0, tpre_ = 1;
  double lfoPh_[2] = {};
  std::vector<float> noise_;
  float drive_[4096], dist_[4096]; int driveKey_ = -1, distKey_ = -1; bool driveOn_ = false, distOn_ = false;
  // effects
  Over2 over_; DelayLine ch_[2]; double chPh_ = 0, phPh_ = 0; Phaser ph_[2]; Biquad eq_[3][2];
  Smooth sMean_, sSwing_, sFb_, sWet_, sRate_, sPhWet_, sPhFb_, sPhAt_, sPhSwing_, sPost_, sEq_[6]; float eqLast_[6] = {}; bool snap_ = true;
  Comp comp_;
};
}
