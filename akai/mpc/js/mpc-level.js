// SPDX-License-Identifier: MPL-2.0
// Mixes a song down as the MPC should play it, to measure how loud it is, and sets its faders to match. No DOM here.
// The mix is a model: velocity squared, faders in dB, balance panning, no effects. It is good for comparing songs with each other.
import { padForNote } from './mpc-format.js?v=20261226f';
import { timeline, usedParts, zoneFor, semitones } from './mpc-song.js?v=20270102ep';

const RATE = 22050;
/** Any sample as { rate, frames, ch: [Float32Array, ...] }: made ones have audio, ready WAVs have wav (16 or 24 bit PCM, or float). */
function pcmOf(s) {
  if (!s.wav) { const n = s.channels ?? 1, frames = s.audio.length / n; return { rate: s.rate, frames, ch: Array.from({ length: n }, (_, c) => Float32Array.from({ length: frames }, (__, i) => s.audio[i * n + c] / 32768)) }; }
  const dv = new DataView(s.wav.buffer, s.wav.byteOffset, s.wav.byteLength);
  let f = null;
  for (let p = 12; p + 8 <= dv.byteLength;) {
    const id = String.fromCharCode(...s.wav.subarray(p, p + 4)), size = dv.getUint32(p + 4, true);
    if (id === 'fmt ') f = { tag: dv.getUint16(p + 8, true), n: dv.getUint16(p + 10, true), rate: dv.getUint32(p + 12, true), bits: dv.getUint16(p + 22, true) };
    if (id === 'data' && f) {
      const b = f.bits / 8, frames = Math.floor(Math.min(size, dv.byteLength - p - 8) / (b * f.n)), at = (i, c) => p + 8 + (i * f.n + c) * b;
      const read = f.bits === 16 ? (o) => dv.getInt16(o, true) / 32768 : f.bits === 24 ? (o) => (dv.getUint16(o, true) + dv.getInt8(o + 2) * 65536) / 8388608 : f.bits === 32 && f.tag === 3 ? (o) => dv.getFloat32(o, true) : null;
      if (!read) break;
      return { rate: f.rate, frames, ch: Array.from({ length: f.n }, (_, c) => Float32Array.from({ length: frames }, (__, i) => read(at(i, c)))) };
    }
    p += 8 + size + (size & 1);
  }
  return { rate: 44100, frames: 0, ch: [new Float32Array(0)] };
}

/** { peak, loud } in dBFS: the highest peak, and the RMS of the loudest 3 seconds. Each sequence is mixed once. */
export function measure(song) {
  const cache = new Map(), pcm = (s) => { if (!cache.has(s)) cache.set(s, pcmOf(s)); return cache.get(s); };
  let peak = 0, loud = 0;
  song.sequences.forEach((_, sequence) => {
    const { list, end } = timeline({ ...song, order: [{ sequence, repeats: 1 }] }), n = Math.ceil((end + 1) * RATE), L = new Float32Array(n), R = new Float32Array(n);
    const jobs = [], open = new Map();                                     // a note in a mute group ends the one before it
    for (const x of list) {
      const drum = x.part.kind === 'drum', z = drum ? x.part.pads.find((p) => p.pad === padForNote(x.note)) : zoneFor(x.part.zones, x.note);
      if (!z) continue;
      const job = { x, z, drum, cut: Infinity, hold: drum && !z.held ? Infinity : x.dur }, group = drum ? (z.choke ? `${x.part.id}#${z.choke}` : null) : x.part.mono ? x.part.id : null;
      if (group) { const o = open.get(group); if (o) o.cut = x.at - o.x.at; open.set(group, job); }
      jobs.push(job);
    }
    for (const { x, z, drum, cut, hold } of jobs) {
      const s = pcm(z.sample), a = s.ch[0], b = s.ch[1] ?? a, loop = z.sample.loop, step = (2 ** (semitones(drum, z, x.note) / 12) * s.rate) / RATE;
      const g = (x.velocity / 127) ** 2 * 10 ** (((x.part.gain ?? 0) + (z.gain ?? 0)) / 20), pan = z.pan ?? x.part.pan ?? 0.5, gl = g * Math.min(1, 2 * (1 - pan)), gr = g * Math.min(1, 2 * pan);
      const from = Math.round(x.at * RATE), held = hold * RATE, rel = Math.max(1, (z.release ?? 0.02) * RATE), stop = Math.min(n - from, cut * RATE, held + rel);
      for (let i = 0, p = 0; i < stop; i++, p += step) {
        if (loop && p >= loop[1]) p = loop[0] + ((p - loop[0]) % (loop[1] - loop[0]));
        const k = p | 0;
        if (k >= s.frames) break;
        const e = i > held ? 1 - (i - held) / rel : 1;
        L[from + i] += a[k] * gl * e; R[from + i] += b[k] * gr * e;
      }
    }
    const w = Math.min(n, RATE * 3);
    let sum = 0;
    for (let i = 0; i < n; i++) {
      peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
      sum += L[i] ** 2 + R[i] ** 2;
      if (i >= w) sum -= L[i - w] ** 2 + R[i - w] ** 2;
      if (i >= w - 1) loud = Math.max(loud, sum / (2 * w));
    }
  });
  return { peak: 20 * Math.log10(peak || 1e-6), loud: 10 * Math.log10(loud || 1e-12) };
}

/** Moves every part's fader by the same amount so that the mix peaks at `peak` dBFS; no fader goes over +6 dB. Returns the new { peak, loud }. */
export function levelTo(song, peak) {
  const used = usedParts(song);
  if (!used.length) return null;
  const now = measure(song), by = Math.min(peak - now.peak, 6 - Math.max(...used.map((p) => p.gain ?? 0)));
  for (const p of song.parts) p.gain = Math.max(-40, (p.gain ?? 0) + by);
  return { peak: now.peak + by, loud: now.loud + by };
}
/** A limiter's gain for a mix: enough to bring the loudest 3 seconds to `loud` dBFS, but never more than `most` dB over the ceiling. */
export const limiterFor = (level, { loud = -8.8, ceiling = -1, most = 6 } = {}) => ({ gain: Math.round(Math.max(ceiling - level.peak, Math.min(loud - level.loud, ceiling - level.peak + most)) * 10) / 10, ceiling });
