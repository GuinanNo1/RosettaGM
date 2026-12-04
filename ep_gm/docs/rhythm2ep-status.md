# Rhythm2EP: status and next steps

Handoff written 3 Dec 2026, at the end of the first evening of hardware tests on Ian's EP-40
(OS 2.5.1). Format details are in [ep-file-formats.md](ep-file-formats.md).

## Where it is

- Branch `ep40-rhythm2ep`, PR GuinanNo1/RosettaGM#1 (open); 0.8+ in PR #2 (branch
  `claude/project-thread-ws4l09`, into `ep40-rhythm2ep`). Web page `ep_gm/rhythm2ep/` (0.12, with
  Advanced mode and a built-in template), EP_GM overview `ep_gm/`, menu entries on every page; the
  command line `ep_gm/tools/rhythm2ep.mjs` shares the same code.
- Version 0.12 (FX, pan, track-pair groups, shared EP writer; group filters reset; 4 Dec 2026). Round-trip check `ep_gm/tests/rhythm2ep_check.mjs` passes on TEARDROP,
  TOUR DE FRANCE (projects 1 and 32) and Voodoo People.
- Naming agreed with Ian: the family and its GM pack are **EP_GM** (folder `ep_gm/`); planned tools
  are Rhythm2EP, MIDI2EP, EP2MIDI, Deck2EP and EP2Makers.

## Verified on the EP-40 by ear

| What | Version | Result |
|---|---|---|
| Upload of a generated `.ppak` with new samples | 0.1 | loads; patterns come back byte for byte |
| Notes, timing, pitch, song mode (Main + Play) | 0.2 | TEARDROP "very, very close to the Rhythm"; plays all 10 scenes |
| Monophonic tracks (cut at next hit), Length as trim | 0.2 | fixed the chaos of 0.1 |
| Track level as pad volume | 0.3 | better; quiet tracks still too quiet (lead, choir) |
| Silent 2-bar tail scene | 0.3 | added for the abrupt ending; not yet commented on |
| Scene mutes (Mute Recall) | 0.6 | confirmed on Voodoo People |
| Level curve 0.4 | 0.7 | built (VOODOO PEOPLE v0.7) after Ian heard the Voodoo lead (level 40) about 50% too quiet at 0.6; not yet heard |
| Master effect, group FX sends, pad pan | 0.8 | TOUR DE FRANCE: delay heard on the harp (group B, send full) but short; pan range read off the device: ±16, as written |
| Pads in printed order, delay feedback, reverb length | 0.9 | pads now fill 1-9, 0, ., ENTER as printed; built TOUR DE FRANCE and VOODOO PEOPLE v0.9; not yet heard |

Last backup of TEARDROP v0.6 (project 4, 3 Dec, late): patterns, scenes and mutes exactly as
written, but only 19 of 32 sounds on the device. Pads A2–B2 (slots 906–911 and 914–920, mostly the
TDP vocal chops) point at sounds that never arrived, probably because sample memory ran out mid-upload.
Pad A1 points at the old 808 copy in slot 056 (content match), not 932. Re-upload after freeing memory.

## Code layout (0.11)

One EP writer, many sources (Ian, 4 Dec 2026: build Rhythm2EP first as the trial, but keep an
architecture that can become an any-to-EP converter, and maybe later unify other converters):

- `ep_gm/js/epwriter.js`: `songToEP(song, template, opts)`, the EP side (pads, groups, FX,
  scenes, samples, `.ppak`). Its header documents the source-neutral song model: tracks (level,
  pan, reverb/delay sends, length, mono, role), sounds, hits, sections.
- `ep_gm/js/sources/rhythm.js`: `rhythmSong(pack, entry)`, a Circuit Rhythm project -> song model.
  Next sources: `tracks.js` (Circuit Tracks: synths as multisampled or rendered pads, drums),
  `midi.js` (MIDI + EP_GM pack).
- `ep_gm/js/rhythm2ep.js`: template/device-backup helpers and the `rhythmToEP` wrapper.

## How pads are laid out (0.11)

- Default (Ian, 4 Dec 2026): by track, two per group: tracks 1-2 in A, 3-4 in B, 5-6 in C, 7-8 in
  D (`--groups AABBCCDD` changes it, one letter per track; a page picker will do the same).
- One pad for every (track, sample) pair. A sample used on two tracks gets a pad per track,
  because each Rhythm track is monophonic and has its own level, pan and Length.
- A group over 12 pads: every track first fills its own group, then the rest go, track by track,
  to the group with most room (the report says where). Over 48: tracks that share a sample share
  its pad, else the sound is dropped with a warning.
- Pads fill in printed order: 1-9, then 0, then the dot, then ENTER.
- Pans carried (`--no-pan` for all centre). FX: the effect the song sends more to becomes the
  master effect; each group's FX amount is the mean wetness (bigger of reverb and delay send) of
  its tracks. 0.10 grouped by wetness instead; dropped for the predictable track layout.
- Planned for Circuit2EP: A = Synth 1, B = Synth 2, C = dry drums, D = wet drums.

## Per-pad sound shaping on the EP (manual check, 4 Dec 2026)

Samples have no per-pad filter or drive. Sound edit (8.2) has: sound (play mode, pan), trim,
envelope (attack, release), time (stretch), MIDI, mute group; supertone synths alone have their own
parameters (filter cutoff and so on). Filtering is per group, on the fader (9.5, 12 parameters per
group, printed above the pads; parameter 3 is probably the low-pass). So the Rhythm's per-track
LP/HP/Distortion macros could only come across per group (future idea).

## EP sample features not used yet

- **Loop** play mode (pad byte 23 = 3): loops run in the background from the first beat, can't be
  sequenced, and start from a "loop startup sequence". Rhythm loops are triggered by steps, so
  Rhythm2EP plays them one-shot (or key mode when cut).
- **Multisamples:** the EP-40 can hold multisampled sounds (Ian, 3 Dec 2026; `sample.mode` in a
  WAV's TNGE JSON is `single` for ours). The format isn't decoded yet; Ian has a
  `Multisample_pack1` folder in `~/Documents/Claude/TeenEngine/` to start from. Matters for:
  Rhythm2EP (a pitched track with several pitched samples, e.g. Voodoo's juno strings D4/E5/F6,
  could become one multisample pad), Circuit2EP (Tracks synth parts) and the EP_GM pack (one
  multisampled pad per GM instrument).

## Open issues

- **Levels:** the level → volume curve is tuned by ear on two songs; check VOODOO PEOPLE v0.7.
  The Rhythm's reverb/delay sends make send-heavy tracks sound louder there.
- **FX and pan (0.8–0.9):** the EP has one master effect and a send per pad group (group
  fader parameter 5 in `settings`, confirmed: fader 50 = 0.499). Rhythm2EP picks the reverb or the delay, whichever the song sends
  more to (send × level over the tracks that play; `--fx reverb|delay|none` overrides), sorts
  tracks by their send to it and cuts them into up to four groups (least squares, 12 pads a
  group), and sets each group's send to its tracks' mean (0–127 → 0–1). The other Rhythm effect is
  dropped. Pan: pad byte 18, ±16 (confirmed). Effect knobs: **device-wide on the EP-40** (confirmed by Ian
  on the device, 3 Dec 2026): a project upload doesn't set them and every backup records the
  device's current values. Each effect defaults to 50% / 50% on X and Y. Rhythm2EP sets only the
  effect type and the group sends, and the report reminds the user to adjust the knobs to taste
  (Ian's choice: no per-song knob advice). The Rhythm's reverb/delay values are not mapped.
- **Pad labels:** pad files run from the keypad's top left (7 8 9 / 4 5 6 / 1 2 3 / . 0 ENTER).
  Up to 0.8, "A1" in the report meant file `p01`, the pad printed 7. From 0.9 pads fill in printed
  order and the report uses the printed labels.
- **Sample slots:** the EP sample tool matches sounds by content and reuses a copy anywhere on the
  device; when the requested slot holds a different sound it picks another free slot, which can be
  a factory slot below 900. `--device <backup>` keeps new samples in free slots from 900 up and
  reuses matching sounds at 900+. Ian wants user samples at 900+ only. On his device, VOODOO PEOPLE's
  sounds are at 057–068 and 912–913 from an earlier upload: delete those before loading v0.7 if
  they should move to 940–953.
- **Sample memory:** the EP-40 fills quickly (TEARDROP needs about 17 MB). The tool prints what a
  file needs; the sample tool stalls when memory runs out.
- **Gated playback:** the Rhythm's per-sample playback mode (One Shot / Gated / Loop) hasn't been
  found in the project file; every track is treated as One Shot. Probably the tail's 128 × 4-byte
  per-sample block (+440).
- **Tempo:** a Rhythm synced to a Circuit Tracks stores its own tempo, not the one heard; `--tempo`
  overrides it.
- Pad bytes 27–28 are written as 0 for new sounds; the device accepted that.

## Next steps

1. Ian's results for TEARDROP v0.6 and VOODOO PEOPLE v0.7 (levels, tail scene).
2. FX and pan done (0.9): effect type, group sends and pad pan load with the project; knobs are left to the user.
3. Web page done (0.12); 0.14 added group buttons and colours, sample previews and a song step with mutes and a preview player (`ep_gm/js/r2e/app.js` filters the muted hits from the song model, then calls `songToEP`). Next on it: per-group level and FX amount in the picker; a pad map you can print.
4. Then the other EP_GM tools (EP2MIDI first, per the feasibility doc).

Test files live on Ian's Mac in `~/Documents/Claude/TeenEngine/RosettaGM tests/Rhythm2EP/`; device
backups carry the unit serial in their names, so they stay out of the repo.
