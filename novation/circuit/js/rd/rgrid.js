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
// Editing tools (0.6): toolbar (undo / redo via RhythmProject's history, zoom with scroll bars),
// sample names on hits, a step inspector under the lane (every value of the chosen step: type, pick
// or wheel), arrow keys / Enter / Delete, and micro steps that work like hits (click hears and
// chooses one, double-click removes it, click on an empty sixth adds it).
// Tracker (0.7, mock-up option C): one row per step of the chosen track, every value as text, with a
// mini grid of all eight tracks; same click rule, keys (↑↓ step, ←→ track), undo and inspector.
import { RHYTHM_LANES } from '../rhythm.js';
import { headFollower, headTrack } from '../pw/followhead.js?v=20261224f';

const ZOOMS = [1, 1.5, 2, 3, 4];
const ZOOM_KEY = 'circuitgm-rhythmdeck-zoom';
const SHORT = { tune: 'Tune', start: 'Start', length: 'Len', slope: 'Slope', distortion: 'Dist', hp: 'HP', lp: 'LP', resonance: 'Res', reverb_send: 'Rev', delay_send: 'Dly', level: 'Lvl', pan: 'Pan' };
// A note name (C4, C#4, C♯4, Db4) or a MIDI number, as MIDI; null when it can't be read.
function parseNote(text) {
  const t = String(text).trim();
  if (/^\d+$/.test(t)) return +t;
  const m = /^([a-gA-G])([#♯b♭]?)(-?\d)$/.exec(t);
  if (!m) return null;
  const base = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[m[1].toLowerCase()];
  return base + (m[2] === '#' || m[2] === '♯' ? 1 : m[2] ? -1 : 0) + (+m[3] + 1) * 12;
}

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
  // ---- toolbar (0.6): undo / redo, zoom (scroll bars appear when zoomed in), the keys
  let zi = clamp(+(localStorage.getItem(ZOOM_KEY) ?? 0) || 0, 0, ZOOMS.length - 1);
  const zf = () => ZOOMS[zi];
  let curNote = 60;   // piano roll: the row the keyboard cursor is on, on an empty step
  const tbtn = (cls, text, title, fn) => { const b = el('button', `btn small rg-tool ${cls}`, text); b.type = 'button'; b.title = title; b.addEventListener('click', fn); return b; };
  const undoB = tbtn('rg-undo', '↶ Undo', 'Undo the last edit (Ctrl+Z, or ⌘Z on a Mac)', () => undoRedo(false));
  const redoB = tbtn('rg-redo', '↷ Redo', 'Redo what was undone (Ctrl+Shift+Z or Ctrl+Y; ⌘⇧Z on a Mac)', () => undoRedo(true));
  const zOut = tbtn('rg-zout', '−', 'Zoom out', () => zoom(-1));
  const zIn = tbtn('rg-zin', '+', 'Zoom in: bigger steps and rows; scroll bars appear', () => zoom(1));
  const zFit = tbtn('rg-zfit', 'Fit', 'Back to the whole pattern in view (100%)', () => zoom(0));
  const zLab = el('span', 'rg-zlab');
  const help = el('span', 'rg-help', '←→ step · ↑↓ track · Enter add or remove · Del remove');
  const bar = el('div', 'rg-tools');
  bar.append(undoB, redoB, el('span', 'rg-sep'), el('span', 'rg-lab', 'Zoom'), zOut, zIn, zFit, zLab, help);
  root.prepend(bar);
  function undoRedo(redo) {
    const pp = o.pp();
    if (!pp?.loaded) return;
    const ok = redo ? pp.redo() : pp.undo();
    o.flash(ok ? (redo ? 'Redone.' : 'Undone.') : (redo ? 'Nothing to redo.' : 'Nothing to undo.'));
  }
  function zoom(d) {
    const fx = scroll.scrollWidth > scroll.clientWidth ? (scroll.scrollLeft + scroll.clientWidth / 2) / scroll.scrollWidth : 0;
    const fy = scroll.scrollHeight > scroll.clientHeight ? (scroll.scrollTop + scroll.clientHeight / 2) / scroll.scrollHeight : null;
    zi = d === 0 ? 0 : clamp(zi + d, 0, ZOOMS.length - 1);
    localStorage.setItem(ZOOM_KEY, String(zi));
    paint(true);
    if (zi === 0) { scroll.scrollLeft = 0; } else if (fx) scroll.scrollLeft = fx * scroll.scrollWidth - scroll.clientWidth / 2;
    else if (o.sel() != null && view) scroll.scrollLeft = o.sel() * view.sw - scroll.clientWidth / 3;
    if (fy != null) scroll.scrollTop = fy * scroll.scrollHeight - scroll.clientHeight / 2;
    follow.zoomed();
    syncLane();
  }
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
  const laneScroll = el('div', 'lane-scroll');   // follows the grid's horizontal scroll
  laneScroll.append(laneArea);
  laneRow.append(laneAxis, laneScroll);
  const syncLane = () => { laneScroll.scrollLeft = scroll.scrollLeft; };
  scroll.addEventListener('scroll', syncLane);
  const follow = headFollower(root, scroll, KEY_W);
  const lane = el('div', 'lane');
  lane.append(laneBar, laneRow);
  root.append(lane);
  const inspector = buildInspector({
    o, pattern: (t) => view?.pats[t], n: () => view?.n ?? 16, moveSel: (d) => moveSel(d), addOrRemove: () => addOrRemove(), showStep: (k) => showStep(k),
    microPress: (...a) => microPress(...a), microChosen: (...a) => microChosen(...a), tbtn: (...a) => tbtn(...a),
  });
  const insp = inspector.el, paintInspector = () => inspector.paint();
  root.append(insp);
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
    const width = Math.max(200, root.clientWidth - 60 - 14) * zf();
    const sw = width / n;
    const rh = Math.max(24, Math.floor((scroll.clientHeight - 2) / 8)) * (zf() > 1 ? Math.min(zf(), 2) : 1);
    view = { kind: 'drum', n, sw, rh, pats };
    root.dataset.kind = 'drum';
    root.style.setProperty('--rh', `${rh}px`);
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
          if (sw >= 54 && rh >= 30) c.append(el('span', 'dname', `${pad3(smp + 1)} ${o.sampleName(smp) || ''}`));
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
    const width = Math.max(200, root.clientWidth - KEY_W - 14) * zf();
    const sw = width / n;
    const first = !view || view.kind !== 'piano' || view.t !== t;
    view = { kind: 'piano', t, p, n, sw, rh: ROW_H * zf(), pats };
    root.dataset.kind = 'piano';
    root.style.setProperty('--rh', `${view.rh}px`);
    const rows = ROLL_HI - ROLL_LO + 1;
    body.style.height = `${rows * view.rh}px`;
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
      if (BLACK.includes(note % 12) || note === 60) { const d = el('div', `roll-row${BLACK.includes(note % 12) ? ' black' : ' root'}`); d.style.top = `${r * view.rh}px`; area.append(d); }
    }
    const sel = o.sel();
    for (let k = 0; k < n; k++) {
      const s = pp.raw(t, p).steps[k];
      if (!s.mask) continue;
      const note = clamp(s.note - 12, ROLL_LO, ROLL_HI);
      const mic = pp.stepMicro(t, p, k), m0 = Math.max(0, mic.indexOf(true));
      const d = el('div', `rnote${k < lo || k > hi ? ' out' : ''}${sel === k ? ' chosen' : ''}${mic.filter(Boolean).length > 1 ? ' multi' : ''}`);
      Object.assign(d.style, { left: `${(k + m0 / 6) * sw}px`, top: `${rowOf(note) * view.rh}px`, width: `${Math.max(5, (s.gate / 6) * sw - 1)}px`, opacity: String(0.45 + 0.55 * (s.velocity / 127)) });
      d.dataset.k = k; d.dataset.note = note;
      const smp = pp.stepSample(t, p, k);
      if (smp !== o.activeSample(t)) d.classList.add('flip');
      if ((s.gate / 6) * sw > 34 && view.rh >= 13) d.append(el('span', 'rname', `${pad3(smp + 1)} ${o.sampleName(smp) || ''}`));
      d.title = `${pad3(smp + 1)} ${o.sampleName(smp) || ''}${smp !== o.activeSample(t) ? ' (its own sample)' : ''} · ${nn(s.note - 12)} · step ${k + 1}${m0 ? ` +${m0}/6` : ''} · gate ${gateText(s.gate)} · velocity ${s.velocity} · ${probText(s.probability)}${mic.filter(Boolean).length > 1 ? ` · micro steps ${mic.flatMap((x, i) => (x ? [i + 1] : [])).join(', ')}` : ''}`;
      area.append(d);
    }
    if (sel != null && sel < n) {
      const s = pp.raw(t, p).steps[sel];
      if (s.mask) curNote = clamp(s.note - 12, ROLL_LO, ROLL_HI);
      else { const c = el('div', 'rcursor'); Object.assign(c.style, { left: `${sel * sw}px`, top: `${rowOf(curNote) * view.rh}px`, width: `${sw - 1}px`, height: `${view.rh}px` }); c.title = `Keyboard cursor: ${nn(curNote)} on step ${sel + 1} (Enter adds a note here)`; area.append(c); }
    }
    if (first && !keepScroll) {
      const notes = [...area.querySelectorAll('.rnote')].map((d) => +d.dataset.note);
      const mid = notes.length ? (Math.max(...notes) + Math.min(...notes)) / 2 : 60;
      scroll.scrollTop = Math.max(0, rowOf(Math.round(mid)) * view.rh - scroll.clientHeight / 2);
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
      area.classList.add(resize ? 'drag-size' : 'drag-move');   // the drag cursor shows only while dragging (0.7.3)
    } else {
      const k = Math.floor(pos.x / sw), note = ROLL_HI - Math.floor(pos.y / view.rh);
      if (k < 0 || k >= n || note < ROLL_LO || note > ROLL_HI) return;
      if (e.shiftKey) return;
      const ghost = el('div', 'rnote ghost');
      Object.assign(ghost.style, { left: `${k * sw}px`, top: `${rowOf(note) * view.rh}px`, width: `${sw - 1}px` });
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
      drag.toNote = clamp(drag.note - Math.round((pos.y - drag.y0) / view.rh), ROLL_LO, ROLL_HI);
      drag.nd.style.left = `${drag.l0 + (drag.toK - drag.k) * sw}px`;
      drag.nd.style.top = `${rowOf(drag.toNote) * view.rh}px`;
      o.status(`${nn(drag.toNote)} · step ${drag.toK + 1}`);
    }
  }
  function pianoEnd() {
    const d = drag, pp = o.pp(), { t, p } = view;
    drag = null;
    area.classList.remove('drag-move', 'drag-size');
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

  // ---- a press on one micro step (0.6, as hits in the grid): on an empty sixth it adds it; on one
  // that plays it is heard and chosen (the inspector shows it); a second press soon after removes it.
  let lastMicro = null, selMicro = null;
  function microPress(t, p, k, m) {
    const pp = o.pp(), mic = pp.stepMicro(t, p, k), now = performance.now();
    const again = lastMicro && lastMicro.t === t && lastMicro.p === p && lastMicro.k === k && lastMicro.m === m && now - lastMicro.at < 400;
    lastMicro = { t, p, k, m, at: now };
    selMicro = { t, p, k, m };
    if (mic[m] && !again) {
      if (o.sel() !== k) o.setSel(k); else paint(true);
      paintPop();
      o.audition(pp.stepSample(t, p, k), t, pp.stepNote(t, p, k));
      o.status(`Track ${t + 1} step ${k + 1} · micro step ${m + 1}${m ? ` (+${m}/6)` : ''} · double-click removes it`);
      return;
    }
    if (again) lastMicro = null;
    const now2 = pp.toggleMicro(t, p, k, m, o.activeSample(t), o.velocity());
    if (o.sel() !== k) o.setSel(k);
    paintPop();
    if (now2[m]) { lastMicro = null; o.audition(pp.stepSample(t, p, k), t, pp.stepNote(t, p, k)); }
    else { selMicro = null; o.flash(`Track ${t + 1} step ${k + 1}: micro step ${m + 1} removed.`); }
  }
  const microChosen = (t, p, k, m) => selMicro && selMicro.t === t && selMicro.p === p && selMicro.k === k && selMicro.m === m;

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
      ...mic.map((on, m) => { const b = el('button', `mp-tick${on ? ' on' : ''}${on && microChosen(t, p, k, m) ? ' cur' : ''}`, String(m + 1)); b.type = 'button'; b.dataset.m = m; b.title = m ? `Micro step ${m + 1}: ${m}/6 of a step late` : 'Micro step 1: on the step'; return b; }),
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
    microPress(t, p, k, +b.dataset.m);
  });
  document.addEventListener('pointerdown', (e) => { if (popAt && !pop.contains(e.target) && !e.target.closest?.('.dcell, .rt-row')) closeMicro(); });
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
      const pos = at(e), note = ROLL_HI - Math.floor(pos.y / view.rh), k = Math.floor(pos.x / view.sw);
      if (note >= ROLL_LO && k >= 0 && k < view.n) { o.status(`${nn(note)} · step ${k + 1}`); return; }
    }
    o.status('');
  });
  area.addEventListener('pointerleave', () => { if (!drag) o.status(''); });

  // ---- tracker (0.7, mock-up option C): one row per step of the chosen track, every value as text,
  // with a mini grid of all eight tracks on the left (click a row to choose that track, a cell to
  // choose the track and step). The same click rule as the grid: a click on an empty row adds a hit,
  // a click on a hit plays and chooses it, a double-click removes it, Shift-click for micro steps;
  // the wheel over a value changes it (Shift: tens, octaves, sixths); the micro dots work as in the
  // lane. The step inspector underneath types and picks.
  const trk = el('div', 'rtrk');
  trk.hidden = true;
  const mini = el('div', 'rt-mini');
  const miniGrid = el('div', 'rt-mgrid');
  mini.append(miniGrid, el('p', 'rt-mhint', 'Click a row to choose its track.'));
  const tblWrap = el('div', 'rt-wrap');
  const tbl = el('div', 'rt-table');
  tblWrap.append(tbl);
  trk.append(mini, tblWrap);
  root.insertBefore(trk, scroll.nextSibling);
  const COLS = [['step', 'Step'], ['note', 'Note'], ['sample', 'Sample'], ['velocity', 'Vel'], ['gate', 'Gate'], ['probability', 'Prob'], ['micro', 'Micro'], ['locks', 'Locks']];
  let lastRow = null;   // the last press on a hit: { k, at }
  function lockSummary(t, p, k) {
    const pp = o.pp();
    return RHYTHM_LANES.flatMap((key) => {
      const locks = pp.laneLocks(t, p, key).filter(([pos]) => pos >= k - 1e-6 && pos < k + 1 - 1e-6);
      if (!locks.length) return [];
      return [`${SHORT[key]} ${o.lockText(key, locks[0][1])}${locks.length > 1 ? '…' : ''}`];
    }).join(', ');
  }
  // Scroll the list (not the page) so step k's row is in view, below the sticky header.
  function showRow(k) {
    const r = tbl.querySelector(`.rt-row[data-k="${k}"]`);
    if (!r) return;
    const top = r.getBoundingClientRect().top - tbl.getBoundingClientRect().top, hh = tbl.firstChild?.offsetHeight ?? 0;
    if (top - hh < tblWrap.scrollTop) tblWrap.scrollTop = top - hh;
    else if (top + r.offsetHeight > tblWrap.scrollTop + tblWrap.clientHeight) tblWrap.scrollTop = top + r.offsetHeight - tblWrap.clientHeight;
  }
  function paintTracker() {
    const pp = o.pp(), t = o.track();
    const pats = Array.from({ length: 8 }, (_, i) => o.pattern(i));
    const sets = pats.map((q, i) => (q == null ? null : pp.raw(i, q).settings));
    const p = pats[t];
    if (p == null) { view = null; return; }
    const nAll = sets.some((x) => x && isLong(x)) ? 32 : 16, n = isLong(sets[t]) ? 32 : 16;
    view = { kind: 'tracker', t, p, n, sw: 0, rh: 0, pats };
    root.dataset.kind = 'tracker';
    // At 100% (Fit) the rows shrink so 16 steps fit in the pads' room (0.7.2); 17-32 scroll (they follow the play head).
    const fit = clamp(Math.floor((tblWrap.clientHeight - 4) / (n + 1)), 13, 22);
    const rh = zi === 0 ? fit : Math.round(22 * Math.min(zf(), 2));
    trk.style.setProperty('--trh', `${rh}px`);
    trk.style.setProperty('--trf', `${(zi === 0 ? (rh < 16 ? 0.62 : rh < 19 ? 0.68 : 0.74) : 0.74 * Math.min(zf(), 1.5)).toFixed(2)}rem`);
    const sel = o.sel();
    // mini grid
    miniGrid.style.setProperty('--mn', nAll);
    miniGrid.replaceChildren(...pats.flatMap((q, i) => {
      const lab = el('b', `rt-ml t${i + 1}${i === t ? ' cur' : ''}`, String(i + 1));
      lab.dataset.t = i;
      lab.title = `Track ${i + 1}${q == null ? '' : `, pattern ${q + 1}`}: click to choose it`;
      const cells = Array.from({ length: nAll }, (_, k) => {
        const on = q != null && k < 32 && !!pp.raw(i, q).steps[k].mask;
        const [lo, hi] = q == null ? [0, -1] : range(sets[i]);
        const c = el('i', `rt-mc t${i + 1}${on ? ' on' : ''}${k < lo || k > hi ? ' out' : ''}${i === t ? ' cur' : ''}${i === t && k === sel ? ' chosen' : ''}`);
        c.dataset.t = i; c.dataset.k = k;
        return c;
      });
      return [lab, ...cells];
    }));
    // table
    const [lo, hi] = range(sets[t]), act = o.activeSample(t);
    const head = el('div', 'rt-row rt-head');
    head.append(...COLS.map(([c, l]) => el('span', `rt-c rt-${c}`, l)));
    const rows = Array.from({ length: n }, (_, k) => {
      const s = pp.raw(t, p).steps[k], on = !!s.mask;
      const r = el('div', `rt-row${on ? ' on' : ''}${k % 4 === 0 ? ' beat' : ''}${k < lo || k > hi ? ' out' : ''}${k === sel ? ' chosen' : ''}`);
      r.dataset.k = k;
      const mic = on ? pp.stepMicro(t, p, k) : [false, false, false, false, false, false];
      const micro = el('span', 'rt-c rt-micro');
      mic.forEach((m, i) => { const d = el('i', `${m ? 'on' : ''}${m && microChosen(t, p, k, i) ? ' cur' : ''}`); d.dataset.m = i; d.title = i ? `Micro step ${i + 1}: ${i}/6 of a step late` : 'Micro step 1: on the step'; micro.append(d); });
      if (!on) {
        r.append(el('span', 'rt-c rt-step', String(k + 1).padStart(2, '0')), el('span', 'rt-c rt-note', '---'), el('span', 'rt-c rt-sample', '---'),
          el('span', 'rt-c rt-velocity', '--'), el('span', 'rt-c rt-gate', '--'), el('span', 'rt-c rt-probability', '--'), micro, el('span', 'rt-c rt-locks', ''));
        r.title = `Step ${k + 1}: empty · click to add a hit, Shift-click for micro steps`;
        return r;
      }
      const smp = pp.stepSample(t, p, k);
      const smpC = el('span', `rt-c rt-sample${smp !== act ? ' flip' : ''}`, `${pad3(smp + 1)} ${o.sampleName(smp) || ''}${smp !== act ? ' ↺' : ''}`);
      r.append(el('span', 'rt-c rt-step', String(k + 1).padStart(2, '0')), el('span', 'rt-c rt-note', nn(s.note - 12)), smpC,
        el('span', 'rt-c rt-velocity', String(s.velocity)), el('span', 'rt-c rt-gate', gateText(s.gate).replace(/ steps?$/, '')),
        el('span', 'rt-c rt-probability', probText(s.probability)), micro, el('span', 'rt-c rt-locks', lockSummary(t, p, k) || '·'));
      r.title = `Step ${k + 1}: ${pad3(smp + 1)} ${o.sampleName(smp) || ''}${smp !== act ? ' (a sample flip)' : ''} · click to hear and choose it, double-click to remove it, wheel over a value to change it, Shift-click for micro steps`;
      return r;
    });
    tbl.replaceChildren(head, ...rows);
    tbl.dataset.trk = t;
  }
  miniGrid.addEventListener('pointerdown', (e) => {
    const c = e.target.closest('[data-t]');
    if (!c || e.button !== 0) return;
    e.preventDefault();
    const t = +c.dataset.t;
    if (t !== o.track()) o.selectTrack(t);
    if (c.dataset.k != null && +c.dataset.k < (view?.n ?? 16)) { o.setSel(+c.dataset.k); showStep(+c.dataset.k); }
  });
  tbl.addEventListener('pointerdown', (e) => {
    const r = e.target.closest('.rt-row:not(.rt-head)');
    if (!r || !view || e.button !== 0) return;
    e.preventDefault();
    const pp = o.pp(), { t, p } = view, k = +r.dataset.k;
    const dot = e.target.closest('.rt-micro i');
    if (dot && !e.shiftKey) { lastRow = null; microPress(t, p, k, +dot.dataset.m); return; }
    if (e.shiftKey) { o.setSel(k); openMicro(t, p, k, tbl.querySelector(`.rt-row[data-k="${k}"]`) ?? r); return; }
    const now = performance.now();
    if (pp.stepHas(t, p, k)) {
      // A second press on the same hit soon after the first removes it (a double-click; the repaint
      // after the first press can keep the browser's dblclick from firing).
      if (lastRow && lastRow.k === k && now - lastRow.at < 400) {
        lastRow = null; closeMicro(); pp.clearStep(t, p, k);
        o.flash(`Track ${t + 1} step ${k + 1}: hit removed.`);
        return;
      }
      lastRow = { k, at: now };
      o.setSel(k);
    } else {
      lastRow = null;
      pp.toggleHit(t, p, k, o.activeSample(t), o.velocity());
      o.setSel(k);
    }
    o.audition(pp.stepSample(t, p, k), t, pp.stepNote(t, p, k));
  });
  tbl.addEventListener('wheel', (e) => {
    // Only the chosen row's values change with the wheel (0.7.1, Ian): elsewhere it scrolls the list.
    const c = e.target.closest('.rt-row.on.chosen .rt-c');
    if (!c || !view) return;
    const col = COLS.find(([x]) => c.classList.contains(`rt-${x}`))?.[0];
    if (!['note', 'sample', 'velocity', 'gate', 'probability'].includes(col)) return;
    e.preventDefault();
    const pp = o.pp(), { t, p } = view, k = +c.parentElement.dataset.k, s = pp.raw(t, p).steps[k], d = e.deltaY < 0 ? 1 : -1;
    if (col === 'velocity') pp.setVelocity(t, p, k, s.velocity + d * (e.shiftKey ? 10 : 1));
    else if (col === 'gate') pp.setGate(t, p, k, e.shiftKey ? s.gate + d : Math.max(6, (Math.round(s.gate / 6) + d) * 6));
    else if (col === 'probability') pp.setProbability(t, p, k, s.probability + d);
    else if (col === 'note') { const nt = clamp(pp.stepNote(t, p, k) + d * (e.shiftKey ? 12 : 1), ROLL_LO, ROLL_HI); pp.setStepNote(t, p, k, nt, o.velocity()); o.audition(pp.stepSample(t, p, k), t, nt); }
    else { const slot = (pp.stepSample(t, p, k) + d + 128) % 128; pp.flipStep(t, p, k, slot, o.velocity(), { keep: true }); o.audition(slot, t, pp.stepNote(t, p, k)); }
    if (o.sel() !== k) o.setSel(k);
    const s2 = pp.raw(t, p).steps[k];
    o.status(`Step ${k + 1} · ${col === 'velocity' ? `velocity ${s2.velocity}` : col === 'gate' ? `gate ${gateText(s2.gate)}` : col === 'probability' ? probText(s2.probability) : col === 'note' ? nn(s2.note - 12) : `${pad3(pp.stepSample(t, p, k) + 1)} ${o.sampleName(pp.stepSample(t, p, k)) || ''}`}`);
  }, { passive: false });
  tbl.addEventListener('pointermove', (e) => { const r = e.target.closest('.rt-row:not(.rt-head)'); o.status(r ? r.title : ''); });
  tbl.addEventListener('pointerleave', () => o.status(''));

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
          svg += `<rect class="lane-tick${on ? ' on' : ''}${on && microChosen(t, p, k, m) ? ' cur' : ''}" x="${k * sw + 1 + (m * (sw - 2)) / 6 + 0.5}" y="${LANE_H / 2 - 14}" width="${Math.max(1, (sw - 2) / 6 - 1)}" height="28" rx="1"><title>Step ${k + 1} micro step ${m + 1}: ${on ? 'on' : 'off'}</title></rect>`;
        }
      }
      laneInfo.textContent = any ? '' : 'No hits in this pattern yet: add some in the grid';
      laneArea.title = 'Micro steps: each step in sixths. Click an empty sixth to add it (on an empty step it adds a hit there); click one that plays to hear it and see it below; double-click it to remove it';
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
      microPress(lv.t, lv.p, k, m);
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


  // ---- arrow keys (0.6): ←→ the chosen step, ↑↓ the track (drum grid) or the note (piano roll),
  // Enter adds or removes a hit, Delete / Backspace removes it, Ctrl+Z / Ctrl+Shift+Z undo and redo.
  function showStep(k) {
    if (!view) return;
    if (view.kind === 'tracker') { showRow(k); return; }
    const x = k * view.sw, w = scroll.clientWidth - 60;
    if (x < scroll.scrollLeft) scroll.scrollLeft = x;
    else if (x + view.sw > scroll.scrollLeft + w) scroll.scrollLeft = x + view.sw - w;
  }
  function showNote(note) {
    if (view?.kind !== 'piano') return;
    const y = rowOf(note) * view.rh;
    if (y < scroll.scrollTop) scroll.scrollTop = y - view.rh;
    else if (y + view.rh > scroll.scrollTop + scroll.clientHeight) scroll.scrollTop = y + 2 * view.rh - scroll.clientHeight;
  }
  function moveSel(d) {
    if (!view) return;
    const k = o.sel() == null || o.sel() >= view.n ? (d > 0 ? 0 : view.n - 1) : (o.sel() + d + view.n) % view.n;
    o.setSel(k);
    showStep(k);
  }
  function addOrRemove() {
    const pp = o.pp(), t = o.track(), p = view?.pats[t], k = o.sel();
    if (p == null || k == null) return;
    if (pp.stepHas(t, p, k)) { closeMicro(); pp.clearStep(t, p, k); o.flash(`Track ${t + 1} step ${k + 1}: hit removed.`); return; }
    if (view.kind === 'piano') pp.setStepNote(t, p, k, curNote, o.velocity());
    else pp.toggleHit(t, p, k, o.activeSample(t), o.velocity());
    o.audition(pp.stepSample(t, p, k), t, pp.stepNote(t, p, k));
  }
  document.addEventListener('keydown', (e) => {
    if (root.hidden || !view || !o.pp()?.loaded) return;
    const tag = e.target.tagName ?? '';
    const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(tag) || e.target.isContentEditable || e.target.getAttribute?.('role') === 'slider';
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.altKey && /^[zy]$/i.test(e.key)) {
      if (typing && tag !== 'SELECT') return;
      e.preventDefault();
      undoRedo(e.key.toLowerCase() === 'y' || e.shiftKey);
      return;
    }
    if (typing || mod || e.altKey) return;
    const pp = o.pp(), t = o.track(), p = view.pats[t];
    if (view.kind === 'tracker' && e.key.startsWith('Arrow')) {
      // The tracker runs down the page: ↑↓ the step, ←→ the track.
      e.preventDefault();
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') moveSel(e.key === 'ArrowUp' ? -1 : 1);
      else { const nt = clamp(t + (e.key === 'ArrowLeft' ? -1 : 1), 0, 7); if (nt !== t) o.selectTrack(nt); }
      return;
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); moveSel(e.key === 'ArrowLeft' ? -1 : 1); return; }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const d = e.key === 'ArrowUp' ? 1 : -1;
      if (view.kind !== 'piano') { const nt = clamp(t - d, 0, 7); if (nt !== t) o.selectTrack(nt); return; }
      const k = o.sel();
      const step = e.shiftKey ? 12 : 1;
      if (p != null && k != null && pp.stepHas(t, p, k)) {
        const n = clamp(pp.stepNote(t, p, k) + d * step, ROLL_LO, ROLL_HI);
        pp.setStepNote(t, p, k, n, o.velocity());
        o.audition(pp.stepSample(t, p, k), t, n);
        showNote(n);
      } else { curNote = clamp(curNote + d * step, ROLL_LO, ROLL_HI); paint(true); showNote(curNote); o.status(`Cursor ${nn(curNote)}${k != null ? ` · step ${k + 1}` : ''}`); }
      return;
    }
    if (e.key === 'Enter' && tag !== 'BUTTON' && tag !== 'A') { e.preventDefault(); addOrRemove(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && p != null && o.sel() != null && pp.stepHas(t, p, o.sel())) { e.preventDefault(); addOrRemove(); }
  });

  // ---- drawing
  function paint(keepScroll = false) {
    if (root.hidden || ldrag || drag) return;
    const pp = o.pp();
    if (!pp?.loaded) { view = null; lv = null; lane.hidden = true; insp.hidden = true; area.replaceChildren(); keys.replaceChildren(); return; }
    root.dataset.trk = o.track();
    lane.hidden = mode === 'tracker';
    scroll.hidden = mode === 'tracker';
    trk.hidden = mode !== 'tracker';
    if (mode === 'piano') paintPiano(keepScroll); else if (mode === 'tracker') paintTracker(); else paintGrid();
    if (!view) { lane.hidden = true; insp.hidden = true; return; }
    if (mode !== 'tracker') { paintLane(); syncLane(); }
    paintInspector();
    undoB.disabled = !pp.canUndo;
    redoB.disabled = !pp.canRedo;
    zOut.disabled = zi === 0;
    zIn.disabled = zi === ZOOMS.length - 1;
    zLab.textContent = `${Math.round(zf() * 100)}%`;
    help.textContent = mode === 'tracker' ? '↑↓ step · ←→ track · Enter add or remove · Del remove · wheel a value on the chosen row' : mode === 'piano' ? '←→ step · ↑↓ note (Shift: octave) · Enter add or remove · Del remove' : '←→ step · ↑↓ track · Enter add or remove · Del remove';
  }
  // The play head: the step each track is on, drawn on its own row.
  function playhead(pos) {
    if (!pos) follow.release();
    if (root.hidden || !view) return;
    if (view.kind === 'tracker') {
      const tp = pos?.tracks?.[view.t], at = tp && tp.step != null && tp.pattern === view.p ? tp.step : null;
      tbl.querySelectorAll('.rt-row.play').forEach((r) => { if (+r.dataset.k !== at) r.classList.remove('play'); });
      if (at != null) { tbl.querySelector(`.rt-row[data-k="${at}"]`)?.classList.add('play'); showRow(at); }   // the list follows the play head (0.7.1)
      miniGrid.querySelectorAll('.rt-mc.play').forEach((c) => c.classList.remove('play'));
      view.pats.forEach((q, t) => { const x = pos?.tracks?.[t]; if (x && x.step != null && x.pattern === q) miniGrid.querySelector(`.rt-mc[data-t="${t}"][data-k="${x.step}"]`)?.classList.add('play'); });
      return;
    }
    if (pos) {
      const at = (p, i) => { const x = pos.tracks?.[i]; return { step: x && x.step != null && x.pattern === p ? x.step : null, long: p != null && isLong(o.pp().raw(i, p).settings) }; };
      const all = view.pats.map(at);
      follow.head((view.kind === 'piano' ? all[view.t] : headTrack(all, o.track()))?.step ?? null, view.sw);
    }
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

// ---- step inspector (0.6): every value of the chosen step, to type, wheel or pick. Used under the
// drum grid / piano roll and under the pads in the step views (rpanel.js).
// c: { o (as buildGrid's), pattern(t), n(), moveSel(d), addOrRemove(), showStep(k), microPress(t, p, k, m),
// microChosen(t, p, k, m), tbtn(cls, text, title, fn) }
export function buildInspector(c) {
  const o = c.o;
  const insp = el('div', 'rg-insp');
  // ---- step inspector (0.6): every value of the chosen step, to type, wheel or pick
  const field = (f, label, input, title) => { const w = el('label', 'ri-f'); w.append(el('span', '', label), input); input.dataset.f = f; if (title) w.title = title; return w; };
  const num = (v, lo, hi) => { const i = el('input', 'ri-v'); i.type = 'number'; i.min = lo; i.max = hi; i.value = v; return i; };
  const pick = (opts, v) => { const sl = el('select', 'ri-v'); opts.forEach(([val, text]) => { const op = el('option', '', text); op.value = val; sl.append(op); }); sl.value = String(v); return sl; };
  function paintInspector() {
    const pp = o.pp(), t = o.track(), p = c.pattern(t);
    insp.hidden = p == null;
    if (p == null) return;
    const focus = insp.contains(document.activeElement) ? document.activeElement.dataset.f : null;
    const k = o.sel() != null && o.sel() < c.n() ? o.sel() : null;
    insp.dataset.trk = t;
    const r1 = el('div', 'ri-row'), r2 = el('div', 'ri-row');
    const prev = c.tbtn('ri-prev', '◀', 'Previous step (←)', () => c.moveSel(-1)), next = c.tbtn('ri-next', '▶', 'Next step (→)', () => c.moveSel(1));
    r1.append(el('b', 'ri-trk', `Track ${t + 1}`), field('step', 'Step', num(k == null ? '' : k + 1, 1, c.n()), 'The chosen step: type a number, or use ◀ ▶ or the arrow keys'), prev, next);
    if (k == null) { r1.append(el('span', 'ri-note', 'Click a step, or press → to choose one.')); insp.replaceChildren(r1); return; }
    const s = pp.raw(t, p).steps[k];
    if (!s.mask) {
      r1.append(el('span', 'ri-note', 'Empty step.'), c.tbtn('ri-add', 'Add hit', 'Add a hit here (Enter)', () => c.addOrRemove()));
      insp.replaceChildren(r1);
    } else {
      const smp = pp.stepSample(t, p, k), act = o.activeSample(t);
      const samples = Array.from({ length: 128 }, (_, i) => [i, `${pad3(i + 1)} ${o.sampleName(i) || ''}${i === act ? ' (track)' : ''}`]);
      const note = el('input', 'ri-v');
      note.type = 'text'; note.size = 4; note.value = nn(s.note - 12);
      const mic = pp.stepMicro(t, p, k), micro = el('span', 'ri-micro');
      mic.forEach((on, m) => { const b = el('button', `ri-tick${on ? ' on' : ''}${on && c.microChosen(t, p, k, m) ? ' cur' : ''}`, String(m + 1)); b.type = 'button'; b.dataset.m = m; b.title = m ? `Micro step ${m + 1}: ${m}/6 of a step late` : 'Micro step 1: on the step'; micro.append(b); });
      r1.append(
        field('sample', 'Sample', pick(samples, smp), smp !== act ? `A sample flip: this step plays its own sample (the track's is ${pad3(act + 1)} ${o.sampleName(act) || ''})` : 'The sample this step plays (pick another for a sample flip)'),
        field('note', 'Note', note, 'Note: type C4, D#4, Eb3 or a MIDI number; wheel for semitones (Shift: octaves). C4 is the sample\'s own pitch'),
        field('velocity', 'Vel', num(s.velocity, 1, 127), 'Velocity 1-127'),
        field('gate', 'Gate', pick(Array.from({ length: 96 }, (_, i) => [i + 1, gateText(i + 1).replace(/ steps?$/, '')]), s.gate), 'Gate in steps and sixths of a step'),
        field('probability', 'Prob', pick(Array.from({ length: 8 }, (_, i) => [i, probText(i)]), s.probability), 'Probability'),
        Object.assign(el('span', 'ri-lab', 'Micro'), { title: 'Micro steps: the six sixths of the step that play. Click an empty one to add it, click one that plays to hear it, double-click it to remove it' }), micro,
        c.tbtn('ri-del', 'Remove', 'Remove the hit (Delete)', () => c.addOrRemove()));
      const all = RHYTHM_LANES.map((key) => {
        const locks = pp.laneLocks(t, p, key).filter(([pos]) => pos >= k - 1e-6 && pos < k + 1 - 1e-6);
        const at = locks.find(([pos]) => Math.abs(pos - k) < 1e-6) ?? locks[0];
        const i = num(at ? at[1] : '', 0, 127);
        i.placeholder = '·';
        if (locks.length > 1 || (at && Math.abs(at[0] - k) > 1e-6)) i.classList.add('sub');
        return field(`lock:${key}`, SHORT[key], i, `${LOCK_LABELS[key]} on this step${at ? `: ${o.lockText(key, at[1])}` : ': not recorded (the knob\'s value plays)'}${locks.length > 1 ? ' · also changes within the step (the lane shows each sixth)' : ''}. Type 0-127, empty clears it.`);
      });
      r2.append(el('span', 'ri-lab', 'Knobs'), ...all);
      insp.replaceChildren(r1, r2);
    }
    if (focus) insp.querySelector(`[data-f="${CSS.escape(focus)}"]`)?.focus();
  }
  function setField(f, raw) {
    const pp = o.pp(), t = o.track(), p = c.pattern(t), k = o.sel();
    if (p == null || k == null) return;
    if (f === 'step') { const v = clamp(parseInt(raw, 10) - 1, 0, c.n() - 1); if (Number.isFinite(v)) { o.setSel(v); c.showStep(v); } return; }
    const s = pp.raw(t, p).steps[k];
    if (!s.mask) return;
    if (f === 'sample') { pp.flipStep(t, p, k, +raw, o.velocity(), { keep: true }); o.audition(+raw, t, pp.stepNote(t, p, k)); return; }
    if (f === 'note') { const n = parseNote(raw); if (n == null) { paintInspector(); o.flash('Type a note such as C4, D#4 or Eb3, or a MIDI number.'); return; } pp.setStepNote(t, p, k, clamp(n, ROLL_LO, ROLL_HI), o.velocity()); o.audition(pp.stepSample(t, p, k), t, pp.stepNote(t, p, k)); return; }
    if (f === 'velocity') { const v = parseInt(raw, 10); if (Number.isFinite(v)) pp.setVelocity(t, p, k, v); else paintInspector(); return; }
    if (f === 'gate') { pp.setGate(t, p, k, +raw); return; }
    if (f === 'probability') { pp.setProbability(t, p, k, +raw); return; }
    if (f.startsWith('lock:')) {
      const key = f.slice(5);
      if (String(raw).trim() === '') { if (!pp.clearLaneStep(t, p, key, k)) paintInspector(); return; }
      const v = parseInt(raw, 10);
      if (!Number.isFinite(v)) { paintInspector(); return; }
      pp.setLaneValue(t, p, key, k, null, clamp(v, 0, 127));
      pp.commitLanes();
    }
  }
  insp.addEventListener('change', (e) => { const f = e.target.dataset?.f; if (f) setField(f, e.target.value); });
  insp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.dataset?.f && e.target.tagName === 'INPUT') { e.preventDefault(); e.target.blur(); } });
  insp.addEventListener('click', (e) => {
    const b = e.target.closest('.ri-tick');
    if (!b) return;
    c.microPress(o.track(), c.pattern(o.track()), o.sel(), +b.dataset.m);
  });
  // The wheel over a value: up or down one (Shift: ten, or an octave for the note), one option in a list.
  insp.addEventListener('wheel', (e) => {
    const i = e.target.closest('[data-f]');
    if (!i || i.dataset.f === 'step' && o.sel() == null) return;
    e.preventDefault();
    const d = e.deltaY < 0 ? 1 : -1;
    if (i.tagName === 'SELECT') { const at = clamp(i.selectedIndex + d, 0, i.options.length - 1); if (at === i.selectedIndex) return; i.selectedIndex = at; }
    else if (i.dataset.f === 'note') { const n = parseNote(i.value); if (n == null) return; i.value = nn(clamp(n + d * (e.shiftKey ? 12 : 1), ROLL_LO, ROLL_HI)); }
    else { const lo = +i.min, hi = +i.max, cur = i.value === '' ? (i.dataset.f.startsWith('lock:') ? 64 : lo) : +i.value; i.value = clamp(cur + d * (e.shiftKey ? 10 : 1), lo, hi); }
    setField(i.dataset.f, i.value);
  }, { passive: false });

  return { el: insp, paint: paintInspector };
}

export function tbtnOf(cls, text, title, fn) { const b = el('button', `btn small rg-tool ${cls}`, text); b.type = 'button'; b.title = title; b.addEventListener('click', fn); return b; }
