#pragma once
#include "DistrhoPlugin.hpp"
#include "../core/library.hpp"
#ifdef CVST_HEADLESS
#include "../core/screen.hpp"
#endif

START_NAMESPACE_DISTRHO
class CircuitVST : public Plugin {
public:
  CircuitVST(); ~CircuitVST() override;
  cvst::Engine engine; cvst::Library library;      // the window reads these directly
protected:
  const char* getLabel() const override { return "CircuitVST"; }
  const char* getDescription() const override { return "Plays Novation Circuit Tracks and Circuit Rhythm packs."; }
  const char* getMaker() const override { return "RosettaGM"; }
  const char* getHomePage() const override { return "https://github.com/GuinanNo1/RosettaGM"; }
  const char* getLicense() const override { return "MPL-2.0"; }
  uint32_t getVersion() const override { return d_version(0, 2, 1); }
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
  DISTRHO_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(CircuitVST)
};
END_NAMESPACE_DISTRHO
