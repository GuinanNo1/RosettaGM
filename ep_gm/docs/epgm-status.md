# EP_GM sound set: status and next steps

Handoff written 4 Dec 2026 (pack version **0.2**). Format notes: [ep-file-formats.md](ep-file-formats.md),
"Multisamples and loops".

## What it is

One EP sound per General MIDI program (bank 0, 128 instruments), made from GeneralUser GS by
S. Christian Collins (licence in `pack/EP_GM/LICENSE-GeneralUser-GS.txt`). Tracks2EP uses them for
MIDI 1 and 2 (0.8); MIDI2EP will use them for every MIDI channel.

- Files: `ep_gm/pack/EP_GM/inst/NNN Name.wav` (about 50 MB in all), listed in
  `ep_gm/data/epgm-manifest.json` (`program`, `name`, `root` 60, `multi`, `file`, `regions`,
  `looped`, `seconds`, `source` preset name). The pages fetch them from the site.
- Each WAV is an EP-40 multisample: mono 16-bit 44.1 kHz, its key ranges one after another, the
  TNGE JSON listing them with GeneralUser GS's own sustain loops (Ian, 4 Dec 2026: go back to the
  SoundFont's loop points rather than RhythmInstGM's single long samples).
- Build: `python3 ep_gm/tools/make_epgm.py GeneralUser-GS.sf2` (numpy, scipy; reads the SoundFont
  with `movegm/tools/sf2.py`). Per preset: the regions that sound at velocity 100, left or mono
  channel, the least attenuated layer per key range, at most 8 ranges; each resampled with its
  tuning baked in so its root is a whole note; looped samples keep attack + loop (short loops,
  such as single waveform cycles, repeated to at least 0.1 s so rounding to whole frames can't
  detune them); one-shots cut at 3 s with a fade; attenuation applied; normalised to -1 dBFS.
  Envelopes, filters and modulators are not carried.
- Check: pitch of every looped region was measured against its root (FFT harmonic match). The
  outliers (Clavinet, Ocarina, Tinkle Bell, Taiko, effects) measure the same in the SoundFont's own
  samples, so they come from the source, not the conversion.

## On other EP models

TE's product page says many EP-1320 sounds are multisamples, and a user-made Medieval set of multisamples with loops in the same layout is said by its maker to play
on the EP-1320, so EP_GM goes to it as it is (unconfirmed: nobody here has one). The EP-133 has none (its OS 2.0.5 sound files have
no `sample.mode`), so for it the writer plays one region (the one nearest the middle of the part's notes), its
loop written out to the part's longest note (8 s at most), and moves the notes to that region's
root. Ian checked (4 Dec 2026): the EP-133 has no sample loops.

## Next steps

1. Done: `EP_GM demo` (`node ep_gm/tests/epgm_demo.mjs out.ppak`: piano run, held strings, organ,
   pad, single-cycle Synth Bass 1) on Ian's EP-40, 4 Dec 2026: "plays perfectly. Sounds very good".
2. Next: Tracks2EP's I Feel Love with MIDI 1/2 on EP_GM.
3. Pack page `ep_gm/pack/` (0.1, 4 Dec 2026; General MIDI Packs menu): lists, previews, single WAVs and a zip of everything, and a starter project (.ppak) builder, the route known to keep the multisamples. Open question for Ian: does a single EP_GM WAV dropped onto a sound slot in TE's EP sample tool keep its key ranges and loops? If yes, say so on the page; if no, the page should steer people to the starter project only.
4. Done in Tracks2EP 0.9: looped synth renders (one-range multisamples) for the EP-40 and EP-1320.
