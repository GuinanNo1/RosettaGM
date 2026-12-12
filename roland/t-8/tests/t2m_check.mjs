// t82MIDI checks. usage (repo root):
//   node roland/t-8/tests/t2m_check.mjs                         round trip on a generated pattern
//   node roland/t-8/tests/t2m_check.mjs <backup dir> [out.mid [first last [repeats [grid]]]]
//       reads a T-8 BACKUP folder, lists the patterns with notes and, with out.mid, writes the run
//       first..last (1-64, default 1 1) as one MIDI file.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseMidi } from '../../../novation/circuit/js/midifile.js';
import { writeSMF } from '../../../novation/circuit/js/midiwrite.js';
import { writeRhythm, writeBass, arrange, slotPath, slotName, SLOTS } from '../js/m2t8-core.js';
import { decode, toSong } from '../js/t2m-core.js';

const [bdir, out, a = '1', b = a, reps = '1', grid = '16'] = process.argv.slice(2);
let fail = 0;
const ok = (c, m) => { if (!c) { fail++; console.log('FAIL', m); } };

// 1. A pattern written by MIDI2t8's writer, read back here, back through MIDI2t8: same steps.
const rhythm = Array.from({ length: 32 }, () => ({})), bass = Array.from({ length: 32 }, () => ({ state: 0 }));
for (let s = 0; s < 16; s += 4) rhythm[s].BD = { vel: 7 };
rhythm[4].HT = { vel: 8 }; rhythm[12].HT = { vel: 8 }; rhythm[0].AC = { vel: 7 };
for (let s = 2; s < 16; s += 2) rhythm[s].CH = { vel: 5 };
bass[0] = { state: 1, note: 36, accent: true }; bass[1] = { state: 2 }; bass[2] = { state: 2 };
bass[4] = { state: 1, note: 39, slide: true }; bass[5] = { state: 1, note: 43 }; bass[8] = { state: 1, note: 31 };
const m = new Map([[slotPath('rhythm', 0), writeRhythm({ length: 16, steps: rhythm })], [slotPath('bass', 0), writeBass({ length: 16, steps: bass })]]);
const pats = decode(m);
ok(pats[0].used && !pats[1].used, 'used flags');
const r = toSong([pats[0]], { tempo: 125, repeats: 2 });
ok(r.tempo === 125 && r.ticks === 2 * 16 * 120, `length ${r.ticks}`);
const song = parseMidi(writeSMF(r.song).buffer);
const back = arrange(song, { drums: song.sources.filter((s) => s.isDrum).map((s) => s.id), bass: song.sources.find((s) => !s.isDrum).id, start: 0, bars: 1, grid: 16 });
ok(back.pats.length === 2, `patterns back ${back.pats.length}`);
const p = back.pats[0];
for (let s = 0; s < 16; s++) {
  for (const k of ['AC', 'BD', 'HT', 'CH']) ok(!!p.rhythm[s][k] === !!rhythm[s][k], `step ${s + 1} ${k}`);
  ok(p.bass[s].state === bass[s].state, `bass step ${s + 1} state ${p.bass[s].state} want ${bass[s].state}`);
  if (bass[s].state === 1) ok(p.bass[s].note === bass[s].note && !!p.bass[s].accent === !!bass[s].accent && !!p.bass[s].slide === !!bass[s].slide, `bass step ${s + 1}`);
}
ok(p.rhythm[4].BD.vel === 7 && p.rhythm[4].HT.vel === 8 && p.rhythm[2].CH.vel === 5, 'velocities');
console.log(`round trip: ${fail ? 'FAILED' : 'ok'} (${r.drumHits} drum hits, ${r.bassNotes} bass notes)`);

// 2. A real backup.
if (bdir) {
  const map = new Map();
  for (let i = 0; i < SLOTS; i++) for (const kind of ['rhythm', 'bass']) {
    const f = join(bdir, slotPath(kind, i));
    if (existsSync(f)) map.set(slotPath(kind, i), readFileSync(f, 'utf8'));
  }
  const all = decode(map);
  console.log(`${map.size} files; with notes: ${all.filter((x) => x.used).map((x) => `${slotName(x.slot)}(${x.rlen}${x.blen !== x.rlen ? '/' + x.blen : ''})`).join(' ')}`);
  for (const x of all) { const s = toSong([x]); ok(s.ticks === x.length * 120, `${slotName(x.slot)} length`); }
  if (out) {
    const run = all.slice(+a - 1, +b);
    const res = toSong(run, { tempo: 120, repeats: +reps, grid: +grid, name: `T-8 ${slotName(+a - 1)} to ${slotName(+b - 1)}` });
    writeFileSync(out, writeSMF(res.song));
    console.log(`wrote ${out}: ${res.bars} bars, ${res.drumHits} drum hits, ${res.bassNotes} bass notes`);
    res.warn.forEach((w) => console.log('  ' + w));
  }
}
if (fail) { console.log(`${fail} failures`); process.exit(1); }
