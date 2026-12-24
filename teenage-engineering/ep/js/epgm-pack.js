// EP_GM pack page: lists the EP_GM instruments and drum kits from their manifests, previews them
// (an instrument's key ranges and sustain loops, as the EP plays them), downloads single files or
// the whole set, builds the full EP-40 backup (.pak, epgm-backup.js) and builds a custom EP
// project (.ppak) with chosen EP_GM sounds on the pads; both with pad maps (print or PDF).
import { writeZip } from '../../../novation/circuit/js/vendor/zip.js';
import { readWav } from './epproject.js?v=20261204t';
import { songToEP } from './epwriter.js?v=20261204t';
import { templateFromData } from './rhythm2ep.js?v=20261224ls';
import { getModel } from './epmodels.js?v=20261204t';
import { STARTERS, KIT_PADS, starterSong } from './epgm-starters.js?v=20261204u';
import { buildBackup } from './epgm-backup.js?v=20261224mt';
import { padMapPdf, mapFromReport, KEYPAD } from './padmap-pdf.js?v=20261204u';

export const VERSION = '0.3';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const PLAY_ICON = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 1l9 5-9 5z"/></svg>';
const STOP_ICON = '<svg viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="2" width="8" height="8"/></svg>';
const FAMILIES = ['Piano', 'Chromatic Percussion', 'Organ', 'Guitar', 'Bass', 'Strings', 'Ensemble', 'Brass',
  'Reed', 'Pipe', 'Synth Lead', 'Synth Pad', 'Synth Effects', 'Ethnic', 'Percussive', 'Sound Effects'];
const GROUPS = ['A', 'B', 'C', 'D'];
const PADS = 12;
const state = { gm: null, drums: null, groups: null, current: 0, template: null };
const files = new Map();      // file -> Promise<Uint8Array>
const load = (file) => {
  if (!files.has(file)) files.set(file, fetch(`EP_GM/${encodeURI(file)}?v=${state.gm?.version ?? ""}`).then((r) => { if (!r.ok) throw new Error(`${file} could not be loaded.`); return r.arrayBuffer(); }).then((b) => new Uint8Array(b)));
  return files.get(file);
};
const instOf = (p) => state.gm.instruments.find((i) => i.program === p);
const num = (p) => String(p).padStart(3, '0');

// ---------- Lists ----------
function renderLists() {
  const fams = FAMILIES.map((f, k) => {
    const items = state.gm.instruments.filter((i) => Math.floor((i.program - 1) / 8) === k).map((i) => {
      const tag = i.looped ? `${i.regions} range${i.regions > 1 ? 's' : ''}, looped` : `${i.regions} range${i.regions > 1 ? 's' : ''}`;
      return `<li><button type="button" class="playbtn" data-play="${i.program}" aria-label="Play ${esc(i.name)}">${PLAY_ICON}</button>`
        + `<span class="n">${num(i.program)}</span>${esc(i.name)} <span class="tag">${tag}</span>`
        + `<span class="acts"><button type="button" class="add" data-add="${i.program}" title="Add to the custom project's current group" aria-label="Add ${esc(i.name)} to the custom project">+</button>`
        + `<a href="EP_GM/${encodeURI(i.file)}" download title="Download this WAV" aria-label="Download ${esc(i.name)}">↓</a></span></li>`;
    }).join('');
    return `<section class="fam"><h3>${num(k * 8 + 1)}–${num(k * 8 + 8)} ${f}</h3><ul>${items}</ul></section>`;
  }).join('');
  $('#instruments').innerHTML = fams;
  $('#kits').innerHTML = state.drums.kits.map((kit, k) => `<section class="fam"><h3>${esc(kit.name)} kit <span class="tag">GS kit ${kit.gs_program + 1}</span></h3><ul>`
    + kit.sounds.map((s, i) => `<li><button type="button" class="playbtn" data-drum="${k}:${i}" aria-label="Play ${esc(kit.name)} ${esc(s.hit)}">${PLAY_ICON}</button>`
      + `<span class="n">${String(i + 1).padStart(2, '0')}</span>${esc(s.hit)} <span class="tag">${esc(s.role.toLowerCase())}</span>`
      + `<span class="acts"><a href="EP_GM/${encodeURI(s.file)}" download aria-label="Download ${esc(kit.name)} ${esc(s.hit)}">↓</a></span></li>`).join('')
    + '</ul></section>').join('');
  const looped = state.gm.instruments.filter((i) => i.looped).length;
  $('#count-looped').textContent = looped;
}

// ---------- Preview ----------
let ctx = null, playing = null;
const decoded = new Map();
function audio() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}
function decode(file) {
  if (!decoded.has(file)) {
    decoded.set(file, load(file).then(async (bytes) => {
      let regions = null, rate = 44100;
      try { const w = readWav(bytes); rate = w.rate; if (w.tnge?.['sample.mode'] === 'multi') regions = w.tnge.regions; } catch { /* decodeAudioData decides */ }
      const buf = await audio().decodeAudioData(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
      return { buf, regions, rate };
    }));
  }
  return decoded.get(file);
}
// Plays a note as the EP does: the region whose key range holds it (or the nearest), at the
// note's pitch from the region's root, its sustain loop held until the note ends.
function playNote(s, note, when, dur, out) {
  const ac = audio();
  const src = ac.createBufferSource();
  src.buffer = s.buf;
  let offset = 0, length = s.buf.duration, rate = 1;
  if (s.regions?.length) {
    const dist = (r) => (note < r['sample.lokey'] ? r['sample.lokey'] - note : note > r['sample.hikey'] ? note - r['sample.hikey'] : 0);
    const r = s.regions.reduce((a, b) => (dist(b) < dist(a) ? b : a));
    offset = r['sample.start'] / s.rate;
    length = (r['sample.end'] - r['sample.start']) / s.rate;
    rate = 2 ** ((note - r['sound.rootnote']) / 12);
    if (r['sound.loopstart'] >= 0 && r['sound.loopend'] > r['sound.loopstart']) {
      src.loop = true; src.loopStart = r['sound.loopstart'] / s.rate; src.loopEnd = r['sound.loopend'] / s.rate; length = Infinity;
    }
  }
  src.playbackRate.value = rate;
  const g = ac.createGain();
  const end = when + Math.min(dur ?? length / rate, length / rate);
  g.gain.setValueAtTime(1, when);
  g.gain.setValueAtTime(1, Math.max(when, end - 0.02));
  g.gain.linearRampToValueAtTime(0, end + 0.15);
  src.connect(g).connect(out);
  src.start(when, offset);
  src.stop(end + 0.2);
  return end + 0.2;
}
function stop() {
  if (!playing) return;
  playing.out.disconnect();
  clearTimeout(playing.timer);
  playing.btn.classList.remove('on');
  playing.btn.innerHTML = PLAY_ICON;
  playing = null;
}
async function preview(btn, file, notes) {
  const again = playing?.btn === btn;
  stop();
  if (again) return;
  const ac = audio();
  const out = ac.createGain();
  out.gain.value = 0.8;
  out.connect(ac.destination);
  playing = { btn, out, timer: null };
  btn.classList.add('on');
  btn.innerHTML = STOP_ICON;
  try {
    const s = await decode(file);
    if (playing?.btn !== btn) return;
    let t = ac.currentTime + 0.05, end = t;
    for (const [note, dur] of notes) { end = playNote(s, note, t, dur, out); t += dur ?? 0; }
    playing.timer = setTimeout(() => { if (playing?.btn === btn) stop(); }, (Math.max(end, t) - ac.currentTime) * 1000);
  } catch (e) {
    stop();
    $('#list-status').textContent = e.message;
  }
}
// An instrument's phrase: C3, C4 and C5 held long enough to hear the loops, then a C major
// arpeggio across three octaves, so the key ranges can be heard joining up.
const PHRASE = [[48, 0.9], [60, 0.9], [72, 0.9], ...[48, 52, 55, 60, 64, 67, 72, 76, 79, 84].map((n) => [n, 0.16]), [84, 0.8]];
// ---------- Download all ----------
async function downloadAll() {
  const btn = $('#zip');
  btn.disabled = true;
  const status = $('#zip-status');
  try {
    const list = [...state.gm.instruments.map((i) => i.file), ...state.drums.kits.flatMap((k) => k.sounds.map((s) => s.file)), 'LICENSE-GeneralUser-GS.txt'];
    const entries = [];
    let done = 0;
    for (let i = 0; i < list.length; i += 8) {
      const part = await Promise.all(list.slice(i, i + 8).map((f) => load(f).then((data) => ({ name: `EP_GM/${f}`, data }))));
      entries.push(...part);
      done += part.length;
      status.textContent = `Fetching ${done} of ${list.length} files…`;
    }
    const blob = writeZip(entries);
    save(blob, `EP_GM-v${state.gm.version}.zip`);
    status.textContent = `EP_GM-v${state.gm.version}.zip, ${(blob.size / 1e6).toFixed(0)} MB.`;
    // The zip's files stay in memory otherwise; previews fetch again if needed.
    for (const f of list) if (!decoded.has(f)) files.delete(f);
  } catch (e) {
    status.textContent = `The download failed: ${e.message}`;
  } finally {
    btn.disabled = false;
  }
}
function save(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

// ---------- Pad maps ----------
// Pads fill in printed order (1-9, 0, ., ENTER), as the EP writer lays them out.
const FILL = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '.', 'ENT'];
function keypadHtml(name, label, keys) {
  const cells = KEYPAD.map((k) => (keys[k]
    ? `<div class="r2e-key"><b>${k}</b>${esc(keys[k][0])}<br><span class="t">${esc(keys[k][1] ?? '')}</span></div>`
    : `<div class="r2e-key empty"><b>${k}</b></div>`)).join('');
  return `<div class="r2e-pmgroup" style="--c:var(--g${name})"><h4><span class="r2e-gtag">${name}</span> ${esc(label)}</h4><div class="r2e-keys">${cells}</div></div>`;
}
function printOnly(cls) {
  const root = document.documentElement;
  root.classList.add(cls);
  const done = () => { root.classList.remove(cls); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  window.print();
}
const savePdf = (maps, name) => save(new Blob([padMapPdf(maps)], { type: 'application/pdf' }), name);

// The custom project's pad map, straight from the groups (no build needed).
function customMap() {
  const kits = state.drums.kits;
  const groups = state.groups.map((g, gi) => {
    const keys = {};
    if (g.kind === 'kit') KIT_PADS.forEach((s, i) => { const snd = kits[g.kit].sounds[s]; keys[FILL[i]] = [`${kits[g.kit].name} ${snd.hit}`, 'one-shot']; });
    else g.programs.slice(0, PADS).forEach((p, i) => { keys[FILL[i]] = [`${num(p)} ${instOf(p).name}`, 'key mode']; });
    return { name: GROUPS[gi], label: g.kind === 'kit' ? `${kits[g.kit].name} kit` : 'Instruments', keys };
  });
  return { title: 'EP_GM custom project', subtitle: `${getModel($('#model').value).short} · EP_GM sounds load into free sound slots from 900`, groups };
}
function renderCustomMap() {
  $('#custom-padmap').innerHTML = customMap().groups.map((g) => keypadHtml(g.name, `Group ${g.name}: ${g.label}`, g.keys)).join('');
}

// ---------- Full backup ----------
async function buildFullBackup() {
  const status = $('#backup-status');
  if (!state.template) { status.textContent = 'The EP project template is still loading; try again in a moment.'; return; }
  const btn = $('#build-backup');
  btn.disabled = true;
  try {
    const { blob, projects, soundBytes } = await buildBackup({
      gm: state.gm, drums: state.drums, template: state.template, loadFile: load, empty: true,   // nine empty projects (Ian, 5 Dec 2026)
      onProgress: (t) => { status.textContent = t; },
    });
    const name = `EP_GM full backup EP-40.pak`;
    save(blob, name);
    status.textContent = `${name}: 256 sounds (${(soundBytes / 1e6).toFixed(0)} MB of samples), 9 projects, ${(blob.size / 1e6).toFixed(0)} MB. Back up your EP before you restore it.`;
    state.backupMaps = projects.map(({ name: n, report }, i) => mapFromReport(report, {
      title: `Project ${i + 1}: ${n}`, subtitle: `EP_GM full backup, EP-40 · ${Math.round(report.tempo)} BPM`,
      second: (p) => `slot ${num(p.slot)}${p.trackName ? ` · ${p.trackName.replace(/ \(ch \d+\)/, '')}` : ''}`,
    }));
    $('#backup-padmaps').innerHTML = state.backupMaps.map((m) => `<div class="bk-map"><h4>${esc(m.title)} <span>${esc(m.subtitle.split('· ')[1] ?? '')}</span></h4><div class="r2e-padmap">${m.groups.map((g) => (g ? keypadHtml(g.name, `Group ${g.name}`, g.keys) : '')).join('')}</div></div>`).join('');
    $('#backup-padmap-wrap').hidden = !projects.some((p) => p.report.pads.length);   // empty projects need no map
    for (const f of [...files.keys()]) if (!decoded.has(f)) files.delete(f);
  } catch (e) {
    status.textContent = `The build failed: ${e.message}`;
  } finally {
    btn.disabled = false;
  }
}

// ---------- Custom project ----------
function useStarter(key) {
  state.groups = STARTERS[key].groups.map((g) => ({ ...g, programs: [...(g.programs ?? [])] }));
  state.current = state.groups.findIndex((g) => g.kind === 'inst' && g.programs.length < PADS);
  if (state.current < 0) state.current = 0;
  renderBuilder();
}
function addToGroup(program) {
  let g = state.groups[state.current];
  if (g.kind !== 'inst' || g.programs.length >= PADS) {
    const free = state.groups.findIndex((x) => x.kind === 'inst' && x.programs.length < PADS);
    if (free < 0) { $('#build-status').textContent = 'Every instrument group is full (12 pads each). Remove a sound or switch a kit group to instruments.'; return; }
    state.current = free;
    g = state.groups[free];
  }
  g.programs.push(program);
  renderBuilder();
  $('#build-status').textContent = `${instOf(program).name} added to group ${GROUPS[state.current]}.`;
}
function renderBuilder() {
  const kits = state.drums.kits;
  $('#groups').innerHTML = state.groups.map((g, gi) => {
    const kind = `<select data-kind="${gi}" aria-label="Group ${GROUPS[gi]} holds"><option value="inst"${g.kind === 'inst' ? ' selected' : ''}>Instruments</option>`
      + kits.map((k, i) => `<option value="kit:${i}"${g.kind === 'kit' && g.kit === i ? ' selected' : ''}>${esc(k.name)} kit</option>`).join('') + '</select>';
    const pads = g.kind === 'kit'
      ? KIT_PADS.map((s) => `<li>${esc(kits[g.kit].sounds[s].hit)}</li>`).join('')
      : g.programs.map((p, i) => `<li><span class="n">${num(p)}</span>${esc(instOf(p).name)}<button type="button" class="rm" data-remove="${gi}:${i}" aria-label="Remove ${esc(instOf(p).name)}">×</button></li>`).join('')
        + (g.programs.length < PADS ? `<li class="free">${PADS - g.programs.length} pad${PADS - g.programs.length > 1 ? 's' : ''} free</li>` : '');
    const cur = g.kind === 'inst' ? `<label class="cur"><input type="radio" name="current" value="${gi}"${state.current === gi ? ' checked' : ''}> add here</label>` : '';
    return `<section class="grp" style="--c: var(--g${GROUPS[gi]})"><h3><span class="r2e-gtag">${GROUPS[gi]}</span> ${kind} ${cur}</h3><ol>${pads}</ol></section>`;
  }).join('');
  const n = state.groups.reduce((s, g) => s + (g.kind === 'kit' ? KIT_PADS.length : g.programs.length), 0);
  const mb = state.groups.reduce((s, g) => s + (g.kind === 'kit' ? KIT_PADS.reduce((t, k) => t + kits[g.kit].sounds[k].seconds * 48000 * 2, 0) : g.programs.reduce((t, p) => t + instOf(p).seconds * 44100 * 2, 0)), 0) / 1e6;
  $('#build-sum').textContent = `${n} of 48 pads, about ${mb.toFixed(1)} MB of samples (the EP-40 has 128 MB in all, shared with the sounds already on it).`;
  $('#build').disabled = !n;
  renderCustomMap();
}
async function build() {
  const status = $('#build-status');
  if (!state.template) { status.textContent = 'The EP project template is still loading; try again in a moment.'; return; }
  const btn = $('#build');
  btn.disabled = true;
  status.textContent = 'Building…';
  try {
    const model = $('#model').value;
    const { song, groups } = starterSong(state.groups, state.gm, state.drums, load);
    const { blob, report } = await songToEP(song, state.template, { model, groups, fx: 'none' });
    save(blob, `EP_GM custom ${getModel(model).short}.ppak`);
    status.textContent = `EP_GM custom ${getModel(model).short}.ppak: ${report.pads.length} pads, ${(report.sampleBytes / 1e6).toFixed(1)} MB of samples.`
      + (report.warnings.length ? ` ${report.warnings.join(' ')}` : '');
  } catch (e) {
    status.textContent = `The build failed: ${e.message}`;
  } finally {
    btn.disabled = false;
  }
}
function modelNote() {
  const m = getModel($('#model').value);
  $('#model-note').hidden = m.tested;
  $('#model-name').textContent = m.short;
  $('#model-memory').textContent = `${m.note}${m.multi ? '' : ' It has no multisamples, so each instrument plays one key range, its loop written out.'}`;
}

// ---------- Start ----------
async function start() {
  try {
    const [gm, drums, tpl] = await Promise.all(['../data/epgm-manifest.json?v=20261205c', '../data/epgm-drums.json?v=20261205a', '../data/ep40-template.json']
      .map((u) => fetch(u).then((r) => { if (!r.ok) throw new Error(`${u} could not be loaded.`); return r.json(); })));
    state.gm = gm;
    state.drums = drums;
    state.template = templateFromData(tpl);
    renderLists();
    $('#starter').innerHTML = Object.entries(STARTERS).map(([k, s]) => `<option value="${k}">${esc(s.label)}</option>`).join('');
    useStarter('band');
    $('#build-backup').disabled = false;
    $('#list-status').textContent = '';
  } catch (e) {
    $('#list-status').textContent = `The EP_GM lists could not be loaded (${e.message}); reload the page.`;
  }
}
if (typeof document !== 'undefined' && $('#instruments')) {
  document.addEventListener('click', (ev) => {
    const p = ev.target.closest('[data-play]');
    if (p) { preview(p, instOf(Number(p.dataset.play)).file, PHRASE); return; }
    const d = ev.target.closest('[data-drum]');
    if (d) { const [k, i] = d.dataset.drum.split(':').map(Number); preview(d, state.drums.kits[k].sounds[i].file, [[60, null]]); return; }
    const a = ev.target.closest('[data-add]');
    if (a) { addToGroup(Number(a.dataset.add)); return; }
    const r = ev.target.closest('[data-remove]');
    if (r) { const [g, i] = r.dataset.remove.split(':').map(Number); state.groups[g].programs.splice(i, 1); renderBuilder(); }
  });
  $('#groups').addEventListener('change', (ev) => {
    const k = ev.target.closest('[data-kind]');
    if (k) {
      const g = Number(k.dataset.kind);
      state.groups[g] = k.value === 'inst' ? { kind: 'inst', programs: [] } : { kind: 'kit', kit: Number(k.value.split(':')[1]) };
      if (k.value === 'inst') state.current = g;
      renderBuilder();
      return;
    }
    if (ev.target.name === 'current') state.current = Number(ev.target.value);
  });
  $('#zip').addEventListener('click', downloadAll);
  $('#build').addEventListener('click', build);
  $('#starter').addEventListener('change', (ev) => useStarter(ev.target.value));
  $('#model').addEventListener('change', () => { modelNote(); renderCustomMap(); });
  $('#build-backup').addEventListener('click', buildFullBackup);
  $('#custom-pdf').addEventListener('click', () => savePdf([customMap()], `EP_GM custom ${getModel($('#model').value).short} pad map.pdf`));
  $('#custom-print').addEventListener('click', () => printOnly('print-custom'));
  $('#backup-pdf').addEventListener('click', () => state.backupMaps && savePdf(state.backupMaps, 'EP_GM full backup EP-40 pad maps.pdf'));
  $('#backup-print').addEventListener('click', () => printOnly('print-backup'));
  start();
}
