// The Rhythm's effects on their own, for tests/fx_check.mjs. Numbers are 32-bit floats.
//   fx_dump distortion <value>                                              < sound
//   fx_dump impulse <type> <decay> <damping> <rate>                         > left, then right
//   fx_dump reverb <type> <decay> <damping> <rate>            < mono        > left, then right
//   fx_dump delay <time> <sync> <feedback> <width> <ratio> <slew> <bpm> [new time]     < mono > left, then right (the new time after half)
//   fx_dump grid <bpm> <block> <rate> [type,values... | off=type] [at=sample ...]      < mono > left, then right
#include "../core/mixer.hpp"
#include <chrono>
#include <cstdio>
#include <cstdlib>
using namespace cvst;
int main(int argc, char** argv) {
  if (argc < 3) return 2; const std::string what = argv[1]; auto num = [&](int i) { return i < argc ? std::atof(argv[i]) : 0.0; }; std::vector<float> in, out[2];
  if (what != "impulse") { float b[4096]; size_t n; while ((n = std::fread(b, 4, 4096, stdin)) > 0) in.insert(in.end(), b, b + n); } const int N = (int)in.size(); for (auto& o : out) o.assign((size_t)N, 0.f);
  if (what == "distortion") { const float k = rhythmDistortion((float)num(2)); for (int i = 0; i < N; i++) out[0][i] = k > 0 ? distort(k, in[i]) : in[i]; out[1].clear(); }
  else if (what == "impulse") reverbImpulse((int)num(2), (int)num(3), (int)num(4), (float)num(5), out);
  else if (what == "reverb") {
    const float sr = (float)num(5); auto now = [] { return std::chrono::steady_clock::now(); }; auto ms = [](auto d) { return std::chrono::duration<double, std::milli>(d).count(); }; auto t0 = now();
    const Tail t = makeTail((int)num(2), (int)num(3), (int)num(4), sr); const double made = ms(now() - t0); static ConvReverb c; c.prepare(sr); c.set(&t, true); double worst = 0; t0 = now(); int run = 7;
    for (int i = 0; i < N;) { const int n = std::min(CHUNK, std::min(N - i, run = run % CHUNK + 1)); const auto a = now(); c.run(&in[i], &out[0][i], &out[1][i], n); worst = std::max(worst, ms(now() - a)); i += n; }
    std::fprintf(stderr, "tail made in %.0f ms (%.1f MB); %.2f%% of a core, slowest chunk %.3f ms\n", made, (t.a.size() + t.b.size()) * 4 / 1e6, 100 * ms(now() - t0) / (1000.0 * N / sr), worst);
  } else if (what == "delay") {
    int d[6]; for (int i = 0; i < 6; i++) d[i] = (int)num(2 + i); static RhythmDelay y; y.prepare(48000); y.set(d, (float)num(8), true); bool turned = argc < 10;
    for (int i = 0; i < N; i += CHUNK) { if (!turned && i >= N / 2) { turned = true; d[0] = (int)num(9); y.set(d, (float)num(8), false); } y.run(&in[i], &out[0][i], &out[1][i], std::min(CHUNK, N - i)); }
  } else if (what == "grid") {
    const int B = (int)num(3); static GridFx g; g.prepare((float)num(4)); g.setBpm(num(2)); GridSet set[G_TYPES]; int a = 5, key = 0; out[0] = out[1] = in;
    auto more = [&](int i) { for (; a < argc; a++) { const std::string s = argv[a]; if (s.rfind("at=", 0) == 0) { if (std::atoi(s.c_str() + 3) > i) break; continue; } if (s == "stop") { g.stop(); continue; } if (s == "start") { g.start(); continue; } if (s.rfind("beat=", 0) == 0) { g.setBeat(std::atof(s.c_str() + 5)); continue; }
        if (s.rfind("off=", 0) == 0) set[std::atoi(s.c_str() + 4)] = GridSet(); else { uint8_t fx[7] = {}; const char* p = s.c_str(); for (int k = 0; k < 7 && *p; k++) { fx[k] = (uint8_t)std::strtol(p, (char**)&p, 10); if (*p == ',') p++; } const GridSet q = gridSettings(fx); set[q.type] = q; set[q.type].key = ++key; } g.set(set); } };
    for (int i = 0; i < N; i += B) { more(i); g.process(&out[0][i], &out[1][i], std::min(B, N - i)); }
  } else return 2;
  for (auto& o : out) std::fwrite(o.data(), 4, o.size(), stdout);
}
