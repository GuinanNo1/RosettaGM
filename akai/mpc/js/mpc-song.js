// SPDX-License-Identifier: MPL-2.0
// What MIDI2MPC and Circuit2MPC have in common: a song of parts and sequences, written for either kind of MPC.
//   MPC 3 (One, Live, X, Key, XL, Force, MPC 3 Beats): a track per part, keygroups for the instruments, pads for the drums.
//   MPC Sample: it has one program of 128 pads, so every drum and every pitch of an instrument gets a pad of its own.
// Song: { name, tempo, parts: [Part], sequences: [{ name, bars, timeSig, tempo, notes: { part id: [{ time, note, velocity, length }] } }],
//   order: [{ sequence, repeats }] }, times in pulses (960 a quarter).
// Part: { id, name, kind: 'keys' | 'drum', zones | pads (as makeProgram in mpc-format.js), gain (dB), pan (0..1), mono }; a drum
//   part's notes are pads' notes (noteForPad). No DOM here.
import { noteForPad, padForNote, safeName, PPQ } from './mpc-format.js?v=20261226f';

export const TARGETS = { mpc3: { name: 'MPC 3', file: 'mpc3-template.json', bars: 999 }, sample: { name: 'MPC Sample', file: 'mpc-sample-template.json', bars: 128 } };
export const MAX_SEQUENCES = 128, MAX_PADS = 128;
const COLOURS = [0xe0443a, 0x3f7fd9, 0xf2a93b, 0x8a5bd1, 0x2fa8a0, 0xd95f9d, 0x7a9a2e, 0x4b5bd6];

/** How far a note's sample is tuned from the way it was recorded, in semitones. z: the keygroup or pad that plays it. */
export const semitones = (drum, z, note) => (drum ? 0 : note - z.root) + (z.coarse ?? 0) + (z.fine ?? 0) / 100;
export const usedParts = (song) => song.parts.filter((p) => song.sequences.some((s) => s.notes[p.id]?.length));
export const zoneFor = (zones, note) => { const d = (z) => Math.max(0, z.lo - note, note - z.hi); return zones.reduce((a, b) => (d(b) < d(a) ? b : a)); };
/** Ends a note where the same note starts again; of two at once, the louder. */
export function tidy(notes) {
  const last = new Map(), out = [];
  for (const n of [...notes].sort((a, b) => a.time - b.time || a.note - b.note)) {
    const p = last.get(n.note);
    if (p && p.time === n.time) { p.velocity = Math.max(p.velocity, n.velocity); p.length = Math.max(p.length, n.length); continue; }
    if (p && p.time + p.length > n.time) p.length = n.time - p.time;
    const x = { ...n };
    last.set(n.note, x); out.push(x);
  }
  return out;
}

/** The project for an MPC 3: { spec (for projectFiles), notes: [what to tell the user] }. */
export function forMpc3(song) {
  const names = new Set(), of = new Map();
  const tracks = usedParts(song).map((p, i) => {
    let name = safeName(p.name, 28, `Track ${i + 1}`);
    if (/^(submix|return|out|usb out)\b/i.test(name)) name = `${name} part`;             // the mixer's own names
    for (let k = 2, base = name; names.has(name.toLowerCase()); k++) name = `${base} ${k}`;
    names.add(name.toLowerCase());
    of.set(p.id, name);
    const colour = COLOURS[i % COLOURS.length];
    const program = p.kind === 'drum' ? { name, kind: 'drum', pads: p.pads } : { name, kind: 'keygroup', zones: p.zones, mono: p.mono };
    return { colour, program: { ...program, volume: p.gain ?? 0, pan: p.pan ?? 0.5, colour } };
  });
  const sequences = song.sequences.map((s) => ({ ...s, clips: Object.fromEntries([...of].map(([id, name]) => [name, tidy(s.notes[id] ?? [])])) }));
  return { spec: { name: song.name, tempo: song.tempo, tracks, sequences, song: song.order, limiter: song.limiter }, notes: [] };
}

/**
 * The pads an MPC Sample needs: { pads, at: Map('part:note' -> pad), moved, dropped, wanted }. Drums come first, together, then each
 * part on a new bank while there is room. When 128 aren't enough, the least played pitches move an octave, or are left out.
 */
export function planPads(song) {
  const want = [];
  for (const p of usedParts(song)) {
    const count = new Map();
    for (const s of song.sequences) for (const n of s.notes[p.id] ?? []) count.set(n.note, (count.get(n.note) ?? 0) + 1);
    const items = [...count].sort((a, b) => a[0] - b[0]).map(([note, uses]) => {
      if (p.kind === 'drum') { const x = p.pads.find((q) => q.pad === padForNote(note)); return x && { p, note, uses, pad: { ...x } }; }
      const z = zoneFor(p.zones, note), tune = note - z.root + (z.coarse ?? 0), coarse = Math.max(-24, Math.min(24, tune));
      return { p, note, uses, far: Math.abs(tune) > 24, pad: { sample: z.sample, coarse, ...(z.fine ? { fine: z.fine } : {}), held: true, release: z.release, attack: z.attack, gain: z.gain } };
    }).filter(Boolean);
    if (items.length) want.push({ p, items });
  }
  const wanted = want.reduce((n, w) => n + w.items.length, 0), to = new Map();
  let moved = 0, dropped = 0;
  for (let over = wanted - MAX_PADS; over > 0; over--) {
    const all = want.flatMap((w) => w.items.map((x) => ({ w, x }))), keys = all.filter((e) => e.x.p.kind !== 'drum' && e.w.items.length > 1);
    const pool = keys.length ? keys : all, { w, x } = pool.reduce((a, b) => (b.x.uses < a.x.uses ? b : a));
    w.items.splice(w.items.indexOf(x), 1);
    const near = x.p.kind === 'drum' ? null : w.items.filter((y) => (y.note - x.note) % 12 === 0).sort((a, b) => Math.abs(a.note - x.note) - Math.abs(b.note - x.note))[0];
    if (near) { near.uses += x.uses; moved += x.uses; } else dropped += x.uses;
    for (const [k, v] of to) if (v === x) to.set(k, near ?? null);
    to.set(`${x.p.id}:${x.note}`, near ?? null);
  }
  want.sort((a, b) => (b.p.kind === 'drum') - (a.p.kind === 'drum'));
  const pads = [], at = new Map(), left = () => want.reduce((n, w) => n + w.items.filter((x) => x.pad.pad === undefined || !x.done).length, 0);
  let next = 0, choke = 0, drums = false;
  for (const w of want) {
    const bank = Math.ceil(next / 16) * 16, more = drums && w.p.kind === 'drum';
    drums = w.p.kind === 'drum';
    if (!more && bank + left() <= MAX_PADS) next = bank;
    const groups = new Map();                                       // a part's mute groups, renumbered so that parts don't cut each other
    for (const x of w.items) {
      x.done = true;
      if (x.pad.choke) { if (!groups.has(x.pad.choke)) groups.set(x.pad.choke, Math.min(32, ++choke)); x.pad.choke = groups.get(x.pad.choke); }
      pads.push({ ...x.pad, pad: next, gain: (x.pad.gain ?? 0) + (x.p.gain ?? 0), pan: x.pad.pan ?? x.p.pan, part: x.p, note: x.note });
      at.set(`${x.p.id}:${x.note}`, next++);
    }
  }
  const find = (id, note) => { const k = `${id}:${note}`; if (!to.has(k)) return at.get(k); const y = to.get(k); return y ? at.get(`${y.p.id}:${y.note}`) : undefined; };
  return { pads, find, moved, dropped, wanted, far: want.flatMap((w) => w.items).filter((x) => x.far).length };
}
export function forSample(song) {
  const plan = planPads(song), notes = [], count = (n, what) => `${n.toLocaleString('en')} ${n === 1 ? what : `${what}s`}`;
  if (plan.wanted > MAX_PADS) notes.push(`The song uses ${plan.wanted} different drums and pitches and the MPC Sample has 128 pads. ${count(plan.moved, 'note')} moved an octave to a pad that is there${plan.dropped ? `, and ${count(plan.dropped, 'note')} left out` : ''}. Leave out a part to make room.`);
  if (plan.far) notes.push(`${count(plan.far, 'pad')} would need tuning by more than two octaves and play as far as the MPC Sample goes.`);
  const sequences = song.sequences.map((s) => {
    const list = Object.entries(s.notes).flatMap(([id, ns]) => ns.map((n) => { const pad = plan.find(id, n.note); return pad === undefined ? null : { ...n, note: noteForPad(pad) }; }).filter(Boolean));
    return { ...s, clips: { 'Drum 001': tidy(list) } };
  });
  const long = song.sequences.find((s) => s.bars > TARGETS.sample.bars);
  if (long) notes.push(`A sequence on the MPC Sample can be 128 bars long; this one has ${long.bars}. Pick shorter sequences.`);
  return { spec: { name: song.name, tempo: song.tempo, tracks: [{ colour: 0xff8800, program: { name: 'Drum 001', kind: 'drum', pads: plan.pads } }], sequences, song: song.order }, notes, plan, tooLong: !!long };
}
export const forTarget = (song, target) => (target === 'sample' ? forSample(song) : forMpc3(song));

/** Sequences that are the same are kept once; repeats in a row are counted. sequences: as in a song, in playing order. */
export function foldSequences(list) {
  const seen = new Map(), sequences = [], order = [];
  for (const s of list) {
    const key = JSON.stringify([s.bars, s.timeSig, s.tempo, Object.entries(s.notes).filter(([, v]) => v.length)]);
    if (!seen.has(key)) { seen.set(key, sequences.length); sequences.push(s); }
    const at = seen.get(key);
    if (order.at(-1)?.sequence === at) order.at(-1).repeats++; else order.push({ sequence: at, repeats: 1 });
  }
  return { sequences, order };
}
// Where a note came from, for a converter that keeps track (Circuit2MPC): its pad's track, or its part's.
const trackOf = (p, note) => (p.kind === 'drum' ? p.pads?.find((x) => x.pad === padForNote(note))?.track : p.track);
/** The song from start to end for a preview: [{ at, dur (seconds), part, note, velocity }] and where each sequence starts (a note's play: its place in starts). */
export function timeline(song) {
  const list = [], starts = [], parts = new Map(song.parts.map((p) => [p.id, p]));
  let t = 0;
  for (const o of song.order) for (let r = 0; r < o.repeats; r++) {
    const s = song.sequences[o.sequence], sec = 60 / (s.tempo ?? song.tempo) / PPQ, [n, d] = s.timeSig;
    starts.push({ at: t, sequence: o.sequence, bars: s.bars });
    for (const [id, ns] of Object.entries(s.notes)) for (const x of ns) list.push({ at: t + x.time * sec, dur: x.length * sec, part: parts.get(id), note: x.note, velocity: x.velocity, play: starts.length - 1, track: trackOf(parts.get(id), x.note) });
    t += ((s.bars * n * 4) / d) * PPQ * sec;
  }
  return { list: list.sort((a, b) => a.at - b.at), starts, end: t };
}
