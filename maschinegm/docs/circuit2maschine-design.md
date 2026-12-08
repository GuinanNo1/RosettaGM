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

Reused: `circuitgm/js/pack.js` and `song.js` (the song model and renderer of Circuit2MIDI and Circuit2Move),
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

## Not yet
- **Patterns and scenes** (Ian, 8 Dec): Circuit pattern n → the group's Pattern n, Circuit Scene k → Maschine
  Scene k, scene chain → Arranger sections; a scene chaining patterns 1-3 on a track → one pattern named
  "Pattern 1-3" (Circuit2Move's labels). Needs objects added to the archive (patterns, scenes, sections), which
  the writer can't do: asked Ian for a before/after save ("MASTER scene2": Scene 2 + empty Pattern 2 in A).
- **Reverb and delay** (Ian, 8 Dec): Maschine's own **Reverb** (Room/Hall/Plate) and **Beat Delay** (tempo
  synced) as send effects: a Sound or Group with the effect in its first plug-in slot, each group sending on
  Aux 1 (reverb, level from Rhythm row byte 28 as Circuit2Move) and Aux 2 (delay). Needs the same object
  insertion, or a template with them (Maschine+ manual 15.4: send effects).
- Track level (row byte 26) and pan (27); Tune beyond whole semitones; filter/drive macros; Grid FX.
- Circuit Tracks synth patches → Maschine synth settings; drum pitch/decay automation; MIDI tracks' real
  instruments (they default to 001 Grand Piano).

## Hardware tests
- Test 1 (8 Dec, project files `maschinegm/tests/Circuit2Maschine-test1.zip`): Voodoo People (VoodooFX),
  Prodigy, TEARDROP (Ian's Rhythm packs in `CircuitGM-testdata/rhythm`, private). Waiting for Ian.
