// A made-up song for the sampled set's tests: piano chords, strings, a bass, a flute tune and drums, eight bars.
//   node m-vave/fm-1/tests/sampled-song.mjs out.mid
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { writeSMF } from '../../../novation/circuit/js/midiwrite.js';
const Q = 480, B = 4 * Q, CH = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]], TUNE = [[76, 0, 2], [74, 2, 1], [72, 3, 1], [69, 4, 3], [72, 7, 1], [79, 8, 2], [76, 10, 2], [74, 12, 4]];
const bars = (f) => Array.from({ length: 8 }, (_, b) => f(b, CH[b % 4])).flat(), n = (tick, dur, note, vel) => ({ tick: Math.round(tick), dur: Math.round(dur), note, vel });
export const song = () => writeSMF({ ppq: Q, tempo: 104, name: 'Sampled test', timeSig: [4, 4], end: 8 * B, tracks: [
  { name: 'Piano', ch: 1, program: 0, events: bars((b, c) => [0, 1.5, 2.5].flatMap((t, i) => c.map((x) => n(b * B + t * Q, Q * 0.9, x + 12, 96 - 10 * i)))) },
  { name: 'Strings', ch: 2, program: 48, events: bars((b, c) => c.map((x) => n(b * B, B - 20, x, 74))) },
  { name: 'Bass', ch: 3, program: 33, events: bars((b, c) => [0, 1.5, 2, 3.5].map((t) => n(b * B + t * Q, Q * 0.45, c[0] - 24 + (c[0] > 54 ? 0 : 12), 100))) },
  { name: 'Flute', ch: 4, program: 73, events: [0, 4].flatMap((o) => TUNE.map(([x, t, d]) => n(o * B + t * Q, d * Q - 30, x, 92))) },
  { name: 'Drums', ch: 10, program: 0, events: bars((b) => [...[0, 1.5, 2].map((t) => n(b * B + t * Q, 60, 36, 110)), ...[1, 3].map((t) => n(b * B + t * Q, 60, 38, 104)), ...Array.from({ length: 8 }, (_, i) => n(b * B + i * Q / 2, 60, i === 7 ? 46 : 42, i % 2 ? 62 : 86)), ...(b % 4 ? [] : [n(b * B, 60, 49, 90)])]) }] });
if (process.argv[1] === fileURLToPath(import.meta.url)) fs.writeFileSync(process.argv[2], song());
