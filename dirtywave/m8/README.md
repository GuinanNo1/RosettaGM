# m8_GM: Dirtywave M8

General MIDI sounds and converters for the Dirtywave M8 tracker (firmware 6.2 or later) and the M8 Music Tracker app for iPhone and iPad. Experimental: tried in the M8 Music Tracker app, not yet on an M8.

| Tool | Page | Core |
|---|---|---|
| m8_GM: 128 instruments, 8 drum kits (`.m8i`) | `pack/` | `js/m8gm.js` |
| MIDI2m8 | `midi2m8/` | `js/m2m8-core.js` |
| Circuit2m8 (Tracks and Rhythm) | `circuit2m8/` | `js/c2m8-core.js` |
| Move2m8 | `move2m8/` | `js/mv2m8-core.js` |
| Tracker2m8, both ways (Polyend Tracker) | `tracker2m8/` | `js/t2m8-core.js` (to the M8), `js/m82t-core.js` (to the Tracker) |
| EP2m8, both ways (EP-40, EP-133, EP-1320) | `ep2m8/` | `js/e2m8-core.js` (to the M8), `js/m82e-core.js` (to the EP) |

All converters share `js/m8-song.js` (notes to phrases, chains, instruments and samples) and `js/m8-format.js` (the files). Handoff: `docs/m8-status.md`; Tracker2m8: `docs/tracker2m8-handoff.md`; EP2m8: `docs/ep2m8-handoff.md`. Format: `docs/m8-file-format.md`.

Tests, from the repo root:

```
node dirtywave/m8/tests/m8_check.mjs [song.mid | pack@n | set.ablbundle ...] [--out FOLDER]
node dirtywave/m8/tests/m8_page_check.cjs <song.mid> <Circuit pack> <Move Set> [screenshot folder] [light | dark | phone]   # repo root on port 8765
node dirtywave/m8/tests/t2m8_check.mjs [Tracker project.zip | M8 bundle.zip | song.m8s ...] [--out FOLDER]
node dirtywave/m8/tests/t2m8_page_check.cjs <Tracker project.zip> <M8 bundle.zip> [screenshot folder] [light | dark | phone]   # port 8765
node dirtywave/m8/tests/e2m8_check.mjs [project.ppak | M8 bundle.zip | song.m8s ...] [--out FOLDER]
node dirtywave/m8/tests/e2m8_page_check.cjs <project.ppak> <M8 bundle.zip> [screenshot folder] [light | dark | phone]   # port 8765
node dirtywave/m8/tests/make_test_song.mjs <folder>     # RGM TEST 1 and (make_test_song2.mjs) 2, the measuring songs
```

The empty song in `data/m8-template.json` and the byte layout come from [m8-file-parser](https://github.com/Twinside/m8-file-parser) (MIT, © 2023 Alex Charlton). The sounds are from GeneralUser GS by S. Christian Collins.
