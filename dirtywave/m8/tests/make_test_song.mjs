// Writes RGM TEST 1, a song that answers what the format notes can't: node dirtywave/m8/tests/make_test_song.mjs <folder>
// One track, a 2 s bar per phrase at 120 BPM. Render it to a WAV on the M8 (or in the app) and measure; docs/m8-file-format.md says what each bar is for.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as F from '../js/m8-format.js?v=20261228e';

const here = path.dirname(fileURLToPath(import.meta.url)), T = await F.readTemplate(JSON.parse(fs.readFileSync(path.join(here, '../data/m8-template.json'), 'utf8')));
const sine = (rate, hz, sec, fade = false) => { const n = Math.round(rate * sec); return Float32Array.from({ length: n }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / rate) * (fade ? Math.exp((-6 * i) / n) : 1)); };
const dir = path.join(process.argv[2], 'Bundles/RGM TEST 1'), put = (f, d) => { const p = path.join(dir, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, d); };
put('Samples/tone 44.wav', F.writeWav({ ch: [sine(44100, 441, 1)], rate: 44100 }));
put('Samples/tone 48.wav', F.writeWav({ ch: [sine(48000, 441, 1)], rate: 48000 }));
put('Samples/loop.wav', F.writeWav({ ch: [sine(44100, 441, 0.5)], rate: 44100, loop: [4410, 13230] }));
// Five slices of a tenth of a second, each a third higher than the one before.
put('Samples/slices.wav', F.writeWav({ ch: [Float32Array.from([441, 551.25, 661.5, 827, 992].flatMap((hz) => [...sine(44100, hz, 0.1, true)]))], rate: 44100, cues: [0, 1, 2, 3, 4].map((i) => i * 4410) }));
const instruments = [{ name: 'TONE 44K' }, { name: 'TONE 48K' }, { name: 'LOOP', loop: true, held: true, release: 0.0081 }, { name: 'LOOP NO ENV', loop: true }, { name: 'SLICES', slices: true }, { name: 'LOOP REVERB', loop: true, held: true, release: 0.00446, reverb: 127 }, { name: 'PAN LEFT', pan: 0.25 }]
  .map((x, i) => ({ ...x, path: `Samples/${['tone 44', 'tone 48', 'loop', 'loop', 'slices', 'loop', 'tone 44'][i]}.wav` }));
const n = (row, ins, v = 127, note = 36, fx = []) => ({ row, note, v, ins, fx }), off = (row, fx = []) => ({ row, note: F.NOTE_OFF, fx }), kil = (row) => ({ row, fx: [[F.FX.KIL, 0]] });
const phrases = [
  [n(0, 0), n(8, 1)],                                                                       // 1 the rate of a sample: both the same pitch and length?
  [n(0, 0), n(4, 0, 96), n(8, 0, 64), n(12, 0, 32)],                                         // 2 the law of V
  [n(0, 2), off(8)],                                                                         // 3 a loop held for a second, then a release of 24 ticks (half a second)
  [n(0, 3), off(4), kil(12)],                                                                // 4 what OFF does without an envelope
  [n(0, 2, 127, 36, [[F.FX.DEL, 3], [F.FX.OFF, 3]]), n(8, 2, 127, 36, [[F.FX.OFF, 3]])],     // 5 OFF inside a step, with and without a delay
  [n(0, 4, 127, 0), n(2, 4, 127, 1), n(4, 4, 127, 2), n(6, 4, 127, 3), n(8, 4, 127, 4), n(12, 0, 127, 48)],   // 6 the slices, then a note an octave up
  [n(0, 5), off(2)],                                                                         // 7 the reverb send
  [n(0, 6), kil(8), n(9, 0), n(12, 0, 127, 36, [[F.FX.DEL, 3]])],                            // 8 pan, and a delay of half a step
];
const song = F.writeSong(T, { name: 'RGM TEST 1', directory: '/Bundles/RGM TEST 1/', tempo: 120, instruments, phrases, chains: [phrases.map((_, i) => i)], rows: [[0, null, null, null, null, null, null, null]] });
song[206] = 0xe0; song[0x13a3e + 5 * 215 + 33] = 0x61;        // the mixer's master volume and the reverb send as they were when it was measured
put('RGM TEST 1.m8s', song);
