# TraxVST: handoff (0.5.1 for testing, 2 Jan 2027)

**0.5.1** (untested on a Maschine+ when written): in "Host's patterns" PANEL shows and edits Maschine's own steps, with Note, Velocity and Gate views; Rhythm packs and recorded knob moves
work from Maschine's Patterns; the song kept in a host's project may be 32 MB (was 12). See "Maschine's own steps (0.5.1)".

**0.5.0** (plays Red Hot Car on Ian's Maschine+, 2 Jan) adds "Keys play: Host's patterns": the notes come from Maschine's Patterns and TraxVST's sequencer is off. Why, how and what is untested:
`native-instruments/maschine/docs/traxvst-hybrid-study.md`, "The first song".

**Called CircuitVST until 0.2.1** (Ian, 27 Dec: it emulates a Novation device, so it shouldn't carry its name). Names: TraxVST is this
plugin, TraxMOVE its engine on the Ableton Move, MiniTrax the FM-1 firmware. Beside the name write "Plays Circuit Tracks and Rhythm packs".

One plugin for Circuit Tracks and Circuit Rhythm packs (Ian, 24 Dec: "Go for the VST too … I'd like it to load Tracks and
Rhythm packs too if it can"). VST3 and CLAP, an Audio Unit on the Mac, and a windowless VST3 for Maschine+.
Code, build and use: `novation/circuit/vst/README.md`. **Ian ran 0.4 in Logic Pro on his Mac Studio on 31 Dec: "Sounds great. Works well", no crackles or dropouts. On his Maschine+ (2 Jan 2027) 0.4.6 plays Red Hot Car from PANEL: "the right tempo. Playing perfectly", see "Maschine+ results".**

## How it is made

| Part | What it does |
|---|---|
| `core/synth.*` | TracksDECK's synth in C++ (6 voices, hardware-measured curves from `js/pw/`) |
| `core/pack.*` | reads packs, `.ncs`, `.syx`; lays a song out as events, like the site's `pack.js` / `song.js` |
| `core/mixer.*` | the project mixer: levels, pans, filter, side chain, compressor, the Tracks' reverb and delay |
| `core/rhythmfx.*` | the Rhythm's distortion, reverb, delay and Grid FX, as measured |
| `core/engine.*` | the player (host's or own clock), sample tracks, MIDI keys, knobs |
| `core/library.*` | loads packs on its own thread, scans the pack folder, saved state |
| `core/names.*`, `core/screen.*` | track, sound and knob names; the text file the Maschine+ screens read |
| `plugin/` | DPF wrapper and window |
| `maschine/` | the Maschine+ screen page, its pictures and the setup page |
| `core/*.gen.*` | made by `tools/gen_data.mjs` from the site's data (curves, wavetables, TracksGM v2, small kit) |

**The laws are shared with the DECKs by hand.** When TracksDECK's or RhythmDECK's drum, distortion, reverb, delay or side
chain laws change in JavaScript, change `core/mixer.cpp` / `core/engine.cpp` too
(`js/rd/fxlaws.js` and `js/rd/gridfx-worklet.js`: `core/rhythmfx.cpp`, then run `tests/fx_check.mjs`). For curves in `js/pw/`, run `gen_data.mjs`.

## Choices made without Ian (easy to change)

- Play starts and stops with the host, by default at the Project's own tempo (0.4.6, Ian: the samples are cut to it). A plugin can't set the host's tempo. At
  another tempo than the host's it runs on through host loops; at the same tempo it follows them. Value 3; 1 is still "at the host's tempo", so older songs
  and TraxMOVE keep that. Song = the saved scene chain, or every used scene when there is none.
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
- A host that starts a few milliseconds past the beat still gets the first notes (up to 45 ticks, `Engine::LATE`).
- Low notes are a little brighter than in the browser: up to 400 harmonics against 96.
- Sample rates 44.1, 96 and 192 kHz, block sizes, stop, jump, mutes, scene change, missing pack: `tests/engine_check.cpp`.
- 1 to 6 % of one cloud CPU core. Not measured on the Maschine+'s slower Atom.
- GitHub builds every version and runs pluginval (strictness 8) on Mac, Windows, Linux and the Maschine+ build, and `auval` on the Audio Unit.

## Maschine+

System 2.4.0 loads Linux x86-64 VST3 from `Native Instruments/VST` on the SD card, built for glibc 2.35 or older (the Ubuntu
22.04 job makes it, and checks that). Custom VSTs on, RESCAN, then restart (without it TraxVST is in LIST but not in a sound's plug-in list; Ian, 2 Jan 2027); LIST says why a plugin failed.
It sends its transport to plugins. Results are below.

### Maschine+ results (Ian, 2 Jan 2027, Maschine 3.7.3, system 2.4.0)

- After RESCAN the Maschine+ must be restarted before TraxVST shows in a sound's plug-in list. The `._TraxVST` file macOS leaves on the card does no harm.
- Red Hot Car (Tracks) plays from the page at its own 142 BPM, started with Play; Synth 1 and 2 play from the pads. No crackles or dropouts. `top` over SSH
  while it played: the whole Maschine process used 28.7% of one core (of four).
- Not reported yet: a Rhythm pack there, the mixer and sounds views, saving and reopening a Maschine project, the Filter and Distortion knobs by ear.
- "Not sure if it has the effects?": it has. Red Hot Car hardly uses them (reverb about 39 dB under the music in the first 40 s, delay only on Drum 3, no side chain).
- Quickest way to update a card that has TraxVST already: SSH on, a tgz piped into `tar` on the unit, each file copied beside the old one, compared and renamed,
  then a restart. Its tools are busybox (`head -n 3`, not `head -3`), and searching the whole card takes about 2 minutes.

**Ideas for the next version:** each track's reverb and delay sends on the page, and the Rhythm's 16 Grid FX pads (they are parameters already, `PR_GRID`; the sends
aren't parameters yet, and Maschine reads only the first 128, 120 of them used). Ian is still deciding whether TraxVST becomes a full TracksDECK with editing: don't start that
until they say so.

### PANEL crash (fixed in 0.4.4; Ian, 2 Jan 2027: PANEL opens on the Maschine+)

- Ian pressed PANEL twice with 0.4.x; `maschine-headless` segfaulted at address 0 both times, at the same instruction. Not a script that ran too long.
- **Cause:** `NI.DATA.ParameterAccess.setFloatParameterNoUndo(App, Param, Value)` on a VST parameter (tag `TAG_PLUGIN`). The kernel log's code bytes are
  a function of (something, parameter, float) that reads a null second argument before anything else, and that was the page's only call of that shape.
  NI's own scripts use it only on Maschine's float parameters. `pcall` can't catch it. The page made the call as soon as it opened.
- **Fix:** only `addParameterWheelDelta`, which NI's Mikro scripts use on any parameter. How far one turn goes isn't known, so the page measures it.
  The work at opening moved from `onShow` to the timer. `tests/maschine_page.lua` now fails on `setFloatParameterNoUndo`.
- To look into another crash, before the Maschine+ is switched off: `ssh root@maschine-plus.local 'journalctl --no-pager --since ... --until ...'`.
  The start-up alone is over 5,000 lines, so give times (UTC), not a line count. NI's exported scripts are on Ian's Mac in
  `Documents/Claude/Maschine/panel-crash.tgz` (private: never in the repo); they show how each call is made.

### Parameters out of reach (fixed in 0.4.5; Ian, 2 Jan 2027: Red Hot Car plays on the Maschine+)

- With PANEL open, Ian's photo showed "MIDI Ch. 1 CC 0" and so on where Pack and Project belong, and "Waiting for the plug-in". No pack could be picked.
- DPF's VST3 lists 2080 hidden MIDI controllers before a plugin's own parameters. Maschine ignores "hidden", and doesn't reach past them.
- `cvst_fix_dpf` (Maschine+ build only) lists TraxVST's own first, then only sustain, sound off, notes off and pitch bend on channel 1. Parameter ids are
  the same. `tests/vst3_params_check.cpp` holds the built file to it, in the workflow. The other builds still list them as DPF does.
- The page turns nothing until it has found Pack and Project, and says which version it needs.
- Saying "press Play" in test steps isn't enough: without a pack there is no Project to play.

### Maschine's own steps (0.5.1)

Only with "Keys play: Host's patterns"; otherwise PANEL is as before. Code: "Maschine's own steps" in `maschine/TraxVSTPage.lua`.

- **Steps (with the knobs as macros):** a pad on an empty step adds a note at once (the Sound's base key, the pad's velocity or Maschine's fixed one, one step long). A short press on a note removes it
  (0.4 s or less). The 4-D encoder turns through the Pattern 16 steps at a time; pushing it follows the playhead or stops following.
- **Note, Velocity, Gate (arrow right):** knob n is step n of eight. Pressing a pad in 9 to 16 gives those eight the knobs. With pads held, any knob changes all the held steps. Gate goes in sixths of a step. A drum's note is its sample's slot.
- **Mixer, Project, Sounds:** the pads play their Sounds and choose the track, without leaving TraxVST.
- Every new Maschine call is copied from how NI's own page scripts use it. A failed call stops that view only and the right screen says "Steps stopped, ...". Velocity isn't readable directly, so it is found by asking
  Maschine whether a note is softer than a number (a binary search). Pitch and length are changed through Maschine's selection, so an edit changes what is selected in that Sound.
- **Unknown until tried:** whether those selection edits work for a Sound other than the focused one (the page checks, and stops the view if not); whether selecting adds undo steps; whether the focused Pattern follows the Scene that plays; the knobs' speed.
- Scenes are written out in full, so an edit changes one bar and not its repeats. Later: "change every repeat", macro locks, Chance.

For hosts (and the Circuit2Maschine option), in "Host's patterns":

- **Rhythm packs:** channels 1 to 8 are the tracks at the note's own pitch. A note held on channel 8 + t says which sample slot (note number, from 0) track t's hits play; with none held it is the Project's own sample for
  that track. At one moment the slots' ends count first, then their starts, then the hits, whatever order the host sends.
- **Recorded knob moves:** when Scene goes to 1-16 from another value while the host plays (or is there when it starts), that scene's moves play from that moment, on the nearest 16th if one is within 45 of 1440 ticks.
  They start from the Project's saved knobs and go round at the scene's length. Back to 0 changes nothing; another scene or Stop ends them. A jump of the host's position starts the scene's moves again from there, so
  starting Maschine in the middle of a Pattern plays them from their beginning. A sample hit takes the knobs of the scene's last hit on that track. Mutes, chance and notes stay the host's.

### Circuit screens (0.2)

Ian chose layout A (24 Dec): the 8 buttons are the 8 tracks; the page arrows change the view (Macros and steps, Mixer, Project,
and Sounds, which I added). Black for Tracks, grey for Rhythm. Tested against made-up Maschine
calls with the real plugin core behind them; on the Maschine+ see "PANEL crash".

- A plugin can't draw there. `maschine/TraxVSTPage.lua` is a page of Maschine's own scripts (Custom Resources), opened with
  button 4 (PANEL) of the plug-in page. SHIFT + button 1 goes back.
- Lua sees only parameters, so it sets "Screen link" (the last parameter) to a number and the plugin writes
  `/dev/shm/traxvst-<number>.txt` (else `/tmp`) every 30 ms when something changed. 0 stops it. Maschine+ build only.
- The page relies on the parameter order in `core/params.hpp`: Project, Mixer, T1 to T8 knobs, Sounds, Mutes, the rest. 0.2
  changed that order (and split Reverb and Delay), so songs saved with 0.1 don't keep their settings.
- Tracks, mutes and the link are turned with `addParameterWheelDelta`, in measured steps (`cvFollowGoals`). Never use `setFloatParameter...` for a
  plugin's parameter: see "PANEL crash".
- `maschine/draw.py` draws the pictures and writes the stylesheet. `build_setup.py` packs it all with the plugin into one setup page.
- The setup page adds marked blocks to three of Native Instruments' files from the user's own EXPORT. Those files must never go
  in the repo or a download. It keeps other panels (Creative Cave), and Remove takes everything out again. Creative Cave's
  installer starts from the export, so our setup has to run again after it.
- If the screens misbehave: ADVANCED, Custom Resources off. A script that crashes at start-up is skipped by Maschine itself.
- The pads play the selected sound. Starting scenes from the pads isn't done; the Scene knob in Project does it.

## The Rhythm's effects (0.4, 27 Dec 2026)

RhythmDECK 0.13's reverb, delay, distortion and seven Grid FX, for Rhythm packs only (`core/rhythmfx.*`). What was measured and what
is assumed: `circuit-rhythm-calibration.md`, "Effects". A Tracks pack renders exactly as in 0.3.

- Reverb: the same noise tail as the DECK's, convolved in blocks whose work is spread out. No latency, about 0.3 % of a cloud core even with
  the longest tail (10 s, 8 MB). It is made with the song, off the audio thread (40 ms at most here).
- Grid FX: 16 on/off parameters after all the others ("Grid FX 1" to "16", the Rhythm's pads 17 to 32), so songs saved with 0.3 keep their
  settings. Of two pads of one type the last one turned on counts. In the window: two rows of eight under the scenes, for Rhythm packs. Choosing another project there turns them off.
- The Gater's and the sweeps' clock is the host's song position. From the top that is the hardware: a latched Gater starts open (Ian, 27 Dec).
  Started partway, it stands where it would have been; the hardware would start it anew.
- A tempo that wavers by under 1 % keeps the piece Beat Repeat or Reverser holds. The Reverser's pieces are at most 4 s (1/2 under 30 BPM).
- Checked against RhythmDECK's code: every effect alone within -100 dB (`tests/fx_check.mjs`). Whole songs against RhythmDECK in Chromium
  (VoodooFX, Red Hot Car): 0.01 dB in level, any second within 0.3 dB; with Grid FX pads on, 0.2 dB. Ian on RhythmDECK 0.13, 27 Dec: "as close to perfect as I can imagine for now". He has not heard the plugin's yet.

## The rename (0.3, 27 Dec 2026)

- The sound is as 0.2.1. The VST3 and Audio Unit codes (`RoGM`, `CcVs`) stayed, so songs saved with CircuitVST 0.2 or 0.2.1 should find
  TraxVST (**not tried in a real host**). For the same reason the two must not be installed together. The CLAP id changed.
- `CircuitVST Packs` folders still work, after `TraxVST Packs`. A saved pack that isn't where it was is looked for by name in the pack folder.
- The Maschine+ setup page takes out the CircuitVST screens and plugin when it adds the new ones.
- The code still says `cvst` / `CVST_` inside. It shows nowhere.

## The window in Logic (0.4.2 and 0.4.3, 31 Dec 2026)

In Logic, 0.4's window opened at twice its size with the picture in the bottom left quarter, and couldn't be resized.

- DPF kept the screen scale it saw when it made the window. Made at 1x and shown on a Retina screen, it asked the host for 1960 x 1332 points
  instead of 980 x 666 (the other way round: 490 x 332). `cvst_fix_dpf` in `CMakeLists.txt` changes one DPF function, on a Mac only, to ask for
  the scale of the screen the window is on. Check it when DPF is updated: the build stops if that function has changed.
- The window has a corner handle: 70 to 250 %, double-click for 100 %. An Audio Unit saves its size with
  the song (state `window`); other formats leave that to the host.
- `tests/au_window_check.mm` runs in the Mac build. It swaps the screen scale, and drags the corner. 0.4.1 fails it with the sizes above.

### 0.4.3: what Ian saw with 0.4.2 in Logic, and the fix (31 Dec)

- **0.4.2:** the window opened at the right size with the picture at twice its size, until one resize. Logic's own edges didn't resize it. The same day's
  zips (`circuit/traxvst-0.4.2/` in the project files) are replaced.
- **Cause, from his screenshots:** the OpenGL surface stayed at 1x while the plugin drew for 2x. 0.4 hid this, as its wrong size was itself a resize.
- **0.4.3, by patching DPF on a Mac (`cvst_fix_dpf`):** the surface takes the screen's scale when the view gets a window, when that scale changes, and before
  drawing if it is still wrong. The Audio Unit's view says it can be resized, and the views in it take its size.
- **Window:** the picture is scaled to fit and centred in a window of any shape. An Audio Unit saves a size the host gave it, too.
- `tests/au_window_check.mm` makes a Retina screen for itself and holds the plugin to all of this. 0.4.2 fails it on the host's resize and on reopening a resized
  window. The double-size picture itself was **not** reproduced: the test puts the surface at 1x by hand. A GitHub Mac's window pictures come out blank.
- The Mac build runs on GitHub's Intel Macs: the Apple silicon ones were taken for hours on 31 Dec. The zip is for both.
- **Ian on 0.4.3 in Logic (31 Dec): "Almost there. Resizes ok".** TraxVST's own corner handle works. Logic's outer edges and corner show
  resize arrows but do nothing, though the view now says it can be resized (`setAutoresizingMask:`). Why Logic ignores that isn't known.
  Logic's strip with the plugin's name lies below the picture, so the handle can't reach the window's outer corner: a plugin can't draw or take clicks there.
- **Recommended:** settle for the inner handle. If someone wants Logic's edges later, look at the view inside Logic in a Remote Control session on
  Ian's Mac, or compare with an Audio Unit whose edges do work there, before building again. The host's own resizing is tested only in `au_window_check.mm`.

## Bit Reducer (0.4.1, 29 Dec 2026)

The filter drive's type 5 has a law instead of the measured curves, as TracksDECK 0.39.4's `bitReducer`: `Synth::updateShaper` in
`core/synth.cpp`. Against Ian's recording of a Circuit Tracks (drive 103, Pre FX +3 dB) the two synths' balance is within half a dB and
the even harmonics are gone. TraxMOVE 0.3.1 uses the same core. Change both together. **Not yet tried by Ian in the plugin.**

## Phaser (0.2.1, 27 Dec 2026)

TracksDECK 0.39.2's measured phaser, which Ian heard and approved there: `Phaser` in `core/synth.*`. Against TracksDECK in Chromium,
a saw at four phaser settings comes out at the same level (0.00 dB, any 50 ms within 1 dB). `tests/phaser_check.cpp` holds it to the
formula at 48 kHz, and near it at 44.1, 96 and 192 kHz. 0.2's settings carry over. TraxMOVE uses the same core.

## Not done

- MIDI out for the Tracks' MIDI 1 and 2 tracks; one output per track; recording knob moves; editing.
- Grid FX on the Maschine+ Circuit screens (they are on the plug-in's own pages 13 to 15), and by the Rhythm's MIDI CCs.
- A page on the site and a menu entry (after Ian's test). Signed and notarised Mac build (needs an Apple developer account).
- Circuit2Maschine could put the plugin on groups through the Maschine's MCP server.

## Downloads

A commit message containing `[traxvst draft]` makes the workflow put the four zips on a draft GitHub release
(`traxvst-v0.4`), which only the repository's owners see. Publish it when Ian has tested. The same zips and Ian's
test steps (`how-to-test.md`) are in the project files under `circuit/traxvst-0.4.6/`.
