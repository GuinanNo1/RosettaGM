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

// Light the pads whose note or sample is sounding (.sound). A note outside the keys shown puts a
// ring on the same note in the nearest octave shown (.soundoct) and lights the ▼ / ▲ button.
export function lightPads(pads, { notes, samples }, down, up) {
  const keys = pads.filter((p) => p.dataset.note != null).map((p) => +p.dataset.note);
  const lo = Math.min(...keys), hi = Math.max(...keys);
  const below = keys.length ? [...notes].filter((n) => n < lo) : [];
  const above = keys.length ? [...notes].filter((n) => n > hi) : [];
  const ring = new Set();
  for (const n of below) { const same = keys.filter((k) => (k - n) % 12 === 0); if (same.length) ring.add(Math.min(...same)); }
  for (const n of above) { const same = keys.filter((k) => (n - k) % 12 === 0); if (same.length) ring.add(Math.max(...same)); }
  for (const p of pads) {
    const n = p.dataset.note, s = p.dataset.dsample;
    const on = n != null ? notes.has(+n) : s != null && samples.has(+s);
    p.classList.toggle('sound', on);
    p.classList.toggle('soundoct', !on && n != null && ring.has(+n));
  }
  down.classList.toggle('sound', below.length > 0);
  up.classList.toggle('sound', above.length > 0);
}

// While playing, the keyboard moves to the octave that shows most of the chosen track's pattern:
// when play starts or another track is chosen, and later when a new pattern has no note on the keys
// shown. An octave chosen by hand stays until another track is chosen or play starts again.
// st.fit is kept by this function (set it to null when play stops). pat: the pattern playing;
// keysAt(oct): the notes on the pads in an octave.
export function fitOctave(st, { track, pattern, pat, keysAt, octave, setOctave }) {
  const same = st.fit?.track === track;
  const now = octave();
  if (same && st.fit.oct !== now) st.fit.hand = true;
  if (same && (st.fit.hand || st.fit.pattern === pattern)) return;
  const notes = [];
  for (let k = pat.start; k <= pat.end; k++) for (const h of pat.steps[k]?.hits ?? []) if (h.note != null) notes.push(h.note);
  const shown = (o) => { const keys = new Set(keysAt(o)); return notes.filter((n) => keys.has(n)).length; };
  let best = now, most = shown(now);
  if (!same || most === 0) {
    // The nearest octave wins a tie.
    for (const o of [0, 1, 2, 3, 4, 5, 6].sort((a, b) => Math.abs(a - now) - Math.abs(b - now))) {
      const n = shown(o);
      if (n > most) { best = o; most = n; }
    }
  }
  st.fit = { track, pattern, oct: best, hand: false };
  if (best !== now) setOctave(best);
}
