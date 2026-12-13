// MIDI2t8 page: a Standard MIDI File -> Roland T-8 pattern files (zip with BASS/ and RHYTHM/ for
// the T-8's RESTORE drive), merged over the user's backup when one is added. Writer and arranger:
// roland/t-8/js/m2t8-core.js (also run by roland/t-8/tests/m2t8_check.mjs).
import { parseMidi, GM_NAMES } from '../../../novation/circuit/js/midifile.js';
import { writeZip } from '../../../novation/circuit/js/vendor/zip.js';
import { setupMode } from '../../../novation/circuit/js/mode.js';
import { patternPicker, viewSwitch, patternFollower, startPicker } from '../../../js/patview.js?v=20261212bk';
import { createPlayer } from './t8-play.js?v=20261213ed';
import { arrange, autoGrid, stepsPerBar, defaultPicks, drumNotes, files, slotHasNotes, slotName, slotPath, DRUM_MAP, VOICE_NAMES, SLOTS, VERSION } from './m2t8-core.js?v=20261213ed';
setupMode('m2t8');

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const state = { song: null, file: '', drums: [], bass: '', map: {}, r: null, backup: null, orig: {}, edStep: 0, undo: [], clip: null };
$('#version').textContent = `v${VERSION}`;
const startPick = startPicker($('#start-bank'), $('#start-num'), () => { if (state.song) update(); });
startPick.fill(Array(SLOTS).fill(''));
const showSteps = (on) => document.querySelectorAll('.after-load').forEach((e) => { e.hidden = !on; });

// GM drum names for notes 35-81.
const DRUM_NAMES = ['Acoustic Bass Drum', 'Bass Drum 1', 'Side Stick', 'Acoustic Snare', 'Hand Clap', 'Electric Snare', 'Low Floor Tom', 'Closed Hi-Hat', 'High Floor Tom', 'Pedal Hi-Hat', 'Low Tom', 'Open Hi-Hat', 'Low-Mid Tom', 'Hi-Mid Tom', 'Crash Cymbal 1', 'High Tom', 'Ride Cymbal 1', 'Chinese Cymbal', 'Ride Bell', 'Tambourine', 'Splash Cymbal', 'Cowbell', 'Crash Cymbal 2', 'Vibraslap', 'Ride Cymbal 2', 'Hi Bongo', 'Low Bongo', 'Mute Hi Conga', 'Open Hi Conga', 'Low Conga', 'High Timbale', 'Low Timbale', 'High Agogo', 'Low Agogo', 'Cabasa', 'Maracas', 'Short Whistle', 'Long Whistle', 'Short Guiro', 'Long Guiro', 'Claves', 'Hi Wood Block', 'Low Wood Block', 'Mute Cuica', 'Open Cuica', 'Mute Triangle', 'Open Triangle'];
const drumName = (n) => DRUM_NAMES[n - 35] ?? `Note ${n}`;
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (n) => `${NOTE[n % 12]}${Math.floor(n / 12) - 1}`;

// ---------- Step 1: the MIDI file ----------
const drop = $('#drop');
['dragover', 'dragenter'].forEach((e) => drop.addEventListener(e, (ev) => { ev.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((e) => drop.addEventListener(e, () => drop.classList.remove('over')));
drop.addEventListener('drop', (ev) => { ev.preventDefault(); if (ev.dataTransfer.files[0]) load(ev.dataTransfer.files[0]); });
$('#file').addEventListener('change', (ev) => { if (ev.target.files[0]) load(ev.target.files[0]); });

async function load(file) {
  stop();
  $('#load-status').textContent = `Reading ${file.name}…`;
  try {
    const song = parseMidi(await file.arrayBuffer());
    if (!song.sources.some((s) => s.notes.length)) throw new Error('This MIDI file has no notes.');
    Object.assign(state, { song, file: file.name, map: {}, ...defaultPicks(song) });
    $('#load-status').textContent = '';
    const sig = `${song.timeSig.num}/${song.timeSig.den}`;
    const bars = Math.ceil(song.lengthTicks / (song.ppq * 4 * song.timeSig.num / song.timeSig.den));
    $('#grid').value = String(autoGrid(song));
    lengthLabels();
    $('#source').innerHTML = `<dl class="r2e-summary"><dt>File</dt><dd>${esc(file.name)}</dd>
      <dt>Tempo</dt><dd>${song.tempo.toFixed(1)} BPM</dd><dt>Length</dt><dd>${bars} bars of ${sig}</dd>
      <dt>Parts</dt><dd>${song.sources.filter((s) => s.notes.length).length}</dd></dl>`;
    renderParts();
    showSteps(true);
  } catch (e) {
    $('#load-status').textContent = `Couldn't read ${file.name}: ${e.message}`;
    showSteps(false);
  }
}

// ---------- Step 2: parts ----------
function renderParts() {
  const rows = state.song.sources.filter((s) => s.notes.length).map((s) => {
    const role = state.drums.includes(s.id) ? 'DR' : state.bass === s.id ? 'BS' : 'OFF';
    const btn = (r, label, title) => `<button type="button" class="role" data-id="${s.id}" data-role="${r}" aria-pressed="${role === r}" title="${title}">${label}</button>`;
    const range = s.isDrum ? '' : `${noteName(s.range[0])}–${noteName(s.range[1])}`;
    return `<tr><td>${esc(s.name)}</td>
      <td class="c-roles"><div class="roles">${btn('BS', 'Bass', 'Play this part on the T-8 bass')}${btn('DR', 'Drums', 'Play this part on the T-8 drums')}${btn('OFF', 'Off', 'Leave this part out')}</div></td>
      <td>${s.channel + 1}</td><td>${esc(s.isDrum ? 'Drums' : GM_NAMES[s.program] ?? '')}</td><td class="c-num">${s.notes.length}</td><td>${range}</td></tr>`;
  });
  $('#parts tbody').innerHTML = rows.join('');
  renderDrums();
}
$('#parts').addEventListener('click', (ev) => {
  const b = ev.target.closest('.role'); if (!b) return;
  const { id, role } = b.dataset;
  state.drums = state.drums.filter((d) => d !== id);
  if (state.bass === id) state.bass = '';
  if (role === 'DR') state.drums.push(id);
  if (role === 'BS') state.bass = id;                      // one bass part: the old one goes off
  renderParts();
});

// ---------- Step 3: drum sounds ----------
const VOICES = ['BD', 'SD', 'LT', 'HT', 'CH', 'OH'];
function renderDrums() {
  const used = drumNotes(state.song, state.drums);
  $('#drummap tbody').innerHTML = used.length ? used.map(({ note, count }) => {
    const v = note in state.map ? state.map[note] : DRUM_MAP[note] ?? '';
    const opts = VOICES.map((k) => `<option value="${k}"${k === v ? ' selected' : ''}>${VOICE_NAMES[k]}</option>`).join('');
    return `<tr><td>${note} ${esc(drumName(note))}</td><td class="c-num">${count}</td>
      <td><select data-note="${note}">${opts}<option value=""${v ? '' : ' selected'}>Leave out</option></select></td></tr>`;
  }).join('') : '<tr><td colspan="3">No part is marked Drums.</td></tr>';
  update();
}
$('#drummap').addEventListener('change', (ev) => { const s = ev.target.closest('select'); if (!s) return; state.map[s.dataset.note] = s.value; update(); });

// ---------- Step 4: arrange and preview ----------
// Pattern length in bars; the labels give the steps for this song's meter and step size.
function lengthLabels() {
  const spb = stepsPerBar(state.song, +$('#grid').value) || 16;
  for (const o of $('#bars').options) {
    const n = +o.value * spb;
    o.textContent = `${o.value} bar${o.value > 1 ? 's' : ''} (${n} steps)`;
    o.disabled = n > 32;
  }
  if ($('#bars').selectedOptions[0]?.disabled) $('#bars').value = '1';
}
$('#grid').addEventListener('change', () => { lengthLabels(); update(); });
['bars', 'frombar', 'shuffle'].forEach((id) => $('#' + id).addEventListener('change', update));
const opts = () => ({ drums: state.drums, bass: state.bass, map: state.map, start: startPick.value, bars: +$('#bars').value, grid: +$('#grid').value, fromBar: Math.max(1, +$('#frombar').value || 1) });
const shuffle = () => Math.max(0, Math.min(100, Math.round(+$('#shuffle').value || 0)));

function update() {
  stop();
  const r = state.r = arrange(state.song, opts());
  state.orig = {}; state.undo = [];                          // a rebuild drops hand edits
  const over = state.backup ? r.pats.filter((p) => slotHasNotes(state.backup, p.slot)).map((p) => slotName(p.slot)) : [];
  const warn = [...r.warn];
  if (over.length) warn.unshift(`${over.length === 1 ? 'Pattern' : 'Patterns'} ${over.join(', ')} in your backup already ${over.length === 1 ? 'holds' : 'hold'} notes: the new ${over.length === 1 ? 'pattern replaces it' : 'patterns replace them'}.`);
  $('#warnings').innerHTML = warn.map((w) => `<li>${esc(w)}</li>`).join('');
  renderPats();
  $('#first-slot').textContent = r.pats.length ? `${slotName(r.pats[0].slot)} to ${slotName(r.pats.at(-1).slot)}` : '';
  $('#tempo-note').textContent = `${Math.round(r.tempo)} BPM for this song${r.grid === 8 ? ' (steps are 8ths)' : ''}`;
  $('#play-status').textContent = `${r.pats.length} pattern${r.pats.length === 1 ? '' : 's'}, ${r.drumHits} drum hits, ${r.bassNotes} bass notes.`;
  renderEditPicker();
}

const ROWS = [['AC', 'AC'], ['BD', 'BD'], ['SD', 'SD'], ['LT', 'Tom'], ['HT', 'Clp'], ['CH', 'CH'], ['OH', 'OH']];
function renderPats() {
  const r = state.r;
  $('#pats').innerHTML = r.pats.map((p, i) => {
    let g = '';
    for (const [k, label] of ROWS) {
      g += `<b>${label}</b>`;
      for (let s = 0; s < p.length; s++) g += `<i data-s="${s}" class="${p.rhythm[s][k] ? (k === 'AC' ? 'ac' : 'on') : ''}"></i>`;
    }
    g += '<b>Bass</b>';
    for (let s = 0; s < p.length; s++) { const b = p.bass[s]; g += `<i data-s="${s}" class="${b.state === 1 ? 'bs' : b.state === 2 ? 'tie' : ''}" title="${b.state === 1 ? noteName(b.note) : ''}"></i>`; }
    const bar = (opts().fromBar - 1) + i * r.bars + 1;
    const ed = state.orig[p.slot] ? ' <em class="t8-edited">edited</em>' : '';
    return `<div class="t8-pat" data-i="${i}"><h4><button type="button" class="t8-mini" data-i="${i}" aria-pressed="false" title="Play this pattern">▶</button>${slotName(p.slot)}${ed} <span>bar ${bar}</span></h4><div class="t8-grid" style="--n:${p.length}">${g}</div></div>`;
  }).join('');
}

// ---------- Advanced: edit a pattern by hand ----------
const clone = (p) => JSON.parse(JSON.stringify(p));
// Pattern views: "Edit single pattern" (always) and "View all patterns" (Advanced only).
const picker = patternPicker($('#ed-bank'), $('#ed-num'), () => { state.edStep = 0; renderEditor(); if (player.looping >= 0) edLoop(); });
const views = viewSwitch($('#views'));
const follow = patternFollower(views, picker);   // the view keeps up with the pattern playing
const editPat = () => state.r?.pats.find((p) => p.slot === picker.slot());
function renderEditPicker() {
  if (!state.r) return;
  picker.set(state.r.pats.map((p) => p.slot));
  state.edStep = 0;
  renderEditor();
}

function renderEditor() {
  const p = editPat();
  if (!p) { $('#ed-grid').innerHTML = ''; return; }
  let g = '<b></b>';
  for (let s = 0; s < p.length; s++) g += `<u class="${s % 4 ? '' : 'beat'}">${s + 1}</u>`;
  for (const [k, label] of ROWS) {
    g += `<b>${label}</b>`;
    for (let s = 0; s < p.length; s++) {
      const c = p.rhythm[s][k];
      g += `<button type="button" data-k="${k}" data-s="${s}" class="${c ? (k === 'AC' ? 'ac' : 'on') : ''}${s % 4 ? '' : ' beat'}" title="${label} step ${s + 1}${c && k !== 'AC' ? `, velocity ${c.vel}` : ''}" aria-pressed="${!!c}">${c && k !== 'AC' ? (c.vel >= 10 ? 'A' : c.vel) : ''}</button>`;
    }
  }
  g += '<b>Bass</b>';
  for (let s = 0; s < p.length; s++) {
    const b = p.bass[s];
    g += `<button type="button" data-k="BS" data-s="${s}" class="${b.state === 1 ? 'bs' : b.state === 2 ? 'tie' : ''}${s === state.edStep ? ' sel' : ''}${s % 4 ? '' : ' beat'}" title="Bass step ${s + 1}">${b.state === 1 ? noteName(b.note).replace('#', '♯') : b.state === 2 ? '–' : ''}${b.accent ? '!' : ''}${b.slide ? '/' : ''}</button>`;
  }
  $('#ed-grid').style.setProperty('--n', p.length);
  $('#ed-grid').innerHTML = g;
  const b = p.bass[state.edStep] ?? { state: 0 };
  $('#ed-step').textContent = `step ${state.edStep + 1}`;
  $('#ed-state').value = String(b.state);
  $('#ed-note').value = String(b.state === 1 ? b.note : lastNote(p, state.edStep));
  $('#ed-note').disabled = b.state !== 1;
  $('#ed-accent').checked = !!b.accent; $('#ed-accent').disabled = b.state !== 1;
  $('#ed-slide').checked = !!b.slide; $('#ed-slide').disabled = b.state === 0;
  $('#ed-reset').disabled = !state.orig[p.slot];
  $('#ed-undo').disabled = !state.undo.length;
}
const lastNote = (p, s) => { for (let i = s; i >= 0; i--) if (p.bass[i].state === 1) return p.bass[i].note; return 36; };
$('#ed-note').innerHTML = Array.from({ length: 61 }, (_, i) => `<option value="${i + 12}">${noteName(i + 12)}</option>`).join('');

// Changes only touch the pattern objects, so a running preview picks them up on its next pass.
function changed(p, before) {
  if (!state.orig[p.slot]) state.orig[p.slot] = before;
  state.undo.push({ slot: p.slot, p: before });
  if (state.undo.length > 200) state.undo.shift();
  renderPats(); renderEditor();
}

$('#ed-grid').addEventListener('click', (ev) => {
  const btn = ev.target.closest('button'); const p = editPat(); if (!btn || !p) return;
  const before = clone(p), s = +btn.dataset.s, k = btn.dataset.k;
  if (k === 'BS') {
    if (s === state.edStep) {                                // second click: off -> note -> tie -> off
      const b = p.bass[s];
      p.bass[s] = b.state === 0 ? { state: 1, note: lastNote(p, s) } : b.state === 1 ? { state: 2 } : { state: 0 };
      changed(p, before);
    } else { state.edStep = s; renderEditor(); }
    return;
  }
  const row = p.rhythm[s];
  if (row[k]) delete row[k]; else row[k] = { vel: k === 'AC' ? 7 : +$('#ed-vel').value };
  changed(p, before);
});
$('#ed-state').addEventListener('change', () => {
  const p = editPat(); if (!p) return; const before = clone(p), s = state.edStep, v = +$('#ed-state').value;
  p.bass[s] = v === 1 ? { state: 1, note: lastNote(p, s) } : { state: v };
  changed(p, before);
});
$('#ed-note').addEventListener('change', () => { const p = editPat(); if (!p) return; const before = clone(p); p.bass[state.edStep].note = +$('#ed-note').value; changed(p, before); });
$('#ed-accent').addEventListener('change', () => { const p = editPat(); if (!p) return; const before = clone(p); p.bass[state.edStep].accent = $('#ed-accent').checked; changed(p, before); });
$('#ed-slide').addEventListener('change', () => { const p = editPat(); if (!p) return; const before = clone(p); p.bass[state.edStep].slide = $('#ed-slide').checked; changed(p, before); });
// Copy, Paste, Clear, Undo: the same bar as t8DECK. Undo steps back through every edit, in any
// pattern (it switches to that pattern); a rebuild empties it.
$('#ed-clear').addEventListener('click', () => {
  const p = editPat(); if (!p) return; const before = clone(p);
  p.rhythm = p.rhythm.map(() => ({})); p.bass = p.bass.map(() => ({ state: 0 }));
  changed(p, before);
});
$('#ed-copy').addEventListener('click', () => {
  const p = editPat(); if (!p) return;
  state.clip = clone(p); $('#ed-paste').disabled = false;
  $('#ed-status').textContent = `Copied ${slotName(p.slot)}.`;
});
$('#ed-paste').addEventListener('click', () => {
  const p = editPat(); if (!p || !state.clip) return; const before = clone(p);
  Object.assign(p, clone(state.clip), { slot: p.slot });
  $('#ed-status').textContent = `Pasted into ${slotName(p.slot)}.`;
  changed(p, before);
});
$('#ed-undo').addEventListener('click', () => {
  const u = state.undo.pop(); if (!u) return;
  const p = state.r?.pats.find((x) => x.slot === u.slot); if (!p) return;
  Object.assign(p, u.p);
  if (state.orig[p.slot] && JSON.stringify(p) === JSON.stringify(state.orig[p.slot])) delete state.orig[p.slot];
  if (picker.slot() !== p.slot) picker.select(p.slot);
  $('#ed-status').textContent = '';
  renderPats(); renderEditor();
});
$('#ed-reset').addEventListener('click', () => {
  const p = editPat(); if (!p || !state.orig[p.slot]) return;
  state.undo.push({ slot: p.slot, p: clone(p) });
  Object.assign(p, state.orig[p.slot]); delete state.orig[p.slot];
  renderPats(); renderEditor();
});
// Editor transport (as in t8DECK): Play loops the pattern being edited, Play on plays it and the
// patterns after it, Stop stops; picking another pattern while one loops moves the loop there.
// Follow (on by default) keeps the view on the pattern playing.
const edLoop = () => { const p = editPat(); if (p) play(state.r.pats.indexOf(p), true); };
$('#ed-play').addEventListener('click', edLoop);
$('#ed-playon').addEventListener('click', () => { const p = editPat(); if (p) play(state.r.pats.indexOf(p)); });
$('#ed-stop').addEventListener('click', stop);

// The preview player is t8DECK's (t8-play.js): it reads the pattern objects on every step, so
// edits are heard on the next pass.
const player = createPlayer({
  pats: () => state.r?.pats ?? [],
  tempo: () => state.r.tempo,
  onStep(pi, s) {
    const p = state.r.pats[pi]; if (!p) return;
    document.querySelectorAll('.t8-grid i.play, #ed-grid button.play').forEach((e) => e.classList.remove('play'));
    const el = document.querySelector(`.t8-pat[data-i="${pi}"]`);
    document.querySelectorAll('.t8-pat.now').forEach((e) => e !== el && e.classList.remove('now'));
    if ($('#ed-follow').checked) follow.at(pi, p.slot, el);
    if (el) { el.classList.add('now'); el.querySelectorAll(`i[data-s="${s}"]`).forEach((e) => e.classList.add('play')); }
    if (editPat() === p) document.querySelectorAll(`#ed-grid button[data-s="${s}"]`).forEach((e) => e.classList.add('play'));
  },
  onStop() {
    follow.reset();
    $('#play').textContent = 'Play preview';
    document.querySelectorAll('.t8-pat.now').forEach((e) => e.classList.remove('now'));
    document.querySelectorAll('.t8-grid i.play, #ed-grid button.play').forEach((e) => e.classList.remove('play'));
    $('#ed-play').setAttribute('aria-pressed', 'false'); $('#ed-playon').setAttribute('aria-pressed', 'false');
    document.querySelectorAll('.t8-mini[aria-pressed="true"]').forEach((e) => { e.setAttribute('aria-pressed', 'false'); e.textContent = '▶'; e.title = 'Play this pattern'; });
  },
});
function stop() { player.stop(); }
// Play from pattern `from` to the end, or (one) loop that pattern until stopped.
function play(from, one = false) {
  if (!state.r?.pats.length) return;
  player.stop(); player.play(from, one);
  $('#play').textContent = 'Stop';
  const ed = editPat() === state.r.pats[from];
  if (one) {
    const m = document.querySelector(`.t8-mini[data-i="${from}"]`);
    if (m) { m.setAttribute('aria-pressed', 'true'); m.textContent = '■'; m.title = 'Stop'; }
    if (ed) $('#ed-play').setAttribute('aria-pressed', 'true');
  } else if (ed) $('#ed-playon').setAttribute('aria-pressed', 'true');
}
$('#play').addEventListener('click', () => (player.playing ? stop() : play(0)));
$('#pats').addEventListener('click', (ev) => {
  const mini = ev.target.closest('.t8-mini');
  if (mini) { const i = +mini.dataset.i, was = player.looping === i; stop(); if (!was) play(i, true); return; }
  const p = ev.target.closest('.t8-pat'); if (p) play(+p.dataset.i);
});

// ---------- Step 1 (start from): a T-8 backup, or 64 blank patterns ----------
const useBackup = () => $('#use-backup').checked;
function startNote() {
  $('#backup-pick').hidden = !useBackup();
  $('#save-note').innerHTML = !useBackup()
    ? 'You started with <b>64 blank patterns</b>: the download holds all 64, the new ones and blank ones. Restoring it replaces <b>every</b> pattern on the T-8.'
    : state.backup ? 'You started from <b>your T-8 backup</b>: the download holds all 64 patterns, yours with the new ones in place.'
    : 'No backup added yet (step 1): the download holds only the new patterns.';
}
$('#use-backup').addEventListener('change', () => {
  if (!useBackup()) { state.backup = null; $('#backup').value = ''; $('#backup-status').textContent = 'No backup added.'; startPick.fill(Array(SLOTS).fill(''), startPick.value); }
  startNote(); if (state.song) update();
});
startNote();
$('#backup').addEventListener('change', async (ev) => {
  const m = new Map();
  for (const f of ev.target.files) {
    const k = (f.webkitRelativePath || f.name).match(/(BASS|RHYTHM)\/PTN_BANK0[1-4]\/T8_(BASS|RHYTHM)_PTN0[1-4]_\d\d\.PRM$/i);
    if (k) m.set(k[0].toUpperCase(), await f.text());
  }
  const want = Array.from({ length: SLOTS }, (_, i) => [slotPath('bass', i), slotPath('rhythm', i)]).flat();
  const missing = want.filter((p) => !m.has(p)).length;
  state.backup = m.size ? m : null;
  $('#backup-status').textContent = !m.size ? 'No T-8 pattern files found in that folder.'
    : missing ? `Backup added: ${m.size} pattern files (${missing} missing; those slots get only the new patterns).` : 'Backup added: all 64 patterns.';
  const marks = Array.from({ length: SLOTS }, (_, i) => (slotHasNotes(state.backup, i) ? '•' : ''));
  if (state.backup) $('#backup-status').textContent += ` ${marks.filter(Boolean).length} hold notes (marked • in the First pattern list).`;
  startPick.fill(marks, startPick.value);
  startNote(); if (state.song) update();
});

// ---------- Step 5: download ----------

$('#build').addEventListener('click', () => {
  const r = state.r; if (!r?.pats.length) return;
  const enc = new TextEncoder();
  const list = files(r, { shuffle: shuffle(), backup: state.backup, blank: !useBackup() });
  const blob = writeZip(list.map((f) => ({ name: f.name, data: enc.encode(f.text) })));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${state.file.replace(/\.(mid|midi|rmi|kar)$/i, '')} T-8.zip`;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  $('#build-status').textContent = `Saved ${list.length} pattern files (${r.pats.length} new).`;
});
