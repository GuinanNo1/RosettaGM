# RosettaGM: notes for Claude sessions

RosettaGM is the umbrella for Ian's General MIDI translation tools for
grooveboxes. Device families keep their own names: **CircuitGM** (Novation
Circuit Tracks and Rhythm) and **MoveGM** (Ableton Move: the MoveGM pack and
MIDI2Move). The repo started from CircuitGM's history on 21 Nov 2026; the old
GuinanNo1/CircuitGM repo only redirects here.

Layout (12 Dec 2026, Ian: grouped by manufacturer before the site goes public):
one folder per manufacturer, one per device family inside it, so URLs read
`/<maker>/<device>/<tool>/` (`novation/circuit/`, `ableton/move/`,
`teenage-engineering/ep/`, `native-instruments/maschine/`, `polyend/tracker/`, `dirtywave/m8/`,
`roland/t-8/`, `yamaha/seqtrak/`, `m-vave/fm-1/`). Each family folder holds its tool pages
(`midi2circuit/`, `pack/`, …) and its own `js/`, `css/`, `data/`, `docs/`,
`tools/` and `tests/`. Tool pages are three levels deep: `../../../css/app.css`
(shared, at the root), `../js/…` and `../css/…` (the family's own). Only code
used by more than one family goes at the root. `index.html` is the RosettaGM
home; `<maker>/index.html` is generated; each family's `index.html` is its overview.
The old family folders (`circuitgm/`, `movegm/`, `ep_gm/`, `epgm/`, `maschinegm/`,
`seqtrakgm/`, `trackergm/`, `t8gm/`) hold only generated redirect pages: never
add files there. Never move a published page again without a redirect.

**One list builds the site:** `data/site.json` (makers, devices, tools, converter
formats, moved folders). After changing it, run `python3 tools/build_site.py`
from the repo root: it rewrites the menu on every page, the home page device
cards, the Converter finder grid, the manufacturer pages, placeholder pages for
planned devices, and the redirects. A new device = an entry in `site.json` (with
`"placeholder": true` until it has a page of its own) plus its folder; a new
tool = an entry under `tools` (converters with `from`/`to` formats). Handoff:
`docs/site-structure.md`.

## Move: where things are

- Format research: `ableton/move/docs/Move-File-Format-Notes.md`,
  `Move-Effects-Reference.md`, `MoveGM-build-notes.md`, `MIDI2Move-design.md`.
  Read these before changing any Move file writer.
- The MoveGM pack is in two places: unzipped in `ableton/move/pack/MoveGM/` (MIDI2Move
  fetches presets from there by default) and as the release asset
  `MoveGM-v0.4.zip` (tag `movegm-v0.4`, the pack page's download). Update both
  together. Only `.ablpresetbundle` files go inside `MoveGM/` (move.local rejects
  anything else); the zip's README and licence sit beside it. Get a release asset with `gh api -H "Accept: application/octet-stream"
  repos/GuinanNo1/RosettaGM/releases/assets/<id>` (gh release download uses
  GraphQL, which is blocked). Working copies, test Sets and the commercial packs
  used for research live in `~/Documents/Claude/Ableton Move Lab/` on Ian's
  Mac; the claude.ai Project "Ableton Move" has the handoff.
- EP2Move (`ableton/move/ep2move/`, 6 Dec 2026): EP `.ppak` -> Move Sets, EP2MIDI's reader + MIDI2Move's
  writer; handoff `ableton/move/docs/ep2move-status.md`.
  Effects (Default Reverb unless picked under Advanced) go through `M2M.fxDevice` / `addKitSend` / `addInsert` in `m2m-core.js`;
  templates `ableton/move/data/move-fx-templates.json`.
- TraxMOVE (`novation/circuit/vst/schwung/`, 0.3.1, 29 Dec 2026; a Schwung module, untested on a Move; was CircuitGM 0.1): Circuit packs with scene chains on the
  Move, on TraxVST's engine. Handoff `ableton/move/docs/traxmove-handoff.md`; study `tracks-synth-schwung.md`.
- After a MoveGM rebuild: copy `movegm-manifest.json` to `ableton/move/data/`, run
  `python3 ableton/move/tools/make_m2m_manifest.py`, bump MIDI2Move's version.
- Circuit2Move (`ableton/move/circuit2move/`, alpha 0.3, 6 Dec 2026; one Set per song via `M2M.fitScenes`, reverb via `M2M.addKitSend`/`addInsert`, both shared with EP2Move): `ableton/move/js/c2mv-core.js` reads packs with
  `novation/circuit/js/pack.js` + `song.js` and writes with `m2m-core.js`; handoff `ableton/move/docs/Circuit2Move-design.md`;
  test `node ableton/move/tests/c2mv_build.mjs <pack[@n]>`.
- Moving large files from Ian's Mac into this container is slow; ask him to
  attach big binaries to a GitHub release instead.

## EP series (Teenage Engineering): where things are

- Naming (3 Dec 2026, Ian): the family and its GM sound pack are **EP_GM** in text
  (folder and URLs: `teenage-engineering/ep/`, renamed from `epgm/` on 4 Dec 2026 at Ian's request; `epgm/` keeps redirect pages). Tools: Rhythm2EP,
  MIDI2EP, EP2MIDI, Deck2EP, EP2Makers.
- Latest EP series handoff (all tools, open items): `teenage-engineering/ep/docs/ep-handoff-2026-12-05.md` (previous: `ep-handoff-2026-12-04.md`).
- `teenage-engineering/ep/docs/rhythm2ep-status.md` is the Rhythm2EP handoff: what's verified on the
  EP-40, open issues and next steps. Start there.
- `teenage-engineering/ep/docs/ep-file-formats.md` has the format notes and hardware test results;
  read it before changing `teenage-engineering/ep/js/`. Ian owns an EP-40 only, so EP-133 and
  EP-1320 writing is untested.
- Saving for another EP model: `teenage-engineering/ep/js/epmodels.js` (meta.json and pad length per model) is
  used by the shared writer (Rhythm2EP's "Save for") and by EP2EP (`teenage-engineering/ep/ep2ep/`). Only
  EP-133 to EP-40 is hardware-tested (4 Dec 2026); label every other direction experimental.
  EP2EP handoff: `teenage-engineering/ep/docs/ep2ep-status.md`.
- Tracks2EP (`teenage-engineering/ep/tracks2ep/`, 4 Dec 2026) shares Rhythm2EP's page script and writer; its
  handoff is `teenage-engineering/ep/docs/tracks2ep-status.md`.
- MIDI2EP (`teenage-engineering/ep/midi2ep/`, 4 Dec 2026): same page script and writer; reader `teenage-engineering/ep/js/sources/midi.js`;
  handoff `teenage-engineering/ep/docs/midi2ep-status.md`.
- EP2MIDI (`teenage-engineering/ep/ep2midi/`, 5 Dec 2026): `teenage-engineering/ep/js/ep2midi.js` reads a `.ppak` and writes MIDI with
  `novation/circuit/js/midiwrite.js`; handoff `teenage-engineering/ep/docs/ep2midi-status.md`.
- EP_GM sound set (GM instruments as EP-40 multisamples with GeneralUser GS loops):
  `teenage-engineering/ep/tools/make_epgm.py`, `teenage-engineering/ep/pack/EP_GM/`; handoff `teenage-engineering/ep/docs/epgm-status.md`. Pack page
  `teenage-engineering/ep/pack/index.html` (script `teenage-engineering/ep/js/epgm-pack.js`: previews, downloads, starter .ppak builder).
- Never copy code from ep133-export-to-daw (AGPL-3.0); RosettaGM is MPL-2.0.
- Ian's EP test files and the EP-40 manual are in `~/Documents/Claude/TeenEngine/`
  on his Mac. Backup file names carry the unit's serial: keep them out of the repo.

## Maschine (Native Instruments): where things are

- Family folder `native-instruments/maschine/` (MaschineGM), started 4 Dec 2026. First tool: Maschine2MIDI
  (`native-instruments/maschine/maschine2midi/`, for testing 0.1, 6 Dec 2026; reader `native-instruments/maschine/js/mxprj.js`, converter
  `native-instruments/maschine/js/maschine2midi.js`). Start with `native-instruments/maschine/docs/maschine-status.md` (handoff and plan) and
  `native-instruments/maschine/docs/maschine-file-format.md`; tests in `native-instruments/maschine/tests/`.
- EP2Maschine (`native-instruments/maschine/ep2maschine/`, 0.1, 8 Dec 2026): EP2MIDI's reader + Circuit2Maschine's Template 4 writer;
  handoff `native-instruments/maschine/docs/ep2maschine-design.md`; test `node native-instruments/maschine/tests/ep2ms_build.mjs <file.ppak>`.
- Move2Maschine (`native-instruments/maschine/move2maschine/`, for testing 0.1, 8 Dec 2026): Move Sets on Circuit2Maschine's Template 4;
  core `native-instruments/maschine/js/mv2ms-core.js`, handoff `native-instruments/maschine/docs/move2maschine-design.md`, test `node native-instruments/maschine/tests/mv2ms_build.mjs <set>`.
- Ian's sample projects are in `~/Documents/Claude/Maschine/Maschine Projects/` on his Mac
  (read only; keep them and their samples out of the repo).
- Circuit2Maschine with TraxVST as the sound (Maschine Scenes and Patterns, Circuit-like PANEL page): study of 2 Jan 2027 and a first song to try,
  `native-instruments/maschine/docs/traxvst-hybrid-study.md`; builder `tools/mplus_traxvst_song.py`, tests `tests/traxvst_song_check.py`, `novation/circuit/vst/tests/host_notes.cpp`.
- Circuit2Maschine 0.7.0's TraxVST choice (2 Jan 2027, untested on hardware): core `native-instruments/maschine/js/trax-core.js`, template and plan from `tools/make_trax_plan.py`;
  handoff `native-instruments/maschine/docs/traxvst-mode-handoff.md`; tests `trax_check.mjs`, `trax_project_check.py`, `trax_page_check.cjs` (port 8765).
- ConvertWithMoss (LGPL-3.0) was read for the NI container layout; never copy its code.

## Polyend Tracker: where things are

- Family folder `polyend/tracker/` (TrackerGM), started 8 Dec 2026: Tracker, Tracker+, Tracker Mini on the
  Community Edition firmware (github.com/polyend/tracker-ce, MIT). Formats come from the CE source, not
  reverse-engineering: `polyend/tracker/docs/tracker-file-format.md`; reader/writer `polyend/tracker/js/ptfile.js`;
  handoff and plan `polyend/tracker/docs/trackergm-status.md`. Test: `node polyend/tracker/tests/tracker_format.mjs`.
- After a CE update, re-run `python3 polyend/tracker/tools/dump_layout.py <tracker-ce>` (arm-none-eabi-g++)
  and the test. Copy no CE code into the repo.
- TrackerGM 0.1 (`pack/`) and MIDI2Tracker 0.1 (`midi2tracker/`), 24 Dec 2026: sounds `js/tgm.js` + `data/trackergm.json` (cut from the
  EP_GM WAVs; kits in `pack/kits/`; made by `tools/make_trackergm.py`), converter `js/m2tr-core.js`, preview `js/tgm-play.js`. Tests
  `node polyend/tracker/tests/m2tr_check.mjs [song.mid]`, `tracker_page_check.cjs <song.mid>` (port 8765).
- Ian doesn't own a Tracker; a friend tests on hardware. Test 2 (`docs/tracker-hw-test-2.md`) is waiting for them; everything is
  labelled experimental until then.

## Akai MPC: where things are

- Family folder `akai/mpc/` (MPC_GM), started 25 Dec 2026: MPC_GM pack, MIDI2MPC 0.2 and Circuit2MPC 0.4, for MPC 3 and the MPC Sample. Ian has no
  MPC; MIDI2MPC and Circuit2MPC projects play in MPC 3 Beats on their Mac (26 Dec), nothing else is tried. Handoff `akai/mpc/docs/mpc-status.md`; format `akai/mpc/docs/mpc-file-format.md`.
- Writer `js/mpc-format.js` (templates in `data/`), targets `js/mpc-song.js`; tests `node akai/mpc/tests/mpc_check.mjs [song.mid | pack@n]`,
  `mpc_page_check.cjs <song.mid> <pack>` (port 8765). Melodee (AGPL) and ConvertWithMoss (LGPL): never copy code.

## Dirtywave M8: where things are

- Family folder `dirtywave/m8/` (m8_GM, names MIDI2m8 / Circuit2m8 / Move2m8 with a lower-case m, as Ian wrote them), started 27 Dec 2026. Tried only in
  the M8 Music Tracker iOS app (Ian has it, no M8); levels and times were measured from its renders. Handoff `dirtywave/m8/docs/m8-status.md`; format `dirtywave/m8/docs/m8-file-format.md`.
- Arranger `js/m8-song.js`, writer `js/m8-format.js`; tests `node dirtywave/m8/tests/m8_check.mjs [song.mid | pack@n | set.ablbundle]`,
  `m8_page_check.cjs <song.mid> <pack> <set>` (port 8765). Dirtywave's licence forbids emulating or reverse-engineering the firmware: use the
  MIT m8-file-parser only. m8convert and rem8xer have no licence: never copy code.
- Tracker2m8 (`tracker2m8/`, 0.1, 28 Dec 2026): Polyend Tracker <-> M8 on one page (Ian: one two-way page per pair of devices). Cores `js/t2m8-core.js`,
  `js/m82t-core.js`; handoff `dirtywave/m8/docs/tracker2m8-handoff.md`; tests `t2m8_check.mjs [files]`, `t2m8_page_check.cjs <project.zip> <bundle.zip>` (port 8765).
  A two-way tool in `data/site.json` has both formats in `from` and `to`, and `"twoWay": true`.
- EP2m8 (`ep2m8/`, 0.1, 28 Dec 2026): EP project <-> M8 on one page. Cores `js/e2m8-core.js`, `js/m82e-core.js` (EP side: `ep2midi.js`, `epwriter.js`);
  handoff `dirtywave/m8/docs/ep2m8-handoff.md`; tests `e2m8_check.mjs [files]`, `e2m8_page_check.cjs <project.ppak> <bundle.zip>` (port 8765).

## Roland T-8: where things are

- Family folder `roland/t-8/` (T8GM), started 11 Dec 2026. Ian owns a T-8; backups in `~/Documents/Claude/T-8/`.
  MIDI2t8 grew into MIDI2Aira (20 Dec 2026, `roland/aira/midi2aira/`; `roland/t-8/midi2t8/` redirects). T-8 core `roland/t-8/js/m2t8-core.js`; handoff `roland/t-8/docs/t8gm-status.md`; format
  `roland/t-8/docs/t8-file-format.md`; test `node roland/t-8/tests/m2t8_check.mjs [backup dir] [song.mid out dir [slot]]`.
  t82MIDI (`roland/t-8/t82midi/`, 0.1, 12 Dec 2026): core `roland/t-8/js/t2m-core.js`; test `node roland/t-8/tests/t2m_check.mjs [backup dir]`.
  t8DECK (`roland/t-8/t8deck/`, 0.1, 12 Dec 2026): pattern editor (drum grid, bass piano roll) over blank patterns or a backup;
  app `roland/t-8/js/t8deck-app.js`, shared player `roland/t-8/js/t8-play.js` (also t82MIDI); test `node roland/t-8/tests/t8deck_check.mjs [backup dir]`.

## Roland AIRA Compact (MIDI2Aira): where things are

- Family folder `roland/aira/` (20 Dec 2026): MIDI2Aira = MIDI2t8 + S-1 (J-6, P-6 later), patterns in the same
  slots and lengths on every machine, one zip per machine. Handoff `roland/aira/docs/aira-status.md`; S-1 format
  `roland/aira/docs/s1-file-format.md`; core `roland/aira/js/s1-core.js`; test `node roland/aira/tests/m2a_check.mjs`.
- s1DECK (`roland/aira/s1deck/`) and s1_2MIDI (`roland/aira/s1-2midi/`), 0.1, 24 Dec 2026: pattern code `roland/aira/js/s1-pattern.js`;
  tests `node roland/aira/tests/s1_check.mjs [BACKUP dir]`, `s1_page_check.cjs` (port 8765).
- AiraDECK (`roland/aira/airadeck/`, 0.1, 27 Dec 2026): plays a MIDI2Aira song on all connected AIRAs (page = clock, pattern changes by program change).
  Player `js/deck-player.js`, song reader `js/deck-song.js` (also writes MIDI2Aira's zip comment); handoff `roland/aira/docs/airadeck-handoff.md`;
  tests `airadeck_check.mjs`, `airadeck_page_check.cjs <song.mid>` (port 8765). Not yet tried on hardware.
- Ian's S-1 backup and manual: `~/Documents/Claude/Roland/S-1/`. The commercial patch packs there are format
  examples only: never commit them or anything derived from them.

## Roland SH-4d: where things are

- Family folder `roland/sh-4d/` (SH4dGM, names MIDI2SH4d / SH4d2MIDI with lower-case d, Ian 12 Dec 2026).
  Format and tools: `roland/sh-4d/docs/sh4d-file-format.md`; core `roland/sh-4d/js/sh4d-core.js`; tone list
  `roland/sh-4d/data/sh4d-tones.json`; test `node roland/sh-4d/tests/sh4d_check.mjs <SH4d.svd>`.
  SH4dGM map (GM program/kit -> preset): `roland/sh-4d/data/sh4d-gm.json`, page `roland/sh-4d/pack/`; handoff `roland/sh-4d/docs/sh4d-handoff.md`.
  Restore only accepts the name `SH4d.svd`; Ian's backups are in `~/Documents/Claude/Roland/SH-4D/`.
  Circuit2SH4d (`roland/sh-4d/circuit2sh4d/`, 0.1, 12 Dec 2026): core `roland/sh-4d/js/c2sh-core.js` renders a Circuit
  project into a MIDI-like song for sh4d-core's `arrange`/`writePatterns`; handoff in `roland/sh-4d/docs/sh4d-handoff.md`;
  test `node roland/sh-4d/tests/c2sh_build.mjs <SH4d.svd> <pack[@n]> [out.svd] [first slot]`.
  Move2SH4d (`roland/sh-4d/move2sh4d/`, 0.1, 12 Dec 2026): core `roland/sh-4d/js/mv2sh-core.js` (Move2Maschine's Set reader);
  test `node roland/sh-4d/tests/mv2sh_build.mjs <SH4d.svd> <set.ablbundle> [out.svd] [first slot]`.
  SH4dDECK (`roland/sh-4d/sh4ddeck/`, 0.2, 13 Dec 2026): chain-wide tone/octave/mix level/level/pan/mute/sends; app
  `roland/sh-4d/js/sh4ddeck-app.js`; test `node roland/sh-4d/tests/sh4ddeck_check.mjs <SH4d.svd>`; mixer offsets confirmed with a backup (format doc).
  Step 4 builds a song (0.4, 24 Dec 2026): written as a chain (`writeSongChain`) or played live over Web MIDI: `js/song-chain.js` + `js/song-chain-ui.js`; tests `song_chain_check.mjs`, `song_page_check.mjs` (port 8765). Drum grid (0.5): `js/drum-grid.js`, test `drum_grid_check.mjs`.

## SEQTRAK (Yamaha): where things are

- Family folder `yamaha/seqtrak/` (SeqtrakGM), started 8 Dec 2026. Ian doesn't own a SEQTRAK; his friend
  James tests. Start with `yamaha/seqtrak/docs/seqtrak-status.md` (findings, plan, what to ask James).
- No user-made project file: tools are live Web MIDI SysEx pages. Protocol source:
  github.com/jaeggerr/seqtrak-docs (MIT; credit it). SEQTRAK Probe (`yamaha/seqtrak/probe/`) is read
  only: `isReadOnly()` in `yamaha/seqtrak/js/stk-sysex.js` whitelists reads; keep it that way.
- Seqtrak2MIDI (`yamaha/seqtrak/seqtrak2midi/`, 0.1, 15 Dec 2026): core `yamaha/seqtrak/js/s2m-core.js`; its only write is
  Pattern Select (`isPatternSelect()`), restored after reading; handoff in `yamaha/seqtrak/docs/seqtrak-status.md`;
  tests `node yamaha/seqtrak/tests/s2m_check.mjs [probe-log.json]`, `s2m_page_check.mjs` (port 8765).
- MIDI2Seqtrak + Tracks2Seqtrak (drafts 0.1, 16 Dec 2026, fake device only): core `yamaha/seqtrak/js/stk-write.js` (write guard
  `isAllowedWrite` in `stk-sysex.js`), page `js/stk-write-app.js`, Circuit loader `js/c2st-core.js`; handoff
  `yamaha/seqtrak/docs/seqtrak-writer-handoff.md`; tests `stk_write_check.mjs [song.mid | pack@n]`, `stk_write_page_check.mjs` (port 8765).
- Tests: `node yamaha/seqtrak/tests/stk_sysex_check.mjs`; `node yamaha/seqtrak/tests/probe_page_check.mjs`
  (repo root on port 8765) runs the page against `tests/fake-seqtrak.js`.

## M-Vave FM-1 with MiniTraxFM: where things are

- Family folder `m-vave/fm-1/` (24 Dec 2026) for Ian's MiniTraxFM firmware (GuinanNo1/fm1-minitrax; firmware changes don't
  belong in this repo). MiniTraxGM 0.3 = `pack/` (page), `data/minitraxgm*.json`, made with the firmware's simulator by `tools/` (sampled set: `make_sampled_previews.mjs`; page test `mtg_page_check.cjs`).
  Handoff `m-vave/fm-1/docs/minitraxgm-handoff.md`; test `python3 m-vave/fm-1/tests/mtx_restore_check.py <file.mtx>`.
  MIDI2MiniTrax 0.3 (`midi2minitrax/`; sampled set `js/m2mt-sampled.js`, tests `m2mt_sampled_check.mjs`, `m2mt_sampled_page_check.cjs`): the `.mtx` layout is all in `js/mtx-format.js`, arranger `js/m2mt-core.js`, the firmware as
  WebAssembly (from `circuit2minitrax/`: sounds, saving, preview) `js/m2mt-fw.js`, test `m2mt_fw_check.mjs`; handoff
  `m-vave/fm-1/docs/midi2minitrax-handoff.md`; tests `node m-vave/fm-1/tests/m2mt_check.mjs [song.mid]` (simulator from a built
  fm1-minitrax checkout), `m2mt_page_check.cjs` (port 8765). Only three drum tracks sound at once.
  Circuit2MiniTrax (`circuit2minitrax/`, 2.0, 1 Jan 2027) is made in fm1-minitrax (`web-converter/`): don't edit it here. To update it, run
  `node web-converter/rosettagm.mjs <this repo>` there, then `python3 tools/build_site.py` here. It replaced the retired 0.1.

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

- `novation/circuit/docs/circuit-tracks-file-formats.md`,
  `novation/circuit/docs/circuit-rhythm-format.md`: file formats, byte offsets, what
  has been confirmed on the hardware.
- `novation/circuit/docs/traxvst-handoff.md`: TraxVST (`novation/circuit/vst/`, 0.4.6, 2 Jan 2027, was CircuitVST; Maschine+ screens in `vst/maschine/`), the C++ plugin for
  Tracks and Rhythm packs. Its mixer, drum and sample laws are a port of the DECKs': change both together.
- `novation/circuit/docs/time-signature-handoff.md`: 12/8 and odd meters in MIDI2Circuit and
  MIDI2Rhythm (already bar-aligned), project switching on the Tracks, the parked "one pattern
  per project" option.
- `<maker>/<device>/docs/versions.md`: the version shown on each tool page of that family.
- `docs/meter-handoff.md`: MIDI files whose first meter isn't the main one (Wii Shop); every MIDI2 tool uses the main meter (`inMainMeter(parseMidi(...))` in midifile.js; MIDI2Move has its own copy), test `node tests/meter_check.mjs`; future "follow meter changes".
- `README.md`: RosettaGM layout; `novation/circuit/README.md`: Circuit files and test
  commands (run from `novation/circuit/`, with the repo root served on port 8765).

## Conventions

- Load step and help on tool pages (24 Dec 2026): `js/loadstep.js` (drop anywhere, wrong-kind message, small box after a
  load) and `js/infotip.js` at the root. Long help is `<p class="hint tip">` (goes behind the step's i button); keep one short
  line on the page. Handoff `docs/load-step-handoff.md`; test `node tests/loadstep_check.cjs [files dir]` (port 8765).
- Every tool page shows its version next to its status badge. Bump it, and
  the `?v=` cache tags on the page's CSS/JS, with each change.
- Ian is red/green colour blind: refer to Components' pack/project colours by
  palette number 1–14, left to right (top row 1–7, bottom row 8–14), not
  by colour name.
- The site menu is the same on every page (five dropdown groups: Devices by
  manufacturer, General MIDI Packs, MIDI Converters, Decks & Makers, Pack
  Trimming), including TracksDECK's `topnav`. It is generated: edit
  `data/site.json` and run `python3 tools/build_site.py`; never hand-edit menus.
- Decks & Makers naming (27 Nov 2026): `<Device>DECK` is the offline player
  and editor (TracksDECK, was PatchWorker), `<Device>MAKER` the live editor
  over USB (TracksMAKER; RhythmDECK, RhythmMAKER; later MoveDECK / MoveMAKER).
  Capitals in titles, menus and text; URLs, file names and storage keys stay
  lower case (`tracksdeck/`, `circuitgm-tracksdeck-*`). Planned modules have
  "Coming soon" placeholder pages and "(soon)" menu entries.
- Trax names (27 Dec 2026, Ian): things that emulate a Circuit are **TraxVST** and **TraxMOVE** (MiniTrax on the FM-1), subtitle
  "Plays Circuit Tracks and Rhythm packs". "Circuit" in a tool's name is for tools that make or read files for the Circuit.
- Not affiliated with Novation, Focusrite or Ableton. GeneralUser GS (S.
  Christian Collins) is credited wherever its samples are used; commercial
  Move packs on Ian's Mac are research only, never copied.
