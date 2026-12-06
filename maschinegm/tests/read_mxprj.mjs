// Print what mxprj.js reads from Maschine projects: node tests/read_mxprj.mjs <file.mxprj> ...
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { readMxprj } from '../js/mxprj.js';

const verbose = process.argv.includes('-v');
for (const f of process.argv.slice(2).filter((a) => a !== '-v')) {
  const p = readMxprj(readFileSync(f));
  const notes = p.groups.reduce((n, g) => n + g.patterns.reduce((m, t) => m + t.notes.length, 0), 0);
  console.log(`${basename(f)}: Maschine ${p.maschineVersion}, "${p.name}", ${p.tempo} BPM, ${p.groups.length} groups, ` +
    `${p.groups.reduce((n, g) => n + g.patterns.length, 0)} patterns, ${notes} notes ${p.warnings.join(' ')}`);
  if (!verbose) continue;
  for (const g of p.groups) {
    console.log(`  Group "${g.name}"`);
    for (const s of g.sounds) if (s.name || s.samples.length || s.plugin)
      console.log(`    ${s.slot + 1} ${s.name}${s.plugin ? ' [' + s.plugin + ']' : ''} ${s.samples.length} samples ${s.samples[0] ?? ''}`);
    for (const t of g.patterns) {
      const by = {};
      for (const n of t.notes) by[n.slot + 1] = (by[n.slot + 1] ?? 0) + 1;
      console.log(`    Pattern "${t.name}" ${t.length} ticks: ${t.notes.length} notes ${JSON.stringify(by)}`);
    }
  }
}
