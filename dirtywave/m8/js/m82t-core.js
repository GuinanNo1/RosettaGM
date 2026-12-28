// SPDX-License-Identifier: MPL-2.0
// Tracker2m8 the other way: an M8 song (.m8s, alone or in a bundle with its samples) to a Polyend Tracker project. The song is played
// through as an M8 would (each track its own chains, phrases, transposes and grooves), and m8-song.js's arrangement of it is written as
// Tracker patterns and instruments with polyend/tracker/js/ptfile.js. Samplers bring their samples; the M8's synths can't be read as sound,
// so each plays a General MIDI sound the user picks. No DOM here.
import * as T from '../../../polyend/tracker/js/ptfile.js?v=20261228d';
import { volumeFor } from '../../../polyend/tracker/js/tgm.js?v=20261228d';
import { microTicks, gateTicks, MODELS } from '../../../polyend/tracker/js/m2tr-core.js?v=20261228d';
import * as S from '../../../akai/mpc/js/mpc-sounds.js?v=20261226f';
import { zoneFor } from '../../../akai/mpc/js/mpc-song.js?v=20261226f';
import { padForNote } from '../../../akai/mpc/js/mpc-format.js?v=20261226f';
import { guessProgram } from '../../../novation/circuit/js/song.js';
import * as F from './m8-format.js?v=20261228e';
import { Sounds, evenBlocks, limitSounds, headOf, audioOf, resampled, gainOfMix, timeline } from './m8-song.js?v=20261228e';
import { toCells, shape, flatten, isJunk, dice, SEND_DB } from './t2m8-core.js?v=20261228e';

export { MODELS };
const U = T.USTEPS_PER_STEP, RATE = 44100;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const KIND = { 0: 'WavSynth', 1: 'MacroSynth', 2: 'Sampler', 3: 'MIDI out', 4: 'FM synth', 5: 'HyperSynth', 6: 'External' };
export const isSynth = (type) => type === 0 || type === 1 || type === 4 || type === 5;
// Commands (firmware 4 and later).
const C = { ARP: 0, CHA: 1, DEL: 2, GRV: 3, HOP: 4, KIL: 5, RND: 6, RNL: 7, RET: 8, REP: 9, NTH: 11, PSL: 12, PBN: 13, PVB: 14, PVX: 15, SNG: 19, TBL: 20, TPO: 24, TSP: 25, OFF: 26, PIT: 0x81, FIN: 0x82, STA: 0x84, SLI: 0x92 };
const NAMES = { [C.ARP]: 'arp', [C.RND]: 'random', [C.RNL]: 'random', [C.REP]: 'repeat', [C.NTH]: 'chance', [C.PSL]: 'slide', [C.PBN]: 'slide', [C.PVB]: 'slide', [C.PVX]: 'slide', [C.SNG]: 'song', [C.TBL]: 'tables', [C.TSP]: 'song' };

// ---------- files ----------
export const songsIn = (files) => files.filter((f) => !isJunk(f.path) && /\.m8s$/i.test(f.path)).map((f) => f.path);
/** { song (m8-format's), samples: Map(instrument -> wav | null), name, blocks: [first song row], used: Map(instrument -> notes), warnings } */
export async function readM8(files, path = songsIn(files)[0]) {
  if (path === undefined) throw new Error('there is no M8 song (.m8s) in it.');
  const song = F.readSong(await files.find((f) => f.path === path).bytes()), dir = path.replace(/[^/]*$/, ''), all = files.filter((f) => !isJunk(f.path) && /\.wav$/i.test(f.path)), samples = new Map(), read = new Map();
  if (song.version[0] < 4) throw new Error(`this song is from M8 firmware ${song.version.join('.')}. Load and save it with firmware 4 or later first.`);
  const norm = (p) => p.toLowerCase().replace(/^\//, '');
  for (const [i, x] of song.instruments.entries()) {
    if (x.type !== 2 || !x.path) continue;
    const want = norm(x.path), base = want.split('/').pop(), hit = all.find((f) => norm(f.path) === norm(dir + x.path)) ?? all.find((f) => norm(f.path).endsWith(`/${want}`) || norm(f.path) === want) ?? all.find((f) => norm(f.path).split('/').pop() === base);
    if (hit && !read.has(hit)) read.set(hit, F.readWav(await hit.bytes()));
    samples.set(i, hit ? read.get(hit) : null);
  }
  const blocks = song.rows.map((_, r) => r).filter((r) => song.rows[r].some((c) => c !== null) && (r === 0 || song.rows[r - 1].every((c) => c === null)));
  if (!blocks.length) throw new Error('this song has no chains.');
  return { song, samples, name: song.name || path.split('/').pop().replace(/\.m8s$/i, ''), blocks };
}

// ---------- the sequencer ----------
/** Plays one block of song rows: { ticks, marks, tempos, tracks: [[hit]], lost } ; hit: { t (24ths of a quarter), end, kill, ins, note, v, pit, fin, sta, sli }. */
export function playM8(m8, { row = m8.blocks[0], muted = new Set() } = {}) {
  const { song } = m8, last = (() => { let r = row; while (r < song.rows.length && song.rows[r].some((c) => c !== null)) r++; return r; })(), lost = {}, count = (k) => { lost[k] = (lost[k] ?? 0) + 1; };
  const LIMIT = 24 * 4 * 1024, tempos = [], late = [];
  const run = (t, until, first) => {
    const list = [], starts = [];
    let at = 0, r = row, hop = 0, groove = 0, step = 0, ins = null, passes = 0, stopped = false;
    const ticksOf = () => { const g = song.grooves[groove], size = g.findIndex((x) => x === F.NONE), n = size < 0 ? g.length : size; if (!n) return 6; const v = g[step % n]; step++; return v; };
    while (at < until && !stopped) {
      if (r >= last || song.rows[r][t] === null) { if (first || at === 0) break; r = row; passes++; if (song.rows[r][t] === null) break; }
      starts.push(at);
      const chain = song.rows[r][t], from = at;
      for (let k = 0; k < song.chains[chain].length && !stopped; k++) {
        const by = new Map(song.phrases[song.chains[chain][k]].map((x) => [x.row, x])), up = song.transposes[chain][k];
        let y = hop, jump = false;
        for (hop = 0; y < F.ROWS && !jump; y++) {
          const x = by.get(y), fx = x?.fx ?? [], get = (c) => fx.find((f) => f[0] === c)?.[1];
          if (get(C.GRV) !== undefined) { groove = get(C.GRV) & 31; step = 0; }
          const ticks = ticksOf();
          if (!ticks) continue;
          if (x && at < until) {
            const h = get(C.HOP), del = get(C.DEL) ?? 0, tempo = get(C.TPO);
            if (tempo) tempos.push({ t: at, bpm: tempo });
            if (h === F.NONE) stopped = true; else if (h !== undefined) { jump = true; hop = h & 15; }
            const first1 = fx[0]?.[0] === C.CHA ? fx[0][1] >> 4 : 15, plays = first1 >= 15 || dice(song.chains[chain][k], y, t, passes, starts.length) < (first1 / 15) * 100;
            if (x.ins < F.MAX_INSTRUMENTS) ins = x.ins;
            if (x.note < 0x80 && ins !== null && plays) {
              const lift = song.instruments[ins].transpose ? up + song.transpose : 0, hit = { t: at + del, note: x.note, up: lift, ins, v: x.v === F.NONE ? 100 : x.v, pit: ((get(C.PIT) ?? 0) << 24) >> 24, fin: ((get(C.FIN) ?? 0) << 24) >> 24, sta: get(C.STA) ?? 0, sli: get(C.SLI) };
              const off = get(C.OFF), kil = get(C.KIL), ret = get(C.RET);
              if (kil !== undefined) { hit.end = hit.t + Math.max(0, kil); hit.kill = true; } else if (off !== undefined) hit.end = hit.t + Math.max(0, off);
              if (hit.end === undefined || hit.end > hit.t) list.push(hit);
              if (ret !== undefined) {                     // RET XY: every Y ticks for the rest of the row, X changes the level; X0: once, after X ticks
                const every = ret & 15, bend = ret >> 4, slope = every ? (bend < 8 ? -bend : bend - 8) * 4 : 0;
                if (every) for (let n = 1; del + n * every < ticks; n++) list.push({ ...hit, t: hit.t + n * every, v: clamp(hit.v + slope * n, 1, 0x7f) }); else if (bend && del + bend < ticks) list.push({ ...hit, t: hit.t + bend });
              }
              for (const [c] of fx) if (NAMES[c]) count(NAMES[c]); else if (c >= 27 && ![C.PIT, C.FIN, C.STA, C.SLI].includes(c)) count(c >= 0x80 ? 'params' : 'mixer');
            } else if (x.note === F.NOTE_OFF) list.push({ t: at + del, stop: true });
            else if (x.note >= 0x80) {
              if (get(C.KIL) !== undefined) list.push({ t: at + del + get(C.KIL), stop: true, kill: true }); else if (get(C.OFF) !== undefined) list.push({ t: at + del + get(C.OFF), stop: true });
              if (x.v !== F.NONE) count('moves');
              for (const [c] of fx) if (c >= 27) count(c >= 0x80 ? 'params' : 'mixer'); else if (NAMES[c]) count(NAMES[c]);
            }
          }
          at += ticks;
        }
        if (at - from > LIMIT) break;
      }
      if (at === from) break;                              // an empty chain, or a groove of nothing
      r++;
    }
    return { list, starts, at };
  };
  const once = Array.from({ length: F.TRACKS }, (_, t) => { if (song.rows[row][t] === null) { if (song.rows.slice(row, last).some((x) => x[t] !== null)) late.push(t + 1); return null; } return run(t, LIMIT, true); });
  const ticks = Math.min(LIMIT, Math.max(0, ...once.map((x) => x?.at ?? 0)));
  Object.keys(lost).forEach((k) => delete lost[k]); tempos.length = 0;
  const full = once.map((x, t) => (x && x.at && !muted.has(t) ? run(t, ticks, false) : null)), live = full.filter(Boolean);
  const tracks = full.map((x) => {
    if (!x) return [];
    const l = x.list.filter((h) => h.t < ticks).sort((a, b) => a.t - b.t);
    return l.map((h, i) => { if (h.stop) return null; const n = l[i + 1]; if (n?.stop && n.t < (h.end ?? Infinity)) return { ...h, end: n.t, kill: !!n.kill }; return { ...h, end: h.end ?? Infinity }; }).filter(Boolean);
  });
  const marks = live.length ? live[0].starts.filter((s) => live.every((x) => x.starts.includes(s))) : [0];
  const seen = new Map(tempos.sort((a, b) => a.t - b.t).map((x) => [x.t, x.bpm]));
  return { ticks, marks, tempos: [...seen].map(([t, bpm]) => ({ t, bpm })), tracks, lost, late };
}
/** How often each instrument plays: Map(instrument -> { notes, low, high, tracks }) */
export function usesOf(m8, row) {
  const out = new Map();
  playM8(m8, { row }).tracks.forEach((l, t) => l.forEach((h) => { const u = out.get(h.ins) ?? { notes: 0, low: 127, high: 0, tracks: new Set() }; u.notes++; u.low = Math.min(u.low, h.note + h.up); u.high = Math.max(u.high, h.note + h.up); u.tracks.add(t); out.set(h.ins, u); }));
  return new Map([...out].sort((a, b) => a[0] - b[0]));
}
/** The General MIDI sound a synth starts on: from its name, else by how low it plays. 1-based program, or 'k1' for a kit. */
export function guessFor(ins, use) {
  const g = guessProgram(ins.name || '', -1);
  if (g >= 0) return String(g + 1);
  if (/kick|snare|hat|clap|perc|drum|\bBD|\bSD|\bHH|tom|cym/i.test(ins.name)) return 'k1';
  return use && (use.low + use.high) / 2 < 30 ? '39' : ins.type === 4 ? '5' : '82';
}

// ---------- the sounds ----------
// An envelope's times: evenly falling in dB, measured for the release (docs/m8-file-format.md) and taken to be the same for the others.
const envSec = (b) => (b ? 0.2 * 3.68 ** ((b - 96) / 48) : 0);
export function envOf(x) {
  for (let k = 0; k < 4; k++) {
    const [head, amount, a, b, c, d] = x.mods.slice(k * 6, k * 6 + 6), type = head >> 4;
    if ((head & 15) !== 1) continue;
    const base = { delay: 0, amount: amount / 255, lift: true, exp: true, attack: envSec(a) / 3.5 };
    if (type === 0) return { env: { ...base, hold: envSec(b) / 3.5, decay: envSec(c), sustain: 0 }, release: 0.01 };
    if (type === 1) return { env: base.attack > 0.001 || (c < 255 && b < 255) ? { ...base, hold: 0, decay: envSec(b), sustain: c / 255 } : null, release: Math.max(0.004, envSec(d) / 3.5) };
    return { env: null, release: 0.01, moves: true };
  }
  return { env: null, release: 0.005 };
}
export const FILTERS = { 1: 0, 2: 1, 3: 2, 6: 0, 7: 1 };                       // M8 filter type -> Tracker's low, high, band
const REVERSED = new Set([1, 3, 5, 7, 10, 13]), LOOPS = { 2: 'forward', 3: 'forward', 4: 'ping', 5: 'ping', 6: 'forward', 7: 'forward', 8: 'ping' };
/** A sampler's audio as it plays: from its start, looping its way, with its envelope. slice: which one, or null. more: { stereo: keep it, filter: worked in } */
export function sampleFor(x, wav, { sta, slice }, env, speed, name, { stereo = false, filter = null } = {}) {
  let made = null;
  const make = () => {
    if (made) return made;
    const n = wav.frames, mono = wav.mono ??= wav.ch.length < 2 ? wav.ch[0] : wav.ch[0].map((v, i) => (v + wav.ch[1][i]) / 2), chs = stereo ? wav.ch.slice(0, 2) : [mono];
    let from = 0, to = n, loop = null, kind = LOOPS[x.play];
    if (slice !== null) { const c = cuesOf(x, wav); from = c[slice]; to = c[slice + 1] ?? n; } else {
      const start = (x.start + sta) & 255;
      from = Math.floor((start / 256) * n); to = x.length === 255 ? n : Math.min(n, from + Math.max(64, Math.ceil(((x.length + 1) / 256) * n)));
      if (kind) loop = !start && !x.loopStart && x.length === 255 && wav.loop && wav.loop[1] <= n ? [...wav.loop] : [Math.max(0, Math.floor((x.loopStart / 256) * n) - from), to - from];
      if (loop && loop[1] - loop[0] < 32) loop = null;
    }
    const parts = chs.map((c) => c.slice(from, Math.max(from + 2, to))), size = parts[0].length;
    if (REVERSED.has(x.play)) { parts.forEach((p) => p.reverse()); if (loop) loop = [size - loop[1], size - loop[0]].map((v) => clamp(v, 0, size)); }
    const flat = loop ? parts.map((p) => flatten(p, loop, kind)) : null;
    return (made = shape(flat ? { ch: flat.map((f) => f.ch[0]), loop: flat[0].loop } : { ch: parts, loop: null }, { env, filter, speed: (speed * wav.rate) / RATE }));
  };
  return { name, rate: wav.rate, get pcm() { return { ch: make().ch, rate: wav.rate }; }, get loop() { return make().loop; } };
}
export const cuesOf = (x, wav) => (x.slice === 1 ? (wav.cues?.length ? [...(wav.cues[0] ? [0] : []), ...wav.cues.filter((c) => c < wav.frames)] : [0]) : Array.from({ length: x.slice }, (_, i) => Math.floor((i * wav.frames) / x.slice)));

/**
 * opts: { row (first song row), muted: Set of tracks, sounds: { instrument: '<program>' | 'k<kit>' | 'off' }, effects, name, gm, get }
 * -> { arr, lost, warnings, ticksPerStep }
 */
export async function convert(m8, opts = {}) {
  const { sounds: picks = {}, effects = true, gm, get, name = m8.name } = opts, { song, samples } = m8, r = playM8(m8, opts), warnings = [], lost = { ...r.lost }, voices = new Map();
  if (r.late.length) warnings.push(`Track${r.late.length > 1 ? 's' : ''} ${r.late.join(', ')} ${r.late.length > 1 ? 'have' : 'has'} chains further down but none on the first row, so the M8 leaves ${r.late.length > 1 ? 'them' : 'it'} silent, and so does this.`);
  const uses = new Set(r.tracks.flat().map((h) => h.ins)), silent = [];
  for (const i of uses) {
    const x = song.instruments[i], wav = samples.get(i);
    let pick = picks[i] ?? (isSynth(x.type) ? guessFor(x) : x.type === 2 && wav ? 'own' : 'off');
    if (pick === 'own' && !wav) pick = 'off';
    if (pick === 'off') { if (picks[i] !== 'off') silent.push(x); continue; }
    if (pick === 'own') voices.set(i, { x, wav, ...envOf(x) });
    else if (pick[0] === 'k') { const kit = S.kitFor(gm, +pick.slice(1) - 1); voices.set(i, { x, pads: S.kitPads(kit, await get(kit.file)), release: 0.02 }); }
    else { const p = gm.programs[clamp(+pick, 1, 128) - 1]; voices.set(i, { x, zones: S.programZones(p, await get(p.file)), release: p.release / 1000 }); }
    if (pick === 'own') {
      if (song.tables[i]) (lost.tableIns ??= new Set()).add(i);
      if (x.filter[0] && !(x.filter[0] in FILTERS)) (lost.filters ??= new Set()).add(i); else if (x.filter[0] && x.filter[1] < 255) (lost.nearFilters ??= new Set()).add(i);
      if ([0, 6, 12, 18].some((k) => { const h = x.mods[k], d = h & 15; return d && (d !== 1 || h >> 4 > 1); })) (lost.moving ??= new Set()).add(i);
      if (x.amp || x.filter[2] > 0x80) (lost.driven ??= new Set()).add(i);
      if (x.play >= 9) (lost.stretched ??= new Set()).add(i);
      if (wav.ch.length > 1) (lost.stereo ??= new Set()).add(i);
    }
  }
  if (silent.length) {
    const gone = silent.filter((x) => x.type === 2).map((x) => x.name || x.path.split('/').pop()), other = silent.filter((x) => x.type !== 2).length;
    if (gone.length) warnings.push(`${gone.length} sample${gone.length > 1 ? 's' : ''} missing, so ${gone.slice(0, 6).join(', ')}${gone.length > 6 ? ` and ${gone.length - 6} more` : ''} ${gone.length > 1 ? 'stay' : 'stays'} silent. Load the song's whole bundle (on the M8: Project, BUNDLE), or pick General MIDI sounds in step 2.`);
    if (other) warnings.push(`${other} MIDI or external instrument${other > 1 ? 's have' : ' has'} no sound of ${other > 1 ? 'their' : 'its'} own. Pick a General MIDI sound in step 2 to hear ${other > 1 ? 'them' : 'it'}.`);
  }
  // Six ticks to a Tracker step; three (32nd steps at twice the tempo) when more than a few notes would share a step.
  const lists = r.tracks.map((l) => l.filter((h) => voices.has(h.ins))), shared = (n) => lists.reduce((k, l) => k + l.length - new Set(l.map((h) => Math.floor(h.t / n))).size, 0), all = lists.reduce((n, l) => n + l.length, 0);
  const per = shared(6) > Math.max(2, all * 0.02) && shared(3) < shared(6) / 2 && r.ticks / 3 / 64 < 250 && song.tempo < 200 ? 3 : 6, total = Math.max(16, Math.ceil(r.ticks / per)), steps = Math.ceil(total / 16) * 16;
  const speedUp = 6 / per, first = r.tempos[0]?.t === 0 ? r.tempos[0].bpm : song.tempo, tempos = r.tempos.filter((x) => x.t > 0).map((x) => ({ step: Math.round(x.t / per), bpm: x.bpm * speedUp })), tempo = first * speedUp;
  const sec = (s) => 15 / ((tempos.findLast((x) => x.step <= s) ?? { bpm: tempo }).bpm), marks = r.marks.filter((t) => t % (per * 16) === 0).map((t) => t / per);
  const sendOf = (kind, b) => (effects && b ? clamp(127 * 10 ** (((b - (kind === 'reverb' ? 0xc0 : 0xe6)) * 0.2397) / 20), 1, 127) : 0), mixer = (t) => (song.mixer[t] ? 10 ** (((song.mixer[t] - 0xe0) * 0.2397) / 20) : 0);
  let arr;
  for (let detail = 0; detail < 3; detail++) {
    const pool = new Sounds(), zones = new Map(), groups = new Map(), stats = { notes: all, runs: 0, detail };
    const planned = lists.map((l, t) => l.map((h) => {
      const v = voices.get(h.ins), { x } = v, look = { pan: x.pan / 256, reverb: sendOf('reverb', x.reverb), delay: sendOf('delay', x.delay) }, amp = F.gainOfV(h.v) * (x.dry ? 10 ** (((x.dry - F.DRY) * 0.2397) / 20) : 0) * mixer(t), base = { u: (h.t * U) / per, end: h.end === Infinity ? Infinity : (h.end * U) / per, kill: h.kill, look, name: x.name || KIND[x.type] };
      if (v.pads) { const p = v.pads.find((y) => y.pad === padForNote(clamp(h.note + h.up + 24, 35, 81))); return p && { ...base, amp, z: { sample: p.sample, root: 60, release: 0.02 }, note: 60, semis: 0, kit: v, name: p.sample.name.replace(/^\d+ \S+ \d+ /, '') }; }
      const semis = h.note + h.up + h.pit + x.pitch - F.C4, cents = ((x.fine - 128 + h.fin) / 128) * 100;
      if (v.zones) { const note = clamp(semis + 60, 0, 119), z = detail >= 2 ? zoneFor(v.zones, 60) : zoneFor(v.zones, note); return { ...base, amp, z, note, gm: true }; }
      const sliced = x.slice > 0 || h.sli !== undefined, cues = sliced && cuesOf(x.slice ? x : { ...x, slice: 1 }, v.wav), slice = sliced ? clamp(h.sli ?? h.note + h.up, 0, cues.length - 1) : null, up = x.slice > 0 && h.sli === undefined ? h.pit + x.pitch : semis, slow = v.env && (v.env.sustain < 1 || v.env.attack > 0.06);
      const low = Math.max(-60, up), octave = slow && detail < 1 ? Math.round(up / 12) : 0, sta = detail >= 2 ? 0 : h.sta, key = [h.ins, slice, sta, Math.round(cents), octave].join(':');
      if (!zones.has(key)) zones.set(key, { list: [], x, v, sta, slice, root: 60 - cents / 100, at: 60, release: v.release, looped: true, label: slice === null ? base.name : `${base.name.slice(0, 9).trim()} ${slice + 1}` });
      const z = zones.get(key);
      z.list.push(up);
      return { ...base, amp, z, note: 60 + low, semis: low, own: true, name: z.label, group: slice !== null && x.slice > 0 && h.sli === undefined ? `${h.ins}:${up}:${Math.round(cents)}` : null };
    }).filter((h) => h && h.amp > 0));
    for (const z of zones.values()) { const s = z.list.sort((a, b) => a - b); z.sample = sampleFor(z.x, z.v.wav, z, z.v.env, 2 ** (s[s.length >> 1] / 12), z.label); }
    const filterOf = (x) => (x.filter[0] in FILTERS && x.filter[1] < 255 ? { type: FILTERS[x.filter[0]], cut: x.filter[1] / 255, res: (x.filter[2] / 255) * 4.3 } : null);
    const part = (key, of, h) => {                       // one of an instrument's slices or drums
      if (!groups.has(key)) groups.set(key, { of: { key, name: of.name, kind: 'slices', release: of.release, pan: h.look.pan, reverb: Math.round(h.look.reverb), delay: Math.round(h.look.delay), filter: of.filter }, list: new Map() });
      const g = groups.get(key), id = h.z.sample;
      if (!g.list.has(id)) g.list.set(id, { ...g.of, kind: 'zone', key: `${key}/${g.list.size}`, name: h.name, held: true, src: h.z.sample, root: h.own ? h.z.root - h.semis : 60, at: 60, slice: { of: g.of, n: g.list.size } });
      return g.list.get(id);
    };
    const cells = planned.map((l) => toCells(l.map((h) => {
      if (h.kit) return { ...h, sound: part(`k${pool.id(h.kit)}`, { name: h.kit.x.name || 'Drums', release: 0.02 }, h) };
      if (h.group) return { ...h, semis: 0, sound: part(`s${h.group}`, { name: h.z.x.name || 'Slices', release: h.z.release, filter: filterOf(h.z.x) }, h) };
      const sound = pool.zone(h.z, { name: h.name, ...h.look });
      if (h.own) sound.filter = filterOf(h.z.x);
      return { ...h, sound, semis: h.note - sound.at };
    }), steps, pool, sec, stats));
    arr = { name, tempo, steps, played: total, blocks: evenBlocks(marks, steps, 128), tempos, cells, stats };
    if (new Set(cells.flatMap((c) => [...c.values()].map((y) => headOf(y.x.sound)))).size <= T.SAMPLE_INSTRUMENTS) break;
  }
  for (const loose of [false, true]) pack(arr, loose);
  limitSounds(arr, T.SAMPLE_INSTRUMENTS);
  const [time, , back] = song.echo;
  if (effects && time) arr.echo = { steps: (time / 16) * speedUp, feedback: Math.sqrt(back / 256) };
  arr.tracks = r.tracks.map((l, t) => ({ id: t, name: `Track ${t + 1}`, notes: l.length }));
  return { arr, lost, warnings, ticksPerStep: per };
}

/**
 * More than 48 instruments: samples that play once (chords, runs, drums) move together into Beat Slice instruments, up to 48 in each, one
 * slice for each pitch they play at. Those with the fewest pitches go first. loose: whatever their release is.
 */
function pack(arr, loose) {
  const by = new Map();
  for (const t of arr.cells) for (const c of t.values()) { const h = headOf(c.x.sound); if (!by.has(h)) by.set(h, []); by.get(h).push(c); }
  let over = by.size - T.SAMPLE_INSTRUMENTS;
  if (over <= 0) return;
  const bags = new Map();
  for (const [s, cells] of by) {
    if (s.kind === 'slices' || s.filter || (s.kind === 'zone' && audioOf(s).loop)) continue;
    const key = [Math.round(s.pan * 32), s.reverb, s.delay, loose ? 0 : Math.round(Math.log2(s.release))].join(':'), pitches = [...new Set(cells.map((c) => c.x.semis))];
    if (!bags.has(key)) bags.set(key, []);
    if (pitches.length <= 12) bags.get(key).push({ s, cells, pitches });
  }
  for (const list of [...bags.values()].sort((a, b) => b.length - a.length)) {
    list.sort((a, b) => a.pitches.length - b.pitches.length);
    while (over > 0 && list.length > 1) {
      const mine = [];
      for (let room = T.MAX_SLICES; list.length && list[0].pitches.length <= room && mine.length <= over; ) { mine.push(list.shift()); room -= mine.at(-1).pitches.length; }
      if (mine.length < 2) break;
      const [{ s }] = mine, of = { key: `p${arr.stats.packed = (arr.stats.packed ?? 0) + 1}`, name: `Samples ${arr.stats.packed}`, kind: 'slices', held: true, release: Math.max(...mine.map((x) => x.s.release)), pan: s.pan, reverb: s.reverb, delay: s.delay };
      let n = 0;
      for (const m of mine) {
        const cut = new Map(m.pitches.map((p) => { const src = { get pcm() { const a = audioOf(m.s); return { ch: a.ch, rate: a.rate }; }, loop: null }; return [p, { ...of, kind: 'zone', key: `${of.key}/${n}`, name: m.s.name, src, root: 60 - p, at: 60, slice: { of, n: n++ } }]; }));
        for (const c of m.cells) c.x = { ...c.x, sound: cut.get(c.x.semis), semis: 0 };
      }
      over -= mine.length - 1;
    }
  }
}

// ---------- the Tracker project ----------
const MICRO = Array.from({ length: U }, (_, d) => { if (!d) return -1; let best = 0; for (let m = 0; m <= 100; m++) if (Math.abs(microTicks(m) - d) < Math.abs(microTicks(best) - d)) best = m; return best; });
const gateFor = (u) => { for (let v = 1; v <= 100; v++) if (gateTicks(v) >= u) return v; return 100; };
/** Loop frames a 16-bit point can name: the audio is made a little longer until both can be reached. */
function exact(audio, loop) {
  const [a, b] = loop, size = b - a;
  for (let len = b + 300; len < b + 6000; len++) if (loop.every((f) => T.pointToFrame(T.frameToPoint(f, len).point, len) === f)) { const x = new Float32Array(len); for (let i = 0; i < len; i++) x[i] = audio[i < b ? i : a + ((i - a) % size)]; return { audio: x, points: loop.map((f) => T.frameToPoint(f, len).point) }; }
  return { audio, points: loop.map((f) => T.frameToPoint(f, audio.length).point) };
}
const peak = (x) => { let m = 0; for (const v of x) if (Math.abs(v) > m) m = Math.abs(v); return m; };
const monoOf = (a) => (a.ch.length < 2 ? a.ch[0] : a.ch[0].map((v, i) => (v + a.ch[1][i]) / 2));
/**
 * opts: { name, model: 'og' | 'plus' } -> { files: [{ name, data }], instruments, patterns, bytes, limit, fits, trimmed }
 */
export function writeTracker(arr, { name, model = 'og' }) {
  const heads = new Map(), limit = MODELS[model].bytes, times = new Map();
  for (const { dur, x } of timeline(arr).list) times.set(x.sound, Math.max(times.get(x.sound) ?? 0, dur * 2 ** (x.semis / 12)));
  arr.cells.forEach((t, k) => { for (const c of t.values()) { const h = headOf(c.x.sound); if (!heads.has(h)) heads.set(h, { h, track: k, parts: new Map(), max: 0, min: Infinity }); const u = heads.get(h); u.max = Math.max(u.max, c.x.amp); u.min = Math.min(u.min, c.x.amp); if (h !== c.x.sound) u.parts.set(c.x.sound, 0); } });
  // More than 48 slices of one sample: a second instrument for the rest.
  const list = [...heads.values()].sort((a, b) => a.track - b.track).flatMap((u) => { const p = [...u.parts.keys()].sort((a, b) => a.slice.n - b.slice.n), out = []; if (!p.length) return [{ ...u, parts: null }]; for (let i = 0; i < p.length; i += T.MAX_SLICES) out.push({ ...u, parts: p.slice(i, i + T.MAX_SLICES) }); return out; });
  if (list.length > T.SAMPLE_INSTRUMENTS) throw new Error(`the song needs ${list.length} instruments and a Tracker project has ${T.SAMPLE_INSTRUMENTS}. Leave out a track.`);
  const pcm = (s, trim) => { const a = resampled(audioOf(s), RATE), x = monoOf(a); return !trim || a.loop ? { x, loop: a.loop } : { x: x.subarray(0, Math.max(64, Math.min(x.length, Math.ceil(((times.get(s) ?? 0) + s.release + 0.05) * RATE)))), loop: null }; };
  const cut = (trim) => list.map((u) => {
    if (!u.parts) { const { x, loop } = pcm(u.h, trim); return loop ? exact(x, loop) : { audio: x }; }
    const p = u.parts.map((s) => pcm(s, trim).x), len = p.reduce((n, x) => n + x.length + 64, 0), audio = new Float32Array(len), slices = [];
    let at = 0;
    for (const x of p) { let { point } = T.frameToPoint(at, len); while (point > 0 && T.pointToFrame(point, len) > at) point--; slices.push(point); audio.set(x, at); at += x.length + 64; }
    return { audio, slices };
  });
  const size = (l) => l.reduce((n, c) => n + c.audio.length * 2, 0);
  let made = cut(false), trimmed = false;
  if (size(made) > limit) { made = cut(true); trimmed = true; }
  // Levels: every sample at full scale, and its notes' volumes as loud as the mix needs; the mix peaks 3 dB below full scale. The Tracker's
  // volume goes 24 dB down from 50 and 24 dB up, so an instrument with notes quieter than that gets a quieter sample and higher volumes.
  const gain = gainOfMix(arr) * 10 ** (-3 / 20), index = new Map(), names = new Set(), instruments = list.map((u, i) => {
    const { h } = u, c = made[i], pk = peak(c.audio) || 1, low = 20 * Math.log10((u.min * gain * pk) / 0.98), up = Math.min((0.98 / pk) * 10 ** (Math.min(0, clamp(low + 23.5, -24, 0)) / 20), 250), pcm16 = Int16Array.from(c.audio, (v) => Math.round(v * up * 32767)), env = T.defaultInstrument().envelope;
    env[0] = { ...env[0], attack: 0, release: Math.round(clamp(h.release * 1000, 0, 10000)) };
    let title = F.fileName(h.name, 24).replace(/^\d+$/, 'Sample $&');
    for (let k = 2, base = title; names.has(title.toLowerCase()); k++) title = `${base} ${k}`;
    names.add(title.toLowerCase());
    if (u.parts) u.parts.forEach((s, n) => index.set(s, { i, up, note: T.FIRST_BEAT_SLICE_NOTE + n })); else index.set(h, { i, up });
    const send = (v) => (v > 0 ? clamp(Math.round(100 + (20 * Math.log10(Math.min(127, v) / 127)) / SEND_DB), 1, 100) : 0);
    const ins = { fileName: title, envelope: env, volume: volumeFor(20 * Math.log10(Math.max(1e-5, (u.max * gain) / up))), panning: Math.round(h.pan * 100), reverbSend: send(h.reverb), delaySend: send(h.delay), playMode: u.parts ? T.PLAY_MODE.beatSlice : c.points ? T.PLAY_MODE.loopForward : T.PLAY_MODE.oneShot };
    if (c.points) [ins.loopPoint1, ins.loopPoint2] = c.points;
    if (c.slices) ins.slices = c.slices;
    if (h.filter) Object.assign(ins, { filterEnable: 1, filterType: h.filter.type, cutOff: h.filter.cut, resonance: h.filter.res });
    return { slot: i + 1, name: title, bytes: T.writePti(ins, pcm16) };
  });
  // Patterns: one for each song row, or 128 steps of a longer one.
  const patterns = {}, playlist = [], seen = new Map(), tempos = new Map(arr.tempos.map((x) => [x.step, clamp(Math.round(x.bpm / 2), 5, 200)]));
  const rows = arr.cells.map((cells) => {
    const out = new Map(), own = [...cells.values()].sort((a, b) => a.step - b.step), at = (s) => { if (!out.has(s)) out.set(s, T.emptyStep()); return out.get(s); };
    own.forEach((c, k) => {
      const { i, up, note } = index.get(c.x.sound), st = at(c.step), u = Math.round((c.tick * U) / 6), n = own[k + 1], next = n ? n.step * 6 + n.tick : Infinity, end = c.len === undefined ? Infinity : c.step * 6 + c.tick + c.len;
      Object.assign(st, { note: note ?? clamp(60 + c.x.semis, 0, 119), instrument: i, volume: volumeFor(20 * Math.log10(Math.max(1e-5, (c.x.amp * gain) / up))), micromove: MICRO[u] });
      if (end >= next || end >= arr.steps * 6) return;
      const s = Math.floor(end / 6);
      if (s === c.step) st.fx[0] = { type: T.FX.GATE_LENGTH, value: gateFor(Math.round((c.len * U) / 6)) };
      else if (!cells.has(s)) Object.assign(at(s), { note: c.kill ? T.NOTE_OFF_CUT : T.NOTE_OFF, micromove: MICRO[Math.round(((end % 6) * U) / 6)] });
    });
    return out;
  });
  arr.blocks.forEach((from, b) => {
    const len = Math.min(128, (arr.blocks[b + 1] ?? arr.steps) - from), pat = T.emptyPattern(len);
    rows.forEach((r, t) => { for (let i = 0; i < len; i++) { const x = r.get(from + i); if (x) pat.tracks[t].steps[i] = { ...x, fx: x.fx.map((f) => ({ ...f })) }; } });
    for (let i = 0; i < len; i++) if (tempos.has(from + i)) pat.tracks[0].steps[i].fx[1] = { type: T.FX.TEMPO, value: tempos.get(from + i) };
    const key = `${len}${JSON.stringify(pat.tracks.slice(0, 8).map((t) => t.steps.slice(0, len)))}`;
    if (!seen.has(key)) { seen.set(key, seen.size + 1); patterns[seen.size] = pat; }
    playlist.push(seen.get(key));
  });
  if (playlist.length > T.SONG_SLOTS) throw new Error(`the song needs ${playlist.length} pattern slots and the Tracker has ${T.SONG_SLOTS}.`);
  const echo = arr.echo && { feedback: Math.round(clamp(arr.echo.feedback, 0, 0.95) * 100), time: Math.round(clamp((arr.echo.steps * 15000) / arr.tempo, 1, 3000)), params: 0x80 };
  const files = T.projectFolder({ name, tempo: arr.tempo, patternLength: 64, playlist, snapToZero: 0, trackNames: arr.tracks?.map((t) => t.name), ...(echo ? { delay: echo } : {}) }, patterns, instruments);
  const bytes = size(made);
  return { files: files.map((f) => ({ name: f.path, data: f.bytes })), instruments, patterns: Object.keys(patterns).length, playlist, bytes, limit, fits: bytes <= limit, trimmed };
}
