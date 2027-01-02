// SPDX-License-Identifier: MPL-2.0
// MiniTraxGM's sampled set: a General MIDI instrument as one sample for MiniTraxFM's "sample" engine, cut from the EP_GM
// recording of it (GeneralUser GS; one WAV a program, with key ranges and loops), and the kit's drums at other qualities.
// The engine plays it at any note, in chords, round its loop while a note is held, through the track's own envelope.
// (The kit engine, rytm, can't: a key has one pitch and no loop.) No DOM here: tests/m2mt_sampled_check.mjs runs it.
import { readEpgm, cutZone, zonesOf } from '../../../polyend/tracker/js/tgm.js?v=20261228d';
import { resample, emphasis, toInt16, imaEncode, imaDecode, sampleBytes } from '../circuit2minitrax/js/vendor/loom_samples.js';
import { TP } from '../circuit2minitrax/js/consts.js';
import { LAYOUT as L } from './mtx-format.js?v=20270102a';

export const QUALITIES = [32000, 22050, 16000, 11025, 8000], QUALITY = 22050;
export const RATE = 44100;
const LONGEST = 2.8;                     // seconds of a sound without a loop
const db = (x) => 20 * Math.log10(Math.max(x, 1e-9));

/** the key range to play a part with: nearest to its notes, one octave up counting as more than one down (it shortens the
 *  sound and thins it out). notes: [MIDI note, ...] of the whole part */
export function pickZone(program, notes) {
  const cost = (d) => (d > 0 ? 1.5 * d : -d), zones = zonesOf(program);
  return zones.map((z) => [notes.reduce((n, x) => n + cost(x - z.root), 0), z]).reduce((a, b) => (b[0] < a[0] ? b : a))[1];
}

/** the cut sound before its quality is chosen: { x (floats at 44.1 kHz), loop, root, loud (its loudest 0.2 s, dB) }.
 *  bytes: the program's EP_GM WAV */
export function cutSound(bytes, zone) {
  const { audio, loop } = cutZone(readEpgm(bytes), zone.i), n = loop ? audio.length : Math.min(audio.length, Math.round(LONGEST * RATE));
  const x = Float64Array.from(audio.subarray(0, n), (v) => v / 32768);
  if (n < audio.length) for (let i = 0, k = 0.1 * RATE; i < k; i++) x[n - 1 - i] *= i / k;
  let peak = 1e-9, loud = 0, sum = 0;
  const w = 0.2 * RATE, turn = loop ? loop[1] - loop[0] : 0, at = (i) => (i < n ? x[loop && i >= loop[1] ? loop[0] + ((i - loop[0]) % turn) : i] : loop ? x[loop[0] + ((i - loop[0]) % turn)] : 0);
  for (const v of x) peak = Math.max(peak, Math.abs(v));
  for (let i = 0; i < 0.9 * RATE; i++) { sum += at(i) ** 2 - (i >= w ? at(i - w) ** 2 : 0); loud = Math.max(loud, sum); }
  return { x, loop, root: zone.root, loud: db(Math.sqrt(loud / w) / peak) };
}

/** a cut sound as the FM-1 stores it (mtx-format.js's form), at a quality */
export function store(name, { x, loop, root }, rate) {
  // A loop keeps a whole number of samples, or it would be out of tune: the rate moves by a fraction of a hertz for it.
  let to = rate, lp = null, src = x;
  if (loop) {
    const turn = Math.max(32, Math.round((loop[1] - loop[0]) * rate / RATE));
    to = turn * RATE / (loop[1] - loop[0]);
    const a = Math.ceil(loop[0] * to / RATE);
    lp = [a, a + turn];
    const need = Math.ceil((a + turn + 40) * RATE / to);        // (past the loop's end the sound goes on round it, for the filters)
    src = Float64Array.from({ length: Math.max(need, x.length) }, (_, i) => (i < loop[1] ? x[i] : x[loop[0] + ((i - loop[0]) % (loop[1] - loop[0]))]));
  }
  let s = toInt16(emphasis(resample(src, RATE, to)));
  if (lp) s = s.slice(0, lp[1] + 2);
  return stored(name, s, { loop: lp, root, rate: Math.round(to) });
}
function stored(name, s, { loop = null, root = 60, rate }) {
  const { adpcm, ck } = imaEncode(s);
  return { name: name.toLowerCase().replace(/[^a-z0-9 _.-]/g, '').trim().slice(0, 11) || 'sample', n: s.length, adp: adpcm, ck: new Uint8Array(ck.buffer), loopStart: loop?.[0] ?? 0, loopEnd: loop?.[1] ?? 0, root, flags: 0, bars: 0, rate };
}
/** one of the kit's samples at a lower quality (they are kept at 22.05 kHz) */
export function thinner(smp, rate) {
  if (rate >= smp.rate) return smp;
  return stored(smp.name, toInt16(emphasis(resample(Float64Array.from(imaDecode(smp.adp, smp.n), (v) => v / 32768), smp.rate, rate))), { root: smp.root, rate });
}
export const roomOf = (smp) => sampleBytes(smp.n);
/** a stored sample's sound as it comes back off the FM-1: floats at its own rate */
export const heard = (smp) => Float32Array.from(imaDecode(smp.adp, smp.n), (v) => v / 32768);

// ---------- the track's settings ----------
const seconds = (v) => 0.001 * 2 ** ((v / 127) * 13.2877124);      // (synth.c env_seconds)
const knobFor = (secs) => { let best = 0; for (let v = 0; v < 128; v++) if (Math.abs(Math.log(seconds(v) / secs)) < Math.abs(Math.log(seconds(best) / secs))) best = v; return best; };
// MiniTraxGM's sounds are levelled to the same loudness; LOUD_DB is a sample's, at VOLUME, that gives it.
const LOUD_DB = -11, VOLUME = 100;
/** the sample engine on a track: [[parameter, value]]. place: the sample's in the bank; release: the program's in trackergm.json (ms, a straight
 *  line there: ours falls 60 dB in 2.7 times that);
 *  level, reverb: the track's */
export function sampledPairs({ place, cut, release, level, reverb = 20 }) {
  return Object.entries({
    ENGINE: L.EG_SAMPLE, E1: L.firstSample + place, E2: 0, E3: 127, E4: cut.loop ? 1 : 0, VMODE: 0, PORTA: 0, BEND: 2, VOLUME,
    A: 0, D: 64, S: 127, R: knobFor(Math.max(0.03, Math.min(4, 0.0027 * release))), FA: 0, FD: 64, FS: 127, FR: 64, CUT: 127, RES: 0, FENV: 64, KTRK: 64, FTYPE: 2,
    SEND1: 0, SEND2: reverb, LTYPE: 0, LSPEED: 3, LAMT: 64, LDEST: 2, LX: 0, LX2: 1, CTYPE: 0, CAMT: 64, CTONE: 64, CMIX: 127, X1: 0, X2: 0, X3: 0, X4: 0, OCT: 2,
    LEVEL: Math.max(1, Math.min(127, Math.round(level * 10 ** ((LOUD_DB - cut.loud) / 60)))),
  }).map(([k, v]) => [TP[k], v]);
}
