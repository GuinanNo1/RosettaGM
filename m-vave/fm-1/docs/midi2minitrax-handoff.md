# MIDI2MiniTrax handoff (24 Dec 2026)

Stage B of Ian's order (GM sound set, **MIDI2MiniTrax**, Circuit Tracks packs). **Built as 0.1, for testing.** Checked with the
firmware's own code in its simulator; not yet tried on an FM-1 and not judged by ear.

## 0.3, 2 Jan 2027: the sampled sound set

Ian's idea: a sampled GM set beside the synthesised one, only the samples a song needs in its `.mtxpack`. Simulator-tested; not on an
FM-1, not judged by ear.

- Step 3 has "Sound set": Synthesised (0.2's) or Sampled, and each track can be switched on its own (Circuit synth, Basic synth, Sampled).
  The samples table plays each sample as stored and as it was, sets its quality (32 to 8 kHz), leaves it out (an instrument goes back to
  its synth, a drum goes silent) and shows the room; "Make them all fit" lowers the qualities. The download stops while they don't fit.
- **Not on the rytm engine** (Ian's suggestion): its keys are 11 pads with one pitch each, a sample plays once, a chord needs a pad a note, and
  tracks 1 to 4 can only be kits when all eight are. LOOM-8's own **sample** engine (`EG_SAMPLE` 6) is still in MiniTraxFM 1.0: one bank
  sample at any note, in chords, round its loop, with an amp envelope. No firmware change. But 1.0's ENGINE lists leave it out: after
  picking another synth on such a track, only loading the project again brings the samples back. Worth adding to a later firmware.
- Sounds: EP_GM's WAVs (GeneralUser GS) with TrackerGM's program list and release times. **One recording per part**, the one nearest
  the part's notes: far from it the sound gets thin or dull. Sample locks per step could pick a second recording later.
- `js/m2mt-sampled.js`: choose, cut, store (a loop is fitted to whole samples by shifting the rate), and the track's parameters.
- The bank holds 230 KB, 32 samples; a second at 22 kHz is 11.7 KB, a typical instrument 18 KB, a long decaying one 32 KB.
- **Fixed: every drum played the wrong sample** on MiniTraxFM 1.0 in 0.2 (and MiniTraxGM 0.2's demo and its three clips): user samples
  start at 17 (`SMP_NFROWS` in `app/dsp/sample.h`), not 16. The kick was the firmware's own last sample, the snare kick 2, the closed hat
  the clap. Since which firmware: not known. Files made with 0.2 must be converted again.
- A file without a backup now holds only the samples it plays, not the whole kit.
- Tests: `node m-vave/fm-1/tests/m2mt_sampled_check.mjs [out.wav]` (also writes `out.mtxpack`), `m2mt_sampled_page_check.cjs <song.mid>
  [shots dir]` (port 8765); `sampled-song.mjs` is their song.

## 0.2, 30 Dec 2026: today's sounds, and a preview through the firmware

- `js/m2mt-fw.js`: the `.mtx` that `m2mt-core.js` writes (project format 21) is restored in MiniTraxFM itself
  (`circuit2minitrax/standard.wasm`, brought by Circuit2MiniTrax), which gets the sounds as `param` commands, saves each project and
  makes the backup: the download is an `.mtxpack` (backup version 3). The song preview and the ▶ of step 3 play that same file.
- Tracks 1 and 2 play the TracksGM patch of the instrument on the firmware's Circuit engine; "Basic synth" beside it goes back to
  MiniTraxGM. The Circuit engine is 12.7 dB louder, taken off the track's level. By EP_GM's spectrum the basic sounds are the closer
  ones (6.8 against 11.5 dB on the 71 that always worked); Circuit is the default because Ian chose it. By ear: not judged yet.
- The 57 sounds that were silent are remade on knit by `tools/make_minitraxgm_knit.py` (MiniTraxGM 0.2). Effects such as Agogo, Bird
  Tweet and Applause are the weakest.
- Not yet: `.mtxpack` files as the backup to add to, one of this page's own included ("Add another song" works within a visit); more
  than three projects; a choice of drum set.
- Tests: `node m-vave/fm-1/tests/m2mt_fw_check.mjs [song.mid]` (every sound on both synths, whole files) needs no firmware checkout.

## Findings, 30 Dec 2026 (0.1.1, before 0.2)

Ian played a song from the page on their FM-1: it works, but sounds quite different from the preview.

- **The song preview never used the FM-1's sounds.** It plays General MIDI samples (GeneralUser GS).
- **57 of the 128 MiniTraxGM sounds are silent on today's firmware.** They use LOOM-8's rayon (28), bellows (4), cane (13) and voile (12),
  which MiniTraxFM left out; `synth_note_on` in `app/dsp/synth.c` starts no voice for them (rendered in the firmware: no sound at all). The 64 knit and 7 jacquard sounds keep their engine. The page's sound clips were made with the old engines.
- **"Keep what's on your FM-1" can't read today's backups**: they are `.mtxpack`, backup version 3 with eight projects; `readMtx` takes
  version 1 with three only. So a sent song replaces every project.
- The kit has one drum set (Standard). Every track can be a kit now (`NDL` 8 in the standard build), so track 8 is free to use.
- The firmware's Circuit engine plays Circuit Tracks patches on tracks 1 and 2 only (`CT_NTRK`). `circuit2minitrax/` here already runs the
  firmware as WebAssembly for its preview and writes `.mtxpack` files that keep other projects.

## What it does

`m-vave/fm-1/midi2minitrax/`: a MIDI file becomes a `.mtx` for the
[MiniTraxFM backup page](https://guinanno1.github.io/fm1-minitrax/backup/): up to four instrument parts on tracks 1 to 4 with
MiniTraxGM sounds, drums on tracks 5 to 7, patterns, scenes and song mode. A restore replaces everything on the FM-1, so the
page takes the user's own backup and puts the song in a copy; other projects, user presets and samples stay.

## Files

| File | What |
|---|---|
| `js/mtx-format.js` | **The whole `.mtx` layout** (project format 21): container, CRCs, packing, tracks, patterns, song, sample bank. If a firmware change (the feature strip, for example) moves a field, change it here only. |
| `js/m2mt-core.js` | Part picking, drum plan, cutting the song into patterns and projects, writing the file. No page code. |
| `js/m2mt-app.js` | The page. |
| `data/minitrax-base.mtx` | Empty start file: default project, 16 GM user presets, the full GM kit. Remake: `tools/make_minitrax_base.py`. |

## How a song is cut

- Every song part restarts all tracks at step 1 and is counted in bars of 16 sixteenths, so parts are 64, 48, 32 or 16
  sixteenths. 3/4 and 12/8 use 48. 5/4 and 7/8 use 64, which is right in time but not on the song's bar lines.
- Limits per project: 8 patterns a track, 32 scenes, 64 parts, 4 notes a step, 96 lanes. When 8 patterns aren't enough the
  tool first treats near-equal bars as the same (same notes, then a little freer on velocity and length), then carries on in
  the next **empty** project. MiniTraxFM doesn't chain projects: the player loads the next one.
- Notes on one step share velocity and length; drum keys get their own velocity through lanes.
- Timing is kept to 1/24 of a step (nudge). Not carried: pitch bend, tempo changes, later program and controller changes.
- Drum track 8 stays empty: the firmware sounds only three drum tracks.

## Tests

- `node m-vave/fm-1/tests/m2mt_check.mjs [song.mid ...] [--half] [--exact] [--out DIR]`: format round trips, then (with a
  `fm1-minitrax` checkout built with `./build.sh --host`) a restore in the simulator and the played notes against the song.
  24 Dec: 6 songs, every note there, no extra ones, at most 6.6 ms off; same with 32nd steps.
- `node m-vave/fm-1/tests/m2mt_page_check.cjs <song.mid> [second.mid] [screenshot dir]` (repo root on port 8765).
- `PAGE=m-vave node tests/loadstep_check.cjs`.

## To check on an FM-1

1. Back up on the backup page and keep that file.
2. Convert a song **with that backup added** and an empty project picked, restore it, press SEL when asked, load the project
   and press PLAY. Is the order right, is it in time, do the sounds and drums fit, are the drums too loud or too quiet?
3. Are the other projects and user presets still there?
4. A long song: does project 2 carry on where project 1 stops?

## Ideas, not started

- Put a part with more than four notes at once, or more than 8 patterns, over a spare synth track.
- Edit patterns on the page; bring pitch bend or volume rides across as lanes.
- Drum levels: rendered songs peak at about -8 to -14 dB; set them by ear on the hardware first.

## Next: C, Circuit Tracks packs on a web page

**Built as Circuit2MiniTrax 0.1, retired on 27 Dec 2026**: see `circuit2minitrax-handoff.md`.

`ct2mtx` in fm1-minitrax already converts packs. A web version can use `js/mtx-format.js` for the file, the backup box and
bank planning (`planBank`, `buildMtx`) from this tool, and `novation/circuit/js/pack.js` + `song.js` to read packs.
Packs that use Drum 4 need a warning or a merge onto Drums 1 to 3.
