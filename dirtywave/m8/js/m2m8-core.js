// SPDX-License-Identifier: MPL-2.0
// MIDI2M8: a parsed MIDI file (novation/circuit/js/midifile.js) to an M8 song on M8_GM sounds. MIDI2Tracker's arrange() spreads
// the parts over eight tracks of one voice each; here chords that don't fit become chord samples, and the notes get M8
// instruments. m8-song.js writes the song. No DOM here: tests/m8_check.mjs runs it.
import { arrange, defaultTracks, withNotes, doubles, defaultLevel, gateTicks, patternSizes } from '../../../polyend/tracker/js/m2tr-core.js?v=20261228c';
import * as S from '../../../akai/mpc/js/mpc-sounds.js?v=20261226f';
import { zoneFor } from '../../../akai/mpc/js/mpc-song.js?v=20261226f';
import * as F from './m8-format.js?v=20261228c';
import { Sounds, limitSounds, evenBlocks } from './m8-song.js?v=20261228c';

export const VERSION = '0.2.1';
const DRUM_REVERB = 0.29;                            // of the file's reverb. Ian, by ear in the M8 app: a tenth less on the REVERB knob than 0.4 gave
export { withNotes, doubles, defaultLevel, defaultTracks };
const TU = 48 / F.TICKS;                              // the Tracker's 48 units a step in M8 ticks
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** A part with each chord (notes that start together) as one note that carries the others. */
function chorded(s, ppq) {
  const near = ppq / 16, notes = [];
  for (const n of [...s.notes].sort((a, b) => a.tick - b.tick || a.note - b.note)) {
    const c = notes.at(-1);
    if (c && n.tick - c.tick <= near) { if (!c.chord.some((x) => x.note === n.note)) c.chord.push(n); } else notes.push({ ...n, chord: [n] });
  }
  return { ...s, notes: notes.map((c) => { if (c.chord.length < 2) { const { chord, ...n } = c; return n; } const low = c.chord.reduce((a, b) => (b.note < a.note ? b : a)); return { ...low, tick: c.tick, dur: Math.max(...c.chord.map((x) => x.dur)), vel: Math.max(...c.chord.map((x) => x.vel)), chord: c.chord }; }) };
}

/**
 * opts: arrange()'s of MIDI2Tracker, and { chords: 'auto' (parts that would lose notes) | 'all' | 'never', reverb, name }
 * -> { arr (for m8-song.js, without samples until addSounds), r (the Tracker arrangement), baked: Set of part ids }
 */
export function convert(midi, gm, opts) {
  const { chords = 'auto', reverb = true, name = 'SONG', ...o } = opts;
  let r = arrange(midi, gm, o);
  const baked = new Set();
  if (chords !== 'never') {
    for (const s of r.parts) if (!s.isDrum && (chords === 'all' || (r.stats.dropped[s.id] ?? 0) > s.notes.length * 0.02)) baked.add(s.id);
    if (baked.size) {
      const song = { ...midi, sources: midi.sources.map((s) => (baked.has(s.id) ? chorded(s, midi.ppq) : s)) };
      r = arrange(song, gm, { ...o, tracks: chords === 'all' ? o.tracks : { ...o.tracks } });
    }
  }
  const lost = Object.values(r.stats.dropped).reduce((a, b) => a + b, 0);
  return { r, baked, lost, name, reverb, ppq: midi.ppq, timeSig: midi.timeSig };
}
export const programsOf = (c) => ({ programs: [...new Set(c.r.parts.filter((s) => !s.isDrum).map((s) => clamp(s.program, 0, 127)))], kits: [...new Set(c.r.parts.filter((s) => s.isDrum).map((s) => s.program))] });

/** The arrangement for m8-song.js. get(file): the bytes of an EP_GM WAV ('inst/…') or a kit ('kits/…'). */
export async function build(c, gm, get, cache = new Map()) {
  const { r, reverb, name } = c, sounds = new Sounds(), use = programsOf(c), zones = new Map(), pads = new Map();
  const load = (key, make) => { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); };
  await Promise.all([...use.programs.map(async (p) => zones.set(p, await load(`p${p}`, async () => S.programZones(gm.programs[p], await get(gm.programs[p].file))))),
    ...use.kits.map(async (k) => { const kit = S.kitFor(gm, k); pads.set(k, await load(`k${kit.gs}`, async () => S.kitPads(kit, await get(kit.file)))); })]);
  const tickSec = 60 / r.tempo / 24, cells = Array.from({ length: F.TRACKS }, () => new Map());
  let chordNotes = 0;
  r.cells.forEach((track, t) => {
    const list = [...track.values()].sort((a, b) => a.step - b.step);
    let was = null;
    for (const x of list) {
      const tick = Math.min(F.TICKS - 1, Math.round((x.micro ?? 0) / TU));
      if (x.off) { if (was && was.len === null) was.len = Math.max(1, x.step * F.TICKS + tick - (was.step * F.TICKS + was.tick)); continue; }
      const look = { pan: clamp((x.s.cc?.[10] ?? 64) / 128, 0, 1), reverb: reverb ? (x.s.cc?.[91] ?? 40) * (x.gm != null ? DRUM_REVERB : 0.75) : 0 }, amp = 10 ** (x.vol / 20);
      const cell = { step: x.step, tick, len: undefined };
      if (x.gm != null) { const pad = pads.get(x.s.program).find((p) => p.note === x.gm); cell.x = { sound: sounds.zone({ sample: pad.sample, root: 60 }, { ...look, name: S.drumName(x.gm), held: false }), semis: 0, amp }; } else {
        const prog = clamp(x.s.program, 0, 127), z = zones.get(prog), title = gm.programs[prog].name;
        if (x.chord) {
          chordNotes += x.chord.length;
          const top = Math.max(...x.chord.map((n) => n.vel));
          cell.x = sounds.chord(x.chord.map((n) => ({ z: zoneFor(z, n.note), note: n.note, amp: amp * (n.vel / top) ** 2, at: 0, len: ((n.dur * 24) / c.ppq || 0) * tickSec, held: true })), { ...look, name: `${title.slice(0, 7).trim()} CHD`, keys: true, long: true });
        } else { const s = sounds.zone(zoneFor(z, x.note), { ...look, name: title, keys: true }); cell.x = { sound: s, semis: x.note - s.at, amp }; }
        cell.len = null;                             // until the OFF, the gate or the next note
        if (x.gate !== undefined) cell.len = Math.max(1, Math.round(gateTicks(x.gate) / TU));
      }
      if (was && was.len === null) was.len = 1e6;
      cells[t].set(x.step, cell); was = cell;
    }
    if (was && was.len === null) was.len = Math.max(F.TICKS, r.steps * F.TICKS - was.step * F.TICKS - was.tick);
  });
  const { bar, onBars } = patternSizes(c.timeSig ?? { num: 4, den: 4 }, false);
  const steps = Math.ceil(r.steps / F.ROWS) * F.ROWS;
  let size = 64;                                     // steps in a song row: four bars, or more when four aren't whole phrases
  if (onBars) for (let bars = 4; bars <= 64; bars += 4) if ((bars * bar) % F.ROWS === 0) { size = Math.min(256, bars * bar); break; }
  const arr = { name, tempo: r.tempo, steps, played: r.steps, blocks: evenBlocks(Array.from({ length: Math.ceil(steps / size) }, (_, i) => i * size), steps), tempos: r.tempos.filter((x) => x.step > 0).map((x) => ({ step: x.step, bpm: x.value * 2 })), cells, stats: { notes: r.stats.notes, chords: chordNotes, dropped: c.lost, cut: r.stats.cut } };
  if (arr.tempos.length) arr.tempos.unshift({ step: 0, bpm: Math.round(r.tempo) });
  return limitSounds(arr);
}
