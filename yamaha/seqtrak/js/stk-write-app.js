// MIDI2Seqtrak and Tracks2Seqtrak page (draft): load a song, route its parts to SEQTRAK tracks, pick a factory
// preset per track, then write it into a project slot with the shared writer (stk-write.js).
// <body data-tool="midi"> or "tracks" picks the loader.
import { WRITE_VERSION, WriteLink, writePlan, buildPlan, defaultRouting, partUse, defaultSounds, presetList, engineOf, withMutes, previewSong } from './stk-write.js?v=20261224mt';
import { SongPreview } from '../../../native-instruments/maschine/js/m2mid/preview.js?v=20261207s';
import { tracksSong, orderLabel } from './c2st-core.js?v=20261216a';
import { TRACKS, dumpRequest, parseProjectList } from './stk-sysex.js?v=20261216a';
import { parseMidi, inMainMeter, meterWarnings, GM_NAMES } from '../../../novation/circuit/js/midifile.js?v=20261224mt';
import { loadPack } from '../../../novation/circuit/js/pack.js?v=20261206c2mv3';
import { GM_DRUMS } from '../../../novation/circuit/js/song.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const TOOL = document.body.dataset.tool === 'tracks' ? 'tracks' : 'midi';
const NAME = TOOL === 'tracks' ? 'Tracks2Seqtrak' : 'MIDI2Seqtrak';
$('#version').textContent = `v${WRITE_VERSION}`;

let presets = null, list = [], song = null, pack = null, routing = null, plan = null;
const picks = {};                           // part -> { engine, num } the user chose
const query = {};                           // part -> search text
const muted = new Set();                    // "scene:part" cells muted on the song grid
const player = new SongPreview();
const ready = fetch('../data/seqtrak-presets.json?v=20261208a').then((r) => r.json()).then((j) => { presets = j; list = presetList(j); });

// ---------- Load ----------
const status = (el, t, err) => { el.textContent = t; el.classList.toggle('error', !!err); };
async function load(file) {
  await ready;
  status($('#file-status'), `Reading ${file.name}…`);
  try {
    const buf = await file.arrayBuffer();
    if (TOOL === 'midi') {
      song = inMainMeter(parseMidi(buf));
      song.warn = meterWarnings(song);
      song.name = file.name.replace(/\.[^.]+$/, '');
      status($('#file-status'), `${file.name}: ${song.sources.length} parts, ${Math.round(song.tempo)} BPM, ${song.timeSig.num}/${song.timeSig.den}.`);
      newSong();
    } else {
      pack = await loadPack(buf, file.name);
      const projects = pack.projects.filter((p) => !p.empty && !p.error);
      if (!projects.length) throw new Error('This pack has no projects with notes.');
      $('#project').innerHTML = projects.map((p) => `<option value="${p.slot}">${p.slot + 1}: ${esc(p.name || 'Project')}</option>`).join('');
      $('#pack-opts').hidden = false;
      status($('#file-status'), `${file.name}: ${projects.length} project${projects.length > 1 ? 's' : ''}.`);
      fromPack();
    }
    $('#drop').dispatchEvent(new CustomEvent('loaded', { detail: file.name }));   // js/loadstep.js
  } catch (e) {
    status($('#file-status'), `Couldn't read this file: ${e.message}`, true);
    console.error(e);
  }
}
function fromPack() {
  const entry = pack.projects.find((p) => p.slot === +$('#project').value);
  song = tracksSong(pack, entry, { orderKind: $('#order').value || undefined });
  song.note = `${orderLabel(song.order)}, ${song.tempo} BPM`;
  newSong();
}
$('#file').addEventListener('change', (e) => e.target.files[0] && load(e.target.files[0]));
const drop = $('#drop');
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); if (e.dataTransfer.files[0]) load(e.dataTransfer.files[0]); });
$('#project').addEventListener('change', fromPack);
$('#order').addEventListener('change', fromPack);

function newSong() {
  routing = defaultRouting(song);
  for (const k of Object.keys(picks)) delete picks[k];
  muted.clear();
  $('#tempo').value = Math.round(song.tempo);
  $('#step-plan').hidden = false; $('#step-connect').hidden = false;
  update();
}

// ---------- Routing and sounds ----------
const drumName = (n) => `${n} ${GM_DRUMS[n] ?? 'drum'}`;
const optionsFor = (melodic, cur) => {
  const parts = melodic ? [7, 8, 9, 0, 1, 2, 3, 4, 5, 6] : [0, 1, 2, 3, 4, 5, 6];
  return `<option value="">(left out)</option>${parts.map((p) => `<option value="${p}"${p === cur ? ' selected' : ''}>${TRACKS[p]}${melodic && p <= 6 ? ' (as a Synth track)' : ''}</option>`).join('')}`;
};
function soundsNow(use) {
  const def = defaultSounds(song, use, list);
  for (const u of use) {
    const pk = picks[u.part];
    if (pk && pk.engine === engineOf(u.part, u.type)) def[u.part] = pk.num;
  }
  return def;
}
function update() {
  const use = partUse(song, routing);
  const sounds = soundsNow(use);
  plan = buildPlan(song, routing, { sounds, bars: $('#bars').value, tempo: +$('#tempo').value || song.tempo });
  const counts = {};
  for (const s of song.sources) if (s.isDrum) for (const n of s.notes) counts[n.note] = (counts[n.note] ?? 0) + 1;
  $('#summary').textContent = `${song.name}${song.note ? ` (${song.note})` : ''}: ${plan.tracks.length} SEQTRAK tracks, ${plan.notes} notes.`;
  // Parts
  const rows = [];
  for (const n of Object.keys(counts).map(Number).sort((a, b) => a - b)) {
    rows.push(`<tr><td>Drums: ${esc(drumName(n))}</td><td class="c-num">${counts[n]}</td><td><select data-drum="${n}">${optionsFor(false, routing.drums[n])}</select></td></tr>`);
  }
  for (const s of song.sources.filter((x) => !x.isDrum && x.notes.length)) {
    const gm = s.program != null ? ` · ${GM_NAMES[s.program] ?? ''}` : '';
    rows.push(`<tr><td>${esc(s.name)}<span class="sub">${esc(gm)}</span></td><td class="c-num">${s.notes.length}</td><td><select data-src="${esc(s.id)}">${optionsFor(true, routing.parts[s.id])}</select></td></tr>`);
  }
  $('#parts tbody').innerHTML = rows.join('');
  // Tracks with a preset picker each
  $('#tracks tbody').innerHTML = plan.tracks.map((T) => {
    const engine = engineOf(T.part, T.type);
    const q = (query[T.part] ?? '').toLowerCase();
    const pool = list.filter((p) => p.engine === engine && (!q || `${p.name} ${p.cat}`.toLowerCase().includes(q) || p.num === T.sound));
    const cats = [...new Set(pool.map((p) => p.cat))];
    const opts = cats.map((c) => `<optgroup label="${esc(c)}">${pool.filter((p) => p.cat === c).map((p) => `<option value="${p.num}"${p.num === T.sound ? ' selected' : ''}>${p.num} ${esc(p.name)}</option>`).join('')}</optgroup>`).join('');
    const plays = T.type === 1 ? T.drumNotes.map(drumName).join(', ') : T.sources.join(', ');
    const kind = T.part <= 6 && T.type === 2 ? ' (Synth)' : '';
    return `<tr><td>${T.track}${kind}</td><td>${esc(plays)}</td><td><div class="stk-picker"><input type="search" placeholder="Search ${engine} sounds" data-q="${T.part}" value="${esc(query[T.part] ?? '')}"><select data-sound="${T.part}" data-engine="${engine}">${opts}</select></div></td><td class="c-num">${T.patterns.length}</td></tr>`;
  }).join('');
  $('#layout').textContent = `${plan.scenes.length} scene${plan.scenes.length > 1 ? 's' : ''} of ${plan.bars} bar${plan.bars > 1 ? 's' : ''} (${plan.steps} steps), ${plan.tempo} BPM.`;
  $('#warnings').innerHTML = [...(song.warn ?? []), ...plan.warn].map((w) => `<li>${esc(w)}</li>`).join('');
  drawGrid();
  $('#step-write').hidden = false;
}

// ---------- Song grid and preview ----------
const finalPlan = () => withMutes(plan, muted);
function drawGrid() {
  stopPreview();
  for (const k of [...muted]) { const [sc, p] = k.split(':').map(Number); if (sc >= plan.scenes.length || (plan.scenes[sc]?.[p] ?? -1) < 0) muted.delete(k); }
  const head = `<tr><th></th>${plan.scenes.map((_, i) => `<th data-col="${i}">${i + 1}</th>`).join('')}</tr>`;
  const rows = plan.tracks.map((T) => `<tr><th class="trk">${T.track}</th>${plan.scenes.map((row, sc) => {
    const v = row[T.part];
    if (v < 0) return `<td data-col="${sc}"><span class="none">·</span></td>`;
    const off = muted.has(`${sc}:${T.part}`);
    return `<td data-col="${sc}"><button type="button" class="${off ? 'off' : ''}" data-cell="${sc}:${T.part}" title="${T.track}, scene ${sc + 1}: pattern ${v + 1}${off ? ' (muted)' : ''}. Click to ${off ? 'unmute' : 'mute'}.">${v + 1}</button></td>`;
  }).join('')}</tr>`).join('');
  $('#grid').innerHTML = head + rows;
  $('#unmute').disabled = !muted.size;
}
$('#grid').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-cell]');
  if (!b) return;
  const k = b.dataset.cell;
  if (muted.has(k)) muted.delete(k); else muted.add(k);
  drawGrid();
});
$('#unmute').addEventListener('click', () => { muted.clear(); drawGrid(); });
const showCol = (c) => document.querySelectorAll('#grid [data-col]').forEach((el) => el.classList.toggle('now', +el.dataset.col === c));
function stopPreview() {
  player.stop();
  $('#play').textContent = '▶ Play preview';
  $('#play-status').textContent = '';
  showCol(-1);
}
$('#play').addEventListener('click', async () => {
  if (player.playing) { stopPreview(); return; }
  const fp = finalPlan(), song = previewSong(fp);
  $('#play-status').textContent = 'Loading sounds…';
  const secPerScene = (song.sceneTicks / song.ppq) * 60 / fp.tempo;
  try {
    const ok = await player.start(song, {
      tempo: fp.tempo,
      onPosition: (t) => { const c = Math.floor(t / secPerScene); showCol(c); $('#play-status').textContent = `Scene ${Math.min(c, fp.scenes.length - 1) + 1} of ${fp.scenes.length}`; },
      onEnd: stopPreview,
    });
    if (!ok) { $('#play-status').textContent = 'Nothing to play.'; return; }
    $('#play').textContent = '■ Stop';
  } catch (err) {
    $('#play-status').textContent = `Couldn't play the preview: ${err.message}`;
    console.error(err);
  }
});
$('#parts').addEventListener('change', (e) => {
  const t = e.target, v = t.value === '' ? null : +t.value;
  if (t.dataset.drum) routing.drums[t.dataset.drum] = v;
  if (t.dataset.src) routing.parts[t.dataset.src] = v;
  update();
});
$('#tracks').addEventListener('change', (e) => {
  const t = e.target;
  if (t.dataset.sound) { picks[t.dataset.sound] = { engine: t.dataset.engine, num: +t.value }; update(); }
});
$('#tracks').addEventListener('input', (e) => {
  const t = e.target;
  if (t.dataset.q == null) return;
  query[t.dataset.q] = t.value;
  const pos = t.selectionStart;
  update();
  const again = document.querySelector(`[data-q="${t.dataset.q}"]`);
  again.focus(); again.setSelectionRange(pos, pos);
});
$('#bars').addEventListener('change', () => { muted.clear(); update(); });
$('#tempo').addEventListener('change', update);

// ---------- Connect ----------
let access = null, link = null, slots = [], lastLog = null;
const ins = $('#in'), outs = $('#out');
function listPorts() {
  const fill = (sel, ports) => {
    const keep = sel.value;
    sel.innerHTML = '';
    for (const p of ports) sel.add(new Option(p.name, p.id));
    const st = [...sel.options].find((o) => /seqtrak/i.test(o.text));
    sel.value = [...sel.options].some((o) => o.value === keep) ? keep : (st?.value ?? sel.options[0]?.value ?? '');
  };
  fill(ins, [...access.inputs.values()]);
  fill(outs, [...access.outputs.values()]);
  const found = [...access.inputs.values()].some((p) => /seqtrak/i.test(p.name));
  status($('#connect-status'), !ins.options.length
    ? 'No MIDI ports found. Connect the SEQTRAK by USB-C, switch it on, then press Look again.'
    : found ? 'SEQTRAK found. Check the two ports, then press Read the project list.'
      : 'No port called SEQTRAK yet. Pick its ports by hand if it shows under another name, or press Look again.');
  $('#ports').hidden = !ins.options.length;
}
$('#enable').addEventListener('click', async () => {
  if (!navigator.requestMIDIAccess) { status($('#connect-status'), 'This browser has no Web MIDI. Please use Chrome or Edge on a Mac or PC.', true); return; }
  try { access = await navigator.requestMIDIAccess({ sysex: true }); } catch (e) {
    status($('#connect-status'), `MIDI access was refused (${e.message || e.name}). Allow MIDI and "control and reprogram MIDI devices" for this site, then reload.`, true);
    return;
  }
  access.onstatechange = () => listPorts();
  listPorts();
  $('#enable').textContent = 'Look again';
});
function openLink() {
  const input = access.inputs.get(ins.value), output = access.outputs.get(outs.value);
  if (!input || !output) return null;
  link?.close();
  link = new WriteLink(input, output);
  return link;
}
$('#list').addEventListener('click', async () => {
  const L = openLink();
  if (!L) return;
  status($('#connect-status'), 'Reading the project list…');
  let got = null;
  for (let k = 0; k < 3 && !got; k++) {
    const w = L.wait((p) => p.kind === 'bulk' && p.ah === 0x0B, 1500);
    L.send(dumpRequest(0x0B, 0, 0));
    got = await w;
  }
  const cur = (await L.param(0x01, 0x10, 0x15))?.[0];
  if (!got) { status($('#connect-status'), 'No project list came back. Check the ports and that the SEQTRAK app is closed.', true); return; }
  slots = parseProjectList(got.data);
  $('#slot').innerHTML = '<option value="">Pick a project slot</option>' + slots.map((s) => `<option value="${s.slot}">Project ${s.slot + 1}: ${s.name ? esc(s.name) : '(no name)'}${s.slot === cur ? ' (loaded now)' : ''}</option>`).join('');
  $('#slot').disabled = false;
  status($('#connect-status'), 'Pick the project slot to write into. Use an empty one.');
  slotChanged();
});
function slotChanged() {
  const v = $('#slot').value;
  const s = slots.find((x) => String(x.slot) === v);
  $('#sure').checked = false;
  $('#slot-warn').textContent = !s ? 'Pick a project slot in step 3.'
    : `Everything in project ${s.slot + 1}${s.name ? ` "${s.name}"` : ''} is replaced: patterns, scenes, tempo and the sounds of the tracks this song uses.${s.name ? ' It has a name, so it may not be empty: back it up first.' : ''}`;
  $('#sure-text').textContent = s ? `Replace everything in project ${s.slot + 1}` : 'Replace everything in this project';
  canWrite();
}
const canWrite = () => { $('#write').disabled = !(plan && link && $('#slot').value !== '' && $('#sure').checked); };
$('#slot').addEventListener('change', slotChanged);
$('#sure').addEventListener('change', canWrite);

// ---------- Write ----------
const progress = (t, f) => { $('#run-status').textContent = t; $('#bar').style.width = `${Math.round((f ?? 0) * 100)}%`; };
$('#write').addEventListener('click', async () => {
  const L = openLink();
  if (!L || !plan) return;
  const slot = +$('#slot').value;
  $('#write').disabled = true; $('#sure').checked = false;
  $('#bar-wrap').hidden = false; $('#run-status').classList.remove('error');
  $('#write-warnings').innerHTML = '';
  try {
    stopPreview();
    lastLog = await writePlan(L, finalPlan(), slot, progress, { save: $('#save').checked });
    $('#write-warnings').innerHTML = lastLog.warnings.map((w) => `<li>${esc(w)}</li>`).join('');
  } catch (e) {
    progress(`Stopped: ${e.message}`, 0);
    $('#run-status').classList.add('error');
    lastLog = { error: e.message };
    console.error(e);
  } finally {
    lastLog = { tool: NAME, version: WRITE_VERSION, date: new Date().toISOString(), song: song.name, plan: finalPlan(), muted: [...muted], ...lastLog, raw: L.raw };
    $('#savelog').hidden = false;
    canWrite();
  }
});
$('#savelog').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(lastLog, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${NAME} log ${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
