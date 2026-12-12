# Time signatures and project switching: handoff (12 Dec 2026)

## State

MIDI2Circuit (MIDI2Tracks) and MIDI2Rhythm already follow the MIDI file's time signature.
`patternBars()` (`js/convert.js`, `js/m2r/arrange.js`) sizes patterns in whole bars of the
song's meter, and sections and scenes start on bar lines. Checked with Ian's RAWM SMF.mid
(12/8, 178.5 BPM, 122 bars) and his pack RAWM 3.circuittrackspack (made with MIDI2Circuit):

- Patterns are 24 steps: 1 bar at 1/16, 2 bars at 1/8, 4 bars at 1/4. Every scene is a whole
  number of bars (16 bars of 12/8 in RAWM 3, one scene per project, because Drum 2 needs all
  8 patterns).
- MIDI2Move writes the Set's `timeSignature` (schema 1.8.3) and sizes sections in bars, and
  MIDI2t8 0.5 (PR 85) uses 8th-note steps for 6/8, 9/8 and 12/8. MIDI2EP, MIDI2Maschine and
  MIDI2SH4d still counted in 4/4 bars. Ian chose (12 Dec 2026) to bar-align all three in one PR,
  with shared helpers in `novation/circuit/js/midifile.js` (`barQuarters`, `stepsPerBar`,
  `barsPerWhole`): MIDI2EP scenes in whole song bars (rounded to whole EP bars), MIDI2Maschine's
  pattern ending on a song bar line, MIDI2SH4d patterns of whole song bars.

## What Ian hit on the hardware (not a meter problem)

Playing RAWM 3 live, the next project started part-way through a 16-bar section. The Circuit
Tracks User Guide v3 ("Switching Projects") says a queued project starts when "the current
Pattern will play through to its last step (only the current Pattern, not a Scene or complete
chain of Patterns)". In RAWM 3 that is 2 or 4 bars in, whatever the meter. Queued scenes
start at the end of the Drum 1 pattern ("Queuing Scenes"). Ian performed the song by
queuing each project at the right moment. Shift + project pad switches at once and carries on
from the same step in the pattern chain (User Guide, option 2), so it's another way to time it.

Other things that can make 12/8 look wrong on the hardware: a 24-step pattern fills one
16-step page and half of the next, and "Per track" can mix 1/8 and 1/4 tracks, so
chains of different lengths loop against each other.

## Possible later option (Ian: "keep it as it is for now", 12 Dec 2026)

**Advanced: one pattern per project.** Every track uses the same rate and each project is
one scene exactly one pattern long (in 12/8: 2 bars at 1/8, or 4 bars at 1/4), so a queued
project always starts at the end of the previous one. Cost: many projects (RAWM at 1/8 needs
about 61 of the 64). In `tryRate()` this means a fixed rate, `sectionBars` = `chunkBars`,
and a new project after every section. Build it if Ian keeps having trouble switching projects.

## Test files

- RAWM SMF.mid: `~/Documents/Claude/CircuitGM-testdata/midi/RAWM/` on Ian's Mac (an
  earlier copy, different bytes, has timing-less Beeps and Bass Seq notes).
- RAWM 3.circuittrackspack: Ian's pack, attached in the project thread (not in the repo).
