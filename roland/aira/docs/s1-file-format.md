# Roland S-1 pattern files (.PRM)

Read from Ian's S-1 backup (20 Dec 2026) and the S-1 Owner's Manual (S-1_eng02_W.pdf, "Backing up and
restoring data", p.63). Restoring MIDI2Aira's files has worked on Ian's S-1.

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

1. **Header, 113 lines**, in this order: `LENG` (1-64 steps), `SCALE` (step length, see below), `TRANSPOSE`, `LEVEL`,
   `TEMPO` (BPM x 100), `SHUFFLE`, `ARP_TYPE`, `ARP_RATE`, `MOTION_CC1`-`8` (-1 = none), then the sound:
   LFO, VCO (range, pulse width, PWM, saw/sub/noise levels), VCF (cutoff, resonance, env/mod depth, key
   follow), VCA/ENV (ADSR, trigger mode), `ASSIGN_MODE` (0 Mono, 1 Unison, 2 Poly, 3 Chord), chord voice
   switches and shifts, bend, portamento, noise mode, fine tune, chorus, delay, reverb, OSC DRAW, OSC CHOP,
   riser, D-MOTION assigns, `PRM1`-`PRM11` (0).
2. **64 `STEP_NOTE n` lines**: `NOTE1=.. VELO1=.. LENG1=..` for voices 1-4, then `SUBSTEP=0 PROB=10`.
   Empty voice: `NOTE=-1 VELO=0 LENG=0`. NOTE is the MIDI note number, VELO 1-127, LENG the gate 1-100
   (manual: gate 100 with the same note on the next step = a tie). PROB x 10 % (1-14 and 1-16 use 2 and 3).
   Notes may sit in any of the four voices, in any order, and may remain after the last step.
3. **512 `STEP_MOTION k` lines**, k = step x 10 + 1..8 (11-18, 21-28 … 641-648):
   `M1..M8=-1 PB=-32768` when empty. Eight places in each step. `Mn` is a 0-127 value for the controller
   named in `MOTION_CCn` (the manual's control change list); `PB` is a pitch bend, -8192 to 8191.

`js/s1-pattern.js` (s1DECK, s1_2MIDI) keeps everything and rewrites Ian's files byte for byte (19 checked: bank 1,
2-01, 2-02, 4-16): `node roland/aira/tests/s1_check.mjs <BACKUP dir>`. MIDI2Aira's `s1-core.js` clears motions.

### Values worked out on 24 Dec 2026

| Key | Values | From |
|---|---|---|
| `SCALE` | 0 1/8, 1 1/16, 2 1/32, 3 8th triplet, 4 16th triplet, 5 32nd triplet | the manual's order; 1 and 3 fit real patterns (48 steps at 3) |
| `SHUFFLE` | -90 to 90 | manual |
| `VCO_RANGE` | 0-5 = 64' to 2'; 8' = written pitch | manual p.12 and Ian's test |
| `VCO_PWM_LEVEL` | level of the square wave (the depth is `VCO_PULSE_WIDTH`) | INIT: a square with every other level at 0 |
| `VCO_PWM_SOURCE` | 0 envelope, 1 manual, 2 LFO | manual's order |
| `VCO_SUB_TYPE` | 0 -2 octaves asymmetrical, 1 -2, 2 -1 | manual's order |
| `VCA_ENV_MODE` | 0 gate, 1 envelope | manual's order |
| `PORTAMENTO_MODE` | 0 off, 1 on, 2 auto (legato) | manual's order |
| `VCO_BEND_SENS` | 120 = one octave (10 a semitone) | manual |
| `ARP_TYPE` | 0 taken as off; which number is which type isn't known | blank patterns have 0 |
| `SUBSTEP` | 0 = none. **Unknown above that.** Factory 1-14 step 15 has 9 | |

`SUBSTEP` guess, not used anywhere: the SP-404MK2 manual lists 1, 2, 3a-3g, 4a-4o, which counted from 0 makes 9 = all
four parts of the step played. `tools/make_s1_probe.mjs` writes a pattern with codes 0-23 to settle it from a recording.

## MIDI

The manual's MIDI settings: one channel for notes (`CH`), pattern program changes (`txPc`, `rxPc`, `Pc.Ch`),
sync from MIDI, USB or the SYNC jack. Maximum polyphony 4.
