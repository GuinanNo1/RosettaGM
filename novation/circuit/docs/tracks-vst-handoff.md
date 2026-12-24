# TracksVST: handoff (feasibility study, 17 Dec 2026)

**Built on 24 Dec 2026 as CircuitVST: read `circuitvst-handoff.md` instead.** This page is the study before it.

Study only, nothing built. Ian asked whether the TracksDECK / TracksMAKER synth could become a VST3 for the
Maschine+ (system 2.4.0 loads custom Linux x86-64 VST2/VST3 plugins from the SD card) and other hosts, as a
portable Circuit Tracks patch player. Ian (17 Dec): parked until he says go. His view: TracksGM itself matters
little on a Maschine (far stronger sampling and synthesis), but a Tracks synth plugin could be great for
moving Tracks projects and patches between machines.

## Findings

- **Engine**: `novation/circuit/js/pw/engine.js` (~1,000 lines) is a Web Audio node graph (OscillatorNode,
  BiquadFilter, WaveShaper), so it can't be wrapped. The DSP has to be rewritten in C++: two oscillators +
  noise, filter, three envelopes, two LFOs, mod matrix, macros, distortion, chorus, EQ, phaser, 6 voices.
- **Ports as data**: the hardware-measured curves in `js/pw/params.js` (cutoff, envelope times, LFO rate,
  mod depths, EQ, Pre/Post FX), `wavetables.js`, `shapers.js`. Upstream voice design is from
  circuit-tracks-tools (MIT; keep the credit).
- **Framework**: DPF (ISC) headless plugin, VST3 + CLAP (+ VST2). iPlug2 also fine. Avoid JUCE 8
  (AGPL/commercial vs RosettaGM's MPL-2.0).
- **Build**: Maschine+ needs glibc 2.35 or older: build on Ubuntu 22.04 (GitHub Actions). Mac/Windows builds
  from the same code for desktop DAWs. The same C++ core could compile to WASM so TracksDECK and the plugin
  share one engine.
- **CPU**: Maschine+ is a quad-core Intel Atom; a 6-voice subtractive synth is light. Measure on the unit.
- **Patches**: plugin state = the 340-byte Tracks patch (saved inside the host project). Load Components
  `.syx` patches from disk/SD; optional built-in TracksGM v2 bank, program change picks a patch.
  Circuit2Maschine could later add the plugin per synth group via the MCP server's `add_plugin` instead of
  audio renders (how Maschine stores VST3 state in `.mxprj` is unknown).
- **Risk**: NI calls custom VSTs untested; whether the Maschine+ shows plugin parameters on its screens
  needs a hardware test. Accuracy stays at TracksDECK's level (close, not exact).

## Next steps (when Ian says go, as a fresh thread)

1. C++ DSP core + offline render; compare against the JS engine on a few TracksGM v2 patches.
2. DPF wrapper (VST3/CLAP), `.syx` loading, CI build on Ubuntu 22.04.
3. Ian: Settings > SYSTEM > ADVANCED > Custom VSTs on, copy the `.vst3` folder to the SD card, load on a
   group, report load / sound vs hardware / CPU.
4. Later: Circuit2Maschine option to use the plugin; Mac build for desktop hosts.

Estimate: about 3 sessions for steps 1-3.
