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
| SH4dDECK | 0.1 | 13 Dec 2026 | First version, for testing: pattern chains (and single patterns) from a backup; per part tone/kit, octave, Level, Pan, Mute, Reverb/Chorus/Delay sends and Pattern Level, for the whole chain or one pattern; rough Play sketch; Undo; saves SH4d.svd. Mixer offsets from factory patterns, unconfirmed. Hook for recorded tone previews (`audio/tones/index.json`). |
