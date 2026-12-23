// The waveform editor's sums (RhythmDECK 0.10): audio in and out of a WAV, and the edits. All work
// on a Float32Array of mono 48 kHz audio and return a new one; positions are samples. No page code.
import { wavBytes, RATE } from '../c2c/render.js';

export { RATE };
const PEAK = 0.99;                        // Normalise: just under full scale (-0.1 dB)
const SILENCE_DB = -60;                   // Trim silence: this far under the sample's peak
const HEAD = 0.001, TAIL = 0.01;          // seconds kept around the sound

// A 16-bit mono WAV (what toRhythmSample gives). 32767 both ways, so unedited audio comes back the same.
export function waveOf(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let o = 12; o + 8 <= bytes.length;) {
    const size = v.getUint32(o + 4, true);
    if (v.getUint32(o) === 0x64617461) {   // 'data'
      const n = Math.min(size, bytes.length - o - 8) >> 1, x = new Float32Array(n);
      for (let i = 0; i < n; i++) x[i] = v.getInt16(o + 8 + i * 2, true) / 32767;
      return x;
    }
    o += 8 + size + (size & 1);
  }
  return new Float32Array(0);
}
export const bytesOf = (x) => wavBytes(x);

export function peakOf(x, a = 0, b = x.length) {
  let p = 0;
  for (let i = a; i < b; i++) { const v = Math.abs(x[i]); if (v > p) p = v; }
  return p;
}
export const toDb = (v) => (v > 0 ? 20 * Math.log10(v) : -Infinity);

const part = (x, a, b, fn) => { const y = x.slice(); for (let i = a; i < b; i++) y[i] = fn(x[i], i); return y; };
export const crop = (x, a, b) => x.slice(a, b);
export function cut(x, a, b) { const y = new Float32Array(x.length - (b - a)); y.set(x.subarray(0, a)); y.set(x.subarray(b), a); return y; }
export const silence = (x, a, b) => part(x, a, b, () => 0);
export const fadeIn = (x, a, b) => part(x, a, b, (v, i) => v * ((i - a) / Math.max(1, b - a)));
export const fadeOut = (x, a, b) => part(x, a, b, (v, i) => v * ((b - 1 - i) / Math.max(1, b - a)));
export const reverse = (x, a, b) => { const y = x.slice(); y.subarray(a, b).reverse(); return y; };
// Louder by db, but never so loud that it clips: { x, db (what was applied) }.
export function gain(x, a, b, db) {
  const peak = peakOf(x, a, b), room = peak > 0 ? Math.max(0, toDb(1 / peak)) : 0;
  const d = Math.min(db, room), g = 10 ** (d / 20);
  return { x: d ? part(x, a, b, (v) => v * g) : x, db: d };
}
export function normalise(x, a, b) {
  const peak = peakOf(x, a, b), g = peak > 0 ? PEAK / peak : 1;
  return { x: Math.abs(g - 1) > 0.001 ? part(x, a, b, (v) => v * g) : x, db: toDb(g) };
}

// The nearest place the wave goes through zero, within 5 ms; else the position itself. Cuts there don't click.
export function nearZero(x, at, reach = Math.round(RATE * 0.005)) {
  if (at <= 0 || at >= x.length) return Math.max(0, Math.min(x.length, at));
  const zero = (i) => i > 0 && i < x.length && (x[i] === 0 || (x[i - 1] < 0) !== (x[i] < 0));
  for (let d = 0; d <= reach; d++) { if (zero(at - d)) return at - d; if (zero(at + d)) return at + d; }
  return at;
}
// Where the sound starts and ends: [a, b), or null when all of it is silent.
export function soundBounds(x) {
  const floor = peakOf(x) * 10 ** (SILENCE_DB / 20);
  if (!floor) return null;
  let a = 0, b = x.length;
  while (a < b && Math.abs(x[a]) < floor) a++;
  while (b > a && Math.abs(x[b - 1]) < floor) b--;
  return [Math.max(0, a - Math.round(HEAD * RATE)), Math.min(x.length, b + Math.round(TAIL * RATE))];
}

// Lowest and highest value in each of `width` columns over [from, to), for drawing.
export function columns(x, from, to, width) {
  const lo = new Float32Array(width), hi = new Float32Array(width), per = (to - from) / width;
  for (let c = 0; c < width; c++) {
    const i0 = Math.max(0, Math.floor(from + c * per)), i1 = Math.min(x.length, Math.max(i0 + 1, Math.ceil(from + (c + 1) * per)));
    let l = Infinity, h = -Infinity;
    for (let i = i0; i < i1; i++) { const v = x[i]; if (v < l) l = v; if (v > h) h = v; }
    lo[c] = l === Infinity ? 0 : l; hi[c] = h === -Infinity ? 0 : h;
  }
  return { lo, hi };
}
