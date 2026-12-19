// RhythmDECK drum grid (0.3): the eight tracks against the steps, shown instead of the pads, like
// TracksDECK's drum grid (js/pw/roll.js). Not on the Circuit Rhythm, which has no screen: a browser
// view of the same pattern data the pads edit (RhythmProject's edit methods), so a change in one
// shows in the other.
//
// Grid: one row per track, each the pattern that track plays (16 steps, or 32 when any is longer;
// steps outside a pattern shaded). Click an empty cell to add a hit (the track's sample, the sample's
// own pitch), click a hit to choose it and hear it, double-click it to remove it, scroll the wheel
// over it for velocity. A row's name chooses the track. Marks along a hit's foot are its six micro
// steps: Shift-click a cell (or click a hit with micro-step hits, outlined) for a box that turns
// them on or off. Pink hits play a sample of their own; a hit's corner shows its note when it isn't
// the sample's own pitch and its chance when it isn't 100%.
// Piano roll (0.4): the chosen track's pattern, one row per note (C1 to C8), as TracksDECK's roll.
// A Rhythm step holds one hit, so a step has at most one note: click an empty cell to put a note
// there (drag right for a longer gate; a step that already has a hit takes the new note), drag a
// note to move it (another step or note), drag its right edge for its gate (whole steps; Shift for
// sixths), click it to hear it, double-click it to remove it, wheel for velocity, Shift-click for
// micro steps. The C rows are labelled, the sample's own pitch (C4) is outlined.
// Step lane: under the grid or roll, for the chosen track, one value at a time (chosen in the list):
//   Velocity, Gate, Probability, Note, Micro steps: a bar per hit; drag across steps to draw
//     (Gate snaps to whole steps; Shift for sixths). Micro steps: click a sixth to turn it on or off.
//   The recorded knobs (the eight macros, sends, level, pan): as TracksDECK's automation lane, one
//     value per step (Shift: per sixth of a step); a dashed line where the last value holds;
//     double-click a step to clear it.
import { RHYTHM_LANES } from '../rhythm.js';

const LOCK_LABELS = { tune: 'Tune', start: 'Start', length: 'Length', slope: 'Slope', distortion: 'Distortion', hp: 'HP filter', lp: 'LP filter', resonance: 'Resonance', reverb_send: 'Reverb send', delay_send: 'Delay send', level: 'Level', pan: 'Pan' };
const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const nn = (n) => `${NAMES[((n % 12) + 12) % 12]}${Math.floor(n / 12) - 1}`;
const pad3 = (n) => String(n).padStart(3, '0');
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const gateText = (g) => `${Math.floor(g / 6) || ''}${g % 6 ? `${g >= 6 ? ' ' : ''}${g % 6}/6` : ''} step${g === 6 ? '' : 's'}`;
const probText = (v) => `${((v + 1) * 12.5).toString().replace(/\.0$/, '')}%`;
const NOTE_LO = 36, NOTE_HI = 84;   // the Note lane: two octaves either side of the sample's pitch
// Step values: [get from a raw step, set on it, value -> 0..1 height, 0..1 -> value, text, axis labels]
const STEP_LANES = {
  velocity: { label: 'Velocity', get: (s) => s.velocity, set: (s, v) => { s.velocity = clamp(v, 1, 127); }, y: (v) => v / 127, v: (f) => Math.round(f * 127), text: String, axis: ['127', '64', '1'] },
  gate: { label: 'Gate', get: (s) => s.gate, set: (s, v) => { s.gate = clamp(v, 1, 96); }, y: (g) => Math.sqrt(g / 96), v: (f, sh) => { const g = 96 * f * f; return sh ? Math.max(1, Math.round(g)) : Math.max(6, Math.round(g / 6) * 6); }, text: gateText, axis: ['16', '4', '0'] },
  probability: { label: 'Probability', get: (s) => s.probability, set: (s, v) => { s.probability = clamp(v, 0, 7); }, y: (v) => (v + 1) / 8, v: (f) => clamp(Math.ceil(f * 8) - 1, 0, 7), text: probText, axis: ['100%', '50%', '12.5%'] },
  note: { label: 'Note', get: (s) => s.note - 12, set: (s, v) => { s.note = clamp(v, NOTE_LO, NOTE_HI) + 12; }, y: (n) => clamp((n - NOTE_LO) / (NOTE_HI - NOTE_LO), 0, 1), v: (f) => Math.round(NOTE_LO + f * (NOTE_HI - NOTE_LO)), text: nn, axis: [nn(NOTE_HI), nn(60), nn(NOTE_LO)], mid: 60 },
};
const LANE_H = 90;
const ROLL_LO = 24, ROLL_HI = 108, ROW_H = 13, KEY_W = 60, EDGE = 7;
const BLACK = [1, 3, 6, 8, 10];

function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

// o: { pp: () => RhythmProject, track: () => 0-7, selectTrack(t), pattern: (t) => index or null,
// velocity: () => 1-127, activeSample: (t) => slot, sampleName: (slot) => name,
// audition(slot, track, note), sel: () => step or null, setSel(k), status(text), flash(text),
// lockText: (key, v) => text, changed() }
export function buildGrid(o) {
  const root = el('div', 'roll rgrid');
  root.hidden = true;
  root.dataset.kind = 'drum';
  const scroll = el('div', 'roll-scroll');
  const body = el('div', 'roll-body');
  const keys = el('div', 'roll-keys');
  const area = el('div', 'roll-area');
  body.append(keys, area);
  scroll.append(body);
  root.append(scroll);
  const heads = Array.from({ length: 8 }, () => { const d = el('div', 'roll-head rg-head'); d.hidden = true; return d; });
  let view = null;   // { n, sw, rh, pats } (grid) or { kind: 'piano', t, p, n, sw } (roll)
  let mode = 'grid';
  let lastNote = null;   // piano roll: the last press on a note { k, at }
  let drag = null;   // piano roll: a note being added, moved or lengthened

  // ---- the step lane
  const laneSel = el('select', 'lane-sel');
  laneSel.setAttribute('aria-label', 'Step lane');
  laneSel.title = 'Which step value or recorded knob the lane shows and edits (• has recorded values in this pattern)';
  const laneTrk = el('span', 'lane-title');
  const laneInfo = el('span', 'lane-info');
  const laneBar = el('div', 'lane-bar');
  laneBar.append(laneTrk, laneSel, laneInfo);
  const laneAxis = el('div', 'lane-axis');
  const laneArea = el('div', 'lane-area');
  const laneSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  laneSvg.setAttribute('class', 'lane-svg');
  const laneHead = el('div', 'roll-head lane-head');
  laneArea.append(laneSvg, laneHead);
  const laneRow = el('div', 'lane-row');
  laneRow.append(laneAxis, laneArea);
  const lane = el('div', 'lane');
  lane.append(laneBar, laneRow);
  root.append(lane);
  let laneKey = 'velocity';
  let lv = null;      // { t, p, key, n, sw }
  let ldrag = null;
  let lastDown = null;   // the last press in the lane: { k, key, at }

  const isLong = (set) => set.playbackEnd > 15 || set.playbackStart > 15;
  const range = (set) => [Math.min(set.playbackStart, set.playbackEnd), Math.max(set.playbackStart, set.playbackEnd)];

  // ---- grid
  function paintGrid() {
    const pp = o.pp();
    const pats = Array.from({ length: 8 }, (_, t) => o.pattern(t));
    const sets = pats.map((p, t) => (p == null ? null : pp.raw(t, p).settings));
    const n = sets.some((s) => s && isLong(s)) ? 32 : 16;
    const width = Math.max(200, root.clientWidth - 60 - 14);
    const sw = width / n;
    const rh = Math.max(24, Math.floor((scroll.clientHeight - 2) / 8));
    view = { kind: 'drum', n, sw, rh, pats };
    root.dataset.kind = 'drum';
    body.style.height = `${rh * 8}px`;
    area.style.width = `${width}px`;
    area.style.setProperty('--sw', `${sw}px`);
    const cur = o.track(), sel = o.sel();
    keys.replaceChildren(...pats.map((p, t) => {
      const slot = o.activeSample(t);
      const k = el('div', `dk t${t + 1}${cur === t ? ' sel' : ''}`);
      k.style.height = `${rh}px`;
      k.dataset.t = t;
      k.append(el('b', '', String(t + 1)), el('span', '', `${p == null ? '' : `P${p + 1} · `}${pad3(slot + 1)}`));
      k.title = `Track ${t + 1}: pattern ${p == null ? '-' : p + 1}, sample ${pad3(slot + 1)} ${o.sampleName(slot) || ''}. Click to choose the track.`;
      return k;
    }));
    area.replaceChildren(...heads);
    pats.forEach((p, t) => {
      if (p == null) return;
      const [lo, hi] = range(sets[t]);
      const act = o.activeSample(t);
      for (let k = 0; k < n; k++) {
        const s = pp.raw(t, p).steps[k];
        const on = !!s.mask;
        const smp = on ? pp.stepSample(t, p, k) : null;
        const c = el('div', `dcell t${t + 1}${k < lo || k > hi ? ' out' : ''}${k % 4 === 0 ? ' beat' : ''}${on ? ' on' : ''}${on && smp !== act ? ' flip' : ''}${cur === t ? ' cur' : ''}${cur === t && sel === k ? ' chosen' : ''}`);
        Object.assign(c.style, { left: `${k * sw + 1}px`, top: `${t * rh + 1}px`, width: `${sw - 2}px`, height: `${rh - 2}px` });
        c.dataset.t = t; c.dataset.k = k;
        let tip = `Track ${t + 1} · step ${k + 1}`;
        if (on) {
          c.style.opacity = String(0.5 + 0.5 * (s.velocity / 127));
          const mic = pp.stepMicro(t, p, k);
          const marks = el('span', 'dmicro');
          mic.forEach((m) => marks.append(el('i', m ? 'on' : '')));
          c.append(marks);
          if (mic.filter(Boolean).length > 1 || !mic[0]) c.classList.add('multi');
          const note = s.note - 12;
          const tag = [note !== 60 ? nn(note) : '', s.probability < 7 ? probText(s.probability) : ''].filter(Boolean).join(' ');
          if (tag && sw > 22) c.append(el('span', 'dtag', tag));
          tip += ` · ${pad3(smp + 1)} ${o.sampleName(smp) || ''}${smp !== act ? ' (its own sample)' : ''} · ${nn(note)} · velocity ${s.velocity} · gate ${gateText(s.gate)} · ${probText(s.probability)} · micro step${mic.filter(Boolean).length > 1 ? 's' : ''} ${mic.flatMap((m, i) => (m ? [i + 1] : [])).join(', ')}`;
        } else tip += ' · click to add a hit, Shift-click for micro steps';
        c.title = tip;
        area.append(c);
      }
    });
  }

  // ---- piano roll: the chosen track only
  const rowOf = (note) => ROLL_HI - note;
  function paintPiano(keepScroll) {
    const pp = o.pp(), t = o.track(), p = o.pattern(t);
    const pats = Array.from({ length: 8 }, (_, i) => o.pattern(i));
    if (p == null) { view = null; return; }
    const set = pp.raw(t, p).settings;
    const n = isLong(set) ? 32 : 16;
    const width = Math.max(200, root.clientWidth - KEY_W - 14);
    const sw = width / n;
    const first = !view || view.kind !== 'piano' || view.t !== t;
    view = { kind: 'piano', t, p, n, sw, rh: ROW_H, pats };
    root.dataset.kind = 'piano';
    const rows = ROLL_HI - ROLL_LO + 1;
    body.style.height = `${rows * ROW_H}px`;
    area.style.width = `${width}px`;
    area.style.setProperty('--sw', `${sw}px`);
    keys.replaceChildren(...Array.from({ length: rows }, (_, r) => {
      const note = ROLL_HI - r;
      const k = el('div', `rk${BLACK.includes(note % 12) ? ' black' : ''}${note === 60 ? ' root' : ''}`, note % 12 === 0 ? nn(note) : '');
      k.dataset.note = note;
      k.title = `${nn(note)}${note === 60 ? ' (the sample\'s own pitch)' : ''}: click to hear it`;
      return k;
    }));
    const [lo, hi] = range(set);
    area.replaceChildren(heads[t]);
    heads.forEach((d, i) => { if (i !== t) d.hidden = true; });
    const shade = el('div', 'roll-shade');
    shade.style.background = `linear-gradient(to right, #0007 ${lo * sw}px, transparent ${lo * sw}px, transparent ${(hi + 1) * sw}px, #0007 ${(hi + 1) * sw}px)`;
    area.append(shade);
    for (let r = 0; r < rows; r++) {
      const note = ROLL_HI - r;
      if (BLACK.includes(note % 12) || note === 60) { const d = el('div', `roll-row${BLACK.includes(note % 12) ? ' black' : ' root'}`); d.style.top = `${r * ROW_H}px`; area.append(d); }
    }
    const sel = o.sel();
    for (let k = 0; k < n; k++) {
      const s = pp.raw(t, p).steps[k];
      if (!s.mask) continue;
      const note = clamp(s.note - 12, ROLL_LO, ROLL_HI);
      const mic = pp.stepMicro(t, p, k), m0 = Math.max(0, mic.indexOf(true));
      const d = el('div', `rnote${k < lo || k > hi ? ' out' : ''}${sel === k ? ' chosen' : ''}${mic.filter(Boolean).length > 1 ? ' multi' : ''}`);
      Object.assign(d.style, { left: `${(k + m0 / 6) * sw}px`, top: `${rowOf(note) * ROW_H}px`, width: `${Math.max(5, (s.gate / 6) * sw - 1)}px`, opacity: String(0.45 + 0.55 * (s.velocity / 127)) });
      d.dataset.k = k; d.dataset.note = note;
      d.title = `${nn(s.note - 12)} · step ${k + 1}${m0 ? ` +${m0}/6` : ''} · gate ${gateText(s.gate)} · velocity ${s.velocity} · ${probText(s.probability)}${mic.filter(Boolean).length > 1 ? ` · micro steps ${mic.flatMap((x, i) => (x ? [i + 1] : [])).join(', ')}` : ''}`;
      area.append(d);
    }
    if (first && !keepScroll) {
      const notes = [...area.querySelectorAll('.rnote')].map((d) => +d.dataset.note);
      const mid = notes.length ? (Math.max(...notes) + Math.min(...notes)) / 2 : 60;
      scroll.scrollTop = Math.max(0, rowOf(Math.round(mid)) * ROW_H - scroll.clientHeight / 2);
    }
  }
  const at = (e) => { const b = area.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
  function pianoDown(e) {
    const pp = o.pp(), { t, p, sw, n } = view, pos = at(e);
    const nd = e.target.closest('.rnote');
    if (nd) {
      const k = +nd.dataset.k;
      if (e.shiftKey) { o.setSel(k); openMicro(t, p, k, area.querySelector(`.rnote[data-k="${k}"]`) ?? nd); return; }
      // A second press on the same note soon after the first removes it (a double-click; the
      // repaint after the first press can keep the browser's dblclick from firing).
      const now = performance.now();
      if (lastNote && lastNote.k === k && now - lastNote.at < 400) {
        lastNote = null;
        closeMicro();
        pp.clearStep(t, p, k);
        o.flash(`${nn(+nd.dataset.note)} removed from step ${k + 1}.`);
        return;
      }
      lastNote = { k, at: now };
      const r = nd.getBoundingClientRect();
      const resize = e.clientX > r.right - EDGE;
      drag = { mode: resize ? 'resize' : 'move', nd, k, note: +nd.dataset.note, x0: pos.x, y0: pos.y, w0: nd.offsetWidth, l0: nd.offsetLeft, moved: false };
      o.setSel(k);   // repaints after the drag (paint waits while one is on)
      if (!resize) o.audition(pp.stepSample(t, p, k), t, drag.note);
    } else {
      const k = Math.floor(pos.x / sw), note = ROLL_HI - Math.floor(pos.y / ROW_H);
      if (k < 0 || k >= n || note < ROLL_LO || note > ROLL_HI) return;
      if (e.shiftKey) return;
      const ghost = el('div', 'rnote ghost');
      Object.assign(ghost.style, { left: `${k * sw}px`, top: `${rowOf(note) * ROW_H}px`, width: `${sw - 1}px` });
      area.append(ghost);
      drag = { mode: 'add', nd: ghost, k, note, x0: pos.x, gate: 6, moved: false };
      o.audition(o.activeSample(t), t, note);
    }
    area.setPointerCapture(e.pointerId);
  }
  function pianoMove(e) {
    const pos = at(e), { sw, n } = view, dx = pos.x - drag.x0;
    if (Math.abs(dx) > 3 || Math.abs(pos.y - (drag.y0 ?? pos.y)) > 3) drag.moved = true;
    const snap = (g) => (e.shiftKey ? Math.round(g) : Math.max(6, Math.round(g / 6) * 6));
    if (drag.mode === 'add') {
      drag.gate = clamp(snap(((pos.x - drag.k * sw) / sw) * 6), 6, 96);
      drag.nd.style.width = `${(drag.gate / 6) * sw - 1}px`;
      o.status(`${nn(drag.note)} · step ${drag.k + 1} · gate ${gateText(drag.gate)}`);
    } else if (drag.mode === 'resize') {
      drag.gate = clamp(snap(((drag.w0 + dx) / sw) * 6), 1, 96);
      drag.nd.style.width = `${Math.max(5, (drag.gate / 6) * sw - 1)}px`;
      o.status(`${nn(drag.note)} · gate ${gateText(drag.gate)}`);
    } else if (drag.moved) {
      drag.toK = clamp(drag.k + Math.round(dx / sw), 0, n - 1);
      drag.toNote = clamp(drag.note - Math.round((pos.y - drag.y0) / ROW_H), ROLL_LO, ROLL_HI);
      drag.nd.style.left = `${drag.l0 + (drag.toK - drag.k) * sw}px`;
      drag.nd.style.top = `${rowOf(drag.toNote) * ROW_H}px`;
      o.status(`${nn(drag.toNote)} · step ${drag.toK + 1}`);
    }
  }
  function pianoEnd() {
    const d = drag, pp = o.pp(), { t, p } = view;
    drag = null;
    if (d.mode === 'add') {
      const had = pp.stepHas(t, p, d.k);
      pp.setStepNote(t, p, d.k, d.note, o.velocity());
      pp.raw(t, p).steps[d.k].gate = d.gate;
      o.setSel(d.k, true);
      pp.commitLanes();
      if (had) o.flash(`Step ${d.k + 1} now plays ${nn(d.note)}: a Rhythm step holds one note.`);
    } else if (d.mode === 'resize') {
      if (d.gate != null) pp.setGate(t, p, d.k, d.gate);
    } else if (d.moved && d.toK != null && (d.toK !== d.k || d.toNote !== d.note)) {
      if (d.toK !== d.k) {
        const replaced = pp.stepHas(t, p, d.toK);
        pp.copyStep(t, p, d.k, d.toK);
        pp.clearStep(t, p, d.k);
        if (replaced) o.flash(`Step ${d.toK + 1}'s hit was replaced: a Rhythm step holds one note.`);
      }
      pp.setStepNote(t, p, d.toK, d.toNote, o.velocity());
      o.setSel(d.toK);
      o.audition(pp.stepSample(t, p, d.toK), t, d.toNote);
    } else paint(true);
  }
  keys.addEventListener('pointerdown', (e) => {
    const k = e.target.closest('.rk');
    if (k) o.audition(o.activeSample(o.track()), o.track(), +k.dataset.note);
  });

  // ---- micro steps of a step: a small box over the grid
  const pop = el('div', 'micropop');
  pop.hidden = true;
  root.append(pop);
  let popAt = null;
  function openMicro(t, p, k, cell) {
    popAt = { t, p, k };
    const r = cell.getBoundingClientRect(), b = root.getBoundingClientRect();
    pop.style.left = `${Math.max(0, Math.min(b.width - 230, r.left - b.left))}px`;
    pop.hidden = false;
    paintPop();
    const hgt = pop.offsetHeight;
    pop.style.top = `${r.bottom - b.top + 2 + hgt <= b.height ? r.bottom - b.top + 2 : Math.max(0, r.top - b.top - hgt - 2)}px`;
  }
  function closeMicro() { pop.hidden = true; popAt = null; }
  function paintPop() {
    if (!popAt) return;
    const { t, p, k } = popAt, mic = o.pp().stepMicro(t, p, k);
    pop.replaceChildren(
      el('span', 'mp-title', `Track ${t + 1} · step ${k + 1}: micro steps`),
      ...mic.map((on, m) => { const b = el('button', `mp-tick${on ? ' on' : ''}`, String(m + 1)); b.type = 'button'; b.dataset.m = m; b.title = m ? `Micro step ${m + 1}: ${m}/6 of a step late` : 'Micro step 1: on the step'; return b; }),
      Object.assign(el('button', 'mp-clear', 'Clear'), { type: 'button', title: 'Remove the hit on this step', disabled: !mic.some(Boolean) }),
      Object.assign(el('button', 'mp-close', '×'), { type: 'button', title: 'Close (Esc)' }));
  }
  pop.addEventListener('pointerdown', (e) => e.stopPropagation());
  pop.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !popAt) return;
    const pp = o.pp(), { t, p, k } = popAt;
    if (b.classList.contains('mp-close')) { closeMicro(); return; }
    if (b.classList.contains('mp-clear')) { pp.clearStep(t, p, k); closeMicro(); return; }
    const m = +b.dataset.m;
    const mic = pp.toggleMicro(t, p, k, m, o.activeSample(t), o.velocity());
    if (mic[m]) o.audition(pp.stepSample(t, p, k), t, pp.stepNote(t, p, k));
    paintPop();
  });
  document.addEventListener('pointerdown', (e) => { if (popAt && !pop.contains(e.target) && !e.target.closest?.('.dcell')) closeMicro(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && popAt) closeMicro(); });

  // ---- grid input
  keys.addEventListener('click', (e) => { const k = e.target.closest('.dk'); if (k) o.selectTrack(+k.dataset.t); });
  area.addEventListener('pointerdown', (e) => {
    if (!view || e.button !== 0) return;
    if (view.kind === 'piano') { e.preventDefault(); pianoDown(e); return; }
    const c = e.target.closest('.dcell');
    if (!c) return;
    e.preventDefault();
    const pp = o.pp(), t = +c.dataset.t, k = +c.dataset.k, p = o.pattern(t);
    if (t !== o.track()) o.selectTrack(t);
    o.setSel(k);
    if (e.shiftKey || c.classList.contains('multi')) { openMicro(t, p, k, area.querySelector(`.dcell[data-t="${t}"][data-k="${k}"]`) ?? c); return; }
    if (!pp.stepHas(t, p, k)) pp.toggleHit(t, p, k, o.activeSample(t), o.velocity());
    o.audition(pp.stepSample(t, p, k), t, pp.stepNote(t, p, k));
  });
  area.addEventListener('pointerup', () => { if (drag) pianoEnd(); });
  area.addEventListener('pointercancel', () => { if (drag) pianoEnd(); });
  area.addEventListener('dblclick', (e) => {
    if (view?.kind === 'piano') return;   // handled in pianoDown
    const c = e.target.closest('.dcell');
    if (!c || e.shiftKey) return;
    const pp = o.pp(), t = +c.dataset.t, k = +c.dataset.k, p = o.pattern(t);
    if (!pp.stepHas(t, p, k)) return;
    closeMicro();
    pp.clearStep(t, p, k);
    o.flash(`Track ${t + 1} step ${k + 1}: hit removed.`);
  });
  area.addEventListener('wheel', (e) => {
    const c = e.target.closest('.dcell.on, .rnote:not(.ghost)');
    if (!c) return;
    e.preventDefault();
    const pp = o.pp(), t = c.dataset.t != null ? +c.dataset.t : view.t, k = +c.dataset.k, p = o.pattern(t);
    pp.setVelocity(t, p, k, pp.raw(t, p).steps[k].velocity + (e.deltaY < 0 ? 8 : -8));
    o.status(`Track ${t + 1} step ${k + 1} · velocity ${pp.raw(t, p).steps[k].velocity}`);
  }, { passive: false });
  area.addEventListener('pointermove', (e) => {
    if (drag) { pianoMove(e); return; }
    const c = e.target.closest('.dcell, .rnote');
    if (c) { o.status(c.title); return; }
    if (view?.kind === 'piano') {
      const pos = at(e), note = ROLL_HI - Math.floor(pos.y / ROW_H), k = Math.floor(pos.x / view.sw);
      if (note >= ROLL_LO && k >= 0 && k < view.n) { o.status(`${nn(note)} · step ${k + 1}`); return; }
    }
    o.status('');
  });
  area.addEventListener('pointerleave', () => { if (!drag) o.status(''); });

  // ---- step lane
  function laneList(t, p) {
    const pp = o.pp();
    return [...Object.entries(STEP_LANES).map(([key, x]) => ({ key, label: x.label })), { key: 'micro', label: 'Micro steps' },
      ...RHYTHM_LANES.map((key) => ({ key, label: `${pp.laneHasData(t, p, key) ? '• ' : ''}${LOCK_LABELS[key]}`, lock: true }))];
  }
  function paintLane() {
    const pp = o.pp(), t = o.track(), p = view?.pats[t];
    lane.hidden = p == null;
    if (p == null) { lv = null; return; }
    const { n, sw } = view, list = laneList(t, p);
    if (!list.some((x) => x.key === laneKey)) laneKey = 'velocity';
    const key = laneKey;
    const steps = pp.raw(t, p).steps, set = pp.raw(t, p).settings;
    laneTrk.textContent = `Track ${t + 1} · Pattern ${p + 1}`;
    laneTrk.dataset.base = laneTrk.textContent;
    const groups = [['Step', list.filter((x) => !x.lock)], ['Recorded knobs', list.filter((x) => x.lock)]];
    laneSel.replaceChildren(...groups.map(([g, xs]) => { const og = el('optgroup'); og.label = g; og.append(...xs.map((x) => { const opt = el('option', '', x.label); opt.value = x.key; return opt; })); return og; }));
    laneSel.value = key;
    lv = { t, p, key, n, sw };
    const w = n * sw;
    lane.dataset.trk = t;
    laneArea.style.width = `${w}px`;
    laneArea.style.height = `${LANE_H}px`;
    laneArea.style.setProperty('--sw', `${sw}px`);
    laneSvg.setAttribute('viewBox', `0 0 ${w} ${LANE_H}`);
    laneSvg.setAttribute('width', w);
    laneSvg.setAttribute('height', LANE_H);
    const [lo, hi] = range(set);
    let svg = `<rect class="lane-out" x="0" y="0" width="${lo * sw}" height="${LANE_H}"/><rect class="lane-out" x="${(hi + 1) * sw}" y="0" width="${Math.max(0, w - (hi + 1) * sw)}" height="${LANE_H}"/>`;
    const Y = (f) => LANE_H - 1 - f * (LANE_H - 3);
    const sl = STEP_LANES[key];
    let any = false;
    if (sl) {
      laneAxis.replaceChildren(...sl.axis.map((a) => el('span', '', a)));
      if (sl.mid != null) svg += `<line class="lane-mid" x1="0" x2="${w}" y1="${Y(sl.y(sl.mid))}" y2="${Y(sl.y(sl.mid))}"/>`;
      if (key === 'gate') for (const g of [6, 24]) svg += `<line class="lane-mid" x1="0" x2="${w}" y1="${Y(sl.y(g))}" y2="${Y(sl.y(g))}"/>`;
      for (let k = 0; k < n; k++) {
        const s = steps[k];
        if (!s.mask) continue;
        any = true;
        const v = sl.get(s), y = Y(sl.y(v));
        svg += `<rect class="lane-bar-v" x="${k * sw + 1}" y="${y}" width="${Math.max(2, sw - 2)}" height="${LANE_H - y}" rx="2"><title>Step ${k + 1}: ${sl.text(v)}</title></rect>`;
      }
      laneInfo.textContent = any ? '' : 'No hits in this pattern yet: add some in the grid';
      laneArea.title = `${sl.label}: drag across hits to set each one${key === 'gate' ? ' (whole steps; hold Shift for sixths)' : ''}`;
    } else if (key === 'micro') {
      laneAxis.replaceChildren(el('span', '', ''), el('span', '', '1-6'), el('span', '', ''));
      for (let k = 0; k < n; k++) {
        const s = steps[k];
        if (!s.mask) { svg += `<rect class="lane-empty" x="${k * sw + 1}" y="${LANE_H / 2 - 10}" width="${Math.max(2, sw - 2)}" height="20" rx="2"/>`; continue; }
        any = true;
        for (let m = 0; m < 6; m++) {
          const on = (s.mask >> m) & 1;
          svg += `<rect class="lane-tick${on ? ' on' : ''}" x="${k * sw + 1 + (m * (sw - 2)) / 6 + 0.5}" y="${LANE_H / 2 - 14}" width="${Math.max(1, (sw - 2) / 6 - 1)}" height="28" rx="1"><title>Step ${k + 1} micro step ${m + 1}: ${on ? 'on' : 'off'}</title></rect>`;
        }
      }
      laneInfo.textContent = any ? '' : 'No hits in this pattern yet: add some in the grid';
      laneArea.title = 'Micro steps: each step in sixths; click a sixth to turn it on or off (on an empty step it adds a hit there)';
    } else {
      // A recorded knob, as TracksDECK's automation lane.
      laneAxis.replaceChildren(el('span', '', '127'), el('span', '', ''), el('span', '', '0'));
      const yv = (v) => Y(v / 127);
      if (key === 'pan' || key === 'tune') svg += `<line class="lane-mid" x1="0" x2="${w}" y1="${yv(64)}" y2="${yv(64)}"/>`;
      const locks = pp.laneLocks(t, p, key).filter(([pos]) => pos < n);
      const ends = [];
      locks.forEach(([pos, v], i) => {
        const step = Math.floor(pos + 1e-9), next = locks[i + 1]?.[0];
        const endPos = next != null && next < step + 1 - 1e-9 ? next : step + 1;
        const x0 = pos * sw, bw = Math.max(2, (endPos - pos) * sw - (endPos === step + 1 ? 2 : 0.5));
        svg += `<rect class="lane-bar-v${pos !== step ? ' micro' : ''}" x="${x0 + (pos === step ? 1 : 0)}" y="${yv(v)}" width="${bw}" height="${LANE_H - yv(v)}" rx="${pos === step ? 2 : 0}"><title>Step ${step + 1}${pos !== step ? ` + ${Math.round((pos - step) * 6)}/6` : ''}: ${o.lockText(key, v)}</title></rect>`;
        ends.push([x0 + bw + (pos === step ? 1 : 0), v, next]);
      });
      ends.forEach(([x, v, next]) => { const x2 = next != null ? next * sw : w; if (x2 - x > 1) svg += `<line class="lane-hold" x1="${x}" x2="${x2}" y1="${yv(v)}" y2="${yv(v)}"/>`; });
      if (locks.length && locks[0][0] * sw > 1) svg += `<line class="lane-hold wrap" x1="0" x2="${locks[0][0] * sw}" y1="${yv(locks.at(-1)[1])}" y2="${yv(locks.at(-1)[1])}"/>`;
      laneInfo.textContent = locks.length ? '' : 'Nothing recorded: drag to draw';
      laneArea.title = `${LOCK_LABELS[key]}: drag to draw a value on each step (hold Shift for sixths of a step), double-click a step to clear it`;
    }
    laneSvg.innerHTML = svg;
  }
  laneSel.addEventListener('change', () => { laneKey = laneSel.value; paintLane(); });
  const laneAt = (e) => {
    const b = laneArea.getBoundingClientRect();
    const x = clamp(e.clientX - b.left, 0, b.width - 0.01);
    return { x, f: clamp((LANE_H - 1 - (e.clientY - b.top)) / (LANE_H - 3), 0, 1) };
  };
  const laneLabel = () => (STEP_LANES[lv.key]?.label ?? (lv.key === 'micro' ? 'Micro steps' : LOCK_LABELS[lv.key]));
  // Step values: set every hit passed since the last position, on a straight line.
  function putStep(k, f, shift) {
    const s = o.pp().raw(lv.t, lv.p).steps[k], sl = STEP_LANES[lv.key];
    if (!s?.mask) return null;
    sl.set(s, sl.v(f, shift));
    return sl.text(sl.get(s));
  }
  function putLock(c, f, sixths) {
    const v = Math.round(f * 127);
    if (sixths) o.pp().setLaneValue(lv.t, lv.p, lv.key, Math.floor(c / 6), c % 6, v);
    else o.pp().setLaneValue(lv.t, lv.p, lv.key, c, null, v);
    return o.lockText(lv.key, v);
  }
  laneArea.addEventListener('pointerdown', (e) => {
    if (!lv || e.button !== 0) return;
    e.preventDefault();
    const { x, f } = laneAt(e);
    if (lv.key === 'micro') {
      const k = Math.floor(x / lv.sw), m = clamp(Math.floor(((x - k * lv.sw) / lv.sw) * 6), 0, 5);
      const pp = o.pp(), mic = pp.toggleMicro(lv.t, lv.p, k, m, o.activeSample(lv.t), o.velocity());
      if (mic[m]) o.audition(pp.stepSample(lv.t, lv.p, k), lv.t, pp.stepNote(lv.t, lv.p, k));
      o.status(`Track ${lv.t + 1} step ${k + 1} · micro step ${m + 1} ${mic[m] ? 'on' : 'off'}`);
      return;
    }
    const lock = !STEP_LANES[lv.key], sixths = lock && e.shiftKey;
    // A second press on the same step of a recorded knob soon after the first: clear the step.
    // (Detected here: the repaint after the first press can keep the browser's dblclick from firing.)
    const k0 = Math.floor(x / lv.sw), now = performance.now();
    if (lock && !e.shiftKey && lastDown && lastDown.k === k0 && lastDown.key === lv.key && now - lastDown.at < 400) {
      lastDown = null;
      if (o.pp().clearLaneStep(lv.t, lv.p, lv.key, k0)) o.flash(`Track ${lv.t + 1} step ${k0 + 1}: ${LOCK_LABELS[lv.key]} cleared.`);
      return;
    }
    lastDown = { k: k0, key: lv.key, at: now };
    const c = sixths ? Math.min(Math.floor((x / lv.sw) * 6), lv.n * 6 - 1) : Math.min(Math.floor(x / lv.sw), lv.n - 1);
    ldrag = { c, f, sixths, lock };
    const txt = lock ? putLock(c, f, sixths) : putStep(c, f, e.shiftKey);
    if (txt != null) o.status(`${laneLabel()} · step ${(sixths ? Math.floor(c / 6) : c) + 1} · ${txt}`);
    paintLane();
    laneArea.setPointerCapture(e.pointerId);
  });
  laneArea.addEventListener('pointermove', (e) => {
    if (!lv) return;
    const { x, f } = laneAt(e);
    if (!ldrag) {
      const k = Math.floor(x / lv.sw), s = o.pp().raw(lv.t, lv.p).steps[k], sl = STEP_LANES[lv.key];
      o.status(`${laneLabel()} · step ${k + 1}${sl && s?.mask ? ` · ${sl.text(sl.get(s))} · pointer ${sl.text(sl.v(f, e.shiftKey))}` : !sl && lv.key !== 'micro' ? ` · pointer ${o.lockText(lv.key, Math.round(f * 127))}` : ''}`);
      return;
    }
    const c = ldrag.sixths ? Math.min(Math.floor((x / lv.sw) * 6), lv.n * 6 - 1) : Math.min(Math.floor(x / lv.sw), lv.n - 1);
    const span = Math.abs(c - ldrag.c);
    let txt = null;
    for (let i = span ? 1 : 0; i <= span; i++) {
      const ci = ldrag.c + Math.sign(c - ldrag.c) * i, fi = span ? ldrag.f + ((f - ldrag.f) * i) / span : f;
      txt = (ldrag.lock ? putLock(ci, fi, ldrag.sixths) : putStep(ci, fi, e.shiftKey)) ?? txt;
    }
    ldrag.c = c; ldrag.f = f;
    if (txt != null) o.status(`${laneLabel()} · step ${(ldrag.sixths ? Math.floor(c / 6) : c) + 1} · ${txt}`);
    paintLane();
  });
  const laneEnd = () => {
    if (!ldrag) return;
    ldrag = null;
    o.pp().commitLanes();   // re-renders the song and repaints the grid
  };
  laneArea.addEventListener('pointerup', laneEnd);
  laneArea.addEventListener('pointercancel', laneEnd);
  laneArea.addEventListener('pointerleave', () => { if (!ldrag) o.status(''); });

  // ---- drawing
  function paint(keepScroll = false) {
    if (root.hidden || ldrag || drag) return;
    const pp = o.pp();
    if (!pp?.loaded) { view = null; lv = null; lane.hidden = true; area.replaceChildren(); keys.replaceChildren(); return; }
    root.dataset.trk = o.track();
    lane.hidden = false;
    if (mode === 'piano') paintPiano(keepScroll); else paintGrid();
    if (!view) { lane.hidden = true; return; }
    paintLane();
  }
  // The play head: the step each track is on, drawn on its own row.
  function playhead(pos) {
    if (root.hidden || !view) return;
    heads.forEach((d, t) => {
      if (view.kind === 'piano' && t !== view.t) { d.hidden = true; return; }
      const tp = pos?.tracks?.[t];
      if (!tp || tp.step == null || tp.pattern !== view.pats[t]) { d.hidden = true; return; }
      d.hidden = false;
      Object.assign(d.style, { left: `${tp.step * view.sw}px`, width: `${view.sw}px`, ...(view.kind === 'piano' ? { top: '0px', height: '100%' } : { top: `${t * view.rh}px`, height: `${view.rh}px` }), bottom: 'auto' });
    });
    // The lane's title names the pattern shown, and the one playing when that is another.
    const lp = lv && pos?.tracks?.[lv.t];
    if (lv && laneTrk.dataset.base) laneTrk.textContent = `${laneTrk.dataset.base}${lp && lp.pattern != null && lp.pattern !== lv.p ? ` (playing ${lp.pattern + 1})` : lp && lp.step != null ? ' ▶' : ''}`;
    const tp = lv && pos?.tracks?.[lv.t];
    laneHead.hidden = !tp || tp.step == null || tp.pattern !== lv.p;
    if (!laneHead.hidden) { laneHead.style.left = `${tp.step * lv.sw}px`; laneHead.style.width = `${lv.sw}px`; }
  }
  return { el: root, paint, playhead, get mode() { return mode; }, setMode: (m) => { mode = m; view = null; closeMicro(); }, get laneKey() { return laneKey; }, chooseLane: (key) => { laneKey = key; paint(); } };
}
