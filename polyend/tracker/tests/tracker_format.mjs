// Checks polyend/tracker/js/ptfile.js against the layout and defaults dumped from the Tracker CE source
// (polyend/tracker/data/tracker-layout.json, made by tools/dump_layout.py), then round-trips every file
// type. Run from the repo root: node polyend/tracker/tests/tracker_format.mjs
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as T from '../js/ptfile.js';

const here = dirname(fileURLToPath(import.meta.url));
const layout = JSON.parse(readFileSync(join(here, '../data/tracker-layout.json'), 'utf8'));
let fails = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { fails++; console.log('FAIL', msg); } };
const hex = (b) => Buffer.from(b).toString('hex');
const F = layout.fields;

// 1. Offsets and sizes ---------------------------------------------------------------------------
const instrNames = { sampleType: 'sample.type', fileName: 'sample.file_name', length: 'sample.length',
  wtWindowSize: 'sample.wavetable_window_size', wtWindowNumber: 'sample.wavetableWindowNumber',
  wtCurrentWindow: 'wavetableCurrentWindow', grainLength: 'granular.grainLength',
  grainPosition: 'granular.currentPosition', grainShape: 'granular.shape', grainType: 'granular.type' };
for (const [k, off] of Object.entries(T.OFFSETS.instrument)) {
  const key = 'instrument.' + (instrNames[k] ?? k);
  ok(F[key] && F[key][0] === off, `instrument ${k}: ours ${off}, firmware ${F[key]?.[0]}`);
}
const valueNames = { trackNames: 'TrackNames' };
for (const [k, off] of Object.entries(T.OFFSETS.values)) {
  const key = 'values.' + (valueNames[k] ?? k);
  ok(F[key] && F[key][0] === off, `values ${k}: ours ${off}, firmware ${F[key]?.[0]}`);
}
for (const [k, off] of Object.entries(T.OFFSETS.remote)) {
  const key = 'remote.' + (k === 'playlistPos' ? 'song.playlistPos' : k);
  ok(F[key] && F[key][0] === off, `remote ${k}: ours ${off}, firmware ${F[key]?.[0]}`);
}
const S = layout.sizes;
ok(S.strInstrument === T.L.instrument && S.strInstrumentFile === T.L.ptiHeader, 'instrument sizes');
ok(S.strPattern === T.L.pattern && S.strTrack === T.L.track && S.strStep === T.L.step, 'pattern sizes');
ok(F['pattern.track'][0] === T.L.patternTracks, 'pattern tracks offset');
ok(S.strProjectFile === T.L.projectFile && F['projectFile.crc'][0] === T.L.projectData, 'project sizes');
ok(S.strEnv === T.L.env && S.strEnvBasedLfo === T.L.lfo, 'envelope and LFO sizes');
ok(S.strMtValues === T.L.values && S.strMidiInstr === 16 && S.SynthPartSettings === 64, 'values sizes');
ok(F['instrumentFile.instrumentDataAndHeader.instrument'][0] === 16 && F['projectFile.projectDataAndHeader.project'][0] === 16,
  'struct data starts after a 16-byte header');
const C = layout.consts;
ok(C.PROJECT_FILE_VERSION === T.PROJECT_FILE_VERSION && C.INSTRUMENT_FILE_VERSION === T.INSTRUMENT_FILE_VERSION &&
  C.PATTERN_FILE_VERSION === T.PATTERN_FILE_VERSION, 'file versions');
ok(C.k16TracksPatternSize_v5 === T.L.patternV5x16 && C.k12TracksPatternSize_v5 === T.L.patternV5x12 &&
  C.k12TracksPatternSize === T.L.patternV6x12, 'old pattern sizes');
ok(C.MAX_SLICE_NUMBER === T.MAX_SLICES && C.FIRST_BEAT_SLICE_NOTE === T.FIRST_BEAT_SLICE_NOTE &&
  C.MAXSTEP + 1 === T.STEPS && C.kSampleInstrumentsCount === T.SAMPLE_INSTRUMENTS, 'limits');

// 2. Defaults match the firmware's own bytes ----------------------------------------------------
ok(hex(T.encodeInstrument(T.defaultInstrument())) === layout.defaultInstrumentHex,
  'default instrument bytes = firmware defaultInstrumentParams');
{
  const proj = T.writeProject({ playlist: [] });
  const ours = proj.subarray(16 + T.OFFSETS.remote.values, 16 + T.OFFSETS.remote.values + T.L.values);
  const fw = Buffer.from(layout.defaultValuesHex, 'hex');
  const [sp, spLen] = F['values.synthPart'];
  const diffs = [];
  for (let i = 0; i < fw.length; i++) if (ours[i] !== fw[i] && !(i >= sp && i < sp + spLen)) diffs.push(i);
  ok(diffs.length === 0, `default project values differ from getDefaultValues() at bytes ${diffs.slice(0, 12)}`);
}

// 3. Round trips --------------------------------------------------------------------------------
{
  const n = 1000;
  const left = Int16Array.from({ length: n }, (_, i) => Math.round(20000 * Math.sin(i / 7)));
  const right = Int16Array.from({ length: n }, (_, i) => -left[i]);
  const ins = { fileName: '001 Grand Piano', playMode: T.PLAY_MODE.loopForward, loopPoint1: 30000, loopPoint2: 60000, volume: 60 };
  for (const r of [null, right]) {
    const pti = T.writePti(ins, left, r);
    ok(pti.length === 392 + n * 2 * (r ? 2 : 1), 'pti size');
    const back = T.readPti(pti);
    ok(back.crcOk === true, 'pti CRC');
    ok(back.instrument.length === n && back.instrument.fileName === ins.fileName && back.instrument.isActive === 1, 'pti fields');
    ok(back.instrument.loopPoint2 === 60000 && back.instrument.playMode === 1 && back.instrument.volume === 60, 'pti playback fields');
    ok(hex(back.left) === hex(left) && (r ? hex(back.right) === hex(right) : back.right === null), `pti audio ${r ? 'stereo' : 'mono'}`);
    ok(hex(T.encodeInstrument(back.instrument)) === hex(pti.subarray(16, 388)), 'pti re-encode');
  }
}
{
  const p = T.emptyPattern(64);
  p.tracks[0].steps[0] = { note: 60, instrument: 2, fx: [{ type: T.FX.VOLUME, value: 80 }, { type: 0, value: 0 }], volume: 90, micromove: 25 };
  p.tracks[9].steps[127] = { note: T.NOTE_OFF, instrument: 49, fx: [{ type: 0, value: 0 }, { type: T.FX.TEMPO, value: 60 }], volume: -1, micromove: -1 };
  const v6 = T.writePattern(p);
  ok(v6.length === T.L.pattern, 'pattern v6 size');
  const b6 = T.readPattern(v6);
  ok(b6.crcOk === true && b6.savedTracks === 16 && b6.tracks[0].length === 64, 'pattern v6 header');
  ok(JSON.stringify(b6.tracks) === JSON.stringify(p.tracks), 'pattern v6 round trip');
  ok(hex(T.writePattern(b6)) === hex(v6), 'pattern v6 re-write');
  for (const tracks of [16, 12]) {
    const v5 = T.writePattern(p, { version: 5, tracks });
    ok(v5.length === (tracks === 16 ? T.L.patternV5x16 : T.L.patternV5x12), `pattern v5 x${tracks} size`);
    const b5 = T.readPattern(v5);
    ok(b5.tracks[0].steps[0].note === 60 && b5.tracks[0].steps[0].volume === -1 && b5.tracks[0].steps[0].fx[0].value === 80, `pattern v5 x${tracks} step`);
    ok(tracks === 12 ? b5.tracks[9].steps[127].note === T.NOTE_OFF : true, 'pattern v5 MIDI track');
  }
}
{
  const proj = T.writeProject({ name: 'GM Test', tempo: 97.5, playlist: [1, 2, 2, 3], trackNames: ['Piano', 'Bass'] });
  ok(proj.length === T.L.projectFile, 'project size');
  const back = T.readProject(proj);
  ok(back.crcOk === true && back.name === 'GM Test' && back.tempo === 97.5, 'project fields');
  ok(JSON.stringify(back.playlist) === '[1,2,2,3]' && back.trackNames[0] === 'Piano' && back.trackNames[2] === 'Track 3', 'project song and names');
  ok(hex(T.writeProject(back)) === hex(proj), 'project re-write from raw');
  ok(back.snapToZero === 1 && back.maxTracksMode === 3, 'project defaults');
}

// 4. Points, names, folder ----------------------------------------------------------------------
for (const len of [1000, 44100, 88200, 300001]) {
  for (const frame of [0, 1, Math.floor(len / 3), len - 1]) {
    const { point, frame: got } = T.frameToPoint(frame, len);
    ok(T.pointToFrame(point, len) === got, 'frameToPoint consistent');
    ok(Math.abs(got - frame) <= Math.ceil(len / 65535), `frame ${frame} of ${len} reachable within one step (got ${got})`);
  }
}
ok(T.pointToFrame(65535, 44100) === 44100, 'end point is the last frame + 1');
ok(T.instrumentFileName(1, '001 Grand Piano') === '1 001 Grand Piano.pti', 'instrument file name');
ok(T.patternFileName(7) === 'pattern_07.mtp' && T.patternFileName(123) === 'pattern_123.mtp', 'pattern file name');
{
  const files = T.projectFolder({ name: 'GM Test' }, { 1: T.emptyPattern() },
    [{ slot: 1, name: '001 Grand Piano', bytes: T.writePti({}, new Int16Array(10)) }]);
  ok(files.map((f) => f.path).join('|') ===
    'Projects/GM Test/project.mt|Projects/GM Test/patterns/pattern_01.mtp|Projects/GM Test/instruments/1 001 Grand Piano.pti', 'project folder');
}

console.log(`${checks - fails}/${checks} checks passed`);
process.exit(fails ? 1 : 0);
