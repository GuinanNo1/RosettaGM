# EP_GM sound set: status and next steps

Handoff written 4 Dec 2026 (pack version **0.2**); **0.3** on 5 Dec 2026 (decays baked in, Clavinet fixed: see below). Format notes: [ep-file-formats.md](ep-file-formats.md),
"Multisamples and loops".

## What it is

One EP sound per General MIDI program (bank 0, 128 instruments), made from GeneralUser GS by
S. Christian Collins (licence in `pack/EP_GM/LICENSE-GeneralUser-GS.txt`). Tracks2EP uses them for
MIDI 1 and 2 (0.8); MIDI2EP will use them for every MIDI channel.

- Files: `teenage-engineering/ep/pack/EP_GM/inst/NNN Name.wav` (about 89 MB in all since 0.3), listed in
  `teenage-engineering/ep/data/epgm-manifest.json` (`program`, `name`, `root` 60, `multi`, `file`, `regions`,
  `looped`, `seconds`, `source` preset name). The pages fetch them from the site.
- Each WAV is an EP-40 multisample: mono 16-bit 44.1 kHz, its key ranges one after another, the
  TNGE JSON listing them with GeneralUser GS's own sustain loops (Ian, 4 Dec 2026: go back to the
  SoundFont's loop points rather than RhythmInstGM's single long samples).
- Build: `python3 teenage-engineering/ep/tools/make_epgm.py GeneralUser-GS.sf2` (numpy, scipy; reads the SoundFont
  with `ableton/move/tools/sf2.py`). Per preset: the regions that sound at velocity 100, left or mono
  channel, the least attenuated layer per key range, at most 8 ranges; each resampled with its
  tuning baked in so its root is a whole note; looped samples keep attack + loop (short loops,
  such as single waveform cycles, repeated to at least 0.1 s so rounding to whole frames can't
  detune them); one-shots cut at 3 s with a fade; attenuation applied; normalised to -1 dBFS.
  Envelopes, filters and modulators are not carried.
- Check: pitch of every looped region was measured against its root (FFT harmonic match). The
  outliers (Clavinet, Ocarina, Tinkle Bell, Taiko, effects) measure the same in the SoundFont's own
  samples, so they come from the source, not the conversion.

## On other EP models

TE's product page says many EP-1320 sounds are multisamples, and a user-made Medieval set of multisamples with loops in the same layout is said by its maker to play
on the EP-1320, so EP_GM goes to it as it is (unconfirmed: nobody here has one). The EP-133 has none (its OS 2.0.5 sound files have
no `sample.mode`), so for it the writer plays one region (the one nearest the middle of the part's notes), its
loop written out to the part's longest note (8 s at most), and moves the notes to that region's
root. Ian checked (4 Dec 2026): the EP-133 has no sample loops.

## Next steps

1. Done: `EP_GM demo` (`node teenage-engineering/ep/tests/epgm_demo.mjs out.ppak`: piano run, held strings, organ,
   pad, single-cycle Synth Bass 1) on Ian's EP-40, 4 Dec 2026: "plays perfectly. Sounds very good".
2. Next: Tracks2EP's I Feel Love with MIDI 1/2 on EP_GM.
3. Pack page `teenage-engineering/ep/pack/` (0.1, 4 Dec 2026; General MIDI Packs menu): lists, previews, single WAVs and a zip of everything, and a starter project (.ppak) builder, the route known to keep the multisamples. Checked by Ian on his EP-40 (4 Dec 2026): a single EP_GM WAV dropped onto a sound slot in TE's EP sample tool keeps its key ranges and loops (049 Strings: "perfect"), and the starter .ppak is "all good".
4. Done in Tracks2EP 0.9: looped synth renders (one-range multisamples) for the EP-40 and EP-1320.

## Full EP-40 backup (4 Dec 2026, Ian asked)

**5 Dec 2026 (pack page 0.4):** Ian removed the nine example projects. The pack page now builds the backup
with nine empty projects (`buildBackup({ empty: true })`). His own copy (project files,
`teenage-engineering/ep/EP_GM full backup EP-40.pak` plus its pad maps PDF) has two of his EP projects, made with MIDI2EP
on EP_GM sounds: P01 Clair de Lune, P02 Wii Shop, P03-P09 empty. Built with
`node teenage-engineering/ep/tools/make_epgm_backup.mjs out.pak --ppak "clairdelune EP-40.ppak::Clair de Lune" --ppak "wii-shop EP-40.ppak::Wii Shop"`
(`ppakProject`: each pad moved to the backup's slot for its EP_GM sound, its trim set to that WAV's
length; everything else byte for byte). Ian chose to keep both songs off the site (Wii Shop is
Nintendo's music); he'll supply new projects for a later version. The text below is the earlier state.

The pack page builds it in the browser without songs (0.3: starter layouts in P01-P09), and `node teenage-engineering/ep/tools/make_epgm_backup.mjs "EP_GM full backup EP-40.pak" [songs folder]`
(no folder: starter layouts; also writes the nine pad maps as a PDF) writes the same file; both use `js/epgm-backup.js`. It is an EP-40 system backup
(`.pak`, `pak_type` "user") holding only EP_GM: GM programs 1-128 in sound slots 001-128
("001 Grand Piano" ... "128 Gunshot") and the eight drum kits, all 16 sounds each, in slots 129-256
(Std 129-144, Room 145-160, Power 161-176, Elec 177-192, 808 193-208, Jazz 209-224, Brush 225-240,
Orch 241-256). About 102 MB of WAVs (63 MB before 0.3), inside the EP-40's sample memory (Ian's factory backup holds
90 MB). Every project's pads point at those slots. With a songs folder, P01-P09 are its first nine
MIDI files (by name) converted by MIDI2EP. The delivered backup uses the nine GIO-1 songs (Ian's
M-Vave FM-1 firmware; MIDI files and `GIO-1-songs.md` in `CircuitGM-testdata/midi/GIO/` on his Mac.
**Private (Ian, 5 Dec 2026): never commit them or put them on the site**): they carry no program changes, so `GIO_SOUNDS` picks EP_GM programs from each
song's GIO-1 voices (bass Analog = 039 Synth Bass 1; pad Saws 091, Strings 049, Choir 053; lead
Odyssey 082, Mini 081, Synthi 085, Theremin 086, Robot 087, FM Lead 084) and the 808 kit. Each song's
form plays once in song mode (8-bar scenes). Without a songs folder, P01-P09 are starter layouts
(band, orchestra, all eight kits, keys, guitars and basses, synths, world, one empty). Some kits share identical samples (the 808 kit borrows Std sounds,
as in GeneralUser GS), so their pads point at the first copy.

Restoring a `.pak` replaces every user sound and project on the device: back up first. Not yet
tested on the hardware.

## 0.3: decays and broken layers (5 Dec 2026, after Ian's EP-40 test of the full backup)

- Pianos 1-6, harpsichord and other decaying instruments sustained forever: 0.2 kept GeneralUser's
  loops but not its volume envelopes. The EP stores only attack and release per sound, so
  `make_epgm.py` now bakes the decay into the samples (DECAY_CAP 2.5 s plus a 0.3 s fade, at most 5
  key ranges for those instruments; Ian chose this over longer decays to keep the full backup
  inside the EP-40's memory). 49 instruments are affected; strings and pads are unchanged.
- 008 Clavinet: keys 44-74 and 78-84 used GeneralUser's second Clavinet layer, whose loops sit in
  the first frames of the sample (a blip, then a near-silent buzz). On the EP the sound showed its
  name but didn't play in key mode and seemed to jam the playback engine. Such degenerate zones are
  now skipped; leading silence is trimmed; key ranges never overlap.
- 017 Drawbar Organ played after a power cycle (the Clavinet had stuck the engine), but on release
  a snippet of the next key range was heard: **the EP plays on past a region's loop end on
  release**, and 0.2's regions ended 0.05 s of unfaded sample after the loop. Each looped region now
  ends with its loop played on and faded over RELEASE_TAIL (0.2 s), and every region with 20 ms of
  silence; envelope.release is 15, as TE's own looped multisamples (hammond, melodica, opti organ),
  instead of 40.

## 0.4: rendered through FluidSynth (5 Dec 2026)

Ian's test of 0.3 (by slot): 05 clicks at the end on high notes, 06 a different sound at high
notes, 07 and 16 decays too long, 12 loud click at the end, 13 attack too soft, 14 sounds like a
marimba, 18 a percussive piano-like sound instead of an organ. An A/B against FluidSynth
(`tools/epgm_ab.py`) showed the cause: building from one raw sample per key range missed
GeneralUser's layers (18 is an organ plus a percussion layer), filters and envelopes, and some
ranges took a sample meant for other keys. 0.4 renders every range through FluidSynth
(`tools/fsrender.py`; `apt install fluidsynth`, `pip install mido`) and loops the settled part of
sustaining sounds (at most 6 ranges; decaying ones at most 5, 2.5 s). The A/B now flags only loop
timing on slow-attack pads and a few effects. About 88 MB of instruments; full backup about 101 MB.

## 0.5 (5 Dec 2026)

Ian on 0.4: much better; pianos duller on high notes, 033 dull, 051 and 061 a bit muffled, 093
warbles low down, 095 poor loop, 114 click at the end, loops generally a little rough.
- Velocity: GeneralUser opens its filters with velocity and the EP turns velocity into level only,
  so each preset renders at the highest velocity that sounds the same zones as velocity 100 (127
  for all but 005 E.Piano 1, whose harder-hit layer starts above 105).
- Key ranges split the instrument's keys (21-108 at most) evenly with the root in the middle, so
  the EP shifts a recording by at most half a range (0.4 used the SoundFont's sample roots, often
  at the bottom of a range, so high notes were shifted up to 13 semitones).
- Loops: 0.5-1 s of whole periods, or whole multiples of the source zone's own loop up to 1.6 s
  (a single-layer sound repeats exactly there), best waveform match, 0.1 s equal-power crossfade.
  Layered and chorused pads (093, 095) have no exact repeat in the render, so some movement at the
  loop point is left; the source's own loops are longer (often 1.5 s or more) and are one sample,
  which is why 0.3's strings looped smoothly.
- Settling time before a loop is capped at 0.8 s. Instruments 95.6 MB; full backup 108.8 MB.
