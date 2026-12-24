// A Roland S-1 pattern as s1DECK and s1_2MIDI hold it: every value of the .PRM file, so a pattern
// that is read and written back is the same byte for byte, and an edit changes only what was edited
// (motions, sub steps, probability and the notes after the last step are all kept). MIDI2Aira's
// simpler reader and writer stay in s1-core.js. Format: roland/aira/docs/s1-file-format.md.
// No DOM here: roland/aira/tests/s1_check.mjs runs it.
import { INIT_SOUND, S1_STEPS, S1_VOICES, PREVIEW_RANGE, s1Name } from './s1-core.js';

export const SLOTS = 64;
export const slotName = (i) => s1Name(i).slice(6, 10);                       // 0 -> "1-01"
const NO_BEND = -32768;
const clone = (x) => JSON.parse(JSON.stringify(x));

// { slot, head: { KEY: number }, steps: [64] of { v: [4] of { note, vel, gate } | null, sub, prob },
//   motion: [512] of { m: [8], pb } | null (null = nothing recorded there) }
export function blankPattern(slot = 0) {
  return {
    slot,
    head: Object.fromEntries(INIT_SOUND.map(([k, v]) => [k, +v])),
    steps: Array.from({ length: S1_STEPS }, emptyStep),
    motion: Array(S1_STEPS * 8).fill(null),
  };
}
const emptyStep = () => ({ v: [null, null, null, null], sub: 0, prob: 10 });

export function readPattern(text, slot = 0) {
  const p = blankPattern(slot);
  p.head = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^(\w+)(?: (\d+))?\t= (.*)$/);
    if (!m) continue;
    if (m[1] === 'STEP_NOTE') {
      const s = p.steps[m[2] - 1]; if (!s) continue;
      const o = pairs(m[3]);
      for (let i = 0; i < S1_VOICES; i++) if (o[`NOTE${i + 1}`] >= 0) s.v[i] = { note: o[`NOTE${i + 1}`], vel: o[`VELO${i + 1}`], gate: o[`LENG${i + 1}`] };
      s.sub = o.SUBSTEP ?? 0; s.prob = o.PROB ?? 10;
    } else if (m[1] === 'STEP_MOTION') {
      const o = pairs(m[3]), k = (Math.floor(m[2] / 10) - 1) * 8 + (m[2] % 10) - 1;
      const mm = Array.from({ length: 8 }, (_, i) => o[`M${i + 1}`] ?? -1), pb = o.PB ?? NO_BEND;
      if (k >= 0 && k < p.motion.length && (pb !== NO_BEND || mm.some((x) => x >= 0))) p.motion[k] = { m: mm, pb };
    } else p.head[m[1]] = +m[3];
  }
  return p;
}
function pairs(t) { const o = {}; for (const [, k, v] of t.matchAll(/(\w+)=(-?\d+)/g)) o[k] = +v; return o; }
export const isPattern = (text) => /^LENG\t= \d/m.test(text) && /^STEP_NOTE 1\t= /m.test(text);

export function writePattern(p) {
  const out = Object.entries(p.head).map(([k, v]) => `${k}\t= ${v}`);
  p.steps.forEach((s, i) => {
    const cells = s.v.map((n, v) => (n ? `NOTE${v + 1}=${n.note} VELO${v + 1}=${n.vel} LENG${v + 1}=${n.gate}` : `NOTE${v + 1}=-1 VELO${v + 1}=0 LENG${v + 1}=0`));
    out.push(`STEP_NOTE ${i + 1}\t= ${cells.join(' ')} SUBSTEP=${s.sub} PROB=${s.prob}`);
  });
  p.motion.forEach((e, k) => {
    const m = e?.m ?? Array(8).fill(-1);
    out.push(`STEP_MOTION ${(Math.floor(k / 8) + 1) * 10 + (k % 8) + 1}\t= ${m.map((x, i) => `M${i + 1}=${x}`).join(' ')} PB=${e?.pb ?? NO_BEND}`);
  });
  return out.join('\n') + '\n';
}

// ---------- what a pattern holds ----------
export const length = (p) => Math.max(1, Math.min(S1_STEPS, p.head.LENG || 16));
export const tempoOf = (p) => (p.head.TEMPO || 12000) / 100;
export const hasNotes = (p) => p.steps.slice(0, length(p)).some((s) => s.v.some(Boolean));
export const motionCount = (p) => p.motion.filter(Boolean).length;

// SCALE, the length of a step (the manual's order; 1 = 1/16 and 3 = 8th triplets fit real patterns).
export const SCALES = [
  { name: '1/8', perQuarter: 2 }, { name: '1/16', perQuarter: 4 }, { name: '1/32', perQuarter: 8 },
  { name: '1/8 triplet', perQuarter: 3 }, { name: '1/16 triplet', perQuarter: 6 }, { name: '1/32 triplet', perQuarter: 12 },
];
export const perQuarter = (p) => (SCALES[p.head.SCALE] ?? SCALES[1]).perQuarter;
export const stepSeconds = (p, bpm = tempoOf(p)) => 60 / bpm / perQuarter(p);

// ---------- notes and ties ----------
// The S-1 stores each step on its own. A note at gate 100 whose pitch is also on the next step is a
// tie: one long note. voiceOf: which of the step's four voices holds a pitch, or -1.
export const voiceOf = (step, note) => (step ? step.v.findIndex((n) => n?.note === note) : -1);
const at = (p, s, note) => { const st = p.steps[s], i = voiceOf(st, note); return i < 0 ? null : st.v[i]; };
export const isTie = (p, s, note) => s > 0 && !!at(p, s, note) && at(p, s - 1, note)?.gate === 100;
export function startOf(p, s, note) { while (isTie(p, s, note)) s--; return s; }
export function endOf(p, s, note) { const n = length(p); while (s + 1 < n && isTie(p, s + 1, note)) s++; return s; }

// The notes inside the pattern's length: [{ start, end, note, vel, gate (of the last step) }].
export function notesOf(p) {
  const out = [];
  for (let s = 0; s < length(p); s++) for (const n of p.steps[s].v) {
    if (!n || isTie(p, s, n.note)) continue;
    const end = endOf(p, s, n.note);
    out.push({ start: s, end, note: n.note, vel: n.vel, gate: at(p, end, n.note).gate });
  }
  return out;
}

// ---------- edits (they change the pattern and return false when the S-1 couldn't hold the result) ----------
const free = (step) => step.v.indexOf(null);
const drop = (step, note) => { const i = voiceOf(step, note); if (i >= 0) step.v[i] = null; if (!step.v.some(Boolean)) { step.sub = 0; step.prob = 10; } };
// Notes side by side at the same pitch stay two notes.
function apart(p, s, note) { const b = at(p, s - 1, note); if (b?.gate === 100) b.gate = 99; }

export function addNote(p, s, note, vel = 100, gate = 80) {
  const st = p.steps[s];
  if (note < 0 || note > 127 || voiceOf(st, note) >= 0) return false;
  const i = free(st); if (i < 0) return false;
  apart(p, s, note);
  if (gate === 100 && at(p, s + 1, note)) gate = 99;
  st.v[i] = { note, vel, gate };
  return true;
}
export function removeNote(p, start, note) {
  const e = endOf(p, start, note);
  for (let s = start; s <= e; s++) drop(p.steps[s], note);
}
// A note's last step and the gate there. Stops before the next note of that pitch or a full step.
export function setLength(p, start, note, end, gate) {
  const old = endOf(p, start, note), vel = at(p, start, note).vel;
  gate ??= at(p, old, note).gate;
  end = Math.max(start, Math.min(length(p) - 1, end));
  let e = start;
  for (let s = start + 1; s <= Math.max(old, end); s++) {
    if (s > end) { if (s <= old) drop(p.steps[s], note); continue; }
    if (s > old) {
      if (e !== s - 1) break;
      const i = free(p.steps[s]);
      if (i < 0 || at(p, s, note)) { end = e; break; }
      p.steps[s].v[i] = { note, vel, gate: 100 };
    }
    e = s;
  }
  for (let s = start; s < e; s++) at(p, s, note).gate = 100;
  at(p, e, note).gate = gate >= 100 && at(p, e + 1, note) ? 99 : gate;
  return e;
}
export function setVelocity(p, start, note, vel) {
  for (let s = start; s <= endOf(p, start, note); s++) at(p, s, note).vel = vel;
}
// Move a note in time and pitch; put back where it was if it doesn't fit.
export function moveNote(p, start, note, toStart, toNote) {
  const e = endOf(p, start, note), n = at(p, start, note), gate = at(p, e, note).gate, len = e - start;
  if (toStart < 0 || toStart + len >= length(p) || toNote < 0 || toNote > 127) return false;
  const keep = clone(p.steps);
  removeNote(p, start, note);
  if (addNote(p, toStart, toNote, n.vel, 80) && setLength(p, toStart, toNote, toStart + len, gate) === toStart + len) return true;
  p.steps = keep;
  return false;
}
export function clearNotes(p) { p.steps = Array.from({ length: S1_STEPS }, emptyStep); }
export function clearMotions(p) { p.motion.fill(null); for (let i = 1; i <= 8; i++) p.head[`MOTION_CC${i}`] = -1; }
// Repeat the pattern after itself, as the S-1's own function does.
export function doubleLength(p) {
  const n = length(p); if (n * 2 > S1_STEPS) return false;
  for (let s = 0; s < n; s++) { p.steps[n + s] = clone(p.steps[s]); for (let k = 0; k < 8; k++) p.motion[(n + s) * 8 + k] = clone(p.motion[s * 8 + k]); }
  p.head.LENG = n * 2;
  return true;
}
// Notes and sound are separate things to copy: these keys belong to the sequence, the rest is the sound.
export const SEQ_KEYS = ['LENG', 'SCALE', 'TEMPO', 'SHUFFLE', ...Array.from({ length: 8 }, (_, i) => `MOTION_CC${i + 1}`)];
export function copySound(from, to) { for (const [k, v] of Object.entries(from.head)) if (!SEQ_KEYS.includes(k)) to.head[k] = v; }

// ---------- pitch as heard ----------
// 8' plays MIDI notes at written pitch (Ian's S-1, 20 Dec 2026); each range step is an octave.
export const soundShift = (p) => (p.head.TRANSPOSE || 0) + ((p.head.VCO_RANGE ?? PREVIEW_RANGE) - PREVIEW_RANGE) * 12;
// Chord mode (ASSIGN_MODE 3) plays up to three more voices beside each note.
export const chordShifts = (p) => (p.head.ASSIGN_MODE === 3 ? [0, ...[2, 3, 4].filter((i) => p.head[`CHORD_VOICE${i}_SW`]).map((i) => p.head[`CHORD_VOICE${i}_KEY_SHIFT`])] : [0]);
