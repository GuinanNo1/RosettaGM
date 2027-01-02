// Circuit2Maschine's TraxVST mode. Notes against TraxVST's own reader:
//   node native-instruments/maschine/tests/trax_check.mjs <pack[@project]> [song.json from novation/circuit/vst/tests/host_notes.cpp]
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { loadPack } from '../../../novation/circuit/js/pack.js';
import { analyse } from '../js/c2ms-core.js';
import { arrangeTrax, traxEntry } from '../js/trax-core.js';

const [arg, json] = process.argv.slice(2);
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
