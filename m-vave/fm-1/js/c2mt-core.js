// SPDX-License-Identifier: MPL-2.0
// Circuit2MiniTrax: projects of a Circuit Tracks pack (novation/circuit/js/pack.js, song.js) to MiniTraxFM projects in an
// .mtx. A browser version of GuinanNo1/fm1-minitrax tools/ct2mtx. planPack() picks the samples and lays the patterns,
// scenes and songs out; writePack() puts them into a backup. MiniTraxFM sounds three drum tracks at once, so Drum 4 is
// played by one of Drums 1 to 3 (planDrums). The page is c2mt-app.js. No DOM here: tests/c2mt_check.mjs runs it.
import { songOf, renderSong, sceneOrder, defaultOrderKind, PPQ } from '../../../novation/circuit/js/song.js';
import { drumPitchSemis, drumDecaySeconds } from '../../../novation/circuit/js/pw/mixlaws.js?v=20261203drum';
import { LAYOUT as L, BANK, readProject, cloneProject, writeProject, openFirst, hasProject, sectorsOf, setTempo, setName, setPar, drumPar, setPattern,
  setLanes, setHits, setSong, lenCode, bankOf, writeBank, setBank, samplesBytes, projectSamples, presetSamples } from './mtx-format.js?v=20261224b';
import { planBank } from './m2mt-core.js?v=20261224b';
import { readWav, trimTail, cutAt, resample, bankSample, bytesFor, drumKind } from './mtx-samples.js?v=20261224a';
import { toKnit, patchName } from './mtx-knit.js?v=20261224a';

export const VERSION = '0.1';
export const TRACKS = ['Synth 1', 'Synth 2', 'MIDI 1', 'MIDI 2', 'Drum 1', 'Drum 2', 'Drum 3', 'Drum 4'];
export const RATES = [22050, 16000, 11025];
const SIX = [1 / 3, 1 / 2, 2 / 3, 1, 4 / 3, 2, 8 / 3, 4];      // sixteenths a step, by the Circuit's rate 0-7
const SCALES = { 0.5: L.TS_HALF, 1: L.TS_1, 2: L.TS_2, 4: L.TS_4 };   // ... and MiniTraxFM's
const STAND_IN = { kick: 0, snare: 2, rim: 4, clap: 5, 'closed hat': 6, 'open hat': 8, tom: 9, crash: 11, ride: 12, tambourine: 16, cowbell: 17, conga: 18, maracas: 20 };   // minitraxgm-kit.json's samples
const DRUM4 = 7, clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------- reading a project ----------
const orderOf = (pat) => {
  const f = [];
  for (let i = pat.start; i <= pat.end; i++) f.push(i);
  return pat.dir === 1 ? f.reverse() : pat.dir === 2 && f.length > 2 ? [...f, ...f.slice(1, -1).reverse()] : f;
};
// The parts of the song in playing order: { scene, mute (a bit a track), chains: [{ start, end }] }
export function partsOf(song, proj, kind = defaultOrderKind(song)) {
  if (!song.scenes.some((s) => s.used && s.index) && proj.scenes[0].flags === 0) {
    // No scene was ever saved: the chains the project was left on.
    const chains = proj.patternChains.map((c) => ({ start: Math.min(c.start, c.end, 7), end: Math.min(Math.max(c.start, c.end), 7) }));
    return [{ scene: 0, mute: 0, chains }];
  }
  return sceneOrder(song, kind).map((i) => ({ scene: i, mute: song.muteRecall === 0 ? 0 : song.scenes[i].mask, chains: song.scenes[i].chains }));
}
// A project's facts for the page and the planner.
export function readEntry(pack, entry, kind) {
  const song = songOf(pack, entry), proj = entry.project, parts = partsOf(song, proj, kind);
  const played = song.tracks.map((tr, t) => [...new Set(parts.flatMap((p) => { const c = p.chains[t], l = []; for (let i = c.start; i <= c.end; i++) l.push(i); return l; }))].map((i) => tr.patterns[i]));
  const hits = played.map((pats) => pats.reduce((n, p) => n + orderOf(p).filter((i) => p.steps[i].hits.length).length, 0));
  return { pack, entry, song, proj, parts, played, hits, name: song.name, tempo: clamp(song.tempo, 40, 240) };
}
export const usesDrum4 = (e) => e.hits[DRUM4] > 0;

// A chain as runs of steps: [{ k (sixteenths a step), steps }] joined when every pattern has the same rate.
function chainOf(e, t, c) {
  const out = [];
  let at = 0;
  for (let i = c.start; i <= c.end; i++) {
    const pat = e.song.tracks[t].patterns[i], k = SIX[pat.rate] ?? 1;
    for (const s of orderOf(pat)) { out.push({ at, k, step: pat.steps[s] }); at += k; }
  }
  return { steps: out, run: at, silent: !out.some((s) => s.step.hits.length), k: out[0]?.k ?? 1, even: out.every((s) => s.k === out[0].k) };
}

// ---------- samples ----------
// slot -> { hits, heard: the longest it sounds in seconds before its drum track's next certain hit (null: to its end) }
function sampleUse(entries) {
  const use = new Map();
  for (const e of entries) {
    for (let t = 4; t < 8; t++) for (const p of e.played[t]) for (const i of orderOf(p)) for (const h of p.steps[i].hits.slice(0, 1)) {
      if (h.sample == null) continue;
      const u = use.get(h.sample) ?? { hits: 0, heard: 0 };
      u.hits++; use.set(h.sample, u);
    }
    const song = { ...e.song, scenes: e.song.scenes.map((s) => ({ ...s })) }, order = e.parts.map((p, i) => { song.scenes[i] = { ...e.song.scenes[p.scene], chains: p.chains, mask: p.mute }; return i; });
    const sec = 60 / e.tempo / PPQ;
    for (const sceneMutes of e.parts.some((p) => p.mute) ? [false, true] : [false]) {
      const all = renderSong(song, { order, swing: false, sceneMutes }), sure = renderSong(song, { order, swing: false, sceneMutes, chance: 'drop' }).hits;
      for (let t = 4; t < 8; t++) {
        const semis = drumPitchSemis(e.proj.drumConfigs[t - 4].pitch), cuts = sure.filter((h) => h.track === t).map((h) => h.tick);
        let c = 0;
        for (const h of all.hits) {
          if (h.track !== t || h.sample == null) continue;
          while (c < cuts.length && cuts[c] <= h.tick) c++;
          const next = c < cuts.length ? cuts[c] : cuts.length ? cuts[0] + all.length : null, u = use.get(h.sample);
          if (next === null) u.heard = null; else if (u.heard !== null) u.heard = Math.max(u.heard, (next - h.tick) * sec * 2 ** (semis / 12));
        }
      }
    }
  }
  return use;
}
// The pack's samples the projects play, read and cut: [{ slot, name, hits, kind, rate, x, full, secs, cut }]; error: why there is no sound
export async function loadSamples(entries) {
  const { pack } = entries[0], out = [];
  for (const [slot, u] of [...sampleUse(entries)].sort((a, b) => b[1].hits - a[1].hits)) {
    const s = pack.samples[slot], name = s?.name || `Sample ${slot + 1}`, row = { slot, name, hits: u.hits, kind: drumKind(name) };
    out.push(row);
    if (!s?.present) { row.empty = true; row.error = 'empty in the pack, so silent on the Circuit too'; continue; }
    try {
      const { rate, x } = readWav(await pack.zip.get(s.url)()), whole = trimTail(x, rate);
      row.rate = rate; row.full = whole.length / rate;
      row.cut = u.heard !== null && u.heard + 0.03 < row.full;
      row.x = row.cut ? cutAt(whole, rate, u.heard) : whole;
      row.secs = row.x.length / rate;
    } catch (e) { row.error = `could not be read (${e.message})`; }
  }
  return out;
}
// Which samples go into a bank with `room` bytes and `places` free, at one rate: the most played first, those over maxLen after the
// others. -> [{ row, use: 'own' | 'stand-in' | 'none', kind, why }]
function choose(rows, rate, { room, places, maxLen, standIns, kitBank }) {
  const kits = new Set(), out = new Map();
  let used = 0, n = 0;
  const add = (bytes) => { if (used + bytes > room || n >= places) return false; used += bytes; n++; return true; };
  const other = (row, why) => {
    const k = standIns && !row.empty && row.kind;
    if (k && (kits.has(k) || add(samplesBytes([kitBank[STAND_IN[k]]])))) { kits.add(k); out.set(row, { row, use: 'stand-in', kind: k, why }); } else out.set(row, { row, use: 'none', why });
  };
  for (const row of [...rows.filter((r) => !(r.secs > maxLen)), ...rows.filter((r) => r.secs > maxLen)]) {
    if (row.error) other(row, row.error);
    else if (add(bytesFor(Math.ceil((row.x.length - 1) * Math.min(1, rate / row.rate))))) out.set(row, { row, use: 'own' });
    else other(row, 'no room left');
  }
  return rows.map((r) => out.get(r));
}

// ---------- patterns ----------
// One drum track's (or synth's) steps in a window of the song, as notes: { at: ticks from the window's start (24 a sixteenth), ... }
function windowOf(src, from, len) {
  const out = [];
  if (!src.run) return out;
  for (let base = Math.floor(from / src.run) * src.run; base < from + len - 1e-6; base += src.run) for (const s of src.steps) {
    const at = base + s.at - from;
    if (at > -1e-6 && at < len - 1e-6 && s.step.hits.length) out.push({ at: at * 24, k: s.k, step: s.step });
  }
  return out;
}
const condOf = (prob, sure) => (sure || prob >= 7 ? 0 : Math.round((prob + 1) * 12.5));

// Puts events ({ at, ... }) on steps of k sixteenths. put(step, nudge, event, own) says false when the step is taken.
// A nudge reaches half a step, or a quarter when steps are 32nds (the firmware halves it there).
function onGrid(events, k, n, loops, put, loss) {
  const T = 24 * k, max = k === 0.5 ? T / 4 : T / 2, code = (d) => Math.round(clamp(d, -max, max) * 12 / max) || 0;
  for (const ev of events) {
    let i = Math.floor((ev.at + T / 2 - T / 24) / T + 1e-9), d = ev.at - i * T;
    const back = () => { i = Math.floor(ev.at / T + 1e-9); d = ev.at - i * T; };
    if (i >= n && !loops) back();
    let ok = put(i % n, code(d), ev);
    if (!ok && Math.floor(ev.at / T + 1e-9) !== i) { back(); ok = put(i % n, code(d), ev); }
    if (!ok) { loss.merged++; continue; }
    const off = Math.abs(d) - max;
    if (off > 2) { loss.early++; loss.ticks += off; }
  }
}
const apart = (a, b, k) => Math.abs(a - b) * (k === 0.5 ? 0.25 : k);      // two nudges, in ticks
// Synth steps: up to 4 notes, one velocity, length and nudge each.
function synthSteps(wins, k, n, loops, ctx, loss) {
  const steps = Array(n).fill(null), notes = [];
  for (const w of wins) for (const s of w.list) for (const h of s.step.hits) {
    if (h.held) continue;
    notes.push({ at: s.at + h.micro * 4 * s.k, note: clamp(h.note + ctx.transpose, 1, 127), vel: h.vel, len: (h.gate + (h.tie ? 1.5 : 0) + (h.more ?? 0)) * 4 / 6 * s.k / k, cond: condOf(s.step.prob, ctx.sure) });
  }
  notes.sort((a, b) => a.at - b.at);
  const at = new Map();
  onGrid(notes, k, n, loops, (i, nudge, ev) => {
    const c = steps[i];
    if (!c) { steps[i] = { all: [ev], nudge, cond: ev.cond }; at.set(i, ev.at); return true; }
    if (c.all.some((x) => x.note === ev.note)) return false;
    if (nudge !== c.nudge) { loss.shifted++; loss.ticks += apart(nudge, c.nudge, k); if (Math.abs(nudge) < Math.abs(c.nudge)) c.nudge = nudge; }
    c.all.push(ev);
    return true;
  }, loss);
  return steps.map((c) => {
    if (!c) return null;
    let it = c.all.sort((a, b) => a.note - b.note);
    if (it.length > 4) { loss.chord += it.length - 4; it = [it[0], it.at(-1), ...it.slice(1, -1).sort((a, b) => b.vel - a.vel || a.note - b.note).slice(0, 2)]; }
    return { notes: it.map((x) => x.note).sort((a, b) => a - b), vel: clamp(Math.max(...it.map((x) => x.vel)), 1, 127), len: lenCode(Math.max(1, Math.round(Math.max(...it.map((x) => x.len))))), nudge: c.nudge, cond: c.cond };
  });
}
// Drum steps. Each source (a Circuit drum track) plays one hit a step; two sources may share a step.
function drumSteps(wins, k, n, loops, ctx, loss) {
  const steps = Array(n).fill(null), T = 24 * k;
  for (const w of wins) {
    const list = [];
    for (const s of w.list) {
      const key = w.keyOf(s.step.hits[0].sample);
      if (key === undefined) { loss.silent++; continue; }
      // A roll: its hits within one of our steps become that step's ratchet.
      const cells = new Map();
      for (const h of s.step.hits) { const p = s.at + h.micro * 4 * s.k, c = Math.floor(p / T + 1e-9); if (cells.has(c)) cells.get(c).push(p); else cells.set(c, [p]); }
      for (const ps of cells.values()) {
        const count = ps.length, r = T / count;
        if (count > 1 && ps.some((p, j) => Math.abs(p - ps[0] - j * r) > 3)) { loss.rolls++; loss.ticks += 2; }
        list.push({ at: ps[0], key, vel: clamp(s.step.hits[0].vel, 1, 127), cond: condOf(s.step.prob, ctx.sure), comp: count > 1 ? L.SC_MULTIPLY : 0, cval: count > 1 ? count - 1 : 0 });
      }
    }
    const mine = Array(n).fill(false), tick = (ev) => { const m = ev.at % T; return m < 1e-6 || T - m < 1e-6; };
    list.sort((a, b) => tick(b) - tick(a) || a.at - b.at);     // (a late hit never takes the place of the next step's own)
    onGrid(list, k, n, loops, (i, nudge, ev) => {
      if (mine[i]) return false;
      mine[i] = true;
      const hit = { key: ev.key, vel: ev.vel, cond: ev.cond, comp: ev.comp, cval: ev.cval };
      if (!steps[i]) { steps[i] = { hits: [hit], nudge }; return true; }
      const c = steps[i];
      if (nudge !== c.nudge) { const d = apart(nudge, c.nudge, k); if (d > 2) loss.shifted++; loss.ticks += d; if (Math.abs(nudge) < Math.abs(c.nudge)) c.nudge = nudge; }
      c.hits.push(hit);
      return true;
    }, loss);
  }
  return steps;
}
const newLoss = () => ({ merged: 0, early: 0, shifted: 0, rolls: 0, chord: 0, silent: 0, ticks: 0 });
const cost = (l) => l.merged * 60 + l.ticks + l.chord * 0.01;
const gcd = (a, b) => (b ? gcd(b, a % b) : a);
const lcm = (a, b) => { const x = Math.round(a * 6), y = Math.round(b * 6); return x / gcd(x, y) * y / 6; };

// The best pattern for these sources over `len` sixteenths from `from`; whole: the window is the whole part, so a shorter pattern may loop.
function fit(srcs, from, len, { drums, swing, only, ctx }) {
  const live = srcs.filter((s) => !s.silent);
  if (!live.length) return { steps: [], n: 16, k: 1, groove: 0, loss: newLoss(), empty: true };
  const loop = live.reduce((a, s) => lcm(a, s.run), live[0].run), own = [...new Set(live.filter((s) => s.even).map((s) => s.k))];
  let best = null;
  const tries = [];
  for (const looping of [true, false]) {
    const size = looping ? loop : len, loops = looping && (loop < len - 1e-6 || only);
    if (looping && (Math.abs(from / loop - Math.round(from / loop)) > 1e-6 || (loop > len + 1e-6 && !only))) continue;
    for (const k of [...new Set([...own, 1, 0.5, 2, 4])]) if (SCALES[k] !== undefined) { const n = size / k; if (Math.abs(n - Math.round(n)) < 1e-6 && n >= 1 && n <= L.steps) tries.push([size, k, Math.round(n), loops]); }
  }
  for (const [size, k, n, loops] of tries) {
    const loss = newLoss(), wins = live.map((s) => ({ keyOf: s.keyOf, list: windowOf(s, from, size) }));
    const steps = (drums ? drumSteps : synthSteps)(wins, k, n, loops, ctx, loss), c = cost(loss);
    if (!best || c < best.cost - 1e-6) best = { steps, n, k, groove: own.includes(k) || k === 1 ? swing : 0, loss, cost: c };
    if (best.cost === 0) break;
  }
  return best;                                                // (null: nothing fits 64 steps)
}

// ---------- one project ----------
// Joins notes tied to the same note where they end: the first one holds on, the others don't start again.
function joinTies(steps) {
  const out = steps.map((s) => ({ ...s, step: { ...s.step, hits: s.step.hits.map((h) => ({ ...h })) } }));
  const hits = out.flatMap((s) => s.step.hits.map((h) => ({ h, at: s.at + h.micro * s.k / 6, k: s.k / 6, prob: s.step.prob }))).filter((x) => x.h.gate != null);
  for (const a of hits) {
    if (a.h.held || !a.h.tie) continue;
    let end = a.at + a.h.gate * a.k, tie = true, more = 0;
    while (tie) {
      const b = hits.find((x) => x !== a && !x.h.held && x.h.note === a.h.note && x.at > a.at && Math.abs(x.at - end) < 1e-6 && x.prob >= 7);
      if (!b) break;
      b.h.held = true; more += b.h.gate * b.k; end += b.h.gate * b.k; tie = b.h.tie;
    }
    if (more) { a.h.more = more / a.k; a.h.tie = tie; }
  }
  return out;
}
const stepKey = (s) => (!s ? '' : s.hits ? `${s.nudge}:${s.hits.map((h) => `${h.key},${h.vel},${h.cond},${h.comp},${h.cval}`).join('/')}` : `${s.notes},${s.vel},${s.len},${s.nudge},${s.cond}`);
const what = (s) => (!s ? '' : (s.notes ?? s.hits.map((h) => h.key).sort()).join());

// blocks: cut a long part into scenes of four bars whenever that keeps more of it, not only when it has to be.
function layOut(e, host, kits, opts, blocks) {
  const lost = newLoss(), pats = Array.from({ length: 7 }, () => []), keys = pats.map(() => new Map()), scenes = [], song = [], over = new Set(), warn = { scenes: false };
  const only = e.parts.length === 1, swing = clamp(Math.round((e.song.swing - 50) * 3.3), -99, 99);
  const ctxOf = (t) => ({ sure: opts.sure, transpose: e.sounds[t]?.transpose ?? 0 });
  // The same pattern once; with all 8 in use, the one most like it.
  const pattern = (t, f) => {
    if (f.empty) return -1;
    const k = `${f.n},${f.k},${f.groove}|${f.steps.map(stepKey).join('|')}`;
    if (keys[t].has(k)) return keys[t].get(k);
    let at = pats[t].length;
    if (at < L.patterns) pats[t].push(f);
    else {
      over.add(k + t);
      const far = (p) => { let d = Math.abs(p.n * p.k - f.n * f.k) * 4; const m = Math.max(p.n, f.n); for (let i = 0; i < m; i++) if (what(p.steps[Math.floor(i * f.k / p.k) % p.n]) !== what(f.steps[i % f.n])) d++; return d; };
      at = pats[t].reduce((b, p, i) => (far(p) < far(pats[t][b]) ? i : b), 0);
      lost.replaced = (lost.replaced ?? 0) + 1;
    }
    keys[t].set(k, at);
    return at;
  };
  const addScene = (row, mute, kmute, bars) => {
    const id = [row, mute, kmute].join('|');
    let i = scenes.findIndex((s) => s.id === id);
    if (i < 0) { if (scenes.length >= L.scenes) return false; i = scenes.push({ id, row, mute, kmute }) - 1; }
    if (song.length >= L.slots) return false;
    song.push({ scene: i, bars });
    return true;
  };
  for (const part of e.parts) {
    const src = part.chains.map((c, t) => { const s = chainOf(e, t, c); if (t < 4) s.steps = joinTies(s.steps); else s.keyOf = (x) => kits.keyOf[t - 4].get(x); return s; });
    const span = Math.max(...src.map((s) => s.run)) || 16, muted = (t) => (part.mute >> t) & 1;
    const groups = Array.from({ length: 7 }, (_, t) => (t - 4 === host ? [src[t], src[DRUM4]] : [src[t]]));
    let mute = 0; const kmute = [0, 0, 0, 0];
    groups.forEach((g, t) => {
      if (g.length === 1) mute |= muted(t) << t;
      else if (muted(t) && muted(DRUM4)) mute |= 1 << t;
      else if (muted(t) || muted(DRUM4)) kmute[t - 4] = kits.keys[t - 4].reduce((m, k, i) => ((k.from === DRUM4) === !!muted(DRUM4) ? m | (1 << i) : m), 0);
    });
    const go = (from, len) => groups.map((g, t) => fit(g, from, len, { drums: t >= 4, swing, only, ctx: ctxOf(t) }));
    const count = (fits) => fits.forEach((f) => { for (const [k, v] of Object.entries(f.loss)) lost[k] += v; });
    // One scene for the part when every track fits 64 steps.
    const len = Math.ceil(span / 16 - 1e-6) * 16;
    let fits = go(0, only ? span : len);
    if (only && fits.some((f) => !f)) fits = go(0, len);
    const cuts = Array.from({ length: Math.ceil(len / 64) }, (_, i) => [i * 64, Math.min(64, len - i * 64)]);
    let fine = null;
    if (!fits.every(Boolean) || (blocks && cuts.length > 1 && fits.some((f) => f.loss.merged || f.loss.ticks))) {
      fine = cuts.map(([from, n]) => go(from, n));
      const total = (list) => list.reduce((a, f) => a + cost(f.loss), 0);
      if (fits.every(Boolean) && total(fine.flat()) >= total(fits)) fine = null;
    }
    if (!fine) { count(fits); if (!addScene(fits.map((f, t) => pattern(t, f)), mute, kmute, len / 16)) { warn.scenes = true; break; } continue; }
    const ok = fine.every((f, i) => { count(f); return addScene(f.map((x, t) => pattern(t, x)), mute, kmute, cuts[i][1] / 16); });
    if (!ok) { warn.scenes = true; break; }
  }
  return { host, pats, scenes, song, lost, over: over.size, cutShort: warn.scenes };
}

// Which key plays which sample. The host (0-2, or null) plays Drum 4 too: its samples come after the host's own.
function planKeys(e, host, place) {
  const keys = [[], [], []], keyOf = Array.from({ length: 4 }, () => new Map()), full = [];
  for (const d of [0, 1, 2, 3]) {
    const t = d === 3 ? host : d;
    if (t == null || (d === 3 && host === null)) continue;
    const n = new Map();
    for (const p of e.played[4 + d]) for (const i of orderOf(p)) { const h = p.steps[i].hits[0]; if (h) n.set(h.sample, (n.get(h.sample) ?? 0) + 1); }
    const def = e.song.tracks[4 + d].defaultSample, at = new Map();
    for (const slot of [...n.keys()].sort((a, b) => (b === def) - (a === def) || n.get(b) - n.get(a))) {
      const p = place.get(slot);
      if (!p) continue;
      const same = at.get(p.id);
      if (same !== undefined) { keyOf[d].set(slot, same); continue; }
      if (keys[t].length >= L.keys) { full.push(slot); continue; }
      at.set(p.id, keys[t].length); keyOf[d].set(slot, keys[t].length);
      keys[t].push({ ...p, slot, from: 4 + d });
    }
  }
  return { keys, keyOf, full };
}
// drum4: 'auto', 0-2 (that drum track plays it), or null (left out)
function planProject(e, place, opts) {
  const pick = opts.drum4 === undefined ? 'auto' : opts.drum4, needs = usesDrum4(e);
  const hosts = !needs || pick === null ? [null] : pick === 'auto' ? [2, 1, 0] : [pick];
  let best = null;
  for (const h of hosts) for (const blocks of [false, true]) {
    const kits = planKeys(e, h, place), lay = layOut(e, h, kits, opts, blocks);
    // hits lost for want of a key are counted as silent; a pattern swapped for another is the worst
    const c = cost(lay.lost) + (lay.lost.silent + (lay.lost.replaced ?? 0) * 8) * 60 + (lay.cutShort ? 1e5 : 0) + (kits.keys[h]?.some((k) => k.from !== DRUM4) ? 1 : 0);
    if (!best || c < best.cost) best = { ...lay, kits, cost: c };
  }
  return { ...best, drum4: needs ? (best.host === null ? 'left out' : best.kits.keys[best.host].some((k) => k.from !== DRUM4) ? 'shares' : 'takes') : 'unused' };
}

// ---------- the whole plan ----------
// Room for samples beside those the user's backup must keep: { bytes, places }
function roomIn(base, slots) {
  const bank = bankOf(base);
  let keep = presetSamples(base);
  for (let s = 0; s < L.projects && keep; s++) if (!slots.includes(s) && hasProject(base, s)) { try { projectSamples(readProject(base, s)).forEach((x) => keep.add(x)); } catch { keep = null; } }
  const kept = keep ? bank.filter((_, i) => keep.has(i)) : bank;
  return { bank, keep, bytes: BANK.bytes - samplesBytes(kept) - 4096, places: BANK.samples - kept.length };
}
// items: [{ e: readEntry(), slot: 0-2, drum4, sounds: [null (the pack's patch, or a plain one) or a minitraxgm.json sound] }]
// opts: { base (a backup or emptyBase), kitBank, gm, rate ('auto' or Hz), maxLen (seconds), standIns, sure (tests: every chance step plays) }
export async function planPack(items, opts) {
  const { base, kitBank, kit, rate = 'auto', maxLen = 1.5, standIns = true } = opts;
  const rows = opts.rows ?? await loadSamples(items.map((i) => i.e)), room = roomIn(base, items.map((i) => i.slot));
  let picked = null, at = 0, bank = null, own = null, less = 0;
  for (;;) {
    const lim = { room: room.bytes - less, places: room.places, maxLen, standIns, kitBank };
    if (rate === 'auto') {                                    // 16 kHz only when it saves samples
      const lost = (c) => c.filter((x) => x.use !== 'own' && !x.row.empty).reduce((n, x) => n + x.row.hits, 0), a = choose(rows, RATES[0], lim), b = choose(rows, RATES[1], lim);
      [picked, at] = lost(b) < lost(a) ? [b, RATES[1]] : [a, RATES[0]];
    } else { picked = choose(rows, rate, lim); at = rate; }
    own = new Map(picked.filter((x) => x.use === 'own').map(({ row }) => {
      const to = Math.min(at, row.rate), made = (row.made ??= {})[to] ??= bankSample(row.name, resample(row.x, row.rate, to), to);
      return [row.slot, made];
    }));
    const kits = [...new Set(picked.filter((x) => x.use === 'stand-in').map((x) => STAND_IN[x.kind]))];
    const list = [...[...own.values()].map((m) => m.entry), ...kits.map((k) => kitBank[k])];
    bank = list.length ? planBank(room.bank, list, list.map((_, i) => i), room.keep) : { list: room.bank, at: {}, freed: [] };
    if (bank) { bank.kits = kits; break; }
    less += 4096;                                              // (the bank's windows leave a little unused)
    if (less > room.bytes) throw new Error('there is no room for samples beside those in your backup.');
  }
  const place = new Map();
  [...own].forEach(([slot, m], i) => place.set(slot, { id: `o${slot}`, sample: bank.at[i], gain: m.gain }));
  for (const x of picked) if (x.use === 'stand-in') { const k = STAND_IN[x.kind]; place.set(x.row.slot, { id: `k${k}`, sample: bank.at[own.size + bank.kits.indexOf(k)], gain: 10 ** ((kit.samples[k].gain + 3) / 20) }); }
  const projects = items.map((it) => {
    const { e } = it;
    e.sounds = [0, 1, 2, 3].map((t) => soundOf(e, t, it.sounds?.[t], opts.gm));
    return { ...it, ...planProject(e, place, { drum4: it.drum4, sure: opts.sure }) };
  });
  return { projects, samples: picked, rate: at, bank, rows, room };
}

// The sound of tracks 1 to 4: the project's own patch as a knit voice; MIDI 1 and 2 played other instruments, so a GM sound.
export const midiDefault = (e, t) => { const n = e.played[t].flatMap((p) => p.steps.flatMap((s) => s.hits.map((h) => h.note))); return n.length && n.reduce((a, b) => a + b, 0) / n.length < 52 ? 38 : 90; };
function soundOf(e, t, pick, gm) {
  const patch = t < 2 ? [e.proj.synth1Patch, e.proj.synth2Patch][t] : null;
  if (patch && pick == null) { const k = toKnit(patch); return { ...k, name: patchName(patch), patch: true }; }
  const s = gm.sounds[pick ?? midiDefault(e, t)];
  return { par: s.par, name: s.short, label: s.name, transpose: 0, notes: [], poly: e.played[t].some((p) => p.steps.some((x) => x.hits.length > 1)) };
}

// ---------- writing ----------
const FADER = (v) => (v <= 0 ? 0 : 100 * (v / 100) ** (1 / 3));                     // the Circuit's level is linear, the FM-1's fader a cube
const KEY_VOL = (g) => { const db = 20 * Math.log10(Math.max(g, 1e-4)); return clamp(76 + (db < 0 ? db * 2.5 : db * 2.55), 1, 127); };
const KEY_DECAY = (v) => { const s = drumDecaySeconds(v); return s === null ? 127 : clamp(Math.log2(2 * s / 0.001) * 127 / 13.2877, 1, 126); };
const SENDS = [0, 1, 6, 7];                                                          // S1 S2 D1-D4 M1 M2 in the Circuit's lists

// Writes the plan into `base` (changed); blank: data/minitrax-base.mtx, whose project 1 is an empty one.
export function writePack(base, blank, plan, { order, loop = true }) {
  if (plan.bank.list.length) setBank(base, writeBank(plan.bank.list));
  const start = readProject(blank, 0);
  for (const pr of plan.projects) {
    const { e } = pr, p = cloneProject(start), { fx, mixerLevels, mixerPans, drumConfigs } = e.proj, wet = (list, i) => (fx.fxBypass ? 0 : list[i]);
    setTempo(p, e.tempo);
    for (let t = 0; t < 4; t++) {
      if (!e.hits[t]) continue;
      const s = e.sounds[t];
      order.forEach((name, k) => { if (s.par[name] !== undefined) setPar(p, t, k, s.par[name]); });
      setPar(p, t, L.TP.O2FINE, s.par.O2FINE ?? 64);
      if (s.poly && s.par.VMODE) { setPar(p, t, L.TP.VMODE, 0); setPar(p, t, L.TP.PORTA, 0); }
      setPar(p, t, L.TP.LEVEL, FADER(mixerLevels[t])); setPar(p, t, L.TP.PAN, mixerPans[t]);
      setPar(p, t, L.TP.SEND1, wet(fx.delaySends, SENDS[t])); setPar(p, t, L.TP.SEND2, wet(fx.reverbSends, SENDS[t]));
      setName(p, t, s.name);
    }
    pr.kits.keys.forEach((keys, d) => {
      if (!keys.length) return;
      setName(p, 4 + d, e.song.sampleName(keys[0].slot));
      keys.forEach((k, j) => {
        const c = drumConfigs[k.from - 4], i = k.from - 2;
        const set = { MODEL: L.DM_SAMPLE, SAMPLE: L.firstSample + k.sample, PITCH: 64 + clamp(drumPitchSemis(c.pitch), -24, 24), VOLUME: c.level ? KEY_VOL(c.level / 100 * k.gain) : 0, PAN: c.pan,
          DECAY: KEY_DECAY(c.decay), MODE: L.PM_CHOKE1 + (k.from === DRUM4 ? 1 : 0), SEND1: wet(fx.delaySends, i), SEND2: wet(fx.reverbSends, i) };
        for (const [name, v] of Object.entries(set)) setPar(p, 4 + d, drumPar(j, L.DP[name]), v);
      });
    });
    const lanes = [], hits = [];
    pr.pats.forEach((list, t) => list.forEach((f, n) => {
      const steps = f.steps.map((s) => {
        if (!s?.hits) return s;
        const plain = s.hits.find((h) => !h.cond && !h.comp) ?? s.hits[0];
        return { keys: s.hits.map((h) => h.key), vel: Math.max(...s.hits.map((h) => h.vel)), nudge: s.nudge, cond: plain.cond, comp: plain.comp, cval: plain.cval };
      });
      setPattern(p, t, n, { steps, len: f.n, drums: t >= 4, scale: SCALES[f.k], groove: f.groove });
      if (t < 4) return;
      for (let key = 0; key < L.keys; key++) {
        const vel = {}, own = {}; let worth = 0;
        f.steps.forEach((s, i) => {
          const h = s?.hits.find((x) => x.key === key), st = steps[i];
          if (!h) return;
          if (st.vel - h.vel > 5) { vel[i] = h.vel; worth += st.vel - h.vel; }
          if (h.cond !== st.cond || h.comp !== st.comp || h.cval !== st.cval) {
            let x = hits.findIndex((y) => y.cond === h.cond && y.comp === h.comp && y.cval === h.cval);
            if (x < 0 && hits.length < L.hits) x = hits.push({ cond: h.cond, comp: h.comp, cval: h.cval }) - 1;
            if (x >= 0) own[i] = x;
          }
        });
        if (worth) lanes.push({ trk: t, pat: n, param: L.LANE_VEL0 + key, vals: vel, worth });
        if (Object.keys(own).length) lanes.push({ trk: t, pat: n, param: L.LANE_HIT0 + key, vals: own, worth: 1e6 });
      }
    }));
    setLanes(p, lanes.sort((a, b) => b.worth - a.worth)); setHits(p, hits);
    // A silent track plays an empty pattern, so its last notes ring out; with all 8 in use it is muted.
    const empty = pr.pats.map((list, t) => { if (list.length >= L.patterns) return -1; if (list.length) setPattern(p, t, list.length, { steps: [], len: 16, drums: t >= 4 }); return list.length; });
    setSong(p, pr.scenes.map(({ row, mute, kmute }) => ({ pats: Array.from({ length: L.seqTracks }, (_, t) => (t >= row.length ? 0 : row[t] >= 0 ? row[t] : Math.max(0, empty[t]))), kmute,
      mute: row.reduce((m, n, t) => (n < 0 && empty[t] < 0 ? m | (1 << t) : m), mute) })), pr.song.length > 1 ? pr.song : [], loop);
    writeProject(base, pr.slot, p);
  }
  const sectors = [0, 1, 2].map((s) => sectorsOf(base, s)), total = sectors.reduce((a, b) => a + b, 0);
  if (total > L.sectors) throw new Error('the three projects together are too big for the FM-1. Convert fewer projects.');
  openFirst(base, Math.min(...plan.projects.map((x) => x.slot)));
  return { mtx: base, roomToSave: total + Math.max(...sectors) <= L.sectors };
}
