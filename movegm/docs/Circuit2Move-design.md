# Circuit2Move: design notes and handoff (alpha 0.1, 6 Dec 2026)

Circuit2Move turns a Novation Circuit Tracks or Circuit Rhythm project into an Ableton Move Set
(`.ablbundle`). Ian's rule: an editable, understandable Move project matters more than fidelity.

## Files
| File | What it does |
|---|---|
| `circuit2move/index.html`, `help.html` | Page and help (alpha 0.1). |
| `js/c2mv-core.js` | The converter (ES module, browser and Node): `analyse`, `defaultAssign`, `layout`, `buildSets`. |
| `js/c2mv-app.js` | Page logic. |
| `css/c2mv.css` | Page styles (on top of `css/app.css` and `m2m.css`). |
| `tests/c2mv_build.mjs` | Node test: builds every project of the given packs and checks the Sets. |

Reused code: `circuitgm/js/pack.js` (pack reader) and `circuitgm/js/song.js` (song model and renderer,
the same as Circuit2MIDI), and `js/m2m-core.js` (MIDI2Move's zip, float-preserving JSON, `cleanNotes`,
`trackDevice`, `padNote`, preset loading). The core imports from `../../circuitgm/js/` directly, as EP2MIDI
does; move these to a root `js/shared/` if a third family needs them.

## Mapping
**Scenes.** Each used Circuit scene (scene 1, or any with its stored flag set) becomes a Move scene,
named "Scene N" with the Circuit number. 8 scenes per Set, so a project using 16 scenes makes
"Name (1 of 2)" and "(2 of 2)". Advanced: all scenes in one Set (more than 9 rows is untested on Move).
The play order shown is the project's scene chain.

**Clips.** One clip per Move track per scene, rendered with `renderSong(song, {order: [scene],
sceneMutes: true, swing: true})`. Clip length = the track's chain length when the scene length is a whole
number of repeats of every chain on that Move track (the Move loops it exactly as the Circuit does);
otherwise the scene length (Circuit restarts all chains at the scene's end). Capped at 64 beats.
Swing is baked into note times; step probability ignored; Random direction plays forwards; a track muted in a
scene leaves its slot empty (the slot's stop button stops it, like the Circuit's mute).

**Tracks.** A Move track is a Drum Rack or an instrument.
- Drum Rack: one pad per (Circuit track, sample), in track then slot order, from note 36 up, max 16. Pack
  samples go in `Samples/` as "NNN name.wav" (1-based slot). Pitched steps (Circuit Rhythm) use per-note
  `PitchBend` (8192/48 per semitone, as MIDI2Move's chromatic pads); `Voice_Transpose` holds the Rhythm Tune
  macro (0.2 semitones per step from 64, rounded). Gated tracks → `A-S-R`, One Shot → `A-H-D`, both Hold 60 s.
  Level (row byte 26, 40·log10(level/100) dB − 6) and pan (byte 27) per pad. The two busiest One Shot tracks that
  play several samples get choke groups 1 and 2 (a Circuit track plays one sample at a time).
- Instrument: MoveGM Sampler or Drift preset tree (`M2M.trackDevice`), or for a Circuit Rhythm track playing one
  sample, that sample on the MoveGM piano's Melodic Sampler ("Own sample": filter, LFO and filter envelope off,
  sustain 1, Gate). One Shot notes are held for the sample's length, up to the track's next step.
  Melodic Sampler plays the sample at its own pitch at note 60, matching Circuit Rhythm's unpitched note.

**Defaults** (`defaultAssign`):
- Tracks: Drum 1–4 → Move Track 1 (rack); Synth 1, Synth 2, MIDI 1, MIDI 2 (those with notes) → the next free
  tracks; extra parts left out. Synth sound: patch number in TracksGM packs, else `guessProgram(patch name, 80)`.
  MIDI tracks: 001 Acoustic Grand Piano. Missing drum samples fall back to the MoveGM Standard kit pad nearest
  `guessDrumNotes`.
- Rhythm: unpitched tracks → Move Track 1 (a second rack if over 16 pads); pitched tracks grouped by sound name
  without a trailing note ("juno strings 2 F6/E5/D4" share a track) → next free tracks, Own sample when the group
  plays one sample, else a pitched-pad rack; overflow → spare pads on a rack.
- Empty Move tracks get the MoveGM piano with no clips.

## Test results (6 Dec 2026, `node tests/c2mv_build.mjs`)
All checks pass (schema 1.8.3, clips ≤ 64 beats, no same-pitch overlaps, every sample bundled, every routed hit
written) on VoodooFX / VoodooNoFXedit (Rhythm), Voodoo DL, Blue Monday and I Feel Love DL (Tracks; Ian's packs in
`CircuitGM-testdata/tracks`, not in the repo). The page was driven with Playwright (load, pick project, Advanced
reassignments, build); its downloads match the Node build.

## Hardware test (to do)
Test Sets in project files `movegm/circuit2move-hw-tests/`. To check on the Move:
1. The Sets upload and open (Drum Racks with fewer than 16 pads, pad samples from the Set's own `Samples/`).
2. Pitched pads (Voodoo Rhythm lead and strings) play at the right pitch; Own sample tracks too.
3. Choke groups on Rhythm loop tracks; One Shot vs Gated pads.
4. The 16-scene single Set (Blue Monday): does Move load and show all 16 scenes?
5. Clip lengths: chains shorter than the scene loop correctly.

## Next
- Preview on the page (Circuit2MIDI's player) and a per-scene clip grid.
- Synth patches → Drift parameters (Circuit Tracks synth is close to Drift: two oscillators, filter, envelopes).
- Recorded automation → clip envelopes; Circuit FX → Move reverb/delay; drum pitch automation → PitchBend.
- Circuit Tracks melodic parts on spare pads (MIDI2Move's chromatic pads), for projects using all four synth/MIDI tracks.
