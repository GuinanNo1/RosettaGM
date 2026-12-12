# SH4dGM handoff (12 Dec 2026)

## State (PR 79)

- **MIDI2SH4d 0.5** (`roland/sh-4d/midi2sh4d/`): your SH4d.svd + a MIDI file -> patterns. Parts 1-4 + R
  (rhythm), tone picker (group = OSC model, then name; user tones from the backup), 49-kit picker,
  GM ▶ previews (EP_GM samples), Simple/Advanced, chained patterns ending on a blank 2-bar pattern
  (Chain Length OFF), saves `SH4d.svd`.
- **SH4d2MIDI 0.4** (`roland/sh-4d/sh4d2midi/`): ticked patterns or a whole chain -> MIDI; track per
  part and tone with a GM instrument picker and ▶; rhythm part on channel 10.
- Core `roland/sh-4d/js/sh4d-core.js`, UI bits `sh4d-ui.js`, tone + kit list `data/sh4d-tones.json`,
  format `docs/sh4d-file-format.md`, test `node roland/sh-4d/tests/sh4d_check.mjs <SH4d.svd>`.

## MIDI2SH4d 0.6 (pattern views, 12 Dec)

Step 5 has two views (`js/patview.js` at the repo root, shared with MIDI2t8; styles `.viewtabs`,
`.patpick`, `.pgrid` in `css/app.css`): **Edit single pattern** (group + number pickers, Pattern name
box written to the 16 name bytes, part buttons 1-4/R, piano-roll grid: click adds a one-step note at
gate 80, click on a note removes it with its ties; looped Play/Stop, Clear part, Undo) in Simple and
Advanced, and **View all patterns** in Advanced only. Edits change the arranged pattern objects, so
the preview and the saved file pick them up; any rebuild drops them. Untested on hardware.

## Confirmed on Ian's SH-4d (fw 2.00, 12 Dec)

Restore under the name SH4d.svd; 64-step patterns, tempo, tones, ties; a 4-pattern chain + silent
end pattern; drums on the rhythm part with TR-707 Kit.

## Test files

Ian's Mac `~/Documents/Claude/Roland/SH-4D/`: backup-1..4.SVD (backup-4 = chain test), patched test
`patched/midi2sh4d-3-04/SH4d.svd` (Assault on Precinct 13 bars 23-38, 3-04..3-08); project files
`sh4d/`.

## Open / next

- Hiss heard after the test: the test file used NothinButTheRain (picked by hand in the test, not a
  default; a rain/noise pad). Check whether a default tone is noisy if it happens again.
- Per-part Scale (1/8, 1/32, triplets) not read; tools assume 1/16.
- User kits (MSB?) and kit instrument names; motion/CC data; step bytes 24-51.
- SH4dGM: 128 GM user tones and GM kits need the tone format (PATc records, 0x800 bytes each).
- Circuit2SH4d / Move2SH4d could reuse `arrange`/`writePatterns`.

## Circuit2SH4d 0.1 (12 Dec)

`roland/sh-4d/circuit2sh4d/`, core `js/c2sh-core.js`, page `js/c2sh-app.js` (a copy of MIDI2SH4d's page
with step 2 swapped for pack + project + scene order). The project's scene order (chain by default;
Advanced: every used scene or "1-4, 2x2") is rendered with CircuitGM's `songOf`/`renderSong` (scene
mutes on, swing off) into a parseMidi-shaped song, so `arrange` and `writePatterns` are MIDI2SH4d's.

- Parts: Synth 1, Synth 2, MIDI 1, MIDI 2 -> 1-4; Drum 1-4 -> R. Circuit Rhythm: unpitched tracks -> R,
  pitched -> 1-4, per-octave renders of one sound ("juno strings 2 F6", C4 = 60) share a part and
  are shifted to real pitch.
- Drums: GM note per sample from Circuit2MIDI's name guess; notes outside 36-62 go to the drum
  track's usual instrument (D1 kick, D2 snare, D3 closed hat, D4 clap) or a free kit note (warned).
- Tones: `gmTone` of the TracksGM patch number / `guessProgram(name)`; MIDI 1/2 bass if the line is
  below C4, else lead. When SH4dGM lands, change `gmTone` (or its table) and both tools follow.
- Test: `node roland/sh-4d/tests/c2sh_build.mjs <SH4d.svd> <pack[@n]> [out.svd] [4-01] [64]`.
- Hardware test file: project files `sh4d/circuit2sh4d-test-4-01/SH4d.svd` = the confirmed
  MIDI2SH4d test backup + I Feel Love (I Feel Love DL pack, project 1) at 4-01..4-10 (4-10 blank).
  Untested on hardware.
- Open: pattern per scene (one scene never shares a pattern with the next; repeated scenes via
  Chain Length), swing, 1/8 or triplet patterns, drum note editing on the page.
