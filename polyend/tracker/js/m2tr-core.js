// SPDX-License-Identifier: MPL-2.0
// MIDI2Tracker: a parsed MIDI file (novation/circuit/js/midifile.js) to a Polyend Tracker project on TrackerGM sounds.
// arrange() spreads the parts over the eight sample tracks and cuts the song into patterns; planSounds() picks the
// instruments (one per key range used) within the Tracker's 48 slots and memory; buildProject() writes the folder.
// The page is m2tr-app.js, the files ptfile.js, the sounds tgm.js. No DOM here: tests/m2tr_check.mjs runs it.
import { barQuarters } from '../../../novation/circuit/js/midifile.js?v=20261224tr';
import * as T from './ptfile.js?v=20261224t';
import * as G from './tgm.js?v=20261224a';

export const VERSION = '0.1';
export const TRACKS = T.SAMPLE_TRACKS, U = T.USTEPS_PER_STEP;     // 48 ticks a step
export const MODELS = { og: { name: 'original Tracker', bytes: 11.25 * 1048576 }, plus: { name: 'Tracker+ or Mini', bytes: 53.8 * 1048576 } };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------- the parts ----------
// Drums outside the kit (GS and GM2 extras) on their nearest GM drum.
const EXTRA = { 27: 75, 28: 39, 29: 73, 30: 74, 31: 37, 32: 37, 33: 37, 34: 81, 82: 70, 83: 54, 84: 81, 85: 75, 86: 64, 87: 63 };
export const gmDrum = (n) => (n >= G.KIT_FIRST && n <= G.KIT_LAST ? n : EXTRA[n] ?? null);
const isBass = (s) => !s.isDrum && ((s.program >= 32 && s.program <= 39) || s.range[1] <= 52);
const KICKS = new Set([35, 36]), CYMBALS = new Set([42, 44, 46, 49, 51, 52, 53, 55, 57, 59]), CRASH = new Set([49, 52, 55, 57]);
export const withNotes = (song) => song.sources.filter((s) => s.notes.length);
const volumeOf = (s) => 40 * Math.log10(Math.max(1, s.cc?.[7] ?? 100) / 100) + 40 * Math.log10(Math.max(1, s.cc?.[11] ?? 127) / 127);
export const defaultLevel = (s) => s.cc?.[7] ?? 100;

/** How many notes of a part would be lost on 1, 2, 3 … tracks (index 0: on none). */
function losses(song, s, max = 6) {
  const step = song.ppq / 4, out = [s.notes.length];
  const notes = [...s.notes].sort((a, b) => a.tick - b.tick);
  for (let n = 1; n <= max; n++) {
    let ends = [], lost = 0;
    for (const x of notes) {
      const len = s.isDrum ? step / 2 : Math.max(step / 2, x.dur - step / 2);
      ends = ends.filter((e) => e > x.tick);
      if (ends.length < n) ends.push(x.tick + len); else lost++;
    }
    out.push(lost);
    if (!lost) break;
  }
  return out;
}

/** Parts that only double another part's notes (same times and pitches, or whole octaves apart): { id: the other's id }. */
export function doubles(song) {
  const out = {}, parts = withNotes(song).filter((s) => !s.isDrum);
  parts.forEach((s, i) => {
    for (const o of parts.slice(0, i)) {
      if (out[o.id] || Math.abs(o.notes.length - s.notes.length) > o.notes.length * 0.05) continue;
      const near = song.ppq / 8, at = new Map();
      for (const n of o.notes) { const k = `${Math.round(n.tick / near)}.${n.note % 12}`; at.set(k, (at.get(k) ?? 0) + 1); }
      let same = 0;
      for (const n of s.notes) { const q = Math.round(n.tick / near); if ([0, -1, 1].some((d) => at.get(`${q + d}.${n.note % 12}`))) same++; }
      if (same >= s.notes.length * 0.95) { out[s.id] = o.id; return; }
    }
  });
  return out;
}

/** The tracks each part starts on: { source id: [tracks] }, no tracks for a part that doubles another when there are many. */
export function defaultTracks(song, tgm = null) {
  if (!tgm) return layout(song, 1);
  // Drums on one, two or three tracks: whichever leaves out the fewest notes. (A chord's inner notes are missed less than a drum.)
  let best = null;
  for (const n of withNotes(song).some((s) => s.isDrum) ? [1, 2, 3] : [1]) {
    const tracks = layout(song, n), { stats } = arrange(song, tgm, { tracks });
    const lost = withNotes(song).reduce((a, s) => a + (stats.dropped[s.id] ?? 0) * (s.isDrum ? 1.3 : 1), 0);
    if (!best || lost < best.lost * 0.97) best = { tracks, lost };
  }
  return best.tracks;
}

function layout(song, drumTracks) {
  const twice = withNotes(song).length > 4 ? doubles(song) : {}, out = {};
  Object.keys(twice).forEach((id) => { out[id] = []; });
  const parts = withNotes(song).filter((s) => !twice[s.id]).map((s) => ({ s, lost: losses(song, s), n: 1 }));
  const order = [...parts].sort((a, b) => (b.s.isDrum - a.s.isDrum) || (isBass(b.s) - isBass(a.s)) || b.s.notes.length - a.s.notes.length);
  const drums = order.find((p) => p.s.isDrum);
  if (drums) drums.n = Math.min(drumTracks, Math.max(1, drums.lost.length - 1));
  const room = TRACKS - (drums ? drums.n - 1 : 0), own = order.slice(0, room), extra = order.slice(room);
  const gain = (p) => (p.n < p.lost.length - 1 ? p.lost[p.n] - p.lost[p.n + 1] : 0);
  for (let left = room - own.length; left > 0; left--) {
    const p = own.reduce((a, b) => (gain(b) > gain(a) ? b : a));
    if (gain(p) <= 0) break;
    p.n++;
  }
  const rank = (p) => (p.s.isDrum ? 0 : isBass(p.s) ? 1 : 2);
  let t = 0;
  for (const p of [...own].sort((a, b) => rank(a) - rank(b) || a.s.index - b.s.index)) out[p.s.id] = Array.from({ length: p.n }, () => t++);
  // More parts than tracks: each of the others shares the track whose part plays least at the same time.
  const busy = Array.from({ length: TRACKS }, () => new Set()), beat = song.ppq;
  const mark = (s, tr) => s.notes.forEach((x) => { for (let b = Math.floor(x.tick / beat); b <= Math.floor((x.tick + x.dur - 1) / beat); b++) busy[tr].add(b); });
  for (const p of own) out[p.s.id].forEach((tr) => mark(p.s, tr));
  const forDrums = new Set(own.filter((p) => p.s.isDrum).flatMap((p) => out[p.s.id]));
  for (const p of extra) {
    const beats = new Set(p.s.notes.map((x) => Math.floor(x.tick / beat)));
    const cost = (tr) => [...beats].filter((b) => busy[tr].has(b)).length + (forDrums.has(tr) ? beats.size * 0.5 : 0);
    const best = busy.map((_, i) => i).reduce((a, b) => (cost(b) < cost(a) ? b : a));
    out[p.s.id] = [best];
    mark(p.s, best);
  }
  return out;
}

// ---------- timing ----------
/** Steps of one pattern: whole bars when they come out in whole steps. */
export function patternSizes(timeSig, half) {
  const bar = barQuarters(timeSig) * 4 * (half ? 2 : 1);
  if (!Number.isInteger(bar) || bar > T.STEPS) return { bar, sizes: [{ bars: 0, steps: half ? 128 : 64 }], onBars: false };
  const sizes = [1, 2, 3, 4, 6, 8, 16].map((bars) => ({ bars, steps: bars * bar })).filter((x) => x.steps <= T.STEPS);
  return { bar, sizes, onBars: true };
}
export const defaultBars = (timeSig, half) => { const { sizes } = patternSizes(timeSig, half), top = half ? 128 : 64; return (sizes.filter((x) => x.steps <= top && x.bars !== 3 && x.bars !== 6).at(-1) ?? sizes[0]).bars; };

/** Ticks a Micro-move value delays a note by, as the firmware works it out (Tracker+ and Mini; the original rounds up to a tick differently). */
export const microTicks = (m) => (m < 0 ? 0 : Math.trunc(((m + 1) * 47) / 100) + 1);
const MICRO = Array.from({ length: U }, (_, d) => { if (!d) return -1; let best = 0; for (let m = 0; m <= 100; m++) if (Math.abs(microTicks(m) - d) < Math.abs(microTicks(best) - d)) best = m; return best; });
const GATE = Array.from({ length: U }, (_, d) => { for (let v = 0; v <= 100; v++) if (Math.trunc((v * 47) / 100) >= d) return v; return 100; });
export const gateTicks = (v) => Math.trunc((v * 47) / 100);
const TIDY_START = 6, TIDY_END = 16;                                // ticks: an eighth and a third of a step

/** Where a time (in ticks) goes: { step, micro }. mode: tidy (close to a step: on it), exact, grid. */
function place(t, mode, near = TIDY_START) {
  const r = Math.max(0, Math.round(t));
  let step = Math.floor(r / U), d = r - step * U;
  if (mode === 'grid') return { step: Math.round(r / U), micro: 0 };
  const tol = mode === 'tidy' ? near : 1;
  if (d <= (mode === 'tidy' ? tol : 0)) d = 0; else if (d >= U - tol) { step++; d = 0; }
  return { step, micro: d };
}

// ---------- the arrangement ----------
const DEF = { fill: true, half: false, timing: 'tidy', fromBar: 1, bars: 0, patBars: null, tempo: null, levels: {} };
/**
 * opts: { tracks: { id: [0..7] }, fill (borrow resting tracks), half (32nd steps), timing, fromBar, bars (0: to the end), patBars, tempo, levels }
 * -> { cells: [track][step], steps, perPattern, stats … }. A cell: { note, src, gm (drum), vol (dB), micro, off, gate }.
 */
export function arrange(song, tgm, opts) {
  const o = { ...DEF, ...opts }, mult = o.half ? 2 : 1, k = (4 * mult * U) / song.ppq;             // MIDI ticks -> Tracker ticks
  const barU = barQuarters(song.timeSig) * 4 * mult * U, start = (Math.max(1, o.fromBar) - 1) * barU, stop = o.bars ? start + o.bars * barU : Infinity;
  const { sizes, onBars } = patternSizes(song.timeSig, o.half);
  const size = sizes.find((x) => x.bars === (o.patBars ?? defaultBars(song.timeSig, o.half))) ?? sizes.at(-1), P = size.steps;
  const parts = withNotes(song).filter((s) => o.tracks[s.id]?.length);
  const stats = { notes: 0, placed: 0, moved: 0, cut: 0, dropped: {}, noDrum: new Set() };
  const byStep = new Map(), owners = Array.from({ length: TRACKS }, () => []);

  for (const s of parts) {
    const home = [...o.tracks[s.id]].sort((a, b) => a - b), level = volumeOf(s) + 40 * Math.log10(Math.max(1, o.levels[s.id] ?? defaultLevel(s)) / Math.max(1, defaultLevel(s)));
    const p = tgm.programs[clamp(s.program, 0, 127)], seen = new Map();
    for (const n of s.notes) {
      const t = n.tick * k - start;
      if (t < -TIDY_START || t + start >= stop - TIDY_START) continue;
      const gm = s.isDrum ? gmDrum(n.note) : null;
      if (s.isDrum && gm == null) { stats.noDrum.add(n.note); continue; }
      stats.notes++;
      const { step, micro } = place(t, o.timing), key = `${step}.${micro}.${gm ?? n.note}`, vol = 40 * Math.log10(n.vel / 100) + level;
      const note = Math.min(119, n.note), dup = seen.get(key);
      if (dup) { stats.notes--; dup.vol = Math.max(dup.vol, vol); dup.end = Math.max(dup.end, t + n.dur * k); continue; }
      let len = n.dur * k;
      if (!s.isDrum) {                                               // a sound that dies away ends itself
        const z = G.zoneFor(p, note);
        if (!z.looped) len = Math.min(len, ((z.frames / 44100) * 2 ** ((z.root - note) / 12)) * (song.tempo / 60) * 4 * mult * U + U);
      }
      const x = { s, home, step, micro, note, gm, vol, start: step * U + micro, end: Math.max(t + len, step * U + micro + 4), full: n.dur * k, ...(n.chord ? { chord: n.chord } : {}) };   // chord: MIDI2M8's, passed on
      seen.set(key, x);
      if (!byStep.has(step)) byStep.set(step, []);
      byStep.get(step).push(x);
    }
    home.forEach((t) => owners[t].push(s.id));
  }

  // When each track is next needed by its own parts: the i-th track of a part when i + 1 of its notes start together.
  const drumLane = (gm, n) => (n === 1 ? 0 : n === 2 ? (CYMBALS.has(gm) ? 1 : 0) : KICKS.has(gm) ? 0 : CYMBALS.has(gm) ? 2 : 1);
  const need = Array.from({ length: TRACKS }, () => []), steps = [...byStep.keys()].sort((a, b) => a - b);
  for (const st of steps) {
    const by = new Map();
    for (const x of byStep.get(st)) { if (!by.has(x.s.id)) by.set(x.s.id, []); by.get(x.s.id).push(x); }
    for (const list of by.values()) {
      const home = list[0].home, used = new Set();
      list.forEach((x, i) => used.add(x.gm != null ? home[drumLane(x.gm, home.length)] : home[Math.min(i, home.length - 1)]));
      used.forEach((t) => need[t].push(st));
    }
  }
  const nextNeed = (t, st) => { const a = need[t]; let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] > st) hi = m; else lo = m + 1; } return a[lo] ?? Infinity; };

  const cells = Array.from({ length: TRACKS }, () => new Map()), held = Array(TRACKS).fill(null);
  const put = (t, x) => { const h = held[t]; if (h && h.gm == null && h.end - x.start > Math.max(U, (h.end - h.start) / 4)) { stats.cut++; } if (h && h.end > x.start) h.end = x.start; cells[t].set(x.step, x); x.track = t; held[t] = x; stats.placed++; if (!x.home.includes(t)) stats.moved++; };
  for (const st of steps) {
    const open = (t) => !cells[t].has(st), idle = (t, x) => open(t) && (!held[t] || held[t].gm != null || held[t].end <= x.start + TIDY_END || (!held[t].home.includes(t) && x.home.includes(t)));
    const by = new Map();
    for (const x of byStep.get(st)) { if (!by.has(x.s)) by.set(x.s, []); by.get(x.s).push(x); }
    const waiting = [];
    // Drums, then the parts with the fewest tracks.
    for (const [s, list] of [...by].sort((a, b) => (b[0].isDrum - a[0].isDrum) || a[1][0].home.length - b[1][0].home.length)) {
      const home = list[0].home;
      if (s.isDrum) {
        list.sort((a, b) => (KICKS.has(b.gm) - KICKS.has(a.gm)) || (CYMBALS.has(a.gm) - CYMBALS.has(b.gm)) || b.vol - a.vol);
        for (const x of list) {
          let t = home[drumLane(x.gm, home.length)];
          if (CRASH.has(x.gm)) { const free = home.filter(open); if (free.length) t = free.reduce((a, b) => (nextNeed(b, st) > nextNeed(a, st) ? b : a)); }   // a crash rings where it is cut off last
          if (!open(t)) t = home.find(open);
          if (t === undefined) waiting.push(x); else put(t, x);
        }
        continue;
      }
      const free = home.filter((t) => idle(t, list[0]));
      let pick = list.sort((a, b) => a.note - b.note);
      if (list.length > free.length) {                                 // the top note, the lowest, then the loudest
        const rank = [list.at(-1), list[0], ...list.slice(1, -1).sort((a, b) => b.vol - a.vol)].filter((x, i, a) => a.indexOf(x) === i);
        pick = rank.slice(0, free.length).sort((a, b) => a.note - b.note);
        waiting.push(...rank.slice(free.length));
      }
      pick.forEach((x, i) => put(free[i], x));
    }
    for (const x of waiting) {
      const lenSteps = x.gm != null ? 2 : Math.ceil((x.end - x.start) / U);
      let t;
      if (o.fill) {                                                    // a resting track, the one its own parts leave alone longest
        const rest = held.map((_, i) => i).filter((i) => !x.home.includes(i) && idle(i, x) && nextNeed(i, st) > st + 1 && nextNeed(i, st) - st >= Math.min(lenSteps, 4));
        if (rest.length) t = rest.reduce((a, b) => (nextNeed(b, st) > nextNeed(a, st) ? b : a));
      }
      if (t === undefined && x.gm == null) {                           // or in place of the part's oldest held note
        const old = x.home.filter((i) => open(i) && held[i]);
        if (old.length) t = old.reduce((a, b) => (held[b].start < held[a].start ? b : a));
      }
      if (t === undefined) stats.dropped[x.s.id] = (stats.dropped[x.s.id] ?? 0) + 1; else put(t, x);
    }
  }

  // Note ends: an OFF where the next note doesn't come in time; inside its own step, a gate length.
  let last = 0;
  for (const track of cells) {
    const list = [...track.values()].sort((a, b) => a.step - b.step);
    list.forEach((x, i) => {
      last = Math.max(last, x.step + 1, x.gm != null ? 0 : Math.ceil(x.end / U));
      if (x.gm != null) return;
      const next = list[i + 1]?.step ?? Infinity;
      let e = place(x.end, o.timing === 'grid' ? 'grid' : o.timing, TIDY_START);
      if (o.timing !== 'exact' && e.micro >= U - TIDY_END) e = { step: e.step + 1, micro: 0 };
      if (o.timing !== 'exact' && next * U - (e.step * U + e.micro) <= TIDY_END) return;
      if (e.step >= next) return;
      if (e.step <= x.step) { x.gate = GATE[clamp(e.step * U + e.micro - x.start, 3, U - 1)]; if (x.start + gateTicks(x.gate) >= next * U) delete x.gate; return; }
      track.set(e.step, { off: true, step: e.step, micro: e.micro, start: e.step * U + e.micro });
      last = Math.max(last, e.step + (e.micro ? 1 : 0));
    });
  }
  const count = Math.max(1, Math.ceil(last / P)), total = count * P;
  for (const track of cells) for (const [st, x] of [...track]) if (st >= total) {        // an OFF right at the end goes on the last step
    track.delete(st);
    if (x.off && !track.has(total - 1)) track.set(total - 1, { off: true, step: total - 1, micro: 47, start: total * U - 1 });
  }

  // Tempo: the project's, and a T (tempo) effect at each change.
  const own = song.tempos?.length ? song.tempos : [{ tick: 0, bpm: song.tempo }], from = own.findLast((x) => x.tick * k <= start + U / 2) ?? own[0];
  const scale = (o.tempo ?? from.bpm) / from.bpm, base = clamp(from.bpm * scale * mult, 40, 800), tempos = [];
  let now = base;                                                      // the effect sets even tempos only, so small changes are left out
  for (const x of own) {
    if (x.tick * k <= start + U / 2 || x.tick * k >= stop) continue;
    const step = Math.max(0, Math.round((x.tick * k - start) / U)), bpm = x.bpm * scale * mult, value = clamp(Math.round(bpm / 2), 5, 200);
    if (step >= total) break;
    if (tempos.at(-1)?.step === step) now = (tempos.pop(), tempos.length ? tempos.at(-1).value * 2 : base);
    if (Math.abs(bpm - now) <= 1.01 || value * 2 === now) continue;
    tempos.push({ step, value });
    now = value * 2;
  }
  if (tempos.length && tempos[0].step > 0 && Math.abs(now - base) > 1.01) tempos.unshift({ step: 0, value: clamp(Math.round(base / 2), 5, 200) });   // for when the song starts over
  return { opts: o, cells, steps: total, perPattern: P, patBars: size.bars, onBars, count, tempo: base, tempos, mult, parts, stats, stepSeconds: 15 / base };
}

// ---------- sounds ----------
const panOf = (s) => clamp(Math.round((((s.cc?.[10] ?? 64) - 64) / 63) * 50 + 50), 0, 100);
/**
 * The instruments an arrangement needs. opts: { zones: 'ranges' | 'one', model, kit: 'all' | 'used', reverb, pans }
 * -> { list: [{ kind, name, p | kit, zone, pan, reverb, count, frames, keep }], of(cell) -> index, bytes, fits, notes: [what was given up] }
 */
export function planSounds(r, tgm, opts = {}) {
  const { zones = 'ranges', model = 'og', kit = 'all', reverb = true } = opts, limit = MODELS[model].bytes, gave = [];
  const all = r.cells.flatMap((t) => [...t.values()].filter((x) => !x.off));
  const mid = new Map();                                               // 'one': the range nearest a part's middle note
  if (zones === 'one') for (const s of r.parts) { const n = all.filter((x) => x.s === s).map((x) => x.note).sort((a, b) => a - b); mid.set(s, n[n.length >> 1]); }
  let pans = true, usedOnly = kit === 'used';
  const banned = new Set();
  const zoneOf = (x) => {
    const p = tgm.programs[clamp(x.s.program, 0, 127)], list = G.zonesOf(p).filter((z) => !banned.has(`${p.program}:${z.i}`)), n = mid.get(x.s) ?? x.note;
    const dist = (z) => Math.max(0, z.lo - n, n - z.hi);
    return [p, list.reduce((a, b) => (dist(b) < dist(a) ? b : a))];
  };
  const revOf = (s) => (reverb ? Math.round((s.cc?.[91] ?? 40) * 0.75) : 0);
  const keyOf = (x) => {
    if (x.gm != null) return `kit:${G.kitFor(tgm, x.s.program).gs}`;
    const [p, z] = zoneOf(x);
    return `${p.program}:${z.i}${pans ? `:${panOf(x.s)}:${revOf(x.s)}` : ''}`;
  };
  const make = () => {
    const list = new Map();
    for (const x of all) {
      const key = keyOf(x);
      let e = list.get(key);
      if (!e) {
        if (x.gm != null) { const kt = G.kitFor(tgm, x.s.program); e = { kind: 'kit', key, kit: kt, name: G.kitName(kt), pan: 50, reverb: Math.round(revOf(x.s) / 2), count: 0, keep: new Set() }; } else {
          const [p, zone] = zoneOf(x);
          e = { kind: 'zone', key, p, zone, pan: panOf(x.s), reverb: revOf(x.s), count: 0, frames: zone.frames + (zone.looped ? 1000 : 0), part: x.s.index };
        }
        list.set(key, e);
      }
      e.count++;
      e.keep?.add(x.gm);
    }
    const out = [...list.values()].sort((a, b) => (a.kind === 'kit' ? 0 : 1) - (b.kind === 'kit' ? 0 : 1) || a.part - b.part || a.zone.lo - b.zone.lo);
    for (const e of out) {
      if (e.kind === 'kit') e.frames = G.kitFrames(e.kit, usedOnly ? e.keep : null);
      else e.name = zones === 'one' || out.filter((y) => y.p === e.p && y.pan === e.pan).length === 1 ? G.programName(e.p) : G.zoneName(e.p, e.zone);
    }
    return out;
  };
  const size = (list) => list.reduce((n, e) => n + e.frames * 2, 0);
  let list = make();
  const over = () => list.length > T.SAMPLE_INSTRUMENTS || size(list) > limit;
  if (over() && !usedOnly && size(list) > limit && list.some((e) => e.kind === 'kit')) { usedOnly = true; gave.push('kit'); list = make(); }
  if (over() && pans) { const n = list.length; pans = false; list = make(); if (list.length < n) gave.push('pans'); }
  while (over()) {                                                     // the least used key range goes; its neighbour plays those notes
    const by = {};
    list.forEach((e) => { if (e.kind === 'zone') (by[e.p.program] ??= new Set()).add(e.zone.i); });
    const can = list.filter((e) => e.kind === 'zone' && by[e.p.program].size > 1);
    if (!can.length) break;
    const e = can.reduce((a, b) => (b.count < a.count ? b : a));
    banned.add(`${e.p.program}:${e.zone.i}`);
    if (!gave.includes('ranges')) gave.push('ranges');
    list = make();
  }
  const index = new Map(list.map((e, i) => [e.key, i]));
  return { list, of: (x) => index.get(keyOf(x)), bytes: size(list), limit, fits: !over(), gave, usedOnly };
}

// ---------- levels ----------
/** Sets every cell's volume (0..100). Step volume replaces the instrument's on the Tracker, so it carries everything. Returns the reference gain (dB). */
export function setVolumes(r, plan) {
  const all = r.cells.flatMap((t) => [...t.values()].filter((x) => !x.off));
  for (const x of all) { const e = plan.list[plan.of(x)]; x.db = (e.kind === 'kit' ? e.kit.gain : e.zone.gain) + x.vol; }
  // How loud the song gets: the level of the notes sounding together, step by step. The busiest steps (all but 2%) are
  // set to leave the Tracker's mixer a little room before its limiter.
  const sum = new Float64Array(r.steps);
  for (const x of all) { const g = 10 ** (x.db / 10); for (let s = x.step; s < Math.min(r.steps, x.gm != null ? x.step + 1 : Math.max(x.step + 1, Math.ceil(x.end / U))); s++) sum[s] += g; }
  const live = [...sum].filter((v) => v > 0).sort((a, b) => a - b), loud = 10 * Math.log10(live[Math.floor((live.length - 1) * 0.98)] || 1);
  const ref = Math.max(loud - 5, Math.max(...all.map((x) => x.db)) - 7);
  for (const x of all) x.volume = G.volumeFor(x.db - ref);
  return ref;
}

// ---------- patterns ----------
/** The song as Tracker patterns: { patterns: { number: pattern }, playlist }. Identical patterns are used again. */
export function makePatterns(r, plan) {
  const P = r.perPattern, patterns = {}, playlist = [], seen = new Map();
  const fxAt = new Map(r.tempos.map((x) => [x.step, x.value]));
  for (let b = 0; b < r.count; b++) {
    const pat = T.emptyPattern(P);
    for (let t = 0; t < TRACKS; t++) {
      for (let i = 0; i < P; i++) {
        const st = b * P + i, x = r.cells[t].get(st), cell = pat.tracks[t].steps[i];
        if (x) {
          if (x.micro) cell.micromove = MICRO[x.micro];
          if (x.off) cell.note = T.NOTE_OFF; else {
            cell.note = x.gm != null ? G.kitNote(x.gm) : x.note;
            cell.instrument = plan.of(x);
            cell.volume = x.volume;
            if (x.gate !== undefined) cell.fx[0] = { type: T.FX.GATE_LENGTH, value: x.gate };
          }
        }
        if (t === 0 && fxAt.has(st)) cell.fx[1] = { type: T.FX.TEMPO, value: fxAt.get(st) };
      }
    }
    const key = JSON.stringify(pat.tracks.slice(0, TRACKS).map((tr) => tr.steps.map((c) => [c.note, c.instrument, c.volume, c.micromove, ...c.fx.flatMap((f) => [f.type, f.value])])));
    if (!seen.has(key)) { seen.set(key, seen.size + 1); patterns[seen.size] = pat; }
    playlist.push(seen.get(key));
  }
  return { patterns, playlist };
}

// ---------- the project ----------
/** Track names from what they mostly play. */
export function trackNames(r) {
  return r.cells.map((track, t) => {
    const n = {};
    for (const x of track.values()) if (!x.off) { const w = x.gm == null ? x.s.name : KICKS.has(x.gm) ? 'Kick' : CYMBALS.has(x.gm) ? 'Hats' : 'Snare+'; n[w] = (n[w] ?? 0) + 1; }
    const top = Object.entries(n).sort((a, b) => b[1] - a[1])[0];
    const drums = [...track.values()].filter((x) => x.gm != null).length;
    return (top ? (drums > track.size / 2 && Object.keys(n).length > 1 && r.parts.find((s) => s.isDrum && r.opts.tracks[s.id].length === 1) ? 'Drums' : top[0]) : `Track ${t + 1}`).replace(/[^\x20-\x7e]/g, '').slice(0, 20) || `Track ${t + 1}`;
  });
}
/** Audio for each planned instrument. get(file): the bytes of an EP_GM WAV ('inst/…') or a kit ('kits/…'). */
export async function loadSounds(plan, get) {
  const wavs = new Map(), wav = (f, read) => { if (!wavs.has(f)) wavs.set(f, Promise.resolve(get(f)).then(read)); return wavs.get(f); };
  return Promise.all(plan.list.map(async (e) => {
    const opts = { name: e.name, panning: e.pan, reverbSend: e.reverb };
    if (e.kind === 'kit') { const cut = G.cutKit(e.kit, await wav(e.kit.file, G.readKit), plan.usedOnly ? e.keep : null); return { ...cut, ins: G.kitInstrument(e.kit, cut, opts), kit: e.kit }; }
    const cut = G.cutZone(await wav(e.p.file, G.readEpgm), e.zone.i);
    return { ...cut, ins: G.zoneInstrument(e.p, e.zone, cut, opts), root: e.zone.root };
  }));
}
export function buildProject({ name, r, plan, sounds, pats }) {
  if (pats.playlist.length > T.SONG_SLOTS) throw new Error(`the song needs ${pats.playlist.length} song slots and the Tracker has ${T.SONG_SLOTS}. Pick longer patterns or fewer bars.`);
  const instruments = sounds.map((s, i) => ({ slot: i + 1, name: plan.list[i].name, bytes: T.writePti(s.ins, s.audio) }));
  return T.projectFolder({ name, tempo: r.tempo, patternLength: r.perPattern, playlist: pats.playlist, trackNames: trackNames(r) }, pats.patterns, instruments);
}
