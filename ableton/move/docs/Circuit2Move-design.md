# Circuit2Move: design notes and handoff (alpha 0.3, 6 Dec 2026)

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

Reused code: `novation/circuit/js/pack.js` (pack reader) and `novation/circuit/js/song.js` (song model and renderer,
the same as Circuit2MIDI), and `js/m2m-core.js` (MIDI2Move's zip, float-preserving JSON, `cleanNotes`,
`trackDevice`, `padNote`, preset loading). The core imports from `../../../novation/circuit/js/` directly, as EP2MIDI
does; move these to a root `js/shared/` if a third family needs them.

## Mapping
**One Set per song** (Ian, 6 Dec 2026, after the first hardware tests: the Move can't chain Sets, so a split song
leaves the user with half of it). `M2M.fitScenes(sections, order, opts)` in `m2m-core.js` (shared with EP2Move) maps the
play order (the scene chain, then other used scenes, with a break between them) onto ≤ 8 Move scenes, first that fits:
one Move scene per Circuit scene; neighbouring scenes packed into clips of ≤ 16, 32, then 64 beats (a repeated run reuses
its scene); the same at half and quarter tempo (`slow` 2/4: tempo and all times divided, step editor 1/32 or 1/64).
A section longer than a clip becomes consecutive segments. If nothing fits even at quarter tempo, several Sets of 8.
Advanced "One Move scene per Circuit scene" = alpha 0.1's layout (8 per Set). Scene names: "Scene 5", "Scenes 1-4",
"Scenes 3+14", "Scene 3 bars 17-32".

**Clips.** One clip per Move track per Move scene: the group's parts end to end, each from the per-scene render
(`renderSong(song, {order: [scene], sceneMutes: true, swing: true})`). A Move scene that is one whole Circuit scene keeps
the chain-length rule (the clip is the chain when the scene is a whole number of repeats of it). Swing baked into note
times; step probability ignored; Random direction plays forwards.

**Tracks.** A Move track is a Drum Rack or an instrument.
- Drum Rack: one pad per (Circuit track, sample), in track then slot order, from note 36 up, max 16. Pack
  samples go in `Samples/` as "NNN name.wav" (1-based slot). Pitched steps (Circuit Rhythm) use per-note
  `PitchBend` (8192/48 per semitone, as MIDI2Move's chromatic pads); `Voice_Transpose` holds the Rhythm Tune
  macro (0.2 semitones per step from 64, rounded). All pads `A-S-R`, Hold 60 s, release 0.05 (alpha 0.1 used A-H-D for One Shot; EP2Move's A-H-D pads faded out on Ian's Move); a One Shot note lasts the sample's length at its pitch, cut at the same Circuit track's next step.
  Level (row byte 26, 40·log10(level/100) dB − 6) and pan (byte 27) per pad. The two busiest One Shot tracks that
  play several samples get choke groups 1 and 2 (a Circuit track plays one sample at a time).
- Instrument: MoveGM Sampler or Drift preset tree (`M2M.trackDevice`), or for a Circuit Rhythm track playing one
  sample, that sample on the MoveGM piano's Melodic Sampler ("Own sample": filter, LFO and filter envelope off,
  sustain 1, Gate). One Shot notes are held for the sample's length, up to the track's next step.
  Melodic Sampler plays the sample at its own pitch at note 60, matching Circuit Rhythm's unpitched note.

**Defaults** (`defaultAssign`):
- Tracks: Drum 1–4 → Move Track 1 (rack); Synth 1, Synth 2, MIDI 1, MIDI 2 (those with notes) → the next free
  tracks. More melodic parts than free tracks (Ian's rule): the most monophonic (lowest max polyphony, then fewest notes)
  go on the rack as pitched pads with their MoveGM sample, `M2M.allocateVoices` over `voices` pads (default
  1, the top note; chords over pads are Advanced only, Ian 6 Dec 2026); chord parts keep full tracks. Synth sound: patch number in TracksGM packs, else `guessProgram(patch name, 80)`.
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

## Hardware test (alpha 0.1 Sets sent 6 Dec; alpha 0.2 Sets to do)
Test Sets in project files `ableton/move/circuit2move-hw-tests/`. To check on the Move:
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

## Reverb (alpha 0.3)

- `analyse` gives each source `reverb` (0..1): Circuit Rhythm track row byte 28; Circuit Tracks `project.fx.reverbSends`
  in the order Synth 1, Synth 2, Drum 1-4, (MIDI 1-2, never set by the hardware). FX bypass (`fx.fxBypass`, Rhythm
  `mix.fxOff`) zeroes them.
- `buildSets` with `lib.fx` (= `ableton/move/data/move-fx-templates.json`, `M2M.jparse`) and `opts.reverb` (a `reverbPresets` name or
  `'none'`; default `M2M.DEFAULT_REVERB`): racks get `M2M.addKitSend` with per-pad `M2M.sendDb(sqrt(send))` = 20 log10(send) dB
  (same law as EP2Move); instrument tracks get `M2M.addInsert` with mix a/(1+a) (a send adds reverb beside the dry sound,
  an insert crossfades). The Circuit's own reverb type/decay is not mapped: the Move preset is the user's choice.
- Not yet: delay (could be the kit's whole-kit insert or the second Sampler insert), sidechain, Grid FX.
