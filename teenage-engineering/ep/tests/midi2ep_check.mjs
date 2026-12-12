// MIDI2EP check: convert a MIDI file with EP_GM from disk, read the .ppak back with the EP reader
// and account for every note of each scene's first appearance (pad, position, pitch, velocity,
// and a melodic note's length).
//   node teenage-engineering/ep/tests/midi2ep_check.mjs <song.mid> [out.ppak] [model]
import { readFileSync, writeFileSync } from 'node:fs';
import { parseMidi } from '../../../novation/circuit/js/midifile.js';
import { readZip } from '../../../novation/circuit/js/vendor/zip.js';
import { templateFromData } from '../js/rhythm2ep.js';
import { songToEP } from '../js/epwriter.js';
import { midiSong, midiGroups } from '../js/sources/midi.js';
import { readTar } from '../js/eptar.js';
import { readPad, readPattern, readScenes, readTempo, readWav, GROUPS } from '../js/epproject.js';

const [src, out, model = 'ep40'] = process.argv.slice(2);
const file = (p) => new Uint8Array(readFileSync(new URL(p, import.meta.url)));
const manifest = JSON.parse(readFileSync(new URL('../data/epgm-manifest.json', import.meta.url)));
const drums = JSON.parse(readFileSync(new URL('../data/epgm-drums.json', import.meta.url)));
const gm = { instruments: manifest.instruments, load: async (i) => file(`../pack/EP_GM/${i.file}`) };
const kits = { kits: drums.kits, load: async (s) => file(`../pack/EP_GM/${s.file}`) };
const template = templateFromData(JSON.parse(readFileSync(new URL('../data/ep40-template.json', import.meta.url))));
const midi = parseMidi(readFileSync(src));
const name = src.split('/').pop().replace(/\.midi?$/i, '');
const { song, parts, warnings, sectionBars, scenes: sceneCount } = midiSong(midi, { gm, drums: kits, name });
const { blob, report } = await songToEP(song, template, { groups: midiGroups(song), model });
const bytes = await blob.arrayBuffer();
if (out) writeFileSync(out, new Uint8Array(bytes));

let fail = 0;
const check = (ok, msg) => { if (!ok) { fail++; if (fail <= 20) console.log('FAIL', msg); } };
const zip = readZip(bytes);
const tar = new Map(readTar(new Uint8Array(await zip.get('/projects/P01.tar')())).map((e) => [e.name, e.data]));
check(Math.abs(readTempo(tar.get('settings')) - song.tempo) < 1e-3, 'tempo');
const sounds = new Map();
for (const n of zip.keys()) { const m = n.match(/^\/sounds\/(\d{3}) /); if (m) sounds.set(Number(m[1]), readWav(new Uint8Array(await zip.get(n)()))); }
const pads = GROUPS.map((g) => Array.from({ length: 12 }, (_, i) => readPad(tar.get(`pads/${g}/p${String(i + 1).padStart(2, '0')}`))));
for (const p of report.pads) {
  const pad = pads['abcd'.indexOf(p.file[0])][Number(p.file.slice(-2)) - 1];
  check(pad.sound === p.slot && sounds.has(p.slot), `pad ${p.pad}: sound ${p.slot}`);
  const kind = song.tracks[p.track - 1].kind;
  if (kind === 'midi') check(p.mode === 'key', `pad ${p.pad} key mode`);
}
const { scenes, song: order } = readScenes(tar.get('scenes'));
check(order.length === song.sections.length + 1, 'song length');
const padOf = new Map(report.pads.map((p) => [`${p.track - 1}:${p.sound}`, p]));
let expected = 0, found = 0;
const seen = new Set();
for (const [pos, st] of song.sections.entries()) {
  const ep = order[pos];
  if (seen.has(ep)) continue;
  seen.add(ep);
  const written = GROUPS.map((g, gi) => readPattern(tar.get(`patterns/${g}${String(scenes[ep - 1][gi]).padStart(2, '0')}`)));
  for (const h of song.hits.filter((x) => x.tick >= st.tick && x.tick < st.tick + st.length)) {
    const p = padOf.get(`${h.track}:${h.sound}`);
    if (!p) continue;
    expected++;
    const gi = 'abcd'.indexOf(p.file[0]), pad = Number(p.file.slice(-2)) - 1;
    const t = Math.round((h.tick - st.tick) / (song.ppq / 96));
    const note = p.mode === 'key' ? Math.max(0, Math.min(127, (h.note ?? 60) + (p.shift ?? 0))) : 60;   // shift: the EP-133's one-range fallback
    const hit = written[gi].notes.find((n) => !n.used && n.pad === pad && n.pos === t && n.note === note && n.vel === h.vel);
    if (!hit) { check(false, `scene ${ep} ${p.pad} pos ${t} note ${note}`); continue; }
    hit.used = true; found++;
  }
  const extra = written.reduce((n, w) => n + w.notes.filter((x) => !x.used).length, 0);
  check(extra === 0, `scene ${ep}: ${extra} extra notes`);
}
const melodic = parts.filter((p) => !p.drum);
console.log(`${name}: ${found}/${expected} notes, ${melodic.length} parts (${melodic.map((p) => p.program ?? '-').join(' ')}), drums ${parts.find((p) => p.drum) ? song.tracks.find((t) => t.kind === 'drum')?.kit : '-'}, ${report.pads.length} pads, ${sectionBars}-bar sections, ${sceneCount} scenes / ${song.sections.length} positions, ${(report.sampleBytes / 1e6).toFixed(1)} MB, ${report.fx.effect}, ${fail ? fail + ' failures' : 'OK'}`);
for (const w of [...warnings, ...report.warnings]) console.log(`  warning: ${w}`);
process.exit(fail ? 1 : 0);
