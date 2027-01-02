// Plays what Circuit2Maschine's TraxVST mode wrote, through TraxVST itself, against TraxVST's own sequencer on the original pack:
//   trax_play <pack> <project, from 1> <state.bin> <events.txt>     (both files from trax_check.mjs <pack@n> --out <folder>)
// Build (TraxVST 0.5.1 or later): g++ -std=c++17 -O1 trax_play.cpp ../../../novation/circuit/vst/core/*.cpp -I ../../../novation/circuit/vst -lpthread -o trax_play
// state.bin is the plug-in state in the project; events.txt has "tempo", and per scene "scene <length>", "cue <n>", "note <at> <length> <channel> <note> <velocity>".
#include "core/library.hpp"
#include "core/engine.hpp"
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <map>
using namespace cvst;
struct M { double at; int order; uint8_t d[3]; };
struct Part { double length; int cue; };
static std::vector<double> play(Engine& e, double bpm, const std::vector<Part>& parts, const std::vector<M>& ev) {
  std::vector<double> db; const double per = bpm / 60 / 48000; double ppq = 0, from = 0; size_t k = 0; std::vector<float> l(256), r(256);
  for (const Part& p : parts) {
    double sum = 0; long count = 0; from += p.length / 960; const long blocks = std::lround((from - ppq) / per / 256);
    for (long b = 0; b < blocks; b++) {
      std::vector<MidiEvent> m; for (; k < ev.size() && ev[k].at / 960 < ppq + 256 * per; k++) m.push_back({(uint32_t)std::clamp((int)((ev[k].at / 960 - ppq) / per), 0, 255), {ev[k].d[0], ev[k].d[1], ev[k].d[2]}});
      if (p.cue) e.setParam(PR_SCENE, b * 256 * per < 0.25 ? (float)p.cue : 0);
      Transport t; t.valid = t.playing = true; t.ppq = ppq; t.bpm = bpm; e.process(l.data(), r.data(), 256, t, m.data(), (uint32_t)m.size()); ppq += 256 * per;
      for (int j = 0; j < 256; j++) sum += l[j] * l[j] + r[j] * r[j]; count += 512;
    }
    db.push_back(10 * std::log10(sum / std::max(1L, count) + 1e-14));
  }
  return db;
}
int main(int argc, char** argv) {
  if (argc < 5) return 2;
  auto pack = readPackFile(argv[1]); auto song = makeSong(pack, std::atoi(argv[2]) - 1, 48000);
  std::vector<Part> parts; std::vector<M> ev; double bpm = 120, base = 0, len = 0; char word[16];
  FILE* f = std::fopen(argv[4], "r");
  while (std::fscanf(f, "%15s", word) == 1) {
    if (!std::strcmp(word, "tempo")) { if (std::fscanf(f, "%lf", &bpm) != 1) return 2; }
    else if (!std::strcmp(word, "scene")) { base += len; if (std::fscanf(f, "%lf", &len) != 1) return 2; parts.push_back({len, 0}); }
    else if (!std::strcmp(word, "cue")) { if (std::fscanf(f, "%d", &parts.back().cue) != 1) return 2; }
    else { double at, n; int c, k, v; if (std::fscanf(f, "%lf %lf %d %d %d", &at, &n, &c, &k, &v) != 5) return 2; ev.push_back({base + at, 1, {uint8_t(0x90 | c), uint8_t(k), uint8_t(v)}}); ev.push_back({base + at + n, 0, {uint8_t(0x80 | c), uint8_t(k), 0}}); }
  }
  std::fclose(f); std::stable_sort(ev.begin(), ev.end(), [](const M& a, const M& b) { return a.at != b.at ? a.at < b.at : a.order < b.order; });
  // the plug-in, restored from the state as DPF's VST3 does it
  auto e = std::make_unique<Engine>(); e->everyHit = true; e->prepare(48000); Library lib(*e, {"/nowhere"}); lib.start(48000);
  { Bytes b; f = std::fopen(argv[3], "rb"); uint8_t buf[65536]; for (size_t n; (n = std::fread(buf, 1, sizeof buf, f)) > 0;) b.insert(b.end(), buf, buf + n); std::fclose(f);
    std::map<std::string, int> symbol; for (int i = 0; i < PR_COUNT; i++) symbol[paramInfo(i).symbol] = i;
    std::string part, key; bool have = false; int set = 0;
    for (size_t i = 0; i < b.size() && b[i] != 0xfe;) { std::string s((const char*)&b[i]); i += s.size() + 1;
      if (!s.rfind("__dpf_", 0)) { part = s; have = false; continue; }
      if (!have) { key = s; have = true; continue; }
      have = false;
      if (part == "__dpf_state_begin__") { if (key == "pack") lib.restoreWhich(s); else if (key == "song") lib.restoreSong(s); }
      else if (symbol.count(key)) { const int p = symbol[key]; const float v = (float)std::atof(s.c_str()); e->setParam(p, v); set++; if (p == PR_PACK) lib.wantPack((int)v); else if (p == PR_PROJECT) lib.wantProject((int)v); }
    }
    std::vector<float> l(256), r(256); for (int i = 0; i < 200; i++) { const bool ready = lib.wait(50); e->process(l.data(), r.data(), 256, Transport(), nullptr, 0); if (ready && e->playingSong() == lib.view().song.get()) break; }
    const auto v = lib.view(); std::printf("%d parameters; \"%s\", project %d; %s\n", set, v.song->pack->name.c_str(), v.song->slot + 1, v.message.c_str());
    if (v.song->slot != song->slot || v.song->pack->rhythm != pack->rhythm) { std::puts("FAIL the wrong song"); return 1; } }
  auto own = std::make_unique<Engine>(); own->everyHit = true; own->prepare(48000); own->offer(song.get());
  const auto b = play(*e, bpm, parts, ev); std::vector<Part> plain = parts; for (Part& p : plain) p.cue = 0; const auto a = play(*own, bpm, plain, {});
  double most = 0; for (size_t i = 0; i < a.size(); i++) { const double d = std::max(a[i], b[i]) < -70 ? 0 : std::fabs(a[i] - b[i]); most = std::max(most, d); if (d > 0.5) std::printf("  scene %zu of the song: TraxVST %.2f dB, from the project %.2f dB\n", i + 1, a[i], b[i]); }
  std::printf("%s %zu scenes, at most %.2f dB apart\n", most > 0.5 ? "FAIL" : "ok  ", a.size(), most); return most > 0.5;
}
