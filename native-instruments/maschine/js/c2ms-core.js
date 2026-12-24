// Circuit2Maschine core: a Circuit Rhythm or Circuit Tracks project -> a Maschine 3 project (.mxprj)
// for the Maschine+.
// Runs in browsers and Node. Reads the project with CircuitGM's song model (novation/circuit/js/song.js, as
// Circuit2MIDI and Circuit2Move do) and writes it with MIDI2Maschine's template writer
// (m2ms-core.js fillProject: values rewritten in place, nothing added).
//
// Layout 0.1 (docs/circuit2maschine-design.md):
// - Circuit track 1-8 -> group A-H, its sound on pad 1: one Sampler with the template's 16 zones,
//   playing the pack's own samples (saved beside the project, Projects/<name> Samples/);
// - samples whose names end in a note ("Voodoo Lead D3", Circuit2Circuit's renders) sit at that note,
//   so the group plays in tune like a multisample; otherwise one sample covers the keyboard at root 60
//   (the Circuit's own note numbers), and several samples get a block of keys each from C1 (36) up;
// - Circuit Tracks: Synth 1, Synth 2, MIDI 1, MIDI 2, Drum 1-4 -> groups A-H. Synth and MIDI tracks play a
//   MaschineGM sound (TracksGM patch number, else a guess from the patch name; MIDI tracks 001 Grand
//   Piano), which must be in the user's Sounds folder; drum tracks play their samples like Rhythm tracks;
// - the song (scene chain, or every used scene) as one pattern per group, Scene 1, as MIDI2Maschine.
//   Notes are cut at the track's next step (a Circuit track plays one sample at a time), One Shot notes
//   last the sample's length at their pitch, Gated notes their gate.
import { songOf, renderSong, sceneOrder, defaultOrderKind, usedScenes, guessProgram, patternTicks, PPQ as CPPQ } from '../../../novation/circuit/js/song.js';
import { fillProject, PPQ } from './m2ms-core.js?v=20261224ls';
import { ampEnvelope } from '../../../novation/circuit/js/song.js';
import { noteName } from '../../../novation/circuit/js/c2c/coverage.js';
import { wavBytes, RATE as RRATE } from '../../../novation/circuit/js/c2c/render.js';
import { synthPatches, windowRoots, sustainLoop, heldRms, LOUD_RMS, LOOP_HOLD, LOOP_SUSTAIN, MAX_HOLD } from '../../../teenage-engineering/ep/js/sources/tracks.js';

export const VERSION = '0.6.4';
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
  const rhythm = pack.product === 'circuit-rhythm';
  const tracksGM = /tracksgm/i.test(pack.name);
  const song = songOf(pack, entry);
  const orderKind = opts.orderKind ?? defaultOrderKind(song);
  const order = sceneOrder(song, orderKind, opts.custom ?? '').filter((s) => song.scenes[s]);
  const r = renderSong(song, { order: order.length ? order : [0], sceneMutes: true, swing: true });
  const rows = entry.project.mix?.rows;
  // FX sends 0-127: a Rhythm track's settings bytes 28/29; Circuit Tracks keeps them in the tail, in the
  // order Synth 1, Synth 2, Drum 1-4, MIDI 1, MIDI 2 (our tracks: Synth 1, Synth 2, MIDI 1, MIDI 2, Drum 1-4)
  const fx = entry.project.fx ?? {};
  const SEND_AT = [0, 1, 6, 7, 2, 3, 4, 5];
  const bypass = !!fx.fxBypass;
  const tracks = song.tracks.map((tr) => {
    const row = rows?.[tr.index];
    const gm = tr.kind === 'synth' || tr.kind === 'midi';
    const hits = r.hits.filter((h) => h.track === tr.index && (gm || h.sample != null));
    const count = new Map();
    for (const h of hits) count.set(h.sample, (count.get(h.sample) ?? 0) + 1);
    return {
      index: tr.index, label: tr.label, kind: tr.kind, gm, sound: tr.sound, defaultSample: tr.defaultSample, hits, count,
      // a MaschineGM sound for a Circuit Tracks synth or MIDI track (GM program 1-128)
      prog: tr.kind === 'synth' ? 1 + (tracksGM && tr.patchSlot < 128 ? tr.patchSlot : guessProgram(tr.sound, 80)) : tr.kind === 'midi' ? 1 : null,
      mode: gm ? 1 : row ? Math.min(2, row[1] ?? 0) : 0,       // 0 One Shot, 1 Gated, 2 Loop
      tune: row ? Math.round(0.2 * ((row[10] ?? 64) - 64)) : 0, // the Tune macro, in semitones
      level: row ? row[26] : 100, pan: row ? row[27] : 64,
      reverb: bypass ? 0 : row ? row[28] ?? 0 : fx.reverbSends?.[SEND_AT[tr.index]] ?? 0,
      delay: bypass ? 0 : row ? row[29] ?? 0 : fx.delaySends?.[SEND_AT[tr.index]] ?? 0,
    };
  });
  // the song grid: one column per scene in play order, one cell per track (its pattern chain, or null
  // when the scene's mute mask silences it)
  const sections = r.sceneStarts.map((st) => {
    const sc = song.scenes[st.scene];
    return {
      scene: st.scene, tick: st.tick, length: st.length,
      cells: song.tracks.map((tr) => {
        if ((sc.mask >> tr.index) & 1) return null;
        const c = sc.chains[tr.index];
        const n = r.hits.filter((h) => h.track === tr.index && h.tick >= st.tick && h.tick < st.tick + st.length).length;
        let chain = 0;
        for (let p = c.start; p <= c.end; p++) chain += patternTicks(tr.patterns[p]);
        return { label: c.start === c.end ? String(c.start + 1) : `${c.start + 1}-${c.end + 1}`, start: c.start, end: c.end, chain, notes: n };
      }),
    };
  });
  return { pack, entry, song, rhythm, order, orderKind, render: r, tracks, sections, scenes: usedScenes(song) };
}

// Hits left after the grid's mutes: cellMutes holds "<section index>|<track>".
function audible(an, tr, cellMutes) {
  if (!cellMutes?.size) return tr.hits;
  const off = an.sections.map((sc, i) => cellMutes.has(`${i}|${tr.index}`) && sc).filter(Boolean);
  if (!off.length) return tr.hits;
  return tr.hits.filter((h) => !off.some((sc) => h.tick >= sc.tick && h.tick < sc.tick + sc.length));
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
    const d = (h.note ?? UNPITCHED) - UNPITCHED + tr.tune;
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
  const keyOf = (h) => (rootOf.has(h.sample) ? rootOf.get(h.sample) + Math.max(span.get(h.sample)[0], Math.min(span.get(h.sample)[1], (h.note ?? UNPITCHED) - UNPITCHED + tr.tune)) : null);
  return { blocks, keyOf, notes };
}

// ---------- 3. Groups ----------
// info(slot) -> { frames, rate } of the pack's sample (wavInfo of its bytes).
// opts: { name, zones (data/mgm-zones.json, for Circuit Tracks synth and MIDI tracks), progs: [t] -> GM 1-128,
//         cellMutes: Set of "<section>|<track>" (no notes for that track in that scene) }
export function arrange(an, info, opts = {}) {
  const { pack, song, render } = an;
  const name = safeName(opts.name) || 'Circuit2Maschine';
  const tempo = song.tempo || 120;
  const scale = PPQ / CPPQ;
  const warnings = [];
  const ticksPerSec = tempo / 60 * PPQ;
  const length = Math.max(STEP, Math.ceil(render.length * scale / STEP) * STEP);
  const groups = an.tracks.map((tr) => {
    if (tr.kind === 'synth' && opts.renders?.has(tr.index)) return renderGroup(tr, audible(an, tr, opts.cellMutes), opts.renders.get(tr.index), name, scale);
    if (tr.gm) return gmGroup(tr, audible(an, tr, opts.cellMutes), opts, scale, warnings);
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
    const hits = audible(an, tr, opts.cellMutes).filter((h) => lay.keyOf(h) != null).sort((a, b) => a.tick - b.tick);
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

// A Circuit Tracks synth or MIDI track on a MaschineGM sound: the notes as they are (chords, ties).
function gmGroup(tr, hits, opts, scale, warnings) {
  const zones = opts.zones;
  let prog = opts.progs?.[tr.index] ?? tr.prog;
  if (!zones?.[String(prog)]) {
    if (tr.hits.length) warnings.push(`${tr.label}: no MaschineGM sound ${prog}; using 001 Grand Piano.`);
    prog = 1;
  }
  const snd = zones?.[String(prog)];
  if (!snd) return { track: tr, sound: null, notes: [], blocks: [], zones: null };
  const notes = hits.map((h) => [Math.round(h.tick * scale), h.note, h.vel, Math.max(1, Math.round(h.dur * scale))])
    .filter((n) => n[1] >= 0 && n[1] <= 127);
  // the same note again before the last one ends: end the last one there
  notes.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const last = new Map();
  const out = [];
  for (const n of notes) {
    const p = last.get(n[1]);
    if (p && p[0] === n[0]) { if (n[2] > p[2]) { p[2] = n[2]; p[3] = Math.max(p[3], n[3]); } continue; }
    if (p && p[0] + p[3] > n[0]) p[3] = n[0] - p[0];
    last.set(n[1], n); out.push(n);
  }
  return {
    track: tr, sound: snd.name, prog, gm: true, blocks: [], notes: out, total: out.length,
    zones: snd.zones.map((zn) => ({ ...zn, path: `Sounds/${snd.name} Samples/${zn.file}` })),
  };
}

// A Circuit Tracks synth played by renders of its own patch (planRenders / useRenders): the notes as
// they are, a Mono or Auto-Glide patch one note at a time.
function renderGroup(tr, hits, rd, name, scale) {
  const notes = hits.map((h) => [Math.round(h.tick * scale), h.note, h.vel, Math.max(1, Math.round(h.dur * scale))])
    .filter((n) => n[1] >= 0 && n[1] <= 127).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const out = [];
  const last = new Map();
  for (const n of notes) {
    const p = last.get(n[1]);
    if (p && p[0] === n[0]) { if (n[2] > p[2]) p[2] = n[2]; continue; }
    if (p && p[0] + p[3] > n[0]) p[3] = n[0] - p[0];
    last.set(n[1], n); out.push(n);
  }
  if (rd.mono) for (let i = 0; i + 1 < out.length; i++) {
    const nx = out.slice(i + 1).find((m) => m[0] > out[i][0]);
    if (nx && out[i][0] + out[i][3] > nx[0]) out[i][3] = nx[0] - out[i][0];
  }
  return {
    track: tr, sound: rd.name, rendered: true, blocks: [], notes: out, total: out.length, renders: rd.files,
    zones: rd.zones.map((zn) => ({ ...zn, path: `Projects/${name} Samples/${zn.file}` })),
  };
}

// ---------- Tracks synth renders (as Tracks2EP / Circuit2Circuit: TracksDECK's engine) ----------
// One render per note the patch plays, or per 2, 3 ... neighbouring notes when that is what fits in
// the Sampler's 16 zones (at most one per octave). A patch that sustains is rendered until its
// envelope settles and gets a sustain loop, so notes hold for as long as they are played.
export const RENDER_ZONES = 16;
export const RENDER_TRIM_DB = -12;   // peak about -13 dBFS (Ian's test 4b, 9 Dec: synths still ~20% too loud at -10)
export const RENDER_RMS = LOUD_RMS - 12;
export function planRenders(an, which = null) {
  if (an.rhythm) return [];
  const { pack, entry, song } = an;
  const secs = (ticks) => (ticks / CPPQ) * 60 / (song.tempo || 120);
  const jobs = [];
  for (const p of synthPatches(pack, entry.project)) {
    const tr = an.tracks[p.index];
    if (which && !which.has(p.index)) continue;
    const notes = tr.hits.filter((h) => h.note != null);
    if (!notes.length) continue;
    const uses = notes.map((h) => ({ pitch: h.note, seconds: secs(h.dur), vel: h.vel }));
    let roots;
    for (let n = 0; n <= 6 && !(roots?.length <= RENDER_ZONES); n++) roots = windowRoots(uses, n);
    const env = ampEnvelope(p.bytes);
    const settle = env ? env.attack + (env.sustain >= 0.95 ? 0 : 3 * env.decay) : 0;
    const loopHold = env && env.sustain >= LOOP_SUSTAIN ? Math.max(LOOP_HOLD, settle + 0.6) : Infinity;
    for (const g of roots) {
      let hold = g.hold;
      const loop = hold > loopHold && loopHold < MAX_HOLD;
      if (loop) hold = loopHold; else hold = Math.min(hold, MAX_HOLD);
      jobs.push({ id: `S${p.index + 1}_${g.root}`, group: `S${p.index + 1}`, patch: p.bytes, note: g.root, vel: g.vel,
        hold: Math.max(0.05, hold), tail: p.tail, bpm: song.tempo || 120, root: g.root, synth: p.index, loop, settle,
        name: `${safeName(p.name) || `Synth ${p.index + 1}`} ${noteName(g.root)}`, patchName: safeName(p.name) || `Synth ${p.index + 1}`, mono: p.bytes[32] < 2 });
    }
  }
  return jobs;
}

// The renders (renderJobs: Map(job id -> 48 kHz mono WAV)) -> Map(track -> { name, mono, zones, files }),
// for arrange's opts.renders. Each render is one block of keys around its root (split at the midpoints
// between roots), spread over the 16 zones; a looped render keeps its loop.
export function useRenders(jobs, wavs) {
  const out = new Map();
  for (const t of new Set(jobs.map((j) => j.synth))) {
    const js = jobs.filter((j) => j.synth === t && wavs.has(j.id)).sort((a, b) => a.root - b.root);
    if (!js.length) continue;
    const loudest = Math.max(...js.map((j) => heldRms(wavs.get(j.id), j.hold)));
    // Headroom: renders peak at 0.89 (-1 dBFS) and the Maschine has no master limiter, so chords and
    // several groups together clipped (Ian's test 4, 8 Dec: synths overdriven, samples fine). Each patch's
    // renders are also brought down by RENDER_TRIM_DB, and the loudest held note to at most RENDER_RMS.
    const gain = Math.min(10 ** (RENDER_TRIM_DB / 20), 10 ** ((RENDER_RMS - loudest) / 20));
    const files = [];
    const blocks = js.map((j, i) => {
      const w = wavs.get(j.id);
      const lp = j.loop ? sustainLoop(w, j, RRATE) : null;
      let x = lp?.y;
      if (!x) {
        const v = new DataView(w.buffer, w.byteOffset + 44);
        x = new Float32Array((w.length - 44) >> 1);
        for (let k = 0; k < x.length; k++) x[k] = v.getInt16(k * 2, true) / 32768;
      }
      const file = `R${t + 1} ${j.name}.wav`;
      files.push({ file, bytes: wavBytes(x, gain) });
      const lo = i === 0 ? 0 : Math.floor((js[i - 1].root + j.root) / 2) + 1;
      const hi = i === js.length - 1 ? 127 : Math.floor((j.root + js[i + 1].root) / 2);
      return { file, root: j.root, lo, hi, frames: x.length, loop: lp ? [lp.ls, lp.end] : null, zones: 1 };
    });
    for (let k = blocks.length; k < RENDER_ZONES; k++) {
      const b = blocks.filter((x) => x.zones < x.hi - x.lo + 1).sort((x, y) => (y.hi - y.lo + 1) / y.zones - (x.hi - x.lo + 1) / x.zones)[0];
      if (!b) break;
      b.zones++;
    }
    const zones = [];
    for (const b of blocks) {
      const w = b.hi - b.lo + 1;
      for (let z = 0; z < b.zones; z++) {
        zones.push({ file: b.file, frames: Math.max(2, b.frames), loop: b.loop, root: b.root,
          lo: b.lo + Math.floor(z * w / b.zones), hi: b.lo + Math.floor((z + 1) * w / b.zones) - 1 });
      }
    }
    while (zones.length < RENDER_ZONES) zones.push({ ...zones[zones.length - 1] });   // fewer keys than zones: repeat the last
    out.set(t, { name: js[0].patchName, mono: js[0].mono, zones, files, looped: blocks.filter((b) => b.loop).length, count: blocks.length });
  }
  return out;
}

// Rendered synth samples the project needs: [{ file, bytes }] (saved as Projects/<name> Samples/<file>).
export const rendersUsed = (r) => r.groups.flatMap((g) => g.renders ?? []);

// MaschineGM sounds the project needs in the user's Sounds folder.
export const soundsUsed = (r) => [...new Set(r.groups.filter((g) => g.gm).map((g) => g.sound))];

// The pack's own samples go into the project 15% quieter (Ian's test 4b, 9 Dec: drums ~15% too loud with
// several groups playing; the Maschine has no master limiter). 16- and 24-bit PCM WAVs are scaled; other
// formats are copied as they are.
export const SAMPLE_GAIN = 0.85;
export function scaleWav(b, gain = SAMPLE_GAIN) {
  if (!b || b.length < 44) return b;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const tag = (o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return b;
  let o = 12, fmt = null;
  while (o + 8 <= b.length) {
    const id = tag(o), size = dv.getUint32(o + 4, true);
    if (id === 'fmt ') fmt = { format: dv.getUint16(o + 8, true), bits: dv.getUint16(o + 22, true) };
    if (id === 'data' && fmt) {
      if (fmt.format !== 1 && fmt.format !== 0xfffe) return b;
      if (fmt.bits !== 16 && fmt.bits !== 24) return b;
      const out = b.slice();
      const ov = new DataView(out.buffer);
      const end = Math.min(b.length, o + 8 + size);
      if (fmt.bits === 16) for (let i = o + 8; i + 1 < end; i += 2) ov.setInt16(i, Math.round(dv.getInt16(i, true) * gain), true);
      else for (let i = o + 8; i + 2 < end; i += 3) {
        let v = b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
        if (v & 0x800000) v -= 0x1000000;
        v = Math.round(v * gain);
        out[i] = v & 255; out[i + 1] = (v >> 8) & 255; out[i + 2] = (v >> 16) & 255;
      }
      return out;
    }
    o += 8 + size + (size & 1);
  }
  return b;
}

// The samples the project needs: [{ slot, file }] (saved as Projects/<name> Samples/<file>).
export const samplesUsed = (r) => {
  const m = new Map();
  for (const g of r.groups) for (const z of g.zones ?? []) if (z.slot != null) m.set(z.slot, z.path.split('/').pop());
  return [...m].sort((a, b) => a[0] - b[0]).map(([slot, file]) => ({ slot, file }));
};

// ---------- 4. Build ----------
export function buildProject(template, plan, an, info, opts = {}) {
  if (plan.version === 2) return buildScenes(template, plan, an, info, opts);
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
  if (groups.every((g) => !g)) throw new Error('This project has nothing the Maschine can play.');
  return { bytes: fillProject(template, plan, { tempo: r.tempo, length: r.length, groups, name: r.name }), ...r };
}

// ---------- 5. Template 4: Circuit patterns and scenes as Maschine patterns and scenes ----------
// Circuit scene n -> Maschine Scene n. In it, each group plays the pattern holding its track's chain:
// a single Circuit pattern n sits in the group's pattern slot n (so the numbers match the Circuit),
// a chain ("1-3") in slots 9-16, named after the chain. A pattern holds one pass of the chain and
// loops on its own, as on the Circuit. A muted cell (the scene's mutes, or the page grid) leaves the
// slot empty. Aux 1 / Aux 2 levels follow the Circuit's reverb and delay sends.
// Sends are 6 dB lower than in 0.4-0.5.2 (x 0.5 before the curve, x 0.82 on the level) since the Plate Reverb and
// Beat Delay now run at Mix 100% (FX_MIX), which roughly doubles the wet return and stops the dry leak.
// Then 10% lower again (SEND_TRIM, Ian 9 Dec after test 4d: "a bit overdone").
export const SEND_TRIM = 0.9;
// Group faders at -13 dB (18 Dec 2026, measured on Ian's Maschine+ with tools/mplus_levels.py): Voodoo People's
// groups rendered at their 0 dB faders summed to +11 dBFS peaks and -3.7 dBFS RMS in its loudest scene, so the
// master Limiter squashed the mix. 13 dB lower puts that scene near NI's demo mixes (about -17 dBFS RMS) with
// peaks under the Limiter's ceiling. Sends are post-fader, so the effects keep their balance.
// faderLevel(-13) = 0.489, which the Maschine shows as -12.0 dB (its law isn't a pure power curve below -6 dB).
// Re-measured (test 11): loudest scene -15.6 dBFS RMS, peak -1.0 dBFS, nothing reaches the Limiter's -0.3 dB.
export const GROUP_DB = -13;
export const faderLevel = (db) => 0.75 * Math.pow(10 ** (db / 20), 1 / 3.5);
export const sendLevel = (send) => (send > 0 ? SEND_TRIM * 0.75 * Math.pow(0.5 * Math.min(127, send) / 127, 1 / 3.5) : 0);
// Plate Reverb and Beat Delay Mix in data/c2m-template.mxprj: a float twice at each offset, 0.5 in Ian's
// Template 4. Send effects belong at 100% (Ian, 9 Dec, from the EP2Maschine thread). Written only where the
// template still holds 0.5 there, so a rebuilt template can't be damaged.
export const FX_MIX = [497024, 502660];
function fxMixFull(template) {
  const t = template.slice();
  const dv = new DataView(t.buffer, t.byteOffset, t.byteLength);
  for (const o of FX_MIX) {
    if (o + 8 > t.length || dv.getFloat32(o, true) !== 0.5 || dv.getFloat32(o + 4, true) !== 0.5) continue;
    dv.setFloat32(o, 1, true); dv.setFloat32(o + 4, 1, true);
  }
  return t;
}

export function arrangeScenes(an, info, opts = {}, max = { patterns: 16, cap: 1024 }) {
  const r = arrange(an, info, { ...opts, cellMutes: null });
  const scale = PPQ / CPPQ;
  const cellMutes = opts.cellMutes ?? new Set();
  const scenes = [];                                // [Circuit scene] -> [group] -> slot | null
  r.groups.forEach((grp, g) => {
    grp.patterns = Array(max.patterns).fill(null);
    grp.slotOf = new Map();
    if (!grp.zones?.length) return;
    const free = (k) => grp.patterns[k] == null;
    an.sections.forEach((sec, si) => {
      const cell = sec.cells[g];
      scenes[sec.scene] = scenes[sec.scene] ?? Array(GROUPS.length).fill(null);
      if (!cell || cellMutes.has(`${si}|${g}`)) return;
      const key = `${cell.start}-${cell.end}`;
      if (!grp.slotOf.has(key)) {
        let k = cell.start === cell.end && cell.start < max.patterns && free(cell.start) ? cell.start : -1;
        if (k < 0) for (let j = 8; j < max.patterns && k < 0; j++) if (free(j)) k = j;
        if (k < 0) for (let j = 0; j < max.patterns && k < 0; j++) if (free(j)) k = j;
        if (k < 0) {
          r.warnings.push(`${grp.track.label}: more than ${max.patterns} different pattern chains; scene ${sec.scene + 1} leaves it out.`);
          return;
        }
        const t0 = Math.round(sec.tick * scale), len = Math.max(STEP, Math.round(cell.chain * scale));
        let notes = grp.notes.filter((n) => n[0] >= t0 && n[0] < t0 + len)
          .map((n) => [n[0] - t0, n[1], n[2], Math.max(1, Math.min(n[3], t0 + len - n[0]))]);
        if (notes.length > max.cap) {
          r.warnings.push(`${grp.track.label}: pattern ${cell.label} has ${notes.length} notes, only the first ${max.cap} fit.`);
          notes = notes.slice(0, max.cap);
        }
        grp.patterns[k] = { name: cell.label, length: len, notes };
        grp.slotOf.set(key, k);
      }
      scenes[sec.scene][g] = grp.slotOf.get(key);
    });
    grp.aux = [sendLevel(grp.track.reverb), sendLevel(grp.track.delay)];
  });
  return { ...r, scenes };
}

function buildScenes(template, plan, an, info, opts) {
  const r = arrangeScenes(an, info, opts, { patterns: plan.patternsMax, cap: plan.groups[0].cap });
  const muted = opts.muted ?? new Set();
  const groups = plan.groups.map((gp, g) => {
    const grp = r.groups[g];
    if (!grp?.zones?.length) return null;
    return {
      name: grp.sound, type: 2, zones: grp.zones, aux: grp.aux, fader: faderLevel(opts.groupDb ?? GROUP_DB),
      patterns: grp.patterns.map((p) => (p && !muted.has(g) ? p : { name: 'Empty', length: 4 * PPQ, notes: [] })),
    };
  });
  if (groups.every((g) => !g)) throw new Error('This project has nothing the Maschine can play.');
  const scenes = Array.from({ length: plan.scenesMax }, (_, s) => (r.scenes[s] ?? []).map((k, g) => (muted.has(g) ? null : k)));
  return { bytes: fillProject(fxMixFull(template), plan, { tempo: r.tempo, length: r.length, groups, scenes, name: r.name }), ...r };
}
