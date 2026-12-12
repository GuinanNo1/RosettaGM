# SEQTRAK status and plan (8 Dec 2026)

Ian doesn't own a SEQTRAK; his friend James does and will test. The feasibility report is the
Claude Doc "SEQTRAK as a RosettaGM target" (project thread, 8 Dec 2026). Summary:

## Findings

- **No user file route.** The SEQTRAK app (iOS, Android, Mac, Windows) backs up and restores projects,
  imports WAVs (44.1 kHz, 16/24-bit, up to 16 s) and installs packs, over USB or Wi-Fi. The USB stick
  port takes firmware only. An app project backup is a UUID folder with `project.xml` and a
  1,101,825-byte `project.bin` whose pattern encoding is not decoded.
- **Live SysEx works** (seqtrak-docs, hardware-verified on OS 2.00): step record on Drum-type drum
  parts (`70`), piano rolls (`25` drum parts, `75` synth parts with local index 0-3), Pattern Select
  (`30 5p 0F`, needs Pattern Select Mode `30 40 79` = 1 for patterns 4-6), pattern lengths, 16 scenes
  (`71`), tempo, Project Save (`01 32 00`). Content channel: pulling samples verified; pushing a sound
  with its samples verified; whole-project push not.
- **Sounds.** 2,032 factory AWM2/FM sounds (Bank MSB 63, number = LSB × 128 + program + 1) cover the GM
  instruments by name, so SeqtrakGM starts as a GM → preset map. User samples are possible (`.Y3S`
  layout, loops verified) but a user waveform plays only if all its keybanks share one key range;
  a multisample needs one element per zone, at most 8.
- **Limits for MIDI2Seqtrak.** 11 fixed tracks on fixed channels 1-11 (7 drum, re-typable to synth;
  SYNTH 1, SYNTH 2; DX with 8 FM voices; SAMPLER), 6 patterns per track, 1-128 steps per pattern,
  16 scenes.
- **Traps** (from seqtrak-docs): editing messages act on the current project (read `01 10 15` first);
  `01 31 xx` is defragmentation and `01 34 00` a factory reset; a request is dropped about 1 in 10, so
  retry; pace 2 ms a message.

## Plan

1. **SEQTRAK Probe** (0.1 built, read only): James runs it once and sends the log. It proves the
   connection, the framing and the reply formats on a real unit.
2. **Seqtrak2MIDI**: read every pattern of every track (switching Pattern Select is a write, so this
   needs a small, reversible write or the scenes' pattern choices; decide after the Probe log) and the
   scenes; write a MIDI file with presets mapped to GM.
3. **MIDI2Seqtrak**: write a MIDI file into an empty slot the user picks; re-type drum tracks as
   needed; GM map for sounds; fold into 6 patterns × 16 scenes (reuse the `M2M.fitScenes` idea).
4. Later: GM map tuned by ear (James), offline project files (decode `project.bin`), custom samples.

## What to ask James for

- Now: firmware version; which computer he uses; one app project backup (the UUID folder) plus two
  copies with one change each (an extra kick on step 1; a SYNTH 1 C4 on step 1); one `.Y3S` export.
- Probe: run `yamaha/seqtrak/probe/` in Chrome or Edge with the SEQTRAK app closed; save and send the log.
  Optional: press Listen, turn a sound knob, save again.
- Later: test MIDI2Seqtrak builds on an emptied, backed-up slot; listen to a GM sweep.

Ian's rule for website PRs applies: screenshots light + dark with each PR.
