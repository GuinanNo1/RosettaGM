// The sampled set in the firmware itself (circuit2minitrax/standard.wasm):
//   node m-vave/fm-1/tests/m2mt_sampled_check.mjs [out.wav]
// A song's file with a sample on every part is opened on a fresh FM-1: each part alone plays its notes in tune, a held note
// goes round its loop, the drums play the samples the kit says, and two synths can stand beside two samples.
// out.wav: that song as the FM-1 plays it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseMidi, inMainMeter } from '../../../novation/circuit/js/midifile.js';
import * as F from '../js/mtx-format.js';
import * as M from '../js/m2mt-core.js';
import * as S from '../js/m2mt-sampled.js';
import { finish, trackPairs, patchBytes, projectName } from '../js/m2mt-fw.js';
import { Firmware } from '../circuit2minitrax/js/firmware.js';
import { readMtx } from '../circuit2minitrax/js/standard.js';
import { PANEL_BTN } from '../circuit2minitrax/js/vendor/fm1panel.js';
import { song as testSong } from './sampled-song.mjs';

const at = (...f) => path.join(path.dirname(fileURLToPath(import.meta.url)), '..', ...f), json = (f) => JSON.parse(fs.readFileSync(f));
const wasm = fs.readFileSync(at('circuit2minitrax/standard.wasm')), gm = json(at('data/minitraxgm.json')), kit = json(at('data/minitraxgm-kit.json'));
const programs = json(at('../../polyend/tracker/data/trackergm.json')).programs, patches = json(at('../../novation/circuit/tracksgm/tracksgm_v2_patches.json')).patches.map((p) => patchBytes(p.data));
const base = new Uint8Array(fs.readFileSync(at('data/minitrax-base.mtx'))), blank = () => F.readMtx(base.slice().buffer);
let bad = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok    ' : 'FAILED'} ${what}`); if (!ok) bad++; };

async function make(song, { assign = M.defaultAssign(song), synths = [], rate = S.QUALITY, drumRate = S.QUALITY } = {}) {
  const b = blank(), r = M.arrange(song, { assign, kit }), mix = M.defaultMix(song, assign), pcs = [0, 1, 2, 3].map((k) => M.defaultProgram(song, assign, k));
  const sampled = Object.fromEntries([0, 1, 2, 3].filter((k) => r.notes[k] && !synths.includes(k)).map((k) => {
    const p = programs[pcs[k]], zone = S.pickZone(p, M.partsOn(song, assign, k).flatMap((s) => s.notes.map((n) => n.note)));
    const cut = S.cutSound(new Uint8Array(fs.readFileSync(at('../../teenage-engineering/ep/pack/EP_GM', p.file))), zone);
    return [k, { smp: S.store(p.name, cut, rate), pairs: (place) => S.sampledPairs({ place, cut, release: p.release, level: mix[k].level }) }];
  }));
  const sounds = pcs.map((pc) => gm.sounds[pc]), { mtx, pairs } = M.buildMtx(M.emptyBase(b), b, { r, slots: [0], sounds, order: gm.order, mix, tempo: song.tempo, sampled, kitBank: F.bankOf(b).map((s) => S.thinner(s, drumRate)) });
  const tracks = sounds.map((sound, k) => (r.notes[k] ? pairs[k] ?? trackPairs({ sound, patch: k < 2 ? patches[sound.program - 1] : null, level: mix[k].level }) : []));
  return finish(wasm, mtx, { 0: { name: projectName('Sampled'), tracks } }, 0);
}
async function play(file, secs) {
  const { ex } = await Firmware.start(wasm, readMtx(file)).then((fw) => { fw.run('wait 300'); return fw; }), out = [0, 1].map(() => new Float32Array(Math.ceil(secs * 44100 / 128) * 128));
  ex.web_buttons(1 << PANEL_BTN.PLAY);
  for (let i = 0; i < out[0].length; i += 128) {
    if (i === 1280) ex.web_buttons(0);
    ex.web_render(128);
    out[0].set(new Float32Array(ex.memory.buffer, ex.web_out_l(), 128), i); out[1].set(new Float32Array(ex.memory.buffer, ex.web_out_r(), 128), i);
  }
  return out;
}
const mono = ([l, r]) => l.map((v, i) => (v + r[i]) / 2);
const db = (x, a = 0, b = x.length) => { let e = 0; for (let i = Math.round(a); i < Math.round(b); i++) e += x[i] * x[i]; return 10 * Math.log10(e / (b - a) + 1e-12); };
// how much of a note's first four harmonics is in x from a (half a second), dB over the same a quarter tone off (a semitone
// for low notes: half a second can't tell less)
const bin = (x, a, n, hz) => { let c = 0, s = 0; for (let i = 0; i < n; i++) { const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n), t = 2 * Math.PI * hz * i / 44100; c += x[a + i] * w * Math.cos(t); s += x[a + i] * w * Math.sin(t); } return c * c + s * s; };
const tuned = (x, a, note, n = 22050) => { const f = 440 * 2 ** ((note - 69) / 12), off = 2 ** (1 / (note < 45 ? 12 : 24)), sum = (k) => [1, 2, 3, 4].reduce((e, h) => e + bin(x, Math.round(a), n, f * h * k), 0); return 10 * Math.log10(sum(1) / Math.max(sum(off), sum(1 / off))); };
const one = (program, notes, drum = false) => ({ ppq: 96, timeSig: { num: 4, den: 4 }, tempo: 120, sources: [{ id: 'a', name: 'a', program, channel: drum ? 9 : 0, isDrum: drum, cc: {}, range: [Math.min(...notes.map((n) => n.note)), 127], notes }] });

// ---------- notes, chords, loops ----------
for (const [pc, name] of [[0, 'piano'], [48, 'strings'], [33, 'bass'], [73, 'flute'], [19, 'church organ']]) {
  const low = pc === 33 ? 33 : 55, notes = [low, low + 7, low + 12, low + 19];
  const x = mono(await play((await make(one(pc, notes.map((note, i) => ({ tick: 96 * 2 * i, dur: 180, note, vel: 100 }))))).file, 4.2));
  const t = notes.map((n, i) => tuned(x, 44100 * (i + 0.12), n));
  check(Math.min(...t) > 8, `${name}: ${notes.join(', ')} are in tune (${t.map((v) => v.toFixed(0)).join(', ')} dB over just off)`);
}
{
  const x = mono(await play((await make(one(48, [60, 64, 67, 72].map((note) => ({ tick: 0, dur: 96 * 8, note, vel: 100 }))))).file, 5)), early = db(x, 44100, 88200), late = db(x, 44100 * 2.8, 44100 * 3.8), after = db(x, 44100 * 4.7, 44100 * 5);
  check(Math.abs(early - late) < 3 && [60, 64, 67, 72].every((n) => tuned(x, 44100 * 3, n) > 8), `a four-note chord of strings held for four seconds stays (${early.toFixed(1)}, then ${late.toFixed(1)} dB)`);
  check(after < late - 15, `and stops when it is let go (${after.toFixed(1)} dB)`);
}
// ---------- the drums are the kit's ----------
{
  const bright = (x) => { let c = 0, e = 1e-12; for (let i = 1; i < x.length; i++) { e += x[i] ** 2; c += (x[i] - x[i - 1]) ** 2; } return c / e; }, bank = F.bankOf(blank()), want = {}, got = {};
  for (const note of [36, 38, 42, 49]) {
    const i = kit.notes[note].sample, n = Math.round(0.35 * bank[i].rate);
    want[note] = bright(S.heard(bank[i]).subarray(0, n)) * (bank[i].rate / 44100) ** 2;
    got[note] = bright(mono(await play((await make(one(0, [{ tick: 0, dur: 24, note, vel: 100 }], true))).file, 0.4)));
  }
  const far = Object.keys(want).map((k) => Math.abs(Math.log2(got[k] / want[k])));
  check(Math.max(...far) < 1.3, `kick, snare, hat and crash play their own samples (brightness ${Object.keys(want).map((k) => `${got[k].toFixed(3)} for ${want[k].toFixed(3)}`).join(', ')})`);
}
// ---------- a song ----------
{
  const song = inMainMeter(parseMidi(testSong().buffer)), all = await make(song), secs = 8 * 240 / 104, out = await play(all.file, secs + 1), x = mono(out);
  const silent = Array.from({ length: 8 }, (_, b) => db(x, b * 240 / 104 * 44100, (b + 1) * 240 / 104 * 44100)).filter((v) => v < -35).length;
  check(!silent, `the song plays all through (${db(x).toFixed(1)} dB, file ${Math.round(all.file.length / 1024)} KB, samples ${Math.round(all.bank.length / 1024)} KB)`);
  const peak = Math.max(...out.map((c) => c.reduce((m, v) => Math.max(m, Math.abs(v)), 0)));
  check(peak < 1, `without clipping (peak ${(20 * Math.log10(peak)).toFixed(1)} dB)`);
  const mixed = await make(song, { synths: [0, 1] }), y = mono(await play(mixed.file, 5));
  check(db(y) > -35 && mixed.bank.length < all.bank.length, `two synths beside two samples (${db(y).toFixed(1)} dB)`);
  const thin = await make(song, { rate: 8000, drumRate: 8000 });
  check(thin.bank.length < all.bank.length * 0.45 && Math.abs(db(mono(await play(thin.file, 5))) - db(x, 0, 5 * 44100)) < 3, `at the lowest quality: ${Math.round(thin.bank.length / 1024)} KB, as loud`);
  if (process.argv[2]) {
    const n = out[0].length, g = 0.89 / peak, w = Buffer.alloc(44 + 4 * n);
    w.write('RIFF', 0); w.writeUInt32LE(36 + 4 * n, 4); w.write('WAVEfmt ', 8); [[16, 4], [1, 2], [2, 2], [44100, 4], [176400, 4], [4, 2], [16, 2]].reduce((o, [v, s]) => { if (s === 4) w.writeUInt32LE(v, o); else w.writeUInt16LE(v, o); return o + s; }, 16);
    w.write('data', 36); w.writeUInt32LE(4 * n, 40);
    for (let i = 0; i < n; i++) for (const c of [0, 1]) w.writeInt16LE(Math.round(out[c][i] * g * 32767), 44 + 4 * i + 2 * c);
    fs.writeFileSync(process.argv[2], w); fs.writeFileSync(process.argv[2].replace(/\.wav$/, '.mtxpack'), all.file);
  }
}
console.log(bad ? `${bad} failed` : 'all good');
process.exit(bad ? 1 : 0);
