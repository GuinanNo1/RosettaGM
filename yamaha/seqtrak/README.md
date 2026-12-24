# SeqtrakGM: Yamaha SEQTRAK

RosettaGM tools for Yamaha's SEQTRAK groovebox. Started 8 Dec 2026; early research (only the Probe has run on a SEQTRAK).

The SEQTRAK has no project file a user can make: projects and sounds go on and off through Yamaha's
SEQTRAK app. But a connected SEQTRAK can be read and written over USB MIDI SysEx, so SeqtrakGM's tools
are pages that talk to the unit from Chrome or Edge (Web MIDI with SysEx). Protocol facts come from
[jaeggerr/seqtrak-docs](https://github.com/jaeggerr/seqtrak-docs) (MIT licence, © 2026 Jaeger).

| Path | What it is |
|---|---|
| `index.html` | SeqtrakGM overview page |
| `probe/` | SEQTRAK Probe 0.1: read-only report and log from a connected SEQTRAK |
| `seqtrak2midi/` | Seqtrak2MIDI 0.1: the project on a connected SEQTRAK to a MIDI file |
| `midi2seqtrak/`, `tracks2seqtrak/` | MIDI2Seqtrak and Tracks2Seqtrak 0.2 (drafts): a MIDI file or Circuit Tracks project written into an empty project slot; handoff `docs/seqtrak-writer-handoff.md` |
| `js/stk-write.js`, `js/stk-write-app.js`, `js/c2st-core.js` | Their writer, page script and Circuit loader |
| `js/s2m-core.js`, `js/s2m-app.js` | Seqtrak2MIDI reader + song builder (no DOM), and its page script |
| `js/stk-sysex.js` | Read requests, the read-only guard (`isReadOnly`), reply parsers |
| `js/probe.js` | The Probe page |
| `data/seqtrak-presets.json` | The 2,032 Drum/Synth/DX and 392 SAMPLER preset names (from seqtrak-docs, MIT) |
| `tools/make_presets_json.py` | Builds that JSON from seqtrak-docs' `data/presets.csv` |
| `tests/stk_sysex_check.mjs` | Checks the helpers against seqtrak-docs' worked examples, and the guard |
| `tests/fake-seqtrak.js` | A pretend SEQTRAK that answers the Probe's reads |
| `tests/s2m_check.mjs` | Seqtrak2MIDI core against the fake (optionally a Probe log) |
| `tests/s2m_page_check.mjs` | Seqtrak2MIDI page in headless Chromium against the fake |
| `tests/probe_page_check.mjs` | Runs the Probe page in headless Chromium against the fake |
| `docs/seqtrak-status.md` | Findings, plan and what to ask the tester for |
| `docs/versions.md` | Version shown on each page |

Tests, from the repo root:

```
node yamaha/seqtrak/tests/stk_sysex_check.mjs
python3 -m http.server 8765 &   # repo root
node yamaha/seqtrak/tests/probe_page_check.mjs [--shots DIR]
node yamaha/seqtrak/tests/s2m_check.mjs [probe-log.json]
node yamaha/seqtrak/tests/s2m_page_check.mjs [--shots DIR]
```

Not affiliated with Yamaha; "SEQTRAK" is a trademark of Yamaha Corporation.
