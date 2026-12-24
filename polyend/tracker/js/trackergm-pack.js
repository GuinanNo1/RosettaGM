// SPDX-License-Identifier: MPL-2.0
// TrackerGM page: lists the sounds, plays them as the Tracker would and makes the .pti files in the browser (tgm.js).
import * as G from './tgm.js?v=20261224a';
import { getFile, toVoice, playPhrase } from './tgm-play.js?v=20261224a';
import { writeZip } from '../../../novation/circuit/js/vendor/zip.js';

const V = '20261224a';
const FAMILIES = ['Piano', 'Chromatic Percussion', 'Organ', 'Guitar', 'Bass', 'Strings', 'Ensemble', 'Brass',
  'Reed', 'Pipe', 'Synth Lead', 'Synth Pad', 'Synth Effects', 'Ethnic', 'Percussive', 'Sound Effects'];
const PLAY_ICON = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 1l9 5-9 5z"/></svg>';
const STOP_ICON = '<svg viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="2" width="8" height="8"/></svg>';
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const num = (n) => String(n).padStart(3, '0');
$('#version').textContent = `v${G.PACK_VERSION}`;

function save(name, bytes) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' })), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 20000);
}

let playing = null, halt = null;
function stop() {
  halt?.(); halt = null;
  if (playing) { playing.classList.remove('on'); playing.innerHTML = PLAY_ICON; }
  playing = null;
}
const HATS = [0, 1, 2, 3, 4, 5, 6, 7], BEAT = 0.25;
const GROOVE = [...HATS.map((i) => ({ at: i * BEAT, gm: i === 7 ? 46 : 42 })), ...[0, 3, 4].map((i) => ({ at: i * BEAT, gm: 36 })), ...[2, 6].map((i) => ({ at: i * BEAT, gm: 38 })), { at: 8 * BEAT, gm: 49 }, { at: 8 * BEAT, gm: 36 }];
async function play(btn, sound) {
  const again = playing === btn;
  stop();
  if (again) return;
  playing = btn; btn.classList.add('on'); btn.innerHTML = STOP_ICON;
  try {
    const bytes = await getFile(sound.file);
    if (playing !== btn) return;
    if (sound.starts) {
      const cut = G.cutKit(sound, G.readKit(bytes));
      halt = playPhrase(toVoice({ ...cut, ins: G.kitInstrument(sound, cut) }), GROOVE, sound.gain, stop);
    } else {
      const z = G.homeZone(sound), cut = G.cutZone(G.readEpgm(bytes), z.i), low = z.root;
      const notes = sound.program > 112 ? [{ at: 0, dur: 2, note: low }] : [0, 4, 7, 12].map((n, i) => ({ at: i * 0.3, dur: i === 3 ? 1.4 : 0.28, note: low + n - 5 }));
      halt = playPhrase(toVoice({ ...cut, ins: G.zoneInstrument(sound, z, cut) }), notes, z.gain, stop);
    }
  } catch (e) { stop(); btn.title = e.message; }
}

const row = (kind, n, name) => `<li><button type="button" class="playbtn" data-play="${kind}${n}" aria-label="Play ${esc(name)}">${PLAY_ICON}</button><span class="n">${num(n)}</span>${esc(name)}<button type="button" class="linkbtn" data-get="${kind}${n}" aria-label="Download ${esc(name)} as a .pti">.pti</button></li>`;

async function whole(tgm, every) {
  const status = $('#pack-status'), btns = document.querySelectorAll('[data-pack]');
  btns.forEach((b) => { b.disabled = true; });
  try {
    const out = [], dir = `TrackerGM ${G.PACK_VERSION}${every ? ' all ranges' : ''}`, jobs = [...tgm.programs, ...tgm.kits];
    const add = (path, bytes) => out.push({ name: `${dir}/${path}`, data: bytes });
    let done = 0;
    const one = async (x) => {
      const bytes = await getFile(x.file);
      if (x.starts) add(`Drum Kits/${G.kitName(x)}.pti`, G.kitPti(x, G.readKit(bytes)));
      else {
        const wav = G.readEpgm(bytes), fam = `${num(Math.floor((x.program - 1) / 8) * 8 + 1)}-${num(Math.floor((x.program - 1) / 8) * 8 + 8)} ${FAMILIES[Math.floor((x.program - 1) / 8)]}`;
        for (const z of every ? G.zonesOf(x) : [G.homeZone(x)]) { const name = every && x.zones.length > 1 ? G.zoneName(x, z) : G.programName(x); add(`${fam}/${name}.pti`, G.programPti(x, wav, z, name)); }
      }
      status.textContent = `Making the instruments: ${++done} of ${jobs.length}`;
    };
    for (let i = 0; i < jobs.length; i += 4) await Promise.all(jobs.slice(i, i + 4).map(one));
    out.sort((a, b) => (a.name < b.name ? -1 : 1));
    add('LICENSE-GeneralUser-GS.txt', new Uint8Array(await (await fetch(`../../../teenage-engineering/ep/pack/EP_GM/LICENSE-GeneralUser-GS.txt`)).arrayBuffer()));
    add('README.txt', new TextEncoder().encode(`TrackerGM ${G.PACK_VERSION}: General MIDI instruments for Polyend Tracker, Tracker+ and Tracker Mini.\r\nExperimental: made from the Tracker Community Edition's public source, not yet tried on a Tracker.\r\n\r\nCopy this folder to the Tracker's SD card (for example into Samples) and load the .pti files from the Tracker's file browser.\r\nDrum kits are Beat Slice instruments: C2 plays the bass drum (GM 35), then one drum per semitone in General MIDI order.\r\n\r\nThe samples are from GeneralUser GS by S. Christian Collins (see its licence). Part of RosettaGM: https://guinanno1.github.io/RosettaGM/\r\n`));
    const zip = writeZip(out);
    save(`${dir}.zip`, zip);
    status.textContent = `Saved ${dir}.zip: ${out.length - 2} instruments, ${Math.round(zip.size / 1048576)} MB.`;
  } catch (e) { status.textContent = `Couldn't make the pack: ${e.message}`; }
  btns.forEach((b) => { b.disabled = false; });
}

try {
  const tgm = await fetch(`../data/trackergm.json?v=${V}`).then((r) => { if (!r.ok) throw new Error('reload the page.'); return r.json(); });
  $('#instruments').innerHTML = FAMILIES.map((f, k) => `<section><h3>${f}</h3><ul>${tgm.programs.slice(k * 8, k * 8 + 8).map((p) => row('p', p.program, p.name)).join('')}</ul></section>`).join('');
  $('#kits').innerHTML = `<section><ul>${tgm.kits.slice(0, 4).map((k) => row('k', k.gs + 1, k.name)).join('')}</ul></section><section><ul>${tgm.kits.slice(4).map((k) => row('k', k.gs + 1, k.name)).join('')}</ul></section>`;
  const find = (id) => (id[0] === 'p' ? tgm.programs[id.slice(1) - 1] : tgm.kits.find((k) => k.gs + 1 === +id.slice(1)));
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-play],[data-get],[data-pack]');
    if (!b) return;
    if (b.dataset.pack) { whole(tgm, b.dataset.pack === 'all'); return; }
    if (b.dataset.play) { play(b, find(b.dataset.play)); return; }
    const x = find(b.dataset.get), bytes = await getFile(x.file);
    if (x.starts) save(`${G.kitName(x)}.pti`, G.kitPti(x, G.readKit(bytes))); else save(`${G.programName(x)}.pti`, G.programPti(x, G.readEpgm(bytes)));
  });
} catch (e) { $('#pack-status').textContent = `The sounds could not be listed: ${e.message}`; }
