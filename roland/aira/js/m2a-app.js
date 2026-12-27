// MIDI2Aira page (grown from MIDI2t8, 20 Dec 2026): a Standard MIDI File -> Roland AIRA Compact
// patterns that run side by side, slot for slot and step for step, so they can be chained together:
// T-8 drums + bass (roland/t-8/js/m2t8-core.js) and S-1 (./s1-core.js, up to 4 notes a step, one
// sound for the whole song). One zip per machine, each merged over that machine's backup.
// J-6 and P-6 buttons are placeholders for later machines.
import { parseMidi, alignToMeter, GM_NAMES } from '../../../novation/circuit/js/midifile.js?v=20261220mt';
import { writeZip } from '../../../novation/circuit/js/vendor/zip.js';
import { markZip } from './deck-song.js?v=20261227a';
import { setupMode } from '../../../novation/circuit/js/mode.js';
import { patternPicker, viewSwitch, patternFollower, startPicker } from '../../../js/patview.js?v=20261212bk';
import { createPlayer } from '../../t-8/js/t8-play.js?v=20261220oc';
import { arrange, autoGrid, stepsPerBar, defaultPicks, drumNotes, files, slotHasNotes, slotName, slotPath, DRUM_MAP, VOICE_NAMES, SLOTS, VERSION } from '../../t-8/js/m2t8-core.js?v=20261213ed';
import { arrangeS1, maxPoly, s1Files, readS1, readS1Backup, s1HasNotes, headValue, INIT_SOUND, ASSIGN, RANGE_FEET, PREVIEW_RANGE, rangeFor } from './s1-core.js?v=20261220oc';
setupMode('m2a');

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const state = { song: null, file: '', drums: [], bass: '', s1: [], s1r: null, s1backup: null, map: {}, r: null, backup: null, orig: {}, edStep: 0, undo: [], clip: null };
const VERSION_AIRA = '0.11';                                      // MIDI2t8 0.6 + S-1
$('#version').textContent = `v${VERSION_AIRA}`;
const startPick = startPicker($('#start-bank'), $('#start-num'), () => { if (state.song) update(); });
startPick.fill(Array(SLOTS).fill(''));
const showSteps = (on) => document.querySelectorAll('.after-load').forEach((e) => { e.hidden = !on; });

// GM drum names for notes 35-81.
const DRUM_NAMES = ['Acoustic Bass Drum', 'Bass Drum 1', 'Side Stick', 'Acoustic Snare', 'Hand Clap', 'Electric Snare', 'Low Floor Tom', 'Closed Hi-Hat', 'High Floor Tom', 'Pedal Hi-Hat', 'Low Tom', 'Open Hi-Hat', 'Low-Mid Tom', 'Hi-Mid Tom', 'Crash Cymbal 1', 'High Tom', 'Ride Cymbal 1', 'Chinese Cymbal', 'Ride Bell', 'Tambourine', 'Splash Cymbal', 'Cowbell', 'Crash Cymbal 2', 'Vibraslap', 'Ride Cymbal 2', 'Hi Bongo', 'Low Bongo', 'Mute Hi Conga', 'Open Hi Conga', 'Low Conga', 'High Timbale', 'Low Timbale', 'High Agogo', 'Low Agogo', 'Cabasa', 'Maracas', 'Short Whistle', 'Long Whistle', 'Short Guiro', 'Long Guiro', 'Claves', 'Hi Wood Block', 'Low Wood Block', 'Mute Cuica', 'Open Cuica', 'Mute Triangle', 'Open Triangle'];
const drumName = (n) => DRUM_NAMES[n - 35] ?? `Note ${n}`;
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (n) => `${NOTE[n % 12]}${Math.floor(n / 12) - 1}`;

// ---------- Step 1: the MIDI file ----------
const drop = $('#drop');
['dragover', 'dragenter'].forEach((e) => drop.addEventListener(e, (ev) => { ev.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((e) => drop.addEventListener(e, () => drop.classList.remove('over')));
drop.addEventListener('drop', (ev) => { ev.preventDefault(); if (ev.dataTransfer.files[0]) load(ev.dataTransfer.files[0]); });
$('#file').addEventListener('change', (ev) => { if (ev.target.files[0]) load(ev.target.files[0]); });

async function load(file) {
  stop(); stopPartPv();
  $('#load-status').textContent = `Reading ${file.name}…`;
  try {
    const raw = parseMidi(await file.arrayBuffer());
    // Bars follow the meter most of the song is in, not the first one (Ian's Wii Shop: 3/4 + 2/4 lead-in, then 4/4).
    const al = alignToMeter(raw), song = al.song;
    state.meterNote = al.changed ? `The file starts in ${raw.timeSig.num}/${raw.timeSig.den}, but most of it is in ${al.meter.num}/${al.meter.den}, so the patterns use ${al.meter.num}/${al.meter.den} bars${al.pad ? `; the song starts after ${Math.round(al.pad / (song.ppq / 4))} sixteenths of silence so the bar lines fall where the ${al.meter.num}/${al.meter.den} part puts them` : ''}.` : '';
    if (!song.sources.some((s) => s.notes.length)) throw new Error('This MIDI file has no notes.');
    const picks = defaultPicks(song);
    const s1 = song.sources.filter((x) => !x.isDrum && x.notes.length && x.id !== picks.bass).sort((a, b) => b.notes.length - a.notes.length)[0];
    Object.assign(state, { song, file: file.name, map: {}, ...picks, s1: s1 ? [s1.id] : [] });
    $('#load-status').textContent = '';
    $('#drop').dispatchEvent(new CustomEvent('loaded', { detail: file.name }));   // js/loadstep.js
    const sig = `${song.timeSig.num}/${song.timeSig.den}`;
    const bars = Math.ceil(song.lengthTicks / (song.ppq * 4 * song.timeSig.num / song.timeSig.den));
    $('#grid').value = String(autoGrid(song));
    lengthLabels();
    $('#source').innerHTML = `<dl class="r2e-summary"><dt>Tempo</dt><dd>${song.tempo.toFixed(1)} BPM</dd><dt>Length</dt><dd>${bars} bars of ${sig}</dd>
      <dt>Parts</dt><dd>${song.sources.filter((s) => s.notes.length).length}</dd></dl>`;
    renderParts();
    showSteps(true);
  } catch (e) {
    $('#load-status').textContent = `Couldn't read ${file.name}: ${e.message}`;
    showSteps(false);
  }
}

// ---------- Step 2: parts ----------
function renderParts() {
  const rows = state.song.sources.filter((s) => s.notes.length).map((s) => {
    const role = state.drums.includes(s.id) ? 'DR' : state.bass === s.id ? 'BS' : state.s1.includes(s.id) ? 'S1' : 'OFF';
    const btn = (r, label, title, off) => off
      ? `<button type="button" class="role" data-role="${r}" disabled title="${title}">${label}</button>`
      : `<button type="button" class="role" data-id="${s.id}" data-role="${r}" aria-pressed="${role === r}" title="${role === r ? 'Click again to leave this part out' : title}">${label}</button>`;
    const range = s.isDrum ? '' : `${noteName(s.range[0])}–${noteName(s.range[1])}`;
    const t8 = role === 'DR' || role === 'BS';
    // T-8 parts choose drums or bass beside the channel number (Ian, 20 Dec 2026).
    const sub = (r, label, title) => `<button type="button" class="role" data-id="${s.id}" data-role="${r}" data-sub="1" aria-pressed="${role === r}" title="${title}">${label}</button>`;
    const t8sub = t8 ? `<span class="trackbtns aira-t8" role="group" aria-label="T-8 drums or bass for ${esc(s.name)}">${sub('DR', 'Dr', 'T-8 drums')}${sub('BS', 'Bs', 'T-8 bass (one part)')}</span>` : '';
    return `<tr><td><button type="button" class="t8-mini aira-pv" data-pv="${s.id}" aria-pressed="${partPv.id === s.id}" title="Hear this part from the MIDI file (16 bars from Start at bar)">${partPv.id === s.id ? '■' : '▶'}</button> ${esc(s.name)}</td>
      <td class="c-roles"><div class="trackbtns aira-btns" role="group" aria-label="AIRA machine for ${esc(s.name)}"><button type="button" class="role" data-id="${s.id}" data-role="T8" aria-pressed="${t8}" title="${t8 ? 'Click again to leave this part out' : 'Play this part on the T-8 (drums or bass: pick beside the channel)'}">T8</button>${btn('S1', 'S1', 'Play this part on the S-1 (up to 4 notes at a time; several parts can share it)')}${btn('J6', 'J6', 'J-6: coming later', true)}${btn('P6', 'P6', 'P-6: coming later', true)}</div></td>
      <td class="aira-ch">${s.channel + 1}${t8sub}</td><td>${esc(s.isDrum ? 'Drums' : GM_NAMES[s.program] ?? '')}</td><td class="c-num">${s.notes.length}</td><td class="c-num" title="The most notes this part plays at once">${maxPoly(s.notes)}</td><td>${range}</td></tr>`;
  });
  $('#parts tbody').innerHTML = rows.join('');
  renderDrums();
}
// ▶ on a part: hear that part as it is in the MIDI file (before conversion), 16 bars from Start at
// bar, on simple stand-in sounds (Ian, 20 Dec 2026). One part at a time; the pattern preview stops it.
const partPv = { id: '', ctx: null, bus: null, timer: 0 };
function stopPartPv() {
  if (partPv.bus) { const b = partPv.bus; b.gain.setTargetAtTime(0, partPv.ctx.currentTime, 0.01); setTimeout(() => b.disconnect(), 100); }
  clearTimeout(partPv.timer);
  const was = partPv.id; Object.assign(partPv, { id: '', bus: null });
  const btn = was && document.querySelector(`.aira-pv[data-pv="${was}"]`);
  if (btn) { btn.setAttribute('aria-pressed', 'false'); btn.textContent = '▶'; }
}
function playPart(id) {
  const src = state.song.sources.find((x) => x.id === id); if (!src) return;
  stop(); stopPartPv();
  const ctx = partPv.ctx ??= new AudioContext(); ctx.resume();
  const bus = ctx.createGain(); bus.connect(ctx.destination);
  const song = state.song, bar = song.ppq * 4 * song.timeSig.num / song.timeSig.den;
  const t0 = (Math.max(1, +$('#frombar').value || 1) - 1) * bar, t1 = t0 + 16 * bar, sec = 60 / song.tempo / song.ppq;
  const now = ctx.currentTime + 0.05;
  const hz = (n) => 440 * 2 ** ((n - 69) / 12);
  const env = (node, t, a, dur) => { const g = ctx.createGain(); g.gain.setValueAtTime(a, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); node.connect(g).connect(bus); };
  const noise = (t, dur, a, type, f) => {
    const n = ctx.createBufferSource(), len = Math.ceil(ctx.sampleRate * dur), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    n.buffer = buf; const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; n.connect(fl); env(fl, t, a, dur); n.start(t);
  };
  const thump = (t, f0, f1, dur, a) => { const o = ctx.createOscillator(); o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur); env(o, t, a, dur); o.start(t); o.stop(t + dur); };
  let end = 0;
  for (const n of src.notes) {
    if (n.tick < t0 || n.tick >= t1) continue;
    const t = now + (n.tick - t0) * sec, a = 0.15 + n.vel / 127 * 0.35, dur = Math.max(0.05, n.dur * sec);
    end = Math.max(end, t + dur);
    if (src.isDrum) {
      const v = DRUM_MAP[n.note];
      if (v === 'BD') thump(t, 150, 45, 0.35, a);
      else if (v === 'SD') { thump(t, 220, 160, 0.1, a * 0.5); noise(t, 0.18, a * 0.6, 'highpass', 1500); }
      else if (v === 'LT') thump(t, 180, 110, 0.3, a * 0.8);
      else if (v === 'HT') noise(t, 0.15, a * 0.6, 'bandpass', 1200);
      else if (v === 'OH') noise(t, 0.3, a * 0.3, 'highpass', 6000);
      else noise(t, 0.05, a * 0.35, 'highpass', 7000);
    } else {
      const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      o.type = 'square'; o.frequency.value = hz(n.note + (state.s1.includes(id) ? s1Shift() : 0)); f.type = 'lowpass'; f.frequency.value = 2400;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a * 0.3, t + 0.005); g.gain.setTargetAtTime(0, t + dur, 0.03);
      o.connect(f).connect(g).connect(bus); o.start(t); o.stop(t + dur + 0.2);
    }
  }
  Object.assign(partPv, { id, bus, timer: setTimeout(stopPartPv, Math.max(0, end - ctx.currentTime) * 1000 + 400) });
  const btn = document.querySelector(`.aira-pv[data-pv="${id}"]`);
  if (btn) { btn.setAttribute('aria-pressed', 'true'); btn.textContent = '■'; }
}
$('#parts').addEventListener('click', (ev) => {
  const pv = ev.target.closest('.aira-pv');
  if (pv) { if (partPv.id === pv.dataset.pv) stopPartPv(); else playPart(pv.dataset.pv); return; }
  const b = ev.target.closest('.role'); if (!b) return;
  const { id, sub } = b.dataset;
  let { role } = b.dataset;
  if (sub && b.getAttribute('aria-pressed') === 'true') return;      // Dr/Bs: pick one, no toggle off
  const was = !sub && b.getAttribute('aria-pressed') === 'true';     // a second click leaves the part out
  if (role === 'T8') role = state.song.sources.find((x) => x.id === id)?.isDrum ? 'DR' : 'BS';
  state.drums = state.drums.filter((d) => d !== id);
  state.s1 = state.s1.filter((d) => d !== id);
  if (state.bass === id) state.bass = '';
  if (!was && role === 'DR') state.drums.push(id);
  if (!was && role === 'BS') state.bass = id;              // one bass part: the old one goes off
  if (!was && role === 'S1') state.s1.push(id);
  renderParts();
});

// ---------- Step 3: drum sounds ----------
const VOICES = ['BD', 'SD', 'LT', 'HT', 'CH', 'OH'];
function renderDrums() {
  const used = drumNotes(state.song, state.drums);
  $('#drummap tbody').innerHTML = used.length ? used.map(({ note, count }) => {
    const v = note in state.map ? state.map[note] : DRUM_MAP[note] ?? '';
    const opts = VOICES.map((k) => `<option value="${k}"${k === v ? ' selected' : ''}>${VOICE_NAMES[k]}</option>`).join('');
    return `<tr><td>${note} ${esc(drumName(note))}</td><td class="c-num">${count}</td>
      <td><select data-note="${note}">${opts}<option value=""${v ? '' : ' selected'}>Leave out</option></select></td></tr>`;
  }).join('') : '<tr><td colspan="3">No part is marked Drums.</td></tr>';
  update();
}
$('#drummap').addEventListener('change', (ev) => { const s = ev.target.closest('select'); if (!s) return; state.map[s.dataset.note] = s.value; update(); });

// ---------- Step 4: arrange and preview ----------
// Pattern length in bars; the labels give the steps for this song's meter and step size.
function lengthLabels() {
  const spb = stepsPerBar(state.song, +$('#grid').value) || 16;
  for (const o of $('#bars').options) {
    const n = +o.value * spb;
    o.textContent = `${o.value} bar${o.value > 1 ? 's' : ''} (${n} steps)`;
    o.disabled = n > 32;
  }
  if ($('#bars').selectedOptions[0]?.disabled) $('#bars').value = '1';
}
$('#grid').addEventListener('change', () => { lengthLabels(); update(); });
['bars', 'frombar', 'shuffle'].forEach((id) => $('#' + id).addEventListener('change', update));
const opts = () => ({ drums: state.drums, bass: state.bass, map: state.map, start: startPick.value, bars: +$('#bars').value, grid: +$('#grid').value, fromBar: Math.max(1, +$('#frombar').value || 1) });
const shuffle = () => Math.max(0, Math.min(100, Math.round(+$('#shuffle').value || 0)));

function update() {
  stop();
  const r = state.r = arrange(state.song, opts());
  addSilence(r);
  state.orig = {}; state.undo = [];                          // a rebuild drops hand edits
  const over = state.backup ? r.pats.filter((p) => slotHasNotes(state.backup, p.slot)).map((p) => slotName(p.slot)) : [];
  const s1r = state.s1r = state.s1.length ? arrangeS1(state.song, r, state.s1, opts().fromBar) : null;
  const warn = [...(state.meterNote ? [state.meterNote] : []), ...r.warn.filter((w) => !(state.meterNote && w.startsWith('The time signature changes'))), ...(s1r?.warn ?? [])];
  if (s1r) {
    const snd = s1Sound(), mode = +headValue(snd.head, 'ASSIGN_MODE');
    const s1over = state.s1backup ? r.pats.filter((p) => s1HasNotes(state.s1backup, p.slot)).map((p) => slotName(p.slot)) : [];
    if (s1over.length) warn.unshift(`S-1 pattern${s1over.length === 1 ? '' : 's'} ${s1over.join(', ')} in your S-1 backup already ${s1over.length === 1 ? 'holds' : 'hold'} notes: the new ${s1over.length === 1 ? 'pattern replaces it' : 'patterns replace them'}.`);
    if (s1r.chords && mode !== 2 && mode !== 3 && !$('#s1-poly').checked) warn.push(`The S-1 part has chords on ${s1r.chords} step${s1r.chords > 1 ? 's' : ''}, but the S-1 sound is set to ${ASSIGN[mode] ?? 'Mono'}, so it plays one note at a time. Tick "Switch to Poly" to hear the chords.`);
  }
  renderS1Sound();
  $('#s1-poly-note').textContent = s1r ? `The S1 part${state.s1.length > 1 ? 's play' : ' plays'} up to ${s1r.maxNotes} note${s1r.maxNotes === 1 ? '' : 's'} on a step${s1r.busy ? `; ${s1r.busy} step${s1r.busy > 1 ? 's have' : ' has'} more than the S-1's 4, so ${s1r.dropped} quiet note${s1r.dropped === 1 ? ' is' : 's are'} left out (the 4 loudest stay)` : ', within the S-1\'s 4 voices'}.` : '';
  if (over.length) warn.unshift(`${over.length === 1 ? 'Pattern' : 'Patterns'} ${over.join(', ')} in your backup already ${over.length === 1 ? 'holds' : 'hold'} notes: the new ${over.length === 1 ? 'pattern replaces it' : 'patterns replace them'}.`);
  $('#warnings').innerHTML = warn.map((w) => `<li>${esc(w)}</li>`).join('');
  renderPats();
  $('#first-slot').textContent = r.pats.length ? `${slotName(r.pats[0].slot)} to ${slotName(r.pats.at(-1).slot)}` : '';
  $('#tempo-note').textContent = `${Math.round(r.tempo)} BPM for this song${r.grid === 8 ? ' (steps are 8ths)' : ''}`;
  $('#play-status').textContent = `${r.pats.length} pattern${r.pats.length === 1 ? '' : 's'}, ${r.drumHits} drum hits, ${r.bassNotes} bass notes${s1r ? `, ${s1r.notes} S-1 notes` : ''}.`;
  $('#s1-tempo').textContent = `${Math.round(r.tempo)} BPM`;
  document.querySelectorAll('.s1-only').forEach((e) => { e.hidden = !s1r; });
  renderEditPicker();
}

// Two bars of silence after the song, so a machine that plays on doesn't run into a recorded
// pattern (Ian, 20 Dec 2026). One blank pattern of up to 32 steps, on every machine.
function addSilence(r) {
  const last = r.pats.at(-1); if (!last) return;
  if (last.slot + 1 >= SLOTS) { r.warn.push(`No room for the 2 bars of silence after the song: the last pattern is ${slotName(last.slot)}.`); return; }
  const len = Math.min(32, 2 * r.spb);
  r.pats.push({ slot: last.slot + 1, length: len, silence: true, rhythm: Array.from({ length: 32 }, () => ({})), bass: Array.from({ length: 32 }, () => ({ state: 0 })) });
}

// ---------- S-1 sound: one for the whole song ----------
// Each S-1 pattern carries its own sound, so "patch N" is the sound of pattern N in the user's S-1
// backup; without a backup the new patterns get the S-1's blank (INIT) sound.
const s1Pick = startPicker($('#s1-bank'), $('#s1-num'), () => { if (state.song) update(); });
s1Pick.fill(Array(SLOTS).fill(''));
function s1Sound() {
  const t = state.s1backup?.get(`S1_PTN${Math.floor(s1Pick.value / 16) + 1}-${String(s1Pick.value % 16 + 1).padStart(2, '0')}.PRM`);
  return t ? { head: readS1(t).head, from: slotName(s1Pick.value) } : { head: INIT_SOUND, from: '' };
}
// ASSIGN_MODE to write: Poly when the part has chords, the sound is Mono or Unison and the box is ticked.
function s1Assign() {
  const mode = +headValue(s1Sound().head, 'ASSIGN_MODE');
  return state.s1r?.chords && $('#s1-poly').checked && mode < 2 ? 2 : undefined;
}
// S-1 octave (Ian, 20 Dec 2026): the download sets the sound's VCO RANGE so the S-1 plays at the
// preview's pitch (8'), moved by the octave switch; "keep" leaves the sound's own range.
// The notes stay as in the MIDI file; the preview follows the range.
function s1Range() {
  const v = $('#s1-oct').value;
  return v === 'keep' ? undefined : rangeFor(+v);
}
function s1Shift() {
  const r = s1Range() ?? +headValue(s1Sound().head, 'VCO_RANGE');
  return 12 * ((Number.isFinite(r) ? r : PREVIEW_RANGE) - PREVIEW_RANGE);
}
function renderS1Sound() {
  const snd = s1Sound(), mode = +headValue(snd.head, 'ASSIGN_MODE');
  const own = RANGE_FEET[+headValue(snd.head, 'VCO_RANGE')] ?? '?', set = s1Range();
  $('#s1-oct-note').textContent = set === undefined
    ? `The S-1 plays at the sound's own range (${own}); the preview follows it.`
    : `The sound's own range is ${own}; the download sets ${RANGE_FEET[set]}${set === PREVIEW_RANGE ? ', the pitch the preview plays' : ''}.`;
  $('#s1-pick').hidden = !state.s1backup;
  $('#s1-sound-note').textContent = snd.from
    ? `The sound of pattern ${snd.from} in your S-1 backup (${ASSIGN[mode] ?? '?'}) plays every new S-1 pattern.`
    : 'No S-1 backup added: the new S-1 patterns get the S-1\'s blank sound (a square wave, Poly). Add your S-1 backup in step 1 to use one of your own sounds.';
}
$('#s1-poly').addEventListener('change', () => { if (state.song) update(); });
$('#s1-oct').addEventListener('change', () => { renderS1Sound(); stopPartPv(); });

const ROWS = [['AC', 'AC'], ['BD', 'BD'], ['SD', 'SD'], ['LT', 'Tom'], ['HT', 'Clp'], ['CH', 'CH'], ['OH', 'OH']];
function renderPats() {
  const r = state.r;
  $('#pats').innerHTML = r.pats.map((p, i) => {
    let g = '';
    for (const [k, label] of ROWS) {
      g += `<b>${label}</b>`;
      for (let s = 0; s < p.length; s++) g += `<i data-s="${s}" class="${p.rhythm[s][k] ? (k === 'AC' ? 'ac' : 'on') : ''}"></i>`;
    }
    g += '<b>Bass</b>';
    for (let s = 0; s < p.length; s++) { const b = p.bass[s]; g += `<i data-s="${s}" class="${b.state === 1 ? 'bs' : b.state === 2 ? 'tie' : ''}" title="${b.state === 1 ? noteName(b.note) : ''}"></i>`; }
    if (p.s1 && state.s1r) {
      g += '<b>S-1</b>';
      for (let s = 0; s < p.length; s++) { const c = p.s1[s] ?? []; g += `<i data-s="${s}" class="${c.some((e) => !e.tie) ? 's1' : c.length ? 's1t' : ''}" title="${c.map((e) => noteName(e.note)).join(' ')}"></i>`; }
    }
    const bar = (opts().fromBar - 1) + i * r.bars + 1;
    const ed = state.orig[p.slot] ? ' <em class="t8-edited">edited</em>' : '';
    return `<div class="t8-pat" data-i="${i}"><h4><button type="button" class="t8-mini" data-i="${i}" aria-pressed="false" title="Play this pattern">▶</button>${slotName(p.slot)}${ed} <span>${p.silence ? '2 bars of silence' : `bar ${bar}`}</span></h4><div class="t8-grid" style="--n:${p.length}">${g}</div></div>`;
  }).join('');
}

// ---------- Advanced: edit a pattern by hand ----------
const clone = (p) => JSON.parse(JSON.stringify(p));
// Pattern views: "Edit single pattern" (always) and "View all patterns" (Advanced only).
const picker = patternPicker($('#ed-bank'), $('#ed-num'), () => { state.edStep = 0; renderEditor(); if (player.looping >= 0) edLoop(); });
const views = viewSwitch($('#views'));
const follow = patternFollower(views, picker);   // the view keeps up with the pattern playing
const editPat = () => state.r?.pats.find((p) => p.slot === picker.slot());
function renderEditPicker() {
  if (!state.r) return;
  picker.set(state.r.pats.map((p) => p.slot));
  state.edStep = 0;
  renderEditor();
}

function renderEditor() {
  const p = editPat();
  if (!p) { $('#ed-grid').innerHTML = ''; return; }
  let g = '<b></b>';
  for (let s = 0; s < p.length; s++) g += `<u class="${s % 4 ? '' : 'beat'}">${s + 1}</u>`;
  for (const [k, label] of ROWS) {
    g += `<b>${label}</b>`;
    for (let s = 0; s < p.length; s++) {
      const c = p.rhythm[s][k];
      g += `<button type="button" data-k="${k}" data-s="${s}" class="${c ? (k === 'AC' ? 'ac' : 'on') : ''}${s % 4 ? '' : ' beat'}" title="${label} step ${s + 1}${c && k !== 'AC' ? `, velocity ${c.vel}` : ''}" aria-pressed="${!!c}">${c && k !== 'AC' ? (c.vel >= 10 ? 'A' : c.vel) : ''}</button>`;
    }
  }
  g += '<b>Bass</b>';
  for (let s = 0; s < p.length; s++) {
    const b = p.bass[s];
    g += `<button type="button" data-k="BS" data-s="${s}" class="${b.state === 1 ? 'bs' : b.state === 2 ? 'tie' : ''}${s === state.edStep ? ' sel' : ''}${s % 4 ? '' : ' beat'}" title="Bass step ${s + 1}">${b.state === 1 ? noteName(b.note).replace('#', '♯') : b.state === 2 ? '–' : ''}${b.accent ? '!' : ''}${b.slide ? '/' : ''}</button>`;
  }
  if (p.s1 && state.s1r) {                                  // the S-1 lane: shown, not edited here (yet)
    g += '<b>S-1</b>';
    for (let s = 0; s < p.length; s++) {
      const c = p.s1[s] ?? [], hit = c.filter((e) => !e.tie);
      g += `<span class="s1c${hit.length ? ' on' : c.length ? ' tie' : ''}${s % 4 ? '' : ' beat'}" data-s="${s}" title="S-1 step ${s + 1}${c.length ? ': ' + c.map((e) => noteName(e.note) + (e.tie ? ' (held)' : '')).join(', ') : ''}">${hit.length ? noteName(hit[0].note).replace('#', '♯') + (hit.length > 1 ? `+${hit.length - 1}` : '') : c.length ? '–' : ''}</span>`;
    }
  }
  $('#ed-grid').style.setProperty('--n', p.length);
  $('#ed-grid').innerHTML = g;
  const b = p.bass[state.edStep] ?? { state: 0 };
  $('#ed-step').textContent = `step ${state.edStep + 1}`;
  $('#ed-state').value = String(b.state);
  $('#ed-note').value = String(b.state === 1 ? b.note : lastNote(p, state.edStep));
  $('#ed-note').disabled = b.state !== 1;
  $('#ed-accent').checked = !!b.accent; $('#ed-accent').disabled = b.state !== 1;
  $('#ed-slide').checked = !!b.slide; $('#ed-slide').disabled = b.state === 0;
  $('#ed-reset').disabled = !state.orig[p.slot];
  $('#ed-undo').disabled = !state.undo.length;
}
const lastNote = (p, s) => { for (let i = s; i >= 0; i--) if (p.bass[i].state === 1) return p.bass[i].note; return 36; };
$('#ed-note').innerHTML = Array.from({ length: 61 }, (_, i) => `<option value="${i + 12}">${noteName(i + 12)}</option>`).join('');

// Changes only touch the pattern objects, so a running preview picks them up on its next pass.
function changed(p, before) {
  if (!state.orig[p.slot]) state.orig[p.slot] = before;
  state.undo.push({ slot: p.slot, p: before });
  if (state.undo.length > 200) state.undo.shift();
  renderPats(); renderEditor();
}

$('#ed-grid').addEventListener('click', (ev) => {
  const btn = ev.target.closest('button'); const p = editPat(); if (!btn || !p) return;
  const before = clone(p), s = +btn.dataset.s, k = btn.dataset.k;
  if (k === 'BS') {
    if (s === state.edStep) {                                // second click: off -> note -> tie -> off
      const b = p.bass[s];
      p.bass[s] = b.state === 0 ? { state: 1, note: lastNote(p, s) } : b.state === 1 ? { state: 2 } : { state: 0 };
      changed(p, before);
    } else { state.edStep = s; renderEditor(); }
    return;
  }
  const row = p.rhythm[s];
  if (row[k]) delete row[k]; else row[k] = { vel: k === 'AC' ? 7 : +$('#ed-vel').value };
  changed(p, before);
});
$('#ed-state').addEventListener('change', () => {
  const p = editPat(); if (!p) return; const before = clone(p), s = state.edStep, v = +$('#ed-state').value;
  p.bass[s] = v === 1 ? { state: 1, note: lastNote(p, s) } : { state: v };
  changed(p, before);
});
$('#ed-note').addEventListener('change', () => { const p = editPat(); if (!p) return; const before = clone(p); p.bass[state.edStep].note = +$('#ed-note').value; changed(p, before); });
$('#ed-accent').addEventListener('change', () => { const p = editPat(); if (!p) return; const before = clone(p); p.bass[state.edStep].accent = $('#ed-accent').checked; changed(p, before); });
$('#ed-slide').addEventListener('change', () => { const p = editPat(); if (!p) return; const before = clone(p); p.bass[state.edStep].slide = $('#ed-slide').checked; changed(p, before); });
// Copy, Paste, Clear, Undo: the same bar as t8DECK. Undo steps back through every edit, in any
// pattern (it switches to that pattern); a rebuild empties it.
$('#ed-clear').addEventListener('click', () => {
  const p = editPat(); if (!p) return; const before = clone(p);
  p.rhythm = p.rhythm.map(() => ({})); p.bass = p.bass.map(() => ({ state: 0 }));
  if (p.s1) p.s1 = p.s1.map(() => []);
  changed(p, before);
});
$('#ed-copy').addEventListener('click', () => {
  const p = editPat(); if (!p) return;
  state.clip = clone(p); $('#ed-paste').disabled = false;
  $('#ed-status').textContent = `Copied ${slotName(p.slot)}.`;
});
$('#ed-paste').addEventListener('click', () => {
  const p = editPat(); if (!p || !state.clip) return; const before = clone(p);
  Object.assign(p, clone(state.clip), { slot: p.slot });
  $('#ed-status').textContent = `Pasted into ${slotName(p.slot)}.`;
  changed(p, before);
});
$('#ed-undo').addEventListener('click', () => {
  const u = state.undo.pop(); if (!u) return;
  const p = state.r?.pats.find((x) => x.slot === u.slot); if (!p) return;
  Object.assign(p, u.p);
  if (state.orig[p.slot] && JSON.stringify(p) === JSON.stringify(state.orig[p.slot])) delete state.orig[p.slot];
  if (picker.slot() !== p.slot) picker.select(p.slot);
  $('#ed-status').textContent = '';
  renderPats(); renderEditor();
});
$('#ed-reset').addEventListener('click', () => {
  const p = editPat(); if (!p || !state.orig[p.slot]) return;
  state.undo.push({ slot: p.slot, p: clone(p) });
  Object.assign(p, state.orig[p.slot]); delete state.orig[p.slot];
  renderPats(); renderEditor();
});
// Editor transport (as in t8DECK): Play loops the pattern being edited, Play on plays it and the
// patterns after it, Stop stops; picking another pattern while one loops moves the loop there.
// Follow (on by default) keeps the view on the pattern playing.
const edLoop = () => { const p = editPat(); if (p) play(state.r.pats.indexOf(p), true); };
$('#ed-play').addEventListener('click', edLoop);
$('#ed-playon').addEventListener('click', () => { const p = editPat(); if (p) play(state.r.pats.indexOf(p)); });
$('#ed-stop').addEventListener('click', stop);

// The preview player is t8DECK's (t8-play.js): it reads the pattern objects on every step, so
// edits are heard on the next pass.
const player = createPlayer({
  pats: () => state.r?.pats ?? [],
  s1Shift: () => s1Shift(),
  tempo: () => state.r.tempo,
  onStep(pi, s) {
    const p = state.r.pats[pi]; if (!p) return;
    document.querySelectorAll('.t8-grid i.play, #ed-grid .play').forEach((e) => e.classList.remove('play'));
    const el = document.querySelector(`.t8-pat[data-i="${pi}"]`);
    document.querySelectorAll('.t8-pat.now').forEach((e) => e !== el && e.classList.remove('now'));
    if ($('#ed-follow').checked) follow.at(pi, p.slot, el);
    if (el) { el.classList.add('now'); el.querySelectorAll(`i[data-s="${s}"]`).forEach((e) => e.classList.add('play')); }
    if (editPat() === p) document.querySelectorAll(`#ed-grid [data-s="${s}"]`).forEach((e) => e.classList.add('play'));
  },
  onStop() {
    follow.reset();
    $('#play').textContent = 'Play preview';
    document.querySelectorAll('.t8-pat.now').forEach((e) => e.classList.remove('now'));
    document.querySelectorAll('.t8-grid i.play, #ed-grid .play').forEach((e) => e.classList.remove('play'));
    $('#ed-play').setAttribute('aria-pressed', 'false'); $('#ed-playon').setAttribute('aria-pressed', 'false');
    document.querySelectorAll('.t8-mini[aria-pressed="true"]').forEach((e) => { e.setAttribute('aria-pressed', 'false'); e.textContent = '▶'; e.title = 'Play this pattern'; });
  },
});
function stop() { player.stop(); }
// Play from pattern `from` to the end, or (one) loop that pattern until stopped.
function play(from, one = false) {
  if (!state.r?.pats.length) return;
  stopPartPv(); player.stop(); player.play(from, one);
  $('#play').textContent = 'Stop';
  const ed = editPat() === state.r.pats[from];
  if (one) {
    const m = document.querySelector(`.t8-mini[data-i="${from}"]`);
    if (m) { m.setAttribute('aria-pressed', 'true'); m.textContent = '■'; m.title = 'Stop'; }
    if (ed) $('#ed-play').setAttribute('aria-pressed', 'true');
  } else if (ed) $('#ed-playon').setAttribute('aria-pressed', 'true');
}
$('#play').addEventListener('click', () => (player.playing ? stop() : play(0)));
$('#pats').addEventListener('click', (ev) => {
  const mini = ev.target.closest('.t8-mini');
  if (mini) { const i = +mini.dataset.i, was = player.looping === i; stop(); if (!was) play(i, true); return; }
  const p = ev.target.closest('.t8-pat'); if (p) play(+p.dataset.i);
});

// ---------- Step 1 (start from): a T-8 backup, or 64 blank patterns ----------
const useBackup = () => $('#use-backup').checked;
function startNote() {
  $('#backup-pick').hidden = !useBackup();
  $('#save-note').innerHTML = !useBackup()
    ? 'You started with <b>64 blank patterns</b>: the download holds all 64, the new ones and blank ones. Restoring it replaces <b>every</b> pattern on the T-8.'
    : state.backup ? 'You started from <b>your T-8 backup</b>: the download holds all 64 patterns, yours with the new ones in place.'
    : 'No backup added yet (step 1): the download holds only the new patterns.';
}
$('#use-backup').addEventListener('change', () => {
  if (!useBackup()) { state.backup = null; $('#backup').value = ''; $('#backup-status').textContent = 'No backup added.'; startPick.fill(Array(SLOTS).fill(''), startPick.value); }
  startNote(); if (state.song) update();
});
startNote();
$('#backup').addEventListener('change', async (ev) => {
  const m = new Map();
  for (const f of ev.target.files) {
    const k = (f.webkitRelativePath || f.name).match(/(BASS|RHYTHM)\/PTN_BANK0[1-4]\/T8_(BASS|RHYTHM)_PTN0[1-4]_\d\d\.PRM$/i);
    if (k) m.set(k[0].toUpperCase(), await f.text());
  }
  const want = Array.from({ length: SLOTS }, (_, i) => [slotPath('bass', i), slotPath('rhythm', i)]).flat();
  const missing = want.filter((p) => !m.has(p)).length;
  state.backup = m.size ? m : null;
  $('#backup-status').textContent = !m.size ? 'No T-8 pattern files found in that folder.'
    : missing ? `Backup added: ${m.size} pattern files (${missing} missing; those slots get only the new patterns).` : 'Backup added: all 64 patterns.';
  const marks = Array.from({ length: SLOTS }, (_, i) => (slotHasNotes(state.backup, i) ? '•' : ''));
  if (state.backup) $('#backup-status').textContent += ` ${marks.filter(Boolean).length} hold notes (marked • in the First pattern list).`;
  startPick.fill(marks, startPick.value);
  startNote(); if (state.song) update();
});

// The S-1 backup (step 1): its sounds for the S-1 sound picker, and the rest of its patterns for the download.
$('#s1backup').addEventListener('change', async (ev) => {
  const m = await readS1Backup(ev.target.files);
  state.s1backup = m.size ? m : null;
  $('#s1backup-status').textContent = !m.size ? 'No S-1 pattern files (S1_PTN1-01.PRM …) found in that folder.'
    : `S-1 backup added: ${m.size} pattern${m.size === 1 ? '' : 's'}${m.size < SLOTS ? ` (${SLOTS - m.size} missing)` : ''}.`;
  s1Pick.fill(Array.from({ length: SLOTS }, (_, i) => (s1HasNotes(state.s1backup, i) ? '•' : '')), s1Pick.value);
  if (state.song) update(); else renderS1Sound();
});
renderS1Sound();

// ---------- Step 5: download, one zip per AIRA machine ----------
const baseName = () => state.file.replace(/\.(mid|midi|rmi|kar)$/i, '');
function saveZip(list, name) {
  const enc = new TextEncoder();
  // The song's range (without the silent pattern after it) and tempo, for AiraDECK.
  const { pats, tempo } = state.r, count = pats.filter((p) => !p.silence).length;
  const blob = markZip(writeZip(list.map((f) => ({ name: f.name, data: enc.encode(f.text) }))), { start: pats[0].slot, count, tempo });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
$('#build-s1').addEventListener('click', () => {
  const r = state.r; if (!r?.pats.length || !state.s1r) return;
  const list = s1Files(r, { head: s1Sound().head, assign: s1Assign(), range: s1Range(), backup: state.s1backup });
  saveZip(list, `${baseName()} S-1.zip`);
  $('#build-s1-status').textContent = `Saved ${list.length} S-1 pattern files (${r.pats.length} new).`;
});

$('#build').addEventListener('click', () => {
  const r = state.r; if (!r?.pats.length) return;
  const list = files(r, { shuffle: shuffle(), backup: state.backup, blank: !useBackup() });
  saveZip(list, `${baseName()} T-8.zip`);
  $('#build-status').textContent = `Saved ${list.length} pattern files (${r.pats.length} new).`;
});
