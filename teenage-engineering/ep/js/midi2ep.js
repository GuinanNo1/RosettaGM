// MIDI2EP: a General MIDI file -> an EP project backup (.ppak). The MIDI file is read into the EP
// writer's song model (sources/midi.js), each part on an EP_GM instrument and the drums on an
// EP_GM kit, and written by epwriter.js, the writer Rhythm2EP and Tracks2EP use.
import { parseMidi } from '../../../novation/circuit/js/midifile.js';
import { songToEP } from './epwriter.js';
import { midiSong, midiGroups } from './sources/midi.js';

export const VERSION = '0.5.1';

// bytes: the MIDI file. opts as midiSong's (gm, drums, programs, kit, sectionBars, name) and
// songToEP's. Returns { blob, report, parts }.
export async function midiToEP(bytes, template, opts = {}) {
  const r = midiSong(parseMidi(bytes), opts);
  const res = await songToEP(r.song, template, { groups: midiGroups(r.song), ...opts });
  res.report.warnings.unshift(...r.warnings);
  return { ...res, parts: r.parts };
}
