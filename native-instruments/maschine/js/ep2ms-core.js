// EP2Maschine core: a Teenage Engineering EP project backup (.ppak: EP-40, EP-133, EP-1320) -> a Maschine 3
// project (.mxprj) for the Maschine+.
// Runs in browsers and Node. Reads the project with EP2MIDI's reader (teenage-engineering/ep/js/ep2midi.js readProject,
// planPads, identify) and writes it with the Circuit2Maschine template writer (Template 4 through
// m2ms-core.js fillProject: 8 groups x 16 patterns x 16 scenes, values rewritten in place, nothing added).
//
// Layout 0.1 (docs/ep2maschine-design.md). Ian's rule: an editable project matters more than fidelity.
// - Each EP group's hit pads (one-shot pads, and key-mode pads that only play their root) share one
//   Maschine group: pad 1's Sampler with one zone per EP pad, keyed on GM drum notes (kick 36, snare 38...).
// - Each pitched pad (key, legato, loop) gets a Maschine group of its own, playing the EP's own note numbers:
//   its sample at the pad's root (a multisample's regions become zones, sustain loops kept), or the MaschineGM
//   sound for an EP_GM instrument. EP_GM drum sounds play the MaschineGM kit's sample for their GM note.
// - More than 8 parts: the quietest parts of the EP group with the most parts share a group (each pad gets its
//   own range of keys) until 8 are left.
// - EP pattern n of a group -> Maschine pattern n of each group made from it (same numbers, patterns 1-16);
//   EP scene n -> Maschine Scene n. A pattern holds the EP pattern's bars and loops on its own, as on the EP.
// - The EP's master reverb or delay: each group's FX amount sets its Aux 1 (Plate Reverb) or Aux 2 (Beat Delay).
import { readProject, planPads, identify, soundIndex } from '../../../teenage-engineering/ep/js/ep2midi.js';
import { readWav, GROUPS as EPG, PAD_LABEL, TICKS_PER_BEAT, TICKS_PER_BAR, FX } from '../../../teenage-engineering/ep/js/epproject.js';
import { fillProject, PPQ, FOLD } from './m2ms-core.js?v=20261218lv';

export { readProject, soundIndex };
export const VERSION = '0.2.1';
// Levels on the Maschine's fader law (Aux and volume floats): 0.75 = 0 dB, 0.75 x amplitude^(1/3.5)
export const auxLevel = (amp) => (amp > 0 ? 0.75 * Math.pow(amp, 1 / 3.5) : 0);
const AUX_BOOST = 2;                             // EP FX amount -> send amplitude (0.1.2, Ian: at least 50% more reverb)
// Each group's sound volume: -6 dB, so 8 full-scale EP parts don't clip the Maschine's output (Ian: 0.1.1 too loud).
// Written only where the template's plan knows the volume row (Move2Maschine 0.1.1's add_c2m_levels.py).
export const GROUP_VOLUME = auxLevel(10 ** (-7 / 20));      // -7 dB (0.1.2 had -6; Ian: still about 10% too high)
// Template 4's send effects ship at Mix 50%, so every send also brought dry signal back and the effect stayed faint.
// Ian's save with both Mix knobs at 100% ("E2M VOODOO PEOPLE FX100", 9 Dec) showed where they are: the float row 13
// rows after the Plate Reverb's plug-in row and 35 rows after the Beat Delay's. Template offsets of those floats
// (each written twice, as the Aux floats); set in our own copy of the template, so other converters are unchanged.
export const FX_MIX = [497024, 502660];
export const GROUPS = 'ABCDEFGH';
const ZONES = 16;
const SCALE = PPQ / TICKS_PER_BEAT;              // EP 96 ticks a beat -> Maschine 960
const HIT = PPQ / 4;                             // a note with no length: a sixteenth
// EP_GM drum kits (teenage-engineering/ep/data/epgm-drums.json names) -> MaschineGM kits (data/mgm-kits.json keys, GS kit numbers)
export const KIT_OF = { Std: '1', Room: '9', Power: '17', Elec: '25', '808': '26', Jazz: '33', Brush: '41', Orch: '49' };
const pad3 = (n) => String(n).padStart(3, '0');
const L = (g) => EPG[g].toUpperCase();
export const padName = (g, i) => `${L(g)}${/^\d$/.test(PAD_LABEL[i]) ? '' : ' '}${PAD_LABEL[i]}`;
export const safeName = (s) => String(s || '').normalize('NFKD').replace(/[^\x20-\x7e]/g, '').replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim();

// ---------- Samples ----------

// A plain PCM WAV (fmt + data); the EP's TE metadata chunk is left out.
export function wavFile({ format = 1, channels, rate, bits, pcm }) {
  const out = new Uint8Array(44 + pcm.length + (pcm.length & 1));
  const dv = new DataView(out.buffer);
  const str = (o, s) => { for (let i = 0; i < 4; i++) out[o + i] = s.charCodeAt(i); };
  str(0, 'RIFF'); dv.setUint32(4, out.length - 8, true); str(8, 'WAVE');
  str(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, format === 3 ? 3 : 1, true); dv.setUint16(22, channels, true);
  dv.setUint32(24, rate, true); dv.setUint32(28, rate * channels * bits / 8, true); dv.setUint16(32, channels * bits / 8, true); dv.setUint16(34, bits, true);
  str(36, 'data'); dv.setUint32(40, pcm.length, true); out.set(pcm, 44);
  return out;
}

// An EP sound as Maschine zones: [{ file, data, frames, root, lo, hi, loop }]. A multisample (EP_GM's
// format, TE's "multi" mode) is cut into one WAV per region, each region's sustain loop kept; a single
// sample is one zone, looped if the sound has a loop or the pad is in loop mode.
const cache = new WeakMap();
export function soundZones(snd, loopMode = false) {
  let c = cache.get(snd);
  if (!c) { c = new Map(); cache.set(snd, c); }
  if (c.has(loopMode)) return c.get(loopMode);
  let w = null;
  try { w = readWav(snd.data); } catch { /* not a PCM WAV */ }
  let out = null;
  if (w) {
    const fb = w.channels * w.bits / 8;
    const frames = Math.floor(w.pcm.length / fb);
    const base = `${pad3(snd.slot)} ${safeName(snd.name) || 'Sample'}`;
    const regions = w.tnge?.['sample.mode'] === 'multi' ? (w.tnge.regions ?? []) : [];
    if (regions.length) {
      out = regions.map((r) => {
        const s = Math.max(0, r['sample.start'] ?? 0), e = Math.min(frames, r['sample.end'] ?? frames);
        const ls = r['sound.loopstart'], le = r['sound.loopend'];
        const root = r['sound.rootnote'] ?? 60;
        return {
          file: `${base} ${pad3(root)}.wav`, data: wavFile({ ...w, pcm: w.pcm.subarray(s * fb, e * fb) }), frames: Math.max(2, e - s), root,
          lo: r['sample.lokey'] ?? 0, hi: r['sample.hikey'] ?? 127,
          loop: ls != null && le != null && ls >= s && le > ls && le <= e ? [ls - s, le - s] : null,
        };
      }).filter((z) => z.frames > 2).sort((a, b) => a.lo - b.lo);
    } else {
      const ls = w.tnge?.['sound.loopstart'], le = w.tnge?.['sound.loopend'];
      const loop = ls >= 0 && le > ls && le <= frames ? [ls, le] : loopMode ? [0, Math.max(1, frames - 1)] : null;
      out = [{ file: `${base}.wav`, data: wavFile(w), frames: Math.max(2, frames), root: w.tnge?.['sound.rootnote'] ?? 60, lo: 0, hi: 127, loop }];
    }
  }
  c.set(loopMode, out);
  return out;
}

// Spread zones over the whole keyboard (0-127, in order, no gaps) and make exactly 16 of them by
// splitting the widest. Each zone: { lo, hi, ... } sorted by lo.
function spread(zones) {
  zones = zones.slice(0, ZONES).map((z) => ({ ...z }));
  zones.forEach((z, i) => {
    z.lo = i === 0 ? 0 : zones[i - 1].hi + 1;
    z.hi = i === zones.length - 1 ? 127 : Math.max(z.lo, Math.min(127 - (zones.length - 1 - i), zones[i + 1].lo - 1));
  });
  while (zones.length < ZONES) {
    let k = -1;
    zones.forEach((z, i) => { if (z.hi > z.lo && (k < 0 || z.hi - z.lo > zones[k].hi - zones[k].lo)) k = i; });
    if (k < 0) break;
    const z = zones[k], mid = z.lo + Math.floor((z.hi - z.lo + 1) / 2);
    zones.splice(k, 1, { ...z, hi: mid - 1 }, { ...z, lo: mid });
  }
  return zones;
}

// Keep at most 16 regions, evenly by key.
const pick16 = (zs) => (zs.length <= ZONES ? zs : Array.from({ length: ZONES }, (_, k) => zs[Math.floor(k * zs.length / ZONES)]));

// ---------- 1. Read and plan ----------
// opts: { index (soundIndex), fullBackup, gmSounds (default true: EP_GM sounds play MaschineGM's), zones
// (data/mgm-zones.json merged with mgm-kits.json as k<n>, m2ms-core withKits), map (pad key -> { drum } or
// { program }, as EP2MIDI's page), progs: { unit id -> GM program } (MaschineGM sound for an EP_GM part) }
export function analyse(proj, opts = {}) {
  const index = opts.index ?? soundIndex();
  const pads = planPads(proj, { index, fullBackup: opts.fullBackup });
  const map = opts.map ?? {};
  for (const x of pads) {
    const m = map[x.key];
    if (m?.drum != null) { x.drum = m.drum; x.program = null; }
    else if (m && 'program' in m) { x.drum = null; x.program = m.program; }
    x.w = identify(index, x.slot, proj.sounds.get(x.slot)?.name, opts.fullBackup);
    x.p = proj.pads[x.g][x.i];
    x.count = 0;
  }
  // note counts per pad, over the scenes played
  const order = sceneOrder(proj);
  const byKey = new Map(pads.map((x) => [x.key, x]));
  for (const n of keptScenes(order, opts.maxScenes ?? 16)) (proj.scenes[n - 1] ?? []).forEach((pn, g) => {
    const pat = pn && proj.patterns.get(`${EPG[g]}${pn}`);
    if (pat) for (const e of pat.notes) { const x = byKey.get(`${EPG[g]}${e.pad + 1}`); if (x) x.count++; }
  });
  // parts: one per EP group's hit pads, one per pitched pad
  let units = [];
  const quiet = pads.filter((x) => !x.count);
  EPG.forEach((_, g) => {
    const hits = pads.filter((x) => x.g === g && x.drum != null && x.count);
    if (hits.length) units.push({ g, kind: 'kit', pads: hits });
    for (const x of pads.filter((y) => y.g === g && y.drum == null && y.count)) units.push({ g, kind: 'inst', pads: [x] });
  });
  const warnings = [];
  if (quiet.length) warnings.push(`Pad${quiet.length > 1 ? 's' : ''} ${quiet.map((x) => padName(x.g, x.i)).join(', ')} only play${quiet.length > 1 ? '' : 's'} in scenes the song doesn't use, so ${quiet.length > 1 ? 'they are' : 'it is'} left out.`);
  const notes = (u) => u.pads.reduce((n, x) => n + x.count, 0);
  if (units.length > GROUPS.length) {
    const before = units.length;
    while (units.length > GROUPS.length) {
      // the EP group with the most parts; its two quietest parts share a group
      const per = EPG.map((_, g) => units.filter((u) => u.g === g));
      const most = per.reduce((a, b) => (b.length > a.length ? b : a));
      const [a, b] = most.slice().sort((x, y) => notes(x) - notes(y));
      const kit = a.kind === 'kit' ? a : b.kind === 'kit' ? b : null;
      const first = kit ?? a, second = first === a ? b : a;
      const merged = { g: a.g, kind: 'mixed', pads: [...first.pads, ...second.pads] };
      units = units.filter((u) => u !== a && u !== b);
      units.push(merged);
    }
    warnings.push(`${before} parts for 8 groups: some quieter parts share a group, each pad on its own range of keys.`);
  }
  units.sort((a, b) => a.g - b.g || (a.kind === 'inst') - (b.kind === 'inst') || a.pads[0].i - b.pads[0].i);
  units.forEach((u) => {
    u.id = u.pads.map((x) => x.key).join('+');
    u.notes = notes(u);
  });
  return { proj, pads, units, order, warnings, opts, index };
}

// The scene numbers (1-based) the song plays: song mode, else every scene with patterns.
export function sceneOrder(proj) {
  const used = proj.scenes.map((_, i) => i + 1).filter((n) => (proj.scenes[n - 1] ?? []).some((p, g) => p && proj.patterns.has(`${EPG[g]}${p}`)));
  const order = proj.song.length ? proj.song.filter((n) => n >= 1 && n <= proj.scenes.length) : used;
  return order.length ? order : [1];
}
// The scenes that fit the template: all if every played scene number is 1-16, else the first 16 to play.
export function keptScenes(order, max = 16) {
  const played = [...new Set(order)];
  return played.every((n) => n <= max) ? played : played.slice(0, max);
}
export const sceneBars = (proj, n) => Math.max(1, ...(proj.scenes[n - 1] ?? [0, 0, 0, 0]).map((p, g) => (p ? proj.patterns.get(`${EPG[g]}${p}`)?.bars ?? 0 : 0)));

// ---------- 2. Groups: sounds and keys ----------
// A MaschineGM sound's zones: zones[key] = { name, zones: [{ lo, hi, root, file, frames, loop }] }.
const gmZones = (snd) => snd.zones.map((z) => ({ ...z, path: `Sounds/${snd.name} Samples/${z.file}` }));

// Where a pad's sound comes from: { kind: 'gm', key } (a MaschineGM sound or kit) or { kind: 'ep', zones } or null.
function source(an, x, gmOk) {
  const { proj, opts } = an;
  const snd = proj.sounds.get(x.slot);
  const zones = opts.zones ?? {};
  const kitKey = x.w?.hit ? 'k' + (KIT_OF[x.w.hit.kit] ?? '1') : null;
  if (gmOk || !snd) {
    if (x.drum != null && kitKey && zones[kitKey]) return { kind: 'kit', key: kitKey };
    if (x.drum == null && x.w?.program && zones[String(x.w.program)]) return { kind: 'gm', key: String(x.w.program) };
  }
  if (snd) {
    const zs = soundZones(snd, x.mode === 'loop');
    if (zs?.length) return { kind: 'ep', zones: zs };
  }
  // not in the backup (a built-in sound, or one already on the EP): the MaschineGM sound for its GM pick
  if (x.drum != null && zones[kitKey ?? 'k1']) return { kind: 'kit', key: kitKey ?? 'k1', stand: !kitKey };
  if (x.drum == null && x.program && zones[String(x.program)]) return { kind: 'gm', key: String(x.program), stand: !x.w?.program };
  return null;
}

// opts.name: the project name (sample paths are Projects/<name> Samples/...).
export function arrange(an, opts = {}) {
  const { proj } = an;
  const name = safeName(opts.name ?? an.opts.name) || 'EP2Maschine';
  const zonesDb = an.opts.zones ?? {};
  const gmOk = an.opts.gmSounds !== false;
  const warnings = [...an.warnings];
  const files = new Map();                       // file name -> bytes (Projects/<name> Samples/)
  const epPath = (z) => { files.set(z.file, z.data); return `Projects/${name} Samples/${z.file}`; };
  const groups = an.units.map((u) => {
    const label = u.kind === 'kit' ? `${L(u.g)} drums` : u.pads.map((x) => padName(x.g, x.i)).join(' + ');
    const level = Math.max(1, ...u.pads.map((x) => x.p.volume));
    const gain = new Map(u.pads.map((x) => [x.key, Math.min(1, x.p.volume / level)]));
    // a single pitched pad: the whole keyboard, the EP's own note numbers
    if (u.kind === 'inst') {
      const x = u.pads[0];
      const prog = an.opts.progs?.[u.id];
      const src = prog && zonesDb[String(prog)] ? { kind: 'gm', key: String(prog) } : source(an, x, gmOk);
      if (!src) { warnings.push(`${padName(x.g, x.i)}: its sound (${x.sample}) isn't in the backup, so it's left out.`); return null; }
      if (src.stand) warnings.push(`${padName(x.g, x.i)}: its sound (${x.sample}) isn't in the backup; it plays MaschineGM's ${zonesDb[src.key].name} instead.`);
      const shift = x.p.pitch || 0;
      let zones, sound, gm = null;
      if (src.kind === 'gm') {
        const snd = zonesDb[src.key];
        zones = gmZones(snd).map((z) => ({ ...z, root: z.root - shift, pv: { program: Number(src.key), t: shift } }));
        sound = snd.name; gm = Number(src.key);
      } else {
        // the pad's root: a single sample plays at the pad's root note; a multisample keeps its regions' roots
        const single = src.zones.length === 1;
        zones = spread(pick16(src.zones).map((z) => ({ ...z, path: epPath(z), root: (single ? x.p.root ?? 60 : z.root) - shift })));
        sound = `${padName(x.g, x.i)} ${x.sample}`;
      }
      const keyOf = (e) => e.note;
      return { unit: u, label, sound: sound.slice(0, 40), zones, gm, type: 2, keyOf, gain, how: src.kind };
    }
    // hit pads (and pitched pads sharing the group): one key or one range of keys per pad
    const blocks = [];
    const taken = new Set();
    for (const x of u.pads.filter((y) => y.drum != null)) {
      let k = Math.max(0, Math.min(127, x.drum));
      while (taken.has(k) && k < 127) k++;
      while (taken.has(k) && k > 0) k--;
      taken.add(k);
      blocks.push({ x, lo: k, hi: k, base: k, note: null });
    }
    // pitched pads in a shared group: each on a free range of keys as wide as its notes, at its own
    // notes when they are free, else the free range nearest them; no room: its root key only
    const isFree = (lo, hi) => lo >= 0 && hi <= 127 && blocks.every((b) => hi < b.lo || lo > b.hi);
    const pitched = u.pads.filter((y) => y.drum == null).sort((p, q) => (Math.max(...q.notes) - Math.min(...q.notes)) - (Math.max(...p.notes) - Math.min(...p.notes)));
    for (const x of pitched) {
      const ns = [...x.notes];
      const lo = Math.min(...ns), hi = Math.max(...ns), w = hi - lo;
      let at = null;
      for (let d = 0; d <= 127 && at == null; d++) for (const s of [lo + d, lo - d]) if (at == null && isFree(s, s + w)) at = s;
      if (at == null) {
        warnings.push(`${padName(x.g, x.i)}: no room on the keyboard for its notes beside the group's other pads; it plays one key only.`);
        for (let k = 0; k <= 127 && at == null; k++) if (isFree(k, k)) at = k;
        if (at == null) { warnings.push(`${padName(x.g, x.i)}: no free key left; it's left out.`); continue; }
        blocks.push({ x, lo: at, hi: at, base: at - (x.p.root ?? 60), note: [x.p.root ?? 60, x.p.root ?? 60] });
        continue;
      }
      blocks.push({ x, lo: at, hi: at + w, base: at - lo, note: [lo, hi] });
    }
    blocks.sort((a, b) => a.lo - b.lo);
    const zones = [];
    let anyEp = false, anyGm = false, kitName = null;
    for (const b of blocks) {
      const src = source(an, b.x, gmOk);
      if (!src) { warnings.push(`${padName(b.x.g, b.x.i)}: its sound (${b.x.sample}) isn't in the backup, so it's left out.`); b.skip = true; continue; }
      if (src.stand) warnings.push(`${padName(b.x.g, b.x.i)}: its sound (${b.x.sample}) isn't in the backup; it plays MaschineGM's ${zonesDb[src.key].name} instead.`);
      const shift = b.x.p.pitch || 0;
      if (src.kind === 'kit') {
        const kit = zonesDb[src.key];
        kitName ??= kit.name;
        const n = FOLD[b.x.drum] ?? (b.x.drum >= 36 && b.x.drum <= 51 ? b.x.drum : 39);
        const kz = kit.zones.find((z) => n >= z.lo && n <= z.hi) ?? kit.zones[0];
        // the kit sample at its own pitch on this pad's key (plus the pad's pitch)
        zones.push({ ...kz, path: `Sounds/${kit.name} Samples/${kz.file}`, lo: b.lo, hi: b.hi, root: b.lo - shift, block: b, pv: { drum: b.x.drum } });
      } else if (src.kind === 'gm') {
        anyGm = true;
        const snd = zonesDb[src.key];
        const mid = b.note ? Math.round((b.note[0] + b.note[1]) / 2) : 60;
        const gz = snd.zones.find((z) => mid >= z.lo && mid <= z.hi) ?? snd.zones[0];
        const root = gz.root + (b.note ? b.base : b.lo - mid) - shift;
        zones.push({ ...gz, path: `Sounds/${snd.name} Samples/${gz.file}`, lo: b.lo, hi: b.hi, root, block: b, pv: { program: Number(src.key), t: gz.root - root } });
      } else {
        anyEp = true;
        // a hit plays the sample at its own pitch on its key; a pitched pad at its root, moved with its block
        const mid = b.note ? Math.round((b.note[0] + b.note[1]) / 2) : null;
        const z = src.zones.length === 1 ? src.zones[0] : (src.zones.find((q) => mid != null && mid >= q.lo && mid <= q.hi) ?? src.zones[Math.floor(src.zones.length / 2)]);
        const root = b.note ? (src.zones.length === 1 ? b.x.p.root ?? 60 : z.root) + b.base : b.lo;
        zones.push({ ...z, path: epPath(z), lo: b.lo, hi: b.hi, root: root - shift, block: b });
      }
    }
    if (!zones.length) return null;
    const keyOf = new Map(blocks.filter((b) => !b.skip).map((b) => [b.x.key, b]));
    const sp = spread(zones);
    return {
      unit: u, label, sound: (u.kind === 'kit' ? `${L(u.g)} Drums${!anyEp && kitName ? ` (${kitName})` : ''}` : label).slice(0, 40), zones: sp, gm: null,
      type: u.pads.some((x) => x.drum == null) ? 2 : 0, gain, how: anyEp ? 'ep' : anyGm ? 'gm' : 'kit', blocks: blocks.filter((b) => !b.skip),
      keyOf: (e, key) => {
        const b = keyOf.get(key);
        if (!b) return null;
        return b.note ? Math.max(b.lo, Math.min(b.hi, e.note + b.base)) : b.lo;
      },
    };
  });
  return { name, groups, files, warnings, tempo: proj.tempo || 120 };
}

// ---------- 3. Patterns and scenes ----------
// EP pattern n of group g -> Maschine pattern slot n-1 of each Maschine group made from g (patterns 1-16;
// higher numbers take a free slot). EP scene n -> Maschine scene n-1 (when more than 16 scenes play, or any
// is above 16: the first 16 in play order, renumbered). cellMutes: Set of "<EP scene>|<Maschine group>".
export function arrangeScenes(an, opts = {}, max = { patterns: 16, scenes: 16, cap: 1024 }) {
  const r = arrange(an, opts);
  const { proj } = an;
  const muted = opts.muted ?? new Set();
  const cellMutes = opts.cellMutes ?? new Set();
  const played = [...new Set(an.order)];
  const keep = keptScenes(an.order, max.scenes);
  if (keep.length < played.length) r.warnings.push(`The song plays ${played.length} scenes; the Maschine template has ${max.scenes}, so ${played.length - max.scenes > 1 ? `scenes ${played.slice(max.scenes).join(', ')} are` : `scene ${played[max.scenes]} is`} left out.`);
  const sceneSlot = new Map(keep.map((n, k) => [n, played.every((m) => m <= max.scenes) ? n - 1 : k]));
  if (played.some((n) => n > max.scenes) && keep.some((n, k) => n !== k + 1)) r.warnings.push(`Scene numbers above ${max.scenes}: the scenes are renumbered 1-${keep.length} in the order they first play.`);
  // FX: the EP master effect -> Aux 1 (Plate Reverb) or Aux 2 (Beat Delay)
  const auxIdx = proj.fx === FX.reverb ? 0 : proj.fx === FX.delay ? 1 : -1;
  if (auxIdx < 0 && proj.fx && proj.fxSends.some((s) => s > 0)) {
    const fxName = Object.keys(FX).find((k) => FX[k] === proj.fx) ?? `type ${proj.fx}`;
    r.warnings.push(`The EP's master effect is ${fxName}; the Maschine project only has a reverb and a delay ready, so the FX amounts were left out.`);
  }
  const scenes = Array.from({ length: max.scenes }, () => Array(GROUPS.length).fill(null));
  r.groups.forEach((grp, G) => {
    if (!grp) return;
    const u = grp.unit, g = u.g;
    grp.patterns = Array(max.patterns).fill(null);
    grp.slotOf = new Map();
    const a = proj.fxSends[g];
    grp.aux = [0, 0];
    // the EP's FX fader (0-1) doubled, then on the Circuit send curve: 0.75 x (2a)^(1/3.5), so 0.5 and up = 0 dB and
    // 0.25 about -6 dB (0.1 squared it first: inaudible; 0.1.1 used a, still too little for Ian on Voodoo People)
    if (auxIdx >= 0 && a > 0) grp.aux[auxIdx] = auxLevel(Math.min(1, AUX_BOOST * a));
    const padKeys = new Set(u.pads.map((x) => x.key));
    const nums = new Set(keep.map((n) => proj.scenes[n - 1]?.[g]).filter(Boolean));
    for (const n of keep) {
      const pn = proj.scenes[n - 1]?.[g];
      const pat = pn && proj.patterns.get(`${EPG[g]}${pn}`);
      if (!pat || cellMutes.has(`${n}|${G}`) || muted.has(G)) continue;
      if (!grp.slotOf.has(pn)) {
        const evs = pat.notes.filter((e) => padKeys.has(`${EPG[g]}${e.pad + 1}`));
        if (!evs.length) { grp.slotOf.set(pn, null); continue; }
        // pattern n in slot n; a number above 16 takes the highest slot no pattern of this group is numbered for
        let k = pn - 1 < max.patterns && grp.patterns[pn - 1] == null ? pn - 1 : -1;
        for (let j = max.patterns - 1; j >= 0 && k < 0; j--) if (grp.patterns[j] == null && !nums.has(j + 1)) k = j;
        for (let j = max.patterns - 1; j >= 0 && k < 0; j--) if (grp.patterns[j] == null) k = j;
        if (k < 0) { r.warnings.push(`Group ${GROUPS[G]} (${grp.label}): more than ${max.patterns} patterns; pattern ${pn} is left out.`); grp.slotOf.set(pn, null); continue; }
        const len = Math.max(1, pat.bars) * TICKS_PER_BAR * SCALE;
        let notes = [];
        for (const e of evs) {
          if (e.pos * SCALE >= len) continue;
          const key = `${EPG[g]}${e.pad + 1}`;
          const note = grp.keyOf(e, key);
          if (note == null || note < 0 || note > 127) continue;
          const pos = e.pos * SCALE;
          const vel = Math.max(1, Math.min(127, Math.round(e.vel * (grp.gain.get(key) ?? 1))));
          notes.push([pos, note, vel, Math.max(1, Math.min(e.dur ? e.dur * SCALE : HIT, len - pos))]);
        }
        notes = tidy(notes);
        if (notes.length > max.cap) {
          r.warnings.push(`Group ${GROUPS[G]} (${grp.label}): pattern ${pn} has ${notes.length} notes; only the first ${max.cap} fit.`);
          notes = notes.slice(0, max.cap);
        }
        grp.patterns[k] = { name: `${L(g)}${pn}`, length: len, notes, ep: pn };
        grp.slotOf.set(pn, k);
      }
      const k = grp.slotOf.get(pn);
      if (k != null) scenes[sceneSlot.get(n)][G] = k;
    }
  });
  let length = 0;
  for (const n of an.order) length += sceneBars(proj, n) * TICKS_PER_BAR * SCALE;
  return { ...r, scenes, sceneSlot, keep, length, bars: length / (4 * PPQ) };
}

// Sorted, the same key twice at one tick kept once (the louder), and a note cut where the same key starts again.
function tidy(notes) {
  notes.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const out = [], last = new Map();
  for (const n of notes) {
    const p = last.get(n[1]);
    if (p && p[0] === n[0]) { if (n[2] > p[2]) p[2] = n[2]; p[3] = Math.max(p[3], n[3]); continue; }
    if (p && p[0] + p[3] > n[0]) p[3] = Math.max(1, n[0] - p[0]);
    last.set(n[1], n); out.push(n);
  }
  return out;
}

// MaschineGM sounds the project plays (they must be in the user's Sounds folder).
export const soundsUsed = (r) => [...new Set(r.groups.filter(Boolean).flatMap((g) => g.zones.filter((z) => z.path.startsWith('Sounds/')).map((z) => z.path.split('/')[1].replace(/ Samples$/, ''))))];

// ---------- 4. Build (Template 4: data/c2m-template.mxprj + c2m-plan.json) ----------
// Returns { bytes, files: Map(file -> bytes) for Projects/<name> Samples/, groups, scenes, warnings, ... }.
export function buildProject(template, plan, an, opts = {}) {
  if (plan.version !== 2) throw new Error('EP2Maschine needs Template 4 (plan version 2).');
  const r = arrangeScenes(an, opts, { patterns: plan.patternsMax, scenes: plan.scenesMax, cap: plan.groups[0].cap });
  const groups = plan.groups.map((gp, G) => {
    const grp = r.groups[G];
    if (!grp) return null;
    return {
      name: grp.sound, type: grp.type, zones: grp.zones.map(({ path, frames, loop, root, lo, hi }) => ({ path, frames, loop, root: Math.max(0, Math.min(127, root)), lo, hi })),
      aux: grp.aux, volume: GROUP_VOLUME, patterns: grp.patterns.map((p) => p ?? { name: 'Empty', length: 4 * PPQ, notes: [] }),
    };
  });
  if (groups.every((g) => !g)) throw new Error('This project has nothing the Maschine can play.');
  // only the samples the zones play
  const used = new Set(groups.filter(Boolean).flatMap((g) => g.zones.map((z) => z.path)).filter((p) => p.startsWith('Projects/')).map((p) => p.split('/').pop()));
  for (const f of [...r.files.keys()]) if (!used.has(f)) r.files.delete(f);
  // send effects at Mix 100% (only where the template still has Template 4's 0.5 there)
  template = template.slice();
  const tv = new DataView(template.buffer, template.byteOffset, template.byteLength);
  for (const o of FX_MIX) {
    if (o + 8 <= template.length && Math.abs(tv.getFloat32(o, true) - 0.5) < 1e-6 && Math.abs(tv.getFloat32(o + 4, true) - 0.5) < 1e-6) {
      tv.setFloat32(o, 1, true); tv.setFloat32(o + 4, 1, true);
    } else if (!(o + 8 <= template.length && tv.getFloat32(o, true) === 1)) r.warnings.push("The template's reverb/delay Mix isn't where EP2Maschine expects it; left as it is.");
  }
  const bytes = fillProject(template, plan, { tempo: r.tempo, length: Math.max(4 * PPQ, r.length), groups, scenes: r.scenes, name: r.name });
  return { bytes, ...r };
}
