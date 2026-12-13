// SH4dDECK core checks: chain groups, mixer read/write round trip, octave shift.
// usage (repo root): node roland/sh-4d/tests/sh4ddeck_check.mjs <SH4d.svd>
import { readFileSync } from 'node:fs';
import { readSvd, readPattern, readMix, setMix, transposePart, patternGroups, partNotes, slotName } from '../js/sh4d-core.js';

const file = process.argv[2];
if (!file) { console.log('usage: node roland/sh-4d/tests/sh4ddeck_check.mjs <SH4d.svd>'); process.exit(1); }
let fail = 0;
const ok = (c, m) => { if (!c) { fail++; console.log('FAIL', m); } };
const svd = readSvd(readFileSync(file));
// Optional 2nd file: Ian's backup-5 (4-01 edited on the SH-4d from convert-test-0.2).
if (process.argv[3]) {
  const b5 = readMix(readSvd(readFileSync(process.argv[3])), 48).parts;
  ok(b5[0].mix === 40 && b5[0].level === 60 && b5[0].pan === -20 && b5[1].mute === 1 && b5[2].rev === 33 && b5[3].cho === 55 && b5[3].dly === 77, 'backup-5 values read as set on the SH-4d');
}
const orig = svd.u8.slice();
const groups = patternGroups(svd);
for (const g of groups.filter((g) => g.chain)) console.log('chain', g.slots.map(slotName).join(' '));
const g = groups.find((x) => x.chain);
ok(g && g.slots.length > 1, 'a chain is found');
const s = g.slots[0], m0 = readMix(svd, s);
ok(m0.parts.length === 5 && m0.level >= 0, 'mixer read');
setMix(svd, s, 0, 'mix', 40); setMix(svd, s, 0, 'level', 60); setMix(svd, s, 0, 'pan', -20); setMix(svd, s, 1, 'mute', 1);
setMix(svd, s, 2, 'rev', 33); setMix(svd, s, 3, 'cho', 55); setMix(svd, s, 3, 'dly', 77); setMix(svd, s, 0, 'patLevel', 90);
setMix(svd, s, 0, 'tone', { msb: 88, lsb: 64, pc: 5 });
const m1 = readMix(svd, s);
ok(m1.parts[0].mix === 40 && m1.parts[0].level === 60 && m1.parts[0].pan === -20 && m1.parts[1].mute === 1 && m1.parts[2].rev === 33 && m1.parts[3].cho === 55 && m1.parts[3].dly === 77 && m1.level === 90, 'mixer round trip');
ok(m1.parts[0].pc === 5 && m1.parts[0].lsb === 64, 'tone write');
let diff = 0; for (let i = 0; i < orig.length; i++) if (orig[i] !== svd.u8[i]) diff++;
ok(diff <= 10, `only the edited bytes change (${diff})`);
const before = partNotes(readPattern(svd, s).parts[0]).map((e) => e.note);
if (before.length) {
  ok(transposePart(svd, s, 0, 12), 'octave up');
  const after = partNotes(readPattern(svd, s).parts[0]).map((e) => e.note);
  ok(after.every((n, i) => n === before[i] + 12), 'notes moved up an octave');
}
console.log(fail ? `${fail} check(s) failed` : 'all SH4dDECK checks passed');
process.exit(fail ? 1 : 0);
