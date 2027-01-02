#!/usr/bin/env node
// SPDX-License-Identifier: MPL-2.0
// The sampled set as the FM-1 plays it, by the firmware in WebAssembly: audio/sampled/NNN.mp3 (the phrases of
// make_minitraxgm_previews.py), the three demo songs of make_minitraxgm_test.py as audio/sampled/demo-NAME.mp3, and those
// songs as a MiniTrax Pack, pack/MiniTraxGM-sampled-demo.mtxpack.
//   MINITRAX=~/fm1-minitrax node make_sampled_previews.mjs [--only 1,5] [--demos] [--sizes]
// --sizes: what each instrument takes of the FM-1's sample memory, with its phrase's recording, in data/minitraxgm-sampled.json.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as F from '../js/mtx-format.js';
import * as M from '../js/m2mt-core.js';
import * as S from '../js/m2mt-sampled.js';
import { finish } from '../js/m2mt-fw.js';
import { Firmware } from '../circuit2minitrax/js/firmware.js';
import { readMtx } from '../circuit2minitrax/js/standard.js';
import { PANEL_BTN } from '../circuit2minitrax/js/vendor/fm1panel.js';

const here = path.dirname(fileURLToPath(import.meta.url)), at = (...f) => path.join(here, '..', ...f), json = (f) => JSON.parse(fs.readFileSync(f));
const wasm = fs.readFileSync(at('circuit2minitrax/standard.wasm')), gm = json(at('data/minitraxgm.json')), kit = json(at('data/minitraxgm-kit.json'));
const programs = json(at('../../polyend/tracker/data/trackergm.json')).programs, baseBytes = new Uint8Array(fs.readFileSync(at('data/minitrax-base.mtx')));
const blank = () => F.readMtx(baseBytes.slice().buffer), TICK = 24, GAIN = -2, KIT_RATE = 22050;
const args = process.argv.slice(2), only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',').map(Number) : args.includes('--demos') || args.includes('--sizes') ? [] : gm.sounds.map((s) => s.program);

// the phrases and the songs, from the Python tools that made the synthesised set's: { phrases: { n: [[step, steps, velocity, notes]] }, songs }
const src = JSON.parse(execFileSync('python3', ['-c', `
import json, sys
sys.path.insert(0, sys.argv[1])
import make_minitraxgm_previews as p, make_minitraxgm_test as t
t.song = lambda bpm, tracks, hits, length=64: dict(tracks=tracks, hits=hits)
print(json.dumps(dict(phrases={n: p.phrase(n) for n in range(1, 129)}, songs=[dict(name=n, bpm=b, **s) for n, b, s in t.songs()])))`, here], { maxBuffer: 1 << 26 }));

/** tracks: [[program, level, pan, events]]; hits: { GM drum: [[step, velocity]] } -> a song as midifile.js reads one */
function songOf(bpm, tracks, hits = {}) {
  const part = (id, program, notes, isDrum) => ({ id, name: id, program: program - 1, channel: isDrum ? 9 : +id, isDrum, cc: {}, range: [Math.min(...notes.map((n) => n.note)), Math.max(...notes.map((n) => n.note))], notes });
  const sources = tracks.map(([n, , , ev], i) => part(String(i), n, ev.flatMap(([s, len, vel, ns]) => ns.map((note) => ({ tick: s * TICK, dur: Math.round(len * TICK), note, vel }))), false));
  const beats = Object.entries(hits).flatMap(([n, hs]) => hs.map(([s, vel]) => ({ tick: s * TICK, dur: 12, note: +n, vel }))).sort((a, b) => a.tick - b.tick);
  if (beats.length) sources.push(part('9', 1, beats, true));
  return { ppq: 4 * TICK, timeSig: { num: 4, den: 4 }, tempo: bpm, sources };
}
/** the song in project `slot` of `base`, every part sampled -> what finish() wants for it */
function put(base, slot, song, tracks, rate) {
  const on = M.defaultAssign(song), r = M.arrange(song, { assign: on, kit });
  const b = blank(), mix = M.defaultMix(song, on), sampled = {}, sounds = [0, 1, 2, 3].map(() => gm.sounds[0]);
  for (let k = 0; k < 4; k++) {
    const part = M.partsOn(song, on, k)[0];
    if (!part) continue;
    const t = tracks[+part.id], p = programs[t[0] - 1], zone = S.pickZone(p, part.notes.map((n) => n.note)), cut = S.cutSound(new Uint8Array(fs.readFileSync(at('../../teenage-engineering/ep/pack/EP_GM', p.file))), zone);
    Object.assign(mix[k], { level: t[1], pan: t[2] });
    sounds[k] = gm.sounds[t[0] - 1];
    sampled[k] = { smp: S.store(p.name, cut, rate), pairs: (place) => S.sampledPairs({ place, cut, release: p.release, level: t[1] }) };
  }
  const { pairs } = M.buildMtx(base, b, { r, slots: [slot], sounds, order: gm.order, mix, tempo: song.tempo, sampled, kitBank: F.bankOf(b).map((s) => S.thinner(s, KIT_RATE)), loop: true });
  return [0, 1, 2, 3].map((k) => pairs[k] ?? []);
}
async function play(file, slot, secs) {
  const fw = await Firmware.start(wasm, readMtx(file)), { ex } = fw, out = Buffer.alloc(Math.ceil(secs * 44100 / 128) * 1024);
  fw.run('wait 300'); fw.run(`projload ${slot + 1}`); fw.run('wait 300');
  ex.web_buttons(1 << PANEL_BTN.PLAY);
  for (let i = 0; i < out.length / 1024; i++) {
    if (i === 10) ex.web_buttons(0);
    ex.web_render(128);
    const l = new Float32Array(ex.memory.buffer, ex.web_out_l(), 128), r = new Float32Array(ex.memory.buffer, ex.web_out_r(), 128);
    for (let k = 0; k < 128; k++) { out.writeFloatLE(l[k], i * 1024 + 8 * k); out.writeFloatLE(r[k], i * 1024 + 8 * k + 4); }
  }
  return out;
}
const mp3 = (pcm, name, opts) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'f32le', '-ar', '44100', '-ac', '2', '-i', 'pipe:0', ...opts, '-c:a', 'libmp3lame', at('audio/sampled', name)], { input: pcm });

fs.mkdirSync(at('audio/sampled'), { recursive: true });
for (const n of only) {
  const ev = src.phrases[n], tracks = [[n, 100, 64, ev]], end = Math.max(...ev.map(([s, len]) => s + len)), base = M.emptyBase(blank());
  const set = put(base, 0, songOf(100, tracks), tracks, S.QUALITY), { file } = await finish(wasm, base, { 0: { name: 'clip', tracks: set } }, 0);
  mp3(await play(file, 0, end * 0.15 + 1.5), `${String(n).padStart(3, '0')}.mp3`, ['-ac', '1', '-b:a', '56k', '-af', `volume=${GAIN}dB,afade=t=in:d=0.005,silenceremove=start_periods=1:start_threshold=-60dB:stop_periods=1:stop_duration=0.4:stop_threshold=-62dB`]);
}
if (args.includes('--demos') || !args.length) {
  for (const rate of S.QUALITIES.slice(1)) {
    const base = M.emptyBase(blank()), songs = {};
    try { src.songs.forEach((s, i) => { songs[i] = { name: s.name, tracks: put(base, i, songOf(s.bpm, s.tracks, s.hits), s.tracks, rate) }; }); } catch (e) { console.log(`at ${rate} Hz: ${e.message}`); continue; }
    const { file, bank } = await finish(wasm, base, songs, 0);
    fs.writeFileSync(at('pack/MiniTraxGM-sampled-demo.mtxpack'), file);
    console.log(`three songs: instruments at ${rate} Hz, samples ${Math.round(bank.length / 1024)} KB`);
    for (const [i, s] of src.songs.entries()) mp3(await play(file, i, 2 * 16 * 60 / s.bpm), `demo-${s.name.toLowerCase()}.mp3`, ['-b:a', '128k', '-af', 'volume=-5.4dB,alimiter=limit=0.95']);
    break;
  }
}
if (args.includes('--sizes') || !args.length) {
  const kb = gm.sounds.map(({ program: n }) => {
    const p = programs[n - 1], zone = S.pickZone(p, src.phrases[n].flatMap((e) => e[3]));
    return Math.max(1, Math.round(S.roomOf(S.store(p.name, S.cutSound(new Uint8Array(fs.readFileSync(at('../../teenage-engineering/ep/pack/EP_GM', p.file))), zone), S.QUALITY)) / 1024));
  });
  fs.writeFileSync(at('data/minitraxgm-sampled.json'), `${JSON.stringify({ rate: S.QUALITY, kb })}\n`);
}
