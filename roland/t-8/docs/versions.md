# T8GM versions

| Tool | Version | Date | Notes |
|---|---|---|---|
| t8DECK | 0.1.1 | 24 Dec 2026 | Load step and help, see `docs/load-step-handoff.md`: a file dropped anywhere on the page loads, a wrong kind of file gets a message with links, the load box shrinks to one line after a load, long help is behind i buttons. The conversion is unchanged. |
| t82MIDI | 0.1.1 | 24 Dec 2026 | Load step and help, see `docs/load-step-handoff.md`: a file dropped anywhere on the page loads, a wrong kind of file gets a message with links, the load box shrinks to one line after a load, long help is behind i buttons. The conversion is unchanged. |
| t8DECK | 0.1 | 12 Dec 2026 | First version: 64 blank patterns or a T-8 BACKUP folder; bank + number pickers (• marks patterns with notes); drum step grid; bass piano roll (drag to hold, accent and slide lanes); separate drum and bass lengths; shuffle; copy, paste, clear, undo; looped Play, Play on, tempo; download all 64 (untouched backup patterns byte for byte). |
| t82MIDI | 0.1 | 12 Dec 2026 | First version, for testing: T-8 BACKUP folder → MIDI file (one pattern, or a run as one song, each pattern 1-16 times); drums ch 10 with a GM note per T-8 sound (changeable), bass ch 2; ties, slides, accents, per-pattern lengths, 16th or 8th steps; preview. |
| MIDI2t8 | 0.6 | 13 Dec 2026 | Pattern editor gets t8DECK's controls: ▶▶ Play on (this pattern and the ones after) with Follow, and Copy / Paste / Clear / Undo (multi-step, across patterns); Reset to converted kept. Preview now uses t8DECK's shared player (t8-play.js). |
| MIDI2t8 | 0.5 | 12 Dec 2026 | Patterns follow the song's meter: Pattern length is 1 or 2 bars (steps shown per song), and 6/8, 9/8 and 12/8 songs use 8th-note steps (Each step is: 16th / 8th) with the T-8 tempo halved. Fixes Ian's 12/8 RAWM SMF, which came out with every other step empty. |
| MIDI2t8 | 0.4 | 12 Dec 2026 | Step 1: Start from my T-8 backup (ticked; folder picker moved up from step 5, slots with notes marked • and warned) or untick for 64 blank patterns (download is a full set). First pattern is two pickers: bank, then number. |
| MIDI2t8 | 0.3.1 | 12 Dec 2026 | Play preview follows the pattern playing: View all patterns scrolls to it, Edit single pattern switches to it. |
| MIDI2t8 | 0.3 | 12 Dec 2026 | Simple/Advanced switch; step 4 has two views: Edit single pattern (bank + number pickers, grid, looped Play/Stop; shown in Simple too) and View all patterns (Advanced only). No name box: T-8 pattern files hold no name. |
| MIDI2t8 | 0.2 | 12 Dec 2026 | Renamed MIDI2t8; preview stops held bass notes (no more endless drone), starts tied notes mid-pattern; ▶ per pattern loops it; backup reminder; Advanced pattern editor with looped Play/Stop. |
| MIDI2t8 | 0.1 | 11 Dec 2026 | First version, for testing (not yet restored on a T-8). |
