// Move2Maschine: build a Maschine+ project from a Move Set (.ablbundle) and check it.
// usage: node mv2ms_build.mjs <set.ablbundle> [out-dir] [--own]   (--own: the Set's own samples for every track)
// Writes <out-dir>/<name>/Projects/<name>.mxprj plus its samples, ready to zip for the Maschine+.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, basename } from 'node:path';
import { readSet, analyse, buildProject, samplesUsed, soundsUsed, audioInfo, sampleBytes, pcmSample, GROUPS } from '../js/mv2ms-core.js';
import { withKits } from '../js/m2ms-core.js';
import { readMxprj } from '../js/mxprj.js';

const D = new URL('../data/', import.meta.url);
const own = process.argv.includes('--own');
const [file, outDir, prefix = 'M2M '] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const buf = readFileSync(file);
const set = await readSet(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length), basename(file));
const template = new Uint8Array(readFileSync(new URL('c2m-template.mxprj', D)));
const plan = JSON.parse(readFileSync(new URL('c2m-plan.json', D), 'utf8'));
const zones = withKits(JSON.parse(readFileSync(new URL('mgm-zones.json', D), 'utf8')), JSON.parse(readFileSync(new URL('mgm-kits.json', D), 'utf8')));
const info = (uri) => audioInfo(sampleBytes(set, uri));
const an = analyse(set);
const name = `${prefix}${an.name}`.slice(0, 60);
const sounds = own ? an.tracks.map((t) => (t.own ? 'own' : undefined)) : [];
const r = buildProject(template, plan, an, info, { name, zones, sounds });
let fail = 0;
console.log(`${an.name}: ${an.tempo} BPM, ${an.sceneCount} scenes`);
for (const [g, grp] of r.groups.entries()) {
  const t = grp.track;
  if (!grp.zones) { console.log(`  ${GROUPS[g]} ${t.label} (${t.kind}, ${t.title}): nothing to play`); continue; }
  const z = grp.zones;
  if (z.length !== 16 || (!grp.gm && (z[0].lo !== 0 || z[15].hi !== 127 || z.some((x, i) => x.lo > x.hi || (i && x.lo !== z[i - 1].hi + 1))))) { console.log('  BAD zones', g); fail++; }
  const ps = grp.patterns.map((p, k) => p && `${k + 1}:${p.length / 3840}b/${p.notes.length}n`).filter(Boolean).join(' ');
  const bad = grp.patterns.some((p) => p && p.notes.some((n, i) => n[0] < 0 || n[0] >= p.length || n[0] + n[3] > p.length || (i && n[0] < p.notes[i - 1][0])));
  if (bad) { console.log('  BAD notes', g); fail++; }
  console.log(`  ${GROUPS[g]} ${t.label} (${t.kind}, ${t.title}) -> ${grp.gm ? 'MaschineGM ' : ''}${grp.sound} type ${grp.type}; aux ${grp.aux.map((a) => a.toFixed(2)).join('/')}; ${ps}`);
}
r.scenes.forEach((sc, s) => console.log(`  Scene ${s + 1}: ${sc.map((k, g) => `${GROUPS[g]}${k == null ? '-' : k + 1}`).join(' ')}`));
r.warnings.forEach((w) => console.log('  warning:', w));
console.log(`  needs MaschineGM: ${soundsUsed(r).join(', ') || '-'}; samples: ${samplesUsed(r).length}`);
// read the project back
const proj = readMxprj(r.bytes);
console.log(`  read back: ${proj.groups?.length ?? '?'} groups, tempo ${proj.tempo ?? '?'}, scenes ${proj.scenes?.length ?? '?'}`);
if (outDir) {
  const dir = join(outDir, r.name, 'Projects');
  mkdirSync(join(dir, `${r.name} Samples`), { recursive: true });
  writeFileSync(join(dir, `${r.name}.mxprj`), r.bytes);
  for (const s of samplesUsed(r)) writeFileSync(join(dir, `${r.name} Samples`, s.file), pcmSample(sampleBytes(set, s.uri), s.db));
}
process.exit(fail ? 1 : 0);
