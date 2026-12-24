# Polyend Tracker hardware test 2: TrackerGM and MIDI2Tracker

A made-up General MIDI song, converted by MIDI2Tracker 0.1. It takes the place of
[test 1](tracker-hw-test-1.md), which was never tried and plays some notes far too loud. It takes about 15 minutes.

Zip: `RGM-Tracker-Test-2.zip` (project files, `trackergm/`), with the project, the MIDI file it came from, and these
steps. Made by `node polyend/tracker/tests/make_hw_test2.mjs <out>`. It uses 4 MB of sample memory, so it fits every model.

## Before you start

- The Tracker needs Polyend's **Community Edition firmware 1.1 or later**. Note the model (Tracker, Tracker+ or Mini) and
  the version.
- Copy `Projects/RGM Test 2` from the zip into the `Projects` folder on the SD card. It doesn't touch other projects.
- **Turn the volume down for the first play.** Levels have only been worked out on a computer.

## Steps

Open the project (File, Open Project), then play the song from the start.

| Song slot | Pattern | What you should hear |
|---|---|---|
| 1 | 1 | Piano chords (left), bass, flute tune (right) getting louder through each bar, kick, snare and hi-hat, at 110 BPM |
| 2 | 2 | A held organ note, 2 bars, then a higher one, over held strings and a kick on every beat |
| 3, 4 | 3, 3 | The first section again, twice |
| 5, 6 | 4, 5 | The tempo drops to 80. Every drum of the kit, one after the other, from kick to triangle |

Please answer:

1. **Does it open** without an error, with 10 instruments and the track names filled in?
2. **Do the sounds match their names**, and are piano, bass and flute in tune with each other?
3. **Pattern 2: do the held notes stay steady?** Any click, buzz or pitch change that repeats?
4. **Drums: does each drum start cleanly**, with nothing of the drum before or after it? In every second bar of
   pattern 1 the snare is a little late on purpose.
5. **Do notes stop cleanly?** Nothing should hang on after the pattern moves on.
6. **Levels:** does anything distort, or is a part much too loud or quiet?
7. **Does the tempo drop** at song slot 5, and is it 110 again when you start the song over?
8. Save the project on the Tracker, and send the saved `Projects/RGM Test 2` folder back. A recording or an exported WAV
   of the song helps most of all.

Then, if there's time, make a song of your own:

9. Open <https://guinanno1.github.io/RosettaGM/polyend/tracker/midi2tracker/>, load any General MIDI file, press **Play preview**, pick your
   model, and download the project. Does the Tracker sound like the preview? Send the MIDI file if something is wrong.
10. From the TrackerGM page, load one `.pti` and one drum kit into a project of your own. Does C5 play middle C? Does
    C#2 play the kick and D#2 the snare on the kit?

If it doesn't open, a photo of the message and the firmware version are all we need.
