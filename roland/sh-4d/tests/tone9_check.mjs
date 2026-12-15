// Checks the backup-9 decode (tone MFX, porta time, bend, cutoff velocity, LFO Rate Sync, PCM waves)
// by rebuilding Ian's one-change user tones 202-218 from INIT 201.
// usage (repo root): node roland/sh-4d/tests/tone9_check.mjs <backup-9-fx.SVD>
import { readFileSync } from 'node:fs';
import { readSvd, copyTone, setTone, setMfx, setPcmWave } from '../js/sh4d-core.js';
const svd = readSvd(readFileSync(process.argv[2]));
const rec = (n) => svd.u8.subarray(svd.patc + 16 + (n - 1) * 0x800, svd.patc + 16 + n * 0x800);
const CHORUS = [2, 6, 20, 0, 10, 18, 20, 90, 15, 15, 50, 127];
const cases = {
  202: (n) => setTone(svd, n, 'mfxSwitch', 0),
  203: (n) => setMfx(svd, n, 23, CHORUS),
  204: (n) => setMfx(svd, n, 23, CHORUS.map((v, i) => (i === 6 ? 127 : v))),
  208: (n) => setMfx(svd, n, 37, [0, 600, 12, 0, 600, 12, 0, 0, 0, 59, 17, 15, 15, 10, 127]),
  209: (n) => setMfx(svd, n, 21, [0, 40, 160, 10, 127, 40, 160, 10, 127, 127, 127]),
  210: (n) => setMfx(svd, n, 29, [127, 50, 1, 0, 15, 15, 64, 50]),
  211: (n) => setTone(svd, n, 'porta', 1),
  212: (n) => { setTone(svd, n, 'porta', 1); setTone(svd, n, 'portaTime', 200); },
  213: (n) => setTone(svd, n, 'lfoSync', 0),
  215: (n) => setTone(svd, n, 'cutoffVelo', 50),
  216: (n) => setTone(svd, n, 'bendUp', 5),
};
let bad = 0;
for (const [slot, fn] of Object.entries(cases)) {
  copyTone(svd, 200, 249); fn(249);
  const a = rec(250), b = rec(+slot); const d = [];
  for (let i = 0x20; i < 0x800; i++) if (a[i] !== b[i]) d.push(i.toString(16));
  console.log(slot, d.length ? `DIFF ${d.join(' ')}` : 'ok'); bad += d.length > 0;
}
// PCM waves 29 (Organ 1) and 27 (FM Bell): stored as the wave number.
for (const [slot, w] of [[217, 29], [218, 27]]) { const r = rec(slot); const ok = r[0xf2] === w; console.log(slot, ok ? 'ok' : 'DIFF'); bad += !ok; }
console.log(bad ? `${bad} check(s) failed` : 'all backup-9 checks passed');
