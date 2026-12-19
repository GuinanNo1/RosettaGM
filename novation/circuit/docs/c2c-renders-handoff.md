# Circuit2Circuit renders (Tracks → Rhythm): handoff, 19 Dec 2026

## State (0.9, PR 128)
- Renders use TracksDECK's current engine (`js/pw/engine.js`, measured curves, chorus, limiter): no older copy.
  What differs from TracksDECK comes from Rhythm playback of the renders: repitching (one render per
  octave = up to ±6 semitones), Gated playback cutting a short note's release, one velocity per render,
  no recorded macro movements, mono.
- 0.9 changes:
  - Step velocities follow the Tracks' amp velocity law (`coverage.js` ampVel = engine.js envVel:
    velocity squared through Env 1 Velocity, 64 = flat); the Rhythm's is linear. `plan.js` stepVel/scale,
    `render.js` applies `scale` before the per-patch gain.
  - Each render is made at the velocity most of its steps play (was the average).
  - Advanced coverage `pitchvel` "One render per pitch, velocity and note length": render per pitch,
    velocity band (16) and gate (ms), held for exactly the gate with its release; synth tracks One Shot
    (`prep.gatedTracks`). Widens (pitch → octave → patch) when over the sample limit or out of slots.
    Ian: extreme, for pros; default stays per octave.
- Found with Ian's Red Hot Car (CircuitGM-testdata/tracks/Red Hot CarFINAL): Square Organ, 522 notes at
  velocity 80 and 104 at 127, gates 30-300 ms, release 0.31 s; renders at velocity 92-101 sounded harsher.

## Test
- `node tests/c2c_velocity.mjs <tracks pack>`; `c2c_build.mjs`; `ui_c2c.cjs` (real renders).
- A/B packs for the Rhythm: project files `circuit/c2c-0.9/` (untested on hardware).

## Next
- Ian's Rhythm A/B of Red Hot Car (per octave vs the new coverage).
- Not done: recorded macro movements in renders; One Shot per gate in the default coverages.
