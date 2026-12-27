// Plays a pack's project to a file of 32-bit floats (stereo, 48 kHz), or a WAV:
// render <pack> <project from 0> <seconds> <out.f32|out.wav> [param=value[@seconds] ...] [lead=seconds] [stop=seconds] [at=ppq]
#include "../core/engine.hpp"
#include <chrono>
#include <cstdio>
#include <cstring>
#include <cstdlib>
using namespace cvst;
int main(int argc, char** argv) {
  auto k = readPackFile(argv[1]); auto s = makeSong(k, std::atoi(argv[2]), 48000); const int N = int(48000 * std::atof(argv[3]));
  static Engine e; e.everyHit = true; e.prepare(48000); double lead = 0, stop = 1e9, at = 0; struct Later { double sec; int p; float v; }; std::vector<Later> later;
  for (int i = 5; i < argc; i++) { char* q = std::strchr(argv[i], '='); if (!q) continue; const std::string n(argv[i], q); const float v = (float)std::atof(q + 1); if (n == "lead") lead = v; else if (n == "stop") stop = v; else if (n == "at") at = v; else for (int p = 0; p < PR_COUNT; p++) if (paramInfo(p).symbol == n) { if (const char* w = std::strchr(q, '@')) later.push_back({std::atof(w + 1), p, v}); else e.setParam(p, v); } }
  e.offer(s.get()); const int BL = std::getenv("BLOCK") ? std::atoi(std::getenv("BLOCK")) : 256; std::vector<float> out(2 * N), l(512), r(512); Transport t; t.valid = true; t.bpm = s->p.tempo;
  const auto t0 = std::chrono::steady_clock::now(); double worst = 0;
  for (int i = 0; i < N; i += BL) { const int n = std::min(BL, N - i); const double sec = i / 48000.0; for (Later& x : later) if (x.sec >= 0 && sec >= x.sec) { e.setParam(x.p, x.v); x.sec = -1; } t.playing = sec >= lead && sec < stop; t.ppq = at + (sec - lead) * t.bpm / 60;
    const auto a = std::chrono::steady_clock::now(); e.process(l.data(), r.data(), n, t, nullptr, 0); worst = std::max(worst, std::chrono::duration<double>(std::chrono::steady_clock::now() - a).count()); for (int j = 0; j < n; j++) { out[2 * (i + j)] = l[j]; out[2 * (i + j) + 1] = r[j]; } }
  const double took = std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count();
  std::printf("%s | %s | %.1f s in %.2f s (%.1f%% of a core), slowest %d-sample block %.2f ms\n", k->name.c_str(), s->p.name.c_str(), N / 48000.0, took, 100 * took / (N / 48000.0), BL, worst * 1000);
  FILE* f = std::fopen(argv[4], "wb"); if (std::strstr(argv[4], ".wav")) { uint32_t h[11] = {0x46464952, 36u + N * 8u, 0x45564157, 0x20746d66, 16, 0x00020003, 48000, 48000 * 8, 0x00200008, 0x61746164, N * 8u}; std::fwrite(h, 4, 11, f); }
  std::fwrite(out.data(), 8, N, f); std::fclose(f);
}
