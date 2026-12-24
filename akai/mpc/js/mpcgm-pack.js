// SPDX-License-Identifier: MPL-2.0
// MPC_GM page: lists the sounds, plays them as the MPC should and makes the .xpm programs in the browser (mpc-sounds.js).
import * as S from './mpc-sounds.js?v=20261225a';
import { zoneFor } from './mpc-song.js?v=20261225a';
import { noteForPad, padForNote } from './mpc-format.js?v=20261225a';
import { $, esc, mb, say, save, PLAY_ICON, LICENCE, getSounds, getTemplate, getFile, Player, Buttons } from './mpc-page.js?v=20261225a';
import { writeZip } from '../../../novation/circuit/js/vendor/zip.js';

const num = (n) => String(n).padStart(3, '0'), text = (s) => new TextEncoder().encode(s);
$('#version').textContent = `v${S.PACK_VERSION}`;
const licence = async () => ({ name: 'LICENSE-GeneralUser-GS.txt', data: new Uint8Array(await (await fetch(LICENCE)).arrayBuffer()) });

// ---------- listening ----------
const buttons = new Buttons(new Player());
const GROOVE = [...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => [i, i === 7 ? 46 : 42]), [0, 36], [3, 36], [4, 36], [2, 38], [6, 38], [8, 49], [8, 36]];
const phrase = async (x) => {
  const wav = await getFile(x.file), gain = -S.REF_GAIN - 6;                        // as loud as the recording, with some room
  if (x.starts) {
    const part = { id: 'kit', kind: 'drum', pads: S.kitPads(x, wav), gain };
    return GROOVE.map(([i, n]) => ({ at: i * 0.25, dur: 0.2, part, note: noteForPad(padForNote(n)), velocity: 110 })).sort((a, b) => a.at - b.at);
  }
  const part = { id: 'keys', kind: 'keys', zones: S.programZones(x, wav), gain }, home = zoneFor(part.zones, x.program >= 33 && x.program <= 40 ? 40 : 60).root;
  return x.program > 112 ? [{ at: 0, dur: 2, part, note: home, velocity: 110 }] : [0, 4, 7, 12].map((n, i) => ({ at: i * 0.3, dur: i === 3 ? 1.4 : 0.28, part, note: home + n - 5, velocity: 110 }));
};

// ---------- downloads ----------
const nameOf = (x) => (x.starts ? S.kitName(x) : S.programName(x));
async function one(x) {
  const zip = writeZip([...await S.packFiles(await getTemplate('mpc3'), x, await getFile(x.file)), await licence()]);
  save(`${nameOf(x)} (MPC_GM).zip`, zip);
}
async function whole(gm) {
  const btn = $('#all'), dir = `MPC_GM ${S.PACK_VERSION}`, jobs = [...gm.programs, ...gm.kits], out = [];
  btn.disabled = true;
  try {
    const template = await getTemplate('mpc3');
    let done = 0;
    const make = async (x) => {
      out.push(...await S.packFiles(template, x, await getFile(x.file), `${dir}/${x.starts ? 'Drum Kits' : S.familyFolder(x.program)}`));
      say('#pack-status', `Making the programs: ${++done} of ${jobs.length}`);
    };
    for (let i = 0; i < jobs.length; i += 4) await Promise.all(jobs.slice(i, i + 4).map(make));
    out.sort((a, b) => (a.name < b.name ? -1 : 1));
    const l = await licence();
    out.push({ name: `${dir}/${l.name}`, data: l.data }, { name: `${dir}/README.txt`, data: text(`MPC_GM ${S.PACK_VERSION}: General MIDI instruments and drum kits for Akai MPC (MPC 3.10 or later).\r\nExperimental: not yet tried on an MPC.\r\n\r\nCopy this folder to the MPC's drive or SD card, or to your computer for the MPC software, and load a .xpm from the browser.\r\nKeep each .xpm beside its _[ProgramData] folder, which holds its samples.\r\n\r\nThe samples are from GeneralUser GS by S. Christian Collins (see its licence). Part of RosettaGM: https://guinanno1.github.io/RosettaGM/\r\n`) });
    const zip = writeZip(out);
    save(`${dir}.zip`, zip);
    say('#pack-status', `Saved ${dir}.zip: ${jobs.length} programs, ${mb(zip.size)} MB.`);
  } catch (e) { say('#pack-status', `Couldn't make the pack: ${e.message}`, true); }
  btn.disabled = false;
}

const row = (kind, n, name) => `<li><button type="button" class="playbtn" data-play="${kind}${n}" aria-label="Play ${esc(name)}">${PLAY_ICON}</button><span class="n">${num(n)}</span>${esc(name)}<button type="button" class="linkbtn" data-get="${kind}${n}" aria-label="Download ${esc(name)} as a .xpm">.xpm</button></li>`;
try {
  const gm = await getSounds(), kits = (list) => `<section><ul>${list.map((k) => row('k', k.gs + 1, k.name)).join('')}</ul></section>`;
  $('#instruments').innerHTML = S.FAMILIES.map((f, k) => `<section><h3>${f}</h3><ul>${gm.programs.slice(k * 8, k * 8 + 8).map((p) => row('p', p.program, p.name)).join('')}</ul></section>`).join('');
  $('#kits').innerHTML = kits(gm.kits.slice(0, 4)) + kits(gm.kits.slice(4));
  const find = (id) => (id[0] === 'p' ? gm.programs[id.slice(1) - 1] : gm.kits.find((k) => k.gs + 1 === +id.slice(1)));
  $('#all').addEventListener('click', () => whole(gm));
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-play],[data-get]');
    if (!b) return;
    if (b.dataset.play) buttons.play(b, () => phrase(find(b.dataset.play)));
    else one(find(b.dataset.get)).catch((err) => say('#pack-status', `Couldn't make it: ${err.message}`, true));
  });
} catch (e) { say('#pack-status', `The sounds could not be listed: ${e.message}`, true); }
