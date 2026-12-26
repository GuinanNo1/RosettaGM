// The Circuit Tracks phaser (js/pw/phaser-worklet.js) against its formula, at several sample rates.
// node novation/circuit/tests/phaser_check.mjs
import { PhaserCore, phaserCoef } from '../js/pw/phaser-worklet.js';

let fails = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) fails++; };
const db = (x) => 20 * Math.log10(x);
// The laws of js/pw/engine.js phaserShape / phaserLfoHz (Web Audio code around them, so read from the source).
const { phaserShape, phaserLfoHz } = await import('../js/pw/engine.js');

// Run in blocks of 128, as a worklet does.
function run(rate, params, x) {
  const core = new PhaserCore(rate), L = new Float32Array(x.length), R = new Float32Array(x.length);
  for (let i = 0; i < x.length; i += 128) core.process(x.subarray(i, i + 128), [L.subarray(i, i + 128), R.subarray(i, i + 128)], params);
  return [L, R];
}
const impulse = (n) => { const x = new Float32Array(n); x[0] = 1; return x; };
function gainAt(h, hz, rate) {
  let re = 0, im = 0;
  h.forEach((v, i) => { const w = 2 * Math.PI * hz * i / rate; re += v * Math.cos(w); im -= v * Math.sin(w); });
  return Math.hypot(re, im);
}
// |1 + wet A / (1 - fb A)|, A = z^-1 ((z^-1 - a) / (1 - a z^-1))^6: all of it has |A| = 1, so only its angle is needed.
function formula(p, wet, fb, hz, rate = 48000) {
  const w = 2 * Math.PI * hz / rate, a = phaserCoef(p, rate);
  const one = Math.atan2(-Math.sin(w), Math.cos(w) - a) - Math.atan2(a * Math.sin(w), 1 - a * Math.cos(w));
  const t = 6 * one - w, c = Math.cos(t), s = Math.sin(t), dr = 1 - fb * c, di = -fb * s, d = dr * dr + di * di;
  return Math.hypot(1 + wet * (c * dr + s * di) / d, wet * (s * dr - c * di) / d);
}
const HZ = [60, 150, 400, 900, 1700, 3000, 5000, 7000, 10000];

let worst = 0;
for (const [level, delay, feedback] of [[64, 64, 64], [127, 20, 74], [93, 110, 110], [100, 64, 0]]) {
  const p = phaserShape(level, 0, delay, feedback, 0), [L] = run(48000, p, impulse(16384));
  for (const hz of HZ) worst = Math.max(worst, Math.abs(db(gainAt(L, hz, 48000) / formula(p.offset, p.wet, p.feedback, hz))));
}
check(worst < 0.02, `standing still it follows the formula (worst ${worst.toFixed(4)} dB)`);

// The FM-1 firmware runs at 44.1 kHz with its own fit: 0.5897 - 1.0196 p - 0.4694 p^2.
let off = 0;
for (let p = -0.5; p <= 0.5; p += 0.05) off = Math.max(off, Math.abs(phaserCoef(p, 44100) - (0.5897 - 1.0196 * p - 0.4694 * p * p)));
check(off < 0.01, `at 44.1 kHz the coefficients are the FM-1 firmware's (worst ${off.toFixed(4)})`);

for (const rate of [44100, 96000]) {
  let sum = 0, n = 0;
  for (const pos of [-0.3, 0, 0.25]) for (const hz of HZ.filter((f) => f <= 5000)) {
    const [L] = run(rate, { rate: 0, wet: 0.7, feedback: 0, offset: pos, swing: 0 }, impulse(rate / 3 | 0));
    sum += (db(gainAt(L, hz, rate)) - db(formula(pos, 0.7, 0, hz))) ** 2; n++;
  }
  const rms = Math.sqrt(sum / n);
  check(rms < 0.6, `${rate} Hz sounds as 48 kHz does up to 5 kHz (rms ${rms.toFixed(2)} dB)`);
}

check(Math.abs(phaserLfoHz(82) - 2.136) < 0.01 && phaserLfoHz(0) === 0, 'Rate 82 is 2.14 Hz, Rate 0 stands still');

// Left and right swept against each other, for the longest and strongest settings, without running away.
const x = Float32Array.from({ length: 48000 * 2 }, (_, i) => ((i * 110 / 48000) % 1) * 2 - 1);
for (const fb of [0, 64, 127]) {
  const [L, R] = run(48000, phaserShape(127, 127, 64, fb, phaserLfoHz(127)), x);
  const peak = L.reduce((m, v, i) => Math.max(m, Math.abs(v), Math.abs(R[i])), 0);
  check(Number.isFinite(peak) && peak < 12 && L.some((v, i) => Math.abs(v - R[i]) > 0.05), `Feedback ${fb} at full depth is stable and wide (peak ${peak.toFixed(1)})`);
}
process.exit(fails ? 1 : 0);
