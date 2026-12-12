// Build the first Polyend Tracker hardware test project from the sounds rendered by
// polyend/tracker/tools/make_test_audio.py:
//   node polyend/tracker/tests/make_hw_test.mjs AUDIODIR OUTDIR
// Writes OUTDIR/Projects/RGM Test 1/ (copy the Projects folder to the Tracker's SD card) and checks
// it with the reader. All notes are synthetic (no songs). Part of RosettaGM (MPL-2.0).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import * as T from '../js/ptfile.js';

const [audioDir, outDir] = process.argv.slice(2);
if (!outDir) { console.log('usage: node make_hw_test.mjs AUDIODIR OUTDIR'); process.exit(1); }
const meta = JSON.parse(readFileSync(join(audioDir, 'sounds.json'), 'utf8'));

function readWav(path) {
  const b = readFileSync(path);
  let o = 12, fmt = null, data = null;
  while (o + 8 <= b.length) {
    const id = b.toString('latin1', o, o + 4), n = b.readUInt32LE(o + 4);
    if (id === 'fmt ') fmt = { ch: b.readUInt16LE(o + 10), rate: b.readUInt32LE(o + 12), bits: b.readUInt16LE(o + 22) };
    if (id === 'data') data = b.subarray(o + 8, o + 8 + n);
    o += 8 + n + (n & 1);
  }
  if (!fmt || fmt.ch !== 2 || fmt.bits !== 16 || fmt.rate !== 44100) throw new Error(`${path}: need 16-bit stereo 44.1 kHz`);
  const frames = data.length / 4;
  const left = new Int16Array(frames), right = new Int16Array(frames);
  for (let i = 0; i < frames; i++) { left[i] = data.readInt16LE(4 * i); right[i] = data.readInt16LE(4 * i + 2); }
  return { left, right };
}

// Pad the audio with silence until every wanted frame is exactly reachable as a point.
function padForPoints(audio, frames) {
  for (let pad = 0; pad < 2000; pad++) {
    const len = audio.left.length + pad;
    if (frames.every((f) => T.pointToFrame(T.frameToPoint(f, len).point, len) === f)) {
      if (!pad) return audio;
      const grow = (a) => { const x = new Int16Array(len); x.set(a); return x; };
      return { left: grow(audio.left), right: grow(audio.right) };
    }
  }
  throw new Error('No length makes these frames reachable.');
}

const SLOT = {}; // name -> 0-based instrument index
const instruments = [];
const report = [];
meta.sounds.forEach((s, i) => {
  let audio = readWav(join(audioDir, s.file));
  const ins = { fileName: s.name, playMode: T.PLAY_MODE[s.playMode] };
  if (s.loop) {
    audio = padForPoints(audio, s.loop);
    const len = audio.left.length;
    ins.loopPoint1 = T.frameToPoint(s.loop[0], len).point;
    ins.loopPoint2 = T.frameToPoint(s.loop[1], len).point;
    report.push(`${s.name}: loop frames ${s.loop.join('-')} -> points ${ins.loopPoint1}-${ins.loopPoint2} ` +
      `(back to frames ${T.pointToFrame(ins.loopPoint1, len)}-${T.pointToFrame(ins.loopPoint2, len)}), length ${len}`);
  }
  if (s.slices) {
    const len = audio.left.length;
    // A slice may start a few frames early (in the silence after the previous hit), never late.
    ins.slices = s.slices.map((f) => {
      let { point } = T.frameToPoint(f, len);
      while (point > 0 && T.pointToFrame(point, len) > f) point--;
      return point;
    });
    const early = Math.max(...s.slices.map((f, k) => f - T.pointToFrame(ins.slices[k], len)));
    report.push(`${s.name}: ${ins.slices.length} slices, at most ${early} frames early`);
  }
  SLOT[s.name] = i;
  instruments.push({ slot: i + 1, name: s.name, bytes: T.writePti(ins, audio.left, audio.right), sound: s });
});

const PIANO = SLOT['001 Grand Piano'], ORGAN = SLOT['017 Drawbar Organ'];
const STRINGS = SLOT['049 String Ensemble 1'], KIT = SLOT['GM Kit'];
const kitNote = (gm) => T.FIRST_BEAT_SLICE_NOTE + gm - 35;

function pattern(length) { return T.emptyPattern(length); }
function put(p, track, step, note, instrument, extra = {}) {
  p.tracks[track - 1].steps[step] = { ...T.emptyStep(), note, instrument, ...extra };
}
function drums(p, bars = 4) {
  for (let bar = 0; bar < bars; bar++) {
    const b = bar * 16;
    for (const s of [0, 8, 10]) put(p, 5, b + s, kitNote(36), KIT);
    for (const s of [4, 12]) put(p, 6, b + s, kitNote(38), KIT);
    for (let s = 0; s < 16; s += 2) put(p, 7, b + s, kitNote(s === 14 ? 46 : 42), KIT, { volume: s % 4 ? 60 : 100 });
  }
}

// 1: groove. Piano chords C, Am, F, G (tracks 1-3), bass on beats (track 4), drums (5-7).
const p1 = pattern(64);
const chords = [[60, 64, 67, 36], [57, 60, 64, 33], [53, 57, 60, 29], [55, 59, 62, 31]];
chords.forEach(([a, b, c, bass], bar) => {
  [a, b, c].forEach((n, k) => put(p1, k + 1, bar * 16, n, PIANO));
  for (const s of [0, 4, 8, 12]) put(p1, 4, bar * 16 + s, bass + 12, PIANO, { volume: s ? 70 : 95 });
});
drums(p1);

// 2: loops. Organ C held for 2 bars then G for 2 bars (track 1); strings C-E-G held for all 4 bars
// (tracks 2, 3, 8); a kick on every beat for reference.
const p2 = pattern(64);
put(p2, 1, 0, 60, ORGAN); put(p2, 1, 32, 67, ORGAN); put(p2, 1, 63, T.NOTE_OFF, ORGAN);
put(p2, 2, 0, 60, STRINGS); put(p2, 3, 0, 64, STRINGS); put(p2, 8, 0, 67, STRINGS);
for (let s = 0; s < 64; s += 4) put(p2, 5, s, kitNote(36), KIT);

// 3: timing and velocity. Kick on every beat (track 5); a clap with it whose micromove grows
// -1 (none), 25, 50, 75, 100 and repeats (track 6); piano C5 on every beat getting quieter,
// volume 100 down to 6 (track 1).
const p3 = pattern(64);
const moves = [-1, 25, 50, 75, 100];
for (let i = 0; i < 16; i++) {
  put(p3, 5, i * 4, kitNote(36), KIT);
  put(p3, 6, i * 4, kitNote(39), KIT, { micromove: moves[i % 5] });
  put(p3, 1, i * 4, 72, PIANO, { volume: 100 - i * 6 });
}

// 4: kit walk. Every GM drum, note 35 to 81 in order, one every 2 steps (track 5).
const p4 = pattern(96);
for (let gm = 35; gm <= 81; gm++) put(p4, 5, (gm - 35) * 2, kitNote(gm), KIT);

const project = {
  name: 'RGM Test 1', tempo: 100, playlist: [1, 1, 2, 3, 4],
  trackNames: ['Keys 1', 'Keys 2', 'Keys 3', 'Bass', 'Kick', 'Snare', 'Hats', 'Keys 4'],
};
const files = T.projectFolder(project, { 1: p1, 2: p2, 3: p3, 4: p4 }, instruments);
for (const f of files) {
  mkdirSync(dirname(join(outDir, f.path)), { recursive: true });
  writeFileSync(join(outDir, f.path), f.bytes);
}

// Read everything back.
const back = T.readProject(files[0].bytes);
console.log(`${back.name}: ${back.tempo} BPM, song ${back.playlist.join(' ')}`);
for (const f of files.slice(1)) {
  if (f.path.endsWith('.mtp')) {
    const p = T.readPattern(f.bytes);
    const notes = p.tracks.reduce((n, t) => n + t.steps.slice(0, t.length).filter((s) => s.note !== T.NOTE_EMPTY).length, 0);
    console.log(`${f.path.split('/').pop()}: ${p.tracks[0].length} steps, ${notes} notes, CRC ${p.crcOk}`);
  } else {
    const p = T.readPti(f.bytes);
    console.log(`${f.path.split('/').pop()}: ${p.instrument.length} frames ${p.right ? 'stereo' : 'mono'}, ` +
      `${(f.bytes.length / 1048576).toFixed(2)} MB, CRC ${p.crcOk}`);
  }
}
for (const r of report) console.log(r);
const total = files.reduce((n, f) => n + f.bytes.length, 0);
console.log(`total ${(total / 1048576).toFixed(2)} MB`);
