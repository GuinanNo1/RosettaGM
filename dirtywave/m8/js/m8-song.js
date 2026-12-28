// SPDX-License-Identifier: MPL-2.0
// What the M8 converters have in common: notes on eight tracks of one voice each, made into phrases, chains, instruments and samples.
//   fitSong(song): a song of parts and sequences (akai/mpc/js/mpc-song.js) -> an arrangement. Each part keeps a track; chords go on free
//     tracks, and what doesn't fit is recorded as one sample ("chord sample"), as tracker musicians do.
//   finish(arr): sets the levels, cuts the samples and writes the bundle's songs.
// An arrangement: { name, tempo, steps, blocks: [first step of each song row], tempos: [{ step, bpm }], cells: [Map(step -> cell)] for 8 tracks, stats }
// A cell: { step, tick 0..5, x: { sound, semis, amp }, len (ticks; undefined: let it ring), kill } ; len is cut by the next note on its track,
//   and kill ends it at once, without the sound's release.
// A sound: { key, name, kind: 'zone' | 'chord', src (sample), root, held, release (s), pan, reverb, delay }. No DOM here.
// A sound can be one slice of a longer sample: slice = { of, n }, where `of` = { key, name, kind: 'slices', audio, cues, held, release, pan, reverb,
//   delay } becomes one M8 instrument, played with note n.
import * as F from './m8-format.js?v=20261228e';
import { padForNote, PPQ } from '../../../akai/mpc/js/mpc-format.js?v=20261226f';
import { zoneFor, usedParts } from '../../../akai/mpc/js/mpc-song.js?v=20261226f';

export const VERSION = '0.2';
const T = F.TICKS, RATE = 44100, PER_TICK = PPQ / 24;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const FOLLOW = 3;                                    // semitones: how far one chord sample is played from where it was recorded
const LONGEST = 30;                                  // seconds of a chord sample

// ---------- samples ----------
const decoded = new WeakMap();
/** A converter's sample ({ wav } bytes, { pcm: { ch, rate } } or { audio } Int16) as { ch, rate, frames, loop }. */
export function pcmOf(s) {
  if (!decoded.has(s)) {
    let p;
    if (s.pcm) p = { ...s.pcm, frames: s.pcm.ch[0].length };
    else if (s.wav) p = F.readWav(s.wav) ?? { ch: [new Float32Array(1)], rate: RATE, frames: 1 };
    else { const n = s.channels ?? 1, frames = Math.floor(s.audio.length / n); p = { rate: s.rate, frames, ch: Array.from({ length: n }, (_, c) => Float32Array.from({ length: frames }, (__, i) => s.audio[i * n + c] / 32768)) }; }
    decoded.set(s, { ...p, loop: s.loop && s.loop[1] <= p.frames && s.loop[1] - s.loop[0] > 1 ? s.loop : null });
  }
  return decoded.get(s);
}
const TAPS = 12;
/** The same audio at another rate. */
export function resampled(a, rate = RATE) {
  if (a.rate === rate) return a;
  return zoneAudio({ src: { pcm: { ch: a.ch, rate: a.rate }, loop: a.loop }, root: 60, at: 60, exact: rate });
}
const PHASES = 512, tables = new Map();
/** A windowed sinc's values at every 512th of a frame; cut: 1, or less when a sound is played faster. */
function sincTable(cut, w) {
  const key = cut.toFixed(5);
  if (!tables.has(key)) {
    const t = new Float64Array((PHASES + 1) * 2 * w);
    for (let r = 0; r <= PHASES; r++) for (let j = 0; j < 2 * w; j++) { const x = (j + 1 - w - r / PHASES) * cut, y = Math.PI * x; t[r * 2 * w + j] = Math.abs(x) >= TAPS ? 0 : cut * (Math.abs(x) < 1e-9 ? 1 : (Math.sin(y) / y) * (0.5 + 0.5 * Math.cos(y / TAPS))); }
    if (tables.size > 64) tables.clear();
    tables.set(key, t);
  }
  return tables.get(key);
}
/** Reads p (looping if it has a loop) at `step` frames a frame, n frames from `from`, adding gain * it into out[c][at...]. Windowed sinc. */
function addInto(out, p, { from = 0, step, n, at = 0, gain = 1, env = null }) {
  const cut = Math.min(1, 1 / step), [a, b] = p.loop ?? [0, 0], size = b - a, w = Math.ceil(TAPS / cut);
  const plain = step === 1 && Number.isInteger(from);
  const sinc = plain ? null : sincTable(cut, w), rows = 2 * w;
  for (let c = 0; c < out.length; c++) {
    const s = p.ch[Math.min(c, p.ch.length - 1)], d = out[c], safe = p.loop ? b : p.frames, get = (i) => (i < 0 ? 0 : p.loop && i >= b ? s[a + ((i - a) % size)] : i < p.frames ? s[i] : 0);
    for (let i = 0; i < n; i++) {
      const pos = from + i * step, k = Math.floor(pos), fr = pos - k;
      if (!p.loop && k >= p.frames + w) break;
      let v = 0;
      if (plain || (fr < 1e-9 && cut === 1)) v = get(k);
      else {                                         // the table's two nearest rows, blended
        const q = fr * PHASES, r = q | 0, g = q - r, t0 = r * rows, t1 = t0 + rows, i0 = k + 1 - w;
        if (i0 >= 0 && i0 + rows <= safe) for (let j = 0; j < rows; j++) v += s[i0 + j] * (sinc[t0 + j] + (sinc[t1 + j] - sinc[t0 + j]) * g);
        else for (let j = 0; j < rows; j++) v += get(i0 + j) * (sinc[t0 + j] + (sinc[t1 + j] - sinc[t0 + j]) * g);
      }
      if (at + i < d.length) d[at + i] += v * gain * (env ? env(i) : 1);
    }
  }
}

const HOME = (root) => Math.floor(root / 12) * 12;
/**
 * The audio of a sound that plays at its root on the M8's C-4. An M8 instrument has no root note, so a sample recorded at, say,
 * G is slowed down to the C below; its notes then have their own names on the M8 (perhaps in another octave).
 */
function zoneAudio(sound) {
  const p = pcmOf(sound.src);
  if (sound.root === sound.at && !sound.exact) return { ch: p.ch.map((x) => x.slice()), rate: p.rate, loop: p.loop };
  const to = sound.exact ?? RATE;
  let r = 2 ** ((sound.root - sound.at) / 12) * (to / p.rate), loop = null, n = Math.ceil(p.frames * r);
  if (p.loop) {
    const [a, b] = p.loop, times = Math.max(1, Math.ceil(4096 / ((b - a) * Math.min(1, r)))), size = Math.round((b - a) * times * r);
    r = size / ((b - a) * times);                    // a whole number of frames, so the loop stays seamless
    const start = Math.ceil(a * r) + 1;
    loop = [start, start + size]; n = start + size + 8;
  }
  const ch = p.ch.map(() => new Float32Array(n));
  addInto(ch, p, { step: 1 / r, n });
  return { ch, rate: to, loop };
}
/** Several notes as one recording. notes: [{ src, root, note, amp, at, len, release, held }], times in seconds. */
function chordAudio(sound) {
  const rate = RATE * 2 ** ((sound.root - sound.at) / 12), ends = sound.notes.map((n) => {
    const p = pcmOf(n.src), step = (2 ** ((n.note - n.root) / 12) * p.rate) / rate, own = p.loop ? Infinity : p.frames / step / rate;
    return { ...n, p, step, stop: Math.min(LONGEST, n.held ? n.len : Infinity, own), own };
  });
  const total = Math.min(LONGEST, Math.max(...ends.map((n) => n.at + Math.min(n.own, n.stop + (n.held ? n.release : 0)))));
  const ch = Array.from({ length: Math.max(...ends.map((n) => n.p.ch.length)) }, () => new Float32Array(Math.max(2, Math.ceil(total * rate))));
  for (const n of ends) {
    const at = Math.round(n.at * rate), hold = n.stop * rate, rel = Math.max(1, n.release * rate), cut = n.cut === undefined ? Infinity : n.cut * rate, fade = 0.003 * rate;
    const env = (i) => (i > hold ? Math.max(0, 1 - (i - hold) / rel) : 1) * (i > cut ? Math.max(0, 1 - (i - cut) / fade) : 1);
    addInto(ch, n.p, { step: n.step, n: Math.min(ch[0].length - at, Math.ceil(Math.min(hold + rel, cut + fade))), at, gain: n.amp, env });
  }
  return { ch, rate: RATE, loop: null };
}
export const audioOf = (sound) => { sound.audio ??= sound.kind === 'chord' ? chordAudio(sound) : zoneAudio(sound); return sound.audio; };

// ---------- sounds ----------
const send = (v) => Math.round(clamp(v ?? 0, 0, 127));
/** Keeps one of each sound. */
export class Sounds {
  constructor() { this.map = new Map(); this.ids = new WeakMap(); this.next = 0; }
  id(o) { if (!this.ids.has(o)) this.ids.set(o, this.next++); return this.ids.get(o); }
  /** A sample as an instrument. keys: its notes have pitches, so it is moved to a C. */
  zone(z, { name, pan = 0.5, reverb = 0, delay = 0, held = true, keys = false }) {
    const key = `z${this.id(z.sample)}:${Math.round(pan * 32)}:${send(reverb)}:${send(delay)}:${held}`;
    if (!this.map.has(key)) this.map.set(key, { key, name, kind: 'zone', src: z.sample, root: z.root, at: z.at ?? (keys ? HOME(z.root) : z.root), held, release: z.release ?? 0.02, pan, reverb: send(reverb), delay: send(delay), looped: z.looped ?? !!z.sample.loop });
    return this.map.get(key);
  }
  /** Notes that start together (nearly) as one sample. notes: [{ z, note, amp, at, len, held, cut }]; returns { sound, semis, amp }. */
  chord(notes, { name, pan = 0.5, reverb = 0, delay = 0, keys, long }) {
    const top = Math.max(...notes.map((n) => n.amp)), low = Math.min(...notes.map((n) => n.note));
    const list = notes.map((n) => ({ ...n, amp: Math.max(1, Math.round((n.amp / top) * 8)) / 8 })).sort((a, b) => a.at - b.at || a.note - b.note);
    const shape = `${list.map((n) => [keys ? n.note - low : `s${this.id(n.z.sample)}.${n.note}`, n.amp, n.at.toFixed(3), n.cut?.toFixed(3), long ? '' : n.len.toFixed(2)].join('/')).join('+')}|${name}:${Math.round(pan * 32)}:${send(reverb)}:${send(delay)}`;
    let k = 0;
    for (; ; k++) {                                  // the same chord a few semitones away plays the same sample
      const s = this.map.get(`c${shape}#${k}`);
      if (!s) break;
      if (Math.abs(low - s.root) <= (keys ? FOLLOW : 0)) { list.forEach((n, i) => { s.notes[i].len = Math.max(s.notes[i].len, n.len); }); return { sound: s, semis: low - s.at, amp: top }; }
    }
    const root = keys ? low : 60, sound = { key: `c${shape}#${k}`, name, kind: 'chord', root, at: keys ? HOME(root) : root, held: list.some((n) => n.held), release: Math.max(...list.map((n) => (n.held ? n.z.release ?? 0.02 : 0.02))), pan, reverb: send(reverb), delay: send(delay), keys, looped: true,
      notes: list.map((n) => ({ src: n.z.sample, root: n.z.root, note: n.note, amp: n.amp, at: n.at, len: n.len, cut: n.cut, held: n.held, release: n.z.release ?? 0.02 })) };
    this.map.set(sound.key, sound);
    return { sound, semis: root - sound.at, amp: top };
  }
}

// ---------- a song of parts and sequences on eight tracks ----------
const gainOf = (n, part, z) => (n.velocity / 127) ** 2 * 10 ** (((part.gain ?? 0) + (z.gain ?? 0)) / 20);
const partTitle = (p) => p.name;
/**
 * opts: { chords: 'sample' (record what doesn't fit) | 'spread' (leave it out), sends: { part id: { reverb, delay } } 0..127 }
 * Parts with a `track` (Circuit, Move) keep that track's number.
 */
export function fitSong(song, opts = {}) {
  const { chords = 'sample', sends = {} } = opts, sounds = new Sounds(), parts = usedParts(song), tickSec = 60 / song.tempo / 24;
  const stats = { notes: 0, chords: 0, cut: 0, dropped: 0, lateParts: Math.max(0, parts.length - F.TRACKS), leftOut: parts.slice(F.TRACKS).map(partTitle) };
  const use = parts.slice(0, F.TRACKS), marks = [0];
  // Every note with its place in the song, in ticks.
  const lists = new Map(use.map((p) => [p, []]));
  let at = 0;
  for (const o of song.order) for (let r = 0; r < o.repeats; r++) {
    const s = song.sequences[o.sequence], len = Math.round((s.bars * s.timeSig[0] * 4 * 24) / s.timeSig[1]);
    for (const p of use) for (const n of s.notes[p.id] ?? []) {
      const drum = p.kind === 'drum', z = drum ? p.pads.find((x) => x.pad === padForNote(n.note)) : zoneFor(p.zones, n.note);
      if (!z) continue;
      const tick = at + Math.min(len - 1, Math.round(n.time / PER_TICK));
      lists.get(p).push({ p, z, drum, tick, end: Math.min(at + len, tick + Math.max(1, Math.round(n.length / PER_TICK))), note: n.note, amp: gainOf(n, p, z), held: drum ? !!z.held : true, group: drum ? z.choke || 0 : 0 });
      stats.notes++;
    }
    at += len; marks.push(at);
  }
  // Tracks: each part's own, then the free ones to whoever has the most notes at once.
  const mine = new Map(), free = new Set(Array.from({ length: F.TRACKS }, (_, i) => i)), own = use.map((p) => p.track), ok = own.every((t, i) => Number.isInteger(t) && t < F.TRACKS && own.indexOf(t) === i);
  use.forEach((p, i) => { const t = ok ? p.track : i; mine.set(p, [t]); free.delete(t); });
  const clusters = new Map(use.map((p) => [p, group(lists.get(p))]));
  const crowded = (p, n) => clusters.get(p).reduce((k, c) => k + Math.max(0, busy(p, c) - n), 0);
  while (free.size) {
    const best = use.map((p) => { const n = mine.get(p).length; return { p, gain: crowded(p, n) - crowded(p, n + 1) }; }).sort((a, b) => b.gain - a.gain)[0];
    if (!best || best.gain <= 0) break;
    const t = [...free].reduce((a, b) => (Math.abs(b - mine.get(best.p)[0]) < Math.abs(a - mine.get(best.p)[0]) ? b : a));
    mine.get(best.p).push(t); free.delete(t);
  }
  const cells = Array.from({ length: F.TRACKS }, () => new Map());
  for (const p of use) {
    const tracks = mine.get(p), look = { pan: p.pan ?? 0.5, ...(sends[p.id] ?? {}) }, held = tracks.map(() => null);
    const lane = p.kind === 'drum' ? drumLanes(clusters.get(p), tracks.length) : null;
    const place = (i, c, x, len) => {
      const h = held[i], start = c.tick;
      if (h && h.end - start > T && h.held) stats.cut++;
      const cell = { step: Math.floor(start / T), tick: start % T, x, len };
      cells[tracks[i]].set(cell.step, cell);
      held[i] = { end: len === undefined ? 0 : start + len, held: len !== undefined };
    };
    const single = (n) => { const s = sounds.zone(n.z, { ...look, ...(n.z.sends ?? {}), pan: n.z.pan ?? look.pan, name: soundName(p, n.z), held: n.held, keys: p.kind === 'keys' && !p.raw }); return { sound: s, semis: n.drum ? n.z.tune ?? 0 : n.note - s.at, amp: n.amp }; };
    const several = (ns, c) => {
      if (ns.length === 1 && ns[0].tick === c.tick) return single(ns[0]);
      stats.chords += ns.length;
      return sounds.chord(ns.map((n) => { const after = ns.find((m) => m !== n && m.tick > n.tick && (p.mono || (n.drum && n.group && m.group === n.group))); return { z: n.z, note: n.drum ? n.z.sample.root ?? 60 : n.note, amp: n.amp, at: (n.tick - c.tick) * tickSec, len: (n.end - n.tick) * tickSec, held: n.held, cut: after ? (after.tick - n.tick) * tickSec : undefined }; }).map((n, i) => (ns[i].drum ? { ...n, z: { ...n.z, root: n.note - (ns[i].z.exact ?? ns[i].z.tune ?? 0) } } : n)),
        { ...look, ...loudest(ns), name: chordName(p, ns), keys: p.kind === 'keys' && !p.raw, long: p.kind === 'keys' });
    };
    for (const c of clusters.get(p)) {
      const length = (ns) => (ns.some((n) => n.held) ? Math.max(...ns.map((n) => n.end)) - c.tick : undefined);
      let split;                                     // [[lane, notes]]
      if (lane) {
        const by = new Map();
        for (const n of c.notes) { const i = lane.get(n.z.pad); if (!by.has(i)) by.set(i, []); by.get(i).push(n); }
        split = [...by];
      } else {
        const idle = tracks.map((_, i) => i).filter((i) => !held[i] || held[i].end <= c.tick + 1), order = idle.length ? idle : [held.reduce((a, h, i) => (h.end < held[a].end ? i : a), 0)];
        const ns = [...c.notes].sort((a, b) => b.note - a.note), even = ns.every((n) => n.tick === c.tick) && !p.mono;
        if (even && ns.length <= order.length) split = ns.map((n, i) => [order[i], [n]]);
        else split = [[order[0], ns]];
      }
      for (const [i, ns] of split) {
        if (chords === 'spread' && ns.length > 1) { const keep = ns.reduce((a, b) => (b.tick < a.tick || (b.tick === a.tick && (lane ? b.amp > a.amp : b.note > a.note)) ? b : a)); stats.dropped += ns.length - 1; place(i, keep, single(keep), length([keep])); } else place(i, c, several(ns, c), length(ns));
      }
    }
  }
  const total = Math.max(F.ROWS, Math.ceil(at / T)), blocks = marks.map((m) => m / T).filter((s) => s < total && Number.isInteger(s) && s % F.ROWS === 0);
  return limitSounds({ name: song.name, tempo: song.tempo, steps: Math.ceil(total / F.ROWS) * F.ROWS, played: total, blocks: evenBlocks(blocks, Math.ceil(total / F.ROWS) * F.ROWS), tempos: [], cells, stats, tracks: use.map((p) => ({ id: p.id, from: p.track, name: p.name, tracks: mine.get(p) })) });
}
const short = (s, n) => String(s).trim().slice(0, n).trim();
// A pad can carry its own sends and pan, `lane` (pads with the same one share a track) and `exact` (its tuning from the sample as recorded).
const laneOf = (z) => z.lane ?? z.pad;
const loudest = (ns) => { const z = ns.reduce((a, b) => (b.amp > a.amp ? b : a)).z; return { ...(z.sends ?? {}), ...(z.sends && z.pan !== undefined ? { pan: z.pan } : {}) }; };
const soundName = (p, z) => (p.kind === 'drum' ? short(z.sample.name.replace(/^\d+ /, ''), 12) : short(p.name.replace(/^\d+ /, ''), 12));
const chordName = (p, ns) => (p.kind === 'drum' ? (p.pads.length === 1 ? `${short(p.name, 7)} ROLL` : short(ns.map((n) => short(n.z.sample.name.replace(/^\d+ /, ''), 5)).join('+'), 12)) : `${short(p.name.replace(/^\d+ /, ''), 6)} ${ns.every((n) => n.tick === ns[0].tick) ? 'CHD' : 'RUN'}`);
/** Notes of a part that share a step. */
function group(list) {
  const by = new Map();
  for (const n of list.sort((a, b) => a.tick - b.tick || a.note - b.note)) { const s = Math.floor(n.tick / T); if (!by.has(s)) by.set(s, []); by.get(s).push(n); }
  return [...by.values()].map((notes) => {
    const seen = new Map();                          // the same key twice at once: the louder; a mono part has one note at a time
    for (const n of notes) { const k = n.p.mono || n.group ? `${n.tick}:${n.group}` : `${n.tick}:${n.note}`, o = seen.get(k); if (!o || n.amp > o.amp) seen.set(k, n); }
    const left = [...seen.values()];
    return { tick: left[0].tick, notes: left };
  });
}
const busy = (p, c) => (p.mono ? 1 : p.kind === 'drum' ? new Set(c.notes.map((n) => (n.group ? `g${n.group}` : laneOf(n.z)))).size : c.notes.length);
/** Which of a kit's lanes each pad plays on: pads that sound together apart, a choke group together. */
function drumLanes(clusters, n) {
  const key = (x) => (x.group ? `g${x.group}` : `p${laneOf(x.z)}`), count = new Map(), pair = new Map(), pads = new Map();
  for (const c of clusters) { const ks = [...new Set(c.notes.map(key))]; c.notes.forEach((x) => pads.set(x.z.pad, key(x))); ks.forEach((k) => { count.set(k, (count.get(k) ?? 0) + 1); ks.forEach((m) => { if (m !== k) pair.set(`${k}|${m}`, (pair.get(`${k}|${m}`) ?? 0) + 1); }); }); }
  const lanes = Array.from({ length: n }, () => []), at = new Map();
  for (const [k, uses] of [...count].sort((a, b) => b[1] - a[1])) {
    const cost = (l) => l.reduce((s, m) => s + (pair.get(`${k}|${m}`) ?? 0) * 1000, 0) + l.reduce((s, m) => s + count.get(m), 0) / (uses + 1);
    const i = lanes.map((l, j) => [cost(l), j]).sort((a, b) => a[0] - b[0] || a[1] - b[1])[0][1];
    lanes[i].push(k); at.set(k, i);
  }
  return new Map([...pads].map(([pad, k]) => [pad, at.get(k)]));
}
/** Song rows of at most 16 phrases (or `most` steps). */
export function evenBlocks(starts, steps, most = F.ROWS * 16) {
  const out = [], list = [...new Set([0, ...starts])].sort((a, b) => a - b);
  list.forEach((s, i) => { const end = list[i + 1] ?? steps; for (let x = s; x < end; x += most) out.push(x); });
  return out;
}
/** What a sound is an instrument of: itself, or the sample it is a slice of. */
export const headOf = (sound) => sound.slice?.of ?? sound;
/** At most 128 instruments (or `most`): the least played chord samples become their top note. */
export function limitSounds(arr, most = F.MAX_INSTRUMENTS) {
  const all = () => { const by = new Map(); for (const t of arr.cells) for (const c of t.values()) { const h = headOf(c.x.sound); by.set(h, (by.get(h) ?? 0) + 1); } return by; };
  arr.stats.simplified = 0;
  for (let by = all(); by.size > most; by = all()) {
    const chords = [...by].filter(([s]) => s.kind === 'chord').sort((a, b) => a[1] - b[1]).slice(0, Math.max(1, by.size - most)).map(([s]) => s);
    if (!chords.length) break;
    const sounds = arr.zones ??= new Sounds();
    for (const t of arr.cells) for (const c of t.values()) {
      const s = c.x.sound;
      if (!chords.includes(s)) continue;
      const n = s.keys ? s.notes.reduce((a, b) => (b.note > a.note ? b : a)) : s.notes.reduce((a, b) => (b.amp > a.amp ? b : a)), had = [...by.keys()].find((x) => x.kind === 'zone' && x.src === n.src && x.pan === s.pan) ?? sounds.zone({ sample: n.src, root: n.root, release: n.release }, { name: s.name, pan: s.pan, reverb: s.reverb, delay: s.delay, held: n.held, keys: s.keys });
      const up = c.x.semis + s.at - s.root;          // how far this chord was moved from its recording
      c.x = { sound: had, semis: s.keys ? n.note + up - had.at : 0, amp: c.x.amp * n.amp };
      arr.stats.simplified++;
    }
  }
  return arr;
}

// ---------- what the M8 will play ----------
/** Seconds at each step; and the notes in order: [{ at, dur, track, x }]. dur: until the next note on the track, or the note's end. */
export function timeline(arr) {
  const times = new Float64Array(arr.steps + 1), change = new Map(arr.tempos.map((x) => [x.step, x.bpm]));
  let sec = 15 / arr.tempo;
  for (let s = 0; s < arr.steps; s++) { if (change.has(s)) sec = 15 / change.get(s); times[s + 1] = times[s] + sec; }
  const when = (tick) => { const s = Math.min(arr.steps - 1, Math.floor(tick / T)); return times[s] + ((times[s + 1] - times[s]) * (tick - s * T)) / T; };
  const list = arr.cells.flatMap((cells, track) => {
    const own = [...cells.values()].sort((a, b) => a.step - b.step);
    return own.map((c, i) => { const start = c.step * T + c.tick, next = own[i + 1] ? own[i + 1].step * T + own[i + 1].tick : Infinity, end = Math.min(next, c.len === undefined ? Infinity : start + c.len); return { at: when(start), dur: end === Infinity ? Infinity : when(Math.min(end, arr.steps * T)) - when(start), cut: end === next || !!c.kill, track, x: c.x, step: c.step }; });
  });
  return { list: list.sort((a, b) => a.at - b.at), times, end: times[arr.steps] };
}
/** The whole song as audio: [left, right] at `rate`, before the level is set. tracks: only these. */
export function mixdown(arr, { rate = 22050, tracks = null } = {}) {
  const { list, end } = timeline(arr), n = Math.ceil((end + 2) * rate), L = new Float32Array(n), R = new Float32Array(n);
  for (const { at, dur, cut, track, x } of list) {
    if (tracks && !tracks.includes(track)) continue;
    const s = x.sound, a = audioOf(s), l = a.ch[0], r = a.ch[1] ?? l, len = l.length, step = (2 ** (x.semis / 12) * a.rate) / rate, from = Math.round(at * rate), hold = dur * rate, rel = Math.max(1, (cut ? 0.003 : s.held ? s.release : 0.003) * rate);
    const gl = x.amp * Math.min(1, 2 * (1 - s.pan)), gr = x.amp * Math.min(1, 2 * s.pan), stop = Math.min(n - from, hold + rel);
    for (let i = 0, p = 0; i < stop; i++, p += step) {
      if (a.loop && p >= a.loop[1]) p = a.loop[0] + ((p - a.loop[0]) % (a.loop[1] - a.loop[0]));
      const k = p | 0, q = a.loop && k + 1 >= a.loop[1] ? a.loop[0] : k + 1;
      if (q >= len) break;
      const e = i > hold ? 1 - (i - hold) / rel : 1, f = p - k;
      L[from + i] += (l[k] + (l[q] - l[k]) * f) * gl * e; R[from + i] += (r[k] + (r[q] - r[k]) * f) * gr * e;
    }
  }
  return [L, R];
}
const peakOf = (chs) => { let m = 0; for (const c of chs) for (let i = 0; i < c.length; i++) { const v = Math.abs(c[i]); if (v > m) m = v; } return m; };

// ---------- phrases, chains and songs ----------
/** The level that puts the whole song's peak at full scale. */
export const gainOfMix = (arr) => { arr.gain ??= 1 / (peakOf(mixdown(arr)) || 1); return arr.gain; };
/** Everything the bundle needs. Returns { songs: [writeSong()'s spec], samples: [{ file, sound, gain, uses }], gain, instruments } */
export function finish(arr) {
  const used = new Map();                            // sound -> { max, count }
  for (const t of arr.cells) for (const c of t.values()) { const s = headOf(c.x.sound), u = used.get(s) ?? { max: 0, count: 0, track: arr.cells.indexOf(t) }; u.max = Math.max(u.max, c.x.amp); u.count++; used.set(s, u); }
  if (used.size > F.MAX_INSTRUMENTS) throw new Error(`the song needs ${used.size} instruments and an M8 song has 128. Leave out a part.`);
  // Levels: each sample carries its instrument's level, so that its loudest note is at V 7F; the mix then peaks at full scale.
  let gain = gainOfMix(arr);
  for (const [s, u] of used) gain = Math.min(gain, 0.999 / ((u.peak = peakOf(audioOf(s).ch) || 1e-4) * u.max));
  const list = [...used].sort((a, b) => a[1].track - b[1].track || (a[0].kind === 'chord') - (b[0].kind === 'chord')), index = new Map(), names = new Set(), samples = [];
  const instruments = list.map(([s, u], i) => {
    index.set(s, i);
    let name = F.m8Name(s.name, 12, 'SAMPLE');
    for (let k = 2, base = name; names.has(name); k++) name = `${base.slice(0, 11 - String(k).length)} ${k}`;
    names.add(name);
    const file = `${i.toString(16).toUpperCase().padStart(2, '0')} ${F.fileName(name, 12)}.wav`;
    samples.push({ file, sound: s, gain: u.max * gain, uses: u.count });
    return { name, path: `Samples/${file}`, loop: !!audioOf(s).loop, held: s.held, release: s.release, pan: s.pan, reverb: s.reverb, delay: s.delay, slices: s.kind === 'slices' };
  });
  const v = (x) => F.vFor(x.amp / used.get(headOf(x.sound)).max);
  // Each track's rows: notes, and an OFF where a held note ends before the next one.
  const rows = arr.cells.map((cells) => {
    const out = new Map(), own = [...cells.values()].sort((a, b) => a.step - b.step);
    own.forEach((c, i) => {
      const s = c.x.sound, start = c.step * T + c.tick, next = own[i + 1] ? own[i + 1].step * T + own[i + 1].tick : Infinity, fx = [];
      if (c.tick) fx.push([F.FX.DEL, c.tick]);
      out.set(c.step, { note: s.slice ? s.slice.n : clamp(F.C4 + c.x.semis, 0, 0x7f), v: v(c.x), ins: index.get(headOf(s)), fx });
      if (c.len === undefined || !s.held) return;
      const end = start + c.len, a = audioOf(s);
      if (end >= next || (!a.loop && s.kind === 'zone' && (a.ch[0].length / a.rate) * 2 ** (-c.x.semis / 12) < (c.len * 60) / arr.tempo / 24)) return;
      const last = Math.min(end, arr.steps * T - 1), step = Math.floor(last / T);
      if (step === c.step) fx.push([c.kill ? F.FX.KIL : F.FX.OFF, Math.max(1, last - start)]);
      else if (!cells.has(step)) out.set(step, c.kill ? { fx: [[F.FX.KIL, last % T]] } : { note: F.NOTE_OFF, fx: last % T ? [[F.FX.DEL, last % T]] : [] });
    });
    return out;
  });
  const lead = Math.max(0, rows.findIndex((r) => r.size));
  for (const t of arr.tempos) { const x = rows[lead].get(t.step) ?? { fx: [] }; x.fx = [...x.fx, [F.FX.TPO, clamp(Math.round(t.bpm), 1, 255)]]; rows[lead].set(t.step, x); }
  // Phrases and chains, each kept once; a new song file when one is full.
  const on = rows.map((r) => r.size > 0), songs = [];
  let song = null;
  const open = () => { song = { phrases: [], chains: [], rows: [], pk: new Map(), ck: new Map(), tempo: arr.tempo, from: 0 }; songs.push(song); };
  const phraseAt = (t, step) => { const p = []; for (let r = 0; r < F.ROWS; r++) { const x = rows[t].get(step + r); if (x) p.push({ row: r, ...x }); } return p; };
  const keep = (map, list, x) => { const k = JSON.stringify(x); if (!map.has(k)) { map.set(k, list.length); list.push(x); } return map.get(k); };
  open();
  for (const [i, start] of arr.blocks.entries()) {
    const end = arr.blocks[i + 1] ?? arr.steps, tracks = on.map((o, t) => { if (!o) return null; const c = []; for (let s = start; s < end; s += F.ROWS) c.push(phraseAt(t, s)); return c; });
    const fresh = new Set(tracks.flatMap((c) => c ?? []).map((p) => JSON.stringify(p)).filter((k) => !song.pk.has(k))).size;
    if (song.rows.length && (song.phrases.length + fresh > F.MAX_PHRASES || song.chains.length + F.TRACKS > F.MAX_CHAINS || song.rows.length >= F.SONG_ROWS)) { open(); song.from = start; song.tempo = arr.tempos.findLast((x) => x.step <= start)?.bpm ?? arr.tempo; }
    song.rows.push(tracks.map((c) => (c ? keep(song.ck, song.chains, c.map((p) => keep(song.pk, song.phrases, p))) : null)));
  }
  return { songs: songs.map((s) => ({ name: arr.name, tempo: Math.round(s.tempo * 100) / 100, instruments, echo: arr.echo, phrases: s.phrases, chains: s.chains, rows: s.rows, from: s.from })), samples, gain, instruments };
}
/** The bundle's files: one folder for the card's Bundles folder, with the song (or songs) and Samples. */
export function bundleFiles(template, done, title) {
  const folder = F.m8Name(title, 12), files = [], many = done.songs.length > 1;
  done.songs.forEach((s, i) => {
    const name = many ? `${folder.slice(0, 10).trim()} ${i + 1}` : folder;
    files.push({ name: `Bundles/${folder}/${name}.m8s`, data: F.writeSong(template, { ...s, name, directory: `/Bundles/${folder}/` }) });
  });
  for (const s of done.samples) { const a = audioOf(s.sound); files.push({ name: `Bundles/${folder}/Samples/${s.file}`, data: F.writeWav({ ch: a.ch.map((c) => c.map((x) => x * s.gain)), rate: a.rate, loop: a.loop && a.loop[1] <= a.ch[0].length ? a.loop : null, cues: s.sound.cues ?? null }) }); }
  return { folder, files };
}
