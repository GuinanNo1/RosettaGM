#pragma once
#include "DistrhoPlugin.hpp"
#include <atomic>
#include "../core/library.hpp"
#ifdef CVST_HEADLESS
#include "../core/screen.hpp"
#endif

START_NAMESPACE_DISTRHO
class TraxVST : public Plugin {
public:
  TraxVST(); ~TraxVST() override;
  std::atomic<float> windowSize{1};                 // 1 = 980 x 666; the window keeps it here for the Audio Unit
  cvst::Engine engine; cvst::Library library;      // the window reads these directly
protected:
  const char* getLabel() const override { return "TraxVST"; }
  const char* getDescription() const override { return "Plays Circuit Tracks and Rhythm packs."; }
  const char* getMaker() const override { return "RosettaGM"; }
  const char* getHomePage() const override { return "https://github.com/GuinanNo1/RosettaGM"; }
  const char* getLicense() const override { return "MPL-2.0"; }
  uint32_t getVersion() const override { return d_version(0, 4, 3); }
  void initAudioPort(bool input, uint32_t index, AudioPort& port) override;
  void initParameter(uint32_t index, Parameter& p) override;
  float getParameterValue(uint32_t index) const override { return engine.param((int)index); }
  void setParameterValue(uint32_t index, float value) override;
  void initState(uint32_t index, State& state) override;
  String getState(const char* key) const override;
  void setState(const char* key, const char* value) override;
  void activate() override;
  void sampleRateChanged(double rate) override;
  void run(const float** in, float** out, uint32_t frames, const MidiEvent* midi, uint32_t midiCount) override;
private:
  void ready(float rate); float rate_ = 0;
#ifdef CVST_HEADLESS
  cvst::Screen screen{engine, library};             // the Maschine+ screens
#endif
  DISTRHO_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(TraxVST)
};
END_NAMESPACE_DISTRHO
