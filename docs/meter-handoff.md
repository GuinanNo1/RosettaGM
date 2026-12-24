# Meter (time signature) handoff: main meter for every MIDI2 tool, and following meter changes

Ian, 20 Dec 2026. Found with his Wii Shop MIDI file (Circuit testdata `midi/`): it opens with 3/4 + 3/4 +
2/4 bars and is in 4/4 from bar 3 (tick 3840 at 480 ppq). Every MIDI2 tool took the **first** meter in the
file, so the whole song was cut into 3/4 bars and every pattern started partway through a 4/4 bar.

## Stage 1, done: every MIDI2 tool uses the main meter

MIDI2Aira 0.9.1 and MIDI2SH4d 0.13 on 20 Dec 2026; MIDI2Circuit 0.22, MIDI2Rhythm 0.32, MIDI2EP 0.6,
MIDI2Maschine 0.9, MIDI2Seqtrak 0.2 and MIDI2Move alpha 0.12 on 24 Dec 2026 (not yet tried by Ian with his Wii Shop file).

In `novation/circuit/js/midifile.js`:

- `parseMidi()` still gives `timeSig` = the file's first meter, plus `timeSigs` (every meter event).
- `mainMeter(song)`: the meter with the most total time, and the tick where it first starts.
- `alignToMeter(song)`: a copy in that meter, notes moved later by `pad` ticks when the bars before it don't add up
  to whole bars of it (Wii Shop's do, so pad 0). `timeSigChanges` then counts only the changes after it starts.
- `inMainMeter(song)`: that song with `meterNote` set when anything changed. **New MIDI2 tools: call
  `inMainMeter(parseMidi(...))`** and show `meterWarnings(song, 'patterns' | 'scenes')`.

MIDI2Aira and MIDI2SH4d call `alignToMeter` themselves and write their own note. MIDI2Move has its own reader:
`M2M.mainMeter` in `ableton/move/js/m2m-core.js` is a copy of the rule, and the test checks that the two agree.
MIDI2Maschine's project and MIDI2Move's Set are written in the main meter.

Test: `node tests/meter_check.mjs` (made-up songs with Wii Shop's opening, a 1/4 pickup, a later change, plain 4/4
and 12/8); with the repo root on port 8765, `node tests/meter_page_check.cjs [screenshot folder]` loads them in the pages.

Known limit: the bar lines are set where the main meter **first** starts. One odd bar in the middle (4/4 with a
single 2/4 bar) still shifts everything after it; the page warns, and stage 2 is the real fix.

Not affected: the groovebox-to-groovebox tools (they read device files: Circuit, EP, T-8, S-1, SH-4d have no
meter; a Move Set and a Maschine project have one) and the 2MIDI tools (one meter out, which is right).

## Stage 2, future (when there's nothing else on): follow meter changes

No device format stores a meter change: Move (one per Set) and Maschine (one per project) have a single meter;
Circuit, EP, T-8, S-1, SH-4d, SEQTRAK and Tracker have only a length per pattern. A song that really changes
meter could still be done on the pattern-based devices by cutting each section into patterns of its own bar
length and chaining them (Maschine: Arranger sections of different lengths, see the Maschine handoff). Idea: an
Advanced "Follow meter changes" option that turns `timeSigs` into sections and runs each tool's arranger per
section. Move can't follow changes (one meter per Set).
