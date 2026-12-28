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

An instrument file (`.m8i`) is 357 bytes: the 14-byte version, the instrument (EQ byte 80 for none; files from before firmware 4.1 have FF) and a table (128). One with an EQ has its 18 bytes after that (375).

**Byte 13, the last of the version, is the kind of file:** 00 a song, 10 an instrument, 20 a theme, 30 a scale (the same in all 183 instruments, 94 songs, 2 themes and 1 scale we have). Our 0.1/0.2 instruments were marked 00 and had an EQ block, and crashed the M8 app. An instrument saved by Ian's M8 app is 357 bytes with version `02 06 00 10` and EQ 80, so that is what we write; marked 10 but with EQ FF it says "failed to load instrument".

## Bundles

A folder in `/Bundles` with the song and a `Samples` folder. Its paths are relative, so it can be moved anywhere.

## Measured in the M8 app (28 Dec 2026)

From Ian's renders of RGM TEST 1 and 2 (`tests/make_test_song.mjs`, `make_test_song2.mjs`; limiter said to be off). A render of a whole song (VOODOO PEOPL 0.1) then followed our model of it within a fraction of a dB, with no drift.

- A 48 kHz sample plays at the right pitch, a C-5 an octave up, and cue slices load.
- **V**, dB below 7F: 08 -43.7, 10 -37.6, 20 -26.8, 30 -19.2, 40 -13.6, 50 -9.2, 60 -5.6, 70 -2.5 (all 16 steps are in `m8-format.js`).
- **DRY, the reverb and delay sends and the mixer's track volumes: 0.24 dB a step.** A reverb send of FF gave 6 dB less than that, so we stay at C0 or below.
- **Level:** a full-scale sample at V 7F with DRY C0 and the mixer at E0 comes out 9.2 dB down. We set the master volume to FF. 
- **Envelope release** falls evenly in dB. To -60 dB: 18 28 ms, 30 55 ms, 60 0.2 s, 90 0.73 s, C0 2.7 s, FF 15 s (3.68 times as long every 48 steps). It is in real time: the same at 120 and 240 BPM.
- OFF ends a sample without an envelope with a fade of some 5 ms. OFF's value counts from the delayed note. KIL and DEL do as expected.
- **Pan** 40: the near side stays at full level, the far side is at half (a straight line).
- **Reverb** (empty song's settings): 60 dB in about 3 s. With a send of C0 a held sound's reverb would be some 3 dB below its dry sound.
- **Delay** (empty song's settings): with a send of C0 the first echo is 9.2 dB below the dry sound. Echoes go left (3 steps), right (6), left (9)…, halving every two.
- AMP 20 adds 7.5 dB, 40 8.2 dB, on a tone at half scale (it clips).

- **Delay time and feedback** are at 0x1A5CA: left time, right time (10 a step), feedback (80 = half; the value is inferred, not measured). In the render of VOODOO V2 the leads' echoes come 0.2 s later on the left and 0.4 s on the right, as written (20 20).
- **Master volume** (offset 206): FF is 8.6 dB louder than E0, from the renders of VOODOO and MOVE V2 (0.6 dB below our model at full scale). With reverb and delay on top, VOODOO V2 just reaches full scale (5 samples in 2½ minutes).

## Not known yet

- The reverb's size, so all songs have the empty song's 3 s.
- Whether the hardware sounds as the app does.
