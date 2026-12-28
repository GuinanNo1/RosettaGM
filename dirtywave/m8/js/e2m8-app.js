// SPDX-License-Identifier: MPL-2.0
// EP2m8 page: a Teenage Engineering EP project (.ppak) to a Dirtywave M8 song, or an M8 song to an EP project. The file says which way it goes.
// The conversions are in e2m8-core.js and m82e-core.js (tests/e2m8_check.mjs), the player, song map and M8 download in m8-page.js.
import { setupMode } from '../../../novation/circuit/js/mode.js';
import { templateFromData } from '../../../teenage-engineering/ep/js/rhythm2ep.js';
import { PAD_LABEL, PAD_ORDER } from '../../../teenage-engineering/ep/js/epproject.js';
import { MODELS } from '../../../teenage-engineering/ep/js/epmodels.js';
import * as S from '../../../akai/mpc/js/mpc-sounds.js?v=20261226f';
import * as E from './e2m8-core.js?v=20261228e';
import * as M from './m82e-core.js?v=20261228e';
import { filesOf } from './t2m8-core.js?v=20261228e';
import { timeline } from './m8-song.js?v=20261228e';
import { $, esc, some, mb, say, PLAY_ICON, getSounds, getFile, Player, Buttons, playList, drawMap, follower, counts, download, title, breathe, M8_LOST, M8_LOST_SETS } from './m8-page.js?v=20261228e';

$('#version').textContent = `v${E.VERSION}`;
setupMode('e2m8');
// muted: pads of an EP project ("group:pad"), or tracks of an M8 song. full has every pad or track, out leaves the muted ones out.
const state = { files: [], items: [], src: null, toM8: true, gm: null, muted: new Set(), picks: {}, groups: null, full: null, out: null };
let template = null;
const ready = Promise.all([getSounds(), fetch('../../../teenage-engineering/ep/data/ep40-template.json').then((r) => { if (!r.ok) throw new Error('the empty EP project could not be loaded; reload the page.'); return r.json(); })]).then(([gm, t]) => { state.gm = gm; template = templateFromData(t); });
ready.catch((e) => say('#load-status', e.message, true));
const player = new Player(), buttons = new Buttons(player), stopAll = () => buttons.off();
const hex = (n) => n.toString(16).toUpperCase().padStart(2, '0'), GROUP = 'ABCD', bpm = (n) => Math.round(n * 100) / 100;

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
    const bytes = one && await one.arrayBuffer();
    state.files = one ? await filesOf(bytes, name) : await filesOf(list);
    if (one && state.files.some((f) => /(^|\/)projects\/P\d\d\.tar$/i.test(f.path))) state.items = [{ ep: bytes, name: name.replace(/\.(ppak|pak|zip)$/i, '') }];
    else state.items = M.songsIn(state.files).map((path) => ({ path, name: path.split('/').pop().replace(/\.m8s$/i, '') }));
    if (!state.items.length) throw new Error('it isn\'t an EP project (.ppak), and there is no M8 song (.m8s) in it.');
    $('#which').innerHTML = state.items.map((x, i) => `<option value="${i}">${esc(x.name)}</option>`).join('');
    $('#which').closest('label').hidden = state.items.length < 2;
    await open(0);
    zone.dispatchEvent(new CustomEvent('loaded', { detail: name }));   // js/loadstep.js
  } catch (e) { failed(name, e); }
}
function failed(name, e) {
  state.src = null; stopAll();
  say('#load-status', `Couldn't read ${name}: ${e.message}`, true);
  document.querySelectorAll('.after-load').forEach((x) => { x.hidden = true; });
}
async function open(i) {
  const item = state.items[i], toM8 = !!item.ep, src = toM8 ? await E.readEp(item.ep, item.name) : await M.readM8(state.files, item.path);
  Object.assign(state, { src, toM8, muted: new Set(), picks: {}, groups: null, row: toM8 ? 0 : src.blocks[0] });
  document.querySelectorAll('[data-way]').forEach((e) => { e.hidden = (e.dataset.way === 'm8') !== toM8; });
  document.querySelectorAll('.after-load').forEach((e) => { e.hidden = false; });
  $('#name').maxLength = toM8 ? 12 : 60;
  $('#name').value = tidy(src.name);
  if (toM8) say('#load-status', `EP project "${src.name}": ${some(new Set(src.order).size, 'scene')}, ${some(src.pads.length, 'pad')}, ${bpm(src.proj.tempo)} BPM. It becomes an M8 song.`);
  else {
    $('#row').innerHTML = src.blocks.map((r) => `<option value="${r}">row ${hex(r)}</option>`).join('');
    $('#row').closest('label').hidden = src.blocks.length < 2;
    say('#load-status', `M8 song "${src.name}", ${bpm(src.song.tempo)} BPM. It becomes an EP project.`);
  }
  await update();
}
$('#which').addEventListener('change', (ev) => { const i = +ev.target.value; stopAll(); open(i).catch((e) => failed(state.items[i].name, e)); });
$('#row').addEventListener('change', (ev) => { Object.assign(state, { row: +ev.target.value, picks: {}, groups: null, muted: new Set() }); update(); });
$('#effects').addEventListener('change', () => update());
const tidy = (s) => (state.toM8 ? title(s) : s.replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'M8 song');
$('#name').addEventListener('change', () => { $('#name').value = tidy($('#name').value); });

// ---------- step 2: an EP project's pads, or an M8 song's tracks and instruments ----------
const playCell = (k, what) => `<button class="playbtn" type="button" data-part="${k}" aria-label="Play ${what}" title="Play this alone">${PLAY_ICON}</button>`;
const gmOptions = (opt) => `<optgroup label="Instruments">${state.gm.programs.map((p) => opt(String(p.program), S.programName(p))).join('')}</optgroup><optgroup label="Drum kits">${state.gm.kits.map((k) => opt(`k${k.gs + 1}`, S.kitName(k))).join('')}</optgroup>`;
const option = (now) => (k, label) => `<option value="${k}"${k === now ? ' selected' : ''}>${esc(label)}</option>`;
function renderPads() {
  const { src, full, out } = state;
  $('#pads th:last-child').classList.toggle('adv', src.pads.every((x) => x.wav));
  $('#pads tbody').innerHTML = src.pads.filter((x) => full.count.get(x.key)).map((x) => {
    const on = !state.muted.has(x.key), label = E.padLabel(x), opt = option(state.picks[x.key] ?? E.defaultPick(x)), at = out?.tracksOf.get(x.key) ?? [];
    return `<tr${on ? '' : ' class="off"'}><td><input type="checkbox" data-on="${x.key}"${on ? ' checked' : ''} aria-label="Convert pad ${label}"></td><td>${label}</td><td>${playCell(x.key, `pad ${label}`)}<span class="t2-names">${esc(x.name)}</span>${x.wav ? '' : '<span class="m8-note">Not in the backup</span>'}</td><td>${on ? at.map((t) => t + 1).join(', ') : ''}</td><td class="c-num">${full.count.get(x.key)}</td><td${x.wav ? ' class="adv"' : ''}><select data-pick="${x.key}" aria-label="Sound for pad ${label}">${x.wav ? opt('own', 'Its own sample') : ''}${opt('off', 'Leave it out')}${gmOptions(opt)}</select></td></tr>`;
  }).join('');
}
function whoPlays() {
  const by = Array.from({ length: 8 }, () => []);
  for (const [i, u] of state.uses) { const x = state.src.song.instruments[i]; u.tracks.forEach((t) => by[t].push(x.name || M.KIND[x.type])); }
  return by;
}
function renderTracks() {
  const who = whoPlays();
  $('#tracks tbody').innerHTML = who.map((names, t) => {
    const n = state.full.arr.tracks[t].notes, on = !state.muted.has(t), some1 = names.length > 0;
    return `<tr${on && some1 ? '' : ' class="off"'}><td><input type="checkbox" data-on="${t}"${on ? ' checked' : ''}${some1 ? '' : ' disabled'} aria-label="Convert track ${t + 1}"></td><td>Track ${t + 1}</td><td>${some1 ? `${playCell(t, `track ${t + 1}`)}<span class="t2-names">${esc(names.slice(0, 5).join(', '))}${names.length > 5 ? ` and ${names.length - 5} more` : ''}</span>` : '<span class="m8-note">No notes</span>'}</td><td>${some1 ? `<select data-group="${t}" aria-label="EP group for track ${t + 1}">${[...GROUP].map((g, i) => `<option value="${i}"${state.groups[t] === i ? ' selected' : ''}>${g}</option>`).join('')}</select>` : ''}</td><td class="c-num">${n || ''}</td></tr>`;
  }).join('');
}
const defaultPick = (i) => { const x = state.src.song.instruments[i]; return M.isSynth(x.type) ? M.guessFor(x, state.uses.get(i)) : x.type === 2 && state.src.samples.get(i) ? 'own' : 'off'; };
function renderInstruments() {
  const { src } = state, own = (i) => src.song.instruments[i].type === 2 && src.samples.get(i);
  $('#instruments tbody').innerHTML = [...state.uses].map(([i, u]) => {
    const x = src.song.instruments[i], opt = option(state.picks[i] ?? defaultPick(i));
    return `<tr${own(i) ? ' class="adv"' : ''}><td>${hex(i)}</td><td>${esc(x.name || '(no name)')}<span class="m8-note">${M.KIND[x.type]}${x.type === 2 && !own(i) ? ', sample missing' : ''}</span></td><td><select data-pick="${i}" aria-label="Sound for instrument ${hex(i)}">${own(i) ? opt('own', 'Its own sample') : ''}${opt('off', 'Leave it out')}${gmOptions(opt)}</select></td><td class="c-num">${u.notes}</td></tr>`;
  }).join('');
  $('#ins-box').classList.toggle('adv', [...state.uses.keys()].every(own));          // all samples: nothing to pick unless you want to
}
$('#step-tracks').addEventListener('change', (ev) => {
  const { on, pick, group } = ev.target.dataset;
  if (pick !== undefined) { state.picks[pick] = ev.target.value; update(); }
  if (group !== undefined) { state.groups[group] = +ev.target.value; stopAll(); if (state.full) remake(); }
  if (on === undefined) return;
  const k = state.toM8 ? on : +on;
  if (ev.target.checked) state.muted.delete(k); else state.muted.add(k);
  ev.target.closest('tr').classList.toggle('off', !ev.target.checked);
  if (!state.full) return;
  $('#build').disabled = true;
  if (state.toM8) stopAll(); else player.hush();
  clearTimeout(later);
  later = setTimeout(remake, 300);
});
// A pad or a track alone. Pads share M8 tracks, so a pad alone is converted by itself.
$('#step-tracks').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-part]'), { full } = state;
  if (!b || !full) return;
  const k = b.dataset.part, make = async () => {
    if (!state.toM8) return listOf(full).filter((x) => x.track === +k);
    await breathe();
    return listOf(full.alone[k] ??= await convert(new Set(state.src.pads.map((x) => x.key).filter((x) => x !== k))));
  };
  // It starts at the pad's or track's first note.
  buttons.play(b, async () => { const l = await make(), from = l[0]?.at ?? 0; return l.map((x) => ({ ...x, at: x.at - from })); });
});

// ---------- the conversion ----------
let turn = 0, later = 0;
function convert(muted) {
  const o = { muted, effects: $('#effects').checked, name: $('#name').value, row: state.row, sounds: state.picks, gm: state.gm, get: getFile, groups: state.groups };
  return state.toM8 ? E.convert(state.src, o) : M.convert(state.src, o);
}
async function update() {
  stopAll();
  clearTimeout(later);
  const mine = ++turn;
  if (!state.src) return;
  state.out = state.full = null;
  $('#play').disabled = $('#build').disabled = true;
  say('#song-note', ''); say('#build-status', ''); say('#play-status', 'Working out the sounds…');
  $('#warnings').innerHTML = $('#made').innerHTML = '';
  try {
    if (!state.toM8) { state.uses = M.usesOf(state.src, state.row); state.groups ??= M.defaultGroups(whoPlays().map((l) => l.length > 0)); renderInstruments(); }
    await breathe();
    const full = await convert(new Set());
    if (mine !== turn) return;
    state.full = Object.assign(full, { alone: {} });
    showLost(full.lost);
    say('#play-status', '');
    await remake();
  } catch (e) { if (mine === turn) say('#play-status', `Couldn't convert it: ${e.message}`, true); }
}
/** What gets saved: the full song, or made again without the muted pads or tracks. */
async function remake() {
  const mine = turn, now = ++remake.n, { toM8 } = state;
  $('#build').disabled = true;
  try {
    // An EP group picked for a track changes where its pads go, not what is heard.
    const made = state.muted.size || !toM8 ? await convert(state.muted) : state.full, { arr } = made, any = arr.cells.some((c) => c.size), warn = [...made.warnings];
    if (mine !== turn || now !== remake.n) return;
    state.out = made;
    if (toM8) renderPads(); else renderTracks();
    drawIt(toM8 ? arr : state.full.arr);
    if (!any) warn.push(state.full.arr.cells.some((c) => c.size) ? `Every ${toM8 ? 'pad' : 'track'} is off, so there is nothing to save.` : 'There are no notes to convert.');
    if (toM8 && arr.stats.simplified) warn.push(`The song needs more than 128 instruments, so ${some(arr.stats.simplified, 'rarely used sound')} ${arr.stats.simplified === 1 ? 'is' : 'are'} simplified.`);
    if (toM8 && arr.stats.detail > 1) warn.push('The song needs more instruments than fit, so some sounds share one sample across more notes than they should. Leaving out a pad can help.');
    $('#warnings').innerHTML = warn.map((w) => `<li>${esc(w)}</li>`).join('');
    say('#song-note', !any ? '' : toM8 ? counts(arr) : `${some(made.pads.length, 'pad')}, ${some(made.scenes, 'scene')}, ${bpm(arr.tempo)} BPM.`);
    $('#made').innerHTML = '';
    if (!toM8 && any) showPads(made);
    $('#build').disabled = !any;
    $('#play').disabled = !any;
  } catch (e) { if (mine === turn && now === remake.n) say('#song-note', `Couldn't make the song: ${e.message}`, true); }
}
remake.n = 0;
let drawn = null;
function drawIt(arr) {
  if (drawn === arr) return;
  drawn = arr;
  const bars = arr.blocks.every((b) => b % 16 === 0), who = state.toM8 ? null : whoPlays();
  drawMap(arr, state.toM8 ? arr.names : arr.tracks.map((t, i) => who[i][0] ?? t.name), (b) => String(bars ? b / 16 + 1 : b + 1), bars ? 'Bar' : 'Step');
}
/** Where an M8 song's sounds are on the EP: a list for each group, in the pads' order. */
function showPads(made) {
  const by = [...GROUP].map(() => []);
  made.pads.forEach((p, i) => by[made.groups[i]].push(p.name));
  $('#made').innerHTML = by.map((l, g) => (l.length ? `<dt>Group ${GROUP[g]}</dt><dd>${l.map((n, i) => `<b>${GROUP[g]}${i < 10 ? '' : ' '}${PAD_LABEL[PAD_ORDER[i]]}</b> ${esc(n)}`).join(', ')}</dd>` : '')).join('');
}

// ---------- what this file loses ----------
const LOST = {
  faders: (n) => `${some(n, 'recorded fader move')}`, empty: (n) => `${some(n, 'note')} on pads without a sound`, effect: (n) => `The master effect (${n}): the M8 has reverb and delay, and this isn't one of them`,
  fine: (n) => `${some(n, 'fine-tuning command')} (FIN)`, ...M8_LOST,
};
const EP_SETS = { stretched: 'time-stretched samples are written out at the song\'s tempo. How the EP stores them is a guess, so check their speed', attack: 'their attack time' };
function showLost(lost) {
  const l = Object.entries(lost).filter(([k, v]) => LOST[k] && v).map(([k, v]) => LOST[k](v));
  for (const [k, what] of Object.entries(state.toM8 ? EP_SETS : M8_LOST_SETS)) if (lost[k]?.size) { const n = [...lost[k]].sort((a, b) => (a < b ? -1 : 1)); l.push(`${state.toM8 ? 'Pad' : 'Instrument'}${n.length > 1 ? 's' : ''} ${n.slice(0, 8).map((x) => (state.toM8 ? x : hex(x))).join(', ')}${n.length > 8 ? ` and ${n.length - 8} more` : ''}: ${what}`); }
  if (lost.nearFilters?.size) l.push('Filters come across roughly: the M8\'s cutoff scale hasn\'t been measured');
  $('#lost').innerHTML = l.map((x) => `<li>${esc(x)}.</li>`).join('');
  $('#lost-box').hidden = !l.length;
}

// ---------- the preview ----------
const listOf = (made) => (made.list ??= playList(made.arr)), fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function playFrom(block) {
  const made = state.toM8 ? state.out : state.full, { arr } = made, { times } = timeline(arr), end = times[arr.played ?? arr.steps] ?? times.at(-1), show = follower(arr);
  buttons.play($('#play'), async () => { await breathe(); return listOf(made); }, { from: times[arr.blocks[block]], end: end + 0.5, skip: (x) => !state.toM8 && state.muted.has(x.track), force: true, onTime: (t) => { show(t); $('#time').textContent = `${fmt(Math.min(t, end))} / ${fmt(end)}`; } });
}
$('#play').addEventListener('click', () => { if (buttons.lit === $('#play')) stopAll(); else if (state.out) playFrom(0); });
$('#map').addEventListener('click', (ev) => { const b = ev.target.closest('[data-at]'); if (b && state.out) playFrom(+b.dataset.at); });

// ---------- step 4 ----------
const usesGm = () => (state.toM8 ? state.src.pads.filter((x) => state.out.tracksOf.has(x.key)).map((x) => state.picks[x.key] ?? E.defaultPick(x)) : [...state.uses.keys()].map((i) => state.picks[i] ?? defaultPick(i))).some((p) => p !== 'own' && p !== 'off');
$('#model').addEventListener('change', () => { const m = MODELS[$('#model').value]; $('#model-note').hidden = m.tested; $('#model-memory').textContent = m.note; });
async function saveEp() {
  const name = $('#name').value, slot = Math.max(1, Math.min(999, Math.round(+$('#slot').value) || 900)), { blob, report } = await M.writeEp(state.out, template, { name, model: $('#model').value, firstSlot: slot }), file = `${name} ${report.model}.ppak`;
  // Not m8-page's save(): it says "zip", and some browsers would then name the file .ppak.zip.
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([blob], { type: 'application/octet-stream' })), download: file });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 20000);
  const l = $('#warnings'), said = new Set([...l.children].map((x) => x.textContent));
  for (const w of report.warnings) if (!said.has(w)) l.insertAdjacentHTML('beforeend', `<li>${esc(w)}</li>`);
  const over = report.warnings.find((w) => /MB and the/.test(w));
  return `Saved ${file}: ${some(report.pads.length, 'pad')}, ${some(report.scenes, 'scene')}, ${mb(report.sampleBytes)} MB of samples in sound slots ${report.slots.join(' to ')}.${over ? ` ${over}` : ''}`;
}
$('#build').addEventListener('click', async () => {
  const btn = $('#build');
  btn.disabled = true;
  say('#build-status', 'Making the song…');
  try {
    await breathe();
    say('#build-status', state.toM8 ? await download(state.out.arr, { title: $('#name').value, tool: 'EP2m8', version: E.VERSION, about: [`From the EP project "${state.src.name}".`, ...(usesGm() ? ['General MIDI sounds: from GeneralUser GS by S. Christian Collins (licence beside this file).'] : [])], licence: usesGm() }) : await saveEp());
  } catch (e) { say('#build-status', `Couldn't make the song: ${e.message}`, true); }
  btn.disabled = false;
});
