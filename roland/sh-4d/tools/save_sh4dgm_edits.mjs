// Keeps Ian's hand edits of SH4dGM tones: compares his backup with the tone bank file it was restored
// from and stores every GM tone (001-128) he changed in data/sh4dgm-tone-edits.json (whole records,
// base64). build_sh4dgm_tones.mjs puts these records back over the translated tones.
// usage (repo root): node roland/sh-4d/tools/save_sh4dgm_edits.mjs <bank SH4d.svd> <edited backup>
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { readSvd, readTone } from '../js/sh4d-core.js';
const [bankF, editF] = process.argv.slice(2);
const A = readSvd(readFileSync(bankF)), B = readSvd(readFileSync(editF));
const out = new URL('../data/sh4dgm-tone-edits.json', import.meta.url);
const db = existsSync(out) ? JSON.parse(readFileSync(out)) : { _comment: 'Hand edits of SH4dGM tones on the unit (Ian), keyed by GM program 1-128: whole 0x800-byte user tone records, base64.', tones: {} };
const rec = (s, n) => s.u8.subarray(s.patc + 16 + n * 0x800, s.patc + 16 + (n + 1) * 0x800);
for (let n = 0; n < 128; n++) {
  const a = rec(A, n), b = rec(B, n);
  if (a.some((v, i) => v !== b[i])) { db.tones[n + 1] = Buffer.from(b).toString('base64'); console.log('kept', readTone(B, n).name); }
}
writeFileSync(out, JSON.stringify(db, null, 1) + '\n');
