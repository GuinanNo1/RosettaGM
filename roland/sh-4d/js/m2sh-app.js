// MIDI2SH4d page: a Standard MIDI File patched into the user's own SH-4d backup (SH4d.svd).
// Reader/writer and arranger: roland/sh-4d/js/sh4d-core.js (also run by tests/sh4d_check.mjs).
import { parseMidi, GM_NAMES } from '../../../novation/circuit/js/midifile.js';
import { setupMode } from '../../../novation/circuit/js/mode.js';
import { readSvd, readPattern, isEmpty, arrange, writePatterns, toneIndex, gmTone, toneLabel, slotName, PATTERNS, VERSION } from './sh4d-core.js?v=20261212e';
import { esc, noteName, loadTones, tonePicker, drawRoll, makePlayer, download, playGm, stopGm, PLAY_ICON, PART_VARS, partName } from './sh4d-ui.js?v=20261212e';

const $ = (s) => document.querySelector(s);
const state = { tones: null, svd: null, idx: null, slots: [], song: null, file: '', assign: {}, picked: [null, null, null, null], r: null };
$('#version').textContent = `v${VERSION}`;
setupMode('m2sh');
const showSteps = () => document.querySelectorAll('.after-load').forEach((e) => { e.hidden = !(state.svd && state.song); });
const tonesReady = loadTones(new URL('../data/sh4d-tones.json?v=20261212e', import.meta.url)).then((t) => (state.tones = t));

function dropZone(zone, input, fn) {
  ['dragover', 'dragenter'].forEach((e) => zone.addEventListener(e, (ev) => { ev.preventDefault(); zone.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((e) => zone.addEventListener(e, () => zone.classList.remove('over')));
  zone.addEventListener('drop', (ev) => { ev.preventDefault(); if (ev.dataTransfer.files[0]) fn(ev.dataTransfer.files[0]); });
  input.addEventListener('change', (ev) => { if (ev.target.files[0]) fn(ev.target.files[0]); });
}

// ---------- Step 1: backup ----------
dropZone($('#drop-svd'), $('#svd'), async (file) => {
  $('#svd-status').textContent = `Reading ${file.name}…`;
  try {
    await tonesReady;
    const svd = readSvd(await file.arrayBuffer());
    state.svd = svd; state.idx = toneIndex(state.tones, svd.userNames);
    state.slots = Array.from({ length: PATTERNS }, (_, i) => { const p = readPattern(svd, i); return { name: p.name, used: !isEmpty(p) }; });
    const used = state.slots.filter((s) => s.used).length;
    const first = Math.max(0, state.slots.findIndex((s, i) => !s.used && i >= 32));
    $('#start').innerHTML = state.slots.map((s, i) => `<option value="${i}"${i === first ? ' selected' : ''}>${slotName(i)} ${esc(s.name)}${s.used ? ' •' : ''}</option>`).join('');
    $('#svd-status').textContent = `SH-4d backup read: ${used} of 128 patterns hold notes (marked • in the pattern list).${/^sh4d\.svd$/i.test(file.name) ? '' : ' Note: the file you save will be named SH4d.svd.'}`;
    state.picked = [null, null, null, null];
    if (state.song) renderParts();
  } catch (e) { state.svd = null; $('#svd-status').textContent = `Couldn't read ${file.name}: ${e.message}`; }
  showSteps();
});

// ---------- Step 2: MIDI file ----------
dropZone($('#drop'), $('#file'), async (file) => {
  player.stop();
  $('#load-status').textContent = `Reading ${file.name}…`;
  try {
    const song = parseMidi(await file.arrayBuffer());
    if (!song.sources.some((s) => s.notes.length)) throw new Error('This MIDI file has no notes.');
    state.song = song; state.file = file.name; state.picked = [null, null, null, null];
    // Default: the four busiest non-drum parts, in file order, on parts 1-4.
    const busy = song.sources.filter((s) => s.notes.length && !s.isDrum).sort((a, b) => b.notes.length - a.notes.length).slice(0, 4);
    const order = song.sources.filter((s) => busy.includes(s));
    state.assign = Object.fromEntries(order.map((s, k) => [s.id, k]));
    for (const s of song.sources) if (s.isDrum && s.notes.length) state.assign[s.id] = 4;      // drums on the rhythm part
    $('#pname').value = file.name.replace(/\.(mid|midi|rmi|kar)$/i, '').replace(/[^\x20-\x7e]/g, '').slice(0, 16);
    $('#load-status').textContent = '';
    const bars = Math.ceil(song.lengthTicks / (song.ppq * 4));
    $('#source').innerHTML = `<dl class="sh-summary"><dt>File</dt><dd>${esc(file.name)}</dd>
      <dt>Tempo</dt><dd>${song.tempo.toFixed(1)} BPM</dd><dt>Length</dt><dd>${bars} bars of 4/4</dd>
      <dt>Parts</dt><dd>${song.sources.filter((s) => s.notes.length).length}</dd></dl>`;
    if (state.svd) renderParts();
  } catch (e) { state.song = null; $('#load-status').textContent = `Couldn't read ${file.name}: ${e.message}`; }
  showSteps();
});

// ---------- Step 3: parts ----------
function renderParts() {
  stopGm();
  $('#parts tbody').innerHTML = state.song.sources.filter((s) => s.notes.length).map((s) => {
    const k = state.assign[s.id];
    const btns = `<div class="trackbtns sh-five" role="group" aria-label="SH-4d part for ${esc(s.name)}">${[0, 1, 2, 3, 4].map((i) => `<button type="button" class="role" style="--c:var(${PART_VARS[i]})" data-id="${s.id}" data-k="${i}" aria-pressed="${k === i}" title="${k === i ? 'Click again to leave this part out' : `Play ${esc(s.name)} on SH-4d ${i === 4 ? 'rhythm part' : `part ${i + 1}`}`}">${i === 4 ? 'R' : i + 1}</button>`).join('')}</div>`;
    const range = s.isDrum ? '' : `${noteName(s.range[0])}–${noteName(s.range[1])}`;
    return `<tr><td>${esc(s.name)}</td><td class="c-track">${btns}</td><td>${s.channel + 1}</td><td><button class="playbtn" type="button" data-gm="${s.id}" aria-label="Play ${esc(s.name)} with General MIDI sounds" title="Hear this part with its General MIDI sound">${PLAY_ICON}</button> ${esc(s.isDrum ? 'Drums' : GM_NAMES[s.program] ?? '')}</td><td class="c-num">${s.notes.length}</td><td>${range}</td></tr>`;
  }).join('');
  renderTones();
}
$('#parts').addEventListener('click', (ev) => {
  const g = ev.target.closest('[data-gm]');
  if (g) { const s = state.song.sources.find((x) => x.id === g.dataset.gm); playGm(g, { events: s.notes, ppq: state.song.ppq, tempo: state.song.tempo, program: s.program, drums: s.isDrum }); return; }
  const b = ev.target.closest('.role'); if (!b) return;
  const { id } = b.dataset, k = +b.dataset.k;
  if (state.assign[id] === k) delete state.assign[id]; else state.assign[id] = k;
  renderParts();
});

// ---------- Step 4: tones ----------
const sourcesOn = (k) => state.song.sources.filter((s) => state.assign[s.id] === k);
const toneFor = (k) => state.picked[k] ?? (k < 4 && sourcesOn(k)[0] ? gmTone(state.idx, sourcesOn(k)[0].program) : null);
function renderTones() {
  const tb = $('#tones tbody'); tb.innerHTML = '';
  for (let k = 0; k < 5; k++) {
    const src = sourcesOn(k), tr = document.createElement('tr');
    tr.innerHTML = `<td><span class="partdot" style="--c:var(${PART_VARS[k]})"></span>${partName(k)}</td><td>${src.length ? src.map((s) => esc(s.name)).join(', ') : '<span class="small-note">Nothing (the part is cleared)</span>'}</td><td></td>`;
    if (src.length && k === 4) {
      const sel = document.createElement('select');
      sel.setAttribute('aria-label', 'Rhythm kit');
      sel.innerHTML = `<option value="">Keep the pattern's kit</option>` + state.idx.kits.map((t) => `<option value="${t.pc}"${state.picked[4] === t ? ' selected' : ''}>${String(t.pc + 1).padStart(2, '0')} ${esc(t.name)}</option>`).join('');
      sel.addEventListener('change', () => { state.picked[4] = sel.value === '' ? null : state.idx.kits[+sel.value]; update(); });
      tr.lastElementChild.append(sel);
    } else if (src.length) tr.lastElementChild.append(tonePicker(state.idx, toneFor(k), (t) => { state.picked[k] = t; update(); }));
    else tr.lastElementChild.innerHTML = '<span class="small-note">Kept as it is</span>';
    tb.append(tr);
  }
  update();
}

// ---------- Step 5: arrange and preview ----------
['start', 'steps', 'frombar', 'count', 'pname', 'chain', 'blank'].forEach((id) => $('#' + id).addEventListener('change', update));
const player = makePlayer((pi, s) => {
  document.querySelectorAll('.sh-pat').forEach((el) => el.classList.toggle('now', +el.dataset.i === pi));
}, () => { $('#play').textContent = 'Play preview'; document.querySelectorAll('.sh-pat.now').forEach((e) => e.classList.remove('now')); });

// Notes of an arranged pattern as { step, dur, note, vel } per part (ties joined), for roll and preview.
function cellsToNotes(cells) {
  const out = [], open = new Map();
  cells.forEach((notes, s) => {
    const next = new Map();
    for (const n of notes) {
      let e = open.get(n.note);
      if (e) e.dur += 1; else { e = { step: s, dur: 1, note: n.note, vel: n.vel }; out.push(e); }
      if (n.gate > 100) next.set(n.note, e); else e.dur += n.gate / 100 - 1;
    }
    open.clear(); for (const [a, e] of next) open.set(a, e);
  });
  return out;
}

function update() {
  player.stop();
  if (!state.svd || !state.song) return;
  const start = +$('#start').value;
  const r = state.r = arrange(state.song, {
    assign: state.assign, start, steps: +$('#steps').value, fromBar: Math.max(1, +$('#frombar').value || 1),
    count: Math.max(0, +$('#count').value || 0), name: $('#pname').value,
    blank: $('#chain').checked && $('#blank').checked,
  });
  const over = r.pats.filter((p) => state.slots[p.slot].used).map((p) => slotName(p.slot));
  const warn = [...r.warn];
  if (over.length) warn.unshift(`${over.length === 1 ? 'Pattern' : 'Patterns'} ${over.join(', ')} already ${over.length === 1 ? 'holds' : 'hold'} notes: the four synth parts there will be replaced.`);
  if (!Object.keys(state.assign).length) warn.unshift('No MIDI part is on an SH-4d part yet.');
  $('#warnings').innerHTML = warn.map((w) => `<li>${esc(w)}</li>`).join('');
  const tones = [0, 1, 2, 3, 4].map(toneFor);
  state.preview = r.pats.map((p) => ({ len: p.length, tempo: p.tempo, parts: p.parts.map(cellsToNotes) }));
  const box = $('#pats'); box.innerHTML = '';
  state.preview.forEach((pv, i) => {
    const p = r.pats[i], el = document.createElement('div');
    el.className = 'sh-pat'; el.dataset.i = i;
    const bar = p.blank ? 'blank, 2 bars: the chain stops here' : `bar ${(Math.max(1, +$('#frombar').value || 1)) + i * r.per / 16}`;
    el.innerHTML = `<h4>${slotName(p.slot)} ${esc(p.name)} <span>${bar}</span></h4><canvas></canvas>
      <p class="tones">${tones.map((t, k) => (pv.parts[k].length ? `<i style="color:var(${PART_VARS[k]})">${k === 4 ? 'R' : k + 1}</i> ${esc(t?.name ?? (k === 4 ? 'kit kept' : ''))}` : '')).filter(Boolean).join(' · ') || 'No notes'}</p>`;
    drawRoll(el.querySelector('canvas'), pv.parts, pv.len);
    box.append(el);
  });
  $('#play-status').textContent = `${r.pats.length} pattern${r.pats.length === 1 ? '' : 's'} (${slotName(r.pats[0].slot)}${r.pats.length > 1 ? ` to ${slotName(r.pats.at(-1).slot)}` : ''}), ${r.notes} notes, ${Math.round(r.pats[0].tempo)} BPM.`;
  $('#blank').disabled = !$('#chain').checked;
}
$('#play').addEventListener('click', () => { if (player.playing) player.stop(); else { $('#play').textContent = 'Stop'; player.play(state.preview); } });
$('#pats').addEventListener('click', (ev) => { const p = ev.target.closest('.sh-pat'); if (p) { $('#play').textContent = 'Stop'; player.play(state.preview, +p.dataset.i); } });

// ---------- Step 6: save ----------
$('#build').addEventListener('click', () => {
  const r = state.r; if (!r?.pats.length) return;
  const tones = [0, 1, 2, 3, 4].map((k) => (sourcesOn(k).length ? toneFor(k) : null));
  const chain = $('#chain').checked && r.pats.length > 1;
  const out = writePatterns(state.svd, r.pats, tones, chain);
  download(out, 'SH4d.svd');
  $('#build-status').textContent = `Saved SH4d.svd with ${r.pats.length} new pattern${r.pats.length === 1 ? '' : 's'} (${slotName(r.pats[0].slot)}…)${chain ? ', chained' : ''}. Tones: ${tones.map((t, k) => (t ? `${partName(k)} ${toneLabel(t)}` : null)).filter(Boolean).join(', ')}.`;
});
