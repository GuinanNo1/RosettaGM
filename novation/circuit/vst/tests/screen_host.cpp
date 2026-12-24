// Plays a pack and writes the Maschine+ screens' file, for tests/maschine_page.lua:
// "screen_host --list" prints the parameter list; screen_host <folder with packs>, then lines on stdin: "set <parameter> <0..1>", "play <seconds>", "stop".
#include "../core/screen.hpp"
#include <chrono>
#include <cstdio>
#include <string>
using namespace cvst;
int main(int argc, char** argv) {
  if (argc > 1 && std::string(argv[1]) == "--list") { for (int i = 0; i < PR_COUNT; i++) { const ParamInfo p = paramInfo(i); std::printf("%s|%g|%g|%g|%d\n", p.name.c_str(), p.def, p.min, p.max, p.integer); } return 0; }
  static Engine e; e.prepare(48000); Library lib(e, {argc > 1 ? argv[1] : ""}); for (int i = 0; i < PR_COUNT; i++) e.setParam(i, paramInfo(i).def);
  lib.start(48000); Screen screen(e, lib); screen.start(); std::vector<float> l(480), r(480); double ppq = 0; char what[16]; float a = 0;
  auto run = [&](double sec, bool playing) { lib.wait(4000); const double bpm = lib.view().song->p.tempo; for (int i = 0; i < sec * 100; i++) { Transport t; t.valid = true; t.playing = playing; t.bpm = bpm; t.ppq = ppq; e.process(l.data(), r.data(), 480, t, nullptr, 0); if (playing) ppq += 0.01 * bpm / 60; } };
  while (std::scanf("%15s %f", what, &a) >= 1) {
    const std::string w = what;
    if (w == "set") { const int i = (int)a; if (std::scanf("%f", &a) != 1) break; const ParamInfo p = paramInfo(i); const float v = p.min + a * (p.max - p.min); e.setParam(i, p.integer ? std::round(v) : v); if (i == PR_PACK) lib.wantPack((int)std::lround(v)); if (i == PR_PROJECT) lib.wantProject((int)std::lround(v)); run(0.02, false); }
    else if (w == "play") run(a, true); else if (w == "stop") run(1, false);
  }
}
