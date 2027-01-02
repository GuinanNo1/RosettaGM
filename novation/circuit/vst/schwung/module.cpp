// TraxMOVE for Schwung (Ableton Move): plays Circuit Tracks and Circuit Rhythm packs in a Schwung slot,
// with TraxVST's engine. Rules of the house: nothing on the audio thread may read files, allocate, free,
// lock or take long. So a worker thread reads packs and makes everything a song needs; finished things are
// handed over as pointers and thrown away by the worker a while after they were replaced.
#include <pthread.h>
#include <sched.h>
#include <unistd.h>
#include <dirent.h>
#include <sys/stat.h>
#include <algorithm>
#include <atomic>
#include <chrono>
#include <cstdarg>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#if defined(__SSE2__)
#include <xmmintrin.h>
#endif
#include "../core/engine.hpp"
#include "../core/names.hpp"
extern "C" {
#include "schwung_api.h"
}
using namespace cvst;

namespace {
constexpr float SR = 44100; constexpr int PATHS = 256, MAX_PACKS = 100;
const char* const PACK_DIR = "/data/UserData/UserLibrary/Circuit Packs";
const host_api_v1_t* g_host = nullptr;

std::string quoted(const std::string& s) { std::string o = "\""; for (const char c : s) { if (c == '"' || c == '\\') o += '\\'; o += (uint8_t)c >= 32 && (uint8_t)c != 127 ? c : ' '; } return o + "\""; }
std::string fmt(const char* f, ...) { char b[400]; va_list a; va_start(a, f); std::vsnprintf(b, sizeof b, f, a); va_end(a); return b; }
std::string baseName(const std::string& p) { const size_t a = p.find_last_of('/') + 1, b = p.find_last_of('.'); return p.substr(a, b == std::string::npos || b < a ? std::string::npos : b - a); }

// ------------------------------------------------------------------ parameters
// The engine's own, plus how the pads play. Track knobs are shown as 0-127 positions; the engine keeps them as
// moves away from what the project recorded.
enum { X_PADS = PR_COUNT, X_PACK, X_PROJECT, X_COUNT };
struct Keys { std::string key[X_COUNT]; Keys() { for (int i = 0; i < PR_COUNT; i++) key[i] = paramInfo(i).symbol; key[X_PADS] = "pads"; key[X_PACK] = "pack"; key[X_PROJECT] = "project"; } };
const Keys& keys() { static const Keys k; return k; }              // first used off the audio thread
bool shown(int i) { return i != PR_PACK && i != PR_PROJECT && i != PR_KEYS && i != PR_LINK && i < PR_COUNT; }
int find(const char* s) { const Keys& k = keys(); for (int i = X_COUNT - 1; i >= 0; i--) if (i != PR_PACK && i != PR_PROJECT && k.key[i] == s) return i; return -1; }
bool isKnob(int i) { return i >= PR_KNOB && i < PR_SOUND; }

// What the screens show: made by the worker, only read by the audio thread.
struct Info {
  std::vector<std::string> paths; std::string packList = "[]", params, pages, message; int pack = -1;   // paths[0] is the built-in one ("")
  std::vector<int> slots; std::vector<std::string> names; int project = 0;      // the pack's projects with something in them
  std::shared_ptr<const Song> song;
};
struct Want { char path[PATHS]; int slot; unsigned serial; };       // slot -1: the pack's first song

struct Module {
  Engine e; std::string dir;
  std::atomic<const Info*> info{nullptr};
  // Requests from the audio thread: written in turn, the newest one counts.
  Want ring[16] = {}; std::atomic<unsigned> asked{0}; unsigned done = 0;
  std::atomic<unsigned> ready{0};                       // the request that is playing now
  int pads = 0; float l[256], r[256]; MidiEvent ev[128]; uint32_t evs = 0;
  double beat = -1; bool playing = false;
  pthread_t thread{}; bool threaded = false; std::atomic<bool> quit{false};
  // the worker's own
  std::vector<std::shared_ptr<const Song>> alive; std::vector<std::pair<const Info*, int64_t>> old; std::shared_ptr<const Pack> pack; std::string packPath = "?"; int64_t nextScan = 0; std::vector<std::string> paths;

  const Want& want() const { return ring[asked.load(std::memory_order_acquire) & 15]; }
  void ask(const char* path, int slot) {
    const unsigned n = asked.load(std::memory_order_relaxed) + 1; Want& w = ring[n & 15];
    std::snprintf(w.path, sizeof w.path, "%s", path); w.slot = slot; w.serial = n; asked.store(n, std::memory_order_release);
  }
  void newSong() {                                      // what was turned on the last song stays with it
    for (int i = PR_KNOB; i < PR_TRACK; i++) e.setParam(i, 0);
    for (int i = PR_GRID; i < PR_GRID + 16; i++) e.setParam(i, 0);
    e.setParam(PR_SCENE, 0);
  }
  void start(); void run(); void step(); void scan(); void load(const Want& w); void publish(Info* n);
};
int64_t nowMs() { return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now().time_since_epoch()).count(); }

// ------------------------------------------------------------------ the worker
void* workerMain(void* p) {
  // Never at the audio thread's priority, and not on its core.
  sched_param sp{}; sched_setscheduler(0, SCHED_OTHER, &sp);
  cpu_set_t c; CPU_ZERO(&c); for (int i = 0; i < 3; i++) CPU_SET(i, &c); sched_setaffinity(0, sizeof c, &c);
  ((Module*)p)->run(); return nullptr;
}
void Module::start() { threaded = pthread_create(&thread, nullptr, workerMain, this) == 0; }
void Module::run() {
  while (!quit) {
    try { step(); } catch (const std::exception& x) { if (g_host && g_host->log) g_host->log(x.what()); } catch (...) {}
    usleep(4000);
  }
}
void Module::publish(Info* n) { const Info* o = info.exchange(n, std::memory_order_acq_rel); if (o) old.push_back({o, nowMs() + 2000}); }
void Module::scan() {
  std::vector<std::string> f;
  for (const std::string& d : {std::string(PACK_DIR), dir + "/packs"}) if (DIR* h = opendir(d.c_str())) {
    while (const dirent* x = readdir(h)) { const std::string p = d + "/" + x->d_name; if (x->d_name[0] != '.' && packExtension(p) && p.size() < PATHS) f.push_back(p); }
    closedir(h);
  }
  auto low = [](std::string s) { s = baseName(s); for (char& c : s) c = (char)std::tolower((uint8_t)c); return s; };
  std::sort(f.begin(), f.end(), [&](auto& a, auto& b) { const auto x = low(a), y = low(b); return x == y ? a < b : x < y; });
  if (f.size() > MAX_PACKS) f.resize(MAX_PACKS);
  f.insert(f.begin(), ""); paths = f;
}
std::string paramList(const Song& s) {
  const Project& p = s.p; std::string o = "[";
  auto add = [&](const std::string& t) { if (o.size() > 1) o += ","; o += t; };
  add("{\"key\":\"play\",\"name\":\"Play\",\"type\":\"enum\",\"options\":[\"Off\",\"Move\",\"Free\"],\"default\":1}");
  std::string sc = "\"Song\""; for (int i = 1; i <= 16; i++) sc += fmt(",\"%d\"", i);
  add("{\"key\":\"scene\",\"name\":\"Scene\",\"type\":\"enum\",\"options\":[" + sc + "],\"default\":0}");
  add("{\"key\":\"volume\",\"name\":\"Volume\",\"type\":\"float\",\"min\":-40,\"max\":12,\"step\":0.5,\"default\":0,\"unit\":\"dB\"}");
  add("{\"key\":\"filter\",\"name\":\"Filter\",\"type\":\"int\",\"min\":0,\"max\":127,\"default\":64}");
  add("{\"key\":\"reso\",\"name\":\"Reso\",\"type\":\"int\",\"min\":0,\"max\":127,\"default\":64}");
  add("{\"key\":\"reverb\",\"name\":\"Reverb\",\"type\":\"enum\",\"options\":[\"Off\",\"On\"],\"default\":1}");
  add("{\"key\":\"delay\",\"name\":\"Delay\",\"type\":\"enum\",\"options\":[\"Off\",\"On\"],\"default\":1}");
  std::string tr; for (int t = 0; t < 8; t++) tr += (t ? "," : "") + quoted(trackName(p, t));
  add("{\"key\":\"track\",\"name\":\"Track\",\"type\":\"enum\",\"options\":[" + tr + "],\"default\":0}");
  add("{\"key\":\"pads\",\"name\":\"Pads\",\"type\":\"enum\",\"options\":[\"Track\",\"Channel\",\"Drums\"],\"default\":0}");
  for (int t = 0; t < 8; t++) if (p.kind[t] != T_MIDI) add("{\"key\":" + quoted(keys().key[PR_MUTE + t]) + ",\"name\":" + quoted(trackName(p, t)) + ",\"type\":\"enum\",\"options\":[\"On\",\"Mute\"],\"default\":0}");
  for (int t = 0; t < 8; t++) if (p.kind[t] != T_MIDI) add("{\"key\":" + quoted(keys().key[PR_LEVEL + t]) + ",\"name\":" + quoted(trackName(p, t)) + ",\"type\":\"float\",\"min\":-40,\"max\":12,\"step\":0.5,\"default\":0,\"unit\":\"dB\"}");
  for (int t = 0; t < 8; t++) if (p.kind[t] != T_MIDI) add("{\"key\":" + quoted(keys().key[PR_SOUND + t]) + ",\"name\":" + quoted(trackName(p, t)) + ",\"type\":\"int\",\"min\":0,\"max\":" + std::to_string(p.kind[t] == T_SYNTH ? s.pack->patches.size() : s.pack->samples.size()) + ",\"default\":0}");
  for (int t = 0; t < 8; t++) for (int k = 0; k < knobCount(p, t); k++) add("{\"key\":" + quoted(keys().key[PR_KNOB + 8 * t + k]) + ",\"name\":" + quoted(knobName(s, t, k, 0)) + ",\"type\":\"int\",\"min\":0,\"max\":127}");
  if (p.rhythm) for (int i = 0; i < 16; i++) if (const std::string g = gridName(p.grid[i].data()); !g.empty()) add("{\"key\":" + quoted(keys().key[PR_GRID + i]) + ",\"name\":" + quoted(g) + ",\"type\":\"enum\",\"options\":[\"Off\",\"On\"],\"default\":0}");
  return o + "]";
}
std::string pageList(const Song& s) {
  const Project& p = s.p; std::string links = "{\"level\":\"main\",\"label\":\"Player\"},{\"level\":\"mutes\",\"label\":\"Mutes\"},{\"level\":\"levels\",\"label\":\"Levels\"}", levels;
  auto level = [&](const std::string& id, const std::string& name, const std::vector<std::string>& ks) { std::string k; for (auto& x : ks) k += (k.empty() ? "" : ",") + quoted(x); levels += ",\"" + id + "\":{\"name\":" + quoted(name) + ",\"knobs\":[" + k + "],\"params\":[" + k + "]}"; };
  auto row = [&](int base, bool all) { std::vector<std::string> v; for (int t = 0; t < 8; t++) if (all || p.kind[t] != T_MIDI) v.push_back(keys().key[base + t]); return v; };
  if (p.rhythm) { std::vector<std::string> v; for (int i = 0; i < 16; i++) if (p.grid[i][0] < G_TYPES) v.push_back(keys().key[PR_GRID + i]); if (!v.empty()) { level("grid", "Grid FX", v); links += ",{\"level\":\"grid\",\"label\":\"Grid FX\"}"; } }
  level("main", "Player", {"play", "scene", "volume", "filter", "reverb", "delay", "track", "pads", "reso"});
  level("mutes", "Mutes", row(PR_MUTE, false)); level("levels", "Levels", row(PR_LEVEL, false));
  for (int t = 0; t < 8; t++) if (p.kind[t] != T_MIDI) { std::vector<std::string> v; for (int k = 0; k < knobCount(p, t); k++) v.push_back(keys().key[PR_KNOB + 8 * t + k]); const std::string id = fmt("t%d", t + 1); level(id, trackName(p, t), v); links += ",{\"level\":\"" + id + "\",\"label\":" + quoted(trackName(p, t)) + "}"; }
  level("sounds", "Sounds", row(PR_SOUND, false)); links += ",{\"level\":\"sounds\",\"label\":\"Sounds\"},{\"level\":\"packs\",\"label\":\"Packs\"}";
  return "{\"levels\":{\"root\":{\"name\":\"TraxMOVE\",\"list_param\":\"project\",\"count_param\":\"project_count\",\"name_param\":\"project_name\",\"knobs\":[],\"params\":[" + links + "]}" + levels
    + ",\"packs\":{\"name\":\"Packs\",\"items_param\":\"pack_list\",\"select_param\":\"pack\",\"navigate_to\":\"root\"}}}";
}
void Module::load(const Want& w) {
  std::string message; std::shared_ptr<const Pack> p = pack; const std::string path = w.path;
  if (!p || path != packPath) {
    try { p = path.empty() ? readPack(BUILTIN_PACK, BUILTIN_PACK_SIZE, "") : readPackFile(path); packPath = path; }
    catch (const std::exception& x) { message = path.empty() || access(path.c_str(), R_OK) == 0 ? x.what() : "Pack not found: " + baseName(path); if (!p) { p = readPack(BUILTIN_PACK, BUILTIN_PACK_SIZE, ""); packPath = ""; } }
    pack = p;
  }
  int slot = w.slot; if (slot < 0 || slot >= (int)p->projects.size() || !p->projects[slot].present) slot = p->firstProject();
  auto s = makeSong(p, slot, SR);
  // The oscillator shapes the song starts with, so that its first notes sound right.
  int16_t none[8]; std::fill(none, none + 8, (int16_t)-1);
  for (int t = 0; t < 2; t++) if (s->p.kind[t] == T_SYNTH) { static int v[P_COUNT + MOD_SLOTS]; static float a[P_COUNT + MOD_SLOTS]; patchValues(s->p.patch[t].data(), none, v, a); for (int o = 0; o < 2; o++) e.synth(t).waves().make(waveKey(v, o)); }
  auto n = std::unique_ptr<Info>(new Info); n->paths = paths; n->message = message; n->song = s; n->params = paramList(*s); n->pages = pageList(*s);
  n->packList = "[";
  for (size_t i = 0; i < paths.size(); i++) { n->packList += fmt("%s{\"index\":%d,\"label\":", i ? "," : "", (int)i) + quoted(i ? baseName(paths[i]) : "Built-in sounds") + "}"; if (paths[i] == packPath) n->pack = (int)i; }
  n->packList += "]";
  for (int i = 0; i < (int)p->projects.size(); i++) if (p->projects[i].present && (p->projects[i].notes || i == slot)) { Project q; const bool ok = parseProject(*p, i, q); if (i == slot) n->project = (int)n->slots.size(); n->slots.push_back(i); n->names.push_back(fmt("%d ", i + 1) + strip(ok && !q.name.empty() ? q.name : p->projects[i].name) + (ok ? fmt(" %d bpm", q.tempo) : "")); }
  if (n->slots.empty()) { n->slots.push_back(0); n->names.push_back("No songs"); }
  alive.push_back(s); if (const Song* o = e.offer(s.get())) alive.erase(std::remove_if(alive.begin(), alive.end(), [&](auto& x) { return x.get() == o; }), alive.end());
  publish(n.release()); ready.store(w.serial, std::memory_order_release);
}
void Module::step() {
  for (int t = 0; t < 2; t++) e.synth(t).waves().work();
  while (const Song* s = e.retired()) alive.erase(std::remove_if(alive.begin(), alive.end(), [&](auto& a) { return a.get() == s; }), alive.end());
  const int64_t now = nowMs(); while (!old.empty() && old.front().second < now) { delete old.front().first; old.erase(old.begin()); }
  if (now >= nextScan) {                                // new packs turn up by themselves
    nextScan = now + 3000; const auto before = paths; scan();
    if (const Info* i = info.load()) if (paths != before) { auto n = new Info(*i); n->paths = paths; n->pack = -1; n->packList = "["; for (size_t k = 0; k < paths.size(); k++) { n->packList += fmt("%s{\"index\":%d,\"label\":", k ? "," : "", (int)k) + quoted(k ? baseName(paths[k]) : "Built-in sounds") + "}"; if (paths[k] == packPath) n->pack = (int)k; } n->packList += "]"; publish(n); }
  }
  const unsigned a = asked.load(std::memory_order_acquire); if (a == done) return;
  const Want w = ring[a & 15]; if (w.serial != a) return;             // overwritten while it was read: next time
  load(w); done = a;
}

// ------------------------------------------------------------------ what Schwung calls
void* create(const char* moduleDir, const char*) {
  try {
    keys(); auto* m = new Module; m->e.setParam(PR_PLAY, 1); m->dir = moduleDir ? moduleDir : ".";
    if (char* r = realpath(m->dir.c_str(), nullptr)) { m->dir = r; std::free(r); }                    // Schwung hands over ".../chain/../sound_generators/..."
    mkdir(PACK_DIR, 0775);   // so that there is somewhere to put packs
    for (int t = 0; t < 2; t++) m->e.synth(t).wavesInBackground();
    m->e.prepare(SR); m->scan(); m->nextScan = nowMs() + 3000; m->ask("", -1); m->step(); m->start();
    return m;
  } catch (...) { return nullptr; }
}
void destroy(void* p) {
  auto* m = (Module*)p; if (!m) return;
  m->quit = true; if (m->threaded) pthread_join(m->thread, nullptr);
  for (auto& o : m->old) delete o.first;
  delete m->info.load(); delete m;
}
void onMidi(void* p, const uint8_t* d, int len, int) {
  auto* m = (Module*)p; if (len < 2 || d[0] >= 0xf0 || m->evs >= 128) return;
  MidiEvent x{0, {d[0], d[1], len > 2 ? d[2] : (uint8_t)0}};
  if (m->pads == 2 && ((d[0] & 0xf0) == 0x90 || (d[0] & 0xf0) == 0x80)) {   // a Drum Rack's pads, from its first one: the sample tracks
    const Song* s = m->e.playingSong(); const bool rhythm = s && s->p.rhythm; static const uint8_t DR[4] = {60, 62, 64, 65}; const int n = d[1] - 36;
    if (n < 0 || n >= (rhythm ? 8 : 4)) return;
    x.d[0] = uint8_t((d[0] & 0xf0) | (rhythm ? n : 9)); x.d[1] = rhythm ? 60 : DR[n];
  }
  m->ev[m->evs++] = x;
}
int position(Module* m, const Info* i, int id) {        // a track knob, 0-127
  const int t = (id - PR_KNOB) / 8, k = (id - PR_KNOB) % 8; return clampv(savedKnob(*i->song, t, k, (int)m->e.param(PR_SOUND + t)) + (int)std::lround(m->e.param(id)), 0, 127);
}
// Reads "key":value pairs of the state this module wrote; no allocation, any order.
const char* field(const char* s, const char* key) { const size_t n = std::strlen(key); for (const char* a = std::strchr(s, '"'); a; a = std::strchr(a + 1, '"')) if (!std::strncmp(a + 1, key, n) && a[n + 1] == '"') { a += n + 2; while (*a == ' ' || *a == ':') a++; return a; } return nullptr; }
void setState(Module* m, const char* s) {
  char path[PATHS] = ""; if (const char* a = field(s, "pack")) if (*a++ == '"') { size_t n = 0; for (; *a && *a != '"' && n + 1 < sizeof path; a++) { if (*a == '\\' && a[1]) a++; path[n++] = *a; } path[n] = 0; }
  const char* a = field(s, "project");
  for (int i = 0; i < PR_COUNT; i++) if (shown(i)) { const char* v = field(s, keys().key[i].c_str()); m->e.setParam(i, v ? (float)std::atof(v) : i == PR_PLAY || i == PR_REVERB || i == PR_DELAY || i == PR_TRACK ? 1.f : i == PR_FILTER || i == PR_RESO ? 64.f : 0.f); }
  const char* q = field(s, "pads"); m->pads = q ? clampv(std::atoi(q), 0, 2) : 0; m->e.setParam(PR_KEYS, m->pads ? 1.f : 0.f);
  m->ask(path, a ? std::atoi(a) - 1 : -1);
}
struct Out { char* b; int n, at = 0; void put(const char* f, ...) { if (at >= n) return; va_list a; va_start(a, f); at += std::vsnprintf(b + at, (size_t)(n - at), f, a); va_end(a); } };
int getState(Module* m, char* buf, int n) {
  const Info* i = m->info.load(std::memory_order_acquire); const Want& w = m->want();     // what was asked for, even if its file has gone
  int slot = w.slot; if (slot < 0 && i && m->ready.load() == w.serial) slot = i->song->slot;
  Out o{buf, n}; o.put("{\"v\":1,\"pack\":\""); for (const char* c = w.path; *c; c++) o.put(*c == '"' || *c == '\\' ? "\\%c" : "%c", *c);
  o.put("\",\"project\":%d,\"pads\":%d", slot + 1, m->pads);
  for (int k = 0; k < PR_COUNT; k++) if (shown(k)) { const float v = m->e.param(k), d = k == PR_PLAY || k == PR_REVERB || k == PR_DELAY || k == PR_TRACK ? 1.f : k == PR_FILTER || k == PR_RESO ? 64.f : 0.f; if (v != d) o.put(",\"%s\":%g", keys().key[k].c_str(), (double)v); }
  o.put("}"); return o.at < n ? o.at : -1;
}
void setParam(void* p, const char* key, const char* val) {
  auto* m = (Module*)p; if (!key || !val) return;
  if (!std::strcmp(key, "state")) { setState(m, val); return; }
  if (!std::strcmp(key, "panic")) { m->e.panic(); return; }
  const int id = find(key); if (id < 0) return; const Info* i = m->info.load(std::memory_order_acquire); float v = (float)std::atof(val);
  if (!std::isfinite(v)) return;
  if (id == X_PACK) { const int n = (int)v; if (i && n >= 0 && n < (int)i->paths.size()) { m->newSong(); m->ask(i->paths[n].c_str(), -1); } return; }
  if (id == X_PROJECT) { const int n = (int)v; if (i && n >= 0 && n < (int)i->slots.size()) { m->newSong(); m->ask(m->want().path, i->slots[n]); } return; }
  if (id == X_PADS) { m->pads = clampv((int)v, 0, 2); m->e.setParam(PR_KEYS, m->pads ? 1.f : 0.f); m->e.panic(); return; }
  if (!shown(id)) return;
  if (isKnob(id)) { if (!i) return; const int t = (id - PR_KNOB) / 8; m->e.setParam(id, clampv(v, 0.f, 127.f) - savedKnob(*i->song, t, (id - PR_KNOB) % 8, (int)m->e.param(PR_SOUND + t))); return; }
  if (id == PR_TRACK) v += 1;
  if (id >= PR_GRID && v > 0.5f && i) for (int g = 0; g < 16; g++) if (PR_GRID + g != id && i->song->p.grid[g][0] == i->song->p.grid[id - PR_GRID][0]) m->e.setParam(PR_GRID + g, 0);     // one pad of each type
  const bool level = id >= PR_LEVEL && id < PR_LEVEL + 8, wide = id == PR_FILTER || id == PR_RESO || (id >= PR_SOUND && id < PR_MUTE);
  m->e.setParam(id, level || id == PR_VOLUME ? clampv(v, -40.f, 12.f) : clampv(v, 0.f, wide ? 128.f : id == PR_SCENE ? 16.f : id == PR_TRACK ? 8.f : id == PR_PLAY ? 2.f : 1.f));
}
int text(char* b, int n, const std::string& s) { if ((int)s.size() >= n) return -1; std::memcpy(b, s.c_str(), s.size() + 1); return (int)s.size(); }
int getParam(void* p, const char* key, char* b, int n) {
  auto* m = (Module*)p; if (!key || !b || n < 2) return -1; const Info* i = m->info.load(std::memory_order_acquire); if (!i) return -1;
  if (!std::strcmp(key, "state")) return getState(m, b, n);
  if (!std::strcmp(key, "chain_params")) return text(b, n, i->params);
  if (!std::strcmp(key, "ui_hierarchy")) return text(b, n, i->pages);
  if (!std::strcmp(key, "pack_list")) return text(b, n, i->packList);
  if (!std::strcmp(key, "project_count")) return std::snprintf(b, (size_t)n, "%d", (int)i->slots.size());
  if (!std::strcmp(key, "message")) return text(b, n, i->message);
  // The project being chosen, before it has loaded too.
  int at = i->project; if (m->ready.load(std::memory_order_acquire) != m->want().serial) for (size_t k = 0; k < i->slots.size(); k++) if (i->slots[k] == m->want().slot) at = (int)k;
  if (!std::strcmp(key, "project_name") || !std::strcmp(key, "preset_name")) return text(b, n, !i->message.empty() ? i->message : i->names[at]);
  if (!std::strcmp(key, "playing_scene")) return std::snprintf(b, (size_t)n, "%d", m->e.sceneNow.load() + 1);
  const int id = find(key); if (id < 0) return -1;
  if (id == X_PACK) return std::snprintf(b, (size_t)n, "%d", std::max(0, i->pack));
  if (id == X_PROJECT) return std::snprintf(b, (size_t)n, "%d", at);
  if (id == X_PADS) return std::snprintf(b, (size_t)n, "%d", m->pads);
  if (!shown(id)) return -1;
  if (isKnob(id)) return std::snprintf(b, (size_t)n, "%d", position(m, i, id));
  return std::snprintf(b, (size_t)n, "%g", (double)m->e.param(id) - (id == PR_TRACK ? 1 : 0));
}
int getError(void* p, char* b, int n) { const Info* i = ((Module*)p)->info.load(std::memory_order_acquire); return i && !i->message.empty() ? std::max(0, text(b, n, i->message)) : 0; }

// Tiny numbers are slow on some processors: treat them as nothing while we work.
struct Flush {
#if defined(__aarch64__)
  uint64_t was; Flush() { __asm__ volatile("mrs %0, fpcr" : "=r"(was)); __asm__ volatile("msr fpcr, %0" : : "r"(was | (1ull << 24))); } ~Flush() { __asm__ volatile("msr fpcr, %0" : : "r"(was)); }
#elif defined(__SSE2__)
  unsigned was; Flush() : was(_mm_getcsr()) { _mm_setcsr(was | 0x8040); } ~Flush() { _mm_setcsr(was); }
#else
  Flush() {} ~Flush() {}
#endif
};
void render(void* p, int16_t* out, int frames) {
  auto* m = (Module*)p; const Flush f;
  for (int at = 0; at < frames;) {
    const int n = std::min(256, frames - at); Transport t; t.bpm = g_host && g_host->get_bpm ? g_host->get_bpm() : 120; if (!(t.bpm >= 20 && t.bpm <= 400)) t.bpm = 120;
    // Move's clock is only seen a block at a time, so its position wobbles by a few milliseconds.
    // Run our own at Move's tempo and lean it gently towards Move's; a real jump is followed at once.
    double b = g_host && g_host->get_beat_position ? g_host->get_beat_position() : -1; if (b >= 0) b += at / (double)SR * t.bpm / 60;
    if (b < 0) m->beat = -1; else if (m->beat < 0 || std::fabs(b - m->beat) > 0.25) m->beat = b;
    else m->beat += (b + 0.5 / 24 - m->beat) * 0.02;      // it counts whole clock ticks, so it is half a tick behind on average
    t.valid = true; t.playing = b >= 0; t.ppq = std::max(0.0, m->beat); t.barBeats = 4;
    m->e.process(m->l, m->r, (uint32_t)n, t, m->ev, m->evs); m->evs = 0;
    if (m->beat >= 0) m->beat += n / (double)SR * t.bpm / 60;
    for (int i = 0; i < n; i++) { out[2 * (at + i)] = (int16_t)std::lrintf(clampv(m->l[i], -1.f, 1.f) * 32767.f); out[2 * (at + i) + 1] = (int16_t)std::lrintf(clampv(m->r[i], -1.f, 1.f) * 32767.f); }
    at += n;
  }
}
plugin_api_v2_t g_api = {2, create, destroy, onMidi, setParam, getParam, getError, render};
}
extern "C" __attribute__((visibility("default"))) plugin_api_v2_t* move_plugin_init_v2(const host_api_v1_t* host) { g_host = host; return &g_api; }
