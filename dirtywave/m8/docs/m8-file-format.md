# Dirtywave M8 file formats

What `js/m8-format.js` writes and reads. Source: the MIT-licensed [m8-file-parser](https://github.com/Twinside/m8-file-parser), Dirtywave's manual and changelog, and real songs in that repository. **Don't get facts by running or taking apart Dirtywave's firmware:** its licence forbids reverse engineering and running it in an emulator. Copy no code from m8convert, rem8xer or other repositories without a licence.

Numbers are hexadecimal where they start with 0x. "Checked" means seen in a real song; songs load and play in the M8 app (28 Dec 2026).

## Song (.m8s), version 6.1 (written by firmware 6.2)

We write over an empty song an M8 saved (`data/m8-template.json`), so all we don't set stays as the M8 had it. Firmware 6.2 and later should open it.

| Offset | What |
|---|---|
| 0 | `M8VERSION\0`, then the version |
| 14 | directory, 128 characters (`/Bundles/NAME/` in a bundle) |
| 142 | transpose; 143 tempo, float32 little-endian; 147 quantize; 148 name, 12 characters |
| 0xEE | 32 grooves of 16 |
| 0x2EE | the song: 256 rows of 8 chains, FF empty |
| 0xAEE | 255 phrases of 16 rows of 9 bytes: note, V, instrument, then 3 times command and value |
| 0x9A5E | 255 chains of 16 times phrase and transpose |
| 0xBA3E | 256 tables |
| 0x13A3E | 128 instruments of 215 bytes |
| 0x1AD5E | EQs of 18 bytes |

- Notes: 0 is C-1, 36 is **C-4, at which a sample plays at its own speed**; 0x80 is OFF; FF is empty (checked). V is 00 to 7F.
- Commands we use: DEL 02 (delay in ticks), KIL 05, TPO 18 (whole BPM), OFF 1A (note off after so many ticks).
- 24 ticks a quarter note, 6 a step with the default groove: exactly the Circuit's six micro steps.
- Tracks play one note at a time and each goes through its own chains, so every used track needs chains of the same length in each song row.

## Sampler instrument (215 bytes; checked against a real song)

| Byte | What |
|---|---|
| 0 | type 2; 1 name (12); 13 transpose on; 14 table tick 1; 15 volume; 16 pitch; 17 fine 0x80 |
| 18 | play: 0 forward, 2 forward loop; 19 slice: 0 off, 1 the file's own; 20 start; 21 loop start; 22 length FF; 23 degrade |
| 24 | filter type, cutoff FF, resonance, amp, limit |
| 29 | pan 0x80; 30 dry 0xC0; 31 mod effects; 32 delay; 33 reverb |
| 62 | EQ, 0x80 none |
| 63 | four modulators of 6 bytes: type and destination, amount, then ADSR: attack, decay, sustain, release in ticks |
| 0x57 | sample path, 128 characters: from the card's root (`/Samples/…`), or beside a bundle's song (`Samples/…`) |

- **Loops:** the M8 uses the loop saved in a WAV (`smpl` chunk) when play is a loop mode and loop start and length are at 00 and FF.
- **Slices:** `cue ` points in the WAV with slice 01 (FILE); slice 1 is on C-1, up to 128.

An instrument file (`.m8i`) is 375 bytes: the 14-byte version, the instrument, a table (128) and an EQ (18).

## Bundles

A folder in `/Bundles` with the song and a `Samples` folder. Its paths are relative, so it can be moved anywhere.

## Measured in the M8 app (28 Dec 2026)

From Ian's WAV of RGM TEST 1 (`tests/make_test_song.mjs`; reverb on, limiter and other effects said to be off):

- A 48 kHz sample plays at the right pitch, a C-5 an octave up, and cue slices load.
- V is not a straight gain: 60, 40 and 20 are 5.6, 13.6 and 26.8 dB below 7F, about (V / 7F) ^ 2.28 (`vFor()`).
- OFF ends a sample without an envelope, with a fade of some 5 ms. OFF's value counts from the delayed note. KIL and DEL do as expected.
- An envelope's release of 0x18 lasts about 27 ms, so it is **not** in ticks (0.1 wrote ticks: too short).
- Pan 0x40: the near side stays at full level, the far side is at half (a straight line), as our preview has it.
- A sample at full scale with V 7F comes out 9.2 dB down (DRY C0, mixer as the empty song has it).
- A reverb send of 0x61 is quiet: its tail starts some 18 dB below the dry sound and falls 60 dB in about 2 s.

## Not known yet

RGM TEST 2 (`tests/make_test_song2.mjs`, comments say what each bar is for) measures V in 16 steps, the release from 8 to FF, DRY, AMP, the mixer's track volume, and the reverb and delay sends.
