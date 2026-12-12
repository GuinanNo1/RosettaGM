// EP_GM demo: a small EP project that plays a few EP_GM instruments, to hear their key ranges
// and sustain loops on an EP-40. One 16-bar scene: a piano run over five octaves (bars 1-4),
// held string chords (5-8), held organ chords (9-12), a warm pad over a Synth Bass 1 line
// (13-16, the bass loops a single waveform cycle). Checks every multisample survives the
// writer, then saves the .ppak.
//   node teenage-engineering/ep/tests/epgm_demo.mjs [out.ppak] [model]
import { readFileSync, writeFileSync } from 'node:fs';
import { readZip } from '../../../novation/circuit/js/vendor/zip.js';
import { templateFromData } from '../js/rhythm2ep.js';
import { songToEP } from '../js/epwriter.js';
import { readWav } from '../js/epproject.js';
import { getModel } from '../js/epmodels.js';

const [out, model = 'ep40'] = process.argv.slice(2);
const manifest = JSON.parse(readFileSync(new URL('../data/epgm-manifest.json', import.meta.url)));
const template = templateFromData(JSON.parse(readFileSync(new URL('../data/ep40-template.json', import.meta.url))));
const PPQ = 96, BAR = PPQ * 4;
const pick = [[1, 'piano'], [49, 'strings'], [20, 'organ'], [90, 'pad'], [39, 'bass']];
const insts = pick.map(([p]) => manifest.instruments.find((i) => i.program === p));
const sounds = insts.map((inst) => ({ name: `EP_GM ${String(inst.program).padStart(3, '0')} ${inst.name}`,
  load: async () => new Uint8Array(readFileSync(new URL(`../pack/EP_GM/${inst.file}`, import.meta.url))) }));
const tracks = insts.map((inst, i) => ({ name: inst.name, level: 110, pan: 64, reverb: 30, delay: 0, length: 127, mono: false, kind: 'midi' }));

const hits = [];
const add = (track, bar, beat, note, beats, vel = 100) => hits.push({ track, sound: track, tick: bar * BAR + beat * PPQ, note, vel, dur: beats * PPQ });
// Piano: C major arpeggio, eighths, C2 up to C7.
const arp = [0, 4, 7];
for (let i = 0; i < 32; i++) add(0, Math.floor(i / 8), (i % 8) / 2, 36 + 12 * Math.floor(i / 6.4) + arp[i % 3], 0.5, 90);
// Strings and organ: two-bar chords, held. C maj, A min / F maj, G maj.
const chords = [[48, 55, 60, 64], [45, 57, 60, 64], [41, 53, 60, 65], [43, 55, 59, 62]];
chords.forEach((c, k) => c.forEach((n) => add(1, 4 + k, 0, n, 4, 90)));
chords.forEach((c, k) => c.forEach((n) => add(2, 8 + k, 0, n, 4, 90)));
// Pad: one chord per two bars over a bass line in quarter notes.
[[48, 55, 64], [45, 52, 60]].forEach((c, k) => c.forEach((n) => add(3, 12 + 2 * k, 0, n, 8, 80)));
for (let b = 0; b < 4; b++) for (let q = 0; q < 4; q++) add(4, 12 + b, q, [36, 36, 33, 33][b] + (q === 3 ? 7 : 0), 0.9, 105);

const song = { name: 'EP_GM demo', tempo: 100, ppq: PPQ, tracks, sounds, hits, sections: [{ id: 0, label: 'Scene 1', tick: 0, length: 16 * BAR }] };
const { blob, report } = await songToEP(song, template, { model, groups: [0, 0, 0, 0, 0] });
const bytes = await blob.arrayBuffer();
let fail = 0;
const zip = readZip(bytes);
for (const name of zip.keys()) {
  if (!name.startsWith('/sounds/')) continue;
  const w = readWav(new Uint8Array(await zip.get(name)()));
  const multi = w.tnge?.['sample.mode'] === 'multi';
  if (getModel(model).multi ? !multi : multi) { fail++; console.log('FAIL', name, 'sample.mode', w.tnge?.['sample.mode']); }
}
for (const p of report.pads) if (p.mode !== 'key') { fail++; console.log('FAIL pad', p.pad, p.mode); }
if (out) writeFileSync(out, new Uint8Array(bytes));
console.log(`${report.name} (${report.model}): ${report.pads.length} pads, ${(report.sampleBytes / 1e6).toFixed(1)} MB, ${fail ? fail + ' failures' : 'OK'}`);
for (const w of report.warnings) console.log(`  warning: ${w}`);
process.exit(fail ? 1 : 0);
