// Tracks2EP: a Circuit Tracks project -> an EP-40 project backup (.ppak) with its samples and
// rendered synths. The Tracks project is read into the EP writer's song model
// (sources/tracks.js) and written by epwriter.js, the same writer Rhythm2EP uses.
import { songToEP } from './epwriter.js';
import { tracksSong, tracksGroups } from './sources/tracks.js';

export const VERSION = '0.12.1';

// render: async (jobs) -> Map(job id -> WAV bytes) (novation/circuit/js/c2c/render.js renderJobs in a
// browser). opts as songToEP's (groups default to A = Synth 1, B = Synth 2, C = dry drums,
// D = wet drums), plus order, sceneMutes and coverage. Returns { blob, report, plan }.
export async function tracksToEP(pack, entry, template, render, opts = {}) {
  const { song, plan } = await tracksSong(pack, entry, render, opts);
  const res = await songToEP(song, template, { groups: tracksGroups(song), ...opts });
  res.report.warnings.unshift(...plan.warnings);
  return { ...res, plan };
}
