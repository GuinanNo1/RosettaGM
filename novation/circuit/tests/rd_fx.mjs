// RhythmDECK 0.13: Distortion, reverb, delay and Grid FX against what the Circuit Rhythm's recordings
// gave (27 Dec 2026, docs/circuit-rhythm-calibration.md "Effects").
// node tests/rd_fx.mjs
import { distortionCurve, rhythmDistortion, rhythmDelay, rhythmDelaySeconds, rhythmReverb, reverbImpulse, gridFxSettings, DELAY_LONGEST } from '../js/rd/fxlaws.js';
import { GridFxCore } from '../js/rd/gridfx-worklet.js';

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
const near = (a, b, by) => Math.abs(a - b) <= by;
const db = (x) => 20 * Math.log10(x);
const rms = (x, a = 0, b = x.length) => { let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return Math.sqrt(s / (b - a)); };

// ---- Distortion: the recorded sine peaked at 0.5. Fundamental against the clean one, harmonics against it.
function harmonics(v) {
  const c = distortionCurve(v), n = 4096, x = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const s = 0.5 * Math.sin((2 * Math.PI * (i + 0.5)) / n), p = (s + 1) / 2 * (c.length - 1), k = Math.min(c.length - 2, Math.floor(p));
    x[i] = c[k] + (c[k + 1] - c[k]) * (p - k);
  }
  const amp = (h) => { let a = 0; for (let i = 0; i < n; i++) a += x[i] * Math.sin((2 * Math.PI * h * (i + 0.5)) / n); return Math.abs((2 / n) * a); };
  return [1, 3, 5, 7, 9].map((h) => db(amp(h) / 0.5));
}
const RECORDED = { 8: [0.2, -38.8, -54.9, -63.9, -72.4], 16: [0.3, -31.6, -46.7, -56.1, -63.6], 32: [0.8, -23.3, -36.3, -45.2, -52.5], 48: [1.3, -17.4, -28.1, -36.1, -42.6],
  64: [1.9, -12.7, -21.3, -27.7, -33.2], 80: [2.5, -9.3, -15.8, -20.9, -25.2], 96: [2.9, -7.2, -12.3, -16.2, -19.5], 112: [3.1, -6.2, -10.6, -13.8, -16.5], 127: [3.1, -5.9, -10.2, -13.2, -15.8] };
for (const [v, want] of Object.entries(RECORDED)) {
  const got = harmonics(+v), off = Math.max(...want.slice(0, +v < 16 ? 4 : 5).map((w, i) => Math.abs(w - got[i])));
  check(off < 0.75, `Distortion ${v}: harmonics within ${off.toFixed(2)} dB of the recording`);
}
check(rhythmDistortion(0) === null && distortionCurve(0) === null, 'Distortion 0 is off');

// ---- Reverb: seconds to fall 60 dB between 500 Hz and 2 kHz, per type at Decay and Damping 64.
{
  const sr = 48000;
  const rt = (x) => {       // band-passed at 1 kHz, from the slope of the energy still to come (-5 to -25 dB)
    const w = 2 * Math.PI * 1000 / sr, al = Math.sin(w) / 2, a0 = 1 + al; let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    const e = Float64Array.from(x, (v) => { const y = (al * (v - x2) + 2 * Math.cos(w) * y1 - (1 - al) * y2) / a0; x2 = x1; x1 = v; y2 = y1; y1 = y; return y * y; });
    for (let i = e.length - 2; i >= 0; i--) e[i] += e[i + 1];
    const at = (d) => e.findIndex((v) => v < e[0] * 10 ** (d / 10));
    return 3 * (at(-25) - at(-5)) / sr;
  };
  [0.34, 0.64, 0.74, 1.22, 1.22, 2].forEach((want, type) => {
    const [l, r] = reverbImpulse({ type, decay: 64, damping: 64 }, sr), got = rt(l);
    let lr = 0; for (let i = 0; i < l.length; i++) lr += l[i] * r[i];
    check(near(got, want, want * 0.15), `Reverb type ${type + 1}: ${got.toFixed(2)} s, recorded ${want}`);
    check(Math.abs(lr / l.length / rms(l) / rms(r)) < 0.05, `  its sides are independent`);
  });
  check(rhythmReverb({ type: 2, decay: 64, damping: 0 }) === null, 'Damping 0: no reverb at all');
  const long = reverbImpulse({ type: 5, decay: 127, damping: 127 }, sr);
  check(long[0].every(Number.isFinite) && rms(long[0], long[0].length - 480) < 1e-3 * rms(long[0]), `the longest one ends quietly (${(long[0].length / sr).toFixed(1)} s)`);
}

// ---- Delay
check(near(rhythmDelaySeconds(127, 0, 90), 0.678, 0.001) && near(rhythmDelaySeconds(64, 0, 90), 0.342, 0.001), 'Delay Time 127 is 0.678 s');
check(near(rhythmDelaySeconds(0, 4, 90), 1 / 6, 1e-6) && near(rhythmDelaySeconds(0, 15, 90), 2 / 3, 1e-6) && near(rhythmDelaySeconds(0, 25, 90), 1 / 18, 1e-6), 'Sync: 1/16; one too long plays as 1/4 at 90 BPM; above 19 as 1/32T');
check([40, 90, 120, 240].every((bpm) => Array.from({ length: 128 }, (_, s) => rhythmDelaySeconds(64, s, bpm)).every((t) => t > 0 && t <= DELAY_LONGEST)), 'no setting is longer than the line');
{
  const d = rhythmDelay({ time: 64, sync: 0, feedback: 64, width: 127, ratio: 5, slew: 64 });
  check(d.feedback === 0.5 && d.cross === 0 && String(d.taps) === '1,0.5' && near(d.slew, 0.262, 1e-9), 'feedback, width, ratio and slew');
}

// ---- Grid FX rates
check(gridFxSettings([0, 7, 0]).rate === '1/4' && gridFxSettings([1, 1]).beats === 0.5 && gridFxSettings([2, 5]).beats === 0.5 && gridFxSettings([5, 7, 0, 0, 0]).beats === 2, 'Grid FX rates');
check(gridFxSettings([5, 11, 0, 0, 0]).beats === 24 && gridFxSettings([5, 13, 0, 0, 0]).beats === 64, 'slow Phaser rates: 6 and 16 bars');
check(gridFxSettings([255]) === null, 'an empty pad is not played');

// ---- Grid FX on a ramp at 1000 samples a second and 60 BPM: every output says which input it came from.
const slots = (o) => Array.from({ length: 7 }, (_, i) => o[i] ? { key: 0, ...o[i] } : null);
const run = (core, from, n) => { const L = Float32Array.from({ length: n }, (_, i) => from + i), R = L.slice(); core.process(L, R); return L; };
const ramp = () => new GridFxCore(1000);
{
  const c = ramp(), a = run(c, 1, 100);
  check(a[0] === 1 && a[99] === 100, 'nothing on: the mix is unchanged');
  c.set(slots({ 0: { beats: 0.1 } }), 60);
  const b = run(c, 101, 350);
  check(b[50] === 151 && b[150] === 151 && b[250] === 151, 'Beat Repeat: the first piece passes, then repeats');
  c.set(slots({ 0: { beats: 0.1, dry: 1 } }), 60);
  check(run(c, 451, 10)[5] === 456, 'Wet/Dry Mix 127: only the mix');
  c.set(slots({}), 60);
  check(run(c, 461, 10)[5] === 466, 'Beat Repeat off: the mix is back');
}
{
  const c = ramp();
  run(c, 1, 100); c.set(slots({ 1: { beats: 0.1 } }), 60);
  const b = run(c, 101, 200);
  check(b[50] === 50 && b[150] === 150, `Reverser: each piece plays the one before it backwards (${b[50]}, ${b[150]})`);
}
{
  const c = ramp();
  c.set(slots({ 2: { beats: 0.1 } }), 60); c.sync(30);
  const b = run(c, 1, 200);
  check(b[10] === 0 && b[50] === 51 && b[100] === 0 && b[150] === 151, 'Gater: open and shut by the clock, not by the press');
}
{
  const c = ramp();
  c.set(slots({ 0: { beats: 0.1 } }), 60); run(c, 1, 150); c.stop();
  check(run(c, 0, 10).every((x, i) => x === i), 'Stop ends a repeating piece');
  c.start(); const b = run(c, 1000, 150);
  check(b[50] === 1050 && b[140] === 1040, 'Play captures a new piece');
}

// ---- The four that colour the sound, at 48 kHz in the browser's blocks of 128.
const SR = 48000;
let seed = 1;
const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
function play(fx, input, bpm = 90) {
  const c = new GridFxCore(SR, rnd), s = gridFxSettings(fx), L = Float32Array.from(input), R = L.slice();
  c.set(slots({ [s.type]: s }), bpm);
  for (let i = 0; i < L.length; i += 128) c.process(L.subarray(i, i + 128), R.subarray(i, i + 128));
  return [L, R];
}
const tone = (hz, n, a = 0.3) => Float32Array.from({ length: n }, (_, i) => a * Math.sin(2 * Math.PI * hz * i / SR));
const level = (x, hz, a, b) => { let s = 0, c = 0; for (let i = a; i < b; i++) { s += x[i] * Math.sin(2 * Math.PI * hz * i / SR); c += x[i] * Math.cos(2 * Math.PI * hz * i / SR); } return 2 * Math.hypot(s, c) / (b - a); };
{
  // Auto Filter, still (amount 64), at Frequency 64: recorded dB, [resonance 0, resonance 96]. Bytes: rate, type, frequency, shape, amount, resonance.
  const REC = [['LP', [450, -0.8, 4.5], [898, -8.4, 3.8], [1794, -28.5, -25.4]], ['BP', [159, -8, -7.4], [450, -3.2, -1.3], [1794, -13.4, -13.3]],
    ['BP 24', [159, -15.6, -14.6], [450, -6.5, -2.6], [1794, -26.8, -26.5]], ['HP', [159, -15.6, -14.1], [450, -1.8, 5.2], [1794, 0, 0.3]]];
  REC.forEach(([name, ...at], type) => at.forEach(([hz, ...want]) => want.forEach((w, i) => {
    const got = db(level(play([3, 7, type, 64, 0, 64, i * 96], tone(hz, 24000))[0], hz, 9600, 24000) / 0.3);
    check(near(got, w, 0.9), `Auto Filter ${name}${i ? ', resonance 96' : ''}: ${hz} Hz at ${got.toFixed(1)} dB, recorded ${w}`);
  })));
  // Amount 96 sweeps two octaves either way: the square holds 197 Hz (LP: 1/4 of 788) and 3150 Hz in turn.
  const [s] = play([3, 7, 0, 64, 2, 96, 0], tone(1000, 96000)), half = SR * 60 / 90;
  const up = db(level(s, 1000, 4800, half - 4800) / 0.3), down = db(level(s, 1000, half + 4800, 2 * half - 4800) / 0.3);
  check(near(up, 0, 0.3) && down < -50, `Auto Filter square: 1 kHz at ${up.toFixed(1)}, then ${down.toFixed(1)} dB`);
  check(play([3, 0, 0, 127, 0, 127, 127], tone(9000, 48000))[0].every((v) => Math.abs(v) < 5), 'Auto Filter stays steady at its extremes');
}
{
  const [l] = play([4, 0, 31], tone(200, 9600)); let held = 1, longest = 1;
  for (let i = 4800; i < 9600; i++) { held = l[i] === l[i - 1] ? held + 1 : 1; longest = Math.max(longest, held); }
  check(longest === 16, `Digitise rate 31 holds 16 samples (${longest})`);
  const [q] = play([4, 99, 0], tone(200, 9600));
  check(new Set([...q.subarray(4800, 9600)].map((v) => v.toFixed(4))).size <= 8, 'Digitise bits 99: steps of a tenth');
  const [z] = play([4, 99, 0], new Float32Array(4800));
  check(z.every((v) => v === 0), 'Digitise leaves silence alone');
}
{
  // Depth 0 is a fixed filter: dry 0.497 and 0.245 of the eight all-passes (-a + z) / (1 - a z), a = 0.5.
  for (const hz of [300, 1000, 2500, 6000]) {
    const got = db(level(play([5, 6, 0, 0, 64], tone(hz, 48000))[0], hz, 24000, 48000) / 0.3), w = 2 * Math.PI * hz / SR;
    const ph = 8 * (Math.atan2(-Math.sin(w), Math.cos(w) - 0.5) - Math.atan2(0.5 * Math.sin(w), 1 - 0.5 * Math.cos(w)));
    const want = db(Math.hypot(0.497 + 0.245 * Math.cos(ph), 0.245 * Math.sin(ph)));
    check(near(got, want, 0.1), `Phaser, still: ${hz} Hz at ${got.toFixed(1)} dB`);
  }
  const [m] = play([5, 3, 127, 127, 127], tone(500, 96000));
  check(m.every(Number.isFinite) && Math.max(...m) < 3, 'Phaser stays steady at its extremes');
}
{
  const [h, r] = play([6, 0, 0, 0, 127], new Float32Array(96000)), got = db(rms(h, 4800) / 0.9);
  let lr = 0; for (let i = 4800; i < 96000; i++) lr += h[i] * r[i];
  check(near(got, -51.5, 0.5), `Vinyl hiss 127: ${got.toFixed(1)} dBFS, recorded -51.5`);
  check(near(lr / 91200 / rms(h, 4800) / rms(r, 4800), 0.58, 0.05), `  its sides are ${(lr / 91200 / rms(h, 4800) / rms(r, 4800)).toFixed(2)} alike, recorded 0.58`);
  const [c] = play([6, 0, 0, 127, 0], new Float32Array(SR * 60)); let n = 0, last = -999, peak = 0;
  c.forEach((v, i) => { peak = Math.max(peak, Math.abs(v)); if (Math.abs(v) > 0.3 && i - last > 48) { n++; } if (Math.abs(v) > 0.3) last = i; });
  check(near(n / 60, 1.54, 0.4) && near(peak / 0.9, 0.59, 0.02), `Vinyl crackle 127: ${(n / 60).toFixed(2)} a second, peak ${(peak / 0.9).toFixed(2)}`);
  const low = (hz) => db(level(play([6, 64, 0, 0, 0], tone(hz, 24000))[0], hz, 9600, 24000) / 0.3);
  check(low(500) > -1 && low(12000) < -10, `Vinyl filter 64: 500 Hz ${low(500).toFixed(1)}, 12 kHz ${low(12000).toFixed(1)} dB`);
  const [w] = play([6, 0, 127, 0, 0], tone(1000, 96000));
  check(near(db(rms(w, 48000) / rms(tone(1000, 48000))), 0, 0.3), 'Vinyl wobble keeps the level');
}
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
