// SH4dDECK: load an SH-4d backup (SH4d.svd), pick a pattern chain (or a single pattern), and change
// each part's tone, octave, level, pan, mute and effect sends for the whole chain or one pattern,
// then save SH4d.svd. Reader and field offsets: sh4d-core.js (readMix / setMix / patternGroups).
import { readSvd, readPattern, partNotes, patternGroups, chainFrom, readMix, setMix, transposePart, toneIndex, slotName, REC, PARTS } from './sh4d-core.js?v=20261213mx';
import { esc, loadTones, tonePicker, drawRoll, makePlayer, download, noteName, partName, PART_VARS, loadToneAudio, toneAudioBtn, stopToneAudio } from './sh4d-ui.js?v=20261213mx';

const VERSION = '0.2';
const $ = (s) => document.querySelector(s);
$('#version').textContent = `v${VERSION}`;
const state = { svd: null, idx: null, groups: [], g: -1, scope: 'all', dirty: new Set(), undo: [] };
const tonesReady = loadTones(new URL('../data/sh4d-tones.json?v=20261212e', import.meta.url)).then((t) => (state.tones = t));
const audioReady = loadToneAudio(new URL('../audio/tones/index.json', import.meta.url));

// ---------- load ----------
const zone = $('#drop-svd');
['dragover', 'dragenter'].forEach((e) => zone.addEventListener(e, (ev) => { ev.preventDefault(); zone.classList.add('over'); }));
['dragleave', 'drop'].forEach((e) => zone.addEventListener(e, () => zone.classList.remove('over')));
zone.addEventListener('drop', (ev) => { ev.preventDefault(); if (ev.dataTransfer.files[0]) load(ev.dataTransfer.files[0]); });
$('#svd').addEventListener('change', (ev) => { if (ev.target.files[0]) load(ev.target.files[0]); });

async function load(file) {
  player.stop(); stopToneAudio();
  $('#svd-status').textContent = `Reading ${file.name}…`;
  try {
    await tonesReady; await audioReady;
    const svd = readSvd(await file.arrayBuffer());
    Object.assign(state, { svd, idx: toneIndex(state.tones, svd.userNames), groups: patternGroups(svd), g: -1, scope: 'all', undo: [] });
    state.dirty.clear();
    const chains = state.groups.filter((g) => g.chain).length;
    $('#svd-status').textContent = `SH-4d backup read: ${chains} pattern chain${chains === 1 ? '' : 's'} and ${state.groups.length - chains} other pattern${state.groups.length - chains === 1 ? '' : 's'} with notes.`;
    renderGroups();
    if (state.groups.length) pickGroup(state.groups.findIndex((g) => g.chain) >= 0 ? state.groups.findIndex((g) => g.chain) : 0);
    document.querySelectorAll('.after-load').forEach((e) => { e.hidden = false; });
  } catch (e) {
    state.svd = null; $('#svd-status').textContent = `Couldn't read ${file.name}: ${e.message}`;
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
  state.g = i; state.scope = 'all';
  const g = state.groups[i];
  $('#scope').innerHTML = (g.slots.length > 1 ? `<option value="all">All ${g.slots.length} patterns in the chain</option>` : '')
    + g.slots.map((s) => `<option value="${s}">${slotName(s)} ${esc(pat(s).name)}</option>`).join('');
  $('#scope').value = g.slots.length > 1 ? 'all' : String(g.slots[0]);
  state.scope = $('#scope').value;
  renderGroups(); renderAll();
}
$('#scope').addEventListener('change', () => { state.scope = $('#scope').value; renderAll(); });
const scopeSlots = () => (state.scope === 'all' ? state.groups[state.g].slots : [+state.scope]);

// ---------- edits (with undo: the records touched, before the change) ----------
function edit(slots, fn) {
  state.undo.push(slots.map((s) => [s, state.svd.u8.slice(state.svd.base + s * REC, state.svd.base + (s + 1) * REC)]));
  if (state.undo.length > 200) state.undo.shift();
  const ok = fn();
  slots.forEach((s) => state.dirty.add(s));
  renderAll(); renderGroups();
  return ok;
}
$('#undo').addEventListener('click', () => {
  const u = state.undo.pop(); if (!u) return;
  for (const [s, bytes] of u) state.svd.u8.set(bytes, state.svd.base + s * REC);
  renderAll(); renderGroups();
});

// ---------- mixer table ----------
const NUM = [['mix', 'Mix level', 0, 127], ['level', 'Level', 0, 127], ['pan', 'Pan', -64, 63], ['rev', 'Reverb', 0, 127], ['cho', 'Chorus', 0, 127], ['dly', 'Delay', 0, 127]];
const same = (vals) => (vals.every((v) => v === vals[0]) ? vals[0] : null);
const panText = (v) => (v === 0 ? 'C' : v < 0 ? `L${-v}` : `R${v}`);

function renderAll() {
  if (state.g < 0) return;
  const slots = scopeSlots(), mixes = slots.map((s) => readMix(state.svd, s)), pats = slots.map(pat);
  const tb = $('#mix tbody'); tb.innerHTML = '';
  for (let k = 0; k < PARTS; k++) {
    const tr = document.createElement('tr');
    const notes = pats.flatMap((p) => partNotes(p.parts[k]));
    const lo = notes.length ? Math.min(...notes.map((e) => e.note)) : null, hi = notes.length ? Math.max(...notes.map((e) => e.note)) : null;
    const range = k === 4 ? `${notes.length} hits` : notes.length ? `${noteName(lo)}–${noteName(hi)}` : 'no notes';
    tr.innerHTML = `<th class="c-track"><span class="partdot" style="--c: var(${PART_VARS[k]})"></span>${partName(k)}<div class="small-note">${range}</div></th><td class="c-tone"></td><td class="c-oct"></td>`
      + NUM.map(([f, , lo2, hi2]) => {
        const v = same(mixes.map((m) => m.parts[k][f]));
        return `<td><input type="number" min="${lo2}" max="${hi2}" data-k="${k}" data-f="${f}" value="${v ?? ''}" placeholder="mixed" aria-label="${partName(k)} ${f}">${f === 'pan' && v != null ? `<span class="small-note"> ${panText(v)}</span>` : ''}</td>`;
      }).join('')
      + `<td><input type="checkbox" data-k="${k}" data-f="mute" aria-label="Mute ${partName(k)}"></td>`;
    const mute = tr.querySelector('[data-f=mute]'), mv = same(mixes.map((m) => m.parts[k].mute));
    mute.checked = mv === 1; mute.indeterminate = mv == null;
    // Tone (kit for the rhythm part)
    const tones = mixes.map((m) => state.idx.get(m.parts[k].msb, m.parts[k].lsb, m.parts[k].pc));
    const mixed = !tones.every((t, j) => (t ? t === tones[0] : mixes[j].parts[k].pc === mixes[0].parts[k].pc && mixes[j].parts[k].msb === mixes[0].parts[k].msb));
    const cell = tr.querySelector('.c-tone'), cur = tones[0];
    let picker;
    if (k === 4) {
      picker = document.createElement('select'); picker.setAttribute('aria-label', 'Rhythm kit');
      picker.innerHTML = (cur ? '' : `<option value="">Unknown kit (bank ${mixes[0].parts[k].msb}, ${mixes[0].parts[k].pc + 1})</option>`)
        + state.idx.kits.map((t, j) => `<option value="${j}"${t === cur ? ' selected' : ''}>${esc(t.name)}</option>`).join('');
      picker.addEventListener('change', () => { const t = state.idx.kits[+picker.value]; if (t) edit(slots, () => slots.forEach((s) => setMix(state.svd, s, 4, 'tone', t))); });
      cell.append(picker);
    } else if (cur) {
      cell.append(tonePicker(state.idx, cur, (t) => edit(slots, () => slots.forEach((s) => setMix(state.svd, s, k, 'tone', t)))));
    } else {
      const m = mixes[0].parts[k];
      cell.innerHTML = `<span class="small-note">Unknown tone (bank ${m.msb}/${m.lsb}, ${m.pc + 1})</span> `;
      const b = document.createElement('button'); b.type = 'button'; b.className = 'linkbtn'; b.textContent = 'pick one';
      b.addEventListener('click', () => { cell.innerHTML = ''; cell.append(tonePicker(state.idx, state.idx.all[0], (t) => edit(slots, () => slots.forEach((s) => setMix(state.svd, s, k, 'tone', t))))); });
      cell.append(b);
    }
    if (mixed) cell.insertAdjacentHTML('beforeend', '<div class="small-note">Mixed: the patterns use different tones; a pick sets them all.</div>');
    cell.prepend(toneAudioBtn(() => (k === 4 ? state.idx.kits[+cell.querySelector('select')?.value] : currentTone(cell)) ?? cur));
    // Octave (synth parts)
    if (k < 4) {
      const oc = tr.querySelector('.c-oct');
      for (const [by, label] of [[-12, '−'], [12, '+']]) {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'btn small'; b.textContent = label;
        b.title = `Move ${partName(k)} ${by < 0 ? 'down' : 'up'} an octave`; b.disabled = !notes.length;
        b.addEventListener('click', () => {
          const ok = by < 0 ? lo + by >= 0 : hi + by <= 127;
          $('#mix-status').textContent = ok ? '' : `${partName(k)} can't go ${by < 0 ? 'down' : 'up'} another octave: a note would leave the MIDI range.`;
          if (ok) edit(slots, () => slots.forEach((s) => transposePart(state.svd, s, k, by)));
        });
        oc.append(b);
      }
    }
    tb.append(tr);
  }
  const pl = same(mixes.map((m) => m.level));
  $('#pat-level').value = pl ?? ''; $('#pat-level').placeholder = 'mixed';
  renderRolls(slots);
  const n = state.dirty.size;
  $('#save-status').textContent = n ? `${n} pattern${n > 1 ? 's' : ''} changed: ${[...state.dirty].sort((a, b) => a - b).map(slotName).join(', ')}.` : 'Nothing changed yet.';
  $('#undo').disabled = !state.undo.length;
}
function currentTone(cell) {
  const [g, t] = cell.querySelectorAll('select');
  return g && t ? state.idx.inGroup(g.value)[+t.value] : null;
}
$('#mix').addEventListener('change', (ev) => {
  const el = ev.target.closest('[data-f]'); if (!el) return;
  const k = +el.dataset.k, f = el.dataset.f, slots = scopeSlots();
  if (f === 'mute') return edit(slots, () => slots.forEach((s) => setMix(state.svd, s, k, 'mute', el.checked ? 1 : 0)));
  if (el.value === '') return;
  edit(slots, () => slots.forEach((s) => setMix(state.svd, s, k, f, +el.value)));
});
$('#pat-level').addEventListener('change', (ev) => {
  if (ev.target.value === '') return;
  const slots = scopeSlots();
  edit(slots, () => slots.forEach((s) => setMix(state.svd, s, 0, 'patLevel', +ev.target.value)));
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
  $('#scope').value = d.dataset.slot; state.scope = d.dataset.slot; renderAll();
});

const player = makePlayer((pi, step) => {
  $('#play-status').textContent = `Playing ${slotName(state.playing[pi])}, step ${step + 1}`;
  document.querySelectorAll('#rolls .sh-pat').forEach((d) => d.classList.toggle('playing', +d.dataset.slot === state.playing[pi]));
}, () => { $('#play').textContent = 'Play'; $('#play-status').textContent = ''; document.querySelectorAll('#rolls .playing').forEach((d) => d.classList.remove('playing')); });
$('#play').addEventListener('click', () => {
  if (player.playing) return player.stop();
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
  download(state.svd.u8, 'SH4d.svd');
  $('#save-status').textContent = `Saved SH4d.svd with ${state.dirty.size} changed pattern${state.dirty.size === 1 ? '' : 's'}. Keep it in its own folder; restore exactly this one file.`;
});
