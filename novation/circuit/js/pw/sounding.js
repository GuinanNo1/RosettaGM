// What a DECK's player is sounding right now, so the pads and the on-screen keyboard can light up
// while a project plays (TracksDECK and RhythmDECK).

const MIN_LIT = 0.1;    // a very short hit is still lit this long (seconds)
const GAP = 0.03;       // a note goes dark this much early, so the same note again is seen as new
const longest = new WeakMap();   // events -> the longest event in the list
const NONE = { notes: new Set(), samples: new Set() };

function longestOf(events) {
  let d = longest.get(events);
  if (d == null) { d = events.reduce((m, e) => Math.max(m, e.d), MIN_LIT); longest.set(events, d); }
  return d;
}

// The events of one track lit at `pos` seconds. events are in time order.
export function soundingAt(events, track, pos) {
  let lo = 0, hi = events.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (events[mid].t <= pos) lo = mid + 1; else hi = mid; }
  const from = pos - longestOf(events);
  const out = [];
  for (let i = lo - 1; i >= 0 && events[i].t >= from; i--) {
    const e = events[i];
    if (e.track === track && !e.autoKey && e.sceneMutes == null && pos < e.t + Math.max(MIN_LIT, e.d - GAP)) out.push(e);
  }
  return out;
}

// { notes, samples }: the notes, and the sample slots, a track is sounding. Empty when stopped, or
// when the track can't be heard (muted, or another track is on solo).
export function soundingNow(player, track) {
  if (!player.playing || !player.events) return NONE;
  if (player.solo >= 0 ? player.solo !== track : player.mutes[track]) return NONE;
  const notes = new Set(), samples = new Set();
  for (const e of soundingAt(player.events, track, player.position)) {
    notes.add(e.note);
    if (/^s\d+$/.test(e.part ?? '')) samples.add(+e.part.slice(1));
  }
  return { notes, samples };
}

// Light the pads whose note or sample is sounding, and the ▼ / ▲ button when a note is below or
// above the keys shown.
export function lightPads(pads, { notes, samples }, down, up) {
  let lo = Infinity, hi = -Infinity;
  for (const p of pads) {
    const n = p.dataset.note, s = p.dataset.dsample;
    if (n != null) { lo = Math.min(lo, +n); hi = Math.max(hi, +n); }
    p.classList.toggle('sound', n != null ? notes.has(+n) : s != null && samples.has(+s));
  }
  const keys = hi >= lo;
  down.classList.toggle('sound', keys && [...notes].some((n) => n < lo));
  up.classList.toggle('sound', keys && [...notes].some((n) => n > hi));
}
