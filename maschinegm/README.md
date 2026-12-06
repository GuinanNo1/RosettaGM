# MaschineGM

RosettaGM's Native Instruments Maschine family (Maschine Mk3, Maschine+, Maschine 2 software). First tool: Maschine2MIDI (experimental).

- `maschine2midi/`: Maschine2MIDI page (`js/m2mid/app.js`); `index.html`: the family overview.
- `js/mxprj.js`: `.mxprj` reader; `js/maschine2midi.js`: GM mapping and MIDI writer.
- `tests/read_mxprj.mjs`, `tests/maschine2midi.mjs`: Node checks against local projects (none are in the repo).
- `docs/versions.md`: tool versions.
- `docs/maschine-file-format.md`: what we know about `.mxprj` project files.
- `docs/maschine-status.md`: handoff, what works, and the proposed converter plan.
- `tools/mxprj_dump.py`: the first read-only dumper (superseded by `js/mxprj.js`) (`python3 tools/mxprj_dump.py project.mxprj`).

Not affiliated with Native Instruments.
