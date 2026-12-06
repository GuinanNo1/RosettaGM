// EP2Move: an EP project backup (.ppak, EP-40 / EP-133 / EP-1320) -> Ableton Move Sets (.ablbundle).
// Reads the project with EP2MIDI's reader (ep_gm/js/ep2midi.js) and writes the Set with MIDI2Move's
// core (movegm/js/m2m-core.js, loaded first as a classic script: window.M2M / globalThis.M2M).
//
// The idea (Ian's rule: an editable, understandable Move Set matters more than fidelity):
// - Each EP group (A-D) is one of the Move's four tracks, in the same order.
// - A group of drum pads becomes a drum track: each EP pad's own sample on a Move pad, in the
//   order the EP numbers its pads (1-9, 0, ., ENTER on Move pads 1-12, bottom left first). Pads
//   that have a sample but no notes come across too, so the kit is complete for editing.
// - A group that only plays one pitched pad becomes an instrument track (Melodic Sampler): an
//   EP_GM sound gets the matching MoveGM preset; any other sample plays across the keyboard.
// - A group with no notes leaves its Move track free; free tracks take the busiest pitched pads
//   out of mixed groups as instrument tracks of their own.
// - Pitched pads left in a drum track play from their pad with a pitch bend per note (as
//   MIDI2Move's "pad" parts do); chords get extra pads from the top row.
// - One-shot pads play their whole sample: A-H-D with a 60 s hold (0.1 used the kit's 10 s decay,
//   which faded long samples away; Ian's Move, 6 Dec 2026).
// - EP scenes become Move scenes (8 per Set; more make more Sets). Each clip is its group's pattern
//   at the pattern's own length, so shorter patterns loop as they do on the EP. Scenes longer
//   than 16 bars (the Move's 64-beat clip limit) are split into several Move scenes.
import { readProject, planPads, soundIndex, identify } from '../../ep_gm/js/ep2midi.js';
import { readWav, GROUPS, TICKS_PER_BEAT, TICKS_PER_BAR, PAD_LABEL, PAD_ORDER } from '../../ep_gm/js/epproject.js';

export const VERSION = '0.2';
const M2M = () => globalThis.M2M;
const MAX_CLIP_BARS = 16;          // 64 beats in 4/4
const HIT_LENGTH = TICKS_PER_BEAT / 4;
const UNROLL_SECONDS = 4;          // looped multisample regions are unrolled to this length
const LETTERS = 'ABCD';

const padName = (i) => (/^\d$/.test(PAD_LABEL[i]) ? PAD_LABEL[i] : ` ${PAD_LABEL[i]}`);
const titleCase = (s) => s.replace(/\b[a-z]/g, (c) => c.toUpperCase());
const num3 = (n) => String(n).padStart(3, '0');

export { readProject, soundIndex };

// Highest number of notes sounding at once.
function maxPoly(evs) {
  const ev = [];
  for (const e of evs) { ev.push([e.t, 1]); ev.push([e.t + e.d - 1e-6, -1]); }
  ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let c = 0, m = 0;
  for (const [, s] of ev) { c += s; m = Math.max(m, c); }
  return m;
}

// The scenes the Set needs, in the order the song first plays them (or scene order without song
// mode), each split into windows of at most 16 bars.
function sceneList(proj) {
  const used = (n) => (proj.scenes[n - 1] ?? []).some((p, g) => p && proj.patterns.has(`${GROUPS[g]}${p}`));
  const bars = (n) => Math.max(1, ...(proj.scenes[n - 1] ?? [0, 0, 0, 0]).map((p, g) => (p ? proj.patterns.get(`${GROUPS[g]}${p}`)?.bars ?? 0 : 0)));
  let order = proj.song.filter(used);
  const noSong = !order.length;
  if (noSong) order = proj.scenes.map((_, i) => i + 1).filter(used);
  if (!order.length) order = [1];
  const unique = [...new Set(order)];
  const windows = [];
  for (const n of unique) {
    const b = bars(n), parts = Math.ceil(b / MAX_CLIP_BARS);
    for (let k = 0; k < parts; k++) windows.push({ scene: n, part: k, parts, bar0: k * MAX_CLIP_BARS, bars: Math.min(MAX_CLIP_BARS, b - k * MAX_CLIP_BARS), sceneBars: b });
  }
  return { order, unique, windows, noSong };
}

// opts: { index (soundIndex), fullBackup, gmSounds (EP_GM instruments -> MoveGM presets; default
// true), scenesPerSet (8) }
// Returns the plan the page shows and buildSets uses: { tracks[4], sets, order, warnings }.
export function planMove(proj, opts = {}) {
  const index = opts.index ?? soundIndex();
  const what = (slot) => identify(index, slot, proj.sounds.get(slot)?.name, opts.fullBackup);
  const gmSounds = opts.gmSounds !== false;
  const warnings = [];
  const plan = planPads(proj, { index, fullBackup: opts.fullBackup });
  const played = new Set(plan.map((x) => x.key));

  // Every pad's notes (for polyphony and counts).
  const padCount = new Map(), padPoly = new Map();
  for (const [key, pat] of proj.patterns) {
    const by = new Map();
    for (const e of pat.notes) {
      const k = `${key[0]}${e.pad + 1}`;
      if (!by.has(k)) by.set(k, []);
      by.get(k).push({ t: e.pos, d: e.dur || HIT_LENGTH });
    }
    for (const [k, evs] of by) {
      padCount.set(k, (padCount.get(k) ?? 0) + evs.length);
      padPoly.set(k, Math.max(padPoly.get(k) ?? 1, maxPoly(evs)));
    }
  }

  const pads = plan.map((x) => {
    const p = proj.pads[x.g][x.i];
    const sound = proj.sounds.get(x.slot);
    const w = what(x.slot);
    const gm = !x.drum && x.how === 'ep_gm' && x.program ? x.program : null;
    return {
      key: x.key, pad: x.pad, g: x.g, i: x.i, slot: x.slot, sample: x.sample, mode: p.mode,
      root: p.root, pitch: p.pitch || 0, volume: p.volume, pan: p.pan, release: p.release,
      hit: x.drum != null, gmDrum: w?.hit?.note ?? null, gmProgram: gm,
      useGm: !!(gm && (gmSounds || !sound)), hasSample: !!sound,
      count: padCount.get(x.key) ?? 0, poly: padPoly.get(x.key) ?? 1,
      notes: [...x.notes].sort((a, b) => a - b),
    };
  });
  // Pads with a sample but no notes: one-shot pads on their group's drum track, ready to play.
  const idle = [];
  GROUPS.forEach((g, gi) => PAD_ORDER.forEach((i) => {
    const p = proj.pads[gi][i];
    const key = `${g}${i + 1}`;
    if (!p || played.has(key) || !proj.sounds.has(p.sound)) return;
    idle.push({ key, pad: `${g.toUpperCase()}${padName(i)}`, g: gi, i, slot: p.sound, sample: proj.sounds.get(p.sound).name,
      mode: p.mode, root: p.root, pitch: p.pitch || 0, volume: p.volume, pan: p.pan, release: p.release,
      hit: true, idle: true, hasSample: true, count: 0, poly: 1, notes: [] });
  }));

  // Group -> track.
  const tracks = GROUPS.map((_, gi) => {
    const hits = pads.filter((x) => x.g === gi && x.hit), pitched = pads.filter((x) => x.g === gi && !x.hit);
    if (!hits.length && !pitched.length) return { kind: 'free', group: null, pads: [] };
    if (!hits.length && pitched.length === 1) return { kind: 'instrument', group: gi, pads: pitched };
    return { kind: 'drums', group: gi, pads: [...hits, ...pitched, ...idle.filter((x) => x.g === gi)] };
  });
  // Free tracks take the busiest pitched pads from drum tracks.
  for (;;) {
    const free = tracks.findIndex((t) => t.kind === 'free');
    if (free < 0) break;
    const cands = tracks.flatMap((t) => (t.kind === 'drums' ? t.pads.filter((x) => !x.hit) : []))
      .sort((a, b) => Math.min(b.poly, 8) - Math.min(a.poly, 8) || b.count - a.count);
    if (!cands.length) break;
    const c = cands[0];
    const from = tracks[c.g];
    from.pads = from.pads.filter((x) => x !== c);
    tracks[free] = { kind: 'instrument', group: c.g, pads: [c], moved: true };
    if (!from.pads.some((x) => x.hit) && from.pads.filter((x) => !x.hit).length === 1) { from.kind = 'instrument'; from.pads = from.pads.filter((x) => !x.hit); }
  }

  // Groups with samples but no notes still bring their kit, ready to play.
  tracks.forEach((t, gi) => {
    const kitPads = idle.filter((x) => x.g === gi);
    if (t.kind === 'free' && kitPads.length) Object.assign(t, { kind: 'drums', group: gi, pads: kitPads });
  });
  tracks.forEach((t, ti) => { t.index = ti; });
  // Move pads on drum tracks: EP pads 1-9, 0, ., ENTER on Move pads 36-47; pitched pads with chords
  // take extra voices from 48-51.
  for (const t of tracks) {
    if (t.kind !== 'drums') continue;
    const spare = [48, 49, 50, 51];
    for (const x of t.pads) x.movePads = [36 + PAD_ORDER.indexOf(x.i)];
    for (const x of t.pads.filter((y) => !y.hit && y.poly > 1).sort((a, b) => b.count - a.count)) {
      const extra = Math.min(x.poly, 4) - 1;
      for (let k = 0; k < extra && spare.length; k++) x.movePads.push(spare.shift());
    }
    const thin = t.pads.filter((x) => !x.hit && x.poly > x.movePads.length);
    if (thin.length) warnings.push(`Chords thinned on track ${t.index + 1}: ${thin.map((x) => `${x.pad.replace(/ /g, '')} plays up to ${x.poly} notes at once on ${x.movePads.length} pad${x.movePads.length > 1 ? 's' : ''}`).join(', ')}. Each Move pad plays one note at a time, so the lowest notes of bigger chords are left out.`);
  }
  tracks.forEach((t, ti) => {
    t.index = ti;
    t.name = trackName(t);
    for (const x of t.pads) if (!x.hasSample && !x.useGm && !x.idle) {
      const gmKit = x.hit && x.gmDrum != null;
      warnings.push(`${x.pad} plays ${x.sample}, which isn't in the backup${gmKit ? '; it gets the MoveGM Standard kit sound for that drum instead' : '; its notes are there, so load a sample onto its pad on the Move'}.`);
    }
  });

  const scenes = sceneList(proj);
  if (scenes.noSong && scenes.unique.length > 1) warnings.push('The project has no song mode, so the scenes come across in scene order.');
  if (scenes.windows.some((w) => w.parts > 1)) warnings.push('Scenes longer than 16 bars are split into several Move scenes, because a Move clip holds at most 64 beats.');
  const per = Math.max(1, opts.scenesPerSet ?? 8);
  const sets = [];
  for (let i = 0; i < scenes.windows.length; i += per) sets.push(scenes.windows.slice(i, i + per));
  let automation = 0;
  for (const pat of proj.patterns.values()) automation += pat.other.length;
  if (automation) warnings.push(`${automation} recorded fader or knob movements were left out.`);
  if (proj.fx && proj.fxSends.some((s) => s > 0)) warnings.push('The EP\'s master effect and the groups\' FX amounts were left out; add an effect on the Move if you want one.');
  return { tracks, sets, order: scenes.order, windows: scenes.windows, warnings, tempo: proj.tempo };
}

function soundLabel(x) {
  if (x.useGm) return `${num3(x.gmProgram)} ${GM_NAME(x.gmProgram)}`;
  return titleCase(x.sample.replace(/^ep_gm /i, ''));
}
let GM_NAME = (p) => M2M()?.GM?.[p - 1] ?? `GM ${p}`;
export function setGmNames(names) { GM_NAME = (p) => names.get?.(p) ?? M2M()?.GM?.[p - 1] ?? `GM ${p}`; }

function trackName(t) {
  if (t.kind === 'free') return '';
  const L = LETTERS[t.group];
  if (t.kind === 'instrument') { const x = t.pads[0]; return `${x.pad.replace(/ /g, '')} ${soundLabel(x)}`.slice(0, 40); }
  const melodic = t.pads.filter((x) => !x.hit).map((x) => x.pad.replace(/ /g, ''));
  return `${L} Drums${melodic.length ? ` + ${melodic.join(' ')}` : ''}`.slice(0, 40);
}

// ---------- Samples ----------

// A plain PCM WAV (fmt + data): the EP's TE metadata chunk is left out.
function wavFile({ format = 1, channels, rate, bits, pcm }) {
  const out = new Uint8Array(44 + pcm.length + (pcm.length & 1));
  const dv = new DataView(out.buffer);
  const str = (o, s) => { for (let i = 0; i < 4; i++) out[o + i] = s.charCodeAt(i); };
  str(0, 'RIFF'); dv.setUint32(4, out.length - 8, true); str(8, 'WAVE');
  str(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, format === 3 ? 3 : 1, true); dv.setUint16(22, channels, true);
  dv.setUint32(24, rate, true); dv.setUint32(28, rate * channels * bits / 8, true); dv.setUint16(32, channels * bits / 8, true); dv.setUint16(34, bits, true);
  str(36, 'data'); dv.setUint32(40, pcm.length, true); out.set(pcm, 44);
  return out;
}

// One region of a multisample, with its sustain loop repeated out to a few seconds (Move's
// Melodic Sampler plays one sample with no loop points). Returns { wav, root }.
function regionSample(w, region) {
  const fb = w.channels * w.bits / 8;
  const frames = w.pcm.length / fb;
  const s = Math.max(0, region['sample.start'] ?? 0), e = Math.min(frames, region['sample.end'] ?? frames);
  const ls = region['sound.loopstart'], le = region['sound.loopend'];
  const parts = [w.pcm.subarray(s * fb, e * fb)];
  let len = e - s;
  if (ls != null && le != null && le > ls && ls >= s && le <= e) {
    parts.length = 0; parts.push(w.pcm.subarray(s * fb, le * fb)); len = le - s;
    const loop = w.pcm.subarray(ls * fb, le * fb);
    while (len < UNROLL_SECONDS * w.rate) { parts.push(loop); len += le - ls; }
  }
  const pcm = new Uint8Array(len * fb);
  let o = 0; for (const p of parts) { pcm.set(p, o); o += p.length; }
  if (w.bits === 16 && w.format === 1) {        // short fade at the end so the cut doesn't click
    const dv = new DataView(pcm.buffer), fade = Math.min(len, Math.round(w.rate * 0.05));
    for (let f = 0; f < fade; f++) for (let c = 0; c < w.channels; c++) {
      const at = ((len - fade + f) * w.channels + c) * 2;
      dv.setInt16(at, Math.round(dv.getInt16(at, true) * (1 - f / fade)), true);
    }
  }
  return { wav: wavFile({ ...w, pcm }), root: region['sound.rootnote'] ?? 60 };
}

// The sample a pad plays on the Move: { name, wav, root } or null.
function padSample(proj, x, prefix) {
  const s = proj.sounds.get(x.slot);
  if (!s) return null;
  let w;
  try { w = readWav(s.data); } catch { return null; }
  const clean = (t) => t.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
  const base = clean(`${prefix} ${num3(x.slot)} ${s.name}`);
  const regions = w.tnge?.['sample.mode'] === 'multi' ? w.tnge.regions ?? [] : [];
  if (regions.length) {
    const ns = x.notes.map((n) => n).sort((a, b) => a - b);
    const mid = ns.length ? ns[Math.floor(ns.length / 2)] : x.root;
    const r = regions.find((q) => mid >= q['sample.lokey'] && mid <= q['sample.hikey']) ?? regions[0];
    const { wav, root } = regionSample(w, r);
    return { name: `${base} r${root}.wav`, wav, root, region: true };
  }
  return { name: `${base}.wav`, wav: wavFile(w), root: x.root };
}

// ---------- Set ----------

const levelDb = (v) => Math.max(-60, 100 * Math.log10(Math.max(0.001, Math.min(100, v) / 100)));   // EP volume 0-100 -> dB (inverse of the writers' level curve, as MIDI volume)
const releaseSec = (r) => +(0.1 + (Math.min(255, r) / 255) ** 2 * 5).toFixed(4);                   // guess: EP release 0-255 -> seconds

// lib: { manifest (movegm-manifest.json), loadPreset(rel) } as MIDI2Move's.
// Returns [{ name, zip, warnings, scenes: [names], sampleBytes }], one per Set.
export async function buildSets(proj, plan, lib, opts = {}) {
  const out = [];
  for (let si = 0; si < plan.sets.length; si++) out.push(await buildSet(proj, plan, plan.sets[si], lib, opts, si));
  return out;
}

async function buildSet(proj, plan, windows, lib, opts, si) {
  const m = M2M(), F = m.F, f = (v) => new F(v);
  const man = lib.manifest;
  const warnings = [];
  const samples = {};
  const prefix = (opts.samplePrefix ?? 'EP').slice(0, 24);
  const uri = (name) => m.encName(name);
  const sampleCache = new Map();
  const epSample = (x) => {
    if (!sampleCache.has(x.key)) {
      const s = padSample(proj, x, prefix);
      if (s) samples[`Samples/${s.name}`] = s.wav;
      sampleCache.set(x.key, s);
    }
    return sampleCache.get(x.key);
  };
  const kit = man.kits[0];
  const pbv = (semis) => +(Math.max(-48, Math.min(48, semis)) * (semis >= 0 ? 8191 / 48 : 8192 / 48)).toFixed(4);
  const mkNote = (n, t, d, v, pb) => {
    const o = { noteNumber: n, startTime: f(+t.toFixed(6)), duration: f(+Math.max(1 / 128, d).toFixed(6)), velocity: f(Math.max(1, Math.min(127, v))), offVelocity: f(0) };
    if (pb !== undefined) o.automations = { PitchBend: [{ time: f(0), value: f(pb) }] };
    return o;
  };

  // Notes of one EP pad inside a window of a scene, in ticks from the clip start, and the clip length.
  const clipLen = (t, w) => {
    const pn = proj.scenes[w.scene - 1]?.[t.group];
    const pat = pn && proj.patterns.get(`${GROUPS[t.group]}${pn}`);
    if (!pat) return null;
    const pbars = Math.max(1, pat.bars);
    return w.parts === 1 && pbars <= MAX_CLIP_BARS ? pbars : w.bars;
  };
  const padNotes = (t, w, x, bars) => {
    const pn = proj.scenes[w.scene - 1]?.[t.group];
    const pat = pn && proj.patterns.get(`${GROUPS[t.group]}${pn}`);
    if (!pat) return [];
    const plen = Math.max(1, pat.bars) * TICKS_PER_BAR, t0 = w.bar0 * TICKS_PER_BAR, t1 = t0 + bars * TICKS_PER_BAR;
    const res = [];
    for (let rep = Math.floor(t0 / plen) * plen; rep < t1; rep += plen) for (const e of pat.notes) {
      if (e.pad !== x.i || e.pos >= plen) continue;
      const at = rep + e.pos;
      if (at < t0 || at >= t1 || at >= w.sceneBars * TICKS_PER_BAR) continue;
      res.push({ t: (at - t0) / TICKS_PER_BEAT, d: Math.min(e.dur || HIT_LENGTH, t1 - at) / TICKS_PER_BEAT, n: e.note + x.pitch, v: e.vel });
    }
    return res;
  };

  const tracks = [];
  const colors = [20, 2, 8, 14];
  for (const t of plan.tracks) {
    let device, notesFor;
    if (t.kind === 'drums') {
      const { preset, samples: ks } = await lib.loadPreset(kit.preset);
      device = m.trackDevice(preset, 'kit');
      const rack = device.chains[0].devices[0];
      const template = m.deep(rack.chains[0]);
      for (const c of rack.chains) { c.devices[0].deviceData.sampleUri = null; c.drumZoneSettings.chokeGroup = null; }
      const chainFor = (pad) => {
        let c = rack.chains.find((y) => y.drumZoneSettings.receivingNote === pad);
        if (!c) { c = m.deep(template); c.drumZoneSettings.receivingNote = pad; c.devices[0].deviceData.sampleUri = null; rack.chains.push(c); }
        return c;
      };
      const voices = [];
      for (const x of t.pads) {
        let sampleUri = null, root = 60, T = 0, envGate = false, gmPr = null;
        if (x.useGm) {
          gmPr = man.programs[x.gmProgram - 1];
          const { samples: s } = await lib.loadPreset(gmPr.preset); Object.assign(samples, s);
          sampleUri = uri(gmPr.sample); root = gmPr.render_key; envGate = true;
        } else {
          const s = epSample(x);
          if (s) { sampleUri = uri(s.name); root = s.root; }
          else if (x.hit && x.gmDrum != null) {             // EP_GM drum not in the backup: MoveGM's Standard kit
            const pd = kit.pads.find((q) => q.gm_note === x.gmDrum) ?? kit.pads.find((q) => q.pad === man.fold_to_core?.[x.gmDrum]);
            if (pd) { Object.assign(samples, ks); sampleUri = uri(pd.sample); }
          }
          envGate = !x.hit || x.mode !== 'oneshot';
        }
        let lanes = null;
        if (!x.hit) {
          const all = [];
          for (const w of windows) all.push(...padNotes(t, w, x, w.bars).map((n) => n.n - root));
          const mx = Math.max(0, ...all), mn = Math.min(0, ...all);
          if (mx > 48 || mn < -48) T = Math.max(-48, Math.min(48, Math.round((mx + mn) / 24) * 12));
        }
        for (const pad of x.movePads) {
          const c = chainFor(pad), cell = c.devices[0], q = cell.parameters;
          cell.deviceData.sampleUri = sampleUri;
          q.Volume = f(+Math.max(-60, Math.min(0, (gmPr ? gmPr.volume_db + 2 : -4) + levelDb(x.volume))).toFixed(2));
          q.Pan = f(+(x.pan / 16).toFixed(4));
          q.Voice_Transpose = x.hit ? Math.max(-48, Math.min(48, x.pitch)) : T;
          q.Voice_PlaybackStart = f(0); q.Voice_PlaybackLength = f(1);
          q.Effect_On = false;
          if (envGate) {
            const rel = gmPr ? Math.min(4, Math.max(0.02, gmPr.env.release)) : Math.min(4, releaseSec(x.release));
            Object.assign(q, { Voice_Envelope_Mode: 'A-S-R', Voice_Envelope_Attack: f(0.0001), Voice_Envelope_Hold: f(60), Voice_Envelope_Decay: f(rel), Voice_VelocityToVolume: f(0.6) });
          } else Object.assign(q, { Voice_Envelope_Mode: 'A-H-D', Voice_Envelope_Attack: f(0.0001), Voice_Envelope_Hold: f(60), Voice_Envelope_Decay: f(1), Voice_VelocityToVolume: f(0.6) });
          q.NotePitchBend = true;
          c.drumZoneSettings.chokeGroup = null;
        }
        voices.push({ x, root, T });
      }
      rack.chains.sort((a, b) => a.drumZoneSettings.receivingNote - b.drumZoneSettings.receivingNote);
      notesFor = (w, bars) => {
        const res = [];
        for (const { x, root, T } of voices) {
          if (x.idle) continue;
          const ns = padNotes(t, w, x, bars);
          if (x.hit) { for (const n of ns) res.push(mkNote(x.movePads[0], n.t, n.d, n.v)); continue; }
          const lanes = m.allocateVoices(ns, x.movePads.length);
          lanes.forEach((lane, li) => { for (const n of lane) res.push(mkNote(x.movePads[li], n.t, n.d, n.v, pbv(n.n - root - T))); });
        }
        return res;
      };
    } else if (t.kind === 'instrument') {
      const x = t.pads[0];
      if (x.useGm) {
        const pr = man.programs[x.gmProgram - 1];
        const { preset, samples: s } = await lib.loadPreset(pr.preset); Object.assign(samples, s);
        device = m.trackDevice(preset, 'sampler');
        const q = device.chains[0].devices[0].parameters;
        q.Volume = f(+Math.max(-60, Math.min(6, +q.Volume + levelDb(x.volume))).toFixed(2));
        notesFor = (w, bars) => padNotes(t, w, x, bars).map((n) => mkNote(Math.max(0, Math.min(127, n.n)), n.t, n.d, n.v));
      } else {
        const { preset } = await lib.loadPreset(man.programs[0].preset);
        device = m.trackDevice(preset, 'sampler');
        const dv = device.chains[0].devices[0], q = dv.parameters;
        const s = epSample(x);
        dv.deviceData.sampleUri = s ? uri(s.name) : null;
        const root = s ? s.root : x.root;
        const rel = releaseSec(x.release);
        Object.assign(q, {
          Voice_AmplitudeEnvelope_Attack: f(0.0001), Voice_AmplitudeEnvelope_Decay: f(60), Voice_AmplitudeEnvelope_Sustain: f(1),
          Voice_AmplitudeEnvelope_Release: f(rel), Voice_AmplitudeEnvelope_SustainMode: 'Gate',
          Voice_Transpose: Math.max(-48, Math.min(48, 60 - root)), Voice_Filter_Frequency: f(22000),
          Volume: f(+Math.max(-60, Math.min(0, -4 + levelDb(x.volume))).toFixed(2)),
        });
        notesFor = (w, bars) => padNotes(t, w, x, bars).map((n) => mkNote(Math.max(0, Math.min(127, n.n)), n.t, n.d, n.v));
      }
      device.name = t.name;
    } else {
      const { preset } = await lib.loadPreset(man.programs[0].preset);
      device = m.trackDevice(preset, 'sampler');      // as MIDI2Move's empty tracks: the Piano preset, no clips
      Object.assign(samples, (await lib.loadPreset(man.programs[0].preset)).samples);
      notesFor = () => [];
    }
    if (t.kind === 'drums') device.name = t.name;
    const nSlots = Math.max(8, windows.length);
    const clipSlots = [];
    for (let i = 0; i < nSlots; i++) {
      const w = windows[i];
      let clip = null;
      if (w && t.kind !== 'free') {
        const bars = clipLen(t, w);
        if (bars) {
          const notes = m.cleanNotes(notesFor(w, bars));
          if (notes.length) {
            const len = bars * 4;
            clip = { name: '', color: colors[t.index], isEnabled: true,
              region: { start: f(0), end: f(len), loop: { start: f(0), end: f(len), isEnabled: true } },
              grooveId: 1, notes: notes.sort((a, b) => a.startTime - b.startTime || a.noteNumber - b.noteNumber),
              stepEditorScrollPosition: f(0), envelopes: [] };
          }
        }
      }
      clipSlots.push({ hasStop: true, clip });
    }
    const pan = t.kind === 'instrument' ? t.pads[0].pan / 16 : 0;
    tracks.push({ kind: 'midi', name: t.name, color: colors[t.index], isSelected: t.index === 0, clipSlots,
      isNoteRepeatOn: false, noteRepeatRate: '1/16', noteRepeatArpeggio: { style: 'chordRepeat' }, uiOctaveIndex: 4,
      midiInputMode: 'auto', midiOutputEndpoint: null, devices: [device],
      mixer: { pan: f(+pan.toFixed(4)), 'solo-cue': false, speakerOn: true, volume: f(-3), sends: [] } });
  }
  const sceneName = (w) => `Scene ${w.scene}${w.parts > 1 ? ` bars ${w.bar0 + 1}-${w.bar0 + w.bars}` : ''}`;
  const scenes = [];
  for (let i = 0; i < Math.max(8, windows.length); i++) scenes.push({ name: windows[i] ? sceneName(windows[i]) : '', color: null });
  const set = {
    $schema: 'http://tech.ableton.com/schema/song/1.8.3/song.json', stepEditorResolution: '1/16',
    tempo: f(+(proj.tempo || 120).toFixed(2)), globalGrooveAmount: f(0),
    rootNote: 0, scale: 'Major', melodicLayout: 'chromatic',
    tracks, returnTracks: [], masterTrack: { color: 2, isSelected: false, devices: [], mixer: { pan: f(0), volume: f(0) } },
    scenes, grooves: [{ id: 1, name: 'Swing 16ths', base: '1/16', loop: { start: f(0), end: f(4) },
      events: Array.from({ length: 16 }, (_, i) => ({ time: f(i / 4 + (i % 2 ? 1 / 12 : 0)) })) }],
    metadata: { usedFeatures: ['Drum Sampler Pitch > Env'] },
  };
  const refs = new Set();
  const walk = (o) => { if (o && typeof o === 'object' && !(o instanceof F)) for (const [k, v] of Object.entries(o)) { if (k === 'sampleUri' && typeof v === 'string') refs.add(decodeURIComponent(v)); else walk(v); } };
  walk(set);
  const files = Object.keys(samples).filter((n) => refs.has(n)).sort().map((n) => ({ name: n, data: samples[n] }));
  const missing = [...refs].filter((r) => !samples[r]);
  if (missing.length) warnings.push('Missing samples: ' + missing.join(', '));
  files.push({ name: 'Song.abl', data: new TextEncoder().encode(m.jstr(set)) });
  return { zip: m.writeZip(files), set, warnings, scenes: windows.map(sceneName), sampleBytes: files.reduce((s, x) => s + x.data.length, 0) };
}

// Which Set and Move scene each song position plays: [{ scene, set (0-based), slot (0-based) }].
export function songMap(plan) {
  const at = new Map();
  plan.sets.forEach((ws, si) => ws.forEach((w, k) => { if (w.part === 0) at.set(w.scene, { set: si, slot: k, parts: w.parts }); }));
  return plan.order.map((n) => ({ scene: n, ...at.get(n) }));
}

// Read, plan and build in one go (Node tests and scripts).
export async function convert(buffer, lib, opts = {}) {
  const proj = await readProject(buffer);
  const plan = planMove(proj, opts);
  const sets = await buildSets(proj, plan, lib, opts);
  return { proj, plan, sets };
}
