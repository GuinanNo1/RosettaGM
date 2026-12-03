// Circuit Rhythm sample macros <-> Circuit Tracks drum knobs, from calibration set 9 (3 Dec 2026):
// both devices recorded on Ian's Flow 8 playing the same 1.8 s test samples (a C4 sine and white
// noise), one hit per value 0, 8, ... 112, 127 (SWEEPS packs; method in docs/circuit-rhythm-format.md).
//
// Rhythm macros: Tune, Start, Length, Slope, Distortion, HP, LP, Resonance (lanes 0-7).
// Tracks drum knobs: Pitch, Decay, Distortion, EQ.
//   Tune       -> Pitch: by semitones (Rhythm 0.2 semitone per step, +-12; Tracks playback rate
//                 0.25 + 0.75 x value / 64, so -24 to +9.55 semitones).
//   Slope < 64 -> Decay: by the time to fade 30 dB. Slope > 64 (an attack) has no Tracks equivalent.
//   Distortion -> Distortion: the same value (harmonics within ~2 dB on the sine at every value;
//                 the Tracks adds ~2 dB more level at full).
//   HP, LP     -> EQ (a gentle tilt): closest shape, one filter at a time; the Tracks can't follow
//                 an LP below 104 or an HP above 48 closely.
//   Start, Length, Resonance: no Tracks equivalent.

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// Piecewise-linear lookup in [[x, y], ...] sorted by x.
function interp(pts, x) {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    if (x <= pts[i][0]) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; return y0 + (y1 - y0) * (x - x0) / (x1 - x0); }
  }
  return pts[pts.length - 1][1];
}

export const DEFAULTS = { tune: 64, start: 0, length: 127, slope: 64, distortion: 0, hp: 0, lp: 127, resonance: 0 };

// ---- Tune / Pitch
// Rhythm Tune: semitones = 0.2 x (Tune - 64), capped at +-12 (measured 2 Dec 2026).
export const rhythmTuneSemis = (tune) => clamp(0.2 * (tune - 64), -12, 12);
export const rhythmTuneFromSemis = (s) => clamp(Math.round(64 + 5 * s), 4, 124);   // 0-4 and 124-127 are all -12 / +12
// Tracks drum Pitch: playback rate 0.25 + 0.75 x value / 64 (exact to 0.1% at every value measured).
export const tracksPitchRate = (v) => 0.25 + 0.75 * v / 64;
export const tracksPitchSemis = (v) => 12 * Math.log2(tracksPitchRate(v));
// { value, exact } - exact is false when the pitch is above what the Tracks reaches (+9.55 semitones).
export function tracksPitchFromSemis(s) {
  const v = 64 * (2 ** (s / 12) - 0.25) / 0.75;
  return { value: clamp(Math.round(v), 0, 127), exact: v <= 127.5 };
}
export const tuneToPitch = (tune) => tracksPitchFromSemis(rhythmTuneSemis(tune));
// The reverse (Tracks -> Rhythm): { value, exact } - exact is false below -12 semitones (Pitch < 21).
export function pitchToTune(v) {
  const s = tracksPitchSemis(v);
  return { value: rhythmTuneFromSemis(s), exact: s >= -12.05 };
}

// ---- Slope / Decay: seconds for the sine to fade 30 dB from its peak
const RHYTHM_SLOPE_FADE = [[0, 0.031], [8, 0.092], [16, 0.163], [24, 0.314], [32, 0.643], [40, 1.341], [48, 2.7]];
const TRACKS_DECAY_FADE = [[0, 0.062], [8, 0.083], [16, 0.106], [24, 0.148], [32, 0.188], [40, 0.257], [48, 0.337],
  [56, 0.444], [64, 0.61], [72, 0.778], [80, 1.078], [88, 1.381], [96, 1.8]];   // 96 and up: no fade in 1.8 s
const log = Math.log;
// { value, exact } - exact is false for an attack (Slope > 64), and for a fade shorter than the
// Tracks' shortest (Slope below ~4).
export function slopeToDecay(slope) {
  if (slope >= 48) return { value: 127, exact: slope <= 64 };
  const t = interp(RHYTHM_SLOPE_FADE.map(([v, s]) => [v, log(s)]), slope);   // log seconds
  if (t <= log(TRACKS_DECAY_FADE[0][1])) return { value: 0, exact: t >= log(TRACKS_DECAY_FADE[0][1] * 0.8) };
  const inv = TRACKS_DECAY_FADE.map(([v, s]) => [log(s), v]);
  if (t >= inv[inv.length - 1][0]) return { value: 127, exact: true };
  return { value: Math.round(interp(inv, t)), exact: true };
}

// ---- Distortion: the same value
export const distortionToDistortion = (v) => ({ value: clamp(Math.round(v), 0, 127), exact: true });

// ---- HP / LP -> EQ (64 = flat). Closest Tracks EQ curve (shape over 50 Hz-16 kHz) to each filter.
const LP_EQ = [[0, 0], [96, 0], [104, 35], [112, 56], [127, 64]];
const HP_EQ = [[0, 64], [8, 65], [16, 67], [24, 73], [32, 84], [40, 107], [48, 127], [127, 127]];
export function filtersToEq(hp = 0, lp = 127) {
  const off = (interp(LP_EQ, lp) - 64) + (interp(HP_EQ, hp) - 64);
  return { value: clamp(Math.round(64 + off), 0, 127), exact: lp >= 104 && hp <= 48 };
}

// A Rhythm track's macros (settings or one step's locks merged over them) as Tracks drum knobs.
// macros: { tune, start, length, slope, distortion, hp, lp, resonance } (missing = default).
// Returns { pitch, decay, distortion, eq, lost: [macro names with no Tracks equivalent or out of range] }.
export function drumKnobs(macros) {
  const m = { ...DEFAULTS, ...macros };
  const lost = [];
  const p = tuneToPitch(m.tune); if (!p.exact) lost.push('tune');
  const d = slopeToDecay(m.slope); if (!d.exact) lost.push('slope');
  const e = filtersToEq(m.hp, m.lp); if (!e.exact) lost.push(m.lp < 104 ? 'lp' : 'hp');
  for (const k of ['start', 'length', 'resonance']) if (m[k] !== DEFAULTS[k]) lost.push(k);
  return { pitch: p.value, decay: d.value, distortion: distortionToDistortion(m.distortion).value, eq: e.value, lost };
}
