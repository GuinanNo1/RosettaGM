// TracksDECK TRACKS panel: the piano roll (Synth 1 / 2, MIDI 1 / 2) and the drum grid (Drum 1-4),
// shown instead of the 32 pads (TracksDECK 0.16). Not on the Circuit Tracks, which has no screen:
// a browser view of the same pattern data the pads edit (ProjectPlayer's edit methods), so a change
// in one shows in the other.
//
// Piano roll: one row per note (only the scale's notes unless Chromatic), one column per step (16,
// or 32 for longer patterns; steps outside the pattern shaded). Click an empty cell to add a note
// (drag right to make it longer), drag a note to move it, drag its right edge to change its length,
// click it to hear and choose it, double-click it to remove it, scroll the wheel over it for
// velocity. Lengths snap to whole steps (hold Shift for sixths). Shift-drag a note to move it in
// sixths of a step (its micro step, 0.18); Shift-click it for a box with its six micro steps.
// Drum grid: Drum 1-4 rows, each the pattern its track plays. Click an empty cell to add a hit, a
// hit to hear and choose it, double-click a hit to remove it; wheel for velocity. Hits with a sample
// of their own (a sample flip) are pink. Marks along a hit's foot show its micro steps (six per
// step). Shift-click a cell, or click a hit that has micro-step hits, for a box with them (0.18).
// Automation lane (0.20): under the roll or grid, on the same steps, one recorded knob at a time
// (chosen in the list): bars for the recorded values (thin ones for a knob recording's micro
// positions), a dashed line where the last value holds. Drag to draw a value per step (Shift: per
// sixth of a step), double-click a step to clear it.
// Editing tools (0.36, ported from RhythmDECK 0.6-0.7.5, js/rd/rgrid.js): a toolbar (undo / redo
// through ProjectPlayer's history, zoom with scroll bars), the chosen step (and note) outlined, a step
// inspector under the lane (every value of the chosen step: type, pick or wheel), arrow keys / Enter /
// Delete, and micro steps that work like hits (click hears and chooses one, double-click removes it,
// click on an empty sixth adds it). Double-clicks are detected in the press handlers: the repaint
// after the first press can keep the browser's dblclick from firing.
// Tracker (0.36, RhythmDECK 0.7, mock-up option C): one row per step of the chosen track, every value
// as text, with a mini grid of all eight tracks; same click rule, keys (↑↓ step, ←→ track), undo and
// inspector.
import { SCALES, CHROMATIC, inScale } from '../scales.js';
import { headFollower, headTrack } from './followhead.js?v=20261224f';
import { MACRO_DESTS, macroRows } from './params.js?v=20261114s';
const FULL_GATE = 6;   // one step, in sixths (as in project.js)

const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const nn = (n) => `${NAMES[((n % 12) + 12) % 12]}${Math.floor(n / 12) - 1}`;
const LOW = 24, HIGH = 108;      // C1 to C8: the rows the piano roll offers
const ROW_H = 13, KEY_W = 46, EDGE = 7;
const ZOOMS = [1, 1.5, 2, 3, 4];
const ZOOM_KEY = 'circuitgm-tracksdeck-zoom';
const TRK = ['Synth 1', 'Synth 2', 'MIDI 1', 'MIDI 2', 'Drum 1', 'Drum 2', 'Drum 3', 'Drum 4'];
const TRK_SHORT = ['S1', 'S2', 'M1', 'M2', 'D1', 'D2', 'D3', 'D4'];
const MIX_LANES = [['level', 'Level'], ['pan', 'Pan'], ['reverb_send', 'Reverb send'], ['delay_send', 'Delay send']];
const DRUM_LANES = [['pitch', 'Pitch'], ['decay', 'Decay'], ['distortion', 'Distortion'], ['eq', 'EQ'], ['reverb_send', 'Reverb send'], ['delay_send', 'Delay send'], ['level', 'Level'], ['pan', 'Pan']];
const SHORT = { pitch: 'Pitch', decay: 'Dec', distortion: 'Dist', eq: 'EQ', reverb_send: 'Rev', delay_send: 'Dly', level: 'Lvl', pan: 'Pan' };
for (let i = 1; i <= 8; i++) SHORT[`macro${i}`] = `M${i}`;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const pad3 = (n) => String(n).padStart(3, '0');
const gateText = (g) => `${Math.floor(g / 6) || ''}${g % 6 ? `${g >= 6 ? ' ' : ''}${g % 6}/6` : ''} step${g === 6 ? '' : 's'}`;
const probText = (v) => `${((v + 1) * 12.5).toString().replace(/\.0$/, '')}%`;
const valueText = (key, v) => (key === 'pan' ? (v === 64 ? 'centre' : v < 64 ? `L${64 - v}` : `R${v - 64}`) : String(v));
const isDrum = (t) => t >= 4;
// A note name (C4, C#4, C♯4, Db4) or a MIDI number, as MIDI; null when it can't be read.
function parseNote(text) {
  const s = String(text).trim();
  if (/^\d+$/.test(s)) return +s;
  const m = /^([a-gA-G])([#♯b♭]?)(-?\d)$/.exec(s);
  if (!m) return null;
  const base = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[m[1].toLowerCase()];
  return base + (m[2] === '#' || m[2] === '♯' ? 1 : m[2] ? -1 : 0) + (+m[3] + 1) * 12;
}

function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
export function tbtnOf(cls, text, title, fn) { const b = el('button', `btn small rg-tool ${cls}`, text); b.type = 'button'; b.title = title; b.addEventListener('click', fn); return b; }

// The lanes (recorded knobs) a track has, with labels: a synth's macros say what they control.
function laneListOf(o, t) {
  if (isDrum(t)) return DRUM_LANES.map(([key, label]) => ({ key, label }));
  const bytes = t < 2 ? o.pp().player?.synths?.[t]?.bytes : null;
  const macros = Array.from({ length: 8 }, (_, k) => {
    if (!bytes) return { key: `macro${k + 1}`, label: t < 2 ? `Macro ${k + 1}` : `Knob ${k + 1}` };
    const live = macroRows(bytes, k).filter((r) => r.dest && r.depth);
    const what = live.length ? `${MACRO_DESTS[live[0].dest]?.label ?? '?'}${live.length > 1 ? ` +${live.length - 1}` : ''}` : 'not assigned';
    return { key: `macro${k + 1}`, label: `Macro ${k + 1} · ${what}` };
  });
  return [...macros, ...MIX_LANES.map(([key, label]) => ({ key, label }))];
}

// o: { pp: () => ProjectPlayer, track: () => 0-7, selectTrack(t), pattern: (t) => index or null,
// velocity: () => 1-127, activeSample: (t) => slot, sampleName: (slot) => name, noteOn(n, v),
// noteOff(n), audition(slot, track), status(text), flash(text), scale: () => { root, type },
// octave(), sel: () => step or null, setSel(k) }
export function buildRoll(o) {
  const root = el('div', 'roll tgrid');
  root.hidden = true;
  const scroll = el('div', 'roll-scroll');
  const body = el('div', 'roll-body');
  const keys = el('div', 'roll-keys');
  const area = el('div', 'roll-area');
  const head = el('div', 'roll-head');
  area.append(head);
  body.append(keys, area);
  scroll.append(body);
  root.append(scroll);
  let view = null;       // what was last drawn: { kind, t, p, rows, n, sw, rh } (kind piano / drum / tracker)
  let mode = 'roll';     // 'roll' (piano roll or drum grid, by the track) or 'tracker'
  let drag = null;
  let selNote = null;    // piano roll / tracker: the chosen note of the chosen step ({ t, k, j })
  let curNote = null;    // piano roll: the row the keyboard cursor is on, on an empty step

  // ---- toolbar: undo / redo, zoom (scroll bars appear when zoomed in), the keys
  let zi = clamp(+(localStorage.getItem(ZOOM_KEY) ?? 0) || 0, 0, ZOOMS.length - 1);
  const zf = () => ZOOMS[zi];
  const undoB = tbtnOf('rg-undo', '↶ Undo', 'Undo the last edit (Ctrl+Z, or ⌘Z on a Mac)', () => undoRedo(false));
  const redoB = tbtnOf('rg-redo', '↷ Redo', 'Redo what was undone (Ctrl+Shift+Z or Ctrl+Y; ⌘⇧Z on a Mac)', () => undoRedo(true));
  const zOut = tbtnOf('rg-zout', '−', 'Zoom out', () => zoom(-1));
  const zIn = tbtnOf('rg-zin', '+', 'Zoom in: bigger steps and rows; scroll bars appear', () => zoom(1));
  const zFit = tbtnOf('rg-zfit', 'Fit', 'Back to the whole pattern in view (100%)', () => zoom(0));
  const zLab = el('span', 'rg-zlab');
  const help = el('span', 'rg-help');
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
    if (zi === 0) scroll.scrollLeft = 0;
    else if (fx) scroll.scrollLeft = fx * scroll.scrollWidth - scroll.clientWidth / 2;
    else if (o.sel() != null && view?.sw) scroll.scrollLeft = o.sel() * view.sw - scroll.clientWidth / 3;
    if (fy != null) scroll.scrollTop = fy * scroll.scrollHeight - scroll.clientHeight / 2;
    follow.zoomed();
    syncLane();
  }

  // ---- automation lane: a list of the track's lanes, then the lane on the roll's steps
  const laneSel = el('select', 'lane-sel');
  laneSel.setAttribute('aria-label', 'Automation lane');
  laneSel.title = 'Which recorded knob the lane shows and edits (• has values in this pattern)';
  const laneInfo = el('span', 'lane-info');
  const laneBar = el('div', 'lane-bar');
  const laneTitle = el('span', 'lane-title', 'Automation');
  laneBar.append(laneTitle, laneSel, laneInfo);
  const laneAxis = el('div', 'lane-axis');
  laneAxis.append(el('span', '', '127'), el('span', '', '0'));
  const laneArea = el('div', 'lane-area');
  const laneSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  laneSvg.setAttribute('class', 'lane-svg');
  const laneHead = el('div', 'roll-head lane-head');
  laneArea.append(laneSvg, laneHead);
  const laneScroll = el('div', 'lane-scroll');   // follows the roll's horizontal scroll (zoom)
  laneScroll.append(laneArea);
  const laneRow = el('div', 'lane-row');
  laneRow.append(laneAxis, laneScroll);
  const syncLane = () => { laneScroll.scrollLeft = scroll.scrollLeft; };
  scroll.addEventListener('scroll', syncLane);
  const follow = headFollower(root, scroll, KEY_W);
  const lane = el('div', 'lane');
  lane.append(laneBar, laneRow);
  root.append(lane);
  const LANE_H = 90;
  const chosen = new Map();   // track -> lane key chosen in the list
  let lv = null;              // the lane as drawn: { t, p, key, n, sw, per }
  let ldrag = null;

  const isLong = (set) => set.playbackEnd > 15 || set.playbackStart > 15;
  const range = (set) => [Math.min(set.playbackStart, set.playbackEnd), Math.max(set.playbackStart, set.playbackEnd)];
  const chosenJ = (t, k) => (selNote && selNote.t === t && selNote.k === k ? selNote.j : null);

  // ---- piano roll
  function rowsFor(sc) {
    const out = [];
    for (let n = HIGH; n >= LOW; n--) if (sc.type === CHROMATIC || inScale(n - sc.root, sc.type)) out.push(n);
    return out;
  }
  function paintPiano(t, p, keepScroll) {
    const pp = o.pp(), sc = o.scale();
    const set = pp.raw(t, p).settings;
    const n = isLong(set) ? 32 : 16;
    const rows = rowsFor(sc);
    const width = Math.max(200, root.clientWidth - KEY_W - 14) * zf();
    const sw = width / n, rh = Math.round(ROW_H * Math.min(zf(), 2));
    const changed = !view || view.kind !== 'piano' || view.t !== t || view.p !== p || view.rows.length !== rows.length;
    view = { kind: 'piano', t, p, rows, n, sw, rh, set };
    root.dataset.kind = 'piano';
    root.style.setProperty('--rh', `${rh}px`);
    body.style.height = `${rows.length * rh}px`;
    area.style.setProperty('--sw', `${sw}px`);
    area.style.width = `${width}px`;
    // Keys down the left: names on every C and the root; dark rows for black keys.
    keys.replaceChildren(...rows.map((note) => {
      const isRoot = ((note - sc.root) % 12 + 12) % 12 === 0;
      const k = el('div', `rk${[1, 3, 6, 8, 10].includes(note % 12) ? ' black' : ''}${isRoot ? ' root' : ''}`, isRoot || note % 12 === 0 ? nn(note) : '');
      k.dataset.note = note;
      k.title = nn(note);
      return k;
    }));
    // Rows and the shaded steps outside the pattern.
    const [lo, hi] = range(set);
    for (const c of [...area.children]) if (c !== head) c.remove();
    const shade = el('div', 'roll-shade');
    shade.style.background = `linear-gradient(to right, #0007 ${lo * sw}px, transparent ${lo * sw}px, transparent ${(hi + 1) * sw}px, #0007 ${(hi + 1) * sw}px)`;
    area.append(shade);
    rows.forEach((note, i) => { if ([1, 3, 6, 8, 10].includes(note % 12) && sc.type === CHROMATIC) { const r = el('div', 'roll-row black'); r.style.top = `${i * rh}px`; area.append(r); } });
    // The chosen step's column.
    const sel = o.sel();
    if (sel != null && sel < n) { const c = el('div', 'roll-selcol'); Object.assign(c.style, { left: `${sel * sw}px`, width: `${sw}px` }); area.append(c); }
    // Notes.
    const rowOf = new Map(rows.map((note, i) => [note, i]));
    const cj = sel != null ? chosenJ(t, sel) : null;
    for (let k = 0; k < n; k++) {
      for (const nt of pp.stepNotes(t, p, k)) {
        const r = rowOf.get(nt.note);
        if (r == null) continue;
        const d = el('div', `rnote${k < lo || k > hi ? ' out' : ''}${k === sel && (cj == null || cj === nt.j) ? ' chosen' : ''}`);
        const micro = (nt.delay % 6) / 6;
        Object.assign(d.style, { left: `${(k + micro) * sw}px`, top: `${r * rh}px`, width: `${Math.max(5, (nt.gate / 6) * sw - 1)}px`, opacity: String(0.45 + 0.55 * (nt.vel / 127)) });
        d.dataset.k = k; d.dataset.j = nt.j; d.dataset.note = nt.note; d.dataset.delay = nt.delay % 6;
        d.title = `${nn(nt.note)} · step ${k + 1}${nt.delay % 6 ? ` +${nt.delay % 6}/6` : ''} · ${gateText(nt.gate)} · velocity ${nt.vel}${nt.tie ? ' · tied' : ''}`;
        area.append(d);
      }
    }
    // The keyboard cursor on an empty step (Enter adds a note there).
    if (sel != null && sel < n && !pp.stepHas(t, p, sel)) {
      if (curNote == null || !rowOf.has(curNote)) curNote = rows.reduce((a, x) => (Math.abs(x - ((o.octave() + 1) * 12)) < Math.abs(a - ((o.octave() + 1) * 12)) ? x : a), rows[0]);
      const c = el('div', 'rcursor');
      Object.assign(c.style, { left: `${sel * sw}px`, top: `${rowOf.get(curNote) * rh}px`, width: `${sw - 1}px`, height: `${rh}px` });
      area.append(c);
    }
    if (changed && !keepScroll) {
      // Centre on the notes, or on the keyboard's octave.
      const notes = [...area.querySelectorAll('.rnote')].map((d) => +d.dataset.note);
      const mid = notes.length ? (Math.max(...notes) + Math.min(...notes)) / 2 : (o.octave() + 1) * 12 + 6;
      const r = rows.findIndex((x) => x <= mid);
      scroll.scrollTop = Math.max(0, (r < 0 ? rows.length : r) * rh - scroll.clientHeight / 2);
    }
  }

  // ---- drum grid
  function paintDrums() {
    const pp = o.pp();
    const pats = Array.from({ length: 8 }, (_, t) => o.pattern(t));
    const sets = pats.map((p, t) => (p == null ? null : pp.raw(t, p).settings));
    const n = sets.slice(4).some((s) => s && isLong(s)) ? 32 : 16;
    const width = Math.max(200, root.clientWidth - KEY_W - 14) * zf();
    const sw = width / n;
    const rh = Math.max(40, Math.floor((scroll.clientHeight - 2) / 4)) * (zf() > 1 ? Math.min(zf(), 2) : 1);
    view = { kind: 'drum', n, sw, rh, pats };
    root.dataset.kind = 'drum';
    body.style.height = `${rh * 4}px`;
    area.style.width = `${width}px`;
    area.style.setProperty('--sw', `${sw}px`);
    area.style.setProperty('--rh', `${rh}px`);
    const cur = o.track(), sel = o.sel();
    keys.replaceChildren(...[0, 1, 2, 3].map((i) => {
      const slot = o.activeSample(4 + i);
      const k = el('div', `dk${cur === 4 + i ? ' sel' : ''}`);
      k.style.height = `${rh}px`;
      k.dataset.t = 4 + i;
      k.append(el('b', '', `D${i + 1}`), el('span', '', `${pats[4 + i] == null ? '' : `P${pats[4 + i] + 1} · `}${pad3(slot + 1)}`));
      k.title = `Drum ${i + 1}: pattern ${pats[4 + i] == null ? '-' : pats[4 + i] + 1}, sample ${pad3(slot + 1)} ${o.sampleName(slot) || ''}. Click to choose the track.`;
      return k;
    }));
    for (const c of [...area.children]) if (c !== head) c.remove();
    [0, 1, 2, 3].forEach((i) => {
      const t = 4 + i, p = pats[t], set = sets[t];
      if (p == null) return;
      const [lo, hi] = range(set);
      const act = o.activeSample(t);
      for (let k = 0; k < n; k++) {
        const s = pp.raw(t, p).steps[k];
        const smp = pp.stepSample(t, p, k);
        const c = el('div', `dcell${k < lo || k > hi ? ' out' : ''}${k % 4 === 0 ? ' beat' : ''}${s.active ? ' on' : ''}${s.active && smp !== act ? ' flip' : ''}${cur === t ? ' sel' : ''}${cur === t && sel === k ? ' chosen' : ''}`, '');
        Object.assign(c.style, { left: `${k * sw + 1}px`, top: `${i * rh + 2}px`, width: `${sw - 2}px`, height: `${rh - 4}px` });
        if (s.active) c.style.opacity = String(0.5 + 0.5 * (s.velocity / 127));
        c.dataset.t = t; c.dataset.k = k;
        const mic = pp.stepMicro(t, p, k);
        const extra = s.active && (mic.filter(Boolean).length > 1 || !mic[0]);
        if (s.active) {
          const marks = el('span', 'dmicro');
          mic.forEach((on) => marks.append(el('i', on ? 'on' : '')));
          c.append(marks);
          if (extra) c.classList.add('multi');
          if (sw >= 54 && rh >= 30) c.append(el('span', 'dname', `${pad3(smp + 1)} ${o.sampleName(smp) || ''}`));
        }
        c.title = `Drum ${i + 1} · step ${k + 1}${s.active ? ` · ${pad3(smp + 1)} ${o.sampleName(smp) || ''}${smp !== act ? ' (its own sample)' : ''} · velocity ${s.velocity} · ${probText(s.probability)} · micro step${mic.filter(Boolean).length > 1 ? 's' : ''} ${mic.flatMap((on, m) => (on ? [m + 1] : [])).join(', ')} · click to hear and choose it, double-click to remove it` : ' · click to add a hit'}${extra ? ' · click to edit its micro steps' : ' · Shift-click for micro steps'}`;
        area.append(c);
      }
    });
  }

  // ---- a press on one micro step of a drum step (as hits in the grid): on an empty sixth it adds
  // it; on one that plays it is heard and chosen; a second press soon after removes it.
  let lastMicro = null, selMicro = null;
  function microPress(t, p, k, m) {
    const pp = o.pp();
    if (!isDrum(t)) {
      // A synth / MIDI step: its notes (or the chosen one) start on that sixth of the step.
      const notes = pp.stepNotes(t, p, k);
      if (!notes.length) return;
      const j = chosenJ(t, k);
      pp.setNoteDelay(t, p, k, j != null ? [j] : notes.map((x) => x.j), m);
      if (o.sel() !== k) o.setSel(k);
      paintPop();
      o.status(`Step ${k + 1}: ${j != null ? nn(notes.find((x) => x.j === j)?.note ?? 60) : 'its notes'} ${m ? `${m}/6 of a step late` : 'on the step'}`);
      return;
    }
    const mic = pp.stepMicro(t, p, k), now = performance.now();
    const again = lastMicro && lastMicro.t === t && lastMicro.p === p && lastMicro.k === k && lastMicro.m === m && now - lastMicro.at < 400;
    lastMicro = { t, p, k, m, at: now };
    selMicro = { t, p, k, m };
    if (mic[m] && !again) {
      if (o.sel() !== k) o.setSel(k); else paint(true);
      paintPop();
      o.audition(pp.stepSample(t, p, k), t);
      o.status(`${TRK[t]} step ${k + 1} · micro step ${m + 1}${m ? ` (+${m}/6)` : ''} · double-click removes it`);
      return;
    }
    if (again) lastMicro = null;
    const now2 = pp.toggleMicro(t, p, k, m, o.activeSample(t), o.velocity());
    if (o.sel() !== k) o.setSel(k);
    paintPop();
    if (now2[m]) { lastMicro = null; o.audition(pp.stepSample(t, p, k), t); }
    else { selMicro = null; o.flash(`${TRK[t]} step ${k + 1}: micro step ${m + 1} removed.`); }
  }
  const microChosen = (t, p, k, m) => !!selMicro && selMicro.t === t && selMicro.p === p && selMicro.k === k && selMicro.m === m;

  // ---- micro steps of a step: a small box over the grid (drums: the six hits; synths: where the
  // step's notes, or the chosen one, start)
  const pop = el('div', 'micropop');
  pop.hidden = true;
  root.append(pop);
  let popAt = null;   // { t, p, k }
  function openMicro(t, p, k, cell) {
    popAt = { t, p, k };
    const r = cell.getBoundingClientRect(), b = root.getBoundingClientRect();
    pop.style.left = `${Math.max(0, Math.min(b.width - 230, r.left - b.left))}px`;
    pop.hidden = false;
    paintPop();
    // Below the cell, or above it if the grid has no room below (the panel clips it).
    const h = pop.offsetHeight;
    pop.style.top = `${r.bottom - b.top + 2 + h <= b.height ? r.bottom - b.top + 2 : Math.max(0, r.top - b.top - h - 2)}px`;
  }
  function closeMicro() { pop.hidden = true; popAt = null; }
  function paintPop() {
    if (!popAt) return;
    const pp = o.pp(), { t, p, k } = popAt;
    if (!isDrum(t)) {
      const notes = pp.stepNotes(t, p, k), j = chosenJ(t, k), at = (notes.find((x) => x.j === j) ?? notes[0])?.delay % 6;
      pop.replaceChildren(
        el('span', 'mp-title', `${TRK[t]} · step ${k + 1}: ${j != null ? `${nn(notes.find((x) => x.j === j)?.note ?? 60)} starts` : 'its notes start'}`),
        ...Array.from({ length: 6 }, (_, m) => { const b = el('button', `mp-tick${m === at ? ' on' : ''}`, String(m + 1)); b.type = 'button'; b.dataset.m = m; b.title = m ? `${m}/6 of a step late` : 'On the step'; return b; }),
        Object.assign(el('button', 'mp-clear', 'Clear'), { type: 'button', title: 'Remove every note on this step', disabled: !notes.length }),
        Object.assign(el('button', 'mp-close', '×'), { type: 'button', title: 'Close (Esc)' }));
      return;
    }
    const mic = pp.stepMicro(t, p, k);
    pop.replaceChildren(
      el('span', 'mp-title', `${TRK[t]} · step ${k + 1}: micro steps`),
      ...mic.map((on, m) => { const b = el('button', `mp-tick${on ? ' on' : ''}${on && microChosen(t, p, k, m) ? ' cur' : ''}`, String(m + 1)); b.type = 'button'; b.dataset.m = m; b.title = m ? `Micro step ${m + 1}: ${m}/6 of a step late` : 'Micro step 1: on the step'; return b; }),
      Object.assign(el('button', 'mp-clear', 'Clear'), { type: 'button', title: 'Remove every hit on this step', disabled: !mic.some(Boolean) }),
      Object.assign(el('button', 'mp-close', '×'), { type: 'button', title: 'Close (Esc)' }));
  }
  pop.addEventListener('pointerdown', (e) => e.stopPropagation());
  pop.addEventListener('click', (e) => {
    if (!popAt) return;
    const pp = o.pp(), { t, p, k } = popAt;
    const b = e.target.closest('button');
    if (!b) return;
    if (b.classList.contains('mp-close')) { closeMicro(); return; }
    if (b.classList.contains('mp-clear')) { pp.clearStep(t, p, k); closeMicro(); return; }
    microPress(t, p, k, +b.dataset.m);
  });
  document.addEventListener('pointerdown', (e) => { if (popAt && !pop.contains(e.target) && !e.target.closest?.('.dcell, .rnote, .rt-row')) closeMicro(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && popAt) closeMicro(); });

  // ---- input
  const at = (e) => { const b = area.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
  let lastPress = null;   // the last press on a hit or note { key, at }: a second one soon after removes it
  const again = (key) => { const now = performance.now(), hit = lastPress && lastPress.key === key && now - lastPress.at < 400; lastPress = hit ? null : { key, at: now }; return hit; };
  keys.addEventListener('click', (e) => { const k = e.target.closest('.dk'); if (k) o.selectTrack(+k.dataset.t); });
  area.addEventListener('pointerdown', (e) => {
    if (!view || e.button !== 0) return;
    const pp = o.pp();
    e.preventDefault();
    if (view.kind === 'drum') {
      const c = e.target.closest('.dcell');
      if (!c) return;
      const t = +c.dataset.t, k = +c.dataset.k, p = o.pattern(t);
      if (t !== o.track()) o.selectTrack(t);
      o.setSel(k);
      // Micro steps: Shift-click, or a hit with micro-step hits (a click would lose them).
      if (e.shiftKey || c.classList.contains('multi')) { lastPress = null; openMicro(t, p, k, area.querySelector(`.dcell[data-t="${t}"][data-k="${k}"]`) ?? c); return; }
      // Ian's click rule: a click on an empty cell adds a hit; on a hit it plays and chooses it; a
      // double-click removes it.
      if (pp.stepHas(t, p, k)) {
        if (again(`d${t}:${k}`)) { closeMicro(); pp.clearStep(t, p, k); o.flash(`${TRK[t]} step ${k + 1}: hit removed.`); return; }
      } else { lastPress = null; pp.toggleHit(t, p, k, o.activeSample(t), o.velocity()); }
      o.audition(pp.stepSample(t, p, k), t);
      return;
    }
    const { t, p, rows, sw, rh } = view;
    const pos = at(e);
    const nd = e.target.closest('.rnote');
    if (nd) {
      const k = +nd.dataset.k, j = +nd.dataset.j;
      if (!e.shiftKey && again(`n${t}:${k}:${j}`)) { closeMicro(); pp.removeNote(t, p, k, j); if (selNote?.k === k && selNote.j === j) selNote = null; o.flash(`${nn(+nd.dataset.note)} removed from step ${k + 1}.`); return; }
      const r = nd.getBoundingClientRect();
      const resize = e.clientX > r.right - EDGE;
      drag = { mode: resize ? 'resize' : 'move', nd, k, j, note: +nd.dataset.note, delay: +(nd.dataset.delay ?? 0), x0: pos.x, y0: pos.y, w0: nd.offsetWidth, l0: nd.offsetLeft, moved: false, shift: e.shiftKey };
      selNote = { t, k, j };
      o.setSel(k);   // repaints after the drag (paint waits while one is on)
      if (!resize && t < 2) o.noteOn(drag.note, 100);
      area.classList.add(resize ? 'drag-size' : 'drag-move');   // the drag cursor shows only while dragging
    } else {
      const k = Math.floor(pos.x / sw), r = Math.floor(pos.y / rh);
      if (k < 0 || k >= view.n || r < 0 || r >= rows.length) return;
      lastPress = null;
      if (e.shiftKey) { o.setSel(k); if (pp.stepHas(t, p, k)) openMicro(t, p, k, area.querySelector(`.rnote[data-k="${k}"]`) ?? area); return; }
      const note = rows[r];
      const ghost = el('div', 'rnote ghost');
      Object.assign(ghost.style, { left: `${k * sw}px`, top: `${r * rh}px`, width: `${sw - 1}px` });
      area.append(ghost);
      drag = { mode: 'add', nd: ghost, k, note, x0: pos.x, gate: FULL_GATE, moved: false };
      if (t < 2) o.noteOn(note, o.velocity());
    }
    area.setPointerCapture(e.pointerId);
  });
  area.addEventListener('pointermove', (e) => {
    if (!drag) { hover(e); return; }
    const pos = at(e), { sw, rows, rh } = view;
    const dx = pos.x - drag.x0;
    if (Math.abs(dx) > 3 || Math.abs(pos.y - (drag.y0 ?? pos.y)) > 3) drag.moved = true;
    const snap = (g) => (e.shiftKey ? Math.round(g) : Math.max(6, Math.round(g / 6) * 6));
    if (drag.mode === 'add') {
      drag.gate = Math.max(6, Math.min(96, snap(((pos.x - drag.k * sw) / sw) * 6)));
      drag.nd.style.width = `${(drag.gate / 6) * sw - 1}px`;
      o.status(`${nn(drag.note)} · step ${drag.k + 1} · ${gateText(drag.gate)}`);
    } else if (drag.mode === 'resize') {
      drag.gate = Math.max(1, Math.min(96, snap(((drag.w0 + dx) / sw) * 6)));
      drag.nd.style.width = `${Math.max(5, (drag.gate / 6) * sw - 1)}px`;
      o.status(`${nn(drag.note)} · ${gateText(drag.gate)}`);
    } else if (drag.moved) {
      // Positions in sixths of a step: whole steps, keeping the note's micro step, or (Shift)
      // sixths, which moves its micro step (0-5) and its step.
      const from = drag.k * 6 + drag.delay;
      const to = e.shiftKey ? from + Math.round((dx / sw) * 6) : from + Math.round(dx / sw) * 6;
      const pos6 = Math.max(0, Math.min(view.n * 6 - 1, to));
      const dr = Math.round((pos.y - drag.y0) / rh);
      const r0 = rows.indexOf(drag.note);
      drag.toK = Math.floor(pos6 / 6);
      drag.toDelay = pos6 % 6;
      drag.toNote = rows[Math.max(0, Math.min(rows.length - 1, r0 + dr))];
      drag.nd.style.left = `${drag.l0 + ((pos6 - from) / 6) * sw}px`;
      drag.nd.style.top = `${rows.indexOf(drag.toNote) * rh}px`;
      o.status(`${nn(drag.toNote)} · step ${drag.toK + 1}${drag.toDelay ? ` +${drag.toDelay}/6` : ''}`);
    }
  });
  const end = () => {
    if (!drag) return;
    const d = drag, pp = o.pp(), { t, p } = view;
    drag = null;
    area.classList.remove('drag-move', 'drag-size');
    if (t < 2) o.noteOff(d.note);
    if (d.mode === 'add') {
      if (!pp.addNote(t, p, d.k, d.note, o.velocity(), d.gate)) { d.nd.remove(); o.flash(`Step ${d.k + 1} can't take ${nn(d.note)}: a step holds up to 6 notes, each once.`); paint(true); return; }
      const j = pp.stepNotes(t, p, d.k).find((x) => x.note === d.note)?.j;
      selNote = j == null ? null : { t, k: d.k, j };
      curNote = d.note;
      o.setSel(d.k);
    } else if (d.mode === 'resize') {
      if (d.gate != null) pp.setNoteGate(t, p, d.k, d.j, d.gate); else paint(true);
    } else if (!d.moved) {
      // A click on a note plays and chooses it (done on the press); Shift-click: its micro step.
      paint(true);
      if (d.shift) openMicro(t, p, d.k, area.querySelector(`.rnote[data-k="${d.k}"][data-j="${d.j}"]`) ?? d.nd);
    } else if (d.toK != null && (d.toK !== d.k || d.toNote !== d.note || d.toDelay !== d.delay)) {
      if (!pp.moveNote(t, p, d.k, d.j, d.toK, d.toNote, d.toDelay)) { o.flash(`Step ${d.toK + 1} can't take ${nn(d.toNote)}.`); paint(true); return; }
      const j = pp.stepNotes(t, p, d.toK).find((x) => x.note === d.toNote)?.j;
      selNote = j == null ? null : { t, k: d.toK, j };
      o.setSel(d.toK);
    } else paint(true);
  };
  area.addEventListener('pointerup', end);
  area.addEventListener('pointercancel', end);
  area.addEventListener('wheel', (e) => {
    const pp = o.pp();
    const nd = e.target.closest('.rnote:not(.ghost), .dcell.on');
    if (!nd || !view) return;
    e.preventDefault();
    const step = e.deltaY < 0 ? 8 : -8;
    if (view.kind === 'drum') {
      const t = +nd.dataset.t, k = +nd.dataset.k, p = o.pattern(t);
      pp.setHitVelocity(t, p, k, pp.raw(t, p).steps[k].velocity + step);
      o.status(`velocity ${pp.raw(t, p).steps[k].velocity}`);
    } else {
      const { t, p } = view, k = +nd.dataset.k, j = +nd.dataset.j;
      const v = pp.raw(t, p).steps[k].notes[j].velocity + step;
      pp.setNoteVelocity(t, p, k, j, v);
      o.status(`${nn(+nd.dataset.note)} · velocity ${clamp(v, 1, 127)}`);
    }
  }, { passive: false });
  // Hover: the note or hit under the pointer in the status strip.
  function hover(e) {
    const nd = e.target.closest('.rnote, .dcell');
    if (nd) { o.status(nd.title); return; }
    if (view?.kind === 'piano') {
      const pos = at(e), r = Math.floor(pos.y / view.rh), k = Math.floor(pos.x / view.sw);
      if (view.rows[r] != null && k >= 0 && k < view.n) { o.status(`${nn(view.rows[r])} · step ${k + 1}`); return; }
    }
    o.status('');
  }
  area.addEventListener('pointerleave', () => { if (!drag) o.status(''); });
  keys.addEventListener('pointerdown', (e) => {
    const k = e.target.closest('.rk');
    if (!k || o.track() > 1) return;
    const n = +k.dataset.note;
    o.noteOn(n, o.velocity());
    const up = () => { o.noteOff(n); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointerup', up);
  });

  // ---- tracker (mock-up option C): one row per step of the chosen track, every value as text,
  // with a mini grid of all eight tracks on the left (click a row to choose that track, a cell to
  // choose the track and step). The same click rule as the grid: a click on an empty row adds a hit
  // (a drum) or a note (the keyboard's octave, or the last note added), a click on a step plays and
  // chooses it, a double-click clears it, Shift-click for micro steps; the wheel over a value of the
  // chosen row changes it (Shift: tens, octaves, sixths). The step inspector underneath types and picks.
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
  const COLS_SYNTH = [['step', 'Step'], ['notes', 'Notes'], ['velocity', 'Vel'], ['gate', 'Gate'], ['probability', 'Prob'], ['micro', 'Micro'], ['locks', 'Locks']];
  const COLS_DRUM = [['step', 'Step'], ['sample', 'Sample'], ['velocity', 'Vel'], ['probability', 'Prob'], ['micro', 'Micro'], ['locks', 'Locks']];
  function lockSummary(t, p, k) {
    const pp = o.pp();
    return laneListOf(o, t).flatMap(({ key }) => {
      const locks = pp.laneLocks(t, p, key).filter(([pos]) => pos >= k - 1e-6 && pos < k + 1 - 1e-6);
      if (!locks.length) return [];
      return [`${SHORT[key]} ${valueText(key, locks[0][1])}${locks.length > 1 ? '…' : ''}`];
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
  // A synth step's micro step as six dots: those its notes start on.
  function synthMicro(notes) { const at = new Set(notes.map((x) => x.delay % 6)); return Array.from({ length: 6 }, (_, m) => at.has(m)); }
  function paintTracker() {
    const pp = o.pp(), t = o.track();
    const pats = Array.from({ length: 8 }, (_, i) => o.pattern(i));
    const sets = pats.map((q, i) => (q == null ? null : pp.raw(i, q).settings));
    const p = pats[t];
    if (p == null) { view = null; return; }
    const nAll = sets.some((x) => x && isLong(x)) ? 32 : 16, n = isLong(sets[t]) ? 32 : 16;
    view = { kind: 'tracker', t, p, n, sw: 0, rh: 0, pats };
    root.dataset.kind = 'tracker';
    // At 100% (Fit) the rows shrink so 16 steps fit in the pads' room; 17-32 scroll (they follow the play head).
    const fit = clamp(Math.floor((tblWrap.clientHeight - 4) / (n + 1)), 13, 22);
    const rh = zi === 0 ? fit : Math.round(22 * Math.min(zf(), 2));
    trk.style.setProperty('--trh', `${rh}px`);
    trk.style.setProperty('--trf', `${(zi === 0 ? (rh < 16 ? 0.62 : rh < 19 ? 0.68 : 0.74) : 0.74 * Math.min(zf(), 1.5)).toFixed(2)}rem`);
    const sel = o.sel();
    // mini grid
    miniGrid.style.setProperty('--mn', nAll);
    miniGrid.replaceChildren(...pats.flatMap((q, i) => {
      const lab = el('b', `rt-ml t${i + 1}${i === t ? ' cur' : ''}`, TRK_SHORT[i]);
      lab.dataset.t = i;
      lab.title = `${TRK[i]}${q == null ? '' : `, pattern ${q + 1}`}: click to choose it`;
      const [lo, hi] = q == null ? [0, -1] : range(sets[i]);
      const cells = Array.from({ length: nAll }, (_, k) => {
        const on = q != null && pp.stepHas(i, q, k);
        const c = el('i', `rt-mc t${i + 1}${on ? ' on' : ''}${k < lo || k > hi ? ' out' : ''}${i === t ? ' cur' : ''}${i === t && k === sel ? ' chosen' : ''}`);
        c.dataset.t = i; c.dataset.k = k;
        return c;
      });
      return [lab, ...cells];
    }));
    // table
    const drum = isDrum(t), cols = drum ? COLS_DRUM : COLS_SYNTH;
    const [lo, hi] = range(sets[t]), act = drum ? o.activeSample(t) : null;
    const head = el('div', 'rt-row rt-head');
    head.append(...cols.map(([c, l]) => el('span', `rt-c rt-${c}`, l)));
    const rows = Array.from({ length: n }, (_, k) => {
      const s = pp.raw(t, p).steps[k], on = pp.stepHas(t, p, k);
      const r = el('div', `rt-row${on ? ' on' : ''}${k % 4 === 0 ? ' beat' : ''}${k < lo || k > hi ? ' out' : ''}${k === sel ? ' chosen' : ''}`);
      r.dataset.k = k;
      const notes = drum ? [] : pp.stepNotes(t, p, k), cj = chosenJ(t, k);
      const mic = !on ? [false, false, false, false, false, false] : drum ? pp.stepMicro(t, p, k) : synthMicro(cj != null ? notes.filter((x) => x.j === cj) : notes);
      const micro = el('span', 'rt-c rt-micro');
      mic.forEach((m, i) => { const d = el('i', `${m ? 'on' : ''}${m && drum && microChosen(t, p, k, i) ? ' cur' : ''}`); d.dataset.m = i; d.title = i ? `Micro step ${i + 1}: ${i}/6 of a step late` : 'Micro step 1: on the step'; micro.append(d); });
      const step = el('span', 'rt-c rt-step', String(k + 1).padStart(2, '0'));
      if (!on) {
        r.append(step, el('span', `rt-c rt-${drum ? 'sample' : 'notes'}`, '---'), el('span', 'rt-c rt-velocity', '--'), ...(drum ? [] : [el('span', 'rt-c rt-gate', '--')]), el('span', 'rt-c rt-probability', '--'), micro, el('span', 'rt-c rt-locks', ''));
        r.title = `Step ${k + 1}: empty · click to add a ${drum ? 'hit' : 'note'}, Shift-click for micro steps`;
        return r;
      }
      if (drum) {
        const smp = pp.stepSample(t, p, k);
        r.append(step, el('span', `rt-c rt-sample${smp !== act ? ' flip' : ''}`, `${pad3(smp + 1)} ${o.sampleName(smp) || ''}${smp !== act ? ' ↺' : ''}`),
          el('span', 'rt-c rt-velocity', String(s.velocity)), el('span', 'rt-c rt-probability', probText(s.probability)), micro, el('span', 'rt-c rt-locks', lockSummary(t, p, k) || '·'));
        r.title = `Step ${k + 1}: ${pad3(smp + 1)} ${o.sampleName(smp) || ''}${smp !== act ? ' (a sample flip)' : ''} · click to hear and choose it, double-click to remove it, wheel over a value to change it, Shift-click for micro steps`;
        return r;
      }
      const ns = el('span', 'rt-c rt-notes');
      notes.forEach((x, i) => { if (i) ns.append(' '); const b = el('b', x.j === cj ? 'cur' : '', nn(x.note)); b.dataset.j = x.j; ns.append(b); });
      const one = notes.find((x) => x.j === cj) ?? notes[0];
      const vels = new Set(notes.map((x) => x.vel)), gates = new Set(notes.map((x) => x.gate));
      r.append(step, ns, el('span', 'rt-c rt-velocity', cj != null || vels.size === 1 ? String(one.vel) : `${Math.min(...vels)}-${Math.max(...vels)}`),
        el('span', 'rt-c rt-gate', `${(cj != null || gates.size === 1 ? gateText(one.gate) : gateText(Math.max(...gates))).replace(/ steps?$/, '')}${one.tie ? '⌒' : ''}`),
        el('span', 'rt-c rt-probability', probText(s.probability)), micro, el('span', 'rt-c rt-locks', lockSummary(t, p, k) || '·'));
      r.title = `Step ${k + 1}: ${notes.map((x) => nn(x.note)).join(' ')} · click to hear and choose it (a note name chooses that note), double-click to clear the step, wheel over a value to change it, Shift-click for micro steps`;
      return r;
    });
    tbl.replaceChildren(head, ...rows);
    tbl.dataset.trk = t;
    tbl.dataset.kind = drum ? 'drum' : 'synth';
  }
  miniGrid.addEventListener('pointerdown', (e) => {
    const c = e.target.closest('[data-t]');
    if (!c || e.button !== 0) return;
    e.preventDefault();
    const t = +c.dataset.t;
    if (t !== o.track()) o.selectTrack(t);
    if (c.dataset.k != null && +c.dataset.k < (view?.n ?? 16)) { o.setSel(+c.dataset.k); showStep(+c.dataset.k); }
  });
  // The note a click on an empty synth row adds: the last one added or chosen, or the keyboard's C.
  const newNote = () => curNote ?? (o.octave() + 1) * 12;
  tbl.addEventListener('pointerdown', (e) => {
    const r = e.target.closest('.rt-row:not(.rt-head)');
    if (!r || !view || e.button !== 0) return;
    e.preventDefault();
    const pp = o.pp(), { t, p } = view, k = +r.dataset.k;
    const dot = e.target.closest('.rt-micro i');
    if (dot && !e.shiftKey && (isDrum(t) || pp.stepHas(t, p, k))) { lastPress = null; microPress(t, p, k, +dot.dataset.m); return; }
    if (e.shiftKey) { o.setSel(k); if (pp.stepHas(t, p, k) || isDrum(t)) openMicro(t, p, k, tbl.querySelector(`.rt-row[data-k="${k}"]`) ?? r); return; }
    const nb = e.target.closest('.rt-notes b');
    if (pp.stepHas(t, p, k)) {
      if (again(`r${t}:${k}`)) { closeMicro(); pp.clearStep(t, p, k); if (selNote?.k === k) selNote = null; o.flash(`${TRK[t]} step ${k + 1}: cleared.`); return; }
      if (!isDrum(t)) selNote = nb ? { t, k, j: +nb.dataset.j } : (selNote?.t === t && selNote.k === k ? selNote : null);
      o.setSel(k);
    } else {
      lastPress = null;
      if (isDrum(t)) pp.toggleHit(t, p, k, o.activeSample(t), o.velocity());
      else { const n = newNote(); if (pp.addNote(t, p, k, n, o.velocity())) selNote = { t, k, j: pp.stepNotes(t, p, k).find((x) => x.note === n)?.j ?? 0 }; }
      o.setSel(k);
    }
    hear(t, p, k);
  });
  // Hear a step: a drum's sample, or a synth step's notes (the chosen one only, when there is one).
  function hear(t, p, k) {
    const pp = o.pp();
    if (isDrum(t)) { if (pp.stepHas(t, p, k)) o.audition(pp.stepSample(t, p, k), t); return; }
    if (t > 1) return;
    const cj = chosenJ(t, k), notes = pp.stepNotes(t, p, k).filter((x) => cj == null || x.j === cj);
    for (const x of notes) o.noteOn(x.note, x.vel);
    if (notes.length) setTimeout(() => { for (const x of notes) o.noteOff(x.note); }, 280);
  }
  tbl.addEventListener('wheel', (e) => {
    // Only the chosen row's values change with the wheel: elsewhere it scrolls the list.
    const c = e.target.closest('.rt-row.on.chosen .rt-c');
    if (!c || !view) return;
    const col = ['notes', 'sample', 'velocity', 'gate', 'probability'].find((x) => c.classList.contains(`rt-${x}`));
    if (!col) return;
    e.preventDefault();
    const pp = o.pp(), { t, p } = view, k = +c.parentElement.dataset.k, s = pp.raw(t, p).steps[k], d = e.deltaY < 0 ? 1 : -1;
    const notes = isDrum(t) ? [] : pp.stepNotes(t, p, k), cj = chosenJ(t, k), one = notes.find((x) => x.j === cj) ?? notes[0];
    let txt = '';
    if (col === 'velocity') {
      if (isDrum(t)) { pp.setVelocity(t, p, k, s.velocity + d * (e.shiftKey ? 10 : 1)); txt = `velocity ${pp.raw(t, p).steps[k].velocity}`; }
      else if (cj != null) { pp.setNoteVelocity(t, p, k, cj, one.vel + d * (e.shiftKey ? 10 : 1)); txt = `velocity ${clamp(one.vel + d * (e.shiftKey ? 10 : 1), 1, 127)}`; }
      else { pp.setVelocity(t, p, k, one.vel + d * (e.shiftKey ? 10 : 1)); txt = `velocity ${clamp(one.vel + d * (e.shiftKey ? 10 : 1), 1, 127)}`; }
    } else if (col === 'gate') {
      const g = e.shiftKey ? one.gate + d : Math.max(6, (Math.round(one.gate / 6) + d) * 6);
      if (cj != null) pp.setNoteGate(t, p, k, cj, g); else pp.setGate(t, p, k, g);
      txt = `gate ${gateText(clamp(g, 1, 96))}`;
    } else if (col === 'probability') { pp.setProbability(t, p, k, s.probability + d); txt = probText(pp.raw(t, p).steps[k].probability); }
    else if (col === 'notes') {
      // The chosen note (or the first) a scale step up or down (Shift: an octave).
      const rows = rowsFor(o.scale()).slice().reverse(), i = rows.indexOf(one.note);
      const to = e.shiftKey ? one.note + d * 12 : rows[clamp((i < 0 ? rows.findIndex((x) => x >= one.note) : i) + d, 0, rows.length - 1)];
      if (to != null && to !== one.note && pp.moveNote(t, p, k, one.j, k, clamp(to, LOW, HIGH))) {
        selNote = { t, k, j: pp.stepNotes(t, p, k).find((x) => x.note === clamp(to, LOW, HIGH))?.j ?? one.j };
        curNote = clamp(to, LOW, HIGH);
        hear(t, p, k);
      }
      txt = nn(clamp(to ?? one.note, LOW, HIGH));
    } else { const slot = (pp.stepSample(t, p, k) + d + 128) % 128; pp.flipStep(t, p, k, slot, o.velocity(), { keep: true }); o.audition(slot, t); txt = `${pad3(slot + 1)} ${o.sampleName(slot) || ''}`; }
    if (o.sel() !== k) o.setSel(k);
    o.status(`Step ${k + 1} · ${txt}`);
  }, { passive: false });
  tbl.addEventListener('pointermove', (e) => { const r = e.target.closest('.rt-row:not(.rt-head)'); o.status(r ? r.title : ''); });
  tbl.addEventListener('pointerleave', () => o.status(''));

  // ---- automation lane
  const laneList = (t) => laneListOf(o, t);
  // The track and pattern the lane follows: the piano roll's, or the selected drum's.
  function laneTarget() {
    if (!view) return null;
    if (view.kind === 'piano') return { t: view.t, p: view.p };
    const t = o.track();
    const p = view.pats[t];
    return p == null || !isDrum(t) ? null : { t, p };
  }
  function paintLane() {
    const pp = o.pp(), tg = laneTarget();
    lane.hidden = !tg;
    if (!tg) { lv = null; return; }
    const { t, p } = tg, { n, sw } = view;
    const list = laneList(t);
    let key = chosen.get(t);
    if (!list.some((x) => x.key === key)) {
      // Default: the first macro (or drum lane) with values in this pattern, else the first lane.
      key = (list.find((x) => pp.laneHasData(t, p, x.key)) ?? list[0]).key;
    }
    laneSel.replaceChildren(...list.map((x) => {
      const opt = el('option', '', `${pp.laneHasData(t, p, x.key) ? '• ' : ''}${x.label}`);
      opt.value = x.key;
      return opt;
    }));
    laneSel.value = key;
    const per = pp.lanePositions(t, p);
    lv = { t, p, key, n, sw, per };
    laneTitle.textContent = `${view.kind === 'drum' ? `Drum ${t - 3} · ` : ''}Pattern ${p + 1} · Automation`;   // the pattern shown (Ian, 19 Dec)
    const w = n * sw;
    laneArea.style.width = `${w}px`;
    laneArea.style.height = `${LANE_H}px`;
    laneArea.style.setProperty('--sw', `${sw}px`);
    laneSvg.setAttribute('viewBox', `0 0 ${w} ${LANE_H}`);
    laneSvg.setAttribute('width', w);
    laneSvg.setAttribute('height', LANE_H);
    const y = (v) => LANE_H - 1 - (v / 127) * (LANE_H - 3);
    const locks = pp.laneLocks(t, p, key).filter(([pos]) => pos < n);
    const [lo, hi] = range(pp.raw(t, p).settings);
    let svg = `<rect class="lane-out" x="0" y="0" width="${lo * sw}" height="${LANE_H}"/><rect class="lane-out" x="${(hi + 1) * sw}" y="0" width="${Math.max(0, w - (hi + 1) * sw)}" height="${LANE_H}"/>`;
    if (key === 'pan' || key === 'pitch') svg += `<line class="lane-mid" x1="0" x2="${w}" y1="${y(64)}" y2="${y(64)}"/>`;
    const ends = [];
    locks.forEach(([pos, v], i) => {
      const step = Math.floor(pos + 1e-9);
      const next = locks[i + 1]?.[0];
      // A bar to the next value on the same step, or to the step's end.
      const endPos = next != null && next < step + 1 - 1e-9 ? next : step + 1;
      const x0 = pos * sw, x1 = endPos * sw;
      const bw = Math.max(2, x1 - x0 - (endPos === step + 1 ? 2 : 0.5));
      svg += `<rect class="lane-bar-v${pos !== step ? ' micro' : ''}" x="${x0 + (pos === step ? 1 : 0)}" y="${y(v)}" width="${bw}" height="${LANE_H - y(v)}" rx="${pos === step ? 2 : 0}"><title>Step ${step + 1}${pos !== step ? ` + ${Math.round((pos - step) * per)}/${per}` : ''}: ${valueText(key, v)}</title></rect>`;
      ends.push([x0 + bw + (pos === step ? 1 : 0), v, next]);
    });
    // Where the last value holds: to the next value, and from the pattern's start (it loops) to the first.
    ends.forEach(([x, v, next]) => {
      const x2 = next != null ? next * sw : w;
      if (x2 - x > 1) svg += `<line class="lane-hold" x1="${x}" x2="${x2}" y1="${y(v)}" y2="${y(v)}"/>`;
    });
    if (locks.length && locks[0][0] * sw > 1) svg += `<line class="lane-hold wrap" x1="0" x2="${locks[0][0] * sw}" y1="${y(locks.at(-1)[1])}" y2="${y(locks.at(-1)[1])}"/>`;
    laneSvg.innerHTML = svg;
    const label = list.find((x) => x.key === key)?.label ?? key;
    laneInfo.textContent = locks.length ? '' : 'Nothing recorded: drag to draw';
    lane.dataset.trk = t;
    laneArea.title = `${label}: drag to draw a value on each step (hold Shift for sixths of a step), double-click a step to clear it`;
  }
  laneSel.addEventListener('change', () => { if (lv) { chosen.set(lv.t, laneSel.value); paintLane(); } });
  const laneAt = (e) => {
    const b = laneArea.getBoundingClientRect();
    const x = Math.max(0, Math.min(b.width - 0.01, e.clientX - b.left));
    const v = Math.round((1 - (e.clientY - b.top - 1) / (LANE_H - 3)) * 127);
    return { x, v: Math.max(0, Math.min(127, v)) };
  };
  // A cell is a step (whole-step drawing) or a sixth of one (Shift): its index in sixths or steps.
  function drawCell(e, sixths) {
    const { x, v } = laneAt(e);
    const c = sixths ? Math.floor((x / lv.sw) * 6) : Math.floor(x / lv.sw);
    return { c: Math.min(c, (sixths ? lv.n * 6 : lv.n) - 1), v };
  }
  function putCell(c, v, sixths) {
    const { t, p, key } = lv;
    if (sixths) o.pp().setLaneValue(t, p, key, Math.floor(c / 6), c % 6, v);
    else o.pp().setLaneValue(t, p, key, c, null, v);
  }
  let lastLane = null;   // the last press in the lane { k, key, at }: a second one soon after clears the step
  laneArea.addEventListener('pointerdown', (e) => {
    if (!lv || e.button !== 0) return;
    e.preventDefault();
    const sixths = e.shiftKey;
    const k0 = Math.floor(laneAt(e).x / lv.sw), now = performance.now();
    if (!sixths && lastLane && lastLane.k === k0 && lastLane.key === lv.key && now - lastLane.at < 400) {
      lastLane = null;
      if (o.pp().clearLaneStep(lv.t, lv.p, lv.key, k0)) o.flash(`Step ${k0 + 1}: ${laneSel.selectedOptions[0]?.textContent.replace(/^• /, '').split(' · ')[0]} cleared.`);
      return;
    }
    lastLane = { k: k0, key: lv.key, at: now };
    const { c, v } = drawCell(e, sixths);
    ldrag = { sixths, c, v, any: true };
    putCell(c, v, sixths);
    laneStatus(c, v, sixths);
    paintLane();
    laneArea.setPointerCapture(e.pointerId);
  });
  laneArea.addEventListener('pointermove', (e) => {
    if (!lv) return;
    if (!ldrag) {
      const { x, v } = laneAt(e);
      const k = Math.floor(x / lv.sw);
      const here = o.pp().laneLocks(lv.t, lv.p, lv.key).filter(([pos]) => pos >= k && pos < k + 1);
      o.status(`${laneSel.selectedOptions[0]?.textContent.replace(/^• /, '') ?? ''} · step ${k + 1}${here.length ? ` · ${here.map(([, x2]) => valueText(lv.key, x2)).join(' → ')}` : ''} · pointer ${valueText(lv.key, v)}`);
      return;
    }
    const { c, v } = drawCell(e, ldrag.sixths);
    if (c === ldrag.c && v === ldrag.v) return;
    // Fill every cell passed since the last one, on a straight line between the two values.
    const span = Math.abs(c - ldrag.c);
    for (let i = 1; i <= span; i++) {
      const ci = ldrag.c + Math.sign(c - ldrag.c) * i;
      putCell(ci, ldrag.v + ((v - ldrag.v) * i) / span, ldrag.sixths);
    }
    if (!span) putCell(c, v, ldrag.sixths);
    ldrag.c = c; ldrag.v = v;
    laneStatus(c, v, ldrag.sixths);
    paintLane();
  });
  function laneStatus(c, v, sixths) {
    const k = sixths ? Math.floor(c / 6) : c;
    o.status(`${laneSel.selectedOptions[0]?.textContent.replace(/^• /, '') ?? ''} · step ${k + 1}${sixths && c % 6 ? ` +${c % 6}/6` : ''} · ${valueText(lv.key, v)}`);
  }
  const laneEnd = () => {
    if (!ldrag) return;
    ldrag = null;
    o.pp().commitLanes();
  };
  laneArea.addEventListener('pointerup', laneEnd);
  laneArea.addEventListener('pointercancel', laneEnd);
  laneArea.addEventListener('pointerleave', () => { if (!ldrag) o.status(''); });

  // ---- the step inspector under the lane
  const inspector = buildInspector({
    o, pattern: (t) => (view?.kind === 'piano' ? (t === view.t ? view.p : null) : view?.pats?.[t] ?? null), n: () => view?.n ?? 16,
    moveSel: (d) => moveSel(d), addOrRemove: () => addOrRemove(), showStep: (k) => showStep(k),
    microPress: (...a) => microPress(...a), microChosen: (...a) => microChosen(...a),
    selNote: () => selNote, setSelNote: (x) => { selNote = x; paint(true); }, newNote, setCurNote: (n) => { curNote = n; },
  });
  root.append(inspector.el);

  // ---- arrow keys: ←→ the chosen step, ↑↓ the drum (drum grid) or the chosen note (piano roll; Shift:
  // an octave), in the tracker ↑↓ the step and ←→ the track; Enter adds or removes, Delete removes.
  function showStep(k) {
    if (!view) return;
    if (view.kind === 'tracker') { showRow(k); return; }
    const x = k * view.sw, w = scroll.clientWidth - KEY_W;
    if (x < scroll.scrollLeft) scroll.scrollLeft = x;
    else if (x + view.sw > scroll.scrollLeft + w) scroll.scrollLeft = x + view.sw - w;
  }
  function showNote(note) {
    if (view?.kind !== 'piano') return;
    const r = view.rows.indexOf(note);
    if (r < 0) return;
    const y = r * view.rh;
    if (y < scroll.scrollTop) scroll.scrollTop = y - view.rh;
    else if (y + view.rh > scroll.scrollTop + scroll.clientHeight) scroll.scrollTop = y + 2 * view.rh - scroll.clientHeight;
  }
  function moveSel(d) {
    if (!view) return;
    const k = o.sel() == null || o.sel() >= view.n ? (d > 0 ? 0 : view.n - 1) : (o.sel() + d + view.n) % view.n;
    selNote = null;
    o.setSel(k);
    showStep(k);
  }
  // Enter: a drum step's hit on or off; a synth step: the cursor's note (piano roll) or the chosen
  // note (tracker) on or off, or a note added on an empty step.
  function addOrRemove() {
    const pp = o.pp(), t = o.track(), p = inspector.pattern(t), k = o.sel();
    if (p == null || k == null) return;
    if (isDrum(t)) {
      if (pp.stepHas(t, p, k)) { closeMicro(); pp.clearStep(t, p, k); o.flash(`${TRK[t]} step ${k + 1}: hit removed.`); return; }
      pp.toggleHit(t, p, k, o.activeSample(t), o.velocity());
      o.audition(pp.stepSample(t, p, k), t);
      return;
    }
    const notes = pp.stepNotes(t, p, k), cj = chosenJ(t, k);
    if (notes.length && (cj != null || view?.kind !== 'piano')) {
      if (cj != null) { const x = notes.find((y) => y.j === cj); pp.removeNote(t, p, k, cj); selNote = null; o.flash(`${nn(x?.note ?? 60)} removed from step ${k + 1}.`); }
      else { pp.clearStep(t, p, k); o.flash(`${TRK[t]} step ${k + 1}: cleared.`); }
      return;
    }
    const n = curNote ?? newNote(), had = notes.find((x) => x.note === n);
    if (had) { pp.removeNote(t, p, k, had.j); o.flash(`${nn(n)} removed from step ${k + 1}.`); return; }
    if (!pp.addNote(t, p, k, n, o.velocity())) { o.flash(`Step ${k + 1} can't take ${nn(n)}: a step holds up to 6 notes, each once.`); return; }
    selNote = { t, k, j: pp.stepNotes(t, p, k).find((x) => x.note === n)?.j ?? 0 };
    o.setSel(k);
    hear(t, p, k);
  }
  document.addEventListener('keydown', (e) => {
    if (root.hidden || !view || !o.pp()?.loaded) return;
    const tag = e.target.tagName ?? '';
    const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(tag) || e.target.isContentEditable || e.target.getAttribute?.('role') === 'slider';
    if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
    const pp = o.pp(), t = o.track(), p = inspector.pattern(t);
    if (view.kind === 'tracker' && e.key.startsWith('Arrow')) {
      e.preventDefault();
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') moveSel(e.key === 'ArrowUp' ? -1 : 1);
      else { const nt = clamp(t + (e.key === 'ArrowLeft' ? -1 : 1), 0, 7); if (nt !== t) { selNote = null; o.selectTrack(nt); } }
      return;
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); moveSel(e.key === 'ArrowLeft' ? -1 : 1); return; }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const d = e.key === 'ArrowUp' ? 1 : -1;
      if (view.kind === 'drum') { const nt = clamp(t - d, 4, 7); if (nt !== t) o.selectTrack(nt); return; }
      const k = o.sel(), rows = view.rows;
      const stepRow = (n) => { const i = rows.indexOf(n); return e.shiftKey ? clamp(n + d * 12, LOW, HIGH) : rows[clamp((i < 0 ? 0 : i) - d, 0, rows.length - 1)]; };
      const cj = k != null ? chosenJ(t, k) : null, notes = k != null && p != null ? pp.stepNotes(t, p, k) : [];
      const one = notes.find((x) => x.j === cj);
      if (one) {
        const to = stepRow(one.note);
        if (to !== one.note && pp.moveNote(t, p, k, one.j, k, to)) { selNote = { t, k, j: pp.stepNotes(t, p, k).find((x) => x.note === to)?.j ?? one.j }; curNote = to; hear(t, p, k); showNote(to); paint(true); }
      } else { curNote = stepRow(curNote ?? newNote()); paint(true); showNote(curNote); o.status(`Cursor ${nn(curNote)}${k != null ? ` · step ${k + 1}` : ''}`); }
      return;
    }
    if (e.key === 'Enter' && tag !== 'BUTTON' && tag !== 'A') { e.preventDefault(); addOrRemove(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && p != null && o.sel() != null && pp.stepHas(t, p, o.sel())) {
      e.preventDefault();
      const k = o.sel(), cj = chosenJ(t, k);
      if (!isDrum(t) && cj != null) { pp.removeNote(t, p, k, cj); selNote = null; o.flash(`Note removed from step ${k + 1}.`); }
      else { closeMicro(); pp.clearStep(t, p, k); o.flash(`${TRK[t]} step ${k + 1}: cleared.`); }
    }
  });

  // ---- drawing
  function paint(keepScroll = false) {
    if (root.hidden || drag || ldrag) return;
    const pp = o.pp();
    const t = o.track();
    if (!pp?.loaded) { view = null; lv = null; lane.hidden = true; inspector.el.hidden = true; for (const c of [...area.children]) if (c !== head) c.remove(); keys.replaceChildren(); return; }
    if (selNote && (selNote.t !== t || selNote.k !== o.sel())) selNote = null;
    root.dataset.trk = t;
    const tracker = mode === 'tracker';
    scroll.hidden = tracker;
    trk.hidden = !tracker;
    lane.hidden = tracker;   // before the grid measures its height
    if (tracker) paintTracker();
    else if (isDrum(t)) paintDrums();
    else { const p = o.pattern(t); if (p != null) paintPiano(t, p, keepScroll); else view = null; }
    if (!view) { lane.hidden = true; inspector.el.hidden = true; return; }
    if (!tracker) { paintLane(); syncLane(); }
    inspector.paint();
    undoB.disabled = !pp.canUndo;
    redoB.disabled = !pp.canRedo;
    zOut.disabled = zi === 0;
    zIn.disabled = zi === ZOOMS.length - 1;
    zLab.textContent = `${Math.round(zf() * 100)}%`;
    help.textContent = tracker ? '↑↓ step · ←→ track · Enter add or remove · Del remove · wheel a value on the chosen row'
      : view.kind === 'piano' ? '←→ step · ↑↓ note (Shift: octave) · Enter add or remove · Del remove' : '←→ step · ↑↓ drum · Enter add or remove · Del remove';
  }
  // The play head: the step each track is on (pos.tracks[t].step), drawn for the track shown.
  function playhead(pos) {
    if (!pos) follow.release();
    if (root.hidden || !view) { head.hidden = true; laneHead.hidden = true; return; }
    if (view.kind === 'tracker') {
      const tp = pos?.tracks?.[view.t], here = tp && tp.step != null && tp.pattern === view.p ? tp.step : null;
      tbl.querySelectorAll('.rt-row.play').forEach((r) => { if (+r.dataset.k !== here) r.classList.remove('play'); });
      if (here != null) { tbl.querySelector(`.rt-row[data-k="${here}"]`)?.classList.add('play'); showRow(here); }   // the list follows the play head
      miniGrid.querySelectorAll('.rt-mc.play').forEach((c) => c.classList.remove('play'));
      view.pats.forEach((q, t) => { const x = pos?.tracks?.[t]; if (x && x.step != null && x.pattern === q) miniGrid.querySelector(`.rt-mc[data-t="${t}"][data-k="${x.step}"]`)?.classList.add('play'); });
      return;
    }
    const t = view.kind === 'drum' ? o.track() : view.t;
    const tp = pos?.tracks?.[t];
    if (pos) {
      const at = (i, p) => { const x = pos.tracks?.[i]; return { step: x && x.step != null && x.pattern === p ? x.step : null, long: p != null && isLong(o.pp().raw(i, p).settings) }; };
      follow.head((view.kind === 'piano' ? at(t, view.p) : headTrack([4, 5, 6, 7].map((i) => at(i, view.pats[i])), t - 4))?.step ?? null, view.sw);
    }
    const p = view.kind === 'piano' ? view.p : view.pats[t];
    if (!tp || tp.step == null || tp.pattern !== p) { head.hidden = true; laneHead.hidden = true; return; }
    head.hidden = false;
    head.style.left = `${tp.step * view.sw}px`;
    head.style.width = `${view.sw}px`;
    laneHead.hidden = !lv || tp.pattern !== lv.p;
    laneHead.style.left = head.style.left;
    laneHead.style.width = head.style.width;
  }
  // ▼ ▲: scroll the piano roll by an octave.
  function scrollOctave(dir) {
    if (view?.kind !== 'piano') return;
    const per = o.scale().type === CHROMATIC ? 12 : SCALES[o.scale().type].steps.length;
    scroll.scrollTop -= dir * per * view.rh;
  }
  return {
    el: root, paint, playhead, scrollOctave, undoRedo,
    get kind() { return view?.kind; }, get mode() { return mode; },
    setMode: (m) => { mode = m === 'tracker' ? 'tracker' : 'roll'; view = null; closeMicro(); },
    get lane() { return lv && { ...lv }; }, chooseLane: (key) => { if (lv) { chosen.set(lv.t, key); paintLane(); } },
  };
}

// ---- step inspector: every value of the chosen step, to type, wheel or pick. Used under the roll /
// grid / tracker and under the pads in the step views (panel.js).
// c: { o (as buildRoll's), pattern(t), n(), moveSel(d), addOrRemove(), showStep(k), microPress(t, p, k, m),
// microChosen(t, p, k, m), selNote() -> { t, k, j } or null, setSelNote(x), newNote(), setCurNote(n) }
export function buildInspector(c) {
  const o = c.o;
  const insp = el('div', 'rg-insp');
  const field = (f, label, input, title) => { const w = el('label', 'ri-f'); w.append(el('span', '', label), input); input.dataset.f = f; if (title) w.title = title; return w; };
  const num = (v, lo, hi) => { const i = el('input', 'ri-v'); i.type = 'number'; i.min = lo; i.max = hi; i.value = v; return i; };
  const pick = (opts, v) => { const sl = el('select', 'ri-v'); opts.forEach(([val, text]) => { const op = el('option', '', text); op.value = val; sl.append(op); }); sl.value = String(v); return sl; };
  const cjOf = (t, k) => { const x = c.selNote?.(); return x && x.t === t && x.k === k ? x.j : null; };
  function paintInspector() {
    const pp = o.pp(), t = o.track(), p = c.pattern(t);
    insp.hidden = p == null || !pp?.loaded;
    if (insp.hidden) return;
    const focus = insp.contains(document.activeElement) ? document.activeElement.dataset.f : null;
    const k = o.sel() != null && o.sel() < c.n() ? o.sel() : null;
    insp.dataset.trk = t;
    const r1 = el('div', 'ri-row'), r2 = el('div', 'ri-row');
    const prev = tbtnOf('ri-prev', '◀', 'Previous step (←)', () => c.moveSel(-1)), next = tbtnOf('ri-next', '▶', 'Next step (→)', () => c.moveSel(1));
    r1.append(el('b', 'ri-trk', TRK[t]), field('step', 'Step', num(k == null ? '' : k + 1, 1, c.n()), 'The chosen step: type a number, or use ◀ ▶ or the arrow keys'), prev, next);
    if (k == null) { r1.append(el('span', 'ri-note', 'Click a step, or press → to choose one.')); insp.replaceChildren(r1); return; }
    const s = pp.raw(t, p).steps[k];
    if (!pp.stepHas(t, p, k)) {
      r1.append(el('span', 'ri-note', 'Empty step.'), tbtnOf('ri-add', isDrum(t) ? 'Add hit' : 'Add note', isDrum(t) ? 'Add a hit here (Enter)' : 'Add a note here (Enter)', () => c.addOrRemove()));
      insp.replaceChildren(r1);
      return;
    }
    const prob = field('probability', 'Prob', pick(Array.from({ length: 8 }, (_, i) => [i, probText(i)]), s.probability), 'Probability of the step');
    if (isDrum(t)) {
      const smp = pp.stepSample(t, p, k), act = o.activeSample(t);
      const samples = Array.from({ length: 128 }, (_, i) => [i, `${pad3(i + 1)} ${o.sampleName(i) || ''}${i === act ? ' (track)' : ''}`]);
      const mic = pp.stepMicro(t, p, k), micro = el('span', 'ri-micro');
      mic.forEach((on, m) => { const b = el('button', `ri-tick${on ? ' on' : ''}${on && c.microChosen(t, p, k, m) ? ' cur' : ''}`, String(m + 1)); b.type = 'button'; b.dataset.m = m; b.title = m ? `Micro step ${m + 1}: ${m}/6 of a step late` : 'Micro step 1: on the step'; micro.append(b); });
      r1.append(
        field('sample', 'Sample', pick(samples, smp), smp !== act ? `A sample flip: this step plays its own sample (the track's is ${pad3(act + 1)} ${o.sampleName(act) || ''})` : 'The sample this step plays (pick another for a sample flip)'),
        field('velocity', 'Vel', num(s.velocity, 1, 127), 'Velocity 1-127'), prob,
        Object.assign(el('span', 'ri-lab', 'Micro'), { title: 'Micro steps: the six sixths of the step that play. Click an empty one to add it, click one that plays to hear it, double-click it to remove it' }), micro,
        tbtnOf('ri-del', 'Remove', 'Remove the hit (Delete)', () => c.addOrRemove()));
    } else {
      // A synth / MIDI step: its notes (click one to choose it; the fields then edit that note, or
      // every note of the step when none is chosen).
      const notes = pp.stepNotes(t, p, k), cj = cjOf(t, k), one = notes.find((x) => x.j === cj);
      const chips = el('span', 'ri-notes');
      chips.append(...notes.map((x) => { const b = el('button', `ri-chip${x.j === cj ? ' cur' : ''}`, nn(x.note)); b.type = 'button'; b.dataset.j = x.j; b.title = `${nn(x.note)} · velocity ${x.vel} · gate ${gateText(x.gate)}: click to choose it (again: the whole step)`; return b; }));
      const ref = one ?? notes[0];
      const note = el('input', 'ri-v');
      note.type = 'text'; note.size = 4; note.value = one ? nn(one.note) : '';
      note.placeholder = 'add';
      const delay = ref.delay % 6, micro = el('span', 'ri-micro');
      const starts = new Set(notes.filter((x) => cj == null || x.j === cj).map((x) => x.delay % 6));
      for (let m = 0; m < 6; m++) { const b = el('button', `ri-tick${starts.has(m) ? ' on' : ''}`, String(m + 1)); b.type = 'button'; b.dataset.m = m; b.title = m ? `Start ${m}/6 of a step late` : 'Start on the step'; micro.append(b); }
      const tie = el('input', 'ri-tie'); tie.type = 'checkbox'; tie.checked = pp.stepTie(t, p, k);
      r1.append(el('span', 'ri-lab', 'Notes'), chips,
        field('note', one ? 'Note' : '+', note, one ? 'The chosen note: type C4, D#4, Eb3 or a MIDI number; wheel for a semitone (Shift: an octave)' : 'Type a note (C4, D#4, Eb3 or a MIDI number) to add it to the step'),
        field('velocity', 'Vel', num(ref.vel, 1, 127), one ? 'Velocity of the chosen note' : 'Velocity of every note on the step'),
        field('gate', 'Gate', pick(Array.from({ length: 96 }, (_, i) => [i + 1, gateText(i + 1).replace(/ steps?$/, '')]), ref.gate), one ? 'Gate of the chosen note, in steps and sixths of a step' : 'Gate of every note on the step'),
        prob,
        Object.assign(el('span', 'ri-lab', 'Micro'), { title: `Where ${one ? 'the chosen note' : 'the step\'s notes'} start: on the step or 1-5 sixths late (now ${delay ? `${delay}/6` : 'on the step'})` }), micro,
        field('tie', 'Tie', tie, 'Tie forward: the step\'s notes run into the next step (set the gate to reach it)'),
        tbtnOf('ri-del', one ? 'Remove note' : 'Clear step', one ? 'Remove the chosen note (Delete)' : 'Remove every note on the step (Delete)', () => c.addOrRemove()));
    }
    const all = laneListOf(o, t).map(({ key, label }) => {
      const locks = pp.laneLocks(t, p, key).filter(([pos]) => pos >= k - 1e-6 && pos < k + 1 - 1e-6);
      const here = locks.find(([pos]) => Math.abs(pos - k) < 1e-6) ?? locks[0];
      const i = num(here ? here[1] : '', 0, 127);
      i.placeholder = '·';
      if (locks.length > 1 || (here && Math.abs(here[0] - k) > 1e-6)) i.classList.add('sub');
      return field(`lock:${key}`, SHORT[key], i, `${label} on this step${here ? `: ${valueText(key, here[1])}` : ': not recorded (the knob\'s value plays)'}${locks.length > 1 ? ' · also changes within the step (the lane shows each sixth)' : ''}. Type 0-127, empty clears it.`);
    });
    r2.append(el('span', 'ri-lab', 'Knobs'), ...all);
    insp.replaceChildren(r1, r2);
    if (focus) insp.querySelector(`[data-f="${CSS.escape(focus)}"]`)?.focus();
  }
  function setField(f, raw) {
    const pp = o.pp(), t = o.track(), p = c.pattern(t), k = o.sel();
    if (p == null || k == null) return;
    if (f === 'step') { const v = clamp(parseInt(raw, 10) - 1, 0, c.n() - 1); if (Number.isFinite(v)) { o.setSel(v); c.showStep(v); } return; }
    if (!pp.stepHas(t, p, k)) return;
    const cj = cjOf(t, k);
    if (f === 'sample') { pp.flipStep(t, p, k, +raw, o.velocity(), { keep: true }); o.audition(+raw, t); return; }
    if (f === 'note') {
      if (String(raw).trim() === '') return;
      const n = parseNote(raw);
      if (n == null) { paintInspector(); o.flash('Type a note such as C4, D#4 or Eb3, or a MIDI number.'); return; }
      const to = clamp(n, LOW, HIGH);
      if (cj != null ? !pp.moveNote(t, p, k, cj, k, to) : !pp.addNote(t, p, k, to, o.velocity())) { paintInspector(); o.flash(`Step ${k + 1} can't take ${nn(to)}: a step holds up to 6 notes, each once.`); return; }
      c.setCurNote(to);
      c.setSelNote({ t, k, j: pp.stepNotes(t, p, k).find((x) => x.note === to)?.j ?? 0 });
      if (t < 2) { o.noteOn(to, 100); setTimeout(() => o.noteOff(to), 280); }
      return;
    }
    if (f === 'velocity') {
      const v = parseInt(raw, 10);
      if (!Number.isFinite(v)) { paintInspector(); return; }
      if (cj != null) pp.setNoteVelocity(t, p, k, cj, v); else pp.setVelocity(t, p, k, v);
      return;
    }
    if (f === 'gate') { if (cj != null) pp.setNoteGate(t, p, k, cj, +raw); else pp.setGate(t, p, k, +raw); return; }
    if (f === 'probability') { pp.setProbability(t, p, k, +raw); return; }
    if (f === 'tie') { pp.setStepTie(t, p, k, !!raw); return; }
    if (f.startsWith('lock:')) {
      const key = f.slice(5);
      if (String(raw).trim() === '') { if (!pp.clearLaneStep(t, p, key, k)) paintInspector(); return; }
      const v = parseInt(raw, 10);
      if (!Number.isFinite(v)) { paintInspector(); return; }
      pp.setLaneValue(t, p, key, k, null, clamp(v, 0, 127));
      pp.commitLanes();
    }
  }
  insp.addEventListener('change', (e) => { const f = e.target.dataset?.f; if (f) setField(f, e.target.type === 'checkbox' ? e.target.checked : e.target.value); });
  insp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.dataset?.f && e.target.tagName === 'INPUT') { e.preventDefault(); e.target.blur(); } });
  insp.addEventListener('click', (e) => {
    const t = o.track(), p = c.pattern(t), k = o.sel();
    if (p == null || k == null) return;
    const chip = e.target.closest('.ri-chip');
    if (chip) {
      const j = +chip.dataset.j, cur = cjOf(t, k) === j;
      c.setSelNote(cur ? null : { t, k, j });
      if (!cur && t < 2) { const x = o.pp().stepNotes(t, p, k).find((y) => y.j === j); if (x) { o.noteOn(x.note, x.vel); setTimeout(() => o.noteOff(x.note), 280); } }
      return;
    }
    const b = e.target.closest('.ri-tick');
    if (b) c.microPress(t, p, k, +b.dataset.m);
  });
  // The wheel over a value: up or down one (Shift: ten, or an octave for the note), one option in a list.
  insp.addEventListener('wheel', (e) => {
    const i = e.target.closest('[data-f]');
    if (!i || i.type === 'checkbox' || (i.dataset.f === 'step' && o.sel() == null)) return;
    e.preventDefault();
    const d = e.deltaY < 0 ? 1 : -1;
    if (i.tagName === 'SELECT') { const to = clamp(i.selectedIndex + d, 0, i.options.length - 1); if (to === i.selectedIndex) return; i.selectedIndex = to; }
    else if (i.dataset.f === 'note') { const n = parseNote(i.value); if (n == null) return; i.value = nn(clamp(n + d * (e.shiftKey ? 12 : 1), LOW, HIGH)); }
    else { const lo = +i.min, hi = +i.max, cur = i.value === '' ? (i.dataset.f.startsWith('lock:') ? 64 : lo) : +i.value; i.value = clamp(cur + d * (e.shiftKey ? 10 : 1), lo, hi); }
    setField(i.dataset.f, i.value);
  }, { passive: false });
  return { el: insp, paint: paintInspector, pattern: (t) => c.pattern(t) };
}
