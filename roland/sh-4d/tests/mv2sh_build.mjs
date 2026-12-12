// Move2SH4d check. usage (repo root):
//   node roland/sh-4d/tests/mv2sh_build.mjs <SH4d.svd> <set.ablbundle> [out.svd] [first slot, e.g. 5-01] [steps 16|32|64] [pattern name]
// Builds the Set into a copy of the backup, reads the patterns back and checks the notes, the chain and the tones.
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { readSvd, readPattern, partNotes, writePatterns, arrange, toneIndex, sourceTone, gmKit, toneLabel, slotName, chainFrom, RHYTHM } from '../js/sh4d-core.js?v=20261213';
import { readSet, moveSong, defaultAssign, orderLabel } from '../js/mv2sh-core.js?v=20261213';

const [svdFile, setFile, out, first = '5-01', steps = '64', pname] = process.argv.slice(2);
if (!setFile) { console.log('usage: see the top of this file'); process.exit(1); }
let fail = 0;
const ok = (c, m) => { if (!c) { fail++; console.log('FAIL', m); } };
const [b, n] = first.split('-').map(Number), start = (b - 1) * 16 + n - 1;
const tones = JSON.parse(readFileSync(new URL('../data/sh4d-tones.json', import.meta.url)));
tones.gm = JSON.parse(readFileSync(new URL('../data/sh4d-gm.json', import.meta.url)));
const svd = readSvd(readFileSync(svdFile));
const idx = toneIndex(tones, svd.userNames);
const buf = readFileSync(setFile);
const set = await readSet(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length), basename(setFile));
const ms = moveSong(set);
const assign = defaultAssign(ms);
const r = arrange(ms, { assign, start, steps: +steps, name: (pname || ms.name).slice(0, 16), blank: true });   // as the page's default (Simple)
const parts = [0, 1, 2, 3, 4].map((k) => ms.sources.filter((s) => assign[s.id] === k));
const tn = parts.map((src, k) => (!src.length ? null : k === RHYTHM ? gmKit(idx, src[0].program) : sourceTone(idx, src[0])));
console.log(`== ${basename(setFile)} "${ms.name}", ${orderLabel(ms.order)} of ${ms.sceneCount}, ${ms.tempo} BPM, ${ms.timeSig.num}/${ms.timeSig.den}: ${r.pats.length} patterns from ${slotName(start)} (last blank), ${r.notes} notes`);
parts.forEach((src, k) => src.length && console.log(`   ${k === RHYTHM ? 'R' : k + 1}: ${src.map((s) => `${s.name} (${s.notes.length}, GM ${s.program + 1})`).join(', ')}${tn[k] ? ` -> ${toneLabel(tn[k])}` : ''}`));
for (const w of [...ms.warn, ...r.warn]) console.log('   warn:', w);
const routed = ms.sources.filter((s) => assign[s.id] != null).reduce((a, s) => a + s.notes.length, 0);
ok(r.notes > 0 && r.notes <= routed, `notes written ${r.notes} of ${routed}`);
const outBytes = writePatterns(svd, r.pats, tn, r.pats.length > 1);
const back = readSvd(outBytes.buffer);
let readNotes = 0;
for (const p of r.pats) { const q = readPattern(back, p.slot); readNotes += q.parts.reduce((a, pt) => a + partNotes(pt).length, 0); ok(q.parts.every((pt) => pt.len === p.length), `${slotName(p.slot)} part lengths`); }
ok(readNotes > 0, 'notes read back');
const ch = chainFrom(back, start);
ok(r.pats.length < 2 || (ch.seq.length === r.pats.length && ch.loop === null && r.pats.at(-1).blank), `chain ${ch.seq.length} patterns, stops: ${ch.loop === null}`);
tn.forEach((t, k) => { if (t) { const pt = readPattern(back, start).parts[k]; ok(pt.msb === t.msb && pt.lsb === t.lsb && pt.pc === t.pc, `part ${k + 1} tone`); } });
// Patterns outside the new range are untouched.
for (let i = 0; i < 128; i++) if (i < start || i >= start + r.pats.length) {
  const o = svd.base + i * 18988; ok(outBytes.subarray(o, o + 18988).every((x, j) => x === svd.u8[o + j]), `${slotName(i)} untouched`);
}
if (out) { writeFileSync(out, outBytes); console.log(`   wrote ${out}`); }
console.log(fail ? `${fail} FAILED` : 'all checks passed');
process.exit(fail ? 1 : 0);
