// s1_2MIDI core: Roland S-1 patterns -> a Standard MIDI File (writeSMF in midiwrite.js).
// No DOM here: roland/aira/tests/s1_check.mjs runs it.
import { length, tempoOf, perQuarter, stepSeconds, notesOf, isTie, soundShift, chordShifts, motionCount, slotName } from './s1-pattern.js';

export const VERSION = '0.1.1';
export const PPQ = 480;
const LOWEST = 0, HIGHEST = 127;

// A time signature whose bars fit the pattern: 4/4 unless it is a whole number of 3/4 bars only.
export function timeSigFor(p) {
  const q = length(p) / perQuarter(p);
  return q % 4 && q % 3 === 0 ? [3, 4] : [4, 4];
}

// pats: S-1 patterns in play order. opts: { repeats 1-16, pitch: 'heard' | 'written', channel 1-16,
// program 0-127 or null, motions: write knob motions as CCs, name }.
// Returns { song, warn, notes, bars, seconds, moves } (moves: motion values found, written or not).
export function toSong(pats, opts = {}) {
  const reps = Math.max(1, Math.min(16, opts.repeats ?? 1)), heard = opts.pitch !== 'written';
  const order = pats.flatMap((p) => Array.from({ length: reps }, (_, r) => ({ p, r })));
  const events = [], moves = [], markers = [], tempos = [], warn = [];
  let tick = 0, seconds = 0, bpm = null, bent = 0, sens = null, outside = 0;
  let open = new Map();                                   // notes tied over the pattern's end: pitch -> its events
  order.forEach(({ p, r }) => {
    const n = length(p), tps = PPQ / perQuarter(p), shift = heard ? soundShift(p) : 0, chord = heard ? chordShifts(p) : [0];
    markers.push({ tick, text: reps > 1 ? `${slotName(p.slot)} (${r + 1}/${reps})` : slotName(p.slot) });
    if (tempoOf(p) !== bpm) { bpm = tempoOf(p); tempos.push({ tick, tempo: bpm }); }
    const held = new Map();
    for (const e of notesOf(p)) {
      const dur = Math.max(1, Math.round((e.end - e.start + e.gate / 100) * tps)), t = tick + e.start * tps;
      const on = e.start === 0 ? open.get(e.note) : null;  // a tie from the pattern before
      let evs = on;
      if (on) for (const x of on) x.dur = t + dur - x.tick;
      else {
        const pitches = [...new Set(chord.map((c) => e.note + shift + c))].filter((x) => (x >= LOWEST && x <= HIGHEST) || (outside++, false));
        evs = pitches.map((note) => ({ tick: t, dur, note, vel: e.vel }));
        events.push(...evs);
      }
      if (e.end === n - 1 && e.gate === 100) held.set(e.note, evs);
    }
    open = held;
    // Pitch bend and knob motions sit at eight places inside each step.
    const first = p.motion.findIndex((m) => m && m.pb !== -32768);
    if (bent && first !== 0) { moves.push({ tick, bend: 0 }); bent = 0; }
    if (first >= 0 && first < n * 8 && sens !== p.head.VCO_BEND_SENS) { sens = p.head.VCO_BEND_SENS; moves.push(...bendRange(tick, sens)); }
    for (let k = 0; k < n * 8; k++) {
      const m = p.motion[k]; if (!m) continue;
      const t = tick + Math.round(k * tps / 8);
      if (m.pb !== -32768) { bent = m.pb; moves.push({ tick: t, bend: m.pb }); }
      if (opts.motions) m.m.forEach((value, i) => { const cc = p.head[`MOTION_CC${i + 1}`]; if (value >= 0 && cc >= 0) moves.push({ tick: t, cc, value }); });
    }
    tick += n * tps; seconds += n * stepSeconds(p);
  });
  if (bent) moves.push({ tick, bend: 0 });
  // The same pitch twice at once (chord mode, or a chord note already in the step): keep the louder.
  const seen = new Map();
  for (const e of events) { const k = `${e.tick}:${e.note}`, o = seen.get(k); if (!o || e.vel > o.vel || (e.vel === o.vel && e.dur > o.dur)) seen.set(k, e); }
  const notes = [...seen.values()].sort((a, b) => a.tick - b.tick || a.note - b.note);

  // What the file can't say.
  const names = (f) => pats.filter(f).map((p) => slotName(p.slot)).join(', ');
  const used = (p, f) => p.steps.slice(0, length(p)).filter((s, i) => s.v.some((v) => v && !isTie(p, i, v.note)) && f(s)).length;
  const sum = (f) => pats.reduce((a, p) => a + used(p, f), 0);
  const arp = names((p) => p.head.ARP_TYPE > 0), shuffled = names((p) => p.head.SHUFFLE);
  if (arp) warn.push(`Arpeggio is set on ${arp}. The MIDI file has the notes as recorded in the steps, not the arpeggio.`);
  if (shuffled) warn.push(`Shuffle is set on ${shuffled}. The MIDI file is straight.`);
  const chance = sum((s) => s.prob < 10), subs = sum((s) => s.sub > 0), motions = pats.reduce((a, p) => a + motionCount(p), 0);
  if (chance) warn.push(`${count(chance, 'step')} with a probability below 100%: always played in the MIDI file.`);
  if (subs) warn.push(`${count(subs, 'step')} with sub steps: written as one plain note.`);
  if (outside) warn.push(`${count(outside, 'note')} left out: too low or too high for MIDI after the sound's octave and transpose.`);
  const sig = timeSigFor(pats[0]);
  if (new Set(pats.map((p) => length(p) / perQuarter(p))).size > 1) warn.push('The patterns have different lengths, so bar lines may not fall where patterns start.');

  return {
    song: {
      ppq: PPQ, tempo: tempos[0].tempo, tempos: tempos.slice(1), name: opts.name || 'S-1', markers, timeSig: sig, end: tick,
      tracks: [{ name: 'S-1', ch: opts.channel ?? 1, program: opts.program ?? null, events: notes, moves }],
    },
    warn, notes: notes.length, bars: tick / (PPQ * 4 * sig[0] / sig[1]), seconds, motions,
  };
}
const count = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`;
// Bend sensitivity: the manual's 120 = one octave, so 10 a semitone. Sent as the standard RPN 0.
const bendRange = (tick, sens) => [[101, 0], [100, 0], [6, Math.round((sens ?? 20) / 10)], [38, 0]].map(([cc, value]) => ({ tick, cc, value }));
