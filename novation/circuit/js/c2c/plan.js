// Circuit2Circuit: one project from one Circuit pack to the other device's pack.
//
// Version 1 does Circuit Tracks -> Circuit Rhythm. The plan is split from the page (js/c2c/app.js)
// and from the renderer (js/c2c/render.js), so the reverse direction can be added beside it
// (planRhythmToTracks, see claude/plan-circuit2circuit.md "Future: Rhythm -> Tracks").
//
// Tracks -> Rhythm, on MIDI2Rhythm's "keep the project's layout" route (js/m2r/layout.js):
//   1. The project is read as parts (js/packsong.js); the pack's own drum samples get slots in
//      the new pack (js/m2r/engine.js ownSamples).
//   2. layoutPlan copies the scenes, chains and patterns; Drum 1-4 go to tracks 5-8 (One Shot),
//      Synth 1 and 2 to the other tracks, one track per voice. MIDI 1 and 2 play external gear,
//      so they have no sound to render and are left out (their chains can still keep a scene's
//      length).
//   3. Mono line parts (optional) are trimmed to one track with Tune locks (js/c2c/mono.js).
//   4. Every synth step is a use of its patch: pitch, gate in seconds, velocity. The render
//      coverage (js/c2c/coverage.js) picks the notes to render per patch; each step points at
//      its render, with the note byte that plays it at the step's pitch.
//   5. The project is built with the source mix; synth tracks play Gated, so a render stops at
//      the step's gate, as the Tracks' note would (with its release tail in the render).
//   6. The pack holds the renders and the pack's own samples, no GM samples.
import { packSong, projectChoices } from '../packsong.js';
import { layoutPlan, layoutSamples, stepTicksOf } from '../m2r/layout.js?v=20261203tune';
import { ownSamples, rootFromName } from '../m2r/engine.js';
import { sourceMix } from '../m2r/mix.js';
import { buildLayoutProject, buildRhythmPack, wavSeconds, SAMPLE_LIMIT } from '../m2r/build.js?v=20261202micro';
import { PPQ, ampEnvelope } from '../song.js';
import { getName } from '../pw/params.js';
import { chooseRoots, noteName, WIDER, serves, ampVel } from './coverage.js?v=20261219vel';
import { P } from '../pw/params.js';
import { monoLine, writeTuneLocks } from './mono.js?v=20261203tune';
import { tailSeconds, MAX_SAMPLE_SECONDS } from './render.js?v=20261219vel';

export { projectChoices };
export const DIRECTIONS = {
  'tracks-rhythm': { label: 'Circuit Tracks → Circuit Rhythm', from: 'circuit-tracks', to: 'circuit-rhythm', ready: true },
  'rhythm-tracks': { label: 'Circuit Rhythm → Circuit Tracks', from: 'circuit-rhythm', to: 'circuit-tracks', ready: false },
};

const TAIL = 0x2e4 + 64 * 2600;
const ROWS = 50, ROW = 41, ROW_MODE = 1;
export const PLAYBACK = { oneShot: 0, gated: 1, loop: 2 };
const HEADROOM = 1;                       // as build.js fitSampleLimit: aim ~1 s under the limit
const MAX_SLOTS = 128;

// The project's own copy of each synth patch (with its macro positions), not the pack slot.
export function synthPatches(src, project) {
  return [0, 1].map((i) => {
    const bytes = Uint8Array.from(i ? project.synth2Patch : project.synth1Patch);
    const slot = project.patchSlots?.[i] ?? null;
    const name = (getName(bytes) || src.patches[slot]?.name || `Synth ${i + 1}`).trim();
    return { index: i, slot, name, bytes, tail: tailSeconds(ampEnvelope(bytes)) };
  });
}

// opts: {
//   instNames: RhythmInstGM's 128 sample names (the plan's stand-in pitches),
//   kit: 16 RhythmDrumGM kit entries (only for drums with no sample of their own),
//   coverage: 'octave' | 'patch' | 'pitch' | 'pitchvel',
//   parts: Map(source id -> { on, voices }) from the page,
//   mono: Set(source id) of synth parts to play as a mono line on one track,
//   mutes: Set(Rhythm track) left silent (preview and pack),
//   cellMutes: Set("<scene>|<Rhythm track>") whose scene mute bit is flipped (the grid's
//     clicked cells, preview and pack; any flip switches Mute Recall on so the Rhythm uses them),
//   gm: [slot | null, slot | null] per synth (Synth 1, 2): play this RhythmInstGM sample (slots
//     0-111, GM programs 1-112) instead of rendering the patch (Advanced, v0.5),
// }
// Returns the plan with every synth step pointed at its render, plus what to render.
export function planTracksToRhythm(src, entry, opts) {
  const { instNames, kit, coverage = 'octave', parts = new Map(), mono = new Set(), mutes = new Set(), cellMutes = new Set(), gm = [null, null] } = opts;
  const m = packSong(src, entry);
  const project = entry.project;
  const own = ownSamples(m, new Map(), src.samples.map((s) => s.name));
  const names = instNames.slice();
  for (const [from, to] of own.slotOf) names[to] = src.samples[from]?.name || `Sample ${from + 1}`;

  // Parts: MIDI 1/2 left out (no sound); mono-line synths on one voice.
  const cfg = new Map();
  for (const s of m.sources) {
    const c = { ...(parts.get(s.id) ?? {}) };
    if (s.kind === 'midi') c.on = false;
    if (mono.has(s.id) && s.kind === 'synth') c.voices = 1;
    cfg.set(s.id, c);
  }
  const plan = layoutPlan(m.song, m.sources, { parts: cfg, names, own, kit, range: 0, combine: false, mutes, project });
  for (const k of cellMutes) {
    const [s, t] = k.split('|').map(Number);
    if (plan.scenes[s]) plan.scenes[s].mask ^= 1 << t;
  }
  if (cellMutes.size) plan.muteRecall = 1;

  // 3. Mono line.
  const monoTracks = plan.tracks.map((t, i) => (t && t.kind === 'melodic' && t.voices === 1 && mono.has(t.parts[0]) ? i : -1)).filter((i) => i >= 0);
  const monoRes = monoLine(plan, m.song, monoTracks);

  // 4. Uses of each patch.
  const patches = synthPatches(src, project);
  const kindOf = new Map(m.sources.map((s) => [s.track, s.kind]));
  const synthTracks = [];
  const uses = [[], []];
  const secs = (gate, rate) => gate / 6 * stepTicksOf(rate) * 60 / (plan.tempo * PPQ);
  plan.tracks.forEach((t, ti) => {
    if (!t || t.kind !== 'melodic' || kindOf.get(t.src[0]) !== 'synth' || t.src[0] > 1) return;
    synthTracks.push(ti);
    if (!plan.active[ti]) return;
    for (const pat of t.patterns) for (const st of pat.steps) {
      if (st) uses[t.src[0]].push({ st, pitch: st.byte - 72 + rootFromName(names[st.sample]), seconds: secs(st.gate, pat.rate), vel: st.vel });
    }
  });

  // Renders, in the slots from 1 up that the pack's own samples don't take.
  const taken = new Set(own.slotOf.values());
  // A synth playing a RhythmInstGM sample keeps that sample in its GM slot, so renders skip it.
  for (const g of gm) if (g != null) taken.add(g);
  const free = [];
  for (let s = 0; s < MAX_SLOTS; s++) if (!taken.has(s)) free.push(s);
  const renders = [];
  const warnings = { tooMany: 0, longCut: 0 };
  for (const p of patches) {
    if (gm[p.index] != null) continue;
    for (const g of chooseRoots(uses[p.index], coverage)) {
      const slot = free.shift();
      if (slot == null) { warnings.tooMany++; continue; }
      let hold = g.hold;
      if (hold + 0.5 > MAX_SAMPLE_SECONDS) { hold = MAX_SAMPLE_SECONDS - 0.5; warnings.longCut++; }
      // 'pitchvel': velocity and length in the name ("v100 0.21s").
      const v = g.vlo == null ? '' : `v${g.vel} ${g.secs.toFixed(2)}s`;
      // Velocity (0.9): the Tracks' amp follows velocity squared through Env 1 Velocity, the
      // Rhythm's linearly, so each step's Rhythm velocity is its Tracks level against the
      // render's. A step louder than its render would need more than 127, so the render is
      // made louder by `scale` (the loudest step's ratio) and every step that much quieter.
      const setting = p.bytes[P.env1_velocity.a];
      const ratio = (u) => ampVel(setting, u.vel) / ampVel(setting, g.vel);
      const scale = Math.max(1, ...uses[p.index].filter((u) => serves(g, u)).map(ratio));
      renders.push({
        id: `S${p.index + 1}_${g.root}${v && '_' + v.replace(' ', '_')}`, group: `S${p.index + 1}`, patchIndex: p.index, slot,
        name: `${p.name} ${noteName(g.root)}${v && ' ' + v}`, root: g.root, pitches: g.pitches, vlo: g.vlo, vhi: g.vhi, secs: g.secs,
        note: g.root, vel: g.vel, hold, tail: p.tail, bpm: plan.tempo, patch: p.bytes, scale,
        stepVel: (u) => Math.max(1, Math.min(127, Math.round(127 * ratio(u) / scale))),
      });
    }
  }
  // Point each step at its render; the note byte plays it at the step's pitch.
  for (const p of patches) {
    const gs = gm[p.index];
    if (gs != null) {
      const root = rootFromName(names[gs]);
      for (const u of uses[p.index]) { u.st.sample = gs; u.st.byte = Math.max(0, Math.min(127, 72 + u.pitch - root)); }
      continue;
    }
    for (const u of uses[p.index]) {
      const r = renders.find((x) => x.patchIndex === p.index && serves(x, u));
      if (!r) { u.st.sample = null; continue; }
      u.st.sample = r.slot;
      u.st.vel = r.stepVel(u);
      u.st.byte = Math.max(0, Math.min(127, 72 + u.pitch - r.root));
    }
  }
  // Steps with no render (no slot left) are dropped; each synth track's default sample is the
  // render it plays most.
  for (const ti of synthTracks) {
    const t = plan.tracks[ti];
    const count = new Map();
    for (const pat of t.patterns) pat.steps.forEach((st, i) => {
      if (st && st.sample == null) { pat.steps[i] = null; t.notes--; return; }
      if (st) count.set(st.sample, (count.get(st.sample) ?? 0) + 1);
    });
    const top = [...count].sort((a, b) => b[1] - a[1])[0];
    if (top) t.defaultSample = top[0];
    t.tune = 64;
    plan.active[ti] = plan.active[ti] && t.notes > 0;
  }

  // Synth tracks play Gated, except renders made per note length ('pitchvel'), which hold each
  // note for its own gate and carry its release: those play One Shot (0.9).
  const gatedTracks = synthTracks.filter((ti) => coverage !== 'pitchvel' || gm[plan.tracks[ti].src[0]] != null);
  return {
    direction: 'tracks-rhythm', coverage, m, plan, own, names, patches, renders, synthTracks, gatedTracks, gm,
    monoTracks, locks: monoRes.locks, monoStats: monoRes.stats, warnings,
    midiParts: m.sources.filter((s) => s.kind === 'midi'),
    usesCount: uses[0].length + uses[1].length,
  };
}

// The pack's own samples as build.js `replace` entries (slot -> { name, bytes }).
export async function ownReplace(src, own) {
  const replace = new Map();
  for (const [from, to] of own.slotOf) {
    const s = src.samples[from];
    const get = s?.url && src.zip.get(s.url);
    if (get) replace.set(to, { name: s.name, bytes: new Uint8Array(await get()) });
  }
  return replace;
}

// Total seconds of the samples the pack will hold: the pack's own (used) plus the renders.
export function packSeconds(plan, ownRep, wavs, renders, gmBytes = null) {
  const used = layoutSamples(plan);
  let total = 0;
  for (const [slot, bytes] of gmBytes ?? []) if (used.has(slot)) total += wavSeconds(bytes);
  for (const [slot, r] of ownRep) if (used.has(slot)) total += wavSeconds(r.bytes);
  for (const r of renders) if (wavs.has(r.id)) total += wavSeconds(wavs.get(r.id));
  return total;
}

// The whole conversion with the sample limit: plan, render, and if the renders and the pack's
// own samples are over the Rhythm's limit, widen the coverage (pitch -> octave -> patch) and
// try again. render: async (jobs) -> Map(id -> WAV bytes) (js/c2c/render.js renderJobs).
// Returns { prep, wavs, ownRep, seconds, widened: [modes tried], over: bool }.
export async function convertTracksToRhythm(src, entry, opts, render) {
  const ownRep = await ownReplace(src, ownSamples(packSong(src, entry), new Map(), src.samples.map((s) => s.name)));
  const tried = [];
  let mode = opts.coverage ?? 'octave';
  for (;;) {
    tried.push(mode);
    const prep = planTracksToRhythm(src, entry, { ...opts, coverage: mode });
    const wavs = await render(prep.renders, prep);
    const seconds = packSeconds(prep.plan, ownRep, wavs, prep.renders, opts.gmBytes);
    // Renders with no free sample slot left (128 in all) are as much a reason to widen.
    const fits = seconds <= SAMPLE_LIMIT - HEADROOM && !prep.warnings.tooMany;
    if (fits || !WIDER[mode]) return { prep, wavs, ownRep, seconds, widened: tried.slice(0, -1), over: !fits };
    mode = WIDER[mode];
  }
}

// The Circuit Rhythm pack. base: { inst, drums, template } (RhythmInstGM, RhythmDrumGM, the
// empty project). settings: { title, packName, color (0-13 or null for the source's) }.
export async function buildTracksToRhythm(res, base, settings) {
  const { prep, wavs, ownRep } = res;
  const { plan, m } = prep;
  const color = settings.color ?? plan.color ?? 0;
  const proj = buildLayoutProject(plan, base.template, { title: settings.title, color, fx: null, mix: sourceMix(m.entry.project, m.song.product) });
  const d = proj.bytes;
  plan.tracks.forEach((t, ti) => {
    if (!t) return;
    d[TAIL + ROWS + ROW * ti + ROW_MODE] = prep.gatedTracks.includes(ti) ? PLAYBACK.gated : PLAYBACK.oneShot;
  });
  writeTuneLocks(d, prep.locks);
  const replace = new Map(ownRep);
  for (const r of prep.renders) if (wavs.has(r.id)) replace.set(r.slot, { name: r.name, bytes: wavs.get(r.id) });
  const report = {};
  const blob = await buildRhythmPack(base.inst, base.drums, 1, [proj], {
    name: settings.packName || settings.title, trim: true, used: layoutSamples(plan), replace, report,
  });
  return { blob, report, project: proj };
}
