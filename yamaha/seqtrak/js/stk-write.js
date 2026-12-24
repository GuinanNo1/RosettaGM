// SEQTRAK writer core, shared by MIDI2Seqtrak and Tracks2Seqtrak (draft, 16 Dec 2026). No DOM, so Node
// tests drive it with tests/fake-seqtrak.js.
//
//   song (parseMidi()'s shape: ppq, tempo, timeSig, lengthTicks, sources [{ id, name, isDrum, program, notes }])
//   -> defaultRouting(song): drum notes -> the 7 drum tracks, melodic parts -> SYNTH 1/2, DX, re-typed drum tracks
//   -> buildPlan(song, routing, opts): cut into sections (one scene each), dedupe patterns, fit 6 patterns a track
//   -> writePlan(link, plan, slot): seqtrak-docs 14-song-mode.md §5, every write read back where it can be.
//
// Sounds: each track gets a SEQTRAK factory preset (data/seqtrak-presets.json, Bank MSB 63); the page offers
// a picker per track and suggestPreset() gives a default from the GM program or drum note by name words
// (Seqtrak2MIDI's drumNote / gmProgram, run backwards). The SeqtrakGM map comes later.
import {
  TRACKS, paramRequest, isReadOnly, isAllowedWrite, parse, hex, int7,
  projectSelect, presetSelect, retype, deletePattern, patternLength, trackMute, tempoWrite, patternModeWrite,
  stepNote, rollNote, addScene, removeScene, scenePattern, sceneMute, projectSave, patternSelect,
} from './stk-sysex.js?v=20261216a';
import { drumNote, gmProgram } from './s2m-core.js?v=20261216a';

export const WRITE_VERSION = '0.1.1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const STEP = 120;                         // SEQTRAK ticks a 16th step
export const SYNTH_PARTS = [7, 8, 9];     // SYNTH 1, SYNTH 2, DX
export const engineOf = (part, type) => (part === 9 ? 'DX' : part >= 7 || type === 2 ? 'Synth' : 'Drum');

// ---------- Presets ----------
// [{ num 1-2032, engine, name, cat, gm (program 0-127 or drum note) }], the GM guess made once.
export function presetList(presets) {
  return Object.entries(presets.msb63).map(([k, [engine, name, cat]]) => {
    const num = +k, T = { part: engine === 'Drum' ? 0 : 7, type: engine === 'Drum' ? 1 : 2, soundNumber: num - 1, soundName: name };
    const C = { ...T, soundName: ' ' };                 // category only (no name words match a space)
    const guess = engine === 'Drum' ? drumNote : gmProgram;
    return { num, engine, name, cat, gm: guess(T, presets), catGm: guess(C, presets) };
  });
}
// First preset of the engine whose name and category both point at the wanted GM sound, else its name,
// else the same GM family (8 programs), else the engine's first. want: GM program (melodic, 0-based) or GM drum note.
export function suggestPreset(list, engine, want) {
  const pool = list.filter((p) => p.engine === engine);
  if (want == null) return pool[0]?.num ?? null;
  const hit = pool.find((p) => p.gm === want && p.catGm === want) ?? pool.find((p) => p.gm === want)
    ?? (engine === 'Drum' ? null : pool.find((p) => (p.gm >> 3) === (want >> 3)))
    ?? pool[0];
  return hit?.num ?? null;
}

// ---------- Routing ----------
// Drum notes: fixed homes for the common ones; the rest by use to free drum tracks, but melodic parts
// beyond SYNTH 1, SYNTH 2 and DX get first claim on those (a lost string pad hurts more than a lost crash).
// Extra cymbals then share HAT 2 when it plays drums; anything else left over is reported.
const DRUM_HOME = { 35: 0, 36: 0, 38: 1, 40: 1, 39: 2, 42: 3, 44: 3, 46: 4 };
const CYMBALS = [49, 51, 52, 53, 55, 57, 59];
export function defaultRouting(song) {
  const count = {};
  for (const s of song.sources) if (s.isDrum) for (const n of s.notes) count[n.note] = (count[n.note] ?? 0) + 1;
  const drums = {};                      // GM note -> part (null: left out)
  const used = new Set();
  for (const [n, part] of Object.entries(DRUM_HOME)) if (count[n]) { drums[n] = part; used.add(part); }
  const melodic = song.sources.filter((s) => !s.isDrum && s.notes.length).sort((a, b) => b.notes.length - a.notes.length);
  const free = [5, 6, 2, 4, 1, 3, 0].filter((p) => !used.has(p));
  const forMelody = Math.min(free.length, Math.max(0, melodic.length - SYNTH_PARTS.length));
  const drumFree = free.slice(0, free.length - forMelody);
  const rest = Object.keys(count).filter((n) => drums[n] == null).sort((a, b) => count[b] - count[a] || a - b);
  for (const n of rest) {
    if (drumFree.length) { const p = drumFree.shift(); drums[n] = p; used.add(p); }
    else drums[n] = CYMBALS.includes(+n) && used.has(4) && Object.values(drums).includes(4) ? 4 : null;
  }
  // Melodic parts, busiest first: SYNTH 1, SYNTH 2, DX, then drum tracks the drums left free (re-typed to Synth).
  const slots = [...SYNTH_PARTS, ...[6, 5, 4, 3, 2, 1, 0].filter((p) => !used.has(p))];
  const parts = {};                      // source id -> part
  melodic.forEach((s, i) => { parts[s.id] = slots[i] ?? null; });
  return { drums, parts };
}

// The type each part needs (1 Drum, 2 Synth), and what plays on it, from a routing.
export function partUse(song, routing) {
  const use = Array.from({ length: 11 }, (_, p) => ({ part: p, track: TRACKS[p], drumNotes: [], sources: [], type: null }));
  for (const [n, p] of Object.entries(routing.drums)) if (p != null) use[p].drumNotes.push(+n);
  for (const s of song.sources) {
    const p = routing.parts[s.id];
    if (!s.isDrum && p != null) use[p].sources.push(s);
  }
  for (const u of use) {
    if (u.part <= 6 && u.sources.length) u.type = 2;
    else if (u.part <= 6 && u.drumNotes.length) u.type = 1;
    else if (u.part >= 7 && u.sources.length) u.type = u.part === 9 ? 4 : 2;
  }
  return use;
}
// The default preset per used part: most-hit drum note, or the first source's GM program.
export function defaultSounds(song, use, list) {
  const out = {};
  for (const u of use) {
    if (!u.type) continue;
    if (u.type === 1) {
      const hits = {};
      for (const s of song.sources) if (s.isDrum) for (const n of s.notes) if (u.drumNotes.includes(n.note)) hits[n.note] = (hits[n.note] ?? 0) + 1;
      const top = Object.keys(hits).sort((a, b) => hits[b] - hits[a])[0];
      out[u.part] = suggestPreset(list, 'Drum', top == null ? null : +top);
    } else {
      const s = [...u.sources].sort((a, b) => b.notes.length - a.notes.length)[0];
      out[u.part] = suggestPreset(list, engineOf(u.part, u.type), s?.program ?? 0);
    }
  }
  return out;
}

// ---------- Plan ----------
// Sections of `bars` bars (auto: the shortest of 1, 2, 4, 8 bars where every track needs at most 6 different
// patterns and the song needs at most 16 scenes). Patterns are as long as a section (max 128 steps).
export function buildPlan(song, routing, { sounds = {}, bars = 'auto', tempo } = {}) {
  const warn = [];
  const use = partUse(song, routing);
  for (const u of use) if (u.type === 2 && u.part <= 6 && u.drumNotes.length) warn.push(`${u.track} plays a melodic part, so its drum notes (${u.drumNotes.join(', ')}) are left out.`);
  const spb = stepsPerBarOf(song.timeSig);
  const toStep = 4 / song.ppq;                       // source ticks -> 16th steps
  const total = Math.max(1, Math.ceil(song.lengthTicks * toStep - 1e-6));
  // Events per part in steps (float), drum notes merged to one note per step.
  const ev = use.map((u) => {
    const out = [];
    if (u.type === 1) {
      const at = new Map();
      for (const s of song.sources) if (s.isDrum) for (const n of s.notes) {
        if (!u.drumNotes.includes(n.note)) continue;
        const step = Math.round(n.tick * toStep);
        const prev = at.get(step);
        if (!prev || n.vel > prev.vel) at.set(step, { t: step, note: 60, gm: n.note, vel: n.vel, len: Math.max(1, n.dur * toStep), drum: true });
      }
      out.push(...at.values());
    } else if (u.type) {
      for (const s of u.sources) for (const n of s.notes) out.push({ t: n.tick * toStep, note: n.note, vel: n.vel, len: Math.max(1 / STEP, n.dur * toStep) });
    }
    return out.sort((a, b) => a.t - b.t || a.note - b.note);
  });
  const options = [1, 2, 4, 8].filter((b) => b * spb <= 128);
  if (!options.length) options.push(Math.max(1, Math.floor(128 / spb)));
  const tryBars = (b) => cut(ev, use, b * spb, total);
  let chosen = null;
  if (bars !== 'auto' && options.includes(+bars)) chosen = { bars: +bars, ...tryBars(+bars) };
  else {
    for (const b of options) {
      const r = tryBars(b);
      if (r.sections.length <= 16 && r.maxPatterns <= 6) { chosen = { bars: b, ...r }; break; }
    }
    if (!chosen) {                                   // nothing fits: the longest sections, then trim
      const b = options.at(-1);
      chosen = { bars: b, ...tryBars(b) };
    }
  }
  const { sections, patterns } = chosen;
  while (sections.length > 1 && sections.at(-1).pick.every((v) => v < 0)) sections.pop();   // silent tail
  const steps = chosen.bars * spb;
  if (sections.length > 16) {
    warn.push(`The song needs ${sections.length} sections of ${chosen.bars} bar${chosen.bars > 1 ? 's' : ''}; the SEQTRAK has 16 scenes, so only the first 16 (bars 1-${16 * chosen.bars}) are written.`);
    sections.length = 16;
  }
  // Keep at most 6 patterns a track: the most used ones; sections that needed another are muted there.
  const tracks = [];
  for (const u of use) {
    if (!u.type) continue;
    const pats = patterns[u.part];
    const usedIn = pats.map((_, i) => sections.filter((s) => s.pick[u.part] === i).length);
    const keep = pats.map((_, i) => i).filter((i) => usedIn[i]).sort((a, b) => usedIn[b] - usedIn[a] || a - b).slice(0, 6).sort((a, b) => a - b);
    const lost = pats.map((_, i) => i).filter((i) => usedIn[i] && !keep.includes(i));
    if (lost.length) warn.push(`${u.track} needs ${keep.length + lost.length} different patterns and the SEQTRAK has 6 a track: it is silent in ${lost.reduce((a, i) => a + usedIn[i], 0)} scene(s). Try longer sections.`);
    const remap = new Map(keep.map((i, k) => [i, k]));
    for (const s of sections) s.pick[u.part] = remap.has(s.pick[u.part]) ? remap.get(s.pick[u.part]) : -1;
    tracks.push({
      part: u.part, track: TRACKS[u.part], type: u.type === 4 ? 4 : u.type, sound: sounds[u.part] ?? null,
      drumNotes: u.drumNotes, sources: u.sources.map((s) => s.name),
      program: u.sources[0]?.program ?? null,
      patterns: keep.map((i) => ({ steps, events: pats[i] })),
    });
  }
  const dropped = Object.entries(routing.drums).filter(([, p]) => p == null).map(([n]) => +n);
  const skipped = song.sources.filter((s) => !s.isDrum && s.notes.length && routing.parts[s.id] == null);
  if (dropped.length) warn.push(`Drum notes with no SEQTRAK track are left out: ${dropped.join(', ')}.`);
  if (skipped.length) warn.push(`Parts with no SEQTRAK track are left out: ${skipped.map((s) => s.name).join(', ')}.`);
  const bpm = Math.round(tempo ?? song.tempo ?? 120);
  if (bpm < 5 || bpm > 300) warn.push(`Tempo ${bpm} BPM is outside the SEQTRAK's range; written as ${Math.min(300, Math.max(5, bpm))}.`);
  return {
    tempo: Math.min(300, Math.max(5, bpm)), bars: chosen.bars, steps, tracks,
    scenes: sections.map((s) => s.pick.slice()), warn,
    notes: tracks.reduce((a, t) => a + t.patterns.reduce((b, p) => b + p.events.length, 0), 0),
  };
}
function stepsPerBarOf(ts) {
  const n = ((ts?.num ?? 4) * 16) / (ts?.den ?? 4);
  return Number.isInteger(n) && n >= 1 && n <= 128 ? n : 16;
}
// Cut every part's events into sections of len steps; patterns per part deduplicated by content.
// An event is { time (SEQTRAK ticks from the pattern start), note, vel, gate (ticks), step (drum) }.
function cut(ev, use, len, total) {
  const n = Math.ceil(total / len);
  const sections = Array.from({ length: n }, () => ({ pick: new Array(11).fill(-1) }));
  const patterns = use.map(() => []);
  let maxPatterns = 0;
  for (const u of use) {
    if (!u.type) continue;
    const keys = new Map();
    const per = Array.from({ length: n }, () => []);
    for (const e of ev[u.part]) {
      const s = Math.floor((e.drum ? e.t : e.t + 1e-6) / len);
      if (s >= n || s < 0) continue;
      const rel = e.t - s * len;
      const gate = Math.max(1, Math.min(16383, Math.round(e.len * STEP), Math.round((len - rel) * STEP)));
      per[s].push(e.drum
        ? { step: Math.round(rel), note: 60, gm: e.gm, vel: clampVel(e.vel), gate: Math.min(gate, 16383) }
        // Piano-roll time counts from the step centre (seqtrak-docs): step s starts at s*120 + 60. Open question.
        : { time: Math.round(rel * STEP) + 60, note: e.note, vel: clampVel(e.vel), gate });
    }
    for (let s = 0; s < n; s++) {
      if (!per[s].length) continue;
      const key = JSON.stringify(per[s]);
      if (!keys.has(key)) { keys.set(key, patterns[u.part].length); patterns[u.part].push(per[s]); }
      sections[s].pick[u.part] = keys.get(key);
    }
    maxPatterns = Math.max(maxPatterns, patterns[u.part].length);
  }
  return { sections, patterns, maxPatterns };
}
const clampVel = (v) => Math.max(1, Math.min(127, Math.round(v || 100)));

// Scene mutes chosen on the page: "scene:part" keys. Returns a copy of the plan with those cells silent.
export function withMutes(plan, muted) {
  const scenes = plan.scenes.map((row, s) => row.map((v, p) => (muted.has(`${s}:${p}`) ? -1 : v)));
  return { ...plan, scenes };
}

// The plan as a song for the General MIDI preview player (SongPreview in
// native-instruments/maschine/js/m2mid/preview.js): scenes in order, each plan.steps long, muted cells silent.
// Drum tracks play their GM drum notes, the others their source's GM program. Rough guide only: the SEQTRAK
// plays its own presets.
export function previewSong(plan) {
  const ppq = 4 * STEP, len = plan.steps * STEP;
  const tracks = plan.tracks.map((T) => ({ key: T.track, kind: T.type === 1 ? 'drums' : 'inst', gmProgram: (T.program ?? 0) + 1, events: [] }));
  plan.scenes.forEach((row, s) => plan.tracks.forEach((T, i) => {
    const pick = row[T.part];
    if (pick < 0 || !T.patterns[pick]) return;
    for (const e of T.patterns[pick].events) {
      const t = T.type === 1 ? e.step * STEP : Math.max(0, e.time - 60);
      tracks[i].events.push({ tick: s * len + t, dur: Math.min(e.gate, 16383), note: T.type === 1 ? (e.gm ?? 38) : e.note, vel: e.vel });
    }
  }));
  return { ppq, beats: (plan.scenes.length * len) / ppq, tracks: tracks.filter((t) => t.events.length), sceneTicks: len };
}

// ---------- Link ----------
// Like Seqtrak2MIDI's link, but writes pass isAllowedWrite instead of only Pattern Select. Paced 2 ms.
export class WriteLink {
  constructor(input, output) {
    this.input = input; this.output = output;
    this.raw = []; this.waiters = []; this.t0 = Date.now();
    this.counts = { sent: 0, received: 0, noReply: 0, writes: 0 };
    input.onmidimessage = (e) => this.receive(e.data);
  }
  send(msg) {
    const write = !isReadOnly(msg);
    if (write && !isAllowedWrite(msg)) throw new Error(`Refused to send: ${hex(msg)}`);
    this.raw.push({ t: Date.now() - this.t0, dir: 'out', hex: hex(msg) });
    this.counts.sent++; if (write) this.counts.writes++;
    this.output.send(msg);
  }
  async write(msg) { this.send(msg); await sleep(2); }
  receive(data) {
    if (data[0] >= 0xF8) return;
    this.counts.received++;
    this.raw.push({ t: Date.now() - this.t0, dir: 'in', hex: hex(data) });
    const p = parse(data);
    const i = this.waiters.findIndex((w) => w.match(p));
    if (i >= 0) { const [w] = this.waiters.splice(i, 1); w.resolve(p); }
  }
  wait(match, ms) {
    return new Promise((resolve) => {
      const w = { match, resolve };
      this.waiters.push(w);
      setTimeout(() => { const i = this.waiters.indexOf(w); if (i >= 0) { this.waiters.splice(i, 1); resolve(null); } }, ms);
    });
  }
  async param(ah, am, al, { timeout = 250, tries = 4 } = {}) {
    for (let k = 0; k < tries; k++) {
      const got = this.wait((p) => p.kind === 'param' && p.ah === ah && p.am === am && p.al === al, timeout);
      this.send(paramRequest(ah, am, al));
      const r = await got;
      if (r) return r.data;
    }
    this.counts.noReply++;
    return null;
  }
  close() { this.input.onmidimessage = null; }
}

// ---------- Write ----------
// slot: the project slot (0-7) the user picked. Every step re-checks that the SEQTRAK is still on it.
export async function writePlan(L, plan, slot, prog = () => {}, { save = true } = {}) {
  const log = { slot, warnings: [...plan.warn], steps: [] };
  const say = (t, f) => { prog(t, f); log.steps.push(t); };

  say('Checking the SEQTRAK…', 0.01);
  const seq = await L.param(0x01, 0x10, 0x20, { timeout: 500 });
  if (!seq) throw new Error('No reply from the SEQTRAK. Check the ports, that the SEQTRAK app is closed, and that USB MIDI is on.');
  if (seq[0] !== 0) throw new Error('The SEQTRAK is playing. Stop playback, then press Write again.');
  if ((await L.param(0x01, 0x10, 0x22))?.[0]) throw new Error('The SEQTRAK is sampling. Finish sampling, then press Write again.');

  say(`Switching to project ${slot + 1}…`, 0.03);
  let on = false;
  for (let k = 0; k < 4 && !on; k++) {
    for (const m of projectSelect(slot)) await L.write(m);
    await sleep(300);
    on = (await L.param(0x01, 0x10, 0x15))?.[0] === slot;
  }
  if (!on) throw new Error(`The SEQTRAK did not switch to project ${slot + 1}. Nothing was written.`);
  const guard = async () => {
    const cur = (await L.param(0x01, 0x10, 0x15))?.[0];
    if (cur !== slot) throw new Error(`The SEQTRAK is no longer on project ${slot + 1}${cur != null ? ` (it shows project ${cur + 1})` : ''}. Writing stopped.`);
  };

  await L.write(patternModeWrite(1));                 // patterns 4-6 need Pattern Select Mode = advanced
  if ((await L.param(0x30, 0x40, 0x79))?.[0] !== 1) throw new Error('Could not set Pattern Select Mode. Nothing else was written.');

  // Track types: drum tracks that carry a melody become Synth tracks, drum tracks back to Drum. One at a time.
  for (const T of plan.tracks) {
    if (T.part > 6) continue;
    const now = (await L.param(0x01, 0x10 | T.part, 0x3C))?.[0];
    if (now === T.type) continue;
    await guard();
    say(`Making ${T.track} a ${T.type === 2 ? 'Synth' : 'Drum'} track…`, 0.05);
    const ack = L.wait((p) => p.kind === 'param' && p.ah === 0x01 && p.am === 0x33 && p.al === 0x01 && p.data[0] === T.part, 6000);
    await L.write(retype(T.part, T.type));
    const a = await ack;
    if (!a || a.data[1] !== 0) throw new Error(`The SEQTRAK refused to change ${T.track}'s type${a ? ` (reason ${a.data[1]})` : ' (no reply)'}. Writing stopped.`);
    await sleep(100);
  }

  // Sounds: load each preset, wait, read it back (seqtrak-docs: load every preset first, then the rest).
  for (const T of plan.tracks) {
    if (!T.sound) continue;
    say(`Loading ${T.track}'s sound (preset ${T.sound})…`, 0.08);
    let got = null;
    for (let k = 0; k < 3; k++) {
      for (const m of presetSelect(T.part, T.sound)) await L.write(m);
      await sleep(250);
      const d = await L.param(0x01, 0x10 | T.part, 0x33);
      got = d ? int7(d) + 1 : null;
      if (got === T.sound) break;
    }
    if (got !== T.sound) log.warnings.push(`${T.track}'s sound did not read back as preset ${T.sound}${got ? ` (it shows ${got})` : ''}: pick it by hand.`);
  }

  // Patterns: clear all six on every track this project uses, then write each pattern into its slot.
  const total = Math.max(1, plan.notes);
  let done = 0;
  for (const T of plan.tracks) {
    await guard();
    say(`Clearing ${T.track}…`, 0.1 + 0.8 * (done / total));
    for (let n = 0; n < 6; n++) await L.write(deletePattern(T.part, n));
    await L.write(trackMute(T.part, false));
    for (let n = 0; n < T.patterns.length; n++) {
      const P = T.patterns[n];
      let sel = false;
      for (let k = 0; k < 3 && !sel; k++) {
        await L.write(patternSelect(T.part, n));
        await sleep(10);
        sel = (await L.param(0x30, 0x50 | T.part, 0x0F))?.[0] === n;
      }
      // An unreachable slot lands on another pattern and would overwrite it: stop instead.
      if (!sel) throw new Error(`${T.track} would not select pattern ${n + 1}. Writing stopped so no other pattern is overwritten.`);
      await L.write(patternLength(T.part, n, P.steps));
      say(`Writing ${T.track} pattern ${n + 1} (${P.events.length} notes)…`, 0.1 + 0.8 * (done / total));
      for (const e of P.events) {
        await L.write(T.type === 1 ? stepNote(T.part, e.step, e.note, e.vel, e.gate) : rollNote(T.part, e.time, e.note, e.vel, e.gate));
        done++;
      }
      // Read the pattern length back: a cheap check that the writes reached this pattern.
      const len = await L.param(0x30, 0x50 | T.part, 0x16 + 2 * n);
      if (!len || int7(len) !== P.steps) log.warnings.push(`${T.track} pattern ${n + 1}: the length did not read back as ${P.steps} steps.`);
    }
    await L.write(patternSelect(T.part, 0));
  }

  await guard();
  say('Tempo and scenes…', 0.92);
  await L.write(tempoWrite(plan.tempo));
  for (let s = 0; s < 16; s++) {
    const d = await L.param(0x71, 0x40, s, { tries: 3 });
    const exists = !!(d && d.length);
    if (s < plan.scenes.length) {
      if (!exists) await L.write(addScene(s));
      for (let p = 0; p < 11; p++) {
        const pick = plan.scenes[s][p];
        await L.write(scenePattern(p, s, Math.max(0, pick)));
        await L.write(sceneMute(p, s, pick < 0));
      }
    } else if (exists) await L.write(removeScene(s));   // an older scene would play after the song
  }
  // Read the scenes back.
  for (let s = 0; s < plan.scenes.length; s++) {
    const d = await L.param(0x71, 0x40, s, { tries: 4 });
    const ok = d && d.length >= 25 && plan.scenes[s].every((pick, p) => d[2 + p] === Math.max(0, pick) && d[14 + p] === (pick < 0 ? 1 : 0));
    if (!ok) log.warnings.push(`Scene ${s + 1} did not read back as written.`);
  }

  if (save) {
    await guard();
    say('Saving the project on the SEQTRAK…', 0.98);
    await L.write(projectSave());
    await sleep(200);
  }
  log.counts = { ...L.counts };
  say(`Done: ${plan.notes} notes in ${plan.tracks.length} tracks, ${plan.scenes.length} scene${plan.scenes.length > 1 ? 's' : ''}.`, 1);
  return log;
}
