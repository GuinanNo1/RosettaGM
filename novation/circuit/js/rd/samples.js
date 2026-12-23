// RhythmDECK's sample slots (0.9): load, move, swap, copy, delete and rename the 128 samples of the
// pack open in the browser, with undo. Projects name samples by slot number, so when a sample
// moves, every project in the pack is renumbered with it: the files, the projects already read, the
// one being edited and its undo history. No page code here; the list is js/rhythmdeck.js.
import { rhythmMapBytes, rhythmMapRefs, NO_SAMPLE } from '../rhythm.js?v=20261224s';
import { wavSeconds, SAMPLE_LIMIT } from '../m2r/build.js';

export { SAMPLE_LIMIT };
export const SLOTS = 128;
export const MAX_SECONDS = 32;            // the Rhythm's longest sample (Components guide)
const MAX_UNDO = 100;

export class SampleSlots {
  // projects() -> the pack's project entries (rproject.js packProjects);
  // history() -> { entry, snaps }: the open project's entry and its undo snapshots.
  constructor(pack, { projects, history = () => ({ entry: null, snaps: [] }) }) {
    this.pack = pack;
    this.projects = projects;
    this.history = history;
    this.touched = new Set();             // slots changed since the pack was opened
    this.renumbered = new Set();          // project slots whose file was renumbered
    this.undoList = [];
    this.redoList = [];
    this.lengths = new WeakMap();
    this.normalise();
  }

  // Every slot gets an entry with a file name of its own (an empty slot keeps its name in the
  // index, as Components writes it).
  normalise() {
    const list = (this.pack.index.samples ??= []);
    const seen = new Set();
    for (let i = 0; i < SLOTS; i++) {
      const e = (list[i] = { name: '', ...(list[i] ?? {}) });
      const old = e.url;
      if (!e.url || seen.has(e.url)) {
        let url = `samples/sample_${i}.wav`;
        for (let n = 2; seen.has(url) || list.some((x, j) => j !== i && x?.url === url); n++) url = `samples/sample_${i}_${n}.wav`;
        e.url = url;
        if (old && this.pack.files.has(old)) this.pack.files.set(url, this.pack.files.get(old));
      }
      seen.add(e.url);
    }
  }

  get(i) {
    const e = this.pack.index.samples[i];
    const bytes = this.pack.files.get(e.url) ?? null;
    return { name: bytes ? e.name || '' : '', bytes };
  }
  has(i) { return this.pack.files.has(this.pack.index.samples[i].url); }
  put(i, { name, bytes }) {
    const e = this.pack.index.samples[i];
    e.name = bytes ? name : '';
    if (bytes) this.pack.files.set(e.url, bytes); else this.pack.files.delete(e.url);
    this.touched.add(i);
  }
  seconds(i) {
    const { bytes } = this.get(i);
    if (!bytes) return 0;
    if (!this.lengths.has(bytes)) this.lengths.set(bytes, wavSeconds(bytes));
    return this.lengths.get(bytes);
  }
  total() { let n = 0; for (let i = 0; i < SLOTS; i++) n += this.seconds(i); return n; }
  nextEmpty(from) {
    for (let n = 0; n < SLOTS; n++) { const i = (from + n) % SLOTS; if (!this.has(i)) return i; }
    return null;
  }

  // slot -> the project slots that play it. A track's sample counts only when a step plays it.
  users() {
    const map = new Map();
    for (const e of this.projects()) {
      const p = e.project;
      if (!p || p.empty) continue;
      p.patterns.forEach((pats, t) => { for (const pat of pats) for (const s of pat.steps) {
        if (!s.mask) continue;
        const slot = s.sample === NO_SAMPLE ? p.defaultSamples[t] : s.sample;
        if (!map.has(slot)) map.set(slot, new Set());
        map.get(slot).add(e.slot);
      } });
    }
    return map;
  }

  // ---- edits. Each returns the slots whose sound changed; null when there was nothing to do.
  // Move to another slot; a sample already there comes back the other way.
  move(from, to) {
    if (from === to || !this.has(from)) return null;
    return this.run({ label: this.has(to) ? 'swap' : 'move', swap: [from, to] });
  }
  // Put a sample in a slot, over what is there. items: [{ slot, name, bytes }].
  set(items, label = 'load') {
    return items.length ? this.run({ label, after: items.map(({ slot, name, bytes }) => [slot, { name, bytes }]) }) : null;
  }
  rename(i, name) {
    if (!this.has(i) || name === this.get(i).name) return null;
    return this.run({ label: 'rename', after: [[i, { name, bytes: this.get(i).bytes }]] });
  }
  // Delete; with `instead`, everything that named the slot names that one from now on.
  remove(i, instead = null) {
    if (!this.has(i)) return null;
    return this.run({ label: 'delete', after: [[i, { name: '', bytes: null }]], redirect: instead == null || instead === i ? null : [i, instead] });
  }

  get canUndo() { return this.undoList.length > 0; }
  get canRedo() { return this.redoList.length > 0; }
  run(op) {
    this.redoList.length = 0;
    this.undoList.push(op);
    if (this.undoList.length > MAX_UNDO) this.undoList.shift();
    return this.apply(op);
  }
  redo() { const op = this.redoList.pop(); if (!op) return null; this.undoList.push(op); return { label: op.label, slots: this.apply(op) }; }
  undo() {
    const op = this.undoList.pop();
    if (!op) return null;
    this.redoList.push(op);
    if (op.swap) return { label: op.label, slots: this.apply(op) };   // a swap undoes itself
    for (const [i, s] of op.before) this.put(i, s);
    if (op.redirect) {
      // Only what named the deleted slot goes back: steps that already played the other one stay.
      const [from, to] = op.redirect;
      const back = (where) => (v, n) => (v === to && where?.has(n) ? from : v);
      this.eachProject((entry, obj) => back(op.where.get(obj) ?? op.where.get(entry.slot)));
    }
    return { label: op.label, slots: op.before.map(([i]) => i) };
  }
  apply(op) {
    if (op.swap) {
      const [a, b] = op.swap, x = this.get(a), y = this.get(b);
      this.put(a, y);
      this.put(b, x);
      this.eachProject(() => (v) => (v === a ? b : v === b ? a : v));
      return [a, b];
    }
    op.before = op.after.map(([i]) => [i, this.get(i)]);
    for (const [i, s] of op.after) this.put(i, s);
    if (op.redirect) {
      const [from, to] = op.redirect;
      op.where = new Map();
      this.eachProject((entry, obj) => {
        const where = new Set();
        op.where.set(obj, where);
        op.where.set(entry.slot, where);   // for copies made later (a save, an undo step)
        return (v, n) => { if (v !== from) return v; where.add(n); return to; };
      }, (old, now) => op.where.set(now, op.where.get(old)));
    }
    return op.after.map(([i]) => i);
  }

  // Run fnFor(entry, project) over the references of every copy of every project: its file, the
  // parsed one, and the open project's undo steps. replaced(old, now): a file got new bytes.
  eachProject(fnFor, replaced = null) {
    const { entry: open, snaps } = this.history();
    for (const e of this.projects()) {
      const url = this.pack.index.projects?.[e.slot]?.url;
      const bytes = url ? this.pack.files.get(url) : null;
      if (bytes) {
        const out = rhythmMapBytes(bytes, fnFor(e, bytes));
        if (out !== bytes) { this.pack.files.set(url, out); this.renumbered.add(e.slot); replaced?.(bytes, out); }
      }
      if (e === open) for (const s of snaps) rhythmMapRefs(s, fnFor(e, s));
      if (e.project && !e.project.empty) rhythmMapRefs(e.project, fnFor(e, e.project));
    }
  }
}

// ---- audio files

const canonical = (b) => {
  if (b.length < 44) return false;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return v.getUint32(0) === 0x52494646 && v.getUint32(8) === 0x57415645 && v.getUint32(12) === 0x666d7420
    && v.getUint16(20, true) === 1 && v.getUint16(22, true) === 1 && v.getUint32(24, true) === 48000 && v.getUint16(34, true) === 16;
};
// An audio file as the Rhythm stores it: 48 kHz, 16-bit, mono WAV, at most 32 s. A file already in
// that form is kept as it is. Returns { bytes, cut } (cut: it was longer than 32 s).
export async function toRhythmSample(bytes) {
  if (canonical(bytes) && wavSeconds(bytes) > 0 && wavSeconds(bytes) <= MAX_SECONDS) return { bytes, cut: false };
  const { wavBytes } = await import('../c2c/render.js');
  const buf = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(bytes.slice().buffer);
  const n = Math.min(buf.length, MAX_SECONDS * 48000);
  if (!n) throw new Error('no sound in it');
  const mono = new Float32Array(n);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < n; i++) mono[i] += d[i] / buf.numberOfChannels;
  }
  return { bytes: wavBytes(mono), cut: buf.length > n };
}
