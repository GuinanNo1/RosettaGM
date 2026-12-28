// EP2m8, both ways.
//   node dirtywave/m8/tests/e2m8_check.mjs [project.ppak | m8 bundle.zip | song.m8s ...] [--out FOLDER]
// A made-up EP project with one of everything always runs: what its pads play is checked against sums done by hand, then it goes to the M8 and
// back, and each stage must sound like the one before (level of every eighth of a second). So does a small M8 song. Files named are extra.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as P from '../../../teenage-engineering/ep/js/epproject.js';
import { writeTar } from '../../../teenage-engineering/ep/js/eptar.js';
import { templateFromData } from '../../../teenage-engineering/ep/js/rhythm2ep.js';
import { writeZip } from '../../../novation/circuit/js/vendor/zip.js';
import * as F from '../js/m8-format.js?v=20261228e';
import * as G from '../js/m8-song.js?v=20261228e';
import { filesOf } from '../js/t2m8-core.js?v=20261228e';
import * as E from '../js/e2m8-core.js?v=20261228e';
import * as M from '../js/m82e-core.js?v=20261228e';

const here = path.dirname(fileURLToPath(import.meta.url)), repo = path.join(here, '../../..');
const args = process.argv.slice(2), outAt = args.indexOf('--out'), out = outAt < 0 ? null : args[outAt + 1], extra = args.filter((a, i) => a !== '--out' && (outAt < 0 || i !== outAt + 1));
const json = (f) => JSON.parse(fs.readFileSync(path.join(repo, f), 'utf8'));
const gm = json('polyend/tracker/data/trackergm.json'), m8Template = await F.readTemplate(json('dirtywave/m8/data/m8-template.json')), epTemplate = templateFromData(json('teenage-engineering/ep/data/ep40-template.json'));
const get = async (f) => new Uint8Array(fs.readFileSync(path.join(repo, f.startsWith('kits/') ? 'polyend/tracker/pack' : 'teenage-engineering/ep/pack/EP_GM', f)));
let bad = 0, done = 0;
const check = (ok, what) => { done++; if (!ok) { bad++; console.log(`FAILED  ${what}`); } return ok; };
const near = (a, b, by, what) => check(Math.abs(a - b) <= by, `${what}: ${a}, not ${b}`);
const save = (list) => { if (out) for (const f of list) { const at = path.join(out, f.name); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, f.data); } };
const asFiles = (list) => list.map((f) => ({ path: f.name, bytes: async () => f.data }));
const buf = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length);

// ---------- comparing two arrangements by their sound ----------
const SR = 11025, WIN = Math.round(SR / 8);
const levels = (arr) => { const [l, r] = G.mixdown(arr, { rate: SR }), g = G.gainOfMix(arr), o = []; for (let i = 0; i + WIN <= l.length; i += WIN) { let s = 0, t = 0; for (let k = i; k < i + WIN; k++) { s += l[k] ** 2; t += r[k] ** 2; } o.push(10 * Math.log10((s * g * g) / WIN + 1e-7), 10 * Math.log10((t * g * g) / WIN + 1e-7)); } return o; };
/** The part of the song (0 to 1) that is within 2 dB once the two are at the same level overall, and the mean difference in dB. */
function alike(a, b) {
  const x = levels(a), y = levels(b), d = [];
  for (let i = 0; i < Math.min(x.length, y.length); i++) if (Math.max(x[i], y[i]) > -45) d.push(y[i] - x[i]);
  const mid = [...d].sort((p, q) => p - q)[d.length >> 1] ?? 0;
  return { ok: d.filter((v) => Math.abs(v - mid) < 2).length / Math.max(1, d.length), mean: d.reduce((s, v) => s + Math.abs(v - mid), 0) / Math.max(1, d.length) };
}
const freq = (x, rate) => { let c = 0, a = -1, b = 0; for (let i = 1; i < x.length; i++) if (x[i - 1] < 0 && x[i] >= 0) { const t = i - x[i] / (x[i] - x[i - 1]); if (a < 0) a = t; else { c++; b = t; } } return c ? (c * rate) / (b - a) : 0; };
const told = ({ ok, mean }) => `${(ok * 100).toFixed(0)}% within 2 dB, ${mean.toFixed(2)} dB apart`;
const toM8 = async (arr, title) => {
  const f = G.finish(arr), b = G.bundleFiles(m8Template, f, title), files = asFiles(b.files), back = [];
  check(f.instruments.length <= 128, `${title}: ${f.instruments.length} instruments`);
  for (const s of M.songsIn(files)) { const m = await M.readM8(files, s); check([...m.samples.values()].every(Boolean), `${title}: every sample is in the bundle`); back.push(m); }
  save(b.files);
  return { f, back };
};

// ---------- an EP project with one of everything ----------
const RATE = 46875;
const sine = (hz, sec, f = () => 0.5) => Float32Array.from({ length: Math.round(RATE * sec) }, (_, i) => f(i / RATE) * Math.sin((2 * Math.PI * hz * i) / RATE));
const wavOf = (x, o = {}) => P.epWav({ channels: 1, rate: RATE, pcm: new Uint8Array(Int16Array.from(x, (v) => Math.round(v * 32767)).buffer), ...o });
function makeProject() {
  const hit = (hz) => sine(hz, 0.4, (t) => 0.8 * Math.exp(-t * 14)), per = RATE / 375, both = new Float32Array(RATE * 2);
  both.set(sine(375, 1)); both.set(sine(750, 1), RATE);                    // a multisample: 375 Hz (root F#4 = 66) for the low keys, 750 Hz (78) for the high ones
  const zone = (from, lo, hi, root, loop) => ({ 'sample.start': from, 'sample.end': from + RATE, 'sample.lokey': lo, 'sample.hikey': hi, 'sound.rootnote': root, 'sound.loopstart': loop ? from + 100 * per : -1, 'sound.loopend': loop ? from + 200 * per : -1 });
  const sounds = [
    [900, 'Kick', wavOf(hit(60))], [901, 'Snare', wavOf(Float32Array.of(...new Float32Array(RATE / 5), ...hit(200)))], [902, 'Hat closed', wavOf(hit(3000))], [903, 'Hat open', wavOf(sine(2500, 1.5, () => 0.3))],
    [904, 'Keys', wavOf(both, { playmode: 'key', tnge: { 'sample.mode': 'multi', regions: [zone(0, 0, 71, 66, true), zone(RATE, 72, 127, 78, true)] } })],
    [905, 'Lead', wavOf(sine(440, 2))], [906, 'Drone', wavOf(sine(220, 0.5))], [907, 'Break', wavOf(Float32Array.of(...sine(500, 1), ...sine(1000, 1)))],
  ];
  // [group, printed pad order, settings, bytes set by hand]
  const long = (n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, 0], f32 = (v) => [...new Uint8Array(Float32Array.of(v).buffer)], pads = [
    [0, 0, { sound: 900 }], [0, 1, { sound: 901, volume: 50 }, { 4: long(RATE / 5), 8: long(RATE / 5) }], [0, 2, { sound: 902 }, { 22: [1] }], [0, 3, { sound: 903, pan: -16 }, { 22: [1] }],
    [1, 0, { sound: 904, mode: 'key', release: 40 }], [1, 1, { sound: 905, mode: 'legato', root: 69, release: 15 }, { 17: [5], 26: [30] }], [1, 2, { sound: 906, mode: 'loop', root: 57, release: 15 }, { 19: [80] }],
    [2, 0, { sound: 907 }, { 21: [1], 12: f32(60) }], [2, 1, { sound: 907 }, { 21: [2], 25: [1] }], [3, 0, { sound: 3 }],
  ], file = new Map();
  for (const [g, i, set, bytes] of pads) { const d = P.padFile(set); for (const [at, v] of Object.entries(bytes ?? {})) d.set(v, +at); file.set(`${g}:${P.PAD_ORDER[i]}`, d); }
  const B = P.TICKS_PER_BEAT, n = (i, beat, note = 60, vel = 127, dur = B / 4) => ({ pos: Math.round(beat * B), pad: P.PAD_ORDER[i], note, vel, dur: Math.round(dur) });
  const patterns = {
    a01: [1, [n(0, 0), n(0, 2), n(1, 1), n(1, 3, 60, 64), n(2, 0.5), n(3, 1.5), n(2, 2 + 1 / 24)]], b01: [2, [n(0, 0, 54, 127, B), n(0, 0, 61, 127, B), n(0, 0, 66, 127, B), n(0, 4, 78, 90, 2 * B), n(1, 2, 69, 127, B), n(1, 2.5, 71, 127, B), n(2, 6, 57, 127, 2 * B)]],
    c01: [1, []], d01: [1, [n(0, 0)]], c02: [2, [n(0, 0, 60, 127, 8 * B), n(1, 4, 60, 127, 4 * B)]],
  };
  const settings = P.settingsFile(epTemplate.settings, 120, { params: [{ [P.GROUP_PARAM.fxSend]: 0.5 }, { [P.GROUP_PARAM.level]: 0.5 }, {}, {}] }), files = [{ name: 'pads' }];
  P.GROUPS.forEach((g, gi) => { files.push({ name: `pads/${g}` }); for (let i = 0; i < 12; i++) files.push({ name: `pads/${g}/p${String(i + 1).padStart(2, '0')}`, data: file.get(`${gi}:${i}`) ?? P.padFile({}) }); });
  files.push({ name: 'patterns' }, ...Object.entries(patterns).map(([k, [bars, l]]) => ({ name: `patterns/${k}`, data: P.patternFile(bars, l) })));
  files.push({ name: 'scenes', data: P.scenesFile(epTemplate.scenes, [[1, 1, 1, 1], [0, 0, 2, 0]], [1, 2, 1]) }, { name: 'settings', data: settings }, { name: 'fx_settings', data: P.fxFile(epTemplate.fx, P.FX.reverb) });
  return writeZip([{ name: '/projects/P01.tar', data: writeTar(files) }, ...sounds.map(([slot, name, data]) => ({ name: `/sounds/${slot} ${name}.wav`, data }))]).arrayBuffer();
}
/** A pad alone, as heard from its first note: { x, rate, hits: [{ at (s), len, amp, pan }] } */
async function alone(ep, label, opts = {}) {
  const key = ep.pads.find((p) => E.padLabel(p) === label).key, c = await E.convert(ep, { gm, get, muted: new Set(ep.pads.map((p) => p.key).filter((k) => k !== key)), ...opts }), rate = 22050, [l, r] = G.mixdown(c.arr, { rate }), g = G.gainOfMix(c.arr), sec = 60 / c.arr.tempo / 24;
  return { c, rate, tracks: c.tracksOf.get(key), from: (a, b) => l.map((v, i) => (v + r[i]) * g).subarray(Math.round(a * rate), Math.round(b * rate)), side: (a, b) => [l, r].map((y) => Math.sqrt(y.subarray(Math.round(a * rate), Math.round(b * rate)).reduce((s, v) => s + v * v, 0))), cells: c.arr.cells.flatMap((m) => [...m.values()]).sort((p, q) => p.step - q.step), sec };
}
const rms = (x) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
{
  const file = await makeProject(), ep = await E.readEp(file, 'One of all'), { scenes, play, lost } = E.scenesOf(ep);
  save([{ name: 'One of all.ppak', data: new Uint8Array(file) }]);
  check(ep.pads.map(E.padLabel).sort().join() === 'A1,A2,A3,A4,B1,B2,B3,C1,C2,D1' && !ep.warnings.length, `pads: ${ep.pads.map(E.padLabel)} ${ep.warnings}`);
  check(play.join() === '0,1,0' && scenes[0].bars === 2 && scenes[0].notes.length === 7 * 2 + 7 + 2 && !lost.empty, `scenes ${play}, ${scenes[0].notes.length} notes: a 1-bar pattern repeats in a 2-bar scene`);
  // Pitches, times and levels, pad by pad. 120 BPM: a beat is 0.5 s.
  const snare = await alone(ep, 'A2'); near(freq(snare.from(0.505, 0.6), snare.rate), 200, 3, 'a trimmed sample starts at its trim'); check(rms(snare.from(0.72, 0.9)) < 0.002, 'and ends there');
  near(20 * Math.log10(rms(snare.from(0.5, 0.6)) / rms(snare.from(1.5, 1.6))), 40 * Math.log10(127 / 64), 0.6, 'velocity 64');
  const keys = await alone(ep, 'B1'), top = keys.from(2.1, 2.9); near(freq(top, keys.rate), 750, 2, 'the high key range'); check(rms(keys.from(2.8, 2.95)) > 0.8 * rms(keys.from(2.1, 2.25)), 'the loop holds'); check(keys.tracks.length >= 3 || keys.cells[0].x.sound.kind === 'chord', `a chord of three on tracks ${keys.tracks}`);
  const lead = await alone(ep, 'B2'); near(freq(lead.from(1.02, 1.24), lead.rate), 440 * 2 ** (5.3 / 12), 3, 'pitch +5 and fine +30'); near(freq(lead.from(1.3, 1.7), lead.rate), 440 * 2 ** (7.3 / 12), 3, 'legato: the next note cuts it');
  const drone = await alone(ep, 'B3'); near(freq(drone.from(3.1, 3.9), drone.rate), 220, 3, 'a looping pad'); check(rms(drone.from(3.7, 3.9)) > 0.2 * rms(drone.from(3.1, 3.3)), 'plays on past its sample');
  const one = await alone(ep, 'C1'), two = await alone(ep, 'C2'); near(freq(one.from(4.05, 4.45), one.rate), 500, 8, 'time-stretched from 60 to 120 BPM, at its own pitch'); near(freq(one.from(4.55, 4.95), one.rate), 1000, 16, 'and twice as fast'); check(rms(one.from(5.1, 5.5)) < 0.002, 'so it is over in a second');
  near(freq(two.from(6.05, 6.9), two.rate), 500, 8, 'two seconds over one bar stay two seconds'); near(freq(two.from(7.1, 7.9), two.rate), 1000, 16, 'to the end');
  const hats = await alone(ep, 'A4'), [left, right] = hats.side(0.75, 1); check(left > 5 * right, `pan hard left: ${left}, ${right}`);
  const c = await E.convert(ep, { gm, get }), piano = await E.convert(ep, { gm, get, sounds: { [ep.pads.find((p) => E.padLabel(p) === 'D1').key]: 'off' } });
  check(c.tracksOf.get(ep.pads.find((p) => E.padLabel(p) === 'A3').key).join() === c.tracksOf.get(ep.pads.find((p) => E.padLabel(p) === 'A4').key).join(), 'pads in a mute group share a track');
  check(c.warnings.length === 1 && /D1 plays a sound that isn't in the backup/.test(c.warnings[0]) && !piano.warnings.length, `a sound that isn't in the backup: ${c.warnings}`);
  check([...c.lost.stretched].sort().join() === 'C1,C2' && [...c.lost.attack].join() === 'B3', 'what is only roughly right is listed');
  const a = await E.convert(ep, { gm, get }), quiet = E.levelDb(50); near(quiet, -30.1, 0.1, 'volume 50');
  check(a.arr.cells.flatMap((m) => [...m.values()]).some((x) => (x.x.sound.of ?? x.x.sound).reverb > 0 || x.x.sound.reverb > 0) && !(await E.convert(ep, { gm, get, effects: false })).arr.cells.flatMap((m) => [...m.values()]).some((x) => x.x.sound.reverb > 0), 'reverb sends, unless they are off');
  // To the M8, and back to an EP.
  const m = await toM8(c.arr, 'One of all'), back = await M.convert(m.back[0], { gm, get }), there = alike(c.arr, back.arr);
  check(there.ok > 0.95 && there.mean < 0.5, `the M8 song sounds the same: ${told(there)}`);
  const w = await M.writeEp(back, epTemplate, { name: 'Back again' }), bytes = await w.blob.arrayBuffer(), ep2 = await E.readEp(bytes, 'Back again'), again = await E.convert(ep2, { gm, get }), twice = alike(back.arr, again.arr);
  save([{ name: 'Back again.ppak', data: new Uint8Array(bytes) }]);
  check(twice.ok > 0.95 && twice.mean < 0.5, `the EP project sounds the same: ${told(twice)}`);
  console.log(`One of everything: ${m.f.instruments.length} M8 instruments, then ${back.pads.length} pads in ${back.scenes} scenes; M8 ${there.mean.toFixed(2)} dB, EP ${twice.mean.toFixed(2)} dB apart`);
}

// ---------- which pads share a track ----------
{
  const part = (key, g, hit, l, o = {}) => ({ key, g, hit, choke: false, events: l.map(([at, len]) => ({ at, end: at + len, step: Math.floor(at / 6) })), ...o }), beats = (k, len, off = 0) => Array.from({ length: k }, (_, i) => [i * 24 + off, len]);
  const twelve = Array.from({ length: 12 }, (_, i) => part(`p${i}`, i >> 2, true, i < 6 ? beats(8, 20) : [[i * 48 + 12, 6]])), units = E.planTracks(twelve);
  check(units.length === 8 && units.flat().length === 12, `12 pads on ${units.length} tracks`);
  check(units.every((u) => u.filter((p) => +p.key.slice(1) < 6).length <= 1), `pads that play together keep apart: ${units.map((u) => u.map((p) => p.key).join('+'))}`);
  check(E.planTracks([part('a', 0, true, beats(4, 9), { choke: true }), part('b', 0, true, beats(4, 9, 12), { choke: true }), part('c', 0, false, beats(4, 9))]).length === 2, 'a mute group is one track');
}

// ---------- an M8 song with the M8's own ways ----------
{
  const tone = F.writeWav({ ch: [sine(441, 0.5)], rate: 44100 }), ins = [{ name: 'Tone', path: 'Samples/tone.wav', loop: false, held: true, release: 0.1 }, { name: 'Bass', path: 'Samples/none.wav' }];
  const p = [[{ row: 0, note: 36, v: 100, ins: 0, fx: [] }, { row: 4, note: 48, v: 127, ins: 0, fx: [[0x1a, 6]] }, { row: 8, note: 36, v: 127, ins: 1, fx: [] }, { row: 12, fx: [[5, 0]] }], [{ row: 0, note: 40, v: 90, ins: 0, fx: [] }, { row: 8, note: 43, v: 90, ins: 0, fx: [] }]];
  const bytes = F.writeSong(m8Template, { name: 'Ways', directory: '/Songs/', tempo: 120, instruments: ins, phrases: p, chains: [[0], [1]], rows: [[0, 1, 1, null, null, null, null, null], [0, null, null, null, null, null, null, null], [1, 1, null, null, null, null, null, null], [0, null, null, null, null, null, null, null]] });
  bytes[0x13a3e + 215] = 0;                                                         // instrument 1 a WavSynth
  bytes[0x9a5e + 1 * 32 + 1] = 5;                                                   // chain 1 up five
  const files = asFiles([{ name: 'WAYS/WAYS.m8s', data: bytes }, { name: 'WAYS/Samples/tone.wav', data: tone }]), m8 = await M.readM8(files), c = await M.convert(m8, { gm, get });
  check(c.pads.length === 2 && c.pads[0].name === 'TONE' && /^EP_GM .*Bass/.test(c.pads[1].name), `an instrument is one pad, on whatever tracks it plays: ${c.pads.map((q) => q.name)}`);
  check(c.sections.length === 4 && c.scenes === 2, `a scene for each row, the same one once: ${c.sections.length}, ${c.scenes}`);
  const w = await M.writeEp(c, epTemplate, { name: 'Ways', firstSlot: 700 }), ep = await E.readEp(await w.blob.arrayBuffer(), 'Ways'), { scenes, play } = E.scenesOf(ep), first = scenes[play[0]].notes, keyOf = (s) => ep.pads.find((q) => q.slot === s).key;
  check(play.join() === '0,0,1,0,2' && ep.pads.every((q) => q.slot >= 700 && q.volume === 100), `the EP's song, and the writer's silent end: ${play}, slots ${ep.pads.map((q) => q.slot)}`);
  const at0 = first.filter((x) => x.pos === 0).map((x) => x.note).sort((a, b) => a - b), base = first.find((x) => x.pos === 0 && x.key === keyOf(700)).note; check(at0.length === 2 && at0[1] - at0[0] === 9, `two tracks on one pad play a chord, the doubled note once: ${at0} (${base})`);
  check(first.some((x) => x.pos === 96 && x.note - at0[0] === 12), 'an octave up on the second beat');
  const s = alike(c.arr, (await E.convert(ep, { gm, get })).arr); check(s.ok > 0.93, `it sounds the same: ${told(s)}`);
  const all = await M.convert(m8, { gm, get, groups: Array(8).fill(3) }); check(all.groups.every((g) => g === 3), 'the group the user picks');
  for (const model of ['ep133', 'ep1320']) { const x = await M.writeEp(await M.convert(m8, { gm, get }), epTemplate, { name: 'Ways', model }), y = await E.readEp(await x.blob.arrayBuffer()); check(y.pads.length === 2, `saved for the ${x.report.model}`); }
  check(M.sectionsOf(Array.from({ length: 200 }, (_, i) => i * 96), 200 * 96).length <= 98, 'a song of 200 rows is cut into fewer scenes');
}

// ---------- the files named ----------
const kinds = (l) => Object.entries(l).filter(([, v]) => v).map(([k, v]) => `${k} ${v instanceof Set ? v.size : v}`).join(', ') || 'nothing';
for (const f of extra) {
  if (/\.ppak$/i.test(f)) {
    const ep = await E.readEp(buf(fs.readFileSync(f)), path.basename(f, '.ppak')), c = await E.convert(ep, { gm, get }), m = await toM8(c.arr, ep.name);
    const a = m.back.length === 1 ? alike(c.arr, (await M.convert(m.back[0], { gm, get })).arr) : null;
    // (An M8 song with more than 48 sounds loses some on the way back, so only songs without that are compared.)
    if (a && m.f.instruments.length <= 40) check(a.ok > 0.93, `${ep.name}: the M8 song sounds the same (${told(a)})`);
    console.log(`${ep.name} to the M8: ${ep.pads.length} pads, ${c.arr.stats.notes} notes, ${m.f.instruments.length} instruments, ${m.f.songs.map((s) => `${s.phrases.length} phrases`).join(' + ')}${a ? `; back: ${told(a)}` : ''}; lost: ${kinds(c.lost)}`);
    continue;
  }
  const files = await filesOf(buf(fs.readFileSync(f)), path.basename(f));
  for (const p of M.songsIn(files)) {
    let m8;
    try { m8 = await M.readM8(files, p); } catch (e) { console.log(`${path.basename(p)}: ${e.message}`); continue; }
    const c = await M.convert(m8, { gm, get });
    if (!c.pads.length) { console.log(`${m8.name}: nothing to play. ${c.warnings.join(' ')}`); continue; }
    const w = await M.writeEp(c, epTemplate, { name: m8.name }), bytes = await w.blob.arrayBuffer(), a = alike(c.arr, (await E.convert(await E.readEp(bytes, m8.name), { gm, get })).arr);
    save([{ name: `${m8.name}.ppak`, data: new Uint8Array(bytes) }]);
    check(a.ok > 0.93, `${m8.name}: the EP project sounds the same (${told(a)})`);
    console.log(`${m8.name} to the EP: ${c.arr.stats.notes} notes, ${c.pads.length} pads, ${c.scenes} scenes, ${(w.report.sampleBytes / 1e6).toFixed(1)} MB; ${told(a)}; lost: ${kinds(c.lost)}`);
  }
}
console.log(bad ? `${bad} of ${done} checks failed` : `All ${done} checks passed`);
process.exit(bad ? 1 : 0);
