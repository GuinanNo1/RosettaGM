// SH4dDECK: load an SH-4d backup (SH4d.svd), pick a pattern chain (or a single pattern), and change
// each part's tone, octave, level, pan, mute and effect sends for the whole chain or one pattern,
// then save SH4d.svd. Reader and field offsets: sh4d-core.js (readMix / setMix / patternGroups).
import { readSvd, readPattern, partNotes, patternGroups, chainFrom, readMix, setMix, transposePart, toneIndex, slotName, writeSongChain, REC, PARTS } from './sh4d-core.js?v=20261224b';
import { esc, loadTones, tonePicker, drawRoll, makePlayer, download, noteName, partName, PART_VARS, loadToneAudio, toneAudioBtn, stopToneAudio } from './sh4d-ui.js?v=20261224b';
import { drumGrid } from './drum-grid.js?v=20261224lt';
import { songPanel } from './song-chain-ui.js?v=20261224lt';
import { infoTip } from '../../../js/infotip.js?v=20261224a';

const VERSION = '0.5.1';
const $ = (s) => document.querySelector(s);
$('#version').textContent = `v${VERSION}`;
const state = { svd: null, idx: null, groups: [], g: -1, scope: 'all', dirty: new Set(), undo: [], unsaved: false, file: '' };
const tonesReady = loadTones(new URL('../data/sh4d-tones.json?v=20261212e', import.meta.url)).then((t) => (state.tones = t));
const audioReady = loadToneAudio(new URL('../audio/tones/index.json', import.meta.url));

const songUi = songPanel({ getSvd: () => state.svd, getGroup: () => state.groups[state.g], writeChain });
const grid = drumGrid({
  getSvd: () => state.svd, getSlots: () => state.groups[state.g]?.slots ?? [],
  edit: (slot, fn) => edit([slot], fn),
  onPattern: (slot) => { if (state.scope !== 'all') { setScope(slot); renderAll(); } },
  onPlay: () => { player.stop(); stopToneAudio(); },
});
$('#dg-undo').addEventListener('click', () => $('#undo').click());
$('#mix-help').append(infoTip(`One column per part, like the SH-4d's MIXER screen.

Level: the MIXER volume (the OSC sliders). Part level: a second volume stored with the part (AMP LEVEL knob, or Level in PATTERN SETTINGS). They multiply, so either one turns a part down. Pattern: the whole pattern's volume.

Reverb, Chorus, Delay: sends to the pattern effects. On the rhythm part they multiply each instrument's own send.

A dimmed fader with an empty box means the patterns differ: moving it sets them all. Octave moves every note of the part.`, 'Help for the mixer').btn);

// ---------- load ----------
const zone = $('#drop-svd');
['dragover', 'dragenter'].forEach((e) => zone.addEventListener(e, (ev) => { ev.preventDefault(); zone.classList.add('over'); }));
['dragleave', 'drop'].forEach((e) => zone.addEventListener(e, () => zone.classList.remove('over')));
zone.addEventListener('drop', (ev) => { ev.preventDefault(); if (ev.dataTransfer.files[0]) load(ev.dataTransfer.files[0]); });
$('#svd').addEventListener('change', (ev) => { if (ev.target.files[0]) load(ev.target.files[0]); });
const loaded = () => zone.dispatchEvent(new CustomEvent('loaded', { detail: state.file }));   // the box shrinks (js/loadstep.js)

async function load(file) {
  if (state.unsaved && !confirm('Load another backup? Your changes to this one will be lost.')) { loaded(); return; }
  player.stop(); grid.stop(); stopToneAudio();
  $('#svd-status').textContent = `Reading ${file.name}…`;
  try {
    await tonesReady; await audioReady;
    const svd = readSvd(await file.arrayBuffer());
    Object.assign(state, { svd, idx: toneIndex(state.tones, svd.userNames), groups: patternGroups(svd), g: -1, scope: 'all', undo: [], unsaved: false, file: file.name });
    state.dirty.clear();
    const chains = state.groups.filter((g) => g.chain).length;
    $('#svd-status').textContent = `SH-4d backup read: ${chains} pattern chain${chains === 1 ? '' : 's'} and ${state.groups.length - chains} other pattern${state.groups.length - chains === 1 ? '' : 's'} with notes.`;
    renderGroups();
    if (state.groups.length) pickGroup(state.groups.findIndex((g) => g.chain) >= 0 ? state.groups.findIndex((g) => g.chain) : 0);
    songUi.load();
    document.querySelectorAll('.after-load').forEach((e) => { e.hidden = false; });
    loaded();
  } catch (e) {
    state.svd = null; state.unsaved = false; $('#svd-status').textContent = `Couldn't read ${file.name}: ${e.message}`;
    document.querySelectorAll('.after-load').forEach((e) => { e.hidden = true; });
  }
}

// ---------- groups ----------
const pat = (slot) => readPattern(state.svd, slot);
function renderGroups() {
  $('#groups').innerHTML = state.groups.map((g, i) => {
    const first = pat(g.slots[0]), last = g.slots[g.slots.length - 1];
    const what = g.chain ? `Chain ${slotName(g.slots[0])} → ${slotName(last)} · ${g.slots.length} patterns${g.loop != null ? ', loops' : ''}` : `Pattern ${slotName(g.slots[0])}`;
    const edited = g.slots.some((s) => state.dirty.has(s)) ? ' <span class="sh-edited">edited</span>' : '';
    return `<button type="button" class="proj" data-g="${i}" aria-pressed="${i === state.g}"><span class="pn">${g.chain ? '⛓' : '·'}</span><span class="pt">${esc(first.name) || slotName(g.slots[0])}${edited}</span><span class="pm">${what}</span></button>`;
  }).join('') || '<p class="hint">No pattern in this backup holds notes.</p>';
}
$('#groups').addEventListener('click', (ev) => { const b = ev.target.closest('[data-g]'); if (b) pickGroup(+b.dataset.g); });

function pickGroup(i) {
  player.stop(); stopToneAudio();
  state.g = i;
  grid.group();
  const g = state.groups[i];
  $('#scope-mode').innerHTML = g.slots.length > 1 ? `<option value="all">All ${g.slots.length} patterns in the chain</option><option value="one">One pattern</option>` : '<option value="one">This pattern</option>';
  setScope(g.slots.length > 1 ? 'all' : g.slots[0]);
  renderGroups(); renderAll();
}
// Pattern picker: bank (1-8) then number (01-16), limited to the patterns of the chain.
const bankOf = (s) => Math.floor(s / 16), numOf = (s) => s % 16;
function setScope(scope) {
  const slots = state.groups[state.g].slots;
  state.scope = scope === 'all' ? 'all' : String(scope);
  $('#scope-mode').value = scope === 'all' ? 'all' : 'one';
  $('#scope-pat').hidden = scope === 'all';
  const cur = scope === 'all' ? slots[0] : +scope;
  const banks = [...new Set(slots.map(bankOf))];
  $('#scope-bank').innerHTML = banks.map((b) => `<option value="${b}"${b === bankOf(cur) ? ' selected' : ''}>${b + 1}</option>`).join('');
  $('#scope-num').innerHTML = slots.filter((s) => bankOf(s) === bankOf(cur)).map((s) => `<option value="${s}"${s === cur ? ' selected' : ''}>${String(numOf(s) + 1).padStart(2, '0')} ${esc(pat(s).name)}</option>`).join('');
}
$('#scope-mode').addEventListener('change', () => { setScope($('#scope-mode').value === 'all' ? 'all' : +$('#scope-num').value); renderAll(); });
$('#scope-bank').addEventListener('change', () => { setScope(state.groups[state.g].slots.find((s) => bankOf(s) === +$('#scope-bank').value)); renderAll(); });
$('#scope-num').addEventListener('change', () => { setScope(+$('#scope-num').value); renderAll(); });
const scopeSlots = () => (state.scope === 'all' ? state.groups[state.g].slots : [+state.scope]);

// ---------- edits (with undo: the records touched, before the change) ----------
function edit(slots, fn) {
  state.undo.push(slots.map((s) => [s, state.svd.u8.slice(state.svd.base + s * REC, state.svd.base + (s + 1) * REC)]));
  if (state.undo.length > 200) state.undo.shift();
  const ok = fn();
  slots.forEach((s) => state.dirty.add(s)); state.unsaved = true;
  renderAll(); renderGroups();
  return ok;
}
$('#undo').addEventListener('click', () => {
  const u = state.undo.pop(); if (!u) return;
  state.unsaved = true;
  for (const [s, bytes] of u) state.svd.u8.set(bytes, state.svd.base + s * REC);
  if (u.song) {   // a song written as a chain: the groups change back too
    for (const s of u.song.clean) state.dirty.delete(s);
    if (state.svd.sysChain != null) state.svd.u8[state.svd.sysChain] = u.song.chainOn ? 1 : 0;
    state.svd.chainOn = u.song.chainOn;
    regroup(u.song.from);
    songUi.refresh();
    return;
  }
  renderAll(); renderGroups();
});
// Find the groups again and pick the one with pattern `slot`.
function regroup(slot) {
  state.groups = patternGroups(state.svd);
  if (state.groups.length) pickGroup(Math.max(0, state.groups.findIndex((g) => g.slots.includes(slot))));
}
// Step 4: the song as a pattern chain in the backup.
function writeChain(plan, end, to) {
  const slots = plan.map((_, i) => to + i);
  const u = slots.map((s) => [s, state.svd.u8.slice(state.svd.base + s * REC, state.svd.base + (s + 1) * REC)]);
  u.song = { chainOn: state.svd.chainOn, clean: slots.filter((s) => !state.dirty.has(s)), from: state.groups[state.g]?.slots[0] };
  state.undo.push(u);
  writeSongChain(state.svd, plan, end, to);
  slots.forEach((s) => state.dirty.add(s)); state.unsaved = true;
  regroup(to);
  songUi.refresh();
}

// ---------- mixer (laid out like the SH-4d's MIXER screen: a column per part) ----------
const same = (vals) => (vals.every((v) => v === vals[0]) ? vals[0] : null);
const panText = (v) => (v === 0 ? 'C' : v < 0 ? `L${-v}` : `R${v}`);
// A fader (range) with a number box under or beside it; both carry data-k/data-f, commit on change.
function fader(k, f, vals, lo, hi, label, vertical) {
  const v = same(vals), mixed = v == null;
  return `<div class="sh-fader${vertical ? ' vert' : f === 'pan' ? ' pan' : ''}${mixed ? ' mixed' : ''}"><input type="range" min="${lo}" max="${hi}" value="${mixed ? vals[0] : v}" data-k="${k}" data-f="${f}" aria-label="${label}">`
    + `<input type="number" min="${lo}" max="${hi}" value="${mixed ? '' : v}" placeholder="mixed" data-k="${k}" data-f="${f}" aria-label="${label} value">`
    + (f === 'pan' ? `<span class="sh-pantext">${mixed ? '' : panText(v)}</span>` : '') + '</div>';
}
const ROWS = [['rev', 'Reverb'], ['cho', 'Chorus'], ['dly', 'Delay']];

function renderAll() {
  if (state.g < 0) return;
  const slots = scopeSlots(), mixes = slots.map((s) => readMix(state.svd, s)), pats = slots.map(pat);
  const K = [0, 1, 2, 3, 4], vals = (k, f) => mixes.map((m) => m.parts[k][f]);
  const info = K.map((k) => {
    const notes = pats.flatMap((p) => partNotes(p.parts[k]));
    const lo = notes.length ? Math.min(...notes.map((e) => e.note)) : null, hi = notes.length ? Math.max(...notes.map((e) => e.note)) : null;
    return { notes, lo, hi, range: k === 4 ? `${notes.length} hits` : notes.length ? `${noteName(lo)}–${noteName(hi)}` : 'no notes' };
  });
  const col = (k) => `style="--c: var(${PART_VARS[k]})"`;
  const row = (label, cell, master = '', cls = '') => `<tr class="${cls}"><th scope="row">${label}</th>${K.map((k) => `<td ${col(k)}>${cell(k)}</td>`).join('')}<td class="sh-master">${master}</td></tr>`;
  const pl = mixes.map((m) => m.level);
  $('#mix').innerHTML = `<thead><tr><th></th>${K.map((k) => {
      const mv = same(vals(k, 'mute'));
      return `<th ${col(k)} scope="col"><span class="sh-partno">${k === 4 ? 'R' : k + 1}</span><span class="sh-partname">${partName(k)}</span><span class="small-note">${info[k].range}</span>`
        + `<button type="button" class="sh-mute${mv == null ? ' mixed' : ''}" data-k="${k}" data-f="mute" aria-pressed="${mv === 1}" title="Mute ${partName(k)}">${mv === 1 ? 'Muted' : mv == null ? 'Some muted' : 'Mute'}</button></th>`;
    }).join('')}<th class="sh-master" scope="col"><span class="sh-partno">P</span><span class="sh-partname">Pattern</span></th></tr></thead><tbody>`
    + row('Tone', () => '', '', 'sh-tonerow')
    + row('Octave', (k) => (k < 4 ? `<button type="button" class="btn small" data-oct="-12" data-k="${k}" title="Move ${partName(k)} down an octave"${info[k].notes.length ? '' : ' disabled'}>−</button><button type="button" class="btn small" data-oct="12" data-k="${k}" title="Move ${partName(k)} up an octave"${info[k].notes.length ? '' : ' disabled'}>+</button>` : ''))
    + row('Level', (k) => fader(k, 'mix', vals(k, 'mix'), 0, 127, `${partName(k)} level`, true), fader(0, 'patLevel', pl, 0, 127, 'Pattern level', true), 'sh-levelrow')
    + row('Pan', (k) => fader(k, 'pan', vals(k, 'pan'), -64, 63, `${partName(k)} pan`))
    + ROWS.map(([f, label]) => row(label, (k) => fader(k, f, vals(k, f), 0, 127, `${partName(k)} ${label.toLowerCase()} send`))).join('')
    + row('Part level', (k) => fader(k, 'level', vals(k, 'level'), 0, 127, `${partName(k)} part level`), '', 'sh-sep')
    + '</tbody>';
  // Tone pickers (kit for the rhythm part)
  const cells = $('#mix').querySelectorAll('.sh-tonerow td');
  for (const k of K) {
    const cell = cells[k], ms = mixes.map((m) => m.parts[k]);
    const tones = ms.map((m) => state.idx.get(m.msb, m.lsb, m.pc)), cur = tones[0];
    const mixed = !tones.every((t, j) => (t ? t === tones[0] : ms[j].pc === ms[0].pc && ms[j].msb === ms[0].msb));
    const setTone = (t) => edit(slots, () => slots.forEach((s) => setMix(state.svd, s, k, 'tone', t)));
    if (k === 4) {
      const picker = document.createElement('select'); picker.setAttribute('aria-label', 'Rhythm kit');
      picker.innerHTML = (cur ? '' : `<option value="">Unknown kit (bank ${ms[0].msb}, ${ms[0].pc + 1})</option>`)
        + state.idx.kits.map((t, j) => `<option value="${j}"${t === cur ? ' selected' : ''}>${esc(t.name)}</option>`).join('');
      picker.addEventListener('change', () => { const t = state.idx.kits[+picker.value]; if (t) setTone(t); });
      cell.append(picker);
    } else if (cur) {
      cell.append(tonePicker(state.idx, cur, setTone));
    } else {
      cell.innerHTML = `<span class="small-note">Unknown tone (bank ${ms[0].msb}/${ms[0].lsb}, ${ms[0].pc + 1})</span> `;
      const b = document.createElement('button'); b.type = 'button'; b.className = 'linkbtn'; b.textContent = 'pick one';
      b.addEventListener('click', () => { cell.innerHTML = ''; cell.append(tonePicker(state.idx, state.idx.all[0], setTone)); });
      cell.append(b);
    }
    if (mixed) cell.insertAdjacentHTML('beforeend', '<div class="small-note">Mixed tones: a pick sets them all.</div>');
    cell.prepend(toneAudioBtn(() => (k === 4 ? state.idx.kits[+cell.querySelector('select')?.value] : currentTone(cell)) ?? cur));
  }
  renderRolls(slots);
  const n = state.dirty.size;
  $('#save-status').textContent = n ? `${n} pattern${n > 1 ? 's' : ''} changed: ${[...state.dirty].sort((a, b) => a - b).map(slotName).join(', ')}.` : 'Nothing changed yet.';
  $('#undo').disabled = $('#dg-undo').disabled = !state.undo.length;
  if (state.scope !== 'all') grid.show(+state.scope);
  grid.draw();
}
function currentTone(cell) {
  const [g, t] = cell.querySelectorAll('select');
  return g && t ? state.idx.inGroup(g.value)[+t.value] : null;
}
const setField = (k, f, v) => { const slots = scopeSlots(); edit(slots, () => slots.forEach((s) => setMix(state.svd, s, f === 'patLevel' ? 0 : k, f, v))); };
// Live: keep the fader and its number box together while dragging; commit on release.
$('#mix').addEventListener('input', (ev) => {
  const el = ev.target; if (!el.dataset.f || el.type === 'checkbox') return;
  const box = el.closest('.sh-fader'); if (!box || el.value === '') return;
  box.querySelectorAll('input').forEach((i) => { if (i !== el) i.value = el.value; });
  box.classList.remove('mixed');
  const pt = box.querySelector('.sh-pantext'); if (pt) pt.textContent = panText(+el.value);
});
$('#mix').addEventListener('change', (ev) => {
  const el = ev.target; if (!el.dataset.f || el.value === '') return;
  const lo = +el.min, hi = +el.max;
  setField(+el.dataset.k, el.dataset.f, Math.max(lo, Math.min(hi, Math.round(+el.value))));
});
$('#mix').addEventListener('click', (ev) => {
  const m = ev.target.closest('.sh-mute');
  if (m) return setField(+m.dataset.k, 'mute', m.getAttribute('aria-pressed') === 'true' ? 0 : 1);
  const o = ev.target.closest('[data-oct]'); if (!o) return;
  const k = +o.dataset.k, by = +o.dataset.oct, slots = scopeSlots();
  const notes = slots.map(pat).flatMap((p) => partNotes(p.parts[k]));
  const lo = Math.min(...notes.map((e) => e.note)), hi = Math.max(...notes.map((e) => e.note));
  const ok = by < 0 ? lo + by >= 0 : hi + by <= 127;
  $('#mix-status').textContent = ok ? '' : `${partName(k)} can't go ${by < 0 ? 'down' : 'up'} another octave: a note would leave the MIDI range.`;
  if (ok) edit(slots, () => slots.forEach((s) => transposePart(state.svd, s, k, by)));
});

// ---------- pattern rolls + preview ----------
function renderRolls(slots) {
  const g = state.groups[state.g];
  $('#rolls').innerHTML = '';
  g.slots.forEach((s) => {
    const p = pat(s), len = Math.max(...p.parts.map((pt) => pt.len));
    const d = document.createElement('div');
    d.className = 'sh-pat' + (slots.length === 1 && slots[0] === s ? ' now' : '');
    d.dataset.slot = s;
    d.innerHTML = `<h4>${slotName(s)} <span>${esc(p.name)}${p.chain.len > 1 ? ` · ×${p.chain.len}` : ''}${state.dirty.has(s) ? ' · edited' : ''}</span></h4><canvas></canvas>`;
    drawRoll(d.querySelector('canvas'), p.parts.map(partNotes), len);
    $('#rolls').append(d);
  });
}
$('#rolls').addEventListener('click', (ev) => {
  const d = ev.target.closest('[data-slot]'); if (!d) return;
  setScope(+d.dataset.slot); renderAll();
});

const player = makePlayer((pi, step) => {
  $('#play-status').textContent = `Playing ${slotName(state.playing[pi])}, step ${step + 1}`;
  document.querySelectorAll('#rolls .sh-pat').forEach((d) => d.classList.toggle('playing', +d.dataset.slot === state.playing[pi]));
}, () => { $('#play').textContent = 'Play'; $('#play-status').textContent = ''; document.querySelectorAll('#rolls .playing').forEach((d) => d.classList.remove('playing')); });
$('#play').addEventListener('click', () => {
  if (player.playing) return player.stop();
  grid.stop();
  const g = state.groups[state.g];
  // The chain in play order with Chain Length repeats (rhythm-part cycles), or the one pattern looped.
  const seq = g.chain ? chainFrom(state.svd, g.slots[0]).seq : [{ slot: g.slots[0], times: 1 }];
  const pats = [], order = [];
  for (const { slot, times } of seq) {
    const p = pat(slot), mix = readMix(state.svd, slot), len = g.chain ? p.rhythmLen * Math.max(1, times) : Math.max(...p.parts.map((pt) => pt.len));
    const parts = p.parts.map((pt, k) => {
      if (mix.parts[k].mute) return [];
      const notes = partNotes(pt), out = [];
      if (notes.length) for (let off = 0; off < len; off += pt.len) for (const e of notes) if (off + e.step < len) out.push({ ...e, step: off + e.step });
      return out;
    });
    pats.push({ len, tempo: p.tempo, parts }); order.push(slot);
  }
  state.playing = order;
  $('#play').textContent = 'Stop';
  player.play(pats, 0, !g.chain);
});

// ---------- save ----------
$('#save').addEventListener('click', () => {
  player.stop();
  download(state.svd.u8, 'SH4d.svd'); state.unsaved = false;
  $('#save-status').textContent = `Saved SH4d.svd with ${state.dirty.size} changed pattern${state.dirty.size === 1 ? '' : 's'}. Keep it in its own folder; restore exactly this one file.`;
});
