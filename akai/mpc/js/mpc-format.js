// SPDX-License-Identifier: MPL-2.0
// Akai MPC projects (.xpj) and programs (.xpm): the files MPC 3 (One, Live, X, Key, XL, Force, MPC 3 Beats) and the MPC
// Sample save, a five-line header and JSON, gzipped. The layout is described in akai/mpc/docs/mpc-file-format.md (from
// Akai's own MPC SDK, MIT, and from files saved by real units). The templates in data/ hold every field with its default;
// this module fills in names, sounds, notes and the song. No DOM here: the pages and the tests share it.

export const PPQ = 960;
const MARK = '\u0001';                               // in front of a number that must be written exactly as it stands
export const VOLUME_0DB = 0.7079457640647888;
export const PROGRAM = { drum: 0, keygroup: 1 };
export const TRIGGER = { oneShot: 0, noteOff: 1, noteOn: 2, toggle: 3 };
const clone = (x) => structuredClone(x);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** A decimal number: an MPC needs 1.0 where JavaScript writes 1. */
export const F = (x) => { if (!Number.isFinite(x)) throw new Error('not a number'); const s = String(x); return MARK + (/[.e]/.test(s) ? s : `${s}.0`); };
/** A fader position for a gain in dB (0.7079 is 0 dB, 1.0 is +6 dB). */
export const volumeFor = (db) => F(clamp(VOLUME_0DB * 10 ** (db / 40), 0, 1));
/** An envelope time as the MPC's 0..1: 30 s at the top, the curve MPC 3 uses for portamento. Not yet checked by ear. */
export const timeFor = (seconds) => F(seconds <= 0.03 ? 0 : clamp(1 + Math.log(seconds / 30) / 7, 0, 1));

/** Names of files, tracks and samples: no characters a memory card or the MPC would trip over. */
export const safeName = (s, max = 40, or = 'Untitled') => String(s ?? '').normalize('NFKD').replace(/[^\x20-\x7e]+/g, '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).replace(/[. ]+$/, '') || or;
/** Project names have no spaces, as other tools found the MPC Sample likes it. */
export const projectName = (s) => safeName(s, 32, 'Song').replace(/[^\w-]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '') || 'Song';

// ---------- the container ----------
const HEADER_TYPE = { project: 'SerialisableProjectData', program: 'SerialisableProgramData' };
export function toJson(data) {
  return JSON.stringify({ data }).replace(/"\\u0001([^"]*)"/g, '$1');
}
async function squeeze(bytes, how) {
  const C = how === 'gzip' ? new CompressionStream('gzip') : new DecompressionStream('gzip');
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(C)).arrayBuffer());
}
export async function writeContainer(header, type, data) {
  const head = [header[0], header[1], HEADER_TYPE[type], header[3], header[4]].join('\n');
  return squeeze(new TextEncoder().encode(`${head}\n${toJson(data)}`), 'gzip');
}
/** Reads an .xpj or JSON .xpm: { header, data }. Numbers become JavaScript numbers, so don't write the result back. */
export async function readContainer(bytes) {
  const raw = bytes[0] === 0x1f && bytes[1] === 0x8b ? await squeeze(bytes, 'gunzip') : bytes;
  const text = new TextDecoder().decode(raw), lines = text.split('\n', 5), at = lines.reduce((n, l) => n + l.length + 1, 0);
  if (lines[0] !== 'ACVS') throw new Error('Not an MPC project or program.');
  return { header: lines, data: JSON.parse(text.slice(at)).data };
}

// ---------- samples ----------
/**
 * A 16-bit WAV with the root note and loop where the MPC looks for them (the smpl chunk).
 * sample: { audio: Int16Array (interleaved), channels, rate, root, loop: [start, end) in frames | null }
 */
export function writeWav({ audio, channels = 1, rate = 44100, root = 60, loop = null }) {
  const data = audio.length * 2, smpl = 36 + (loop ? 24 : 0), out = new Uint8Array(44 + data + 8 + smpl), dv = new DataView(out.buffer);
  let p = 0;
  const id = (s) => { for (const c of s) out[p++] = c.charCodeAt(0); }, u32 = (v) => { dv.setUint32(p, v, true); p += 4; }, u16 = (v) => { dv.setUint16(p, v, true); p += 2; };
  id('RIFF'); u32(out.length - 8); id('WAVE');
  id('fmt '); u32(16); u16(1); u16(channels); u32(rate); u32(rate * channels * 2); u16(channels * 2); u16(16);
  id('smpl'); u32(smpl); u32(0); u32(0); u32(Math.floor(1e9 / rate)); u32(root); u32(0); u32(0); u32(0); u32(loop ? 1 : 0); u32(0);
  if (loop) { u32(0); u32(0); u32(loop[0]); u32(loop[1]); u32(0); u32(0); }
  id('data'); u32(data);
  for (let i = 0; i < audio.length; i++, p += 2) dv.setInt16(p, audio[i], true);
  return out;
}
/** A ready WAV with its root note and loop put in (or put right): the MPC reads them from the file as well as from the program. */
export function tagWav(bytes, { root = 60, loop = null }) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), tag = (o) => String.fromCharCode(...bytes.subarray(o, o + 4)), keep = [];
  let rate = 44100;
  if (bytes.length < 44 || tag(0) !== 'RIFF') return bytes;
  for (let o = 12; o + 8 <= bytes.length;) {
    const id = tag(o), size = Math.min(dv.getUint32(o + 4, true), bytes.length - o - 8);
    if (id === 'fmt ') rate = dv.getUint32(o + 12, true);
    if (id === 'fmt ' || id === 'data') keep.push([id, bytes.subarray(o + 8, o + 8 + size)]);
    o += 8 + size + (size & 1);
  }
  const s = new DataView(new ArrayBuffer(36 + (loop ? 24 : 0)));
  s.setUint32(8, Math.floor(1e9 / rate), true); s.setUint32(12, root, true); s.setUint32(28, loop ? 1 : 0, true);
  if (loop) { s.setUint32(44, loop[0], true); s.setUint32(48, loop[1], true); }
  const parts = [keep.find((x) => x[0] === 'fmt '), ['smpl', new Uint8Array(s.buffer)], keep.find((x) => x[0] === 'data')];
  if (parts.some((x) => !x)) return bytes;
  const out = new Uint8Array(12 + parts.reduce((n, [, b]) => n + 8 + b.length + (b.length & 1), 0)), od = new DataView(out.buffer), put = (o, id) => { for (let i = 0; i < 4; i++) out[o + i] = id.charCodeAt(i); };
  put(0, 'RIFF'); od.setUint32(4, out.length - 8, true); put(8, 'WAVE');
  let p = 12;
  for (const [id, b] of parts) { put(p, id); od.setUint32(p + 4, b.length, true); out.set(b, p + 8); p += 8 + b.length + (b.length & 1); }
  return out;
}
const wavOf = (s) => (s.wav ? tagWav(s.wav, s) : writeWav(s));
/** A sample's length; one kept as a ready WAV (s.wav) says it itself. */
export const framesOf = (s) => s.frames ?? s.audio.length / (s.channels ?? 1);
const sampleEntry = (s) => ({ version: 1, name: s.name, path: `${s.name}.wav`, loadImpl: 0, metadata: { tempo: F(0), rootNote: s.root ?? 60, tune: F(0), key: 'C Major' } });
/** Each sample once, by name. */
export function uniqueSamples(programs) {
  const by = new Map();
  for (const p of programs) for (const x of p.zones ?? p.pads) { const had = by.get(x.sample.name); if (had && had !== x.sample) throw new Error(`two samples are called ${x.sample.name}`); by.set(x.sample.name, x.sample); }
  return [...by.values()];
}

// ---------- programs ----------
function setLayer(layer, { sample, root = null, coarse = 0, fine = 0 }, keygroup) {
  const loop = sample.loop, frames = framesOf(sample);
  Object.assign(layer, { sampleName: sample.name, sampleFile: `${sample.name}.wav`, sliceIndex: 128, coarseTune: coarse, fineTune: fine,
    // 0 means "the sample's own", so notes are stored one up
    rootNote: keygroup ? root + 1 : 0, keyTrackEnable: keygroup,
    loop: false, loopMode: loop ? 1 : 0, layerLoopModeOverridesSliceLoopMode: false });
  Object.assign(layer.sliceInfo, { Start: 0, End: loop ? loop[1] : frames - 1, LoopStart: loop ? loop[0] : 0, LoopMode: loop ? 1 : 0, LoopCrossfadeLength: 0 });
}
function setEnvelope(env, { attack = 0, release = 0, oneShot }) {
  env.Attack.value0 = F(attack ? parseFloat(timeFor(attack).slice(1)) : 0);
  Object.assign(env, { Decay: { value0: F(1) }, Sustain: { value0: F(1) }, Release: { value0: oneShot ? F(0) : timeFor(release) },
    AD: { value0: oneShot }, OneShot: { value0: oneShot }, DecayFromEnd: { value0: !oneShot } });
}
const instrumentOf = (t) => { const i = clone(t.instrument); i.layersv = Array.from({ length: t.layers }, () => clone(t.layer)); return i; };

/**
 * A program object. spec: { name, kind: 'drum' | 'keygroup', volume (dB), pan (0..1), colour,
 *   mono (keygroup), zones: [{ lo, hi, root, sample, release, attack, gain (dB), fine }]
 *   pads (drum): [{ pad 0..127, sample, coarse, fine, held (plays while the note lasts), release, attack, gain (dB), pan, choke (mute group 1..32) }] }
 */
export function makeProgram(template, spec) {
  const t = template[spec.kind], p = clone(t.program);
  if (!t.program) throw new Error(`this MPC has no ${spec.kind} programs`);
  p.name = spec.name;
  for (const q of p.customQLinks ?? []) for (const target of q.targetData ?? []) target.track = spec.name;
  p.mixable.volume = volumeFor(spec.volume ?? 0);
  p.mixable.pan = F(clamp(spec.pan ?? 0.5, 0, 1));
  if (spec.colour != null) p.programPads.universalPad = spec.colour;
  const samples = uniqueSamples([spec]);
  if ('samples' in p) p.samples = samples.map(sampleEntry);
  if (spec.kind === 'keygroup') {
    if (!spec.zones.length || spec.zones.length > 128) throw new Error('a keygroup program has 1 to 128 keygroups');
    p.drum.monophonic = !!spec.mono;
    p.drum.poliphony = spec.mono ? 1 : 0;
    p.keygroup.numKeygroups = spec.zones.length;
    p.drum.instruments = [...spec.zones].sort((a, b) => a.lo - b.lo).map((z) => {
      const i = instrumentOf(t);
      Object.assign(i, { lowNote: z.lo, highNote: z.hi, triggerMode: TRIGGER.noteOn });
      i.mixable.volume = volumeFor(z.gain ?? 0);
      setEnvelope(i.synthSection.ampEnvelope, { attack: z.attack, release: z.release, oneShot: false });
      setLayer(i.layersv[0], z, true);
      return i;
    });
  } else {
    p.drum.poliphony = 0;
    const byPad = new Map(spec.pads.map((x) => [x.pad, x]));
    p.drum.instruments = Array.from({ length: 128 }, (_, n) => {
      const i = instrumentOf(t), x = byPad.get(n);
      if (!x) return i;
      Object.assign(i, { triggerMode: x.held ? TRIGGER.noteOn : TRIGGER.oneShot, whichMuteGroup: x.choke ?? 0 });
      i.mixable.volume = volumeFor(x.gain ?? 0);
      i.mixable.pan = F(clamp(x.pan ?? 0.5, 0, 1));
      setEnvelope(i.synthSection.ampEnvelope, { attack: x.attack, release: x.release ?? 0, oneShot: !x.held });
      setLayer(i.layersv[0], x, false);
      return i;
    });
  }
  return p;
}
/** The pad that plays a MIDI note, and back: pad A01 is note 36. */
export const padForNote = (n) => (n - 36 + 128) % 128;
export const noteForPad = (p) => (p + 36) % 128;
export const padName = (p) => `${'ABCDEFGH'[p >> 4]}${String((p & 15) + 1).padStart(2, '0')}`;

/** One program as files: the .xpm and its folder of samples. */
export async function programFiles(template, spec, folder = '') {
  const name = safeName(spec.name, 60), at = folder ? `${folder}/` : '';
  return [{ name: `${at}${name}.xpm`, data: await writeContainer(template.header, 'program', makeProgram(template, spec)) },
    ...uniqueSamples([spec]).map((s) => ({ name: `${at}${name}_[ProgramData]/${s.name}.wav`, data: wavOf(s) }))];
}

// ---------- the limiter ----------
const B64 = '.ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+';
/** Bytes as MPC stores a plugin's state: the length, a point, then six bits a character, lowest bits first. */
export function toState(bytes) {
  let s = '';
  for (let bit = 0; bit < bytes.length * 8; bit += 6) { const i = bit >> 3, two = bytes[i] | ((bytes[i + 1] ?? 0) << 8); s += B64[(two >> (bit & 7)) & 63]; }
  return `${bytes.length}.${s}`;
}
/** AIR Limiter as an insert, its settings as they are on its screen: gain -12 to 36 dB, ceiling -24 to 0 dB, look ahead 0 to 20 ms, release 10 to 10000 ms. */
export function limiterInsert({ gain, ceiling = -1, lookAhead = 2, release = 100 }) {
  const text = new TextEncoder(), out = new Uint8Array(123), dv = new DataView(out.buffer);
  out.set(text.encode('ACVS')); out.set(text.encode('AIR Limiter'), 8);
  dv.setUint32(72, 1, true); dv.setUint32(76, 6, true);
  [(gain + 12) / 48, (ceiling + 24) / 24, lookAhead / 20, Math.log10(release / 10) / 3, 0, 0].forEach((v, i) => dv.setFloat32(80 + i * 4, clamp(v, 0, 1), true));      // then LF Mono, and one we don't know
  out.set(text.encode('Init\0PRESETNAME'), 104); dv.setUint32(119, 5, true);
  return { index: 0, plugin: { version: 2, is64Bits: true, description: { version: 1, name: 'AIR Limiter', descriptiveName: 'AIR Limiter', pluginFormatName: 'MPC', category: '', manufacturerName: 'AIR Music Technology', fileOrIdentifier: 'MPC:AIR Limiter', uid: 1631997037, isInstrument: false, numInputChannels: 2, numOutputChannels: 2 }, state: toState(out), programNumber: 0, presetName: 'Init', presetEdited: false }, enable: true };
}

// ---------- projects ----------
function noteEvent(template, n) {
  const e = clone(template.note);
  e.time = Math.max(0, Math.round(n.time));
  Object.assign(e.note, { note: n.note, velocity: F(clamp(n.velocity, 1, 127) / 127), length: Math.max(1, Math.round(n.length)) });
  return e;
}
function clipOf(template, name, pulses, sig, notes = []) {
  const c = clone(template.clip);
  Object.assign(c, { name, startPulses: 0, endPulses: pulses, loopStartPulses: 0, loopEndPulses: pulses });
  if (c.timeSignatureList) c.timeSignatureList.timeSignatures = [clone(sig)];
  c.eventList.events = [...notes].sort((a, b) => a.time - b.time || a.note - b.note).map((n) => noteEvent(template, n));
  return c;
}
/**
 * A project object. spec: { name, tempo, tracks: [{ program: spec for makeProgram, colour, mute }],
 *   sequences: [{ name, bars, tempo, timeSig: [n, d], clips: { track name: [{ time, note, velocity, length }] in pulses } }],
 *   song: [{ sequence: index, repeats }], limiter: settings for limiterInsert on the main output, or nothing }
 */
export function makeProject(template, spec) {
  const p = clone(template.project), names = new Set(template.buses.map((b) => b.name));
  if (!spec.tracks.length || !spec.sequences.length) throw new Error('nothing to write');
  if (spec.sequences.length > 128) throw new Error(`the song needs ${spec.sequences.length} sequences and an MPC has 128`);
  const tracks = spec.tracks.map((x) => {
    if (names.has(x.program.name)) throw new Error(`two tracks are called ${x.program.name}`);
    names.add(x.program.name);
    const t = clone(template.track), program = makeProgram(template, x.program);
    Object.assign(t, { name: x.program.name, colour: x.colour ?? 0, mute: !!x.mute, program });
    if ('samples' in t) t.samples = uniqueSamples([x.program]).map(sampleEntry);
    return t;
  });
  p.tracks = [...tracks, ...clone(template.buses)];
  p.samples = uniqueSamples(spec.tracks.map((x) => x.program)).map(sampleEntry);
  p.masterTempo = F(spec.tempo);
  p.originalCreatorProductIdentifier = p.lastSavedProductIdentifier = template.project.lastSavedProductIdentifier;
  const all = p.tracks.map((t) => t.name).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  p.clipPlayerData.trackClipTransportMap = all.map((key) => ({ key, value: [{ key: 0, value: 0 }] }));
  // Loop is off: with it on, MPC 3 Beats keeps repeating a sequence in Song mode too, and the song never moves on (Ian, 26 Dec 2026).
  p.sequences = spec.sequences.map((s, key) => {
    const [num, den] = s.timeSig ?? [4, 4], sig = { beatsPerBar: num, beatLength: (PPQ * 4) / den, barStart: 0 }, pulses = Math.round(s.bars * num * sig.beatLength);
    const q = clone(template.sequence);
    Object.assign(q, { name: s.name ?? `Sequence ${String(key + 1).padStart(2, '0')}`, bpm: F(s.tempo ?? spec.tempo), lengthBars: s.bars, loopStartBar: 0, loopEndBar: s.bars, loop: false, lengthPulses: pulses, loopStartPulses: 0, loopEndPulses: pulses });
    q.timeSignatureTrack.timeSignatures = [sig];
    q.trackClipMaps = [all.map((name) => ({ key: name, value: clipOf(template, name, pulses, sig, s.clips[name]) }))];
    return { key, value: q };
  });
  // The main output is written twice, as a track and in the mixer, and a saved project has the same effects in both.
  if (spec.limiter) for (const bus of [p.tracks.find((t) => t.name === 'Out 1/2').program, p.mixer.outputs[0]]) bus.mixable.inserts.effects = [limiterInsert(spec.limiter)];
  if (spec.song?.length) Object.assign(p.songs[0], { name: spec.name, items: spec.song.map((x) => ({ version: 1, 'item.sequenceIndex': x.sequence, 'item.repeats': x.repeats ?? 1 })) });
  return p;
}
/** A project as files: <name>.xpj beside <name>_[ProjectData] with its samples. */
export async function projectFiles(template, spec) {
  const name = projectName(spec.name);
  return [{ name: `${name}.xpj`, data: await writeContainer(template.header, 'project', makeProject(template, { ...spec, name: safeName(spec.name) })) },
    ...uniqueSamples(spec.tracks.map((x) => x.program)).map((s) => ({ name: `${name}_[ProjectData]/${s.name}.wav`, data: wavOf(s) }))];
}
