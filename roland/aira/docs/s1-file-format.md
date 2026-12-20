# Roland S-1 pattern files (.PRM)

Read from Ian's S-1 backup (20 Dec 2026) and the S-1 Owner's Manual (S-1_eng02_W.pdf, "Backing up and
restoring data", p.63). Not yet confirmed by a restore of a MIDI2Aira file.

## Backup and restore

- Backup: hold **PLAY** while switching on; after 1-2 minutes the `S-1` drive appears. Copy all of `BACKUP/`.
- Restore: same start, copy the files into `RESTORE/`, eject, press **HOLD**, wait for `dOnE`, switch off.
- 64 files, flat: `S1_PTN1-01.PRM` … `S1_PTN4-16.PRM` (bank 1-4, number 01-16). File dates are 1 Jan 2022.
- Partial restores work: a commercial patch pack's install notes (found by Ian, 20 Dec 2026) say you can
  restore one to 64 files, and renaming a file (e.g. `S1_PTN4-16.PRM` to `S1_PTN2-05.PRM`) restores it into
  that slot. MIDI2Aira writes all 64 when the user's backup is loaded, otherwise only the new patterns.

## Layout (plain text, LF, `KEY<tab>= VALUE`, 689 lines)

Each pattern holds its own sound ("tone"); there is no separate tone memory. Factory presets are in 1-01 to
1-16; 2-01 to 4-16 are blank (all identical from the factory).

1. **Header, 113 lines**, in this order: `LENG` (1-64 steps), `SCALE` (1 seen), `TRANSPOSE`, `LEVEL`,
   `TEMPO` (BPM x 100), `SHUFFLE`, `ARP_TYPE`, `ARP_RATE`, `MOTION_CC1`-`8` (-1 = none), then the sound:
   LFO, VCO (range, pulse width, PWM, saw/sub/noise levels), VCF (cutoff, resonance, env/mod depth, key
   follow), VCA/ENV (ADSR, trigger mode), `ASSIGN_MODE` (0 Mono, 1 Unison, 2 Poly, 3 Chord), chord voice
   switches and shifts, bend, portamento, noise mode, fine tune, chorus, delay, reverb, OSC DRAW, OSC CHOP,
   riser, D-MOTION assigns, `PRM1`-`PRM11` (0).
2. **64 `STEP_NOTE n` lines**: `NOTE1=.. VELO1=.. LENG1=..` for voices 1-4, then `SUBSTEP=0 PROB=10`.
   Empty voice: `NOTE=-1 VELO=0 LENG=0`. NOTE is the MIDI note number, VELO 1-127, LENG the gate 1-100
   (manual: gate 100 with the same note on the next step = a tie). PROB 10 = 100 % (every file).
3. **512 `STEP_MOTION k` lines**, k = step x 10 + 1..8 (11-18, 21-28 … 641-648):
   `M1..M8=-1 PB=-32768` when empty.

All 5 backup files read and rewrite byte for byte (except motion data, which MIDI2Aira clears): test
`node roland/aira/tests/m2a_check.mjs <BACKUP dir>`.

## MIDI

The manual's MIDI settings: one channel for notes (`CH`), pattern program changes (`txPc`, `rxPc`, `Pc.Ch`),
sync from MIDI, USB or the SYNC jack. Maximum polyphony 4.
