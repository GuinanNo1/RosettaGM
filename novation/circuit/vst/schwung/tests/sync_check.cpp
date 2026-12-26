// The module following Move's coarse clock against the same song from the engine with a perfect one: scenes in the
// same order at the same time, and hits no further off than a clock tick. sync_check <dsp.so> <pack> [seconds]
// (the pack must be the only one in <folder of dsp.so>/packs)
#include <dlfcn.h>
#include <unistd.h>
#include <cstdio>
#include <cstring>
#include "../../core/engine.hpp"
extern "C" {
#include "../schwung_api.h"
}
using namespace cvst; static double beats = -1; static float bpm = 120; static int jit = 0;
static double hostBeats() { if (beats < 0) return -1; jit = jit * 1103515245 + 12345; const double late = ((jit >> 16) & 255) / 255.0 * 0.004 * bpm / 60; return std::max(0.0, std::floor((beats - late) * 24) / 24); }
static float hostBpm() { return bpm; }
int main(int argc, char** argv) {
  if (argc < 3) return 2; const double secs = argc > 3 ? std::atof(argv[3]) : 90; void* h = dlopen(argv[1], RTLD_NOW); if (!h) return 2;
  static host_api_v1_t host{}; host.api_version = 1; host.get_bpm = hostBpm; host.get_beat_position = hostBeats; auto* a = ((plugin_api_v2_t* (*)(const host_api_v1_t*))dlsym(h, "move_plugin_init_v2"))(&host);
  std::string dir = argv[1]; dir = dir.substr(0, dir.rfind('/')); void* m = a->create_instance(dir.c_str(), nullptr); static int16_t o[256]; char b[200];
  a->set_param(m, "pack", "1"); for (int i = 0; i < 60; i++) { usleep(20000); a->render_block(m, o, 128); }
  static Engine e; e.prepare(44100); auto pk = readPackFile(argv[2]); auto s = makeSong(pk, pk->firstProject(), 44100); e.offer(s.get()); float l[128], r[128]; bpm = (float)s->p.tempo; e.setParam(PR_PLAY, 1);
  Transport t; t.valid = true; t.bpm = bpm; for (int i = 0; i < 100; i++) e.process(l, r, 128, t, nullptr, 0);
  a->get_param(m, "project_name", b, 200); std::printf("%s | %s\n", b, s->p.name.c_str());
  beats = 0; t.playing = true; double sa = 0, sb = 0, worstEnv = 0; int scA = -9, scB = -9, late = 0, worst = 0; std::vector<double> ea, eb; std::string order; const int N = (int)(secs * 44100 / 128);
  std::vector<int> atA, atB;
  for (int i = 0; i < N; i++) {
    t.ppq = beats; a->render_block(m, o, 128); e.process(l, r, 128, t, nullptr, 0); beats += 128 / 44100.0 * bpm / 60;
    double x = 0, y = 0; for (int k = 0; k < 128; k++) { x += std::pow(o[2 * k] / 32767., 2); y += double(l[k]) * l[k]; } sa += x; sb += y; ea.push_back(x); eb.push_back(y);
    a->get_param(m, "playing_scene", b, 200); const int q = std::atoi(b), w = e.sceneNow.load() + 1;
    if (q != scA) { scA = q; atA.push_back(i); order += " " + std::to_string(q); } if (w != scB) { scB = w; atB.push_back(i); }
  }
  bool ok = atA.size() == atB.size(); for (size_t i = 0; ok && i < atA.size(); i++) worst = std::max(worst, std::abs(atA[i] - atB[i])); (void)late; (void)worstEnv;
  // loudness curves lined up: the best shift in blocks, and how alike they are there
  double best = -1; int at = 0; for (int d = -8; d <= 8; d++) { double xy = 0, xx = 0, yy = 0; for (int i = 8; i < N - 8; i++) { const double u = std::sqrt(ea[i + d]), v = std::sqrt(eb[i]); xy += u * v; xx += u * u; yy += v * v; } const double c = xy / std::sqrt(xx * yy); if (c > best) { best = c; at = d; } }
  std::printf("scenes:%s\n%zu scene changes, at most %.1f ms apart; level %.2f dB apart; loudness %.4f alike at a shift of %.1f ms\n", order.c_str(), atA.size(), worst * 2.9, 10 * std::log10(sa / sb), best, at * 2.9);
  a->destroy_instance(m); ok = ok && worst <= 8 && std::fabs(10 * std::log10(sa / sb)) < 0.3 && best > 0.97; std::puts(ok ? "all passed" : "FAILED"); return !ok;
}
