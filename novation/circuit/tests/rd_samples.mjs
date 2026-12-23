// RhythmDECK's sample slots (js/rd/samples.js): every project follows a sample that moves, and undo
// gives back the same bytes. node tests/rd_samples.mjs <pack.circuitrhythmpack> [more packs]
import fs from 'node:fs';
import { readZip } from '../js/vendor/zip.js';
import { SampleSlots, SLOTS } from '../js/rd/samples.js';
import { packProjects } from '../js/rd/rproject.js';
import { parseRhythm } from '../js/rhythm.js';

const packs = process.argv.slice(2);
if (!packs.length) { console.log('usage: node tests/rd_samples.mjs <pack> [more packs]'); process.exit(2); }
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
const same = (a, b) => a.length === b.length && Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;

for (const file of packs) {
  console.log(`\n${file.split('/').pop()}`);
  const b = fs.readFileSync(file);
  const zip = readZip(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  const index = JSON.parse(new TextDecoder().decode(await zip.get('index.json')()));
  const files = new Map();
  for (const n of zip.keys()) if (n !== 'index.json') files.set(n, new Uint8Array(await zip.get(n)()));
  const pack = { index, files };
  const list = packProjects(pack);
  // The first project with content is the open one, with an undo step.
  const open = list.find((e) => !e.empty) ?? null;
  const snap = open ? structuredClone(open.project) : null;
  const bank = new SampleSlots(pack, { projects: () => list, history: () => ({ entry: open, snaps: snap ? [snap] : [] }) });

  // What every hit sounds like: the sample's bytes, not its number.
  const heard = (p) => p.patterns.map((pats, t) => pats.map((pat) => pat.steps.map((s) => (s.mask ? bank.get(s.sample === 0xff ? p.defaultSamples[t] : s.sample).bytes : 0))));
  const all = () => list.filter((e) => e.project && !e.project.empty).flatMap((e) => {
    const f = files.get(e.url);
    return [heard(e.project), ...(f ? [heard(parseRhythm(f.slice().buffer))] : [])];
  }).concat(snap ? [heard(snap)] : []);
  const flat = (x) => x.flat(3);
  const eq = (x, y) => { const a = flat(x), c = flat(y); return a.length === c.length && a.every((v, i) => v === c[i]); };
  const state = () => ({ files: new Map(files), names: index.samples.map((s) => s.name), live: JSON.stringify(list.map((e) => e.project && [e.project.defaultSamples, e.project.patterns])), snap: JSON.stringify(snap) });
  const matches = (s) => s.files.size === files.size && [...s.files].every(([k, v]) => files.has(k) && same(files.get(k), v)) && s.names.join('|') === index.samples.map((x) => x.name).join('|')
    && s.live === JSON.stringify(list.map((e) => e.project && [e.project.defaultSamples, e.project.patterns])) && s.snap === JSON.stringify(snap);

  const start = state(), sound = all();
  const full = Array.from({ length: SLOTS }, (_, i) => i).filter((i) => bank.has(i));
  let r = 1;
  const rnd = (n) => { r = (r * 48271) % 2147483647; return r % n; };
  for (let n = 0; n < 60; n++) bank.move(full[rnd(full.length)], rnd(SLOTS));
  check(eq(sound, all()), 'after 60 moves and swaps every hit still plays the same sample');
  const moved = state();
  while (bank.undo());
  check(matches(start), 'undoing them all gives back the same pack');
  while (bank.redo());
  check(matches(moved), 'redo does them again');
  while (bank.undo());

  const users = bank.users();
  const used = [...users.keys()].filter((i) => bank.has(i));
  if (used.length > 1) {
    const [a, c] = used;
    const gone = bank.get(a).bytes, other = bank.get(c).bytes;
    bank.remove(a, c);
    check(eq(all(), sound.map((p) => p.map((t) => t.map((pt) => pt.map((s) => (s === gone ? other : s)))))), `deleting ${a + 1} with ${c + 1} instead: its hits play ${c + 1}, the rest are as before`);
    bank.undo();
    check(matches(start), 'undo: only the hits that played it go back');
    bank.remove(a);
    check(!bank.has(a) && flat(all()).filter((x) => x === null).length === flat(sound).filter((x) => x === gone).length, 'deleting without a replacement leaves those hits silent');
    bank.undo();
    check(matches(start), 'undo brings it back');
  }
  const i = full[0], to = bank.nextEmpty(0);
  if (to != null) {
    bank.set([{ slot: to, ...bank.get(i) }], 'paste');
    check(eq(sound, all()) && bank.get(to).bytes === bank.get(i).bytes, `a copy in slot ${to + 1} changes no project`);
    bank.undo();
  }
  bank.rename(i, 'Renamed');
  check(bank.get(i).name === 'Renamed', 'rename');
  bank.undo();
  check(matches(start), `back to the start (${bank.total().toFixed(1)} s of samples)`);
}
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
