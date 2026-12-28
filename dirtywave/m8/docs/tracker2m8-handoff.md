# Tracker2m8: handoff

28 Dec 2026, 0.1. Polyend Tracker project ⇄ Dirtywave M8 song, on one page (`dirtywave/m8/tracker2m8/`). Ian asked for one two-way page for each pair of devices, as with Circuit2Circuit, to keep the number of tools down. The loaded file sets the direction.

**State:** merged 28 Dec (PR 202). Tracker to M8 plays in the M8 app (Ian, 29 Dec: both songs of `M8-test4.zip`, project files, `dirtywave/tests/`). RGM TEST 2 sounds odd on purpose: the snare is about 57 ms late in every second bar of the band parts, and at bar 17 the tempo drops from 110 to 80 BPM for a run through all the drums. Its note times match the Tracker project to half a tick (about 11 ms). M8 to Tracker needs somebody with a Tracker, and [Tracker hardware test 2](../../../polyend/tracker/docs/tracker-hw-test-2.md) should pass first, since both write projects with the same code.

## How it works

Both directions go through the arrangement (`arr`) that `m8-song.js` takes: eight tracks of cells, each a step, a tick, a sound, a pitch, a level and a length. So the preview, the song map and the M8 writer are shared with MIDI2m8 and the others.

| Way | Reads | Arranges | Writes |
|---|---|---|---|
| Tracker to M8 | `ptfile.js`, `readTracker()` | `t2m8-core.js`: `playThrough()` plays the project, `convert()` makes the sounds and cells | `m8-song.js` (`finish`, `bundleFiles`) |
| M8 to Tracker | `m8-format.js` `readSong()`, `readM8()` | `m82t-core.js`: `playM8()` plays one part of the song, `convert()` | `m82t-core.js` `writeTracker()` |

- A Tracker step is an M8 phrase row (six ticks). An M8 song with many notes between the rows becomes a project at twice the tempo, with twice the steps.
- What a step can't hold (rolls, arpeggios, envelopes the other machine lacks) is worked into the sample.
- Beat Slice drums stay slices of one sample, both ways. A song that needs more than the Tracker's 48 instruments gets its one-shots packed into Beat Slice instruments (`pack()`).
- An M8 song can have several parts with empty rows between; the page converts one at a time.
- The M8's synths can't be read as sound. Each plays a General MIDI sound, guessed from its name and changeable on the page.
- What a song uses and we don't carry is counted while it is read (`lost`) and listed in step 3.

## Taken as true, not measured

- M8 sampler start, loop start and length: fractions of 256 of the sample. Envelope attack and decay times: the same law as the release, which was measured.
- M8 `RET`: each unit of X changes the volume by 4. An empty volume column is `64`.
- M8 filter cutoff: a rough match, and it isn't in the preview.
- Song transposes, `HOP`, `GRV`, `KIL` and `OFF` follow the M8 manual's description.

## Not carried

To the M8: MIDI tracks, glide, slides, LFOs, overdrive, granular play, changes during a note. To the Tracker: tables, slides, arpeggios, random, mixer and effect commands, parameter commands other than pitch, fine, start and slice; stereo becomes mono. M8 songs from firmware before 4 are turned away with a message.

## Tests

```
node dirtywave/m8/tests/t2m8_check.mjs [Tracker project.zip | M8 bundle.zip | song.m8s ...] [--out FOLDER]
node dirtywave/m8/tests/t2m8_page_check.cjs <Tracker project.zip> <M8 bundle.zip> [screenshot folder] [light | dark | phone]   # repo root on port 8765
```

The first makes a Tracker project with one of everything, checks what it plays against sums done by hand, sends it to the M8 and back, and compares the sound at each stage. Results: M8 songs within 0.05 dB of the project on average, Tracker projects within 0.1 to 0.3 dB. An M8 song with tempo changes can drift, because the Tracker's tempo effect only has even tempos; the test allows for it.

## Next

1. A real project from a Tracker (stock and Community Edition firmware), and a try of an M8 song on one.
2. EP and M8, both ways: built, `ep2m8-handoff.md`.
