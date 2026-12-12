// EP2MIDI checks.
// 1. Round trip: a test song (melodic parts with GM programs, chords, a drum part) written as
//    MIDI, converted with MIDI2EP (EP_GM from disk), then back with EP2MIDI: every note must come
//    back on its part with the same time, pitch, velocity and (melodic) length, with its GM
//    program, and drums with their GM notes.
// 2. Any .ppak files given are converted (both layouts) and the result is parsed again.
//   node teenage-engineering/ep/tests/ep2midi_check.mjs [project.ppak ...]
import { readFileSync } from 'node:fs';
import { parseMidi } from '../../../novation/circuit/js/midifile.js';
import { writeSMF } from '../../../novation/circuit/js/midiwrite.js';
import { templateFromData } from '../js/rhythm2ep.js';
import { songToEP } from '../js/epwriter.js';
import { midiSong, midiGroups } from '../js/sources/midi.js';
import { readProject, projectToMidi, soundIndex, samplesZip, identify, planPads } from '../js/ep2midi.js';
import { readZip } from '../../../novation/circuit/js/vendor/zip.js';

const file = (p) => new Uint8Array(readFileSync(new URL(p, import.meta.url)));
const manifest = JSON.parse(readFileSync(new URL('../data/epgm-manifest.json', import.meta.url)));
const drums = JSON.parse(readFileSync(new URL('../data/epgm-drums.json', import.meta.url)));
const gm = { instruments: manifest.instruments, load: async (i) => file(`../pack/EP_GM/${i.file}`) };
const kits = { kits: drums.kits, load: async (s) => file(`../pack/EP_GM/${s.file}`) };
const template = templateFromData(JSON.parse(readFileSync(new URL('../data/ep40-template.json', import.meta.url))));
const index = soundIndex(manifest, drums);

let fail = 0;
const check = (ok, msg) => { if (!ok) { fail++; if (fail <= 30) console.log('FAIL', msg); } };

// ---------- 1. Round trip ----------
const ppq = 96, bar = ppq * 4;
let seed = 7;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
const bass = [], chords = [], lead = [], drum = [];
for (let b = 0; b < 20; b++) {
  const t0 = b * bar;
  for (let s = 0; s < 8; s++) bass.push({ tick: t0 + s * 48, dur: 40, note: 36 + [0, 0, 7, 5][b % 4] + (s % 2) * 12, vel: 80 + rnd(40) });
  for (const n of [60, 64, 67]) chords.push({ tick: t0, dur: 300, note: n + (b % 3), vel: 70 + rnd(20) });
  if (b >= 4) for (let s = 0; s < 4; s++) lead.push({ tick: t0 + s * 96 + 24, dur: 60, note: 72 + rnd(12), vel: 90 + rnd(30) });
  for (let s = 0; s < 16; s++) {
    if (s % 4 === 0) drum.push({ tick: t0 + s * 24, dur: 12, note: 36, vel: 120 });
    if (s % 8 === 4) drum.push({ tick: t0 + s * 24, dur: 12, note: 38, vel: 110 });
    drum.push({ tick: t0 + s * 24, dur: 6, note: 42, vel: 60 + rnd(40) });
  }
}
const parts = [
  { name: 'Bass', ch: 1, program: 33, events: bass },
  { name: 'Chords', ch: 2, program: 48, events: chords },
  { name: 'Lead', ch: 3, program: 80, events: lead },
  { name: 'Drums', ch: 10, program: 0, events: drum },
];
const smf = writeSMF({ ppq, tempo: 118, name: 'Round trip', tracks: parts });
const midi = parseMidi(smf);
const { song } = midiSong(midi, { gm, drums: kits, name: 'Round trip' });
const { blob } = await songToEP(song, template, { groups: midiGroups(song), model: 'ep40' });
const proj = await readProject(await blob.arrayBuffer());
const res = projectToMidi(proj, { index, name: 'Round trip' });
const back = parseMidi(res.smf);
check(Math.abs(back.tempo - 118) < 0.01, `tempo ${back.tempo}`);
const key = (n, withDur) => `${n.tick},${n.note},${n.vel}${withDur ? `,${n.dur}` : ''}`;
for (const p of parts) {
  const drumPart = p.ch === 10;
  const got = back.sources.filter((s) => (drumPart ? s.isDrum : !s.isDrum && s.program === p.program));
  check(got.length === 1, `${p.name}: ${got.length} tracks with program ${p.program}`);
  if (got.length !== 1) continue;
  const want = p.events.map((e) => key(e, !drumPart)).sort();
  const have = got[0].notes.map((e) => key(e, !drumPart)).sort();
  check(want.length === have.length, `${p.name}: ${have.length} notes, want ${want.length}`);
  const hs = new Set(have);
  const lost = want.filter((k) => !hs.has(k));
  check(!lost.length, `${p.name}: ${lost.length} notes differ, e.g. ${lost.slice(0, 3).join(' | ')}`);
}
check(res.tracks.filter((t) => t.ch === 10).every((t) => /Std kit/.test(t.name)), 'drum track named after its kit');
const markers = res.order.length;
console.log(`Round trip: ${parts.reduce((n, p) => n + p.events.length, 0)} notes, ${res.tracks.length} tracks, ${markers} scenes, ${res.bars} bars. ${res.warnings.join(' ')}`);

// The page's choices: a pitched pad played as a drum, a drum pad as an instrument.
const plan = planPads(proj, { index });
const mel = plan.find((x) => x.drum == null), hitPad = plan.find((x) => x.drum != null);
check(mel.how === 'ep_gm' && hitPad.how === 'ep_gm', 'plan: EP_GM sounds recognised');
const mapped = projectToMidi(proj, { index, map: { [mel.key]: { drum: 76 }, [hitPad.key]: { program: 12 } } });
const mm = parseMidi(mapped.smf);
check(mm.sources.some((x) => !x.isDrum && x.program === 11), 'map: drum pad as program 12');
check(mm.sources.some((x) => x.isDrum && x.notes.some((n) => n.note === 76)), 'map: pitched pad as drum note 76');
check(mm.sources.reduce((n, x) => n + x.notes.length, 0) === back.sources.reduce((n, x) => n + x.notes.length, 0), 'map: no notes lost');

// EP_GM sounds by name and by the full backup's slots.
check(identify(index, 903, 'ep_gm 006 e.piano 2')?.program === 6, 'identify by EP_GM name');
check(identify(index, 908, 'std kick2')?.hit?.note === 35, 'identify kit hit by name');
check(identify(index, 49, 'strings')?.program === 49, 'identify full backup slot by name');
check(identify(index, 49, 'my strings') === null, 'a user sound in slot 49 is not EP_GM');
check(identify(index, 49, undefined, true)?.program === 49, 'full backup slot 49');
check(identify(index, 129 + 4 * 16, undefined, true)?.hit?.name === '808 Kick', 'full backup slot 193 = 808 Kick');

// ---------- 2. Device or converter backups ----------
for (const path of process.argv.slice(2)) {
  const b = readFileSync(path);
  const pr = await readProject(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  for (const layout of ['song', 'scenes']) {
    const r = projectToMidi(pr, { index, layout, name: 'test' });
    const m = parseMidi(r.smf);
    const notes = m.sources.reduce((n, s) => n + s.notes.length, 0);
    check(notes === r.tracks.reduce((n, t) => n + t.events.length, 0), `${path} ${layout}: notes parsed back`);
    console.log(`${path.split('/').pop()} [${layout}]: ${r.tracks.length} tracks, ${notes} notes, ${r.bars} bars, scenes ${r.order.join(',')}`);
    if (layout === 'song') {
      for (const t of r.tracks) console.log(`   ch ${String(t.ch).padStart(2)} ${t.name}${t.pitched ? '' : ': ' + t.pads.map((p) => `${p.pad}=${p.note} ${p.sample}`).join(', ')}  ${t.controls.map((c) => c.join('=')).join(' ')}`);
      if (r.warnings.length) console.log('   ' + r.warnings.join('\n   '));
      const zip = readZip(await (await samplesZip(pr, r, 'test')).arrayBuffer());
      check(zip.has('test.mid') && [...zip.keys()].some((k) => k.startsWith('samples/')), `${path}: zip contents`);
    }
  }
}
console.log(fail ? `${fail} checks failed` : 'All checks passed');
process.exit(fail ? 1 : 0);
