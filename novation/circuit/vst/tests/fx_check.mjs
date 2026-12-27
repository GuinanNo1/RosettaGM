// The Rhythm's effects in the plugin's core against RhythmDECK's own code (js/rd/fxlaws.js, js/rd/gridfx-worklet.js),
// which tests/rd_fx.mjs holds to the recordings.   node vst/tests/fx_check.mjs <build>/fx_dump   (from novation/circuit/)
import { execFileSync } from 'node:child_process';
import { distort, rhythmDistortion, reverbImpulse, rhythmDelay, gridFxSettings, DELAY_SHELF } from '../../js/rd/fxlaws.js';
import { GridFxCore } from '../../js/rd/gridfx-worklet.js';

const bin = process.argv[2];
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
function dump(args, input = new Float32Array(0)) {
  const b = execFileSync(bin, args.map(String), { input: Buffer.from(input.buffer, input.byteOffset, input.byteLength), maxBuffer: 1 << 30, stdio: ['pipe', 'pipe', 'inherit'] });
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
}
const both = (x) => [x.subarray(0, x.length / 2), x.subarray(x.length / 2)];
// How far a is from b, against b's own level, in dB.
function off(a, b) { if (a.length !== b.length) return NaN; let d = 0, s = 0; for (let i = 0; i < a.length; i++) { d += (a[i] - b[i]) ** 2; s += b[i] ** 2; } return 10 * Math.log10((d + 1e-30) / (s + 1e-20)); }
let seed = 99;
const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
const noise = (n, a = 0.3) => Float32Array.from({ length: n }, () => a * (2 * rnd() - 1));

for (const v of [0, 5, 40, 64, 100, 127]) {
  const x = noise(2000, 1), k = rhythmDistortion(v), d = off(dump(['distortion', v], x), x.map((s) => (k == null ? s : distort(k, s))));
  check(d < -100, `Distortion ${v}: ${d.toFixed(0)} dB apart`);
}

// Reverb: the same tail, and the plugin's block-by-block convolution against adding it up by hand.
for (const [type, decay, damping, sr] of [[2, 64, 64, 48000], [0, 3, 10, 44100], [5, 127, 127, 48000], [3, 120, 90, 44100], [1, 64, 0, 48000]]) {
  const js = reverbImpulse({ type, decay, damping }, sr), out = both(dump(['impulse', type, decay, damping, sr]));
  if (!damping) { check(!out[0].length, 'Reverb with Damping 0: none'); continue; }
  const d = Math.max(off(out[0], js[0]), off(out[1], js[1]));
  check(d < -90, `Reverb ${type + 1}, decay ${decay}, damping ${damping}: the tail (${(js[0].length / sr).toFixed(1)} s) ${d.toFixed(0)} dB apart`);
  const N = js[0].length + 9000, x = new Float32Array(N), hits = Array.from({ length: 40 }, (_, i) => [Math.floor(rnd() * 9000) + (i % 2) * Math.floor(N / 3), rnd() - 0.5]);
  for (const [i, a] of hits) x[i] += a;
  const got = both(dump(['reverb', type, decay, damping, sr], x)), want = js.map((h) => { const y = new Float32Array(N); for (const [at, a] of hits) for (let i = 0; i < h.length && at + i < N; i++) y[at + i] += a * h[i]; return y; });
  const e = Math.max(off(got[0], want[0]), off(got[1], want[1]));
  check(e < -80, `  played: ${e.toFixed(0)} dB apart`);
}
for (const sr of [22050, 88200, 96000, 192000]) {
  const x = new Float32Array(Math.round(sr * 1.5)); x[500] = 1;
  const js = reverbImpulse({ type: 2, decay: 64, damping: 64 }, sr)[0], got = both(dump(['reverb', 2, 64, 64, sr], x))[0], db = (y, a, b) => { let s = 0; for (let i = a; i < b; i++) s += (y[i] ?? 0) ** 2; return 10 * Math.log10(s + 1e-20); };
  const n = Math.round(sr * 0.3), d = db(got, 500, 500 + n) - db(js, 0, n);
  check(sr === 22050 ? Math.abs(d) < 3 : d < 0.1 && d > -4, `Reverb at ${sr} Hz: level ${d.toFixed(1)} dB from the browser's ${sr > 50000 ? ' (what nobody hears is left out)' : ''}`);
}

// Delay: against the loop written out plainly.
{
  const SR = 48000, N = SR * 3;
  const shelf = () => { const A = 10 ** (DELAY_SHELF.db / 40), w = 2 * Math.PI * DELAY_SHELF.hz / SR, c = Math.cos(w), r = 2 * Math.sqrt(A) * Math.sin(w) / 2 * Math.SQRT2, a0 = (A + 1) - (A - 1) * c + r;
    const b = [A * ((A + 1) + (A - 1) * c + r), -2 * A * ((A - 1) + (A + 1) * c), A * ((A + 1) + (A - 1) * c - r)].map((v) => v / a0), a = [2 * ((A - 1) - (A + 1) * c), (A + 1) - (A - 1) * c - r].map((v) => v / a0); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    return (x) => { const y = b[0] * x + b[1] * x1 + b[2] * x2 - a[0] * y1 - a[1] * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; return y; }; };
  const at = (y, p) => { if (p < 0) return 0; const k = Math.floor(p), f = p - k; return (y[k] ?? 0) * (1 - f) + (f ? (y[k + 1] ?? 0) * f : 0); };
  for (const [s, bpm] of [[[64, 0, 64, 127, 0, 64], 90], [[0, 7, 100, 60, 5, 64], 120], [[64, 25, 127, 0, 11, 0], 90], [[127, 15, 90, 127, 12, 64], 90]]) {
    const [time, sync, feedback, width, ratio, slew] = s, d = rhythmDelay({ time, sync, feedback, width, ratio, slew }, bpm), x = new Float32Array(N); noise(2000).forEach((v, i) => { x[100 + i] = v; });
    const side = d.taps.map((tap) => { const y = new Float32Array(N), f = shelf(); for (let i = 0; i < N; i++) y[i] = at(x, i - d.time * tap * SR) - f(at(y, i - d.time * SR)) * d.feedback; return y; });
    const got = both(dump(['delay', ...s, bpm], x)), e = Math.max(...[0, 1].map((c) => off(got[c], side[c].map((v, i) => v + d.cross * side[1 - c][i]))));
    check(e < -90, `Delay ${s.join(' ')} at ${bpm} BPM: ${e.toFixed(0)} dB apart`);
  }
  // A new time: a steady tone bends to one pitch, by Slew's seconds of delay a second.
  const tone = Float32Array.from({ length: N }, (_, i) => 0.3 * Math.sin(2 * Math.PI * 1000 * i / SR)), [l] = both(dump(['delay', 40, 0, 0, 127, 0, 64, 90, 100], tone)); let n = 0;
  const a = N / 2 + 6000; for (let i = a; i < a + SR / 2; i++) if (l[i - 1] < 0 && l[i] >= 0) n++;
  check(Math.abs(2 * n - 738) <= 4, `Delay Slew 64: 1 kHz bends to ${2 * n} Hz while the time grows, expected 738`);
}

// Grid FX: the same random numbers on both sides, so every sample can be compared.
const slots = (list) => { const s = Array(7).fill(null); let key = 0; for (const fx of list) { const p = gridFxSettings(fx); s[p.type] = { ...p, key: ++key }; } return s; };
function js(list, x, bpm, sr) {
  let s = 1; const c = new GridFxCore(sr, () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }), L = x.slice(), R = x.slice();
  c.set(slots(list), bpm);
  for (let i = 0; i < x.length; i += 128) c.process(L.subarray(i, i + 128), R.subarray(i, i + 128));
  return [L, R];
}
const x = noise(96000);
for (let i = 30000; i < 40000; i++) x[i] = 0;
for (const [name, ...list] of [['Beat Repeat', [0, 3, 30]], ['Beat Repeat, 1/2T', [0, 8, 0]], ['Reverser', [1, 1]], ['Gater', [2, 5]], ['Auto Filter LP, triangle', [3, 6, 0, 80, 0, 100, 63]], ['Auto Filter BP, saw', [3, 7, 1, 60, 1, 30, 127]],
  ['Auto Filter BP 24, square', [3, 4, 2, 64, 2, 96, 20]], ['Auto Filter HP', [3, 0, 3, 100, 0, 127, 127]], ['Digitise', [4, 60, 40]], ['Digitise, bits off', [4, 0, 127]], ['Phaser', [5, 6, 90, 60, 20]], ['Phaser, extremes', [5, 0, 127, 127, 127]],
  ['Vinyl Sim', [6, 64, 64, 64, 64]], ['Vinyl Sim, filter off', [6, 0, 127, 127, 127]], ['all seven together', [0, 5, 60], [1, 0], [2, 3], [3, 8, 0, 80, 0, 40, 63], [4, 30, 30], [5, 7, 64, 30, 0], [6, 64, 64, 64, 64]]]) for (const sr of [48000, 44100]) {
  const want = js(list, x, 97, sr), got = both(dump(['grid', 97, 128, sr, ...list.map(String)], x)), d = Math.max(off(got[0], want[0]), off(got[1], want[1]));
  check(d < -80, `${name}, ${sr} Hz: ${d.toFixed(0)} dB apart`);
}
{
  const ramp = Float32Array.from({ length: 9600 }, (_, i) => (i + 1) / 9600), g = (...a) => both(dump(['grid', 60, 16, 48000, ...a], ramp))[0], is = (a, b) => Math.abs(a - b) < 1e-6;
  const off1 = g('0,0,0', 'at=6000', 'off=0'); check(is(off1[5000], ramp[1000]) && is(off1[7000], ramp[7000]), 'Beat Repeat lets go at once');
  const st = g('0,0,0', 'at=4800', 'stop', 'at=6000', 'start'); check(is(st[5500], ramp[5500]) && is(st[7000], ramp[7000]), 'Stop ends a repeating piece; Play takes a new one');
  const gate = g('beat=0.0625', '2,0'); check(gate[500] === 0 && is(gate[2000], ramp[2000]), 'the Gater keeps the song\'s beat');
}
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
