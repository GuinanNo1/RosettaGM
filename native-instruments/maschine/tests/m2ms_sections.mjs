// MIDI2Maschine 0.5: check "patterns of N bars" (Template 4) and the one long pattern (Template 3) by
// writing a project and reading it back with mxprj.js.
// usage: node native-instruments/maschine/tests/m2ms_sections.mjs [song.mid | -] [bars] [out-dir | -] [test-song meter, e.g. 12/8]
// With no file (or "-") it makes a test song: Ode to Joy (public domain) over drums and bass, 40 bars.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { parseMidi } from '../../../novation/circuit/js/midifile.js';
import { writeSMF } from '../../../novation/circuit/js/midiwrite.js';
import { buildProject, withKits } from '../js/m2ms-core.js';
import { readMxprj } from '../js/mxprj.js';

const here = new URL('../data/', import.meta.url);
const load = (f) => new Uint8Array(readFileSync(new URL(f, here)));
const json = (f) => JSON.parse(readFileSync(new URL(f, here), 'utf8'));
const zones = withKits(json('mgm-zones.json'), json('mgm-kits.json'));
delete zones['0'];
const [file = '-', barsArg = '8', outDir, sigArg = '4/4'] = process.argv.slice(2);

export function testSong(bars = 40, sig = [4, 4]) {
  const ppq = 480, bar = ppq * 4 * sig[0] / sig[1];
  const tune = [64, 64, 65, 67, 67, 65, 64, 62, 60, 60, 62, 64, 64, 62, 62, -1];
  const mel = [], drums = [], bass = [];
  for (let b = 0; b < bars; b++) {
    const t0 = b * bar;
    for (let q = 0; q < bar / ppq; q++) {
      drums.push({ tick: t0 + q * ppq, dur: 120, note: q % 2 ? 38 : 36, vel: 100 });
      drums.push({ tick: t0 + q * ppq + 240, dur: 60, note: 42, vel: 70 });
    }
    bass.push({ tick: t0, dur: bar - 10, note: [36, 41, 43, 36][b % 4], vel: 90 });
    if (b >= 8) for (let q = 0; q < 4; q++) {
      const n = tune[((b - 8) * 4 + q) % tune.length];
      if (n > 0) mel.push({ tick: t0 + q * ppq, dur: ppq - 20, note: n + 12, vel: 96 });
    }
  }
  return writeSMF({ ppq, tempo: 112, name: 'Ode test', timeSig: sig, end: bars * bar, tracks: [
    { name: 'Drums', ch: 10, program: 0, events: drums },
    { name: 'Bass', ch: 2, program: 33, events: bass },
    { name: 'Melody', ch: 1, program: 0, events: mel },
  ] });
}

const mid = file === '-' ? testSong(40, sigArg.split('/').map(Number)) : new Uint8Array(readFileSync(file));
const song = parseMidi(mid.slice().buffer);
let fail = 0;
const check = (ok, msg) => { if (!ok) { fail++; console.log('FAIL', msg); } };

// Template 4: patterns of N bars
const bars = Number(barsArg);
const r = buildProject(load('c2m-template.mxprj'), json('c2m-plan.json'), zones, song, { name: 'M2M sections', bars, cellMutes: new Set(['1|0']) });
console.log(`T4: ${r.bars} bars of ${r.meter} in ${r.sections.length} pattern(s) of ${r.per} bars; ${r.parts.map((p) => 'ABCDEFGH'[p.group] + ' ' + p.sound).join(', ')}`);
r.warnings.forEach((w) => console.log('warning:', w));
const p = readMxprj(r.bytes.slice().buffer);
check(Math.abs(p.tempo - r.tempo) < 0.01, `tempo ${p.tempo}`);
check(`${p.timeSig?.num}/${p.timeSig?.den}` === r.meter, `time signature ${p.timeSig?.num}/${p.timeSig?.den}, want ${r.meter}`);
for (const part of r.parts) {
  const g = p.groups[part.group];
  part.patterns.forEach((pn, si) => {
    const want = si === 1 && part.group === 0 ? 0 : pn.length;
    const got = (g.patterns[si]?.notes ?? []).filter((n) => n.pos < g.patterns[si].length).length;   // spare notes sit past the end
    check(got === want, `group ${'ABCDEFGH'[part.group]} pattern ${si + 1}: ${got} notes, want ${want}`);
    if (want) check(g.patterns[si].length === r.sections[si].length, `group ${'ABCDEFGH'[part.group]} pattern ${si + 1} length ${g.patterns[si].length}`);
  });
}
r.sections.forEach((sec, si) => {
  const sc = p.scenes[si];
  const want = r.parts.filter((part) => part.patterns[si].length && !(si === 1 && part.group === 0)).map((x) => x.group).sort();
  const got = (sc?.clips ?? []).map((c) => c.group).sort();
  check(JSON.stringify(got) === JSON.stringify(want), `scene ${si + 1}: groups ${got}, want ${want}`);
  (sc?.clips ?? []).forEach((c) => check(c.pattern === si, `scene ${si + 1} group ${c.group}: pattern ${c.pattern}`));
});
// Template 3: one long pattern
const r3 = buildProject(load('m2m-template.mxprj'), json('m2m-plan.json'), zones, song, { name: 'M2M long' });
const p3 = readMxprj(r3.bytes.slice().buffer);
check(`${p3.timeSig?.num}/${p3.timeSig?.den}` === r3.meter, `T3 time signature ${p3.timeSig?.num}/${p3.timeSig?.den}`);
// (mxprj.js doesn't see group A's note at tick 0 in Template 3; 0.4 wrote the same bytes, and the hardware plays it)
for (const part of r3.parts) {
  const got = p3.groups[part.group].patterns[0].notes.filter((n) => n.pos < r3.length).length;
  const want = part.notes.length - (part.group === 0 && part.notes[0]?.[0] === 0 ? 1 : 0);
  check(got === want, `T3 group ${'ABCDEFGH'[part.group]}: ${got} notes, want ${want}`);
}
console.log(`T3: one pattern of ${r3.bars} bars, grid columns of ${r3.per} bars`);
if (outDir && outDir !== "-") {
  mkdirSync(outDir, { recursive: true });
  writeFileSync(`${outDir}/M2M sections.mxprj`, r.bytes);
  writeFileSync(`${outDir}/M2M long.mxprj`, r3.bytes);
  if (file === '-') writeFileSync(`${outDir}/Ode test.mid`, mid);
}
console.log(fail ? `${fail} check(s) failed` : 'all checks passed');
process.exit(fail ? 1 : 0);
