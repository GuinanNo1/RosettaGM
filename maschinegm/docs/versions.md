# MaschineGM tool versions

Each tool page shows its version next to its status badge. Maschine2MIDI takes its badge from
`VERSION` in `js/maschine2midi.js`; bump it, the badge text in `maschine2midi/index.html`, the card on
`maschinegm/index.html` and the page's `?v=` cache tags with each change. The reader
(`js/mxprj.js`) has its own `VERSION`.

| Tool | Current | Shown as |
|---|---|---|
| Maschine2MIDI | 0.1 | Experimental · v0.1 |
| mxprj.js reader | 0.1 | (not shown) |

## Maschine2MIDI 0.1 (6 Dec 2026)
First version. Reads groups, sounds (names, samples, plug-ins), patterns (notes) and scenes from a
Maschine 2 `.mxprj`; writes scenes in order (or every pattern, row by row) with a marker per section.
Drums go to one channel 10 track per group with GM notes guessed from sound names; Battery kits keep
their own notes; other sounds get a track each and a GM program guessed from names. Picks can be
changed on the page. Tested on 21 of Ian's projects (Maschine 2.1 to 2.17), MIDI round trip exact.
