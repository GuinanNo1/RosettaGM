// TraxVST: the plugin around the engine (DPF: VST3, CLAP and AU).
#include "plugin.hpp"
#include <cstdlib>
#include "DistrhoPluginUtils.hpp"
#ifdef _WIN32
#define NOMINMAX
#include <windows.h>
#endif

START_NAMESPACE_DISTRHO
using namespace cvst;

// Where the "TraxVST Packs" folder may be: beside the plugin (Maschine+), then in Documents. "CircuitVST Packs" is its name before 0.3.
static std::vector<std::string> packFolders() {
  std::vector<std::string> out; auto add = [&](const std::string& in) { out.push_back(in + "/TraxVST Packs"); out.push_back(in + "/CircuitVST Packs"); };
  if (const char* e = std::getenv("TRAXVST_PACKS")) out.push_back(e);
  if (const char* b = getBinaryFilename()) {
    std::string p = b;                                // up out of the .vst3 / .clap bundle
    for (int i = 0; i < 6; i++) {
      const size_t cut = p.find_last_of("/\\"); if (cut == std::string::npos || cut == 0) break;
      const std::string leaf = p.substr(cut + 1); p = p.substr(0, cut);
      if (leaf.size() > 5 && (leaf.find(".vst3") != std::string::npos || leaf.find(".clap") != std::string::npos || leaf.find(".component") != std::string::npos)) { add(p); break; }
    }
  }
#ifdef _WIN32
  if (const wchar_t* h = _wgetenv(L"USERPROFILE")) { const int n = WideCharToMultiByte(CP_UTF8, 0, h, -1, nullptr, 0, nullptr, nullptr); std::string u((size_t)n, 0); WideCharToMultiByte(CP_UTF8, 0, h, -1, &u[0], n, nullptr, nullptr); u.resize((size_t)n - 1); add(u + "/Documents"); }
#else
  if (const char* h = std::getenv("HOME")) add(std::string(h) + "/Documents");
#endif
  return out;
}

TraxVST::TraxVST() : Plugin(PR_COUNT, 0, 3), library(engine, packFolders()) {
  ready((float)getSampleRate());
}
TraxVST::~TraxVST() {
#ifdef CVST_HEADLESS
  screen.stop();
#endif
  library.stop();
}
void TraxVST::ready(float rate) {
  if (rate == rate_ || rate < 8000) return;
  rate_ = rate; engine.prepare(rate);
  if (isDummyInstance()) return;                     // a host only asking what the plugin is
  library.setSampleRate(rate); library.start(rate);
#ifdef CVST_HEADLESS
  screen.start();
#endif
}
void TraxVST::initAudioPort(bool input, uint32_t index, AudioPort& port) { port.groupId = kPortGroupStereo; Plugin::initAudioPort(input, index, port); }

template <int N> static void choices(Parameter& p, const char* const (&names)[N], bool only) {
  auto* v = new ParameterEnumerationValue[N]; for (int i = 0; i < N; i++) { v[i].value = (float)i; v[i].label = names[i]; }
  p.enumValues.values = v; p.enumValues.count = N; p.enumValues.restrictedMode = only;
}
void TraxVST::initParameter(uint32_t i, Parameter& p) {
  const ParamInfo f = paramInfo((int)i);
  p.hints = kParameterIsAutomatable | (f.integer ? kParameterIsInteger : 0) | (f.toggle ? kParameterIsBoolean : 0);
  p.name = f.name.c_str(); p.shortName = f.shortName.c_str(); p.symbol = f.symbol.c_str(); p.unit = f.unit.c_str();
  p.ranges.def = f.def; p.ranges.min = f.min; p.ranges.max = f.max;
  switch (i) {
    case PR_PACK: choices(p, {"Opened file"}, false); break;
    case PR_PROJECT: choices(p, {"First Project"}, false); break;
    case PR_SCENE: choices(p, {"Project"}, false); break;
    case PR_PLAY: choices(p, {"Off", "With the host, its tempo", "On its own", "With the host, Project's tempo"}, true); break;
    case PR_KEYS: choices(p, {"Selected track", "By MIDI channel", "Host's patterns"}, true); break;
    default: if (i >= PR_SOUND && i < PR_SOUND + 8) choices(p, {"As saved"}, false);
  }
}
void TraxVST::setParameterValue(uint32_t i, float v) {
  if (i >= PR_COUNT) return;
  engine.setParam((int)i, v);
  if (i == PR_PACK) library.wantPack((int)std::lround(v)); else if (i == PR_PROJECT) library.wantProject((int)std::lround(v));
}
void TraxVST::initState(uint32_t i, State& s) {
  if (i == 2) { s.key = "window"; s.label = "Window size"; s.defaultValue = "100"; s.hints = kStateIsHostReadable | kStateIsHostWritable; return; }
  s.key = i ? "song" : "pack"; s.label = i ? "Copy of the Project" : "Pack"; s.defaultValue = ""; s.hints = kStateIsHostReadable | kStateIsHostWritable;
}
String TraxVST::getState(const char* key) const {
  if (std::strcmp(key, "window") == 0) return String((int)std::lround(windowSize * 100));
  auto& lib = const_cast<Library&>(library);
  return String((std::strcmp(key, "song") == 0 ? lib.saveSong() : lib.saveWhich()).c_str());
}
void TraxVST::setState(const char* key, const char* value) {
  if (std::strcmp(key, "song") == 0) library.restoreSong(value);
  else if (std::strcmp(key, "pack") == 0) library.restoreWhich(value);
  else if (std::strcmp(key, "window") == 0) { const int v = std::atoi(value); if (v > 0) windowSize = clampv(v / 100.f, 0.7f, 2.5f); }
}
void TraxVST::activate() { if (!isDummyInstance()) library.wait(4000); }
void TraxVST::sampleRateChanged(double r) { ready((float)r); }

// DPF turns the host's position into bars and beats, each format in its own way: back to quarter notes.
static Transport transport(const TimePosition& tp, double rate) {
  static const bool vst3 = std::strcmp(getPluginFormatName(), "VST3") == 0;
  Transport t; const auto& b = tp.bbt; t.playing = tp.playing; t.valid = b.valid || tp.playing; t.bpm = b.beatsPerMinute;
  if (!b.valid) { t.ppq = tp.frame / rate * (t.bpm > 0 ? t.bpm : 120) / 60; return t; }
  const double beats = std::max(1.f, b.beatsPerBar), in = (b.beat - 1) + b.tick / 1920.0;
  t.barBeats = beats * (b.beatType > 0 ? 4 / b.beatType : 1);
  if (vst3) { const int bar = std::max(1, (int)beats * 4 / std::max(1, (int)b.beatType)); t.ppq = ((b.bar - 1) + in / beats) * bar; }   // whole quarters to a bar, even in 7/8
  else t.ppq = (b.bar - 1) * beats + in;
  if (!std::isfinite(t.ppq)) t.ppq = 0;
  return t;
}
void TraxVST::run(const float**, float** out, uint32_t frames, const MidiEvent* midi, uint32_t count) {
  const Transport t = transport(getTimePosition(), getSampleRate());
  cvst::MidiEvent ev[512]; uint32_t n = 0;
  for (uint32_t i = 0; i < count && n < 512; i++) if (midi[i].size >= 1 && midi[i].size <= 3) { ev[n].frame = midi[i].frame; for (uint32_t k = 0; k < 3; k++) ev[n].d[k] = k < midi[i].size ? midi[i].data[k] : 0; n++; }
  engine.process(out[0], out[1], frames, t, ev, n);
}
Plugin* createPlugin() { return new TraxVST(); }
END_NAMESPACE_DISTRHO
