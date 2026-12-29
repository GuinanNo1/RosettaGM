# EP_GM tool versions

Each tool page shows its version next to its status badge. Rhythm2EP takes its badge from
`VERSION` in `js/rhythm2ep.js`; bump it, the badge text in `rhythm2ep/index.html`, the card on
`teenage-engineering/ep/index.html` and the page's `?v=` cache tags with each change.

| Tool | Current | Shown as |
|---|---|---|
| Rhythm2EP | 0.23.1 | For testing · v0.23.1 |
| Tracks2EP | 0.12.3 | Experimental · v0.12.3 |
| MIDI2EP | 0.6 | Experimental · v0.6 |
| EP2EP | 0.2.1 | Experimental · v0.2.1 |
| EP2MIDI | 0.3.1 | Experimental · v0.3.1 |
| EP_GM pack page | 0.4 | v0.4 in the footer; the badge shows the sound set's version (0.5) |

## Tracks2EP 0.12.3 (29 Dec 2026)

- Renders of Circuit Tracks patches with the Bit Reducer as filter drive use TracksDECK 0.39.3's, which follows a recording of the hardware. The rest is unchanged.

## Tracks2EP 0.12.2 (26 Dec 2026)

- Renders of Circuit Tracks phaser patches use TracksDECK 0.39.2's phaser, measured from the hardware. The rest is unchanged.

## MIDI2EP 0.6 (24 Dec 2026)

- Scene bars follow the time signature most of the song is in, not the first one in the file (Ian's Wii Shop: 3/4 + 3/4 + 2/4, then 4/4); a note says so, and another says when the meter changes later in the song. See `docs/meter-handoff.md`. MIDI files in the EP_GM backup builder follow the same rule.

## Rhythm2EP 0.23.1, Tracks2EP 0.12.1, MIDI2EP 0.5.1, EP2EP 0.2.1, EP2MIDI 0.3.1 (24 Dec 2026)

- Load step and help, see `docs/load-step-handoff.md`: a file dropped anywhere on the page loads, a wrong kind of file gets a message with links, the load box shrinks to one line after a load, long help is behind i buttons. The conversion is unchanged. MIDI2EP also takes `.kar` files.

## Pad map PDF (4 Dec 2026)
Rhythm2EP 0.23, Tracks2EP 0.12, MIDI2EP 0.3: a Save as PDF button next to Print pad map (`js/padmap-pdf.js`, one A4 landscape page, no print dialog). No change to what they write.

## EP_GM pack page
- **0.5 sound set** (5 Dec 2026): rendered at the highest velocity that keeps each preset's normal layer (127; 105 for E.Piano 1), key ranges split evenly with the root in the middle, longer loops (0.5-1 s, or whole multiples of the source's own loop up to 1.6 s) with 0.1 s crossfades.
- **0.4 sound set** (5 Dec 2026): every key range rendered by FluidSynth from GeneralUser GS (layers, envelopes, filters as in the SoundFont), loops found in the render. See epgm-status.md.
- **0.3 sound set** (5 Dec 2026): decays baked in (pianos, guitars, mallets and other decaying instruments fade out over about 2.5 s instead of sustaining forever), Clavinet's broken layer skipped, leading silence trimmed. See epgm-status.md.
- **0.3** (4 Dec 2026): two ways onto the EP: the full EP-40 backup (`js/epgm-backup.js`: GM 1-128 in slots 1-128, the eight kits in 129-256, starter layouts in projects 1-9 (the GIO-1 songs stay private), built in the browser, with backup-first warnings and pad maps for the nine projects), and the custom project (was "starter"), with what it holds spelled out and a live pad map (Print, Save as PDF).

## Rhythm2EP
- **0.22** (4 Dec 2026): shared code only (MIDI2EP 0.1). No change to what Rhythm2EP writes.
- **0.21** (4 Dec 2026): level curve 0.32 instead of 0.4 (quiet tracks louder: level 40 plays at 69 instead of 63, 76 at 85 instead of 81, 100 at 93 instead of 91), and group FX amounts on a square-root curve of the tracks' wetness, where a track's wetness is now both its sends together. After Ian's EP-40 listen to VOODOO PEOPLE 0.20 (4 Dec 2026): levels good, pad order good, group A (level 40) about 10% too quiet and too dry (Ian set its FX to 53), no reverb heard on B and D (0.11, 0.20). Now A 0.49, B 0.33, D 0.47.
- **0.20** (4 Dec 2026): shared code only (Tracks2EP 0.9's looped renders). No change to what Rhythm2EP writes.
- **0.19** (4 Dec 2026): shared code only (the writer keeps multisampled sounds; the preview plays a multisample's key ranges and loops). No change to what Rhythm2EP writes.
- **0.18** (4 Dec 2026): a Groups table in step 2 with each group's pads, tracks, FX amount and level (0-100, as the EP shows them; Advanced: type your own, empty = automatic / as the EP has it); experimental group low-pass and high-pass from the Rhythm's LP and HP macros (Advanced, off by default; group fader parameters 3 and 4, likely but unconfirmed); a printable pad map (the keypad per group) in step 4. The writer's pad layout is now `layoutSong`, used by the page and by `songToEP`; output unchanged when the new options are left alone.
- **0.17** (4 Dec 2026): the page code is shared with Tracks2EP (`js/r2e/app.js`, picked by `<body data-source>`); the writer takes an optional note length per hit (`dur`, for synth notes). No change to what Rhythm2EP writes.
- **0.16** (4 Dec 2026): a File name box in the build step, filled with the Rhythm project's name (or the pack's name and project number for an unnamed project) and editable.
- **0.15** (4 Dec 2026): a ▶ button on each track in step 2 plays that track on its own (from the scene it first plays in to the scene it last plays in; its scene mutes apply), to help choose its group.
- **0.14** (4 Dec 2026): group picker as A–D buttons with a colour per group (always lettered); each track's samples listed with a ▶ to hear them; new step 3 "Check the song": a scene grid with per-scene and per-track mutes (applied to the .ppak too) and a Play preview; stat tiles for the song and the build report. Build is now step 4.
- **0.13** (4 Dec 2026): "Save for" choice in step 3 (EP-40; EP-133 and EP-1320 experimental), from the shared `js/epmodels.js`.
- **0.12** (4 Dec 2026): first web page (`teenage-engineering/ep/rhythm2ep/`), with a built-in EP-40 template (`data/ep40-template.json`), Advanced mode (group per track, effect, pan, tempo, first slot, device backups). Group parameters reset (the template's group C low-pass muffled it).
- **0.11** (4 Dec 2026): one EP writer (`js/epwriter.js`) behind per-source readers (`js/sources/rhythm.js`); tracks in pairs by default (1-2 A, 3-4 B, 5-6 C, 7-8 D).
- **0.10**: groups by wetness (dropped in 0.11).
- **0.9** (3 Dec 2026): pads in printed order (1-9, 0, ., ENTER); pan range ±16 confirmed.
- **0.8** (3 Dec 2026): master effect, group FX amounts, pad pan.
- **0.1–0.7** (3 Dec 2026): command line only; notes, scenes, song mode, monophonic tracks, Length, levels, scene mutes, sound slots from 900.

## Tracks2EP
Takes its badge from `VERSION` in `js/tracks2ep.js`; the page is `tracks2ep/index.html` with Rhythm2EP's page code.
- **0.11** (4 Dec 2026): shared code only (MIDI2EP 0.1).
- **0.10** (4 Dec 2026): the shared writer's level curve and FX amounts as Rhythm2EP 0.21.
- **0.9** (4 Dec 2026): looped synth renders. A patch that sustains (amp envelope sustain at least 0.1) and has notes longer than it takes to settle is rendered for that long only (at least 1.5 s), with a sustain loop found in the held part (about 1 s, matched by correlation, crossfaded) and written as a one-range multisample, so on the EP-40 and EP-1320 a note holds as long as it is held (no more 8 s limit) and the render is smaller. For the EP-133 the writer writes the loop out to the longest note (8 s at most). I Feel Love's Moroder Strings: 2.3 s instead of up to 8 s.
- **0.8** (4 Dec 2026): MIDI 1 and 2 come across, each on one EP_GM instrument (`data/epgm-manifest.json`, `pack/EP_GM/`): a General MIDI program picked per track in step 2 (default guessed: Synth Bass 1 for low parts, E.Piano 1 for the rest; or Leave out). EP_GM sounds are multisamples with GeneralUser GS's own sustain loops; on the EP-40 (and the EP-1320, whose own sounds are multisamples; untested) the pad plays in key mode at the real note and holds as long as the note. For the EP-133 (no multisamples or loops) one key range is used, its loop written out to the longest note.
- **0.7** (4 Dec 2026): the silence before each render's sound (about 17 ms) is cut. Repitched on a key-mode pad it made low notes start up to 53 ms late and high ones 5 ms late, so I Feel Love's bass (one render over 40 semitones) drifted in and out of time on Ian's EP-40.
- **0.6** (4 Dec 2026): one render per synth by default (Ian: several samples on several pads make the EP project hard to edit; an understandable file matters more than fidelity to the Tracks). The per-note-for-short-sounds choice from 0.5 stays in Advanced.
- **0.5** (4 Dec 2026): synth renders "Automatic" by default: one render per note for a patch whose notes are all 1 s or shorter (basses, plucks, leads; per 2–3 neighbouring notes if that is what fits its group's 12 pads), one per octave for the rest (pads, strings). Ian heard I Feel Love's Moroder Bass rendered per note as "much better" than per octave.
- **0.4** (4 Dec 2026): Mono and Auto-Glide synth patches (voice mode, patch byte 32) play one note at a time on the EP: a new note cuts the last.
- **0.3** (4 Dec 2026): a loud synth patch is turned down: if its loudest render is above −7.7 dB RMS (`LOUD_RMS`) its pads' volume comes down to match (the writer's new optional track `gain`). After Ian's EP-40 test of Blue Monday (0.1): in tune, on time, whole song correct, the Synth 1 bass about 10% too loud, the pad right. Blue Monday's bass now plays at 0.90, I Feel Love's at 0.91; pads, strings and leads are unchanged.
- **0.2** (4 Dec 2026): Rhythm2EP 0.18's Groups table (FX amount and level per group) and printable pad map.
- **0.1** (4 Dec 2026): first version. A Circuit Tracks project read by `js/sources/tracks.js` into the writer's song model: Synth 1 and 2 rendered in the page (Circuit2Circuit's renderer, one render per octave by default; Advanced: per synth or per note), notes and chords in key mode with each note as long as its gate (renders hold 8 s at most); Drum 1-4 with the pack's samples, monophonic; MIDI 1 and 2 left out. Groups: A = Synth 1, B = Synth 2, C = dry drums, D = wet drums. Not yet tried on an EP-40.

## MIDI2EP
Takes its badge from `VERSION` in `js/midi2ep.js`; the page is `midi2ep/index.html` with Rhythm2EP's page code (`<body data-source="midi">`).
- **0.5** (12 Dec 2026): scenes follow the song's time signature: a scene is a whole number of the song's bars and starts on its bar lines (Ian's RAWM in 12/8 had scenes starting part-way through bars). The EP counts 4/4 bars, so a scene is also rounded to whole EP bars: in 12/8 an even number of bars, 8 bars of 12/8 = a 12-bar EP pattern. Shared helpers in `novation/circuit/js/midifile.js` (`barQuarters`, `barsPerWhole`).
- **0.4** (10 Dec 2026): shared MIDI reader fixes from MIDI2Circuit 0.19: tracks that continue one channel join into one part; regions whose notes all sit on one instant are left out and named in the warnings (Ian's SMF.mid).
- **0.2** (4 Dec 2026): reverb sends at 0.36 of controller 91 instead of half (group FX amounts about 15% lower), after Ian heard Le Freak and Genius of Love (0.1) on his EP-40: "They sound fantastic", reverb a bit high.
- **0.1** (4 Dec 2026): first version. A MIDI file read by `js/sources/midi.js` into the writer's song model: each melodic part on one EP_GM instrument (its own GM program, or one picked in step 2, or left out), one key-mode pad; the drum channel (all tracks using it) on one EP_GM drum kit (`data/epgm-drums.json`, RhythmDrumGM's eight kits; picked from the drum program or in step 2), one pad per kit sound; level, pan and reverb from controllers 7 x 11, 10 and 91 (91 at half); 8-bar scenes (Advanced: 4-32), identical ones shared, in song mode. Not yet tried on an EP-40.

## EP2MIDI
Current: 0.3, shown as "Experimental · v0.3". Takes its badge from `VERSION` in `js/ep2midi.js`; the page is `ep2midi/index.html` (script `js/e2m/app.js`).
- **0.3** (5 Dec 2026): after Ian tried 0.2: Simple / Advanced switch (the picker is Advanced only; Simple uses the automatic choices). Each pad's first ▶ plays its part (first 4 bars in song order, `padPhrase`) on its EP sample, the second ▶ the same part on the chosen GM sound from the EP_GM set (`js/e2m/player.js`). The tracks table explains how to load the zipped samples onto their tracks; the zip's list gives each pitched sample's root note.
- **0.2** (5 Dec 2026): a pad-by-pad picker (Ian's idea after Big Fun): each pad's EP sample can be previewed (▶), then given a GM family (or Drums) and the closest sound in it; EP2MIDI's own choice is the default (`planPads`, `opts.map`). Pitched samples that aren't EP_GM now get a GM program guessed from the name (bass 34, strings 49, stab 56...). Better drum guesses for second hats, congas and maracas.
- **0.1** (5 Dec 2026): first version. Web page (`teenage-engineering/ep/ep2midi/`) and command line (`tools/ep2midi.mjs`): an EP project backup to a Standard MIDI File at 96 ticks a beat. Song mode as one song with a marker per scene (or each scene once); each pitched pad its own track and channel, each group's hit pads one drum track on channel 10; EP_GM sounds back to their GM program and drum notes; pad volume, pan and the group's reverb amount as CC 7, 10 and 91. Optional zip with the samples and a track list. Round trip MIDI2EP to EP2MIDI checked note for note (`tests/ep2midi_check.mjs`).

## EP2EP
Takes its badge from `VERSION` in `js/ep2ep.js`.
- **0.2** (4 Dec 2026): file lengths per model matched against EP PatchStudio exports (fx_settings 144 bytes on the EP-133 and EP-1320, settings 220 on the EP-1320); no meta.json for the EP-1320; reads `.ppak`s without a meta.json. The shared writer (Rhythm2EP's Save for) uses the same lengths.
- **0.1** (4 Dec 2026): web page (`teenage-engineering/ep/ep2ep/`) and command line (`tools/ep2ep.mjs`, `--model ep40|ep133|ep1320`): an EP project backup saved for another model. EP-133 OS 2.0.5 to EP-40 confirmed on Ian's EP-40 ("HSI - Eye" loaded and played perfectly).

## EP_GM pack page
- **0.4** (5 Dec 2026): the full backup's projects 1-9 are empty (Ian removed the nine starter layouts). His own copy holds Clair de Lune and Wii Shop in P01-P02, built with `tools/make_epgm_backup.mjs --ppak`; neither song goes on the site (Ian's choice).
- **0.3 sound set** (5 Dec 2026): decays baked in (pianos, guitars, mallets and other decaying instruments fade out over about 2.5 s instead of sustaining forever), Clavinet's broken layer skipped, leading silence trimmed. See epgm-status.md.
- **0.2** (4 Dec 2026): Ian's EP-40 check: a single EP_GM WAV dropped on a sound slot in the EP sample tool keeps its key ranges and loops (049 Strings, "perfect"), and the starter project plays as it should. The page now says so.
- **0.1** (4 Dec 2026): first page (`teenage-engineering/ep/pack/`, script `js/epgm-pack.js`): the 128 instruments and 8 drum kits listed from their manifests, each with a ▶ preview (key ranges and sustain loops played as the EP plays them) and a WAV download; "Download all as a zip" (built in the browser, about 63 MB); a starter project builder (up to 12 instruments or one kit per group, .ppak for EP-40, EP-133 or EP-1320, a one-scene pattern that plays every pad once). Check: `node teenage-engineering/ep/tests/epgm_starter_check.mjs [out.ppak] [model]`.
