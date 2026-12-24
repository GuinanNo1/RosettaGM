# MaschineGM status and plan

Handoff for the Native Instruments Maschine workstream (Maschine Mk3, Maschine+ and the Maschine 2 software). Started 4 Dec 2026. Format notes: `maschine-file-format.md`.

**Now (24 Dec 2026): start from `maschine-plus-lab.md`; tool versions are in `versions.md`. Everything below is the history from 4 to 13 Dec.**

**Status (7 Dec 2026): Maschine2MIDI 0.2, for testing (PR 38 merged 7 Dec; 0.2 reads Maschine 3 saves).** Ian chose option 1 (Maschine2MIDI) while waiting to send a Maschine+ project, a `.mxgrp` and a `.mxsnd`. Format research is in PR 13 (merged); Maschine2MIDI, the JavaScript reader, the MaschineGM overview page and the menu entries came in the next PR.

**17 Dec 2026: Template 5 (made on the Maschine+ through its MCP server) gives every Template 4 converter Timeline sections (scenes chain) and a master Limiter; hardware test 10 passed. Start from `maschine-plus-lab.md` ("Next stage": levels by measurement).**

## Resuming

1. Read this file, then `maschine-file-format.md`.
2. Check whether Ian has sent the files listed at the end; run `node native-instruments/maschine/tests/read_mxprj.mjs -v <file>` on any new file first (a Maschine+ save should read like a 2.16 save).
3. Ian's projects are on his Mac (below); stage them with folder access to `~/Documents/Claude/Maschine`.

## Where things are

- Ian's sample projects: `~/Documents/Claude/Maschine/Maschine Projects/` on his Mac (23 `.mxprj` saved by Maschine 2.1.1 to 2.17.4, 12 Maschine 1 `.mprj`, and their `… Samples` folders). Read only; the projects and samples stay out of the repo.
- `../js/mxprj.js`: the reader (browser and Node): `readMxprj(buffer)` gives `{ maschineVersion, name, tempo, groups: [{ label, name, sounds, patterns: [{ name, length, notes }] }], scenes: [{ name, clips: [{ group, pattern }] }], warnings }`.
- `../js/maschine2midi.js`: `planSounds` (drum or instrument, GM note or program guessed from names), `songOrder`, `projectToMidi` (writes with `novation/circuit/js/midiwrite.js`).
- `../maschine2midi/` and `../js/m2mid/app.js`: the page. `../index.html`: MaschineGM overview.
- Tests: `node native-instruments/maschine/tests/read_mxprj.mjs [-v] files…` (summary per project), `node native-instruments/maschine/tests/maschine2midi.mjs <out-dir> files…` (writes .mid, reads it back and compares note counts; `LAYOUT=patterns` for every pattern).
- `../tests/mxprj_notes.mjs`: writes random notes into both templates and wants every one back from the reader; run it after any change to `mxprj.js` or the writer (24 Dec 2026, reader 0.2.3: three lost-note bugs fixed, still to check on a Maschine 2 save whose first note isn't at the start of its pattern).
- `../tools/mxprj_dump.py`: the first Python dumper; superseded by `mxprj.js` (its `--json` output is unreliable).

## What works

- On all 21 projects with patterns, every note list is read (choir of doom: 242 notes, the sum of its list counts) and the MIDI file reads back with the same notes. Scenes are found in every project with patterns. Jazz basics, african and guitar have no notes.
- Many projects use only one scene and leave most patterns out of it; the page then defaults to "Every pattern" (each group's pattern 1 together, then pattern 2 …) and warns what a scene-only file would leave out.
- Not decoded: Arranger sections, mixer, effects, automation, MIDI controller events, swing, choke groups, Maschine 1 `.mprj` (the page asks for a resave in Maschine 2).
- 960 ticks per quarter note is still inferred; it matches every pattern length seen.

## MIDI2Maschine 0.5: patterns and song grid (12 Dec 2026)

- Simple (and Advanced "One long pattern") is unchanged: Template 3, the whole song as each group's Pattern 1.
- Advanced "Pattern length" (default 16 since 0.5.1) 1/2/4/8/16/32 bars of the song's meter: Template 4 (`data/c2m-template.mxprj`,
  shared with Circuit2Maschine), section n = Pattern n of each group in Scene n, named "Bars 1-8"; empty
  sections leave the scene slot empty. Over 16 sections the next longer length is used; over 16 x 32 bars the
  rest is cut (warned). 1,024 notes per pattern. The arranger still holds Template 4's single section, so scenes
  are played in Ideas view.
- Song grid (groups x sections) with cell and group mutes, solo, play from a column; in long-pattern mode the
  columns are just bar ranges of Pattern 1.
- Hardware test 8 PASSED (Ian, 13 Dec): Ode scenes 1-5 make the full song, 12/8 patterns are 4 bars. The
  scenes don't chain because the Arranger isn't written (play them in Ideas view).
- 0.6 (13 Dec): the project opens in the song's time signature (numerator 1-16 over 2/4/8/16; format notes
  "Time signature"). Move2Maschine 0.1.6 passes the Set's `timeSignature` too. Hardware test 9: project files
  `maschinegm/tests/MIDI2Maschine-test9-rawm-12-8.zip` (bars 33-48 of Ian's RAWM, private: never in the repo;
  4-bar patterns and one pattern, both 12/8): PASSED (Ian, 13 Dec): both open in 12/8 and scenes played in
  order sound right. Open: the MIDI2Maschine output still distorts on the Maschine+ (Ian to troubleshoot;
  see "Levels and a master limiter" below).
  Test: `node native-instruments/maschine/tests/m2ms_sections.mjs - 4 - 12/8`.
  Test: `node native-instruments/maschine/tests/m2ms_sections.mjs [song.mid|-] [bars] [out-dir]`.
- **Later: write the Arranger** (scene order, so scenes chain into the song) once a template with 16 sections
  exists; same gap as Circuit2Maschine. Tempo and time signature changes inside a song are still dropped.

## MaschineGM pack v0.2 (8 Dec 2026)

Eight drum kits from GeneralUser GS replace v0.1's single GM Drum Kit: GM Kit 001 Standard (v0.1's samples),
009 Room, 017 Power, 025 Electronic, 026 TR-808, 033 Jazz, 041 Brush and 049 Orchestra. Each is a 16-zone
Sampler on GM notes 36-51 (the template's 16 zones can't grow, so notes outside fold to the nearest kit sound
in MIDI2Maschine). Build: unzip v0.1's `GM Drum Kit.mxsnd` as the template, then
`python3 tools/make_mgm_sound.py "<GM Drum Kit.mxsnd>" GeneralUser-GS.sf2 <out> kits`; copy `mgm-kits.json`
and the "0" entry of `mgm-zones.json` into `data/`. The zip is v0.1's with the GM Drum Kit swapped for the
kits; Ian publishes it as release `maschinegm-v0.2`. MIDI2Maschine 0.3 picks the kit in Advanced mode.

## Levels and a master limiter (open idea, Ian 9 Dec 2026)

The Maschine+ has no limiter on its master output; the Move (and most grooveboxes) do. Converted projects
therefore ship with conservative levels, and Ian found (9 Dec, Move2Maschine GLUE) that raising them on the
Maschine+ brings the distortion back. **Idea to come back to:** put a Limiter (or Maximizer) on the master of
the shared Template 4 (`data/c2m-template.mxprj`) so every converter can raise its levels again. That needs a
Maschine+ save of Template 4 with a Limiter added on the master (to find its rows), then a hardware listen.
Ian may try a limiter by hand first.

**Move2Maschine levels (9 Dec): Ian is testing via the page.** Its distortion is specific to this converter: GLUE still distorts in the
Maschine+ output stage after 0.1.3 (GO less so). 0.1.4 drops every group a further 7 dB (`HEADROOM_DB` -13), a
stopgap matching the -7 dB Ian needed on his mixer. Ian is converting with the live page and trying levels on the Maschine+ to find non-distorting settings.
Projects now open at 1.1.1: the playhead int after the project name (archive row 2) is 0 in Template 4 (PR 68).

Where levels stand (9 Dec):
- **Send effects**: Template 4's Plate Reverb (A15) and Beat Delay (A16) ship at Mix 50%, which brings dry sound
  back with each send. Ian chose Mix 100% for send effects. EP2Maschine (0.1.3, PR 64) and Move2Maschine
  (0.1.3) set both Mix floats to 1.0 in their own copy (template offsets 497027 and 502663, each float written
  twice). The shared template and Circuit2Maschine are still at 50%.
- **Aux levels**: 0.75 = 0 dB, level = 0.75 × amplitude^(1/3.5).
  - Move2Maschine: the Move's wet amount 12 dB down (`SEND_TRIM_DB`).
  - EP2Maschine 0.1.3: 0.75 × (2 × EP FX amount)^(1/3.5).
  - Circuit2Maschine: the Circuit send (0.75 = 0 dB, 0.615 about -6 dB), unchanged.
- **Group (sound) volume**: the `volume` row in `c2m-plan.json` (zone0 - 725; confirmed on the hardware).
  - Move2Maschine: Move track volume capped at 0 dB, then -13 dB (`HEADROOM_DB`, 0.1.4), and a further -6 dB for a
    Drift/Wavetable track played by MaschineGM (`SYNTH_GM_DB`). Pad levels are baked into the sample files
    (the zone + 52 row is not the zone gain).
  - EP2Maschine 0.1.3: every group at -7 dB.
  - Circuit2Maschine 0.5.1: rendered synth patches brought down by `RENDER_TRIM_DB` (-12 dB, capped by `RENDER_RMS`);
    group volume untouched.

## Next steps

1. Done 7 Dec: Ian's Maschine+ (Maschine 3.7.1) projects read; changes in `maschine-file-format.md`. A 16-zone Sampler sound (Fatpack Bass, `ugly.mxprj`, 7 Dec) decoded: root, key range, velocity and sample per zone; see the format notes. Loop on/start/end, Sampler TYPE and a user WAV's path decoded from Ian's `LOOP.mxprj` (7 Dec). Test 1 (7 Dec): `tools/make_zone_test.py` turns the 16-zone Fatpack Bass in `ugly.mxprj` into "RGM Zones": every zone a looped test tone in the user folder (`Projects/RGM Zones Samples/`), loop on, Sampler ADSR. Ian (7 Dec): it loads, plays, loops hold (loop 44100-57330 shown, ADSR), but monophonic (the template's legato setting). Test 2: polyphony set to 8 voices, and `--gm` zones rendered from GeneralUser GS in stereo by `tools/mgm_render.py` (049 Strings looped, 001 Piano unlooped). Test 2 passed on the Maschine+ (7 Dec). Ian then saved the sound as a preset, "RGM Clean.mxsnd" (no effects; same zone layout, sample paths `Sounds/<name> Samples/…`). `tools/make_mgm_sound.py` turns that template into one .mxsnd per GM program (16 zones over keys 21-108, browser metadata: author RosettaGM, bank MaschineGM). Batch 1 (12 programs) sent to Ian for testing. Test 3 (7 Dec, overnight): `tools/make_note_test.py` rewrites a pattern's notes in place (RGM Scale), and `make_mgm_sound.py 0` writes a GM Drum Kit (notes 36-51, one-shot zones). MIDI2Maschine plan: `midi2maschine-design.md`. 8 Dec: Ian's template arrived (8 groups x 999 notes in a 32-bar clip); `tools/midi2maschine.py` 0.1 fills it; test 4 sent. GM Kit (test 5): `tools/make_mgm_kit.py` swaps GeneralUser GS drums into Ian's clean 909 kit (group A, one zone per pad, Maschine kit order) and converts library sample rows to user-folder rows; Ian saves it as a Group on the Maschine+.
2. Ian to try Maschine2MIDI output in a DAW and in MIDI2Circuit / MIDI2Move / MIDI2EP; tune the drum and program guesses from what he hears.
3. Decode the Arranger so the song follows Maschine's section order and repeats.
4. Then option 2 below (MaschineGM kit), starting from his `.mxgrp` and `.mxsnd`.

## Plan (option 1 chosen 6 Dec 2026)

1. **Maschine2MIDI** (first converter, read only). A browser page in the house style: drop a `.mxprj`, get one MIDI file per pattern (and later per scene or the whole arrangement), with drum sounds mapped to General MIDI drum notes from their names (Kick 36, Snare 38, Clap 39, closed hi-hat 42, open hi-hat 46, crash 49, ride 51, toms, congas, shaker, cowbell …) and keyboard-mode sounds kept on their own channel with their real notes. It also lists each pad's sample. The MIDI then feeds the converters we already have (MIDI2Circuit, MIDI2Move, MIDI2EP). Needs: a JavaScript port of the reader, the pattern slot tables, and a check in Maschine of the tick rate.
2. **MaschineGM kit**. A General MIDI drum kit for Maschine built from GeneralUser GS samples, so MIDI from any RosettaGM tool plays correctly when imported into a Maschine pattern (Maschine imports MIDI files natively). First step: get one `.mxgrp` group file saved by Maschine to see whether it uses the same container, then decide between writing `.mxgrp` files and shipping a template project.
3. **MIDI2Maschine** (writing projects). Writing a whole `.mxprj` means rebuilding the Boost object graph, so the realistic route is patching a template project saved by Maschine: replace sample paths, note lists, pattern lengths and the tempo. Only after 1 and 2, and only with Maschine+ test loads.

The family would live in `native-instruments/maschine/` ("MaschineGM" in text), with menu entries added on every page when the first tool page exists.

## What would help from Ian

- Done: Maschine+ saves on 3.7.1 (7 Dec). Loop and user-sample fields decoded from `LOOP.mxprj` (7 Dec).
- One Maschine group file (`.mxgrp`) and one sound file (`.mxsnd`) saved from a project.
- For the tick-rate check: in any project, a one-bar pattern with a kick on beats 1 and 3, saved, with the bar length noted.
