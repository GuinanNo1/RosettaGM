// RhythmDECK's waveform edits (js/rd/wave.js, js/rd/regions.js, SampleSlots.edit): the sums, and
// Start and Length following a cut in every copy of a project, with undo and redo to the same bytes.
// node tests/rd_wave.mjs <pack.circuitrhythmpack> [more packs]
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { readZip } from '../js/vendor/zip.js';
import { SampleSlots, canonical } from '../js/rd/samples.js';
import { packProjects } from '../js/rd/rproject.js';
import { parseRhythm, writeRhythm, RHYTHM_FILE_SIZE } from '../js/rhythm.js';
import { cropRegion, cutRegion, flipRegion, mapRegion, originalRegion } from '../js/rd/regions.js';
import * as W from '../js/rd/wave.js';

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
const same = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;

// ---- the sums
const N = 48000, x = Float32Array.from({ length: N }, (_, i) => (i < 4800 || i >= 43200 ? 0 : 0.5 * Math.sin(i * 0.05)));
check(same(W.bytesOf(W.waveOf(W.bytesOf(x))), W.bytesOf(x)), 'WAV out, in and out again is the same');
const [a0, b0] = W.soundBounds(x);
check(Math.abs(a0 - 4800) < 60 && Math.abs(b0 - 43200) < 500, `silence found (${a0}-${b0})`);
check(Math.abs(W.peakOf(W.normalise(x, 0, N).x) - 0.99) < 1e-3, 'normalise to -0.1 dB');
const g = W.gain(x, 0, N, 20);
check(Math.abs(g.db - 6.02) < 0.05 && W.peakOf(g.x) <= 1, 'gain stops before it clips');
check(W.cut(x, 10000, 20000).length === N - 10000 && W.cut(x, 10000, 20000)[10000] === x[20000], 'cut closes the gap');
check(W.fadeIn(x, 5000, 9000)[5000] === 0 && W.fadeOut(x, 5000, 9000)[8999] === 0 && W.reverse(x, 0, N)[0] === x[N - 1], 'fades and reverse');
const z = W.nearZero(x, 10010);
check(Math.abs(z - 10010) <= 240 && (x[z] === 0 || (x[z - 1] < 0) !== (x[z] < 0)), 'nearest zero crossing');

// ---- Start and Length: the same sound, as near as 128 steps allow
const crop = cropRegion(N, 12000, 36000);
check(JSON.stringify(mapRegion({ start: 0, length: 127 }, 0, crop)) === '{"start":0,"length":127,"off":0}', 'the whole sample stays the whole sample');
let worst = 0, r = 7;
const rnd = (n) => { r = (r * 48271) % 2147483647; return r % n; };
for (let i = 0; i < 4000; i++) {
  const p = rnd(N - 4000), q = p + 2000 + rnd(N - p - 2000), k = i % 3, rev = i & 1;
  const region = k === 0 ? cropRegion(N, p, q) : k === 1 ? cutRegion(N, p, q) : flipRegion(N);
  if (region.m < 1000) continue;
  const s = rnd(127), l = 1 + rnd(127), m = mapRegion({ start: s, length: l }, rev, region);
  // Mark every sample with its old place, play both, compare the first and last heard.
  let from = (s / 127) * N, to = Math.min(N, from + (l / 127) * N);
  if (rev) [from, to] = [N - to, N - from];
  const [ea, eb] = region.flip ? [N - to, N - from] : [region.at(from), region.at(to)];
  if (!m) { if (eb - ea >= 1) worst = Infinity; continue; }
  let na = (m.start / 127) * region.m, nb = Math.min(region.m, na + (m.length / 127) * region.m);
  if (rev) [na, nb] = [region.m - nb, region.m - na];
  worst = Math.max(worst, Math.abs(na - ea) / region.m * 127, Math.abs(nb - eb) / region.m * 127);
}
check(worst <= 1.01, `4000 random cuts: the part played is never more than a step out (${worst.toFixed(2)})`);

// Back to the original: a middle part taken out, turned round, then cropped.
const steps = [cutRegion(N, 10000, 20000), flipRegion(N - 10000), cropRegion(N - 10000, 3000, 30000)];
let parts = [[0, N, 1]], places = Float32Array.from({ length: N }, (_, i) => i);
places = W.crop(W.reverse(W.cut(places, 10000, 20000), 0, N - 10000), 3000, 30000);
for (const q of steps) parts = q.parts(parts);
const home = originalRegion(N, parts);
check(home.n === places.length && [0, 5000, 14999, 26000].every((i) => Math.abs(home.at(i, false) - 1 - places[i]) < 1.01), 'every position goes back to its place in the original');

// ---- in packs
for (const file of process.argv.slice(2)) {
  console.log(`\n${file.split('/').pop()}`);
  const b = fs.readFileSync(file), zip = readZip(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  const index = JSON.parse(new TextDecoder().decode(await zip.get('index.json')())), files = new Map();
  for (const n of zip.keys()) if (n !== 'index.json') files.set(n, new Uint8Array(await zip.get(n)()));
  const pack = { index, files }, list = packProjects(pack);
  // A track that plays one sample throughout, given a Start, a Length and some locks.
  let hit = null;
  for (const e of list) for (let t = 0; t < 8 && !hit; t++) {
    const p = e.project;
    if (e.empty || p.patterns[t].some((pt) => pt.steps.some((s) => s.mask && s.sample !== 255 && s.sample !== p.defaultSamples[t])) || !p.patterns[t].some((pt) => pt.steps.some((s) => s.mask))) continue;
    if (files.has(index.samples[p.defaultSamples[t]]?.url)) hit = { e, t, slot: p.defaultSamples[t] };
  }
  if (!hit) { console.log('     no track plays one sample throughout: skipped'); continue; }
  const { e, t, slot } = hit, url = index.projects[e.slot].url;
  e.project.mix.rows[t][11] = 20; e.project.mix.rows[t][12] = 60;
  e.project.patterns[t][0].paramLocks = { ...e.project.patterns[t][0].paramLocks, start: { 0: 40, 3.5: 70 }, length: { 4: 30 } };
  files.set(url, writeRhythm(e.project, files.get(url)));
  const snap = structuredClone(e.project);
  const bank = new SampleSlots(pack, { projects: () => list, history: () => ({ entry: e, snaps: [snap] }) });
  check([...Array(128).keys()].every((i) => !bank.has(i) || canonical(bank.get(i).bytes)), 'every sample is 48 kHz 16-bit mono');
  const state = () => JSON.stringify([[...files].map(([k, v]) => [k, createHash('sha1').update(v).digest('hex')]), list.map((q) => q.project && [q.project.patterns, q.project.mix.rows.map((w) => [...w])]), snap.patterns, snap.mix.rows.map((w) => [...w])]);
  const before = state(), audio = W.waveOf(bank.get(slot).bytes), n = audio.length;
  const region = cropRegion(n, Math.round(n * 0.1), Math.round(n * 0.9));
  const done = bank.edit(slot, W.bytesOf(W.crop(audio, Math.round(n * 0.1), Math.round(n * 0.9))), 'crop', region, n);
  const f = parseRhythm(files.get(url).slice().buffer), row = (p) => [p.mix.rows[t][11], p.mix.rows[t][12]].join();
  const want = mapRegion({ start: 20, length: 60 }, e.project.mix.rows[t][2], region);
  check(row(f) === `${want.start},${want.length}` && row(e.project) === row(f) && row(snap) === row(f), `Start and Length follow in the file, the project and its undo steps (20,60 -> ${row(f)})`);
  const lk = (p) => JSON.stringify([p.patterns[t][0].paramLocks.start, p.patterns[t][0].paramLocks.length]);
  check(lk(f) === lk(e.project) && lk(f) === lk(snap) && lk(f) !== '[{"0":40,"3.5":70},{"4":30}]', `recorded ones too (${lk(f)})`);
  check(done.report.some((q) => q.project === e.slot && q.tracks.some((k) => k.t === t)), 'and it is reported');
  check([...files.values()].filter((v) => v.length === RHYTHM_FILE_SIZE).length === list.filter((q) => q.url && files.has(q.url)).length, 'project files keep their size');
  const after = state();
  bank.undo();
  check(state() === before, 'undo gives back the same pack');
  bank.redo();
  check(state() === after, 'redo does it again');
  // Back to the original, from a crop and a fade.
  const mid = W.waveOf(bank.get(slot).bytes);
  bank.edit(slot, W.bytesOf(W.fadeIn(mid, 0, 100)), 'fade in', null, mid.length);
  bank.restore(slot);
  const [bs, bl] = row(e.project).split(',').map(Number);
  check(same(bank.get(slot).bytes, W.bytesOf(audio)) && !bank.get(slot).origin && Math.abs(bs - 20) <= 1 && Math.abs(bl - 60) <= 1 && row(snap) === row(e.project), `Back to original: the same audio, Start and Length ${bs},${bl}`);
  bank.undo(); bank.undo();
  check(state() === after, 'and undo returns to the crop');
  // A Save after the edit, and a knob turned since: undo restores only what the edit changed.
  e.project.mix.rows[t][12] = 99;
  files.set(url, writeRhythm(e.project, files.get(url)));
  bank.undo();
  const late = parseRhythm(files.get(url).slice().buffer);
  check(row(late) === '20,99' && row(e.project) === '20,99', 'undo after a Save keeps a Length set since');
}
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
