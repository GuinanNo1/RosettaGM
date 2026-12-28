// Writes RGM TEST 2, the levels that RGM TEST 1 showed to be needed: node dirtywave/m8/tests/make_test_song2.mjs <folder>
// 42 s at 120 BPM, song rows 00 and 01. Render it with REVERB and DELAY on, the rest off. docs/m8-file-format.md says what each bar is for.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as F from '../js/m8-format.js?v=20261228a';

const here = path.dirname(fileURLToPath(import.meta.url)), T = await F.readTemplate(JSON.parse(fs.readFileSync(path.join(here, '../data/m8-template.json'), 'utf8')));
const RATE = 44100, dir = path.join(process.argv[2], 'Bundles/RGM TEST 2'), put = (f, d) => { const p = path.join(dir, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, d); };
put('Samples/loop.wav', F.writeWav({ ch: [Float32Array.from({ length: RATE / 2 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 441 * i) / RATE))], rate: RATE, loop: [4410, 13230] }));
// A tenth of a second of noise, the same at every run: its reverb is easier to measure than a tone's.
let seed = 1; const noise = () => { seed = (seed * 16807) % 2147483647; return seed / 1073741824 - 1; };
put('Samples/noise.wav', F.writeWav({ ch: [Float32Array.from({ length: RATE / 10 }, () => 0.5 * noise())], rate: RATE }));

// bytes: written over the instrument (offsets in the format notes: 27 amp, 30 dry, 32 delay, 33 reverb, 68 the envelope's release).
const instruments = [], bytes = [], ins = (name, file, set = {}) => { instruments.push({ name, path: `Samples/${file}.wav`, loop: file === 'loop', held: file === 'loop', release: 2 }); bytes.push(set); return instruments.length - 1; };
const tone = ins('TONE', 'loop'), noises = ins('NOISE', 'noise');
const release = (v) => ins(`RELEASE ${v}`, 'loop', { 68: v }), dry = (v) => ins(`DRY ${v}`, 'loop', { 30: v }), amp = (v) => ins(`AMP ${v}`, 'loop', { 27: v });
const reverb = (v) => ins(`REVERB ${v}`, 'noise', { 33: v }), delay = (v) => ins(`DELAY ${v}`, 'noise', { 32: v });
const n = (row, i, v = 127, fx = []) => ({ row, note: F.C4, v, ins: i, fx }), off = (row, fx = []) => ({ row, note: F.NOTE_OFF, fx });
const held = (v) => [n(0, release(v)), off(2)];
const phrases = [
  [8, 16, 24, 32, 40, 48, 56, 64].map((v, i) => n(i * 2, tone, v)),                          // 1, 2: V
  [72, 80, 88, 96, 104, 112, 120, 127].map((v, i) => n(i * 2, tone, v)),
  [n(0, release(8)), off(2), n(4, release(48)), off(6), n(12, release(24)), off(14)],        // 3 to 8: the release of the envelope
  held(96), held(144), held(192), held(255), [],
  [...[64, 128, 192, 224, 255].map((v, i) => n(i * 2, dry(v))), n(10, amp(32)), n(12, amp(64)), off(14)],     // 9: DRY and AMP
  [],                                                                                       // 10: the mixer, on tracks 2 and 3
  ...[32, 64, 128, 192, 255].map((v) => [n(0, reverb(v))]),                                  // 11 to 15: the reverb send
  [],                                                                                       // 16: the end of the reverb
  [n(0, delay(64))], [], [n(0, delay(192))], [],                                             // 17 to 20: the delay send
  [n(0, instruments.findIndex((x) => x.name === 'RELEASE 96'), 127, [[F.FX.TPO, 240]]), off(4), n(8, noises, 127, [[F.FX.TPO, 120]])],        // 21: is the release in ticks or in milliseconds?
];
const empty = phrases.push([]) - 1, two = phrases.push([n(0, tone), off(4)]) - 1, three = phrases.push([n(8, tone), off(12)]) - 1;
const first = Array.from({ length: 16 }, (_, i) => i), chains = [first, first.map((i) => (i === 9 ? two : empty)), first.map((i) => (i === 9 ? three : empty)), [16, 17, 18, 19, 20]];
const song = F.writeSong(T, { name: 'RGM TEST 2', directory: '/Bundles/RGM TEST 2/', tempo: 120, instruments, phrases, chains, rows: [[0, 1, 2, null, null, null, null, null], [3, null, null, null, null, null, null, null]] });
bytes.forEach((set, i) => { for (const [at, v] of Object.entries(set)) song[0x13a3e + i * 215 + +at] = v; });
// The mixer: master volume, limit, then the eight tracks' volumes (E0 as the M8 starts).
const mixer = song.subarray(0, 0xee).findIndex((x, i) => x === 0xe0 && song[i + 1] === 0 && song.subarray(i + 2, i + 10).every((v) => v === 0xe0));
if (mixer < 0) throw new Error('the mixer was not found in the empty song');
song[mixer + 3] = 0xff; song[mixer + 4] = 0x80;
put('RGM TEST 2.m8s', song);
console.log(`mixer at ${mixer}, ${instruments.length} instruments, ${phrases.length} phrases`);
