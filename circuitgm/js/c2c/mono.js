// Circuit2Circuit: the mono line. A mainly monophonic synth part on one Circuit Rhythm track.
//
// A Circuit Tracks step can play different pitches on different micro-steps (each of its six
// note slots has its own pitch and micro-step offset); a Rhythm step has one note. On the
// Rhythm, Tune automation is played per micro-step (confirmed on the hardware, 2 Dec 2026), so
// a step whose micro-steps play different notes becomes one note with Tune locks:
//   - per micro-step, the top note wins (simultaneous notes keep the top one);
//   - the step's note is the earliest micro-step's note (its gate and velocity too);
//   - the step's micro-step mask is all those micro-steps;
//   - each micro-step gets Tune 64 + 5 x (semitones from the step's note); notes more than an
//     octave away (Tune's range) are dropped.
// After a locked step, the next step with a hit gets Tune 64 on its first micro-step, so the
// locks don't carry on (carry-over not checked on the hardware; writing it is harmless).

import { noteHits } from '../m2r/layout.js?v=20261202c2c1';

const BLOCK_BASE = 0x2e4, BLOCK_SIZE = 2600, AUTO = 296, LANE_TUNE = 0;
export const tuneFor = (semis) => Math.max(0, Math.min(127, 64 + 5 * semis));

// plan: js/m2r/layout.js layoutPlan (changed in place); song: its js/song.js song.
// tracks: Rhythm track indices to treat (one-voice synth tracks). Call before the steps are
// pointed at their renders (it reads note bytes relative to the plan's sample).
// Returns { locks: [{ track, pattern, step, locks: { micro: tune } }], stats per track }.
export function monoLine(plan, song, tracks) {
  const locks = [];
  const stats = [];
  for (const ti of tracks) {
    const t = plan.tracks[ti];
    if (!t || t.kind !== 'melodic' || t.voices !== 1) continue;
    const s = { track: ti, label: t.label, steps: 0, multi: 0, locked: 0, dropped: 0 };
    t.patterns.forEach((pat, p) => pat.steps.forEach((st, i) => {
      if (!st) return;
      s.steps++;
      const groups = noteHits(song.tracks[t.src[0]].patterns[p].steps[i].hits);
      if (groups.length < 2) return;
      s.multi++;
      const atMicro = new Map();
      for (const g of groups) for (let mi = 0; mi < 6; mi++) {
        if (!((g.mask >> mi) & 1)) continue;
        const cur = atMicro.get(mi);
        if (cur == null || g.note > cur.note) atMicro.set(mi, g);
      }
      const micros = [...atMicro.keys()].sort((a, b) => a - b);
      const base = atMicro.get(micros[0]);
      // layoutPlan gave a one-voice track the step's top note.
      const top = Math.max(...groups.map((g) => g.note));
      st.byte += base.note - top;
      st.mask = 0;
      st.vel = Math.max(1, Math.min(127, base.vel));
      st.gate = Math.max(1, Math.min(96, base.tie ? 96 : base.gate ?? 6));
      const lk = {};
      for (const mi of micros) {
        const semis = atMicro.get(mi).note - base.note;
        if (Math.abs(semis) > 12) { s.dropped++; continue; }
        st.mask |= 1 << mi;
        lk[mi] = tuneFor(semis);
        (st.microSemis ??= {})[mi] = semis;   // for the preview (layout.js renderLayout)
      }
      const winners = new Set(atMicro.values());
      s.dropped += groups.filter((g) => !winners.has(g)).length;   // under a higher note
      if (Object.values(lk).some((v) => v !== 64)) { locks.push({ track: ti, pattern: p, step: i, locks: lk }); s.locked++; }
    }));
    stats.push(s);
  }
  return { locks, stats };
}

// Write the Tune locks into a built Rhythm project (bytes), with the reset after each.
export function writeTuneLocks(d, locks) {
  for (const L of locks) {
    const blk = BLOCK_BASE + (L.track * 8 + L.pattern) * BLOCK_SIZE;
    const pos = (step, mi) => blk + AUTO + LANE_TUNE * 192 + step * 6 + mi;
    for (const [mi, v] of Object.entries(L.locks)) d[pos(L.step, Number(mi))] = v;
    for (let j = L.step + 1; j < 32; j++) {
      const mask = d[blk + j * 8 + 2];
      if (!mask) continue;
      const first = [0, 1, 2, 3, 4, 5].find((mi) => (mask >> mi) & 1);
      if (d[pos(j, first)] === 0xff) d[pos(j, first)] = 64;
      break;
    }
  }
}
