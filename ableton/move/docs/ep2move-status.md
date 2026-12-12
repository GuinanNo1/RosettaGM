# EP2Move status (handoff)

EP2Move (`ableton/move/ep2move/`, alpha 0.1, 6 Dec 2026) turns an EP project backup (`.ppak`, EP-40 / EP-133 /
EP-1320) into Ableton Move Sets (`.ablbundle`).

- Core: `ableton/move/js/ep2move.js` (ES module). Reads with EP2MIDI's `readProject` / `planPads` / `identify`
  (`teenage-engineering/ep/js/ep2midi.js`), writes with MIDI2Move's core (`ableton/move/js/m2m-core.js`: `trackDevice`, now
  exported, `cleanNotes`, `allocateVoices`, `writeZip`, `jstr`). The Set JSON has the same keys as the
  MIDI2Move Sets that passed the hardware tests (schema 1.8.3, no `timeSignature`: EP scenes are 4/4).
- Page: `ableton/move/ep2move/index.html`, script `ableton/move/js/ep2move-app.js`. MoveGM presets come from
  `ableton/move/pack/MoveGM/` on the site.
- Check: `node ableton/move/tests/ep2move_check.mjs outdir file.ppak ...` (from the repo root) prints the
  plan and checks clip lengths, same-pitch overlaps and sample references. `GM=0` uses the EP's own
  samples for EP_GM instruments.

## Mapping (0.3; Ian's rules: editable and understandable before fidelity, one Set per song, tracks for chords)

- Tracks: polyphonic pitched pads (more than one note at once and over 10% of notes overlapping) get
  Melodic Sampler tracks first, by polyphony then note count; free tracks then go to the busiest
  single-note lines. EP_GM instrument -> MoveGM preset (page checkbox); any other sample -> the
  MoveGM 001 Sampler with the sample swapped, `Voice_Transpose = 60 - root`, gate envelope.
- Kits: hit pads, grouped by EP group, packed into as few 16-pad kits as possible (MoveGM Standard
  kit as the template). One group on a kit keeps the EP layout (EP pads 1-9, 0, ., ENTER -> Move pads
  1-12); several groups sit one after another. Idle pads (sample, no notes) fill the free pads.
- Pitched pads left on a kit: one pad, per-note pitch bend, top note of a chord. Advanced
  (`spreadChords`): up to 4 pads per part (Ian, 6 Dec: clever, but an advanced option).
- One-shot pads: A-H-D, 60 s hold (0.1's 10 s decay faded long samples).
- Scenes (`fitScenes`, same rules as Circuit2Move's): one Move scene per EP scene when there are 8 or
  fewer and none is over 64 beats (clips keep their pattern length and loop); otherwise the song order
  is cut into Move scenes of up to 64 beats with identical runs reused; then the same at half tempo
  (Move tempo / 2, all times / 2, step editor 1/32) and quarter (1/64). Only if nothing fits: several
  Sets of 8. Circuit2Move is adding a shared `M2M.fitScenes` to m2m-core; EP2Move should switch to
  it once it's on main (it needs section parts with offsets, for EP scenes over 64 beats).
- Multisample sounds used as EP samples: the zone holding the pad's median note, loop unrolled to
  4 s, 50 ms fade. WAVs rewritten as plain PCM; sample rates kept.
- Mix: pad volume -> dB = 100 log10(vol/100) with -4 dB headroom, pan, pitch. EP release 0-255 ->
  0.1 + (r/255)^2 x 5 s (a guess).
- FX (Ian, 6 Dec: a kit has one send effect with per-pad amounts plus one effect on the whole kit; a
  Sampler track has two insert effects with their own mix): the EP master effect (delay, reverb,
  distortion -> saturator, chorus, filter -> autoFilter; compressor: none) goes on each kit's return
  chain (full wet) with each pad's send = 40 log10(group FX amount) dB, and as an insert on each
  instrument track with mix = amount^2 (the EP fader is a square-root amount, as MIDI2EP writes it).
  0.3 was far too wet (Ian); the cause was its 12.5 s reverb, not the levels (Ian: "it's the reverb type").
  0.5 uses the 1.8 s Hall Shine reverb at 0.3's levels (0.4 had also cut sends 6 dB and halved mixes).
  0.8: less dense versions under Advanced (`opts.maxSlow` 4/2/1, `opts.maxBars` 16/8/4; several Sets if needed).
  0.9: fitting is the shared M2M.fitScenes; FX go through M2M.fxDevice / addKitSend / addInsert / sendDb (m2m-core.js).
  0.6: reverb type under Advanced options (`opts.reverb`; 0.7 default Default Reverb 1.2 s, Ian's pick; Hall Shine, Hall Bright, Parking Garage, none),
  from `reverbPresets` in the templates (factory values, `presetUri` kept). More presets (Arena Tail, Hall Damped,
  Plate Damped, Room Wood...) need a Set Ian saves with each one on a track, unedited.
  Templates `ableton/move/data/move-fx-templates.json` from Ian's own Sets (303 TEMPTATION, Can You Feel It) (reverb mix is
  `MixDirect`, the others `DryWet`). The kit-wide insert slot and the second Sampler slot stay free.
  Untested on the Move.
- Not carried: EP effect knob settings, automation, trim, attack, stretch.

## Test Sets (project files `ableton/move/ep2move-tests/`, 6 Dec 2026)

EP_GM demo (MoveGM presets, and an "own samples" copy using the EP_GM multisample zones), Le Freak
MIDI2EP 0.2 (2 Sets), VOODOO PEOPLE v0.21 (Rhythm2EP: own samples, pitched pads on drum tracks),
EYE EP-40 (an EP-133 example project via EP2EP; long scenes split; private, not in the repo).

To check on the Move: Sets upload and load; drum pads play the EP samples at the right level;
pitched pads play in tune (pitch bend); instrument tracks with the EP's own samples are in tune
(root key / Voice_Transpose); release times; split scenes play on.

## Hardware results

- 6 Dec 2026 (Ian, 0.2 Sets): "everything seems to play in tune and sounds ok". Asked for one Set per
  song (no easy way to chain Sets on the Move) and tracks for polyphonic parts -> 0.3.

- 6 Dec 2026 (Ian, VOODOO PEOPLE v0.21, alpha 0.1): Set uploads and plays; the long guitar loop on
  the first clip faded away instead of playing through. Cause: one-shot pads kept the kit template's
  A-H-D envelope (hold 1 ms, decay 10 s). Fixed in 0.2: hold 60 s, decay 1 s.

## Open

- Hardware results for the test Sets above.
- Ian's Big Fun.ppak (used for EP2MIDI) isn't in project files or his Claude folder; convert it once he
  attaches it.
- Possibly more than 8 scenes per Set (Move Sets with 9 scenes have been seen); untested, so 8 for now.
