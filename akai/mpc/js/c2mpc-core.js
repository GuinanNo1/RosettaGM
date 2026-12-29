// SPDX-License-Identifier: MPL-2.0
// Circuit2MPC: a Circuit Tracks or Rhythm project to an MPC project. Circuit2Maschine's reader (c2ms-core.js) gives each
// track's sounds and notes; here a scene becomes a sequence, the scene chain the MPC's song, and each Circuit track an MPC track: a drum program
// for unpitched samples, else keygroups. The unpitched tracks can share one drum kit instead. mpc-song.js fits it to an MPC 3 or an MPC Sample. No DOM here.
import { arrange as readTracks, defaultName, samplesUsed } from '../../../native-instruments/maschine/js/c2ms-core.js?v=20261224dc';
import { PPQ as CPPQ } from '../../../novation/circuit/js/song.js';
import { sourceMix } from '../../../novation/circuit/js/m2r/mix.js?v=20261116mix1';
import * as S from './mpc-sounds.js?v=20261226f';
import { PPQ, noteForPad, safeName } from './mpc-format.js?v=20261226f';
import { tidy } from './mpc-song.js?v=20261226f';
import { levelTo, limiterFor } from './mpc-level.js?v=20261226f';

export const VERSION = '0.4.5';
export { defaultName, samplesUsed };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// The groups start here; then the whole mix is measured and every group moves by the same amount, to peak at PEAK dBFS.
// A limiter on the main output then adds the rest.
const GROUP_DB = -13, PEAK = -3;

/** A length in 16th steps as whole bars: { bars, timeSig }. Circuit scenes can be any number of steps. */
export function barsFor(steps) {
  if (steps % 16 === 0) return { bars: steps / 16, timeSig: [4, 4] };
  const [n, den, max] = steps % 4 === 0 ? [steps / 4, 4, 16] : [steps, 16, 32];
  for (let b = 1; b <= n; b++) if (n % b === 0 && n / b <= max) return { bars: b, timeSig: [n / b, den] };
  return { bars: Math.ceil(steps / 16), timeSig: [4, 4] };
}

/** The GM sounds as c2ms-core wants to see them: a name for each program (the samples come from mpc-sounds.js). */
const gmNames = (gm) => Object.fromEntries(gm.programs.map((p) => [String(p.program), { name: S.programName(p), zones: [] }]));
/** arrange() of Circuit2Maschine on MPC_GM sounds; opts: { name, progs, cellMutes (Set of "section|track"), renders }. */
export const tracksOf = (an, info, gm, opts = {}) => readTracks(an, info, { ...opts, zones: gmNames(gm) });

const RELEASE_CUT = 0.03;
// A sample's velocity is a straight gain, on the Circuit Rhythm and on the Tracks' drums (docs/circuit-rhythm-calibration.md, pw/mixlaws.js). An MPC's
// is taken as squared, as are the previews, mpc-level.js and m8-song.js, so these notes get the velocity that is as loud there: 64 becomes 90.
// The Tracks' synths do square it (pw/engine.js), so their notes, and the MIDI tracks', stay as they are.
export const sampleVelocity = (v) => clamp(Math.round(127 * Math.sqrt(v / 127)), 1, 127);
/**
 * -> a song for mpc-song.js. r: tracksOf()'s result; wav(slot): a pack sample's bytes; get(file): an EP_GM WAV; muted: Set of tracks;
 * kit: the unpitched tracks share one drum program, instead of one each as on the Circuit.
 */
export async function buildSong(an, r, { info, wav, get, gm, muted = new Set(), kit = false, name }) {
  const { pack } = an, parts = [], notesOf = new Map(), packSample = new Map(), gmZones = new Map(), warnings = [...r.warnings];
  const sampleOf = (slot, loop, root) => {
    const key = `${slot}:${loop}:${root}`;
    if (!packSample.has(key)) {
      const w = info(slot) ?? { frames: 2, rate: 48000, channels: 1 }, again = [...packSample.keys()].filter((k) => k.startsWith(`${slot}:`)).length;
      const nm = `${String(slot + 1).padStart(3, '0')} ${safeName(pack.samples[slot]?.name, 48, 'Sample')}${again ? ` (${again + 1})` : ''}`;
      packSample.set(key, { name: nm, wav: wav(slot), frames: w.frames, rate: w.rate, channels: w.channels, root, loop: loop ? [0, w.frames] : null });
    }
    return packSample.get(key);
  };
  // c2ms-core reads a Rhythm track's own level and pan; a Circuit Tracks project keeps them in its mixer.
  const mixer = an.rhythm ? null : sourceMix(an.entry.project, 'circuit-tracks');
  const shared = { id: 'drums', name: 'Drums', kind: 'drum', pads: [], gain: GROUP_DB, pan: 0.5 };
  for (const [i, g] of r.groups.entries()) {
    if (!g.notes.length || muted.has(i)) continue;
    const tr = g.track, vel = g.gm || g.rendered ? (v) => v : sampleVelocity, own = mixer?.tracks[tr.index] ?? tr, level = clamp(20 * Math.log10(Math.max(1, own.level ?? 100) / 100), -40, 4), pan = clamp((own.pan ?? 64) / 127, 0, 1);
    if (own.level === 0) warnings.push(`${tr.label} is at level 0 in the Circuit's mixer, so it is almost silent here.`);
    const flat = !g.gm && !g.rendered && g.notes.every((n) => g.blocks.some((b) => b.root === n[1]));
    if (flat) {
      // On a track of its own the Circuit's level and pan are the MPC track's; in a shared kit they are the pads'.
      const drums = kit ? shared : { id: `t${i}`, name: safeName(tr.label, 28, `Drum ${i + 1}`), kind: 'drum', pads: [], gain: GROUP_DB + level, pan, track: i };
      if (!notesOf.has(drums.id)) { notesOf.set(drums.id, []); if (kit) parts.unshift(drums); else parts.push(drums); }
      for (const b of g.blocks) {
        const pad = drums.pads.length;
        drums.pads.push({ pad, sample: sampleOf(b.slot, tr.mode === 2, 60), held: tr.mode !== 0, release: RELEASE_CUT, choke: i + 1, ...(kit ? { gain: level, pan } : {}), track: i });
        for (const n of g.notes) if (n[1] === b.root) notesOf.get(drums.id).push({ time: n[0], note: noteForPad(pad), velocity: vel(n[2]), length: n[3], track: i });
      }
      continue;
    }
    const part = { id: `t${i}`, name: safeName(g.gm || g.rendered ? g.sound : tr.sound || tr.label, 28, tr.label), kind: 'keys', gain: GROUP_DB + level, pan, mono: !g.gm && !g.rendered, track: i };
    if (g.gm) {
      if (!gmZones.has(g.prog)) gmZones.set(g.prog, S.programZones(gm.programs[g.prog - 1], await get(gm.programs[g.prog - 1].file)));
      part.zones = gmZones.get(g.prog);
    }
    else if (g.rendered) part.zones = renderZones(an, tr, g);
    else part.zones = g.blocks.map((b) => ({ lo: b.lo, hi: b.hi, root: b.root, release: RELEASE_CUT, sample: sampleOf(b.slot, tr.mode === 2, b.root) }));
    parts.push(part);
    notesOf.set(part.id, g.notes.map((n) => ({ time: n[0], note: n[1], velocity: vel(n[2]), length: n[3], track: i })));
  }

  // Circuit scene -> sequence, in the order they first play; the same scene with other cells muted is another one.
  const k = PPQ / CPPQ, sequences = [], order = [], seen = new Map();
  for (const sec of an.sections) {
    const from = Math.round(sec.tick * k), len = Math.round(sec.length * k), { bars, timeSig } = barsFor(Math.max(1, Math.round(len / (PPQ / 4)))), notes = {};
    for (const [id, list] of notesOf) {
      notes[id] = tidy(list.filter((n) => n.time >= from && n.time < from + len).map(({ track, ...n }) => ({ ...n, time: n.time - from, length: Math.max(1, Math.min(n.length, from + len - n.time)) })));
    }
    const key = `${sec.scene}|${JSON.stringify(notes)}`;
    if (!seen.has(key)) {
      const again = sequences.filter((s) => s.scene === sec.scene).length;
      seen.set(key, sequences.length);
      sequences.push({ name: `Scene ${sec.scene + 1}${again ? ` (${again + 1})` : ''}`, bars, timeSig, tempo: r.tempo, notes, scene: sec.scene });
    }
    const at = seen.get(key);
    if (order.at(-1)?.sequence === at) order.at(-1).repeats++; else order.push({ sequence: at, repeats: 1 });
  }
  const song = { name: safeName(name ?? r.name, 32, 'Circuit'), tempo: r.tempo, parts, sequences, order };
  const level = levelTo(song, PEAK);
  if (level) song.limiter = limiterFor(level);                     // MPC 3 only: a peak-level mix is still quiet beside finished music
  return { song, warnings };
}

// A synth rendered from its own patch: one keygroup per render (c2ms-core spreads them over sixteen zones), with the patch's release.
function renderZones(an, tr, g) {
  const by = new Map(), files = new Map(g.renders.map((f) => [f.file, f.bytes]));
  for (const z of g.zones) { const b = by.get(z.file); if (b) { b.lo = Math.min(b.lo, z.lo); b.hi = Math.max(b.hi, z.hi); } else by.set(z.file, { ...z }); }
  const release = clamp(an.song.tracks[tr.index]?.env?.release ?? 0.2, RELEASE_CUT, 8);
  return [...by.values()].map((z) => ({ lo: z.lo, hi: z.hi, root: z.root, release, sample: { name: safeName(z.file.replace(/\.wav$/i, ''), 60), wav: files.get(z.file), frames: z.frames, rate: 48000, channels: 1, root: z.root, loop: z.loop } }));
}
