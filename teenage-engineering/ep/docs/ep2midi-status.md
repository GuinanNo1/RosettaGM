# EP2MIDI: status and next steps

Handoff written 5 Dec 2026, updated for version **0.3** (PR 23 merged 0.1, PR 24 0.2). Format notes: [ep-file-formats.md](ep-file-formats.md).

## Where it is

- Page: `teenage-engineering/ep/ep2midi/` (script `js/e2m/app.js`), modelled on EP2EP: drop a `.ppak`, pick the song
  shape, download a `.mid` or a `.zip` with the samples.
- Conversion: `js/ep2midi.js` (`readProject`, `projectToMidi`, `samplesZip`, `soundIndex`, `identify`).
  It reads with `ep2ep.js` `readPpak` and the readers in `epproject.js`, and writes with
  `novation/circuit/js/midiwrite.js` `writeSMF` (which gained optional start-of-track controllers).
- Command line: `node teenage-engineering/ep/tools/ep2midi.mjs <project.ppak> [out.mid] [--scenes] [--full-backup] [--zip]`.
- Check: `node teenage-engineering/ep/tests/ep2midi_check.mjs [project.ppak ...]`. A generated test song (bass, chords,
  lead, drums; 724 notes) goes MIDI2EP then EP2MIDI and every note comes back on its part with the
  same time, pitch, velocity and (melodic) length, its GM program, and drums with their GM notes.
  Any `.ppak` given is converted both ways and parsed back.

## How it maps

- **Song shape:** song mode played out as one song, a `Scene n` marker at each scene (default), or each
  scene the song uses once, in scene order. No song mode: each scene with patterns, once. A scene lasts
  as long as its longest pattern; shorter patterns repeat inside it.
- **Tracks:** each pitched pad (key, legato or loop mode) is its own track and channel (1-16, skipping
  10; more than 15 share channels, with a warning). Each group's hit pads (one-shot, or key mode
  playing only the pad's root, which is how Rhythm2EP writes drums) share one drum track on channel 10.
- **EP_GM sounds:** recognised by name (`EP_GM 049 Strings`, `EP_GM Std Kick`, lower case after a trip
  through the EP) or by the full backup's slots (1-128 programs, 129-256 kits; by name, or by slot
  alone when "My EP has the EP_GM full backup" is ticked). Other drum samples get a GM note guessed
  from the name (kick 36, snare 38, hat 42...), else a free note from 60 up.
- **Simple / Advanced (0.3):** the picker below is Advanced only (`novation/circuit/js/mode.js`, key
  `circuitgm-advanced-e2m`). Previews (`js/e2m/player.js`): the pad's part (`padPhrase`, 4 bars) on its
  EP sample, and on the chosen GM sound (EP_GM program multisample, or the first kit sound with that
  drum note, Std first), fetched from `pack/EP_GM/`.
- **Pad by pad (0.2):** `planPads` lists every played pad with EP2MIDI's choice (`how`: ep_gm, name,
  free, none); the page shows it as a table with a ▶ preview of the EP sample, a family select (Drums,
  the 16 GM families, None) and a sound select (GM drum notes 35-81, or the family's 8 programs), and
  passes changes as `opts.map` (`{ a7: { drum: 39 } }`, `{ b7: { program: 49 } }`). Pitched samples
  that aren't EP_GM get a program guessed from the name (`PROGRAM_GUESS`), else none.
- **Mix:** pad volume to CC7 (inverse of the writers' 0.4 level curve), pan to CC10, the group's FX
  amount to CC91 when the master effect is reverb (inverse of MIDI2EP's square-root curve and 0.36
  scale). On a drum track the loudest pad sets CC7 and quieter pads play at lower velocities.
- **Left out (warned):** recorded fader and knob movements (pattern events whose pad byte isn't a
  multiple of 8), notes on empty pads, other master effects. Built-in sounds (slots above 999) and
  sounds not in the backup are named by slot.

## Tried on

The project files' `.ppak`s: Le Freak and Genius of Love (MIDI2EP), VOODOO PEOPLE (Rhythm2EP), I Feel
Love (Tracks2EP), the EP_GM demo and starter. All convert; MIDI2EP projects come back with their
GM programs and kits. Big Fun (Ian's EP-40 project) converts to "a good MIDI approximation".

## Open

- Song shape: Ian chose the linear song with scene markers (5 Dec 2026). Tracks and the zip: built on
  the recommended answers, not yet commented on.
- Big Fun (Ian's EP-40 project, 5 Dec 2026): "a good MIDI approximation of the song". It led to the
  pad picker. Not kept in the repo.
- Recorded automation could become controller changes once its values are understood.
