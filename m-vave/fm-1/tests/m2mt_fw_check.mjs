// MIDI2MiniTrax's files in the firmware itself (circuit2minitrax/standard.wasm, no checkout needed):
//   node m-vave/fm-1/tests/m2mt_fw_check.mjs [song.mid ...]
// Every MiniTraxGM sound is heard on the basic synth and on the Circuit engine, at about the same level; a song with two
// projects is finished, opened again from its file alone and played, from its start and from a part inside it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseMidi, inMainMeter } from '../../../novation/circuit/js/midifile.js';
import { SONGS } from '../../../tests/meter-songs.mjs';
import * as F from '../js/mtx-format.js';
import * as M from '../js/m2mt-core.js';
import { finish, trackPairs, patchBytes, projectName, CIRCUIT_TRACKS } from '../js/m2mt-fw.js';
import { Firmware } from '../circuit2minitrax/js/firmware.js';
import { readMtx } from '../circuit2minitrax/js/standard.js';
import { PANEL_BTN } from '../circuit2minitrax/js/vendor/fm1panel.js';

const at = (...f) => path.join(path.dirname(fileURLToPath(import.meta.url)), '..', ...f), json = (f) => JSON.parse(fs.readFileSync(f));
const wasm = fs.readFileSync(at('circuit2minitrax/standard.wasm')), gm = json(at('data/minitraxgm.json')), kit = json(at('data/minitraxgm-kit.json'));
const patches = json(at('../../novation/circuit/tracksgm/tracksgm_v2_patches.json')).patches.map((p) => patchBytes(p.data));
const base = new Uint8Array(fs.readFileSync(at('data/minitrax-base.mtx'))), blank = () => F.readMtx(base.slice().buffer);
let bad = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok    ' : 'FAILED'} ${what}`); if (!ok) bad++; };

/** the page's own steps. circuit: [bool] by track */
async function make(song, { programs, circuit = [true, true], max = 1, slots = [0, 1, 2], assign = M.defaultAssign(song), r = M.arrange(song, { assign, kit, max }), into = null, songs = {} }) {
  const b = blank(), mix = M.defaultMix(song, assign), sounds = [0, 1, 2, 3].map((k) => gm.sounds[programs?.[k] ?? M.defaultProgram(song, assign, k)]);
  const { mtx } = M.buildMtx(into ?? M.emptyBase(b), b, { r, slots, sounds, order: gm.order, mix, tempo: song.tempo });
  const tracks = sounds.map((sound, k) => (r.notes[k] ? trackPairs({ sound, patch: k < CIRCUIT_TRACKS && circuit[k] ? patches[sound.program - 1] : null, level: mix[k].level }) : []));
  const all = { ...songs, ...Object.fromEntries(r.projects.map((_, i) => [slots[i], { name: projectName('Test song', r.projects.length > 1 ? i + 1 : 0), tracks }])) };
  return { ...await finish(wasm, mtx, all, slots[0]), r, mtx, songs: all };
}
/** PLAY on a fresh FM-1 with this file: its sound (left and right, summed) */
async function play(file, slot, secs) {
  const fw = await Firmware.start(wasm, readMtx(file)), { ex } = fw, out = new Float32Array(Math.ceil(secs * 44100 / 128) * 128);
  if (slot) { fw.run('wait 300'); fw.run(`projload ${slot}`); }
  fw.run('wait 300');
  ex.web_buttons(1 << PANEL_BTN.PLAY);
  for (let i = 0; i < out.length; i += 128) {
    if (i === 1280) ex.web_buttons(0);
    ex.web_render(128);
    const l = new Float32Array(ex.memory.buffer, ex.web_out_l(), 128), q = new Float32Array(ex.memory.buffer, ex.web_out_r(), 128);
    for (let j = 0; j < 128; j++) out[i + j] = (l[j] + q[j]) / 2;
  }
  return out;
}
const db = (x, a = 0, b = x.length) => { let e = 0; for (let i = a; i < b; i++) e += x[i] * x[i]; return 10 * Math.log10(e / (b - a) + 1e-12); };
const loudest = (x) => { let m = -120; for (let i = 0; i + 8820 <= x.length; i += 2205) m = Math.max(m, db(x, i, i + 8820)); return m; };

// ---------- every sound, one note ----------
{
  const levels = { basic: [], circuit: [] }, quiet = [];
  for (let n = 0; n < 128; n++) for (const [kind, k] of [['basic', 2], ['circuit', n % 2]]) {
    const song = { ppq: 96, timeSig: { num: 4, den: 4 }, tempo: 120, sources: [{ id: 'a', name: 'a', program: n, channel: 0, isDrum: false, cc: {}, range: [60, 60], notes: [{ tick: 0, dur: 180, note: 60, vel: 100 }] }] };
    const { file } = await make(song, { assign: { a: k } }), v = loudest(await play(file, 0, 1.4));
    levels[kind].push(v);
    if (v < -45) quiet.push(`${n + 1} ${kind} ${v.toFixed(0)} dB`);
  }
  const mid = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
  check(!quiet.length, `all 128 sounds are heard on both synths${quiet.length ? `, but not ${quiet.join(', ')}` : ''}`);
  check(Math.abs(mid(levels.basic) - mid(levels.circuit)) < 2, `the two synths are as loud: ${mid(levels.basic).toFixed(1)} and ${mid(levels.circuit).toFixed(1)} dB in the middle`);
}

// ---------- songs ----------
const songs = process.argv.slice(2).length ? process.argv.slice(2).map((f) => [path.basename(f), new Uint8Array(fs.readFileSync(f)).buffer]) : ['plain-4-4', 'plain-12-8'].map((k) => [k, SONGS[k].bytes.buffer ?? SONGS[k].bytes]);
for (const [name, bytes] of songs) {
  const song = inMainMeter(parseMidi(bytes)), a = await make(song, { max: 3 }), { r } = a, secs = (r.block * 15) / song.tempo;
  const fw = await Firmware.start(wasm, readMtx(a.file));
  check(r.projects.every((_, i) => fw.project(i + 1) === projectName('Test song', r.projects.length > 1 ? i + 1 : 0)), `${name}: ${r.projects.length} project(s), by their names (${r.projects.map((_, i) => fw.project(i + 1)).join(", ")})`);
  const x = await play(a.file, 0, Math.min(12, secs * 2));
  check(db(x) > -45, `${name}: it opens on the song and plays (${db(x).toFixed(1)} dB)`);
  if (r.count > 1) {
    const from = await play((await make(song, { r: M.fromBlock(r, 1) })).file, 1, secs), whole = await play(a.file, 1, secs * 2), n = Math.round(secs * 44100);
    const d = Math.abs(db(from) - db(whole, n, 2 * n));
    check(d < 1.5, `${name}: from its second part it sounds as the whole song does there (${d.toFixed(1)} dB apart)`);
  }
  if (r.projects.length < 3) {           // another song beside it
    const two = await make(song, { max: 1, slots: [2], into: a.mtx, songs: a.songs }), f2 = await Firmware.start(wasm, readMtx(two.file));
    check(f2.project(1) !== null && f2.project(3) !== null, `${name}: a second song beside the first`);
    const one = await play(two.file, 1, 3), before = await play(a.file, 1, 3);
    check(Math.abs(db(one) - db(before)) < 0.5, `${name}: the first one sounds the same after that`);
  }
}
console.log(bad ? `${bad} failed` : 'all good');
process.exit(bad ? 1 : 0);
