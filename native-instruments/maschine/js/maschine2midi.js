// Maschine2MIDI: a Maschine 2 project (.mxprj) -> a Standard MIDI File.
// Reads the project with mxprj.js and writes with novation/circuit/js/midiwrite.js, at Maschine's own
// 960 ticks per beat.
//
// - Song shape (opts.layout): 'scenes' (default) plays each scene once, in scene order, with a
//   marker at each (Maschine's arranger sections aren't decoded yet); 'patterns' plays every
//   pattern, pattern row by pattern row (each group's pattern 1 together, then pattern 2 ...).
//   A section lasts as long as its longest pattern; shorter patterns repeat inside it, as in Maschine.
// - Tracks: each group's drum sounds share one drum track on channel 10, one General MIDI drum note
//   per sound, guessed from the sound's name (Kick 36, Snare 38, ClosedHH 42 ...), or a free
//   percussion note. A sound that plays melodies (keyboard mode, or a plug-in such as Massive) gets
//   a track and channel of its own, its notes as played, and a GM program guessed from its name.
//   A Battery kit keeps its own notes on the drum channel (Battery's kits start at C1 = 36, like GM).
// - Not carried: samples (their paths are listed), mixer levels, effects and automation.
import { writeSMF } from '../../../novation/circuit/js/midiwrite.js';
import { GM_NAMES } from '../../../novation/circuit/js/midifile.js';
import { TICKS_PER_BEAT } from './mxprj.js';

export const VERSION = '0.3.2';
const DRUM_CH = 10;
const PAD_NOTE = 60;               // a pad in Maschine's pad mode plays its sound at C3 (note 60)

// GM drum notes guessed from a sound's name: the first rule that matches, and the first of its
// notes no other sound in the group has taken (a second kick gets 35, a second hat the pedal hat).
const DRUM_GUESS = [
  [/open ?h|\boh\b|openhh/, [46, 44]], [/pedal/, [44, 42]], [/closed ?h|closedhh|\bch\b|hi-?hat|\bhh|hat/, [42, 44, 46]],
  [/kick|\bbd\b|bass ?drum|\bkik|\bbd\d/, [36, 35]], [/rim|stick/, [37]], [/snare|\bsd\b|\bsn\b|\bsnr/, [38, 40]],
  [/clap|\bcp\b/, [39]], [/crash/, [49, 57]], [/ride/, [51, 59, 53]], [/china/, [52]], [/splash/, [55]],
  [/(lo|low|floor).*tom|tom.*(lo|low|floor)/, [41, 43, 45]], [/(hi|high).*tom|tom.*(hi|high)/, [50, 48]], [/tom/, [47, 45, 48, 50, 43, 41]],
  [/cowbell/, [56]], [/tamb/, [54]], [/shak|marac/, [70, 82]], [/cabasa/, [69]],
  [/(lo|low).*conga|conga.*(lo|low)/, [64]], [/conga/, [63, 62, 64]], [/(lo|low).*bongo|bongo.*(lo|low)/, [61]], [/bongo/, [60, 61]],
  [/timbal/, [65, 66]], [/agogo/, [67, 68]], [/clave/, [75]], [/wood ?block|block/, [76, 77]], [/guiro/, [73, 74]],
  [/cuica/, [78, 79]], [/triangle/, [81, 80]], [/whistle/, [71, 72]], [/vibra ?slap/, [58]], [/cym/, [49, 57, 55]], [/perc/, [67, 68, 76, 77]],
];
// Notes for sounds the rules don't name, in this order.
const FREE_DRUMS = [67, 68, 76, 77, 73, 74, 78, 79, 80, 81, 71, 72, 58, 65, 66, 69, 82, 83, 84, 85, 86, 87];

export const GM_DRUMS = {
  35: 'Acoustic Bass Drum', 36: 'Bass Drum 1', 37: 'Side Stick', 38: 'Acoustic Snare', 39: 'Hand Clap',
  40: 'Electric Snare', 41: 'Low Floor Tom', 42: 'Closed Hi-Hat', 43: 'High Floor Tom', 44: 'Pedal Hi-Hat',
  45: 'Low Tom', 46: 'Open Hi-Hat', 47: 'Low-Mid Tom', 48: 'Hi-Mid Tom', 49: 'Crash Cymbal 1', 50: 'High Tom',
  51: 'Ride Cymbal 1', 52: 'Chinese Cymbal', 53: 'Ride Bell', 54: 'Tambourine', 55: 'Splash Cymbal',
  56: 'Cowbell', 57: 'Crash Cymbal 2', 58: 'Vibraslap', 59: 'Ride Cymbal 2', 60: 'Hi Bongo', 61: 'Low Bongo',
  62: 'Mute Hi Conga', 63: 'Open Hi Conga', 64: 'Low Conga', 65: 'High Timbale', 66: 'Low Timbale',
  67: 'High Agogo', 68: 'Low Agogo', 69: 'Cabasa', 70: 'Maracas', 71: 'Short Whistle', 72: 'Long Whistle',
  73: 'Short Guiro', 74: 'Long Guiro', 75: 'Claves', 76: 'Hi Wood Block', 77: 'Low Wood Block',
  78: 'Mute Cuica', 79: 'Open Cuica', 80: 'Mute Triangle', 81: 'Open Triangle', 82: 'Shaker', 83: 'Jingle Bell',
  84: 'Bell Tree', 85: 'Castanets', 86: 'Mute Surdo', 87: 'Open Surdo',
};

// GM programs (1-128) guessed from a melodic sound's name (then its plug-in's and group's), first
// match wins; none: no program change.
const PROGRAM_GUESS = [
  [/synth ?bass|sub ?bass|\b(303|sh-?101|moog) ?bass|bass ?synth|atm bass/, 39], [/slap/, 37], [/fretless/, 36],
  [/upright|acoustic bass|double bass/, 33], [/bass/, 34],
  [/nylon/, 25], [/guitar|gtr/, 28],
  [/\be\.? ?piano|electric piano|rhodes|wurl|\bep\b/, 5], [/piano|grand/, 1], [/clavinet|\bclav\b/, 8], [/organ|hammond|b-?3/, 17],
  [/vibe|vibraphone/, 12], [/marimba/, 13], [/glock/, 10], [/tubular|chime/, 15],
  [/choir|aah|vox|voice|vocal/, 53], [/pizz/, 46], [/fiddle|violin/, 41], [/cello/, 43], [/synth ?str|analog(ue)? str/, 51],
  [/string|\bstr\b/, 49], [/orch(estra)? ?hit|\bstab/, 56], [/synth ?brass/, 63], [/brass|horn|trumpet|trombone/, 62],
  [/sax/, 66], [/flute/, 74], [/pan ?pipe/, 76], [/sitar/, 105], [/steel ?drum/, 115],
  [/pad|atmo|ambien|drone|swoosh/, 90], [/lead|saw|sqwauk|shriek|lazer|laser/, 82], [/square/, 81], [/pluck/, 46],
  [/arp|seq/, 82],
];

const guessProgram = (...names) => {
  for (const name of names) {
    const n = (name || '').toLowerCase();
    if (!n) continue;
    for (const [re, p] of PROGRAM_GUESS) if (re.test(n)) return p;
  }
  return null;
};

// Decide, sound by sound, how each one comes across. Returns one entry per sound that plays a note:
// { g, slot, key, name, kind: 'drum' | 'melodic' | 'kit', drum?, program? }.
export function planSounds(proj) {
  const plan = [];
  for (const [g, group] of proj.groups.entries()) {
    const played = new Map();                      // slot -> Set of notes
    for (const pat of group.patterns) for (const n of pat.notes) {
      if (!played.has(n.slot)) played.set(n.slot, new Set());
      played.get(n.slot).add(n.note);
    }
    const taken = new Set();
    const drums = [];
    for (const [slot, notes] of [...played].sort((a, b) => a[0] - b[0])) {
      const s = group.sounds[slot] ?? { name: '', samples: [], plugin: '' };
      const name = s.name || `Sound ${slot + 1}`;
      const key = `${g}:${slot}`;
      const base = { g, slot, key, name, group: group.name || group.label, plugin: s.plugin, samples: s.samples };
      if (/battery/i.test(s.plugin)) { plan.push({ ...base, kind: 'kit' }); continue; }
      const n = name.toLowerCase().replace(/[_-]/g, ' ');
      const loop = /\[\d+\]/.test(name);          // "Conga01 [100]": a loop at 100 BPM, often played across the keys
      const drumName = !s.plugin && !loop && DRUM_GUESS.some(([re]) => re.test(n));
      const pitched = notes.size > 2 || (notes.size === 2 && !notes.has(PAD_NOTE));
      // A one-shot sampler sound played only on its pad still counts as an instrument when its
      // name says so ("Lead Voltisken", "Drone Tribalism 1", "Guitar Euphoria").
      const named = !drumName && guessProgram(s.name) != null;
      if (!drumName && (s.plugin || loop || pitched || named)) {
        const synth = /massive|monark|reaktor|prism|razor|fm8|absynth|bass station|retro machines/i.test(s.plugin);
        plan.push({ ...base, kind: 'melodic', program: loop ? null : guessProgram(s.name, s.plugin, group.name) ?? (synth ? 82 : null) });
        continue;
      }
      drums.push(base);
    }
    // Drum notes: named sounds first, in pad order; then the rest get free notes.
    const later = [];
    for (const d of drums) {
      const n = d.name.toLowerCase().replace(/[_-]/g, ' ');
      const rule = DRUM_GUESS.find(([re]) => re.test(n));
      const note = rule && (rule[1].find((x) => !taken.has(x)) ?? rule[1][0]);
      if (note == null) { later.push(d); continue; }
      taken.add(note);
      plan.push({ ...d, kind: 'drum', drum: note, guessed: true });
    }
    for (const d of later) {
      const note = FREE_DRUMS.find((x) => !taken.has(x)) ?? 75;
      taken.add(note);
      plan.push({ ...d, kind: 'drum', drum: note, guessed: false });
    }
  }
  return plan.sort((a, b) => a.g - b.g || a.slot - b.slot);
}

// The order the song plays: [{ name, clips: [{ group, pattern }] }].
// layout 'scenes': each scene that plays something, once, in order (patterns in no scene are left
// out). layout 'patterns': every pattern with notes, row by row: first each group's pattern 1
// together, then each group's pattern 2, and so on.
export function songOrder(proj, layout = 'scenes') {
  const has = (g, p) => proj.groups[g]?.patterns[p]?.notes.length > 0;
  if (layout === 'scenes') {
    const used = (proj.scenes ?? []).filter((s) => s.clips.some((c) => has(c.group, c.pattern)));
    if (used.length) return used;
  }
  const out = [];
  const rows = Math.max(0, ...proj.groups.map((g) => g.patterns.length));
  for (let p = 0; p < rows; p++) {
    const clips = proj.groups.map((_, g) => ({ group: g, pattern: p })).filter((c) => has(c.group, c.pattern));
    if (clips.length) out.push({ name: `Patterns ${p + 1}`, clips });
  }
  return out;
}

// Patterns with notes that no scene plays.
export function patternsOutsideScenes(proj) {
  const inScene = new Set((proj.scenes ?? []).flatMap((s) => s.clips.map((c) => `${c.group}:${c.pattern}`)));
  const out = [];
  proj.groups.forEach((g, gi) => g.patterns.forEach((p, pi) => {
    if (p.notes.length && !inScene.has(`${gi}:${pi}`)) out.push(`${g.name || g.label} ${p.name}`);
  }));
  return out;
}

// A pattern's length in ticks. When the reader found none (0), use its last note's start,
// rounded up to whole bars, so no notes are cut.
function patLength(pat) {
  if (pat.length) return pat.length;
  const bar = TICKS_PER_BEAT * 4;
  const last = Math.max(0, ...pat.notes.map((e) => e.pos));
  return Math.max(bar, Math.ceil((last + 1) / bar) * bar);
}

export function projectToMidi(proj, opts = {}) {
  const warnings = [];
  const plan = planSounds(proj);
  const map = opts.map ?? {};
  const choice = (x) => {
    const m = map[x.key];
    if (m && m.drum != null) return { kind: 'drum', drum: m.drum };
    if (m && 'program' in m) return { kind: 'melodic', program: m.program };
    return x;
  };

  const tracks = [];
  const trackOf = new Map();                       // sound key -> { track, note? }
  let channel = 0, melodic = 0;
  const nextChannel = () => { channel = channel % 16 + 1; if (channel === DRUM_CH) channel++; return channel; };
  for (const x of plan) {
    const c = choice(x);
    if (c.kind !== 'melodic') continue;
    melodic++;
    const p = c.program ?? null;
    trackOf.set(x.key, { track: tracks.length });
    tracks.push({
      key: x.key, g: x.g, name: `${x.group} ${x.name}${p ? ` (${GM_NAMES[p - 1]})` : ''}`, ch: nextChannel(), program: p ? p - 1 : null, gmProgram: p,
      events: [], kind: 'melodic', sounds: [x],
    });
  }
  if (melodic > 15) warnings.push(`${melodic} melodic sounds but MIDI has 15 channels besides drums, so some tracks share a channel.`);
  proj.groups.forEach((group, g) => {
    const hits = plan.filter((x) => x.g === g && choice(x).kind !== 'melodic');
    if (!hits.length) return;
    const t = { key: `drums:${g}`, g, name: `${group.name || group.label} drums`, ch: DRUM_CH, program: null, events: [], kind: 'drums', sounds: [] };
    for (const x of hits) {
      const c = choice(x);
      trackOf.set(x.key, { track: tracks.length, note: c.kind === 'kit' ? null : c.drum });
      t.sounds.push({ ...x, drum: c.kind === 'kit' ? null : c.drum });
    }
    tracks.push(t);
  });

  // Events, scene by scene.
  let layout = opts.layout === 'patterns' ? 'patterns' : 'scenes';
  let order = songOrder(proj, layout);
  if (layout === 'scenes' && !(proj.scenes ?? []).some((sc) => sc.clips.length)) {
    layout = 'patterns';
    warnings.push('No scenes play anything, so every pattern plays instead, pattern row by pattern row.');
  } else if (layout === 'scenes') {
    const left = patternsOutsideScenes(proj);
    if (left.length) warnings.push(`${left.length} pattern${left.length > 1 ? 's' : ''} with notes ${left.length > 1 ? 'are' : 'is'} in no scene and ${left.length > 1 ? 'were' : 'was'} left out (${left.slice(0, 6).join(', ')}${left.length > 6 ? ' …' : ''}). Choose "Every pattern" to include them.`);
  }
  // Mutes (the preview grid's): opts.muted(sectionIndex, trackKey) -> true leaves those notes out.
  const muted = typeof opts.muted === 'function' ? opts.muted : () => false;
  const markers = [];
  const sections = [];
  let tick = 0, pitchedHits = 0;
  for (const [si, scene] of order.entries()) {
    const pats = scene.clips.map((c) => ({ c, pat: proj.groups[c.group]?.patterns[c.pattern] })).filter((x) => x.pat);
    const len = Math.max(TICKS_PER_BEAT * 4, ...pats.map((x) => patLength(x.pat)));
    markers.push({ tick, text: scene.name });
    const cells = {};                              // track key -> { pattern, name } that feeds it here
    sections.push({ name: scene.name, tick, len, cells });
    for (const { c, pat } of pats) {
      const plen = patLength(pat);
      for (const e of pat.notes) {
        const tr = e.pos < plen && trackOf.get(`${c.group}:${e.slot}`);
        if (tr) cells[tracks[tr.track].key] ??= { pattern: c.pattern, name: pat.name };
      }
      for (let rep = 0; rep < len; rep += plen) {
        for (const e of pat.notes) {
          if (e.pos >= plen || rep + e.pos >= len) continue;
          const tr = trackOf.get(`${c.group}:${e.slot}`);
          if (!tr) continue;
          const t = tracks[tr.track];
          if (muted(si, t.key)) continue;
          let note = e.note;
          if (t.kind === 'drums' && tr.note != null) {
            if (e.note !== PAD_NOTE) pitchedHits++;
            note = tr.note;
          }
          const dur = Math.min(Math.max(1, e.len), len - rep - e.pos);
          t.events.push({ tick: tick + rep + e.pos, dur: Math.max(1, dur), note, vel: Math.max(1, Math.min(127, e.vel)) });
        }
      }
    }
    tick += len;
  }
  if (pitchedHits) warnings.push(`${pitchedHits} drum hits were played at another pitch in Maschine; on the drum track they play their sound's one GM note.`);
  const out = tracks.filter((t) => t.events.length);
  const smf = writeSMF({ ppq: TICKS_PER_BEAT, tempo: proj.tempo, name: opts.name ?? (proj.name || 'Maschine project'), markers, end: tick, tracks: out });
  // allTracks: every track that has notes somewhere in the song, muted or not (for the grid).
  const allTracks = tracks.filter((t) => sections.some((sc) => sc.cells[t.key]));
  return { smf, tracks: out, allTracks, sections, warnings, order, layout, beats: tick / TICKS_PER_BEAT, ppq: TICKS_PER_BEAT };
}
