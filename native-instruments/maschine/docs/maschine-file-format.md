# Maschine project file format

What we know about the project files Native Instruments' Maschine software saves: `.mxprj` (Maschine 2, also used by the Maschine Mk3 and Maschine+) and, briefly, `.mprj` (Maschine 1). Native Instruments documents none of this. Everything here comes from reading Ian's own projects (23 `.mxprj` files saved by Maschine 2.1.1 to 2.17.4, and 12 `.mprj` files), written in our own words.

Two public projects were read for orientation and no code was copied from either: ConvertWithMoss (Jürgen Moßgraber, LGPL-3.0), which reads and writes Maschine sound files (`.mxsnd`) and the NI container they share with Kontakt; and the ni-file README (MIT), which describes the same container. RosettaGM is MPL-2.0. Our own reader is `../tools/mxprj_dump.py`.

Status words: **confirmed** = checked by loading a file we wrote into Maschine (nothing yet); **seen** = consistent across all the files we have; **guess** = fits the files but could be wrong; **unknown** = not decoded.

## Layers

A `.mxprj` is three layers deep:

1. An **NI container** (the `hsin` / `DSIN` format Kontakt, Battery, Massive and the Maschine sound and group files also use).
2. Inside it, a **preset chunk** holding one **Boost serialization archive**: the whole project as a C++ object graph.
3. Inside that, Maschine's own objects: project, groups, sounds, devices, patterns, scenes.

None of Ian's files is compressed or encrypted (**seen**), so a reader needs no decompressor.

## 1. NI container

All integers little-endian. **Seen** in all 23 files.

**Item**: `u64 size` (the whole item, so the first item's size is the file size), `u32 1`, `"hsin"`, `u32 1`, `u32 0`, a 16-byte id (random per item), a chunk stack, `u32 version` (1), `u32 child count`, then the children. Each child is `u32 index`, a four-character domain (stored reversed: the bytes `2SAM` mean `MAS2`), `u32 type`, then an item.

**Chunk stack**: each chunk is `u64 size`, `"DSIN"`, `u32 type`, `u32 1`, then (unless the type is 1, the terminator) the next chunk, then this chunk's own data. The stack is therefore read outside-in, and its data comes out last chunk first.

Chunk types seen in projects:

| Type | Name | Contents |
|---|---|---|
| 1 | Terminator | `u32 1` |
| 101 | Authoring application | `u32 1`, `u8 0`, `u32 app` (5 = Maschine), `u32 1`, `u32 n`, n UTF-16 chars of the version: `2.13.0.874` |
| 106 | Authorization | 28 or 8 bytes; no serial numbers in projects |
| 108 | Soundinfo | name, author, tags (empty in projects) |
| 109 | Preset chunk | `u32 1`, `u32 1`, `u32 1`, `u64 n+4`, `u32 n`, then the n-byte Boost archive |
| 115 | Subtree | `u32 1`, `u8 compressed`, then an item (if compressed: `u32` sizes and FastLZ data; not seen) |
| 116 | Encryption | `u32 1`, `u8 0` (not encrypted) |
| 118 | Container root | 58 bytes, includes the string `000` in UTF-16 |
| 121 | Controller assignments | 12 bytes in every project |

Tree of every project (**seen**):

```
item  [Authorization, Container root]
  child MAS2 / PROJ
    item  [Authoring application: Maschine 2.x]
      child NISD / 108  item [Soundinfo]
      child NISD / 121  item [Controller assignments]
      child NISD / 116  item [Encryption, Subtree (empty item)]
        child NISD / 109  item [Preset chunk]  <- the project
```

The `PROJ` domain type is the four-character code `PROJ` written as a `u32`. We expect Maschine sound (`.mxsnd`) and group (`.mxgrp`) files to use another type code in the same place (**guess**; ConvertWithMoss reads `.mxsnd` this way).

## 2. The Boost archive

The preset chunk data starts `01 16 "serialization::archive"`: a Boost serialization archive in a portable binary flavour (**seen**).

- **Integers** are a size byte then that many little-endian bytes: `00` is 0, `01 3c` is 60, `02 80 07` is 1920. A negative size byte means a negative number: `ff 01` is -1 (used for "no object").
- **Floats and doubles** are raw 4 or 8 byte IEEE little-endian: tempo 137 BPM is `00 00 09 43`; doubles of 1.0 (`00 00 00 00 00 00 f0 3f`) are everywhere.
- **Strings** are an integer length then the bytes (UTF-8): `01 09 "Pattern 1"`. A few embedded blocks (sound metadata such as `\@color`, `\@tempo`, `\@verl 1.7.14`) use `u32` lengths and UTF-16 text instead.
- The byte after the magic is the **Boost library version**: 10 (most 2.1 and 2.2 saves), 16 (2.4.7), 17 (2.1 to 2.13), 19 (2.17). The headers of version 10 archives are slightly shorter, and sound name rows lack a leading `00`.
- **Object ids**: Boost tracks objects, and every tracked object (almost every parameter is one) writes the next id inline, counting up from 1. Splitting the archive at each next id gives "rows" (DnB: 27,861 rows), which is how the dumper finds its way without knowing every class. The split is exact: the last id is followed only by a short tail.
- **Classes**: the first time a polymorphic object is saved, the archive writes its class id and the name `NI::MASCHINE::DATA::<Class>`; later uses write only the id. Class ids are given out in order of first use, so they differ from file to file (NoteEvent was 108, 109 or 110). Pointers to objects already written are the class id plus the earlier object id.

Classes named in Ian's projects: Sampler, PluginHost, NoteEvent, MidiEvent, FloatModulationEvent; effects EQ, Compressor, Limiter, Maximizer, Saturator, LoFi, TransientDesigner, Filter, Chorus, Flanger, Phaser, BeatDelay, GrainDelay, Reverb, PlateReverb, Metaverb, Iceverb; drum synths Kick, Snare, Hihat.

## 3. Maschine objects

What the dumper reads (**seen** unless marked):

- **Header**: project name (an empty string when the project was never named), then the tempo as a float written twice (the third nearby float is something else). The **time signature** follows the tempo (see below).
- **Groups** (Maschine's eight-per-bank groups). Each group holds 16 sound slots. Empty slots have no name row; a named sound with a Sampler is about 1,000 rows. The group's own name row comes after its 16 sounds, followed by the group's effects and then its patterns (**seen**; how the groups are counted is **unknown**, so the dumper finds them through their patterns).
- **Sounds**: name, then the device chain.
  - A **Sampler** device holds one or more sample paths: absolute (`/Users/…/DnB Samples/Kick Drum.wav`), relative to the factory library (`Samples/Drums/Kick/Kick LowDown 2.wav`), or `file:///` URLs. Several paths mean velocity layers (grunge: V24 to V127). Sample length in frames appears soon after (`02 ac 97` = 38,828).
  - A **PluginHost** device names the plug-in (`Native Instruments:VST:INSTR:1312973108`, then `Battery 4`) and carries its state, which we treat as opaque.
  - Internal effects appear by class name; their parameters are **unknown**.
- **Note lists**: each sound owns its note lists, one per pattern that uses it. A list's first row is `count position 01 <NoteEvent class>`; the first list in the file instead introduces the class (`00 01 02 01 <count> 00 00 00 00 00 01 <class> 01 1d "NI::MASCHINE::DATA::NoteEvent"`). Each note is a pointer row (position, then `01 <class>`) and, three rows later, a values row `[0 or 1, length, note, velocity]`; the next note's pointer either ends that values row or follows soon after. A values row can end in `01 <class>` by chance (velocity equal to the class id), so a pointer is only accepted when its row is not a values row with fewer than five integers and the row three later holds plausible values. Lists can also hold **MidiEvent** entries (recorded controller data), which `js/mxprj.js` skips. Positions and lengths are in ticks at **960 per quarter note** (**guess**, from a 16th-note length of 240 and pattern lengths of 3,840 and 7,680; check against Maschine). Drum pads play note 60 (C3); keyboard-mode sounds store real notes.
- **Reading traps** (**seen**, 24 Dec 2026, in the converters' projects): (1) The row that introduces the NoteEvent class ends its integers with the first note's position, just before `01 <class>`. In archive version 20 that note's values row also introduces the class of the raw byte: `00 <length> 00 01 01 64 <note> <velocity>` instead of `00 <length> 64 <note> <velocity>`. (2) Splitting at object ids can stop early when a note's position or length equals the next id: `<position> 01 <class> <id>` and `00 <length> … <id>`. `splitRows()` skips both.
- **Pattern tables** (**seen**, 6 Dec 2026): a run of rows, one per sound slot that has ever been used, each `<ff 01 | 01 <list class> <list id>> 01 <sound class> <sound id> 01 <list class>`: that is, the previous entry's value (a note list, or `ff 01` for none) followed by the next key (a sound). The row before the run holds the first sound key; the row after it holds the last value. So the table maps sound object → note list object. The 16 sound ids of a group's tables are the group's sounds, and their sorted order is the pad order. The pattern's name is a short string about six rows before the table; its length in ticks is in a nearby row whose integers start `[0, len, len]`.
- **Scene tables** (**seen**): the same layout, but the keys are group objects and the values are pattern objects (each pattern object sits fewer than 40 rows before its pattern table). The scene's name is the row just before the table. A scene with only one or two groups gives a run of fewer than four rows; it is accepted when the row two before is a short string.
- **Sound and group names**: a sound's name sits a fixed number of rows after its object id (the distance is the same for every sound in a file, e.g. 644 in DnB). A group's name is a plain string between its last sound's name and its first pattern table; unnamed groups show as A1 … H1, A2 … as in Maschine.
- **Arrangement**: the Arranger's sections (scene order, repeats, lengths) are **not decoded**; Maschine2MIDI plays scenes in table order.

Not decoded yet: mixer levels, pan and sends, sound tuning and envelopes, swing, choke and link groups, pad colours, MIDI and audio routing, automation (`FloatModulationEvent`), MIDI events (skipped), audio tracks.

## Time signature (seen 13 Dec 2026, Maschine+ 3.7.1)

From Ian's save of MIDI2Maschine test 8's 12/8 project before and after setting the project's time
signature to 12/8 in Settings. Two parameter objects a few rows after the tempo row (rows 12 and 16 in that
file), each a run of portable ints `0, value, value, previous, 0, 0`:

| | 4/4 (template) | 12/8 (Ian's save) |
|---|---|---|
| numerator, tempo + 34 | `00 01 04 01 04 00 00 00` | `00 01 0c 01 0c 01 0b 00 00` |
| denominator, tempo + 50 in the templates | `00 01 02 01 02 00 00 00` | `00 01 03 01 03 01 04 00 00` |

- The numerator is stored as is (1-16); the denominator as its log2 (4 -> 2, 8 -> 3).
- Between the two: four object refs (`01 0d 01 0e 01 0f 01 10` in the templates).
- The third int looks like the previous value (Ian turned the numerator 4 -> ... -> 11 -> 12, and the
  denominator past 16 back to 8); it is 0 in a project that was never changed. Two other rows of the same
  shape (59 and 226) changed from `[2, 2, 0]` and `[1, 1, 0]` to `[0, 0, 2]` and `[0, 0, 1]`: unknown,
  probably something else touched in Settings. Pattern lengths stay in ticks; only the bar ruler changes.
- MIDI2Maschine 0.6 writes both values in place (same length, the third int left at 0); `js/mxprj.js` reads
  `timeSig`. Confirmed on Ian's Maschine+ 3.7.1 (hardware test 9, 13 Dec): the project opens in 12/8.

## Maschine 1 `.mprj`

A different container: it starts `-in-`, `u32 2`, `#NI#CS#Document##NI#SoundShell#Sound#`, then a tree of chunks tagged with reversed four-character codes (`atad` = data, `none` + `PRST`, `MODC`, `INFO`, `GEMO`, `GPT`, …), plus an embedded `soundinfo` XML block and sample references as `file:///` URLs. Maschine 2 can import these itself, so RosettaGM can ask users to resave in Maschine 2 rather than read them (**proposal**).

## Maschine+ and Maschine 3

The Maschine+ ran the Maschine 2 software standalone (Maschine 2.16.1) until Native OS 2.0.0, which brought Maschine 3.3.1 to it for owners of a Maschine 3 licence; NI says the Maschine+ and the desktop now share projects. Ian's Maschine+ runs 3.7.1 (7 Dec 2026).

Two Maschine+ files from Ian (7 Dec 2026, **seen**):

- `New Project.mxprj`: an empty project saved by 3.7.1 (version chunk `3.7.1.0`): one scene, no sounds.
- `A Sacred Geometry.mxprj`: the Grey Forge expansion's demo project, re-saved on the Maschine+. Its version chunk still says `2.0.5.0` and "Native Instruments", so **the version chunk records the version a project was made with, not the one that last saved it**.

What changed in Maschine 3 saves:

- Same NI container and chunk layout; the archive sits at the same place in the preset chunk.
- The Boost library version byte is **20** (2.17 wrote 19). Use it to tell a Maschine 3 save.
- Each note's values row has **one extra raw byte after the length**: `[0|1, length, <byte>, note, velocity]`. It was 100 (`64`) in all 1,203 notes seen; perhaps a per-note chance in percent (**guess**). It is a raw byte, not a portable integer.
- Note lists mix in **FloatModulationEvent** (automation) entries, whose rows end with the next note's pointer; the reader takes the position as the integer just before `01 <NoteEvent class>`, read backwards. A pointer of `ff 01` (no position) ends some lists.
- Patterns can hold notes beyond their length (a one-bar copy of an eight-bar pattern keeps all its notes); Maschine2MIDI plays only those inside the length, as Maschine does.
- Groups, sounds, sample paths, pattern and scene tables read as before.

## Sampler zones (seen 7 Dec 2026, `ugly.mxprj`, Maschine+ 3.7.1)

Ian's `ugly.mxprj` has the Aquarius Earth expansion's **Fatpack Bass**: one Sampler with 16 zones (C, D#, F# and A in four octaves). Each zone is about 80 archive rows and reads like this (row offsets from the zone's sample-path row; a value row is `[0, v, v, …]`, the value written twice, as for pattern lengths):

| Offset | Seen | Meaning |
|---|---|---|
| 0 | `01 02 01 2c "Samples/Instruments/Bass/Fatpack Bass C0.wav" 01 36 "/run/media/mmcblk0p1/Native Instruments/Aquarius Earth" 01 0e "Aquarius Earth"` | the sample: path relative to its library, the library's folder on the Maschine+ SD card, and the library's name |
| +7, +14 | `[0, 294629, 294629, 320685]` | sample length in frames (294,629 at 44.1 kHz; the third number is the same length at 48 kHz, 320,685 = 294,629 × 48/44.1) (**guess**) |
| +26 | `[0, 48, 48]` | the same in every zone (**unknown**) |
| +30 | `[0, 720, 720]` | the same in every zone (**unknown**) |
| +34, +38, +41 | `[0, 36, 36]`, `[0, 36, 36]`, `[0, 38, 38]` (C1) | **root note, lowest key, highest key** (MIDI numbers: C1 = 36). The bottom zone's lowest key is 0 and the top zone's highest is 127; the archive leaves out a value row that is 0, which shifts later rows |
| +48 | `[0, 127, 127]` | highest velocity (the lowest, 0, is left out) |
| +52 | floats 0.75, 0.75 | **unknown** (gain?) |
| +68 | doubles 1.0, 1.0 | **unknown** |
| +75 | `[0, 294629, 294629, -1]` | sample end, then -1 (perhaps "no loop") (**guess**) |
| +79 | `[0, 0, 0, 294629, …]` | play range start 0 and end (**guess**) |

### Loop, Sampler type and a user sample (seen 7 Dec 2026, `LOOP.mxprj`, Maschine+ 3.7.1)

Ian's `LOOP.mxprj` has one Sampler sound playing his own WAV (`RGM loop test C4.wav`, stereo, 16-bit, 44.1 kHz, 176,400 frames), with root C4, the loop switched on and the Sampler TYPE set to ADSR. Comparing it with Fatpack Bass and with the one-shot kick in `A Sacred Geometry.mxprj` (same rows, from the zone's sample-path row) shows:

| Offset | LOOP.mxprj | One-shot kick | Meaning |
|---|---|---|---|
| 0 | `"Projects/LOOP Samples/RGM loop test C4.wav"`, `"/run/media/mmcblk0p1/Native Instruments/Maschine 3"`, `"Standard User Directory"` | library path | a **user sample**: path relative to the user folder (`Native Instruments/Maschine 3` on Maschine 3.x, not `Maschine 2`), and the "library" name `Standard User Directory`. *Save Project with Samples* rewrites the path to the `<Project> Samples` folder; the sound's browser metadata keeps the original place (`…/Maschine 3/Samples/RGM loop test C4.wav`) |
| +4 | `[0, 0, 0, 1242]` | `[0, 0, 0, 0]` | **play start** 0 (frames) |
| +7 | `[0, 176399, 176399, 175076]` | `[0, 13025, 13025, 0]` | **play end**, the last frame (length − 1) |
| +11 | `[0, 10000, 10000, 10001]` | zeros | **loop start**, frames |
| +14 | `[0, 70000, 70000, 70001]` | same as play end | **loop end**, frames (with the loop off it equals the play end) |
| +18 | `[0, 1, 1, 0]` | zeros | **loop on** (1) |
| +22 | `[0, 0, 0, 2293]` | zeros | loop crossfade 0 (**guess**) |
| +34 | `[0, 60, 60]` | | root note C4 |
| +38, +41 | `[0, 0, 0]`, `[0, 127, 127]` | | lowest and highest key: here a 0 value is written, not left out |
| +72, +75 | copies of +4 and +7 | +75 ends with `-1` | play range again |
| +107 | `[0, 2, 2]` | `[0, 0, 0]` | **Sampler TYPE**: 2 = ADSR (Ian's setting); 0 on the one-shot kick, so 1 is probably AHD (**guess**) |
| +89 (after the last zone) | `[0, 4, 4]` | **polyphony**: 4 = 8 voices, the Sampler default (LOOP.mxprj, Sacred Geometry kick). Fatpack Bass, a mono legato bass, has 0 here and 1 at +140 (glide?) (**guess**; Ian heard test 1 play monophonic) |

Values are frames of the sample file, the same numbers the Maschine+ screen shows (Ian set the loop to 10,000 to 70,000). The third number in each value row (1242, 175076, 10001, 70001, 2293, and the 48 kHz length in Fatpack Bass) is still **unknown**; a writer can copy the value (or value + 1) there until we know more.

The integer just before the sample path (after any class header) is **1 for a sample in the user folder** (LOOP.mxprj) and **2 for a library sample** (Fatpack Bass, the Sacred Geometry kit) (**guess**: sample location).

### Sound presets (.mxsnd, 7 Dec 2026, Ian's `RGM Zones.mxsnd` / `RGM Clean.mxsnd`, 3.7.1)

Same container as a project, with item type `SND ` in place of `PROJ` and a smaller archive holding just the sound. The Sampler rows read exactly as in a project. Sample paths are relative to the user folder: `Sounds/<name> Samples/<file>.wav`. The browser's metadata is in the Soundinfo chunk: u32 1, 2, 1, 0; then UTF-16 strings, each with a u32 length: name, author and vendor; then 36 bytes (8 zero, 8 `ff`, 20 zero), u32 1, u32 1; then the bank (here the template's "Aquarius Earth"); then a u32 tag count and the tags (`\:Instruments`, `\:Instruments\:Bass`, …); then properties (`\@color`, `\@verl` 1.7.14 …). In the key and loop rows, the third number looks like the value before the last edit (root 24 shows 23; Ian's loop start 10000 shows 10001).

Still not seen: tuning, gain and pan values other than the defaults, and the meaning of the 48 and 720 rows in Fatpack Bass (0 in LOOP.mxprj).

## Patterns, scenes and Aux sends (Template 4, 8 Dec 2026, Maschine+ 3.7.1)
- A group's pattern bank: patterns are stored in slot order, each preceded by its key (0-15) and a "01 <cls>"
  pointer; the pattern object sits two rows before its name row. Pattern length row (name + 4):
  `00 <len> <len> <x> 00 00` (x: 3840 in duplicates, untouched). Its pad table holds `01 6b <note list>` for
  the pad with notes; each pattern has its own note list.
- Scene slots: `01 16 <group> ... 01 9a` rows; the slot's pattern reference starts the next row: `ff 01`
  (empty) or `01 <pattern cls> <pattern object>`. The pattern class id moves between saves (0x7b in Template 2,
  0x7d in Template 4); read it from a filled slot. Filling an empty slot with a reference works (Template 2).
- Send effects: a sound with an effect in its first plug-in slot is an Aux destination. Group-level Aux:
  row `00 01 05 00 01 16 <dest group> 01 17 <dest sound> 01 18 <x>`, the level 4 rows later as `00 <f32> <f32>`
  (0 = -inf, 0.75 = 0 dB, about 0.615 = -6 dB). A group can't send into its own sounds; a sound's own Aux levels
  are rows of the same `00 <f32> <f32>` form after its level rows.
- Group Duplicate copies the patterns only with both +EVENT and CONTENT on (Ian, 8 Dec).
- Playhead (Ian's GLUE saves, 9 Dec): archive row 2, the int right after the project name (`00 00 00` then the
  int). Template 4 held 0x280dbd, so projects opened away from 1.1.1; stopped at 1.1.1 it is 0 (`00`).
  Template 4 now has `03 00 00 00` (a 3-byte zero, same length).
- Note Repeat lock (Ian's "lock off" save, 8 Dec): archive row 71, a parameter row with the value twice:
  `00 01 01 01 01 00 00 00` = on, `00 00 00 01 01 00 00` = off. Saved with the project and restored on load.
  (C2M Base / Template 3 also have it on.) Row 3 byte 12 (`01 01` / `01 02`) is not the lock.
- Selected scene (Template 4): the row after the last scene block ends `... 00 00 01 95 <scene object>`;
  the project opens on that scene. Base A pointed at its only scene; Template 4 at Scene 16.

## Plug-ins, note lists and the timeline (2 Jan 2027, Maschine+ 3.7.3)

From projects made over MCP (`tools/mplus_traxvst_template.py`) and decoded in full by `tools/make_trax_plan.py`; `js/trax-core.js` writes them. Nothing written from this is tried on a Maschine+ yet.

- **VST3 plug-in's state**: in the row with its id (`RosettaGM:VST3:INSTR:<class id>`): a portable int with the length of what follows, u32 1, u32 1, u32 length, `VST3`, u32 1, the class id as 32 hex
  characters, u64 offset of the list, the state, then `List` u32 2, `Comp` u64 48 u64 length, `Cont` u64 offset u64 0. Five lengths change with the state's.
- **Its parameters** are also kept beside it, in the plug-in's order, one row each: the value 0 to 1 as a float, twice. Keep them the same as the state.
- **Chance**: the raw byte after a note's length, 100 in every note seen (so 100% is certain, other values are a **guess**).
- **Note lists**: count, then position and class per event, then the event's objects: three for a `NoteEvent`, two for a `FloatModulationEvent` (the modulation's value is a float near its end). After
  each event comes one of a pool of small shared objects, written out in the first list and named by id later; Maschine picks them anew at every save, each once per list. Empty lists name one too.
  The list ends with another, `ff 01`, and a pointer to one event or `ff 01`.
- **A Sound's base key** is the row 571 before its name, twice.
- **Sections**: after the scenes, `01 98 <scene object>` per section. Rewriting the scene changes the timeline's order.
- A position can look like the next object id, which misleads a reader that splits rows by searching for ids (`mxprj.js`, `mxprj_dump.py`). Maschine reads in order and isn't affected.
