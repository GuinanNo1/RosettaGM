# SH4dGM versions

| Tool | Version | Date | Notes |
|---|---|---|---|
| MIDI2SH4d | 0.1 | 12 Dec 2026 | First version, for testing: MIDI parts on synth parts 1-4, tone picker (group, then name), patterns patched into the user's SH4d.svd. |
| SH4d2MIDI | 0.1 | 12 Dec 2026 | First version, for testing: synth parts of chosen patterns to MIDI, track per part and tone. |
| MIDI2SH4d | 0.2 | 12 Dec 2026 | ▶ General MIDI preview per MIDI part (EP_GM samples); rhythm part length set to the pattern's (chains count rhythm cycles). |
| SH4d2MIDI | 0.2 | 12 Dec 2026 | Track table: General MIDI instrument per track, with ▶ preview. |
| MIDI2SH4d | 0.3 | 12 Dec 2026 | Chain the patterns (Chain Length 1, last goes back to the first, Pattern Chain on). |
| SH4d2MIDI | 0.3 | 12 Dec 2026 | Save a pattern chain in play order. |
| MIDI2SH4d | 0.4 | 12 Dec 2026 | Simple/Advanced; closing blank 2-bar pattern (Advanced, on by default) where the chain stops. |
| MIDI2SH4d | 0.5 | 12 Dec 2026 | Drums on the rhythm part (R), kit picker (49 preset kits). |
| SH4d2MIDI | 0.4 | 12 Dec 2026 | Rhythm part to channel 10. |
| MIDI2SH4d | 0.6 | 12 Dec 2026 | Pattern views: Edit single pattern (group + number pickers, Pattern name box written into the file, step grid per part with looped Play/Stop, Clear, Undo) and View all patterns (Advanced only). |
| MIDI2SH4d | 0.6.1 | 12 Dec 2026 | Play preview follows the pattern playing: View all patterns scrolls to it, Edit single pattern switches to it. |
| MIDI2SH4d | 0.7 | 12 Dec 2026 | First pattern is two pickers: group, then number (with the pattern's name, • if it holds notes). |
| MIDI2SH4d | 0.8 | 12 Dec 2026 | Patterns follow the song's time signature: Pattern length is 1, 2 or 4 bars of the song's meter (12/8: 24 or 48 steps; 4 bars don't fit 64 steps, so 2), First bar counts the song's bars, and every pattern starts on a bar line. Shared helpers in `novation/circuit/js/midifile.js`. |
| MIDI2SH4d | 0.9 | 12 Dec 2026 | SH4dGM defaults: each part starts on the SH4dGM preset for its General MIDI program; the rhythm part starts on the SH4dGM kit for the file's GS drum kit (Keep the pattern's kit is still an option). |
| SH4d2MIDI | 0.6 | 12 Dec 2026 | General MIDI instrument per track from the SH4dGM map backwards (category guess for tones not in the map); drum track gets the GS kit program for mapped kits. |
| SH4dGM map | 0.1 | 12 Dec 2026 | `data/sh4d-gm.json` and the tone map page `roland/sh-4d/pack/`: 128 GM programs and 9 GS drum kits to SH-4d presets, picked by name and category (not yet auditioned). |
| Circuit2SH4d | 0.1 | 12 Dec 2026 | First version, for testing: a Circuit Tracks or Rhythm project's scene order rendered and cut into chained patterns (MIDI2SH4d's arranger and writer); Synth 1, Synth 2, MIDI 1, MIDI 2 on parts 1-4, drums on R with each sample on a kit instrument (GM 36-62); tone per part from the Circuit sound; scene order in Advanced. |
| Circuit2SH4d | 0.1.1 | 12 Dec 2026 | SH4dGM defaults: tones from the SH4dGM map, rhythm part on its Standard kit (Keep the pattern's kit still an option). |
| Move2SH4d | 0.1 | 12 Dec 2026 | First version, for testing: a Move Set's scenes in order (longest clip per scene, shorter clips loop) cut into chained patterns (MIDI2SH4d's arranger and writer); melodic track n on part n, drum kits on R with each pad on a kit instrument (GM 36-62); SH4dGM tones; scene order in Advanced. |
| Circuit2SH4d | 0.2 | 13 Dec 2026 | Drum tracks whose samples play a tune (two or more pitched, non-drum samples, pitch detected from the audio) go to a free synth part (or the part with fewest notes, warned) with a GM tone from the sample name; unnamed drum samples get a kit instrument by brightness; chordal parts get poly tones. |
| Move2SH4d | 0.2 | 13 Dec 2026 | Same for kit pads (tuned pads to a synth part; unnamed pads by brightness, Blue Monday's hats were on a tom); chordal parts get poly tones. |
| MIDI2SH4d | 0.9.1 | 13 Dec 2026 | Parts that play chords swap a Synth Lead/Synth Bass default for the SH4dGM poly tone. |
| SH4d2MIDI | 0.6.1 | 13 Dec 2026 | SH4dGM map 0.2. |
| SH4dGM map | 0.2 | 13 Dec 2026 | Synth Bass 1 -> JUNO Bass 2 (Ian: the old pick sounded like a fifth), Pizzicato Strings -> Pluck 2; `poly` table (shown on the page) for parts that play chords. |
| SH4dDECK | 0.1 | 13 Dec 2026 | First version, for testing: pattern chains (and single patterns) from a backup; per part tone/kit, octave, Level, Pan, Mute, Reverb/Chorus/Delay sends and Pattern Level, for the whole chain or one pattern; rough Play sketch; Undo; saves SH4d.svd. Mixer offsets from factory patterns, unconfirmed. Hook for recorded tone previews (`audio/tones/index.json`). |
| SH4dDECK | 0.2 | 13 Dec 2026 | Mixer bytes confirmed with a backup saved on the SH-4d: Chorus and Reverb sends were swapped (fixed); Mix level column added (MIXER volume). |
| SH4dDECK | 0.3 | 13 Dec 2026 | Mixer laid out like the SH-4d's MIXER screen: a column per part (1-4, R) plus Pattern, vertical Level faders, sliders for pan, sends and part level, Mute buttons; pattern picker split into bank + number. |
| MIDI2SH4d | 0.10 | 13 Dec 2026 | Tone picker reads Model, then Sound; ▶ beside each part's tone or kit plays the recording made on an SH-4d (`audio/tones/`). |
| Circuit2SH4d | 0.3 | 13 Dec 2026 | Same Model/Sound picker with the recorded SH-4d ▶ per part. |
| Move2SH4d | 0.3 | 13 Dec 2026 | Same Model/Sound picker with the recorded SH-4d ▶ per part. |
| SH4d2MIDI | 0.7 | 13 Dec 2026 | ▶ before each track's name plays the SH-4d tone or kit itself (recorded on an SH-4d); the GM ▶ stays beside the instrument picker. |
| SH4dGM page | 0.2 | 13 Dec 2026 | ▶ SH-4d (recorded preset) and ▶ GM (EP_GM reference) on every General MIDI instrument, chord tone and drum kit; Try… opens a Model/Sound (or kit) picker per row, and different picks collect in a swap list (this browser only) to copy out. The map itself is unchanged. |
| SH4dGM page | 0.3 | 14 Dec 2026 | Save session panel: lists each preset the map uses (swap list applied) with a user tone from 129 up; Send/Next put it on part 1 over Web MIDI (bank select + program change) so it can be saved to that user tone; Copy list. Base material for the 128 SH4dGM user tones (phase 2). Swap list fix: each pick re-reads the stored list, so a second tab no longer overwrites earlier picks; "Map pick" renamed "Undo swap" (it removes the pick; compare with ▶ SH-4d). Suggested by sound: top 3 presets per GM instrument from `data/sh4d-gm-suggest.json` (`tools/rank_sh4dgm.py` compares the tone recordings with EP_GM samples), each with ▶ and Use; "Use suggestion 1 on every row" fills the swap list. |
| SH4dGM page | 0.3.1 | 14 Dec 2026 | Suggested by sound column and "Use suggestion 1" button removed (Ian: worse than the name picks, often unrelated). Data and tool kept for a later hybrid. |
| SH4dGM page | 0.4 | 15 Dec 2026 | SH4dGM v0.1 user tones section: mixed-models caveat (Ian), ▶ one-note recording of each of the 128 tones (`audio/sh4dgm/`), OSC model and Poly/Mono per tone; "Add them to your SH-4d" tool copies the tones (`data/sh4dgm-v0.1.bin`) into user tones 001-128 of the visitor's own `SH4d.svd` (patterns, kits, settings and user tones 129-256 untouched; own tones there need a tick to replace). Save session panel removed (Ian dropped that approach 14 Dec). |
| MIDI2SH4d | 0.11 | 15 Dec 2026 | Tones: SH4dGM user tones 001-128 by default (GM program n = user tone n, MSB 87 LSB 0); the saved file gets SH4dGM v0.1 in user tones 001-128 when they're empty. Backups whose 001-128 hold the user's own sounds start on the presets (switch with Tones; picking SH4dGM then replaces them, with a warning). Chords on the mono leads 081-088 use the poly preset. ▶ plays the v0.1 recordings. |
| Circuit2SH4d | 0.4 | 15 Dec 2026 | Same SH4dGM user tone default and Tones switch as MIDI2SH4d 0.11. |
| Move2SH4d | 0.4 | 15 Dec 2026 | Same SH4dGM user tone default and Tones switch as MIDI2SH4d 0.11. |
| SH4dGM page, MIDI2SH4d, Circuit2SH4d, Move2SH4d, SH4dDECK | 0.4.1, 0.11.1, 0.4.1, 0.4.1, 0.3.1 | 15 Dec 2026 | Tone ▶ previews use a fresh audio element per press: pressing the next ▶ before the last preview ended gave a short burst of noise in Chrome (Ian). |
| SH4dGM page | 0.5 | 15 Dec 2026 | Download SH4dGM v0.1 button in the header jumps to the add-to-backup tool (Ian's wording). Simple/Advanced switch: Try… for everyone; Advanced shows the swap list and an SH4dGM-only backup (user tones 001-128 SH4dGM v0.1, 129-256 INIT TONE; patterns, kits, settings kept) behind a warning and an "I have a safe copy" tick. |
