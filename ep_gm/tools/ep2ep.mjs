// EP2EP from the command line (Node 18+): move a project backup to another EP model.
//   node ep_gm/tools/ep2ep.mjs <source.ppak> <target-backup.ppak|.pak> [out.ppak] [--slot 900] [--name label] [--device backup.pak ...]
// source: a project backup from any EP (EP-133 OS 2.0.5 tested against an EP-40 so far).
// target-backup: any backup saved on the device you'll load it onto; only its meta.json is used.
// --device: backups from that device; their sounds' slots are kept clear (a full .pak is best).
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { convertPpak } from '../js/ep2ep.js';
import { deviceSounds } from '../js/rhythm2ep.js';

const args = process.argv.slice(2);
const take = (flag) => { const i = args.indexOf(flag); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
const firstSlot = Number(take('--slot') ?? 900);
const name = take('--name');
const devices = [];
for (let d; (d = take('--device'));) devices.push(d);
const [srcPath, tgtPath, outArg] = args;
if (!srcPath || !tgtPath) { console.error('usage: ep2ep.mjs <source.ppak> <target-backup> [out.ppak] [--slot 900] [--name label] [--device backup.pak ...]'); process.exit(1); }
const ab = (p) => { const b = readFileSync(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };

let device;
for (const d of devices) for (const [k, v] of await deviceSounds(ab(d))) (device ??= new Map()).set(k, v);
const { blob, report } = await convertPpak(ab(srcPath), ab(tgtPath), { firstSlot, deviceSounds: device, name });
const out = outArg ?? basename(srcPath).replace(/\.ppak$/i, '') + ' EP-40.ppak';
writeFileSync(out, new Uint8Array(await blob.arrayBuffer()));
console.log(`${out}: ${report.from} -> ${report.to}, ${report.pads} pads, ${report.slots.length} samples`);
console.log(`needs ${(report.sampleBytes / 1e6).toFixed(1)} MB of free sample memory${report.reused ? ` (${report.reused} sounds are already on the device)` : ''}`);
for (const s of report.slots) console.log(`  sound ${String(s.from).padStart(3, '0')} -> ${s.to}  ${s.name}`);
for (const w of report.warnings) console.log(`warning: ${w}`);
