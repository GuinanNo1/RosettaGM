# Roland SH-4d backup format (handoff, 12 Dec 2026)

Status: research. Synth-part patterns decoded from three backups of Ian's SH-4d
(firmware 2.00); enough for SH4D2MIDI and MIDI2SH4D. Rhythm part not decoded.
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
| 0x92C | synth steps: 4 parts x 64 steps x 52 bytes, part k at `0x92C + k*3328` |
| 0x392C | 0x1100 bytes, probably the rhythm part (not decoded) |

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

- Rhythm part layout; the 4 flag bytes (+0x0F of part blocks 2-5 went 0 -> 1
  with the length change); step bytes 24-51 (probability, micro-timing?).
- Tone data per pattern, the other chunks.

## Next steps

1. SH4D2MIDI (read synth parts to MIDI), 2. MIDI2SH4D (patch patterns into
Ian's own backup), then rhythm part and GM tone/kit mapping. Background and
feasibility: Claude Doc "Roland SH-4d as a RosettaGM target".
