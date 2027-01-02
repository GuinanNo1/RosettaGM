// SPDX-License-Identifier: MPL-2.0
// Songs whose samples are plain audio, { pcm: { ch: [Float32Array, ...], rate }, loop }, made ready for mpc-format.js. EP2MPC and Move2MPC share it
// with the readers of EP2m8 and Move2m8, which keep their samples that way. No DOM here.
import { safeName } from './mpc-format.js?v=20261226f';
import { levelTo, limiterFor } from './mpc-level.js?v=20270102ep';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const PEAK = -3;                       // as Circuit2MPC: the mix peaks here, and on an MPC 3 a limiter adds the rest
export const MAX_TUNE = 24;            // semitones a pad or keygroup can be tuned

/** A tuning in semitones as the MPC keeps it: whole semitones and cents. */
export function tuning(semitones) {
  const t = clamp(semitones, -MAX_TUNE, MAX_TUNE), coarse = Math.round(t), fine = Math.round((t - coarse) * 100);
  return { coarse, fine };
}
const whole = ({ ch, rate }) => {
  const n = Math.min(2, ch.length), frames = ch[0].length, audio = new Int16Array(frames * n);
  for (let c = 0; c < n; c++) for (let i = 0; i < frames; i++) audio[i * n + c] = clamp(Math.round(ch[c][i] * 32767), -32768, 32767);
  return { audio, channels: n, rate };
};
/** Every sample of a song as 16-bit audio with a name of its own, every keygroup with a whole root note, every pad's tune as semitones and cents. */
export function readySamples(song) {
  const names = new Set(), made = new Map();
  // A General MIDI sound two tracks play was cut from its recording twice: the MPC needs it once.
  const gm = new Map();
  for (const p of song.parts) for (const z of p.zones ?? p.pads) if (!z.sample.pcm && !gm.has(z.sample.name)) { gm.set(z.sample.name, z.sample); names.add(z.sample.name.toLowerCase()); }
  const ready = (s, root) => {
    if (!s.pcm) return gm.get(s.name);
    if (!made.has(s)) {
      const base = safeName(s.name, 48, 'Sample');
      let name = base;
      for (let k = 2; names.has(name.toLowerCase()); k++) name = `${base} (${k})`;
      names.add(name.toLowerCase());
      made.set(s, { name, ...whole(s.pcm), root, loop: s.loop ? [Math.round(s.loop[0]), Math.round(s.loop[1])] : null });
    }
    return made.get(s);
  };
  for (const p of song.parts) {
    if (p.zones) p.zones = p.zones.map((z) => {
      const root = clamp(Math.round(z.root), 0, 127);
      return { ...z, root, sample: ready(z.sample, root), ...(root === z.root ? {} : tuning(root - z.root)) };
    });
    else p.pads = p.pads.map(({ tune, ...z }) => ({ ...z, sample: ready(z.sample, 60), ...(tune ? tuning(tune) : {}) }));
  }
  return song;
}
/** Sets the faders and the limiter by measuring the mix. */
export function setLevel(song) {
  const level = levelTo(song, PEAK);
  if (level) song.limiter = limiterFor(level);
  return song;
}
