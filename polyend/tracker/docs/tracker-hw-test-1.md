# Polyend Tracker hardware test 1

**Replaced by [test 2](tracker-hw-test-2.md) on 24 Dec 2026; don't use this one.** It was made before we knew the volume scale:
its step volumes of 60 to 100 play 5 to 24 dB above the sample's own level, so parts of it will distort.

The first RosettaGM project on a real Tracker. It checks that our files open, that loops don't
click, that a whole GM drum kit works as one Beat Slice instrument, and that timing and volume
columns do what the format notes say. The project is about 6.5 MB, which fits the original Tracker's
sample memory.

Built by:

```sh
python3 polyend/tracker/tools/make_test_audio.py GeneralUser-GS.sf2 /tmp/audio
node polyend/tracker/tests/make_hw_test.mjs /tmp/audio /tmp/out      # writes /tmp/out/Projects/RGM Test 1/
```

The zip (`RGM-Tracker-Test-1.zip`, in the project files under `polyend/tracker/`) holds `Projects/RGM Test 1/`,
this plan as `README.txt`, and the GeneralUser GS licence. Every note in it is synthetic.

## Before you start

1. Note the model (original Tracker, Tracker+ or Mini) and the firmware version (shown in Config, and
   when the Tracker starts). The project is saved in the Community Edition format; stock firmware may
   refuse it, and that is useful to know too.
2. Back up the SD card's `Projects` folder (or at least don't overwrite a project called
   "RGM Test 1").
3. Copy the `Projects/RGM Test 1` folder from the zip into `Projects` on the card.

## The project

Tempo 100 BPM. Song order: pattern 1, 1, 2, 3, 4.

| Instrument | What it is |
|---|---|
| 1 `001 Grand Piano` | one-shot, stereo, 2.5 s |
| 2 `017 Drawbar Organ` | forward loop, stereo. This organ repeats exactly, so **any click or pulse in a held note means the Tracker played the loop differently from how we wrote it** |
| 3 `049 String Ensemble 1` | forward loop, stereo; a layered sound held together by a crossfade, so a soft swell once a second is expected, a click isn't |
| 4 `GM Kit` | Beat Slice, 47 slices: GM drums 35 (Acoustic Bass Drum) to 81 (Open Triangle) |

| Pattern | Length | What you should hear |
|---|---|---|
| 1 | 64 steps (4 bars) | piano chords C, Am, F, G (tracks 1–3), a piano bass on every beat (track 4), kick, snare and hi-hats (tracks 5–7; the hats alternate loud and soft) |
| 2 | 64 | organ C held for 2 bars, then organ G held for 2 bars (track 1); a strings C major chord held for all 4 bars (tracks 2, 3, 8); kick on every beat |
| 3 | 64 | kick on every beat (track 5) with a hand clap on the same steps (track 6) whose Micro-move goes none, 25, 50, 75, 100, then repeats, so the clap flams later and later behind the kick; a high piano C on every beat getting quieter, volume 100 down to 10 (track 1) |
| 4 | 96 | every GM drum in order, one every 2 steps (track 5): kick, kick, side stick, snare, clap, snare, toms, hats, crash, ride… ending with a triangle |

## Checks (please note anything odd, with the pattern and step)

1. **Opening:** does the project open without an error? Do the instrument list and track names
   (Keys 1–3, Bass, Kick, Snare, Hats, Keys 4) appear?
2. **Song:** in Song mode, does it play 1, 1, 2, 3, 4?
3. **Loops (pattern 2):** any click, gap or pulse in the held organ notes? In the strings?
   Open instrument 2 and look at the loop points in the Sample Playback screen: do they look like a
   short section about a third of the way in?
4. **Drum kit (pattern 4):** does each step play a different drum, in the GM order? Any slice
   that starts with a bit of the previous drum, or is cut off?
5. **Micro-move and volume (pattern 3):** does the clap move later step by step, at most about a
   16th note behind the kick? Does the piano get steadily quieter?
6. **Stereo:** are the samples shown as stereo, and does the organ sound wider than mono?
7. **Memory:** what does the sample memory bar show with the project loaded?
8. **Save round trip:** save the project (plain Save), then send back the whole
   `Projects/RGM Test 1` folder. Comparing it with what we wrote shows what the firmware changed.
9. If you can: render the song to a WAV with the Tracker's export and send it, so we can listen too.

## Results

(none yet)
