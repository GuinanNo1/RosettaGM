// MIDI2SH4d page: a Standard MIDI File patched into the user's own SH-4d backup (SH4d.svd).
// Reader/writer and arranger: roland/sh-4d/js/sh4d-core.js (also run by tests/sh4d_check.mjs).
import { parseMidi, alignToMeter, GM_NAMES } from '../../../novation/circuit/js/midifile.js?v=20261220mt';
import { setupMode } from '../../../novation/circuit/js/mode.js';
import { patternPicker, viewSwitch, patternFollower, startPicker } from '../../../js/patview.js?v=20261212bk';
import { readSvd, readPattern, isEmpty, arrange, writePatterns, sourceTone, sh4dgmSourceTone, gmKit, toneLabel, slotName, readMix, drumPad, gmDrumName, DRUM_LO, DRUM_HI, PATTERNS, MAX_NOTES, TIE, RHYTHM } from './sh4d-core.js?v=20261224ls';
const VERSION = '0.13.1';      // MIDI2SH4d (SH4d2MIDI shows the core's VERSION)
import { esc, noteName, loadTones, tonePicker, drawRoll, makePlayer, download, playGm, stopGm, PLAY_ICON, PART_VARS, partName, loadToneAudio, toneAudioBtn, stopToneAudio, sh4dgmSetup, sh4dgmIndex, sh4dgmBase, sh4dgmNote, sh4dgmWrites, loadToneOctaves, toneOctave, hitAudioBtn } from './sh4d-ui.js?v=20261224ls';
loadToneAudio(new URL('../audio/tones/index.json', import.meta.url));   // ▶ = the tone or kit recorded on an SH-4d
loadToneAudio(new URL('../audio/sh4dgm/index.json', import.meta.url));  // ▶ for SH4dGM user tones 001-128
const octsReady = loadToneOctaves(new URL('../data/sh4d-tone-octaves.json?v=20261220', import.meta.url));

const $ = (s) => document.querySelector(s);
const state = { tones: null, svd: null, idx: null, slots: [], song: null, file: '', assign: {}, picked: [null, null, null, null], oct: [0, 0, 0, 0], drumMap: {}, r: null, orig: {}, edPart: 0 };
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
    await tonesReady; await octsReady;
    const svd = readSvd(await file.arrayBuffer());
    const gm = await sh4dgmSetup(svd);   // before state.svd, so a source loaded meanwhile waits for this
    state.svd = svd; state.gm = gm; state.idx = sh4dgmIndex(state.tones, svd, gm);
    $('#toneset').value = state.gm.use ? 'gm' : 'presets'; $('#toneset-note').textContent = sh4dgmNote(state.gm);
    state.slots = Array.from({ length: PATTERNS }, (_, i) => { const p = readPattern(svd, i); return { name: p.name, used: !isEmpty(p) }; });
    const used = state.slots.filter((s) => s.used).length;
    const first = Math.max(0, state.slots.findIndex((s, i) => !s.used && i >= 32));
    startPick.fill(state.slots.map((s) => `${esc(s.name)}${s.used ? ' •' : ''}`), first);
    $('#svd-status').textContent = `SH-4d backup read: ${used} of 128 patterns hold notes (marked • in the pattern list).${/^sh4d\.svd$/i.test(file.name) ? '' : ' Note: the file you save will be named SH4d.svd.'}`;
    state.picked = [null, null, null, null];
    if (state.song) renderParts();
    $('#drop-svd').dispatchEvent(new CustomEvent('loaded', { detail: file.name }));   // js/loadstep.js
  } catch (e) { state.svd = null; $('#svd-status').textContent = `Couldn't read ${file.name}: ${e.message}`; }
  showSteps();
});

// ---------- Step 2: MIDI file ----------
dropZone($('#drop'), $('#file'), async (file) => {
  player.stop();
  $('#load-status').textContent = `Reading ${file.name}…`;
  try {
    const raw = parseMidi(await file.arrayBuffer());
    // Bars follow the meter most of the song is in, not the first one (as MIDI2Aira, PR 143; Ian's Wii Shop: 3/4 + 2/4 lead-in, then 4/4).
    const al = alignToMeter(raw), song = al.changed ? { ...al.song, timeSigChanges: 0 } : al.song;
    state.meterNote = al.changed ? `The file starts in ${raw.timeSig.num}/${raw.timeSig.den}, but most of it is in ${al.meter.num}/${al.meter.den}, so the patterns use ${al.meter.num}/${al.meter.den} bars${al.pad ? `; the song starts after ${Math.round(al.pad / (song.ppq / 4))} sixteenths of silence so the bar lines fall where the ${al.meter.num}/${al.meter.den} part puts them` : ''}.` : '';
    if (!song.sources.some((s) => s.notes.length)) throw new Error('This MIDI file has no notes.');
    state.song = song; state.file = file.name; state.picked = [null, null, null, null]; state.drumMap = {};
    // Default: the four busiest non-drum parts, in file order, on parts 1-4.
    const busy = song.sources.filter((s) => s.notes.length && !s.isDrum).sort((a, b) => b.notes.length - a.notes.length).slice(0, 4);
    const order = song.sources.filter((s) => busy.includes(s));
    state.assign = Object.fromEntries(order.map((s, k) => [s.id, k]));
    for (const s of song.sources) if (s.isDrum && s.notes.length) state.assign[s.id] = 4;      // drums on the rhythm part
    $('#pname').value = file.name.replace(/\.(mid|midi|rmi|kar)$/i, '').replace(/[^\x20-\x7e]/g, '').slice(0, 16);
    $('#load-status').textContent = '';
    const sig = song.timeSig, bars = Math.ceil(song.lengthTicks / (song.ppq * 4 * sig.num / sig.den));
    $('#source').innerHTML = `<dl class="sh-summary"><dt>Tempo</dt><dd>${song.tempo.toFixed(1)} BPM</dd><dt>Length</dt><dd>${bars} bars of ${sig.num}/${sig.den}</dd>
      <dt>Parts</dt><dd>${song.sources.filter((s) => s.notes.length).length}</dd></dl>`;
    if (state.svd) renderParts();
    $('#drop').dispatchEvent(new CustomEvent('loaded', { detail: file.name }));   // js/loadstep.js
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
// Default (SH4dGM): the GM program's preset on parts 1-4, the GS kit's preset kit on R; 'keep' = the pattern's own kit.
const toneFor = (k) => {
  const p = state.picked[k], s = sourcesOn(k)[0];
  if (p === 'keep') return null;
  if (p) return p;
  return s ? (k < 4 ? (state.gm?.use ? sh4dgmSourceTone(state.idx, s, state.gm.bank) : sourceTone(state.idx, s)) : gmKit(state.idx, s.program)) : null;
};
// Tone set: SH4dGM user tones 001-128 (default) or the SH-4d presets. Changing it resets parts 1-4 to the new defaults.
$('#toneset').addEventListener('change', () => {
  if (!state.gm) return;
  state.gm.use = $('#toneset').value === 'gm' && !!state.gm.bank && state.gm.st !== 'none';
  $('#toneset').value = state.gm.use ? 'gm' : 'presets';
  state.idx = sh4dgmIndex(state.tones, state.svd, state.gm); $('#toneset-note').textContent = sh4dgmNote(state.gm);
  state.picked = [null, null, null, null, state.picked[4]];
  if (state.song) renderTones();
});
// After a tone or kit change: stop its ▶ and show it only when there's a recording.
$('#tones').addEventListener('change', () => { stopToneAudio(); document.querySelectorAll('#tones .playbtn, #drummap .playbtn').forEach((b) => b.sync?.()); renderKitNote(); });
function renderTones() {
  stopToneAudio();
  const tb = $('#tones tbody'); tb.innerHTML = '';
  for (let k = 0; k < 5; k++) {
    const src = sourcesOn(k), tr = document.createElement('tr');
    tr.innerHTML = `<td><span class="partdot" style="--c:var(${PART_VARS[k]})"></span>${partName(k)}</td><td>${src.length ? src.map((s) => esc(s.name)).join(', ') : '<span class="small-note">Nothing (the part is cleared)</span>'}</td><td></td>`;
    if (src.length && k === 4) {
      const sel = document.createElement('select');
      sel.setAttribute('aria-label', 'Rhythm kit');
      const cur = toneFor(4);
      sel.innerHTML = `<option value="keep"${cur ? '' : ' selected'}>Keep the pattern's kit</option>` + state.idx.kits.map((t) => `<option value="${t.pc}"${cur === t ? ' selected' : ''}>${String(t.pc + 1).padStart(2, '0')} ${esc(t.name)}</option>`).join('');
      sel.addEventListener('change', () => { state.picked[4] = sel.value === 'keep' ? 'keep' : state.idx.kits[+sel.value]; update(); });
      tr.lastElementChild.append(sel);
    } else if (src.length) tr.lastElementChild.append(tonePicker(state.idx, toneFor(k), (t) => { state.picked[k] = t; update(); }));
    else tr.lastElementChild.innerHTML = '<span class="small-note">Kept as it is</span>';
    if (src.length) tr.lastElementChild.prepend(toneAudioBtn(() => toneFor(k)));
    const oc = document.createElement('td');
    if (src.length && k < 4) {
      const sel = document.createElement('select');
      sel.setAttribute('aria-label', `${partName(k)} octave`); sel.title = 'Where the part sounds, compared with the MIDI file. The preview follows it.';
      sel.innerHTML = [-3, -2, -1, 0, 1, 2, 3].map((o) => `<option value="${o}"${o === state.oct[k] ? ' selected' : ''}>${o ? `${o > 0 ? '+' : '−'}${Math.abs(o)} octave${Math.abs(o) > 1 ? 's' : ''}` : 'As the MIDI file'}</option>`).join('');
      sel.addEventListener('change', () => { state.oct[k] = +sel.value; update(); });
      oc.append(sel, Object.assign(document.createElement('div'), { className: 'small-note oct-note' }));
      oc.lastChild.dataset.k = k;
    }
    tr.append(oc);
    tb.append(tr);
  }
  renderDrums();
  update();
}

// Drum map (20 Dec 2026, Ian): each GM drum note on the rhythm part -> a pad (36-62) of the kit, or left out.
// ▶ GM plays the MIDI file's sound, ▶ SH-4d the picked pad of the chosen kit (recorded hits).
// The kit for the ▶: the picked one, or with "Keep the pattern's kit" the kit in the first pattern slot.
const kitPc = () => {
  const t = toneFor(4); if (t) return t.pc;
  const m = state.svd && readMix(state.svd, startPick.value).parts[4];
  return m && m.msb === 86 && m.lsb === 64 ? m.pc : null;
};
function drumNotesUsed() {
  const c = new Map();
  for (const s of sourcesOn(4)) for (const n of s.notes) c.set(n.note, (c.get(n.note) ?? 0) + 1);
  return [...c].sort((a, b) => a[0] - b[0]);
}
const PADS = Array.from({ length: DRUM_HI - DRUM_LO + 1 }, (_, i) => DRUM_LO + i);
function renderKitNote() {
  const pc = kitPc(), t = state.idx?.kits[pc];
  $('#drum-kit').textContent = t ? `Pads of ${String(pc + 1).padStart(2, '0')} ${t.name}.` : "The pattern's kit isn't a preset kit, so the SH-4d ▶ can't play its pads.";
}
function renderDrums() {
  const used = state.song ? drumNotesUsed() : [];
  $('#drum-box').hidden = !used.length;
  const tb = $('#drummap tbody'); tb.innerHTML = '';
  for (const [note, count] of used) {
    const pad = drumPad(note, state.drumMap), tr = document.createElement('tr');
    const moved = pad != null && pad !== note && !(note === 35 && pad === 36) && !(note in state.drumMap);
    tr.innerHTML = `<td><button class="playbtn" type="button" data-gmdrum="${note}" aria-label="Play ${esc(gmDrumName(note))} with General MIDI sounds" title="Hear the General MIDI sound">${PLAY_ICON}</button> ${note} ${esc(gmDrumName(note))}</td><td class="c-num">${count}</td><td></td><td class="small-note">${moved ? 'Not in the kit: moved to a similar pad' : ''}</td>`;
    const sel = document.createElement('select');
    sel.setAttribute('aria-label', `SH-4d pad for ${gmDrumName(note)}`); sel.dataset.note = note;
    sel.innerHTML = PADS.map((n) => `<option value="${n}"${n === pad ? ' selected' : ''}>${n} ${esc(gmDrumName(n))}</option>`).join('') + `<option value=""${pad == null ? ' selected' : ''}>Leave out</option>`;
    const btn = hitAudioBtn(() => { const pc = kitPc(), n = drumPad(note, state.drumMap); return pc == null || n == null ? null : { pc, note: n }; });
    tr.children[2].append(btn, sel);
    tb.append(tr);
  }
  if (used.length) renderKitNote();
}
$('#drummap').addEventListener('change', (ev) => {
  const s = ev.target.closest('select'); if (!s) return;
  state.drumMap[s.dataset.note] = s.value; stopToneAudio(); renderDrums(); update();
});
$('#drummap').addEventListener('click', (ev) => {
  const g = ev.target.closest('[data-gmdrum]'); if (!g) return;
  const note = +g.dataset.gmdrum;
  playGm(g, { events: [{ tick: 0, dur: 48, note, vel: 100 }], ppq: 96, tempo: 120, program: 0, drums: true });
});

// ---------- Step 5: arrange and preview ----------
const startPick = startPicker($('#start-bank'), $('#start-num'), () => update());
['steps', 'frombar', 'count', 'pname', 'chain', 'blank'].forEach((id) => $('#' + id).addEventListener('change', update));
const player = makePlayer((pi, s) => {
  document.querySelectorAll('.sh-pat').forEach((el) => el.classList.toggle('now', +el.dataset.i === pi));
  if (state.r?.pats[pi]) follow.at(pi, state.r.pats[pi].slot, document.querySelector(`.sh-pat[data-i="${pi}"]`));
  document.querySelectorAll('#ed-grid button.play').forEach((e) => e.classList.remove('play'));
  if (state.r?.pats[pi] === editPat()) document.querySelectorAll(`#ed-grid button[data-s="${s}"]`).forEach((e) => e.classList.add('play'));
}, () => {
  $('#play').textContent = 'Play preview'; $('#ed-play').setAttribute('aria-pressed', 'false'); follow.reset();
  document.querySelectorAll('.sh-pat.now').forEach((e) => e.classList.remove('now'));
  document.querySelectorAll('#ed-grid button.play').forEach((e) => e.classList.remove('play'));
});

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

// Octaves (20 Dec 2026): each tone sounds some octaves above or below the notes it's given (toneOct).
// Notes are written moved by (octave box - toneOct), so the SH-4d plays the part where the box says;
// the preview plays the written notes moved by toneOct, i.e. what the SH-4d will play.
const toneOct = (k) => (k < 4 ? toneOctave(toneFor(k), state.svd) : { oct: 0, how: null });
const sounding = (cells, by) => cellsToNotes(cells).map((e) => (by ? { ...e, note: e.note + by } : e));
const previewOf = (p) => ({ len: p.length, tempo: p.tempo, parts: p.parts.map((c, k) => sounding(c, k < 4 ? 12 * toneOct(k).oct : 0)) });
// Move part k's notes by `by` semitones; a note that would leave 0-127 is folded back by octaves.
function shiftPart(pats, k, by) {
  if (!by) return 0;
  let folded = 0;
  for (const p of pats) for (const cell of p.parts[k]) for (const n of cell) {
    let v = n.note + by;
    if (v < 0 || v > 127) { folded++; while (v < 0) v += 12; while (v > 127) v -= 12; }
    n.note = v;
  }
  return folded;
}
function octaveNotes() {
  document.querySelectorAll('#tones .oct-note').forEach((el) => {
    const { oct, how } = toneOct(+el.dataset.k);
    el.textContent = !how ? "Tone's octave not known: check with its ▶." : !oct ? `Tone plays as written (${how === 'measured' ? 'measured' : 'its Octave setting'}).`
      : `Tone sounds ${Math.abs(oct)} octave${Math.abs(oct) > 1 ? 's' : ''} ${oct > 0 ? 'higher' : 'lower'} than written (${how === 'measured' ? 'measured' : 'its Octave setting'}): notes are written to make up for it.`;
  });
}
function renderPats() {
  const r = state.r;
  const tones = [0, 1, 2, 3, 4].map(toneFor);
  const box = $('#pats'); box.innerHTML = '';
  state.preview.forEach((pv, i) => {
    const p = r.pats[i], el = document.createElement('div');
    el.className = 'sh-pat'; el.dataset.i = i;
    const bar = p.blank ? 'blank, 2 bars: the chain stops here' : `bar ${(Math.max(1, +$('#frombar').value || 1)) + i * r.bars}`;
    const ed = state.orig[p.slot] ? ' <em class="sh-edited">edited</em>' : '';
    el.innerHTML = `<h4>${slotName(p.slot)} ${esc(p.name)}${ed} <span>${bar}</span></h4><canvas></canvas>
      <p class="tones">${tones.map((t, k) => (pv.parts[k].length ? `<i style="color:var(${PART_VARS[k]})">${k === 4 ? 'R' : k + 1}</i> ${esc(t?.name ?? (k === 4 ? 'kit kept' : ''))}` : '')).filter(Boolean).join(' · ') || 'No notes'}</p>`;
    drawRoll(el.querySelector('canvas'), pv.parts, pv.len);
    box.append(el);
  });
}

function update() {
  player.stop();
  if (!state.svd || !state.song) return;
  const start = startPick.value;
  const r = state.r = arrange(state.song, {
    assign: state.assign, start, steps: +$('#steps').value, fromBar: Math.max(1, +$('#frombar').value || 1),
    count: Math.max(0, +$('#count').value || 0), name: $('#pname').value,
    blank: $('#chain').checked && $('#blank').checked, drumMap: state.drumMap,
  });
  let folded = 0;
  for (let k = 0; k < 4; k++) folded += shiftPart(r.pats, k, 12 * (state.oct[k] - toneOct(k).oct));
  octaveNotes();
  const over = r.pats.filter((p) => state.slots[p.slot].used).map((p) => slotName(p.slot));
  const warn = [...(state.meterNote ? [state.meterNote] : []), ...r.warn];
  if (folded) warn.push(`${folded} note step${folded > 1 ? 's' : ''} moved back an octave or more: the octave setting took them outside the SH-4d's note range.`);
  if (over.length) warn.unshift(`${over.length === 1 ? 'Pattern' : 'Patterns'} ${over.join(', ')} already ${over.length === 1 ? 'holds' : 'hold'} notes: the four synth parts there will be replaced.`);
  if (!Object.keys(state.assign).length) warn.unshift('No MIDI part is on an SH-4d part yet.');
  $('#warnings').innerHTML = warn.map((w) => `<li>${esc(w)}</li>`).join('');
  state.orig = {};                                           // a rebuild drops hand edits
  state.preview = r.pats.map(previewOf);
  renderPats();
  picker.set(r.pats.map((p) => p.slot));
  renderEditor();
  $('#play-status').textContent = `${r.pats.length} pattern${r.pats.length === 1 ? '' : 's'} (${slotName(r.pats[0].slot)}${r.pats.length > 1 ? ` to ${slotName(r.pats.at(-1).slot)}` : ''}), ${r.notes} notes, ${Math.round(r.pats[0].tempo)} BPM.`;
  $('#blank').disabled = !$('#chain').checked;
}
$('#play').addEventListener('click', () => { if (player.playing) player.stop(); else { player.stop(); $('#play').textContent = 'Stop'; player.play(state.preview); } });
$('#pats').addEventListener('click', (ev) => { const p = ev.target.closest('.sh-pat'); if (p) { player.stop(); $('#play').textContent = 'Stop'; player.play(state.preview, +p.dataset.i); } });

// ---------- Pattern views: edit a single pattern (always) / view all patterns (Advanced) ----------
const picker = patternPicker($('#ed-bank'), $('#ed-num'), () => { renderEditor(); if (player.looping >= 0) edLoop(); });
const views = viewSwitch($('#views'), () => { if (state.r) renderEditor(); });
const follow = patternFollower(views, picker);   // the view keeps up with the pattern playing
const editPat = () => state.r?.pats.find((p) => p.slot === picker.slot());
const clone = (p) => JSON.parse(JSON.stringify(p));
$('#ed-parts').innerHTML = [0, 1, 2, 3, 4].map((k) => `<button type="button" class="role" style="--c:var(${PART_VARS[k]})" data-k="${k}" aria-pressed="${k === 0}" title="Edit ${partName(k)}">${k === 4 ? 'R' : k + 1}</button>`).join('');
$('#ed-parts').addEventListener('click', (ev) => { const b = ev.target.closest('[data-k]'); if (!b) return; state.edPart = +b.dataset.k; renderEditor(); });

// Rows shown for a part: the rhythm part's 27 kit notes; a synth part's notes with room around
// them, at least two octaves (C3-B4 when empty).
function rowsFor(p, k) {
  if (k === RHYTHM) return Array.from({ length: 27 }, (_, i) => 62 - i);
  const ns = p.parts[k].flat().map((n) => n.note);
  let lo = ns.length ? Math.min(...ns) - 2 : 48, hi = ns.length ? Math.max(...ns) + 2 : 71;
  while (hi - lo < 23) { hi++; if (hi - lo < 23) lo--; }
  lo = Math.max(0, lo); hi = Math.min(127, hi);
  return Array.from({ length: hi - lo + 1 }, (_, i) => hi - i);
}
const held = (cells, s, note) => s > 0 && cells[s - 1].some((n) => n.note === note && n.gate >= TIE);

function renderEditor() {
  const p = editPat(), grid = $('#ed-grid');
  if (!p) { grid.innerHTML = ''; return; }
  if (document.activeElement !== $('#ed-name')) $('#ed-name').value = p.name;
  const k = state.edPart, cells = p.parts[k];
  document.querySelectorAll('#ed-parts [data-k]').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.k === k)));
  let g = '<b></b>';
  for (let s = 0; s < p.length; s++) g += `<u class="${s % 4 ? '' : 'beat'}">${s % 4 ? '' : s + 1}</u>`;
  for (const note of rowsFor(p, k)) {
    const label = k === RHYTHM ? `${note} ${gmDrumName(note)}` : noteName(note);
    g += `<b class="${k !== RHYTHM && note % 12 === 0 ? 'oct' : ''}" title="${esc(label)}">${esc(label)}</b>`;
    for (let s = 0; s < p.length; s++) {
      const n = cells[s].find((x) => x.note === note);
      const cls = n ? (held(cells, s, note) ? 'tie' : 'on') : '';
      g += `<button type="button" data-s="${s}" data-n="${note}" class="${cls}${s % 4 ? '' : ' beat'}" title="${esc(label)}, step ${s + 1}${n ? `, velocity ${n.vel}` : ''}" aria-pressed="${!!n}"></button>`;
    }
  }
  grid.style.setProperty('--n', p.length);
  grid.style.setProperty('--c', `var(${PART_VARS[k]})`);
  grid.style.setProperty('--lab', k === RHYTHM ? '9.5em' : '3.2em');
  grid.innerHTML = g;
  $('#ed-reset').disabled = !state.orig[p.slot];
  $('#ed-status').textContent = '';
}

// An edit changes the arranged pattern in place (the download writes it) and its preview entry
// (a running preview hears it on the next pass).
function changed(p, before) {
  if (!state.orig[p.slot]) state.orig[p.slot] = before;
  state.preview[state.r.pats.indexOf(p)] = previewOf(p);
  renderPats(); renderEditor();
}
$('#ed-grid').addEventListener('click', (ev) => {
  const btn = ev.target.closest('button'), p = editPat(); if (!btn || !p) return;
  const before = clone(p), cells = p.parts[state.edPart], note = +btn.dataset.n;
  let s = +btn.dataset.s;
  if (cells[s].some((x) => x.note === note)) {               // remove the whole (tied) note
    while (held(cells, s, note)) s--;
    for (let go = true; go && s < cells.length; s++) {
      const i = cells[s].findIndex((x) => x.note === note); if (i < 0) break;
      go = cells[s][i].gate >= TIE; cells[s].splice(i, 1);
    }
  } else {
    if (cells[s].length >= MAX_NOTES) { $('#ed-status').textContent = `Step ${s + 1} already has ${MAX_NOTES} notes.`; return; }
    if (held(cells, s, note)) return;
    cells[s].push({ note, vel: Math.max(1, Math.min(127, Math.round(+$('#ed-vel').value || 100))), gate: 80 });
  }
  changed(p, before);
});
$('#ed-name').addEventListener('input', () => {
  const p = editPat(); if (!p) return;
  const before = clone(p);
  p.name = $('#ed-name').value.replace(/[^\x20-\x7e]/g, '').slice(0, 16);
  changed(p, before);
});
$('#ed-clear').addEventListener('click', () => {
  const p = editPat(); if (!p) return; const before = clone(p);
  p.parts[state.edPart] = p.parts[state.edPart].map(() => []);
  changed(p, before);
});
$('#ed-reset').addEventListener('click', () => {
  const p = editPat(); if (!p || !state.orig[p.slot]) return;
  Object.assign(p, state.orig[p.slot]); delete state.orig[p.slot];
  state.preview[state.r.pats.indexOf(p)] = previewOf(p);
  $('#ed-name').value = p.name;
  renderPats(); renderEditor();
});
// Play loops the pattern being edited; picking another pattern while it loops moves the loop there.
const edLoop = () => {
  const p = editPat(); if (!p) return;
  player.stop(); player.play(state.preview, state.r.pats.indexOf(p), true);
  $('#ed-play').setAttribute('aria-pressed', 'true');
};
$('#ed-play').addEventListener('click', edLoop);
$('#ed-stop').addEventListener('click', () => player.stop());


// ---------- Step 6: save ----------
$('#build').addEventListener('click', () => {
  const r = state.r; if (!r?.pats.length) return;
  const tones = [0, 1, 2, 3, 4].map((k) => (sourcesOn(k).length ? toneFor(k) : null));
  const chain = $('#chain').checked && r.pats.length > 1;
  const out = writePatterns(sh4dgmBase(state.svd, state.gm), r.pats, tones, chain);
  download(out, 'SH4d.svd');
  $('#build-status').textContent = `Saved SH4d.svd with ${r.pats.length} new pattern${r.pats.length === 1 ? '' : 's'} (${slotName(r.pats[0].slot)}…)${chain ? ', chained' : ''}. Tones: ${tones.map((t, k) => (t ? `${partName(k)} ${toneLabel(t)}` : null)).filter(Boolean).join(', ')}.${sh4dgmWrites(state.gm) ? ' SH4dGM v0.1 written to user tones 001-128.' : ''}`;
});
