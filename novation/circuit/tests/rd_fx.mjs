// RhythmDECK 0.11: Distortion against the hardware recordings, and the Grid FX that work on time.
// node tests/rd_fx.mjs
import { distortionCurve, rhythmDistortion, gridFxTiming, DIST_REF } from '../js/rd/fxlaws.js';
import { GridFxCore } from '../js/rd/gridfx-worklet.js';

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
const db = (x) => 20 * Math.log10(x);

// A -6 dBFS sine through the curve: level against the clean sine, harmonics against the fundamental.
function sine(v) {
  const c = distortionCurve(v), n = 4096, x = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const s = DIST_REF * Math.sin((2 * Math.PI * (i + 0.5)) / n), p = (s + 1) / 2 * (c.length - 1), k = Math.min(c.length - 2, Math.floor(p));
    x[i] = c[k] + (c[k + 1] - c[k]) * (p - k);
  }
  const amp = (h) => { let a = 0, b = 0; for (let i = 0; i < n; i++) { const w = (2 * Math.PI * h * (i + 0.5)) / n; a += x[i] * Math.sin(w); b += x[i] * Math.cos(w); } return (2 / n) * Math.hypot(a, b); };
  const f1 = amp(1), power = x.reduce((s, y) => s + y * y, 0) / n;
  return { level: db(Math.sqrt(2 * power) / DIST_REF), harm: db(Math.sqrt(Math.max(0, 2 * power - f1 * f1)) / f1) };
}
for (const [v, level] of [[16, 0.3], [32, 0.8], [48, 1.3], [64, 2.1], [80, 2.8], [96, 3.4], [112, 3.8], [127, 4]]) { const m = sine(v); check(Math.abs(m.level - level) < 0.15, `Distortion ${v}: level ${m.level.toFixed(2)} dB, recorded +${level}`); }
for (const [v, harm] of [[8, -39.5], [32, -24.4], [64, -14.5], [96, -8.6], [127, -6.7]]) { const m = sine(v); check(Math.abs(m.harm - harm) < 0.4, `Distortion ${v}: harmonics ${m.harm.toFixed(1)} dB, recorded ${harm}`); }
check(rhythmDistortion(0) === null && distortionCurve(0) === null, 'Distortion 0 is off');
check(Math.abs(rhythmDistortion(1).drive * rhythmDistortion(1).ceiling - 1) < 0.02, 'Distortion 1 hardly changes a quiet sound');

check(gridFxTiming([0, 7, 0]).rate === '1/4' && gridFxTiming([0, 2, 0]).rate === '1/16T' && gridFxTiming([1, 1]).rate === '1/16' && gridFxTiming([2, 5]).beats === 0.5, 'Grid FX rates as the User Guide names the pads');
check(gridFxTiming([5, 7]) === null, 'Phaser is not played');

// The core on a ramp, so every output sample says which input sample it came from.
const RATE = 1000, run = (core, from, n) => { const L = Float32Array.from({ length: n }, (_, i) => from + i), R = L.slice(); core.process(L, R); return L; };
{
  const c = new GridFxCore(RATE);
  const a = run(c, 1, 100); check(a[0] === 1 && a[99] === 100, 'nothing on: the mix is unchanged');
  c.set(0, { secs: 0.1, key: 0 });
  const b = run(c, 101, 350);
  check(b[50] === 151 && b[150] === 151 && b[250] === 151 && b[349] !== 450, 'Beat Repeat: the first piece passes, then repeats');
  c.set(0, null);
  check(run(c, 451, 10)[5] === 456, 'Beat Repeat off: the mix is back');
}
{
  const c = new GridFxCore(RATE);
  run(c, 1, 100); c.set(1, { secs: 0.1, key: 0 });
  const b = run(c, 101, 200);
  check(b[50] === 50 && b[150] === 150, `Reverser: each piece plays the one before it backwards (${b[50]}, ${b[150]})`);
}
{
  const c = new GridFxCore(RATE);
  c.set(2, { secs: 0.1, key: 0 });
  const b = run(c, 1, 200);
  check(b[20] === 21 && b[70] === 0 && b[120] === 121 && b[170] === 0, 'Gater: open, shut, open, shut');
}
{
  const c = new GridFxCore(RATE);
  c.set(0, { secs: 0.1, key: 0 }); run(c, 1, 150); c.stop();
  check(run(c, 0, 10).every((x, i) => x === i), 'Stop ends a repeating piece');
  c.start(); const b = run(c, 1000, 150);
  check(b[50] === 1050 && b[140] === 1040, 'Play captures a new piece');
}
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
