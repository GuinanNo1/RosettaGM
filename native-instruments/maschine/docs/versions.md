# MaschineGM tool versions

Each tool page shows its version next to its status badge. Maschine2MIDI takes its badge from
`VERSION` in `js/maschine2midi.js`; bump it, the badge text in `maschine2midi/index.html`, the card on
`native-instruments/maschine/index.html` and the page's `?v=` cache tags with each change. The reader
(`js/mxprj.js`) has its own `VERSION`.

| Tool | Current | Shown as |
|---|---|---|
| Maschine2MIDI | 0.3.4 | For testing · v0.3.4 |
| MIDI2Maschine | 0.9.1 | For testing · v0.9.1 |
| Circuit2Maschine | 0.7.0 | For testing · v0.7.0 |
| EP2Maschine | 0.2.3 | For testing · v0.2.3 |
| Move2Maschine | 0.2.3 | For testing · v0.2.3 |
| mxprj.js reader | 0.2.3 | (not shown) |
| MaschineGM pack | 0.2 | For testing · v0.2 (pack page, overview card) |

## Circuit2Maschine 0.7.0 (2 Jan 2027)

- New choice under "Check the tracks": TraxVST plug-in. One `.mxprj`, no zip: the notes are in Maschine's Patterns and Scenes, and one TraxVST, which holds a copy of the project's patches and samples,
  plays them. Maschine's own Samplers stay the default and are unchanged. Needs TraxVST 0.5.1. Not tried on a Maschine+ yet. `docs/traxvst-mode-handoff.md`.

## Circuit2Maschine 0.6.6 (29 Dec 2026)

- Renders of Circuit Tracks patches with the Bit Reducer as filter drive use TracksDECK 0.39.4's, which follows a recording of the hardware. The rest is unchanged.

## Circuit2Maschine 0.6.5 (26 Dec 2026)

- Renders of Circuit Tracks phaser patches use TracksDECK 0.39.2's phaser, measured from the hardware. The rest is unchanged.

## MIDI2Maschine 0.9.1, Circuit2Maschine 0.6.4, EP2Maschine 0.2.3, Move2Maschine 0.2.3 (24 Dec 2026)

- Page text and the read-me in the download only (docs sweep): Song view already plays the scenes in number order
  (true since Template 5, 17 Dec); Circuit2Maschine links the v0.2 sound pack. The projects are unchanged.

## Maschine2MIDI 0.3.4, reader 0.2.3 (24 Dec 2026)

- Fixed lost notes, all in the reader (`js/mxprj.js`); the projects our converters write were right. The first
  note in a Maschine 3 project was dropped, in Maschine 2 projects that note was always put at the start of its
  pattern (from the layout, not checked on a save), and a note was dropped when its position or length in ticks
  happened to equal the next object id. See "Reading traps" in `maschine-file-format.md`.
- Test: `node native-instruments/maschine/tests/mxprj_notes.mjs` writes random notes into both templates and
  wants every one back.

## MIDI2Maschine 0.9 (24 Dec 2026)

- Bars follow the time signature most of the song is in, not the first one in the file (Ian's Wii Shop: 3/4 + 3/4 + 2/4, then 4/4); a note says so, and another says when the meter changes later in the song. See `docs/meter-handoff.md`. The project's time signature is the main one too.

## Maschine2MIDI 0.3.3, MIDI2Maschine 0.8.2, Circuit2Maschine 0.6.3, EP2Maschine 0.2.2, Move2Maschine 0.2.2 (24 Dec 2026)

- Load step and help, see `docs/load-step-handoff.md`: a file dropped anywhere on the page loads, a wrong kind of file gets a message with links, the load box shrinks to one line after a load, long help is behind i buttons. The conversion is unchanged. The clipped-audio note stays (Ian).

## Circuit2Maschine 0.6.1 (18 Dec 2026)

- Group faders at -13 dB (`GROUP_DB`), measured on Ian's Maschine+ with `tools/mplus_levels.py`: Voodoo People's
  groups at 0 dB summed to +11 dBFS peaks and -3.7 dBFS RMS in its loudest scene, so the master Limiter squashed
  the mix. The fader floats are `plan.groups[].fader` (found with `tools/mplus_faders.py`); the shared writer
  writes them only when the spec has `fader`, so the other converters' output is unchanged.

## MIDI2Maschine 0.8.1, Circuit2Maschine 0.6.2, EP2Maschine 0.2.1, Move2Maschine 0.2.1 (19 Dec 2026)

- Projects opened with Note Repeat on and Loop (Restart) on (Ian). Found from Ian's saves of a MIDI2Maschine 0.8
  project (original, Note Repeat off, Loop off): Loop is archive row 48 of Template 5, the row before the loop
  doubles; Note Repeat is the 367th row from the end in Template 5 and Template 3. Both switched off in
  `data/c2m-template.mxprj` and `data/m2m-template.mxprj` (and Template 3's row 71, the old Template 4 lock row)
  by `tools/switch_off_repeat_loop.py`, in place and the same length ("00 01 00 01 00 00 00 00": value as a 1-byte
  zero), so the plans are unchanged. The loop length is still written; Loop is just off. Not yet confirmed on the
  Maschine+.

## MIDI2Maschine 0.8 (19 Dec 2026)

- "Put the samples the project needs into the download" is shown in both modes (step 4) and ticked by default;
  untick it when the MaschineGM pack is already on the Maschine (Ian). Without a pack chosen, the download asks
  for the pack zip (or the untick).
- Same zip layout as the other x2Maschine converters (Ian): `Projects/<name>.mxprj` and
  `Projects/<name> Samples/` with the WAVs of the MaschineGM sounds used (no `.mxsnd`), and the project's zones
  point there (`buildProject(..., { withSamples })`). Unticked: just the `.mxprj`, pointing at
  `Sounds/<sound> Samples/` as before (byte-identical to 0.7).
- Page and read-me say to copy the `.mxprj` file and the Samples folder, not the `Projects` folder itself, into
  `Native Instruments/Maschine 3/Projects/`.
- Previews stay on EP_GM (Ian), but the drum samples now follow the kit picked in Advanced (`kit` on the preview
  track, the EP_GM kit's `gs_program`); before, every kit previewed as Standard.

## MIDI2Maschine 0.7, Circuit2Maschine 0.6, EP2Maschine 0.2, Move2Maschine 0.2 (17 Dec 2026)

- Template 5 (`data/c2m-template.mxprj`, made on Ian's Maschine+ through MCP, see `maschine-plus-lab.md`): a
  Limiter on the master (Transparent, 0 dB, 1 ms, -0.3 dB) and 16 timeline sections (section n plays scene n),
  so scenes chain into the song; the loop is on and set to the song's length, so the empty sections after it
  don't play. Send-effect Mix offsets moved to 497024 / 502660. MIDI2Maschine's Simple mode (Template 3, one
  long pattern) is unchanged: no Limiter there yet.

## MIDI2Maschine 0.6, Move2Maschine 0.1.6, reader 0.2.2 (13 Dec 2026)

- The project opens in the song's (or Set's) time signature instead of 4/4: numerator 1-16, denominator 2, 4,
  8 or 16, written in place after the tempo (format notes, "Time signature"). 4/4 output is byte-identical to
  0.5.1. `mxprj.js` returns `timeSig`.

## MIDI2Maschine 0.5.1 (12 Dec 2026)

- Ian: Advanced splits by default at 16 bars (labels read "16 bars of 4/4", the song's meter); "One long pattern"
  is the last option; Simple never splits. The Pattern length control moved to the top of step 3.

## MIDI2Maschine 0.5 (12 Dec 2026)

- Advanced: Pattern length. "One long pattern" (the default, and Simple) is unchanged (byte for byte). 1, 2, 4,
  8, 16 or 32 bars of the song's meter cut the song on Template 4 (`data/c2m-template.mxprj`, shared with
  Circuit2Maschine): section n = Pattern n of each group, in Scene n; a group with no notes there leaves the
  slot empty. More than 16 sections picks the next longer length (warned); past 16 x 32 bars the rest is cut.
  1,024 notes per pattern. Notes are cut at the section end. Arranger not written (play scenes in Ideas view).
- Song grid (as Circuit2Maschine's) replaces the mute buttons: groups x sections, cell mutes, group mutes,
  solo, play from a column. Test: `node native-instruments/maschine/tests/m2ms_sections.mjs [song.mid|-] [bars] [out]`.

## Move2Maschine 0.1.5 (9 Dec 2026)

- Projects open at 1.1.1: Template 4 saved its playhead (int 0x280dbd right after the project name); Ian's
  save stopped at 1.1.1 wrote 0. Fixed in the shared `data/c2m-template.mxprj` (same length, plan unchanged).

## Move2Maschine 0.1.4 (9 Dec 2026)

- Ian (test 5): GLUE still distorts in the Maschine+ output stage; about -7 dB on his mixer was right. Stopgap:
  every group 7 dB lower (`HEADROOM_DB` -13). Ian is testing levels via the page; see `maschine-status.md`.

## Move2Maschine 0.1.3 (9 Dec 2026)

- Ian (test 3): GLUE still distorted, meters at 0 dB, much better with the Reverb/Delay returns down. The zone
  gain row (zone + 52) evidently does nothing, so the drum samples still played at full level:
  - Pad and Sampler levels are now baked into the sample files (`pcmSample(bytes, db)`: every sample written as
    24-bit PCM WAV, AIFFs too, named .wav); the zone gain row is left at the template's value.
  - Send effects at Mix 100% (`FX_MIX`, Ian's choice from EP2Maschine; the template's 50% re-added the dry
    sound) and sends 12 dB lower (`SEND_TRIM_DB`), which keeps the wet level of the first 0.1.3 build.
- Ian (GO, test 3): group D (Drift lead -> MaschineGM 081) far too loud. Its Move track sits at +5.1 dB to lift a
  soft Drift patch; MaschineGM samples are near full scale. Track volumes are now capped at 0 dB, and Drift/
  Wavetable tracks played by MaschineGM go 6 dB further down (`SYNTH_GM_DB`). Velocities are carried 1:1 (D is
  mostly 73), so velocity wasn't the cause.

## Move2Maschine 0.1.2 (8 Dec 2026)

- Template 4 now opens on Scene 1 (template from the Circuit2Maschine 0.5.1 branch, PR 56).
- Ian (test 2): GLUE still very distorted with low mixer levels, GO close but hot. Two fixes:
  - Headroom: the Move ends in a master limiter and the Maschine+ doesn't, so every group's sound volume
    starts 6 dB below the Move's track level (`HEADROOM_DB`, `opts.headroom`).
  - Samples: GLUE's kick, snare and two chord samples are 32-bit float, 96 kHz WAVs (Move resamples).
    `pcmSample` saves float and WAVE_FORMAT_EXTENSIBLE WAVs as plain 24-bit PCM (same rate and frames).
    Whether the Maschine+ misreads float WAVs is unconfirmed: GLUE is the test.

## Move2Maschine 0.1.1 (8 Dec 2026)

- Levels (Ian: GLUE and GO played far too loud on the Maschine+ and distorted). 0.1 left every sound and zone at
  0 dB, but Move pads sit at -12 dB with their own gains and tracks have their own volumes. Now each group's
  sound volume follows the track volume (Set mixer + the rack chain), and each zone's gain follows its pad's
  Volume + Voice_Gain + chain volume (a Sampler's Volume + Gain; an audio clip's gain), on the Aux curve
  (0.75 = 0 dB). `tools/add_c2m_levels.py` adds the offsets to `data/c2m-plan.json` (per group `volume`, `gain`
  [16]): the sound's level row 725 rows before its first zone and each zone's +52 float row. Both rows are 0.75
  in Template 4; that they are volume and zone gain is a guess for the hardware test. `fillProject` writes them
  only when the spec has them, so Circuit2Maschine, EP2Maschine and MIDI2Maschine output is unchanged.

## Move2Maschine 0.1 (8 Dec 2026)

- First page: an Ableton Move Set (.ablbundle) in, a Maschine+ project out (zip with `Projects/<name>.mxprj` and the
  Set's samples it plays). Move track 1-4 -> group A-D, clip slot n -> pattern n, scene n -> Scene n, on
  Circuit2Maschine's Template 4. Drum kits and Samplers play the Set's samples; MoveGM presets, Drift and
  Wavetable play MaschineGM sounds; Reverb/Delay inserts set Aux 1/2. Design: `docs/move2maschine-design.md`.

## EP2Maschine 0.1.3 (9 Dec 2026)

- Ian on 0.1.2's Voodoo People: levels still about 10% high; reverb and delay too subtle until he set both effects'
  Mix to 100% on the Maschine+. His save with Mix 100% showed the Mix floats (Plate Reverb plug-in row + 13, Beat
  Delay + 35; template offsets 497027 and 502663, each float twice). EP2Maschine now sets both to 1.0 in its copy of
  Template 4 (the shared template and the other converters are unchanged), and groups sit at -7 dB. Sends as 0.1.2.

## EP2Maschine 0.1.2 (8 Dec 2026)

- Ian on 0.1.1's Voodoo People (v0.8): a bit too loud now, and only a small change in the reverb; wants at least 50%
  more. Sends are now 0.75 x (2 x amount)^(1/3.5) (twice the amplitude, about +6 dB; amount 0.5 and up = 0 dB), and
  each group's sound volume is set to -6 dB (0.615) where the plan has the volume row (Move2Maschine 0.1.1's
  `tools/add_c2m_levels.py`; until that is merged the volume isn't written).

## EP2Maschine 0.1.1 (8 Dec 2026)

- Preview fix (Ian, VOODOO PEOPLE v0.8): one-shot pads played at most 4 s in the page preview, so the 6.4 s
  "pr voodoo guitar loop2" stopped part way. They now play their whole sample (up to 60 s). The project itself
  was already right: drum groups use the Sampler's One Shot type, which plays the whole sample.
- Reverb/delay sends (Ian: VOODOO PEOPLE v0.8 played well on the Maschine+ but had no audible reverb): 0.1 squared
  the EP's FX fader before the Aux curve, so EP amounts of 0.13-0.23 became Aux levels of 0.23-0.32 (20-30 dB
  down). The fader now maps like a Circuit send: Aux = 0.75 x amount^(1/3.5) (1 = 0 dB, 0.5 about -6 dB), giving
  0.41-0.49 for that project. EP groups with FX amount 0 stay dry, and an EP has one master effect, so a project
  with the reverb gets no delay.

## EP2Maschine 0.1 (8 Dec 2026)

- First page: an EP `.ppak` in, a Maschine+ project out (zip with `Projects/<name>.mxprj` and the EP samples it plays).
  Each EP group's hit pads become a kit group (GM drum keys), each pitched pad a group; EP patterns and scenes keep
  their numbers (Template 4). EP_GM sounds play MaschineGM instruments and kits. Design: `docs/ep2maschine-design.md`.

## MaschineGM pack 0.2 and MIDI2Maschine 0.3 (8 Dec 2026)

- Pack v0.2 (release `maschinegm-v0.2`, `MaschineGM-v0.2.zip`, 309 MB): the 128 instruments as in v0.1, and 8
  drum kits instead of v0.1's single GM Drum Kit: GM Kit 001 Standard, 009 Room, 017 Power, 025 Electronic,
  026 TR-808, 033 Jazz, 041 Brush, 049 Orchestra (1-based GS kit numbers; GeneralUser GS bank 128). Each is a
  16-zone Sampler on notes 36-51, built by `tools/make_mgm_sound.py kits`; zones in `data/mgm-kits.json`.
  GM Kit 001 Standard has v0.1's GM Drum Kit samples; `data/mgm-zones.json` "0" now names it.
- `teenage-engineering/ep/tools/fsrender.py` now sends the program change on the drum channel too, so `drum_zones(kit=…)`
  renders the chosen kit (it always rendered Standard before).
- MIDI2Maschine 0.3: Advanced mode's sound picker lists the drum kits (first for channel 10), Standard by
  default. `tools/midi2maschine.py` takes the kit number as a fifth argument; tests/m2ms_check.mjs output
  unchanged in form, and the TR-808 choice matches the Python tool byte for byte.

## Circuit2Maschine 0.5.3 (9 Dec 2026)

- Plate Reverb and Beat Delay Mix 100% in the projects (were 50%; Ian agreed 100% is right for send effects), and
  the Aux send levels 6 dB lower to make up for it. Written by Circuit2Maschine only (`FX_MIX`); the shared template
  is unchanged, so Move2Maschine is not affected. After test 4d ("a bit overdone") the sends are
  10% lower again (`SEND_TRIM` 0.9 on the level).

## Circuit2Maschine 0.5.2 (9 Dec 2026)

- Levels from Ian's test 4b: synth renders 2 dB lower again (RENDER_TRIM_DB -12, peaks about -13 dBFS), and the
  pack's own samples written 15% quieter (`scaleWav`, 16/24-bit PCM). When group volume lands in the plan (PR 63),
  this can move to the group volume instead.

## Circuit2Maschine 0.5.1 (9 Dec 2026)

- Synth renders 10 dB lower (peaks about -11 dBFS, held notes at most LOUD_RMS - 10): Ian's test 4 had the
  rendered synths overdriven on all three songs (the Maschine has no master limiter); samples were fine.
- Projects open on Scene 1: Template 4's selected-scene pointer (row after the last scene, `01 95 <scene>`)
  pointed at Scene 16, the last one Ian made. Fixed in `data/c2m-template.mxprj` (make_c2m_plan.py), so
  EP2Maschine and Move2Maschine, which share the template, get it too.

## Circuit2Maschine 0.5 (8 Dec 2026)

- Circuit Tracks synths rendered from their own patches when you build (Ian's request): TracksDECK's engine via
  Circuit2Circuit's renderJobs (ensemble mono mix, 48 kHz), one render per note played or per few neighbouring
  notes (Tracks2EP's windowRoots) up to 16, as key blocks split at the midpoints between roots and spread over
  the Sampler's 16 zones. Sustaining patches render until their envelope settles and get Tracks2EP's sustain loop
  (`sustainLoop`, now shared from `teenage-engineering/ep/js/sources/tracks.js`); loudness capped as Tracks2EP (LOUD_RMS). Mono
  and Auto-Glide patches play one note at a time. Renders go in the project's samples folder as `R<n> <patch> <note>.wav`.
- Advanced: a synth can still play a MaschineGM sound instead. The preview plays the MaschineGM stand-in.

## Circuit2Maschine 0.4.1 (8 Dec 2026)

- Note Repeat lock off: Template 4 was saved with the lock on, and the projects opened with it on (Ian's
  tests 3 and 3b). His "lock off" save showed the lock is header row 71 (`00 01 01 01 01 00 00 00` on,
  `00 00 00 01 01 00 00` off); the prepared template now has it off. Row 59 is reset to C2M Base's value too.

## Circuit2Maschine 0.4 (8 Dec 2026)

- Built on Template 4 (Ian's "C2M Template 4"): Circuit scene n is Maschine Scene n; each track's chain in a
  scene is a Maschine pattern, a single Circuit pattern n in slot n and chains ("1-3") in slots 9-16, named
  after it. Muted cells leave the scene slot empty.
- Reverb and delay sends set each group's Aux 1 / Aux 2 levels, going to the template's Plate Reverb (group A
  pad 15) and Beat Delay (pad 16).
- Writer (`m2ms-core.js` fillProject) takes plan version 2 (patterns, scenes, Aux floats); MIDI2Maschine's
  output is unchanged (checked byte for byte with tests/m2ms_check.mjs).

## Circuit2Maschine 0.3 (8 Dec 2026)

- Song preview as a grid (Ian: preview with patterns and mutes): one column per Circuit scene in play order,
  headed by its Circuit scene number and start bar (click to play from there); one row per group with a mute
  dot and S (solo); cells show the track's pattern or chain ("1-3"), numbered as on the Circuit, blank where
  the scene mutes the track, grey where it plays nothing. Clicking a cell mutes that track in that scene, in
  the preview and the project (`arrange` opts.cellMutes). The column playing is outlined.

## Circuit2Maschine 0.2 (8 Dec 2026)

- Circuit Tracks packs: Synth 1, Synth 2, MIDI 1, MIDI 2, Drum 1-4 -> groups A-H. Synth and MIDI tracks
  play a MaschineGM sound (TracksGM patch number, else a guess from the patch name; MIDI tracks 001 Grand
  Piano; Advanced picks), drum tracks their samples as Rhythm tracks do. The page lists the MaschineGM
  sounds the project needs; previews play them through the EP_GM samples.

## Circuit2Maschine 0.1 (8 Dec 2026)

- First page: a Circuit Rhythm pack in, a Maschine+ project out (zip with `Projects/<name>.mxprj` and the
  samples it plays in `Projects/<name> Samples/`). Track 1-8 -> group A-H, samples as the 16 zones of pad 1's
  Sampler, the scene chain as one pattern per group. Advanced: scene order, keyboard layout per sample.
  Core `js/c2ms-core.js` (writes through `m2ms-core.js` `fillProject`); test `tests/c2ms_build.mjs`.
  Design: `docs/circuit2maschine-design.md`.

## MIDI2Maschine 0.2.1 (8 Dec 2026)

- Each group's sound gets its own name: the byte map gave each group's name to the next group's sound
  (group H kept "001 Grand Piano"). Fixed in `data/m2m-plan.json`, `tools/make_m2m_plan.py` and
  `tools/midi2maschine.py`. The writer is now `fillProject`, shared with Circuit2Maschine.

## MIDI2Maschine 0.2 (8 Dec 2026)

- Simple/Advanced switch. Advanced picks each part's MaschineGM sound and can put the sounds the
  project needs into the zip, taken from the user's copy of the pack (its zip or its Sounds folder).
- ▶ per part plays its pattern on its own; step 3 previews the whole song (EP_GM samples, the same
  GeneralUser GS sounds), with a position bar to click and a mute per part. A muted part gets no
  notes in the project.

## MIDI2Maschine 0.1 (8 Dec 2026)

- First page: a MIDI file in, a Maschine+ project (zip with `Projects/<name>.mxprj`) out. Up to 8 MIDI
  channels go to groups A to H: drums (channel 10) to group A on the GM Drum Kit, the rest busiest
  first. Each group's notes go in its Pattern 1 (Template 3: about 6,000 notes per group). Each part
  plays a MaschineGM sound, chosen from its GM program or picked on the page.
- Writer `js/m2ms-core.js` fills `data/m2m-template.mxprj` through `data/m2m-plan.json`
  (`tools/make_m2m_plan.py`); `tests/m2ms_check.mjs` checks it byte for byte against
  `tools/midi2maschine.py`, whose output passed on the Maschine+ (test 4e).

## Maschine2MIDI 0.3.2 (7 Dec 2026)
Step 2's ▶ buttons play one note (Ian): the Maschine ▶ plays the sound's sample as it is, the GM ▶ one
note of the GM pick (the sound's first note in the song, or C3), so the two can be compared. Audio
starts inside the click (Safari), and a sample that can't be played says why under the table
(errors went to step 4 before, out of sight).

## Maschine2MIDI 0.3.1, reader 0.2.1 (7 Dec 2026)
Fix (Ian: the piano in "bouncy ska" played only part of its sequence): Maschine 2.1 saves (archive
version 10) write a pattern's length row without the leading 0, so every pattern read as length 0 and
each scene was cut to one bar. The reader now reads that row too (bouncy ska, Untitled, spookster,
projected, demo, choir of doom). If a length is still missing, the converter uses the last note's
bar instead of cutting.

## Maschine2MIDI 0.3 (7 Dec 2026)
Sound-by-sound previews in step 2 (Ian): ▶ by the sound plays its part (first four bars in the song)
with its Maschine sample, ▶ by the GM pick plays it with the EP_GM sample. A project holds only sample
names, so the user adds the samples folder (or the library folder); files are matched by name. A
multi-zone sound plays its first sample; plug-in sounds have nothing to play.
Step 1 also takes the folder made by Save Project with Samples (dropped, or chosen with the folder
button) or a zip of it: the first .mxprj is the project, its WAV/AIFF files the samples.

## Maschine2MIDI 0.2 (7 Dec 2026)
Reads Maschine 3 saves (Maschine+ on 3.7.1): the extra byte in each note, automation events inside
note lists, and "no position" pointers. The summary says when a project was last saved by Maschine 3.
One-shot sounds whose names say what they are ("Lead …", "Drone …", "Guitar …") now become
instruments rather than drums. Results on the older projects are unchanged.
New step 3, "Check the song" (Ian, 7 Dec): a grid of sections × MIDI tracks, cells numbered with the
Maschine pattern; click a cell to mute a track in one section, a dot to mute it everywhere, S to solo,
a column number to play from there. Mutes apply to the MIDI file too. The preview (`js/m2mid/preview.js`)
plays the EP_GM sound set's General MIDI samples (`teenage-engineering/ep/js/e2m/player.js` now exports `playNote`).

## Maschine2MIDI 0.1 (6 Dec 2026)
First version. Reads groups, sounds (names, samples, plug-ins), patterns (notes) and scenes from a
Maschine 2 `.mxprj`; writes scenes in order (or every pattern, row by row) with a marker per section.
Drums go to one channel 10 track per group with GM notes guessed from sound names; Battery kits keep
their own notes; other sounds get a track each and a GM program guessed from names. Picks can be
changed on the page. Tested on 21 of Ian's projects (Maschine 2.1 to 2.17), MIDI round trip exact.

## MIDI2Maschine 0.3.1 (10 Dec 2026)

- Shared MIDI reader fix from MIDI2Circuit 0.19 (Ian's SMF.mid): regions whose notes all sit on one instant (exported with zero deltas) are left out and named in the warnings; before, their notes piled up on one step of the channel's group.

## MIDI2Maschine 0.4 (12 Dec 2026)

- The pattern length follows the song's time signature: it ends on one of the song's own bar lines (12/8: bars of 6 beats), so it loops cleanly; before, it was rounded up to bars of 4/4. The page shows the length in the song's bars, and a warning says to set the project's time signature in Maschine (the template opens in 4/4). `tools/midi2maschine.py` does the same, so `tests/m2ms_check.mjs` still compares byte for byte.
