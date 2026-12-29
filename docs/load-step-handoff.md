# Load step and help on the tool pages (24 Dec 2026)

Ian asked for the converter and song loading pages to be refined. Layout and wording only: no conversion code changed.

## What it does

`js/loadstep.js` is a script tag at the end of 31 pages (the converters that load a file or a backup folder, CircuitTrim, the SH4dGM
page, t8DECK, and since the second PR of 24 Dec SH4dDECK, s1DECK and s1_2MIDI).

- **Drop anywhere.** A file dropped beside the load box goes to the box that takes its type. Before, the browser left the page.
  On pages with two boxes (MIDI2SH4d: backup and song) the file type decides.
- **Wrong kind of file.** The message says what the file is and links to the pages that take it. The list comes from
  `data/site.json` (`from` / `to`); pages that make the same thing as this one come first. Unknown types and zips go to the page as before.
- **After a load** the box is one line: the file's name and "choose another". The page's script says so with
  `$('#drop').dispatchEvent(new CustomEvent('loaded', { detail: file.name }))`. Without that line the box stays big.
- **Choosing the same file again** loads it again (it did nothing on several pages).
- **Help behind an i button.** Any `<p class="hint tip">` goes behind an i button on the nearest heading above it in its step;
  several share a button. `<p class="lede tip">` in the masthead goes beside the title, tips in a `.basepack` row on that row, and
  the Simple / Advanced notes beside the switch. The button hides when all its text is hidden (Advanced only, for example).
  Keep one short line on the page: the action, or a warning. About 400 characters per tip.

- **Folders and many small files** (s1DECK, s1_2MIDI). `data-drop` on the element round the pickers; the page listens there for a
  `files` event, whose detail is the dropped files with `webkitRelativePath` set, folders opened.
- SH4dDECK asks before another backup replaces unsaved changes, as s1DECK does: a drop anywhere is easy to do by accident.

`js/infotip.js` is the DECKs' i button, moved to the root; `novation/circuit/js/pw/infotip.js` hands it on. TracksDECK and
RhythmDECK don't use `loadstep.js`; both take a pack dropped anywhere and name the other DECK for the other kind of pack.

## iPhone and iPad (29 Dec 2026)

Ian's iPad greyed out `.circuittrackspack` files in TracksDECK. Every iOS browser is WebKit, which turns `accept` into system
file types and drops endings it doesn't know; `.circuittrackspack,.zip` became "zips only". `js/filepick.js` takes such a list off
the input on iOS and keeps it in `data-accept`, which `loadstep.js` reads for its messages. Computers keep the filter. Both DECKs
import it themselves. A new page without `loadstep.js` has to as well. Circuit2m8 and Circuit2MPC never had
a list, so their pages weren't touched. Test: `node tests/filepick_check.cjs` (imitates an iPad; the real picker is Ian's to try).

## A new tool page

Use `<label class="drop" id="drop"><input type="file" accept="..."> ...`, add the script tag, send `loaded` after a good load, and
list the tool in `data/site.json`. A new file type also needs a line in `KINDS` and `NAMES` in `js/loadstep.js`.

## Tests

`node tests/loadstep_check.cjs <folder with test files> [screenshot folder]` with the repo root on port 8765
(`PAGE=roland` runs only matching pages). The file names it looks for are at the top of the script.

## Left as it was

- t8DECK, t82MIDI and MIDI2Aira's backup buttons still need a click. The first two could use `data-drop` as the S-1 pages do.
- The clipped-audio note on the Maschine pages stays until Ian has tried each converter.
