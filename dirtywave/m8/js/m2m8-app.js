// SPDX-License-Identifier: MPL-2.0
// MIDI2m8 page. The conversion is in m2m8-core.js and m8-song.js (tests/m8_check.mjs), the player and download in m8-page.js.
import { parseMidi, inMainMeter, meterWarnings, collapsedNote, meterName, barQuarters, noteName } from '../../../novation/circuit/js/midifile.js?v=20261224tr';
import { setupMode } from '../../../novation/circuit/js/mode.js';
import * as S from '../../../akai/mpc/js/mpc-sounds.js?v=20261226f';
import * as M from './m2m8-core.js?v=20261227a';
import { timeline } from './m8-song.js?v=20261227a';
import { $, esc, some, say, PLAY_ICON, getSounds, getFile, Player, Buttons, playList, drawMap, follower, counts, download, title, breathe } from './m8-page.js?v=20261227a';

$('#version').textContent = `v${M.VERSION}`;
setupMode('m2m8');
const state = { midi: null, name: '', gm: null, tracks: {}, twice: {}, programs: {}, levels: {}, c: null, arr: null };
const ready = getSounds().then((gm) => { state.gm = gm; });
ready.catch((e) => say('#load-status', e.message, true));
const buttons = new Buttons(new Player()), stopAll = () => buttons.off(), cache = new Map();
const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
/** The song with the sounds picked in step 2. */
const songNow = () => ({ ...state.midi, sources: state.midi.sources.map((s) => ({ ...s, program: state.programs[s.id] ?? s.program })) });

// ---------- step 1: the file ----------
const zone = $('#drop'), input = $('#file');
['dragover', 'dragenter'].forEach((e) => zone.addEventListener(e, (ev) => { ev.preventDefault(); zone.classList.add('over'); }));
['dragleave', 'drop'].forEach((e) => zone.addEventListener(e, () => zone.classList.remove('over')));
zone.addEventListener('drop', (ev) => { ev.preventDefault(); if (ev.dataTransfer.files[0]) load(ev.dataTransfer.files[0]); });
input.addEventListener('change', () => { if (input.files[0]) load(input.files[0]); });
async function load(file) {
  stopAll();
  say('#load-status', `Reading ${file.name}…`);
  try {
    await ready;
    const midi = inMainMeter(parseMidi(await file.arrayBuffer())), parts = M.withNotes(midi);
    if (!parts.length) throw new Error('this MIDI file has no notes.');
    const name = file.name.replace(/\.(mid|midi|rmi|kar)$/i, '');
    Object.assign(state, { midi, name, programs: {}, levels: Object.fromEntries(parts.map((s) => [s.id, M.defaultLevel(s)])), twice: parts.length > 4 ? M.doubles(midi) : {}, tracks: M.defaultTracks(midi) });
    const bar = midi.ppq * barQuarters(midi.timeSig), first = Math.min(...parts.map((s) => Math.min(...s.notes.map((n) => n.tick))));
    $('#name').value = title(name); $('#tempo').value = Math.round(midi.tempo * 100) / 100; $('#frombar').value = Math.floor((first + midi.ppq / 8) / bar) + 1; $('#count').value = '';
    $('#source').innerHTML = `<dl class="m8-sum"><dt>Tempo</dt><dd>${midi.tempo.toFixed(1)} BPM${midi.tempoChanges ? `, ${some(midi.tempoChanges, 'change')}` : ''}</dd><dt>Length</dt><dd>${some(Math.ceil(midi.lengthTicks / bar), 'bar')} of ${meterName(midi.timeSig)}</dd><dt>Parts</dt><dd>${parts.length}</dd></dl>`;
    say('#load-status', ''); say('#build-status', '');
    renderParts(); update();
    zone.dispatchEvent(new CustomEvent('loaded', { detail: file.name }));   // js/loadstep.js
  } catch (e) { state.midi = null; $('#source').innerHTML = ''; say('#load-status', `Couldn't read ${file.name}: ${e.message}`, true); }
  document.querySelectorAll('.after-load').forEach((e) => { e.hidden = !state.midi; });
}

// ---------- step 2: the parts ----------
const programs = (at) => state.gm.programs.map((p, i) => `<option value="${i}"${i === at ? ' selected' : ''}>${esc(S.programName(p))}</option>`).join('');
const kits = (at) => state.gm.kits.map((k) => `<option value="${k.gs}"${k === at ? ' selected' : ''}>${esc(S.kitName(k))}</option>`).join('');
function renderParts() {
  $('#parts tbody').innerHTML = M.withNotes(state.midi).map((s) => {
    const on = state.tracks[s.id] ?? [], pc = Math.max(0, state.programs[s.id] ?? s.program), other = state.midi.sources.find((x) => x.id === state.twice[s.id]);
    const btns = Array.from({ length: 8 }, (_, t) => `<button type="button" class="role" style="--c:var(${s.isDrum ? '--d' : '--t'})" data-id="${esc(s.id)}" data-t="${t}" aria-pressed="${on.includes(t)}" title="${on.includes(t) ? `On track ${t + 1}; click to take it off` : `Also play it on track ${t + 1}`}">${t + 1}</button>`).join('');
    return `<tr${on.length ? '' : ' class="off"'}><td>${esc(s.name)}${other && !on.length ? `<span class="m8-note">Left out: doubles ${esc(other.name)}</span>` : ''}</td><td class="c-track"><div class="trackbtns" role="group" aria-label="Tracks for ${esc(s.name)}">${btns}</div></td><td>${s.channel + 1}</td>`
      + `<td><button class="playbtn" type="button" data-part="${esc(s.id)}" aria-label="Play ${esc(s.name)}" title="Play this part alone">${PLAY_ICON}</button><select data-sound="${esc(s.id)}" aria-label="Sound for ${esc(s.name)}">${s.isDrum ? kits(S.kitFor(state.gm, pc)) : programs(pc)}</select></td>`
      + `<td class="c-num">${s.notes.length.toLocaleString('en')}</td><td class="c-num" data-lost="${esc(s.id)}"></td><td>${s.isDrum ? '' : `${noteName(s.range[0])}–${noteName(s.range[1])}`}</td><td class="adv"><input type="number" min="0" max="127" value="${state.levels[s.id]}" data-level="${esc(s.id)}" aria-label="Level of ${esc(s.name)}"></td></tr>`;
  }).join('');
}
$('#parts').addEventListener('click', (ev) => {
  const b = ev.target.closest('.role'), p = ev.target.closest('[data-part]');
  if (p) {
    const only = { ...options(), chords: 'never', tracks: { [p.dataset.part]: [0, 1, 2, 3, 4, 5, 6, 7] } };      // the part alone, with all eight tracks for its chords
    buttons.play(p, async () => { const l = playList(await M.build(M.convert(songNow(), state.gm, only), state.gm, getFile, cache)), first = l[0]?.at ?? 0; return l.map((x) => ({ ...x, at: x.at - first })); });
  } else if (b) {
    const { id } = b.dataset, t = +b.dataset.t, on = state.tracks[id] ?? [];
    state.tracks[id] = on.includes(t) ? on.filter((x) => x !== t) : [...on, t].sort((x, y) => x - y);
    renderParts(); update();
    document.querySelector(`#parts .role[data-id="${CSS.escape(id)}"][data-t="${t}"]`)?.focus();
  }
});
$('#parts').addEventListener('change', (ev) => {
  const { sound, level } = ev.target.dataset;
  if (sound) state.programs[sound] = +ev.target.value;
  if (level) state.levels[level] = ev.target.value = Math.max(0, Math.min(127, Math.round(+ev.target.value) || 0));
  update();
});
$('#reset').addEventListener('click', () => { state.tracks = M.defaultTracks(state.midi); renderParts(); update(); });

// ---------- step 3: the song ----------
const whole = (id, or) => Math.max(0, Math.floor(+$(id).value) || or);
const options = () => ({ name: state.name, tracks: state.tracks, chords: $('#chords').value, timing: $('#timing').value, reverb: $('#reverb').checked, fromBar: Math.max(1, whole('#frombar', 1)), bars: whole('#count', 0), tempo: Math.max(30, Math.min(300, +$('#tempo').value || state.midi.tempo)), levels: state.levels });
['tempo', 'frombar', 'count', 'chords', 'timing', 'reverb'].forEach((id) => $(`#${id}`).addEventListener('change', () => update()));
$('#name').addEventListener('change', () => { $('#name').value = title($('#name').value); });
let turn = 0;
async function update() {
  stopAll();
  const mine = ++turn;
  if (!state.midi) return;
  $('#play').disabled = $('#build').disabled = true;
  state.arr = null;
  say('#play-status', 'Loading the sounds…');
  try {
    const c = M.convert(songNow(), state.gm, options()), { stats } = c.r, warn = [], any = stats.placed > 0;
    const arr = any ? await M.build(c, state.gm, getFile, cache) : null;
    if (mine !== turn) return;
    document.querySelectorAll('#parts [data-lost]').forEach((e) => { const n = stats.dropped[e.dataset.lost] ?? 0; e.textContent = state.tracks[e.dataset.lost]?.length ? n || '' : ''; });
    if (!any) warn.push('There are no notes to convert. Give a part a track in step 2, or pick other bars.');
    if (c.baked.size) warn.push(`The chords of ${list(c.r.parts.filter((s) => c.baked.has(s.id)).map((s) => s.name))} are recorded as samples, because an M8 track plays one note at a time.`);
    if (c.lost) warn.push(`${some(c.lost, 'note')} left out, because every track that could play ${c.lost === 1 ? 'it' : 'them'} was busy. The parts table shows where; give a part more tracks, or leave out a part you don't need.`);
    if (arr?.stats.simplified) warn.push(`The song needs more than 128 instruments, so ${some(arr.stats.simplified, 'rarely used chord')} ${arr.stats.simplified === 1 ? 'plays' : 'play'} only the top note.`);
    if (stats.noDrum.size) warn.push(`Drum ${stats.noDrum.size > 1 ? 'notes' : 'note'} ${list([...stats.noDrum].sort((a, b) => a - b))} left out: not in the General MIDI kit.`);
    if (arr?.tempos.length) warn.push(`The tempo changes ${some(arr.tempos.length - 1, 'time')}, written as TPO commands in whole BPM.`);
    if (!c.r.onBars) warn.push(`A bar of ${meterName(state.midi.timeSig)} isn't a whole number of steps, so phrases start and end inside bars. The song still plays right.`);
    warn.push(...meterWarnings(state.midi, 'phrases'));
    const more = collapsedNote(state.midi);
    if (more) warn.push(more);
    $('#warnings').innerHTML = warn.map((w) => `<li>${esc(w)}</li>`).join('');
    say('#play-status', arr ? counts(arr) : '');
    state.c = c; state.arr = arr;
    if (arr) {
      const names = arr.cells.map((_, t) => { const by = new Map(); for (const x of c.r.cells[t].values()) if (!x.off) by.set(x.s, (by.get(x.s) ?? 0) + 1); return [...by].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([s]) => s.name).join(' + '); }), bar = barQuarters(state.midi.timeSig) * 4;
      drawMap(arr, names, (step) => { const b = step / bar + options().fromBar; return Number.isInteger(b) ? b : `${b.toFixed(1)}`; });
    } else $('#map').hidden = true;
    $('#play').disabled = $('#build').disabled = !arr;
  } catch (e) { if (mine === turn) say('#play-status', `Couldn't convert this song: ${e.message}`, true); }
}
function playFrom(at) {
  const { arr } = state, tl = timeline(arr);
  buttons.play($('#play'), async () => { await breathe(); return playList(arr); }, { from: tl.times[arr.blocks[at]], end: tl.end + 0.5, onTime: follower(arr), force: true });
}
$('#play').addEventListener('click', () => { if (buttons.lit === $('#play')) stopAll(); else if (state.arr) playFrom(0); });
$('#map').addEventListener('click', (ev) => { const b = ev.target.closest('[data-at]'); if (b && state.arr) playFrom(+b.dataset.at); });

// ---------- step 4: save ----------
$('#build').addEventListener('click', async () => {
  const btn = $('#build');
  btn.disabled = true;
  say('#build-status', 'Making the song…');
  try {
    say('#build-status', await download(state.arr, { title: $('#name').value, tool: 'MIDI2m8', version: M.VERSION, about: ['Sounds: m8_GM, from GeneralUser GS by S. Christian Collins (licence beside this file).'] }));
  } catch (e) { say('#build-status', `Couldn't make the song: ${e.message}`, true); }
  btn.disabled = false;
});
