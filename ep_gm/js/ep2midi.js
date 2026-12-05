// EP2MIDI: an EP project backup (.ppak) -> a Standard MIDI File, the reverse of MIDI2EP.
// Reads the project with the readers in epproject.js (via ep2ep.js readPpak) and writes with
// circuitgm/js/midiwrite.js, at the EP's own 96 ticks per beat.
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
import { writeSMF } from '../../circuitgm/js/midiwrite.js';
import { writeZipDeflate } from '../../circuitgm/js/vendor/zip.js';
import { readPpak } from './ep2ep.js';
import {
  readPad, readPattern, readScenes, readTempo, readGroupParam, readFx,
  GROUPS, PAD_LABEL, PAD_ORDER, TICKS_PER_BEAT, TICKS_PER_BAR, GROUP_PARAM, FX,
} from './epproject.js';

export const VERSION = '0.1';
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

// manifest: ep_gm/data/epgm-manifest.json, drums: ep_gm/data/epgm-drums.json (both optional; with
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
    return p.sound ? { ...p, pitch: (d[17] << 24) >> 24 } : null;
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
  };
}

const sceneBars = (proj, n) => {
  const rec = proj.scenes[n - 1] ?? [0, 0, 0, 0];
  const bars = rec.map((p, g) => (p ? proj.patterns.get(`${GROUPS[g]}${p}`)?.bars ?? 0 : 0));
  return Math.max(1, ...bars);
};
const sceneUsed = (proj, n) => (proj.scenes[n - 1] ?? []).some((p, g) => p && proj.patterns.has(`${GROUPS[g]}${p}`));

// opts: { layout: 'song' | 'scenes', index: soundIndex(...), fullBackup, name }
// Returns { smf: Uint8Array, tracks (for the page and the zip's list), warnings, order (scene numbers played), bars }.
export function projectToMidi(proj, opts = {}) {
  const index = opts.index ?? soundIndex();
  const { gm } = index;
  const what = (slot) => identify(index, slot, proj.sounds.get(slot)?.name, opts.fullBackup);
  const warnings = [];
  const layout = opts.layout === 'scenes' ? 'scenes' : 'song';
  const sampleName = (slot) => proj.sounds.get(slot)?.name ?? (slot > 999 ? `built-in sound ${slot}` : `sound ${slot}`);

  // Scene order.
  let order;
  const used = proj.scenes.map((_, i) => i + 1).filter((n) => sceneUsed(proj, n));
  if (proj.song.length) order = layout === 'song' ? proj.song : [...new Set(proj.song)].sort((a, b) => a - b);
  else {
    order = used;
    if (used.length > 1) warnings.push('The project has no song mode, so each scene with patterns plays once, in order.');
  }
  if (!order.length) order = [1];

  // Which notes each pad plays, to tell hit pads from pitched ones.
  const padNotes = GROUPS.map(() => Array.from({ length: 12 }, () => new Set()));
  let automation = 0, orphan = 0;
  for (const [key, pat] of proj.patterns) {
    const g = GROUPS.indexOf(key[0]);
    automation += pat.other.length;
    for (const e of pat.notes) padNotes[g][e.pad]?.add(e.note);
  }

  // Tracks: pitched pads first (group, then printed pad order), then each group's hit track.
  const tracks = [];
  const trackOf = GROUPS.map(() => new Array(12).fill(null));   // [g][pad] -> { track, note? }
  const drumNotes = new Map();                                    // sound slot -> note
  const takenDrum = new Set();
  let nextFree = 60;
  const drumNote = (slot) => {
    if (drumNotes.has(slot)) return drumNotes.get(slot);
    const name = sampleName(slot).toLowerCase();
    let note = what(slot)?.hit?.note;
    if (note == null) {
      note = DRUM_GUESS.find(([re]) => re.test(name))?.[1].find((n) => !takenDrum.has(n));
    }
    if (note == null) { while (takenDrum.has(nextFree) && nextFree < 127) nextFree++; note = nextFree; }
    takenDrum.add(note); drumNotes.set(slot, note);
    return note;
  };
  const padName = (g, i) => `${GROUPS[g].toUpperCase()}${/^\d$/.test(PAD_LABEL[i]) ? '' : ' '}${PAD_LABEL[i]}`;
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

  let channel = 0;
  const nextChannel = () => { channel = channel % 16 + 1; if (channel === DRUM_CH) channel++; return channel; };
  let melodic = 0;
  GROUPS.forEach((_, g) => PAD_ORDER.forEach((i) => {
    const p = proj.pads[g][i];
    const notes = padNotes[g][i];
    if (!p || !notes.size || !PITCHED.has(p.mode)) return;
    const program = what(p.sound)?.program ?? null;
    if (notes.size === 1 && notes.has(p.root) && !program) return;   // a hit pad (Rhythm2EP drums)
    const label = program ? `${String(program).padStart(3, '0')} ${gm.get(program) ?? sampleName(p.sound)}` : sampleName(p.sound);
    melodic++;
    trackOf[g][i] = { track: tracks.length };
    tracks.push({
      name: `${padName(g, i)} ${label}`, ch: nextChannel(), program: program ? program - 1 : null, gmProgram: program,
      controls: [[7, volToLevel(p.volume)], [10, panToCC(p.pan)], ...(reverbOf(g) != null ? [[91, reverbOf(g)]] : [])],
      events: [], pitched: true, pads: [{ pad: padName(g, i), slot: p.sound, sample: sampleName(p.sound), shift: p.pitch }],
    });
  }));
  if (melodic > 15) warnings.push(`${melodic} pitched pads but MIDI has 15 channels besides drums, so some tracks share a channel.`);

  GROUPS.forEach((_, g) => {
    const hitPads = PAD_ORDER.filter((i) => proj.pads[g][i] && padNotes[g][i].size && !trackOf[g][i]);
    if (!hitPads.length) return;
    const levels = hitPads.map((i) => volToLevel(proj.pads[g][i].volume));
    const level = Math.max(...levels);
    const pan = Math.round(hitPads.reduce((n, i) => n + proj.pads[g][i].pan, 0) / hitPads.length);
    const t = {
      name: `${GROUPS[g].toUpperCase()} drums`, ch: DRUM_CH, program: null, controls: [[7, level], [10, panToCC(pan)], ...(reverbOf(g) != null ? [[91, reverbOf(g)]] : [])],
      events: [], pitched: false, pads: [],
    };
    hitPads.forEach((i, k) => {
      const p = proj.pads[g][i];
      const note = drumNote(p.sound);
      // A quieter pad than the track's loudest plays at a lower velocity instead.
      trackOf[g][i] = { track: tracks.length, note, gain: level ? levels[k] / level : 1 };
      t.pads.push({ pad: padName(g, i), slot: p.sound, sample: sampleName(p.sound), note });
    });
    // Name a single-kit track after its kit.
    const kits = new Set(t.pads.map((x) => what(x.slot)?.hit?.kit));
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

// The MIDI file, the project's samples and a list of which track and note plays which sample.
export async function samplesZip(proj, result, name) {
  const lines = [`${name}: tracks, notes and samples`, '', 'MIDI from EP2MIDI (RosettaGM). Samples are as they were in the EP backup.', ''];
  for (const t of result.tracks) {
    lines.push(`${t.name} (channel ${t.ch}${t.gmProgram ? `, GM program ${t.gmProgram}` : ''})`);
    for (const p of t.pads) lines.push(`  pad ${p.pad}: ${t.pitched ? 'pitched' : `note ${p.note}`}, ${proj.sounds.has(p.slot) ? `samples/${p.slot} ${p.sample}.wav` : `${p.sample} (not in the backup)`}`);
    lines.push('');
  }
  const entries = [{ name: `${name}.mid`, data: result.smf }, { name: 'tracks and samples.txt', data: new TextEncoder().encode(lines.join('\n')) }];
  const usedSlots = new Set(result.tracks.flatMap((t) => t.pads.map((p) => p.slot)));
  for (const [slot, s] of [...proj.sounds].sort((a, b) => a[0] - b[0])) if (usedSlots.has(slot)) entries.push({ name: `samples/${slot} ${s.name}.wav`, data: s.data });
  return writeZipDeflate(entries);
}
