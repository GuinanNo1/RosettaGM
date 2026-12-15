// SH4dGM tone bank 0.2 (0.2: tone MFX, porta time, PCM organs/bells/pad, cutoff velocity): writes all 128 GM user tones (001-128) into a copy of an SH-4d backup.
// Each tone is a TracksGM patch (novation/circuit/tracksgm/tracksgm_patches.json) translated onto INIT
// (data/sh4d-init-tones.json) by js/sh4dgm-synth.js; pianos, EPs and mallets use PCM model waves.
// String ensembles use the hand-tuned variants Ian liked in synth test 9 (064 SSaw, 065 PWM).
// usage (repo root): node roland/sh-4d/tools/build_sh4dgm_tones.mjs <backup.SVD> <out/SH4d.svd>
import { readFileSync, writeFileSync } from 'node:fs';
import { readSvd, readTone, setTone, setOscWave, setMfx } from '../js/sh4d-core.js';
import { translate, writeSynth } from '../js/sh4dgm-synth.js';
const [inp, out] = process.argv.slice(2);
if (!out) { console.error('usage: build_sh4dgm_tones.mjs <backup.SVD> <out/SH4d.svd>'); process.exit(1); }
const svd = readSvd(readFileSync(inp));
const here = (p) => new URL(p, import.meta.url);
const tg = JSON.parse(readFileSync(here('../../../novation/circuit/tracksgm/tracksgm_patches.json'))).patches;
const init = JSON.parse(readFileSync(here('../data/sh4d-init-tones.json')));
const INIT = { sh4d: Buffer.from(init.sh4d, 'base64'), pcm: Buffer.from(init.pcm, 'base64') };
// GM program (1-based) -> [PCM wave (manual p.177), keepEnv]. keepEnv: the patch's own envelope (mallets,
// bells, organs, pads); otherwise a piano-style decay.
const PCM = { 1: [45], 2: [45], 3: [44], 4: [45], 5: [47], 6: [46], 9: [53, 1], 10: [52, 1], 11: [34, 1],
  12: [51, 1], 13: [51, 1], 14: [50, 1], 15: [33, 1], 17: [29, 1], 18: [30, 1], 19: [31, 1], 20: [32, 1],
  21: [28, 1], 90: [43, 1], 99: [36, 1], 109: [49, 1], 113: [35, 1] };
// Tone MFX per program (backup-9 defaults; JUNO Chorus noise 10, balance D50:50W = Ian's taste).
const CHORUS = [2, 6, 20, 0, 10, 18, 20, 90, 15, 15, 30, 127];
const FX = { chorus: [23, CHORUS], juno: [87, [0, 10, 50, 127]], rotary: [21, [0, 40, 160, 10, 127, 40, 160, 10, 127, 127, 127]],
  drive: [29, [127, 50, 1, 0, 15, 15, 64, 50]] };
const FXFOR = (gm) => ([5, 6, 51, 52, 63, 64, 91, 95].includes(gm) ? 'juno' : [17, 18, 19].includes(gm) ? 'rotary'
  : [30, 31].includes(gm) ? 'drive' : (gm >= 49 && gm <= 50) || (gm >= 89 && gm <= 96) || gm === 53 || gm === 54 ? 'chorus' : null);
const STR = { ssaw: [[10, 1, 1], { osc1: 120, osc2: 70, osc3: 0, osc2Coarse: 12, osc2Fine: 4, osc1Fat: 30, cutoff: 820 }],
  pwm: [[2, 1, 2], { osc1: 110, osc2: 100, osc3: 90, osc1Pwm: 40, osc3Pwm: 40, osc2Fine: 6, osc3Fine: -6, cutoff: 800 }] };
const STRINGS = { 49: 'ssaw', 50: 'pwm', 51: 'ssaw', 52: 'pwm' };
const recAt = (n) => svd.patc + 16 + n * 0x800;
const edits = JSON.parse(readFileSync(here('../data/sh4dgm-tone-edits.json'))).tones;   // Ian's hand edits win
for (let gm = 1; gm <= 128; gm++) {
  const n = gm - 1, [wave, keepEnv] = PCM[gm] || [0];
  svd.u8.set(wave ? INIT.pcm : INIT.sh4d, recAt(n));
  const b = Uint8Array.from(Buffer.from(tg[n].data, 'hex'));
  const name = `${String(gm).padStart(3, '0')} ${tg[n].name.trim()}`.slice(0, 16);
  writeSynth(svd, n, name, translate(b, { pcmWave: wave, keepEnv: !!keepEnv }));
  if (STRINGS[gm]) { const [waves, set] = STR[STRINGS[gm]]; waves.forEach((w, k) => setOscWave(svd, n, k, w)); for (const [k, v] of Object.entries(set)) setTone(svd, n, k, v); }
  const fx = FXFOR(gm); if (fx) setMfx(svd, n, ...FX[fx]);
  if (edits[gm]) svd.u8.set(Buffer.from(edits[gm], 'base64'), recAt(n));
  const r = readTone(svd, n);
  console.log(r.name.padEnd(16), r.modelName.padEnd(6), wave ? `PCM ${wave}` : '', STRINGS[gm] || '', edits[gm] ? 'EDITED' : fx || '', r.porta ? `porta ${r.portaTime}` : '');
}
writeFileSync(out, svd.u8);
console.log(`wrote ${out}`);
