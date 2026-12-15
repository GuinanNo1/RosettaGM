// Seqtrak2MIDI core against the pretend SEQTRAK: reads every pattern, sends no write but Pattern Select,
// puts every selection back, and builds a MIDI file.
// Run from the repo root: node yamaha/seqtrak/tests/s2m_check.mjs [probe-log.json]
// With a Probe log, also builds a MIDI file from the log's (selected-pattern) notes and prints a summary.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { Link, readProject, buildSong, drumNote, gmProgram, timeOffset } from '../js/s2m-core.js';
import { writeSMF } from '../../../novation/circuit/js/midiwrite.js';

const here = (p) => new URL(p, import.meta.url);
(0, eval)(readFileSync(here('./fake-seqtrak.js'), 'utf8'));
const presets = JSON.parse(readFileSync(here('../data/seqtrak-presets.json'), 'utf8'));

function connect(fake) {
  const input = { onmidimessage: null };
  const output = { send(d) { for (const r of fake.handle(d)) setTimeout(() => input.onmidimessage?.({ data: Uint8Array.from(r) }), 1); } };
  return new Link(input, output);
}

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };

// 1. Pattern Select Mode 1 (all six patterns reachable), 10% dropped messages.
{
  const fake = new FakeSeqtrak({ dropRate: 0.1 });
  const L = connect(fake);
  const R = await readProject(L);
  ok(fake.writes.length === 0, 'no write other than Pattern Select');
  ok(fake.sel.every((v, i) => v === fake.start[i]), `selections restored: ${fake.sel}`);
  ok(R.tracks.every((T) => T.patterns.length === 6), 'six patterns read per track');
  ok(R.tracks[0].patterns[0].events.length === 4 && R.tracks[0].patterns[1].events.length === 8, 'KICK patterns 1 and 2');
  ok(R.tracks[7].patterns[0].events.length === 2 && R.tracks[7].patterns[1].events.length === 3, 'SYNTH 1 patterns 1 and 2 (2 was selected)');
  ok(R.tracks[8].patterns[2].events.length === 1, 'SYNTH 2 pattern 3');
  ok(R.warnings.length === 0, `no warnings: ${R.warnings}`);
  const song = buildSong(R, presets);
  ok(song.sections === 2 && song.markers.length === 2, 'two scenes, two sections');
  ok(song.markers[1].tick === 16 * 120, `scene 2 starts after scene 1's longest pattern (${song.markers[1].tick})`);
  const kick = song.tracks.find((t) => t.name.startsWith('KICK'));
  ok(kick.ch === 10 && kick.events.every((e) => e.note === 36), 'KICK on channel 10, GM 36');
  ok(kick.events.length === 4 + 8 * 2, `KICK: scene 1 pattern 1 once, scene 2 pattern 2 twice (${kick.events.length})`);
  ok(kick.events[0].tick === 0 && kick.events[1].tick === 4 * 120, 'step-record notes land on the grid');
  const s1 = song.tracks.find((t) => t.name.startsWith('SYNTH 1'));
  ok(s1.ch === 8 && s1.program === 4, `SYNTH 1 ch 8, E.Piano (${s1.program})`);
  ok(s1.events[0].tick === 0 && s1.events[1].tick === 1800, 'centre-origin roll notes moved back 60 ticks');
  const s2 = song.tracks.find((t) => t.name.startsWith('SYNTH 2'));
  ok(s2.events[0].tick === 0 && s2.events[1].tick === 360, 'grid-origin roll notes kept');
  const hat2 = song.tracks.find((t) => t.name.startsWith('HAT 2'));
  ok(!hat2, 'HAT 2 empty');
  const tom = song.tracks.find((t) => t.name.startsWith('PERC 1'));
  ok(tom.ch === 6 && tom.events.every((e) => e.note === 45 || e.note === 47), 'DrumKit keeps its own channel and keys');
  const smf = writeSMF(song);
  ok(String.fromCharCode(...smf.slice(0, 4)) === 'MThd', 'MIDI file written');
  console.log(`mode 1: ${fake.selects.length} selects, ${L.counts.sent} messages, ${song.tracks.length} MIDI tracks, ${smf.length} bytes`);
}

// 2. Pattern Select Mode 0: only patterns 1-3; a scene asking for pattern 4 warns.
{
  const fake = new FakeSeqtrak({ dropRate: 0 });
  fake.mode = 0;
  fake.scenes.push({ p: [3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], m: new Array(11).fill(0) });
  const R = await readProject(connect(fake));
  ok(R.tracks.every((T) => T.patterns.length === 3), 'three patterns read per track');
  ok(R.warnings.some((w) => /Scene 3/.test(w)), 'warns about scene 3');
  ok(fake.sel.every((v, i) => v === fake.start[i]), 'selections restored (mode 0)');
  ok(fake.selects.every(([, v]) => v <= 2), 'never asks for pattern 4-6 in mode 0');
}

// 3. Refuses while playing, and sends nothing but reads.
{
  const fake = new FakeSeqtrak({ dropRate: 0 });
  const orig = fake.read.bind(fake);
  fake.read = (ah, am, al) => (ah === 1 && am === 0x10 && al === 0x20 ? [1] : orig(ah, am, al));
  await assert.rejects(readProject(connect(fake)), /playing/);
  ok(fake.selects.length === 0, 'no Pattern Select while playing');
}

// 4. GM choices.
ok(drumNote({ part: 3, soundNumber: 342, soundName: 'Acoustic Closed Hat 6' }, presets) === 42, 'closed hat 42');
ok(drumNote({ part: 1, soundNumber: 124, soundName: 'Tight Snare + Reverb 5' }, presets) === 38, 'snare 38');
ok(drumNote({ part: 2, soundNumber: 256, soundName: 'Bright Clap 1' }, presets) === 39, 'clap 39');
ok(gmProgram({ part: 8, type: 2, soundNumber: 1835, soundName: 'Upright [Arp]' }, presets) === 32, 'upright bass 32');
ok(gmProgram({ part: 7, type: 2, soundNumber: 1102, soundName: 'E.Piano 1' }, presets) === 4, 'E.Piano 4');
ok(gmProgram({ part: 9, type: 4, soundNumber: 1966, soundName: 'Wood EP Tremolo' }, presets) === 4, 'EP 4');
ok(timeOffset([{ time: 0 }, { time: 3840 }]) === 0 && timeOffset([{ time: 269 }]) === 60, 'time origin guess');

// 5. A Probe log (selected patterns only).
const logPath = process.argv[2];
if (logPath) {
  const log = JSON.parse(readFileSync(logPath, 'utf8'));
  const R = {
    project: log.project, projectName: log.device.currentProjectName, currentProject: log.device.currentProject,
    scenes: [], warnings: [],
    tracks: log.tracks.map((T) => {
      const patterns = [];
      patterns[T.pattern] = { steps: T.steps[T.pattern], events: T.events.map((e) => (e.step != null ? { time: e.step * 120 + 60 + e.micro, note: e.note, velocity: e.velocity, gate: e.gate } : { time: e.time, note: e.note, velocity: e.velocity, gate: e.gate })) };
      return { ...T, selected: T.pattern, patterns };
    }),
  };
  const song = buildSong(R, presets);
  for (const t of song.tracks) console.log(`  ch ${String(t.ch).padStart(2)} prog ${String(t.program ?? '-').padStart(3)}  ${t.events.length} notes  ${t.name}`);
  console.log(`  log: ${song.end / 120} steps, tempo ${song.tempo}, ${writeSMF(song).length} bytes`);
}
console.log(`s2m_check: ${checks} checks passed`);
