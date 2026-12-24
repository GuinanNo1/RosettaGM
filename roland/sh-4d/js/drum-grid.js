// SH4dDECK drum grid: the rhythm part of one pattern as pads x steps. Ian's click rule for step views: click an
// empty step to add, a filled one to hear and select it, double-click to remove it. (No Shift-click micro steps:
// where the SH-4d keeps its sub steps isn't decoded.) Sounds: the recorded pads of the pattern's preset kit.
import { readPattern, setHit, slotName, gmDrumName, DRUM_LO, DRUM_HI, RHYTHM, MAX_NOTES } from './sh4d-core.js?v=20261224b';
import { patternClocks, PPQN } from './song-chain.js?v=20261224b';
import { esc, hitUrl } from './sh4d-ui.js?v=20261224b';
import { infoTip } from '../../../novation/circuit/js/pw/infotip.js?v=20261224sh';

const $ = (s) => document.querySelector(s);
const HELP = `Click an empty step to add a hit, a hit to hear and select it, and double-click a hit to remove it. Velocity sets new hits and the selected one.

Keys: arrows move, Enter adds or selects, Delete removes.

Pads are named by their General MIDI position; a kit can have something else there, so press ▶ to hear it. A step holds up to ${MAX_NOTES} hits. Probability and sub steps set on the SH-4d stay, but aren't shown.`;
const START_PADS = [36, 38, 42, 46];
const DOUBLE = 400;   // ms between the presses of a double-click

// getSvd(); getSlots() = patterns of the picked group; edit(slot, fn) = change with undo; onPattern(slot) = another
// pattern picked here; onPlay() = the grid is about to sound.
export function drumGrid({ getSvd, getSlots, edit, onPattern, onPlay }) {
  let slot = null, len = 16, hits = new Map(), kit = null, pads = new Set(START_PADS), sel = null, press = null, shape = '';
  const key = (step, note) => `${step}:${note}`;
  const rows = () => ($('#dg-all').checked ? Array.from({ length: DRUM_HI - DRUM_LO + 1 }, (_, i) => DRUM_LO + i) : [...pads].sort((a, b) => a - b));
  const cell = (step, note) => $(`#dg-grid [data-n="${note}"][data-s="${step}"]`);

  function read() {
    const p = readPattern(getSvd(), slot), r = p.parts[RHYTHM];
    len = r.len; hits = new Map();
    kit = r.msb === 86 && r.lsb === 64 ? r.pc : null;
    r.steps.slice(0, len).forEach((ns, s) => ns.forEach((h) => { hits.set(key(s, h.note), h.vel); pads.add(h.note); }));
    if (sel && !hits.has(key(...sel))) sel = null;
    return p;
  }
  function draw() {
    const p = read(), list = rows(), now = `${len}|${list}`;
    $('#dg-name').textContent = `${slotName(slot)} ${p.name}`;
    const slots = getSlots(), i = slots.indexOf(slot);
    $('#dg-prev').disabled = i <= 0; $('#dg-next').disabled = i < 0 || i >= slots.length - 1;
    if (now !== shape) {
      shape = now;
      $('#dg-grid').style.setProperty('--steps', len);
      $('#dg-grid').innerHTML = `<span class="dg-corner"></span>${Array.from({ length: len }, (_, s) => `<span class="dg-head${s % 4 ? '' : ' beat'}">${s % 4 ? '' : s + 1}</span>`).join('')}`
        + list.map((n) => `<span class="dg-pad"><button type="button" class="playbtn" data-hear="${n}" aria-label="Hear ${esc(gmDrumName(n))}">▶</button>${esc(gmDrumName(n))}</span>`
          + Array.from({ length: len }, (_, s) => `<button type="button" class="dg-cell${s % 4 ? '' : ' beat'}" data-n="${n}" data-s="${s}" tabindex="-1"></button>`).join('')).join('');
    }
    $('#dg-grid').querySelectorAll('.dg-cell').forEach((c) => {
      const n = +c.dataset.n, s = +c.dataset.s, v = hits.get(key(s, n)), on = v != null, picked = !!sel && sel[0] === s && sel[1] === n;
      c.classList.toggle('on', on); c.classList.toggle('sel', picked);
      if (on) c.style.setProperty('--v', `${Math.round(35 + (v / 127) * 65)}%`);
      c.setAttribute('aria-label', `${gmDrumName(n)}, step ${s + 1}${on ? `, velocity ${v}` : ', empty'}`);
    });
    $('#dg-grid').querySelectorAll('[data-hear]').forEach((b) => { b.disabled = !url(+b.dataset.hear); });
    if (!$('#dg-grid .dg-cell[tabindex="0"]')) $('#dg-grid .dg-cell')?.setAttribute('tabindex', '0');
    renderSel();
    $('#dg-loop').disabled = !playing() && kit == null;
    $('#dg-loop').title = kit == null ? 'Only preset kits have recorded sounds' : '';
  }
  function renderSel() {
    if (sel) $('#dg-vel').value = $('#dg-velout').value = hits.get(key(...sel));
    $('#dg-sel').textContent = sel ? `${gmDrumName(sel[1])}, step ${sel[0] + 1}` : 'New hits';
    $('#dg-del').disabled = !sel;
  }

  // ---------- edits ----------
  const vel = () => Math.max(1, Math.min(127, Math.round(+$('#dg-vel').value) || 100));
  const say = (t) => { $('#dg-status').textContent = t; };
  function put(step, note, v) {
    let ok = true;
    edit(slot, () => (ok = setHit(getSvd(), slot, step, note, v)));
    say(ok ? '' : `Step ${step + 1} already holds ${MAX_NOTES} hits, the most the SH-4d keeps.`);
    return ok;
  }
  const full = (step) => [...hits.keys()].filter((k) => k.startsWith(`${step}:`)).length >= MAX_NOTES;
  function act(step, note) {   // click or Enter
    if (hits.has(key(step, note))) { sel = [step, note]; draw(); hear(note, hits.get(key(step, note))); return; }
    if (full(step)) return say(`Step ${step + 1} already holds ${MAX_NOTES} hits, the most the SH-4d keeps.`);
    const v = vel();
    sel = null;
    put(step, note, v);
    sel = [step, note]; draw(); hear(note, v);
  }
  function remove(step, note) { if (hits.has(key(step, note))) { sel = null; put(step, note, null); } }

  $('#dg-grid').addEventListener('click', (ev) => {
    const h = ev.target.closest('[data-hear]'); if (h) return hear(+h.dataset.hear, 110);
    const c = ev.target.closest('.dg-cell'); if (!c) return;
    const s = +c.dataset.s, n = +c.dataset.n, at = ev.timeStamp;
    focus(c);
    // A double-click removes a hit that was there before its first click, not one that click just added.
    if (press && press.s === s && press.n === n && at - press.at < DOUBLE) { const was = press.was; press = null; if (was) remove(s, n); return; }
    press = { s, n, at, was: hits.has(key(s, n)) };
    act(s, n);
  });
  function focus(c) { $('#dg-grid .dg-cell[tabindex="0"]')?.setAttribute('tabindex', '-1'); c.setAttribute('tabindex', '0'); c.focus({ preventScroll: true }); c.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
  $('#dg-grid').addEventListener('keydown', (ev) => {
    const c = ev.target.closest('.dg-cell'); if (!c) return;
    const s = +c.dataset.s, n = +c.dataset.n, list = rows(), i = list.indexOf(n);
    const move = { ArrowLeft: [s - 1, i], ArrowRight: [s + 1, i], ArrowUp: [s, i - 1], ArrowDown: [s, i + 1] }[ev.key];
    if (move) { ev.preventDefault(); const t = list[move[1]] != null && cell(move[0], list[move[1]]); if (t) focus(t); }
    else if (ev.key === 'Delete' || ev.key === 'Backspace') { ev.preventDefault(); remove(s, n); }
    else if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); act(s, n); }
  });
  $('#dg-vel').addEventListener('input', () => { $('#dg-velout').value = $('#dg-vel').value; });
  $('#dg-velout').addEventListener('input', () => { if ($('#dg-velout').value) $('#dg-vel').value = $('#dg-velout').value; });
  for (const id of ['#dg-vel', '#dg-velout']) $(id).addEventListener('change', () => {
    const v = vel(); $('#dg-vel').value = $('#dg-velout').value = v;
    if (sel && hits.get(key(...sel)) !== v) { const [s, n] = sel; put(s, n, v); hear(n, v); }
  });
  $('#dg-del').addEventListener('click', () => { if (sel) remove(...sel); });
  $('#dg-all').addEventListener('change', draw);
  for (const [id, by] of [['#dg-prev', -1], ['#dg-next', 1]]) $(id).addEventListener('click', () => {
    const slots = getSlots(), next = slots[slots.indexOf(slot) + by];
    if (next != null) { sel = null; slot = next; onPattern(next); draw(); }
  });
  $('#dg-help').append(infoTip(HELP, 'Help for the drum grid').btn);

  // ---------- sound: recorded kit pads ----------
  let ctx = null, timer = null, step = 0, due = 0;
  const buffers = new Map();   // url -> AudioBuffer | null (couldn't be loaded) | Promise
  const url = (note) => (kit == null ? null : hitUrl(kit, note));
  const playing = () => timer != null;
  function load(note) {
    const u = url(note); if (!u) return null;
    if (!buffers.has(u)) buffers.set(u, fetch(u).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.status)))).then((b) => ctx.decodeAudioData(b)).catch(() => null).then((b) => { buffers.set(u, b); return b; }));
    return buffers.get(u);
  }
  function sound(buf, v, when) {
    if (!(buf instanceof AudioBuffer)) return;
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = buf; g.gain.value = (v / 127) ** 2;
    src.connect(g).connect(ctx.destination); src.start(when);
  }
  async function hear(note, v) {
    if (playing()) return;   // the loop plays it
    ctx ??= new AudioContext(); ctx.resume();
    onPlay();
    sound(await load(note), v, 0);
  }
  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
    $('#dg-loop').textContent = 'Loop drums';
    $('#dg-grid').querySelectorAll('.now').forEach((e) => e.classList.remove('now'));
  }
  async function loop() {
    ctx ??= new AudioContext(); ctx.resume();
    onPlay();
    const from = slot;
    say('Loading the kit…');
    await Promise.all([...new Set([...hits.keys()].map((k) => +k.split(':')[1]))].map(load));
    if (timer || slot !== from) return;
    say('');
    $('#dg-loop').textContent = 'Stop';
    step = 0; due = ctx.currentTime + 0.08;
    const tick = () => {
      while (due < ctx.currentTime + 0.12) {
        if (step >= len) step = 0;
        const s = step, tempo = readTempo();
        for (const [k, v] of hits) { const [a, n] = k.split(':'); if (+a === s) sound(load(+n), v, due); }
        setTimeout(() => { if (timer) mark(s); }, Math.max(0, (due - ctx.currentTime) * 1000));
        due += (patternClocks(getSvd(), slot) / len) * 60 / tempo / PPQN;
        step++;
      }
    };
    timer = setInterval(tick, 25); tick();
  }
  const readTempo = () => readPattern(getSvd(), slot).tempo || 120;
  function mark(s) {
    $('#dg-grid').querySelectorAll('.now').forEach((e) => e.classList.remove('now'));
    $('#dg-grid').querySelectorAll(`[data-s="${s}"]`).forEach((e) => e.classList.add('now'));
  }
  $('#dg-loop').addEventListener('click', () => (playing() ? stop() : loop()));

  return {
    // A chain or pattern was picked in step 2.
    group() { stop(); pads = new Set(START_PADS); sel = null; press = null; say(''); slot = getSlots()[0]; for (const s of getSlots()) readPattern(getSvd(), s).parts[RHYTHM].steps.forEach((ns) => ns.forEach((h) => pads.add(h.note))); },
    // One pattern was picked elsewhere on the page.
    show(s) { if (s !== slot) { slot = s; sel = null; } },
    draw, stop,
  };
}
