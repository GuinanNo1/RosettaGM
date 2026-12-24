#include "names.hpp"
#include <cstring>
#include "data.gen.hpp"

namespace cvst {
std::string strip(const std::string& s) { size_t a = 0, b = s.size(); while (a < b && (uint8_t)s[a] <= 32) a++; while (b > a && (uint8_t)s[b - 1] <= 32) b--; return s.substr(a, b - a); }
std::string trackName(const Project& p, int t) {
  static const char* const N[8] = {"Synth 1", "Synth 2", "MIDI 1", "MIDI 2", "Drum 1", "Drum 2", "Drum 3", "Drum 4"};
  return p.rhythm ? "Track " + std::to_string(t + 1) : N[t];
}
static const uint8_t* patchOf(const Song& s, int t, int sound) {
  return sound > 0 && sound <= (int)s.pack->patches.size() && s.pack->patches[sound - 1].present ? s.pack->patches[sound - 1].b.data() : s.p.patch[t].data();
}
std::string soundName(const Song& s, int t, int sound) {
  const TrackKind k = s.p.kind[t];
  if (k == T_MIDI) return "MIDI only";
  if (k == T_SYNTH) {
    if (sound > 0 && sound <= (int)s.pack->patches.size()) return strip(s.pack->patches[sound - 1].name);
    std::string n; for (int i = 0; i < 16; i++) { const char c = (char)s.p.patch[t][i]; n += c >= 32 && c < 127 ? c : ' '; }
    n = strip(n); return n.empty() ? "Init" : n;
  }
  const int slot = sound > 0 ? sound - 1 : s.mainSound[t];
  return slot >= 0 && slot < (int)s.pack->samples.size() ? strip(s.pack->samples[slot].name) : "";
}
int knobCount(const Project& p, int t) { return p.kind[t] == T_MIDI ? 0 : p.kind[t] == T_DRUM ? 4 : 8; }
int savedKnob(const Song& s, int t, int k, int sound) { return s.p.kind[t] == T_SYNTH ? patchOf(s, t, sound)[MACRO_BASE + 17 * k] : s.p.mix[t].knob[k]; }
std::string knobName(const Song& song, int t, int k, int sound) {
  static const char* const D[4] = {"Pitch", "Decay", "Distortion", "EQ"}; static const char* const R[8] = {"Tune", "Start", "Length", "Slope", "Distortion", "HP Filter", "LP Filter", "Resonance"};
  const TrackKind kind = song.p.kind[t]; if (kind == T_DRUM) return D[k]; if (kind == T_SAMPLE) return R[k];
  const uint8_t* o = patchOf(song, t, sound) + MACRO_BASE + 17 * k + 1; int first = 0, n = 0;
  for (int r = 0; r < 4; r++) { const int d = o[4 * r]; if (d > 0 && d < 71 && o[4 * r + 3] != 64) { if (!n) first = d; n++; } }
  if (!n) return "Macro " + std::to_string(k + 1);
  std::string s = MACRO_LABEL[first];
  static const char* const SHORT[][2] = {{"Env 1 (Amp)", "Amp"}, {"Env 2 (Filter)", "Filter Env"}, {"Env 3 (Mod)", "Mod Env"}, {"Env 2 > Filter Frequency", "Env > Filter"}, {"Mod Matrix", "Mod"}, {"Pulse Width / Index", "Width"}, {"Density Detune", "Detune"}, {"Interpolate", "Interp"}, {"Filter Frequency", "Filter Freq"}, {"Filter Resonance", "Filter Reso"}};
  for (auto& q : SHORT) { const size_t at = s.find(q[0]); if (at != std::string::npos) { s.replace(at, std::strlen(q[0]), q[1]); break; } }
  return n > 1 ? s + " +" + std::to_string(n - 1) : s;
}
}
