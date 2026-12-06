# EP2Move status (handoff)

EP2Move (`movegm/ep2move/`, alpha 0.1, 6 Dec 2026) turns an EP project backup (`.ppak`, EP-40 / EP-133 /
EP-1320) into Ableton Move Sets (`.ablbundle`).

- Core: `movegm/js/ep2move.js` (ES module). Reads with EP2MIDI's `readProject` / `planPads` / `identify`
  (`ep_gm/js/ep2midi.js`), writes with MIDI2Move's core (`movegm/js/m2m-core.js`: `trackDevice`, now
  exported, `cleanNotes`, `allocateVoices`, `writeZip`, `jstr`). The Set JSON has the same keys as the
  MIDI2Move Sets that passed the hardware tests (schema 1.8.3, no `timeSignature`: EP scenes are 4/4).
- Page: `movegm/ep2move/index.html`, script `movegm/js/ep2move-app.js`. MoveGM presets come from
  `movegm/pack/MoveGM/` on the site.
- Check: `node movegm/tests/ep2move_check.mjs outdir file.ppak ...` (from the repo root) prints the
  plan and checks clip lengths, same-pitch overlaps and sample references. `GM=0` uses the EP's own
  samples for EP_GM instruments.

## Mapping (Ian's rule: editable and understandable before fidelity)

- EP group A-D -> Move track 1-4.
- Group of hit pads -> drum track (MoveGM Standard kit as the template, every pad's sample replaced).
  EP pads 1-9, 0, ., ENTER -> Move pads 1-12 (notes 36-47). Pads with a sample but no notes come too.
- Group with one pitched pad only -> instrument track (Melodic Sampler). EP_GM instrument -> MoveGM
  preset (default; page checkbox); any other sample -> the MoveGM 001 Sampler with the sample swapped,
  `Voice_Transpose = 60 - root`, gate envelope.
- Groups with no notes leave their track free; free tracks take the pitched pads that would lose
  most on a drum track (highest polyphony, then most notes). A group with samples but no notes at all
  becomes a kit track.
- Pitched pads left on a drum track: per-note pitch bend (as MIDI2Move pads), extra voices for chords
  from pads 13-16 (max 4 per pad).
- Multisample sounds (EP-40 `sample.mode: multi`) used as EP samples: the zone holding the pad's median
  note, its sustain loop repeated out to 4 s, 50 ms fade.
- WAVs are rewritten as plain PCM (fmt + data), dropping TE's TNGE chunk. Sample rates are kept
  (Move resamples; 46.875 kHz EP-133 samples untested on the Move).
- Scenes: each scene the song plays, once, in first-play order; scenes over 16 bars split into
  16-bar Move scenes; 8 Move scenes per Set. Each clip = its group's pattern at its own length.
- Mix: pad volume -> drum cell / Sampler Volume (dB = 100 log10(vol/100), -4 dB headroom), pad pan,
  pad pitch -> Voice_Transpose. EP release 0-255 -> 0.1 + (r/255)^2 x 5 s: a guess, to check by ear.
- Not carried: master FX / FX sends, automation, trim, attack, time stretch.

## Test Sets (project files `movegm/ep2move-tests/`, 6 Dec 2026)

EP_GM demo (MoveGM presets, and an "own samples" copy using the EP_GM multisample zones), Le Freak
MIDI2EP 0.2 (2 Sets), VOODOO PEOPLE v0.21 (Rhythm2EP: own samples, pitched pads on drum tracks),
EYE EP-40 (an EP-133 example project via EP2EP; long scenes split; private, not in the repo).

To check on the Move: Sets upload and load; drum pads play the EP samples at the right level;
pitched pads play in tune (pitch bend); instrument tracks with the EP's own samples are in tune
(root key / Voice_Transpose); release times; split scenes play on.

## Hardware results

- 6 Dec 2026 (Ian, VOODOO PEOPLE v0.21, alpha 0.1): Set uploads and plays; the long guitar loop on
  the first clip faded away instead of playing through. Cause: one-shot pads kept the kit template's
  A-H-D envelope (hold 1 ms, decay 10 s). Fixed in 0.2: hold 60 s, decay 1 s.

## Open

- Hardware results for the test Sets above.
- Ian's Big Fun.ppak (used for EP2MIDI) isn't in project files or his Claude folder; convert it once he
  attaches it.
- Possibly more than 8 scenes per Set (Move Sets with 9 scenes have been seen); untested, so 8 for now.
