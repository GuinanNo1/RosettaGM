// AiraDECK's song reader and player against pretend machines. Run: node roland/aira/tests/airadeck_check.mjs
import assert from 'node:assert/strict';
import { DeckPlayer, machineOf, LEADS } from '../js/deck-player.js';
import { markZip, zipMark, readSong, joinSongs, sections, slotName } from '../js/deck-song.js';
import { writeZip, readZip } from '../../../novation/circuit/js/vendor/zip.js';
import { writeRhythm, writeBass, slotPath } from '../../t-8/js/m2t8-core.js';
import { writeS1, s1Name } from '../js/s1-core.js';

// ---- port names
for (const [n, t] of [['T-8', 't-8'], ['T-8 MIDI 1', 't-8'], ['Roland S-1', 's-1'], ['S-1', 's-1'], ['J-6', 'j-6'], ['P-6', 'p-6'], ['TR-8', null], ['TR-8S', null], ['SYSTEM-1', null], ['SH-4d', null], ['MX-1', null], ['UM-ONE', null]]) assert.equal(machineOf(n), t, n);

// ---- songs. A song of 3 patterns of 32 steps and one of 8, from 2-03, then a silent one.
const enc = new TextEncoder();
const lens = [32, 32, 32, 8], start = 18;
const drum = [{ BD: { vel: 8 } }], note = [{ state: 1, note: 40 }], s1note = [[{ note: 60, vel: 100, gate: 80 }]];
const file = (name, list) => new File([list], name);
const t8 = (full) => {
  const l = [], put = (i, len, on) => l.push({ name: slotPath('rhythm', i), data: enc.encode(writeRhythm({ length: len, steps: on ? drum : [] })) }, { name: slotPath('bass', i), data: enc.encode(writeBass({ length: len, steps: on ? note : [] })) });
  for (let i = 0; i < 64; i++) { const k = i - start; if (k >= 0 && k < 5) put(i, lens[k] ?? 32, k < 4); else if (full) put(i, 16, false); }
  return writeZip(l);
};
const s1 = () => writeZip([...lens, 32].map((len, k) => ({ name: s1Name(start + k), data: enc.encode(writeS1({ length: len, tempo: 97.5, steps: k < 4 ? s1note : [] })) })));
const mark = { start, count: 4, tempo: 97.5 };
{
  const z = markZip(t8(true), mark), buf = await z.arrayBuffer();
  assert.deepEqual(zipMark(buf), mark);
  assert.equal(readZip(buf).size, 128, 'the zip still opens');
  assert.equal(zipMark(await t8(true).arrayBuffer()), null);
  const a = await readSong([file('Song T-8.zip', z)]);
  assert.deepEqual([a.name, a.from, a.to, a.tempo, a.sure], ['Song', 18, 21, 97.5, true]);
  const both = await readSong([file('Song T-8.zip', z), file('Song S-1 (1).zip', markZip(s1(), mark)), ]);
  assert.deepEqual(Object.keys(both.pats), ['t-8', 's-1']);
  const sec = sections(both);
  assert.deepEqual(sec.map((x) => x.clocks), [192, 192, 192, 48]);
  assert.ok(sec.every((x) => x.on['t-8'] && x.on['s-1'] && !x.differ && !x.missing));
  // Without the mark: guessed.
  const g = await readSong([file('Song T-8.zip', t8(true))]);
  assert.deepEqual([g.from, g.to, g.tempo, g.sure], [18, 21, null, false]);
  const h = await readSong([file('Song S-1.zip', s1())]);
  assert.deepEqual([h.from, h.to, h.tempo, h.sure], [18, 21, 97.5, false]);
  assert.ok(joinSongs(g, h) && !joinSongs(a, h) && !joinSongs(a, g));
  await assert.rejects(readSong([file('Song T-8.zip', z), file('Other S-1.zip', s1())]), /not the same song/);
  await assert.rejects(readSong([file('x.txt', 'hi')]), /No T-8 or S-1/);
  await assert.rejects(readSong([file('x.zip', 'hi')]), /isn't a zip/);
  assert.equal(slotName(18), '2-03');
}

// ---- the player. A machine takes a pattern change at the end of its pattern (at once when stopped).
class Machine {
  constructor(clocks, ch = 16) { Object.assign(this, { len: clocks, ch, now: 0, next: null, on: false, pos: 0, heard: [], t: [] }); }
  take([b, d], at) {
    if (b === 0xfa) { this.on = true; this.pos = 0; this.next = null; this.heard = []; this.t = []; }
    if (b === 0xfc) this.on = false;
    if ((b & 0xf0) === 0xc0 && (b & 15) === this.ch - 1) { if (this.on) this.next = d; else this.now = d; }
    if (b === 0xf8 && this.on) {
      if (this.pos >= this.len(this.now)) { this.pos = 0; if (this.next !== null) { this.now = this.next; this.next = null; } }
      if (this.pos === 0) this.heard.push(this.now);
      this.pos++; this.t.push(at);
    }
  }
}
function rig(opts = {}) {
  let now = 1000;
  const secs = lens.map((l, i) => ({ slot: start + i, clocks: l * 6 })), len = (s) => secs.find((x) => x.slot === s)?.clocks ?? 96;
  const machines = { usb1: [new Machine(len)], usb2: [new Machine(len)], din: [new Machine(len, 16), new Machine(len, 5)] };
  const out = [];
  const p = new DeckPlayer({ now: () => now, send: (port, bytes, at) => out.push({ port, bytes, at }) });
  Object.assign(p, { lead: 24, bpm: 120 }, opts);
  p.setSections(secs);
  p.setRoutes([{ port: 'usb1', ch: 16 }, { port: 'usb2', ch: 16 }, { port: 'din', ch: 16 }, { port: 'din', ch: 5 }]);
  const run = (ms, step = 25) => { for (const end = now + ms; now < end;) { now += step; p.pump(); for (const m of out.filter((x) => x.at <= now).sort((a, b) => a.at - b.at)) { out.splice(out.indexOf(m), 1); machines[m.port].forEach((d) => d.take(m.bytes, m.at)); } } };
  return { p, machines, all: Object.values(machines).flat(), run, secs, jump: (ms) => { now += ms; } };
}
const songMs = lens.reduce((a, l) => a + l * 6, 0) * 60000 / 120 / 24;
for (const lead of Object.values(LEADS)) {
  const r = rig({ lead });
  r.p.play(); r.run(songMs + 1000);
  for (const m of r.all) {
    assert.deepEqual(m.heard, [18, 19, 20, 21], `plays the song once (lead ${lead})`);
    assert.ok(!m.on && m.now === 18, 'stopped, and back on the first pattern');
    assert.equal(m.t.length, 624, 'one clock per output, even with two machines on it');
    assert.ok(m.t.every((t, i) => !i || Math.abs(t - m.t[i - 1] - 60000 / 120 / 24) < 1e-6), 'even clock');
  }
}
{ // Loop, a jump, staying on a pattern, stop.
  const r = rig({ end: 'loop' });
  r.p.play(); r.run(songMs + 300 + 500);
  assert.deepEqual(r.all[0].heard, [18, 19, 20, 21, 18]);
  r.p.cue(2); r.run(4000);
  assert.deepEqual(r.all[1].heard.slice(-2), [18, 20], 'goes to the picked pattern after this one');
  r.p.hold = true; r.run(8000); assert.deepEqual(r.all[2].heard.slice(-3), [20, 20, 20], 'stays');
  r.p.hold = false; r.run(4500); assert.ok(r.all[3].heard.join().includes('20,21,18'), 'moves on');
  r.p.stop(); r.run(400); assert.ok(r.all.every((m) => !m.on && m.now === 18));
  r.p.cue(3); r.run(100); assert.ok(r.all.every((m) => m.now === 21), 'a pick while stopped is taken at once');
  r.p.play(); r.run(500); assert.ok(r.all.every((m) => m.heard[0] === 21), 'and Play starts there');
  r.p.stop(); r.p.cue(1); r.run(400); assert.ok(r.all.every((m) => m.now === 19), 'a pick right after Stop wins');
}
{ // A late change of mind: Stay is ticked after the next pattern was already asked for.
  const r = rig(); r.p.play(); r.run(300 + 4000 - 400); r.p.hold = true; r.run(1000);
  assert.ok(r.all.every((m) => m.heard.join() === '18,18'));
}
{ // Unplugged while playing: the rest go on; one that is new waits for the next Play.
  const r = rig(); r.p.setRoutes([{ port: 'usb1', ch: 16 }]); r.p.play(); r.run(1000);
  r.p.setRoutes([{ port: 'usb1', ch: 16 }, { port: 'usb2', ch: 16 }]); r.run(1000);
  assert.ok(r.machines.usb1[0].on && !r.machines.usb2[0].on && !r.machines.usb2[0].heard.length);
  r.p.setRoutes([{ port: 'usb2', ch: 16 }]); assert.ok(!r.p.running, 'none left: stops');
}
{ // The computer stalls for two seconds: no burst of clocks, and the machines stay together.
  const r = rig(); r.p.play(); r.run(1000); r.jump(2000); r.run(songMs + 1500);
  const t = r.all[0].t; assert.ok(t.every((x, i) => !i || x - t[i - 1] > 4.9)); assert.ok(r.all.every((m) => m.heard.join() === '18,19,20,21'));
}
console.log('all checks passed');
