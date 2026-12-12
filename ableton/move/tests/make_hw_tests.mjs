// MIDI2Move hardware test Sets: writes three test MIDI files and the Move Sets MIDI2Move makes from them.
// usage (from the repo root): node ableton/move/tests/make_hw_tests.mjs [outdir]   Plan: ableton/move/docs/midi2move-hw-test.md
import fs from 'fs'; import path from 'path'; import { createRequire } from 'module';
import { writeSMF } from '../../../novation/circuit/js/midiwrite.js';
const require = createRequire(import.meta.url);
const M2M = require('../js/m2m-core.js');
const ROOT = new URL('..', import.meta.url).pathname.replace(/\/$/, ''), OUT = process.argv[2] || 'hw-tests';
fs.mkdirSync(OUT, { recursive: true });
const man = JSON.parse(fs.readFileSync(ROOT + '/data/movegm-manifest.json'));
const lib = { manifest: man, loadPreset: M2M.loadPresetFrom(async rel => new Uint8Array(fs.readFileSync(path.join(ROOT, 'pack/MoveGM', rel)))) };
const P = 480, B = P, BAR = 4 * P;
const ev = (beat, dur, note, vel = 100) => ({ tick: Math.round(beat * P), dur: Math.round(dur * P), note, vel });
const basicBeat = (bar0, bars, out) => { for (let b = bar0 * 4; b < (bar0 + bars) * 4; b++) {
  if (b % 2 === 0) out.push(ev(b, 0.25, 36, 110)); else out.push(ev(b, 0.25, 38, 105));
  out.push(ev(b, 0.2, 42, 80), ev(b + 0.5, 0.2, 42, 60)); } };

// ---------- Test 1: sounds (Sampler tracks, pad track, chromatic pads on the drum track)
function test1() {
  const C = { C: [48, 60, 64, 67], Am: [45, 57, 60, 64], F: [41, 57, 60, 65], G: [43, 55, 59, 62] };
  const prog = ['C', 'Am', 'F', 'G'];
  const dr = [], pno = [], bass = [], str = [], vib = [];
  basicBeat(0, 4, dr);
  prog.forEach((k, i) => { const c = C[k];
    pno.push(...c.slice(1).map(n => ev(i * 4, 3.8, n, 90)));
    for (let q = 0; q < 4; q++) bass.push(ev(i * 4 + q, 0.9, c[0] - 12 + (q === 2 ? 12 : 0), 100));
    str.push(...c.slice(1).map(n => ev(i * 4, 4, n + 12, 80)), ev(i * 4, 4, c[0] + 12, 80)); });
  const mel = [72, 76, 79, 76, 69, 72, 76, 72, 69, 72, 77, 72, 71, 74, 79, 74];   // vibes over the chords
  mel.forEach((n, i) => vib.push(ev(i, 0.9, n, 95)));
  // B (bars 5-8): each instrument plays C alone, one bar each: piano C4, bass C2, strings C5 chord-less, vibes C5
  pno.push(ev(16, 3.5, 60, 100)); bass.push(ev(20, 3.5, 36, 110)); str.push(ev(24, 4, 72, 90)); vib.push(ev(28, 3.5, 72, 100));
  // C (bars 9-12): C major scale up and down in octaves, all four at once
  const sc = [0, 2, 4, 5, 7, 9, 11, 12, 11, 9, 7, 5, 4, 2, 0];
  sc.forEach((s, i) => { const t = 32 + i; pno.push(ev(t, 0.9, 60 + s, 90)); bass.push(ev(t, 0.9, 36 + s, 100)); str.push(ev(t, 0.95, 72 + s, 80)); vib.push(ev(t, 0.9, 72 + s, 95)); });
  dr.push(ev(32, 0.25, 49, 100));   // crash at the start of C
  return { name: 'M2M Test 1 Sounds', tempo: 120, tracks: [
    { name: 'Drums', ch: 10, program: null, events: dr },
    { name: 'Piano', ch: 1, program: 0, events: pno },
    { name: 'Bass', ch: 2, program: 33, events: bass },
    { name: 'Strings', ch: 3, program: 48, events: str },
    { name: 'Vibes', ch: 4, program: 11, events: vib } ],
    assign: { Piano: { dest: 'track2' }, Bass: { dest: 'track3' }, Strings: { dest: 'pad:track4', voices: 4 }, Vibes: { dest: 'pad', voices: 1 } } };
}
// ---------- Test 2: drums and timing
function test2() {
  const dr = [], wb = [];
  for (let i = 0; i < 16; i++) dr.push(ev(i, 0.5, 36 + i, 100));                    // A: pads 36..51 in order
  const fold = [35, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 69, 75, 76, 80, 81];
  fold.forEach((n, i) => dr.push(ev(16 + i, 0.5, n, 100)));                           // B: notes outside 36-51
  for (let b = 32; b < 48; b++) {                                                      // C: groove + woodblock on the kick
    dr.push(ev(b, 0.25, 36, 115)); wb.push(ev(b, 0.25, 72, 100));
    if (b % 2) dr.push(ev(b, 0.25, 38, 105));
    if (b < 44) [127, 40, 80, 40].forEach((v, k) => dr.push(ev(b + k / 4, 0.2, 42, v)));
    else [0, 1, 2].forEach(k => dr.push(ev(b + k / 3, 0.2, 42, k ? 60 : 110)));       // bar 12: triplet hats
  }
  for (let i = 0; i < 64; i++) dr.push(ev(48 + i / 4, 0.2, 38, Math.round(4 + i * 123 / 63)));  // D: snare velocity ramp
  for (let b = 48; b < 64; b += 4) dr.push(ev(b, 0.25, 36, 115));
  return { name: 'M2M Test 2 Drums and Timing', tempo: 100, tracks: [
    { name: 'Drums', ch: 10, program: null, events: dr }, { name: 'Woodblock', ch: 1, program: 115, events: wb } ],
    assign: { Woodblock: { dest: 'track2' } } };
}
// ---------- Test 3: Drift synths
function test3() {
  const dr = [], bass = [], pad = [], lead = [];
  basicBeat(0, 8, dr);
  const roots = [36, 36, 43, 41, 36, 36, 43, 41];
  const chords = { 36: [60, 64, 67], 43: [59, 62, 67], 41: [60, 65, 69] };
  roots.forEach((r, bar) => { for (let s = 0; s < 16; s++) if (s % 4 !== 3) bass.push(ev(bar * 4 + s / 4, 0.2, r + (s % 8 === 6 ? 12 : 0), s % 4 ? 80 : 115));
    if (bar % 2 === 0 || bar >= 4) pad.push(...chords[r].map(n => ev(bar * 4, bar >= 4 ? 4 : 8, n, 85))); });
  const mel = [[72, 2], [74, 1], [76, 1], [79, 3], [76, 1], [74, 2], [72, 2], [71, 4], [72, 2], [76, 2], [79, 2], [84, 2], [83, 4], [79, 4]];
  let t = 16; for (const [n, d] of mel) { lead.push(ev(t, d - 0.1, n, 100)); t += d; }
  // B (bars 9-12): pitch check: each synth holds C alone for one bar, then all together
  bass.push(ev(32, 3.5, 36, 110)); pad.push(ev(36, 3.5, 60, 90)); lead.push(ev(40, 3.5, 72, 100));
  bass.push(ev(44, 3.5, 36, 110)); pad.push(ev(44, 3.5, 60, 90), ev(44, 3.5, 64, 90), ev(44, 3.5, 67, 90)); lead.push(ev(44, 3.5, 72, 100));
  return { name: 'M2M Test 3 Drift', tempo: 110, tracks: [
    { name: 'Drums', ch: 10, program: null, events: dr },
    { name: 'Drift Bass', ch: 1, program: 38, events: bass },
    { name: 'Drift Pad', ch: 2, program: 89, events: pad },
    { name: 'Drift Lead', ch: 3, program: 81, events: lead } ],
    assign: { 'Drift Bass': { dest: 'track2', sound: 'drift' }, 'Drift Pad': { dest: 'track3', sound: 'drift' }, 'Drift Lead': { dest: 'track4', sound: 'drift' } } };
}

for (const T of [test1(), test2(), test3()]) {
  const end = Math.max(...T.tracks.flatMap(t => t.events.map(e => e.tick + e.dur)));
  const smf = writeSMF({ ppq: P, tempo: T.tempo, name: T.name, tracks: T.tracks, end: Math.ceil(end / BAR) * BAR });
  fs.writeFileSync(`${OUT}/${T.name}.mid`, smf);
  const song = M2M.parseMidi(smf); const parts = M2M.makeParts(song);
  const assign = M2M.autoAssign(parts, man, {});
  for (const p of parts) { const want = p.drum ? { dest: 'drums' } : T.assign[p.label]; assign[p.id] = Object.assign({ dest: 'skip', sound: 'sampler' }, want || {}); }
  const arr = M2M.arrange(song, parts, assign, { sectionBars: 4 });
  if (arr.sets.length !== 1) throw new Error(T.name + ': ' + arr.sets.length + ' Sets');
  const res = await M2M.buildSet(song, parts, assign, arr, lib, { kitIndex: 0, fold: true, setIndex: 0 });
  fs.writeFileSync(`${OUT}/${T.name}.ablbundle`, res.zip);
  console.log(`== ${T.name}: ${song.tempo} BPM, scenes ${arr.sets[0].sceneSections.length}, order ${res.playOrder}, ${(res.zip.length / 1e6).toFixed(1)} MB`);
  for (const t of res.set.tracks) console.log(`   [${t.name}] clips ${t.clipSlots.filter(c => c.clip).length}, notes ${t.clipSlots.reduce((s, c) => s + (c.clip ? c.clip.notes.length : 0), 0)}`);
  if (res.warnings.length) console.log('   warnings', res.warnings);
}
