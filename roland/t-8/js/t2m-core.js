// t82MIDI core: a Roland T-8 backup (the .PRM pattern files from its BACKUP drive) -> a Standard MIDI
// File. Bass on channel 2, drums on channel 10 with General MIDI notes (the reverse of MIDI2t8's drum
// map). Format: roland/t-8/docs/t8-file-format.md. No DOM here, so node tests can run it
// (roland/t-8/tests/t2m_check.mjs).
import { readPrm, slotPath, slotName, SLOTS, STEPS } from './m2t8-core.js';

export const VERSION = '0.1.1';
export const VOICES = ['BD', 'SD', 'LT', 'HT', 'CH', 'OH', 'CY'];
export const VOICE_NAMES = { BD: 'Bass Drum', SD: 'Snare Drum', LT: 'Tom', HT: 'Hand Clap', CH: 'Closed Hat', OH: 'Open Hat', CY: 'Cymbal (hidden row)' };
// T-8 sound -> GM drum note. CY has no T-8 sound but some factory patterns fill it, so it is kept.
export const GM_NOTE = { BD: 36, SD: 38, LT: 45, HT: 39, CH: 42, OH: 46, CY: 49 };
export const BASS_PROGRAM = 38;                     // GM Synth Bass 1

// Backup files (Map path -> text, paths as slotPath gives them) from a folder pick.
export async function readBackupFiles(fileList) {
  const m = new Map();
  for (const f of fileList) {
    const k = (f.webkitRelativePath || f.name).match(/(BASS|RHYTHM)\/PTN_BANK0[1-4]\/T8_(BASS|RHYTHM)_PTN0[1-4]_\d\d\.PRM$/i);
    if (k) m.set(k[0].toUpperCase(), await f.text());
  }
  return m;
}

const num = (c) => (c === 'A' ? 10 : +c || 0);
// A rhythm cell: on, velocity, sub step, probability (x10 %), sub step probability.
const readCell = (v) => (v && v[0] === '1' ? { vel: num(v[1]) || 7, sub: num(v[2]), prob: num(v[3]) } : null);

// The 64 patterns of a backup: [{ slot, rlen, blen, length, shuffle, rhythm[32], bass[32], used }].
// rhythm[s] = { AC, BD, ... : { vel 1-10, sub, prob } }, bass[s] = { state 0/1/2, note, accent, slide }.
// length is the longer of the two parts: the shorter one loops inside it (the T-8 runs the rhythm
// and bass lengths independently; 2-12 in the factory set has 32 drum steps over 3 bass steps).
export function decode(backup) {
  return Array.from({ length: SLOTS }, (_, slot) => {
    const rt = backup.get(slotPath('rhythm', slot)), bt = backup.get(slotPath('bass', slot));
    const r = rt ? readPrm(rt) : { length: 16, steps: [] }, b = bt ? readPrm(bt) : { length: 16, steps: [] };
    const rhythm = Array.from({ length: STEPS }, (_, s) => {
      const row = {}, st = r.steps[s] ?? {};
      for (const k of ['AC', ...VOICES]) { const c = readCell(st[k]); if (c) row[k] = c; }
      return row;
    });
    const bass = Array.from({ length: STEPS }, (_, s) => {
      const st = b.steps[s] ?? {}, state = +st.STATE || 0;
      return state === 1 ? { state, note: +st.NOTE, accent: st.ACCENT === '1', slide: st.SLIDE === '1' }
        : state === 2 ? { state, slide: st.SLIDE === '1' } : { state: 0 };
    });
    const rlen = clampLen(r.length), blen = clampLen(b.length);
    const used = rhythm.slice(0, rlen).some((row) => VOICES.some((k) => row[k])) || bass.slice(0, blen).some((x) => x.state);
    return { slot, rlen, blen, length: Math.max(rlen, blen), shuffle: r.shuffle ?? 0, rhythm, bass, used, present: !!(rt || bt) };
  });
}
const clampLen = (n) => Math.max(1, Math.min(STEPS, Math.round(n) || 16));

// One pattern as the preview plays it: both parts looped out to the pattern's length.
export function unrolled(p) {
  return {
    slot: p.slot, length: p.length,
    rhythm: Array.from({ length: STEPS }, (_, s) => (s < p.length ? p.rhythm[s % p.rlen] : {})),
    bass: Array.from({ length: STEPS }, (_, s) => (s < p.length ? p.bass[s % p.blen] : { state: 0 })),
  };
}

// Time signature for a pattern length on a grid (16 = 16th-note steps, 8 = 8th-note steps).
export function timeSigFor(length, grid) {
  if (grid === 8) return length % 12 === 0 ? [12, 8] : length % 9 === 0 ? [9, 8] : length % 6 === 0 ? [6, 8] : [4, 4];
  return length % 16 === 0 ? [4, 4] : length % 12 === 0 ? [3, 4] : [4, 4];
}

// T-8 velocity (1-10) -> MIDI (x 12.7, as MIDI2t8 reads it back). Accented steps go to 112 or more and
// the rest stay under 112, so MIDI2t8 reads the accents back too.
const drumVel = (v, acc) => (acc ? Math.max(112, Math.min(127, Math.round(v * 12.7) + 20)) : Math.max(1, Math.min(111, Math.round(v * 12.7))));

// pats: decoded patterns in play order. opts: { tempo: T-8 BPM, grid: 16|8, repeats: 1-16,
// map: { voice: GM note or 0 }, name }. Returns { smf song for writeSMF, warn, bars, drumHits, bassNotes }.
export function toSong(pats, opts = {}) {
  const ppq = 480, grid = opts.grid === 8 ? 8 : 16, tps = ppq * 4 / grid, reps = Math.max(1, Math.min(16, opts.repeats ?? 1));
  const map = { ...GM_NOTE, ...(opts.map ?? {}) };
  const tempo = (opts.tempo ?? 120) * 16 / grid;              // the MIDI tempo: 8th steps double it
  const drums = [], bass = [], markers = [], warn = [];
  let tick = 0, chance = 0, subs = 0;
  const seq = [];                                               // every bass step in play order
  for (const p of pats) {
    const u = unrolled(p);
    for (let r = 0; r < reps; r++) {
      markers.push({ tick, text: reps > 1 ? `${slotName(p.slot)} (${r + 1}/${reps})` : slotName(p.slot) });
      for (let s = 0; s < p.length; s++) {
        const row = u.rhythm[s], t = tick + s * tps;
        for (const k of VOICES) {
          const c = row[k], note = map[k];
          if (!c || !note) continue;
          if (c.prob < 10 && r === 0) chance++;
          const vel = drumVel(c.vel, !!row.AC);
          // Sub steps: 1 = two hits, 2 = three, 3 = four in the step; 4 = flam (a soft grace hit first).
          const n = c.sub >= 1 && c.sub <= 3 ? c.sub + 1 : 1;
          if (c.sub && r === 0) subs++;
          if (c.sub === 4) drums.push({ tick: t, dur: tps / 4, note, vel: Math.max(1, Math.round(vel * 0.6)) });
          for (let i = 0; i < n; i++) drums.push({ tick: t + Math.round(i * tps / n) + (c.sub === 4 ? Math.round(tps / 8) : 0), dur: Math.round(tps / (2 * n)), note, vel });
        }
        seq.push({ ...u.bass[s], t });
      }
      tick += p.length * tps;
    }
  }
  // Bass: a note lasts through its ties; a slide overlaps the next note (legato), otherwise the note
  // ends half a step early, as the T-8's gate does.
  for (let i = 0; i < seq.length; i++) {
    const st = seq[i];
    if (st.state !== 1) continue;
    let j = i + 1;
    while (seq[j]?.state === 2) j++;
    const last = seq[j - 1], next = seq[j];
    const slide = !!last.slide && next?.state === 1;
    const dur = slide ? (j - i) * tps + tps / 4 : (j - i - 0.5) * tps;
    bass.push({ tick: st.t, dur: Math.round(dur), note: st.note, vel: st.accent ? 120 : 90 });
  }
  const shuffled = [...new Set(pats.filter((p) => p.shuffle).map((p) => slotName(p.slot)))];
  if (shuffled.length) warn.push(`Shuffle is set on ${shuffled.join(', ')}; the MIDI file is straight (no shuffle).`);
  if (chance) warn.push(`${chance} drum hit${chance > 1 ? 's have' : ' has'} a probability below 100% on the T-8; the MIDI file plays ${chance > 1 ? 'them' : 'it'} every time.`);
  if (subs) warn.push(`${subs} drum hit${subs > 1 ? 's use' : ' uses'} the T-8's sub steps (rolls or flams); they're written as quick repeated hits (how the T-8 spaces them is not yet checked on hardware).`);
  const lens = [...new Set(pats.map((p) => p.length))];
  if (lens.length > 1) warn.push(`The patterns have different lengths (${lens.join(', ')} steps), so bar lines may not fall at pattern starts.`);
  if (grid === 8) warn.push(`Each T-8 step is written as an 8th note, so the MIDI file's tempo is ${Math.round(tempo)} BPM, twice the T-8's ${Math.round(opts.tempo ?? 120)}.`);
  const tracks = [];
  if (drums.length) tracks.push({ name: 'T-8 Drums', ch: 10, program: null, events: drums });
  if (bass.length) tracks.push({ name: 'T-8 Bass', ch: 2, program: BASS_PROGRAM, events: bass });
  const timeSig = timeSigFor(pats[0]?.length ?? 16, grid);
  return {
    song: { ppq, tempo, name: opts.name || 'T-8', markers, timeSig, end: tick, tracks },
    warn, ticks: tick, drumHits: drums.length, bassNotes: bass.length, tempo,
    bars: tick / (ppq * 4 * timeSig[0] / timeSig[1]),
  };
}
