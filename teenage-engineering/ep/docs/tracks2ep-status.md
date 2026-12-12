# Tracks2EP: status and next steps

Handoff written 4 Dec 2026, updated for version **0.9**. Format notes:
[ep-file-formats.md](ep-file-formats.md). The shared writer and its layout: [rhythm2ep-status.md](rhythm2ep-status.md).

## Where it is

- Page: `teenage-engineering/ep/tracks2ep/` (Rhythm2EP's page code, `js/r2e/app.js`, with `<body data-source="tracks">`).
- Source: `js/sources/tracks.js` reads a Circuit Tracks project with circuitgm's `songOf` / `renderSong`
  and the mix with `novation/circuit/js/m2r/mix.js` `sourceMix`; `js/tracks2ep.js` holds `VERSION` and a
  `tracksToEP` wrapper.
- Check: `node teenage-engineering/ep/tests/tracks2ep_check.mjs <pack.circuittrackspack>[@project] [template.ppak]`
  renders the synths as test tones (node has no OfflineAudioContext) and accounts for every hit,
  chord note and note length in the `.ppak`. Passes on Blue Monday, I Feel Love DL, Voodoo DL and
  Apricots (`CircuitGM-testdata/tracks/` on Ian's Mac). The page was run in headless Chromium with
  real renders on Blue Monday (16 pads, 3.3 MB). There is no command line yet, because the renders need a browser.

## How it converts

- **Synth 1, Synth 2:** each patch (the project's own copy) is rendered in the page with
  Circuit2Circuit's renderer (`novation/circuit/js/c2c/render.js`, TracksDECK's engine, ensemble mono
  mix), by default **one render per synth** (`coverage: 'patch'`, Ian's choice, 4 Dec 2026: one pad
  per synth part keeps the EP project easy to edit, which matters more than fidelity); Advanced
  offers per note for short-note patches (`'auto'`), per octave and per note (`coverage.js`
  `chooseRoots`). Every note plays the nearest render in key mode. The render's own pitch is
  written as note 60, so a note n semitones above it is 60 + n. Poly patches play chords (`mono: false`); Mono and Auto-Glide patches are `mono: true`. Chords
  are several events at one position on one pad. Each note lasts its gate (the writer's new
  optional `dur` per hit), with the pad's release 15. A render holds 8 s at most (`MAX_HOLD`), to save sample memory. Since 0.9 a sustaining patch
  (amp sustain at least `LOOP_SUSTAIN` 0.1) whose notes outlast its settling time (attack, plus 3x
  decay unless sustain is near full) is rendered only that long (at least `LOOP_HOLD` 1.5 s) and
  `loopedWav` finds a loop ending just before the note-off: about 1 s, a whole number of periods,
  best correlation within a period, crossfaded 50 ms; refused if the level changes by more than 3 dB
  across it. The render becomes a one-range multisample (EP-40, EP-1320 hold it; the writer writes
  the loop out for the EP-133). I Feel Love built in the page with 0.9 (looped strings, MIDI 1/2 on EP_GM) on Ian's EP-40, 4 Dec 2026: "sounds great. No problems I could hear on first listen".
- **Drum 1-4:** the pack's samples, unpitched, monophonic (a new hit cuts the last; assumed, as on
  the Rhythm). Recorded pitch changes aren't carried (warned).
- **MIDI 1, 2:** each plays one EP_GM instrument ([epgm-status.md](epgm-status.md)), picked per
  track in step 2 (`opts.midi`; default `midiPrograms`: median note below 48 gives 39 Synth Bass 1,
  otherwise 5 E.Piano 1; null leaves the track out). One pad per track, key mode, each hit at its
  real note (EP_GM sounds have root 60) and as long as its gate. Not yet tried on an EP-40.
- **Groups:** A = Synth 1, B = Synth 2, C = dry drums, D = wet drums (drums with any reverb or delay
  send); if all four drums are alike, Drum 1-2 go to C and 3-4 to D (`tracksGroups`).
- Level, pan, reverb/delay sends, master effect, scenes, Mute Recall and song mode come through the
  shared writer exactly as for Rhythm2EP.

## Verified on the EP-40

Blue Monday (0.1, 4 Dec 2026, Ian): "worked great": loaded, in tune, on time, the whole song played
correctly. Synth 1 (the bass) was about 10% too loud; Synth 2 (the pad) was right. Renders are
normalised to one peak, so a dense patch comes out loud: 0.3 measures each patch's loudest render
(dB RMS over the held note) and turns a patch above −7.7 dB down to it (`LOUD_RMS`, `withRenders`).
Measured: basses −6.8 to −6.9 dB (turned down about 10%), the Voodoo lead −8.4, pads and strings
−11 to −16 (unchanged).

I FEEL LOVE (0.3, 4 Dec 2026, Ian): works, levels good. The Moroder Bass (a Mono patch, attack 0)
sounds "muddy and ill defined, not a sharp enough attack, merges with the next note", though the
original patch is an odd one; "close enough". Its notes don't overlap by gate, so the merging is
probably the EP's key-mode release (15) and the render played up to 6 semitones away from its root.
0.4 makes Mono patches monophonic. The per-note version (I FEEL LOVE t2e v0.4 per note) was "much
better", so 0.5 renders short-note patches per note by default (`coverage: 'auto'`); per note for
every patch isn't a general answer (13.9 MB for I Feel Love, mostly its 8 s strings). Still to try: Advanced "One per note played" for that bass, and a
shorter key-mode release (pad byte 20) for Mono patches.

I FEEL LOVE one sample (0.6): "sounds good", but the bass timing drifted: the renders began with
~17 ms of silence, which a key-mode pad repitches with the note (53 ms late two octaves down).
0.7 cuts it (`trimLead`). **Confirmed** on the EP-40 (0.7, Ian): timing fixed, and it "sounds better
than the every-note-rendered option". Decision: keep one render per synth; offer per-octave
renders again only if a sample sounds wrong far from its root. **Circuit2Circuit's Rhythm renders have the same lead-in** (render.js
starts the note at 10 ms and trims only the tail); worth fixing there too.

## Still to check

1. The synth levels on another song (I FEEL LOVE t2e v0.3 is on Ian's Mac: its bass is turned down
   about 10%, its strings are not).
2. Synth pitch on a project with a scale root other than C.
3. Note lengths and release: does release 15 cut synth notes too abruptly for pads? If so, map the
   patch's amp release onto pad byte 20 (its scale is unknown).
4. Levels: Synth levels use the Rhythm2EP curve; renders are normalised per patch (0.89 peak).

## Ideas

- Map the drum tracks' pitch knob onto key mode (needs the Tracks pitch knob's semitone scale).
- **MIDI 1/2 (Ian, 4 Dec 2026: wanted, designed in, built once the EP_GM pack exists).** Each MIDI
  track would get an EP_GM sound picked per track (by GM program, or a guess from the project; MIDI
  notes carry no program), played as a pitched key-mode pad (or a multisample once decoded). In the
  default layout they would share A and B with the synths (MIDI 1 with Synth 1, MIDI 2 with Synth 2),
  which `tracksGroups` already does. Until then they stay out with a warning.
- Multisampled pads for the synths once the EP multisample format is decoded. Known on the EP-40
  (Ian's `Multisample_pack1`); not known whether the EP-133 / EP-1320 OS plays them (their WAVs
  carry the same `sample.mode` field). Single renders stay the fallback for other models.
- A command line that renders through Playwright.
