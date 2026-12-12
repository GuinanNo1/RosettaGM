# Rhythm2EP: status and next steps

Handoff updated 4 Dec 2026 (first written 3 Dec), after two evenings of hardware tests on Ian's
EP-40 (OS 2.5.1). Format details are in [ep-file-formats.md](ep-file-formats.md).

## Where it is

- **Live:** https://guinanno1.github.io/RosettaGM/teenage-engineering/ep/rhythm2ep/, version **0.16**, on `main`
  (PRs 1–7 merged). Version history: [versions.md](versions.md).
- The command line `teenage-engineering/ep/tools/rhythm2ep.mjs` (`--fx`, `--groups AABBCCDD`, `--no-pan`,
  `--device`, `--slot`, `--tempo`) shares the same code. The round-trip check
  `teenage-engineering/ep/tests/rhythm2ep_check.mjs <pack>[@project] <ep40 backup .ppak>` passes on User Session
  (TEARDROP), TOUR DE FRANCE and Voodoo People. Packs: `CircuitGM-testdata/rhythm/` on Ian's Mac.
- Naming agreed with Ian: the family and its GM pack are **EP_GM** (folder `teenage-engineering/ep/`, old `epgm/`
  redirects). Tools follow `<Device>2EP` / `EP2<Device>`: Rhythm2EP, Tracks2EP, MIDI2EP, EP2MIDI,
  Deck2EP, EP2Makers.

### The page (0.16), in four steps

1. Load a `.circuitrhythmpack` and pick a project.
2. **Layout:** one row per track, with a ▶ that plays the track on its own, A–D group buttons
   (like MIDI2Circuit's S1/S2/M1/M2; Advanced mode only; group colours 2b8fd6 / e08a1e / 8a5cf6 /
   1aa3a3, always shown with the letter, because Ian is red/green colour blind), and the track's
   samples, each with a ▶. Advanced: master effect, pan on/off, tempo, first slot (900), device
   backups.
3. **Check the song:** stat tiles and a scene grid in song-mode order. Click a cell to mute a
   track in that scene (every repeat of the scene: a repeated scene is one EP scene), or a track's
   dot to mute it everywhere. Mutes are removed from the song model before `songToEP`, so they
   apply to the `.ppak`. Play preview: mono cuts, Length, level curve, pan, tempo; no effects.
4. **Build:** editable file name (the project's name; an unnamed project gets
   `<pack> P<n>`; the EP stores no project name), Save for (EP-40; EP-133 and EP-1320
   experimental, from `epmodels.js`), then stat tiles, song mode, slots, per-group FX amount and
   the pad table.

Page code: `teenage-engineering/ep/rhythm2ep/index.html`, `teenage-engineering/ep/js/r2e/app.js`, `teenage-engineering/ep/css/r2e.css`.

### EP2EP (the EP2EP thread owns this part)

`teenage-engineering/ep/ep2ep/` (0.2, merged in PR 8) converts an EP project backup between models. It uses the
shared `teenage-engineering/ep/js/epmodels.js` (meta.json and file lengths per model), which Rhythm2EP's "Save for"
also uses. Only EP-133 to EP-40 is hardware-tested; every other direction is labelled experimental.
Its own handoff: [ep2ep-status.md](ep2ep-status.md).

## Verified on the EP-40 by ear

| What | Version | Result |
|---|---|---|
| Upload of a generated `.ppak` with new samples | 0.1 | loads; patterns come back byte for byte |
| Notes, timing, pitch, song mode (Main + Play) | 0.2 | TEARDROP "very, very close to the Rhythm"; plays all 10 scenes |
| Monophonic tracks (cut at next hit), Length as trim | 0.2 | fixed the chaos of 0.1 |
| Track level as pad volume | 0.3 | better; quiet tracks still too quiet (lead, choir) |
| Silent 2-bar tail scene | 0.3 | not commented on in the 0.20 listen (VOODOO PEOPLE, 4 Dec 2026) |
| Scene mutes (Mute Recall) | 0.6 | confirmed on Voodoo People |
| Level curve 0.4 | 0.7 | VOODOO PEOPLE 0.20 (4 Dec 2026): "levels are good", group A (level 40) maybe 10% louder: curve 0.32 in 0.21, confirmed right |
| Master effect, group FX sends, pad pan | 0.8 | TOUR DE FRANCE: delay heard on the harp (group B, send full) but short; pan range read off the device: ±16, as written |
| Pads in printed order, delay feedback, reverb length | 0.9 | pad order good (VOODOO PEOPLE 0.20, 4 Dec 2026) |
| Group FX amounts | 0.20 | VOODOO PEOPLE: sounds very good; group A (reverb chosen; Track 1 reverb 16 + delay 30, Track 2 delay 14) too dry at 17, Ian set 53; no reverb heard on B (0.11) and D (0.20). 0.21: both sends count, square-root curve: A 0.49, B 0.33, D 0.47; Ian on 0.21: "That works now. I can hear the right levels" |

Last backup of TEARDROP v0.6 (project 4, 3 Dec, late): patterns, scenes and mutes exactly as
written, but only 19 of 32 sounds on the device. Pads A2–B2 (slots 906–911 and 914–920, mostly the
TDP vocal chops) point at sounds that never arrived, probably because sample memory ran out mid-upload.
Pad A1 points at the old 808 copy in slot 056 (content match), not 932. Re-upload after freeing memory.

## Code layout

One EP writer, many sources (Ian, 4 Dec 2026: build Rhythm2EP first as the trial, but keep an
architecture that can become an any-to-EP converter, and maybe later unify other converters):

- `teenage-engineering/ep/js/epwriter.js`: `songToEP(song, template, opts)`, the EP side (pads, groups, FX,
  scenes, samples, `.ppak`). Its header documents the source-neutral song model: tracks (level,
  pan, reverb/delay sends, length, mono, role), sounds, hits, sections.
- `teenage-engineering/ep/js/sources/rhythm.js`: `rhythmSong(pack, entry)`, a Circuit Rhythm project -> song model.
  Next sources: `tracks.js` (Circuit Tracks: synths as multisampled or rendered pads, drums),
  `midi.js` (MIDI + EP_GM pack).
- `teenage-engineering/ep/js/rhythm2ep.js`: template/device-backup helpers and the `rhythmToEP` wrapper.

## How pads are laid out

- Default (Ian, 4 Dec 2026): by track, two per group: tracks 1-2 in A, 3-4 in B, 5-6 in C, 7-8 in
  D (`--groups AABBCCDD` or the page's A–D buttons change it).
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
  more to (send × level over the tracks that play; `--fx reverb|delay|none` overrides), and
  sets each group's send to the mean wetness of its pads' tracks (0–127 → 0–1; groups are by track,
  see above). Group parameters other than the send are reset to −1 (0.12: the template's group C
  low-pass muffled it). The other Rhythm effect is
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

1. Done (4 Dec 2026, VOODOO PEOPLE 0.21): levels, FX amounts and pad order confirmed by ear. The silent tail scene drew no complaint.
2. Rhythm2EP page ideas: **done in 0.18** (4 Dec 2026): a Groups table with each group's FX amount
   and level (editable in Advanced), a printable pad map, and experimental group low-pass/high-pass
   from the Rhythm's LP/HP macros (Advanced, off by default; group fader parameters 3 and 4 are
   unconfirmed as filters, and the EP's filter curve is unknown). To hear: does a group level or a
   group filter written in the file show on the EP's fader and change the sound?
3. **Tracks2EP: 0.1 built (4 Dec 2026), see [tracks2ep-status.md](tracks2ep-status.md).** The plan it followed:
   - Reader: `novation/circuit/js/song.js` (`songOf`, `renderSong`) already reads Circuit Tracks
     projects for Circuit2MIDI. Add `teenage-engineering/ep/js/sources/tracks.js` returning the same song model.
   - Synth sounds: Circuit2Circuit renders Tracks synth patches to samples in the page
     (`novation/circuit/js/c2c/render.js`, TracksDECK's engine in an OfflineAudioContext, with the
     ensemble mono mix Ian chose). Render one note per synth part (or a few, by range) and let
     `songToEP` repitch it (key mode).
   - Drums: Tracks drum tracks play pack samples, like the Rhythm.
   - Layout as planned: A = Synth 1, B = Synth 2, C = dry drums, D = wet drums.
   - Chords are fine (Ian, 4 Dec 2026): a key-mode pad plays chords from one sample, stored as
     several events on the same pad and position (see ep-file-formats.md, Pattern). So a
     polyphonic synth part can be one pad per rendered sample: set the track `mono: false` and
     `songToEP` writes chord notes as they come. Check the root: the writer assumes the sample's
     own pitch is note 60 (pad byte 24 and the WAV's rootnote); render at that pitch or write the
     real root.
   - MIDI 1/2 tracks have no sound of their own (leave out, or give them an EP_GM sound later).
   - The page can reuse Rhythm2EP's four steps and Circuit2Circuit's Tracks render step.
4. Then **EP_GM and MIDI2EP**: bigger, because the pack has to be built first (GeneralUser GS
   samples, credited), multisamples aren't decoded yet (Ian's `Multisample_pack1` folder), and
   the EP-40's sample memory is small, so a GM pack must be trimmed hard. Tracks2EP's renderer and
   pitched pads are a step towards it.
5. Later: EP2MIDI (per the feasibility doc), Deck2EP, EP2Makers.

Test files live on Ian's Mac in `~/Documents/Claude/TeenEngine/RosettaGM tests/Rhythm2EP/`; device
backups carry the unit serial in their names, so they stay out of the repo.
