// Circuit2SH4d check. usage (repo root):
//   node roland/sh-4d/tests/c2sh_build.mjs <SH4d.svd> <pack[@project]> [out.svd] [first slot, e.g. 4-01] [steps 16|32|64]
// Builds every project (or one) into a copy of the backup, reads the patterns back and checks that
// every routed Circuit note in range was written (or reported), the chain and the tones.
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { loadPack } from '../../../novation/circuit/js/pack.js';
import { readSvd, readPattern, partNotes, writePatterns, arrange, toneIndex, sourceTone, gmKit, toneLabel, slotName, chainFrom, RHYTHM } from '../js/sh4d-core.js?v=20261213';
import { circuitSong, circuitSamples, defaultAssign, orderLabel } from '../js/c2sh-core.js?v=20261213';

const [svdFile, packArg, out, first = '4-01', steps = '64'] = process.argv.slice(2);
if (!packArg) { console.log('usage: see the top of this file'); process.exit(1); }
let fail = 0;
const ok = (c, m) => { if (!c) { fail++; console.log('FAIL', m); } };
const [b, n] = first.split('-').map(Number), start = (b - 1) * 16 + n - 1;
const tones = JSON.parse(readFileSync(new URL('../data/sh4d-tones.json', import.meta.url)));
tones.gm = JSON.parse(readFileSync(new URL('../data/sh4d-gm.json', import.meta.url)));
const svd = readSvd(readFileSync(svdFile));
const idx = toneIndex(tones, svd.userNames);
const [file, proj] = packArg.split('@');
const buf = readFileSync(file);
const pack = await loadPack(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length), basename(file));
const sampleInfo = await circuitSamples(pack);
let wrote = false;
for (const entry of pack.projects) {
  if (entry.empty || entry.error || (proj && entry.slot + 1 !== +proj)) continue;
  const cs = circuitSong(pack, entry, { sampleInfo });
  const assign = defaultAssign(cs);
  const r = arrange(cs, { assign, start, steps: +steps, name: cs.name.slice(0, 16), blank: true });   // as the page's default (Simple)
  const parts = [0, 1, 2, 3, 4].map((k) => cs.sources.filter((s) => assign[s.id] === k));
  const tn = parts.map((src, k) => (!src.length ? null : k === RHYTHM ? gmKit(idx, 0) : sourceTone(idx, src[0])));   // as the page (SH4dGM)
  console.log(`== ${basename(file)} P${entry.slot + 1} "${cs.name}" ${pack.product}, ${orderLabel(cs.order)}, ${cs.tempo} BPM: ${r.pats.length} patterns from ${slotName(start)} (last blank), ${r.notes} notes`);
  parts.forEach((src, k) => src.length && console.log(`   ${k === RHYTHM ? 'R' : k + 1}: ${src.map((s) => `${s.name} (${s.notes.length})`).join(', ')}${tn[k] ? ` -> ${toneLabel(tn[k])}` : ''}`));
  for (const w of [...cs.warn, ...r.warn]) console.log('   warn:', w);
  // Every routed note that lands in a pattern: at most one per (part, step, pitch) once written.
  const routed = cs.sources.filter((s) => assign[s.id] != null).reduce((a, s) => a + s.notes.length, 0);
  ok(r.notes > 0 && r.notes <= routed, `notes written ${r.notes} of ${routed}`);
  const outBytes = writePatterns(svd, r.pats, tn, r.pats.length > 1);
  const back = readSvd(outBytes.buffer);
  let readNotes = 0;
  for (const p of r.pats) { const q = readPattern(back, p.slot); readNotes += q.parts.reduce((a, pt) => a + partNotes(pt).length, 0); ok(q.parts.every((pt) => pt.len === p.length), `${slotName(p.slot)} part lengths`); }
  ok(readNotes > 0, 'notes read back');
  const ch = chainFrom(back, start);
  ok(r.pats.length < 2 || (ch.seq.length === r.pats.length && ch.loop === null && r.pats.at(-1).blank), `chain ${ch.seq.length} patterns, stops: ${ch.loop === null}`);
  tn.forEach((t, k) => { if (t) { const pt = readPattern(back, start).parts[k]; ok(pt.msb === t.msb && pt.lsb === t.lsb && pt.pc === t.pc, `part ${k + 1} tone`); } });
  if (out && !wrote) { writeFileSync(out, outBytes); wrote = true; console.log(`   wrote ${out}`); }
}
console.log(fail ? `${fail} FAILED` : 'all checks passed');
process.exit(fail ? 1 : 0);
