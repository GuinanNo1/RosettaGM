// EP2MPC and Move2MPC.
//   node akai/mpc/tests/ep_move_check.mjs [project.ppak | set.ablbundle ...] [--out FOLDER]
// A made-up EP project and a made-up Move Set always run: the projects are read back, and the pitch, time, length and pad of what they play are
// compared with sums done by hand. Files named are extra. Each project also goes through project_check.mjs, as in mpc_check.mjs.
import fs from 'node:fs';
import path from 'node:path';
import * as P from '../../../teenage-engineering/ep/js/epproject.js';
import { writeTar } from '../../../teenage-engineering/ep/js/eptar.js';
import { templateFromData } from '../../../teenage-engineering/ep/js/rhythm2ep.js';
import { writeZip } from '../../../novation/circuit/js/vendor/zip.js';
import { readWav } from '../../../dirtywave/m8/js/m8-format.js';
import * as E from '../js/e2mpc-core.js';
import * as V from '../js/mv2mpc-core.js';
import * as G from '../js/mpc-song.js';
import { noteForPad } from '../js/mpc-format.js';
import { measure } from '../js/mpc-level.js';
import { json, gm, get, check, both, saveTo, finish } from './project_check.mjs';

const args = process.argv.slice(2), outAt = args.indexOf('--out');
if (outAt >= 0) saveTo(args[outAt + 1]);
const extra = args.filter((a, i) => a !== '--out' && (outAt < 0 || i !== outAt + 1)), near = (a, b, by, what) => check(Math.abs(a - b) <= by, `${what}: ${a}, not ${b}`);
const buf = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length), B = 960;
const freq = (x, rate) => { let c = 0, a = -1, b = 0; for (let i = 1; i < x.length; i++) if (x[i - 1] < 0 && x[i] >= 0) { const t = i - x[i] / (x[i] - x[i - 1]); if (a < 0) a = t; else { c++; b = t; } } return c ? (c * rate) / (b - a) : 0; };
/** What an MPC 3 project plays: [{ at, length, hz, sec, track, pad, mute, velocity }], in order. */
function heard({ got, list }) {
  const wavs = new Map(list.slice(1).map((f) => { const w = readWav(f.data); return [path.basename(f.name, '.wav'), { hz: freq(w.ch[0], w.rate), sec: w.frames / w.rate, channels: w.ch.length }]; }));
  return got.map((x) => { const w = wavs.get(x.sample); return { ...x, hz: w.hz * 2 ** (x.tune / 12), sec: w.sec, channels: w.channels }; }).sort((a, b) => a.at - b.at || a.track.localeCompare(b.track));
}
const total = (song) => song.order.reduce((n, o) => n + o.repeats * Object.values(song.sequences[o.sequence].notes).reduce((k, x) => k + x.length, 0), 0);
function level(song, what) { const { peak } = measure(song); check(peak <= -2.9 && (peak > -3.1 || G.usedParts(song).some((p) => p.gain > 5.9)), `${what}: the mix peaks at ${peak.toFixed(1)} dBFS`); check(song.limiter.gain >= 2 && song.limiter.gain <= 15, `${what}: limiter ${song.limiter.gain}`); }

// ---------- the EP ----------
const RATE = 46875, sine = (hz, sec, rate = RATE) => Float32Array.from({ length: Math.round(rate * sec) }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / rate));
const epWav = (x, o = {}) => P.epWav({ channels: 1, rate: RATE, pcm: new Uint8Array(Int16Array.from(x, (v) => Math.round(v * 32767)).buffer), ...o });
function epProject() {
  const t = templateFromData(json('teenage-engineering/ep/data/ep40-template.json')), per = RATE / 375, two = new Float32Array(RATE * 2), long = (n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, 0], f32 = (v) => [...new Uint8Array(Float32Array.of(v).buffer)];
  two.set(sine(375, 1)); two.set(sine(750, 1), RATE);                       // a multisample: 375 Hz (root 66) for the low keys, 750 Hz (78) for the high ones
  const zone = (from, lo, hi, root) => ({ 'sample.start': from, 'sample.end': from + RATE, 'sample.lokey': lo, 'sample.hikey': hi, 'sound.rootnote': root, 'sound.loopstart': from + 100 * per, 'sound.loopend': from + 200 * per });
  const sounds = [[900, 'Kick', epWav(sine(100, 0.3))], [901, 'Snare', epWav(Float32Array.of(...sine(1000, 0.2), ...sine(200, 0.3)))], [902, 'Hat', epWav(sine(3000, 0.2))],
    [903, 'Keys', epWav(two, { playmode: 'key', tnge: { 'sample.mode': 'multi', regions: [zone(0, 0, 71, 66), zone(RATE, 72, 127, 78)] } })], [904, 'Lead', epWav(sine(440, 1))], [905, 'Break', epWav(sine(500, 2))]];
  const pads = [   // [group, printed pad order (1 2 3 4 …), settings, bytes set by hand]
    [0, 0, { sound: 900 }], [0, 8, { sound: 901, volume: 50, pan: -16 }, { 4: long(RATE / 5), 8: long(RATE / 10) }], [0, 1, { sound: 902 }, { 22: [1] }], [0, 2, { sound: 902 }, { 17: [12], 22: [1] }],
    [1, 0, { sound: 903, mode: 'key' }], [1, 1, { sound: 904, mode: 'legato', root: 69 }, { 17: [5], 26: [30] }], [1, 2, { sound: 904, mode: 'key', root: 69 }], [2, 0, { sound: 905 }, { 21: [1], 12: f32(60) }], [3, 0, { sound: 3 }]];
  const file = new Map(), T = P.TICKS_PER_BEAT, n = (i, beat, note = 60, vel = 127, dur = 0.25) => ({ pos: Math.round(beat * T), pad: P.PAD_ORDER[i], note, vel, dur: Math.round(dur * T) });
  for (const [g, i, set, bytes] of pads) { const d = P.padFile(set); for (const [at, v] of Object.entries(bytes ?? {})) d.set(v, +at); file.set(`${g}:${P.PAD_ORDER[i]}`, d); }
  const patterns = { a01: [1, [n(0, 0), n(8, 1), n(1, 2, 60, 64), n(2, 2.5)]], b01: [2, [n(0, 0, 54, 127, 1), n(0, 0, 78, 127, 1), n(1, 4, 69, 127, 1), n(1, 4.5, 71, 127, 1), n(2, 6, 81, 127, 1)]], c01: [1, [n(0, 3)]], d01: [1, [n(0, 0, 60)]] };
  const settings = P.settingsFile(t.settings, 120, { params: [{}, { [P.GROUP_PARAM.level]: 0.5 }, {}, {}] }), files = [{ name: 'pads' }];
  P.GROUPS.forEach((g, gi) => { files.push({ name: `pads/${g}` }); for (let i = 0; i < 12; i++) files.push({ name: `pads/${g}/p${String(i + 1).padStart(2, '0')}`, data: file.get(`${gi}:${i}`) ?? P.padFile({}) }); });
  files.push({ name: 'patterns' }, ...Object.entries(patterns).map(([k, [bars, l]]) => ({ name: `patterns/${k}`, data: P.patternFile(bars, l) })));
  files.push({ name: 'scenes', data: P.scenesFile(t.scenes, [[1, 1, 0, 0], [1, 0, 1, 1]], [1, 2, 2, 1]) }, { name: 'settings', data: settings }, { name: 'fx_settings', data: P.fxFile(t.fx, P.FX.reverb) });
  return writeZip([{ name: '/projects/P01.tar', data: writeTar(files) }, ...sounds.map(([slot, name, data]) => ({ name: `/sounds/${slot} ${name}.wav`, data }))]).arrayBuffer();
}
{
  const ep = await E.readEp(await epProject(), 'Made up EP'), key = (label) => ep.pads.find((p) => E.padLabel(p) === label).key, c = await E.convert(ep, { gm, get }), { song } = c;
  check([0, 2, 3, 6, 9, 11].map(E.mpcPad).join() === '12,14,8,4,0,2', 'the EP\'s pads on the MPC\'s: 7 is A13, ENTER is A03');
  check(JSON.stringify(song.order) === '[{"sequence":0,"repeats":1},{"sequence":1,"repeats":2},{"sequence":0,"repeats":1}]' && song.sequences.map((s) => s.bars).join() === '2,1', `order ${JSON.stringify(song.order)}`);
  check(song.parts.map((p) => `${p.name} ${p.kind}`).join() === 'Group A drum,Group B drum,B1 Keys keys,B2 Lead keys,Group C drum,Group D drum', `parts: ${song.parts.map((p) => `${p.name} ${p.kind}`)}`);
  const h = heard((await both(song, 'Made up EP')).mpc3), at = (beat, track) => h.filter((x) => x.at === beat * B && (!track || x.track.startsWith(track)));
  const kick = at(0, 'Group A')[0]; near(kick.hz, 100, 1, 'kick'); check(kick.pad === 4, `EP pad 1 is A05 (${kick.pad})`);
  const snare = at(1, 'Group A')[0]; near(snare.hz, 200, 2, 'the snare starts at its trim'); near(snare.sec, 0.1, 0.001, 'and ends there'); check(snare.pad === 14, 'EP pad 9 is A15');
  const [hat, high] = [at(2, 'Group A')[0], at(2.5, 'Group A')[0]]; near(high.hz / hat.hz, 2, 0.001, 'a pad an octave up'); check(hat.mute === high.mute && hat.mute > 0 && hat.sample === high.sample && !kick.mute, 'pads in a mute group, one sample for both'); check(hat.velocity === 64, 'velocity');
  check(at(4, 'Group A').length === 1, 'a 1-bar pattern repeats in a 2-bar scene');
  const keys = at(0, 'B1').map((x) => x.hz).sort((a, b) => a - b); near(keys[0], 187.5, 0.5, 'low key range'); near(keys[1], 750, 1, 'high key range');
  near(at(4, 'B2')[0].hz, 440 * 2 ** (5.3 / 12), 0.5, 'pitch +5 and fine +30'); near(at(4.5, 'B2')[0].hz, 440 * 2 ** (7.3 / 12), 0.5, 'and two semitones up'); check(song.parts.find((p) => p.name.startsWith('B2')).mono, 'a legato pad is mono');
  const solo = at(6, 'Group B')[0]; near(solo.hz, 880, 1, 'a pad played at one pitch is on its group\'s pads'); check(solo.length === B && solo.pad === 6, 'with its length, on A07');
  const brk = at(11, 'Group C')[0]; near(brk.hz, 500, 5, 'time-stretched from 60 to 120 BPM, same pitch'); near(brk.sec, 1, 0.01, 'twice as fast');
  const fader = song.parts.find((p) => p.name === 'Group B').gain - song.parts.find((p) => p.name === 'Group A').gain; near(fader, -6.02, 0.05, 'a group\'s fader');
  const sn = song.parts[0].pads.find((p) => p.pad === 14); check(sn.pan === 0 && Math.abs(sn.gain + 30.1) < 0.1, `snare pan ${sn.pan}, level ${sn.gain}`);
  check(c.warnings.some((w) => /^D1 plays a sound that isn't in the backup/.test(w)), `warnings: ${c.warnings}`);
  level(song, 'Made up EP');
  // Melodies on the groups' pads: the same notes at the same pitch, four tracks at most.
  const g = (await E.convert(ep, { gm, get, layout: 'groups' })).song, h2 = heard((await both(g, 'Made up EP groups')).mpc3), sound = (l) => l.map((x) => `${x.at}|${x.hz.toFixed(1)}|${x.velocity}|${x.length}`).sort().join();
  check(g.parts.length === 4 && g.parts.every((p) => p.kind === 'drum') && sound(h) === sound(h2), `one track a group: ${g.parts.map((p) => p.name)}`);
  const lead = g.parts[1].pads.filter((p) => p.choke); check(lead.length === 2 && lead[0].choke === lead[1].choke && g.parts[1].pads.filter((p) => p.pad >= 16).length === 4, 'the legato pad\'s notes cut each other, from bank B');
  // Picks and mutes.
  const less = await E.convert(ep, { gm, get, muted: new Set([key('B1')]), sounds: { [key('A1')]: 'k1', [key('B2')]: '34', [key('D1')]: 'off' } });
  check(!less.where.has(key('B1')) && !less.where.has(key('D1')) && !less.warnings.length && less.song.parts.some((p) => p.name.startsWith('B2 ') && p.zones.length > 2), 'mutes and other sounds');
  await both(less.song, 'Made up EP picks');
}

// ---------- the Move ----------
function wav(x, rate = 44100) { const d = Buffer.alloc(44 + x.length * 2); d.write('RIFF', 0); d.writeUInt32LE(36 + x.length * 2, 4); d.write('WAVEfmt ', 8); d.writeUInt32LE(16, 16); d.writeUInt16LE(1, 20); d.writeUInt16LE(1, 22); d.writeUInt32LE(rate, 24); d.writeUInt32LE(rate * 2, 28); d.writeUInt16LE(2, 32); d.writeUInt16LE(16, 34); d.write('data', 36); d.writeUInt32LE(x.length * 2, 40); x.forEach((v, i) => d.writeInt16LE(Math.round(v * 32767), 44 + i * 2)); return new Uint8Array(d); }
function moveSet() {
  const clip = (beats, notes, o = {}) => ({ clip: { region: { start: 0, end: beats, loop: { start: 0, end: beats, isEnabled: true } }, notes: notes.map(([startTime, noteNumber, velocity = 100, duration = 0.5]) => ({ startTime, noteNumber, velocity, duration })), ...o } });
  const cell = (note, file, p = {}, choke = null) => ({ devices: [{ kind: 'drumCell', parameters: { Enabled: true, Voice_Envelope_Mode: 'A-H-D', Voice_Envelope_Hold: 60, Voice_Envelope_Decay: 1, Volume: 0, ...p }, deviceData: { sampleUri: `Samples/${file}.wav` } }], mixer: { volume: 0, pan: 0 }, drumZoneSettings: { receivingNote: note, chokeGroup: choke } });
  const song = { tempo: 120, timeSignature: { upper: 3, lower: 4 }, scenes: [{}, {}, {}], tracks: [
    { kind: 'midi', name: 'Kit', mixer: { volume: 0, pan: -0.5 }, devices: [{ kind: 'drumRack', chains: [cell(36, 'Kick'), cell(37, 'Two', { Voice_PlaybackStart: 0.5, Voice_PlaybackLength: 0.5, Pan: 1 }), cell(42, 'Hat', {}, 1), cell(46, 'Hat', { Voice_Transpose: 12, Voice_Detune: 0.5 }, 1)] }], clipSlots: [clip(3, [[0, 36], [1, 37], [2, 42, 64], [2.5, 46]]), clip(3, [[0, 36]]), clip(3, [[0, 36]])] },
    { kind: 'midi', name: 'Bell', mixer: { volume: -6, pan: 0 }, devices: [{ kind: 'melodicSampler', parameters: { Voice_Transpose: -12, Voice_AmplitudeEnvelope_Attack: 0.1, Voice_AmplitudeEnvelope_Decay: 1, Voice_AmplitudeEnvelope_Sustain: 0.2, Voice_AmplitudeEnvelope_Release: 2 }, deviceData: { sampleUri: 'Samples/Bell.wav' } }], clipSlots: [clip(6, [[0, 60], [5, 72, 100, 2]]), null, null] },
    { kind: 'midi', name: 'Pad', mixer: { volume: 0, pan: 0 }, devices: [{ kind: 'drift', name: 'Warm Strings', parameters: {} }], clipSlots: [clip(3, [[0, 60, 90, 3], [0, 64, 90, 3]]), null, null] },
    { kind: 'midi', name: 'Pad 2', mixer: { volume: 0, pan: 0 }, devices: [{ kind: 'drift', name: 'Warm Strings', parameters: {} }], clipSlots: [null, clip(3, [[0, 67, 90, 3]]), clip(3, [[0, 67, 90, 3]])] }] };
  const two = Float32Array.of(...sine(300, 0.5, 44100), ...sine(600, 0.5, 44100)), files = { Kick: sine(100, 0.3, 44100), Two: two, Hat: sine(3000, 0.2, 44100), Bell: sine(440, 1, 44100) };
  return writeZip([{ name: 'Song.abl', data: new TextEncoder().encode(JSON.stringify(song)) }, ...Object.entries(files).map(([n, x]) => ({ name: `Samples/${n}.wav`, data: wav(x) }))]).arrayBuffer();
}
{
  const an = V.analyse(await V.readSet(await moveSet(), 'Made up Move.ablbundle')), c = await V.convert(an, { gm, get, name: 'Made up Move' }), { song } = c;
  check(song.sequences.map((s) => `${s.name} ${s.bars}x${s.timeSig.join('/')}`).join() === 'Scene 1 2x3/4,Scene 2 1x3/4' && JSON.stringify(song.order) === '[{"sequence":0,"repeats":1},{"sequence":1,"repeats":2}]', `3/4, and two scenes the same: ${JSON.stringify(song.order)}`);
  check(c.sections.length === 3 && G.timeline(song).starts.length === 3, 'a column for each scene');
  const h = heard((await both(song, 'Made up Move')).mpc3), at = (beat, track) => h.filter((x) => x.at === beat * B && x.track === track);
  check(at(0, 'Kit')[0].pad === 0 && at(3, 'Kit').length === 1 && at(6, 'Kit').length === 1, 'the kit keeps its pads, and a short clip loops'); near(at(0, 'Kit')[0].hz, 100, 1, 'kick');
  const two = at(1, 'Kit')[0]; near(two.hz, 600, 2, 'a pad that starts halfway'); near(two.sec, 0.25, 0.001, 'and plays half of the rest'); near(at(2.5, 'Kit')[0].hz / at(2, 'Kit')[0].hz, 2 ** (12.5 / 12), 0.002, 'transpose and detune'); check(at(2, 'Kit')[0].mute === 1 && at(2.5, 'Kit')[0].mute === 1 && !two.mute, 'choke groups');
  near(at(0, 'Bell')[0].hz, 220, 0.5, 'the Sampler, an octave down'); near(at(5, 'Bell')[0].hz, 440, 0.5, 'and its next C'); check(at(5, 'Bell')[0].length === B, 'a note that runs past its clip ends with it');
  const [kit, bell] = song.parts; near(kit.pan, 0.25, 0.001, 'track pan'); near(kit.pads[1].pan, 1, 0.001, 'pad pan'); near(bell.gain - kit.gain, -6, 0.01, 'track level'); check(bell.zones[0].release === 2 && bell.zones[0].attack === 0.1, 'attack and release');
  check(c.warnings.some((w) => /^Track 2: the Sampler's decay/.test(w)), `warnings: ${c.warnings}`);
  level(song, 'Made up Move');
  const less = await V.convert(an, { gm, get, name: 'x', muted: new Set([1]), cellMutes: new Set(['1|0']) }), spots = (s, keep) => G.timeline(s).list.filter(keep).map((x) => `${x.at.toFixed(4)}|${x.part.track}|${x.note}`).sort().join();
  check(spots(less.song, () => true) === spots(song, (x) => x.part.track !== 1 && !(x.play === 1 && x.part.track === 0)), 'muting a track and a clip');
}

// ---------- files named ----------
for (const f of extra) {
  const a = buf(fs.readFileSync(f)), name = path.basename(f).replace(/\.\w+$/, '');
  if (/\.ablbundle$/i.test(f)) {
    const an = V.analyse(await V.readSet(a, name)), { song, warnings } = await V.convert(an, { gm, get, name });
    console.log(`${name}: ${song.parts.map((p) => p.name).join(', ')}, limiter +${song.limiter.gain} dB${warnings.length ? `; ${warnings.join(' ')}` : ''}`);
    level(song, name); await both(song, name);
  } else for (const layout of ['tracks', 'groups']) {
    const ep = await E.readEp(a, name), { song, warnings, count } = await E.convert(ep, { gm, get, layout });
    console.log(`${name} (${layout}): ${song.parts.map((p) => p.name).join(', ')}, limiter +${song.limiter.gain} dB${warnings.length ? `; ${warnings.join(' ')}` : ''}`);
    // Some projects hold the same pad, pitch and time twice; the MPC gets such a note once.
    const { scenes, play } = E.scenesOf(ep), all = [...count.values()].reduce((s, v) => s + v, 0), once = play.reduce((s, i) => s + new Set(scenes[i].notes.map((n) => `${n.key}|${n.pos}|${n.note}`)).size, 0);
    check(total(song) <= all && total(song) > once * 0.97, `${name}: ${total(song)} of ${once} notes (${all - once} more are doubles)`);
    level(song, name); await both(song, `${name} ${layout}`);
  }
}
finish();
