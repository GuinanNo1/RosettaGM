// Every MIDI2 tool cuts a song into bars of its main time signature (docs/meter-handoff.md).
// node tests/meter_check.mjs
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { parseMidi, inMainMeter, meterWarnings, collapsedNote } from '../novation/circuit/js/midifile.js';
import { withKits, buildProject } from '../native-instruments/maschine/js/m2ms-core.js';
import { readMxprj } from '../native-instruments/maschine/js/mxprj.js';
import { midiSong } from '../teenage-engineering/ep/js/sources/midi.js';
import { buildPlan, defaultRouting } from '../yamaha/seqtrak/js/stk-write.js';
import { arrange } from '../novation/circuit/js/convert.js';
import { loadBaseFromBuffers, buildProjects, buildPack } from '../novation/circuit/js/build.js';
import { loadPack } from '../novation/circuit/js/pack.js';
import { songOf, renderSong, sceneOrder, defaultOrderKind } from '../novation/circuit/js/song.js';
import { planTracks } from '../novation/circuit/js/m2r/engine.js';
import { arrangeRhythm } from '../novation/circuit/js/m2r/arrange.js';
import { buildRhythmProjects, buildRhythmPack, openPack, usedSamples } from '../novation/circuit/js/m2r/build.js';
import { SONGS, PPQ } from './meter-songs.mjs';

const require = createRequire(import.meta.url);
const M2M = require('../ableton/move/js/m2m-core.js');
const root = new URL('../', import.meta.url);
const bin = (f) => new Uint8Array(readFileSync(new URL(f, root)));
const json = (f) => JSON.parse(readFileSync(new URL(f, root), 'utf8'));
let fail = 0;
const ok = (c, what) => { if (!c) { fail++; console.log(`FAIL ${what}`); } };
const NI = 'native-instruments/maschine/data/';
const zones = withKits(json(`${NI}mgm-zones.json`), json(`${NI}mgm-kits.json`));
delete zones['0'];
const kits = { kits: json('teenage-engineering/ep/data/epgm-drums.json').kits, load: async () => null };
const gm = { instruments: json('teenage-engineering/ep/data/epgm-manifest.json').instruments, load: async () => null };
const ab = (u) => u.buffer.slice(u.byteOffset, u.byteOffset + u.length);
const CT = 'novation/circuit/';
const base = await loadBaseFromBuffers(ab(bin(`${CT}tracksgm/TracksGM_v2.circuittrackspack`)), ab(bin(`${CT}data/Empty.ncs`)));
const instPack = await openPack(ab(bin(`${CT}rhythmgm/RhythmInstGM.circuitrhythmpack`)));
const drumPack = await openPack(ab(bin(`${CT}rhythmgm/RhythmDrumGM.circuitrhythmpack`)));
const rhythmEmpty = ab(bin(`${CT}data/RhythmEmpty.ncs`)), instNames = instPack.index.samples.map((x) => x.name);
const kit = json(`${CT}rhythmgm/rhythmdrumgm_samples.json`).samples.slice(0, 16);
const kickSlot = 112 + kit.findIndex((x) => /kick/i.test(x.name));

// A written Circuit pack read back and its scenes played in order: one kick a bar, all on bar lines.
async function played(blob, file, isKick, s, what) {
  const pack = await loadPack(await blob.arrayBuffer(), file);
  let n = 0, off = 0;
  for (const e of pack.projects.filter((x) => !x.empty)) {
    const so = songOf(pack, e), r = renderSong(so, { order: sceneOrder(so, defaultOrderKind(so)) });
    for (const h of r.hits.filter(isKick)) { n++; if (h.tick % ((s.bar / PPQ) * r.ppq)) off++; }
  }
  ok(n === s.bars && !off, `${what} kicks: ${n} of ${s.bars}, ${off} off the bar lines`);
}

for (const [name, s] of Object.entries(SONGS)) {
  const raw = parseMidi(s.bytes.slice().buffer), song = inMainMeter(raw), sig = `${song.timeSig.num}/${song.timeSig.den}`;
  const kicks = (x) => x.sources.find((y) => y.isDrum).notes.filter((n) => n.note === 36).map((n) => n.tick);
  // the shared reader
  ok(`${raw.timeSig.num}/${raw.timeSig.den}` === s.first, `${name}: parseMidi still gives the first meter`);
  ok(sig === s.main, `${name}: ${sig}, want ${s.main}`);
  ok(kicks(song).length === s.bars && kicks(song).every((t) => t % s.bar === 0), `${name}: every kick on a bar line`);
  ok(kicks(song)[0] - kicks(raw)[0] === s.pad, `${name}: ${s.pad} ticks added`);
  ok(!!song.meterNote === s.note, `${name}: note "${song.meterNote ?? ''}"`);
  ok(song.timeSigChanges === s.later, `${name}: ${song.timeSigChanges} later changes, want ${s.later}`);
  ok(meterWarnings(song).length === (s.note ? 1 : 0) + (s.later ? 1 : 0), `${name}: warnings`);
  const again = inMainMeter(song);
  ok(kicks(again)[0] === kicks(song)[0], `${name}: doing it twice adds nothing`);
  if (!s.note) ok(song === raw, `${name}: left alone`);
  // MIDI2Maschine: the project's meter, and kicks on the bar lines of the written patterns
  const r = buildProject(bin(`${NI}c2m-template.mxprj`), json(`${NI}c2m-plan.json`), zones, song, { name: 'Meter', bars: 8 });
  const p = readMxprj(r.bytes.slice().buffer), b960 = (s.bar / PPQ) * 960;
  ok(`${p.timeSig?.num}/${p.timeSig?.den}` === s.main, `${name}: Maschine project in ${p.timeSig?.num}/${p.timeSig?.den}`);
  const ms = r.parts.find((x) => x.drums).patterns.flatMap((q) => q.filter((n) => n[1] === 36).map((n) => n[0]));
  ok(ms.length === s.bars && ms.every((t) => t % b960 === 0), `${name}: Maschine kicks (${ms.length})`);
  // MIDI2EP: hits count from the first bar with notes
  const ep = midiSong(song, { gm, drums: kits, name });
  ok(ep.warnings.some((w) => w === song.meterNote) === s.note, `${name}: MIDI2EP note`);
  const kick = ep.song.sounds.findIndex((x) => /kick|bass ?drum|bd/i.test(x.name));
  const hits = (ep.song.hits ?? ep.song.notes ?? []).filter((h) => h.sound === kick);
  if (hits.length) ok(hits.every((h) => h.tick % s.bar === 0), `${name}: MIDI2EP kicks`);
  // MIDI2Seqtrak: one kick pattern repeats, so the kicks sit on the same steps in every pattern
  const plan = buildPlan(song, defaultRouting(song));
  const kt = plan.tracks.find((t) => t.patterns.some((q) => q.events.some((e) => e.gm === 36)));
  const steps = kt.patterns.flatMap((q) => q.events.map((e) => e.step)), bar16 = (s.bar / PPQ) * 4;
  ok(steps.every((t) => t % bar16 === 0), `${name}: SEQTRAK kick steps ${steps}`);
  // MIDI2Circuit: write a pack, read it back and play its scenes: the kicks on the bar lines, one per bar
  const drums = song.sources.find((x) => x.isDrum).id, bass = song.sources.find((x) => !x.isDrum).id;
  const cp = arrange(song, { S1: [bass], S2: [], M1: [], M2: [], DR: [drums] }, { kit: 0, rate: 16 });
  const cb = await buildPack(base, buildProjects(cp, base, { title: 'Meter', synthPatch: [33, 33], kit: 0, color: 5 }), { name: 'Meter', color: 'green' });
  await played(cb, 'meter.circuittrackspack', (h) => h.track === 4, s, `${name}: MIDI2Circuit`);
  // MIDI2Rhythm: the same, its kick being sample 113 (the kit's first)
  const rt = planTracks(song, instNames, kit, {}).tracks, rp = arrangeRhythm(song, rt, {});
  const rb = await buildRhythmPack(instPack, drumPack, 0, buildRhythmProjects(rp, rt, rhythmEmpty, { title: 'Meter', colors: [] }), { name: 'Meter', used: usedSamples(rp, rt), report: {} });
  await played(rb, 'meter.circuitrhythmpack', (h) => h.sample === kickSlot, s, `${name}: MIDI2Rhythm`);
  // MIDI2Move: its own reader, the same answer
  const mv = M2M.parseMidi(s.bytes);
  ok(`${mv.sig.num}/${mv.sig.den}` === s.main && mv.padBeats * PPQ === s.pad && mv.sigChanges === s.later, `${name}: Move ${mv.sig.num}/${mv.sig.den} +${mv.padBeats} beats, ${mv.sigChanges} later`);
  ok(`${mv.firstSig.num}/${mv.firstSig.den}` === s.first, `${name}: Move first meter`);
  const mk = mv.notes.filter((n) => n.ch === 9 && n.n === 36).map((n) => Math.round(n.t * PPQ));
  ok(mk.join() === kicks(song).join(), `${name}: Move kicks where the shared reader puts them`);
  console.log(`${name}: ${s.first} -> ${sig}, +${s.pad / PPQ} beats, EP kicks ${hits.length}, SEQTRAK ${plan.scenes.length} x ${plan.bars} bars${song.meterNote ? `\n   ${meterWarnings(song).join('\n   ')}` : ''}`);
}
// A meter event a few ticks off the bar line adds no silence; the bar of a timing-less region moves with the notes.
const wii = parseMidi(SONGS['wii-shop-like'].bytes.slice().buffer);
const off = { ...wii, timeSigs: wii.timeSigs.map((x) => (x.num === 4 ? { ...x, tick: x.tick + 7 } : x)) };
ok(inMainMeter(off).sources[0].notes[0].tick === wii.sources[0].notes[0].tick, 'a slightly late meter event adds no silence');
const pk = parseMidi(SONGS.pickup.bytes.slice().buffer);
pk.collapsed = [{ track: 1, channel: 0, name: '', notes: 5, tick: PPQ }];
ok(/bar 2,/.test(collapsedNote(inMainMeter(pk))), 'the bar of a left-out region counts in the new meter');
console.log(fail ? `${fail} failed` : 'all passed');
process.exit(fail ? 1 : 0);
