// Hardware test 2: a made-up General MIDI song and the Tracker project MIDI2Tracker makes of it.
//   node polyend/tracker/tests/make_hw_test2.mjs OUTDIR     -> OUTDIR/RGM Test 2.mid, OUTDIR/Projects/RGM Test 2/
// What to listen for is in polyend/tracker/docs/tracker-hw-test-2.md. Part of RosettaGM (MPL-2.0).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import * as M from '../js/m2tr-core.js';
import { parseMidi, inMainMeter } from '../../../novation/circuit/js/midifile.js';

const out = process.argv[2], root = new URL('../../../', import.meta.url).pathname, PPQ = 96, BAR = 384;
const str = (s) => [...s].map((c) => c.charCodeAt(0)), be = (v, n) => Array.from({ length: n }, (_, i) => (v >> (8 * (n - 1 - i))) & 255);
const vlq = (v) => { const o = [v & 127]; while ((v >>= 7)) o.unshift((v & 127) | 128); return o; };
const rank = (m) => ({ 0x80: 0, 0x90: 2 }[m[0] & 0xf0] ?? 1);        // note offs, settings, note ons
function track(events) {
  let at = 0;
  const b = events.map((e, i) => [...e, i]).sort((x, y) => x[0] - y[0] || rank(x[1]) - rank(y[1]) || x[2] - y[2]).flatMap(([t, m]) => { const d = vlq(t - at); at = t; return [...d, ...m]; });
  return [...str('MTrk'), ...be(b.length + 4, 4), ...b, 0, 0xff, 0x2f, 0];
}
const meta = (type, data) => [0xff, type, data.length, ...data], tempo = (bpm) => meta(0x51, be(Math.round(60000000 / bpm), 3));
const part = (name, ch, program, pan, level, notes) => track([[0, meta(3, str(name))], [0, [0xc0 | ch, program]], [0, [0xb0 | ch, 7, level]], [0, [0xb0 | ch, 10, pan]],
  ...notes.flatMap(([t, n, len, v]) => [[t, [0x90 | ch, n, v]], [t + len, [0x80 | ch, n, 0]]])]);

// Sections of 4 bars: A (piano, bass, flute, drums), B (held organ and strings, kick), A twice more, C (tempo change, drum tour).
const CH = [[48, [60, 64, 67]], [45, [57, 60, 64]], [41, [57, 60, 65]], [43, [59, 62, 67]]], TUNE = [76, 79, 84, 79, 72, 76, 81, 76, 77, 81, 84, 81, 74, 79, 83, 79];
const piano = [], bass = [], flute = [], organ = [], strings = [], drums = [];
for (const s of [0, 2, 3]) CH.forEach(([lo, chord], b) => {
  const at = (s * 4 + b) * BAR;
  chord.forEach((n) => { piano.push([at, n, 180, 96], [at + 192, n, 180, 70]); });
  for (let q = 0; q < 8; q++) bass.push([at + q * 48, lo - (q % 4 === 3 ? 0 : 12), q % 2 ? 20 : 44, q ? 90 : 110]);
  for (let q = 0; q < 4; q++) { flute.push([at + q * 96, TUNE[b * 4 + q], 92, 60 + q * 20]); }
  for (let q = 0; q < 8; q++) drums.push([at + q * 48, 42, 10, q % 2 ? 60 : 100]);
  drums.push([at, 36, 10, 115], [at + 192, 36, 10, 115], [at + 96 + (b % 2 ? 10 : 0), 38, 10, 105], [at + 288 + (b % 2 ? 10 : 0), 38, 10, 105]);
});
organ.push([4 * BAR, 60, 2 * BAR - 24, 90], [6 * BAR, 67, 2 * BAR - 24, 90]);
[48, 55, 64].forEach((n) => strings.push([4 * BAR, n, 4 * BAR - 24, 90]));
for (let q = 0; q < 16; q++) drums.push([4 * BAR + q * 96, 36, 10, 100]);
for (let g = 35; g <= 81; g++) drums.push([16 * BAR + (g - 35) * 48, g, 10, 100]);
const mid = new Uint8Array([...str('MThd'), ...be(6, 4), ...be(1, 2), ...be(7, 2), ...be(PPQ, 2),
  ...track([[0, meta(3, str('RGM Test 2'))], [0, tempo(110)], [0, meta(0x58, [4, 2, 24, 8])], [16 * BAR, tempo(80)]]),
  ...part('Piano', 0, 0, 34, 100, piano), ...part('Bass', 1, 33, 64, 105, bass), ...part('Flute', 2, 73, 94, 100, flute), ...part('Organ', 3, 16, 64, 90, organ),
  ...part('Strings', 4, 48, 64, 90, strings), ...part('Drums', 9, 0, 64, 110, drums)]);

const tgm = JSON.parse(readFileSync(join(root, 'polyend/tracker/data/trackergm.json'), 'utf8'));
const get = (f) => new Uint8Array(readFileSync(join(root, f.startsWith('kits/') ? 'polyend/tracker/pack' : 'teenage-engineering/ep/pack/EP_GM', f)));
const song = inMainMeter(parseMidi(mid.buffer)), r = M.arrange(song, tgm, { tracks: M.defaultTracks(song, tgm) }), plan = M.planSounds(r, tgm);
M.setVolumes(r, plan);
const pats = M.makePatterns(r, plan), files = M.buildProject({ name: 'RGM Test 2', r, plan, sounds: await M.loadSounds(plan, get), pats });
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'RGM Test 2.mid'), mid);
for (const f of files) { mkdirSync(dirname(join(out, f.path)), { recursive: true }); writeFileSync(join(out, f.path), f.bytes); }
console.log(`${files.length} files; song ${pats.playlist.join(' ')}; ${r.perPattern} steps; ${r.stats.placed} of ${r.stats.notes} notes; tempo ${r.tempo}, changes ${JSON.stringify(r.tempos)}; ${(plan.bytes / 1048576).toFixed(1)} MB`);
plan.list.forEach((e, i) => console.log(`${i + 1} ${e.name}${e.kind === 'zone' && e.zone.looped ? ' (loop)' : ''}`));
M.trackNames(r).forEach((n, i) => console.log(`track ${i + 1}: ${n}, ${r.cells[i].size} cells`));
