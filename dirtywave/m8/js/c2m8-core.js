// SPDX-License-Identifier: MPL-2.0
// Circuit2M8: a Circuit Tracks or Rhythm project to M8 songs. Circuit2MPC's song (each track's sounds and notes, a sequence per
// scene, the scene chain as the order) goes on the M8's eight tracks, one for one; m8-song.js writes it. No DOM here.
import { tracksOf, buildSong, defaultName, samplesUsed } from '../../../akai/mpc/js/c2mpc-core.js?v=20261226ph';
import { fitSong } from './m8-song.js?v=20261228a';

export const VERSION = '0.1';
export { tracksOf, defaultName, samplesUsed };
/** opts as buildSong's, and { chords, effects (send reverb and delay as the Circuit does) } -> { song, arr, warnings } */
export async function convert(an, r, opts) {
  const { chords = 'sample', effects = true, ...rest } = opts, { song, warnings } = await buildSong(an, r, rest);
  // A part of raw samples plays them at the pitch they have; the others are moved to a C, so that notes keep their names.
  for (const p of song.parts) p.raw = p.mono;
  const sends = effects ? Object.fromEntries(r.groups.map((g, i) => [`t${i}`, { reverb: g.track.reverb, delay: g.track.delay }])) : {};
  return { song, arr: fitSong(song, { chords, sends }), warnings };
}
