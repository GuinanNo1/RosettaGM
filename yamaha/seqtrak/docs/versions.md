# SeqtrakGM tool versions

Each tool page shows its version next to its status badge. SEQTRAK Probe takes its badge from
`VERSION` in `js/stk-sysex.js`; bump it, the badge text in `probe/index.html`, the card on
`yamaha/seqtrak/index.html` and the page's `?v=` cache tags with each change.

| Tool | Current | Shown as |
|---|---|---|
| SEQTRAK Probe | 0.1 | For testing · v0.1 |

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
