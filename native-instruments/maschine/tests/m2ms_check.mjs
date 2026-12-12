// Check the MIDI2Maschine page's writer against tools/midi2maschine.py, byte for byte.
// usage: node m2ms_check.mjs <m2m-template.mxprj> <m2m-plan.json> <mgm-zones.json> <song.mid> <python-out.mxprj> [js-out.mxprj]
import { readFileSync, writeFileSync } from 'node:fs';
import { parseMidi } from '../../../novation/circuit/js/midifile.js';
import { buildProject } from '../js/m2ms-core.js';

const [tpl, planF, zonesF, mid, py, outF] = process.argv.slice(2);
const r = buildProject(new Uint8Array(readFileSync(tpl)), JSON.parse(readFileSync(planF, 'utf8')),
  JSON.parse(readFileSync(zonesF, 'utf8')), parseMidi(Uint8Array.from(readFileSync(mid)).buffer));
if (outF) writeFileSync(outF, r.bytes);
const want = new Uint8Array(readFileSync(py));
let diff = -1;
for (let i = 0; i < Math.max(want.length, r.bytes.length); i++) if (want[i] !== r.bytes[i]) { diff = i; break; }
console.log(`${r.bars} bars, ${r.tempo.toFixed(1)} BPM, ${r.parts.map((p) => 'ABCDEFGH'[p.group] + ' ' + p.sound).join(', ')}`);
r.warnings.forEach((w) => console.log('warning:', w));
console.log(diff < 0 ? `identical (${want.length} bytes)` : `DIFFERENT at byte ${diff} (python ${want.length}, js ${r.bytes.length})`);
process.exit(diff < 0 ? 0 : 1);
