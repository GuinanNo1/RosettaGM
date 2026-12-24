// s1DECK: make and edit Roland S-1 patterns in the browser, from blank ones or the user's S-1 backup, and
// download them for the S-1's RESTORE folder. Notes on a piano roll with velocity and probability lanes,
// the pattern's own sound on sliders. Pattern code s1-pattern.js, player s1-play.js, MIDI out s1-midi.js.
import { writeZip } from '../../../novation/circuit/js/vendor/zip.js';
import { writeSMF } from '../../../novation/circuit/js/midiwrite.js?v=20261224s1';
import { startPicker } from '../../../js/patview.js?v=20261212bk';
import { infoTip } from '../../../js/infotip.js?v=20261224a';
import { readFiles } from './s1-files.js?v=20261224s1';
import * as P from './s1-pattern.js?v=20261224s1';
import { s1Name, S1_STEPS, RANGE_FEET, ASSIGN } from './s1-core.js?v=20261224s1';
import { toSong } from './s2m-core.js?v=20261224lt';
import { createS1Player } from './s1-play.js?v=20261224s1';
import { S1Midi } from './s1-midi.js?v=20261224s1';

const VERSION = '0.1.1';
const $ = (s) => document.querySelector(s);
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (n) => `${NOTE[n % 12]}${Math.floor(n / 12) - 1}`;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const clone = (x) => JSON.parse(JSON.stringify(x));
$('#version').textContent = `v${VERSION}`;

// orig: slot -> the text it was loaded from (blank patterns have none)
const state = { pats: [], orig: new Map(), undo: [], redo: [], clip: null, sel: null, len: { steps: 1, gate: 80 }, vel: 100, zoom: 1 };
const pick = startPicker($('#bank'), $('#num'), () => { state.sel = null; renderAll(); if (player.looping >= 0) loop(); });
const pat = () => state.pats[pick.value];
const BLANK = P.writePattern(P.blankPattern());
const original = (i) => state.orig.get(i) ?? BLANK;
const changedSlots = () => state.pats.filter((p) => P.writePattern(p) !== original(p.slot)).map((p) => p.slot);
const refill = (slot = pick.value) => pick.fill(state.pats.map((p) => (P.hasNotes(p) ? '•' : '')), slot);
const say = (t) => { $('#ed-status').textContent = t; };

// ---------- start from ----------
function begin(files) {
  player.stop();
  state.orig = new Map(); state.undo = []; state.redo = []; state.sel = null;
  state.pats = Array.from({ length: P.SLOTS }, (_, i) => { const f = files?.get(i); if (f) state.orig.set(i, f.text); return f?.pat ?? P.blankPattern(i); });
  refill(files ? Math.max(0, state.pats.findIndex(P.hasNotes)) : pick.value || 0);
  $('#all-row').hidden = state.orig.size < P.SLOTS; if (state.orig.size < P.SLOTS) $('#save-all').checked = false;
  renderAll();
}
const okToLose = () => !changedSlots().length || confirm('Start again? Your changes to the patterns will be lost.');
async function load(files) {
  const m = await readFiles(files);
  if (!m.size) { $('#start-status').textContent = 'No S-1 pattern files found there. Pick the BACKUP folder from the S-1 drive, or S1_PTN….PRM files.'; return; }
  if (!okToLose()) return;
  begin(m);
  const n = state.pats.filter(P.hasNotes).length;
  $('#start-status').textContent = `Loaded ${m.size} pattern file${m.size === 1 ? '' : 's'}, ${n} with notes${m.size < P.SLOTS ? '. The other patterns are blank here' : ''}.`;
}
for (const id of ['#backup', '#files']) $(id).addEventListener('change', (ev) => { load([...ev.target.files]); ev.target.value = ''; });
$('[data-drop]').addEventListener('files', (ev) => load(ev.detail));   // dropped anywhere on the page (js/loadstep.js)
$('#blank').addEventListener('click', () => { if (!okToLose()) return; begin(null); $('#start-status').textContent = '64 blank patterns.'; });
addEventListener('beforeunload', (ev) => { if (state.unsaved) ev.preventDefault(); });

// ---------- undo ----------
// Each entry is a pattern as it was. edit() runs one change; a drag calls mark() at its start and done() at its end.
let marked = null;
const mark = () => { marked = { slot: pick.value, p: clone(pat()), sel: clone(state.sel) }; };
function done() {
  if (!marked) return;
  const was = P.writePattern(marked.p) !== P.writePattern(state.pats[marked.slot]);
  if (was) { state.undo.push(marked); if (state.undo.length > 200) state.undo.shift(); state.redo = []; state.unsaved = true; }
  marked = null;
  if (was) refill();
  renderAll();
}
function edit(fn) { if (marked) done(); mark(); fn(pat()); done(); }
function step(from, to) {
  const u = from.pop(); if (!u) return;
  to.push({ slot: u.slot, p: state.pats[u.slot], sel: state.sel });
  state.pats[u.slot] = u.p; state.sel = u.sel; state.unsaved = true; down = null; say('');
  refill(u.slot); renderAll();
}
const undo = () => step(state.undo, state.redo), redo = () => step(state.redo, state.undo);
$('#undo').addEventListener('click', undo); $('#redo').addEventListener('click', redo);

// ---------- pattern bar ----------
$('#clear').addEventListener('click', () => { edit(P.clearNotes); state.sel = null; renderAll(); say('Notes cleared (the sound stays). Undo brings them back.'); });
$('#copy').addEventListener('click', () => { state.clip = clone(pat()); $('#paste').disabled = $('#paste-sound').disabled = false; say(`Copied ${P.slotName(pick.value)}: notes and sound.`); });
$('#paste').addEventListener('click', () => { edit(() => { state.pats[pick.value] = { ...clone(state.clip), slot: pick.value }; state.sel = null; }); say(`Pasted ${P.slotName(state.clip.slot)} here: notes and sound.`); });
$('#paste-sound').addEventListener('click', () => { edit((p) => P.copySound(state.clip, p)); say(`Pasted the sound of ${P.slotName(state.clip.slot)}; the notes stay.`); });
$('#double').addEventListener('click', () => { edit(P.doubleLength); say(`Repeated: now ${P.length(pat())} steps.`); });
$('#clear-motions').addEventListener('click', () => { edit(P.clearMotions); say('Knob motions removed.'); });
$('#len').innerHTML = Array.from({ length: S1_STEPS }, (_, i) => `<option>${i + 1}</option>`).join('');
$('#scale').innerHTML = P.SCALES.map((s, i) => `<option value="${i}">${s.name}</option>`).join('');
const headInput = (id, key, get, set) => $(id).addEventListener('change', () => { edit((p) => { p.head[key] = set($(id).value); }); });
headInput('#len', 'LENG', null, Number);
headInput('#scale', 'SCALE', null, Number);
headInput('#tempo', 'TEMPO', null, (v) => Math.round(clamp(+v || 120, 40, 300) * 100));
headInput('#shuffle', 'SHUFFLE', null, (v) => clamp(Math.round(+v || 0), -90, 90));

// ---------- piano roll ----------
const RH = 13, TOP = 127;
let cw = 24;
const roll = $('#roll'), box = $('#rollbox');
function layout() {
  const n = P.length(pat()), room = box.clientWidth - 46 - 14;
  cw = Math.max(9, Math.max(room / n, room / 64) * state.zoom);
  if (state.zoom === 1) cw = Math.min(cw, 60);
  roll.style.setProperty('--cw', `${cw}px`); roll.style.setProperty('--rh', `${RH}px`); roll.style.setProperty('--n', n);
}
$('#keys').innerHTML = Array.from({ length: 128 }, (_, i) => { const n = TOP - i; return `<b class="${NOTE[n % 12].includes('#') ? 'blk' : ''}">${n % 12 ? '' : noteName(n)}</b>`; }).join('');
const isSel = (s, note) => state.sel && state.sel.s === s && state.sel.note === note;

function renderRoll() {
  const p = pat(), n = P.length(p), perBeat = P.perQuarter(p);
  layout();
  roll.style.setProperty('--beat', perBeat);
  $('#ruler').innerHTML = Array.from({ length: n }, (_, s) => `<u class="${s % perBeat ? '' : 'beat'}">${cw >= 17 || s % perBeat === 0 ? s + 1 : ''}</u>`).join('');
  $('#notes').innerHTML = P.notesOf(p).map((e) => {
    const on = isSel(e.start, e.note), pr = p.steps[e.start].prob, sub = p.steps[e.start].sub;
    return `<i data-s="${e.start}" data-n="${e.note}" class="${on ? 'sel' : ''}${pr < 10 ? ' maybe' : ''}" style="left:${e.start * cw}px;top:${(TOP - e.note) * RH}px;width:${Math.max(4, (e.end - e.start + e.gate / 100) * cw - 1)}px;--v:${(0.35 + 0.65 * e.vel / 127).toFixed(2)}" title="${noteName(e.note)}, step ${e.start + 1}${sub ? ', has sub steps' : ''}">${sub ? '÷' : ''}<s></s></i>`;
  }).join('');
  const lane = (cls, h, val, label) => Array.from({ length: n }, (_, s) => {
    const v = p.steps[s].v.filter((x) => x && !P.isTie(p, s, x.note)), x = v.length ? h(p.steps[s], v) : null;
    return `<i data-s="${s}" class="${x === null ? 'off' : ''}${state.sel?.s === s ? ' sel' : ''}" title="${x === null ? '' : `${label}, step ${s + 1}: ${val(x)}`}"><s style="height:${x === null ? 0 : Math.max(4, x * 100)}%"></s></i>`;
  }).join('');
  $('#vel').innerHTML = lane('v', (st, v) => Math.max(...v.map((x) => x.vel)) / 127, (x) => Math.round(x * 127), 'Velocity');
  $('#prob').innerHTML = lane('p', (st) => st.prob / 10, (x) => `${Math.round(x * 100)}%`, 'Probability');
}
function scrollToNotes() {
  const notes = P.notesOf(pat()).map((e) => e.note), mid = notes.length ? (Math.min(...notes) + Math.max(...notes)) / 2 : 60;
  box.scrollTop = (TOP - mid) * RH - box.clientHeight / 2 + 30; box.scrollLeft = 0;
}

const where = (ev) => { const r = $('#grid').getBoundingClientRect(); return { x: (ev.clientX - r.left) / cw, s: Math.floor((ev.clientX - r.left) / cw), note: TOP - Math.floor((ev.clientY - r.top) / RH) }; };
const vel = (s, note) => pat().steps[s].v[P.voiceOf(pat().steps[s], note)].vel;
let drag = null, down = null;   // down: the last note pressed, to spot a double-click (the roll is redrawn between clicks, so no dblclick event)
$('#grid').addEventListener('pointerdown', (ev) => {
  if (ev.button || drag) return;
  ev.preventDefault(); box.focus({ preventScroll: true });
  const p = pat(), w = where(ev), el = ev.target.closest('i[data-s]');
  mark();
  if (el) {
    const s = +el.dataset.s, note = +el.dataset.n, r = el.getBoundingClientRect(), edge = Math.min(9, r.width / 3);
    if (down && down.s === s && down.note === note && performance.now() - down.t < 400) {   // double-click: remove
      down = null; P.removeNote(p, s, note); state.sel = null; done(); return;
    }
    down = { s, note, t: performance.now() };
    state.sel = { s, note };
    drag = { mode: ev.clientX > r.right - edge ? 'size' : 'move', s, note, w, base: clone(p.steps) };
    player.blip(p, note, vel(s, note));
  } else {
    if (w.s < 0 || w.s >= P.length(p) || w.note < 0) { marked = null; return; }
    if (!P.addNote(p, w.s, w.note, state.vel, 80)) { marked = null; say('The S-1 plays up to four notes on a step.'); return; }
    P.setLength(p, w.s, w.note, w.s + state.len.steps - 1, state.len.gate);
    state.sel = { s: w.s, note: w.note }; down = null;
    drag = { mode: 'size', s: w.s, note: w.note, w, base: null, wait: true };
    player.blip(p, w.note, state.vel);
  }
  $('#grid').setPointerCapture(ev.pointerId);
  renderRoll(); renderStep();
});
$('#grid').addEventListener('pointermove', (ev) => {
  if (!drag) return;
  const p = pat(), w = where(ev);
  if (drag.mode === 'size') {
    if (drag.wait && Math.abs(w.x - drag.w.x) < 0.4) return;
    drag.wait = false;
    const x = clamp(w.x, drag.s + 0.05, P.length(p)), end = Math.ceil(x) - 1, gate = clamp(Math.round((x - end) * 20) * 5, 5, 100);
    const e = P.setLength(p, drag.s, drag.note, end, gate);
    state.len = { steps: e - drag.s + 1, gate: P.notesOf(p).find((k) => k.start === drag.s && k.note === drag.note).gate };
  } else {
    const ds = w.s - drag.w.s, dn = w.note - drag.w.note;
    p.steps = clone(drag.base); state.sel = { s: drag.s, note: drag.note };
    if (ds || dn) {
      if (P.moveNote(p, drag.s, drag.note, drag.s + ds, drag.note + dn)) state.sel = { s: drag.s + ds, note: drag.note + dn };
      if (dn !== drag.dn) { drag.dn = dn; player.blip(p, state.sel.note, vel(state.sel.s, state.sel.note)); }
    }
  }
  renderRoll(); renderStep();
});
const endDrag = () => { if (!drag) return; drag = null; done(); };
$('#grid').addEventListener('pointerup', endDrag); $('#grid').addEventListener('pointercancel', endDrag);
// Velocity and probability lanes: drag across them to draw. A selected note's step changes only that note.
for (const id of ['vel', 'prob']) {
  const el = $('#' + id); let on = false;
  const set = (ev) => {
    const r = el.getBoundingClientRect(), s = Math.floor((ev.clientX - r.left) / cw), y = clamp(1 - (ev.clientY - r.top) / r.height, 0, 1), p = pat();
    if (s < 0 || s >= P.length(p)) return;
    const starts = p.steps[s].v.filter((x) => x && !P.isTie(p, s, x.note)); if (!starts.length) return;
    if (id === 'prob') p.steps[s].prob = clamp(Math.round(y * 10), 1, 10);
    else { const v = clamp(Math.round(y * 127), 1, 127); for (const x of starts) if (state.sel?.s !== s || state.sel.note === x.note) P.setVelocity(p, s, x.note, v); state.vel = v; }
    renderRoll(); renderStep();
  };
  el.addEventListener('pointerdown', (ev) => { if (ev.button) return; ev.preventDefault(); mark(); on = true; el.setPointerCapture(ev.pointerId); set(ev); });
  el.addEventListener('pointermove', (ev) => on && set(ev));
  for (const t of ['pointerup', 'pointercancel']) el.addEventListener(t, () => { if (on) { on = false; done(); } });
}
$('#zoom-in').addEventListener('click', () => { state.zoom = Math.min(6, state.zoom * 1.5); renderRoll(); });
$('#zoom-out').addEventListener('click', () => { state.zoom = Math.max(1, state.zoom / 1.5); renderRoll(); });

// ---------- selected note ----------
function renderStep() {
  const p = pat(), k = state.sel, e = k && P.notesOf(p).find((x) => x.start === k.s && x.note === k.note);
  if (!e) state.sel = null;
  $('#insp').hidden = !e; $('#insp-none').hidden = !!e;
  if (!e) return;
  const st = p.steps[e.start];
  $('#in-step').textContent = `Step ${e.start + 1}`;
  $('#in-notes').innerHTML = st.v.filter(Boolean).sort((a, b) => a.note - b.note).map((x) => { const tie = P.isTie(p, e.start, x.note); return `<button type="button" class="btn small" data-n="${x.note}" ${tie ? 'disabled title="Held from an earlier step"' : ''} aria-pressed="${x.note === e.note}">${noteName(x.note)}</button>`; }).join('');
  $('#in-vel').value = e.vel; $('#in-len').value = +(e.end - e.start + e.gate / 100).toFixed(2); $('#in-prob').value = st.prob * 10;
  $('#in-sub').hidden = !st.sub; $('#in-subn').textContent = st.sub;
}
$('#in-notes').addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (!b) return; state.sel.note = +b.dataset.n; player.blip(pat(), state.sel.note, vel(state.sel.s, state.sel.note)); renderRoll(); renderStep(); });
const onSel = (id, fn) => $(id).addEventListener('change', () => { if (!state.sel) return; edit((p) => fn(p, state.sel, +$(id).value)); });
onSel('#in-vel', (p, k, v) => { state.vel = clamp(Math.round(v) || 1, 1, 127); P.setVelocity(p, k.s, k.note, state.vel); });
onSel('#in-len', (p, k, v) => { v = clamp(v || 0.8, 0.01, S1_STEPS); const end = Math.ceil(v - 1e-6) - 1; P.setLength(p, k.s, k.note, k.s + end, clamp(Math.round((v - end) * 100), 1, 100)); });
onSel('#in-prob', (p, k, v) => { p.steps[k.s].prob = clamp(Math.round(v / 10), 1, 10); });
$('#in-subx').addEventListener('click', () => edit((p) => { p.steps[state.sel.s].sub = 0; }));
const removeSel = () => { if (!state.sel) return; const k = state.sel; edit((p) => P.removeNote(p, k.s, k.note)); state.sel = null; renderAll(); };
$('#in-del').addEventListener('click', removeSel);

addEventListener('keydown', (ev) => {
  const t = ev.target, typing = t.matches?.('input:not([type=range]):not([type=checkbox]), select, textarea');
  if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && !typing) {
    const k = ev.key.toLowerCase();
    if (k === 'z' || k === 'y') { ev.preventDefault(); (k === 'y' || ev.shiftKey ? redo : undo)(); }
    return;
  }
  if (typing || drag || ev.altKey) return;
  if (ev.key === ' ' && !t.closest?.('button, summary, a, label')) { ev.preventDefault(); player.playing ? player.stop() : loop(); return; }
  if (t.matches?.('input[type=range]') || !state.sel) return;
  const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, ev.shiftKey ? 12 : 1], ArrowDown: [0, ev.shiftKey ? -12 : -1] }[ev.key];
  if (by) {
    ev.preventDefault(); const k = state.sel;
    edit((p) => { if (P.moveNote(p, k.s, k.note, k.s + by[0], k.note + by[1])) { state.sel = { s: k.s + by[0], note: k.note + by[1] }; player.blip(p, state.sel.note, vel(state.sel.s, state.sel.note)); } });
    $('#notes i.sel')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  } else if (ev.key === 'Delete' || ev.key === 'Backspace') { ev.preventDefault(); removeSel(); }
  else if (ev.key === 'Escape') { state.sel = null; renderRoll(); renderStep(); }
});

// ---------- sound ----------
const K = (key, label, max = 255, min = 0) => ({ key, label, max, min });
const C = (key, label, opts) => ({ key, label, opts });
const SOUND = [
  ['Oscillator', [C('VCO_RANGE', 'Range', RANGE_FEET), K('FINE_TUNE', 'Fine tune'), K('VCO_PWM_LEVEL', 'Square'), K('VCO_PULSE_WIDTH', 'Pulse width'), C('VCO_PWM_SOURCE', 'Width moved by', ['Envelope', 'Nothing', 'LFO']), K('VCO_SAW_LEVEL', 'Saw'), K('VCO_SUB_LEVEL', 'Sub'), C('VCO_SUB_TYPE', 'Sub octave', ['−2 thin', '−2', '−1']), K('VCO_NOISE_LEVEL', 'Noise'), K('VCO_MOD_DEPTH', 'LFO depth')]],
  ['Filter', [K('VCF_CUTOFF', 'Cutoff'), K('VCF_RESONANCE', 'Resonance'), K('VCF_ENV_DEPTH', 'Envelope'), K('VCF_MOD_DEPTH', 'LFO depth'), K('VCF_KEY_FOLLOW', 'Key follow')]],
  ['Envelope', [K('ENV_ATTACK', 'Attack'), K('ENV_DECAY', 'Decay'), K('ENV_SUSTAIN', 'Sustain'), K('ENV_RELEASE', 'Release'), C('VCA_ENV_MODE', 'Volume follows', ['Gate', 'Envelope'])]],
  ['Play', [C('ASSIGN_MODE', 'Poly mode', ASSIGN), C('PORTAMENTO_MODE', 'Glide', ['Off', 'On', 'Legato']), K('PORTAMENTO_TIME', 'Glide time'), K('TRANSPOSE', 'Transpose', 60, -60), K('LEVEL', 'Level', 127), K('LFO_RATE', 'LFO rate')]],
  ['Effects (S-1 only)', [K('REVERB_LEVEL', 'Reverb'), K('REVERB_TIME', 'Reverb time'), K('DELAY_LEVEL', 'Delay'), K('DELAY_FEEDBACK', 'Delay repeats'), C('CHORUS', 'Chorus', ['Off', '1', '2', '3', '4'])]],
];
$('#sound').innerHTML = SOUND.map(([name, list]) => `<fieldset><legend>${name}</legend>${list.map((c) => `<label><span>${c.label}</span>${c.opts ? `<select data-k="${c.key}">${c.opts.map((o, i) => `<option value="${i}">${o}</option>`).join('')}</select>` : `<input type="range" data-k="${c.key}" min="${c.min}" max="${c.max}"><output></output>`}</label>`).join('')}</fieldset>`).join('');
$('#sound').addEventListener('input', (ev) => {
  const el = ev.target, k = el.dataset.k; if (!k) return;
  if (!marked) mark();
  pat().head[k] = +el.value; if (el.nextElementSibling) el.nextElementSibling.textContent = el.value;
  midi.setting(k, +el.value);
});
$('#sound').addEventListener('change', (ev) => { if (!ev.target.dataset.k) return; if (!marked) { mark(); pat().head[ev.target.dataset.k] = +ev.target.value; } done(); if (!player.playing) hear(); });
const hear = () => { const n = P.notesOf(pat())[0]; player.blip(pat(), state.sel?.note ?? n?.note ?? 60, 100); };
$('#hear').addEventListener('click', hear);
$('#own-sound').addEventListener('click', () => { edit((p) => P.copySound(P.readPattern(original(p.slot), p.slot), p)); say('The sound is back to the one this pattern started with.'); });
function renderSound() {
  const h = pat().head;
  $('#sound').querySelectorAll('[data-k]').forEach((el) => { el.value = h[el.dataset.k]; if (el.nextElementSibling) el.nextElementSibling.textContent = h[el.dataset.k]; });
}

// ---------- play ----------
const midi = new S1Midi();
const player = createS1Player({
  pats: () => state.pats,
  sound: () => !(midi.active && $('#mo-mute').checked),
  midi: { on: (...a) => midi.on1(...a), off: (...a) => midi.off1(...a), panic: () => midi.panic() },
  onStep(pi, s) {
    if (pi !== pick.value) { if (!$('#follow').checked || drag) return; state.sel = null; refill(pi); renderAll(); }
    const h = $('#head'); h.hidden = false; h.style.left = `${s * cw}px`;
    const x = s * cw, w = box.clientWidth - 46;
    if (roll.scrollWidth > box.clientWidth + 2 && !drag && (x < box.scrollLeft || x > box.scrollLeft + w - cw)) box.scrollLeft = x;
  },
  onStop() { $('#head').hidden = true; for (const b of ['#play', '#play-on']) $(b).setAttribute('aria-pressed', 'false'); },
});
const loop = () => { player.play(pick.value, true); $('#play').setAttribute('aria-pressed', 'true'); };
$('#play').addEventListener('click', loop);
$('#play-on').addEventListener('click', () => { player.play(pick.value); $('#play-on').setAttribute('aria-pressed', 'true'); });
$('#stop').addEventListener('click', () => player.stop());

$('#mo-ch').innerHTML = Array.from({ length: 16 }, (_, i) => `<option>${i + 1}</option>`).join('');
$('#mo-ch').value = midi.channel;
$('#mo-on').addEventListener('change', async () => {
  await midi.setOn($('#mo-on').checked);
  if (midi.on && !midi.port && midi.ports.length) midi.choosePort((midi.ports.find((p) => /S-1/i.test(p.name)) ?? midi.ports[0]).name);
});
$('#mo-port').addEventListener('change', () => midi.choosePort($('#mo-port').value));
$('#mo-ch').addEventListener('change', () => midi.setChannel(0, +$('#mo-ch').value));
midi.addEventListener('change', () => {
  $('#mo-on').checked = midi.on;
  $('#mo-set').hidden = !midi.on;
  $('#mo-port').innerHTML = midi.ports.map((p) => { const o = document.createElement('option'); o.value = o.textContent = p.name; if (p.name === midi.portName) o.setAttribute('selected', ''); return o.outerHTML; }).join('');
  $('#mo-status').textContent = midi.error ?? (midi.on && !midi.ports.length ? 'No MIDI output found. Connect the S-1 by USB and switch it on.' : '');
});

// ---------- all ----------
function renderAll() {
  const p = pat(); if (!p) return;
  $('#len').value = P.length(p); $('#scale').value = p.head.SCALE; $('#tempo').value = P.tempoOf(p); $('#shuffle').value = p.head.SHUFFLE;
  $('#undo').disabled = !state.undo.length; $('#redo').disabled = !state.redo.length; $('#double').disabled = P.length(p) > 32;
  const m = P.motionCount(p); $('#motions').hidden = !m; $('#arp').hidden = !p.head.ARP_TYPE;
  renderRoll(); renderStep(); renderSound();
  if (renderAll.last !== p) { if (renderAll.slot !== p.slot) scrollToNotes(); renderAll.last = p; renderAll.slot = p.slot; }
  renderSave();
}
function renderSave() {
  const ch = changedSlots(), all = $('#save-all').checked;
  $('#dirty').textContent = ch.length ? `Changed: ${ch.length > 12 ? `${ch.length} patterns` : ch.map(P.slotName).join(', ')}.` : 'No patterns changed yet.';
  $('#build').disabled = !ch.length && !all;
  $('#build').textContent = all ? 'Download all 64 patterns (zip)' : `Download ${ch.length === 1 ? 'the changed pattern' : `the ${ch.length || ''} changed patterns`.replace('  ', ' ')} (zip)`;
  $('#midi').disabled = !P.hasNotes(pat());
}
$('#save-all').addEventListener('change', renderSave);

// ---------- download ----------
function save(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
$('#build').addEventListener('click', () => {
  const ch = changedSlots(), slots = $('#save-all').checked ? state.pats.map((p) => p.slot) : ch, enc = new TextEncoder();
  save(writeZip(slots.map((i) => ({ name: s1Name(i), data: enc.encode(P.writePattern(state.pats[i])) }))), 's1DECK patterns.zip');
  state.unsaved = false;
  $('#build-status').textContent = `Saved ${slots.length} pattern file${slots.length === 1 ? '' : 's'}${slots.length <= 12 ? `: ${slots.map(P.slotName).join(', ')}` : ''}.`;
});
$('#midi').addEventListener('click', () => {
  const p = pat(), name = `S-1 ${P.slotName(p.slot)}`;
  save(new Blob([writeSMF(toSong([p], { name }).song)], { type: 'audio/midi' }), `${name}.mid`);
  $('#build-status').textContent = `Saved ${name}.mid.`;
});

$('#i-roll').append(infoTip('Click an empty spot to add a note, and drag right to hold it longer. Click a note to play and select it. Double-click a note to remove it.\n\nDrag a note to move it, or its right end to change its length.\n\nKeys: arrows move the selected note (Shift + up or down: an octave), Delete removes it, Space plays and stops, Ctrl/Cmd + Z undoes, add Shift to redo.\n\nDraw across the Velocity and Probability rows. A step plays up to four notes.', 'Help for the piano roll').btn);
$('#i-play').append(infoTip('The preview is a simple stand-in synth. It follows the pattern\'s sound roughly and leaves out effects, the arpeggio, shuffle, sub steps and moving pulse width.\n\nTo hear the real thing, connect the S-1 by USB and turn on "Play on my S-1": the notes, and the sliders you move, go to the S-1, which plays them with the pattern selected on it.', 'About the preview').btn);
new ResizeObserver(() => { if (state.pats.length && !drag) renderRoll(); }).observe(box);
begin(null);
window.s1deck = { state, player, midi };   // for the page test
