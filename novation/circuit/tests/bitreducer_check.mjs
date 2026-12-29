// The filter drive's bit reducer (js/pw/engine.js bitReducer) against the curves measured on a Circuit Tracks
// (js/pw/shapers.js, calibration set 4), and what it does past them.
// node novation/circuit/tests/bitreducer_check.mjs
import { shaperCurve, bitReducer } from '../js/pw/engine.js';
import { SHAPERS } from '../js/pw/shapers.js';

let fails = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) fails++; };

// The middle of each step against the measured curve there (its corners are rounded by the recording).
for (const [level, row] of Object.entries(SHAPERS.drive[5])) {
  const M = row.length - 1, w = 0.01024 * level; let worst = 0, steps = 0;
  for (let k = 0; (k + 0.5) * w < 0.95; k++) for (const side of [-1, 1]) {
    const x = side * Math.min((k + 0.5) * w, 0.9), y = row[Math.round(((x + 1) / 2) * M)];
    worst = Math.max(worst, Math.abs(y - bitReducer(x, Number(level)))); steps++;
  }
  check(worst < 0.04, `setting ${level}: ${steps} steps, worst ${worst.toFixed(3)} from the measured one`);
}

// The curve the engine uses: flat past one full-level sine, as many steps as the law has, at every setting.
const REF = 0.5, REACH = 4 / REF;
let flat = true, few = true;
for (let level = 1; level <= 127; level++) {
  const c = shaperCurve('drive', 5, level, REF), at = (x) => c[Math.round(((x / REACH + 1) / 2) * (c.length - 1))];
  for (const x of [1.2, 2, 5, 7.9]) if (Math.abs(at(x) - bitReducer(1, level) * REF) > 1e-6 || Math.abs(at(-x) + bitReducer(1, level) * REF) > 1e-6) flat = false;
  if (level > 30 && new Set(c).size > 2 * (Math.floor(1 / (0.01024 * level)) + 1)) few = false;
}
check(flat, 'flat past one full-level sine at every setting');
check(few, 'no steps from a second staircase between measured settings');
// Only that one is changed: the distortion effect's type 5 keeps its measured curve.
const d = shaperCurve('dist', 5, 96, REF), row = SHAPERS.dist[5][96];
if (row) check(Math.abs(d[2047 + Math.round((0.5 / REACH) * 2047.5)] / REF - row[Math.round(0.75 * (row.length - 1))]) < 0.1, 'the distortion effect keeps its measured curve');
console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
