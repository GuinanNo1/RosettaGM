# Polyend Tracker file formats (Community Edition 1.x)

What `polyend/tracker/js/ptfile.js` reads and writes, and where each fact comes from. Unlike every
other RosettaGM device, nothing here is reverse-engineered: Polyend published the firmware as
Tracker Community Edition (CE), <https://github.com/polyend/tracker-ce> (MIT, with a clause
against whole-application commercial clones). The Tracker saves its files as raw C structs, so
the layout is whatever the ARM compiler makes of those structs.

**How the numbers here were made.** `polyend/tracker/tools/dump_layout.py <tracker-ce checkout>`
compiles a small file against the CE headers with `arm-none-eabi-g++` (Cortex-M7, as for Tracker+
and Mini) and reads every offset and size out of the assembly into
`polyend/tracker/data/tracker-layout.json`. It also records the bytes of the firmware's own
`defaultInstrumentParams` and of `cFileManager::getDefaultValues()` (built and run on the host
from a temporary copy). `polyend/tracker/tests/tracker_format.mjs` checks our offsets against the JSON
and our defaults against those bytes. Re-run both after a CE update. All values are little-endian.

Checked against CE `main` of 8 Dec 2026 (firmware 1.1.0 beta; project structure version 18,
instrument 9, pattern 6). **Nothing has been tested on hardware yet** (see the status note).

## Devices

One source tree builds all three: the original Tracker (NXP MK66, Cortex-M4F) and Tracker+ / Tracker
Mini (NXP i.MX RT, Cortex-M7). The file layouts are the same on all three: both cores use the
same ARM struct layout, and CE saves 16-track patterns everywhere.

| | Original Tracker | Tracker+ / Mini |
|---|---|---|
| Sample RAM (`SAMPLE_MEMORY_SIZE`) | 11.25 MB | about 53.8 MB (CE 1.1.1) |
| Stereo samples | yes | yes |
| SD streaming of samples ≥ 256 KB (CE) | one-shot and loops | also slice and beat slice |
| Synth tracks (`.psyn` engines) | no | 3 parts |
| CRC checked on load | standard CRC-32 computed | writes 0 (stub); CE doesn't reject either way |

## SD card layout

```
Projects/<name>/project.mt
Projects/<name>/patterns/pattern_01.mtp … pattern_255.mtp
Projects/<name>/instruments/<slot> <name>.pti      slot 1..48, e.g. "1 001 Grand Piano.pti"
```

The firmware lists `instruments/` and keeps files named one or two digits (1..48), a space, a name
and `.pti`; anything else in the folder is ignored (`SdDir::createInstrumentsList`). Old projects used `instrument_NN.mti` plus a WAV; CE still
reads those but saves `.pti`. Opening a project copies it to `Workspace/` and works there.

## Common header (16 bytes)

| Offset | Size | Field |
|---|---|---|
| 0 | 2 | id: `MT` project, `TI` instrument, `KS` pattern |
| 2 | 2 | type: 0 project, 1 instrument, 2 pattern |
| 4 | 4 | firmware version that saved it (major, minor, patch, beta; 255 = release). Patterns and instruments repeat the major number in byte 7. |
| 8 | 4 | structure version, the same number four times |
| 12 | 2 | size: the whole file for projects and patterns; the 372-byte instrument struct for `.pti` |
| 14 | 2 | padding |

Each file ends its struct part with a CRC-32 (zlib polynomial) over everything before it.

## Instrument: `.pti` (392 bytes + audio)

16-byte header, 372-byte `strInstrument`, CRC-32 of the first 388 bytes, then the audio as
signed 16-bit PCM at 44.1 kHz. **Stereo is planar**: all left frames, then all right frames. The
firmware decides stereo by size: audio bytes = 4 × `length` means stereo, otherwise mono.

`strInstrument` (offsets from the start of the struct; add 16 for the file):

| Offset | Size | Field |
|---|---|---|
| 0 | 1 | isActive |
| 4 | 1 | sample type (0 WAV, 1 wavetable) |
| 5 | 32 | file name (shown as the instrument name; the `.pti` stem when saved) |
| 40 | 4 | address (RAM pointer, meaningless in a file) |
| 44 | 4 | length in frames (per channel) |
| 48 | 2 | wavetable window size (2048) |
| 52 | 4 | wavetable window number |
| 56 | 4 | name[4]: unused except `name[3] = 'S'` = prefer SD streaming |
| 60 | 1 | play mode: 0 one-shot, 1 forward loop, 2 backward loop, 3 ping-pong, 4 slice, 5 beat slice, 6 wavetable, 7 granular |
| 62, 64, 66, 68 | 2 each | start, loop start, loop end, end points (0..65535, see below) |
| 72 | 4 | wavetable current window |
| 76 | 6 × 20 | envelopes: volume, panning, cutoff, wavetable position / granular length, granular position, finetune. Each: f32 amount, u16 delay, attack, hold, decay, f32 sustain, u16 release, u8 loop (0 ADSR, 1 LFO, 2 WT env, 3 WT LFO), u8 enable |
| 196 | 6 × 8 | LFOs: u8 shape, speed, wtBend, wtSust, f32 amount |
| 244 | 4 | cutoff (f32 0..1) |
| 248 | 4 | resonance (f32) |
| 252 | 1 | filter type (0 LP, 1 HP, 2 BP) |
| 253 | 1 | filter enable |
| 254, 255 | 1 each | tune (semitones), finetune (int8) |
| 256 | 1 | volume (default 50) |
| 258 | 2 | glide |
| 260 | 2 | panning (int16, 50 = centre) |
| 262 | 1 | delay send |
| 263 | 1 | slice Play Thru (CE) |
| 264 | 48 × 2 | slice points |
| 360 | 1 | number of slices |
| 361 | 1 | selected slice |
| 362 | 6 | granular: u16 grain length, u16 position, u8 shape, u8 loop type |
| 368 | 1 | reverb send |
| 369 | 1 | overdrive |
| 370 | 1 | bit depth (16) |
| 371 | 1 | tune resample (int8) |

**Points.** Start, end, loop and slice points are fractions of the sample length, not frames:
the firmware computes `frame = (uint32)((float)point * ((float)length / 65535.0f))` in 32-bit
floats. `ptfile.js` has `pointToFrame()` (the same sum) and `frameToPoint()`, which finds the point
that lands on a wanted frame. A frame can be up to `length / 65535` away from the nearest point:
for a click-free loop, render the sample so that the loop frames are reachable.

**Snap to zero.** With the project's *Snap to zero* on (the default), the firmware moves each loop
point to the nearest zero crossing of the **left channel** within 64 point steps either side,
unless it already sits on one. GM loops should start and end on a left-channel zero crossing.

**Pitch.** A sample plays at its own pitch on note 60; the table covers notes 0..119.

**Beat slice.** Note 24 + *n* plays slice *n* (up to 48 slices), which fits GM drum notes 35..81
(47 sounds) in one instrument.

## Pattern: `pattern_NN.mtp`

| Offset | Size | Field |
|---|---|---|
| 0 | 16 | header (`KS`, type 2, structure version 6, size 16432) |
| 16 | 4 | f32, unused (the firmware sets 100) |
| 20 | 4 | f32, unused (50) |
| 24 | 4 | reserved |
| 28 | 16 × 1025 | tracks 1–8 sample, 9–16 MIDI (and synth on Tracker+ / Mini) |
| 16428 | 4 | CRC-32 of bytes 0..16427 |

Track: u8 length − 1 (0..127), then 128 steps of 8 bytes:

| Offset | Size | Field |
|---|---|---|
| 0 | 1 | note (int8): 0..127, −1 empty, −2 fade off, −3 cut, −4 note off |
| 1 | 1 | instrument: 0..47 sample instruments, 48..63 MIDI channels 1..16 |
| 2 | 2 | FX 1: type, value |
| 4 | 2 | FX 2: type, value |
| 6 | 1 | volume (int8): 0..100, −1 = none (MIDI velocity = volume × 127 / 100) |
| 7 | 1 | micromove (int8): 0..100, −1 = none |

Version 5 (stock firmware) has 6-byte steps (no volume or micromove). Its files are 12336 bytes
with 16 tracks (Tracker+ / Mini) or 9260 bytes with 12 tracks; CE also reads 12-track version 6
files (12332 bytes). **Once CE saves a project, stock firmware can't open its patterns.**

**Timing.** 4 steps per beat at the project tempo. Each step is 48 sequencer ticks; micromove
*m* delays the note by `map(m + 1, 0, 100, 1, 48)` ticks, so it can only push a note later,
by up to one step.

**FX types** (`Sequencer::enFxType`, in order from 0): none, off, micromove, roll, chance,
random note, random instrument, random volume, CC A–E, break pattern, MIDI chord, tempo (value ×
2 = BPM), random value, swing, volume, glide, gate length, arp, position, volume LFO, panning LFO,
slice, reverse, low-pass, high-pass, band-pass, delay send, panning, reverb send, finetune LFO,
microtuning, filter LFO, position LFO, CC F, overdrive, bit depth, tune, slide up, slide down, amp
envelope, filter envelope, granular length. Value ranges per type are in
`mtSequencer_patternEdit.cpp` (`getFxMax`, `getFxDefault`, and the display functions).

## Project: `project.mt` (2324 bytes)

16-byte header (`MT`, type 0, structure version 18, size 2324), `strMtProjectRemote` (2304 bytes),
CRC-32 of bytes 0..2319.

| Offset in file | Size | Field |
|---|---|---|
| 16 | 255 | song playlist: pattern numbers 1..255, 0 ends the list |
| 271 | 1 | playlist position |
| 272 | 1792 | `strMtValues`: tempo (f32 at +176), pattern length (+180), track names (8 × 21 at +792), track volumes (+960, default 86), mutes (+28), reverb (4 × f32 at +776), delay, limiter, EQ, MIDI instruments (16 × 16 at +1005), MIDI track names (8 × 8 at +1267), snap to zero (+1266), synth parts (3 × 64 at +1596), max tracks mode (+1789, 3 = 16 tracks), and the used-pattern bitmaps (+521 sample, +1331 MIDI, one byte per pattern) |
| 2064 | 33 | project name |
| 2097 | 222 | project path (parent folder, e.g. `/Projects`) |

Every `strMtValues` offset is in `tracker-layout.json`. `writeProject()` starts from the firmware's
`getDefaultValues()` (checked byte for byte by the tests), adds the three default synth parts
(`Synth::initSynthPartSettings`: gain −9 dB, one voice, engine types 3/0/2, patch "Init"), and can
also start from a project it read, keeping every byte it doesn't change. The firmware upgrades older
files by their structure version; if the size field isn't 2324 it also drops the stored name and
path and shows the project as "Unsaved Project".

The 48 instruments are not in `project.mt`: each is its own `.pti`.

## What the firmware already imports

`.mod` and `.it` modules (one sample per instrument; multisample IT instruments collapse to one
sample) and WAV files at any bit depth and rate (resampled to 44.1 kHz). It exports `.mod`.

## What the firmware does with the values (CE 1.1.1, read 24 Dec 2026)

Worked out from the source for MIDI2Tracker; none of it has been measured on a Tracker.

- **Struct layouts are unchanged** from CE 1.0's project 18, instrument 9 and pattern 6 (`tools/dump_layout.py` gives the
  same JSON). 1.1.1 checks instrument files more strictly (header, type, version, size); ours pass those checks.
- **Volume:** 50 is 0 dB and each step is about 0.48 dB, so 1 is -24 dB and 100 is +24 dB. A step's volume **replaces** the
  instrument's; it isn't multiplied with it. Extra headroom (on in new projects) halves every sample. Pan is linear, 50 is the middle.
- **Pitch:** a sample plays at its own pitch on note 60, which the Tracker shows as C5. Tune reaches 24 semitones either way,
  and Tune resample is added to it. Notes stop at 119.
- **Micro-move** m delays a note, or a note off, by `trunc((m + 1) * 47 / 100) + 1` of the step's 48 ticks. The original
  Tracker's version differs by up to a tick.
- **Gate length** v ends a note after `v * 47 / 100` ticks.
- **Tempo effect** v sets 2v BPM, for v from 5 to 200, and lasts until playback stops. **A value of 4 or less stops playback.**
- **Snap to zero** moves each loop point to the nearest zero crossing within 64 frames, each on its own, so it can change a
  loop's length. `cutZone()` in `tgm.js` moves both loop ends to the same crossing of the wave first, and the test runs the
  same search over every loop to show that none moves.
- **Beat Slice:** note 24 + n plays slice n, so General MIDI drum g is on Tracker note g - 11 in a TrackerGM kit.
