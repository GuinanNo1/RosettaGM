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
