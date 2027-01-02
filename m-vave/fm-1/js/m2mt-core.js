// SPDX-License-Identifier: MPL-2.0
// MIDI2MiniTrax: a parsed MIDI file (novation/circuit/js/midifile.js) to MiniTraxFM projects in an .mtx.
// arrange() cuts the song into blocks of up to 64 steps, finds the ones that repeat and lays them out as patterns,
// scenes and song parts, over one project or several. buildMtx() writes those into a backup. The page is m2mt-app.js,
// the file's layout mtx-format.js. No DOM here: tests/m2mt_check.mjs runs it.
import { stepsPerBar, barQuarters } from '../../../novation/circuit/js/midifile.js?v=20261224mt';
import { LAYOUT as L, BANK, readProject, cloneProject, writeProject, clearProject, openFirst, hasProject, sectorsOf, setTempo, setName, setPar, drumPar,
  setPattern, setVelocityLanes, setSong, lenCode, bankOf, writeBank, setBank, projectSamples, presetSamples } from './mtx-format.js?v=20270102a';

export const VERSION = '0.3';
export const SYNTHS = 4, DRUMS = 'D', DRUM_TRACK = 4;           // tracks 1-4; the kit's three from track 5 (4 from 0)
const TICKS = 24;                                                // a sixteenth
const PANS = { 'closed hat': 74, 'pedal hat': 74, 'open hat': 74, ride: 52, crash: 50, tambourine: 48, cabasa: 82 };
const KIT_DB = 3, KIT_REVERB = 14, DRUM_NAMES = ['kick snare', 'hats cymb', 'toms perc'];

// ---------- which part goes where ----------
const isBass = (s) => (s.program >= 32 && s.program <= 39) || (s.range[1] <= 55 && s.notes.length > 8);
// The drums, one bass and the busiest others, on tracks 1-4 in the file's order: { source id: 0-3 or 'D' }
export function defaultAssign(song) {
  const out = {}, inst = song.sources.filter((s) => !s.isDrum && s.notes.length).sort((a, b) => b.notes.length - a.notes.length);
  const bass = inst.find(isBass), picked = [...new Set([...(bass ? [bass] : []), ...inst])].slice(0, SYNTHS);
  song.sources.filter((s) => picked.includes(s)).forEach((s, k) => { out[s.id] = k; });
  for (const s of song.sources) if (s.isDrum && s.notes.length) out[s.id] = DRUMS;
  return out;
}
export const partsOn = (song, assign, k) => song.sources.filter((s) => s.notes.length && assign[s.id] === k);
export const defaultProgram = (song, assign, k) => { const s = partsOn(song, assign, k)[0]; return s && s.program >= 0 && s.program < 128 ? s.program : 0; };

// Levels and pans from the file's volume (CC 7, 11) and pan (CC 10): the loudest track at 100. A MIDI volume's gain is its
// square, the FM-1 fader's its cube.
const volumeOf = (s) => ((s.cc?.[7] ?? 100) / 127) * ((s.cc?.[11] ?? 127) / 127);
export function defaultMix(song, assign) {
  const vol = (k) => Math.max(0, ...partsOn(song, assign, k).map(volumeOf));
  const keys = [0, 1, 2, 3, DRUMS], top = Math.max(...keys.map(vol)) || 1;
  return Object.fromEntries(keys.map((k) => [k, { level: Math.max(25, Math.round(100 * (vol(k) / top) ** (2 / 3))), pan: k === DRUMS ? 64 : partsOn(song, assign, k)[0]?.cc?.[10] ?? 64 }]));
}

// ---------- the kit ----------
export const drumTarget = (kit, note, map = {}) => { const m = note in map ? map[note] : note; return m === '' || m == null || !kit.notes[m] ? null : +m; };
// GM drum notes -> keys of the three drum tracks: { keys: [[{ sample, pitch, vol, pan, choke }]] x3, at: { note: [track, key] }, lost: [notes] }
export function planKit(kit, counts, map = {}) {
  const keys = [[], [], []], at = {}, lost = [], id = (x) => `${x.sample},${x.pitch},${x.choke}`;
  for (const note of Object.keys(counts).map(Number).sort((a, b) => counts[b] - counts[a])) {
    const m = drumTarget(kit, note, map);
    if (m == null) { if (!(note in map)) lost.push(note); continue; }
    const k = kit.notes[m], s = kit.samples[k.sample];
    const key = { sample: k.sample, pitch: k.pitch, choke: k.choke, vol: Math.max(0, Math.min(127, Math.round(76 + (KIT_DB + s.gain) * 127 / 50))), pan: PANS[s.name] ?? 64 };
    // its own track; when that has its 11 keys, another with room (hats stay together: they cut each other off)
    const same = keys.findIndex((list) => list.some((x) => id(x) === id(key)));
    const t = same >= 0 ? same : [k.track - 1, 2, 1, 0].find((x, i) => keys[x].length < L.keys && (i === 0 || !k.choke));
    if (t === undefined) { lost.push(note); continue; }
    if (same < 0) keys[t].push(key);
    at[note] = [t, keys[t].findIndex((x) => id(x) === id(key))];
  }
  return { keys, at, lost };
}

// ---------- blocks ----------
// Sixteenths in a block: whole 16s (a song part counts those), at most 64 steps, on the song's bar lines when that is possible.
export function blockLength(timeSig, half) {
  const cap = half ? 32 : 64, bar = stepsPerBar(timeSig);
  for (let b = cap; bar && b >= 16; b -= 16) if (b % bar === 0 || bar % b === 0) return { block: b, onBars: true };
  return { block: cap, onBars: false };
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// notes: [{ t (ticks, 24 a sixteenth), dur, vel, note or key }] of one track -> Map step -> { t, items }
function toSteps(notes, T, perBlock, drums, lost) {
  const cells = new Map(), what = (n) => (drums ? n.key : n.note);
  const native = (t) => { let i = Math.round(t / T); if (i > 0 && i % perBlock === 0 && t - i * T < -T / 4) i--; return Math.max(0, i); };
  notes.sort((a, b) => a.t - b.t || a.note - b.note);
  const taken = new Set(notes.map((n) => native(n.t)));
  for (const n of notes) {
    let i = native(n.t), c = cells.get(i);
    if (c) {
      const apart = n.t - c.t > T / 4, twice = c.items.some((x) => what(x) === what(n));
      if (apart && (twice || !drums)) {                        // a second note within the step: on the next one if that is free
        if (!taken.has(i + 1) && !cells.has(i + 1) && (i + 1) % perBlock) { i++; c = null; } else if (twice || n.dur < T) { lost.fast++; continue; }
      } else if (twice) { const x = c.items.find((y) => what(y) === what(n)); x.dur = Math.max(x.dur, n.dur); x.vel = Math.max(x.vel, n.vel); continue; }
    }
    if (c) c.items.push({ ...n }); else cells.set(i, { t: n.t, items: [{ ...n }] });
  }
  return cells;
}
function finishStep(i, c, T, half, drums, lost) {
  let it = c.items;
  const lead = drums ? it.reduce((a, b) => (b.vel > a.vel ? b : a)).t : it.reduce((s, n) => s + n.t, 0) / it.length;
  const off = lead - i * T, nudge = clamp(Math.round(half ? off * 4 : off), -12, 12) || 0;   // (half steps nudge half as far: seq.c step_off)
  if (drums) {
    const keys = [...it].sort((a, b) => a.key - b.key);
    return { keys: keys.map((n) => n.key), vels: keys.map((n) => n.vel), vel: Math.max(...keys.map((n) => n.vel)), len: 0, nudge };
  }
  if (it.length > 4) {                                         // the lowest, the highest and the two loudest others
    it = [...it].sort((a, b) => a.note - b.note);
    lost.chord += it.length - 4;
    it = [it[0], it.at(-1), ...it.slice(1, -1).sort((a, b) => b.vel - a.vel).slice(0, 2)];
  }
  const durs = it.map((n) => n.dur).sort((a, b) => a - b);
  return { notes: it.map((n) => n.note).sort((a, b) => a - b), vel: Math.max(...it.map((n) => n.vel)), len: lenCode(Math.round(durs[durs.length >> 1] / (T / 4))), nudge };
}

// How alike two blocks must be to share a pattern: 0 the same; 1 the same notes, about as loud and long; 2 the same notes.
const blockKey = (steps, level) => steps.map((s) => {
  if (!s) return '';
  const w = (s.notes ?? s.keys).join('.');
  return level === 0 ? `${w},${s.vels ?? s.vel},${s.len},${s.nudge}` : level === 1 ? `${w},${s.vel >> 5},${Math.round(Math.log2(s.len || 1))}` : w;
}).join('|');

// Lays blocks[t][b] (null: empty) out from block `from`: as many as one project takes.
function layProject(blocks, count, from, level, bars) {
  const pats = blocks.map(() => []), keys = blocks.map(() => new Map()), scenes = [], parts = [], play = [];
  let b = from;
  for (; b < count; b++) {
    const fresh = [], row = blocks.map((tb, t) => {
      if (!tb[b]) return -1;
      const k = blockKey(tb[b], level);
      if (!keys[t].has(k)) { fresh.push([t, k, b]); return pats[t].length; }
      return keys[t].get(k);
    });
    if (fresh.some(([t]) => pats[t].length >= L.patterns)) break;
    let s = scenes.findIndex((x) => x.every((v, t) => v === row[t]));
    if (s < 0 && scenes.length >= L.scenes) break;
    const joins = s >= 0 && parts.length && parts.at(-1).scene === s && parts.at(-1).bars + bars <= L.slotBars;
    if (!joins && parts.length >= L.slots) break;
    for (const [t, k, at] of fresh) { keys[t].set(k, pats[t].length); pats[t].push({ steps: blocks[t][at], from: at }); }
    if (s < 0) { s = scenes.length; scenes.push(row); }
    if (joins) parts.at(-1).bars += bars; else parts.push({ scene: s, bars });
    play.push(row);
  }
  return { from, to: b, pats, scenes, parts, play };
}

// opts: { assign, kit (minitraxgm-kit.json), drumMap, half (32nd steps), fromBar, bars (0: to the end), exact, max (projects) }
export function arrange(song, opts) {
  const { assign, kit, drumMap = {}, half = false, fromBar = 1, bars = 0, exact = false, max = 1 } = opts;
  const barTicks = barQuarters(song.timeSig) * 4 * TICKS, start = (fromBar - 1) * barTicks, stop = bars ? start + bars * barTicks : Infinity;
  const per = song.ppq / 4 / TICKS, T = half ? TICKS / 2 : TICKS;
  const { block, onBars } = blockLength(song.timeSig, half), perBlock = block * TICKS / T;
  const lost = { fast: 0, chord: 0, drums: [] }, counts = {};
  const events = Array.from({ length: SYNTHS + 3 }, () => []);
  const on = (k) => { const list = partsOn(song, assign, k), top = Math.max(0.01, ...list.map(volumeOf)); return list.map((s) => [s, volumeOf(s) / top]); };
  const take = (list, fn) => { for (const [s, g] of list) for (const n of s.notes) { const t = n.tick / per; if (t >= start - T / 2 && t < stop - T / 2) fn({ t: Math.max(0, t - start), dur: n.dur / per, note: n.note, vel: clamp(Math.round(n.vel * g), 1, 127) }); } };
  take(on(DRUMS), (n) => { counts[n.note] = (counts[n.note] ?? 0) + 1; });
  const plan = planKit(kit, counts, drumMap);
  lost.drums = plan.lost;
  take(on(DRUMS), (n) => { const a = plan.at[n.note]; if (a) events[SYNTHS + a[0]].push({ ...n, key: a[1] }); });
  for (let k = 0; k < SYNTHS; k++) take(on(k), (n) => { for (let left = n.dur, t = n.t; left > 0 || t === n.t; left -= 64 * T, t += 64 * T) events[k].push({ ...n, t, dur: Math.min(left, 64 * T) }); });

  let count = 0;
  const blocks = events.map((list, t) => {
    const drums = t >= SYNTHS, out = [];
    for (const [i, c] of toSteps(list, T, perBlock, drums, lost)) {
      const b = Math.floor(i / perBlock);
      (out[b] ??= Array(perBlock).fill(null))[i % perBlock] = finishStep(i, c, T, half, drums, lost);
      count = Math.max(count, b + 1);
    }
    return out;
  });
  // The strictest way to match blocks that needs the fewest projects.
  const layOut = (level) => { const out = []; for (let b = 0; b < count;) { const p = layProject(blocks, count, b, level, block / 16); out.push(p); b = p.to; } return out; };
  let best = null, level = 0;
  for (const l of exact ? [0] : [0, 1, 2]) { const r = layOut(l); if (!best || r.length < best.length) { best = r; level = l; } if (best.length === 1) break; }
  const projects = best.slice(0, max);
  const poly = events.slice(0, SYNTHS).map((_, t) => { const s = blocks[t].flat().filter(Boolean); return s.filter((x) => x.notes.length > 1).length > s.length / 10; });
  return { projects, needed: best.length, level, block, perBlock, half, onBars, count, done: projects.at(-1)?.to ?? 0, lost, plan, poly, notes: events.map((e) => e.length), fromBar, barTicks };
}

// The arranged song from block `at` on, for the preview: the same patterns and scenes, the parts from there.
export function fromBlock(r, at) {
  const bars = r.block / 16, projects = r.projects.filter((p) => p.to > at).map((p) => {
    const play = p.play.slice(Math.max(0, at - p.from)), parts = [];
    for (const row of play) {
      const scene = p.scenes.findIndex((x) => x.every((v, t) => v === row[t])), last = parts.at(-1);
      if (last?.scene === scene && last.bars + bars <= L.slotBars) last.bars += bars; else parts.push({ scene, bars });
    }
    return { ...p, from: Math.max(p.from, at), play, parts };
  });
  return { ...r, projects };
}

// The arranged song as written, for the tests: [{ key, kind, program, events: [{ tick, dur, note, vel }] }], ppq 96
export function arrangedEvents(r, kit, programs, drumMap = {}) {
  const T = r.half ? TICKS / 2 : TICKS, out = Array.from({ length: SYNTHS + 3 }, (_, t) => ({ key: t, kind: t < SYNTHS ? 'inst' : 'drums', gmProgram: (programs[t] ?? 0) + 1, events: [] }));
  const gmOf = [[], [], []];
  for (const [note, [t, k]] of Object.entries(r.plan.at)) gmOf[t][k] ??= drumTarget(kit, +note, drumMap);
  for (const p of r.projects) p.play.forEach((row, i) => row.forEach((n, t) => {
    if (n < 0) return;
    p.pats[t][n].steps.forEach((s, st) => {
      if (!s) return;
      const tick = Math.max(0, (p.from + i) * r.block * TICKS + st * T + (r.half ? s.nudge / 4 : s.nudge));
      if (t < SYNTHS) { const q = s.len <= 64 ? s.len : (s.len - 48) * 4; for (const note of s.notes) out[t].events.push({ tick, dur: q * T / 4, note, vel: s.vel }); } else s.keys.forEach((k, j) => out[t].events.push({ tick, dur: 6, note: gmOf[t - SYNTHS][k], vel: s.vels[j] }));
    });
  }));
  return out;
}

// ---------- samples ----------
const same = (a, b) => a.n === b.n && a.rate === b.rate && a.adp.length === b.adp.length && a.adp.every((x, i) => x === b.adp[i]);
// Puts the kit samples `need` (from kitBank, indices) into bank. keep: the places something else plays (null: all of them).
// -> { list, at: { kit index: place }, freed: [names] } or null when they don't fit
export function planBank(bank, kitBank, need, keep) {
  const at = {}, list = [...bank], missing = [];
  for (const k of need) { const i = bank.findIndex((s) => same(s, kitBank[k])); if (i >= 0) at[k] = i; else missing.push(k); }
  if (!missing.length) return { list, at, freed: [] };
  const added = [...list, ...missing.map((k) => kitBank[k])];
  if (added.length <= BANK.samples && writeBank(added)) { missing.forEach((k, i) => { at[k] = list.length + i; }); return { list: added, at, freed: [] }; }
  if (!keep) return null;
  // Out of room: the samples nothing plays make way, in place, so the others keep their numbers.
  const mine = new Set(Object.values(at)), free = list.map((_, i) => i).filter((i) => !keep.has(i) && !mine.has(i)), freed = [];
  for (const k of missing) {
    const i = free.shift();
    if (i !== undefined) { freed.push(list[i].name); list[i] = kitBank[k]; at[k] = i; } else { at[k] = list.length; list.push(kitBank[k]); }
  }
  for (const i of free) { if (list.length <= BANK.samples && writeBank(list)) break; freed.push(list[i].name); list[i] = { ...kitBank[0], name: 'free', n: 2, adp: new Uint8Array(1), ck: new Uint8Array(4) }; }
  return list.length <= BANK.samples && writeBank(list) ? { list, at, freed } : null;
}

// ---------- writing ----------
// The places in a backup's bank that something outside `slots` plays (null: nobody knows, so all of them), and those samples.
function placesKept(base, slots) {
  let keep = presetSamples(base);
  for (let s = 0; s < L.projects && keep; s++) {
    if (slots.includes(s) || !hasProject(base, s)) continue;
    try { projectSamples(readProject(base, s)).forEach((x) => keep.add(x)); } catch { keep = null; }   // (saved by another version: keep every sample)
  }
  return keep;
}
export function samplesKept(base, slots) { const keep = placesKept(base, slots), bank = bankOf(base); return keep ? bank.filter((_, i) => keep.has(i)) : bank; }
// base: readMtx() of the user's backup, or of data/minitrax-base.mtx; blank: readMtx() of the latter. Changes `base`.
// opts: { r (arrange's result), slots: [project for each of r.projects], sounds: [minitraxgm.json entry x4], order, mix, tempo, loop,
//   kitBank (the kit's samples as they are to be stored; default: blank's), sampled: { track: { smp (stored), pairs: (place) => [[parameter, value]] } } }
// -> { mtx, freed, roomToSave, at: { place in kitBank, then the sampled tracks' samples in order: place in the bank }, pairs: { track: [[parameter, value]] } }
export function buildMtx(base, blank, opts) {
  const { r, slots, sounds, order, mix, tempo, loop = false, kitBank = bankOf(blank), sampled = {} } = opts;
  const own = Object.keys(sampled).map(Number).filter((t) => r.notes[t]), pool = [...kitBank, ...own.map((t) => sampled[t].smp)];
  const need = [...new Set(r.plan.keys.flat().map((k) => k.sample)), ...own.map((_, i) => kitBank.length + i)];
  const keep = placesKept(base, slots);
  let at = {}, freed = [];
  if (need.length) {
    const plan = planBank(bankOf(base), pool, need, keep);
    if (!plan) throw new Error('the samples do not fit on the FM-1. Pick a lower quality for some in step 3, or leave some out.');
    ({ at, freed } = plan);
    setBank(base, writeBank(plan.list));
  }
  const start = readProject(blank, 0), pairs = Object.fromEntries(own.map((t, i) => [t, sampled[t].pairs(at[kitBank.length + i])]));
  r.projects.forEach((pr, i) => {
    const p = cloneProject(start), used = pr.pats.map((x) => x.length > 0), lanes = [];
    setTempo(p, tempo);
    for (let t = 0; t < SYNTHS; t++) {
      if (!r.notes[t]) continue;
      const s = sounds[t], mono = s.par.VMODE !== 0 && r.poly[t];
      order.forEach((name, k) => setPar(p, t, k, s.par[name]));
      if (mono) { setPar(p, t, L.TP.VMODE, 0); setPar(p, t, L.TP.PORTA, 0); }          // chords on a lead: poly, no glide
      setPar(p, t, L.TP.LEVEL, mix[t].level); setPar(p, t, L.TP.PAN, mix[t].pan); setName(p, t, s.short);
      for (const [par, v] of pairs[t] ?? []) setPar(p, t, par, v);
    }
    r.plan.keys.forEach((keys, d) => {
      const t = DRUM_TRACK + d;
      if (!keys.length) return;
      setPar(p, t, L.TP.LEVEL, mix[DRUMS].level); setName(p, t, DRUM_NAMES[d]);
      keys.forEach((k, j) => {
        const set = { MODEL: L.DM_SAMPLE, SAMPLE: L.firstSample + at[k.sample], PITCH: 64 + k.pitch, VOLUME: k.vol, PAN: k.pan, DECAY: 127, MODE: k.choke ? L.PM_CHOKE1 + k.choke - 1 : L.PM_ONESHOT, SEND1: 0, SEND2: KIT_REVERB };
        for (const [name, v] of Object.entries(set)) setPar(p, t, drumPar(j, L.DP[name]), v);
      });
    });
    pr.pats.forEach((list, t) => list.forEach((pat, n) => {
      const drums = t >= SYNTHS;
      setPattern(p, t, n, { steps: pat.steps, len: r.perBlock, half: r.half, drums });
      if (!drums) return;
      for (let key = 0; key < L.keys; key++) {                                         // hits quieter than their step's loudest
        const vals = {}; let worth = 0;
        pat.steps.forEach((s, st) => { const j = s ? s.keys.indexOf(key) : -1; if (j >= 0 && s.vel - s.vels[j] > 5) { vals[st] = s.vels[j]; worth += s.vel - s.vels[j]; } });
        if (worth) lanes.push({ trk: t, pat: n, key, vals, worth });
      }
    }));
    setVelocityLanes(p, lanes.sort((a, b) => b.worth - a.worth));
    const empty = pr.pats.map((list, t) => { if (list.length >= L.patterns) return -1; if (used[t]) setPattern(p, t, list.length, { steps: [], len: r.perBlock, half: r.half, drums: t >= SYNTHS }); return list.length; });
    // A silent track plays its empty pattern, so its last notes ring out; with all 8 in use it is muted.
    setSong(p, pr.scenes.map((row) => ({ pats: Array.from({ length: L.seqTracks }, (_, t) => (t >= row.length ? 0 : row[t] >= 0 ? row[t] : Math.max(0, empty[t]))), mute: row.reduce((m, n, t) => (n < 0 && empty[t] < 0 ? m | (1 << t) : m), 0) })), pr.parts, loop);
    writeProject(base, slots[i], p);
  });
  const sectors = [0, 1, 2].map((s) => sectorsOf(base, s)), total = sectors.reduce((a, b) => a + b, 0);
  if (total > L.sectors) throw new Error('the three projects together are too big for the FM-1. Clear one of them on the FM-1, or use fewer parts.');
  openFirst(base, slots[0]);
  return { mtx: base, freed, roomToSave: total + Math.max(...sectors) <= L.sectors, at, pairs };
}
// The file to start from without a backup: the 16 GM presets, no samples (a song brings those it plays) and no projects.
export function emptyBase(blank) { const m = { ids: blank.ids, objects: [...blank.objects], sections: blank.sections.filter((s) => s.tag !== 'LSMP').map((s) => ({ ...s })) }; for (let s = 0; s < L.projects; s++) clearProject(m, s); return m; }
export const cloneMtx = (m) => ({ ids: m.ids, objects: m.objects.map((b) => b.slice()), sections: m.sections.map((s) => ({ tag: s.tag, data: s.data })) });
