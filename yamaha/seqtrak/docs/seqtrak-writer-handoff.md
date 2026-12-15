# SEQTRAK writer: MIDI2Seqtrak + Tracks2Seqtrak (handoff, 16 Dec 2026)

Start here for the next SEQTRAK thread. Ian chose (16 Dec 2026) to build a **draft** of both pages now,
tested only against `tests/fake-seqtrak.js`; James can test on hardware **after Christmas**, not before.
Read `seqtrak-status.md` first (Probe results, Seqtrak2MIDI 0.1, DrumKit keys) and Ian's SEQTRAK user
guide on his Mac (`~/Documents/Claude/Yamaha/Seqtrak/`, ask for folder access) for front-panel facts.

## State now

- Merged: SEQTRAK Probe 0.1 (read only), Seqtrak2MIDI 0.1 (PR 107; reads, its only write is Pattern
  Select), findings from James's two Probe logs (PR 106, PR 112). Logs: project files `seqtrak/probe-logs/`.
- Known from hardware (James, OS 2.00): framing, replies, project list, track types, piano rolls, scenes;
  DrumKit keys 1-7 = notes 60-66 (element = note − 60); a Drum-type track plays from note 60.
- **No write has ever been run on James's unit.** Every write fact comes from seqtrak-docs
  (`verified on hardware` there, on the author's unit).

## The recipe (seqtrak-docs `docs/14-song-mode.md` §5 "Suggested order", plus `04`, `13`)

1. Select the target project: Bank Select MSB 64, LSB 0, Program Change = slot. Read `01 10 15` back and
   **refuse unless it is the slot the user picked**; re-check before every batch (all edits hit the current
   project, whichever that is).
2. Check sequencer stopped (`01 10 20` = 0), not sampling (`01 10 22` = 0), not in Song mode.
3. Re-type drum tracks needed as synths (`13-track-types.md`), one at a time, waiting for `01 33 01`; then set
   each converted track's sound with `01 1p 33` (re-typing resets it).
4. Per track and pattern: Pattern Select `30 5p 0F` (**read back; refuse on mismatch**: an unreachable slot
   silently lands on pattern 3 and overwrites it), length `30 5p 16+2n`, clear `01 1p 37`, then notes:
   step record `70 tt 00` on Drum-type tracks, piano roll `22` (drum parts 0-6) / `72` (synth block, local
   index 0-3) elsewhere. Patterns 4-6 need Pattern Select Mode `30 40 79` = 1 first.
5. Tempo `30 40 76`, master step, swing, scale, key.
6. Scenes `71 1p 01` per (scene, track).
7. Save `01 32 00` data `01`.

Pace 2 ms a message, retry reads (about 1 in 10 dropped). Traps: `01 31 xx` defragments, `01 34 00` is a
factory reset; never send either. Extend the guard in `stk-sysex.js`: a write whitelist (`isAllowedWrite`)
next to `isReadOnly`/`isPatternSelect`, and the fake must reject anything outside it.

## Plan

- **Shared core `js/stk-write.js`** (no DOM): takes a song `{ tempo, tracks: [{ part, type, sound, patterns:
  [{ steps, notes: [{ time, note, vel, gate }] }] }], scenes: [[pattern per track]] }` and writes it with the
  recipe. Fit to the limits: 11 tracks (7 drum, re-typable; SYNTH 1/2; DX; SAMPLER), 6 patterns, 1-128 steps,
  16 scenes; dedupe identical patterns, merge 64-step pairs (`14-song-mode.md` "Capacity").
- **MIDI2Seqtrak**: shared MIDI reader `novation/circuit/js/midifile.js`; drums by GM note to the 7 drum tracks
  (or one DrumKit), melodic parts to SYNTH 1/2, DX and re-typed PERC tracks; sections like MIDI2Maschine's.
- **Tracks2Seqtrak**: Circuit pack reader `novation/circuit/js/pack.js` + `song.js`; reuse the Circuit render
  idea of `roland/sh-4d/js/c2sh-core.js` (`circuitSong`) to get a song, then the shared core. Circuit patches
  don't carry over: each synth gets a SEQTRAK preset.
- **Sounds: a preset picker first (Ian, 16 Dec 2026).** The draft gives each SEQTRAK track a picker over
  the factory presets in `data/seqtrak-presets.json` (filtered by engine: Drum presets for drum tracks,
  Synth/DX for melodic ones; search or category list), with a simple suggested default from the source's GM
  program or drum note via name/category words (Seqtrak2MIDI's `SYNTH_WORDS` / `DRUM_WORDS` in `js/s2m-core.js`,
  reversed). Preset number = Bank MSB 63, LSB × 128 + program + 1. The full SeqtrakGM map
  (`data/seqtrak-gm.json`, GM program -> chosen preset, tuned by ear with James) comes later and then fills the
  picker's defaults.
- UI: user picks an **empty** slot; the page warns that the slot is overwritten and suggests a backup in the
  SEQTRAK app first. Site entries in `data/site.json` (`to: ["seqtrak"]`), then `python3 tools/build_site.py`;
  light + dark screenshots with the PR.
- Tests: extend `tests/fake-seqtrak.js` to accept the whitelisted writes and keep state, then read the result
  back with `readProject()` from `s2m-core.js` (round trip MIDI → SEQTRAK → MIDI).

## Open questions (for James after Christmas)

- Piano-roll time origin: step centre (seqtrak-docs) or step start (James's logs). Writes should use what
  reads back on his unit; until then write `step*120 + 60` as seqtrak-docs says.
- DrumKit element names (`18 00 02`) and whether writing a DrumKit is worth it vs. 7 Drum tracks.
- First hardware test: one short song into an empty slot, then Seqtrak2MIDI to read it back.
