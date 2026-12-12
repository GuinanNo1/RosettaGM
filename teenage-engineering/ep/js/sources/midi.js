// MIDI2EP source: a Standard MIDI File (novation/circuit/js/midifile.js parseMidi) -> the EP writer's
// song model (epwriter.js).
//
// - Each melodic part (a track/channel pair with notes) plays one EP_GM instrument
//   (teenage-engineering/ep/data/epgm-manifest.json): the part's own GM program unless opts.programs says
//   otherwise (a program 1-128, or null to leave the part out). One key-mode pad per part, each
//   note at its real pitch (EP_GM sounds have root 60) and held for its length.
// - The drum channel (10), from every track that uses it, becomes one drum track with one EP_GM
//   kit (teenage-engineering/ep/data/epgm-drums.json, 16 sounds): the kit its program change picks (GS kit
//   numbers), or opts.kit. One one-shot pad per kit sound the song plays; a drum note the kit
//   lacks plays the nearest sound of its kind (drumMap).
// - Level, pan and reverb send from the part's controllers 7 (times 11, expression), 10 and 91
//   (at REVERB_SCALE) as they are when its first note plays (GM defaults: 100, centre, 40).
// - The song is cut into sections of opts.sectionBars bars of its own meter (default: the shortest
//   of 8, 16 and 32 that fits the EP's 98 song positions); identical sections share one EP scene.
//   The EP counts 4/4 bars, so in other meters a section is rounded up to whole EP bars as well
//   (12/8: an even number of bars, 2 bars = 3 EP bars), and scenes start on the song's bar lines.
// - Groups: melodic parts alternate A and B, drums go to C (D takes what doesn't fit).
import { drumMap } from '../../../../novation/circuit/js/m2r/engine.js';
import { collapsedNote, barQuarters, barsPerWhole, isFourFour, meterName } from '../../../../novation/circuit/js/midifile.js?v=20261212meter';

export const DEFAULT_REVERB = 40;
// GM files often send 127 to the reverb, which a GS synth plays as a moderate wash, not the
// soaked sound a full Circuit send gives on the EP. At half, Le Freak and Genius of Love on Ian's
// EP-40 (4 Dec 2026) wanted about 15% less reverb; the group FX amount goes with the square root
// of the send, so 0.5 x 0.85^2 = 0.36.
export const REVERB_SCALE = 0.36;
const SECTION_CHOICES = [8, 16, 32];        // 8 bars by default: fewer, longer scenes are easier to edit on the EP
const MAX_POSITIONS = 98;            // song positions, leaving one for the writer's silent tail

// opts: { gm: { instruments, load(inst) }, drums: { kits, load(sound) }, programs: { [part id]:
// program | null }, kit: kit index, sectionBars: 'auto' | n, name }
export function midiSong(midi, opts = {}) {
  const warnings = [];
  const col = collapsedNote(midi);
  if (col) warnings.push(col);
  const ppq = midi.ppq;
  const sig = midi.timeSig;
  const bar = ppq * barQuarters(sig);                     // one bar of the song's meter
  const unit = barsPerWhole(sig, 4);                      // fewest song bars that fill whole EP bars
  const tracks = [], sounds = [], hits = [], parts = [];
  const soundOf = new Map();                              // key -> sound index
  const addSound = (key, make) => { if (!soundOf.has(key)) { soundOf.set(key, sounds.length); sounds.push(make()); } return soundOf.get(key); };
  const mix = (s) => {
    const cc = s.cc ?? {};
    const level = Math.round(((cc[7] ?? 100) * (cc[11] ?? 127)) / 127);
    return { level, pan: cc[10] ?? 64, reverb: Math.round((cc[91] ?? DEFAULT_REVERB) * REVERB_SCALE), delay: 0, length: 127 };
  };

  // Melodic parts.
  let left = 0;
  for (const s of midi.sources.filter((x) => !x.isDrum)) {
    const asked = opts.programs?.[s.id];
    const program = asked === undefined ? s.program + 1 : asked;
    const inst = program != null ? opts.gm?.instruments?.find((i) => i.program === program) : null;
    parts.push({ id: s.id, name: s.name, channel: s.channel + 1, drum: false, program: program ?? null, own: s.program + 1, notes: s.notes.length, range: s.range });
    if (!inst) {
      // Kept as an empty track, so the page can offer it an instrument again.
      if (program != null) left += s.notes.length;
      tracks.push({ name: `${s.name}: left out`, ...mix(s), mono: false, kind: 'midi', program: null, part: s.id });
      continue;
    }
    const sound = addSound(`gm:${inst.program}`, () => ({ name: `EP_GM ${String(inst.program).padStart(3, '0')} ${inst.name}`, gm: inst.program, load: () => opts.gm.load(inst) }));
    const track = tracks.length;
    tracks.push({ name: `${s.name}: ${inst.name}`, ...mix(s), mono: false, kind: 'midi', program: inst.program, part: s.id });
    for (const n of s.notes) hits.push({ track, sound, tick: n.tick, note: n.note, vel: n.vel, dur: n.dur });
  }
  if (left) warnings.push(`${left} notes of parts without an EP_GM instrument were left out.`);

  // Drums: every drum part on one track, one kit.
  const drumParts = midi.sources.filter((x) => x.isDrum);
  if (drumParts.length && opts.drums?.kits?.length) {
    const kits = opts.drums.kits;
    const own = drumParts[0].program;
    const k = opts.kit ?? Math.max(0, kits.findLastIndex((x) => x.gs_program <= own));
    const kit = kits[k] ?? kits[0];
    const map = drumMap(kit.sounds);
    const off = opts.programs?.drums === null;
    parts.push({ id: 'drums', name: 'Drums', channel: 10, drum: true, kit: kits.indexOf(kit), notes: drumParts.reduce((n, s) => n + s.notes.length, 0) });
    const track = tracks.length;
    const loudest = drumParts.reduce((a, b) => (b.notes.length > a.notes.length ? b : a));
    tracks.push({ name: off ? 'Drums: left out' : `Drums: ${kit.name} kit`, ...mix(loudest), mono: false, kind: 'drum', kit: off ? null : kit.name, part: 'drums' });
    if (!off) {
      for (const s of drumParts) {
        for (const n of s.notes) {
          const i = map(n.note);
          const snd = kit.sounds[i];
          const sound = addSound(`kit:${kit.name}:${i}`, () => ({ name: `${kit.name} ${snd.hit}`, load: () => opts.drums.load(snd) }));
          hits.push({ track, sound, tick: n.tick, note: null, vel: n.vel });
        }
      }
    }
  } else if (drumParts.length) warnings.push('The EP_GM drum kits could not be loaded, so the drums were left out.');

  if (!isFourFour(sig)) {
    const eg = Math.max(8, unit);
    warnings.push(`The song is in ${meterName(sig)}. Scenes start on its bar lines and last a whole number of its bars; the EP counts 4/4 bars, so ${eg} bars of ${meterName(sig)} show as a ${eg * barQuarters(sig) / 4}-bar EP pattern.`);
  }
  if (midi.timeSigChanges) warnings.push(`The time signature changes ${midi.timeSigChanges} time${midi.timeSigChanges > 1 ? 's' : ''}; scenes follow the first one (${meterName(sig)}), so later bar lines may fall inside a scene.`);
  if (midi.tempoChanges) warnings.push(`The song changes tempo ${midi.tempoChanges} times; the EP project plays at the first tempo (${Math.round(midi.tempo)} BPM).`);

  // Start at the bar of the first note.
  hits.sort((a, b) => a.tick - b.tick || a.track - b.track);
  const first = hits.length ? Math.floor(hits[0].tick / bar) * bar : 0;
  // Onto the EP's grid (96 ticks per beat) first, so that a note just before a section's end
  // doesn't round onto the next section's first tick inside this one.
  const grid = ppq / 96;
  for (const h of hits) h.tick = Math.round((h.tick - first) / grid) * grid;
  const end = hits.reduce((m, h) => Math.max(m, h.tick + 1), 0);

  // Sections: the shortest length that fits the song positions; identical sections share a scene.
  const asked = Number(opts.sectionBars) || null;
  let sections = [];
  const whole = (n) => Math.ceil(n / unit) * unit;       // round up to whole EP bars
  for (const bars of asked ? [whole(asked)] : [...new Set(SECTION_CHOICES.map(whole))]) {
    const len = bars * bar;
    const count = Math.max(1, Math.ceil(end / len));
    const ids = new Map();
    sections = [];
    for (let i = 0; i < count; i++) {
      const t0 = i * len;
      const key = hits.filter((h) => h.tick >= t0 && h.tick < t0 + len)
        .map((h) => `${h.track},${h.sound},${h.tick - t0},${h.note},${h.vel},${h.dur ?? ''}`).join(';');
      if (!ids.has(key)) ids.set(key, ids.size);
      sections.push({ id: ids.get(key), label: `Bars ${i * bars + 1}-${(i + 1) * bars}`, tick: t0, length: len, bars });
    }
    if (sections.length <= MAX_POSITIONS || bars >= whole(SECTION_CHOICES.at(-1))) break;
  }

  // barTicks: one bar of the song's meter, for the page's bar numbers (the EP itself counts 4/4).
  const song = { name: opts.name ?? 'MIDI song', tempo: midi.tempo, ppq, barTicks: bar, tracks, sounds, hits, sections, fxOff: false };
  // Per track, for the page's pickers: { track, part, program | kit, notes }.
  const midiInfo = tracks.map((t, i) => {
    const p = parts.find((x) => x.id === t.part);
    return { track: i, part: t.part, drum: t.kind === 'drum', program: p.drum ? null : p.program, kit: p.drum ? (t.kit == null ? null : p.kit) : undefined, notes: p.notes };
  });
  return { song, parts, midi: midiInfo, warnings, sectionBars: sections[0]?.bars ?? 8, scenes: new Set(sections.map((s) => s.id)).size };
}

// Groups: melodic tracks alternate A and B, drums in C.
export function midiGroups(song) {
  let m = 0;
  return song.tracks.map((t) => (t.kind === 'drum' ? 2 : m++ % 2));
}
