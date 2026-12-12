# EP2Maschine: design notes and handoff (0.1, 8 Dec 2026)

EP2Maschine turns a Teenage Engineering EP project backup (`.ppak`: EP-40, EP-133, EP-1320) into a Maschine+
project (Maschine 3.7.1 `.mxprj`). Ian's rule holds: an editable, understandable project matters more than fidelity.

## Files
| File | What it does |
|---|---|
| `ep2maschine/index.html` | Page. |
| `js/ep2ms-core.js` | Converter (ES module, browser and Node): `analyse`, `arrange`, `arrangeScenes`, `buildProject`. |
| `js/ep2ms/app.js` | Page logic, previews, zip. |
| `tests/ep2ms_build.mjs` | Node test: `node native-instruments/maschine/tests/ep2ms_build.mjs <file.ppak> [out] [--own] [--full] [--name=…]`; checks zones (16, cover 0-127), that every note lands on a zone, and reads the project back with `js/mxprj.js`. |

Reused, unchanged: EP2MIDI's reader (`teenage-engineering/ep/js/ep2midi.js` `readProject`, `planPads`, `identify`, `soundIndex`),
Circuit2Maschine's Template 4 (`data/c2m-template.mxprj`, `data/c2m-plan.json`, plan version 2) through
`m2ms-core.js` `fillProject`, MaschineGM zones (`data/mgm-zones.json`, `data/mgm-kits.json`) and `FOLD`.

## Mapping
- **Parts.** EP2MIDI's `planPads` splits pads into hit pads (one-shot, or key mode playing only the root) with a GM
  drum note, and pitched pads. Each EP group's hit pads are one part (a kit); each pitched pad is a part. Pads that
  play only in scenes outside the song are left out (warning).
- **More than 8 parts:** repeatedly take the EP group with the most parts and merge its two quietest (a kit absorbs a
  pitched pad), until 8 remain. A merged group keeps each pad on its own keys: hits on their GM note, pitched pads on
  a free range as wide as their notes, at their own notes when free, else the nearest free range; no room: one key.
- **Groups.** Parts go to groups A-H in EP group order (kit first). Pad 1's Sampler holds the 16 zones:
  - pitched pad, own sample: the sample at the pad's root (zone root = pad root − pad pitch), keys = EP note numbers;
    a multisample (TE "multi" WAV, e.g. EP_GM) is cut into one plain WAV per region (`soundZones`), region roots and
    sustain loops kept, at most 16 regions; loop-mode pads loop the whole sample. ADSR (type 2), notes keep lengths.
  - pitched pad, EP_GM instrument: the MaschineGM sound (option on by default; Advanced can pick another).
  - kit: one zone per pad on its GM drum note, spread to cover 0-127, One Shot (type 0). EP_GM kit sounds play the
    MaschineGM kit's sample (Std→GM Kit 001, Room 009, Power 017, Elec 025, 808 026, Jazz 033, Brush 041, Orch 049;
    notes outside 36-51 folded with `FOLD`, at the pad's key).
  - a sound missing from the backup: the MaschineGM sound for its GM pick (warning), else left out.
  - pad volume → velocity scale relative to the loudest pad in the group (as EP2MIDI).
- **Patterns.** EP pattern n of group g → slot n−1 of every Maschine group made from g, named "B3"; numbers above
  16 take the highest slot no pattern is numbered for. Length = the EP pattern's bars; it loops inside a longer scene.
  1,024 notes per pattern (Template 4).
- **Scenes.** EP scene n → Maschine Scene n. If any played scene is above 16, the first 16 to play are renumbered
  1-16 in play order (warning). The song order isn't carried (Template 4 has one arranger section), as Circuit2Maschine.
- **FX.** EP master reverb → Aux 1 (Plate Reverb, A15), delay → Aux 2 (Beat Delay, A16); level =
  0.75 × amount^(1/3.5), the same curve as a Circuit send (0.75 = 0 dB; 0.1 squared the amount first, which was inaudible on Ian's Voodoo People v0.8). Other effects: none (warning).
- Ticks: EP 96 PPQ × 10 = Maschine 960.

## Not yet
- Song order → Arranger; group level/pan; EP release/attack/trim/stretch; automation; more than 16 scenes/patterns.
- Merged groups mix several sounds in one Sampler; a template with more sounds per group would be nicer.

## Hardware tests
- Test 1 (8 Dec, project files `native-instruments/maschine/tests/EP2Maschine-test1.zip`): EP_GM demo (MaschineGM and own
  multisamples), VOODOO PEOPLE v0.21, I Feel Love looped, Le Freak MIDI2EP 0.2. Waiting for Ian.
