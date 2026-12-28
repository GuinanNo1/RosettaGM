# m8_GM: Dirtywave M8

General MIDI sounds and converters for the Dirtywave M8 tracker (firmware 6.2 or later) and the M8 Music Tracker app for iPhone and iPad. Experimental: nothing has been loaded on an M8 yet.

| Tool | Page | Core |
|---|---|---|
| m8_GM: 128 instruments, 8 drum kits (`.m8i`) | `pack/` | `js/m8gm.js` |
| MIDI2m8 | `midi2m8/` | `js/m2m8-core.js` |
| Circuit2m8 (Tracks and Rhythm) | `circuit2m8/` | `js/c2m8-core.js` |
| Move2m8 | `move2m8/` | `js/mv2m8-core.js` |

All converters share `js/m8-song.js` (notes to phrases, chains, instruments and samples) and `js/m8-format.js` (the files). Handoff: `docs/m8-status.md`. Format: `docs/m8-file-format.md`.

Tests, from the repo root:

```
node dirtywave/m8/tests/m8_check.mjs [song.mid | pack@n | set.ablbundle ...] [--out FOLDER]
node dirtywave/m8/tests/m8_page_check.cjs <song.mid> <Circuit pack> <Move Set> [screenshot folder] [light | dark | phone]   # repo root on port 8765
node dirtywave/m8/tests/make_test_song.mjs <folder>     # RGM TEST 1 and (make_test_song2.mjs) 2, the measuring songs
```

The empty song in `data/m8-template.json` and the byte layout come from [m8-file-parser](https://github.com/Twinside/m8-file-parser) (MIT, © 2023 Alex Charlton). The sounds are from GeneralUser GS by S. Christian Collins.
