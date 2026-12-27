# Site structure: devices by manufacturer (12 Dec 2026)

Handoff for the reorganisation Ian asked for before sharing the site publicly.

## What changed

- **URLs are `/<maker>/<device>/<tool>/`.** The device folders moved (with their
  history) under manufacturer folders:

  | Old | New |
  |---|---|
  | `circuitgm/` | `novation/circuit/` |
  | `movegm/` | `ableton/move/` |
  | `ep_gm/` (and `epgm/`) | `teenage-engineering/ep/` |
  | `maschinegm/` | `native-instruments/maschine/` |
  | `trackergm/` | `polyend/tracker/` |
  | `t8gm/` | `roland/t-8/` |
  | `seqtrakgm/` | `yamaha/seqtrak/` |

  Every old page (including `help.html` pages and `movegm/pack/audition.html`)
  has a generated redirect page that keeps `?query` and `#anchor`, carries the
  target's link-preview (og:) tags and is marked `noindex`.
- **One list:** `data/site.json` holds makers, devices, tools, converter
  formats and the old-to-new folder map. `tools/build_site.py` (replaces
  `tools/menu_converters.py`) builds from it: the menu on every page, the home
  page cards (one card per manufacturer, its devices inside, each with an "All … packs and tools" link to its device page and a link to the manufacturer page; menu maker headings link there too), the Converter
  finder grid, `<maker>/index.html`, placeholder pages for planned devices and
  the redirects. Generated pages say so in a comment at the top.
- Manufacturers are in alphabetical order (Ableton, Akai Professional, M-Vave,
  Native Instruments, Novation, Polyend, Roland, Teenage Engineering, Yamaha).
  No placeholder device at the moment (Akai MPC got its pages on 25 Dec 2026).
- Paths inside scripts, tests, Python tools and docs were rewritten for the new
  depth. Node tests checked after the move: m2t8_check, tracker_format,
  stk_sysex_check, m2r_layout, c2c_macros, ep2midi_check. Every page was loaded
  in Chromium with no console errors or 404s.

## Not covered

- Direct links to downloadable files in the repo (for example
  `circuitgm/rhythmgm/RhythmDrumGM.circuitrhythmpack` or files under
  `movegm/pack/MoveGM/`) can't redirect on GitHub Pages and now 404. Pack pages
  link to the new places; release-asset downloads are unaffected.
- Storage keys (`circuitgm-tracksdeck-*`, `movegm-advanced-*`) are unchanged:
  saved settings carry over.

## Adding things

- **Tool:** add it under `tools` in `data/site.json` (`kind`: pack, converter,
  deck, trim or other; converters need `from`/`to` format ids), then run
  `python3 tools/build_site.py`.
- **Device:** add it under its maker (new maker: a new entry in `makers`, kept
  alphabetical). Use `"placeholder": true` until the device has its own
  folder and `index.html`; then remove the flag (the script never overwrites a
  page that isn't a placeholder). Add a format under `formats` once a converter
  reads or writes it, and a short name under `deviceMenu` for the
  "Make for …" menu heading.
- **Retiring a page:** delete its files and its `tools` entry, and add its address under
  `retired` with the page it should lead to. The script writes the redirect. Remove the entry
  if the address is used again.
- Never move a published page without adding its old folder to `moved`.

## Open questions

- Korg and other new makers: just new entries.
- If the Devices menu grows too long, the menu could list makers only, linking
  to the manufacturer pages.
