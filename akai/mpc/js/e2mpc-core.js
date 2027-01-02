// SPDX-License-Identifier: MPL-2.0
// EP2MPC: a Teenage Engineering EP project (.ppak: EP-40, EP-133, EP-1320) to an MPC project. EP2m8's reader gives the pads, scenes and samples.
// Each EP group becomes a drum program with the group's pads where they are on the EP, in the three left columns of pads A01 to A15; a pad played at
// more than one pitch gets a keygroup track of its own, or (layout 'groups') its notes on pads of the group's program, from bank B. A scene becomes a
// sequence and the song order Song 1. mpc-song.js fits it to an MPC 3 or an MPC Sample. No DOM here.
// Only this way for now: the other way would be a core of its own beside this one, on the same page (as EP2m8).
import { readEp, scenesOf, ownZones, heardFor, levelDb, releaseSec, defaultPick, padLabel, soundIndex } from '../../../dirtywave/m8/js/e2m8-core.js?v=20270102ep';
import { GROUPS, FX, TICKS_PER_BEAT } from '../../../teenage-engineering/ep/js/epproject.js';
import { noteName } from '../../../novation/circuit/js/midifile.js?v=20261224tr';
import * as S from './mpc-sounds.js?v=20261226f';
import { noteForPad, safeName, PPQ } from './mpc-format.js?v=20261226f';
import { zoneFor, tidy } from './mpc-song.js?v=20270102ep';
import { readySamples, setLevel, MAX_TUNE } from './mpc-samples.js?v=20270102ep';

export const VERSION = '0.1';
export { readEp, scenesOf, defaultPick, padLabel, soundIndex };
const SCALE = PPQ / TICKS_PER_BEAT, BANK_B = 16, PADS = 128;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** Where an EP pad (0 to 11: 7 8 9, 4 5 6, 1 2 3, . 0 ENTER) is on the MPC's four by four: 7 8 9 are the top row, pads 13 to 15. */
export const mpcPad = (i) => (3 - Math.floor(i / 3)) * 4 + (i % 3);

/**
 * opts: { muted: Set of pad keys, sounds: { pad key: 'own' | '<program>' | 'k<kit>' | 'off' }, layout: 'tracks' | 'groups', name, gm, get }
 * -> { song, scenes: [scene number of each sequence], lost, warnings, where: Map(pad key -> { track (part id), pads: [MPC pads] | null }), count: Map(pad key -> notes) }
 */
export async function convert(ep, opts = {}) {
  const { muted = new Set(), sounds: picks = {}, layout = 'tracks', name = ep.name, gm, get } = opts, { proj } = ep, { scenes, play, lost } = scenesOf(ep), warnings = [...ep.warnings];
  const tempo = Math.round(proj.tempo * 100) / 100, count = new Map(), pitches = new Map(), away = [], silent = [], voices = [], samples = new Map();
  for (const s of play) for (const n of scenes[s].notes) count.set(n.key, (count.get(n.key) ?? 0) + 1);
  for (const s of scenes) for (const n of s.notes) { if (!pitches.has(n.key)) pitches.set(n.key, new Set()); pitches.get(n.key).add(n.note); }
  // A sample two pads play the same way is one sample on the MPC.
  const shared = (x, zones) => zones.map((z, i) => {
    const key = [x.slot, i, x.trim, x.stretch && [x.stretch, x.bpm, x.bars], !!z.sample.loop].join('|');
    if (!samples.has(key)) samples.set(key, { ...z.sample, name: zones.length > 1 ? `${x.name} ${noteName(clamp(Math.round(z.root), 0, 127))}` : x.name });
    return { ...z, sample: samples.get(key) };
  });

  // ---------- what each pad plays ----------
  for (const x of ep.pads) {
    if (!pitches.has(x.key)) continue;
    const pick = picks[x.key] ?? defaultPick(x);
    if (!x.wav && picks[x.key] === undefined) away.push(padLabel(x));
    if (muted.has(x.key) || pick === 'off' || (pick === 'own' && !x.wav)) continue;
    const fader = proj.levels[x.g] >= 0 ? 20 * Math.log10(proj.levels[x.g]) : 0, gain = levelDb(x.volume);        // a fader never moved isn't stored
    if (gain + fader === -Infinity) { silent.push(padLabel(x)); continue; }
    const v = { x, gain: Math.max(-60, gain), fader: clamp(fader, -40, 6), once: x.once, title: x.name, shift: 0 };
    let hit = x.drum != null;
    if (pick === 'own') {
      v.zones = shared(x, ownZones(x, tempo));
      if (x.stretch) (lost.stretched ??= new Set()).add(padLabel(x));
      if (x.attack > 3) (lost.attack ??= new Set()).add(padLabel(x));
    } else if (pick[0] === 'k') {
      const kit = S.kitFor(gm, +pick.slice(1) - 1), pads = S.kitPads(kit, await get(kit.file)), p = pads.find((q) => q.note === (x.drum ?? 36)) ?? pads.find((q) => q.note === 37);
      Object.assign(v, { zones: [{ lo: 0, hi: 127, root: x.root, release: 0.05, sample: p.sample }], once: true, title: p.sample.name.replace(/^\d+ \S+ \d+ /, '') });
      hit = true;
    } else {
      const p = gm.programs[clamp(+pick, 1, 128) - 1];
      Object.assign(v, { zones: S.programZones(p, await get(p.file)), once: false, title: p.name, shift: x.pitch });          // the pad's own pitch setting
      hit = false;
    }
    // Drums play at the pad's own pitch, whatever note they were recorded with.
    v.noteOf = hit ? () => x.root : (n) => n + v.shift;
    v.notes = [...new Set([...pitches.get(x.key)].map(v.noteOf))].sort((a, b) => a - b);
    v.tune = (note) => note - zoneFor(v.zones, note).root;
    v.onPads = v.notes.every((n) => Math.abs(v.tune(n)) <= MAX_TUNE);
    voices.push(v);
  }
  if (away.length) warnings.push(`${away.join(', ')} ${away.length > 1 ? 'play sounds that aren\'t' : 'plays a sound that isn\'t'} in the backup (the EP's built-in sounds never are). ${away.length > 1 ? 'They play' : 'It plays'} General MIDI sounds instead: pick others in step 2.`);
  if (silent.length) warnings.push(`${silent.join(', ')} ${silent.length > 1 ? 'are' : 'is'} turned all the way down on the EP, so left out.`);

  // ---------- where it goes ----------
  const parts = [], where = new Map(), play1 = new Map();                 // play1: pad key -> note of the EP -> { part id, note }
  GROUPS.forEach((letter, g) => {
    const mine = voices.filter((v) => v.x.g === g), program = { id: `g${g}`, name: `Group ${letter.toUpperCase()}`, kind: 'drum', pads: [], gain: mine[0]?.fader ?? 0, pan: 0.5 };
    let next = BANK_B, choke = 1;                                          // mute group 1: the pads that cut each other on the EP
    const own = [], put = (v, pad, note, group) => {
      const z = zoneFor(v.zones, note);
      program.pads.push({ pad, sample: z.sample, tune: note - z.root, held: !v.once, release: z.release, gain: v.gain + (z.gain ?? 0), pan: v.x.pan, choke: group });
    };
    for (const v of mine) {
      const { x } = v, single = v.notes.length === 1 && v.onPads, bank = Math.ceil(next / 16) * 16, from = bank + v.notes.length <= PADS ? bank : next, fits = layout === 'groups' && v.onPads && from + v.notes.length <= PADS;
      if (!single && !fits) { own.push(v); continue; }
      const at = new Map(v.notes.map((n, k) => [n, single ? mpcPad(x.i) : from + k])), group = x.choke ? 1 : !single && x.legato ? Math.min(32, ++choke) : 0;
      if (!single) next = from + v.notes.length;
      for (const [note, pad] of at) put(v, pad, note, group);
      play1.set(x.key, (n) => ({ id: program.id, note: noteForPad(at.get(v.noteOf(n))) }));
      where.set(x.key, { track: program.id, pads: [...at.values()] });
    }
    if (program.pads.length) parts.push(program);
    for (const v of own) {
      const id = `p${v.x.key}`;
      parts.push({ id, name: safeName(`${v.x.pad} ${v.title}`, 28, v.x.pad), kind: 'keys', zones: v.zones, gain: Math.max(-40, v.gain + v.fader), pan: v.x.pan, mono: v.x.legato });
      play1.set(v.x.key, (n) => ({ id, note: v.noteOf(n) }));
      where.set(v.x.key, { track: id, pads: null });
      // A keygroup plays while its note lasts, so a one-shot pad's notes last as long as its sample.
      if (v.once) for (const z of v.zones) z.long = z.sample.loop ? 0 : heardFor(z.sample);
    }
    const cut = mine.filter((v) => v.x.choke);
    if (cut.length > 1 && cut.some((v) => where.get(v.x.key).pads === null)) (lost.choke ??= []).push(cut.map((v) => v.x.pad).join(', '));
  });

  // ---------- the scenes ----------
  const by = new Map(voices.map((v) => [v.x.key, v])), tick = 60 / tempo / PPQ;
  const sequences = scenes.map((s) => {
    const len = s.bars * 4 * PPQ, notes = Object.fromEntries(parts.map((p) => [p.id, []]));
    for (const n of s.notes) {
      const to = play1.get(n.key)?.(n.note);
      if (!to) continue;
      const time = Math.round(n.pos * SCALE), z = where.get(n.key).pads ? null : zoneFor(by.get(n.key).zones, to.note), long = z?.long ? z.long / 2 ** ((to.note - z.root) / 12) / tick : 0;
      notes[to.id].push({ time, note: to.note, velocity: n.vel, length: Math.max(1, Math.round(Math.min(Math.max(n.dur * SCALE, long), len - time))) });
    }
    for (const id of Object.keys(notes)) notes[id] = tidy(notes[id]);
    return { name: `Scene ${s.n}`, bars: s.bars, timeSig: [4, 4], tempo, notes };
  });
  const order = [];
  for (const s of play) if (order.at(-1)?.sequence === s) order.at(-1).repeats++; else order.push({ sequence: s, repeats: 1 });
  if (proj.fx && proj.fxSends.some((s) => s > 0)) lost.effect = Object.keys(FX).find((k) => FX[k] === proj.fx) ?? 'master effect';
  const song = { name: safeName(name, 32, 'EP project'), tempo, parts, sequences, order };
  return { song: setLevel(readySamples(song)), scenes: scenes.map((s) => s.n), lost, warnings, where, count };
}
