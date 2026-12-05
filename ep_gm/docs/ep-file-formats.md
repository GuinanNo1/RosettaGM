# EP series file formats

What we know about the files Teenage Engineering's EP sample tool saves for the EP-133 K.O. II and EP-40 Riddim (the EP-1320 is assumed to match but has not been checked). Teenage Engineering documents none of this. Everything here comes from reading device backups and from hardware tests on Ian's EP-40, written in our own words. The open-source tool ep133-export-to-daw (phones24, AGPL-3.0) was read for orientation; none of its code is used here.

Status words: **confirmed** = checked against a device-written file and, where it says so, by a hardware write test; **seen** = consistent across the files we have, not tested; **unknown** = copied from a template, never invented.

## Backups

| File | What it is |
|---|---|
| `.pak` | System backup: a zip of `/meta.json`, `/projects/P01.tar` … `P09.tar` and `/sounds/NNN name.wav` (every sound). |
| `.ppak` | Project backup: the same layout with one project tar and the sounds its pads use. **Confirmed**: EP-40 project backups carry their samples. |

`meta.json` holds `device_name`, `device_sku` (EP-133 `TE032AS001`, EP-1320 `TE032AS005`, EP-40 `TE032AS006`), `device_version` (the OS), `pak_type` (`user` or `project`) and `generated_at`. The sample tool ignores the project number inside a `.ppak`: a `P09.tar` uploaded to project 3 lands in project 3 (**confirmed** 3 Dec 2026).

Sounds are named by slot (001–999) and keep the rate they were uploaded at (44.1, 46.875 and 48 kHz all seen, mono or stereo, 16-bit). Each WAV carries a `smpl` chunk (root note at byte 12) and a `LIST`/`INFO` chunk with a `TNGE` sub-chunk: the sound's settings as NUL-padded JSON (`sound.playmode`, `sound.rootnote`, `sound.pitch`, `sound.pan`, `sound.amplitude`, `envelope.attack`, `envelope.release`, `time.mode`, and on newer OSes `sample.mode`, `sample.start`, `sample.end`).

## Project tar

Old-style tar headers (no `ustar` magic, zero owner and times, unpadded octal size), folders before their files: `fx_settings`, `pads/`, `pads/a/` … `pads/d/p12`, `patterns/`, `patterns/a01` …, `scenes`, `settings`. Artist projects 1–8 on the EP-40 also hold a 48-byte `live` file and no patterns.

File lengths follow the OS version, not the model:

| File | EP-133 OS 1.2–2.0 | EP-133 OS 2.0.5 | EP-40 OS 1.0.5–2.5.1 |
|---|---|---|---|
| pad | 26 | 27 | 29 |
| `settings` | 220 | 222 | 222 |
| `scenes` | 612 | 712 | 712 |
| `fx_settings` | ? | 160 (144 accepted, see below) | 160 |

EP-1320: 27-byte pads, 220-byte `settings` (the EP-133's first 220), 144-byte `fx_settings`, 712-byte `scenes`, as EP PatchStudio writes them (see below; no EP-1320 device backup seen yet).

### Pad (EP-40, 29 bytes)

Pad files `p01`–`p12` run from the top left of the keypad: `p01`–`p03` are the pads printed 7 8 9, `p04`–`p06` 4 5 6, `p07`–`p09` 1 2 3, `p10`–`p12` `.` 0 ENTER (**confirmed** 3 Dec 2026: Ian panned the pads printed 1 and 3, and `p07` and `p09` changed). A pattern event's pad number is the file index (0 = `p01`).


| Bytes | Meaning | Status |
|---|---|---|
| 1–2 | sound slot, little-endian (0 = empty pad) | confirmed |
| 3 | MIDI channel | seen |
| 4–7, 8–11 | trim start and trim length, in sample frames | seen |
| 12–15 | time-stretch tempo, float | seen |
| 16 | volume (100 default) | seen |
| 17 | pitch, signed semitones | seen |
| 18 | pan, signed: −16 fully left, 0 centre, +16 fully right (the EP shows it on a 4-segment meter, no number) | confirmed |
| 19, 20 | attack, release (255 default) | seen |
| 21 | time-stretch mode | seen |
| 22 | in the group's mute (choke) group: 0 or 1; the manual describes one mute group per pad group | seen |
| 23 | play mode: 0 one-shot, 1 key, 2 legato (3 probably loop) | seen |
| 24 | root note (60) | seen |
| 25 | time-stretch bars | seen |
| 26 | fine pitch | seen |
| 27–28 | changes with the pad's sound and between projects; not a checksum of the pad | unknown |

Built-in sounds have slot numbers above 999 (1005, 1006 seen) and no WAV in the backup. OS 2.5.1 rewrites their trim fields from FF to 00 on load.

### Pattern (`patterns/<group><nn>`)

Two header layouts, both on the same OS and sometimes in one project (**confirmed**):

- byte 0 = 0: `[0, bars, count lo, count hi]` (4 bytes). Written by Rhythm2EP and accepted unchanged.
- byte 0 = 1: `[1, bars, FF, FF, count lo, count hi]` (6 bytes). An empty pattern is just this header.

Then `count` events of 8 bytes: position (16-bit, 96 ticks a beat, 384 a bar), pad × 8 (pad 0–11 within the group), note, velocity, duration (16-bit ticks), and a flags byte (0, 6, 8, 16 seen; 0 accepted). Events whose pad byte is 1 (not a multiple of 8) look like recorded fader or knob movement, with a 15-bit value in the duration field.

**Chords (confirmed, 4 Dec 2026):** a pad in key mode (KEYS button) plays chords from one sample.
A chord is simply several events at the same position on the same pad, one per note, each with its
own velocity and duration; nothing else marks it. Ian's project 2 (EP-40 OS 2.5.1), pattern C03:
pad file `c/p10` (the dot pad) holds factory sound 500 "clavinet" in key mode, and the pattern has
3-note chords (55, 62, 67) and a 5-note chord (48, 52, 55, 60, 72) at 48-tick durations, flags 8.
That sound's pad byte 24 (root) is 36, matching `sound.rootnote` 36 in its WAV, whose TNGE JSON
says `"sample.mode": "multi"`: the factory clavinet is a multisample, a starting point for decoding
the multisample format.

### Multisamples and loops (EP-40)

Read from the EP-40's factory sounds and a sound Ian made on his EP-40 (4 Dec 2026). A
multisampled sound is still one mono WAV: its key ranges sit one after another in the data, and
its TNGE JSON has `"sample.mode": "multi"` and a `regions` list, one entry per key range:

| Key | Meaning |
|---|---|
| `sample.start`, `sample.end` | the range's frames in the WAV's data (end exclusive) |
| `sample.lokey`, `sample.hikey` | the MIDI notes it plays (inclusive) |
| `sound.rootnote` | the note at which it plays at its own pitch |
| `sound.loopstart`, `sound.loopend` | its sustain loop in frames of the whole WAV, or -1 for none |

The factory multisamples have 5 to 8 regions, some looped (hammond, melodica, opti organ) and
some not; the sound's own `sound.rootnote` stays 60 and the pad plays it in key mode, each
note taking the region its key falls in. A looped region repeats its loop while the note is held,
then releases. Sustain loops only appear inside regions: a single sound has no loop keys. On release the EP plays on from the loop past the loop end (Ian's EP-40, 5 Dec 2026: EP_GM 0.2's Drawbar Organ let a snippet of the next region through), so the audio after a region's loop end should fade out, as TE's own regions do; EP_GM 0.3 writes a faded copy of the loop and 20 ms of silence there.
EP-133 sound files on OS 2.0.5 have no `sample.mode` key at all, so multisamples and loops are
taken to be EP-40 only there (Ian found no sample loops on the EP-133, 4 Dec 2026). The EP-1320
has them: Teenage Engineering's product page (https://teenage.engineering/products/ep-1320) says
many of its sounds are multisamples. Also, ten Medieval sounds Ian has ("Medieval-DBT": flute, gittern, hurdy gurdy,
bagpipe, gregorian vox and others; 46875 Hz mono), made by a YouTuber who demos them on an EP-40
and says they play on the EP-1320 (not confirmed here), are multis in the same layout, 5 to 8 regions, loops on the sustained
instruments, `sound.pitch` -12 and `sound.playmode` key or legato. An Elektronauts user (EP-1320 Medieval thread, 4 Dec 2026, via Ian) says the
EP-1320's factory multisamples loop and hold up to 8 samples over about two octaves; the DBT set
has 3 to 8. EP_GM's 8-region cap fits. Neighbouring regions there
share their boundary key (one's `hikey` is the next one's `lokey`). The writer (`js/epwriter.js`)
writes multisamples for the EP-40 and EP-1320 and gives the EP-133 one region, its loop written
out. EP_GM's multisamples in a `.ppak` written this way loaded and played on Ian's EP-40 (EP_GM demo, 4 Dec 2026: "plays perfectly. Sounds very good").

### Scenes

Seven header bytes, then 99 records of 6 bytes: the pattern number for groups A–D and the time signature (4, 4). Byte 604 is unknown: the device rewrites it (values 1, 3, 4, 6, 9 seen; close to, but not always, the project slot). Byte 612 is the number of song-mode positions and the next bytes are their scene numbers (**seen** on an EP-133 song and an EP-40 project).

### Settings and effects

`settings`: tempo as a float at byte 4; 48 group fader parameters as floats from byte 24 (12 per group, group A first; −1 = never moved, values 0–1); the fader assignment per group at 216–219 (others copied).

Group fader parameters (from Ian's factory and saved projects and a hardware test, 3 Dec 2026):

| Parameter | Meaning |
|---|---|
| 0 | group level: the fader's default job (assignment 0, and the manual says the fader controls group level by default); values 0.50–1.00 |
| 5 | group send to the master effect: the groups whose fader is assigned to 5 carry values here (0.08–0.95), matching the manual's "move the fader to adjust the amount of fx on the current group". **Confirmed** 3 Dec 2026: Ian set group A's FX fader to 50 (the fader shows 0–100) and parameter 5 of group A went from 0 to 0.499; the harp's group (1.0) had an audible delay |
| 3, 4 | 1.00 and 0.00 in the 2.5.1 projects: probably low-pass and high-pass filters. Group C's 0.55 at parameter 3 in Ian's template made that group sound muffled (VOODOO PEOPLE v0.11), so 3 is very likely the low-pass. Rhythm2EP 0.12 sets every group parameter except the FX send to −1 (never moved) |

`fx_settings` (160 bytes): master effect at byte 4 (0 none, 1 delay, 2 reverb, 3 distortion, 4 chorus, 5 filter, 6 compressor; the manual also lists a phaser, probably 7, not seen), then 38 floats (0–1). Knob X of effect *e* is float *e* and knob Y is float 16 + *e*: **confirmed** for the delay (Ian turned time fully right and feedback fully left: float 1 became 1.0, float 17 became 0.0); an EP-133 reverb project fits (floats 2 and 18 set). Knobs per the manual: delay X time, Y feedback; reverb X length, Y colour. Ian's template has delay feedback at 0.016, which is why the delay sounded short in 0.8. **But the knobs don't load from a project** (OS 2.5.1, 3 Dec 2026): TOUR DE FRANCE v0.9 wrote time 0.21 / feedback 0.65, yet after loading it (and switching projects away and back) the EP kept the 1.0 / 0.0 Ian had set before, and every 2.5.1 backup we have carries the same knob values, so they are device-wide (Ian confirmed on the device: changing them in one project changes them in all; the other effects default to 50 / 50): backups record them, uploads don't set them. The effect type (byte 4) does load per project. Ian set about 50/50 and the next backup read 0.543 / 0.508. The other floats are unknown (mostly 0.5).

There is one master effect, fed by a send per group (not per pad): each group can send to the chosen effect, and the whole mix goes through a master compressor.

## Hardware tests (Ian's EP-40, OS 2.5.1, 3 Dec 2026)

1. A copy of a project with only the tempo changed: loaded, played at the new tempo, and came back byte for byte apart from the device's tidying (built-in pad trim fields, an added empty pad file, byte 604, extra `TNGE` keys).
2. The same with one note added to a pattern (count 13 → 14): loaded, played, came back unchanged.

### Rhythm2EP on the hardware (3 Dec 2026, EP-40 OS 2.5.1)

Two converted songs (version 0.1) loaded, with their new samples, into projects 3 and 4, and came back with every pattern unchanged. Findings:

- When the slots a backup's samples ask for are taken, the sample tool puts them in other free slots and changes the pads to match (TEARDROP's 900–904 went to 056–060 because TOUR DE FRANCE was already in 900–904).
- Loading needs free sample memory; the tool waits ("awaiting free space on device") until there is room.
- Version 0.1 sounded chaotic: EP pads overlap freely, while each Circuit Rhythm track is monophonic and its Length macro and level shorten or quieten the sample. Version 0.2 cuts each hit at the track's next hit (key mode, release 15), and carries Length as the pad's trim and the level as the pad's volume.
- The sample tool matches sounds by content: a sample already on the device, in any slot, is not uploaded again and the pads point at the existing copy (VOODOO PEOPLE built for slots 940+ kept using copies an earlier upload had put in 057–068). To move sounds, delete the old copies first.
- Mute Recall scene mutes (Rhythm scene mask, bit set = track muted) confirmed by ear on VOODOO PEOPLE, version 0.6.
- Track level to pad volume: a straight line and then a 0.6 power curve left quiet tracks too quiet; version 0.7 uses 0.4 (level 40 → 63, 76 → 81, 127 → 100). FX sends and pan are carried from version 0.8 (below).
- Version 0.8: the Rhythm effect (reverb or delay) the song sends more to becomes the master effect; tracks are grouped by their send to it so each group's send (parameter 5) is close to its tracks' own; pan goes to pad byte 18, scaled to ±16 until the real range is known. Not yet heard.


## Saving for another model (4 Dec 2026)

The sample tool refuses a `.ppak` whose `meta.json` names another model ("SKUS does not match"). Compared on "HSI - Eye" (EP-133 OS 2.0.5) against EP-40 OS 2.5.1 backups:

- `meta.json`: EP-133 adds `base_sku` (`TE032AS001`); EP-40 files have none.
- Pads: 27 bytes on the EP-133, 29 on the EP-40. Bytes 0–26 hold the same fields in the same places (slot, trim, time-stretch tempo, volume, pitch, pan, attack, release, time-stretch mode, mute group, play mode, root, bars, fine pitch); the EP-40 adds the two unknown bytes 27–28.
- `settings` (222), `scenes` (712), `fx_settings` (160) and patterns have the same sizes and layout. Settings byte 221 is 4 in Eye and 1–3 on the EP-40 (meaning unknown, copied).
- WAVs carry the same `TNGE` JSON (the EP-40 adds `sample.mode`).

`js/epmodels.js` holds each model's `meta.json` and pad length; the EP writer and `tools/ep2ep.mjs` both use it. `ep2ep` writes the target's `meta.json`, pads or trims pad files to the target length (zeros in EP-40 bytes 27–28), moves samples to free slots from 900 and copies everything else unchanged. **Confirmed** 4 Dec 2026: "HSI - Eye" converted this way loaded and played perfectly on Ian's EP-40 (OS 2.5.1), time-stretch and legato pads included. Going the other way (EP-40 to EP-133 or EP-1320), EP2EP follows the limits EP PatchStudio's guide lists for the same move: pads with built-in or synth sounds (slots above 999) are cleared, loop play mode (3) becomes one-shot, a master effect above 6 is turned off, and settings beyond 222 bytes (newer EP-40 firmware) are dropped. Saving for the EP-133 or EP-1320 is untested (no device here); the EP-1320's `device_version` is a placeholder, as no EP-1320 backup has been seen.

### Compared with EP PatchStudio (4 Dec 2026)

Ian exported one project ("Big Fun") from EP PatchStudio, a commercial tool, for all three models. The three `.ppak`s:

- carry **no `meta.json`** at all, so the sample tool evidently accepts a project without one (and so without the SKU check);
- have identical WAVs, patterns and scenes, and identical tar layouts;
- differ only in: pads (29 bytes on the EP-40, the first 27 on the EP-133 and EP-1320), `fx_settings` (160 bytes on the EP-40, the first 144 on the others) and `settings` (222 bytes, the first 220 on the EP-1320).

EP2EP 0.2 now writes exactly these lengths (`js/epmodels.js`), writes no `meta.json` for the EP-1320 (whose OS version we don't know), and reads `.ppak`s without one by their file sizes. `tests/ep2ep_check.mjs` converts each of the three exports to the other two models and matches the reference byte for byte apart from sound slot numbers (all six directions pass). Going from a 144-byte `fx_settings` to the EP-40, EP2EP appends floats 34–37 as 0, 0.5, −0, −0 (EP PatchStudio's file has −0 with stray low bits there; the values look unused).
