// SH4d2MIDI page: patterns from an SH-4d backup (SH4d.svd) -> Standard MIDI File.
// Reader: roland/sh-4d/js/sh4d-core.js; MIDI writer: novation/circuit/js/midiwrite.js.
import { writeSMF } from '../../../novation/circuit/js/midiwrite.js';
import { writeZip } from '../../../novation/circuit/js/vendor/zip.js';
import { readSvd, readPattern, isEmpty, chainFrom, partNotes, patternLength, patternEvents, toneIndex, toneLabel, gmProgram, kitProgram, slotName, sh4dgmState, PATTERNS, VERSION } from './sh4d-core.js?v=20261224dc';
import { GM_NAMES } from '../../../novation/circuit/js/midifile.js';
import { esc, loadTones, drawRoll, makePlayer, download, playGm, stopGm, PLAY_ICON, PART_VARS, partName, loadToneAudio, toneAudioBtn, stopToneAudio } from './sh4d-ui.js?v=20261224ls';
for (const f of ['tones', 'sh4dgm']) loadToneAudio(new URL(`../audio/${f}/index.json`, import.meta.url));   // ▶ = the tone or kit recorded on an SH-4d

const $ = (s) => document.querySelector(s);
const PPQ = 96;
const state = { tones: null, svd: null, idx: null, pats: [], on: new Set(), file: '', gm: {} };   // gm: track key -> GM program picked
$('#version').textContent = `v${VERSION}`;
const tonesReady = loadTones(new URL('../data/sh4d-tones.json?v=20261212e', import.meta.url)).then((t) => (state.tones = t));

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
    state.svd = svd; state.file = file.name; state.idx = toneIndex(state.tones, svd.userNames, sh4dgmState(svd) === 'sh4dgm');
    state.pats = Array.from({ length: PATTERNS }, (_, i) => readPattern(svd, i));
    const used = state.pats.filter((p) => !isEmpty(p));
    state.on = new Set(used.map((p) => p.slot));
    $('#svd-status').textContent = `SH-4d backup read: ${used.length} of 128 patterns hold notes.`;
    const starts = state.pats.filter((p) => p.chain.len);
    $('#order').innerHTML = '<option value="">Ticked patterns, in slot order</option>' + starts.map((p) => `<option value="${p.slot}">The chain from ${slotName(p.slot)} ${esc(p.name)}</option>`).join('');
    $('#order-wrap').hidden = !starts.length;
    renderBanks();
    document.querySelectorAll('.after-load').forEach((e) => { e.hidden = false; });
    $('#drop-svd').dispatchEvent(new CustomEvent('loaded', { detail: file.name }));   // js/loadstep.js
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
['repeat', 'split', 'order'].forEach((id) => $('#' + id).addEventListener('change', update));

// What goes into the file: [{ p, len (steps), rep }]: the ticked patterns in slot order, or the
// patterns of a chain in play order (each for Chain Length rhythm-part cycles).
const chainMode = () => $('#order').value !== '';
function chosen() {
  if (chainMode()) return chainFrom(state.svd, +$('#order').value).seq.map(({ slot, times }) => ({ p: state.pats[slot], len: state.pats[slot].rhythmLen * times, rep: 1, times }));
  return state.pats.filter((p) => state.on.has(p.slot)).map((p) => ({ p, len: patternLength(p), rep: +$('#repeat').value }));
}
const toneOf = (pt) => state.idx.get(pt.msb, pt.lsb, pt.pc);

// Preview patterns: each part looped to the pattern length.
function previewOf({ p, len }) {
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
  pats.forEach(({ p, times }, i) => {
    const el = document.createElement('div'), pv = state.preview[i];
    el.className = 'sh-pat'; el.dataset.i = i;
    el.innerHTML = `<h4>${slotName(p.slot)} ${esc(p.name)} <span>${times ? `${times}× ${p.rhythmLen}` : pv.len} steps · ${p.tempo} BPM</span></h4><canvas></canvas>
      <p class="tones">${p.parts.map((pt, k) => (pv.parts[k].length ? `<i style="color:var(${PART_VARS[k]})">${k === 4 ? 'R' : k + 1}</i> ${esc(toneLabel(toneOf(pt)))}` : '')).filter(Boolean).join('<br>')}</p>`;
    drawRoll(el.querySelector('canvas'), pv.parts, pv.len);
    box.append(el);
  });
  const warn = [];
  if (!state.svd) return;
  if (chainMode()) {
    const { loop } = chainFrom(state.svd, +$('#order').value);
    warn.push(loop != null ? `The chain goes back to ${slotName(loop)} after ${slotName(pats.at(-1).p.slot)}; the file stops there.` : `The chain ends at ${slotName(pats.at(-1).p.slot)} (Chain Length OFF), played once.`);
  }
  $('#ticks').hidden = chainMode();
  if (!$('#split').checked && new Set(pats.map((e) => e.p.tempo)).size > 1) warn.push(`The patterns have different tempos; the file uses ${pats[0].p.tempo} BPM (from ${slotName(pats[0].p.slot)}). Tick "One file per pattern" to keep each tempo.`);
  $('#warnings').innerHTML = warn.map((w) => `<li>${esc(w)}</li>`).join('');
  $('#play-status').textContent = pats.length ? `${pats.length} pattern${pats.length === 1 ? '' : 's'}.` : 'Tick at least one pattern.';
  $('#build').disabled = !pats.length;
  renderTracks(pats);
}

// Tracks for a list of patterns: one per (part, tone), with a marker at each pattern.
function collectTracks(pats) {
  const tracks = new Map(), markers = [];
  let at = 0;
  for (const { p, len, rep } of pats) {
    markers.push({ tick: at, text: `${slotName(p.slot)} ${p.name}` });
    for (let r = 0; r < rep; r++) {
      patternEvents(p, len, at, PPQ).forEach((ev, k) => {
        if (!ev.length) return;
        const t = toneOf(p.parts[k]), key = `${k}|${t ? `${t.msb}.${t.lsb}.${t.pc}` : '?'}`;
        if (!tracks.has(key)) tracks.set(key, { key, k, tone: t, drums: k === 4, name: `${partName(k)}: ${toneLabel(t)}`, program: k === 4 ? kitProgram(state.idx, t) : state.gm[key] ?? gmProgram(t, state.idx), events: [] });
        tracks.get(key).events.push(...ev);
      });
      at += len * PPQ / 4;
    }
  }
  return { tracks: [...tracks.values()].sort((a, b) => a.k - b.k), markers, end: at };
}

// One MIDI file from patterns, channels 1-9 and 11-16.
function buildMidi(pats, name) {
  const { tracks, markers, end } = collectTracks(pats);
  const chans = [1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16];
  let i = 0;
  // Drums: channel 10, program = the GS kit SH4dGM maps the SH-4d kit to (none if it isn't in the map).
  for (const t of tracks) t.ch = t.drums ? 10 : chans[i++ % chans.length];
  return writeSMF({ ppq: PPQ, tempo: pats[0].p.tempo, name, markers, end, tracks });
}

// The track list with a General MIDI instrument picker and preview per track.
function renderTracks(pats) {
  stopGm(); stopToneAudio();
  const { tracks } = pats.length ? collectTracks(pats) : { tracks: [] };
  state.tracks = tracks;
  const opts = (sel) => GM_NAMES.map((n, i) => `<option value="${i}"${i === sel ? ' selected' : ''}>${i + 1} ${esc(n)}</option>`).join('');
  $('#tracks tbody').innerHTML = tracks.map((t) => `<tr><td><span class="partdot" style="--c:var(${PART_VARS[t.k]})"></span>${esc(t.name)}</td><td class="c-num">${t.events.length}</td>
    <td><button class="playbtn" type="button" data-gm="${esc(t.key)}" aria-label="Play ${esc(t.name)} with its General MIDI sound" title="Hear this track with its General MIDI sound">${PLAY_ICON}</button>
    ${t.drums ? 'Drums (channel 10)' : `<select data-prog="${esc(t.key)}" aria-label="General MIDI instrument for ${esc(t.name)}">${opts(t.program)}</select>`}</td></tr>`).join('');
  // ▶ before each track's name: the SH-4d tone or kit itself (recorded on an SH-4d), when there's a recording.
  $('#tracks tbody').querySelectorAll('tr').forEach((tr, i) => tr.firstElementChild.prepend(toneAudioBtn(() => tracks[i].tone)));
}
$('#tracks').addEventListener('change', (ev) => { const s = ev.target.closest('[data-prog]'); if (!s) return; state.gm[s.dataset.prog] = +s.value; const t = state.tracks.find((x) => x.key === s.dataset.prog); if (t) t.program = +s.value; stopGm(); });
$('#tracks').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-gm]'); if (!b) return;
  stopToneAudio();
  const t = state.tracks.find((x) => x.key === b.dataset.gm);
  if (t) playGm(b, { events: t.events, ppq: PPQ, tempo: chosen()[0]?.p.tempo ?? 120, program: t.program ?? 0, drums: t.drums });
});

$('#build').addEventListener('click', () => {
  const pats = chosen(); if (!pats.length) return;
  if ($('#split').checked) {
    const files = pats.map((e) => ({ name: `${slotName(e.p.slot)} ${e.p.name.replace(/[\\/:*?"<>|]/g, '_')}.mid`, data: buildMidi([e], e.p.name) }));
    download(writeZip(files), 'SH-4d patterns.zip');
    $('#play-status').textContent = `Saved ${files.length} MIDI files in a zip.`;
  } else {
    const a = pats[0].p, z = pats.at(-1).p;
    const name = chainMode() ? `SH-4d chain from ${slotName(a.slot)}` : pats.length === 1 ? `${slotName(a.slot)} ${a.name}` : `SH-4d ${slotName(a.slot)} to ${slotName(z.slot)}`;
    download(buildMidi(pats, name), `${name.replace(/[\\/:*?"<>|]/g, '_')}.mid`, 'audio/midi');
    $('#play-status').textContent = `Saved ${pats.length} pattern${pats.length === 1 ? '' : 's'} as one MIDI file.`;
  }
});

const player = makePlayer((pi) => {
  document.querySelectorAll('.sh-pat').forEach((el) => el.classList.toggle('now', +el.dataset.i === pi));
}, () => { $('#play').textContent = 'Play preview'; document.querySelectorAll('.sh-pat.now').forEach((e) => e.classList.remove('now')); });
$('#play').addEventListener('click', () => { if (player.playing) player.stop(); else { $('#play').textContent = 'Stop'; player.play(state.preview); } });
$('#pats').addEventListener('click', (ev) => { const p = ev.target.closest('.sh-pat'); if (p) { $('#play').textContent = 'Stop'; player.play(state.preview, +p.dataset.i); } });
