# TracksDECK editing tools handoff (0.36, 19 Dec 2026)

RhythmDECK's editing tools (0.6-0.7.5, `docs/rhythmdeck-handoff.md`) ported to TracksDECK at Ian's request.

## Where things are

| File | What |
|---|---|
| `js/pw/project.js` | Undo / redo: `resetHistory`, `mark`, `commit`, `undo`, `redo` (snapshots of `entry.project` with levels and pans). `edit()`, `sceneEdited()`, `setMix()`, `fxEdited()` and `recRefresh()` commit. Load and Revert clear it. |
| `js/pw/roll.js` | Piano roll / drum grid plus toolbar (undo, redo, zoom), click rule, selection, keys, the Tracker (`paintTracker`, `.rtrk`), and `buildInspector` (step box, also used under the LCD by `panel.js`). |
| `js/pw/panel.js` | Tracker button, Undo / Redo under the pads, `mark()` on each press / key / run of wheel turns, step box under the LCD (`PAD_INSP_VIEWS`), drum Note view click rule, ring (`.cursel`), ←→ in step views (`padMove`). |
| `js/tracksdeck.js` | Ctrl+Z / Ctrl+Y undo the project on the TRACKS face, the patch on the EDITOR face. |
| `css/tracksdeck.css` | End of file: `.tgrid` styles (copied from `css/rhythmdeck.css`, track colours via `--tc`). |
| `tests/ui_tracksdeck_edit.cjs` | Browser test and screenshots (`SCHEME=dark`). `tests/ui_edit.cjs` follows the new click rule. |

## Differences from RhythmDECK

- A Tracks synth step holds up to 6 notes: the piano roll and tracker choose a note (`selNote`); the step box edits that note, or every note when none is chosen (click a chip again to unchoose). Micro step = where the notes start (delay), not six separate hits as on drums.
- Shift-drag in the piano roll still moves a note in sixths; Shift-click without moving opens the micro-step box.
- Tracker height is the pads plus the step box (toolbar included), so the side buttons don't stretch as much as with the lane.

## Not done / open

- Not undone: tempo, swing, mutes, Mute Recall, macro knobs, patch choices (the patch editor has its own undo).
- Synth Note view keeps its armed-step behaviour (a step press arms it for the keys); the click rule applies to drum steps there.
- Copy / paste of steps, typing straight into tracker cells.
- Known failures that are the same on main: `ui_roll.cjs` drag check, `ui_micro.cjs` and `ui_auto.cjs` need their own packs (Blue Monday, Apricots).
- Untested on Ian's packs and machine.

## Help text (0.37, 22 Dec 2026)

`js/pw/infotip.js` (shared with RhythmDECK 0.7.6) makes the i button and its box. In `panel.js` / `rpanel.js`, `setHint(help, prompt)` puts a view's help behind the i button and only the prompt (choose a project, Clear, Duplicate, Save, sample flip) on the page; `flash()` messages use the same line. Test `tests/ui_infotip.cjs`.

## Notes light up while playing (0.38, 22 Dec 2026)

- `js/pw/sounding.js` (shared with RhythmDECK 0.7.7): `soundingNow(player, track)` reads the player's own event list at the play position; `lightPads` puts `.sound` on the pads and on ▼ / ▲ when a note is outside the keys shown; `paintKeysLive` in each page script does the on-screen keyboard. Muted tracks stay dark.
- `followPage` / `holdPage` in `panel.js` and `rpanel.js`: Note view (and the Rhythm's Sample view) turns to 17-32 and back with the play head. It doesn't in the views that edit a chosen step (Velocity, Gate, ...), while a synth step is chosen for the keys, or after 1-16/17-32 was pressed to look at the other page.
- 0.38.1 / RhythmDECK 0.7.8: `fitOctave` in `sounding.js` (called by `followOctave` in both panels, state `st.fit`) moves the keyboard to the octave of the pattern playing; `.soundoct` is the ring for a note from another octave.
- Test `tests/ui_sounding.cjs <tracks pack with projects> [out dir]`. `ui_record.cjs` fails its "Macro 5" check with `undefined/ui.circuittrackspack`, the same before this change.

## Shorter help (0.38.3, 24 Dec 2026)
- Ian: help that is too long goes unread. Keep a view's text behind the i button to about 400 characters: the actions and what the marks mean, not buttons and boxes already labelled on screen.

## Scene chains (0.38.2, 24 Dec 2026)
- Mixer view: double-click the first scene (it flashes, state in `js/pw/scenechain.js`, `SceneChainPick`), then click or double-click the last. Shared by both DECKs. The first click still plays the scene at once. Clicking the flashing scene again, Esc, another view or another project cancels. ⌘/Alt-click on the last scene, or holding one pad and pressing another by touch, still work.
- The chain is one run, first to last scene (`sceneChain`, two bytes in the project), written by Save. Not an undo step. Test: `node tests/ui_scenechain.cjs`. Not yet tried on the hardware.

## Help sweep (0.38.4 / RhythmDECK 0.10.2, 24 Dec 2026)
- All i-button help, tooltips, messages and `tracksdeck/help.html` checked against the code. When a click rule or button changes, update four places: the view's `setHint`, the tooltip, the message (`flash`), and `help.html`.
- Fixed in 0.38.5 / 0.10.3 (Ian): the i button's row (`tools` in both panels) is never hidden, only the buttons in it; RhythmDECK's track buttons stay in the grids and the waveform editor. Tests: `ui_infotip.cjs`, `ui_rhythmdeck_padsel.cjs`.
- RhythmDECK's help page: `rhythmdeck/help.html` (24 Dec 2026), same structure as `tracksdeck/help.html`; keep both in step.
- Zoomed grids follow the play head (both DECKs, `js/pw/followhead.js`): the chosen track, or a longer one when the chosen pattern is 16 steps and another shown has 32. Scrolling by hand holds the view until the head is scrolled back into sight or play stops. Test `tests/ui_gridfollow.cjs <Tracks pack with projects>`.

## Hand-played sound goes through the project (0.39, 24 Dec 2026)
- Ian: work like RhythmDECK, with no extra switch; FX On/Off (pad 25 in FX view) is the way to hear a sound dry, as on the hardware.
- `js/tracksdeck.js`: the editor's synth now shares the project player's audio context. `routeSynth()` connects it to the chosen synth's mixer strip when a project of the open pack is loaded, otherwise to the output. Drum pads use `player.drum()` (which also fires the side chain). `applyVolume()` keeps the editor's synth at the level of the project's own synths. A muted track is silent by hand too, with a message once.
- Still dry on purpose: the Samples list (as recorded). A patch played on its own, with no project loaded, is as before.
- Test `tests/ui_handfx.cjs <Tracks pack with projects>`. Not yet heard by Ian.
