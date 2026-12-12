// EP2EP check: convert one project between EP models and compare with the same project exported
// for each model by another tool (EP PatchStudio, 4 Dec 2026), ignoring sound slot numbers
// (pad bytes 1-2), which EP2EP moves to 900+. The reference files stay on Ian's machine.
//   node teenage-engineering/ep/tests/ep2ep_check.mjs <ep40.ppak> <ep133.ppak> <ep1320.ppak>
import { readFileSync } from 'node:fs';
import { readZip } from '../../../novation/circuit/js/vendor/zip.js';
import { readTar } from '../js/eptar.js';
import { convertPpak } from '../js/ep2ep.js';

const paths = { ep40: process.argv[2], ep133: process.argv[3], ep1320: process.argv[4] };
if (Object.values(paths).some((p) => !p)) { console.error('usage: ep2ep_check.mjs <ep40.ppak> <ep133.ppak> <ep1320.ppak>'); process.exit(1); }
const ab = (p) => { const b = readFileSync(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const tarOf = async (buf) => {
  const zip = readZip(buf);
  const name = [...zip.keys()].find((n) => /projects\/P\d+\.tar$/.test(n));
  return readTar(new Uint8Array(await zip.get(name)()));
};
const norm = (e) => (e.type === 'dir' ? '' : /^pads\//.test(e.name) ? [e.data[0], ...e.data.subarray(3)].join(',') : e.data.join(','));

let fail = 0;
for (const from of Object.keys(paths)) for (const to of Object.keys(paths)) {
  if (from === to) continue;
  const { blob } = await convertPpak(ab(paths[from]), to);
  const ours = await tarOf(await blob.arrayBuffer());
  const ref = await tarOf(ab(paths[to]));
  const diff = ref.filter((e, i) => ours[i]?.name !== e.name || norm(ours[i]) !== norm(e))
    // The last 16 bytes of an EP-40 fx_settings are unknown and vary between files.
    .filter((e) => !(e.name === 'fx_settings' && to === 'ep40' && norm({ ...e, data: e.data.subarray(0, 144) }) === norm({ ...e, data: ours.find((o) => o.name === e.name).data.subarray(0, 144) })));
  if (ours.length !== ref.length || diff.length) { fail++; console.log(`FAIL ${from} -> ${to}: ${diff.map((e) => e.name).join(' ') || 'file count'}`); }
  else console.log(`ok   ${from} -> ${to}`);
}
process.exit(fail ? 1 : 0);
