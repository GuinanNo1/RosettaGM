# TraxMOVE for Schwung: handoff

A module for [Schwung](https://github.com/charlesvestal/schwung) that plays Circuit Tracks and Circuit Rhythm packs on an
Ableton Move: both synths, samples, mixer, effects, projects and scene chains, in time with Move. Version 0.3.1, 29 Dec 2026;
called CircuitGM until 0.1.1 (module id `circuitgm`, now `traxmove`: Schwung sees a new module, so take the old one out).
**Nothing here has run on a real Move yet.** The study before it: `tracks-synth-schwung.md`.

## Where it is

- Code: `novation/circuit/vst/schwung/` (`module.cpp` is all of it), on TraxVST's engine in `../core/`. Sound changes made
  in `core/` reach both.
- Build: `schwung/build.sh`; `.github/workflows/traxmove.yml` builds it in Debian 11 (needs glibc 2.29) and checks it on
  an ARM server. `[traxmove draft]` in a commit message puts the file on the draft release `traxmove-v0.3`.
- Ian's file and steps: project files `ableton/traxmove-0.3/`.

## How it works

- Schwung calls everything but create and destroy on Move's audio thread, so a worker thread (normal priority, cores
  0-2) reads packs, lays out songs and makes wave tables, then hands over pointers. `core/synth.*` gained
  `wavesInBackground()` for this; without it the synth works as before.
- Packs come from the module's `packs/` folder and `/data/UserData/UserLibrary/Circuit Packs`, looked at every 3 seconds.
- Move's position arrives in whole clock ticks. `render()` runs its own position at Move's tempo and leans it towards Move's.
- Play: Off, Move, or Free (the project's tempo). Scene: Song (the chain, looped) or 1-16. Pads: Track, Channel (each track on its
  MIDI channel) or Drums (pads from C1). Track knobs show 0-127; choosing another project puts them back.
- The state Schwung saves with a Set: pack path, project and what was changed. A missing pack is named on the screen and
  its path kept.

## Bit Reducer (0.3.1, 29 Dec 2026)

The Tracks synths' Bit Reducer filter drive follows a recording of the hardware (`traxvst-handoff.md`).

## The Rhythm's effects (0.3, 27 Dec 2026)

RhythmDECK 0.13's reverb, delay, distortion and Grid FX, from TraxVST 0.4's core (`traxvst-handoff.md`, "The Rhythm's effects"). A Rhythm project
with Grid FX has a "Grid FX" page: one Off/On per filled pad, named by its effect. Turning one on turns the others of its type off; another
project turns all off; the Set keeps them. The clock is Move's position, so a Gater left on starts open when Move starts.

## Checked (24 Dec, not on a Move)

- `tests/module_check.cpp`: the module's interface with 2 Tracks and 2 Rhythm packs and a broken one; no allocation, lock or file use on the
  audio thread. `tests/sync_check.cpp`: against the engine with a perfect clock, scenes in the same order, at most 2.9 ms apart, for
  60 s. `tests/chain_check.cpp`: inside Schwung 1.12.0's own chain host, including saved state in a second slot. Schwung's page
  planner accepts the pages.
- ARM and PC builds give the same audio (at most 2 steps of 32,768 apart, 12 s). TraxVST's own renders are bit for bit unchanged.
- Thread sanitizer clean; about 780 randomly damaged projects under the address sanitizer without a fault.
- Install and pack upload tried in the real Schwung Manager, run on a PC.
- Slowest block on an ARM Neoverse N2: 59 us playing, 78 us with everything changing, of about 2,370 us Schwung leaves
  free. The Move's processor is slower, by how much is not measured.
- `engine_check`'s "a start just past the beat" fails with the repo's demo pack, before these changes too.

## Open

- Ian's test on a Move: does it load, does it click, CPU, is it in time, do the pads and screen pages feel right.
- Real Move clock behaviour: the half-tick correction in `render()` was set against a made-up clock.
- MIDI tracks of a Tracks project play nothing. Side chain: as TraxVST.
- Loud projects reach full scale, as in TraxVST; use Volume.
- Next, if it works: Circuit2Move's option to route a Set's tracks here (see the study), then a public release and a site page.
- Schwung also has its own Song Mode tool, which steps through Move's clips; a Circuit2Move Set could use that instead.

## Tests

From `novation/circuit/`: see the workflow for `module_check` and `sync_check`. `chain_check` needs Schwung's
`src/modules/chain/dsp/` built into `<folder>/chain/dsp.so` and the module in `<folder>/sound_generators/traxmove/`.
