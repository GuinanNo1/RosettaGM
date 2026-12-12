// Circuit2Circuit round trip: a Circuit Tracks project -> Circuit Rhythm (tests/c2c_build.mjs --out)
// -> Circuit Tracks (js/c2c/r2t.js, default routing). Checks that the Rhythm -> Tracks direction
// adds no notes, loses no drum hits, and puts each source synth's voices back on its own synth
// track. (Notes missing here are chord notes the Tracks -> Rhythm direction had no tracks for.)
// Run from novation/circuit/: node tests/c2c_roundtrip.mjs <tracks pack> <project number> <rhythm pack>...
import { readFileSync } from 'node:fs';
import { loadPack } from '../js/pack.js';
import { songOf } from '../js/song.js';
import { planRhythmToTracks } from '../js/c2c/r2t.js';
const ab = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
const [orig, slot, ...rts] = process.argv.slice(2);
const op = await loadPack(ab(readFileSync(orig)), orig); const os = songOf(op, op.projects[+slot - 1]);
const played = (song, t) => { const s = new Set(); for (const sc of song.scenes) if (sc.used) for (let p = sc.chains[t].start; p <= sc.chains[t].end; p++) s.add(p); return s; };
const collect = (song, tracks, notes) => { const out = new Set(); for (const t of tracks) for (const p of played(song, t)) song.tracks[t].patterns[p].steps.forEach((st, i) => st.hits.forEach((h) => out.add(notes ? `${p}/${i}/${h.micro}/${h.note}` : `${p}/${i}/${h.micro}`))); return out; };
const want = collect(os, [0, 1], true), wantD = collect(os, [4, 5, 6, 7], false);
let fails = 0;
for (const f of rts) {
  const rp = await loadPack(ab(readFileSync(f)), f); const entry = rp.projects.find((e) => !e.empty);
  const r = planRhythmToTracks(rp, entry, {});
  const got = new Set(), gotD = new Set();
  r.plan.tracks.forEach((tr, k) => { if (!tr) return; tr.patterns.forEach((pat, p) => { if (!played(os, 0).has(p) && !played(os, 1).has(p) && k < 4) {} pat.steps.forEach((st, i) => st.hits.forEach((h) => (k < 4 ? got : gotD).add(k < 4 ? `${p}/${i}/${h.micro}/${h.note}` : `${p}/${i}/${h.micro}`))); }); });
  const miss = [...want].filter((x) => !got.has(x)), extra = [...got].filter((x) => !want.has(x));
  const missD = [...wantD].filter((x) => !gotD.has(x));
  const synthOf = (tracks) => new Set(tracks.map((t) => r.routing.get(t)));
  const bad = [];
  if (extra.length) bad.push(`${extra.length} notes added`);
  if (missD.length) bad.push(`${missD.length} drum hits lost`);
  // a part split over Rhythm tracks 1+2 (Synth 1's voices) and 3+4 (Synth 2's) comes back whole
  const s1 = synthOf([0, 1]), s2 = synthOf([2, 3]);
  if (!/mono/.test(f) && (s1.size !== 1 || !s1.has('S1') || s2.size !== 1 || !s2.has('S2'))) bad.push(`voices not back on Synth 1 / Synth 2 (${[...s1]} / ${[...s2]})`);
  if (bad.length) { fails++; console.log('FAIL', f.split('/').pop(), bad.join(', ')); }
  console.log(f.split('/').pop(), 'routing', [...r.routing].map(([t, d]) => `${t + 1}→${d}`).join(' '), `| notes ${want.size}: missing ${miss.length}, extra ${extra.length}`, miss.slice(0, 4).join(' '), extra.slice(0, 4).join(' '), `| drum hits ${wantD.size}: missing ${missD.length}`, r.warnings.length ? '| ' + r.warnings.map((w) => w.slice(0, 60)).join(' / ') : '');
}
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
