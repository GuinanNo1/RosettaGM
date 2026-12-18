// Circuit2Circuit 0.8: the project grid's cell mutes (cellMutes "<scene>|<track>") flip that
// track's mute bit in that scene, in the plan and in the written project, and switch Mute
// Recall on; with none, the masks and Mute Recall are the source project's.
// Run from novation/circuit/: node tests/c2c_cellmutes.mjs <tracks pack[@n]> <rhythm pack[@n]>
import { readFileSync } from 'node:fs';
import { loadPack } from '../js/pack.js';
import { projectChoices } from '../js/packsong.js';
import { openPack, buildLayoutProject } from '../js/m2r/build.js';
import { loadBaseFromBuffers } from '../js/build.js';
import { planTracksToRhythm } from '../js/c2c/plan.js';
import { planRhythmToTracks, buildRhythmToTracks } from '../js/c2c/r2t.js';
import { readProject } from '../js/pack.js';

const ab = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
const [tArg, rArg] = process.argv.slice(2);
if (!tArg || !rArg) { console.error('usage: node tests/c2c_cellmutes.mjs <tracks pack[@n]> <rhythm pack[@n]>'); process.exit(2); }
let fails = 0;
const ok = (c, m) => { console.log(`${c ? '  ok  ' : '  FAIL'} ${m}`); if (!c) fails++; };
async function open(arg) {
  const [file, n] = arg.split('@');
  const pack = await loadPack(ab(readFileSync(file)), file);
  const slot = n != null ? Number(n) - 1 : projectChoices(pack)[0].slot;
  return { pack, entry: pack.projects[slot], slot };
}
// A scene in play and a track with notes in it.
function pick(plan, has) {
  for (let s = 0; s < plan.scenes.length; s++) {
    if (!plan.scenes[s].used) continue;
    for (let t = 0; t < 8; t++) if (has(t) && !((plan.scenes[s].mask >> t) & 1)) return [s, t];
  }
  return null;
}

// Tracks -> Rhythm
{
  const { pack, entry, slot } = await open(tArg);
  console.log(`Tracks -> Rhythm: ${tArg} project ${slot + 1}`);
  const inst = await openPack(ab(readFileSync('rhythmgm/RhythmInstGM.circuitrhythmpack')));
  const meta = JSON.parse(readFileSync('rhythmgm/rhythmdrumgm_samples.json', 'utf8'));
  const opts = { instNames: inst.index.samples.map((s) => s.name), kit: meta.samples.slice(16, 32) };
  const before = planTracksToRhythm(pack, entry, opts).plan;
  const at = pick(before, (t) => before.active[t]);
  ok(at, 'a scene and track to mute');
  if (at) {
    const [s, t] = at;
    const after = planTracksToRhythm(pack, entry, { ...opts, cellMutes: new Set([`${s}|${t}`]) }).plan;
    ok(((after.scenes[s].mask >> t) & 1) === 1, `scene ${s + 1} track ${t + 1} muted in the plan`);
    ok(after.scenes.every((sc, i) => i === s || sc.mask === before.scenes[i].mask) && (after.scenes[s].mask & ~(1 << t)) === before.scenes[s].mask, 'other bits unchanged');
    ok(after.muteRecall === 1 && before.muteRecall === (entry.project.muteRecall ? 1 : 0), `Mute Recall on (source ${before.muteRecall})`);
    const tpl = ab(readFileSync('data/RhythmEmpty.ncs'));
    const d = buildLayoutProject(after, tpl, { title: 'T' }).bytes;
    ok(d[0x38 + s * 40 + 41] === after.scenes[s].mask, 'mask written to the Rhythm project');
    const back = planTracksToRhythm(pack, entry, { ...opts, cellMutes: new Set([`${s}|${t}`, `${s}|${t}`]) }).plan;
    ok(back.scenes[s].mask === after.scenes[s].mask, 'one key per cell');
  }
}

// Rhythm -> Tracks
{
  const { pack, entry, slot } = await open(rArg);
  console.log(`Rhythm -> Tracks: ${rArg} project ${slot + 1}`);
  const base = await loadBaseFromBuffers(ab(readFileSync('tracksgm/TracksGM_v2.circuittrackspack')), ab(readFileSync('data/Empty.ncs')));
  const before = planRhythmToTracks(pack, entry, {});
  const at = pick(before.plan, (t) => !!before.plan.tracks[t]);
  ok(at, 'a scene and track to mute');
  if (at) {
    const [s, k] = at;
    const cellMutes = new Set([`${s}|${k}`]);
    const after = planRhythmToTracks(pack, entry, { routing: before.routing, cellMutes });
    ok(((after.plan.scenes[s].mask >> k) & 1) === 1, `scene ${s + 1} track ${k + 1} muted in the plan`);
    ok(after.plan.muteRecall === 1, 'Mute Recall on');
    const out = await buildRhythmToTracks(pack, entry, base, { routing: before.routing, cellMutes });
    const tp = await loadPack(await out.blob.arrayBuffer(), 'out.circuittrackspack');
    const proj = tp.projects.find((p) => p?.project)?.project;
    const sc = proj?.scenes?.[s];
    ok(sc && ((sc.mask ?? sc.muteMask ?? 0) >> k) & 1, `pack's scene ${s + 1} mutes track ${k + 1} (read back)`);
    ok(proj?.muteRecall === 1, 'pack has Mute Recall on');
  }
}
console.log(fails ? `${fails} FAILED` : 'all ok');
process.exit(fails ? 1 : 0);
