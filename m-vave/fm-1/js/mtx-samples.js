// SPDX-License-Identifier: MPL-2.0
// WAV files to MiniTraxFM's sample bank: read, cut, resample, pre-emphasise and encode, as the firmware's own tools do
// (GuinanNo1/fm1-minitrax: tools/sampleio.py and tools/ct2mtx). No DOM here.

// A WAV's samples as mono floats: { rate, x }
export function readWav(buffer) {
  const v = new DataView(buffer), id = (o) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
  if (v.byteLength < 12 || id(0) !== 'RIFF' || id(8) !== 'WAVE') throw new Error('not a WAV file');
  let fmt = null, data = null;
  for (let o = 12; o + 8 <= v.byteLength;) {
    const n = v.getUint32(o + 4, true), k = id(o);
    if (k === 'fmt ' && !fmt) fmt = { kind: v.getUint16(o + 8, true), ch: v.getUint16(o + 10, true), rate: v.getUint32(o + 12, true), bits: v.getUint16(o + 22, true), sub: n >= 26 ? v.getUint16(o + 32, true) : 0 };
    if (k === 'data' && !data) data = [o + 8, Math.min(n, v.byteLength - o - 8)];
    o += 8 + n + (n & 1);
  }
  if (!fmt || !data) throw new Error('not a complete WAV file');
  const kind = fmt.kind === 0xfffe ? fmt.sub : fmt.kind, w = fmt.bits >> 3;
  const get = kind === 3 && w === 4 ? (o) => v.getFloat32(o, true) : kind !== 1 ? null : w === 2 ? (o) => v.getInt16(o, true) / 32768
    : w === 3 ? (o) => (v.getUint16(o, true) | (v.getInt8(o + 2) << 16)) / 8388608 : w === 4 ? (o) => v.getInt32(o, true) / 2147483648 : w === 1 ? (o) => (v.getUint8(o) - 128) / 128 : null;
  if (!get || !fmt.ch) throw new Error(`a WAV format this page does not read (${fmt.bits} bit)`);
  const n = Math.floor(data[1] / (w * fmt.ch)), x = new Float64Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let c = 0; c < fmt.ch; c++) s += get(data[0] + (i * fmt.ch + c) * w); x[i] = s / fmt.ch; }
  return { rate: fmt.rate, x };
}

const peakOf = (x) => { let p = 1e-9; for (const v of x) p = Math.max(p, Math.abs(v)); return p; };
function fade(x, n) { n = Math.min(x.length, n); for (let i = 0; i < n; i++) x[x.length - n + i] *= 1 - (i + 1) / n; return x; }
// The tail under -60 dB off.
export function trimTail(x, rate) {
  const floor = peakOf(x) * 0.001;
  let end = x.length;
  while (end > 1 && Math.abs(x[end - 1]) < floor) end--;
  return fade(x.slice(0, end), Math.floor(rate * 0.005));
}
export const cutAt = (x, rate, secs) => fade(x.slice(0, Math.max(1, Math.floor((secs + 0.02) * rate))), Math.floor(rate * 0.02));

function convolve(x, h) {
  const half = h.length >> 1, out = new Float64Array(x.length);
  for (let i = 0; i < x.length; i++) {
    let s = 0;
    for (let j = Math.max(0, i + half - x.length + 1), to = Math.min(h.length - 1, i + half); j <= to; j++) s += h[j] * x[i + half - j];
    out[i] = s;
  }
  return out;
}
// Down: a windowed-sinc low-pass at 90 % of the new half rate, then linear interpolation.
export function resample(x, from, to) {
  if (from === to || x.length < 2) return x;
  if (to < from) {
    const fc = 0.45 * to / from, half = Math.ceil(8 / fc), m = 2 * half, h = [];
    for (let i = -half; i <= half; i++) { const a = 2 * fc * i, k = (i + half) / m; h.push(2 * fc * (i ? Math.sin(Math.PI * a) / (Math.PI * a) : 1) * (0.42 - 0.5 * Math.cos(2 * Math.PI * k) + 0.08 * Math.cos(4 * Math.PI * k))); }
    const sum = h.reduce((a, b) => a + b, 0);
    x = convolve(x, h.map((v) => v / sum));
  }
  const n = Math.ceil((x.length - 1) * to / from), out = new Float64Array(n);
  for (let k = 0; k < n; k++) { const p = k * from / to, i = Math.min(x.length - 2, Math.floor(p)); out[k] = x[i] + (x[i + 1] - x[i]) * (p - i); }
  return out;
}

// IMA ADPCM (the 1992 standard's tables), a checkpoint every 128 samples
const STEP = [7];
for (const v of [8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767]) STEP.push(v);
const MOVE = [-1, -1, -1, -1, 2, 4, 6, 8];
export function encode(s) {
  const adp = new Uint8Array((s.length + 1) >> 1), ck = new Uint8Array(Math.ceil(s.length / 128) * 4), v = new DataView(ck.buffer);
  let pred = 0, idx = 0;
  for (let i = 0; i < s.length; i++) {
    if (i % 128 === 0) v.setUint32(i >> 5, ((pred & 0xffff) | (idx << 16)) >>> 0, true);
    const step = STEP[idx];
    let left = Math.abs(s[i] - pred), code = s[i] < pred ? 8 : 0, d = step >> 3;
    for (const [bit, sh] of [[4, 0], [2, 1], [1, 2]]) if (left >= step >> sh) { code |= bit; left -= step >> sh; d += step >> sh; }
    pred = Math.max(-32768, Math.min(32767, code & 8 ? pred - d : pred + d));
    idx = Math.max(0, Math.min(88, idx + MOVE[code & 7]));
    adp[i >> 1] |= code << (4 * (i & 1));
  }
  return { adp, ck };
}

// A bank entry's samples as the firmware plays them, for the tests.
export function decode({ adp, n }) {
  const out = new Int16Array(n);
  let pred = 0, idx = 0;
  for (let i = 0; i < n; i++) {
    const c = (adp[i >> 1] >> (4 * (i & 1))) & 15, s = STEP[idx];
    const d = (s >> 3) + (c & 4 ? s : 0) + (c & 2 ? s >> 1 : 0) + (c & 1 ? s >> 2 : 0);
    out[i] = pred = Math.max(-32768, Math.min(32767, c & 8 ? pred - d : pred + d));
    idx = Math.max(0, Math.min(88, idx + MOVE[c & 7]));
  }
  return out;
}

// The playback's linear interpolation dulls the top; this puts it back (sampleio.py EMPHASIS).
const EMPHASIS = [0.0517, -0.21, 1.3362, -0.21, 0.0517].map((v) => v / 1.0196);
// Floats at `rate` as a bank entry (mtx-format.js writeBank), at full level; gain: what brings it back to its own level.
export function bankSample(name, x, rate) {
  const y = convolve(x, EMPHASIS), peak = peakOf(y), s = Int16Array.from(y, (v) => Math.round(v / peak * 30000));
  const clean = name.toLowerCase().replace(/_/g, ' ').replace(/[^a-z0-9 .-]/g, '').trim().slice(0, 11).trim() || 'sample';
  return { entry: { name: clean, n: s.length, ...encode(s), loopStart: 0, loopEnd: 0, root: 60, flags: 0, bars: 0, rate }, gain: peak * 32768 / 30000 };
}
export const bytesFor = (n) => Math.ceil(n / 128) * 4 + Math.ceil(n / 8) * 4;

// What kind of drum a sample is, from its name; null: a loop, a voice, a phrase or nothing known (no stand-in).
const KINDS = [['open hat', 'oh open ohh o-hat ohat openhat'], ['closed hat', 'hh hat ch chh hihat hi-hat'], ['kick', 'kick bd bass-drum kck kik'], ['snare', 'snare sd snr'], ['clap', 'clap cp clp'],
  ['conga', 'conga bongo'], ['tom', 'tom'], ['rim', 'rim rs stick click'], ['cowbell', 'cow bell agogo'], ['tambourine', 'tamb'], ['maracas', 'shak maraca cabasa shk'], ['ride', 'ride'], ['crash', 'crash cym splash china']]
  .map(([kind, words]) => [kind, words.split(' ').map((w) => w.replace(/-/g, ' '))]);
const NOT_DRUMS = ['loop', 'vocal', 'vox', 'voice', 'choir', 'arp', 'melody', 'chord', 'stab', 'hook', 'phrase', 'pad', 'bass', 'break', 'riff', 'fx', 'sweep'];
export function drumKind(name) {
  const n = ` ${name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/bass ?drum/g, 'kick').trim()} `;
  if (NOT_DRUMS.some((w) => n.includes(w))) return null;
  return KINDS.find(([, words]) => words.some((w) => n.includes(` ${w} `) || (w.length > 3 && n.includes(w)) || (w.length === 3 && n.includes(` ${w}`))))?.[0] ?? null;
}
