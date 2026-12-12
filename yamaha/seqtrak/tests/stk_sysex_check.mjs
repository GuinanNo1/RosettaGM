// Checks stk-sysex.js against the worked examples in seqtrak-docs, and that the read-only guard
// refuses every write. Run: node yamaha/seqtrak/tests/stk_sysex_check.mjs
import assert from 'node:assert/strict';
import * as S from '../js/stk-sysex.js';
import './fake-seqtrak.js';

const H = (s) => s.trim().split(/\s+/).map((x) => parseInt(x, 16));
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

// Framing (02-sysex-format.md worked examples)
assert.deepEqual(S.paramRequest(0x30, 0x40, 0x76), H('F0 43 30 7F 1C 0C 30 40 76 F7')); n++;
assert.deepEqual(S.dumpRequest(0x0B, 0, 0), H('F0 43 20 7F 1C 0C 0B 00 00 F7')); n++;
const tempoReply = S.parse(H('F0 43 10 7F 1C 0C 30 40 76 00 77 F7'));
ok(tempoReply.kind === 'param' && S.int7(tempoReply.data) === 119, 'tempo reply 119');
const id = S.parse(H('F0 7E 7F 06 02 43 00 41 64 06 0A 00 00 7F F7'));
ok(id.kind === 'identity' && id.seqtrak && Math.abs(id.version - 2.0) < 1e-9, 'identity 2.0');

// The project-rename bulk dump from 08-bulk-and-files.md: checksum 0x55 and name "doowap"
const rename = H(`F0 43 00 7F 1C 00 6A 0C 10 00 04 00 01 00 64 6F 6F 77 61 70 ${'00 '.repeat(93)} 55 F7`);
const rb = S.parse(rename);
ok(rb.kind === 'bulk' && rb.checksumOk && rb.countOk, 'rename dump checksum and count');
ok(S.packedString(rb.data.slice(2, 90)) === 'doowap', 'packed name doowap');

// "hello world" name field example, and a round trip with high bytes through the fake's packer
ok(S.packedString(H('00 68 65 6C 6C 6F 20 77 00 6F 72 6C 64 00 00 00')) === 'hello world', 'hello world');
const raw = [...new TextEncoder().encode('Ambient Ünïcode')];
ok(S.packedString(globalThis.seqtrakPack7([...raw, 0])) === 'Ambient Ünïcode', 'utf-8 round trip');
ok(S.unpack7([0x40, 0x01, 0x02]).join() === '129,2', 'partial last group, MSB-first bit order');

// Step and event payloads (04-sequencer-editing.md)
assert.deepEqual(S.parseStep(H('3C 64 00 3C 00 78')), { note: 60, velocity: 100, retrigger: 0, micro: 0, gate: 120 }); n++;
ok(S.parseStep([]) === null, 'empty step');
assert.deepEqual(S.parseEvent(H('07 40 00 3C 64 00 00 78')), { time: 960, type: 0, note: 60, velocity: 100, off: 0, gate: 120 }); n++;
ok(S.noteName(60) === 'C3', 'Yamaha octave numbering, C3 = 60');

// The guard: every request the probe builds passes; writes and dangerous neighbours are refused.
const reads = [S.IDENTITY_REQUEST, S.paramRequest(0x01, 0x00, 0x00), S.paramRequest(0x01, 0x10, 0x15), S.paramRequest(0x01, 0x1A, 0x35),
  S.paramRequest(0x30, 0x40, 0x76), S.paramRequest(0x30, 0x5A, 0x20), S.paramRequest(0x70, 0x46, 0x7F), S.paramRequest(0x25, 0x61, 0x10),
  S.paramRequest(0x75, 0x31, 0x00), S.paramRequest(0x71, 0x40, 15), S.dumpRequest(0x0B, 0, 0)];
reads.forEach((m) => ok(S.isReadOnly(m), `read allowed: ${S.hex(m)}`));
const refused = [
  'F0 43 10 7F 1C 0C 30 40 76 00 78 F7',      // set tempo
  'F0 43 10 7F 1C 0C 70 00 00 03 3C 64 00 78 F7', // add a step note
  'F0 43 10 7F 1C 0C 70 20 00 03 F7',         // delete a step (10 bytes, parameter-change form)
  'F0 43 10 7F 1C 0C 01 32 00 01 F7',         // project save
  'F0 43 30 7F 1C 0C 01 34 00 F7',            // factory reset neighbourhood, even as a request
  'F0 43 30 7F 1C 0C 01 31 00 F7',            // defragmentation neighbourhood
  'F0 43 30 7F 1C 0C 01 17 37 F7',            // DeletePattern address, even as a request
  'F0 43 20 7F 1C 0C 02 00 00 F7',            // content-channel pull (needs acks)
  'F0 43 20 7F 1C 0C 11 00 00 F7',            // project edit-buffer dump (not needed)
  'F0 43 30 7F 1C 0C 75 41 00 F7',            // synth piano roll out of range
  'F0 43 30 7F 1C 0C 70 07 00 F7',            // step record add mode as a request
  'C0 05', 'B0 00 3F', 'FA', 'FC',
];
refused.forEach((s) => ok(!S.isReadOnly(H(s)), `refused: ${s}`));

// The fake answers what the probe asks, and its project list parses.
const fake = new globalThis.FakeSeqtrak({ dropRate: 0 });
const [list] = fake.handle(S.dumpRequest(0x0B, 0, 0));
const lp = S.parse(list);
ok(lp.checksumOk && lp.countOk && lp.data.length === 1828, 'fake project list frame');
const slots = S.parseProjectList(lp.data);
ok(slots.length === 8 && slots[2].name === 'Ambient Ünïcode' && slots[1].tempo === 124, 'project list parse');

console.log(`stk_sysex_check: ${n} checks passed`);
