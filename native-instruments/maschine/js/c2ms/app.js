// Circuit2Maschine page: a Circuit Rhythm or Tracks pack -> a Maschine+ project (zip with Projects/<name>.mxprj
// and the pack samples it plays in Projects/<name> Samples/). The converter is ../c2ms-core.js (also
// run by native-instruments/maschine/tests/c2ms_build.mjs); the template and its byte map are MIDI2Maschine's
// (native-instruments/maschine/data/). Previews play the pack's own samples the way the Maschine's zones will, and
// Circuit Tracks synth/MIDI parts on the EP_GM samples (the same GeneralUser GS sounds as MaschineGM).
import { loadPack } from '../../../../novation/circuit/js/pack.js';
import { writeZipDeflate } from '../../../../novation/circuit/js/vendor/zip.js';
import { setupMode } from '../../../../novation/circuit/js/mode.js?v=20261203r2t';
import { PPQ } from '../m2ms-core.js?v=20261224ls';
import { PPQ as CPPQ } from '../../../../novation/circuit/js/song.js';
import { analyse, arrange, buildProject, samplesUsed, soundsUsed, wavInfo, defaultName, safeName, GROUPS, MODES, VERSION, planRenders, useRenders, rendersUsed, scaleWav } from '../c2ms-core.js?v=20270102tx';
import { arrangeTrax, traxEntry, buildTrax, TRAX_VERSION } from '../trax-core.js?v=20270102tx';
import { renderJobs } from '../../../../novation/circuit/js/c2c/render.js?v=20261229br';
import { gmFileForChoice, sample as gmSample } from '../m2mid/preview.js?v=20261207s';
import { playNote, audio } from '../../../../teenage-engineering/ep/js/e2m/player.js?v=20261207m';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const state = { how: 'samples', pack: null, file: '', entry: null, an: null, r: null, wavs: new Map(), muted: new Set(), progs: [], data: null, playing: null, zones: null, synthGm: new Set() };
const renderCache = new Map();
let engine = null;
const showSteps = (on) => document.querySelectorAll('.after-load').forEach((e) => { e.hidden = !on; });
$('#version').textContent = `v${VERSION}`;
setupMode('c2ms');

function data() {
  state.data ??= Promise.all([
    fetch('../data/c2m-template.mxprj?v=20261219nr').then((r) => { if (!r.ok) throw new Error('template: ' + r.status); return r.arrayBuffer(); }),
    fetch('../data/c2m-plan.json?v=20261218lv').then((r) => r.json()),
    fetch('../data/mgm-zones.json?v=20261208b').then((r) => r.json()),
  ]).then(([t, plan, zones]) => ({ template: new Uint8Array(t), plan, zones }));
  return state.data;
}
data().catch(() => {});
// TraxVST mode (trax-core.js): its template is fetched when it is picked
function traxData() {
  state.trax ??= Promise.all([
    fetch('../data/trax-template.mxprj?v=20270102tx').then((r) => { if (!r.ok) throw new Error('template: ' + r.status); return r.arrayBuffer(); }),
    fetch('../data/trax-plan.json?v=20270102tx').then((r) => r.json()),
  ]).then(([t, plan]) => ({ template: new Uint8Array(t), plan })).catch((e) => { state.trax = null; throw e; });
  return state.trax;
}
const trax = () => state.how === 'trax';
const analysed = () => analyse(state.pack, trax() ? traxEntry(state.entry) : state.entry, orderOpts());
const tag = (i) => (trax() ? i + 1 : GROUPS[i]);
document.querySelectorAll('#how input').forEach((i) => i.addEventListener('change', () => {
  state.how = document.querySelector('#how input:checked').value;
  document.querySelector('main').classList.toggle('trax', trax());
  if (trax()) traxData().catch(() => {});
  if (state.entry) { state.cellMutes = new Set(); render(); }
}));
document.querySelector('#how input[value="samples"]').checked = true;   // a browser may keep the last choice on a reload
$('#trax-version').textContent = TRAX_VERSION;
const info = (slot) => wavInfo(state.wavs.get(slot));

// ---------- Step 1: the pack ----------
const drop = $('#drop');
['dragover', 'dragenter'].forEach((e) => drop.addEventListener(e, (ev) => { ev.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((e) => drop.addEventListener(e, () => drop.classList.remove('over')));
drop.addEventListener('drop', (ev) => { ev.preventDefault(); if (ev.dataTransfer.files[0]) load(ev.dataTransfer.files[0]); });
$('#file').addEventListener('change', (ev) => { if (ev.target.files[0]) load(ev.target.files[0]); ev.target.value = ''; });

async function load(file) {
  stopAll();
  $('#load-status').textContent = `Reading ${file.name}…`;
  showSteps(false);
  $('#step-project').hidden = true;
  try {
    const pack = await loadPack(await file.arrayBuffer(), file.name);
    const wavs = new Map();
    for (const s of pack.samples) if (s.present) wavs.set(s.slot, new Uint8Array(await pack.zip.get(s.url)()));
    const { zones } = await data();
    Object.assign(state, { pack, file: file.name, wavs, decoded: new Map(), zones });
    const projects = pack.projects.filter((p) => !p.empty && !p.error);
    $('#load-status').textContent = `${pack.info.label} pack${pack.name ? ` "${pack.name}"` : ''}, ${projects.length} project${projects.length === 1 ? '' : 's'} with notes, ${wavs.size} samples.`;
    showProjects(projects);
    $('#drop').dispatchEvent(new CustomEvent('loaded', { detail: file.name }));   // js/loadstep.js
  } catch (e) {
    $('#load-status').textContent = `Couldn't read ${file.name}: ${e.message}`;
  }
}

// ---------- Step 2: the project ----------
function showProjects(projects) {
  const box = $('#projects');
  box.innerHTML = '';
  $('#step-project').hidden = false;
  if (!projects.length) { box.innerHTML = '<p class="status">This pack has no projects with notes.</p>'; return; }
  for (const e of projects) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'proj'; b.setAttribute('aria-pressed', 'false');
    const used = e.project.scenes.filter((s, i) => i === 0 || s.flags !== 0).length;
    b.innerHTML = `<span class="pn">${e.slot + 1}</span><span class="pt">${esc(e.name || `Project ${e.slot + 1}`)}</span><span class="pm">${Math.round(e.project.tempo)} BPM · ${used} scene${used === 1 ? '' : 's'}</span>`;
    b.addEventListener('click', () => { for (const x of box.children) x.setAttribute('aria-pressed', String(x === b)); pick(e); });
    box.append(b);
  }
  box.firstChild.click();
}

function pick(entry) {
  stopAll();
  state.entry = entry;
  state.muted = new Set();
  state.cellMutes = new Set();
  state.progs = [];
  state.synthGm = new Set();
  $('#name').value = defaultName(state.pack, entry).slice(0, 60);
  $('#order').value = 'auto';
  $('#custom').value = '';
  render();
  showSteps(true);
}

function orderOpts() {
  const k = $('#order').value;
  return k === 'auto' ? {} : { orderKind: k, custom: $('#custom').value };
}
const soundOptions = (key, synth = false, rendered = false) => (synth ? `<option value="render"${rendered ? ' selected' : ''}>Rendered from its patch</option>` : '') + Object.keys(state.zones).filter((k) => k !== '0').sort((a, b) => a - b)
  .map((k) => `<option value="${k}"${!rendered && Number(k) === key ? ' selected' : ''}>MaschineGM ${esc(state.zones[k].name)}</option>`).join('');

const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const secsOf = (r) => r.length / PPQ * 60 / r.tempo;

// Circuit Tracks synths are rendered from their own patches unless a MaschineGM sound is picked.
const willRender = (t) => t.kind === 'synth' && !state.synthGm.has(t.index) && t.hits.length > 0;

function render() {
  stopAll();
  const an = state.an = analysed();
  const r = state.r = arrange(an, info, { name: $('#name').value, zones: state.zones, progs: state.progs, cellMutes: state.cellMutes });
  $('#custom-row').hidden = $('#order').value !== 'custom';
  $('#source').innerHTML = `<dl class="r2e-summary">
    <dt>Project</dt><dd>${state.entry.slot + 1} ${esc(state.entry.name || '')}</dd>
    <dt>Tempo</dt><dd>${r.tempo} BPM</dd>
    <dt>Scenes</dt><dd>${an.order.map((s) => s + 1).join(', ') || '1'} <span class="short">(${an.orderKind === 'chain' ? 'the scene chain' : an.orderKind === 'used' ? 'every used scene' : 'your order'})</span></dd>
    <dt>Length</dt><dd>${Math.round(r.bars * 100) / 100} bars of 4/4, ${fmt(secsOf(r))}</dd></dl>`;
  $('#map tbody').innerHTML = r.groups.map((g, i) => {
    const t = g.track;
    if (trax()) {
      const real = t.kind === 'synth' ? `Patch <b>${esc(t.sound)}</b>` : t.kind === 'midi' ? '<span class="short">silent: no instrument of its own</span>'
        : [...t.count.keys()].filter((s) => state.pack.samples[s]?.present).sort((a, b) => t.count.get(b) - t.count.get(a)).slice(0, 6).map((s) => esc(`${s + 1} ${state.pack.samples[s].name}`)).join(', ') || '<span class="short">no steps</span>';
      const more = Math.max(0, t.count.size - 6);
      return `<tr${g.notes.length ? '' : ' class="idle"'}><td>${g.notes.length ? `<button class="btn play" type="button" data-solo="${i}" title="Play this track on its own" aria-label="Play ${esc(t.label)}">▶</button>` : ''}</td>
      <td><span class="gtag">${i + 1}</span></td><td>${esc(t.label)}</td><td>${real}${t.kind !== 'synth' && t.kind !== 'midi' && more ? ` <span class="short">and ${more} more</span>` : ''}</td>
      <td>${t.gm ? 'Notes' : an.rhythm ? MODES[t.mode] : 'One Shot'}</td><td class="c-num">${g.notes.length}</td></tr>`;
    }
    const samples = (g.blocks ?? []).map((b) => `${String(b.slot + 1).padStart(3, '0')} ${state.pack.samples[b.slot].name}`);
    if (g.gm) {
      return `<tr${g.notes.length ? '' : ' class="idle"'}><td>${g.notes.length ? `<button class="btn play" type="button" data-solo="${i}" title="Play this track on its own" aria-label="Play ${esc(t.label)}">▶</button>` : ''}</td>
      <td><span class="gtag">${tag(i)}</span></td>
      <td>${esc(t.label)}${t.kind === 'synth' ? ` <span class="short">${esc(t.sound)}</span>` : ''}</td>
      <td><span class="simple-only">${willRender(t) ? `Rendered from its patch <span class="short">(preview: MaschineGM ${esc(g.sound)})</span>` : `MaschineGM ${esc(g.sound)}`}</span><select class="adv" data-t="${i}" aria-label="Sound for ${esc(t.label)}">${soundOptions(g.prog, t.kind === 'synth', willRender(t))}</select>${willRender(t) ? `<span class="adv short"> preview plays MaschineGM ${esc(g.sound)}</span>` : ''}</td>
      <td>Notes</td>
      <td class="c-num">${g.notes.length}</td></tr>`;
    }
    const keys = (g.blocks ?? []).length > 1 ? ` <span class="short">(${g.blocks.map((b) => `${b.slot + 1}: root ${b.root}`).join(', ')})</span>` : '';
    return `<tr${g.notes.length ? '' : ' class="idle"'}><td>${g.notes.length ? `<button class="btn play" type="button" data-solo="${i}" title="Play this track on its own" aria-label="Play ${esc(t.label)}">▶</button>` : ''}</td>
      <td><span class="gtag">${tag(i)}</span></td>
      <td>${esc(t.label)}</td>
      <td>${samples.length ? esc(samples.join(', ')) : '<span class="short">no sample</span>'}<span class="adv">${keys}</span></td>
      <td>${MODES[t.mode]}</td>
      <td class="c-num">${g.notes.length}</td></tr>`;
  }).join('');
  $('#map tbody').querySelectorAll('select[data-t]').forEach((sel) => sel.addEventListener('change', () => {
    const t = Number(sel.dataset.t);
    if (sel.value === 'render') state.synthGm.delete(t);
    else { state.synthGm.add(t); state.progs[t] = Number(sel.value); }
    render();
  }));
  const need = soundsUsed({ groups: r.groups.filter((g) => !willRender(g.track)) });
  $('#needs').hidden = !need.length;
  $('#needed').innerHTML = need.map((n) => `<b>${esc(n)}</b>`).join(', ');
  $('#map tbody').querySelectorAll('[data-solo]').forEach((b) => b.addEventListener('click', () => play(b, Number(b.dataset.solo))));
  drawGrid();
  const warnings = trax() ? arrangeTrax(an, { muted: state.muted, cellMutes: state.cellMutes }).warnings : r.warnings;
  if (trax() && an.entry.byHand) warnings.push('This project has no scenes of its own: the patterns it was saved playing are Scene 1.');
  $('#warnings').innerHTML = warnings.map((w) => `<li>${esc(w)}</li>`).join('');
  $('#time').textContent = `0:00 / ${fmt(secsOf(r))}`;
  $('#build-status').textContent = '';
}
$('#order').addEventListener('change', () => { if (state.entry) { state.cellMutes = new Set(); render(); } });
$('#custom').addEventListener('change', () => { if (state.entry) { state.cellMutes = new Set(); render(); } });

// ---------- Step 4: the song grid (Circuit scenes in play order x tracks, cells = pattern chains) ----------
let nowCol = -1;
function drawGrid() {
  const an = state.an, r = state.r;
  const barOf = (tick) => Math.round(tick / (CPPQ * 4)) + 1;
  let html = '<div class="labels"><div class="row-label head">Scene</div><div class="row-label head">Bar</div>';
  r.groups.forEach((g, i) => {
    const off = state.muted.has(i);
    const snd = trax() && g.gm ? (g.track.kind === 'synth' ? g.track.sound : '') : g.sound ?? '';
    html += `<div class="row-label"><button type="button" class="dot${off ? ' off' : ''}" style="--c:var(--mg${GROUPS[i]})" aria-pressed="${!off}" data-off="${i}" title="${off ? 'Unmute' : 'Mute'} ${esc(g.track.label)} everywhere (preview and project)"></button><span class="gtag">${tag(i)}</span><span class="nm" title="${esc(g.track.label)}: ${esc(snd)}">${esc(g.track.label)}</span><span class="snd">${esc(snd)}</span><button type="button" class="solo" data-solo="${i}" title="Play this track on its own">S</button></div>`;
  });
  html += '</div>';
  an.sections.forEach((sc, si) => {
    html += `<div class="col scene" data-col="${si}"><div class="hd go" data-from="${si}" title="Scene ${sc.scene + 1}: play from here">${sc.scene + 1}</div><div class="hd">${barOf(sc.tick)}</div>`;
    sc.cells.forEach((c, t) => {
      const name = `${r.groups[t].track.label} in scene ${sc.scene + 1}`;
      if (!c) { html += `<span class="cell empty" title="${esc(name)}: muted by the scene"></span>`; return; }
      const muted = state.cellMutes.has(`${si}|${t}`) || state.muted.has(t);
      const quiet = !c.notes;
      html += `<button type="button" class="cell${c.label.length > 2 ? ' chain' : ''}${muted ? ' muted' : quiet ? ' quiet' : ''}" data-cell="${si}|${t}" style="${muted || quiet ? '' : `background:var(--mg${GROUPS[t]})`}" title="${esc(name)}: pattern ${c.label}, ${c.notes} note${c.notes === 1 ? '' : 's'}${muted ? ' (muted: click to unmute)' : ' (click to mute here)'}">${muted ? '' : c.label}</button>`;
    });
    html += '</div>';
  });
  $('#grid').innerHTML = html;
  nowCol = -1;
}
function markNow(i) {
  if (i === nowCol) return;
  nowCol = i;
  document.querySelectorAll('#grid .col').forEach((c) => c.classList.toggle('now', Number(c.dataset.col) === i));
}
$('#grid').addEventListener('click', (ev) => {
  const d = ev.target.closest('[data-off]'), c = ev.target.closest('[data-cell]');
  const solo = ev.target.closest('[data-solo]'), from = ev.target.closest('[data-from]');
  if (solo) { play(solo, Number(solo.dataset.solo)); return; }
  if (from) { const r = state.r; play($('#play'), null, state.an.sections[Number(from.dataset.from)].tick * (PPQ / CPPQ) / PPQ * 60 / r.tempo, true); return; }
  if (d) { const g = Number(d.dataset.off); if (state.muted.has(g)) state.muted.delete(g); else state.muted.add(g); }
  else if (c) { if (state.muted.has(Number(c.dataset.cell.split('|')[1]))) return; const k = c.dataset.cell; if (state.cellMutes.has(k)) state.cellMutes.delete(k); else state.cellMutes.add(k); }
  else return;
  const at = state.playing === 'song' && player ? audio().currentTime - player.t0 : null;
  const sy = window.scrollY;
  render();
  window.scrollTo(0, sy);
  if (at != null) play($('#play'), null, Math.max(0, at), true);
});

// ---------- Previews: the pack's samples through the groups' zones ----------
let player = null;                                  // one AudioContext: EP_GM's player's
async function decoded(slot) {
  if (!state.decoded.has(slot)) {
    const b = state.wavs.get(slot);
    state.decoded.set(slot, b ? audio().decodeAudioData(b.slice().buffer).catch(() => null) : Promise.resolve(null));
  }
  return state.decoded.get(slot);
}

function stopAll() {
  if (player) { clearInterval(player.timer); player.out.disconnect(); player = null; }
  state.playing = null;
  document.querySelectorAll('.play.on, #play.on, #grid .solo.on').forEach((b) => b.classList.remove('on'));
  $('#play').textContent = 'Play preview';
  $('#bar span').style.width = '0';
  markNow(-1);
}

async function play(btn, solo, from = 0, force = false) {
  const again = !force && state.playing === (solo ?? 'song') && from === 0;
  stopAll();
  if (again || !state.r) return;
  const ac = audio();
  const r = state.r;
  const secs = (tick) => tick / PPQ * 60 / r.tempo;
  const list = [];
  const gmFiles = new Map();
  for (const [i, g] of r.groups.entries()) if (g.gm && (solo != null ? i === solo : !state.muted.has(i))) gmFiles.set(i, await gmFileForChoice({ program: g.prog }));
  r.groups.forEach((g, i) => {
    if (solo != null ? i !== solo : state.muted.has(i)) return;
    if (g.gm) {
      const file = gmFiles.get(i);
      if (file) for (const [pos, key, vel, dur] of g.notes) list.push({ at: secs(pos), dur: secs(dur), gm: file, note: key, vel });
      return;
    }
    for (const [pos, key, vel, dur] of g.notes) {
      const z = g.zones.find((x) => key >= x.lo && key <= x.hi);
      if (z) list.push({ at: secs(pos), dur: secs(dur), slot: z.slot, rate: 2 ** ((key - z.root) / 12), vel, loop: !!z.loop });
    }
  });
  list.sort((a, b) => a.at - b.at);
  if (!list.length) return;
  state.playing = solo ?? 'song';
  btn.classList.add('on');
  if (solo == null) btn.textContent = 'Stop';
  $('#play-status').textContent = 'Loading samples…';
  await Promise.all([...new Set(list.filter((x) => x.slot != null).map((x) => x.slot))].map(decoded));
  await Promise.all([...new Set(list.filter((x) => x.gm).map((x) => x.gm))].map(gmSample));
  if (state.playing !== (solo ?? 'song')) return;
  $('#play-status').textContent = '';
  const out = ac.createGain();
  out.gain.value = 0.35;
  out.connect(ac.destination);
  let start = from, end = secsOf(r);
  if (solo != null) { start = Math.max(0, list[0].at - 0.05); end = Math.min(end, list[list.length - 1].at + list[list.length - 1].dur + 0.5); }
  const p = player = { t0: ac.currentTime + 0.15 - start, out, idx: list.findIndex((x) => x.at >= start) };
  if (p.idx < 0) p.idx = list.length;
  const total = secsOf(r);
  p.timer = setInterval(async () => {
    const pos = ac.currentTime - p.t0;
    while (p.idx < list.length && list[p.idx].at < pos + 0.4) {
      const x = list[p.idx++];
      if (x.gm) {
        gmSample(x.gm).then((smp) => { if (player === p) playNote(smp, { note: x.note, vel: x.vel, dur: Math.max(0.05, x.dur) }, Math.max(p.t0 + x.at, ac.currentTime), { pitched: true, root: 60 }, out); });
        continue;
      }
      const buf = await decoded(x.slot);
      if (!buf || player !== p) continue;
      const src = ac.createBufferSource();
      src.buffer = buf; src.playbackRate.value = x.rate; src.loop = x.loop;
      const g = ac.createGain();
      const when = Math.max(p.t0 + x.at, ac.currentTime);
      g.gain.setValueAtTime((x.vel / 127) ** 1.5, when);
      g.gain.setTargetAtTime(0, when + x.dur, 0.01);
      src.connect(g).connect(out);
      src.start(when);
      src.stop(when + x.dur + 0.1);
    }
    if (solo == null) {
      const ct = pos * r.tempo / 60 * CPPQ;
      markNow(state.an.sections.findIndex((sc) => ct >= sc.tick && ct < sc.tick + sc.length));
      $('#time').textContent = `${fmt(Math.max(0, pos))} / ${fmt(total)}`;
      $('#bar span').style.width = `${Math.min(100, Math.max(0, pos) / total * 100)}%`;
    }
    if (pos > end + 0.3) stopAll();
  }, 50);
}
$('#play').addEventListener('click', () => play($('#play'), null));
$('#bar').addEventListener('click', (ev) => {
  if (!state.r) return;
  const box = $('#bar').getBoundingClientRect();
  state.playing = null;
  play($('#play'), null, Math.max(0, (ev.clientX - box.left) / box.width * secsOf(state.r)));
});

// ---------- Step 5: build and download ----------
$('#build').addEventListener('click', async () => {
  if (!state.an) return;
  const name = safeName($('#name').value) || 'Circuit2Maschine';
  $('#build-status').textContent = 'Building…';
  try {
    const { template, plan } = await data();
    const an = analysed();
    if (trax()) { await buildTraxProject(an, name); return; }
    const which = new Set(an.tracks.filter(willRender).map((t) => t.index));
    const jobs = planRenders(an, which);
    let renders = null;
    if (jobs.length) {
      $('#build-status').textContent = `Rendering ${jobs.length} synth samples…`;
      engine ??= await import('../../../../novation/circuit/js/pw/engine.js?v=20261229br');
      const wavs = await renderJobs(jobs, { engine, cache: renderCache, onProgress: (d, n) => { $('#build-status').textContent = `Rendering synth samples: ${d} of ${n}…`; } });
      renders = useRenders(jobs, wavs);
    }
    const r = buildProject(template, plan, an, info, { name, muted: state.muted, zones: state.zones, progs: state.progs, cellMutes: state.cellMutes, renders });
    const used = samplesUsed(r);
    const rendered = rendersUsed(r);
    const entries = [{ name: `Projects/${name}.mxprj`, data: r.bytes }];
    for (const s of used) entries.push({ name: `Projects/${name} Samples/${s.file}`, data: scaleWav(state.wavs.get(s.slot)) });
    for (const s of rendered) entries.push({ name: `Projects/${name} Samples/${s.file}`, data: s.bytes });
    const readme = [
      `${name}: made by Circuit2Maschine ${VERSION} (RosettaGM) from ${state.file}, project ${state.entry.slot + 1}.`,
      '',
      'Copy the Projects folder into your Maschine user folder (on the Maschine+ SD card:',
      'Native Instruments/Maschine 3/). The project and its samples folder go side by side.',
      ...(soundsUsed(r).length ? ['', 'It also plays these MaschineGM sounds, which must be in that folder\'s Sounds folder:', ...soundsUsed(r).map((n) => `  ${n}`),
        'The MaschineGM pack: https://github.com/GuinanNo1/RosettaGM/releases/download/maschinegm-v0.2/MaschineGM-v0.2.zip'] : []),
      '',
      'Groups (Circuit track -> group, sound on pad 1):',
      ...r.groups.map((g, i) => `  ${GROUPS[i]}: ${g.track.label} -> ${g.rendered ? `${g.sound} (rendered from the patch, ${g.renders.length} samples)` : g.sound ?? '(no sample)'} (${state.muted.has(i) ? 'muted, no notes' : `${g.notes.length} notes`})`),
      '',
      `Circuit scene order: ${an.order.map((s) => s + 1).join(', ')}. Scene n on the Maschine is the Circuit's scene n. Song view plays Scenes 1, 2, 3... in number order; in Ideas view, press a scene, then play.`,
      'Patterns use the Circuit\'s numbers: pattern 3 is the Circuit\'s pattern 3; chains such as "1-3" are in patterns 9-16. Unused slots are named Empty.',
      ...(r.scenes ? ['', 'Scenes (group: pattern):', ...r.scenes.map((sc, s) => sc && `  Scene ${s + 1}: ${sc.map((k, g) => (k == null ? null : `${GROUPS[g]} ${r.groups[g].patterns[k].name}`)).filter(Boolean).join(', ') || '(empty)'}`).filter(Boolean)] : []),
      '',
      'Reverb and delay: each track\'s Circuit sends set its group\'s Aux 1 (Plate Reverb, group A pad 15) and Aux 2 (Beat Delay, pad 16).',
      ...(state.cellMutes.size ? [`Muted on the page: ${[...state.cellMutes].map((k) => { const [si, t] = k.split('|').map(Number); return `${GROUPS[t]} in scene ${an.sections[si].scene + 1}`; }).join(', ')}.`] : []),
      ...(r.warnings.length ? ['', 'Warnings:', ...r.warnings.map((w) => `  ${w}`)] : []),
      '',
      ...(soundsUsed(r).length ? ['MaschineGM samples are rendered from GeneralUser GS by S. Christian Collins.'] : []),
      'Not affiliated with Native Instruments or Novation.',
      '',
    ].join('\r\n');
    entries.push({ name: `${name} - read me.txt`, data: new TextEncoder().encode(readme) });
    $('#build-status').textContent = 'Zipping the project and its samples…';
    const blob = await writeZipDeflate(entries);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${name} (Circuit2Maschine).zip`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    $('#build-status').textContent = `Saved ${a.download}: ${Math.round(r.bars * 100) / 100} bars, ${used.length} sample${used.length === 1 ? '' : 's'}${rendered.length ? ` and ${rendered.length} synth renders` : ''}.`;
  } catch (e) {
    $('#build-status').textContent = `Couldn't build the project: ${e.message}`;
  }
});

// The TraxVST project: one .mxprj, with a copy of the pack's one project inside.
async function buildTraxProject(an, name) {
  const { template, plan } = await traxData();
  const r = await buildTrax(template, plan, an, { name, muted: state.muted, cellMutes: state.cellMutes });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([r.bytes], { type: 'application/octet-stream' }));
  a.download = `${name}.mxprj`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  $('#build-status').textContent = `Saved ${a.download}: ${r.order.length} scene${r.order.length === 1 ? '' : 's'}, ${r.totals.slice(0, 8).reduce((x, y) => x + y, 0)} notes, ${(r.bytes.length / 1048576).toFixed(1)} MB.`;
}
