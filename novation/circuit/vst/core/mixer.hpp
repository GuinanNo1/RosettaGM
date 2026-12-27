// TraxVST: the Circuit's project mixer (js/pw/mixer.js with the measured laws of
// js/pw/mixlaws.js): eight strips with level, balance, sends, side-chain duck and (Tracks drums)
// EQ and distortion, then the reverb, the delay and the master filter.
#pragma once
#include "dsp.hpp"
#include "pack.hpp"
#include "rhythmfx.hpp"

namespace cvst {
float drumRate(float v);
float drumDecaySeconds(float v);                     // to -30 dB; 0 = no fade
float drumDrive(float v);

// The reverb: a feedback delay network with TracksDECK's decay times, brightness, width and level
// (the browser uses a convolver). Its settings are worked out away from the audio thread.
struct ReverbSet { float lo[8], hi[8]; float gain = 0, spread = 0.7f; bool valid = false; };
ReverbSet makeReverb(int type, int decay, int damping, float sr);
class Reverb {
public:
  void prepare(float sr); void clear();
  void set(const ReverbSet& s) { s_ = s; }
  void run(float inL, float inR, float& l, float& r);
private:
  friend ReverbSet makeReverb(int, int, int, float);
  ReverbSet s_; DelayLine d_[8], ap_[4]; int len_[8] = {}, apLen_[4] = {}; float lp_[8] = {}; float k_ = 0;
};

struct Strip {
  bool drum = false; int cur[K_COUNT] = {};            // current values of the mixer's keys (see pack.hpp)
  Smooth level, left, right, reverb, delay, mute; float trim = 1;
  Biquad low[2], high[2]; float lowDb = 0, highDb = 0; Smooth sLow, sHigh; Over2 over[2]; float drive = 0;
  int duckStage = 0; float duck = 1, duckStep = 0; int duckLeft = 0; float peak = 0;
};
struct Duck { bool on = false; int source = 0; float floor = 0, attack = 0, hold = 0, tau = 1; };

class Mixer {
public:
  void prepare(float sr);
  void load(const Project& p, const ReverbSet& rv, const Tail& tail, bool snap);   // rv for Tracks, tail for Rhythm (see ConvReverb::set)
  void clear();
  void setKey(int track, int key, int value, bool snap = false);
  // at once: a scene's own mutes, which its first notes must not slip past
  void setMute(int t, bool on, bool at_once = false) { s_[t].mute.target = on ? 0.f : 1.f; if (on && at_once) s_[t].mute.v = 0; }
  void setTrim(int t, float g) { if (s_[t].trim != g) { s_[t].trim = g; setKey(t, K_LEVEL, s_[t].cur[K_LEVEL]); } }
  void setBpm(float b) { if (b != bpm_) { bpm_ = b; setDelay(false); } }
  void setFx(bool reverb, bool delay) { fxUser_[0] = reverb; fxUser_[1] = delay; }
  void setFilter(int cutoff, int resonance);
  GridFx& grid() { return grid_; }
  void trigger(int track);                             // a hit on this track: duck whoever listens to it
  void releaseDucks();
  float takePeak(int t) { const float p = s_[t].peak; s_[t].peak = 0; return p; }
  // in[t][0/1]: each track's sound, n <= CHUNK; l, r are written
  void run(const float (*in)[2][CHUNK], const bool* live, float* l, float* r, int n);
private:
  void setDelay(bool snap);
  float sr_ = 48000, bpm_ = 120; bool rhythm_ = false, fxOff_ = false, fxUser_[2] = {true, true};
  Strip s_[8]; Duck duck_[8]; Reverb rv_; Smooth fx_[2];
  Smooth path_[2]; ConvReverb conv_; RhythmDelay rdelay_; GridFx grid_;      // path_: the Tracks' effects and the Rhythm's; the ones not in use fade away
  int dl_[6] = {64, 20, 64, 127, 4, 5}; DelayLine line_[2]; Smooth dTime_[2], dGain_[2], dFb_; float dTau_ = 0.01f;
  int fType_ = -1, fCut_ = 64, fRes_ = 64; Smooth fHz_, fQ_, fWet_; Svf fl_[2][2]; int fMode_ = 0;
};
}
