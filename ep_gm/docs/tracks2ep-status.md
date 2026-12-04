# Tracks2EP: status and next steps

Handoff written 4 Dec 2026, for version **0.1** (not yet tried on an EP-40). Format notes:
[ep-file-formats.md](ep-file-formats.md). The shared writer and its layout: [rhythm2ep-status.md](rhythm2ep-status.md).

## Where it is

- Page: `ep_gm/tracks2ep/` (Rhythm2EP's page code, `js/r2e/app.js`, with `<body data-source="tracks">`).
- Source: `js/sources/tracks.js` reads a Circuit Tracks project with circuitgm's `songOf` / `renderSong`
  and the mix with `circuitgm/js/m2r/mix.js` `sourceMix`; `js/tracks2ep.js` holds `VERSION` and a
  `tracksToEP` wrapper.
- Check: `node ep_gm/tests/tracks2ep_check.mjs <pack.circuittrackspack>[@project] [template.ppak]`
  renders the synths as test tones (node has no OfflineAudioContext) and accounts for every hit,
  chord note and note length in the `.ppak`. Passes on Blue Monday, I Feel Love DL, Voodoo DL and
  Apricots (`CircuitGM-testdata/tracks/` on Ian's Mac). The page was run in headless Chromium with
  real renders on Blue Monday (16 pads, 3.3 MB). There is no command line yet, because the renders need a browser.

## How it converts

- **Synth 1, Synth 2:** each patch (the project's own copy) is rendered in the page with
  Circuit2Circuit's renderer (`circuitgm/js/c2c/render.js`, TracksDECK's engine, ensemble mono
  mix), one render per octave by default (`coverage.js` `chooseRoots`; Advanced: one per synth or
  one per note). Every note plays the nearest render in key mode. The render's own pitch is
  written as note 60, so a note n semitones above it is 60 + n. Tracks are polyphonic (`mono: false`): chords
  are several events at one position on one pad. Each note lasts its gate (the writer's new
  optional `dur` per hit), with the pad's release 15. A render holds 8 s at most (`MAX_HOLD`), to save sample memory.
- **Drum 1-4:** the pack's samples, unpitched, monophonic (a new hit cuts the last; assumed, as on
  the Rhythm). Recorded pitch changes aren't carried (warned).
- **MIDI 1, 2:** left out (warned).
- **Groups:** A = Synth 1, B = Synth 2, C = dry drums, D = wet drums (drums with any reverb or delay
  send); if all four drums are alike, Drum 1-2 go to C and 3-4 to D (`tracksGroups`).
- Level, pan, reverb/delay sends, master effect, scenes, Mute Recall and song mode come through the
  shared writer exactly as for Rhythm2EP.

## To check on the EP-40

1. Does a Tracks2EP `.ppak` load and play in song mode? (Try Blue Monday or I Feel Love.)
2. Synth pitch: are the synth notes in tune with the drums and with each other (render root as note 60)?
3. Note lengths and release: does release 15 cut synth notes too abruptly for pads? If so, map the
   patch's amp release onto pad byte 20 (its scale is unknown).
4. Levels: Synth levels use the Rhythm2EP curve; renders are normalised per patch (0.89 peak).

## Ideas

- Map the drum tracks' pitch knob onto key mode (needs the Tracks pitch knob's semitone scale).
- MIDI 1/2 with an EP_GM sound once the pack exists.
- Multisampled pads for the synths once the EP multisample format is decoded.
- A command line that renders through Playwright.
