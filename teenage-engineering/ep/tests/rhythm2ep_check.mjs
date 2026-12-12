// Rhythm2EP check: convert a Circuit Rhythm project, read the .ppak back with the EP reader,
// and account for every hit of each scene's first appearance (time, pad, pitch, velocity).
//   node teenage-engineering/ep/tests/rhythm2ep_check.mjs <pack>[@project] <ep40-template.ppak> [out.ppak]
import { readFileSync, writeFileSync } from 'node:fs';
import { loadPack } from '../../../novation/circuit/js/pack.js';
import { songOf, renderSong, sceneOrder, defaultOrderKind } from '../../../novation/circuit/js/song.js';
import { readZip } from '../../../novation/circuit/js/vendor/zip.js';
import { loadTemplate, rhythmToEP } from '../js/rhythm2ep.js';
import { readTar } from '../js/eptar.js';
import { readPad, readPattern, readScenes, readTempo, readWav, readGroupParam, readFx, GROUPS, GROUP_PARAM, FX } from '../js/epproject.js';

const [src, tpl, out] = process.argv.slice(2);
const [packPath, projArg] = src.split(/@(?=\d+$)/);
const ab = (p) => { const b = readFileSync(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const pack = await loadPack(ab(packPath), packPath);
const entry = projArg ? pack.projects[Number(projArg) - 1] : pack.projects.find((e) => !e.empty);
const { blob, report } = await rhythmToEP(pack, entry, await loadTemplate(ab(tpl)));
const bytes = await blob.arrayBuffer();
if (out) writeFileSync(out, new Uint8Array(bytes));

let fail = 0;
const check = (ok, msg) => { if (!ok) { fail++; console.log('FAIL', msg); } };
const zip = readZip(bytes);
const tar = new Map(readTar(new Uint8Array(await zip.get('/projects/P01.tar')())).map((e) => [e.name, e.data]));
const meta = JSON.parse(new TextDecoder().decode(await zip.get('/meta.json')()));
check(meta.device_sku === 'TE032AS006' && meta.pak_type === 'project', 'meta.json');
const song = songOf(pack, entry);
check(Math.abs(readTempo(tar.get('settings')) - song.tempo) < 1e-3, 'tempo');

// Every pad's sound is in the .ppak and is a readable WAV at least as long as the pad's trim.
const sounds = new Map();
for (const name of zip.keys()) {
  const m = name.match(/^\/sounds\/(\d{3}) /);
  if (m) sounds.set(Number(m[1]), readWav(new Uint8Array(await zip.get(name)())));
}
const pads = GROUPS.map((g) => Array.from({ length: 12 }, (_, i) => readPad(tar.get(`pads/${g}/p${String(i + 1).padStart(2, '0')}`))));
for (const [gi, row] of pads.entries()) for (const [i, p] of row.entries()) {
  if (!p.sound) continue;
  const w = sounds.get(p.sound);
  check(w && p.frames >= 1 && p.frames <= w.pcm.length / (2 * w.channels), `pad ${GROUPS[gi]}${i + 1} sound ${p.sound} trim`);
}

// Notes: rebuild the expected events from the render and compare with what was written.
const { scenes, song: order } = readScenes(tar.get('scenes'));
const r = renderSong(song, { order: sceneOrder(song, defaultOrderKind(song)), sceneMutes: entry.project?.muteRecall === 1 });
check(order.length === r.sceneStarts.length + 1, 'song length (plus the silent tail scene)');
{
  const tail = scenes[order[order.length - 1] - 1];
  check(GROUPS.every((g, gi) => readPattern(tar.get(`patterns/${g}${String(tail[gi]).padStart(2, '0')}`)).notes.length === 0), 'tail scene is silent');
}
const padOf = new Map(report.pads.map((p) => [`${p.track - 1}:${p.slot}`, p]));
const slotOfSample = new Map(report.pads.map((p) => [p.sample, p.slot]));
let expected = 0, found = 0;
const seen = new Set();
for (const [pos, st] of r.sceneStarts.entries()) {
  const epScene = order[pos];
  if (seen.has(epScene)) continue;
  seen.add(epScene);
  const written = GROUPS.map((g, gi) => readPattern(tar.get(`patterns/${g}${String(scenes[epScene - 1][gi]).padStart(2, '0')}`)));
  const want = r.hits.filter((h) => h.tick >= st.tick && h.tick < st.tick + st.length && pack.samples[h.sample]?.present);
  for (const h of want) {
    const p = padOf.get(`${h.track}:${slotOfSample.get(pack.samples[h.sample].name)}`);
    if (!p) continue;
    expected++;
    const gi = 'abcd'.indexOf(p.file[0]), pad = Number(p.file.slice(-2)) - 1;
    const t = Math.round((h.tick - st.tick) / 15);
    const note = p.mode === 'key' ? h.note : 60;
    const hit = written[gi].notes.find((n) => !n.used && n.pad === pad && n.pos === t && n.note === note && n.vel === h.vel);
    if (hit) { hit.used = true; found++; } else if (fail < 20) check(false, `scene ${epScene} ${p.pad} tick ${t} note ${note}`);
  }
  const extra = written.reduce((n, w) => n + w.notes.filter((x) => !x.used).length, 0);
  check(extra === 0, `scene ${epScene}: ${extra} extra notes`);
}
// The mix: master effect, each group's FX send, each pad's pan.
if (tar.get('fx_settings')) check(readFx(tar.get('fx_settings')) === FX[report.fx.effect], 'master effect');
for (const g of report.fx.groups) check(Math.abs(readGroupParam(tar.get('settings'), 'ABCD'.indexOf(g.group), GROUP_PARAM.fxSend) * 127 - g.send) < 0.51, `group ${g.group} FX send`);
for (const p of report.pads) check(pads['abcd'.indexOf(p.file[0])][Number(p.file.slice(-2)) - 1].pan === p.pan, `pad ${p.pad} pan`);
console.log(`${report.name}: ${found}/${expected} hits found, ${report.scenes} scenes, song ${order.join(' ')}, ${sounds.size} sounds, ${report.fx.effect}, ${fail ? fail + ' failures' : 'OK'}`);
process.exit(fail ? 1 : 0);
