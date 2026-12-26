// SPDX-License-Identifier: MPL-2.0
// MIDI2MPC: a parsed MIDI file (novation/circuit/js/midifile.js) to an MPC project on MPC_GM sounds. arrange() cuts the
// song into sequences and sets the levels, addSounds() fetches the samples, mpc-song.js fits it to an MPC 3 or an
// MPC Sample. The page is m2mpc-app.js. No DOM here: tests/mpc_check.mjs runs it.
import { barQuarters } from '../../../novation/circuit/js/midifile.js?v=20261224tr';
import { gmDrum, withNotes, defaultLevel, doubles } from '../../../polyend/tracker/js/m2tr-core.js?v=20261224a';
import * as S from './mpc-sounds.js?v=20261226a';
import { PPQ, padForNote, noteForPad, safeName } from './mpc-format.js?v=20261226a';
import { foldSequences, tidy, zoneFor } from './mpc-song.js?v=20261226a';

export const VERSION = '0.1.1';
export { withNotes, defaultLevel, doubles };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const db = (v, of) => 40 * Math.log10(Math.max(1, v) / of);

/**
 * opts: { programs: { id: GM program from 0 }, levels: { id: 0..127 }, off: Set of ids, seqBars (0: all in one sequence), fromBar, bars (0: to the end), tempo }
 * -> a song for mpc-song.js whose parts name their sound ({ gm: program } or { kit }) instead of holding samples yet.
 */
export function arrange(midi, gm, opts = {}) {
  const o = { programs: {}, levels: {}, off: new Set(), seqBars: 8, fromBar: 1, bars: 0, tempo: null, name: 'Song', ...opts };
  const k = PPQ / midi.ppq, bar = Math.round(barQuarters(midi.timeSig) * PPQ), start = (Math.max(1, o.fromBar) - 1) * bar;
  const stats = { notes: 0, shortened: 0, noDrum: new Set() }, SLACK = PPQ / 32;        // a note a touch before the bar line belongs to the bar
  const src = withNotes(midi).filter((s) => !o.off.has(s.id));
  let last = 0;
  const parts = src.map((s) => {
    const program = clamp(o.programs[s.id] ?? s.program, 0, 127), kit = s.isDrum ? S.kitFor(gm, program) : null, notes = [];
    for (const n of s.notes) {
      const time = Math.round(n.tick * k) - start;
      if (time < -SLACK || (o.bars && time >= o.bars * bar - SLACK)) continue;
      const drum = s.isDrum ? gmDrum(n.note) : null;
      if (s.isDrum && drum == null) { stats.noDrum.add(n.note); continue; }
      notes.push({ time: Math.max(0, time), note: s.isDrum ? noteForPad(padForNote(drum)) : n.note, velocity: n.vel, length: Math.max(1, Math.round(n.dur * k)) });
    }
    const list = tidy(notes);
    stats.notes += list.length;
    last = Math.max(last, ...(list.length ? [list.at(-1).time + 1] : [0]));
    const level = db(o.levels[s.id] ?? defaultLevel(s), 100) + db(s.cc?.[11] ?? 127, 127);
    return { part: { id: s.id, name: safeName(s.name, 28, 'Part'), kind: s.isDrum ? 'drum' : 'keys', gm: s.isDrum ? null : gm.programs[program], kit, level, gain: 0, pan: clamp((s.cc?.[10] ?? 64) / 127, 0, 1) }, notes: list };
  });
  const total = Math.max(1, o.bars && last ? Math.min(o.bars, Math.ceil(last / bar)) : Math.ceil(last / bar)), per = o.seqBars || total;
  const own = midi.tempos?.length ? midi.tempos : [{ tick: 0, bpm: midi.tempo }], tempoAt = (t) => (own.findLast((x) => x.tick * k <= t + start + SLACK) ?? own[0]).bpm;
  const base = o.tempo ?? tempoAt(0), scale = base / tempoAt(0), list = [], inside = new Set();
  for (let b = 0; b < total; b += per) {
    const from = b * bar, bars = Math.min(per, total - b), to = from + bars * bar, notes = {};
    for (const x of parts) {
      notes[x.part.id] = x.notes.filter((n) => n.time >= from && n.time < to).map((n) => {
        const length = Math.min(n.length, to - n.time);
        if (n.length - length > PPQ / 8) stats.shortened++;
        return { ...n, time: n.time - from, length };
      });
    }
    own.forEach((x) => { const t = x.tick * k - start; if (t > from + SLACK && t < to - SLACK && Math.abs(x.bpm * scale - tempoAt(from) * scale) > 1) inside.add(b); });
    list.push({ bars, timeSig: [midi.timeSig.num, midi.timeSig.den], tempo: Math.round(tempoAt(from) * scale * 100) / 100, notes });
  }
  const { sequences, order } = foldSequences(list);
  let at = o.fromBar;
  const bars = order.flatMap((x) => Array.from({ length: x.repeats }, () => { const b = at; at += sequences[x.sequence].bars; return { bar: b, sequence: x.sequence }; }));
  for (const [i, s] of sequences.entries()) { const f = bars.find((x) => x.sequence === i).bar; s.name = `Bar ${f}`; }
  const song = { name: safeName(o.name, 32, 'Song'), tempo: Math.round(base * 100) / 100, parts: parts.map((x) => x.part), sequences, order };
  setLevels(song, parts);
  return { song, stats, tempoInside: inside.size, tempos: new Set(sequences.map((s) => s.tempo)).size, totalBars: total, bars };
}

const ROOM = 6;                                      // dB: a mix-down of test songs then peaks around -4 dBFS
/**
 * Sets every part's gain so that the busiest moments leave the mixer room. How loud a part is: its sound's own level (in the
 * samples already), the MIDI file's volume and velocities. The sum of what sounds together is taken beat by beat.
 */
function setLevels(song, parts) {
  const sum = new Map();
  let top = -Infinity;
  for (const { part, notes } of parts) {
    for (const n of notes) {
      const own = part.kit ? part.kit.gain : zoneFor(S.zonesOf(part.gm), n.note).gain, v = own + db(n.velocity, 100) + part.level, e = 10 ** (v / 10);
      top = Math.max(top, v);
      const end = part.kit ? n.time : n.time + Math.min(n.length, PPQ * 8) - 1;
      for (let b = Math.floor((n.time * 2) / PPQ); b <= Math.floor((end * 2) / PPQ); b++) sum.set(b, (sum.get(b) ?? 0) + e);
    }
  }
  const live = [...sum.values()].sort((a, b) => a - b), loud = 10 * Math.log10(live[Math.floor((live.length - 1) * 0.98)] || 1), ref = Math.max(loud - 5, top - 7) + ROOM;
  for (const { part } of parts) part.gain = clamp(part.level - ref + S.REF_GAIN, -40, 6);
}

/** Fills in the samples. get(file): the bytes of an EP_GM WAV ('inst/…') or a kit ('kits/…'). */
export async function addSounds(song, get) {
  const zones = new Map(), pads = new Map(), used = song.parts.filter((p) => song.sequences.some((s) => s.notes[p.id]?.length));
  await Promise.all(used.map(async (p) => {
    if (p.kit) { if (!pads.has(p.kit)) pads.set(p.kit, get(p.kit.file).then((b) => S.kitPads(p.kit, b))); p.pads = await pads.get(p.kit); } else { if (!zones.has(p.gm)) zones.set(p.gm, get(p.gm.file).then((b) => S.programZones(p.gm, b))); p.zones = await zones.get(p.gm); }
  }));
  return song;
}
