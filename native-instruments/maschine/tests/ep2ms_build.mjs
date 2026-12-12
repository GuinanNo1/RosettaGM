// EP2Maschine: convert an EP project backup (.ppak) and check it.
// usage: node native-instruments/maschine/tests/ep2ms_build.mjs <file.ppak> [out-dir] [--own] [--full] [--name=<project name>]
//   --own: EP_GM sounds play the EP's own samples instead of MaschineGM's; --full: the EP has the EP_GM full backup.
// Writes <out-dir>/<name>/Projects/<name>.mxprj plus its samples, ready to zip for the Maschine+.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, basename } from 'node:path';
import { readProject, soundIndex, analyse, buildProject, soundsUsed, GROUPS } from '../js/ep2ms-core.js';
import { withKits } from '../js/m2ms-core.js';
import { readMxprj } from '../js/mxprj.js';

const D = new URL('../data/', import.meta.url);
const E = new URL('../../../teenage-engineering/ep/data/', import.meta.url);
const flags = process.argv.filter((a) => a.startsWith('--'));
const [file, outDir] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const buf = readFileSync(file);
const proj = await readProject(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));
const template = new Uint8Array(readFileSync(new URL('c2m-template.mxprj', D)));
const plan = JSON.parse(readFileSync(new URL('c2m-plan.json', D), 'utf8'));
const zones = withKits(JSON.parse(readFileSync(new URL('mgm-zones.json', D), 'utf8')), JSON.parse(readFileSync(new URL('mgm-kits.json', D), 'utf8')));
const index = soundIndex(JSON.parse(readFileSync(new URL('epgm-manifest.json', E), 'utf8')), JSON.parse(readFileSync(new URL('epgm-drums.json', E), 'utf8')));
const name = flags.find((f) => f.startsWith('--name='))?.slice(7) ?? ('E2M ' + basename(file).replace(/\.ppak$/i, '').replace(/^EP-\d+_[A-Z0-9]+_/, '')).slice(0, 40).trim();
const an = analyse(proj, { index, zones, gmSounds: !flags.includes('--own'), fullBackup: flags.includes('--full') });
const r = buildProject(template, plan, an, { name });
let fail = 0;
console.log(`${name}: ${proj.model}, ${r.tempo.toFixed(1)} BPM, song ${an.order.join(' ')}, ${r.bars} bars, ${r.bytes.length} bytes`);
r.groups.forEach((grp, G) => {
  if (!grp) { console.log(`  ${GROUPS[G]} (empty)`); return; }
  const z = grp.zones;
  if (z.length !== 16 || z[0].lo !== 0 || z[15].hi !== 127 || z.some((x, i) => x.lo > x.hi || (i && x.lo !== z[i - 1].hi + 1))) { console.log('  BAD zones', G, z.map((x) => `${x.lo}-${x.hi}`).join(' ')); fail++; }
  const pats = grp.patterns.map((p, k) => p && `${k + 1}:${p.name} ${p.length / 3840}b ${p.notes.length}n`).filter(Boolean);
  // every note lands on a zone
  for (const p of grp.patterns.filter(Boolean)) for (const n of p.notes) if (!z.some((x) => n[1] >= x.lo && n[1] <= x.hi)) { console.log('  note off zones', n); fail++; }
  console.log(`  ${GROUPS[G]} ${grp.label} -> "${grp.sound}" (${grp.how}, type ${grp.type}) roots ${[...new Set(z.map((x) => x.root))].join(',')}; aux ${grp.aux.map((a) => a.toFixed(2)).join('/')}; ${pats.join(', ')}`);
});
r.scenes.forEach((sc, s) => sc.some((k) => k != null) && console.log(`  Scene ${s + 1}: ${sc.map((k, g) => `${GROUPS[g]}${k == null ? '-' : k + 1}`).join(' ')}`));
console.log(`  samples ${r.files.size}; MaschineGM sounds: ${soundsUsed(r).join(', ') || 'none'}`);
r.warnings.forEach((w) => console.log('  warning:', w));
// read it back
try {
  const back = readMxprj(r.bytes);
  console.log(`  read back: ${back.groups?.length ?? '?'} groups`);
} catch (e) { console.log('  READ BACK FAILED', e.message); fail++; }
if (outDir) {
  const dir = join(outDir, name, 'Projects');
  mkdirSync(join(dir, `${name} Samples`), { recursive: true });
  writeFileSync(join(dir, `${name}.mxprj`), r.bytes);
  for (const [f, d] of r.files) writeFileSync(join(dir, `${name} Samples`, f), d);
}
process.exit(fail ? 1 : 0);
