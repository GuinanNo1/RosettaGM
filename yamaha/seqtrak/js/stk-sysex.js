// SEQTRAK SysEx helpers for RosettaGM: build read-only requests, parse replies.
//
// Facts come from jaeggerr/seqtrak-docs (MIT, https://github.com/jaeggerr/seqtrak-docs), which marks
// each one as verified on hardware, from Yamaha's Data List or from the official app. This module
// only builds READ messages: Parameter Requests (F0 43 3n …), the project-list Bulk Dump Request
// (F0 43 2n … 0B 00 00) and the Universal Identity Request. isReadOnly() is the guard the probe page
// runs on every outgoing message, so nothing that writes can leave the page even by mistake.

export const VERSION = '0.1';   // SEQTRAK Probe page version (the write helpers below don't change the Probe)

export const TRACKS = ['KICK', 'SNARE', 'CLAP', 'HAT 1', 'HAT 2', 'PERC 1', 'PERC 2', 'SYNTH 1', 'SYNTH 2', 'DX', 'SAMPLER'];
// PartAwmType (01 1p 3C): 1/2/3 are the app's Drum/Synth/DrumKit; 4 and 5 were seen on the DX and SAMPLER parts.
export const PART_TYPES = { 1: 'Drum', 2: 'Synth', 3: 'DrumKit', 4: 'DX', 5: 'Sampler' };

export const IDENTITY_REQUEST = [0xF0, 0x7E, 0x7F, 0x06, 0x01, 0xF7];
const HEAD = [0x43, null, 0x7F, 0x1C, 0x0C];

export const paramRequest = (ah, am, al) => [0xF0, 0x43, 0x30, 0x7F, 0x1C, 0x0C, ah & 0x7F, am & 0x7F, al & 0x7F, 0xF7];
export const dumpRequest = (ah, am, al) => [0xF0, 0x43, 0x20, 0x7F, 0x1C, 0x0C, ah & 0x7F, am & 0x7F, al & 0x7F, 0xF7];

// Address families the probe may READ. Anything else is refused, even as a request: some neighbours
// (01 31 xx defragmentation, 01 34 00 factory reset, the content channel 02-0A) are dangerous to poke.
function readable(ah, am, al) {
  const hi = am >> 4, p = am & 0x0F;
  switch (ah) {
    case 0x01:
      if (am === 0x00) return al <= 0x04;                       // identity block: firmware / compatible version
      if (am === 0x10 && al < 0x30) return [0x02, 0x11, 0x13, 0x15, 0x16, 0x17, 0x20, 0x22].includes(al);
      if (hi === 1 && p <= 10) return [0x33, 0x35, 0x3C].includes(al); // per part: sound number, sound name, type
      return false;
    case 0x30:
      if (am === 0x40) return [0x76, 0x79, 0x7A, 0x7C, 0x7E, 0x7F].includes(al); // tempo, pattern mode, master step, swing, scale, key
      if (hi === 5 && p <= 10) return al === 0x00 || al === 0x0F || al === 0x29 || (al >= 0x16 && al <= 0x20 && !(al & 1));
      return false;
    case 0x70: return (hi === 4) && p <= 6;                      // step record: note info of a step (drum parts)
    case 0x25: return hi <= 6;                                   // drum piano roll: read an event
    case 0x75: return hi <= 3;                                   // synth piano roll: read an event (local index 0-3)
    case 0x71: return am === 0x40 && al <= 15;                   // scene info
    default: return false;
  }
}

export function isReadOnly(msg) {
  const m = [...msg];
  if (m.length === 6 && m.every((b, i) => b === IDENTITY_REQUEST[i])) return true;
  if (m.length !== 10 || m[0] !== 0xF0 || m[9] !== 0xF7) return false;
  if (m[1] !== 0x43 || m[3] !== 0x7F || m[4] !== 0x1C || m[5] !== 0x0C) return false;
  const [ah, am, al] = [m[6], m[7], m[8]];
  if (m[2] === 0x20) return ah === 0x0B && am === 0x00 && al === 0x00;   // project list only
  if (m[2] === 0x30) return readable(ah, am, al);
  return false;
}

// 7-into-8 unpacking: each group is a header byte carrying bit 7 of the next (up to) seven bytes,
// most significant first. A short last group still carries data.
export function unpack7(enc) {
  const out = [];
  for (let i = 0; i < enc.length; i += 8) {
    const h = enc[i];
    for (let k = 0; k < 7 && i + 1 + k < enc.length; k++) out.push(enc[i + 1 + k] | (((h >> (6 - k)) & 1) << 7));
  }
  return out;
}

export function packedString(enc) {
  const raw = unpack7(enc);
  const end = raw.indexOf(0);
  const bytes = Uint8Array.from(end < 0 ? raw : raw.slice(0, end));
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes).trim();
}

// The one write Seqtrak2MIDI may send: Pattern Select (30 5p 0F), a Parameter Change that picks which of a
// track's six patterns is selected. It changes no notes; the page puts every track back as it found it.
export const patternSelect = (part, pattern) => [0xF0, 0x43, 0x10, 0x7F, 0x1C, 0x0C, 0x30, 0x50 | (part & 0x0F), 0x0F, pattern & 0x7F, 0xF7];
export function isPatternSelect(msg) {
  const m = [...msg];
  return m.length === 11 && m[0] === 0xF0 && m[1] === 0x43 && m[2] === 0x10 && m[3] === 0x7F && m[4] === 0x1C && m[5] === 0x0C
    && m[6] === 0x30 && (m[7] >> 4) === 5 && (m[7] & 0x0F) <= 10 && m[8] === 0x0F && m[9] <= 5 && m[10] === 0xF7;
}

export const int7 = (bytes) => bytes.reduce((v, b) => (v << 7) | (b & 0x7F), 0);
export const hex = (msg) => [...msg].map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');

// Parse one incoming MIDI message.
export function parse(msg) {
  const m = [...msg];
  if (m[0] === 0xF0) {
    if (m[1] === 0x7E && m[3] === 0x06 && m[4] === 0x02) {
      const ours = m[5] === 0x43 && m[8] === 0x64 && m[9] === 0x06;
      return { kind: 'identity', seqtrak: ours, version: ours ? 1 + m[10] / 10 : null };
    }
    if (m[1] !== 0x43 || m[3] !== 0x7F || m[4] !== 0x1C) return { kind: 'sysex' };
    const form = m[2] & 0xF0;
    if (form === 0x10 && m[5] === 0x0C) return { kind: 'param', ah: m[6], am: m[7], al: m[8], data: m.slice(9, -1) };
    if (form === 0x00 && m[7] === 0x0C) {
      const count = (m[5] << 7) | m[6];
      const body = m.slice(7, -2);                       // model ID .. last data byte
      const sum = body.reduce((s, b) => s + b, 0) + m[m.length - 2];
      return { kind: 'bulk', ah: m[8], am: m[9], al: m[10], data: m.slice(11, -2), count, countOk: count === body.length, checksumOk: (sum & 0x7F) === 0 };
    }
    return { kind: 'sysex' };
  }
  const st = m[0] & 0xF0, ch = (m[0] & 0x0F) + 1;
  if (st === 0xB0) return { kind: 'cc', ch, cc: m[1], value: m[2] };
  if (st === 0xC0) return { kind: 'pc', ch, program: m[1] };
  if (st === 0x90 || st === 0x80) return { kind: st === 0x90 && m[2] ? 'noteon' : 'noteoff', ch, note: m[1], velocity: m[2] };
  if (m[0] >= 0xF8) return { kind: 'realtime' };
  return { kind: 'other' };
}

// Project list (0B 00 00): 4-byte header, then 8 slots of 228 bytes; name (88 packed bytes) at 25, tempo at 226.
export function parseProjectList(data) {
  const slots = [];
  for (let s = 0; s < 8; s++) {
    const b = 4 + s * 228;
    if (b + 228 > data.length) break;
    slots.push({ slot: data[b + 1], name: packedString(data.slice(b + 25, b + 25 + 88)), tempo: int7(data.slice(b + 226, b + 228)) });
  }
  return slots;
}

// Step-record note info (6 bytes): note, velocity, retrigger, micro timing (60 = on the grid), gate (14-bit).
export const parseStep = (d) => (d.length < 6 ? null : { note: d[0], velocity: d[1], retrigger: d[2], micro: d[3] - 60, gate: int7(d.slice(4, 6)) });
// Piano-roll event (8 bytes): time (14-bit ticks, 120 a step), type (0 note), note, velocity, off velocity, gate.
export const parseEvent = (d) => (d.length < 8 ? null : { time: int7(d.slice(0, 2)), type: d[2], note: d[3], velocity: d[4], off: d[5], gate: int7(d.slice(6, 8)) });
// Scene info (33 bytes): byte 1 length, 2-12 pattern per track, 14-24 mute per track.
export const parseScene = (d) => (d.length < 25 ? null : { length: d[1], patterns: d.slice(2, 13), mutes: d.slice(14, 25) });

export const noteName = (n) => `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][n % 12]}${Math.floor(n / 12) - 2}`;

// ---------- Writes (MIDI2Seqtrak / Tracks2Seqtrak, draft 16 Dec 2026) ----------
// Every write those pages may send, from seqtrak-docs 14-song-mode.md §5. isAllowedWrite() is the guard:
// the writer's link refuses anything else, and tests/fake-seqtrak.js records anything else as a violation.
// Never here: 01 31 xx (defragment), 01 34 00 (factory reset), the content channel, bulk dumps.
const pc = (ah, am, al, data) => [0xF0, 0x43, 0x10, 0x7F, 0x1C, 0x0C, ah, am, al, ...data.map((b) => b & 0x7F), 0xF7];
const b14 = (v) => [(v >> 7) & 0x7F, v & 0x7F];
// Project select: Bank MSB 64, LSB 0, Program Change = slot (0-7), on channel 1.
export const projectSelect = (slot) => [[0xB0, 0x00, 64], [0xB0, 0x20, 0], [0xC0, slot & 7]];
// Preset (1-2032) on a track: Bank MSB 63, LSB, Program Change on the track's channel (part + 1).
export const presetSelect = (part, number) => {
  const n = number - 1;
  return [[0xB0 | part, 0x00, 63], [0xB0 | part, 0x20, n >> 7], [0xC0 | part, n & 0x7F]];
};
export const retype = (part, type) => pc(0x01, 0x33, 0x00, [part, type]);             // type 1 Drum, 2 Synth, 3 DrumKit
export const deletePattern = (part, pattern) => pc(0x01, 0x10 | part, 0x37, [pattern]);
export const patternLength = (part, pattern, steps) => pc(0x30, 0x50 | part, 0x16 + 2 * pattern, b14(steps));
export const trackMute = (part, on) => pc(0x30, 0x50 | part, 0x29, [on ? 1 : 0]);
export const tempoWrite = (bpm) => pc(0x30, 0x40, 0x76, b14(bpm));
export const patternModeWrite = (mode) => pc(0x30, 0x40, 0x79, [mode]);
export const stepNote = (part, step, note, vel, gate) => pc(0x70, part, 0x00, [step, note, vel, ...b14(gate)]);
// Piano roll add: drum block 22 (global part 0-6), synth block 72 (local index 0-3 = parts 7-10).
export const rollNote = (part, time, note, vel, gate) => (part <= 6
  ? pc(0x22, part << 4, 0x00, [...b14(time), 0, note, vel, 0, ...b14(gate)])
  : pc(0x72, (part - 7) << 4, 0x00, [...b14(time), 0, note, vel, 0, ...b14(gate)]));
export const addScene = (scene) => pc(0x71, 0x00, 0x00, [scene]);
export const removeScene = (scene) => pc(0x71, 0x20, 0x00, [scene]);
export const scenePattern = (part, scene, pattern) => pc(0x71, 0x10 | part, 0x01, [scene, pattern]);
export const sceneMute = (part, scene, mute) => pc(0x71, 0x10 | part, 0x02, [scene, mute ? 1 : 0]);
export const projectSave = () => pc(0x01, 0x32, 0x00, [0x01]);

export function isAllowedWrite(msg) {
  const m = [...msg];
  if (m.length === 3) {                                       // Bank Select / Program Change
    const st = m[0] & 0xF0, ch = m[0] & 0x0F;
    if (ch > 10) return false;
    if (st === 0xB0 && m[1] === 0x00) return m[2] === 63 || (m[2] === 64 && ch === 0);
    if (st === 0xB0 && m[1] === 0x20) return m[2] <= 0x7F;
    return false;
  }
  if (m.length === 2) return (m[0] & 0xF0) === 0xC0 && (m[0] & 0x0F) <= 10 && m[1] <= 0x7F;
  if (m.length < 11 || m[0] !== 0xF0 || m.at(-1) !== 0xF7) return false;
  if (m[1] !== 0x43 || m[2] !== 0x10 || m[3] !== 0x7F || m[4] !== 0x1C || m[5] !== 0x0C) return false;
  const [ah, am, al] = [m[6], m[7], m[8]], d = m.slice(9, -1), hi = am >> 4, p = am & 0x0F;
  if (d.some((b) => b > 0x7F)) return false;
  switch (ah) {
    case 0x01:
      if (am === 0x33) return al === 0x00 && d.length === 2 && d[0] <= 6 && d[1] >= 1 && d[1] <= 3;
      if (am === 0x32) return al === 0x00 && d.length === 1 && d[0] === 1;
      return hi === 1 && p <= 10 && al === 0x37 && d.length === 1 && d[0] <= 5;
    case 0x30:
      if (am === 0x40) return (al === 0x76 && d.length === 2) || (al === 0x79 && d.length === 1 && d[0] <= 1);
      if (hi !== 5 || p > 10) return false;
      if (al === 0x0F) return d.length === 1 && d[0] <= 5;
      if (al === 0x29) return d.length === 1 && d[0] <= 1;
      if (al >= 0x16 && al <= 0x20 && !(al & 1)) { const v = int7(d); return d.length === 2 && v >= 1 && v <= 128; }
      return false;
    case 0x70: return hi === 0 && p <= 6 && al === 0x00 && d.length === 5;
    case 0x22: return (am & 0x0F) === 0 && hi <= 6 && al === 0x00 && d.length === 8 && d[2] === 0;
    case 0x72: return (am & 0x0F) === 0 && hi <= 3 && al === 0x00 && d.length === 8 && d[2] === 0;
    case 0x71:
      if (am === 0x00 || am === 0x20) return al === 0x00 && d.length === 1 && d[0] <= 15;   // add / remove scene
      return hi === 1 && p <= 10 && (al === 0x01 || al === 0x02) && d.length === 2 && d[0] <= 15 && d[1] <= (al === 1 ? 5 : 1);
    default: return false;
  }
}
