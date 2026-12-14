// SH4dGM synth tones: a TracksGM patch (novation/circuit/tracksgm/tracksgm_patches.json, 340 bytes) turned
// into SH-4d user tone settings on an INIT tone (SH-4d model, or PCM for pianos/organs/mallets).
// Unit scales are first guesses until checked by ear: cutoff 0-1023 ~ 20 Hz-20 kHz on a log scale
// (Ian 14 Dec: 200 silent, 400 muffled), envelope times 0-1023 ~ 2 ms-10 s on a log scale.
import { setTone, setOscWave, setPcmWave, setToneName } from './sh4d-core.js';

// TracksGM byte offsets (tools/ctpatch.py FIELDS) and its calibrated units.
const T = { poly: 32, porta: 33, octave: 35, w1: 36, pw1: 38, dens1: 40, semi1: 42, cents1: 43, w2: 45, semi2: 51, cents2: 52,
  lvl1: 54, lvl2: 55, noise: 57, ftype: 63, cut: 64, track: 65, res: 66, env2f: 68,
  a1: 70, d1: 71, s1: 72, r1: 73, a2: 75, d2: 76, s2: 77, r2: 78 };
const CUT = [[0, 30], [8, 45], [16, 55], [24, 65], [32, 110], [40, 150], [48, 260], [56, 400], [64, 650], [72, 1100], [80, 1800],
  [88, 2700], [96, 4000], [104, 6500], [112, 10500], [120, 17000], [127, 20000]];
const interp = (x, t) => { for (let i = 1; i < t.length; i++) if (x <= t[i][0]) return t[i - 1][1] + (t[i][1] - t[i - 1][1]) * (x - t[i - 1][0]) / (t[i][0] - t[i - 1][0]); return t.at(-1)[1]; };
const ctHz = (v) => (v >= 40 && v <= 110 ? 650 * 2 ** ((v - 64) / 11.5) : interp(v, CUT));
const ctSec = (v, attack) => (attack ? 0.18 : 0.38) * 10 ** ((v - 64) / 31.5);
export const shCut = (hz) => Math.round(1023 * Math.log2(Math.max(20, hz) / 20) / Math.log2(1000));
export const shTime = (s) => Math.round(1023 * Math.log(Math.max(0.002, s) / 0.002) / Math.log(5000));
// Circuit wave index (ctpatch OSC_WAVES) -> SH-4d OSC wave 1-11.
const wave = (w) => (w === 0 ? 4 : w === 1 ? 3 : w === 12 || w === 13 || w === 15 ? 2 : w === 17 ? 3 : 1);

// Settings for one patch as [field, value] plus oscillator waves; pcmWave picks the PCM model instead.
export function translate(b, { pcmWave = 0 } = {}) {
  const f = [];
  f.push(['octave', b[T.octave] - 64], ['poly', b[T.poly] === 2 ? 1 : 0], ['porta', b[T.porta] > 0 ? 1 : 0]);
  f.push(['osc1', b[T.lvl1]], ['osc2', b[T.lvl2]]);
  f.push(['osc1Coarse', b[T.semi1] - 64], ['osc1Fine', Math.round((b[T.cents1] - 64) * 50 / 63)]);
  f.push(['osc2Coarse', b[T.semi2] - 64], ['osc2Fine', Math.round((b[T.cents2] - 64) * 50 / 63)]);
  const ft = b[T.ftype];
  f.push(['filterType', ft <= 1 ? 0 : ft <= 3 ? 1 : 2], ['cutoff', shCut(ctHz(b[T.cut]))], ['res', Math.round(b[T.res] * 6)]);
  f.push(['filterKybd', Math.round(b[T.track] * 100 / 127)], ['filterEnv', b[T.env2f] - 64]);
  f.push(['ampAttack', shTime(ctSec(b[T.a1], true))], ['ampDecay', shTime(ctSec(b[T.d1]))], ['ampSustain', Math.round(b[T.s1] * 1023 / 127)], ['ampRelease', shTime(ctSec(b[T.r1]))]);
  f.push(['filterAttack', shTime(ctSec(b[T.a2], true))], ['filterDecay', shTime(ctSec(b[T.d2]))], ['filterSustain', Math.round(b[T.s2] * 1023 / 127)], ['filterRelease', shTime(ctSec(b[T.r2]))]);
  if (!pcmWave) f.push(['osc1Fat', Math.round(b[T.dens1] / 2)]);
  if (b[T.noise] && !pcmWave) f.push(['osc3', b[T.noise]]);
  return { fields: f, waves: pcmWave ? [] : [wave(b[T.w1]), wave(b[T.w2]), b[T.noise] ? 11 : 1], pcmWave };
}
// Write a translated tone into user tone n, which must already hold the right INIT tone.
export function writeSynth(svd, n, name, t) {
  setToneName(svd, n, name);
  if (t.pcmWave) { setPcmWave(svd, n, 0, t.pcmWave); setPcmWave(svd, n, 1, t.pcmWave); }
  else t.waves.forEach((w, k) => setOscWave(svd, n, k, w));
  for (const [k, v] of t.fields) setTone(svd, n, k, v);
}
