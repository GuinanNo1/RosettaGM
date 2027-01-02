# Circuit2Maschine with TraxVST as the sound: feasibility study (2 Jan 2027)

Ian's idea: a Circuit2Maschine mode that uses Maschine's own Scenes and Patterns, with TraxVST making the sound, and a PANEL page close to
the Circuit's own views. **Verdict: feasible. Test 1, the link it all rests on, passed on Ian's Maschine+ the same day.** Ian then chose to build one song to try: see "The first song".

Words used here: **manual** = in NI's Maschine+ manual; **scripts** = NI's own hardware scripts make the same call (read from Ian's private
export, never in the repo); **guess** = not shown by either.

## The layout: one Group, one TraxVST

| Maschine | Circuit |
|---|---|
| Sound 1 | TraxVST, and the notes of track 1 |
| Sounds 2 to 8 | no plug-in; notes of tracks 2 to 8, sent to TraxVST on MIDI channels 2 to 8 |
| Sounds 9 to 16 | Rhythm only: sample changes of tracks 1 to 8, channels 9 to 16 |
| Scene n + Pattern n of the Group | Circuit scene n, all eight tracks |
| Project tempo | the Circuit Project's tempo, written by the converter |

- **Manual:** the other Sounds of a Group can send MIDI to a multitimbral plug-in in that Group (Output, MIDI, Dest.). Sound n sends on channel n by
  default. Not across Groups. Maschine counts TraxVST as one, and passes the channel on (test 1).
- One copy of the plug-in, so the CPU load should be near what TraxVST costs now: with Red Hot Car playing in 0.4.6, the Maschine process used 28.7 % of one core of
  four (`top` over SSH, 2 Jan), no crackles. And side chain, reverb, delay and master filter stay shared, as on the Circuit.
  One per track would lose the shared effects.
- It settles the tempo question: Maschine runs at the Project's tempo, so Maschine and TraxVST agree.

## What the page can do

Already in 0.4.6's PANEL: the 8 buttons are the 8 tracks, the knobs are the macros, the arrows change the view, steps are shown. The steps are only a display.

| Wanted | Can it? | Ground |
|---|---|---|
| Steps on and off from the pads | Yes, for any track without leaving TraxVST | scripts: reading, adding and removing notes take the Sound as an argument |
| Pads coloured per track, moving playhead | Yes | scripts |
| Pitch of a step | Yes | scripts |
| Gate and velocity of a step | Setting: yes. Showing all 16 at once: only an indirect way is seen | scripts |
| Chance per step | Yes, for selected notes | scripts; the MCP server too (0 to 100 %) |
| Macro locks: hold a step, turn a knob | Yes | scripts: Maschine's own step modulation, on the focused Sound's plug-in parameters |
| Mixer, sends, mutes | Levels and mutes now; pan and sends need parameters | Maschine reaches only 128; 116 are used |
| Scenes from the pads | Yes | scripts |
| 32 steps at once | On the screens yes, on the pads no: 16 at a time | 16 pads, not 32 |
| Steps and keyboard together (Note view) | No: one or the other | 16 pads |
| The Circuit's pattern view: another pattern per track | No: one Maschine Pattern holds all eight tracks | the one-Group layout |

- A wrong call from a page can crash Maschine itself (see "PANEL crash" in `traxvst-handoff.md`). Each new call goes in alone, copied from NI's own use, and is tried on the unit.
- An update of Maschine may change these calls. The page has to be checked after each one.

Suggested views, left to right: **Steps** (macros above, pads toggle steps), **Note**, **Velocity**, **Gate**, **Chance**, **Mixer**, **Sounds**, **Project**.
In Steps, holding a step turns the eight knobs into macro locks. In the other step views the knobs set that value for the held steps.

## How a Circuit step carries across

| Circuit | Maschine | Kept? |
|---|---|---|
| Micro steps, up to 6 notes, velocity, gate, ties | note position, velocity, length | Yes |
| Chance (8 levels) | chance per note, in percent | Nearly: a chord's notes may be thrown one by one |
| Tracks drum sample changes | the note number is the sample slot | Yes: drums have no pitch |
| Rhythm sample changes | a note one tick earlier on Sounds 9 to 16 | Yes, but clumsy to edit by hand |
| Macro recordings | step modulation of TraxVST's knobs | Mostly: per step, not per micro step. Writing it into a file isn't decoded |
| Pattern chains, length, direction, rate | written out in full, as Circuit2Maschine does now | Sounds right. A 16-step loop played 4 times becomes 4 copies to edit |
| Mute per scene | the notes are left out | Yes |
| Side chain, effects, Grid FX settings | inside TraxVST | Yes |

Editing copies: the page could offer "change every repeat", by writing the same step into each.

## What has to be made

1. **TraxVST: a "notes from Maschine" mode.** The Project gives sounds, mixer and effects; its own sequencer is off. Channels 1 to 8 are the tracks, for
   Tracks packs too (now: synths 1 and 2, drums on 10). Drum notes choose the sample. Small.
2. **Template 6**, made on the Maschine+: one Group with TraxVST, the MIDI routing, 16 Scenes and 16 Patterns with room for notes on every Sound. The MCP server has calls for all of it.
3. **Circuit2Maschine writer:** fills it as it fills Template 5. The raw byte of 100 in each note is very likely the chance (the server's default is 100); one save with another chance proves it.
4. **The pack.** A project file can hold a plug-in and its saved state (`PluginHost`, format notes). TraxVST saves the pack's path and a copy of the song. Not
   decoded for a VST3. Simplest: the template's state names one fixed-size file name, and the converter's zip has the pack under that name. If that fails, Ian turns Pack once per song.
5. **The page:** pads and the step views.

## Other layouts

- **Eight Groups, a pattern per track** (as Circuit2Maschine now): closest to the Circuit's patterns, and Group buttons A to H become the tracks. MIDI doesn't cross
  Groups, so seven small copies would hand their notes to the one that plays, inside the plug-in. Possible as they share a process (guess), more fragile. A later step.
- **TraxVST's own sequencer, edited from the page:** closest to a Circuit and to a TracksDECK clone, with nothing lost and 32-step patterns per track. But
  Maschine's Patterns would only start Circuit scenes, and its editor would show nothing of the music. It needs a full editor in the plug-in, which the desktop
  window could use too. This is the way if the answer to "sound module or TracksDECK clone?" is the clone.

## Order of work

1. **Done: test 1 (Ian, 2 Jan 2027).** TraxVST shows up in another Sound's Dest., and the right track plays.
2. **Done: "Notes from Maschine" mode**, and one project built on the unit by script ("The first song" below).
3. **Next.** Page: pads toggle steps, then macro locks, then Note, Velocity, Gate, Chance.
4. Template 6 and the Circuit2Maschine mode on the site.

### Test 1: passed (Ian, 2 Jan 2027)

Dest. lists "S1- Trax VST". With "By MIDI channel", pad 1 played Synth 1 and pad 2 played Synth 2. Tried with played pads only: not with notes in a Pattern,
not with drums, and not with a Rhythm pack.

1. TraxVST on Sound 1 with a **Tracks** pack and a Project. Press PLUG-IN, page right to page 13 (not in PANEL), and turn knob 2, "Keys play", to "By MIDI channel".
2. Press pad 2, then CHANNEL, button 3 (SOUND). Choose Output with the 4-D encoder, page right to MIDI.
3. Turn Dest. Is there an entry for TraxVST or Sound 1? Choose it, leave Channel at 2.
4. Play pad 2. Right: Synth 2 sounds. If it is silent, look for a line through Synth 2 in PANEL: it is muted (Mixer view, button 2).

## The first song (2 Jan 2027, for Ian's test)

Steps 1 and 2 of "Order of work", with Red Hot Car (Ian's own pack: never in the repo). **Built and played on Ian's Maschine+ the same evening:**
"Playing great. Peak CPU at about 14%, mainly below 10%" (Maschine's own CPU meter: press PAD MODE, it is near the top of the left screen). In Maschine's step mode Ian can remove hits, undo that, and add
hits. The log shows all 16 Patterns and Scenes, the Timeline and the save as asked. Nobody has compared the drums with the original one by one.

- **TraxVST 0.5.0:** "Keys play" has a third value, "Host's patterns". The Project's own sequencer is off, channels 1 to 8 are the tracks, a drum's note is its
  sample's slot (from 0), and the tempo is Maschine's. PANEL's steps still show the Project's own, not Maschine's. The plug-in window's own keys don't play drums in this mode.
- **`novation/circuit/vst/tests/host_notes.cpp`** writes a Project's scenes as notes and checks them: Red Hot Car's 16 scenes come out within 0.01 dB of TraxVST's own sequencer.
  It counts what isn't carried: recorded knob moves and chance. Red Hot Car has neither. Since 0.5.1 it checks Rhythm packs and knob moves too; it still writes the file for Tracks packs only.
- **`tools/mplus_traxvst_song.py`** (on Ian's Mac, MCP Server on) builds the song in a new project: TraxVST, names, routing, a Pattern and a Scene per Circuit scene, the Timeline.
  `tests/traxvst_song_check.py` runs it against a made-up Maschine with the real tools' argument lists. The log of a run is `traxvst-song-log.json`. Maschine names the MIDI destination "S1",
  not after the plug-in. `set_loop` sets the loop's range but leaves the loop off.
- **Knob moves, an idea:** a note on a spare Sound (channel 16) could tell TraxVST which Circuit scene begins, and it would play that scene's recorded moves itself.

## Next stage: start here

**Started the same night (Ian: "start it"):** stage 1 and the Note, Velocity and Gate views are in TraxVST 0.5.1, with what stage 3 needs from the plug-in (Rhythm samples, knob moves, bigger saved songs):
TraxVST handoff, "Maschine's own steps (0.5.1)". Left from stage 2: macro locks and Chance.

State before it, on 2 Jan 2027: the layout, the sound, the CPU load and editing in Maschine's own step mode all work on Ian's Maschine+ with one song.

1. **PANEL shows and edits Maschine's own steps** (the file is `novation/circuit/vst/maschine/`'s Lua page). In "Host's patterns" it should draw the steps of the focused Pattern for the
   chosen track instead of the Project's, and a pad should add or remove one. "What the page can do" says what is possible; the calls' names are in the project memory (traxvst-hybrid). They take the Sound, so TraxVST can stay in focus.
   NI's exported scripts, where they were read, are on Ian's Mac (`Documents/Claude/Maschine/panel-crash.tgz`): private, never in the repo.
   Never use `setFloatParameter...` on a plug-in's parameter: it crashes Maschine (TraxVST handoff, "PANEL crash").
2. **Then** macro locks, and the Note, Velocity, Gate and Chance views.
3. **Then** Template 6 and the Circuit2Maschine mode on the site, with Rhythm packs and recorded knob moves. The plug-in's saved state in a project file isn't decoded.

Open: whether TraxVST stays a sound module or becomes a TracksDECK clone with its own editor is Ian's choice ("I'll let you know"). To build another song: `host_notes <pack> [project] song.json`,
then `mplus_traxvst_song.py song.json "Name"` (`--discard` throws away unsaved changes in the open project). Builds and Ian's copies: project files `circuit/traxvst-0.5.0/`.
