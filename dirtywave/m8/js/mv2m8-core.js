// SPDX-License-Identifier: MPL-2.0
// Move2m8: an Ableton Move Set (.ablbundle) to M8 songs. Move2Maschine's reader gives the tracks and clips; each scene is one section,
// as long as its longest clip, with the shorter clips looping. Move tracks 1 to 4 are M8 tracks 1 to 4, and 5 to 8 take the chords. Drum pads
// and Samplers bring their own samples; what a Set doesn't carry (synths, factory samples) plays a General MIDI sound. No DOM here.
import { readSet, analyse, sampleBytes, pcmSample, uriName, SYNTH_GM_DB } from '../../../native-instruments/maschine/js/mv2ms-core.js?v=20270102ep';
import { guessDrumNotes } from '../../../novation/circuit/js/song.js';
import { padForNote, PPQ } from '../../../akai/mpc/js/mpc-format.js?v=20261226f';
import { tidy } from '../../../akai/mpc/js/mpc-song.js?v=20261226f';
import { barsFor } from '../../../akai/mpc/js/c2mpc-core.js?v=20261229mb';
import * as S from '../../../akai/mpc/js/mpc-sounds.js?v=20261226f';
import { readWav } from './m8-format.js?v=20261228e';
import { fitSong } from './m8-song.js?v=20261228e';

export const VERSION = '0.2';
export { readSet, analyse };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// Move2Maschine's effect amounts are on the Maschine's aux curve; back to a linear send, 0 to 127.
const sendOf = (aux) => Math.round(127 * clamp((aux / 0.75) ** 3.5, 0, 1));
const title = (uri) => uriName(uri).replace(/\.\w+$/, '');

/** The part of a sample that plays. Its length counts from its start: a Sampler that starts a third of the way in still has length 1. */
export function regionPcm(w, { start = 0, part = 1 }) {
  if (!w || (start <= 0 && part >= 1)) return w;
  const from = Math.min(w.frames - 2, Math.round(start * w.frames)), to = Math.max(from + 2, Math.round(from + (w.frames - from) * Math.min(1, part)));
  return { ...w, frames: to - from, ch: w.ch.map((c) => c.slice(from, to)) };
}
/** A pad's sample with its hold and decay, which the M8 instrument doesn't have. */
function padPcm(bytes, pad, exact) {
  const w = exact ? regionPcm(readWav(pcmSample(bytes)), pad) : readWav(pcmSample(bytes));
  if (!w) return null;
  if (pad.mode === 'A-S-R') return { ch: w.ch, rate: w.rate };
  const speed = 2 ** (pad.transpose / 12), hold = Math.round(pad.hold * w.rate * speed), fall = Math.max(64, Math.round(pad.decay * w.rate * speed)), n = Math.min(w.frames, hold + fall);
  return { rate: w.rate, ch: w.ch.map((c) => Float32Array.from({ length: n }, (_, i) => c[i] * (i <= hold ? 1 : Math.exp((-5 * (i - hold)) / fall)))) };
}
/** A scene's length as bars of the Set's own time signature, if it is a whole number of them. */
function barsOf(length, sig) {
  const bar = sig ? (sig.num * 4 * PPQ) / sig.den : 0;
  return bar && length % bar === 0 ? { bars: length / bar, timeSig: [sig.num, sig.den] } : barsFor(Math.round(length / (PPQ / 4)));
}
/** Which scenes have clips: [{ scene, length }] in quarter-note ticks (PPQ). */
export const scenesOf = (an) => Array.from({ length: an.sceneCount }, (_, scene) => ({ scene, length: Math.max(0, ...an.tracks.map((t) => t.clips[scene]?.length ?? 0)) })).filter((s) => s.length);

/**
 * The Set as a song for mpc-song.js. exact: also the part of each sample that plays, pans, mute groups, fine tuning and a Sampler's attack and release
 * (Move2MPC; Move2m8 doesn't use them yet).
 * opts: { sounds: [per track: 'own' | 'k<kit>' | '<program>'], muted: Set of tracks, cellMutes: Set of '<column>|<track>', effects, name, gm, get }
 * -> { song, sends, sections: [{ scene, tick, length }], warnings }
 */
export async function songOf(an, opts) {
  const { sounds = [], muted = new Set(), cellMutes = new Set(), effects = true, exact = false, gm, get, name } = opts;
  const warnings = [], parts = [], play = new Map(), sends = {}, files = new Map();
  const wavOf = (uri) => { if (!files.has(uri)) files.set(uri, readWav(pcmSample(sampleBytes(an.set, uri)))); return files.get(uri); };
  for (const tr of an.tracks) {
    if (!tr.clips.some(Boolean) || muted.has(tr.index)) continue;
    let pick = sounds[tr.index] ?? tr.defaultSound;
    if (pick === 'own' && !tr.own) pick = tr.gmGuess;
    if (!tr.own && (tr.pads?.length || tr.sample) && tr.notes && !tr.mgm && !tr.mgmKit) warnings.push(`${tr.label}: ${tr.kind === 'drums' ? "the kit's samples aren't" : "the sample isn't"} in the Set (the Move leaves its factory samples out), so it plays a General MIDI sound.`);
    const part = { id: `t${tr.index}`, name: tr.title || tr.label, track: tr.index, pan: exact ? clamp(0.5 + tr.pan / 2, 0, 1) : 0.5, gain: Math.min(6, tr.volume) }, keep = new Map();
    let noteOf = (n) => n;
    if (pick === 'own' && tr.kind === 'drums') {
      part.kind = 'drum'; part.pads = [];
      const missing = tr.pads.filter((p) => !p.present);
      if (missing.length) warnings.push(`${tr.label}: ${missing.map((p) => title(p.uri)).join(', ')} not in the Set, so ${missing.length > 1 ? 'those pads are' : 'that pad is'} left out.`);
      for (const p of tr.pads.filter((x) => x.present)) {
        const pcm = padPcm(sampleBytes(an.set, p.uri), p, exact);
        if (pcm) part.pads.push({ pad: padForNote(p.note), note: p.note, tune: p.transpose, gain: p.level, held: p.mode === 'A-S-R', ...(exact ? { tune: p.transpose + p.detune, choke: p.choke, ...(p.pan ? { pan: clamp(0.5 + p.pan / 2, 0, 1) } : {}) } : {}), sample: { name: title(p.uri), pcm, rate: pcm.rate, root: 60, loop: null } });
      }
    } else if (pick === 'own' && tr.kind === 'sampler') {
      const s = tr.sample, w = exact ? regionPcm(wavOf(s.uri), s) : wavOf(s.uri);
      if (!w) { warnings.push(`${tr.label}: its sample can't be read.`); continue; }
      Object.assign(part, { kind: 'keys', zones: [{ lo: 0, hi: 127, root: clamp(60 - s.transpose - (exact ? s.detune : 0), 0, 127), release: exact ? Math.max(0.01, s.release ?? 0.03) : 0.03, ...(exact ? { attack: s.attack > 0.005 ? s.attack : 0 } : {}), gain: s.level, sample: { name: title(s.uri), pcm: { ch: w.ch, rate: w.rate }, rate: w.rate, loop: null } }] });
    } else if (pick === 'own') {                       // audio clips: one pad for each file, played from the start of its clip
      part.kind = 'drum'; part.pads = [];
      const uris = [...new Set(tr.clips.filter((c) => c?.present).map((c) => c.sample))].slice(0, 64);
      uris.forEach((u, i) => { const w = wavOf(u); if (w) { part.pads.push({ pad: padForNote(36 + i), note: 36 + i, held: true, gain: tr.clips.find((c) => c?.sample === u).gain, sample: { name: title(u), pcm: { ch: w.ch, rate: w.rate }, rate: w.rate, root: 60, loop: null } }); keep.set(u, 36 + i); } });
      if (tr.clips.some((c) => c?.warp && Math.abs(c.warp - an.tempo) > 0.5)) warnings.push(`${tr.label}: audio clips play at the speed they were recorded, not stretched to the Set's tempo.`);
    } else if (pick[0] === 'k') {
      const kit = S.kitFor(gm, +pick.slice(1) - 1);
      Object.assign(part, { kind: 'drum', pads: S.kitPads(kit, await get(kit.file)) });
      if (tr.kind === 'drums') {                       // the pads' drums, from their samples' names
        const mine = /^MGM_K\d{3}_(\d+)_/i, guess = guessDrumNotes(tr.pads.map((_, i) => i), (i) => title(tr.pads[i].uri)), map = new Map(tr.pads.map((p, i) => [p.note, +(mine.exec(uriName(p.uri))?.[1] ?? guess[i])]));
        noteOf = (n) => map.get(n) ?? n;
      }
    } else {
      const p = gm.programs[clamp(+pick, 1, 128) - 1];
      Object.assign(part, { kind: 'keys', zones: S.programZones(p, await get(p.file)), gain: part.gain + (tr.kind === 'drift' || tr.kind === 'wavetable' ? SYNTH_GM_DB : 0) });
    }
    if (effects) sends[part.id] = { reverb: sendOf(tr.reverb), delay: sendOf(tr.delay) };
    parts.push(part);
    let lost = 0;
    play.set(part.id, tr.clips.map((c) => {
      if (!c) return null;
      if (tr.kind === 'audio') return { length: c.length, notes: keep.has(c.sample) ? [{ time: 0, note: keep.get(c.sample), velocity: 127, length: c.length }] : [] };
      const pads = part.kind === 'drum' && new Set(part.pads.map((p) => p.pad)), notes = c.notes.map(([time, note, velocity, length]) => ({ time, note: noteOf(note), velocity, length })).filter((n) => { const ok = !pads || pads.has(padForNote(n.note)); if (!ok) lost++; return ok; });
      return { length: c.length, notes };
    }));
    if (lost) warnings.push(`${tr.label}: ${lost} note${lost > 1 ? 's' : ''} on pads without a sound left out.`);
  }
  let tick = 0;
  const sections = scenesOf(an).map((s) => { const x = { ...s, tick }; tick += s.length; return x; });
  const sequences = sections.map(({ scene, length }, col) => {
    const notes = {};
    for (const p of parts) {
      const c = play.get(p.id)[scene], out = [];
      if (c && !cellMutes.has(`${col}|${p.track}`)) for (let from = 0; from < length; from += c.length) for (const n of c.notes) if (from + n.time < length) out.push({ ...n, time: from + n.time, length: Math.max(1, Math.min(n.length, length - from - n.time)) });
      notes[p.id] = tidy(out);
    }
    return { name: `Scene ${scene + 1}`, ...barsOf(length, exact && an.timeSig), tempo: an.tempo, notes, scene };
  });
  const song = { name, tempo: an.tempo, parts, sequences, order: sequences.map((_, sequence) => ({ sequence, repeats: 1 })) };
  return { song, sends, sections, warnings };
}
/** opts: as songOf, and chords. -> { song, arr, sections, warnings } */
export async function convert(an, opts) {
  const { song, sends, sections, warnings } = await songOf(an, opts);
  return { song, arr: fitSong(song, { chords: opts.chords ?? 'sample', sends }), sections, warnings };
}
