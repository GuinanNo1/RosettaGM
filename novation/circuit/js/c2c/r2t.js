// Circuit2Circuit, Circuit Rhythm -> Circuit Tracks (plan: claude/plan-circuit2circuit-rhythm-tracks.md).
//
// planRhythmToTracks: one Rhythm project as a layout plan for js/c2c/tracks.js.
//   - Routing is the user's choice per Rhythm track (Synth 1, Synth 2, MIDI 1, MIDI 2, Drum 1-4,
//     or left out). Defaults: drum-like tracks (js/song.js defaultMapping: played at one pitch)
//     to Drum 1-4, busiest first; melodic tracks by note count to Synth 1, Synth 2, MIDI 1,
//     MIDI 2, further ones onto MIDI 1 / MIDI 2 in turn.
//   - Several Rhythm tracks can share a Tracks track when their scenes chain the same patterns
//     and those patterns have the same length, start, rate and direction (the layout is kept,
//     so they must move together). Notes merge into chords (up to 6 per step); drum hits on the
//     same step clash and the later track's hit is dropped (counted).
//   - Melodic notes: the Rhythm note (MIDI note + 12, 72 = the sample's own pitch) is played at
//     the sample's root (from its name, e.g. "001 Grand Piano C4"; C4 when the name has none),
//     transposed by the track's Tune (0.2 semitone a step, rounded to whole semitones) and, per
//     micro-step, by Tune automation, so a Circuit2Circuit mono line comes back as real notes.
//   - Drum tracks keep their samples (sample flips too) and get the Tracks drum knobs from the
//     Rhythm macros (js/c2c/macros.js: Tune -> Pitch, Slope -> Decay, Distortion, HP/LP -> EQ),
//     both the track's settings and its automation; level, pan and sends automation is carried
//     as it is on every destination.
//   - The mix (FX, levels, pans, sends, sidechain) follows each Tracks track's first source.
//   - Scene lengths are kept. A scene lasts as long as its longest chain, on both devices, and
//     a free Tracks track still plays an empty pattern (16 steps of 1/16 in a fresh project).
//     So each free Tracks track gets the layout of one Rhythm track (pattern lengths, starts,
//     rates, directions and scene chains, no notes): first a left-out track that was the longest
//     in a scene no kept track fills, then the track that sets the most scenes' lengths. There
//     is always a free track for each left-out one. (plan.free; js/c2c/tracks.js)
// buildRhythmToTracks: the plan as a Circuit Tracks pack on a base pack (TracksGM by default):
//   the base pack's patches, the drum samples the project plays (js/build.js composePack:
//   converted to 48 kHz mono, renumbered from slot 1, 196.6 s limit), one project.
import { packSong } from '../packsong.js';
import { songOf, guessProgram, patternTicks } from '../song.js';
import { sourceMix } from '../m2r/mix.js';
import { rootFromName } from '../m2r/engine.js';
import { composePack, buildPack } from '../build.js?v=20261203r2t';
import { buildTracksLayoutProject } from './tracks.js?v=20261204scene';
import { DEFAULTS, drumKnobs, tuneToPitch, slopeToDecay, filtersToEq, rhythmTuneSemis } from './macros.js';

export const DESTS = ['S1', 'S2', 'M1', 'M2', 'D1', 'D2', 'D3', 'D4'];
export const DEST_LABELS = { S1: 'Synth 1', S2: 'Synth 2', M1: 'MIDI 1', M2: 'MIDI 2', D1: 'Drum 1', D2: 'Drum 2', D3: 'Drum 3', D4: 'Drum 4', off: 'Left out' };
const MACROS = ['tune', 'start', 'length', 'slope', 'distortion', 'hp', 'lp', 'resonance'];
const MIXER_LANES = ['reverb_send', 'delay_send', 'level', 'pan'];   // same names on both devices
const ROW = { mode: 1, macros: 10 };                                  // track row bytes (docs/circuit-rhythm-format.md)
const UNPITCHED = 60;
const MAX_NOTES = 6;

// Is a Rhythm track melodic? It plays samples at other pitches than their own, or samples whose
// names carry different notes (Circuit2Circuit's renders, "Voodoo Lead G#2", one per pitch or
// octave; RhythmInstGM's "001 Grand Piano C4").
const NOTE_NAME = /(^|\s)[A-G][#b]?-?\d\s*$/;   // a note after a space: "Voodoo Lead G#2", not "TdF1"
export function isMelodic(song, t, nameOf) {
  const roots = new Set();
  for (const p of song.tracks[t].patterns) for (const st of p.steps) for (const h of st.hits) {
    if (h.note !== UNPITCHED) return true;
    const n = nameOf(h.sample);
    if (NOTE_NAME.test(n || '')) roots.add(rootFromName(n));
  }
  return roots.size > 1;
}

// The default routing: Map(Rhythm track 0-7 -> 'S1' ... 'D4') for tracks with notes. Drum-like
// tracks to Drum 1-4, busiest first (a fifth or later onto the drum track it shares with best,
// js/packsong.js's choice when it agrees); melodic tracks by note count to Synth 1, Synth 2,
// MIDI 1, MIDI 2, then MIDI 1 / MIDI 2 in turn.
export function defaultRouting(m, nameOf = (s) => m.pack?.samples?.[s]?.name) {
  const routing = new Map();
  // Melodic tracks, then any track playing a sample a melodic track plays (a chord voice that
  // happens to keep one pitch).
  // A sliced track's notes pick slices, not pitches: it stays a drum track (keeping its sample).
  const sliced = (t) => !!m.entry?.project?.mix?.rows?.[t]?.[4];
  const melSet = new Set(m.sources.filter((s) => !sliced(s.track) && isMelodic(m.song, s.track, nameOf)).map((s) => s.track));
  const samplesOf = (t) => new Set(m.song.tracks[t].patterns.flatMap((p) => p.steps.flatMap((st) => st.hits.map((h) => h.sample))));
  const melSamples = new Set([...melSet].flatMap((t) => [...samplesOf(t)]));
  for (const s of m.sources) if (!sliced(s.track) && [...samplesOf(s.track)].some((x) => melSamples.has(x) && NOTE_NAME.test(nameOf(x) || ''))) melSet.add(s.track);
  const mel = (s) => melSet.has(s.track);
  const drums = m.sources.filter((s) => !mel(s)).sort((a, b) => b.notes.length - a.notes.length || a.track - b.track);
  const lanes = new Set();
  drums.forEach((s, i) => {
    let lane = i < 4 ? i : (s.isDrum && s.lane != null ? s.lane : 3);
    if (i < 4) lanes.add(lane);
    routing.set(s.track, `D${lane + 1}`);
  });
  // Voices of one part (MIDI2Rhythm / Circuit2Circuit split a chord part over several tracks)
  // go back onto one track: tracks whose samples share a name apart from the note ("Voodoo Lead
  // G#2", "Voodoo Lead A3") and whose scenes play matching patterns.
  const stem = (t) => {
    const names = [...samplesOf(t)].map((x) => (nameOf(x) || '').replace(NOTE_NAME, '').trim()).filter(Boolean);
    return names.length && names.every((n) => n === names[0]) && [...samplesOf(t)].some((x) => NOTE_NAME.test(nameOf(x) || '')) ? names[0] : null;
  };
  const parts = [];
  for (const s of m.sources.filter(mel).sort((a, b) => a.track - b.track)) {
    const st = stem(s.track);
    const part = st && parts.find((g) => g.stem === st && canShare(m.song, g.tracks, s.track));
    if (part) { part.tracks.push(s.track); part.notes += s.notes.length; } else parts.push({ stem: st, tracks: [s.track], notes: s.notes.length });
  }
  parts.sort((a, b) => b.notes - a.notes || a.tracks[0] - b.tracks[0]);
  parts.forEach((g, i) => { for (const t of g.tracks) routing.set(t, i < 4 ? ['S1', 'S2', 'M1', 'M2'][i] : (i % 2 ? 'M2' : 'M1')); });
  return routing;
}

// The TracksGM patch for a synth destination: a sample name starting with a GM number
// ("001 Grand Piano C4") picks that program; otherwise a guess from the name (js/song.js).
export function defaultProgram(sampleName) {
  const gm = /^\s*(\d{1,3})\b/.exec(sampleName || '');
  if (gm && +gm[1] >= 1 && +gm[1] <= 128) return +gm[1] - 1;
  return guessProgram(sampleName, 0);
}

// Patterns a track plays in the used scenes.
function playedPatterns(song, t) {
  const out = new Set();
  for (const sc of song.scenes) if (sc.used) for (let p = sc.chains[t].start; p <= sc.chains[t].end; p++) out.add(p);
  return out;
}
// Can Rhythm track b share a Tracks track with tracks `group`? Same chains in every used scene,
// same settings on the patterns they play.
function canShare(song, group, b) {
  for (const sc of song.scenes) {
    if (!sc.used) continue;
    for (const a of group) if (sc.chains[a].start !== sc.chains[b].start || sc.chains[a].end !== sc.chains[b].end) return false;
  }
  for (const p of playedPatterns(song, b)) {
    const pb = song.tracks[b].patterns[p];
    for (const a of group) {
      const pa = song.tracks[a].patterns[p];
      if (pa.start !== pb.start || pa.end !== pb.end || pa.rate !== pb.rate || pa.dir !== pb.dir) return false;
    }
  }
  return true;
}

// Grid FX pads (17-32) changed from the Rhythm's own layout. Every hardware-saved project so far
// stores this layout (js/rhythm.js gridFx: type, then parameters); a slot Components writes has
// all zeros, taken as the same. Returns pad numbers.
const GRID_FX_DEFAULT = [
  '00070000000000', '00050000000000', '00030000000000', '00010000000000',
  '00040000000000', '00020000000000', '01030000000000', '01010000000000',
  '02070000000000', '02050000000000', '02030000000000', '02010000000000',
  '050a4b503f0000', '050852722b0000', '063f5041410000', '06697f7f7f0000',
];
const hex = (a) => a.map((x) => x.toString(16).padStart(2, '0')).join('');
export function editedGridFx(project) {
  const pads = project?.gridFx;
  if (!pads || pads.every((r) => r.every((x) => x === 0))) return [];
  return pads.map((r, i) => (hex(r) === GRID_FX_DEFAULT[i] ? null : 17 + i)).filter((x) => x != null);
}

// How long Rhythm track t's chain plays in scene sc (ticks).
function chainTicks(song, sc, t) {
  let n = 0;
  for (let p = sc.chains[t].start; p <= sc.chains[t].end; p++) n += patternTicks(song.tracks[t].patterns[p]);
  return n;
}

// Layouts for the free Tracks tracks, so every used scene lasts as long as on the Rhythm.
// tracks: the plan's 8 Tracks tracks (null = free). Returns 8 x null | { from (Rhythm track),
// patterns: 8 x { start, end, rate, dir } }. There is always a free Tracks track for each
// left-out Rhythm track (at most 8 - n tracks are routed when n are left out), so every scene a
// left-out track sets the length of is kept.
function freeLayouts(song, tracks) {
  const out = new Array(8).fill(null);
  const kept = [...new Set(tracks.filter(Boolean).map((tr) => tr.src[0]))];
  if (!kept.length) return out;
  const used = song.scenes.filter((sc) => sc.used);
  const len = new Map(used.map((sc) => [sc, Math.max(...song.tracks.map((_, t) => chainTicks(song, sc, t)))]));
  const sets = (t, scs) => scs.filter((sc) => chainTicks(song, sc, t) === len.get(sc));
  const leftOut = [...Array(8).keys()].filter((t) => !kept.includes(t));
  let short = used.filter((sc) => Math.max(...kept.map((t) => chainTicks(song, sc, t))) < len.get(sc));
  // The track that sets the most scenes' lengths (any Rhythm track's layout is never longer).
  const setter = [...Array(8).keys()].map((t) => [t, sets(t, used).length]).sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
  tracks.forEach((tr, k) => {
    if (tr) return;
    let best = setter, fixes = [];
    for (const t of leftOut) { const f = sets(t, short); if (f.length > fixes.length) { best = t; fixes = f; } }
    out[k] = { from: best, patterns: song.tracks[best].patterns.map((p) => ({ start: p.start, end: p.end, rate: p.rate, dir: p.dir })) };
    short = short.filter((sc) => !fixes.includes(sc));
  });
  return out;
}

// A Rhythm track's macro settings (track row bytes 10-17).
function trackMacros(project, t) {
  const row = project.mix?.rows?.[t];
  if (!row) return { ...DEFAULTS };
  return Object.fromEntries(MACROS.map((k, i) => [k, row[ROW.macros + i]]));
}
// The value of an automation lane at a step and micro-step: the lock there, else the lock at
// the step's start, else null.
function lockAt(locks, key, step, micro) {
  const lane = locks?.[key];
  if (!lane) return null;
  const exact = micro ? Math.round((step + micro / 6) * 1000) / 1000 : step;
  return lane[exact] ?? lane[step] ?? null;
}

// src: the Rhythm pack (js/pack.js); entry: one of its projects.
// opts: { routing: Map(track -> dest | 'off'), patches: [{ slot, data, name } | null x 2] (Synth 1, 2) }
// Returns { plan, routing, groups (dest -> Rhythm tracks), drumSlots (Rhythm sample slots the
//   drum tracks play), programs ([S1, S2] default GM programs), warnings: [text], counts }.
export function planRhythmToTracks(src, entry, opts = {}) {
  const m = packSong(src, entry);
  const song = m.song;
  const project = entry.project;
  const routing = new Map(opts.routing ?? defaultRouting(m, (x) => src.samples[x]?.name));
  const warnings = [];
  const counts = { notesOver: 0, drumClash: 0, tuneOver: 0, pitchesLost: 0, lostMacros: new Map(), notShared: [] };
  const named = (t) => `track ${t + 1}${song.tracks[t].sound ? ` (${song.tracks[t].sound})` : ''}`;

  // Destinations and the Rhythm tracks on each; a track that can't share is left out.
  const groups = new Map();
  for (let t = 0; t < 8; t++) {
    const d = routing.get(t);
    if (!d || d === 'off' || !DESTS.includes(d)) continue;
    const g = groups.get(d) ?? [];
    if (g.length && !canShare(song, g, t)) { counts.notShared.push([t, d]); routing.set(t, 'off'); continue; }
    g.push(t);
    groups.set(d, g);
  }
  for (const [t, d] of counts.notShared) warnings.push(`Rhythm ${named(t)} can't share ${DEST_LABELS[d]}: its scenes play different patterns, or patterns of a different length or rate, so it is left out. Send it to a free track instead.`);
  for (let t = 0; t < 8; t++) {
    if (song.tracks[t].patterns.some((p) => p.steps.some((s) => s.hits.length)) && (!routing.get(t) || routing.get(t) === 'off') && !counts.notShared.some(([x]) => x === t)) {
      warnings.push(`Rhythm ${named(t)} is left out.`);
    }
  }

  const drumSlots = new Set();
  const programs = [null, null];
  const tracks = DESTS.map((d, k) => {
    const g = groups.get(d);
    if (!g) return null;
    const drum = k >= 4;
    const first = g[0];
    const macros = trackMacros(project, first);
    // The source's most used sample (a synth destination's patch guess; a drum track's default).
    const count = new Map();
    for (const t of g) for (const p of playedPatterns(song, t)) for (const s of song.tracks[t].patterns[p].steps) for (const h of s.hits) count.set(h.sample, (count.get(h.sample) ?? 0) + 1);
    const mainSample = [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? song.tracks[first].defaultSample;
    const tr = { kind: drum ? 'drum' : k < 2 ? 'synth' : 'midi', src: g, patterns: [] };
    if (drum) {
      tr.defaultSample = song.tracks[first].defaultSample ?? mainSample;
      if (g.some((t) => song.tracks[t].defaultSample !== tr.defaultSample)) tr.defaultSample = mainSample;
      const knobs = drumKnobs(macros);
      tr.pitch = knobs.pitch;
      tr.drum = { decay: knobs.decay, distortion: knobs.distortion, eq: knobs.eq };
      const lost = knobs.lost.filter((x) => !(x === 'resonance' && macros.lp === 127));   // no effect with the LP filter open
      if (lost.length) counts.lostMacros.set(d, lost);
      if (g.some((t) => JSON.stringify(trackMacros(project, t)) !== JSON.stringify(macros))) warnings.push(`${DEST_LABELS[d]} plays Rhythm tracks ${g.map((t) => t + 1).join(' and ')}, whose macros differ; it uses track ${first + 1}'s.`);
    } else {
      if (k < 2) programs[k] = defaultProgram(src.samples[mainSample]?.name);
      if (k < 2 && opts.patches?.[k]) tr.patch = { slot: opts.patches[k].slot, data: opts.patches[k].data };
      const lost = MACROS.filter((x) => x !== 'tune' && macros[x] !== DEFAULTS[x] && !(x === 'resonance' && macros.lp === 127));
      if (lost.length) counts.lostMacros.set(d, lost);
    }
    const rowOf = (t) => project.mix?.rows?.[t] ?? [];
    const modes = [[2, 'Reverse'], [3, 'Choke'], [4, 'Slice']].filter(([b]) => g.some((t) => rowOf(t)[b])).map(([, n]) => n);
    if (modes.length) warnings.push(`${DEST_LABELS[d]}: ${modes.join(', ')} ${modes.length > 1 ? 'have' : 'has'} no Circuit Tracks equivalent and ${modes.length > 1 ? 'are' : 'is'} left out${modes.includes('Slice') ? (drum ? ': every hit plays the whole sample' : ': the notes picked slices, here they are pitches') : ''}.`);
    if (g.some((t) => (project.mix?.rows?.[t]?.[ROW.mode] ?? 0) === 2)) warnings.push(`${DEST_LABELS[d]}: Loop playback has no Circuit Tracks equivalent; the sample plays once${drum ? '' : ' (as a note)'}.`);

    for (let p = 0; p < 8; p++) {
      const base = song.tracks[first].patterns[p];
      const pat = { start: base.start, end: base.end, rate: base.rate, dir: base.dir, steps: [], paramLocks: null };
      const locks = {};
      const setLock = (key, at, v) => { (locks[key] ??= {})[at] = v; };
      for (let i = 0; i < 32; i++) {
        const step = { prob: 7, hits: [] };
        for (const t of g) {
          const s = song.tracks[t].patterns[p].steps[i];
          if (!s.hits.length) continue;
          const tl = project.patterns[t][p].paramLocks;
          const tune = macros.tune;   // the group shares the first track's macros
          if (drum) {
            if (step.hits.length) { counts.drumClash++; continue; }
            step.prob = s.prob;
            for (const h of s.hits) { step.hits.push({ micro: h.micro, vel: h.vel, sample: h.sample }); drumSlots.add(h.sample); }
            if (!project.mix?.rows?.[t]?.[4] && s.hits.some((h) => h.note !== UNPITCHED)) counts.pitchesLost++;   // (a sliced track's notes pick slices)
          } else {
            step.prob = Math.min(step.prob, s.prob);
            for (const h of s.hits) {
              const lockTune = lockAt(tl, 'tune', i, h.micro);
              const semis = Math.round(rhythmTuneSemis(lockTune ?? tune));
              const root = rootFromName(src.samples[h.sample]?.name);
              const note = h.note - UNPITCHED + root + semis;
              if (step.hits.some((x) => x.note === note && x.micro === h.micro)) continue;
              if (step.hits.length >= MAX_NOTES) { counts.notesOver++; continue; }
              step.hits.push({ micro: h.micro, note, vel: h.vel, gate: h.gate });
            }
          }
        }
        pat.steps.push(step);
      }
      // Automation: the first source track's (a shared track's later sources would clash).
      const tl = project.patterns[first][p].paramLocks;
      if (tl) {
        for (const key of MIXER_LANES) for (const [at, v] of Object.entries(tl[key] ?? {})) setLock(key, at, v);
        if (drum) {
          // Each position with a macro lock: the Tracks knob(s) that macro drives, worked out
          // from the track's settings with that position's locks over them.
          const positions = new Set(['tune', 'slope', 'distortion', 'hp', 'lp'].flatMap((k) => Object.keys(tl[k] ?? {})));
          for (const at of positions) {
            const here = { ...macros };
            for (const k of MACROS) if (tl[k]?.[at] != null) here[k] = tl[k][at];
            if (tl.tune?.[at] != null) { const r = tuneToPitch(here.tune); setLock('pitch', at, r.value); if (!r.exact) counts.tuneOver++; }
            if (tl.slope?.[at] != null) setLock('decay', at, slopeToDecay(here.slope).value);
            if (tl.distortion?.[at] != null) setLock('distortion', at, here.distortion);
            if (tl.hp?.[at] != null || tl.lp?.[at] != null) setLock('eq', at, filtersToEq(here.hp, here.lp).value);
          }
          const other = ['start', 'length', 'resonance'].filter((k) => tl[k]);
          if (other.length) counts.lostMacros.set(d, [...new Set([...(counts.lostMacros.get(d) ?? []), ...other.map((k) => `${k} automation`)])]);
        } else {
          const other = MACROS.filter((k) => k !== 'tune' && tl[k]);
          if (other.length) counts.lostMacros.set(d, [...new Set([...(counts.lostMacros.get(d) ?? []), ...other.map((k) => `${k} automation`)])]);
        }
      }
      if (Object.keys(locks).length) pat.paramLocks = locks;
      tr.patterns.push(pat);
    }
    return tr;
  });

  // Free Tracks tracks keep the scenes' lengths (see the top of this file).
  const free = freeLayouts(song, tracks);

  // Scene mutes: a Tracks track is muted in a scene when all its sources are.
  const scenes = song.scenes.map((sc) => {
    const chains = tracks.map((tr, k) => (tr ? { ...sc.chains[tr.src[0]] } : free[k] ? { ...sc.chains[free[k].from] } : { start: 0, end: 0 }));
    let mask = 0;
    tracks.forEach((tr, k) => { if (tr && tr.src.every((t) => (sc.mask >> t) & 1)) mask |= 1 << k; });
    return { used: sc.used, mask, chains };
  });
  // The page grid's clicked cells (opts.cellMutes: "<scene>|<Tracks track>") flip those bits;
  // any flip switches Mute Recall on so the Tracks uses the scenes' mutes.
  const cellMutes = opts.cellMutes ?? new Set();
  for (const key of cellMutes) {
    const [s, k] = key.split('|').map(Number);
    if (scenes[s] && tracks[k]) scenes[s].mask ^= 1 << k;
  }

  const gfx = editedGridFx(project);
  if (gfx.length) warnings.push(`Grid FX pad${gfx.length > 1 ? 's' : ''} ${gfx.length > 1 ? `${gfx.slice(0, -1).join(', ')} and ${gfx[gfx.length - 1]}` : gfx[0]} ${gfx.length > 1 ? 'were' : 'was'} changed on the Rhythm. The Circuit Tracks has no Grid FX, so they are not carried over.`);
  if (counts.notesOver) warnings.push(`${counts.notesOver} note${counts.notesOver > 1 ? 's were' : ' was'} left out: a Circuit Tracks step holds 6 notes.`);
  if (counts.pitchesLost) warnings.push(`${counts.pitchesLost} drum step${counts.pitchesLost > 1 ? 's' : ''} played a sample at another pitch; a Circuit Tracks drum step can't, so ${counts.pitchesLost > 1 ? 'they play' : 'it plays'} at the track's Pitch. Send a melodic track to a synth or MIDI track instead.`);
  if (counts.drumClash) warnings.push(`${counts.drumClash} drum step${counts.drumClash > 1 ? 's' : ''} clashed on a shared drum track; the first track's hit was kept.`);
  if (counts.tuneOver) warnings.push(`${counts.tuneOver} Tune automation value${counts.tuneOver > 1 ? 's are' : ' is'} higher than a Circuit Tracks drum can go (+9.5 semitones) and play at the highest Pitch.`);
  const DRUM_NAMES = { tune: 'Tune above +9.5 semitones', start: 'Start', length: 'Length', slope: 'Slope (an attack)', hp: 'HP filter above 48', lp: 'LP filter below 104', resonance: 'Resonance' };
  const SYNTH_NAMES = { start: 'Start', length: 'Length', slope: 'Slope', distortion: 'Distortion', hp: 'HP filter', lp: 'LP filter', resonance: 'Resonance' };
  const list = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}` : xs[0]);
  for (const [d, lost] of counts.lostMacros) {
    const drum = d[0] === 'D';
    const names = [...new Set(lost.map((x) => { const [k, auto] = x.split(' '); const n = (drum ? DRUM_NAMES : SYNTH_NAMES)[k] ?? k; return auto ? `${n} automation` : n; }))];
    warnings.push(drum
      ? `${DEST_LABELS[d]}: ${list(names)} ${names.length > 1 ? 'have' : 'has'} no Circuit Tracks drum equivalent, so ${names.length > 1 ? 'they are' : 'it is'} left out.`
      : `${DEST_LABELS[d]}: ${list(names)} shape${names.length > 1 ? '' : 's'} the Rhythm's sample; ${d[0] === 'S' ? 'a synth plays its patch' : `${DEST_LABELS[d]} sends notes to external gear`} instead, so ${names.length > 1 ? 'they are' : 'it is'} left out.`);
  }
  const plan = {
    tempo: song.tempo, swing: song.swing, swingRate: song.swingRate, muteRecall: project.muteRecall || cellMutes.size ? 1 : 0,
    scenes, sceneChain: song.sceneChain, tracks, name: m.song.name, color: project.color,
    free,
  };
  return { plan, routing, groups, drumSlots: [...drumSlots].sort((a, b) => a - b), programs, warnings, counts, sources: m.sources, song };
}

// The drum samples a plan plays, as a Tracks pack would hold them (js/build.js composePack:
// 48 kHz mono, renumbered from slot 1, only these). Returns composePack's result
// ({ base, sampleMap, seconds, warnings, errors }).
export function packSamples(src, base, drumSlots, keepPatches = null) {
  return composePack(base, src, { slots: drumSlots, shrink: true, keepPatches });
}

// The plan's drum hits pointed at the pack's slots (sampleMap: Rhythm slot -> Tracks slot).
export function mapDrumSamples(plan, sampleMap) {
  const mapSlot = (s) => sampleMap.get(s) ?? null;
  for (const tr of plan.tracks) {
    if (tr?.kind !== 'drum') continue;
    tr.defaultSample = mapSlot(tr.defaultSample) ?? [...sampleMap.values()][0] ?? 0;
    for (const pat of tr.patterns) for (const st of pat.steps) {
      st.hits = st.hits.map((h) => ({ ...h, sample: mapSlot(h.sample) })).filter((h) => h.sample != null);
    }
  }
  return plan;
}

// The project as the Tracks will play it, for a preview: written and read back (js/pack.js
// readProject), with the drum hits still on the Rhythm pack's slots. Returns the parsed project.
export function previewProject(src, entry, r, template, readProject) {
  const mix = sourceMix(entry.project, 'circuit-rhythm');
  const out = buildTracksLayoutProject(r.plan, template, { title: r.plan.name, color: r.plan.color, mix });
  return readProject('circuit-tracks', out.bytes.buffer.slice(out.bytes.byteOffset, out.bytes.byteOffset + out.bytes.byteLength));
}

// The plan as a Circuit Tracks pack. base: js/build.js loadBase (patches + template).
// Synth patches: opts.patches as in planRhythmToTracks, else the base pack's patch for each
// synth's default GM program. Returns { blob, plan, routing, warnings, errors, seconds, sampleMap }.
export async function buildRhythmToTracks(src, entry, base, opts = {}) {
  let r = planRhythmToTracks(src, entry, opts);
  if (!opts.patches) {
    const patches = r.programs.map((p) => (p == null ? null : { slot: p, data: base.patches[p]?.data }));
    r = planRhythmToTracks(src, entry, { ...opts, routing: r.routing, patches });
  }
  const comp = await packSamples(src, base, r.drumSlots, opts.keepPatches ?? null);
  mapDrumSamples(r.plan, comp.sampleMap);
  const mix = sourceMix(entry.project, 'circuit-rhythm');
  const project = buildTracksLayoutProject(r.plan, base.template, { title: opts.title ?? r.plan.name, color: opts.color ?? r.plan.color, mix });
  const blob = await buildPack(comp.base, [project], { name: opts.packName ?? opts.title ?? r.plan.name, color: opts.packColor ?? 'blue' });
  return { blob, plan: r.plan, routing: r.routing, warnings: [...r.warnings, ...comp.warnings], errors: comp.errors, seconds: comp.seconds, sampleMap: comp.sampleMap };
}
