// SH-4d checks. usage (repo root):
//   node roland/sh-4d/tests/sh4d_check.mjs <SH4d.svd>                 read checks + write/read-back
//   node roland/sh-4d/tests/sh4d_check.mjs <SH4d.svd> <song.mid> <out.svd> [first slot, e.g. 3-04] [steps]
//        patch a MIDI file into a copy of the backup (channels 1-4 -> parts 1-4, GM default tones)
//   node roland/sh-4d/tests/sh4d_check.mjs <SH4d.svd> --midi <out.mid> <slot> [slot...]   export patterns
import { readFileSync, writeFileSync } from 'node:fs';
import { parseMidi } from '../../../novation/circuit/js/midifile.js';
import { writeSMF } from '../../../novation/circuit/js/midiwrite.js';
import { readSvd, readPattern, chainFrom, partNotes, writePatterns, arrange, toneIndex, gmTone, gmKit, kitProgram, gmProgram, toneLabel, patternEvents, patternLength, isEmpty, slotName, TIE } from '../js/sh4d-core.js?v=20261213';

const [file, a2, a3, a4, a5] = process.argv.slice(2);
if (!file) { console.log('usage: see the top of this file'); process.exit(1); }
let fail = 0;
const ok = (c, m) => { if (!c) { fail++; console.log('FAIL', m); } };
const slotOf = (s) => { const [b, n] = s.split('-').map(Number); return (b - 1) * 16 + n - 1; };

const tones = JSON.parse(readFileSync(new URL('../data/sh4d-tones.json', import.meta.url)));
tones.gm = JSON.parse(readFileSync(new URL('../data/sh4d-gm.json', import.meta.url)));
const svd = readSvd(readFileSync(file));
const idx = toneIndex(tones, svd.userNames);
ok(idx.all.length === 920, `tone list has ${idx.all.length} presets, expected 920`);
ok(gmTone(idx, 0).name === 'JD Piano' && gmTone(idx, 38).name === 'JUNO Bass 2' && gmTone(idx, 80, true).name === 'Clean Square WT' && gmTone(idx, 0, true).name === 'JD Piano', 'GM default tones');
// SH4dGM: all 128 programs resolve, none is the hissing NothinButTheRain, kits and reverse maps line up.
ok(idx.gm.length === 128 && idx.gm.every(Boolean), 'SH4dGM: 128 tones, all in the tone list');
ok(!idx.gm.some((t) => t.name === 'NothinButTheRain'), 'SH4dGM avoids NothinButTheRain');
ok(idx.gmKits.length === tones.gm.kits.length, 'SH4dGM: every kit is in the kit list');
ok(gmKit(idx, 0).name === 'Big Breaks Kit' && gmKit(idx, 26).name === 'Trap Kit' && kitProgram(idx, gmKit(idx, 33)) === 32, 'SH4dGM kits');
ok(idx.gm.every((t, p) => idx.gm[gmProgram(t, idx)] === t), 'SH4dGM reverse map');

// Read: factory pattern 1-01 and every pattern's tones resolve.
const p0 = readPattern(svd, 0);
console.log(`1-01 "${p0.name}" ${p0.tempo} BPM:`, p0.parts.map((pt) => `${toneLabel(idx.get(pt.msb, pt.lsb, pt.pc))} len ${pt.len} notes ${partNotes(pt).length}`).join(' | '));
let unknown = 0, used = 0;
for (let i = 0; i < 128; i++) { const p = readPattern(svd, i); if (!isEmpty(p)) used++; for (const pt of p.parts) if (!idx.get(pt.msb, pt.lsb, pt.pc)) unknown++; }
ok(!unknown, `${unknown} part tones not in the tone list`);
console.log(`${used} patterns hold notes; user tone 1: "${svd.userNames[0]}"`);

// Write -> read back: a generated 2-pattern song on parts 1 and 2 (chord, tie across steps).
const q = 96, s16 = q / 4, notes1 = [], notes2 = [];
for (let i = 0; i < 32; i += 2) notes1.push({ tick: i * s16, dur: s16 / 2, note: 36 + (i % 8), vel: 90 + (i % 3) });
for (const n of [60, 64, 67]) notes2.push({ tick: 0, dur: s16 * 3.5, note: n, vel: 100 });
notes2.push({ tick: 14 * s16, dur: s16 * 4, note: 72, vel: 110 });   // runs past the pattern end
const smf = writeSMF({ ppq: q, tempo: 128, name: 't', tracks: [{ name: 'A', ch: 1, program: 38, events: notes1 }, { name: 'B', ch: 2, program: 0, events: notes2 }] });
const song = parseMidi(smf.buffer);
const assign = Object.fromEntries(song.sources.filter((s) => s.notes.length).map((s) => [s.id, s.channel]));
const r = arrange(song, { assign, start: 126, steps: 16, name: 'CHECK' });
ok(r.pats.length === 2 && r.notes === 20, `arrange: ${r.pats.length} patterns, ${r.notes} notes`);
const out = writePatterns(svd, r.pats, [gmTone(idx, 38), gmTone(idx, 0), null, null]);
const back = readSvd(out), b = readPattern(back, 126);
ok(b.name === 'CHECK 001' && b.tempo === 128, `name/tempo read back: "${b.name}" ${b.tempo}`);
ok(toneLabel(idx.get(b.parts[0].msb, b.parts[0].lsb, b.parts[0].pc)).startsWith('JUNO Bass 2'), 'tone read back');
const chord = partNotes(b.parts[1]).filter((e) => e.step === 0);
ok(chord.length === 3 && chord.every((e) => Math.abs(e.dur - 3.5) < 0.01), `chord with ties: ${JSON.stringify(chord)}`);
ok(b.parts[1].steps[0][0].gate === TIE && b.parts[1].steps[3][0].gate === 50, 'tie gates');
const long = partNotes(b.parts[1]).find((e) => e.note === 72);
ok(long && long.step === 14 && long.dur === 2, 'note cut at the pattern end');
let diff = 0;
for (let i = 0; i < out.length; i++) if (out[i] !== svd.u8[i]) { diff++; const rel = i - back.base; if (rel < 126 * 18988 || rel >= 128 * 18988) { fail++; console.log('FAIL byte outside the written patterns', i.toString(16)); break; } }
console.log(`write/read-back: ${diff} bytes changed in 1-15..1-16 copies`);
const ch = writePatterns(svd, r.pats, [null, null, null, null], true), cb = readSvd(ch);
const c1 = readPattern(cb, 126), c2 = readPattern(cb, 127);
ok(c1.chain.len === 1 && c1.chain.next === 127 && c2.chain.len === 1 && c2.chain.next === 126 && cb.chainOn, `chain written: ${JSON.stringify([c1.chain, c2.chain, cb.chainOn])}`);
ok(c1.rhythmLen === 16, 'rhythm part length = pattern length');
const cf = chainFrom(cb, 126);
ok(cf.seq.length === 2 && cf.loop === 126, `chainFrom: ${JSON.stringify(cf)}`);
const rb = arrange(song, { assign, start: 120, steps: 16, name: 'CHECK', blank: true });
const bb = readSvd(writePatterns(svd, rb.pats, [null, null, null, null], true)), endp = readPattern(bb, 122);
ok(rb.pats.length === 3 && endp.name === 'CHECK END' && endp.chain.len === 0 && endp.rhythmLen === 32 && isEmpty(endp) && readPattern(bb, 121).chain.len === 1, 'closing blank pattern');
ok(JSON.stringify(chainFrom(bb, 120)) === JSON.stringify({ seq: [{ slot: 120, times: 1 }, { slot: 121, times: 1 }, { slot: 122, times: 1 }], loop: null }), 'chain stops on the blank');
// Drums on the rhythm part: GM 35 -> 36, notes above 62 on a similar pad (70 Maracas -> 42), drumMap '' = left out.
const dsmf = writeSMF({ ppq: q, tempo: 120, name: 'd', tracks: [{ name: 'Dr', ch: 10, program: 0, events: [
  { tick: 0, dur: 10, note: 35, vel: 120 }, { tick: 4 * s16, dur: 10, note: 38, vel: 100 }, { tick: 2 * s16, dur: 10, note: 42, vel: 70 }, { tick: 6 * s16, dur: 10, note: 70, vel: 70 }] }] });
const ds = parseMidi(dsmf.buffer), drs = ds.sources.find((x) => x.notes.length);
const dr = arrange(ds, { assign: { [drs.id]: 4 }, start: 125, steps: 16, name: 'DRUMS' });
const dp = readPattern(readSvd(writePatterns(svd, dr.pats, [null, null, null, null, idx.kits[22]])), 125);
const hits = partNotes(dp.parts[4]).map((e) => `${e.step}:${e.note}:${e.vel}`).join(' ');
ok(hits === '0:36:120 2:42:70 4:38:100 6:42:70' && !dr.warn.some((w) => w.includes('drum hit')), `rhythm part: ${hits}`);
const dr2 = arrange(ds, { assign: { [drs.id]: 4 }, start: 125, steps: 16, name: 'DRUMS', drumMap: { 70: '', 38: 40 } });
const hits2 = dr2.pats[0].parts[4].flatMap((c, s) => c.map((n) => `${s}:${n.note}`)).join(' ');
ok(hits2 === '0:36 2:42 4:40' && dr2.warn.some((w) => w.includes('drum hit')), `drum map: ${hits2}`);
ok(toneLabel(idx.get(dp.parts[4].msb, dp.parts[4].lsb, dp.parts[4].pc)) === 'TR-707 Kit (Rhythm kits)', 'kit written');
const f = readPattern(svd, 0);
console.log(`1-01 rhythm: ${toneLabel(idx.get(f.parts[4].msb, f.parts[4].lsb, f.parts[4].pc))}, ${partNotes(f.parts[4]).length} hits over ${f.rhythmLen} steps`);
const tr = patternEvents(b, patternLength(b), 0);
ok(tr[0].length === 8 && tr[1].length === 4, `MIDI events ${tr.map((t) => t.length)}`);

// Patch a MIDI file into the backup.
if (a2 && a2 !== '--midi' && a3) {
  const m = parseMidi(new Uint8Array(readFileSync(a2)).buffer);
  const asg = {};
  for (const s of m.sources) if (s.notes.length && !s.isDrum && s.channel < 4) asg[s.id] = s.channel;
  const start = a4 ? slotOf(a4) : 34;
  const res = arrange(m, { assign: asg, start, steps: +(a5 || 64), name: a2.replace(/.*\//, '').replace(/\.midi?$/i, '').toUpperCase() });
  const t = [0, 1, 2, 3].map((k) => { const s = m.sources.find((x) => asg[x.id] === k); return s ? gmTone(idx, s.program) : null; });
  writeFileSync(a3, writePatterns(svd, res.pats, t));
  console.log(`wrote ${res.pats.length} patterns from ${slotName(start)} (${res.notes} notes) to ${a3}; tones: ${t.map((x) => x?.name ?? '-').join(', ')}`);
  res.warn.forEach((w) => console.log('  ' + w));
}
if (a2 === '--midi' && a3) {
  const slots = process.argv.slice(5).map(slotOf);
  let at = 0; const tracks = [0, 1, 2, 3].map((k) => ({ name: `Part ${k + 1}`, ch: k + 1, program: null, events: [] }));
  for (const sl of slots) { const p = readPattern(svd, sl), len = patternLength(p); patternEvents(p, len, at).forEach((e, k) => tracks[k].events.push(...e)); at += len * 24; }
  writeFileSync(a3, writeSMF({ ppq: 96, tempo: readPattern(svd, slots[0]).tempo, name: 'SH-4d', tracks: tracks.filter((x) => x.events.length) }));
  console.log('wrote', a3);
}
console.log(fail ? `${fail} check(s) failed` : 'all checks passed');
process.exit(fail ? 1 : 0);
