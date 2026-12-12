# EP series handoff, 4 Dec 2026

Where the Teenage Engineering EP work stands at the end of 4 Dec 2026, and what comes next.
Everything below is merged to `main` and live on the site.

**Next session:**
1. Ian's minor changes to the EP_GM pack page. He'll describe them; they weren't given on 4 Dec.
2. Build EP2MIDI.

## What's live

| Tool | Version | State | Handoff |
|---|---|---|---|
| Rhythm2EP | 0.22 | Verified on Ian's EP-40 | [rhythm2ep-status.md](rhythm2ep-status.md) |
| Tracks2EP | 0.11 | Verified on Ian's EP-40 | [tracks2ep-status.md](tracks2ep-status.md) |
| MIDI2EP | 0.2 | Verified on Ian's EP-40 | [midi2ep-status.md](midi2ep-status.md) |
| EP2EP | 0.2 | EP-133 to EP-40 tested; other directions experimental | [ep2ep-status.md](ep2ep-status.md) |
| EP_GM sound set | 0.2 | Verified on Ian's EP-40 | [epgm-status.md](epgm-status.md) |
| EP_GM pack page | 0.2 | Verified on Ian's EP-40 | [epgm-status.md](epgm-status.md) |

Version history for each tool is in [versions.md](versions.md). Format notes and hardware results
are in [ep-file-formats.md](ep-file-formats.md).

Note: the coordinator's handoff request named Tracks2EP 0.10 and Rhythm2EP 0.21. Those were the
versions after PR 16. Both moved on with PR 17, MIDI2EP's shared code (Tracks2EP 0.11, Rhythm2EP 0.22), with no change to
what they write.

## What was done on 4 Dec 2026

The PRs, in order:
- **PR 15.** The EP_GM sound set: 128 GM instruments as EP-40 multisamples, using GeneralUser
  GS's own key ranges and sustain loops. Tracks2EP 0.8 plays MIDI 1 and 2 on it.
- **PR 16.** Tracks2EP 0.9 looped synth renders, and Rhythm2EP 0.21 fixes from the listening
  notes.
- **PR 17.** MIDI2EP 0.2.
- **PR 18.** The EP_GM pack page (`teenage-engineering/ep/pack/`).

### Listening-note results (Ian's EP-40, all done)

- **EP_GM demo:** "plays perfectly. Sounds very good."
- **I Feel Love (Tracks2EP):** looped strings and MIDI parts on EP_GM. "Sounds great", with no
  problems heard.
- **VOODOO PEOPLE (Rhythm2EP):**
  - Group A at 0.20 was too dry and about 10% too quiet.
  - No reverb was heard on groups B and D.
  - 0.21 fixed both. Its level curve is 0.32, and a track's two sends now count together.
    Group FX amounts follow a square-root curve. Ian: "I can hear the right levels."
  - Pad order: good. The silent 2-bar tail scene: no complaint.
- **Le Freak and Genius of Love (MIDI2EP):**
  - 0.1: "They sound fantastic", but the reverb was about 15% too much.
  - 0.2 scales CC91 by 0.36. Ian: "It's good."
- **EP_GM pack page:**
  - A single EP_GM WAV (049 Strings), dropped onto a sound slot in TE's EP sample tool, keeps its
    key ranges and loops. Ian: "perfect."
  - The starter `.ppak` (band, synths, Std and 808 kits): "all good."

### Facts settled on 4 Dec

- **Which models play multisamples and loops:**
  - The EP-40 does.
  - The EP-1320 does: TE's product page says many of its sounds are multisamples, and a user's
    Medieval multisample set plays on it. This is unconfirmed here, because nobody has an EP-1320.
  - The EP-133 has no loops (Ian checked).
- **The writer, by model:**
  - EP-40 and EP-1320 get EP_GM multisamples.
  - The EP-133 gets one region per instrument. The loop is written out to the longest note
    (8 s at most), and the notes are moved to that region's root.
- **Design rule (Ian):** an understandable, editable EP project matters more than fidelity. Use
  one sample, on one pad, per track part.

## Open items

- **EP_GM pack page:** Ian's minor changes, to be described in the next session.
- **MIDI2EP:**
  - Are 8-bar scenes a good size to edit? Ian hasn't said yet.
  - Tempos above the EP's range are written as they are. For example, Don't You Want Me is
    234 BPM.
- **Rhythm2EP:** does a group level or group filter (Advanced) show on the EP's fader and change
  the sound? Not heard yet.
- **Tracks2EP:** still to check, per [tracks2ep-status.md](tracks2ep-status.md):
  - synth pitch with a scale root other than C;
  - whether synth release is too abrupt on pads.
- **EP-133 and EP-1320 output:** untested. Ian owns an EP-40 only.

## Next: EP2MIDI

EP2MIDI turns an EP project backup (`.ppak`) into a Standard MIDI File. It's the reverse of
MIDI2EP and is listed as "Planned" on `teenage-engineering/ep/index.html`.

**What exists to build on:**
- **Reading a `.ppak`:** EP2EP already does this (`teenage-engineering/ep/js/ep2ep.js`, `eptar.js`). The
  readers in `teenage-engineering/ep/js/epproject.js` are:
  - `readPad` (sound slot, play mode, root, volume, pan);
  - `readPattern` (events per group and pattern, at 96 ticks per beat);
  - `readScenes` (scenes and song list);
  - `readTempo`, `readGroupParam` and `readFx`.
- **Writing MIDI:** `novation/circuit/js/midiwrite.js` `writeSMF(song)`, the writer Circuit2MIDI uses.
- **Page:** the shared four-step page script `teenage-engineering/ep/js/r2e/app.js` is built for the other
  direction. The EP2EP page (`teenage-engineering/ep/ep2ep/`) is the closer model: drop a `.ppak`, get a file.

**Questions for Ian:**
1. **Song shape.** Should song mode expand into one linear MIDI song? Or should it write the
   patterns, one per scene? Recommended: the linear song, with each scene marked.
2. **Tracks.** One MIDI track per group, or per pad?
   - Recommended: per group, with key-mode pads as pitched notes and one-shot pads as
     drum-style notes, one note per pad.
   - Should EP_GM sounds map back to their GM program, and EP_GM kits to channel 10? The
     sound names (`EP_GM 049 Strings`) make this possible.
3. **Samples.** MIDI can't carry them. Should the WAVs be offered alongside the MIDI file as a
   zip?
