// SPDX-License-Identifier: MPL-2.0
// m8_GM page: lists the sounds, plays them as the M8 should and makes the .m8i files in the browser (m8gm.js).
import * as G from './m8gm.js?v=20261228c';
import { m8Note } from './m8-format.js?v=20261228c';
import { $, esc, mb, say, save, PLAY_ICON, LICENCE, getSounds, getTemplate, getFile, Player, Buttons, sampleOf } from './m8-page.js?v=20261228c';
import { kitPads } from '../../../akai/mpc/js/mpc-sounds.js?v=20261226f';
import { writeZip } from '../../../novation/circuit/js/vendor/zip.js';

const num = (n) => String(n).padStart(3, '0'), text = (s) => new TextEncoder().encode(s);
$('#version').textContent = `v${G.PACK_VERSION}`;
const licence = async () => ({ name: 'LICENSE-GeneralUser-GS.txt', data: new Uint8Array(await (await fetch(LICENCE)).arrayBuffer()) });

// ---------- listening ----------
const buttons = new Buttons(new Player());
const GROOVE = [...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => [i, i === 7 ? 46 : 42]), [0, 36], [3, 36], [4, 36], [2, 38], [6, 38], [8, 49], [8, 36]];
async function phrase(x) {
  const wav = await getFile(x.file), gain = -6;
  if (x.starts) {
    const part = { id: 'kit', kind: 'drum', pads: kitPads(x, wav), gain };
    return GROOVE.map(([i, n]) => ({ at: i * 0.25, dur: 0.2, part, note: n, velocity: 110 })).sort((a, b) => a.at - b.at);
  }
  const s = G.programSound(x, wav), part = { id: 'keys', kind: 'keys', mono: true, gain, zones: [{ lo: 0, hi: 127, root: s.at, release: s.release, sample: sampleOf(s).sample }] };
  return x.program > 112 ? [{ at: 0, dur: 2, part, note: s.at, velocity: 110 }] : [0, 4, 7, 12].map((n, i) => ({ at: i * 0.3, dur: i === 3 ? 1.4 : 0.28, part, note: s.at + n, velocity: 110 }));
}

// ---------- downloads ----------
const HOW = 'Copy the Instruments and Samples folders onto the M8\'s microSD card (or the M8 app\'s folder in Files), over the folders already there.\r\nIn the Instrument view, LOAD, pick a .m8i from /Instruments/M8_GM. The instrument is silent without its sample, which must be in /Samples/M8_GM.\r\n';
async function one(x) {
  const files = G.packFiles(await getTemplate(), x, await getFile(x.file));
  save(`${x.starts ? G.kitName(x) : G.programName(x)} (m8_GM).zip`, writeZip([...files, { name: 'README.txt', data: text(HOW) }, await licence()]));
}
async function whole(gm) {
  const btn = $('#all'), jobs = [...gm.programs, ...gm.kits], out = [];
  btn.disabled = true;
  try {
    const template = await getTemplate();
    let done = 0;
    for (let i = 0; i < jobs.length; i += 4) {
      await Promise.all(jobs.slice(i, i + 4).map(async (x) => { out.push(...G.packFiles(template, x, await getFile(x.file))); done++; }));
      say('#pack-status', `Making the instruments: ${done} of ${jobs.length}`);
    }
    out.sort((a, b) => (a.name < b.name ? -1 : 1));
    out.push(await licence(), { name: 'README.txt', data: text(`m8_GM ${G.PACK_VERSION}: General MIDI instruments and drum kits for the Dirtywave M8 (firmware 6.2 or later).\r\nExperimental: not yet tried on an M8.\r\n\r\n${HOW}\r\nDrum kits are one sample in 47 slices: ${m8Note(1)} is the bass drum, and each note after it is the next General MIDI drum.\r\n${G.DRUM_NAMES.map((n, i) => `  ${m8Note(i)}  ${n}`).join('\r\n')}\r\n\r\nThe samples are from GeneralUser GS by S. Christian Collins (see its licence). Part of RosettaGM: https://guinanno1.github.io/RosettaGM/\r\n`) });
    const zip = writeZip(out), name = `M8_GM ${G.PACK_VERSION}.zip`;
    save(name, zip);
    say('#pack-status', `Saved ${name}: ${jobs.length} instruments, ${mb(zip.size)} MB.`);
  } catch (e) { say('#pack-status', `Couldn't make the pack: ${e.message}`, true); }
  btn.disabled = false;
}

const row = (kind, n, name) => `<li><button type="button" class="playbtn" data-play="${kind}${n}" aria-label="Play ${esc(name)}">${PLAY_ICON}</button><span class="n">${num(n)}</span>${esc(name)}<button type="button" class="linkbtn" data-get="${kind}${n}" aria-label="Download ${esc(name)} as a .m8i">.m8i</button></li>`;
$('#slices').innerHTML = G.DRUM_NAMES.map((n, i) => `<li><span class="n">${m8Note(i)}</span>${esc(n)}</li>`).join('');
try {
  const gm = await getSounds(), find = (id) => (id[0] === 'p' ? gm.programs[id.slice(1) - 1] : gm.kits.find((k) => k.gs + 1 === +id.slice(1)));
  $('#instruments').innerHTML = G.FAMILIES.map((f, i) => `<section><h3>${esc(f)}</h3><ul>${gm.programs.slice(i * 8, i * 8 + 8).map((p) => row('p', p.program, p.name)).join('')}</ul></section>`).join('');
  const kits = (l) => `<section><ul>${l.map((k) => row('k', k.gs + 1, k.name)).join('')}</ul></section>`;
  $('#kits').innerHTML = kits(gm.kits.slice(0, 4)) + kits(gm.kits.slice(4));
  $('#all').addEventListener('click', () => whole(gm));
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-play],[data-get]');
    if (!b) return;
    if (b.dataset.play) buttons.play(b, () => phrase(find(b.dataset.play)));
    else one(find(b.dataset.get)).catch((err) => say('#pack-status', `Couldn't make it: ${err.message}`, true));
  });
} catch (e) { say('#pack-status', `The sounds could not be listed: ${e.message}`, true); }
