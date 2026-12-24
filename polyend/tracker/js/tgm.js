// SPDX-License-Identifier: MPL-2.0
// TrackerGM: General MIDI sounds as Tracker instruments (.pti), cut from the EP_GM recordings of GeneralUser GS
// (one WAV per GM program, with key ranges and loops) and from TrackerGM's own drum kits (pack/kits/).
// data/trackergm.json (tools/make_trackergm.py) has each key range and its level. No DOM here: the pages and tests share it.
import { readWav } from '../../../teenage-engineering/ep/js/epproject.js?v=20261204c';
import { writePti, frameToPoint, pointToFrame, defaultInstrument, PLAY_MODE, FIRST_BEAT_SLICE_NOTE, ROOT_NOTE } from './ptfile.js?v=20261224t';

export const PACK_VERSION = '0.1';
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** Note names as the Tracker shows them: 60 is C5. */
export const trackerNote = (n) => `${NOTES[n % 12]}${Math.floor(n / 12)}`;
const num = (n) => String(n).padStart(3, '0');

// ---------- levels ----------
// The Tracker's volume scale (ampLogValues in the firmware): 50 is 0 dB, each step about 0.48 dB, 1 is -24 dB, 100 +24 dB.
export const VOLUME_DB = 0.48;
export const volumeFor = (db) => Math.max(1, Math.min(100, Math.round(50 + db / VOLUME_DB)));
export const volumeGain = (v) => (v <= 0 ? 0 : 10 ** ((Math.min(100, v) - 50) * VOLUME_DB / 20));
/** A gain in trackergm.json that plays at volume 50 when an instrument is played by hand. */
export const PACK_REF = -17;

// ---------- key ranges ----------
// A program's key ranges: [{ lo, hi, root, frames, looped, gain }]
export const zonesOf = (p) => p.zones.map(([lo, hi, root, frames, looped, gain], i) => ({ i, lo, hi, root, frames, looped: !!looped, gain }));
export const zoneFor = (p, note) => {
  const z = zonesOf(p), dist = (x) => Math.max(0, x.lo - note, note - x.hi);
  return z.reduce((a, b) => (dist(b) < dist(a) ? b : a));
};
// The one range the pack's single instrument uses: where the instrument is usually played.
const HOME = (pc) => (pc >= 33 && pc <= 40 ? 43 : pc === 44 || pc === 59 || pc === 48 ? 47 : pc === 10 || pc === 73 || pc === 79 ? 79 : pc === 74 || pc === 41 || pc === 57 ? 69 : 60);
export const homeZone = (p) => zoneFor(p, HOME(p.program));

export function readEpgm(bytes) {
  const w = readWav(bytes);
  if (w.channels !== 1 || w.rate !== 44100 || !w.tnge?.regions) throw new Error('Not an EP_GM sound.');
  return { pcm: toInt16(w.pcm), regions: w.tnge.regions };
}
export function readKit(bytes) { return toInt16(readWav(bytes).pcm); }
function toInt16(b) {
  const out = new Int16Array(b.length >> 1), dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (let i = 0; i < out.length; i++) out[i] = dv.getInt16(2 * i, true);
  return out;
}

const TAIL = 300;                                   // frames kept after a loop: the firmware looks 64 past a point
/**
 * One key range as { audio, loop: [start, end] | null }. The Tracker's Snap to zero moves a loop point to the nearest
 * zero crossing, which would change the loop's length, so both ends are moved on together (the loop repeats, so nothing
 * is lost) to the quietest crossing, and the audio is padded until both frames can be reached by a 16-bit point.
 */
export function cutZone(wav, i) {
  const r = wav.regions[i], s = wav.pcm.subarray(r['sample.start'], r['sample.end']);
  if (!(r['sound.loopstart'] >= 0 && r['sound.loopend'] > r['sound.loopstart'])) return { audio: s.slice(), loop: null };
  const a = r['sound.loopstart'] - r['sample.start'], b = r['sound.loopend'] - r['sample.start'], n = b - a;
  const at = (k) => (k < b ? s[k] : s[a + ((k - a) % n)]);
  let best = 0, low = Infinity;
  for (let d = 0; d < Math.min(n, 6000) && low > 0; d++) {
    const v = at(a + d);
    if (at(a + d - 1) <= 0 && at(a + d + 1) > 0 && Math.abs(v) < low) { low = Math.abs(v); best = d; }
  }
  const loop = [a + best, b + best];
  for (let len = loop[1] + TAIL; ; len++) {
    if (!loop.every((f) => pointToFrame(frameToPoint(f, len).point, len) === f)) continue;
    const audio = new Int16Array(len);
    for (let k = 0; k < len; k++) audio[k] = at(k);
    for (const f of loop) audio[f] = 0;             // (a few steps from 0 already: the crossing the firmware looks for)
    return { audio, loop };
  }
}

/** The Tracker plays a sample at its own pitch on C5 (60). Tune covers 24 semitones; Tune resample, which the firmware adds to it, the rest. */
export function tuneFor(root) {
  const t = ROOT_NOTE - root, tune = Math.max(-24, Math.min(24, t));
  return { tune, tuneResample: t - tune };
}

/** The settings of one key range as a Tracker instrument. opts: { name, volume, panning, reverbSend } */
export function zoneInstrument(p, zone, cut, opts = {}) {
  const env = defaultInstrument().envelope, len = cut.audio.length;
  env[0] = { ...env[0], attack: 0, release: p.release };
  const ins = { fileName: opts.name ?? `${num(p.program)} ${p.name}`, envelope: env, ...tuneFor(zone.root), volume: opts.volume ?? volumeFor(zone.gain - PACK_REF),
    panning: opts.panning ?? 50, reverbSend: opts.reverbSend ?? 0, playMode: cut.loop ? PLAY_MODE.loopForward : PLAY_MODE.oneShot };
  if (cut.loop) [ins.loopPoint1, ins.loopPoint2] = cut.loop.map((f) => frameToPoint(f, len).point);
  return ins;
}

// ---------- drum kits ----------
export const KIT_FIRST = 35, KIT_LAST = 81;
/** The Tracker note that plays a GM drum on a TrackerGM kit: slice n is on note 24 + n. */
export const kitNote = (gm) => FIRST_BEAT_SLICE_NOTE + gm - KIT_FIRST;
export const kitFor = (tgm, program) => tgm.kits.find((k) => k.gs === program) ?? tgm.kits.findLast((k) => k.gs <= Math.max(0, program)) ?? tgm.kits[0];
const STUB = 441;                                   // what a left-out drum keeps: 10 ms of silence, so the others stay on their notes
/** A kit's audio and slice points; keep: the GM drums to include (null: all). */
export function cutKit(kit, pcm, keep = null) {
  const parts = kit.starts.slice(0, -1).map((s, i) => (!keep || keep.has(kit.first + i) ? pcm.subarray(s, kit.starts[i + 1]) : new Int16Array(STUB)));
  const len = parts.reduce((n, x) => n + x.length, 0), audio = new Int16Array(len), slices = [];
  let at = 0;
  for (const x of parts) {
    audio.set(x, at);
    let { point } = frameToPoint(at, len);          // never late; a few frames early falls in the silence between drums
    while (point > 0 && pointToFrame(point, len) > at) point--;
    slices.push(point);
    at += x.length;
  }
  return { audio, slices, loop: null };
}
export const kitFrames = (kit, keep = null) => kit.starts.slice(0, -1).reduce((n, s, i) => n + (!keep || keep.has(kit.first + i) ? kit.starts[i + 1] - s : STUB), 0);
export function kitInstrument(kit, cut, opts = {}) {
  const env = defaultInstrument().envelope;
  env[0] = { ...env[0], attack: 0 };
  return { fileName: opts.name ?? `${num(kit.gs + 1)} ${kit.name}`, envelope: env, volume: opts.volume ?? volumeFor(kit.gain - PACK_REF), panning: opts.panning ?? 50,
    reverbSend: opts.reverbSend ?? 0, playMode: PLAY_MODE.beatSlice, slices: cut.slices };
}

// ---------- the pack ----------
export const programName = (p) => `${num(p.program)} ${p.name}`;
export const kitName = (k) => `${num(k.gs + 1)} ${k.name}`;
export const zoneName = (p, z) => `${programName(p)} ${trackerNote(z.lo)}-${trackerNote(Math.min(z.hi, 119))}`.slice(0, 31);
export function programPti(p, wav, zone = homeZone(p), name = programName(p)) {
  const cut = cutZone(wav, zone.i);
  return writePti(zoneInstrument(p, zone, cut, { name }), cut.audio);
}
export function kitPti(kit, pcm) { const cut = cutKit(kit, pcm); return writePti(kitInstrument(kit, cut), cut.audio); }
