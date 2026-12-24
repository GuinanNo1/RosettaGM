# SeqtrakGM tool versions

Each tool page shows its version next to its status badge. SEQTRAK Probe takes its badge from
`VERSION` in `js/stk-sysex.js`; bump it, the badge text in `probe/index.html`, the card on
`yamaha/seqtrak/index.html` and the page's `?v=` cache tags with each change.

| Tool | Current | Shown as |
|---|---|---|
| SEQTRAK Probe | 0.1 | For testing · v0.1 |
| Seqtrak2MIDI | 0.1 | For testing · v0.1 (`S2M_VERSION` in `js/s2m-core.js`) |
| MIDI2Seqtrak | 0.2 | Draft · v0.2 (`WRITE_VERSION` in `js/stk-write.js`, shared) |
| Tracks2Seqtrak | 0.2 | Draft · v0.2 (same) |

## MIDI2Seqtrak 0.2 (24 Dec 2026)

- Bars follow the time signature most of the song is in, not the first one in the file (Ian's Wii Shop: 3/4 + 3/4 + 2/4, then 4/4); a note says so, and another says when the meter changes later in the song. See `docs/meter-handoff.md`. Tracks2Seqtrak shares the version number; its conversion is unchanged.

## MIDI2Seqtrak 0.1 and Tracks2Seqtrak 0.1 (16 Dec 2026, drafts)

- First writers, tested only against `tests/fake-seqtrak.js`. One page script (`js/stk-write-app.js`,
  `<body data-tool>` picks the loader), shared core `js/stk-write.js`, Circuit loader `js/c2st-core.js`.
- Per-part routing (drum notes to the 7 drum tracks, melodic parts to SYNTH 1/2, DX, re-typed drum tracks),
  a factory-preset picker per track with search and a name-matched suggestion, section length, tempo,
  project list and slot pick with a confirm tick, write log. Song grid (tracks x scenes, click a cell to
  mute that track in that scene, written as scene mutes) and a ▶ preview with the EP_GM General MIDI samples
  (Maschine2MIDI's `SongPreview`), with the playing scene highlighted (Ian asked, 16 Dec). Handoff: `docs/seqtrak-writer-handoff.md`.

## SEQTRAK Probe 0.1 (8 Dec 2026)

- First page. Connects over Web MIDI (SysEx), reads the SEQTRAK and shows: identity and firmware,
  battery, current project, the eight project names and tempos, tempo and pattern-select mode, each
  track's type, sound (name and preset number), volume, mute, selected pattern and the six pattern
  lengths, the notes of every track's selected pattern, and the scenes. Saves a JSON log with every
  message sent and received. Optional Listen logs sound changes (Bank Select + Program Change, with the
  preset's name), notes and CCs.
- Read only: every outgoing message passes `isReadOnly()`, a whitelist of Parameter Requests, the
  project-list dump request and the Identity Request. Tested against `tests/fake-seqtrak.js` only; not
  yet run on a SEQTRAK.

## Seqtrak2MIDI 0.1 (15 Dec 2026)

- First version. Reads the current project over Web MIDI: track settings, scenes, then every reachable
  pattern of every track (1-3, or 1-6 when Pattern Select Mode is advanced) by selecting it with
  Pattern Select (`30 5p 0F`), reading the selection back, and reading its notes; every track is put back
  on its own pattern at the end (in a `finally`). Refuses while the sequencer plays.
- Writes a type-1 MIDI file with the shared writer: one section per scene (markers), scene mutes kept,
  shorter patterns repeat; GM channels (Drum tracks on 10 with a GM note from the sound name, DX on 12,
  DrumKit keys as played) or SEQTRAK channels 1-11. Tested only against `tests/fake-seqtrak.js`.

- MIDI2Seqtrak and Tracks2Seqtrak **0.1.1** (24 Dec 2026): load step and help, see `docs/load-step-handoff.md`: a file dropped anywhere on the page loads, a wrong kind of file gets a message with links, the load box shrinks to one line after a load, long help is behind i buttons. The conversion is unchanged.
