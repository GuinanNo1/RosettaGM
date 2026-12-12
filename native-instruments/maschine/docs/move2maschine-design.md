# Move2Maschine: design notes and handoff (0.1, 8 Dec 2026)

Move2Maschine turns an Ableton Move Set (`.ablbundle`) into a Maschine+ project (Maschine 3.7.1 `.mxprj`).
It writes through Circuit2Maschine's Template 4 (`data/c2m-template.mxprj`, plan `data/c2m-plan.json`,
version 2) and MIDI2Maschine's writer (`js/m2ms-core.js` `fillProject`), unchanged.

## Files
| File | What it does |
|---|---|
| `move2maschine/index.html` | Page. |
| `js/mv2ms-core.js` | Converter (ES module, browser and Node): `readSet`, `analyse`, `arrange`, `buildProject`, `samplesUsed`, `soundsUsed`. |
| `js/mv2ms/app.js` | Page logic, previews (decodes AIFF itself for browsers that can't). |
| `tests/mv2ms_build.mjs` | Node test: `node native-instruments/maschine/tests/mv2ms_build.mjs <set.ablbundle> [out-dir] [prefix] [--own]`. Checks zones and notes, reads the project back, writes it with its samples. |

Reused: `novation/circuit/js/vendor/zip.js` (reader), `novation/circuit/js/song.js` (`guessProgram`, `guessDrumNotes`),
`c2ms-core.js` (`wavInfo`, `safeName`), `m2ms-core.js` (`fillProject`, `FOLD`, `withKits`). Format notes:
`ableton/move/docs/Move-File-Format-Notes.md`.

## Mapping
- **Groups.** Move track 1-4 -> group A-D; E-H keep the template's 001 Grand Piano with no notes.
- **Patterns and scenes.** Clip slot n -> pattern n of the group (same numbers); Move scene n -> Maschine Scene n.
  A pattern is the clip's loop region (or its region when the loop is off), length rounded up to a 1/16
  step; notes outside it are dropped and notes running past it are cut. 1,024 notes per pattern. An empty
  clip slot leaves the scene slot empty (on the Move it stops the track). Page cell mutes empty one slot;
  group mutes empty every pattern. Tracks muted on the Move (speaker off) start muted.
- **Drum kits** (Set's samples): each pad's sample at its receiving note (36-51), root = note - Voice_Transpose,
  zones spread over 0-127 and the 16 zones as in Circuit2Maschine's keyLayout. All A-H-D pads: Sampler type 0
  (one shot). Any A-S-R pad: type 2, A-S-R notes keep their length, A-H-D notes last min(sample at pitch,
  Hold + Decay seconds).
- **Melodic Sampler** (Set's sample): one sample over the keyboard, root = 60 - Voice_Transpose (the Move plays
  a sample at its own pitch on C3; factory presets transpose samples recorded elsewhere, e.g. "Palm Mute C2"
  +12). To be confirmed on hardware.
- **MoveGM presets** (samples `MGM_nnn_...`): MaschineGM sound nnn by default; the MoveGM kit (`MGM_K001_<gm>_`)
  -> GM Kit 001 Standard with each pad's GM note folded onto 36-51 (`FOLD`). Advanced can pick the Set's samples.
- **Drift / Wavetable**: no converter; a MaschineGM sound from `guessProgram(preset name)`, then the factory
  preset folder (Bass 39, Strings 51, Pad 90, Synth Lead 82, Synth Keys 91, Pluck 46, Evolving 96, ...), else 091.
  Drum kits whose samples aren't in the bundle (Move core library) fall back to GM Kit 001 with pads guessed
  from sample names (`guessDrumNotes`).
- **Audio tracks**: each clip's sample on a key from 36, one note at the start of the pattern for the clip's
  length; no warping (warning when the clip's tempo differs). None of Ian's Sets have audio tracks: untested.
- **Effects**: Reverb inserts (MixDirect) and Delay inserts (DryWet) -> Aux 1 / Aux 2 via a = m/(1-m) (inverse of
  Circuit2Move's insert law), then Circuit2Maschine's curve 0.75 x a^(1/3.5). A drum kit's return reverb/delay:
  the loudest pad send (dB). Other effects are ignored.
- **Samples** are copied unchanged (WAV or AIFF) to `Projects/<name> Samples/`, names from the URI, made unique.

- **Levels (0.1.1)**: track volume -> the group sound's volume float (row zone0 - 725); pad Volume + 20 log10(Voice_Gain)
  + chain volume -> each zone's gain float (zone + 52); 0.75 x amplitude^(1/3.5), at most 1.0. Row meanings are a guess.
  Ian's test 2: mixer levels then looked right (so the volume row is the sound volume).
- **0.1.3**: test 3 showed the zone + 52 row isn't the zone gain (GLUE still hit 0 dB). Pad/Sampler levels are
  baked into the WAVs instead (`pcmSample(bytes, db)`, all samples 24-bit WAV), zone gain row untouched; Plate
  Reverb/Beat Delay Mix set to 100% (`FX_MIX` offsets, from the EP2Maschine thread) and sends -12 dB (`SEND_TRIM_DB`). Track volume capped at 0 dB; Drift/Wavetable -> MaschineGM a further -6 dB (`SYNTH_GM_DB`).
- **Headroom and samples (0.1.2)**: every group volume 6 dB below the Move track (`HEADROOM_DB`; the Move has a master
  limiter). Float/EXTENSIBLE WAVs saved as 24-bit PCM by `pcmSample` (GLUE's kick and snare are 32-bit float, 96 kHz).

## Not yet
- Pan, choke groups, sample start/length, per-note pitch bend, groove, Move scene names.
- Drift/Wavetable renders (as Circuit2Maschine 0.5 does for Circuit synths).
- Scene order -> Arranger (the Move has none either; scenes are launched by hand).

## Tests
- Node: every Set in project files `ableton/move/` (MIDI2Move, Circuit2Move, EP2Move tests) and 14 of Ian's own Sets
  from `Ableton Move Lab/Ableton Move Packs` (private, not in the repo) build and read back.
- Hardware test 1 (8 Dec): project files `native-instruments/maschine/tests/Move2Maschine-test1.zip` (plan inside). Waiting for Ian.
