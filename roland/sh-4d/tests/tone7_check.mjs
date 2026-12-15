// backup-7-osc (14 Dec 2026): user tone 001 = INIT, 025 = PCM INIT, 028-047 one change each
// (docs/sh4d-file-format.md "User tones"). Rebuilds each from INIT with setTone and compares.
// usage (repo root): node roland/sh-4d/tests/tone7_check.mjs <backup-7-osc.SVD> [backup-8-waves.SVD]
import { readFileSync } from 'node:fs';
import { readSvd, setTone, setPcmWave, copyTone } from '../js/sh4d-core.js';
const svd = readSvd(readFileSync(process.argv[2]));
const R = (n) => svd.u8.subarray(svd.patc + 16 + n * 0x800, svd.patc + 16 + (n + 1) * 0x800);
let fail = 0;
const cases = [[30, 'osc1Coarse', 12], [32, 'osc1Pw', 63], [33, 'osc1Pwm', 63], [34, 'osc1Fat', 63], [35, 'osc3', 127],
  [37, 'filterSustain', 0], [38, 'filterRelease', 1023], [39, 'filterKybd', 200], [40, 'hpf', 1023], [41, 'drive', 255], [44, 'lfoFade', 1023]];
for (const [slot, f, v] of cases) {
  copyTone(svd, 0, 255); setTone(svd, 255, f, v);
  let d = 0; const a = R(255), b = R(slot - 1); for (let i = 0x20; i < 0x800; i++) if (a[i] !== b[i]) d++;
  if (d) { fail++; console.log('FAIL', slot, f, d); }
}
for (const [slot, w] of [[45, 2], [46, 10]]) {
  copyTone(svd, 24, 255); setPcmWave(svd, 255, 0, w);
  let d = 0; const a = R(255), b = R(slot - 1); for (let i = 0x20; i < 0x800; i++) if (a[i] !== b[i]) d++;
  if (d) { fail++; console.log('FAIL pcm', slot, d); }
}
console.log(fail ? `${fail} failed` : 'all backup-7 checks passed');
if (fail) process.exit(1);
// Optional 2nd file: backup-8-waves (048-055 = OSC 1 wave 3-10).
if (process.argv[3]) {
  const { setOscWave } = await import('../js/sh4d-core.js');
  const s8 = readSvd(readFileSync(process.argv[3]));
  const R8 = (n) => s8.u8.subarray(s8.patc + 16 + n * 0x800, s8.patc + 16 + (n + 1) * 0x800);
  let bad = 0;
  for (let w = 3; w <= 10; w++) {
    copyTone(s8, 0, 255); setOscWave(s8, 255, 0, w);
    const a = R8(255), b = R8(44 + w); for (let i = 0x20; i < 0x800; i++) if (a[i] !== b[i]) { bad++; break; }
  }
  console.log(bad ? `FAIL ${bad} wave(s)` : 'backup-8 waves match');
  if (bad) process.exit(1);
}
