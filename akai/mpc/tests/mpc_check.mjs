// MPC_GM, MIDI2MPC and Circuit2MPC against the rules of the MPC's own files.
//   node akai/mpc/tests/mpc_check.mjs [song.mid | pack@n ...] [--out FOLDER]
// Made-up songs always run; MIDI files and Circuit packs are extra. Every project is read back and compared field by field with the
// template it came from (an MPC refuses a project with a missing field or a whole number where it expects a decimal), and
// its notes with the song's. --out also writes the projects, ready to copy to an MPC.
import fs from 'node:fs';
import path from 'node:path';
import { parseMidi, inMainMeter } from '../../../novation/circuit/js/midifile.js';
import { writeSMF } from '../../../novation/circuit/js/midiwrite.js';
import { loadPack } from '../../../novation/circuit/js/pack.js';
import { renderJobs } from '../../../novation/circuit/js/c2c/render.js';
import { analyse, wavInfo, planRenders, useRenders } from '../../../native-instruments/maschine/js/c2ms-core.js';
import * as F from '../js/mpc-format.js';
import * as S from '../js/mpc-sounds.js';
import * as G from '../js/mpc-song.js';
import * as M from '../js/m2mpc-core.js';
import * as C from '../js/c2mpc-core.js';
import { measure } from '../js/mpc-level.js';
import { repo, T, gm, get, check, raw, checkProgram, both, save, saveTo, finish } from './project_check.mjs';

const args = process.argv.slice(2), outAt = args.indexOf('--out'), out = outAt < 0 ? null : args[outAt + 1], files = args.filter((a, i) => !a.startsWith('--') && (outAt < 0 || i !== outAt + 1));
saveTo(out);

// ---------- the container ----------
{
  const t = T.mpc3, back = raw(await F.writeContainer(t.header, 'project', t.project));
  check(JSON.stringify(back.data) === JSON.stringify(t.project), 'a template written and read is the same, decimals and big numbers included');
  check(F.toJson({ a: F.F(1), b: F.F(0.5), c: F.F(1e-9), d: 3 }) === '{"data":{"a":1.0,"b":0.5,"c":1e-9,"d":3}}', 'decimals keep their point');
  check([0, 35, 36, 127].every((n) => F.noteForPad(F.padForNote(n)) === n) && F.padForNote(36) === 0 && F.padName(17) === 'B02', 'pads and notes');
  const wav = F.writeWav({ audio: new Int16Array(100), root: 62, loop: [10, 90] }), dv = new DataView(wav.buffer), again = F.tagWav(wav, { root: 62, loop: [10, 90] });
  check(wavInfo(wav).frames === 100 && Buffer.compare(Buffer.from(wav.subarray(0, 44)), Buffer.from(again.subarray(0, 44))) === 0 && again.length === wav.length && dv.getUint32(4, true) === wav.length - 8, 'WAV with root and loop');
  check(JSON.stringify(C.barsFor(64)) === '{"bars":4,"timeSig":[4,4]}' && JSON.stringify(C.barsFor(12)) === '{"bars":1,"timeSig":[3,4]}' && JSON.stringify(C.barsFor(7)) === '{"bars":1,"timeSig":[7,16]}' && JSON.stringify(C.barsFor(88)) === '{"bars":2,"timeSig":[11,4]}', 'odd scene lengths as bars');
}

// ---------- the limiter ----------
// Its settings at their defaults (0 dB, 0 dB, 0 ms, 316 ms) are what an MPC Live III wrote for an untouched one (mpc-mate's Berlin-34).
check(F.limiterInsert({ gain: 0, ceiling: 0, lookAhead: 0, release: 10 ** 2.5 }).plugin.state === '123.AMjUSA....PPIIEHLkVaoQWYxA......................................................................A....X........nO...f+.........vO..........PRtkFc..kTEMUQT4TPMUTA....', 'the limiter state is as an MPC saves it');

// ---------- the pack ----------
{
  const errors = [];
  let n = 0;
  for (const x of [...gm.programs, ...gm.kits]) {
    const list = await S.packFiles(T.mpc3, x, await get(x.file)), { data } = raw(list[0].data), wavs = new Map(list.slice(1).map((f) => [path.basename(f.name), f.data]));
    checkProgram(data, T.mpc3, data.samples, errors, x.name);
    if (data.samples.some((s) => !wavs.has(s.path)) || wavs.size !== data.samples.length) errors.push(`${x.name}: samples`);
    for (const ins of data.drum.instruments) { const l = ins.layersv[0], w = l.sampleName && wavInfo(wavs.get(l.sampleFile)); if (w && (l.sliceInfo.End > w.frames || (l.sliceInfo.LoopMode && l.sliceInfo.LoopStart >= l.sliceInfo.End))) errors.push(`${x.name}: ${l.sampleName} region`); }
    if (x.starts) for (let g = 35; g <= 81; g++) if (!data.drum.instruments[F.padForNote(g)].layersv[0].sampleName.includes(` ${g} `)) errors.push(`${x.name}: drum ${g}`);
    n++;
    if (out && [1, 34, 49, 81].includes(x.program ?? 0)) save(list, 'MPC_GM');
    if (out && x.gs === 0) save(list, 'MPC_GM');
  }
  check(!errors.length, `the pack: ${errors.slice(0, 5).join('; ')}`);
  console.log(`MPC_GM: ${n} programs`);
}

// ---------- MIDI files ----------
const midiSong = async (bytes, name, opts = {}) => {
  const midi = inMainMeter(parseMidi(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length))), r = M.arrange(midi, gm, { name, ...opts });
  await M.addSounds(r.song, get);
  const total = r.song.order.reduce((n, o) => n + o.repeats * Object.values(r.song.sequences[o.sequence].notes).reduce((k, x) => k + x.length, 0), 0);
  check(total === r.stats.notes, `${name}: ${total} of ${r.stats.notes} notes in the sequences`);
  check(r.song.parts.every((p) => p.gain <= 6 && p.gain >= -40), `${name}: levels`);
  console.log(`${name}: ${r.totalBars} bars, ${r.song.order.length} places, gains ${r.song.parts.map((p) => p.gain.toFixed(0)).join(' ')}${r.stats.shortened ? `, ${r.stats.shortened} notes cut at a sequence's end` : ''}`);
  return r.song;
};
{
  const X = 120, dr = [], ba = [], pn = [], st = [];
  for (let b = 0; b < 24; b++) for (let s = 0; s < 16; s++) {
    const t = (b * 16 + s) * X, c = [0, 5, 7, 3][(b >> 1) % 4];
    if (s % 8 === 0) dr.push({ tick: t, dur: 40, note: 36, vel: 112 });
    if (s % 8 === 4) dr.push({ tick: t, dur: 40, note: 38, vel: 104 });
    dr.push({ tick: t, dur: 40, note: s === 14 ? 46 : 42, vel: s % 4 ? 58 : 92 });
    if (s % 4 === 0) ba.push({ tick: t, dur: 3 * X, note: 33 + c, vel: 100 });
    if (s === 0) for (const n of [57, 60, 64]) pn.push({ tick: t, dur: 15 * X, note: n + c, vel: 80 });
    if (s === 0 && b % 4 === 0) st.push({ tick: t, dur: 40 * X, note: 76 + b, vel: 70 });
  }
  const mk = () => writeSMF({ ppq: 480, tempo: 110, timeSig: [4, 4], tracks: [{ name: 'Drums', ch: 10, events: dr }, { name: 'Bass', ch: 1, program: 33, events: ba }, { name: 'Piano', ch: 2, program: 0, events: pn }, { name: 'Out 1/2', ch: 3, program: 48, events: st }] });
  await both(await midiSong(new Uint8Array(mk()), 'Made up'), 'Made up');
  await both(await midiSong(new Uint8Array(mk()), 'Made up whole', { seqBars: 0 }), 'Made up whole');
}
const open = async (file) => { const b = fs.readFileSync(file); return loadPack(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), file); };
const tone = (j) => { const n = Math.round((j.hold + 0.5) * 48000), f = 440 * 2 ** ((j.note - 69) / 12), x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = 0.5 * Math.sin((2 * Math.PI * f * i) / 48000) * (i / 48000 < j.hold ? 1 : Math.exp(-(i / 48000 - j.hold) * 8)); return x; };
async function circuit(file, only, rendered = true) {
  const pack = await open(file), wavs = new Map();
  for (const s of pack.samples) if (s.present) wavs.set(s.slot, new Uint8Array(await pack.zip.get(s.url)()));
  const info = (slot) => wavInfo(wavs.get(slot));
  for (const e of pack.projects.filter((p) => !p.empty && !p.error && (!only || p.slot === only - 1)).slice(0, only ? 1 : 4)) {
    const an = analyse(pack, e), name = `${C.defaultName(pack, e)} ${e.slot + 1}`, jobs = rendered ? planRenders(an) : [], renders = jobs.length ? useRenders(jobs, await renderJobs(jobs, { render: async (j) => tone(j) })) : null;
    const r = C.tracksOf(an, info, gm, { name, renders }), { song, warnings } = await C.buildSong(an, r, { info, wav: (s) => wavs.get(s), get, gm, name });
    if (!song.parts.length) continue;
    const total = song.order.reduce((n, o) => n + o.repeats * Object.values(song.sequences[o.sequence].notes).reduce((k, x) => k + x.length, 0), 0), all = r.groups.reduce((n, g) => n + g.notes.length, 0);
    const { peak, loud } = measure(song);
    // A Rhythm's levels and velocities are straight gains, and a velocity counts as squared in our projects.
    if (an.rhythm) for (const p of song.parts) check(Math.abs(p.gain - song.parts[0].gain - 20 * Math.log10(Math.max(1, an.tracks[p.track].level) / Math.max(1, an.tracks[song.parts[0].track].level))) < 0.05, `${name}: ${p.name} is as loud as on the Rhythm`);
    check(peak <= -2.9 && (peak > -3.1 || song.parts.some((p) => p.gain > 5.9)), `${name}: the mix peaks at ${peak.toFixed(1)} dBFS`);
    console.log(`${name}: peak ${peak.toFixed(1)}, loudest 3 s ${loud.toFixed(1)} dBFS, limiter +${song.limiter.gain} dB`);
    check(total >= all * 0.98 && total <= all, `${name}: ${total} of ${all} notes in the sequences`);
    console.log(`${name}: scenes ${an.order.map((s) => s + 1).join(' ')}, ${song.parts.map((p) => `${p.name}${p.kind === 'drum' ? ` (${p.pads.length} pads)` : ''}`).join(', ')}${warnings.length ? `; ${warnings.join(' ')}` : ''}`);
    await both(song, name);
    // Drums as one kit: the same samples at the same times, and the same pads on an MPC Sample either way.
    const o = { info, wav: (s) => wavs.get(s), get, gm, name }, heard = (s) => G.timeline(s).list.map((x) => `${x.at.toFixed(4)}|${x.track}|${x.velocity}|${x.dur.toFixed(4)}`).sort().join(), flat = song.parts.filter((p) => p.kind === 'drum'), kit = (await C.buildSong(an, r, { ...o, kit: true })).song;
    check(heard(kit) === heard(song) && kit.parts.filter((p) => p.kind === 'drum').length === Math.min(1, flat.length) && kit.parts.length === song.parts.length - Math.max(0, flat.length - 1), `${name}: one drum kit`);
    check(song.parts.length <= 8 && song.parts.every((p, i) => !i || p.track > song.parts[i - 1].track), `${name}: a track each, in the Circuit's order`);
    const pads = (s) => G.planPads(s).pads.map((p) => `${p.pad} ${p.sample.name}`).join(); check(pads(kit) === pads(song), `${name}: the MPC Sample's pads`);
    await both(kit, `${name} kit`);
    // Mutes: what is left is the whole song without that track in that scene, and without the muted track.
    const used = song.parts.map((p) => p.track), at = an.sections.length - 1, off = used[0], gone = used.at(-1), cell = new Set([`${at}|${off}`]);
    const less = (await C.buildSong(an, C.tracksOf(an, info, gm, { name, renders, cellMutes: cell }), { ...o, muted: new Set([gone]) })).song;
    const spots = (s, keep) => G.timeline(s).list.filter(keep).map((x) => `${x.at.toFixed(4)}|${x.track}|${x.velocity}`).sort().join();
    check(G.timeline(song).starts.length === an.sections.length && spots(less, () => true) === spots(song, (x) => x.track !== gone && !(x.play === at && x.track === off)), `${name}: muting a cell and a track`);
  }
}
{ // A Circuit Tracks project's mixer: levels are straight gains, pans go left to right.
  const pack = await open(path.join(repo, 'novation/circuit/undefined/ui.circuittrackspack')), wavs = new Map(), e = pack.projects.find((p) => !p.empty && !p.error);
  for (const s of pack.samples) if (s.present) wavs.set(s.slot, new Uint8Array(await pack.zip.get(s.url)()));
  const L = [50, 100, 25, 80, 100, 64, 0, 127], X = [0, 64, 32, 64, 127, 64, 96, 64];
  e.project.mixerLevels = L.slice(0, 4); e.project.mixerPans = X.slice(0, 4); e.project.drumConfigs.forEach((d, i) => { d.level = L[4 + i]; d.pan = X[4 + i]; });
  const info = (slot) => wavInfo(wavs.get(slot)), an = analyse(pack, e), r = C.tracksOf(an, info, gm, {});
  for (const kit of [false, true]) {
    const { song, warnings } = await C.buildSong(an, r, { info, wav: (s) => wavs.get(s), get, gm, kit }), got = new Map();
    for (const p of song.parts) if (p.id === 'drums') for (const x of p.pads) got.set(x.track, [p.gain + x.gain, x.pan]); else got.set(p.track, [p.gain, p.pan]);
    const base = got.get(4)[0];
    for (const [t, [gain, pan]] of got) check(Math.abs(gain - base - (L[t] ? 20 * Math.log10(L[t] / 100) : -40)) < 0.05 || gain === -40, `Tracks mixer: level of track ${t + 1}${kit ? ', one kit' : ''} (${(gain - base).toFixed(1)} dB)`), check(Math.abs(pan - X[t] / 127) < 1e-6, `Tracks mixer: pan of track ${t + 1}`);
    check(got.size === 7 && warnings.some((w) => w.startsWith('Drum 3 is at level 0')), `Tracks mixer: ${got.size} tracks and a warning`);
  }
}
for (let v = 8; v < 128; v++) check(Math.abs(40 * Math.log10(C.rhythmVelocity(v) / 127) - 20 * Math.log10(v / 127)) < 0.25, `Rhythm velocity ${v} is as loud`);
const extra = files.length ? files : [];
for (const f of [path.join(repo, 'novation/circuit/undefined/ui.circuittrackspack'), path.join(repo, 'novation/circuit/undefined/mutes.circuittrackspack')]) if (fs.existsSync(f)) await circuit(f);
for (const f of extra) {
  const [file, n] = f.split('@');
  if (/\.midi?$/i.test(file)) await both(await midiSong(new Uint8Array(fs.readFileSync(file)), path.basename(file).replace(/\.\w+$/, '')), path.basename(file)); else await circuit(file, +n || null);
}
finish();
