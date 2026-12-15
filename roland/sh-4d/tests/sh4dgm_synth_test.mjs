// Builds SH4dGM synth test tones from TracksGM patches into a copy of a backup that holds INIT tones
// (Ian's backup-8: 001 = SH-4d INIT, 025 = PCM INIT). Writes user tones 058-063.
// usage (repo root): node roland/sh-4d/tests/sh4dgm_synth_test.mjs <backup.SVD> <out/SH4d.svd>
import { readFileSync, writeFileSync } from 'node:fs';
import { readSvd, readTone, copyTone, setTone, setOscWave } from '../js/sh4d-core.js';
import { translate, writeSynth } from '../js/sh4dgm-synth.js';
const [inp, out] = process.argv.slice(2);
const svd = readSvd(readFileSync(inp));
const tg = JSON.parse(readFileSync(new URL('../../../novation/circuit/tracksgm/tracksgm_patches.json', import.meta.url))).patches;
const bytes = (p) => Uint8Array.from(Buffer.from(tg[p - 1].data, 'hex'));
const tests = [[58, 1, 'GM001 Piano PCM', 44], [59, 49, 'GM049 Strings', 0], [60, 74, 'GM074 Flute', 0], [61, 39, 'GM039 SynBass1', 0], [62, 1, 'GM001 Piano C', 45], [63, 5, 'GM005 Wurly', 47]];
for (const [slot, prog, name, pcm] of tests) {
  copyTone(svd, pcm ? 24 : 0, slot - 1);
  const t = translate(bytes(prog), { pcmWave: pcm });
  writeSynth(svd, slot - 1, name, t);
  const r = readTone(svd, slot - 1);
  console.log(slot, r.name, r.modelName, t.waves.join('/') || `PCM ${pcm}`, `cut ${r.cutoff} res ${r.res} A${r.ampAttack} D${r.ampDecay} S${r.ampSustain} R${r.ampRelease} oct ${r.octave} poly ${r.poly}`);
}
// String ensemble variants (Ian, test 2: strings thin; use the extra oscillators, detune nearer).
const strings = [
  [59, 'GM049 Str 3Saw', [[1, 1, 1], { osc1: 110, osc2: 110, osc3: 110, osc1Fine: -8, osc2Fine: 0, osc3Fine: 8, osc1Fat: 20, osc2Fat: 20, osc3Fat: 20, cutoff: 850 }]],
  [64, 'GM049 Str SSaw', [[10, 1, 1], { osc1: 120, osc2: 70, osc3: 0, osc2Coarse: 12, osc2Fine: 4, osc1Fat: 30, cutoff: 820 }]],
  [65, 'GM049 Str PWM', [[2, 1, 2], { osc1: 110, osc2: 100, osc3: 90, osc1Pwm: 40, osc3Pwm: 40, osc2Fine: 6, osc3Fine: -6, cutoff: 800 }]],
];
for (const [slot, name, [waves, set]] of strings) {
  copyTone(svd, 0, slot - 1);
  writeSynth(svd, slot - 1, name, translate(bytes(49)));
  waves.forEach((w, k) => setOscWave(svd, slot - 1, k, w));
  for (const [k, v] of Object.entries(set)) setTone(svd, slot - 1, k, v);
  console.log(slot, name);
}
// Brighter bass variant (Ian, test 5: 061 muffled).
copyTone(svd, 0, 65); writeSynth(svd, 65, 'GM039 SynBass1 B', translate(bytes(39)));
setTone(svd, 65, 'cutoff', 820); setTone(svd, 65, 'filterKybd', 0); console.log(66, 'GM039 SynBass1 B');
writeFileSync(out, svd.u8);
