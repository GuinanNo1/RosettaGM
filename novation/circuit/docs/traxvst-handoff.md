# TraxVST: handoff (0.3 for testing, 27 Dec 2026)

**Called CircuitVST until 0.2.1** (Ian, 27 Dec: it emulates a Novation device, so it shouldn't carry its name). Names: TraxVST is this
plugin, TraxMOVE its engine on the Ableton Move, MiniTrax the FM-1 firmware. Beside the name write "Plays Circuit Tracks and Rhythm packs".

One plugin for Circuit Tracks and Circuit Rhythm packs (Ian, 24 Dec: "Go for the VST too … I'd like it to load Tracks and
Rhythm packs too if it can"). VST3 and CLAP, an Audio Unit on the Mac, and a windowless VST3 for Maschine+.
Code, build and use: `novation/circuit/vst/README.md`. **Nobody has run it in a real host or on a Maschine+ yet.**

## How it is made

| Part | What it does |
|---|---|
| `core/synth.*` | TracksDECK's synth in C++ (6 voices, hardware-measured curves from `js/pw/`) |
| `core/pack.*` | reads packs, `.ncs`, `.syx`; lays a song out as events, like the site's `pack.js` / `song.js` |
| `core/mixer.*` | the project mixer: levels, pans, filter, side chain, compressor, reverb, delay |
| `core/engine.*` | the player (host's or own clock), sample tracks, MIDI keys, knobs |
| `core/library.*` | loads packs on its own thread, scans the pack folder, saved state |
| `core/names.*`, `core/screen.*` | track, sound and knob names; the text file the Maschine+ screens read |
| `plugin/` | DPF wrapper and window |
| `maschine/` | the Maschine+ screen page, its pictures and the setup page |
| `core/*.gen.*` | made by `tools/gen_data.mjs` from the site's data (curves, wavetables, TracksGM v2, small kit) |

**The laws are shared with the DECKs by hand.** When TracksDECK's or RhythmDECK's drum, distortion, reverb, delay or side
chain laws change in JavaScript, change `core/mixer.cpp` / `core/engine.cpp` too. For curves in `js/pw/`, run `gen_data.mjs`.

## Choices made without Ian (easy to change)

- Play follows the host by default. Song = the saved scene chain, or every used scene when there is none.
- Scene changes wait for the next bar. Steps with a chance play as `(p + 1) / 8`.
- The two MIDI tracks are silent: they only play other gear.
- Knobs are offsets added to the saved and recorded values, so 0 is always "as saved".
- A track's Sound knob replaces its most-played sample; other samples the track flips to stay.
- Keys play the selected track. "By MIDI channel": Tracks synths 1 and 2, drums 10; Rhythm tracks 1 to 8.
- One Shot samples ignore key release; Gated and Loop follow it.
- The host project keeps the pack's path and a copy of the current song up to 12 MB. A bigger song needs its pack file.
- Pack folder: `TraxVST Packs` beside the plugin or in Documents, alphabetical, up to 128.
- The window is black for Tracks and grey for Rhythm, like the DECKs.

## Checked

- Notes and timing: same as the site's reader on Ian's 9 packs. Damaged packs: no crash under the address checker.
- Synth: 128 TracksGM patches within about 0.01 dB (median) of TracksDECK, bands about 1.2 dB (median).
- Whole songs against the DECKs: Red Hot Car, Apricots, Blue Monday, TEARDROP and Voodoo People within 0.13 dB.
  I Feel Love is 1.1 dB quieter, probably its slow phaser starting elsewhere in its sweep (not proven).
- Rhythm Distortion follows RhythmDECK 0.11 (PR 166, `js/rd/fxlaws.js`): the three Rhythm songs match it within 0.13 dB, and
  also with Distortion at 127 on every track. RhythmDECK 0.10 and earlier are up to 5 dB louder where Distortion is used.
- A host that starts a few milliseconds past the beat still gets the first notes (up to 45 ticks, `Engine::LATE`).
- Low notes are a little brighter than in the browser: up to 400 harmonics against 96.
- Sample rates 44.1, 96 and 192 kHz, block sizes, stop, jump, mutes, scene change, missing pack: `tests/engine_check.cpp`.
- 1 to 6 % of one cloud CPU core. Not measured on the Maschine+'s slower Atom.
- GitHub builds every version and runs pluginval (strictness 8) on Mac, Windows, Linux and the Maschine+ build, and `auval` on the Audio Unit.

## Maschine+

System 2.4.0 loads Linux x86-64 VST3 from `Native Instruments/VST` on the SD card, built for glibc 2.35 or older (the Ubuntu
22.04 job makes it, and checks that). Custom VSTs on, then RESCAN; LIST says why a plugin failed. Unknown until tried: how
it shows 98 parameters, whether it sends its transport to plugins, and the CPU load.

### Circuit screens (0.2)

Ian chose layout A (24 Dec): the 8 buttons are the 8 tracks; the page arrows change the view (Macros and steps, Mixer, Project,
and Sounds, which I added). Black for Tracks, grey for Rhythm. **Not run on a Maschine+ yet**, only against made-up Maschine
calls with the real plugin core behind them.

- A plugin can't draw there. `maschine/TraxVSTPage.lua` is a page of Maschine's own scripts (Custom Resources), opened with
  button 4 (PANEL) of the plug-in page. SHIFT + button 1 goes back.
- Lua sees only parameters, so it sets "Screen link" (the last parameter) to a number and the plugin writes
  `/dev/shm/traxvst-<number>.txt` (else `/tmp`) every 30 ms when something changed. 0 stops it. Maschine+ build only.
- The page relies on the parameter order in `core/params.hpp`: Project, Mixer, T1 to T8 knobs, Sounds, Mutes, the rest. 0.2
  changed that order (and split Reverb and Delay), so songs saved with 0.1 don't keep their settings.
- Tracks, mutes and the link are set with `setFloatParameterNoUndo`. If Maschine ignores that, the page turns them there with
  `addParameterWheelDelta`, the call Creative Cave's panels use.
- `maschine/draw.py` draws the pictures and writes the stylesheet. `build_setup.py` packs it all with the plugin into one setup page.
- The setup page adds marked blocks to three of Native Instruments' files from the user's own EXPORT. Those files must never go
  in the repo or a download. It keeps other panels (Creative Cave), and Remove takes everything out again. Creative Cave's
  installer starts from the export, so our setup has to run again after it.
- If the screens misbehave: ADVANCED, Custom Resources off. A script that crashes at start-up is skipped by Maschine itself.
- The pads play the selected sound. Starting scenes from the pads isn't done; the Scene knob in Project does it.

## The rename (0.3, 27 Dec 2026)

- The sound is as 0.2.1. The VST3 and Audio Unit codes (`RoGM`, `CcVs`) stayed, so songs saved with CircuitVST 0.2 or 0.2.1 should find
  TraxVST (**not tried in a real host**). For the same reason the two must not be installed together. The CLAP id changed.
- `CircuitVST Packs` folders still work, after `TraxVST Packs`. A saved pack that isn't where it was is looked for by name in the pack folder.
- The Maschine+ setup page takes out the CircuitVST screens and plugin when it adds the new ones.
- The code still says `cvst` / `CVST_` inside. It shows nowhere.

## Phaser (0.2.1, 27 Dec 2026)

TracksDECK 0.39.2's measured phaser, which Ian heard and approved there: `Phaser` in `core/synth.*`. Against TracksDECK in Chromium,
a saw at four phaser settings comes out at the same level (0.00 dB, any 50 ms within 1 dB). `tests/phaser_check.cpp` holds it to the
formula at 48 kHz, and near it at 44.1, 96 and 192 kHz. 0.2's settings carry over. TraxMOVE uses the same core.

## Not done

- MIDI out for the Tracks' MIDI 1 and 2 tracks; one output per track; Grid FX (RhythmDECK 0.11 has three, not yet
  checked on a Rhythm); recording knob moves; editing.
- A page on the site and a menu entry (after Ian's test). Signed and notarised Mac build (needs an Apple developer account).
- Circuit2Maschine could put the plugin on groups through the Maschine's MCP server.

## Downloads

A commit message containing `[traxvst draft]` makes the workflow put the four zips on a draft GitHub release
(`traxvst-v0.3`), which only the repository's owners see. Publish it when Ian has tested. The same zips and Ian's
test steps (`how-to-test.md`) are in the project files under `circuit/traxvst-0.3/`.
