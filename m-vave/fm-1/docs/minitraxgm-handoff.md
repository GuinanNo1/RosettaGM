# MiniTraxGM and the MiniTraxFM converters: handoff (24 Dec 2026)

Ian's order: A) GM sound set, B) MIDI2MiniTrax, C) Circuit Tracks packs on a web page. **A is built as 0.1, for testing.**
Target: [MiniTraxFM](https://github.com/GuinanNo1/fm1-minitrax), Ian's Circuit Tracks-like firmware for the M-Vave FM-1. Firmware changes
belong in his separate firmware project, not here.

## What's here

| File | What it is |
|---|---|
| `data/minitraxgm.json` | The 128 sounds. `order` = the 39 sound parameters in the firmware's order (TP 0 to 38); `par` = values by name |
| `data/minitraxgm-kit.json` | 24 samples with level (`gain`, dB); GM drums 35 to 81 with sample, pitch, drum track (1 to 3) and choke group (0 = rings on) |
| `pack/` | The page, the samples (`drums/`) and the demo `.mtx` |
| `audio/` | Previews 001 to 128 and the three demo songs |
| `tools/gm_recipes.py` | Each sound as a recipe in real units: edit a sound here |
| `tests/mtx_restore_check.py` | Reads an `.mtx` with fm1-base's restore tool, loads it in a fresh simulator, compares levels |

## Rebuild

Needs a `fm1-minitrax` checkout with submodules, built with `./build.sh --host`; `MINITRAX` = its path (default: beside this repo).

    cd m-vave/fm-1/tools
    python3 make_minitraxgm.py [--only 1,5]        # recipes, tuned towards EP_GM's samples, levelled (about 70 s)
    python3 make_minitraxgm_kit.py
    python3 make_minitraxgm_test.py OUT            # demo .mtx and songs; copy the .mtx to pack/
    python3 make_minitraxgm_previews.py --demos OUT
    python3 ../tests/mtx_restore_check.py "OUT/MiniTraxGM test.mtx" OUT

Bump the version in the data, the page and `js/minitraxgm-pack.js` (`V` is the cache tag of clips and data).

**0.2 (30 Dec 2026):** 57 sounds were on engines MiniTraxFM left out and are remade on knit: `make_minitraxgm_knit.py`, then
`refresh_minitrax_base.mjs` (the user presets), `make_minitraxgm_previews.py --only ...` and the demo. Don't run `make_minitraxgm.py`
for those again: its recipes still name the old engines. A sound can have `more`: [parameter number, value] pairs past `order`.

**0.2.1 (2 Jan 2027):** the demo file and its three clips had every drum one sample off (`FIRST_USER_SAMPLE` in `mtx_host.py` is 17,
not 16). Mended by setting those parameters in the old demo with the WebAssembly firmware, and its songs recorded again. The sampled set is in MIDI2MiniTrax
0.3: see `midi2minitrax-handoff.md`.

**0.3 (2 Jan 2027):** the page shows both sets, switched at the top. The sampled set's clips, demo songs, sizes
(`data/minitraxgm-sampled.json`) and `pack/MiniTraxGM-sampled-demo.mtxpack` come from `tools/make_sampled_previews.mjs` (needs a fm1-minitrax
checkout only for the Python tools' phrases; nothing to build). Run it again when `js/m2mt-sampled.js` changes the sound. Page test: `tests/mtg_page_check.cjs` (port 8765).

## Found out

- **Only three drum tracks sound at once.** `NDL` is 3 in `app/engine.c`: a fourth kit track is silent, with no message. A ct2mtx
  conversion of a pack that uses Drum 4 loses it. So the GM kit uses three tracks; track 8 stays empty.
- A drum step holds several of its 11 keys at one velocity, and a track rings 8 voices. ct2mtx's one hit at a time is a choice
  (one choke group), not a limit.
- Limits: 16 voices in all, Cane 4, 4 notes a step, 64 steps, 8 patterns a track, 32 scenes, 64 song parts, 3 projects,
  214 KB and 32 samples, 16 user presets.
- The simulator's screen check fails when an octave label touches the track name in the piano roll: harmless, `mtx_host.py` ignores it.
- Levels: each sound's loudest 200 ms is matched (K-weighted). At full volume and still quiet: 054 (3.9 dB), 039 (2.7), 025 (2.3), 047 (1.1).

## Not done

- Nothing has been tried on an FM-1, or judged by ear by Ian. The restore was checked in the simulator only.
- Whistles, guiros, cuicas and vibraslap borrow other samples.

## MIDI2MiniTrax: built, see midi2minitrax-handoff.md

The plan it was built from:

- Write the `.mtx` in the browser: fm1-base backup (`MTXB`) + `LSMP` section (sample bank, CRC-32). Projects are LZ packed
  (`app/lz.c`, `app/project.c`). Keep the layout in one file: Ian's planned firmware strip will change it.
- Use the kit's three tracks; pick the 11 percussion keys a song plays. Main meter from `midifile.js`.
- The host's import commands (`app/host.c`, `mt…`) and `tools/mtx_host.py` are the reference to test the JS writer against.
- C was built as Circuit2MiniTrax 0.1 and retired on 27 Dec 2026: `circuit2minitrax-handoff.md`.
