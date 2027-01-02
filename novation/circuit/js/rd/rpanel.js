// RhythmDECK's panel: laid out and labelled like the Circuit Rhythm's top panel (User Guide v1.0,
// pp. 16-18), built from TracksDECK's TRACKS face (js/pw/panel.js), which follows Web Tracks by
// Namir Sayed-Ahmad Baraza (circuit-tracks-tools, MIT); the code is RosettaGM's own.
//
// Every track is a sample track. Views (User Guide pages):
//   Sample (pp. 29-31): steps on the top rows, 16 of the 128 samples below (▼ ▲: 8 pages); tap a
//     step to add or remove a hit, tap a sample to make it the track's, hold one for a sample flip.
//   Sample Mode (Shift + Sample, p. 32): One Shot / Gated / Loop, Reverse, Choke, Keyboard / Slice.
//   Note (pp. 26-27, 33): steps on top, a chromatic keyboard below; a tap on a step adds the last
//     note played (or removes the hit); hold a step and press a key to change its note.
//   Expanded Note (p. 28): two octaves of keyboard.
//   Velocity, Gate, Micro Step, Probability, Pattern Settings (pp. 37-42, 55-57).
//   Patterns, Mixer (scenes, mutes, Mute Recall), Grid FX (Shift + Mixer, p. 73), FX, Side Chain
//   (Shift + FX, p. 71), Tempo and Swing, Projects, Drum Pads (Shift + Sample Rec, p. 45).
// The macro knobs live in the page (js/rhythmdeck.js), which asks mixKnobs() what they control.

export const TRACKS = Array.from({ length: 8 }, (_, i) => ({ id: `t${i + 1}`, label: String(i + 1), name: `Track ${i + 1}`, kind: 'sample' }));
export const VIEWS = [
  { id: 'sample', label: 'Sample' }, { id: 'samplemode', label: 'Sample Mode' },
  { id: 'note', label: 'Note' }, { id: 'expand', label: 'Expanded Note' },
  { id: 'velocity', label: 'Velocity' }, { id: 'gate', label: 'Gate' }, { id: 'micro', label: 'Micro Step' },
  { id: 'probability', label: 'Probability' }, { id: 'pattern', label: 'Pattern Settings' },
  { id: 'samplerec', label: 'Sample Rec' }, { id: 'drumpads', label: 'Drum Pads' },
  { id: 'projects', label: 'Projects' }, { id: 'patterns', label: 'Patterns' },
  { id: 'mixer', label: 'Mixer' }, { id: 'gridfx', label: 'Grid FX' },
  { id: 'fx', label: 'FX' }, { id: 'sidechain', label: 'Side Chain' }, { id: 'tempo', label: 'Tempo' },
  { id: 'wave', label: 'Waveform' },    // nor this: the waveform editor (waveed.js)
  { id: 'grid', label: 'Drum grid' },   // not on the Rhythm: the browser's drum grid or piano roll (rgrid.js)
];
const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
export const noteName = (n) => `${NOTE_NAMES[((n % 12) + 12) % 12]}${Math.floor(n / 12) - 1}`;
// Views whose top two rows are the pattern's steps.
const STEP_VIEWS = ['sample', 'note', 'velocity', 'gate', 'probability', 'micro', 'pattern'];
const RATE_PADS = ['1/4', '1/4T', '1/8', '1/8T', '1/16', '1/16T', '1/32', '1/32T'];
const DIRECTIONS = ['Forward', 'Reverse', 'Ping-pong', 'Random'];
const FIXED_VELOCITY = 96;
const WHITE = [0, 2, 4, 5, 7, 9, 11, 12];
const BLACK = [null, 1, 3, null, 6, 8, 10, null];
// The Grid FX types' pad colours (User Guide p. 74), in the order of GRID_FX_TYPES.
const GRID_FX_C = ['#ff4b5c', '#ffb057', '#e8d3a0', '#34d27b', '#4f8bff', '#7a6cff', '#ff5ccf'];
// Default sample per track on a fresh Rhythm (User Guide p. 29): page 1 slots 1, 3, 5 ... 15.
const DEFAULT_SAMPLES = [0, 2, 4, 6, 8, 10, 12, 14];
const pad3 = (n) => String(n).padStart(3, '0');
import { infoTip } from '../pw/infotip.js?v=20261222i';
import { soundingNow, lightPads, fitOctave } from '../pw/sounding.js?v=20261222o';
import { DELAY_NAMES, REVERB_NAMES } from '../fx.js';
import { SceneChainPick } from '../pw/scenechain.js?v=20261224c';
import { PLAYBACK_MODES } from './rplayer.js?v=20261227b';
import { GRID_FX_TYPES as GRID_FX, gridFxSettings } from './fxlaws.js?v=20261227b';
import { buildWave } from './waveed.js?v=20270102r';
import { buildGrid, buildInspector, tbtnOf } from './rgrid.js?v=20261224f';

function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null) el.append(kid);
  return el;
}

// root: the panel's container. api: { proj (RhythmProject), projects() -> 64 slots, loadProject(slot),
// sampleCount() -> 128, sampleName(i), audition(slot, track, note?), stopAudition(), velocity(),
// octave(), setOctave(o), volume(), setVolume(v), projectSaved(slot), knobsChanged() }
export function buildPanel(root, api) {
  const st = { track: 0, view: 'sample', pads: [],
    vpage: { projects: 0, patterns: 0 },
    spage: [0, 0, 0, 0, 0, 0, 0, 0],   // step page per track (0: steps 1-16, 1: 17-32)
    pageHold: null,                    // the track whose step page was turned by hand while playing
    dpage: [0, 0, 0, 0, 0, 0, 0, 0],   // Sample view: the page of 16 samples shown, per track
    drum: DEFAULT_SAMPLES.slice(),     // each track's sample with no project loaded
    sel: null, mode: null, dupSrc: null, mixMode: 'level', fxMode: 'reverb', scPage: 0, scTrack: 0,
    fixedVel: false, saveArm: false, msg: '', msgTimer: null,
    lastNote: 60,                      // Note view: the note a tapped step gets (the last one played)
    heldStep: null, stepFlip: null, flip: null, keyHeld: null,
    hover: null, pos: null };
  const pp = api.proj;

  const chainPick = new SceneChainPick(); // Mixer view: double-click a scene, then click the last
  const shift = { on: false, held: false };
  const isShift = (e) => !!e?.shiftKey || shift.on;
  const useShift = () => { if (shift.on && !shift.held) { shift.on = false; paintShift(); } };
  const btn = (cls, name, { below, above, title, onclick } = {}) => {
    const b = h('button', { type: 'button', class: `cbtn ${cls}`, title: title ?? name },
      above ? h('span', { class: 'leg-top', text: above }) : null,
      h('span', { class: 'nm', text: name }),
      below ? h('span', { class: 'leg', text: below }) : null);
    b.addEventListener('click', (e) => {
      const cancel = st.saveArm && !b.classList.contains('save');
      if (cancel) st.saveArm = false;
      onclick?.(e);
      if (cancel) paint();
    });
    return b;
  };
  const trackBtns = TRACKS.map((t, i) => {
    const b = btn('trk sample', t.label, { title: `Track ${i + 1}: opens its Sample view, or stays in the step views, the grids and Waveform`, onclick: () => {
      // As on the hardware a track button opens that track's Sample View, except from the step
      // views, the grids and the waveform editor, which stay on the view and change track.
      const stay = ['note', 'expand', 'velocity', 'gate', 'micro', 'probability', 'pattern', 'samplemode', 'grid', 'wave'].includes(st.view);
      selectTrack(i);
      if (!stay) selectView('sample');
    } });
    b.dataset.track = i;
    b.setAttribute('aria-pressed', 'false');
    return b;
  });
  const viewBtn = (id, name, { below, secondary, title, onShift } = {}) => {
    const b = btn('view', name, { below, title: title ?? `${name}${below ? ` (Shift: ${below})` : ''}`, onclick: (e) => {
      const sh = isShift(e);
      useShift();
      if (sh && onShift) { onShift(); return; }
      if (secondary && (sh || st.view === id)) selectView(st.view === secondary && !sh ? id : secondary);
      else selectView(id);
    } });
    b.dataset.view = id;
    if (secondary) b.dataset.secondary = secondary;
    b.setAttribute('aria-pressed', 'false');
    return b;
  };
  const vRec = viewBtn('samplerec', 'Sample Rec', { below: 'Drum Pads', secondary: 'drumpads' });
  const vSample = viewBtn('sample', 'Sample', { below: 'Sample Mode', secondary: 'samplemode' });
  const vNote = viewBtn('note', 'Note', { below: 'Expand', secondary: 'expand' });
  const vVel = viewBtn('velocity', 'Velocity', { below: 'Fixed', title: 'Velocity (Shift: Fixed Velocity on or off; hits you play then have velocity 96)', onShift: () => { st.fixedVel = !st.fixedVel; flash(`Fixed Velocity ${st.fixedVel ? 'on: hits you play have velocity 96' : 'off: hits you play take the velocity set at the bottom'}.`); } });
  const vGate = viewBtn('gate', 'Gate', { below: 'Micro Step', secondary: 'micro' });
  const vPat = viewBtn('pattern', 'Pattern Settings', { below: 'Probability', secondary: 'probability' });
  const vPatterns = viewBtn('patterns', 'Patterns', { below: 'View Lock', title: 'Patterns (Shift: View Lock, not built yet)' });
  const vMixer = viewBtn('mixer', 'Mixer', { below: 'Grid FX', secondary: 'gridfx' });
  const vFx = viewBtn('fx', 'FX', { below: 'Side Chain', secondary: 'sidechain' });
  const vTempo = btn('view tempo', 'Tempo Swing', { above: 'Tap', title: 'Tempo and Swing (Shift: Tap tempo)', onclick: (e) => { const sh = isShift(e); useShift(); if (sh) tapTempo(); selectView('tempo'); } });
  vTempo.dataset.view = 'tempo';
  const vProjects = btn('view half', 'Projects', { above: 'Packs', title: 'Projects (Shift: Packs, not built: open a pack from the side column)', onclick: () => { useShift(); selectView('projects'); } });
  vProjects.dataset.view = 'projects';
  const viewBtns = [vRec, vSample, vNote, vVel, vGate, vPat, vPatterns, vMixer, vFx, vTempo, vProjects];
  const arrow = (dir) => btn('arrow half', dir < 0 ? '▼' : '▲', { title: dir < 0 ? 'Octave down, or the previous page' : 'Octave up, or the next page', onclick: () => { useShift(); stepPage(dir); } });
  const downBtn = arrow(-1), upBtn = arrow(1);
  const stepPageBtn = btn('steppage', '1-16 17-32', { title: '1-16 / 17-32: a pattern of 16 steps becomes 32 steps; then it shows steps 1-16 or 17-32. With Clear on: back to 16 steps. With Duplicate on: copy steps 1-16 to 17-32.', onclick: () => { useShift(); stepPagePress(); } });
  stepPageBtn.querySelector('.nm').replaceChildren(h('span', { class: 'p1', text: '1-16' }), ' ', h('span', { class: 'p2', text: '17-32' }));
  const clearBtn = btn('clear', 'Clear', { above: 'Click', title: 'Clear: turn it on, then press steps to clear them (probability back to 100%), a scene to clear it, or turn a knob to delete its recorded movements. Press Clear again (or Esc) to stop.', onclick: (e) => {
    const sh = isShift(e); useShift();
    if (sh) { flash('Click (the click track) is not built yet.'); return; }
    setMode(st.mode === 'clear' ? null : 'clear');
  } });
  const copyBtn = btn('dup', 'Duplicate', { above: 'Mutate', title: 'Duplicate: press the step (or scene) to copy, then the ones to copy it to. With 1-16/17-32: copy steps 1-16 to 17-32.', onclick: (e) => {
    const sh = isShift(e); useShift();
    if (sh) { flash('Mutate is not built yet.'); return; }
    if (STEP_VIEWS.includes(st.view) || st.view === 'mixer') setMode(st.mode === 'dup' ? null : 'dup');
  } });
  const saveBtn = btn('save half', 'Save', { above: 'Setup', title: 'Save: press once (it flashes), then again to save the project into the browser\'s copy of the pack. In Projects view, press Save and then a pad to save to that project. Download pack writes a pack file.', onclick: (e) => {
    const sh = isShift(e); useShift();
    if (sh) { flash('Setup is not built yet.'); return; }
    if (!pp?.loaded) { flash('Load a project in Projects view first.'); return; }
    if (!st.saveArm) { st.saveArm = true; paint(); return; }
    doSave(pp.entry.slot);
  } });
  const shiftBtn = btn('shift', 'Shift', { title: 'Shift: click to arm it for the next button or pad, or hold the computer\'s Shift key', onclick: () => { shift.on = !shift.on; paintShift(); } });
  const playBtn = btn('tbtn play', '▶', { title: 'Play or stop the project (Space)', onclick: () => { useShift(); pp?.toggle(); } });
  playBtn.setAttribute('aria-label', 'Play');
  const recBtn = btn('tbtn rec', '●', { below: 'Rec Quantise', title: 'Record (R). Hold to punch in and out. Shift: Rec Quantise.' });
  recBtn.setAttribute('aria-label', 'Record');
  try { st.recQ = localStorage.getItem('rosettagm-rhythmdeck-recq') !== 'off'; } catch { st.recQ = true; }
  let recDown = null;
  recBtn.addEventListener('pointerdown', (e) => {
    if (!pp?.loaded) return;
    e.preventDefault();
    if (isShift(e)) { useShift(); setRecQuantise(!st.recQ); recDown = null; return; }
    const on = !st.rec;
    setRecord(on);
    recDown = on ? { at: performance.now(), id: e.pointerId } : null;
  });
  const recUp = (e) => { if (recDown && recDown.id === e.pointerId && performance.now() - recDown.at > 500) setRecord(false); recDown = null; };
  recBtn.addEventListener('pointerup', recUp);
  recBtn.addEventListener('pointercancel', recUp);
  function setRecord(on) {
    st.rec = !!on;
    pp?.setRecording(st.rec);
    if (pp) pp.rec.quantise = st.recQ;
    flash(st.rec ? `Record on${pp?.playing ? '' : ' (press Play)'}: hits and notes you play, and knobs you turn, go into the patterns playing (Rec Quantise ${st.recQ ? 'on: nearest step' : 'off: nearest micro step'}). Record again to stop.` : 'Record off.');
    paint();
  }
  function setRecQuantise(on) {
    st.recQ = !!on;
    if (pp) pp.rec.quantise = st.recQ;
    try { localStorage.setItem('rosettagm-rhythmdeck-recq', st.recQ ? 'on' : 'off'); } catch { /* private mode */ }
    flash(`Rec Quantise ${st.recQ ? 'on: recorded hits land on the nearest step' : 'off: recorded hits land on the nearest micro step (a sixth of a step)'}.`);
    paint();
  }
  // Stopped, in Record mode, with a step held or chosen: a turned macro writes its value on that
  // step (User Guide p. 43). Returns the target, or null.
  function recStep() {
    if (!st.rec || !pp?.loaded || pp.playing) return null;
    const k = st.heldStep ?? (STEP_VIEWS.includes(st.view) && st.view !== 'sample' && st.view !== 'note' ? st.sel : null);
    const vp = viewPattern(st.track);
    return vp && k != null ? { t: st.track, p: vp.index, k } : null;
  }
  let shownShift = false;
  function paintRecLegend() {
    const sh = shift.on || shift.held;
    recBtn.classList.toggle('q-on', sh && st.recQ);
    recBtn.classList.toggle('q-off', sh && !st.recQ);
    recBtn.querySelector('.leg').textContent = sh ? `Quantise ${st.recQ ? 'on' : 'off'}` : 'Rec Quantise';
  }
  function paintShift() {
    paintRecLegend();
    const on = shift.on || shift.held;
    shiftBtn.classList.toggle('on', on);
    root.classList.toggle('shifted', on);
    if (on !== shownShift && ['pattern', 'mixer'].includes(st.view) && !root.hidden) { shownShift = on; paint(); }
    shownShift = on;
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Shift' && !shift.held) { shift.held = true; paintShift(); } });
  document.addEventListener('keyup', (e) => { if (e.key === 'Shift') { shift.held = false; paintShift(); } });
  window.addEventListener('blur', () => { shift.held = false; paintShift(); });

  const lcd = h('p', { class: 'panel-lcd', role: 'status' });
  // The line under the buttons: short messages, and what the panel waits for (a project to be chosen,
  // the next press of Clear, Duplicate or Save). The view's help is behind the i button.
  const hint = h('p', { class: 'panel-hint', role: 'status' });
  const info = infoTip();
  const projRevertBtn = h('button', { type: 'button', class: 'btn small', text: 'Revert project', title: 'Drop the edits made since the project was last saved', onclick: () => { pp?.revert(); flash('Project back to its saved version.'); } });
  // Drum grid (0.3) and piano roll (0.4): all eight tracks against the steps, or the chosen track's
  // notes, with a lane for step values and recorded knobs, shown instead of the pads (rgrid.js).
  // The button of the shown one reads Pads and goes back to the view it came from.
  function openGrid(m) {
    if (st.view === 'grid' && dgrid.mode === m) { selectView(st.gridFrom ?? 'sample'); return; }
    if (st.view !== 'grid') { if (st.view !== 'wave') st.gridFrom = st.view; st.gridFocus = null; }
    dgrid.setMode(m);
    if (st.view === 'grid') paint(); else selectView('grid');
    document.activeElement?.blur?.();   // so Enter and the arrow keys edit the grid (0.6), not press this button again
  }
  const gridBtn = h('button', { type: 'button', class: 'btn small rollbtn', 'data-mode': 'grid', title: 'Show all eight tracks as a drum grid, with a lane for velocity, gate, probability, note, micro steps and recorded knobs, instead of the pads', onclick: () => openGrid('grid') });
  const pianoBtn = h('button', { type: 'button', class: 'btn small rollbtn', 'data-mode': 'piano', title: 'Show the chosen track\'s pattern as a piano roll (its notes against the steps), with the same lane, instead of the pads', onclick: () => openGrid('piano') });
  // Undo / Redo (0.6) under the pads; the grid has its own in its toolbar.
  const undoBtn = tbtnOf('rg-undo', '↶ Undo', 'Undo the last edit (Ctrl+Z, or ⌘Z on a Mac)', () => { if (pp?.loaded) flash(pp.undo() ? 'Undone.' : 'Nothing to undo.'); });
  const redoBtn = tbtnOf('rg-redo', '↷ Redo', 'Redo what was undone (Ctrl+Shift+Z or Ctrl+Y; ⌘⇧Z on a Mac)', () => { if (pp?.loaded) flash(pp.redo() ? 'Redone.' : 'Nothing to redo.'); });
  const undoPair = h('span', { class: 'undo-pair' }, undoBtn, redoBtn);
  const trackerBtn = h('button', { type: 'button', class: 'btn small rollbtn', 'data-mode': 'tracker', title: 'Show the chosen track\'s pattern as a tracker: one row per step with every value as text (type, wheel or pick), and a mini grid of all eight tracks, instead of the pads', onclick: () => openGrid('tracker') });
  // Waveform editor (0.10): the chosen track's sample, or one chosen in the Samples list.
  function openWave(slot = null) {
    if (!pp?.loaded) return;
    if (slot == null && st.view === 'wave') { selectView(st.gridFrom ?? 'sample'); return; }
    st.waveSlot = slot ?? activeSample(st.track);
    if (st.view !== 'grid' && st.view !== 'wave') st.gridFrom = st.view;
    if (st.view === 'wave') paint(); else selectView('wave');
    if (slot == null) document.activeElement?.blur?.();
  }
  const waveSlot = () => st.waveSlot ?? activeSample(st.track);
  const takeShown = () => st.view === 'wave' && api.wave.take.is(waveSlot());
  const waveBtn = h('button', { type: 'button', class: 'btn small rollbtn', 'data-mode': 'wave', title: 'Show the chosen track\'s sample as a waveform to hear, trim and edit it, instead of the pads', onclick: () => openWave() });
  // Resample (0.14): a dialog of the page's, or back to a recording not saved yet.
  const takeBtn = h('button', { type: 'button', class: 'btn small rollbtn', 'data-mode': 'take', text: 'Resample', onclick: () => api.resample() });
  const tools = h('div', { class: 'pad-tools' }, gridBtn, pianoBtn, trackerBtn, waveBtn, takeBtn, info.btn, undoPair, h('span', { class: 'grow' }), projRevertBtn);
  // The chosen step's values under the LCD in the step views (0.6), as under the drum grid.
  const PAD_INSP_VIEWS = ['sample', 'note', 'velocity', 'gate', 'probability', 'micro'];
  const padLen = () => { const tg = editTarget(); return tg && isLong(tg.set) ? 32 : 16; };
  let padMicroLast = null, padMicroSel = null;
  const padInsp = buildInspector({
    o: {
      pp: () => pp, track: () => st.track, sel: () => st.sel, setSel: (k) => { st.sel = k; paint(); },
      velocity: () => velocity(), activeSample: (t) => activeSample(t), sampleName: (i) => api.sampleName(i),
      audition: (slot, t, note) => api.audition(slot, t, note), flash: (text) => flash(text), status: () => {},
      lockText: (key, v) => api.lockText?.(key, v) ?? String(v),
    },
    pattern: (t) => (t === st.track ? editTarget()?.p ?? null : null), n: padLen,
    moveSel: (d) => padMove(d),
    addOrRemove: () => { const tg = editTarget(); if (!tg || st.sel == null) return; padToggle(tg.t, tg.p, st.sel); },
    showStep: () => {},
    // A press on a micro step: on an empty one adds it, on one that plays hears it, a second press removes it.
    microPress: (t, p, k, m) => {
      const mic = pp.stepMicro(t, p, k), now = performance.now();
      const again = padMicroLast && padMicroLast.t === t && padMicroLast.k === k && padMicroLast.m === m && now - padMicroLast.at < 400;
      padMicroLast = { t, k, m, at: now };
      padMicroSel = { t, p, k, m };
      if (mic[m] && !again) { api.audition(pp.stepSample(t, p, k), t, pp.stepNote(t, p, k)); paint(); return; }
      const on = pp.toggleMicro(t, p, k, m, activeSample(t), velocity());
      if (on[m]) { padMicroLast = null; api.audition(pp.stepSample(t, p, k), t, pp.stepNote(t, p, k)); } else { padMicroSel = null; flash(`Step ${k + 1}: micro step ${m + 1} removed.`); }
    },
    microChosen: (t, p, k, m) => !!padMicroSel && padMicroSel.t === t && padMicroSel.p === p && padMicroSel.k === k && padMicroSel.m === m,
    tbtn: tbtnOf,
  });
  const padInspBox = h('div', { class: 'rgrid padinsp' }, padInsp.el);
  // ←→ (the arrow keys or the box's ◀ ▶) choose the step in the step views; a 32-step pattern turns
  // to the page the step is on (0.7.5, Ian).
  function padMove(d) {
    const n = padLen();
    st.sel = st.sel == null || st.sel >= n ? (d > 0 ? 0 : n - 1) : (st.sel + d + n) % n;
    if (n > 16) { st.spage[st.track] = st.sel >= 16 ? 1 : 0; holdPage(); }
    paint();
  }
  document.addEventListener('keydown', (e) => {
    if (root.hidden || !pp?.loaded || !PAD_INSP_VIEWS.includes(st.view) || padInspBox.hidden) return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    const tag = e.target.tagName ?? '';
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(tag) || e.target.isContentEditable || e.target.getAttribute?.('role') === 'slider') return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); padMove(e.key === 'ArrowLeft' ? -1 : 1); }
  });
  // Sample and Note views: add a hit on an empty step, or remove the step's hit.
  function padToggle(t, p, k) {
    const on = st.view === 'note' ? pp.toggleNote(t, p, k, st.lastNote, velocity()) : pp.toggleHit(t, p, k, activeSample(t), velocity());
    if (on) api.audition(pp.stepSample(t, p, k), t, pp.stepNote(t, p, k));
    else flash(`Step ${k + 1}: hit removed.`);
    paint();
  }
  const grid = h('div', { class: 'pads', role: 'group', 'aria-label': 'Pads' });
  let lastGridH = 0, lastInspH = 0;
  const LANE_PX = 124 + 34 + 112;   // under and over the grid: the step lane, the toolbar (0.6) and the step inspector (0.6)
  const dgrid = buildGrid({
    pp: () => pp, track: () => st.track, selectTrack: (t) => selectTrack(t),
    pattern: (t) => (st.gridFocus?.t === t ? st.gridFocus.p : viewPattern(t)?.index ?? null),
    velocity: () => velocity(), activeSample: (t) => activeSample(t), sampleName: (i) => api.sampleName(i),
    audition: (slot, t, note) => api.audition(slot, t, note),
    sel: () => st.sel, setSel: (k) => { if (st.sel !== k) { st.sel = k; paintLcd(); dgrid.paint(); } },
    status: (text) => { st.gridStatus = text; paintLcd(); }, flash: (text) => flash(text),
    lockText: (key, v) => api.lockText?.(key, v) ?? String(v),
  });

  const wave = buildWave({
    ...api.wave,
    region: (slot) => {
      const t = st.track;
      if (!pp?.loaded || activeSample(t) !== slot) return null;
      const start = pp.macro(t, 1) / 127, end = Math.min(1, start + Math.max(1, pp.macro(t, 2)) / 127);
      if (start === 0 && end === 1) return null;
      return pp.trackSetting(t, 'reverse') ? { track: t, from: 1 - end, to: 1 - start } : { track: t, from: start, to: end };
    },
    say: (text) => flash(text), changed: () => paintLcd(),
  });

  // Undo (0.6): each new press, key or run of wheel turns starts a new undo step (RhythmProject.mark).
  let lastWheel = 0;
  document.addEventListener('pointerdown', () => pp?.mark?.(), true);
  document.addEventListener('keydown', (e) => { if (!e.repeat) pp?.mark?.(); }, true);
  document.addEventListener('wheel', () => { const now = performance.now(); if (now - lastWheel > 600) pp?.mark?.(); lastWheel = now; }, { capture: true, passive: true });

  // Mixer view: each track's level and pan under the pads (the knobs set them too).
  const panText = (v) => (v === 64 ? 'C' : v < 64 ? `L${64 - v}` : `R${v - 64}`);
  const levels = TRACKS.map((t, i) => {
    const input = h('input', { type: 'range', class: 'fader', min: 0, max: 127, value: 100, 'aria-label': `Track ${i + 1} level`, title: `Track ${i + 1} level (0-127; the default is 100). Double-click for 100.` });
    const out = h('output', { text: '100' });
    const pan = h('input', { type: 'range', class: 'pan', min: 0, max: 127, value: 64, 'aria-label': `Track ${i + 1} pan`, title: `Track ${i + 1} pan (centre 64). Double-click for centre.` });
    const pout = h('output', { class: 'pout', text: 'C' });
    input.addEventListener('input', () => { pp?.setLevel(i, +input.value); out.textContent = input.value; });
    input.addEventListener('dblclick', () => { input.value = 100; pp?.setLevel(i, 100); out.textContent = '100'; });
    pan.addEventListener('input', () => { pp?.setPan(i, +pan.value); pout.textContent = panText(+pan.value); });
    pan.addEventListener('dblclick', () => { pan.value = 64; pp?.setPan(i, 64); pout.textContent = 'C'; });
    return { input, out, pan, pout, cell: h('div', { class: 'lvl sample', 'data-track': i }, h('span', { text: t.label }), input, out, pan, pout) };
  });
  const mixbox = h('div', { class: 'mixbox', hidden: true }, levels.map((l) => l.cell));
  const sends = TRACKS.map((t, i) => {
    const input = h('input', { type: 'range', class: 'fader', min: 0, max: 127, value: 0, 'aria-label': `Track ${i + 1} send` });
    const out = h('output', { text: '0' });
    input.addEventListener('input', () => { pp?.setSend(i, st.fxMode, +input.value); out.textContent = input.value; });
    input.addEventListener('dblclick', () => { input.value = 0; pp?.setSend(i, st.fxMode, 0); out.textContent = '0'; });
    return { input, out, cell: h('div', { class: 'lvl sample', 'data-track': i }, h('span', { text: t.label }), input, out) };
  });
  const sendKind = ['reverb', 'delay'].map((k) => h('button', { type: 'button', 'data-kind': k, text: k === 'reverb' ? 'Reverb sends' : 'Delay sends', title: `Show and set each track's ${k} send (the macro knobs follow)`, onclick: () => setFxMode(k) }));
  const sendbox = h('div', { class: 'sendbox', hidden: true }, h('div', { class: 'seg sendkind' }, sendKind), h('div', { class: 'faderbox' }, sends.map((x) => x.cell)));
  function setFxMode(k) { if (st.fxMode === k) return; st.fxMode = k; flash(`The macro knobs and faders set each track's ${k} send.`); paint(); }
  function paintSends() {
    sendbox.dataset.kind = st.fxMode;
    sendKind.forEach((b) => { const on = b.dataset.kind === st.fxMode; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    sends.forEach((x, i) => {
      const v = pp?.loaded ? pp.send(i, st.fxMode) : 0;
      x.input.value = v; x.out.textContent = v; x.input.disabled = !pp?.loaded;
      x.input.title = `Track ${i + 1} ${st.fxMode} send (0-127). Double-click for 0.`;
      x.cell.classList.remove('auto');
    });
    paintMixLive();
  }
  function follow(input, out, live, base, text) {
    if (input.matches(':active')) return false;
    const v = live ?? base;
    if (+input.value !== v) { input.value = v; out.textContent = text(v); }
    return live != null && live !== base;
  }
  function paintMixLive() {
    if (!pp?.loaded) return;
    if (st.view === 'mixer' || st.view === 'gridfx') {
      levels.forEach((l, i) => {
        const a = follow(l.input, l.out, pp.liveMix(i, 'level'), pp.levels[i], String);
        const b = follow(l.pan, l.pout, pp.liveMix(i, 'pan'), pp.pans[i], panText);
        l.cell.classList.toggle('auto', a || b);
      });
    } else if (st.view === 'fx') {
      const key = `${st.fxMode}_send`;
      sends.forEach((x, i) => x.cell.classList.toggle('auto', follow(x.input, x.out, pp.liveMix(i, key), pp.send(i, st.fxMode), String)));
    }
  }
  // Tempo view.
  const bpm = h('input', { type: 'number', min: 40, max: 240, value: 120, 'aria-label': 'Tempo (BPM)' });
  const bpmRange = h('input', { type: 'range', min: 40, max: 240, value: 120, 'aria-label': 'Tempo' });
  const swing = h('input', { type: 'range', min: 20, max: 80, value: 50, 'aria-label': 'Swing' });
  const swingOut = h('output', { text: '50%' });
  const taps = [];
  const tap = h('button', { type: 'button', class: 'btn', text: 'Tap', title: 'Tap in time, at least three times, to set the tempo' });
  const setBpm = (v) => { pp?.setTempo(v); paintTempo(); };
  bpm.addEventListener('change', () => setBpm(+bpm.value || 120));
  bpmRange.addEventListener('input', () => setBpm(+bpmRange.value));
  swing.addEventListener('input', () => { pp?.setSwing(+swing.value); paintTempo(); });
  tap.addEventListener('click', () => tapTempo());
  function tapTempo() {
    const now = performance.now();
    if (taps.length && now - taps[taps.length - 1] > 2000) taps.length = 0;
    taps.push(now);
    if (taps.length > 5) taps.shift();
    if (taps.length >= 3) setBpm(60000 / ((taps[taps.length - 1] - taps[0]) / (taps.length - 1)));
  }
  const bigBpm = h('p', { class: 'bigbpm' });
  const tempobox = h('div', { class: 'tempobox', hidden: true }, bigBpm,
    h('label', { class: 'trow' }, h('span', { text: 'Tempo' }), bpmRange, bpm, tap),
    h('label', { class: 'trow' }, h('span', { text: 'Swing' }), swing, swingOut));
  function paintTempo() {
    const t = pp?.loaded ? pp.tempo : 120, sw = pp?.loaded ? pp.swing : 50;
    bigBpm.textContent = `${t} BPM`;
    if (document.activeElement !== bpm) bpm.value = t;
    bpmRange.value = t; swing.value = sw; swingOut.textContent = `${sw}%`;
    for (const el of [bpm, bpmRange, swing, tap]) el.disabled = !pp?.loaded;
  }
  for (let i = 0; i < 32; i++) {
    const pad = h('button', { type: 'button', class: 'pad', 'data-pad': i, tabindex: '-1' });
    st.pads.push(pad);
    grid.append(pad);
  }

  // Knobs: Master Volume, the eight macros (from the page), Master Filter.
  const dial = (label, { value, min = 0, max = 127, centre = null, onInput, title }) => {
    const sv = h('span', { class: 'dial', role: 'slider', tabindex: 0, 'aria-label': label, 'aria-valuemin': min, 'aria-valuemax': max, title });
    const cell = h('div', { class: 'ct-dial' }, sv, h('span', { class: 'cap', text: label }));
    let v = value();
    const show = () => {
      sv.style.setProperty('--a', `${-135 + 270 * (v - min) / (max - min)}deg`);
      sv.setAttribute('aria-valuenow', v);
      sv.classList.toggle('centre', centre != null && v === centre);
    };
    const set = (x) => { v = Math.max(min, Math.min(max, Math.round(x))); show(); onInput(v); };
    sv.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      sv.setPointerCapture(e.pointerId);
      const y0 = e.clientY, v0 = v;
      const move = (ev) => set(v0 + (y0 - ev.clientY) * (max - min) / 160);
      const end = () => { sv.removeEventListener('pointermove', move); sv.removeEventListener('pointerup', end); };
      sv.addEventListener('pointermove', move);
      sv.addEventListener('pointerup', end);
    });
    sv.addEventListener('dblclick', () => set(centre ?? value()));
    sv.addEventListener('keydown', (e) => { const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); set(v + d * (e.shiftKey ? 10 : 1)); } });
    show();
    return { cell, refresh: () => { v = value(); show(); } };
  };
  const vol = dial('Master Volume', { value: () => api.volume?.() ?? 80, min: 0, max: 100, onInput: (v) => api.setVolume?.(v), title: 'Master Volume (the page volume). Drag up or down.' });
  const filt = dial('Master Filter', { value: () => pp?.masterFilter ?? 64, centre: 64, onInput: (v) => pp?.setMasterFilter(v), title: 'Master Filter: left low-pass, right high-pass, centre off. Double-click for off.' });
  const macroSlot = h('div', { class: 'ct-macros', 'aria-label': 'Macros' });

  root.append(h('div', { class: 'ct' },
    h('div', { class: 'ct-knobs' }, vol.cell, macroSlot, filt.cell),
    h('div', { class: 'ct-body' },
      h('div', { class: 'c-l r1' }, vRec),
      h('div', { class: 'c-m r1 fnrow' }, h('span', { class: 'pair' }, downBtn, upBtn), stepPageBtn, vTempo, clearBtn, copyBtn, h('span', { class: 'pair' }, saveBtn, vProjects)),
      h('div', { class: 'c-r r1' }, shiftBtn),
      h('div', { class: 'c-l r2' }, vSample),
      h('div', { class: 'c-m r2 tracks-row', role: 'group', 'aria-label': 'Tracks' }, trackBtns),
      h('div', { class: 'c-r r2' }, vPatterns),
      h('div', { class: 'c-l rg stepcol' }, vNote, vVel, vGate, vPat),
      h('div', { class: 'c-m rg padzone' }, grid, dgrid.el, wave.el, tempobox),
      h('div', { class: 'c-r rg rightcol' }, vMixer, vFx, recBtn, playBtn),
      h('div', { class: 'c-m rs status' }, lcd, padInspBox, tools, mixbox, sendbox, hint))));

  // ---- pads
  const keyDown = new Map();   // pointerId -> note (Note view keys)
  grid.addEventListener('pointerdown', (e) => {
    const pad = e.target.closest('.pad');
    if (!pad) return;
    const d = pad.dataset;
    if (d.dsample != null) { e.preventDefault(); samplePadDown(+d.dsample, pad, e); return; }
    if (d.project != null) {
      e.preventDefault();
      const i = +d.project;
      if (st.saveArm) { doSave(i); return; }
      api.loadProject(i);
      return;
    }
    if (d.step != null) {
      e.preventDefault();
      if (!pp?.loaded || !viewPattern(st.track)) { flash('Choose a project in Projects view first.'); return; }
      const k = +d.step;
      if ((st.view === 'sample' || st.view === 'note') && !st.mode && st.flip == null) {
        // Shift-click (0.6): the step's micro steps, in Micro Step view.
        if (isShift(e)) { useShift(); st.sel = k; selectView('micro'); flash(`Step ${k + 1}'s micro steps: pads 17-22 (or the boxes under the LCD). Note or Sample goes back.`); return; }
        stepHold(k);
        return;
      }
      stepPress(k, e);
      return;
    }
    if (d.val != null) { e.preventDefault(); valuePress(+d.val); return; }
    if (d.pattern != null) {
      e.preventDefault();
      const t = +d.ptrack, pt = +d.pattern;
      const held = st.held?.kind === 'pattern' && st.held.track === t;
      if (held) pp?.selectPattern(t, st.held.index, {}), pp?.selectPattern(t, pt, { extend: true });
      else pp?.selectPattern(t, pt, { extend: isShift(e) });
      useShift();
      if (!held) st.held = { kind: 'pattern', track: t, index: pt, id: e.pointerId };
      return;
    }
    if (d.scene != null) { e.preventDefault(); scenePress(+d.scene, e); return; }
    if (d.mute != null) { e.preventDefault(); const t = +d.mute; pp?.setMute(t, !pp.mutes[t]); return; }
    if (d.delay != null) { e.preventDefault(); const n = +d.delay; pp?.setDelayPreset(n); st.fxMode = 'delay'; flash(`Delay ${n + 1}: ${DELAY_NAMES[n]}. The macro knobs are now delay sends.`); paint(); return; }
    if (d.reverb != null) { e.preventDefault(); const n = +d.reverb; pp?.setReverbPreset(n); st.fxMode = 'reverb'; flash(`Reverb ${n + 1}: ${REVERB_NAMES[n]}. The macro knobs are now reverb sends.`); paint(); return; }
    if (d.fxon != null) { e.preventDefault(); pp?.setFxOn(!pp.fxOn); flash(pp?.fxOn ? 'FX on: reverb and delay are heard.' : 'FX off: reverb and delay are bypassed (the sends are kept).'); return; }
    if (d.scsrc != null) { e.preventDefault(); const s = +d.scsrc; pp?.setSidechainSource(st.scTrack, s); flash(`Track ${st.scTrack + 1} is ducked by track ${s + 1}${pp.sidechain(st.scTrack).preset ? '' : ' (choose a preset to turn its side chain on)'}.`); paint(); return; }
    if (d.scpreset != null) { e.preventDefault(); const t = +d.sctrack, n = +d.scpreset; st.scTrack = t; pp?.setSidechainPreset(t, n); flash(n ? `Track ${t + 1}: side chain preset ${n}, ducked by track ${pp.sidechain(t).source + 1} (top row to change).` : `Track ${t + 1}: side chain off.`); paint(); return; }
    if (d.recall != null) { e.preventDefault(); pp?.setMuteRecall(!pp.muteRecall); flash(`Mute Recall ${pp?.muteRecall ? 'on: scenes bring back the mutes saved with them' : 'off: scenes keep the current mutes'}.`); return; }
    if (d.smode != null) { e.preventDefault(); sampleModePress(d.smode); return; }
    if (d.gfxlatch != null) { e.preventDefault(); pp?.gridFx.setLatch(!pp.gridFx.latch); return; }
    if (d.gfx != null) {
      e.preventDefault();
      const i = +d.gfx, fx = pp?.proj?.gridFx?.[i];
      if (!gridFxSettings(fx)) { flash(`Grid FX ${i + 1} is empty.`); return; }
      pp.gridFx.press(i, e.pointerId);
      return;
    }
    if (d.drumhit != null) {
      e.preventDefault();
      const t = +d.drumhit;
      hitTrack(t, { slot: activeSample(t) });
      pad.classList.add('down'); setTimeout(() => pad.classList.remove('down'), 120);
      return;
    }
    if (d.note == null) return;
    e.preventDefault();
    const note = +d.note;
    pad.setPointerCapture?.(e.pointerId);
    keyDown.set(e.pointerId, note);
    pad.classList.add('down');
    keyPress(note);
  });
  const up = (e) => {
    if (st.held?.id === e.pointerId) st.held = null;
    const n = keyDown.get(e.pointerId);
    if (n == null) return;
    keyDown.delete(e.pointerId);
    for (const p of st.pads) p.classList.remove('down');
    keyRelease(n);
  };
  grid.addEventListener('pointerup', up);
  grid.addEventListener('pointercancel', up);
  document.addEventListener('pointerup', (e) => { if (st.held?.id === e.pointerId) st.held = null; pp?.gridFx.release(e.pointerId); });
  document.addEventListener('pointercancel', (e) => pp?.gridFx.release(e.pointerId));
  grid.addEventListener('pointerover', (e) => {
    const pad = e.target.closest('.pad');
    const k = pad?.dataset.project != null ? `p${pad.dataset.project}` : pad?.dataset.dsample != null ? `d${pad.dataset.dsample}` : pad?.dataset.step != null ? `s${pad.dataset.step}` : null;
    if (k === st.hover) return;
    st.hover = k;
    paintLcd();
  });
  grid.addEventListener('pointerleave', () => { st.hover = null; paintLcd(); });
  // Patterns view: double-click a pattern to edit it in the drum grid or piano roll (the one used
  // last), whichever pattern is playing. Its button (Pads) goes back to Patterns.
  grid.addEventListener('dblclick', (e) => {
    const pad = e.target.closest('.pad');
    if (st.view !== 'patterns' || pad?.dataset.pattern == null || !pp?.loaded) return;
    const t = +pad.dataset.ptrack, p = +pad.dataset.pattern;
    st.gridFrom = 'patterns';
    selectTrack(t);
    st.gridFocus = { t, p };
    st.sel = null;
    selectView('grid');
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (chainPick.waiting(pp) != null) { chainPick.cancel(); paint(); }
    if (st.mode || st.saveArm || st.flip != null || st.stepFlip != null) { st.mode = null; st.dupSrc = null; st.saveArm = false; st.flip = null; st.stepFlip = null; paint(); }
  });

  // A hit played by hand on track t (Drum Pads, sample pads, keys): heard, and recorded while
  // recording and playing.
  let recHeld = null;
  function hitTrack(t, { slot = null, note = 60 } = {}) {
    const smp = slot ?? activeSample(t);
    api.audition(smp, t, note);
    if (st.rec && pp?.playing) return pp.recHit(t, { slot, note, vel: velocity() });
    return null;
  }
  // Note view keys: play the track's sample at the note; with a step held, give it the note.
  function keyPress(note) {
    st.lastNote = note;
    st.keyHeld = note;
    const vp = pp?.loaded ? viewPattern(st.track) : null;
    if (st.heldStep != null && vp) {
      if (st.heldStepInfo) st.heldStepInfo.used = true;
      pp.setStepNote(st.track, vp.index, st.heldStep, note, velocity());
      api.audition(activeSample(st.track), st.track, note);
      flash(`Step ${st.heldStep + 1} plays ${noteName(note)}.`);
      paint();
      return;
    }
    recHeld = hitTrack(st.track, { note });
    paintPads();
  }
  function keyRelease() {
    st.keyHeld = null;
    if (recHeld) { pp.recNoteOff(recHeld); recHeld = null; }
  }

  // Sample view's sample pads: a quick tap makes it the track's sample; a longer press only plays
  // it and arms a sample flip (User Guide pp. 30-31). A step armed by a long press takes it.
  function samplePadDown(slot, pad, e) {
    const t = st.track, down = performance.now();
    api.audition(slot, t);
    if (st.rec && pp?.playing) { pp.recHit(t, { slot, vel: velocity() }); pad.classList.add('down'); setTimeout(() => pad.classList.remove('down'), 120); return; }
    pad.classList.add('down');
    const upFn = () => {
      pad.classList.remove('down');
      window.removeEventListener('pointerup', upFn);
      window.removeEventListener('pointercancel', upFn);
      if (st.stepFlip != null && pp?.loaded) {
        const vp = viewPattern(t);
        if (vp) pp.flipStep(t, vp.index, st.stepFlip, slot, velocity(), { keep: true });
        flash(`Step ${st.stepFlip + 1} plays ${pad3(slot + 1)} ${api.sampleName(slot) || ''}.`);
        st.stepFlip = null;
        paint();
        return;
      }
      if (performance.now() - down < 500) {
        if (st.flip != null) { st.flip = null; paint(); return; }
        chooseSample(t, slot);
        paint();
      } else {
        st.flip = st.flip === slot ? null : slot;
        paint();
        if (st.flip != null) flash(`Sample flip: press steps to give them sample ${pad3(slot + 1)} ${api.sampleName(slot) || ''} (a step that already plays it loses its hit). Press the sample pad again or Esc to finish.`);
      }
    };
    window.addEventListener('pointerup', upFn);
    window.addEventListener('pointercancel', upFn);
  }
  // Sample and Note views' steps: a quick tap adds or removes the hit; holding a step shows its
  // sample (Sample view) or lets a key give it a note (Note view); a long press in Sample view arms
  // the step for a sample flip.
  let lastStepTap = null;
  function stepHold(k) {
    const t = st.track, vp = viewPattern(t), down = performance.now();
    if (st.stepFlip === k) { st.stepFlip = null; paint(); return; }
    st.stepFlip = null;
    st.heldStep = k;
    st.heldStepInfo = { k, used: false };
    // A key already held gives the step its note (hold a note pad and press a step, p. 33).
    if (st.view === 'note' && st.keyHeld != null) {
      pp.setStepNote(t, vp.index, k, st.keyHeld, velocity());
      st.heldStepInfo.used = true;
    }
    const smp = pp.stepSample(t, vp.index, k);
    if (smp != null && st.view === 'sample') st.dpage[t] = Math.floor(smp / 16);
    paint();
    const upFn = () => {
      window.removeEventListener('pointerup', upFn);
      window.removeEventListener('pointercancel', upFn);
      const used = st.heldStepInfo?.used;
      st.heldStep = null;
      st.heldStepInfo = null;
      if (used) { paint(); return; }
      if (performance.now() - down < 500 || st.view === 'note') {
        // 0.6, as the drum grid (Ian): a press on an empty step adds a hit; on a hit it plays it and
        // chooses it (its values under the LCD); a second press soon after removes it.
        const now = performance.now(), again = lastStepTap && lastStepTap.k === k && lastStepTap.t === t && now - lastStepTap.at < 400;
        st.sel = k;
        if (pp.stepHas(t, vp.index, k) && !again) {
          lastStepTap = { k, t, at: now };
          api.audition(pp.stepSample(t, vp.index, k), t, pp.stepNote(t, vp.index, k));
          paint();
        } else {
          lastStepTap = null;
          padToggle(t, vp.index, k);
        }
      } else {
        st.stepFlip = k;
        paint();
        flash(`Step ${k + 1} is armed: tap a sample pad to give it that sample (▼ ▲ for other pages). Press the step again or Esc to cancel.`);
      }
    };
    window.addEventListener('pointerup', upFn);
    window.addEventListener('pointercancel', upFn);
  }
  // Chains: double-click the first scene and click the last (scenechain.js); ⌘/Alt-click the last;
  // or, by touch, hold one and press another.
  function scenePress(i, e) {
    if (!pp?.loaded) return;
    if (isShift(e)) {
      useShift();
      const muted = pp.mutes.map((m, t) => (m ? String(t + 1) : null)).filter(Boolean);
      pp.storeScene(i);
      flash(`Scene ${i + 1} stored: the patterns playing now${muted.length ? `, with track${muted.length > 1 ? 's' : ''} ${muted.join(', ')} muted` : ', no tracks muted'}. Save keeps it.`);
      return;
    }
    if (st.mode === 'clear') { chainPick.cancel(); pp.clearScene(i); flash(`Scene ${i + 1} cleared: pattern 1 for every track, no mutes.`); return; }
    if (st.mode === 'dup') {
      if (st.dupSrc == null) { st.dupSrc = i; paint(); flash(`Copying scene ${i + 1}: press the scenes to copy it to. Duplicate again stops.`); return; }
      pp.copyScene(st.dupSrc, i);
      flash(st.dupSrc === i ? `That is scene ${i + 1} itself: press another scene to copy it to.` : `Scene ${st.dupSrc + 1} copied to scene ${i + 1}.`);
      return;
    }
    const held = st.held?.kind === 'scene';
    if (held) { chainPick.cancel(); pp.selectScene(st.held.index); pp.selectScene(i, { chain: true }); }
    else if (e.metaKey || e.altKey) { chainPick.cancel(); pp.selectScene(i, { chain: true }); }
    else { const msg = chainPick.press(pp, i); if (msg) flash(msg); paint(); }
    if (!held) st.held = { kind: 'scene', index: i, id: e.pointerId };
  }
  // Sample Mode view (p. 32): pads 25-27 playback mode, 28 Reverse, 29 Choke, 31 Keyboard, 32 Slice.
  function sampleModePress(what) {
    if (!pp?.loaded) { flash('Load a project first: the sample mode belongs to the project\'s track.'); return; }
    const t = st.track;
    if (what.startsWith('mode')) { const m = +what.slice(4); pp.setTrackSetting(t, 'mode', m); flash(`Track ${t + 1}: ${PLAYBACK_MODES[m]}.`); }
    else if (what === 'reverse') { const on = !pp.trackSetting(t, 'reverse'); pp.setTrackSetting(t, 'reverse', on ? 1 : 0); flash(`Track ${t + 1}: Reverse ${on ? 'on' : 'off'}.`); }
    else if (what === 'choke') { const on = !pp.trackSetting(t, 'choke'); pp.setTrackSetting(t, 'choke', on ? 1 : 0); flash(`Track ${t + 1}: Choke ${on ? 'on: it cuts, and is cut by, the other choked tracks' : 'off'}.`); }
    else if (what === 'keys') { pp.setTrackSetting(t, 'slice', 0); flash(`Track ${t + 1}: Keyboard (Note view plays the sample chromatically).`); }
    else if (what === 'slice') { pp.setTrackSetting(t, 'slice', 1); flash(`Track ${t + 1}: Slice is saved, but the browser still plays the whole sample (slice playback isn't built yet).`); }
    else if (what.startsWith('n')) { pp.setTrackSetting(t, 'slices', +what.slice(1)); flash(`Track ${t + 1}: ${what.slice(1)} slices.`); }
    paint();
  }

  window.addEventListener('resize', () => { if (st.view === 'grid' && !root.hidden) dgrid.paint(); if (st.view === 'wave' && !root.hidden) wave.paint(); });
  function selectTrack(i) {
    st.track = i;
    st.flip = null;
    st.stepFlip = null;
    st.dupSrc = null;
    st.dpage[i] = Math.floor(activeSample(i) / 16);
    st.waveSlot = null;
    paint();
  }
  function selectView(id) {
    chainPick.cancel();
    pp?.gridFx.clear(true);
    st.view = id;
    st.flip = null;
    st.stepFlip = null;
    if (!STEP_VIEWS.includes(id)) { st.mode = st.view === 'mixer' ? st.mode : null; st.dupSrc = null; }
    if (id === 'sidechain') { st.scPage = Math.floor(st.track / 2); st.scTrack = st.track; }
    paint();
  }
  const viewPaged = () => st.view === 'projects' || (st.view === 'patterns' && pp?.loaded);
  const samplePaged = () => st.view === 'sample';
  const pageCount = () => (samplePaged() ? Math.ceil(api.sampleCount() / 16) : viewPaged() ? 2 : 0);
  const getPage = () => (samplePaged() ? st.dpage[st.track] : st.vpage[st.view]);
  const setPage = (k) => { if (samplePaged()) st.dpage[st.track] = k; else st.vpage[st.view] = k; };
  const activeSample = (t) => (pp?.loaded ? pp.defaultSample(t) : st.drum[t]);
  function chooseSample(t, slot) {
    st.drum[t] = slot;
    st.dpage[t] = Math.floor(slot / 16);
    if (pp?.loaded) pp.setDrumSample(t, slot);
  }

  function flash(text) {
    st.msg = text;
    clearTimeout(st.msgTimer);
    st.msgTimer = setTimeout(() => { st.msg = ''; paintHint(); }, 7000);
    paintHint();
  }
  function paintHint() { hint.textContent = st.msg || hint.dataset.text || '\u00a0'; hint.classList.toggle('msg', !!st.msg); }
  function setHint(help, prompt = '') { info.set(help); hint.dataset.text = prompt.trim(); paintHint(); }
  function setMixMode(m) {
    if (st.mixMode === m) return;
    st.mixMode = m;
    flash(m === 'pan' ? 'The macro knobs pan each track (▲ for levels).' : 'The macro knobs set each track\'s level (▼ for pan).');
    paint();
  }
  // What the macro knobs control in this view: levels or pans (Mixer, Grid FX), sends (FX), or
  // null for the track's own macros.
  function mixKnobs() {
    if (!pp?.loaded || root.hidden) return null;
    if (st.view === 'fx') return fxKnobs();
    if (st.view !== 'mixer' && st.view !== 'gridfx') return null;
    const pan = st.mixMode === 'pan';
    const key = pan ? 'pan' : 'level';
    return {
      pan, mode: st.mixMode, name: key, key, def: pan ? 64 : 100,
      live: (k) => pp.liveMix(k, key),
      label: (k) => `Track ${k + 1}`,
      get: (k) => (pan ? pp.pans : pp.levels)[k],
      text: (v) => (pan ? panText(v) : String(v)),
      set: (k, v) => {
        if (st.mode === 'clear') {
          const p = viewPattern(k)?.index;
          if (pan && v > pp.pans[k]) { pp.setPan(k, 64); flash(`Track ${k + 1} back in the centre.`); return; }
          const gone = p != null && pp.clearMixAutomation(k, key, p);
          flash(gone ? `Track ${k + 1}: recorded ${key} movements deleted from pattern ${p + 1}.` : `Track ${k + 1}: no recorded ${key} movements in pattern ${p == null ? '-' : p + 1}.`);
          return;
        }
        if (pp.recKnob(k, key, v)) return;
        if (pan) pp.setPan(k, v); else pp.setLevel(k, v);
      },
    };
  }
  function fxKnobs() {
    const kind = st.fxMode, key = `${kind}_send`;
    return {
      pan: false, mode: kind, name: `${kind} send`, def: 0, key,
      live: (k) => pp.liveMix(k, key),
      colour: (k, v) => `color-mix(in srgb, ${kind === 'reverb' ? '#f4e2b0' : '#ffab7a'} ${Math.round(20 + (v / 127) * 80)}%, #24242e)`,
      label: (k) => `Track ${k + 1}`,
      get: (k) => pp.send(k, kind),
      text: (v) => String(v),
      set: (k, v) => {
        if (st.mode === 'clear') {
          const p = viewPattern(k)?.index;
          const gone = p != null && pp.clearMixAutomation(k, key, p);
          flash(gone ? `Track ${k + 1}: recorded ${kind} send movements deleted from pattern ${p + 1}.` : `Track ${k + 1}: no recorded ${kind} send movements in pattern ${p == null ? '-' : p + 1}.`);
          return;
        }
        if (pp.recKnob(k, key, v)) return;
        pp.setSend(k, kind, v);
      },
    };
  }
  function setMode(m) { chainPick.cancel(); st.mode = m; st.dupSrc = null; paint(); }
  const velocity = () => (st.fixedVel ? FIXED_VELOCITY : api.velocity?.() ?? 100);
  const pageBase = () => st.spage[st.track] * 16;
  function editTarget() {
    const vp = viewPattern(st.track);
    if (!vp) return null;
    return { t: st.track, p: vp.index, pat: vp.pat, set: pp.raw(st.track, vp.index).settings };
  }
  const isLong = (set) => set.playbackEnd > 15 || set.playbackStart > 15;
  function auditionStep(t, p, k) {
    if (pp.playing || !pp.stepHas(t, p, k)) return;
    api.audition(pp.stepSample(t, p, k), t, pp.stepNote(t, p, k));
  }
  function stepPress(k, e) {
    const tg = editTarget();
    if (!tg) { flash('Choose a project in Projects view first.'); return; }
    const { t, p } = tg;
    if (st.view === 'pattern') {
      if (isShift(e)) pp.setStart(t, p, k); else pp.setEnd(t, p, k);
      useShift();
      return;
    }
    if (st.mode === 'clear') { pp.clearStep(t, p, k); flash(`Step ${k + 1} cleared.`); return; }
    if (st.mode === 'dup') {
      if (st.dupSrc == null) { st.dupSrc = k; paint(); flash(`Copying step ${k + 1}: press the steps to copy it to. Duplicate again stops.`); return; }
      pp.copyStep(t, p, st.dupSrc, k);
      flash(`Step ${st.dupSrc + 1} copied to step ${k + 1}.`);
      return;
    }
    if (st.view === 'sample' && st.flip != null) { if (pp.flipStep(t, p, k, st.flip, velocity())) api.audition(st.flip, t); return; }
    if (st.view === 'sample' || st.view === 'note') return;
    st.sel = k;
    auditionStep(t, p, k);
    paint();
  }
  // The bottom rows of Velocity (16-pad fader), Gate (16 steps), Micro Step (pads 17-22),
  // Probability (8 pads) and Pattern Settings (sync rate, play order).
  function valuePress(i) {
    const tg = editTarget();
    if (!tg) return;
    const { t, p } = tg;
    if (st.view === 'pattern') { if (i < 8) pp.setRate(t, p, 7 - i); else pp.setDirection(t, p, i - 12); return; }
    const k = st.sel;
    if (k == null) { flash('Choose a step first (top two rows).'); return; }
    if (st.view === 'micro') {
      if (i > 5) return;
      const mic = pp.toggleMicro(t, p, k, i, activeSample(t), velocity());
      if (mic[i]) api.audition(pp.stepSample(t, p, k), t, pp.stepNote(t, p, k));
      flash(mic.some(Boolean) ? `Step ${k + 1} plays on micro step${mic.filter(Boolean).length > 1 ? 's' : ''} ${mic.flatMap((on, m) => (on ? [m + 1] : [])).join(', ')}.` : `Step ${k + 1} is empty now.`);
      return;
    }
    if (!pp.stepHas(t, p, k)) { flash(`Step ${k + 1} has no hit, so it has no ${st.view}.`); return; }
    if (st.view === 'velocity') pp.setVelocity(t, p, k, i === 15 ? 127 : (i + 1) * 8);
    else if (st.view === 'gate') {
      // The highest lit pad again shortens the gate by a sixth of a step, back to whole after five.
      const g = pp.raw(t, p).steps[k].gate;
      let ng = (i + 1) * 6;
      if (g > i * 6 && g <= (i + 1) * 6) { ng = g - 1; if (ng <= i * 6) ng = (i + 1) * 6; }
      pp.setGate(t, p, k, ng);
    } else if (st.view === 'probability') pp.setProbability(t, p, k, i);
  }
  function stepPagePress() {
    const tg = editTarget();
    if (!tg) { flash('Choose a project in Projects view first.'); return; }
    const { t, p, set } = tg;
    if (st.mode === 'clear') { pp.shortenPattern(t, p); st.spage[t] = 0; flash('The pattern is back to 16 steps. Steps 17-32 are kept for when it grows again.'); return; }
    if (st.mode === 'dup') { pp.doublePattern(t, p); flash('Steps 1-16 copied to 17-32: the pattern is 32 steps.'); return; }
    if (!isLong(set)) { pp.extendPattern(t, p); st.spage[t] = 0; flash('The pattern is 32 steps now. Press 1-16/17-32 again to see steps 17-32.'); return; }
    st.spage[t] ^= 1;
    holdPage();
    paint();
  }
  function doSave(slot) {
    const from = pp.entry.slot;
    const list = api.projects?.() ?? [];
    const over = slot !== from && !list[slot]?.empty;
    const e = pp.save(slot);
    st.saveArm = false;
    flash(`Saved "${e.name}" ${slot === from ? `in project ${slot + 1}` : `to project ${slot + 1}${over ? ' (replacing what was there)' : ''}`}. It is in the browser's copy of the pack (kept between visits); Download pack writes the file.`);
    api.projectSaved?.(slot);
    paint();
  }

  // ▼ ▲: pages (Sample, Projects, Patterns), level / pan (Mixer), side chain pages, the octave.
  function stepPage(dir) {
    const n = pageCount();
    if (n) { setPage(Math.max(0, Math.min(n - 1, getPage() + dir))); paint(); return; }
    if (st.view === 'mixer' || st.view === 'gridfx') { setMixMode(dir < 0 ? 'pan' : 'level'); return; }
    if (st.view === 'sidechain') { const pg = Math.max(0, Math.min(3, st.scPage + dir)); if (pg !== st.scPage) { st.scPage = pg; st.scTrack = pg * 2; flash(`Side chain for tracks ${pg * 2 + 1} and ${pg * 2 + 2}.`); paint(); } return; }
    if (st.view === 'note' || st.view === 'expand') { api.setOctave?.(api.octave() + dir); paint(); }
  }
  function paintPages() {
    const n = pageCount();
    const paged = n > 0;
    if (paged) setPage(Math.min(getPage(), n - 1));
    const live = (st.view === 'mixer' || st.view === 'gridfx' || st.view === 'sidechain') && !!pp?.loaded;
    const keys = ['note', 'expand'].includes(st.view);
    downBtn.classList.toggle('idle', !live && (paged ? getPage() === 0 : !keys || api.octave() <= 0));
    upBtn.classList.toggle('idle', !live && (paged ? getPage() >= n - 1 : !keys || api.octave() >= 6));
    const stepView = STEP_VIEWS.includes(st.view);
    const projEdit = !!pp?.loaded && pp.edited;
    const gridable = !!pp?.loaded && (stepView || st.view === 'grid' || st.view === 'wave');
    projRevertBtn.hidden = !projEdit;
    gridBtn.hidden = pianoBtn.hidden = trackerBtn.hidden = waveBtn.hidden = takeBtn.hidden = !gridable;
    gridBtn.textContent = st.view === 'grid' && dgrid.mode === 'grid' ? 'Pads' : 'Drum grid';
    pianoBtn.textContent = st.view === 'grid' && dgrid.mode === 'piano' ? 'Pads' : 'Piano roll';
    trackerBtn.textContent = st.view === 'grid' && dgrid.mode === 'tracker' ? 'Pads' : 'Tracker';
    waveBtn.textContent = st.view === 'wave' ? 'Pads' : 'Waveform';
    const waiting = api.takeWaiting() && !takeShown();
    takeBtn.textContent = waiting ? 'Unsaved recording' : 'Resample';
    takeBtn.title = waiting ? 'Go back to the recording that is not in a slot yet' : 'Record the chosen track\'s pattern or scene into a new sample';
    copyBtn.classList.toggle('on', st.mode === 'dup');
    copyBtn.classList.toggle('idle', !((stepView || st.view === 'mixer') && pp?.loaded));
    clearBtn.classList.toggle('on', st.mode === 'clear');
    downBtn.classList.toggle('lit', (['mixer', 'gridfx'].includes(st.view) && st.mixMode !== 'pan'));
    upBtn.classList.toggle('lit', (['mixer', 'gridfx'].includes(st.view) && st.mixMode === 'pan'));
    clearBtn.classList.toggle('idle', !pp?.loaded);
    const tg = pp?.loaded ? editTarget() : null;
    const long = !!tg && isLong(tg.set);
    if (!long) st.spage[st.track] = 0;
    stepPageBtn.classList.toggle('idle', !tg || !stepView);
    stepPageBtn.dataset.page = long ? String(st.spage[st.track] + 1) : '';
    saveBtn.classList.toggle('idle', !pp?.loaded);
    saveBtn.classList.toggle('armed', st.saveArm);
    saveBtn.classList.toggle('edited', !!pp?.edited);
    api.knobsChanged?.();
  }
  function pageText() {
    const n = pageCount();
    if (!n) return '';
    const k = getPage();
    if (samplePaged()) return ` · samples ${k * 16 + 1}–${k * 16 + 16} (page ${k + 1} of ${n})`;
    return st.view === 'patterns' ? ` · patterns ${k * 4 + 1}–${k * 4 + 4}` : ` · ${k * 32 + 1}–${(k + 1) * 32}`;
  }

  function paintLcd() {
    const v = VIEWS.find((x) => x.id === st.view);
    let text = `Track ${st.track + 1} · ${v.label}`;
    if (st.view === 'projects') {
      const list = api.projects?.() ?? [];
      const i = st.hover?.startsWith?.('p') ? +st.hover.slice(1) : pp?.loaded ? pp.entry.slot : null;
      text = `Projects${i != null ? ` · ${i + 1} ${list[i]?.empty ? '(empty)' : list[i]?.name || '(no name)'}` : ''}`;
    } else if (pp?.loaded && ['patterns', 'mixer', 'gridfx', 'tempo', 'fx', 'sidechain', 'drumpads'].includes(st.view)) {
      const from = st.view === 'mixer' ? chainPick.waiting(pp) : null;
      const sc = from != null ? `chain ${from + 1}–? (click the last)` : pp.custom ? 'patterns chosen here' : pp.sceneChain.end > pp.sceneChain.start ? `scenes ${pp.sceneChain.start + 1}–${pp.sceneChain.end + 1}` : `scene ${pp.scene + 1}`;
      text = `${v.label} · ${pp.entry.slot + 1} ${pp.song.name} · ${sc}${st.pos?.scene != null && pp.playing ? ` · playing scene ${st.pos.scene + 1}` : ''}`;
    }
    if (pp?.loaded && STEP_VIEWS.includes(st.view)) text += stepText();
    if (st.view === 'sample' || st.view === 'samplemode') {
      const vp = pp?.loaded ? viewPattern(st.track) : null;
      const hs = st.hover?.startsWith?.('s') ? +st.hover.slice(1) : st.heldStep ?? st.stepFlip;
      const nm = (i) => `${pad3(i + 1)} ${api.sampleName(i) || '(empty)'}`;
      if (st.hover?.startsWith?.('d')) text += ` · sample ${nm(+st.hover.slice(1))}`;
      else if (hs != null && vp) { const smp = pp.stepSample(st.track, vp.index, hs); text += ` · step ${hs + 1}: ${smp == null ? 'no hit' : `${nm(smp)}${smp !== activeSample(st.track) ? ' (its own sample)' : ''}`}`; }
      else text += ` · ${nm(activeSample(st.track))}`;
    }
    if ((st.view === 'note' || st.view === 'expand')) text += ` · octave C${api.octave()} · next step ${noteName(st.lastNote)}`;
    if (st.view === 'velocity' && st.fixedVel) text += ' · Fixed Velocity';
    if (st.view === 'grid') text = text.replace('Drum grid', dgrid.mode === 'piano' ? 'Piano roll' : dgrid.mode === 'tracker' ? `Tracker · track ${st.track + 1}` : 'Drum grid');
    if (takeShown()) text = `Recording · ${api.wave.take.from()}${wave.length ? ` · ${(wave.length / 48000).toFixed(3)} s` : ''}`;
    else if (st.view === 'wave') { const i = waveSlot(), by = api.usedBy?.(i); text = `Waveform · ${pad3(i + 1)} ${api.sampleName(i) || '(empty)'}${wave.slot === i ? ` · ${(wave.length / 48000).toFixed(3)} s` : ''}${by ? ` · played by ${by}` : ''}`; }
    if (st.view === 'grid' && pp?.loaded) {
      const fp = st.gridFocus?.t === st.track ? st.gridFocus.p : viewPattern(st.track)?.index;
      text += ` · pattern ${fp != null ? fp + 1 : '-'}${st.gridFocus?.t === st.track ? ' (chosen in Patterns)' : ''}${st.sel != null ? ` · step ${st.sel + 1}` : ''}`;
      if (st.gridStatus) text = `${dgrid.mode !== 'grid' ? `${dgrid.mode === 'piano' ? 'Piano roll' : 'Tracker'} · track ${st.track + 1} · pattern ${fp != null ? fp + 1 : '-'}${st.gridFocus?.t === st.track ? ' (chosen in Patterns)' : ''}` : 'Drum grid'} · ${st.gridStatus}`;
    }
    if (pp?.loaded && pp.edited && (STEP_VIEWS.includes(st.view) || ['projects', 'grid'].includes(st.view))) text += ' · edited, not saved';
    lcd.textContent = text + pageText();
  }

  function viewPattern(track) {
    if (!pp?.loaded) return null;
    const p = st.pos?.tracks?.[track]?.pattern ?? pp.sel[track].start;
    return { index: p, pat: pp.song.tracks[track].patterns[p] };
  }
  // A step pad on the top rows: lit where it plays; pink for a sample flip (Sample view); the
  // step's note in Note view.
  function stepClass(k, vp) {
    let cls = `pad step t${st.track + 1}`;
    const step = vp?.pat?.steps[k];
    const has = !!step?.hits.length;
    if (vp && (k < vp.pat.start || k > vp.pat.end)) cls += ` outside${has ? ' has' : ''}`;
    else if (has) {
      cls += ' on sample';
      if (pp?.loaded) {
        const smp = pp.stepSample(st.track, vp.index, k);
        if (st.flip != null && smp === st.flip) cls += ' flipmark';
        else if (smp !== activeSample(st.track)) cls += ' flip';
      }
    }
    if (vp && !['sample', 'note', 'pattern'].includes(st.view) && st.sel === k) cls += ' sel';
    if (vp && ['sample', 'note'].includes(st.view) && st.sel === k) cls += ' cursel';   // the step in the box under the LCD (0.7.5)
    if (st.heldStep === k || st.stepFlip === k) cls += ' armed';
    if (st.mode === 'dup' && st.dupSrc === k) cls += ' src';
    return cls;
  }
  function keyNote(row, col, oct, rows) {
    // rows: 2 (Note view: bottom two rows) or 4 (Expanded: two octaves, the upper one on top).
    const pair = rows === 4 && row < 2 ? 1 : 0;
    const semi = row % 2 ? WHITE[col] : BLACK[col];
    return semi == null ? null : (oct + 1 + pair) * 12 + semi;
  }
  function clearPad(p) {
    for (const k of Object.keys(p.dataset)) if (k !== 'pad') delete p.dataset[k];
    p.style.removeProperty('--c');
    p.removeAttribute('title'); p.removeAttribute('aria-pressed'); p.removeAttribute('aria-label');
    p.textContent = '';
  }
  // Sample, Note and Expanded Note views.
  function paintPads() {
    const t = st.track;
    const oct = api.octave();
    const vp = viewPattern(t);
    const base = pageBase();
    const expand = st.view === 'expand';
    const held = st.heldStep ?? st.stepFlip;
    const stepNote = vp && held != null && pp.stepHas(t, vp.index, held) ? pp.stepNote(t, vp.index, held) : null;
    st.pads.forEach((p, i) => {
      clearPad(p);
      const row = Math.floor(i / 8), col = i % 8;
      let cls = 'pad', label = '';
      if (!expand && row < 2) {
        const k = base + row * 8 + col;
        cls = stepClass(k, vp);
        p.dataset.step = k;
        if (vp) {
          label = String(k + 1);
          if (st.view === 'note' && pp.stepHas(t, vp.index, k)) label = noteName(pp.stepNote(t, vp.index, k));
          p.setAttribute('aria-label', `Step ${k + 1}`);
        }
      } else if (st.view === 'sample') {
        const slot = st.dpage[t] * 16 + (row - 2) * 8 + col;
        if (slot < api.sampleCount()) {
          const stepSmp = held != null && vp ? pp.stepSample(t, vp.index, held) : null;
          cls += ` dsample t${t + 1}${slot === activeSample(t) ? ' lit' : ''}${st.flip === slot || stepSmp === slot ? ' flipsrc' : ''}${api.sampleName(slot) ? '' : ' empty'}`;
          p.dataset.dsample = slot;
          label = String(slot + 1);
          p.title = `${pad3(slot + 1)} ${api.sampleName(slot) || '(empty)'}`;
        } else cls += ' off';
      } else {
        const note = keyNote(row, col, oct, expand ? 4 : 2);
        if (note != null && note >= 0 && note <= 127) {
          cls += `${row % 2 ? ' key white' : ' key black'} t${t + 1}`;
          if (note % 12 === 0) { cls += ' root'; label = noteName(note); }
          if (note === stepNote || (stepNote == null && note === st.lastNote)) cls += ' instep';
          p.dataset.note = note;
          p.setAttribute('aria-label', noteName(note));
        } else cls += ' off';
      }
      p.className = cls;
      p.textContent = label;
    });
  }

  function paintStepView() {
    const vp = viewPattern(st.track);
    const tg = vp ? editTarget() : null;
    const base = pageBase();
    if (tg && (st.sel == null || st.sel < base || st.sel >= base + 16)) {
      st.sel = null;
      for (let k = base; k < base + 16; k++) if (pp.stepHas(tg.t, tg.p, k)) { st.sel = k; break; }
      st.sel ??= base;
    }
    const k = st.sel;
    const has = tg && k != null && pp.stepHas(tg.t, tg.p, k);
    const raw = has ? pp.raw(tg.t, tg.p).steps[k] : null;
    const shiftOn = shift.on || shift.held;
    st.pads.forEach((p, i) => {
      clearPad(p);
      const row = Math.floor(i / 8), col = i % 8;
      if (row < 2) {
        const sk = base + row * 8 + col;
        let cls = stepClass(sk, vp);
        if (st.view === 'pattern' && tg && sk === (shiftOn ? tg.set.playbackStart : tg.set.playbackEnd)) cls += ' endpt';
        p.className = cls;
        if (vp) { p.dataset.step = sk; p.textContent = String(sk + 1); p.setAttribute('aria-label', `Step ${sk + 1}`); }
        return;
      }
      if (!tg) { p.className = 'pad off'; return; }
      const v = (row - 2) * 8 + col;
      let cls = 'pad lvl';
      if (st.view === 'micro') {
        if (v >= 6) { p.className = 'pad off'; return; }
        cls += has && pp.stepMicro(tg.t, tg.p, k)[v] ? ' on micro' : ' dim micro';
        p.textContent = String(v + 1);
        p.title = v ? `Micro step ${v + 1}: ${v}/6 of a step late` : 'Micro step 1: on the step';
      } else if (st.view === 'velocity') {
        if (raw) {
          const full = raw.velocity >= 127 ? 16 : Math.floor(raw.velocity / 8);
          if (v < full) cls += ' on'; else if (v < Math.ceil(raw.velocity / 8)) cls += ' dim';
        }
        p.title = `Velocity ${v === 15 ? 127 : (v + 1) * 8}`;
      } else if (st.view === 'gate') {
        const g = raw?.gate ?? 0;
        const full = Math.floor(g / 6);
        if (v < full) cls += ' on';
        else if (v === full && g % 6) { cls += ' part'; p.style.setProperty('--part', String((g % 6) / 6)); }
        p.title = `Gate ${v + 1} step${v ? 's' : ''}`;
      } else if (st.view === 'probability') {
        if (row !== 2) { p.className = 'pad off'; return; }
        if (raw && v <= raw.probability) cls += ` on prob p${v}`;
        p.title = `Probability ${((v + 1) * 12.5).toString().replace('.0', '')}%`;
      } else if (st.view === 'pattern') {
        if (row === 2) {
          cls = `pad rate${tg.set.syncRate === 7 - col ? ' sel' : ''}`;
          p.textContent = RATE_PADS[col];
          p.title = `Sync rate ${RATE_PADS[col]}${col === 4 ? ' (default)' : ''}`;
        } else if (col >= 4) {
          cls = `pad dir${tg.set.direction === col - 4 ? ' sel' : ''}`;
          p.textContent = ['▶', '◀', '◀▶', '?'][col - 4];
          p.title = `Play order: ${DIRECTIONS[col - 4]}`;
        } else { p.className = 'pad off'; return; }
        p.dataset.val = row === 2 ? col : 8 + col;
        p.className = cls;
        p.setAttribute('aria-label', p.title);
        return;
      }
      p.className = cls;
      p.dataset.val = v;
      p.setAttribute('aria-label', p.title || '');
    });
  }
  function stepText() {
    const tg = editTarget();
    if (!tg) return '';
    const { t, p, set } = tg;
    let text = ` · pattern ${p + 1}${isLong(set) ? ` · steps ${st.spage[t] ? '17-32' : '1-16'}` : ''}`;
    if (st.view === 'pattern') return `${text} · steps ${set.playbackStart + 1}-${set.playbackEnd + 1} · ${RATE_PADS[7 - set.syncRate] ?? '?'} · ${DIRECTIONS[set.direction] ?? '?'}`;
    if (st.view === 'sample' || st.view === 'note') return text;
    const k = st.sel;
    if (k == null) return text;
    text += ` · step ${k + 1}`;
    if (!pp.stepHas(t, p, k)) return `${text} (empty)`;
    const s = pp.raw(t, p).steps[k];
    text += ` · ${noteName(s.note - 12)}`;
    if (st.view === 'velocity') return `${text} · velocity ${s.velocity}`;
    if (st.view === 'gate') return `${text} · gate ${Math.floor(s.gate / 6)}${s.gate % 6 ? ` ${s.gate % 6}/6` : ''} step${s.gate === 6 ? '' : 's'}`;
    if (st.view === 'probability') return `${text} · probability ${((s.probability + 1) * 12.5).toString()}%`;
    if (st.view === 'micro') return `${text} · micro steps ${pp.stepMicro(t, p, k).flatMap((on, m) => (on ? [m + 1] : [])).join(', ')}`;
    return text;
  }

  function paintProjects() {
    const list = api.projects?.() ?? [];
    const base = st.vpage.projects * 32;
    st.pads.forEach((p, k) => {
      clearPad(p);
      const i = base + k, e = list[i];
      const cur = pp?.loaded && pp.entry.slot === i;
      const saved = pp?.pack?.savedProjects?.has(i);
      p.className = `pad project${e && !e.empty ? ' filled' : ' empty'}${cur ? ' lit' : ''}${cur && pp.playing ? ' playing' : ''}${e?.edited ? ' edited' : ''}${saved ? ' saved' : ''}${st.saveArm ? ' target' : ''}`;
      p.textContent = String(i + 1);
      p.dataset.project = i;
      p.title = `Project ${i + 1}: ${!e || e.empty ? '(empty: press to start a new project here)' : e.name || '(no name)'}`;
      p.setAttribute('aria-label', p.title);
      p.setAttribute('aria-pressed', String(!!cur));
    });
  }
  function paintPatterns() {
    const base = st.vpage.patterns * 4;
    st.pads.forEach((p, k) => {
      clearPad(p);
      const row = Math.floor(k / 8), t = k % 8, pat = base + row;
      if (!pp?.loaded) { p.className = 'pad off'; return; }
      const c = pp.sel[t];
      const sel = pat >= c.start && pat <= c.end;
      const now = pp.playing && st.pos?.tracks?.[t]?.pattern === pat;
      p.className = `pad pattern sample t${t + 1}${pp.patternHasNotes(t, pat) ? ' has' : ''}${sel ? ' sel' : ''}${now ? ' now' : ''}`;
      p.dataset.pattern = pat;
      p.dataset.ptrack = t;
      p.textContent = String(pat + 1);
      p.title = `Track ${t + 1} pattern ${pat + 1}${pp.patternHasNotes(t, pat) ? '' : ' (empty)'}. Click to play it; Shift-click to chain from the first selected pattern; double-click to edit it.`;
      p.setAttribute('aria-label', p.title);
      p.setAttribute('aria-pressed', String(sel));
    });
  }
  // Mixer view: row 1 mutes, pad 9 Mute Recall, rows 3-4 the 16 scenes. Grid FX view (p. 73):
  // row 1 mutes, pad 16 Latch, rows 3-4 the 16 Grid FX pads.
  function paintMixer() {
    const gfx = st.view === 'gridfx';
    st.pads.forEach((p, k) => {
      clearPad(p);
      const row = Math.floor(k / 8), col = k % 8;
      if (!pp?.loaded) { p.className = 'pad off'; return; }
      if (row === 0) {
        const muted = pp.mutes[col];
        p.className = `pad mute sample t${col + 1}${muted ? ' muted' : ''}`;
        p.dataset.mute = col;
        p.textContent = muted ? 'Muted' : String(col + 1);
        p.title = `Track ${col + 1}: ${muted ? 'muted, click to unmute' : 'click to mute'}`;
        p.setAttribute('aria-pressed', String(muted));
      } else if (row === 1 && col === 0 && !gfx) {
        const on = pp.muteRecall;
        p.className = `pad recall${on ? ' on' : ''}`;
        p.dataset.recall = '1';
        p.textContent = 'Mute recall';
        p.title = `Mute Recall ${on ? 'on: each scene brings back the mutes saved with it (click to turn off)' : 'off: scenes keep the current mutes (click to turn on)'}`;
        p.setAttribute('aria-pressed', String(on));
      } else if (row === 1 && col === 7 && gfx) {
        const on = pp.gridFx.latch;
        p.className = `pad recall${on ? ' on' : ''}`;
        p.dataset.gfxlatch = '1';
        p.textContent = 'Latch';
        p.title = `Latch ${on ? 'on: an effect stays on until its pad is pressed again (click to turn off)' : 'off: an effect runs while its pad is held (click to turn on)'}`;
        p.setAttribute('aria-pressed', String(on));
      } else if (row >= 2 && gfx) {
        const i = (row - 2) * 8 + col, fx = pp.proj.gridFx?.[i] ?? [];
        const type = fx[0] <= 6 ? fx[0] : null, t = gridFxSettings(fx), on = pp.gridFx.isOn(i);
        p.className = `pad gfx${type == null ? ' off' : ''}${on ? ' on' : ''}`;
        if (type != null) { p.style.setProperty('--c', GRID_FX_C[type]); p.textContent = `${GRID_FX[type]}${t?.rate ? ` ${t.rate}` : ''}`; }
        p.dataset.gfx = i;
        p.title = type == null ? `Grid FX ${i + 1}: empty` : `Grid FX ${i + 1}: ${GRID_FX[type]}${t.label ? ` ${t.label}` : ''}${t.rate && ` ${t.rate}`}. ${pp.gridFx.latched(i) ? 'Latched: click to turn it off.' : pp.gridFx.latch ? 'Click to turn it on.' : 'Hold to hear it.'}`;
        p.setAttribute('aria-pressed', String(on));
      } else if (row >= 2) {
        const i = (row - 2) * 8 + col;
        const inChain = !pp.custom && i >= pp.sceneChain.start && i <= pp.sceneChain.end;
        const now = pp.playing && st.pos?.scene === i;
        const storing = shift.on || shift.held;
        const match = i === pp.scene && pp.sceneMatches();
        p.className = `pad scene${pp.sceneStored(i) ? ' stored' : ''}${inChain ? ' chain' : ''}${match ? ' match' : ''}${now ? ' now' : ''}${storing ? ' storing' : ''}${st.mode === 'dup' && st.dupSrc === i ? ' src' : ''}${chainPick.waiting(pp) === i ? ' chainfrom' : ''}`;
        p.dataset.scene = i;
        p.textContent = String(i + 1);
        p.title = storing ? `Scene ${i + 1}: click to store the patterns playing now and the current mutes here.`
          : st.mode === 'clear' ? `Scene ${i + 1}: click to clear it.`
          : st.mode === 'dup' ? (st.dupSrc == null ? `Scene ${i + 1}: click to copy it.` : `Scene ${i + 1}: click to copy scene ${st.dupSrc + 1} here.`)
          : `Scene ${i + 1}${pp.sceneStored(i) ? '' : ' (not saved in the project)'}. Click to play it; double-click it, then click the last scene, to chain; Shift-click to store.`;
        p.setAttribute('aria-pressed', String(inChain));
      } else p.className = 'pad off';
      p.setAttribute('aria-label', p.title || '');
    });
    levels.forEach((l, i) => {
      const v = pp?.levels?.[i] ?? 100, pn = pp?.pans?.[i] ?? 64;
      l.input.value = v; l.out.textContent = v; l.pan.value = pn; l.pout.textContent = panText(pn);
      l.input.disabled = l.pan.disabled = !pp?.loaded;
      l.cell.classList.remove('auto');
    });
    mixbox.dataset.mode = st.mixMode;
    paintMixLive();
  }
  function paintFx() {
    paintSends();
    st.pads.forEach((p, k) => {
      clearPad(p);
      const row = Math.floor(k / 8), col = k % 8;
      if (!pp?.loaded) { p.className = 'pad off'; return; }
      if (row < 2) {
        const on = pp.delayPreset === k;
        p.className = `pad fxp delay${on ? ' on' : ''}`;
        p.dataset.delay = k;
        p.textContent = String(k + 1);
        p.title = `Delay ${k + 1}: ${DELAY_NAMES[k]}${on ? ' (the project\'s delay)' : ''}`;
        p.setAttribute('aria-pressed', String(on));
      } else if (row === 2) {
        const on = pp.reverbPreset === col;
        p.className = `pad fxp reverb${on ? ' on' : ''}`;
        p.dataset.reverb = col;
        p.textContent = String(col + 1);
        p.title = `Reverb ${col + 1}: ${REVERB_NAMES[col]}${on ? ' (the project\'s reverb)' : ''}`;
        p.setAttribute('aria-pressed', String(on));
      } else if (col === 0) {
        const on = pp.fxOn;
        p.className = `pad fxon${on ? ' on' : ''}`;
        p.dataset.fxon = '1';
        p.textContent = on ? 'FX on' : 'FX off';
        p.title = on ? 'FX on: click to bypass reverb and delay' : 'FX off (bypassed): click to turn them back on';
        p.setAttribute('aria-pressed', String(on));
      } else p.className = 'pad off';
      p.setAttribute('aria-label', p.title || '');
    });
  }
  // Side Chain view (p. 71): four pages of two tracks (▼ ▲). Row 1: the track whose hits duck the
  // track whose preset was pressed last; rows 3-4: Off and presets 1-7 for the page's two tracks.
  function paintSidechain() {
    const base = st.scPage * 2;
    if (st.scTrack < base || st.scTrack > base + 1) st.scTrack = base;
    st.pads.forEach((p, k) => {
      clearPad(p);
      const row = Math.floor(k / 8), col = k % 8;
      if (!pp?.loaded) { p.className = 'pad off'; return; }
      if (row === 0) {
        const sc = pp.sidechain(st.scTrack), on = sc.source === col;
        p.className = `pad scsrc sample t${col + 1}${on ? ' on' : ''}${sc.preset ? '' : ' idle'}`;
        p.dataset.scsrc = col;
        p.textContent = String(col + 1);
        p.title = `Track ${col + 1}${on ? ' ducks' : ': click to make it duck'} track ${st.scTrack + 1}${sc.preset ? '' : ' (its side chain is off)'}`;
        p.setAttribute('aria-pressed', String(on));
      } else if (row >= 2) {
        const t = base + row - 2, sc = pp.sidechain(t), on = sc.preset === col;
        p.dataset.sctrack = t;
        p.dataset.scpreset = col;
        if (col === 0) {
          p.className = `pad scoff${on ? ' on' : ''}`;
          p.textContent = 'Off';
          p.title = `Track ${t + 1}: side chain ${on ? 'off' : 'on: click to turn it off'}`;
        } else {
          p.className = `pad scp sample t${t + 1}${on ? ' on' : ''}${t === st.scTrack ? ' chosen' : ''}`;
          p.textContent = String(col);
          p.title = `Track ${t + 1}: side chain preset ${col}${on ? ` (on, from track ${sc.source + 1})` : ''}`;
        }
        p.setAttribute('aria-pressed', String(on));
      } else p.className = 'pad off';
      p.setAttribute('aria-label', p.title || '');
    });
  }
  // Sample Mode view (p. 32).
  function paintSampleMode() {
    const t = st.track, ok = !!pp?.loaded;
    const mode = ok ? pp.trackSetting(t, 'mode') : 0, rev = ok && pp.trackSetting(t, 'reverse'), choke = ok && pp.trackSetting(t, 'choke');
    const slice = ok && pp.trackSetting(t, 'slice'), slices = ok ? pp.trackSetting(t, 'slices') : 16;
    st.pads.forEach((p, i) => {
      clearPad(p);
      const set = (smode, text, on, title) => { p.dataset.smode = smode; p.textContent = text; p.className = `pad smode${on ? ' on' : ''}${ok ? '' : ' idle'}`; p.title = title; p.setAttribute('aria-pressed', String(!!on)); };
      if (i >= 24 && i <= 26) set(`mode${i - 24}`, PLAYBACK_MODES[i - 24], mode === i - 24, `${PLAYBACK_MODES[i - 24]}: ${['the sample plays to its end whatever the gate', 'the sample stops when the gate ends', 'the sample loops until the gate ends'][i - 24]}`);
      else if (i === 27) set('reverse', 'Reverse', rev, 'Reverse: the sample plays backwards');
      else if (i === 28) set('choke', 'Choke', choke, 'Choke: only one choked track sounds at a time');
      else if (i === 30) set('keys', 'Keyboard', !slice, 'Keyboard: Note view plays the sample chromatically (default)');
      else if (i === 31) set('slice', 'Slice', slice, 'Slice: Note view plays slices of the sample (saved; the browser plays the whole sample for now)');
      else if (slice && i >= 21 && i <= 23) { const n = [4, 8, 16][i - 21]; set(`n${n}`, `${n} slices`, slices === n, `${n} slices`); }
      else p.className = 'pad off';
    });
  }
  // Drum Pads view (p. 45): the bottom rows play each track's sample (tracks 1-4 bottom, 5-8 above).
  function paintDrumPads() {
    st.pads.forEach((p, i) => {
      clearPad(p);
      const row = Math.floor(i / 8), col = i % 8;
      if (row >= 2 && col >= 4) {
        const t = (row === 3 ? 0 : 4) + col - 4;
        p.className = `pad drumhit t${t + 1}`;
        p.dataset.drumhit = t;
        p.textContent = String(t + 1);
        p.title = `Track ${t + 1}: ${pad3(activeSample(t) + 1)} ${api.sampleName(activeSample(t)) || ''}`;
      } else if (row < 2 && col < 4) {
        p.className = 'pad rate idle';
        p.textContent = (row ? ['1/4', '1/8', '1/16', '1/32'] : ['1/4T', '1/8T', '1/16T', '1/32T'])[col];
        p.title = 'Repeat rates are not built yet';
      } else p.className = 'pad off';
    });
  }

  function paint() {
    playBtn.classList.toggle('idle', !pp?.loaded);
    playBtn.classList.toggle('on', !!pp?.playing);
    playBtn.querySelector('.nm').textContent = pp?.playing ? '■' : '▶';
    playBtn.setAttribute('aria-label', pp?.playing ? 'Stop' : 'Play');
    if (!pp?.loaded && st.rec) st.rec = false;
    recBtn.classList.toggle('idle', !pp?.loaded);
    recBtn.classList.toggle('on', !!st.rec);
    recBtn.setAttribute('aria-pressed', String(!!st.rec));
    root.classList.toggle('rec', !!st.rec);
    paintRecLegend();
    mixbox.hidden = !['mixer', 'gridfx'].includes(st.view);
    sendbox.hidden = st.view !== 'fx';
    tempobox.hidden = st.view !== 'tempo';
    if (!grid.hidden && grid.offsetHeight) lastGridH = grid.offsetHeight;
    if (!padInspBox.hidden && padInspBox.offsetHeight) lastInspH = padInspBox.offsetHeight;
    grid.hidden = ['tempo', 'grid', 'wave'].includes(st.view);
    dgrid.el.hidden = st.view !== 'grid';
    if (st.view !== 'wave') wave.stop();
    wave.el.hidden = st.view !== 'wave';
    padInspBox.hidden = !pp?.loaded || !PAD_INSP_VIEWS.includes(st.view) || !editTarget();
    if (!padInspBox.hidden) padInsp.paint();
    undoPair.hidden = !pp?.loaded || ['grid', 'wave'].includes(st.view) || !(pp.edited || STEP_VIEWS.includes(st.view));
    undoBtn.disabled = !pp?.canUndo;
    redoBtn.disabled = !pp?.canRedo;
    // The tracker (0.7.2, Ian) takes only the room of the pads and the step box under them, so the
    // panel keeps the hardware's square buttons; the drum grid and piano roll add their lane.
    if (st.view === 'grid') dgrid.el.style.height = `${(lastGridH || 330) + (dgrid.mode === 'tracker' ? (lastInspH || 40) : LANE_PX)}px`;
    if (st.view === 'wave') wave.el.style.height = `${(lastGridH || 330) + (lastInspH || 40)}px`;
    trackBtns.forEach((b, i) => { const on = i === st.track; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    viewBtns.forEach((b) => { const on = b.dataset.view === st.view || b.dataset.secondary === st.view; b.classList.toggle('on', on); b.classList.toggle('second', b.dataset.secondary === st.view); b.setAttribute('aria-pressed', String(on)); });
    vol.refresh();
    filt.refresh();
    root.dataset.track = String(st.track + 1);
    root.dataset.view = st.view;
    paintLcd();
    paintPages();
    const none = 'Choose a project in Projects view first (an empty one starts a new project).';
    const saveHint = st.saveArm && pp?.loaded ? `Save is waiting: press Save again to save over project ${pp.entry.slot + 1}${st.view === 'projects' ? ', or press another project\'s pad to save there' : ', or go to Projects view and press Save, then a pad, to save to another project'}. Esc cancels.` : '';
    const prompt = pp?.loaded ? saveHint : none;
    const v = st.view;
    if (v === 'projects') { setHint('Press a project to load it, then ▶ (or Space) to play it. An empty project starts a new one. Edits stay here until you Save (a dot marks a project with unsaved edits, a ring one saved into the pack here).', pp?.loaded ? saveHint : 'Press a project to load it.'); paintProjects(); return; }
    if (v === 'patterns') { setHint('The lit pads are the patterns each track plays. Click a pattern to play it; hold it and press another (or Shift-click) to chain. Double-click a pattern to edit it in the drum grid or piano roll (even while another one plays). ▼ ▲ show patterns 1-4 or 5-8.', prompt); paintPatterns(); return; }
    if (v === 'mixer') { setHint(`Top row: mutes. Pad 9, Mute Recall: when lit, each scene brings back the mutes saved with it. Bottom rows: the 16 scenes (white: saved; green: in the chain; pulsing: matches the patterns chosen). Click a scene to play it; double-click the first and then click the last to chain. Shift-click stores the patterns playing and the mutes in it; Clear or Duplicate first clears or copies it. The macro knobs set each track's ${st.mixMode === 'pan' ? 'pan (▲ for levels)' : 'level (▼ for pan)'}, as do the faders below. Press Mixer again for Grid FX.`, `${prompt} ${chainPick.prompt(pp)}`); paintMixer(); return; }
    if (v === 'gridfx') { setHint('The 16 Grid FX saved with the project, on the whole mix. Hold a pad to hear its effect; with Latch lit it stays on until you press it again. Top row: mutes; the knobs are still levels. Press Mixer again to go back.', prompt); paintMixer(); return; }
    if (v === 'fx') { setHint(`Rows 1-2: the 16 delay presets; row 3: the 8 reverb presets (bright: the project's). Pressing a preset makes the macro knobs that effect's send per track (now: ${st.fxMode} sends). Pad 25 turns FX on or off. Press FX again for Side Chain.`, prompt); paintFx(); return; }
    if (v === 'sidechain') { setHint(`Side chain for tracks ${st.scPage * 2 + 1} (row 3) and ${st.scPage * 2 + 2} (row 4): Off, or presets 1-7. Top row: the track whose hits duck track ${st.scTrack + 1}. ▼ ▲ for the other tracks. A muted source doesn't duck.`, prompt); paintSidechain(); return; }
    if (v === 'grid') {
      if (dgrid.mode === 'tracker') setHint(`One row per step of track ${st.track + 1}. Click an empty row to add a hit, a hit to hear it; double-click removes it, Shift-click opens its micro steps. A micro dot works the same way. Wheel over a value of the chosen row changes it (Shift: bigger steps, or sixths for the gate). ↺ marks a step with a sample of its own; Locks lists recorded knobs. ↑↓ step, ←→ track, Enter adds or removes. Click a row of the mini grid to choose that track.`, prompt);
      else if (dgrid.mode === 'piano') setHint(`Track ${st.track + 1}, one note per step at most. Click to add a note, drag to move it, drag its right edge for the gate (Shift: sixths of a step); click it to hear it, double-click to remove it. Wheel over a note: velocity. Shift-click: micro steps. C4 (outlined) is the sample's own pitch. The lane below draws step values and recorded knobs. Arrow keys, Enter and Delete work too.`, prompt);
      else setHint('Each row is a track. Click an empty cell to add a hit, a hit to hear it; double-click removes it. Wheel over a hit: velocity. Shift-click: micro steps (the marks along its foot). Click a row\'s number to choose the track. Pink hits play a sample of their own; a corner mark means another note, or a chance under 100%. The lane below draws the chosen track\'s step values and recorded knobs (Shift: sixths of a step; double-click clears a step). Arrow keys, Enter and Delete work too.', prompt);
      dgrid.paint();
      dgrid.playhead(st.pos);
      return;
    }
    if (v === 'wave') {
      if (takeShown()) setHint('Edit the recording as any sample, then Save to slot. The track\'s knobs, notes and velocities are in it; its level, pan, sends and side chain are not. To hear it the same, play it at velocity 127 on a track with its eight knobs at their defaults.', `${prompt} Not in the pack yet.`);
      else setHint('Drag to select, or move the white handles; click for the whole sample. Wheel: zoom; Shift + wheel: move along. Enter plays, Delete takes the selection out, ←→ nudge the last handle. With nothing selected, fades, Reverse and levels change the whole sample. After a cut, Start and Length follow on the tracks that play it.', `${prompt} ${api.wave.kept()}`);
      wave.show(waveSlot());
      wave.paint();
      return;
    }
    if (v === 'tempo') { setHint('Tempo and swing. Save keeps them in the project.', prompt); paintTempo(); return; }
    if (v === 'samplemode') { setHint(`Sample Mode for track ${st.track + 1}: pads 25-27 One Shot, Gated or Loop; 28 Reverse; 29 Choke; 31 Keyboard, 32 Slice. Saved with the project. Press Sample again to go back.`); paintSampleMode(); return; }
    if (v === 'samplerec') { setHint('Sample Rec records audio on the Circuit Rhythm itself, so it has no browser version. Press Sample Rec again (or Shift + Sample Rec) for Drum Pads.'); st.pads.forEach((p) => { clearPad(p); p.className = 'pad off'; }); return; }
    if (v === 'drumpads') { setHint('Drum Pads: the bottom right pads play each track\'s sample (tracks 1-4 on the bottom row, 5-8 above). With Record on and playing, hits go into the patterns. Repeat rates are not built yet.'); paintDrumPads(); return; }
    if (v === 'expand') { setHint(`Two octaves of keyboard for track ${st.track + 1}'s sample. ▼ ▲ change octave. Press Note again to go back.`); paintPads(); return; }
    // What the panel waits for: shown on the page; the view's help goes behind the i button.
    const now = !pp?.loaded ? `${none} Then the top rows show the steps of the pattern the track plays.`
      : st.mode === 'clear' ? 'Clear is on: press a step to clear it. 1-16/17-32 puts the pattern back to 16 steps. Press Clear again or Esc to stop.'
      : st.mode === 'dup' ? (st.dupSrc == null ? 'Duplicate is on: press the step to copy (1-16/17-32 copies steps 1-16 to 17-32).' : `Duplicate: press the steps to copy step ${st.dupSrc + 1} to.`)
      : v === 'sample' && st.flip != null ? `Sample flip with ${pad3(st.flip + 1)} ${api.sampleName(st.flip) || ''}: press steps to give them this sample. Press the sample pad again or Esc to finish.` : '';
    if (v === 'sample') setHint(`Bottom rows: 16 of the 128 samples (▼ ▲ for the other pages). Tap one to make it track ${st.track + 1}'s sample (bright) and hear it; hold one, then press steps, to give them that sample. Tap an empty step to add a hit, a hit to hear it; double-click removes it, Shift-click opens its micro steps. Hold a step to see its sample, then tap another to change it. Pink steps play a sample of their own.`, `${now} ${saveHint}`);
    else if (v === 'note') setHint(`Bottom rows: a keyboard playing track ${st.track + 1}'s sample (▼ ▲ octave). Tap an empty step to add a hit with the last note played (${noteName(st.lastNote)}), a hit to hear it; double-click removes it. Hold a step and press a computer key to change its note, or use the box below. While the project plays, the keys and steps follow it; 1-16/17-32 stays on the other page. A ring marks a note from another octave, and ▼ or ▲ lights to show which way it is.`, `${now} ${saveHint}`);
    else if (v === 'velocity') setHint(`Press a step (top rows), then a pad on the bottom rows to set its velocity: pad 1 is 8, pad 12 is 96, pad 16 is 127. Shift + Velocity: Fixed Velocity (${st.fixedVel ? 'on' : 'off'}).`, `${now} ${saveHint}`);
    else if (v === 'gate') setHint('Press a step, then a pad on the bottom rows: how many steps the hit lasts (heard in Gated and Loop modes). Press the highest lit pad again to shorten it by a sixth of a step. Press Gate again for Micro Step.', `${now} ${saveHint}`);
    else if (v === 'micro') setHint('Micro steps: press a step, then pads 17-22 turn its six micro steps on or off (1 is on the step, each one a sixth of a step later). Several can be on: each plays the hit. Press Gate again to go back.', `${now} ${saveHint}`);
    else if (v === 'probability') setHint('Press a step, then a pad on row 3: the chance the step plays on each pass (8 pads 100%, 1 pad 12.5%).', `${now} ${saveHint}`);
    else if (v === 'pattern') setHint('Press a step to make it the last step of the pattern (Shift: the first). Row 3: sync rate (1/16 is the default). Pads 29-32: play order. Press Pattern Settings again for Probability.', `${now} ${saveHint}`);
    if (['velocity', 'gate', 'probability', 'pattern', 'micro'].includes(v)) { paintStepView(); return; }
    paintPads();
  }

  // Note and Sample views turn to the page (1-16 / 17-32) the play head is on, unless a step is being edited
  // or the other page was chosen by hand (st.pageHold, until that track's page is turned back or play stops).
  function followPage(cur) {
    const t = st.track;
    if (!cur || st.pageHold === t || !['note', 'sample'].includes(st.view) || st.mode || st.heldStep != null || st.stepFlip != null) return false;
    const page = cur.step >= 16 ? 1 : 0;
    if (st.spage[t] === page) return false;
    st.spage[t] = page;
    return true;
  }
  // The step page was turned by hand while playing: stay there if it isn't the one playing.
  function holdPage() {
    const cur = st.pos?.tracks?.[st.track];
    st.pageHold = cur && st.spage[st.track] !== (cur.step >= 16 ? 1 : 0) ? st.track : null;
  }
  // The keyboard's octave follows the pattern playing (js/pw/sounding.js), not while keys are held or recorded.
  function followOctave(cur) {
    if (!cur || !['note', 'expand'].includes(st.view) || st.heldStep != null || st.stepFlip != null || st.rec || st.mode || api.keysHeld?.()) return;
    const t = st.track;
    fitOctave(st, {
      track: t, pattern: cur.pattern, pat: pp.song.tracks[t].patterns[cur.pattern],
      keysAt: (o) => (st.view === 'expand' ? [0, 1, 2, 3] : [2, 3]).flatMap((r) => [0, 1, 2, 3, 4, 5, 6, 7].map((c) => keyNote(r, c, o, st.view === 'expand' ? 4 : 2))).filter((n) => n != null),
      octave: api.octave, setOctave: api.setOctave,
    });
  }
  function step(pos) {
    const prev = st.pos;
    st.pos = pos;
    if (!pos) { st.pageHold = null; st.fit = null; }
    if (root.hidden) return;
    const sceneMoved = prev?.scene !== pos?.scene;
    followOctave(pos?.tracks?.[st.track]);
    if (STEP_VIEWS.includes(st.view)) {
      const vp = viewPattern(st.track);
      const cur = pos?.tracks?.[st.track];
      if (followPage(cur) || (prev?.tracks?.[st.track]?.pattern) !== cur?.pattern) paint();
      for (const p of st.pads) if (p.dataset.step != null) p.classList.toggle('play', !!pos && cur && +p.dataset.step === cur.step && vp?.index === cur.pattern);
    } else if (st.view === 'grid') {
      if (!prev || !pos || prev.tracks.some((x, i) => x?.pattern !== pos.tracks[i]?.pattern)) dgrid.paint();
      dgrid.playhead(pos);
    } else if (st.view === 'patterns') {
      if (!prev || !pos || prev.tracks.some((x, i) => x?.pattern !== pos.tracks[i]?.pattern)) paintPatterns();
    } else if (st.view === 'mixer') {
      if (sceneMoved) paintMixer();
    }
    lightPads(st.pads, soundingNow(pp.player, st.track), downBtn, upBtn);
    if (['mixer', 'gridfx', 'fx'].includes(st.view)) paintMixLive();
    if (sceneMoved && ['patterns', 'mixer', 'tempo'].includes(st.view)) paintLcd();
  }
  function projectLoaded() {
    if (pp?.loaded) for (let t = 0; t < 8; t++) { st.drum[t] = pp.defaultSample(t); st.dpage[t] = Math.floor(st.drum[t] / 16); }
    st.pos = null;
    st.sel = null;
    st.waveSlot = null;
    paint();
  }

  paint();
  return { paint, step, projectLoaded, macroSlot, mixKnobs, recStep, state: st,
    track: () => st.track, view: () => st.view, flash,
    setRecord: (on) => setRecord(on), recording: () => !!st.rec,
    keyPress: (n) => { if (['note', 'expand'].includes(st.view)) keyPress(n); else hitTrack(st.track, { note: n }); },
    keyRelease: (n) => keyRelease(n),
    openWave, wave, waveSlot,
    pattern: () => (st.gridFocus?.t === st.track ? st.gridFocus.p : viewPattern(st.track)?.index ?? 0),
    selectTrack: (i) => { if (i >= 0 && i < 8) selectTrack(i); },
    selectView: (id) => { if (VIEWS.some((v) => v.id === id)) selectView(id); } };
}
