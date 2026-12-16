# TracksGM v2 handoff (16 Dec 2026)

**State.** TracksGM v2 = v1 with all 40 mono patches set to poly (Ian asked, 16 Dec). Nothing else changed. Details in `tracksgm/PACK.md` ("v2").

- Files: `tracksgm/TracksGM_v2.circuittrackspack` (default), `tracksgm/TracksGM_v1.circuittrackspack` (kept, linked on the TracksGM page), `tracksgm/tracksgm_v2_patches.json`, `tracksgm/tools/make_v2.py`.
- Defaults switched: MIDI2Circuit 0.21 (`js/app.js`, `js/build.js`), Circuit2Circuit 0.7 (`js/c2c/r2tapp.js`), TracksDECK 0.33 (`js/tracksdeck.js`; stored edits named TracksGMv1 carry over), Circuit overview and TracksGM page downloads, tests in `tests/`.
- Not changed: `tracksgm_patches.json` (v1; `build_from_source.py` and the SH4dGM builder read it). Circuit2Move, Circuit2Maschine, Tracks2EP, Circuit2SH4d and Tracks2Seqtrak read the pack the user loads and only test the name with `/tracksgm/i`, which matches v2.

**Open.**
- Not heard on hardware: poly basses/leads may now overlap where a MIDI part has legato or overlapping notes (mono cut them off). Ian to try a converted song on the Tracks.
- Mono patches with portamento now glide per voice; check Fretless Bass (36) and the leads.

**Next.** If any patch should stay mono, edit it in TracksDECK or flip byte 32 back in `make_v2.py` and re-run it from `tracksgm/`.
