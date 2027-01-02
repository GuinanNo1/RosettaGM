// SPDX-License-Identifier: MPL-2.0
// EP2MPC page. The conversion is in e2mpc-core.js and mpc-song.js (tests/ep_move_check.mjs), the player, song map and download in mpc-page.js.
// From the EP to the MPC only. For the other way, let load() tell the two kinds of file apart and give what differs on the page data-way, as EP2m8 does.
import { setupMode } from '../../../novation/circuit/js/mode.js';
import * as S from './mpc-sounds.js?v=20261226f';
import { padForNote, padName } from './mpc-format.js?v=20261226f';
import * as E from './e2mpc-core.js?v=20270102ep';
import { timeline, usedParts } from './mpc-song.js?v=20270102ep';
import { $, esc, some, say, PLAY_ICON, getSounds, getFile, Player, Buttons, drawMap, follower, showTarget, download } from './mpc-page.js?v=20270102ep';

$('#version').textContent = `v${E.VERSION}`;
setupMode('ep2mpc');
// full has every pad and plays a pad alone; out leaves the muted pads out, plays the preview and is what gets saved.
const state = { src: null, gm: null, muted: new Set(), picks: {}, full: null, out: null };
const ready = getSounds().then((gm) => { state.gm = gm; });
ready.catch((e) => say('#load-status', e.message, true));
const buttons = new Buttons(new Player(), () => showTime(0)), stopAll = () => buttons.off();

// ---------- step 1: the project ----------
const zone = $('#drop'), input = $('#file');
['dragover', 'dragenter'].forEach((e) => zone.addEventListener(e, (ev) => { ev.preventDefault(); zone.classList.add('over'); }));
['dragleave', 'drop'].forEach((e) => zone.addEventListener(e, () => zone.classList.remove('over')));
zone.addEventListener('drop', (ev) => { ev.preventDefault(); if (ev.dataTransfer.files[0]) load(ev.dataTransfer.files[0]); });
input.addEventListener('change', () => { if (input.files[0]) load(input.files[0]); input.value = ''; });
async function load(file) {
  stopAll();
  say('#load-status', `Reading ${file.name}…`); say('#build-status', '');
  try {
    await ready;
    const src = await E.readEp(await file.arrayBuffer(), file.name.replace(/\.(ppak|zip)$/i, ''));
    Object.assign(state, { src, muted: new Set(), picks: {}, full: null, out: null });
    $('#name').value = tidyName(src.name);
    say('#load-status', `${some(new Set(src.order).size, 'scene')}, ${some(src.pads.length, 'pad')} with notes, ${Math.round(src.proj.tempo * 100) / 100} BPM.`);
    document.querySelectorAll('.after-load').forEach((e) => { e.hidden = false; });
    zone.dispatchEvent(new CustomEvent('loaded', { detail: file.name }));   // js/loadstep.js
    await update();
  } catch (e) {
    state.src = null; say('#load-status', `Couldn't read ${file.name}: ${e.message}`, true);
    document.querySelectorAll('.after-load').forEach((x) => { x.hidden = true; });
  }
}
const tidyName = (s) => s.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 32) || 'EP project';

// ---------- step 2: the pads ----------
const gmOptions = (opt) => `<optgroup label="Instruments">${state.gm.programs.map((p) => opt(String(p.program), S.programName(p))).join('')}</optgroup><optgroup label="Drum kits">${state.gm.kits.map((k) => opt(`k${k.gs + 1}`, S.kitName(k))).join('')}</optgroup>`;
/** "Group A, pad A05", "Group A, pads B01 to B09", or "its own track". */
function placeOf(key) {
  const at = state.out?.where.get(key);
  if (!at) return '';
  if (!at.pads) return 'Its own track';
  const pads = at.pads.map(padName), part = state.out.song.parts.find((p) => p.id === at.track);
  return `${part.name}, ${pads.length > 1 ? `pads ${pads[0]} to ${pads.at(-1)}` : `pad ${pads[0]}`}`;
}
function renderPads() {
  const { src, full } = state, asks = src.pads.some((x) => !x.wav && full.count.get(x.key));
  $('#pads th:last-child').classList.toggle('adv', !asks);
  $('#pads tbody').innerHTML = src.pads.filter((x) => full.count.get(x.key)).map((x) => {
    const on = !state.muted.has(x.key), label = E.padLabel(x), now = state.picks[x.key] ?? E.defaultPick(x), opt = (k, text) => `<option value="${k}"${k === now ? ' selected' : ''}>${esc(text)}</option>`;
    return `<tr${on ? '' : ' class="off"'}><td><input type="checkbox" data-on="${x.key}"${on ? ' checked' : ''} aria-label="Convert pad ${label}"></td><td>${label}</td><td><button class="playbtn" type="button" data-part="${x.key}" aria-label="Play pad ${label}" title="Play this pad alone">${PLAY_ICON}</button>${esc(x.name)}${x.wav ? '' : '<span class="mpc-note">Not in the backup</span>'}</td><td data-place="${x.key}">${placeOf(x.key)}</td><td class="c-num">${full.count.get(x.key).toLocaleString('en')}</td><td${asks ? '' : ' class="adv"'}><select data-pick="${x.key}" aria-label="Sound for pad ${label}">${x.wav ? opt('own', 'Its own sample') : ''}${opt('off', 'Leave it out')}${gmOptions(opt)}</select></td></tr>`;
  }).join('');
}
let later = 0;
$('#pads').addEventListener('change', (ev) => {
  const { on, pick } = ev.target.dataset;
  if (pick) { state.picks[pick] = ev.target.value; update(); }
  if (!on) return;
  if (ev.target.checked) state.muted.delete(on); else state.muted.add(on);
  ev.target.closest('tr').classList.toggle('off', !ev.target.checked);
  if (!state.full) return;
  stopAll();
  $('#build').disabled = $('#play').disabled = true;
  remake.n++;
  clearTimeout(later);
  later = setTimeout(remake, 300);
});
/** A pad's notes alone, from its first one. */
function alone(key) {
  const { song, where } = state.full, at = where.get(key);
  if (!at) return [];
  const l = timeline(song).list.filter((x) => x.part.id === at.track && (!at.pads || at.pads.includes(padForNote(x.note)))), from = l[0]?.at ?? 0;
  return l.map((x) => ({ ...x, at: x.at - from }));
}
$('#pads').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-part]');
  if (b && state.full) buttons.play(b, async () => alone(b.dataset.part));
});
$('#layout').addEventListener('change', () => update());
$('#name').addEventListener('change', () => { $('#name').value = tidyName($('#name').value); if (state.out) { state.out.song.name = $('#name').value; target(); } });
document.querySelectorAll('input[name=target]').forEach((e) => e.addEventListener('change', () => { if (state.out) target(); }));

// ---------- the conversion ----------
let turn = 0;
const convert = (muted) => E.convert(state.src, { muted, sounds: state.picks, layout: $('#layout').value, name: $('#name').value, gm: state.gm, get: getFile });
async function update() {
  stopAll();
  clearTimeout(later);
  const mine = ++turn;
  if (!state.src) return;
  state.full = state.out = null;
  $('#play').disabled = $('#build').disabled = true;
  say('#play-status', 'Working out the sounds…');
  try {
    await new Promise((r) => { setTimeout(r, 20); });                    // lets the page show that
    const full = await convert(new Set());
    if (mine !== turn) return;
    state.full = full;
    say('#play-status', '');
    showLost(full.lost);
    await remake();
  } catch (e) { if (mine === turn) say('#play-status', `Couldn't convert this project: ${e.message}`, true); }
}
/** The project to save: the full one, or made again without the muted pads. */
async function remake() {
  const mine = turn, now = ++remake.n;
  try {
    const out = state.muted.size ? await convert(state.muted) : state.full, { song } = out, any = usedParts(song).length > 0;
    if (mine !== turn || now !== remake.n) return;
    Object.assign(state, { out, tl: timeline(song) });
    renderPads();
    drawMap(song, (x) => song.sequences[x.sequence].name);
    const warn = [...out.warnings, ...(any ? [] : ['Every pad is off, so there is nothing to save.'])];
    $('#warnings').innerHTML = warn.map((w) => `<li>${esc(w)}</li>`).join('');
    say('#song-note', any ? `${some(song.sequences.length, 'sequence')} at ${song.tempo} BPM.` : '');
    showTime(0);
    $('#play').disabled = !any;
    if (any) target(); else { say('#target-note', ''); $('#target-warn').innerHTML = ''; $('#build').disabled = true; }
  } catch (e) { if (mine === turn) say('#build-status', `Couldn't make the project: ${e.message}`, true); }
}
remake.n = 0;
function target() {
  const f = showTarget(state.out.song);
  if (f.target === 'mpc3' && f.spec.tracks.length > 16 && $('#layout').value === 'tracks') $('#target-warn').insertAdjacentHTML('beforeend', '<li>To fit, pick "on their group\'s track" under Advanced in step 2, which needs fewer tracks.</li>');
  $('#build').disabled = !f.ok;
}
const pads = (set) => [...set].sort().join(', ');
function showLost(lost) {
  const l = [
    lost.effect && `The EP's ${lost.effect}: add one on the MPC if you miss it`,
    lost.faders && `${some(lost.faders, 'recorded fader move')}`,
    lost.empty && `${some(lost.empty, 'note')} on pads without a sound`,
    lost.stretched && `Time-stretched samples (${pads(lost.stretched)}) are written out at the song's tempo. How the EP stores them is a guess, so check their speed`,
    lost.attack && `The attack time of ${pads(lost.attack)}`,
    ...(lost.choke ?? []).map((x) => `${x} cut each other off on the EP; on the MPC only the ones on the group's track do`),
  ].filter(Boolean);
  $('#lost').innerHTML = l.map((x) => `<li>${esc(x)}.</li>`).join('');
  $('#lost-box').hidden = !l.length;
}

// ---------- the preview ----------
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function showTime(t) { const end = state.tl?.end ?? 0; $('#time').textContent = `${fmt(Math.min(t, end))} / ${fmt(end)}`; }
function playFrom(at) { const { tl, out } = state, show = follower(out.song); return buttons.play($('#play'), async () => tl.list, { from: tl.starts[at].at, end: tl.end + 0.5, force: true, onTime: (t) => { show(t); showTime(t); } }); }
$('#play').addEventListener('click', () => { if (buttons.lit === $('#play')) stopAll(); else if (state.out) playFrom(0); });
$('#map').addEventListener('click', (ev) => { const b = ev.target.closest('[data-at]'); if (b && state.out && !$('#play').disabled) playFrom(+b.dataset.at); });

// ---------- step 4 ----------
$('#build').addEventListener('click', async () => {
  const btn = $('#build');
  btn.disabled = true;
  say('#build-status', 'Making the project…');
  try {
    const { song, where } = state.out, off = state.src.pads.filter((x) => state.full.count.get(x.key) && !where.has(x.key)).map(E.padLabel);
    say('#build-status', await download(song, showTarget(song), { tool: 'EP2MPC', version: E.VERSION, tested: TESTED, about: [`From the EP project "${state.src.name}".`, ...(off.length ? [`Left out: pads ${off.join(', ')}.`] : []), 'General MIDI sounds, where used: from GeneralUser GS by S. Christian Collins (licence beside this file).'] }));
  } catch (e) { say('#build-status', `Couldn't make the project: ${e.message}`, true); }
  btn.disabled = false;
});
const TESTED = 'Experimental: new, not yet tried in MPC 3 Beats or on an MPC.';
