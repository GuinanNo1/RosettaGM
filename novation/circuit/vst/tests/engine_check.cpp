// The engine and the pack library, without a host: engine_check <Tracks pack> <Rhythm pack> [library]
#include "../core/library.hpp"
#include "../core/screen.hpp"
#include <chrono>
#include <cstdio>
#include <filesystem>
#include <fstream>
#include <memory>
using namespace cvst;
static int bad = 0;
static void ok(bool c, const char* what, double a = 0, double b = 0) { std::printf("%s %s (%.3g, %.3g)\n", c ? "ok  " : "FAIL", what, a, b); bad += !c; }
struct Rig {
  std::unique_ptr<Engine> e{new Engine}; float sr; int block; double ppq = 0, bpm = 120; bool playing = false; std::vector<MidiEvent> midi; std::vector<float> l, r;
  Rig(float s = 48000, int b = 256) : sr(s), block(b), l(b), r(b) { e->everyHit = true; e->prepare(s); }
  double run(double sec, std::vector<float>* keep = nullptr) {     // rms in dB
    double sum = 0; long n = 0; const long N = long(sec * sr);
    for (long i = 0; i < N; i += block) { const int k = (int)std::min<long>(block, N - i); Transport t; t.valid = true; t.playing = playing; t.ppq = ppq; t.bpm = bpm;
      e->process(l.data(), r.data(), k, t, midi.data(), (uint32_t)midi.size()); midi.clear(); if (playing) ppq += k / sr * bpm / 60;
      for (int j = 0; j < k; j++) { sum += l[j] * l[j] + r[j] * r[j]; n++; if (keep) keep->push_back(l[j] + r[j]); } }
    return 10 * std::log10(sum / std::max(1L, n) + 1e-14);
  }
  void send(int a, int b, int c) { midi.push_back({0, {(uint8_t)a, (uint8_t)b, (uint8_t)c}}); }
};
int main(int argc, char** argv) {
  if (argc < 3) return 2;
  auto tp = readPackFile(argv[1]), rp = readPackFile(argv[2]); auto T = makeSong(tp, tp->firstProject(), 48000), R = makeSong(rp, rp->firstProject(), 48000);
  const bool quick = argc > 3;                         // only the library part
  for (auto& s : {T, R}) {
    if (quick) break;
    const char* w = s->p.rhythm ? "Rhythm" : "Tracks"; std::printf("-- %s\n", w);
    std::vector<float> a, b;
    { Rig g(48000, 256); g.bpm = s->p.tempo; g.e->offer(s.get()); g.playing = true; const double x = g.run(12, &a); Rig h(48000, 77); h.bpm = s->p.tempo; h.e->offer(s.get()); h.playing = true; const double y = h.run(12, &b); ok(x > -45 && std::fabs(x - y) < 0.3, "plays, and the same at another block size", x, y); }
    { Rig g; g.bpm = s->p.tempo; g.e->offer(s.get()); g.playing = true; g.run(8); const double x = g.run(4); Rig h; h.bpm = s->p.tempo; h.e->offer(s.get()); h.playing = true; h.ppq = 5 * h.bpm / 60; h.run(3); const double y = h.run(4); ok(std::fabs(x - y) < 1.5, "starting partway sounds as if played from the top", x, y);
      g.playing = false; g.run(6); ok(g.run(1) < -70, "silent after the host stops", g.run(0.1)); }
    { Rig g; g.bpm = s->p.tempo; g.e->offer(s.get()); g.playing = true; const double x = g.run(0.1); Rig h; h.bpm = s->p.tempo; h.e->offer(s.get()); h.playing = true; h.ppq = 20.0 / PPQ; const double y = h.run(0.1); ok(x > -60 && std::fabs(x - y) < 1.5, "a start just past the beat keeps the first notes", x, y); }
    { Rig g; g.bpm = s->p.tempo; g.e->offer(s.get()); g.playing = true; for (int i = 0; i < 60; i++) { g.ppq = (i * 7919 % 97) * 0.37; g.run(0.11); } g.playing = false; g.run(6); ok(g.run(1) < -70, "no hanging notes after jumping about", g.run(0.1)); }
    { const float own = s->p.tempo; Rig g, h; std::vector<float> p, q; for (Rig* z : {&g, &h}) { z->e->offer(s.get()); z->playing = true; } g.bpm = own; h.bpm = own > 110 ? 90 : 150; for (double sec : {1.0, 2.0}) { h.ppq = 0; g.run(sec, &p); h.run(sec, &q); } ok(p == q, "at the Project's tempo whatever the host's, and through its loop");
      Rig k; k.e->setParam(PR_PLAY, 1); k.e->offer(s.get()); k.playing = true; k.bpm = h.bpm; k.run(1); ok(std::fabs(k.e->bpmNow - h.bpm) < 0.01 && std::fabs(h.e->bpmNow - own) < 0.01, "or at the host's when asked", k.e->bpmNow, h.e->bpmNow);
      h.playing = false; h.run(6); ok(h.run(1) < -70, "stops with the host"); }
    { Rig g; g.e->setParam(PR_PLAY, 2); g.e->offer(s.get()); const double x = g.run(4); ok(x > -45, "plays on its own", x); for (int t = 0; t < 8; t++) g.e->setParam(PR_MUTE + t, 1); g.run(1); g.run(6); ok(g.run(1) < -70, "all muted: silent", g.run(0.1));
      for (int t = 0; t < 8; t++) g.e->setParam(PR_MUTE + t, 0);
      g.e->setParam(PR_PLAY, 0); g.run(4); ok(g.run(1) < -70, "Play off: silent", g.run(0.1)); }
    { Rig g; g.bpm = s->p.tempo; g.e->offer(s.get()); g.playing = true; g.run(1.3); int second = -1; for (int i = 1; i < 16; i++) if (s->p.scene[i].used) { second = i; break; }
      if (second > 0) { g.e->setParam(PR_SCENE, second + 1); g.block = 16; double at = -1; for (int i = 0; i < 4000 && at < 0; i++) { g.run(64 / 48000.0); if (g.e->sceneNow == second && std::fabs(g.e->sceneAt) < 0.05) at = g.ppq; } ok(at > 0 && std::fabs(at / 4 - std::round(at / 4)) < 0.02, "a scene starts on the bar", at / 4, second + 1); } }
    for (float sr : {44100.f, 96000.f, 192000.f}) { auto q = makeSong(s->pack, s->slot, sr); Rig g(sr); g.bpm = s->p.tempo; g.e->offer(q.get()); g.playing = true; const double x = g.run(6); Rig h; h.bpm = s->p.tempo; h.e->offer(s.get()); h.playing = true; const double y = h.run(6); ok(std::fabs(x - y) < 1, "the same level at another sample rate", x, y); }
    { Rig g; g.e->offer(s.get()); g.run(0.01); for (int t = 1; t <= 8; t++) { g.e->setParam(PR_TRACK, t); g.send(0x90, 60, 100); const double x = g.run(0.3); g.send(0x80, 60, 0); g.run(0.1); g.e->panic(); g.run(9); const double y = g.run(0.2); const bool midi = s->p.kind[t - 1] == T_MIDI; if (!midi) ok(x > -60 && y < -75, "a key plays the selected track, and it dies away", x, y); } 
      g.e->setParam(PR_KEYS, 1); g.send(s->p.rhythm ? 0x92 : 0x99, 60, 110); const double x = g.run(0.2); ok(x > -60, "a key plays its channel's track", x); }
    { Rig g; g.bpm = s->p.tempo; g.e->offer(s.get()); g.playing = true; const double x = g.run(4); g.ppq = 0; for (int k = 0; k < 64; k++) g.e->setParam(PR_KNOB + k, (k * 37 % 255) - 127); for (int t = 0; t < 8; t++) g.e->setParam(PR_SOUND + t, 3); g.e->setParam(PR_FILTER, 20); g.e->setParam(PR_RESO, 127); const double y = g.run(4); ok(std::isfinite(y) && y < 6, "wild knobs stay finite", x, y); }
  }
  if (!quick) {
    std::printf("-- Rhythm effects\n"); auto P = std::make_shared<Song>(*R); static const uint8_t PAD[8][7] = {{0, 5, 0}, {1, 1}, {2, 5}, {3, 6, 0, 64, 0, 96, 60}, {4, 60, 60}, {5, 6, 90, 60, 0}, {6, 64, 64, 64, 127}, {2, 11}};
    for (int i = 0; i < 8; i++) std::copy(PAD[i], PAD[i] + 7, P->p.grid[i].begin());
    for (int i = 0; i < 8; i++) { Rig a, b; std::vector<float> x, y; for (Rig* g : {&a, &b}) { g->bpm = P->p.tempo; g->e->offer(P.get()); g->playing = true; g->run(2); } a.e->setParam(PR_GRID + i, 1); a.run(4, &x); const double level = b.run(4, &y); double d = 0; for (size_t j = 0; j < x.size(); j++) d += (x[j] - y[j]) * (x[j] - y[j]);
      a.e->setParam(PR_GRID + i, 0); b.run(1); a.run(1); x.clear(); y.clear(); a.run(2, &x); b.run(2, &y); double after = 0; for (size_t j = 0; j < x.size(); j++) after = std::max(after, (double)std::fabs(x[j] - y[j])); ok(10 * std::log10(d / (2 * y.size()) + 1e-14) > level - 40 && after < 1e-3, ("changes the sound and lets go: " + gridName(PAD[i])).c_str(), level, after); }
    { Rig a, b; std::vector<float> x, y; for (Rig* g : {&a, &b}) { g->bpm = P->p.tempo; g->e->offer(P.get()); g->playing = true; } a.e->setParam(PR_GRID + 2, 1); a.run(0.1); a.e->setParam(PR_GRID + 7, 1); b.e->setParam(PR_GRID + 7, 1); b.run(0.1); a.run(3); b.run(3); a.run(1, &x); b.run(1, &y); double d = 0; for (size_t j = 0; j < x.size(); j++) d = std::max(d, (double)std::fabs(x[j] - y[j])); ok(d < 1e-3, "of two pads of one type the last one counts", d); }
    { Rig a, b; for (int i = 0; i < 16; i++) a.e->setParam(PR_GRID + i, 1); std::vector<float> x, y; for (Rig* g : {&a, &b}) { g->bpm = T->p.tempo; g->e->offer(T.get()); g->playing = true; } a.run(3, &x); b.run(3, &y); ok(x == y, "the pads do nothing to a Tracks pack"); }
    { Rig g; g.playing = true; double top = -200; for (int i = 0; i < 30; i++) { g.e->offer(i % 2 ? T.get() : P.get()); for (int k = 0; k < 16; k++) g.e->setParam(PR_GRID + k, (i * 7 + k * 5) % 3 == 0); top = std::max(top, g.run(0.4)); } g.playing = false; for (int k = 0; k < 16; k++) g.e->setParam(PR_GRID + k, 0); g.run(10); ok(std::isfinite(top) && top < 0 && g.run(1) < -70, "Tracks and Rhythm songs in turn, with Grid FX", top, g.run(0.1)); }
  }
  std::printf("-- library\n"); namespace fs = std::filesystem;
  const fs::path dir = fs::temp_directory_path() / "cvst_check" / "TraxVST Packs"; fs::create_directories(dir); fs::copy_file(argv[1], dir / "b tracks.circuittrackspack", fs::copy_options::overwrite_existing); fs::copy_file(argv[2], dir / "A rhythm.circuitrhythmpack", fs::copy_options::overwrite_existing); { std::ofstream f(dir / "c broken.circuittrackspack"); f << "not a pack"; }
  std::string which, song; double level;
  auto settle = [](Rig& g, Library& L) { for (int i = 0; i < 100; i++) { if (L.wait(50) && g.e->playingSong() == L.view().song.get()) return true; g.run(0.12); } return false; };
  { Rig g; Library L(*g.e, {"/nowhere", dir.string()}); L.start(48000); ok(settle(g, L) && L.view().song && L.view().file.empty(), "starts with the built-in sounds"); ok(L.view().folder.size() == 3, "finds the folder's packs", (double)L.view().folder.size());
    g.e->setParam(PR_TRACK, 1); g.send(0x90, 60, 100); ok(g.run(0.3) > -50, "the built-in sounds play"); g.e->panic();
    L.wantPack(1); ok(settle(g, L) && L.view().song->p.rhythm, "pack 1 is the Rhythm one"); L.wantPack(2); ok(settle(g, L) && !L.view().song->p.rhythm && L.view().index == 2, "pack 2 is the Tracks one");
    L.wantPack(3); ok(settle(g, L) && !L.view().message.empty() && L.view().song, "a broken file says so and changes nothing"); std::printf("     %s\n", L.view().message.c_str()); L.wantPack(9); settle(g, L); std::printf("     %s\n", L.view().message.c_str());
    L.wantPack(2); settle(g, L); g.bpm = L.view().song->p.tempo; g.playing = true; level = g.run(6); which = L.saveWhich(); song = L.saveSong(); std::printf("     saved %s, %zu KB\n", which.c_str(), song.size() / 1024);
    for (int i = 0; i < 60; i++) { L.wantPack(1 + i % 2); L.wantProject(i % 5); g.run(0.02); } ok(settle(g, L), "changing packs quickly while playing"); }
  { Rig g; Library L(*g.e, {dir.string()}); L.restoreWhich(which); L.restoreSong(song); L.wantPack(2); L.start(48000); settle(g, L); g.bpm = L.view().song->p.tempo; g.playing = true; const double x = g.run(6); ok(std::fabs(x - level) < 0.5 && L.view().message.empty(), "comes back with the host's project", x, level); }
  { Rig g; Library L(*g.e, {dir.string()}); L.wantPack(1); L.start(48000); settle(g, L); g.bpm = L.view().song->p.tempo; setenv("TRAXVST_SCREEN", dir.string().c_str(), 1); Screen S(*g.e, L); S.start(); const fs::path f = dir / "traxvst-37.txt";
    g.e->setParam(PR_LINK, 37); g.e->setParam(PR_TRACK, 2); g.playing = true; g.run(3); std::this_thread::sleep_for(std::chrono::milliseconds(250)); std::ifstream in(f); const std::string t((std::istreambuf_iterator<char>(in)), {});
    ok(t == Screen::text(L.view(), *g.e) && t.find("\nlive\nrun 1\ntrack 2\n") != std::string::npos && t.find("\nend\n") != std::string::npos, "the screen file follows the song"); if (std::getenv("SHOW")) std::printf("%s", t.c_str());
    g.e->setParam(PR_LINK, 0); std::this_thread::sleep_for(std::chrono::milliseconds(250)); ok(!fs::exists(f), "and goes when nobody looks"); }
  fs::remove(dir / "b tracks.circuittrackspack");
  { Rig g; const fs::path to = dir.parent_path() / "Renamed Packs"; fs::create_directories(to); fs::copy_file(argv[1], to / "b tracks.circuittrackspack", fs::copy_options::overwrite_existing); Library L(*g.e, {to.string()}); L.restoreWhich(which); L.wantPack(2); L.start(48000); settle(g, L);
    ok(L.view().message.empty() && L.view().file == (to / "b tracks.circuittrackspack").u8string(), "finds a saved pack whose folder was renamed"); }
  { Rig g; Library L(*g.e, {dir.string()}); L.start(48000); L.wait(2000); L.restoreWhich(which); L.restoreSong(song); L.wantPack(2); settle(g, L); g.bpm = L.view().song->p.tempo; g.playing = true; const double x = g.run(6); ok(std::fabs(x - level) < 0.5 && !L.view().message.empty(), "and when the pack file has gone", x, level); std::printf("     %s\n", L.view().message.c_str());
    ok(L.saveSong().size() > 1000 && L.saveWhich() == which, "and can be saved again"); L.wantPack(1); ok(settle(g, L) && L.view().song->p.rhythm, "then another pack"); }
  fs::remove_all(fs::temp_directory_path() / "cvst_check");
  std::printf("%s\n", bad ? "FAILED" : "all passed"); return bad ? 1 : 0;
}
