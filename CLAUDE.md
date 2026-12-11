# RosettaGM: notes for Claude sessions

RosettaGM is the umbrella for Ian's General MIDI translation tools for
grooveboxes. Device families keep their own names: **CircuitGM** (Novation
Circuit Tracks and Rhythm) and **MoveGM** (Ableton Move: the MoveGM pack and
MIDI2Move). The repo started from CircuitGM's history on 21 Nov 2026; the old
GuinanNo1/CircuitGM repo only redirects here.

Layout: one folder per device family, so new grooveboxes slot in without
touching the others. `circuitgm/` holds the Circuit pages (`tracksgm/`,
`midi2circuit/`, …), plus its own `js/`, `css/`, `data/`, `docs/` and
`tests/`; `movegm/` holds the Move pack page (`pack/`), `midi2move/`, and
its own `js/`, `css/`, `data/`, `docs/`, `tools/` and `tests/`.
Tool pages are two levels deep: `../../css/app.css` (shared, at the root),
`../js/…` and `../css/…` (the family's own). Only code used by more than one
family goes at the root (`css/app.css`; a `js/shared/` when Move starts sharing
the MIDI reader). `index.html` is the RosettaGM home; each family's
`index.html` is its overview. A new family gets `<device>gm/` and an entry in
the menu's Devices group on every page.

## Move: where things are

- Format research: `movegm/docs/Move-File-Format-Notes.md`,
  `Move-Effects-Reference.md`, `MoveGM-build-notes.md`, `MIDI2Move-design.md`.
  Read these before changing any Move file writer.
- The MoveGM pack is in two places: unzipped in `movegm/pack/MoveGM/` (MIDI2Move
  fetches presets from there by default) and as the release asset
  `MoveGM-v0.4.zip` (tag `movegm-v0.4`, the pack page's download). Update both
  together. Only `.ablpresetbundle` files go inside `MoveGM/` (move.local rejects
  anything else); the zip's README and licence sit beside it. Get a release asset with `gh api -H "Accept: application/octet-stream"
  repos/GuinanNo1/RosettaGM/releases/assets/<id>` (gh release download uses
  GraphQL, which is blocked). Working copies, test Sets and the commercial packs
  used for research live in `~/Documents/Claude/Ableton Move Lab/` on Ian's
  Mac; the claude.ai Project "Ableton Move" has the handoff.
- EP2Move (`movegm/ep2move/`, 6 Dec 2026): EP `.ppak` -> Move Sets, EP2MIDI's reader + MIDI2Move's
  writer; handoff `movegm/docs/ep2move-status.md`.
  Effects (Default Reverb unless picked under Advanced) go through `M2M.fxDevice` / `addKitSend` / `addInsert` in `m2m-core.js`;
  templates `movegm/data/move-fx-templates.json`.
- After a MoveGM rebuild: copy `movegm-manifest.json` to `movegm/data/`, run
  `python3 movegm/tools/make_m2m_manifest.py`, bump MIDI2Move's version.
- Circuit2Move (`movegm/circuit2move/`, alpha 0.3, 6 Dec 2026; one Set per song via `M2M.fitScenes`, reverb via `M2M.addKitSend`/`addInsert`, both shared with EP2Move): `movegm/js/c2mv-core.js` reads packs with
  `circuitgm/js/pack.js` + `song.js` and writes with `m2m-core.js`; handoff `movegm/docs/Circuit2Move-design.md`;
  test `node movegm/tests/c2mv_build.mjs <pack[@n]>`.
- Moving large files from Ian's Mac into this container is slow; ask him to
  attach big binaries to a GitHub release instead.

## EP series (Teenage Engineering): where things are

- Naming (3 Dec 2026, Ian): the family and its GM sound pack are **EP_GM** in text
  (folder and URLs: `ep_gm/`, renamed from `epgm/` on 4 Dec 2026 at Ian's request; `epgm/` keeps redirect pages). Tools: Rhythm2EP,
  MIDI2EP, EP2MIDI, Deck2EP, EP2Makers.
- Latest EP series handoff (all tools, open items): `ep_gm/docs/ep-handoff-2026-12-05.md` (previous: `ep-handoff-2026-12-04.md`).
- `ep_gm/docs/rhythm2ep-status.md` is the Rhythm2EP handoff: what's verified on the
  EP-40, open issues and next steps. Start there.
- `ep_gm/docs/ep-file-formats.md` has the format notes and hardware test results;
  read it before changing `ep_gm/js/`. Ian owns an EP-40 only, so EP-133 and
  EP-1320 writing is untested.
- Saving for another EP model: `ep_gm/js/epmodels.js` (meta.json and pad length per model) is
  used by the shared writer (Rhythm2EP's "Save for") and by EP2EP (`ep_gm/ep2ep/`). Only
  EP-133 to EP-40 is hardware-tested (4 Dec 2026); label every other direction experimental.
  EP2EP handoff: `ep_gm/docs/ep2ep-status.md`.
- Tracks2EP (`ep_gm/tracks2ep/`, 4 Dec 2026) shares Rhythm2EP's page script and writer; its
  handoff is `ep_gm/docs/tracks2ep-status.md`.
- MIDI2EP (`ep_gm/midi2ep/`, 4 Dec 2026): same page script and writer; reader `ep_gm/js/sources/midi.js`;
  handoff `ep_gm/docs/midi2ep-status.md`.
- EP2MIDI (`ep_gm/ep2midi/`, 5 Dec 2026): `ep_gm/js/ep2midi.js` reads a `.ppak` and writes MIDI with
  `circuitgm/js/midiwrite.js`; handoff `ep_gm/docs/ep2midi-status.md`.
- EP_GM sound set (GM instruments as EP-40 multisamples with GeneralUser GS loops):
  `ep_gm/tools/make_epgm.py`, `ep_gm/pack/EP_GM/`; handoff `ep_gm/docs/epgm-status.md`. Pack page
  `ep_gm/pack/index.html` (script `ep_gm/js/epgm-pack.js`: previews, downloads, starter .ppak builder).
- Never copy code from ep133-export-to-daw (AGPL-3.0); RosettaGM is MPL-2.0.
- Ian's EP test files and the EP-40 manual are in `~/Documents/Claude/TeenEngine/`
  on his Mac. Backup file names carry the unit's serial: keep them out of the repo.

## Maschine (Native Instruments): where things are

- Family folder `maschinegm/` (MaschineGM), started 4 Dec 2026. First tool: Maschine2MIDI
  (`maschinegm/maschine2midi/`, for testing 0.1, 6 Dec 2026; reader `maschinegm/js/mxprj.js`, converter
  `maschinegm/js/maschine2midi.js`). Start with `maschinegm/docs/maschine-status.md` (handoff and plan) and
  `maschinegm/docs/maschine-file-format.md`; tests in `maschinegm/tests/`.
- EP2Maschine (`maschinegm/ep2maschine/`, 0.1, 8 Dec 2026): EP2MIDI's reader + Circuit2Maschine's Template 4 writer;
  handoff `maschinegm/docs/ep2maschine-design.md`; test `node maschinegm/tests/ep2ms_build.mjs <file.ppak>`.
- Move2Maschine (`maschinegm/move2maschine/`, for testing 0.1, 8 Dec 2026): Move Sets on Circuit2Maschine's Template 4;
  core `maschinegm/js/mv2ms-core.js`, handoff `maschinegm/docs/move2maschine-design.md`, test `node maschinegm/tests/mv2ms_build.mjs <set>`.
- Ian's sample projects are in `~/Documents/Claude/Maschine/Maschine Projects/` on his Mac
  (read only; keep them and their samples out of the repo).
- ConvertWithMoss (LGPL-3.0) was read for the NI container layout; never copy its code.

## Polyend Tracker: where things are

- Family folder `trackergm/` (TrackerGM), started 8 Dec 2026: Tracker, Tracker+, Tracker Mini on the
  Community Edition firmware (github.com/polyend/tracker-ce, MIT). Formats come from the CE source, not
  reverse-engineering: `trackergm/docs/tracker-file-format.md`; reader/writer `trackergm/js/ptfile.js`;
  handoff and plan `trackergm/docs/trackergm-status.md`. Test: `node trackergm/tests/tracker_format.mjs`.
- After a CE update, re-run `python3 trackergm/tools/dump_layout.py <tracker-ce>` (arm-none-eabi-g++)
  and the test. Copy no CE code into the repo.
- Ian doesn't own a Tracker; a friend tests on hardware. Site: overview `trackergm/index.html` ("Coming soon",
  untested and experimental, based on the CE source), home page panel and Devices menu entry (8 Dec 2026).

## Roland T-8: where things are

- Family folder `t8gm/` (T8GM), started 11 Dec 2026. Ian owns a T-8; backups in `~/Documents/Claude/T-8/`.
  MIDI2T8 (`t8gm/midi2t8/`, 0.1): core `t8gm/js/m2t8-core.js`; handoff `t8gm/docs/t8gm-status.md`; format
  `t8gm/docs/t8-file-format.md`; test `node t8gm/tests/m2t8_check.mjs [backup dir] [song.mid out dir [slot]]`.

## SEQTRAK (Yamaha): where things are

- Family folder `seqtrakgm/` (SeqtrakGM), started 8 Dec 2026. Ian doesn't own a SEQTRAK; his friend
  James tests. Start with `seqtrakgm/docs/seqtrak-status.md` (findings, plan, what to ask James).
- No user-made project file: tools are live Web MIDI SysEx pages. Protocol source:
  github.com/jaeggerr/seqtrak-docs (MIT; credit it). SEQTRAK Probe (`seqtrakgm/probe/`) is read
  only: `isReadOnly()` in `seqtrakgm/js/stk-sysex.js` whitelists reads; keep it that way.
- Tests: `node seqtrakgm/tests/stk_sysex_check.mjs`; `node seqtrakgm/tests/probe_page_check.mjs`
  (repo root on port 8765) runs the page against `tests/fake-seqtrak.js`.

## Circuit: check the official guides before reverse-engineering


Ian keeps Novation's official documents on his Mac, in
`~/Documents/Claude/CircuitGM-testdata/guides/` (a connected folder when the
chat is linked to his computer; ask for access to `CircuitGM-testdata` if it
isn't). **Search these first** when you need a parameter's name, range,
meaning, default or MIDI number. Earlier sessions spent time on hardware tests
for facts that were already in the Programmer's Reference.

| File | What it has |
|---|---|
| `circuit_tracks_programmer_s_reference_guide_v3.pdf` | **Circuit Tracks Programmer's Reference v3**: the patch SysEx layout and every synth parameter (name, range, default), CC and NRPN numbers for synths, drums, mixer and FX (reverb and delay parameters, sends), MIDI channels. The Rhythm has no reference guide of its own; its shared parameters (FX values, for example) match this one. |
| `circuit_tracks_user_guide_v3_en (2).pdf` | Circuit Tracks User Guide v3: views, FX presets, scenes, mixer, setup and advanced setup. |
| `Circuit Rhythm User Guide v1.0 English - EN.pdf` | Circuit Rhythm User Guide v1.0. |
| `circuit_rhythm_2.0_firmware_update_addendum_v1_english_en.pdf` | Circuit Rhythm 2.0 firmware addendum (Grid FX and other 2.0 features). |
| `Circuit 1.8 User Guide.pdf`, `circuit-ug-en-03-v1-6.pdf` | The original Circuit (not Tracks): background only. |

Other test data sits next to `guides/`: `tracks/` and `rhythm/` (packs
saved from the hardware) and `midi/` (test songs). Calibration results and
hardware recordings stay local; the repo only describes the method.

## Where things are documented in the repo

- `circuitgm/docs/circuit-tracks-file-formats.md`,
  `circuitgm/docs/circuit-rhythm-format.md`: file formats, byte offsets, what
  has been confirmed on the hardware.
- `<family>/docs/versions.md`: the version shown on each tool page of that family.
- `README.md`: RosettaGM layout; `circuitgm/README.md`: Circuit files and test
  commands (run from `circuitgm/`, with the repo root served on port 8765).

## Conventions

- Every tool page shows its version next to its status badge. Bump it, and
  the `?v=` cache tags on the page's CSS/JS, with each change.
- Ian is red/green colour blind: refer to Components' pack/project colours by
  palette number 1–14, left to right (top row 1–7, bottom row 8–14), not
  by colour name.
- The site menu is the same on every page (five dropdown groups: Devices,
  General MIDI Packs, MIDI Converters, Decks & Makers, Pack Trimming); add a
  new tool to it on all pages, including TracksDECK's `topnav` and the
  RosettaGM home page. The MIDI Converters dropdown is generated: add a converter
  to `GROUPS` in `tools/menu_converters.py` (grouped by the device it makes files
  for), run `python3 tools/menu_converters.py` from the repo root, and add it to
  the grid on the Converter finder page (`converters/index.html`).
- Decks & Makers naming (27 Nov 2026): `<Device>DECK` is the offline player
  and editor (TracksDECK, was PatchWorker), `<Device>MAKER` the live editor
  over USB (TracksMAKER; RhythmDECK, RhythmMAKER; later MoveDECK / MoveMAKER).
  Capitals in titles, menus and text; URLs, file names and storage keys stay
  lower case (`tracksdeck/`, `circuitgm-tracksdeck-*`). Planned modules have
  "Coming soon" placeholder pages and "(soon)" menu entries.
- Not affiliated with Novation, Focusrite or Ableton. GeneralUser GS (S.
  Christian Collins) is credited wherever its samples are used; commercial
  Move packs on Ian's Mac are research only, never copied.
