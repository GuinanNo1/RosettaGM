# MIDI2Maschine: design (draft, 7 Dec 2026; 0.1 tool 8 Dec 2026)

**Status 8 Dec:** Ian's template arrived and `tools/midi2maschine.py` (0.1, command line) fills it.
Test 4 (two Ode to Joy projects, 8 and 40 bars) is waiting on the Maschine+.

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
  16-zone structure, so this is a values-only rewrite. The drum part uses **GM Drum Kit**: one
  zone per note, 36 to 51, played as one-shots;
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

After MIDI2Maschine: Circuit packs read with `circuitgm/js/pack.js` and `song.js`, then written
through the same template, as Circuit2Move does with MIDI2Move's writer.
