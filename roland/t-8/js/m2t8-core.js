// MIDI2t8 core: a parsed MIDI song (novation/circuit/js/midifile.js) -> Roland T-8 pattern files (.PRM).
// The T-8 backs up and restores its 64 patterns as plain-text .PRM files over USB (hold PLAY at
// power-on): BASS/PTN_BANKbb/T8_BASS_PTNbb_nn.PRM and RHYTHM/PTN_BANKbb/T8_RHYTHM_PTNbb_nn.PRM.
// Format: roland/t-8/docs/t8-file-format.md (first decoded by wcmCloud/Roland-Aira-Compact-T8, MIT;
// this is our own code). No DOM here, so node tests can run it (roland/t-8/tests/m2t8_build.mjs).

export const VERSION = '0.5';
export const STEPS = 32;                   // steps in every file (LENGTH says how many play)
export const SLOTS = 64;                   // 4 banks x 16 patterns

// The T-8's rhythm tracks in file order. AC is the shared accent row. CY is in the file but the
// T-8 has no cymbal sound, so MIDI2t8 leaves it empty. From the factory patterns: LT plays fills
// (the Tom) and HT plays the backbeat on steps 5 and 13 (the Hand Clap).
export const TRACKS = ['AC', 'BD', 'SD', 'LT', 'HT', 'CY', 'CH', 'OH'];
export const VOICE_NAMES = { BD: 'Bass Drum', SD: 'Snare Drum', LT: 'Tom', HT: 'Hand Clap', CH: 'Closed Hat', OH: 'Open Hat' };

// GM drum note -> T-8 voice. Notes not listed are dropped (and counted).
export const DRUM_MAP = {
  35: 'BD', 36: 'BD',
  37: 'SD', 38: 'SD', 40: 'SD',
  39: 'HT',
  41: 'LT', 43: 'LT', 45: 'LT', 47: 'LT', 48: 'LT', 50: 'LT',
  42: 'CH', 44: 'CH', 51: 'CH', 54: 'CH', 59: 'CH',
  46: 'OH', 49: 'OH', 52: 'OH', 55: 'OH', 57: 'OH',
};

const pad = (n) => String(n).padStart(2, '0');
export const slotName = (i) => `${Math.floor(i / 16) + 1}-${pad(i % 16 + 1)}`;          // 0 -> "1-01"
export const slotPath = (kind, i) => {
  const b = pad(Math.floor(i / 16) + 1), n = pad(i % 16 + 1);
  return kind === 'bass' ? `BASS/PTN_BANK${b}/T8_BASS_PTN${b}_${n}.PRM` : `RHYTHM/PTN_BANK${b}/T8_RHYTHM_PTN${b}_${n}.PRM`;
};

// ---------- .PRM files ----------
const digit = (v) => (v >= 10 ? 'A' : String(Math.max(0, Math.round(v))));
// A cell read from a backup keeps its text (substep and probability digits) until it is edited.
const cell = (c) => (c ? c.raw ?? `1${digit(c.vel)}0AA` : '000AA');

export function writeRhythm({ length = 16, scale = 1, shuffle = 0, flam = 36, steps }) {
  const out = [`LENGTH\t= ${length}`, `SCALE\t= ${scale}`, `SHUFFLE\t= ${Math.round(shuffle * 10)}`, `FLAM\t= ${flam}`];
  for (let s = 0; s < STEPS; s++) {
    const row = steps[s] ?? {};
    out.push(`STEP ${s + 1}\t= ` + TRACKS.map((t) => `${t}=${row[t] ? cell(row[t]) : row['~' + t] ?? '000AA'}`).join(' '));
  }
  return out.join('\n') + '\n';
}

export function writeBass({ length = 16, triplet = 0, steps }) {
  const out = [`LENGTH\t= ${length}`, `TRIPLET\t= ${triplet}`];
  for (let s = 0; s < STEPS; s++) {
    const st = steps[s] ?? { state: 0 };
    const note = st.note ?? 36;                                     // new off and tie steps say 36
    out.push(`STEP ${s + 1}\t= STATE=${st.state} NOTE=${note} ACCENT=${st.accent ? 1 : 0} SLIDE=${st.slide ? 1 : 0}`);
  }
  return out.join('\n') + '\n';
}

// Reads either kind of file back into { length, shuffle, steps } (shuffle as the T-8 shows it).
export function readPrm(text) {
  const r = { steps: [] };
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^([A-Z ]+?)(?: (\d+))?\t= (.*)$/);
    if (!m) continue;
    if (m[1] === 'STEP') {
      const o = {};
      for (const [, k, v] of m[3].matchAll(/(\w+)=(\w+)/g)) o[k] = v;
      r.steps[m[2] - 1] = o;
    } else r[m[1].toLowerCase()] = Number(m[3]);
  }
  if ('shuffle' in r) r.shuffle /= 10;
  return r;
}

// ---------- Pattern objects (T8DECK) ----------
// A pattern as the editors use it: { slot, length (drums), blen (bass), shuffle (as the T-8 shows
// it), flam, scale, triplet, rhythm[32] { AC.. OH: { vel 1-10, raw } }, bass[32] { state, note, accent, slide } }.
export const blankPat = (slot) => ({
  slot, length: 16, blen: 16, shuffle: 0, flam: 36, scale: 1, triplet: 0,
  rhythm: Array.from({ length: STEPS }, () => ({})),
  bass: Array.from({ length: STEPS }, () => ({ state: 0 })),
});
const vel = (ch) => (ch === 'A' ? 10 : +ch);
export function patFromPrm(slot, rhText, bsText) {
  const p = blankPat(slot);
  if (rhText) {
    const r = readPrm(rhText);
    Object.assign(p, { length: r.length || 16, shuffle: r.shuffle ?? 0, flam: r.flam ?? 36, scale: r.scale ?? 1 });
    r.steps.forEach((st, i) => { if (st && i < STEPS) for (const k of TRACKS) {
      if (st[k]?.[0] === '1') p.rhythm[i][k] = { vel: vel(st[k][1]), raw: st[k] };
      else if (st[k] && st[k] !== '000AA') p.rhythm[i]['~' + k] = st[k];   // an off cell's other digits, kept as they were
    } });
  }
  if (bsText) {
    const r = readPrm(bsText);
    Object.assign(p, { blen: r.length || 16, triplet: r.triplet ?? 0 });
    r.steps.forEach((st, i) => {
      if (st && i < STEPS) p.bass[i] = { state: +st.STATE || 0, note: +st.NOTE || 36, accent: st.ACCENT === '1', slide: st.SLIDE === '1' };
    });
  }
  return p;
}
export const writePat = (p) => ({
  rhythm: writeRhythm({ length: p.length, scale: p.scale, shuffle: p.shuffle, flam: p.flam, steps: p.rhythm }),
  bass: writeBass({ length: p.blen ?? p.length, triplet: p.triplet, steps: p.bass }),
});

// A T-8 BACKUP folder from a folder picker (File objects): Map path -> text, paths as slotPath gives them.
export async function readBackup(fileList) {
  const m = new Map();
  for (const f of fileList) {
    const k = (f.webkitRelativePath || f.name).match(/(BASS|RHYTHM)\/PTN_BANK0[1-4]\/T8_(BASS|RHYTHM)_PTN0[1-4]_\d\d\.PRM$/i);
    if (k) m.set(k[0].toUpperCase(), await f.text());
  }
  return m;
}

// ---------- MIDI -> patterns ----------
const isBassProgram = (p) => p >= 32 && p <= 39;
const avg = (s) => s.notes.reduce((a, n) => a + n.note, 0) / (s.notes.length || 1);

// Default picks: drums = channel 10 parts; bass = a GM bass program, else the lowest melodic part.
export function defaultPicks(song) {
  const mel = song.sources.filter((s) => !s.isDrum && s.notes.length);
  const bass = mel.filter((s) => isBassProgram(s.program)).sort((a, b) => b.notes.length - a.notes.length)[0]
    ?? mel.slice().sort((a, b) => avg(a) - avg(b))[0];
  return {
    drums: song.sources.filter((s) => s.isDrum && s.notes.length).map((s) => s.id),
    bass: bass ? bass.id : '',
  };
}

// The step grid for a song: 16ths, or 8ths for compound meters (6/8, 9/8, 12/8), where a 16th grid
// leaves every other step empty and splits bars mid-pattern (Ian's RAWM SMF in 12/8, 12 Dec 2026).
export function autoGrid(song) {
  const { num, den } = song.timeSig;
  return den === 8 && num % 3 === 0 ? 8 : 16;
}
// Steps in one bar on a grid (8 or 16), or 0 if a bar isn't a whole number of steps.
export function stepsPerBar(song, grid) {
  const n = song.timeSig.num * grid / song.timeSig.den;
  return Number.isInteger(n) && n >= 1 ? n : 0;
}

// opts: { drums: [ids], bass: id, start: slot 0-63, bars: 1|2 (or steps: 16|32, read as 1|2 bars),
//         grid: 16|8 (step = 16th or 8th note; default autoGrid), fromBar: 1-based,
//         map: { gmNote: voice or '' } overrides DRUM_MAP }
export function arrange(song, opts) {
  const warn = [];
  const sig = `${song.timeSig.num}/${song.timeSig.den}`;
  let grid = opts.grid === 8 || opts.grid === 16 ? opts.grid : autoGrid(song);
  if (!stepsPerBar(song, grid)) grid = 16;
  let spb = stepsPerBar(song, grid);
  if (!spb || spb > STEPS) {
    warn.push(`A bar of ${sig} doesn't fit a T-8 pattern, so MIDI2t8 counts it in 16ths as if it were 4/4 and bar lines may fall mid-pattern.`);
    grid = 16; spb = 16;
  }
  const bars = Math.min(opts.bars ?? (opts.steps === 16 ? 1 : 2), Math.floor(STEPS / spb)) || 1;
  const per = bars * spb;                                               // steps per pattern
  const tps = song.ppq * 4 / grid;                                      // ticks per step
  const tempo = song.tempo * grid / 16;                                 // T-8 tempo counts 16ths
  if (grid === 8) warn.push(`Each T-8 step is an 8th note (the song is in ${sig}), so set the T-8 to ${Math.round(tempo)} BPM, half the MIDI file's ${Math.round(song.tempo)}.`);
  if (song.timeSigChanges) warn.push(`The time signature changes ${song.timeSigChanges} time${song.timeSigChanges > 1 ? 's' : ''}; patterns follow the first one (${sig}), so later bar lines may fall mid-pattern.`);
  if (song.tempoChanges) warn.push(`The song changes tempo ${song.tempoChanges} time${song.tempoChanges > 1 ? 's' : ''}; T-8 patterns hold no tempo, so set ${Math.round(tempo)} BPM on the T-8.`);

  const from = Math.max(0, ((opts.fromBar ?? 1) - 1) * spb);             // first step used
  const totalSteps = Math.max(1, Math.ceil(song.lengthTicks / tps) - from);
  const wanted = Math.ceil(totalSteps / per);
  const room = SLOTS - opts.start;
  const count = Math.min(wanted, room);
  if (wanted > room) warn.push(`The song needs ${wanted} patterns but only ${room} fit from ${slotName(opts.start)}; the last ${wanted - room} are left out.`);
  const pats = Array.from({ length: count }, (_, i) => ({
    slot: opts.start + i,
    length: Math.min(per, totalSteps - i * per),
    rhythm: Array.from({ length: STEPS }, () => ({})),
    bass: Array.from({ length: STEPS }, () => ({ state: 0 })),
  }));
  const at = (step) => { const k = step - from; if (k < 0) return null; const p = pats[Math.floor(k / per)]; return p ? [p, k % per] : null; };

  // Drums: quantise each hit to the nearest step; loudest hit wins a cell.
  const dropped = {}; let off = 0, drumHits = 0;
  for (const src of song.sources.filter((s) => opts.drums.includes(s.id))) {
    for (const n of src.notes) {
      const v = opts.map && n.note in opts.map ? opts.map[n.note] : DRUM_MAP[n.note];
      if (!v) { dropped[n.note] = (dropped[n.note] ?? 0) + 1; continue; }
      const step = Math.round(n.tick / tps);
      if (Math.abs(n.tick - step * tps) > tps / 4) off++;
      const hit = at(step); if (!hit) continue;
      const [p, k] = hit;
      const vel = Math.max(1, Math.min(10, Math.round(n.vel / 127 * 10)));
      const c = p.rhythm[k][v];
      if (!c || c.vel < vel) p.rhythm[k][v] = { vel };
      if (n.vel >= 112) p.rhythm[k].AC = { vel: 7 };
      drumHits++;
    }
  }
  const d = Object.entries(dropped);
  if (d.length) warn.push(`Drum notes left out (no T-8 sound, or set to Leave out): ${d.map(([k, c]) => `note ${k} (${c})`).join(', ')}.`);

  // Bass: one note per step (the lowest wins), held steps become ties, legato notes slide.
  const bs = song.sources.find((s) => s.id === opts.bass);
  let shifted = 0, clashes = 0;
  if (bs) {
    const notes = bs.notes.slice().sort((a, b) => a.tick - b.tick || a.note - b.note);
    const taken = new Set();
    for (let i = 0; i < notes.length; i++) {
      const n = notes[i];
      const step = Math.round(n.tick / tps);
      if (taken.has(step)) { clashes++; continue; }
      if (Math.abs(n.tick - step * tps) > tps / 4) off++;
      let note = n.note;
      while (note < 12) note += 12;
      while (note > 72) note -= 12;
      if (note !== n.note) shifted++;
      const hit = at(step); if (!hit) continue;
      const [p, k] = hit;
      const next = notes.slice(i + 1).find((m) => Math.round(m.tick / tps) > step);
      const nextStep = next ? Math.round(next.tick / tps) : Infinity;
      const len = Math.max(1, Math.min(Math.round(n.dur / tps), nextStep - step));
      const slide = !!next && n.tick + n.dur > next.tick && nextStep - step === len;
      p.bass[k] = { state: 1, note, src: n.note, accent: n.vel >= 112, slide: slide && len === 1 };
      taken.add(step);
      for (let j = 1; j < len; j++) {
        const h = at(step + j); if (!h) break;
        h[0].bass[h[1]] = { state: 2, slide: slide && j === len - 1 };
        taken.add(step + j);
      }
    }
    if (shifted) warn.push(`${shifted} bass note${shifted > 1 ? 's were' : ' was'} moved by octaves into the T-8's range (C0 to C5, MIDI 12 to 72).`);
    if (clashes) warn.push(`${clashes} bass note${clashes > 1 ? 's' : ''} landed on a step that already had a note (the T-8 bass plays one note at a time) and ${clashes > 1 ? 'were' : 'was'} left out.`);
  }
  if (off) warn.push(`${off} note${off > 1 ? 's' : ''} sat between ${grid === 8 ? '8ths' : '16ths'} (swing, triplets or played timing) and moved to the nearest step.`);

  return { pats, warn, drumHits, bassNotes: bs ? bs.notes.length - clashes : 0, tempo, per, spb, bars, grid, wanted };
}

// The files for a result: [{ name, text }], merged over the user's backup when given
// (backup: Map path -> text, paths as slotPath gives them).
// blank: start from all 64 slots empty (16 steps), so the download is a full set (Ian, 12 Dec 2026).
export function files(r, { shuffle = 0, backup = null, blank = false } = {}) {
  const out = new Map(backup ?? []);
  if (blank) for (let i = 0; i < SLOTS; i++) {
    out.set(slotPath('rhythm', i), writeRhythm({ steps: [] }));
    out.set(slotPath('bass', i), writeBass({ steps: [] }));
  }
  for (const p of r.pats) {
    out.set(slotPath('rhythm', p.slot), writeRhythm({ length: p.length, shuffle, steps: p.rhythm }));
    out.set(slotPath('bass', p.slot), writeBass({ length: p.length, steps: p.bass }));
  }
  return [...out].sort(([a], [b]) => a.localeCompare(b)).map(([name, text]) => ({ name, text }));
}

// True if a backup (Map path -> text) has any drum hit or bass note in that slot.
export function slotHasNotes(backup, i) {
  const rh = backup?.get(slotPath('rhythm', i)), bs = backup?.get(slotPath('bass', i));
  if (rh && readPrm(rh).steps.some((st) => st && Object.values(st).some((v) => !v.startsWith('0')))) return true;
  return !!bs && readPrm(bs).steps.some((st) => st && st.STATE !== '0');
}

// GM drum notes used by the chosen drum parts: [{ note, count }], lowest first.
export function drumNotes(song, ids) {
  const c = {};
  for (const s of song.sources) if (ids.includes(s.id)) for (const n of s.notes) c[n.note] = (c[n.note] ?? 0) + 1;
  return Object.entries(c).map(([note, count]) => ({ note: +note, count })).sort((a, b) => a.note - b.note);
}
