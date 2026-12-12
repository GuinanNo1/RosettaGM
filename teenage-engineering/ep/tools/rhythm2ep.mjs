// Rhythm2EP from the command line (Node 18+):
//   node teenage-engineering/ep/tools/rhythm2ep.mjs <pack.circuitrhythmpack>[@project] <ep40-template.ppak> [out.ppak] [--slot 900] [--tempo bpm] [--fx reverb|delay|none] [--groups AABBCCDD] [--no-pan] [--device backup.pak ...] [--model ep40|ep133|ep1320]
// project is the pack's project slot (1-64); without it, the first project with notes.
// The template is any project backup saved from an EP-40 with the EP sample tool: only its
// settings, scenes and effect files are used as a base.
import { readFileSync, writeFileSync } from 'node:fs';
import { loadPack } from '../../../novation/circuit/js/pack.js';
import { loadTemplate, rhythmToEP, deviceSounds } from '../js/rhythm2ep.js';

const args = process.argv.slice(2);
const slotArg = args.indexOf('--slot');
const firstSlot = slotArg >= 0 ? Number(args.splice(slotArg, 2)[1]) : 900;
const tempoArg = args.indexOf('--tempo');
const tempo = tempoArg >= 0 ? Number(args.splice(tempoArg, 2)[1]) : undefined;
// --fx: the master effect (default: the Rhythm effect the song sends more to).
const fxArg = args.indexOf('--fx');
const fx = fxArg >= 0 ? args.splice(fxArg, 2)[1] : undefined;
// --groups: each track's group, one letter per track (default AABBCCDD: two tracks a group).
const groupsArg = args.indexOf('--groups');
const groupsStr = groupsArg >= 0 ? args.splice(groupsArg, 2)[1].toUpperCase() : null;
if (groupsStr && !/^[A-D]{1,8}$/.test(groupsStr)) { console.error('--groups takes one letter A-D per track, e.g. AABBCCDD'); process.exit(1); }
const groups = groupsStr ? [...groupsStr.padEnd(8, groupsStr.at(-1))].map((c) => 'ABCD'.indexOf(c)) : undefined;
// --model: the EP model to save for (default ep40; ep133 and ep1320 are experimental).
const modelArg = args.indexOf('--model');
const model = modelArg >= 0 ? args.splice(modelArg, 2)[1] : undefined;
const noPan = args.indexOf('--no-pan');
const pan = noPan >= 0 ? (args.splice(noPan, 1), false) : undefined;
if (fx && !['reverb', 'delay', 'none'].includes(fx)) { console.error('--fx takes reverb, delay or none'); process.exit(1); }
// --device: a backup saved from the EP (a full .pak is best); its sounds' slots are kept clear.
const devices = [];
for (let i; (i = args.indexOf('--device')) >= 0;) devices.push(args.splice(i, 2)[1]);
const [src, tpl, outArg] = args;
if (!src || !tpl) { console.error('usage: rhythm2ep.mjs <pack>[@project] <template.ppak> [out.ppak] [--slot 900] [--tempo bpm] [--fx reverb|delay|none] [--groups AABBCCDD] [--no-pan] [--device backup.pak ...]'); process.exit(1); }
const [packPath, projArg] = src.split(/@(?=\d+$)/);
const ab = (p) => { const b = readFileSync(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };

const pack = await loadPack(ab(packPath), packPath);
const entry = projArg ? pack.projects[Number(projArg) - 1] : pack.projects.find((e) => !e.empty);
if (!entry || entry.empty) { console.error('That project is empty.'); process.exit(1); }
const template = await loadTemplate(ab(tpl));
let device;
for (const d of devices) for (const [k, v] of await deviceSounds(ab(d))) (device ??= new Map()).set(k, v);
const { blob, report } = await rhythmToEP(pack, entry, template, { firstSlot, tempo, fx, groups, pan, deviceSounds: device, model });
const out = outArg ?? `${report.name.replace(/[^\w.-]+/g, '_')}_${report.model}.ppak`;
writeFileSync(out, new Uint8Array(await blob.arrayBuffer()));
console.log(`${out}: ${report.name}, ${report.tempo} BPM, ${report.scenes} scenes (${report.bars} bars), song ${report.song.join(' ')}, ${report.notes} notes`);
console.log(`needs ${(report.sampleBytes / 1e6).toFixed(1)} MB of free sample memory${report.reused ? ` (${report.reused} sounds are already on the device)` : ''}`);
console.log(`sound slots ${[...new Set(report.pads.map((p) => p.slot))].sort((a, b) => a - b).join(' ')}`);
console.log(`master effect: ${report.fx.effect} (sends x level: reverb ${report.fx.reverb}, delay ${report.fx.delay})${report.fx.effect !== 'none' ? '; its knobs are device-wide on the EP, so adjust them to taste' : ''}`);
for (const g of report.fx.groups) console.log(`  group ${g.group}: FX send ${g.send}/127  (track sends ${g.tracks.map((t) => `${t.track}:${t.send}`).join(' ')})`);
for (const p of report.pads) console.log(`  ${p.pad.padEnd(3)} track ${p.track}  ${p.mode.padEnd(7)} ${p.slot} pan ${String(p.pan).padStart(3)}  ${p.sample}`);
if (!report.tested) console.log(`experimental: saving for the ${report.model} has not been tried on hardware; please report back`);
for (const w of report.warnings) console.log(`warning: ${w}`);
