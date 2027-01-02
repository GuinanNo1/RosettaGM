// TraxVST: the window. Black for a Circuit Tracks pack and grey for a Circuit Rhythm one, like
// TracksDECK and RhythmDECK (and the hardware). It reads the engine and the pack library directly
// and changes things only through the plugin's parameters and state, so a host can save and
// automate everything.
#include "DistrhoUI.hpp"
#include "DistrhoPluginUtils.hpp"
#include "plugin.hpp"
#include "../core/names.hpp"
#include <cmath>
#include <cstdio>
#include <cstring>
#include <functional>

START_NAMESPACE_DISTRHO
using namespace cvst;

class TraxUI : public UI {
  static constexpr float W = DISTRHO_UI_DEFAULT_WIDTH, H = DISTRHO_UI_DEFAULT_HEIGHT;
  struct Rect { float x, y, w, h; bool has(float px, float py) const { return px >= x && px < x + w && py >= y && py < y + h; } };
  struct Hot { Rect r; std::function<void()> click; int param = -1; float lo = 0, hi = 0, def = 0; float perPixel = 0; };   // param >= 0: a control to drag
  enum Tab { SONGS, SOUNDS };

  TraxVST* const plug_; float v_[PR_COUNT]; Library::View view_; unsigned seen_ = ~0u;
  std::vector<Hot> hots_; int drag_ = -1; float dragY_ = 0, dragV_ = 0; Hot dragHot_; uint32_t lastClick_ = 0; int lastParam_ = -1;
  Tab tab_ = SONGS; float scroll_[2] = {0, 0}; int rows_ = 0; float listH_ = 0; Rect list_{};
  float meter_[8] = {}, flash_[8] = {}, master_ = 0; uint32_t hits_[8] = {}; int octave_ = 3, keyNote_ = -1, keyChan_ = 0; bool keyDrag_ = false; float mx_ = -1, my_ = -1; bool moving_ = true; int litNote_ = -1;
  float grip_ = -1; double screen_ = 1; uint32_t gripClick_ = 0; bool gripOver_ = false;
  int kept_ = 100, still_ = 0; float fitWas_ = 0;
  float fit() const { return std::min(getWidth() / W, getHeight() / H); }                 // the whole picture, in the middle of any window
  float left() const { return (getWidth() - W * fit()) / 2; }
  float top() const { return (getHeight() - H * fit()) / 2; }
  int track() const { return clampv((int)std::lround(v_[PR_TRACK]) - 1, 0, 7); }
  bool rhythm() const { return view_.song && view_.song->p.rhythm; }

  // ---- colours
  struct Skin { Color panel, well, raised, text, dim, line, on, onText, accent; };
  static Color rgb(int c, float a = 1) { return Color(c >> 16 & 255, c >> 8 & 255, c & 255, a); }
  Skin skin() const {
    if (rhythm()) return {rgb(0x8a8e95), rgb(0x2b2e33), rgb(0x5d6168), rgb(0xffffff), rgb(0xc9ccd2), rgb(0x6e727a), rgb(0xffffff), rgb(0x17181a), rgb(0xffb347)};
    return {rgb(0x17181b), rgb(0x0c0d0f), rgb(0x2b2e34), rgb(0xf1f2f4), rgb(0xa3a8b1), rgb(0x3a3e46), rgb(0xffffff), rgb(0x17181a), rgb(0xffa630)};
  }
  Skin k_;

  // ---- drawing
  void box(const Rect& r, const Color& c, float rad = 4) { beginPath(); roundedRect(r.x, r.y, r.w, r.h, rad); fillColor(c); fill(); }
  void edge(const Rect& r, const Color& c, float w = 1, float rad = 4) { beginPath(); roundedRect(r.x + 0.5f, r.y + 0.5f, r.w - 1, r.h - 1, rad); strokeColor(c); strokeWidth(w); stroke(); }
  void say(float x, float y, const std::string& s, float size, const Color& c, int align = ALIGN_LEFT | ALIGN_MIDDLE, float maxW = 0) {
    if (s.empty()) return;
    fontSize(size); fillColor(c); textAlign(align); std::string t = s;
    if (maxW > 0) { Rectangle<float> b; auto wide = [&](const std::string& q) { return textBounds(0, 0, q.c_str(), nullptr, b); };
      if (wide(t) > maxW) { while (!t.empty() && wide(t + "…") > maxW) { do t.pop_back(); while (!t.empty() && ((uint8_t)t.back() & 0xc0) == 0xc0); while (!t.empty() && ((uint8_t)t.back() & 0x80)) t.pop_back(); } t += "…"; } }
    text(x, y, t.c_str(), nullptr);
  }
  bool over(const Rect& r) const { return r.has(mx_, my_) && drag_ < 0; }
  void button(const Rect& r, const std::string& s, bool on, std::function<void()> f, float size = 13, float rad = 4) {
    box(r, on ? k_.on : over(r) ? k_.line : k_.raised, rad); say(r.x + r.w / 2, r.y + r.h / 2 + 0.5f, s, size, on ? k_.onText : k_.text, ALIGN_CENTER | ALIGN_MIDDLE, r.w - 6);
    hots_.push_back({r, std::move(f)});
  }
  void arrow(const Rect& r, bool right, std::function<void()> f) {
    box(r, over(r) ? k_.line : k_.raised); const float x = r.x + r.w / 2, y = r.y + r.h / 2, d = right ? 5.f : -5.f; beginPath(); moveTo(x - d * 0.7f, y - 6); lineTo(x + d, y); lineTo(x - d * 0.7f, y + 6); closePath(); fillColor(k_.text); fill();
    hots_.push_back({r, std::move(f)});
  }
  void dial(float x, float y, float rad, float at, float centre) {                 // positions 0..1; centre < 0: none
    const float a0 = 0.75f * M_PI, sweep = 1.5f * M_PI; at = clampv(at, 0.f, 1.f);
    beginPath(); arc(x, y, rad, a0, a0 + sweep, CW); strokeColor(k_.line); strokeWidth(4); stroke();
    const float from = centre >= 0 ? centre : 0, lo = std::min(from, at), hi = std::max(from, at);
    if (hi - lo > 0.004f) { beginPath(); arc(x, y, rad, a0 + sweep * lo, a0 + sweep * hi, CW); strokeColor(k_.accent); strokeWidth(4); stroke(); }
    beginPath(); circle(x, y, rad - 5); fillColor(k_.raised); fill();
    const float a = a0 + sweep * at; beginPath(); moveTo(x + std::cos(a) * (rad - 14), y + std::sin(a) * (rad - 14)); lineTo(x + std::cos(a) * (rad - 6), y + std::sin(a) * (rad - 6)); strokeColor(k_.text); strokeWidth(2.5f); stroke();
  }
  void knobHot(const Rect& r, int param, float lo, float hi, float def, float px) { Hot h; h.r = r; h.param = param; h.lo = lo; h.hi = hi; h.def = def; h.perPixel = (hi - lo) / px; hots_.push_back(h); }

  // ---- what the song says
  static std::string fileName(const std::string& p) { const size_t c = p.find_last_of("/\\"); std::string n = c == std::string::npos ? p : p.substr(c + 1); const size_t d = n.rfind('.'); return d == std::string::npos ? n : n.substr(0, d); }
  int want(int t) const { return (int)std::lround(v_[PR_SOUND + t]); }
  std::string soundName(int t) const { return cvst::soundName(*view_.song, t, want(t)); }
  std::string trackName(int t) const { return cvst::trackName(view_.song->p, t); }
  int knobs(int t) const { return knobCount(view_.song->p, t); }
  int saved(int t, int k) const { return savedKnob(*view_.song, t, k, want(t)); }
  std::string knobName(int t, int k) const { return cvst::knobName(*view_.song, t, k, want(t)); }

  // ---- changing things
  void set(int p, float v) { v_[p] = v; editParameter((uint32_t)p, true); setParameterValue((uint32_t)p, v); editParameter((uint32_t)p, false); moving_ = true; }
  void choosePack(int d) {
    const int n = (int)view_.folder.size(); if (!n) { if (plug_) plug_->library.rescan(); return; }
    const int at = (int)std::lround(v_[PR_PACK]); set(PR_PACK, (float)(at <= 0 ? (d > 0 ? 1 : n) : (at - 1 + d + n) % n + 1)); set(PR_PROJECT, 0); newSong();
  }
  void gridOff() { for (int i = 0; i < 16; i++) if (v_[PR_GRID + i] != 0) set(PR_GRID + i, 0); }
  void newSong() { gridOff(); for (int t = 0; t < 8; t++) if (v_[PR_SOUND + t] != 0) set(PR_SOUND + t, 0); for (int i = 0; i < 64; i++) if (v_[PR_KNOB + i] != 0) set(PR_KNOB + i, 0); if (v_[PR_SCENE] != 0) set(PR_SCENE, 0); scroll_[0] = scroll_[1] = 0; }
  void browse() { DISTRHO_NAMESPACE::FileBrowserOptions o; o.title = "Open a Circuit Tracks or Circuit Rhythm pack"; if (!view_.folderPath.empty()) o.startDir = view_.folderPath.c_str(); openFileBrowser(o); }
  void openFile(const char* path) { setState("song", ""); setState("pack", (std::string("0|") + path).c_str()); set(PR_PACK, 0); set(PR_PROJECT, 0); newSong(); tab_ = SONGS; }

  // ---- the parts of the window
  void header() {
    box({0, 0, W, 54}, k_.well, 0); say(16, 21, "TraxVST", 19, rgb(0xf4f5f7)); say(16, 40, "0.4.6 for testing", 11, rgb(0xa3a8b1));
    button({128, 12, 92, 30}, "Open pack…", false, [this] { browse(); });
    arrow({226, 12, 28, 30}, false, [this] { choosePack(-1); }); arrow({258, 12, 28, 30}, true, [this] { choosePack(1); });
    const Pack& p = *view_.song->pack; const std::string name = view_.file.empty() ? "Built-in sounds" : p.name.empty() ? fileName(view_.file) : strip(p.name);
    say(298, 20, name, 15, rgb(0xf4f5f7), ALIGN_LEFT | ALIGN_MIDDLE, 230);
    const std::string kind = p.rhythm ? "Circuit Rhythm pack" : "Circuit Tracks pack"; const int at = (int)std::lround(v_[PR_PACK]);
    say(298, 39, at > 0 ? kind + ", " + std::to_string(at) + " of " + std::to_string(view_.folder.size()) + " in the folder" : kind, 11, rgb(0xa3a8b1), ALIGN_LEFT | ALIGN_MIDDLE, 230);
    struct Mode { const char* name; int value; float x, w; }; static const Mode M[4] = {{"Off", 0, 564, 30}, {"Project", 3, 596, 54}, {"Host", 1, 652, 36}, {"Free", 2, 690, 34}}; const int mode = (int)std::lround(v_[PR_PLAY]);
    say(537, 27, "Play", 12, rgb(0xa3a8b1)); for (const Mode& m : M) button({m.x, 12, m.w, 30}, m.name, mode == m.value, [this, i = m.value] { set(PR_PLAY, (float)i); });
    char b[32]; const bool run = plug_->engine.running; std::snprintf(b, sizeof b, "%.0f", mode != 1 || !run ? (double)view_.song->p.tempo : (double)plug_->engine.bpmNow.load()); say(745, 20, b, 15, rgb(0xf4f5f7), ALIGN_CENTER | ALIGN_MIDDLE); say(745, 39, "BPM", 11, rgb(0xa3a8b1), ALIGN_CENTER | ALIGN_MIDDLE);
    small(800, PR_FILTER, "Filter", 0, 127, 64, 0.5f, [](float v) { return std::string(std::fabs(v - 64) < 0.5f ? "Filter" : v < 64 ? "Low-pass" : "High-pass"); });
    button({834, 12, 40, 30}, "FX", v_[PR_REVERB] > 0.5f || v_[PR_DELAY] > 0.5f, [this] { const float on = v_[PR_REVERB] > 0.5f || v_[PR_DELAY] > 0.5f ? 0 : 1; set(PR_REVERB, on); set(PR_DELAY, on); });
    small(908, PR_VOLUME, "Volume", -40, 12, 0, -1, [](float v) { char q[24]; std::snprintf(q, sizeof q, v <= -39.9f ? "Off" : "%+.1f dB", (double)v); return std::string(std::fabs(v) < 0.05f ? "Volume" : q); });
    box({948, 12, 8, 30}, k_.raised, 2); const float m = clampv(1 + std::log10(std::max(1e-4f, master_)) / 2.f, 0.f, 1.f) * 30; box({948, 42 - m, 8, m}, master_ > 0.98f ? rgb(0xffffff) : k_.accent, 2);
  }
  void small(float x, int p, const char*, float lo, float hi, float def, float centre, std::function<std::string(float)> f) { dial(x, 22, 14, (v_[p] - lo) / (hi - lo), centre); say(x, 46, f(v_[p]), 11, rgb(0xa3a8b1), ALIGN_CENTER | ALIGN_MIDDLE); knobHot({x - 26, 4, 52, 48}, p, lo, hi, def, 180); }

  void songList() {
    const Rect all{10, 64, 206, H - 74}; box(all, k_.well); const Song& s = *view_.song; const Pack& p = *s.pack;
    button({16, 70, 96, 26}, "Projects", tab_ == SONGS, [this] { tab_ = SONGS; }); button({114, 70, 96, 26}, "Sounds", tab_ == SOUNDS, [this] { tab_ = SOUNDS; });
    list_ = {all.x + 4, 104, all.w - 8, all.y + all.h - 110}; struct Row { std::string text; bool on; std::function<void()> f; }; std::vector<Row> rows; const int t = track();
    if (tab_ == SONGS) {
      for (int i = 0; i < (int)p.projects.size(); i++) if (p.projects[i].notes) { const std::string n = strip(p.projects[i].name); rows.push_back({std::to_string(i + 1) + "  " + (n.empty() ? "Project" : n), i == s.slot, [this, i] { set(PR_PROJECT, (float)(i + 1)); gridOff(); if (v_[PR_SCENE] != 0) set(PR_SCENE, 0); }}); }
    } else {
      const int now = (int)std::lround(v_[PR_SOUND + t]); auto pick = [this, t](int n) { return [this, t, n] { set(PR_SOUND + t, (float)n); for (int k = 0; k < 8; k++) if (v_[PR_KNOB + t * 8 + k] != 0) set(PR_KNOB + t * 8 + k, 0); }; };
      if (s.p.kind[t] != T_MIDI) rows.push_back({"As saved", now == 0, pick(0)});
      if (s.p.kind[t] == T_SYNTH) for (int i = 0; i < (int)p.patches.size(); i++) { if (p.patches[i].present) rows.push_back({std::to_string(i + 1) + "  " + strip(p.patches[i].name), now == i + 1, pick(i + 1)}); }
      else if (s.p.kind[t] != T_MIDI) for (int i = 0; i < (int)p.samples.size(); i++) if (!p.samples[i].d.empty()) rows.push_back({std::to_string(i + 1) + "  " + strip(p.samples[i].name), now == i + 1, pick(i + 1)});
    }
    constexpr float R = 22; rows_ = (int)rows.size(); listH_ = rows_ * R; float& sc = scroll_[tab_]; sc = clampv(sc, 0.f, std::max(0.f, listH_ - list_.h));
    if (rows.empty()) say(all.x + 14, 122, tab_ == SONGS ? "No Projects in this pack." : "This track has no sound here.", 12, rgb(0xa3a8b1));
    save(); intersectScissor(list_.x, list_.y, list_.w, list_.h);
    for (int i = 0; i < rows_; i++) { const Rect r{list_.x, list_.y + i * R - sc, list_.w - 6, R - 1}; if (r.y + R < list_.y || r.y > list_.y + list_.h) continue;
      if (rows[i].on) box(r, k_.on, 3); else if (over(r) && list_.has(mx_, my_)) box(r, rgb(0x3a3e46), 3); say(r.x + 6, r.y + R / 2, rows[i].text, 12.5f, rows[i].on ? k_.onText : rgb(0xe6e8eb), ALIGN_LEFT | ALIGN_MIDDLE, r.w - 10);
      const float top = std::max(r.y, list_.y), bot = std::min(r.y + r.h, list_.y + list_.h); if (bot > top) hots_.push_back({{r.x, top, r.w, bot - top}, rows[i].f}); }
    restore();
    if (listH_ > list_.h) { const float h = std::max(24.f, list_.h * list_.h / listH_); box({list_.x + list_.w - 4, list_.y + (list_.h - h) * sc / (listH_ - list_.h), 4, h}, rgb(0x6e727a), 2); }
  }
  void tracks() {
    const float x0 = 226, w = (W - x0 - 10 - 7 * 6) / 8, y = 64, h = 214; const Song& s = *view_.song; const uint8_t muted = plug_->engine.mutedNow;
    for (int t = 0; t < 8; t++) {
      const Rect r{x0 + t * (w + 6), y, w, h}; const bool sel = t == track(), quiet = s.p.kind[t] == T_MIDI, off = muted >> t & 1; box(r, k_.well);
      Hot hot; hot.r = {r.x, r.y, r.w, 62}; hot.click = [this, t] { set(PR_TRACK, (float)(t + 1)); }; hots_.push_back(hot);
      box({r.x + 6, r.y + 8, 10, 10}, flash_[t] > 0.02f ? Color(k_.line, k_.accent, flash_[t]) : k_.line, 5);
      say(r.x + 22, r.y + 13, trackName(t), 13, quiet ? k_.dim : rgb(0xf4f5f7), ALIGN_LEFT | ALIGN_MIDDLE, w - 26);
      say(r.x + 6, r.y + 34, soundName(t), 11.5f, rgb(0xb9bdc5), ALIGN_LEFT | ALIGN_MIDDLE, w - 12);
      if (!quiet) {
        const float top = r.y + 56, len = 116, at = clampv((v_[PR_LEVEL + t] + 40) / 52, 0.f, 1.f), cx = r.x + w / 2 - 8;
        box({cx - 2, top, 4, len}, k_.line, 2); const float zero = top + len * (1 - 40 / 52.f); box({cx - 9, zero - 0.5f, 18, 1}, k_.dim, 0);
        const float m = clampv(1 + std::log10(std::max(1e-4f, meter_[t])) / 2.4f, 0.f, 1.f) * len; box({cx + 18, top, 7, len}, k_.raised, 2); if (m > 1) box({cx + 18, top + len - m, 7, m}, k_.accent, 2);
        box({cx - 13, top + len * (1 - at) - 6, 26, 12}, rgb(0xe6e8eb), 3); box({cx - 13, top + len * (1 - at) - 0.5f, 26, 1}, rgb(0x17181a), 0);
        knobHot({cx - 16, top - 8, 34, len + 16}, PR_LEVEL + t, -40, 12, 0, len);
        const bool own = v_[PR_MUTE + t] > 0.5f; button({r.x + 6, r.y + h - 32, w - 12, 25}, own ? "Muted" : off ? "Scene mute" : "Mute", own, [this, t] { set(PR_MUTE + t, v_[PR_MUTE + t] > 0.5f ? 0 : 1); }, 12);
      } else { say(r.x + w / 2, r.y + 110, "No sound", 12, k_.dim, ALIGN_CENTER | ALIGN_MIDDLE); say(r.x + w / 2, r.y + 126, "in the plugin", 12, k_.dim, ALIGN_CENTER | ALIGN_MIDDLE); }
      if (sel) edge(r, rgb(0xffffff), 2);
    }
  }
  void macros() {
    const float x0 = 226, y = 288, w = W - x0 - 10; box({x0, y, w, 118}, k_.well); const int t = track(), n = knobs(t);
    say(x0 + 12, y + 14, trackName(t) + ": " + soundName(t), 12.5f, rgb(0xf4f5f7), ALIGN_LEFT | ALIGN_MIDDLE, w - 160);
    bool moved = false; for (int k = 0; k < n; k++) moved |= std::fabs(v_[PR_KNOB + t * 8 + k]) >= 0.5f;
    if (moved) button({x0 + w - 108, y + 5, 100, 20}, "Back to saved", false, [this, t] { for (int k = 0; k < 8; k++) if (v_[PR_KNOB + t * 8 + k] != 0) set(PR_KNOB + t * 8 + k, 0); }, 11);
    if (!n) say(x0 + w / 2, y + 62, "MIDI tracks play other instruments, so they are silent here.", 13, k_.dim, ALIGN_CENTER | ALIGN_MIDDLE);
    for (int k = 0; k < n; k++) {
      const float cw = w / 8, x = x0 + cw * (k + 0.5f); const int p = PR_KNOB + t * 8 + k, base = saved(t, k); const float at = clampv(base + v_[p], 0.f, 127.f);
      dial(x, y + 54, 21, at / 127, base / 127.f); char b[16]; std::snprintf(b, sizeof b, "%d", (int)std::lround(at)); say(x, y + 54, b, 11, k_.text, ALIGN_CENTER | ALIGN_MIDDLE);
      say(x, y + 88, knobName(t, k), 11, rgb(0xd5d8dd), ALIGN_CENTER | ALIGN_MIDDLE, cw - 6); if (std::fabs(v_[p]) >= 0.5f) { std::snprintf(b, sizeof b, "saved %d", base); say(x, y + 103, b, 10, k_.dim, ALIGN_CENTER | ALIGN_MIDDLE); }
      knobHot({x - cw / 2, y + 26, cw, 70}, p, (float)-base, (float)(127 - base), 0, 180);
    }
  }
  void scenes() {
    const float x0 = 226, y = 416, w = W - x0 - 10; box({x0, y, w, 62}, k_.well); const int want = (int)std::lround(v_[PR_SCENE]), now = plug_->engine.sceneNow; const float at = plug_->engine.sceneAt; const Song& s = *view_.song;
    button({x0 + 8, y + 10, 62, 42}, "Project", want == 0, [this] { set(PR_SCENE, 0); }, 14); const float cw = (w - 86) / 16;
    for (int i = 0; i < 16; i++) { const Rect r{x0 + 78 + i * cw, y + 10, cw - 5, 42}; const bool used = s.p.scene[i].used;
      if (used) button(r, std::to_string(i + 1), want == i + 1, [this, i] { set(PR_SCENE, v_[PR_SCENE] == i + 1 ? 0.f : (float)(i + 1)); }, 14); else { edge(r, k_.line); say(r.x + r.w / 2, r.y + r.h / 2, std::to_string(i + 1), 12, k_.line, ALIGN_CENTER | ALIGN_MIDDLE); }
      if (now == i) { edge({r.x - 2, r.y - 2, r.w + 4, r.h + 4}, k_.accent, 2.5f, 5); box({r.x + 3, r.y + r.h - 7, (r.w - 6) * at, 4}, k_.accent, 2); } }
  }
  // The Rhythm's Grid FX, pads 17 to 32 there. A click turns one on or off; one of each type at a time.
  void gridFx() {
    const float x0 = 226, y = 488, w = W - x0 - 10, cw = (w - 86) / 8; const Project& p = view_.song->p; box({x0, y, w, 62}, k_.well);
    say(x0 + 39, y + 24, "Grid", 13, k_.text, ALIGN_CENTER | ALIGN_MIDDLE); say(x0 + 39, y + 40, "FX", 13, k_.text, ALIGN_CENTER | ALIGN_MIDDLE);
    for (int i = 0; i < 16; i++) {
      const Rect r{x0 + 78 + (i % 8) * cw, y + 6 + (i / 8) * 26.f, cw - 5, 24}; std::string name = gridName(p.grid[i].data()); for (const char* w : {"Beat ", "Auto "}) if (name.rfind(w, 0) == 0) name.erase(0, 5);     // so that the rate fits
      if (name.empty()) { edge(r, k_.line); continue; }
      button(r, name, v_[PR_GRID + i] > 0.5f, [this, i] { const bool on = v_[PR_GRID + i] < 0.5f; const auto& g = view_.song->p.grid; if (on) for (int j = 0; j < 16; j++) if (j != i && g[j][0] == g[i][0] && v_[PR_GRID + j] != 0) set(PR_GRID + j, 0); set(PR_GRID + i, on ? 1.f : 0.f); }, 10.5f);
    }
  }
  void keyboard() {
    const float x0 = 226, y = rhythm() ? 560 : 488, w = W - x0 - 10, h = H - y - 10; box({x0, y, w, h}, k_.well);
    say(x0 + 30, y + 14, "Octave", 11, k_.dim, ALIGN_CENTER | ALIGN_MIDDLE); arrow({x0 + 4, y + 26, 25, 34}, false, [this] { octave_ = std::max(0, octave_ - 1); }); arrow({x0 + 32, y + 26, 25, 34}, true, [this] { octave_ = std::min(6, octave_ + 1); });
    const bool ch = v_[PR_KEYS] > 0.5f; say(x0 + 30, y + 76, ch ? "By channel" : "This track", 10, k_.dim, ALIGN_CENTER | ALIGN_MIDDLE); hots_.push_back({{x0, y + 66, 62, 22}, [this] { set(PR_KEYS, v_[PR_KEYS] > 0.5f ? 0 : 1); }});
    kb_ = {x0 + 66, y + 6, w - 72, h - 12}; constexpr int N = 22; const float kw = kb_.w / N; static const int S[7] = {0, 2, 4, 5, 7, 9, 11}; const int down = keyNote_ >= 0 ? keyNote_ : litNote_;
    for (int i = 0; i < N; i++) { const int note = 12 * (octave_ + 1 + i / 7) + S[i % 7]; const Rect r{kb_.x + i * kw, kb_.y, kw - 1.5f, kb_.h}; box(r, note == down ? k_.accent : rgb(0xf1f2f4), 3); if (i % 7 == 0) say(r.x + r.w / 2, r.y + r.h - 9, "C" + std::to_string(octave_ + i / 7), 10, rgb(0x4a4e55), ALIGN_CENTER | ALIGN_MIDDLE); }
    for (int i = 0; i < N - 1; i++) { const int d = i % 7; if (d == 2 || d == 6) continue; const int note = 12 * (octave_ + 1 + i / 7) + S[d] + 1; box({kb_.x + (i + 1) * kw - kw * 0.3f, kb_.y, kw * 0.6f, kb_.h * 0.6f}, note == down ? k_.accent : rgb(0x17181a), 2); }
  }
  // ---- the corner that resizes the window: Logic has no resizing of its own for an Audio Unit
  static constexpr float SMALLEST = 0.7f, LARGEST = 2.5f;
  static Rect corner() { return {W - 16, H - 16, 16, 16}; }
  void grip() { strokeColor(gripOver_ || grip_ >= 0 ? k_.text : k_.dim); strokeWidth(1.5f); for (float d : {5.f, 9.f, 13.f}) { beginPath(); moveTo(W - 2 - d, H - 2); lineTo(W - 2, H - 2 - d); stroke(); } }
  void resizeTo(float size) { size = clampv(size, SMALLEST, LARGEST); setSize(uint(std::lround(W * size * screen_)), uint(std::lround(H * size * screen_))); }
  void keepSize(float size) { const int v = (int)std::lround(clampv(size, SMALLEST, LARGEST) * 100); if (plug_ && audioUnit() && v != kept_) { kept_ = v; setState("window", std::to_string(v).c_str()); } }   // other formats' hosts keep it themselves
  static bool audioUnit() { return std::strcmp(getPluginFormatName(), "AudioUnit") == 0; }
  void limits() { setGeometryConstraints(uint(W * SMALLEST * screen_), uint(H * SMALLEST * screen_), true, false); }
  Rect kb_{};
  int keyAt(float x, float y) const {
    if (!kb_.has(x, y)) return -1; static const int S[7] = {0, 2, 4, 5, 7, 9, 11}; const float kw = kb_.w / 22, p = (x - kb_.x) / kw; int i = clampv((int)p, 0, 21);
    if (y < kb_.y + kb_.h * 0.6f) { const int j = (int)std::floor(p - 0.7f); if (j >= 0 && j < 21 && p - 0.7f - j < 0.6f && j % 7 != 2 && j % 7 != 6) return 12 * (octave_ + 1 + j / 7) + S[j % 7] + 1; }
    return 12 * (octave_ + 1 + i / 7) + S[i % 7];
  }
  void playKey(int n) {
    if (n == keyNote_) return; if (keyNote_ >= 0) sendNote((uint8_t)keyChan_, (uint8_t)keyNote_, 0); keyNote_ = n; moving_ = true; if (n < 0) return;
    const int t = track(); keyChan_ = v_[PR_KEYS] < 0.5f ? 0 : rhythm() || t < 2 ? t : 9; if (keyChan_ == 9) { static const int D[4] = {60, 62, 64, 65}; if (t < 4) { keyNote_ = -1; return; } keyNote_ = D[t - 4]; } sendNote((uint8_t)keyChan_, (uint8_t)keyNote_, 100);
  }

public:
  TraxUI() : UI(DISTRHO_UI_DEFAULT_WIDTH, DISTRHO_UI_DEFAULT_HEIGHT), plug_(static_cast<TraxVST*>(getPluginInstancePointer())) {
    loadSharedResources(); screen_ = getScaleFactor(); limits(); const float size = plug_ && audioUnit() ? plug_->windowSize.load() : 1; kept_ = (int)std::lround(size * 100); if (screen_ != 1 || size != 1) resizeTo(size);
    for (int i = 0; i < PR_COUNT; i++) v_[i] = plug_ ? plug_->engine.param(i) : paramInfo(i).def;
    if (plug_) for (int t = 0; t < 8; t++) hits_[t] = plug_->engine.hits[t];
  }
protected:
  void parameterChanged(uint32_t i, float v) override { if (i < PR_COUNT && v_[i] != v) { v_[i] = v; moving_ = true; } }
  void stateChanged(const char*, const char*) override { moving_ = true; }
  void uiFileBrowserSelected(const char* f) override { if (f && *f) openFile(f); }
  void uiIdle() override {
    if (const double s = getScaleFactor(); s > 0 && s != screen_) { screen_ = s; limits(); moving_ = true; }        // moved to another screen
    if (const float f = fit(); f != fitWas_) { fitWas_ = f; still_ = 0; } else if (grip_ < 0 && ++still_ == 60) keepSize(float(f / screen_));     // the host resized it
    if (!plug_) return; Engine& e = plug_->engine; bool show = moving_ || e.running;
    if (plug_->library.version() != seen_) { seen_ = plug_->library.version(); view_ = plug_->library.view(); show = true; }
    for (int t = 0; t < 8; t++) {
      meter_[t] = std::max(e.peak[t].exchange(0), meter_[t] * 0.86f); if (meter_[t] < 1e-4f) meter_[t] = 0; const uint32_t h = e.hits[t]; if (h != hits_[t]) { hits_[t] = h; flash_[t] = 1; if (t == track()) litNote_ = e.lit[t]; } else flash_[t] *= 0.8f;
      if (flash_[t] < 0.02f) { flash_[t] = 0; if (t == track()) litNote_ = -1; } if (meter_[t] > 0 || flash_[t] > 0) show = true;
    }
    master_ = std::max(e.master.exchange(0), master_ * 0.86f); if (master_ < 1e-4f) master_ = 0; else show = true;
    if (show) { moving_ = false; repaint(); }
  }
  void onNanoDisplay() override {
    const float s = fit(); k_ = skin(); hots_.clear(); beginPath(); rect(0, 0, getWidth(), getHeight()); fillColor(k_.panel); fill(); save(); translate(left(), top()); scale(s, s); fontFace(NANOVG_DEJAVU_SANS_TTF);
    if (!plug_ || !view_.song) { say(W / 2, H / 2, plug_ ? "Loading…" : "This host keeps the window apart from the sound, so it can't be shown.", 15, k_.text, ALIGN_CENTER | ALIGN_MIDDLE); grip(); restore(); return; }
    songList(); tracks(); macros(); scenes(); if (rhythm()) gridFx(); keyboard(); header();
    if (!view_.message.empty()) { box({226, 58, W - 236, 26}, rgb(0xfff1cc)); say(236, 71, view_.message, 13, rgb(0x17181a), ALIGN_LEFT | ALIGN_MIDDLE, W - 260); }
    grip(); restore();
  }
  bool onMouse(const MouseEvent& ev) override {
    if (ev.button != 1) return false; const float s = fit(), x = (ev.pos.getX() - left()) / s, y = (ev.pos.getY() - top()) / s; mx_ = x; my_ = y; moving_ = true;
    if (!ev.press) { if (grip_ >= 0) { grip_ = -1; keepSize(float(fit() / screen_)); return true; } if (keyDrag_) { keyDrag_ = false; playKey(-1); return true; } if (drag_ >= 0) { editParameter((uint32_t)drag_, false); drag_ = -1; return true; } return false; }
    if (corner().has(x, y)) {                                                   // double-click: back to 100 %
      if (ev.time - gripClick_ < 350) { gripClick_ = 0; resizeTo(1); keepSize(1); return true; }
      gripClick_ = ev.time; grip_ = float(left() + W * s - ev.pos.getX()); return true;
    }
    if (!view_.message.empty() && Rect{226, 58, W - 236, 26}.has(x, y)) { view_.message.clear(); return true; }
    const int key = keyAt(x, y); if (key >= 0 && view_.song) { keyDrag_ = true; playKey(key); return true; }
    for (size_t i = hots_.size(); i-- > 0;) if (hots_[i].r.has(x, y)) {
      const Hot h = hots_[i]; if (h.param < 0) { if (h.click) h.click(); return true; }
      if (h.param == lastParam_ && ev.time - lastClick_ < 350) { lastParam_ = -1; set(h.param, h.def); return true; }   // double-click: back to normal
      lastParam_ = h.param; lastClick_ = ev.time; drag_ = h.param; dragHot_ = h; dragY_ = y; dragV_ = v_[h.param]; editParameter((uint32_t)drag_, true); return true;
    }
    return false;
  }
  bool onMotion(const MotionEvent& ev) override {
    const float s = fit(), x = (ev.pos.getX() - left()) / s, y = (ev.pos.getY() - top()) / s; mx_ = x; my_ = y; moving_ = true;
    if (grip_ >= 0) { resizeTo(float((ev.pos.getX() + grip_) / (W * screen_))); return true; }      // across only: the height follows
    if (const bool on = corner().has(x, y) && !keyDrag_ && drag_ < 0; on != gripOver_) { gripOver_ = on; setCursor(on ? kMouseCursorUpLeftDownRight : kMouseCursorArrow); }
    if (keyDrag_) { const int k = keyAt(x, y); if (k >= 0) playKey(k); return true; }
    if (drag_ >= 0) { const float fine = ev.mod & kModifierShift ? 0.2f : 1; dragV_ = clampv(dragV_ + (dragY_ - y) * dragHot_.perPixel * fine, dragHot_.lo, dragHot_.hi); dragY_ = y; const float v = drag_ >= PR_KNOB && drag_ < PR_SOUND ? std::round(dragV_) : dragV_; if (v != v_[drag_]) { v_[drag_] = v; setParameterValue((uint32_t)drag_, v); } return true; }
    return false;
  }
  bool onScroll(const ScrollEvent& ev) override {
    const float s = fit(), x = (ev.pos.getX() - left()) / s, y = (ev.pos.getY() - top()) / s; moving_ = true; if (list_.has(x, y)) { scroll_[tab_] -= (float)ev.delta.getY() * 24; return true; }
    for (size_t i = hots_.size(); i-- > 0;) if (hots_[i].param >= 0 && hots_[i].r.has(x, y)) { const Hot& h = hots_[i]; set(h.param, clampv(v_[h.param] + (float)ev.delta.getY() * (h.hi - h.lo) / 127, h.lo, h.hi)); return true; }
    return false;
  }
  DISTRHO_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(TraxUI)
};
UI* createUI() { return new TraxUI(); }
END_NAMESPACE_DISTRHO
