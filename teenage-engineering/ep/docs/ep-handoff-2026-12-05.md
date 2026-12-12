# EP series handoff, 5 Dec 2026

Where the Teenage Engineering EP work stands at the end of 5 Dec 2026. Everything below is merged to
`main` and live on the site. The previous handoff is [ep-handoff-2026-12-04.md](ep-handoff-2026-12-04.md).

**Next:** Ian has parked the EP work and is moving on to testing MIDI2Move on an Ableton Move.
When the EP work comes back, start with the open items below.

## What's live

| Tool | Version | State | Handoff |
|---|---|---|---|
| EP2MIDI | 0.3 | New on 5 Dec. Ian tested 0.1 on his own EP-40 project | [ep2midi-status.md](ep2midi-status.md) |
| EP_GM sound set | 0.5 | Ian, 5 Dec: "Much, much, much better!" | [epgm-status.md](epgm-status.md) |
| EP_GM pack page | 0.4 | Full backup with nine empty projects | [epgm-status.md](epgm-status.md) |
| MIDI2EP | 0.3 | Verified on Ian's EP-40 (0.2); 0.3 adds the pad map PDF | [midi2ep-status.md](midi2ep-status.md) |
| Rhythm2EP | 0.23 | Verified on Ian's EP-40 | [rhythm2ep-status.md](rhythm2ep-status.md) |
| Tracks2EP | 0.12 | Verified on Ian's EP-40 | [tracks2ep-status.md](tracks2ep-status.md) |
| EP2EP | 0.2 | EP-133 to EP-40 tested; other directions experimental | [ep2ep-status.md](ep2ep-status.md) |

Version history for each tool is in [versions.md](versions.md).

## What was done on 5 Dec 2026

### EP2MIDI (PRs 23, 24, 25)

- **What it does:** turns an EP project backup (`.ppak`) into a Standard MIDI File.
  - Page: `ep2midi/`.
  - Code: `js/ep2midi.js`.
  - Command line: `tools/ep2midi.mjs`.
  - Check: `tests/ep2midi_check.mjs`.
- **Design (Ian's answers):**
  - **Song shape:** song mode comes out as one linear song with a marker at each scene. Ian chose this. A
    menu also offers each scene once.
  - **Tracks:** each pitched pad gets its own track and channel, and each group's drum pads share a
    drum track on channel 10. Ian hasn't commented on this.
  - **Samples:** an optional zip holds the MIDI file, the WAVs and a track list. Ian hasn't commented
    on this either.
- **Round trip:** a test song goes through MIDI2EP and then EP2MIDI, and every note comes back
  unchanged.
- **Ian's own EP-40 project ("Big Fun", 0.1):** "a good MIDI approximation of the song". That led to:
  - **0.2:** a pad-by-pad GM picker.
  - **0.3:** after Ian's notes:
    - a Simple/Advanced switch, with the picker in Advanced only;
    - a ▶ that plays each pad's part on its EP sample;
    - a ▶ that plays the same part on the chosen GM sound from the EP_GM set;
    - a note explaining how to use the zipped samples.
- **Not yet confirmed:** Ian hasn't said how 0.3's previews sound.

### EP_GM sound set 0.3 to 0.5 and the full backup (PRs 22, 26, 27)

- **Sound set history:**
  - **0.3:** decays baked in.
  - **0.4:** every key range rendered through FluidSynth from GeneralUser GS.
  - **0.5:** rendered at full velocity, key ranges centred on their roots, and longer crossfaded
    loops. About 109 MB of the EP-40's 128 MB.
  - Details are in [epgm-status.md](epgm-status.md).
- **Full EP-40 backup:**
  - **Sound slots:** 001-128 are the GM programs and 129-256 the eight kits.
  - **Projects on the site:** Ian removed the nine example projects on 5 Dec, so the pack page now
    builds the backup with nine empty projects. Ian chose to keep songs off the site.
  - **Ian's private copy:** `teenage-engineering/ep/EP_GM full backup EP-40.pak` in the project files, with its pad map
    PDF:
    - P01 is Clair de Lune and P02 is Wii Shop, both his own MIDI2EP projects;
    - the other projects are empty;
    - built with `node teenage-engineering/ep/tools/make_epgm_backup.mjs out.pak --ppak "file.ppak::Name"`.
  - **Next version:** Ian will supply new projects.
- **Privacy:** the GIO-1 songs and Wii Shop are never public. Don't commit them or put them on the
  site.

## Multisamples don't come back from the EP (5 Dec 2026)

Ian backed up his EP-40's sounds with EP PatchStudio after restoring the EP_GM full backup, and it
warned:

> Teenage Engineering's EP-40 firmware (2.5.1) doesn't send multisample zones back over USB, so slots
> 1, 2, 3, 4, 5 and 122 more are saved with their audio and settings but not their zones. Restoring
> them would bring back each one as a single sample, not its zones. Keep the original multisample
> files as well.

What this means:
- **Masters:** a sound backup taken from the EP holds EP_GM's audio but not its key ranges or loops.
  The masters are the original files, `pack/EP_GM/` and the full backup `.pak`, and the pack page can
  always rebuild them.
- **Pack page warning:** add a line saying this, beside the full backup, when EP work resumes.
- **Not yet checked:**
  - whether TE's own EP sample tool loses the zones the same way (PatchStudio's message names the
    firmware, so it probably does);
  - what PatchStudio's multisample "repair" function does. Try it on one EP_GM sound and compare the
    WAV's TNGE regions with the original.
- **EP2MIDI is unaffected:** it recognises EP_GM sounds by name or slot, not by their zones. EP2EP
  and the writers send the original files, so they're unaffected too.

## Open items

- **EP2MIDI:**
  - Ian to try 0.3's previews and picker.
  - The track layout and the zip are still to be confirmed.
  - Recorded fader and knob movements are left out.
- **Multisample zones:** the pack page warning and the PatchStudio "repair" test (see above).
- **EP_GM 0.5:** layered and chorused pads (093, 095) still move a little at the loop point (see
  epgm-status.md). The 0.5 full backup hasn't been listened to from end to end.
- **Full backup:** the new projects Ian will supply, which also need pad maps.
- **MIDI2EP:**
  - Are 8-bar scenes a good size to edit? Ian hasn't said.
  - Tempos above the EP's range are written as they are.
- **Rhythm2EP:** does a group level or group filter show on the EP's fader and change the sound?
  Not heard yet.
- **Tracks2EP:** synth pitch with a scale root other than C, and synth release on pads.
- **EP-133 and EP-1320 output:** untested, because Ian owns an EP-40 only.
