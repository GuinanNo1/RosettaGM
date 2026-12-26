# MPC project and program files

Written by `js/mpc-format.js`. "Seen" means found in a file saved by a real MPC; "SDK" means documented by inMusic; "guess" means
nobody has checked it. "Confirmed" means a file of ours behaved that way in Akai's own software.

Confirmed 26 Dec 2026 in MPC 3 Beats on a Mac, with a MIDI2MPC project for MPC 3 (a drum and four keygroup tracks, three sequences of 8 bars):
the container, the project folder, the sequences and the song. Not confirmed: `.xpm` files on their own, and anything for the MPC Sample.

Sources, all MIT: inMusic's [mpc-sdk](https://github.com/inmusic-software/mpc-sdk) (documents .xpj, .xpm and .xty), the Live III projects in
[mpc-mate](https://github.com/brcina/mpc-mate), the Force files in [forceKitMaker](https://github.com/smarbos/forceKitMaker) and the MPC Sample project in
[ugc-tools](https://github.com/jorgb/ugc-tools). `tools/make_templates.py` turns those into `data/mpc3-template.json` (3.10.1.12) and
`data/mpc-sample-template.json` (1.3.0.12): one empty example of each object, without names, samples or effects.

## Container
Gzip. Five text lines, `ACVS`, the version, `SerialisableProjectData` or `SerialisableProgramData`, `json`, `Linux`, then JSON.
- A decimal must keep its point (`1.0`, not `1`) and `9223372036854775807` must stay exact, so the templates mark such numbers as strings starting `\u0001`.
- Every field of the template is written, in its order.

## Folders
- Project: `Name.xpj` beside `Name_[ProjectData]/`, which holds the WAVs. Program: `Name.xpm` beside `Name_[ProgramData]/`.

## Project (.xpj)
- 960 pulses a quarter. Up to 128 sequences. Tracks own their program (MPC 3). The mixer's buses are tracks too.
- A sequence's `loop`: with it on, MPC 3 Beats repeats the sequence for ever in Song mode too (confirmed 26 Dec 2026), so we write `false`. A clip's own
  `loop` stays on, as in saved projects.
- Insert effects: `mixable.inserts.effects`, a list of `{index, plugin, enable}`. The main output is written twice, in `mixer.outputs[0]` and as the track "Out 1/2",
  and a saved project (mpc-mate's Berlin-35) has the same effects in both.
- A built-in effect's `state` is `<bytes>.<text>`, 6 bits a character, lowest bits first, alphabet `.A-Za-z0-9+`. Inside: `ACVS`, program number, 64-byte name, 1, the number of
  settings, each setting as a float from 0 to 1, then `Init\0PRESETNAME` and a length. AIR Limiter (123 bytes, 6 settings): gain -12 to 36 dB, ceiling -24 to 0 dB, look ahead 0 to 20 ms,
  release 10 ms to 10 s (logarithmic), LF Mono 10 Hz to 1 kHz, and one unknown (0). The ranges are from Akai's MPC X manual, and the defaults fit them.
- A sequence has a clip for every track, buses included, sorted by name.
- Song: items of `{ version, item: { sequenceIndex, repeats } }` (SDK; the saved projects we have all had empty songs). Confirmed 26 Dec 2026:
  MPC 3 Beats plays our song list in order. We have only tried `repeats` of 1.

## Programs
- Drum: 128 instruments (pads). Pad A01 is note 36, then up a semitone a pad, wrapping to note 35 on H16.
- Keygroup: `instruments` has `numKeygroups` entries, each with its low and high note. A layer's `rootNote` is the MIDI note + 1.
- Eight layers in each instrument; we use the first.
- Loop: `sliceIndex` 128 with `sliceInfo` LoopMode, LoopStart and End, and a `smpl` chunk in the WAV.
- Fader 0.7079 is 0 dB, on a squared law. Envelope times are taken as `30 s × e^(7(v-1))`, MPC 3's portamento curve (guess: check releases by ear).

## MPC Sample
The same container and most of the same fields, but one program of 128 pads and no keygroups. 32 stereo voices, 128 sequences of 1 to 128 bars.
Tuning is limited to two octaves each way. It doesn't list MIDI file import.
