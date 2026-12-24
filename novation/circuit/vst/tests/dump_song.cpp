// Prints a pack's songs as text, for song_check.mjs: dump_song <pack> [compact]
#include "../core/pack.hpp"
#include <cstdio>
using namespace cvst;
int main(int argc, char** argv) {
  try {
    auto k = readPackFile(argv[1]);
    if (argc > 2) {   // the song kept inside a host's project must read back the same
      auto part = std::make_shared<Pack>();
      const int only = k->firstProject(); const Bytes b = k->compact(only, {}); part = readPack(b.data(), b.size(), argv[1]);
      std::fprintf(stderr, "%zu bytes\n", b.size()); k = part;
    }
    std::printf("pack %d %s\n", k->rhythm, k->name.c_str());
    for (size_t i = 0; i < k->samples.size(); i++) if (!k->samples[i].d.empty()) std::printf("sample %zu %zu %s\n", i, k->samples[i].d.size(), k->samples[i].name.c_str());
    for (int i = 0; i < (int)k->projects.size(); i++) {
      Project p; if (!parseProject(*k, i, p) || !k->projects[i].notes) continue;
      std::printf("project %d %d %d %d %s\n", i, p.tempo, p.swing, p.muteRecall, k->projects[i].name.c_str());
      const Timeline t = layOut(p, songOrder(p));
      std::printf("length %d\n", t.length);
      for (auto& s : t.starts) std::printf("start %d %d %d\n", s.scene, s.tick, s.len);
      for (auto& e : t.ev) {
        if (e.type == Event::KNOB) std::printf("knob %d %d %d %d\n", e.tick, e.track, e.key, e.value);
        else if (e.type == Event::NOTE) {
          std::printf("note %d %d %d %d %d %d %d", e.tick, e.track, e.dur, e.note, e.vel, e.track >= 4 || p.rhythm ? (e.sample >= 0 ? e.sample : p.sound[e.track]) : -1, e.value);
          for (int q = 0; q < 8; q++) std::printf(" %d", e.locks < 0 ? -1 : t.locks[e.locks][q]);
          std::printf("\n");
        }
      }
    }
  } catch (const std::exception& e) { std::fprintf(stderr, "error: %s\n", e.what()); return 1; }
}
