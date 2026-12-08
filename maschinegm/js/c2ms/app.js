// Circuit2Maschine page: a Circuit Rhythm or Tracks pack -> a Maschine+ project (zip with Projects/<name>.mxprj
// and the pack samples it plays in Projects/<name> Samples/). The converter is ../c2ms-core.js (also
// run by maschinegm/tests/c2ms_build.mjs); the template and its byte map are MIDI2Maschine's
// (maschinegm/data/). Previews play the pack's own samples the way the Maschine's zones will, and
// Circuit Tracks synth/MIDI parts on the EP_GM samples (the same GeneralUser GS sounds as MaschineGM).
import { loadPack } from '../../../circuitgm/js/pack.js';
import { writeZipDeflate } from '../../../circuitgm/js/vendor/zip.js';
import { setupMode } from '../../../circuitgm/js/mode.js?v=20261203r2t';
import { PPQ } from '../m2ms-core.js?v=20261208d';
import { analyse, arrange, buildProject, samplesUsed, soundsUsed, wavInfo, defaultName, safeName, GROUPS, MODES, VERSION } from '../c2ms-core.js?v=20261208e';
import { gmFileForChoice, sample as gmSample } from '../m2mid/preview.js?v=20261207s';
import { playNote, audio } from '../../../ep_gm/js/e2m/player.js?v=20261207m';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const state = { pack: null, file: '', entry: null, an: null, r: null, wavs: new Map(), muted: new Set(), progs: [], data: null, playing: null, zones: null };
const showSteps = (on) => document.querySelectorAll('.after-load').forEach((e) => { e.hidden = !on; });
$('#version').textContent = `v${VERSION}`;
setupMode('c2ms');

function data() {
  state.data ??= Promise.all([
    fetch('../data/m2m-template.mxprj?v=20261208b').then((r) => { if (!r.ok) throw new Error('template: ' + r.status); return r.arrayBuffer(); }),
    fetch('../data/m2m-plan.json?v=20261208d').then((r) => r.json()),
    fetch('../data/mgm-zones.json?v=20261208b').then((r) => r.json()),
  ]).then(([t, plan, zones]) => ({ template: new Uint8Array(t), plan, zones }));
  return state.data;
}
data().catch(() => {});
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
    $('#load-status').textContent = `${file.name}: ${pack.info.label} pack${pack.name ? ` "${pack.name}"` : ''}, ${projects.length} project${projects.length === 1 ? '' : 's'} with notes, ${wavs.size} samples.`;
    showProjects(projects);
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
  state.progs = [];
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
const soundOptions = (key) => Object.keys(state.zones).filter((k) => k !== '0').sort((a, b) => a - b)
  .map((k) => `<option value="${k}"${Number(k) === key ? ' selected' : ''}>${esc(state.zones[k].name)}</option>`).join('');

const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const secsOf = (r) => r.length / PPQ * 60 / r.tempo;

function render() {
  stopAll();
  const an = state.an = analyse(state.pack, state.entry, orderOpts());
  const r = state.r = arrange(an, info, { name: $('#name').value, zones: state.zones, progs: state.progs });
  $('#custom-row').hidden = $('#order').value !== 'custom';
  $('#source').innerHTML = `<dl class="r2e-summary">
    <dt>Project</dt><dd>${state.entry.slot + 1} ${esc(state.entry.name || '')}</dd>
    <dt>Tempo</dt><dd>${r.tempo} BPM</dd>
    <dt>Scenes</dt><dd>${an.order.map((s) => s + 1).join(', ') || '1'} <span class="short">(${an.orderKind === 'chain' ? 'the scene chain' : an.orderKind === 'used' ? 'every used scene' : 'your order'})</span></dd>
    <dt>Length</dt><dd>${Math.round(r.bars * 100) / 100} bars of 4/4, ${fmt(secsOf(r))}</dd></dl>`;
  $('#map tbody').innerHTML = r.groups.map((g, i) => {
    const t = g.track;
    const samples = (g.blocks ?? []).map((b) => `${String(b.slot + 1).padStart(3, '0')} ${state.pack.samples[b.slot].name}`);
    if (g.gm) {
      return `<tr${g.notes.length ? '' : ' class="idle"'}><td>${g.notes.length ? `<button class="btn play" type="button" data-solo="${i}" title="Play this group on its own" aria-label="Play group ${GROUPS[i]}">▶</button>` : ''}</td>
      <td><span class="gtag">${GROUPS[i]}</span></td>
      <td>${esc(t.label)}${t.kind === 'synth' ? ` <span class="short">${esc(t.sound)}</span>` : ''}</td>
      <td><span class="simple-only">MaschineGM ${esc(g.sound)}</span><select class="adv" data-t="${i}" aria-label="MaschineGM sound for ${esc(t.label)}">${soundOptions(g.prog)}</select></td>
      <td>Notes</td>
      <td class="c-num">${g.notes.length}</td></tr>`;
    }
    const keys = (g.blocks ?? []).length > 1 ? ` <span class="short">(${g.blocks.map((b) => `${b.slot + 1}: root ${b.root}`).join(', ')})</span>` : '';
    return `<tr${g.notes.length ? '' : ' class="idle"'}><td>${g.notes.length ? `<button class="btn play" type="button" data-solo="${i}" title="Play this group on its own" aria-label="Play group ${GROUPS[i]}">▶</button>` : ''}</td>
      <td><span class="gtag">${GROUPS[i]}</span></td>
      <td>${esc(t.label)}</td>
      <td>${samples.length ? esc(samples.join(', ')) : '<span class="short">no sample</span>'}<span class="adv">${keys}</span></td>
      <td>${MODES[t.mode]}</td>
      <td class="c-num">${g.notes.length}</td></tr>`;
  }).join('');
  $('#map tbody').querySelectorAll('select[data-t]').forEach((sel) => sel.addEventListener('change', () => { state.progs[sel.dataset.t] = Number(sel.value); render(); }));
  const need = soundsUsed(r);
  $('#needs').hidden = !need.length;
  $('#needed').innerHTML = need.map((n) => `<b>${esc(n)}</b>`).join(', ');
  $('#map tbody').querySelectorAll('[data-solo]').forEach((b) => b.addEventListener('click', () => play(b, Number(b.dataset.solo))));
  $('#mix').innerHTML = r.groups.map((g, i) => (g.notes.length ? `<button type="button" data-g="${i}" aria-pressed="${state.muted.has(i)}" title="Mute or unmute this group">${GROUPS[i]}: ${esc(g.sound)}</button>` : '')).join('');
  $('#mix').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
    const g = Number(b.dataset.g);
    if (state.muted.has(g)) state.muted.delete(g); else state.muted.add(g);
    b.setAttribute('aria-pressed', String(state.muted.has(g)));
    if (state.playing === 'song') { const at = player ? audio().currentTime - player.t0 : 0; play($('#play'), null, Math.max(0, at)); }
  }));
  $('#warnings').innerHTML = r.warnings.map((w) => `<li>${esc(w)}</li>`).join('');
  $('#time').textContent = `0:00 / ${fmt(secsOf(r))}`;
  $('#build-status').textContent = '';
}
$('#order').addEventListener('change', () => { if (state.entry) render(); });
$('#custom').addEventListener('change', () => { if (state.entry) render(); });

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
  document.querySelectorAll('.play.on, #play.on').forEach((b) => b.classList.remove('on'));
  $('#play').textContent = 'Play preview';
  $('#bar span').style.width = '0';
}

async function play(btn, solo, from = 0) {
  const again = state.playing === (solo ?? 'song') && from === 0;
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
    const an = analyse(state.pack, state.entry, orderOpts());
    const r = buildProject(template, plan, an, info, { name, muted: state.muted, zones: state.zones, progs: state.progs });
    const used = samplesUsed(r);
    const entries = [{ name: `Projects/${name}.mxprj`, data: r.bytes }];
    for (const s of used) entries.push({ name: `Projects/${name} Samples/${s.file}`, data: state.wavs.get(s.slot) });
    const readme = [
      `${name}: made by Circuit2Maschine ${VERSION} (RosettaGM) from ${state.file}, project ${state.entry.slot + 1}.`,
      '',
      'Copy the Projects folder into your Maschine user folder (on the Maschine+ SD card:',
      'Native Instruments/Maschine 3/). The project and its samples folder go side by side.',
      ...(soundsUsed(r).length ? ['', 'It also plays these MaschineGM sounds, which must be in that folder\'s Sounds folder:', ...soundsUsed(r).map((n) => `  ${n}`),
        'The MaschineGM pack: https://github.com/GuinanNo1/RosettaGM/releases/download/maschinegm-v0.1/MaschineGM-v0.1.zip'] : []),
      '',
      'Groups (Circuit track -> group, sound on pad 1):',
      ...r.groups.map((g, i) => `  ${GROUPS[i]}: ${g.track.label} -> ${g.sound ?? '(no sample)'} (${state.muted.has(i) ? 'muted, no notes' : `${g.notes.length} notes`})`),
      '',
      `Scenes played: ${an.order.map((s) => s + 1).join(', ')}. The whole song is Pattern 1 of each group, in Scene 1.`,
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
    $('#build-status').textContent = `Saved ${a.download}: ${Math.round(r.bars * 100) / 100} bars, ${used.length} sample${used.length === 1 ? '' : 's'}.`;
  } catch (e) {
    $('#build-status').textContent = `Couldn't build the project: ${e.message}`;
  }
});
