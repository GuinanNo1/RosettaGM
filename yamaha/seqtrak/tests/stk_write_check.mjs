// SEQTRAK writer (MIDI2Seqtrak / Tracks2Seqtrak) against the pretend SEQTRAK: a MIDI song is planned,
// written into an empty slot through the write guard, then read back with Seqtrak2MIDI's reader.
// Run from the repo root: node yamaha/seqtrak/tests/stk_write_check.mjs [song.mid | pack.circuittrackspack[@n]]
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import assert from 'node:assert/strict';
import * as S from '../js/stk-sysex.js?v=20261216a';
import { WriteLink, writePlan, buildPlan, defaultRouting, partUse, defaultSounds, presetList, suggestPreset, withMutes, previewSong } from '../js/stk-write.js?v=20261216b';
import { Link, readProject } from '../js/s2m-core.js?v=20261216a';
import { writeSMF } from '../../../novation/circuit/js/midiwrite.js';
import { parseMidi } from '../../../novation/circuit/js/midifile.js';
import { demoSong } from './demo-song.mjs';

const here = (p) => new URL(p, import.meta.url);
(0, eval)(readFileSync(here('./fake-seqtrak.js'), 'utf8'));
const presets = JSON.parse(readFileSync(here('../data/seqtrak-presets.json'), 'utf8'));
const list = presetList(presets);
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };
const H = (s) => s.trim().split(/\s+/).map((x) => parseInt(x, 16));
const wire = (fake, Cls) => {
  const input = { onmidimessage: null };
  const output = { send(d) { for (const r of fake.handle(d)) setTimeout(() => input.onmidimessage?.({ data: Uint8Array.from(r) }), 1); } };
  return new Cls(input, output);
};

// 1. Message forms against seqtrak-docs' worked examples, and the guard.
ok(S.stepNote(0, 0, 60, 100, 120).join() === H('F0 43 10 7F 1C 0C 70 00 00 00 3C 64 00 78 F7').join(), 'step record add (04 §Add)');
ok(S.retype(6, 2).join() === H('F0 43 10 7F 1C 0C 01 33 00 06 02 F7').join(), 're-type part 6 to Synth (13 §1)');
ok(S.presetSelect(7, 858).flat().join() === H('B7 00 3F B7 20 06 C7 59').join(), 'Acid3 858 on SYNTH 1 (06)');
ok(S.rollNote(6, 960, 60, 100, 120).slice(9, 11).join() === '7,64', 'event time 960 = 07 40 (04 §drum piano roll)');
for (const m of [S.projectSelect(3), S.presetSelect(0, 1), S.presetSelect(10, 2032)].flat()) ok(S.isAllowedWrite(m), `allowed ${S.hex(m)}`);
for (const m of [S.retype(6, 2), S.deletePattern(10, 5), S.patternLength(3, 5, 128), S.tempoWrite(124), S.patternModeWrite(1), S.stepNote(6, 127, 60, 1, 16383),
  S.rollNote(10, 15420, 127, 127, 16383), S.addScene(15), S.removeScene(0), S.scenePattern(10, 15, 5), S.sceneMute(0, 0, true), S.projectSave(), S.trackMute(4, false), S.patternSelect(3, 5)]) {
  ok(S.isAllowedWrite(m), `allowed ${S.hex(m)}`);
  ok(!S.isReadOnly(m), `not a read ${S.hex(m)}`);
}
for (const bad of ['F0 43 10 7F 1C 0C 01 34 00 01 F7', 'F0 43 10 7F 1C 0C 01 31 00 01 F7', 'F0 43 10 7F 1C 0C 01 33 00 07 02 F7', 'F0 43 10 7F 1C 0C 01 33 00 06 04 F7',
  'F0 43 10 7F 1C 0C 30 50 16 01 01 F7', 'F0 43 10 7F 1C 0C 30 50 0F 06 F7', 'F0 43 10 7F 1C 0C 70 07 00 00 3C 64 00 78 F7', 'F0 43 10 7F 1C 0C 72 40 00 00 00 00 3C 64 00 00 78 F7',
  'F0 43 10 7F 1C 0C 71 10 00 00 00 40 F7', 'F0 43 10 7F 1C 0C 01 32 00 00 F7', 'F0 43 00 7F 1C 00 6A 0C 10 00 04 F7', 'B1 00 40', 'BB 00 3F', 'B0 07 64', '90 3C 64', 'CB 01']) {
  ok(!S.isAllowedWrite(H(bad)), `refused ${bad}`);
}

// 2. Preset suggestions.
const nameOf = (n) => presets.msb63[n][1];
ok(/kick/i.test(nameOf(suggestPreset(list, 'Drum', 36))), 'kick preset for GM 36');
ok(/hat/i.test(nameOf(suggestPreset(list, 'Drum', 42))), 'hat preset for GM 42');
ok(/piano|grand/i.test(nameOf(suggestPreset(list, 'Synth', 0))), 'piano preset for program 1');
ok(/bass/i.test(nameOf(suggestPreset(list, 'Synth', 38))), 'bass preset for program 39');
ok(presets.msb63[suggestPreset(list, 'DX', 4)][0] === 'DX', 'DX engine for the DX track');

// 3. The made-up song (tests/demo-song.mjs) through a MIDI file, written and read back.
async function roundTrip(song, label, { slot = 3, bars = 'auto', mute = [] } = {}) {
  const routing = defaultRouting(song);
  const use = partUse(song, routing);
  const sounds = defaultSounds(song, use, list);
  const plan = withMutes(buildPlan(song, routing, { sounds, bars }), new Set(mute));
  for (const k of mute) { const [s, p] = k.split(':').map(Number); ok(plan.scenes[s][p] === -1, `${label}: cell ${k} muted in the plan`); }
  const fake = new FakeSeqtrak({ dropRate: 0.1, seed: 11 });
  const L = wire(fake, WriteLink);
  const log = await writePlan(L, plan, slot);
  ok(fake.writes.length === 0, `${label}: no message outside the write whitelist (${fake.writes.map(S.hex)})`);
  ok(fake.current === slot, `${label}: on the picked slot`);
  ok(fake.saved === 1, `${label}: saved once`);
  // Read back with Seqtrak2MIDI's reader and compare every pattern's notes.
  const R = await readProject(wire(fake, Link));
  ok(R.project.tempo === plan.tempo, `${label}: tempo ${R.project.tempo}`);
  ok(R.scenes.length === plan.scenes.length, `${label}: ${R.scenes.length} scenes of ${plan.scenes.length}`);
  for (const T of plan.tracks) {
    const RT = R.tracks[T.part];
    ok(RT.type === (T.type === 4 ? 4 : T.type), `${label}: ${T.track} type ${RT.type}`);
    if (T.sound) ok(RT.soundNumber + 1 === T.sound, `${label}: ${T.track} preset ${T.sound}`);
    T.patterns.forEach((P, n) => {
      const got = RT.patterns[n];
      ok(got && got.steps === P.steps, `${label}: ${T.track} pattern ${n + 1} length`);
      const want = P.events.map((e) => (T.type === 1 ? `${e.step * 120 + 60}:60:${e.vel}:${e.gate}` : `${e.time}:${e.note}:${e.vel}:${e.gate}`)).sort();
      const have = got.events.map((e) => `${e.time}:${e.note}:${e.velocity}:${e.gate}`).sort();
      ok(want.join() === have.join(), `${label}: ${T.track} pattern ${n + 1} notes (${have.length} of ${want.length})`);
    });
  }
  plan.scenes.forEach((pick, s) => pick.forEach((v, p) => ok(R.scenes[s].patterns[p] === Math.max(0, v) && R.scenes[s].mutes[p] === (v < 0 ? 1 : 0), `${label}: scene ${s + 1} track ${p + 1}`)));
  console.log(`${label}: ${plan.tracks.length} tracks, ${plan.scenes.length} scenes of ${plan.bars} bar(s), ${plan.notes} notes, ${log.counts.writes} writes, ${log.counts.sent} messages`);
  for (const T of plan.tracks) console.log(`   ${T.track.padEnd(8)} ${T.type === 1 ? `drums ${T.drumNotes.join('/')}` : T.sources.join(', ')} -> ${T.sound} ${presets.msb63[T.sound]?.[1] ?? ''} · ${T.patterns.length} pattern(s)`);
  for (const w of [...log.warnings]) console.log('   warn:', w);
  return { plan, log, fake };
}

{
  // Through a real MIDI file, as MIDI2Seqtrak reads it.
  const smf = writeSMF(demoSong());
  const midi = parseMidi(smf.buffer.slice(smf.byteOffset, smf.byteOffset + smf.length));
  const { plan, fake } = await roundTrip(midi, 'demo song', { mute: ['1:0', '2:7'] });
  // Preview: every scene's unmuted notes, drums on their GM notes, muted cells silent.
  const pv = previewSong(plan);
  const kick = pv.tracks.find((t) => t.key === 'KICK');
  ok(kick.kind === 'drums' && kick.events.every((e) => e.note === 36), 'preview: KICK plays GM 36');
  ok(!kick.events.some((e) => e.tick >= pv.sceneTicks && e.tick < 2 * pv.sceneTicks), 'preview: KICK silent in muted scene 2');
  const bass = pv.tracks.find((t) => t.key === 'SYNTH 1');
  ok(bass.gmProgram === 39 && !bass.events.some((e) => e.tick >= 2 * pv.sceneTicks && e.tick < 3 * pv.sceneTicks), 'preview: SYNTH 1 on program 39, silent in muted scene 3');
  ok(pv.beats === plan.scenes.length * plan.steps / 4, 'preview length = scenes x section');
  ok(plan.tracks.filter((t) => t.part <= 6 && t.type === 2).length === 2, 'two drum tracks re-typed for melodic parts');
  ok(fake.retypes.length === 2 && fake.retypes.every(([, t]) => t === 2), 'two re-types, both to Synth');
  ok(plan.tracks.find((t) => t.part === 4).drumNotes.join() === '46,49', 'crash shares HAT 2 when tracks run short');
  ok(plan.warn.some((w) => /45/.test(w)), 'the tom is reported as left out');
  ok(plan.tracks.find((t) => t.part === 0).drumNotes.includes(36), 'kick on KICK');
  ok(plan.scenes.length <= 16 && plan.tracks.every((t) => t.patterns.length <= 6), 'fits 16 scenes and 6 patterns');
}

// 4. Refusals: playing, and a slot that won't stick.
{
  const fake = new FakeSeqtrak({ dropRate: 0 });
  const orig = fake.read.bind(fake);
  fake.read = (ah, am, al) => (ah === 1 && am === 0x10 && al === 0x20 ? [1] : orig(ah, am, al));
  const song = parseMidi((() => { const b = writeSMF(demoSong()); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); })());
  const plan = buildPlan(song, defaultRouting(song));
  await assert.rejects(writePlan(wire(fake, WriteLink), plan, 2), /playing/); checks++;
  ok(fake.current === 1 && fake.written === undefined, 'nothing written while playing');
  const fake2 = new FakeSeqtrak({ dropRate: 0 });
  const orig2 = fake2.read.bind(fake2);
  fake2.read = (ah, am, al) => (ah === 1 && am === 0x10 && al === 0x15 ? [1] : orig2(ah, am, al));
  await assert.rejects(writePlan(wire(fake2, WriteLink), plan, 5), /did not switch/); checks++;
  ok(!fake2.retypes.length && !fake2.saved, 'no edits when the slot is not confirmed');
}

// 5. Optional: a MIDI file or a Circuit pack from the command line.
const arg = process.argv[2];
if (arg) {
  const [file, proj] = arg.split('@');
  const buf = readFileSync(file);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length);
  if (/\.mid$/i.test(file)) await roundTrip(parseMidi(ab), basename(file));
  else {
    const { loadPack } = await import('../../../novation/circuit/js/pack.js');
    const { tracksSong } = await import('../js/c2st-core.js?v=20261216a');
    const pack = await loadPack(ab, basename(file));
    for (const entry of pack.projects) {
      if (entry.empty || entry.error || (proj && entry.slot + 1 !== +proj)) continue;
      await roundTrip(tracksSong(pack, entry), `${basename(file)} P${entry.slot + 1}`);
    }
  }
}
console.log(`stk_write_check: ${checks} checks passed`);
