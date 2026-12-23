// Start and Length after a sample was cut in the waveform editor. Both are fractions of the whole
// sample with 128 steps (measured: value / 127), so when the sample gets shorter the same numbers
// point somewhere else. This works out new ones that play the same sound, as near as 128 steps
// allow. No page code and no file layout here: js/rhythm.js writes the changes.
import { NO_SAMPLE } from '../rhythm.js?v=20261224w';

const MACRO = { start: 11, length: 12 };   // bytes of a track's row
const REVERSE = 2, SLICE = 4;
const KNOB = 127;

// What an edit did: n samples became m; at(p) is where the old position p is now; flip: the sample
// was turned round.
// parts: the same edit on a list of the original's parts (below).
export const cropRegion = (n, a, b) => ({ n, m: b - a, parts: (l) => sliceParts(l, a, b), at: (p) => Math.max(0, Math.min(b - a, p - a)), flip: false });
export const cutRegion = (n, a, b) => ({ n, m: n - (b - a), parts: (l) => [...sliceParts(l, 0, a), ...sliceParts(l, b, n)], at: (p) => (p <= a ? p : p < b ? a : p - (b - a)), flip: false });
export const flipRegion = (n) => ({ n, m: n, parts: (l) => l.map(([from, len, dir]) => [from, len, -dir]).reverse(), at: (p) => n - p, flip: true });

// Which parts of the original an edited sample is made of: [from, length, 1 or -1 (turned round)] in
// playing order. Plain numbers, so it can be kept between visits.
function sliceParts(list, a, b) {
  const out = [];
  let at = 0;
  for (const [from, len, dir] of list) {
    const p = Math.max(a - at, 0), q = Math.min(b - at, len);
    if (q > p) out.push([dir > 0 ? from + p : from + len - q, q - p, dir]);
    at += len;
  }
  return out;
}
// Back to the original, of n samples: every position goes back to where it came from.
export function originalRegion(n, parts) {
  const m = parts.reduce((k, x) => k + x[1], 0);
  const at = (p, end) => {
    let t = 0;
    for (const [i, [from, len, dir]] of parts.entries()) {
      if (p < t + len || (end && p <= t + len) || i === parts.length - 1) return dir > 0 ? from + (p - t) : from + len - (p - t);
      t += len;
    }
    return p;
  };
  return { n: m, m: n, at, flip: parts[0]?.[2] < 0 };
}

// A track's Start and Length after the edit: { start, length, off (samples away from the exact
// place) }, or null when the edit cut away all it plays.
export function mapRegion({ start, length }, reverse, region) {
  const { n, m, at, flip } = region;
  if (start === 0 && length === KNOB) return { start, length, off: 0 };   // the whole sample stays the whole sample
  let a = (start / KNOB) * n, b = Math.min(n, a + (Math.max(1, length) / KNOB) * n);
  // A reversed track counts from the sample's end.
  const turn = (size) => { [a, b] = [size - b, size - a]; };
  if (reverse) turn(n);
  [a, b] = flip ? [at(b, true), at(a, false)] : [at(a, false), at(b, true)];
  if (a > b) [a, b] = [b, a];
  if (reverse) turn(m);
  if (b - a < 1) return null;
  const s = Math.max(0, Math.min(KNOB - 1, Math.round((a / m) * KNOB)));
  const from = (s / KNOB) * m, toEnd = b >= m - 0.5;
  // To the sample's end: never a step short of it, and a Length at full stays full.
  const want = ((b - from) / m) * KNOB;
  const l = toEnd && length === KNOB ? KNOB : Math.max(1, Math.min(KNOB, toEnd ? Math.ceil(want - 1e-6) : Math.round(want)));
  return { start: s, length: l, off: Math.max(Math.abs(from - a), Math.abs(Math.min(m, from + (l / KNOB) * m) - b)) };
}

// The Start and Length changes a project needs after `region` was applied to the sample in `slot`:
// { changes (js/rhythm.js rhythmPatchBytes), tracks: [{ t, off }] changed, mixed: tracks that also
// play other samples, whose shared Start and Length are left alone, lost: tracks whose part was cut
// away, slices: tracks in Slice mode, whose slice points stay where they are }.
export function regionChanges(proj, slot, region) {
  const out = { changes: [], tracks: [], mixed: [], lost: [], slices: [] };
  if (proj.empty) return out;
  proj.patterns.forEach((pats, t) => {
    let here = 0, other = 0;
    for (const pat of pats) for (const s of pat.steps) if (s.mask) { if ((s.sample === NO_SAMPLE ? proj.defaultSamples[t] : s.sample) === slot) here++; else other++; }
    if (!here && (other || proj.defaultSamples[t] !== slot)) return;
    const row = proj.mix.rows[t], base = { start: row[MACRO.start], length: row[MACRO.length] };
    if (here && row[SLICE]) out.slices.push(t);
    const moved = pats.some((pat) => ['start', 'length'].some((k) => Object.keys(pat.paramLocks?.[k] ?? {}).length));
    if (!moved && base.start === 0 && base.length === KNOB) return;   // the whole sample, as before
    if (other) { out.mixed.push(t); return; }
    let off = 0, changed = false, lost = false;
    const put = (p, x, key, from, to) => { if (from !== to) { out.changes.push({ t, p, key, x, from, to }); changed = true; } };
    const main = mapRegion(base, row[REVERSE], region);
    if (main) { put(null, null, 'start', base.start, main.start); put(null, null, 'length', base.length, main.length); off = main.off; } else lost = true;
    pats.forEach((pat, p) => {
      const at = new Map();   // position -> the values recorded there
      for (const key of ['start', 'length']) for (const [pos, v] of Object.entries(pat.paramLocks?.[key] ?? {})) { const x = Math.round(Number(pos) * 6); at.set(x, { ...at.get(x), [key]: v }); }
      let now = { ...base };
      for (const x of [...at.keys()].sort((q, r) => q - r)) {
        const set = at.get(x);
        now = { ...now, ...set };   // a recorded value holds until the next one
        const to = mapRegion(now, row[REVERSE], region);
        if (!to) { lost = true; continue; }
        for (const key of Object.keys(set)) put(p, x, key, set[key], to[key]);
        off = Math.max(off, to.off);
      }
    });
    if (lost) out.lost.push(t);
    if (changed) out.tracks.push({ t, off });
  });
  return out;
}
