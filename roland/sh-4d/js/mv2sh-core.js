// Move2SH4d core: an Ableton Move Set (.ablbundle) -> SH-4d patterns.
// Reads the Set with Move2Maschine's reader (native-instruments/maschine/js/mv2ms-core.js readSet/analyse),
// plays its scenes in order into one "song" shaped like parseMidi()'s result, so MIDI2SH4d's arranger
// and writer (sh4d-core.js arrange / writePatterns) cut it into chained patterns unchanged, as Circuit2SH4d.
// Default parts (12 Dec 2026): melodic Move track n -> synth part n (tracks 1-4), drum kit tracks -> the
// rhythm part (each pad on a GM drum note 36-62), audio tracks left out.
import { readSet, analyse } from '../../../native-instruments/maschine/js/mv2ms-core.js?v=20261212mv2sh';
import { guessDrumNotes } from '../../../novation/circuit/js/song.js';
import { RHYTHM, DRUM_LO, DRUM_HI } from './sh4d-core.js?v=20261212gm';

export const VERSION = '0.1';
export { readSet };
const PPQ = 96;
const MGK_RE = /^MGM_K\d{3}_(\d+)_/i;

// "1-4, 2x2, 6" -> [0, 1, 2, 3, 1, 1, 5] (1-based scenes in, 0-based out); throws on nonsense.
export function parseOrder(text, count) {
  const out = [];
  for (const part of String(text).split(/[,\s]+/).filter(Boolean)) {
    const m = /^(\d+)(?:-(\d+))?(?:x(\d+))?$/i.exec(part);
    if (!m) throw new Error(`"${part}" isn't a scene, a range (1-4) or a repeat (2x2).`);
    const a = +m[1], b = m[2] ? +m[2] : a, times = m[3] ? +m[3] : 1;
    if (a < 1 || b < 1 || a > count || b > count) throw new Error(`Scene ${Math.max(a, b)} doesn't exist: this Set has ${count}.`);
    for (let t = 0; t < times; t++) for (let s = a; a <= b ? s <= b : s >= b; s += a <= b ? 1 : -1) out.push(s - 1);
  }
  if (!out.length) throw new Error('Type the scenes to play, for example 1-4, 2x2.');
  return out;
}

// Pad (receiving note 36-51) -> GM drum note the SH-4d kit plays (36-62): MoveGM kit samples carry their
// GM note in the name (MGM_K001_38_...), others are guessed from the sample name (as Move2Maschine),
// notes the kit can't play move to a free kit note. Returns { map, moved }.
// Move kit sample names: "BM HH Op", "909 hh1" -> words guessDrumNotes knows.
const padName = (f) => f.replace(/\.[^.]+$/, '').replace(/\b(hh|oh|ch|bd|sd)(\d)/gi, '$1 $2').replace(/\b(hh|hat)\s*op\b/gi, 'open hat');
const POOL = [36, 38, 42, 46, 39, 37, 40, 41, 43, 45, 47, 48, 50, 49, 51, 44, 54, 56, 60, 61, 62, 58, 52, 53, 55, 57, 59];
function drumMap(tr) {
  const map = {}, taken = new Set();
  const pads = tr.pads ?? [];
  const guess = guessDrumNotes(pads.map((p, i) => i), (i) => padName(pads[i].file));
  pads.forEach((p, i) => { const m = MGK_RE.exec(p.file); map[p.note] = m ? +m[1] : guess[i]; });
  let moved = 0;
  const fit = (n) => (n === 35 ? 36 : n);
  for (const k of Object.keys(map)) { map[k] = fit(map[k]); if (map[k] >= DRUM_LO && map[k] <= DRUM_HI) taken.add(map[k]); }
  for (const k of Object.keys(map)) {
    if (map[k] >= DRUM_LO && map[k] <= DRUM_HI) continue;
    map[k] = POOL.find((x) => !taken.has(x)) ?? 37; taken.add(map[k]); moved++;
  }
  return { map, moved };
}

// set: readSet() result. opts: { order: 'used' | 'all' | 'custom', custom: '1-4, 2x2' }.
export function moveSong(set, { order = 'used', custom = '' } = {}) {
  const an = analyse(set);
  const tracks = an.tracks.slice(0, 4);
  const sig = set.song.timeSignature ? { num: +set.song.timeSignature.upper || 4, den: +set.song.timeSignature.lower || 4 } : { num: 4, den: 4 };
  const bar = Math.round(PPQ * 4 * sig.num / sig.den);
  const scale = PPQ / 960;                                         // analyse() works at Maschine's 960 PPQ
  const count = an.sceneCount;
  const hasNotes = (s) => tracks.some((t) => t.clips[s]?.notes.length);
  const used = Array.from({ length: count }, (_, s) => s).filter(hasNotes);
  const seq = order === 'custom' ? parseOrder(custom, count) : order === 'all' ? Array.from({ length: count }, (_, s) => s) : used;
  if (!seq.length) throw new Error('No scene in this Set has notes on tracks 1-4.');
  // Each scene lasts its longest clip, rounded up to whole bars; shorter clips loop to fill it.
  const starts = [];
  let t = 0;
  for (const s of seq) {
    starts.push(t);
    const len = Math.max(bar, ...tracks.map((tr) => Math.round((tr.clips[s]?.length ?? 0) * scale)));
    t += Math.ceil(len / bar) * bar;
  }
  const lengthTicks = t;
  const warn = [], sources = [];
  if (an.tracks.length > 4) warn.push(`Only Move tracks 1-4 are read (this Set has ${an.tracks.length}).`);
  for (const tr of tracks) {
    if (tr.kind === 'audio') { if (tr.notes) warn.push(`${tr.label} is an audio track: the SH-4d can't play its clips, so it's left out.`); continue; }
    const isDrum = tr.kind === 'drums';
    const dm = isDrum ? drumMap(tr) : null;
    if (dm?.moved) warn.push(`${tr.label}: ${dm.moved} pad${dm.moved > 1 ? 's have' : ' has'} no General MIDI drum note the SH-4d kit plays (36-62), so ${dm.moved > 1 ? 'they play' : 'it plays'} a free kit instrument instead.`);
    const notes = [];
    let unmapped = 0;
    seq.forEach((s, i) => {
      const c = tr.clips[s];
      if (!c?.notes.length) return;
      const clen = Math.max(1, Math.round(c.length * scale)), end = (starts[i + 1] ?? lengthTicks);
      for (let off = starts[i]; off < end; off += clen) {
        for (const [pos, note0, vel, dur] of c.notes) {
          const tick = off + Math.round(pos * scale);
          if (tick >= end) continue;
          let note = note0;
          if (isDrum) { note = dm.map[note0] ?? (note0 >= DRUM_LO && note0 <= DRUM_HI ? note0 : null); if (note == null) { unmapped++; continue; } }
          notes.push({ tick, dur: Math.max(1, Math.min(Math.round(dur * scale), end - tick)), note, vel });
        }
      }
    });
    if (unmapped) warn.push(`${tr.label}: ${unmapped} hit${unmapped > 1 ? 's' : ''} on pads with no sample left out.`);
    if (!notes.length) continue;
    notes.sort((a, b) => a.tick - b.tick || a.note - b.note);
    let lo = 127, hi = 0;
    for (const n of notes) { lo = Math.min(lo, n.note); hi = Math.max(hi, n.note); }
    const program = isDrum ? (tr.mgmKit ? tr.mgmKit - 1 : 0) : Math.max(0, Math.min(127, Number(tr.gmGuess) - 1 || 0));
    const sound = isDrum ? (tr.mgmKit ? 'MoveGM kit' : tr.preset || 'Drum kit') : tr.preset || { drift: 'Drift', wavetable: 'Wavetable', sampler: 'Sampler' }[tr.kind] || '';
    sources.push({
      id: `m${tr.index}`, track: tr.index, kind: tr.kind, label: tr.label, sound, muted: tr.muted,
      name: tr.title && tr.title !== sound ? `${tr.label}: ${tr.title}` : `${tr.label}${sound ? `: ${sound}` : ''}`,
      channel: isDrum ? 9 : tr.index, program, isDrum, notes, range: [lo, hi],
    });
  }
  return { ppq: PPQ, tempo: an.tempo, lengthTicks, timeSig: sig, sources, name: an.name, order: seq, orderKind: order, sceneStarts: starts, used, sceneCount: count, warn };
}

// Drum tracks -> R; melodic track n -> part n. Tracks muted on the Move start unassigned.
export function defaultAssign(ms) {
  const assign = {};
  for (const s of ms.sources) if (!s.muted) assign[s.id] = s.isDrum ? RHYTHM : s.track;
  return assign;
}

// "Scenes 1-4", "Scenes 1, 2, 2, 5" (1-based)
export function orderLabel(order) {
  const ids = order.map((s) => s + 1);
  if (ids.length > 1 && ids.every((x, i) => i === 0 || x === ids[i - 1] + 1)) return `Scenes ${ids[0]}-${ids.at(-1)}`;
  return `Scene${ids.length > 1 ? 's' : ''} ${ids.join(', ')}`;
}
