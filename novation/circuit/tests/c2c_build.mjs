// Circuit2Circuit (Tracks -> Rhythm) without Web Audio: the plan, render coverage, mono line and
// pack, with stand-in renders (a steady tone as long as each render's hold), checked against the
// prototype's results (claude/plan-circuit2circuit.md "Expected results").
//
//   node tests/c2c_build.mjs <Voodoo DL.circuittrackspack> <Golden HuntrixDL.circuittrackspack> [--out dir]
//
// Real renders need a browser: tests/ui_c2c.cjs.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { loadPack } from '../js/pack.js';
import { openPack } from '../js/m2r/build.js';
import { readZip } from '../js/vendor/zip.js';
import { rootFromName } from '../js/m2r/engine.js';
import { planTracksToRhythm, convertTracksToRhythm, buildTracksToRhythm } from '../js/c2c/plan.js';
import { renderJobs, RATE } from '../js/c2c/render.js';
import { noteName } from '../js/c2c/coverage.js';

const args = process.argv.slice(2);
const outAt = args.indexOf('--out');
const OUT = outAt >= 0 ? args.splice(outAt, 2)[1] : null;
const [VOODOO, GOLDEN] = args;
if (!VOODOO || !GOLDEN) { console.error('usage: node tests/c2c_build.mjs <Voodoo DL pack> <Golden HuntrixDL pack> [--out dir]'); process.exit(2); }
if (OUT) mkdirSync(OUT, { recursive: true });

const ab = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
const inst = await openPack(ab(readFileSync('rhythmgm/RhythmInstGM.circuitrhythmpack')));
const drums = await openPack(ab(readFileSync('rhythmgm/RhythmDrumGM.circuitrhythmpack')));
const template = ab(readFileSync('data/RhythmEmpty.ncs'));
const meta = JSON.parse(readFileSync('rhythmgm/rhythmdrumgm_samples.json', 'utf8'));
const instNames = inst.index.samples.map((s) => s.name);
const base = { inst, drums, template };
const kit = meta.samples.slice(16, 32);
const gmNames = new Set([...instNames.slice(0, 112), ...drums.index.samples.map((s) => s.name)].filter(Boolean));

let fails = 0;
const check = (ok, what) => { if (!ok) { fails++; console.log(`  FAIL ${what}`); } else console.log(`  ok   ${what}`); };
// Stand-in render: a steady tone for the hold, nothing after (trimmed to the hold + 20 ms).
const stub = (jobs) => renderJobs(jobs, { render: async (j) => { const x = new Float32Array(Math.ceil((j.hold + j.tail) * RATE)); x.fill(0.3, 0, Math.ceil(j.hold * RATE)); return x; } });

async function load(path) { return loadPack(ab(readFileSync(path)), path.split('/').pop()); }
const rootsOf = (prep, i) => prep.renders.filter((r) => r.patchIndex === i).map((r) => noteName(r.root));

// Source pitch of every synth step, before conversion (plan with the plan's stand-in names).
function verify(prep, label) {
  const { plan, names, renders } = prep;
  const bySlot = new Map(renders.map((r) => [r.slot, r]));
  let bad = 0, synthSteps = 0;
  for (const ti of prep.synthTracks) {
    for (const pat of plan.tracks[ti].patterns) for (const st of pat.steps) {
      if (!st) continue;
      synthSteps++;
      const r = bySlot.get(st.sample);
      if (!r || !r.pitches.has(st.byte - 72 + r.root)) bad++;
    }
  }
  check(bad === 0 && synthSteps === prep.usesCount, `${label}: all ${synthSteps} synth steps play a render at their own pitch`);
}

async function checkPack(blob, prep, label) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (OUT) writeFileSync(`${OUT}/${label.replace(/[^A-Za-z0-9]+/g, '_')}.circuitrhythmpack`, bytes);
  const zip = readZip(ab(bytes));
  const index = JSON.parse(new TextDecoder().decode(await zip.get('index.json')()));
  const present = index.samples.map((s, i) => ({ i, s })).filter(({ s }) => s.url && zip.get(s.url));
  const gm = present.filter(({ s }) => gmNames.has(s.name));
  check(gm.length === 0, `${label}: no GM samples (${present.length} samples in the pack)${gm.length ? ": " + gm.map(({ i, s }) => `${i + 1} ${s.name}`).join(", ") : ""}`);
  const d = new Uint8Array(await zip.get(index.projects[0].url)());
  const TAIL = 0x2e4 + 64 * 2600;
  const modes = prep.plan.tracks.map((t, i) => (t ? d[TAIL + 50 + 41 * i + 1] : null));
  check(prep.synthTracks.every((t) => modes[t] === 1), `${label}: synth tracks ${prep.synthTracks.map((t) => t + 1)} Gated`);
  check(prep.plan.tracks.every((t, i) => !t || t.kind !== 'drum' || modes[i] === 0), `${label}: drum tracks One Shot`);
  return d;
}

// ---------- Voodoo DL, project 1
console.log('Voodoo DL, project 1');
const voodoo = await load(VOODOO);
const vEntry = voodoo.projects[0];
const expectV = {
  pitch: { renders: 20 },
  octave: { renders: 5, roots: [['D3', 'D#4'], ['D4', 'E5', 'F6']] },
  patch: { renders: 2, roots: [['G3'], ['D5']] },
};
for (const [mode, exp] of Object.entries(expectV)) {
  const prep = planTracksToRhythm(voodoo, vEntry, { instNames, kit, coverage: mode });
  console.log(` ${mode}: ${prep.renders.map((r) => `${r.name} (${[...r.pitches].map(noteName).join(' ')}) hold ${r.hold.toFixed(2)}`).join('; ')}`);
  check(prep.renders.length === exp.renders, `${mode}: ${prep.renders.length} renders (expected ${exp.renders})`);
  if (exp.roots) check(JSON.stringify([rootsOf(prep, 0), rootsOf(prep, 1)]) === JSON.stringify(exp.roots), `${mode}: roots ${JSON.stringify([rootsOf(prep, 0), rootsOf(prep, 1)])}`);
  verify(prep, mode);
  const layout = prep.plan.tracks.map((t) => t?.label ?? '-').join(' | ');
  if (mode === 'octave') console.log(`  layout: ${layout}`);
  const res = await convertTracksToRhythm(voodoo, vEntry, { instNames, kit, coverage: mode }, stub);
  const { blob, report } = await buildTracksToRhythm(res, base, { title: `Voodoo ${mode}` });
  check(report.total <= 228.1, `${mode}: pack samples ${report.total.toFixed(1)} s (stand-in renders)`);
  await checkPack(blob, prep, `Voodoo ${mode}`);
}

// Mono line: Synth 1 on one track, Synth 2 on three.
{
  console.log(' mono line (octave)');
  const s1 = voodoo.projects[0] && planTracksToRhythm(voodoo, vEntry, { instNames, kit }).m.sources;
  const id1 = s1.find((s) => s.track === 0).id, id2 = s1.find((s) => s.track === 1).id;
  const opts = { instNames, kit, coverage: 'octave', mono: new Set([id1]), parts: new Map([[id2, { voices: 3 }]]) };
  const prep = planTracksToRhythm(voodoo, vEntry, opts);
  const st = prep.monoStats[0];
  console.log(`  ${JSON.stringify(prep.monoStats)}`);
  console.log(`  locks: ${JSON.stringify(prep.locks)}`);
  check(st && st.steps === 28 && st.locked === 2 && st.dropped === 0, `mono: 28 steps, 2 locked, none dropped`);
  const want = [{ pattern: 1, locks: { 0: 64, 3: 69 } }];
  check(prep.locks.length === 2 && prep.locks.every((l) => l.pattern === want[0].pattern && JSON.stringify(l.locks) === JSON.stringify(want[0].locks)), 'mono: locks on pattern 2, micro-step 1 Tune 64 and micro-step 4 Tune 69');
  check(prep.locks.map((l) => l.step + 1).join(',') === '2,18', `mono: locked steps ${prep.locks.map((l) => l.step + 1)}`);
  verify(prep, 'mono');
  const res = await convertTracksToRhythm(voodoo, vEntry, opts, stub);
  const { blob } = await buildTracksToRhythm(res, base, { title: 'Voodoo mono' });
  const d = await checkPack(blob, prep, 'Voodoo mono');
  const L = prep.locks[0];
  const blk = 0x2e4 + (L.track * 8 + L.pattern) * 2600;
  check(d[blk + 296 + L.step * 6] === 64 && d[blk + 296 + L.step * 6 + 3] === 69, 'mono: Tune locks written in the project');
}

// ---------- Golden HuntrixDL, project 33
console.log('Golden HuntrixDL, project 33 "Golden"');
const golden = await load(GOLDEN);
const gEntry = golden.projects[32];
check(/golden/i.test(gEntry.name), `project 33 is "${gEntry.name}"`);
const expectG = { patch: { renders: 2, roots: [['A#1'], ['F#3']] }, octave: { renders: 6 } };
for (const [mode, exp] of Object.entries(expectG)) {
  const prep = planTracksToRhythm(golden, gEntry, { instNames, kit, coverage: mode });
  console.log(` ${mode}: ${prep.renders.map((r) => r.name).join('; ')}`);
  check(prep.renders.length === exp.renders, `${mode}: ${prep.renders.length} renders (expected ${exp.renders})`);
  if (exp.roots) check(JSON.stringify([rootsOf(prep, 0), rootsOf(prep, 1)]) === JSON.stringify(exp.roots), `${mode}: roots ${JSON.stringify([rootsOf(prep, 0), rootsOf(prep, 1)])}`);
  verify(prep, mode);
  check(prep.plan.tempo === 123, `tempo ${prep.plan.tempo}`);
  const bass = prep.plan.tracks[0];
  const masks = new Set(bass.patterns.flatMap((p) => p.steps.filter(Boolean).map((s) => s.mask)));
  check(masks.has(0b010101), `track 1 (${bass.label}) keeps micro-steps 1/3/5 (masks ${[...masks].map((x) => x.toString(2).padStart(6, '0')).join(' ')})`);
  const res = await convertTracksToRhythm(golden, gEntry, { instNames, kit, coverage: mode }, stub);
  const { blob, report } = await buildTracksToRhythm(res, base, { title: `Golden ${mode}` });
  check(report.total <= 228.1, `${mode}: pack samples ${report.total.toFixed(1)} s (stand-in renders)`);
  await checkPack(blob, prep, `Golden ${mode}`);
}

console.log(fails ? `${fails} check(s) failed` : 'all checks passed');
process.exit(fails ? 1 : 0);
