// SPDX-License-Identifier: MPL-2.0
// Move2MPC page, laid out as Move2m8's. The conversion is in mv2mpc-core.js and mpc-song.js (tests/ep_move_check.mjs), the player and download in mpc-page.js.
// From the Move to the MPC only. For the other way, let load() tell the two kinds of file apart and give what differs on the page data-way, as EP2m8 does.
import * as S from './mpc-sounds.js?v=20261226f';
import { PPQ } from './mpc-format.js?v=20261226f';
import * as C from './mv2mpc-core.js?v=20270102ep';
import { timeline, usedParts } from './mpc-song.js?v=20270102ep';
import { $, esc, some, say, PLAY_ICON, getSounds, getFile, Player, Buttons, showTarget, download } from './mpc-page.js?v=20270102ep';

$('#version').textContent = `v${C.VERSION}`;
const state = { an: null, gm: null, muted: new Set(), cells: new Set(), sounds: [], full: null, out: null };
const ready = getSounds().then((gm) => { state.gm = gm; });
ready.catch((e) => say('#load-status', e.message, true));
const player = new Player(), buttons = new Buttons(player, () => showTime(0)), stopAll = () => buttons.off();

// ---------- step 1: the Set ----------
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
    const an = C.analyse(await C.readSet(await file.arrayBuffer(), file.name)), clips = an.tracks.reduce((n, t) => n + t.clips.filter(Boolean).length, 0);
    if (!clips) throw new Error('this Set has no clips.');
    // Tracks muted on the Move start muted here.
    Object.assign(state, { an, sounds: an.tracks.map((t) => t.defaultSound), muted: new Set(an.tracks.filter((t) => t.muted).map((t) => t.index)), cells: new Set() });
    $('#name').value = tidyName(an.name);
    say('#load-status', `${some(an.tracks.length, 'track')}, ${some(clips, 'clip')} in ${some(C.scenesOf(an).length, 'scene')}, ${Math.round(an.tempo * 100) / 100} BPM.`);
    document.querySelectorAll('.after-load').forEach((e) => { e.hidden = false; });
    zone.dispatchEvent(new CustomEvent('loaded', { detail: file.name }));   // js/loadstep.js
    await update();
  } catch (e) {
    state.an = null; say('#load-status', `Couldn't read ${file.name}: ${e.message}`, true);
    document.querySelectorAll('.after-load').forEach((x) => { x.hidden = true; });
  }
}

const tidyName = (s) => s.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 32) || 'Move Set';

// ---------- step 2: the tracks ----------
const KIND = { drums: 'Drum kit', sampler: 'Sampler', drift: 'Drift', wavetable: 'Wavetable', audio: 'Audio track', none: 'No instrument' };
const notesOf = (t) => (t.kind === 'audio' ? t.clips.filter((c) => c?.present).length : t.notes);
const soundName = (t) => { const k = state.sounds[t.index]; return k === 'own' ? 'its own samples' : k[0] === 'k' ? S.kitName(S.kitFor(state.gm, +k.slice(1) - 1)) : S.programName(state.gm.programs[k - 1]); };
function renderTracks() {
  $('#tracks tbody').innerHTML = state.an.tracks.map((t, i) => {
    const n = notesOf(t), now = state.sounds[i], on = !state.muted.has(i), opt = (k, label) => `<option value="${k}"${k === now ? ' selected' : ''}>${esc(label)}</option>`;
    const kits = `<optgroup label="Drum kits">${state.gm.kits.map((k) => opt(`k${k.gs + 1}`, S.kitName(k))).join('')}</optgroup>`, prog = `<optgroup label="Instruments">${state.gm.programs.map((p) => opt(String(p.program), S.programName(p))).join('')}</optgroup>`;
    const sound = !n ? '<span class="mpc-note">No notes</span>' : `<select data-sound="${i}" aria-label="Sound for ${esc(t.label)}">${t.own ? opt('own', t.kind === 'drums' ? "The Set's kit samples" : t.kind === 'audio' ? "The Set's audio clips" : "The Set's sample") : ''}${t.kind === 'drums' ? kits + prog : prog + kits}</select>`;
    return `<tr${on && n ? '' : ' class="off"'}><td><input type="checkbox" data-on="${i}"${on ? ' checked' : ''}${n ? '' : ' disabled'} aria-label="Convert ${esc(t.label)}"></td><td>${esc(t.label)}<span class="mpc-note">${KIND[t.kind]}${t.title && t.title !== KIND[t.kind] ? `: ${esc(t.title)}` : ''}${t.muted ? ' (muted on the Move)' : ''}</span></td><td>${n ? `<button class="playbtn" type="button" data-part="${i}" aria-label="Play ${esc(t.label)}" title="Play this track alone">${PLAY_ICON}</button>` : ''}${sound}</td><td class="c-num">${n || ''}</td></tr>`;
  }).join('');
}
$('#tracks').addEventListener('change', (ev) => {
  const { on, sound } = ev.target.dataset;
  if (on) { flip(state.muted, +on, !ev.target.checked); mutesChanged(); }
  if (sound) { state.sounds[sound] = ev.target.value; update(); }
});
$('#tracks').addEventListener('click', (ev) => { const b = ev.target.closest('[data-part]'); if (b) solo(b, +b.dataset.part); });
$('#name').addEventListener('change', () => { $('#name').value = tidyName($('#name').value); for (const x of [state.full, state.out]) if (x) x.song.name = $('#name').value; if (state.out) target(); });
document.querySelectorAll('input[name=target]').forEach((e) => e.addEventListener('change', () => { if (state.out) target(); }));

// ---------- the conversion ----------
// state.full has every track and plays the preview; state.out leaves out what is muted, and is what gets saved.
let turn = 0, later = 0;
const convert = (muted, cellMutes) => C.convert(state.an, { sounds: state.sounds, muted, cellMutes, gm: state.gm, get: getFile, name: $('#name').value });
async function update() {
  stopAll();
  clearTimeout(later);
  const mine = ++turn;
  if (!state.an) return;
  state.out = state.full = null;
  $('#play').disabled = $('#build').disabled = true;
  say('#song-note', '');
  try {
    renderTracks();
    drawGrid();
    say('#play-status', 'Working out the sounds…');
    await new Promise((r) => { setTimeout(r, 20); });                    // lets the page show that
    const full = await convert(new Set(), new Set());
    if (mine !== turn) return;
    const tl = timeline(full.song);
    Object.assign(state, { full, tl, starts: tl.starts.map((x) => x.at), end: tl.end });
    say('#play-status', '');
    showTime(0);
    $('#play').disabled = !usedParts(full.song).length;
    await remake();
  } catch (e) { if (mine === turn) say('#play-status', `Couldn't convert this Set: ${e.message}`, true); }
}
/** The project to save: the full one, or built again without the muted parts. */
async function remake() {
  const mine = turn, now = ++remake.n;
  try {
    const made = state.muted.size || state.cells.size ? await convert(state.muted, state.cells) : state.full;
    if (mine !== turn || now !== remake.n) return;
    state.out = made;
    const { song } = made, any = usedParts(song).length > 0, warn = [...state.full.warnings];
    if (!any) warn.push(usedParts(state.full.song).length ? 'Everything is muted, so there is nothing to save.' : 'There are no notes to convert.');
    $('#warnings').innerHTML = warn.map((w) => `<li>${esc(w)}</li>`).join('');
    say('#song-note', any ? `${some(song.sequences.length, 'sequence')} at ${song.tempo} BPM.` : '');
    if (any) target(); else { say('#target-note', ''); $('#target-warn').innerHTML = ''; }
  } catch (e) { if (mine === turn) say('#build-status', `Couldn't make the project: ${e.message}`, true); }
}
remake.n = 0;
function target() { $('#build').disabled = !showTarget(state.out.song).ok; }

// ---------- step 3: the scene grid: a column per scene with clips, a row per track ----------
function flip(set, key, on = !set.has(key)) { if (on) set.add(key); else set.delete(key); }
function drawGrid() {
  const { an } = state;
  const sig = an.timeSig ?? { num: 4, den: 4 }, perBar = (PPQ * 4 * sig.num) / sig.den;
  let tick = 0;
  const label = (t, i) => `<div class="row-label" data-row="${i}"><button type="button" class="dot" style="--c:var(--ct${i + 1})" data-off="${i}"></button><span class="nm">${esc(t.label)}</span><span class="snd" title="${esc(t.title)}">${esc(t.title)}</span><button type="button" class="solo" data-solo="${i}"${notesOf(t) ? '' : ' disabled'} title="Play this track alone" aria-label="Play ${esc(t.label)} alone">S</button></div>`;
  const cols = C.scenesOf(an).map(({ scene, length }, col) => {
    const bar = Math.floor(tick / perBar) + 1, cells = an.tracks.map((t, i) => { const c = t.clips[scene], n = c && (t.kind === 'audio' ? +!!c.present : c.notes.length); return c ? `<button type="button" class="cell" data-cell="${col}|${i}" data-what="${esc(t.label)}, clip ${scene + 1}, ${some(n, 'note')}" data-notes="${n}" style="--c:var(--ct${i + 1})">${scene + 1}</button>` : `<span class="cell empty" title="${esc(t.label)} has no clip in scene ${scene + 1}"></span>`; });
    tick += length;
    return `<div class="col scene" data-col="${col}"><button type="button" class="hd go" data-from="${col}" title="Scene ${scene + 1}: play from here" aria-label="Play from scene ${scene + 1}">${scene + 1}</button><div class="hd">${bar}</div>${cells.join('')}</div>`;
  });
  $('#grid').innerHTML = `<div class="labels"><div class="row-label head">Scene</div><div class="row-label head">Bar</div>${an.tracks.map(label).join('')}</div>${cols.join('')}`;
  paint();
}
/** Shows the mutes on the grid and in step 2, without drawing either again. */
function paint() {
  document.querySelectorAll('#grid [data-off]').forEach((b) => {
    const off = state.muted.has(+b.dataset.off), say1 = `${off ? 'Unmute' : 'Mute'} ${b.parentElement.querySelector('.nm').textContent} everywhere`;
    b.classList.toggle('off', off); b.title = `${say1} (preview and project)`; b.setAttribute('aria-label', say1);
  });
  document.querySelectorAll('#grid [data-cell]').forEach((b) => {
    const [, t] = b.dataset.cell.split('|'), row = state.muted.has(+t), muted = row || state.cells.has(b.dataset.cell);
    b.classList.toggle('muted', muted); b.classList.toggle('quiet', !muted && b.dataset.notes === '0');
    b.setAttribute('aria-pressed', String(!muted)); b.setAttribute('aria-label', `${b.dataset.what}${muted ? ', muted' : ''}`);
    b.title = `${b.dataset.what} (${row ? 'the whole track is muted' : muted ? 'muted: click to unmute' : 'click to mute here'})`;
  });
  document.querySelectorAll('#tracks [data-on]').forEach((e) => { if (e.disabled) return; e.checked = !state.muted.has(+e.dataset.on); e.closest('tr').classList.toggle('off', !e.checked); });
}
/** A mute is heard at once; the project to save is built again once the clicking stops. */
function mutesChanged() {
  paint();
  player.hush();
  if (!state.full) return;                          // still converting: update() picks the mutes up
  $('#build').disabled = true;
  remake.n++;
  clearTimeout(later);
  later = setTimeout(remake, 400);
}
$('#grid').addEventListener('click', (ev) => {
  const at = (k) => ev.target.closest(`[data-${k}]`)?.dataset[k], cell = at('cell'), off = at('off'), alone = at('solo'), from = at('from');
  if (off) { flip(state.muted, +off); mutesChanged(); }
  else if (cell) { if (!state.muted.has(+cell.split('|')[1])) { flip(state.cells, cell); mutesChanged(); } }
  else if (alone) solo(ev.target.closest('[data-solo]'), +alone);
  else if (from && state.full) playFrom(state.starts[from]);
});

// ---------- the preview ----------
const colAt = (t) => state.starts.findLastIndex((x) => x <= t + 0.01);
const cellOff = (x) => state.cells.has(`${x.play}|${x.part.track}`);
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
let nowCol = -1;
function showTime(t, col = -1) {
  const end = state.end ?? 0;
  $('#time').textContent = `${fmt(Math.min(t, end))} / ${fmt(end)}`;
  $('#bar span').style.width = `${end ? Math.min(100, (t / end) * 100) : 0}%`;
  if (col === nowCol) return;
  nowCol = col;
  document.querySelectorAll('#grid .col').forEach((c) => c.classList.toggle('now', +c.dataset.col === col));
  const c = $('#grid .col.now'), box = $('.gridwrap');
  if (!c) return;
  const a = c.getBoundingClientRect(), b = box.getBoundingClientRect(), left = $('#grid .labels').getBoundingClientRect().right;
  if (a.left < left || a.right > b.right) box.scrollLeft += a.left - Math.max(left, b.left) - 8;
}
const follow = (t) => showTime(t, colAt(t));
const playFrom = (from) => buttons.play($('#play'), async () => state.tl.list, { from, end: state.end + 0.5, onTime: follow, skip: (x) => state.muted.has(x.part.track) || cellOff(x), force: true });
function solo(b, track) {
  if (!state.full) return;
  const all = state.tl.list.filter((x) => x.part.track === track), first = all.find((x) => !cellOff(x));
  if (first) buttons.play(b, async () => all, { from: first.at, onTime: follow, skip: cellOff });
}
$('#play').addEventListener('click', () => { if (buttons.lit === $('#play')) stopAll(); else if (state.full) playFrom(0); });
$('#bar').addEventListener('click', (ev) => { const b = $('#bar').getBoundingClientRect(); if (state.full && !$('#play').disabled) playFrom(((ev.clientX - b.left) / b.width) * state.end); });

// ---------- step 4 ----------
$('#build').addEventListener('click', async () => {
  const btn = $('#build');
  btn.disabled = true;
  say('#build-status', 'Making the project…');
  try {
    const { song } = state.out, off = state.an.tracks.filter((t) => notesOf(t) && state.muted.has(t.index)).map((t) => t.label);
    say('#build-status', await download(song, showTarget(song), { tool: 'Move2MPC', version: C.VERSION, tested: TESTED, about: [`From the Move Set "${state.an.name}".`, `Sounds: ${state.an.tracks.filter((t) => notesOf(t) && !state.muted.has(t.index)).map((t) => `${t.label} plays ${soundName(t)}`).join('; ')}.`, ...(off.length || state.cells.size ? [`Muted on the page: ${[...off, ...(state.cells.size ? [some(state.cells.size, 'clip')] : [])].join(', ')}.`] : []), 'General MIDI sounds, where used: from GeneralUser GS by S. Christian Collins (licence beside this file).'] }));
  } catch (e) { say('#build-status', `Couldn't make the project: ${e.message}`, true); }
  btn.disabled = false;
});
const TESTED = 'Experimental: new, not yet tried in MPC 3 Beats or on an MPC.';
