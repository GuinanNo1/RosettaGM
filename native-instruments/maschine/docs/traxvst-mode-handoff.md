# Circuit2Maschine's TraxVST mode: handoff (2 Jan 2027)

Ian asked for it on 2 Jan 2027: any Tracks or Rhythm pack as a Maschine project in which Maschine's Scenes and Patterns play one TraxVST. Why this layout: `traxvst-hybrid-study.md`.
**State: built and tested here, 0.7.0, pull request open. Nothing tried on hardware.**

## Route

One `.mxprj`, with no zip, pack file or Terminal. TraxVST's saved state has room for a copy of the song, so the page writes that state (a compacted pack in base64) into the project.

| Part | State |
|---|---|
| `js/trax-core.js`: `traxEntry`, `arrangeTrax`, `sceneNotes` (scenes to notes), `traxState`, `editState` (plug-in state) | done |
| `js/trax-core.js`: `buildTrax(template, plan, an, opts)`: writes the note lists, names, scenes, timeline and plug-in state into the template | done |
| Page (`circuit2maschine/index.html`, `js/c2ms/app.js`): choice in step 3, samples stay the default | done |
| `data/trax-template.mxprj` (110 KB, no song, note lists cut out) and `data/trax-plan.json`, made by `tools/make_trax_plan.py` from `C2M Trax 2.mxprj` | done |
| `tools/mplus_traxvst_template.py`: makes the templates on a Maschine+ | done, run on Ian's 2 Jan 2027; files in Ian's `Documents/Claude/Maschine/traxvst-template/` |
| TraxVST 0.5.1 (PR 229): Rhythm sample changes, recorded knob moves, song copies up to 32 MB | built by the PANEL thread, untested on hardware |

## Layout

- Sounds 1 to 8 are the tracks, MIDI channels 1 to 8. A Tracks drum's note is its sample's slot. Sounds 9 to 16 (Rhythm): a held note is the slot its track plays.
- Circuit scene n is Pattern n in Scene n; a scene muted differently the second time takes a free slot. Song order is the order of the timeline's 16 sections, by rewriting which scene each points to.
- TraxVST's Scene parameter goes to n for the first 1/16 of Pattern n, by Maschine's modulation: the cue for scene n's recorded knob moves. The template has it. A Pattern in another slot needs its value changed.
- Chance is written as Maschine's chance per note, in percent: `(p + 1) / 8`.

- Every list has a fixed number of notes (1024, 1024, 512 x 6, 128 x 8), as the file's object ids count on. Spare ones wait at bar 33, past any Circuit scene, at velocity 1.
- The file's first event must be a note. If Synth 1 starts late in Pattern 1, its cue is left out when Scene 1 has no knob moves; with knob moves the note stands before the cue (no pack tried needs it).
- Loop is off, as in the other converters (Ian), but its length is set to the song's. Sections after the song play an empty scene.

## Tested

Ian's 19 packs with a readable first project:

- `tests/trax_check.mjs <pack@n> song.json`: the notes are the same as TraxVST reads.
- `tests/trax_check.mjs <pack@n> --out <folder>`, then `tests/trax_project_check.py <folder>`: the written project, read back byte by byte, has every note, name, scene, section and setting. 19 of 19.
- `tests/trax_play.cpp`: that project's plug-in state and notes through TraxVST 0.5.1, against TraxVST's own sequencer: 18 within 0.3 dB in every scene. I Feel Love is 0.7 dB off in one: a knob's value
  doesn't carry over from the scene before.
- `tests/trax_page_check.cjs <pack> [folder]`: both choices download in a browser.

## Next

1. Ian's test below. If Maschine won't open the file, compare a save of it with `tools/make_trax_plan.py`'s reading; first suspects are the shared objects and the order of events.
2. Merge after PR 229 (TraxVST 0.5.1) and PR 227 (the TraxVST page this page links to; Ian is holding it back). Then link back from the TraxVST page, and take "not tried on a Maschine+ yet" off.
3. Ideas: knob moves as Maschine modulation, so they can be edited; patterns per track instead of per scene.

## Ian's test on the Maschine+, when the download works

1. Install TraxVST 0.5.1. Convert Red Hot Car with "TraxVST plug-in", copy the `.mxprj` to `Native Instruments/Maschine 3/Projects/`, open it, press Play: all 16 scenes in order (press Loop to repeat).
2. Remove a hit in step mode, save, and open it again: the sounds are still there.
3. The same with a Rhythm pack that changes samples (TEARDROP), and a Tracks pack with recorded knob moves (I Feel Love).
