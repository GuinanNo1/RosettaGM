# Maschine+ Lab (system 2.4.0): what it unlocks for MaschineGM

Ian updated his Maschine+ to system 2.4.0 on 17 Dec 2026. Sources read (17 Dec): the Maschine+ Lab page of the
Maschine+ manual (docs.native-instruments.com/online-guides/maschine-plus-manual/en/maschine-plus-lab, all 120k
characters) and NI's Claude Code plugin `maschine-plus` (github.com/NativeInstruments/claude, Apache-2.0; skills
`maschine-plus-mcp`, `-vst`, `-ui-ux`, `-dev`). Nothing is copied from either; `tools/mplus_mcp.py` is our own client.

## What 2.4.0 unlocks

Settings > SYSTEM > Button 2 (ADVANCED) > read the warning > UNLOCK. **Unlocking is permanent** and NI says
modifications may void the warranty. Each feature below then has its own switch on the ADVANCED page (4-D
encoder to select, Button 5 / Knob 5 to switch); all start off and the ones switched on come back after a restart.

- **MCP Server**: `http://maschine-plus.local:3019/mcp` (streamable HTTP; the page shows the address without
  `/mcp`). **No authentication**: anything on the network can drive the Maschine while it is on. Use it on the
  home network only and switch it off afterwards. macOS 15+: the calling app needs Local Network permission
  (Apple's `/usr/bin/python3` is let through).
- **SSH**: `ssh root@maschine-plus.local`, PASSWORD sets the root password (shown once). `/ni` is writable and
  survives updates; the SD card is `/run/media/mmcblk0p1`. Log: `journalctl -u maschine`.
- **Custom VSTs**: Linux x86-64 VST2/VST3 from the SD card (glibc 2.35 or older), untested by NI.
- **Custom Resources**: the hardware UI is ~1,200 Lua scripts and images; EXPORT copies them to the SD card,
  edited copies under `Custom/<version>` replace the built-in ones, RELOAD applies them.
- **SDK and developer image**: cross-compile on Linux; a USB-bootable dev image leaves the eMMC alone.

## The MCP server's tools (from NI's skill; 100+ tools)

Conventions: 960 ticks per quarter (our format notes agree), groups/sounds/patterns/scenes/sections 0-based,
drum notes go to each pad's sound at pitch 60, sound and note tools act on the **focused** group and pattern,
nothing is saved until `save_project`.

- Project: `get_project`, `new_project`, `load_project`, `save_project`, `save_project_with_samples`,
  `set_tempo`, transport, `set_loop`.
- Library: `set_browser`, `get_browser`, `load_browser_item`, `load_file` / `load_into_sound` / `import_group`
  **by path** (so MaschineGM `.mxsnd` / `.mxgrp` files on the card can be loaded directly).
- Groups and sounds: `list_groups`, `create_group`, `focus_group`, names and colours, `list_sounds`,
  `set_sound_properties`, `save_group`, `save_sound`.
- Notes: `create_pattern`, `edit_pattern`, `set_pattern` (name, colour, `length_ticks`), `add_notes`,
  `get_notes`, `set_events`, `add_midi_events`, `export_midi`, `export_audio`.
- **Arrangement**: `list_scenes`, `create_scene`, `set_scene` (which pattern each group plays; a group left
  out is removed from the scene), `list_sections`, `create_section`, `set_section`, `edit_section`,
  `get_arranger` / `set_arranger` (Idea Space or Timeline), clips, `set_playhead_position`.
- **Mix**: `create_module`, `add_plugin`, `get_chain`, `get_parameters`, `set_parameter(s)` (Maschine's own
  modules take display values such as "-0.3 dB"), group/sound/**master** routing. Faders are 0..1:
  0.75 = 0 dB, 0.5 ≈ -11.5 dB (read `level_display` back).
- Device: `get_app_info`, `get_hardware_screenshot`, `get_open_dialog` / `press_dialog_button`.

Known limits (NI): `export_audio` renders one pattern of a group or sound, never the arrangement; check each
tool's schema before the first call (our `mplus_mcp.py dump` saves them all).

## What it means for our open items

1. **Arranger chaining (open since 12 Dec).** Sections are now writable: after loading a converted project,
   `create_section` / `set_section` per scene puts the song on the Timeline, so scenes chain. Even better, one
   saved project with N sections tells us the Arranger rows in `.mxprj`, so MIDI2Maschine, Circuit2Maschine,
   EP2Maschine and Move2Maschine can then write the Arranger themselves with no MCP at all.
2. **Clipping / levels (open since 9 Dec).** Our memory note "no master limiter" is only half right: the
   Maschine+ has no *built-in* output limiter, but the master chain takes Maschine's **Limiter** module, and NI's
   demo projects use one on the master most of the time (Transparent, threshold 0 dB, release 1 ms, ceiling
   -0.3 dB; the mix then sits near -17 dBFS RMS, drums/bass groups about -22 dBFS). Over MCP we can add it with
   `create_module` on the master and set it by display values; one saved project then gives its rows for
   Template 4 (the "master limiter idea" in `maschine-status.md`). `export_audio` at group level plus a WAV
   meter lets us **measure** group levels instead of Ian listening (Ian's calibrate-by-measurement rule).
3. **Writing a whole song over MCP** (create groups, load MaschineGM sounds by path, `add_notes`) is possible but
   slow and fragile (1,000s of calls, focus rules). The file writers already work; MCP is best as a
   **finisher**: load the converted `.mxprj`, write sections, add the master Limiter, measure levels, save.
4. Time-signature changes inside a song (open): sections per meter change become possible once the Arranger
   is written; tempo changes stay out.
5. Maschine2MIDI could read the Arranger the same way (decode the rows from an MCP-made project).

## Plan

- **Step A (needs Ian, 5 min):** switch on MCP Server, run `mplus_mcp.py ping` and `dump` on his Mac (steps
  below); the dump tells us every tool's exact arguments.
- **Step B:** `mplus_finish.py` (to write): load a converted project from the card, create one section per
  scene in order, switch the arranger to Timeline, add a master Limiter, save under a new name. Run on Ian's Mac
  (a Remote Control session can run it, since the cloud container can't reach his network).
- **Step C:** diff the saved project against the converter's output to decode Arranger and master-chain rows,
  then teach `c2m-template.mxprj` writers to emit them directly (no MCP needed for site users).

## Ian's steps (Step A)

1. On the Maschine+: SETTINGS > SYSTEM > Button 2 (ADVANCED) > UNLOCK (permanent). Select **MCP Server** with
   the 4-D encoder and switch it ON with Button 5. Keep the Maschine+ on the same Wi-Fi as the Mac.
2. On the Mac, in Terminal (the repo copy of the script is fetched into the Maschine folder):

```
cd ~/Documents/Claude/Maschine && curl -sO https://raw.githubusercontent.com/GuinanNo1/RosettaGM/main/native-instruments/maschine/tools/mplus_mcp.py && /usr/bin/python3 mplus_mcp.py ping
```

3. Then:

```
cd ~/Documents/Claude/Maschine && /usr/bin/python3 mplus_mcp.py dump mplus-tools.json
```

If `ping` fails with a name error, read the IP on the ADVANCED page and put `MASCHINE_MCP=http://<ip>:3019/mcp `
in front of `/usr/bin/python3`.

## Finisher test 1 (17 Dec 2026, Maschine 3.7.3)

`tools/mplus_finish.py` on "M2M Ode 8-bar patterns" (MIDI2Maschine test 8): the project had **no** timeline
sections; 5 sections were created (8 bars = 30720 ticks each, positions 0, 30720, …, auto_length on, named
after the scenes), view switched to Timeline, master chain = one Limiter (slot 0) with Mode Transparent,
Threshold 0.0 dB, Release 1.0 ms, Ceiling -0.3 dB (Limiter parameters: page "Main" = Mode enum Legacy/Transparent,
Threshold -40..0 dB, Release 1..500 ms, Ceiling -40..-0.3 dB; page 2 side-chain). Master fader 0.75 = 0.0 dB.
Saved as "M2M Ode 8-bar patterns MCP.mxprj" beside the original. Tool schemas of this version:
`data/mplus-tools-3.7.3.json` (117 tools). Next: Ian's listen, then diff the saved file against the original
to find the section and master-chain rows.

**Ian (17 Dec, 2:10 PM Hobart): plays clean, no distortion, scenes chain.** Both open items (Arranger, clipping) are
solved on the device by the finisher; next is writing the same rows from the converters.

## Decoding the finisher's save (17 Dec)

Diff of our "M2M Ode 8-bar patterns" against Ian's re-save of the MCP version ("… MCPNE", 1,082 bytes longer):
- Maschine renumbers objects on save, so note rows show many 1-byte id changes; only the name and a few
  3-byte spans change size in the notes.
- The master Limiter is a whole device object just before the scenes: class `NI::MASCHINE::DATA::Limiter`
  (archive offset ~4713560 in that file), its parameter floats, then an embedded NI preset header (UTF-16
  "Maschine", "Maschine 3.0 Library", "Limiter", `\@color`, `\@devicetype`, … `\@verl 1.7.14`).
- Splicing that object into our files by hand would mean renumbering every later object id. **Simpler plan:
  make the template on the device.** Load Ian's "C2M Template 4" on the Maschine+, run the finisher (16
  sections, one per scene with auto length, plus the master Limiter), save, and rebuild `c2m-template.mxprj` +
  `c2m-plan.json` from that save with `tools/make_c2m_plan.py` (offsets are found by the plan, not hard-coded;
  check the two Mix-float offsets EP2Maschine/Move2Maschine patch, 497027 and 502663).
- Open question for that template: how long a section is when its scene is empty (MIDI2Maschine leaves unused
  scene slots empty). `mplus_finish.py --probe-empty` logs it.

## Template 5 (17 Dec 2026): Timeline + Limiter in every Template 4 converter

Made on the device: `mplus_finish.py --all-scenes --load ".../C2M Template 4.mxprj"`, Loop switched on by hand,
`set_loop 0..26880`, saved as "C2M Template 5" (internal name "C2M Template 4 MCP"). `tools/make_c2m_plan.py`
(now also accepts a Maschine re-save: playhead already 0, Note Repeat row already off, Scene 1 selected, a note
row split "01 70 <pos>") + `tools/add_c2m_levels.py` turned it into `data/c2m-template.mxprj` and
`data/c2m-plan.json`. Findings:
- Sections sit after the scenes: per section "01 98 <scene object>", then "00 <len> <len> 00 00 00" (3840 and
  3840 here, even for section 1 whose scene is 32 bars: auto length is worked out on load), then the auto-length
  flags "00 01 01 01 01 00 00 00 01 <n> 01 a3". An empty scene's section lasts 1 bar.
- The loop is two doubles in beats in the project head: begin 0.0, length 28.0 (`plan.loop` = the length's
  offset). `fillProject` sets it to the sum of the sections up to the last scene that plays (an empty scene in
  the middle counts 1 bar: a known limit, as Maschine would shorten that section).
- Maschine's save added classes, so the selected-scene pointer class moved from 0x95 to 0x98 and the pattern
  class is 0x7d; the Limiter is a device object with an embedded NI preset header.
- Hardware test 10: project files `maschinegm/tests/Maschine-test10-timeline-limiter.zip` (MIDI2Maschine Ode in
  8-bar sections, Circuit2Maschine Voodoo People).
- Test 10 (Ian, 17 Dec 4:58 PM Hobart): **M2M Ode timeline plays through, loops back at bar 41, clean.** C2M Voodoo People (Ian): "a massive improvement", song structure good (loops at the end, as meant), far less distortion, but levels still very high and the mix sounds very compressed (the Limiter is working hard); effects need adjusting to taste.

## Levels by measurement (18 Dec 2026)

Tools (run on Ian's Mac, SSH and MCP Server ON on the Maschine+):
- `tools/mplus_levels.py --load "<project on the card>"`: renders every pattern a scene uses with `export_audio`
  (group level) into `RosettaGM-levels/<name>/` on the card (folders made over SSH first: export_audio refuses a
  missing folder), checks the fader once (-6 dB on the fader = 6.0 dB lower render: **renders are post-fader**),
  reloads the project, and copies the WAVs (16-bit, 44.1 kHz) to `~/Documents/Claude/Maschine/levels/<name>/`.
  Claude stages them and sums each scene's groups (shorter patterns tiled) to estimate the mix before the Limiter.
- `tools/mplus_faders.py --load ...`: sets group n's fader to 0.40 + 0.02 n, saves "<name> faders.mxprj", fetches it.
  Found the group fader in Template 5: after each group's `00 01 01 ff 01 ff 01 ff 01 ff 01` row, eight object refs,
  then `00 <f32> <f32>`. `add_c2m_levels.py` writes the offsets as `plan.groups[].fader`; `fillProject` writes them
  when the spec has `fader` (0.75 = 0 dB; 0.489 shows as -12.0 dB).

Results (NI demo target: mix about -17 dBFS RMS, groups about -22):
- MIDI2Maschine Ode (3 groups, MaschineGM sounds): loudest scene -16.9 RMS, peak -0.7. On target, no change.
- Circuit2Maschine Voodoo People (Rhythm samples, faders 0 dB): loudest scene -3.7 RMS, peak +11.1; the drums group
  clipped on its own. Circuit2Maschine 0.6.1 writes every group fader at `GROUP_DB` -13 (shows -12.0 dB): re-measured
  -15.6 RMS, peak -1.0, nothing over the Limiter's -0.3 dB. Ian (18 Dec): "sounds really good"; reverb/delay to taste.
- Not measured yet: EP2Maschine, Move2Maschine (Move2Maschine already uses -13 dB of sound volume), Circuit2Maschine
  on a Tracks pack. Ian is converting songs with each; **the clipped-audio note stays on all pages until he has done
  one of each** (Ian 18 Dec). Then remove it (PR 116's note, five pages).
- Thanks to NI for Maschine+ Lab added to the Maschine overview (Ian's idea).

## Next stage (start a fresh thread from here)

1. **Done for Circuit2Maschine and MIDI2Maschine, see above.** Levels by measurement, not by ear (Ian's rule): with MCP, `export_audio` each group's pattern at group
   level from a converted project, copy the WAVs over SSH (or USB), measure RMS/peak, and set group levels so the
   mix sits near NI's demo figures (drums/bass about -22 dBFS RMS per group, whole mix about -17 dBFS with the
   Limiter barely working). Then bake the gains into the converters (`HEADROOM_DB` in Move2Maschine, group/sound
   volume floats in the plan) and check the Limiter's gain reduction is small.
2. Effects to taste (Ian): Plate Reverb / Beat Delay settings per converter.
3. Measure one EP2Maschine, one Move2Maschine and one Circuit2Maschine Tracks conversion with `mplus_levels.py`;
   give each converter a fader trim if needed; then remove the clipped-audio note (PR 116).
4. MIDI2Maschine Simple mode still uses Template 3 (one long pattern, no Limiter): make it on the device the same
   way, or move Simple onto Template 5 with one section.
5. Later: empty scenes mid-song count 1 bar (set the section's own length); tempo/meter changes per section.
