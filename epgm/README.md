# EP_GM (in progress)

Teenage Engineering EP series support for RosettaGM, starting with the EP-40 Riddim. Part of [RosettaGM](../README.md).

| | What it is | Status |
|---|---|---|
| **Rhythm2EP** | A Circuit Rhythm project to an EP-40 project backup (`.ppak`) with its samples, to upload with the EP sample tool | Command line, v0.1, first hardware test pending |

Format notes: [`docs/ep-file-formats.md`](docs/ep-file-formats.md).

## Rhythm2EP

```sh
node epgm/tools/rhythm2ep.mjs "path/to/pack.circuitrhythmpack"[@project] path/to/ep40-project-backup.ppak [out.ppak] [--slot 900] [--tempo bpm]
node epgm/tests/rhythm2ep_check.mjs "path/to/pack.circuitrhythmpack"[@project] path/to/ep40-project-backup.ppak   # every hit read back
```

The template is any project backup saved from an EP-40 with the EP sample tool; only its settings, scenes and effect files are used as a starting point.

What it does:
- Each (track, sample) pair the song plays becomes a pad, groups A to D in order, 48 at most; extra pairs share a pad with the same sample or are dropped (listed as warnings). Pads with transposed notes play in key mode, the rest one-shot.
- Each Circuit scene the song plays becomes an EP scene with one pattern per group, and the scene order becomes the EP's song mode (99 bars per pattern, 99 scenes and 99 song positions at most).
- Samples go into the `.ppak` at sound slots 900 up (change with `--slot`). **Check those slots are empty in the EP sample tool first**, or the upload may replace sounds already there.
- Timing, swing, pattern chains and micro-steps come from circuitgm's song renderer, as Circuit2MIDI plays them. Not carried over yet: the mixer (levels, pans, sends), effects, track Tune and recorded knob movement.

## Files

| Path | What it is |
|---|---|
| `js/eptar.js` | Tar reader and writer in the EP sample tool's style. |
| `js/epproject.js` | EP-40 pad, pattern, scenes, settings and WAV readers and writers. |
| `js/rhythm2ep.js` | The Circuit Rhythm to EP-40 conversion. |
| `tools/rhythm2ep.mjs` | Command line. |
| `tests/rhythm2ep_check.mjs` | Converts a project and accounts for every hit in the result. |
| `docs/ep-file-formats.md` | Format notes and hardware test results. |

Not affiliated with Teenage Engineering. "EP-40", "EP-133", "K.O. II" and "Riddim" are Teenage Engineering's trademarks.

### Before uploading

- **Sample memory:** the tool prints how much free sample memory the file needs. If the EP runs out mid-upload, the sample tool waits ("awaiting free space on device") or stalls; cancel, delete sounds you don't need, and upload again.
- **Sound slots:** pass `--device` with a full backup (`.pak`) saved from the EP, and samples already on the device keep their slots while new ones go only into free slots from 900 up (a project backup works too, for the sounds it holds). Without it, check that the printed slots are empty: when a slot is taken by a different sound, the sample tool puts the new one in another free slot, which can be a factory slot below 900. Sounds already on the device are not uploaded again.
