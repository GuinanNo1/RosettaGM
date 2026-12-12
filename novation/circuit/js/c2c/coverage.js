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

export const COVERAGE = {
  octave: 'One render per octave (default)',
  patch: 'One render per patch (lower fidelity, smaller pack)',
  pitch: 'One render per pitch (higher fidelity, bigger pack)',
};
// Widening order when the renders don't fit the Rhythm's sample limit.
export const WIDER = { pitch: 'octave', octave: 'patch', patch: null };

// uses: [{ pitch, seconds, vel }] (each step the patch plays: its MIDI pitch, gate in seconds
// and velocity). Returns [{ root, pitches: Set, hold, vel }], lowest root first.
//   hold: how long to hold the render's note: the longest gate it serves, with notes above the
//   root counted longer (a sample played n semitones up runs 2^(n/12) times faster).
//   vel: the average velocity of the steps it serves.
export function chooseRoots(uses, mode = 'octave') {
  const ps = [...new Set(uses.map((u) => u.pitch))].sort((a, b) => a - b);
  if (!ps.length) return [];
  const groups = [];
  if (mode === 'patch') {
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
    const us = uses.filter((u) => g.pitches.has(u.pitch));
    g.hold = Math.max(...us.map((u) => u.seconds * 2 ** ((u.pitch - g.root) / 12)));
    g.vel = Math.round(us.reduce((a, u) => a + u.vel, 0) / us.length);
  }
  return groups;
}

const NN = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
// 60 -> "C4" (the Circuit's and RhythmInstGM's octave numbering).
export const noteName = (n) => NN[((n % 12) + 12) % 12] + (Math.floor(n / 12) - 1);
