# SH4dGM Phase 2: user tone decode plan (13 Dec 2026)

Goal: write GM-like **user tones** (MSB 87) into `SH4d.svd`, made from edited presets, so SH4dGM no
longer depends on hand-auditioned preset picks. Read with `sh4d-file-format.md` and `sh4d-handoff.md`.

## What the backups already show

`PATc` (chunk at 0x251680 in every backup so far): 16-byte header (`00 01 00 00 00 08 00 00 10 00 ...`:
version?, record size 0x800, header size 0x10), then 256 records of 0x800 bytes, user tones 001-256.
Only bytes 0x000-0x7CF of a record are used. PATc is identical in backup-1 and backup-4 (no tone saved
between them). Ian's unit holds six saved tones and 250 `INIT TONE`s:

| Slot | Name | Preset (model, category) | rec +0x08 |
|---|---|---|---|
| 001 | Synth Bass 11 | SH-4d, Synth Bass | 0x13 |
| 002 | JD Piano | PCM, Synth PolyKey | 0x1A |
| 003 | IG Piano | not a preset (edited JD Piano?) | 0x1A |
| 004 | Brilliant | SH-4d, Synth PolyKey | 0x1A |
| 005 | Filter Velo Bass | SH-101d, Synth Bass | 0x13 |
| 006 | Tricky Bass | SH-101d, Synth Bass | 0x13 |
| 007-256 | INIT TONE | | 0x10 |

Inferred from diffing these seven (401 bytes differ), all to be confirmed:

- +0x08: category in the unit's own numbering (bass 0x13, keys 0x1A, none 0x10). +0x10: name, 16 ASCII.
- +0x24: tone **Level** (INIT 100, presets 35-127).
- Many values are u16 LE with 0-1023 range (the manual's 0-1023 times: envelopes, LFO rate, porta).
- **Engine layer** 0x5C-0x59F looks like four repeated per-oscillator blocks (ZEN-Core-style partials):
  stride 0x7C from ~0x5C (e.g. +0xD8/0x154/0x1D0/0x24C = OSC 1-4 level), stride 0x18 at 0x328-0x385,
  stride 0x10 at 0x38A-0x3C7, stride 0x68 at 0x3FC-0x544. The four copies are equal unless the
  oscillators differ, so they look like the filter/amp/LFO settings copied into each partial.
- **Panel layer** 0x5A0-0x7CF holds the knob values once: +0x671-0x674 = OSC 1-4 sliders (match the
  engine copies), u16 +0x6BC = cutoff? (INIT 1023, mirrored at +0x100 of each partial), u16 +0x6BE =
  resonance? (mirrored +0x106), u16 +0x6A8 / +0x6AC and +0x686 = envelope/LFO times (mirrored).
  +0x6F0-0x7CF varies by model: probably the model's own parameters and the tone MFX.
- Model byte: not found yet (no single byte separates SH-4d / SH-101d / PCM in all seven); +0x20 (0, 38,
  21) and +0x114 / +0x12F (per partial) are candidates.

The writer must keep the engine and panel layers consistent, so the safe first tool copies a whole
saved record and changes only fields confirmed below. No checksum is expected (none in PRFd).

## Tone parameters to map (Reference Manual p.24-43)

Common to every model (TONE screen, SHIFT+6; panel): Level, Octave (-3..+3), Coarse Tune, Analog Feel,
Mono Poly, Legato, Porta Sw/Mode/Time, Amp Velo Sense, Cutoff Velo Sense, Bend Range up/down, Env Mode,
Category; filter HPF, Type (LPF/BPF/HPF), Cutoff, Res, Kybd, ADSR, Env depth, Drive; amp ADSR, Pan;
LFO Type/Rate/Fade/Pitch/Filter/Amp (+ Rate Sync, Key Trigger, Pan depth, Phase); tone EQ; tone MFX;
modulation matrix (2-4 slots).

Per OSC model (PITCH / TIMBRE knobs, OSC 1-4 sliders and buttons):

| Model | Own parameters |
|---|---|
| SH-4d | OSC 1-4: wave (11), coarse, fine, PWM depth, PW, level, Fat, SSaw detune; sync 1-2 / 3-4 |
| SH-3d | OSC 1-3 as SH-4d; LFO 2 (wave, rate, pitch/filter/amp/pan depth, fade, sync, key trig) |
| Sync | OSC 1-2 wave, coarse, fine, PWM, PW, sync pitch (Detune 0-48), pitch env A/D/depth, mono/poly, sync sw |
| SH-101d | coarse, fine, PW, PWM depth, PWM source, square/saw/sub/noise levels, sub wave |
| JUNO-106 | coarse, fine, PW, LFO pitch, PWM depth, sub level, noise level, square sw, saw sw |
| Cross FM | carrier/modulator wave, coarse, fine, ratio, ratio fine, mod env A/DR/S, mod depth, PW, PWM, Fat |
| Ring | OSC 1-2 wave, coarse, fine, mod tune/fine, Bottom 1/2, Shape, FXM, FXM speed |
| Wavetable | wave number (1-31), coarse, pos LFO depth, position, position env A/D/depth |
| Chord | coarse, fine, balance, chord, voicing, PW, PWM, wave, Fat (unused by SH4dGM) |
| Drawing | 32 wave steps (-72..+72), coarse, wave edge, slopes |
| PCM | OSC 1-4: wave (1-53), coarse, fine, level |

For GM tones only the common block matters (level, octave, mono/poly, envelopes, cutoff, vibrato):
model parameters are copied from the preset as they are.

## Backups for Ian (one session, one backup)

Each change goes into its own user tone slot, so one backup holds every test. Slots 201-225 are used
(all `INIT TONE` now). Keep the default name (press [ENTER] at the name screen).

**Every step:** (a) select part 1 ([SHIFT]+[1]); (b) initialise it: [SHIFT]+[10], [ENTER]; (c) make the
ONE change listed; (d) save: [SHIFT]+[PAGE/TIE], turn [1] to PART1 TONE, [ENTER], turn [1] to the slot,
[ENTER], [ENTER] (keep name), [ENTER].

| Slot | One change after INIT |
|---|---|
| 201 | none (reference INIT, saved through the same steps) |
| 202 | TONE screen ([SHIFT]+[6]): Level 64 |
| 203 | TONE screen: Octave +1 |
| 204 | TONE screen: Mono Poly = MONO |
| 205 | TONE screen: Porta Sw ON |
| 206 | Filter CUTOFF fully left |
| 207 | Filter RES fully right |
| 208 | Filter TYPE = BPF |
| 209 | Filter ENV knob fully right |
| 210 | Filter ATTACK fully right |
| 211 | Amp ATTACK fully right |
| 212 | Amp DECAY fully left |
| 213 | Amp SUSTAIN fully left |
| 214 | Amp RELEASE fully right |
| 215 | LFO PITCH knob fully right |
| 216 | [OSC 2] slider fully up |
| 217-225 | MODEL knob to SH-3d, Sync, SH-101d, JUNO-106, Cross FM, Ring, Wavetable, Drawing, PCM (one per slot, in that order; nothing else) |

Then back up (hold [EXIT] at power-on), copy the file to `~/Documents/Claude/Roland/SH-4D/backup-6-tones.SVD`.
Note any value the screen showed that differs from "fully" (e.g. if a knob stops at 1023 or 127).

## After the backup

1. Diff 202-225 against 201: name each field, its range and its engine-layer copies; find the model byte.
   Add a "User tones (PATc)" section to `sh4d-file-format.md` and `readTone`/`writeTone` to sh4d-core.js.
2. Hardware check: write a patched copy of slot 004 (Brilliant) with Level, Octave, Mono and amp release
   changed into slot 226, restore, play it.
3. Preset base material: presets are not in the backup, so each GM tone needs its preset saved once to a
   user slot (118 unique SH4dGM picks; or fewer, one base preset per GM family, then edited per program).
   Ian picks which once step 2 works. Untried idea: the SH-4d firmware update file may hold the preset bank.
