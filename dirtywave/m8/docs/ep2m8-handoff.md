# EP2m8: handoff

28 Dec 2026, 0.1. Teenage Engineering EP project (`.ppak`: EP-40, EP-133, EP-1320) ⇄ Dirtywave M8 song, on one page (`dirtywave/m8/ep2m8/`), the second of Ian's two-way pages after Tracker2m8. The loaded file sets the direction.

**State:** checked by computer only. Both ways are ready for Ian, who has the M8 app and an EP-40: `EP2m8-test1.zip` in the project files, `dirtywave/tests/`.

## How it works

Both directions go through the arrangement (`arr`) that `m8-song.js` takes, so the preview, song map and M8 writer are shared with the other M8 pages.

| Way | Reads | Arranges | Writes |
|---|---|---|---|
| EP to M8 | `ep2midi.js` `readProject()`, `readEp()` | `e2m8-core.js`: `scenesOf()`, `planTracks()`, `convert()` | `m8-song.js` (`finish`, `bundleFiles`) |
| M8 to EP | `m82t-core.js` `readM8()`, `playM8()` | `m82e-core.js` `convert()` | `m82e-core.js` `writeEp()`, on `epwriter.js` |

- **To the M8.** An EP plays 48 pads at once, an M8 eight tracks of one note each. `planTracks()` merges the two groups of pads that lose least by sharing (sounds cut short, notes that start together), until eight are left. Pads in a mute group always share. Chords use free tracks, and what doesn't fit is recorded as one sample.
- **To the EP.** An M8 instrument is one pad that plays all its notes, chords too, whatever tracks they were on. Slices are pads of their own. A song row is a scene and identical rows are one scene. Tracks 1-2 go to group A, 3-4 to B and so on, or one group each when there are four tracks or fewer; the page lets you pick. More than 48 pads: the least used are left out, with a warning.
- The pad's sample carries its level (every pad is at volume 100), so the balance doesn't hang on the EP's volume law. Filters are recorded into the sample.
- M8 synths can't be read as sound. Each plays an EP_GM sound guessed from its name, which the page can change. EP factory sounds aren't in a backup, so those pads play General MIDI sounds too.

## Guesses, not measured

- EP pad release: byte 20 as 0.1 s to 5 s on a square law. `releaseSec()` and `releaseByte()`.
- EP group fader (`levels`) as a plain factor; never moved = full.
- EP time-stretch: pad byte 21 = 1 by tempo (from the float at 12), 2 by bars (byte 25). No file with one was at hand. The page says to check their speed.
- EP fine pitch, byte 26: cents.
- The M8's filter cutoff, as in Tracker2m8.

## Not carried

To the M8: master effects other than reverb and delay, recorded fader moves, a pad's attack. To the EP: tempo changes, tables, slides, LFOs, fine-tuning commands, mixer and effect commands, and one of reverb or delay when a song uses both. The page lists what a file loses.

## Tests

```
node dirtywave/m8/tests/e2m8_check.mjs [project.ppak | M8 bundle.zip | song.m8s ...] [--out FOLDER]
node dirtywave/m8/tests/e2m8_page_check.cjs <project.ppak> <M8 bundle.zip> [screenshot folder] [light | dark | phone]   # repo root on port 8765
```

The first makes an EP project with one of everything, checks pitches, times and levels against sums done by hand, sends it to the M8 and back, and compares the sound at each stage (0.03 and 0.01 dB apart). Real files: six M8 songs to the EP came out 0.1 to 0.3 dB apart, seven EP projects converted with every sample in place.

## Next

1. Ian's listen to `EP2m8-test1.zip` on both. Fix from it, then say so on the page.
2. An EP project with time-stretched pads (Ian's "HSI - Eye" may have them) to settle bytes 21 and 25.
3. A song whose chords become many recorded samples (DANCE V2) needs a pad for each on the EP. Fewer pads would need the chord's notes, which an M8 file from elsewhere doesn't have.
