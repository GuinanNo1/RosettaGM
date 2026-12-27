// CircuitTrim's merge (js/packmerge.js): takes projects from two packs, writes the merged pack, reads
// it back and checks that every step of every project plays the same audio as before, that nothing
// else in a project file changed, and that the limits hold. Without packs it makes its own from
// TracksGM / RhythmDrumGM, with two different sounds in one slot, shared ones and empty slots.
// node tests/packmerge.mjs [<pack> <pack> [--out merged file]]      (two packs for the same Circuit)
import fs from 'node:fs';
import { loadPack, PRODUCTS } from '../js/pack.js?v=20261227m';
import { readSounds, planMerge, writeMerged, addsTo, projectNeeds, chosenName, typedName, LIMITS } from '../js/packmerge.js';
import { readZip, writeZip } from '../js/vendor/zip.js';

let failed = 0;
const ok = (c, what) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${what}`); if (!c) failed++; };
const buf = (f) => { const b = fs.readFileSync(f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const open = async (b, name) => { const p = await loadPack(b, name); await readSounds(p); return p; };
const rhythm = (pack) => pack.product === 'circuit-rhythm';
const bytesOf = async (pack, slot) => new Uint8Array(await pack.zip.get(pack.projects[slot].url)());

// What each step plays, as sounds: one line a step, the slot numbers replaced by the audio's key.
// Track defaults and drum configs too, and the names of the patches the synths' slots hold.
function heard(pack, slot) {
  const p = pack.projects[slot].project, key = (s) => (s === 0xff ? 'track' : pack.sounds.samples.get(s)?.key ?? 'empty');
  const out = [];
  p.patterns.forEach((pats, t) => { if (rhythm(pack) || t > 3) for (const pat of pats) for (const s of pat.steps) out.push(key(rhythm(pack) ? s.sample : s.drumChoice)); });
  if (rhythm(pack)) out.push(...p.defaultSamples.map(key), ...p.mix.rows.map((r) => key(r[0])));
  else out.push(...p.defaultDrums.map(key), ...p.drumConfigs.map((c) => key(c.patchSelect)), ...p.patchSlots.map((s) => pack.sounds.patches.get(s)?.key ?? 'empty'));
  return out.join('\n');
}
// Offsets that may differ: the bytes that name a slot.
function slotBytes(pack) {
  const o = new Set();
  if (rhythm(pack)) {
    for (let b = 0; b < 64; b++) for (let i = 0; i < 32; i++) o.add(0x2e4 + b * 2600 + i * 8 + 5);
    for (let t = 0; t < 8; t++) { o.add(0x28ce4 + 8 + t); o.add(0x28ce4 + 50 + 41 * t); }
  } else {
    o.add(0xcd64); o.add(0xcd6c);
    for (let t = 0; t < 4; t++) { o.add(0x1a278 + t); o.add(0x26fbc + 11 * t); for (let p = 0; p < 8; p++) for (let i = 0; i < 32; i++) o.add(0xcdb4 + t * 0x3540 + p * 0x6a8 + i); }
  }
  return o;
}

async function check(packs, chosen, label, out = null) {
  const plan = planMerge(packs, chosen);
  console.log(`\n${label}: ${chosen.length} projects, ${plan.slots} of ${plan.limit.slots} slots, ${plan.seconds.toFixed(1)} of ${plan.limit.seconds} s, ${plan.shared} shared`);
  if (!plan.fits) { ok(plan.out.length > 0, `doesn't fit: ${plan.out.map((s) => s.name).join(', ')}`); await writeMerged(plan).then(() => ok(false, 'refused'), () => ok(true, 'refused')); return null; }
  const blob = await writeMerged(plan, { name: 'Merged' });
  const buffer = await blob.arrayBuffer(), m = await open(buffer, `x${packs[0].info.ext}`);
  if (out) fs.writeFileSync(out, new Uint8Array(buffer));
  ok(m.name === 'Merged' && m.product === packs[0].product && m.projects.filter((p) => !p.empty).length === chosen.length, 'opens again with every project');
  ok(chosen.every((c, i) => m.index.projects[i].name === chosenName(c)), 'project names');
  let same = 0, clean = 0;
  const may = slotBytes(packs[0]);
  for (const [i, c] of chosen.entries()) {
    if (heard(c.pack, c.slot) === heard(m, i)) same++; else ok(false, `project ${i + 1} plays other sounds`);
    const a = await bytesOf(c.pack, c.slot), b = await bytesOf(m, i);
    if (a.length === b.length && a.every((v, k) => v === b[k] || may.has(k) || (c.name && k >= 0x10 && k < 0x30))) clean++;
  }
  ok(same === chosen.length, 'every step, track and synth names the same sound as before');
  ok(clean === chosen.length, 'no other byte of a project changed');
  ok(m.usage.unusedSamples.length === 0 && m.usage.unusedPatches.length === 0, 'no unused sounds');
  const keys = [...m.sounds.samples.values()].map((s) => s.key);
  ok(new Set(keys).size === keys.length, 'no sample stored twice');
  ok(m.index.samples.length === plan.limit.slots && m.index.projects.length === 64, 'slot counts');
  if (rhythm(m)) ok(m.index.gridEffects.every((g) => !packs[0].zip.get(g.url) || m.zip.get(g.url)) && m.projects.every((p) => m.zip.get(p.url)), "grid effects and blank projects kept");
  return { plan, m };
}

const args = process.argv.slice(2), at = args.indexOf('--out'), out = at < 0 ? null : args.splice(at, 2)[1];
if (args.length) {
  const packs = [];
  for (const f of args) packs.push(await open(buf(f), f));
  const all = packs.flatMap((pack) => pack.projects.filter((p) => !p.empty && !p.error).map((p) => ({ pack, slot: p.slot })));
  await check(packs, all, args.map((f) => f.replace(/.*\//, '')).join(' + '), out);
} else {
  for (const [product, file, tpl] of [['circuit-tracks', 'tracksgm/TracksGM_v2.circuittrackspack', 'data/Empty.ncs'], ['circuit-rhythm', 'rhythmgm/RhythmDrumGM.circuitrhythmpack', 'data/RhythmEmpty.ncs']]) {
    const isR = product === 'circuit-rhythm', slots = LIMITS[product].slots, src = readZip(buf(file)), index = JSON.parse(new TextDecoder().decode(await src.get('index.json')()));
    // sounds: slot -> the source pack's sample there; projects: [{ defaults, steps: [[track, step, slot]], patches }]
    const make = async (sounds, projects, changed = new Set()) => {
      const x = JSON.parse(JSON.stringify(index)), files = [];
      x.samples = Array.from({ length: slots }, (_, i) => ({ name: sounds.has(i) ? `S${sounds.get(i)}` : '', url: `samples/sample_${i}.wav` }));
      for (const [i, from] of sounds) {
        const d = new Uint8Array(await src.get(index.samples[from].url)());
        // The same audio with a chunk behind it: still the same sound.
        files.push({ name: x.samples[i].url, data: changed.has(i) ? Uint8Array.from([...d, 0x4c, 0x49, 0x53, 0x54, 2, 0, 0, 0, 1, 2]) : d });
      }
      if (!isR) for (const p of x.patches) files.push({ name: p.url, data: new Uint8Array(await src.get(p.url)()) });
      else for (const g of x.gridEffects) files.push({ name: g.url, data: new Uint8Array(await src.get(g.url)()) });
      x.projects = Array.from({ length: 64 }, (_, i) => ({ name: projects[i] ? `P${i + 1}` : '', url: `projects/project_${i}.ncs` }));
      const blank = new Uint8Array(buf(tpl));
      if (isR) blank.set(new TextEncoder().encode('INIT'));
      projects.forEach((p, i) => {
        const d = blank.slice();
        d.set(new TextEncoder().encode(isR ? 'RUSE' : 'USER'));
        if (isR) {
          p.defaults.forEach((s, t) => { d[0x28ce4 + 8 + t] = s; d[0x28ce4 + 50 + 41 * t] = s; });
          for (const [t, k, s] of p.steps) { const o = 0x2e4 + t * 8 * 2600 + k * 8; d.set([60, 6, 1, 100, 7, s], o); }
        } else {
          p.defaults.slice(0, 4).forEach((s, t) => { d[0x1a278 + t] = s; d[0x26fbc + 11 * t] = s; });
          for (const [t, k, s] of p.steps) { const o = 0xcd74 + t * 0x3540 + k; d[o] = 100; d[o + 32] = 7; d[o + 64] = s; d[o + 96] = 1; }
          d[0xcd64] = p.patches[0]; d[0xcd6c] = p.patches[1];
        }
        files.push({ name: x.projects[i].url, data: d });
      });
      if (isR) for (let i = projects.length; i < 64; i++) files.push({ name: x.projects[i].url, data: blank });
      const b = await writeZip([{ name: 'index.json', data: new TextEncoder().encode(JSON.stringify(x)) }, ...files]).arrayBuffer();
      return open(b, `made${PRODUCTS[product].ext}`);
    };
    const eight = (a) => Array.from({ length: 8 }, (_, i) => a[i % a.length]);
    const A = await make(new Map([[0, 0], [1, 1], [2, 2], [5, 5]]), [
      { defaults: eight([0, 1, 2, 0]), steps: [[0, 0, 0xff], [1, 4, 5]], patches: [3, 4] },
      { defaults: eight([0]), steps: [[0, 0, 9]], patches: [3, 7] },                         // a step on empty slot 9
    ]);
    const B = await make(new Map([[0, 10], [1, 11], [4, 1], [9, 12]]), [
      { defaults: eight([0, 1, 4, 9]), steps: [[0, 0, 0xff], [1, 3, 4], [3, 7, 9]], patches: [3, 90] },
    ], new Set([4]));
    const [a1, a2, b1] = [{ pack: A, slot: 0 }, { pack: A, slot: 1 }, { pack: B, slot: 0 }];
    const r = await check([A, B], [b1, a1, a2], `${product}, made packs`);
    ok(r.plan.shared === 1 && r.plan.samples.length === 7, 'the sound both packs hold is stored once');
    ok([0, 1, 2, 5].every((s) => r.plan.sampleMap.get(A).get(s) === s), "the first pack's samples keep their slots");
    ok(heard(r.m, 2).includes('empty'), 'a step on an empty slot stays silent');
    const n = await check([A, B], [{ ...a1, name: '01 - Intro \u2665' }, b1], 'with a new name');
    ok(n.m.index.projects[0].name === '01 - Intro' && n.m.projects[0].project.name === '01 - Intro' && n.m.index.projects[1].name === 'P1', 'renamed in the pack and in the project file');
    ok(typedName('a name longer than sixteen').length <= 16, 'names keep to 16 characters');
    const only = planMerge([A, B], [a1]), add = addsTo(only, B, 0);
    ok(add.samples === 3 && !add.tight, `adds ${add.samples} samples`);
    ok(projectNeeds(A, 1).silent && !projectNeeds(A, 0).silent, 'finds the project that plays an empty slot');
    // Every slot taken by one project, then another project with one more sound. With a step on an
    // empty slot the last slot is needed too.
    const tracks = isR ? 8 : 4, per = slots / tracks, full = new Map();
    for (let i = 0; i < slots; i++) full.set(i, i);
    const steps = [];
    for (let i = 0; i < slots; i++) steps.push([Math.floor(i / per), i % per, i]);
    const C = await make(new Map([...full].filter(([i]) => i !== slots - 1)), [{ defaults: eight([0]), steps, patches: [0, 1] }]);
    const plan = planMerge([C], [{ pack: C, slot: 0 }]);
    const kinds = new Set([...C.sounds.samples.values()].map((x) => x.key)).size;           // (RhythmDrumGM's kits share some sounds)
    ok(plan.slots === kinds + 1 && plan.samples.length === kinds && (isR || kinds === slots - 1), 'an empty slot a step plays counts as a slot');
    const D = await make(new Map([[0, slots - 1]]), [{ defaults: eight([0]), steps: [[0, 0, 0]], patches: [0, 1] }]);
    const more = addsTo(plan, D, 0);
    if (!isR) ok(plan.fits && more.tight, 'a full pack takes no more');
    // Over the seconds limit
    const long = { ...plan.limit }; LIMITS[product].seconds = plan.seconds - 0.5;
    await check([C], [{ pack: C, slot: 0 }], 'over the time limit');
    LIMITS[product].seconds = long.seconds;
  }
}
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
