# SH4dGM handoff (12 Dec 2026)

## State (PR 79)

- **MIDI2SH4d 0.5** (`roland/sh-4d/midi2sh4d/`): your SH4d.svd + a MIDI file -> patterns. Parts 1-4 + R
  (rhythm), tone picker (group = OSC model, then name; user tones from the backup), 49-kit picker,
  GM ▶ previews (EP_GM samples), Simple/Advanced, chained patterns ending on a blank 2-bar pattern
  (Chain Length OFF), saves `SH4d.svd`.
- **SH4d2MIDI 0.4** (`roland/sh-4d/sh4d2midi/`): ticked patterns or a whole chain -> MIDI; track per
  part and tone with a GM instrument picker and ▶; rhythm part on channel 10.
- Core `roland/sh-4d/js/sh4d-core.js`, UI bits `sh4d-ui.js`, tone + kit list `data/sh4d-tones.json`,
  format `docs/sh4d-file-format.md`, test `node roland/sh-4d/tests/sh4d_check.mjs <SH4d.svd>`.

## MIDI2SH4d 0.6 (pattern views, 12 Dec)

Step 5 has two views (`js/patview.js` at the repo root, shared with MIDI2t8; styles `.viewtabs`,
`.patpick`, `.pgrid` in `css/app.css`): **Edit single pattern** (group + number pickers, Pattern name
box written to the 16 name bytes, part buttons 1-4/R, piano-roll grid: click adds a one-step note at
gate 80, click on a note removes it with its ties; looped Play/Stop, Clear part, Undo) in Simple and
Advanced, and **View all patterns** in Advanced only. Edits change the arranged pattern objects, so
the preview and the saved file pick them up; any rebuild drops them. Untested on hardware.

## SH4dGM map 0.1 (12 Dec, phase 1)

- `roland/sh-4d/data/sh4d-gm.json`: `tones[p]` = [GM name, OSC model group, tone name] for GM program p
  (0-based; group + name because a few names, e.g. Dist Lead 1, appear in two groups); `kits` = [GS kit
  program, GS name, SH-4d kit]: Standard 1 Big Breaks, Room 9 Ambi, Power 17 Hard, Electronic 25
  Synthesized, TR-808 26 Trap, Jazz 33 Chill-Hop, Brush 41 Bedroom Lofi, Orchestra 49 Ambient, SFX 57
  Experimental. Programs between kits use the kit below.
- `loadTones` (sh4d-ui.js) loads it beside the tone list as `tones.gm`; `toneIndex` resolves it to
  `idx.gm` / `idx.gmKits`; `gmTone`, `gmKit`, `kitProgram`, `gmProgram(t, idx)` (reverse: first GM
  program mapped to the tone, else the old category guess) in sh4d-core.js. The old hard-coded GM_TONES
  list is gone.
- MIDI2SH4d 0.9 defaults to it (kit too; "Keep the pattern's kit" stays in the menu); SH4d2MIDI 0.6
  uses it backwards, and writes the GS kit program on channel 10 for mapped kits.
- Page `roland/sh-4d/pack/` (menu: General MIDI Packs > SH4dGM) lists both tables with MSB/LSB/PC.
- Picked from names and categories only: nothing auditioned. Avoided NothinButTheRain, Chord-model tones
  (they play chords from one note) and wind/noise names. Least sure: the FX/SFX range (97-104, 121-128),
  saxes and reeds (65-72), and the kits (which preset kit is closest to an acoustic GM kit). Ian:
  audition and send swaps; edit the JSON only (test checks every entry exists).
- Phase 2 (128 GM user tones) needs the user tone format (PATc, 0x800 bytes per tone). Backups wanted
  from Ian, each after ONE change saved to a user tone, starting from the same backup: (a) save preset
  JD Piano unchanged to user tone 001 and name it "AAAA"; (b) same but Cutoff turned to 0; (c) same but
  a different OSC model preset (e.g. JUNO Bass 1) in 001; (d) Level changed; (e) a user kit saved, if
  user kits are wanted. Note the exact knob values. With those, a writer can copy preset parameters into
  user slots (preset parameters themselves are not in the backup, so each GM tone would start from a
  hand-saved user tone or decoded parameters).

## Confirmed on Ian's SH-4d (fw 2.00, 12 Dec)

Restore under the name SH4d.svd; 64-step patterns, tempo, tones, ties; a 4-pattern chain + silent
end pattern; drums on the rhythm part with TR-707 Kit.

## Test files

Ian's Mac `~/Documents/Claude/Roland/SH-4D/`: backup-1..4.SVD (backup-4 = chain test), patched test
`patched/midi2sh4d-3-04/SH4d.svd` (Assault on Precinct 13 bars 23-38, 3-04..3-08); project files
`sh4d/`.

## Recorded tone previews in the converters (13 Dec, PR 98)

MIDI2SH4d 0.10, Circuit2SH4d 0.3 and Move2SH4d 0.3: the tone picker reads **Model** (OSC model group)
then **Sound**, with a ▶ per part that plays the SH-4d recording of the picked tone (rhythm part: the
kit's groove), from `audio/tones/index.json` via `loadToneAudio` / `toneAudioBtn` in `sh4d-ui.js` (as in
SH4dDECK). Hidden for user tones and "Keep the pattern's kit" (no recording). SH4d2MIDI 0.7: ▶ before
each track name plays the SH-4d tone or kit; the GM ▶ stays by the instrument picker.

## SH4dGM page 0.2 (13 Dec, audition)

`roland/sh-4d/pack/` (script `js/sh4dgm-pack.js`): ▶ SH-4d (recording) and ▶ GM (EP_GM phrase or beat) per row;
Try… opens a Model/Sound or kit picker; picks that differ from the map are kept in localStorage
(`rosettagm-sh4dgm-swaps`) and listed as "map pick -> your pick" with Copy list. Ian audits the set there and
sends the list; apply it to `data/sh4d-gm.json` only.

## Open / next

- Tone previews: done (PR 96 recordings; ▶ in SH4dDECK and all converters). Script in `docs/sh4d-tone-recording.md`.

- Hiss heard after the test: the test file used NothinButTheRain (picked by hand in the test, not a
  default; a rain/noise pad). Check whether a default tone is noisy if it happens again.
- Per-part Scale (1/8, 1/32, triplets) not read; tools assume 1/16.
- User kits (MSB?) and kit instrument names; motion/CC data; step bytes 24-51.
- SH4dGM phase 2: 128 GM user tones need the tone format. Plan, first findings and Ian's one-session
  backup list (slots 201-225): `docs/sh4d-tone-decode-plan.md` (13 Dec; replaces the (a)-(e) list above).
- Circuit2SH4d / Move2SH4d could reuse `arrange`/`writePatterns`.

## Circuit2SH4d 0.1 (12 Dec)

`roland/sh-4d/circuit2sh4d/`, core `js/c2sh-core.js`, page `js/c2sh-app.js` (a copy of MIDI2SH4d's page
with step 2 swapped for pack + project + scene order). The project's scene order (chain by default;
Advanced: every used scene or "1-4, 2x2") is rendered with CircuitGM's `songOf`/`renderSong` (scene
mutes on, swing off) into a parseMidi-shaped song, so `arrange` and `writePatterns` are MIDI2SH4d's.

- Parts: Synth 1, Synth 2, MIDI 1, MIDI 2 -> 1-4; Drum 1-4 -> R. Circuit Rhythm: unpitched tracks -> R,
  pitched -> 1-4, per-octave renders of one sound ("juno strings 2 F6", C4 = 60) share a part and
  are shifted to real pitch.
- Drums: GM note per sample from Circuit2MIDI's name guess; notes outside 36-62 go to the drum
  track's usual instrument (D1 kick, D2 snare, D3 closed hat, D4 clap) or a free kit note (warned).
- Tones (0.1.1, SH4dGM map from PR 91): `gmTone` of the TracksGM patch number / `guessProgram(name)`; MIDI 1/2 bass if the line is
  below C4, else lead; rhythm kit `gmKit(idx, 0)` (Standard). Big Breaks Kit in the test file.
- Test: `node roland/sh-4d/tests/c2sh_build.mjs <SH4d.svd> <pack[@n]> [out.svd] [4-01] [64]`.
- Hardware test file: project files `sh4d/circuit2sh4d-test-4-01/SH4d.svd` = the confirmed
  MIDI2SH4d test backup + I Feel Love (I Feel Love DL pack, project 1) at 4-01..4-10 (4-10 blank).
  Untested on hardware.
- Open: pattern per scene (one scene never shares a pattern with the next; repeated scenes via
  Chain Length), swing, 1/8 or triplet patterns, drum note editing on the page.

## Move2SH4d 0.1 (12 Dec)

`roland/sh-4d/move2sh4d/`, core `js/mv2sh-core.js`, page `js/mv2sh-app.js` (a copy of Circuit2SH4d's page with
step 2 swapped for a Move Set + scene order). The Set is read with Move2Maschine's `readSet`/`analyse`
(`native-instruments/maschine/js/mv2ms-core.js`); `moveSong` plays the scenes into a parseMidi-shaped song
for `arrange`/`writePatterns`.

- Scenes: every scene with notes on tracks 1-4, in order (Advanced: all scenes, or "1-4, 2x2"). A scene lasts
  its longest clip (loop region) rounded up to whole bars; shorter clips loop; empty slots are silence.
  Time signature from Song.abl `timeSignature`.
- Parts: melodic track n -> part n; drum kit tracks -> R; muted tracks start left out; audio tracks and
  tracks 5+ are left out (warned).
- Drums: pad receiving note -> GM note: MoveGM kit samples by name (`MGM_K001_<gm>_`), others by
  `guessDrumNotes` on the sample name (with "HH Op" / "hh1" spellings fixed up); notes outside 36-62 get a
  free kit note (warned).
- Tones: SH4dGM `gmTone` of Move2Maschine's `gmGuess` (MoveGM number, else preset name/folder); kit
  `gmKit` of the MoveGM kit (Standard otherwise).
- Test: `node roland/sh-4d/tests/mv2sh_build.mjs <SH4d.svd> <set.ablbundle> [out.svd] [5-01] [64] [name]`.
  Passes on the Circuit2Move 0.3 and Big Fun EP2Move test Sets (project files `movegm/`).
- Hardware test file: project files `sh4d/move2sh4d-test-5-01/SH4d.svd` (+ README with restore steps) =
  Circuit2SH4d's test file + Blue Monday (C2Move test 4 Set) at 5-01..5-15 and Big Fun (EP2Move 0.7) at
  6-01..7-01, blanks last. Untested on hardware. Move Sets are Ian's: never commit them.
- Open: a Set made on the Move itself (Drift/Wavetable tracks, real drum kits) not tried yet; pattern per
  scene (a scene can start mid-pattern when it isn't a multiple of the pattern length); the default first
  slot is the first empty one from 3-01, which may run into used slots (warned).

## Hardware results and fixes (13 Dec, Circuit2SH4d 0.2, Move2SH4d 0.2, SH4dGM 0.2)

Ian played the 0.1 test file: all three songs chain and stop correctly. Fixed in this round:
- **Tuned drum samples** (I Feel Love's Clav1-4 on Circuit Drum 2): `js/drum-pitch.js` decodes each sample
  (WAV only), finds a steady pitch (YIN at 20 ms and 90 ms after the peak, must agree) and `melodicSamples`
  calls a kit melodic when two or more samples that aren't named like drums (`DRUMISH`), at most 2 s long,
  have different pitches. Those hits become their own source (`drumLine`, id `c<n>m` / `m<n>m`) at the
  detected pitch (+ Move pad transpose), tone from `guessProgram(name)`; `freePart` puts it on a free part,
  else on the part with the fewest notes if that has fewer than the tune (warned). Circuit needs
  `await circuitSamples(pack)` passed as `sampleInfo`. I Feel Love's clav detects as C2-G2: could be an
  octave off (ask Ian).
- **Unnamed drum samples** (Blue Monday's "PCM" hats landed on a tom): `brightNote` picks by zero crossings
  per second (>= 8000 hats/cymbals, >= 1500 snare/clap/rim, else kick/toms), before the old pools.
- **Chords on a mono tone** (Blue Monday's Square Lead): `isChordal(notes)` (sh4d-core; >10% of notes start
  over another) and `sourceTone(idx, s)`: a Synth Lead/Synth Bass pick gives way to the `poly` table in
  `sh4d-gm.json`. Assumes those categories are mono-ish; unverified per tone.
- **Bass**: GM 39 Synth Bass 1 -> JUNO Bass 2; Pizzicato -> Pluck 2 (unauditioned).
- **Blue Monday short**: nothing lost. The Move Set has 8 scenes played once; the same notes (1202) as the
  Circuit project's chain. Repeats are the player's: Advanced scene order ("1-4, 2x2") already does them.
- Test file: project files `sh4d/convert-test-0.2/SH4d.svd` (+ README): 4-01 I Feel Love, 5-01 Blue Monday,
  6-01 Big Fun. Ian confirmed on hardware 13 Dec: all three play well (PR 94 merged).

## Later (Ian's asks, not built)

- Pattern preview that shows repeated sections and lets Ian copy, paste, cut and repeat patterns (scenes) to
  rebuild a song's repeats, for Circuit2SH4d and Move2SH4d.
- Sound previews of SH-4d tones: the unit can't export audio, so this needs a short recording of each preset
  (or at least the SH4dGM picks) made on Ian's SH-4d.
- SH4dDECK (Ian, 13 Dec, next): load an SH4d.svd, find its chained pattern groups, edit tone, mute, level
  and FX per chain or per pattern (today each pattern holds its own part tones, so changing a tone by hand
  means every pattern). Needs sound previews of every SH-4d preset and SH4dGM pick: a recording setup on
  Ian's SH-4d. Octaves are hard to judge because each tone has its own octave.
- Long phrase samples on drum tracks (Blue Monday's KraftChoirLong, BM Arp, BMHooky) still play a kit sound.
## SH4dDECK 0.1 (13 Dec)

`roland/sh-4d/sh4ddeck/`, page `js/sh4ddeck-app.js`, core additions in `sh4d-core.js` (`patternGroups`,
`readMix`, `setMix`, `transposePart`). Loads SH4d.svd, lists chains first, then single patterns; per
part tone (kit for R), octave -/+, Level, Pan, Mute, Reverb/Chorus/Delay sends, Pattern Level, for
the whole chain or one pattern (pick a roll); Undo; rough Play sketch skipping muted parts; saves
SH4d.svd. 0.2: mixer offsets confirmed with Ian's backup-5 (format doc, "Mixer settings"); Pattern Level still a guess. Tone audio: `loadToneAudio`/`toneAudioBtn` in sh4d-ui.js read
`roland/sh-4d/audio/tones/index.json` ({ base, tones: {"MSB.LSB.PC": path}, hits }) from the
recording thread (script `roland/sh-4d/tools/record_sh4d_tones.py`, PR 96, merged 13 Dec: 920 tones + 49 kit grooves +
1,285 kit hits, .m4a); ▶ appears only for listed tones. Merged as PR 97 (13 Dec) with Ian's OK; a file edited in
SH4dDECK restore confirmed 13 Dec (Apricots via Circuit2SH4d, drums + pads edited). 0.3: mixer columns and faders like the unit. The `hits` map (86.64.PC.NOTE) is unused so far: for a drum grid.
Next: confirm mixer bytes, decode pattern FX types (record 0x22C-0x4FF), Mix Level, copy/paste
patterns to repeat sections (Ian's ask), drum hit previews.

## Tone octaves (20 Dec 2026, MIDI2SH4d 0.12)
SH-4d tones sound in different octaves for the same note (most basses and many presets an octave down).
`tools/measure_tone_octaves.py` finds the lowest strong partial of each ▶ recording and writes
`data/sh4d-tone-octaves.json` (831 of 1048 tones; noisy, FX and coarse-tuned ones are left out). MIDI2SH4d writes
each part moved by (Octave box − tone octave) and the Play preview plays written notes + tone octave, so the preview
matches the SH-4d. Re-run the script after new recordings. Not yet in Circuit2SH4d / Move2SH4d; untested on hardware.

## Drum map and main meter (20 Dec 2026, MIDI2SH4d 0.13)
`drumPad(note, map)` / `DRUM_DEFAULT` in sh4d-core.js: GM drum notes outside the kit's pads (36-62) go to a similar pad
(maracas/cabasa/shaker -> 42, claves/woodblocks -> 37, congas -> 60/61, timbales/surdos -> toms, agogo -> 56 cowbell,
triangles -> 53, whistles/jingle bells -> 54) instead of being dropped. MIDI2SH4d step 4 shows a Drum sounds table with
a pad picker per GM note, ▶ GM and ▶ recorded hit (audio/tones/index.json "hits"). Pads are labelled by GM slot: kit
instrument names aren't decoded. MIDI2SH4d also uses `alignToMeter` (docs/meter-handoff.md). Untested on hardware.

## Hardware test, 20 Dec 2026 evening (MIDI2SH4d 0.13, Ian's Wii Shop)
Passed: the saved SH4d.svd restores and plays through; drum picking works (maracas/claves now heard); the main-meter
fix puts Wii Shop in 4/4 bars. Octave box: no complaint reported. Next: Ian tries other MIDI files; then, if wanted,
the Octave box and Drum sounds table in Circuit2SH4d / Move2SH4d (they already get `DRUM_DEFAULT` through `arrange`),
and kit pad names (not in backups: would need the manual's Rhythm Set List per kit or by-ear labels).

## Song chain in SH4dDECK (24 Dec 2026, 0.4)
Step 4 builds a song: a list of patterns with repeats. **Write as a chain** (`planSongChain` / `writeSongChain` / `freeRun`
in the core) copies each entry to a run of patterns (default: the first free run), repeats as Chain Length, last one back
to the first or on to an empty SONG END pattern (Chain Length OFF), Pattern Chain on; Undo restores all of it. This is
Ian's "repeat sections" ask (13 Dec). **Play it live** plays the list on a connected SH-4d, like github.com/h1romas4/sh4d-chain (MIT; idea and
message format only, no code copied). Core `js/song-chain.js` (no DOM), page `js/song-chain-ui.js`.
- The SH-4d is the clock (Sync Out = USB) and is started with its own START button. The page counts clocks of the
  **rhythm part's** length (manual p.52: the pattern changes "at end of the drum part") and sends CC0 85, CC32 0,
  PC = slot on Ctrl Ch (default 16) a beat before the end, or 2 clocks in with "as soon as possible".
- PC = (bank - 1) x 16 + number - 1, as in sh4d-chain. The manual's MIDI chart says "x 8" (p.209), taken as a misprint
  because it also gives 0-127 for 8 banks of 16.
- Rhythm Scale is read from the part block's +7 with the manual's order (0 = 1/8, 1 = 1/16, 2 = 1/32, 3 = 1/4T, 4 = 1/8T,
  5 = 1/16T): a guess except 1/16. Play Mode is ignored (FWD+REV might double a cycle).
- "At the end: stop" sends MIDI Stop one clock before the end; whether the SH-4d obeys it with Sync Mode INT is unknown.
- Songs are in localStorage (`rosettagm-sh4ddeck-songs`), MIDI settings in `rosettagm-sh4ddeck-midi`. Entries are slots,
  so a song reads whichever backup is loaded.
- Tests: `node roland/sh-4d/tests/song_chain_check.mjs [SH4d.svd]`; `node roland/sh-4d/tests/song_page_check.mjs
  <convert-test-0.2/SH4d.svd> [--shots DIR]` (port 8765, pretend SH-4d).
- **Untested on hardware.** To check: patterns change on time, repeats, a pattern whose drum part is shorter than its synth
  parts, click a pattern while playing, "stop" at the end, Pattern Chain ON at the same time; and a written chain after a restore.

## Drum grid in SH4dDECK (24 Dec 2026, 0.5)
Step 3, under the pattern rolls: `js/drum-grid.js`, core `setHit` (add / velocity / remove one rhythm hit). Ian's click rule,
without Shift-click: sub steps aren't decoded. Loop drums and clicks play `audio/tones/index.json` "hits" (preset kits only).
- `setHit` keeps the step's other slots in place (factory patterns have gaps) and sets step byte 32 + slot to 100: those 8
  bytes look like probability per note (default 100; 50 and 60 seen in factory patterns). Unconfirmed: a backup with one
  hit set to 50% and one with a sub step would decode both, and the grid could then show and edit them.
- Pads carry General MIDI names (kit instrument names aren't decoded).
- Test: `node roland/sh-4d/tests/drum_grid_check.mjs <convert-test-0.2/SH4d.svd> [--shots DIR]` (port 8765).
- **Untested on hardware**: restore a file with added, removed and re-velocitied hits.
