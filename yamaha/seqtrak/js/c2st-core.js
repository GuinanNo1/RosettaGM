// Tracks2Seqtrak core: a Circuit Tracks (or Rhythm) project -> a song for the SEQTRAK writer (stk-write.js).
// Renders the project's scene order with CircuitGM's song model (novation/circuit/js/song.js), the same
// idea as Circuit2SH4d's circuitSong: drum tracks become GM drum notes (from the samples' names), synth and
// MIDI tracks keep their notes and get a GM program for the preset suggestion. Circuit patches don't carry
// over: each SEQTRAK track gets a factory preset (picker on the page).
import {
  songOf, renderSong, sceneOrder, defaultOrderKind, defaultMapping, ensureDrumNotes, noteFor, usedScenes, PPQ,
} from '../../../novation/circuit/js/song.js';

export const C2ST_VERSION = '0.1';

// orderKind: 'chain' | 'used' | 'custom' (customOrder text like "1-4, 2x2"), as Circuit2MIDI.
export function tracksSong(pack, entry, { orderKind, customOrder = '' } = {}) {
  const song = songOf(pack, entry);
  const mapping = defaultMapping(song, pack);
  mapping.tracks.forEach((m) => { m.on = true; });
  ensureDrumNotes(song, mapping);
  const kind = orderKind || defaultOrderKind(song);
  const order = sceneOrder(song, kind, customOrder);
  const r = renderSong(song, { order, sceneMutes: true, swing: false });
  const warn = [];
  if (song.swing !== 50) warn.push(`The project's swing (${song.swing}%) isn't carried over: the SEQTRAK steps are straight (set swing on the SEQTRAK).`);
  if (song.tracks.some((tr) => tr.patterns.some((p) => p.steps.some((s) => s.prob < 7 && s.hits.length)))) warn.push('Step probabilities are ignored: every step plays.');
  const sources = [];
  for (const tr of song.tracks) {
    const m = mapping.tracks[tr.index];
    const notes = [];
    for (const h of r.hits) {
      if (h.track !== tr.index) continue;
      const note = noteFor(h, m, mapping);
      if (note != null) notes.push({ tick: h.tick, dur: Math.max(1, Math.round(h.dur)), note, vel: h.vel });
    }
    if (!notes.length) continue;
    const isDrum = m.mode === 'drums';
    let lo = 127, hi = 0;
    for (const n of notes) { lo = Math.min(lo, n.note); hi = Math.max(hi, n.note); }
    // MIDI 1/2 have no sound of their own: a bass for a low line, else a lead.
    const program = isDrum ? null : m.program >= 0 ? m.program : hi < 60 ? 38 : 80;
    sources.push({
      id: `c${tr.index}`, name: tr.sound ? `${tr.label}: ${tr.sound}` : tr.label, label: tr.label,
      isDrum, program, channel: isDrum ? 9 : m.ch - 1, notes, range: [lo, hi],
    });
  }
  return {
    ppq: PPQ, tempo: song.tempo, timeSig: { num: 4, den: 4 }, lengthTicks: r.length, sources,
    name: song.name, rhythm: pack.product === 'circuit-rhythm', order, orderKind: kind, used: usedScenes(song),
    sceneStarts: r.sceneStarts, warn,
  };
}

// "Scenes 1-4", "Scenes 1, 2, 2, 5": the order as the page shows it (1-based).
export function orderLabel(order) {
  const ids = order.map((s) => s + 1);
  if (ids.length > 1 && ids.every((x, i) => i === 0 || x === ids[i - 1] + 1)) return `Scenes ${ids[0]}-${ids.at(-1)}`;
  return `Scene${ids.length > 1 ? 's' : ''} ${ids.join(', ')}`;
}
