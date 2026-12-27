// Circuit Rhythm effect laws as plain numbers (no Web Audio, checked in Node: tests/rd_fx.mjs).
// Measured on a Circuit Rhythm on 27 Dec 2026 (docs/circuit-rhythm-calibration.md, "Effects"),
// except where a comment says assumed.

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v || 0));
// Straight lines between [[x, y], ...]; log = on a logarithmic y.
function interp(pts, x, log = false) {
  let i = 1;
  while (i < pts.length - 1 && x > pts[i][0]) i++;
  const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], f = (x - x0) / (x1 - x0);
  return log ? Math.exp(Math.log(y0) + f * (Math.log(y1) - Math.log(y0))) : y0 + f * (y1 - y0);
}

// ---- Distortion (macro 5, CC 25): the first thing after the sample, before the filters, velocity and level.
//   out = (1 + k) x / (1 + k |x| / DIST_UNITY)
// so a sample value of DIST_UNITY keeps its level. The curve is within 0.3 dB of every harmonic up to the
// 9th at all nine recorded settings. The table is k / (1 + k).
export const DIST_UNITY = 0.568;
const DIST = [[0, 0], [8, 0.0715], [16, 0.156], [32, 0.3455], [48, 0.5575], [64, 0.7525], [80, 0.891], [96, 0.968], [112, 0.9975], [127, 0.99995]];
export function rhythmDistortion(v) {
  v = clamp(v, 0, 127);
  if (v <= 0) return null;
  const a = interp(DIST, v);
  return a / (1 - a);
}
export const distort = (k, x) => ((1 + k) * x) / (1 + (k * Math.abs(x)) / DIST_UNITY);
// The curve for a WaveShaper (input -1..1), or null when Distortion is off.
const curves = new Map();
export function distortionCurve(v) {
  const k = rhythmDistortion(v);
  if (k == null) return null;
  const key = Math.round(v * 4);
  if (!curves.has(key)) {
    const n = 4097, c = new Float32Array(n);
    for (let i = 0; i < n; i++) c[i] = distort(k, (i / (n - 1)) * 2 - 1);
    curves.set(key, c);
  }
  return curves.get(key);
}

// ---- Reverb
// The tail's fall in dB a second is, for every type, scale * (decay's rate + what the damping adds in
// each band). Against the 24 recordings the tail is within about 1.5 dB (RMS) from 150 Hz to 14 kHz,
// from its start until it reaches the noise, but about 4 dB too quiet with Decay under 16. Two ends
// don't follow the rule: near the longest decays the types draw further apart (LONG), and under
// damping 32 the whole tail sinks and shortens (DULL) until at 0 it is gone.
const REV_TYPES = [   // scale, seconds before it starts, seconds to build up, level (dB, see below)
  { scale: 2.066, predelay: 0.023, attack: 0.005, level: 4.5, long: 5 }, { scale: 1.134, predelay: 0.037, attack: 0.003, level: 5.8 },
  { scale: 1, predelay: 0.011, attack: 0.006, level: 6.8 }, { scale: 0.564, predelay: 0.051, attack: 0.01, level: 5.5 },
  { scale: 0.568, predelay: 0.025, attack: 0.03, level: 6.7 }, { scale: 0.348, predelay: 0.133, attack: 0.005, level: 3.6 }];
const REV_DECAY = [[0, 128.3], [32, 115.6], [64, 81.1], [80, 59.9], [96, 42], [105, 34.9], [120, 16.1], [127, 14.9]];
// Above each crossover, by damping: extra dB a second, and dB of level. High damping is bright.
export const REV_SPLITS = [1500, 3000, 6500];
const REV_DAMP = [
  { rate: [[32, 32.4], [64, 17.6], [96, 5.7], [127, 3.6]], level: [[32, 3], [64, 4.8], [96, 5.1], [127, 3.9]] },
  { rate: [[32, 86.2], [64, 62.5], [96, 42.2], [127, 25.9]], level: [[32, 0.3], [64, 4.1], [96, 5.1], [127, 4.8]] },
  { rate: [[32, 189], [64, 228], [96, 203], [127, 136]], level: [[32, -13.7], [64, -6.8], [96, -2], [127, 0]] }];
const LONG = { from: 112, power: 0.42 };                // by decay 127: scale ^ 1.42, and `long` dB more level
const DULL = { from: 32, at: 8, level: -5.5, rate: 13 };   // by damping 8
// { predelay, attack, bands: [{ rt (seconds to fall 60 dB), db }] }, lowest band first, or null: with
// damping 0 no reverb is heard at all. db is the tail's power a second against the dry sound's.
export function rhythmReverb({ type, decay, damping }) {
  const t = REV_TYPES[Math.round(clamp(type, 0, 5))], damp = clamp(damping, 0, 127);
  if (damp <= 0) return null;
  const long = Math.max(0, clamp(decay, 0, 127) - LONG.from) / (127 - LONG.from), dull = Math.max(0, DULL.from - damp) / (DULL.from - DULL.at);
  const fall = t.scale ** (1 + LONG.power * long) * interp(REV_DECAY, clamp(decay, 0, 127), true) + t.scale * DULL.rate * dull;
  const db = t.level + 0.053 * fall + (t.long ?? 0) * long + DULL.level * dull;
  return { predelay: t.predelay, attack: t.attack,
    bands: [{ rt: 60 / fall, db }, ...REV_DAMP.map((b) => ({ rt: 60 / (fall + t.scale * interp(b.rate, damp, true)), db: db + interp(b.level, damp) }))] };
}
// The stereo impulse for a ConvolverNode with normalize off: independent noise left and right, each
// band falling at its own speed.
const IR_MAX = 10;      // seconds
export function reverbImpulse(settings, sr) {
  const r = rhythmReverb(settings);
  if (!r) return [new Float32Array(1), new Float32Array(1)];
  const pre = Math.round(r.predelay * sr), body = Math.round(sr * Math.min(IR_MAX, r.bands[0].rt * 1.15 + 0.05)), len = pre + body;
  let seed = 22222;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2147483648 - 1; };
  const step = r.bands.map((b) => Math.exp(-6.9078 / (b.rt * sr)));
  const start = r.bands.map((b) => 10 ** (b.db / 20) * Math.sqrt(3 / sr));     // the noise's own power is 1/3
  const build = Math.exp(-1 / (r.attack * sr)), fadeOut = Math.min(body, Math.round(sr * 0.2));
  return [0, 1].map(() => {
    const out = new Float32Array(len), split = REV_SPLITS.map((hz) => new Crossover(hz, sr)), g = start.slice();
    let grown = 0;
    for (let i = 0; i < body; i++) {
      let hi = rnd(), y = 0;
      split.forEach((s, b) => { s.run(hi); y += s.lo * g[b]; hi = s.hi; });
      y += hi * g[3];
      for (let b = 0; b < 4; b++) g[b] *= step[b];
      grown = 1 - (1 - grown) * build;
      out[pre + i] = y * Math.sqrt(grown) * Math.min(1, (body - i) / fadeOut);
    }
    return out;
  });
}
// A 24 dB an octave crossover: run(x) leaves the two halves in lo and hi.
class Crossover {
  constructor(hz, sr) {
    const w = (2 * Math.PI * hz) / sr, c = Math.cos(w), al = Math.sin(w) / Math.SQRT2, a0 = 1 + al;
    this.a1 = (-2 * c) / a0; this.a2 = (1 - al) / a0;
    this.bl = (1 - c) / 2 / a0; this.bh = (1 + c) / 2 / a0;
    this.z = new Float64Array(8);
  }
  stage(k, x, b, sign) {
    const z = this.z, y = b * x + z[k];
    z[k] = sign * 2 * b * x - this.a1 * y + z[k + 1];
    z[k + 1] = b * x - this.a2 * y;
    return y;
  }
  run(x) {
    this.lo = this.stage(2, this.stage(0, x, this.bl, 1), this.bl, 1);
    this.hi = this.stage(6, this.stage(4, x, this.bh, -1), this.bh, -1);
  }
}

// ---- Delay
// Each side has its own line, fed by its own side. All echoes come round after `time`; L/R Ratio moves
// where each side's first one falls. Every trip round the loop turns the sound upside down, scales it by
// feedback / 128 and takes off a little treble (DELAY_SHELF). The first echo is as loud as the dry sound.
export const DELAY_LONGEST = 0.678;     // seconds: Delay Time 127
const DELAY_STEP = 0.005341;            // seconds per step of Delay Time
const BEATS = [0, 1 / 12, 1 / 8, 1 / 6, 1 / 4, 1 / 3, 3 / 8, 1 / 2, 2 / 3, 3 / 4, 1, 4 / 3, 3 / 2, 2, 8 / 3, 3, 4, 16 / 3, 6, 8];
const RATIOS = [[1, 1], [1, 3 / 4], [3 / 4, 1], [1, 2 / 3], [2 / 3, 1], [1, 1 / 2], [1 / 2, 1], [1, 1 / 3], [1 / 3, 1], [1, 1 / 4], [1 / 4, 1], [1, 0], [0, 1]];
export const DELAY_SHELF = { hz: 10900, db: -2.9 };
// Sync 1-19 are note values; one longer than the line can hold plays as the longest that fits. 20 to 35
// play as 1/32 triplets.
export function rhythmDelaySeconds(time, sync, bpm) {
  sync = Math.round(clamp(sync, 0, 127));
  if (!sync) return Math.max(4 / 48000, clamp(time, 0, 127) * DELAY_STEP);
  let i = sync >= 20 ? 1 : sync;
  while (i > 1 && (BEATS[i] * 60) / bpm > DELAY_LONGEST) i--;
  return Math.min(DELAY_LONGEST, (BEATS[i] * 60) / bpm);
}
export function rhythmDelay({ time, sync, feedback, width, ratio, slew }, bpm = 120) {
  return { time: rhythmDelaySeconds(time, sync, bpm), taps: RATIOS[Math.round(clamp(ratio, 0, 12))], feedback: clamp(feedback, 0, 127) / 128,
    cross: 1 - clamp(width, 0, 127) / 127,      // how much of each side is heard on the other
    // A new time is reached at a steady speed (so the echoes hold one bent pitch): seconds of delay a second.
    slew: 0.262 * Math.exp(-0.0467 * (clamp(slew, 0, 127) - 64)) };
}

// ---- Grid FX (project tail +952: type, then the type's own values)
export const GRID_FX_TYPES = ['Beat Repeat', 'Reverser', 'Gater', 'Auto Filter', 'Digitise', 'Phaser', 'Vinyl Sim'];
// Rates in beats. Beat Repeat 0-10 and Gater 0-11:
const RATES = [['1/32T', 1 / 12], ['1/32', 1 / 8], ['1/16T', 1 / 6], ['1/16', 1 / 4], ['1/8T', 1 / 3], ['1/8', 1 / 2],
  ['1/4T', 2 / 3], ['1/4', 1], ['1/2T', 4 / 3], ['1/2', 2], ['1 bar T', 8 / 3], ['1 bar', 4]];
// Reverser 0-3 (the User Guide calls 1 and 3 1/16 and 1/4; the pieces are twice that long).
const REV_RATES = [['1/16', 1 / 4], ['1/8', 1 / 2], ['1/4', 1], ['1/2', 2]];
// Phaser and Auto Filter 0-13 (measured).
const LFO_RATES = [['1/32', 1 / 8], ['1/16T', 1 / 6], ['1/16', 1 / 4], ['1/8T', 1 / 3], ['1/8', 1 / 2], ['1/4T', 2 / 3], ['1/4', 1],
  ['1/2', 2], ['1 bar', 4], ['2 bars', 8], ['4 bars', 16], ['6 bars', 24], ['8 bars', 32], ['16 bars', 64]];
const at = (list, v) => list[Math.max(0, Math.min(list.length - 1, v | 0))];
const VINYL_LP = [[0, 26300], [16, 17500], [32, 11900], [48, 7930], [64, 5285], [80, 3520], [96, 2380], [112, 1720], [127, 1506]];
const VINYL_HP = [[0, 5], [16, 20], [32, 39], [48, 63], [64, 82], [80, 101], [96, 118], [112, 134], [127, 148]];
const VINYL_Q = [[0, 0.71], [16, 0.95], [32, 1.1], [48, 1.4], [64, 1.8], [80, 2.5], [96, 3.45], [112, 4.5], [127, 5.45]];
const VINYL_SIDE = [[0, 1], [16, 0.82], [32, 0.63], [48, 0.454], [64, 0.32], [80, 0.218], [96, 0.15], [112, 0.1], [127, 0.09]];
// Auto Filter. Frequency 0-127 is an octave every 13.25 steps; the filter is two 12 dB stages for LP and
// the steep BP, one for BP and HP, whose corner is 0.486 of the LP's (measured at 64 only). Resonance takes
// from 1 / Q. The sweep, in octaves either way, was measured at 32 and 63 steps from the centre (64 = none).
const AF_TYPES = [['LP', 'lp', 2], ['BP', 'bp', 1], ['BP 24', 'bp', 2], ['HP', 'hp', 1]];
const AF_DAMP = { lp: 0.0078, bp: 0.0031, hp: 0.0089 };
export const autoFilterHz = (kind, v) => 787.5 * 2 ** ((v - 64) / 13.25) * (kind === 'lp' ? 1 : 0.486);
export const autoFilterDepth = (v) => { const d = clamp(v, 0, 127) - 64; return Math.sign(d) * 2.01 * (Math.abs(d) / 32) ** 1.627; };
// What one Grid FX slot's bytes play, or null for an empty slot. { type, name, rate (its label), ... } and the values js/rd/gridfx-worklet.js needs.
export function gridFxSettings(fx) {
  if (!fx || fx[0] > 6) return null;
  const type = fx[0], v = (i) => clamp(fx[i], 0, 127), o = { type, name: GRID_FX_TYPES[type], rate: '' };
  const timed = (list) => { [o.rate, o.beats] = at(list, fx[1]); return o; };
  if (type === 0) return Object.assign(timed(RATES), { dry: v(2) / 127 });    // Wet/Dry Mix: 0 repeats only, 127 none
  if (type === 1) return timed(REV_RATES);
  if (type === 2) return timed(RATES);
  // Auto Filter: rate, type, frequency, shape, amount, resonance.
  if (type === 3) {
    const [label, kind, stages] = at(AF_TYPES, fx[2]);
    timed(LFO_RATES);
    return Object.assign(o, { label, kind, stages, steps: v(3), shape: at([0, 1, 2], fx[4]), sweep: autoFilterDepth(v(5)) * 13.25,
      hz: [0, 127].map((x) => autoFilterHz(kind, x)), damp: 1.41 - AF_DAMP[kind] * v(6), rate: v(5) === 64 ? '' : o.rate });
  }
  // Digitise: steps of (bits + 1) / 1000 of full scale, each value held (rate + 1) / 2 samples of 48 kHz.
  if (type === 4) return Object.assign(o, { step: v(1) ? (v(1) + 1) / 1000 : 0, hold: (v(2) + 1) / 2 / 48000 });
  // Phaser: 8 all-passes; the sweep is a triangle squared, down from the centre.
  if (type === 5) return Object.assign(timed(LFO_RATES), { depth: v(2) * 0.01232, feedback: v(3) * 0.0061, centre: v(4) / 128 });
  return Object.assign(o, { lp: interp(VINYL_LP, v(1), true), hp: interp(VINYL_HP, v(1)), q: interp(VINYL_Q, v(1)), side: interp(VINYL_SIDE, v(1)), filter: v(1) > 0,
    wobble: (v(2) / 127) * 0.022,                  // seconds the delay wanders over
    crackle: 0.59 * (v(3) / 127) ** 1.35, hiss: 0.00266 * (v(4) / 127) });       // peak; RMS
}
