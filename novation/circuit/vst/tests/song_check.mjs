// The plugin's pack reader and song layout against the site's own (js/pack.js, js/song.js).
// node vst/tests/song_check.mjs <dump_song program> <pack>...   (from novation/circuit/)
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { loadPack } from '../../js/pack.js';
import { songOf, renderSong, sceneOrder, defaultOrderKind } from '../../js/song.js';

const [prog, ...files] = process.argv.slice(2);
const MIX = ['reverb_send', 'delay_send', 'level', 'pan'];
const KNOBS = { drum: ['pitch', 'decay', 'distortion', 'eq'], sample: ['tune', 'start', 'length', 'slope', 'distortion', 'hp', 'lp', 'resonance'] };
let bad = 0;
for (const f of files) {
  const b = readFileSync(f);
  const pack = await loadPack(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), f);
  for (const compact of [false, true]) {
    const got = execFileSync(prog, compact ? [f, 'compact'] : [f], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim().split('\n');
    const mine = new Map(); let cur = null;
    for (const l of got) { if (l.startsWith('project ')) mine.set(+l.split(' ')[1], (cur = [])); else cur?.push(l); }
    let n = 0, wrong = 0, first = '';
    const wantProjects = pack.projects.filter((e) => !e.empty && !e.error).slice(0, compact ? 1 : 64);
    for (const e of wantProjects) {
      const song = songOf(pack, e, { sampleLocks: true });
      // Patterns chosen by hand that match no scene play when the project has no other scenes.
      const clip = (c) => ({ start: Math.min(c.start, c.end, 7), end: Math.min(Math.max(c.start, c.end), 7) });
      const hand = e.project.patternChains.map(clip);
      const byHand = !song.scenes.some((s) => s.chains.every((c, t) => c.start === hand[t].start && c.end === hand[t].end));
      let order = sceneOrder(song, defaultOrderKind(song));
      if (byHand && order.length < 2) { song.scenes.push({ index: 16, used: true, mask: 0, chains: hand }); order = [16]; }
      const r = renderSong(song, { order, swing: true, chance: 'keep' });
      const names = (t) => KNOBS[song.tracks[t].kind] ?? [1, 2, 3, 4, 5, 6, 7, 8].map((k) => `macro${k}`);
      const want = [`length ${r.length}`, ...r.sceneStarts.map((s) => `start ${s.scene} ${s.tick} ${s.length}`)];
      const probOf = new Map();
      for (const a of r.autos) { let k = names(a.track).indexOf(a.key); if (k < 0) k = MIX.indexOf(a.key) + 8; if (k < 8 && !names(a.track).includes(a.key)) { bad++; console.log('unknown knob', a.key, a.track); continue; } want.push(`knob ${Math.round(a.tick)} ${a.track} ${k} ${a.value}`); }
      for (const h of r.hits) want.push(`note ${h.tick} ${h.track} ${h.dur} ${h.note ?? 60} ${h.vel} ${h.sample ?? -1} ${Array.from({ length: 8 }, (_, q) => h.auto?.[names(h.track)[q]] ?? -1).join(' ')}`);
      const mineL = (mine.get(e.slot) ?? []).map((l) => { const p = l.split(' '); if (p[0] === 'note') p.splice(7, 1); return p.join(' '); });
      const A = want.sort(), B = mineL.sort();
      n += A.length;
      const count = new Map(); for (const l of A) count.set(l, (count.get(l) ?? 0) + 1); for (const l of B) count.set(l, (count.get(l) ?? 0) - 1);
      for (const [l, c] of count) if (c) { wrong += Math.abs(c); first ||= `${e.slot}: ${c > 0 ? 'missing' : 'extra'} ${l}`; }
    }
    if (wrong || !wantProjects.length !== !mine.size) bad++;
    console.log(`${wrong ? 'FAIL' : 'ok  '} ${pack.name}${compact ? ' (kept copy)' : ''}: ${wantProjects.length} projects, ${n} events, ${wrong} differ ${first}`);
  }
}
process.exit(bad ? 1 : 0);
