// SPDX-License-Identifier: MPL-2.0
// Tracker2m8 page: a Polyend Tracker project to a Dirtywave M8 song, or an M8 song to a Tracker project. The file says which way it goes.
// The conversions are in t2m8-core.js and m82t-core.js (tests/t2m8_check.mjs), the player, song map and M8 download in m8-page.js.
import { setupMode } from '../../../novation/circuit/js/mode.js';
import { writeZip } from '../../../novation/circuit/js/vendor/zip.js';
import * as S from '../../../akai/mpc/js/mpc-sounds.js?v=20261226f';
import * as C from './t2m8-core.js?v=20261228d';
import * as M from './m82t-core.js?v=20261228d';
import { timeline } from './m8-song.js?v=20261228d';
import { $, esc, some, mb, say, save, LICENCE, PLAY_ICON, getSounds, getFile, Player, Buttons, playList, drawMap, follower, counts, download, title, breathe } from './m8-page.js?v=20261228d';

$('#version').textContent = `v${C.VERSION}`;
setupMode('t2m8');
const state = { files: [], items: [], src: null, toM8: true, gm: null, muted: new Set(), picks: {}, full: null, out: null };
const ready = getSounds().then((gm) => { state.gm = gm; });
ready.catch((e) => say('#load-status', e.message, true));
const player = new Player(), buttons = new Buttons(player), stopAll = () => buttons.off();
const hex = (n) => n.toString(16).toUpperCase().padStart(2, '0');

// ---------- step 1: the file ----------
const zone = $('#zone');
$('#file').addEventListener('change', (ev) => { const f = ev.target.files[0]; if (f) load([f]); });
$('#folder').addEventListener('change', (ev) => { const l = [...ev.target.files]; ev.target.value = ''; if (l.length) load(l); });
zone.addEventListener('files', (ev) => { if (ev.detail.length) load(ev.detail); });       // dropped anywhere on the page (js/loadstep.js)
async function load(list) {
  stopAll();
  const one = list.length === 1 ? list[0] : null, name = one ? one.name : `${(list[0].webkitRelativePath || 'the folder').split('/')[0]}`;
  say('#load-status', `Reading ${name}…`);
  try {
    await ready;
    state.files = one ? await C.filesOf(await one.arrayBuffer(), name) : await C.filesOf(list);
    const last = (p, by) => p.replace(by, '').split('/').pop();
    state.items = [...C.projectsIn(state.files).map((path) => ({ path, tracker: true, label: `${last(path, /\/$/) || name.replace(/\.zip$/i, '')} (Tracker project)` })), ...M.songsIn(state.files).map((path) => ({ path, tracker: false, label: `${last(path, /\.m8s$/i)} (M8 song)` }))];
    if (!state.items.length) throw new Error('there is no Tracker project (a folder with project.mt, patterns and instruments) and no M8 song (.m8s) in it.');
    $('#which').innerHTML = state.items.map((x, i) => `<option value="${i}">${esc(x.label)}</option>`).join('');
    $('#which').closest('label').hidden = state.items.length < 2;
    zone.dispatchEvent(new CustomEvent('loaded', { detail: name }));   // js/loadstep.js
    await open(0);
  } catch (e) { failed(name, e); }
}
function failed(name, e) {
  state.src = null; stopAll();
  say('#load-status', `Couldn't read ${name}: ${e.message}`, true);
  document.querySelectorAll('.after-load').forEach((x) => { x.hidden = true; });
}
async function open(i) {
  const { path, tracker } = state.items[i];
  const src = tracker ? await C.readTracker(state.files, path) : await M.readM8(state.files, path);
  Object.assign(state, { src, toM8: tracker, muted: new Set(), picks: {}, row: tracker ? 0 : src.blocks[0] });
  document.querySelectorAll('[data-way]').forEach((e) => { e.hidden = (e.dataset.way === 'm8') !== tracker; });
  document.querySelectorAll('.after-load').forEach((e) => { e.hidden = false; });
  $('#name').value = tracker ? title(src.name) : trackerName(src.name);
  $('#name').maxLength = tracker ? 12 : 28;
  if (tracker) say('#load-status', `Tracker project "${src.name}": ${some(src.project.playlist.length, 'pattern')} in the song, ${some(src.instruments.size, 'instrument')}, ${Math.round(src.project.tempo * 100) / 100} BPM. It becomes an M8 song.`);
  else {
    $('#row').innerHTML = src.blocks.map((r) => `<option value="${r}">row ${hex(r)}</option>`).join('');
    $('#row').closest('label').hidden = src.blocks.length < 2;
    say('#load-status', `M8 song "${src.name}", ${Math.round(src.song.tempo * 100) / 100} BPM. It becomes a Tracker project.`);
  }
  await update();
}
$('#which').addEventListener('change', (ev) => { const i = +ev.target.value; stopAll(); open(i).catch((e) => failed(state.items[i].label, e)); });
$('#row').addEventListener('change', (ev) => { state.row = +ev.target.value; state.picks = {}; update(); });
$('#effects').addEventListener('change', () => update());
const trackerName = (s) => s.normalize('NFKD').replace(/[^\x20-\x7e]+/g, '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 28).replace(/[. ]+$/, '') || 'M8 song';
$('#name').addEventListener('change', () => { $('#name').value = state.toM8 ? title($('#name').value) : trackerName($('#name').value); });

// ---------- step 2: the tracks, and an M8 song's instruments ----------
function whoPlays() {
  const by = Array.from({ length: 8 }, () => new Map()), add = (t, id, name) => by[t].set(id, name);
  if (state.toM8) C.playThrough(state.src).tracks.forEach((l, t) => l.forEach((h) => { if (h.ins !== undefined) add(t, h.ins, state.src.instruments.get(h.ins)?.name ?? `instrument ${h.ins + 1} (empty)`); }));
  else for (const [i, u] of state.uses) u.tracks.forEach((t) => add(t, i, state.src.song.instruments[i].name || M.KIND[state.src.song.instruments[i].type]));
  return by.map((m) => [...m.values()]);
}
function renderTracks() {
  const who = whoPlays();
  $('#tracks tbody').innerHTML = who.map((names, t) => {
    const n = state.full?.arr.tracks[t]?.notes ?? 0, on = !state.muted.has(t), some1 = names.length > 0;
    return `<tr${on && some1 ? '' : ' class="off"'}><td><input type="checkbox" data-on="${t}"${on ? ' checked' : ''}${some1 ? '' : ' disabled'} aria-label="Convert track ${t + 1}"></td><td>Track ${t + 1}</td><td>${some1 ? `<button class="playbtn" type="button" data-part="${t}" aria-label="Play track ${t + 1}" title="Play this track alone">${PLAY_ICON}</button><span class="t2-names">${esc(names.slice(0, 5).join(', '))}${names.length > 5 ? ` and ${names.length - 5} more` : ''}</span>` : '<span class="m8-note">No notes</span>'}</td><td class="c-num">${n || ''}</td></tr>`;
  }).join('');
}
const defaultPick = (i) => { const x = state.src.song.instruments[i]; return M.isSynth(x.type) ? M.guessFor(x, state.uses.get(i)) : x.type === 2 && state.src.samples.get(i) ? 'own' : 'off'; };
function renderInstruments() {
  const { gm, src } = state;
  $('#instruments tbody').innerHTML = [...state.uses].map(([i, u]) => {
    const x = src.song.instruments[i], own = x.type === 2 && src.samples.get(i), now = state.picks[i] ?? defaultPick(i), opt = (k, label) => `<option value="${k}"${k === now ? ' selected' : ''}>${esc(label)}</option>`;
    return `<tr${own ? ' class="adv"' : ''}><td>${hex(i)}</td><td>${esc(x.name || '(no name)')}<span class="m8-note">${M.KIND[x.type]}${x.type === 2 && !own ? ', sample missing' : ''}</span></td><td><select data-pick="${i}" aria-label="Sound for instrument ${hex(i)}">${own ? opt('own', 'Its own sample') : ''}${opt('off', 'Leave it out')}<optgroup label="Instruments">${gm.programs.map((p) => opt(String(p.program), S.programName(p))).join('')}</optgroup><optgroup label="Drum kits">${gm.kits.map((k) => opt(`k${k.gs + 1}`, S.kitName(k))).join('')}</optgroup></select></td><td class="c-num">${u.notes}</td></tr>`;
  }).join('');
  const all = [...state.uses.keys()], own = all.filter((i) => src.song.instruments[i].type === 2 && src.samples.get(i)).length;
  $('#ins-box').classList.toggle('adv', own === all.length);          // all samples: nothing to pick unless you want to
}
$('#tracks').addEventListener('change', (ev) => {
  const { on } = ev.target.dataset;
  if (on === undefined) return;
  if (ev.target.checked) state.muted.delete(+on); else state.muted.add(+on);
  ev.target.closest('tr').classList.toggle('off', !ev.target.checked);
  player.hush();
  if (!state.full) return;
  $('#build').disabled = true;
  clearTimeout(later);
  later = setTimeout(remake, 300);
});
$('#instruments').addEventListener('change', (ev) => { const { pick } = ev.target.dataset; if (pick !== undefined) { state.picks[pick] = ev.target.value; update(); } });
$('#tracks').addEventListener('click', (ev) => { const b = ev.target.closest('[data-part]'); if (b && state.full) { const t = +b.dataset.part, l = list().filter((x) => x.track === t); if (l.length) buttons.play(b, () => l, { from: l[0].at }); } });

// ---------- the conversion ----------
// state.full has every track and plays the preview; state.out leaves out what is muted, and is what gets saved.
let turn = 0, later = 0;
const opts = (muted) => ({ muted, effects: $('#effects').checked, name: $('#name').value, row: state.row, sounds: state.picks, gm: state.gm, get: getFile });
const convert = async (muted) => (state.toM8 ? C.convert(state.src, opts(muted)) : M.convert(state.src, opts(muted)));
const barsOnly = (arr) => arr.blocks.every((b) => b % 16 === 0);
async function update() {
  stopAll();
  clearTimeout(later);
  const mine = ++turn;
  if (!state.src) return;
  state.out = state.full = null;
  $('#play').disabled = $('#build').disabled = true;
  say('#song-note', ''); say('#build-status', ''); say('#play-status', 'Working out the sounds…');
  $('#warnings').innerHTML = '';
  try {
    if (!state.toM8) { state.uses = M.usesOf(state.src, state.row); renderInstruments(); }
    await breathe();
    const full = await convert(new Set());
    if (mine !== turn) return;
    state.full = full;
    renderTracks();
    const { arr } = full, bars = barsOnly(arr), who = whoPlays(), names = arr.tracks.map((t, i) => (state.toM8 ? t.name : who[i][0] ?? t.name));
    drawMap(arr, names, (b) => String(bars ? b / 16 + 1 : b + 1), bars ? 'Bar' : 'Step');
    full.follow = null;
    showLost(full.lost);
    say('#play-status', '');
    $('#play').disabled = !arr.cells.some((c) => c.size);
    await remake();
  } catch (e) { if (mine === turn) say('#play-status', `Couldn't convert it: ${e.message}`, true); }
}
/** What gets saved: the full song, or made again without the muted tracks. */
async function remake() {
  const mine = turn, now = ++remake.n;
  $('#build').disabled = true;
  try {
    const made = state.muted.size ? await convert(state.muted) : state.full, { arr } = made, any = arr.cells.some((c) => c.size), warn = [...state.full.warnings];
    if (any && !state.toM8) { await breathe(); made.project = M.writeTracker(arr, { name: $('#name').value, model: $('#model').value }); }
    if (mine !== turn || now !== remake.n) return;
    state.out = made;
    if (!any) warn.push(state.full.arr.cells.some((c) => c.size) ? 'Every track is off, so there is nothing to save.' : 'There are no notes to convert.');
    if (arr.stats.simplified) warn.push(`The song needs more than ${state.toM8 ? 128 : 48} instruments, so ${some(arr.stats.simplified, 'rarely used sound')} ${arr.stats.simplified === 1 ? 'is' : 'are'} simplified.`);
    if (arr.stats.detail > 1) warn.push('The song needs more instruments than fit, so some sounds share one sample across more notes than they should. Leaving out a track can help.');
    if (made.project) {
      const p = made.project;
      if (!p.fits) warn.push(`The samples need ${mb(p.bytes)} MB and the ${M.MODELS[$('#model').value].name} has ${mb(p.limit)} MB. Leave out a track, or pick the Tracker+ if you have one.`); else if (p.trimmed) warn.push('Samples are cut to the longest note that plays them, to fit the Tracker\'s memory.');
      if (arr.tempos.some((x) => Math.abs(x.bpm / 2 - Math.round(x.bpm / 2)) > 0.01)) warn.push('The Tracker changes tempo in steps of 2 BPM, so a tempo change can be 1 BPM out.');
      if (made.ticksPerStep === 3) warn.push('Many notes fall between the steps, so the project runs at twice the tempo with twice the steps.');
    }
    $('#warnings').innerHTML = warn.map((w) => `<li>${esc(w)}</li>`).join('');
    say('#song-note', !any ? '' : state.toM8 ? counts(arr) : `${some(arr.cells.filter((c) => c.size).length, 'track')}, ${made.project.instruments.length} of 48 instruments, ${some(made.project.patterns, 'pattern')}, ${mb(made.project.bytes)} MB of samples, ${Math.round(arr.tempo * 100) / 100} BPM.`);
    $('#build').disabled = !any || (made.project && !made.project.fits);
  } catch (e) { if (mine === turn && now === remake.n) say('#song-note', `Couldn't make the song: ${e.message}`, true); }
}
remake.n = 0;
$('#model').addEventListener('change', () => { if (state.full) remake(); });

// ---------- what this file loses ----------
const LOST = {
  glide: (n) => `${some(n, 'glide')}: notes start at their own pitch`, slide: (n) => `${some(n, 'pitch slide or vibrato', 'pitch slides and vibratos')}`, lfo: (n) => `${some(n, 'LFO effect')}`, drive: (n) => `${some(n, 'overdrive effect')}`,
  env: (n) => `${some(n, 'envelope effect')}`, grain: (n) => `${some(n, 'granular effect')}`, random: (n) => `${some(n, 'random effect')}: these notes always play the same`,
  moves: (n) => `${some(n, 'change', 'changes')} made while a note sounds (volume, filter and so on, on a step without a note)`, midi: (n) => `${some(n, 'MIDI note')}`,
  arp: (n) => `${some(n, 'arpeggio')} (ARP)`, repeat: (n) => `${some(n, 'command repeat')} (REP)`, chance: (n) => `${some(n, 'NTH command')}: these notes always play`, song: (n) => `${some(n, 'song jump or transpose command')} (SNG, TSP)`,
  tables: (n) => `${some(n, 'table command')}`, params: (n) => `${some(n, 'command')} that ${n === 1 ? 'changes' : 'change'} an instrument's settings`, mixer: (n) => `${some(n, 'mixer or effect command')}`,
};
const LOST_SETS = { moving: 'envelopes and LFOs on anything but volume', driven: 'overdrive', gliding: 'glide', grains: 'granular play (the sample plays plainly)', tableIns: 'their tables', filters: 'their filter type', stretched: 'time-stretching (they play at their pitch)', stereo: 'stereo (the Tracker project is in mono)' };
function showLost(lost) {
  const id = (n) => (state.toM8 ? n : hex(n)), l = Object.entries(lost).filter(([k, v]) => LOST[k] && v).map(([k, v]) => LOST[k](v));
  for (const [k, what] of Object.entries(LOST_SETS)) if (lost[k]?.size) { const n = [...lost[k]].sort((a, b) => a - b); l.push(`Instrument${n.length > 1 ? 's' : ''} ${n.slice(0, 8).map(id).join(', ')}${n.length > 8 ? ` and ${n.length - 8} more` : ''}: ${what}`); }
  if (lost.nearFilters?.size) l.push('Filters come across roughly, and the preview leaves them out: the M8\'s cutoff scale hasn\'t been measured');
  $('#lost').innerHTML = l.map((x) => `<li>${esc(x)}.</li>`).join('');
  $('#lost-box').hidden = !l.length;
}

// ---------- the preview ----------
const list = () => (state.full.list ??= playList(state.full.arr)), fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function playFrom(block) {
  const { arr } = state.full, { times } = timeline(arr), end = times[arr.played ?? arr.steps] ?? times.at(-1), show = follower(arr);
  buttons.play($('#play'), async () => { await breathe(); return list(); }, { from: times[arr.blocks[block]], end: end + 0.5, skip: (x) => state.muted.has(x.track), force: true, onTime: (t) => { show(t); $('#time').textContent = `${fmt(Math.min(t, end))} / ${fmt(end)}`; } });
}
$('#play').addEventListener('click', () => { if (buttons.lit === $('#play')) stopAll(); else if (state.full) playFrom(0); });
$('#map').addEventListener('click', (ev) => { const b = ev.target.closest('[data-at]'); if (b && state.full) playFrom(+b.dataset.at); });

// ---------- step 4 ----------
const about = () => (state.toM8 ? `From the Tracker project "${state.src.name}".` : `From the M8 song "${state.src.name}".`);
async function saveTracker() {
  await breathe();
  const name = $('#name').value, { arr } = state.out, p = M.writeTracker(arr, { name, model: $('#model').value }), gm = [...state.uses.keys()].some((i) => !['own', 'off'].includes(state.picks[i] ?? defaultPick(i)));
  const readme = [`Tracker2m8 ${C.VERSION} (RosettaGM), project: ${name}`, '', 'Experimental: not yet tried on a Tracker. Copy the folder inside Projects to the Projects folder on the Tracker\'s SD card,', 'then open it on the Tracker with File > Open Project. Needs the Community Edition firmware (1.1 or later).', '', 'Instruments:', ...p.instruments.map((x) => `  ${String(x.slot).padStart(2)}  ${x.name}`), '', about(),
    ...(gm ? ['General MIDI sounds: from GeneralUser GS by S. Christian Collins (licence beside this file).'] : []), 'https://guinanno1.github.io/RosettaGM/', ''].join('\r\n');
  const zip = writeZip([...p.files, { name: 'README.txt', data: new TextEncoder().encode(readme) }, ...(gm ? [{ name: 'LICENSE-GeneralUser-GS.txt', data: new Uint8Array(await (await fetch(LICENCE)).arrayBuffer()) }] : [])]), file = `${name} (Tracker).zip`;
  save(file, zip);
  return `Saved ${file}, ${mb(zip.size)} MB: ${some(p.patterns, 'pattern')}, ${some(p.instruments.length, 'instrument')}.`;
}
$('#build').addEventListener('click', async () => {
  const btn = $('#build');
  btn.disabled = true;
  say('#build-status', 'Making the song…');
  try { say('#build-status', state.toM8 ? await download(state.out.arr, { title: $('#name').value, tool: 'Tracker2m8', version: C.VERSION, about: [about()], licence: false }) : await saveTracker()); } catch (e) { say('#build-status', `Couldn't make the song: ${e.message}`, true); }
  btn.disabled = false;
});
