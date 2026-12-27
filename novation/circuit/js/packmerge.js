// CircuitTrim's merge: chosen projects of one or more packs for the same Circuit, with the sounds
// they use, as one new pack. No page code here (js/circuittrim-pick.js); test tests/packmerge.mjs.
//
// Projects go in slots 1, 2, 3... in the order given. Two packs can hold different sounds in the
// same slot, so sounds are placed afresh (a sound keeps its slot where it can, the first pack's
// first) and each project file is pointed at the new slots. The same sound is stored once.
// A Tracks project plays its own copy of each synth patch, which stays in its file; the pack's patches
// it names are carried over too, so its patch slots still show the right sound.
import { findUsage, tracksMapBytes } from './pack.js?v=20261227m';
import { rhythmMapBytes, rhythmMagic } from './rhythm.js?v=20261224w';
import { wavSeconds, SAMPLE_LIMIT } from './m2r/build.js';
import { SAMPLE_CAP_S } from './build.js';
import { fitName, NAME_MAX } from './names.js';
import { writeZipDeflate } from './vendor/zip.js';

export const PROJECT_SLOTS = 64;
const PATCH_SLOTS = 128;                 // two a project at most, so 64 projects always fit
export const LIMITS = {
  'circuit-tracks': { slots: 64, seconds: SAMPLE_CAP_S },
  'circuit-rhythm': { slots: 128, seconds: SAMPLE_LIMIT },
};

// ---------- reading ----------

// Same sound, same key: a 53-bit hash (cyrb53) of the bytes that matter, plus their length.
function keyOf(...parts) {
  let a = 0xdeadbeef, b = 0x41c6ce57, n = 0;
  for (const part of parts) {
    n += part.length;
    for (let i = 0; i < part.length; i++) {
      a = Math.imul(a ^ part[i], 2654435761);
      b = Math.imul(b ^ part[i], 1597334677);
    }
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${n}:${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}`;
}

// A WAV's format and audio, without the other chunks (names and dates differ between copies).
function wavParts(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 12 || v.getUint32(0) !== 0x52494646) return [bytes];
  let fmt = null;
  for (let o = 12; o + 8 <= bytes.length;) {
    const id = v.getUint32(o), size = v.getUint32(o + 4, true);
    if (id === 0x666d7420) fmt = bytes.subarray(o + 8, o + 24);
    if (id === 0x64617461) return fmt ? [fmt, bytes.subarray(o + 8, o + 8 + size)] : [bytes];
    o += 8 + size + (size & 1);
  }
  return [bytes];
}

/** Reads every sound of a loaded pack (js/pack.js) once, so that planMerge can be quick. */
export async function readSounds(pack) {
  if (pack.sounds) return;
  const read = async (x) => new Uint8Array(await pack.zip.get(x.url)());
  const samples = new Map(), patches = new Map();
  for (const s of pack.samples) if (s.present) {
    const bytes = await read(s);
    samples.set(s.slot, { key: keyOf(...wavParts(bytes)), name: s.name, bytes, seconds: wavSeconds(bytes) });
  }
  if (pack.product === 'circuit-tracks') for (const p of pack.patches) if (p.present) {
    const bytes = await read(p);
    patches.set(p.slot, { key: keyOf(bytes), name: p.name, bytes });
  }
  pack.sounds = { samples, patches, needs: new Map() };
}

// Empty sample slots that a step plays: silent in this pack, so they must stay silent in the new one.
function playsEmpty(pack, project) {
  const rhythm = pack.product === 'circuit-rhythm', out = new Set();
  project.patterns.forEach((pats, t) => {
    if (!rhythm && t < 4) return;
    for (const p of pats) for (const s of p.steps) {
      if (!(rhythm ? s.mask : s.active)) continue;
      const own = rhythm ? s.sample : s.drumChoice;
      const slots = own !== 0xff ? [own] : rhythm ? [project.defaultSamples[t]] : [project.defaultDrums[t - 4], project.drumConfigs[t - 4].patchSelect];
      for (const slot of slots) if (!pack.sounds.samples.has(slot)) out.add(slot);
    }
  });
  return out;
}

/** What one project uses, by its pack's slots: { samples, patches: slots with a sound, empty,
    emptyPatches: slots without, silent: true when a step plays an empty slot, seconds }. */
export function projectNeeds(pack, slot) {
  const { samples, patches, needs } = pack.sounds;
  if (!needs.has(slot)) {
    const u = findUsage(pack, slot), s = [...u.samples.keys()], p = [...u.patches.keys()];
    const have = s.filter((i) => samples.has(i));
    needs.set(slot, {
      samples: have, empty: s.filter((i) => !samples.has(i)),
      patches: p.filter((i) => patches.has(i)), emptyPatches: p.filter((i) => !patches.has(i)),
      silent: playsEmpty(pack, pack.projects[slot].project).size > 0,
      seconds: [...new Map(have.map((i) => [samples.get(i).key, samples.get(i).seconds])).values()].reduce((a, b) => a + b, 0),
    });
  }
  return needs.get(slot);
}

// ---------- planning ----------

// Places for the sounds of one kind. uses: [{ pack, slots, empty, k }], k = the project's place.
// -> { list: [{ key, name, bytes, seconds, slot, from, users }], map: pack -> old slot -> new slot }
function place(uses, kind, size, firstPack) {
  const byKey = new Map(), map = new Map();
  for (const { pack, slots, k } of uses) {
    for (const s of slots) {
      const x = pack.sounds[kind].get(s);
      if (!byKey.has(x.key)) byKey.set(x.key, { ...x, slot: null, want: [], from: [], users: new Set() });
      const e = byKey.get(x.key);
      e.users.add(k);
      if (!e.from.some((f) => f.pack === pack && f.slot === s)) {
        e.from.push({ pack, slot: s });
        if (pack === firstPack) e.want.unshift(s); else e.want.push(s);
      }
    }
  }
  const list = [...byKey.values()], taken = new Set();
  const own = (e) => { const s = e.want.find((w) => w < size && !taken.has(w)); if (s != null) { e.slot = s; taken.add(s); } };
  for (const e of list) if (e.from.some((f) => f.pack === firstPack)) own(e);
  for (const e of list) if (e.slot == null) own(e);
  let next = 0;
  const free = () => { for (let i = next; i < size; i++) if (!taken.has(i)) return i; return null; };
  for (const e of list) if (e.slot == null) { const s = free(); if (s == null) break; e.slot = s; taken.add(s); next = s + 1; }
  const slotMap = (pack) => { if (!map.has(pack)) map.set(pack, new Map()); return map.get(pack); };
  for (const e of list) for (const f of e.from) slotMap(f.pack).set(f.slot, e.slot);
  // Empty slots a project names stay empty: the same one where it is still free, else another.
  const spare = Array.from({ length: size }, (_, i) => i).find((i) => !taken.has(i)) ?? null;
  for (const { pack, empty } of uses) for (const s of empty) slotMap(pack).set(s, s < size && !taken.has(s) ? s : spare ?? s);
  return { list, map };
}

/** The merged pack before it is written. chosen: [{ pack, slot, name }] in playing order (name: a new one, if any), packs of one
    product with their sounds read; the first of `packs` gives the new pack its settings. */
export function planMerge(packs, chosen) {
  const first = packs[0], product = first.product, limit = LIMITS[product];
  const needs = chosen.map(({ pack, slot }) => projectNeeds(pack, slot));
  const uses = (a, b) => chosen.map(({ pack }, k) => ({ pack, k, slots: needs[k][a], empty: needs[k][b] }));
  const samples = place(uses('samples', 'empty'), 'samples', limit.slots, first);
  const patches = place(uses('patches', 'emptyPatches'), 'patches', PATCH_SLOTS, first);
  const seconds = samples.list.reduce((n, s) => n + s.seconds, 0);
  // Steps that play an empty slot need one slot kept empty.
  const silent = needs.some((n) => n.silent), slots = samples.list.length + (silent ? 1 : 0);
  // Which samples don't fit, filling up in project order.
  const out = [];
  let sec = 0, n = slots - samples.list.length;
  for (const s of samples.list) {
    if (n + 1 > limit.slots || sec + s.seconds > limit.seconds) out.push(s);
    else { n++; sec += s.seconds; }
  }
  return {
    product, packs, first, chosen, limit, seconds, slots, silent, out,
    samples: samples.list, patches: patches.list, sampleMap: samples.map, patchMap: patches.map,
    // Sounds more than one of the chosen projects' slots held, now stored once.
    shared: samples.list.filter((s) => s.from.length > 1).length,
    fits: !out.length && chosen.length <= PROJECT_SLOTS,
  };
}

/** What a project would add to a plan: { samples, seconds, tight: true when it wouldn't fit }. */
export function addsTo(plan, pack, slot) {
  const has = new Set(plan.samples.map((s) => s.key)), need = projectNeeds(pack, slot), add = new Map();
  for (const i of need.samples) { const s = pack.sounds.samples.get(i); if (!has.has(s.key)) add.set(s.key, s.seconds); }
  const seconds = [...add.values()].reduce((a, b) => a + b, 0);
  const slots = add.size + (need.silent && !plan.silent ? 1 : 0);
  return { samples: add.size, seconds, tight: slots > 0 && (plan.slots + slots > plan.limit.slots || plan.seconds + seconds > plan.limit.seconds) };
}

// ---------- writing ----------

/** A name typed for a project, as Components allows it: plain letters, 16 at most. */
export const typedName = (s) => (s ?? '').normalize('NFKD').replace(/[^\x20-\x7e]/g, '').trim().slice(0, NAME_MAX).trim();
/** The name a chosen project gets: the typed one, else its own. */
export function chosenName({ pack, slot, name }) {
  const own = pack.projects[slot].name.trim();
  return typedName(name) || (own.length > NAME_MAX ? fitName(own) : own);
}

/** One project's file with its slots renumbered, and its name when it was given a new one. */
export async function mergedProject(plan, { pack, slot, name }) {
  const bytes = new Uint8Array(await pack.zip.get(pack.projects[slot].url)());
  const via = (map) => (s) => map.get(pack)?.get(s) ?? s;
  let out = plan.product === 'circuit-rhythm' ? rhythmMapBytes(bytes, via(plan.sampleMap))
    : tracksMapBytes(bytes, { sample: via(plan.sampleMap), patch: via(plan.patchMap) });
  if (typedName(name)) {                               // 32 bytes at 0x10, on both Circuits
    out = out.slice();
    out.set(new TextEncoder().encode(typedName(name).padEnd(32, ' ')), 0x10);
  }
  return out;
}

// Components writes a blank project (magic INIT) in every empty slot of a Rhythm pack, and leaves the
// file out of a Tracks pack. The blank of the first pack that has one, else null.
async function blankProject(packs) {
  for (const pack of packs) for (const p of pack.projects) {
    if (!p.empty || !p.project?.empty || !p.url) continue;
    const bytes = new Uint8Array(await pack.zip.get(p.url)());
    if (rhythmMagic(bytes) === 'INIT') return bytes;
  }
  return null;
}

/** The merged pack as a Blob. */
export async function writeMerged(plan, { name } = {}) {
  if (!plan.chosen.length) throw new Error('Choose at least one project.');
  if (!plan.fits) throw new Error('These projects need more samples than the pack can hold.');
  const { first } = plan, index = JSON.parse(JSON.stringify(first.index));
  if (name) index.name = name;
  const slotFiles = new Set([...(index.projects ?? []), ...(index.samples ?? []), ...(index.patches ?? [])].map((x) => x?.url));
  const files = [];
  const fill = (key, size, url, items) => {
    index[key] = Array.from({ length: size }, (_, i) => ({ name: items.get(i)?.name ?? '', url: url(i) }));
    for (const [i, x] of items) files.push({ name: url(i), data: x.bytes });
  };
  const projects = new Map();
  for (const [i, c] of plan.chosen.entries()) {
    projects.set(i, { name: chosenName(c), bytes: await mergedProject(plan, c) });
  }
  const blank = plan.product === 'circuit-rhythm' ? await blankProject(plan.packs) : null;
  if (blank) for (let i = projects.size; i < PROJECT_SLOTS; i++) projects.set(i, { name: '', bytes: blank });
  const bySlot = (list) => new Map(list.map((x) => [x.slot, x]).sort((a, b) => a[0] - b[0]));
  fill('projects', PROJECT_SLOTS, (i) => `projects/project_${i}.ncs`, projects);
  fill('samples', plan.limit.slots, (i) => `samples/sample_${i}.wav`, bySlot(plan.samples));
  if (plan.product === 'circuit-tracks') fill('patches', PATCH_SLOTS, (i) => `patches/patch_${i}.syx`, bySlot(plan.patches));
  // Anything else in the first pack (the Rhythm's grid effects) as it is.
  for (const [n, get] of first.zip) if (n !== 'index.json' && !slotFiles.has(n) && !/^(projects|samples|patches)\//.test(n)) files.push({ name: n, data: new Uint8Array(await get()) });
  const dirs = new Set(['projects/', 'samples/', ...(index.patches ? ['patches/'] : []), ...files.filter((f) => f.name.includes('/')).map((f) => f.name.slice(0, f.name.lastIndexOf('/') + 1))]);
  return writeZipDeflate([
    { name: 'index.json', data: new TextEncoder().encode(JSON.stringify(index, null, 2)) },
    ...[...dirs].sort().map((d) => ({ name: d, data: new Uint8Array(0) })),
    ...files,
  ]);
}
