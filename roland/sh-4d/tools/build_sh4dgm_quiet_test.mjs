// SH4dGM quiet-tone test (15 Dec 2026): copies the still-quiet GM user tones of a bank (001-128) into
// spare user tones 129+ with one variant each (louder oscillator mix, open filter, drive, other PCM wave),
// plus a drive sweep, and writes quiet.json, the take list for `calibrate_sh4d.py --only quiet`.
// Each GM tone's own slot is recorded too (reference), with the same note and hold.
// usage (repo root): node roland/sh-4d/tools/build_sh4dgm_quiet_test.mjs <bank SH4d.svd> <out dir>
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { readSvd, readTone, setTone, setToneName, setPcmWave } from '../js/sh4d-core.js';
import { shTime } from '../js/sh4dgm-synth.js';
const [inp, outDir] = process.argv.slice(2);
if (!outDir) { console.error('usage: build_sh4dgm_quiet_test.mjs <bank SH4d.svd> <out dir>'); process.exit(1); }
const svd = readSvd(readFileSync(inp));
const recAt = (n) => svd.patc + 16 + n * 0x800;
// [GM, note, hold s, label, overrides]. pcm: PCM wave for OSC 1+2 (manual p.177).
const A = { osc2: 127 };
const V = [
  [7, 48, 1, 'A', A], [7, 48, 1, 'B', { ...A, ampDecay: 850 }], [7, 48, 1, 'C', { ...A, ampDecay: 850, drive: 220 }],
  [14, 48, 1, 'A', { osc1Coarse: 0, osc2Coarse: 12 }], [14, 48, 1, 'B', { osc1Coarse: 12, osc2Coarse: 12 }],
  [14, 48, 1, 'C', { osc1Coarse: 12, osc2Coarse: 12, ampDecay: 850, ampRelease: 500 }],
  [14, 48, 1, 'D', { pcm: 51, osc1Coarse: 12, osc2Coarse: 24 }],
  [93, 60, 3, 'A', { osc3: 0, osc2: 127, cutoff: 760 }], [93, 60, 3, 'B', { osc3: 0, osc2: 127, cutoff: 760, ampAttack: shTime(0.4, true) }],
  [93, 60, 3, 'C', { osc3: 0, osc2: 127, cutoff: 760, drive: 120 }],
  [101, 60, 1, 'A', { filterType: 0, cutoff: 760 }], [101, 60, 1, 'B', { cutoff: 400 }], [101, 60, 1, 'C', { filterType: 0, cutoff: 900, drive: 120 }],
  [109, 60, 1, 'A', { osc2Coarse: 12 }], [109, 60, 1, 'B', { osc2Coarse: 0, osc2Fine: 4 }], [109, 60, 1, 'C', { ampDecay: 900 }],
  [113, 60, 1, 'A', { pcm: 27 }], [113, 60, 1, 'B', { pcm: 36 }], [113, 60, 1, 'C', { pcm: 33 }],
  [116, 60, 1, 'A', { osc3: 0, osc2: 127 }], [116, 60, 1, 'B', { osc3: 0, osc2: 127, ampDecay: 330 }], [116, 60, 1, 'C', { osc3: 0, osc2: 127, drive: 150 }],
  [120, 60, 2.5, 'A', { cutoff: 1023 }], [120, 60, 2.5, 'B', { cutoff: 1023, drive: 150 }],
  [121, 60, 1, 'A', { osc1: 127 }],
  [123, 60, 2, 'A', { cutoff: 800 }], [123, 60, 2, 'B', { cutoff: 950 }], [123, 60, 2, 'C', { cutoff: 800, drive: 150 }],
  [126, 60, 2, 'A', { cutoff: 800, osc1: 127 }], [126, 60, 2, 'B', { cutoff: 800, osc1: 127, drive: 150 }], [126, 60, 2, 'C', { cutoff: 950, osc1: 127 }],
  // Drive sweep: 101 variant A (saw pair, low-pass 760) with drive 0 ... 255.
  ...[0, 64, 128, 192, 255].map((d) => [101, 60, 1, `D${d}`, { filterType: 0, cutoff: 760, drive: d }]),
];
const takes = [];
for (const gm of [...new Set(V.map((v) => v[0]))]) {
  const v = V.find((x) => x[0] === gm);
  takes.push({ slot: gm, gm, label: 'ref', note: v[1], hold: v[2] });
}
V.forEach(([gm, note, hold, label, set], i) => {
  const n = 128 + i;
  svd.u8.copyWithin(recAt(n), recAt(gm - 1), recAt(gm - 1) + 0x800);
  for (const [k, val] of Object.entries(set)) {
    if (k === 'pcm') { setPcmWave(svd, n, 0, val); setPcmWave(svd, n, 1, val); } else setTone(svd, n, k, val);
  }
  setToneName(svd, n, `Q${String(gm).padStart(3, '0')}${label} ${readTone(svd, gm - 1).name.slice(4)}`.slice(0, 16));
  takes.push({ slot: n + 1, gm, label, note, hold, set });
});
mkdirSync(outDir, { recursive: true });
writeFileSync(`${outDir}/SH4d.svd`, svd.u8);
writeFileSync(`${outDir}/quiet.json`, JSON.stringify({ takes }, null, 1));
console.log(`${V.length} variants in user tones 129-${128 + V.length}, ${takes.length} takes -> ${outDir}`);
