# Circuit2Maschine's TraxVST mode: handoff (2 Jan 2027)

Ian asked for it on 2 Jan 2027: any Tracks or Rhythm pack as a Maschine project in which Maschine's Scenes and Patterns play one TraxVST. Why this layout: `traxvst-hybrid-study.md`.
**State: everything but the project writer is built and tested here. The writer waits for template files only Ian's Maschine+ can make. Not live, nothing tried on hardware.**

## Route

One `.mxprj`, with no zip, pack file or Terminal. TraxVST's saved state has room for a copy of the song, so the page writes that state (a compacted pack in base64) into the project.

| Part | State |
|---|---|
| `js/trax-core.js`: `traxEntry`, `arrangeTrax`, `sceneNotes` (scenes to notes), `traxState`, `editState` (plug-in state) | done |
| `js/trax-core.js`: `buildTrax(template, plan, an, opts)` | **a stub that throws.** Returns `{ bytes, ...arrangeTrax }` |
| Page (`circuit2maschine/index.html`, `js/c2ms/app.js`): choice in step 3, samples stay the default | done; fetches `data/trax-template.mxprj` and `data/trax-plan.json`, which don't exist yet |
| `tools/mplus_traxvst_template.py`: makes the templates over MCP and copies them over SSH | done, run only against a made-up Maschine (`tests/traxvst_template_check.py`) |
| TraxVST 0.5.1 (PR 229): Rhythm sample changes, recorded knob moves, song copies up to 32 MB | built by the PANEL thread, untested on hardware |

## Layout

- Sounds 1 to 8 are the tracks, MIDI channels 1 to 8. A Tracks drum's note is its sample's slot. Sounds 9 to 16 (Rhythm): a held note is the slot its track plays.
- Circuit scene n is Pattern n in Scene n; a scene muted differently the second time takes a free slot. Song order is the order of the timeline's 16 sections, by rewriting which scene each points to.
- TraxVST's Scene parameter goes to n for the first 1/16 of Pattern n, by Maschine's modulation: the cue for scene n's recorded knob moves. The template has it. A Pattern in another slot needs its value changed.
- Chance is written as Maschine's chance per note, in percent: `(p + 1) / 8`.

## Tested

- Notes are the same as TraxVST reads on the Tracks packs tried (`tests/trax_check.mjs <pack@n> song.json`).
- `tests/trax_play.cpp` restores the written state into TraxVST 0.5.1 and plays the notes against TraxVST's own sequencer. VoodooFX, TEARDROP, Prodigy, Tour de France, Red Hot Car, Blue Monday, BRONSKI: within 0.25 dB in every scene.
  I Feel Love is 0.7 dB off in one scene: a knob's value doesn't carry over from the scene before.

## Next

1. **Ian:** `cd ~/Documents/Claude/Maschine && /usr/bin/python3 mplus_traxvst_template.py`, with MCP Server and SSH on. The files land in `traxvst-template/` there: `C2M Trax 1` (Tracks), `2` (also Sounds 9 to 16),
   `3` (`2` with one chance of 37, Sound 1's level 0.5, Pack 2 and Volume changed, to show where those sit) and the Red Hot Car project.
2. `tools/make_trax_plan.py`, like `make_c2m_plan.py`: the spans of tempo, names, notes, chance bytes, pattern lengths, scene slots, section scenes, loop length and its on switch, the cue values, and the plug-in state with every length
   in front of it. Clear the song copy out of the template: it is from Ian's own pack and must not be in the repo.
3. `buildTrax`, as `fillProject` in `m2ms-core.js`. Then read the result back with `mxprj.js`, play it with `trax_play.cpp`, and take light and dark screenshots for the PR.
4. Merge only after PR 229 (the plug-in) and PR 227 (the TraxVST page this page links to). Then add a link back from the TraxVST page.

## Ian's test on the Maschine+, when the download works

1. Install TraxVST 0.5.1. Convert Red Hot Car with "TraxVST plug-in", copy the `.mxprj` to `Native Instruments/Maschine 3/Projects/`, open it, press Play: all 16 scenes in order, and it loops.
2. Remove a hit in step mode, save, and open it again: the sounds are still there.
3. The same with a Rhythm pack that changes samples (TEARDROP), and a Tracks pack with recorded knob moves (I Feel Love).
