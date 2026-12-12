// EP_GM full backup for the EP-40 (see js/epgm-backup.js for what it holds).
//
//   node teenage-engineering/ep/tools/make_epgm_backup.mjs [out.pak] [songs folder]     (from the repo root)
//   node teenage-engineering/ep/tools/make_epgm_backup.mjs [out.pak] --ppak a.ppak[::Name] [--ppak b.ppak[::Name] ...]
//
// With --ppak: those EP projects (pads on EP_GM sounds, as MIDI2EP writes them) become P01 onwards,
// moved onto the backup's slots, and the other projects are empty (Ian, 5 Dec 2026).
//
// Projects P01-P09 are the songs folder's first nine MIDI files (by name), or starter layouts
// without one. The backup delivered to Ian uses GIO-1's nine songs (CircuitGM-testdata/midi/GIO/
// on his Mac; private: keep them out of the repo and off the site). Prints each project and
// writes its pad maps next to the backup as a PDF.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { templateFromData } from '../js/rhythm2ep.js';
import { buildBackup } from '../js/epgm-backup.js';
import { padMapPdf, mapFromReport } from '../js/padmap-pdf.js';

const args = process.argv.slice(2);
const ppaks = [];
for (let i; (i = args.indexOf('--ppak')) >= 0;) ppaks.push(args.splice(i, 2)[1]);
const out = args[0] ?? 'EP_GM full backup EP-40.pak';
const dir = args[1];
const json = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const gm = json('../data/epgm-manifest.json'), drums = json('../data/epgm-drums.json');
const template = templateFromData(json('../data/ep40-template.json'));
const loadFile = async (f) => new Uint8Array(readFileSync(new URL(`../pack/EP_GM/${f}`, import.meta.url)));
const songs = !dir ? [] : readdirSync(dir).filter((f) => /\.midi?$/i.test(f)).sort().slice(0, 9)
  .map((file) => ({ file, bytes: readFileSync(join(dir, file)) }));

const given = ppaks.map((arg) => {
  const [f, label] = arg.split('::');
  return { name: label ?? f.split('/').pop().replace(/\.ppak$/i, '').replace(/_/g, ' '), bytes: new Uint8Array(readFileSync(f)) };
});
const { blob, projects, soundBytes } = await buildBackup({ gm, drums, template, loadFile, songs, projects: given });
writeFileSync(out, new Uint8Array(await blob.arrayBuffer()));
projects.forEach(({ name, report: r, moved }, n) => {
  if (moved) { console.log(`P${String(n + 1).padStart(2, '0')} ${name}: ${Math.round(r.tempo)} BPM, ${moved.map((m) => `${m.pad} ${m.from}->${m.to}`).join(', ')}`); return; }
  for (const w of r.warnings) console.log(`  ${name}: ${w}`);
  console.log(`P${String(n + 1).padStart(2, '0')} ${name}: ${Math.round(r.tempo)} BPM, ${r.scenes} scenes, ${r.notes} notes, ${r.pads.length} pads, slots ${[...new Set(r.pads.map((x) => x.slot))].sort((a, b) => a - b).join(' ') || 'none'}`);
});
const pdf = out.replace(/\.pak$/i, '') + ' pad maps.pdf';
writeFileSync(pdf, padMapPdf(projects.map(({ name, report }, n) => mapFromReport(report, {
  title: `P${String(n + 1).padStart(2, '0')} ${name}`, subtitle: `EP_GM full backup, EP-40 · ${Math.round(report.tempo)} BPM`,
  second: (p) => `slot ${String(p.slot).padStart(3, '0')}${p.trackName ? ` · ${p.trackName.replace(/ \(ch \d+\)/, '')}` : ''}`,
}))));
console.log(`${out}: 256 sounds (${(soundBytes / 1e6).toFixed(1)} MB of WAVs), ${projects.length} projects; ${pdf}`);
