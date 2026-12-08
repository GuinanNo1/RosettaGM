// Circuit2Maschine core: a Circuit Rhythm project -> a Maschine 3 project (.mxprj) for the Maschine+.
// Runs in browsers and Node. Reads the project with CircuitGM's song model (circuitgm/js/song.js, as
// Circuit2MIDI and Circuit2Move do) and writes it with MIDI2Maschine's template writer
// (m2ms-core.js fillProject: values rewritten in place, nothing added).
//
// Layout 0.1 (docs/circuit2maschine-design.md):
// - Circuit track 1-8 -> group A-H, its sound on pad 1: one Sampler with the template's 16 zones,
//   playing the pack's own samples (saved beside the project, Projects/<name> Samples/);
// - samples whose names end in a note ("Voodoo Lead D3", Circuit2Circuit's renders) sit at that note,
//   so the group plays in tune like a multisample; otherwise one sample covers the keyboard at root 60
//   (the Circuit's own note numbers), and several samples get a block of keys each from C1 (36) up;
// - the song (scene chain, or every used scene) as one pattern per group, Scene 1, as MIDI2Maschine.
//   Notes are cut at the track's next step (a Circuit track plays one sample at a time), One Shot notes
//   last the sample's length at their pitch, Gated notes their gate.
import { songOf, renderSong, sceneOrder, defaultOrderKind, usedScenes, PPQ as CPPQ } from '../../circuitgm/js/song.js';
import { fillProject, PPQ } from './m2ms-core.js';

export const VERSION = '0.1';
const UNPITCHED = 60;
const ZONES = 16;
const STEP = PPQ / 4;                            // lengths round up to a 1/16 step
const NOTE_RE = /\s([A-G])([#b]?)(-?\d)$/;
const SEMI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const pad3 = (n) => String(n).padStart(3, '0');
export const GROUPS = 'ABCDEFGH';
export const MODES = ['One Shot', 'Gated', 'Loop'];

// "Voodoo Lead D#4" -> 63 (C4 = 60, as Circuit2Circuit names its renders); null without a note.
export function rootFromName(name) {
  const m = NOTE_RE.exec(name || '');
  if (!m) return null;
  const n = SEMI[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12 * (Number(m[3]) + 1);
  return n >= 0 && n <= 127 ? n : null;
}

// RIFF WAVE header: { frames, rate, channels, bits } (null if it isn't a PCM WAV).
export function wavInfo(b) {
  if (!b || b.length < 44) return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const tag = (o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
  let o = 12, fmt = null;
  while (o + 8 <= b.length) {
    const id = tag(o), size = dv.getUint32(o + 4, true);
    if (id === 'fmt ') fmt = { channels: dv.getUint16(o + 10, true), rate: dv.getUint32(o + 12, true), align: dv.getUint16(o + 20, true), bits: dv.getUint16(o + 22, true) };
    if (id === 'data' && fmt) return { frames: Math.floor(Math.min(size, b.length - o - 8) / fmt.align), rate: fmt.rate, channels: fmt.channels, bits: fmt.bits };
    o += 8 + size + (size & 1);
  }
  return null;
}

export const safeName = (s) => String(s || '').normalize('NFKD').replace(/[^\x20-\x7e]/g, '').replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim();
// A project name for the Maschine: the Circuit project's name, or the pack's when that is the
// hardware's default ("User Session"), or nothing.
export function defaultName(pack, entry) {
  const n = safeName(entry.name);
  const pk = safeName(pack.name);
  if (!n || /^user session$/i.test(n)) return pk || `Project ${entry.slot + 1}`;
  return n;
}
export const sampleFile = (pack, slot) => `${pad3(slot + 1)} ${safeName(pack.samples[slot]?.name) || 'Sample'}.wav`;

// ---------- 1. Read the project ----------
// opts: { orderKind: 'chain' | 'used' | 'custom', custom: '1-4, 2' }
export function analyse(pack, entry, opts = {}) {
  if (pack.product !== 'circuit-rhythm') throw new Error('Circuit2Maschine reads Circuit Rhythm packs for now; Circuit Tracks is next.');
  const song = songOf(pack, entry);
  const orderKind = opts.orderKind ?? defaultOrderKind(song);
  const order = sceneOrder(song, orderKind, opts.custom ?? '').filter((s) => song.scenes[s]);
  const r = renderSong(song, { order: order.length ? order : [0], sceneMutes: true, swing: true });
  const rows = entry.project.mix?.rows;
  const tracks = song.tracks.map((tr) => {
    const row = rows?.[tr.index];
    const hits = r.hits.filter((h) => h.track === tr.index && h.sample != null);
    const count = new Map();
    for (const h of hits) count.set(h.sample, (count.get(h.sample) ?? 0) + 1);
    return {
      index: tr.index, label: tr.label, sound: tr.sound, defaultSample: tr.defaultSample, hits, count,
      mode: row ? Math.min(2, row[1] ?? 0) : 0,                // 0 One Shot, 1 Gated, 2 Loop
      tune: row ? Math.round(0.2 * ((row[10] ?? 64) - 64)) : 0, // the Tune macro, in semitones
      level: row ? row[26] : 100, pan: row ? row[27] : 64,
      reverb: row ? row[28] ?? 0 : 0,
    };
  });
  return { pack, entry, song, order, orderKind, render: r, tracks, scenes: usedScenes(song) };
}

// ---------- 2. Keys for a track's samples ----------
// Returns { blocks: [{ slot, root, lo, hi, zones }], keyOf(hit) -> key, notes: [warnings] }.
export function keyLayout(pack, tr) {
  const notes = [];
  let slots = [...tr.count.keys()].filter((s) => pack.samples[s]?.present);
  const missing = [...tr.count.keys()].filter((s) => !pack.samples[s]?.present);
  if (missing.length) notes.push(`${tr.label}: sample${missing.length > 1 ? 's' : ''} ${missing.map((s) => s + 1).join(', ')} not in the pack; ${missing.length > 1 ? 'their' : 'its'} steps are left out.`);
  if (slots.length > ZONES) {
    slots.sort((a, b) => tr.count.get(b) - tr.count.get(a));
    notes.push(`${tr.label}: plays ${slots.length} samples; the ${ZONES} most used are kept.`);
    slots = slots.slice(0, ZONES);
  }
  if (!slots.length) {                             // no steps: its default sample, to play by hand
    const d = [tr.defaultSample, ...pack.samples.map((s) => s.slot)].find((s) => s != null && pack.samples[s]?.present);
    if (d == null) return { blocks: [], keyOf: () => null, notes };
    slots = [d];
  }
  slots.sort((a, b) => a - b);
  const span = new Map(slots.map((s) => [s, [Infinity, -Infinity]]));
  for (const h of tr.hits) {
    const sp = span.get(h.sample);
    if (!sp) continue;
    const d = h.note - UNPITCHED + tr.tune;
    sp[0] = Math.min(sp[0], d); sp[1] = Math.max(sp[1], d);
  }
  for (const sp of span.values()) if (sp[0] > sp[1]) { sp[0] = tr.tune; sp[1] = tr.tune; }
  const fits = (bl) => bl.every((b, i) => b.root >= 0 && b.root <= 127 && b.lo >= 0 && b.hi <= 127 && (i === 0 || b.lo > bl[i - 1].hi));
  const make = (s, root) => ({ slot: s, root, lo: root + span.get(s)[0], hi: root + span.get(s)[1] });
  let blocks = null;
  if (slots.length === 1) {               // at its named note, else C3: the Circuit's own note numbers
    const named = rootFromName(pack.samples[slots[0]].name);
    for (const root of named != null ? [named, UNPITCHED] : [UNPITCHED]) {
      blocks = [make(slots[0], root)];
      if (fits(blocks)) break;
      blocks = null;
    }
  } else {
    // named per-octave renders: each sample at its own note, so the group plays like a multisample
    const roots = slots.map((s) => rootFromName(pack.samples[s].name));
    if (roots.every((x) => x != null)) {
      const bl = slots.map((s, i) => make(s, roots[i])).sort((a, b) => a.lo - b.lo);
      if (fits(bl)) blocks = bl;
    }
    if (!blocks) {                                 // one block of keys after another, from C1
      for (const start of [36, 0]) {
        let at = start;
        const bl = slots.map((s) => { const b = make(s, at - span.get(s)[0]); at = b.hi + 1; return b; });
        if (fits(bl)) { blocks = bl; break; }
      }
    }
  }
  if (!blocks) {                                   // too wide: unpitched, one key each from C1
    notes.push(`${tr.label}: its pitched steps don't fit on one keyboard; they play unpitched.`);
    for (const s of slots) span.set(s, [0, 0]);
    blocks = slots.map((s, i) => make(s, 36 + i));
  }
  const rootOf = new Map(blocks.map((b) => [b.slot, b.root]));
  // spread the keyboard: every key 0-127 belongs to one block, then to one of the 16 zones
  blocks.forEach((b, i) => {
    b.lo = i === 0 ? 0 : blocks[i - 1].hi + 1;
    b.hi = i === blocks.length - 1 ? 127 : Math.max(b.lo, blocks[i + 1].lo - 1);
    b.zones = 1;
  });
  for (let k = blocks.length; k < ZONES; k++) {
    const b = blocks.filter((x) => x.zones < x.hi - x.lo + 1).sort((x, y) => (y.hi - y.lo + 1) / y.zones - (x.hi - x.lo + 1) / x.zones)[0];
    b.zones++;
  }
  const keyOf = (h) => (rootOf.has(h.sample) ? rootOf.get(h.sample) + Math.max(span.get(h.sample)[0], Math.min(span.get(h.sample)[1], h.note - UNPITCHED + tr.tune)) : null);
  return { blocks, keyOf, notes };
}

// ---------- 3. Groups ----------
// info(slot) -> { frames, rate } of the pack's sample (wavInfo of its bytes).
// opts: { name, muted: Set of track indices }
export function arrange(an, info, opts = {}) {
  const { pack, song, render } = an;
  const name = safeName(opts.name) || 'Circuit2Maschine';
  const tempo = song.tempo || 120;
  const scale = PPQ / CPPQ;
  const warnings = [];
  const ticksPerSec = tempo / 60 * PPQ;
  const length = Math.max(STEP, Math.ceil(render.length * scale / STEP) * STEP);
  const groups = an.tracks.map((tr) => {
    const lay = keyLayout(pack, tr);
    warnings.push(...lay.notes);
    if (!lay.blocks.length) return { track: tr, sound: null, notes: [], blocks: [] };
    const zones = [];
    for (const b of lay.blocks) {
      const inf = info(b.slot) || { frames: 48000, rate: 48000 };
      const w = b.hi - b.lo + 1;
      for (let z = 0; z < b.zones; z++) {
        const lo = b.lo + Math.floor(z * w / b.zones), hi = b.lo + Math.floor((z + 1) * w / b.zones) - 1;
        zones.push({ slot: b.slot, path: `Projects/${name} Samples/${sampleFile(pack, b.slot)}`, frames: Math.max(2, inf.frames),
          loop: tr.mode === 2 ? [0, Math.max(1, inf.frames - 1)] : null, root: b.root, lo, hi });
      }
    }
    // notes: in Maschine ticks, cut at the track's next step
    const hits = tr.hits.filter((h) => lay.keyOf(h) != null).sort((a, b) => a.tick - b.tick);
    const notes = [];
    hits.forEach((h, i) => {
      const pos = Math.round(h.tick * scale);
      const key = lay.keyOf(h);
      const root = lay.blocks.find((b) => b.slot === h.sample).root;
      const inf = info(h.sample) || { frames: 48000, rate: 48000 };
      const own = inf.frames / inf.rate * 2 ** (-(key - root) / 12) * ticksPerSec;   // the sample at its pitch
      let next = Infinity;
      for (let j = i + 1; j < hits.length; j++) if (hits[j].tick > h.tick) { next = Math.round(hits[j].tick * scale); break; }
      const gate = h.dur * scale;
      const dur = tr.mode === 0 ? own : tr.mode === 1 ? Math.min(gate, own) : gate;
      notes.push([pos, key, h.vel, Math.max(1, Math.round(Math.min(dur, next - pos)))]);
    });
    // the same tick twice (two hits on one micro step): keep the louder
    const seen = new Map();
    for (const n of notes) { const k = n[0]; if (!seen.has(k) || seen.get(k)[2] < n[2]) seen.set(k, n); }
    const list = [...seen.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    return { track: tr, sound: tr.sound || `Track ${tr.index + 1}`, zones, blocks: lay.blocks, notes: list, total: list.length };
  });
  return { name, tempo, length, bars: length / (4 * PPQ), groups, warnings };
}

// The samples the project needs: [{ slot, file }] (saved as Projects/<name> Samples/<file>).
export const samplesUsed = (r) => {
  const m = new Map();
  for (const g of r.groups) for (const z of g.zones ?? []) m.set(z.slot, z.path.split('/').pop());
  return [...m].sort((a, b) => a[0] - b[0]).map(([slot, file]) => ({ slot, file }));
};

// ---------- 4. Build ----------
export function buildProject(template, plan, an, info, opts = {}) {
  const r = arrange(an, info, opts);
  const muted = opts.muted ?? new Set();
  const groups = plan.groups.map((gp, g) => {
    const grp = r.groups[g];
    if (!grp?.zones?.length) return null;
    let notes = muted.has(g) ? [] : grp.notes;
    if (notes.length > gp.cap) {
      r.warnings.push(`${grp.track.label}: ${notes.length} notes, only the first ${gp.cap} fit in group ${GROUPS[g]}.`);
      notes = notes.slice(0, gp.cap);
    }
    return { name: grp.sound, type: 2, notes, zones: grp.zones };
  });
  if (groups.every((g) => !g)) throw new Error('This project plays no samples that are in the pack.');
  return { bytes: fillProject(template, plan, { tempo: r.tempo, length: r.length, groups, name: r.name }), ...r };
}
