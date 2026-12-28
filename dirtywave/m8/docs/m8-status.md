# Dirtywave M8: handoff

Started 27 Dec 2026 (Ian's idea, overnight). Four tools, 0.2 on 28 Dec 2026: m8_GM, MIDI2m8, Circuit2m8, Move2m8. **Tried in the M8 app by Ian:** 0.2 of Circuit2m8 (VOODOO V2: "sounds great") and MIDI2m8 (MPC V2: "works"; the drums' reverb a tenth lower since, 0.2.1). Move2m8's MOVE V2 plays: its render follows the song note for note in level and time. DANCE V2 (a Circuit Tracks project with chords) plays, and its render matches too. Loading an m8_GM 0.1/0.2 instrument (`.m8i`) crashed the app: its header had a song's file kind, with an unused EQ block. 0.2.1 follows an instrument saved by the app itself, and loads and plays there (28 Dec). If only one track plays in the app, it is a playback setting, not the file: start from the Mixer or Song view, or clear mutes and solos (OPTION + SHIFT + PLAY). Ian has no M8; they test with Dirtywave's own app, **M8 Music Tracker** (iPhone and iPad), whose songs and bundles work on the hardware too. "M8C" is only a remote display.

## How it works

- `js/m8-format.js`: songs, instruments and WAVs. `js/m8-song.js`: the shared arranger. Its input is Circuit2MPC's song of parts and sequences (`fitSong`), or cells made straight from MIDI2Tracker's arranger (`m2m8-core.js`). Its output is phrases, chains, at most 128 instruments and their samples (`finish`, `bundleFiles`).
- **One note at a time per track.** Chords go on free tracks first. What doesn't fit is recorded as a "chord sample"; the same shape within 3 semitones reuses the recording. Over 128 instruments, the least used chords become their top note.
- **Pitch.** An M8 instrument has no root note, so each recording is moved to a C and its notes keep their names (perhaps in another octave).
- **Levels.** Each sample is written so its loudest note is at V 7F and the whole dry song peaks 0.6 dB below full scale. The M8's laws (V, sends, release) are in `m8-format.js`, as measured (`m8-file-format.md`).
- **Circuit Rhythm levels** (Circuit2m8 0.2.1): fixed in `buildSong`, see "Circuit Rhythm levels" in `akai/mpc/docs/mpc-status.md`. `gainOf` in `m8-song.js` still squares the velocity: Move2m8, EP2m8 and the Tracks need it as it is.
- **Song view.** One row per scene (Circuit, Move) or four bars (MIDI). A song with more than 255 phrases becomes several songs in one bundle.
- Drums: each drum is an instrument of its own in songs; a kit of the pack is one sample with 47 slices.
- `polyend/tracker/js/m2tr-core.js` passes a note's `chord` through for MIDI2m8; MIDI2Tracker doesn't use it.

## Overlap with the Polyend Tracker

Both are eight-track sample trackers, and MIDI2m8 uses MIDI2Tracker's arranger. We found no converter between the two (quick search, 27 Dec). **Tracker2m8** (28 Dec) goes both ways: `tracker2m8-handoff.md`.

## Tests

See `../README.md`. The song files are played back from their bytes and compared with the arrangement note by note. Not done: reading our files with another program (m8-file-parser has a command-line example).

## Next

1. The `.m8i` files in `M8-test1.zip` crash the app; use `M8_GM-instrument-test-3.zip` (project files, `dirtywave/tests/`). To render a song in the app: Project, RENDER, the last song row, REVERB and DELAY on, CHORUS, LIMITER and MIX EQ off, cursor on MIXED, press EDIT.
2. The Circuit's reverb type and length: needs the M8's reverb size measured.
3. Maschine2m8 with the project's own samples: the reader (`mxprj.js`) gives sample names but not zones or levels. Until then Maschine2MIDI, then MIDI2m8.
4. m82MIDI. (EP and M8, both ways: EP2m8, 28 Dec, `ep2m8-handoff.md`.)
