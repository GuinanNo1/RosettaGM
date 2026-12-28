// SPDX-License-Identifier: MPL-2.0
// Tracker2m8, from a Polyend Tracker project to an M8 song (the other way is m82t-core.js; both share toCells() and shape() here).
// The song is played through as the Tracker would (playlist, pattern lengths, swing, tempo, rolls, chances, note ends), and what each of
// the eight sample tracks plays becomes M8 steps. Instruments keep their own samples: loop types, slices, envelope, filter and bit depth
// that an M8 instrument doesn't have the same way are worked into the audio. How the Tracker plays is in polyend/tracker/docs/
// tracker-file-format.md; m8-song.js writes the song. No DOM here.
import { readZip } from '../../../novation/circuit/js/vendor/zip.js';
import * as T from '../../../polyend/tracker/js/ptfile.js?v=20261228d';
import { volumeGain } from '../../../polyend/tracker/js/tgm.js?v=20261228d';
import * as F from './m8-format.js?v=20261228e';
import { Sounds, evenBlocks, limitSounds, headOf } from './m8-song.js?v=20261228e';

export const VERSION = '0.1';
const U = T.USTEPS_PER_STEP, RATE = 44100, TICKS = F.TICKS, X = T.FX, MODE = T.PLAY_MODE;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------- files ----------
/** The files of a zip, or of a folder ([File]), as [{ path, bytes() }]. */
export async function filesOf(input, name = '') {
  if (Array.isArray(input)) return input.map((f) => ({ path: f.webkitRelativePath || f.name, bytes: async () => new Uint8Array(await f.arrayBuffer()) }));
  const b = new Uint8Array(input);
  if (b[0] !== 0x50 || b[1] !== 0x4b) return [{ path: name, bytes: async () => b }];
  return [...readZip(input)].map(([path, get]) => ({ path, bytes: async () => new Uint8Array(await get()) }));
}
/** Files a computer adds to a zip or a card. */
export const isJunk = (path) => /(^|\/)(\._|__MACOSX\/|\.DS_Store)/.test(path);
export const projectsIn = (files) => files.filter((f) => !isJunk(f.path) && /(^|\/)project\.mt$/i.test(f.path)).map((f) => f.path.replace(/[^/]*$/, ''));

/** A project folder: { name, project, patterns: Map(number -> pattern), instruments: Map(0..47 -> { ins, left, right, name }), warnings } */
export async function readTracker(files, dir = projectsIn(files)[0]) {
  if (dir === undefined) throw new Error('there is no Tracker project in it (a folder with project.mt, patterns and instruments).');
  const warnings = [], mine = files.filter((f) => f.path.startsWith(dir) && !isJunk(f.path)).map((f) => ({ ...f, path: f.path.slice(dir.length) }));
  const project = T.readProject(await mine.find((f) => /^project\.mt$/i.test(f.path)).bytes()), patterns = new Map(), instruments = new Map(), broken = [];
  for (const f of mine) {
    const p = /^patterns\/pattern_(\d+)\.mtp$/i.exec(f.path), i = /^instruments\/(\d{1,2}) (.*)\.pti$/i.exec(f.path);
    try {
      if (p) patterns.set(+p[1], T.readPattern(await f.bytes()));
      else if (i && +i[1] >= 1 && +i[1] <= T.SAMPLE_INSTRUMENTS) { const x = T.readPti(await f.bytes()); if (x.left.length > 1) instruments.set(+i[1] - 1, { ins: x.instrument, left: x.left, right: x.right, name: i[2] }); }
    } catch (e) { broken.push(`${f.path.replace(/^.*\//, '')} (${e.message.replace(/\.$/, '')})`); }
  }
  if (broken.length) warnings.push(`Couldn't read ${broken.slice(0, 4).join(', ')}${broken.length > 4 ? ` and ${broken.length - 4} more` : ''}.`);
  if (!instruments.size && mine.some((f) => /^instruments\/.*\.mti$/i.test(f.path))) throw new Error('its instruments are in the first firmware\'s format (.mti). Open and save the project on a Tracker with newer firmware first.');
  if (!project.playlist.length) { project.playlist = [...patterns.keys()].sort((a, b) => a - b); warnings.push('The song has no pattern order, so every pattern plays once.'); }
  return { name: project.name || dir.replace(/\/$/, '').split('/').pop() || 'Tracker', project, patterns, instruments, warnings };
}

// ---------- the sequencer ----------
// The firmware's scales, as gains.
const mixGain = (v) => (v <= 0 ? 0 : 10 ** (((clamp(v, 1, 100) - 86) * 0.4235) / 20));       // mixer: 86 is 0 dB, 1 is -36 dB, 100 is +6 dB
export const SEND_DB = 0.4;                                                                    // sends: 100 is full, 0.4 dB a step
const sendGain = (v) => (v <= 0 ? 0 : 10 ** (((Math.min(100, v) - 100) * SEND_DB) / 20));
const ROLL = [0, 48, 24, 16, 12, 8, 6, 4, 3];
const DELAY_STEPS = [8, 6, 4, 3, 2, 1.5, 1, 0.75, 0.5, 0.375, 1 / 3, 0.25, 0.1875, 1 / 6, 0.125, 1 / 12, 0.0625, 1 / 24, 0.03125];
const microU = (m) => Math.trunc(((clamp(m, 0, 100) + 1) * 47) / 100) + 1;
/** The same roll of the dice every time a song is converted. */
export const dice = (...n) => { let h = 2166136261; for (const x of n) { h = Math.imul(h ^ (x + 1), 16777619); h ^= h >>> 13; } return ((h >>> 0) % 10000) / 100; };
// Effects on a step's instrument that change its sound for that note (handled in look()), and those we can't bring.
const LOST = { [X.GLIDE]: 'glide', [X.SLIDE_UP]: 'slide', [X.SLIDE_DOWN]: 'slide', [X.VOLUME_LFO]: 'lfo', [X.PANNING_LFO]: 'lfo', [X.FINETUNE_LFO]: 'lfo', [X.FILTER_LFO]: 'lfo', [X.POSITION_LFO]: 'lfo', [X.OVERDRIVE]: 'drive', [X.AMP_ENV]: 'env', [X.FILTER_ENV]: 'env', [X.GRANULAR_LENGTH]: 'grain', [X.RANDOM_NOTE]: 'random', [X.RANDOM_INSTRUMENT]: 'random', [X.RANDOM_VOLUME]: 'random', [X.RANDOM_VALUE]: 'random' };
const SHAPES = new Set([X.PANNING, X.DELAY_SEND, X.REVERB_SEND, X.FILTER_LOWPASS, X.FILTER_HIGHPASS, X.FILTER_BANDPASS, X.POSITION, X.REVERSE_PLAYBACK, X.TUNE, X.MICROTUNING, X.BIT_DEPTH, X.SAMPLE_SLICE]);

/** Plays the song: { steps, marks (first step of each pattern), tempos, tracks: [[hit]] } ; hit: { u (48ths of a step), end, kill, ins, note, v, fx(type) }. */
export function playThrough(pr, { muted = new Set() } = {}) {
  const lost = {}, count = (k) => { lost[k] = (lost[k] ?? 0) + 1; }, marks = [], tempos = [], tracks = Array.from({ length: T.SAMPLE_TRACKS }, () => []), passes = new Map();
  let g = 0, bpm = pr.project.tempo, swing = 50, over = false, midi = 0;
  const lastRoll = Array(T.SAMPLE_TRACKS).fill(true);
  for (const n of pr.project.playlist) {
    if (over) break;
    const pat = pr.patterns.get(n) ?? T.emptyPattern(pr.project.patternLength), pass = passes.get(n) ?? 0, len = pat.tracks[0].length;
    passes.set(n, pass + 1);
    marks.push(g);
    for (let s = 0; s < len; s++, g++) {
      const row = pat.tracks.map((t) => t.steps[s]), of = (st, type) => st.fx.find((f) => f.type === type)?.value;
      for (const st of row) {
        const t = of(st, X.TEMPO), sw = of(st, X.SWING);
        if (t !== undefined) { if (t <= 4) over = true; else if (t * 2 !== bpm) { bpm = t * 2; tempos.push({ step: g, bpm }); } }
        if (sw !== undefined) swing = clamp(sw, 25, 75);
      }
      if (over) break;
      const at = g * U + (g % 2 ? ((swing - 50) / 100) * U : 0);       // an odd step comes late (or early) by the swing
      for (let t = 0; t < T.ALL_TRACKS; t++) {
        const st = row[t];
        if (t >= T.SAMPLE_TRACKS || (st.note >= 0 && st.instrument >= T.MIDI_INSTRUMENT_BASE)) { if (st.note >= 0) midi++; continue; }
        if (muted.has(t)) continue;
        const fx = (type) => of(st, type), micro = fx(X.MICROMOVE) ?? (st.micromove >= 0 ? st.micromove : null), u = at + (micro === null ? 0 : microU(micro)), roll = fx(X.ROLL);
        const spec = roll === undefined ? null : { period: ROLL[roll % 9], type: Math.floor(roll / 9) };
        if (st.note >= 0) {
          const c = fx(X.CHANCE);
          let play = true;
          if (c !== undefined) {
            if (c <= 100) play = dice(n, s, t, pass) < c;
            else if (c === 101) play = lastRoll[t]; else if (c === 102) play = !lastRoll[t];
            else { const k = (c - 103) % 36, a = 1 + Math.floor(k / 6), b = 1 + (k % 6), i = pass % (a + b); play = c < 139 ? i < a : i >= a; }     // play a, skip b; or skip a, play b
            if (c <= 100 || c > 102) lastRoll[t] = play;
          }
          if (!play) continue;
          for (const f of st.fx) if (LOST[f.type]) count(LOST[f.type]);
          tracks[t].push({ u, note: st.note, ins: st.instrument, volume: fx(X.VOLUME) ?? (st.volume >= 0 ? st.volume : null), fx, roll: spec, gate: fx(X.GATE_LENGTH), id: [n, s, t, pass] });
        } else if (st.note < T.NOTE_EMPTY || fx(X.OFF) !== undefined) tracks[t].push({ u, stop: st.note === T.NOTE_OFF_CUT ? 'cut' : 'off' });
        else {
          if (spec?.period) tracks[t].push({ u, again: true, roll: spec });
          if (st.fx.some((f) => SHAPES.has(f.type) || f.type === X.VOLUME) || st.volume >= 0) count('moves');
        }
      }
      if (row.some((st) => of(st, X.BREAK_PATTERN) !== undefined)) { g++; break; }
    }
  }
  // Rolls, and where each note ends.
  const out = tracks.map((list) => {
    const hits = [];
    let last = null;
    list.sort((a, b) => a.u - b.u);
    list.forEach((e, i) => {
      const next = list[i + 1]?.u ?? g * U, ender = list[i + 1];
      if (e.stop) return;
      if (e.again && !last) return;
      const base = e.again ? { ...last, u: e.u, again: true, gate: undefined } : e;
      if (!e.again) last = e;
      const cutBy = ender?.stop ? { end: next, kill: ender.stop === 'cut' } : { end: Infinity };
      if (!e.roll?.period) { hits.push(e.gate === undefined ? { ...base, ...cutBy } : { ...base, end: Math.min(cutBy.end, e.u + Math.max(1, Math.trunc((e.gate * 47) / 100))), kill: false }); return; }
      const { period, type } = e.roll, n = Math.max(1, Math.ceil((next - e.u) / period - 0.01));
      for (let k = 0; k < n; k++) {
        const f = k / n, level = type === 1 ? 1 - f : type === 2 ? (k + 1) / n : type === 5 ? 0.3 + 0.7 * (dice(...(e.id ?? [i]), k) / 100) : 1, move = type === 3 ? -k : type === 4 ? k : type === 5 ? Math.floor(dice(...(e.id ?? [i]), k, 7) / 100 * 13) - 6 : 0;
        hits.push({ ...base, u: e.u + k * period, end: Math.min(next, e.u + k * period + period / 2), kill: false, level, note: clamp(base.note + move, 0, 119) });
      }
    });
    return hits;
  });
  if (midi) lost.midi = midi;
  return { steps: g, marks, tempos, tracks: out, lost };
}

// ---------- the samples ----------
export const biquad = ({ type, cut, res }) => {                               // the firmware's state-variable filter: 0 low, 1 high, 2 band
  const w = (2 * Math.PI * clamp(20 * 2 ** ((477 * cut) / 50), 20, 17640)) / RATE, q = clamp(res + 0.7, 0.7, 5);
  return { type, w, q };
};
function filtered(x, { type, w, q }, speed) {
  const w0 = Math.min(2.8, w / speed), c = Math.cos(w0), a = Math.sin(w0) / (2 * q), a0 = 1 + a, [b0, b1, b2] = type === 1 ? [(1 + c) / 2, -(1 + c), (1 + c) / 2] : type === 2 ? [q * a, 0, -q * a] : [(1 - c) / 2, 1 - c, (1 - c) / 2], out = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const y = (b0 * x[i] + b1 * x1 + b2 * x2 + 2 * c * y1 - (1 - a) * y2) / a0; x2 = x1; x1 = x[i]; y2 = y1; y1 = y; out[i] = y; }
  return out;
}
/**
 * One voice worked into a sample. pcm: { ch, loop } at 44.1 kHz; env: { delay, attack, hold, decay (s), sustain, amount, exp (falls evenly in dB) } or
 * null; filter: biquad() or null; speed: how fast it will be played (the envelope and the filter are right at that pitch, and move with it).
 */
export function shape({ ch, loop }, { bits = 16, env = null, filter = null, speed = 1 } = {}) {
  let out = ch, lp = loop;
  /** The looped sample played for at least n frames: the loop then starts there. */
  const unroll = (n) => {
    if (!lp) return;
    const [a, b] = lp, size = b - a, k = Math.max(0, Math.ceil((n - a) / size)), len = b + k * size;
    out = out.map((c) => { const x = new Float32Array(len); for (let i = 0; i < len; i++) x[i] = c[i < b ? i : a + ((i - a) % size)]; return x; });
    lp = [a + k * size, len];
  };
  if (bits < 16) { const q = 2 ** (Math.max(1, bits) - 1); out = out.map((c) => c.map((v) => Math.floor(v * q) / q)); }
  if (filter) { unroll((lp?.[0] ?? 0) + 2048); out = out.map((c) => filtered(c, filter, speed)); }
  if (env) {
    const f = RATE * speed, d = env.delay * f, a = env.attack * f, h = env.hold * f, dc = env.sustain < 1 ? env.decay * f : 0, end = d + a + (env.sustain < 1 ? h + dc : 0), n = Math.min(RATE * 20, Math.ceil(end));
    unroll(n + 1);
    if (env.sustain <= 0.001 && end < out[0].length) { lp = null; out = out.map((c) => c.slice(0, Math.max(2, n))); }
    const at = (i) => { if (i < d) return 0; if (i < d + a) return (i - d) / a; if (env.sustain >= 1 || i < d + a + h) return 1; if (i >= end) return env.sustain; const x = (i - d - a - h) / dc; return env.exp ? Math.max(env.sustain, 10 ** (-3 * x)) : 1 - x * (1 - env.sustain); };
    const floor = 1 - (env.amount ?? 1), amt = env.amount ?? 1;
    out = out.map((c) => c.map((v, i) => v * (env.lift ? floor + amt * at(i) : amt * at(i))));
  }
  return { ch: out, loop: lp };
}
/** A loop that also runs backwards, as a plain one. x: what plays before and in the loop; kind: 'forward' | 'back' | 'ping'. */
export function flatten(x, loop, kind) {
  const [a, b] = loop, head = x.subarray(0, b), mid = x.slice(a, b).reverse();
  if (kind === 'forward') return { ch: [x.slice(0, b)], loop: [a, b] };
  const out = new Float32Array(b + mid.length + (kind === 'ping' ? b - a : 0));
  out.set(head); out.set(mid, b);
  if (kind === 'ping') out.set(x.subarray(a, b), b + mid.length);
  return { ch: [out], loop: [b, out.length] };
}
/** The loop point's nearest zero crossing, as the Tracker's Snap to zero finds it. */
function snap(x, i, reach) {
  for (let d = 0; d <= reach; d++) for (const k of [i + d, i - d]) if (k > 0 && k < x.length && (x[k] === 0 || (x[k - 1] < 0) !== (x[k] < 0))) return k;
  return i;
}
const monoOf = (i) => (i.mono ??= Float32Array.from(i.left, (v, k) => (i.right ? (v + i.right[k]) / 2 : v) / 32768));      // a Tracker track is one voice in the middle, panned
const wtRoot = (size) => 60 - 12 * Math.log2(((440 * 2 ** 0.25) * size) / RATE);       // the note at which a wavetable window plays as recorded

/** What a note plays: the part of the instrument's sample, and all that shapes it. */
function lookOf(h, i) {
  const { ins } = i, n = i.left.length, fx = h.fx, at = (p) => T.pointToFrame(p, n), slices = ins.slices.length ? ins.slices : [0], pick = fx(X.SAMPLE_SLICE);
  const mode = ins.playMode === MODE.wavetable && !(ins.sampleType === 1 && ins.wtWindowSize > 1 && ins.wtWindowSize <= n) ? MODE.oneShot : ins.playMode;
  const x = { ins: h.ins, mode, from: at(ins.startPoint), to: Math.max(at(ins.startPoint) + 2, at(ins.endPoint)), slice: null, note: h.note };
  if (mode === MODE.slice || mode === MODE.beatSlice) {
    x.slice = pick !== undefined ? pick % slices.length : mode === MODE.slice ? Math.min(ins.selectedSlice, slices.length - 1) : clamp(h.note - T.FIRST_BEAT_SLICE_NOTE, 0, slices.length - 1);
    if (mode === MODE.beatSlice) x.note = 60;
    x.from = at(slices[x.slice]); x.to = ins.slicePlayThru || x.slice === slices.length - 1 ? n : Math.max(x.from + 2, at(slices[x.slice + 1]));
  } else if (mode === MODE.wavetable) {
    const count = Math.max(1, Math.floor(n / ins.wtWindowSize)), w = fx(X.POSITION) === undefined ? Math.min(ins.wtCurrentWindow, count - 1) : Math.round((fx(X.POSITION) / 100) * (count - 1));
    x.from = w * ins.wtWindowSize; x.to = x.from + ins.wtWindowSize;
  } else if (mode === MODE.granular) {
    const p = fx(X.POSITION) === undefined ? ins.grainPosition : (fx(X.POSITION) / 100) * T.POINT_MAX, len = clamp(ins.grainLength, 64, n);
    x.from = Math.min(at(p), n - len); x.to = x.from + len;
  } else if (fx(X.POSITION) !== undefined) x.from = Math.min(x.to - 2, at((fx(X.POSITION) / 100) * T.POINT_MAX));
  const pitched = fx(X.TUNE) === undefined ? ins.tune + ins.tuneResample : fx(X.TUNE) - 24, cents = fx(X.MICROTUNING) === undefined ? ins.fineTune : fx(X.MICROTUNING) - 99;
  x.semis = clamp(x.note + pitched, 0, 119) - 60; x.cents = cents;
  const lp = fx(X.FILTER_LOWPASS), hp = fx(X.FILTER_HIGHPASS), bp = fx(X.FILTER_BANDPASS), own = ins.filterEnable, moved = ins.envelope[2], lift = own && moved.enable && !moved.loop ? moved.amount * moved.sustain : 0;
  x.filter = lp !== undefined ? [0, lp / 100] : hp !== undefined ? [1, hp / 100] : bp !== undefined ? [2, bp / 100] : own ? [ins.filterType, clamp(ins.cutOff + lift, 0, 1)] : null;
  if (x.filter && ((x.filter[0] === 0 && x.filter[1] >= 0.99) || (x.filter[0] === 1 && x.filter[1] <= 0.01))) x.filter = null;
  x.bits = fx(X.BIT_DEPTH) ?? ins.bitDepth; if (!x.bits) x.bits = 16;
  x.reverse = !!fx(X.REVERSE_PLAYBACK);
  x.pan = clamp(fx(X.PANNING) ?? ins.panning, 0, 100); x.reverb = fx(X.REVERB_SEND) ?? ins.reverbSend; x.delay = fx(X.DELAY_SEND) ?? ins.delaySend;
  return x;
}
/** An instrument's amplitude envelope, and how long it fades after a note off. */
function envOf(ins) {
  const e = ins.envelope[0];
  if (!e.enable) return { env: null, release: 0.003 };
  if (e.loop) return { env: null, release: 0.003, moves: true };
  const env = { delay: e.delay / 1000, attack: e.attack / 1000, hold: e.hold / 1000, decay: e.decay / 1000, sustain: clamp(e.sustain, 0, 1), amount: clamp(e.amount, 0, 1) };
  return { env: env.delay || env.attack > 0.0015 || env.sustain < 1 || env.amount < 1 ? env : null, release: Math.max(0.003, e.release / 1000) };
}
function sampleFor(i, x, speed, name, project) {
  let made = null;
  const make = () => {
    if (made) return made;
    const all = monoOf(i), { ins } = i, reach = project.snapToZero ? Math.ceil((64 * all.length) / T.POINT_MAX) : 0;
    let part = all.slice(x.from, x.to), loop = null, kind = 'forward';
    if ([MODE.loopForward, MODE.loopBackward, MODE.pingPong].includes(x.mode)) {
      const [a, b] = [ins.loopPoint1, ins.loopPoint2].map((p) => snap(all, T.pointToFrame(p, all.length), reach) - x.from);
      if (b > 1 && b - Math.max(0, a) > 1) { loop = [Math.max(0, a), Math.min(part.length, b)]; kind = x.mode === MODE.loopForward ? 'forward' : x.mode === MODE.loopBackward ? 'back' : 'ping'; }
    } else if (x.mode === MODE.wavetable) loop = [0, part.length];
    else if (x.mode === MODE.granular) { loop = [0, part.length]; kind = ['forward', 'back', 'ping'][ins.grainType] ?? 'forward'; }
    if (x.reverse) { if (loop) { part = part.slice(0, loop[1]).reverse(); loop = [part.length - (loop[1] - loop[0]), part.length]; } else part.reverse(); }
    if (loop && loop[1] - loop[0] < 2048 && kind === 'forward') {         // a short loop: a few times round, so that its length can be exact at any pitch
      const [a, b] = loop, k = Math.ceil(2048 / (b - a)), y = new Float32Array(a + k * (b - a));
      for (let q = 0; q < y.length; q++) y[q] = part[q < b ? q : a + ((q - a) % (b - a))];
      part = y; loop = [a, y.length];
    }
    const flat = loop ? flatten(part, loop, kind) : { ch: [part], loop: null };
    return (made = shape(flat, { bits: x.bits, env: envOf(ins).env, filter: x.filter && biquad({ type: x.filter[0], cut: x.filter[1], res: ins.resonance }), speed }));
  };
  return { name, rate: RATE, get pcm() { return { ch: make().ch, rate: RATE }; }, get loop() { return make().loop; } };
}

// ---------- notes on the M8's steps ----------
/**
 * hits: one track's [{ u, end, kill, sound, semis, amp, z, note, name, look }], u in 48ths of a step -> Map(step -> cell). Several in one step are
 * recorded as one sample ("run"). stepSec(step): how long a step lasts.
 */
export function toCells(hits, steps, sounds, stepSec, stats) {
  const by = new Map(), cells = new Map(), total = steps * TICKS;
  for (const h of hits) {
    h.tick = Math.max(0, Math.round((h.u * TICKS) / U)); h.stop = h.end === Infinity ? Infinity : Math.max(h.tick + 1, Math.round((h.end * TICKS) / U));
    if (h.tick >= total) continue;
    const s = Math.floor(h.tick / TICKS), list = by.get(s) ?? by.set(s, []).get(s);
    if (list.at(-1)?.tick === h.tick) list.pop();
    list.push(h);
  }
  const all = [...by.entries()].sort((a, b) => a[0] - b[0]);
  for (const [step, list] of all) {
    const one = list[0], last = list.at(-1), len = last.stop === Infinity ? undefined : last.stop - one.tick, cell = { step, tick: one.tick % TICKS, len, ...(last.kill ? { kill: true } : {}) };
    if (list.length === 1) cell.x = { sound: one.sound, semis: one.semis, amp: one.amp };
    else {
      const sec = stepSec(step) / U;
      stats.runs = (stats.runs ?? 0) + 1;
      cell.x = sounds.chord(list.map((h, i) => ({ z: h.z, note: h.note, amp: h.amp, at: (h.u - one.u) * sec, len: (Math.min(h.end, h.u + 48 * U) - h.u) * sec, held: true, cut: list[i + 1] ? (list[i + 1].u - h.u) * sec : undefined })), { name: `${String(one.name).slice(0, 8).trim()} RUN`, ...one.look });
    }
    cells.set(step, cell);
  }
  return cells;
}

/**
 * opts: { muted: Set of tracks, effects: sends and echo, name, runs } -> { arr, lost: { what: count }, warnings }
 * An M8 song has 128 instruments, so when a project's effects would need more, sounds that differ little become one.
 */
export function convert(pr, opts = {}) {
  const { effects = true, name = pr.name } = opts, r = playThrough(pr, opts), { project } = pr, warnings = [...pr.warnings], dry = mixGain(project.dryMixVolume);
  const marks = r.marks.filter((s) => s % F.ROWS === 0), steps = Math.max(F.ROWS, Math.ceil(r.steps / F.ROWS) * F.ROWS), missing = new Set(), lost = { ...r.lost };
  const sec = (() => { const t = [{ step: 0, bpm: project.tempo }, ...r.tempos]; return (s) => 15 / t.findLast((x) => x.step <= s).bpm; })();
  const notes = r.tracks.map((list, t) => list.filter((h) => { if (!pr.instruments.has(h.ins)) { missing.add(h.ins + 1); return false; } return true; }).map((h) => {
    const i = pr.instruments.get(h.ins), v = h.volume ?? i.ins.volume;
    return { ...h, i, x: lookOf(h, i), amp: volumeGain(v) * (h.level ?? 1) * mixGain(project.trackVolume[t]) * dry };
  }).map((h) => (h.amp > 0 ? h : { ...h, silent: true })));
  for (const list of notes) for (let k = 0; k < list.length; k++) if (list[k].silent) { const p = list[k - 1]; if (p && !p.silent && p.end > list[k].u) { p.end = list[k].u; p.kill = true; } }   // a note at volume 0 still ends the one before
  const heard = notes.map((l) => l.filter((h) => !h.silent)), used = new Set(heard.flat().map((h) => h.ins));
  for (const k of used) {
    const { ins } = pr.instruments.get(k), e = ins.envelope;
    if (e.some((y, q) => y.enable && y.loop) || (e[1].enable && !e[1].loop) || (ins.playMode >= 6 && (e[3].enable || e[4].enable)) || (ins.filterEnable && e[2].enable) || e[5].enable) (lost.moving ??= new Set()).add(k + 1);
    if (ins.overdrive) (lost.driven ??= new Set()).add(k + 1);
    if (ins.glide) (lost.gliding ??= new Set()).add(k + 1);
    if (ins.playMode === MODE.granular) (lost.grains ??= new Set()).add(k + 1);
  }
  const wet = { reverb: mixGain(project.reverbVolume), delay: mixGain(project.delayVolume) };
  let arr;
  for (let detail = 0; detail < 5; detail++) {
    const sounds = new Sounds(), zones = new Map(), groups = new Map(), stats = { notes: heard.reduce((n, l) => n + l.length, 0), runs: 0, detail };
    const near = (v, by) => (detail >= 2 ? Math.round(v / by) * by : v);
    const zoneOf = (h) => {
      const { x, i } = h, own = envOf(i.ins), slow = own.env && (own.env.sustain < 1 || own.env.delay + own.env.attack > 0.06), octave = (slow || x.filter) && detail < 1 ? Math.round(x.semis / 12) : 0, far = x.semis < -36 ? Math.ceil((-36 - x.semis) / 12) * 12 : 0;
      const pan = detail >= 4 ? i.ins.panning : near(x.pan, 10), sends = detail >= 4 ? [i.ins.reverbSend, i.ins.delaySend] : [near(x.reverb, 10), near(x.delay, 10)], filter = x.filter && detail >= 3 && h.fx(X.FILTER_LOWPASS) !== undefined ? [x.filter[0], Math.round(x.filter[1] * 5) / 5] : x.filter;
      const look = { pan: pan / 100, reverb: effects ? 127 * sendGain(sends[0]) * wet.reverb : 0, delay: effects ? 127 * sendGain(sends[1]) * wet.delay : 0 }, shapeKey = [x.ins, x.from, x.to, x.bits, x.cents, filter?.join('/'), x.reverse, far].join(':'), key = `${shapeKey}:${octave}`;
      if (!zones.has(key)) zones.set(key, { x: { ...x, filter }, list: [], root: (x.mode === MODE.wavetable ? wtRoot(i.ins.wtWindowSize) : 60) - x.cents / 100, at: 60 - far, release: own.release, looped: true });
      const z = zones.get(key);
      z.list.push(x.semis); z.owner = i;
      return { z, look, label: x.slice === null ? i.name : `${i.name.slice(0, 9)} ${x.slice + 1}`, plain: x.mode === MODE.beatSlice && !x.reverse && !i.ins.slicePlayThru, filter };
    };
    const planned = heard.map((l) => l.map((h) => ({ h, ...zoneOf(h) })));
    for (const z of zones.values()) { const s = z.list.sort((a, b) => a - b); z.sample = sampleFor(z.owner, z.x, 2 ** (s[s.length >> 1] / 12), z.owner.name, project); }
    const cells = planned.map((l) => toCells(l.map(({ h, z, look, label, plain, filter }) => {
      const base = { u: h.u, end: h.end, kill: h.kill, amp: h.amp, z, name: label, look, note: 60 + h.x.semis };
      if (plain) return { ...base, sound: sliceSound(h, z, look, filter, groups, project), semis: 0 };
      return { ...base, sound: sounds.zone(z, { name: label, ...look }), semis: h.x.semis + (60 - z.at) };
    }), steps, sounds, sec, stats));
    arr = limitSounds({ name, tempo: project.tempo, steps, played: r.steps, blocks: evenBlocks(marks, steps), tempos: r.tempos, cells, stats });
    if (new Set(cells.flatMap((c) => [...c.values()].map((y) => headOf(y.x.sound)))).size <= F.MAX_INSTRUMENTS) break;
  }
  const d = project.delay, stepMs = 15000 / project.tempo, time = d.params & 64 ? DELAY_STEPS[Math.min(DELAY_STEPS.length - 1, d.params & 63)] : d.time / stepMs;
  if (effects && time > 0) arr.echo = { steps: clamp(time, 1 / 16, 15.9), feedback: clamp(d.feedback / 100, 0, 0.95) };
  if (arr.tempos[0]?.step === 0) arr.tempo = arr.tempos.shift().bpm;
  if (missing.size) warnings.push(`Notes for instrument${missing.size > 1 ? 's' : ''} ${[...missing].sort((a, b) => a - b).join(', ')} are left out: there is no sample in the project.`);
  if (arr.tempo > 255 || arr.tempos.some((x) => x.bpm > 255)) warnings.push('An M8 tempo command stops at 255 BPM, so faster tempo changes are slower on the M8.');
  arr.tracks = heard.map((l, t) => ({ id: t, name: project.trackNames[t] || `Track ${t + 1}`, notes: l.length }));
  return { arr, lost, warnings };
}
/** A drum of a Beat Slice instrument: the whole sample becomes one M8 instrument with slices, on the same slice numbers. */
function sliceSound(h, z, look, filter, groups, project) {
  const { x, i } = h, slices = i.ins.slices.length ? i.ins.slices : [0], n = i.left.length, starts = slices.map((p) => T.pointToFrame(p, n));
  const key = [x.ins, x.semis, x.cents, x.bits, filter?.join('/'), Math.round(look.pan * 32), Math.round(look.reverb), Math.round(look.delay)].join(':');
  if (!groups.has(key)) {
    const root = 60 - x.semis - x.cents / 100, parts = starts.map((from, k) => sampleFor(i, { ...x, filter, slice: k, from, to: Math.max(from + 2, starts[k + 1] ?? n) }, 2 ** (x.semis / 12), i.name, project));
    // Every slice with its envelope and filter, back in its place.
    const whole = { rate: RATE, loop: null, get pcm() { const all = new Float32Array(n + 2); parts.forEach((p, k) => all.set(p.pcm.ch[0].subarray(0, all.length - starts[k]), starts[k])); return { ch: [all], rate: RATE }; } };
    const of = { key: `s${key}`, name: i.name, kind: 'slices', held: true, release: z.release, pan: look.pan, reverb: Math.round(clamp(look.reverb, 0, 127)), delay: Math.round(clamp(look.delay, 0, 127)), src: whole, root, at: 60 };
    of.cues = starts.map((f) => Math.round(f * 2 ** ((root - 60) / 12)));
    groups.set(key, { of, parts, list: new Map() });
  }
  const { of, parts, list } = groups.get(key);
  if (!list.has(x.slice)) list.set(x.slice, { ...of, cues: undefined, kind: 'zone', key: `${of.key}/${x.slice}`, name: `${i.name.slice(0, 9)} ${x.slice + 1}`, src: parts[x.slice], slice: { of, n: x.slice } });
  return list.get(x.slice);
}
