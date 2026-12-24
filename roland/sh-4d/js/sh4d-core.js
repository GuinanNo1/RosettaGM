// Roland SH-4d backup (SH4d.svd) reader and pattern writer, shared by MIDI2SH4d and SH4d2MIDI
// (and roland/sh-4d/tests/sh4d_check.mjs). Format: roland/sh-4d/docs/sh4d-file-format.md.
// Parts 0-3 are the synth parts, part 4 the rhythm part (same step layout; notes 36-62 are its
// instruments, GM-style: 36 kick, 38 snare, 42 closed hat ...).
import { stepsPerBar } from '../../../novation/circuit/js/midifile.js';

export const VERSION = '0.7.2';
export const PATTERNS = 128;
export const REC = 18988;           // PRFd record size
const STEPS_AT = 0x92c, STEP = 52, PART_STEPS = 64 * STEP;
const TONE_AT = 0x38, TONE_BLOCK = 0x58;
const LEN_AT = 0x8b2, LEN_BLOCK = 24;
const CHAIN_AT = 0x2d;
export const TIE = 101;             // gate value that ties a note into the next step
export const MAX_NOTES = 8;
export const RHYTHM = 4, PARTS = 5;
export const DRUM_LO = 36, DRUM_HI = 62;
const DEFAULT_TAIL = [0xff, 0xff, 0xff, 0xff, 0, 0, 0, 0, ...Array(8).fill(100), ...Array(12).fill(0)];

export const slotName = (i) => `${Math.floor(i / 16) + 1}-${String((i % 16) + 1).padStart(2, '0')}`;

// ---------- Tone list (roland/sh-4d/data/sh4d-tones.json) ----------
// tones = the parsed JSON. Returns a lookup with every preset as { group, name, cat, msb, lsb, pc }.
// sh4dgm: user tones 001-128 hold the SH4dGM bank (their ▶ plays its recordings, audio/sh4dgm/).
export function toneIndex(tones, userNames = [], sh4dgm = false) {
  const all = [], byKey = new Map(), byName = new Map();
  for (const g of tones.groups) for (const [name, cat, lsb, pc] of g.tones) {
    const t = { group: g.name, name, cat: tones.categories[cat] ?? '', msb: 88, lsb, pc };
    all.push(t); byKey.set(`88.${lsb}.${pc}`, t); if (!byName.has(name)) byName.set(name, t);
  }
  const user = userNames.map((name, i) => ({ group: 'User tones', name: name.startsWith(`${String(i + 1).padStart(3, '0')} `) ? name : `${String(i + 1).padStart(3, '0')} ${name}`, cat: 'User', msb: 87, lsb: i >> 7, pc: i & 127, sh4dgm: sh4dgm && i < 128 }));
  for (const t of user) byKey.set(`87.${t.lsb}.${t.pc}`, t);
  const kits = (tones.kits ?? []).map((name, pc) => ({ group: 'Rhythm kits', name, cat: 'Kit', msb: 86, lsb: 64, pc }));
  for (const t of kits) byKey.set(`86.64.${t.pc}`, t);
  const groups = [...tones.groups.map((g) => g.name), ...(user.length ? ['User tones'] : [])];
  const find = (group, name) => all.find((t) => t.group === group && t.name === name) ?? null;
  const gm = (tones.gm?.tones ?? []).map(([, group, name]) => find(group, name));
  const gmPoly = (tones.gm?.poly ?? []).map(([program, group, name]) => ({ program, tone: find(group, name) })).filter((p) => p.tone);
  const gmKits = (tones.gm?.kits ?? []).map(([program, gsName, name]) => ({ program, gsName, kit: kits.find((k) => k.name === name) ?? null })).filter((k) => k.kit);
  return {
    all, user, groups, kits, gm, gmKits, gmPoly,
    inGroup: (g) => (g === 'User tones' ? user : all.filter((t) => t.group === g)),
    get: (msb, lsb, pc) => byKey.get(`${msb}.${lsb}.${pc}`) ?? null,
    byName: (n) => byName.get(n) ?? null,
  };
}
export const toneLabel = (t) => (t ? `${t.name} (${t.group})` : 'Unknown tone');

// SH4dGM (roland/sh-4d/data/sh4d-gm.json, passed to toneIndex as tones.gm): the default preset for each
// General MIDI program and the preset kit for each GS drum kit program.
// chordal: the part plays chords, so a Synth Lead or Synth Bass pick (often mono) gives way to the map's
// poly tone for that range of programs (13 Dec 2026: Blue Monday's chords on a mono lead lost notes).
const MONO_CATS = new Set(['Synth Lead', 'Synth Bass']);
export function gmTone(idx, program, chordal = false) {
  const t = idx.gm[program] ?? idx.all[0];
  if (!chordal || !MONO_CATS.has(t.cat)) return t;
  return idx.gmPoly?.filter((p) => p.program <= program).pop()?.tone ?? t;
}
// A source's default tone: its GM program's pick, poly when it plays chords (source.chordal).
export const sourceTone = (idx, s) => gmTone(idx, s.program, s.chordal ??= isChordal(s.notes));

// Is a part's line chordal (notes sounding together)? notes: [{ tick, dur }]. True when more than a tenth
// of the notes start while another note of the line still sounds or at the same tick.
export function isChordal(notes) {
  if (!notes?.length) return false;
  const s = [...notes].sort((a, b) => a.tick - b.tick);
  let over = 0, end = -1, endTick = -1;
  for (let i = 0; i < s.length; i++) {
    if (i && (s[i].tick === s[i - 1].tick || s[i].tick < end)) over++;
    if (s[i].tick + s[i].dur > end) { end = s[i].tick + s[i].dur; endTick = s[i].tick; }
  }
  return endTick >= 0 && over > s.length * 0.1;
}

export const gmKit = (idx, program = 0) => idx.gmKits.filter((k) => k.program <= program).pop()?.kit ?? idx.kits[0] ?? null;
// GS drum kit program for an SH-4d kit (SH4dGM reverse map), or null if it isn't in the map.
export const kitProgram = (idx, t) => (t ? idx.gmKits.find((k) => k.kit === t)?.program ?? null : null);

// SH-4d tone category -> a General MIDI program for SH4d2MIDI.
const CAT_GM = { Bell: 14, 'Synth Bass': 38, 'Synth Lead': 81, 'Synth Brass': 62, 'Synth Pad/Str': 89, 'Synth PolyKey': 4, 'Synth FX': 99, 'Synth Seq/Pop': 81, Pulsating: 90, Hit: 55, User: 81 };
export function gmProgram(t, idx) {
  if (!t) return 81;
  if (t.sh4dgm) return t.pc;                   // SH4dGM user tone n = GM program n
  const back = idx ? idx.gm.indexOf(t) : -1;   // the first GM program SH4dGM maps to this tone
  if (back >= 0) return back;
  const n = t.name.toLowerCase();
  if (/organ/.test(n)) return 16;
  if (/piano/.test(n)) return 0;
  if (/e\.?piano|\bep\b/.test(n)) return 4;
  if (/clav/.test(n)) return 7;
  if (/marimba/.test(n)) return 12;
  if (/guitar|gtr/.test(n)) return 27;
  if (/string/.test(n)) return 48;
  if (/flut/.test(n)) return 73;
  return CAT_GM[t.cat] ?? 81;
}

// ---------- Backup file ----------
export function readSvd(buf) {
  const u8 = new Uint8Array(buf);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const tag = (o) => String.fromCharCode(...u8.subarray(o, o + 4));
  if (u8.length < 0x100 || tag(2) !== 'SVD5') throw new Error("This isn't an SH-4d backup (no SVD5 header).");
  const chunks = {};
  for (let o = 0x10; o < 0x70; o += 16) chunks[tag(o)] = { at: dv.getUint32(o + 8, true), size: dv.getUint32(o + 12, true) };
  const p = chunks.PRFd;
  if (!p || dv.getUint32(p.at, true) !== PATTERNS || dv.getUint32(p.at + 4, true) !== REC) throw new Error('Unexpected SH-4d backup layout (pattern chunk).');
  const userNames = [];
  const c = chunks.PATc;
  if (c && c.size >= 16 + 256 * 0x800) for (let i = 0; i < 256; i++) userNames.push(ascii(u8, c.at + 16 + i * 0x800 + 16, 16));
  const sys = chunks.SYSd?.at;
  return { u8, base: p.at + 0x10, patc: c && c.size >= 16 + 256 * 0x800 ? c.at : null, userNames, sysChain: sys != null ? sys + 0x3f : null, chainOn: sys != null && u8[sys + 0x3f] === 1 };
}
const ascii = (u8, o, n) => String.fromCharCode(...u8.subarray(o, o + n)).replace(/\0/g, ' ').trimEnd();

export function readPattern(svd, i) {
  const { u8 } = svd, r = svd.base + i * REC;
  const parts = [];
  for (let k = 0; k < PARTS; k++) {
    const tb = r + TONE_AT + k * TONE_BLOCK;
    const len = u8[r + LEN_AT + k * LEN_BLOCK + 2] + 1;
    const steps = [];
    for (let s = 0; s < 64; s++) {
      const o = r + STEPS_AT + k * PART_STEPS + s * STEP, notes = [];
      for (let j = 0; j < MAX_NOTES; j++) if (u8[o + j] !== 0xff) notes.push({ note: u8[o + j], vel: u8[o + 8 + j], gate: u8[o + 16 + j] });
      steps.push(notes);
    }
    parts.push({ msb: u8[tb + 2], lsb: u8[tb + 3], pc: u8[tb + 4], len, steps });
  }
  const tempo = (u8[r + 0x12] | (u8[r + 0x13] << 8)) / 100;
  // Pattern chain (firmware 2.00): +0x2D Chain Length (0 = OFF, 1-128, in rhythm-part cycles),
  // +0x2E Next Pattern (0 = NEXT, else slot + 1). Rhythm part length: 5th length block.
  const chain = { len: u8[r + CHAIN_AT], next: u8[r + CHAIN_AT + 1] ? u8[r + CHAIN_AT + 1] - 1 : (i + 1) % PATTERNS };
  return { slot: i, name: ascii(u8, r, 16), tempo, parts, chain, rhythmLen: u8[r + LEN_AT + 4 * LEN_BLOCK + 2] + 1 };
}

// Notes of one part as { step, dur (in steps), note, vel }, with tied steps joined.
export function partNotes(part) {
  const out = [], open = new Map();               // note -> event still tied
  for (let s = 0; s < part.len; s++) {
    const next = new Map();
    for (const { note, vel, gate } of part.steps[s]) {
      let e = open.get(note);
      if (e) { e.dur += 1; open.delete(note); }
      else { e = { step: s, dur: 1, note, vel }; out.push(e); }
      if (gate >= TIE && s < part.len - 1) next.set(note, e);
      else e.dur += Math.min(100, gate) / 100 - 1;
    }
    open.clear(); for (const [n, e] of next) open.set(n, e);   // a tie with no continuation just ends
  }
  return out;
}
export const patternLength = (p) => Math.max(...p.parts.map((pt) => (partNotes(pt).length ? pt.len : 0)), 0) || 16;
export const isEmpty = (p) => p.parts.every((pt) => pt.steps.slice(0, pt.len).every((s) => !s.length));

// The order a chain plays from slot `from`: [{ slot, times }] until it stops (Chain Length OFF)
// or loops back (loop = the slot it would go back to).
export function chainFrom(svd, from) {
  const seq = [], seen = new Set();
  let i = from;
  while (!seen.has(i)) {
    seen.add(i);
    const p = readPattern(svd, i);
    if (!p.chain.len) { seq.push({ slot: i, times: 1 }); return { seq, loop: null }; }
    seq.push({ slot: i, times: p.chain.len });
    i = p.chain.next;
  }
  return { seq, loop: i };
}

// Write patterns (from arrange) into a copy of the backup. tones: [{msb,lsb,pc}] x4 (null = keep).
// chain: link the patterns (each plays once, the last goes back to the first, or the chain stops on a
// closing blank pattern) and turn Pattern Chain on.
export function writePatterns(svd, pats, tones, chain = false) {
  const u8 = svd.u8.slice();
  if (chain && pats.length > 1 && svd.sysChain != null) u8[svd.sysChain] = 1;
  pats.forEach((p, n) => {
    const r = svd.base + p.slot * REC;
    // A closing blank pattern has Chain Length OFF, so the chain stops on it (silent, looping).
    if (chain && pats.length > 1) {
      const last = n === pats.length - 1;
      u8[r + CHAIN_AT] = last && p.blank ? 0 : 1;
      u8[r + CHAIN_AT + 1] = last && !p.blank ? pats[0].slot + 1 : 0;
    }
    const name = (p.name || '').replace(/[^\x20-\x7e]/g, '?').slice(0, 16).padEnd(16, ' ');
    for (let j = 0; j < 16; j++) u8[r + j] = name.charCodeAt(j);
    const t = Math.round(Math.max(40, Math.min(300, p.tempo)) * 100);
    u8[r + 0x12] = t & 255; u8[r + 0x13] = t >> 8;
    // All five parts get the pattern's length (a pattern chain counts rhythm-part cycles).
    for (let k = 0; k < PARTS; k++) {
      const tone = tones?.[k];
      if (tone) { const tb = r + TONE_AT + k * TONE_BLOCK; u8[tb + 2] = tone.msb; u8[tb + 3] = tone.lsb; u8[tb + 4] = tone.pc; }
      u8[r + LEN_AT + k * LEN_BLOCK + 2] = p.length - 1;
      for (let s = 0; s < 64; s++) {
        const o = r + STEPS_AT + k * PART_STEPS + s * STEP, notes = p.parts[k][s] ?? [];
        for (let j = 0; j < MAX_NOTES; j++) {
          const n = notes[j];
          u8[o + j] = n ? n.note : 0xff; u8[o + 8 + j] = n ? n.vel : 0x50; u8[o + 16 + j] = n ? n.gate : 0x50;
        }
        u8.set(DEFAULT_TAIL, o + 24);
      }
    }
  });
  return u8;
}

// ---------- GM drums -> kit pads ----------
// SH-4d kits have pads on notes 36-62, laid out GM-style (36 kick, 38 snare, 42 closed hat). GM drum notes
// outside that go to the closest pad by default (20 Dec 2026, Ian: Wii Shop's maracas and claves were
// dropped); MIDI2SH4d's drum map lets the user pick any pad or leave a sound out.
export const GM_DRUM_NAMES = { 27: 'High Q', 28: 'Slap', 29: 'Scratch Push', 30: 'Scratch Pull', 31: 'Sticks', 32: 'Square Click', 33: 'Metronome Click', 34: 'Metronome Bell',
  35: 'Acoustic Bass Drum', 36: 'Bass Drum 1', 37: 'Side Stick', 38: 'Acoustic Snare', 39: 'Hand Clap', 40: 'Electric Snare', 41: 'Low Floor Tom', 42: 'Closed Hi-Hat',
  43: 'High Floor Tom', 44: 'Pedal Hi-Hat', 45: 'Low Tom', 46: 'Open Hi-Hat', 47: 'Low-Mid Tom', 48: 'Hi-Mid Tom', 49: 'Crash Cymbal 1', 50: 'High Tom', 51: 'Ride Cymbal 1',
  52: 'Chinese Cymbal', 53: 'Ride Bell', 54: 'Tambourine', 55: 'Splash Cymbal', 56: 'Cowbell', 57: 'Crash Cymbal 2', 58: 'Vibraslap', 59: 'Ride Cymbal 2', 60: 'Hi Bongo',
  61: 'Low Bongo', 62: 'Mute Hi Conga', 63: 'Open Hi Conga', 64: 'Low Conga', 65: 'High Timbale', 66: 'Low Timbale', 67: 'High Agogo', 68: 'Low Agogo', 69: 'Cabasa',
  70: 'Maracas', 71: 'Short Whistle', 72: 'Long Whistle', 73: 'Short Guiro', 74: 'Long Guiro', 75: 'Claves', 76: 'Hi Wood Block', 77: 'Low Wood Block', 78: 'Mute Cuica',
  79: 'Open Cuica', 80: 'Mute Triangle', 81: 'Open Triangle', 82: 'Shaker', 83: 'Jingle Bell', 84: 'Belltree', 85: 'Castanets', 86: 'Mute Surdo', 87: 'Open Surdo' };
export const gmDrumName = (n) => GM_DRUM_NAMES[n] ?? `Note ${n}`;
// Default pad for GM drum notes outside 36-62: the nearest sound of the same kind.
export const DRUM_DEFAULT = { 27: 37, 28: 39, 29: 39, 30: 39, 31: 37, 32: 37, 33: 37, 34: 53, 35: 36,
  63: 60, 64: 61, 65: 50, 66: 47, 67: 56, 68: 56, 69: 42, 70: 42, 71: 54, 72: 54, 73: 42, 74: 46, 75: 37,
  76: 37, 77: 37, 78: 60, 79: 61, 80: 53, 81: 53, 82: 42, 83: 54, 84: 54, 85: 37, 86: 41, 87: 43 };
// Pad for GM note n: map[n] when set (null or '' = leave out), else n itself (36-62) or DRUM_DEFAULT.
export function drumPad(n, map = {}) {
  if (n in map) { const v = map[n]; return v === '' || v == null ? null : +v; }
  return n >= DRUM_LO && n <= DRUM_HI ? n : DRUM_DEFAULT[n] ?? null;
}

// ---------- MIDI -> patterns ----------
// song: parseMidi() result. opts: { assign: { sourceId: part 0-3 }, start: slot, steps: 16|32|64
// (read as 1, 2 or 4 bars of the song's meter: 12/8 makes 24 or 48-step patterns), fromBar (1-based), count (max patterns), name, blank (add an empty 2-bar pattern at the end) }.
export function arrange(song, opts) {
  const q = song.ppq / 4, warn = [];
  // Patterns are whole bars of the song's meter, so each starts on a bar line (12 Dec 2026).
  const sig = song.timeSig ?? { num: 4, den: 4 };
  let spb = stepsPerBar(sig, 16);                                     // 16ths in one bar, 0 if not whole
  if (!spb || spb > 64) {
    warn.push(`A bar of ${sig.num}/${sig.den} isn't a whole number of 16ths up to 64, so the patterns count bars of 4/4 and bar lines may fall mid-pattern.`);
    spb = 16;
  }
  const bars = Math.max(1, Math.min((opts.steps || 16) / 16, Math.floor(64 / spb)));
  const per = bars * spb;
  if (sig.num !== 4 || sig.den !== 4) warn.push(`The song is in ${sig.num}/${sig.den}: each pattern is ${bars} bar${bars > 1 ? 's' : ''} of it (${per} steps).`);
  if (song.timeSigChanges) warn.push(`The time signature changes ${song.timeSigChanges} time${song.timeSigChanges > 1 ? 's' : ''}; patterns follow the first one (${sig.num}/${sig.den}), so later bar lines may fall mid-pattern.`);
  const from = (Math.max(1, opts.fromBar || 1) - 1) * spb;
  const total = Math.ceil(song.lengthTicks / q) - from;
  let n = Math.max(1, Math.ceil(total / per));
  const room = PATTERNS - opts.start;
  if (opts.count) n = Math.min(n, opts.count);
  if (n > room) { warn.push(`The song needs ${n} patterns but only ${room} slots are left after ${slotName(opts.start)}; the rest is cut.`); n = room; }
  const pats = Array.from({ length: n }, (_, i) => ({
    slot: opts.start + i, length: per, tempo: song.tempo,
    name: n > 1 ? `${(opts.name || '').slice(0, 12).trimEnd()} ${String(i + 1).padStart(3, '0')}` : (opts.name || ''),
    parts: [0, 1, 2, 3, 4].map(() => Array.from({ length: per }, () => [])),
  }));
  let dropped = 0, offGrid = 0, written = 0, noDrum = 0;
  for (const src of song.sources) {
    const k = opts.assign[src.id]; if (k == null) continue;
    for (const e0 of src.notes) {
      let e = e0;
      if (k === RHYTHM) {                                  // one step per hit, on the kit's notes 36-62
        const note = drumPad(e.note, opts.drumMap);
        if (note == null) { noDrum++; continue; }
        e = { ...e, note, dur: Math.min(e.dur, q * 0.8) };
      }
      const exact = e.tick / q, s0 = Math.round(exact) - from;
      if (Math.abs(exact - Math.round(exact)) > 0.1) offGrid++;
      if (s0 < 0) continue;
      const pi = Math.floor(s0 / per); if (pi >= n) continue;
      const s = s0 % per, cells = pats[pi].parts[k];
      const dur = Math.max(e.dur / q, 0.05);
      const len = Math.min(Math.ceil(dur - 1e-6), per - s);       // steps covered, cut at the pattern end
      if (cells.slice(s, s + len).some((c) => c.some((x) => x.note === e.note))) continue;   // same pitch already sounding
      if (cells.slice(s, s + len).some((c) => c.length >= MAX_NOTES)) { dropped++; continue; }
      for (let j = 0; j < len; j++) {
        const last = j === len - 1, cut = s + len === per && dur > len;
        const gate = !last ? TIE : cut ? 100 : Math.max(1, Math.min(100, Math.round((dur - j) * 100)));
        cells[s + j].push({ note: e.note, vel: Math.max(1, Math.min(127, e.vel)), gate });
      }
      written++;
    }
  }
  if (opts.blank && pats.length < room) pats.push({ slot: opts.start + pats.length, length: 32, tempo: song.tempo, blank: true,
    name: `${(opts.name || '').slice(0, 12).trimEnd()} END`.trim(), parts: [0, 1, 2, 3, 4].map(() => Array.from({ length: 32 }, () => [])) });
  else if (opts.blank) warn.push('No slot left for the closing blank pattern.');
  if (noDrum) warn.push(`${noDrum} drum hit${noDrum > 1 ? 's' : ''} left out (set to Leave out in the drum map, or a note with no pad).`);
  if (dropped) warn.push(`${dropped} note${dropped > 1 ? 's' : ''} left out: more than ${MAX_NOTES} notes at once on one part.`);
  if (offGrid) warn.push(`${offGrid} note${offGrid > 1 ? 's' : ''} between 16ths moved to the nearest step.`);
  if (song.tempo < 40 || song.tempo > 300) warn.push('The SH-4d tempo range is 40 to 300 BPM: the tempo is clamped.');
  return { pats, warn, notes: written, per, bars, spb };
}

// ---------- patterns -> MIDI events ----------
// Returns tracks for midiwrite.writeSMF: one per synth part, the pattern played over `len` steps
// (shorter parts loop to fill it). ppq 96.
export function patternEvents(p, len, at, ppq = 96) {
  const q = ppq / 4;
  return p.parts.map((pt) => {
    const ev = [], notes = partNotes(pt);
    if (!notes.length) return ev;
    for (let off = 0; off < len; off += pt.len)
      for (const e of notes) if (off + e.step < len)
        ev.push({ tick: at + (off + e.step) * q, dur: Math.max(1, Math.round(Math.min(e.dur, len - off - e.step) * q)), note: e.note, vel: e.vel });
    return ev;
  });
}

// ---------- Mixer settings (SH4dDECK) ----------
// Per part k (0-3 synth, 4 rhythm), confirmed with Ian's before/after backup (13 Dec 2026, pattern 4-01):
// tone block +5 part Level (PATTERN SETTINGS; synth default 100, rhythm 50), +6 Pan (signed, -64..63),
// +0x1A Chorus, +0x1B Reverb, +0x1C Delay Send (synth default 0, rhythm 127: the rhythm instruments'
// own sends are multiplied by it), +0x4F Mix Level (MIXER, default 127); part block (0x8B2 + k*24)
// +0x0D Mute Sw (0/1). Pattern Level at record +0x10 (default 100) is still a guess from factory patterns.
const MUTE_AT = 0x0d, PAT_LEVEL_AT = 0x10;
export const MIX_FIELDS = {
  level: { at: (k) => TONE_AT + k * TONE_BLOCK + 5, lo: 0, hi: 127 },
  pan: { at: (k) => TONE_AT + k * TONE_BLOCK + 6, lo: -64, hi: 63, signed: true },
  mix: { at: (k) => TONE_AT + k * TONE_BLOCK + 0x4f, lo: 0, hi: 127 },
  cho: { at: (k) => TONE_AT + k * TONE_BLOCK + 0x1a, lo: 0, hi: 127 },
  rev: { at: (k) => TONE_AT + k * TONE_BLOCK + 0x1b, lo: 0, hi: 127 },
  dly: { at: (k) => TONE_AT + k * TONE_BLOCK + 0x1c, lo: 0, hi: 127 },
  mute: { at: (k) => LEN_AT + k * LEN_BLOCK + MUTE_AT, lo: 0, hi: 1 },
};
export function readMix(svd, i) {
  const { u8 } = svd, r = svd.base + i * REC;
  const parts = [];
  for (let k = 0; k < PARTS; k++) {
    const tb = r + TONE_AT + k * TONE_BLOCK, m = { msb: u8[tb + 2], lsb: u8[tb + 3], pc: u8[tb + 4] };
    for (const [f, d] of Object.entries(MIX_FIELDS)) { const v = u8[r + d.at(k)]; m[f] = d.signed && v > 127 ? v - 256 : v; }
    parts.push(m);
  }
  return { level: u8[r + PAT_LEVEL_AT], parts };
}
// Change one setting in place. field: a MIX_FIELDS key, 'tone' (value {msb,lsb,pc}) or 'patLevel' (k ignored).
export function setMix(svd, i, k, field, value) {
  const { u8 } = svd, r = svd.base + i * REC;
  if (field === 'tone') { const tb = r + TONE_AT + k * TONE_BLOCK; u8[tb + 2] = value.msb; u8[tb + 3] = value.lsb; u8[tb + 4] = value.pc; return; }
  if (field === 'patLevel') { u8[r + PAT_LEVEL_AT] = Math.max(0, Math.min(127, value | 0)); return; }
  const d = MIX_FIELDS[field];
  const v = Math.max(d.lo, Math.min(d.hi, Math.round(value)));
  u8[r + d.at(k)] = v & 255;
}
// Move every note of synth part k (0-3) by `by` semitones. Returns false (and changes nothing) if a
// note would leave 0-127.
export function transposePart(svd, i, k, by) {
  const { u8 } = svd, at = svd.base + i * REC + STEPS_AT + k * PART_STEPS;
  for (let s = 0; s < 64; s++) for (let j = 0; j < MAX_NOTES; j++) {
    const n = u8[at + s * STEP + j];
    if (n !== 0xff && (n + by < 0 || n + by > 127)) return false;
  }
  for (let s = 0; s < 64; s++) for (let j = 0; j < MAX_NOTES; j++) { const o = at + s * STEP + j; if (u8[o] !== 0xff) u8[o] += by; }
  return true;
}
// Set one hit of the rhythm part (note = pad 36-62) at `step`, or remove it (vel null). A hit takes the first free
// of the step's 8 slots; the other slots stay where they are, because bytes 32-39 look like one value per slot
// (100; probably probability). Factory patterns have gaps between slots too. False (no change) when the step is full.
export function setHit(svd, i, step, note, vel) {
  const { u8 } = svd, o = svd.base + i * REC + STEPS_AT + RHYTHM * PART_STEPS + step * STEP;
  const slots = [...u8.subarray(o, o + MAX_NOTES)], at = slots.indexOf(note);
  if (vel == null) {
    if (at >= 0) { u8[o + at] = 0xff; u8[o + 8 + at] = u8[o + 16 + at] = 0x50; }
    return at >= 0;
  }
  const v = Math.max(1, Math.min(127, Math.round(vel)));
  if (at >= 0) { u8[o + 8 + at] = v; return true; }
  const j = slots.indexOf(0xff);
  if (j < 0) return false;
  if (slots.every((n) => n === 0xff)) u8.set(DEFAULT_TAIL.slice(0, 16), o + 24);   // values left behind by old notes
  u8[o + j] = note; u8[o + 8 + j] = v; u8[o + 16 + j] = 0x50; u8[o + 32 + j] = 100;
  return true;
}
// Groups of patterns that play together: each pattern chain (from the pattern no other chained
// pattern leads to) in play order, then every other pattern with notes on its own.
// Returns [{ slots: [slot...], loop: slot|null, chain: bool }].
export function patternGroups(svd) {
  const pats = Array.from({ length: PATTERNS }, (_, i) => readPattern(svd, i));
  const target = new Set(pats.filter((p) => p.chain.len).map((p) => p.chain.next));
  const groups = [], used = new Set();
  const add = (from) => {
    const { seq, loop } = chainFrom(svd, from);
    const slots = seq.map((x) => x.slot).filter((s) => !used.has(s));
    if (slots.length > 1) { slots.forEach((s) => used.add(s)); groups.push({ slots, loop, chain: true }); }
  };
  for (const p of pats) if (p.chain.len && !target.has(p.slot)) add(p.slot);   // chain heads
  for (const p of pats) if (p.chain.len && !used.has(p.slot)) add(p.slot);     // closed loops
  for (const p of pats) if (!used.has(p.slot) && !isEmpty(p)) groups.push({ slots: [p.slot], loop: null, chain: false });
  return groups.sort((a, b) => b.chain - a.chain || a.slots[0] - b.slots[0]);
}

// ---------- Song -> pattern chain ----------
// Write a song (seq = [{ slot, times }], end 'loop' | 'stop') as a pattern chain of copies from slot `to` on: the
// SH-4d keeps one Next Pattern per pattern, so a pattern used twice needs a copy. Entries of one pattern in a row
// become one copy with a longer Chain Length. A song that stops gets a closing empty pattern with Chain Length
// OFF (as writePatterns does), unless its last pattern is already empty.
const MAX_CHAIN = 128;
export function planSongChain(svd, seq, end) {
  const out = [];
  for (const { slot, times } of seq) {
    let left = times;
    const last = out[out.length - 1];
    if (last?.slot === slot) { const n = Math.min(left, MAX_CHAIN - last.times); last.times += n; left -= n; }
    if (left) out.push({ slot, times: left });
  }
  if (end !== 'stop' || !out.length) return out;
  const last = out[out.length - 1];
  if (isEmpty(readPattern(svd, last.slot))) { last.blank = true; if (last.times > 1) { last.times--; out[out.length - 1] = { slot: last.slot, times: last.times }; out.push({ slot: last.slot, times: 1, blank: true }); } }
  else out.push({ slot: last.slot, times: 1, blank: true });
  return out;
}
// First run of n patterns with no notes that no chain uses (null if there is none).
export function freeRun(svd, n) {
  const used = new Set(patternGroups(svd).flatMap((g) => g.slots));
  for (let i = 0, run = 0; i < PATTERNS; i++) { run = used.has(i) ? 0 : run + 1; if (n && run === n) return i - n + 1; }
  return null;
}
// In place; the caller keeps the old records for undo. Returns the slots written.
export function writeSongChain(svd, plan, end, to) {
  if (!plan.length || to < 0 || to + plan.length > PATTERNS) throw new Error("The song doesn't fit from that pattern on.");
  const { u8 } = svd, at = (i) => svd.base + i * REC;
  const recs = plan.map((e) => u8.slice(at(e.slot), at(e.slot) + REC));   // read all first: the runs may overlap
  plan.forEach((e, n) => {
    const r = at(to + n), last = n === plan.length - 1;
    u8.set(recs[n], r);
    if (e.blank) for (let k = 0; k < PARTS; k++) {
      u8[r + LEN_AT + k * LEN_BLOCK + 2] = 31;
      for (let s = 0; s < 64; s++) { const o = r + STEPS_AT + k * PART_STEPS + s * STEP; u8.fill(0xff, o, o + 8); u8.fill(0x50, o + 8, o + 24); u8.set(DEFAULT_TAIL, o + 24); }
    }
    if (e.blank) for (let j = 0; j < 16; j++) u8[r + j] = 'SONG END'.padEnd(16).charCodeAt(j);
    // One pattern that loops needs no chain.
    u8[r + CHAIN_AT] = e.blank || plan.length === 1 ? 0 : e.times;
    u8[r + CHAIN_AT + 1] = last && !e.blank && plan.length > 1 ? to + 1 : 0;
  });
  if (plan.length > 1 && svd.sysChain != null) { u8[svd.sysChain] = 1; svd.chainOn = true; }
  return plan.map((_, n) => to + n);
}

// ---------- User tones (PATc) ----------
// 256 records of 0x800 bytes from PATc +0x10 (MSB 87). Decoded 14 Dec 2026 from Ian's backup-6-tones
// (INIT TONE + one change per slot; see docs/sh4d-file-format.md "User tones"). Each sound setting is
// stored twice: once in the panel layer (0x5A0-0x7CF) and once in each of four partial blocks of the
// engine layer. setTone writes both. Panel offsets hold for every OSC model except Wavetable and
// Drawing, which lay the panel layer out differently (not decoded: toneFields refuses them).
export const TONE_REC = 0x800, USER_TONES = 256;
export const TONE_MODELS = { 16: 'SH-4d', 17: 'SH-3d', 18: 'Sync', 19: 'SH-101d', 20: 'Cross FM', 21: 'Ring', 22: 'Wavetable', 23: 'Drawing', 25: 'JUNO-106', 26: 'PCM', 27: 'Step', 28: 'Harmonic' };
const P4 = (at, stride) => [0, 1, 2, 3].map((k) => at + k * stride);
// size 1 = byte (signed if lo < 0), 2 = u16 LE. eng = engine-layer copies (one per partial).
export const TONE_FIELDS = {
  level: { at: 0x24, size: 1, lo: 0, hi: 127 },
  octave: { at: 0x2b, size: 1, lo: -3, hi: 3 },
  poly: { at: 0x2e, size: 1, lo: 0, hi: 1 },           // 1 POLY (INIT), 0 MONO
  porta: { at: 0x31, size: 1, lo: 0, hi: 1 },
  portaTime: { at: 0x36, size: 2, lo: 0, hi: 1023 },   // INIT 73 (backup-9)
  bendUp: { at: 0x38, size: 1, lo: 0, hi: 48 },        // INIT 2
  // Tone MFX (backup-9): type id (0 Thru, 21 Rotary, 23 Chorus, 29 Overdrive, 37 Delay, 87 JUNO Chorus),
  // switch (INIT ON), chorus/reverb sends to the pattern effects (INIT 127); the type's parameters are
  // u16 slots from +0x60 in the manual's order (mfxParams).
  mfxType: { at: 0x50, size: 1, lo: 0, hi: 255 },
  mfxSwitch: { at: 0x51, size: 1, lo: 0, hi: 1 },
  mfxCho: { at: 0x52, size: 1, lo: 0, hi: 127 },
  mfxRev: { at: 0x53, size: 1, lo: 0, hi: 127 },
  cutoff: { at: 0x6bc, size: 2, lo: 0, hi: 1023, eng: P4(0x100, 0x7c) },
  cutoffVelo: { at: 0x6ce, size: 1, lo: -100, hi: 100, eng: P4(0x105, 0x7c) },   // backup-9 (+50)
  lfoSync: { at: 0x688, size: 1, lo: 0, hi: 1, eng: P4(0x3fd, 0x68) },            // Rate Sync, INIT ON
  res: { at: 0x6be, size: 2, lo: 0, hi: 1023, eng: P4(0x106, 0x7c) },
  filterType: { at: 0x6ca, size: 1, lo: 0, hi: 2, eng: P4(0x5ee, 0x24), engAdd: 6 }, // 0 LPF, 1 BPF (2 HPF assumed)
  filterEnv: { at: 0x6cb, size: 1, lo: -63, hi: 63, eng: P4(0x328, 0x18) },
  filterAttack: { at: 0x6c2, size: 2, lo: 0, hi: 1023, eng: P4(0x32e, 0x18) },
  ampAttack: { at: 0x6a6, size: 2, lo: 0, hi: 1023, eng: P4(0x38a, 0x10) },
  ampDecay: { at: 0x6a8, size: 2, lo: 0, hi: 1023, eng: P4(0x38e, 0x10) },
  ampSustain: { at: 0x6aa, size: 2, lo: 0, hi: 1023, eng: P4(0x396, 0x10) },
  ampRelease: { at: 0x6ac, size: 2, lo: 0, hi: 1023, eng: P4(0x390, 0x10) },
  lfoPitch: { at: 0x68b, size: 1, lo: -100, hi: 100, eng: P4(0x40b, 0x68) },
  filterDecay: { at: 0x6c4, size: 2, lo: 0, hi: 1023, eng: P4(0x330, 0x18) },
  filterSustain: { at: 0x6c6, size: 2, lo: 0, hi: 1023, eng: P4(0x33c, 0x18) },
  filterRelease: { at: 0x6c8, size: 2, lo: 0, hi: 1023, eng: P4(0x334, 0x18) },
  filterKybd: { at: 0x6c0, size: 2, lo: -200, hi: 200, eng: P4(0x102, 0x7c) },  // fully right = 200 (sign assumed)
  hpf: { at: 0x6ba, size: 2, lo: 0, hi: 1023, eng: P4(0x5e8, 0x24) },
  drive: { at: 0x6cc, size: 1, lo: 0, hi: 255, eng: P4(0x5f9, 0x24) },
  lfoFade: { at: 0x68e, size: 2, lo: 0, hi: 1023, eng: P4(0x408, 0x68) },
  // LFO wave (+0x685, engine +0x3FC+k*0x68) and rate (+0x686 u16, engine +0x3FE: a different scale) are
  // not writable yet: their engine values aren't a plain copy (backup-7, 14 Dec 2026).
  osc1: { at: 0x671, size: 1, lo: 0, hi: 127, eng: [0xd8] },
  osc2: { at: 0x672, size: 1, lo: 0, hi: 127, eng: [0x154] },
  osc3: { at: 0x673, size: 1, lo: 0, hi: 127, eng: [0x1d0] },
  osc4: { at: 0x674, size: 1, lo: 0, hi: 127, eng: [0x24c] },
};
// Per oscillator k (0-3; SH-4d model, backup-7): panel block +0x720 + k*0x2C, engine partial k.
// Coarse/fine also hold for PCM. OSC wave (panel +0x720: 1 SAW, 2 SQR ... 11 NOISE) needs its engine code
// (+0x5E0/+0x5E1 per partial: SAW 1/0, SQR 1/1, NOISE 4/8) for the other waves before it is writable.
for (let k = 0; k < 4; k++) Object.assign(TONE_FIELDS, {
  [`osc${k + 1}Coarse`]: { at: 0x721 + k * 0x2c, size: 1, lo: -24, hi: 24, eng: [0xda + k * 0x7c] },
  [`osc${k + 1}Fine`]: { at: 0x722 + k * 0x2c, size: 1, lo: -50, hi: 50, eng: [0xdb + k * 0x7c] },
  [`osc${k + 1}Pw`]: { at: 0x723 + k * 0x2c, size: 1, lo: 0, hi: 63, eng: [0x5e4 + k * 0x24], engAdd: 64 },
  [`osc${k + 1}Pwm`]: { at: 0x724 + k * 0x2c, size: 1, lo: 0, hi: 63, eng: [0x5e5 + k * 0x24] },
  [`osc${k + 1}Fat`]: { at: 0x725 + k * 0x2c, size: 1, lo: 0, hi: 63, eng: [0x5ed + k * 0x24], engAdd: 64 },
});
// SH-4d model OSC k wave, manual order 1-11 (SAW SQR TRI SINE RAMP JUNO TRI2 TRI3 SINE2 SSAW NOISE):
// panel +0x720 + k*0x2C; engine +0x5E0/+0x5E1 + k*0x24 = 1/(wave-1) for 1-9, SSAW 3/8, NOISE 4/8 (backup-8).
export const OSC_WAVES = ['SAW', 'SQR', 'TRI', 'SINE', 'RAMP', 'JUNO', 'TRI2', 'TRI3', 'SINE2', 'SSAW', 'NOISE'];
export function setOscWave(svd, n, k, wave) {
  const r = toneAt(svd, n), w = Math.max(1, Math.min(11, wave | 0));
  svd.u8[r + 0x720 + k * 0x2c] = w;
  svd.u8[r + 0x5e0 + k * 0x24] = w <= 9 ? 1 : w === 10 ? 3 : 4;
  svd.u8[r + 0x5e1 + k * 0x24] = w <= 9 ? w - 1 : 8;
}
// Partial (oscillator) k on/off: byte +0xA8 + k*0x0C. INIT SH-4d has only partial 1 on, so OSC 2-4 stay
// silent whatever their level until the unit switches them on (it does when the OSC wave knob is turned);
// presets and the multi-oscillator models have all four on (test 2: NOISE on OSC 3 and string OSC 2 silent).
export const setPartialOn = (svd, n, k, on = true) => { svd.u8[toneAt(svd, n) + 0xa8 + k * 0x0c] = on ? 1 : 0; };
// PCM model: OSC k wave is a u16 at +0xF2 + k*0x7C (engine only). The stored value is an internal wave
// index, not the list number: waves 1-10 are stored as 1-10 (backup-7), the piano/EP/mallet waves 44-53 as
// 483-492 (INIT PCM OSC 1 = 483 = JD Piano A, OSC 2 = 484; Ian's IG Piano uses 487; writing 44 itself gave
// an unlabelled wave and a dull thud, test 2). Other list numbers aren't mapped yet.
// Internal PCM wave index: 1-36 as numbered (27, 29 from backup-9; 28-36 heard right on the unit), 43-53 + 439
// (43 Warm Pad = 482, Ian's fix in backup-10); 37-42 not yet known.
export const pcmWaveIndex = (wave) => (wave >= 1 && wave <= 36 ? wave : wave >= 43 && wave <= 53 ? wave + 439 : null);
export const setPcmWave = (svd, n, k, wave) => {
  const v = pcmWaveIndex(wave);
  if (v == null) throw new Error(`PCM wave ${wave} isn't mapped yet.`);
  const o = toneAt(svd, n) + 0xf2 + k * 0x7c; svd.u8[o] = v & 255; svd.u8[o + 1] = v >> 8;
};
const PANEL_FREE = new Set(['level', 'octave', 'poly', 'porta', 'portaTime', 'bendUp', 'mfxType', 'mfxSwitch', 'mfxCho', 'mfxRev']);  // header fields, same for every model
const toneAt = (svd, n) => {
  if (svd.patc == null) throw new Error('This backup has no user tone chunk.');
  if (n < 0 || n >= USER_TONES) throw new Error(`User tone ${n + 1} is out of range.`);
  return svd.patc + 16 + n * TONE_REC;
};
const getF = (u8, o, f) => (f.size === 2 ? u8[o] | (u8[o + 1] << 8) : f.lo < 0 && u8[o] > 127 ? u8[o] - 256 : u8[o]);
const putF = (u8, o, f, v) => { u8[o] = v & 255; if (f.size === 2) u8[o + 1] = (v >> 8) & 255; };
export const toneModel = (svd, n) => svd.u8[toneAt(svd, n) + 8];
export const panelKnown = (model) => model !== 22 && model !== 23;
// n: 0-based user tone. Returns { slot, name, model, modelName, ...fields } (panel values).
export function readTone(svd, n) {
  const u8 = svd.u8, r = toneAt(svd, n), model = u8[r + 8];
  const t = { slot: n, name: ascii(u8, r + 16, 16), model, modelName: TONE_MODELS[model] ?? `model ${model}` };
  for (const [k, f] of Object.entries(TONE_FIELDS)) if (PANEL_FREE.has(k) || panelKnown(model)) t[k] = getF(u8, r + f.at, f);
  return t;
}
export function setToneName(svd, n, name) {
  const r = toneAt(svd, n);
  for (let i = 0; i < 16; i++) svd.u8[r + 16 + i] = i < name.length ? name.charCodeAt(i) & 0x7f : 0x20;
}
// layer: 'both' (default), 'panel' or 'engine' (the last two only for hardware tests).
export function setTone(svd, n, field, value, layer = 'both') {
  const f = TONE_FIELDS[field], u8 = svd.u8, r = toneAt(svd, n);
  if (!f) throw new Error(`Unknown tone field ${field}.`);
  if (!PANEL_FREE.has(field) && !panelKnown(u8[r + 8])) throw new Error(`${field} isn't decoded for ${TONE_MODELS[u8[r + 8]]} tones yet.`);
  const v = Math.max(f.lo, Math.min(f.hi, Math.round(value)));
  if (layer !== 'engine') putF(u8, r + f.at, f, v);
  if (layer !== 'panel') for (const o of f.eng ?? []) putF(u8, r + o, f, v + (f.engAdd ?? 0));
}
// Tone MFX: type id plus its parameter values (u16 slots from +0x60, manual order).
export function setMfx(svd, n, type, params = []) {
  const r = toneAt(svd, n), u8 = svd.u8;
  u8[r + 0x50] = type; u8[r + 0x51] = 1;
  for (let i = 0; i < 16; i++) { const v = params[i] ?? 0; u8[r + 0x60 + 2 * i] = v & 255; u8[r + 0x61 + 2 * i] = (v >> 8) & 255; }
}
// Copy user tone `from` (0-based) over user tone `to`, optionally from another backup.
export function copyTone(svd, from, to, src = svd) {
  svd.u8.set(src.u8.subarray(toneAt(src, from), toneAt(src, from) + TONE_REC), toneAt(svd, to));
}

// Envelope times (backup-10/11/12, 15 Dec 2026): the panel keeps the knob value (0-1023), but the engine
// layer, which the unit plays, stores it on another curve (Ian's on-unit edits and factory tones: panel 400 ->
// engine 150, 766 -> 500, 906 -> 744). Same curve for amp and filter attack/decay/release and the Cross FM
// mod envelope. Sustain levels are copied as they are. Piecewise linear through the observed pairs.
const TIME_CURVE = [[0, 0], [8, 2], [32, 8], [92, 23], [172, 47], [244, 73], [349, 121], [400, 150], [489, 208],
  [642, 344], [714, 428], [766, 500], [806, 561], [858, 651], [906, 744], [930, 795], [995, 948], [1023, 1023]];
export function timeToEngine(p) {
  p = Math.max(0, Math.min(1023, Math.round(p)));
  for (let i = 1; i < TIME_CURVE.length; i++) {
    const [x0, y0] = TIME_CURVE[i - 1], [x1, y1] = TIME_CURVE[i];
    if (p <= x1) return Math.round(y0 + ((p - x0) * (y1 - y0)) / (x1 - x0));
  }
  return 1023;
}
export const TIME_FIELDS = ['ampAttack', 'ampDecay', 'ampRelease', 'filterAttack', 'filterRelease'];
// A time field as the unit itself would store it: knob value on the panel, curved value in the engine.
export function setTime(svd, n, field, panel) {
  if (!TIME_FIELDS.includes(field)) throw new Error(`${field} isn't a curved time field.`);
  setTone(svd, n, field, panel, 'panel');
  setTone(svd, n, field, timeToEngine(panel), 'engine');
}
// Cross FM model (backup-11/12, 15 Dec 2026). Ratio = the modulator's pitch above the carrier in semitones
// (engine +0x156: 12 = 2.0, 24 = 4.0 (INIT), 28 = 5.0; factory bells 22 and 33), Ratio Fine cents (+0x157),
// Mod Depth 0-63 (+0x13A, INIT 20). Mod env: panel u16 Atk +0x73A, Dcy +0x73C, Sus +0x73E (0-511), Rel +0x740
// (the [OSC 2] slider sets Dcy and Rel together); engine Atk +0x2CC, Dcy +0x2D0, Rel +0x2D2 (time curve),
// Sus +0x2DA. Carrier = OSC 1, modulator = OSC 2 (wave, Fat, PW as the SH-4d model, setOscWave codes).
export function setCrossFm(svd, n, { ratio, ratioFine, depth, atk, dcy, sus } = {}) {
  const r = toneAt(svd, n), u8 = svd.u8;
  if (u8[r + 8] !== 20) throw new Error('Not a Cross FM tone.');
  const u16 = (o, v) => { u8[r + o] = v & 255; u8[r + o + 1] = (v >> 8) & 255; };
  if (ratio != null) u8[r + 0x156] = Math.max(-24, Math.min(48, ratio)) & 255;
  if (ratioFine != null) u8[r + 0x157] = Math.max(-50, Math.min(50, ratioFine)) & 255;
  if (depth != null) u8[r + 0x13a] = Math.max(0, Math.min(63, depth));
  if (atk != null) { u16(0x73a, atk); u16(0x2cc, timeToEngine(atk)); }
  if (dcy != null) { u16(0x73c, dcy); u16(0x740, dcy); u16(0x2d0, timeToEngine(dcy)); u16(0x2d2, timeToEngine(dcy)); }
  if (sus != null) { u16(0x73e, sus); u16(0x2da, sus); }
}

// ---------- SH4dGM user tone bank (data/sh4dgm-v0.1.bin) ----------
// 128 user tone records (0x800 bytes each) = SH4dGM v0.1, user tones 001-128 of Ian's backup-13 (15 Dec 2026).
// The converters play GM program p on user tone p+1 (MSB 87, LSB 0, PC p). Copying the records changes
// nothing else in the backup, so the user's patterns, kits and settings stay as they are.
export const SH4DGM_TONES = 128, SH4DGM_VERSION = 'v0.1';
const recName = (u8, o) => ascii(u8, o + 16, 16);
// What user tones 001-128 of a backup hold: 'bank' (the same bytes as this bank), 'sh4dgm' (SH4dGM names,
// another version or edited), 'empty' (all INIT TONE), 'own' (the user's own sounds).
export function sh4dgmState(svd, bank) {
  if (svd.patc == null) return 'none';
  const at = svd.patc + 16, u8 = svd.u8, n = SH4DGM_TONES * TONE_REC;
  if (bank && u8.subarray(at, at + n).every((b, i) => b === bank[i])) return 'bank';
  const names = svd.userNames.slice(0, SH4DGM_TONES);
  if (names.every((s, i) => s.startsWith(`${String(i + 1).padStart(3, '0')} `))) return 'sh4dgm';
  if (names.every((s) => s === 'INIT TONE' || s === '')) return 'empty';
  return 'own';
}
// Copy the bank into user tones 001-128 (in place) and refresh the backup's user tone names.
// start: first user tone, 0-based (0-128; SH4dGM page step 4b). only: [bool x128], false = leave that slot as it is (step 4c).
export function writeSh4dgm(svd, bank, start = 0, only = null) {
  if (svd.patc == null) throw new Error('This backup has no user tone chunk.');
  if (bank.length !== SH4DGM_TONES * TONE_REC) throw new Error('The SH4dGM tone bank is the wrong size.');
  if (start < 0 || start + SH4DGM_TONES > USER_TONES) throw new Error('The SH4dGM tones must fit in user tones 001-256.');
  for (let i = 0; i < SH4DGM_TONES; i++) {
    if (only && !only[i]) continue;
    svd.u8.set(bank.subarray(i * TONE_REC, (i + 1) * TONE_REC), svd.patc + 16 + (start + i) * TONE_REC);
    svd.userNames[start + i] = recName(bank, i * TONE_REC);
  }
}
// Empty all 128 patterns (in place): each slot gets the unit's own empty pattern record (data/sh4d-init-pattern.json,
// same in every empty slot apart from its name) named "PATTERN gg-nn", and Pattern Chain goes off. SH4dGM page Fresh start.
export function emptyPatterns(svd, rec) {
  if (rec.length !== REC) throw new Error('The empty pattern template is the wrong size.');
  for (let i = 0; i < PATTERNS; i++) {
    const r = svd.base + i * REC, name = `PATTERN ${String(Math.floor(i / 16) + 1).padStart(2, '0')}-${String((i % 16) + 1).padStart(2, '0')}`.padEnd(16, ' ');
    svd.u8.set(rec, r);
    for (let j = 0; j < 16; j++) svd.u8[r + j] = name.charCodeAt(j);
  }
  if (svd.sysChain != null) svd.u8[svd.sysChain] = 0;
}
export const sh4dgmNames = (bank) => Array.from({ length: SH4DGM_TONES }, (_, i) => recName(bank, i * TONE_REC));
// The SH4dGM user tone for a source (idx built with the bank's names): user tone program+1, except chordal
// parts whose user tone is MONO (leads 081-088): they take the preset map's poly tone instead.
export function sh4dgmSourceTone(idx, s, bank) {
  const p = s.program ?? 0, chordal = s.chordal ??= isChordal(s.notes);
  if (chordal && bank && bank[p * TONE_REC + 0x2e] === 0) return gmTone(idx, p, true);
  return idx.user[p] ?? gmTone(idx, p, chordal);
}
