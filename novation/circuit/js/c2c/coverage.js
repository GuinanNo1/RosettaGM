// Circuit2Circuit: which notes of a synth patch to render as samples.
//
// A render is one note of the patch, recorded and played back by the Circuit Rhythm at other
// pitches (the Rhythm speeds a sample up or slows it down). The closer a render is to the
// pitches it plays, the more it sounds like the patch, and the more renders the pack holds.
//
// Modes (render coverage):
//   'pitch'  one render per pitch the patch plays (closest, biggest pack)
//   'octave' one render per octave: windows of ±6 semitones from the lowest pitch (default)
//   'patch'  one render per patch, at the middle of its range (smallest pack)
//   'pitchvel' one render per pitch, velocity band (VEL_BAND wide) and note length (Advanced,
//            0.9): the patch's own velocity response (filter and envelope depth, not only level),
//            and each note held for its own gate with its whole release, played One Shot (the
//            other modes play Gated, which cuts a short note's release: Red Hot Car's organ)

export const COVERAGE = {
  octave: 'One render per octave (default)',
  patch: 'One render per patch (lower fidelity, smaller pack)',
  pitch: 'One render per pitch (higher fidelity, bigger pack)',
  pitchvel: 'One render per pitch, velocity and note length (closest to the Tracks, biggest pack)',
};
// Widening order when the renders don't fit the Rhythm's sample limit.
export const WIDER = { pitchvel: 'pitch', pitch: 'octave', octave: 'patch', patch: null };
// 'pitchvel': velocities of one pitch within this many of the band's lowest share a render.
export const VEL_BAND = 16;
// Note lengths are matched to the millisecond.
const secsKey = (x) => Math.round(x * 1000) / 1000;

// uses: [{ pitch, seconds, vel }] (each step the patch plays: its MIDI pitch, gate in seconds
// and velocity). Returns [{ root, pitches: Set, hold, vel }], lowest root first.
//   hold: how long to hold the render's note: the longest gate it serves, with notes above the
//   root counted longer (a sample played n semitones up runs 2^(n/12) times faster).
//   vel: the velocity most of the steps it serves play (the lower one on a tie).
//   vlo, vhi, secs ('pitchvel' only): the velocities and the gate (seconds) it serves.
export function chooseRoots(uses, mode = 'octave') {
  const ps = [...new Set(uses.map((u) => u.pitch))].sort((a, b) => a - b);
  if (!ps.length) return [];
  const groups = [];
  if (mode === 'pitchvel') {
    for (const p of ps) {
      const vs = [...new Set(uses.filter((u) => u.pitch === p).map((u) => u.vel))].sort((a, b) => a - b);
      for (let i = 0; i < vs.length;) {
        const lo = vs[i];
        const band = vs.filter((v) => v >= lo && v < lo + VEL_BAND);
        const vhi = band[band.length - 1];
        const lens = [...new Set(uses.filter((u) => u.pitch === p && u.vel >= lo && u.vel <= vhi).map((u) => secsKey(u.seconds)))].sort((a, b) => a - b);
        for (const secs of lens) groups.push({ root: p, pitches: new Set([p]), vlo: lo, vhi, secs });
        i += band.length;
      }
    }
  } else if (mode === 'patch') {
    groups.push({ root: Math.round((ps[0] + ps[ps.length - 1]) / 2), pitches: new Set(ps) });
  } else {
    const N = mode === 'octave' ? 6 : 0;
    for (let i = 0; i < ps.length;) {
      const lo = ps[i];
      const win = ps.filter((x) => x >= lo && x <= lo + 2 * N);
      const root = Math.min(lo + N, win[win.length - 1]);
      const served = ps.filter((x) => x >= lo && x <= root + N);
      groups.push({ root, pitches: new Set(served) });
      i += served.length;
    }
  }
  for (const g of groups) {
    const us = uses.filter((u) => serves(g, u));
    g.hold = Math.max(...us.map((u) => u.seconds * 2 ** ((u.pitch - g.root) / 12)));
    // The velocity most of its steps play (0.9; was their average, which put Red Hot Car's
    // organ, 80 on most steps and 127 on a few, at 92-101: brighter than most of its notes).
    const n = new Map();
    for (const u of us) n.set(u.vel, (n.get(u.vel) ?? 0) + 1);
    g.vel = [...n].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
  }
  return groups;
}

// Whether render group g plays use u (its pitch, and its velocity and gate in 'pitchvel').
export const serves = (g, u) => g.pitches.has(u.pitch) && (g.vlo == null || (u.vel >= g.vlo && u.vel <= g.vhi))
  && (g.secs == null || secsKey(u.seconds) === g.secs);

// The Circuit Tracks' amp level at velocity vel (1-127) for a patch's Env 1 Velocity byte
// (js/pw/engine.js envVel, measured: velocity squared, 64 = no velocity response, below 64
// inverted). The Rhythm scales a sample by its step's velocity linearly (RhythmDECK calibration),
// so a step's velocity is set from the ratio of this to the render's (C2C 0.9).
export function ampVel(setting, vel) {
  const v = Math.max(1, Math.min(127, vel)) / 127;
  const curve = 0.015 + 0.985 * v * v;
  return setting >= 64 ? 1 - ((setting - 64) / 63) * (1 - curve) : Math.max(0.0075, 1 - ((64 - setting) / 64) * curve);
}

const NN = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
// 60 -> "C4" (the Circuit's and RhythmInstGM's octave numbering).
export const noteName = (n) => NN[((n % 12) + 12) % 12] + (Math.floor(n / 12) - 1);
