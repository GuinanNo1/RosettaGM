// M8_GM, MIDI2M8, Circuit2M8 and Move2M8 against the M8's own rules.
//   node dirtywave/m8/tests/m8_check.mjs [song.mid | pack@n | set.ablbundle ...] [--out FOLDER]
// Made-up songs always run; the files named are extra. Each song file is read back from its bytes and played as an M8 would (song rows,
// chains, phrases, DEL, OFF, TPO), and what it plays must be the arrangement. --out also writes the bundles, ready for the card.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseMidi, inMainMeter } from '../../../novation/circuit/js/midifile.js';
import { writeSMF } from '../../../novation/circuit/js/midiwrite.js';
import { loadPack } from '../../../novation/circuit/js/pack.js';
import { renderJobs } from '../../../novation/circuit/js/c2c/render.js';
import { analyse, wavInfo, planRenders, useRenders } from '../../../native-instruments/maschine/js/c2ms-core.js';
import * as F from '../js/m8-format.js?v=20261228e';
import * as G from '../js/m8-song.js?v=20261228e';
import * as M from '../js/m2m8-core.js?v=20261228e';
import * as C from '../js/c2m8-core.js?v=20261229mb';
import * as V from '../js/mv2m8-core.js?v=20261228e';
import * as P from '../js/m8gm.js?v=20261228e';

const here = path.dirname(fileURLToPath(import.meta.url)), repo = path.join(here, '../../..');
const args = process.argv.slice(2), outAt = args.indexOf('--out'), out = outAt < 0 ? null : args[outAt + 1], files = args.filter((a, i) => !a.startsWith('--') && (outAt < 0 || i !== outAt + 1));
const json = (f) => JSON.parse(fs.readFileSync(path.join(repo, f), 'utf8'));
const gm = json('polyend/tracker/data/trackergm.json'), T = await F.readTemplate(json('dirtywave/m8/data/m8-template.json'));
const get = async (f) => new Uint8Array(fs.readFileSync(path.join(repo, f.startsWith('kits/') ? 'polyend/tracker/pack' : 'teenage-engineering/ep/pack/EP_GM', f)));
let bad = 0, done = 0;
const check = (ok, what) => { done++; if (!ok) { bad++; console.log(`FAILED  ${what}`); } return ok; };
const buf = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
const save = (list) => { if (out) for (const f of list) { const at = path.join(out, f.name); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, f.data); } };

/** Plays a song's bytes: every track goes through its own chains. -> { notes: [tick, track, note, v, instrument], offs, tempos, ends } */
function play(b, what) {
  const s = F.readSong(b), res = { s, notes: [], offs: [], tempos: [], ends: [] };
  for (let t = 0; t < F.TRACKS; t++) {
    let at = 0, gap = false;
    for (const row of s.rows) {
      if (row[t] === null) { gap = true; continue; }
      if (gap) { check(false, `${what}: track ${t + 1} has a hole, so it would not play on`); return res; }
      const chain = s.chains[row[t]];
      if (!chain.length) check(false, `${what}: an empty chain`);
      for (const p of chain) {
        for (const x of s.phrases[p]) {
          const del = x.fx.find(([c]) => c === F.FX.DEL)?.[1] ?? 0, tick = at + x.row * 6 + del;
          for (const [c, v] of x.fx) { if (c === F.FX.OFF) res.offs.push(`${t}|${tick + v}`); if (c === F.FX.TPO) res.tempos.push(`${at / 6 + x.row}|${v}`); }
          if (x.note === F.NOTE_OFF) res.offs.push(`${t}|${tick}`); else if (x.note !== F.NONE) res.notes.push([tick, t, x.note, x.v, x.ins]);
        }
        at += 96;
      }
    }
    if (at) res.ends.push(at);
  }
  return res;
}
/** Writes an arrangement and compares the files with it. */
function both(arr, title) {
  const t0 = Date.now(), f = G.finish(arr), b = G.bundleFiles(T, f, title), wavs = new Map(b.files.filter((x) => x.name.endsWith('.wav')).map((x) => [path.basename(x.name), x.data]));
  const songs = b.files.filter((x) => x.name.endsWith('.m8s')), got = [], offs = [];
  songs.forEach((x, i) => {
    const p = play(x.data, title), from = f.songs[i].from * 6;
    check(new Set(p.ends).size === 1 && from + p.ends[0] === (f.songs[i + 1]?.from ?? arr.steps) * 6, `${title}: every track is as long as the song (${p.ends})`);
    p.notes.forEach(([tick, t, n, v, ins]) => got.push(`${tick + from}|${t}|${n}|${v}|${p.s.instruments[ins].path}`)); offs.push(...p.offs);
    p.s.instruments.filter((y) => y.type === 2).forEach((y) => check(wavs.has(y.path.replace('Samples/', '')) && y.path.length < 128, `${title}: sample ${y.path}`));
    check(p.s.directory === `/Bundles/${b.folder}/`, `${title}: directory`);
  });
  const best = new Map(); for (const t of arr.cells) for (const c of t.values()) best.set(c.x.sound, Math.max(best.get(c.x.sound) ?? 0, c.x.amp));
  const pathOf = new Map(f.samples.map((s) => [s.sound, `Samples/${s.file}`]));
  const want = arr.cells.flatMap((m, t) => [...m.values()].map((c) => `${c.step * 6 + c.tick}|${t}|${36 + c.x.semis}|${F.vFor(c.x.amp / best.get(c.x.sound))}|${pathOf.get(c.x.sound)}`));
  check(got.sort().join('\n') === want.sort().join('\n'), `${title}: ${got.length} notes in the file, ${want.length} in the arrangement`);
  let top = 0;
  for (const [n, d] of wavs) { const w = F.readWav(d); let pk = 0; for (const c of w.ch) for (const v of c) pk = Math.max(pk, Math.abs(v)); top = Math.max(top, pk); if (w.loop && !(w.loop[1] <= w.frames && w.loop[0] < w.loop[1])) check(false, `${title}: loop of ${n}`); if (pk < 0.0005) check(false, `${title}: ${n} is silent`); }
  check(top <= 1, `${title}: levels`);
  const size = b.files.reduce((n, x) => n + x.data.length, 0) / 1048576, mix = G.mixdown(arr), pk = Math.max(...mix.map((c) => c.reduce((m, v) => Math.max(m, Math.abs(v)), 0))) * f.gain;
  check(pk <= 1.001 && mix.every((c) => c.every(Number.isFinite)), `${title}: the mix peaks at ${pk}`);
  console.log(`  ${songs.length} song, ${f.songs.map((s) => `${s.phrases.length} phrases ${s.chains.length} chains ${s.rows.length} rows`).join('; ')}, ${f.instruments.length} instruments (${f.samples.filter((s) => s.sound.kind === 'chord').length} chords), ${size.toFixed(1)} MB, ${got.length} notes, ${offs.length} offs, mix ${(20 * Math.log10(pk)).toFixed(1)} dB, stats ${JSON.stringify(arr.stats)}, ${Date.now() - t0} ms`);
  save(b.files);
  return { f, b };
}

// ---------- the container ----------
{
  const s = F.readSong(T);
  check(s.version[0] === 6 && !s.rows.length && s.phrases.every((p) => !p.length) && s.instruments.every((x) => x.type === 0xff), 'the template is an empty song');
  // V as measured in the M8 app: dB below 7F.
  for (const [v, db] of [[96, -5.6], [64, -13.6], [32, -26.8]]) { check(Math.abs(20 * Math.log10(F.gainOfV(v)) - db) < 0.8, `V ${v} is ${db} dB`); check(F.vFor(F.gainOfV(v)) === v, `V ${v} there and back`); }
  check(F.releaseFor(0.2 / 3.5) === 96 && F.releaseFor(0.732 / 3.5) === 144 && F.releaseFor(15 / 3.5) === 255, 'the releases measured in the app');
  check(F.sendFor('reverb', 0) === 0 && F.sendFor('reverb', 127) === 0xc0 && F.sendFor('delay', 64) === 0xe6 - 25, 'the sends');
  const spec = { name: 'Test 1', directory: '/Songs/', tempo: 123.5, instruments: [{ name: 'Kick', path: 'Samples/a.wav' }, { name: 'Pad', path: 'Samples/b.wav', loop: true, held: true, release: 20 }], phrases: [[{ row: 0, note: 36, v: 127, ins: 0, fx: [] }, { row: 15, note: 0x80, fx: [[2, 3]] }]], chains: [[0, 0]], rows: [[0, null, null, null, null, null, null, null]] };
  const b = F.writeSong(T, spec), r = F.readSong(b);
  let diff = 0; for (let i = 0; i < b.length; i++) if (b[i] !== T[i]) diff++;
  check(b.length === T.length && r.tempo === 123.5 && r.name === 'TEST 1' && r.chains[0].length === 2 && r.phrases[0].length === 2 && r.instruments[1].play === 2 && r.instruments[1].mod[0] === 0x11 && diff < 700, `a song written and read (${diff} bytes differ from an empty one)`);
  check(F.m8Note(36) === 'C-4' && F.m8Note(45) === 'A-4' && F.writeInstrument(T, spec.instruments[0]).length === 357, 'notes and instrument files');
  check(F.writeInstrument(T, spec.instruments[0]).subarray(10, 14).join() === '2,6,0,16' && F.writeInstrument(T, spec.instruments[0])[76] === 0x80 && F.writeSong(T, spec)[13] === 0, 'instrument and song files carry their own version and file kind');
  const w = F.readWav(F.writeWav({ ch: [new Float32Array(200).fill(0.5)], loop: [20, 180], cues: [0, 50] }));
  check(w.loop[0] === 20 && w.loop[1] === 180 && w.frames === 200, 'a WAV with a loop and slices');
  // A sine at G4, moved to a C: its G must still be a G, and the loop seamless.
  const n = 44100, f0 = 440 * 2 ** ((67 - 69) / 12), per = 44100 / f0, src = { audio: Int16Array.from({ length: n }, (_, i) => 16000 * Math.sin((2 * Math.PI * i) / per)), rate: 44100, channels: 1, loop: [Math.round(per * 50), Math.round(per * 50) + Math.round(per * 60)], root: 67, name: 'sine' };
  const S = new G.Sounds(), z = S.zone({ sample: src, root: 67 }, { name: 'sine', keys: true }), a = G.audioOf(z);
  let cross = 0; for (let i = 1; i < 17640; i++) if (a.ch[0][i - 1] < 0 && a.ch[0][i] >= 0) cross++;
  check(z.at === 60 && Math.abs(cross / (17640 / 44100) - 261.63) < 4, `a sample moved to C plays C at C-4 (${(cross / (17640 / 44100)).toFixed(1)} Hz)`);
  check(Math.abs(a.ch[0][a.loop[1]] - a.ch[0][a.loop[0]]) < 0.02 && Math.max(...a.ch[0].slice(500, 20000)) < 0.5, `its loop is seamless (${a.ch[0][a.loop[0]].toFixed(3)} and ${a.ch[0][a.loop[1]].toFixed(3)})`);
}

// ---------- the pack ----------
{
  const names = new Set(), errors = [];
  let n = 0, bytes = 0;
  for (const x of [...gm.programs, ...gm.kits]) {
    const files = P.packFiles(T, x, await get(x.file)), ins = files[0].data.subarray(14, 14 + 215), w = F.readWav(files[1].data), at = [...ins.subarray(0x57)].map((c) => (c ? String.fromCharCode(c) : '')).join('');
    n++; bytes += files[1].data.length;
    if (files[0].data.length !== 357 || at !== `/${files[1].name}`) errors.push(`${x.name}: path ${at}`);
    for (const f of files) { if (names.has(f.name.toLowerCase())) errors.push(`${f.name} twice`); names.add(f.name.toLowerCase()); }
    if (x.starts ? ins[18] !== 0 || ins[19] !== 1 : ins[19] !== 0 || (ins[18] === 2) !== !!w.loop) errors.push(`${x.name}: play or slice`);
    if (x.starts) { const k = P.kitAudio(x, await get(x.file)); if (k.cues.length !== 47 || k.cues.at(-1) >= w.frames) errors.push(`${x.name}: slices`); }
    if (w.loop && w.loop[1] > w.frames) errors.push(`${x.name}: loop`);
    if (out && (x.starts ? x.gs === 0 : [1, 34, 49, 81].includes(x.program))) save(files);
  }
  check(!errors.length && n === 136, `the pack: ${errors.slice(0, 5).join('; ')}`);
  console.log(`m8_GM: ${n} instruments, ${(bytes / 1048576).toFixed(0)} MB`);
}

// ---------- MIDI ----------
async function midi(bytes, name, opts = {}) {
  const song = inMainMeter(parseMidi(buf(bytes)));
  for (const chords of ['auto', 'never', ...(opts.all ? ['all'] : [])]) {
    const c = M.convert(song, gm, { tracks: M.defaultTracks(song), chords, name }), arr = await M.build(c, gm, get);
    console.log(`${name}, chords ${chords}: ${[...c.baked].length} parts as chord samples, ${c.lost} notes left out`);
    both(arr, `${name}${chords === 'auto' ? '' : ` ${chords}`}`);
  }
}
{
  const X = 120, dr = [], ba = [], pn = [], st = [];
  for (let b = 0; b < 24; b++) for (let s = 0; s < 16; s++) {
    const t = (b * 16 + s) * X, c = [0, 5, 7, 3][(b >> 1) % 4];
    if (s % 8 === 0) dr.push({ tick: t, dur: 40, note: 36, vel: 112 });
    if (s % 8 === 4) dr.push({ tick: t, dur: 40, note: 38, vel: 104 });
    dr.push({ tick: t, dur: 40, note: s === 14 ? 46 : 42, vel: s % 4 ? 58 : 92 });
    if (s % 4 === 0) ba.push({ tick: t, dur: 3 * X, note: 33 + c, vel: 100 });
    if (s === 0) for (const n of [57, 60, 64, 69, 72]) pn.push({ tick: t, dur: 15 * X, note: n + c, vel: 80 });
    if (s === 0 && b % 4 === 0) st.push({ tick: t, dur: 40 * X, note: 76 + b, vel: 70 }, { tick: t, dur: 40 * X, note: 71 + b, vel: 70 }, { tick: t, dur: 40 * X, note: 67 + b, vel: 70 });
  }
  await midi(new Uint8Array(writeSMF({ ppq: 480, tempo: 110, timeSig: [4, 4], tracks: [{ name: 'Drums', ch: 10, events: dr }, { name: 'Bass', ch: 1, program: 33, events: ba }, { name: 'Piano', ch: 2, program: 0, events: pn }, { name: 'Strings', ch: 3, program: 48, events: st }] })), 'Made up', { all: true });
}

// ---------- Circuit ----------
const tone = (j) => { const n = Math.round((j.hold + 0.5) * 48000), f = 440 * 2 ** ((j.note - 69) / 12), x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = 0.5 * Math.sin((2 * Math.PI * f * i) / 48000) * (i / 48000 < j.hold ? 1 : Math.exp(-(i / 48000 - j.hold) * 8)); return x; };
async function circuit(file, only) {
  const pack = await loadPack(buf(fs.readFileSync(file)), file), wavs = new Map(), engine = only ? await import('../../../novation/circuit/js/pw/engine.js') : null;
  for (const s of pack.samples) if (s.present) wavs.set(s.slot, new Uint8Array(await pack.zip.get(s.url)()));
  const info = (slot) => wavInfo(wavs.get(slot));
  for (const e of pack.projects.filter((p) => !p.empty && !p.error && (!only || p.slot === only - 1)).slice(0, only ? 1 : 4)) {
    const an = analyse(pack, e), name = C.defaultName(pack, e), jobs = planRenders(an), renders = jobs.length ? useRenders(jobs, await renderJobs(jobs, engine ? { engine } : { render: async (j) => tone(j) })) : null;
    const r = C.tracksOf(an, info, gm, { name, renders });
    for (const chords of ['sample', 'spread']) {
      const { arr, song, warnings } = await C.convert(an, r, { info, wav: (s) => wavs.get(s), get, gm, name, chords });
      if (!song.parts.length) continue;
      console.log(`${name} ${e.slot + 1}, ${chords}: ${arr.tracks.map((t) => `${t.name} on ${t.tracks.map((x) => x + 1)}`).join(', ')}${warnings.length ? `; ${warnings.join(' ')}` : ''}`);
      both(arr, chords === 'sample' ? name : `${name} S`);
    }
  }
}
async function move(file) {
  const set = await V.readSet(buf(fs.readFileSync(file)), path.basename(file)), an = V.analyse(set);
  for (const sounds of [[], an.tracks.map((t) => (t.own ? 'own' : undefined))]) {
    const { song, arr, sections, warnings } = await V.convert(an, { sounds, gm, get, name: an.name });
    if (!arr.tracks.length) continue;
    console.log(`${an.name}: ${sections.length} scenes, ${arr.tracks.map((t) => `${t.name} on ${t.tracks.map((x) => x + 1)}`).join(', ')}${warnings.length ? `; ${warnings.join(' ')}` : ''}`);
    check(arr.stats.notes === song.sequences.reduce((n, s) => n + Object.values(s.notes).reduce((k, x) => k + x.length, 0), 0), `${an.name}: notes`);
    both(arr, `${an.name.slice(-10)}${sounds.length ? ' O' : ''}`);
  }
}
for (const f of ['ui', 'mutes']) await circuit(path.join(repo, `novation/circuit/undefined/${f}.circuittrackspack`));
for (const f of files) {
  const [file, n] = f.split('@'), name = path.basename(file).replace(/\.\w+$/, '');
  if (/\.midi?$/i.test(file)) await midi(new Uint8Array(fs.readFileSync(file)), name); else if (/\.ablbundle$/i.test(file)) await move(file); else await circuit(file, +n || null);
}
console.log(bad ? `${bad} of ${done} checks failed` : `All ${done} checks passed`);
process.exit(bad ? 1 : 0);
