// RhythmDECK's waveform editor (0.10): the sample of a slot in the space of the drum grid, with
// zoom, a selection with two handles, a looped preview and simple edits. Every edit goes straight to
// the slot through o.commit, so the project plays it at once and the samples' own undo takes it back.
import * as W from './wave.js?v=20261224w';
import { cropRegion, cutRegion, flipRegion } from './regions.js?v=20261224x';

const RATE = W.RATE;
const MIN_VIEW = 32;                      // samples across the window at the closest zoom
const GRAB = 7;                           // pixels either side of a handle that take hold of it
const SNAP_KEY = 'circuitgm-rhythmdeck-wave-snap';
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const secs = (n) => (n / RATE).toFixed(3);

function el(tag, cls, text, attrs = {}) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}

// o: { sample(slot) -> { name, bytes }, canonical(bytes) -> promise of 48 kHz mono 16-bit bytes,
//   audio() -> { ctx, out }, commit(slot, bytes, label, region, text, n), edited(slot), restore(slot), saveNew(slot, bytes), history(redo),
//   canUndo(), canRedo(), region(slot) -> { track, from, to } (fractions the chosen track plays) or
//   null, quiet() (stop other previews), changed() (the LCD),
//   take: { is(slot), line() -> { text, over }, save(onTrack), again(), discard() } (0.14, js/rd/resample.js): a
//   recording shown under a slot name of its own, not in the pack until it is saved }
export function buildWave(o) {
  const btn = (cls, text, title, fn) => { const b = el('button', `btn small rg-tool ${cls}`, text, { type: 'button', title }); b.addEventListener('click', () => { fn(); if (document.activeElement === b) b.blur(); }); return b; };
  let doc = null;        // { slot, bytes, x (audio), buf (for the preview) }
  let sel = null;        // [a, b) in samples, or null: the whole sample
  let view = [0, 1];     // the part shown, in samples
  let edge = 'b';        // the handle the arrow keys move
  let reading = null;    // the bytes being read
  let loop = false, snap = true;
  try { snap = localStorage.getItem(SNAP_KEY) !== 'off'; } catch { /* private mode */ }

  const playB = btn('wv-play', '▶ Play', 'Play the selection, or the whole sample, as recorded (Enter)', () => (play.src ? stop() : start()));
  const loopB = btn('wv-loop', '⟳ Loop', 'Loop the preview; move the handles while it plays to find a loop', () => { loop = !loop; if (play.src) start(); paintTools(); });
  const undoB = btn('wv-undo', '↶ Undo', 'Undo the last sample change (Ctrl+Z, or ⌘Z on a Mac)', () => o.history(false));
  const redoB = btn('wv-redo', '↷ Redo', 'Redo it (Ctrl+Shift+Z or Ctrl+Y; ⌘⇧Z on a Mac)', () => o.history(true));
  const outB = btn('wv-out', '−', 'Zoom out (wheel down)', () => zoom(2));
  const inB = btn('wv-in', '+', 'Zoom in (wheel up)', () => zoom(0.5));
  const fitB = btn('wv-fit', 'All', 'Show the whole sample', () => { view = [0, doc.x.length]; paint(); });
  const selB = btn('wv-zsel', 'Selection', 'Zoom to the selection', () => { const pad = (sel[1] - sel[0]) * 0.05; setView(sel[0] - pad, sel[1] + pad); });
  const snapB = btn('wv-snap', 'Snap to zero', 'Put the handles where the wave crosses zero, so cuts don\'t click', () => { snap = !snap; try { localStorage.setItem(SNAP_KEY, snap ? 'on' : 'off'); } catch { /* private mode */ } paintTools(); });
  outB.setAttribute('aria-label', 'Zoom out'); inB.setAttribute('aria-label', 'Zoom in');
  const sep = () => el('span', 'rg-sep');
  const tools = el('div', 'rg-tools');
  tools.append(playB, loopB, sep(), undoB, redoB, sep(), el('span', 'rg-lab', 'Zoom'), outB, inB, fitB, selB, sep(), snapB);

  const over = el('canvas', 'wv-over', null, { 'aria-hidden': 'true' });
  const main = el('canvas', 'wv-main', null, { role: 'img', 'aria-label': 'Waveform' });
  const none = el('p', 'wv-none');
  const stage = el('div', 'wv-stage');
  stage.append(main, none);

  const field = (label, title, set) => {
    const i = el('input', 'ri-v', null, { type: 'text', inputmode: 'decimal', 'aria-label': `${label}, seconds`, title });
    i.addEventListener('change', () => { const v = parseFloat(i.value.replace(',', '.')); if (doc && Number.isFinite(v)) set(Math.round(v * RATE)); i.blur(); paint(); });
    i.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.stopPropagation(); i.blur(); } });
    const f = el('label', 'ri-f');
    f.append(el('span', null, label), i);
    return { f, i };
  };
  const range = () => sel ?? [0, doc.x.length];
  const fA = field('Start', 'Where the selection starts, in seconds', (n) => select(n, range()[1]));
  const fB = field('End', 'Where the selection ends, in seconds', (n) => select(range()[0], n));
  const fL = field('Length', 'How long the selection is, in seconds', (n) => select(range()[0], range()[0] + n));
  const info = el('span', 'wv-info');
  const row1 = el('div', 'ri-row');
  row1.append(fA.f, fB.f, fL.f, info);

  const cropB = btn('wv-crop', 'Crop', 'Keep the selection and drop the rest', () => edit('crop', ([a, b], n) => ({ x: W.crop(doc.x, a, b), region: cropRegion(n, a, b), say: `Cropped to ${secs(b - a)} s.` })));
  const newB = btn('wv-new', 'Crop to new slot', 'Copy the selection to the next empty slot; this sample stays as it is', () => { const [a, b] = range(); o.saveNew(doc.slot, W.bytesOf(W.crop(doc.x, a, b))); });
  const cutB = btn('wv-cut', 'Delete', 'Take the selection out and close the gap (Delete)', cutOut);
  const trimB = btn('wv-trim', 'Trim silence', 'Drop the silence before and after the sound', () => edit('trim', (r, n) => {
    const s = W.soundBounds(doc.x);
    if (!s) return { say: 'This sample is silent from end to end.' };
    if (s[0] === 0 && s[1] === n) return { say: 'No silence to trim.' };
    return { x: W.crop(doc.x, ...s), region: cropRegion(n, ...s), say: `Trimmed ${secs(s[0])} s from the start and ${secs(n - s[1])} s from the end.` };
  }));
  const same = (label, fn, say) => () => edit(label, (r) => ({ x: fn(doc.x, ...r), say }));
  const inFade = btn('wv-fadein', 'Fade in', 'Fade in across the selection, or the whole sample', same('fade in', W.fadeIn, 'Faded in.'));
  const outFade = btn('wv-fadeout', 'Fade out', 'Fade out across the selection, or the whole sample', same('fade out', W.fadeOut, 'Faded out.'));
  const silB = btn('wv-silence', 'Silence', 'Make the selection silent', same('silence', W.silence, 'Silenced.'));
  const revB = btn('wv-reverse', 'Reverse', 'Turn the selection, or the whole sample, round', () => edit('reverse', ([a, b], n) => ({ x: W.reverse(doc.x, a, b), region: a === 0 && b === n ? flipRegion(n) : null, say: 'Reversed.' })));
  const normB = btn('wv-norm', 'Normalise', 'As loud as the selection, or the whole sample, can go without clipping', () => edit('normalise', (r) => { const g = W.normalise(doc.x, ...r); return g.x === doc.x ? { say: 'Already as loud as it can go.' } : { x: g.x, say: `Normalised (${dbText(g.db)}).` }; }));
  const gainBy = (db) => () => edit('gain', (r) => { const g = W.gain(doc.x, ...r, db); return g.x === doc.x ? { say: 'Louder would clip.' } : { x: g.x, say: `${dbText(g.db)}${g.db < db - 0.05 ? ': more would clip' : ''}.` }; });
  const downB = btn('wv-down', '−1 dB', 'Quieter by 1 dB: the selection, or the whole sample', gainBy(-1));
  const upB = btn('wv-up', '+1 dB', 'Louder by 1 dB, up to the point where it would clip', gainBy(1));
  const origB = btn('wv-orig', 'Back to original', 'Bring back the sample as it was before its first edit here, also after a reload', () => o.restore(doc.slot));
  const row2 = el('div', 'ri-row');
  row2.append(cropB, newB, cutB, silB, trimB, sep(), inFade, outFade, revB, sep(), origB);
  const levels = el('span', 'wv-levels');
  levels.append(normB, downB, upB);
  row1.append(levels);
  // A recording not in the pack yet: what it is, what saving it would use, and the way into a slot.
  const takeText = el('span', 'wv-taketext', null, { role: 'status' });
  const saveB = btn('wv-save primary', 'Save to slot…', 'Put this recording in a sample slot of the pack', () => { stop(); o.take.save(false); });
  const trackB = btn('wv-totrack primary', 'Put on track…', 'Save this recording and play it from a track, as one hit', () => { stop(); o.take.save(true); });
  const takeBar = el('div', 'ri-row wv-take');
  takeBar.append(takeText, trackB, saveB, btn('wv-again', 'Record again…', 'Record another pattern or scene instead', () => { stop(); o.take.again(); }),
    btn('wv-discard', 'Discard', 'Throw this recording away', () => { stop(); o.take.discard(); }));
  takeBar.hidden = true;
  const box = el('div', 'rg-insp wv-box');
  box.append(takeBar, row1, row2);
  const root = el('div', 'rgrid wv');
  root.hidden = true;
  root.append(tools, over, stage, box);
  const needsSel = [selB, cropB, cutB, silB], needsDoc = [playB, loopB, outB, inB, fitB, newB, trimB, inFade, outFade, revB, normB, downB, upB, fA.i, fB.i, fL.i];

  const dbText = (d) => `${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(d).toFixed(1)} dB`;
  function cutOut() {
    edit('delete part', ([a, b], n) => ({ x: W.cut(doc.x, a, b), region: cutRegion(n, a, b), say: `Took out ${secs(b - a)} s.` }));
  }

  // ---- the sample shown
  // slot: the slot to show. The audio is read again when its bytes are not the ones on screen (an
  // undo, a load); the selection and zoom stay when the length does.
  function show(slot) {
    const { bytes } = o.sample(slot);
    if (doc && doc.slot === slot && doc.bytes === bytes) return;
    if (doc && doc.slot !== slot && o.take.is(doc.slot)) { stop(); doc = null; }   // saved or left: no edits to it from here
    if (!bytes) { stop(); doc = null; reading = null; none.textContent = 'This slot is empty. Choose Samples in the pack column to load a file into it.'; return; }
    if (reading === bytes) return;
    reading = bytes;
    if (!doc) none.textContent = 'Reading…';
    o.canonical(bytes).then((b) => {
      if (reading !== bytes) return;      // another sample was chosen meanwhile
      put(slot, bytes, W.waveOf(b));
      paint();
      o.changed();
    }, () => { if (reading === bytes) { stop(); doc = null; none.textContent = 'This browser could not read this sample.'; paint(); } });
  }
  function put(slot, bytes, x) {
    const kept = doc && doc.slot === slot && doc.x.length === x.length, going = !!play.src;
    reading = null;
    stop();
    doc = { slot, bytes, x, buf: null };
    if (!kept) { sel = null; view = [0, x.length]; }
    if (going && loop) start();
  }
  function edit(label, fn) {
    if (!doc?.x.length) return;
    const n = doc.x.length, r = fn(range(), n);
    if (!r.x) { o.say(r.say); return; }
    if (r.x.length < 2) { o.say(o.take.is(doc.slot) ? 'That would leave nothing: use Discard to throw the recording away.' : 'That would leave nothing: use Delete in the Samples list to empty the slot.'); return; }
    const bytes = W.bytesOf(r.x), slot = doc.slot;
    put(slot, bytes, W.waveOf(bytes));
    o.commit(slot, bytes, label, r.region ?? null, r.say, n);
  }

  // ---- selection and zoom
  function select(a, b, { exact = true } = {}) {
    const n = doc.x.length;
    a = clamp(Math.round(a), 0, n); b = clamp(Math.round(b), 0, n);
    if (a > b) [a, b] = [b, a];
    if (snap && !exact) { a = W.nearZero(doc.x, a); b = W.nearZero(doc.x, b); }
    sel = b - a < 2 || (a === 0 && b === n) ? null : [a, b];
    followLoop();
    ask();
  }
  function setView(a, b) {
    const n = doc.x.length, w = clamp(b - a, Math.min(MIN_VIEW, n), n);
    a = clamp(a + (b - a - w) / 2, 0, n - w);
    view = [a, a + w];
    ask();
  }
  // f: how much wider the view gets; at: the sample that stays put.
  function zoom(f, at = sel ? (sel[0] + sel[1]) / 2 : (view[0] + view[1]) / 2) {
    const n = doc.x.length, w = clamp((view[1] - view[0]) * f, Math.min(MIN_VIEW, n), n);
    const k = clamp((at - view[0]) / (view[1] - view[0]), 0, 1), a = clamp(at - k * w, 0, n - w);
    view = [a, a + w];
    ask();
  }
  const width = () => main.clientWidth || 1;
  const toX = (i) => ((i - view[0]) / (view[1] - view[0])) * width();
  const toI = (px) => view[0] + (px / width()) * (view[1] - view[0]);
  const pxOf = (e, c) => e.clientX - c.getBoundingClientRect().left;
  function handleAt(px) {
    const [a, b] = range(), da = Math.abs(toX(a) - px), db = Math.abs(toX(b) - px);
    if (Math.min(da, db) > GRAB) return null;
    return da < db || (da === db && px < toX(a)) ? 'a' : 'b';
  }
  let drag = null;
  main.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !doc) return;
    e.preventDefault();
    document.activeElement?.blur?.();
    const px = pxOf(e, main), i = clamp(toI(px), 0, doc.x.length), h = handleAt(px);
    main.setPointerCapture(e.pointerId);
    if (h || e.shiftKey) {
      const [a, b] = range(), end = h ?? (Math.abs(i - a) < Math.abs(i - b) ? 'a' : 'b');
      drag = { from: end === 'a' ? b : a, px, moved: !h };
      if (!h) select(drag.from, i, { exact: false });
    } else drag = { from: i, px, moved: false };
  });
  main.addEventListener('pointermove', (e) => {
    const px = pxOf(e, main);
    if (!drag) { main.style.cursor = doc && handleAt(px) ? 'ew-resize' : ''; return; }
    if (!drag.moved && Math.abs(px - drag.px) < 3) return;
    drag.moved = true;
    const i = clamp(toI(px), 0, doc.x.length);
    edge = i < drag.from ? 'a' : 'b';
    select(drag.from, i, { exact: false });
    // Past the side of a zoomed view: move along.
    const w = view[1] - view[0];
    if (px < 0 || px > width()) setView(view[0] + (px < 0 ? -1 : 1) * w * 0.04, view[1] + (px < 0 ? -1 : 1) * w * 0.04);
  });
  const drop = (e) => { if (drag && !drag.moved && e.type === 'pointerup' && !handleAt(drag.px)) { sel = null; followLoop(); ask(); } drag = null; };
  main.addEventListener('pointerup', drop);
  main.addEventListener('pointercancel', drop);
  main.addEventListener('wheel', (e) => {
    if (!doc) return;
    e.preventDefault();
    const across = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.shiftKey ? e.deltaY : 0;
    if (across) { const d = (across / width()) * (view[1] - view[0]); setView(view[0] + d, view[1] + d); return; }
    zoom(2 ** (clamp(e.deltaY, -120, 120) / 240), toI(pxOf(e, main)));
  }, { passive: false });
  let slide = false;
  const overTo = (e) => { const i = (pxOf(e, over) / over.clientWidth) * doc.x.length, w = view[1] - view[0]; setView(i - w / 2, i + w / 2); };
  over.addEventListener('pointerdown', (e) => { if (!doc || e.button !== 0) return; slide = true; over.setPointerCapture(e.pointerId); overTo(e); });
  over.addEventListener('pointermove', (e) => { if (slide && doc) overTo(e); });
  for (const t of ['pointerup', 'pointercancel']) over.addEventListener(t, () => { slide = false; });

  document.addEventListener('keydown', (e) => {
    if (root.hidden || document.querySelector('dialog[open]')) return;
    const t = e.target, tag = t.tagName ?? '';
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(tag) || t.isContentEditable || t.getAttribute?.('role') === 'slider') return;
    const cmd = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
    if (cmd && !e.altKey && (key === 'z' || key === 'y')) { e.preventDefault(); o.history(key === 'y' || e.shiftKey); return; }
    if (!doc) return;
    if (cmd && key === 'a') { e.preventDefault(); sel = null; followLoop(); ask(); return; }
    if (cmd || e.altKey) return;
    if (key === 'enter' && tag !== 'BUTTON' && tag !== 'A') { e.preventDefault(); if (!e.repeat) { if (play.src) stop(); else start(); } return; }
    if ((key === 'delete' || key === 'backspace') && sel) { e.preventDefault(); cutOut(); return; }
    if (key === 'escape') { stop(); return; }
    if (key === 'arrowleft' || key === 'arrowright') {
      e.preventDefault();
      const d = (key === 'arrowleft' ? -1 : 1) * (e.shiftKey ? 10 : 1) * Math.max(1, Math.round((view[1] - view[0]) / width()));
      const [a, b] = range();
      if (edge === 'a') select(Math.min(a + d, b - 2), b); else select(a, Math.max(b + d, a + 2));
    }
  });

  // ---- the preview: as recorded, not through the track
  const play = { src: null, pos: 0, at: 0, raf: 0 };
  function start() {
    if (!doc?.x.length) return;
    stop();
    o.quiet();
    const { ctx, out } = o.audio();
    if (!doc.buf) { doc.buf = ctx.createBuffer(1, doc.x.length, RATE); doc.buf.copyToChannel(doc.x, 0); }
    const [a, b] = range(), src = ctx.createBufferSource();
    src.buffer = doc.buf;
    src.connect(out);
    src.loop = loop;
    play.src = src; play.pos = a; play.at = ctx.currentTime; play.end = b;
    if (loop) { followLoop(); src.start(0, a / RATE); } else src.start(0, a / RATE, (b - a) / RATE);
    src.onended = () => { if (play.src === src) stop(); };
    const tick = () => {
      if (play.src !== src) return;
      if (root.hidden) { stop(); return; }
      const now = ctx.currentTime;
      play.pos += (now - play.at) * RATE;
      play.at = now;
      const [la, lb] = range();
      if (loop && play.pos >= lb) play.pos = la + ((play.pos - lb) % Math.max(1, lb - la));
      draw();
      play.raf = requestAnimationFrame(tick);
    };
    play.raf = requestAnimationFrame(tick);
    paintTools();
  }
  function stop() {
    const { src } = play;
    if (!src) return;
    play.src = null;
    cancelAnimationFrame(play.raf);
    try { src.stop(); } catch { /* ended */ }
    paintTools();
    ask();
  }
  function followLoop() {
    if (!play.src || !loop) return;
    const [a, b] = range();
    play.src.loopStart = a / RATE;
    play.src.loopEnd = b / RATE;
  }

  // ---- drawing
  let asked = 0;
  function ask() { if (!asked) asked = requestAnimationFrame(() => { asked = 0; paint(); }); }
  function size(c) {
    const r = window.devicePixelRatio || 1, w = Math.max(1, Math.round(c.clientWidth * r)), hh = Math.max(1, Math.round(c.clientHeight * r));
    if (c.width !== w || c.height !== hh) { c.width = w; c.height = hh; }
    const g = c.getContext('2d');
    g.setTransform(r, 0, 0, r, 0, 0);
    g.clearRect(0, 0, c.clientWidth, c.clientHeight);
    return { g, w: c.clientWidth, h: c.clientHeight };
  }
  // The columns are kept between frames: only the play head moves while a preview runs.
  const kept = new Map();
  function cols(name, from, to, w) {
    const k = kept.get(name);
    if (k && k.x === doc.x && k.from === from && k.to === to && k.w === w) return k.c;
    const c = W.columns(doc.x, from, to, w);
    kept.set(name, { x: doc.x, from, to, w, c });
    return c;
  }
  function wave(g, name, from, to, w, top, hh) {
    const mid = top + hh / 2, amp = hh / 2 - 2, y = (v) => mid - clamp(v, -1, 1) * amp;
    if ((to - from) / w < 1) {            // fewer samples than pixels: a line
      g.beginPath();
      for (let i = Math.max(0, Math.floor(from)); i <= Math.min(doc.x.length - 1, Math.ceil(to)); i++) g.lineTo(((i - from) / (to - from)) * w, y(doc.x[i]));
      g.lineWidth = 1.5;
      g.stroke();
      return;
    }
    const { lo, hi } = cols(name, from, to, w);
    for (let c = 0; c < w; c++) { const t = y(hi[c]); g.fillRect(c, t, 1, Math.max(1, y(lo[c]) - t)); }
  }
  const STEPS = [0.0001, 0.0002, 0.0005, 0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10];
  const RULER = 18;
  function draw() {
    const m = size(main), v = size(over);
    if (!doc?.x.length) return;
    const css = getComputedStyle(root), colour = css.getPropertyValue('--drum').trim() || '#ff7a59', mono = css.getPropertyValue('--mono').trim() || 'monospace';
    const n = doc.x.length, [a, b] = range(), { g, w } = m, top = RULER, hh = m.h - RULER;
    // time ruler
    const span = (view[1] - view[0]) / RATE, step = STEPS.find((s) => (s / span) * w >= 62) ?? 10, digits = Math.max(1, -Math.floor(Math.log10(step) + 1e-9));
    g.font = `500 10px ${mono}`;
    g.textBaseline = 'middle';
    for (let k = Math.ceil(view[0] / RATE / step); k * step * RATE <= view[1]; k++) {
      const x = toX(k * step * RATE);
      g.fillStyle = '#ffffff12'; g.fillRect(x, top, 1, hh);
      g.fillStyle = '#a5a2bd'; if (x < w - 30) g.fillText(`${(k * step).toFixed(digits)}${k ? '' : ' s'}`, x + 3, RULER / 2);
    }
    const xa = toX(a), xb = toX(b);
    if (sel) { g.fillStyle = '#ffffff14'; g.fillRect(xa, top, xb - xa, hh); }
    g.fillStyle = '#ffffff30'; g.fillRect(0, top + hh / 2, w, 1);
    g.fillStyle = g.strokeStyle = colour;
    wave(g, 'main', view[0], view[1], w, top, hh);
    // outside the selection: dimmed
    g.fillStyle = '#101016b8';
    if (xa > 0) g.fillRect(0, top, xa, hh);
    if (xb < w) g.fillRect(xb, top, w - xb, hh);
    // the part the chosen track plays (its Start and Length knobs)
    const r = o.region(doc.slot);
    if (r) {
      const x0 = toX(r.from * n), x1 = toX(r.to * n);
      g.fillStyle = '#e6e2ff';
      g.fillRect(x0, m.h - 3, x1 - x0, 3); g.fillRect(x0, m.h - 9, 2, 9); g.fillRect(x1 - 2, m.h - 9, 2, 9);
      g.fillText(`Track ${r.track + 1} plays this part`, clamp(x0 + 6, 4, Math.max(4, w - 150)), m.h - 11);
    }
    // handles
    g.fillStyle = '#fff';
    for (const [x, dir] of [[xa, 1], [xb, -1]]) {
      if (x < -1 || x > w + 1) continue;
      g.fillRect(clamp(x - 0.75, 0, w - 1.5), top, 1.5, hh);
      g.beginPath(); g.moveTo(x, top); g.lineTo(x + dir * 10, top); g.lineTo(x, top + 12); g.fill();
    }
    if (play.src) { const x = toX(play.pos); if (x >= 0 && x <= w) { g.fillStyle = '#fff'; g.fillRect(x - 1, top, 2, hh); } }
    // the whole sample above, with the part in view
    v.g.fillStyle = v.g.strokeStyle = '#8d8aa8';
    wave(v.g, 'over', 0, n, v.w, 0, v.h);
    const ox = (i) => (i / n) * v.w;
    if (sel) { v.g.fillStyle = '#ffffff2e'; v.g.fillRect(ox(a), 0, Math.max(1, ox(b) - ox(a)), v.h); }
    v.g.strokeStyle = '#fff'; v.g.lineWidth = 1.5;
    v.g.strokeRect(ox(view[0]) + 0.75, 0.75, Math.max(3, ox(view[1]) - ox(view[0]) - 1.5), v.h - 1.5);
  }
  function paintTools() {
    playB.textContent = play.src ? '■ Stop' : '▶ Play';
    for (const [b, on] of [[loopB, loop], [snapB, snap]]) { b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
    const ok = !!doc?.x.length;
    for (const x of needsDoc) x.disabled = !ok;
    for (const x of needsSel) x.disabled = !ok || !sel;
    origB.disabled = !ok || !o.edited(doc.slot);
    undoB.disabled = !o.canUndo();
    redoB.disabled = !o.canRedo();
  }
  let peakAt = null;
  function paint() {
    if (root.hidden) return;
    paintTools();
    const take = !!doc && o.take.is(doc.slot);
    takeBar.hidden = !take;
    newB.hidden = take;
    if (take) { const l = o.take.line(); takeText.textContent = l.text; takeBar.classList.toggle('over', l.over); saveB.disabled = trackB.disabled = l.over; }
    none.hidden = !!doc;
    if (doc) {
      const [a, b] = range();
      for (const [f, v] of [[fA, a], [fB, b], [fL, b - a]]) if (document.activeElement !== f.i) f.i.value = secs(v);
      if (peakAt?.x !== doc.x || peakAt.a !== a || peakAt.b !== b) peakAt = { x: doc.x, a, b, db: W.toDb(W.peakOf(doc.x, a, b)) };
      info.textContent = `${sel ? 'Selection' : 'Whole sample'} · peak ${Number.isFinite(peakAt.db) ? dbText(peakAt.db) : 'silent'}`;
    } else { for (const f of [fA, fB, fL]) f.i.value = ''; info.textContent = ''; }
    draw();
  }
  return { el: root, show, paint, stop, get playing() { return !!play.src; }, get slot() { return doc?.slot ?? null; },
    get sel() { return sel; }, get length() { return doc?.x.length ?? 0; }, select: (a, b) => select(a, b), get view() { return view; } };
}
