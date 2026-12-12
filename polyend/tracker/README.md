# TrackerGM

RosettaGM's Polyend Tracker family: the original Tracker, Tracker+ and Tracker Mini, running the
Community Edition (CE) firmware (<https://github.com/polyend/tracker-ce>). Started 8 Dec 2026.
The site has an overview page (`index.html`, "Coming soon") and no tools yet. This folder holds the file-format work the GM pack and converters will use.

- `js/ptfile.js`: reader and writer for `project.mt`, `pattern_NN.mtp` and `.pti` instruments, plus
  `projectFolder()` to lay out a whole `Projects/<name>/` folder.
- `docs/tracker-file-format.md`: the formats, with every offset taken from the CE source.
- `docs/trackergm-status.md`: handoff: what's done, what's untested, the plan and the hardware tests.
- `tools/dump_layout.py`: compiles the CE structs for ARM and writes `data/tracker-layout.json`.
- `tests/tracker_format.mjs`: checks `ptfile.js` against that JSON (offsets and the firmware's own
  default instrument and project bytes) and round-trips every file type.
- `tests/read_tracker.mjs`: prints a project folder or single files (`-v` lists the notes).
- Hardware test 1 (`docs/tracker-hw-test-1.md`): `tools/make_test_audio.py <GeneralUser-GS.sf2> <dir>`
  renders the sounds, `tests/make_hw_test.mjs <dir> <out>` builds `Projects/RGM Test 1/`.

Run from the repo root: `node polyend/tracker/tests/tracker_format.mjs`. To refresh the layout after a CE
update: `python3 polyend/tracker/tools/dump_layout.py /path/to/tracker-ce` (needs `arm-none-eabi-g++`
with newlib's libstdc++, and `g++`).

Not affiliated with Polyend.
