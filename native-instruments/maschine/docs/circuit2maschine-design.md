# Circuit2Maschine: design notes and handoff (0.2, 8 Dec 2026)

Circuit2Maschine turns a Novation Circuit project into a Maschine+ project (Maschine 3.7.1 `.mxprj`).
Circuit Rhythm (0.1), then Circuit Tracks (0.2), through the same writer. Ian's rule from the other
converters holds: an editable, understandable project matters more than fidelity.

## Files
| File | What it does |
|---|---|
| `circuit2maschine/index.html` | Page. |
| `js/c2ms-core.js` | Converter (ES module, browser and Node): `analyse`, `keyLayout`, `arrange`, `buildProject`. |
| `js/c2ms/app.js` | Page logic and the sample preview. |
| `js/m2ms-core.js` | MIDI2Maschine's writer; `fillProject(template, plan, spec)` is shared. |
| `tests/c2ms_build.mjs` | Node test: builds every project of a pack, checks the zones, writes the project and samples. |

Reused: `novation/circuit/js/pack.js` and `song.js` (the song model and renderer of Circuit2MIDI and Circuit2Move),
MIDI2Maschine's Template 3 (`data/m2m-template.mxprj`, byte map `data/m2m-plan.json`).

## Mapping (0.1)
- **Groups.** Circuit Rhythm track 1-8 → group A-H. Each group's pad 1 is the template's RGM Clean Sampler
  with 16 zones, rewritten in place: sample path, length, root, key range, loop. Sampler TYPE is ADSR for
  every group; note lengths do the work of One Shot/Gated.
- **Samples** are the pack's WAVs (48 kHz mono), copied unchanged to `Projects/<name> Samples/NNN name.wav`
  (1-based pack slot); paths are relative to the user folder, as in Ian's saves with samples.
- **Keys.** `keyLayout` gives each sample a block of keys, then spreads the blocks over 0-127 and the 16 zones:
  - a sample whose name ends in a note (Circuit2Circuit's per-octave renders, "Voodoo Lead D3", C4 = 60)
    sits at that note: hit key = named note + (step note − 60 + Tune), so the group plays in tune;
  - otherwise one sample: root 60, so keys are the Circuit's note numbers;
  - several samples: blocks one after another from C1 (36), each as wide as the notes it plays;
  - too wide for 0-127: every sample unpitched, one key each (warning). More than 16 samples: the 16 most used.
  - a track with no steps gets its default sample (playable by hand).
- **Notes.** `renderSong(song, {order, sceneMutes, swing})` (Circuit 1440 PPQ → Maschine 960). A Circuit track
  plays one sample at a time, so every note ends at the track's next step. One Shot: the sample's length at
  its pitch; Gated: the step's gate (no longer than the sample); Loop: the gate, with the zone loop on over
  the whole sample. Two hits at one tick: the louder one.
- **Song.** Scene chain (or every used scene, or a custom order in Advanced) as one pattern per group, in
  Scene 1, length rounded up to a 1/16 step. Group caps: 6,144 notes (H 5,813).

## Circuit Tracks (0.2)
- Synth 1, Synth 2, MIDI 1, MIDI 2, Drum 1-4 → groups A-H (the Circuit's track order).
- Synth and MIDI tracks: a MaschineGM sound (`data/mgm-zones.json`, path `Sounds/<sound> Samples/…`, so
  the user needs those sounds installed): TracksGM packs use the patch number, others `guessProgram(patch
  name, 80)` as Circuit2Move, MIDI tracks 001 Grand Piano; Advanced picks. Notes keep pitch, velocity, gate
  and ties; a repeated note ends the one before it.
- Drum tracks: samples as Rhythm tracks (One Shot, unpitched, root 60 or one key each from C1).
- Tested in Node on Blue Monday, I Feel Love DL, Out Of Space DL and Voodoo DL (Ian's, private).

## 0.4: Template 4, Circuit patterns and scenes (8 Dec 2026)
- Template 4 is Ian's "C2M Template 4" (Maschine+ 3.7.1), made from C2M Base: 8 groups x 16 patterns of 1,024
  notes (32 bars of 1/32 note repeat on pad 1), 16 scenes, Plate Reverb on group A pad 15, Beat Delay on pad 16;
  groups B-H send Aux 1 -> A15 and Aux 2 -> A16 from the group, group A from its pad-1 sound (a group can't send
  into its own sounds, so group A's group-level DEST list stops at Ext. 16). Group Duplicate copies patterns only
  with both +EVENT and CONTENT on. Ian saved it with samples; `tools/make_c2m_plan.py` points every Sampler back
  at the pack's 001 Grand Piano and writes `data/c2m-template.mxprj` + `data/c2m-plan.json` (plan version 2).
- Circuit scene n -> Maschine Scene n. A track's chain in that scene -> one Maschine pattern: a single Circuit
  pattern n in slot n (same numbers), a chain ("1-3") in slots 9-16 (then any free slot), named after it; unused
  slots "Empty". A pattern holds one pass of the chain (sum of its patterns' lengths) and loops on its own, cut
  from the first scene that plays that chain. Muted cells (scene mask or page grid) leave the slot empty.
- Aux levels: 0.75 x (send/127)^(1/3.5) (0.75 = 0 dB; Ian's "about -6 dB" saved as 0.615); 0 = -inf. Rhythm
  sends from row bytes 28/29; Tracks from the tail's send bytes (order S1, S2, D1-4, M1, M2); FX bypass -> 0.
- The arranger still holds Template 4's single section, so the scene order isn't carried: scenes are played in
  Ideas view. The Circuit's reverb/delay presets aren't copied to the Plate Reverb / Beat Delay yet.

## 0.5: Tracks synth renders (8 Dec 2026)
- `planRenders(an)` -> render jobs per synth patch; the page renders them with `novation/circuit/js/c2c/render.js`
  renderJobs + `novation/circuit/js/pw/engine.js`; `useRenders(jobs, wavs)` -> per track { zones, files } for
  `arrange(..., { renders })`. Node test (`tests/c2ms_build.mjs`) uses a sine stand-in; `--gm` keeps MaschineGM.
- Test 4 (project files `native-instruments/maschine/tests/Circuit2Maschine-test4-synths.zip`): Blue Monday, I feel love, Voodoo
  (Tracks) built by the page with real renders.

## Not yet
- Scene chain -> Arranger sections (needs objects added, or a template with 16 sections).
- Circuit reverb/delay presets -> Plate Reverb / Beat Delay parameters (find their rows in Template 4).
- Track level (row byte 26) and pan (27); Tune beyond whole semitones; filter/drive macros; Grid FX.
- Circuit Tracks synth patches → Maschine synth settings; drum pitch/decay automation; MIDI tracks' real
  instruments (they default to 001 Grand Piano).

## Hardware tests
- Test 1 (8 Dec, project files `native-instruments/maschine/tests/Circuit2Maschine-test1.zip`): Voodoo People (VoodooFX),
  Prodigy, TEARDROP (Ian's Rhythm packs in `CircuitGM-testdata/rhythm`, private). Waiting for Ian.
- Test 3 (8 Dec, project files `native-instruments/maschine/tests/Circuit2Maschine-test3.zip`): 0.4 on Template 4: Voodoo People,
  Blue Monday, I feel love, with Circuit scenes/patterns and Aux sends. Waiting for Ian.
