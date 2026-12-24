// MIDI2Tracker and TrackerGM checks, from the repo root:
//   node polyend/tracker/tests/m2tr_check.mjs [song.mid …] [--out DIR]
// Always: every TrackerGM range as a .pti, with the firmware's own point arithmetic (Snap to zero on), and a made-up song.
// Each song is converted, written, read back and played from the files, and every note is looked for in the MIDI file.
// --out writes the project folders to DIR. Part of RosettaGM (MPL-2.0).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, basename } from 'node:path';
import * as T from '../js/ptfile.js';
import * as G from '../js/tgm.js';
import * as M from '../js/m2tr-core.js';
import { parseMidi, inMainMeter } from '../../../novation/circuit/js/midifile.js';

const root = new URL('../../../', import.meta.url).pathname;
const tgm = JSON.parse(readFileSync(join(root, 'polyend/tracker/data/trackergm.json'), 'utf8'));
const get = (f) => new Uint8Array(readFileSync(join(root, f.startsWith('kits/') ? 'polyend/tracker/pack' : 'teenage-engineering/ep/pack/EP_GM', f)));
let bad = 0, good = 0;
const check = (ok, what) => { if (ok) good++; else { bad++; console.log(`FAILED ${what}`); } };

// AudioPlayMemory::calculatePointPositionAndSnapToZero, in the words of our own format notes
function snapped(point, a) {
  const at = T.pointToFrame(point, a.length), zero = (i) => a[i] === 0 || (Math.abs(a[i]) <= 10 && (a[i] * a[Math.max(0, i - 1)] < 0 || a[i] * a[Math.min(a.length - 1, i + 1)] < 0));
  let up = 64, down = 64;
  if (65535 - point < 64) up = 65535 - point; else if (point < 64) down = point;
  if (up < 64) down += 64 - up; else if (down < 64) up += 64 - down;
  if (at + up >= a.length) return at;
  let lo = -1, hi = -1;
  for (let i = Math.max(0, at - down); i <= at; i++) if (zero(i)) { lo = i; break; }
  for (let i = at; i <= at + up; i++) if (zero(i)) { hi = i; break; }
  if (lo < 0 && hi < 0) return at;
  if (hi >= 0 && (lo < 0 || hi - at <= at - lo)) return hi;
  return lo;
}

// ---------- the sounds ----------
let ranges = 0, loops = 0, packBytes = 0;
for (const p of tgm.programs) {
  const w = G.readEpgm(get(p.file)), zones = G.zonesOf(p);
  check(zones.length === w.regions.length, `${p.name}: ranges match its WAV`);
  packBytes += G.programPti(p, w).length;
  for (const z of zones) {
    ranges++;
    const cut = G.cutZone(w, z.i), ins = G.zoneInstrument(p, z, cut), back = T.readPti(T.writePti(ins, cut.audio)), i = back.instrument;
    check(back.crcOk && i.length === cut.audio.length && !back.right, `${p.name} range ${z.i}: reads back`);
    check(i.tune + i.tuneResample === 60 - z.root && Math.abs(i.tune) <= 24, `${p.name} range ${z.i}: tuned to its root`);
    if (!cut.loop) { check(i.playMode === T.PLAY_MODE.oneShot, 'one-shot'); continue; }
    loops++;
    const r = w.regions[z.i], n = r['sound.loopend'] - r['sound.loopstart'];
    const [a, b] = [i.loopPoint1, i.loopPoint2].map((q) => T.pointToFrame(q, i.length)), [sa, sb] = [i.loopPoint1, i.loopPoint2].map((q) => snapped(q, back.left));
    check(b - a === n && sa === a && sb === b, `${p.name} range ${z.i}: loop ${a}-${b} stays ${n} frames long with Snap to zero (${sa}-${sb})`);
    let same = true;
    for (let k = -1; k < 200; k++) if (k >= 0 && Math.abs(back.left[a + k] - back.left[b + k]) > 2) same = false;
    const jump = Math.abs(back.left[b] - back.left[b - 1]), usual = Math.max(...Array.from({ length: 400 }, (_, k) => Math.abs(back.left[b + k - 200] - back.left[b + k - 201])));
    check(same && jump <= usual, `${p.name} range ${z.i}: the loop meets itself`);
  }
}
for (const k of tgm.kits) {
  const pcm = G.readKit(get(k.file)), cut = G.cutKit(k, pcm), few = G.cutKit(k, pcm, new Set([36, 38, 42]));
  packBytes += G.kitPti(k, pcm).length;
  check(k.starts.length === 48 && k.starts.at(-1) === pcm.length && cut.slices.length === 47, `${k.name}: 47 drums`);
  check(few.audio.length === G.kitFrames(k, new Set([36, 38, 42])) && few.slices.length === 47, `${k.name}: used drums only keeps the notes`);
  k.starts.slice(0, -1).forEach((s, i) => { const at = snapped(cut.slices[i], cut.audio); check(Math.abs(at - s) <= 64, `${k.name} drum ${35 + i}: starts ${at - s} frames off`); });
}
check(G.kitNote(35) === 24 && G.kitNote(81) === 70, 'kit notes 24 to 70');
console.log(`TrackerGM: ${ranges} ranges (${loops} loops), ${tgm.kits.length} kits; the 136-instrument pack is ${(packBytes / 1048576).toFixed(1)} MB`);

// ---------- playing a project from its files ----------
function play(files) {
  const proj = T.readProject(files.find((f) => f.path.endsWith('project.mt')).bytes), pats = {}, ins = {}, out = [];
  for (const f of files) {
    let m = f.path.match(/pattern_(\d+)\.mtp$/); if (m) pats[+m[1]] = T.readPattern(f.bytes);
    m = f.path.match(/instruments\/(\d+) (.+)\.pti$/); if (m) ins[+m[1] - 1] = { ...T.readPti(f.bytes).instrument, slot: m[1], name: m[2] };
  }
  let tempo = proj.tempo, now = 0, count = 0;                                       // seconds
  for (const n of proj.playlist) {
    const p = pats[n], len = p.tracks[0].length;
    for (let st = 0; st < len; st++) {
      for (let t = 0; t < 8; t++) for (const f of p.tracks[t].steps[st].fx) if (f.type === T.FX.TEMPO) { if (f.value <= 4) throw new Error('a tempo effect would stop the song'); tempo = f.value * 2; }
      for (let t = 0; t < 8; t++) {
        const c = p.tracks[t].steps[st];
        if (c.note === T.NOTE_EMPTY) continue;
        const at = now + (M.microTicks(c.micromove) / 48) * (15 / tempo);
        if (c.note < 0) { out.push({ t, at, off: true }); continue; }
        const i = ins[c.instrument];
        if (!i) throw new Error(`no instrument in slot ${c.instrument + 1}`);
        out.push({ t, at, note: i.playMode === T.PLAY_MODE.beatSlice ? c.note + 11 : c.note, drum: i.playMode === T.PLAY_MODE.beatSlice, dies: i.playMode === T.PLAY_MODE.oneShot, pos: count + M.microTicks(c.micromove) / 48, vol: c.volume, gate: c.fx[0].type === T.FX.GATE_LENGTH ? (M.gateTicks(c.fx[0].value) / 48) * (15 / tempo) : 0 });
      }
      now += 15 / tempo; count++;
    }
  }
  return { proj, pats, ins, out, seconds: now };
}
const secondsAt = (song, tick) => { let s = 0, at = 0, bpm = song.tempo; for (const x of song.tempos) { if (x.tick >= tick) break; s += ((x.tick - at) / song.ppq) * (60 / bpm); at = x.tick; bpm = x.bpm; } return s + ((tick - at) / song.ppq) * (60 / bpm); };

async function convert(name, song, opts = {}, sopts = {}) {
  const r = M.arrange(song, tgm, { tracks: M.defaultTracks(song, tgm), timing: 'exact', ...opts }), plan = M.planSounds(r, tgm, sopts);
  M.setVolumes(r, plan);
  const pats = M.makePatterns(r, plan), sounds = await M.loadSounds(plan, get), files = M.buildProject({ name, r, plan, sounds, pats });
  return { r, plan, pats, files, sounds };
}
async function checkSong(name, song, opts, sopts) {
  const c = await convert(name, song, opts, sopts), { r, plan, pats, files } = c, p = play(files), lost = Object.values(r.stats.dropped).reduce((a, b) => a + b, 0);
  const notes = p.out.filter((x) => !x.off);
  check(notes.length === r.stats.placed && r.stats.placed + lost === r.stats.notes, `${name}: ${notes.length} notes in the files, ${r.stats.placed} placed, ${lost} left out of ${r.stats.notes}`);
  // Where each note is, in steps, against the MIDI file; then how long the song takes with its tempo changes.
  const want = new Map(), unit = (song.ppq / 4) / r.mult;
  for (const q of song.sources) for (const n of q.notes) { const k = q.isDrum ? `d${M.gmDrum(n.note)}` : `${Math.min(119, n.note)}`; if (!want.has(k)) want.set(k, []); want.get(k).push(n.tick / unit); }
  let worst = 0;
  for (const x of notes) worst = Math.max(worst, Math.min(...(want.get(x.drum ? `d${x.note}` : `${x.note}`) ?? [Infinity]).map((w) => Math.abs(w - x.pos))));
  check(worst < (opts?.timing === 'tidy' ? 0.2 : 0.04), `${name}: a note is ${worst.toFixed(2)} steps from where the MIDI file has it`);
  const long = secondsAt(song, r.steps * unit);
  check(Math.abs(p.seconds / long - 1) < 0.015, `${name}: ${p.seconds.toFixed(1)} s long, ${long.toFixed(1)} in the MIDI file`);
  check(plan.list.length <= 48 && Object.keys(p.ins).length === plan.list.length, `${name}: ${plan.list.length} instruments`);
  const bytes = files.filter((f) => f.path.endsWith('.pti')).reduce((n, f) => n + f.bytes.length - 392, 0);
  check(bytes <= plan.limit === plan.fits, `${name}: memory ${bytes} against ${plan.limit}, fits: ${plan.fits}`);
  check(Math.abs(bytes - plan.bytes) < 20000 * plan.list.length, `${name}: the memory estimate is close (${bytes} / ${plan.bytes})`);
  check(notes.every((x) => x.vol >= 1 && x.vol <= 100), `${name}: volumes 1 to 100`);
  const vols = notes.map((x) => x.vol).sort((a, b) => a - b);
  // Held notes end: nothing sounds on a track after its last OFF.
  const tr = Array(8).fill(null); p.out.forEach((x) => { tr[x.t] = x; });
  check(tr.every((x) => !x || x.off || x.drum || x.gate || x.dies), `${name}: every track ends silent`);
  console.log(`${name}: ${r.count} x ${r.perPattern} steps, ${Object.keys(pats.patterns).length} patterns, ${plan.list.length} instruments, ${(bytes / 1048576).toFixed(1)} MB${plan.gave.length ? ` (gave up ${plan.gave})` : ''}; ${lost} of ${r.stats.notes} left out, ${r.stats.moved} borrowed, ${r.stats.cut} cut short; volumes ${vols[0]}-${vols[vols.length >> 1]}-${vols.at(-1)}; tempos ${r.tempos.length}; worst ${worst.toFixed(2)} steps, ${p.seconds.toFixed(1)}/${long.toFixed(1)} s`);
  return c;
}

// ---------- a made-up song ----------
const src = (id, channel, program, notes, cc = {}) => ({ id, index: +id.slice(1), name: id, channel, program, isDrum: channel === 9, notes, cc, range: [Math.min(...notes.map((n) => n.note)), Math.max(...notes.map((n) => n.note))] });
const n = (tick, note, dur, vel = 100) => ({ tick, note, dur, vel });
const made = { ppq: 96, tempo: 120, tempos: [{ tick: 0, bpm: 120 }], tempoChanges: 0, timeSig: { num: 4, den: 4 }, timeSigChanges: 0, lengthTicks: 96 * 32, sources: [
  src('t1', 0, 0, Array.from({ length: 8 }, (_, b) => [60, 64, 67].map((k) => n(b * 384 / 2, k, 180))).flat(), { 7: 100, 10: 30 }),
  src('t2', 1, 33, Array.from({ length: 32 }, (_, i) => n(i * 48, 36 + (i % 4), 20))),
  src('t3', 2, 48, [n(0, 72, 1500), n(1536, 74, 1500)]),
  src('t4', 9, 0, Array.from({ length: 64 }, (_, i) => [n(i * 24, 42, 10, i % 2 ? 60 : 100), ...(i % 8 === 0 ? [n(i * 24, 36, 10)] : []), ...(i % 8 === 4 ? [n(i * 24 + 5, 38, 10)] : [])]).flat()),
] };
{
  const { r, pats, plan, files } = await checkSong('made up', made);
  check(!Object.keys(r.stats.dropped).length && !r.stats.cut, 'made up: nothing left out or cut');
  check(pats.playlist.length === 2 && r.perPattern === 64, `made up: 2 patterns of 4 bars (${pats.playlist})`);
  const p = play(files), snare = p.out.find((x) => x.drum && x.note === 38), bass = p.out.find((x) => x.note === 36 && !x.drum);
  check(Math.abs(snare.at - (4 * 24 + 5) / 96 * 0.5) < 0.004, `made up: the late snare keeps its place (${snare.at})`);
  check(bass.gate > 0.08 && bass.gate < 0.13, `made up: a short bass note is gated (${bass.gate} s)`);
  check(plan.list.find((e) => e.p?.program === 1)?.pan === 23, 'made up: the piano is panned left');
  const tidy = await checkSong('made up, tidy', made, { timing: 'tidy' });
  check(tidy.r.stats.placed === r.stats.placed, 'tidy keeps the notes');
  await checkSong('made up, 32nds', made, { half: true });
  const one = await checkSong('made up, one instrument a part', made, {}, { zones: 'one', kit: 'used' });
  check(one.plan.list.length === 4, 'one instrument a part');
  const faster = { ...made, tempos: [{ tick: 0, bpm: 120 }, { tick: 768, bpm: 140 }], tempoChanges: 1 };
  const f = await convert('faster', faster), pf = play(f.files), late = pf.out.findLast((x) => x.drum);
  check(f.r.tempos.length === 2 && Math.abs(late.at - secondsAt(faster, 63 * 24)) < 0.01, `a tempo change is followed (${late.at})`);
  const part = await convert('bars', made, { fromBar: 3, bars: 1 });
  check(part.r.count === 1 && part.r.stats.notes === 16 + 2 + 2 + 6 + 8, `bars 3 to 3 only (${part.r.stats.notes})`);
}

// ---------- the songs given ----------
const args = process.argv.slice(2), oi = args.indexOf('--out'), out = oi >= 0 ? args[oi + 1] : null;
for (const f of args.filter((a, i) => /\.midi?$/i.test(a) && i !== oi + 1)) {
  const b = readFileSync(f), song = inMainMeter(parseMidi(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))), name = basename(f).replace(/\.midi?$/i, '');
  const c = await checkSong(name, song, { timing: 'tidy' });
  if (process.env.V) for (const s of M.withNotes(song)) console.log(`   ${s.name} ch${s.channel + 1} pc${s.program + 1} ${s.notes.length} notes -> ${c.r.opts.tracks[s.id].map((t) => t + 1)}  lost ${c.r.stats.dropped[s.id] ?? 0}`);
  if (out) for (const x of c.files) { mkdirSync(dirname(join(out, x.path)), { recursive: true }); writeFileSync(join(out, x.path), x.bytes); }
}
console.log(bad ? `${bad} of ${good + bad} checks failed` : `${good} checks passed`);
process.exit(bad ? 1 : 0);
