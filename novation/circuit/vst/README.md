# TraxVST

Plays Novation Circuit Tracks and Circuit Rhythm packs in a music program: a VST3 and CLAP plugin (and
an Audio Unit on a Mac), with a windowless build for Maschine+. Version 0.5.1, for testing.
Called CircuitVST until 0.2.1; songs saved with that find this one.

It is one plugin for both machines. Open a pack and its projects play in time with the host through the
same measured synth, samples, mixer and effects as TracksDECK and RhythmDECK.

## Using it

- **Open pack…** opens a `.circuittrackspack` or `.circuitrhythmpack` (a `.ncs` project or a `.syx` patch bank also opens).
  Or put packs in a folder called `TraxVST Packs` in Documents, or beside the plugin, and step through them with the arrows
  or the **Pack** parameter (alphabetical).
- **Maschine+** (system 2.4.0 or later): copy `TraxVST.vst3` and a `TraxVST Packs` folder into `Native Instruments/VST` on
  the SD card. Settings > SYSTEM > ADVANCED: VSTs tile on, RESCAN, then restart the Maschine+. Choose packs with the **Pack** knob.
- **Circuit screens on the Maschine+**: `TraxVST setup.html` in the Maschine+ zip adds a page that looks like the Circuit. The 8
  buttons are the tracks, the page arrows change between Macros and steps, Mixer, Project and Sounds. See `maschine/`.
- **Play**: Off, Project (starts and stops with the host, at the Project's own tempo: the default), Host (follows the host's transport and
  tempo) or Free (starts at once, at the Project's tempo). With the host set to the Project's tempo, Project also follows its loops and jumps.
- **Project** plays the saved scene chain, or every used scene. A scene number plays that scene, from the next bar.
- **Keys** play the selected track, or each track on its own MIDI channel (Tracks: synths on 1 and 2, drums on 10 at
  notes 60, 62, 64, 65; Rhythm: tracks on 1 to 8).
- **Grid FX** (Rhythm packs): click a pad to turn it on or off, or automate the Grid FX parameters. One of each type plays at a time.
- Knobs move the track's own settings, on top of what the project recorded. Double-click for the saved value.
- The host's project keeps the pack's path and a copy of the Project playing (up to 12 MB), so it opens even when the pack has moved.

## Building

    cmake -S . -B build && cmake --build build        # plugins in build/bin
    cmake -S . -B plus -DCVST_HEADLESS=ON && cmake --build plus     # Maschine+

CMake fetches [DPF](https://github.com/DISTRHO/DPF) (ISC licence). `.github/workflows/traxvst.yml` builds and checks
every version. `core/data.gen.hpp` and `core/builtin.gen.cpp` come from the site's own data: `node tools/gen_data.mjs`.

`schwung/` builds the same engine as TraxMOVE, a module for Schwung on the Ableton Move: `../../../ableton/move/docs/traxmove-handoff.md`.

## Tests

Configure with `-DCVST_TESTS=ON`, then:

    node vst/tests/song_check.mjs <build>/dump_song <pack>...        # from novation/circuit/: same notes as the site
    <build>/engine_check <Tracks pack> <Rhythm pack>
    <build>/host_notes <pack>: the same song as notes from a host's patterns, with recorded knob moves, against its own sequencer
    <build>/phaser_check: the phaser against its formula
    node vst/tests/fx_check.mjs <build>/fx_dump: the Rhythm's effects against RhythmDECK's code (from novation/circuit/)
    tests/vst3_params_check.cpp: the Maschine+ VST3 lists its own parameters first (compiled in the workflow)
    <build>/screen_host and lua5.4 tests/maschine_page.lua: the Maschine+ page against made-up Maschine calls (see its first lines)
    node tests/maschine_shot.cjs: pictures of it; node tests/setup_check.cjs <setup page>: the setup page on a made-up card
    <build>/render <pack> <project from 0> <seconds> out.wav

Handoff: `../docs/traxvst-handoff.md`.

## Credits

The Maschine+ page follows Native Instruments' [panel example](https://github.com/NativeInstruments/claude) (Apache-2.0); the
idea of a Circuit-like panel came from [Creative Cave's plugins](https://photogeen.github.io/creativecave-plugins/) (nothing copied).
The synth's voice design comes from [circuit-tracks-tools](https://github.com/namirsab/circuit-tracks-tools) by Namir
Sayed-Ahmad Baraza (MIT, `../js/vendor/LICENSE-circuit-tracks-tools.txt`). Plugin framework: DPF by Filipe Coelho (ISC),
with NanoVG (zlib) and pugl (ISC). Built-in sounds: TracksGM. VST is a trademark of Steinberg Media Technologies GmbH.
Not affiliated with Novation or Focusrite. MPL-2.0.
