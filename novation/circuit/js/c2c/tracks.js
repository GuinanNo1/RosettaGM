// Circuit2Circuit, Rhythm -> Tracks: a layout plan as one Circuit Tracks project, keeping the
// source's layout (scenes and their mutes, the scene chain, every pattern's length, start, rate
// and direction) and its mix. The Tracks counterpart of js/m2r/build.js buildLayoutProject.
//
// Written through js/vendor/ncs.js serializeNCS over data/Empty.ncs, as MIDI2Circuit does
// (js/build.js buildProjects). Byte layouts: docs/circuit-tracks-file-formats.md.
//
// plan (built by planRhythmToTracks, js/c2c/plan.js; tracks in the Tracks' own order
// S1, S2, M1, M2, Drum 1-4):
//   tempo, swing, swingRate, muteRecall (0/1)
//   scenes: 16 x { used, mask (bit t = Tracks track t muted), chains: 8 x { start, end } }
//   sceneChain: { start, end }
//   tracks: 8 x null | {
//     kind: 'synth' | 'midi' | 'drum', src: [source track, ...] (the mix follows src[0]),
//     patch: { slot, data (340 bytes) }          synth tracks
//     defaultSample, pitch (0-127, 64 = none),  drum tracks
//       drum: { decay, distortion, eq } | null  (the Tracks' drum knobs; null keeps the template's)
//     patterns: 8 x null | { start, end, rate, dir, paramLocks?, steps: 32 x null | {
//       prob, hits: [{ micro 0-5, note (MIDI), vel, gate (micro-steps), tie, sample }] } }
//   }
//   free: 8 x null | { from, patterns: 8 x { start, end, rate, dir } }: a free track's pattern
//     layout (no notes), so the scenes keep their lengths (r2t.js freeLayouts)
// Synth and MIDI hits are notes (up to 6 per step; a gate over 16 steps is tied into a note
// 16 steps later, as MIDI2Circuit writes it). Drum hits on one step share one velocity and
// sample (the first hit's) and become the step's micro-step mask, as on the hardware.
//
// settings: { title, color (0-13), mix (js/m2r/mix.js sourceMix of the source project) }
import { parseNCS, serializeNCS } from '../vendor/ncs.js?v=20261203pos';
import { applyMix } from '../build.js';
import { fitName } from '../names.js';

const STEPS = 32;
const MAX_NOTES = 6;
const MAX_GATE = 96;                  // 16 steps; longer notes continue with a tied note
const TIE = 0x80;
const STORED_NOTE_OFFSET = 12;        // chromatic, root C: stored note = MIDI note + 12
const CHROMATIC = 15;
const NOTE_MIN = 1, NOTE_MAX = 139;   // Components' validator range for a stored note
const PATCH_SLOTS = 0xcd64;           // byte 0 = Synth 1 patch slot, byte 8 = Synth 2's
const DEFAULT_DRUM_CHOICES = 0x1a278; // 4 bytes: default sample slot per drum track
const NO_CHOICE = 0xff;               // drum step: play the track's default sample

export function buildTracksLayoutProject(plan, template, settings = {}) {
  const proj = parseNCS(template.slice(0));
  proj.name = fitName(settings.title || 'Circuit2Circuit');
  proj.color = (settings.color ?? 8) % 14;
  proj.tempo = plan.tempo;
  proj.swing = plan.swing >= 20 && plan.swing <= 80 ? plan.swing : 50;
  proj.swingSyncRate = plan.swingRate ?? proj.swingSyncRate;
  proj.scaleRoot = 0;
  proj.scaleType = CHROMATIC;
  proj.muteRecall = plan.muteRecall ? 1 : 0;

  const silent = () => Array.from({ length: 8 }, () => ({ start: 0, end: 0 }));
  proj.scenes = plan.scenes.map((sc) => (sc?.used
    ? { flags: 1, mask: sc.mask ?? 0, trackChains: sc.chains.map((c) => ({ start: c.start, end: c.end })) }
    : { flags: 0, mask: 0, trackChains: silent() }));
  proj.sceneChain = { start: plan.sceneChain.start, end: plan.sceneChain.end };
  // What plays with no scene selected: the chain's first scene, as most hardware saves have it.
  const first = plan.scenes[plan.sceneChain.start]?.used ? plan.scenes[plan.sceneChain.start] : plan.scenes.find((s) => s?.used);
  proj.patternChains = (first?.chains ?? silent()).map((c) => ({ start: c.start, end: c.end }));

  for (let t = 0; t < 8; t++) {
    const tr = plan.tracks[t];
    const drum = t >= 4;
    for (let p = 0; p < 8; p++) {
      const pat = tr?.patterns?.[p];
      const lay = pat ?? plan.free?.[t]?.patterns?.[p];
      const settingsBlock = lay
        ? { playbackEnd: lay.end, playbackStart: lay.start, syncRate: lay.rate, direction: lay.dir }
        : { playbackEnd: 15, playbackStart: 0, syncRate: 3, direction: 0 };
      proj.patterns[t][p] = drum
        ? { kind: 'drum', steps: drumSteps(pat, tr?.defaultSample), settings: settingsBlock, paramLocks: pat?.paramLocks ?? null }
        : { kind: 'synth', steps: noteSteps(pat), settings: settingsBlock, paramLocks: pat?.paramLocks ?? null };
    }
  }

  // The source's mix (reverb and delay as stored, FX off, each track's level, pan, sends and
  // sidechain), following each Tracks track to the source track it plays (src[0]).
  applyMix(proj, settings.mix, plan.tracks.map((tr) => tr?.src?.[0] ?? null));

  const drums = plan.tracks.slice(4).map((tr, i) => tr?.defaultSample ?? proj.drumConfigs[i].patchSelect);
  proj.drumConfigs = proj.drumConfigs.map((c, i) => {
    const tr = plan.tracks[4 + i];
    const k = tr?.drum ?? {};
    return { ...c, patchSelect: drums[i], pitch: tr?.pitch ?? 64, decay: k.decay ?? c.decay, distortion: k.distortion ?? c.distortion, eq: k.eq ?? c.eq };
  });
  [0, 1].forEach((t) => {
    const data = plan.tracks[t]?.patch?.data;
    if (data?.length === 340) proj[t ? 'synth2Patch' : 'synth1Patch'] = data;
  });

  const bytes = serializeNCS(proj, template, { freshScenes: true });
  [0, 1].forEach((t) => { const slot = plan.tracks[t]?.patch?.slot; if (slot != null) bytes[PATCH_SLOTS + 8 * t] = slot; });
  drums.forEach((s, i) => { bytes[DEFAULT_DRUM_CHOICES + i] = s; });
  return { name: proj.name.trim(), bytes };
}

// A synth or MIDI pattern's steps (28-byte steps: mask, probability, 6 notes).
function noteSteps(pat) {
  const steps = Array.from({ length: STEPS }, () => ({ mask: 0, probability: 7, notes: [] }));
  if (!pat) return steps;
  const slots = Array.from({ length: STEPS }, () => []);
  pat.steps.forEach((st, i) => {
    if (!st?.hits?.length) return;
    steps[i].probability = st.prob ?? 7;
    for (const h of st.hits) slots[i].push({ note: h.note, micro: h.micro ?? 0, vel: h.vel, len: Math.max(1, h.gate ?? 6), tie: !!h.tie });
  });
  // Gates over 16 steps: gate 96 with the tie flag, continued 16 steps later (while the
  // pattern has room and the later step has a free note).
  for (let i = 0; i < STEPS; i++) {
    for (const n of slots[i]) {
      if (n.len <= MAX_GATE || n.cont) continue;
      let rest = n.len - MAX_GATE, at = i, prev = n;
      n.len = MAX_GATE;
      while (rest > 0 && at + 16 < STEPS && slots[at + 16].length < MAX_NOTES) {
        at += 16;
        prev.tie = true;
        const c = { note: n.note, micro: n.micro, vel: n.vel, len: Math.min(rest, MAX_GATE), cont: true, tie: false };
        slots[at].push(c);
        prev = c;
        rest -= MAX_GATE;
      }
    }
  }
  for (let i = 0; i < STEPS; i++) {
    const list = slots[i].slice(0, MAX_NOTES);
    if (!list.length) continue;
    steps[i].mask = (1 << list.length) - 1;
    steps[i].notes = list.map((n) => ({
      note: Math.max(NOTE_MIN, Math.min(NOTE_MAX, n.note + STORED_NOTE_OFFSET)),
      gate: Math.min(MAX_GATE, n.len) | (n.tie ? TIE : 0),
      delay: n.micro,
      velocity: Math.max(1, Math.min(127, n.vel ?? 100)),
    }));
  }
  return steps;
}

// A drum pattern's steps (velocity, probability, sample choice, micro-step mask).
function drumSteps(pat, defaultSample) {
  const steps = Array.from({ length: STEPS }, () => ({ active: false, velocity: 0, probability: 7, drumChoice: NO_CHOICE }));
  if (!pat) return steps;
  pat.steps.forEach((st, i) => {
    if (!st?.hits?.length) return;
    const h = st.hits[0];
    const mask = st.hits.reduce((m, x) => m | (1 << (x.micro ?? 0)), 0);
    steps[i] = {
      active: true,
      velocity: Math.max(1, Math.min(127, h.vel ?? 100)),
      probability: st.prob ?? 7,
      drumChoice: h.sample == null || h.sample === defaultSample ? NO_CHOICE : h.sample,
      micro: mask === 1 ? null : Array.from({ length: 6 }, (_, m) => ((mask >> m) & 1) === 1),
    };
  });
  return steps;
}
