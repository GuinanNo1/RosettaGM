# RhythmDECK handoff

RhythmDECK is TracksDECK for the Circuit Rhythm: an offline player and editor in the browser.
Ian's brief (18 Dec 2026): almost exactly TracksDECK, buttons labelled as on the Rhythm; open and
play `.circuitrhythmpack` files; edit each track down to micro steps (pitch, gate, velocity); levels
and FX sends; as close to a Circuit Rhythm in the browser as we can, with extra visual editing.

## Where things are

| File | What it is |
|---|---|
| `rhythmdeck/index.html` | the page (TracksDECK's layout without the EDITOR face) |
| `js/rhythmdeck.js` | page script: pack column, macro knobs, play bar, keyboard, MIDI keys, session (IndexedDB `circuitgm-rhythmdeck`) |
| `js/rd/rpanel.js` | the Rhythm panel (fork of `js/pw/panel.js`): buttons and views as User Guide v1.0 pp. 16-18 |
| `js/rd/rproject.js` | the project model (fork of `js/pw/project.js`): load, edit, scenes, mutes, record, Save via `writeRhythm` |
| `js/rd/rplayer.js` | the player (`js/player.js` + per-hit macros, playback modes, reverse, choke) |
| `js/rhythm.js` `writeRhythm` | writes a parsed project back over its own bytes; unedited projects come back byte-identical (TEARDROP, Voodoo People DL, MACRO_TESTedit2) |
| `css/rhythmdeck.css` | track colours `--t1`…`--t8` on top of `css/tracksdeck.css` |
| `js/rd/waveed.js`, `wave.js`, `regions.js` | the waveform editor (0.10): view, sums, Start and Length after a cut |
| `js/rd/rgrid.js` | the Drum grid (0.3), Piano roll (0.4, chosen track, one note per step) and Tracker (0.7), and a lane for step values and recorded knobs |
| `tests/ui_rhythmdeck_grid.cjs` | browser test of the grid and lane, light and dark screenshots |
| `tests/ui_rhythmdeck.cjs` | browser test: hits, velocity, micro steps, macro, play, Save, Download pack, read back, reload |

Shared code changed (TracksDECK and Circuit2MIDI behave as before; their UI tests pass):
`js/song.js` `songOf(pack, entry, { sampleLocks })` keeps sample tracks' locks as per-hit macros;
`js/pw/mixer.js` takes 8-track mixes and `rhythmShape` (side chain from any track).

## What 0.1 does

- Packs: RhythmDrumGM by default (its projects are empty: project 1 opens as a new project from
  `data/RhythmEmpty.ncs`), Open pack, the three RhythmGM packs, Download pack. Projects saved here
  are kept between visits.
- Views: Sample (128 samples in 8 pages, sample flips), Sample Mode (One Shot / Gated / Loop,
  Reverse, Choke, Keyboard / Slice, slices), Note and Expanded Note, Velocity (Shift: Fixed), Gate,
  Micro Step, Probability, Pattern Settings, Patterns (chains), Mixer (mutes, Mute Recall, scenes),
  Grid FX (shown only), FX (presets, sends on the knobs), Side Chain (4 pages, source track),
  Tempo / Swing, Projects (Save to another slot), Drum Pads (hits; repeat rates not built).
- Knobs: the eight macros of the selected track (Record: recorded while playing, or written on the
  chosen step when stopped); levels, pans or sends in Mixer / FX views.
- Keys: on-screen and computer keyboard play the selected track at that note; 1-8 choose the track;
  a MIDI keyboard plays the selected track, channel 10 notes 36…48 hit tracks 1-8.

## Sample slots (0.9)
- Ian (23 Dec 2026) chose slots first (0.9), then a waveform editor (0.10) in the space of the drum grid / piano roll / tracker.
- `js/rd/samples.js` `SampleSlots` (one per pack, `pack.bank`): move / swap, set (load, paste), rename, remove, undo, redo. `eachProject` renumbers every copy of every project: the file bytes (`rhythmMapBytes` in `js/rhythm.js`), the parsed project and the open project's undo steps (`rhythmMapRefs`). References: step byte 5, tail +8, track row byte 0 (the last two can differ in hardware saves, so both are mapped). Deleting with a replacement remembers which steps it changed, so undo leaves the others alone.
- `rproject.js` `samplesChanged(slots)` drops the decoded buffers and renders again. Page code: "sample slots" in `js/rhythmdeck.js`. Rows aren't rebuilt while the mouse holds one, or a drag would lose its row.
- Kept between visits: changed slots under the IndexedDB key `samples`, written in one transaction with `edits`, which also has the renumbered projects (`saved: false` when only renumbered).
- Tests (repo root on port 8765 for the `ui_` ones): `node tests/rd_samples.mjs <packs>`, `node tests/ui_rhythmdeck_samples.cjs <pack with a project> [out dir]`. Test packs: Ian's `CircuitGM-testdata/rhythm/` and project files `circuit/`.
- Hardware checks still to do (none done by 24 Dec 2026): a pack with moved, swapped, loaded and deleted samples, sent whole with Components, loads and its projects sound right; a loaded file plays at the right pitch; a One Shot sample across a scene change (TEARDROP scenes 4 to 5, below).
- Start (0-127) begins at value / 127 of the sample, Length plays value / 127 of the sample, measured; both have only 128 steps, so a crop can't always be matched exactly. Row bytes 18-19 are perhaps their fine part, not confirmed (left alone).

## Waveform editor (0.10, 24 Dec 2026)
- View `wave` in `js/rd/rpanel.js` (`openWave(slot)`; `st.waveSlot`, null = the chosen track's sample). Opened by the Waveform button, or Edit / double-click in the Samples list. The editor is `js/rd/waveed.js` (canvas, selection, zoom, preview, keys), the sums `js/rd/wave.js`, the page's side `waveApi` in `js/rhythmdeck.js`.
- Every edit is written to the slot at once (`SampleSlots.edit`): the project plays it straight away, it is kept between visits, and the samples' undo takes it back. No Apply button, so nothing to lose by looking at another sample. Undo keeps at most 256 MB of audio.
- Start and Length after a cut (`js/rd/regions.js`): the track's own values and recorded ones are moved to play the same sound, to the nearest of 128 steps, in the files, the parsed projects and the undo steps. Tracks that also play other samples share one Start and Length, so they are left alone and named; so are tracks whose part was cut away. Slice points aren't moved: the message says so for tracks in Slice mode. Reverse (the sample) turns Start and Length round too. A track's own Reverse setting is taken to count from the sample's end, as `rplayer.js` plays it; not confirmed on the hardware.
- Back to original (0.10.1): the first edit keeps the old audio with the slot (`SampleSlots.origins`: bytes, length and which parts of it are left), and it moves, copies and is stored with the sample. Start and Length are mapped back through those parts; a track at 0 / 127 plays the whole original. Samples edited in 0.10 have no original kept. The line on where edits are kept is `waveApi.kept()`, shown as the view's prompt.
- For the resampling below: `put(slot, bytes, x)` in `waveed.js` takes any audio, but edits still go to a slot; opening audio with no slot needs its own undo and a Save to slot button.
- Tests: `node tests/rd_wave.mjs <packs>`; `node tests/ui_rhythmdeck_wave.cjs <pack with a project> [out dir] [light|dark]` (repo root on port 8765).
- Hardware checks still to do: a pack with a cropped sample whose track has Start and Length set plays the same part on the Rhythm.
- Ideas left: slice playback and editing (slice table, `circuit-rhythm-format.md` tail +438), auto slicing, a cross-fade at the loop point, then TracksDECK's 64 samples.

## Resampling (0.14, 2 Jan 2027)
- `js/rd/resample.js`: `takeChoices` (pattern, chain, scene), `takeEvents` (hits through `renderSong`), `renderTake` (the player's own `drum()` in an OfflineAudioContext), `Take` (a recording and its undo). Page side: "resampling" in `js/rhythmdeck.js`; button `takeBtn` in `rpanel.js`; the bar `.wv-take` in `waveed.js`.
- A recording is `S.take`, shown by the waveform editor under the slot name `'take'` (`TAKE`): every `waveApi` function checks `isTake`. It is not kept over a reload (the page asks before closing).
- In it: notes, velocity, the eight knobs and their locks, playback mode, Reverse, Choke (in a scene), recorded level movements relative to the track's level. Left out: level, pan, sends, side chain, Grid FX. Steps with a probability always play, as in the DECK.
- Level: divided by the 0.9 `rplayer.js` gives a full-scale sample, so velocity 127 on a plain track gives the same sound (test: -87 dB difference). Turned down only if it would clip.
- Save is off when the pack would pass `SAMPLE_LIMIT`, counting the replaced slot's own seconds as free.
- Test: `node tests/ui_rhythmdeck_resample.cjs <pack with a project> [out dir] [light|dark]` (port 8765). Not yet tried on the hardware.
- **Put on track (0.15, 3 Jan 2027):** `trackPicker` and `saveTake(true)` in `js/rhythmdeck.js`, `putTake` in `js/rd/rproject.js`, `fitPattern` in `resample.js` (the recording's ticks as up to 32 steps; longer than 8 bars can't be placed). A track with no other hits gets the sample as its own and the source's level, pan, sends and side chain; otherwise the step carries its own sample and the mix is left alone. Recorded pan and send movements aren't carried over. The project edit and the slot have separate undos. The source track is not muted; the message says so.
- Next: the tape track below.

## After the editor: resampling (Ian, 23 Dec 2026; 1 is built, 2 not started)
1. **Resample a track** (Ian: "like bouncing down a track"). Render the chosen track's pattern or scene with its knobs and recorded locks, open it in the waveform editor to trim and edit, and only then save it to a slot.
2. **Tape track.** Long samples stitched end to end on one track, so the track plays back whole as a mono recording that follows the pattern chains and scenes: one sample per stretch, each started by a single One Shot hit.
- Limits: 32 s a sample and 228.1 s a pack, mono, shared with every other sample. A track has eight patterns, each holding the same hits every time it plays, and each hit can start another sample (sample flips); a scene that repeats can reuse its sample.
- The tempo is fixed once rendered. The render sounds as RhythmDECK does, not as the Rhythm: the the Dipper is still the Circuit Tracks'. Leave the sends out of the render, or they are heard twice.
- **A working model: TEARDROP** (Ian's pack, project 1, 76 BPM; read 23 Dec 2026). What the file shows: the vocal is track 4, samples 113-120 ("TD Phrase1"-"8", 6.6 to 12.7 s), one hit each at their own pitch, One Shot, no Reverse or Choke, Start 0, Length 127, gate one step. Its patterns run at 1/4 speed, so 32 steps last 25.3 s, and hold one or two phrases:

| Scene | Track 4 | Phrase starts (s into the scene) | Ends |
|---|---|---|---|
| 3 | pattern 2 | 1 at 0; 2 at 12.6 | 12.4; 25.1 |
| 4 | pattern 3 | 3 at 0; 4 at 25.1 (step 32, micro step 6) | 9.7; **12.5 s into scene 5** |
| 5 | pattern 4 | 5 at 12.6; 6 at 24.6 (step 32, micro step 2) | 21.7; **6.6 s into scene 6** |
| 6, 7, 8 | patterns 5, 1, 6 (no hits) | | |
| 9 | pattern 7 | 7 at 9.5 | 22.2 |
| 10 | pattern 8 | 8 at 14.5 (step 19, micro step 3) | 21.1 |

- Track 3 is stitched more tightly: samples 33-46 ("TDP1"-"14") every four steps (3.16 s), each 3.35 s or longer, so the next hit always cuts the last one and there is no gap. Copy that for the tape track: make each stretch a little longer than its place.
- What that implies, not proven: a One Shot sample keeps playing through a pattern and scene change. Phrase 4 starts 0.13 s before scene 4 ends and pattern 4 leaves its first 16 steps empty for it, so if the change cut it, almost none of it would be heard; Ian says the vocal is continuous. Inferred too: the scenes play in the order 1-10 (the file was saved with only scene 2 chained).
- To check on the Rhythm: play TEARDROP scenes 4 to 5 and hear whether phrase 4 plays in full. Then, for the tape track, whether a gap or click shows where one stretch meets the next.
- At 1/4 speed a 32-step pattern lasts 1920 / BPM seconds (16 s at 120, 25.3 s at 76), so eight patterns with one hit each cover 128 s at 120 BPM; more hits in a pattern don't add time.

## Grey panel (0.8)
- Ian (23 Dec): RhythmDECK looked too much like TracksDECK in a video. The panel is now the Rhythm's grey, only in `css/rhythmdeck.css` ("The Rhythm's grey panel", `--panel` #8a8e95, `--panel-ink`); TracksDECK stays black.
- The grey comes from Ian's photo, white-balanced on the wall behind, a little lighter so the small lettering reads. Anything new placed straight on the panel needs `--panel-ink`; screens, grids and fader boxes keep their dark backgrounds.

## MIDI out (0.2)
- Shared with TracksDECK: `js/pw/midiout.js` (channels, timing, notes off), `js/pw/midiui.js` (toggle and ⚙ MIDI dialog), hook in `js/player.js` `schedule()`. Tracks 1-8 go out on channels 1-8 at the step's note; muted tracks don't send. Test `node tests/ui_midiout.cjs [out] [pack with songs]` (fake Web MIDI output). Not yet tried with real gear.

## Editing tools (0.6)
- Ian (19 Dec) chose option A of three mock-ups (project files `circuit/mockups/deck-editor-option-A/B/C.png`) and wants option C, a Tracker view (one row per step, every value as text), as an extra view beside Drum grid and Piano roll: built in 0.7. TracksDECK gets the same tools once Ian is happy with RhythmDECK.
- Undo: `RhythmProject` keeps copies of the project (`resetHistory`, `commit`, `mark`, `undo`, `redo`); `edit()`, `mixEdited()`, `sceneEdited()` and `recRefresh()` commit. One undo step per gesture: `rpanel.js` calls `mark()` on each press, key and run of wheel turns. Load and Revert clear it.
- Step views: Sample and Note pads follow the grid's clicks (empty adds, hit plays and chooses, double-click removes, Shift-click to Micro Step view); the inspector (`buildInspector` in `rgrid.js`) also sits under the LCD there.
- Tracker (0.7, mock-up option C): third mode of `buildGrid` in `rgrid.js` (`paintTracker`, `.rtrk`; styles `css/rhythmdeck.css` "Tracker"). One row per step of the chosen track, a mini grid of all eight tracks; the lane is hidden in this mode, the inspector stays. Keys turn with the layout: ↑↓ step, ←→ track. The Locks column shows each knob's first value on the step through `lockText` (… when it changes within the step). 0.7.1 (Ian): rows fit the pattern at 100%, the list follows the play head, the wheel edits only the chosen row. 0.7.2 (Ian): the tracker is only as tall as the pads plus the step box (`rpanel.js`, `lastInspH`), so the side buttons stay near square; 16 rows fit, 17-32 scroll. Not built from the mock-up: Copy / Paste, typing straight into a cell (the inspector does that), Shift+Enter micro sub-rows. Test `tests/ui_rhythmdeck_tracker.cjs`.
- Ported to TracksDECK 0.36 (`js/pw/roll.js`, handoff `docs/tracksdeck-editing-handoff.md`).
- Step views (0.7.5): `padMove` in `rpanel.js` (←→ keys and the box's ◀ ▶, turns the 1-16 / 17-32 page); `.cursel` ring on the chosen step pad in Sample and Note views. Test `tests/ui_rhythmdeck_padsel.cjs`.
- Zoom (localStorage `circuitgm-rhythmdeck-zoom`), inspector, keys, micro-step presses: `js/rd/rgrid.js`; styles at the end of `css/rhythmdeck.css`. Test `tests/ui_rhythmdeck_edit.cjs`.

## Effects (0.13, 27 Dec 2026)
- Measured on Ian's Rhythm: what was found and what is still assumed is in `docs/circuit-rhythm-calibration.md` "Effects".
- `js/rd/fxlaws.js` has every law as plain numbers. `js/rd/rmixer.js` (`RhythmMixer`) puts the Rhythm's reverb and delay into the mixer shared with TracksDECK, whose sound is unchanged. `js/rd/gridfx-worklet.js` plays the Grid FX (`GridFxCore`, no Web Audio in it), put in by `mixer.insert()` before the Master Filter the first time a pad is pressed; `js/rd/gridfx.js` has the pads (hold, Latch on pad 16, last pressed of a type counts). Latch is not saved in the project (tail +1064 may be it).
- **Next:** 1) Done: Ian is happy with 0.13 (27 Dec). 2) Done: TraxVST 0.4 and TraxMOVE 0.3 have them (`docs/traxvst-handoff.md`); change both together. 3) Editing Grid FX on the macros. Keep recordings and summaries out of the repo.
- **Porting to TraxVST / TraxMOVE** (`vst/core/`; Rhythm packs only, the Tracks keep their own effects):
  - Laws and tables: `js/rd/fxlaws.js`. Per track: sample, Distortion, HP, LP, then velocity, level, pan and sends (`rplayer.js`). Mix: reverb and delay
    returns, Grid FX, Master Filter (`rmixer.js` `insert()`).
  - Distortion's 0.568 is in sample values (full scale 1), before the 0.9 the DECK gives a full-scale sample. The Grid FX core sits after that 0.9 (`FULL`), which
    matters for Digitise's steps, crackle and hiss.
  - Reverb: `reverbImpulse()` makes noise with four bands, each with its own fall, and the DECK convolves with it. A plugin that can't afford up to 10 s of convolution
    needs another tail held to `rhythmReverb()`'s band times and levels.
  - Delay: feedback is negative. Web Audio's 128-sample loop correction in `rmixer.js` isn't needed in C++.
  - Grid FX: `GridFxCore` in `js/rd/gridfx-worklet.js` is plain code to port as it stands (`set`, `start`, `stop`, `sync`, `process`). It takes the random
    source as an argument, so both versions can be compared sample by sample.
  - Numbers to hold the port to: the recorded values in `tests/rd_fx.mjs`. The two recordings' summaries are in the project files under
    `circuit/rhythm-fx/` (not for the repo).
- Tests: `node tests/rd_fx.mjs`; `node tests/ui_rhythmdeck_gridfx.cjs <VoodooFX pack> [out dir]` (repo root on port 8765).

## Sound: measured and guessed

0.1.1 follows the Circuit Rhythm calibration of 19 Dec 2026 (`docs/circuit-rhythm-calibration.md`,
scripts `tools/rhythm-calibration/`): level and velocity linear
amplitude, pan linear balance, sends linear (`rhythmSendGain`), Tune 0.2 semitone a step, Start and
Length linear across the sample, Slope, track LP / HP corners, Resonance (LP only, peak in dB), master
filter (`rhythmMasterFilter`), and since 0.13 Distortion, reverb, delay and Grid FX (see Effects above). Still the Circuit Tracks' or guessed: side-chain (Dipper) shapes,
playback modes, the master compressor.

Locks: RhythmDECK plays an unlocked step at the knob's value. Stock firmware 5706 keeps the last
lock until the knob is turned (Arrhythmia, github.com/llcoolkm/arrhythmia, MIT,
`docs/dev/design/plock-fix.md`). If Ian's songs rely on the stock behaviour, add a switch.

## Open items

- Fixed in 0.7.4: decoded samples (`player.drumBuffers`, keyed `s<slot>`) survived a pack change, so a second pack played the first pack's samples in the same slots. `load()` now clears them when the pack object changes. Test `tests/ui_rhythmdeck_packswitch.cjs <pack> <pack>` (Ian's Red Hot Car then Wii Shop showed it).

- Track row bytes 2-5 (reverse, choke, slice, slices) are inferred, not confirmed by a save.
- Slice playback, drum pad repeat rates, Grid FX editing.
- 0.5 (PR 130, not merged when written): double-click a pattern in Patterns view to edit it in the grid / roll (`st.gridFocus` in `js/rd/rpanel.js`); the lane title names the pattern shown and the one playing. TracksDECK 0.35 in the same PR: its Patterns hint now mentions the double-click (built in 0.16), and its automation lane names the pattern.
- Known test failures, the same on main before PR 130 (not looked into): `tests/ui_roll.cjs` "dragging moves it to step 2, one row down" (run with a pack that has projects, e.g. one `ui_tracksdeck.cjs` saves); `tests/ui_tracksdeck.cjs <out dir>` times out waiting for the Download pack download. Run `ui_tracksdeck.cjs` with an out dir, or it writes into `novation/circuit/undefined/` (already committed there by an earlier run; safe to delete with Ian's OK).
- Drum grid (0.3) and Piano roll (0.4) done (Ian asked for step parameter editing as in TracksDECK, and both buttons on every track). Ideas left: drag a hit to move it in the drum grid, copy and paste of steps. Double-clicks are detected in the press handler: the repaint after the first press stops the browser's dblclick.
- Help page: done (`rhythmdeck/help.html`, 24 Dec 2026).
- Hardware check: a project saved here loaded onto the Rhythm with Components.

## Research sources

- CIRCUIT-REMIX (Ghillermo, MIT): track parameter order (play mode, reverse, choke).
- Arrhythmia (llcoolkm, MIT): lock carry-over on stock firmware; projects have an 880-byte spare
  tail Arrhythmia uses for its own block (`docs/dev/design/project-extension-block.md`).
  `writeRhythm` copies unedited bytes, so that block survives a save here.
- No code from either was copied.

## Help text (0.7.6, 22 Dec 2026)

Behind an i button beside Drum grid / Piano roll / Tracker: `js/pw/infotip.js`, `setHint(help, prompt)`; see "Help text" in `docs/tracksdeck-editing-handoff.md`.

## Notes light up while playing (0.7.7, 22 Dec 2026)

See the section of the same name in `docs/tracksdeck-editing-handoff.md`; Sample view lights the sample pad.

## Scene chains (0.9.1, 24 Dec 2026)
- Mixer view: double-click the first scene (it flashes, state in `js/pw/scenechain.js`, `SceneChainPick`), then click or double-click the last. Shared by both DECKs. The first click still plays the scene at once. Clicking the flashing scene again, Esc, another view or another project cancels. ⌘/Alt-click on the last scene, or holding one pad and pressing another by touch, still work.
- The chain is one run, first to last scene (`sceneChain`, two bytes in the project), written by Save. Not an undo step. Test: `node tests/ui_scenechain.cjs`. Not yet tried on the hardware.
