# RosettaGM
General MIDI as a common language for grooveboxes. Like the Rosetta Stone, every tool here translates through one shared language, General MIDI, so songs and sounds can move between devices that can't read each other's files. Each device gets a General MIDI sound pack and converters to and from MIDI.

**Website: https://guinanno1.github.io/RosettaGM/**

| Device family | Packs and tools | Status |
|---|---|---|
| **CircuitGM**: Novation Circuit Tracks and Circuit Rhythm | TracksGM and RhythmGM packs; MIDI2Circuit, MIDI2Rhythm, Circuit2MIDI, Circuit2Circuit; TracksDECK, RhythmDECK; CircuitTrim: see [`novation/circuit/README.md`](novation/circuit/README.md) | Ready / for testing |
| **MoveGM**: Ableton Move | MoveGM pack; MIDI2Move, Circuit2Move, EP2Move: see [`ableton/move/README.md`](ableton/move/README.md) | For testing |
| **EP_GM**: Teenage Engineering EP-40, EP-133 and EP-1320 (tested on an EP-40) | EP_GM pack; MIDI2EP, Rhythm2EP, Tracks2EP, EP2EP, EP2MIDI: see [`teenage-engineering/ep/README.md`](teenage-engineering/ep/README.md) | For testing |
| **MaschineGM**: Native Instruments Maschine and Maschine+ | MaschineGM pack; Maschine2MIDI, MIDI2Maschine, Circuit2Maschine, EP2Maschine, Move2Maschine: see [`native-instruments/maschine/README.md`](native-instruments/maschine/README.md) | For testing |
| **SH4dGM**: Roland SH-4d | SH4dGM tones; MIDI2SH4d, Circuit2SH4d, Move2SH4d, SH4d2MIDI; SH4dDECK: see [`roland/sh-4d/docs/sh4d-handoff.md`](roland/sh-4d/docs/sh4d-handoff.md) | For testing |
| **Roland AIRA Compact**: T-8 and S-1 | MIDI2Aira (both machines); AiraDECK; s1DECK, s1_2MIDI; t8DECK, t82MIDI: see [`roland/aira/docs/aira-status.md`](roland/aira/docs/aira-status.md) and [`roland/t-8/README.md`](roland/t-8/README.md) | For testing |
| **SeqtrakGM**: Yamaha SEQTRAK | SEQTRAK Probe, Seqtrak2MIDI; MIDI2Seqtrak, Tracks2Seqtrak (drafts): see [`yamaha/seqtrak/README.md`](yamaha/seqtrak/README.md) | Early research |
| **M-Vave FM-1** with the MiniTraxFM firmware | MiniTraxGM sounds, MIDI2MiniTrax, Circuit2MiniTrax: see the handoffs in [`m-vave/fm-1/docs/`](m-vave/fm-1/docs/) | For testing |
| **TrackerGM**: Polyend Tracker, Tracker+ and Tracker Mini (Community Edition firmware) | TrackerGM pack; MIDI2Tracker: see [`polyend/tracker/README.md`](polyend/tracker/README.md) | Experimental, not yet tried on a Tracker |
| **MPC_GM**: Akai MPC (MPC 3) and MPC Sample | MPC_GM pack; MIDI2MPC, Circuit2MPC, EP2MPC, Move2MPC: see [`akai/mpc/README.md`](akai/mpc/README.md) | Experimental: projects play in MPC 3 Beats; not yet tried on an MPC |
| **m8_GM**: Dirtywave M8 | m8_GM pack; MIDI2m8, Circuit2m8, Move2m8, Tracker2m8 and EP2m8 (both ways): see [`dirtywave/m8/README.md`](dirtywave/m8/README.md) | Experimental, tried in the M8 app, not on an M8 |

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
| `ableton/move/` | MoveGM: Ableton Move sound pack and converters ([README](ableton/move/README.md)). |
| `teenage-engineering/ep/` | EP_GM: Teenage Engineering EP series sound set, converters and format notes ([README](teenage-engineering/ep/README.md)). |
| `native-instruments/maschine/` | MaschineGM: Maschine sound pack, converters and project format notes ([README](native-instruments/maschine/README.md)). |
| `polyend/tracker/` | TrackerGM: Polyend Tracker file formats, reader and writer ([README](polyend/tracker/README.md)). |
| `akai/mpc/` | MPC_GM: Akai MPC programs, project writer and converters ([README](akai/mpc/README.md)). |
| `dirtywave/m8/` | m8_GM: Dirtywave M8 instruments, song writer and converters ([README](dirtywave/m8/README.md)). |
| `roland/t-8/` | T8GM: Roland T-8 pattern files, t8DECK and t82MIDI ([README](roland/t-8/README.md)). |
| `roland/aira/` | Roland AIRA Compact: MIDI2Aira (T-8 and S-1), AiraDECK, s1DECK, s1_2MIDI. |
| `roland/sh-4d/` | SH4dGM: Roland SH-4d tones, converters and SH4dDECK. |
| `m-vave/fm-1/` | M-Vave FM-1 with MiniTraxFM: sounds and converters. |
| `yamaha/seqtrak/` | SeqtrakGM: Yamaha SEQTRAK Probe and live USB tools ([README](yamaha/seqtrak/README.md)). |

Device folders sit under their manufacturer (`<maker>/<device>/`). The menus, home page cards, Converter finder grid, manufacturer pages and redirects from the old addresses are all generated from one list, [`data/site.json`](data/site.json): edit it and run `python3 tools/build_site.py` from the repo root. A new groovebox is one entry there plus its own folder. See [`docs/site-structure.md`](docs/site-structure.md).

## Credits and licences

- **Samples:** [GeneralUser GS](https://github.com/mrbumpy409/GeneralUser-GS) by S. Christian Collins; each family's README says where they are used and where the licence is kept.
- **Circuit project-format code and research:** [circuit-tracks-tools](https://github.com/namirsab/circuit-tracks-tools) by Namir Sayed-Ahmad Baraza (MIT) and [ncstool](https://github.com/Ondrysak/ncstool).
- **Other code:** this repository's licence (MPL-2.0, see `LICENSE`).
- Not affiliated with any of the manufacturers named here. "Circuit Tracks", "Circuit Rhythm" and "Components" are trademarks of Focusrite; "Move" and "Live" of Ableton; "EP-40" and "EP-133" of Teenage Engineering; other product names are trademarks of their owners.
