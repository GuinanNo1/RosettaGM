// TraxVST: reading Circuit Tracks and Circuit Rhythm packs, their projects, and laying a
// project's scenes out in time. The same file layouts and rules as js/vendor/ncs.js, js/rhythm.js,
// js/song.js and js/scales.js (formats: docs/circuit-tracks-file-formats.md, circuit-rhythm-format.md).
#pragma once
#include <array>
#include <cstdint>
#include <memory>
#include <string>
#include <vector>

namespace cvst {
using Bytes = std::vector<uint8_t>;

struct Sample { std::string name; std::vector<int16_t> d; float rate = 48000; };
struct PatchSlot { std::string name; bool present = false; std::array<uint8_t, 340> b{}; };
struct ProjectSlot { std::string name; bool present = false, notes = false; Bytes b; };

struct Pack {
  bool rhythm = false; std::string name, path;
  std::vector<Sample> samples; std::vector<PatchSlot> patches; std::vector<ProjectSlot> projects;   // 64 / 128, 128, 64
  int firstProject() const { for (size_t i = 0; i < projects.size(); i++) if (projects[i].notes) return (int)i; return 0; }
  // A pack with only project `p`, the samples it plays (and `extra` ones) and every patch: what
  // a host's own project keeps, so a song still opens when the pack file has moved.
  Bytes compact(int p, const std::vector<int>& extra) const;
};
// Throws std::runtime_error with a message fit to show.
std::shared_ptr<Pack> readPack(const uint8_t* data, size_t size, const std::string& path);
std::shared_ptr<Pack> readPackFile(const std::string& path);
bool packExtension(const std::string& path);

enum { K_REVERB = 8, K_DELAY = 9, K_LEVEL = 10, K_PAN = 11, K_COUNT = 12 };   // keys 0-7: the track's knobs
enum TrackKind { T_SYNTH, T_MIDI, T_DRUM, T_SAMPLE };
struct Sidechain { bool on = false; int source = 0, attack = 0, hold = 50, decay = 70, depth = 0; };
struct TrackMix {
  int level = 100, pan = 64, reverb = 0, delay = 0;
  int knob[8] = {64, 127, 0, 64, 0, 0, 127, 0};    // drums: pitch, decay, distortion, EQ; Rhythm: its 8 macros
  int mode = 0; bool reverse = false, choke = false; Sidechain sc;
};
struct Hit { int8_t micro; int16_t note; uint8_t vel; int16_t gate; bool tie, multi; int16_t sample; };
struct Step { uint8_t prob = 7, n = 0; Hit h[6]; };
struct Lock { uint8_t key, pos, value; };          // pos = step * 6 + micro-step
struct Pattern { int start = 0, end = 15, rate = 3, dir = 0; Step step[32]; std::vector<Lock> locks; };
struct Chain { int start = 0, end = 0; };
struct Scene { bool used = false; uint8_t mask = 0; Chain chain[8]; };
struct Project {
  bool rhythm = false; std::string name; int tempo = 120, swing = 50, swingRate = 3; bool muteRecall = false;
  TrackKind kind[8]; Scene scene[17]; Chain sceneChain;   // scene 17: patterns chosen by hand that match no scene (Patterns view)
  bool byHand = false; Pattern pat[8][8];
  int sound[8] = {}; std::array<uint8_t, 340> patch[2]; TrackMix mix[8];
  int reverb[3] = {2, 64, 64}, delay[6] = {64, 20, 64, 127, 4, 5}; bool fxOff = false; int filterRes = 64;
  std::array<uint8_t, 7> grid[16];                      // Rhythm: the Grid FX pads, type (255 = empty) and its values
  Project() { for (auto& g : grid) g.fill(255); }
};
Project blankProject(const Pack& pack);
bool parseProject(const Pack& pack, int slot, Project& out);   // false: empty or unreadable

constexpr int PPQ = 1440;
struct Event {
  enum Type : uint8_t { MUTES, KNOB, NOTE };         // in this order at the same moment
  int32_t tick; int32_t dur; Type type; int8_t track; int16_t note; uint8_t vel; int16_t sample; int16_t value /* KNOB value, NOTE chance 0-7, MUTES mask */; int8_t key; int32_t locks; int32_t step;   // step: the tick its step starts at
};
struct Timeline { std::vector<Event> ev; std::vector<std::array<int16_t, 8>> locks; struct Start { int scene, tick, len; }; std::vector<Start> starts; int length = 0; };
extern const int STEP_TICKS[8];
int stepOrder(const Pattern& p, int* o);            // the steps in the order they play, at most 64
Timeline layOut(const Project& p, const std::vector<int>& scenes);
std::vector<int> songOrder(const Project& p);
int snapToScale(int semi, int type);
}
