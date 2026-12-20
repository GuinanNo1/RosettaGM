# AIRA Compact / MIDI2Aira: handoff

Started 20 Dec 2026 (Ian). MIDI2Aira grows MIDI2t8 into a converter for several AIRA Compact machines whose
patterns run side by side: same slot numbers, same lengths, so a future Deck can chain them together.

## Where things are

- Page `roland/aira/midi2aira/` (script `roland/aira/js/m2a-app.js`, CSS `roland/aira/css/aira.css` on top of
  `roland/t-8/css/t8.css`). `roland/t-8/midi2t8/` is now a generated redirect (`moved` in data/site.json).
- T-8 arranging and writing: unchanged `roland/t-8/js/m2t8-core.js`. Player `roland/t-8/js/t8-play.js` plays
  `p.s1` notes on a square voice.
- S-1: `roland/aira/js/s1-core.js` (read/write .PRM, INIT sound, `arrangeS1`, `s1Files`); format
  `roland/aira/docs/s1-file-format.md`; test `node roland/aira/tests/m2a_check.mjs [S-1 BACKUP dir] [song.mid out dir [sound slot]]`.
- Ian's S-1 files: `~/Documents/Claude/Roland/S-1/` (BACKUP, manual). The "S-1 ULTIMATE PATCHES" folder is a
  commercial pack: format examples only, never in the repo.

## Since 0.7

- 0.10 TESTED on Ian's T-8 + S-1 (20 Dec 2026): runs in time, patterns in sync, S-1 range/pitch right (8' = preview pitch confirmed).
- 0.7.1/0.7 worked on Ian's S-1 + T-8 (20 Dec 2026). 0.8: blank 2-bar pattern after the song (all machines), T8 button with Dr/Bs beside the channel.

## How the S-1 side works

- Parts marked S1 are merged; each note goes to its nearest step; longer notes become ties (gate 100 + same
  note next step); max 4 notes a step (quietest dropped, warned).
- "Patch by number" = the sound (header) of that pattern in the user's S-1 backup, copied into every new S-1
  pattern; LENG and TEMPO set per pattern, MOTION_CC cleared. 0.10: VCO_RANGE set from the S-1 octave switch
  (0 = 8' = `PREVIEW_RANGE`, assumed to play MIDI notes at written pitch; check by ear and change that constant
  if the S-1 sits an octave off), TRANSPOSE 0. Ian found the Ultimate patches played low (likely 16'/32' ranges). No backup: INIT sound (factory blank pattern).
- With an S-1 backup the zip holds all 64 patterns; without, only the new ones.

## To test on hardware (Ian)

1. Restore a MIDI2Aira S-1 zip made with the S-1 backup loaded (full 64): notes, chords, ties, tempo, sound.
2. Restore a zip made without a backup (only new files). Partial sets are documented to work (a patch pack's install notes), so this is a confirmation.
3. Sync T-8 + S-1 and play the same pattern numbers together.

## Next

- J-6 (chord synth) and P-6 (sampler): need a backup from each to read the pattern files; add a writer
  beside s1-core.js, enable the J6/P6 buttons, one zip each. E-4 has no sequencer.
- s1DECK (`roland/aira/s1deck/`) and s1_2MIDI (`roland/aira/s1-2midi/`): "Planned" pages and menu entries (Ian, 20 Dec 2026); build them next.
- S-1 effects (Ian, 20 Dec 2026): look at adding some reverb and/or delay to the S-1 patterns in a future build. The pattern
  header already holds them (`DELAY_SW`, `DELAY_LEVEL`, `DELAY_TIME`/`DELAY_TEMPO`, `DELAY_FEEDBACK`, `REVERB_TYPE`, `REVERB_LEVEL`,
  `REVERB_TIME`, … see s1-file-format.md); today they come unchanged from the chosen sound. Idea: an "S-1 effects" choice (keep the
  sound's / none / a little reverb / a little delay), checked by ear on Ian's S-1.
- S-1 step editing in the editor; per-pattern sound choice; an AIRA Deck that chains the machines.
