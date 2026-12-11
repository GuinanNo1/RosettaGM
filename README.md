# RosettaGM
General MIDI as a common language for grooveboxes. Like the Rosetta Stone, every tool here translates through one shared language, General MIDI, so songs and sounds can move between devices that can't read each other's files. Each device gets a General MIDI sound pack and converters to and from MIDI.

**Website: https://guinanno1.github.io/RosettaGM/**

| Device family | Packs and tools | Status |
|---|---|---|
| **CircuitGM**: Novation Circuit Tracks and Circuit Rhythm | TracksGM, RhythmGM, MIDI2Circuit, MIDI2Rhythm, Circuit2MIDI, TracksDECK, CircuitTrim: see [`circuitgm/README.md`](circuitgm/README.md) | Ready / alpha |
| **MoveGM**: Ableton Move | MoveGM sound pack, MIDI2Move and Circuit2Move converters: see [`movegm/README.md`](movegm/README.md) | For testing |
| **EP_GM**: Teenage Engineering EP-40 Riddim (EP-133 later) | Rhythm2EP (Circuit Rhythm to EP-40, web page and command line): see [`ep_gm/README.md`](ep_gm/README.md) | For testing |
| **MaschineGM**: Native Instruments Maschine (Maschine 2, Maschine+, Mk3) | Maschine2MIDI (Maschine 2 project to General MIDI file): see [`maschinegm/README.md`](maschinegm/README.md) | For testing |
| **TrackerGM**: Polyend Tracker, Tracker+ and Tracker Mini (Community Edition firmware) | File-format reader and writer; GM pack and converters planned: see [`trackergm/README.md`](trackergm/README.md) | In development |
| **T8GM**: Roland T-8 (AIRA Compact) | MIDI2T8 (MIDI file -> T-8 patterns): see [`t8gm/README.md`](t8gm/README.md) | For testing |
| **SeqtrakGM**: Yamaha SEQTRAK | SEQTRAK Probe (read-only report and log from a connected SEQTRAK): see [`seqtrakgm/README.md`](seqtrakgm/README.md) | Early research |

RosettaGM grew out of the CircuitGM repository (21 Nov 2026) and keeps its full history. The old CircuitGM addresses redirect to their new places under `circuitgm/`.

## Hosting on GitHub Pages

The site is static (HTML, CSS and JavaScript modules), with no build step. In **Settings → Pages**, set **Source** to *Deploy from a branch*, choose `main` and the `/ (root)` folder, then **Save**. After a minute or two it is live at `https://guinanno1.github.io/RosettaGM/`.

## Running it on your own computer

Browsers block JavaScript modules and file loading when a page is opened straight from disk, so serve the folder instead:

```sh
cd RosettaGM
python3 -m http.server 8765
```

Then open <http://localhost:8765/>.

## Layout

Each device family has its own folder with its pages, code, data, docs and tests. Only what every family uses sits at the top.

| Path | What it is |
|---|---|
| `index.html` | The RosettaGM home page (all device families). |
| `css/app.css`, `favicon.svg` (with `favicon.ico`, the PNG icons and `site.webmanifest`) | Styles shared by every page, including the site menu, and the site icons. |
| `img/brand/` | RosettaGM logos, each with a dark-mode version: mark (the stone), horizontal (stone beside the text), stacked (text on the stone), vertical (stone above the text); SVG, text set in Montserrat Bold (OFL) as outlines. `rosetta-gm-stone.svg` is the crack-free mark used in the menu and favicons. |
| `circuitgm/` | CircuitGM: Novation Circuit Tracks and Circuit Rhythm packs and tools ([README](circuitgm/README.md)). |
| `movegm/` | MoveGM: Ableton Move sound pack, MIDI2Move and Circuit2Move ([README](movegm/README.md)). |
| `ep_gm/` | EP_GM: Teenage Engineering EP series format notes and Rhythm2EP ([README](ep_gm/README.md)). |
| `maschinegm/` | MaschineGM: Maschine project format notes and Maschine2MIDI ([README](maschinegm/README.md)). |
| `trackergm/` | TrackerGM: Polyend Tracker file formats, reader and writer ([README](trackergm/README.md)). |
| `t8gm/` | T8GM: Roland T-8 pattern files and MIDI2T8 ([README](t8gm/README.md)). |
| `seqtrakgm/` | SeqtrakGM: Yamaha SEQTRAK research and the read-only SEQTRAK Probe ([README](seqtrakgm/README.md)). |

A new groovebox gets its own `<device>gm/` folder with an `index.html` overview, and an entry in the menu's Devices group on every page.

## Credits and licences

- **Samples:** [GeneralUser GS](https://github.com/mrbumpy409/GeneralUser-GS) by S. Christian Collins; each family's README says where they are used and where the licence is kept.
- **Circuit project-format code and research:** [circuit-tracks-tools](https://github.com/namirsab/circuit-tracks-tools) by Namir Sayed-Ahmad Baraza (MIT) and [ncstool](https://github.com/Ondrysak/ncstool).
- **Other code:** this repository's licence (MPL-2.0, see `LICENSE`).
- Not affiliated with Novation, Focusrite or Ableton. "Circuit Tracks", "Circuit Rhythm" and "Components" are trademarks of Focusrite; "Move" and "Live" of Ableton; "EP-40" and "EP-133" of Teenage Engineering.
