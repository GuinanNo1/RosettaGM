# Circuit2MiniTrax handoff (24 Dec 2026, retired 27 Dec 2026)

**Retired on 27 Dec 2026 at Ian's request.** The page, its scripts (`c2mt-app.js`, `c2mt-core.js`, `mtx-knit.js`, `mtx-samples.js`)
and its tests are gone from the site; the last commit with them is `93aed94`. The old address redirects to the FM-1 page: it is listed
under `retired` in `data/site.json`. To use the address again, delete that entry, put the new page in the folder, and add the tool to
`tools`. Nothing on the site links to a replacement; that is Ian's call. The notes below describe 0.1 as it was.

Stage C of Ian's order (GM sound set, MIDI2MiniTrax, **Circuit Tracks packs**). **Built as 0.1, for testing.** Checked in the
firmware's simulator with made-up projects and the repo's test packs; not tried on an FM-1, with Ian's own packs, or by ear.

## What it does

`m-vave/fm-1/circuit2minitrax/`: up to three projects of a `.circuittrackspack` become a `.mtx` for the
[MiniTraxFM backup page](https://guinanno1.github.io/fm1-minitrax/backup/). It is `tools/ct2mtx` of fm1-minitrax (Ian's, MPL-2.0)
moved into the browser. As in MIDI2MiniTrax, a backup can be added and the projects go into a copy of it.

| File | What |
|---|---|
| `js/c2mt-app.js` | the page |
| `js/c2mt-core.js` | reads a project (`readEntry`), samples (`loadSamples`), patterns, scenes and Drum 4 (`planPack`), writes (`writePack`) |
| `js/mtx-knit.js` | Circuit synth patch -> MiniTraxFM's synth voice |
| `js/mtx-samples.js` | WAV reading, cutting, resampling, the FM-1's ADPCM |
| `js/mtx-format.js`, `js/m2mt-core.js` | the `.mtx` layout and the bank planning, shared with MIDI2MiniTrax |

## Drum 4

MiniTraxFM plays three drum tracks at once (`NDL` in `app/engine.c`); a fourth is silent. So Drum 4's samples go on extra keys
of Drum 1, 2 or 3's track, with their own level, pan, pitch, sends, choke group and scene mutes. Automatic tries all three and
keeps the one that loses least; the page also offers each track, or leaving Drum 4 out. If the firmware ever plays four drum
tracks, `planProject` is the place to change.

## Differences from ct2mtx

- Better here: triplet rates, ping-pong, ties, scene mutes, late hits near a part's end, oscillator transposition, drum pitch and
  decay by the measured laws in `novation/circuit/js/pw/mixlaws.js`, levels converted between the two fader curves. A sample is
  cut only where the next hit is certain. A 9th pattern is replaced by the most similar one.
- Samples that don't fit get a MiniTraxGM kit drum when the name says what they are. Sample rate drops to 16 kHz when that keeps more.
- MIDI 1/2 start on 039 Synth Bass 1 (low notes) or 091 Polysynth Pad; the user can pick any MiniTraxGM sound.
- Synth patches are as approximate as ct2mtx's: no wavetables, ring modulation, chorus or most of the modulation matrix.
- Not carried: recorded knob movements, sidechain, distortion, EQ, reverb and delay settings, macros, random pattern order.
- MiniTraxFM limits the page counts: chords over 4 notes, two notes in one step, one timing per step, uneven rolls, 8 patterns a
  track, 32 scenes, 64 song parts.

## Tests

- `node m-vave/fm-1/tests/c2mt_check.mjs [pack[@1,4]] [--out folder]` (needs a built fm1-minitrax checkout, `./build.sh --host`):
  plays each project in the firmware's simulator and compares every note with the Circuit's; compares patches and samples with ct2mtx.
- `node m-vave/fm-1/tests/c2mt_page_check.cjs [pack] [screenshot folder]` (port 8765; without a pack, run `c2mt_check.mjs` first).
- `m2mt_page_check.cjs` needs two different MIDI files, or its second load times out (the same on `main` before this).

## To check on an FM-1

1. Restore a converted pack with a backup added: the other projects, user presets and kits are still there.
2. Notes, scenes and timing against the Circuit; Drum 4's sounds are heard and don't cut the host drum.
3. Drum and synth balance, sample quality, cut samples, stand-ins.
4. Two or three projects in one file: each loads and plays; saving on the FM-1 still works.

## Next

- Ian's hardware notes, then levels and patches by ear.
- Ideas from the plan: MiniTrax2MIDI.
