// SPDX-License-Identifier: MPL-2.0
// EP2m8 the other way: an M8 song (.m8s, alone or in a bundle with its samples) to an EP project (.ppak). The song is played through by
// m82t-core.js's sequencer. Each M8 instrument becomes one EP pad that plays all its notes (an instrument that plays a chord over three M8
// tracks is one pad playing chords), each slice of a sliced sample a pad of its own, and each song row a scene. The EP writer
// (teenage-engineering/ep/js/epwriter.js) lays out the project. The M8's synths can't be read as sound, so each plays a General MIDI sound
// the user picks: an EP_GM multisample, as MIDI2EP writes them. No DOM here.
import { epWav, readWav as readEpWav } from '../../../teenage-engineering/ep/js/epproject.js';
import { songToEP } from '../../../teenage-engineering/ep/js/epwriter.js?v=20261228e';
import * as S from '../../../akai/mpc/js/mpc-sounds.js?v=20261226f';
import { zoneFor } from '../../../akai/mpc/js/mpc-song.js?v=20261226f';
import { padForNote } from '../../../akai/mpc/js/mpc-format.js?v=20261226f';
import * as F from './m8-format.js?v=20261228e';
import { Sounds, audioOf, resampled } from './m8-song.js?v=20261228e';
import { playM8, usesOf, guessFor, isSynth, KIND, readM8, songsIn, sampleFor, envOf, cuesOf, FILTERS } from './m82t-core.js?v=20261228e';
import { biquad } from './t2m8-core.js?v=20261228e';
import { releaseByte } from './e2m8-core.js?v=20261228e';

export { usesOf, guessFor, isSynth, KIND, readM8, songsIn };
export const MAX_PADS = 48, GROUP_PADS = 12, BAR = 96;                     // a 4/4 bar in 24ths of a quarter
const POSITIONS = 98;                                                        // song positions, one kept for the writer's silent last scene
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const DB = 0.2397;                                                           // a step of DRY, the sends and the mixer (docs/m8-file-format.md)
export const MEMORY = { ep40: 128, ep133: 64, ep1320: 32 };                  // MB of sample memory (docs/ep-file-formats.md, epmodels.js)

/** The groups M8 tracks go to unless the user says otherwise: one each up to four tracks, else two or so to a group. */
export function defaultGroups(on) {
  const used = on.map((x, t) => (x ? t : -1)).filter((t) => t >= 0), out = Array(F.TRACKS).fill(0);
  used.forEach((t, i) => { out[t] = used.length <= 4 ? i : t >> 1; });
  return out;
}

/** Scenes: from one song row to the next (whole 4/4 bars only). When that is more than the EP can string together, rows are joined. */
export function sectionsOf(marks, ticks, most = POSITIONS) {
  const bars = Math.max(1, Math.ceil(ticks / BAR - 0.001)), rows = [...new Set([0, ...marks.filter((t) => t % BAR === 0 && t < ticks).map((t) => t / BAR)])].sort((a, b) => a - b);
  let cuts = rows.flatMap((b, i) => { const end = rows[i + 1] ?? bars, l = []; for (let x = b; x < end; x += 16) l.push(x); return l; });
  for (let size = 2; cuts.length > most && size <= 64; size *= 2) { const keep = [0]; for (const c of cuts) if (c - keep.at(-1) >= size) keep.push(c); cuts = keep; }
  return cuts.map((b, i) => ({ from: b * BAR, bars: (cuts[i + 1] ?? bars) - b }));
}

/**
 * opts: { row (first song row), muted: Set of tracks, sounds: { instrument: '<program>' | 'k<kit>' | 'own' | 'off' }, effects, name, gm, get, groups: [0..3 for
 *   each M8 track] } -> { arr (for the preview: what the EP will play), song (epwriter's), groups, pads, lost, warnings }
 */
export async function convert(m8, opts = {}) {
  const { sounds: picks = {}, effects = true, gm, get, name = m8.name } = opts, { song, samples } = m8, r = playM8(m8, opts), warnings = [], lost = { ...r.lost }, voices = new Map(), silent = [];
  if (r.late.length) warnings.push(`Track${r.late.length > 1 ? 's' : ''} ${r.late.join(', ')} ${r.late.length > 1 ? 'have' : 'has'} chains further down but none on the first row, so the M8 leaves ${r.late.length > 1 ? 'them' : 'it'} silent, and so does this.`);
  for (const i of new Set(r.tracks.flat().map((h) => h.ins))) {
    const x = song.instruments[i], wav = samples.get(i);
    let pick = picks[i] ?? (isSynth(x.type) ? guessFor(x) : x.type === 2 && wav ? 'own' : 'off');
    if (pick === 'own' && !wav) pick = 'off';
    if (pick === 'off') { if (picks[i] !== 'off') silent.push(x); continue; }
    if (pick === 'own') {
      voices.set(i, { x, wav, ...envOf(x) });
      if (song.tables[i]) (lost.tableIns ??= new Set()).add(i);
      if (x.filter[0] && !(x.filter[0] in FILTERS)) (lost.filters ??= new Set()).add(i); else if (x.filter[0] && x.filter[1] < 255) (lost.nearFilters ??= new Set()).add(i);
      if ([0, 6, 12, 18].some((k) => { const h = x.mods[k], d = h & 15; return d && (d !== 1 || h >> 4 > 1); })) (lost.moving ??= new Set()).add(i);
      if (x.amp || x.filter[2] > 0x80) (lost.driven ??= new Set()).add(i);
      if (x.play >= 9) (lost.stretched ??= new Set()).add(i);
    } else if (pick[0] === 'k') { const kit = S.kitFor(gm, +pick.slice(1) - 1); voices.set(i, { x, pads: S.kitPads(kit, await get(kit.file)), release: 0.02 }); } else {
      const p = gm.programs[clamp(+pick, 1, 128) - 1], bytes = await get(p.file);
      voices.set(i, { x, zones: S.programZones(p, bytes), release: p.release / 1000, program: p, bytes });
    }
  }
  const gone = silent.filter((x) => x.type === 2).map((x) => x.name || x.path.split('/').pop()), other = silent.length - gone.length;
  if (gone.length) warnings.push(`${gone.length} sample${gone.length > 1 ? 's' : ''} missing, so ${gone.slice(0, 6).join(', ')}${gone.length > 6 ? ` and ${gone.length - 6} more` : ''} ${gone.length > 1 ? 'stay' : 'stays'} silent. Load the song's whole bundle (on the M8: Project, BUNDLE), or pick General MIDI sounds in step 2.`);
  if (other) warnings.push(`${other} MIDI or external instrument${other > 1 ? 's have' : ' has'} no sound of ${other > 1 ? 'their' : 'its'} own. Pick a General MIDI sound in step 2 to hear ${other > 1 ? 'them' : 'it'}.`);
  if (r.tempos.some((x) => x.t > 0)) warnings.push('The song changes tempo. An EP project has one, so it plays at the first all the way.');
  const tempo = r.tempos[0]?.t === 0 ? r.tempos[0].bpm : song.tempo, total = Math.max(1, r.ticks);
  const sendOf = (kind, b) => (effects && b ? clamp(127 * 10 ** (((b - (kind === 'reverb' ? 0xc0 : 0xe6)) * DB) / 20), 1, 127) : 0), mixer = (t) => (song.mixer[t] ? 10 ** (((song.mixer[t] - 0xe0) * DB) / 20) : 0);
  // Pads, with their notes. When there are more than 48, a sample's different starts (STA) go first.
  let pads;
  for (let detail = 0; detail < 2; detail++) {
    pads = new Map();
    r.tracks.forEach((list, t) => {
      const mine = list.filter((h) => voices.has(h.ins));
      mine.forEach((h, k) => {
        const v = voices.get(h.ins), { x } = v, amp = F.gainOfV(h.v) * (x.dry ? 10 ** (((x.dry - F.DRY) * DB) / 20) : 0) * mixer(t), after = mine[k + 1]?.t ?? total, end = Math.min(h.end, after), base = { x, v, name: x.name || KIND[x.type] };
        if (!(amp > 0)) return;
        let key, make, semis = h.note + h.up + h.pit + x.pitch - F.C4;
        if (v.pads) {
          const p = v.pads.find((y) => y.pad === padForNote(clamp(h.note + h.up + 24, 35, 81)));
          if (!p) return;
          key = `${h.ins}:k${p.note}`; make = { z: { sample: p.sample, root: 60, release: 0.02 }, hit: true, name: p.sample.name.replace(/^\d+ /, '') }; semis = 0;
        } else if (v.zones) { key = `${h.ins}:gm`; make = { name: `EP_GM ${S.programName(v.program)}` }; } else {
          const sliced = x.slice > 0 || h.sli !== undefined, cues = sliced && cuesOf(x.slice ? x : { ...x, slice: 1 }, v.wav), slice = sliced ? clamp(h.sli ?? h.note + h.up, 0, cues.length - 1) : null, sta = detail ? 0 : h.sta;
          if (h.fin) lost.fine = (lost.fine ?? 0) + 1;
          if (x.slice > 0 && h.sli === undefined) semis = h.pit + x.pitch;
          key = [h.ins, slice, sta].join(':'); make = { slice, sta, own: true, name: slice === null ? base.name : `${base.name} ${slice + 1}` };
        }
        if (!pads.has(key)) pads.set(key, { ...base, ...make, key, ins: h.ins, hits: [], on: Array(F.TRACKS).fill(0) });
        const p = pads.get(key);
        p.on[t]++;
        p.hits.push({ t: h.t, end, cut: h.end >= after, semis, note: clamp(60 + semis, 0, 127), amp, track: t });
      });
    });
    if (pads.size <= MAX_PADS) break;
  }
  pads = [...pads.values()];
  if (pads.length > MAX_PADS) {
    const out = new Set([...pads].sort((a, b) => a.hits.length - b.hits.length).slice(0, pads.length - MAX_PADS));
    warnings.push(`The song needs ${pads.length} pads and an EP has 48, so the ${out.size} least used sound${out.size > 1 ? 's are' : ' is'} left out: ${[...out].slice(0, 5).map((p) => p.name).join(', ')}${out.size > 5 ? ' and more' : ''}.`);
    pads = pads.filter((p) => !out.has(p));
  }
  pads.sort((a, b) => home(a) - home(b) || a.ins - b.ins || (a.slice ?? 0) - (b.slice ?? 0));
  // Groups: each pad in its M8 track's; a full group's last pads go where there is most room.
  const want = opts.groups ?? defaultGroups(r.tracks.map((l) => l.length > 0)), room = Array(4).fill(GROUP_PADS), moved = [];
  for (const p of pads) if (room[want[home(p)]] > 0) { p.group = want[home(p)]; room[p.group]--; } else moved.push(p);
  for (const p of moved) { p.group = room.indexOf(Math.max(...room)); room[p.group]--; }
  if (moved.length) warnings.push(`A group has 12 pads, so ${moved.length} sound${moved.length > 1 ? 's are' : ' is'} in another group than the rest of ${moved.length > 1 ? 'their tracks' : 'its track'}.`);

  // Their samples. What the preview plays and what goes on the EP are the same audio.
  const pool = new Sounds(), cells = Array.from({ length: F.TRACKS }, () => new Map()), stats = { notes: 0 };
  for (const p of pads) {
    const { x, v } = p, look = { pan: x.pan / 256, reverb: sendOf('reverb', x.reverb), delay: sendOf('delay', x.delay), name: p.name, held: true };
    p.look = look; p.once = together(p.hits); p.top = Math.max(...p.once.map((h) => h.amp));
    if (p.own) {
      const s = p.hits.map((h) => h.semis).sort((a, b) => a - b), cut = x.filter[0] in FILTERS && x.filter[1] < 255 ? biquad({ type: FILTERS[x.filter[0]], cut: x.filter[1] / 255, res: (x.filter[2] / 255) * 4.3 }) : null;
      p.z = { sample: sampleFor(x, v.wav, p, v.env, 2 ** (s[s.length >> 1] / 12), p.name, { stereo: true, filter: cut }), root: 60 - ((x.fine - 128) / 128) * 100 / 100, at: 60, release: v.release, looped: true };
    }
    if (p.z) p.sound = pool.zone(p.z, look);
    for (const h of p.hits) {
      stats.notes++;
      const s = p.sound ?? pool.zone(zoneFor(v.zones, h.note), { ...look, keys: false });
      cells[h.track].set(h.t, { step: h.t / F.TICKS, tick: 0, x: { sound: s, semis: h.note - s.at, amp: h.amp }, len: Math.max(1, h.end - h.t) });
    }
  }
  const sections = sectionsOf(r.marks, total), steps = sections.reduce((n, s) => n + s.bars, 0) * 16;
  const arr = { name, tempo, steps, played: Math.ceil(total / F.TICKS), blocks: sections.map((s) => s.from / F.TICKS), tempos: [], cells, stats };
  arr.tracks = r.tracks.map((l, t) => ({ id: t, name: `Track ${t + 1}`, notes: l.length }));

  // The EP writer's song: a track for each pad.
  const hits = [];
  pads.forEach((p, i) => {
    for (const h of p.once) hits.push({ track: i, sound: i, tick: h.t, note: h.semis ? h.note : p.program || p.v.zones ? h.note : null, vel: clamp(Math.round(127 * Math.sqrt(h.amp / p.top)), 1, 127), dur: h.end - h.t });
  });
  const ids = new Map(), at = sections.map((s) => s.from), of = (t) => at.findLastIndex((x) => x <= t), bySection = sections.map(() => []);
  for (const h of hits) bySection[of(h.tick)].push([h.track, h.tick - at[of(h.tick)], h.note, h.vel, h.dur]);
  const list = sections.map((s, i) => { const k = JSON.stringify([s.bars, bySection[i].sort((a, b) => a[1] - b[1] || a[0] - b[0] || a[2] - b[2])]); if (!ids.has(k)) ids.set(k, ids.size + 1); return { id: ids.get(k), label: `Scene ${ids.get(k)}`, tick: s.from, length: s.bars * BAR }; });
  const out = { name, tempo, ppq: 24, tracks: pads.map((p) => ({ name: p.name, level: 127, pan: clamp(Math.round((p.x.pan / 256) * 128), 0, 127), reverb: p.look.reverb, delay: p.look.delay, release: releaseByte(p.v.release) })), sounds: [], hits, sections: list, fxOff: !effects };
  const wet = (k) => pads.reduce((n, p) => n + (p.look[k] > 6 ? 1 : 0), 0);
  if (wet('reverb') && wet('delay')) warnings.push('The song uses reverb and delay. An EP project has one effect, so it gets the one the song uses more, and each group\'s FX amount covers both.');
  return { arr, song: out, pads, groups: pads.map((p) => p.group), scenes: ids.size, sections: list, lost, warnings };
}
/** The same note on two tracks at once is one note on a pad, as loud as both. */
function together(hits) {
  const by = new Map();
  for (const h of hits) {
    const k = `${h.t}:${h.semis}`, was = by.get(k);
    by.set(k, was ? { ...was, amp: was.amp + h.amp, end: Math.max(was.end, h.end) } : h);
  }
  return [...by.values()].sort((a, b) => a.t - b.t || b.amp - a.amp);
}
const home = (p) => p.on.indexOf(Math.max(...p.on));

// ---------- the EP project ----------
const peakOf = (a) => { let m = 0; for (const c of a.ch) for (const v of c) m = Math.max(m, Math.abs(v)); return m; };
const RATES = new Set([44100, 46875, 48000]);
const pcm16 = (ch, gain) => { const n = ch.length, x = new Int16Array(ch[0].length * n); ch.forEach((c, k) => { for (let i = 0; i < c.length; i++) x[i * n + k] = clamp(Math.round(c[i] * gain * 32767), -32768, 32767); }); return new Uint8Array(x.buffer); };
const region = (n, a, b) => ({ 'sample.start': 0, 'sample.end': n, 'sample.lokey': 0, 'sample.hikey': 127, 'sound.rootnote': 60, 'sound.loopstart': a, 'sound.loopend': b });
/** A sound as an EP WAV. A loop becomes a one-range multisample, as the EP-40 has loops only there; the EP plays on past the loop's end when a note is let go, so the loop goes on there and fades. */
function wavOf(a, gain) {
  const src = RATES.has(a.rate) ? a : resampled(a, 44100);
  if (!src.loop) return epWav({ channels: src.ch.length, rate: src.rate, pcm: pcm16(src.ch, gain) });
  const [s, e0] = src.loop, size = e0 - s, end = s + size * Math.max(1, Math.ceil((src.rate * 0.1) / size)), tail = Math.round(src.rate * 0.2), n = end + tail + Math.round(src.rate * 0.02);
  const ch = src.ch.map((c) => { const x = new Float32Array(n); for (let i = 0; i < end + tail; i++) x[i] = c[i < e0 ? i : s + ((i - s) % size)] * (i < end ? 1 : 1 - (i - end) / tail); return x; });
  return epWav({ channels: ch.length, rate: src.rate, pcm: pcm16(ch, gain), playmode: 'key', tnge: { 'sample.mode': 'multi', regions: [region(n, s, end)], 'envelope.release': 15 } });
}
/** An EP_GM multisample at another level. TrackerGM's key ranges are its regions, in order, each with the gain that evens them out. */
function gmWav(v, gain) {
  const w = readEpWav(v.bytes), x = new Int16Array(w.pcm.slice().buffer), gains = new Map(S.zonesOf(v.program).map((z) => [z.i, 10 ** ((z.gain - S.REF_GAIN) / 20)]));
  w.tnge.regions.forEach((q, i) => { const g = gain * (gains.get(i) ?? 1); for (let k = q['sample.start']; k < q['sample.end']; k++) x[k] = clamp(Math.round(x[k] * g), -32768, 32767); });
  return epWav({ channels: 1, rate: w.rate, pcm: new Uint8Array(x.buffer), playmode: 'key', tnge: { 'sample.mode': 'multi', regions: w.tnge.regions, 'envelope.release': 15 } });
}
/**
 * made: convert()'s; template: epwriter's; opts: { name, model, firstSlot } -> { blob, report }. Every pad is at volume 100 and its sample carries its
 * level, so the balance doesn't depend on how the EP's volume works; the loudest sound peaks 3 dB below full scale.
 */
export async function writeEp(made, template, { name, model = 'ep40', firstSlot = 900 } = {}) {
  const peaks = made.pads.map((p) => (p.sound ? peakOf(audioOf(p.sound)) : Math.max(...p.v.zones.map((z) => z.sample.peak ??= z.sample.audio.reduce((m, v) => Math.max(m, Math.abs(v)), 0) / 32768))) * p.top), k = 0.7 / Math.max(1e-6, ...peaks);
  const sounds = made.pads.map((p) => ({ name: p.name, load: async () => (p.sound ? wavOf(audioOf(p.sound), k * p.top) : gmWav(p.v, k * p.top)) }));
  const { blob, report } = await songToEP({ ...made.song, name: name ?? made.song.name, sounds }, template, { model, firstSlot, groups: made.groups });
  if (report.sampleBytes > MEMORY[model] * 1048576) report.warnings.push(`The samples need ${(report.sampleBytes / 1048576).toFixed(0)} MB and the ${report.model} has about ${MEMORY[model]} MB. Leave out a track.`);
  return { blob, report };
}
