// s1DECK and s1_2MIDI checks (repo root): node roland/aira/tests/s1_check.mjs [S-1 BACKUP dir [out.mid]]
//   without a folder: self-test on made-up patterns; with one: every file must read and write back byte
//   for byte, and survive an edit that is undone by hand; out.mid = all of them as one MIDI file.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import * as P from '../js/s1-pattern.js';
import { toSong } from '../js/s2m-core.js';
import { arrangeS1, writeS1, s1Name } from '../js/s1-core.js';
import { writeSMF } from '../../../novation/circuit/js/midiwrite.js';
import { parseMidi } from '../../../novation/circuit/js/midifile.js';

let fail = 0;
const ok = (c, m) => { if (!c) { fail++; console.log('FAIL', m); } };
const same = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}: ${JSON.stringify(a)} should be ${JSON.stringify(b)}`);

// 1. The blank pattern is MIDI2Aira's INIT pattern, byte for byte.
const blank = P.writePattern({ ...P.blankPattern(3) });
ok(blank === writeS1({ length: 16, tempo: 100 }), 'blank pattern = the S-1\'s own');
ok(P.isPattern(blank) && !P.isPattern('hello'), 'isPattern');
same([P.slotName(0), P.slotName(63)], ['1-01', '4-16'], 'slot names');

// 2. Everything a file can hold survives.
{
  const p = P.blankPattern();
  Object.assign(p.steps[4], { sub: 9, prob: 3 });
  p.steps[4].v[3] = { note: 60, vel: 90, gate: 55 };                       // voice 4 only, as in factory patterns
  p.steps[40].v[0] = { note: 61, vel: 1, gate: 1 };                        // after the last step
  p.motion[8] = { m: [22, -1, -1, 5, -1, -1, -1, -1], pb: -8192 }; p.head.MOTION_CC1 = 74;
  const t = P.writePattern(p);
  ok(P.writePattern(P.readPattern(t)) === t, 'sub steps, probability, voice places, motions, bend and hidden notes kept');
}

// 3. Edits.
{
  const p = P.blankPattern(), list = () => P.notesOf(p).map((n) => [n.start, n.end, n.note, n.gate]);
  ok(P.addNote(p, 0, 60) && !P.addNote(p, 0, 60), 'add, not twice');
  P.setLength(p, 0, 60, 3, 50); same(list(), [[0, 3, 60, 50]], 'four steps long');
  P.addNote(p, 6, 60); same(P.setLength(p, 0, 60, 10, 100), 5, 'stops before the next note of that pitch');
  same(list(), [[0, 5, 60, 99], [6, 6, 60, 80]], 'and stays a separate note');
  P.setLength(p, 0, 60, 1, 100); same(list(), [[0, 1, 60, 100], [6, 6, 60, 80]], 'shorter');
  P.addNote(p, 2, 60); same(list()[0], [0, 1, 60, 99], 'a new note next to a full one is not a tie');
  P.removeNote(p, 2, 60);
  [62, 64, 65].forEach((n) => P.addNote(p, 3, n)); P.addNote(p, 3, 67);
  ok(!P.addNote(p, 3, 69), 'four notes a step at most');
  same(P.setLength(p, 0, 60, 5, 80), 2, 'a held note stops before a full step');
  ok(!P.moveNote(p, 0, 60, 2, 60) && P.notesOf(p)[0].start === 0, 'a move that doesn\'t fit changes nothing');
  ok(P.moveNote(p, 0, 60, 8, 72), 'move'); ok(P.notesOf(p).some((n) => n.start === 8 && n.end === 10 && n.note === 72), 'moved with its length');
  P.setVelocity(p, 8, 72, 33); ok(p.steps[10].v[0].vel === 33, 'velocity on every tied step');
  p.steps[6].sub = 3; P.removeNote(p, 6, 60); same([p.steps[6].sub, p.steps[6].prob], [0, 10], 'an emptied step is plain again');
  ok(P.doubleLength(p) && P.length(p) === 32 && P.notesOf(p).length === 10, 'double');
  const q = P.blankPattern(1); p.head.VCF_CUTOFF = 7; p.head.TEMPO = 9000; P.copySound(p, q); same([q.head.VCF_CUTOFF, q.head.TEMPO, q.head.LENG], [7, 10000, 16], 'copy sound leaves the sequence');
}

// 4. MIDI: ties across patterns, pitch as heard, chord mode, triplets, tempo changes, bend and motions.
{
  const a = P.blankPattern(0), b = P.blankPattern(1);
  a.head.VCO_RANGE = b.head.VCO_RANGE = 3; a.head.TEMPO = 12000; b.head.TEMPO = 9050; b.head.SCALE = 3; b.head.LENG = 12;
  P.addNote(a, 14, 60, 101); P.setLength(a, 14, 60, 15, 100); P.addNote(b, 0, 60, 101, 50);
  P.addNote(b, 3, 50); b.motion[4] = { m: [64, -1, -1, -1, -1, -1, -1, -1], pb: 2048 }; b.head.MOTION_CC1 = 74;
  let r = toSong([a, b], { motions: true }), ev = r.song.tracks[0].events;
  same(ev, [{ tick: 1680, dur: 240 + 80, note: 60, vel: 101 }, { tick: 1920 + 480, dur: 128, note: 50, vel: 100 }], 'a tie joins two patterns, triplet steps');
  same([r.bars, r.song.tempos], [2, [{ tick: 1920, tempo: 90.5 }]], 'bars and tempo change');
  const mv = r.song.tracks[0].moves;
  ok(mv.some((m) => m.tick === 2000 && m.bend === 2048) && mv.some((m) => m.tick === 2000 && m.cc === 74 && m.value === 64) && mv.at(-1).bend === 0, 'bend and motion half way in step 1, bend back at the end');
  const back = parseMidi(writeSMF(r.song).buffer);
  same(back.sources[0].notes.map((n) => [n.tick, n.dur, n.note, n.vel]), ev.map((n) => [n.tick, n.dur, n.note, n.vel]), 'the file reads back');
  b.head.VCO_RANGE = 2; b.head.TRANSPOSE = 1; b.head.ASSIGN_MODE = 3;       // chord voices +12, +7, +5
  same(toSong([b]).song.tracks[0].events.filter((e) => e.tick === 0).map((e) => e.note), [49, 54, 56, 61], 'heard: 16\', transpose and chord mode');
  same(toSong([b], { pitch: 'written' }).song.tracks[0].events.map((e) => e.note), [60, 50], 'written');
}

// 5. Round trip with MIDI2Aira's arranger.
{
  const s16 = 120, notes = [[0, 60, 3], [0, 64, 3], [0, 67, 1], [4, 62, 1], [5, 62, 1], [14, 55, 6], [30, 57, 2]].map(([s, note, len]) => ({ tick: s * s16, dur: len * s16 * 0.9, note, vel: 90 }));
  const song = { ppq: 480, sources: [{ id: 'a', notes }] }, r = { grid: 16, spb: 16, per: 16, pats: [{ slot: 0 }, { slot: 1 }] };
  arrangeS1(song, r, ['a']);
  const out = toSong(r.pats.map((x) => P.readPattern(writeS1({ steps: x.s1, tempo: 120, range: 3 }), x.slot))).song.tracks[0].events;
  same(out.map((e) => [e.tick, e.note]), notes.map((n) => [n.tick, n.note]), 'same notes at the same places');
  ok(out.every((e, i) => Math.abs(e.dur - notes[i].dur) <= s16 * 0.02), 'same lengths');
}

// 6. A real backup.
const [dir, mid] = process.argv.slice(2);
if (dir) {
  const pats = [];
  for (let i = 0; i < 64; i++) {
    let t; try { t = readFileSync(join(dir, s1Name(i)), 'utf8'); } catch { continue; }
    const p = P.readPattern(t, i); pats.push(p);
    ok(P.writePattern(p) === t, `${s1Name(i)} rewrites byte for byte`);
    const free = p.steps.findIndex((s) => s.v.every((v) => !v));
    if (free >= 0 && free < P.length(p)) {
      const before = p.steps[free - 1]?.v.map((v) => v?.gate); P.addNote(p, free, 1); P.removeNote(p, free, 1);
      ok(P.writePattern(p) === t, `${s1Name(i)}: add and remove leaves no trace ${before}`);
    }
  }
  const used = pats.filter(P.hasNotes), r = toSong(used, { motions: true });
  console.log(`${pats.length} files read, ${used.length} with notes: ${r.notes} notes, ${r.bars} bars, ${Math.round(r.seconds)} s, ${r.motions} motion places`);
  r.warn.forEach((w) => console.log('  -', w));
  const back = parseMidi(writeSMF(r.song).buffer);
  same(back.sources.reduce((n, s) => n + s.notes.length, 0), r.notes, 'every note in the MIDI file');
  if (mid) writeFileSync(mid, writeSMF(r.song));
}
console.log(fail ? `${fail} check(s) failed` : 'all checks passed');
process.exit(fail ? 1 : 0);
