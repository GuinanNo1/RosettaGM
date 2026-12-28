// File inputs on iPhone and iPad, 29 Dec 2026. Every browser there (Chrome too) is WebKit, which turns an
// input's accept list into system file types and drops the endings iOS has no type for (.circuittrackspack,
// .ppak, .m8s, …). With ".circuittrackspack,.zip" only zips were left and the packs were greyed out.
// (With no known ending at all, WebKit offers every file.)
// So on iOS a list with such an ending is taken off the input, and the picker offers every file; the
// pages say what is wrong with one they can't read. The list stays in data-accept: read it with acceptOf().
// Computers keep the filter. loadstep.js imports this; a page without loadstep.js has to import it itself.
const KNOWN = new Set(['zip', 'mid', 'wav', 'aif', 'aiff', 'mp3', 'm4a', 'flac', 'ogg']);
// An iPad asking for desktop sites says it is a Mac, but no Mac has a touch screen.
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

export const extsOf = (accept) => (accept.toLowerCase().match(/\.[a-z0-9]+/g) ?? []).map((e) => e.slice(1));
export const acceptOf = (input) => input.dataset.accept ?? input.accept;

if (ios) {
  for (const input of document.querySelectorAll('input[type=file][accept]')) {
    if (extsOf(input.accept).every((e) => KNOWN.has(e))) continue;
    input.dataset.accept = input.accept;
    input.removeAttribute('accept');
  }
}
