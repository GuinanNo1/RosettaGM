# MIDI2Move: first hardware test (6 Dec 2026)

MIDI2Move Sets have played in Live 12 Lite but never on a Move. These three Sets check the
Move Set writer before Circuit2Move and EP2Move are built on it. They come from short test
MIDI files written for the purpose (no songs), made by `ableton/move/tests/make_hw_tests.mjs`
with MIDI2Move alpha 0.10's core and MoveGM v0.3/v0.4 presets (4-bar scenes, kit GM Kit Standard).
Copies of the Sets and their MIDI files: project files `ableton/move/midi2move-hw-tests/`.

## First result: upload rejected, then fixed (6 Dec 2026)
Ian's Wii Shop Set (3/4, made with alpha 0.9, schema 1.8.2) failed on move.local with "Failed to upload invalid Set".
Patched copies: A = 1.8.3 + 3/4 and B = 1.8.3 without a time signature both uploaded; C = 1.8.2 without a time
signature did not (inferred from Ian's "A and B load"). So the Move rejects the 1.8.2 label itself, and 3/4 Sets work
with 1.8.3. alpha 0.10 writes 1.8.3. Ian's Move firmware supports time signatures (recently added).

## Results (6 Dec 2026, Ian's Move)
All three test Sets (alpha 0.10, schema 1.8.3) uploaded and played as planned: Test 1 "great", Test 2 "good",
Test 3 "good". Sampler tracks, a polyphonic pad track, a pitch-bent chromatic pad, kit pad order, drum folding,
timing, velocity and Drift presets all work on the hardware.

## Getting them onto the Move
move.local > **Sets** > upload the `.ablbundle` (the Move holds 32 Sets). Then open the Set
on the Move and launch scenes A, B, C (D) in order. Note anything that fails to upload or load
first: that is the most important result.

## Test 1: Sounds (120 BPM, scenes A B C)
Tracks: 1 Drums + Vibraphone on pad 51 (chromatic pad), 2 Acoustic Grand Piano, 3 Fingered Bass,
4 String Ensemble 1 as a pad track (4 pads, 36-39, playing chords).
- **A**: C, Am, F, G with a vibes melody. Right instruments? Levels roughly balanced?
- **B**: each instrument plays C alone for one bar: piano C4, bass C2, strings C5, vibes C5.
  All should be the same note in different octaves.
- **C**: all four play a C major scale up and down together. Any part out of tune or in the wrong
  octave stands out here. Strings come from 4 drum pads, vibes from 1 pitch-bent pad.

## Test 2: Drums and timing (100 BPM, scenes A B C D)
Track 1 Drums, track 2 Woodblock, tracks 3-4 empty (an empty track must load too).
- **A**: notes 36 to 51, one per beat: every kit pad in order, starting at the bottom-left pad.
- **B**: 16 GM drum notes outside 36-51, each folded onto a kit pad: 35 kick, 52 China and 55
  splash and 57 crash 2 to crash, 53 ride bell and 59 ride 2 to ride, 54 tambourine and 69 cabasa
  to pedal hat, 56 cowbell and 75 claves and 76 woodblock to rim, 58 vibraslap and 81 open triangle
  to open hat, 60 hi bongo to high tom, 61 lo bongo to high-mid tom, 80 mute triangle to closed hat.
- **C**: kick and woodblock together on every beat: they should sound as one hit, no flam. 16th hats
  with an accent pattern (loud, soft, medium, soft); bar 4 has triplet hats.
- **D**: 64 snare 16ths rising from very soft to full velocity: should get smoothly louder.
- The Move's tempo display should read 100.

## Test 3: Drift (110 BPM, scenes A B C)
Tracks: 1 Drums, 2 Synth Bass 1 (Drift), 3 Warm Pad (Drift), 4 Saw Lead (Drift).
- **A**: bass and pad. **B**: adds the lead melody. Do the Drift presets sound like the pack's
  Drift presets do when loaded by hand?
- **C**: bass C2, pad C4, lead C5 alone for one bar each, then all together: same note, in tune.

## What to report
For each Set: uploaded and loaded (yes/no), and any scene that sounds wrong, with the track.
