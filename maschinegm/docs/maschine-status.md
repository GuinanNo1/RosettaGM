# MaschineGM status and plan

Handoff for the Native Instruments Maschine workstream (Maschine Mk3, Maschine+ and the Maschine 2 software). Started 4 Dec 2026. Format notes: `maschine-file-format.md`.

**Status: parked by Ian on 4 Dec 2026.** The research is written up as notes plus a read-only dumper in PR 13 (GuinanNo1/RosettaGM, open for Ian to review and merge). No converter code or tool page exists. Ian has not yet chosen which converter comes first; ask him before writing any converter code.

## Resuming

1. Read this file, then `maschine-file-format.md`.
2. Ask Ian which converter to start (options and recommendation below) and whether he has the files listed at the end.
3. Get folder access to `~/Documents/Claude/Maschine` on his Mac, stage a few projects (they were in iCloud; staging downloads them) and run `python3 maschinegm/tools/mxprj_dump.py <file>` to check the dumper still matches.

## Where things are

- Ian's sample projects: `~/Documents/Claude/Maschine/Maschine Projects/` on his Mac (23 `.mxprj` saved by Maschine 2.1.1 to 2.17.4, 12 Maschine 1 `.mprj`, and their `… Samples` folders). Read only; the projects and samples stay out of the repo.
- `../tools/mxprj_dump.py <file.mxprj>`: read-only dumper (Python 3, no dependencies). `--json` for machine-readable output, `--rows A B` to print raw archive rows.

## What works (read side)

On all 23 projects the dumper reads the container, the Maschine version, the project name and the tempo. On the 19 projects with patterns it also lists groups, sounds, sample paths (including velocity layers), effects by name, per-sound note lists (position, note, velocity, length) and pattern names and lengths. Known gaps:

- Group boundaries come from the patterns, so a group with no patterns merges into the next one, and in a one-sound group the sound and the group share a name row.
- Which pattern a note list belongs to is read from position order only; the pattern slot tables that say so exactly are not decoded yet.
- spookster.mxprj: notes found but no patterns (an older Boost header). Jazz basics and african: plug-in sounds only. guitar.mxprj is an empty project with one Guitar Rig effect.
- 960 ticks per quarter note is inferred, not checked in Maschine.

## Proposed plan (Ian to choose; Claude recommends option 1)

1. **Maschine2MIDI** (first converter, read only). A browser page in the house style: drop a `.mxprj`, get one MIDI file per pattern (and later per scene or the whole arrangement), with drum sounds mapped to General MIDI drum notes from their names (Kick 36, Snare 38, Clap 39, closed hi-hat 42, open hi-hat 46, crash 49, ride 51, toms, congas, shaker, cowbell …) and keyboard-mode sounds kept on their own channel with their real notes. It also lists each pad's sample. The MIDI then feeds the converters we already have (MIDI2Circuit, MIDI2Move, MIDI2EP). Needs: a JavaScript port of the reader, the pattern slot tables, and a check in Maschine of the tick rate.
2. **MaschineGM kit**. A General MIDI drum kit for Maschine built from GeneralUser GS samples, so MIDI from any RosettaGM tool plays correctly when imported into a Maschine pattern (Maschine imports MIDI files natively). First step: get one `.mxgrp` group file saved by Maschine to see whether it uses the same container, then decide between writing `.mxgrp` files and shipping a template project.
3. **MIDI2Maschine** (writing projects). Writing a whole `.mxprj` means rebuilding the Boost object graph, so the realistic route is patching a template project saved by Maschine: replace sample paths, note lists, pattern lengths and the tempo. Only after 1 and 2, and only with Maschine+ test loads.

The family would live in `maschinegm/` ("MaschineGM" in text), with menu entries added on every page when the first tool page exists.

## What would help from Ian

- One project saved on the Maschine+ itself, and one saved by Maschine 3 if he has it installed, to see whether the format changed.
- One Maschine group file (`.mxgrp`) and one sound file (`.mxsnd`) saved from a project.
- For the tick-rate check: in any project, a one-bar pattern with a kick on beats 1 and 3, saved, with the bar length noted.
