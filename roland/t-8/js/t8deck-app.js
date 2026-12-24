// t8DECK: make and edit a full set of Roland T-8 patterns in the browser, from 64 blank patterns or
// from the user's T-8 BACKUP folder, and download them for the T-8's RESTORE drive. Drums on a step
// grid, bass on a piano roll. Shares MIDI2t8's file code (m2t8-core.js), player (t8-play.js) and
// pattern pickers (js/patview.js).
import { writeZip } from '../../../novation/circuit/js/vendor/zip.js';
import { startPicker } from '../../../js/patview.js?v=20261212dk';
import { blankPat, patFromPrm, writePat, readBackup, slotName, slotPath, STEPS, SLOTS } from './m2t8-core.js?v=20261212dk';
import { createPlayer } from './t8-play.js?v=20261212dk';

const VERSION = '0.1.1';
const $ = (s) => document.querySelector(s);
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (n) => `${NOTE[n % 12]}${Math.floor(n / 12) - 1}`;
const LO = 12, HI = 72;                                   // the T-8 bass range (C0 to C5)
const ROWS = [['AC', 'AC'], ['BD', 'BD'], ['SD', 'SD'], ['LT', 'Tom'], ['HT', 'Clap'], ['CH', 'CH'], ['OH', 'OH']];
const clone = (p) => JSON.parse(JSON.stringify(p));
$('#version').textContent = `v${VERSION}`;

const state = { pats: [], backup: null, dirty: new Set(), undo: [], clip: null, from: 'blank' };
const hasNotes = (p) => p.rhythm.some((r) => ROWS.some(([k]) => r[k])) || p.bass.some((b) => b.state === 1);
const pick = startPicker($('#bank'), $('#num'), () => { renderAll(); if (player.looping >= 0) loop(); });
const pat = () => state.pats[pick.value];
const marks = () => state.pats.map((p) => (hasNotes(p) ? '•' : ''));

function start(backup) {
  player.stop();
  state.backup = backup;
  state.pats = Array.from({ length: SLOTS }, (_, i) => (backup ? patFromPrm(i, backup.get(slotPath('rhythm', i)), backup.get(slotPath('bass', i))) : blankPat(i)));
  state.dirty.clear(); state.undo = [];
  pick.fill(marks(), pick.value);
  $('#save-note').innerHTML = backup
    ? 'You started from <b>your T-8 backup</b>: the download holds all 64 patterns, the ones you didn\'t touch exactly as they were in the backup.'
    : 'You started with <b>64 blank patterns</b>: the download holds all 64, so restoring it replaces <b>every</b> pattern on the T-8.';
  renderAll();
}

// ---------- start from ----------
$('#backup').addEventListener('change', async (ev) => {
  const m = await readBackup(ev.target.files);
  ev.target.value = '';
  if (!m.size) { $('#start-status').textContent = 'No T-8 pattern files found in that folder. Pick the BACKUP folder itself.'; return; }
  const missing = SLOTS * 2 - m.size;
  start(m);
  const n = state.pats.filter(hasNotes).length;
  $('#start-status').textContent = `Backup loaded: ${n} of 64 patterns hold notes (marked • in the pattern list)${missing > 0 ? `; ${missing} files were missing and start blank` : ''}.`;
});
$('#blank').addEventListener('click', () => {
  if (state.dirty.size && !confirm('Start again with 64 blank patterns? Your edits will be lost.')) return;
  start(null);
  $('#start-status').textContent = '64 blank patterns.';
});

// ---------- editing ----------
function before() {
  const p = pat();
  state.undo.push({ slot: p.slot, p: clone(p) });
  if (state.undo.length > 200) state.undo.shift();
}
function changed() {
  state.dirty.add(pick.value);
  const m = marks(); pick.fill(m, pick.value);
  renderAll();
}
$('#undo').addEventListener('click', () => {
  const u = state.undo.pop(); if (!u) return;
  state.pats[u.slot] = u.p; state.dirty.add(u.slot);
  pick.fill(marks(), u.slot);
  renderAll();
});
$('#clear').addEventListener('click', () => {
  before(); const p = pat();
  p.rhythm = p.rhythm.map(() => ({}));
  p.bass = p.bass.map((b) => ({ state: 0, note: b.note }));
  changed();
});
$('#copy').addEventListener('click', () => { state.clip = clone(pat()); $('#paste').disabled = false; $('#ed-status').textContent = `Copied ${slotName(pick.value)}.`; });
$('#paste').addEventListener('click', () => {
  if (!state.clip) return; before();
  state.pats[pick.value] = { ...clone(state.clip), slot: pick.value };
  $('#ed-status').textContent = `Pasted into ${slotName(pick.value)}.`;
  changed();
});
const LENS = Array.from({ length: STEPS }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join('');
$('#dlen').innerHTML = LENS; $('#blen').innerHTML = LENS;
$('#dlen').addEventListener('change', () => { before(); pat().length = +$('#dlen').value; changed(); });
$('#blen').addEventListener('change', () => { before(); pat().blen = +$('#blen').value; changed(); });
$('#shuffle').addEventListener('change', () => { before(); pat().shuffle = Math.max(0, Math.min(100, Math.round(+$('#shuffle').value || 0))); changed(); });

// Drum grid: a click turns a step on at the velocity picked, or off.
function renderDrums() {
  const p = pat(), n = p.length;
  let g = '<b></b>';
  for (let s = 0; s < n; s++) g += `<u class="${s % 4 ? '' : 'beat'}">${s + 1}</u>`;
  for (const [k, label] of ROWS) {
    g += `<b>${label}</b>`;
    for (let s = 0; s < n; s++) {
      const c = p.rhythm[s][k];
      g += `<button type="button" data-k="${k}" data-s="${s}" class="${c ? (k === 'AC' ? 'ac' : 'on') : ''}${s % 4 ? '' : ' beat'}" title="${label} step ${s + 1}${c && k !== 'AC' ? `, velocity ${c.vel}` : ''}" aria-pressed="${!!c}">${c && k !== 'AC' ? (c.vel >= 10 ? 'A' : c.vel) : ''}</button>`;
    }
  }
  const el = $('#drums'); el.style.setProperty('--n', n); el.innerHTML = g;
}
$('#drums').addEventListener('click', (ev) => {
  const b = ev.target.closest('button'); if (!b) return;
  before();
  const row = pat().rhythm[+b.dataset.s], k = b.dataset.k;
  if (row[k]) delete row[k]; else row[k] = { vel: k === 'AC' ? 7 : +$('#vel').value };
  changed();
});

// Bass piano roll: rows are notes (C5 at the top), columns are steps. A note is a start step
// (state 1) and the ties after it (state 2).
const noteAt = (p, s) => {                                 // the start step of the note sounding at s, or -1
  for (let i = s; i >= 0; i--) { const b = p.bass[i]; if (b.state === 1) return i; if (b.state !== 2) return -1; }
  return -1;
};
const endOf = (p, st) => { let e = st; while (e + 1 < p.blen && p.bass[e + 1].state === 2) e++; return e; };

function renderRoll() {
  const p = pat(), n = p.blen;
  const owner = []; for (let s = 0; s < n; s++) owner[s] = noteAt(p, s);
  let g = '<b class="hd"></b>';
  for (let s = 0; s < n; s++) g += `<u class="hd${s % 4 ? '' : ' beat'}" data-s="${s}">${s + 1}</u>`;
  for (let note = HI; note >= LO; note--) {
    const black = NOTE[note % 12].includes('#');
    g += `<b class="${note % 12 ? '' : 'oct'}${black ? ' blk' : ''}">${noteName(note)}</b>`;
    for (let s = 0; s < n; s++) {
      const o = owner[s], on = o >= 0 && p.bass[o].note === note;
      let cls = black ? 'blk' : '';
      if (s % 4 === 0) cls += ' beat';
      if (on) cls += o === s ? ' n' : ' t';
      if (on && o === s && p.bass[o].accent) cls += ' acc';
      if (on && p.bass[s].slide) cls += ' sld';
      if (on && s < n - 1 && owner[s + 1] === o) cls += ' cont';
      g += `<i data-s="${s}" data-n="${note}" class="${cls}"></i>`;
    }
  }
  for (const [k, label, ok] of [['accent', 'Accent', (b) => b.state === 1], ['slide', 'Slide', (b) => b.state !== 0]]) {
    g += `<b class="ft" data-lane="${k}">${label}</b>`;
    for (let s = 0; s < n; s++) {
      const b = p.bass[s];
      g += `<button type="button" class="ft${b[k] && ok(b) ? ' on' : ''}${s % 4 ? '' : ' beat'}" data-lane="${k}" data-s="${s}" ${ok(b) ? '' : 'disabled'} title="${label} on step ${s + 1}" aria-pressed="${!!(b[k] && ok(b))}"></button>`;
    }
  }
  const el = $('#roll');
  el.style.setProperty('--n', n); el.innerHTML = g;
}
function scrollRollTo(p) {
  const notes = p.bass.slice(0, p.blen).filter((b) => b.state === 1).map((b) => b.note);
  const mid = notes.length ? (Math.min(...notes) + Math.max(...notes)) / 2 : 36;
  const box = $('#rollbox'), row = box.querySelector(`i[data-n="${Math.round(mid)}"]`);
  if (row) box.scrollTop = row.offsetTop - box.clientHeight / 2;
}

// Pointer: press on an empty cell to add a note there and drag right to hold it (ties); press
// on a note's start and let go to delete it, or drag to change its length; press in another row
// on a note's start to change its pitch.
let drag = null;
const cellAt = (ev) => document.elementFromPoint(ev.clientX, ev.clientY)?.closest('#roll [data-s]');
function stretch(p, st, e) {
  const old = endOf(p, st);
  for (let s = st + 1; s <= Math.max(old, e); s++) {
    if (s <= e) p.bass[s] = { state: 2, note: p.bass[s].note, slide: s <= old ? p.bass[s].slide : false };
    else p.bass[s] = { state: 0, note: p.bass[s].note };
  }
  if (e < old && p.bass[e].slide && p.bass[e + 1]?.state !== 1) p.bass[e].slide = false;
}
$('#roll').addEventListener('pointerdown', (ev) => {
  const c = ev.target.closest('i[data-s]'); if (!c || ev.button) return;
  ev.preventDefault();
  const p = pat(), s = +c.dataset.s, note = +c.dataset.n;
  before();
  const o = noteAt(p, s);
  if (o >= 0 && p.bass[o].note === note) {
    drag = { st: o, del: o === s, moved: false };
    if (o !== s) { stretch(p, o, s); drag.moved = true; }
  } else {
    if (p.bass[s].state === 1) p.bass[s].note = note;     // same step, other row: new pitch
    else {
      p.bass[s] = { state: 1, note, accent: false, slide: false };
      if (p.bass[s + 1]?.state === 2 && noteAt(p, s + 1) === s) stretch(p, s, s);   // don't take over the old note's ties
    }
    drag = { st: s, del: false, moved: true };
    player.blip(note);
  }
  $('#roll').setPointerCapture(ev.pointerId);
  state.dirty.add(pick.value); renderRoll();
});
$('#roll').addEventListener('pointermove', (ev) => {
  if (!drag) return;
  const c = cellAt(ev); if (!c) return;
  const p = pat(), e = Math.max(drag.st, Math.min(p.blen - 1, +c.dataset.s));
  if (e === endOf(p, drag.st)) return;
  stretch(p, drag.st, e); drag.moved = true; renderRoll();
});
const endDrag = () => {
  if (!drag) return;
  const p = pat();
  if (drag.del && !drag.moved) {
    const e = endOf(p, drag.st);
    for (let s = drag.st; s <= e; s++) p.bass[s] = { state: 0, note: p.bass[s].note };
  }
  drag = null; changed();
};
$('#roll').addEventListener('pointerup', endDrag);
$('#roll').addEventListener('pointercancel', endDrag);
$('#roll').addEventListener('click', (ev) => {
  const b = ev.target.closest('button[data-lane]'); if (!b) return;
  before();
  const st = pat().bass[+b.dataset.s]; st[b.dataset.lane] = !st[b.dataset.lane];
  changed();
});

function renderAll() {
  const p = pat(); if (!p) return;
  $('#dlen').value = String(p.length); $('#blen').value = String(p.blen); $('#shuffle').value = String(p.shuffle);
  $('#undo').disabled = !state.undo.length;
  $('#slot-name').textContent = slotName(p.slot);
  const keep = $('#rollbox').scrollTop, same = renderAll.last === p.slot;
  renderDrums(); renderRoll();
  if (same) $('#rollbox').scrollTop = keep; else scrollRollTo(p);
  renderAll.last = p.slot;
  $('#dirty-count').textContent = state.dirty.size ? `${state.dirty.size} pattern${state.dirty.size === 1 ? '' : 's'} changed.` : 'No patterns changed yet.';
}

// ---------- play ----------
const tempo = () => Math.max(40, Math.min(300, +$('#tempo').value || 120));
const player = createPlayer({
  pats: () => state.pats, tempo,
  onStep(pi, s) {
    if (pi !== pick.value) { if (!$('#follow').checked) return; pick.fill(marks(), pi); renderAll(); }
    document.querySelectorAll('#drums button.play, #roll .play').forEach((e) => e.classList.remove('play'));
    document.querySelectorAll(`#drums button[data-s="${s}"]`).forEach((e) => e.classList.add('play'));
    const p = pat(), bs = s % p.blen;
    document.querySelectorAll(`#roll [data-s="${bs}"]`).forEach((e) => e.classList.add('play'));
  },
  onStop() {
    document.querySelectorAll('.play').forEach((e) => e.classList.remove('play'));
    $('#play').setAttribute('aria-pressed', 'false'); $('#play-on').setAttribute('aria-pressed', 'false');
  },
});
const loop = () => { player.stop(); player.play(pick.value, true); $('#play').setAttribute('aria-pressed', 'true'); };
$('#play').addEventListener('click', loop);
$('#play-on').addEventListener('click', () => { player.stop(); player.play(pick.value); $('#play-on').setAttribute('aria-pressed', 'true'); });
$('#stop').addEventListener('click', () => player.stop());

// ---------- download ----------
$('#build').addEventListener('click', () => {
  const enc = new TextEncoder(), list = [];
  for (const p of state.pats) {
    const keep = state.backup && !state.dirty.has(p.slot);
    const w = keep ? null : writePat(p);
    for (const kind of ['bass', 'rhythm']) {
      const path = slotPath(kind, p.slot);
      const text = keep && state.backup.has(path) ? state.backup.get(path) : (w ?? writePat(p))[kind];
      list.push({ name: path, data: enc.encode(text) });
    }
  }
  list.sort((a, b) => a.name.localeCompare(b.name));
  const blob = writeZip(list);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 't8DECK patterns.zip';
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  $('#build-status').textContent = `Saved all 64 patterns (${list.length} files, ${state.dirty.size} changed).`;
});

start(null);
