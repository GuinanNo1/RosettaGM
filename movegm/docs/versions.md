# MoveGM tool versions

Each MoveGM page shows its version next to its title. Bump it, and the `?v=` cache tags on the page's CSS/JS, with each change. Paths below are relative to `movegm/`.

| Tool / pack | Version | Shown as |
|---|---|---|
| MIDI2Move | 0.10 | alpha 0.10 (`midi2move/index.html`, `midi2move/help.html`, overview card) |
| EP2Move | 0.8 | alpha 0.8 (`ep2move/index.html`, overview card) |
| Circuit2Move | 0.1 | alpha 0.1 (`circuit2move/index.html`, `circuit2move/help.html`, overview card) |
| MoveGM pack | 0.4 | v0.4 (`pack/index.html`, `pack/README.txt`, release `movegm-v0.4`) |

## MIDI2Move
- **alpha 0.10** (6 Dec 2026): first Move hardware upload of a MIDI2Move Set (Wii Shop, 3/4) failed with "Failed to upload invalid Set". Sets now say schema 1.8.3 (was 1.8.2) and write `timeSignature` (after `globalGrooveAmount`) only when it isn't 4/4; core option `timeSignature: false` drops it. Confirmed on the Move: 1.8.3 uploads (3/4 included); 1.8.2 is rejected even without a time signature (`docs/midi2move-hw-test.md`).
- **alpha 0.9** (6 Dec 2026): pack label reads MoveGM v0.4 (repackaged zip; presets unchanged). Conversion unchanged.
- **alpha 0.8** (4 Dec 2026): uses MoveGM v0.3 (drum samples renamed to 1-based kit numbers, `MGM_K001_…`); manifest regenerated. Conversion unchanged.
- **alpha 0.7** (27 Nov 2026): menu's Patch Editors group renamed Decks & Makers (TracksDECK, was PatchWorker; TracksMAKER, RhythmDECK, RhythmMAKER coming soon). Tool unchanged.
- **alpha 0.6** (21 Nov 2026): uses MoveGM from the site by default (`pack/MoveGM/`, each preset fetched when first needed); "Use another pack folder…" picks a folder with MoveGM's layout instead, and "Use MoveGM from this site" switches back. Opened from disk, it asks for a folder as before. Help: new "Using another sound pack" section. Conversion unchanged.
- **alpha 0.5** (21 Nov 2026): first version on the RosettaGM site. The single local page is split into `midi2move/index.html`, `css/m2m.css`, `js/m2m-core.js` (unchanged from alpha 0.4), `js/m2m-app.js` and `js/m2m-manifest.js`; RosettaGM menu; new help page (Quickstart and User guide); the sound-pack box links to the MoveGM download. Conversion unchanged.
- **alpha 0.4** (21 Nov 2026): page rebuilt on the MIDI2Circuit layout (Simple/Advanced, numbered steps, grid with mutes).
- Earlier, as a local page in the Ableton Move Lab: v0.1 MIDI importer and core · v0.1.1 note-overlap fix · v0.2 polyphonic pads and pad tracks · v0.3 "Play it as a song in Live" · v0.3.1 pitch bends, Mute, click-to-play · v0.3.2 version label. Details in `docs/MIDI2Move-design.md`.

## EP2Move
- **alpha 0.8** (6 Dec 2026): less dense versions under Advanced options (Ian asked): Tempo (fit in one Set with half or quarter tempo, the default; half at most; real tempo) and Longest clip (16, 8 or 4 bars). If the song then needs more than 8 scenes it comes as several Sets.
- **alpha 0.7** (6 Dec 2026): Default Reverb (Move's factory default, 1.2 s) is the new default (Ian: "an even better choice"); values from Le Freak, a Set Ian re-saved with every reverb set to Default Reverb. Hall Shine stays as an Advanced choice.
- **alpha 0.6** (6 Dec 2026): choice of reverb type under Advanced options (Ian: the type makes a large difference but is a matter of taste; Hall Shine is a good Simple default): Hall Shine (default), Hall Bright, Parking Garage, or none. Factory preset values with their `presetUri` (`reverbPresets` in `data/move-fx-templates.json`); Hall Shine is now the factory 2.1 s rather than the 1.8 s edit in Ian's Set.
- **alpha 0.5** (6 Dec 2026): reverb levels back to 0.3's (sends 40 log10(amount) dB, insert mix amount²), keeping 0.4's 1.8 s Hall Shine. Ian: the problem was the reverb type, not the amount.
- **alpha 0.4** (6 Dec 2026): less reverb. Ian on Genius of Love (0.3): "too much reverb". 0.3's reverb template was a 12.5 s reverb from an unused slot in 303 TEMPTATION, at full level. Now the 1.8 s Hall Shine reverb from Ian's Set "Can You Feel It", kit sends 6 dB lower (40 log10(amount) - 6 dB) and insert mixes halved (amount² × 0.5).
- **alpha 0.3** (6 Dec 2026), from Ian's Move tests ("everything plays in tune and sounds ok"): the whole song goes in one Set (`fitScenes`: one Move scene per EP scene if 8 or fewer, else song order cut into scenes of up to 16 bars with repeats reused, else half or quarter tempo with the notes closer together and a 1/32 or 1/64 step editor; several Sets only if even that fails). Polyphonic pitched pads get whole Move tracks first, then the busiest single-note lines; the rest play from one drum pad each. Hit pads of several groups share one kit when they fit. Chords spread over several pads only as an Advanced option (Ian: "clever", not the default). The EP's master effect comes across (Ian's notes on Move FX): on each kit as the return effect with per-pad sends (40 log10(amount) dB), on each instrument track as an insert with mix amount² (`data/move-fx-templates.json`, from Ian's own Set 303 TEMPTATION).
- **alpha 0.2** (6 Dec 2026): one-shot pads now play their whole sample. First Move result (Ian, VOODOO PEOPLE): the guitar loop in the first clip faded away, because 0.1 kept the Standard kit's A-H-D envelope (1 ms hold, 10 s decay). One-shot pads now use A-H-D with a 60 s hold and 1 s decay.
- **alpha 0.1** (6 Dec 2026): first version. EP project (.ppak) -> Move Sets: groups -> tracks, scenes -> scenes (8 per Set, long scenes split at 16 bars), each pad's own sample on a Move pad, EP_GM instruments -> MoveGM presets. Handoff: `docs/ep2move-status.md`. Not yet tried on Move hardware.

## Circuit2Move
- **alpha 0.1** (6 Dec 2026): first version. Circuit Tracks and Circuit Rhythm projects to Move Sets: used scenes → Move scenes (8 per Set; Advanced: all in one Set, experimental), pattern chains → clips, drums and Rhythm samples on Drum Rack pads with the pack's samples, Rhythm pitched tracks as Own sample Samplers or pitched pads, synths on MoveGM Sampler/Drift. Design: `docs/Circuit2Move-design.md`. MIDI2Move's core gains one export (`M2M.trackDevice`); MIDI2Move itself is unchanged.

## MoveGM pack
- **v0.4** (6 Dec 2026): zip repackaged so the `MoveGM` folder holds only `.ablpresetbundle` files. Ian's first hardware upload via move.local warned "Some of the files (2) could not be uploaded … Supported file types are ablpresetbundle": the README and licence were inside `MoveGM/`. They now sit beside it in a `MoveGM-v0.4/` folder. Pack page and README explain what to drag. Presets and samples unchanged from v0.3. Ian confirmed the presets play on Move hardware (6 Dec 2026); the pack page and README say so.
- **v0.3** (4 Dec 2026): drum sample files use 1-based GS kit numbers like the preset and program names (`MGM_K000_…` became `MGM_K001_…`, 808 kit `MGM_K026_…`). Audio and presets otherwise unchanged; demo Sets updated too.
- **v0.2** (21 Nov 2026): 128 GM programs (Melodic Sampler), 12 drum kits, 23 Drift synths. Confirmed in Live 12 Lite; not yet on Move hardware.
- **v0.1**: first build (superseded).
