// Circuit2SH4d core: a Circuit Tracks or Circuit Rhythm project -> SH-4d patterns.
// Renders the project's scene order with CircuitGM's song model (novation/circuit/js/song.js) into
// one "song" shaped like parseMidi()'s result, so MIDI2SH4d's arranger and writer
// (sh4d-core.js arrange / writePatterns) cut it into chained patterns unchanged.
// Default parts (Ian, 12 Dec 2026): Synth 1, Synth 2, MIDI 1, MIDI 2 -> synth parts 1-4, the drum
// tracks -> the rhythm part (GM drum notes from the samples' names, as Circuit2MIDI).
import {
  songOf, renderSong, sceneOrder, defaultOrderKind, defaultMapping, ensureDrumNotes, noteFor, usedScenes, guessProgram, PPQ,
} from '../../../novation/circuit/js/song.js';
import { RHYTHM, isChordal } from './sh4d-core.js?v=20261224ls';
import { samplePitch, sampleBrightness, melodicSamples, brightNote, freePart } from './drum-pitch.js?v=20261213';

export const VERSION = '0.2';

// Pitch and brightness of the pack's samples (for melodic drum samples and unnamed drum sounds):
// Map slot -> { pitch, bright }. Pass it to circuitSong as sampleInfo.
export async function circuitSamples(pack) {
  const out = new Map();
  for (const s of pack.samples) {
    if (!s.present) continue;
    try {
      const b = new Uint8Array(await pack.zip.get(s.url)());
      out.set(s.slot, { pitch: samplePitch(b), bright: sampleBrightness(b) });
    } catch { /* unreadable sample: no info */ }
  }
  return out;
}
const NOTE_SUFFIX = /\s([A-G][#b]?)(-?\d)$/;

// orderKind: 'chain' | 'used' | 'custom' (with customOrder text, "1-4, 2x2"), as Circuit2MIDI.
export function circuitSong(pack, entry, { orderKind, customOrder = '', sampleInfo = null } = {}) {
  const song = songOf(pack, entry);
  const rhythm = pack.product === 'circuit-rhythm';
  const mapping = defaultMapping(song, pack);
  mapping.tracks.forEach((m) => { m.on = true; });
  ensureDrumNotes(song, mapping);
  // Drum tracks whose samples play a tune (at least two pitched, non-drum samples): those samples go to a
  // synth part at their own pitch.
  const melodic = new Map();   // track index -> Map slot -> note
  if (sampleInfo) for (const tr of song.tracks) {
    if (mapping.tracks[tr.index].mode !== 'drums') continue;
    const mel = melodicSamples(trackSlots(tr).map((slot) => ({ key: slot, name: song.sampleName(slot), pitch: sampleInfo.get(slot)?.pitch })));
    if (mel.size) melodic.set(tr.index, mel);
  }
  const moved = fitDrums(song, mapping, rhythm, sampleInfo, melodic);
  const kind = orderKind || defaultOrderKind(song);
  const order = sceneOrder(song, kind, customOrder);
  const r = renderSong(song, { order, sceneMutes: true, swing: false });
  const warn = [];
  if (song.swing !== 50) warn.push(`The project's swing (${song.swing}%) isn't carried: the SH-4d steps are straight.`);
  if (song.tracks.some((tr) => tr.patterns.some((p) => p.dir === 3))) warn.push('Patterns set to Random play forwards.');
  if (song.tracks.some((tr) => tr.patterns.some((p) => p.steps.some((s) => s.prob < 7 && s.hits.length)))) warn.push('Step probabilities are ignored: every step plays.');
  if (moved) warn.push(`${moved} drum sample${moved > 1 ? 's have' : ' has'} no General MIDI drum note the SH-4d kit plays (36-62), so ${moved > 1 ? 'they play' : 'it plays'} a free kit instrument instead: check them in step 3.`);
  const sources = [];
  for (const tr of song.tracks) {
    const m = mapping.tracks[tr.index];
    const notes = [], line = [], mel = melodic.get(tr.index);
    for (const h of r.hits) {
      if (h.track !== tr.index) continue;
      if (mel?.has(h.sample)) { line.push({ tick: h.tick, dur: Math.max(1, Math.round(h.dur)), note: mel.get(h.sample), vel: h.vel, slot: h.sample }); continue; }
      const note = noteFor(h, m, mapping);
      if (note != null) notes.push({ tick: h.tick, dur: Math.max(1, Math.round(h.dur)), note, vel: h.vel });
    }
    if (line.length) {
      const names = [...new Set(line.map((n) => song.sampleName(n.slot)))];
      let lo = 127, hi = 0;
      for (const n of line) { lo = Math.min(lo, n.note); hi = Math.max(hi, n.note); delete n.slot; }
      sources.push({
        id: `c${tr.index}m`, track: tr.index, kind: tr.kind, label: tr.label, sound: names.join(', '), drumLine: true,
        name: `${tr.label}: ${names.join(', ')} (tuned samples)`, channel: m.ch - 1, program: guessProgram(names[0], 80),
        isDrum: false, notes: line, range: [lo, hi], group: `#${tr.index}m`, chordal: isChordal(line),
      });
      warn.push(`${tr.label} plays a tune with ${names.join(', ')}: those samples go to a synth part at their own pitch (detected from the samples), not the rhythm part.`);
    }
    if (!notes.length) continue;
    const isDrum = m.mode === 'drums';
    // Circuit2Circuit's per-octave renders ("juno strings 2 F6", C4 = 60) play their root at step note 60.
    const root = !isDrum && rhythm ? tr.sound.match(NOTE_SUFFIX) : null;
    if (root) {
      const shift = 12 * (+root[2] + 1) + 'C D EF G A B'.indexOf(root[1][0]) + (root[1][1] === '#' ? 1 : root[1][1] === 'b' ? -1 : 0) - 60;
      for (const n of notes) n.note = Math.max(0, Math.min(127, n.note + shift));
    }
    let lo = 127, hi = 0;
    for (const n of notes) { lo = Math.min(lo, n.note); hi = Math.max(hi, n.note); }
    // MIDI 1/2 have no sound of their own: a bass tone for a low line, else a lead.
    const program = isDrum ? 0 : m.program >= 0 ? m.program : hi < 60 ? 38 : 80;
    sources.push({
      id: `c${tr.index}`, track: tr.index, kind: tr.kind, label: tr.label, sound: tr.sound,
      name: tr.sound ? `${tr.label}: ${tr.sound}` : tr.label, channel: isDrum ? 9 : m.ch - 1,
      program, isDrum, notes, range: [lo, hi], chordal: !isDrum && isChordal(notes), group: tr.sound.replace(NOTE_SUFFIX, '').trim().toLowerCase() || `#${tr.index}`,
    });
  }
  return {
    ppq: PPQ, tempo: song.tempo, lengthTicks: r.length, timeSig: { num: 4, den: 4 }, sources,
    name: song.name, rhythm, order, orderKind: kind, sceneStarts: r.sceneStarts, used: usedScenes(song), circuit: song, warn,
  };
}

// The SH-4d kit plays GM notes 36-62 only (35 plays as 36). A drum sample whose guessed note is outside
// that gets its Circuit Tracks drum track's usual instrument (Drum 1 kick, 2 snare, 3 closed hat,
// 4 clap/open hat) or else a free percussion note in range. Returns how many samples moved.
const TRACK_PREF = { 4: [36, 35], 5: [38, 40, 37], 6: [42, 44, 46], 7: [39, 46, 37] };
const POOL = [37, 39, 40, 41, 43, 45, 47, 48, 50, 54, 56, 60, 61, 62, 58, 44, 46, 49, 51, 52, 53, 55, 57, 59];
const trackSlots = (tr) => {
  const slots = new Set();
  for (const p of tr.patterns) for (const s of p.steps) for (const h of s.hits) if (h.sample != null) slots.add(h.sample);
  return [...slots].sort((a, b) => a - b);
};
// Samples with no drum name get a kit instrument by brightness when the pack's samples were read
// (13 Dec 2026: Blue Monday's unnamed hats landed on a tom).
function fitDrums(song, mapping, rhythm, info, melodic) {
  const dn = mapping.drumNotes, taken = new Set(Object.values(dn).filter((n) => n >= 35 && n <= 62).map((n) => (n === 35 ? 36 : n)));
  let moved = 0;
  for (const tr of song.tracks) {
    if (mapping.tracks[tr.index].mode !== 'drums') continue;
    for (const slot of trackSlots(tr)) {
      if (melodic.get(tr.index)?.has(slot)) continue;
      const n = dn[slot];
      if (n != null && n >= 35 && n <= 62) continue;
      const pref = rhythm ? [] : TRACK_PREF[tr.index] ?? [];
      const note = brightNote(info?.get(slot)?.bright, taken) ?? pref.find((x) => !taken.has(x)) ?? POOL.find((x) => !taken.has(x)) ?? pref[0] ?? 37;
      dn[slot] = note; taken.add(note); moved++;
    }
  }
  return moved;
}

// Synth 1, Synth 2, MIDI 1, MIDI 2 -> parts 1-4 and drums -> R. Circuit Rhythm: tracks that play one
// sample unpitched -> R, pitched tracks -> parts 1-4 in order (tracks playing one sound's per-octave
// renders share a part, as in Circuit2Move).
export function defaultAssign(cs) {
  const assign = {}, groups = new Map();
  for (const s of cs.sources) {
    if (s.isDrum) assign[s.id] = RHYTHM;
    else if (s.drumLine) continue;
    else if (!cs.rhythm && s.track < 4) assign[s.id] = s.track;
    else if (cs.rhythm) {
      if (!groups.has(s.group) && groups.size < 4) groups.set(s.group, groups.size);
      if (groups.has(s.group)) assign[s.id] = groups.get(s.group);
    }
  }
  for (const s of cs.sources) if (s.drumLine) freePart(cs.sources, assign, s, cs.warn);
  return assign;
}

// "Scenes 1-4", "Scenes 1, 2, 2, 5": the order as the page shows it (1-based).
export function orderLabel(order) {
  const ids = order.map((s) => s + 1);
  if (ids.length > 1 && ids.every((x, i) => i === 0 || x === ids[i - 1] + 1)) return `Scenes ${ids[0]}-${ids.at(-1)}`;
  return `Scene${ids.length > 1 ? 's' : ''} ${ids.join(', ')}`;
}
