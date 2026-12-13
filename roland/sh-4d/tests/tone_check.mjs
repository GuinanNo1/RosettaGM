// User tone (PATc) checks against Ian's backup-6-tones (14 Dec 2026: user tone 001 = INIT TONE,
// 002-027 = one change each, list in docs/sh4d-file-format.md "User tones").
// usage (repo root): node roland/sh-4d/tests/tone_check.mjs <backup-6-tones.SVD> [out/SH4d.svd]
// With an output path it also writes the hardware test tones 028-031 (see the format doc).
import { readFileSync, writeFileSync } from 'node:fs';
import { readSvd, readTone, setTone, setToneName, copyTone, TONE_FIELDS } from '../js/sh4d-core.js';

const [file, out] = process.argv.slice(2);
if (!file) { console.log('usage: node roland/sh-4d/tests/tone_check.mjs <backup-6-tones.SVD> [out/SH4d.svd]'); process.exit(1); }
let fail = 0;
const ok = (c, m) => { if (!c) { fail++; console.log('FAIL', m); } };
const svd = readSvd(readFileSync(file));
const t = (n) => readTone(svd, n - 1);
const init = t(1);
ok(init.model === 16 && init.level === 100 && init.octave === 0 && init.poly === 1 && init.cutoff === 1023 && init.res === 0, 'INIT reference');
const expect = [[2, 'level', 64], [3, 'octave', 1], [4, 'poly', 0], [5, 'porta', 1], [6, 'cutoff', 0], [7, 'res', 1023], [8, 'filterType', 1],
  [9, 'filterEnv', 63], [10, 'filterAttack', 1023], [11, 'ampAttack', 1023], [12, 'ampDecay', 0], [13, 'ampSustain', 0], [14, 'ampRelease', 1023],
  [15, 'lfoPitch', 100], [16, 'osc2', 127]];
for (const [n, k, v] of expect) ok(t(n)[k] === v && init[k] !== v, `tone ${n} ${k} = ${v} (read ${t(n)[k]})`);
const models = ['SH-3d', 'Sync', 'SH-101d', 'JUNO-106', 'Cross FM', 'Ring', 'Wavetable', 'Drawing', 'PCM', 'Step', 'Harmonic'];
models.forEach((m, i) => ok(t(17 + i).modelName === m, `tone ${17 + i} model ${m} (read ${t(17 + i).modelName})`));
// Write round trip: each field on a copy of INIT matches what the SH-4d saved (panel + engine copies).
const orig = svd.u8.slice();
for (const [n, k, v] of expect.filter(([n]) => ![5, 4, 16].includes(n))) {
  copyTone(svd, 0, 27); setTone(svd, 27, k, v);
  const a = svd.u8.subarray(svd.patc + 16 + 27 * 0x800, svd.patc + 16 + 28 * 0x800), b = svd.u8.subarray(svd.patc + 16 + (n - 1) * 0x800, svd.patc + 16 + n * 0x800);
  let d = 0; for (let i = 0x20; i < 0x800; i++) if (a[i] !== b[i]) d++;   // names differ
  ok(d === 0, `writing ${k} = ${v} reproduces tone ${n} (${d} bytes differ)`);
}
svd.u8.set(orig);
if (out) {
  // 028-030: which layer does the SH-4d use? Same INIT tone, cutoff 200 in the engine, the panel, both.
  const cut = [['RGM CUT ENGINE', 'engine'], ['RGM CUT PANEL', 'panel'], ['RGM CUT BOTH', 'both']];
  cut.forEach(([name, layer], i) => { copyTone(svd, 0, 27 + i); setToneName(svd, 27 + i, name); setTone(svd, 27 + i, 'cutoff', 200, layer); });
  // 031: Ian's JUNO-106 test tone (020) with several fields changed.
  copyTone(svd, 19, 30); setToneName(svd, 30, 'RGM JUNO TEST');
  for (const [k, v] of Object.entries({ cutoff: 400, res: 500, octave: -1, level: 90, ampRelease: 700, poly: 0 })) setTone(svd, 30, k, v);
  let d = 0; for (let i = 0; i < orig.length; i++) if (orig[i] !== svd.u8[i]) d++;
  console.log(`wrote ${out}: ${d} bytes changed`, [28, 29, 30, 31].map((n) => `${n} ${t(n).name}`).join(', '));
  writeFileSync(out, svd.u8);
}
console.log(fail ? `${fail} check(s) failed` : `all tone checks passed (${Object.keys(TONE_FIELDS).length} fields)`);
process.exit(fail ? 1 : 0);
