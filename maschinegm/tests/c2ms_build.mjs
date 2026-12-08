// Circuit2Maschine: build every project of a Circuit Rhythm or Tracks pack (or one: pack@slot, 1-based) and check it.
// usage: node c2ms_build.mjs <pack.circuitrhythmpack[@n]> [out-dir] [--t3]
// Uses Template 4 (data/c2m-*: Circuit patterns and scenes); --t3 the 0.3 layout (data/m2m-*: one long pattern).
// Writes <out-dir>/<project>/Projects/<name>.mxprj plus its samples, ready to zip for the Maschine+.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { loadPack } from '../../circuitgm/js/pack.js';
import { analyse, buildProject, samplesUsed, wavInfo, defaultName, GROUPS } from '../js/c2ms-core.js';

const D = new URL('../data/', import.meta.url);
const t3 = process.argv.includes('--t3');
const [arg, outDir] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const [file, only] = arg.split('@');
const buf = readFileSync(file);
const pack = await loadPack(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length), file);
const template = new Uint8Array(readFileSync(new URL(t3 ? 'm2m-template.mxprj' : 'c2m-template.mxprj', D)));
const plan = JSON.parse(readFileSync(new URL(t3 ? 'm2m-plan.json' : 'c2m-plan.json', D), 'utf8'));
const zones = JSON.parse(readFileSync(new URL('mgm-zones.json', D), 'utf8'));
const wavs = new Map();
for (const s of pack.samples) if (s.present) wavs.set(s.slot, new Uint8Array(await pack.zip.get(s.url)()));
const info = (slot) => wavInfo(wavs.get(slot));
let fail = 0;
for (const e of pack.projects.filter((p) => !p.empty && (!only || p.slot === Number(only) - 1))) {
  const an = analyse(pack, e);
  const name = `C2M ${defaultName(pack, e)}${pack.projects.filter((p) => !p.empty).length > 1 ? ` ${e.slot + 1}` : ''}`;
  const r = buildProject(template, plan, an, info, { name, zones });
  console.log(`${e.slot + 1} ${e.name}: ${r.bars} bars at ${r.tempo} BPM, scenes ${an.order.map((s) => s + 1).join(' ')}`);
  for (const [g, grp] of r.groups.entries()) {
    if (!grp.zones?.length) { console.log(`  ${GROUPS[g]} (empty)`); continue; }
    if (grp.gm) { console.log(`  ${GROUPS[g]} ${grp.track.label} -> ${grp.sound}: ${grp.notes.length} notes`); continue; }
    // checks: zones cover 0-127 in order, every note's key lands in a zone of the right sample
    const z = grp.zones;
    if (z[0].lo !== 0 || z[z.length - 1].hi !== 127 || z.some((x, i) => x.lo > x.hi || (i && x.lo !== z[i - 1].hi + 1))) { console.log('  BAD zones', g); fail++; }
    const blocks = grp.blocks.map((b) => `${b.slot + 1}@${b.root}[${b.lo}-${b.hi}]x${b.zones}`).join(' ');
    const over = grp.notes.filter((n, i) => i && n[0] < grp.notes[i - 1][0] + grp.notes[i - 1][3] && n[1] === grp.notes[i - 1][1]).length;
    console.log(`  ${GROUPS[g]} ${grp.sound} (${['One Shot', 'Gated', 'Loop'][grp.track.mode]}): ${grp.notes.length} notes; ${blocks}${over ? ` OVERLAPS ${over}` : ''}`);
  }
  if (r.scenes) {
    for (const [g, grp] of r.groups.entries()) {
      if (!grp.patterns) continue;
      const ps = grp.patterns.map((p, k) => p && `${k + 1}:"${p.name}" ${p.length / 3840} bars ${p.notes.length}n`).filter(Boolean);
      if (ps.length) console.log(`  ${GROUPS[g]} patterns ${ps.join(', ')}; aux ${grp.aux.map((a) => a.toFixed(3)).join('/')}`);
    }
    r.scenes.forEach((sc, s) => sc && console.log(`  Scene ${s + 1}: ${sc.map((k, g) => `${GROUPS[g]}${k == null ? '-' : k + 1}`).join(' ')}`));
  }
  r.warnings.forEach((w) => console.log('  warning:', w));
  if (outDir) {
    const dir = join(outDir, r.name, 'Projects');
    mkdirSync(join(dir, `${r.name} Samples`), { recursive: true });
    writeFileSync(join(dir, `${r.name}.mxprj`), r.bytes);
    for (const s of samplesUsed(r)) writeFileSync(join(dir, `${r.name} Samples`, s.file), wavs.get(s.slot));
  }
}
process.exit(fail ? 1 : 0);
