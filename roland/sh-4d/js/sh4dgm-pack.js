// SH4dGM tone map page: lists roland/sh-4d/data/sh4d-gm.json with each tone's bank select and program.
import { loadTones, esc } from './sh4d-ui.js?v=20261213';
import { toneIndex } from './sh4d-core.js?v=20261213t';

const FAMILIES = ['Piano', 'Chromatic Percussion', 'Organ', 'Guitar', 'Bass', 'Strings', 'Ensemble', 'Brass', 'Reed', 'Pipe', 'Synth Lead', 'Synth Pad', 'Synth Effects', 'Ethnic', 'Percussive', 'Sound Effects'];
const num = (n) => `<td class="c-num">${n}</td>`;

const tones = await loadTones(new URL('../data/sh4d-tones.json?v=20261212e', import.meta.url));
const idx = toneIndex(tones);
document.querySelector('#version').textContent = `v${tones.gm.version}`;
document.querySelector('#gm-tones tbody').innerHTML = idx.gm.map((t, p) => {
  const head = p % 8 ? '' : `<tr class="fam"><th colspan="7">${String(p + 1).padStart(3, '0')}-${String(p + 8).padStart(3, '0')} ${FAMILIES[p / 8]}</th></tr>`;
  return `${head}<tr><td>${String(p + 1).padStart(3, '0')} ${esc(tones.gm.tones[p][0])}</td><td>${esc(t.name)}</td><td>${esc(t.group)}</td><td>${esc(t.cat)}</td>${num(t.msb)}${num(t.lsb)}${num(t.pc + 1)}</tr>`;
}).join('');
document.querySelector('#gm-kits tbody').innerHTML = idx.gmKits.map((k) => `<tr><td>${String(k.program + 1).padStart(3, '0')} ${esc(k.gsName)}</td><td>${String(k.kit.pc + 1).padStart(2, '0')} ${esc(k.kit.name)}</td>${num(k.kit.pc + 1)}</tr>`).join('');
document.querySelector('#gm-poly tbody').innerHTML = idx.gmPoly.map(({ program: p, tone: t }) => `<tr><td>${String(p + 1).padStart(3, '0')} ${esc(tones.gm.tones[p][0])}</td><td>${esc(t.name)}</td><td>${esc(t.group)}</td>${num(t.msb)}${num(t.lsb)}${num(t.pc + 1)}</tr>`).join('');
