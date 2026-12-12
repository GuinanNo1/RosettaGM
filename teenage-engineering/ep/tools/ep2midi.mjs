// EP project to MIDI, from the command line (Node 18+).
//   node teenage-engineering/ep/tools/ep2midi.mjs <project.ppak> [out.mid] [--scenes] [--full-backup] [--zip]
// --scenes: each scene once, in scene order (default: song mode played out, scenes marked).
// --full-backup: the EP has the EP_GM full backup loaded (slots 1-256 are EP_GM sounds).
// --zip: also write <out>.zip with the MIDI, the samples and a list of tracks and notes.
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { readProject, projectToMidi, samplesZip, soundIndex } from '../js/ep2midi.js';

const args = process.argv.slice(2);
const flag = (f) => { const i = args.indexOf(f); if (i >= 0) args.splice(i, 1); return i >= 0; };
const layout = flag('--scenes') ? 'scenes' : 'song';
const fullBackup = flag('--full-backup');
const zip = flag('--zip');
const [src, outArg] = args;
if (!src) { console.error('usage: ep2midi.mjs <project.ppak> [out.mid] [--scenes] [--full-backup] [--zip]'); process.exit(1); }
const json = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const index = soundIndex(json('../data/epgm-manifest.json'), json('../data/epgm-drums.json'));
const b = readFileSync(src);
const proj = await readProject(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
const name = basename(src).replace(/\.ppak$/i, '');
const r = projectToMidi(proj, { layout, fullBackup, index, name });
const out = outArg ?? `${name}.mid`;
writeFileSync(out, r.smf);
console.log(`${out}: ${r.tracks.length} tracks, ${r.bars} bars, scenes ${r.order.join(' ')}`);
for (const t of r.tracks) console.log(`  ch ${String(t.ch).padStart(2)}  ${t.name}  (${t.events.length} notes)`);
for (const w of r.warnings) console.log(`warning: ${w}`);
if (zip) {
  const z = out.replace(/\.midi?$/i, '') + '.zip';
  writeFileSync(z, new Uint8Array(await (await samplesZip(proj, r, name)).arrayBuffer()));
  console.log(`${z}: MIDI, samples and track list`);
}
