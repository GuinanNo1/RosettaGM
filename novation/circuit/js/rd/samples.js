// RhythmDECK's sample slots (0.9): load, move, swap, copy, delete and rename the 128 samples of the
// pack open in the browser, with undo. Projects name samples by slot number, so when a sample
// moves, every project in the pack is renumbered with it: the files, the projects already read, the
// one being edited and its undo history. No page code here; the list is js/rhythmdeck.js.
import { rhythmMapBytes, rhythmMapRefs, rhythmPatchBytes, rhythmPatchProject, parseRhythm, NO_SAMPLE } from '../rhythm.js?v=20261224w';
import { regionChanges, originalRegion } from './regions.js?v=20261224x';
import { wavSeconds, SAMPLE_LIMIT } from '../m2r/build.js';

export { SAMPLE_LIMIT, wavSeconds };
export const SLOTS = 128;
export const MAX_SECONDS = 32;            // the Rhythm's longest sample (Components guide)
const MAX_UNDO = 100;
const MAX_UNDO_BYTES = 256e6;             // sample audio kept for undo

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
    this.origins = new Array(SLOTS).fill(null);   // edited samples: { bytes, n, parts } as before the first edit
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
    return { name: bytes ? e.name || '' : '', bytes, origin: bytes ? this.origins[i] : null };
  }
  has(i) { return this.pack.files.has(this.pack.index.samples[i].url); }
  put(i, { name, bytes, origin = null }) {
    this.origins[i] = bytes ? origin : null;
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
    return items.length ? this.run({ label, after: items.map(({ slot, name, bytes, origin }) => [slot, { name, bytes, origin }]) }) : null;
  }
  rename(i, name) {
    if (!this.has(i) || name === this.get(i).name) return null;
    return this.run({ label: 'rename', after: [[i, { ...this.get(i), name }]] });
  }
  // Delete; with `instead`, everything that named the slot names that one from now on.
  remove(i, instead = null) {
    if (!this.has(i)) return null;
    return this.run({ label: 'delete', after: [[i, { name: '', bytes: null }]], redirect: instead == null || instead === i ? null : [i, instead] });
  }
  // The waveform editor (0.10): new audio for a sample. region (js/rd/regions.js) says where its old
  // parts are now, so every project's Start and Length follow; null when nothing moved.
  // n: how many samples (48 kHz) the old audio had. Returns { slots, report }; report: [{ project, tracks, mixed, lost, slices }].
  edit(i, bytes, label, region, n) {
    if (!this.has(i)) return null;
    const was = this.get(i), o = was.origin ?? { bytes: was.bytes, n, parts: [[0, n, 1]] };
    return this.change(i, { name: was.name, bytes, origin: region ? { ...o, parts: region.parts(o.parts) } : o }, label, region);
  }
  // Back to the sample as it was before its first edit; Start and Length go back with it.
  restore(i) {
    const { name, origin } = this.get(i);
    return origin ? this.change(i, { name, bytes: origin.bytes }, 'back to original', originalRegion(origin.n, origin.parts)) : null;
  }
  change(i, now, label, region) {
    const op = { label, after: [[i, now]], region };
    return { slots: this.run(op), report: op.report ?? [] };
  }

  get canUndo() { return this.undoList.length > 0; }
  get canRedo() { return this.redoList.length > 0; }
  run(op) {
    this.redoList.length = 0;
    this.undoList.push(op);
    if (this.undoList.length > MAX_UNDO) this.undoList.shift();
    const slots = this.apply(op);
    while (this.undoList.length > 1 && this.undoBytes() > MAX_UNDO_BYTES) this.undoList.shift();
    return slots;
  }
  undoBytes() {
    const kept = new Set(this.undoList.flatMap((op) => [...(op.before ?? []), ...(op.after ?? [])].flatMap(([, s]) => [s.bytes, s.origin?.bytes])));
    let n = 0;
    for (const b of kept) n += b?.length ?? 0;
    return n;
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
    if (op.region) this.patchRegions(op, true);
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
    if (op.region) this.patchRegions(op, false);
    return op.after.map(([i]) => i);
  }
  // Start and Length of the tracks that play an edited sample, in every copy of every project. Undo
  // puts back only what this changed (copies made since, by a Save or a step edit, as their project).
  patchRegions(op, back) {
    const slot = op.after[0][0];
    if (!back) { op.changes = new Map(); op.report = []; }
    const changesFor = (entry, obj, read) => {
      if (back) return op.changes.get(obj) ?? op.changes.get(entry.slot) ?? [];
      const r = regionChanges(read(), slot, op.region);
      op.changes.set(obj, r.changes);
      if (obj === entry.project) {
        op.changes.set(entry.slot, r.changes);
        if (r.tracks.length || r.mixed.length || r.lost.length || r.slices.length) op.report.push({ project: entry.slot, ...r });
      }
      return r.changes;
    };
    this.eachCopy(
      (e, bytes) => { const out = rhythmPatchBytes(bytes, changesFor(e, bytes, () => parseRhythm(bytes.slice().buffer)), back); if (!back) op.changes.set(out, op.changes.get(bytes)); return out; },
      (e, obj) => rhythmPatchProject(obj, changesFor(e, obj, () => obj), back));
  }

  // Run fnFor(entry, project) over the references of every copy of every project: its file, the
  // parsed one, and the open project's undo steps. replaced(old, now): a file got new bytes.
  eachProject(fnFor, replaced = null) {
    this.eachCopy((e, bytes) => { const out = rhythmMapBytes(bytes, fnFor(e, bytes)); if (out !== bytes) replaced?.(bytes, out); return out; },
      (e, obj) => rhythmMapRefs(obj, fnFor(e, obj)));
  }
  // onFile(entry, bytes) returns the file's bytes from now on; onProject(entry, project) changes it in place.
  eachCopy(onFile, onProject) {
    const { entry: open, snaps } = this.history();
    for (const e of this.projects()) {
      const url = this.pack.index.projects?.[e.slot]?.url;
      const bytes = url ? this.pack.files.get(url) : null;
      if (bytes) {
        const out = onFile(e, bytes);
        if (out !== bytes) { this.pack.files.set(url, out); this.renumbered.add(e.slot); }
      }
      if (e === open) for (const s of snaps) onProject(e, s);
      if (e.project && !e.project.empty) onProject(e, e.project);
    }
  }
}

// ---- audio files

export const canonical = (b) => {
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
