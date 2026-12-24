// CircuitVST: the words a screen shows for a project: tracks, sounds and knobs. Used by the window and
// by the Maschine+ screens. `sound` is the track's Sound parameter (0 = as saved).
#pragma once
#include <string>
#include "engine.hpp"

namespace cvst {
std::string strip(const std::string& s);
std::string trackName(const Project& p, int t);
std::string soundName(const Song& s, int t, int sound);
int knobCount(const Project& p, int t);
int savedKnob(const Song& s, int t, int k, int sound);
std::string knobName(const Song& s, int t, int k, int sound);
}
