// SH4dGM Cross FM test (15 Dec 2026): FM versions of brass and slap bass in spare user tones 165+, two
// variants each, for Ian to audition; writes fmtest.json (take list for calibrate_sh4d.py --only quiet,
// copy it over quiet.json) to measure their levels.
// usage (repo root): node roland/sh-4d/tools/build_sh4dgm_fm_test.mjs <bank SH4d.svd> <out dir>
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { readSvd, setTone, setToneName, setTime, setCrossFm, setOscWave, setMfx } from '../js/sh4d-core.js';
import { shTime, shCut } from '../js/sh4dgm-synth.js';
const [inp, outDir] = process.argv.slice(2);
if (!outDir) { console.error('usage: build_sh4dgm_fm_test.mjs <bank SH4d.svd> <out dir>'); process.exit(1); }
const svd = readSvd(readFileSync(inp));
const init = JSON.parse(readFileSync(new URL('../data/sh4d-init-tones.json', import.meta.url)));
const CF = Buffer.from(init.crossfm, 'base64');
const recAt = (n) => svd.patc + 16 + n * 0x800;
// [GM, label, name, note, fm, amp {a, d, s, r} (s 0-1023), extra fields]. Ratio 0 = 1:1 (saw-like spectrum).
const brass = (depth, atk, sus) => ({ ratio: 0, depth, atk: shTime(atk, true), dcy: shTime(0.4), sus });
const V = [
  [58, 'A', 'Trombone', 48, brass(28, 0.08, 320), { a: 0.05, d: 1, s: 1023, r: 0.15 }, { cutoff: shCut(2500), octave: 0 }],
  [58, 'B', 'Trombone', 48, brass(36, 0.12, 260), { a: 0.07, d: 1, s: 1023, r: 0.18 }, { cutoff: shCut(1800), octave: 0 }],
  [62, 'A', 'Brass Sect', 60, brass(30, 0.06, 350), { a: 0.04, d: 1, s: 1023, r: 0.2 }, { cutoff: shCut(4000) }],
  [62, 'B', 'Brass Sect', 60, brass(40, 0.1, 300), { a: 0.05, d: 1, s: 1023, r: 0.25 }, { cutoff: shCut(3000), chorus: 1 }],
  [63, 'A', 'Synth Brs1', 60, brass(34, 0.04, 380), { a: 0.02, d: 1, s: 1023, r: 0.2 }, { cutoff: shCut(6000), juno: 1 }],
  [63, 'B', 'Synth Brs1', 60, { ratio: 12, depth: 30, atk: shTime(0.05, true), dcy: shTime(0.5), sus: 300 }, { a: 0.02, d: 1, s: 1023, r: 0.2 }, { cutoff: shCut(5000), juno: 1 }],
  [64, 'A', 'Synth Brs2', 60, brass(26, 0.15, 400), { a: 0.08, d: 1, s: 1023, r: 0.3 }, { cutoff: shCut(3000), juno: 1 }],
  [64, 'B', 'Synth Brs2', 60, { ratio: 0, depth: 32, atk: shTime(0.2, true), dcy: shTime(0.8), sus: 350 }, { a: 0.1, d: 1, s: 1023, r: 0.35 }, { cutoff: shCut(2500), juno: 1 }],
  // Slap: fast, deep mod envelope (the pop), then a plain sine body.
  [37, 'A', 'Slap Bs 1', 36, { ratio: 0, depth: 45, atk: 0, dcy: shTime(0.12), sus: 40 }, { a: 0, d: 1.2, s: 250, r: 0.12 }, { cutoff: 1023 }],
  [37, 'B', 'Slap Bs 1', 36, { ratio: 12, depth: 40, atk: 0, dcy: shTime(0.08), sus: 20 }, { a: 0, d: 1, s: 300, r: 0.12 }, { cutoff: 1023 }],
  [38, 'A', 'Slap Bs 2', 36, { ratio: 0, depth: 55, atk: 0, dcy: shTime(0.15), sus: 70 }, { a: 0, d: 1, s: 300, r: 0.12 }, { cutoff: 1023 }],
  [38, 'B', 'Slap Bs 2', 36, { ratio: 12, depth: 50, atk: 0, dcy: shTime(0.1), sus: 50 }, { a: 0, d: 0.9, s: 280, r: 0.12 }, { cutoff: 1023, sqrMod: 1 }],
];
const takes = [];
V.forEach(([gm, label, name, note, fm, amp, x], i) => {
  const n = 164 + i;
  svd.u8.set(CF, recAt(n));
  setToneName(svd, n, `F${String(gm).padStart(3, '0')}${label} ${name}`.slice(0, 16));
  setCrossFm(svd, n, fm);
  setTime(svd, n, 'ampAttack', amp.a ? shTime(amp.a, true) : 0); setTime(svd, n, 'ampDecay', shTime(amp.d));
  setTone(svd, n, 'ampSustain', amp.s); setTime(svd, n, 'ampRelease', shTime(amp.r));
  setTone(svd, n, 'cutoff', x.cutoff); setTone(svd, n, 'octave', x.octave ?? 0);
  setTone(svd, n, 'cutoffVelo', 25); setTone(svd, n, 'level', 100); setTone(svd, n, 'poly', 1);
  if (x.sqrMod) setOscWave(svd, n, 1, 2);
  if (x.juno) setMfx(svd, n, 87, [0, 10, 50, 127]);
  if (x.chorus) setMfx(svd, n, 23, [2, 6, 20, 0, 10, 18, 20, 90, 15, 15, 30, 127]);
  takes.push({ slot: n + 1, gm, label, note, hold: 1.5, fm, amp, x });
});
mkdirSync(outDir, { recursive: true });
writeFileSync(`${outDir}/SH4d.svd`, svd.u8);
writeFileSync(`${outDir}/fmtest.json`, JSON.stringify({ takes }, null, 1));
console.log(`${V.length} FM test tones in user tones 165-${164 + V.length}`);
