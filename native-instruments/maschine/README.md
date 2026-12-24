# MaschineGM

RosettaGM's Native Instruments Maschine family (Maschine Mk3, Maschine+, Maschine 2 software). A sound pack, and converters to and from Maschine projects (all for testing). Current state and next steps: `docs/maschine-plus-lab.md` ("Next stage"); history: `docs/maschine-status.md`.

| Tool | What it does | Core |
|---|---|---|
| MaschineGM pack (`pack/`) | 128 GM instruments and 8 drum kits as `.mxsnd` | `tools/make_mgm_sound.py`, `make_mgm_kit.py` |
| Maschine2MIDI | `.mxprj` to MIDI | `js/maschine2midi.js` |
| MIDI2Maschine | MIDI to `.mxprj` | `js/m2ms-core.js` (the shared writer) |
| Circuit2Maschine | Circuit Tracks or Rhythm pack | `js/c2ms-core.js` |
| EP2Maschine | EP `.ppak` | `js/ep2ms-core.js` |
| Move2Maschine | Move Set | `js/mv2ms-core.js` |

- `maschine2midi/`: Maschine2MIDI page (`js/m2mid/app.js`); `index.html`: the family overview.
- `js/mxprj.js`: `.mxprj` reader; `js/maschine2midi.js`: GM mapping and MIDI writer.
- `tests/read_mxprj.mjs`, `tests/maschine2midi.mjs`: Node checks against local projects (none are in the repo).
- `docs/versions.md`: tool versions.
- `docs/maschine-file-format.md`: what we know about `.mxprj` project files.
- `docs/maschine-status.md`: handoff, what works, and the proposed converter plan.
- `tools/mxprj_dump.py`: the first read-only dumper (superseded by `js/mxprj.js`) (`python3 tools/mxprj_dump.py project.mxprj`).

Not affiliated with Native Instruments.
