# Docs sweep handoff (24 Dec 2026)

Every page, help page, overview card, README and version list was read against what the tools do and what has been
tried on hardware. TracksDECK and RhythmDECK had their own sweep the same day (`tracksdeck-editing-handoff.md`).

Text only, except: SH4d2MIDI 0.7.2 gives SH4dGM user tones their own GM program, and the four x2Maschine converters'
download read-me (patch versions). Wording-only page edits didn't bump a version.

## What goes stale, to check after a change

- "Not yet tried on hardware" lines, once Ian has tried it.
- Cards on `<maker>/<device>/index.html`, the blurbs in `data/site.json`, and the source list in `converters/index.html`.
- Version numbers in the READMEs of `novation/circuit/`, `ableton/move/` and `teenage-engineering/ep/`.

## Left as is

- The clipped-audio note on the Maschine pages stays until Ian has tried one conversion per converter.
- FM-1 pages (being built in another thread) and CircuitVST (PR 175, no page yet on purpose) were not touched.
- SH4d2MIDI writes notes as stored, so a tone that sounds an octave down (SH4dGM basses) comes out an octave from
  MIDI2SH4d's source. The page says so; undoing it with `toneOctave` is a possible next step.
- Two stray `.whl` files at the repo root (numpy, pyfluidsynth, from PR 122) aren't used by anything: ask Ian, then delete.
