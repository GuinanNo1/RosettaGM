// MIDI2Aira S-1 checks. usage (repo root):
//   node roland/aira/tests/m2a_check.mjs                      self-test on a generated song
//   node roland/aira/tests/m2a_check.mjs <S-1 BACKUP dir>     also: every file reads back and rewrites
//                                                         line for line (motion lines aside)
//   node roland/aira/tests/m2a_check.mjs <S-1 dir|-> <song.mid> <out dir> [sound slot 1-64]
//                                                         write T-8 + S-1 RESTORE folders
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseMidi, alignToMeter } from '../../../novation/circuit/js/midifile.js';
import { writeSMF } from '../../../novation/circuit/js/midiwrite.js';
import { arrange, defaultPicks, files } from '../../t-8/js/m2t8-core.js';
import { arrangeS1, maxPoly, readS1, writeS1, s1Files, s1Name, headValue, INIT_SOUND, rangeFor } from '../js/s1-core.js';

const [bdir, mid, outDir, soundArg] = process.argv.slice(2);
let fail = 0;
const ok = (c, m) => { if (!c) { fail++; console.log('FAIL', m); } };

// 1. Generated: drums, bass, and a pad of 5-note chords (one dropped), one held 3 steps.
const q = 96, s16 = q / 4, drums = [], bass = [], pad = [];
for (let b = 0; b < 2; b++) for (let i = 0; i < 16; i++) {
  const t = (b * 16 + i) * s16;
  if (i % 4 === 0) drums.push({ tick: t, dur: 10, note: 36, vel: 100 });
  if (i % 4 === 2) bass.push({ tick: t, dur: s16 / 2, note: 33, vel: 100 });
}
[60, 64, 67, 71].forEach((n, k) => pad.push({ tick: 0, dur: s16 * 3, note: n, vel: 100 - k }));
pad.push({ tick: 0, dur: s16, note: 74, vel: 40 });                      // 5th note: quietest, dropped
pad.push({ tick: s16 * 4, dur: s16 / 2, note: 62, vel: 90 });
pad.push({ tick: s16 * 5, dur: s16 / 2, note: 62, vel: 90 });             // same note again: no tie
const smf = writeSMF({ ppq: q, tempo: 120, name: 'test', tracks: [
  { name: 'Drums', ch: 10, program: 0, events: drums }, { name: 'Bass', ch: 2, program: 33, events: bass },
  { name: 'Pad', ch: 3, program: 88, events: pad }] });
const song = parseMidi(smf.buffer);
const picks = defaultPicks(song);
const r = arrange(song, { ...picks, start: 16, bars: 1 });
const padId = song.sources.find((s) => s.name === 'Pad').id;
const s1 = arrangeS1(song, r, [padId]);
ok(r.pats.length === 2 && r.pats.every((p) => p.s1.length === 16), 'S-1 steps on every T-8 pattern, same length');
ok(s1.dropped === 1 && s1.warn.length === 1, 'fifth chord note dropped and reported');
ok(s1.maxNotes === 5 && s1.busy === 1, 'polyphony summary: 5 notes at most, 1 step over 4');
ok(maxPoly(song.sources.find((s) => s.name === 'Pad').notes) === 5, 'maxPoly of the pad part');
const st = readS1(writeS1({ length: 16, tempo: r.tempo, steps: r.pats[0].s1 })).steps;
ok(st[0].length === 4 && st[0].every((n) => n.gate === 100), 'step 1: 4-note chord, gate 100 (tie)');
ok(st[1].every((n) => n.gate === 100) && st[2].length === 4 && st[2].every((n) => n.gate === 99), 'tie carried on step 2, ends on step 3');
ok(st[3].length === 0, 'chord ends after 3 steps');
ok(st[4][0].note === 62 && st[4][0].gate === 50 && st[5][0].gate === 50, 'repeated short note stays two notes');
const files1 = s1Files(r, {});
ok(files1.length === 2 && files1[0].name === 'S1_PTN2-01.PRM', 'S-1 files in the same slots as the T-8 (2-01, 2-02)');
ok(headValue(readS1(files1[0].text).head, 'TEMPO') === '12000' && headValue(readS1(files1[0].text).head, 'LENG') === '16', 'tempo and length');
const rh = readS1(s1Files(r, { range: rangeFor(-1) })[0].text).head;
ok(headValue(rh, 'VCO_RANGE') === '2' && headValue(rh, 'TRANSPOSE') === '0', 'octave -1 writes VCO RANGE 16\'');
ok(headValue(readS1(files1[0].text).head, 'VCO_RANGE') === '2' && rangeFor(0) === 3 && rangeFor(5) === 5, 'no range given keeps the sound\'s; 0 = 8\'');
ok(s1Name(63) === 'S1_PTN4-16.PRM', 'slot names');
const blank = writeS1({ length: 16, tempo: 100 });
ok(blank.split('\n').length === 690, 'a pattern file has 689 lines');

// Main meter: a 3/4 bar then 4/4 -> 4/4, notes moved a quarter later so bar 2 lands on a 4/4 bar line.
const m34 = { ...song, timeSig: { num: 3, den: 4 }, timeSigs: [{ tick: 0, num: 3, den: 4 }, { tick: 3 * q, num: 4, den: 4 }] };
const al = alignToMeter(m34);
ok(al.meter.num === 4 && al.pad === q && al.song.sources[0].notes[0].tick === song.sources[0].notes[0].tick + q, 'alignToMeter: 4/4, one quarter of padding');
ok(!alignToMeter(song).changed, 'alignToMeter leaves a plain 4/4 song alone');

// 2. A real backup reads back and rewrites unchanged (motions aside).
let backup = null;
if (bdir && bdir !== '-') {
  backup = new Map();
  for (const f of readdirSync(bdir).filter((f) => /^S1_PTN[1-4]-\d\d\.PRM$/i.test(f))) backup.set(f.toUpperCase(), readFileSync(join(bdir, f), 'utf8'));
  let same = 0;
  for (const [name, t] of backup) {
    const x = readS1(t);
    const w = writeS1({ head: x.head, length: +headValue(x.head, 'LENG'), tempo: headValue(x.head, 'TEMPO') / 100, steps: x.steps });
    // Not kept by this simpler writer (s1-pattern.js does, see s1_check.mjs): motions, probability, sub steps, empty voices between notes.
    const plain = !/PROB=[1-9] *$|SUBSTEP=[1-9]|NOTE([123])=-1 .*NOTE[234]=\d/m.test(t);
    const hasMotion = /MOTION_CC\d\t= (?!-1)/.test(t) || /M\d=(?!-1)\d/.test(t);
    if (w === t) same++; else if (!hasMotion && plain) { fail++; console.log('FAIL rewrite', name); }
  }
  console.log(`${backup.size} backup files, ${same} rewrite byte for byte`);
}

// 3. Write RESTORE folders for a real song: every non-drum, non-bass part on the S-1.
if (mid) {
  const sg = parseMidi(readFileSync(mid).buffer);
  const pk = defaultPicks(sg);
  const rr = arrange(sg, { ...pk, start: 0, bars: 2 });
  const ids = sg.sources.filter((s) => !s.isDrum && s.notes.length && s.id !== pk.bass).map((s) => s.id);
  const sr = arrangeS1(sg, rr, ids);
  const slot = soundArg ? +soundArg - 1 : -1;
  const head = slot >= 0 && backup?.get(s1Name(slot)) ? readS1(backup.get(s1Name(slot))).head : INIT_SOUND;
  for (const f of files(rr, {})) { const p = join(outDir, 'T-8', f.name); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, f.text); }
  for (const f of s1Files(rr, { head, backup, assign: sr.chords ? 2 : undefined })) { const p = join(outDir, 'S-1', f.name); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, f.text); }
  console.log(`${rr.pats.length} patterns, ${sr.notes} S-1 notes (${sr.dropped} dropped), ${[...rr.warn, ...sr.warn].join(' | ')}`);
}
console.log(fail ? `${fail} check(s) failed` : 'all checks passed');
process.exit(fail ? 1 : 0);
