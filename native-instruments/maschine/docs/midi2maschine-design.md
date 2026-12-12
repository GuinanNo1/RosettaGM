# MIDI2Maschine: design (draft, 7 Dec 2026; 0.1 tool 8 Dec 2026)

**Status 8 Dec:** test 4e passed on the Maschine+: Ode to Joy (8 and 40 bars) plays drums, piano,
flute, strings and bass, and stops at the right bar. `tools/midi2maschine.py` fills **Template 2**
(below). Next: the web page.

## Template 3 (8 Dec 2026, the page's template)

Ian's "MASTER" project. It has 8 groups with RGM Clean on pad 1, and each group's Pattern 1 holds
192 bars of 1/32 note repeat on pad 1: 6,144 notes (5,813 in group H). All eight patterns are in
Scene 1, and there are no clips. It was saved with samples (`Projects/MASTER Samples/`), and the
tempo was saved at 999 BPM, so the tempo search now accepts up to 1000. There is no project name
in row 2. `tools/make_m2m_plan.py` prepares it for the page (`data/`).

## Template 2 (what works, 8 Dec 2026)

Ian's "Ode to Joy redo" project, saved from test 4 after recording in group B. It has one arranger
section (Scene 2, length Auto) and:

- **group A (drums)**: its notes stay in Clip 1. Clip notes are in song time. The arranger's
  ClipEvent holds the clip's start in its class row (`01 01 <start> 01 84 …ClipEvent`, with the
  event row, `00 <len> 01 7b <clip>`, three rows later). In the redo the clip had moved to bar 129,
  behind the 128-bar section, so the start is set to 0. Length goes in the clip row and the event.
- **groups B to H**: each has a Pattern 1. Its table maps each pad's sound to a note list
  (`01 17 <sound> 01 80`, then the list `01 6b <id>` or `ff 01` at the start of the next row; ids
  are row numbers from `split_rows`). Pad 1's sound owns two lists: the 999-note list from the
  first template and the list Ian recorded (B: 4,096 notes, C to H: 32). The pattern is pointed at
  the bigger list, and the pattern length row (`len, len, 2 x len or 0`) set to the song's length.
- **scenes**: a slot is `01 16 <group> 01 99`, with the group's pattern (`ff 01` or `01 7b <id>`)
  at the start of the next row. Every filled pattern goes in every scene.
- notes in duplicated groups carry an extra object reference after the velocity; it is left as it is.

What didn't work: test 4 (groups made with Group Duplicate have no clip or pattern, so only the
drums played; the ClipEvent length was also unset), test 4c (drums silent: clip at bar 129), 4d
(drums moved into A's pattern: still silent while the clip sat in the arranger).

What the template turned out to be (Maschine 3.7.1): 8 groups, each with RGM Clean on pad 1
(its samples are still at `Sounds/RGM Clean Samples/`). The 32 bars are a Maschine 3 **clip**
("Clip 1", 122,880 ticks) with **999 notes** per group. Each group's note list has a header row
(count 999, first position, then `01 70`, where 0x70 is the NoteEvent class), then one values row
per note: `00 <len> 64 <note> <vel>`; the first note of group A has an extra `00 01` before
the `64`. The next note's position comes either at the end of that row or in the next row, as
`<pos> 01 70`. There is a single clip-length row, `[0, 122880, 122880, …]`, and the tempo is the
float written twice near the start, as before. Projects point at the MaschineGM sounds where the
pack installs them (`Sounds/<sound> Samples/`), so a project carries no samples of its own.
`tools/make_mgm_sound.py` writes `mgm-zones.json` (each sound's zones) for MIDI2Maschine.
`tests/m2m_verify.py` reads a written project back.


Goal: a Standard MIDI File in, a Maschine+ project out (Maschine 3.7.1 `.mxprj` plus the MaschineGM
samples it uses), every MIDI part playing a MaschineGM sound.

## What we can write today

- **Values in place**: sample paths, zone key ranges, roots, loops, Sampler type and polyphony,
  names, the Soundinfo metadata (tests 1 and 2, the 12-sound batch 1; `tools/make_zone_test.py`,
  `tools/make_mgm_sound.py`). Container sizes are corrected, so strings and numbers can change length.
- **Notes, same count**: positions, pitches, velocities and lengths of the notes already in a
  pattern (test 3, `RGM Scale.mxprj`: the 14 notes of RGM Strings rewritten as a C major scale).
  Notes placed past the pattern's length don't play (format notes), so unused notes can be parked
  there.

## What we can't write yet

Adding or removing objects: notes, sounds, patterns, scenes. The archive numbers its objects in
order and later objects point back at earlier ones by number. The row split in `mxprj_dump.py` is a
heuristic: it finds a portable integer equal to the next object number, and small numbers also
turn up inside ordinary data, so rows are not objects. Inserting a note means renumbering every
later object and every pointer to it. Without the archive's full grammar, that is not safe to do
blind.

## Plan for 0.1: a template with room to spare

Ian makes one template project on the Maschine+, once:

1. A new project with 8 groups (A to H). On pad 1 of group A, load the **RGM Clean** sound.
2. In group A's Pattern 1, record on pad 1 with Note Repeat at 1/32 for 32 bars, which gives about
   1,024 notes. Set the pattern length to 32 bars.
3. Duplicate group A seven times, so groups B to H are copies.
4. Save as **MIDI2Maschine Template** with samples.

MIDI2Maschine then fills the template in place:

- one MIDI part per group, up to 8, with the drum part in a group of its own;
- the group's pad-1 Sampler gets the MaschineGM sound for the part's GM program. It has the same
  16-zone structure, so this is a values-only rewrite. The drum part uses a MaschineGM drum kit
  (pack v0.2: 8 kits, GM Kit 001 Standard by default, picked in Advanced mode): one zone per note,
  36 to 51, played as one-shots;
- the song becomes one long pattern per group (Maschine's 960 ticks per quarter note). Unused notes
  are parked past the pattern's length, with velocity 1;
- the pattern length is set to the song's length, rounded up to whole bars;
- limits: 8 parts and about 1,024 notes per part. The page warns about what doesn't fit.

Still to work out:
- writing the tempo;
- the pattern length row;
- scene and arrangement rows, if one pattern per group isn't enough;
- once a template exists, the full grammar for adding objects, which would remove the limits.

## Circuit2Maschine

After MIDI2Maschine: Circuit packs read with `novation/circuit/js/pack.js` and `song.js`, then written
through the same template, as Circuit2Move does with MIDI2Move's writer.
