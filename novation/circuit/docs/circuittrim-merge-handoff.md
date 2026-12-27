# CircuitTrim: choosing projects and merging packs (handoff, 27 Dec 2026)

CircuitTrim 0.8. Ian's idea, by way of the MiniTraxFM project: put projects from several packs, with their samples, in one pack. The picker follows Circuit2FM1's.

## Decided
- Both packs must be for the same Circuit, and the new pack has to fit that Circuit. No MiniTrax limit (Ian, 27 Dec): Circuit2FM1 does all the sums for the FM-1.
- Advanced only. "Every project" and "Only project N" work as before (slots kept, projects byte for byte).

## How it works
| File | What |
|---|---|
| `js/packmerge.js` | no page code: `readSounds(pack)`, `planMerge(packs, chosen)`, `addsTo(plan, pack, slot)`, `writeMerged(plan, { name })`; the limits are `LIMITS` |
| `js/pack.js` `tracksMapBytes`, `js/rhythm.js` `rhythmMapBytes` | point a project file at other slots |
| `js/circuittrim-pick.js` | the picker; `js/circuittrim.js` shows its result in steps 3 and 4 |

- Limits: Tracks 64 sample slots and 196.6 s, Rhythm 128 and 228.1 s (`SAMPLE_CAP_S`, `SAMPLE_LIMIT`). 64 projects. A project names two patches at most, so the 128 patch slots can't run out.
- Projects go in slots 1, 2, 3... in the chosen order. A sound keeps its slot if it is free, the first pack's first; others take the first free one.
- The same sample (same format and audio; names and other WAV chunks ignored) is stored once, also when one pack holds it twice.
- **A Tracks project carries its own copy of both synth patches and plays that** (`circuit-tracks-file-formats.md`), so its sound doesn't depend on the pack. The pack patches it names are carried over too, and its patch slot numbers changed to match.
- "Uses" means what CircuitTrim always counted: every step's sample and each track's own sample, played or not.
- A project can name an empty slot. It is pointed at a slot that is empty in the new pack; when a step plays it, one slot is kept free for it, so the step stays silent.
- Rhythm packs get Components' blank project in every unused project slot, as Components writes them, and the first pack's grid effects.
- Renaming (0.7.1): `chosen` entries take a `name`, written to `index.json` and to the project file (32 bytes at 0x10). Without one the project file's name isn't touched.
- ▶ (0.8, `js/circuittrim-play.js`): TracksDECK's `ProjectPlayer` or RhythmDECK's `RhythmProject`, imported at the first ▶, one project at a time. Both synths play the project's own patch copy. Its two `import()` lines carry the DECKs' `?v=` tags: change them when `js/tracksdeck.js` or `js/rhythmdeck.js` changes theirs.
- Too big: nothing is cut or left out. Download is off until a project is taken out.

## Tests
`node tests/packmerge.mjs` (makes its own packs), or with two or more packs of one kind: every step, track and synth slot must name the same audio as before, and no byte but the slot numbers may change. `tests/ui_circuittrim_merge.cjs` for the page. Run on 27 Dec with RAWM 3 + a second Tracks pack, and Voodoo People + Red Hot Car + Wii Shop (Rhythm).

## Open
- Merged Tracks packs load and play correctly on the Circuit Tracks (Ian, 27 Dec: "Everything in the right place"). Rhythm: Ian is testing.
- The preview hasn't been tried in Safari.
- Ideas not built: leaving out single samples; counting only samples that a step plays.
