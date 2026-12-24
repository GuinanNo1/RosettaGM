// Circuit2MiniTrax: js/c2mt-core.js against the Circuit project and against ct2mtx.
//   node m-vave/fm-1/tests/c2mt_check.mjs [pack.circuittrackspack[@projects] ...] [--out FOLDER]      (projects: 1,4,9)
// A made-up pack (every step feature, Drum 4 busy) and two test packs always run; other packs are extra. With a fm1-minitrax
// checkout (MINITRAX, default beside this repo; ./build.sh --host) each .mtx goes through the firmware's own restore in the
// simulator, the first 75 seconds of each project are played, and the notes it sends are compared with the notes
// Circuit2MIDI's reader (song.js) gives for the project: same track (Drum 4: its host), same note or drum key, within 12 ms.
// Steps are converted without chance and swing for this, as neither can be timed.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadPack } from '../../../novation/circuit/js/pack.js';
import { renderSong, PPQ } from '../../../novation/circuit/js/song.js';
import { serializeNCS } from '../../../novation/circuit/js/vendor/ncs.js';
import * as F from '../js/mtx-format.js';
import * as S from '../js/mtx-samples.js';
import { emptyBase } from '../js/m2mt-core.js';
import * as C from '../js/c2mt-core.js';

const here = path.dirname(fileURLToPath(import.meta.url)), data = (f) => path.join(here, '..', 'data', f), repo = path.join(here, '../../..');
const args = process.argv.slice(2), outAt = args.indexOf('--out'), out = outAt < 0 ? null : args[outAt + 1];
const files = args.filter((a, i) => !a.startsWith('--') && (outAt < 0 || i !== outAt + 1));
const root = process.env.MINITRAX ?? path.join(repo, '../fm1-minitrax'), host = path.join(root, 'app/build/host/minitrax_host');
const gm = JSON.parse(fs.readFileSync(data('minitraxgm.json'))), kit = JSON.parse(fs.readFileSync(data('minitraxgm-kit.json')));
const blank = () => F.readMtx(new Uint8Array(fs.readFileSync(data('minitrax-base.mtx'))).buffer), kitBank = F.bankOf(blank());
const freshBase = () => { const b = emptyBase(blank()); F.clearKits(b); b.sections = []; return b; };
let bad = 0, compared = 0;
const { decode } = S;
const check = (ok, what) => { if (!ok) { bad++; console.log(`FAILED  ${what}`); } };
const run = (cmd, a, cwd) => new Promise((res) => { let o = ''; const p = spawn(cmd, a, { cwd }); p.stdout.on('data', (d) => { o += d; }); p.stderr.on('data', (d) => { o += d; }); p.on('close', (code) => res({ code, out: o })); });

const open = async (file) => { const b = fs.readFileSync(file); return loadPack(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), file); };
const ui = path.join(repo, 'novation/circuit/undefined/ui.circuittrackspack'), mutes = path.join(repo, 'novation/circuit/undefined/mutes.circuittrackspack');

// A pack with everything in it, from a fixed seed: other step rates, micro-steps, rolls, chance, chords of 6, ties, reverse and
// ping-pong patterns, short chains, scene mutes, sample flips. Its second project keeps to what MiniTraxFM can play
// exactly (on the grid, up to 4 notes): every note must be there.
async function madeUp() {
  const pack = await open(ui);
  let seed = 7; const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
  for (const [n, entry] of pack.projects.filter((p) => !p.empty).slice(0, 2).entries()) {
    const base = await pack.zip.get(entry.url)(), p = entry.project;
    p.tempo = n ? 97 : 126; p.scaleRoot = n ? 2 : 0; p.scaleType = 15;
    p.patterns.forEach((pats, t) => pats.forEach((pat, i) => {
      pat.settings = { playbackStart: 0, playbackEnd: [15, 15, 31, 11][rnd(4)], syncRate: t === 3 && i < 3 ? 4 : t === 1 && i === 2 ? 5 : t === 6 && i === 1 && n ? 5 : 3, direction: [0, 0, 1, 2][rnd(4)] };
      if (pat.settings.direction === 2 && pat.settings.playbackEnd > 15) pat.settings.direction = 0;
      pat.steps.forEach((s, k) => {
        if (t < 4) {
          const on = rnd(4) === 0, count = on ? 1 + (t === 2 && !n ? rnd(6) : rnd(3)) : 0;
          s.mask = (1 << count) - 1; s.probability = rnd(5) ? 7 : rnd(7);
          const delay = n || rnd(3) ? 0 : rnd(6), gate = 1 + rnd(24);
          s.notes.forEach((x, j) => Object.assign(x, { note: 40 + t * 7 + j * 4 + rnd(3), gate, delay, velocity: 60 + rnd(60) }));
          if (t === 1 && k > 3 && k < 8) { s.mask = 1; s.probability = 7; Object.assign(s.notes[0], { note: 50, gate: 6 | (k < 7 ? 0x80 : 0), delay: 0 }); }   // tied
        } else {
          s.active = rnd(t === 7 ? 3 : 2) === 0; s.velocity = 40 + rnd(87); s.probability = rnd(5) ? 7 : rnd(7);
          s.drumChoice = rnd(4) ? 0xff : 8 + rnd(3); s.micro = null;
          const r = s.active ? rnd(12) : 0;
          if (r === 1) s.micro = [1, 1, 1, 1, 1, 1].map(Boolean); else if (r === 2) s.micro = [1, 0, 0, 1, 0, 0].map(Boolean); else if (r === 3 && !n) s.micro = Array.from({ length: 6 }, (_, m) => m === 1 + rnd(3));
          if (s.micro && !s.micro.some(Boolean)) s.micro = null;
        }
        void k;
      });
    }));
    p.scenes.forEach((s, i) => { s.flags = i < 5 ? 1 : 0; s.mask = i === 3 ? 0b10000001 : i === 4 ? 0b01000000 : 0; s.trackChains.forEach((c, t) => { c.start = rnd(4); c.end = Math.min(7, c.start + (i === 2 && t === 5 ? 3 : rnd(3) === 0 ? 1 : 0)); }); });
    p.sceneChain = { start: 0, end: 4 }; p.muteRecall = 1; p.name = `Made up ${n + 1}`;
    p.drumConfigs.forEach((c, i) => Object.assign(c, { pitch: 64 + i * 8, decay: 127 - i * 20, level: 100 - i * 10, pan: 40 + i * 16 }));
    entry.bytes = serializeNCS(p, base);
  }
  const { loadPack: load } = await import('../../../novation/circuit/js/pack.js'), { writeZipDeflate } = await import('../../../novation/circuit/js/vendor/zip.js');
  const index = structuredClone(pack.index), entries = [];
  index.name = 'Made up';
  index.projects?.forEach?.((x, i) => { if (x && typeof x === "object" && i < 2) x.name = `Made up ${i + 1}`; });
  for (const n of pack.zip.keys()) { const e = pack.projects.find((x) => x.url === n && x.bytes); if (n !== 'index.json') entries.push({ name: n, data: e ? e.bytes : new Uint8Array(await pack.zip.get(n)()) }); }
  entries.unshift({ name: 'index.json', data: new TextEncoder().encode(JSON.stringify(index)) });
  const z = await writeZipDeflate(entries), u = z instanceof Uint8Array ? z : new Uint8Array(await (z.arrayBuffer?.() ?? z));
  const file = path.join(os.tmpdir(), 'c2mt-made-up.circuittrackspack');
  fs.writeFileSync(file, u);
  return [file, await load(u.slice().buffer, file)];
}

async function convert(pack, picks, opts = {}) {
  const base = opts.base ?? freshBase();
  const items = picks.map((n, i) => ({ e: C.readEntry(pack, pack.projects[n - 1]), slot: i, drum4: opts.drum4 ?? 'auto' }));
  const plan = await C.planPack(items, { base, kitBank, kit, gm, sure: opts.sure, ...opts.plan });
  const { mtx } = C.writePack(base, blank(), plan, { order: gm.order });
  return { mtx, plan, file: F.writeMtx(mtx) };
}

// ---------- the pieces ----------
{
  const x = Float64Array.from({ length: 5000 }, (_, i) => Math.sin(i / 9) * Math.exp(-i / 1500)), { entry, gain } = S.bankSample('Test_1', x, 22050);
  check(entry.name === 'test 1' && entry.n === 5000 && entry.ck.length === 160, 'a bank entry');
  check(Math.abs(gain * 30000 / 32768 - 1) < 0.05, `its level (${gain.toFixed(3)})`);
  for (const [n, k] of [['Std Kick', 'kick'], ['909 OH', 'open hat'], ['808 CH', 'closed hat'], ['Clap 2', 'clap'], ['Vox loop', null], ['Bass Drum', 'kick'], ['Strange', null], ['Shaker 1', 'maracas'], ['Ride', 'ride']]) check(S.drumKind(n) === k, `${n} is ${S.drumKind(n)}`);
}

const packs = [await madeUp(), [ui, await open(ui)], [mutes, await open(mutes)]];
const jobs = packs.map(([f, p]) => [f, p, p.projects.filter((x) => !x.empty).slice(0, 3).map((x) => x.slot + 1)]);
for (const a of files) { const [f, l] = a.split('@'), p = await open(f); jobs.push([f, p, l ? l.split(',').map(Number) : p.projects.filter((x) => !x.empty).slice(0, 3).map((x) => x.slot + 1)]); }

async function one([file, pack, picks]) {
  const name = path.basename(file, '.circuittrackspack'), lines = [];
  const real = await convert(pack, picks);
  F.readMtx(real.file.slice().buffer);
  if (out) { fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, `${name}.mtx`), real.file); }
  lines.push(`${name}: samples ${real.plan.samples.map((s) => `${s.row.name} ${s.use}${s.kind ? ` ${s.kind}` : ''}`).join(', ')} at ${real.plan.rate} Hz`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'c2mt-'));
  // ---------- ct2mtx's sounds ----------
  if (fs.existsSync(host)) {
    const r = await run('python3', [path.join(root, 'tools/ct2mtx/ct2mtx.py'), file, '-o', path.join(dir, 'py.mtx'), '--projects', picks.join(','), '--fill']);
    check(r.code === 0, `${name}: ct2mtx ran ${r.out.slice(-300)}`);
    const py = F.readMtx(new Uint8Array(fs.readFileSync(path.join(dir, 'py.mtx'))).buffer);
    picks.forEach((_, i) => {
      const a = F.readProject(real.mtx, i), b = F.readProject(py, i), e = real.plan.projects[i].e;
      for (const t of [0, 1]) if (e.hits[t]) {
        const diff = [...Array(39).keys(), F.LAYOUT.TP.O2FINE, F.LAYOUT.TP.PAN].filter((k) => a.trk[t][k] !== b.trk[t][k]).filter((k) => !(k >= 24 && k < 30 && a.trk[t][24] === 0) && !(k >= 30 && k < 34 && a.trk[t][30] === 0) && k !== 38);
        check(!diff.length, `${name}, project ${i + 1}, ${C.TRACKS[t]}: ${diff.map((k) => `${gm.order[k] ?? k} ${a.trk[t][k]}, ct2mtx ${b.trk[t][k]}`).join('; ')}`);
      }
    });
    const mine = F.bankOf(real.mtx), theirs = F.bankOf(py);
    if (real.plan.rate === 22050) for (const s of mine) { const o = theirs.find((x) => x.name === s.name); if (o && Math.abs(o.n - s.n) < 3) { const a = decode(s), b = decode(o); let d = 0, p = 0; for (let k = 0; k < Math.min(a.length, b.length); k++) { d += (a[k] - b[k]) ** 2; p += b[k] ** 2; } check(d < p * 1e-2, `${name}: ${s.name} sounds as from ct2mtx (${(10 * Math.log10(d / p)).toFixed(0)} dB apart)`); compared++; } }
  }
  // ---------- in the simulator ----------
  if (!fs.existsSync(host)) { lines.push(`  not played: no simulator at ${host}`); return lines.join('\n'); }
  const straight = { ...pack, projects: pack.projects.map((x) => (x.project && !x.empty ? { ...x, project: { ...x.project, swing: 50 } } : x)) };
  const { mtx, plan } = await convert(straight, picks, { sure: true });
  fs.writeFileSync(path.join(dir, 'song.mtx'), F.writeMtx({ ...mtx, sections: [] }));
  if (mtx.sections.length) fs.writeFileSync(path.join(dir, 'bank.bin'), mtx.sections[0].data);
  await Promise.all(plan.projects.map(async (pr, i) => {
    const { e } = pr, od = path.join(dir, `p${i}`), ms = 60000 / e.tempo / PPQ;
    // the Circuit's side: each part rounded up to whole bars, as MiniTraxFM counts them
    const parts = e.parts.map((p, k) => ({ ...e.song.scenes[p.scene], chains: p.chains, mask: p.mute, k })), want = [];
    let at = 0;
    for (const p of parts) {
      const song = { ...e.song, scenes: [p] }, r = renderSong(song, { order: [0, 0, 0, 0], swing: false, sceneMutes: true }), len = Math.ceil(r.sceneStarts[0].length / 1440 / 4 - 1e-9) * 1440 * 4, one = renderSong(song, { order: [0], swing: false, sceneMutes: true });
      // a part that isn't whole bars: its tracks loop on to the bar's end
      const hits = r.sceneStarts[0].length === len ? one.hits : loopOn(song, len);
      for (const h of hits) want.push({ ...h, tick: h.tick + at });
      at += len;
    }
    const span = Math.min(at * ms, 75000);
    fs.mkdirSync(od);
    fs.writeFileSync(path.join(od, 's.xy'), [mtx.sections.length ? `samples ${dir}/bank.bin` : '', `restore ${dir}/song.mtx`, 'expect restore_rc 0', `projload ${i + 1}`, 'master 4096', 'wait 300', 'wav out.wav', 'tap PLAY', `wait ${Math.ceil(span + 500)}`, 'wavstop'].filter(Boolean).join('\n') + '\n');
    const h = await run(host, [path.join(od, 's.xy'), od], path.join(root, 'app'));
    if (/FAIL expect|FAIL restore/.test(h.out)) { check(false, `${name}: the firmware refused the file\n${h.out.slice(-600)}`); return; }
    const got = fs.readFileSync(path.join(od, 'midi_out.txt'), 'utf8').split('\n').map((l) => /^(\d+) ms: (\w+) (\w+) (\w+)/.exec(l)).filter(Boolean)
      .map((m) => ({ ms: +m[1], st: parseInt(m[2], 16), note: parseInt(m[3], 16), vel: parseInt(m[4], 16) })).filter((x) => (x.st & 0xf0) === 0x90 && x.vel && (x.st & 15) < 8).map((x) => ({ ...x, t: x.st & 15 }));
    const list = [];
    for (const w of want) {
      let t = w.track, note = w.note, key = null;
      if (t >= 4) { if (t === 7 && pr.host === null) continue; key = pr.kits.keyOf[t - 4].get(w.sample); if (key === undefined) continue; if (t === 7) t = 4 + pr.host; } else note += e.sounds[t].transpose;
      list.push({ t, note, key, ms: w.tick * ms, vel: w.vel, src: w.track });
    }
    const first = Math.min(...got.map((x) => x.ms)) - Math.min(...list.map((x) => x.ms)), left = got.map((x) => ({ ...x, ms: x.ms - first })).filter((x) => x.ms < span - 60).sort((a, b) => a.ms - b.ms), todo = list.filter((x) => x.ms < span - 60);
    // drum keys go out as notes: learn which, one note a key
    const noteOf = new Map();
    const per = {}, missed = []; let worst = 0;
    for (const w of todo) {
      const p = per[w.src] ??= { n: 0, hit: 0, vel: 0 };
      p.n++;
      const id = `${w.t}:${w.key}`;
      let best = -1;
      left.forEach((g, k) => { if (g.t !== w.t || Math.abs(g.ms - w.ms) > 12) return; if (w.key === null ? g.note !== w.note : noteOf.has(id) ? noteOf.get(id) !== g.note : [...noteOf].some(([q, n]) => q.startsWith(`${w.t}:`) && n === g.note) || Math.abs(g.vel - w.vel) > 6) return; if (best < 0 || Math.abs(g.ms - w.ms) < Math.abs(left[best].ms - w.ms)) best = k; });
      if (best < 0) { missed.push(w); continue; }
      const g = left[best];
      if (w.key !== null && !noteOf.has(id)) noteOf.set(id, g.note);
      p.hit++; worst = Math.max(worst, Math.abs(g.ms - w.ms)); if (Math.abs(g.vel - w.vel) > 6) p.vel++;
      left.splice(best, 1);
    }
    const l = pr.lost, w = fs.readFileSync(path.join(od, 'out.wav')), pcm = new Int16Array(w.buffer.slice(w.byteOffset + 44, w.byteOffset + 44 + ((w.length - 44) & ~1)));
    let sum = 0, peak = 0; for (const x of pcm) { sum += x * x; peak = Math.max(peak, Math.abs(x)); }
    lines.push(`  ${e.name}: ${e.parts.length} parts, Drum 4 ${pr.drum4}${pr.host === null ? '' : ` on Drum ${pr.host + 1}`}, patterns ${pr.pats.map((x) => x.length).join(' ')}, scenes ${pr.scenes.length}; on time ${Object.entries(per).map(([t, p]) => `${C.TRACKS[t]} ${p.hit}/${p.n}${p.vel ? ` (${p.vel} other velocity)` : ''}`).join(', ')}; extra ${left.length}; worst ${worst.toFixed(0)} ms; counted ${JSON.stringify(l)}; ${(20 * Math.log10(Math.sqrt(sum / pcm.length) / 32768 + 1e-9)).toFixed(1)} dB, peak ${(20 * Math.log10(peak / 32768 + 1e-9)).toFixed(1)}`);
    if (process.env.SHOW) lines.push(`    missed ${JSON.stringify(missed.slice(0, 12))}\n    extra ${JSON.stringify(left.slice(0, 12))}`);
    // every note is there, or counted in the report the page shows
    const allowed = l.merged + l.early + l.shifted + l.rolls + l.chord + (l.replaced ? 1e9 : 0);
    if (e.name === 'Made up 2') check(!missed.length && !left.length, `${name}, ${e.name}: every note exactly`);
    check(allowed ? missed.length <= todo.length * 0.25 : !missed.length && !left.length, `${name}, ${e.name}: ${missed.length} missed, ${left.length} extra, ${allowed} counted`);
    check(sum > 0, `${name}, ${e.name} is silent`);
    if (out) fs.copyFileSync(path.join(od, 'out.wav'), path.join(out, `${name} ${i + 1}.wav`));
  }));
  fs.rmSync(dir, { recursive: true, force: true });
  return lines.join('\n');
}
// One scene looping for `len` ticks: every track's chain starts over until then.
function loopOn(song, len) {
  const out = [];
  for (const tr of song.tracks) {
    if ((song.scenes[0].mask >> tr.index) & 1) continue;
    const solo = { ...song, tracks: song.tracks.map((x) => (x === tr ? x : { ...x, patterns: x.patterns.map((p) => ({ ...p, steps: p.steps.map((s) => ({ ...s, hits: [] })), start: 0, end: 0 })) })) };
    const own = renderSong(solo, { order: [0], swing: false }), run = own.sceneStarts[0].length;
    for (let at = 0; at < len; at += run) for (const h of own.hits) if (h.tick + at < len) out.push({ ...h, tick: h.tick + at });
  }
  return out;
}
for (const s of await Promise.all(jobs.map(one))) console.log(s);
console.log(`${compared} samples compared with ct2mtx's`);
console.log(bad ? `${bad} checks failed` : 'all good');
process.exit(bad ? 1 : 0);
