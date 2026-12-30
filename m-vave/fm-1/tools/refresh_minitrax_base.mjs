// SPDX-License-Identifier: MPL-2.0
// data/minitrax-base.mtx's user presets from data/minitraxgm.json, after its sounds change:
//   node m-vave/fm-1/tools/refresh_minitrax_base.mjs
// (make_minitrax_base.py needs a firmware of project format 21; today's writes another. Run make_minitraxgm_knit.py first.)
import fs from 'node:fs';
import { LAYOUT as L, readMtx, writeMtx } from '../js/mtx-format.js';

const at = (f) => new URL(`../data/${f}`, import.meta.url), gm = JSON.parse(fs.readFileSync(at('minitraxgm.json')));
const m = readMtx(new Uint8Array(fs.readFileSync(at('minitrax-base.mtx'))).buffer), b = m.objects[0];
const NAME = 12, ENGINE = NAME, SOUND = NAME + 1;
for (let k = 0; k < L.presets; k++) {
  const o = 4 + k * L.presetLen, name = String.fromCharCode(...b.subarray(o, o + NAME)).replace(/\0.*$/s, ''), s = gm.sounds.find((x) => x.short === name);
  if (!s) { console.log(`preset ${k + 1} "${name}": not a MiniTraxGM sound, left as it is`); continue; }
  const now = gm.order.map((p) => s.par[p]), was = [...b.subarray(o + SOUND, o + SOUND + now.length)];
  if (was.every((v, i) => v === now[i])) continue;
  if (s.more) console.log(`${name}: a preset here can't hold its second page`);
  b[o + ENGINE] = s.par.ENGINE;
  b.set(now, o + SOUND);
  console.log(`${name}: refreshed`);
}
fs.writeFileSync(at('minitrax-base.mtx'), writeMtx(m));
