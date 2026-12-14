# SH4dGM user tones: handoff (14 Dec 2026)

Goal: 128 General MIDI user tones (MSB 87, user tones 001-128) written into an SH-4d backup, built by
synthesis from INIT like TracksGM (Ian's model), with the preset map (`data/sh4d-gm.json`) as fallback.

## State

- **Format**: user tones (PATc) decoded in `sh4d-file-format.md` "User tones". Each setting is stored in
  a panel layer and per oscillator in the engine layer; **the unit plays the engine layer** (tone-test-1).
  Writing tones by restore works. `sh4d-core.js`: `readTone`, `setTone` (both layers), `copyTone`,
  `setToneName`, `setOscWave`, `setPcmWave`. Tests: `tests/tone_check.mjs <backup-6>`,
  `tests/tone7_check.mjs <backup-7> [backup-8]` (rebuild Ian's one-change slots byte for byte).
- **Translator**: `js/sh4dgm-synth.js` turns a TracksGM patch (`novation/circuit/tracksgm/tracksgm_patches.json`)
  into SH-4d settings; pianos/EPs use the PCM model (waves, manual p.177: 44 JD Piano A, 45 JD Piano C,
  46-48 Wurly, 28-32 organs, 49-53 mallets). Test file builder `tests/sh4dgm_synth_test.mjs <backup> <out>`.
- **Calibration** (no published units; by ear):
  - Test 1 (`sh4d/synth-test-1`): all too dark and short. Piano a dull thud, bass filtered to near sine,
    flute breath noise inaudible, strings detuned too wide and want chorus.
  - Test 2 (`sh4d/synth-test-2`, user tones 058-063): cutoff 20 Hz-5 kHz log over 0-1023, times 2 ms-4 s
    log, res x4, filter env x0.6, noise x3, osc 2 detune halved, PCM tones filter open. **Awaiting Ian.**
- Audio-matched preset suggestions were tried and dropped (PR 103 added, PR 104 removed; worse than the
  name picks). The SH4dGM page keeps Try… / swap list and the Save session panel (preset bases, now
  probably unneeded).

- **Calibration recordings** (14 Dec, `tools/calibrate_sh4d.py`, Ian's Mac `SH-4D/calibration/`): cutoff
  CC 64 ~ 260 Hz, 80 ~ 650 Hz, 96 ~ 2 kHz, 112 ~ 6 kHz; amp attack/decay/release CC -> seconds tables in
  `sh4dgm-synth.js`. Stored = CC x 1023/127 is assumed (Ian saved tone 001 with cutoff CC 64 and release
  CC 32 to check). Filter-envelope sweep takes were inconclusive (the envelope rose instead of decaying).
  Tests 4-7: OSC 2-4 were silent until the partial switches (+0xA8 + k*0x0C) were set; PCM waves need
  the internal index (44-53 -> 483-492). Test 7 (`sh4d/synth-test-7`) uses the calibrated scales.
  Ian (test 7): "much better, a better starting point"; louder with the OSC sliders up. OSC 1 slider
  sweep: squared law, about -12 dB per halving (CC 127 -15.5 dBFS RMS, 64 -27.5, 32 -39.5), so
  `shLevel` writes 127 x sqrt(Circuit level / 127). Test 8 (`sh4d/synth-test-8`) has it; Ian: better.
  Second sweep run (14 Dec): amp sustain linear in amplitude (6 dB per halving, copied as is); part level
  CC 7 squared law like GM CC 7 (127 -9.9 dBFS, 64 -21.8; map MIDI CC 7 1:1); filter env depth centred on
  64, cutoff shift ~ d^2/32 cutoff steps (`shEnv` = 8 sqrt(|d|)); KYBD CC 0 ~ no tracking, 127 ~ full,
  pivot near C3/C4 (kept at 30/200 stored, Ian's bass fix); resonance only +2 dB at max (no
  self-oscillation at cutoff 64). Test 9 (`sh4d/synth-test-9`) adds `shEnv`.

- **Tone bank 0.1** (14 Dec): `node roland/sh-4d/tools/build_sh4dgm_tones.mjs <backup> <out/SH4d.svd>`
  writes GM 1-128 into user tones 001-128 on the INIT records in `data/sh4d-init-tones.json` (no INIT
  slot needed). PCM waves: pianos 44/45, EPs 46/47, mallets 50-53 and Kalimba 49 (mallets keep the patch
  envelope); organs stay synth (waves 11-43 unmapped). Strings 49-52 use the test-9 SSaw/PWM variants.
  Hardware file `sh4d/sh4dgm-tones-0.1/SH4d.svd` (built on synth-test-9); Ian reporting hits/misses.

## Open

1. Ian's verdict on test 2, then build all 128 (needs INIT SH-4d and PCM records stored in the repo so
   users don't need INIT in a slot) and a writer into user tones 001-128.
2. Chorus: a pattern part send (tone block +0x1A), not in the tone: have MIDI2SH4d etc. raise it for
   string/pad programs. Tone MFX undecoded.
3. LFO rate is tempo-synced in INIT (engine byte not a copy of the panel): find the Rate Sync switch for
   free-running vibrato.
4. Wavetable / Drawing models lay out the panel layer differently (setTone refuses them).
5. Map check (Ian): play each synth tone next to its preset pick on the SH4dGM page; keep the closer one.

## Test files (project files `sh4d/`)

`backup-6-tones.SVD` (one-change header/filter/amp/LFO + 11 models), `backup-7-osc.SVD` (osc, filter
env, HPF, drive, LFO, PCM wave), `backup-8-waves.SVD` (osc waves 3-10, LFO rate points),
`tone-test-1/` (layer test), `synth-test-1/` .. `synth-test-9/`. Ian's unit: user tones 001-057 now hold
these tests (his old tones 001-006 are in backup-1..5).
