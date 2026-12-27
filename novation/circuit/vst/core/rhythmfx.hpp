// TraxVST: the Circuit Rhythm's own effects as measured on the hardware on 27 Dec 2026: distortion, reverb,
// delay and Grid FX. The same laws as RhythmDECK's js/rd/fxlaws.js and js/rd/gridfx-worklet.js (what is
// measured and what is assumed: docs/circuit-rhythm-calibration.md, "Effects"). Change both together.
#pragma once
#include "dsp.hpp"
#include "pack.hpp"

namespace cvst {
// ---- Distortion, the first thing after the sample: k, or 0 when it is off.
float rhythmDistortion(float v);
inline float distort(float k, float x) { return (1 + k) * x / (1 + k * std::fabs(x) / 0.568f); }

// ---- Reverb: the browser convolves with a noise tail made to the measured decay of each band, and so does
// this. The tail is cut into blocks and worked on as spectra, so nothing is late: the first block is as
// long as the shortest wait before the hardware's reverb starts.
void reverbImpulse(int type, int decay, int damping, float sr, std::vector<float> (&out)[2]);   // empty: no reverb at all
struct Blocks { int a = 0, b = 0, binsA = 0, binsB = 0, partsA = 0, maxB = 0; explicit Blocks(float sr = 48000); };
struct Tail { float sr = 0; int partsB = 0; std::vector<float> a, b; };                       // spectra: [part][left re, im, right re, im][bins]
Tail makeTail(int type, int decay, int damping, float sr);                                    // slow: not on the audio thread
class ConvReverb {
public:
  void prepare(float sr); void clear();
  // The tail to use from now on, kept by the caller for 10 ms after it was replaced. The old one fades out.
  void set(const Tail* t, bool snap);
  void run(const float* in, float* l, float* r, int n);
private:
  void blockA(); void startB(); void workB(int upTo); void finishB();
  float sr_ = 0; Blocks k_; const Tail *tail_ = nullptr, *want_ = nullptr; float fade_ = 1, fadeStep_ = 0.004f;
  std::vector<float> inA_, inB_, histA_, histB_, outA_[2], outB_[2], nextB_[2], sumA_, sum_, re_, im_; std::vector<uint8_t> loudA_, loudB_;
  int posA_ = 0, posB_ = 0, headA_ = 0, headB_ = 0, seenA_ = 0, seenB_ = 0, partB_ = 0, wantB_ = 0; bool busyB_ = false, anyB_ = false;
};

// ---- Delay: a line a side, whose echoes come round upside down and a little duller each time.
double rhythmDelaySeconds(int time, int sync, float bpm);
class RhythmDelay {
public:
  void prepare(float sr); void clear();
  void set(const int (&d)[6], float bpm, bool snap);
  void run(const float* in, float* l, float* r, int n);
private:
  float sr_ = 48000; double now_ = 0.1, goal_ = 0.1, step_ = 0, tap_[2] = {1, 1}; Smooth fb_, cross_; DelayLine in_, loop_[2]; Biquad shelf_[2];
};

// ---- Grid FX, on the whole mix before the Master Filter.
enum GridType { G_REPEAT, G_REVERSE, G_GATER, G_FILTER, G_DIGITISE, G_PHASER, G_VINYL, G_TYPES };
struct GridSet {                                        // what one pad's bytes play
  int type = -1, key = 0; double beats = 1, dry = 0;    // type -1: nothing
  int kind = 0, stages = 1, shape = 0; double steps = 0, sweep = 0, lo = 0, hi = 0, damp = 1;       // Auto Filter; kind 0 LP, 1 BP, 2 HP
  double step = 0, hold = 0;                            // Digitise
  double depth = 0, feedback = 0, centre = 0;           // Phaser
  double lp = 0, hp = 0, q = 1, side = 1, wobble = 0, crackle = 0, hiss = 0; bool filter = false;   // Vinyl Sim
};
GridSet gridSettings(const uint8_t* fx);
std::string gridName(const uint8_t* fx);                // "Gater 1/8"; "" for an empty pad
class GridFx {
public:
  void prepare(float sr); void clear();                 // clear: everything off and the past forgotten
  void set(const GridSet (&s)[G_TYPES]);                // one of each type, or type -1
  void setBpm(double bpm);
  void start(); void stop();                            // the sequencer: a repeating piece ends with it
  void setBeat(double b) { beat_ = b; }                 // where the Gater's and the sweeps' clock stands
  void process(float* l, float* r, int n);              // in place, n <= 128
  uint32_t seed = 1;
private:
  struct Piece { bool on = false; int key = 0, len = 0, k = 0; bool first = true; double dry = 0; int64_t from = 0; };
  struct Colour { bool on = false, off = false; double mix = 0; GridSet s; };
  double random() { seed = seed * 1664525u + 1013904223u; return seed / 4294967296.0; }
  int length(int type, double beats) const; void renew(Piece& p, int type, const GridSet& s);
  double fade(int i, int len) const { return std::min(1.0, std::min((i + 1.0) / edge_, double(len - i) / edge_)); }
  static double phase(double beat, double beats) { const double p = std::fmod(beat / beats, 1.0); return p < 0 ? p + 1 : p; }
  void pieces(float* l, float* r, int n); void gater(float* l, float* r, int n);
  void autoFilter(const GridSet& s, float* const* y, int n); void digitise(const GridSet& s, float* const* y, int n);
  void phaser(const GridSet& s, float* const* y, int n); void vinyl(const GridSet& s, float* const* y, int n); double phaserCoef(const GridSet& s, double beat) const;
  double rate_ = 48000, bpm_ = 120, beat_ = 0, gate_ = 1; int size_ = 0, edge_ = 1; std::vector<float> hist_[2], held_[2]; int64_t pos_ = 0; bool idle_ = false;
  Piece rep_, rev_; GridSet repSet_, revSet_, gater_; Colour c_[G_TYPES];
  double af_[2][4], dig_[2], digPhase_ = 1, ph_[2][8], phLast_[2], phA_ = -9;
  std::vector<float> line_[2]; int w_ = 0, click_ = 99; double delay_ = 0, target_ = 0, next_ = 0, amp_ = 0, noise_[2], vz_[2][4];
};
}
