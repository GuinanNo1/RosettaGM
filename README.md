# RosettaGM
General MIDI as a common language for grooveboxes. Like the Rosetta Stone, every tool here translates through one shared language, General MIDI, so songs and sounds can move between devices that can't read each other's files. Each device gets a General MIDI sound pack and converters to and from MIDI.

**Website: https://guinanno1.github.io/RosettaGM/**

| Device family | Packs and tools | Status |
|---|---|---|
| **CircuitGM**: Novation Circuit Tracks and Circuit Rhythm | TracksGM, RhythmGM, MIDI2Circuit, MIDI2Rhythm, Circuit2MIDI, TracksDECK, CircuitTrim: see [`novation/circuit/README.md`](novation/circuit/README.md) | Ready / alpha |
| **MoveGM**: Ableton Move | MoveGM sound pack, MIDI2Move and Circuit2Move converters: see [`ableton/move/README.md`](ableton/move/README.md) | For testing |
| **EP_GM**: Teenage Engineering EP-40 Riddim (EP-133 later) | Rhythm2EP (Circuit Rhythm to EP-40, web page and command line): see [`teenage-engineering/ep/README.md`](teenage-engineering/ep/README.md) | For testing |
| **MaschineGM**: Native Instruments Maschine (Maschine 2, Maschine+, Mk3) | Maschine2MIDI (Maschine 2 project to General MIDI file): see [`native-instruments/maschine/README.md`](native-instruments/maschine/README.md) | For testing |
| **TrackerGM**: Polyend Tracker, Tracker+ and Tracker Mini (Community Edition firmware) | File-format reader and writer; GM pack and converters planned: see [`polyend/tracker/README.md`](polyend/tracker/README.md) | In development |
| **T8GM**: Roland T-8 (AIRA Compact) | MIDI2T8 (MIDI file -> T-8 patterns): see [`roland/t-8/README.md`](roland/t-8/README.md) | For testing |
| **SeqtrakGM**: Yamaha SEQTRAK | SEQTRAK Probe (read-only report and log from a connected SEQTRAK): see [`yamaha/seqtrak/README.md`](yamaha/seqtrak/README.md) | Early research |

RosettaGM grew out of the CircuitGM repository (21 Nov 2026) and keeps its full history. The old CircuitGM addresses redirect to their new places under `novation/circuit/`.

## Hosting on GitHub Pages

The site is static (HTML, CSS and JavaScript modules). Generated parts are committed, so GitHub Pages needs no build step. In **Settings → Pages**, set **Source** to *Deploy from a branch*, choose `main` and the `/ (root)` folder, then **Save**. After a minute or two it is live at `https://guinanno1.github.io/RosettaGM/`.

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
| `index.html` | The RosettaGM home page (devices by manufacturer). |
| `data/site.json`, `tools/build_site.py` | The list of manufacturers, devices and tools, and the script that builds menus, home cards, the Converter finder, manufacturer pages and redirects from it. |
| `converters/` | The Converter finder. |
| `css/app.css`, `favicon.svg` (with `favicon.ico`, the PNG icons and `site.webmanifest`) | Styles shared by every page, including the site menu, and the site icons. |
| `img/brand/` | RosettaGM logos, each with a dark-mode version: mark (the stone), horizontal (stone beside the text), stacked (text on the stone), vertical (stone above the text); SVG, text set in Montserrat Bold (OFL) as outlines. `rosetta-gm-stone.svg` is the crack-free mark used in the menu and favicons. |
| `novation/circuit/` | CircuitGM: Novation Circuit Tracks and Circuit Rhythm packs and tools ([README](novation/circuit/README.md)). |
| `ableton/move/` | MoveGM: Ableton Move sound pack, MIDI2Move and Circuit2Move ([README](ableton/move/README.md)). |
| `teenage-engineering/ep/` | EP_GM: Teenage Engineering EP series format notes and Rhythm2EP ([README](teenage-engineering/ep/README.md)). |
| `native-instruments/maschine/` | MaschineGM: Maschine project format notes and Maschine2MIDI ([README](native-instruments/maschine/README.md)). |
| `polyend/tracker/` | TrackerGM: Polyend Tracker file formats, reader and writer ([README](polyend/tracker/README.md)). |
| `roland/t-8/` | T8GM: Roland T-8 pattern files and MIDI2T8 ([README](roland/t-8/README.md)). |
| `yamaha/seqtrak/` | SeqtrakGM: Yamaha SEQTRAK research and the read-only SEQTRAK Probe ([README](yamaha/seqtrak/README.md)). |

Device folders sit under their manufacturer (`<maker>/<device>/`). The menus, home page cards, Converter finder grid, manufacturer pages and redirects from the old addresses are all generated from one list, [`data/site.json`](data/site.json): edit it and run `python3 tools/build_site.py` from the repo root. A new groovebox is one entry there plus its own folder. See [`docs/site-structure.md`](docs/site-structure.md).

## Credits and licences

- **Samples:** [GeneralUser GS](https://github.com/mrbumpy409/GeneralUser-GS) by S. Christian Collins; each family's README says where they are used and where the licence is kept.
- **Circuit project-format code and research:** [circuit-tracks-tools](https://github.com/namirsab/circuit-tracks-tools) by Namir Sayed-Ahmad Baraza (MIT) and [ncstool](https://github.com/Ondrysak/ncstool).
- **Other code:** this repository's licence (MPL-2.0, see `LICENSE`).
- Not affiliated with Novation, Focusrite or Ableton. "Circuit Tracks", "Circuit Rhythm" and "Components" are trademarks of Focusrite; "Move" and "Live" of Ableton; "EP-40" and "EP-133" of Teenage Engineering.
