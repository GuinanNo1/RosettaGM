# Recording SH-4d tone previews (13 Dec 2026)

`roland/sh-4d/tools/record_sh4d_tones.py` records a short preview of every preset tone (920, from
`data/sh4d-tones.json`) and every preset kit (49) on Ian's SH-4d, for ▶ buttons in SH4dDECK,
MIDI2SH4d and the SH4dGM page. Runs on the Mac with the SH-4d on USB (class-compliant MIDI + audio).

## What it records

- Tones on Part 1: Bank Select MSB 88 / LSB, Program Change, then one note held 1.6 s at velocity 100
  (C2 for Synth Bass, a C-E-G triad for Pad/Str, PolyKey and Brass, C4 otherwise), plus up to 2.2 s
  of release. Files `tones/t-<LSB>-<PC>.m4a`.
- Kits on Part R: MSB 86 LSB 64 PC, a one-bar groove at 110 BPM (`kits/kit-<PC>.m4a`) and one hit per
  instrument, notes 35-62 (`kits/<PC>/<note>.m4a`).
- Each take: 0.25 s pre-roll (if it's already loud, the tone is flagged `noisy`: hiss or drone, like
  NothinButTheRain), trimmed at the end of the release, levelled to about -20 dBFS RMS with peaks under
  -1 dBFS, short fades, mono unless the left and right channels really differ, AAC 56 kbps (mono) or 80 kbps
  (stereo) with macOS `afconvert`. 16-bit WAV masters are kept in `wav/` (local only).
- `index.json` (for the site): `{"base": "", "tones": {"88.LSB.PC": path, "86.64.PC": kit groove},
  "hits": {"86.64.PC.NOTE": path}}`, paths relative to it. `previews.json` has per-file details.
- Resumable: run it again and it skips what's done. At the end or on Ctrl-C it sends All Notes Off
  and puts Part 1 back on "Brilliant", so no hissing tone is left on.

## Steps for Ian

1. **Install** (once, in Terminal):
   `xcode-select --install` (only if `python3 --version` asks for it), then
   `python3 -m venv ~/sh4d-rec && ~/sh4d-rec/bin/pip install mido python-rtmidi sounddevice numpy`
2. **SH-4d settings** (MENU > SYSTEM, MIDI page): Part 1 Ch = 1, Part R Ch = 10, Ctrl Ch = OFF (or 16),
   Rx PC = ON, Rx Bank = ON, USB Driver = GENERIC. Leave USB Out Lev as it is.
3. **Pattern**: pick an empty pattern (no notes), stopped. Don't save it afterwards; the recording
   only changes the current pattern's tones in memory.
4. **Mac**: plug the SH-4d in by USB. If macOS asks whether Terminal may use the microphone, allow it
   (System Settings > Privacy & Security > Microphone > Terminal).
   Recording through a mixer instead of the SH-4d's own USB audio: add `--audio <name> --inputs <ch>`
   to every command below. Ian's rig: SH-4d into a Behringer Flow 8 on channels 5+6 at 0 dB, so
   `--audio Flow --inputs 5,6`. The script levels each file itself, so the gain only has to stay
   clear of clipping (takes that hit 0 dBFS are flagged `clipped`).
5. **Check devices**: `~/sh4d-rec/bin/python ~/Documents/Claude/Roland/SH-4D/recording/record_sh4d_tones.py --list`
   (the SH-4d should be under MIDI, and the SH-4d or Flow 8 under audio).
6. **Test run**: same command with `--test` (3 tones + 1 kit, under a minute). Listen to the files in
   `~/Documents/Claude/Roland/SH-4D/previews/`. Distorted or `clipped`: lower the gain (USB Out Lev, or the mixer channel) and rerun
   with `--test --redo`.
7. **Full run**: same command with no options. About 1 h 45 min (tones ~70 min, kit grooves ~4 min,
   kit hits ~30 min); `--no-hits` skips the hits. Don't touch the SH-4d while it runs. Ctrl-C stops;
   the same command carries on.
8. Tell Claude when it's done: the `previews/` folder (without `wav/`) goes into the repo as
   `roland/sh-4d/audio/tones/` (about 25-30 MB).

The script reads `../data/sh4d-tones.json`, or `sh4d-tones.json` beside it (the copy in
`~/Documents/Claude/Roland/SH-4D/recording/` has both files).

## Untested

Written without the hardware: device names, the SH-4d's USB audio rate and channel count, and the
levels are unchecked until the first `--test` run. `--fake` (hidden) runs the pipeline with a sine
in place of the SH-4d.

## First full run (13 Dec 2026)

USB Out Lev 100 (higher clipped the kits; the Volume knob doesn't change USB). All 920 tones and 49
kit grooves came out clean. Hits: note 61 is empty in 40 kits (silent, left out of the index); 9 hits
were flagged noisy because the previous cymbal was still ringing (hits now start with All Sound Off),
and 3 clipped. `--flagged` re-records noisy/clipped takes and adds the new notes 35 and 62 (~3 min).

## In the repo (13 Dec 2026)

`roland/sh-4d/audio/tones/`: index.json (969 tones + kit grooves, 1,285 kit hits), tones/, kits/,
previews.json (23 MB). After `--flagged`, 3 hits still clip (Club Floor 53, Machine 48, Thumper 57) at any
USB level: the sounds peak at full scale inside the SH-4d; the files are levelled below -1 dBFS. Thumper 58
has a drone. To update: rerun the script, zip `previews/` without `wav/`, replace this folder.
