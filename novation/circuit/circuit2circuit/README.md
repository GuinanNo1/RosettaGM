# CircuitGM Circuit2Circuit, for testing v0.9.2

**Try it:** https://guinanno1.github.io/RosettaGM/novation/circuit/circuit2circuit/

**Help:** [User guide](https://guinanno1.github.io/RosettaGM/novation/circuit/circuit2circuit/help.html)

Converts a project from one Circuit pack into the other device's pack: **Circuit Tracks → Circuit Rhythm** (below) and, since v0.4, **Circuit Rhythm → Circuit Tracks** (further down). The pack you load picks the direction.

1. Load a `.circuittrackspack` and pick a project; it becomes one Circuit Rhythm project with the same scenes, chains, patterns and mix (MIDI2Rhythm's "keep the project's layout" route, `js/m2r/layout.js`).
2. Drum 1–4 go to tracks 5–8 with the pack's own samples (One Shot). Synth 1 and 2 take tracks from track 1, one per voice. MIDI 1 and 2 are left out.
3. Each synth patch (the project's own copy) is rendered in the browser with TracksDECK's engine (`js/pw/engine.js`) and an OfflineAudioContext, held as long as the longest gate it plays plus its release, mixed to mono (chorused patches as L + R − dry, keeping both chorus voices at full strength), trimmed at −66 dB and normalised per patch. Render coverage: one per octave (default), one per patch, one per pitch, or one per pitch, velocity and note length. Synth tracks play Gated (One Shot with the last).
4. Mono line (Advanced): a mainly one-note part on one track, with Tune automation per micro-step for steps whose micro-steps play different notes.
5. The pack holds only the renders and the pack's own samples (no GM samples), within the Rhythm's 228.1 s; if over, coverage widens (pitch, velocity and length → pitch → octave → patch).

**Rhythm → Tracks** (`js/c2c/r2t.js`, page `js/c2c/r2tapp.js`):

1. Load a `.circuitrhythmpack` and pick a project; it becomes one Circuit Tracks project with the same scenes, chains, patterns, scene mutes and mix (`js/c2c/tracks.js`, written through `js/vendor/ncs.js`).
2. Each Rhythm track goes to Synth 1/2, MIDI 1/2, Drum 1–4 or is left out (the user's choice; defaults: melodic tracks by note count to S1, S2, M1, M2, voice tracks of one part together; drum-like and sliced tracks to Drum 1–4). Tracks share when their chains and pattern settings match.
3. Notes play at the sample's root (from its name) plus Tune and per-micro-step Tune locks. Drum tracks keep their samples; Rhythm macros and their automation become the Tracks drum knobs (`js/c2c/macros.js`, from calibration set 9); level, pan and send automation is carried.
4. Synth patches from TracksGM_v2 (guessed from the sample name) or a loaded Tracks pack; the pack holds the base pack's patches and the drum samples (`js/build.js composePack`, 196.6 s).

Code: `js/c2c/` (`plan.js`, `coverage.js`, `render.js`, `mono.js`, `app.js`; Rhythm → Tracks: `r2t.js`, `tracks.js`, `macros.js`, `r2tapp.js`). Tests: `tests/c2c_build.mjs` (node, stand-in renders) and `tests/ui_c2c.cjs` (browser, real renders); Rhythm → Tracks: `tests/c2c_tracks_layout.mjs`, `tests/c2c_macros.mjs`, `tests/c2c_r2t.mjs`, `tests/c2c_roundtrip.mjs`, `tests/ui_r2t.cjs`. Design and test history: the claude.ai Project docs `claude/plan-circuit2circuit.md` and `claude/idea-circuit2circuit-patch-render.md`.
