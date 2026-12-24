# Circuit Tracks synth on the Move, through Schwung: feasibility (24 Dec 2026)

Ian's idea: run the Tracks synth as a [Schwung](https://github.com/charlesvestal/schwung) module, and give
Circuit2Move a second, closer option. **Study only: nothing is built for release and nothing has run on a Move.**
Read against Schwung 1.12.0 (commit `041be76`); it changes quickly, so check again before building.

## Verdict

Feasible. The synth in `novation/circuit/vst/core/` runs behind Schwung's plugin interface unchanged. Circuit2Move
can point a normal Move track at it. Open until tried on a Move: the real CPU load, and the whole route from a
converted Set to the synth.

## How a Move Set plays it

- Schwung runs inside Move's own program and adds four slots, each a synth plus effects. By default slots 1-4
  listen on MIDI channels 1-4.
- A Move track with its MIDI Out set to a slot's channel plays that slot, clips included. Schwung's manual says to
  put an empty Drum Rack or Sampler on the track so that Move's own sound stays silent.
- The Set file has that setting: `midiOutputEndpoint` on each track (0-based channel, or null;
  `Move-File-Format-Notes.md`). Circuit2Move writes null today. We have never written a number and loaded it.
- The Set file can't carry the slot itself. Schwung keeps slots per Set in `set_state/<Set's id on the Move>/`, and a
  new Set starts with empty slots. So the user loads the synth into two slots and picks the patches, once per song.
- Possible shortcut (untested): Schwung tells a module each Move track's name. Circuit2Move could name the
  track after its patch, and the module could pick that patch from the user's uploaded pack.

## What was tried here

A throwaway wrapper (about 40 lines, project files `ableton/schwung-tracks-synth/`) put `core/synth.*` behind
`plugin_api_v2`, built for the Move's processor type and run in an emulator.

- All 128 TracksGM patches load and make sound. The one patch compared (081 Square Lead) matches the PC build within 2 of
  32,768 steps.
- Cost with a six-note chord, per 128-sample block (2,902 µs), on this 2.1 GHz Xeon: median 33 µs, heaviest patch
  74 µs.
- The Move's processor is a Raspberry Pi CM4. **Estimate**, assuming 5 to 8 times slower: about 160-260 µs typical, 370-590 µs
  for the heaviest patch, per synth. Schwung quotes about 2,370 µs free per block, shared by all slots and effects.
  Two synths should fit. The emulator's own times say nothing about the Move.

## What has to change for a real module

1. **Wave tables.** They are made when a note first needs them. The slowest first block took 984 µs here, so perhaps
   5-8 ms on a Move: a dropout for the whole device, because modules run on the audio thread. Build them on a low-priority
   thread when a patch loads. Same for macro moves that change a wave.
2. **Level.** Square Lead reached full scale on a six-note chord, and Schwung takes 16-bit audio. Needs headroom.
3. **State.** Return the whole 340-byte patch and the macro positions, so Schwung saves the sound with the Set.
4. **Patches.** Read `.syx` and Circuit packs uploaded through Schwung Manager (`move.local:7700`), off the audio thread.
5. **Screen and knobs.** The patch's eight macros suit the Move's eight knobs; patch list; tempo from `get_bpm`.
6. **Build.** Use an older Linux image: Schwung's build notes put the Move at glibc 2.34, and the test build here asked for 2.38.
7. Its own repository or releases, as the catalogue requires. No Circuit synth is among its 218 modules.

## Circuit2Move's second option

- Synth 1 and 2 (only) go to the module with their real patches; today they get the nearest MoveGM sound. Drums and
  MIDI tracks stay as now.
- Keep MoveGM as the default: a Schwung Set has silent synth tracks on a Move without Schwung.
- Recorded knob moves are not covered: Schwung has its own automation, stored with the slot, not in the Set.
- Accuracy is TracksDECK's: patches within about 0.01 dB (median) in level and 1.2 dB per band (median) of it
  (`circuitvst-handoff.md`). The curves were measured on a real Tracks, but it is still a model.

## Licence and risk

- Schwung's own code is MIT; our synth is MPL-2.0 with MIT parts. No conflict found.
- Schwung is unofficial and calls itself "a hack", "not stable". It changes the Move's system files, needs
  SSH, and must be installed again after each Move update. Hold Back at start-up to choose stock Move; the last resort is
  Ableton's DFU restore. Back up Sets first.
- A fault in a module can stop Move's own program, so test on Ian's Move before anyone else's.

## Order of work, if Ian says go

1. Module 0.1: items 1-6. Ian tests by hand: sound, and the CPU page in Schwung Manager with two synths playing.
2. One hand-made Set with `midiOutputEndpoint` 0 and 1, to prove the route.
3. Circuit2Move's option, then the track-name shortcut.
