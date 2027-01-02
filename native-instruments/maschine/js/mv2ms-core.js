// Move2Maschine core: an Ableton Move Set (.ablbundle) -> a Maschine 3 project (.mxprj) for the Maschine+.
// Runs in browsers and Node. Reads the Set's Song.abl and samples, and writes with Circuit2Maschine's
// Template 4 (data/c2m-template.mxprj, byte map data/c2m-plan.json) through MIDI2Maschine's writer
// (m2ms-core.js fillProject: values rewritten in place, nothing added).
//
// Layout 0.1 (docs/move2maschine-design.md):
// - Move track 1-4 -> group A-D (E-H stay empty). Each group's pad 1 is a Sampler with 16 zones:
//   - a drum kit: each pad's sample at its own key (36-51, pad 1 = 36), Voice_Transpose kept;
//   - a Melodic Sampler: its sample over the keyboard, root C3 (60) less Voice_Transpose, as the Move plays it;
//   - a MoveGM preset (samples named MGM_...): the MaschineGM sound with the same GM number, or GM Kit 001
//     Standard for the MoveGM kit (better: multisampled and stereo); the Set's own samples in Advanced;
//   - Drift and Wavetable synths: a MaschineGM sound guessed from the preset's name and folder;
//   - audio tracks: each clip's sample on its own key, one note at the start of the clip.
// - Move scene n -> Maschine Scene n; the clip in slot n -> the group's pattern n (same numbers).
//   A clip's loop is the pattern (its notes and length); an empty slot leaves the scene slot empty.
// - Reverb and Delay inserts (and a drum kit's return reverb) -> Aux 1 / Aux 2 levels, which go to the
//   template's Plate Reverb (group A pad 15) and Beat Delay (pad 16).
import { readZip } from '../../../novation/circuit/js/vendor/zip.js';
import { guessProgram, guessDrumNotes } from '../../../novation/circuit/js/song.js';
import { fillProject, FOLD, PPQ } from './m2ms-core.js?v=20261224ls';
import { wavInfo, safeName } from './c2ms-core.js?v=20261224ls';

export const VERSION = '0.2.3';
export const GROUPS = 'ABCDEFGH';
const ZONES = 16;
const STEP = PPQ / 4;                            // pattern lengths round up to a 1/16 step
const BEAT = PPQ;                                // Move times are in beats (quarter notes)
const td = new TextDecoder();

// A parameter is a bare value or { value, ... } (macro-mapped, automated or edited from its preset).
const pv = (x) => (x && typeof x === 'object' && 'value' in x ? x.value : x);
const num = (x, d = 0) => { const v = Number(pv(x)); return Number.isFinite(v) ? v : d; };

// "Samples/Kick%20909%202.wav" -> "Kick 909 2.wav"
export const uriName = (uri) => { const f = String(uri || '').split('/').pop(); try { return decodeURIComponent(f); } catch { return f; } };
// "ableton:/packs/abl-core-library/Track%20Presets/Bass/Acid%20303.json" -> { name: 'Acid 303', folder: 'Bass' }
export function presetOf(uri) {
  if (!uri) return { name: '', folder: '' };
  const parts = String(uri).split('/').map((p) => { try { return decodeURIComponent(p); } catch { return p; } });
  const i = parts.indexOf('Track Presets');
  return { name: parts[parts.length - 1].replace(/\.(json|ablpreset)$/i, ''), folder: i >= 0 ? parts.slice(i + 1, -1).join('/') : '' };
}

// AIFF/AIFC header: { frames, rate, channels, bits } (null if it isn't one).
export function aiffInfo(b) {
  if (!b || b.length < 12) return null;
  const tag = (o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
  if (tag(0) !== 'FORM' || !/^AIF[FC]$/.test(tag(8))) return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let o = 12;
  while (o + 8 <= b.length) {
    const id = tag(o), size = dv.getUint32(o + 4);
    if (id === 'COMM') {
      const exp = dv.getUint16(o + 16) & 0x7fff, hi = dv.getUint32(o + 18);
      return { channels: dv.getUint16(o + 8), frames: dv.getUint32(o + 10), bits: dv.getUint16(o + 14), rate: Math.round(hi * 2 ** (exp - 16383 - 31)) };
    }
    o += 8 + size + (size & 1);
  }
  return null;
}
export const audioInfo = (b) => wavInfo(b) || aiffInfo(b);

// Decode a WAV (PCM 8-32 bit, float 32/64, EXTENSIBLE) or AIFF/AIFC (PCM, sowt, fl32/fl64) to
// { ch, rate, frames, get(i) -> sample i (interleaved) as -1..1 }; null if it can't.
function decodeAudio(b) {
  if (!b || b.length < 12) return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const tag = (o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
  let f = null, data = null;
  if (tag(0) === 'RIFF' && tag(8) === 'WAVE') {
    for (let o = 12; o + 8 <= b.length;) {
      const id = tag(o), n = dv.getUint32(o + 4, true);
      if (id === 'fmt ') {
        let t = dv.getUint16(o + 8, true);
        if (t === 0xfffe && n >= 40) t = dv.getUint16(o + 32, true);
        f = { float: t === 3, ok: t === 1 || t === 3, ch: dv.getUint16(o + 10, true), rate: dv.getUint32(o + 12, true), bits: dv.getUint16(o + 22, true), le: true };
      } else if (id === 'data') data = [o + 8, Math.min(n, b.length - o - 8)];
      o += 8 + n + (n & 1);
    }
  } else if (tag(0) === 'FORM' && /^AIF[FC]$/.test(tag(8))) {
    for (let o = 12; o + 8 <= b.length;) {
      const id = tag(o), n = dv.getUint32(o + 4);
      if (id === 'COMM') {
        const exp = dv.getUint16(o + 16) & 0x7fff, hi = dv.getUint32(o + 18);
        const comp = tag(8) === 'AIFC' && n >= 22 ? tag(o + 26).toLowerCase() : 'none';
        f = { ch: dv.getUint16(o + 8), bits: dv.getUint16(o + 14), rate: Math.round(hi * 2 ** (exp - 16383 - 31)),
          float: comp === 'fl32' || comp === 'fl64', le: comp === 'sowt', ok: ['none', 'sowt', 'fl32', 'fl64'].includes(comp) };
        if (comp === 'fl32') f.bits = 32; if (comp === 'fl64') f.bits = 64;
      } else if (id === 'SSND') { const off = dv.getUint32(o + 8); data = [o + 16 + off, Math.min(n - 8 - off, b.length - o - 16 - off)]; }
      o += 8 + n + (n & 1);
    }
    if (f) f.aiff = true;
  }
  if (!f || !data || !f.ok || !f.ch) return null;
  const bps = Math.ceil(f.bits / 8), le = f.le, o0 = data[0];
  const get = (i) => {
    const o = o0 + i * bps;
    if (f.float) return bps === 8 ? dv.getFloat64(o, le) : dv.getFloat32(o, le);
    if (bps === 1) return f.aiff ? dv.getInt8(o) / 128 : (dv.getUint8(o) - 128) / 128;
    if (bps === 2) return dv.getInt16(o, le) / 32768;
    if (bps === 3) return (le ? (dv.getUint8(o) | (dv.getUint8(o + 1) << 8) | (dv.getInt8(o + 2) << 16))
      : ((dv.getInt8(o) << 16) | (dv.getUint8(o + 1) << 8) | dv.getUint8(o + 2))) / 8388608;
    return dv.getInt32(o, le) / 2147483648;
  };
  return { ...f, count: Math.floor(data[1] / bps), get };
}

// A sample file for the Maschine+: always a plain 24-bit PCM WAV (fmt + data only; same rate, channels and
// frames, so the zones' lengths hold), with the Move pad's level (db) baked into the audio. Float WAVs (Move
// resamples) and AIFFs are converted too. A plain PCM WAV at 0 dB comes back as it is. Clips above full scale.
export function pcmSample(b, db = 0) {
  const a = decodeAudio(b);
  if (!a) return b;
  const plain = !a.aiff && !a.float && (a.bits === 16 || a.bits === 24);
  if (plain && Math.abs(db) < 0.01) return b;
  const k = db > -69.9 ? 10 ** (db / 20) : 0;
  const out = new Uint8Array(44 + a.count * 3 + ((a.count * 3) & 1));
  const ov = new DataView(out.buffer);
  const str = (o, t) => { for (let i = 0; i < 4; i++) out[o + i] = t.charCodeAt(i); };
  str(0, 'RIFF'); ov.setUint32(4, out.length - 8, true); str(8, 'WAVE');
  str(12, 'fmt '); ov.setUint32(16, 16, true); ov.setUint16(20, 1, true); ov.setUint16(22, a.ch, true);
  ov.setUint32(24, a.rate, true); ov.setUint32(28, a.rate * a.ch * 3, true); ov.setUint16(32, a.ch * 3, true); ov.setUint16(34, 24, true);
  str(36, 'data'); ov.setUint32(40, a.count * 3, true);
  for (let i = 0; i < a.count; i++) {
    const v = Math.max(-8388608, Math.min(8388607, Math.round((a.get(i) * k || 0) * 8388608)));
    const o = 44 + i * 3;
    out[o] = v & 255; out[o + 1] = (v >> 8) & 255; out[o + 2] = (v >> 16) & 255;
  }
  return out;
}

// ---------- 1. Read the Set ----------
// Returns { name, song (Song.abl), samples: Map uri -> Uint8Array (those in the bundle) }.
export async function readSet(buf, fileName = '') {
  const zip = readZip(buf instanceof ArrayBuffer ? buf : buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const key = [...zip.keys()].find((k) => /(^|\/)Song\.abl$/.test(k));
  if (!key) throw new Error('No Song.abl inside: is this a Move Set (.ablbundle)?');
  const song = JSON.parse(td.decode(await zip.get(key)()));
  if (!Array.isArray(song.tracks)) throw new Error('Song.abl has no tracks');
  const base = key.slice(0, key.length - 'Song.abl'.length);
  const samples = new Map();
  for (const k of zip.keys()) {
    if (!k.startsWith(base + 'Samples/') || k.endsWith('/')) continue;
    const rel = k.slice(base.length);
    const bytes = new Uint8Array(await zip.get(k)());
    // index by the name as it is in the zip and by its URI spelling, as Song.abl writes it
    samples.set(rel, bytes);
    samples.set('Samples/' + rel.slice(8).split('/').map(encUri).join('/'), bytes);
    samples.set('Samples/' + rel.slice(8).split('/').map((s) => encodeURIComponent(s)).join('/'), bytes);
  }
  const name = safeName(String(fileName).replace(/^.*[\\/]/, '').replace(/\.(ablbundle|zip)$/i, '')) || 'Move Set';
  return { name, song, samples };
}
const encUri = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
// a sample's bytes from its URI in Song.abl (encodings differ between writers)
export function sampleBytes(set, uri) {
  if (!uri) return null;
  if (set.samples.has(uri)) return set.samples.get(uri);
  let dec = uri;
  try { dec = decodeURIComponent(uri); } catch { /* keep */ }
  return set.samples.get(dec) ?? set.samples.get('Samples/' + encUri(uriName(uri))) ?? null;
}

// The devices of a track, depth first: [{ kind, name, presetUri, parameters, deviceData, chains, mixer? }]
function walk(devs, out = []) {
  for (const d of devs || []) {
    out.push(d);
    for (const c of d.chains || []) walk(c.devices, out);
  }
  return out;
}
const regionOf = (p) => ({ start: num(p.Voice_PlaybackStart, 0), part: num(p.Voice_PlaybackLength, 1) });
const MGM_RE = /^MGM_(\d{3})_/i, MGK_RE = /^MGM_K(\d{3})_(\d+)_/i;

// One Move clip -> { length (ticks), notes: [[pos, note, vel, dur]], name, sample? }
function readClip(clip) {
  const reg = clip.region || { start: 0, end: 16 };
  const lp = reg.loop?.isEnabled !== false && reg.loop ? reg.loop : { start: reg.start, end: reg.end };
  const t0 = num(lp.start), t1 = Math.max(t0 + 0.0625, num(lp.end, t0 + 4));
  const length = Math.max(STEP, Math.ceil(Math.round((t1 - t0) * BEAT) / STEP) * STEP);
  const notes = [];
  for (const n of clip.notes || []) {
    const s = num(n.startTime);
    if (s < t0 - 1e-6 || s >= t1 - 1e-6) continue;
    const pos = Math.max(0, Math.round((s - t0) * BEAT));
    if (pos >= length) continue;
    const dur = Math.max(1, Math.min(Math.round(num(n.duration, 0.25) * BEAT), length - pos));
    notes.push([pos, Math.round(num(n.noteNumber, 60)), Math.max(1, Math.min(127, Math.round(num(n.velocity, 100)))), dur]);
  }
  notes.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return { length, notes, name: clip.name || '', sample: clip.sampleUri || null, gain: num(clip.gain, 0), warp: clip.warping?.tempoAfterLastMarker ?? null };
}

// Category folder of a Move factory preset -> GM program (1-based), when the name says nothing.
const FOLDER_PROG = [[/bass/i, 39], [/string/i, 51], [/pad/i, 90], [/lead/i, 82], [/keys/i, 91], [/pluck/i, 46],
  [/evolv|texture|atmos/i, 96], [/piano/i, 1], [/organ/i, 17], [/guitar/i, 27], [/brass/i, 62], [/vocal|choir/i, 55], [/bell|mallet/i, 15]];
// A MaschineGM sound for a synth track: from its name, then its folder, then Polysynth.
export function guessSound(name, folder, fallback = 91) {
  const g = guessProgram(name, -1);
  if (g >= 0) return g + 1;
  const g2 = guessProgram(folder, -1);
  if (g2 >= 0) return g2 + 1;
  for (const [re, p] of FOLDER_PROG) if (re.test(folder)) return p;
  return fallback;
}

// Reverb / Delay amount of a device as a 0..1 wet fraction (null when off).
function wetOf(d) {
  if (pv(d.parameters?.Enabled) === false) return null;
  if (d.kind === 'reverb') return num(d.parameters?.MixDirect, 0.5);
  return num(d.parameters?.DryWet, 0.5);
}
// A wet fraction m (insert) -> an Aux level: the send a, with a/(1+a) = m (Circuit2Move's law, inverted),
// on Circuit2Maschine's Aux curve (0.75 = 0 dB).
export const auxFromWet = (m) => (m > 0 ? 0.75 * Math.pow(Math.min(1, m / Math.max(1e-6, 1 - m)), 1 / 3.5) : 0);
// A drum-pad send in dB (-70 = off) -> an Aux level
export const auxFromDb = (db) => (db > -69.9 ? 0.75 * Math.pow(Math.min(1, 10 ** (db / 20)), 1 / 3.5) : 0);

// Headroom: the Move ends in a master limiter, the Maschine+ doesn't, so every group starts 13 dB lower (6, then 7 more after Ian's test 5; a stopgap).
export const HEADROOM_DB = -13;
// Sends: the send effects now run at Mix 100% (FX_MIX; at the template's 50% a send re-added the dry sound and
// the wet came back 6 dB lower). Ian judged test 3 (50%, no trim) too wet; 12 dB down keeps test 4's wet level.
export const SEND_TRIM_DB = -12;
export const SYNTH_GM_DB = -6;
const trimAux = (f, db) => (f > 0 ? Math.min(1, f * Math.pow(10 ** (db / 20), 1 / 3.5)) : 0);
// A level in dB -> a Maschine volume/gain float (0.75 = 0 dB, the Aux curve; at most 1.0, about +8.7 dB).
export const levelFromDb = (db) => (db > -69.9 ? Math.min(1, 0.75 * Math.pow(10 ** (db / 20), 1 / 3.5)) : 0);
const gainDb = (g) => (g > 0 ? 20 * Math.log10(g) : -70);

// opts: none yet. Returns { name, tempo, scenes (count), tracks: [...] }
export function analyse(set) {
  const song = set.song;
  const tempo = num(song.tempo, 120);
  const nScenes = Math.max(song.scenes?.length || 0, ...song.tracks.map((t) => t.clipSlots?.length || 0));
  const tracks = song.tracks.slice(0, GROUPS.length).map((t, index) => {
    const devs = walk(t.devices);
    const top = (t.devices || [])[0];
    const preset = presetOf(top?.presetUri);
    const kind = t.kind === 'audio' ? 'audio' : devs.find((d) => d.kind === 'drumRack') ? 'drums'
      : devs.find((d) => d.kind === 'melodicSampler') ? 'sampler' : devs.find((d) => d.kind === 'drift') ? 'drift'
        : devs.find((d) => d.kind === 'wavetable') ? 'wavetable' : 'none';
    const tr = { index, kind, name: t.name || '', preset: preset.name || top?.name || '', folder: preset.folder, muted: t.mixer?.speakerOn === false,
      volume: num(t.mixer?.volume, 0) + num((t.devices || [])[0]?.chains?.[0]?.mixer?.volume, 0), pan: num(t.mixer?.pan, 0) };
    tr.label = `Track ${index + 1}`;
    tr.title = t.name || tr.preset || { drums: 'Drum kit', sampler: 'Sampler', drift: 'Drift', wavetable: 'Wavetable', audio: 'Audio', none: '' }[kind];
    // effects: the track's inserts (outside the drum rack), and the kit's return effect
    const rack = devs.find((d) => d.kind === 'drumRack');
    const inRack = new Set(rack ? walk(rack.chains?.flatMap((c) => c.devices) ?? []) : []);
    const inserts = devs.filter((d) => (d.kind === 'reverb' || d.kind === 'delay') && !inRack.has(d));
    let reverb = 0, delay = 0;
    for (const d of inserts) {
      const m = wetOf(d);
      if (m == null) continue;
      if (d.kind === 'reverb') reverb = Math.max(reverb, auxFromWet(m)); else delay = Math.max(delay, auxFromWet(m));
    }
    tr.fx = inserts.filter((d) => wetOf(d) != null).map((d) => d.kind === 'reverb' ? 'Reverb' : 'Delay');
    if (kind === 'drums') {
      tr.pads = [];
      for (const ch of rack.chains || []) {
        const cell = (ch.devices || []).find((d) => d.kind === 'drumCell');
        const note = ch.drumZoneSettings?.receivingNote;
        const uri = cell?.deviceData?.sampleUri;
        if (!cell || note == null || !uri || pv(cell.parameters?.Enabled) === false) continue;
        const p = cell.parameters || {};
        tr.pads.push({ note, uri, file: uriName(uri), transpose: Math.round(num(p.Voice_Transpose)), mode: pv(p.Voice_Envelope_Mode) || 'A-H-D',
          level: num(p.Volume, 0) + gainDb(num(p.Voice_Gain, 1)) + num(ch.mixer?.volume, 0),
          hold: num(p.Voice_Envelope_Hold, 0), decay: num(p.Voice_Envelope_Decay, 10), send: num(ch.mixer?.sends?.[0]?.amount, -70), present: !!sampleBytes(set, uri),
          // read by Move2MPC only: the part of the sample that plays (fractions), pan (-1 to 1), fine tuning (semitones), mute group
          ...regionOf(p), pan: num(p.Pan, 0) + num(ch.mixer?.pan, 0), detune: num(p.Voice_Detune, 0), choke: ch.drumZoneSettings?.chokeGroup ?? 0 });
      }
      tr.pads.sort((a, b) => a.note - b.note);
      const ret = (rack.returnChains || []).flatMap((c) => c.devices || []).find((d) => d.kind === 'reverb' || d.kind === 'delay');
      if (ret && pv(ret.parameters?.Enabled) !== false) {
        const sends = tr.pads.map((p) => p.send).filter((x) => x > -69.9);
        if (sends.length) {
          const lvl = auxFromDb(Math.max(...sends));
          if (ret.kind === 'reverb') reverb = Math.max(reverb, lvl); else delay = Math.max(delay, lvl);
          tr.fx.push(`Kit ${ret.kind === 'reverb' ? 'reverb' : 'delay'}`);
        }
      }
      tr.mgmKit = tr.pads.length && tr.pads.every((p) => MGK_RE.test(p.file)) ? Number(MGK_RE.exec(tr.pads[0].file)[1]) : null;
    } else if (kind === 'sampler') {
      const s = devs.find((d) => d.kind === 'melodicSampler');
      const uri = s.deviceData?.sampleUri || null;
      tr.sample = uri ? { uri, file: uriName(uri), transpose: Math.round(num(s.parameters?.Voice_Transpose)), present: !!sampleBytes(set, uri),
        level: num(s.parameters?.Volume, 0) + gainDb(num(s.parameters?.Voice_Gain, 1)), ...regionOf(s.parameters ?? {}), detune: num(s.parameters?.Voice_Detune, 0),
        ...Object.fromEntries(['Attack', 'Decay', 'Sustain', 'Release'].map((k) => [k.toLowerCase(), pv(s.parameters?.[`Voice_AmplitudeEnvelope_${k}`])])) } : null;
      const m = uri && MGM_RE.exec(uriName(uri));
      tr.mgm = m ? Number(m[1]) : null;
    }
    tr.reverb = reverb; tr.delay = delay;
    // clips: one per scene slot
    tr.clips = (t.clipSlots || []).map((cs, slot) => (cs?.clip ? { slot, ...readClip(cs.clip) } : null));
    if (kind === 'audio') for (const c of tr.clips) if (c) c.present = !!sampleBytes(set, c.sample);
    tr.notes = tr.clips.reduce((n, c) => n + (c ? c.notes.length : 0), 0);
    // the default sound: MaschineGM for MoveGM presets and synths, the Set's samples otherwise
    tr.gmGuess = kind === 'drums' ? (tr.mgmKit ? `k${tr.mgmKit}` : 'k1') : kind === 'sampler' && tr.mgm ? String(tr.mgm)
      : guessSound(`${tr.preset} ${t.name || ''}`.trim(), tr.folder, kind === 'sampler' ? 1 : 91);
    tr.gmGuess = String(tr.gmGuess);
    tr.own = kind === 'drums' ? tr.pads.some((p) => p.present) : kind === 'sampler' ? !!tr.sample?.present : kind === 'audio' ? tr.clips.some((c) => c?.present) : false;
    tr.defaultSound = (kind === 'drums' && tr.mgmKit) || (kind === 'sampler' && tr.mgm) || !tr.own ? tr.gmGuess : 'own';
    return tr;
  });
  const ts = song.timeSignature, timeSig = ts && ts.upper > 0 && ts.lower > 0 ? { num: ts.upper, den: ts.lower } : null;
  return { set, name: set.name, tempo, timeSig, scenes: Math.min(nScenes, 16), sceneCount: nScenes, tracks };
}

// ---------- 2. Keys and zones ----------
// blocks: [{ uri, root, lo, hi }] in key order -> 16 zones covering 0-127 (as Circuit2Maschine's keyLayout).
export function spreadZones(blocks) {
  blocks = blocks.map((b) => ({ ...b }));
  blocks.forEach((b, i) => {
    b.lo = i === 0 ? 0 : blocks[i - 1].hi + 1;
    b.hi = i === blocks.length - 1 ? 127 : Math.max(b.lo, blocks[i + 1].lo - 1);
    b.zones = 1;
  });
  for (let k = blocks.length; k < ZONES; k++) {
    const b = blocks.filter((x) => x.zones < x.hi - x.lo + 1).sort((x, y) => (y.hi - y.lo + 1) / y.zones - (x.hi - x.lo + 1) / x.zones)[0];
    b.zones++;
  }
  const zones = [];
  for (const b of blocks) {
    const w = b.hi - b.lo + 1;
    for (let z = 0; z < b.zones; z++) {
      zones.push({ uri: b.uri, root: b.root, lo: b.lo + Math.floor(z * w / b.zones), hi: b.lo + Math.floor((z + 1) * w / b.zones) - 1, loop: null,
        ...(b.level != null ? { db: b.level } : {}) });
    }
  }
  return { blocks, zones };
}

// Sample files in the project's folder: uri -> unique file name
function fileNames(uris) {
  const out = new Map(), used = new Set();
  for (const u of uris) {
    if (out.has(u)) continue;
    // every sample is written as a WAV (pcmSample), so AIFF names become .wav
    let f = (safeName(uriName(u)) || 'Sample.wav').replace(/\.(aiff?|aifc)$/i, '.wav');
    if (!/\.wav$/i.test(f)) f += '.wav';
    const [stem, ext] = [f.replace(/\.[^.]+$/, ''), f.slice(f.lastIndexOf('.'))];
    for (let k = 2; used.has(f.toLowerCase()); k++) f = `${stem} ${k}${ext}`;
    used.add(f.toLowerCase());
    out.set(u, f);
  }
  return out;
}

// ---------- 3. Groups, patterns, scenes ----------
// info(uri) -> { frames, rate } of a sample in the Set.
// opts: { name, zones (mgm-zones.json + kits as "k<n>"), sounds: [t] -> 'own' | MaschineGM key,
//         muted: Set of tracks, cellMutes: Set of "<scene>|<track>", max: { patterns, cap } }
export function arrange(an, info, opts = {}) {
  const name = safeName(opts.name) || an.name || 'Move2Maschine';
  const zonesDb = opts.zones || {};
  const max = opts.max || { patterns: 16, cap: 1024 };
  const warnings = [];
  const ticksPerSec = an.tempo / 60 * PPQ;
  const files = fileNames(an.tracks.flatMap((tr) => [...(tr.pads ?? []).map((p) => p.uri), tr.sample?.uri, ...tr.clips.map((c) => c?.sample)]).filter(Boolean));
  if (an.sceneCount > 16) warnings.push(`The Set has ${an.sceneCount} scenes; scenes 17 and up are left out (the Maschine project has 16).`);
  const groups = an.tracks.map((tr) => {
    const g = { track: tr, sound: null, zones: null, blocks: [], patterns: Array(max.patterns).fill(null), aux: [tr.reverb, tr.delay].map((f) => trimAux(f, opts.sendTrim ?? SEND_TRIM_DB)), type: 2, gm: false,
      volume: levelFromDb(tr.volume + (opts.headroom ?? HEADROOM_DB)), db: tr.volume + (opts.headroom ?? HEADROOM_DB) };
    let choice = opts.sounds?.[tr.index] ?? tr.defaultSound;
    if (choice === 'own' && !tr.own) choice = tr.gmGuess;
    if (!tr.own && ((tr.pads?.length) || tr.sample) && tr.notes) warnings.push(`${tr.label}: the ${tr.kind === 'drums' ? "kit's samples aren't" : "sample isn't"} in the Set (the Move doesn't bundle its factory samples), so it plays a MaschineGM sound.`);
    // the note map for each clip: (note) -> key | null, and a duration rule
    let keyOf = (n) => n, durOf = (n) => n[3];
    if (choice === 'own') {
      let blocks = [];
      if (tr.kind === 'drums') {
        const pads = tr.pads.filter((p) => p.present);
        const missing = tr.pads.filter((p) => !p.present);
        if (missing.length) warnings.push(`${tr.label}: pad sample${missing.length > 1 ? 's' : ''} ${missing.map((p) => p.file).join(', ')} not in the Set; ${missing.length > 1 ? 'those pads are' : 'that pad is'} left out.`);
        blocks = pads.map((p) => ({ uri: p.uri, root: p.note - p.transpose, lo: p.note, hi: p.note, pad: p, level: p.level }));
        const byNote = new Map(pads.map((p) => [p.note, p]));
        keyOf = (n) => (byNote.has(n) ? n : null);
        // A-H-D pads play the sample (Hold + Decay at most), A-S-R pads the note's length
        const asr = pads.some((p) => p.mode === 'A-S-R');
        g.type = asr ? 2 : 0;
        durOf = (nt) => {
          const p = byNote.get(nt[1]);
          if (!p || p.mode === 'A-S-R') return nt[3];
          const inf = info(p.uri) || { frames: 48000, rate: 48000 };
          const secs = Math.min(inf.frames / inf.rate * 2 ** (-p.transpose / 12), p.hold + p.decay);
          return Math.max(1, Math.round(secs * ticksPerSec));
        };
        g.sound = tr.preset || 'Drum kit';
      } else if (tr.kind === 'sampler') {
        blocks = [{ uri: tr.sample.uri, root: Math.max(0, Math.min(127, 60 - tr.sample.transpose)), lo: 0, hi: 127, level: tr.sample.level }];
        g.sound = tr.preset && tr.preset !== 'Sampler' ? tr.preset : tr.sample.file.replace(/\.[^.]+$/, '');
      } else if (tr.kind === 'audio') {
        const uris = [...new Set(tr.clips.filter((c) => c?.present).map((c) => c.sample))].slice(0, ZONES);
        blocks = uris.map((u, i) => ({ uri: u, root: 36 + i, lo: 36 + i, hi: 36 + i, level: tr.clips.find((c) => c?.sample === u)?.gain ?? 0 }));
        g.sound = 'Audio clips';
        if (tr.clips.some((c) => c && c.warp && Math.abs(c.warp - an.tempo) > 0.5)) warnings.push(`${tr.label}: audio clips play at the speed they were recorded (the Maschine Sampler doesn't warp them to the Set's tempo).`);
      }
      if (!blocks.length) { warnings.push(`${tr.label}: no samples to play.`); choice = tr.gmGuess; }
      else {
        const sp = spreadZones(blocks);
        g.blocks = sp.blocks;
        g.uris = [...new Set(blocks.map((b) => b.uri))];
        g.zones = sp.zones;
      }
    }
    if (choice !== 'own') {
      let key = String(choice);
      if (!zonesDb[key]) {
        if (tr.notes) warnings.push(`${tr.label}: no MaschineGM sound ${key}; using 001 Grand Piano.`);
        key = '1';
      }
      const snd = zonesDb[key];
      if (snd) {
        g.gm = true; g.key = key; g.sound = snd.name;
        g.kit = key === '0' || key[0] === 'k';
        g.zones = snd.zones.map((zn) => ({ ...zn, path: `Sounds/${snd.name} Samples/${zn.file}` }));
        if (g.kit) {
          g.type = 0;
          // a drum kit's pads -> GM drum notes (MoveGM kits are GM already), folded onto the kit's 36-51
          let gmOf = new Map();
          if (tr.kind === 'drums') {
            const guess = guessDrumNotes(tr.pads.map((p, i) => i), (i) => tr.pads[i].file.replace(/\.[^.]+$/, ''));
            tr.pads.forEach((p, i) => {
              const m = MGK_RE.exec(p.file);
              gmOf.set(p.note, m ? Number(m[2]) : guess[i]);
            });
          }
          keyOf = (n) => { const gmn = gmOf.get(n) ?? n; return FOLD[gmn] ?? (gmn >= 36 && gmn <= 51 ? gmn : null); };
        } else if (tr.kind === 'drums') {
          keyOf = (n) => n;                    // pads on an instrument: the notes as they are
        }
      }
    }
    if (!g.zones) return g;
    // Levels: track volumes above 0 dB are capped (the Move boosts soft synths; the limiter catches the rest), and a
    // Move synth (Drift, Wavetable) played by a MaschineGM sound (rendered near full scale) goes a further 6 dB down.
    g.db = Math.min(0, tr.volume) + (opts.headroom ?? HEADROOM_DB) + (g.gm && (tr.kind === 'drift' || tr.kind === 'wavetable') ? SYNTH_GM_DB : 0);
    g.volume = levelFromDb(g.db);
    if (!g.gm) {
      g.zones = g.zones.map((z) => {
        const inf = info(z.uri) || { frames: 48000, rate: 48000 };
        return { ...z, frames: Math.max(2, inf.frames), path: `Projects/${name} Samples/${files.get(z.uri)}` };
      });
    }
    // patterns: clip slot n -> pattern n
    let dropped = 0;
    tr.clips.forEach((c, slot) => {
      if (!c || slot >= max.patterns) return;
      let notes;
      if (tr.kind === 'audio') {
        const k = g.blocks.find((b) => b.uri === c.sample);
        notes = k && !g.gm ? [[0, k.root, 100, c.length]] : [];
      } else {
        notes = [];
        for (const n of c.notes) {
          const key = keyOf(n[1]);
          if (key == null || key < 0 || key > 127) { dropped++; continue; }
          notes.push([n[0], key, n[2], Math.max(1, Math.min(durOf(n), c.length - n[0]))]);
        }
        // the same key twice at one tick (a kit folding two pads together): keep the louder
        const seen = new Map();
        for (const n of notes) { const k = `${n[0]}|${n[1]}`; if (!seen.has(k) || seen.get(k)[2] < n[2]) seen.set(k, n); }
        notes = [...seen.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
        // the same key again before the last one ends: end the last one there
        const last = new Map();
        for (const n of notes) { const p = last.get(n[1]); if (p && p[0] + p[3] > n[0]) p[3] = Math.max(1, n[0] - p[0]); last.set(n[1], n); }
      }
      if (notes.length > max.cap) {
        warnings.push(`${tr.label}: clip ${slot + 1} has ${notes.length} notes, only the first ${max.cap} fit.`);
        notes = notes.slice(0, max.cap);
      }
      g.patterns[slot] = { name: c.name || `Clip ${slot + 1}`, length: c.length, notes };
    });
    if (dropped) warnings.push(`${tr.label}: ${dropped} note${dropped > 1 ? 's' : ''} ${tr.kind === 'drums' && choice === 'own' ? 'on no pad (outside the 16 pads, or on an empty one; silent on the Move too)' : 'with no sound'} left out.`);
    g.notes = g.patterns.reduce((n, p) => n + (p ? p.notes.length : 0), 0);
    return g;
  });
  // scenes: Move scene n -> Scene n, with each group's pattern n where the track has a clip
  const muted = opts.muted ?? new Set(), cellMutes = opts.cellMutes ?? new Set();
  const scenes = Array.from({ length: an.scenes }, (_, s) => GROUPS.split('').map((x, gi) => {
    const g = groups[gi];
    if (!g || !g.zones || muted.has(gi) || cellMutes.has(`${s}|${gi}`)) return null;
    return g.patterns[s] ? s : null;
  }));
  const used = scenes.map((sc, s) => (sc.some((k) => k != null) ? s : -1)).filter((s) => s >= 0);
  // for the preview: each used scene once, as long as its longest clip
  let t = 0;
  const sections = used.map((s) => {
    const len = Math.max(STEP, ...groups.map((g, gi) => (scenes[s][gi] != null ? g.patterns[s].length : 0)));
    const sec = { scene: s, tick: t, length: len };
    t += len;
    return sec;
  });
  return { name, tempo: an.tempo, timeSig: an.timeSig, groups, scenes, sections, length: Math.max(4 * PPQ, t), bars: Math.max(4 * PPQ, t) / (4 * PPQ), warnings };
}

// ---------- 4. Build ----------
// Template 4's send effects: Mix floats (each written twice) of the Plate Reverb (A15) and Beat Delay (A16).
// 0.5 in the template; Ian (9 Dec, EP2Maschine) set both to 100%, right for send effects. Written only where 0.5.
const FX_MIX = [497024, 497028, 502660, 502664];
export function buildProject(template, plan, an, info, opts = {}) {
  if (plan.version !== 2) throw new Error('Move2Maschine needs Template 4 (data/c2m-plan.json)');
  template = new Uint8Array(template);
  const tv = new DataView(template.buffer);
  for (const o of FX_MIX) if (o + 4 <= template.length && tv.getFloat32(o, true) === 0.5) tv.setFloat32(o, 1, true);
  const r = arrange(an, info, { ...opts, max: { patterns: plan.patternsMax, cap: plan.groups[0].cap } });
  const muted = opts.muted ?? new Set();
  const groups = plan.groups.map((gp, gi) => {
    const g = r.groups[gi];
    if (!g?.zones?.length) return null;
    return {
      name: g.sound, type: g.type, zones: g.zones, aux: g.aux, volume: g.volume,
      patterns: g.patterns.map((p) => (p && !muted.has(gi) ? p : { name: 'Empty', length: 4 * PPQ, notes: [] })),
    };
  });
  if (groups.every((g) => !g)) throw new Error('This Set has nothing the Maschine can play.');
  const scenes = Array.from({ length: plan.scenesMax }, (_, s) => r.scenes[s] ?? Array(GROUPS.length).fill(null));
  return { bytes: fillProject(template, plan, { tempo: r.tempo, timeSig: r.timeSig, length: r.length, groups, scenes, name: r.name }), ...r };
}

// MaschineGM sounds the project needs in the user's Sounds folder.
export const soundsUsed = (r) => [...new Set(r.groups.filter((g) => g.gm && g.zones).map((g) => g.sound))];
// The Set's samples the project needs: [{ uri, file }] (saved as Projects/<name> Samples/<file>).
export function samplesUsed(r) {
  const m = new Map();
  // db: the pad's level to bake into the file (the first zone that uses it)
  for (const g of r.groups) if (!g.gm) for (const z of g.zones ?? []) if (!m.has(z.uri)) m.set(z.uri, { file: z.path.split('/').pop(), db: z.db ?? 0 });
  return [...m].map(([uri, v]) => ({ uri, ...v }));
}
export { safeName as safeNameOf };
