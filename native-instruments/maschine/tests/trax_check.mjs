// Circuit2Maschine's TraxVST mode. Notes against TraxVST's own reader:
//   node native-instruments/maschine/tests/trax_check.mjs <pack[@project]> [song.json from novation/circuit/vst/tests/host_notes.cpp]
//   node native-instruments/maschine/tests/trax_check.mjs <pack[@project]> --out <folder>      (then trax_play.cpp plays it)
// --out also writes the project as the page does, and project.json, what it should hold: tests/trax_project_check.py reads it back.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { loadPack } from '../../../novation/circuit/js/pack.js';
import { analyse } from '../js/c2ms-core.js';
import { arrangeTrax, buildTrax, traxEntry, traxState } from '../js/trax-core.js';

const [arg, second, out] = process.argv.slice(2);
const json = second === '--out' ? null : second;
const [, file, n] = /^(.*?)(?:@(\d+))?$/.exec(arg);
const b = fs.readFileSync(file);
const pack = await loadPack(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), file.split('/').pop());
const entry = n ? pack.projects[n - 1] : pack.projects.find((p) => !p.empty && !p.error);
const an = analyse(pack, traxEntry(entry));
const r = arrangeTrax(an, {});
for (const p of r.patterns) if (p) p.notes.forEach((list) => list.forEach((x, i) => assert(x[0] >= 0 && x[0] < p.length && x[0] + x[3] <= p.length && x[1] >= 0 && x[1] < 128 && x[2] > 0 && x[2] < 128 && (!i || x[0] >= list[i - 1][0]))));
console.log(`${entry.name}: ${r.tempo} BPM, scenes ${r.order.map((k) => k + 1).join(' ')}, notes ${r.totals.join(' ')}, ${r.moves} knob moves`, r.warnings);
if (json) {
  const want = JSON.parse(fs.readFileSync(json));
  assert.deepEqual(r.order.map((k) => (an.entry.byHand ? 16 : k)), want.order);
  assert.equal(r.tempo, want.bpm);
  for (const [s, w] of Object.entries(want.scenes)) {
    const p = r.patterns[an.entry.byHand ? 0 : s];
    assert.equal(p.length, w.length);
    for (let t = 0; t < 8; t++) {
      if (an.song.tracks[t].kind === 'midi') continue;
      const sort = (l) => l.slice().sort((a, c) => a[0] - c[0] || a[2] - c[2]);
      assert.deepEqual(sort(p.notes[t].map(([at, note, vel, len]) => [at, len, note, vel])), sort(w.tracks[t]), `scene ${+s + 1} track ${t + 1}`);
    }
  }
  console.log('ok: same notes as TraxVST reads');
}

export const eventsText = (r) => [`tempo ${r.tempo}`, ...r.order.flatMap((k) => { const p = r.patterns[k]; return [`scene ${p.length}`, `cue ${p.scene + 1}`, ...p.notes.flatMap((l, ch) => l.map(([at, note, vel, len]) => `note ${at} ${len} ${ch} ${note} ${vel}`))]; })].join('\n');
if (out) {
  const data = new URL('../data/', import.meta.url);
  const p = await buildTrax(new Uint8Array(fs.readFileSync(new URL('trax-template.mxprj', data))), JSON.parse(fs.readFileSync(new URL('trax-plan.json', data))), an, {});
  fs.writeFileSync(`${out}/project.mxprj`, p.bytes);
  fs.writeFileSync(`${out}/project.json`, JSON.stringify({ name: p.name, tempo: p.tempo, sounds: p.sounds, patterns: p.patterns, order: p.order, length: p.length, project: entry.slot + 1, warnings: p.warnings }));
  fs.writeFileSync(`${out}/events.txt`, eventsText(p));
}
