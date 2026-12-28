// SPDX-License-Identifier: MPL-2.0
// Shared by the M8 pages: the browser player (a song's eight tracks, one note at a time on each, as the M8 plays them), the song map
// and the download. The conversions are in m2m8-core.js, c2m8-core.js, mv2m8-core.js and m8-song.js. The buttons, the player's clock
// and the sound files come from the MPC pages' mpc-page.js.
import { writeZip } from '../../../novation/circuit/js/vendor/zip.js';
import { $, esc, some, mb, save, LICENCE, PLAY_ICON } from '../../../akai/mpc/js/mpc-page.js?v=20261226f';
import { readTemplate, writeWav, m8Name } from './m8-format.js?v=20261228e';
import { audioOf, timeline, gainOfMix, finish, bundleFiles, headOf } from './m8-song.js?v=20261228e';

export { $, esc, some, say, mb, save, LICENCE, PLAY_ICON, getSounds, getFile, Player, Buttons } from '../../../akai/mpc/js/mpc-page.js?v=20261226f';
const V = '20261228d';
let template = null;
export function getTemplate() {
  template ??= fetch(`../data/m8-template.json?v=${V}`).then((r) => { if (!r.ok) throw new Error('the empty M8 song could not be loaded; reload the page.'); return r.json(); }).then(readTemplate);
  template.catch(() => { template = null; });
  return template;
}
/** Lets the page draw before heavy work. */
export const breathe = () => new Promise((r) => { setTimeout(r, 30); });

// ---------- the preview: an arrangement as the list mpc-page's Player takes ----------
const samples = new WeakMap(), parts = new WeakMap();
export function sampleOf(s) {
  if (!samples.has(s)) {
    const a = audioOf(s);
    let top = 1;
    for (const c of a.ch) for (const v of c) top = Math.max(top, Math.abs(v));          // several notes in one sample can pass full scale
    samples.set(s, { sample: { wav: writeWav({ ch: top > 1 ? a.ch.map((c) => c.map((v) => v / top)) : a.ch, rate: a.rate }), rate: a.rate, loop: a.loop }, top, seconds: a.ch[0].length / a.rate, looped: !!a.loop });
  }
  return samples.get(s);
}
function partOf(s, track) {
  if (!parts.has(s)) parts.set(s, new Map());
  const by = parts.get(s);
  if (!by.has(track)) by.set(track, { id: `t${track}`, kind: 'keys', mono: true, pan: s.pan, zones: [{ lo: 0, hi: 127, root: 60, release: s.held ? s.release : 0.004, sample: sampleOf(s).sample }] });
  return by.get(track);
}
/** The notes to play, in seconds. Each has its M8 track. */
export function playList(arr) {
  const level = gainOfMix(arr) * 0.7;
  return timeline(arr).list.map(({ at, dur, track, x, step }) => {
    const s = sampleOf(x.sound), own = s.looped ? 60 : s.seconds * 2 ** (-x.semis / 12);
    return { at, dur: Math.min(dur, own), track, step, note: 60 + x.semis, velocity: 127 * Math.sqrt(x.amp * level * s.top), part: partOf(x.sound, track) };
  });
}

// ---------- the song map: a column for each song row, a row for each of the M8's tracks ----------
export function drawMap(arr, names, label, unit = 'Bar') {
  const box = $('#map'), on = arr.cells.map((c) => c.size > 0);
  box.hidden = !on.some(Boolean);
  if (box.hidden) return;
  const cols = arr.blocks.map((b, i) => [b, arr.blocks[i + 1] ?? arr.steps]);
  let h = `<span class="lab">${unit}</span>${cols.map(([b], i) => `<span class="top" data-at="${i}">${esc(label(b, i))}</span>`).join('')}`;
  arr.cells.forEach((cells, t) => {
    if (!on[t]) return;
    const all = [...cells.values()].sort((a, b) => a.step - b.step), notes = all.map((c) => (c.x.sound.kind === 'chord' ? c.x.sound.root : c.x.sound.at) + c.x.semis), lo = Math.min(...notes), hi = Math.max(lo + 1, ...notes);
    h += `<span class="lab" title="${esc(names[t])}">${t + 1} ${esc(names[t])}</span>`;
    cols.forEach(([from, to], i) => {
      let d = '';
      all.forEach((c, k) => {
        if (c.step < from || c.step >= to) return;
        const next = all[k + 1]?.step ?? Infinity, end = Math.min(next, to, c.len === undefined ? c.step + 0.8 : c.step + (c.tick + c.len) / 6);
        d += `M${c.step - from} ${(19 - ((notes[k] - lo) / (hi - lo)) * 18).toFixed(1)}h${Math.max(0.4, end - c.step - 0.2).toFixed(1)}`;
      });
      h += `<button type="button" tabindex="-1" data-at="${i}" title="Track ${t + 1}, from ${unit.toLowerCase()} ${esc(label(from, i))}"><svg viewBox="0 0 ${to - from} 20" preserveAspectRatio="none" aria-hidden="true"><path class="${all.filter((c) => c.x.sound.keys || c.len !== undefined).length * 2 >= all.length ? 't' : 'd'}" d="${d}"/></svg></button>`;
    });
  });
  box.innerHTML = `<div class="m8-grid" style="--n:${cols.length}">${h}</div>`;
}
/** Lights the column that plays and keeps it in view. */
export function follower(arr) {
  const { times } = timeline(arr), starts = arr.blocks.map((b) => times[b]);
  let now = -1;
  return (t) => {
    const at = starts.findLastIndex((x) => x <= t + 0.01);
    if (at === now || at < 0) return;
    now = at;
    const box = $('#map'), cells = box.querySelectorAll(`[data-at="${at}"]`), lab = box.querySelector('.lab').offsetWidth;
    box.querySelectorAll('.now').forEach((e) => e.classList.remove('now'));
    cells.forEach((e) => e.classList.add('now'));
    const x = cells[0].offsetLeft, w = cells[0].offsetWidth;
    if (x - lab < box.scrollLeft || x + w > box.scrollLeft + box.clientWidth) box.scrollLeft = x - lab;
  };
}
/** "14 of 128 instruments, 8 of them recorded chords". */
export function counts(arr) {
  const used = new Set(arr.cells.flatMap((c) => [...c.values()].map((x) => headOf(x.x.sound)))), chords = [...used].filter((s) => s.kind === 'chord').length, tracks = arr.cells.filter((c) => c.size).length;
  return `${some(tracks, 'track')}, ${used.size} of 128 instruments${chords ? `, ${chords} of them recorded chords or rolls` : ''}, ${some(arr.blocks.length, 'song row')} at ${Math.round(arr.tempo * 100) / 100} BPM.`;
}

// ---------- saving ----------
export async function download(arr, { title, tool, version, about = [], licence = true }) {
  await breathe();
  const done = finish(arr), { folder, files } = bundleFiles(await getTemplate(), done, title), many = done.songs.length > 1;
  const readme = [`${tool} ${version} (RosettaGM): ${folder}`, '', 'Experimental: tried in the M8 Music Tracker app, not yet on an M8.', '', 'An M8 song bundle: a song with its samples. Needs M8 firmware 6.2 or later.',
    'Copy the folder inside Bundles to the Bundles folder of the M8\'s microSD card (or of the M8 app, in Files).', `On the M8: Project view, LOAD, go up to /Bundles/${folder} and pick the song. PLAY in Song view starts it.`,
    ...(many ? ['', `The song is too long for one M8 song file, so it comes in ${done.songs.length} parts. Load and play them in order.`] : []),
    '', 'Instruments:', ...done.instruments.map((x, i) => `  ${i.toString(16).toUpperCase().padStart(2, '0')}  ${x.name}`), '', ...about, 'https://guinanno1.github.io/RosettaGM/', ''].join('\r\n');
  const zip = writeZip([...files, { name: 'README.txt', data: new TextEncoder().encode(readme) }, ...(licence ? [{ name: 'LICENSE-GeneralUser-GS.txt', data: new Uint8Array(await (await fetch(LICENCE)).arrayBuffer()) }] : [])]), file = `${folder} (M8).zip`;
  save(file, zip);
  return `Saved ${file}, ${mb(zip.size)} MB: ${some(done.songs.reduce((n, s) => n + s.phrases.length, 0), 'phrase')}, ${some(done.instruments.length, 'instrument')}.${many ? ` The song needs more than 255 phrases, so it comes as ${done.songs.length} songs to play in order.` : ''}`;
}
export const title = (s) => m8Name(s, 12);

// ---------- what an M8 song uses that the converters from the M8 don't carry (m82t-core.js counts it) ----------
export const M8_LOST = {
  arp: (n) => `${some(n, 'arpeggio')} (ARP)`, repeat: (n) => `${some(n, 'command repeat')} (REP)`, chance: (n) => `${some(n, 'NTH command')}: these notes always play`, song: (n) => `${some(n, 'song jump or transpose command')} (SNG, TSP)`,
  tables: (n) => `${some(n, 'table command')}`, params: (n) => `${some(n, 'command')} that ${n === 1 ? 'changes' : 'change'} an instrument's settings`, mixer: (n) => `${some(n, 'mixer or effect command')}`,
};
export const M8_LOST_SETS = { moving: 'envelopes and LFOs on anything but volume', driven: 'overdrive', tableIns: 'their tables', filters: 'their filter type', stretched: 'time-stretching (they play at their pitch)' };
