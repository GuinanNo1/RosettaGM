# SEQTRAK status and plan (8 Dec 2026, probe result and Seqtrak2MIDI 0.1 15 Dec 2026)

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

## First Probe result (James, 14 Dec 2026)

Probe 0.1, Chrome on a Mac, OS 2.00 (`02 00 00 02`), current project slot 2, tempo 102, stopped.
The log stays out of the repo (project files only). 327 requests, 2 unanswered, whole read 3 s.

**Read correctly**

- Identity, firmware, battery, sample memory (11 of 510), sequencer stopped.
- Project list bulk dump: checksum and byte count OK; tempos for all 8 slots (113, 102, 102, 69, 63,
  116, 120, 88). No slot has a name on the machine (the current project name is empty too).
- Project: tempo 102, Pattern Select Mode 0 (patterns 1-3 only), master step 16, swing 128, key 64.
- Every track's type, sound, volume, mute, selected pattern and the six pattern lengths. Sound names
  came back for all AWM/DX parts. Types: KICK 3 (DrumKit), SNARE to HAT 2 1 (Drum), PERC 1 and 2
  re-typed to 2 (Synth), SYNTH 1/2 2, DX 4, SAMPLER 5, all as seqtrak-docs predicts.
- Patterns: SNARE, CLAP, HAT 1, HAT 2 answered every step with 0 data bytes (step record's "empty
  step", so those patterns really are empty, not missed). KICK 5 notes, PERC 1 3, SYNTH 1 21,
  SYNTH 2 8 (pattern 2, chords and 128-step sustains), PERC 2, DX, SAMPLER empty in their selected
  pattern. Off-grid times (KICK at 269, 514 ticks) look like live-recorded notes: the reader keeps
  ticks exactly, so Seqtrak2MIDI must not quantise.
- Scenes: 3 exist (scene n plays pattern n on every track, no scene mutes, length byte 0); 4-16 answer
  with 0 bytes (do not exist), as documented.

**Missed or unclear**

- **Only the selected pattern of each track was read.** DX has 128-step patterns 2 and 3 and SYNTH 1 a
  64-step pattern 2, so there is unread content. No read-only route to an unselected pattern is known;
  reading them needs `Pattern Select` writes (`30 5p 0F`), then putting the selection back.
- **KICK is a DrumKit.** Its notes read as 63 and 61 (D#3, C#3 in Yamaha naming): these pick kit
  elements, not pitches. The note-to-element mapping is not documented (guess: 60-66 = keys 1-7). The
  kit's sound shows as number 0 with no name because a kit has one sound per element (bank MSB
  32 + part; `18 00 00`/`02` read the current element, chosen by `01 1p 3D`, which is a write).
- SAMPLER: `01 1A 33` and `01 1A 35` got no reply (the 2 unanswered requests). Expected: the sampler
  has elements (bank MSB 62), not a sound number. Its element names are not read yet.
- Pattern bar lengths (`30 5p 10`-`15`), scene solo/play mode and the drum parts' micro timing and
  retrigger (only on Drum-type steps) are not used yet; none were needed here.
- The Listen step was not run (no incoming notes in the log).

## Second Probe log: Listen test (James, 15 Dec 2026)

Same project (slot 2), Probe 0.1 with Listen on (log in project files `seqtrak/probe-logs/`).

- **DrumKit keys confirmed:** on KICK (DrumKit), keys 1-7 send notes **60-66** on channel 1, each preceded by
  `01 10 3D nn` (DrumKitCurrentElement, nn = 0-6) and followed by `01 10 2C nn`. So a kit track's note n
  plays element n − 60. Which drum each element is still needs the kit's element names (`18 00 02`, not
  read yet; the unit sends only the element number when a key is pressed).
- Selecting SNARE (`01 10 27 01`) and pressing a key sent note 60 on channel 2: a Drum-type track plays
  from note 60. Later key presses went back to KICK (`01 10 27 00`).
- KICK's pattern gained a note: element 0 (note 60) at time **1200**, gate 120 (step 11, exactly on the
  step boundary, not +60). If James entered it with a step button, front-panel notes on a kit track count
  from the step start, which supports Seqtrak2MIDI's per-pattern guess. Ask him how he added it.
- This was the Probe, not Seqtrak2MIDI: the Seqtrak2MIDI test (below) is still to do.

## Seqtrak2MIDI 0.1 (built 15 Dec 2026, not yet run on a SEQTRAK)

Page `yamaha/seqtrak/seqtrak2midi/`; core `js/s2m-core.js` (Link, `readProject`, `buildSong`, GM choices),
page script `js/s2m-app.js`, MIDI writer `novation/circuit/js/midiwrite.js`. Tests: `tests/s2m_check.mjs`
(core vs the fake, and a Probe log if given), `tests/s2m_page_check.mjs` (page, screenshots).

- **Writes:** only Pattern Select, guarded by `isPatternSelect()` in `stk-sysex.js` next to `isReadOnly()`.
  Each selection is read back before its pattern is read; every moved track is restored in a `finally`
  and a failure to restore is shown to the user. Pattern Select Mode is never written: in mode 0 only
  patterns 1-3 are read and a scene that plays 4-6 gets a warning.
- **Times:** step-record notes are `step*120 + 60 + micro`. Piano-roll times are read from the step
  centre (seqtrak-docs), except a pattern whose notes all sit on multiples of 120, read from the step start
  (James's SYNTH 2 holds notes at 0 with a gate of exactly 128 steps). **Open:** confirm which origin the
  synth roll uses; a James test with a note entered on step 1 from the front panel settles it.
- **Channels:** GM mode puts Drum-type tracks on 10 (note from the sound name, then its category), DX on 12,
  others on their track number with a GM program from name/category (`SYNTH_WORDS`, `SYNTH_CATEGORY`).
  DrumKit tracks keep their own channel and raw keys until the key mapping is known. SEQTRAK mode keeps
  channels 1-11 and raw notes.
- **Not done:** swing, pattern bar lengths, track-level mute (notes kept, track name says "muted"),
  sampler element names, scene length byte (always 0 so far).

**Ask James (forward as is):**

1. Close the SEQTRAK app. Load a project that uses more than one pattern on some tracks and has scenes.
2. Open https://guinanno1.github.io/RosettaGM/yamaha/seqtrak/seqtrak2midi/ in Chrome, press **Find the SEQTRAK**,
   then **Read the SEQTRAK**. Leave the SEQTRAK alone until it says Done.
3. Check the SEQTRAK is on the same patterns as before.
4. Press **Save MIDI file** and **Save log file**, and send both, with a word on whether the MIDI file
   plays like the project (in GarageBand or any DAW).

## Next step (proposed 15 Dec 2026, done as Seqtrak2MIDI 0.1 above)

**Seqtrak2MIDI 0.1**, built on the Probe's reader:

1. Read as now, then for each track with more than one used pattern: select pattern 2 and 3
   (`30 5p 0F`), read it back to confirm, read the events, and finally restore the original selection
   (read back again). These are the only writes; they change no content. Refuse if the sequencer is
   playing. Patterns 4-6 need Pattern Select Mode 1 (another write, restored after): add only if a
   project uses them.
2. Song order: one MIDI section per existing scene, scene n's pattern per track, each section as long
   as its longest pattern; no scenes = selected patterns looped once. Keep ticks (120 a step, origin at
   step centre: a note on step s sits at `s*120 + 60`).
3. MIDI channels follow the tracks (1-11). Drum and DrumKit tracks go to channel 10 with GM notes
   picked from the sound name (Drum) or the kit element (DrumKit, once the mapping is known); synth
   tracks get a GM program from the preset's category (map in `data/seqtrak-presets.json`).
4. Test against `tests/fake-seqtrak.js` fed with this log's replies, then James.

**Ask James (simple, uses the live Probe page as it is):**

1. Close the SEQTRAK app. Open the SEQTRAK Probe page in Chrome, press **Find the SEQTRAK**, then **Read the SEQTRAK**.
2. Press **Listen to the SEQTRAK**. Select the KICK track and press the seven keys of the kit one at a
   time, left to right. Then do the same on the SNARE track.
3. Press **Save log file** and send the file.

That gives the DrumKit key-to-note mapping and confirms that the keys send MIDI notes.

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
