// Circuit2Maschine's TraxVST mode: a Circuit project as Maschine Scenes and Patterns that play one TraxVST plug-in
// (novation/circuit/vst/, "Keys play: Host's patterns"). Layout and reasons: ../docs/traxvst-hybrid-study.md.
// - One Group. TraxVST is on Sound 1; Sounds 1 to 8 are the Circuit's tracks and send their notes to it on MIDI channels 1 to 8.
// - Circuit scene n is Pattern n in Scene n, all tracks in one Pattern, chains written out in full.
// - A Circuit Tracks drum's note number is its sample's slot (from 0). A Rhythm track's sample changes are notes on Sounds 9 to 16:
//   while one is held, the track plays the sample of that slot.
// - Chance is Maschine's own chance per note. The project's recorded knob moves are played by TraxVST, told which scene begins.
// - The project file holds a copy of the pack with this one project, so no pack file is needed.
import { renderSong, sceneTicks, PPQ as CPPQ } from '../../../novation/circuit/js/song.js';
import { compactPack } from '../../../novation/circuit/js/pack.js';
import { PPQ } from './m2ms-core.js?v=20261224ls';
import { safeName } from './c2ms-core.js?v=20270102tx';

export const SLOTS = 16;
const ticks = (t) => Math.floor((t * PPQ) / CPPQ);
const GAP = 3;                                  // a note ends this much (at 1440 a beat) before the same note starts again
export const chancePercent = (prob) => (prob >= 7 || prob == null ? 100 : Math.round(((prob + 1) / 8) * 100));

// The project as TraxVST reads it (core/pack.cpp): one saved without scenes plays the patterns chosen by hand in Patterns view, as a
// Circuit does, here as Scene 1. With Mute Recall off a Circuit keeps its mixer's mutes on a scene change, and TraxVST mutes nothing.
export function traxEntry(entry) {
  const p = entry.project;
  const clip = (c) => ({ start: Math.min(c.start, c.end, 7), end: Math.min(Math.max(c.start, c.end), 7) });
  const same = (a, b) => a.every((c, t) => c.start === b[t].start && c.end === b[t].end);
  let scenes = p.scenes;
  const hand = (p.patternChains ?? []).map(clip);
  const byHand = hand.length === 8 && p.sceneChain.start === p.sceneChain.end && scenes.filter((s, i) => i === 0 || s.flags).length < 2
    && !scenes.some((s) => same(s.trackChains.map(clip), hand));
  if (byHand) scenes = scenes.map((s, i) => (i ? { ...s, flags: 0 } : { ...s, mask: 0, trackChains: hand }));
  if (!p.muteRecall) scenes = scenes.map((s) => ({ ...s, mask: 0 }));
  return { ...entry, byHand, project: { ...p, scenes, sceneChain: byHand ? { start: 0, end: 0 } : p.sceneChain } };
}
const sceneMutes = (an, scene) => an.song.scenes[scene]?.mask ?? 0;

// One Circuit scene's notes: [track 0-7, then sample changes of track 0-7] -> [[position, note, velocity, length, chance %]] at 960 a beat.
export function sceneNotes(an, scene, off = 0) {
  const { song } = an;
  const end = sceneTicks(song, scene);
  const mute = sceneMutes(an, scene) | off;
  const out = Array.from({ length: 16 }, () => []);
  const { hits } = renderSong(song, { order: [scene], sceneMutes: false, swing: true });
  for (const tr of song.tracks) {
    if ((mute >> tr.index) & 1) continue;
    const list = [];
    for (const h of hits) {
      if (h.track !== tr.index || h.tick >= end) continue;
      const note = tr.kind === 'drum' ? h.sample : h.note ?? 60;
      if (note == null || note < 0 || note > 127) continue;
      list.push({ at: Math.max(0, h.tick), len: Math.max(3, Math.min(h.dur, end - h.tick)), note, vel: h.vel, chance: chancePercent(h.prob), sample: h.sample });
    }
    list.sort((a, b) => a.at - b.at || a.note - b.note);
    const last = new Map();
    const kept = [];
    for (const n of list) {
      const p = last.get(n.note);
      if (p && p.at === n.at) { if (n.vel > p.vel) p.vel = n.vel; continue; }
      if (p && p.at + p.len >= n.at) p.len = Math.max(1, n.at - p.at - GAP);
      last.set(n.note, n);
      kept.push(n);
    }
    for (const n of kept) if (n.at + n.len >= end) n.len = Math.max(1, end - n.at - GAP);
    out[tr.index] = kept.map((n) => [ticks(n.at), n.note, n.vel, Math.max(1, ticks(n.len)), n.chance]);
    if (tr.kind === 'sample') {                  // held from its first hit until a hit with another sample
      let held = null;
      const flips = [];
      for (const n of kept) {
        if (held && n.sample === held.note) continue;
        if (held) { held.end = n.at; held = null; }
        if (n.sample != null && n.sample !== tr.defaultSample) flips.push(held = { at: n.at, note: n.sample, end });
      }
      out[8 + tr.index] = flips.map((f) => [ticks(f.at), f.note, 100, Math.max(1, ticks(f.end - f.at - GAP)), 100]);
    }
  }
  return { notes: out, length: ticks(end) };
}

// Recorded knob moves and sample settings per hit that only TraxVST can play.
export function knobMoves(an) {
  const order = an.order.length ? an.order : [0];
  let n = 0;
  for (const tr of an.song.tracks) {
    const used = new Set();
    for (const s of order) { const c = an.song.scenes[s]?.chains[tr.index]; if (c && !((sceneMutes(an, s) >> tr.index) & 1)) for (let p = c.start; p <= c.end; p++) used.add(p); }
    for (const p of used) for (const list of Object.values(an.entry.project.patterns[tr.index][p].paramLocks ?? {})) n += Object.keys(list ?? {}).length;
  }
  return n;
}

// an: analyse(pack, traxEntry(entry)) of c2ms-core.js. opts: { name, cellMutes: Set of "<section>|<track>", muted: Set of tracks (no notes anywhere), cap(sound) -> notes a Pattern has room for }
// -> { name, tempo, sounds: [16] { name, key }, patterns: [16] null | { name, scene, length, notes: [16] }, order: [slot], warnings, ... }
export function arrangeTrax(an, opts = {}) {
  const { song, pack } = an;
  const warnings = [];
  const patterns = Array(SLOTS).fill(null);
  const slotOf = new Map();
  const order = [];
  let left = 0, lost = 0;
  const muted = [...(opts.muted ?? [])].reduce((m, t) => m | (1 << t), 0);
  const used = new Set(an.sections.map((s) => s.scene));
  an.sections.forEach((sec, si) => {
    if (order.length >= SLOTS) { left++; return; }
    let off = muted;
    for (let t = 0; t < 8; t++) if (opts.cellMutes?.has(`${si}|${t}`)) off |= 1 << t;
    const key = `${sec.scene}|${off}`;
    if (!slotOf.has(key)) {
      let k = patterns[sec.scene] ? -1 : sec.scene;
      if (k < 0) for (let j = 0; j < SLOTS && k < 0; j++) if (!patterns[j] && !used.has(j)) k = j;
      if (k < 0) { lost++; k = sec.scene; } else {
        const { notes, length } = sceneNotes(an, sec.scene, off);
        notes.forEach((list, s) => {
          const cap = opts.cap?.(s) ?? Infinity;
          if (list.length > cap) { warnings.push(`Scene ${sec.scene + 1}, ${song.tracks[s % 8].label}: ${list.length} ${s < 8 ? 'notes' : 'sample changes'}, only the first ${cap} fit.`); notes[s] = list.slice(0, cap); }
        });
        patterns[k] = { name: `Scene ${sec.scene + 1}${k === sec.scene ? '' : ' (other mutes)'}`, scene: sec.scene, length, notes };
      }
      slotOf.set(key, k);
    }
    order.push(slotOf.get(key));
  });
  if (left) warnings.push(`The song plays ${an.sections.length} scenes; the project's timeline holds ${SLOTS}, so the last ${left} are left out.`);
  if (lost) warnings.push(`There is no free Pattern for ${lost} scene${lost > 1 ? 's' : ''} that you muted differently the second time; they play as the first time.`);
  const sounds = Array.from({ length: 16 }, (_, s) => {
    const tr = song.tracks[s % 8];
    const own = tr.defaultSample ?? 0;
    return s < 8 ? { name: tr.label, key: tr.kind === 'drum' ? own : 60 } : { name: an.rhythm ? `${tr.label} samples` : '', key: an.rhythm ? own : 60 };
  });
  const count = (s) => patterns.reduce((n, p) => n + (p ? p.notes[s].length : 0), 0);
  return {
    name: safeName(opts.name) || safeName(pack.name) || 'Circuit2Maschine', tempo: song.tempo || 120, sounds, patterns, order, warnings,
    totals: sounds.map((_, s) => count(s)), moves: knobMoves(an),
    length: order.reduce((n, k) => n + patterns[k].length, 0),
  };
}

// ---------- The project file ----------
export const TRAX_VERSION = '0.5.1';            // the first TraxVST with sample changes, recorded knob moves and large song copies in this mode
const te = new TextEncoder();

export function base64(b) {
  let s = '';
  for (let i = 0; i < b.length; i += 0x6000) s += btoa(String.fromCharCode(...b.subarray(i, i + 0x6000)));   // whole triplets, so the pieces join
  return s;
}

// TraxVST's saved state as its VST3 writes it (DPF): strings that each end in a 0 byte, "__dpf_state_begin__" key value ...
// "__dpf_state_end__" "__dpf_parameters_begin__" symbol value ... "__dpf_parameters_end__", then fe 00.
// set: { states: { key: text }, params: { symbol: number } }; anything else stays as the template has it.
export function editState(state, set) {
  const out = [];
  let from = 0, part = '', key = null;
  const td = new TextDecoder();
  for (let i = 0; i < state.length && !(state[from] === 0xfe); i++) {
    if (state[i]) continue;
    const text = td.decode(state.subarray(from, i));
    from = i + 1;
    if (text.startsWith('__dpf_')) { part = text; key = null; out.push(text); continue; }
    if (key == null) { key = text; out.push(text); continue; }
    const want = part === '__dpf_state_begin__' ? set.states : part === '__dpf_parameters_begin__' ? set.params : null;
    out.push(want && key in want ? String(want[key]) : text);
    key = null;
  }
  if (part !== '__dpf_parameters_end__') throw new Error("the template's plug-in state isn't as expected");
  return concat([te.encode(out.join('\0') + '\0'), state.slice(from)]);
}
function concat(list) {
  const out = new Uint8Array(list.reduce((n, x) => n + x.length, 0));
  let o = 0;
  for (const x of list) { out.set(x, o); o += x.length; }
  return out;
}

// The state for this song: a copy of the pack with this one project, and the parameters that pick it. The path is one no card has, so
// TraxVST plays the copy even when a pack of that name is there too.
export async function traxState(state, an) {
  const { pack, entry } = an;
  const zip = await compactPack(pack, { only: entry.slot });
  const file = `${safeName(pack.name) || 'Song'}.${an.rhythm ? 'circuitrhythmpack' : 'circuittrackspack'}`;
  return editState(state, {
    states: { pack: `1|/in this Maschine project/${entry.slot + 1} ${file}`, song: base64(new Uint8Array(await new Response(zip).arrayBuffer())) },
    params: { pack: 1, project: entry.slot + 1, keys: 2, scene: 0 },
  });
}

export async function buildTrax(template, plan, an, opts) { throw new Error('not built yet'); }
