const [, , PACK, MODE = 'patch', OUT, TITLE = 'C2C test', PROJ_ARG] = process.argv;
const PROJ = PROJ_ARG ? Number(PROJ_ARG) : null;
import { readFileSync, writeFileSync } from 'node:fs';
import { ownSamples } from '/home/claude/repo/circuitgm/js/m2r/engine.js';
import { packSong, projectChoices } from '/home/claude/repo/circuitgm/js/packsong.js';
import { layoutPlan, layoutSamples, stepTicksOf } from '/home/claude/repo/circuitgm/js/m2r/layout.js';
import { sourceMix } from '/home/claude/repo/circuitgm/js/m2r/mix.js';
import { openPack } from '/home/claude/repo/circuitgm/js/m2r/build.js';
import { loadPack } from '/home/claude/repo/circuitgm/js/pack.js';
import { rootFromName } from '/home/claude/repo/circuitgm/js/m2r/engine.js';
const R = '/home/claude/repo/circuitgm/', ab = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
const inst = await openPack(ab(readFileSync(R + 'rhythmgm/RhythmInstGM.circuitrhythmpack')));
const meta = JSON.parse(readFileSync(R + 'rhythmgm/rhythmdrumgm_samples.json', 'utf8'));
const src = await loadPack(ab(readFileSync(PACK)), 'Voodoo_DL.circuittrackspack');
const m = packSong(src, (PROJ ? src.projects[PROJ - 1] : projectChoices(src)[0]));
const own = ownSamples(m, new Map(), src.samples.map((s) => s.name));
const names = inst.index.samples.map((s) => s.name);
for (const [from, to] of own.slotOf) names[to] = src.samples[from]?.name || `Sample ${from + 1}`;
const MONO = process.env.MONO === '1';
const partsCfg = new Map();
if (MONO) for (const src of m.sources) { if (src.name.startsWith('Synth 1')) partsCfg.set(src.id, { voices: 1 }); if (src.name.startsWith('Synth 2')) partsCfg.set(src.id, { voices: 3 }); }
const plan = layoutPlan(m.song, m.sources, { parts: partsCfg, names, own, kit: meta.samples.slice(16, 32), range: 0, combine: false, mutes: new Set(), project: m.entry.project });
console.log('plan keys', Object.keys(plan));
plan.tracks.forEach((t, i) => console.log(i + 1, t && Object.keys(t).join(','), t?.label, t?.defaultSample, t?.patterns?.length));
console.log('tempo', plan.tempo, 'ppq?', m.ppq);
// ---- renders: one per pitch per patch, held for that pitch's longest gate
import { execFileSync } from 'node:child_process';
import { PPQ } from '/home/claude/repo/circuitgm/js/song.js';
import { buildLayoutProject, buildRhythmPack } from '/home/claude/repo/circuitgm/js/m2r/build.js';
const drums = await openPack(ab(readFileSync(R + 'rhythmgm/RhythmDrumGM.circuitrhythmpack')));
const template = ab(readFileSync(R + 'data/RhythmEmpty.ncs'));
// Mode: 'pitch' = one render per pitch, 'octave' = renders cover +-6 semitones, 'patch' = one render per patch.
const pr = m.entry.project;
const PATCH = Object.fromEntries([0, 1].map((i) => {
  const slot = pr.patchSlots[i], bytes = i ? pr.synth2Patch : pr.synth1Patch;
  const name = (src.index?.patches?.[slot]?.name || `Synth ${i + 1}`).trim();
  return [`Synth ${i + 1}`, { slot, name, tag: `S${i + 1}`, tail: 6, bytes: Array.from(bytes) }];
}));
const NN = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'], nn = (n) => NN[n % 12] + (Math.floor(n / 12) - 1);
const sec = (gate, rate) => gate / 6 * stepTicksOf(rate) * 60 / (plan.tempo * PPQ);
// every synth step: patch, pitch, gate seconds, velocity
const monoLocks = [];   // { track, pattern, step, locks: { micro: tune } }
if (MONO) {
  const { noteHits } = await import('/home/claude/repo/circuitgm/js/m2r/layout.js');
  plan.tracks.forEach((t, ti) => {
    if (!t || t.kind === 'drum' || !t.label.startsWith('Synth 1') || t.voices !== 1) return;
    const srcTrack = 0;
    let stats = { steps: 0, multi: 0, locked: 0, dropped: 0 };
    t.patterns.forEach((pat, p) => pat.steps.forEach((st, i) => {
      if (!st) return;
      stats.steps++;
      const groups = noteHits(m.song.tracks[srcTrack].patterns[p].steps[i].hits);
      if (groups.length < 2) return;
      stats.multi++;
      // per micro-step, the top note wins; the step's note = the earliest micro-step's note
      const atMicro = new Map();
      for (const g of groups) for (let mi = 0; mi < 6; mi++) if (g.mask >> mi & 1) { const cur = atMicro.get(mi); if (cur == null || g.note > cur.note) atMicro.set(mi, g); }
      const micros = [...atMicro.keys()].sort((a, b) => a - b);
      const base = atMicro.get(micros[0]);
      const topNote = groups.slice().sort((a, b) => b.note - a.note)[0].note;
      st.byte = st.byte - topNote + base.note;
      st.mask = micros.reduce((a, mi) => a | (1 << mi), 0);
      st.vel = base.vel; st.gate = Math.max(1, base.gate ?? 6);
      const locks = {};
      for (const mi of micros) {
        const semis = atMicro.get(mi).note - base.note;
        if (Math.abs(semis) > 12) { stats.dropped++; st.mask &= ~(1 << mi); continue; }
        locks[mi] = Math.max(0, Math.min(127, 64 + 5 * semis));
      }
      if (Object.values(locks).some((v) => v !== 64)) { monoLocks.push({ track: ti, pattern: p, step: i, locks }); stats.locked++; }
      const used = new Set(); for (const g of atMicro.values()) used.add(g.note);
      stats.dropped += groups.filter((g) => !used.has(g.note)).length;
    }));
    console.log(`mono line on Rhythm track ${ti + 1}: ${stats.steps} steps, ${stats.multi} with several notes, ${stats.locked} given Tune locks, ${stats.dropped} notes dropped (simultaneous or beyond an octave)`);
  });
}
const uses = [];
plan.tracks.forEach((t, ti) => {
  if (!t || t.kind === 'drum' || !plan.active[ti]) return;
  const p = PATCH[t.label.split(':')[0]];
  if (!p) return;   // MIDI 1/2 parts keep their GM samples
  for (const pat of t.patterns) pat.steps.forEach((st) => {
    if (st) uses.push({ p, st, pitch: st.byte - 72 + rootFromName(names[st.sample]), g: sec(st.gate, pat.rate), vel: st.vel });
  });
});
// choose render roots per patch
const roots = [];   // { p, root, pitches:Set }
for (const p of Object.values(PATCH)) {
  const ps = [...new Set(uses.filter((u) => u.p === p).map((u) => u.pitch))].sort((a, b) => a - b);
  if (!ps.length) continue;
  if (MODE === 'patch') { roots.push({ p, root: Math.round((ps[0] + ps[ps.length - 1]) / 2), pitches: new Set(ps) }); continue; }
  const N = MODE === 'octave' ? 6 : 0;
  for (let i = 0; i < ps.length;) {
    const lo = ps[i], win = ps.filter((x) => x >= lo && x <= lo + 2 * N);
    const root = Math.min(lo + N, win[win.length - 1]);
    const served = ps.filter((x) => x >= lo && x <= root + N);
    roots.push({ p, root, pitches: new Set(served) }); i += served.length;
  }
}
const rootOf = (u) => roots.find((r) => r.p === u.p && r.pitches.has(u.pitch));
// render length: the longest gate it serves, played faster above the root (2^(semitones/12))
roots.forEach((r, i) => {
  const us = uses.filter((u) => rootOf(u) === r);
  r.slot = i; r.hold = Math.max(...us.map((u) => u.g * 2 ** ((u.pitch - r.root) / 12)));
  r.vel = Math.round(us.reduce((a, u) => a + u.vel, 0) / us.length);
  r.id = `${r.p.tag}_${r.root}`; r.name = `${r.p.name} ${nn(r.root)}`;
  const span = [...r.pitches]; console.log(r.slot + 1, r.name, `serves ${nn(Math.min(...span))}-${nn(Math.max(...span))}`, 'hold', r.hold.toFixed(2), 'vel', r.vel);
});
writeFileSync('/home/claude/render/c2c_jobs.json', JSON.stringify(roots.map((r) => ({ id: r.id, patch: r.p.bytes, notes: [r.root], vel: r.vel, hold: r.hold, tail: r.p.tail, bpm: plan.tempo }))));
execFileSync('rm', ['-rf', '/home/claude/render/c2c']); execFileSync('mkdir', ['-p', '/home/claude/render/c2c']);
execFileSync('node', ['/home/claude/render/render.cjs', PACK, '/home/claude/render/c2c_jobs.json', '/home/claude/render/c2c'], { env: { ...process.env, NODE_PATH: '/opt/npm-tools/node_modules' }, stdio: 'inherit' });
execFileSync('python3', ['-I', '/home/claude/render/c2c_wav.py']);
// point each step at its render; the note byte plays it at the step's pitch
for (const u of uses) { const r = rootOf(u); u.st.sample = r.slot; u.st.byte = 72 + u.pitch - r.root; }
const gated = [];
plan.tracks.forEach((t, ti) => {
  if (!t || t.kind === 'drum' || !plan.active[ti] || !PATCH[t.label.split(':')[0]]) return;
  const count = new Map();
  for (const pat of t.patterns) pat.steps.forEach((st) => { if (st) count.set(st.sample, (count.get(st.sample) ?? 0) + 1); });
  t.defaultSample = [...count].sort((a, b) => b[1] - a[1])[0][0]; t.tune = 64; gated.push(ti);
});
const project = buildLayoutProject(plan, template, { title: TITLE, color: plan.color ?? 0, fx: null, mix: sourceMix(m.entry.project, m.song.product) });
const d = project.bytes; const TAIL = 0x2e4 + 64 * 2600;
for (const t of gated) d[TAIL + 50 + 41 * t + 1] = 1;   // Gated
for (const L of monoLocks) {
  const blk = 0x2e4 + (L.track * 8 + L.pattern) * 2600;
  for (const [mi, v] of Object.entries(L.locks)) d[blk + 296 + L.step * 6 + Number(mi)] = v;
  // reset: the next step with a hit in this pattern gets Tune 64 on its first micro-step, unless it has its own locks
  for (let j = L.step + 1; j < 32; j++) {
    const o = blk + j * 8; if (!d[o + 2]) continue;
    const first = [0, 1, 2, 3, 4, 5].find((mi) => d[o + 2] >> mi & 1);
    if (d[blk + 296 + j * 6 + first] === 0xff) d[blk + 296 + j * 6 + first] = 64;
    break;
  }
}
if (MONO) console.log('Tune locks written on', monoLocks.length, 'steps');
const replace = new Map();
for (const [from, to] of own.slotOf) replace.set(to, { name: src.samples[from].name, bytes: new Uint8Array(await src.zip.get(src.samples[from].url)()) });
for (const r of roots) replace.set(r.slot, { name: r.name, bytes: new Uint8Array(readFileSync(`/home/claude/render/c2c/${r.id}.wav`)) });
const report = {};
const blob = await buildRhythmPack(inst, drums, 1, [project], { name: TITLE, trim: true, used: layoutSamples(plan), replace, report });
writeFileSync(OUT, new Uint8Array(await blob.arrayBuffer()));
const steps = uses.length, bytes = uses.map((u) => u.st.byte);
console.log(`${MODE}: ${roots.length} renders, steps ${steps}, note bytes ${Math.min(...bytes)}-${Math.max(...bytes)}, gated tracks ${gated.map((t) => t + 1)}`);
