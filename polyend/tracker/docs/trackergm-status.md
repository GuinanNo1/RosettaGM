# TrackerGM status and handoff

Polyend Tracker family (original Tracker, Tracker+, Tracker Mini), Community Edition firmware.
Started 8 Dec 2026 after a feasibility study (Claude Doc "Polyend Tracker CE: RosettaGM
feasibility"). Ian doesn't own a Tracker; a friend does, so every hardware test goes through the
friend.

## Start here (24 Dec 2026)

**TrackerGM 0.1 and MIDI2Tracker 0.1 are built.** Everything is checked against the CE 1.1.1 source and in a browser;
**nothing has been on a Tracker yet**. Next is [hardware test 2](tracker-hw-test-2.md), for Ian's friend.

| Piece | Where |
|---|---|
| Sounds: list of key ranges, roots, loops, levels | `data/trackergm.json`, made by `tools/make_trackergm.py <GeneralUser-GS.sf2>` (needs FluidSynth) |
| Instrument audio | the site's own EP_GM recordings (`teenage-engineering/ep/pack/EP_GM/inst/`), cut in the browser |
| Drum kits | `pack/kits/*.wav`, 8 kits of 47 drums from the same script (21 MB) |
| Cutting, tuning, loops, `.pti` | `js/tgm.js` |
| MIDI to patterns and instruments | `js/m2tr-core.js` |
| Preview (same samples, one voice a track) | `js/tgm-play.js` |
| Pages | `pack/` + `js/trackergm-pack.js`, `midi2tracker/` + `js/m2tr-app.js`, `css/tracker.css` |

Tests, from the repo root:

- `node polyend/tracker/tests/m2tr_check.mjs [song.mid ...] [--out DIR]`: every range and kit with the firmware's
  Snap to zero, then songs converted, read back from the files and compared with the MIDI notes and tempo.
- `node polyend/tracker/tests/tracker_page_check.cjs <song.mid> [screenshot folder]` (repo on port 8765).
- `node polyend/tracker/tests/tracker_format.mjs`: file layouts.

How MIDI2Tracker decides:

- **One instrument per key range used** (a Tracker instrument has one sample). Advanced can use one per part.
  Over 48 instruments or over the memory, it gives up, in this order: unused drums, separate pans, rarely used key ranges.
- **Tracks:** drums get 1 to 3 tracks, whichever loses the fewest notes; then the bass; then the rest. Parts that only
  double another part start left out when there are more than four. Notes that don't fit borrow a resting track.
- **Volume:** the step's volume carries velocity, CC 7, CC 11 and the sound's measured level, because it replaces the instrument's.
  A computer mix of nine demo songs peaked between 2.5 and 6.5 dB over full scale before the Tracker's 6 dB of extra headroom.
- **Dense songs lose notes:** 9 to 23% on the GeneralUser demo songs, mostly inside chords. The page counts them per part.
- MIDI files have no pattern repeats when played by hand, so most songs use one pattern per 4 bars.

**Tracker2m8** (28 Dec 2026, `dirtywave/m8/tracker2m8/`) converts projects to Dirtywave M8 songs and back; handoff
`dirtywave/m8/docs/tracker2m8-handoff.md`. Its `playThrough()` (every pattern, roll, chance and swing, as notes in time) is most of what Tracker2MIDI needs.

Next: the friend's test; pitch bend (glide and slide effects); Tracker2MIDI (plan below); Circuit packs as a source.

## Done (8 Dec 2026)

- `js/ptfile.js` 0.1.0: reads and writes `.pti` (mono and stereo), `.mtp` (writes version 6 for
  CE, or version 5 with 16 or 12 tracks for stock firmware; reads both) and `project.mt` (CE
  layout, structure version 18). `projectFolder()` lays out `Projects/<name>/`.
- Layout taken from the CE source by `tools/dump_layout.py` (ARM compile). The tests check
  every offset, and check that our default instrument and default project values are byte for byte
  the firmware's own (`defaultInstrumentParams`, `getDefaultValues()`). That check already caught
  one wrong guess (the sends-mode default).
- Format notes: `docs/tracker-file-format.md`.

## Not known yet (needs the friend's Tracker)

- Whether a project written by us opens without errors on hardware (all three models).
- Whether stock-firmware projects load in our reader. Since 28 Dec `readProject()` takes structure versions 12 to 18
  (the older ones only lack fields at the end), but no real older project has been tried.
- Loop behaviour with snap to zero on (see the format notes), and the frame accuracy of loop points.
- Memory: how many GM instruments fit on the original Tracker (11.25 MB) with and without streaming.

## Plan

1. **Hardware test 1** (built 8 Dec, replaced by test 2): `docs/tracker-hw-test-1.md`. Piano
   (one-shot), Drawbar Organ and String Ensemble (forward loops on left-channel zero crossings), the
   GM kit as one Beat Slice instrument, four synthetic patterns. Made by `tools/make_test_audio.py`
   (FluidSynth via `teenage-engineering/ep/tools/fsrender.py`, stereo) and `tests/make_hw_test.mjs`. The zip is in
   the project files (`polyend/tracker/RGM-Tracker-Test-1.zip`). Finding while building it: GeneralUser's
   layered strings never repeat exactly (best loop match 0.26 against 1.0 for the organ), so pads
   rely on the 0.1 s crossfade.
2. **TrackerGM pack** (done, 24 Dec): 128 `.pti` (`001 Grand Piano.pti` … `128 Gunshot.pti`) plus `GM Kit.pti`
   (Beat Slice, GM notes 35..81 = slices 0..46, so tracker note = GM note − 11). Pack page and
   release zip like EP_GM and MaschineGM.
3. **MIDI2Tracker** page (done, 24 Dec): MIDI reader shared with the other families. Quantise to 4 steps per
   beat, put the late part of each note in micromove (0..100 = 1..48 ticks, only later), velocity
   in the volume column. Each channel gets as many sample tracks as its peak polyphony (8 tracks
   in all), with drums spread over tracks that share the kit. Cut the song into 128-step patterns
   with a playlist, and write a zip that unpacks into `Projects/`.
4. **Tracker2MIDI** page: `readProject` + `readPattern` → one MIDI track per Tracker track, tempo
   and tempo FX, volume and micromove applied, GM program guessed from instrument names; samples
   as a zip.

## Questions for the friend

1. Which model, and which firmware (stock version, or CE 1.0 / beta)?
2. A few project folders zipped straight off the card (`Projects/<name>/`): a simple one, one with
   slices, one with MIDI tracks. Stock-firmware saves are most useful if they haven't moved to CE.
3. One instrument saved as `.pti` with a forward loop, plus the WAV it came from.
4. Later: copy our test project to `Projects/`, open it, play it, save it and send the folder back.

## Licences

CE is MIT (with a no-whole-clone clause, and proprietary prebuilt `.psyn` synths we never touch).
We copy no CE code into the repo: `dump_layout.py` includes the headers and, at run time, a
temporary copy of `getDefaultValues()`. Community tools seen (not used): DataGreed
polyendtracker-midi-export (MIT), simoianni Polyend-midi-to-mtp, Polyend Tracker Studio,
jaap3/pti-file-format (Unlicense).
