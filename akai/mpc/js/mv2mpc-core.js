// SPDX-License-Identifier: MPL-2.0
// Move2MPC: an Ableton Move Set (.ablbundle) to an MPC project. Move2m8's songOf() gives each Move track's sounds and its clips, a sequence for each scene;
// here they get the MPC's samples and levels. A Move drum kit's 16 pads are the MPC's pads A01 to A16. mpc-song.js fits the song to an MPC 3 or an
// MPC Sample. No DOM here. Only this way for now: the other way would be a core of its own beside this one, on the same page (as EP2m8).
import { songOf, readSet, analyse, scenesOf } from '../../../dirtywave/m8/js/mv2m8-core.js?v=20270102ep';
import { foldSequences } from './mpc-song.js?v=20270102ep';
import { readySamples, setLevel } from './mpc-samples.js?v=20270102ep';
import { safeName } from './mpc-format.js?v=20261226f';

export const VERSION = '0.1';
export { readSet, analyse, scenesOf };
const list = (l) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0]);

/** What of the Set's sound an MPC project from here leaves out, track by track. */
function notes(an, parts) {
  const out = [], own = new Set(parts.filter((p) => (p.zones ?? p.pads).some((z) => z.sample.pcm)).map((p) => p.track));
  const faded = an.tracks.filter((t) => own.has(t.index) && t.kind === 'sampler' && t.sample.sustain < 0.5 && t.sample.decay < 5).map((t) => t.label);
  if (faded.length) out.push(`${list(faded)}: the Sampler's decay and sustain aren't carried, so held notes stay louder than on the Move.`);
  return out;
}
/** opts: { sounds, muted, cellMutes, name, gm, get } as Move2m8's -> { song, sections, warnings } */
export async function convert(an, opts) {
  const { song, sections, warnings } = await songOf(an, { ...opts, exact: true, effects: false });
  song.name = safeName(opts.name ?? an.name, 32, 'Move Set');
  song.tempo = Math.round(song.tempo * 100) / 100;
  for (const s of song.sequences) { s.tempo = song.tempo; s.name = `Scene ${s.scene + 1}`; }
  Object.assign(song, foldSequences(song.sequences));           // scenes that are the same are one sequence, a scene twice in a row repeats
  const more = notes(an, song.parts);
  return { song: setLevel(readySamples(song)), sections, warnings: [...warnings, ...more] };
}
