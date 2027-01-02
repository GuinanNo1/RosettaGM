#include "screen.hpp"
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include "names.hpp"

namespace cvst {
static std::string plain(std::string s) {               // one line of ordinary letters
  std::string o; for (char c : s) if ((uint8_t)c < 0x80) o += c >= 32 && c < 127 ? c : ' '; else if (((uint8_t)c & 0xc0) == 0xc0) o += '?';
  return strip(o);
}
static std::string packName(const Library::View& v) {
  if (v.file.empty()) return "Built-in sounds";
  std::string n = plain(v.song->pack->name); if (!n.empty()) return n;
  const size_t c = v.file.find_last_of("/\\"); n = c == std::string::npos ? v.file : v.file.substr(c + 1); return plain(n.substr(0, n.rfind('.')));
}
std::string Screen::folder() {
  if (const char* e = std::getenv("TRAXVST_SCREEN")) return e;
  for (const char* d : {"/dev/shm", "/tmp"}) { const std::string f = std::string(d) + "/traxvst-0.tmp"; if (FILE* t = std::fopen(f.c_str(), "wb")) { std::fclose(t); std::remove(f.c_str()); return d; } }
  return "";
}
std::string Screen::text(const Library::View& v, const Engine& e) {
  std::string o = "traxvst 1\n"; if (!v.song) return o + "live\nend\n";
  const Song& s = *v.song; const Project& p = s.p; auto line = [&](const std::string& k, const std::string& x) { o += k; o += ' '; o += x; o += '\n'; };
  auto num = [&](int i) { return (int)std::lround(e.param(i)); }; auto bits = [](auto f, int n) { std::string b; for (int i = 0; i < n; i++) b += f(i) ? '1' : '0'; return b; };
  line("kind", p.rhythm ? "rhythm" : "tracks"); line("pack", packName(v)); line("packs", std::to_string(v.folder.size()));
  line("project", std::to_string(s.slot + 1) + " " + plain(p.name)); line("tempo", std::to_string((int)p.tempo)); if (!v.message.empty()) line("message", plain(v.message));
  line("scenes", bits([&](int i) { return p.scene[i].used; }, 16));
  for (int t = 0; t < 8; t++) {
    const std::string n = std::to_string(t + 1); const int sound = num(PR_SOUND + t);
    line("track" + n, trackName(p, t)); line("sound" + n, plain(soundName(s, t, sound)));
    for (int k = 0; k < knobCount(p, t); k++) line("knob" + n + std::to_string(k + 1), std::to_string(savedKnob(s, t, k, sound)) + " " + plain(knobName(s, t, k, sound)));
  }
  o += "live\n";
  const bool run = e.running; const int t = clampv(num(PR_TRACK), 1, 8) - 1, want = clampv(num(PR_SCENE), 0, 16);
  int scene = run ? e.sceneNow.load() : -1; if (scene < 0 || scene > 16) scene = want ? want - 1 : s.order.empty() ? 0 : s.order[0];
  const Timeline& tl = want ? s.scene[want - 1] : s.song; int in = 0, bar = 0;
  if (run) for (auto& a : tl.starts) if (a.scene == scene) { in = (int)(e.sceneAt * a.len); bar = (a.tick + in) / (4 * PPQ) + 1; break; }
  // The pattern this track is playing, and where in it.
  const Chain& c = p.scene[scene].chain[t]; int ord[64], all = 0, k = c.start, step = -1; for (int i = c.start; i <= c.end; i++) all += stepOrder(p.pat[t][i], ord) * STEP_TICKS[p.pat[t][i].rate];
  if (run && all > 0) { int at = in % all; for (; k <= c.end; k++) { const int st = STEP_TICKS[p.pat[t][k].rate], n = stepOrder(p.pat[t][k], ord); if (at < n * st) { step = ord[at / st]; break; } at -= n * st; } if (k > c.end) k = c.end; }
  const Pattern& pt = p.pat[t][k]; const int page = step >= 0 ? step / 16 : pt.start / 16; std::string steps;
  for (int i = page * 16; i < page * 16 + 16; i++) steps += i < pt.start || i > pt.end ? '-' : pt.step[i].n ? 'x' : '.';
  line("run", run ? "1" : "0"); line("track", std::to_string(t + 1)); line("scene", std::to_string(scene < 16 ? scene + 1 : 0)); line("bar", std::to_string(bar));
  line("muted", bits([&](int i) { return e.mutedNow >> i & 1; }, 8)); line("pattern", std::to_string(k + 1)); line("page", std::to_string(page)); line("steps", steps);
  line("step", std::to_string(step >= 0 ? step % 16 + 1 : 0)); return o + "end\n";
}
void Screen::start() { if (thread_.joinable()) return; quit_ = false; thread_ = std::thread([this] { run(); }); }
void Screen::stop() { quit_ = true; if (thread_.joinable()) thread_.join(); }
void Screen::run() {
  std::string dir, file, last; Library::View v; unsigned seen = ~0u; int link = 0;
  while (!quit_) {
    const int want = clampv((int)std::lround(engine_.param(PR_LINK)), 0, 1000);
    if (want != link) { if (!file.empty()) std::remove(file.c_str()); file.clear(); last.clear(); link = want; if (link) { if (dir.empty()) dir = folder(); if (!dir.empty()) file = dir + "/traxvst-" + std::to_string(link) + ".txt"; } }
    if (!file.empty()) {
      if (seen != library_.version()) { seen = library_.version(); v = library_.view(); }
      std::string now = text(v, engine_);
      if (now != last) { const std::string part = file + ".part"; if (FILE* f = std::fopen(part.c_str(), "wb")) { const bool ok = std::fwrite(now.data(), 1, now.size(), f) == now.size(); if (std::fclose(f) == 0 && ok && std::rename(part.c_str(), file.c_str()) == 0) last = std::move(now); } }
    }
    std::this_thread::sleep_for(std::chrono::milliseconds(link ? 30 : 100));
  }
  if (!file.empty()) std::remove(file.c_str());
}
}
