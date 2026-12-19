// Circuit2Circuit 0.9: render coverage 'pitchvel' and step velocities from the Tracks' velocity
// response (coverage.js ampVel, plan.js stepVel, render.js scale).
//
//   node tests/c2c_velocity.mjs <a .circuittrackspack> [project number, 1-based; default: first]
import { readFileSync } from 'node:fs';
import { loadPack } from '../js/pack.js';
import { openPack } from '../js/m2r/build.js';
import { planTracksToRhythm, convertTracksToRhythm } from '../js/c2c/plan.js';
import { chooseRoots, ampVel, serves, noteName } from '../js/c2c/coverage.js';
import { renderJobs, RATE } from '../js/c2c/render.js';
import { P } from '../js/pw/params.js';

const [PACK, PROJ] = process.argv.slice(2);
let fails = 0;
const check = (ok, what) => { if (!ok) fails++; console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}`); };
const ab = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length);

console.log('ampVel');
check([1, 40, 100, 127].every((v) => ampVel(64, v) === 1), 'Env 1 Velocity 64: same level at every velocity');
check(Math.abs(ampVel(127, 127) - 1) < 1e-9 && Math.abs(ampVel(127, 64) - (0.015 + 0.985 * (64 / 127) ** 2)) < 1e-9, '127: velocity squared');
check(ampVel(0, 1) > ampVel(0, 127), '0: inverted');

console.log('chooseRoots pitchvel');
const uses = [60, 60, 60, 60, 62, 62].map((pitch, i) => ({ pitch, seconds: [0.2, 0.2, 0.2, 0.2, 0.2, 0.5][i], vel: [20, 30, 100, 110, 90, 90][i] }));
const gs = chooseRoots(uses, 'pitchvel');
check(gs.length === 4 && gs[3].hold === 0.5, `4 renders (C4 20-30, C4 100-110, D4 90 0.2 s, D4 90 0.5 s): ${gs.map((g) => `${noteName(g.root)} ${g.vlo}-${g.vhi} @${g.vel} ${g.hold}s`).join(', ')}`);
check(uses.every((u) => gs.filter((g) => serves(g, u)).length === 1), 'each use served by exactly one render');

if (PACK) {
  const inst = await openPack(ab(readFileSync('rhythmgm/RhythmInstGM.circuitrhythmpack')));
  const meta = JSON.parse(readFileSync('rhythmgm/rhythmdrumgm_samples.json', 'utf8'));
  const instNames = inst.index.samples.map((s) => s.name);
  const kit = meta.samples.slice(16, 32);
  const src = await loadPack(ab(readFileSync(PACK)), PACK.split('/').pop());
  const entry = PROJ ? src.projects[PROJ - 1] : src.projects.find((e) => e?.project);
  console.log(`${PACK.split('/').pop()}, "${entry.name}"`);
  for (const mode of ['octave', 'pitchvel']) {
    const prep = planTracksToRhythm(src, entry, { instNames, kit, coverage: mode });
    const set = prep.patches.map((p) => p.bytes[P.env1_velocity.a]);
    console.log(` ${mode}: ${prep.renders.length} renders; Env 1 Velocity ${set.join(', ')}`);
    const bySlot = new Map(prep.renders.map((r) => [r.slot, r]));
    let bad = 0, n = 0;
    for (const ti of prep.synthTracks) for (const pat of prep.plan.tracks[ti].patterns) for (const st of pat.steps) {
      if (!st) continue;
      const r = bySlot.get(st.sample); n++;
      if (!r || st.vel < 1 || st.vel > 127) bad++;
      else if (set[r.patchIndex] === 64 && st.vel !== Math.round(127 / r.scale)) bad++;
    }
    check(bad === 0, `${mode}: ${n} synth steps have a render and a velocity in 1-127 (flat patches: all equal)`);
    check(mode === 'pitchvel' ? prep.gatedTracks.length === 0 : prep.gatedTracks.length === prep.synthTracks.length, `${mode}: synth tracks ${mode === 'pitchvel' ? 'One Shot' : 'Gated'}`);
    if (mode === 'pitchvel') check(prep.renders.every((r) => Math.abs(r.hold - r.secs) < 6e-4), 'pitchvel: each render held for exactly its gate');
    const res = await convertTracksToRhythm(src, entry, { instNames, kit, coverage: mode },
      (jobs) => renderJobs(jobs, { render: async (j) => { const x = new Float32Array(Math.ceil((j.hold + 0.1) * RATE)); x.fill(0.3 * ampVel(j.patch[P.env1_velocity.a], j.vel), 0, Math.ceil(j.hold * RATE)); return x; } }));
    check(!res.prep.warnings.tooMany, `${mode}: conversion leaves no note without a render${res.widened.length ? ` (widened to ${res.prep.coverage})` : ''}`);
    let peak = 0;
    for (const w of res.wavs.values()) { const v = new DataView(w.buffer); for (let i = 44; i < w.length; i += 2) peak = Math.max(peak, Math.abs(v.getInt16(i, true))); }
    check(peak <= 32767 && peak > 28000, `${mode}: loudest render peaks at ${(peak / 32767).toFixed(2)}`);
  }
}
console.log(fails ? `${fails} failed` : 'all checks passed');
process.exitCode = fails ? 1 : 0;
