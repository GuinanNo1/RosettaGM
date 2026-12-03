# CircuitGM Circuit2Circuit, for testing v0.3

**Try it:** https://guinanno1.github.io/RosettaGM/circuitgm/circuit2circuit/

**Help:** [User guide](https://guinanno1.github.io/RosettaGM/circuitgm/circuit2circuit/help.html)

Converts a project from one Circuit pack into the other device's pack. Version 1 does **Circuit Tracks → Circuit Rhythm**; Rhythm → Tracks is planned (the page and `js/c2c/plan.js` are shaped for both directions).

1. Load a `.circuittrackspack` and pick a project; it becomes one Circuit Rhythm project with the same scenes, chains, patterns and mix (MIDI2Rhythm's "keep the project's layout" route, `js/m2r/layout.js`).
2. Drum 1–4 go to tracks 5–8 with the pack's own samples (One Shot). Synth 1 and 2 take tracks from track 1, one per voice. MIDI 1 and 2 are left out.
3. Each synth patch (the project's own copy) is rendered in the browser with TracksDECK's engine (`js/pw/engine.js`) and an OfflineAudioContext, held as long as the longest gate it plays plus its release, mixed to mono (chorused patches as L + R − dry, keeping both chorus voices at full strength), trimmed at −66 dB and normalised per patch. Render coverage: one per octave (default), one per patch, or one per pitch. Synth tracks play Gated.
4. Mono line (Advanced): a mainly one-note part on one track, with Tune automation per micro-step for steps whose micro-steps play different notes.
5. The pack holds only the renders and the pack's own samples (no GM samples), within the Rhythm's 228.1 s; if over, coverage widens (pitch → octave → patch).

Code: `js/c2c/` (`plan.js`, `coverage.js`, `render.js`, `mono.js`, `app.js`). Tests: `tests/c2c_build.mjs` (node, stand-in renders) and `tests/ui_c2c.cjs` (browser, real renders). Design and test history: the claude.ai Project docs `claude/plan-circuit2circuit.md` and `claude/idea-circuit2circuit-patch-render.md`.
