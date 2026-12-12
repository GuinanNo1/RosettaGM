// Tracks2EP check: convert a Circuit Tracks project, read the .ppak back with the EP reader,
// and account for every hit of each scene's first appearance (time, pad, pitch, velocity, and a
// synth note's length). The synths are "rendered" as test tones (the real renders need a
// browser's OfflineAudioContext; teenage-engineering/ep/tests/ui_tracks2ep.cjs covers those).
//   node teenage-engineering/ep/tests/tracks2ep_check.mjs <pack.circuittrackspack>[@project] [template.ppak] [out.ppak]
import { readFileSync, writeFileSync } from 'node:fs';
import { loadPack } from '../../../novation/circuit/js/pack.js';
import { readZip } from '../../../novation/circuit/js/vendor/zip.js';
import { wavBytes, RATE } from '../../../novation/circuit/js/c2c/render.js';
import { loadTemplate, templateFromData } from '../js/rhythm2ep.js';
import { songToEP } from '../js/epwriter.js';
import { tracksSong, tracksGroups } from '../js/sources/tracks.js';
import { readTar } from '../js/eptar.js';
import { readPad, readPattern, readScenes, readTempo, readWav, GROUPS } from '../js/epproject.js';

const [src, tpl, out] = process.argv.slice(2);
const [packPath, projArg] = src.split(/@(?=\d+$)/);
const ab = (p) => { const b = readFileSync(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const pack = await loadPack(ab(packPath), packPath);
const entry = projArg ? pack.projects[Number(projArg) - 1] : pack.projects.find((e) => !e.empty);
const template = tpl ? await loadTemplate(ab(tpl)) : templateFromData(JSON.parse(readFileSync(new URL('../data/ep40-template.json', import.meta.url))));

// A test tone per render: its root's pitch, held for the job's hold plus a short tail.
const tone = async (jobs) => new Map(jobs.map((j) => {
  const n = Math.round((j.hold + 0.3) * RATE);
  const f = 440 * 2 ** ((j.note - 69) / 12);
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = 0.5 * Math.sin((2 * Math.PI * f * i) / RATE) * Math.min(1, (n - i) / (0.3 * RATE));
  return [j.id, wavBytes(x)];
}));
// EP_GM from disk, for MIDI 1 and 2.
const manifest = JSON.parse(readFileSync(new URL('../data/epgm-manifest.json', import.meta.url)));
const gm = { instruments: manifest.instruments, load: async (inst) => new Uint8Array(readFileSync(new URL(`../pack/EP_GM/${inst.file}`, import.meta.url))) };
const { song, plan } = await tracksSong(pack, entry, tone, { gm });
const { blob, report } = await songToEP(song, template, { groups: tracksGroups(song) });
const bytes = await blob.arrayBuffer();
if (out) writeFileSync(out, new Uint8Array(bytes));

let fail = 0;
const check = (ok, msg) => { if (!ok) { fail++; if (fail <= 25) console.log('FAIL', msg); } };
const zip = readZip(bytes);
const tar = new Map(readTar(new Uint8Array(await zip.get('/projects/P01.tar')())).map((e) => [e.name, e.data]));
check(Math.abs(readTempo(tar.get('settings')) - song.tempo) < 1e-3, 'tempo');
const sounds = new Map();
for (const name of zip.keys()) {
  const m = name.match(/^\/sounds\/(\d{3}) /);
  if (m) sounds.set(Number(m[1]), readWav(new Uint8Array(await zip.get(name)())));
}
const pads = GROUPS.map((g) => Array.from({ length: 12 }, (_, i) => readPad(tar.get(`pads/${g}/p${String(i + 1).padStart(2, '0')}`))));
for (const p of report.pads) {
  const pad = pads['abcd'.indexOf(p.file[0])][Number(p.file.slice(-2)) - 1];
  check(pad.sound === p.slot && sounds.has(p.slot), `pad ${p.pad}: sound ${p.slot}`);
  if (song.tracks[p.track - 1].kind !== 'drum') check(p.mode === 'key', `${song.tracks[p.track - 1].kind} pad ${p.pad} plays in key mode`);
  // EP_GM multisamples keep their regions and loops (EP-40), and the pad plays the whole sound.
  if (song.tracks[p.track - 1].kind === 'midi') {
    const w = sounds.get(p.slot);
    check(w.tnge?.['sample.mode'] === 'multi' && w.tnge.regions.length > 0, `pad ${p.pad}: multisample kept`);
    check(w.tnge?.regions.every((r) => r['sample.end'] <= w.pcm.length / 2 && (r['sound.loopstart'] < 0 || r['sound.loopend'] <= r['sample.end'])), `pad ${p.pad}: regions inside the sample`);
    check(pad.frames === w.pcm.length / 2, `pad ${p.pad}: plays ${pad.frames} of ${w.pcm.length / 2} frames`);
  }
}
// Synth 1 in group A, Synth 2 in B, drums in C and D.
for (const p of report.pads) {
  const kind = song.tracks[p.track - 1].kind;
  const g = p.pad[0];
  check(kind === 'synth' || kind === 'midi' ? g === 'AB'[(p.track - 1) % 2] : 'CD'.includes(g), `pad ${p.pad} (track ${p.track}, ${kind}) group`);
}

const { scenes, song: order } = readScenes(tar.get('scenes'));
check(order.length === song.sections.length + 1, 'song length (plus the silent tail scene)');
const padOf = new Map(report.pads.map((p) => [`${p.track - 1}:${p.sound}`, p]));
let expected = 0, found = 0, chords = 0;
const seen = new Set();
for (const [pos, st] of song.sections.entries()) {
  const epScene = order[pos];
  if (seen.has(epScene)) continue;
  seen.add(epScene);
  const written = GROUPS.map((g, gi) => readPattern(tar.get(`patterns/${g}${String(scenes[epScene - 1][gi]).padStart(2, '0')}`)));
  const want = song.hits.filter((h) => h.tick >= st.tick && h.tick < st.tick + st.length);
  const at = new Map();
  for (const h of want) {
    const p = padOf.get(`${h.track}:${h.sound}`);
    if (!p) continue;
    expected++;
    const gi = 'abcd'.indexOf(p.file[0]), pad = Number(p.file.slice(-2)) - 1;
    const t = Math.round((h.tick - st.tick) / 15);
    const note = p.mode === 'key' ? (h.note ?? 60) : 60;
    const k = `${gi}:${pad}:${t}`;
    at.set(k, (at.get(k) ?? 0) + 1);
    const hit = written[gi].notes.find((n) => !n.used && n.pad === pad && n.pos === t && n.note === note && n.vel === h.vel);
    if (!hit) { check(false, `scene ${epScene} ${p.pad} pos ${t} note ${note}`); continue; }
    hit.used = true; found++;
    // A synth note lasts its gate (or the render, if shorter).
    if (h.dur != null) check(hit.dur <= Math.round(h.dur / 15) + 1, `scene ${epScene} ${p.pad} pos ${t}: length ${hit.dur} > gate ${Math.round(h.dur / 15)}`);
  }
  chords += [...at.values()].filter((n) => n > 1).length;
  const extra = written.reduce((n, w) => n + w.notes.filter((x) => !x.used).length, 0);
  check(extra === 0, `scene ${epScene}: ${extra} extra notes`);
}
const midiNotes = song.hits.filter((h) => song.tracks[h.track].kind === 'midi').length;
console.log(`${report.name}: ${plan.jobs.filter((j) => j.looped).length}/${plan.jobs.filter((j) => j.loop).length} renders looped, ${found}/${expected} hits found (MIDI ${midiNotes}, ${plan.midi.map((m) => m.program ?? '-').join('/')}), ${chords} chords, ${plan.jobs.length} renders, ${report.pads.length} pads, ${report.scenes} scenes, song ${order.join(' ')}, ${(report.sampleBytes / 1e6).toFixed(1)} MB, ${report.fx.effect}, ${fail ? fail + ' failures' : 'OK'}`);
for (const w of [...plan.warnings, ...report.warnings]) console.log(`  warning: ${w}`);
process.exit(fail ? 1 : 0);
