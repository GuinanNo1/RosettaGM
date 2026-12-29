// SPDX-License-Identifier: MPL-2.0
// Circuit2M8: a Circuit Tracks or Rhythm project to M8 songs. Circuit2MPC's song (each track's sounds and notes, a sequence per
// scene, the scene chain as the order) goes on the M8's eight tracks, one for one; m8-song.js writes it. No DOM here.
import { tracksOf, buildSong, defaultName, samplesUsed } from '../../../akai/mpc/js/c2mpc-core.js?v=20261229mx';
import { delaySeconds, delayFeedback } from '../../../novation/circuit/js/pw/mixlaws.js?v=20261219rc';
import { fitSong } from './m8-song.js?v=20261228e';

export const VERSION = '0.2.2';
export { tracksOf, defaultName, samplesUsed };
/** The project's delay as the M8 takes it: steps between echoes, and the feedback. */
export function echoOf(project, tempo) {
  const fx = project.fx ?? {}, [time, sync, feedback] = project.mix?.delayValues ?? [fx.delayTime ?? 0, fx.delaySync ?? 12, fx.delayFeedback ?? 64];
  return { steps: (delaySeconds(time, sync, tempo) * tempo) / 15, feedback: delayFeedback(feedback) };
}
/** opts as buildSong's, and { chords, effects (send reverb and delay as the Circuit does) } -> { song, arr, warnings } */
export async function convert(an, r, opts) {
  const { chords = 'sample', effects = true, ...rest } = opts, { song, warnings } = await buildSong(an, r, rest);
  // A part of raw samples plays them at the pitch they have; the others are moved to a C, so that notes keep their names.
  for (const p of song.parts) p.raw = p.mono;
  const sends = effects ? Object.fromEntries(r.groups.map((g, i) => [`t${i}`, { reverb: g.track.reverb, delay: g.track.delay }])) : {};
  const arr = fitSong(song, { chords, sends });
  if (effects) arr.echo = echoOf(an.entry.project, arr.tempo);
  return { song, arr, warnings };
}
