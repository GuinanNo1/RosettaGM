// SPDX-License-Identifier: MPL-2.0
// EP2m8, from a Teenage Engineering EP project backup (.ppak: EP-40, EP-133, EP-1320) to an M8 song (the other way is m82e-core.js).
// The project is read with EP2MIDI's reader. An EP has up to 48 pads that ring over each other and play chords; an M8 has eight tracks of
// one note each. So planTracks() puts the pads on tracks: a pad keeps a track of its own while there are enough, and then pads that cut each
// other the least share one. m8-song.js's fitSong() places the notes (chords on free tracks, else recorded as one sample). No DOM here.
import { readProject, planPads, soundIndex } from '../../../teenage-engineering/ep/js/ep2midi.js?v=20261228e';
import { readWav as readEpWav, GROUPS, FX, TICKS_PER_BEAT, TICKS_PER_BAR } from '../../../teenage-engineering/ep/js/epproject.js';
import * as S from '../../../akai/mpc/js/mpc-sounds.js?v=20261226f';
import { zoneFor } from '../../../akai/mpc/js/mpc-song.js?v=20261226f';
import { noteForPad, PPQ } from '../../../akai/mpc/js/mpc-format.js?v=20261226f';
import * as F from './m8-format.js?v=20261228e';
import { fitSong } from './m8-song.js?v=20261228e';

export const VERSION = '0.1';
export { soundIndex };
const HIT = TICKS_PER_BEAT / 4, SCALE = PPQ / TICKS_PER_BEAT;                // a hit with no length: a sixteenth
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const FX_NAME = Object.fromEntries(Object.entries(FX).map(([k, v]) => [v, k]));

// ---------- how an EP's settings sound ----------
// The volume law is the one EP2Move uses (the converters to the EP, tuned by ear on Ian's EP-40, the other way round). Release: a guess, as there.
export const levelDb = (v) => (v <= 0 ? -Infinity : v <= 100 ? 100 * Math.log10(v / 100) : 20 * Math.log10(v / 100));
export const releaseSec = (r) => 0.1 + (clamp(r, 0, 255) / 255) ** 2 * 5;
export const releaseByte = (sec) => clamp(Math.round(Math.sqrt(Math.max(0, sec - 0.1) / 5) * 255), 15, 255);
export const STRETCH = { 1: 'bpm', 2: 'bars' };

// ---------- the file ----------
/** { name, proj, pads: [what each played pad is], order, warnings } */
export async function readEp(buffer, name = 'EP project') {
  const proj = await readProject(buffer), index = soundIndex(), used = (n) => (proj.scenes[n - 1] ?? []).some((p, g) => p && proj.patterns.has(`${GROUPS[g]}${p}`)), warnings = [];
  let order = proj.song.filter(used);
  if (!order.length) {
    order = proj.scenes.map((_, i) => i + 1).filter(used);
    if (order.length > 1) warnings.push('The project has no song, so each scene with patterns plays once, in order.');
  }
  if (!order.length) throw new Error('its scenes have no patterns, so there is nothing to play.');
  const pads = planPads(proj, { index, fullBackup: false }).map((x) => {
    const p = proj.pads[x.g][x.i], b = p.raw, dv = new DataView(b.buffer, b.byteOffset, b.byteLength), sound = proj.sounds.get(x.slot);
    let wav = null, tnge = null;
    if (sound) { wav = F.readWav(sound.data); try { ({ tnge = null } = readEpWav(sound.data)); } catch { tnge = null; } }
    return { ...x, wav, regions: tnge?.['sample.mode'] === 'multi' && tnge.regions?.length ? tnge.regions : null, name: tidyName(x.sample),
      volume: p.volume, pan: clamp(p.pan / 32 + 0.5, 0, 1), release: p.release, root: p.root, pitch: p.pitch, trim: [dv.getUint32(4, true), dv.getUint32(8, true)], bpm: dv.getFloat32(12, true),
      attack: b[19], stretch: b[21], choke: !!b[22], bars: b[25], fine: b.length > 26 ? dv.getInt8(26) : 0, once: !(p.mode in { key: 1, legato: 1, loop: 1 }), legato: p.mode === 'legato', loop: p.mode === 'loop' };
  });
  return { name, proj, pads, order, warnings };
}
const tidyName = (s) => String(s).replace(/^ep_gm /i, '').replace(/^\d{3} /, '').trim() || 'Sample';
export const padLabel = (x) => x.pad;

/** The song: every scene it plays, once, with its notes [{ key, pos, dur, note, vel }] in EP ticks; patterns shorter than the scene repeat. */
export function scenesOf(ep) {
  const { proj, order } = ep, known = new Map(ep.pads.map((x) => [`${x.g}:${x.i}`, x.key])), scenes = [], at = new Map(), lost = { faders: 0, empty: 0 };
  for (const n of order) {
    if (at.has(n)) continue;
    const pats = proj.scenes[n - 1].map((p, g) => (p ? proj.patterns.get(`${GROUPS[g]}${p}`) : null)), bars = Math.max(1, ...pats.map((p) => p?.bars ?? 0)), len = bars * TICKS_PER_BAR, notes = [];
    pats.forEach((p, g) => {
      if (!p) return;
      const own = Math.max(1, p.bars) * TICKS_PER_BAR;
      lost.faders += p.other.length;
      for (let rep = 0; rep < len; rep += own) for (const e of p.notes) {
        if (e.pos >= own || rep + e.pos >= len) continue;
        const key = known.get(`${g}:${e.pad}`);
        if (key === undefined) { lost.empty++; continue; }
        notes.push({ key, pos: rep + e.pos, dur: Math.min(e.dur || HIT, len - rep - e.pos), note: e.note, vel: e.vel });
      }
    });
    at.set(n, scenes.length); scenes.push({ n, bars, notes: notes.sort((a, b) => a.pos - b.pos || a.note - b.note) });
  }
  return { scenes, play: order.map((n) => at.get(n)), lost };
}

// ---------- samples ----------
/**
 * The same sound, `ratio` times as fast at the same pitch (waveform-similarity overlap-add): each piece is taken from where it best goes on
 * from the one before.
 */
export function stretched(ch, ratio) {
  const N = 2048, H = N / 2, REACH = 400, n = ch[0].length, out = ch.map(() => new Float32Array(Math.max(2, Math.round(n / ratio)))), len = out[0].length, x = ch.length > 1 ? ch[0].map((v, i) => v + ch[1][i]) : ch[0];
  const win = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  for (let k = 0, was = 0; k * H - H < len; k++) {
    const want = Math.round((k * H - H) * ratio);
    let from = want;
    if (k) {
      const next = was + H;
      let best = -Infinity;
      for (let d = -REACH; d <= REACH; d += 4) { let c = 0, e = 1e-9; for (let i = 0; i < H; i += 8) { const v = x[want + d + i] ?? 0; c += v * (x[next + i] ?? 0); e += v * v; } c /= Math.sqrt(e); if (c > best + 1e-9) { best = c; from = want + d; } }
    }
    for (let c = 0; c < ch.length; c++) for (let i = 0; i < N; i++) { const at = k * H - H + i; if (at >= 0 && at < len) out[c][at] += (ch[c][from + i] ?? 0) * win[i]; }
    was = from;
  }
  return out;
}
/** What a pad plays from its own sample: [{ lo, hi, root, sample, release }], one for each key range of a multisample. */
export function ownZones(x, tempo) {
  const { wav } = x, release = releaseSec(x.release), up = x.pitch + x.fine / 100, cut = (from, to) => wav.ch.slice(0, 2).map((c) => c.slice(from, Math.max(from + 2, to)));
  if (x.regions) return x.regions.map((r) => {
    const from = clamp(r['sample.start'] ?? 0, 0, wav.frames), to = clamp(r['sample.end'] ?? wav.frames, from, wav.frames), a = r['sound.loopstart'], b = r['sound.loopend'], loop = !x.once && a >= from && b > a && b <= to ? [a - from, b - from] : null;
    return { lo: r['sample.lokey'] - x.pitch, hi: r['sample.hikey'] - x.pitch, root: r['sound.rootnote'] - up, release, sample: { name: x.name, pcm: { ch: cut(from, loop ? Math.min(to, b + 4) : to), rate: wav.rate }, loop } };
  });
  const from = x.trim[0] < wav.frames ? x.trim[0] : 0, to = x.trim[1] > 0 ? Math.min(wav.frames, from + x.trim[1]) : wav.frames;
  let ch = cut(from, to);
  const speed = speedOf(x, ch[0].length / wav.rate, tempo);
  if (Math.abs(speed - 1) > 0.002) ch = stretched(ch, speed);
  return [{ lo: 0, hi: 127, root: x.root - up, release, sample: { name: x.name, pcm: { ch, rate: wav.rate }, loop: x.loop ? [0, ch[0].length] : null } }];
}
/** How much faster a time-stretched pad plays. By tempo: the song's over the sample's. By bars: so that it lasts that many. */
function speedOf(x, seconds, tempo) {
  const kind = STRETCH[x.stretch], v = kind === 'bpm' && x.bpm > 20 ? tempo / x.bpm : kind === 'bars' && x.bars > 0 ? seconds / ((x.bars * 240) / tempo) : 1;
  return v > 0.24 && v < 4.1 ? v : 1;
}
/** Seconds until a sample has died away (40 dB below its peak). */
export function heardFor(s) {
  const { ch, rate } = s.pcm ?? { ch: [Float32Array.from(s.audio, (v) => v / 32768)], rate: s.rate };
  let top = 0;
  for (const c of ch) for (const v of c) top = Math.max(top, Math.abs(v));
  for (let i = ch[0].length - 1; i > 0; i--) for (const c of ch) if (Math.abs(c[i]) > top / 100) return i / rate;
  return 0;
}

// ---------- which pads share a track ----------
/**
 * parts: [{ key, g, hit, choke, events: [{ at, end, step }] }], times in 24ths of a quarter -> lists of parts, one for each M8 track or more (a part with
 * chords can use several). Two parts cost what is lost when they share: sounds cut off, and notes that start together.
 */
export function planTracks(parts, most = F.TRACKS) {
  const cost = (a, b) => {
    const l = [...a.events, ...b.events].sort((p, q) => p.at - q.at);
    let c = (a.hit === b.hit ? 0 : 1 + 0.15 * Math.min(a.events.length, b.events.length)) + (a.g === b.g ? 0 : 0.5);       // drums with drums, if that can be
    if (new Set(a.notes ? [...a.notes, ...b.notes] : []).size > 120) return Infinity;
    for (let i = 0; i < l.length; i++) for (let k = i + 1; k < l.length && l[k].at < l[i].end; k++) {
      if (l[k].from === l[i].from) continue;
      if (l[k].step === l[i].step) c += a.hit && b.hit ? 1 : 3;
      else if (l[k].choke === undefined || l[k].choke !== l[i].choke) { const gone = l[i].end - l[k].at; c += (gone / (l[i].end - l[i].at)) * (0.4 + gone / 96); }
      break;                                                               // the first one that follows cuts it
    }
    return c;
  };
  let units = parts.map((p) => ({ parts: [p], g: p.g, hit: p.hit, notes: p.notes, events: p.events.map((e) => ({ ...e, from: p.key, choke: p.choke ? p.g : undefined })) }));
  const costs = new Map(), of = (a, b) => { if (!costs.has(a)) costs.set(a, new Map()); const m = costs.get(a); if (!m.has(b)) m.set(b, cost(a, b)); return m.get(b); };
  const best = (ok) => { let top = null; units.forEach((a, i) => units.slice(i + 1).forEach((b) => { if (ok(a, b)) { const c = of(a, b); if (!top || c < top.c) top = { a, b, c }; } })); return top; };
  const join = ({ a, b }) => { units[units.indexOf(a)] = { parts: [...a.parts, ...b.parts], g: Math.min(a.g, b.g), hit: a.hit && b.hit, notes: a.notes && [...a.notes, ...b.notes], events: [...a.events, ...b.events] }; units = units.filter((u) => u !== b); };
  // A mute group is one track: there, each of its pads cuts the others.
  for (let x; (x = best((a, b) => a.g === b.g && a.parts.every((p) => p.choke) && b.parts.every((p) => p.choke)));) join(x);
  while (units.length > most) { const x = best(() => true); if (!x || x.c === Infinity) break; join(x); }
  // Room for chords: drums that hardly touch each other move together while a part plays more notes at once than there are free tracks.
  const wants = parts.reduce((n, p) => n + (p.hit ? 0 : (p.voices ?? 1) - 1), 0);
  while (units.length > 2 && wants > most - units.length) { const x = best((a, b) => a.hit && b.hit); if (!x || x.c > 0.04 * Math.min(x.a.events.length, x.b.events.length)) break; join(x); }
  return units.map((u) => u.parts);
}

// ---------- the conversion ----------
/** What a pad plays unless the user picks something else: its own sample, else a General MIDI sound: '<program>', 'k<kit>', or 'off'. */
export const defaultPick = (x) => (x.wav ? 'own' : x.drum != null ? 'k1' : x.program ? String(x.program) : '1');
/**
 * opts: { muted: Set of pad keys, sounds: { pad key: pick }, effects, name, gm, get } -> { arr, lost, warnings, tracksOf: Map(pad key -> [M8 track]), notes: Map(pad key -> count) }
 */
export async function convert(ep, opts = {}) {
  const { muted = new Set(), sounds: picks = {}, effects = true, name = ep.name, gm, get } = opts, { proj } = ep, tempo = proj.tempo, { scenes, play, lost } = scenesOf(ep), warnings = [...ep.warnings], T24 = TICKS_PER_BEAT / 24;
  const by = new Map(ep.pads.map((x) => [x.key, x])), count = new Map(), voices = new Map(), wanted = new Set(scenes.flatMap((s) => s.notes.map((n) => n.key))), away = [];
  for (const s of play) for (const n of scenes[s].notes) count.set(n.key, (count.get(n.key) ?? 0) + 1);
  for (const key of wanted) {
    const x = by.get(key), pick = picks[key] ?? defaultPick(x);
    if (!x.wav && picks[key] === undefined) away.push(x);
    if (muted.has(key) || pick === 'off' || (pick === 'own' && !x.wav)) continue;
    const fader = proj.levels[x.g], gain = levelDb(x.volume) + (fader > 0 ? 20 * Math.log10(fader) : fader === 0 ? -Infinity : 0), fx = proj.fx === FX.reverb ? 'reverb' : proj.fx === FX.delay ? 'delay' : null, sent = Math.max(0, proj.fxSends[x.g]) ** 2 * 127;
    const v = { x, gain, pan: x.pan, sends: { reverb: 0, delay: 0, ...(effects && fx ? { [fx]: sent } : {}) }, hit: x.drum != null, held: !x.once, choke: x.choke };
    if (gain === -Infinity) continue;
    if (pick === 'own') {
      v.zones = ownZones(x, tempo);
      if (x.stretch) (lost.stretched ??= new Set()).add(padLabel(x));
      if (x.attack > 3) (lost.attack ??= new Set()).add(padLabel(x));
    } else if (pick[0] === 'k') { const kit = S.kitFor(gm, +pick.slice(1) - 1), pads = S.kitPads(kit, await get(kit.file)), p = pads.find((q) => q.note === (x.drum ?? 36)) ?? pads.find((q) => q.note === 37); v.zones = [{ lo: 0, hi: 127, root: 60, release: 0.05, sample: { ...p.sample, name: p.sample.name.replace(/^\d+ \S+ \d+ /, '') } }]; v.hit = true; v.held = false; } else {
      const p = gm.programs[clamp(+pick, 1, 128) - 1];
      v.zones = S.programZones(p, await get(p.file)).map((z) => ({ ...z, sample: { ...z.sample, name: p.name } })); v.hit = false; v.held = true;
    }
    v.title = pick === 'own' ? x.name : v.zones[0].sample.name;
    v.noteOf = v.hit ? () => 60 : (n) => n.note + (pick === 'own' ? 0 : x.pitch);
    if (v.hit && pick === 'own') { const z = zoneFor(v.zones, x.root), up = x.root - z.root; v.zones = [{ ...z, lo: 0, hi: 127, root: 60 - up }]; }        // drums play at the pad's own pitch
    for (const z of v.zones) { z.notes = new Set(); z.long = z.sample.loop ? Infinity : heardFor(z.sample); }
    voices.set(key, v);
  }
  if (away.length) warnings.push(`${away.map(padLabel).join(', ')} ${away.length > 1 ? 'play sounds that aren\'t' : 'plays a sound that isn\'t'} in the backup (the EP's built-in sounds never are). ${away.length > 1 ? 'They play' : 'It plays'} General MIDI sounds instead: pick others in step 2.`);
  // Each pad's notes in the song, to see who can share a track.
  const parts = new Map(), tickSec = 60 / tempo / 24;
  let at = 0;
  for (const s of play) {
    for (const n of scenes[s].notes) {
      const v = voices.get(n.key);
      if (!v) continue;
      if (!parts.has(n.key)) parts.set(n.key, { key: n.key, g: v.x.g, hit: v.hit, choke: v.choke, events: [], notes: new Set() });
      const p = parts.get(n.key), note = v.noteOf(n), z = zoneFor(v.zones, note), t = Math.round((at + n.pos) / T24), own = z.long / 2 ** ((note - z.root) / 12) / tickSec, held = v.held ? n.dur / T24 : Infinity;
      z.notes.add(note); p.notes.add(`${n.key}:${note}`);
      p.events.push({ at: t, end: t + Math.max(1, Math.min(own, held)), step: Math.floor(t / F.TICKS) });
    }
    at += scenes[s].bars * TICKS_PER_BAR;
  }
  for (const p of parts.values()) { const same = new Map(); for (const e of p.events) same.set(e.at, (same.get(e.at) ?? 0) + 1); const l = [...same.values()].sort((a, b) => a - b); p.voices = voices.get(p.key).x.legato ? 1 : l[Math.floor(l.length * 0.8)] ?? 1; }
  // An instrument's sample sits on a C; one whose notes would go below the M8's lowest note sits on a lower C.
  for (const v of voices.values()) for (const z of v.zones) { if (v.hit) { z.at = 60; continue; } z.at = Math.floor(z.root / 12) * 12; while (z.at - 36 > Math.min(...z.notes)) z.at -= 12; while (z.at + 91 < Math.max(...z.notes)) z.at += 12; }
  const place = (l) => l.reduce((n, p) => Math.min(n, p.g * 12 + ep.pads.findIndex((x) => x.key === p.key) / 48), Infinity), units = planTracks([...parts.values()]).sort((a, b) => place(a) - place(b));
  const song = { name, tempo, parts: [], sequences: scenes.map((s) => ({ name: `Scene ${s.n}`, bars: s.bars, timeSig: [4, 4], notes: {} })), order: play.map((s) => ({ sequence: s, repeats: 1 })) }, sends = {}, owner = new Map();
  units.forEach((unit, i) => {
    const id = `u${i}`, one = unit.length === 1 && !unit[0].hit ? voices.get(unit[0].key) : null, add = (s, n, note) => (song.sequences[s].notes[id] ??= []).push({ time: n.pos * SCALE, note, velocity: n.vel, length: Math.max(1, n.dur * SCALE) });
    unit.forEach((p) => owner.set(p.key, id));
    if (one) {
      song.parts.push({ id, name: one.title, kind: 'keys', zones: one.zones, gain: one.gain, pan: one.pan, mono: one.x.legato });
      sends[id] = one.sends;
      scenes.forEach((s, k) => s.notes.forEach((n) => { if (n.key === one.x.key) add(k, n, one.noteOf(n)); }));
      return;
    }
    const pads = [], find = new Map(), mine = new Set(unit.map((p) => p.key)), groups = [...new Set(unit.map((p) => GROUPS[p.g].toUpperCase()))].join('+');
    scenes.forEach((s, k) => s.notes.forEach((n) => {
      if (!mine.has(n.key)) return;
      const v = voices.get(n.key), note = v.noteOf(n), key = `${n.key}:${note}`;
      if (!find.has(key)) {
        const z = zoneFor(v.zones, note), pad = pads.length;
        find.set(key, pad);
        pads.push({ pad, sample: { ...z.sample, name: v.title }, root: z.root, at: z.at, tune: note - z.at, exact: note - z.root, held: v.held, release: z.release, choke: v.choke ? v.x.g + 1 : 0, gain: v.gain, pan: v.pan, sends: v.sends, lane: n.key });
        // One sample for all of a pad's notes: Sounds tells samples apart by identity.
        const twin = pads.find((q) => q.lane === n.key && q.of === z.sample);
        Object.assign(pads.at(-1), { of: z.sample, sample: twin?.sample ?? pads.at(-1).sample });
      }
      add(k, n, noteForPad(find.get(key)));
    }));
    song.parts.push({ id, name: unit.length === 1 ? voices.get(unit[0].key).title : unit.every((p) => p.hit) ? `${groups} drums` : `${groups} mix`, kind: 'drum', pads, gain: 0, pan: 0.5 });
  });
  const arr = fitSong(song, { sends }), tracksOf = new Map();
  for (const [key, id] of owner) tracksOf.set(key, [...(arr.tracks.find((t) => t.id === id)?.tracks ?? [])].sort((a, b) => a - b));
  if (effects && proj.fx && proj.fxSends.some((s) => s > 0) && proj.fx !== FX.reverb && proj.fx !== FX.delay) lost.effect = FX_NAME[proj.fx] ?? 'master effect';
  arr.names = Array.from({ length: F.TRACKS }, (_, t) => arr.tracks.find((x) => x.tracks.includes(t))?.name ?? `Track ${t + 1}`);
  return { arr, lost, warnings, tracksOf, count };
}
