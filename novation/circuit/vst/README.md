# CircuitVST

Plays Novation Circuit Tracks and Circuit Rhythm packs in a music program: a VST3 and CLAP plugin (and
an Audio Unit on a Mac), with a windowless build for Maschine+. Version 0.1, for testing.

It is one plugin for both machines. Open a pack and its projects play in time with the host through the
same measured synth, samples, mixer and effects as TracksDECK and RhythmDECK.

## Using it

- **Open pack…** opens a `.circuittrackspack` or `.circuitrhythmpack` (a `.ncs` project or a `.syx` patch bank also opens).
  Or put packs in a folder called `CircuitVST Packs` in Documents, or beside the plugin, and step through them with the arrows
  or the **Pack** parameter (alphabetical).
- **Maschine+** (system 2.4.0 or later): copy `CircuitVST.vst3` and a `CircuitVST Packs` folder into `Native Instruments/VST` on
  the SD card. Settings > SYSTEM > ADVANCED: Custom VSTs on, then RESCAN. Choose packs with the **Pack** knob.
- **Play**: Off, Host (follows the host's transport and tempo) or Free (starts at once, at the project's tempo).
- **Song** plays the saved scene chain, or every used scene. A scene number plays that scene, from the next bar.
- **Keys** play the selected track, or each track on its own MIDI channel (Tracks: synths on 1 and 2, drums on 10 at
  notes 60, 62, 64, 65; Rhythm: tracks on 1 to 8).
- Knobs move the track's own settings, on top of what the project recorded. Double-click for the saved value.
- The host's project keeps the pack's path and a copy of the song playing (up to 12 MB), so it opens even when the pack has moved.

## Building

    cmake -S . -B build && cmake --build build        # plugins in build/bin
    cmake -S . -B plus -DCVST_HEADLESS=ON && cmake --build plus     # Maschine+

CMake fetches [DPF](https://github.com/DISTRHO/DPF) (ISC licence). `.github/workflows/circuitvst.yml` builds and checks
every version. `core/data.gen.hpp` and `core/builtin.gen.cpp` come from the site's own data: `node tools/gen_data.mjs`.

## Tests

Configure with `-DCVST_TESTS=ON`, then:

    node vst/tests/song_check.mjs <build>/dump_song <pack>...        # from novation/circuit/: same notes as the site
    <build>/engine_check <Tracks pack> <Rhythm pack>
    <build>/render <pack> <project from 0> <seconds> out.wav

Handoff: `../docs/circuitvst-handoff.md`.

## Credits

The synth's voice design comes from [circuit-tracks-tools](https://github.com/namirsab/circuit-tracks-tools) by Namir
Sayed-Ahmad Baraza (MIT, `../js/vendor/LICENSE-circuit-tracks-tools.txt`). Plugin framework: DPF by Filipe Coelho (ISC),
with NanoVG (zlib) and pugl (ISC). Built-in sounds: TracksGM. VST is a trademark of Steinberg Media Technologies GmbH.
Not affiliated with Novation or Focusrite. MPL-2.0.
