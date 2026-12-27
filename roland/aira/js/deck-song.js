// AiraDECK's song: which patterns to play and how long each one is, read from MIDI2Aira's zips (or a T-8 / S-1
// backup folder, or loose .PRM files). MIDI2Aira 0.11 and later writes the song's pattern range and tempo into the zip's
// comment; older zips get a best guess that the user can correct. No DOM: tests/airadeck_check.mjs runs it.
import { readZip } from '../../../novation/circuit/js/vendor/zip.js';
import { readPrm } from '../../t-8/js/m2t8-core.js?v=20261213ed';
import { readPattern, hasNotes, length, perQuarter, tempoOf } from './s1-pattern.js?v=20261224s1';

export const SLOTS = 64;
export const PPQN = 24;
export const slotName = (i) => `${Math.floor(i / 16) + 1}-${String((i % 16) + 1).padStart(2, '0')}`;

// ---------- the note MIDI2Aira leaves in its zips ----------
const MARK = 'RosettaGM MIDI2Aira ';
const int = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : null);
// A zip Blob from writeZip, with the song's range and tempo as its comment (unzip tools ignore it).
export function markZip(blob, { start, count, tempo }) {
  const note = new TextEncoder().encode(MARK + JSON.stringify({ start, count, tempo: Math.round(tempo * 100) / 100 }));
  return new Blob([blob.slice(0, blob.size - 2), new Uint8Array([note.length & 255, note.length >> 8]), note], { type: blob.type });
}
export function zipMark(buf) {
  const tail = new TextDecoder().decode(new Uint8Array(buf, Math.max(0, buf.byteLength - 400)));
  const at = tail.lastIndexOf(MARK);
  if (at < 0) return null;
  try {
    const m = JSON.parse(tail.slice(at + MARK.length));
    const start = int(m.start, 0, SLOTS - 1), count = int(m.count, 1, SLOTS - (start ?? 0));
    if (start === null || count === null) return null;
    return { start, count, tempo: m.tempo >= 20 && m.tempo <= 400 ? m.tempo : null };
  } catch { return null; }
}

// ---------- reading ----------
const T8 = /(?:^|\/)T8_(BASS|RHYTHM)_PTN0([1-4])_(\d\d)\.PRM$/i, S1 = /(?:^|\/)S1_PTN([1-4])-(\d\d)\.PRM$/i;
const slotOf = (bank, n) => (+n >= 1 && +n <= 16 ? (bank - 1) * 16 + +n - 1 : -1);

function readT8(kind, text) {
  const r = readPrm(text), bass = /bass/i.test(kind);
  if (!(r.length >= 1)) return null;
  const notes = r.steps.slice(0, r.length).some((s) => s && (bass ? s.STATE === '1' : Object.values(s).some((v) => v[0] === '1')));
  return { clocks: Math.min(32, r.length) * 6, notes };
}
function readS1(text) {
  if (!/^LENG\t= \d/m.test(text)) return null;
  const p = readPattern(text);
  return { clocks: length(p) * PPQN / perQuarter(p), notes: hasNotes(p), tempo: tempoOf(p) };
}
// Two files for one pattern (T-8 drums and bass): the one with notes gives the length.
const join = (a, b) => (!a ? b : a.notes === b.notes ? { ...a, clocks: Math.max(a.clocks, b.clocks) } : a.notes ? a : b);

// files: [{ name (with its path), text() }] -> { 't-8': Map slot -> { clocks, notes }, 's-1': Map slot -> { clocks, notes, tempo } }
async function readPatterns(files) {
  const out = {};
  // A whole drive holds BACKUP and RESTORE: use BACKUP.
  const backup = files.filter((f) => /(^|\/)BACKUP\//i.test(f.name));
  for (const f of backup.length ? backup : files) {
    const t = f.name.match(T8), s = !t && f.name.match(S1);
    if (!t && !s) continue;
    const slot = t ? slotOf(t[2], t[3]) : slotOf(s[1], s[2]);
    if (slot < 0) continue;
    const text = await f.text(), p = t ? readT8(t[1], text) : readS1(text);
    if (!p) continue;
    const m = (out[t ? 't-8' : 's-1'] ??= new Map());
    m.set(slot, join(m.get(slot), p));
  }
  return out;
}
export const songName = (file) => file.replace(/\.zip$/i, '').replace(/ \(\d+\)$/, '').replace(/ (T-8|S-1)$/i, '');

// Browser File objects (zips, a folder, loose .PRM files) -> a song, or an Error that says what was wrong.
export async function readSong(files) {
  const list = [...files], zips = list.filter((f) => /\.zip$/i.test(f.name)), songs = [];
  for (const z of zips) {
    const buf = await z.arrayBuffer();
    let entries;
    try { entries = readZip(buf); } catch { throw new Error(`${z.name} isn't a zip this page can read.`); }
    const pats = await readPatterns([...entries].map(([name, get]) => ({ name, text: async () => new TextDecoder().decode(await get()) })));
    if (!Object.keys(pats).length) throw new Error(`${z.name} holds no T-8 or S-1 patterns.`);
    songs.push(make(songName(z.name), pats, zipMark(buf)));
  }
  const loose = await readPatterns(list.filter((f) => !zips.includes(f)).map((f) => ({ name: f.webkitRelativePath || f.name, text: () => f.text() })));
  if (Object.keys(loose).length) songs.push(make('Patterns from files', loose, null));
  if (!songs.length) throw new Error('No T-8 or S-1 patterns there. Load the zips MIDI2Aira made.');
  const song = songs.reduce((a, b) => { const j = joinSongs(a, b); if (!j) throw new Error(`${a.name} and ${b.name} are not the same song. Load one song at a time.`); return j; });
  return song;
}

const make = (name, pats, mark) => ({ name, pats, mark, ...guess(pats, mark) });
// The T-8 and S-1 zips of one song -> one song; null when they don't belong together.
export function joinSongs(a, b) {
  if (Object.keys(a.pats).some((k) => b.pats[k]) || a.name !== b.name || JSON.stringify(a.mark) !== JSON.stringify(b.mark)) return null;
  return make(a.name, { ...a.pats, ...b.pats }, a.mark);
}

// Where the song starts and ends, and its tempo. sure: false when it's a guess.
function guess(pats, mark) {
  const all = Object.values(pats), at = (i) => all.map((m) => m.get(i)).filter(Boolean), notes = (i) => at(i).some((p) => p.notes);
  const slots = Array.from({ length: SLOTS }, (_, i) => i), held = slots.filter((i) => at(i).length), full = held.length === SLOTS;
  let from, to;
  if (mark) { from = mark.start; to = mark.start + mark.count - 1; } else {
    from = (full ? slots.find(notes) : held[0]) ?? 0;
    // Only the song's own patterns in the file: up to the last with notes. A full set: up to the first blank one.
    to = full ? from : slots.findLast((i) => notes(i)) ?? held.at(-1);
    if (full) while (to + 1 < SLOTS && notes(to + 1)) to++;
  }
  const tempo = mark?.tempo ?? pats['s-1']?.get(from)?.tempo ?? null;
  return { from, to: Math.max(from, to), tempo, sure: !!mark };
}

// The song's patterns, in playing order: [{ slot, clocks, on: { 't-8': bool, 's-1': bool }, differ, missing }].
export function sections(song, from = song.from, to = song.to) {
  return Array.from({ length: to - from + 1 }, (_, i) => {
    const slot = from + i, on = {}, have = [];
    for (const [k, m] of Object.entries(song.pats)) { const p = m.get(slot); on[k] = !!p?.notes; if (p) have.push(p); }
    const heard = have.filter((p) => p.notes), use = heard.length ? heard : have, lens = use.map((p) => p.clocks);
    return { slot, clocks: Math.round(Math.max(...lens, 0)) || 96, on, missing: !have.length, differ: new Set(lens).size > 1 };
  });
}
