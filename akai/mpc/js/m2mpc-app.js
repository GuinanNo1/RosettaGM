// SPDX-License-Identifier: MPL-2.0
// MIDI2MPC page. The conversion is in m2mpc-core.js and mpc-song.js (tests/mpc_check.mjs), the player and download in mpc-page.js.
import { parseMidi, inMainMeter, meterWarnings, collapsedNote, meterName, barQuarters, noteName } from '../../../novation/circuit/js/midifile.js?v=20261224tr';
import { setupMode } from '../../../novation/circuit/js/mode.js';
import * as S from './mpc-sounds.js?v=20261226a';
import * as M from './m2mpc-core.js?v=20261226a';
import { timeline, usedParts } from './mpc-song.js?v=20261226a';
import { $, esc, some, say, PLAY_ICON, getSounds, getFile, Player, Buttons, drawMap, follower, showTarget, download, targetOf } from './mpc-page.js?v=20261226a';

$('#version').textContent = `v${M.VERSION}`;
setupMode('m2mpc');
const TESTED = { mpc3: 'Experimental: a test song plays in MPC 3 Beats on a Mac; not yet tried on an MPC.', sample: 'Experimental: not yet tried on an MPC Sample.' };
const state = { midi: null, name: '', gm: null, programs: {}, levels: {}, off: new Set(), twice: {}, r: null, f: null };
const ready = getSounds().then((gm) => { state.gm = gm; });
ready.catch((e) => say('#load-status', e.message, true));
const buttons = new Buttons(new Player());
const stopAll = () => buttons.off();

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
    Object.assign(state, { midi, name: file.name.replace(/\.(mid|midi|rmi|kar)$/i, ''), programs: {}, off: new Set(), twice: parts.length > 4 ? M.doubles(midi) : {}, levels: Object.fromEntries(parts.map((s) => [s.id, M.defaultLevel(s)])) });
    const bar = midi.ppq * barQuarters(midi.timeSig), first = Math.min(...parts.map((s) => Math.min(...s.notes.map((n) => n.tick))));
    $('#tempo').value = Math.round(midi.tempo * 100) / 100; $('#frombar').value = Math.floor((first + midi.ppq / 8) / bar) + 1; $('#count').value = '';
    $('#source').innerHTML = `<dl class="mpc-sum"><dt>Tempo</dt><dd>${midi.tempo.toFixed(1)} BPM${midi.tempoChanges ? `, ${some(midi.tempoChanges, 'change')}` : ''}</dd><dt>Length</dt><dd>${some(Math.ceil(midi.lengthTicks / bar), 'bar')} of ${meterName(midi.timeSig)}</dd><dt>Parts</dt><dd>${parts.length}</dd></dl>`;
    say('#load-status', ''); say('#build-status', '');
    renderParts(); await update();
    zone.dispatchEvent(new CustomEvent('loaded', { detail: file.name }));   // js/loadstep.js
  } catch (e) { state.midi = null; $('#source').innerHTML = ''; say('#load-status', `Couldn't read ${file.name}: ${e.message}`, true); }
  document.querySelectorAll('.after-load').forEach((e) => { e.hidden = !state.midi; });
}

// ---------- step 2: the parts ----------
const programs = (at) => state.gm.programs.map((p, i) => `<option value="${i}"${i === at ? ' selected' : ''}>${esc(S.programName(p))}</option>`).join('');
const kits = (at) => state.gm.kits.map((k) => `<option value="${k.gs}"${k === at ? ' selected' : ''}>${esc(S.kitName(k))}</option>`).join('');
function renderParts() {
  $('#parts tbody').innerHTML = M.withNotes(state.midi).map((s) => {
    const on = !state.off.has(s.id), pc = Math.max(0, state.programs[s.id] ?? s.program), other = state.midi.sources.find((x) => x.id === state.twice[s.id]);
    return `<tr${on ? '' : ' class="off"'}><td><input type="checkbox" data-on="${esc(s.id)}"${on ? ' checked' : ''} aria-label="Convert ${esc(s.name)}"></td><td>${esc(s.name)}${other ? `<span class="mpc-note">Same notes as ${esc(other.name)}</span>` : ''}</td><td>${s.channel + 1}</td>`
      + `<td><button class="playbtn" type="button" data-part="${esc(s.id)}" aria-label="Play ${esc(s.name)}" title="Play this part alone">${PLAY_ICON}</button><select data-sound="${esc(s.id)}" aria-label="Sound for ${esc(s.name)}">${s.isDrum ? kits(S.kitFor(state.gm, pc)) : programs(pc)}</select></td>`
      + `<td class="c-num">${s.notes.length.toLocaleString('en')}</td><td>${s.isDrum ? 'Drums' : `${noteName(s.range[0])}–${noteName(s.range[1])}`}</td><td class="adv"><input type="number" min="0" max="127" value="${state.levels[s.id]}" data-level="${esc(s.id)}" aria-label="Level of ${esc(s.name)}"></td></tr>`;
  }).join('');
}
$('#parts').addEventListener('change', (ev) => {
  const { on, sound, level } = ev.target.dataset;
  if (on) { if (ev.target.checked) state.off.delete(on); else state.off.add(on); ev.target.closest('tr').classList.toggle('off', !ev.target.checked); }
  if (sound) state.programs[sound] = +ev.target.value;
  if (level) state.levels[level] = ev.target.value = Math.max(0, Math.min(127, Math.round(+ev.target.value) || 0));
  update();
});
$('#parts').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-part]');
  if (!b) return;
  const id = b.dataset.part, off = new Set(M.withNotes(state.midi).map((s) => s.id).filter((x) => x !== id));
  let from = 0;
  const list = async () => { const { song } = M.arrange(state.midi, state.gm, { ...options(), off }); await M.addSounds(song, getFile); return timeline(song).list; };
  const { song } = M.arrange(state.midi, state.gm, { ...options(), off });
  from = timeline(song).list[0]?.at ?? 0;
  buttons.play(b, list, { from });
});

// ---------- step 3: the song ----------
const whole = (id, or) => Math.max(0, Math.floor(+$(id).value) || or);
const options = () => ({ programs: state.programs, levels: state.levels, off: state.off, name: state.name, seqBars: +$('#seqbars').value, fromBar: Math.max(1, whole('#frombar', 1)), bars: whole('#count', 0), tempo: Math.max(30, Math.min(300, +$('#tempo').value || state.midi.tempo)) });
['tempo', 'frombar', 'count', 'seqbars'].forEach((id) => $(`#${id}`).addEventListener('change', update));
document.querySelectorAll('input[name=target]').forEach((e) => e.addEventListener('change', update));
let turn = 0;
async function update() {
  stopAll();
  const mine = ++turn;
  if (!state.midi) return;
  const r = state.r = M.arrange(state.midi, state.gm, options()), warn = [], any = usedParts(r.song).length > 0;
  if (!any) warn.push('There are no notes to convert. Tick a part in step 2, or pick other bars.');
  if (r.stats.shortened) warn.push(`${some(r.stats.shortened, 'note')} held over the end of a sequence ${r.stats.shortened === 1 ? 'stops' : 'stop'} there. To keep them whole, put the song in one sequence.`);
  if (r.stats.noDrum.size) warn.push(`Drum ${r.stats.noDrum.size > 1 ? 'notes' : 'note'} ${[...r.stats.noDrum].sort((a, b) => a - b).join(', ')} left out: not in the General MIDI kit.`);
  if (r.tempoInside) warn.push(`The tempo changes inside ${some(r.tempoInside, 'sequence')}. Each sequence keeps the tempo it starts with; shorter sequences follow the changes more closely.`);
  warn.push(...meterWarnings(state.midi, 'sequences'));
  const more = collapsedNote(state.midi);
  if (more) warn.push(more);
  $('#warnings').innerHTML = warn.map((w) => `<li>${esc(w)}</li>`).join('');
  say('#play-status', any ? `${some(r.song.sequences.length, 'sequence')}, ${some(r.totalBars, 'bar')} in all.` : '');
  $('#play').disabled = !any; $('#build').disabled = true;
  drawMap(r.song, (x, i) => `Bar ${r.bars[i].bar}`);
  if (!any) return;
  say('#target-note', 'Loading the sounds…');
  try {
    await M.addSounds(r.song, getFile);
    if (mine !== turn) return;
    state.f = showTarget(r.song);
    $('#build').disabled = !state.f.ok;
  } catch (e) { if (mine === turn) say('#target-note', e.message, true); }
}
const playFrom = (at) => { const { song } = state.r, tl = timeline(song); return buttons.play($('#play'), async () => { await M.addSounds(song, getFile); return tl.list; }, { from: tl.starts[at].at, end: tl.end + 0.5, onTime: follower(song), force: at > 0 || buttons.lit !== $('#play') }); };
$('#play').addEventListener('click', () => { if (buttons.lit === $('#play')) stopAll(); else playFrom(0); });
$('#map').addEventListener('click', (ev) => { const b = ev.target.closest('[data-at]'); if (b) playFrom(+b.dataset.at); });

// ---------- step 4: save ----------
$('#build').addEventListener('click', async () => {
  const btn = $('#build');
  btn.disabled = true;
  say('#build-status', 'Making the project…');
  try {
    say('#build-status', await download(state.r.song, showTarget(state.r.song), { tool: 'MIDI2MPC', version: M.VERSION, tested: TESTED[targetOf()], about: ['Sounds: MPC_GM, from GeneralUser GS by S. Christian Collins (licence beside this file).'] }));
  } catch (e) { say('#build-status', `Couldn't make the project: ${e.message}`, true); }
  btn.disabled = false;
});
