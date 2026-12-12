// Convert Maschine projects to MIDI and read the MIDI back:
//   node tests/maschine2midi.mjs <out-dir> <file.mxprj> ...
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { readMxprj } from '../js/mxprj.js';
import { projectToMidi } from '../js/maschine2midi.js';
import { parseMidi } from '../../../novation/circuit/js/midifile.js';

const [outDir, ...files] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
let bad = 0;
for (const f of files) {
  const proj = readMxprj(readFileSync(f));
  const r = projectToMidi(proj, { layout: process.env.LAYOUT });
  const name = basename(f).replace(/\.mxprj$/i, '');
  if (!r.tracks.length) { console.log(`${name}: no notes`); continue; }
  writeFileSync(join(outDir, `${name}.mid`), r.smf);
  const back = parseMidi(r.smf.buffer.slice(r.smf.byteOffset, r.smf.byteOffset + r.smf.byteLength));
  const wrote = r.tracks.reduce((n, t) => n + t.events.length, 0);
  const read = back.sources.reduce((n, t) => n + t.notes.length, 0);
  if (wrote !== read) bad++;
  console.log(`${name}: ${r.order.length} scenes, ${Math.round(r.beats / 4)} bars, ${r.tracks.length} tracks, ${wrote} notes written, ${read} read back${wrote !== read ? '  MISMATCH' : ''}`);
  for (const t of r.tracks) console.log(`   ch ${String(t.ch).padStart(2)} ${t.name}: ` + (t.kind === 'drums' ? t.sounds.map((s) => `${s.name}=${s.drum ?? 'own'}`).join(', ') : `${t.events.length} notes`));
  for (const w of r.warnings) console.log('   ! ' + w);
}
process.exit(bad ? 1 : 0);
