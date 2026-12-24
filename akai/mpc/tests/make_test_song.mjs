// Writes a made-up test song: node akai/mpc/tests/make_test_song.mjs <out.mid>
// Drums, bass, piano chords, held strings and a flute tune: 24 bars in C, A minor, F and G, with a middle section without drums.
import fs from 'node:fs';
import { writeSMF } from '../../../novation/circuit/js/midiwrite.js';

const Q = 480, BAR = Q * 4, t = { drums: [], bass: [], piano: [], strings: [], flute: [] };
const add = (to, bar, beat, note, vel, len) => t[to].push({ tick: Math.round(bar * BAR + beat * Q), note, vel, dur: Math.round(len * Q) });
const chords = [[48, 52, 55], [45, 48, 52], [41, 45, 48], [43, 47, 50]];
const tune = [[[0, 76, 1.5], [1.5, 74, 0.5], [2, 72, 1], [3, 79, 1]], [[0, 76, 3], [3, 74, 1]], [[0, 72, 1.5], [1.5, 74, 0.5], [2, 77, 2]], [[0, 74, 3.5]]];
for (let b = 0; b < 24; b++) {
  const c = chords[b % 4], quiet = b >= 8 && b < 12;
  if (!quiet) {
    for (const k of [0, 2, 2.5]) add('drums', b, k, 36, k ? 100 : 118, 0.2);
    for (const k of [1, 3]) add('drums', b, k, 38, 108, 0.2);
    for (let k = 0; k < 8; k++) add('drums', b, k / 2, k === 7 && b % 2 ? 46 : 42, k % 2 ? 70 : 96, 0.2);
    if (b % 8 === 0) add('drums', b, 0, 49, 104, 0.2);
    for (const [k, n] of [[0, 0], [1.5, 0], [2, 7], [3, 12]]) add('bass', b, k, c[0] - 12 + n, 104, 0.9);
  }
  if (b >= 4) for (const k of quiet ? [0] : [0, 1.5, 3]) for (const n of c) add('piano', b, k, n + 12, 84, quiet ? 3.8 : 0.9);
  if (b >= 8) for (const n of c) add('strings', b, 0, n + 12, 72, 3.95);
  if (b >= 12 && b < 20) for (const [k, n, l] of tune[b % 4]) add('flute', b, k, n, 98, l);
}
const track = (id, name, ch, program, pan) => ({ name, ch, program, controls: pan ? [[10, pan]] : [], events: t[id] });
fs.writeFileSync(process.argv[2], writeSMF({ name: 'MPC test song', ppq: Q, tempo: 104, timeSig: [4, 4], tracks: [
  track('drums', 'Drums', 10, 0), track('bass', 'Bass', 1, 33), track('piano', 'Piano', 2, 4, 44), track('strings', 'Strings', 3, 48, 84), track('flute', 'Flute', 4, 73)] }));
