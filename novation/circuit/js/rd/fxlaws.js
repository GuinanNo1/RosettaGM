// Circuit Rhythm effect laws as plain numbers (no Web Audio, checked in Node: tests/rd_fx.mjs).

// ---- Distortion (macro 5, CC 25)
// Fitted to two recordings of a C4 sine at -6 dBFS that agree with each other: calibration set 9
// (harmonics against the fundamental) and the 19 Dec 2026 takes (level and harmonics). The
// harmonics end at a square wave's and the level at +4 dB, so it is a clipper whose ceiling stays
// near the sine's own peak while the drive goes up. The exact curve isn't recorded: tanh is assumed.
//   out = REF * ceiling * tanh(drive * in / REF)
export const DIST_REF = 0.5;
// [value, drive, gain for quiet sounds (= drive * ceiling)]
const DIST = [[0, 0.18, 1], [8, 0.363, 1.045], [16, 0.552, 1.112], [32, 0.936, 1.319], [48, 1.426, 1.664], [64, 2.162, 2.371],
  [80, 3.452, 3.748], [96, 6.261, 6.912], [112, 14.04, 15.74], [127, 42.18, 47.63]];
export function rhythmDistortion(v) {
  v = Math.max(0, Math.min(127, v || 0));
  if (v <= 0) return null;
  let i = 1;
  while (v > DIST[i][0]) i++;
  const [x0, d0, g0] = DIST[i - 1], [x1, d1, g1] = DIST[i], f = (v - x0) / (x1 - x0);
  const mix = (a, b) => Math.exp(Math.log(a) + f * (Math.log(b) - Math.log(a)));
  const drive = mix(d0, d1);
  return { drive, ceiling: mix(g0, g1) / drive };
}
// The curve for a WaveShaper (input -1..1), or null when Distortion is off.
const curves = new Map();
export function distortionCurve(v) {
  const d = rhythmDistortion(v);
  if (!d) return null;
  const key = Math.round(v * 4);
  if (!curves.has(key)) {
    const n = 4097, c = new Float32Array(n);
    for (let i = 0; i < n; i++) c[i] = DIST_REF * d.ceiling * Math.tanh(d.drive * ((i / (n - 1)) * 2 - 1) / DIST_REF);
    curves.set(key, c);
  }
  return curves.get(key);
}

// ---- Grid FX (project tail +952: type, then the type's own values)
export const GRID_FX_TYPES = ['Beat Repeat', 'Reverser', 'Gater', 'Auto Filter', 'Digitise', 'Phaser', 'Vinyl Sim'];
// Rates of Beat Repeat (0-10) and Gater (0-11), in beats. 1, 2, 3, 4, 5 and 7 are the User
// Guide's names for the pads of the Rhythm's own layout; the others continue the same order.
const RATES = [['1/32T', 1 / 12], ['1/32', 1 / 8], ['1/16T', 1 / 6], ['1/16', 1 / 4], ['1/8T', 1 / 3], ['1/8', 1 / 2],
  ['1/4T', 2 / 3], ['1/4', 1], ['1/2T', 4 / 3], ['1/2', 2], ['1 bar T', 8 / 3], ['1 bar', 4]];
// Reverser (0-3): 1 and 3 from the same layout (1/16, 1/4), 0 and 2 assumed.
const REV_RATES = [RATES[1], RATES[3], RATES[5], RATES[7]];
const at = (list, v) => list[Math.max(0, Math.min(list.length - 1, v | 0))];
// What the browser plays of one Grid FX slot's bytes: { type, name, rate, beats, dry } or null for
// the types that need measuring first (Auto Filter, Digitise, Phaser, Vinyl Sim).
export function gridFxTiming(fx) {
  if (!fx || fx[0] > 2) return null;
  const [rate, beats] = at(fx[0] === 1 ? REV_RATES : RATES, fx[1]);
  // Beat Repeat's Wet/Dry Mix (0 by default): 0 taken as the effect alone.
  return { type: fx[0], name: GRID_FX_TYPES[fx[0]], rate, beats, dry: fx[0] === 0 ? (fx[2] || 0) / 127 : 0 };
}
