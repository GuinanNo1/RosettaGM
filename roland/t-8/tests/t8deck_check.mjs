// t8DECK round trip: pattern files -> pattern objects (patFromPrm) -> files again, unchanged.
// node roland/t-8/tests/t8deck_check.mjs [backup dir]   (default: a made-up pattern)
import fs from 'node:fs';
import path from 'node:path';
import { patFromPrm, writePat, slotPath, SLOTS } from '../js/m2t8-core.js';

const dir = process.argv[2];
const cases = [];
if (dir) {
  for (let i = 0; i < SLOTS; i++) {
    const rp = path.join(dir, slotPath('rhythm', i)), bp = path.join(dir, slotPath('bass', i));
    if (fs.existsSync(rp) && fs.existsSync(bp)) cases.push([i, fs.readFileSync(rp, 'utf8'), fs.readFileSync(bp, 'utf8')]);
  }
} else {
  const rh = ['LENGTH\t= 12', 'SCALE\t= 1', 'SHUFFLE\t= 140', 'FLAM\t= 20'];
  const bs = ['LENGTH\t= 8', 'TRIPLET\t= 0'];
  for (let s = 0; s < 32; s++) {
    rh.push(`STEP ${s + 1}\t= AC=${s % 8 ? '000AA' : '170AA'} BD=${s % 4 ? '000AA' : '1A0AA'} SD=000AA LT=000AA HT=${s % 8 === 4 ? '1823A' : '000AA'} CY=${s === 3 ? '15000' : '000AA'} CH=000AA OH=000AA`);
    bs.push(`STEP ${s + 1}\t= STATE=${[1, 2, 0, 1][s % 4]} NOTE=${24 + s} ACCENT=${s % 3 ? 0 : 1} SLIDE=${s % 5 ? 0 : 1}`);
  }
  cases.push([0, rh.join('\n') + '\n', bs.join('\n') + '\n']);
}
let bad = 0;
for (const [i, rh, bs] of cases) {
  const w = writePat(patFromPrm(i, rh, bs));
  const norm = (t) => t.replace(/\r\n/g, '\n');
  if (w.rhythm !== norm(rh)) { bad++; console.log(`rhythm ${i + 1} differs`); }
  if (w.bass !== norm(bs)) { bad++; console.log(`bass ${i + 1} differs`); }
}
console.log(`${cases.length} patterns read and written back, ${bad} differences.`);
process.exit(bad ? 1 : 0);
