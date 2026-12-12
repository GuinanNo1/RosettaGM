// Print what ptfile.js reads from a Tracker project folder, or from single .mt/.mtp/.pti files:
//   node polyend/tracker/tests/read_tracker.mjs <Projects/Name | file ...> [-v]
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, basename, extname } from 'node:path';
import * as T from '../js/ptfile.js';

const verbose = process.argv.includes('-v');
const noteName = (n) => n === T.NOTE_EMPTY ? '---' : n === T.NOTE_OFF ? 'OFF' : n === T.NOTE_OFF_CUT ? 'CUT'
  : n === T.NOTE_OFF_FADE ? 'FAD' : ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'][n % 12] + Math.floor(n / 12);
const fxName = Object.fromEntries(Object.entries(T.FX).map(([k, v]) => [v, k]));

function show(file) {
  const b = readFileSync(file);
  const ext = extname(file).toLowerCase();
  if (ext === '.mt') {
    const p = T.readProject(b);
    console.log(`${basename(file)}: "${p.name}" ${p.tempo} BPM, song [${p.playlist.join(' ')}], CRC ${p.crcOk ?? 'n/a'}`);
    console.log(`  tracks: ${p.trackNames.join(', ')}`);
  } else if (ext === '.mtp') {
    const p = T.readPattern(b);
    const used = p.tracks.map((t, i) => [i, t.steps.slice(0, t.length).filter((s) => s.note !== T.NOTE_EMPTY).length]).filter(([, n]) => n);
    console.log(`${basename(file)}: v${p.header.structVersion}, ${p.savedTracks} tracks, length ${p.tracks[0].length}, ` +
      `notes per track ${used.map(([i, n]) => `${i + 1}:${n}`).join(' ') || 'none'}, CRC ${p.crcOk ?? 'n/a'}`);
    if (verbose) for (const [i] of used) {
      const t = p.tracks[i];
      console.log(`  track ${i + 1}: ` + t.steps.slice(0, t.length).map((s, k) => s.note === T.NOTE_EMPTY ? null :
        `${k + 1}:${noteName(s.note)} i${s.instrument + 1}${s.volume >= 0 ? ' V' + s.volume : ''}${s.micromove >= 0 ? ' m' + s.micromove : ''}` +
        s.fx.filter((f) => f.type).map((f) => ` ${fxName[f.type] ?? f.type}=${f.value}`).join('')).filter(Boolean).join(', '));
    }
  } else if (ext === '.pti') {
    const p = T.readPti(b);
    const i = p.instrument;
    const mode = Object.keys(T.PLAY_MODE).find((k) => T.PLAY_MODE[k] === i.playMode);
    console.log(`${basename(file)}: "${i.fileName}" ${i.length} frames ${p.right ? 'stereo' : 'mono'}, ${mode}, ` +
      `start ${i.startPoint} loop ${i.loopPoint1}-${i.loopPoint2} end ${i.endPoint}` +
      (i.slices.length ? `, ${i.slices.length} slices` : '') + `, vol ${i.volume} pan ${i.panning}, CRC ${p.crcOk ?? 'n/a'}`);
  }
}

for (const arg of process.argv.slice(2).filter((a) => a !== '-v')) {
  if (statSync(arg).isDirectory()) {
    if (existsSync(join(arg, 'project.mt'))) show(join(arg, 'project.mt'));
    for (const sub of ['patterns', 'instruments']) {
      if (!existsSync(join(arg, sub))) continue;
      for (const f of readdirSync(join(arg, sub)).sort()) show(join(arg, sub, f));
    }
  } else show(arg);
}
