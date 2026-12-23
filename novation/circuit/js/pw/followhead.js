// The zoomed drum grid and piano roll of both DECKs turn to the part of the pattern being played
// (Ian, 24 Dec 2026), a page at a time. Scrolling away by hand holds the view there until the play
// head is scrolled back into sight or play stops; nothing moves while the mouse is pressed in the grid.
export function headFollower(root, scroll, keyWidth) {
  let set = 0, held = false, pressed = false, last = null;
  const seen = ({ step, sw }) => {
    const x = step * sw, w = scroll.clientWidth - keyWidth;
    return x >= scroll.scrollLeft - 2 && x + sw <= scroll.scrollLeft + w + 2;
  };
  scroll.addEventListener('scroll', () => {
    if (Math.abs(scroll.scrollLeft - set) <= 2) return;   // our own scroll
    set = scroll.scrollLeft;
    held = !!last && !seen(last);
  });
  root.addEventListener('pointerdown', () => { pressed = true; }, true);
  for (const t of ['pointerup', 'pointercancel']) window.addEventListener(t, () => { pressed = false; }, true);
  return {
    // The step playing (null when stopped or not in the patterns shown), and a step's width.
    head(step, sw) {
      if (step == null) { last = null; return; }
      last = { step, sw };
      if (held || pressed || seen(last)) return;
      scroll.scrollLeft = step * sw;
      set = scroll.scrollLeft;
    },
    release() { held = false; last = null; },               // play stopped
    zoomed() { held = false; set = scroll.scrollLeft; },    // the zoom moved the view, not the user
  };
}
// The track a grid of several follows: the chosen one, or a longer one when the chosen one is short.
// tracks: [{ step (null: not playing), long }], cur: the chosen one's index.
export function headTrack(tracks, cur) {
  const on = (x) => x && x.step != null, any = tracks.some((x) => on(x) && x.long);
  if (on(tracks[cur]) && (tracks[cur].long || !any)) return tracks[cur];
  return tracks.find((x) => on(x) && x.long) ?? tracks.find(on) ?? null;
}
