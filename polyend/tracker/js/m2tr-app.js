// SPDX-License-Identifier: MPL-2.0
// MIDI2Tracker page. The conversion is in m2tr-core.js (run by tests/m2tr_check.mjs), the preview in tgm-play.js.
import { parseMidi, inMainMeter, meterWarnings, collapsedNote, meterName, barQuarters, noteName } from '../../../novation/circuit/js/midifile.js?v=20261224tr';
import { setupMode } from '../../../novation/circuit/js/mode.js';
import { writeZip } from '../../../novation/circuit/js/vendor/zip.js';
import * as G from './tgm.js?v=20261224a';
import * as M from './m2tr-core.js?v=20261224a';
import { getFile, toVoice, SongPlayer, timeline } from './tgm-play.js?v=20261224a';

const V = '20261224a';
const PLAY_ICON = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 1l9 5-9 5z"/></svg>';
const STOP_ICON = '<svg viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="2" width="8" height="8"/></svg>';
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const some = (n, one, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
const mb = (b) => (b / 1048576).toFixed(1);
$('#version').textContent = `v${M.VERSION}`;
setupMode('m2tr');

const state = { song: null, name: '', tracks: {}, twice: {}, programs: {}, levels: {}, r: null, plan: null, pats: null };
const ready = fetch(`../data/trackergm.json?v=${V}`).then((r) => { if (!r.ok) throw new Error('The list of sounds could not be loaded; reload the page.'); return r.json(); }).then((j) => { state.tgm = j; });
const say = (where, text, bad = false) => { const p = $(where); p.textContent = text; p.classList.toggle('error', bad); };
ready.catch((e) => say('#load-status', e.message, true));
/** The song with the sounds picked in step 2. */
const songNow = () => ({ ...state.song, sources: state.song.sources.map((s) => ({ ...s, program: state.programs[s.id] ?? s.program })) });

// ---------- playing ----------
const player = new SongPlayer();
let lit = null;
function stopAll() {
  player.stop();
  if (lit) { if (lit.id === 'play') lit.textContent = 'Play preview'; else { lit.innerHTML = PLAY_ICON; lit.classList.remove('on'); } }
  lit = null;
  document.querySelectorAll('#map .now').forEach((e) => e.classList.remove('now'));
}
async function play(btn, r, plan, opts = {}) {
  stopAll();
  lit = btn;
  if (btn.id === 'play') btn.textContent = 'Loading sounds…'; else { btn.innerHTML = STOP_ICON; btn.classList.add('on'); }
  try {
    const voices = (await M.loadSounds(plan, getFile)).map(toVoice);
    if (lit !== btn) return;
    if (btn.id === 'play') btn.textContent = 'Stop';
    player.start(r, plan, voices, { ...opts, onEnd: stopAll });
  } catch (e) { stopAll(); say('#play-status', `Couldn't play it: ${e.message}`, true); }
}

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
    const song = inMainMeter(parseMidi(await file.arrayBuffer())), parts = M.withNotes(song);
    if (!parts.length) throw new Error('this MIDI file has no notes.');
    Object.assign(state, { song, name: file.name.replace(/\.(mid|midi|rmi|kar)$/i, ''), programs: {}, levels: Object.fromEntries(parts.map((s) => [s.id, M.defaultLevel(s)])), twice: parts.length > 4 ? M.doubles(song) : {}, tracks: M.defaultTracks(song, state.tgm) });
    const bar = song.ppq * barQuarters(song.timeSig), first = Math.min(...parts.map((s) => Math.min(...s.notes.map((n) => n.tick))));
    $('#tempo').value = Math.round(song.tempo * 10) / 10; $('#frombar').value = Math.floor((first + song.ppq / 8) / bar) + 1; $('#count').value = '';
    $('#source').innerHTML = `<dl class="m2tr-sum"><dt>Tempo</dt><dd>${song.tempo.toFixed(1)} BPM${song.tempoChanges ? `, ${some(song.tempoChanges, 'change')}` : ''}</dd><dt>Length</dt><dd>${some(Math.ceil(song.lengthTicks / bar), 'bar')} of ${meterName(song.timeSig)}</dd><dt>Parts</dt><dd>${parts.length}</dd></dl>`;
    say('#load-status', ''); say('#build-status', '');
    patternChoices(); renderParts(); update();
    zone.dispatchEvent(new CustomEvent('loaded', { detail: file.name }));   // js/loadstep.js
  } catch (e) { state.song = null; $('#source').innerHTML = ''; say('#load-status', `Couldn't read ${file.name}: ${e.message}`, true); }
  document.querySelectorAll('.after-load').forEach((e) => { e.hidden = !state.song; });
}

// ---------- step 2: the parts ----------
const programs = (at) => state.tgm.programs.map((p, i) => `<option value="${i}"${i === at ? ' selected' : ''}>${esc(G.programName(p))}</option>`).join('');
const kits = (at) => state.tgm.kits.map((k) => `<option value="${k.gs}"${k === at ? ' selected' : ''}>${esc(G.kitName(k))}</option>`).join('');
function renderParts() {
  $('#parts tbody').innerHTML = M.withNotes(state.song).map((s) => {
    const on = state.tracks[s.id] ?? [], pc = state.programs[s.id] ?? s.program, other = state.song.sources.find((x) => x.id === state.twice[s.id]);
    const btns = Array.from({ length: M.TRACKS }, (_, t) => `<button type="button" class="role" style="--c:var(${s.isDrum ? '--d' : '--t'})" data-id="${esc(s.id)}" data-t="${t}" aria-pressed="${on.includes(t)}" title="${on.includes(t) ? `On track ${t + 1}; click to take it off` : `Also play it on track ${t + 1}`}">${t + 1}</button>`).join('');
    return `<tr${on.length ? '' : ' class="off"'}><td>${esc(s.name)}${other && !on.length ? `<span class="m2tr-note">Left out: doubles ${esc(other.name)}</span>` : ''}</td><td class="c-track"><div class="trackbtns" role="group" aria-label="Tracks for ${esc(s.name)}">${btns}</div></td><td>${s.channel + 1}</td>`
      + `<td><button class="playbtn" type="button" data-part="${esc(s.id)}" aria-label="Play ${esc(s.name)}" title="Play this part alone">${PLAY_ICON}</button><select data-sound="${esc(s.id)}" aria-label="Sound for ${esc(s.name)}">${s.isDrum ? kits(G.kitFor(state.tgm, pc)) : programs(Math.max(0, pc))}</select></td>`
      + `<td class="c-num">${s.notes.length.toLocaleString('en')}</td><td class="c-num" data-lost="${esc(s.id)}"></td><td>${s.isDrum ? '' : `${noteName(s.range[0])}–${noteName(s.range[1])}`}</td><td class="adv"><input type="number" min="0" max="127" value="${state.levels[s.id]}" data-level="${esc(s.id)}" aria-label="Level of ${esc(s.name)}"></td></tr>`;
  }).join('');
}
$('#parts').addEventListener('click', (ev) => {
  const b = ev.target.closest('.role'), p = ev.target.closest('[data-part]');
  if (p) {
    if (lit === p) { stopAll(); return; }
    // The part alone, with all eight tracks for its chords.
    const r = M.arrange(songNow(), state.tgm, { ...options(), tracks: { [p.dataset.part]: [0, 1, 2, 3, 4, 5, 6, 7] } });
    const plan = M.planSounds(r, state.tgm, { ...soundOptions(), model: 'plus' });
    if (!plan.list.length) return;
    M.setVolumes(r, plan);
    play(p, r, plan, { from: timeline(r).list[0].at });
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
$('#reset').addEventListener('click', () => { state.tracks = M.defaultTracks(state.song, state.tgm); renderParts(); update(); });

// ---------- step 3: the song ----------
function patternChoices() {
  const half = $('#grid').value === '32', { sizes, onBars } = M.patternSizes(state.song.timeSig, half), at = M.defaultBars(state.song.timeSig, half);
  $('#patbars').innerHTML = sizes.map((x) => `<option value="${x.bars}"${x.bars === at ? ' selected' : ''}>${onBars ? `${some(x.bars, 'bar')} (${x.steps} steps)` : `${x.steps} steps`}</option>`).join('');
}
const whole = (id, or) => Math.max(0, Math.floor(+$(id).value) || or);
const options = () => ({ tracks: state.tracks, fill: $('#fill').checked, half: $('#grid').value === '32', timing: $('#timing').value, fromBar: Math.max(1, whole('#frombar', 1)), bars: whole('#count', 0), patBars: +$('#patbars').value, tempo: Math.max(40, Math.min(400, +$('#tempo').value || state.song.tempo)), levels: state.levels });
const soundOptions = () => ({ model: $('#model').value, zones: $('#zones').value, kit: $('#kit').value, reverb: $('#reverb').checked });
['tempo', 'frombar', 'count', 'model', 'patbars', 'grid', 'timing', 'fill', 'zones', 'kit', 'reverb'].forEach((id) => $(`#${id}`).addEventListener('change', () => { if (id === 'grid') patternChoices(); update(); }));

function update() {
  stopAll();
  if (!state.song) return;
  const { song, tgm } = state, o = options(), r = state.r = M.arrange(songNow(), tgm, o), plan = state.plan = M.planSounds(r, tgm, soundOptions()), warn = [];
  const any = plan.list.length > 0;
  if (any) { M.setVolumes(r, plan); state.pats = M.makePatterns(r, plan); }
  document.querySelectorAll('#parts [data-lost]').forEach((e) => { const n = r.stats.dropped[e.dataset.lost] ?? 0; e.textContent = state.tracks[e.dataset.lost]?.length ? n || '' : ''; });
  const lost = Object.values(r.stats.dropped).reduce((a, b) => a + b, 0), slots = any ? state.pats.playlist.length : 0, tooLong = slots > 255;
  if (!any) warn.push('There are no notes to convert. Give a part a track in step 2, or pick other bars.');
  if (tooLong) warn.push(`The song needs ${slots} places in the song list and the Tracker has 255. Pick longer patterns or fewer bars.`);
  if (!plan.fits) warn.push(`The sounds need ${mb(plan.bytes)} MB and ${plan.list.length} instruments; the ${M.MODELS[$('#model').value].name} has ${mb(plan.limit)} MB and 48. Leave out a part.`);
  if (lost) warn.push(`${some(lost, 'note')} of ${r.stats.notes.toLocaleString('en')} left out. The Tracker plays one note at a time on each of its eight tracks. The parts table shows where; give a part more tracks, or leave out a part you don't need.`);
  if (plan.gave.includes('kit')) warn.push('To fit the memory, the drum kit holds only the drums this song plays.');
  if (plan.gave.includes('pans')) warn.push('To fit 48 instruments, parts with the same sound share one pan position.');
  if (plan.gave.includes('ranges')) warn.push('To fit, some rarely used key ranges play from a neighbouring sample.');
  if (r.stats.noDrum.size) warn.push(`Drum ${r.stats.noDrum.size > 1 ? 'notes' : 'note'} ${list([...r.stats.noDrum].sort((a, b) => a - b))} left out: not in the General MIDI kit.`);
  if (r.tempos.length) warn.push(`The tempo changes ${some(r.tempos.filter((x) => x.step).length, 'time')}, written as tempo effects on track 1. They go in steps of 2 BPM.`);
  if (!r.onBars) warn.push(`A bar of ${meterName(song.timeSig)} isn't a whole number of steps, so patterns start and end inside bars. The song still plays right.`);
  warn.push(...meterWarnings(song, 'patterns'));
  const more = collapsedNote(song);
  if (more) warn.push(more);
  $('#warnings').innerHTML = warn.map((w) => `<li>${esc(w)}</li>`).join('');
  $('#play').disabled = !any; $('#build').disabled = !any || !plan.fits || tooLong;
  say('#play-status', any ? `${some(slots, 'pattern')} of ${r.perPattern} steps${Object.keys(state.pats.patterns).length < slots ? ` (${Object.keys(state.pats.patterns).length} different)` : ''}, ${some(plan.list.length, 'instrument')}, ${mb(plan.bytes)} of ${mb(plan.limit)} MB sample memory.${r.mult > 1 ? ` The Tracker shows ${Math.round(r.tempo * 10) / 10} BPM.` : ''}` : '');
  $('#map').hidden = !any;
  if (any) renderMap();
}

function renderMap() {
  const { r, pats } = state, P = r.perPattern, names = M.trackNames(r), bars = (b) => (r.patBars ? r.opts.fromBar + b * r.patBars : b * P + 1);
  let h = `<span class="lab">${r.patBars ? 'Bar' : 'Step'}</span>${pats.playlist.map((n, b) => `<span class="top" data-at="${b}">${bars(b)}${n === b + 1 ? '' : ` = pattern ${n}`}</span>`).join('')}`;
  r.cells.forEach((track, t) => {
    if (!track.size) return;
    h += `<span class="lab" title="${esc(names[t])}">${t + 1} ${esc(names[t])}</span>`;
    const all = [...track.values()].filter((x) => !x.off).sort((a, b) => a.step - b.step), lo = Math.min(...all.map((x) => x.note)), hi = Math.max(...all.map((x) => x.note), lo + 1);
    for (let b = 0; b < r.count; b++) {
      const seg = { t: '', d: '' };
      all.forEach((x, i) => {
        if (Math.floor(x.step / P) !== b) return;
        const at = x.step - b * P, end = Math.min(P, (all[i + 1]?.step ?? Infinity) - b * P, x.gm != null ? at + 0.8 : Math.max(at + 0.8, x.end / M.U - b * P));
        seg[x.gm != null ? 'd' : 't'] += `M${at} ${(19 - ((x.note - lo) / (hi - lo)) * 18).toFixed(1)}h${Math.max(0.4, end - at - 0.2).toFixed(1)}`;
      });
      h += `<button type="button" tabindex="-1" data-at="${b}" title="Track ${t + 1}, from ${r.patBars ? 'bar' : 'step'} ${bars(b)}"><svg viewBox="0 0 ${P} 20" preserveAspectRatio="none" aria-hidden="true"><path class="t" d="${seg.t}"/><path class="d" d="${seg.d}"/></svg></button>`;
    }
  });
  $('#map').innerHTML = `<div class="m2tr-grid" style="--n:${r.count}">${h}</div>`;
}
function playFrom(b) {
  const { r, plan } = state;
  let now = -1;
  play($('#play'), r, plan, { from: timeline(r).times[b * r.perPattern], onStep: (st) => {
    const at = Math.min(r.count - 1, Math.floor(st / r.perPattern));
    if (at === now) return;
    now = at;
    document.querySelectorAll('#map .now').forEach((e) => e.classList.remove('now'));
    const cells = document.querySelectorAll(`#map [data-at="${at}"]`), map = $('#map'), lab = map.querySelector('.lab').offsetWidth;
    cells.forEach((e) => e.classList.add('now'));
    const x = cells[0].offsetLeft, w = cells[0].offsetWidth;
    if (x - lab < map.scrollLeft || x + w > map.scrollLeft + map.clientWidth) map.scrollLeft = x - lab;
  } });
}
$('#play').addEventListener('click', () => { if (lit === $('#play')) stopAll(); else playFrom(0); });
$('#map').addEventListener('click', (ev) => { const b = ev.target.closest('[data-at]'); if (b) playFrom(+b.dataset.at); });

// ---------- step 4: save ----------
$('#build').addEventListener('click', async () => {
  const { r, plan, pats } = state, btn = $('#build');
  btn.disabled = true;
  say('#build-status', 'Making the project…');
  try {
    const name = state.name.normalize('NFKD').replace(/[^\x20-\x7e]+/g, '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').slice(0, 28).replace(/[. ]+$/, '').trim() || 'MIDI song';
    const sounds = await M.loadSounds(plan, getFile), files = M.buildProject({ name, r, plan, sounds, pats });
    const licence = new Uint8Array(await (await fetch('../../../teenage-engineering/ep/pack/EP_GM/LICENSE-GeneralUser-GS.txt')).arrayBuffer());
    const readme = ['MIDI2Tracker ' + M.VERSION + ' (RosettaGM), project: ' + name, '', 'Experimental: not yet tried on a Tracker. Copy the folder inside Projects to the Projects folder on the Tracker\'s SD card,', 'then open it on the Tracker with File > Open Project. Needs the Community Edition firmware (1.1 or later).', '', 'Instruments:', ...plan.list.map((e, i) => `  ${String(i + 1).padStart(2)}  ${e.name}`), '', 'Tracks:', ...M.trackNames(r).map((n, i) => `  ${i + 1}  ${n}`), '', 'Sounds: TrackerGM, from GeneralUser GS by S. Christian Collins (licence beside this file).', 'https://guinanno1.github.io/RosettaGM/', ''].join('\r\n');
    const zip = writeZip([...files.map((f) => ({ name: f.path, data: f.bytes })), { name: 'README.txt', data: new TextEncoder().encode(readme) }, { name: 'LICENSE-GeneralUser-GS.txt', data: licence }]);
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([zip], { type: 'application/zip' })), download: `${name} (Tracker).zip` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 20000);
    say('#build-status', `Saved ${name} (Tracker).zip, ${mb(zip.size)} MB.`);
  } catch (e) { say('#build-status', `Couldn't make the project: ${e.message}`, true); }
  btn.disabled = false;
});
