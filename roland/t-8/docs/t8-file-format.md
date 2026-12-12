# Roland T-8 pattern files (.PRM)

First decoded by [wcmCloud/Roland-Aira-Compact-T8](https://github.com/wcmCloud/Roland-Aira-Compact-T8)
(`docs/PRM-FORMAT.md`). RosettaGM's reader and writer (`roland/t-8/js/m2t8-core.js`) are our own code,
checked against three backups from Ian's T-8 (11 Dec 2026).

## Transport

Hold **PLAY** while switching the T-8 on: it mounts as a USB drive `T-8` with `BACKUP/` (read the
64 patterns) and `RESTORE/` (copy `BASS` and `RHYTHM` in, eject, press **ACCENT**). File dates are
always 1 Jan 2022. Patterns hold no tempo and no sound settings (those are the knobs).

```
BASS/PTN_BANKbb/T8_BASS_PTNbb_nn.PRM        bb 01-04, nn 01-16
RHYTHM/PTN_BANKbb/T8_RHYTHM_PTNbb_nn.PRM
```

ASCII, LF line endings, `KEY<TAB>= VALUE`, trailing newline. All 32 steps are written, even past `LENGTH`.

## Bass

```
LENGTH	= 16          1-32
TRIPLET	= 0           0 in every file seen (unconfirmed)
STEP 1	= STATE=1 NOTE=46 ACCENT=1 SLIDE=0
```

STATE 0 off, 1 note, 2 tie (continues the previous note). NOTE is a MIDI note, 12-72. Tie steps
write NOTE=36; off steps usually 36 but can keep an old note (seen: 27), so a reader ignores it.

## Rhythm

```
LENGTH	= 32
SCALE	= 1           always 1
SHUFFLE	= 900         CONFIRMED: the value the T-8 shows x 10 (Ian, 11 Dec 2026: 90 -> 900, 50 -> 500)
FLAM	= 36          20 or 36 seen (unconfirmed)
STEP 1	= AC=170AA BD=170AA SD=000AA LT=000AA HT=070AA CY=000AA CH=000AA OH=000AA
```

Rows: AC (accent, whole step), BD, SD, LT, HT, CY, CH, OH. The T-8 has six drum sounds; from the
factory patterns LT is the **Tom** (fills) and HT the **Hand Clap** (steps 5 and 13). CY has no T-8
sound (20 hits in the factory set): MIDI2t8 leaves it empty.

Cell: five characters `0`-`9`, `A` = 10: on (0/1), velocity (1-10, default 7), sub step (0 off,
1 = 1/2, 2 = 1/3, 3 = 1/4, 4 = flam), probability (x10 %), sub step probability. Off cells are
`000AA` or `00000`. Only on/velocity are confirmed by MIDI2t8's use so far.

## Still to check on hardware

- Restoring MIDI2t8's files: WORKS (Ian, 11 Dec 2026: full 128-file RESTORE with 16 new patterns).
- Whether a RESTORE with only some patterns leaves the others alone (MIDI2t8 merges the user's backup to avoid relying on it).
- TRIPLET, SCALE, FLAM units, sub-step codes.
