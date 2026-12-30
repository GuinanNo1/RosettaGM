// SPDX-License-Identifier: MPL-2.0
// MIDI2MiniTrax page. The conversion is in m2mt-core.js, the .mtx file in mtx-format.js (both run by tests/m2mt_check.mjs).
import { parseMidi, inMainMeter, meterWarnings, collapsedNote, meterName, barQuarters, noteName, GM_NAMES } from '../../../novation/circuit/js/midifile.js?v=20261224mt';
import { setupMode } from '../../../novation/circuit/js/mode.js';
import { SongPreview } from '../../../native-instruments/maschine/js/m2mid/preview.js?v=20261207s';
import { VERSION, SYNTHS, DRUMS, defaultAssign, defaultProgram, defaultMix, partsOn, drumTarget, arrange, fromBlock, buildMtx, emptyBase, cloneMtx } from './m2mt-core.js?v=20261230b';
import { finish, trackPairs, patchBytes, projectName, CIRCUIT_TRACKS } from './m2mt-fw.js?v=20261230b';
import { Sound } from '../circuit2minitrax/js/player.js';
import { readMtx, hasProject, bankOf } from './mtx-format.js?v=20261230b';

const V = '20261230b';
const PLAY_ICON = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 1l9 5-9 5z"/></svg>';
const STOP_ICON = '<svg viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="2" width="8" height="8"/></svg>';
const COLOURS = ['--s1', '--s2', '--m1', '--m2', '--dr', '--dr', '--dr'];
const ROWS = ['Track 1', 'Track 2', 'Track 3', 'Track 4', '5 kick, snare', '6 hats, cymb.', '7 toms, perc.'];
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const num = (n) => String(n).padStart(3, '0');
const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
const some = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
$('#version').textContent = `v${VERSION}`;
setupMode('m2mt');

const state = { song: null, name: '', assign: {}, picked: [null, null, null, null], mix: null, drumMap: {}, circuit: [true, true, false, false], base: null, baseName: '', blank: null, r: null, songs: {}, made: {} };
const get = (f) => fetch(`../data/${f}?v=${V}`).then((r) => { if (!r.ok) throw new Error(`${f} could not be loaded; reload the page.`); return r; });
const ready = Promise.all([get('minitraxgm.json').then((r) => r.json()), get('minitraxgm-kit.json').then((r) => r.json()), get('minitrax-base.mtx').then((r) => r.arrayBuffer())])
  .then(([gm, kit, blank]) => { state.gm = gm; state.kit = kit; state.blank = readMtx(blank); });
// The firmware and the Circuit patches: only once a song is there.
let engine = null;
const firmware = () => engine ??= Promise.all([get('../circuit2minitrax/standard.wasm').then((r) => r.arrayBuffer()), get('../../../novation/circuit/tracksgm/tracksgm_v2_patches.json').then((r) => r.json())])
  .then(([wasm, p]) => { state.patches = p.patches.map((x) => patchBytes(x.data)); return wasm; }).catch((e) => { engine = null; throw e; });
ready.catch((e) => fail('#load-status', e.message));
function fail(where, text) { const p = $(where); p.textContent = text; p.classList.add('error'); }
function say(where, text) { const p = $(where); p.textContent = text; p.classList.remove('error'); }

// ---------- one sound at a time ----------
const preview = new SongPreview();
let clip = null, lit = null, fm1 = null, clock = 0;
function stopAll() {
  preview.stop();
  clearInterval(clock); fm1?.stop(); fm1 = null;
  if (clip) { clip.pause(); clip = null; }
  if (lit) { if (lit.id === 'play') lit.textContent = 'Play preview'; else { lit.innerHTML = PLAY_ICON; lit.classList.remove('on'); } }
  lit = null;
  document.querySelectorAll('#map .now').forEach((e) => e.classList.remove('now'));
}
function light(btn) { stopAll(); lit = btn; if (btn.id === 'play') btn.textContent = 'Stop'; else { btn.innerHTML = STOP_ICON; btn.classList.add('on'); } }
function playClip(btn, url, { gain = 0, semitones = 0 } = {}) {
  if (lit === btn) { stopAll(); return; }
  light(btn);
  const a = clip = new Audio(url);
  a.preservesPitch = false; a.volume = Math.min(1, 10 ** (gain / 20)); a.playbackRate = 2 ** (semitones / 12);
  const done = () => { if (clip === a) stopAll(); };
  a.addEventListener('ended', done); a.play().catch(done);
}
async function playNotes(btn, tracks, ppq, tempo, opts = {}) {
  light(btn);
  const mine = lit, beats = Math.max(1, ...tracks.flatMap((t) => t.events.map((e) => e.tick + e.dur))) / ppq + 1;
  const ok = await preview.start({ ppq, beats, tracks }, { tempo, ...opts, onEnd: () => { if (lit === mine) stopAll(); } }).catch(() => false);
  if (lit !== mine) { if (!lit) preview.stop(); } else if (!ok) stopAll();
}
// The projects of an arranged song with today's sounds on them. preview: alone in an empty FM-1, played once
async function made(r, { preview = false } = {}) {
  const wasm = await firmware(), at = preview ? r.projects.map((_, i) => i) : slots().slice(0, r.projects.length), sounds = [0, 1, 2, 3].map((k) => state.gm.sounds[programOf(k)]);
  const { mtx, freed } = buildMtx(state.base && !preview ? cloneMtx(state.base) : emptyBase(state.blank), state.blank, { r, slots: at, sounds, order: state.gm.order, mix: state.mix, tempo: tempo(), loop: !preview && $('#loop').checked });
  const tracks = sounds.map((sound, k) => (r.notes[k] ? trackPairs({ sound, patch: onCircuit(k) ? state.patches[programOf(k)] : null, level: state.mix[k].level }) : []));
  const songs = { ...(preview ? {} : state.made), ...Object.fromEntries(at.map((s, i) => [s, { name: projectName(state.name, r.projects.length > 1 ? i + 1 : 0), tracks }])) };
  return { ...await finish(wasm, mtx, songs, at[0]), mtx, freed, songs, at };
}
// Plays them on the firmware, one project after the other. onBlock: called with the song part it is at
async function playMade(btn, r, onBlock = () => {}) {
  light(btn);
  const mine = lit, secs = (r.block * 15) / tempo();
  if (btn.id === 'play') btn.textContent = 'Getting ready…';
  let sound = fm1 = new Sound();
  const gone = () => lit !== mine || fm1 !== sound;
  try {
    sound.wake();                                              // (from the click itself, or the browser keeps it silent)
    const parts = await made(r, { preview: true });
    for (const [i, p] of r.projects.entries()) {
      if (gone()) return;
      if (i) { sound.stop(); sound = fm1 = new Sound(); }
      await sound.start({ wasm: parts.wasm, bank: parts.bank, windows: parts.windows, backup: parts.backup, slot: i + 1, master: 3000 });
      if (gone()) { sound.stop(); return; }
      if (btn.id === 'play') btn.textContent = 'Stop';
      sound.play();
      const start = Sound.ctx.currentTime, end = p.play.length * secs + (i === r.projects.length - 1 ? 2 : 0.2);
      await new Promise((done) => {
        clearInterval(clock);
        clock = setInterval(() => {
          if (gone()) { clearInterval(clock); done(); return; }
          const t = Sound.ctx.currentTime - start, b = Math.floor(t / secs);
          if (b < p.play.length) onBlock(p.from + b);
          if (t >= end) { clearInterval(clock); done(); }
        }, 50);
      });
    }
    if (!gone()) stopAll();
  } catch (e) { if (!gone()) { stopAll(); fail('#play-status', `Couldn't play it: ${e.message}`); } }
}
const playBtn = (data, label) => `<button class="playbtn" type="button" ${data} aria-label="${esc(label)}" title="${esc(label)}">${PLAY_ICON}</button>`;

// ---------- step 1: the files ----------
function dropZone(zone, input, fn) {
  ['dragover', 'dragenter'].forEach((e) => zone.addEventListener(e, (ev) => { ev.preventDefault(); zone.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((e) => zone.addEventListener(e, () => zone.classList.remove('over')));
  zone.addEventListener('drop', (ev) => { ev.preventDefault(); if (ev.dataTransfer.files[0]) fn(ev.dataTransfer.files[0]); });
  input.addEventListener('change', () => { if (input.files[0]) fn(input.files[0]); });
}
const loaded = (zone, name) => $(zone).dispatchEvent(new CustomEvent('loaded', { detail: name }));   // js/loadstep.js

dropZone($('#drop'), $('#file'), async (file) => {
  stopAll();
  say('#load-status', `Reading ${file.name}…`);
  try {
    await ready;
    const song = inMainMeter(parseMidi(await file.arrayBuffer()));
    if (!song.sources.some((s) => s.notes.length)) throw new Error('this MIDI file has no notes.');
    Object.assign(state, { song, name: file.name.replace(/\.(mid|midi|rmi|kar)$/i, ''), assign: defaultAssign(song), picked: [null, null, null, null], drumMap: {} });
    const bar = song.ppq * barQuarters(song.timeSig), first = Math.min(...song.sources.flatMap((s) => (s.notes.length ? [s.notes[0].tick] : [])));
    $('#tempo').value = Math.round(song.tempo * 10) / 10; $('#frombar').value = Math.floor((first + song.ppq / 8) / bar) + 1; $('#count').value = '';
    $('#source').innerHTML = `<dl class="m2mt-sum"><dt>Tempo</dt><dd>${song.tempo.toFixed(1)} BPM</dd><dt>Length</dt><dd>${some(Math.ceil(song.lengthTicks / bar), 'bar')} of ${meterName(song.timeSig)}</dd><dt>Parts</dt><dd>${song.sources.filter((s) => s.notes.length).length}</dd></dl>`;
    say('#load-status', ''); say('#build-status', ''); $('#another').hidden = true;
    renderParts(); loaded('#drop', file.name);
    firmware().catch(() => {});                                // (asked for again when it is needed)
  } catch (e) { state.song = null; $('#source').innerHTML = ''; fail('#load-status', `Couldn't read ${file.name}: ${e.message}`); }
  document.querySelectorAll('.after-load').forEach((e) => { e.hidden = !state.song; });
});

dropZone($('#drop-base'), $('#basefile'), async (file) => {
  say('#base-status', `Reading ${file.name}…`);
  try {
    await ready;
    const m = readMtx(await file.arrayBuffer()), n = bankOf(m).length;
    setBase(m, file.name.replace(/\.mtx$/i, ''));
    state.songs = {}; state.made = {};
    const full = [0, 1, 2].filter((s) => hasProject(m, s)).map((s) => s + 1);
    say('#base-status', `${full.length ? `Holds ${full.length > 1 ? 'projects' : 'project'} ${list(full)}` : 'Holds no projects'} and ${some(n, 'sample')}.${n ? '' : " If your FM-1 has samples, they aren't in this backup: restoring would replace them."}`);
    loaded('#drop-base', file.name);
  } catch (e) { setBase(null, ''); fail('#base-status', `Couldn't read ${file.name}: ${e.message}`); }
});
// The song starts in the first empty project (project 1 when none is).
function setBase(m, name) {
  state.base = m; state.baseName = name;
  const has = [0, 1, 2].map((s) => !!m && hasProject(m, s)), first = has.indexOf(false);
  $('#slot').innerHTML = has.map((h, s) => `<option value="${s}">project ${s + 1}${h ? ` (replaces ${state.songs[s] ? esc(state.songs[s]) : 'yours'})` : ''}</option>`).join('');
  $('#slot').value = Math.max(0, first);
  if (state.song) update();
}
setBase(null, '');

// ---------- step 2: the parts ----------
function renderParts() {
  stopAll();
  state.mix = defaultMix(state.song, state.assign);
  $('#parts tbody').innerHTML = state.song.sources.filter((s) => s.notes.length).map((s) => {
    const at = state.assign[s.id];
    const btns = (s.isDrum ? [DRUMS] : [0, 1, 2, 3, DRUMS]).map((k) => `<button type="button" class="role" style="--c:var(${COLOURS[k === DRUMS ? 4 : k]})${s.isDrum ? ';grid-column:5' : ''}" data-id="${esc(s.id)}" data-k="${k}" aria-pressed="${at === k}" title="${at === k ? 'Click again to leave this part out' : k === DRUMS ? 'Play it on the drum tracks' : `Play it on track ${k + 1}`}">${k === DRUMS ? 'D' : k + 1}</button>`).join('');
    return `<tr><td>${esc(s.name)}</td><td class="c-track"><div class="trackbtns" role="group" aria-label="Track for ${esc(s.name)}">${btns}</div></td><td>${s.channel + 1}</td><td>${playBtn(`data-part="${esc(s.id)}"`, `Play ${s.name}`)}${esc(s.isDrum ? 'Drums' : GM_NAMES[s.program] ?? 'Not set')}</td><td class="c-num">${s.notes.length}</td><td>${s.isDrum ? '' : `${noteName(s.range[0])}–${noteName(s.range[1])}`}</td></tr>`;
  }).join('');
  renderSounds();
}
$('#parts').addEventListener('click', (ev) => {
  const p = ev.target.closest('[data-part]'), b = ev.target.closest('.role');
  if (p) {
    if (lit === p) { stopAll(); return; }
    const s = state.song.sources.find((x) => x.id === p.dataset.part);
    playNotes(p, [{ key: 'p', kind: s.isDrum ? 'drums' : 'inst', gmProgram: Math.max(0, s.program) + 1, events: s.notes }], state.song.ppq, state.song.tempo, { solo: 'p' });
  } else if (b) {
    const k = b.dataset.k === DRUMS ? DRUMS : +b.dataset.k, { id } = b.dataset;
    if (state.assign[id] === k) delete state.assign[id]; else state.assign[id] = k;
    renderParts();
    document.querySelector(`#parts .role[data-id="${CSS.escape(id)}"][data-k="${k}"]`)?.focus();
  }
});

// ---------- step 3: the sounds ----------
const programOf = (k) => state.picked[k] ?? defaultProgram(state.song, state.assign, k);
const onCircuit = (k) => k < CIRCUIT_TRACKS && state.circuit[k];
const engineBox = (k) => (k < CIRCUIT_TRACKS ? ` <select data-engine="${k}" aria-label="Synth on track ${k + 1}"><option value="1"${onCircuit(k) ? ' selected' : ''}>Circuit synth</option><option value="0"${onCircuit(k) ? '' : ' selected'}>Basic synth</option></select>` : ' <span class="m2mt-note">Basic synth</span>');
function renderSounds() {
  const names = (k) => partsOn(state.song, state.assign, k).map((s) => esc(s.name)).join(', ');
  const box = (k, what, v) => `<td class="adv"><input type="number" min="0" max="127" value="${v}" data-mix="${k}" data-what="${what}" aria-label="${what === 'pan' ? 'Pan (64 is the middle)' : 'Level'}, ${k === DRUMS ? 'drums' : `track ${k + 1}`}"></td>`;
  $('#sounds tbody').innerHTML = [0, 1, 2, 3].map((k) => {
    const on = names(k), pc = programOf(k);
    return `<tr><td><span class="m2mt-dot" style="--c:var(${COLOURS[k]})"></span>${k + 1}</td><td>${on || '<span class="m2mt-note">Nothing</span>'}</td>${on ? `<td>${playBtn(`data-sound="${k}"`, `Play the sound on track ${k + 1}`)}<select data-k="${k}" aria-label="Sound on track ${k + 1}">${state.gm.sounds.map((s, i) => `<option value="${i}"${i === pc ? ' selected' : ''}>${num(i + 1)} ${esc(s.name)}</option>`).join('')}</select>${engineBox(k)}</td>${box(k, 'level', state.mix[k].level)}${box(k, 'pan', state.mix[k].pan)}` : '<td></td><td class="adv"></td><td class="adv"></td>'}</tr>`;
  }).join('') + (names(DRUMS) ? `<tr><td><span class="m2mt-dot" style="--c:var(--dr)"></span>5–7</td><td>${names(DRUMS)}</td><td>MiniTraxGM Standard Kit</td>${box(DRUMS, 'level', state.mix[DRUMS].level)}<td class="adv"></td></tr>` : '');
  renderDrums();
  update();
}
$('#sounds').addEventListener('click', (ev) => { const b = ev.target.closest('[data-sound]'); if (b) playTrack(b, +b.dataset.sound); });
// a track by itself, the first four bars it plays in
function playTrack(b, k) {
  if (lit === b) { stopAll(); return; }
  const { song } = state, on = partsOn(song, state.assign, k), bar = song.ppq * barQuarters(song.timeSig), first = Math.min(...on.map((s) => s.notes[0].tick));
  playMade(b, arrange(song, { assign: Object.fromEntries(on.map((s) => [s.id, k])), kit: state.kit, half: $('#grid').value === '32', fromBar: Math.floor((first + song.ppq / 8) / bar) + 1, bars: 4, max: 1 }));
}
$('#sounds').addEventListener('change', (ev) => {
  const t = ev.target;
  if (t.dataset.k) state.picked[+t.dataset.k] = +t.value;
  if (t.dataset.engine) state.circuit[+t.dataset.engine] = t.value === '1';
  if (t.dataset.mix) { const v = t.value = Math.max(0, Math.min(127, Math.round(+t.value) || 0)); state.mix[t.dataset.mix][t.dataset.what] = v; }
  update();
});
function renderDrums() {
  const c = {};
  for (const s of partsOn(state.song, state.assign, DRUMS)) for (const n of s.notes) c[n.note] = (c[n.note] ?? 0) + 1;
  const notes = Object.keys(c).map(Number), kit = state.kit.notes;
  $('#drum-box').hidden = !notes.length;
  $('#drummap tbody').innerHTML = notes.map((n) => {
    const to = drumTarget(state.kit, n, state.drumMap);
    return `<tr><td>${playBtn(`data-gm="${n}"`, `Play the General MIDI sound of note ${n}`)}${n} ${esc(kit[n]?.name ?? 'Not a General MIDI drum')}</td><td class="c-num">${c[n]}</td><td>${playBtn(`data-kit="${n}"${to == null ? ' disabled' : ''}`, 'Play the MiniTraxGM drum')}<select data-note="${n}" aria-label="MiniTraxGM drum for note ${n}">${Object.entries(kit).map(([k, x]) => `<option value="${k}"${+k === to ? ' selected' : ''}>${k} ${esc(x.name)}</option>`).join('')}<option value=""${to == null ? ' selected' : ''}>Leave out</option></select></td></tr>`;
  }).join('');
}
$('#drummap').addEventListener('change', (ev) => { const { note } = ev.target.dataset; if (!note) return; state.drumMap[note] = ev.target.value; stopAll(); renderDrums(); update(); });
$('#drummap').addEventListener('click', (ev) => {
  const b = ev.target.closest('.playbtn'); if (!b) return;
  if (lit === b) { stopAll(); return; }
  if (b.dataset.gm) { playNotes(b, [{ key: 'p', kind: 'drums', events: [{ tick: 0, dur: 48, note: +b.dataset.gm, vel: 100 }] }], 96, 120, { solo: 'p' }); return; }
  const m = state.kit.notes[drumTarget(state.kit, +b.dataset.kit, state.drumMap)], s = state.kit.samples[m.sample];
  playClip(b, `../pack/drums/${encodeURIComponent(s.file)}?v=${V}`, { gain: s.gain, semitones: m.pitch });
});

// ---------- step 4: the song ----------
// The projects the song may use: the picked one, then the empty ones after it.
function slots() {
  const a = +$('#slot').value;
  return [a, ...($('#split').checked ? [1, 2].filter((s) => s > a && !(state.base && hasProject(state.base, s))) : [])];
}
['tempo', 'frombar', 'count', 'loop', 'grid', 'match', 'slot', 'split'].forEach((id) => $(`#${id}`).addEventListener('change', () => update()));
const tempo = () => Math.max(40, Math.min(300, +$('#tempo').value || state.song.tempo));

function update() {
  stopAll();
  const { song } = state;
  if (!song) return;
  const fromBar = Math.max(1, Math.floor(+$('#frombar').value) || 1), half = $('#grid').value === '32';
  const r = state.r = arrange(song, { assign: state.assign, kit: state.kit, drumMap: state.drumMap, half, fromBar, bars: Math.max(0, Math.floor(+$('#count').value) || 0), exact: $('#match').value === 'exact', max: slots().length });
  const barOf = (b) => Math.floor((b * r.block * 24) / r.barTicks + 1e-6) + fromBar, warn = meterWarnings(song, 'patterns');
  const more = collapsedNote(song);
  if (more) warn.push(more);
  if (!r.count) warn.unshift('There are no notes to convert. Pick a part in step 2, or other bars.');
  if (!r.onBars && r.count) warn.push(`A bar of ${meterName(song.timeSig)} doesn't fit MiniTraxFM's song parts, so patterns start and end inside bars. The song still plays right.`);
  if (r.done < r.count) warn.push(`Only bars ${fromBar} to ${barOf(r.done) - 1} fit: ${r.projects.length > 1 ? `the ${r.projects.length} projects are` : 'the project is'} full. ${slots().length < r.needed && slots().length < 3 ? 'Empty projects after the one you picked give more room. ' : ''}Leaving out a part, or picking fewer bars, helps.`);
  else if (r.projects.length > 1) warn.push(`The song needs ${r.projects.length} projects. Load the next one on the FM-1 when one ends: ${r.projects.map((p, i) => `project ${slots()[i] + 1} from bar ${barOf(p.from)}`).join(', ')}.`);
  if (r.level && r.count) warn.push(`To save room, ${r.level === 1 ? 'patterns with the same notes at about the same velocity and length' : 'all patterns with the same notes'} are shared.`);
  if (r.lost.fast) warn.push(`${some(r.lost.fast, 'note')} left out: two notes fell within one step.${half ? '' : ' In Advanced, 32nd-note steps keep more of them.'}`);
  if (r.lost.chord) warn.push(`${some(r.lost.chord, 'note')} left out of chords of more than 4 notes (the lowest, the highest and the two loudest others stay).`);
  if (r.lost.drums.length) warn.push(`Drum ${r.lost.drums.length > 1 ? 'notes' : 'note'} ${list(r.lost.drums)} left out: ${r.lost.drums.some((n) => state.kit.notes[n]) ? 'the drum tracks are full' : 'not General MIDI drums. Pick a sound for them in step 3'}.`);
  if (song.tempoChanges) warn.push(`The tempo changes ${some(song.tempoChanges, 'time')} during the song; MiniTraxFM keeps one tempo.`);
  const leads = [0, 1, 2, 3].filter((k) => r.notes[k] && !onCircuit(k) && r.poly[k] && state.gm.sounds[programOf(k)].par.VMODE !== 0);
  if (leads.length) warn.push(`Track ${list(leads.map((k) => k + 1))} ${leads.length > 1 ? 'have' : 'has'} chords on a one-note lead sound, so it is switched to play chords.`);
  $('#warnings').innerHTML = warn.map((w) => `<li>${esc(w)}</li>`).join('');
  $('#play').disabled = $('#build').disabled = !r.count;
  $('#play-status').textContent = r.count ? `${some(r.projects.reduce((n, p) => n + p.play.length, 0), 'part')} of ${r.block / 4} beats, ${some(r.projects.reduce((n, p) => n + p.pats.flat().length, 0), 'pattern')}, ${tempo()} BPM.` : '';
  const at = slots(), kept = [0, 1, 2].filter((s) => state.base && hasProject(state.base, s) && s !== at[0]);
  $('#save-note').textContent = r.count ? `The song goes into ${r.projects.length > 1 ? 'projects' : 'project'} ${list(r.projects.map((_, i) => at[i] + 1))}.${kept.length ? ` ${kept.length > 1 ? 'Projects' : 'Project'} ${list(kept.map((s) => s + 1))} ${kept.length > 1 ? 'stay' : 'stays'} as in ${state.baseName}.` : ''}` : '';
  renderMap(barOf);
}

const roll = (pat, drums, len) => {
  const ns = pat.steps.flatMap((s, i) => (s ? (drums ? s.keys : s.notes).map((n) => [i, n, drums ? 0.6 : Math.min(len - i, (s.len <= 64 ? s.len : (s.len - 48) * 4) / 4)]) : []));
  const lo = Math.min(...ns.map((n) => n[1])), hi = Math.max(...ns.map((n) => n[1])), y = (n) => (hi === lo ? 10 : 18 - ((n - lo) / (hi - lo)) * 16).toFixed(1);
  return `<svg viewBox="0 0 ${len} 20" preserveAspectRatio="none" aria-hidden="true"><path d="${ns.map(([i, n, l]) => `M${i} ${y(n)}h${Math.max(0.5, l - 0.15).toFixed(2)}`).join('')}"/></svg>`;
};
function renderMap(barOf) {
  const { r } = state, map = $('#map');
  map.hidden = !r.count;
  if (!r.count) return;
  const cols = r.projects.flatMap((p, i) => p.play.map((row, b) => ({ row, p, i, b, at: p.from + b }))), rows = ROWS.map((_, t) => t).filter((t) => r.notes[t]);
  const at = slots();
  let h = '<span class="lab">Bar</span>' + cols.map((c) => `<span class="top${c.b ? '' : ' proj'}" data-at="${c.at}">${barOf(c.at)}${c.b || r.projects.length < 2 ? '' : ` · project ${at[c.i] + 1}`}</span>`).join('');
  for (const t of rows) {
    h += `<span class="lab" title="${esc(t < SYNTHS ? state.gm.sounds[programOf(t)].name : ROWS[t])}">${ROWS[t]}</span>`;
    h += cols.map((c) => { const n = c.row[t]; return `<button type="button" tabindex="-1" data-at="${c.at}" style="--c:var(${COLOURS[t]})"${n < 0 ? '' : ' class="on"'} title="${n < 0 ? 'Silent' : `Pattern ${n + 1}`}, from bar ${barOf(c.at)}">${n < 0 ? '' : `<b>${n + 1}</b>${roll(c.p.pats[t][n], t >= SYNTHS, r.perBlock)}`}</button>`; }).join('');
  }
  map.innerHTML = `<div class="m2mt-grid" style="--n:${cols.length}">${h}</div>`;
}
function playFrom(at) {
  let now = -1;
  playMade($('#play'), fromBlock(state.r, at), (b) => {
    if (b === now) return;
    now = b;
    document.querySelectorAll('#map .now').forEach((e) => e.classList.remove('now'));
    const cells = document.querySelectorAll(`#map [data-at="${b}"]`), map = $('#map');
    cells.forEach((e) => e.classList.add('now'));
    if (cells[0]) { const x = cells[0].offsetLeft, w = cells[0].offsetWidth; if (x - 110 < map.scrollLeft || x + w > map.scrollLeft + map.clientWidth) map.scrollLeft = x - 110; }
  });
}
$('#play').addEventListener('click', () => { if (lit === $('#play')) stopAll(); else playFrom(0); });
$('#map').addEventListener('click', (ev) => { const b = ev.target.closest('[data-at]'); if (b) playFrom(+b.dataset.at); });

// ---------- step 5: save ----------
let built = null;
$('#build').addEventListener('click', async () => {
  const { r, song } = state;
  if (!song || !r?.count) return;
  $('#build').disabled = true;
  say('#build-status', 'Making the file…');
  try {
    const { file, mtx, freed, songs, at } = await made(r);
    if (state.r !== r) { say('#build-status', ''); return; }     // (something was changed meanwhile)
    const name = `${(state.base ? `${state.baseName} + ${state.name}` : state.name).replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'song'}.mtxpack`;
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([file], { type: 'application/octet-stream' })), download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    built = { mtx, made: songs, name: name.replace(/\.mtxpack$/, ''), songs: { ...state.songs, ...Object.fromEntries(at.map((s) => [s, state.name])) } };
    say('#build-status', `Saved ${name} (${Math.round(file.length / 1024)} KB). The FM-1 opens project ${at[0] + 1} first.${freed.length ? ` To make room for the drums, samples that nothing played were taken out: ${list([...new Set(freed)])}.` : ''}`);
    $('#another').hidden = [0, 1, 2].every((s) => hasProject(mtx, s));
  } catch (e) { fail('#build-status', `Couldn't make the file: ${e.message}`); } finally { $('#build').disabled = !state.r?.count; }
});
$('#another').addEventListener('click', () => {
  stopAll();
  state.songs = built.songs; state.made = built.made; state.song = null;
  setBase(built.mtx, built.name);
  document.querySelectorAll('.after-load').forEach((e) => { e.hidden = true; });
  $('#source').innerHTML = ''; $('#drop').classList.remove('done');
  say('#load-status', 'Now load the next MIDI file.');
  say('#base-status', `Adding to ${built.name}: ${Object.entries(built.songs).map(([s, n]) => `project ${+s + 1} is ${n}`).join(', ')}.`);
  loaded('#drop-base', `${built.name}.mtxpack`);
  $('#step-load').scrollIntoView({ block: 'start' });
});
