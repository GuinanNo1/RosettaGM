// TraxVST: a whole Circuit in one object. It holds a pack's project, plays its scenes in time
// with the host (or on its own), plays notes that come in, and mixes the eight tracks.
// The audio thread calls process(); everything slow (reading a pack, laying out its scenes)
// happens in makeSong() on another thread and is handed over with offer().
#pragma once
#include <atomic>
#include <memory>
#include "mixer.hpp"
#include "pack.hpp"
#include "params.hpp"
#include "synth.hpp"

namespace cvst {
// A project ready to play.
struct Song {
  std::shared_ptr<const Pack> pack; int slot = 0; bool empty = true;
  Project p; Timeline song, scene[16]; std::vector<int> order; ReverbSet reverb; Tail tail;   // the reverb: Tracks, Rhythm
  int mainSound[8] = {};                               // the sample slot a track plays most
};
std::shared_ptr<const Song> makeSong(std::shared_ptr<const Pack> pack, int slot, float sampleRate);

struct Transport { bool valid = false, playing = false; double ppq = 0, bpm = 120, barBeats = 4; };
struct MidiEvent { uint32_t frame; uint8_t d[3]; };

class Engine {
public:
  Engine();
  void prepare(float sampleRate);
  // Another thread: hand over a song, kept alive by the caller until retired() returns it (or this
  // does: a song that was replaced before it ever played).
  const Song* offer(const Song* s) { return pending_.exchange(s); }
  const Song* retired() { return garbage_.exchange(nullptr); }
  const Song* playingSong() const { return cur_.load(); }
  void setParam(int i, float v) { par_[i].store(v, std::memory_order_relaxed); }
  float param(int i) const { return par_[i].load(std::memory_order_relaxed); }
  void process(float* l, float* r, uint32_t n, const Transport& tp, const MidiEvent* midi, uint32_t midiCount);
  void panic() { panic_.store(true); }
  Synth& synth(int i) { return synth_[i]; }
  // What a window shows. Levels are peaks since the last look.
  std::atomic<float> peak[8], master{0}; std::atomic<uint32_t> hits[8]; std::atomic<int> sceneNow{-1}, lit[8]; std::atomic<float> sceneAt{0}, bpmNow{120}; std::atomic<bool> running{false}; std::atomic<uint8_t> mutedNow{0};
  bool everyHit = false;                               // tests: steps with a chance always play
private:
  struct Voice {
    const Sample* s = nullptr; int note = 60, held = -1; double pos = 0, end = 0, loopFrom = 0, loopLen = 0; bool loop = false, rev = false, drum = false;
    int16_t raw[8] = {}; int eff[8] = {}; double inc = 1; float peak = 0, env = 1, atk = 0, atkStep = 0, fadeK = 1, relK = 1; long gate = -1; bool rel = false;
    Svf hp, lp; float hpG = 0, lpG = 0, lpK = 1, drive = 0; bool hpOn = false, lpOn = false; Over2 over;
  };
  static constexpr int VOICES = 4;                     // one that plays, the others dying away
  void swapSong(const Song* s);
  void restore();                                      // the project's saved settings
  void apply(int t, int k); void applyMutes(bool atOnce = false); void readParams();
  int knobOffset(int t, int k) const { return (int)std::lround(par_[PR_KNOB + t * 8 + k].load(std::memory_order_relaxed)); }
  void setSynthPatch(int t); void setGrid();
  bool hostNotes() const { return param(PR_KEYS) > 1.5f; }   // the notes come from the host's patterns
  static constexpr double LATE = 45;   // ticks: less than one micro-step (60)
  void locate(double pos, double late = 1); void advanceTo(double pos); void fire(const Event& e, const Timeline& tl);
  void hit(int t, int note, int vel, int sample, const int16_t* locks, double seconds, int held);
  void updateVoice(Voice& v, int t, bool fresh);
  void stopVoice(Voice& v, float tau);
  bool renderVoice(Voice& v, float* out, int n);
  void midi(const MidiEvent& m); void midiAt(const MidiEvent* me, uint32_t mc, uint32_t& mi, uint32_t frame); void pick(int t, int slot, bool down); void keyOn(int t, int note, int vel); void keyOff(int t, int note);
  void startMoves(int scene); int moves(int n, double per); const int16_t* locksNow(int t) const;
  void render(float* l, float* r, int n);
  const Timeline& timeline(int scene) const { const Song* s = cur_.load(); return scene ? s->scene[scene - 1] : s->song; }

  float sr_ = 48000; std::atomic<const Song*> pending_{nullptr}, garbage_{nullptr}, cur_{nullptr}; const Song* old_ = nullptr; int oldLeft_ = 0;
  std::atomic<float> par_[PR_COUNT]; std::atomic<bool> panic_{false};
  Synth synth_[2]; int synthSound_[2] = {-1, -1}; bool synthLive_[2] = {}; Voice v_[8][VOICES]; Mixer mix_; Comp comp_; Smooth vol_;
  int base_[8][8] = {}; int lastOff_[8][8] = {}; uint8_t sceneMask_ = 0, muted_ = 0;
  // the sequencer; positions are in ticks (1440 a quarter note)
  bool run_ = false; double pos_ = 0, origin_ = 0; int scene_ = 0, nextScene_ = 0; int lap_ = 0; size_t cursor_ = 0; double bpm_ = 120, bar_ = 5760; int startAt_ = -1;
  int chanceStep_[8] = {}; bool chanceOk_[8] = {}; uint32_t rnd_ = 12345;
  // the host's patterns: the scene whose recorded knob moves play, and the sample slots held on channels 9 to 16 (Rhythm)
  int moveScene_ = 0, moveWas_ = 0, moveLap_ = 0; size_t moveCursor_ = 0; double moveOrigin_ = 0; bool wasHosted_ = false; int pick_[8] = {-1, -1, -1, -1, -1, -1, -1, -1}; uint8_t pickDown_[8][128] = {};
  int gridAt_[16] = {}, gridCount_ = 0; bool gridNew_ = true;   // when each Grid FX pad was turned on: the last one of a type counts
  bool sustain_ = false; uint8_t keyDown_[8][128] = {};   // 1 held, 2 kept by the pedal
  float buf_[8][2][CHUNK];
};
}
