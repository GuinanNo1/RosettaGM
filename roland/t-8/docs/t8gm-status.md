# T8GM status (Roland T-8)

Started 11 Dec 2026. Ian owns a T-8; his backups are in `~/Documents/Claude/T-8/` (BACKUP-1 factory,
BACKUP-2 unchanged, BACKUP-3 shuffle 90 on 1-01 and 50 on 1-02). Format notes: `t8-file-format.md`.

## t8DECK 0.1 (`roland/t-8/t8deck/`, 12 Dec 2026)

- Ian asked for an explicit editor rather than editing through MIDI2t8 (name t8DECK, his pick: DECK = offline
  player and editor). Page script `roland/t-8/js/t8deck-app.js`; menu entry under Decks & Makers via `data/site.json`.
- Starts with 64 blank patterns; "Load my T-8 BACKUP folder" reads a backup (`readBackup` in `m2t8-core.js`)
  into pattern objects (`patFromPrm`; `writePat` writes them back). Patterns not edited are written byte for
  byte from the backup; edited ones keep every cell's other digits (substep, probability, off cells' digits, CY).
  Checked: Ian's BACKUP-3 bank 1 reads and writes back unchanged (`node roland/t-8/tests/t8deck_check.mjs <backup dir>`).
- Drum grid (MIDI2t8's), bass piano roll C0-C5 (press to add, drag to hold with ties, click a start to delete,
  click another row on the same step for a new pitch), Accent and Slide lanes, separate drum and bass LENGTH
  (the T-8 files have one each; the preview plays the bass looped inside the drum length), shuffle, copy/paste,
  clear, undo, looped Play, Play on with Follow, preview tempo.
- Preview player `roland/t-8/js/t8-play.js`, shared with t82MIDI (MIDI2t8 still has its own copy inline).
- Untested on hardware. Open: shuffle range (0-100 assumed), FLAM/TRIPLET not editable (kept as loaded),
  substep/probability not editable.

## t82MIDI 0.1 (`roland/t-8/t82midi/`, 12 Dec 2026)

- Core `roland/t-8/js/t2m-core.js` (decode a backup, build the MIDI song), page `roland/t-8/js/t2m-app.js`, preview
  player `roland/t-8/js/t8-play.js` (same file as t8DECK's PR 84). Test: `node roland/t-8/tests/t2m_check.mjs [backup dir [out.mid [first last [repeats [grid]]]]]`
  (round trip through MIDI2t8's arranger; every pattern of a backup).
- Save one pattern or a run (first..last, empty ones left out by default), each pattern 1-16 times; markers per pattern.
- Drums ch 10: BD 36, SD 38, Tom (LT) 45, Clap (HT) 39, CH 42, OH 46, hidden CY row 49 (one hit in Ian's backup); each
  changeable. Velocity = T-8 velocity x 12.7 (max 111); accented steps >= 112, so MIDI2t8 reads accents back.
  Sub steps 1-3 = 2-4 hits in the step, 4 = flam (unconfirmed codes); probability ignored (warned).
- Bass ch 2, Synth Bass 1: ties extend the note, a slide overlaps the next note by 1/4 step, other notes end half a step early;
  accent 120, else 90.
- Lengths: rhythm and bass LENGTH differ in 20 of Ian's 64 patterns (e.g. 2-12 drums 32 / bass 3). The longer sets the
  pattern length; the shorter loops inside it (how the T-8 chains such patterns is unchecked).
- Tempo typed in (patterns hold none); 8th-note steps double the MIDI tempo and write 6/8, 9/8 or 12/8 when the length fits.
- Not carried: shuffle (warned), probability. Untested by Ian so far.

## MIDI2t8 0.6 (13 Dec 2026)

- Ian asked for t8DECK's edit controls in MIDI2t8's pattern editor: **▶▶ Play on** (plays the edited pattern and the
  ones after it) with a **Follow** box (also governs Play preview), and **Copy / Paste / Clear / Undo** (undo stack of
  up to 200 edits across patterns; Undo switches to the pattern it changes; a rebuild empties it). "Reset to converted"
  (was "Undo my edits to this pattern") kept. MIDI2t8's inline player is gone: it uses `t8-play.js` like t8DECK and
  t82MIDI. The bass is still edited on the step row (t8DECK's piano roll not ported). Untested on hardware.

## MIDI2t8 0.5 (12 Dec 2026)

- Ian's RAWM SMF (12/8, 179 BPM, every note on an 8th) came out with hits on every other step, so each
  32-step pattern held only 16 real steps and bar lines fell mid-pattern. Now `arrange` takes `grid`
  (16 or 8; `autoGrid` picks 8 for 6/8, 9/8, 12/8) and `bars` (1 or 2; old `steps: 16|32` still read).
  Pattern length = bars x steps per bar (12/8 on 8ths: 12 or 24 steps). With 8th steps the T-8 tempo
  is half the MIDI tempo (warned and shown in the Save step). Beat numbers in the editor grid still
  bold every 4th step (shared `js/patview.js`, left alone).

## MIDI2t8 0.3 (12 Dec 2026)

- Simple/Advanced switch (shared `mode.js`, key `m2t8`). Step 4 "Preview and edit" has two views
  (`js/patview.js` at the repo root, shared with MIDI2SH4d): **Edit single pattern** (bank + number
  pickers, the 0.2 grid editor, looped Play/Stop) in both modes, and **View all patterns** in Advanced
  only. Save is step 5 again. No pattern name box: the .PRM files have no name field (checked against
  all 128 files of Ian's backups: only LENGTH/TRIPLET or LENGTH/SCALE/SHUFFLE/FLAM and STEP lines).

## MIDI2t8 0.2 (12 Dec 2026)

- Visible name is MIDI2t8 (lower-case t, Ian); URLs and file names unchanged.
- Preview: every playback goes through its own gain bus, so Stop or clicking another pattern cuts
  held bass notes (0.1 left a held note droning forever). A tie at the start of a pattern now sounds
  the note it continues. Each pattern has a ▶ button that loops that pattern alone.
- Backup reminder box at the top of the Save step.
- Advanced (checkbox under the preview): step 5 "Edit a pattern": bank + number pickers, a big step
  grid (drum cells toggle at a chosen velocity; bass step click selects, second click cycles
  Off/Note/Tie; note, accent, slide controls), looped Play/Stop, Clear, Undo. Edits change the
  arranged pattern objects in place (so the running preview and the download pick them up);
  any rebuild (parts, drum map, step 4 settings) drops them. Save becomes step 6.

## MIDI2t8 0.1 (`roland/t-8/midi2t8/`, for testing; grew into MIDI2Aira 20 Dec 2026, see roland/aira/docs/aira-status.md)

- Core `roland/t-8/js/m2t8-core.js`, page `roland/t-8/js/m2t8-app.js`. Test: `node roland/t-8/tests/m2t8_check.mjs [backup dir] [song.mid out dir [slot 1-64]]`.
- Part picker (Bass / Drums / Off), GM drum note -> T-8 sound table with per-note override, start
  slot, 16 or 32 steps per pattern, start bar, shuffle, grid preview with WebAudio stand-in sounds,
  optional backup folder merge, zip with BASS/ and RHYTHM/.
- Quantised to 16ths. Bass: lowest note wins a step, held notes tie, legato notes slide, vel >= 112 accents.
- Hardware test zip (project files `roland/t-8/`): Le Freak in bank 4 (4-01 to 4-16) over BACKUP-3.

## Next

1. DONE 11 Dec: Ian restored the test zip (Le Freak in bank 4 over BACKUP-3) on his T-8 and it worked. Still to listen for: accent/slide/tie feel, banks 1-3 unchanged.
2. DONE 12 Dec: t82MIDI 0.1. Next: Ian's listening check; apply shuffle once its timing is known.
3. Circuit/Move/EP -> T-8 via the same core.
