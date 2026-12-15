# Roland SH-4d backup format (handoff, 12 Dec 2026)

Status: synth and rhythm parts, tones, kits and pattern chains decoded from backups of Ian's SH-4d
(firmware 2.00); used by SH4d2MIDI and MIDI2SH4d.
The SH-4d has no SysEx; the only file route is the whole-unit USB backup
(hold EXIT at power-on, folder BACKUP) and restore (hold START, copy to
RESTORE). Test backups stay on Ian's Mac in `~/Documents/Claude/Roland/SH-4D/`
(`backup-1.SVD` to `backup-3.SVD`), never in the repo.

## File

`*.SVD`, 4,385,916 bytes. All numbers little-endian.

| Offset | Content |
|---|---|
| 0x00 | `6E 00` + `SVD5` |
| 0x10 | chunk table, 16 bytes per chunk: 4-char tag, `JP-M`, u32 offset, u32 size |

**Restore needs the name `SH4d.svd`** (the unit's own backup name). A
patched file restored and played on Ian's unit (12 Dec 2026) under that name;
`backup-3-patched-3-03.SVD`, `SH4d-test.svd` and `TEST.svd` all gave
"Error!" and ejected the drive. Tools must save as `SH4d.svd`; the site
should tell users to keep differently named copies in folders and rename (or
copy the folder's file) before restoring. The SH-4d drive has room for only
one backup file: a second copy (e.g. one saved outside RESTORE by mistake)
gives "no space", so restore steps must say to copy exactly one file into
RESTORE and delete any strays first. After a restore the unit deletes the
file from RESTORE, so users must keep their own copy on the computer.

Chunks: `PRFd` (patterns, 0x70), `PATc`, `SYSd`, `RHYa`, `RHIa`, `DIFa`.
Only `PRFd` is decoded. No checksum: the edits below changed only the bytes
listed, and a patched file restores (see above).

## Patterns (PRFd)

`PRFd` starts with u32 count (128) at 0x70 and u32 record size (0x4A2C =
18,988) at 0x74; records start at 0x80. Pattern bank B, number N (1-based,
e.g. 3-01) is record `(B-1)*16 + (N-1)` at `0x80 + index * 18988`.

| Record offset | Content |
|---|---|
| 0x00 | name, 16 ASCII (default `PATTERN 03-01   `) |
| 0x12 | tempo, u16, BPM x 100 (12000 = 120.00) |
| 0x38 + k*0x58 | synth part k (0-3) block, 88 bytes: +2 tone MSB, +3 LSB, +4 PC (0-based), matching the manual's Tone List (MSB 88 = presets, 87 = user tones); +5 probably part level (default 100) |
| ~0x8B2 | 5 part blocks, 24 bytes each (4 synth parts + rhythm?). Byte +2 = last step (0x0F = 16 steps, 0x3F = 64). |
| 0x92C | steps: 5 parts (4 synth + rhythm) x 64 steps x 52 bytes, part k at `0x92C + k*3328` |
| 0x3D2C | rhythm part: 64 steps x 52 bytes, same step layout; notes 36-62 = the kit's instruments (GM-style: 36 kick, 38 snare, 42 closed hat); its tone block (5th, +0x38+4*0x58) holds the kit, MSB 86 LSB 64 PC = Rhythm Set List number - 1 |

### Step (52 bytes)

| Bytes | Content |
|---|---|
| 0-7 | up to 8 notes, MIDI note numbers (C3 = 48), 0xFF = empty slot |
| 8-15 | velocity per slot (default 0x50) |
| 16-23 | gate per slot (default 0x50 = 80, likely % of a step); **0x65 (101) = tie**: the next step repeats the same note number |
| 24-51 | not decoded (defaults `FF x4`, `00 x4`, `64 x8`, `00 x12`; factory patterns vary bytes 28-35) |

Evidence: backup-1 -> 2 (pattern 3-01: tempo 120 -> 130, part 1 length 16
-> 64, notes on steps 1-2 and 50-64); backup-2 -> 3 (pattern 3-02: tied C3
on step 1, C4 added on step 2; step 2 then holds C4 + C3 continuation).

## Open

- The 4 flag bytes (+0x0F of part blocks 2-5 went 0 -> 1
  with the length change); step bytes 24-51 (probability, micro-timing?).
- Tone data per pattern, the other chunks.

## Tools (12 Dec 2026)

MIDI2SH4d (`roland/sh-4d/midi2sh4d/`) and SH4d2MIDI (`roland/sh-4d/sh4d2midi/`)
use `roland/sh-4d/js/sh4d-core.js` (reader, writer, MIDI arranger, GM->preset
map). Tone list: `roland/sh-4d/data/sh4d-tones.json` (920 presets from the
Reference Manual's Tone List p.188-203, grouped by OSC model; MSB 88). User
tone names come from `PATc`: 256 records of 0x800 bytes from chunk +0x10,
name 16 ASCII at record +0x10; user tones are MSB 87, assumed LSB = index / 128,
PC = index % 128 (only LSB 0 seen). Writing a pattern clears all four synth
parts' 64 steps (bytes 24-51 to the defaults), sets name, tempo, part length
(+2 of each part block, the rhythm block too) and tone; the rhythm part and flag bytes are left as
they were. Test: `node roland/sh-4d/tests/sh4d_check.mjs <SH4d.svd>`.

Hardware test pending: `SH4d.svd` with 3-04..3-07 (Assault on Precinct 13,
bars 23-38, 64 steps, 90 BPM, ties, tones NothinButTheRain / JUNO Strings x2 /
Synth Bass 1), in project files `sh4d/midi2sh4d-test-3-04/` and Ian's
`SH-4D/patched/midi2sh4d-3-04/`. Checks: tones, tempo, 64-step length, ties.

## Next steps

Per-part Scale, user kits (MSB?) and kit instrument names, SH4dGM user tones (tone format). The rhythm part (decoded 12 Dec from factory patterns: notes 36-62 everywhere) is untested on hardware.

Pattern chain (firmware 2.00), decoded from backup-4 (12 Dec 2026: 3-04 Chain
Length 2, Next Pattern 03-06; 3-06 Chain Length 1, Next NEXT; Pattern Chain ON;
only 4 bytes changed): record +0x2D = Chain Length (0 = OFF, 1-128, counted in
rhythm-part cycles), +0x2E = Next Pattern (0 = NEXT, else slot index + 1);
`SYSd` +0x3F = Pattern Chain (system setting, 1 = ON). Factory patterns have no
chains. MIDI2SH4d chains the patterns it writes (each once, the last back to
the first) and turns Pattern Chain on; SH4d2MIDI can save a chain in play order
(`chainFrom` in the core). Factory record +0x2C (0x0A/0x0F/0x05 on a few
patterns) is still unknown.
Also open: per-part Scale (1/8, 1/16, 1/32, triplets) is not read; tools
assume 1/16. Background and
feasibility: Claude Doc "Roland SH-4d as a RosettaGM target".

## Mixer settings (SH4dDECK; confirmed 13 Dec 2026 with Ian's backup-5)

backup-5 = convert-test-0.2 restored, then on 4-01: Part 1 Mix Level 40, Part 2 muted, Part 3 Reverb Send 33,
Part 4 Chorus 55 / Delay 77, PATTERN SETTINGS Part 1 Level 60, Pan L20 (Part 4 Level ended at 127). 13 bytes changed:

| Where | Field | Status |
|---|---|---|
| tone block (+0x38 + k*0x58) +5 | part Level (PATTERN SETTINGS; synth 100, rhythm 50) | confirmed |
| tone block +6 | Pan, signed byte (-64..63; L20 = 0xEC) | confirmed |
| tone block +0x1A / +0x1B / +0x1C | Chorus / Reverb / Delay Send (synth 0, rhythm 127) | confirmed |
| tone block +0x4F | Mix Level (MIXER, default 127) | confirmed |
| part block (0x8B2 + k*24) +0x0D | Mute Sw (0/1) | confirmed |
| record +0x10 | Pattern Level (default 100) | guess |
| part block +0x07 / +0x08 / +0x09 | Scale (1 = 1/16) / Play Mode / Gate Offset (+128) | guess |

Also changed, probably UI state (left alone by the tools): record +0x2A 0 -> 3 (current part?), tone block 0
+0x4E 1 -> 0 and block 3 +0x4E 0 -> 1, record +0x3D0 1 -> 0 and +0x424 0 -> 1 (inside the 0x54-byte blocks from
0x22C, which look like effect blocks: type, switch, 16-bit parameters; pattern MFX/chorus/delay/reverb, not decoded).
`readMix` / `setMix` / `transposePart` / `patternGroups` in sh4d-core.js; test
`node roland/sh-4d/tests/sh4ddeck_check.mjs <SH4d.svd> [backup-5.svd]`.

## User tones (PATc; decoded 14 Dec 2026 from Ian's backup-6-tones)

Test backup: user tone 001 = INIT TONE (model SH-4d), 002-016 one change each, 017-027 one MODEL
change each (list in `sh4d-tone-decode-plan.md`, slots renumbered 001-027; 026 Step and 027 Harmonic
are newer-firmware models). Record n (0-based) at PATc +0x10 + n*0x800. No checksum seen.

Header (same for every model):

| Offset | Field | Values |
|---|---|---|
| +0x08 | **OSC model** (not category, as first guessed) | 16 SH-4d, 17 SH-3d, 18 Sync, 19 SH-101d, 20 Cross FM, 21 Ring, 22 Wavetable, 23 Drawing, 24 Chord (assumed), 25 JUNO-106, 26 PCM, 27 Step, 28 Harmonic |
| +0x10 | name, 16 ASCII, space padded | |
| +0x24 | Level | 0-127, INIT 100 |
| +0x2B | Octave | signed byte -3..+3 |
| +0x2E | Mono Poly | 1 POLY (INIT), 0 MONO |
| +0x31 | Porta Sw | 0/1 (Ian's slot 005 was also saved MONO) |
| +0x36 | Porta Time | u16 0-1023, INIT 73 (backup-9) |
| +0x38 | Bend Range Up | 0-48, INIT 2 |
| +0x50 | Tone MFX type | 0 Thru (INIT), 21 Rotary, 23 Chorus, 29 Overdrive, 37 Delay, 87 JUNO Chorus |
| +0x51 | Tone MFX Switch | INIT 1 (ON) |
| +0x52 / +0x53 | MFX Cho Send / Rev Send | INIT 127 / 127 |
| +0x60 + 2i | MFX parameters | u16 LE, the type's parameters in the manual's order (Chorus: filter, cutoff, pre-delay, rate sync, rate, note, depth, phase, low, high, balance 0-100, level) |

Sound settings are stored twice: in the **panel layer** (once) and in each of the four **partial blocks**
of the engine layer. All four partial copies changed together in every test. Values are u16 LE 0-1023
unless noted.

| Field | Panel | Engine copies (k = 0-3) |
|---|---|---|
| Filter Cutoff | +0x6BC | +0x100 + k*0x7C |
| Filter Res | +0x6BE | +0x106 + k*0x7C |
| Filter Type | +0x6CA byte: 0 LPF, 1 BPF (2 HPF assumed) | +0x5EE + k*0x24, panel + 6 |
| Filter Env depth | +0x6CB signed byte, fully right = 63 | +0x328 + k*0x18 |
| Filter Attack | +0x6C2 (D/S/R probably +0x6C4..; untested) | +0x32E + k*0x18 |
| Amp Attack / Decay / Sustain / Release | +0x6A6 / +0x6A8 / +0x6AA / +0x6AC | +0x38A / +0x38E / +0x396 / +0x390, + k*0x10 |
| LFO Pitch depth | +0x68B signed byte, fully right = 100 | +0x40B + k*0x68 |
| OSC 1-4 level sliders | +0x671..+0x674 bytes 0-127 (INIT: OSC 1 127, others 0) | +0xD8 + i*0x7C |

SH4dGM synth tones: `js/sh4dgm-synth.js` turns a TracksGM patch into these fields (unit scales are
guesses until checked by ear); test file from `tests/sh4dgm_synth_test.mjs`.

More fields from backup-7-osc (14 Dec 2026; project files `sh4d/backup-7-osc.SVD`, slots 028-047, test
`node roland/sh-4d/tests/tone7_check.mjs <file>` rebuilds them byte for byte). The engine layer has one
partial per oscillator (partial k = OSC k+1).

| Field | Panel | Engine |
|---|---|---|
| Filter Decay / Sustain / Release | +0x6C4 / +0x6C6 / +0x6C8 | +0x330 / +0x33C / +0x334 + k*0x18 |
| Filter KYBD | +0x6C0 u16, fully right = 200 | +0x102 + k*0x7C |
| Cutoff Velo Sense | +0x6CE signed byte (backup-9) | +0x105 + k*0x7C |
| LFO Rate Sync | +0x688 (INIT 1 = ON) | +0x3FD + k*0x68 |
| HPF cutoff | +0x6BA u16 0-1023 | +0x5E8 + k*0x24 |
| Drive | +0x6CC byte 0-255 | +0x5F9 + k*0x24 |
| LFO Fade | +0x68E u16 0-1023 | +0x408 + k*0x68 |
| LFO wave | +0x685 (square = 4) | +0x3FC + k*0x68 (square 4; INIT panel 0 vs engine 1) |
| LFO rate | +0x686 u16 (INIT 650, max 1023; 88 showed "2", 9 showed "1/8": tempo-synced in INIT) | +0x3FE byte, not a copy (650:12, 1023:0, 88:21, 9:11): not writable yet |
| OSC k wave (SH-4d model) | +0x720 + k*0x2C: 1 SAW, 2 SQR, 3 TRI, 4 SINE, 5 RAMP, 6 JUNO, 7 TRI2, 8 TRI3, 9 SINE2, 10 SSAW, 11 NOISE | +0x5E0/+0x5E1 + k*0x24: 1/(wave-1) for 1-9, SSAW 3/8, NOISE 4/8 (backup-8) |
| OSC k coarse / fine | +0x721 / +0x722 + k*0x2C (signed) | +0xDA / +0xDB + k*0x7C |
| OSC k PW / PWM / Fat | +0x723 / +0x724 / +0x725 + k*0x2C (0-63) | +0x5E4 (panel + 64) / +0x5E5 / +0x5ED (panel + 64) + k*0x24 |
| Partial k on/off | none | byte +0xA8 + k*0x0C (INIT SH-4d: only partial 1 on; presets: all on). OSC 2-4 are silent while off |
| PCM OSC k wave 1-53 | none seen | u16 +0xF2 + k*0x7C, an internal index: waves 1-10 = 1-10, 44-53 (pianos, EPs, mallets) = 483-492; 11-43 not mapped (INIT: OSC 1 483 JD Piano A, OSC 2 484) |

Filter Decay fully left (slot 036) changed nothing: INIT's filter decay is already 0. Slot 031 (fine 15)
also moved the engine amp decay and LFO bytes seen after Porta/MODEL changes (derived values).

`sh4d-core.js` `readTone` / `setTone` / `copyTone` / `setToneName` use these; `setTone` writes both
layers. Test: `node roland/sh-4d/tests/tone_check.mjs <backup-6-tones.SVD> [out/SH4d.svd]` reads
every test slot and rebuilds tones 003-015 byte for byte from INIT.

Open:

- Wavetable (22) and Drawing (23) lay the panel layer out differently (about 200 bytes change and the
  cutoff/res offsets hold other values); `setTone` refuses their panel fields.
- Engine amp decay copies sometimes differ from the panel (INIT: panel 400; engine 400 in most
  slots but 150 after Porta ON or a MODEL change). Saving the same change also moved +0x3FC/+0x3FE
  per partial (stride 0x68). Probably values the engine derives; harmless so far.
- Hardware test 14 Dec (`sh4d/tone-test-1/SH4d.svd`, Ian's backup + 028-031): **the unit plays the
  engine copies**. 028 (cutoff 200 engine only) and 030 (both) silent, 029 (panel only) bright saw;
  031 (020 JUNO-106 + cutoff 400, res 500, octave -1, level 90, amp release 700, MONO) muffled, plays.
  Writing user tones by restore works. Cutoff 200 is below hearing on INIT; use >= 400 for dark tones.
- Presets aren't in the backup: a GM tone starts from a preset saved to a user slot, then `setTone`.

## Envelope times, Cross FM, ZenCore (15 Dec 2026, backup-11/12)

- The engine layer is a ZenCore tone (PCMEX block, 1632 bytes) at tone record +0x10; parameter names, offsets
  and ranges: `jupiter.js` in github.com/DrKnackeratorStrikesAgain/Roland-Structured-Storage (MIT).
- Envelope times: panel = knob 0-1023; engine = a curve of it (`timeToEngine`): 92 -> 23, 244 -> 73, 400 -> 150,
  642 -> 344, 766 -> 500, 906 -> 744, 1023 -> 1023. Applies to amp and filter A/D/R and the Cross FM mod envelope.
- Cross FM (model 20): Ratio = engine +0x156, signed semitones of the modulator over the carrier (Ratio 2.0 =
  12, 4.0 = 24 (INIT), 5.0 = 28); Ratio Fine +0x157 (cents); Mod Depth +0x13A (0-63, INIT 20); [PITCH] coarse
  +0x29 and fine +0x2A (tone header); mod env panel Atk +0x73A, Dcy +0x73C, Sus +0x73E (0-511), Rel +0x740
  (one slider sets Dcy and Rel), engine Atk +0x2CC, Dcy +0x2D0, Rel +0x2D2 (curve), Sus +0x2DA. Carrier =
  OSC 1, modulator = OSC 2: waves (SH-4d codes), PW, Fat as in the SH-4d model. [SHIFT]+[OSC 2] shows
  carrier/modulator PW, PWM, Fat; on the top screen [1] picks the carrier or modulator wave box, [2] the wave.
