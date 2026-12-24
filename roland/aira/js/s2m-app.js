// s1_2MIDI page: a Roland S-1 BACKUP folder (or single .PRM files) -> a Standard MIDI File of one pattern
// or a run of patterns. Reader s1-pattern.js, MIDI builder s2m-core.js, preview s1-play.js.
import { writeSMF } from '../../../novation/circuit/js/midiwrite.js?v=20261224s1';
import { startPicker } from '../../../js/patview.js?v=20261212bk';
import { infoTip } from '../../../js/infotip.js?v=20261224a';
import { readFiles } from './s1-files.js?v=20261224s1';
import { SLOTS, slotName, hasNotes, length, tempoOf, notesOf, blankPattern, motionCount, SCALES } from './s1-pattern.js?v=20261224s1';
import { toSong, VERSION } from './s2m-core.js?v=20261224lt';
import { createS1Player } from './s1-play.js?v=20261224s1';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const state = { all: null, pats: [], r: null };
$('#version').textContent = `v${VERSION}`;
$('#repeats').innerHTML = Array.from({ length: 16 }, (_, i) => `<option value="${i + 1}">${i + 1} time${i ? 's' : ''}</option>`).join('');
$('#channel').innerHTML = Array.from({ length: 16 }, (_, i) => `<option>${i + 1}</option>`).join('');
$('#i-opts').append(infoTip('"As heard" follows each sound\'s octave (RANGE), the pattern\'s transpose and chord mode, so another synth plays the pitches you hear from the S-1. "As in the steps" writes the note numbers stored in the pattern: use it to play the file back into the S-1.\n\nKnob motions are the knob moves recorded in a pattern. They go out as the S-1\'s own controller numbers, so they suit playing back into an S-1; other synths may react differently. Pitch bend is always written.', 'Help for these settings').btn);

// ---------- Step 1: the backup ----------
async function load(files) {
  stop();
  const m = await readFiles(files);
  if (!m.size) { $('#backup-status').textContent = 'No S-1 pattern files found there. Pick the BACKUP folder from the S-1 drive, or S1_PTN….PRM files.'; return; }
  state.all = Array.from({ length: SLOTS }, (_, i) => m.get(i)?.pat ?? blankPattern(i));
  const used = state.all.filter(hasNotes);
  $('#backup-status').textContent = `Loaded ${m.size} pattern file${m.size === 1 ? '' : 's'}: ${used.length} ${used.length === 1 ? 'has' : 'have'} notes.`;
  const marks = state.all.map((p) => (hasNotes(p) ? '•' : '')), first = used[0]?.slot ?? 0;
  fromPick.fill(marks, first);
  toPick.fill(marks, used.filter((p) => p.slot >> 4 === first >> 4).at(-1)?.slot ?? first);
  document.querySelectorAll('.after-load').forEach((e) => { e.hidden = false; });
  update();
}
for (const id of ['#backup', '#files']) $(id).addEventListener('change', (ev) => { load([...ev.target.files]); ev.target.value = ''; });
$('[data-drop]').addEventListener('files', (ev) => load(ev.detail));   // dropped anywhere on the page (js/loadstep.js)

// ---------- Step 2: which patterns ----------
const fromPick = startPicker($('#from-bank'), $('#from-num'), () => update());
const toPick = startPicker($('#to-bank'), $('#to-num'), () => update());
const run = () => $('#mode').value === 'run';
$('#mode').addEventListener('change', () => {
  document.querySelectorAll('.to-only').forEach((e) => { e.hidden = !run(); });
  $('#from-label').textContent = run() ? 'First pattern: bank' : 'Pattern: bank';
  update();
});
['repeats', 'skip', 'pitch', 'channel', 'motions'].forEach((id) => $('#' + id).addEventListener('change', update));

function picked() {
  if (!run()) return [state.all[fromPick.value]];
  const a = Math.min(fromPick.value, toPick.value), b = Math.max(fromPick.value, toPick.value);
  return state.all.slice(a, b + 1).filter((p) => !$('#skip').checked || hasNotes(p));
}
const fileBase = () => { const p = state.pats; return p.length > 1 ? `S-1 ${slotName(p[0].slot)} to ${slotName(p.at(-1).slot)}` : `S-1 ${slotName(p[0]?.slot ?? 0)}`; };

// ---------- Step 3: preview ----------
function update() {
  if (!state.all) return;
  stop();
  state.pats = picked();
  const warn = [];
  if (!state.pats.length) warn.push('No pattern in that run has notes.');
  else if (!run() && !hasNotes(state.pats[0])) warn.push(`Pattern ${slotName(state.pats[0].slot)} has no notes.`);
  const r = state.r = state.pats.length ? toSong(state.pats, { repeats: +$('#repeats').value, pitch: $('#pitch').value, channel: +$('#channel').value, motions: $('#motions').checked, name: fileBase() }) : null;
  if (r) warn.push(...r.warn);
  const moved = state.pats.filter((p) => motionCount(p));
  $('#motion-row').hidden = !moved.length;
  $('#motion-note').textContent = moved.length ? `(${moved.length > 6 ? `${moved.length} patterns` : moved.map((p) => slotName(p.slot)).join(', ')})` : '';
  $('#warnings').innerHTML = warn.map((w) => `<li>${esc(w)}</li>`).join('');
  $('#play-status').textContent = r ? `${state.pats.length} pattern${state.pats.length === 1 ? '' : 's'}, ${r.notes} note${r.notes === 1 ? '' : 's'}, ${+r.bars.toFixed(2)} bar${r.bars === 1 ? '' : 's'}, ${clock(r.seconds)}.` : '';
  $('#build').disabled = !r?.notes;
  $('#build-status').textContent = '';
  $('#pats').innerHTML = state.pats.map(card).join('');
}
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`;
function card(p, i) {
  const notes = notesOf(p), lo = Math.min(...notes.map((n) => n.note), 60), hi = Math.max(...notes.map((n) => n.note), lo + 11), n = length(p), W = 6;
  const bars = notes.map((e) => `<i style="left:${e.start * W}px;width:${Math.max(3, (e.end - e.start + e.gate / 100) * W - 1)}px;top:${(hi - e.note) / (hi - lo + 1) * 100}%;height:max(3px,${100 / (hi - lo + 1)}%)"></i>`).join('');
  const scale = p.head.SCALE === 1 ? '' : `, ${SCALES[p.head.SCALE]?.name ?? ''} steps`;
  return `<div class="t8-pat" data-i="${i}"><h4><button type="button" class="t8-mini" data-i="${i}" aria-pressed="false" aria-label="Loop pattern ${slotName(p.slot)}" title="Loop this pattern">▶</button>${slotName(p.slot)} <span>${n} step${n === 1 ? '' : 's'}${scale}, ${tempoOf(p)} BPM</span></h4><div class="s1-thumb" style="width:${Math.max(n * W, 96)}px;--beat:${W * 4}px"><div class="s1-thumbn">${bars}</div><u hidden></u></div></div>`;
}

const player = createS1Player({
  pats: () => state.pats,
  onStep(pi, s) {
    document.querySelectorAll('.t8-pat').forEach((e) => {
      const on = +e.dataset.i === pi; e.classList.toggle('now', on);
      const u = e.querySelector('u'); u.hidden = !on; if (on) u.style.left = `${s * 6}px`;
    });
  },
  onStop() {
    $('#play').textContent = 'Play preview';
    document.querySelectorAll('.t8-pat.now').forEach((e) => { e.classList.remove('now'); e.querySelector('u').hidden = true; });
    document.querySelectorAll('.t8-mini[aria-pressed="true"]').forEach((e) => { e.setAttribute('aria-pressed', 'false'); e.textContent = '▶'; });
  },
});
function stop() { if (player.playing) player.stop(); }
function play(i, one = false) {
  player.play(i, one);
  $('#play').textContent = 'Stop';
  const m = one && document.querySelector(`.t8-mini[data-i="${i}"]`);
  if (m) { m.setAttribute('aria-pressed', 'true'); m.textContent = '■'; }
}
$('#play').addEventListener('click', () => (player.playing ? stop() : play(0)));
$('#pats').addEventListener('click', (ev) => {
  const mini = ev.target.closest('.t8-mini');
  if (mini) { const i = +mini.dataset.i, was = player.looping === i; stop(); if (!was) play(i, true); return; }
  const p = ev.target.closest('.t8-pat'); if (p) { stop(); play(+p.dataset.i); }
});

// ---------- Step 4: download ----------
$('#build').addEventListener('click', () => {
  const r = state.r; if (!r) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([writeSMF(r.song)], { type: 'audio/midi' }));
  a.download = `${fileBase()}.mid`;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  $('#build-status').textContent = `Saved ${a.download}: ${r.notes} notes, ${clock(r.seconds)}.`;
});
