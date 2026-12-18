// MIDI2Rhythm base packs (Advanced): another Circuit Rhythm pack in place of RhythmInstGM, and
// another drum pack beside RhythmDrumGM and RhythmLatinGM. Neither has the RhythmGM sample
// lists, so this reads what it can from the pack itself:
// - a base pack is used slot for slot like RhythmInstGM: slot N plays GM program N (1-112),
//   at the root note at the end of its name ("Grand Piano C4"; C4 when there is none). If its
//   slots 113-128 hold samples, they are offered as a kit.
// - a drum pack is read as kits of 16 slots (1-16, 17-32 ...). Each sample's GM drum note is
//   guessed from its name (Kick, Snare, Open Hat, Conga Lo ...), or else taken from the
//   RhythmDrumGM row at the same place in the kit (Kick, Snare, Rim/clap, Closed hat ...).

// Name keywords -> GM drum note. The first match wins, so the narrower words come first.
const DRUM_WORDS = [
  [/open\s*h|\boh\b|hat\s*open/, 46],
  [/pedal/, 44],
  [/hi-?\s*hat|\bhh\b|\bch\b|closed|hat\b/, 42],
  [/kick|\bbd\b|bass\s*drum/, 36],
  [/clap/, 39],
  [/rim|stick|\brs\b/, 37],
  [/snare|\bsd\b/, 38],
  [/ride\s*bell|\bbell\b/, 53],
  [/ride/, 51],
  [/china/, 52],
  [/splash/, 55],
  [/crash|cym/, 49],
  [/tom.*(lo|low|floor)|(lo|low)\s*tom|floor/, 41],
  [/tom.*(hi|high)|(hi|high)\s*tom/, 50],
  [/tom/, 45],
  [/cowbell/, 56],
  [/tamb/, 54],
  [/conga.*(mute|mt)/, 62],
  [/conga.*(lo|low)/, 64],
  [/conga/, 63],
  [/bongo.*(lo|low)/, 61],
  [/bongo/, 60],
  [/timbale.*(lo|low)/, 66],
  [/timbale/, 65],
  [/agogo.*(lo|low)/, 68],
  [/agogo/, 67],
  [/cabasa/, 69],
  [/maraca/, 70],
  [/whistle/, 71],
  [/guiro/, 73],
  [/clave/, 75],
  [/wood\s*bl|block/, 76],
  [/cuica/, 78],
  [/triangle/, 81],
  [/shak/, 82],
  [/castanet/, 85],
  [/surdo/, 87],
];

// fallback: the note to use when the name says nothing (the RhythmDrumGM row's note).
export function guessDrumNote(name, fallback = 36) {
  const n = String(name || '').toLowerCase();
  for (const [re, note] of DRUM_WORDS) if (re.test(n)) return note;
  return fallback;
}

// "007 Std Kick", "Std Kick" -> "Std Kick"
const clean = (name) => String(name || '').replace(/^\s*\d+\s+/, '').trim();

// The kits of a pack: every block of 16 slots with at least one named sample.
// rowNotes: the 16 GM notes of a RhythmDrumGM kit, row by row (the fallback guesses).
// Returns [{ block (0-7), label, entries: 16 x { slot, name, note, empty } }].
export function packKits(index, rowNotes, { blocks = [0, 1, 2, 3, 4, 5, 6, 7] } = {}) {
  const kits = [];
  for (const b of blocks) {
    const samples = index.samples.slice(b * 16, b * 16 + 16);
    if (!samples.some((s) => s?.name)) continue;
    const names = samples.map((s) => clean(s?.name));
    const firsts = new Set(names.filter(Boolean).map((n) => n.split(/\s+/)[0]));
    const label = firsts.size === 1 && names.filter(Boolean).length > 1 ? [...firsts][0] : `Slots ${b * 16 + 1}–${b * 16 + 16}`;
    const entries = names.map((name, i) => ({
      slot: i,
      name: name || `(empty ${b * 16 + i + 1})`,
      short: name ? (firsts.size === 1 ? name.replace(/^\S+\s+/, '') || name : name) : '(empty)',
      note: name ? guessDrumNote(name, rowNotes[i] ?? 36) : -100,   // an empty slot is never the nearest sound
      empty: !name,
    }));
    kits.push({ block: b, label, entries });
  }
  return kits;
}

// Is this pack a Circuit Rhythm pack with the 128 sample slots the converter needs?
export function checkRhythmPack(pack, fileName) {
  const idx = pack.index;
  if (/\.circuittrackspack$/i.test(fileName) || /tracks/i.test(idx.product ?? '')) {
    throw new Error(`${fileName} is a Circuit Tracks pack. A base pack for MIDI2Rhythm must be a Circuit Rhythm pack (.circuitrhythmpack).`);
  }
  if (!Array.isArray(idx.samples) || idx.samples.length !== 128) {
    throw new Error(`${fileName} doesn't have the 128 sample slots of a Circuit Rhythm pack.`);
  }
}

// What a base pack offers: counts for the status line.
export function describeBase(index) {
  const inst = index.samples.slice(0, 112);
  const named = inst.filter((s) => s?.name).length;
  const withRoot = inst.filter((s) => /[A-G][#b]?-?\d\s*$/.test(s?.name || '')).length;
  const kitSlots = index.samples.slice(112).filter((s) => s?.name).length;
  return { named, withRoot, kitSlots };
}
