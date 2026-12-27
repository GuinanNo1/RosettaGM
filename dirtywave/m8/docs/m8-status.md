# Dirtywave M8: handoff

Started 27 Dec 2026 (Ian's idea, overnight). First versions of four tools, 28 Dec 2026: m8_GM, MIDI2m8, Circuit2m8, Move2m8. **Nothing has been loaded on an M8 or in the app yet.** Ian has no M8; they can test with Dirtywave's own app, **M8 Music Tracker** (iPhone and iPad), whose songs and bundles work on the hardware too. "M8C" is only a remote display.

## How it works

- `js/m8-format.js`: songs, instruments and WAVs. `js/m8-song.js`: the shared arranger. Its input is Circuit2MPC's song of parts and sequences (`fitSong`), or cells made straight from MIDI2Tracker's arranger (`m2m8-core.js`). Its output is phrases, chains, at most 128 instruments and their samples (`finish`, `bundleFiles`).
- **One note at a time per track.** Chords go on free tracks first. What doesn't fit is recorded as a "chord sample"; the same shape within 3 semitones reuses the recording. Over 128 instruments, the least used chords become their top note.
- **Pitch.** An M8 instrument has no root note, so each recording is moved to a C and its notes keep their names (perhaps in another octave).
- **Levels.** Each sample is written so its loudest note is at V 7F and the whole song peaks at full scale.
- **Song view.** One row per scene (Circuit, Move) or four bars (MIDI). A song with more than 255 phrases becomes several songs in one bundle.
- Drums: each drum is an instrument of its own in songs; a kit of the pack is one sample with 47 slices.
- `polyend/tracker/js/m2tr-core.js` passes a note's `chord` through for MIDI2m8; MIDI2Tracker doesn't use it.

## Overlap with the Polyend Tracker

Both are eight-track sample trackers, and MIDI2m8 uses MIDI2Tracker's arranger. We found no converter between the two (quick search, 27 Dec). With `polyend/tracker/js/ptfile.js` reading and `m8-song.js` writing, a Tracker2m8 is a small step.

## Tests

See `../README.md`. The song files are played back from their bytes and compared with the arrangement note by note. Not done: reading our files with another program (m8-file-parser has a command-line example).

## Next

1. Ian's test of `M8-test1.zip` (project files, `dirtywave/tests/`). RGM TEST 1 is for measuring: a rendered WAV answers the open questions in `m8-file-format.md`.
2. Fix what it shows: the V law, sends, OFF.
3. Maschine2m8 with the project's own samples: the reader (`mxprj.js`) gives sample names but not zones or levels. Until then Maschine2MIDI, then MIDI2m8.
4. EP2m8 and Tracker2m8; effects settings (reverb, delay) from the Circuit; m82MIDI.
