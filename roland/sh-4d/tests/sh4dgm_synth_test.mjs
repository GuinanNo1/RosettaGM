// Builds SH4dGM synth test tones from TracksGM patches into a copy of a backup that holds INIT tones
// (Ian's backup-8: 001 = SH-4d INIT, 025 = PCM INIT). Writes user tones 058-063.
// usage (repo root): node roland/sh-4d/tests/sh4dgm_synth_test.mjs <backup.SVD> <out/SH4d.svd>
import { readFileSync, writeFileSync } from 'node:fs';
import { readSvd, readTone, copyTone } from '../js/sh4d-core.js';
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
writeFileSync(out, svd.u8);
