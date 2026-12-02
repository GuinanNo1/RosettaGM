# Circuit2Circuit prototype (2 Dec 2026)

Session scripts that produced the Circuit2Circuit test packs and calibration set 8. **Not used by
any page.** They are the reference for building Circuit2Circuit properly in the browser (see the
project doc `claude/plan-circuit2circuit.md`). Paths are hard-coded to a clone at
`/home/claude/repo`; adjust before running.

| File | What it does |
|---|---|
| `c2c_mono.mjs` | The whole conversion, on MIDI2Rhythm's layout route: `node c2c_mono.mjs <pack> <pitch\|octave\|patch> <out.circuitrhythmpack> <title> [project]`, `MONO=1` for the mono-line test (Synth 1 on one track with Tune locks, Synth 2 on three). Picks render roots per patch, renders them, points each synth step at its render with the right note byte, sets Gated, builds the pack with the pack's own drum samples and no GM samples. |
| `render.cjs` | Renders patch notes in headless Chromium (Playwright) with TracksDECK's `PatchSynth` and an OfflineAudioContext; mono mixdown. Needs a local web server on port 8765 serving the repo root. Jobs: `{ id, patch (340 bytes) or slot, notes, vel, hold, tail, bpm }`. |
| `render_st.cjs` | Same, stereo, plus per-job byte overrides (`set`). Used for the chorus calibration comparisons. |
| `c2c_wav.py` | Trims each render at −66 dB, normalises per patch, writes 48 kHz 16-bit mono WAVs. |
| `make_cal8.mjs` | Builds calibration set 8 (chorus and oscillator test patches) for `ct_lab3.py` in Ian's lab. |
| `rec_rhythm_clock.py` | Lab script: records Flow 8 inputs 5/6 while playing the Rhythm's current project by MIDI (Start + clock at 120 BPM + Stop). Used for the Tune sweeps. |
