// Loads the module through Schwung's own chain host, as a slot on the Move does.
// chain_check <modules folder with chain/dsp.so and sound_generators/circuitgm/> <pack number> <contract.json out>
#include <dlfcn.h>
#include <unistd.h>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
extern "C" {
#include "../schwung_api.h"
}
static double beats = -1; static double hostBeats() { return beats < 0 ? -1 : std::floor(beats * 24) / 24; } static float hostBpm() { return 120; } static void hostLog(const char* s) { if (std::strstr(s, "rror") || std::strstr(s, "ail")) std::printf("log: %s\n", s); }
static int bad = 0; static void check(bool ok, const std::string& w) { std::printf("%s %s\n", ok ? "ok  " : "FAIL", w.c_str()); bad += !ok; }
int main(int argc, char** argv) {
  if (argc < 4) return 2; const std::string dir = std::string(argv[1]) + "/chain"; void* h = dlopen((dir + "/dsp.so").c_str(), RTLD_NOW | RTLD_LOCAL); if (!h) { std::puts(dlerror()); return 2; }
  auto init = (plugin_api_v2_t* (*)(const host_api_v1_t*))dlsym(h, "move_plugin_init_v2"); static host_api_v1_t host{}; host.api_version = 1; host.sample_rate = 44100; host.frames_per_block = 128; host.get_bpm = hostBpm; host.get_beat_position = hostBeats; host.log = hostLog;
  plugin_api_v2_t* a = init(&host); static char b[70000]; int16_t o[256];
  auto get = [&](void* m, const char* k) { const int n = a->get_param(m, k, b, 65536); return n < 0 ? std::string("<none>") : std::string(b, (size_t)n); };
  auto run = [&](void* m, double s, bool rest = false) { double q = 0; const int n = (int)(s * 44100 / 128); for (int i = 0; i < n; i++) { a->render_block(m, o, 128); if (beats >= 0) beats += 128 / 44100.0 * 2; for (int16_t v : o) q += double(v) * v; if (rest && i % 8 == 0) usleep(5000); } return std::sqrt(q / (n * 256.0)); };
  void* m = a->create_instance(dir.c_str(), nullptr); a->set_param(m, "synth:module", "circuitgm"); run(m, 0.2, true);
  check(get(m, "synth_module") == "circuitgm", "the slot loads it (" + get(m, "synth_module") + ")"); std::printf("     error text: %s\n", get(m, "synth_error").c_str());
  const uint8_t on[3] = {0x90, 60, 100}, off[3] = {0x80, 60, 0}; a->on_midi(m, on, 3, 0); check(run(m, 0.5) > 100, "a pad sounds"); a->on_midi(m, off, 3, 0); run(m, 1);
  a->set_param(m, "synth:pack", argv[2]); run(m, 3, true); std::printf("     playing %s\n", get(m, "synth:project_name").c_str());
  beats = 0; check(run(m, 8) > 50, "the project plays through the chain, scene " + get(m, "synth:playing_scene")); beats = -1;
  a->set_param(m, "synth:t1_knob2", "33"); const std::string st = get(m, "synth:state"); void* m2 = a->create_instance(dir.c_str(), nullptr); a->set_param(m2, "synth:module", "circuitgm"); a->set_param(m2, "synth:state", st.c_str()); run(m2, 2, true); check(get(m2, "synth:state") == st, "a second slot takes the saved state " + st);
  FILE* f = fopen(argv[3], "w"); std::fprintf(f, "{\"chainParams\":%s,\"hierarchy\":%s}\n", get(m, "synth:chain_params").c_str(), get(m, "synth:ui_hierarchy").c_str()); fclose(f);
  a->set_param(m, "synth:module", ""); run(m, 0.1); a->destroy_instance(m); a->destroy_instance(m2); check(true, "unloads"); return bad ? 1 : 0;
}
