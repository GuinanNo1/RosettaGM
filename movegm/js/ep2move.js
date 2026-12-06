// EP2Move: an EP project backup (.ppak, EP-40 / EP-133 / EP-1320) -> Ableton Move Sets (.ablbundle).
// Reads the project with EP2MIDI's reader (ep_gm/js/ep2midi.js) and writes the Set with MIDI2Move's
// core (movegm/js/m2m-core.js, loaded first as a classic script: window.M2M / globalThis.M2M).
//
// The idea (Ian's rules: an editable, understandable Move Set matters more than fidelity; the whole
// song in one Set; whole tracks for chords, pads for single-note lines):
// - Pitched pads that play chords (polyphonic, more than 10% of notes overlapping) get Move tracks
//   first (Melodic Sampler: an EP_GM sound gets its MoveGM preset, any other sample plays across
//   the keyboard), then the busiest single-note lines while tracks are free.
// - Hit pads go on drum tracks with their own samples, several groups on one kit when they fit its
//   16 pads. A kit with one group keeps the EP layout (1-9, 0, ., ENTER on Move pads 1-12). Pads with
//   a sample but no notes come too, where there's room.
// - Pitched pads left on a kit play from one pad with a pitch bend per note (as MIDI2Move's pads),
//   top note of a chord only. Advanced (opts.spreadChords): chords over up to 4 pads (Ian: clever,
//   but not the default).
// - One-shot pads play their whole sample (A-H-D, 60 s hold).
// - Scenes: fitScenes puts the song into one Set (8 scenes, 64-beat clips), at half or quarter
//   tempo if it has to; see fitScenes.
import { readProject, planPads, soundIndex, identify } from '../../ep_gm/js/ep2midi.js';
import { readWav, GROUPS, TICKS_PER_BEAT, TICKS_PER_BAR, PAD_LABEL, PAD_ORDER } from '../../ep_gm/js/epproject.js';

export const VERSION = '0.8';
const M2M = () => globalThis.M2M;
const MAX_CLIP_BARS = 16;          // 64 beats in 4/4
const HIT_LENGTH = TICKS_PER_BEAT / 4;
const UNROLL_SECONDS = 4;          // looped multisample regions are unrolled to this length
const LETTERS = 'ABCD';
// EP master effect (epproject.js FX: delay 1, reverb 2, distortion 3, chorus 4, filter 5, compressor 6) -> Move effect.
const FX_KIND = { 1: 'delay', 2: 'reverb', 3: 'saturator', 4: 'chorus', 5: 'autoFilter' };
// 0.4 swapped 0.3's 12.5 s reverb for a 1.8 s hall (Hall Shine) and also cut the levels. Ian (6 Dec):
// the problem was the reverb type, not the amount, so 0.5 keeps the hall and restores 0.3's levels.
const FX_SEND_TRIM = 0, FX_MIX_SCALE = 1;
export const DEFAULT_REVERB = 'Default Reverb';   // Ian, 6 Dec: better than Hall Shine
const FX_NAME = { 1: 'delay', 2: 'reverb', 3: 'distortion', 4: 'chorus', 5: 'filter', 6: 'compressor' };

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

// Notes that start while another note of the same part still sounds.
function overlaps(evs) {
  const s = [...evs].sort((a, b) => a.t - b.t);
  let n = 0, end = -1;
  for (const e of s) { if (e.t < end - 1e-6) n++; end = Math.max(end, e.t + e.d); }
  return n;
}

// The song as sections (EP scenes, in beats) and a play order: song mode, or scene order without it.
function songSections(proj) {
  const used = (n) => (proj.scenes[n - 1] ?? []).some((p, g) => p && proj.patterns.has(`${GROUPS[g]}${p}`));
  const bars = (n) => Math.max(1, ...(proj.scenes[n - 1] ?? [0, 0, 0, 0]).map((p, g) => (p ? proj.patterns.get(`${GROUPS[g]}${p}`)?.bars ?? 0 : 0)));
  let order = proj.song.filter(used);
  const noSong = !order.length;
  if (noSong) order = proj.scenes.map((_, i) => i + 1).filter(used);
  if (!order.length) order = [1];
  const sections = [...new Set(order)].map((id) => ({ id, beats: bars(id) * 4 }));
  return { sections, order, noSong };
}

// Fit the song into Move scenes (same rules as Circuit2Move; shared once M2M.fitScenes exists):
// 1. one Move scene per EP scene, when there are at most maxScenes and none is over maxBeats;
// 2. consecutive song steps packed into Move scenes of at most maxBeats, identical runs reused;
// 3. the same at half tempo (twice the music per 64-beat clip, step editor 1/32), then quarter.
// Returns { slow, groups: [{ parts: [{ id, from, beats }], beats }], playOrder, fits }.
export function fitScenes(sections, order, opts = {}) {
  const maxScenes = opts.maxScenes ?? 8, maxBeats = opts.maxBeats ?? 64, maxSlow = opts.maxSlow ?? 4;
  const len = new Map(sections.map((x) => [x.id, x.beats]));
  const unique = [...new Set(order)];
  if (unique.length <= maxScenes && unique.every((id) => len.get(id) <= maxBeats)) {
    return { slow: 1, groups: unique.map((id) => ({ parts: [{ id, from: 0, beats: len.get(id) }], beats: len.get(id), whole: true })),
      playOrder: order.map((id) => unique.indexOf(id)), fits: true };
  }
  let best = null;
  for (const slow of [1, 2, 4].filter((x) => x <= maxSlow)) {
    const cap = maxBeats * slow;
    const pieces = order.flatMap((id) => { const L = len.get(id), out = []; for (let f = 0; f < L; f += cap) out.push({ id, from: f, beats: Math.min(cap, L - f) }); return out; });
    const runs = [];
    let cur = null;
    for (const p of pieces) {
      if (!cur || cur.beats + p.beats > cap) { cur = { parts: [], beats: 0 }; runs.push(cur); }
      cur.parts.push(p); cur.beats += p.beats;
    }
    const groups = [], keyOf = new Map(), playOrder = [];
    for (const r of runs) {
      const k = r.parts.map((p) => `${p.id}:${p.from}:${p.beats}`).join('|');
      if (!keyOf.has(k)) { keyOf.set(k, groups.length); groups.push(r); }
      playOrder.push(keyOf.get(k));
    }
    const res = { slow, groups, playOrder, fits: groups.length <= maxScenes };
    if (res.fits) return res;
    if (!best || groups.length < best.groups.length) best = res;
  }
  return best;
}

// opts: { index (soundIndex), fullBackup, gmSounds (EP_GM instruments -> MoveGM presets; default
// true), spreadChords, reverb, maxSlow (4: half or quarter tempo allowed; 1 = real tempo), maxBars (16, 8 or 4) }
// Returns the plan the page shows and buildSets uses: { tracks[4], sets, order, warnings }.
export function planMove(proj, opts = {}) {
  const index = opts.index ?? soundIndex();
  const what = (slot) => identify(index, slot, proj.sounds.get(slot)?.name, opts.fullBackup);
  const gmSounds = opts.gmSounds !== false;
  const warnings = [];
  const plan = planPads(proj, { index, fullBackup: opts.fullBackup });
  const played = new Set(plan.map((x) => x.key));

  // Every pad's notes (for polyphony and counts).
  const padCount = new Map(), padPoly = new Map(), padOver = new Map();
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
      padOver.set(k, (padOver.get(k) ?? 0) + overlaps(evs));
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
      overlap: (padOver.get(x.key) ?? 0) / Math.max(1, padCount.get(x.key) ?? 0),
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

  // Tracks (0.3, Ian after the first Move tests): polyphonic parts get whole Move tracks; mono or
  // nearly mono lines go on drum pads (pitch bend per note); chords spread over pads only when the
  // tracks run out. Hit pads of several groups share one kit when they fit on its 16 pads.
  const polyphonic = (x) => x.poly > 1 && x.overlap > 0.1;
  const hitsOf = (gi) => pads.filter((x) => x.g === gi && x.hit);
  const pitched = pads.filter((x) => !x.hit).sort((a, b) => polyphonic(b) - polyphonic(a)
    || (polyphonic(a) ? Math.min(b.poly, 8) - Math.min(a.poly, 8) : 0) || b.count - a.count);
  const voicesOf = (x) => (opts.spreadChords && polyphonic(x) ? Math.min(x.poly, 4) : 1);   // Advanced: chords over several pads
  // Kits needed for these hit groups and pads (first fit, group order, 16 pads per kit).
  const packKits = (onPads) => {
    const units = [];
    GROUPS.forEach((_, gi) => { const h = hitsOf(gi); if (h.length) units.push({ g: gi, size: h.length, hits: h }); });
    for (const x of [...onPads].sort((a, b) => a.g - b.g || PAD_ORDER.indexOf(a.i) - PAD_ORDER.indexOf(b.i))) units.push({ g: x.g, size: voicesOf(x), pad: x });
    const kits = [];
    for (const u of units) {
      let k = kits.find((q) => q.used + u.size <= 16);
      if (!k) { k = { used: 0, units: [] }; kits.push(k); }
      k.used += u.size; k.units.push(u);
    }
    return kits;
  };
  let instruments = [], kits = [];
  for (let n = Math.min(4, pitched.length); n >= 0; n--) {
    const ks = packKits(pitched.slice(n));
    if (n + ks.length <= 4 || n === 0) { instruments = pitched.slice(0, n); kits = ks; break; }
  }
  if (kits.length + instruments.length > 4) warnings.push('Too many parts for the Move\'s four tracks: some pads were left out.');
  kits = kits.slice(0, 4 - Math.min(4, instruments.length));
  // Groups with samples but no notes bring their kit too, while a Move track is free.
  GROUPS.forEach((_, gi) => {
    const kitPads = idle.filter((x) => x.g === gi);
    if (!kitPads.length || hitsOf(gi).length || pads.some((x) => x.g === gi)) return;
    if (kits.length + instruments.length < 4) kits.push({ used: kitPads.length, units: [{ g: gi, size: kitPads.length, hits: kitPads, idleOnly: true }] });
  });
  const tracks = [];
  for (const k of kits) {
    const groups = [...new Set(k.units.filter((u) => u.hits).map((u) => u.g))];
    const t = { kind: 'drums', groups, group: groups[0] ?? k.units[0].g, pads: [] };
    for (const u of k.units) if (u.hits) t.pads.push(...u.hits); else t.pads.push(u.pad);
    // Move pads: one hit group keeps the EP layout (EP pads 1-9, 0, ., ENTER on Move pads 1-12);
    // several groups sit one after another. Pitched pads and their extra voices take the free pads.
    const taken = new Set();
    if (groups.length === 1) for (const x of t.pads.filter((y) => y.hit)) { x.movePads = [36 + PAD_ORDER.indexOf(x.i)]; taken.add(x.movePads[0]); }
    else { let n = 36; for (const x of t.pads.filter((y) => y.hit)) { x.movePads = [n]; taken.add(n++); } }
    const free = () => { for (let n = 36; n <= 51; n++) if (!taken.has(n)) { taken.add(n); return n; } return null; };
    for (const x of t.pads.filter((y) => !y.hit)) {
      x.movePads = [];
      for (let v = 0; v < voicesOf(x); v++) { const n = free(); if (n != null) x.movePads.push(n); }
    }
    // Idle pads of this kit's groups, where there's room.
    for (const gi of groups) for (const x of idle.filter((y) => y.g === gi && !t.pads.includes(y))) {
      const want = groups.length === 1 ? 36 + PAD_ORDER.indexOf(x.i) : null;
      const n = want != null && !taken.has(want) ? want : free();
      if (n == null) break;
      taken.add(n); x.movePads = [n]; t.pads.push(x);
    }
    t.pads = t.pads.filter((x) => x.movePads?.length);
    tracks.push(t);
  }
  for (const x of instruments) tracks.push({ kind: 'instrument', group: x.g, groups: [x.g], pads: [x] });
  // Track order: by EP group, kits before instruments of the same group.
  tracks.sort((a, b) => a.group - b.group || (a.kind === 'drums' ? -1 : 1));
  while (tracks.length < 4) tracks.push({ kind: 'free', group: null, groups: [], pads: [] });
  tracks.forEach((t, ti) => {
    t.index = ti;
    t.name = trackName(t);
    const thin = t.kind === "drums" ? t.pads.filter((x) => !x.hit && x.poly > x.movePads.length && polyphonic(x)) : [];
    if (t.kind === 'drums' && thin.length) warnings.push(opts.spreadChords
      ? `Chords thinned on track ${ti + 1}: ${thin.map((x) => `${x.pad.replace(/ /g, '')} plays up to ${x.poly} notes at once on ${x.movePads.length} pad${x.movePads.length > 1 ? 's' : ''}`).join(', ')}. All four Move tracks are taken, and each pad plays one note at a time, so the lowest notes of bigger chords are left out.`
      : `All four Move tracks are taken, so ${thin.map((x) => x.pad.replace(/ /g, '')).join(', ')} play${thin.length > 1 ? '' : 's'} chords from a single pad on track ${ti + 1}: only the top note of each chord sounds. Advanced options can spread chords over several pads instead.`);
    for (const x of t.pads) if (!x.hasSample && !x.useGm && !x.idle) {
      const gmKit = x.hit && x.gmDrum != null;
      warnings.push(`${x.pad} plays ${x.sample}, which isn't in the backup${gmKit ? '; it gets the MoveGM Standard kit sound for that drum instead' : '; its notes are there, so load a sample onto its pad on the Move'}.`);
    }
  });
  const nearMono = tracks.flatMap((t) => (t.kind === 'drums' ? t.pads.filter((x) => !x.hit && x.poly > 1 && !polyphonic(x)) : []));
  if (nearMono.length) warnings.push(`${nearMono.map((x) => x.pad.replace(/ /g, '')).join(', ')} ${nearMono.length > 1 ? 'are' : 'is'} nearly monophonic, so ${nearMono.length > 1 ? 'they play' : 'it plays'} from one pad; the few overlapping notes are shortened.`);

  const { sections, order, noSong } = songSections(proj);
  // Advanced (Ian, 6 Dec: "less dense versions"): opts.maxSlow 1 keeps the real tempo, 2 allows half;
  // opts.maxBars 8 or 4 makes shorter clips. Either can need several Sets when the song won't fit.
  const fit = (opts.fit ?? fitScenes)(sections, order, { maxScenes: 8, maxBeats: 4 * Math.min(16, opts.maxBars ?? 16), maxSlow: opts.maxSlow ?? 4 });
  if (noSong && sections.length > 1) warnings.push('The project has no song mode, so the scenes come across in scene order.');
  if (fit.slow > 1) warnings.push(`To fit the song into one Set, it plays at ${fit.slow === 2 ? 'half' : 'a quarter of'} the tempo with every note ${fit.slow} times closer together, so it sounds the same. The step editor shows ${fit.slow === 2 ? '1/32' : '1/64'} steps, and the Move's tempo reads ${+(proj.tempo / fit.slow).toFixed(2)} BPM.`);
  const windows = fit.groups.map((g, k) => ({ ...g, index: k, name: groupName(g, new Map(sections.map((x) => [x.id, x.beats]))) }));
  const sets = [];
  if (fit.fits) sets.push(windows);
  else {
    const how = (opts.maxSlow ?? 4) === 1 ? 'At its real tempo' : (opts.maxSlow ?? 4) === 2 ? 'Even at half the tempo' : 'Even at a quarter of the tempo';
    const bars = (opts.maxBars ?? 16) < 16 ? ` with clips of up to ${opts.maxBars} bars` : '';
    warnings.push(`${how}${bars}, the song needs ${windows.length} Move scenes, more than the 8 a Set holds, so it comes as ${Math.ceil(windows.length / 8)} Sets. The Move can't chain Sets, so you'll switch Sets by hand.`);
    for (let i = 0; i < windows.length; i += 8) sets.push(windows.slice(i, i + 8));
  }
  let automation = 0;
  for (const pat of proj.patterns.values()) automation += pat.other.length;
  if (automation) warnings.push(`${automation} recorded fader or knob movements were left out.`);
  if (proj.fx && proj.fxSends.some((s) => s > 0)) {
    warnings.push(FX_KIND[proj.fx]
      ? `The EP's ${FX_NAME[proj.fx]} is on each drum kit as its send effect (each pad sends its group's FX amount) and on each instrument track as an insert mixed in by the group's FX amount. ${proj.fx === 2 ? `It's a Move reverb preset (Default Reverb unless you pick another under Advanced options), not the EP's knob settings.` : `Its settings are a standard Move ${FX_NAME[proj.fx]}, not the EP's knob settings.`}`
      : `The EP's ${FX_NAME[proj.fx] ?? 'master effect'} has no Move equivalent here, so the FX amounts were left out.`);
  }
  return { tracks, sets, order, playOrder: fit.playOrder, slow: fit.slow, windows, warnings, tempo: proj.tempo };
}

// A Move scene's name from the EP scenes it plays: "Scene 3", "Scenes 1+2", "Scene 10 bars 17-32".
function groupName(g, len) {
  const bits = g.parts.map((p) => (p.from > 0 || p.beats < len.get(p.id) ? `${p.id} bars ${p.from / 4 + 1}-${Math.ceil((p.from + p.beats) / 4)}` : `${p.id}`));
  return `${g.parts.length > 1 ? 'Scenes' : 'Scene'} ${bits.join('+')}`.slice(0, 40);
}

function soundLabel(x) {
  if (x.useGm) return `${num3(x.gmProgram)} ${GM_NAME(x.gmProgram)}`;
  return titleCase(x.sample.replace(/^ep_gm /i, ''));
}
let GM_NAME = (p) => M2M()?.GM?.[p - 1] ?? `GM ${p}`;
export function setGmNames(names) { GM_NAME = (p) => names.get?.(p) ?? M2M()?.GM?.[p - 1] ?? `GM ${p}`; }

function trackName(t) {
  if (t.kind === 'free') return '';
  if (t.kind === 'instrument') { const x = t.pads[0]; return `${x.pad.replace(/ /g, '')} ${soundLabel(x)}`.slice(0, 40); }
  const melodic = t.pads.filter((x) => !x.hit).map((x) => x.pad.replace(/ /g, ''));
  const hitGroups = [...new Set(t.pads.filter((x) => x.hit).map((x) => LETTERS[x.g]))];
  if (!hitGroups.length) return `Pads ${melodic.join(' ')}`.slice(0, 40);
  return `${hitGroups.join('+')} Drums${melodic.length ? ` + ${melodic.join(' ')}` : ''}`.slice(0, 40);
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

  // A Move scene (window) plays parts of EP scenes back to back: { parts: [{ id, from, beats }], beats }
  // in original beats; slow > 1 squeezes them into a slower Move tempo.
  const slow = plan.slow || 1;
  const patOf = (g, scene) => { const pn = proj.scenes[scene - 1]?.[g]; return pn ? proj.patterns.get(`${GROUPS[g]}${pn}`) : null; };
  const sceneBeats = (scene) => Math.max(1, ...[0, 1, 2, 3].map((g) => patOf(g, scene)?.bars ?? 0)) * 4;
  // Clip length in Move beats: a whole EP scene keeps its patterns' own length when they agree, so it
  // loops as on the EP; anything else covers the window. null: nothing to play.
  const clipLen = (t, w) => {
    const groups = [...new Set(t.pads.filter((x) => !x.idle).map((x) => x.g))];
    const pats = w.parts.flatMap((p) => groups.map((g) => patOf(g, p.id))).filter(Boolean);
    if (!pats.length) return null;
    if (w.whole) {
      const bars = new Set(pats.map((q) => Math.max(1, q.bars)));
      if (bars.size === 1 && [...bars][0] * 4 <= w.beats) return [...bars][0] * 4;
    }
    return w.beats / slow;
  };
  // One EP pad's notes in a window, in Move beats from the clip start.
  const padNotes = (x, w) => {
    const res = [];
    let at = 0;
    for (const p of w.parts) {
      const pat = patOf(x.g, p.id), L = sceneBeats(p.id), end = p.from + p.beats;
      if (pat) {
        const plen = Math.max(1, pat.bars) * 4;
        for (let rep = Math.floor(p.from / plen) * plen; rep < end; rep += plen) for (const e of pat.notes) {
          if (e.pad !== x.i || e.pos >= plen * TICKS_PER_BEAT) continue;
          const tt = rep + e.pos / TICKS_PER_BEAT;
          if (tt < p.from - 1e-9 || tt >= end - 1e-9 || tt >= L - 1e-9) continue;
          const d = Math.min((e.dur || HIT_LENGTH) / TICKS_PER_BEAT, end - tt);
          res.push({ t: (at + tt - p.from) / slow, d: d / slow, n: e.note + x.pitch, v: e.vel });
        }
      }
      at += p.beats;
    }
    return res;
  };

  // FX (Ian, 6 Dec: a kit has one send effect with an amount per pad, plus one effect on the whole
  // kit; a Sampler track has two insert effects with their own mix). The EP's master effect goes on
  // each kit's return chain, every pad sending its group's FX amount, and as an insert on each
  // instrument track with the group's FX amount as its mix. The EP fader is a square-root amount
  // (MIDI2EP: amount = sqrt(reverb / 127)), so the level is amount squared: a send of 40 log10(a) dB,
  // a mix of a^2. Templates: movegm/data/move-fx-templates.json (lib.fx).
  // Reverb preset (Ian, 6 Dec: the type matters more than the amount, and is a matter of taste):
  // opts.reverb names one of lib.fx.reverbPresets (Advanced; default Default Reverb) or 'none'.
  const reverbName = opts.reverb || DEFAULT_REVERB;
  let fxKind = lib.fx ? FX_KIND[proj.fx] : null;
  if (fxKind === 'reverb' && reverbName === 'none') fxKind = null;
  const fxTemplate = fxKind === 'reverb' ? lib.fx.reverbPresets?.[reverbName] || lib.fx.fx.reverb : lib.fx?.fx[fxKind];
  const sendOf = (g) => Math.max(0, Math.min(1, proj.fxSends?.[g] ?? 0));
  const fxDevice = (mix) => {
    const d = m.deep(fxTemplate);
    d.parameters[fxKind === 'reverb' ? 'MixDirect' : 'DryWet'] = f(+mix.toFixed(4));
    return d;
  };
  const sendDb = (a) => (a > 0 ? +Math.max(-70, 40 * Math.log10(a) + FX_SEND_TRIM).toFixed(2) : -70);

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
          for (const w of windows) all.push(...padNotes(x, w).map((n) => n.n - root));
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
      if (fxKind && t.pads.some((x) => sendOf(x.g) > 0)) {
        const groupOfPad = new Map(t.pads.flatMap((x) => x.movePads.map((n) => [n, x.g])));
        rack.returnChains = [{ ...m.deep(lib.fx.returnChain), devices: [fxDevice(1)] }];
        for (const c of rack.chains) {
          const g = groupOfPad.get(c.drumZoneSettings.receivingNote);
          c.mixer.sends = [{ isEnabled: true, amount: f(g == null ? -70 : sendDb(sendOf(g))) }];
        }
      }
      notesFor = (w, beats) => {
        const res = [];
        for (const { x, root, T } of voices) {
          if (x.idle) continue;
          const ns = padNotes(x, w).filter((n) => n.t < beats - 1e-9);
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
        notesFor = (w, beats) => padNotes(x, w).filter((n) => n.t < beats - 1e-9).map((n) => mkNote(Math.max(0, Math.min(127, n.n)), n.t, n.d, n.v));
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
        notesFor = (w, beats) => padNotes(x, w).filter((n) => n.t < beats - 1e-9).map((n) => mkNote(Math.max(0, Math.min(127, n.n)), n.t, n.d, n.v));
      }
      device.name = t.name;
      if (fxKind && sendOf(x.g) > 0) device.chains[0].devices.push(fxDevice(sendOf(x.g) ** 2 * FX_MIX_SCALE));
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
        const beats = clipLen(t, w);
        if (beats) {
          const notes = m.cleanNotes(notesFor(w, beats).map((n) => { if (+n.startTime + +n.duration > beats) n.duration = new F(Math.max(0.001, Math.floor((beats - n.startTime) * 1e6) / 1e6)); return n; }));
          if (notes.length) {
            const len = beats;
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
  const sceneName = (w) => w.name;
  const scenes = [];
  for (let i = 0; i < Math.max(8, windows.length); i++) scenes.push({ name: windows[i] ? sceneName(windows[i]) : '', color: null });
  const set = {
    $schema: 'http://tech.ableton.com/schema/song/1.8.3/song.json', stepEditorResolution: slow === 4 ? '1/64' : slow === 2 ? '1/32' : '1/16',
    tempo: f(+((proj.tempo || 120) / slow).toFixed(2)), globalGrooveAmount: f(0),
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

// The song as Move scenes to launch: [{ set, slot (0-based), name, times }], repeats of the same
// scene in a row counted as times.
export function songMap(plan) {
  const one = plan.sets.length === 1;
  const out = [];
  for (const gi of plan.playOrder) {
    const last = out[out.length - 1];
    if (last && last.index === gi) { last.times++; continue; }
    out.push({ index: gi, set: one ? 0 : Math.floor(gi / 8), slot: one ? gi : gi % 8, name: plan.windows[gi].name, times: 1 });
  }
  return out;
}

// Read, plan and build in one go (Node tests and scripts).
export async function convert(buffer, lib, opts = {}) {
  const proj = await readProject(buffer);
  const plan = planMove(proj, opts);
  const sets = await buildSets(proj, plan, lib, opts);
  return { proj, plan, sets };
}
