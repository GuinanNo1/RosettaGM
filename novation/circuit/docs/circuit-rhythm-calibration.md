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
| THD % | 3 | 8 | 15 | 25 | 36 | 47 | 54 | 56 |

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

## Not measured yet
Reverb type/decay/damping and delay time/feedback (NRPN), the Dipper (side-chain), the Grid FX
(CC 39-65), playback modes and reverse, and the master compressor.
