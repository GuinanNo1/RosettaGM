// MIDI2MiniTrax: the writer (js/mtx-format.js) and the arranger (js/m2mt-core.js).
//   node m-vave/fm-1/tests/m2mt_check.mjs [song.mid ...] [--out FOLDER] [--half] [--exact]
// Made-up songs always run; MIDI files are extra. With a fm1-minitrax checkout (MINITRAX, default beside this repo; built
// with ./build.sh --host) each .mtx goes through the firmware's own restore in the simulator, the first 75 seconds of every project are
// played, and the notes it sends are compared with the notes of the MIDI file as arranged (same note, within 12 ms).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseMidi, inMainMeter } from '../../../novation/circuit/js/midifile.js';
import { writeSMF } from '../../../novation/circuit/js/midiwrite.js';
import { SONGS } from '../../../tests/meter-songs.mjs';
import * as F from '../js/mtx-format.js';
import * as M from '../js/m2mt-core.js';

const here = path.dirname(fileURLToPath(import.meta.url)), data = (f) => path.join(here, '..', 'data', f);
const args = process.argv.slice(2), flag = (f) => args.includes(f), outAt = args.indexOf('--out');
const files = args.filter((a, i) => !a.startsWith('--') && (outAt < 0 || i !== outAt + 1));
const host = path.join(process.env.MINITRAX ?? path.join(here, '../../../../fm1-minitrax'), 'app/build/host/minitrax_host');
const gm = JSON.parse(fs.readFileSync(data('minitraxgm.json'))), kit = JSON.parse(fs.readFileSync(data('minitraxgm-kit.json')));
const baseBytes = new Uint8Array(fs.readFileSync(data('minitrax-base.mtx')));
const blank = () => F.readMtx(baseBytes.slice().buffer);
let bad = 0;
const check = (ok, what) => { if (!ok) { bad++; console.log(`FAILED  ${what}`); } };
const equal = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// ---------- the format ----------
{
  const m = blank();
  check(equal(F.writeMtx(m), baseBytes), 'a file read and written is the same');
  const bank = m.sections[0].data;
  const sized = bank.slice(); new DataView(sized.buffer).setUint32(16, F.BANK.bytes + 2048, true);      // (this file is from before the bank's third window grew)
  check(equal(F.writeBank(F.readBank(bank)), sized), 'the sample bank rebuilt is the firmware tool\'s, byte for byte');
  const p = F.readProject(m, 0), noise = Uint8Array.from({ length: 90000 }, (_, i) => (i % 700 < 300 ? (i * 7919) >> 5 : i % 3));
  F.writeProject(m, 1, p);
  const q = F.readProject(m, 1);
  check(equal(q.pats, p.pats) && q.trk.every((t, i) => equal(t, p.trk[i])), 'a project written reads back');
  check(equal(F.lzUnpack(F.lzPack(noise), noise.length), noise), 'LZ round trip');
  // A full bank: samples nothing plays make way, the others keep their places.
  const kb = F.readBank(bank), big = { ...kb[0], name: 'mine', n: 72000, adp: new Uint8Array(36000).fill(17), ck: new Uint8Array(563 * 4) };
  const full = Array.from({ length: 6 }, (_, i) => ({ ...big, name: `mine ${i}` }));
  check(M.planBank(full, kb, [0, 2, 6], null) === null, 'a full bank that must be kept refuses the kit');
  const plan = M.planBank(full, kb, [0, 2, 6, 11], new Set([1, 2, 5]));
  check(plan && [1, 2, 5].every((i) => plan.list[i] === full[i]) && [0, 2, 6, 11].every((k) => plan.list[plan.at[k]] === kb[k]) && plan.freed.length >= 3, 'only samples nothing plays make way');
}

// ---------- songs ----------
const X = 120;                                                  // ppq 480: a sixteenth
function madeUp() {
  const dr = [], ba = [], pn = [], ld = [], swing = (s) => s * X + (s % 2 ? 18 : 0);
  for (let b = 0; b < 40; b++) for (let s = 0; s < 16; s++) {
    const t = b * 16 * X + swing(s), fill = b % 8 === 7 && s >= 12;
    if (s % 8 === 0) dr.push({ tick: t, dur: 40, note: 36, vel: 112 });
    if (s % 8 === 4) dr.push({ tick: t, dur: 40, note: 38, vel: 104 });
    dr.push({ tick: t, dur: 40, note: s === 14 ? 46 : 42, vel: s % 4 ? 58 : 92 });
    if (fill) dr.push({ tick: t, dur: 40, note: 50 - (s - 12) * 2, vel: 100 });
    if (b % 16 === 0 && s === 0) dr.push({ tick: t, dur: 40, note: 49, vel: 96 });
    if (s % 4 === 0) ba.push({ tick: t, dur: 3 * X, note: 33 + [0, 5, 7, 3][(b >> 1) % 4], vel: 100 });
    if (s === 0 && b % 4 === 0) for (const n of [57, 60, 64, 69, 72]) pn.push({ tick: t, dur: 64 * X - 20, note: n + [0, 5, 7][(b >> 2) % 3], vel: 80 });
    if (b >= 8 && s % 4 === 0) for (const k of [0, 1, 2]) if (k < 3 && s === 0) ld.push({ tick: t + k * 160, dur: 150, note: 76 + ((b * 5 + k * 2) % 9), vel: 90 + k });
  }
  return writeSMF({ ppq: 480, tempo: 126, name: 'Check', end: 40 * 16 * X, tracks: [
    { name: 'Drums', ch: 10, program: 0, controls: [[7, 100]], events: dr }, { name: 'Bass', ch: 2, program: 33, controls: [[7, 110], [10, 64]], events: ba },
    { name: 'Pad', ch: 3, program: 89, controls: [[7, 80], [10, 40]], events: pn }, { name: 'Lead', ch: 4, program: 81, controls: [[7, 90], [10, 80]], events: ld }] });
}
const songs = [['made up', madeUp()], ...['wii-shop-like', 'plain-12-8'].map((k) => [k, SONGS[k].bytes]), ...files.map((f) => [path.basename(f), new Uint8Array(fs.readFileSync(f))])];

const run = (cmd, a, cwd) => new Promise((res) => { let out = ''; const p = spawn(cmd, a, { cwd }); p.stdout.on('data', (d) => { out += d; }); p.on('close', (code) => res({ code, out })); });

async function one([name, bytes]) {
  const song = inMainMeter(parseMidi(bytes.slice().buffer)), assign = M.defaultAssign(song), drumMap = {};
  const r = M.arrange(song, { assign, kit, half: flag('--half'), exact: flag('--exact'), max: 3 });
  const programs = [0, 1, 2, 3].map((k) => M.defaultProgram(song, assign, k));
  const { mtx, roomToSave } = M.buildMtx(M.emptyBase(blank()), blank(), { r, slots: [0, 1, 2].slice(0, r.projects.length), sounds: programs.map((p) => gm.sounds[p]), order: gm.order, mix: M.defaultMix(song, assign), tempo: song.tempo });
  const file = F.writeMtx(mtx);
  F.readMtx(file.slice().buffer);
  const line = `${name}: ${song.timeSig.num}/${song.timeSig.den}, ${r.notes.reduce((a, b) => a + b, 0)} notes, blocks of ${r.block}, match level ${r.level}, projects ${r.projects.length} of ${r.needed}, patterns ${r.projects.map((p) => p.pats.map((x) => x.length).join(' ')).join(' / ')}, scenes ${r.projects.map((p) => p.scenes.length).join(' / ')}, left out ${r.lost.fast} fast, ${r.lost.chord} chord, sectors ${[0, 1, 2].map((s) => F.sectorsOf(mtx, s)).join(' ')}${roomToSave ? '' : ' (no room to save)'}`;
  if (outAt >= 0) { fs.mkdirSync(args[outAt + 1], { recursive: true }); fs.writeFileSync(path.join(args[outAt + 1], `${name.replace(/\.midi?$/i, '')}.mtx`), file); }
  if (!fs.existsSync(host)) return `${line}\n  not played: no simulator at ${host}`;

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'm2mt-')), ms16 = 15000 / Math.max(40, Math.min(300, Math.round(song.tempo * 10) / 10));
  fs.writeFileSync(path.join(dir, 'song.mtx'), F.writeMtx({ ...mtx, sections: [] })); fs.writeFileSync(path.join(dir, 'bank.bin'), mtx.sections[0].data);
  const events = M.arrangedEvents(r, kit, programs, drumMap), notes = [];
  await Promise.all(r.projects.map(async (p, i) => {
    const od = path.join(dir, `p${i}`), span = Math.min((p.to - p.from) * r.block * ms16, 75000);
    fs.mkdirSync(od);
    fs.writeFileSync(path.join(od, 's.xy'), [`samples ${dir}/bank.bin`, `restore ${dir}/song.mtx`, 'expect restore_rc 0', `projload ${i + 1}`, 'master 4096', 'wait 300', 'wav out.wav', 'tap PLAY', `wait ${Math.ceil(span + 500)}`, 'wavstop'].join('\n') + '\n');
    const h = await run(host, [path.join(od, 's.xy'), od], path.resolve(path.dirname(host), '../..'));
    if (/FAIL expect|FAIL restore/.test(h.out)) { check(false, `${name}: the firmware refused the file\n${h.out.slice(-600)}`); return; }
    const got = fs.readFileSync(path.join(od, 'midi_out.txt'), 'utf8').split('\n').map((l) => /^(\d+) ms: (\w+) (\w+) (\w+)/.exec(l)).filter(Boolean)
      .map((m) => ({ ms: +m[1], st: parseInt(m[2], 16), note: parseInt(m[3], 16), vel: parseInt(m[4], 16) })).filter((x) => (x.st & 0xf0) === 0x90 && x.vel && (x.st & 15) < 7);
    const lo = p.from * r.block * 24, hi = p.to * r.block * 24;
    const want = events.flatMap((t) => t.events.filter((e) => e.tick >= lo - 12 && e.tick < hi - 12).map((e) => ({ t: t.key, ms: Math.max(0, ((e.tick - lo) / 24) * ms16), note: t.kind === 'inst' ? e.note : null, vel: e.vel }))).filter((e) => e.ms < span - 60);
    // the log's clock starts before PLAY: line up on the first note
    const t0 = Math.min(...got.map((x) => x.ms)) - Math.min(...want.map((x) => x.ms)), left = got.map((x) => ({ ...x, ms: x.ms - t0 })).filter((x) => x.ms < span - 60);
    let hit = 0, worst = 0, vel = 0; const missed = [];
    for (const e of want) {
      const k = left.findIndex((g) => (g.st & 15) === e.t && (e.note === null || g.note === e.note) && Math.abs(g.ms - e.ms) <= 12 && (e.note !== null || Math.abs(g.vel - e.vel) <= 6));
      if (k < 0) missed.push(e); else { hit++; worst = Math.max(worst, Math.abs(left[k].ms - e.ms)); if (Math.abs(left[k].vel - e.vel) > 6) vel++; left.splice(k, 1); }
    }
    const w = fs.readFileSync(path.join(od, 'out.wav')), pcm = new Int16Array(w.buffer.slice(w.byteOffset + 44, w.byteOffset + 44 + ((w.length - 44) & ~1)));
    let sum = 0, peak = 0; for (const x of pcm) { sum += x * x; peak = Math.max(peak, Math.abs(x)); }
    const db = 20 * Math.log10(Math.sqrt(sum / pcm.length) / 32768 + 1e-9), pk = 20 * Math.log10(peak / 32768 + 1e-9);
    notes.push(`  project ${i + 1}: ${hit} of ${want.length} notes played on time (worst ${worst} ms), ${left.length} extra, ${vel} at another velocity; ${db.toFixed(1)} dB, peak ${pk.toFixed(1)}`);
    check(!missed.length && !left.length && !vel, `${name}, project ${i + 1}: missed ${JSON.stringify(missed.slice(0, 4))} extra ${JSON.stringify(left.slice(0, 4))}`);
    check(db > -45, `${name}, project ${i + 1} is silent`);
    if (outAt >= 0) fs.copyFileSync(path.join(od, 'out.wav'), path.join(args[outAt + 1], `${name.replace(/\.midi?$/i, '')} ${i + 1}.wav`));
  }));
  fs.rmSync(dir, { recursive: true, force: true });
  return [line, ...notes.sort()].join('\n');
}
for (const s of await Promise.all(songs.map(one))) console.log(s);
console.log(bad ? `${bad} checks failed` : 'all good');
process.exit(bad ? 1 : 0);
