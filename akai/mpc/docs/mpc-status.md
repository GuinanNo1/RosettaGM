# MPC_GM, MIDI2MPC and Circuit2MPC: handoff (26 Dec 2026)

## State
MPC_GM 0.1, MIDI2MPC 0.1.1 and Circuit2MPC 0.1.1, with pages (0.1.1 changes wording only).

| | MPC 3 Beats (Mac) | MPC hardware |
|---|---|---|
| MIDI2MPC, MPC 3 project | **Works** (Ian, 26 Dec 2026, version 0.1, the test song below) | Untested |
| MIDI2MPC, MPC Sample project | Doesn't apply | Untested |
| Circuit2MPC, either target | Untested | Untested |
| MPC_GM `.xpm` programs loaded on their own | Untested | Untested |

Ian's result: the project loads and sounds good, all 3 sequences are there, and Song mode plays the whole song in order. It opens on the first
sequence, which loops, so the pages now say to open Song mode. Not covered: repeated sequences, tempo changes, other meters, a full 16 tracks.

What else was checked:
our own reader reads every file back with the right notes and samples; field by field, the projects have the same shape as four Live III projects and one
MPC Sample project, apart from the song list (those projects had no song; ours follows inMusic's SDK, and the test above confirmed it).

- `js/mpc-format.js` writes the files ([format](mpc-file-format.md)); `js/mpc-sounds.js` makes the MPC_GM programs from the EP_GM recordings and TrackerGM's kits.
- `js/mpc-song.js` fits a song to a target: **MPC 3** (a track per part, keygroups) or **MPC Sample** (a pad for each drum and pitch, 128 at most).
- `js/m2mpc-core.js` and `js/c2mpc-core.js` are the converters; `js/mpc-page.js` is the player, map and download the pages share.
- Circuit2MPC uses Circuit2Maschine's reader and TracksDECK's engine. It doesn't carry effects, filters or knob movements.

Tests, from the repo root: `node akai/mpc/tests/mpc_check.mjs [song.mid | pack@n ...] [--out FOLDER]`; with the root on port 8765,
`node akai/mpc/tests/mpc_page_check.cjs <song.mid> <pack> [screenshots] [light | dark | phone]`. `tests/make_test_song.mjs` writes the test song.

## How to test without an MPC
The song is "MPC test song" from `tests/make_test_song.mjs`.
1. **MPC 3 Beats** (free, Mac and Windows, needs an inMusic account): <https://www.akaipro.com/mpc-beats/>. 16 tracks. Opens our MPC 3 projects.
   Next here: a Circuit2MPC project with a scene chain. Load it, open Song mode, play, and listen for: every part present, right pitch, loops without clicks, releases that aren't too long
   or cut off, hi-hats that choke, no overload. Then load an MPC_GM `.xpm` on a track.
2. **MPC Sample**: a friend's unit, or [virtual-mpc-sample](https://github.com/orrpunk-art/virtual-mpc-sample) (MIT), which runs Akai's own 1.3 firmware on an Apple Silicon Mac.
   It needs Akai's firmware file. Melodee (below) says it opens `.xpj` files too.

If a project is refused, save a small one from that software (one drum track, one keygroup track, two sequences, a song) and compare it with ours.

## The scene, 24 Dec 2026
- **inMusic opened up:** the [mpc-sdk](https://github.com/inmusic-software/mpc-sdk) documents the file formats, and the
  [plugin builder SDK](https://github.com/inmusic-software/mpc-plugin-builder-sdk) makes VST2 plugins for MPC OS 3.10.1+ (effects only on MPC Sample 1.4+).
- **MPC Sample:** [Melodee](https://github.com/keremimo/melodee-sample) is a free replacement system that boots from the SD card and loads SF2, SFZ, .xpm, .xpj and MIDI files
  (AGPL: never copy code). Others: SampQOL OS, MPC-600-S, am-mod, SampleBoot.
- **FM-1 firmware on the MPC Sample:** sunskiefer/FM1EXXLSAMPLE, juanjiant-bit/JIANT, yarikfansen/MPC-FM-1. An idea for later: MiniTraxFM or GIO there.

## Next
1. Circuit2MPC and an MPC_GM `.xpm` in MPC 3 Beats; then a real MPC and an MPC Sample when someone has one.
2. MPC2MIDI (the reader is there: `readContainer`).
3. Send effects and filters for Circuit2MPC; velocity layers; EP2MPC and Move2MPC on the same writer.
