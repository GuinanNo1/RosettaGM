# AiraDECK: handoff

Ian's idea and name (27 Dec 2026): a DECK that knows which AIRAs are connected (USB or MIDI channel), takes a MIDI2Aira file for the
pattern count, and switches patterns on all of them. Loading the files onto the machines is a bonus for later.

## State: 0.1, never tried on a real machine

- `airadeck/index.html`, `js/airadeck-app.js` (page), `js/deck-player.js` (clock and pattern changes, no DOM), `js/deck-song.js` (files, no DOM).
- The page is the clock: 24 per beat, Start, Stop, sent up to 120 ms ahead with Web MIDI timestamps from a worker's timer, so a
  background tab keeps time. Clock goes once per output port, even when several machines share it by MIDI Thru.
- Pattern change = program change 0-63 (1-01 to 4-16), channel 16 unless changed. By default asked for one beat before the pattern ends.
- USB machines are found by port name (`MACHINES` in deck-player.js; the names are assumed). Machines on MIDI cables are added by hand.
  With `txPc` on, a machine's own program changes show which pattern it is on and on which channel.
- MIDI2Aira 0.11 writes the song's first pattern, count and tempo into the zip's comment (`markZip`). Without it (older zips, backups,
  a zip the computer unpacked) the range is a guess that the page says to check.

## From Roland's manuals

- T-8, S-1, J-6 and P-6: program change 0-63 sent and received, default channel 16; clock, Start and Stop sent and received. No song position.
- T-8 menu (SHIFT + OCT+), S-1 menu (SHIFT + pad 15): `rxPc`, `txPc`, `Pc.Ch`, `SYnC` (Auto / Int / MIDI / USB). A SYNC IN cable always wins.
- A pattern picked by hand while playing starts when the current one ends (T-8 and S-1). Not said for program changes.
- T-8 `Pattern Sync` (OFF, Once, Always): how drums and bass change together. MIDI2Aira gives both the same length, so any should do.

## To find out on Ian's T-8 and S-1

1. Are they found by name when plugged in?
2. Does a program change wait for the pattern's end? If it switches at once, "at the last moment" is the setting to use.
3. Does Start play from step 1, in time on both, and does a long song stay together?
4. The Test log (Copy the log) holds what was sent and when each machine reported its change: ask for it with any report.

## Next

- Guided loading: copy each machine's files to its drive from the page (Chrome's folder access); the person still starts restore mode by hand.
- Song order and repeats as in SH4dDECK's song list; following a machine's own clock and Start button; joining while playing.

## Tests

`node roland/aira/tests/airadeck_check.mjs`; with the repo root on port 8765, `node roland/aira/tests/airadeck_page_check.cjs <song.mid> [screenshot dir]`.
