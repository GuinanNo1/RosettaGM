// A Project's scenes as notes for the host's own patterns (TraxVST's "Keys play: Host's patterns"), and a check that they
// sound like the plug-in's own sequencer: host_notes <Tracks pack> [project, from 1] [out.json]
// The file is what native-instruments/maschine/tools/mplus_traxvst_song.py builds on a Maschine+.
#include "../core/engine.hpp"
#include <algorithm>
#include <cstdio>
using namespace cvst;
struct N { int track, at, len, note, vel; };
static std::vector<N> sceneNotes(const Song& s, int scene) {
  const Timeline& tl = s.scene[scene]; std::vector<N> out; const uint8_t mute = s.p.muteRecall ? s.p.scene[scene].mask : 0;
  for (const Event& e : tl.ev) {
    if (e.type != Event::NOTE || mute >> e.track & 1 || s.p.kind[e.track] == T_MIDI) continue;
    const bool drum = s.p.kind[e.track] == T_DRUM; const int at = std::max(0, (int)e.tick); if (at >= tl.length) continue;
    out.push_back({e.track, at, std::max(3, std::min((int)e.dur, tl.length - at)), drum ? (e.sample >= 0 ? e.sample : s.p.sound[e.track]) : e.note, e.vel});
  }
  // The same note again ends the one before it, a moment early: a host may send the new start before the old end.
  for (N& a : out) { int next = tl.length; for (const N& b : out) if (b.track == a.track && b.note == a.note && b.at > a.at) next = std::min(next, b.at); if (a.at + a.len >= next) a.len = std::max(1, next - a.at - 3); }
  return out;
}
static std::vector<double> play(const Song& s, bool hosted, const std::vector<std::vector<N>>& notes) {
  auto e = std::make_unique<Engine>(); e->everyHit = true; e->prepare(48000); e->offer(&s); if (hosted) e->setParam(PR_KEYS, 2);
  std::vector<double> db; const double bpm = s.p.tempo, per = bpm / 60 / 48000; double ppq = 0; std::vector<float> l(256), r(256);
  struct M { double at; int order; uint8_t d[3]; }; std::vector<M> ev; double base = 0;
  for (int sc : s.order) { for (const N& n : notes[sc]) { ev.push_back({base + n.at, 1, {uint8_t(0x90 | n.track), uint8_t(n.note), uint8_t(n.vel)}}); ev.push_back({base + n.at + n.len, 0, {uint8_t(0x80 | n.track), uint8_t(n.note), 0}}); } base += s.scene[sc].length; }
  std::stable_sort(ev.begin(), ev.end(), [](const M& a, const M& b) { return a.at != b.at ? a.at < b.at : a.order < b.order; });
  size_t k = 0;
  for (int sc : s.order) { double sum = 0; long count = 0; const long blocks = std::lround(s.scene[sc].length / (double)PPQ / per / 256);
    for (long b = 0; b < blocks; b++) { std::vector<MidiEvent> m; if (hosted) for (; k < ev.size() && ev[k].at < (ppq + 256 * per) * PPQ; k++) m.push_back({(uint32_t)std::clamp((int)((ev[k].at / PPQ - ppq) / per), 0, 255), {ev[k].d[0], ev[k].d[1], ev[k].d[2]}});
      Transport t; t.valid = t.playing = true; t.ppq = ppq; t.bpm = bpm; e->process(l.data(), r.data(), 256, t, m.data(), (uint32_t)m.size()); ppq += 256 * per; for (int j = 0; j < 256; j++) sum += l[j] * l[j] + r[j] * r[j]; count += 512; }
    db.push_back(10 * std::log10(sum / std::max(1L, count) + 1e-14)); }
  return db;
}
int main(int argc, char** argv) {
  auto pack = readPackFile(argv[1]); if (pack->rhythm) { std::puts("Tracks packs only so far"); return 2; }
  const int slot = argc > 2 ? std::atoi(argv[2]) - 1 : pack->firstProject(); auto s = makeSong(pack, slot, 48000);
  std::vector<std::vector<N>> notes(16); int knobs = 0, chance = 0, most = 0; for (int sc : s->order) { if (notes[sc].empty()) notes[sc] = sceneNotes(*s, sc); most = std::max(most, (int)notes[sc].size()); }
  for (const Event& e : s->song.ev) { knobs += e.type == Event::KNOB; chance += e.type == Event::NOTE && e.value < 7; }
  std::printf("%s: %zu scenes, %g BPM, at most %d notes in one. Not carried: %d knob moves, %d notes with a chance\n", pack->projects[slot].name.c_str(), s->order.size(), (double)s->p.tempo, most, knobs, chance);
  const auto a = play(*s, false, notes), b = play(*s, true, notes); int bad = 0;
  for (size_t i = 0; i < a.size(); i++) { const bool ok = std::fabs(a[i] - b[i]) < 0.5 || std::max(a[i], b[i]) < -70; bad += !ok; std::printf("%s scene %d: %.2f dB, from notes %.2f dB\n", ok ? "ok  " : "FAIL", s->order[i] + 1, a[i], b[i]); }
  if (argc > 3) { FILE* f = std::fopen(argv[3], "w"); auto tick = [](int t) { return t * 2 / 3; };   // 1440 to 960 a quarter note
    std::fprintf(f, "{\"project\":%d,\"bpm\":%g,\"order\":[", slot + 1, (double)s->p.tempo); for (size_t i = 0; i < s->order.size(); i++) std::fprintf(f, "%s%d", i ? "," : "", s->order[i]);
    std::fprintf(f, "],\"pad\":["); for (int t = 0; t < 8; t++) std::fprintf(f, "%s%d", t ? "," : "", s->p.kind[t] == T_DRUM ? s->mainSound[t] : 60);
    std::fprintf(f, "],\"scenes\":{"); bool first = true;
    for (int sc = 0; sc < 16; sc++) { if (std::find(s->order.begin(), s->order.end(), sc) == s->order.end()) continue; std::fprintf(f, "%s\"%d\":{\"length\":%d,\"tracks\":[", first ? "" : ",", sc, tick(s->scene[sc].length)); first = false;
      for (int t = 0; t < 8; t++) { std::fprintf(f, "%s[", t ? "," : ""); bool c = false; for (const N& n : notes[sc]) if (n.track == t) { std::fprintf(f, "%s[%d,%d,%d,%d]", c ? "," : "", tick(n.at), std::max(1, tick(n.len)), n.note, n.vel); c = true; } std::fprintf(f, "]"); }
      std::fprintf(f, "]}"); }
    std::fprintf(f, "}}\n"); std::fclose(f); }
  return bad ? 1 : 0;
}
