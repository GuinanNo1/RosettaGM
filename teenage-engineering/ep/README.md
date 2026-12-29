# EP_GM

Teenage Engineering EP series support for RosettaGM, starting with the EP-40 Riddim. Part of [RosettaGM](../../README.md).

| | What it is | Status |
|---|---|---|
| **Rhythm2EP** | A Circuit Rhythm project to an EP-40 project backup (`.ppak`) with its samples, to upload with the EP sample tool (Save for EP-133 / EP-1320: experimental) | For testing, v0.23.1: web page [`rhythm2ep/`](rhythm2ep/) and command line |
| **Tracks2EP** | A Circuit Tracks project to an EP-40 project backup, with Synth 1 and 2 rendered to samples in the browser | Experimental, v0.12.3: web page [`tracks2ep/`](tracks2ep/); handoff [`docs/tracks2ep-status.md`](docs/tracks2ep-status.md) |
| **MIDI2EP** | A MIDI file to an EP project backup, played by the EP_GM sounds | Experimental, v0.6: web page [`midi2ep/`](midi2ep/); handoff [`docs/midi2ep-status.md`](docs/midi2ep-status.md) |
| **EP_GM pack** | 128 GM instruments as EP-40 multisamples with loops, 8 drum kits, a full backup and a custom project builder | For testing, sound set v0.5: web page [`pack/`](pack/); handoff [`docs/epgm-status.md`](docs/epgm-status.md) |
| **EP2MIDI** | An EP project backup to a General MIDI file (song mode as one song, EP_GM sounds back to their GM programs and drum notes), optionally zipped with its samples | Experimental, v0.3.1: web page [`ep2midi/`](ep2midi/) and `tools/ep2midi.mjs`; handoff [`docs/ep2midi-status.md`](docs/ep2midi-status.md) |
| **EP2EP** | An EP-133, EP-1320 or EP-40 project backup saved for another EP model (EP-133 to EP-40 confirmed on hardware; the rest experimental) | Experimental, v0.2.1: web page [`ep2ep/`](ep2ep/) and `tools/ep2ep.mjs` |
| **EP2m8** | An EP project to a Dirtywave M8 song, or an M8 song to an EP project | Experimental, v0.1: web page [`../../dirtywave/m8/ep2m8/`](../../dirtywave/m8/ep2m8/); handoff [`ep2m8-handoff.md`](../../dirtywave/m8/docs/ep2m8-handoff.md) |

Format notes: [`docs/ep-file-formats.md`](docs/ep-file-formats.md). Latest handoff for the family: [`docs/ep-handoff-2026-12-05.md`](docs/ep-handoff-2026-12-05.md); Rhythm2EP: [`docs/rhythm2ep-status.md`](docs/rhythm2ep-status.md). Versions: [`docs/versions.md`](docs/versions.md).

## Rhythm2EP

The page (`teenage-engineering/ep/rhythm2ep/`, served from the repo root) and the command line share `js/rhythm2ep.js`.

```sh
node teenage-engineering/ep/tools/rhythm2ep.mjs "path/to/pack.circuitrhythmpack"[@project] path/to/ep40-project-backup.ppak [out.ppak] \
  [--slot 900] [--tempo bpm] [--fx reverb|delay|none] [--groups AABBCCDD] [--no-pan] [--device backup.pak ...]
node teenage-engineering/ep/tests/rhythm2ep_check.mjs "path/to/pack.circuitrhythmpack"[@project] path/to/ep40-project-backup.ppak   # every hit, effect, send and pan read back
```

The command line takes any EP-40 project backup as its template (settings, scenes and effect files only); the page uses `data/ep40-template.json`. The layout (pads, groups, FX, pan, scenes) is described at the top of `js/epwriter.js` and in the status doc.

## Files

| Path | What it is |
|---|---|
| `js/epwriter.js` | The EP writer: a source-neutral song (tracks, sounds, hits, sections) to an EP `.ppak`. Shared by every converter to the EP. |
| `js/epmodels.js` | The models a backup can be saved for (EP-40, EP-133, EP-1320): meta.json and pad length. |
| `js/ep2midi.js`, `js/e2m/app.js`, `ep2midi/` | EP2MIDI: an EP project backup to a MIDI file (and the page). |
| `js/ep2ep.js` | An EP project backup moved to another model (samples to slots 900+). |
| `js/sources/rhythm.js` | Circuit Rhythm project to the writer's song model. |
| `js/sources/tracks.js`, `js/tracks2ep.js` | Circuit Tracks project to the song model (synth renders planned here, rendered by `novation/circuit/js/c2c/render.js`). |
| `js/r2e/app.js`, `rhythm2ep/`, `tracks2ep/`, `css/r2e.css` | The Rhythm2EP and Tracks2EP pages (one script; `<body data-source>` picks the source). |
| `data/ep40-template.json` | Built-in EP-40 project template (settings, scenes, effect files). |
| `js/eptar.js` | Tar reader and writer in the EP sample tool's style. |
| `js/epproject.js` | EP-40 pad, pattern, scenes, settings and WAV readers and writers. |
| `js/rhythm2ep.js` | The Circuit Rhythm to EP-40 conversion. |
| `tools/rhythm2ep.mjs` | Command line. |
| `tests/rhythm2ep_check.mjs` | Converts a project and accounts for every hit in the result. |
| `tests/tracks2ep_check.mjs` | The same for a Circuit Tracks project (synths as test tones). |
| `docs/ep-file-formats.md` | Format notes and hardware test results. |

Not affiliated with Teenage Engineering. "EP-40", "EP-133", "K.O. II" and "Riddim" are Teenage Engineering's trademarks.

### Before uploading

- **Sample memory:** the tool prints how much free sample memory the file needs. If the EP runs out mid-upload, the sample tool waits ("awaiting free space on device") or stalls; cancel, delete sounds you don't need, and upload again.
- **Sound slots:** pass `--device` with a full backup (`.pak`) saved from the EP, and samples already on the device keep their slots while new ones go only into free slots from 900 up (a project backup works too, for the sounds it holds). Without it, check that the printed slots are empty: when a slot is taken by a different sound, the sample tool puts the new one in another free slot, which can be a factory slot below 900. Sounds already on the device are not uploaded again.
