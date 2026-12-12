// Circuit Tracks source for the EP writer: a Circuit Tracks project -> the song model in
// epwriter.js. Reuses circuitgm's Tracks reader and song renderer (as Circuit2MIDI hears the
// project) and Circuit2Circuit's synth renders (TracksDECK's engine, the ensemble mono mix).
//
// Tracks:
// - Synth 1 and Synth 2: each patch is rendered to a few samples, one per octave by default
//   (novation/circuit/js/c2c/coverage.js chooseRoots), and every note plays the render nearest to it,
//   repitched. A render's own pitch is written as note 60 (the writer's unpitched note), so a
//   note n semitones above the render's root is note 60 + n. Poly patches play chords as several
//   notes at one position on one key-mode pad; Mono and Auto-Glide patches cut the last note. Each note lasts as long as its gate.
// - MIDI 1 and 2 play external gear and have no sound of their own. Each can play an EP_GM
//   instrument (teenage-engineering/ep/data/epgm-manifest.json): one sample, one key-mode pad, a guessed program
//   by default (midiPrograms). Without opts.gm they are left out.
// - Drum 1-4 play the pack's samples, unpitched; like the Rhythm's tracks, each drum track is
//   taken as monophonic (a new hit cuts the last). Recorded pitch and decay knob movements are
//   not carried (the EP has no per-hit pitch for one-shot pads; reported as a warning).
//
// The default layout (tracksGroups): A = Synth 1, B = Synth 2, C = dry drums, D = wet drums.
import { songOf, renderSong, sceneOrder, defaultOrderKind, ampEnvelope, PPQ } from '../../../../novation/circuit/js/song.js';
import { sourceMix } from '../../../../novation/circuit/js/m2r/mix.js';
import { getName } from '../../../../novation/circuit/js/pw/params.js';
import { chooseRoots, noteName } from '../../../../novation/circuit/js/c2c/coverage.js';
import { tailSeconds } from '../../../../novation/circuit/js/c2c/render.js';
import { epWav } from '../epproject.js';

const UNPITCHED = 60;
// The longest note a render holds. The EP-40's sample memory is small; a longer note still
// plays, but stops when its render ends.
export const MAX_HOLD = 8;
// Looped renders (opts.loop, on by default): a patch that sustains (amp envelope sustain at least
// LOOP_SUSTAIN) and has notes longer than its render needs to reach that sustain is rendered for
// that long only (at least LOOP_HOLD s), with a sustain loop found in the held part. The render is
// written as a one-range multisample, which the EP-40 and EP-1320 hold for as long as the note
// (as their own looped sounds do); the writer writes the loop out (to the longest note, 8 s at
// most) for the EP-133, which has no loops.
export const LOOP_HOLD = 1.5;
export const LOOP_SUSTAIN = 0.1;
// Renders are normalised to the same peak (0.89), which makes a dense patch (a bass) louder
// than it is in the Tracks mix: Blue Monday's Synth 1 bass was about 10% too loud on Ian's
// EP-40 and its pad was right (Tracks2EP 0.2, 4 Dec 2026). So a patch whose loudest render is
// louder than LOUD_RMS (dB RMS over the held note) is turned down to it: Blue Monday's bass
// (-6.8 dB) by about 10%, I Feel Love's bass (-6.9) likewise; pads and strings (-11 to -16 dB)
// and the Voodoo lead (-8.4) are left alone.
export const LOUD_RMS = -7.7;
export const SYNTHS = [0, 1];
export const AUTO_SHORT = 1;          // seconds: the longest note of a patch rendered per note
const PADS = 12;                      // pads in a group
const POLY_MODE = 32;
export const DRUMS = [4, 5, 6, 7];

// The project's two synth patches (its own copies, with macro positions).
export function synthPatches(pack, project) {
  return SYNTHS.map((i) => {
    const bytes = Uint8Array.from(i ? project.synth2Patch : project.synth1Patch);
    const slot = project.patchSlots?.[i] ?? null;
    const name = (getName(bytes) || pack.patches?.[slot]?.name || `Synth ${i + 1}`).trim();
    return { index: i, slot, name, bytes, tail: tailSeconds(ampEnvelope(bytes)) };
  });
}

// Step 1, no audio yet: the song's arrangement, the track settings and the render jobs.
// opts: order (scene order), sceneMutes (default: the project's Mute Recall),
// coverage ('patch' (default) | 'auto' | 'octave' | 'pitch').
//
// 'patch' (the default, Ian, 4 Dec 2026): one render per synth, so each synth part is one pad
// that plays every note, an EP project that is easy to understand and edit, at some cost in
// fidelity to the Tracks.
//
// 'auto' picks per patch: a patch whose notes are all short (at most AUTO_SHORT seconds, as
// basses, plucks and leads usually are) gets one render per note it plays (or per 2, 3 ...
// neighbouring notes, if that is what it takes to fit its group's 12 pads), since short renders
// cost little memory and repitching smears a short sound most (I Feel Love's Moroder Bass on
// Ian's EP-40, 4 Dec 2026: muddy at one render per octave, much better per note); a patch with
// long notes (pads, strings) gets one render per octave.
// Returns { song (sounds for the renders still to load), jobs: [{ id, group, patch, note, vel,
// hold, tail, bpm, name, pitches, sound }], warnings }.
export function planTracksSong(pack, entry, opts = {}) {
  if (pack.product !== 'circuit-tracks') throw new Error('Tracks2EP converts Circuit Tracks packs.');
  const project = entry.project;
  const cs = songOf(pack, entry);
  const order = opts.order ?? sceneOrder(cs, defaultOrderKind(cs));
  const sceneMutes = opts.sceneMutes ?? cs.muteRecall === 1;
  const r = renderSong(cs, { order, sceneMutes });
  const mix = sourceMix(project, 'circuit-tracks');
  const warnings = [];
  const secs = (ticks) => (ticks / PPQ) * 60 / cs.tempo;

  const tracks = cs.tracks.map((tr, t) => {
    const m = mix?.tracks[t];
    return {
      name: tr.label + (tr.sound ? `: ${tr.sound}` : ''), short: tr.label, kind: tr.kind,
      role: tr.kind === 'drum' ? 'drum' : 'melodic', mono: tr.kind === 'drum', length: 127,
      level: m?.level ?? 100, pan: m?.pan ?? 64, reverb: m?.rsend ?? 0, delay: m?.dsend ?? 0,
    };
  });

  // The pack's samples first (indexed as the pack has them), then the renders.
  // Two samples with one name (packs often have several "PCM"s) get their slot number added.
  const count = new Map();
  for (const s of pack.samples) count.set(s.name, (count.get(s.name) ?? 0) + 1);
  const sounds = pack.samples.map((s, i) => ({
    name: count.get(s.name) > 1 ? `${s.name} (${i + 1})` : s.name, present: s.present,
    load: async () => new Uint8Array(await pack.zip.get(s.url)()),
  }));
  const hits = [];
  // MIDI 1 and 2: each plays one EP_GM instrument (opts.gm: the manifest's instruments and a
  // loader; opts.midi[i]: a GM program 1-128, or null to leave the track out), one pad per track
  // in key mode. A note n semitones above the instrument's root is note 60 + n.
  const midiTracks = cs.tracks.filter((tr) => tr.kind === 'midi');
  const programs = midiPrograms(r.hits, midiTracks, opts.midi);
  let left = 0;
  midiTracks.forEach((tr, i) => {
    const notes = r.hits.filter((h) => h.track === tr.index && h.note != null);
    if (!notes.length) return;
    const inst = opts.gm?.instruments?.find((x) => x.program === programs[i]);
    if (!inst) { left += notes.length; return; }
    const sound = sounds.length;
    sounds.push({ name: `EP_GM ${String(inst.program).padStart(3, '0')} ${inst.name}`, gm: inst.program, load: () => opts.gm.load(inst) });
    for (const h of notes) hits.push({ track: h.track, sound, tick: h.tick, note: UNPITCHED + h.note - inst.root, vel: h.vel, dur: h.dur });
    tracks[tr.index].name = `${tr.label}: ${inst.name} (EP_GM)`;
    tracks[tr.index].program = inst.program;
  });
  if (left) warnings.push(`MIDI 1 and 2 play external gear and have no sound of their own; ${left} of their notes were left out (choose an EP_GM instrument for them to bring them across).`);
  let locked = 0;
  for (const h of r.hits) {
    if (cs.tracks[h.track].kind !== 'drum') continue;
    if (h.sample == null || !pack.samples[h.sample]?.present) continue;
    if (h.auto && (h.auto.pitch != null && h.auto.pitch !== 64)) locked++;
    hits.push({ track: h.track, sound: h.sample, tick: h.tick, note: null, vel: h.vel });
  }
  if (locked) warnings.push(`${locked} drum hits have a recorded pitch change, which the EP's one-shot pads can't play; they play at the sample's own pitch.`);

  // Synths: which notes to render, and which render each note plays.
  const patches = synthPatches(pack, project);
  const jobs = [];
  let longCut = 0;
  for (const p of patches) {
    const notes = r.hits.filter((h) => h.track === p.index && h.note != null);
    if (!notes.length) continue;
    const uses = notes.map((h) => ({ pitch: h.note, seconds: secs(h.dur), vel: h.vel }));
    const mode = opts.coverage ?? 'patch';
    let roots;
    if (mode !== 'auto') roots = chooseRoots(uses, mode);
    else if (Math.max(...uses.map((u) => u.seconds)) > AUTO_SHORT) roots = chooseRoots(uses, 'octave');
    else {
      // Short notes: the narrowest windows (every note, then ±1, ±2 ... semitones) whose
      // renders fit the patch's group (12 pads).
      for (let n = 0; n <= 6 && !(roots?.length <= PADS); n++) roots = windowRoots(uses, n);
    }
    p.coverage = mode;
    // How long a looped render of this patch must hold: until its amp envelope has settled.
    const env = ampEnvelope(p.bytes);
    // (A decay to a sustain near full level changes nothing, so then only the attack counts.)
    const settle = env ? env.attack + (env.sustain >= 0.95 ? 0 : 3 * env.decay) : 0;
    const loopHold = opts.loop !== false && env && env.sustain >= LOOP_SUSTAIN ? Math.max(LOOP_HOLD, settle + 0.6) : Infinity;
    for (const g of roots) {
      let hold = g.hold;
      const loop = hold > loopHold && loopHold < MAX_HOLD;
      if (loop) hold = loopHold;
      else if (hold > MAX_HOLD) { hold = MAX_HOLD; longCut++; }
      const sound = sounds.length;
      const name = `${p.name} ${noteName(g.root)}`;
      const job = {
        id: `S${p.index + 1}_${g.root}`, group: `S${p.index + 1}`, patch: p.bytes, note: g.root, vel: g.vel,
        hold: Math.max(0.05, hold), tail: p.tail, bpm: cs.tempo, name, pitches: g.pitches, root: g.root, sound, synth: p.index,
        loop, settle,
      };
      jobs.push(job);
      sounds.push({ name, render: job.id, load: async () => { throw new Error(`${name} has not been rendered yet.`); } });
    }
    for (const h of notes) {
      const job = jobs.find((j) => j.synth === p.index && j.pitches.has(h.note));
      hits.push({ track: h.track, sound: job.sound, tick: h.tick, note: UNPITCHED + h.note - job.root, vel: h.vel, dur: h.dur });
    }
    tracks[p.index].name = `${cs.tracks[p.index].label}: ${p.name}`;
    // A Mono or Auto-Glide patch (voice mode, patch byte 32: 0 Mono, 1 Auto-Glide, 2 Poly) plays
    // one note at a time: a new note cuts the last, as on the Tracks.
    tracks[p.index].mono = p.bytes[POLY_MODE] < 2;
  }
  if (longCut) warnings.push(`Some synth notes are longer than ${MAX_HOLD} s; their renders hold ${MAX_HOLD} s to save sample memory, so those notes end early.`);

  hits.sort((a, b) => a.tick - b.tick || a.track - b.track);
  const sections = r.sceneStarts.map((s) => ({ id: s.scene, label: `Circuit scene ${s.scene + 1}`, tick: s.tick, length: s.length }));
  const song = { name: cs.name, tempo: cs.tempo, ppq: PPQ, tracks, sounds, hits, sections, fxOff: mix?.fxOff ?? false };
  const midi = midiTracks.map((tr, i) => ({ track: tr.index, program: programs[i], notes: r.hits.filter((h) => h.track === tr.index && h.note != null).length }));
  return { song, jobs, warnings, patches, midi };
}

// chooseRoots (novation/circuit/js/c2c/coverage.js) with windows of ±n semitones: n = 0 is one render
// per pitch, n = 6 one per octave. Returns [{ root, pitches, hold, vel }], lowest root first.
export function windowRoots(uses, n) {
  if (n === 0) return chooseRoots(uses, 'pitch');
  if (n === 6) return chooseRoots(uses, 'octave');
  const ps = [...new Set(uses.map((u) => u.pitch))].sort((a, b) => a - b);
  const groups = [];
  for (let i = 0; i < ps.length;) {
    const lo = ps[i];
    const win = ps.filter((x) => x >= lo && x <= lo + 2 * n);
    const root = Math.min(lo + n, win[win.length - 1]);
    const served = ps.filter((x) => x >= lo && x <= root + n);
    groups.push({ root, pitches: new Set(served) });
    i += served.length;
  }
  for (const g of groups) {
    const us = uses.filter((u) => g.pitches.has(u.pitch));
    g.hold = Math.max(...us.map((u) => u.seconds * 2 ** ((u.pitch - g.root) / 12)));
    g.vel = Math.round(us.reduce((a, u) => a + u.vel, 0) / us.length);
  }
  return groups;
}

// The GM program each MIDI track plays: the one asked for (null = off), else a guess from its
// notes, since a Tracks project stores no program for its MIDI tracks: a part that sits low
// (median note below C3) is Synth Bass 1 (39), anything else Electric Piano 1 (5).
export const MIDI_BASS = 39, MIDI_OTHER = 5;
export function midiPrograms(hits, midiTracks, asked = []) {
  return midiTracks.map((tr, i) => {
    if (asked?.[i] !== undefined) return asked[i];
    const ns = hits.filter((h) => h.track === tr.index && h.note != null).map((h) => h.note).sort((a, b) => a - b);
    if (!ns.length) return null;
    return ns[ns.length >> 1] < 48 ? MIDI_BASS : MIDI_OTHER;
  });
}

// Step 2: give the song its renders. wavs: Map(job id -> WAV bytes), from
// novation/circuit/js/c2c/render.js renderJobs (or any renderer, e.g. a test tone in node).
export function withRenders(plan, rawWavs) {
  const wavs = new Map([...rawWavs].map(([id, w]) => [id, trimLead(w)]));
  const tracks = plan.song.tracks.map((t) => ({ ...t }));
  for (const synth of SYNTHS) {
    const rms = plan.jobs.filter((j) => j.synth === synth && wavs.has(j.id)).map((j) => heldRms(wavs.get(j.id), j.hold));
    if (!rms.length) continue;
    const loudest = Math.max(...rms);
    tracks[synth].gain = Math.min(1, 10 ** ((LOUD_RMS - loudest) / 20));
    tracks[synth].rms = loudest;
  }
  // Looped renders: a sustain loop in the held part, written as a one-range multisample.
  let unlooped = 0;
  for (const j of plan.jobs) {
    if (!j.loop || !wavs.has(j.id)) continue;
    const w = loopedWav(wavs.get(j.id), j);
    if (w) { wavs.set(j.id, w); j.looped = true; } else unlooped++;
  }
  if (unlooped && !plan.warnings.some((w) => w.includes('no steady part to loop'))) plan.warnings.push(`${unlooped} synth renders had no steady part to loop; their notes stop when the render ends (${LOOP_HOLD} s or more).`);
  const sounds = plan.song.sounds.map((s) => (s.render && wavs.has(s.render) ? { ...s, load: async () => wavs.get(s.render) } : s));
  return { ...plan.song, tracks, sounds };
}

// Cut the silence before the sound starts. A render starts its note 10 ms in, and the synth's
// onset adds a few ms more (about 17 ms in all). On a key-mode pad that silence is repitched with
// the note: a note 20 semitones below the render starts 53 ms late, one 20 above 5 ms late, so
// a fast line with one render drifts in and out of time (I Feel Love's bass, Ian's EP-40,
// 4 Dec 2026). The WAV starts 1 ms before the first sample above -60 dB.
export function trimLead(wav) {
  const v = new DataView(wav.buffer, wav.byteOffset + 44);
  const n = (wav.length - 44) >> 1;
  const thr = 32768 * 10 ** (-60 / 20);
  let i = 0;
  while (i < n && Math.abs(v.getInt16(i * 2, true)) < thr) i++;
  const cut = Math.max(0, Math.min(i, n - 1) - 48);
  if (cut <= 0) return wav;
  const out = new Uint8Array(wav.length - cut * 2);
  out.set(wav.subarray(0, 44));
  out.set(wav.subarray(44 + cut * 2), 44);
  const dv = new DataView(out.buffer);
  dv.setUint32(4, out.length - 8, true);
  dv.setUint32(40, out.length - 44, true);
  return out;
}

// A sustain loop in a render (16-bit mono WAV from render.js, data from byte 44, trimmed by
// trimLead, its note held for job.hold s): the loop ends just before the note is let go and is
// about a second long (a whole number of the note's periods, then the best match by correlation
// within one period either way), with a crossfade into its end so the jump back is seamless.
// Returns the WAV as a one-range multisample (root 60, all keys), or null when the held part
// isn't steady (its level changes by more than 3 dB across the loop) or is too short.
// The loop itself (shared with Circuit2Maschine): { y (Float32Array, crossfaded), ls, end, n } or null.
export function sustainLoop(wav, job, rate = 48000) {
  const n = (wav.length - 44) >> 1;
  const v = new DataView(wav.buffer, wav.byteOffset + 44);
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = v.getInt16(i * 2, true) / 32768;
  const end = Math.min(n, Math.round((job.hold - 0.03) * rate));
  const start = Math.round(Math.max(0.05, job.settle ?? 0) * rate);
  const P = rate / (440 * 2 ** ((job.root - 69) / 12));
  const W = Math.max(256, Math.round(2 * P));
  const C0 = Math.round(0.05 * rate);
  const room = end - start;
  if (room < 0.3 * rate) return null;
  const target = Math.min(rate, room - C0 - W);
  const k = Math.max(1, Math.floor(target / P));
  const rms = (a, b) => { let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, b - a)); };
  let best = null;
  for (let L = Math.round((k - 1) * P); L <= Math.round((k + 1) * P); L++) {
    if (L < 4 || end - L - W < start) continue;
    let xy = 0, xx = 0, yy = 0;
    for (let i = 1; i <= W; i++) { const a = x[end - i], b = x[end - L - i]; xy += a * b; xx += a * a; yy += b * b; }
    const c = xy / Math.sqrt(xx * yy || 1);
    if (!best || c > best.c) best = { L, c };
  }
  if (!best) return null;
  const ls = end - best.L;
  const half = Math.round(best.L / 2);
  const a = rms(ls, ls + half), b = rms(end - half, end);
  if (!(a > 1e-4 && b > 1e-4) || Math.abs(20 * Math.log10(a / b)) > 3) return null;
  // Crossfade: the loop's last C samples turn into the C samples before its start, so that its
  // end runs on into its start. Linear when the two match well, equal power when they don't.
  const C = Math.min(C0, ls, Math.floor(best.L / 4));
  const y = x.slice(0, n);
  for (let i = 0; i < C; i++) {
    const t = (i + 1) / C;
    const [ga, gb] = best.c > 0.7 ? [1 - t, t] : [Math.cos((t * Math.PI) / 2), Math.sin((t * Math.PI) / 2)];
    y[end - C + i] = ga * x[end - C + i] + gb * x[ls - C + i];
  }
  return { y, ls, end, n };
}

export function loopedWav(wav, job, rate = 48000) {
  const lp = sustainLoop(wav, job, rate);
  if (!lp) return null;
  const { y, ls, end, n } = lp;
  const pcm = new Uint8Array(n * 2);
  const o = new DataView(pcm.buffer);
  for (let i = 0; i < n; i++) o.setInt16(i * 2, Math.round(Math.max(-1, Math.min(1, y[i])) * 32767), true);
  return epWav({
    channels: 1, rate, pcm, playmode: 'key', root: 60,
    tnge: { 'sample.mode': 'multi', regions: [{ 'sample.start': 0, 'sample.end': n, 'sample.lokey': 0, 'sample.hikey': 127, 'sound.rootnote': 60, 'sound.loopstart': ls, 'sound.loopend': end }] },
  });
}

// dB RMS of a 16-bit mono WAV (render.js wavBytes: data from byte 44) over its held note
// (at least 0.1 s).
export function heldRms(wav, hold) {
  const v = new DataView(wav.buffer, wav.byteOffset + 44);
  const n = Math.min((wav.length - 44) >> 1, Math.max(4800, Math.round(hold * 48000)));
  let sum = 0;
  for (let i = 0; i < n; i++) { const x = v.getInt16(i * 2, true) / 32768; sum += x * x; }
  return n && sum ? 10 * Math.log10(sum / n) : -120;
}

// Both steps. render: async (jobs) -> Map(job id -> WAV bytes).
export async function tracksSong(pack, entry, render, opts = {}) {
  const plan = planTracksSong(pack, entry, opts);
  const wavs = plan.jobs.length ? await render(plan.jobs) : new Map();
  return { song: withRenders(plan, wavs), plan };
}

// The default groups: A = Synth 1, B = Synth 2 (MIDI 1 and 2, which play nothing, with them),
// C = dry drums, D = wet drums. A drum track is wet when it sends to the reverb or delay; when
// all four are alike (all dry or all wet), Drum 1-2 go to C and Drum 3-4 to D.
export function tracksGroups(song) {
  const groups = [0, 1, 0, 1, 2, 2, 3, 3];
  const wet = DRUMS.map((t) => Math.max(song.tracks[t]?.reverb ?? 0, song.tracks[t]?.delay ?? 0) > 0);
  if (wet.some(Boolean) && !wet.every(Boolean)) DRUMS.forEach((t, i) => { groups[t] = wet[i] ? 3 : 2; });
  return groups;
}
