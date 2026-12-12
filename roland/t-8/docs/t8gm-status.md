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
- Shared player `roland/t-8/js/t8-play.js` (MIDI2t8 0.4.1 uses it too).
- Untested on hardware. Open: shuffle range (0-100 assumed), FLAM/TRIPLET not editable (kept as loaded),
  substep/probability not editable.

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

## MIDI2t8 0.1 (`roland/t-8/midi2t8/`, for testing)

- Core `roland/t-8/js/m2t8-core.js`, page `roland/t-8/js/m2t8-app.js`. Test: `node roland/t-8/tests/m2t8_check.mjs [backup dir] [song.mid out dir [slot 1-64]]`.
- Part picker (Bass / Drums / Off), GM drum note -> T-8 sound table with per-note override, start
  slot, 16 or 32 steps per pattern, start bar, shuffle, grid preview with WebAudio stand-in sounds,
  optional backup folder merge, zip with BASS/ and RHYTHM/.
- Quantised to 16ths. Bass: lowest note wins a step, held notes tie, legato notes slide, vel >= 112 accents.
- Hardware test zip (project files `roland/t-8/`): Le Freak in bank 4 (4-01 to 4-16) over BACKUP-3.

## Next

1. DONE 11 Dec: Ian restored the test zip (Le Freak in bank 4 over BACKUP-3) on his T-8 and it worked. Still to listen for: accent/slide/tie feel, banks 1-3 unchanged.
2. T82MIDI (read backups, write GM MIDI).
3. Circuit/Move/EP -> T-8 via the same core.
