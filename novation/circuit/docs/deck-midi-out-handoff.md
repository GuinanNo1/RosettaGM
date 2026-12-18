# MIDI out in TracksDECK and RhythmDECK: handoff (19 Dec 2026)

## State (merged, PR 126)
- TracksDECK 0.34 and RhythmDECK 0.2 send the playing project's notes over Web MIDI.
- UI: "MIDI out: Off/On" toggle (off by default; back on at a later visit only if it was on and
  MIDI is already allowed) and "⚙ MIDI" dialog left of the keyboard status: MIDI keyboard on/off,
  MIDI out on/off, output port (auto-picked when there's one, or one named like the device),
  channel per track (Off, 1-16), Delay (ms, -200..200), "… defaults". Settings in localStorage
  (`circuitgm-tracksdeck-midiout`, `circuitgm-rhythmdeck-midiout`).
- Defaults (Ian): Tracks Synth 1/2 = ch 1/2, MIDI 1/2 = ch 3/4, drums = ch 10 on notes 60/62/64/65.
  Rhythm tracks 1-8 = ch 1-8 at the step's note (60 = sample pitch).
- Code: `js/pw/midiout.js` (channels, timestamps from `AudioContext.getOutputTimestamp`, panic),
  `js/pw/midiui.js` (toggle + dialog), hook in `js/player.js` `schedule()` / `stop()`.
  Muted / solo-excluded tracks don't send; Stop sends note-offs + All Notes Off.
- Browsers: Chrome, Edge, Opera; Firefox after its permission prompt; no Safari / iOS.

## Tests
- `node tests/ui_midiout.cjs [out dir] [.circuitrhythmpack with songs]` (repo root on port 8765),
  fake Web MIDI output. Passed 19 Dec. Not yet tried with real gear.

## Open / next
- Try on hardware: Tracks MIDI 1/2 into a synth; Delay setting vs. latency.
- Not sent yet: hand-played notes (keyboard, pads), MIDI clock / start-stop, CCs (macros, levels),
  program changes, Rhythm tracks as one ch-10 drum map (36, 38, 40, 41, 43, 45, 47, 48).
