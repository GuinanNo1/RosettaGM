// Tracker2m8, both ways.
//   node dirtywave/m8/tests/t2m8_check.mjs [tracker project.zip | m8 bundle.zip | song.m8s ...] [--out FOLDER]
// A made-up Tracker project with one of everything always runs: what it plays is checked against sums done by hand, then it goes to the M8 and
// back, and each stage must sound like the one before (level of every eighth of a second, all tracks and each alone). Files named are extra.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as T from '../../../polyend/tracker/js/ptfile.js?v=20261228d';
import * as F from '../js/m8-format.js?v=20261228e';
import * as G from '../js/m8-song.js?v=20261228e';
import * as C from '../js/t2m8-core.js?v=20261228e';
import * as M from '../js/m82t-core.js?v=20261228e';

const here = path.dirname(fileURLToPath(import.meta.url)), repo = path.join(here, '../../..');
const args = process.argv.slice(2), outAt = args.indexOf('--out'), out = outAt < 0 ? null : args[outAt + 1], extra = args.filter((a, i) => a !== '--out' && (outAt < 0 || i !== outAt + 1));
const json = (f) => JSON.parse(fs.readFileSync(path.join(repo, f), 'utf8'));
const gm = json('polyend/tracker/data/trackergm.json'), template = await F.readTemplate(json('dirtywave/m8/data/m8-template.json'));
const get = async (f) => new Uint8Array(fs.readFileSync(path.join(repo, f.startsWith('kits/') ? 'polyend/tracker/pack' : 'teenage-engineering/ep/pack/EP_GM', f)));
let bad = 0, done = 0;
const check = (ok, what) => { done++; if (!ok) { bad++; console.log(`FAILED  ${what}`); } return ok; };
const near = (a, b, by, what) => check(Math.abs(a - b) <= by, `${what}: ${a}, not ${b}`);
const save = (list) => { if (out) for (const f of list) { const at = path.join(out, f.name); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, f.data); } };
const asFiles = (list) => list.map((f) => ({ path: f.name, bytes: async () => f.data }));

// ---------- comparing two arrangements by their sound ----------
const SR = 11025, WIN = Math.round(SR / 8);
const levels = (arr, tracks) => { const [l, r] = G.mixdown(arr, { rate: SR, tracks }), g = G.gainOfMix(arr), o = []; for (let i = 0; i + WIN <= l.length; i += WIN) { let s = 0, t = 0; for (let k = i; k < i + WIN; k++) { s += l[k] ** 2; t += r[k] ** 2; } o.push(10 * Math.log10((s * g * g) / WIN + 1e-7), 10 * Math.log10((t * g * g) / WIN + 1e-7)); } return o; };
/** The part of the song (0 to 1) that is within 2 dB, and the mean difference in dB. Below -45 dB both count as quiet. */
function alike(a, b, tracks) {
  const x = levels(a, tracks), y = levels(b, tracks), n = Math.min(x.length, y.length), d = [];
  for (let i = 0; i < n; i++) if (Math.max(x[i], y[i]) > -45) d.push(Math.abs(x[i] - y[i]));
  return { ok: d.filter((v) => v < 2).length / Math.max(1, d.length), mean: d.reduce((s, v) => s + v, 0) / Math.max(1, d.length) };
}
const freq = (x, rate) => { let c = 0, a = -1, b = 0; for (let i = 1; i < x.length; i++) if (x[i - 1] < 0 && x[i] >= 0) { const t = i - x[i] / (x[i] - x[i - 1]); if (a < 0) a = t; else { c++; b = t; } } return c ? (c * rate) / (b - a) : 0; };

// ---------- a Tracker project with one of everything ----------
const X = T.FX, RATE = 44100;
const sine = (hz, sec, f = () => 1) => Int16Array.from({ length: Math.round(RATE * sec) }, (_, i) => Math.round(20000 * f(i / RATE) * Math.sin((2 * Math.PI * hz * i) / RATE)));
const env = (e = {}) => { const l = T.defaultInstrument().envelope; l[0] = { ...l[0], attack: 0, release: 100, ...e }; return l; };
function makeProject() {
  const per = 100, c5 = RATE / per, tone = sine(c5, 1), point = (f, n) => T.frameToPoint(f, n).point;
  const drums = new Int16Array(RATE), at = [0, 11025, 22050, 33075];
  at.forEach((s, k) => { const d = sine([80, 200, 2000, 700][k], 0.24, (t) => Math.exp(-t * 18)); drums.set(d, s); });
  const ramp = Int16Array.from({ length: RATE }, (_, i) => Math.round(((i % 200) / 200) * 30000 - 15000));
  const wt = new Int16Array(2048 * 4); for (let i = 0; i < wt.length; i++) wt[i] = Math.round(12000 * Math.sin((2 * Math.PI * (i % 2048)) / 2048) + 6000 * Math.floor(i / 2048) / 4 * Math.sin((6 * Math.PI * (i % 2048)) / 2048));
  const loop = [20 * per, 60 * per], ins = [
    ['Drums', drums, { playMode: T.PLAY_MODE.beatSlice, slices: at.map((s) => point(s, RATE)), envelope: env({ attack: 10, release: 1000 }), reverbSend: 60 }],
    ['Loop', tone, { playMode: T.PLAY_MODE.loopForward, loopPoint1: point(loop[0], RATE), loopPoint2: point(loop[1], RATE), envelope: env({ release: 200 }) }],
    ['Back', tone, { playMode: T.PLAY_MODE.loopBackward, loopPoint1: point(loop[0], RATE), loopPoint2: point(loop[1], RATE), envelope: env() }],
    ['Ping', tone, { playMode: T.PLAY_MODE.pingPong, loopPoint1: point(loop[0], RATE), loopPoint2: point(loop[1], RATE), envelope: env({ attack: 200, decay: 200, sustain: 0.5 }) }],
    ['Window', wt, { playMode: T.PLAY_MODE.wavetable, sampleType: 1, wtWindowSize: 2048, wtWindowNumber: 4, wtCurrentWindow: 1, envelope: env() }],
    ['Dark', ramp, { filterEnable: 1, filterType: 0, cutOff: 0.5, tune: -5, fineTune: 20, envelope: env() }],
    ['Slicer', drums, { playMode: T.PLAY_MODE.slice, slices: at.map((s) => point(s, RATE)), selectedSlice: 1, envelope: env(), panning: 20, delaySend: 70 }],
  ];
  const step = (o) => ({ ...T.emptyStep(), ...o, fx: [o.fx?.[0] ?? { type: 0, value: 0 }, o.fx?.[1] ?? { type: 0, value: 0 }] }), fx = (type, value) => ({ type, value });
  const a = T.emptyPattern(32), b = T.emptyPattern(24), c = T.emptyPattern(64), put = (p, t, s, o) => { p.tracks[t].steps[s] = step(o); };
  for (let s = 0; s < 32; s += 4) { put(a, 0, s, { note: 24 + ((s / 4) % 4), instrument: 0 }); }
  put(a, 0, 30, { note: 26, instrument: 0, fx: [fx(X.ROLL, 3)] });                            // period 16: three a step, to the end
  put(a, 1, 0, { note: 60, instrument: 1 }); put(a, 1, 6, { note: T.NOTE_OFF }); put(a, 1, 8, { note: 67, instrument: 1, micromove: 49, fx: [fx(X.GATE_LENGTH, 50)] }); put(a, 1, 12, { note: 72, instrument: 1, volume: 40 }); put(a, 1, 20, { note: T.NOTE_OFF_CUT });
  put(a, 2, 0, { note: 60, instrument: 2 }); put(a, 2, 16, { note: 55, instrument: 3 }); put(a, 2, 28, { note: T.NOTE_OFF });
  put(a, 3, 0, { note: 57, instrument: 4 }); put(a, 3, 12, { note: T.NOTE_OFF }); put(a, 3, 16, { note: 60, instrument: 5 }); put(a, 3, 24, { note: 60, instrument: 5, fx: [fx(X.TUNE, 24), fx(X.PANNING, 90)] });
  put(a, 4, 0, { note: 60, instrument: 6 }); put(a, 4, 4, { note: 67, instrument: 6, fx: [fx(X.SAMPLE_SLICE, 3)] }); put(a, 4, 8, { note: 60, instrument: 6, fx: [fx(X.REVERSE_PLAYBACK, 1)] }); put(a, 4, 12, { note: 60, instrument: 20 });
  put(a, 5, 4, { note: 64, instrument: 1, fx: [fx(X.CHANCE, 104)] }); put(a, 5, 6, { note: T.NOTE_OFF });                    // plays once, then rests twice
  put(a, 8, 0, { note: 64, instrument: 48 });
  for (let s = 0; s < 24; s += 3) put(b, 1, s, { note: 60 + s / 3, instrument: 1 });
  put(b, 0, 0, { note: 24, instrument: 0, fx: [fx(X.SWING, 75), fx(X.TEMPO, 70)] }); for (let s = 1; s < 8; s++) put(b, 0, s, { note: 26, instrument: 0 }); put(b, 0, 8, { note: T.NOTE_EMPTY, fx: [fx(X.SWING, 50)] });
  put(c, 0, 0, { note: 24, instrument: 0 }); put(c, 0, 7, { note: 25, instrument: 0, fx: [fx(X.BREAK_PATTERN, 1)] }); put(c, 1, 0, { note: T.NOTE_OFF_CUT });
  const pti = ins.map(([name, pcm, x], i) => ({ slot: i + 1, name, bytes: T.writePti({ fileName: name, ...x }, pcm) }));
  return T.projectFolder({ name: 'One of all', tempo: 120, playlist: [1, 1, 2, 3, 1], patternLength: 32, delay: { feedback: 40, time: 0, params: 64 | 3 } }, { 1: a, 2: b, 3: c }, pti).map((f) => ({ name: f.path, data: f.bytes }));
}
const checkM8 = (arr, title) => {
  const f = G.finish(arr), b = G.bundleFiles(template, f, title), wavs = new Map(b.files.filter((x) => x.name.endsWith('.wav')).map((x) => [path.basename(x.name), F.readWav(x.data)]));
  let top = 0;
  for (const w of wavs.values()) for (const c of w.ch) for (const v of c) top = Math.max(top, Math.abs(v));
  check(top <= 1 && top > 0.05, `${title}: levels`);
  for (const x of b.files.filter((y) => y.name.endsWith('.m8s'))) F.readSong(x.data).instruments.forEach((i) => { if (i.type === 2) { const w = wavs.get(path.basename(i.path)); check(w && (i.slice === 1) === !!w.cues && (i.play === 2) === !!w.loop, `${title}: ${i.name}'s sample`); } });
  return { f, b };
};
const checkTracker = async (w, arr, title) => {
  const files = asFiles(w.files), pr = await C.readTracker(files);
  check(!pr.warnings.length && pr.instruments.size === w.instruments.length && pr.project.crcOk, `${title}: the project reads back (${pr.warnings})`);
  for (const p of pr.patterns.values()) for (const t of p.tracks.slice(0, 8)) for (const s of t.steps) if (s.note >= 0) { const i = pr.instruments.get(s.instrument); if (!i || s.note > 119 || s.volume < 1 || (i.ins.playMode === 5 && (s.note < 24 || s.note - 24 >= i.ins.slices.length))) { check(false, `${title}: note ${s.note} on instrument ${s.instrument + 1}`); return pr; } }
  return pr;
};
{
  const made = makeProject(), pr = await C.readTracker(asFiles(made)), r = C.playThrough(pr), at = (t, u) => r.tracks[t].find((h) => Math.abs(h.u - u) < 0.01);
  save(made);
  check(r.steps === 32 + 32 + 24 + 8 + 32 && r.marks.join() === '0,32,64,88,96', `the song is ${r.steps} steps, patterns at ${r.marks}`);
  check(r.tempos.length === 1 && r.tempos[0].step === 64 && r.tempos[0].bpm === 140, 'the tempo effect');
  check(at(1, 0).end === 6 * 48 && !at(1, 0).kill && at(1, 12 * 48).end === 20 * 48 && at(1, 12 * 48).kill, 'note off and cut');
  { const h = r.tracks[1].find((x) => x.note === 67); check(h.u === 8 * 48 + 24 && h.end - h.u === 23, `micromove 49 is 24 ticks late, gate 50 lasts 23 (${h.u - 384}, ${h.end - h.u})`); }
  const roll = r.tracks[0].filter((h) => h.u >= 30 * 48 && h.u < 32 * 48); check(roll.length === 6 && roll[1].u - roll[0].u === 16 && roll[0].end - roll[0].u === 8, `a roll of 16 ticks plays ${roll.length} times in two steps`);
  check(r.tracks[5].length === 1 && r.tracks[5][0].u === 4 * 48, `play 1, skip 2: ${r.tracks[5].map((h) => h.u / 48)}`);
  const sw = r.tracks[0].filter((h) => h.u >= 64 * 48 && h.u < 72 * 48).map((h) => h.u / 48 - 64); check(sw.join() === '0,1.25,2,3.25,4,5.25,6,7.25', `swing 75: ${sw}`);
  check(r.lost.midi === 3, 'the MIDI track is left out and counted');
  const c = C.convert(pr), cells = c.arr.cells, sound = (t, s) => cells[t].get(s).x;
  check(c.warnings.length === 1 && /instrument 21 /.test(c.warnings[0]), `the missing instrument is named: ${c.warnings}`);
  check(sound(0, 0).sound.slice.n === 0 && sound(0, 4).sound.slice.n === 1 && sound(0, 0).sound.slice.of === sound(0, 8).sound.slice.of, 'Beat Slice drums are slices of one instrument');
  check(sound(0, 30).sound.kind === 'chord' && sound(0, 30).sound === sound(0, 31).sound, 'a roll is one recorded run a step');
  near(20 * Math.log10(sound(1, 12).amp / sound(1, 0).amp), -4.8, 0.1, 'volume 40 is 4.8 dB below 50');
  near(c.arr.echo.steps, 3, 0.01, 'a dotted eighth of delay'); near(c.arr.echo.feedback, 0.4, 0.001, 'its feedback');
  // Each instrument's pitch, on the M8's C-4 moved by the note.
  const pitch = (t, s) => { const x = sound(t, s), a = G.audioOf(x.sound), y = a.ch[0], z = a.loop ? Float32Array.from({ length: 30000 }, (_, i) => y[a.loop[0] + (i % (a.loop[1] - a.loop[0]))]) : y.subarray(0, 30000); return freq(z, a.rate) * 2 ** (x.semis / 12); };
  near(pitch(1, 0), 441, 1, 'a forward loop'); near(pitch(1, 8), 441 * 2 ** (7 / 12), 2, 'a fifth up'); near(pitch(2, 0), 441, 12, 'a backward loop'); near(pitch(2, 16), 441 * 2 ** (-5 / 12), 9, 'a ping-pong loop');
  near(pitch(3, 0), 440, 1, 'a wavetable window plays A at 440 Hz'); near(pitch(3, 16), 220.5 * 2 ** (-4.8 / 12), 1, 'tune -5 and 20 cents'); near(pitch(3, 24), 220.5 * 2 ** (0.2 / 12), 1, 'the tune effect replaces the tune'); near(sound(3, 24).sound.pan, 0.9, 0.001, 'the pan effect');
  { const a = G.audioOf(sound(2, 16).sound), y = a.ch[0], pk = (s) => { let m = 0; for (let i = Math.round(s * a.rate); i < s * a.rate + 400; i++) m = Math.max(m, Math.abs(y[i])); return m; }, sp = 2 ** (-5 / 12); near(pk(0.1 * sp) / pk(0.2 * sp), 0.5, 0.06, 'half way up a 200 ms attack'); near(pk(0.5 * sp) / pk(0.2 * sp), 0.5, 0.04, 'the sustain'); }
  const m = checkM8(c.arr, 'One of all'); save(m.b.files);
  check(m.f.instruments.length <= 20, `${m.f.instruments.length} instruments`);
  // To the M8 and back.
  const files = asFiles(m.b.files), m8 = await M.readM8(files), back = await M.convert(m8, { gm, get }), whole = alike(c.arr, back.arr);
  check(m8.name === 'ONE OF ALL' && back.arr.steps === c.arr.steps && back.ticksPerStep === 6 && !back.warnings.length, `the M8 song reads back (${back.arr.steps} steps, ${back.warnings})`);
  check(whole.ok > 0.97 && whole.mean < 0.5, `the M8 song sounds the same: ${(whole.ok * 100).toFixed(0)}% within 2 dB, ${whole.mean.toFixed(2)} dB apart`);
  const w = M.writeTracker(back.arr, { name: 'Back again' }), pr2 = await checkTracker(w, back.arr, 'back again'), again = C.convert(pr2).arr, twice = alike(back.arr, again);
  save(w.files);
  check(twice.ok > 0.95 && twice.mean < 0.6, `the Tracker project sounds the same: ${(twice.ok * 100).toFixed(0)}% within 2 dB, ${twice.mean.toFixed(2)} dB apart`);
  for (let t = 0; t < 6; t++) { const a = alike(c.arr, back.arr, [t]), b = alike(back.arr, again, [t]); check(a.ok > 0.92 && b.ok > 0.92, `track ${t + 1}: ${(a.ok * 100).toFixed(0)}% on the M8, ${(b.ok * 100).toFixed(0)}% back on the Tracker`); }
  console.log(`One of everything: ${m.f.instruments.length} M8 instruments, ${w.instruments.length} Tracker instruments, ${w.patterns} patterns; M8 ${whole.mean.toFixed(2)} dB, Tracker ${twice.mean.toFixed(2)} dB apart`);
}

// ---------- an M8 song with the M8's own ways ----------
{
  const wav = F.writeWav({ ch: [Float32Array.from(sine(441, 0.5), (v) => v / 32768)] }), ins = [{ name: 'Tone', path: 'Samples/tone.wav', loop: false, held: true, release: 0.1 }, { name: 'Bass', path: 'Samples/none.wav' }];
  const p = [[{ row: 0, note: 36, v: 100, ins: 0, fx: [[2, 3]] }, { row: 4, note: 48, v: 127, ins: 0, fx: [[0x1a, 6]] }, { row: 6, note: 36, v: 127, ins: 0, fx: [[8, 2]] }, { row: 8, note: 36, v: 127, ins: 1, fx: [] }, { row: 12, fx: [[5, 0]] }], [{ row: 0, note: 40, v: 90, ins: 0, fx: [[4, 8]] }], [{ row: 0, note: 36, v: 90, ins: 0, fx: [] }, { row: 8, note: 43, v: 90, ins: 0, fx: [] }]];
  const bytes = F.writeSong(template, { name: 'Ways', directory: '/Songs/', tempo: 120, instruments: ins, phrases: p, chains: [[0], [1, 2], [2]], rows: [[0, 2, null, null, null, null, null, null], [1, 2, null, null, null, null, null, null], [null, 2, null, null, null, null, null, null]] });
  bytes[0x9a5e + 2 * 32 + 1] = 5; bytes[0x13a3e + 215] = 0;                          // chain 2 up five; instrument 1 a WavSynth
  bytes.set([8, 4], 0xee);                                                          // a swinging groove
  const files = asFiles([{ name: 'WAYS/WAYS.m8s', data: bytes }, { name: 'WAYS/Samples/tone.wav', data: wav }]), m8 = await M.readM8(files), r = M.playM8(m8), one = r.tracks[0];
  // Track 1: phrase 0 (16 rows), phrase 1 stops after its first row and goes on at row 8 of phrase 2, then it starts again.
  check(r.ticks === 288 && one[0].t === 3 && one[1].t === 24 && one[1].end === 30, `lengths and ticks: ${r.ticks}, ${one.slice(0, 3).map((h) => h.t)}`);
  check(one.filter((h) => h.t >= 36 && h.t < 44).map((h) => h.t).join() === '36,38,40,42', `RET 02 on a row of 8 ticks: ${one.filter((h) => h.t >= 36 && h.t < 48).map((h) => h.t)}`);
  check(one.some((h) => h.t === 96 && h.note === 40) && one.some((h) => h.t === 104 && h.note === 43), `HOP 08: ${one.filter((h) => h.t >= 90 && h.t < 160).map((h) => h.t)}`);
  check(r.tracks[1].every((h) => h.up === 5) && r.tracks[1].length === 6, 'a chain transpose');
  const c = await M.convert(m8, { gm, get }), w = M.writeTracker(c.arr, { name: 'Ways' });
  check(M.guessFor({ name: 'BASS', type: 0 }) !== '82' && w.instruments.length >= 2 && !c.warnings.length, `a synth plays a General MIDI sound: ${c.warnings}`);
  await checkTracker(w, c.arr, 'Ways'); save(w.files);
}

// ---------- the files named ----------
const buf = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length), kinds = (l) => Object.entries(l).map(([k, v]) => `${k} ${v instanceof Set ? [...v].length : v}`).join(', ');
for (const f of extra) {
  const files = await C.filesOf(buf(fs.readFileSync(f)), path.basename(f));
  for (const dir of C.projectsIn(files)) {
    const pr = await C.readTracker(files, dir), c = C.convert(pr), m = checkM8(c.arr, pr.name), back = await M.convert(await M.readM8(asFiles(m.b.files)), { gm, get }), a = alike(c.arr, back.arr);
    save(m.b.files);
    check(a.ok > 0.93, `${pr.name}: the M8 song sounds the same (${(a.ok * 100).toFixed(0)}%, ${a.mean.toFixed(2)} dB)`);
    console.log(`${pr.name} to the M8: ${c.arr.stats.notes} notes, ${c.arr.stats.runs} runs, ${m.f.instruments.length} instruments, ${m.f.songs.map((s) => `${s.phrases.length} phrases`).join(' + ')}; ${a.mean.toFixed(2)} dB apart; lost: ${kinds(c.lost) || 'nothing'}`);
  }
  for (const p of M.songsIn(files)) {
    let m8;
    try { m8 = await M.readM8(files, p); } catch (e) { console.log(`${path.basename(p)}: ${e.message}`); continue; }
    const c = await M.convert(m8, { gm, get });
    if (!c.arr.cells.some((t) => t.size)) { console.log(`${m8.name}: nothing to play. ${c.warnings.join(' ')}`); continue; }
    const w = M.writeTracker(c.arr, { name: m8.name }), pr = await checkTracker(w, c.arr, m8.name), a = alike(c.arr, C.convert(pr).arr);
    save(w.files);
    // (The Tracker's tempo effect has even tempos only, so a song that changes tempo drifts a little.)
    check(a.ok > (c.arr.tempos.length ? 0.6 : 0.93), `${m8.name}: the Tracker project sounds the same (${(a.ok * 100).toFixed(0)}%, ${a.mean.toFixed(2)} dB)`);
    console.log(`${m8.name} to the Tracker: ${c.arr.stats.notes} notes, ${w.instruments.length} instruments, ${w.patterns} patterns, ${(w.bytes / 1048576).toFixed(1)} MB; ${a.mean.toFixed(2)} dB apart; lost: ${kinds(c.lost) || 'nothing'}`);
  }
}
console.log(bad ? `${bad} of ${done} checks failed` : `All ${done} checks passed`);
process.exit(bad ? 1 : 0);
