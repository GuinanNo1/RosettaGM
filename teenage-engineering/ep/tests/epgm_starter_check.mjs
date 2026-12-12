// EP_GM pack page's starter project: builds the default layout (band and synth instruments in A
// and B, Std and 808 kits in C and D) as the page does, checks every pad and multisample, and
// saves the .ppak.
//   node teenage-engineering/ep/tests/epgm_starter_check.mjs [out.ppak] [model]
import { readFileSync, writeFileSync } from 'node:fs';
import { readZip } from '../../../novation/circuit/js/vendor/zip.js';
import { templateFromData } from '../js/rhythm2ep.js';
import { songToEP } from '../js/epwriter.js';
import { readWav } from '../js/epproject.js';
import { getModel } from '../js/epmodels.js';
import { starterSong, STARTERS } from '../js/epgm-starters.js';

const [out, model = 'ep40'] = process.argv.slice(2);
const json = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const gm = json('../data/epgm-manifest.json'), drums = json('../data/epgm-drums.json');
const template = templateFromData(json('../data/ep40-template.json'));
const loadFile = async (f) => new Uint8Array(readFileSync(new URL(`../pack/EP_GM/${f}`, import.meta.url)));
let fail = 0;
for (const [key, starter] of Object.entries(STARTERS)) {
  if (!starter.groups.some((g) => g.kind === 'kit' || g.programs.length)) continue;
  const { song, groups } = starterSong(starter.groups, gm, drums, loadFile);
  const { blob, report } = await songToEP(song, template, { model, groups, fx: 'none' });
  const bytes = await blob.arrayBuffer();
  const zip = readZip(bytes);
  for (const name of zip.keys()) {
    if (!name.startsWith('/sounds/')) continue;
    const w = readWav(new Uint8Array(await zip.get(name)()));
    if (w.tnge?.['sample.mode'] === 'multi' && !getModel(model).multi) { fail++; console.log('FAIL', key, name, 'multi on', model); }
  }
  const want = starter.groups.reduce((n, g) => n + (g.kind === 'kit' ? 12 : g.programs.length), 0);
  if (report.pads.length !== want) { fail++; console.log('FAIL', key, report.pads.length, 'pads, want', want); }
  for (const p of report.pads) {
    const g = 'ABCD'.indexOf(p.pad[0]);
    const kind = starter.groups[g]?.kind;
    if ((kind === 'kit') !== (p.mode !== 'key')) { fail++; console.log('FAIL', key, 'pad', p.group, p.pad, p.mode); }
  }
  if (out && key === 'band') writeFileSync(out, new Uint8Array(bytes));
  console.log(`${key} (${report.model}): ${report.pads.length} pads, ${(report.sampleBytes / 1e6).toFixed(1)} MB${report.warnings.length ? ', ' + report.warnings.join(' ') : ''}`);
}
console.log(fail ? `${fail} failures` : 'OK');
process.exit(fail ? 1 : 0);
