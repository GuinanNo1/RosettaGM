// t82MIDI page: a Roland T-8 BACKUP folder -> a Standard MIDI File of one pattern or a run of patterns.
// Reader and MIDI builder: roland/t-8/js/t2m-core.js (also run by roland/t-8/tests/t2m_check.mjs).
// Preview player shared with MIDI2t8 and t8DECK: roland/t-8/js/t8-play.js.
import { writeSMF } from '../../../novation/circuit/js/midiwrite.js';
import { GM_DRUMS } from '../../../novation/circuit/js/song.js';
import { startPicker } from '../../../js/patview.js?v=20261212bk';
import { createPlayer } from './t8-play.js?v=20261212t2m';
import { slotName, SLOTS } from './m2t8-core.js?v=20261212t8g';
import { readBackupFiles, decode, unrolled, toSong, VOICES, VOICE_NAMES, GM_NOTE, VERSION } from './t2m-core.js?v=20261212t2m';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const state = { all: null, pats: [], view: [], map: { ...GM_NOTE }, r: null };
$('#version').textContent = `v${VERSION}`;
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (n) => `${NOTE[n % 12]}${Math.floor(n / 12) - 1}`;
$('#repeats').innerHTML = Array.from({ length: 16 }, (_, i) => `<option value="${i + 1}">${i + 1} time${i ? 's' : ''}</option>`).join('');

// ---------- Step 1: the backup ----------
$('#backup').addEventListener('change', async (ev) => {
  stop();
  const m = await readBackupFiles(ev.target.files);
  if (!m.size) {
    $('#backup-status').textContent = 'No T-8 pattern files found in that folder. Pick the BACKUP folder from the T-8 drive (it holds BASS and RHYTHM).';
    document.querySelectorAll('.after-load').forEach((e) => { e.hidden = true; });
    return;
  }
  state.all = decode(m);
  const used = state.all.filter((p) => p.used);
  const missing = SLOTS * 2 - m.size;
  $('#backup-status').textContent = `Loaded ${m.size} pattern files${missing ? ` (${missing} missing)` : ''}: ${used.length} of 64 patterns hold notes.`;
  const marks = state.all.map((p) => (p.used ? '•' : ''));
  const first = used[0]?.slot ?? 0;
  fromPick.fill(marks, first);
  toPick.fill(marks, used.filter((p) => Math.floor(p.slot / 16) === Math.floor(first / 16)).at(-1)?.slot ?? first);
  document.querySelectorAll('.after-load').forEach((e) => { e.hidden = false; });
  update();
});

// ---------- Step 2: which patterns ----------
const fromPick = startPicker($('#from-bank'), $('#from-num'), () => update());
const toPick = startPicker($('#to-bank'), $('#to-num'), () => update());
const run = () => $('#mode').value === 'run';
$('#mode').addEventListener('change', () => {
  document.querySelectorAll('.to-only').forEach((e) => { e.hidden = !run(); });
  $('#from-label').textContent = run() ? 'First pattern: bank' : 'Pattern: bank';
  update();
});
['repeats', 'skip', 'tempo', 'grid'].forEach((id) => $('#' + id).addEventListener('change', update));

function picked() {
  if (!run()) return [state.all[fromPick.value]];
  const a = Math.min(fromPick.value, toPick.value), b = Math.max(fromPick.value, toPick.value);
  const list = state.all.slice(a, b + 1);
  return $('#skip').checked ? list.filter((p) => p.used) : list;
}

// ---------- Step 3: drum notes ----------
function renderDrums() {
  const hits = {};
  for (const p of state.pats) for (let s = 0; s < p.rlen; s++) for (const k of VOICES) if (p.rhythm[s][k]) hits[k] = (hits[k] ?? 0) + 1;
  const notes = Object.keys(GM_DRUMS).map(Number);
  $('#drummap tbody').innerHTML = VOICES.filter((k) => k !== 'CY' || hits.CY).map((k) => {
    const v = state.map[k];
    const opts = notes.map((n) => `<option value="${n}"${n === v ? ' selected' : ''}>${n} ${esc(GM_DRUMS[n])}</option>`).join('');
    return `<tr><td>${VOICE_NAMES[k]}</td><td class="c-num">${hits[k] ?? 0}</td>
      <td><select data-k="${k}">${opts}<option value="0"${v ? '' : ' selected'}>Leave out</option></select></td></tr>`;
  }).join('');
}
$('#drummap').addEventListener('change', (ev) => { const s = ev.target.closest('select'); if (!s) return; state.map[s.dataset.k] = +s.value; update(false); });

const tempo = () => Math.max(40, Math.min(300, +$('#tempo').value || 120));
const opts = () => ({ tempo: tempo(), grid: +$('#grid').value, repeats: +$('#repeats').value, map: state.map, name: fileBase() });
const fileBase = () => {
  const p = state.pats;
  if (!p.length) return 'T-8';
  return p.length === 1 ? `T-8 ${slotName(p[0].slot)}` : `T-8 ${slotName(p[0].slot)} to ${slotName(p.at(-1).slot)}`;
};

// ---------- Step 4: preview ----------
function update(drums = true) {
  if (!state.all) return;
  stop();
  state.pats = picked();
  state.view = state.pats.map(unrolled);
  if (drums) renderDrums();
  const warn = [];
  if (!state.pats.length) warn.push('No pattern in that run holds notes.');
  else if (!run() && !state.pats[0].used) warn.push(`Pattern ${slotName(state.pats[0].slot)} is empty in this backup.`);
  const r = state.r = state.pats.length ? toSong(state.pats, opts()) : null;
  if (r) warn.push(...r.warn);
  $('#warnings').innerHTML = warn.map((w) => `<li>${esc(w)}</li>`).join('');
  $('#play-status').textContent = r ? `${state.pats.length} pattern${state.pats.length === 1 ? '' : 's'}, ${+r.bars.toFixed(2)} bars, ${r.drumHits} drum hits, ${r.bassNotes} bass notes.` : '';
  $('#build').disabled = !r || (!r.drumHits && !r.bassNotes);
  $('#build-status').textContent = '';
  renderPats();
}

const ROWS = [['AC', 'AC'], ['BD', 'BD'], ['SD', 'SD'], ['LT', 'Tom'], ['HT', 'Clp'], ['CH', 'CH'], ['OH', 'OH']];
function renderPats() {
  $('#pats').innerHTML = state.view.map((p, i) => {
    const src = state.pats[i];
    let g = '';
    for (const [k, label] of ROWS) {
      g += `<b>${label}</b>`;
      for (let s = 0; s < p.length; s++) g += `<i data-s="${s}" class="${p.rhythm[s][k] ? (k === 'AC' ? 'ac' : 'on') : ''}"></i>`;
    }
    g += '<b>Bass</b>';
    for (let s = 0; s < p.length; s++) { const b = p.bass[s]; g += `<i data-s="${s}" class="${b.state === 1 ? 'bs' : b.state === 2 ? 'tie' : ''}" title="${b.state === 1 ? noteName(b.note) : ''}"></i>`; }
    const len = src.rlen === src.blen ? `${p.length} steps` : `drums ${src.rlen}, bass ${src.blen}`;
    return `<div class="t8-pat" data-i="${i}"><h4><button type="button" class="t8-mini" data-i="${i}" aria-pressed="false" title="Loop this pattern">▶</button>${slotName(p.slot)} <span>${len}</span></h4><div class="t8-grid" style="--n:${p.length}">${g}</div></div>`;
  }).join('');
}

const player = createPlayer({
  pats: () => state.view,
  tempo,
  onStep(pi, s) {
    document.querySelectorAll('.t8-grid i.play').forEach((e) => e.classList.remove('play'));
    const el = document.querySelector(`.t8-pat[data-i="${pi}"]`);
    document.querySelectorAll('.t8-pat.now').forEach((e) => e !== el && e.classList.remove('now'));
    if (el) { el.classList.add('now'); el.querySelectorAll(`i[data-s="${s}"]`).forEach((e) => e.classList.add('play')); }
  },
  onStop() {
    $('#play').textContent = 'Play preview';
    document.querySelectorAll('.t8-pat.now').forEach((e) => e.classList.remove('now'));
    document.querySelectorAll('.t8-grid i.play').forEach((e) => e.classList.remove('play'));
    document.querySelectorAll('.t8-mini[aria-pressed="true"]').forEach((e) => { e.setAttribute('aria-pressed', 'false'); e.textContent = '▶'; e.title = 'Loop this pattern'; });
  },
});
function stop() { if (player.playing) player.stop(); }
function play(i, one = false) {
  player.play(i, one);
  $('#play').textContent = 'Stop';
  if (one) { const m = document.querySelector(`.t8-mini[data-i="${i}"]`); if (m) { m.setAttribute('aria-pressed', 'true'); m.textContent = '■'; m.title = 'Stop'; } }
}
$('#play').addEventListener('click', () => (player.playing ? stop() : play(0)));
$('#pats').addEventListener('click', (ev) => {
  const mini = ev.target.closest('.t8-mini');
  if (mini) { const i = +mini.dataset.i, was = player.looping === i; stop(); if (!was) play(i, true); return; }
  const p = ev.target.closest('.t8-pat'); if (p) { stop(); play(+p.dataset.i); }
});

// ---------- Step 5: download ----------
$('#build').addEventListener('click', () => {
  const r = state.r; if (!r) return;
  const blob = new Blob([writeSMF(r.song)], { type: 'audio/midi' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${fileBase()}.mid`;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  $('#build-status').textContent = `Saved ${a.download}: ${r.song.tracks.length} track${r.song.tracks.length === 1 ? '' : 's'}, ${+r.bars.toFixed(2)} bars at ${+r.tempo.toFixed(1)} BPM.`;
});
