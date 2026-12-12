// SH4d2MIDI page: patterns from an SH-4d backup (SH4d.svd) -> Standard MIDI File.
// Reader: roland/sh-4d/js/sh4d-core.js; MIDI writer: novation/circuit/js/midiwrite.js.
import { writeSMF } from '../../../novation/circuit/js/midiwrite.js';
import { writeZip } from '../../../novation/circuit/js/vendor/zip.js';
import { readSvd, readPattern, isEmpty, partNotes, patternLength, patternEvents, toneIndex, toneLabel, gmProgram, slotName, PATTERNS, VERSION } from './sh4d-core.js?v=20261212a';
import { esc, loadTones, drawRoll, makePlayer, download, PART_VARS } from './sh4d-ui.js?v=20261212a';

const $ = (s) => document.querySelector(s);
const PPQ = 96;
const state = { tones: null, svd: null, idx: null, pats: [], on: new Set(), file: '' };
$('#version').textContent = `v${VERSION}`;
const tonesReady = loadTones(new URL('../data/sh4d-tones.json?v=20261212a', import.meta.url)).then((t) => (state.tones = t));

const zone = $('#drop-svd');
['dragover', 'dragenter'].forEach((e) => zone.addEventListener(e, (ev) => { ev.preventDefault(); zone.classList.add('over'); }));
['dragleave', 'drop'].forEach((e) => zone.addEventListener(e, () => zone.classList.remove('over')));
zone.addEventListener('drop', (ev) => { ev.preventDefault(); if (ev.dataTransfer.files[0]) load(ev.dataTransfer.files[0]); });
$('#svd').addEventListener('change', (ev) => { if (ev.target.files[0]) load(ev.target.files[0]); });

async function load(file) {
  player.stop();
  $('#svd-status').textContent = `Reading ${file.name}…`;
  try {
    await tonesReady;
    const svd = readSvd(await file.arrayBuffer());
    state.svd = svd; state.file = file.name; state.idx = toneIndex(state.tones, svd.userNames);
    state.pats = Array.from({ length: PATTERNS }, (_, i) => readPattern(svd, i));
    const used = state.pats.filter((p) => !isEmpty(p));
    state.on = new Set(used.map((p) => p.slot));
    $('#svd-status').textContent = `SH-4d backup read: ${used.length} of 128 patterns hold notes.`;
    renderBanks();
    document.querySelectorAll('.after-load').forEach((e) => { e.hidden = false; });
  } catch (e) {
    state.svd = null; $('#svd-status').textContent = `Couldn't read ${file.name}: ${e.message}`;
    document.querySelectorAll('.after-load').forEach((e) => { e.hidden = true; });
  }
}

function renderBanks() {
  let h = '';
  for (let b = 0; b < 8; b++) {
    const rows = state.pats.slice(b * 16, b * 16 + 16).filter((p) => !isEmpty(p));
    if (!rows.length) continue;
    h += `<div class="sh-bank"><h4>Bank ${b + 1}</h4>${rows.map((p) => `<label><input type="checkbox" data-slot="${p.slot}"${state.on.has(p.slot) ? ' checked' : ''}> <code>${slotName(p.slot)}</code> ${esc(p.name)}</label>`).join('')}</div>`;
  }
  $('#banks').innerHTML = h || '<p class="hint">No pattern in this backup holds notes on the synth parts.</p>';
  update();
}
$('#banks').addEventListener('change', (ev) => { const c = ev.target.closest('input[data-slot]'); if (!c) return; if (c.checked) state.on.add(+c.dataset.slot); else state.on.delete(+c.dataset.slot); update(); });
$('#all').addEventListener('click', () => { state.pats.forEach((p) => { if (!isEmpty(p)) state.on.add(p.slot); }); renderBanks(); });
$('#none').addEventListener('click', () => { state.on.clear(); renderBanks(); });
['repeat', 'split'].forEach((id) => $('#' + id).addEventListener('change', update));

const chosen = () => state.pats.filter((p) => state.on.has(p.slot));
const toneOf = (pt) => state.idx.get(pt.msb, pt.lsb, pt.pc);

// Preview patterns: each part looped to the pattern length.
function previewOf(p) {
  const len = patternLength(p);
  const parts = p.parts.map((pt) => {
    const notes = partNotes(pt), out = [];
    if (notes.length) for (let off = 0; off < len; off += pt.len) for (const e of notes) if (off + e.step < len) out.push({ ...e, step: off + e.step });
    return out;
  });
  return { len, tempo: p.tempo, parts };
}

function update() {
  player.stop();
  const pats = chosen();
  state.preview = pats.map(previewOf);
  const box = $('#pats'); box.innerHTML = '';
  pats.forEach((p, i) => {
    const el = document.createElement('div'), pv = state.preview[i];
    el.className = 'sh-pat'; el.dataset.i = i;
    el.innerHTML = `<h4>${slotName(p.slot)} ${esc(p.name)} <span>${pv.len} steps · ${p.tempo} BPM</span></h4><canvas></canvas>
      <p class="tones">${p.parts.map((pt, k) => (pv.parts[k].length ? `<i style="color:var(${PART_VARS[k]})">${k + 1}</i> ${esc(toneLabel(toneOf(pt)))}` : '')).filter(Boolean).join('<br>')}</p>`;
    drawRoll(el.querySelector('canvas'), pv.parts, pv.len);
    box.append(el);
  });
  const warn = [];
  if (!state.svd) return;
  if (!$('#split').checked && new Set(pats.map((p) => p.tempo)).size > 1) warn.push(`The patterns have different tempos; the file uses ${pats[0].tempo} BPM (from ${slotName(pats[0].slot)}). Tick "One file per pattern" to keep each tempo.`);
  $('#warnings').innerHTML = warn.map((w) => `<li>${esc(w)}</li>`).join('');
  $('#play-status').textContent = pats.length ? `${pats.length} pattern${pats.length === 1 ? '' : 's'}.` : 'Tick at least one pattern.';
  $('#build').disabled = !pats.length;
}

// One MIDI file from patterns: a track per (part, tone), markers at each pattern.
function buildMidi(pats, name) {
  const rep = +$('#repeat').value, tracks = new Map(), markers = [];
  const chans = [1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16];
  let at = 0;
  for (const p of pats) {
    const len = patternLength(p);
    markers.push({ tick: at, text: `${slotName(p.slot)} ${p.name}` });
    for (let r = 0; r < rep; r++) {
      patternEvents(p, len, at, PPQ).forEach((ev, k) => {
        if (!ev.length) return;
        const t = toneOf(p.parts[k]), key = `${k}|${t ? `${t.msb}.${t.lsb}.${t.pc}` : '?'}`;
        if (!tracks.has(key)) tracks.set(key, { k, name: `Part ${k + 1}: ${toneLabel(t)}`, program: gmProgram(t), events: [] });
        tracks.get(key).events.push(...ev);
      });
      at += len * PPQ / 4;
    }
  }
  const list = [...tracks.values()].sort((a, b) => a.k - b.k);
  list.forEach((t, i) => { t.ch = chans[i % chans.length]; });
  return writeSMF({ ppq: PPQ, tempo: pats[0].tempo, name, markers, end: at, tracks: list });
}

$('#build').addEventListener('click', () => {
  const pats = chosen(); if (!pats.length) return;
  if ($('#split').checked) {
    const files = pats.map((p) => ({ name: `${slotName(p.slot)} ${p.name.replace(/[\\/:*?"<>|]/g, '_')}.mid`, data: buildMidi([p], p.name) }));
    download(writeZip(files), 'SH-4d patterns.zip');
    $('#play-status').textContent = `Saved ${files.length} MIDI files in a zip.`;
  } else {
    const name = pats.length === 1 ? `${slotName(pats[0].slot)} ${pats[0].name}` : `SH-4d ${slotName(pats[0].slot)} to ${slotName(pats.at(-1).slot)}`;
    download(buildMidi(pats, name), `${name.replace(/[\\/:*?"<>|]/g, '_')}.mid`, 'audio/midi');
    $('#play-status').textContent = `Saved ${pats.length} pattern${pats.length === 1 ? '' : 's'} as one MIDI file.`;
  }
});

const player = makePlayer((pi) => {
  document.querySelectorAll('.sh-pat').forEach((el) => el.classList.toggle('now', +el.dataset.i === pi));
}, () => { $('#play').textContent = 'Play preview'; document.querySelectorAll('.sh-pat.now').forEach((e) => e.classList.remove('now')); });
$('#play').addEventListener('click', () => { if (player.playing) player.stop(); else { $('#play').textContent = 'Stop'; player.play(state.preview); } });
$('#pats').addEventListener('click', (ev) => { const p = ev.target.closest('.sh-pat'); if (p) { $('#play').textContent = 'Stop'; player.play(state.preview, +p.dataset.i); } });
