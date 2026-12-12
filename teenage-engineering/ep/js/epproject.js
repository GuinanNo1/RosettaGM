// EP-40 project files: read and write the pads, patterns, scenes and settings inside a
// project archive, and the WAV samples that travel with it in a .ppak. Layouts are our own
// reading of device backups and two hardware write tests (3 Dec 2026); see
// teenage-engineering/ep/docs/ep-file-formats.md. Offsets marked "unknown" are copied, never guessed.

export const TICKS_PER_BEAT = 96;            // EP sequencer resolution (manual: 96 ppqn)
export const TICKS_PER_BAR = TICKS_PER_BEAT * 4;
export const GROUPS = ['a', 'b', 'c', 'd'];
export const PADS_PER_GROUP = 12;
// Pad files run p01-p12 from the top left of the keypad (7 8 9 / 4 5 6 / 1 2 3 / . 0 ENTER), so
// the pad printed "1" is p07 (confirmed 3 Dec 2026: Ian panned pads 1 and 3 and p07 and p09
// changed). PAD_LABEL[i] is the printed label of file pad i; PAD_ORDER lists file pads in the
// order a person counts them: 1-9, 0, ., ENTER.
export const PAD_LABEL = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '.', '0', 'ENT'];
export const PAD_ORDER = [6, 7, 8, 3, 4, 5, 0, 1, 2, 10, 9, 11];
export const MAX_BARS = 99;
export const MAX_SCENES = 99;
export const MAX_SONG = 99;
// Pad pan (byte 18) is signed: -16 fully left, 0 centre, +16 fully right (confirmed on Ian's
// EP-40, 3 Dec 2026; the EP shows pan on a 4-segment meter, not as a number).
export const PAN_RANGE = 16;
export const PLAY_MODE = { oneshot: 0, key: 1, legato: 2, loop: 3 };

const SCENE_BASE = 7;        // scenes file: scene n (1-99) record at 7 + (n - 1) * 6
const SCENE_SIZE = 6;        // [pattern A, B, C, D, time signature 4, 4]
const SONG_LENGTH = 612;     // number of song positions, then one scene number per position
const SELECTED_SCENE = 604;  // probably the selected scene (the device rewrites it)

const f32 = (v) => { const b = new Uint8Array(4); new DataView(b.buffer).setFloat32(0, v, true); return b; };
const getF32 = (b, o) => new DataView(b.buffer, b.byteOffset + o, 4).getFloat32(0, true);

// ---------- Pads (EP-40: 29 bytes) ----------

// sound: slot 1-999 (0 = empty pad); frames: the sample's length; bpm: project tempo.
// trim: frames to play from the start (default: all); release 0-255 (255 on factory drum pads,
// 15 on many factory melodic sounds).
// pan: -16 (left) to 16 (right).
export function padFile({ sound = 0, frames = 0, trim = frames, bpm = 120, mode = 'oneshot', volume = 100, root = 60, release = 255, pan = 0 } = {}) {
  const p = new Uint8Array(29);
  p[1] = sound & 0xff; p[2] = sound >> 8;
  // 4-7 trim start (0), 8-11 trim length in frames
  p[8] = trim & 0xff; p[9] = (trim >> 8) & 0xff; p[10] = (trim >> 16) & 0xff; p[11] = (trim >>> 24) & 0xff;
  p.set(f32(bpm), 12);
  p[16] = volume;
  p[18] = pan & 0xff;
  p[20] = release;
  p[23] = PLAY_MODE[mode] ?? 0;
  p[24] = root;
  // 27-28: a per-pad value whose meaning is unknown; 0 for pads we create.
  return p;
}

export function readPad(p) {
  return {
    sound: p[1] | (p[2] << 8),
    volume: p[16],
    pan: (p[18] << 24) >> 24,
    release: p[20],
    mode: Object.keys(PLAY_MODE).find((k) => PLAY_MODE[k] === p[23]) ?? p[23],
    root: p[24],
    frames: p[8] | (p[9] << 8) | (p[10] << 16),
  };
}

// ---------- Patterns ----------

// events: [{ pos, pad (0-11), note, vel, dur }] in EP ticks. Written with the 4-byte header
// (byte 0 = 0, byte 1 = bars, bytes 2-3 = event count), which the device accepted unchanged.
export function patternFile(bars, events) {
  const ev = [...events].sort((a, b) => a.pos - b.pos || a.pad - b.pad);
  const out = new Uint8Array(4 + ev.length * 8);
  out[1] = bars; out[2] = ev.length & 0xff; out[3] = ev.length >> 8;
  ev.forEach((e, i) => {
    const o = 4 + i * 8;
    out[o] = e.pos & 0xff; out[o + 1] = e.pos >> 8;
    out[o + 2] = e.pad * 8;
    out[o + 3] = e.note;
    out[o + 4] = e.vel;
    out[o + 5] = e.dur & 0xff; out[o + 6] = e.dur >> 8;
  });
  return out;
}

// Both header layouts: byte 0 = 0 (4 bytes, count at 2-3) or 1 (6 bytes: 1, bars, FF FF,
// count at 4-5). Events whose pad byte isn't a multiple of 8 are automation, kept apart.
export function readPattern(b) {
  const v1 = b[0] === 1;
  const count = v1 ? b[4] | (b[5] << 8) : b[2] | (b[3] << 8);
  const start = v1 ? 6 : 4;
  const notes = [], other = [];
  for (let i = 0; i < count && start + i * 8 + 8 <= b.length; i++) {
    const o = start + i * 8;
    const e = { pos: b[o] | (b[o + 1] << 8), note: b[o + 3], vel: b[o + 4], dur: b[o + 5] | (b[o + 6] << 8), flags: b[o + 7] };
    if (b[o + 2] % 8 === 0) notes.push({ ...e, pad: b[o + 2] / 8 });
    else other.push({ ...e, kind: b[o + 2] });
  }
  return { bars: b[1], notes, other };
}

// ---------- Scenes and song ----------

// template: the scenes file of a device-saved project (header and tail bytes are copied).
// scenes: [[patA, patB, patC, patD], ...] for scenes 1..n; song: scene numbers (1-based).
export function scenesFile(template, scenes, song) {
  const out = new Uint8Array(template);
  for (let n = 0; n < MAX_SCENES; n++) {
    const o = SCENE_BASE + n * SCENE_SIZE;
    const s = scenes[n] ?? [0, 0, 0, 0];
    out.set(s, o);
    out[o + 4] = 4; out[o + 5] = 4;
  }
  out[SELECTED_SCENE] = 1;
  out.fill(0, SONG_LENGTH, Math.min(out.length, SONG_LENGTH + 1 + MAX_SONG));
  out[SONG_LENGTH] = song.length;
  song.forEach((s, i) => { out[SONG_LENGTH + 1 + i] = s; });
  return out;
}

export function readScenes(b) {
  const scenes = [];
  for (let n = 0; n < MAX_SCENES; n++) {
    const o = SCENE_BASE + n * SCENE_SIZE;
    scenes.push(Array.from(b.subarray(o, o + 4)));
  }
  const len = b.length > SONG_LENGTH ? b[SONG_LENGTH] : 0;
  return { scenes, song: Array.from(b.subarray(SONG_LENGTH + 1, SONG_LENGTH + 1 + len)) };
}

// ---------- Settings ----------

// Group fader parameters: 12 floats per group from byte 24 (group A first); -1 = never moved.
// Parameter 0 is the group level (the fader's default job, assignment 0) and parameter 5 the
// group's send to the master effect (fader assignment 5; the manual: "move the fader to adjust
// the amount of fx on the current group"). Seen in Ian's factory and saved projects, where the
// groups whose fader is assigned to 5 carry values there; not yet confirmed by a write test.
export const GROUP_PARAMS = 12;
// lowPass and highPass are likely, not confirmed (ep-file-formats.md, group fader parameters).
export const GROUP_PARAM = { level: 0, lowPass: 3, highPass: 4, fxSend: 5 };
const GROUP_PARAM_BASE = 24;
// fxSends: one value 0-1 per group (every other parameter -1); or params: 4 x 12 values
// (-1 = never moved). Neither keeps the template's.
export function settingsFile(template, bpm, { fxSends = null, params = null } = {}) {
  const out = new Uint8Array(template);
  out.set(f32(bpm), 4);
  // Every group parameter not given goes back to -1 (never moved), so nothing carries over
  // from the template project: Ian's had group C's parameter 3 at 0.55, which muffled that
  // group (VOODOO PEOPLE v0.11, 4 Dec 2026), so parameter 3 is probably a low-pass filter.
  if (fxSends || params) for (let g = 0; g < 4; g++) for (let k = 0; k < GROUP_PARAMS; k++) {
    const v = params ? params[g]?.[k] ?? -1 : k === GROUP_PARAM.fxSend ? fxSends[g] ?? -1 : -1;
    out.set(f32(v), GROUP_PARAM_BASE + (g * GROUP_PARAMS + k) * 4);
  }
  return out;
}
export const readGroupParam = (settings, g, k) => getF32(settings, GROUP_PARAM_BASE + (g * GROUP_PARAMS + k) * 4);
export const readTempo = (settings) => getF32(settings, 4);

// fx_settings floats (from byte 8, 0-1): knob X of effect e at float e and knob Y at float
// 16 + e (confirmed for the delay, 3 Dec 2026: time = float 1, feedback = float 17; an EP-133
// reverb project fits, with floats 2 and 18 set). The manual names the knobs: delay X time,
// Y feedback; reverb X length, Y colour.
export function fxKnobs(fx, effect, x, y) {
  const out = new Uint8Array(fx);
  if (x != null) out.set(f32(x), 8 + effect * 4);
  if (y != null) out.set(f32(y), 8 + (16 + effect) * 4);
  return out;
}
export const readFxKnobs = (fx, effect) => [getF32(fx, 8 + effect * 4), getF32(fx, 8 + (16 + effect) * 4)];
// fx_settings: byte 4 is the master effect (0 none, 1 delay, 2 reverb, 3 distortion,
// 4 chorus, 5 filter, 6 compressor); the rest is copied from the template.
export const FX = { none: 0, delay: 1, reverb: 2, distortion: 3, chorus: 4, filter: 5, compressor: 6 };   // the manual also lists a phaser (probably 7, not seen)
export const readFx = (fx) => fx[4];
export function fxFile(template, effect = 0) {
  const out = new Uint8Array(template);
  out[4] = effect;
  return out;
}

// ---------- Samples ----------

// A 16-bit PCM WAV with the chunks the EP sample tool writes: fmt, smpl (root note), and a
// LIST/INFO 'TNGE' chunk holding the sound's settings as JSON.
// `tnge` (optional) adds to or replaces the sound's settings: a multisample passes
// 'sample.mode': 'multi' and its 'regions' (ep-file-formats.md, "Multisamples and loops").
export function epWav({ channels, rate, pcm, playmode = 'oneshot', root = 60, tnge = null }) {
  const json = JSON.stringify({
    'sound.playmode': playmode, 'sound.rootnote': root, 'sound.pitch': 0, 'sound.pan': 0,
    'sound.amplitude': 100, 'envelope.attack': 0, 'envelope.release': 255, 'time.mode': 'off',
    'sample.mode': 'single', ...(tnge ?? {}),
  });
  const jb = new TextEncoder().encode(json);
  const tngeLen = jb.length + 4 - (jb.length % 4);      // NUL padded, as the device does
  const listLen = 4 + 8 + tngeLen;
  const size = 4 + (8 + 16) + (8 + 36) + (8 + listLen) + (8 + pcm.length + (pcm.length & 1));
  const out = new Uint8Array(8 + size);
  const dv = new DataView(out.buffer);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) out[o + i] = s.charCodeAt(i); };
  let o = 0;
  str(o, 'RIFF'); dv.setUint32(4, size, true); str(8, 'WAVE'); o = 12;
  str(o, 'fmt '); dv.setUint32(o + 4, 16, true);
  dv.setUint16(o + 8, 1, true); dv.setUint16(o + 10, channels, true); dv.setUint32(o + 12, rate, true);
  dv.setUint32(o + 16, rate * channels * 2, true); dv.setUint16(o + 20, channels * 2, true); dv.setUint16(o + 22, 16, true);
  o += 24;
  str(o, 'smpl'); dv.setUint32(o + 4, 36, true); dv.setUint32(o + 8 + 12, root, true); o += 44;
  str(o, 'LIST'); dv.setUint32(o + 4, listLen, true); str(o + 8, 'INFO'); str(o + 12, 'TNGE');
  dv.setUint32(o + 16, tngeLen, true); out.set(jb, o + 20); o += 8 + listLen;
  str(o, 'data'); dv.setUint32(o + 4, pcm.length, true); out.set(pcm, o + 8);
  return out;
}

// Read a PCM WAV's format and sample data (any chunk order), and its EP settings (the TNGE
// JSON in LIST/INFO) as `tnge` when it has them.
export function readWav(bytes) {
  const d = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const dv = new DataView(d.buffer, d.byteOffset, d.byteLength);
  let o = 12, fmt = null, pcm = null, tnge = null;
  while (o + 8 <= d.length) {
    const id = String.fromCharCode(d[o], d[o + 1], d[o + 2], d[o + 3]);
    const len = dv.getUint32(o + 4, true);
    if (id === 'fmt ') fmt = { format: dv.getUint16(o + 8, true), channels: dv.getUint16(o + 10, true), rate: dv.getUint32(o + 12, true), bits: dv.getUint16(o + 22, true) };
    if (id === 'data') pcm = d.subarray(o + 8, o + 8 + Math.min(len, d.length - o - 8));
    if (id === 'LIST' && String.fromCharCode(...d.subarray(o + 8, o + 16)) === 'INFOTNGE') {
      const n = dv.getUint32(o + 16, true);
      try { tnge = JSON.parse(new TextDecoder().decode(d.subarray(o + 20, o + 20 + n)).replace(/\0+$/, '')); } catch { tnge = null; }
    }
    o += 8 + len + (len & 1);
  }
  if (!fmt || !pcm) throw new Error('Not a PCM WAV file.');
  return tnge ? { ...fmt, pcm, tnge } : { ...fmt, pcm };
}
