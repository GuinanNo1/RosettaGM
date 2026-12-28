// Reader and writer for Polyend Tracker files: project.mt, patterns/pattern_NN.mtp and .pti
// instruments, as saved by the Tracker Community Edition (CE) 1.x firmware on the original Tracker,
// Tracker+ and Tracker Mini. Stock-firmware files (pattern version 5) are read too.
//
// The Tracker writes raw C structs. Their layout here comes from compiling the structs in Polyend's
// CE source (github.com/polyend/tracker-ce, MIT) for ARM: see ../tools/dump_layout.py, which writes
// ../data/tracker-layout.json, and ../docs/tracker-file-format.md. tests/tracker_format.mjs checks
// every offset below against that JSON and our default instrument against the firmware's own bytes.
//
// Part of RosettaGM (MPL-2.0). No Tracker code is copied; offsets and defaults are facts read from it.

export const VERSION = '0.1.2';

export const PROJECT_FILE_VERSION = 18;
export const INSTRUMENT_FILE_VERSION = 9;
export const PATTERN_FILE_VERSION = 6;
export const FW_VERSION = [1, 1, 1, 255]; // fwVersion bytes we stamp (CE 1.1.1, release)

export const SAMPLE_INSTRUMENTS = 48; // instrument slots per project (sample instruments)
export const MIDI_INSTRUMENT_BASE = 48; // step.instrument 48..63 = MIDI channels 1..16
export const SAMPLE_TRACKS = 8;
export const ALL_TRACKS = 16; // 8 sample + 8 MIDI/synth, as saved by CE
export const STEPS = 128; // steps per track (length byte stores steps - 1)
export const PATTERNS = 255; // pattern_01 .. pattern_255
export const SONG_SLOTS = 255;
export const STEPS_PER_BEAT = 4;
export const USTEPS_PER_STEP = 48; // sequencer ticks per step (micromove resolution)
export const MAX_SLICES = 48;
export const FIRST_BEAT_SLICE_NOTE = 24; // Beat Slice: note 24 + n plays slice n
export const ROOT_NOTE = 60; // a sample plays at its own pitch on note 60
export const POINT_MAX = 65535; // start/loop/end/slice points are fractions of the length

export const NOTE_EMPTY = -1;
export const NOTE_OFF_FADE = -2;
export const NOTE_OFF_CUT = -3;
export const NOTE_OFF = -4;

export const PLAY_MODE = { oneShot: 0, loopForward: 1, loopBackward: 2, pingPong: 3, slice: 4,
  beatSlice: 5, wavetable: 6, granular: 7 };

// Step FX type numbers (Sequencer::strFxConsts::enFxType, in order).
export const FX = Object.fromEntries([
  'NONE', 'OFF', 'MICROMOVE', 'ROLL', 'CHANCE', 'RANDOM_NOTE', 'RANDOM_INSTRUMENT', 'RANDOM_VOLUME',
  'SEND_CC_A', 'SEND_CC_B', 'SEND_CC_C', 'SEND_CC_D', 'SEND_CC_E', 'BREAK_PATTERN', 'MIDI_CHORD',
  'TEMPO', 'RANDOM_VALUE', 'SWING', 'VOLUME', 'GLIDE', 'GATE_LENGTH', 'ARP', 'POSITION',
  'VOLUME_LFO', 'PANNING_LFO', 'SAMPLE_SLICE', 'REVERSE_PLAYBACK', 'FILTER_LOWPASS',
  'FILTER_HIGHPASS', 'FILTER_BANDPASS', 'DELAY_SEND', 'PANNING', 'REVERB_SEND', 'FINETUNE_LFO',
  'MICROTUNING', 'FILTER_LFO', 'POSITION_LFO', 'SEND_CC_F', 'OVERDRIVE', 'BIT_DEPTH', 'TUNE',
  'SLIDE_UP', 'SLIDE_DOWN', 'AMP_ENV', 'FILTER_ENV', 'GRANULAR_LENGTH'].map((n, i) => [n, i]));

// Byte layout (offsets in bytes; checked against ../data/tracker-layout.json by the tests).
export const L = {
  header: 14, // char id[2], u16 type, u8 fw[4], u8 structVersion[4], u16 size; padded to 16
  instrument: 372, ptiHeader: 392, // .pti = 16-byte header + 372-byte instrument + u32 CRC, then audio
  env: 20, lfo: 8,
  pattern: 16432, patternV5x16: 12336, patternV5x12: 9260, patternV6x12: 12332,
  patternTracks: 28, track: 1025, trackV5: 769, step: 8, stepV5: 6,
  values: 1792, projectFile: 2324, projectData: 2320, // project.mt = header + strMtProjectRemote + CRC
};
const I = { // strInstrument
  isActive: 0, sampleType: 4, fileName: 5, length: 44, wtWindowSize: 48, wtWindowNumber: 52,
  name: 56, playMode: 60, startPoint: 62, loopPoint1: 64, loopPoint2: 66, endPoint: 68,
  wtCurrentWindow: 72, envelope: 76, lfo: 196, cutOff: 244, resonance: 248, filterType: 252,
  filterEnable: 253, tune: 254, fineTune: 255, volume: 256, glide: 258, panning: 260,
  delaySend: 262, slicePlayThru: 263, slices: 264, sliceNumber: 360, selectedSlice: 361,
  grainLength: 362, grainPosition: 364, grainShape: 366, grainType: 367, reverbSend: 368,
  overdrive: 369, bitDepth: 370, tuneResample: 371,
};
const R = { song: 0, playlistPos: 255, values: 256, projectName: 2048, projectPath: 2081 }; // strMtProjectRemote
const V = { // strMtValues
  actualPattern: 4, padBoardNoteOffset: 6, padBoardRootNote: 7, padBoardMaxVoices: 8,
  delayFeedback: 10, delayTime: 12, limiterAttack: 16, limiterRelease: 20, limiterThreshold: 24,
  bitDepth: 26, patternEditStep: 27, radioFreq: 44, perfTracksPatterns: 50, perfFxPlaces: 66,
  globalTempo: 176, patternLength: 180, lineInVolume: 505, lineInMute: 506, lineInDelaySendMute: 508,
  lineInReverbSendMute: 510, allPatternsBitmask: 521, reverb: 776, trackNames: 792,
  trackVolume: 960, reverbVolume: 968, delayVolume: 969, dryMixVolume: 973, patternDiv: 1000,
  antialiasingEnable: 1001, limiterMode: 1002, sendsMode: 1004, midiInstrument: 1005,
  delayFilterFrequency: 1262, isHeadroomEnabled: 1264, saturationType: 1265,
  isSnapToZeroEnabled: 1266, midiTrackNames: 1267, allPatternsBitmaskMidi: 1331,
  midiTrackMute: 1586, synthPart: 1596, recorderGainUsb: 1788, maxTracksMode: 1789,
};
export const OFFSETS = { instrument: I, remote: R, values: V };

// ------------------------------------------------------------------------------------------ helpers
const enc = new TextEncoder();
const dec = new TextDecoder('latin1');

let crcTable = null;
/** Standard CRC-32 (zlib/FastCRC32), as the original Tracker computes it. */
export function crc32(bytes, start = 0, end = bytes.length) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function putStr(b, o, s, max) {
  const t = enc.encode(String(s ?? '')).slice(0, max - 1);
  b.fill(0, o, o + max);
  b.set(t, o);
}
function getStr(b, o, max) {
  let e = o;
  while (e < o + max && b[e]) e++;
  return dec.decode(b.subarray(o, e));
}

function writeHeader(dv, id, type, structVersion, size, fw = FW_VERSION) {
  dv.setUint8(0, id.charCodeAt(0));
  dv.setUint8(1, id.charCodeAt(1));
  dv.setUint16(2, type, true);
  for (let i = 0; i < 4; i++) dv.setUint8(4 + i, fw[i]);
  for (let i = 0; i < 4; i++) dv.setUint8(8 + i, structVersion);
  dv.setUint16(12, size, true);
}
function readHeader(b) {
  if (b.length < 16) throw new Error('File too short for a Tracker header.');
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return {
    id: String.fromCharCode(b[0], b[1]), type: dv.getUint16(2, true),
    fwVersion: [...b.subarray(4, 8)], structVersion: b[8], size: dv.getUint16(12, true),
  };
}

/** Frame a point (0..65535) lands on, computed as the firmware does (32-bit floats, truncated). */
export function pointToFrame(point, length) {
  return Math.trunc(Math.fround(Math.fround(point) * Math.fround(Math.fround(length) / POINT_MAX)));
}
/** The point whose frame is closest to `frame` (exact when one exists). Returns {point, frame}. */
export function frameToPoint(frame, length) {
  if (length <= 0) return { point: 0, frame: 0 };
  const guess = Math.round((frame * POINT_MAX) / length);
  let best = null;
  for (let p = Math.max(0, guess - 3); p <= Math.min(POINT_MAX, guess + 3); p++) {
    const f = pointToFrame(p, length);
    if (!best || Math.abs(f - frame) < Math.abs(best.frame - frame)) best = { point: p, frame: f };
  }
  return best;
}

// ------------------------------------------------------------------------------------------ instrument
const ENV_DEFAULTS = [ // defaultInstrumentParams.envelope: amp, pan, cutoff, wtPos/granLen, granPos, finetune
  { amount: 1, delay: 0, attack: 10, hold: 0, decay: 0, sustain: 1, release: 1000, loop: 0, enable: 1 },
  ...Array.from({ length: 5 }, () =>
    ({ amount: 1, delay: 0, attack: 3000, hold: 0, decay: 0, sustain: 1, release: 1000, loop: 0, enable: 0 })),
];

/** The firmware's defaultInstrumentParams (an empty, inactive slot), as a plain object. */
export function defaultInstrument() {
  return {
    isActive: 0, sampleType: 0, fileName: '', length: 0, wtWindowSize: 2048, wtWindowNumber: 0,
    name: '', streamPreferred: false, playMode: PLAY_MODE.oneShot,
    startPoint: 0, loopPoint1: 1, loopPoint2: POINT_MAX - 1, endPoint: POINT_MAX, wtCurrentWindow: 0,
    envelope: ENV_DEFAULTS.map((e) => ({ ...e })),
    lfo: Array.from({ length: 6 }, () => ({ shape: 2, speed: 0, wtBend: 0, wtSust: 0, amount: 0.5 })),
    cutOff: 1, resonance: 0, filterType: 0, filterEnable: 0, tune: 0, fineTune: 0, volume: 50,
    glide: 0, panning: 50, delaySend: 0, slicePlayThru: 0, slices: [], selectedSlice: 0,
    grainLength: 441, grainPosition: 0, grainShape: 0, grainType: 0,
    reverbSend: 0, overdrive: 0, bitDepth: 16, tuneResample: 0,
  };
}

/** Encode an instrument object into the 372-byte strInstrument. */
export function encodeInstrument(ins) {
  const x = { ...defaultInstrument(), ...ins };
  const b = new Uint8Array(L.instrument);
  const dv = new DataView(b.buffer);
  dv.setUint8(I.isActive, x.isActive);
  dv.setUint8(I.sampleType, x.sampleType);
  putStr(b, I.fileName, x.fileName, 32);
  dv.setUint32(I.length, x.length >>> 0, true);
  dv.setUint16(I.wtWindowSize, x.wtWindowSize, true);
  dv.setUint32(I.wtWindowNumber, x.wtWindowNumber, true);
  putStr(b, I.name, '', 4); // unused except name[3] = 'S' (stream this sample)
  if (x.streamPreferred) b[I.name + 3] = 0x53;
  dv.setUint8(I.playMode, x.playMode);
  dv.setUint16(I.startPoint, x.startPoint, true);
  dv.setUint16(I.loopPoint1, x.loopPoint1, true);
  dv.setUint16(I.loopPoint2, x.loopPoint2, true);
  dv.setUint16(I.endPoint, x.endPoint, true);
  dv.setUint32(I.wtCurrentWindow, x.wtCurrentWindow, true);
  for (let i = 0; i < 6; i++) {
    const e = { ...ENV_DEFAULTS[i], ...(x.envelope[i] ?? {}) };
    const o = I.envelope + i * L.env;
    dv.setFloat32(o, e.amount, true);
    dv.setUint16(o + 4, e.delay, true);
    dv.setUint16(o + 6, e.attack, true);
    dv.setUint16(o + 8, e.hold, true);
    dv.setUint16(o + 10, e.decay, true);
    dv.setFloat32(o + 12, e.sustain, true);
    dv.setUint16(o + 16, e.release, true);
    dv.setUint8(o + 18, e.loop);
    dv.setUint8(o + 19, e.enable);
  }
  for (let i = 0; i < 6; i++) {
    const f = { shape: 2, speed: 0, wtBend: 0, wtSust: 0, amount: 0.5, ...(x.lfo[i] ?? {}) };
    const o = I.lfo + i * L.lfo;
    dv.setUint8(o, f.shape);
    dv.setUint8(o + 1, f.speed);
    dv.setUint8(o + 2, f.wtBend);
    dv.setUint8(o + 3, f.wtSust);
    dv.setFloat32(o + 4, f.amount, true);
  }
  dv.setFloat32(I.cutOff, x.cutOff, true);
  dv.setFloat32(I.resonance, x.resonance, true);
  dv.setUint8(I.filterType, x.filterType);
  dv.setUint8(I.filterEnable, x.filterEnable);
  dv.setInt8(I.tune, x.tune);
  dv.setInt8(I.fineTune, x.fineTune);
  dv.setUint8(I.volume, x.volume);
  dv.setUint16(I.glide, x.glide, true);
  dv.setInt16(I.panning, x.panning, true);
  dv.setUint8(I.delaySend, x.delaySend);
  dv.setUint8(I.slicePlayThru, x.slicePlayThru);
  const slices = x.slices.slice(0, MAX_SLICES);
  slices.forEach((s, i) => dv.setUint16(I.slices + 2 * i, s, true));
  dv.setUint8(I.sliceNumber, slices.length);
  dv.setUint8(I.selectedSlice, x.selectedSlice);
  dv.setUint16(I.grainLength, x.grainLength, true);
  dv.setUint16(I.grainPosition, x.grainPosition, true);
  dv.setUint8(I.grainShape, x.grainShape);
  dv.setUint8(I.grainType, x.grainType);
  dv.setUint8(I.reverbSend, x.reverbSend);
  dv.setUint8(I.overdrive, x.overdrive);
  dv.setUint8(I.bitDepth, x.bitDepth);
  dv.setInt8(I.tuneResample, x.tuneResample);
  return b;
}

/** Decode a 372-byte strInstrument (or a view on one). */
export function decodeInstrument(b) {
  const dv = new DataView(b.buffer, b.byteOffset, L.instrument);
  const env = [], lfo = [];
  for (let i = 0; i < 6; i++) {
    const o = I.envelope + i * L.env;
    env.push({ amount: dv.getFloat32(o, true), delay: dv.getUint16(o + 4, true),
      attack: dv.getUint16(o + 6, true), hold: dv.getUint16(o + 8, true),
      decay: dv.getUint16(o + 10, true), sustain: dv.getFloat32(o + 12, true),
      release: dv.getUint16(o + 16, true), loop: b[o + 18], enable: b[o + 19] });
    const p = I.lfo + i * L.lfo;
    lfo.push({ shape: b[p], speed: b[p + 1], wtBend: b[p + 2], wtSust: b[p + 3],
      amount: dv.getFloat32(p + 4, true) });
  }
  const n = Math.min(b[I.sliceNumber], MAX_SLICES);
  return {
    isActive: b[I.isActive], sampleType: b[I.sampleType], fileName: getStr(b, I.fileName, 32),
    length: dv.getUint32(I.length, true), wtWindowSize: dv.getUint16(I.wtWindowSize, true),
    wtWindowNumber: dv.getUint32(I.wtWindowNumber, true), name: '',
    streamPreferred: b[I.name + 3] === 0x53, playMode: b[I.playMode],
    startPoint: dv.getUint16(I.startPoint, true), loopPoint1: dv.getUint16(I.loopPoint1, true),
    loopPoint2: dv.getUint16(I.loopPoint2, true), endPoint: dv.getUint16(I.endPoint, true),
    wtCurrentWindow: dv.getUint32(I.wtCurrentWindow, true), envelope: env, lfo,
    cutOff: dv.getFloat32(I.cutOff, true), resonance: dv.getFloat32(I.resonance, true),
    filterType: b[I.filterType], filterEnable: b[I.filterEnable], tune: dv.getInt8(I.tune),
    fineTune: dv.getInt8(I.fineTune), volume: b[I.volume], glide: dv.getUint16(I.glide, true),
    panning: dv.getInt16(I.panning, true), delaySend: b[I.delaySend], slicePlayThru: b[I.slicePlayThru],
    slices: Array.from({ length: n }, (_, i) => dv.getUint16(I.slices + 2 * i, true)),
    selectedSlice: b[I.selectedSlice], grainLength: dv.getUint16(I.grainLength, true),
    grainPosition: dv.getUint16(I.grainPosition, true), grainShape: b[I.grainShape],
    grainType: b[I.grainType], reverbSend: b[I.reverbSend], overdrive: b[I.overdrive],
    bitDepth: b[I.bitDepth], tuneResample: dv.getInt8(I.tuneResample),
  };
}

/**
 * Write a .pti: header, instrument, CRC, then 16-bit audio. `left` (and `right` for stereo) are
 * Int16Arrays of equal length; stereo audio is stored planar (all left frames, then all right).
 * instrument.length is set from the audio; instrument.isActive defaults to 1.
 */
export function writePti(instrument, left, right = null) {
  if (right && right.length !== left.length) throw new Error('Left and right lengths differ.');
  const frames = left.length;
  const ins = { isActive: 1, ...instrument, length: frames };
  const out = new Uint8Array(L.ptiHeader + frames * 2 * (right ? 2 : 1));
  const dv = new DataView(out.buffer);
  writeHeader(dv, 'TI', 1, INSTRUMENT_FILE_VERSION, L.instrument);
  out.set(encodeInstrument(ins), 16);
  dv.setUint32(L.ptiHeader - 4, crc32(out, 0, L.ptiHeader - 4), true);
  let o = L.ptiHeader;
  for (const ch of right ? [left, right] : [left]) {
    for (let i = 0; i < frames; i++, o += 2) dv.setInt16(o, ch[i], true);
  }
  return out;
}

/** Read a .pti. Returns {instrument, left, right|null, header, crcOk}. */
export function readPti(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const h = readHeader(b);
  if (h.id !== 'TI' || h.type !== 1) throw new Error('Not a Tracker instrument (.pti) file.');
  if (h.size !== L.instrument && h.size !== L.instrument - 4) throw new Error(`Unknown instrument size ${h.size}.`);
  if (h.size !== L.instrument) throw new Error('Instrument files older than version 8 are not supported.');
  const instrument = decodeInstrument(b.subarray(16, 16 + L.instrument));
  // Before version 9 the volume scale was half as steep; the firmware moves old values the same way when it loads them.
  if (h.structVersion < 9 && instrument.volume)
    instrument.volume = Math.max(1, Math.min(100, Math.round(50.5 + 2 * (instrument.volume - 50.5))));
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const dataOffset = b.length > 16 + h.size ? L.ptiHeader : 16 + h.size;
  const stored = b.length >= L.ptiHeader ? dv.getUint32(L.ptiHeader - 4, true) : 0;
  const crcOk = stored === 0 ? null : stored === crc32(b, 0, L.ptiHeader - 4);
  const dataBytes = b.length - dataOffset;
  const frames = instrument.length;
  const stereo = frames > 0 && dataBytes === frames * 4;
  const n = stereo ? frames : Math.min(frames || dataBytes >> 1, dataBytes >> 1);
  const left = new Int16Array(n), right = stereo ? new Int16Array(n) : null;
  for (let i = 0; i < n; i++) left[i] = dv.getInt16(dataOffset + 2 * i, true);
  if (stereo) for (let i = 0; i < n; i++) right[i] = dv.getInt16(dataOffset + 2 * (n + i), true);
  return { instrument, left, right, header: h, crcOk };
}

// ------------------------------------------------------------------------------------------ pattern
/** An empty step. note: 0..127, or NOTE_EMPTY / NOTE_OFF*; volume and micromove: 0..100 or -1. */
export const emptyStep = () => ({ note: NOTE_EMPTY, instrument: 0, fx: [{ type: 0, value: 0 }, { type: 0, value: 0 }],
  volume: -1, micromove: -1 });

/** A pattern of 16 tracks (8 sample, 8 MIDI), each `length` steps (1..128). */
export function emptyPattern(length = 32) {
  return { tracks: Array.from({ length: ALL_TRACKS }, () => ({ length,
    steps: Array.from({ length: STEPS }, emptyStep) })) };
}

/**
 * Write a .mtp. Default: version 6 with 16 tracks (what CE saves on every model). `version: 5`
 * writes the stock-firmware layout (no volume/micromove columns: they are dropped), with
 * `tracks: 16` (Tracker+ / Mini) or `tracks: 12` (8 sample + 4 MIDI).
 */
export function writePattern(pattern, { version = 6, tracks = 16 } = {}) {
  if (![5, 6].includes(version) || ![12, 16].includes(tracks)) throw new Error('Unsupported pattern layout.');
  const stepSize = version === 6 ? L.step : L.stepV5;
  const trackSize = 1 + STEPS * stepSize;
  const size = L.patternTracks + tracks * trackSize + 4;
  const out = new Uint8Array(size);
  const dv = new DataView(out.buffer);
  writeHeader(dv, 'KS', 2, version, size, [FW_VERSION[0], FW_VERSION[1], FW_VERSION[2], FW_VERSION[0]]);
  dv.setFloat32(16, 100, true); // tempoRezerwa / swingRez: unused, as the firmware initialises them
  dv.setFloat32(20, 50, true);
  for (let t = 0; t < tracks; t++) {
    const tr = pattern.tracks[t] ?? { length: pattern.tracks[0]?.length ?? 32, steps: [] };
    const base = L.patternTracks + t * trackSize;
    out[base] = Math.max(1, Math.min(STEPS, tr.length)) - 1;
    for (let s = 0; s < STEPS; s++) {
      const st = { ...emptyStep(), ...(tr.steps[s] ?? {}) };
      const o = base + 1 + s * stepSize;
      dv.setInt8(o, st.note);
      dv.setUint8(o + 1, st.instrument);
      for (let k = 0; k < 2; k++) {
        dv.setUint8(o + 2 + 2 * k, st.fx[k]?.type ?? 0);
        dv.setUint8(o + 3 + 2 * k, st.fx[k]?.value ?? 0);
      }
      if (version === 6) {
        dv.setInt8(o + 6, st.volume);
        dv.setInt8(o + 7, st.micromove);
      }
    }
  }
  dv.setUint32(size - 4, crc32(out, 0, size - 4), true);
  return out;
}

/** Read a .mtp (versions 5 and 6, 12 or 16 tracks). Missing tracks come back empty. */
export function readPattern(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const h = readHeader(b);
  if (h.id !== 'KS') throw new Error('Not a Tracker pattern (.mtp) file.');
  const v6 = h.structVersion >= 6;
  const stepSize = v6 ? L.step : L.stepV5;
  const trackSize = 1 + STEPS * stepSize;
  const tracks = Math.round((b.length - L.patternTracks - 4) / trackSize);
  if (tracks < 1 || tracks > ALL_TRACKS || L.patternTracks + tracks * trackSize + 4 !== b.length)
    throw new Error(`Unknown pattern size ${b.length} for version ${h.structVersion}.`);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const p = emptyPattern();
  for (let t = 0; t < tracks; t++) {
    const base = L.patternTracks + t * trackSize;
    const tr = p.tracks[t];
    tr.length = Math.min(b[base], STEPS - 1) + 1;
    for (let s = 0; s < STEPS; s++) {
      const o = base + 1 + s * stepSize;
      tr.steps[s] = { note: dv.getInt8(o), instrument: b[o + 1],
        fx: [{ type: b[o + 2], value: b[o + 3] }, { type: b[o + 4], value: b[o + 5] }],
        volume: v6 ? dv.getInt8(o + 6) : -1, micromove: v6 ? dv.getInt8(o + 7) : -1 };
    }
  }
  const stored = dv.getUint32(b.length - 4, true);
  return { ...p, savedTracks: tracks, header: h,
    crcOk: stored === 0 ? null : stored === crc32(b, 0, b.length - 4) };
}

// ------------------------------------------------------------------------------------------ project
const SYNTH_PART_TYPES = [3, 0, 2]; // Synth.cpp kDefaultSettings

/** Defaults for a new project (cFileManager::getDefaultValues / getDefaultSong). */
export function defaultProject() {
  return {
    name: '', path: '/Projects', tempo: 130, patternLength: 32, playlist: [1],
    trackNames: Array.from({ length: 8 }, (_, i) => `Track ${i + 1}`),
    midiTrackNames: Array.from({ length: 8 }, (_, i) => `Midi ${i + 9}`),
    trackVolume: Array(8).fill(86), trackMute: Array(8).fill(0),
    reverb: { size: 0.5, damp: 0.5, predelay: 0.5, diffusion: 0.68 },
    delay: { feedback: 50, time: 500, params: 0 },
    reverbVolume: 86, delayVolume: 86, dryMixVolume: 86,
    snapToZero: 1, raw: null,
  };
}

/**
 * Write project.mt. `p` is defaultProject() with changes. Patterns in the playlist are marked as
 * used. If p.raw holds a project read with readProject, unknown bytes are kept from it.
 */
export function writeProject(p) {
  const x = { ...defaultProject(), ...p };
  const out = new Uint8Array(L.projectFile);
  if (x.raw && x.raw.length === L.projectFile) out.set(x.raw);
  const dv = new DataView(out.buffer);
  writeHeader(dv, 'MT', 0, PROJECT_FILE_VERSION, L.projectFile);
  const r = 16, v = r + R.values;
  if (!x.raw) {
    // getDefaultValues
    out[v + V.actualPattern] = 1;
    out[v + V.padBoardNoteOffset] = 11;
    out[v + V.padBoardRootNote] = 24;
    out[v + V.padBoardMaxVoices] = 8;
    dv.setUint16(v + V.limiterAttack, 100, true);
    dv.setFloat32(v + V.limiterRelease, 0.512, true);
    dv.setUint16(v + V.limiterThreshold, 30200, true);
    out[v + V.bitDepth] = 16;
    out[v + V.patternEditStep] = 1;
    dv.setFloat32(v + V.radioFreq, 87.5, true);
    for (let i = 0; i < 8; i++) dv.setUint16(v + V.perfTracksPatterns + 2 * i, 1, true);
    for (let i = 0; i < 12; i++) out[v + V.perfFxPlaces + i] = i + 1;
    out[v + V.lineInVolume] = 86;
    out[v + V.lineInMute] = 1;
    out[v + V.lineInDelaySendMute] = 1;
    out[v + V.lineInReverbSendMute] = 1;
    out[v + V.patternDiv] = 3;
    out[v + V.antialiasingEnable] = 1;
    out[v + V.limiterMode] = 0;
    out[v + V.sendsMode] = 1; // post-fader
    for (let ch = 0; ch < 16; ch++) {
      const o = v + V.midiInstrument + 16 * ch;
      out.set([ch, 127, 1, 5, 7, 11, 64, 128, 0], o);
    }
    dv.setUint16(v + V.delayFilterFrequency, 20000, true);
    out[v + V.isHeadroomEnabled] = 1;
    out[v + V.saturationType] = 1; // kSoftClip
    for (let part = 0; part < 3; part++) { // Synth::initSynthPartSettings (Tracker+ / Mini)
      const o = v + V.synthPart + 64 * part;
      dv.setFloat32(o, -9, true);
      dv.setInt32(o + 4, 1, true);
      dv.setInt32(o + 8, SYNTH_PART_TYPES[part], true);
      putStr(out, o + 16, 'Init', 32);
    }
    out[v + V.maxTracksMode] = 3; // 16 tracks
  }
  // Song
  out.fill(0, r + R.song, r + R.song + SONG_SLOTS);
  x.playlist.slice(0, SONG_SLOTS).forEach((n, i) => { out[r + R.song + i] = n; });
  out[r + R.playlistPos] = 0;
  // Values we set
  dv.setFloat32(v + V.globalTempo, x.tempo, true);
  dv.setUint16(v + V.patternLength, x.patternLength, true);
  dv.setUint8(v + V.delayFeedback, x.delay.feedback);
  dv.setUint16(v + V.delayTime, x.delay.time, true);
  dv.setUint8(v + 14, x.delay.params);
  const rv = [x.reverb.size, x.reverb.damp, x.reverb.predelay, x.reverb.diffusion];
  rv.forEach((f, i) => dv.setFloat32(v + V.reverb + 4 * i, f, true));
  for (let t = 0; t < 8; t++) {
    putStr(out, v + V.trackNames + 21 * t, x.trackNames[t] ?? `Track ${t + 1}`, 21);
    putStr(out, v + V.midiTrackNames + 8 * t, x.midiTrackNames[t] ?? `Midi ${t + 9}`, 8);
    out[v + V.trackVolume + t] = x.trackVolume[t] ?? 86;
    out[v + 28 + t] = x.trackMute[t] ?? 0;
  }
  out[v + V.reverbVolume] = x.reverbVolume;
  out[v + V.delayVolume] = x.delayVolume;
  out[v + V.dryMixVolume] = x.dryMixVolume;
  out[v + V.isSnapToZeroEnabled] = x.snapToZero;
  for (const n of x.playlist) if (n >= 1 && n <= PATTERNS) {
    out[v + V.allPatternsBitmask + n - 1] = 1;
    out[v + V.allPatternsBitmaskMidi + n - 1] = 1;
  }
  putStr(out, r + R.projectName, x.name, 33);
  putStr(out, r + R.projectPath, x.path, 222);
  dv.setUint32(L.projectData, crc32(out, 0, L.projectData), true);
  return out;
}

/**
 * Read project.mt. The firmware only ever added to the end of the values, so files of structure version 12 (stock firmware 1.4)
 * and later are read too: what they don't have gets the firmware's default. In a shorter file the project's name isn't read.
 */
export function readProject(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const h = readHeader(b);
  if (h.id !== 'MT') throw new Error('Not a Tracker project (project.mt) file.');
  const whole = h.size === L.projectFile;
  if (b.length < h.size || h.size > L.projectFile || h.size < 16 + R.values + V.sendsMode || h.structVersion < 12)
    throw new Error(h.size > L.projectFile ? 'project.mt is from newer Tracker firmware than this page knows.'
      : `project.mt is from an old firmware (structure version ${h.structVersion}). Open and save the project on a Tracker with newer firmware first.`);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const r = 16, v = r + R.values;
  const playlist = [];
  for (let i = 0; i < SONG_SLOTS && b[r + i]; i++) playlist.push(b[r + i]);
  const stored = dv.getUint32(h.size - 4, true), since = (version, x, or) => (h.structVersion >= version ? x() : or);
  return {
    header: h, crcOk: stored === 0 ? null : stored === crc32(b, 0, h.size - 4),
    name: whole ? getStr(b, r + R.projectName, 33) : '', path: whole ? getStr(b, r + R.projectPath, 222) : '',
    tempo: dv.getFloat32(v + V.globalTempo, true), patternLength: dv.getUint16(v + V.patternLength, true),
    playlist,
    trackNames: Array.from({ length: 8 }, (_, t) => getStr(b, v + V.trackNames + 21 * t, 21)),
    midiTrackNames: Array.from({ length: 8 }, (_, t) => since(16, () => getStr(b, v + V.midiTrackNames + 8 * t, 8), `Midi ${t + 9}`)),
    trackVolume: [...b.subarray(v + V.trackVolume, v + V.trackVolume + 8)],
    trackMute: [...b.subarray(v + 28, v + 36)],
    reverb: { size: dv.getFloat32(v + V.reverb, true), damp: dv.getFloat32(v + V.reverb + 4, true),
      predelay: dv.getFloat32(v + V.reverb + 8, true), diffusion: dv.getFloat32(v + V.reverb + 12, true) },
    delay: { feedback: b[v + V.delayFeedback], time: dv.getUint16(v + V.delayTime, true), params: b[v + 14] },
    reverbVolume: b[v + V.reverbVolume], delayVolume: b[v + V.delayVolume], dryMixVolume: b[v + V.dryMixVolume],
    snapToZero: since(15, () => b[v + V.isSnapToZeroEnabled], 0), maxTracksMode: since(18, () => b[v + V.maxTracksMode], 3),
    sendsMode: b[v + V.sendsMode], raw: whole ? b.slice(0, L.projectFile) : null,
  };
}

// ------------------------------------------------------------------------------------------ folder
/** File name the firmware looks for: "<slot> <name>.pti", slot 1..48. */
export function instrumentFileName(slot, name) {
  const clean = String(name).replace(/[\\/:*?"<>|]/g, '_').slice(0, 31);
  return `${slot} ${clean}.pti`;
}
export const patternFileName = (n) => `pattern_${String(n).padStart(2, '0')}.mtp`;

/**
 * Lay out a whole project folder. project: defaultProject() fields; patterns: Map or object
 * {number: pattern}; instruments: array of {slot (1..48), name, bytes (a .pti)}.
 * Returns [{path, bytes}] relative to the SD card root (Projects/<name>/...).
 */
export function projectFolder(project, patterns, instruments, opts = {}) {
  const name = String(project.name || 'RosettaGM').replace(/[\\/:*?"<>|]/g, '_').slice(0, 32);
  const dir = `Projects/${name}`;
  const files = [{ path: `${dir}/project.mt`, bytes: writeProject({ ...project, name, path: '/Projects' }) }];
  const entries = patterns instanceof Map ? [...patterns] : Object.entries(patterns);
  for (const [n, pat] of entries) files.push({ path: `${dir}/patterns/${patternFileName(+n)}`, bytes: writePattern(pat, opts) });
  for (const ins of instruments) files.push({ path: `${dir}/instruments/${instrumentFileName(ins.slot, ins.name)}`, bytes: ins.bytes });
  return files;
}
