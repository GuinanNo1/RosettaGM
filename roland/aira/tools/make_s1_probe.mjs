// Writes the S-1 test patterns (slots 4-13 to 4-15, blank from the factory):
//   node roland/aira/tools/make_s1_probe.mjs <out dir>
// 4-13: a restore test made with s1DECK's own edits. 4-14: straight 16ths with shuffle 45.
// 4-15: SUBSTEP codes 0 to 23 on steps 1 to 24, and the plain sound calibrate_s1.py starts from.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as P from '../js/s1-pattern.js';
import { s1Name } from '../js/s1-core.js';

const out = process.argv[2]; mkdirSync(out, { recursive: true });
const save = (p) => writeFileSync(join(out, s1Name(p.slot)), P.writePattern(p));
const slot = (n) => 48 + n - 1;

const a = P.blankPattern(slot(13));
Object.assign(a.head, { LENG: 32, TEMPO: 11000, VCO_RANGE: 3, VCO_PWM_LEVEL: 90, VCO_SAW_LEVEL: 200, VCF_CUTOFF: 150, VCF_ENV_DEPTH: 70, ENV_DECAY: 110, ENV_SUSTAIN: 90, ENV_RELEASE: 70 });
[60, 62, 64, 65, 67, 69, 71, 72].forEach((n, i) => P.addNote(a, i * 2, n, 40 + i * 12, 60));   // a C major scale, each note louder
for (const n of [60, 64, 67, 72]) { P.addNote(a, 16, n, 100); P.setLength(a, 16, n, 23, 80); }      // one chord held for two beats
for (const s of [24, 26, 28, 30]) P.addNote(a, s, 84, 100, 40);                                   // four high notes, each 50% likely
for (const s of [24, 26, 28, 30]) a.steps[s].prob = 5;
save(a);

const plain = (n, len, bpm) => {
  const p = P.blankPattern(slot(n));
  Object.assign(p.head, { LENG: len, TEMPO: bpm * 100, VCO_RANGE: 3, VCO_PWM_LEVEL: 0, VCO_SAW_LEVEL: 255, ENV_DECAY: 60, ENV_SUSTAIN: 0, ENV_RELEASE: 0, ASSIGN_MODE: 0, REVERB_LEVEL: 0, DELAY_LEVEL: 0, LEVEL: 100 });
  return p;
};
const b = plain(14, 16, 60); b.head.SHUFFLE = 45;
for (let s = 0; s < 16; s++) P.addNote(b, s, 72, 100, 30);
save(b);
const c = plain(15, 48, 30); c.head.PORTAMENTO_MODE = 1; c.head.PORTAMENTO_TIME = 0;
for (let s = 0; s < 24; s++) { P.addNote(c, s, 72, 100, 100); if (s) at(c, s - 1).gate = 99; c.steps[s].sub = s; }
function at(p, s) { return p.steps[s].v.find(Boolean); }
save(c);
console.log('4-13, 4-14 and 4-15 written to', out);
