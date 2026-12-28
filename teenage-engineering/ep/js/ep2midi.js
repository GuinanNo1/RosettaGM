// EP2MIDI: an EP project backup (.ppak) -> a Standard MIDI File, the reverse of MIDI2EP.
// Reads the project with the readers in epproject.js (via ep2ep.js readPpak) and writes with
// novation/circuit/js/midiwrite.js, at the EP's own 96 ticks per beat.
//
// - Song shape (opts.layout): 'song' (default) plays song mode out as one linear song, with a
//   marker at each scene; 'scenes' writes each scene the song uses once, in scene order. Without
//   song mode, every scene that has patterns plays once, in order. A scene lasts as long as its
//   longest pattern; shorter patterns repeat inside it, as on the EP.
// - Tracks: each pitched pad (key, legato or loop mode) is its own MIDI track and channel, each
//   note at its pitch plus the pad's pitch setting. EP_GM instruments (sound names "EP_GM 049
//   Strings") get their GM program back. Each group's hit pads (one-shot pads, and key-mode pads
//   that only ever play their root note, as Rhythm2EP writes drums) share one drum track on channel 10,
//   one note per sound: an EP_GM kit sound gets its GM drum note, other samples a GM note
//   guessed from the name (kick 36, snare 38...), or a free note from 60 up.
// - Mix at the start of each track: pad volume -> CC7 (the inverse of the writers' level curve),
//   pad pan -> CC10, the group's FX amount -> CC91 when the master effect is reverb (the inverse
//   of MIDI2EP's square-root curve and reverb scale).
// - Samples can't travel in a MIDI file: samplesZip() packs the MIDI with the project's WAVs and
//   a list of which track and note plays which sample.
import { writeSMF } from '../../../novation/circuit/js/midiwrite.js';
import { GM_NAMES } from '../../../novation/circuit/js/midifile.js';
import { writeZipDeflate } from '../../../novation/circuit/js/vendor/zip.js';
import { readPpak } from './ep2ep.js';
import {
  readPad, readPattern, readScenes, readTempo, readGroupParam, readFx,
  GROUPS, PAD_LABEL, PAD_ORDER, TICKS_PER_BEAT, TICKS_PER_BAR, GROUP_PARAM, FX,
} from './epproject.js';

export const VERSION = '0.3.1';
const LEVEL_CURVE = 0.4;            // epwriter.js: volume = 100 x (level / 127) ^ 0.4
const REVERB_SCALE = 0.36;          // sources/midi.js: reverb = CC91 x 0.36, FX amount = sqrt(reverb / 127)
const DRUM_CH = 10;
const HIT_LENGTH = TICKS_PER_BEAT / 4;   // a one-shot hit with no length: a sixteenth
const PITCHED = new Set(['key', 'legato', 'loop']);

// GM drum notes guessed from a sample's name: the first rule that matches, and the first of its
// notes no other sound has taken (a second hat sample gets the pedal or open hat note).
const DRUM_GUESS = [
  [/open ?h|\boh\b/, [46, 44, 42]], [/pedal/, [44, 42, 46]], [/closed ?h|\bch\b|hi-?hat|\bhh|hat/, [42, 44, 46]],
  [/kick|\bbd\b|bass ?drum|\bkik/, [36, 35]], [/rim/, [37]], [/snare|\bsd\b|\bsn\b/, [38, 40]], [/clap|\bcp\b/, [39]],
  [/crash/, [49, 57]], [/ride/, [51, 59]], [/(lo|low).*tom|tom.*(lo|low)/, [41, 43]], [/tom/, [45, 47, 48, 50]],
  [/cowbell/, [56]], [/tamb/, [54]], [/shak|marac/, [70, 69]], [/(lo|low).*cong|cong.*(lo|low)/, [64]],
  [/cong/, [63, 62]], [/(lo|low).*bongo/, [61]], [/bongo/, [60, 61]], [/clave/, [75]], [/cym/, [49, 57]],
];

// General MIDI's sixteen instrument families (programs 1-128, eight each), and its drum notes.
export const GM_FAMILIES = ['Piano', 'Chromatic percussion', 'Organ', 'Guitar', 'Bass', 'Strings', 'Ensemble', 'Brass',
  'Reed', 'Pipe', 'Synth lead', 'Synth pad', 'Synth effects', 'Ethnic', 'Percussive', 'Sound effects'];
export const familyOf = (program) => GM_FAMILIES[Math.floor((program - 1) / 8)];
export const GM_DRUMS = {
  35: 'Acoustic Bass Drum', 36: 'Bass Drum 1', 37: 'Side Stick', 38: 'Acoustic Snare', 39: 'Hand Clap',
  40: 'Electric Snare', 41: 'Low Floor Tom', 42: 'Closed Hi-Hat', 43: 'High Floor Tom', 44: 'Pedal Hi-Hat',
  45: 'Low Tom', 46: 'Open Hi-Hat', 47: 'Low-Mid Tom', 48: 'Hi-Mid Tom', 49: 'Crash Cymbal 1', 50: 'High Tom',
  51: 'Ride Cymbal 1', 52: 'Chinese Cymbal', 53: 'Ride Bell', 54: 'Tambourine', 55: 'Splash Cymbal',
  56: 'Cowbell', 57: 'Crash Cymbal 2', 58: 'Vibraslap', 59: 'Ride Cymbal 2', 60: 'Hi Bongo', 61: 'Low Bongo',
  62: 'Mute Hi Conga', 63: 'Open Hi Conga', 64: 'Low Conga', 65: 'High Timbale', 66: 'Low Timbale',
  67: 'High Agogo', 68: 'Low Agogo', 69: 'Cabasa', 70: 'Maracas', 71: 'Short Whistle', 72: 'Long Whistle',
  73: 'Short Guiro', 74: 'Long Guiro', 75: 'Claves', 76: 'Hi Wood Block', 77: 'Low Wood Block',
  78: 'Mute Cuica', 79: 'Open Cuica', 80: 'Mute Triangle', 81: 'Open Triangle',
};
// GM programs (1-128) guessed from a pitched sample's name, first match wins; none: no program change.
const PROGRAM_GUESS = [
  [/synth ?bass|\b(303|sh-?101|moog) ?bass|bass ?synth/, 39], [/slap/, 37], [/fretless/, 36], [/bass/, 34],
  [/e\.? ?piano|rhodes|wurli|\bep\b/, 5], [/piano/, 1], [/clav/, 8], [/organ/, 17], [/vibe|vibraphone/, 12], [/marimba/, 13],
  [/bell/, 15], [/guitar|gtr/, 28], [/choir|aah|vox|voice|vocal/, 53], [/pizz/, 46], [/ens(emble)? ?str/, 49], [/synth ?str|juno str/, 51],
  [/string|violin|cello|\bstr\b/, 49], [/orch(estra)? ?hit|\bstab/, 56], [/synth ?brass/, 63], [/brass|horn|trumpet|trombone/, 62],
  [/sax/, 66], [/flute/, 74], [/pan ?pipe/, 76], [/lead|saw/, 82], [/square/, 81], [/pad/, 90], [/sitar/, 105], [/steel ?drum/, 115],
];

// manifest: teenage-engineering/ep/data/epgm-manifest.json, drums: teenage-engineering/ep/data/epgm-drums.json (both optional; with
// them EP_GM sounds get their proper names and notes).
export function soundIndex(manifest, drums) {
  const gm = new Map((manifest?.instruments ?? []).map((i) => [i.program, i.name]));
  const hits = new Map();
  const bySlot = [];   // the EP_GM full backup's slots 129-256: kit by kit, 16 sounds each
  for (const k of drums?.kits ?? []) for (const s of k.sounds) {
    const h = { note: s.note, name: `${k.name} ${s.hit}`, kit: k.name };
    hits.set(h.name.toLowerCase(), h); bySlot.push(h);
  }
  return { gm, hits, bySlot };
}

// What an EP_GM sound is: { program } (GM 1-128) or { hit: { note, name, kit } } or null.
// Sounds written by MIDI2EP and the pack page are named "EP_GM 049 Strings" and "EP_GM Std
// Kick" (lower case after a trip through the EP); the EP_GM full backup's slots 1-128 hold the
// programs ("Strings" in slot 49) and 129-256 the kits. fullBackup: the EP has the full backup
// loaded, so slots 1-256 count as EP_GM even when the backup doesn't carry their WAVs.
export function identify(index, slot, name, fullBackup = false) {
  const n = (name ?? '').toLowerCase().trim();
  const m = n.match(/^ep_gm (\d{3}) /);
  if (m && Number(m[1]) >= 1 && Number(m[1]) <= 128) return { program: Number(m[1]) };
  const hit = index.hits.get(n.replace(/^ep_gm /, ''));
  if (hit) return { hit };
  if (slot >= 1 && slot <= 128 && (fullBackup || (n && index.gm.get(slot)?.toLowerCase() === n))) return { program: slot };
  if (slot > 128 && slot <= 128 + index.bySlot.length && fullBackup) return { hit: index.bySlot[slot - 129] };
  return null;
}

// Read a .ppak into the project model EP2MIDI works from.
export async function readProject(buffer) {
  const src = await readPpak(buffer);
  const files = new Map(src.entries.map((e) => [e.name, e.data]));
  const sounds = new Map(src.sounds.map((s) => [s.slot, s]));
  const pads = GROUPS.map((g) => Array.from({ length: 12 }, (_, i) => {
    const d = files.get(`pads/${g}/p${String(i + 1).padStart(2, '0')}`);
    if (!d || d.length < 25) return null;
    const p = readPad(d);
    return p.sound ? { ...p, pitch: (d[17] << 24) >> 24, raw: d } : null;
  }));
  const patterns = new Map();
  for (const [name, data] of files) {
    const m = name.match(/^patterns\/([a-d])(\d\d)$/);
    if (m && data.length >= 4) patterns.set(`${m[1]}${Number(m[2])}`, readPattern(data));
  }
  const sc = files.get('scenes') ? readScenes(files.get('scenes')) : { scenes: [], song: [] };
  const settings = files.get('settings');
  return {
    meta: src.meta, model: src.model, sounds, pads, patterns, scenes: sc.scenes, song: sc.song,
    tempo: settings ? readTempo(settings) : 120,
    fx: files.get('fx_settings') ? readFx(files.get('fx_settings')) : 0,
    fxSends: GROUPS.map((_, g) => (settings ? readGroupParam(settings, g, GROUP_PARAM.fxSend) : -1)),
    levels: GROUPS.map((_, g) => (settings ? readGroupParam(settings, g, GROUP_PARAM.level) : -1)),   // -1: never moved
  };
}

const sceneBars = (proj, n) => {
  const rec = proj.scenes[n - 1] ?? [0, 0, 0, 0];
  const bars = rec.map((p, g) => (p ? proj.patterns.get(`${GROUPS[g]}${p}`)?.bars ?? 0 : 0));
  return Math.max(1, ...bars);
};
const sceneUsed = (proj, n) => (proj.scenes[n - 1] ?? []).some((p, g) => p && proj.patterns.has(`${GROUPS[g]}${p}`));

// Every pad the patterns play, in group and printed order, with EP2MIDI's own choice for it:
// [{ key ('a7'), pad ('A1'), g, i, slot, sample, mode, notes (Set), drum (note) or program (1-128 or
// null), how: 'ep_gm' | 'name' | 'free' | 'none' }]. The page shows these and passes changes back
// as opts.map.
export function planPads(proj, opts = {}) {
  const index = opts.index ?? soundIndex();
  const what = (slot) => identify(index, slot, proj.sounds.get(slot)?.name, opts.fullBackup);
  const sampleName = (slot) => proj.sounds.get(slot)?.name ?? (slot > 999 ? `built-in sound ${slot}` : `sound ${slot}`);
  const padNotes = GROUPS.map(() => Array.from({ length: 12 }, () => new Set()));
  for (const [key, pat] of proj.patterns) for (const e of pat.notes) padNotes[GROUPS.indexOf(key[0])][e.pad]?.add(e.note);
  const out = [];
  GROUPS.forEach((g, gi) => PAD_ORDER.forEach((i) => {
    const p = proj.pads[gi][i];
    const notes = padNotes[gi][i];
    if (!p || !notes.size) return;
    const w = what(p.sound);
    // Hit pads: one-shot, or key mode playing only the pad's root (how Rhythm2EP writes drums).
    const hit = w?.hit || (!w?.program && (!PITCHED.has(p.mode) || (notes.size === 1 && notes.has(p.root))));
    out.push({ key: `${g}${i + 1}`, pad: `${g.toUpperCase()}${/^\d$/.test(PAD_LABEL[i]) ? '' : ' '}${PAD_LABEL[i]}`, g: gi, i, slot: p.sound, sample: sampleName(p.sound), mode: p.mode, notes, hit, w });
  }));
  // Drum notes: EP_GM kit sounds first, then guesses from the names, then free notes from 60 up;
  // one note per sample.
  const bySlot = new Map(), taken = new Set();
  for (const x of out.filter((y) => y.hit && y.w?.hit)) { bySlot.set(x.slot, [x.w.hit.note, 'ep_gm']); taken.add(x.w.hit.note); }
  for (const x of out.filter((y) => y.hit && !bySlot.has(y.slot))) {
    const n = DRUM_GUESS.find(([re]) => re.test(x.sample.toLowerCase()))?.[1].find((k) => !taken.has(k));
    if (n != null) { bySlot.set(x.slot, [n, 'name']); taken.add(n); }
  }
  let free = 60;
  for (const x of out.filter((y) => y.hit && !bySlot.has(y.slot))) {
    while (taken.has(free) && free < 127) free++;
    bySlot.set(x.slot, [free, 'free']); taken.add(free);
  }
  return out.map(({ hit, w, ...x }) => {
    if (hit) { const [drum, how] = bySlot.get(x.slot); return { ...x, drum, program: null, how }; }
    if (w?.program) return { ...x, drum: null, program: w.program, how: 'ep_gm' };
    const guess = PROGRAM_GUESS.find(([re]) => re.test(x.sample.toLowerCase()))?.[1] ?? null;
    return { ...x, drum: null, program: guess, how: guess ? 'name' : 'none' };
  });
}

// opts: { layout: 'song' | 'scenes', index: soundIndex(...), fullBackup, map (pad key -> { drum } or
// { program }, see planPads), name }
// Returns { smf: Uint8Array, tracks (for the page and the zip's list), warnings, order (scene numbers played), bars }.
export function projectToMidi(proj, opts = {}) {
  const index = opts.index ?? soundIndex();
  const { gm } = index;
  const what = (slot) => identify(index, slot, proj.sounds.get(slot)?.name, opts.fullBackup);
  const warnings = [];
  const layout = opts.layout === 'scenes' ? 'scenes' : 'song';

  // Scene order.
  let order;
  const used = proj.scenes.map((_, i) => i + 1).filter((n) => sceneUsed(proj, n));
  if (proj.song.length) order = layout === 'song' ? proj.song : [...new Set(proj.song)].sort((a, b) => a - b);
  else {
    order = used;
    if (used.length > 1) warnings.push('The project has no song mode, so each scene with patterns plays once, in order.');
  }
  if (!order.length) order = [1];

  let automation = 0, orphan = 0;
  for (const pat of proj.patterns.values()) automation += pat.other.length;
  const plan = planPads(proj, opts);
  const map = opts.map ?? {};
  const tracks = [];
  const trackOf = GROUPS.map(() => new Array(12).fill(null));   // [g][pad] -> { track, note?, gain? }
  const volToLevel = (v) => Math.min(127, Math.round(127 * (Math.min(100, v) / 100) ** (1 / LEVEL_CURVE)));
  const panToCC = (p) => Math.max(0, Math.min(127, Math.round(64 + (p / 16) * (p > 0 ? 63 : 64))));
  const reverbOf = (g) => {
    const s = proj.fxSends[g];
    if (proj.fx !== FX.reverb || !(s >= 0)) return null;
    return Math.min(127, Math.round((s * s * 127) / REVERB_SCALE));
  };
  if (proj.fx !== FX.reverb && proj.fxSends.some((s) => s > 0)) {
    const fxName = Object.keys(FX).find((k) => FX[k] === proj.fx) ?? `type ${proj.fx}`;
    warnings.push(`The master effect is ${fxName}, which General MIDI has no controller for, so the groups' FX amounts were left out.`);
  }
  // The page's choices (opts.map[pad key] = { drum: note } or { program: 1-128 | null }) over the plan.
  const choice = (x) => {
    const m = map[x.key];
    if (m && m.drum != null) return { drum: m.drum };
    if (m && 'program' in m) return { program: m.program };
    return x.drum != null ? { drum: x.drum } : { program: x.program };
  };

  let channel = 0;
  const nextChannel = () => { channel = channel % 16 + 1; if (channel === DRUM_CH) channel++; return channel; };
  let melodic = 0;
  for (const x of plan) {
    const c = choice(x);
    if (c.drum != null) continue;
    const p = proj.pads[x.g][x.i];
    const program = c.program ?? null;
    // A one-shot pad played as an instrument: its hits (stored at the pad's root) at that pitch.
    const own = what(x.slot)?.program === program;   // an EP_GM sound on its own program
    const label = program ? `${String(program).padStart(3, '0')} ${gm.get(program) ?? GM_NAMES[program - 1]}${own ? '' : ` (${x.sample})`}` : x.sample;
    melodic++;
    trackOf[x.g][x.i] = { track: tracks.length };
    tracks.push({
      name: `${x.pad} ${label}`, ch: nextChannel(), program: program ? program - 1 : null, gmProgram: program,
      controls: [[7, volToLevel(p.volume)], [10, panToCC(p.pan)], ...(reverbOf(x.g) != null ? [[91, reverbOf(x.g)]] : [])],
      events: [], pitched: true, pads: [{ pad: x.pad, key: x.key, slot: x.slot, sample: x.sample, shift: p.pitch, root: p.root }],
    });
  }
  if (melodic > 15) warnings.push(`${melodic} pitched pads but MIDI has 15 channels besides drums, so some tracks share a channel.`);

  GROUPS.forEach((_, g) => {
    const hits = plan.filter((x) => x.g === g && choice(x).drum != null);
    if (!hits.length) return;
    const levels = hits.map((x) => volToLevel(proj.pads[g][x.i].volume));
    const level = Math.max(...levels);
    const pan = Math.round(hits.reduce((n, x) => n + proj.pads[g][x.i].pan, 0) / hits.length);
    const t = {
      name: `${GROUPS[g].toUpperCase()} drums`, ch: DRUM_CH, program: null, controls: [[7, level], [10, panToCC(pan)], ...(reverbOf(g) != null ? [[91, reverbOf(g)]] : [])],
      events: [], pitched: false, pads: [],
    };
    hits.forEach((x, k) => {
      const note = choice(x).drum;
      // A quieter pad than the track's loudest plays at a lower velocity instead.
      trackOf[g][x.i] = { track: tracks.length, note, gain: level ? levels[k] / level : 1 };
      t.pads.push({ pad: x.pad, key: x.key, slot: x.slot, sample: x.sample, note });
    });
    // Name a single-kit track after its kit.
    const kits = new Set(t.pads.map((y) => what(y.slot)?.hit?.kit));
    if (kits.size === 1 && [...kits][0]) t.name += `: ${[...kits][0]} kit`;
    tracks.push(t);
  });

  // Events, scene by scene.
  const markers = [];
  let tick = 0;
  for (const n of order) {
    const bars = sceneBars(proj, n);
    const len = bars * TICKS_PER_BAR;
    markers.push({ tick, text: `Scene ${n}` });
    (proj.scenes[n - 1] ?? [0, 0, 0, 0]).forEach((pn, g) => {
      const pat = pn && proj.patterns.get(`${GROUPS[g]}${pn}`);
      if (!pat) return;
      const plen = Math.max(1, pat.bars) * TICKS_PER_BAR;
      for (let rep = 0; rep < len; rep += plen) {
        for (const e of pat.notes) {
          if (e.pos >= plen || rep + e.pos >= len) continue;
          const tr = trackOf[g][e.pad];
          if (!tr) { orphan++; continue; }
          const t = tracks[tr.track];
          const vel = Math.max(1, Math.min(127, Math.round(e.vel * (tr.gain ?? 1))));
          const dur = Math.min(e.dur || HIT_LENGTH, len - rep - e.pos);
          const note = t.pitched ? Math.max(0, Math.min(127, e.note + (t.pads[0].shift || 0))) : tr.note;
          t.events.push({ tick: tick + rep + e.pos, dur: Math.max(1, dur), note, vel });
        }
      }
    });
    tick += len;
  }
  if (automation) warnings.push(`${automation} recorded fader or knob movements were left out (MIDI2EP doesn't decode them yet).`);
  if (orphan) warnings.push(`${orphan} notes on empty pads were left out.`);
  const missing = [...new Set(tracks.flatMap((t) => t.pads).filter((p) => !proj.sounds.has(p.slot) && !what(p.slot)).map((p) => `${p.pad} (${p.slot})`))];
  if (missing.length) warnings.push(`Pads ${missing.join(', ')} play sounds that aren't in the backup (built-in or already on the EP), so their samples can't be included.`);

  const out = tracks.filter((t) => t.events.length);
  const smf = writeSMF({ ppq: TICKS_PER_BEAT, tempo: proj.tempo, name: opts.name ?? 'EP project', markers, end: tick, tracks: out });
  return { smf, tracks: out, warnings, order, bars: tick / TICKS_PER_BAR, layout };
}

// A pad's notes for a preview: from the first bar it plays in song order, at most `bars` bars:
// [{ time, dur (seconds), note, vel }], with the pad's pitch setting added.
export function padPhrase(proj, key, bars = 4) {
  const g = GROUPS.indexOf(key[0]), i = Number(key.slice(1)) - 1;
  const shift = proj.pads[g]?.[i]?.pitch || 0;
  const order = proj.song.length ? proj.song : proj.scenes.map((_, n) => n + 1).filter((n) => sceneUsed(proj, n));
  const sec = 60 / (proj.tempo || 120) / TICKS_PER_BEAT;
  const ev = [];
  let tick = 0, start = null;
  for (const n of order) {
    const len = sceneBars(proj, n) * TICKS_PER_BAR;
    const pn = proj.scenes[n - 1]?.[g];
    const pat = pn && proj.patterns.get(`${GROUPS[g]}${pn}`);
    if (pat) {
      const plen = Math.max(1, pat.bars) * TICKS_PER_BAR;
      for (let rep = 0; rep < len; rep += plen) for (const e of pat.notes) {
        if (e.pad !== i || e.pos >= plen || rep + e.pos >= len) continue;
        const t = tick + rep + e.pos;
        if (start == null) start = Math.floor(t / TICKS_PER_BAR) * TICKS_PER_BAR;
        if (t < start + bars * TICKS_PER_BAR) ev.push({ t, dur: e.dur || HIT_LENGTH, note: e.note + shift, vel: e.vel });
      }
    }
    tick += len;
    if (start != null && tick >= start + bars * TICKS_PER_BAR) break;
  }
  return ev.sort((a, b) => a.t - b.t).map((e) => ({ time: (e.t - start) * sec, dur: e.dur * sec, note: e.note, vel: e.vel }));
}

// The MIDI file, the project's samples and a list of which track and note plays which sample.
export async function samplesZip(proj, result, name) {
  const lines = [`${name}: tracks, notes and samples`, '', 'MIDI from EP2MIDI (RosettaGM). Samples are as they were in the EP backup.', ''];
  for (const t of result.tracks) {
    lines.push(`${t.name} (channel ${t.ch}${t.gmProgram ? `, GM program ${t.gmProgram}` : ''})`);
    for (const p of t.pads) lines.push(`  pad ${p.pad}: ${t.pitched ? `plays across the keyboard, sample at its own pitch on note ${p.root ?? 60}` : `note ${p.note}`}, ${proj.sounds.has(p.slot) ? `samples/${p.slot} ${p.sample}.wav` : `${p.sample} (not in the backup)`}`);
    lines.push('');
  }
  const entries = [{ name: `${name}.mid`, data: result.smf }, { name: 'tracks and samples.txt', data: new TextEncoder().encode(lines.join('\n')) }];
  const usedSlots = new Set(result.tracks.flatMap((t) => t.pads.map((p) => p.slot)));
  for (const [slot, s] of [...proj.sounds].sort((a, b) => a[0] - b[0])) if (usedSlots.has(slot)) entries.push({ name: `samples/${slot} ${s.name}.wav`, data: s.data });
  return writeZipDeflate(entries);
}
