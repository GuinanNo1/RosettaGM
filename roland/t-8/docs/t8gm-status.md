# T8GM status (Roland T-8)

Started 11 Dec 2026. Ian owns a T-8; his backups are in `~/Documents/Claude/T-8/` (BACKUP-1 factory,
BACKUP-2 unchanged, BACKUP-3 shuffle 90 on 1-01 and 50 on 1-02). Format notes: `t8-file-format.md`.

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
