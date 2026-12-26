// The phaser against its formula (js/pw/phaser-worklet.js), standing still:
// |1 + wet A / (1 - fb A)|, A = z^-1 ((z^-1 - a) / (1 - a z^-1))^6.  phaser_check
#include "../core/synth.hpp"
#include <complex>
#include <cstdio>
using namespace cvst;
using cd = std::complex<double>;
static const double HZ[] = {60, 150, 400, 900, 1700, 3000, 5000};
static double gain(float sr, float at, float wet, float fb, double hz) {
  Phaser p; p.prepare(sr); const float a = Phaser::coef(at, sr); cd sum = 0;
  for (int i = 0; i < int(sr / 2); i++) { const float x = i == 0; sum += double(x + wet * p.run(x, a, fb)) * std::polar(1.0, -2 * M_PI * hz * i / sr); }
  return std::abs(sum);
}
static double formula(float at, double wet, double fb, double hz) {
  const cd z = std::polar(1.0, -2 * M_PI * hz / 48000); const double a = 0.6178 - (0.957 + 0.451 * at) * at;
  const cd A = z * std::pow((z - a) / (1.0 - a * z), 6); return std::abs(1.0 + wet * A / (1.0 - fb * A));
}
int main() {
  int bad = 0;
  for (const float sr : {48000.f, 44100.f, 96000.f, 192000.f}) {
    double worst = 0, sq = 0; int n = 0;
    for (const float at : {-0.3f, 0.f, 0.25f}) for (const float fb : {-0.6f, 0.f, 0.6f}) for (const double hz : HZ) {
      if (sr != 48000 && fb != 0) continue;
      const double d = 20 * std::log10(gain(sr, at, 0.7f, fb, hz) / formula(at, 0.7, fb, hz)); worst = std::max(worst, std::fabs(d)); sq += d * d; n++;
    }
    const double rms = std::sqrt(sq / n); const bool ok = sr == 48000 ? worst < 0.02 : rms < 0.6; bad += !ok;
    std::printf("%s %.0f Hz: rms %.3f dB, worst %.3f dB\n", ok ? "ok  " : "FAIL", sr, rms, worst);
  }
  return bad ? 1 : 0;
}
