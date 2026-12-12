# MIDI2EP: status and next steps

Handoff written 4 Dec 2026 for version **0.1**. Format notes: [ep-file-formats.md](ep-file-formats.md);
the shared writer: [rhythm2ep-status.md](rhythm2ep-status.md); the sounds: [epgm-status.md](epgm-status.md).

## Where it is

- Page: `teenage-engineering/ep/midi2ep/` (Rhythm2EP's page code, `js/r2e/app.js`, `<body data-source="midi">`: a MIDI
  file is one "project"; step 2 has an EP_GM instrument picker per part and a kit picker for the drums;
  Advanced has the scene length).
- Source: `js/sources/midi.js` (`midiSong`, `midiGroups`), reading `novation/circuit/js/midifile.js`
  `parseMidi` (which now also records each part's controllers when its first note plays, `cc`).
  `js/midi2ep.js` holds `VERSION` and `midiToEP`.
- Drum kits: `tools/make_epgm_drums.py` copies RhythmDrumGM's 128 samples (8 GS kits x 16 sounds)
  to `pack/EP_GM/drums/` and writes `data/epgm-drums.json`. A drum note the kit lacks plays the
  nearest sound of its kind (`novation/circuit/js/m2r/engine.js` `drumMap`).
- Check: `node teenage-engineering/ep/tests/midi2ep_check.mjs <song.mid> [out.ppak] [model]` accounts for every
  note in the `.ppak`. Passes on eight songs from `CircuitGM-testdata/midi/` (Computer World, Don't
  You Want Me, Doom E1M1, Relax, Funkytown, Genius of Love, In the Air Tonight, Le Freak), for the
  EP-40, EP-133 and EP-1320. The page ran in headless Chromium on Le Freak (no errors).

## How it converts

- One pad per melodic part (Ian's rule: an editable project over fidelity), key mode, real notes,
  each note as long as in the file; EP_GM multisamples sustain on the EP-40 and EP-1320.
- Drums: every drum-channel part on one track, one kit, one one-shot pad per kit sound used.
- Groups: parts alternate A and B, drums in C; a group over 12 pads passes the rest on (writer).
- Mix: level = CC7 x CC11 (default 100), pan = CC10, reverb send = CC91 x 0.36 (default 40; 0.5 in 0.1), all as
  they are at the part's first note; later changes aren't followed. The writer's level curve and
  group FX curve then apply (tuned on Circuit songs).
- Time: the first tempo only (warned when it changes); the song starts at its first note's bar and
  is cut into 4/4 bars on the EP's 96-tick grid; scenes of 8 bars (16 or 32 if the song needs more
  than 98 song positions), identical ones shared.

## Open

- Heard on Ian's EP-40 (0.1, Le Freak and Genius of Love, 4 Dec 2026): "They sound fantastic";
  reverb about 15% too much (0.2 lowers it). Still to hear: whether 8-bar scenes are a good size to edit.
- Many parts make many pads: songs with more than 24 melodic parts share pads (writer warns).
- Tempo above the EP's range (Don't You Want Me is 234 BPM) is written as it is.
