# MPC_GM and the MPC converters: handoff (2 Jan 2027)

## State
MPC_GM 0.1, MIDI2MPC 0.2, Circuit2MPC 0.4, EP2MPC 0.1 and Move2MPC 0.1, with pages.

| | MPC 3 Beats (Mac) | MPC hardware |
|---|---|---|
| MIDI2MPC, MPC 3 project | **Works** (Ian, 26 Dec 2026, version 0.1, the test song below) | Untested |
| Circuit2MPC, MPC 3 project | **Works** (Ian, 26 Dec 2026, versions 0.1 and 0.2, Red Hot Car and Dance_1 from the Tracks); 0.3's limiter and 0.4's separate drum tracks work there too | Untested |
| EP2MPC and Move2MPC, MPC 3 project | Not yet opened (test projects made 2 Jan 2027) | Untested |
| Any converter, MPC Sample project | Doesn't apply | Untested |
| MPC_GM `.xpm` programs loaded on their own | Untested | Untested |

- **MIDI2MPC 0.1:** loads, sounds good, all 3 sequences are there, and Song mode plays the whole song in order.
- **Circuit2MPC 0.1:** "sounds fantastic and the Tracks synth renders very well", but at least 6 dB too quiet, and in Song mode each scene looped until Ian
  turned Loop off for it.
- **Loop, fixed in 0.2, for both tools:** 0.1 wrote every sequence with Loop on, as in the saved projects. Both tools use the same writer, so why the MIDI2MPC song
  played through with it on isn't explained. 0.2 writes Loop off, which is what Ian did by hand.
  **Confirmed with Circuit2MPC 0.2:** Dance_1 plays all 8 scenes start to finish, and Red Hot Car's loops are gone. Not yet heard: a song entry with repeats.
- **Level, 0.2, Circuit2MPC only:** `js/mpc-level.js` mixes the project down and moves all faders together so that the mix peaks at -3 dBFS. In that model
  0.1 peaked at -12.7 dBFS on Red Hot Car (measured on the Rhythm version; the Tracks pack is on Ian's Mac) and -5 to -8 on others; MIDI2MPC songs peak at -3 to -4.
  The model has no effects and assumes velocity squared, so 3 dB is left as headroom.
  Ian read about -3.5 dB in Beats, so the model is close, but the project was "still quiet".
- **Limiter, 0.3, Circuit2MPC to MPC 3 only:** an AIR Limiter on the main output, ceiling -1 dB, look ahead 2 ms, release 100 ms. Its gain (`limiterFor`) brings
  the loudest 3 seconds to -8.8 dBFS RMS (-7 in 0.3), with at most 6 dB over the ceiling: +5 dB on Red Hot Car, +8 on Voodoo People and Dance 1. The faders stay as in 0.2, so if a
  machine lacks the effect the project should only be quieter. The page's preview is without it.
  **Confirmed in MPC 3 Beats** (Ian, 26 Dec): the limiter loads and works. Ian heard +4.8 dB on Red Hot Car and added 2 dB by hand, so the aim went from -9 to -7 (+6.8 dB). After more listening Ian settled on +5 dB there, with the ceiling
  at -1 dB as it is, so 0.4 aims for -8.8. Quieter mixes, such as Dance 1, still get +8 dB: the 6 dB limit sets it, not the aim.
  Not heard: a song that reaches the 6 dB limit. The MPC Sample's effects aren't known either, so it gets none. MIDI2MPC has none: Ian was happy with its level.
- **Drum tracks, 0.4, Circuit2MPC:** each Circuit track is an MPC track, in the Circuit's order, so never more than 8 of MPC 3 Beats' 16. An unpitched track is a drum
  program with its samples from pad A01, and the Circuit's level and pan on its fader. Advanced has "one drum kit on one track", the layout up to 0.3 (`buildSong`'s `kit`).
  Ian chose both on 26 Dec. An MPC Sample project has one program anyway, so its pads are the same either way (`planPads` keeps drum parts on one bank).
  **Confirmed in MPC 3 Beats** (Ian, 26 Dec): 0.4 "works very well", and +8 dB on Dance 1 is a good level.
- **Preview, 0.4, Circuit2MPC:** Circuit2Maschine's grid (the same `analyse()` sections and `cellMutes`, `"section|track"`). The page holds two songs: `full`, which plays, with
  mutes applied as notes come up (`skip` and `hush` in `mpc-page.js`), and `song`, built again without the muted parts, which is saved. Its level is measured again,
  so after muting a loud part the rest is louder in the project than in the preview.

- **Circuit Rhythm levels, 0.4.2 (and Circuit2m8 0.2.1):** the Rhythm's track level and velocity are straight gains (`novation/circuit/docs/circuit-rhythm-calibration.md`), but
  both were squared, so level 40 beside 100 was 8 dB too quiet and velocity 48 beside 100 another 6 dB. `buildSong` now uses 20 log for the level, and gives a Rhythm note the
  velocity that is as loud under a squared law (`rhythmVelocity`), so the previews, `mpc-level.js` and `m8-song.js` need no change. Made with Voodoo People, waiting for Ian's ears.
  **Assumed:** that an MPC squares the velocity. `Velocity test` in the test zip measures it: if MPC 3 turns out to be linear, write the Rhythm's own velocities and change the model.
- **Circuit Tracks mixer, 0.4.4 (and Circuit2m8 0.2.3):** `c2ms-core.js` gives every Tracks track level 100 and centre pan, so `buildSong` reads the project's own mixer with
  `sourceMix` (`m2r/mix.js`). MIDI 1 and 2 follow their mixer levels too, as in Tracks2EP. Recorded level and pan movements are not carried. A track at level 0 is written 40 dB down, with a warning.
- **Circuit Tracks, still open:** `pw/mixlaws.js` has the drums' velocity as linear (calibration set 7), while the converters square it: soft drum hits are too quiet (64 by 6 dB).
  The synths do square it (set 3).

## EP2MPC and Move2MPC 0.1 (2 Jan 2027)
One way only, to the MPC. Each has its own core and a page laid out like EP2m8's, so the other direction can become a second core and a second half of the same page.

- **EP2MPC** (`js/e2mpc-core.js`, page script `js/e2mpc-app.js`): EP2m8's reader (`readEp`, `scenesOf`). Each EP group is a drum program with its pads in the EP's places
  (the three left columns of A01 to A15), on a track with the group's fader. A pad played at more than one pitch gets a keygroup track of its own; Advanced can put its
  notes on the group's pads from bank B instead (`layout: 'groups'`), which makes four tracks at most. Pads in the EP's mute group share MPC mute group 1. A scene is a sequence.
  Not carried: effects, fader recordings, attack. Time-stretched pads are rendered at the project's tempo. The EP's built-in sounds aren't in a backup, so they get General MIDI ones.
- **Move2MPC** (`js/mv2mpc-core.js`, `js/mv2mpc-app.js`): Move2m8's reader with `songOf(..., { exact: true, effects: false })`, which adds what the MPC can hold: a pad's sample start
  and length, pan, choke group and detune, the Sampler's attack and release, and the Set's time signature. Scenes that are the same become one sequence with repeats.
  Not carried: Drift and Wavetable sounds (General MIDI ones are picked by name), effects, filters, automation, a Sampler's decay and sustain.
- `js/mpc-samples.js` is shared: 16-bit samples with unique names and tunings, one copy of a sample two parts share, and Circuit2MPC's level rule (peak -3 dBFS, then the limiter).
- **Guesses:** the EP's release times and its stretch settings (as in EP2m8); the Move's `Voice_PlaybackLength` read as a share of what is left after the start; the MPC squaring velocity.
- **Checked** with our own reader only, as sound (pitch, length, place, level) on made-up songs, and on 14 real EP projects and Move Sets. To listen for in MPC 3 Beats: right pitch
  (EP samples are 46875 Hz, Move's 44100 or 48000), pads in their places, loops without clicks, choke, level, and a repeated scene in Song mode.
- **Left over:** Move2m8 and Move2Maschine still ignore a pad's sample start and length, choke group and pan. For Move2m8 the data is there with `exact`.

## Not covered and how it was checked
Not covered yet: tempo changes, other meters, a full 16 tracks.

What else was checked:
our own reader reads every file back with the right notes and samples; field by field, the projects have the same shape as four Live III projects and one
MPC Sample project, apart from the song list (those projects had no song; ours follows inMusic's SDK, and the test above confirmed it).

- `js/mpc-format.js` writes the files ([format](mpc-file-format.md)); `js/mpc-sounds.js` makes the MPC_GM programs from the EP_GM recordings and TrackerGM's kits.
- `js/mpc-song.js` fits a song to a target: **MPC 3** (a track per part, keygroups) or **MPC Sample** (a pad for each drum and pitch, 128 at most).
- `js/m2mpc-core.js` and `js/c2mpc-core.js` are the converters; `js/mpc-level.js` measures and sets the level; `js/mpc-page.js` is the player, map and download the pages share.
- Circuit2MPC uses Circuit2Maschine's reader and TracksDECK's engine. It doesn't carry effects, filters or knob movements.

Tests, from the repo root: `node akai/mpc/tests/mpc_check.mjs [song.mid | pack@n ...] [--out FOLDER]`; with the root on port 8765,
`node akai/mpc/tests/mpc_page_check.cjs <song.mid> <pack> [screenshots] [light | dark | phone]`. `tests/make_test_song.mjs` writes the test song.
EP and Move: `node akai/mpc/tests/ep_move_check.mjs [project.ppak | set.ablbundle ...] [--out FOLDER]` and, on port 8765,
`node akai/mpc/tests/ep_move_page_check.cjs <project.ppak> <set.ablbundle> [screenshots] [light | dark | phone]`.

## How to test without an MPC
The song is "MPC test song" from `tests/make_test_song.mjs`.
1. **MPC 3 Beats** (free, Mac and Windows, needs an inMusic account): <https://www.akaipro.com/mpc-beats/>. 16 tracks. Opens our MPC 3 projects.
   Load a project, open Song mode, play, and listen for: every part present, right pitch, loops without clicks, releases that aren't too long
   or cut off, hi-hats that choke, no overload. Then load an MPC_GM `.xpm` on a track.
2. **MPC Sample**: a friend's unit, or [virtual-mpc-sample](https://github.com/orrpunk-art/virtual-mpc-sample) (MIT), which runs Akai's own 1.3 firmware on an Apple Silicon Mac.
   It needs Akai's firmware file. Melodee (below) says it opens `.xpj` files too.

If a project is refused, save a small one from that software (one drum track, one keygroup track, two sequences, a song) and compare it with ours.

## The scene, 24 Dec 2026
- **inMusic opened up:** the [mpc-sdk](https://github.com/inmusic-software/mpc-sdk) documents the file formats, and the
  [plugin builder SDK](https://github.com/inmusic-software/mpc-plugin-builder-sdk) makes VST2 plugins for MPC OS 3.10.1+ (effects only on MPC Sample 1.4+).
- **MPC Sample:** [Melodee](https://github.com/keremimo/melodee-sample) is a free replacement system that boots from the SD card and loads SF2, SFZ, .xpm, .xpj and MIDI files
  (AGPL: never copy code). Others: SampQOL OS, MPC-600-S, am-mod, SampleBoot.
- **FM-1 firmware on the MPC Sample:** sunskiefer/FM1EXXLSAMPLE, juanjiant-bit/JIANT, yarikfansen/MPC-FM-1. An idea for later: MiniTraxFM or GIO there.

## Next
1. EP2MPC and Move2MPC in MPC 3 Beats, with a repeated scene, and an MPC_GM `.xpm` there; then a real MPC and an MPC Sample when someone has one.
2. MPC2MIDI (the reader is there: `readContainer`).
3. Send effects and filters for Circuit2MPC; velocity layers; MPC to EP and MPC to Move on the same pages as EP2MPC and Move2MPC.
