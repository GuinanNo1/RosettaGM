// TraxVST: the plugin's parameters, in the order hosts show them (eight to a page on Maschine).
// The Maschine+ screen page (maschine/TraxVSTPage.lua) counts on this order.
#pragma once
#include <cstdio>
#include <string>

namespace cvst {
enum Param {
  PR_PACK, PR_PROJECT, PR_PLAY, PR_SCENE, PR_REVERB, PR_DELAY, PR_FILTER, PR_VOLUME,
  PR_LEVEL, PR_KNOB = PR_LEVEL + 8, PR_SOUND = PR_KNOB + 64, PR_MUTE = PR_SOUND + 8,
  PR_TRACK = PR_MUTE + 8, PR_KEYS, PR_RESO, PR_LINK, PR_GRID, PR_COUNT = PR_GRID + 16   // PR_GRID: the Rhythm's Grid FX pads; last, so that songs saved before 0.4 keep their settings
};
struct ParamInfo { std::string name, shortName, symbol, unit; float def, min, max; bool integer, toggle; };
inline ParamInfo paramInfo(int i) {
  auto n = [](const char* f, int a, int b = 0) { char s[48]; std::snprintf(s, sizeof s, f, a, b); return std::string(s); };
  switch (i) {
    case PR_PACK: return {"Pack", "Pack", "pack", "", 0, 0, 128, true, false};
    case PR_PROJECT: return {"Project", "Project", "project", "", 0, 0, 64, true, false};
    case PR_PLAY: return {"Play", "Play", "play", "", 3, 0, 3, true, false};
    case PR_SCENE: return {"Scene", "Scene", "scene", "", 0, 0, 16, true, false};
    case PR_TRACK: return {"Track", "Track", "track", "", 1, 1, 8, true, false};
    case PR_KEYS: return {"Keys play", "Keys", "keys", "", 0, 0, 2, true, false};
    case PR_VOLUME: return {"Volume", "Volume", "volume", "dB", 0, -40, 12, false, false};
    case PR_FILTER: return {"Master Filter", "Filter", "filter", "", 64, 0, 127, false, false};
    case PR_RESO: return {"Filter Resonance", "Reso", "reso", "", 64, 0, 127, false, false};
    case PR_REVERB: return {"Reverb", "Reverb", "reverb", "", 1, 0, 1, true, true};
    case PR_DELAY: return {"Delay", "Delay", "delay", "", 1, 0, 1, true, true};
    case PR_LINK: return {"Screen link", "Link", "link", "", 0, 0, 1000, true, false};   // set by the Maschine+ screen page: see screen.hpp
    default: break;
  }
  if (i >= PR_GRID) { const int g = i - PR_GRID + 1; return {n("Grid FX %d", g), n("Grid %d", g), n("grid%d", g), "", 0, 0, 1, true, true}; }
  if (i >= PR_KNOB && i < PR_SOUND) { const int k = i - PR_KNOB, t = k / 8 + 1, m = k % 8 + 1; return {n("T%d Knob %d", t, m), n("T%dK%d", t, m), n("t%d_knob%d", t, m), "", 0, -127, 127, false, false}; }
  const int t = i % 8 + 1;
  if (i < PR_KNOB) return {n("Track %d Level", t), n("Lev %d", t), n("level%d", t), "dB", 0, -40, 12, false, false};
  if (i >= PR_MUTE) return {n("Track %d Mute", t), n("Mute %d", t), n("mute%d", t), "", 0, 0, 1, true, true};
  return {n("Track %d Sound", t), n("Snd %d", t), n("sound%d", t), "", 0, 0, 128, true, false};
}
static_assert(PR_LEVEL % 8 == 0 && PR_SOUND % 8 == 0 && PR_MUTE % 8 == 0 && PR_KNOB % 8 == 0, "pages of eight");
inline float dbGain(float db) { return db <= -39.9f ? 0.f : __builtin_expf(db * 0.11512925f); }
}
