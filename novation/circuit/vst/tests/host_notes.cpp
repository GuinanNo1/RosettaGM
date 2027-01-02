// A Project's scenes as notes for the host's own patterns (TraxVST's "Keys play: Host's patterns"), and a check that they
// sound like the plug-in's own sequencer, also with the Scene knob playing the recorded knob moves: host_notes <pack> [project, from 1] [out.json, Tracks only]
// The file is what native-instruments/maschine/tools/mplus_traxvst_song.py builds on a Maschine+.
#include "../core/engine.hpp"
#include <algorithm>
#include <cstdio>
using namespace cvst;
struct N { int track, at, len, note, vel, slot = -1; };   // slot: a Rhythm hit's own sample, sent on channel 9 to 16
static std::vector<N> sceneNotes(const Song& s, int scene) {
  const Timeline& tl = s.scene[scene]; std::vector<N> out; const uint8_t mute = s.p.muteRecall ? s.p.scene[scene].mask : 0;
  for (const Event& e : tl.ev) {
    if (e.type != Event::NOTE || mute >> e.track & 1 || s.p.kind[e.track] == T_MIDI) continue;
    const bool drum = s.p.kind[e.track] == T_DRUM; const int at = std::max(0, (int)e.tick); if (at >= tl.length) continue;
    out.push_back({e.track, at, std::max(3, std::min((int)e.dur, tl.length - at)), drum ? (e.sample >= 0 ? e.sample : s.p.sound[e.track]) : e.note, e.vel, s.p.rhythm && e.sample >= 0 && e.sample != s.p.sound[e.track] ? e.sample : -1});
  }
  // The same note again ends the one before it, a moment early: a host may send the new start before the old end.
  for (N& a : out) { int next = tl.length; for (const N& b : out) if (b.track == a.track && b.note == a.note && b.at > a.at) next = std::min(next, b.at); if (a.at + a.len >= next) a.len = std::max(1, next - a.at - 3); }
  return out;
}
static std::vector<double> play(const Song& s, bool hosted, const std::vector<std::vector<N>>& notes, bool moves = false) {
  auto e = std::make_unique<Engine>(); e->everyHit = true; e->prepare(48000); e->offer(&s); if (hosted) e->setParam(PR_KEYS, 2);
  std::vector<double> db; const double bpm = s.p.tempo, per = bpm / 60 / 48000; double ppq = 0; std::vector<float> l(256), r(256);
  struct M { double at; int order; uint8_t d[3]; }; std::vector<M> ev; double base = 0;
  for (int sc : s.order) { for (const N& n : notes[sc]) { if (n.slot >= 0) { int end = s.scene[sc].length; for (const N& o : notes[sc]) if (o.track == n.track && o.at > n.at) end = std::min(end, o.at); ev.push_back({base + n.at, 2, {uint8_t(0x98 | n.track), uint8_t(n.slot), 100}}); ev.push_back({base + end, 3, {uint8_t(0x88 | n.track), uint8_t(n.slot), 0}}); }   // the worst order on purpose: the hit first, the old slot's end last
    ev.push_back({base + n.at, 1, {uint8_t(0x90 | n.track), uint8_t(n.note), uint8_t(n.vel)}}); ev.push_back({base + n.at + n.len, 0, {uint8_t(0x80 | n.track), uint8_t(n.note), 0}}); } base += s.scene[sc].length; }
  std::stable_sort(ev.begin(), ev.end(), [](const M& a, const M& b) { return a.at != b.at ? a.at < b.at : a.order < b.order; });
  size_t k = 0; double from = 0, left = 0; int knob = 0;
  for (int sc : s.order) { double sum = 0; long count = 0; from += s.scene[sc].length / (double)PPQ; const long blocks = std::lround((from - left) / per / 256); left += blocks * 256 * per;   // whole blocks, without drifting off the scenes
    for (long b = 0; b < blocks; b++) { std::vector<MidiEvent> m; if (hosted) for (; k < ev.size() && ev[k].at < (ppq + 256 * per) * PPQ; k++) m.push_back({(uint32_t)std::clamp((int)((ev[k].at / PPQ - ppq) / per), 0, 255), {ev[k].d[0], ev[k].d[1], ev[k].d[2]}});
      if (moves) { knob = b < 20 ? sc + 1 : 0; e->setParam(PR_SCENE, (float)knob); }
      Transport t; t.valid = t.playing = true; t.ppq = ppq; t.bpm = bpm; e->process(l.data(), r.data(), 256, t, m.data(), (uint32_t)m.size()); ppq += 256 * per; for (int j = 0; j < 256; j++) sum += l[j] * l[j] + r[j] * r[j]; count += 512; }
    db.push_back(10 * std::log10(sum / std::max(1L, count) + 1e-14)); }
  return db;
}
// Made-up knob moves on every track: a few big turns in each pattern, the first track also its reverb send.
// One scene by itself: each scene starts from the Project's saved knobs, as when Scene changes in the plug-in.
static std::shared_ptr<Song> withMoves(const Song& s, int scene) {
  auto q = std::make_shared<Song>(s); Project& p = q->p;
  for (int t = 0; t < 8; t++) for (Pattern& k : p.pat[t]) { k.locks.clear(); const int keys = p.kind[t] == T_DRUM ? 2 : 8; for (int i = k.start; i <= k.end; i += 3) k.locks.push_back({uint8_t(t == 0 && i % 2 ? K_REVERB : i / 3 % keys), uint8_t(i * 6), uint8_t(i * 53 % 128)}); }
  q->order = {scene, scene}; for (int i = 0; i < 16; i++) q->scene[i] = layOut(p, {i}); q->song = layOut(p, q->order); return q;
}
int main(int argc, char** argv) {
  auto pack = readPackFile(argv[1]); if (pack->rhythm && argc > 3) { std::puts("The file is for Tracks packs only so far"); return 2; }
  const int slot = argc > 2 ? std::atoi(argv[2]) - 1 : pack->firstProject(); auto s = makeSong(pack, slot, 48000);
  std::vector<std::vector<N>> notes(16); int knobs = 0, chance = 0, most = 0; for (int sc : s->order) { if (notes[sc].empty()) notes[sc] = sceneNotes(*s, sc); most = std::max(most, (int)notes[sc].size()); }
  for (const Event& e : s->song.ev) { knobs += e.type == Event::KNOB || (e.type == Event::NOTE && e.locks >= 0); chance += e.type == Event::NOTE && e.value < 7; }
  std::printf("%s: %zu scenes, %g BPM, at most %d notes in one. %d knob moves, %d notes with a chance (always played here)\n", pack->projects[slot].name.c_str(), s->order.size(), (double)s->p.tempo, most, knobs, chance);
  const auto a = play(*s, false, notes), b = play(*s, true, notes), c = play(*s, true, notes, true); int bad = 0;
  for (size_t i = 0; i < a.size(); i++) { const bool ok = std::fabs(a[i] - b[i]) < 0.5 || std::max(a[i], b[i]) < -70 || knobs, ok2 = std::fabs(a[i] - c[i]) < 0.5 || std::max(a[i], c[i]) < -70; bad += !ok || !ok2; std::printf("%s scene %d: %.2f dB, from notes %.2f dB, with the knob moves %.2f dB\n", ok && ok2 ? "ok  " : "FAIL", s->order[i] + 1, a[i], b[i], c[i]); }
  { double apart = 0, off = 0; int slots = 0;
    for (size_t k = 0; k < std::min<size_t>(3, s->order.size()); k++) { const int sc = s->order[k]; auto q = withMoves(*s, sc); std::vector<std::vector<N>> nn(16); nn[sc] = sceneNotes(*q, sc); for (const N& n : nn[sc]) slots += n.slot >= 0;
      const double x = play(*q, false, nn)[0], y = play(*q, true, nn)[0], z = play(*q, true, nn, true)[0]; off = std::max(off, std::fabs(x - z)); apart = std::max(apart, std::fabs(x - y)); }
    const bool ok = off < 0.5 && apart > 0.5; bad += !ok; std::printf("%s made-up knob moves: at most %.2f dB off with the Scene knob, %.2f dB without (%d hits with another sample)\n", ok ? "ok  " : "FAIL", off, apart, slots); }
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
