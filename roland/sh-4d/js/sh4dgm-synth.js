// SH4dGM synth tones: a TracksGM patch (novation/circuit/tracksgm/tracksgm_patches.json, 340 bytes) turned
// into SH-4d user tone settings on an INIT tone (SH-4d model, or PCM for pianos/organs/mallets).
// Unit scales are guesses tuned by ear. Test 1 (Ian, 14 Dec): too dark and too short everywhere (piano a
// dull thud, bass filtered almost to a sine), breath noise inaudible, string detune too wide. Test 2:
// cutoff 0-1023 ~ 20 Hz-5 kHz log, times 0-1023 ~ 2 ms-4 s log, res and filter env softer, noise x3,
// detune halved, PCM tones with the filter open (the samples carry their own tone). Test 5: bass still
// muffled: KYBD 100 dropped the cutoff 2 octaves at C2, so filter tracking is now scaled to 30.
import { setTone, setOscWave, setPcmWave, setToneName, setPartialOn } from './sh4d-core.js';

// TracksGM byte offsets (tools/ctpatch.py FIELDS) and its calibrated units.
const T = { poly: 32, porta: 33, octave: 35, w1: 36, pw1: 38, dens1: 40, semi1: 42, cents1: 43, w2: 45, semi2: 51, cents2: 52,
  lvl1: 54, lvl2: 55, noise: 57, ftype: 63, cut: 64, track: 65, res: 66, env2f: 68,
  a1: 70, d1: 71, s1: 72, r1: 73, a2: 75, d2: 76, s2: 77, r2: 78 };
const CUT = [[0, 30], [8, 45], [16, 55], [24, 65], [32, 110], [40, 150], [48, 260], [56, 400], [64, 650], [72, 1100], [80, 1800],
  [88, 2700], [96, 4000], [104, 6500], [112, 10500], [120, 17000], [127, 20000]];
const interp = (x, t) => { for (let i = 1; i < t.length; i++) if (x <= t[i][0]) return t[i - 1][1] + (t[i][1] - t[i - 1][1]) * (x - t[i - 1][0]) / (t[i][0] - t[i - 1][0]); return t.at(-1)[1]; };
const ctHz = (v) => (v >= 40 && v <= 110 ? 650 * 2 ** ((v - 64) / 11.5) : interp(v, CUT));
const ctSec = (v, attack) => (attack ? 0.18 : 0.38) * 10 ** ((v - 64) / 31.5);
// Calibrated 14 Dec 2026 from Ian's recordings (tools/calibrate_sh4d.py, INIT saw at C3, CC sweeps):
// cutoff CC 64 ~ 260 Hz, 80 ~ 650 Hz, 96 ~ 2 kHz, 112 ~ 6 kHz (about 8.5 CC per octave); stored value
// assumed CC x 1023/127. Times: amp attack to 90 %, decay/release to -20 dB.
const CC2STORED = 1023 / 127;
// OSC level sliders (calibrate_sh4d.py osc1 sweep, 14 Dec): output follows a squared law, about -12 dB per
// halving (CC 127 -15.5 dBFS RMS, 64 -27.5, 32 -39.5, 16 -51.6). The Circuit's osc levels are taken as
// linear amplitude, so the slider value is 127 x sqrt(level / 127) to keep the same mix in dB.
// Filter envelope depth (fdepth sweep, cutoff CC 40, sustain 127): centre CC 64 = none, and the cutoff
// moves by about d^2/32 cutoff-CC steps for depth d (d +16 -> +8, +32 -> +30, +48 -> open). The Circuit's
// depth is taken as linear (+63 sweeps the whole range, ~2 cutoff steps per unit), so d = 8 sqrt(|depth|).
export const shEnv = (v) => Math.sign(v) * Math.min(63, Math.round(8 * Math.sqrt(Math.abs(v))));
// Amp sustain is linear in amplitude (asus sweep: 6 dB per halving), so it is copied as is. Part level
// (CC 7) is squared law like the OSC sliders, the same law as GM CC 7, so MIDI CC 7 maps 1:1.
export const shLevel = (v) => Math.round(127 * Math.sqrt(Math.max(0, Math.min(127, v)) / 127));
export const shCut = (hz) => Math.round(Math.max(0, Math.min(127, 80 + 8.5 * Math.log2(Math.max(20, hz) / 654))) * CC2STORED);
const ATK = [[0, 0.015], [16, 0.065], [32, 0.115], [48, 0.195], [64, 0.315], [80, 0.465], [96, 1.065], [112, 3.2], [127, 3.6]];
const DEC = [[0, 0.005], [16, 0.035], [32, 0.07], [48, 0.12], [64, 0.195], [80, 0.295], [96, 0.615], [112, 2.22], [127, 8]];
const ccFor = (sec, table) => { const t = table.map(([c, x]) => [x, c]); return Math.round(interp(Math.max(t[0][0], sec), t)); };
export const shTime = (s, attack = false) => Math.round(Math.min(127, ccFor(s, attack ? ATK : DEC)) * CC2STORED);
// Circuit wave index (ctpatch OSC_WAVES) -> SH-4d OSC wave 1-11.
const wave = (w) => (w === 0 ? 4 : w === 1 ? 3 : w === 12 || w === 13 || w === 15 ? 2 : w === 17 ? 3 : 1);

// Settings for one patch as [field, value] plus oscillator waves; pcmWave picks the PCM model instead.
export function translate(b, { pcmWave = 0, keepEnv = false, noiseCap = 127 } = {}) {
  const f = [];
  f.push(['octave', b[T.octave] - 64], ['poly', b[T.poly] === 2 ? 1 : 0], ['porta', b[T.porta] > 0 ? 1 : 0]);
  // Porta Time: INIT 73 was too slow (Ian, 15 Dec: 20 % less).
  if (b[T.porta] > 0) f.push(['portaTime', 58]);
  if (!pcmWave) f.push(['cutoffVelo', 25]);   // brighter when played harder (backup-9 field; amp velo sense stays INIT 50)
  f.push(['osc1', shLevel(b[T.lvl1])], ['osc2', shLevel(b[T.lvl2])]);
  f.push(['osc1Coarse', b[T.semi1] - 64], ['osc1Fine', Math.round((b[T.cents1] - 64) * 50 / 63)]);
  f.push(['osc2Coarse', b[T.semi2] - 64], ['osc2Fine', Math.round((b[T.cents2] - 64) * 25 / 63)]);
  const ft = b[T.ftype];
  f.push(['filterType', ft <= 3 ? 0 : 2], ['cutoff', shCut(ctHz(b[T.cut]))], ['res', Math.round(b[T.res] * 4)]);
  // The SH-4d band-pass is far quieter than the Circuit's (Ian 15 Dec: 023, 069, 070, 077, 093, 106, 107, 112
  // almost inaudible even at full Level), so Circuit band-pass patches use the low-pass, at full Level.
  if (ft >= 4) f.push(['level', 127]);   // high-pass tones lose level too (101)
  if (ft === 2 || ft === 3) f.push(['level', 127], ['res', Math.min(Math.round(b[T.res] * 4), 60)]);
  f.push(['filterKybd', Math.round(b[T.track] * 30 / 127)], ['filterEnv', shEnv(b[T.env2f] - 64)]);
  f.push(['ampAttack', shTime(ctSec(b[T.a1], true), true)], ['ampDecay', shTime(ctSec(b[T.d1]))], ['ampSustain', Math.round(b[T.s1] * 1023 / 127)], ['ampRelease', shTime(ctSec(b[T.r1]))]);
  f.push(['filterAttack', shTime(ctSec(b[T.a2], true), true)], ['filterDecay', shTime(ctSec(b[T.d2]))], ['filterSustain', Math.round(b[T.s2] * 1023 / 127)], ['filterRelease', shTime(ctSec(b[T.r2]))]);
  if (!pcmWave) f.push(['osc1Fat', Math.round(b[T.dens1] / 2)]);
  if (b[T.noise] && !pcmWave) f.push(['osc3', Math.min(noiseCap, shLevel(b[T.noise] * 3))]);
  if (pcmWave) f.push(['cutoff', 1023], ['res', 0], ['filterEnv', 0]);
  if (pcmWave && !keepEnv) f.push(['ampDecay', 1000], ['ampSustain', 250]);   // keys; mallets keep the patch's envelope
  return { fields: f, waves: pcmWave ? [] : [wave(b[T.w1]), wave(b[T.w2]), b[T.noise] ? 11 : 1], pcmWave };
}
// Write a translated tone into user tone n, which must already hold the right INIT tone.
export function writeSynth(svd, n, name, t) {
  setToneName(svd, n, name);
  for (let k = 0; k < 4; k++) setPartialOn(svd, n, k);   // INIT has OSC 2-4 switched off
  if (t.pcmWave) { setPcmWave(svd, n, 0, t.pcmWave); setPcmWave(svd, n, 1, t.pcmWave); }
  else t.waves.forEach((w, k) => setOscWave(svd, n, k, w));
  for (const [k, v] of t.fields) setTone(svd, n, k, v);
}
