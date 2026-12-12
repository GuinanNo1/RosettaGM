// EP2Move check: converts EP project backups (.ppak) into Move Sets and checks them.
// usage (from the repo root): node ableton/move/tests/ep2move_check.mjs outdir file.ppak [more.ppak ...]
import fs from 'fs'; import path from 'path'; import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const M2M = require('../js/m2m-core.js');
const { convert, soundIndex, songMap } = await import('../js/ep2move.js');
const ROOT = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const [OUT, ...files] = process.argv.slice(2);
if (!OUT || !files.length) { console.error('usage: node ableton/move/tests/ep2move_check.mjs outdir file.ppak ...'); process.exit(2); }
fs.mkdirSync(OUT, { recursive: true });
const man = JSON.parse(fs.readFileSync(ROOT + '/data/movegm-manifest.json'));
const fx = M2M.jparse(fs.readFileSync(ROOT + '/data/move-fx-templates.json', 'utf8'));
const lib = { manifest: man, fx, loadPreset: M2M.loadPresetFrom(async (rel) => new Uint8Array(fs.readFileSync(path.join(ROOT, 'pack/MoveGM', rel)))) };
const EPD = ROOT + '/../../teenage-engineering/ep/data/';
const index = soundIndex(JSON.parse(fs.readFileSync(EPD + 'epgm-manifest.json')), JSON.parse(fs.readFileSync(EPD + 'epgm-drums.json')));
let bad = 0;
for (const file of files) {
  const b = fs.readFileSync(file);
  const name = path.basename(file).replace(/\.ppak$/i, '');
  const { plan, sets } = await convert(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), lib, { index, samplePrefix: name.slice(0, 16), gmSounds: process.env.GM !== '0', reverb: process.env.REVERB, maxSlow: process.env.MAXSLOW ? +process.env.MAXSLOW : undefined, maxBars: process.env.MAXBARS ? +process.env.MAXBARS : undefined });
  console.log(`\n== ${name}: tempo ${plan.tempo}, ${sets.length} Set(s), EP song ${plan.order.join(' ')}`);
  for (const t of plan.tracks) console.log(`  track ${t.index + 1} ${t.kind.padEnd(10)} ${t.name}  [${t.pads.map((x) => `${x.pad.replace(/ /g, '')}${x.hit ? '' : '~'}${x.movePads ? '>' + x.movePads.join('/') : ''}`).join(' ')}]`);
  for (const w of plan.warnings) console.log('  ! ' + w);
  console.log(`  slow ${plan.slow}; song: ` + songMap(plan).map((s) => `${s.set + 1}.${s.slot + 1}${s.times > 1 ? 'x' + s.times : ''}`).join(' '));
  sets.forEach((s, i) => {
    const fn = `${name} EP2Move${sets.length > 1 ? ` (${i + 1} of ${sets.length})` : ''}.ablbundle`;
    fs.writeFileSync(path.join(OUT, fn), s.zip);
    // checks: clip lengths, same-pitch overlaps, note ranges, sample refs
    for (const tr of s.set.tracks) for (const cs of tr.clipSlots) {
      const c = cs.clip; if (!c) continue;
      if (+c.region.end > 64) { bad++; console.log('  X clip longer than 64 beats'); }
      const by = {}; for (const n of c.notes) (by[n.noteNumber] ??= []).push(n);
      for (const ns of Object.values(by)) { ns.sort((a, b) => a.startTime - b.startTime); for (let k = 1; k < ns.length; k++) if (+ns[k - 1].startTime + +ns[k - 1].duration > +ns[k].startTime + 1e-9) { bad++; console.log('  X overlap', tr.name, ns[k].noteNumber); } }
      if (c.notes.some((n) => +n.startTime >= +c.region.end || +n.startTime + +n.duration > +c.region.end + 1e-6)) { bad++; console.log('  X note past clip end', tr.name); }
    }
    for (const w of s.warnings) { bad++; console.log('  X ' + w); }
    console.log(`  Set ${i + 1}: ${s.scenes.join(', ')}; ${(s.sampleBytes / 1e6).toFixed(1)} MB -> ${fn}`);
  });
}
if (bad) { console.log(`\n${bad} problems`); process.exit(1); }
console.log('\nOK');
