# CircuitGM
General MIDI for the Novation Circuit Tracks and Circuit Rhythm: sound packs, and browser tools that convert MIDI files to Circuit packs and back, edit synth patches and trim packs. Part of [RosettaGM](../../README.md).

**Page: https://guinanno1.github.io/RosettaGM/novation/circuit/**

| | What it is | Status | Links |
|---|---|---|---|
| **TracksGM** | General MIDI pack for the Circuit Tracks: 128 synth patches in GM order, 64 drum samples in 8 kits | Ready | [Page and patch list](https://guinanno1.github.io/RosettaGM/novation/circuit/tracksgm/) · [Download](https://github.com/GuinanNo1/RosettaGM/raw/main/novation/circuit/tracksgm/TracksGM_v2.circuittrackspack) · [Code](tracksgm/) |
| **RhythmGM** | General MIDI sample packs for the Circuit Rhythm: RhythmInstGM (all 128 GM instruments, slot = GM program) RhythmDrumGM (8 kits × 16 hits, same order in every kit) and RhythmLatinGM (8 Latin kits) | Beta | [Page and sample lists](https://guinanno1.github.io/RosettaGM/novation/circuit/rhythmgm/) · Download [RhythmInstGM](https://github.com/GuinanNo1/RosettaGM/raw/main/novation/circuit/rhythmgm/RhythmInstGM.circuitrhythmpack), [RhythmDrumGM](https://github.com/GuinanNo1/RosettaGM/raw/main/novation/circuit/rhythmgm/RhythmDrumGM.circuitrhythmpack), [RhythmLatinGM](https://github.com/GuinanNo1/RosettaGM/raw/main/novation/circuit/rhythmgm/RhythmLatinGM.circuitrhythmpack) · [Code](rhythmgm/) |
| **TracksDECK** (was PatchWorker) | Circuit Tracks player and editor, offline, no hardware needed: play a pack's projects (scenes, patterns, mixer, FX), edit and record their steps, edit any synth patch and hear it in the browser and in the projects, play from a MIDI keyboard or a Circuit Tracks, save `.syx` patches and whole packs | For testing (v0.39.4) | [Open](https://guinanno1.github.io/RosettaGM/novation/circuit/tracksdeck/) · [Help](https://guinanno1.github.io/RosettaGM/novation/circuit/tracksdeck/help.html) · [Code](tracksdeck/) |
| **RhythmDECK** | Circuit Rhythm player and editor, offline: play a pack's projects, edit every track down to micro steps, macros, mixer and FX sends, record, load and edit samples, save whole packs | For testing (v0.13.1) | [Open](https://guinanno1.github.io/RosettaGM/novation/circuit/rhythmdeck/) · [Help](https://guinanno1.github.io/RosettaGM/novation/circuit/rhythmdeck/help.html) · [Code](rhythmdeck/) |
| **TraxVST** | Plays Circuit Tracks and Rhythm packs: a plug-in for music programs on Mac, Windows and Linux, and for the Maschine+ | For testing (v0.5.0) | [About and install](https://guinanno1.github.io/RosettaGM/novation/circuit/traxvst/) · [Code](vst/) |
| **TracksMAKER**, **RhythmMAKER** | Coming soon: live Circuit Tracks and Circuit Rhythm editors over USB. Placeholder pages only | Coming soon | `tracksmaker/`, `rhythmmaker/` |
| **CircuitTrim** | Trims a Circuit Tracks or Circuit Rhythm pack to the samples and patches its projects use, or merges projects from several packs for the same machine | Alpha 0.8.1 | [Open](https://guinanno1.github.io/RosettaGM/novation/circuit/circuittrim/) · [Code](circuittrim/) |
| **MIDI2Circuit** | MIDI files, or Circuit Tracks and Circuit Rhythm projects, to Circuit Tracks packs | Alpha 0.22.1 | [Open](https://guinanno1.github.io/RosettaGM/novation/circuit/midi2circuit/) · [Help](https://guinanno1.github.io/RosettaGM/novation/circuit/midi2circuit/help.html) · [Code](midi2circuit/) |
| **MIDI2Rhythm** | MIDI files or Circuit pack projects to Circuit Rhythm packs (RhythmInstGM + a RhythmDrumGM kit, or the pack's own samples) | Ready (v0.32.2) | [Open](https://guinanno1.github.io/RosettaGM/novation/circuit/midi2rhythm/) · [Help](https://guinanno1.github.io/RosettaGM/novation/circuit/midi2rhythm/help.html) · [Code](midi2rhythm/) |
| **Circuit2MIDI** | A project from a Circuit Tracks or Circuit Rhythm pack to a Standard MIDI file | Alpha 0.9.2 | [Open](https://guinanno1.github.io/RosettaGM/novation/circuit/circuit2midi/) · [Help](https://guinanno1.github.io/RosettaGM/novation/circuit/circuit2midi/help.html) · [Code](circuit2midi/) |
| **Circuit2Circuit** | A Circuit Tracks project to a Circuit Rhythm pack: same layout and mix, synth patches rendered as samples with TracksDECK's engine (played Gated), drums with the pack's own samples; render coverage per octave, patch, pitch, or pitch, velocity and note length, optional mono line. Also a Circuit Rhythm project to a Circuit Tracks pack (tracks routed to synths, MIDI or drums, patches from TracksGM, macros as drum knobs) | For testing (v0.9.3) | [Open](https://guinanno1.github.io/RosettaGM/novation/circuit/circuit2circuit/) · [Help](https://guinanno1.github.io/RosettaGM/novation/circuit/circuit2circuit/help.html) · [Code](circuit2circuit/) |

Everything runs in the browser: nothing is uploaded, and there is no server. Each folder has its own README with the details. `index.html` here is the CircuitGM overview page. The alpha tools are for testing: please report problems in [Issues](https://github.com/GuinanNo1/RosettaGM/issues).

## Files

Paths are relative to this folder. The menu and shared styles (`../../css/app.css`) come from the RosettaGM root.

| Path | What it is |
|---|---|
| `index.html` | The CircuitGM overview page (Circuit packs and tools). |
| `tracksgm/` | The TracksGM pack, its web page, drum samples, build tools and patch data (see [`tracksgm/PACK.md`](tracksgm/PACK.md)). |
| `rhythmgm/` | The RhythmInstGM, RhythmDrumGM and RhythmLatinGM packs, their SD-card versions, web page, build scripts and sample data (see [`rhythmgm/README.md`](rhythmgm/README.md)). |
| `tracksdeck/`, `css/tracksdeck.css`, `js/tracksdeck.js`, `js/pw/` | TracksDECK: page, help, styles, and its patch table, browser synth, MIDI keyboard input, MIDI link (kept for a later Tracks mode) and pack code (see [`tracksdeck/README.md`](tracksdeck/README.md)). |
| `circuittrim/`, `js/circuittrim.js`, `css/circuittrim.css` | CircuitTrim's page, logic and styles. |
| `js/circuittrim-pick.js`, `js/packmerge.js` | CircuitTrim's project picker, and the merge itself (see `docs/circuittrim-merge-handoff.md`). |
| `packtrim/` | Redirects the old PackTrim address to `circuittrim/`. |
| `midi2circuit/index.html`, `midi2circuit/help.html` | MIDI2Circuit's page and help. |
| `midi2rhythm/index.html`, `midi2rhythm/help.html`, `js/m2r/` | MIDI2Rhythm: `engine.js` (part types, chord reduction, range fitting, drum packing, track allocation), `arrange.js` (patterns, scenes, projects), `layout.js` (keep a pack project's layout), `mix.js` (the source project's mix, also used by MIDI2Circuit), `build.js` (Rhythm projects and pack), `app.js` (page). `data/RhythmEmpty.ncs` is a project saved empty on a Circuit Rhythm, used as the template. |
| `circuit2midi/index.html`, `circuit2midi/help.html`, `css/c2m.css` | Circuit2MIDI's page and help. |
| `circuit2circuit/index.html`, `circuit2circuit/help.html`, `css/c2c.css`, `js/c2c/` | Circuit2Circuit: `plan.js` (direction-neutral entry; Tracks → Rhythm plan, sample-limit loop, pack), `coverage.js` (render roots per patch), `render.js` (OfflineAudioContext renders with `js/pw/engine.js`, trim, normalise, WAV), `mono.js` (mono line, Tune locks), `app.js` (page). |
| `js/app.js` | The page logic: loading, part picker, sounds, arrangement view, build. |
| `js/midifile.js` | MIDI file reader. |
| `js/convert.js` | Quantising, drum mapping, and laying the song out as patterns, scenes and projects. |
| `js/build.js` | Writes the `.ncs` projects and the pack; with a Circuit pack as the song, combines its samples with the base pack's patches, shrinks and converts them. |
| `js/player.js` | Preview playback (Web Audio), for both pages. |
| `js/c2m.js` | Circuit2MIDI's page logic. |
| `js/pack.js` | Reads Circuit Tracks and Circuit Rhythm packs, finds the samples and patches in use, writes compacted packs. |
| `js/rhythm.js` | Circuit Rhythm project reader. |
| `js/song.js` | Turns a project into scenes, chains and timed notes, and maps them to MIDI. |
| `js/packsong.js` | MIDI2Circuit: a Circuit Tracks or Circuit Rhythm project as converter parts. |
| `js/midiwrite.js` | Standard MIDI file writer. |
| `docs/circuit-rhythm-format.md` | The Circuit Rhythm project format, as far as it is known. |
| `js/vendor/ncs.js`, `js/vendor/zip.js` | Project file reader/writer and zip code from circuit-tracks-tools (MIT licence, see `js/vendor/LICENSE-circuit-tracks-tools.txt`). |
| `docs/` | File-format research: Circuit Tracks packs, patches and projects; Circuit Rhythm projects. |
| `data/Empty.ncs` | Blank project used as the template (from circuit-tracks-tools). |
| `tests/` | Node scripts: parse MIDI files, plan arrangements, build packs and read them back, and check projects against the Components validator's ranges. |

Run the tests from this folder (`cd novation/circuit`). They need Node.js 18 or later and some MIDI files, for example GeneralUser GS's `demo MIDIs` folder:

```sh
node tests/build_test.mjs "path/to/song.mid" out     # build a pack, read every note back
node tests/validate.mjs out/project_*.ncs            # range checks
node tests/roundtrip.mjs                             # MIDI -> MIDI2Circuit -> Circuit2MIDI -> MIDI, every note compared
node tests/pack2pack.mjs [out-dir]                   # Circuit Tracks / Rhythm pack -> MIDI2Circuit -> pack, every hit compared
node tests/m2r_build.mjs <file.mid | pack[@n]>... [--out dir]  # MIDI2Rhythm: MIDI or pack project -> Rhythm pack, every step read back
node tests/m2r_layout.mjs <pack[@n]>... [--combine]       # MIDI2Rhythm: a pack project with its layout (and mix) kept, checked against the source
node tests/m2r_sidechain.mjs <Ian_SC_test.circuitrhythmpack>   # MIDI2Rhythm sidechain vs Ian's save, byte for byte
node tests/m2c_fx.mjs <Circuit_FX_test.circuittrackspack>   # MIDI2Circuit effects vs Ian's save of every preset, byte for byte
node tests/m2c_mix.mjs <tracks pack[@n]>...          # MIDI2Circuit: a Tracks pack song keeps its mix (FX, levels, pans, sends, sidechain)
node tests/pack_compare.mjs <pack> [track|auto|16|8|4] # any pack: convert each project, play it back, account for every hit
node tests/compact_only.mjs [save-two-project-pack]  # CircuitTrim: Keep only project N
node tests/packmerge.mjs [<pack> <pack>... [--out file]]  # CircuitTrim: merge packs, every step's sound compared
node tests/c2c_build.mjs <Voodoo DL pack> <Golden HuntrixDL pack> [--out dir]  # Circuit2Circuit: plan, coverage, mono line, pack (stand-in renders)
node tests/c2c_macros.mjs                            # Rhythm macros <-> Tracks drum knobs (calibration set 9)
node tests/c2c_r2t.mjs <rhythm pack[@n]>... [--macro MACRO_TESTedit2] [--gridfx VoodooFX] [--out dir]  # Circuit2Circuit Rhythm -> Tracks: plan, pack, every routed hit, automation mapping
node tests/c2c_roundtrip.mjs <tracks pack> <n> <rhythm pack>...   # Tracks -> Rhythm (c2c_build --out) -> Tracks: no notes added, drums kept, voices back on their synth
node tests/c2c_tracks_layout.mjs <pack[@n]>... [--out dir]  # Circuit2Circuit Rhythm -> Tracks writer: Tracks projects round trip exactly, Rhythm projects with a test routing
```

The browser tests use Playwright, with the RosettaGM root (not this folder) served on port 8765: `tests/ui_test.cjs` and `tests/ui_mutes.cjs` for MIDI2Circuit, `node tests/ui_p2p.cjs <screenshot dir> <rhythm pack> <tracks pack> <midi file>` for MIDI2Circuit with a Circuit pack (`tests/pack2pack.mjs <out-dir>` writes suitable packs), `node tests/ui_c2m.cjs <screenshot dir> <pack> [<pack> ...]` for Circuit2MIDI (single-project packs), `node tests/ui_m2r.cjs <screenshot dir> <file.mid>` for MIDI2Rhythm, `node tests/ui_c2c.cjs <screenshot dir> <Voodoo DL pack> <Golden HuntrixDL pack>` for Circuit2Circuit (real renders), `node tests/ui_circuittrim_merge.cjs <screenshot dir> <pack> <second pack> <pack for the other Circuit>` for CircuitTrim's merge, `node tests/ui_r2t.cjs <screenshot dir> <rhythm pack> [<tracks pack>]` for Circuit2Circuit Rhythm → Tracks, `node tests/ui_c2c_gm.cjs <screenshot dir> <Voodoo DL pack>` for a RhythmInstGM sample instead of renders, `node tests/ui_handoff.cjs <two-project tracks pack> <rhythm pack>` for Convert to Circuit Tracks, `node tests/ui_edit.cjs <tracks pack with projects>` for TracksDECK's step editing and Save, `node tests/ui_scales.cjs <Blue Monday pack>` for its Scales view, `node tests/ui_roll.cjs <Blue Monday pack>` for the piano roll and drum grid, `node tests/ui_tracksdeck_edit.cjs <tracks pack with projects> [out dir]` (SCHEME=dark for dark screenshots) for its editing tools and Tracker (0.36), `node tests/ui_lists.cjs <Blue Monday pack>` for its side list (patches, samples, projects) and automation playback, `node tests/ui_micro.cjs <Blue Monday pack>` for micro steps, `node tests/ui_macros.cjs <Apricots pack>` for a project's macro knobs, `node tests/ui_copy.cjs <Blue Monday pack>` for editing a project's own copy of a patch, `node tests/ui_auto.cjs <Apricots pack>` for the automation lane, `node tests/ui_mixpan.cjs <Apricots pack>` for Mixer view's levels and pans, `node tests/ui_scenestore.cjs <Blue Monday pack>` for storing, clearing and copying scenes, `node tests/ui_scenematch.cjs <Blue Monday pack>` for the pulsing scene pad, `node tests/ui_mixfollow.cjs <Apricots pack>` for knobs and faders following recorded levels, pans and sends, `node tests/ui_side.cjs <Blue Monday pack>` for hiding the pack column, `node tests/ui_record.cjs <Blue Monday pack>` for Record mode, and `node tests/ui_selsave.cjs <Blue Monday pack>` for saving the scene chain and pattern selection.

## Credits and licences

- **TracksGM:** Ian Guinan. How it was made: [`tracksgm/PACK.md`](tracksgm/PACK.md).
- **Drum samples:** [GeneralUser GS](https://github.com/mrbumpy409/GeneralUser-GS) by S. Christian Collins. Licence in [`tracksgm/LICENSE-GeneralUser-GS.txt`](tracksgm/LICENSE-GeneralUser-GS.txt); keep it with any shared pack and credit "Drum samples: GeneralUser GS by S. Christian Collins".
- **Project-format code and blank project:** [circuit-tracks-tools](https://github.com/namirsab/circuit-tracks-tools) by Namir Sayed-Ahmad Baraza (MIT).
- **Format research:** circuit-tracks-tools and [ncstool](https://github.com/Ondrysak/ncstool).
- **Other code:** this repository's licence (MPL-2.0, see `LICENSE`).
- Not affiliated with Novation or Focusrite; "Circuit Tracks", "Circuit Rhythm" and "Components" are their trademarks.
