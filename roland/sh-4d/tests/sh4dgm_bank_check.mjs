// SH4dGM bank check: node roland/sh-4d/tests/sh4dgm_bank_check.mjs <SH4d.svd> [backup with v0.1, e.g. backup-13]
// Copies data/sh4dgm-v0.1.bin into user tones 001-128 of the first backup and checks that nothing else
// changed; with a second file, checks that its user tones 001-128 are the bank byte for byte.
import { readFileSync } from 'node:fs';
import { readSvd, sh4dgmState, writeSh4dgm, sh4dgmNames, sh4dgmSourceTone, toneIndex, TONE_REC } from '../js/sh4d-core.js';
const [a, b] = process.argv.slice(2);
if (!a) { console.error('usage: sh4dgm_bank_check.mjs <SH4d.svd> [v0.1 backup]'); process.exit(1); }
const bank = new Uint8Array(readFileSync(new URL('../data/sh4dgm-v0.1.bin', import.meta.url)));
const tones = JSON.parse(readFileSync(new URL('../data/sh4d-tones.json', import.meta.url)));
tones.gm = JSON.parse(readFileSync(new URL('../data/sh4d-gm.json', import.meta.url)));
let fail = 0;
const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fail++; };
ok(bank.length === 128 * TONE_REC, `bank is 128 tones (${bank.length} bytes)`);
const names = sh4dgmNames(bank);
ok(names.every((n, i) => n.startsWith(String(i + 1).padStart(3, '0') + ' ')), `names numbered 001-128 (${names[0]} … ${names[127]})`);
const svd = readSvd(readFileSync(a));
console.log(`${a}: user tones 001-128 = ${sh4dgmState(svd, bank)}`);
const before = svd.u8.slice();
const out = { ...svd, u8: svd.u8.slice(), userNames: [...svd.userNames] };
writeSh4dgm(out, bank);
const lo = svd.patc + 16, hi = lo + 128 * TONE_REC;
let outside = 0; for (let i = 0; i < out.u8.length; i++) if ((i < lo || i >= hi) && out.u8[i] !== before[i]) outside++;
ok(outside === 0 && out.u8.length === before.length, 'only user tones 001-128 changed');
ok(sh4dgmState(readSvd(out.u8), bank) === 'bank', 'written file reads back as SH4dGM v0.1');
ok(svd.u8.every((x, i) => x === before[i]), 'source backup untouched');
const idx = toneIndex(tones, out.userNames, true);
const t = (program, chordal) => sh4dgmSourceTone(idx, { program, chordal, notes: [] }, bank);
ok(t(0, false).msb === 87 && t(0, false).pc === 0, `GM 001 -> ${t(0, false).name} (MSB 87, PC 0)`);
ok(t(80, false).msb === 87, `GM 081 single notes -> ${t(80, false).name}`);
ok(t(80, true).msb === 88, `GM 081 chords (mono user tone) -> preset ${t(80, true).name}`);
ok(t(48, true).msb === 87, `GM 049 chords -> ${t(48, true).name}`);
if (b) ok(sh4dgmState(readSvd(readFileSync(b)), bank) === 'bank', `${b} holds v0.1 byte for byte`);
process.exit(fail ? 1 : 0);
