// MIDI2t8 checks. usage (repo root):
//   node roland/t-8/tests/m2t8_check.mjs                          self-test on a generated song
//   node roland/t-8/tests/m2t8_check.mjs <backup dir>             also: every factory file reads back and
//                                                           rewrites to the same steps
//   node roland/t-8/tests/m2t8_check.mjs <backup dir|-> <song.mid> <out dir> [start slot 1-64]
//                                                           write a RESTORE folder (BASS + RHYTHM)
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseMidi } from '../../../novation/circuit/js/midifile.js';
import { writeSMF } from '../../../novation/circuit/js/midiwrite.js';
import { arrange, defaultPicks, files, readPrm, writeBass, writeRhythm, slotPath, TRACKS } from '../js/m2t8-core.js';

const [bdir, mid, outDir, startArg] = process.argv.slice(2);
let fail = 0;
const ok = (c, m) => { if (!c) { fail++; console.log('FAIL', m); } };

// 1. A generated 4-bar song: four-on-the-floor, claps on 2 and 4, hats, a bass line with a tie.
const q = 96, s16 = q / 4;
const drums = [], bass = [];
for (let b = 0; b < 4; b++) for (let i = 0; i < 16; i++) {
  const t = (b * 16 + i) * s16;
  if (i % 4 === 0) drums.push({ tick: t, dur: 10, note: 36, vel: i === 0 ? 120 : 100 });
  if (i === 4 || i === 12) drums.push({ tick: t, dur: 10, note: 39, vel: 100 });
  if (i % 2 === 0) drums.push({ tick: t, dur: 10, note: 42, vel: 80 });
  if (i === 14) drums.push({ tick: t, dur: 10, note: 56, vel: 80 });      // cowbell: no T-8 sound
  if (i % 4 === 2) bass.push({ tick: t, dur: i === 6 ? s16 * 2 : s16 / 2, note: 28 + (b % 2) * 3, vel: 100 });
}
const smf = writeSMF({ ppq: q, tempo: 124, name: 'test', tracks: [
  { name: 'Drums', ch: 10, program: 0, events: drums }, { name: 'Bass', ch: 2, program: 38, events: bass }] });
const song = parseMidi(smf.buffer);
const picks = defaultPicks(song);
const r = arrange(song, { ...picks, start: 4, steps: 32 });
ok(r.pats.length === 2 && r.pats[0].slot === 4 && r.pats[0].length === 32, 'two 32-step patterns from 1-05');
const rh = readPrm(writeRhythm({ length: 32, steps: r.pats[0].rhythm }));
ok(rh.steps[0].BD === '190AA' && rh.steps[0].AC === '170AA', 'bar 1 kick, accented');
ok(rh.steps[4].HT === '180AA' && rh.steps[1].CH === '000AA' && rh.steps[2].CH === '160AA', 'claps and hats');
const bs = readPrm(writeBass({ length: 32, steps: r.pats[0].bass }));
ok(bs.steps[6].STATE === '1' && bs.steps[7].STATE === '2' && bs.steps[8].STATE === '0', 'held note -> tie');
ok(bs.steps[2].NOTE === '28' && bs.steps[18].NOTE === '31', 'bass notes');
ok(r.warn.some((w) => w.includes('note 56')), 'cowbell reported');
ok(readPrm(writeRhythm({ length: 16, shuffle: 90, steps: [] })).shuffle === 90, 'shuffle x10');
console.log(`self-test: ${r.pats.length} patterns, ${r.drumHits} hits, ${r.bassNotes} bass notes; ${r.warn.length} warnings`);

// 2. Factory files: read, rewrite, compare step by step (off cells may differ in their last digits).
const backup = new Map();
if (bdir && bdir !== '-') {
  for (let i = 0; i < 64; i++) for (const k of ['bass', 'rhythm']) {
    const f = join(bdir, slotPath(k, i));
    if (existsSync(f)) backup.set(slotPath(k, i), readFileSync(f, 'utf8'));
  }
  let n = 0;
  for (const [name, text] of backup) {
    const p = readPrm(text);
    if (name.startsWith('BASS')) {
      const steps = p.steps.map((s) => ({ state: +s.STATE, note: +s.NOTE, accent: s.ACCENT === '1', slide: s.SLIDE === '1' }));
      ok(writeBass({ length: p.length, steps }) === text, `bass round trip ${name}`);
    } else {
      const steps = p.steps.map((s) => Object.fromEntries(TRACKS.filter((t) => s[t][0] === '1').map((t) => [t, { vel: parseInt(s[t][1], 11) }])));
      const back = readPrm(writeRhythm({ length: p.length, shuffle: p.shuffle, flam: p.flam, steps }));
      ok(p.steps.every((s, i) => TRACKS.every((t) => (s[t][0] === '1') === (back.steps[i][t][0] === '1') && (s[t][0] !== '1' || s[t].slice(0, 2) === back.steps[i][t].slice(0, 2)))), `rhythm steps ${name}`);
      ok(back.shuffle === p.shuffle && back.length === p.length, `rhythm header ${name}`);
    }
    n++;
  }
  console.log(`backup: ${n} files read and rewritten`);
}

// 3. A RESTORE folder from a MIDI file.
if (mid && outDir) {
  const sg = parseMidi(Uint8Array.from(readFileSync(mid)).buffer);
  const res = arrange(sg, { ...defaultPicks(sg), start: (Number(startArg) || 1) - 1, steps: 32 });
  const fs = files(res, { backup: backup.size ? backup : null });
  for (const f of fs) { const p = join(outDir, f.name); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, f.text); }
  console.log(`${mid}: ${res.pats.length} patterns from slot ${res.pats[0]?.slot + 1}; ${fs.length} files in ${outDir}`);
  res.warn.forEach((w) => console.log('warning:', w));
}
console.log(fail ? `${fail} FAILED` : 'all checks passed');
process.exit(fail ? 1 : 0);
