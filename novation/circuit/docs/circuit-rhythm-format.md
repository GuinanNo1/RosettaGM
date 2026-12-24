# Circuit Rhythm project format (.ncs inside a .circuitrhythmpack)

Worked out on 2026-11-07 for Circuit2MIDI, by comparing a hardware-saved project ("TEARDROP Final", project 0 "User Session") with the empty template Components writes into unused slots. Nothing public documented it at the time. The layout follows the Circuit Tracks `.ncs` closely: the header, timing bytes, scene table and pattern settings are the same; the step and track data differ because every Rhythm track is a sample track.

Confidence: **confirmed** means the values in the test project make sense against what it plays (tempo, sample names, chains); **unconfirmed** means it is a reading of the bytes not yet checked on hardware.

## Pack (`.circuitrhythmpack`)

A zip, as for the Circuit Tracks, written by Components with deflate compression.

- `index.json`: `name`, `color`, `product: "circuit-rhythm"`, `version: "2.0"`, `projects` (64 × `{name, url}`), `samples` (128 × `{name, url}`), `gridEffects` (16 × `{effectType, url}`).
- `projects/project_N.ncs` (64 files, 169092 bytes each).
- `samples/sample_N.wav`: only the slots that hold a sample. An empty slot keeps its `index.json` entry, with a blank name and a `url` to a file that is not in the zip.
- `grid_effects/grid_effect_N.grideffect` (16 files, 7 bytes in the test pack: `effectType` then zeros). Every pack saved so far has effectType 127 on all 16 and `7f 00 00 00 00 00 00` in each file, even one with edited Grid FX (VoodooFX, 4 Dec 2026): the project keeps its Grid FX (tail +952).

## Project file (169092 bytes)

| Offset | Size | Content | Status |
|---|---|---|---|
| 0x00 | 4 | Magic: `RUSE` for a hardware-saved project, `INIT` for Components' empty slot (the rest of an `INIT` file is zero) | confirmed |
| 0x04 | 4 | File size, u32 LE (0x29484) | confirmed |
| 0x08 | 4 | 1 | |
| 0x0C | 4 | Project colour, u32 LE (same table as the Tracks) | likely |
| 0x10 | 32 | Name, ASCII, space padded | confirmed |
| 0x34 | 1 | Tempo, BPM | confirmed |
| 0x35 | 1 | Swing (50 = none) | confirmed |
| 0x36 | 1 | Swing sync rate | as Tracks |
| 0x38 | 16 × 40 | Scenes | confirmed |
| 0x2C0 | 4 | Scene chain `[start, end, 0, 0]` (the chain playing when saved) | confirmed |
| 0x2C4 | 8 × 4 | Pattern chains, tracks 1-8 (the live selection) | confirmed |
| 0x2E4 | 64 × 2600 | Pattern blocks | confirmed |
| 0x28CE4 | 1952 | Tail: track settings, mixer, FX | partly |

### Scenes (0x38, 16 × 40 bytes)

- Byte 0: used flag (1 = a scene with something saved). Scene 1's byte 0 is the timing section's spare byte and stays 0, as on the Tracks.
- Byte 1: **the scene's track mutes, a per-track bit mask (bit t = track t+1); confirmed on the hardware 18 Dec 2026** (Ian: a track muted in one scene by Circuit2Circuit 0.8 stayed silent in that scene on the Rhythm, with Mute Recall on, tail +950). In the test project, scene 2 has tracks 3, 4 and 7 set, scenes 3-5 track 7, and scene 8 tracks 3 and 4 (the Circuit Tracks firmware 1.2 stores scene mutes the same way). Circuit2MIDI offers it as an option, off by default; MIDI2Rhythm 0.27 writes it for tracks with no notes in a scene, with Mute Recall on.
- Bytes 2-7: 0.
- Bytes 8-39: 8 chain entries `[start pattern, end pattern, 0, 0]`, tracks 1-8, patterns numbered from 0.

### Pattern blocks (0x2E4, 64 × 2600 bytes)

Block index = track × 8 + pattern (track 0-7, pattern 0-7). Each block:

| Offset | Size | Content |
|---|---|---|
| 0 | 32 × 8 | Steps |
| 256 | 40 | Settings: `[end step, start step, sync rate, direction, 0…]` |
| 296 | 2304 | Automation: 12 lanes × 192 positions; 0xFF = no lock (see below) |

A step is 8 bytes:

| Byte | Content | Empty step |
|---|---|---|
| 0 | Note: MIDI note + 12. A sample at its own pitch is 72 (MIDI 60) | 0 |
| 1 | Gate in micro-steps (6 per step) | 6 |
| 2 | Micro-step mask: bit m = a hit at micro-step m (1 = on the beat, 9 = micro-steps 0 and 3) | 0 |
| 3 | Velocity | 0 |
| 4 | Probability (7 = always) | 7 |
| 5 | Sample slot for this step (sample flip); 0xFF = the track's default sample | 0xFF |
| 6-7 | 0 | 0 |

### Automation (block +296, 12 × 192 bytes; confirmed 3 Dec 2026)

Found from Ian's MACRO_TESTedit2 save (a project we built with no automation; he recorded each macro on its own step of track 1 with Record on, and level, pan, reverb send and delay send live on tracks 2-5). Same layout as a Circuit Tracks synth track's automation (`js/vendor/ncs.js`): lane l at block + 296 + 192 × l, position = step × 6 + micro-step (6 per step whatever the pattern length; a 16-step pattern uses 0-95). A lock recorded on a held step sits on micro-step 0.

| Lane | Control |
|---|---|
| 0-7 | Macros 1-8: Tune, Start, Length, Slope, Distortion, HP Filter, LP Filter, Resonance |
| 8 | Reverb send |
| 9 | Delay send |
| 10 | Level |
| 11 | Pan |

Values are the controls' own 0-127 values.

### What the macros do (calibration set 9, 3 Dec 2026)

Recorded on Ian's Flow 8 (inputs 5/6, 0 dB) from the SWEEPS project: 1.8 s test samples (a C4 sine at -6 dBFS and white noise), one hit every 2 s at 60 BPM with one automation value per hit (0, 8, ... 112, 127), the other macros at their defaults. The Circuit Tracks' drum knobs were recorded the same way (docs/circuit-tracks-file-formats.md). Conversions: `js/c2c/macros.js`, checked by `tests/c2c_macros.mjs`.

- **Tune:** semitones = 0.2 × (Tune − 64), ±12 (measured 2 Dec 2026).
- **Slope, anticlockwise (One Shot):** a fade; the time to fall 30 dB doubles every 8 steps: 0.031 s at 0, 0.092 at 8, 0.163 at 16, 0.314 at 24, 0.643 at 32, 1.34 at 40; no fade within 1.8 s from 48 to 64. **Clockwise:** an attack, to within 3 dB of full at 0.011 s (72), 0.034 (88), 0.058 (96), 0.104 (104), 0.179 (112), 0.50 (127). Gated playback adds a release after the gate.
- **Distortion:** harmonics (sum of harmonics against the fundamental, on the sine) −39.5 dB at 8, −24.4 at 32, −14.5 at 64, −8.6 at 96, −6.7 at 127; level +2.1 dB at 64, +3.9 dB at 127.
- **HP filter (noise):** −3 dB point 117 Hz at 32, 281 at 48, 715 at 64, 1.9 kHz at 80, 5.3 kHz at 96, 15.9 kHz at 112; about ×1.6 per 8 steps; 127 closes it (−45 dB).
- **LP filter (noise):** −3 dB point 59 Hz at 32, 152 at 48, 410 at 64, 1.1 kHz at 80, 3.3 kHz at 96, 5.8 kHz at 104, 10.9 kHz at 112; open at 127. No resonant peak at the default Resonance (0).
- Start, Length and Resonance were not measured (no Circuit Tracks equivalent). Turning a control with Record on also leaves its last value as the track's setting (tail row, below); with Record off only the setting changes.

Sync rates seen: 3 (1/16), 5 (1/8), 7 (1/4), with the same meaning as on the Tracks. Values 0-2, 4 and 6 are assumed to be 1/32T, 1/32, 1/16T, 1/8T and 1/4T, which is not yet confirmed. Direction is as on the Tracks: 0 forward, 1 reverse, 2 ping-pong, 3 random.

### Tail (0x28CE4)

| Offset | Content | Status |
|---|---|---|
| +0 | 8 bytes, 1 for tracks 1-7 and 0 for track 8 in the test project | unknown |
| +8 | 8 bytes: default sample slot per track | confirmed (matches each track's steps and sample names) |
| +16 | 8 bytes, mostly 72 (0x48): probably the last note played per track | unknown |
| +32 | **Delay preset**, 0-15 (Delay 1-16 on the Rhythm's two rows). Found 2026-11-15 from Ian's saves (Delay 1 = 0, Delay 5 = 4, Delay 16 = 15). | yes |
| +33 | **Reverb preset**, 0-7 (Reverb 1-8). Reverb 1 = 0, Reverb 3 = 2, Reverb 8 = 7. | yes |
| +42 | 8 bytes: each track's **sidechain preset**, 0 = off, 1-7 (found 2026-11-16, Ian's Ian_SC_test save; `tests/m2r_sidechain.mjs`). | yes |
| +50 + 41 × track | **Each track's settings**, 8 × 41 bytes from +50 to +377 (pinned 2026-11-16 by Ian's orinflow_FXtest2 save, one change per project; earlier notes put the start at +44, so old "row byte n" = new byte n − 6). Byte 0 = the track's default sample again. Bytes 1-5 = **playback mode** (0 One Shot, 1 Gated, 2 Loop; used by Circuit2Circuit), **reverse**, **choke**, **slice** (0 Keyboard, 1 Slice) and **number of slices** (16 in every save seen): 2-5 inferred from the order of the Programmer's Reference (SampleChoice, PlaybackMode, Reverse, Choke, Slice, NumSlices) and CIRCUIT-REMIX's `tools/esel.py` (MIT, github.com/Ghillermo/CIRCUIT-REMIX), not yet confirmed with a save (18 Dec 2026, RhythmDECK). Byte 10 = **Tune** (macro 1), 64 = centre (track 1 at +60; CHILDREN project 0 has track 4 at 55, TEARDROP tracks 1-2 at 65). Bytes 10-17 = the eight macros in order (Tune, Start, Length, Slope, Distortion, HP, LP, Resonance; **confirmed 3 Dec 2026**, MACRO_TEST saves); fresh values 64, 0, 127, 64, 0, 0, 127, 0. Bytes 18-19 (fresh 0, 127) changed with Start and Length: 127/0 with Start at 127, 0/0 with Start at 90 and Length moved; probably Start and Length fine resolution (Shift), not confirmed. Byte 26 = **level** (fresh 100; track 1 at +76, track 8 at +363). Byte 27 = **pan** (64 = centre, 0 = left, 127 = right; +77 / +364). Byte 28 = **reverb send**, byte 29 = **delay send** (0-127; delay send confirmed on the hardware 2026-11-16). Bytes 32-36 = **sidechain**: source (0-7 = track 1-8), attack, hold, decay, depth (tail +82 + 41 × track); presets 1-7 store the same values as on the Circuit Tracks (`js/fx.js` `SIDECHAIN_PRESETS`), an off track stores 0,0,0,0; the Side Chain view's trigger pads change only the track whose preset was pressed last. | yes (2026-11-16) |
| +438 | **Slice points**, 8 tracks × 16 slices × 4 bytes: start, length (u16 LE each), 16384 = the whole sample. Default: slice k starts at 1024 × k (k from 0), length 1023. Found 23 Dec 2026: default in 8 of the 9 projects checked, hand-set slices on track 1 in Freaks. Belongs to the track, not the sample, so it stays put when a sample changes slot. (Earlier read as 128 per-sample entries from +440.) | read from saves, not tested by writing |
| +378 | 3 bytes: the **reverb's values** — **type** (0-5: Chamber, Small Room, Large Room, Small Hall, Large Hall, Great Hall), **decay**, **damping** (0-127), names and ranges from the Circuit Tracks Programmer's Reference (its defaults 2,64,64 are exactly what a fresh Rhythm project stores) — written when a preset is picked. Reverb 1 = 0,80,120; Reverb 3 = 2,80,80; Reverb 4 = 2,100,110 (CHILDREN template); Reverb 8 = 5,120,115. | values yes, meaning no |
| +386 | 6 bytes: the **delay's values** — **time** (0-127), **time sync** (0-35), **feedback** (0-127), **width** (0-127), **left-right ratio** (0-12: 1:1, 4:3, 3:4, 3:2, 2:3, 2:1, 1:2, 3:1, 1:3, 4:1, 1:4, 1:OFF, OFF:1), **slew rate** (0-127), from the Programmer's Reference (defaults 64,20,64,127,4,5 = a fresh project's values) — written when a preset is picked. Delay 1 = 3,0,100,115,5,115; Delay 5 = 0,5,59,15,5,39; Delay 13 = 0,10,33,127,3,33 (template); Delay 16 = 0,12,50,115,5,111. **The Rhythm plays these stored values, not the preset number** (tested 2026-11-15: preset 16 with Delay 1's values sounds like Delay 1, and a save keeps the values). All 16 delay and 8 reverb presets' values are in `js/m2r/build.js` (`DELAY_PRESETS`, `REVERB_PRESETS`), from Ian's save of every preset. A fresh project has preset 1 selected but values 64,20,64,127,4,5 (delay) and 2,64,64 (reverb), which no preset uses. | values yes, meaning no |
| +393 | **FX off** (bypass), 1 = off. | yes |
| +952 | **Grid FX**, 16 × 7 bytes, pads 17-32 (Circuit Rhythm 2.0): effect type (0-6: Beat Repeat, Reverser, Gater, Auto Filter, Digitise, Phaser, Vinyl Sim), then the effect's parameters (in the order listed in `circuit-rhythm-calibration.md`; byte 1 = Rate, except Digitise and Vinyl Sim; Phaser's Depth 64 at byte 2). The Rhythm's own layout, in every hardware save: `00 07`, `00 05`, `00 03`, `00 01`, `00 04`, `00 02`, `01 03`, `01 01`, `02 07`, `02 05`, `02 03`, `02 01` (rest 0), `05 0a 4b 50 3f`, `05 08 52 72 2b`, `06 3f 50 41 41`, `06 69 7f 7f 7f`. Components' empty slots store zeros. Found 4 Dec 2026 from Ian's VoodooFX save: pad 25 set to Phaser (`02 07 00` → `05 07 40`) and pad 26's rate changed (`02 05` → `02 03`). Byte +1064 went 0 → 1 in the same save (perhaps the Edit toggle; not confirmed). | yes (type, rate) |
| +950 | **Scene mute recall**, 1 = on (found 2026-11-15: the only byte that changed when Ian switched it on and saved). | yes |

Everything after that (FX and mixer) is not decoded.

## What counts as a used sample

For compacting: each track's default sample (tail +8), plus every step's sample byte that isn't 0xFF, in all 64 blocks of every project whose magic is `RUSE`. Slots stay at their numbers, so the projects need no changes.
