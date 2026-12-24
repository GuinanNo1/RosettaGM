# T8GM (Roland T-8)

- `midi2t8/`: redirect to MIDI2Aira (`roland/aira/midi2aira/`, page script `roland/aira/js/m2a-app.js`), which still uses this folder's core `js/m2t8-core.js`.
- `t8deck/`: t8DECK, the pattern editor (`js/t8deck-app.js`). `t82midi/`: t82MIDI, a backup to a MIDI file (`js/t2m-core.js`).
- `docs/`: file format, status/handoff, versions.
- Test (repo root): `node roland/t-8/tests/m2t8_check.mjs [backup dir] [song.mid out dir [slot 1-64]]`.
