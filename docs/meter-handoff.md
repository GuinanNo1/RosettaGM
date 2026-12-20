# Meter (time signature) handoff: main meter for every MIDI2 tool, and following meter changes

Ian, 20 Dec 2026. Found with his Wii Shop MIDI file (Circuit testdata `midi/`): it opens with 3/4 + 3/4 +
2/4 bars and is in 4/4 from bar 3 (tick 3840 at 480 ppq). Every MIDI2 tool takes the **first** meter in the
file, so the whole song was cut into 3/4 bars and every pattern started partway through a 4/4 bar.

## Done: MIDI2Aira 0.9.1

- `novation/circuit/js/midifile.js`: `parseMidi()` now also returns `timeSigs` (every meter event; additive,
  nothing else changed). New `mainMeter(song)` = the meter with the most total time and the tick where it
  first starts; `alignToMeter(song)` = a copy in that meter, notes moved later by `pad` ticks when the bars
  before it don't add up to whole bars of it (Wii Shop's do, so pad 0). Returns `{ song, meter, pad, changed }`.
- `roland/aira/js/m2a-app.js` calls `alignToMeter` straight after `parseMidi` and shows a note when it changed
  anything (replacing the core's "follows the first one" warning).

## Stage 1, next session: the same fix in the other MIDI2 tools

Each tool reads `song.timeSig` after `parseMidi`; swapping in `alignToMeter(parseMidi(...)).song` (and the note)
should be all most of them need. Check each tool's tests and its "time signature changes" warning text.

| Tool | Where the meter is read |
|---|---|
| MIDI2Circuit | `novation/circuit/js/app.js`, `convert.js`, `packsong.js` |
| MIDI2Rhythm | `novation/circuit/js/m2r/app.js`, `m2r/arrange.js` |
| MIDI2EP | `teenage-engineering/ep/js/sources/midi.js` |
| MIDI2Maschine | `native-instruments/maschine/js/m2ms-core.js` (writes the project meter: use the main one) |
| MIDI2SH4d | done 20 Dec (0.13): `m2sh-app.js` calls `alignToMeter` |
| MIDI2Seqtrak | `yamaha/seqtrak/js/stk-write.js`, `stk-write-app.js` |
| MIDI2Move | **own parser**: `ableton/move/js/m2m-core.js` `parseMidi` (line ~162 takes the first `timesig`); port `mainMeter` there or switch it to midifile.js. The Set's `timeSignature` should be the main meter (Wii Shop became a 3/4 Set on 6 Dec). |

Not affected: the groovebox-to-groovebox tools (they read device files: Circuit, EP, T-8, S-1, SH-4d have no
meter; a Move Set and a Maschine project have one) and the 2MIDI tools (one meter out, which is right).

Test file: Ian's Wii Shop MIDI (private, never in the repo). Expect 4/4, pad 0, kicks on the same steps in
every 32-step pattern.

## Stage 2, future (when there's nothing else on): follow meter changes

No device format stores a meter change: Move (one per Set) and Maschine (one per project) have a single meter;
Circuit, EP, T-8, S-1, SH-4d, SEQTRAK and Tracker have only a length per pattern. A song that really changes
meter could still be done on the pattern-based devices by cutting each section into patterns of its own bar
length and chaining them (Maschine: Arranger sections of different lengths, see the Maschine handoff). Idea: an
Advanced "Follow meter changes" option that turns `timeSigs` into sections and runs each tool's arranger per
section. Move can't follow changes (one meter per Set).
