# Circuit Rhythm calibration (measured 19 Dec 2026)

Measured on Ian's Circuit Rhythm by MIDI CC, for RhythmDECK. Every take played track 1 (note 36 on
channel 16) from the SWEEPS project (sample slot 0 = sine C4, slot 1 = white noise, from
`Circuit Tracks Lab/cal9`), with one CC changed from its default. Audio was Flow 8 inputs 5/6 at
0 dB, with the master compressor off. Raw numbers: `rhythm-calibration.json`, kept on Ian's Mac (not in the repo). Scripts:
`tools/rhythm-calibration/` (`calibrate_rhythm.py` records, `analyse_rhythm.py` analyses). CC map:
Circuit Rhythm Programmer's Reference Guide v5.2. **MIDI Note/CC Rx must be on in Setup view.**

The formulas below are what RhythmDECK should use. `v` is the 0-127 CC or stored value.

## Level and velocity (CC 29, note velocity)
Both are **linear amplitude**: `gain = v / 127`, i.e. `20*log10(v/127)` dB. 0 is silent.
At the default level of 100 that is -2.1 dB. Measured to within 0.2 dB from 8 to 127, and velocity
follows the same curve exactly (1 gives -42 dB, 64 gives -6 dB). Treat the two as multiplied together.

## Pan (CC 30, 64 = centre)
**Linear balance, not constant power**: the near side stays at full level and the far side fades.
- Right of centre: `L = (127 - v) / 63`, `R = 1`.  Left of centre: `L = 1`, `R = v / 64`.
- Measured: 80 gives L -2.8 dB, 96 gives L -6.4 dB, 112 gives L -12.7 dB, 127 fully right. Mirrored on the left.
- So a centred track is not dipped at all (no -3 dB pan law).

## Tune (CC 21, 64 = 0, range 4-124)
**0.2 semitones per step**: `semitones = (v - 64) / 5`, so 4 is -12 and 124 is +12 (exact to 0.01).
The guide's "-60...60" display is in fifths of a semitone, not semitones.

## Sample start and length (CC 22, 23)
Both are linear across the sample: start = `v/127` of the sample and length = `v/127` of the sample
(1.8 s sample: length 64 gave 0.91 s, start 64 left 0.90 s). Start 120 still plays the last ~0.1 s.

## Slope (CC 24, 64 = flat)
64 to 96 is flat. Below 64 the sample fades out and above 96 it fades in:
- 48: about -2 dB every 0.2 s (a gentle fade, -17 dB after 1.6 s). 32: falls about 9 dB per 0.2 s (gone by ~0.9 s). 16: about 0.2 s. 0: a ~50 ms click, 7 dB quieter.
- 112: about 0.2 s fade-in. 127: slow fade-in (-9 dB at 0.2 s, -1 dB at 1 s).

## Track filters (CC 27 LP, CC 26 HP, CC 28 resonance)
-3 dB corner on white noise:
| v | 40 | 48 | 56 | 64 | 72 | 80 | 88 | 96 | 104 | 112 | 120 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| LP Hz | <40 | 140 | 250 | 420 | 667 | 1060 | 1780 | 3180 | 5660 | 10700 | 13500 |
| HP Hz | 177 | 281 | 445 | 707 | 1190 | 1890 | 3180 | 5660 | 9510 | >14k | >14k |
- LP: `Hz ~ 420 * 2^((v - 64) / 11)`. HP: `Hz ~ 707 * 2^((v - 64) / 10.7)`. Both are about one octave per 11 steps.
- LP 0 is about -42 dB on noise, not silent. HP 127 is about -30 dB. HP below ~32 does nothing audible.
- **Resonance belongs to the LP filter only.** With LP at 64 the peak sits at the LP corner (530 Hz):
  32 gives +2.5 dB, 64 gives +6 dB, 96 gives +12 dB, and 127 gives +28 dB (near self-oscillation, +19 dB overall).
  With LP open, high resonance rings at about 20 kHz and still adds level (+17 dB overall at 127),
  even though the HP filter shows no peak.

## Distortion (CC 25), C4 sine
| v | 16 | 32 | 48 | 64 | 80 | 96 | 112 | 127 |
|---|---|---|---|---|---|---|---|---|
| level dB | +0.3 | +0.8 | +1.3 | +2.1 | +2.8 | +3.4 | +3.8 | +4.0 |
| THD % | 2.4 | 6 | 11 | 19 | 28 | 36 | 41 | 43 |

The THD row was corrected on 24 Dec 2026: the analysis had read it 1.31 times too high (3, 8, 15, 25, 36, 47, 54, 56). Corrected,
it agrees with calibration set 9 (`circuit-rhythm-format.md`), recorded separately, to 0.3 dB. At 127 the sine is
almost a square wave (harmonics 2-10 of a square are 43%), 4 dB louder than the clean sine: a clipper whose
ceiling stays near the sine's peak. The exact
curve is under Effects below.

## FX sends (CC 31 reverb, CC 32 delay)
Both are **linear amplitude** (+6 dB per doubling), at the SWEEPS project's reverb and delay settings and 60 BPM.
Wet tail relative to the dry hit (short noise burst): reverb 16 -57 dB, 32 -50, 64 -44, 127 -38;
delay 16 -34, 32 -28, 64 -22, 127 -16. The first delay echo came 0.45 s after the hit.
Model each send as `wet = v / 127` into the FX bus. The absolute wet level depends on reverb type, decay and delay feedback, which these takes did not sweep.

## Master filter (CC 79 on channel 16, 64 = off, resonance CC 71 default 30)
Below 64 it is a low-pass and above 64 a high-pass. At the default resonance there is a ~+1 dB bump at the corner.
| v | 16 | 24 | 32 | 40 | 48 | 56 | 64 | 72 | 80 | 88 | 96 | 104 | 112 | 120 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Hz | 140 LP | 334 LP | 749 LP | 1780 LP | 4000 LP | 9510 LP | off | <150 HP | 198 HP | 445 HP | 944 HP | 2000 HP | 4490 HP | 10100 HP |
- LP: `Hz ~ 749 * 2^((v - 32) / 6.8)`. HP: `Hz ~ 944 * 2^((v - 96) / 7.1)`. That is twice as steep per step as the track filters.
- The extremes: 0 is about -70 dB (closed) and 127 about -9 dB on noise.

## Effects (recorded 27 Dec 2026)
`tools/rhythm-calibration/calibrate_fx.py` on Ian's Circuit Rhythm: 268 takes, project at 90 BPM. The laws are in
`js/rd/fxlaws.js` (RhythmDECK 0.13), the numbers they are checked against in `tests/rd_fx.mjs`. 52 takes were
recorded again or added that evening (287 in all). Recordings and summary stay on Ian's Mac.

**Distortion.** `y = (1 + k) x / (1 + k |x| / 0.568)`, x = sample value (full scale 1), k from the table `DIST`. All
harmonics to the 9th within 0.7 dB at nine settings. A tanh curve is wrong: its high harmonics are far too weak. It comes
straight after the sample: velocity, level and the LP filter change its result without changing its harmonics' make-up.

**Reverb.** The tail falls at `type scale * (decay rate + extra per band from damping)` dB a second. Decay at 64, damping
64, about 1 kHz: 0.34, 0.64, 0.74, 1.22, 1.22, 2.0 s for the six types. High damping is bright; damping 0 is silent.
Starts after 23, 37, 11, 51, 25, 133 ms. Left and right are unrelated for every type. Model against recordings: about
1.2 dB RMS below 4 kHz, 2 to 2.5 dB above; at decay under 16 the tail is up to 6 dB too quiet. Decay above about 112
(measured at 127 for types 0, 2 and 5) and damping under 32 (measured at 8) have their own corrections. A mono sine gives about the level a stereo noise does.

**Delay.** One line a side, each fed by its own side; the first echo is as loud as the dry sound.
Free time = 5.341 ms a step (127 = 0.678 s, the longest). Sync 1-19 are note values, one that doesn't fit plays as the
longest that does; 20-35 play as 1/32 triplets. Each trip: times feedback / 128, turned upside down, and about 2.9 dB off above
11 kHz. L/R Ratio moves only each side's first echo; the later ones all follow after the full time. Width 0 = both
sides equal. Slew: the time moves at a steady `0.262 * e^(-0.0467 (v - 64))` seconds of delay a second.

**Grid FX**, before the Master Filter, in the order of their types: Auto Filter, then Digitise, then Phaser, then Vinyl Sim (measured; the first three assumed).
- Auto Filter: type 0 = LP 24 dB, 1 = BP 12 dB, 2 = BP 24 dB, 3 = HP 12 dB. LP corner 787.5 Hz at 64, an octave every 13.25 steps (as the Master
  Filter over twice the range); BP and HP 382 Hz at 64, their other values assumed to follow the same steps. 1/Q = 1.41 less 0.0078 (LP, each stage), 0.0031 (BP),
  0.0089 (HP) per step of resonance. Shapes: triangle, falling saw, square, in octaves. Amount 64 = no sweep; 32 and 96 = 2.0 octaves either way, 127 = 6.05
  (a power law between, assumed). Rates as the Phaser's.
- Beat Repeat starts at the press; the first piece passes, then repeats. Wet/Dry 127 = fully dry.
- Reverser starts at the press; rates 0-3 are pieces of 1/16, 1/8, 1/4 and 1/2.
- Gater is open for half of each cycle and does not start at the press.
- Digitise holds each value for (sample rate + 1) / 2 samples of 48 kHz, unsmoothed; steps of (bits + 1) / 1000 of full scale, none at zero.
- Phaser: eight first-order all-passes with feedback; the sweep is a triangle squared, downwards from the centre. Rates 1-9 are
  1/16T, 1/16, 1/8T, 1/8, 1/4T, 1/4, 1/2, 1 bar, 2 bars; 10-13 are 4, 6, 8 and 16 bars. Within 1 dB below 6 kHz; with feedback, notches above that are up to 8 dB too deep.
- Vinyl Sim: a resonant LP with an HP and narrowed sides; wobble is a delay wandering over up to 22 ms; about 1.5 crackles a
  second whatever the setting; hiss up to -51.5 dBFS (RMS). Hiss and crackle come after its filter.

The Gater's and the sweeps' clock is the sequencer's. A latched Gater starts open each time Play is pressed (Ian, on the
Rhythm, 27 Dec 2026; RhythmDECK does the same). A MIDI Start without MIDI clock stops that clock where it is. With the
sequencer stopped the clock runs on, and a press can land in a shut half (5 of the 12 recorded rates did).

Still open: where in its cycle a sweep begins, and which way a negative Auto Filter amount starts.

Controls, from the Programmer's Reference Guide v5.2, all on channel 16:
- NRPN 1:n: delay time 6, sync 7, feedback 8, width 9, L/R ratio 10, slew 11; reverb type 18, decay 19, damping 20; FX bypass 21; master compressor on/off 22, attack 23, release 24.
- Grid FX (CC, range, default). On/off: Beat Repeat 39, Reverser 42, Gater 44, Auto Filter 46, Digitise 53, Phaser 56, Vinyl 60.
  Beat Repeat rate 40 (0-10, 5), dry/wet 41 (0). Reverser rate 43 (0-3, 2). Gater rate 45 (0-11, 5).
  Auto Filter type 47 (0-3, 0), frequency 48 (80), LFO amount 49 (40), LFO shape 50 (0-2, 0), LFO rate 51 (0-13, 8), resonance 52 (63).
  Digitise bits 54 (30), sample rate 55 (30). Phaser rate 57 (0-13, 7), depth 58 (64), feedback 59 (0), centre 64 (0).
  Vinyl filter 61, wobble 62, crackle 63, hiss 65 (all 64).
- In a project (tail +952) the values after the type are, in order: Beat Repeat rate, wet/dry; Reverser rate; Gater rate; Auto Filter rate, type, frequency, shape, amount, resonance; Digitise bits, sample rate; Phaser rate, depth, feedback; Vinyl filter, wobble, crackle, hiss.

## Not measured
The Dipper (side-chain), playback modes and reverse, and the master compressor.
