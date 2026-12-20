# SH4dGM user tones: handoff (updated 15 Dec 2026, evening)

Goal: 128 General MIDI user tones (MSB 87, user tones 001-128) written into an SH-4d backup, built by
synthesis from INIT like TracksGM (Ian's model), with the preset map (`data/sh4d-gm.json`) as fallback.

## Published on the site (15 Dec 2026, late)

- 20 Dec: SH4dGM page 0.6 = five steps (Backup, Upload, Choose, Build, Download), each greyed until reached.
  Fresh start (Simple default, Ian), Add to my sounds (`writeSh4dgm(svd, bank, start)`), Custom mix
  (`writeSh4dgm(svd, bank, 0, only)`; presets aren't in backups, so preset rows keep their user tone and step 5
  lists presets to save by hand). Converters still only find SH4dGM in user tones 001-128.
- 20 Dec: 0.6.1 Fresh start also empties all 128 patterns (`emptyPatterns`, `data/sh4d-init-pattern.json` = the unit's
  own empty pattern) and turns Pattern Chain off. Restore-tested OK on Ian's SH-4d (project files
  `sh4d/fresh-start-test/SH4d.svd`). Next for v0.2: SH4dGM tones have no category, so the SH-4d's category browser
  lists them under "No assign" (the model browser's User Tone entry lists 001-256 in order). Decode the tone
  category byte (one-change backup: give a few INIT tones known categories) and set it per GM family.

- Bank file: `roland/sh-4d/data/sh4dgm-v0.1.bin` = user tones 001-128 of backup-13 (128 x 0x800 bytes). Rebuild it
  from a new backup the same way (PATc +0x10, first 128 records) when v0.2 lands, and re-record `audio/sh4dgm/`.
- `sh4d-core.js`: `sh4dgmState` (bank / sh4dgm / empty / own / none), `writeSh4dgm`, `sh4dgmSourceTone` (chords on
  a MONO user tone fall back to the preset map's poly tone). `sh4d-ui.js`: `sh4dgmSetup` / `sh4dgmIndex` /
  `sh4dgmBase` / `sh4dgmNote`, `loadSh4dgmBank`; tone audio manifests now merge, MSB 87 previews only play
  when the user tones are SH4dGM v0.1.
- SH4dGM page 0.4: v0.1 section with ▶ and the add-to-backup tool; MIDI2SH4d 0.11, Circuit2SH4d 0.4, Move2SH4d
  0.4 default to the user tones. Test: `node roland/sh-4d/tests/sh4dgm_bank_check.mjs <SH4d.svd> [backup-13]`.
- PR 111 (15 Dec): SH4dGM page 0.5: header Download button to the tool (Ian's wording), Simple/Advanced switch
  (Try… for everyone; Advanced shows the swap list and an SH4dGM-only backup: 001-128 v0.1, 129-256 INIT TONE,
  patterns/kits kept, as Ian wanted, behind a warning). Tone ▶ player uses a fresh Audio element per press (Chrome
  noise burst when pressing the next ▶ early; the files themselves were clean).
- Untested on hardware: a restore of a file written by the page tool (same bytes as backup-13's tones, so it
  should load).

## Start here: SH4dGM v0.1 (15 Dec 2026, late)

- **SH4dGM tones v0.1 = Ian's backup-13** (project files `sh4d/backup-13-v0.1.SVD`, same bytes as
  `sh4d/sh4dgm-tones-v0.1/SH4d.svd`): bank 0.6 plus Ian's by-ear edits of 34 tones, all stored in
  `data/sh4dgm-tone-edits.json` (46 tones in all). A rebuild on backup-13 reproduces it byte for byte.
  Ian (15 Dec): "this should be v0.1"; the page must say the tones mix oscillator models and will need
  further editing. Old edits of 015/057 were dropped (replaced by Cross FM designs Ian accepted).
- **What Ian's edits teach the translator** (use next time): woodwinds/reeds 065-080 all got an amp attack
  (panel 80-500, about 20-120 ms); JUNO Chorus noise set to 0 everywhere; organ 090 single oscillator;
  tone MFX types he added (ids, names not yet looked up): 006 72, 026 30, 096 27, 098 15, 100 24, 115 17,
  123 40. Look the names up via the ZenCore MFX list before reusing them.
- **Next (fresh thread), in order:**
  1. SH4dGM page (`roland/sh-4d/pack/`): v0.1 section with the mixed-models caveat, and a browser tool that
     writes tones 001-128 into the user's own `SH4d.svd` backup (don't hand out a whole backup: restoring one
     replaces the user's patterns). Bump the page version and cache tags.
  2. MIDI2SH4d (and Circuit2SH4d/Move2SH4d) default to SH4dGM user tones (MSB 87, LSB 0, PC = GM-1) with the
     preset map as the fallback option for users who haven't loaded the tones.
  3. Previews: DONE 15 Dec. v0.1 user tones 001-128 recorded with `record_sh4d_tones.py --user` (one note
     each, C4, C2 for basses 033-040) into `audio/sh4dgm/` (`index.json` keys `87.0.<pc>`, paths relative,
     same shape as `audio/tones/index.json`). Wire them into the SH4dGM page / MIDI2SH4d tone pickers.
     Three takes flagged clipped (007, 019, 101): trim their levels in v0.2 and re-record those.
  Screenshots light + dark for any page change (Ian's rule).

## Bank 0.6 (15 Dec 2026, night)

- **0.6** (`sh4d/sh4dgm-tones-0.6/SH4d.svd`, built on backup-12): Cross FM 057 Trumpet, 058 Trombone, 060 Muted
  Trumpet (styled on fm-test-1 Trombone A, which Ian liked) and 037/038 Slap Bass (test A + more depth and drive,
  Ian: "more bite, brighter, a bit of drive"). Ian: FM brass *sections* were less convincing; keep 062-064 as is.
  Test builder `tools/build_sh4dgm_fm_test.mjs` (tones 165+, take list for `calibrate_sh4d.py --only quiet`).
  A Cross FM carrier keeps its amplitude at any depth, so FM Levels follow the test recording.
- **Open:** Ian's listen to 0.6; 006 Hexa-Chorus (Ian sets it on the unit and saves 006, then
  `tools/save_sh4dgm_edits.mjs` keeps it; that backup also gives Hexa-Chorus's MFX type id).
  Ian's verdict on 0.5.1: FM levels good, "much better, close to a v0.1".

## Start here (15 Dec 2026, evening)

- **Current bank: 0.5.1**, project files `sh4d/sh4dgm-tones-0.5.1/SH4d.svd` (also on Ian's Mac,
  `SH-4D/patched/sh4dgm-tones-0.5.1/`). Rebuild: `node roland/sh-4d/tools/build_sh4dgm_tones.mjs
  sh4d/backup-12-crossfm.SVD <out/SH4d.svd>`. Ian restored 0.5; 0.5.1 changes only Levels. Awaiting his listen.
- **Envelope time curve (big fix in 0.5):** the engine layer (what the unit plays) stores amp/filter
  attack/decay/release and the Cross FM mod envelope on a curve, not the knob value (panel 400 -> engine 150,
  766 -> 500, 906 -> 744; table `timeToEngine` in `sh4d-core.js`, from Ian's on-unit edits and factory tones).
  Earlier banks wrote the knob value into the engine, so every designed time played longer than meant. 0.5
  writes knob value to the panel and the curved value to the engine (`setTime`) for every designed tone
  (Ian chose "fix all"); his hand edits are kept as saved. Sustain levels are linear (copied).
  `filterDecay`'s engine offset (+0x330) reads 0 in factory tones: probably wrong, check against ZenCore below.
- **Quiet tones (0.5):** measured with 36 variants (`tools/build_sh4dgm_quiet_test.mjs` ->
  `calibrate_sh4d.py --only quiet`, user tones 129-164 = bank LSB 1). Fixes in the builder's `QUIET`:
  007 OSC 2 up (on Ian's edit), 014 Marimba wave +2 oct (Xylophone wave dies in 0.25 s), 101 HPF 400, 113 PCM
  FM Bell, 120 three NOISE oscillators, 121 OSC 1 up, 123/126 cutoff 800. 093/109 were only short takes.
  Drive: +3 dB at 128, little more above. 116 Woodblock (Ian's edit) is short by nature: judge by ear.
- **Cross FM (0.5):** decoded from backup-11/12 (`setCrossFm` in `sh4d-core.js`; format doc). Designed
  tones 006 EP 2 (ratio 1.0, JUNO Chorus), 009 Celesta (4.0), 011 Music Box (6.0), 015 Tubular Bells (3.56,
  as Roland's "Tubolar Bell"). Levels measured (0.5.1). Ian's backup-12 slots 230-249 hold the single-change
  tones and four factory Cross FM tones (Bell 8, Tubolar Bell, Crystal Glass, Dripper EP) for reference.
- **Levels (0.5.1):** re-balanced from the 0.5 bank recording (shorter envelopes lowered the loudest 300 ms).
- **ZenCore (found by Ian, 15 Dec):** github.com/DrKnackeratorStrikesAgain/Roland-Structured-Storage (MIT)
  reads SH-4d files; its `SH4dPatch` shows the engine layer is a **ZenCore tone (PCMEX, 1632 bytes) at record
  +0x10**, and its `jupiter.js` (from the Roland Zen Decode project) names every ZenCore parameter with offsets
  and ranges (blocks PCMT_CMN, MFX, PCMT_PMT, PCMT_PTL x4, PTL_PENV/FENV/AENV, PTL_LFO, PTL_EQ). Checked: AENV
  at PCMEX 888 -> record 0x388, T1 = our ampAttack 0x38A. Use it (credit it; don't copy code) to decode the
  LFO rate, the modulation matrix, MFX parameters and the filter-decay offset without more backups.
- **Next:** Ian's listen to 0.5.1 (FM tones, shorter envelopes); then mod matrix / LFO via the ZenCore map;
  previews (below). Voicing, method and older notes follow.

## Earlier start (15 Dec 2026, afternoon)

- **Current bank: 0.4**, project files `sh4d/sh4dgm-tones-0.4/SH4d.svd` (user tones 001-128 = GM 1-128).
  Rebuild: `node roland/sh-4d/tools/build_sh4dgm_tones.mjs <Ian's latest backup> <out/SH4d.svd>`
  (base used: `sh4d/backup-10.SVD`). Layers, in order: TracksGM translation (`js/sh4dgm-synth.js`),
  PCM waves, hand `DESIGN`s, string variants, tone MFX, Ian's edits (`data/sh4dgm-tone-edits.json`),
  Levels (`data/sh4dgm-levels.json`), voicing.
- **Voicing (Ian, 15 Dec):** all tones polyphonic, portamento off, except synth leads 81-88 (mono + glide,
  Porta Time 58). Ian will check the TracksGM patches' mono choice separately.
- **Still quiet at Level 127** (need design work): 007, 014, 093, 101, 109, 113, 116, 120, 121, 123, 126.
- **Previews plan** (once the bank is final): per tone (a) one plain sustained note, ideally one per
  octave, for song playback (repitched by the player; pads too), and (b) a demo clip for the ▶ button
  (triad for pads/keys/brass, 3-note line for leads 81-88, single note otherwise). Adapt
  `tools/record_sh4d_tones.py` for user tones 001-128.
- **Method (Ian's rule):** measure, don't guess. `tools/calibrate_sh4d.py --only <sweeps>` on Ian's Mac
  (venv `~/sh4d-rec/bin/python3`, folder `~/Documents/Claude/Roland/SH-4D/recording/`), analyse the WAVs
  here. Give Ian one copyable command block including the `cd`. To decode a setting: one backup session,
  INIT + one change per user slot (201+), Ian notes the default values he sees.
- **Open:** PR 105 holds all of this. Next: the quiet list, Ian's mono review, previews, then Cross FM
  (bells), modulation matrix, free-running LFO (Rate Sync decoded; rate Hz scale unknown), PCM waves 37-42.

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

- **Backup-9** (15 Dec, `sh4d/backup-9-fx.SVD`, tones 201-218): tone MFX (+0x50 type, +0x51 switch,
  +0x52/53 sends, u16 params from +0x60), Porta Time +0x36 (INIT 73), Bend Up +0x38, Cutoff Velo,
  LFO Rate Sync, PCM waves 1-43 stored as their number. Check: `tests/tone9_check.mjs`. Amp Velo Sense
  INIT is already +50. JUNO Chorus adds noise by design (Ian: noise 10, balance D50:50W).
- **Tone bank 0.2** (`sh4d/sh4dgm-tones-0.2/SH4d.svd`): + MFX (Chorus strings/choir/pads, JUNO Chorus
  EPs/synth strings/synth brass, Rotary organs, Overdrive guitars), Porta Time 58 (Ian: 20 % less),
  PCM organs 17-21, bells 11/15/113/99, Warm Pad 90, cutoff velocity +25 on synth tones.

- **Ian's hand edits** (15 Dec, `sh4d/backup-10.SVD`): 20 tones tweaked on the unit (005 EP, 007, 008,
  015, 016, 020, 022, 024, 029, 037, 039, 046, 057, 068, 074, 090, 096, 105, 108, 116). Stored whole in
  `data/sh4dgm-tone-edits.json` by `tools/save_sh4dgm_edits.mjs <bank> <backup>`; the builder puts them
  back over the translation (a rebuild on backup-10 reproduces his tones byte for byte). Hints for the
  translator: shorter Porta Time on brass (36), porta off on Synth Bass 1, less filter env on basses.

- **Tone bank 0.3/0.4** (15 Dec): Ian's notes fixed by hand designs in the builder (`DESIGN`: 023, 025,
  037, 038, 047, 059, 060, 061, 110, 117, 120); breath noise capped at 30 (GM 1-96); SH-4d band-pass is far
  too quiet, so Circuit band-pass patches use the low-pass. Noise IS filtered (noisecut takes: cutoff
  0 -> 127 = -42 -> -14 dB). 0.4: `data/sh4dgm-levels.json` balances every tone to ~-15 dBFS from a
  recording of all 128 (`calibrate_sh4d.py --only bank`, loudest 300 ms; Level is squared law).
  Still short at Level 127: 007, 014, 093, 101, 105 (now LPF), 109, 113, 116, 120, 121, 123, 126.
  File `sh4d/sh4dgm-tones-0.4/SH4d.svd`. Previews: record with record_sh4d_tones.py once final.

## Next steps (Ian, 14 Dec night)

Tone bank 0.1 verdict (Ian): "no really bad ones, all could be improved, would do as a basic set at a
push". Everything is saved dry, which is likely the main gap to the factory tones. Order agreed:

1. **Tone MFX** (one effect unit per tone, manual "MFX Parameters" p.86; [TONE] long-press). Ask Ian
   for one backup session: INIT with the tone effect on, then one-change tones per effect type
   (chorus, reverb, delay, distortion) and one with a changed amount. Decode, then add FX per GM family.
2. **Cross FM model** (two-operator FM, manual p.32/198) for bells, tubular bells, celesta, FM EPs,
   some basses: INIT switched to Cross FM + one change per knob; design those tones fresh.
3. **Modulation matrix** (manual p.39, [SHIFT]+[7] MATRIX): one or two routings (LFO -> pitch,
   env -> PWM) to decode, for vibrato and sweeps.
4. **Stock-preset swaps:** where an edited preset beats ours, Ian saves it to a user slot once and the
   builder keeps that record from his backup (presets aren't in backups).
5. Smaller: LFO Rate Sync switch (INIT LFO is tempo-synced); organ PCM waves 11-43 unmapped; Wavetable /
   Drawing panel layout; part chorus send for strings/pads in MIDI2SH4d etc. (tone block +0x1A).

Calibration method (Ian's rule): `tools/calibrate_sh4d.py` on his Mac (`~/sh4d-rec/bin/python3`,
`--only <sweeps>`), INIT in user tone 001, USB Out Lev 100; analyse WAVs offline (RMS dB, spectral
rolloff). Measure before guessing; give Ian full copy-paste commands including the `cd`.

## Test files (project files `sh4d/`)

`backup-6-tones.SVD` (one-change header/filter/amp/LFO + 11 models), `backup-7-osc.SVD` (osc, filter
env, HPF, drive, LFO, PCM wave), `backup-8-waves.SVD` (osc waves 3-10, LFO rate points),
`tone-test-1/` (layer test), `synth-test-1/` .. `synth-test-9/`. Ian's unit: user tones 001-057 now hold
these tests (his old tones 001-006 are in backup-1..5).
