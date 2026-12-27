// Runs the built module the way Schwung does (128 frames at a time, 44.1 kHz) and checks it.
// module_check <dsp.so> <folder with test packs, a "packs" folder inside> [speed]
#include <dlfcn.h>
#include <unistd.h>
#include <pthread.h>
#include <algorithm>
#include <ctime>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>
extern "C" {
#include "../schwung_api.h"
}
// Everything the audio thread must not do goes through these.
static thread_local bool onAudio = false; static volatile long sins = 0; static const char* volatile sin_ = "";
#define SIN(n) do { if (onAudio) { __sync_fetch_and_add(&sins, 1); sin_ = n; } } while (0)
extern "C" {
void* __libc_malloc(size_t); void __libc_free(void*); void* __libc_calloc(size_t, size_t); void* __libc_realloc(void*, size_t);
void* malloc(size_t n) { SIN("malloc"); return __libc_malloc(n); }
void free(void* p) { if (p) SIN("free"); __libc_free(p); }
void* calloc(size_t a, size_t b) { SIN("calloc"); return __libc_calloc(a, b); }
void* realloc(void* p, size_t n) { SIN("realloc"); return __libc_realloc(p, n); }
#define NEXT(f) static auto real = (decltype(&f))dlsym(RTLD_NEXT, #f)
int pthread_mutex_lock(pthread_mutex_t* m) { NEXT(pthread_mutex_lock); SIN("mutex"); return real(m); }
FILE* fopen(const char* a, const char* b) { NEXT(fopen); SIN("fopen"); return real(a, b); }
int usleep(useconds_t u) { NEXT(usleep); SIN("usleep"); return real(u); }
}
// This thread's own processor time, so that other programs do not count.
static double cpu() { timespec t; clock_gettime(CLOCK_THREAD_CPUTIME_ID, &t); return t.tv_sec * 1e6 + t.tv_nsec / 1e3; }
static double beats = -1, bpm = 120; static int bad = 0;
static double hostBeats() { return beats < 0 ? -1 : std::floor(beats * 24) / 24; }      // Schwung's is as coarse as MIDI clock
static float hostBpm() { return (float)bpm; }
static void hostLog(const char* s) { std::printf("log: %s\n", s); }
static void check(bool ok, const std::string& what) { std::printf("%s %s\n", ok ? "ok  " : "FAIL", what.c_str()); std::fflush(stdout); bad += !ok; }
struct Mod {
  plugin_api_v2_t* a; void* m; std::vector<int16_t> got; std::vector<float> us; float peak = 0;
  explicit Mod(plugin_api_v2_t* api, const char* dir) : a(api), m(api->create_instance(dir, nullptr)) {}
  ~Mod() { if (m) a->destroy_instance(m); }
  void set(const char* k, const std::string& v) { onAudio = true; a->set_param(m, k, v.c_str()); onAudio = false; }
  std::string get(const char* k) { static char b[70000]; onAudio = true; const int n = a->get_param(m, k, b, 65536); onAudio = false; return n < 0 ? "<none>" : std::string(b, (size_t)n); }
  void midi(uint8_t s, uint8_t n, uint8_t v) { const uint8_t d[3] = {s, n, v}; onAudio = true; a->on_midi(m, d, 3, 0); onAudio = false; }
  float run(double secs, bool keep = false) {           // returns the loudness (RMS)
    int16_t b[256]; double sum = 0; const int blocks = (int)(secs * 44100 / 128);
    for (int i = 0; i < blocks; i++) {
      const double t0 = cpu(); onAudio = true; a->render_block(m, b, 128); onAudio = false;
      us.push_back((float)(cpu() - t0));
      if (beats >= 0) beats += 128 / 44100.0 * bpm / 60;
      for (const int16_t v : b) { sum += double(v) * v; peak = std::max(peak, std::fabs((float)v)); }
      if (keep) got.insert(got.end(), b, b + 256);
    }
    return (float)std::sqrt(sum / (blocks * 256.0));
  }
  void settle(double s = 3) { for (int i = 0; i < (int)(s * 20); i++) { usleep(50000); run(0.01); } }
  void timing(const char* what) { std::sort(us.begin(), us.end()); const size_t n = us.size(); std::printf("     %s: block median %.0f us, 99%% %.0f, 99.9%% %.0f, worst %.0f, peak %.0f (%zu blocks)\n", what, us[n / 2], us[n * 99 / 100], us[n * 999 / 1000], us[n - 1], peak, n); us.clear(); peak = 0; }
};
static int indexOf(const std::string& list, const std::string& name) { const size_t a = list.find(name); if (a == std::string::npos) return -1; const size_t b = list.rfind("\"index\":", a); return std::atoi(list.c_str() + b + 8); }
int main(int argc, char** argv) {
  if (argc < 3) return 2;
  void* h = dlopen(argv[1], RTLD_NOW | RTLD_LOCAL); if (!h) { std::puts(dlerror()); return 2; }
  auto init = (plugin_api_v2_t* (*)(const host_api_v1_t*))dlsym(h, "move_plugin_init_v2"); static host_api_v1_t host{}; host.api_version = 1; host.sample_rate = 44100; host.frames_per_block = 128; host.get_bpm = hostBpm; host.get_beat_position = hostBeats; host.log = hostLog;
  plugin_api_v2_t* api = init(&host); Mod m(api, argv[2]); if (!m.m) { std::puts("no instance"); return 2; }
  const double wait = argc > 3 ? std::atof(argv[3]) : 1.5;
  // built-in sounds, played by hand
  check(m.run(0.3) < 1, "silent while nothing plays"); m.midi(0x90, 60, 100); check(m.run(0.5) > 100, "a note on the selected track sounds"); m.midi(0x80, 60, 0); m.run(1);
  m.set("pads", "2"); m.midi(0x90, 36, 120); check(m.run(0.3) > 30, "pads: first pad plays drum 1"); m.midi(0x80, 36, 0); m.set("pads", "0"); m.run(2);
  const std::string packs = m.get("pack_list"); std::printf("     packs %s\n", packs.c_str());
  int n = 0; for (size_t p = 0; (p = packs.find("\"index\"", p)) != std::string::npos; p++) n++;
  for (int i = 1; i < n; i++) {
    m.set("pack", std::to_string(i)); m.settle(wait); check(std::atoi(m.get("pack").c_str()) == i || m.get("message") != "", "pack " + std::to_string(i) + " chosen: " + m.get("project_name") + " / " + m.get("message"));
    const int songs = std::atoi(m.get("project_count").c_str()); if (m.get("message") != "") { beats = 0; m.run(1); beats = -1; continue; }
    m.us.clear(); m.peak = 0;
    for (int s = 0; s < std::min(songs, 3); s++) { m.set("project", std::to_string(s)); m.settle(wait); const std::string name = m.get("project_name"); m.us.clear(); beats = 0; bpm = 124; const float r = m.run(12); check(r > 50, "plays with Move: " + name + ", scene " + m.get("playing_scene") + ", RMS " + std::to_string((int)r)); beats = -1; m.run(4); const float q = m.run(0.5); check(q < 60, "stops with Move (RMS " + std::to_string((int)q) + ")"); m.timing("playing"); }
  }
  // Grid FX, on the first Rhythm pack that has some
  for (int i = 1; i < n; i++) {
    m.set("pack", std::to_string(i)); m.settle(wait); if (m.get("ui_hierarchy").find("\"grid\"") == std::string::npos) continue;
    const std::string cp = m.get("chain_params"); auto has = [&](int g) { return cp.find("\"grid" + std::to_string(g) + "\"") != std::string::npos; }; beats = 0; m.run(4); m.us.clear(); bool fine = true;
    for (int g = 1; g <= 16; g++) if (has(g)) { m.set(("grid" + std::to_string(g)).c_str(), "1"); fine = fine && m.get(("grid" + std::to_string(g)).c_str()) == "1" && m.run(1) > 1; }
    int on = 0; for (int g = 1; g <= 16; g++) on += has(g) && m.get(("grid" + std::to_string(g)).c_str()) == "1"; check(fine && on >= 1 && on <= 7, "Grid FX play, one of each type (" + std::to_string(on) + " on)"); m.run(4); m.timing("with Grid FX"); beats = -1; m.run(1); break;
  }
  // state: comes back the same in a second instance
  m.set("pack", std::to_string(std::max(1, n - 2))); m.settle(wait); m.set("t1_knob1", "90"); m.set("level2", "-6"); m.set("mute3", "1"); m.set("filter", "50"); m.set("scene", "2"); m.run(0.1); const std::string st = m.get("state");
  { Mod o(api, argv[2]); o.set("state", st); o.settle(wait); const std::string back = o.get("state"); check(back == st, "state survives " + st + (back == st ? "" : " got " + back)); check(o.get("project_name") == m.get("project_name") && o.get("t1_knob1") == "90", "same song and knobs after loading the state"); }
  { Mod o(api, argv[2]); o.set("state", "{\"v\":1,\"pack\":\"/nowhere/Gone.circuittrackspack\",\"project\":3}"); o.settle(wait); check(o.get("state").find("Gone") != std::string::npos && o.get("message").find("not found") != std::string::npos, "a missing pack is reported and remembered: " + o.get("message")); }
  { Mod o(api, argv[2]); for (const char* s : {"", "{", "{\"pack\":", "{\"pack\":\"\\", "nonsense", "{\"project\":99999,\"volume\":\"x\",\"t1_knob1\":1e30}"}) o.set("state", s); o.settle(0.3); check(true, "broken states do no harm"); }
  // changing songs quickly while playing, everything moving
  beats = 0; srand(1); m.us.clear();
  for (int i = 0; i < 400; i++) { char k[24], v[16]; if (i % 8 == 0) m.set("pack", std::to_string(rand() % n)); if (i % 3 == 0) m.set("project", std::to_string(rand() % 8)); std::snprintf(k, sizeof k, "t%d_knob%d", 1 + rand() % 8, 1 + rand() % 8); std::snprintf(v, sizeof v, "%d", rand() % 128); m.set(k, v); m.midi(0x90, uint8_t(rand() % 128), uint8_t(rand() % 128)); m.get("state"); m.get("chain_params"); m.run(0.03); if (i % 10 == 0) beats = rand() % 200; usleep(5000); }
  m.timing("everything at once"); check(true, "400 quick changes while playing"); beats = -1;
  const std::string cp = m.get("chain_params"), ui = m.get("ui_hierarchy"); if (const char* d = getenv("DUMP")) { FILE* f = fopen(d, "w"); std::fprintf(f, "{\"chain_params\":%s,\"ui_hierarchy\":%s,\"pack_list\":%s}\n", cp.c_str(), ui.c_str(), m.get("pack_list").c_str()); fclose(f); }
  check(sins == 0, "audio thread never allocates, locks, opens files or sleeps (" + std::to_string(sins) + " " + sin_ + ")");
  std::printf("%s\n", bad ? "FAILED" : "all passed"); return bad ? 1 : 0;
}
