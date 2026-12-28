// SPDX-License-Identifier: MPL-2.0
// Dirtywave M8 files: songs (.m8s), instruments (.m8i) and the WAVs they play. Runs in browsers and Node; no DOM here.
// The layout is in docs/m8-file-format.md. It comes from the MIT-licensed m8-file-parser (Alex Charlton, Twinside), and a song
// is written over an empty one saved by an M8 with firmware 6.2 (data/m8-template.json), so what we don't set stays as the M8 had it.

export const TRACKS = 8, ROWS = 16, MAX_PHRASES = 255, MAX_CHAINS = 255, MAX_INSTRUMENTS = 128, SONG_ROWS = 256;
export const TICKS = 6;                              // a step of the default groove, 24 ticks a quarter note
export const C4 = 36;                                // the M8's C-4: a sample plays at its own speed
export const NOTE_OFF = 0x80, NONE = 0xff, MAX_V = 0x7f, DRY = 0xc0;

// ---------- levels and times, measured in the M8 app on 28 Dec 2026 (docs/m8-file-format.md) ----------
// V: dB below 7F at every eighth step. Under 8 it is a straight gain.
const V_DB = [-43.65, -37.62, -31.71, -26.76, -22.66, -19.2, -16.21, -13.61, -11.29, -9.2, -7.31, -5.58, -3.99, -2.51, -1.13, 0].map((db, i) => [i === 15 ? 127 : (i + 1) * 8, db]);
export const gainOfV = (v) => {
  if (v <= 8) return (v / 8) * 10 ** (V_DB[0][1] / 20);
  const i = Math.max(1, V_DB.findIndex(([x]) => x >= v)), [a, da] = V_DB[i - 1], [b, db] = V_DB[i];
  return 10 ** ((da + ((db - da) * (v - a)) / (b - a)) / 20);
};
const V_GAIN = Array.from({ length: MAX_V + 1 }, (_, v) => gainOfV(v));
export const vFor = (gain) => { let best = 1; for (let v = 2; v <= MAX_V; v++) if (Math.abs(V_GAIN[v] - gain) < Math.abs(V_GAIN[best] - gain)) best = v; return best; };
// DRY, the sends and the mixer's volumes: 0.24 dB a step.
const STEP_DB = 0.2397;
// A full send (127) gives a held sound a reverb about as strong as the Circuit's, and a first echo as loud as the dry sound.
const FULL = { reverb: 0xc0, delay: 0xe6 };
export const sendFor = (kind, v) => (v > 0 ? Math.max(1, Math.min(0xff, Math.round(FULL[kind] + (20 * Math.log10(Math.min(127, v) / 127)) / STEP_DB))) : 0);
// An envelope's release falls evenly in dB, 60 dB in 0.2 s at 0x60 and 3.68 times as long every 48 steps, whatever the tempo.
// Our sounds' releases are straight fades; one of 3.5 times the length to -60 dB sounds as long.
export const releaseFor = (sec) => Math.max(1, Math.min(0xff, Math.round(96 + (48 * Math.log(Math.max(1e-4, sec * 3.5) / 0.2)) / Math.log(3.68))));
export const FX = { DEL: 0x02, KIL: 0x05, TPO: 0x18, OFF: 0x1a };
const AT = { groove: 0xee, song: 0x2ee, phrases: 0xaee, chains: 0x9a5e, tables: 0xba3e, instruments: 0x13a3e, eq: 0x1ad5e, master: 206, delay: 0x1a5ca };
const INS = 215, STEP = 9, HEAD = 14;
const MIX = { 0: 23, 1: 23, 2: 24, 4: 51, 5: 30 };      // where each kind of instrument (wave, macro, sampler, FM, hyper) has its filter, amp and mixer
const PLAY = { once: 0, loop: 2 };
const NOTES = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'];
export const m8Note = (n) => `${NOTES[n % 12]}${(Math.floor(n / 12) + 1).toString(16).toUpperCase()}`;

/** Text an M8 name can show. */
export const m8Name = (s, max = 12, or = 'SONG') => {
  const t = String(s ?? '').normalize('NFKD').replace(/[^\x20-\x7e]/g, '').replace(/[^A-Za-z0-9 _#+-]/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase().slice(0, max).trim();
  return t || or;
};
/** A file name that is safe on the card. */
export const fileName = (s, max = 40, or = 'Sample') => String(s ?? '').normalize('NFKD').replace(/[^\x20-\x7e]/g, '').replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim().slice(0, max).replace(/[. ]+$/, '') || or;
const put = (b, at, len, text) => { b.fill(0, at, at + len); for (let i = 0; i < Math.min(len, text.length); i++) b[at + i] = text.charCodeAt(i) & 0x7f; };
const text = (b, at, len) => { let s = ''; for (let i = 0; i < len && b[at + i] && b[at + i] !== 0xff; i++) s += String.fromCharCode(b[at + i]); return s; };

export async function readTemplate(json) {
  const raw = Uint8Array.from(atob(json.gzip), (c) => c.charCodeAt(0));
  return new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}

/**
 * A sampler instrument's 215 bytes. ins: { name, path, loop, slices, release (seconds), held, pan 0..1, reverb, delay 0..127 }
 * held: an ADSR on the volume, so that OFF fades the sound over its release; else no envelope and the sample rings out.
 * The loop and the slices themselves are markers in the WAV: the M8 uses a file's loop only with LOOP ST and LENGTH at 00 and FF.
 */
export function sampler(ins) {
  const b = new Uint8Array(INS);
  b.fill(0xff, 29, 57);
  b[0] = 2;
  put(b, 1, 12, m8Name(ins.name, 12, 'SAMPLE'));
  // transpose on, table tick 1, volume 00 (no change), pitch 00, fine 80; play, slice, start, loop start, length, degrade
  b.set([1, 1, 0, 0, 0x80, ins.loop ? PLAY.loop : PLAY.once, ins.slices ? 1 : 0, 0, 0, 0xff, 0], 13);
  // filter off, cutoff FF, res 00, amp 00, limit CLIP
  b.set([0, 0xff, 0, 0, 0], 24);
  b.set([Math.max(0, Math.min(0xff, Math.round((ins.pan ?? 0.5) * 256))), DRY, 0, sendFor('delay', ins.delay), sendFor('reverb', ins.reverb)], 29);
  b[62] = 0x80;                                      // no EQ
  const off = (at) => b.set([0, 0xff, 0, 0, 0x80, 0xff], at), rel = releaseFor(ins.release ?? 0.02);
  if (ins.held) b.set([0x11, 0xff, 0, 0, 0xff, rel], 63); else off(63);     // ADSR to VOLUME: attack 0, decay 0, sustain FF
  off(69);
  b.set([0x30, 0xff, 0, 0, 0x10, 0xff], 75); b.set([0x30, 0xff, 0, 0, 0x10, 0xff], 81);      // two LFOs that go nowhere
  put(b, 0x57, 128, ins.path);
  return b;
}
/** An instrument file (.m8i) as the M8 saves one without an EQ: the version, the instrument and an empty table. */
export function writeInstrument(template, ins) {
  const table = new Uint8Array(128), out = new Uint8Array(HEAD + INS + 128);
  for (let r = 0; r < 16; r++) table.set([0, 0xff, 0xff, 0, 0xff, 0, 0xff, 0], r * 8);
  out.set(template.subarray(0, HEAD)); out.set(sampler(ins), HEAD); out.set(table, HEAD + INS);
  // The version the M8 app itself puts on instruments (the template's 11 06 is a song's), then the kind of file: 00 a song, 10 an instrument.
  // 0.2 wrote the song's kind, and loading one crashed the app.
  out.set([0x02, 0x06, 0x00, 0x10], 10);
  return out;
}

/**
 * A song file. s: { name, directory, tempo, instruments: [sampler()'s spec], phrases: [[{ row, note, v, ins, fx: [[cmd, value]] }]],
 * chains: [[phrase]], rows: [[chain or null, for each track]], echo: { steps, feedback 0..1 } or nothing for the M8's own }
 */
export function writeSong(template, s) {
  if (s.phrases.length > MAX_PHRASES || s.chains.length > MAX_CHAINS || s.rows.length > SONG_ROWS || s.instruments.length > MAX_INSTRUMENTS) throw new Error('the song is too big for one M8 song file.');
  const b = template.slice(), dv = new DataView(b.buffer);
  put(b, 14, 128, s.directory);
  dv.setFloat32(143, s.tempo, true);
  put(b, 148, 12, m8Name(s.name));
  b[AT.master] = 0xff;                               // 8.6 dB more than an empty song's E0 (measured): our mix then peaks 0.6 dB below full scale
  // The echoes go left, right, left…, one each `steps`; feedback is what is left after two of them.
  if (s.echo) { const time = Math.max(1, Math.min(0xff, Math.round(s.echo.steps * 16))); b.set([time, time, Math.min(0xf0, Math.round(s.echo.feedback ** 2 * 256))], AT.delay); }
  b.fill(NONE, AT.song, AT.song + SONG_ROWS * TRACKS);
  s.rows.forEach((row, r) => row.forEach((c, t) => { b[AT.song + r * TRACKS + t] = c ?? NONE; }));
  s.phrases.forEach((p, i) => {
    for (const x of p) {
      const at = AT.phrases + (i * ROWS + x.row) * STEP;
      b.set([x.note ?? NONE, x.v ?? NONE, x.ins ?? NONE], at);
      (x.fx ?? []).slice(0, 3).forEach(([c, v], k) => { b[at + 3 + k * 2] = c; b[at + 4 + k * 2] = v; });
    }
  });
  s.chains.forEach((c, i) => c.forEach((p, k) => { b[AT.chains + (i * ROWS + k) * 2] = p; b[AT.chains + (i * ROWS + k) * 2 + 1] = 0; }));
  s.instruments.forEach((x, i) => b.set(sampler(x), AT.instruments + i * INS));
  return b;
}

/** Reads what writeSong writes (and any song of firmware 4 or later, as far as notes and samplers go). */
export function readSong(b) {
  if (text(b, 0, 9) !== 'M8VERSION' || b.length < 0x1ad09) throw new Error('This is not an M8 song (.m8s).');
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), version = [b[11] & 15, b[10] >> 4, b[10] & 15];
  const phrases = Array.from({ length: MAX_PHRASES }, (_, i) => Array.from({ length: ROWS }, (__, r) => {
    const at = AT.phrases + (i * ROWS + r) * STEP, fx = [];
    for (let k = 0; k < 3; k++) if (b[at + 3 + k * 2] !== NONE) fx.push([b[at + 3 + k * 2], b[at + 4 + k * 2]]);
    return { row: r, note: b[at], v: b[at + 1], ins: b[at + 2], fx };
  }).filter((x) => x.note !== NONE || x.v !== NONE || x.ins !== NONE || x.fx.length));
  const chains = Array.from({ length: MAX_CHAINS }, (_, i) => { const out = []; for (let k = 0; k < ROWS; k++) { const p = b[AT.chains + (i * ROWS + k) * 2]; if (p === NONE) break; out.push(p); } return out; });
  const rows = Array.from({ length: SONG_ROWS }, (_, r) => Array.from({ length: TRACKS }, (__, t) => { const c = b[AT.song + r * TRACKS + t]; return c === NONE ? null : c; }));
  // How a player moves through it: a chain's transposes go with its phrases; grooves are ticks a row; tables are the rows that do something.
  const transposes = chains.map((c, i) => c.map((_, k) => dv.getInt8(AT.chains + (i * ROWS + k) * 2 + 1)));
  const grooves = Array.from({ length: 32 }, (_, i) => [...b.subarray(AT.groove + i * ROWS, AT.groove + (i + 1) * ROWS)]);
  const tables = Array.from({ length: MAX_INSTRUMENTS }, (_, i) => { for (let r = 0; r < ROWS; r++) { const at = AT.tables + (i * ROWS + r) * 8; if (b[at] || b[at + 1] !== NONE || b[at + 2] !== NONE || b[at + 4] !== NONE || b[at + 6] !== NONE) return true; } return false; });
  while (rows.length && rows.at(-1).every((c) => c === null)) rows.pop();
  const instruments = Array.from({ length: MAX_INSTRUMENTS }, (_, i) => { const at = AT.instruments + i * INS, mix = at + (MIX[b[at]] ?? MIX[2]); return { type: b[at], name: text(b, at + 1, 12), transpose: !!(b[at + 13] & 1), pitch: dv.getInt8(at + 16), fine: b[at + 17], play: b[at + 18], slice: b[at + 19], start: b[at + 20], loopStart: b[at + 21], length: b[at + 22], pan: b[mix + 5], dry: b[mix + 6], delay: b[mix + 8], reverb: b[mix + 9], eq: b[at + 62], filter: [...b.subarray(mix, mix + 3)], amp: b[mix + 3], mod: [...b.subarray(at + 63, at + 69)], mods: [...b.subarray(at + 63, at + 87)], path: b[at] === 2 ? text(b, at + 0x57, 128) : '' }; });
  return { version, directory: text(b, 14, 128), tempo: dv.getFloat32(143, true), name: text(b, 148, 12), master: b[AT.master], echo: [...b.subarray(AT.delay, AT.delay + 3)], transpose: dv.getInt8(142), mixer: [...b.subarray(AT.master + 2, AT.master + 10)], phrases, chains, transposes, grooves, tables, rows, instruments };
}

// ---------- WAV ----------
/** 16-bit PCM WAV. ch: [Float32Array, …]; loop: [start, end) frames as a 'smpl' loop; cues: slice starts as 'cue ' points. */
export function writeWav({ ch, rate = 44100, loop = null, cues = null }) {
  const n = ch.length, frames = ch[0].length, data = frames * n * 2, extra = (loop ? 8 + 60 : 0) + (cues ? 8 + 4 + cues.length * 24 : 0);
  const out = new Uint8Array(44 + data + extra), dv = new DataView(out.buffer), tag = (at, t) => { for (let i = 0; i < 4; i++) out[at + i] = t.charCodeAt(i); };
  tag(0, 'RIFF'); dv.setUint32(4, out.length - 8, true); tag(8, 'WAVE'); tag(12, 'fmt '); dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true); dv.setUint16(22, n, true); dv.setUint32(24, rate, true); dv.setUint32(28, rate * n * 2, true); dv.setUint16(32, n * 2, true); dv.setUint16(34, 16, true);
  tag(36, 'data'); dv.setUint32(40, data, true);
  for (let i = 0, at = 44; i < frames; i++) for (let c = 0; c < n; c++, at += 2) dv.setInt16(at, Math.max(-32768, Math.min(32767, Math.round(ch[c][i] * 32767))), true);
  let at = 44 + data;
  if (loop) {
    tag(at, 'smpl'); dv.setUint32(at + 4, 60, true); at += 8;
    dv.setUint32(at + 8, Math.round(1e9 / rate), true); dv.setUint32(at + 12, 60, true); dv.setUint32(at + 28, 1, true);
    dv.setUint32(at + 44, loop[0], true); dv.setUint32(at + 48, loop[1] - 1, true);          // the end is the last frame that plays
    at += 60;
  }
  if (cues) {
    tag(at, 'cue '); dv.setUint32(at + 4, 4 + cues.length * 24, true); dv.setUint32(at + 8, cues.length, true); at += 12;
    cues.forEach((f, i) => { dv.setUint32(at, i + 1, true); dv.setUint32(at + 4, f, true); tag(at + 8, 'data'); dv.setUint32(at + 20, f, true); at += 24; });
  }
  return out;
}
/** Any WAV as { ch: [Float32Array, …], rate, frames, loop, cues }; null if it can't be read. PCM of 8 to 32 bits, or 32-bit float. */
export function readWav(b) {
  if (!b || b.length < 44) return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), tag = (o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
  let f = null, ch = null, loop = null, cues = null;
  for (let p = 12; p + 8 <= b.length;) {
    const id = tag(p), size = dv.getUint32(p + 4, true), at = p + 8;
    if (id === 'fmt ') { let kind = dv.getUint16(at, true); if (kind === 0xfffe && size >= 40) kind = dv.getUint16(at + 24, true); f = { kind, n: dv.getUint16(at + 2, true), rate: dv.getUint32(at + 4, true), bits: dv.getUint16(at + 14, true) }; }
    if (id === 'data' && f) {
      const w = f.bits / 8, frames = Math.floor(Math.min(size, b.length - at) / (w * f.n));
      const get = f.kind === 3 && w === 4 ? (o) => dv.getFloat32(o, true) : f.kind !== 1 ? null : w === 1 ? (o) => (dv.getUint8(o) - 128) / 128 : w === 2 ? (o) => dv.getInt16(o, true) / 32768 : w === 3 ? (o) => (dv.getUint16(o, true) + dv.getInt8(o + 2) * 65536) / 8388608 : w === 4 ? (o) => dv.getInt32(o, true) / 2147483648 : null;
      if (!get) return null;
      ch = Array.from({ length: f.n }, (_, c) => { const x = new Float32Array(frames); for (let i = 0; i < frames; i++) x[i] = get(at + (i * f.n + c) * w); return x; });
    }
    if (id === 'smpl' && size >= 60 && dv.getUint32(at + 28, true)) loop = [dv.getUint32(at + 44, true), dv.getUint32(at + 48, true) + 1];
    if (id === 'cue ') { const n = Math.min(dv.getUint32(at, true), Math.floor((size - 4) / 24)); cues = Array.from({ length: n }, (_, i) => dv.getUint32(at + 24 + i * 24, true)).sort((x, y) => x - y); }
    p = at + size + (size & 1);
  }
  return ch && { ch, rate: f.rate, frames: ch[0].length, loop, cues };
}
