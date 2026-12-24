// Song chain timing checks (js/song-chain.js) against a pretend SH-4d that changes pattern at the end of the
// rhythm part, like the real one. usage (repo root): node roland/sh-4d/tests/song_chain_check.mjs [SH4d.svd]
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { ChainPlayer, patternChange, patternClocks, cleanSong, PPQN } from '../js/song-chain.js';
import { readSvd, readPattern } from '../js/sh4d-core.js';

const LEN = { 0: 96, 1: 48, 2: 96, 3: 12, 32: 384 };   // clocks per slot
const clocks = (s) => LEN[s];
// Plays `song` for n clocks; returns the slot heard at every clock, and what was sent.
function run(song, n, { lead = PPQN, at = {}, cue = null } = {}) {
  let now = song.seq[0]?.slot ?? 0, next = null, pos = 0, on = true;
  const heard = [], sent = [];
  const p = new ChainPlayer({ song: () => song, clocks, send: (m) => {
    sent.push(m);
    if (m[0] === 0xfc) { on = false; return; }
    if ((m[0] & 0xf0) === 0xc0) { if (p.running) next = m[1]; else now = m[1]; }
  } });
  p.lead = lead;
  if (cue != null) p.cue(song.seq[cue]);
  p.start();
  for (let c = 0; c < n && on; c++) {
    if (pos >= clocks(now)) { pos = 0; if (next != null) { now = next; next = null; } }
    at[c]?.(p, song);
    p.clock();
    heard.push(now); pos++;
    if (on) assert.equal(p.cur ? p.cur.slot : now, now, `clock ${c}: page and SH-4d agree`);
  }
  return { heard, sent, p, blocks: heard.reduce((a, s, i) => { if (!i || s !== heard[i - 1]) a.push([s, 0]); a.at(-1)[1]++; return a; }, []) };
}
const song = (seq, end = 'loop') => ({ name: 't', end, seq: seq.map(([slot, times]) => ({ slot, times })) });

assert.deepEqual(patternChange(33, 16), [[0xbf, 0, 85], [0xbf, 32, 0], [0xcf, 33]], 'pattern 3-02 on channel 16');
let r = run(song([[0, 2], [1, 1], [2, 1]]), 96 * 2 + 48 + 96 + 96 * 2);
assert.deepEqual(r.blocks, [[0, 192], [1, 48], [2, 96], [0, 192]], 'repeats, then loops');
r = run(song([[0, 1], [3, 3], [32, 1]]), 96 + 36 + 384);
assert.deepEqual(r.blocks, [[0, 96], [3, 36], [32, 384]], 'pattern shorter than a beat');
r = run(song([[0, 2], [1, 1]]), 480, { lead: Infinity });
assert.deepEqual(r.blocks, [[0, 192], [1, 48], [0, 192], [1, 48]], 'asked for at once');
r = run(song([[0, 1], [0, 1], [1, 1]]), 240);
assert.deepEqual(r.blocks, [[0, 192], [1, 48]], 'same pattern twice');
assert.equal(r.sent.filter((m) => m[0] === 0xcf).length, 2, 'no change sent between two entries of one pattern');
r = run(song([[0, 1], [1, 2]], 'stop'), 2000);
assert.deepEqual(r.blocks, [[0, 96], [1, 96]], 'stops after the last pattern');
assert.deepEqual(r.sent.at(-1), [0xfc]);
r = run(song([[0, 4], [1, 1], [2, 1]]), 96 + 96, { at: { 10: (p, s) => p.cue(s.seq[2]) } });
assert.deepEqual(r.blocks, [[0, 96], [2, 96]], 'jump while playing leaves at the end of the pattern');
r = run(song([[0, 1], [1, 1], [2, 1]]), 96 + 96, { at: { 80: (p, s) => p.cue(s.seq[2]) } });
assert.deepEqual(r.blocks, [[0, 96], [2, 96]], 'jump after the next pattern was asked for');
r = run(song([[0, 4], [1, 1], [2, 1]]), 96 * 2 + 96, { at: { 95: (p, s) => p.cue(s.seq[2]) } });
assert.deepEqual(r.blocks, [[0, 192], [2, 96]], 'jump too late for this round waits one');
r = run(song([[0, 1], [1, 1], [2, 1]]), 96 + 96, { at: { 20: (p, s) => s.seq.splice(1, 1) } });
assert.deepEqual(r.blocks, [[0, 96], [2, 96]], 'entry removed while playing');
r = run(song([[0, 3], [1, 1], [2, 1]]), 96 + 48, { at: { 20: (p, s) => s.seq.splice(0, 1) } });
assert.deepEqual(r.blocks, [[0, 96], [1, 48]], 'playing entry removed: goes on to the one after it');
r = run(song([[0, 1], [1, 1], [2, 1]]), 48 + 96, { cue: 1 });
assert.deepEqual(r.blocks, [[1, 48], [2, 96]], 'start from a cued entry');
r = run(song([]), 50); assert.equal(r.sent.length, 0, 'empty song sends nothing');
assert.deepEqual(cleanSong({ seq: [{ slot: 5, times: 0 }, { slot: 400, times: 1 }, { slot: 6, times: 1e4 }], end: 'x' }), { name: 'Song', end: 'loop', seq: [{ slot: 5, times: 1 }, { slot: 6, times: 99 }] });

if (process.argv[2]) {
  const svd = readSvd(readFileSync(process.argv[2]));
  for (let i = 0; i < 128; i++) { const c = patternClocks(svd, i); assert.ok(c > 0 && c <= 64 * 16, `pattern ${i}`); }
  const p = [...Array(128).keys()].filter((i) => readPattern(svd, i).chain.len);
  for (const i of p) assert.equal(patternClocks(svd, i), readPattern(svd, i).rhythmLen * 6);
  console.log(`lengths read; ${p.length} chained patterns are all 1/16`);
}
console.log('song chain checks passed');
