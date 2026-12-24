// EP2Maschine page: an EP project backup (.ppak) -> a Maschine+ project (zip with Projects/<name>.mxprj and the
// EP samples it plays in Projects/<name> Samples/). The converter is ../ep2ms-core.js (also run by
// native-instruments/maschine/tests/ep2ms_build.mjs); the template and its byte map are Circuit2Maschine's Template 4
// (native-instruments/maschine/data/c2m-*). Previews play the EP's own samples the way the Maschine's zones will, and MaschineGM
// sounds through the EP_GM samples (the same GeneralUser GS sounds).
import { writeZipDeflate } from '../../../../novation/circuit/js/vendor/zip.js';
import { setupMode } from '../../../../novation/circuit/js/mode.js?v=20261203r2t';
import { PPQ, withKits } from '../m2ms-core.js?v=20261224ls';
import { readProject, soundIndex, analyse, arrangeScenes, buildProject, soundsUsed, keptScenes, sceneBars, safeName, padName, GROUPS, VERSION } from '../ep2ms-core.js?v=20261224dc';
import { MODELS } from '../../../../teenage-engineering/ep/js/epmodels.js?v=20261204c';
import { gmFileForChoice, sample as gmSample } from '../m2mid/preview.js?v=20261207s';
import { playNote, audio } from '../../../../teenage-engineering/ep/js/e2m/player.js?v=20261207m';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const state = { proj: null, file: '', an: null, r: null, muted: new Set(), cellMutes: new Set(), progs: {}, data: null, playing: null, index: soundIndex(), decoded: new Map() };
const showSteps = (on) => document.querySelectorAll('.after-load').forEach((e) => { e.hidden = !on; });
$('#version').textContent = `v${VERSION}`;
setupMode('e2ms');

function data() {
  state.data ??= Promise.all([
    fetch('../data/c2m-template.mxprj?v=20261219nr').then((r) => { if (!r.ok) throw new Error('template: ' + r.status); return r.arrayBuffer(); }),
    fetch('../data/c2m-plan.json?v=20261218lv').then((r) => r.json()),
    fetch('../data/mgm-zones.json?v=20261208b').then((r) => r.json()),
    fetch('../data/mgm-kits.json?v=20261208b').then((r) => r.json()),
    fetch('../../../teenage-engineering/ep/data/epgm-manifest.json').then((r) => r.json()),
    fetch('../../../teenage-engineering/ep/data/epgm-drums.json').then((r) => r.json()),
  ]).then(([t, plan, zones, kits, man, drums]) => {
    state.index = soundIndex(man, drums);
    return { template: new Uint8Array(t), plan, zones: withKits(zones, kits) };
  });
  return state.data;
}
data().catch(() => {});

// ---------- Step 1: the project ----------
const drop = $('#drop');
['dragover', 'dragenter'].forEach((e) => drop.addEventListener(e, (ev) => { ev.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((e) => drop.addEventListener(e, () => drop.classList.remove('over')));
drop.addEventListener('drop', (ev) => { ev.preventDefault(); if (ev.dataTransfer.files[0]) load(ev.dataTransfer.files[0]); });
$('#file').addEventListener('change', (ev) => { if (ev.target.files[0]) load(ev.target.files[0]); ev.target.value = ''; });
['gmsounds', 'fullbackup'].forEach((id) => $('#' + id).addEventListener('change', () => { if (state.proj) { state.progs = {}; render(); } }));

async function load(file) {
  stopAll();
  $('#load-status').textContent = `Reading ${file.name}…`;
  showSteps(false);
  $('#source').innerHTML = '';
  try {
    const [proj, d] = await Promise.all([file.arrayBuffer().then(readProject), data()]);
    Object.assign(state, { proj, file: file.name, zones: d.zones, muted: new Set(), cellMutes: new Set(), progs: {}, decoded: new Map() });
    $('#name').value = file.name.replace(/\.ppak$/i, '').replace(/^EP-\d+_[A-Z0-9]+_/, '').slice(0, 60);
    const model = MODELS[proj.model]?.short ?? proj.meta?.device_name ?? 'EP';
    const nPat = [...proj.patterns.values()].filter((p) => p.notes.length).length;
    const nScenes = proj.scenes.filter((s) => s.some((x) => x)).length;
    $('#load-status').textContent = '';
    $('#source').innerHTML = `<dl class="r2e-summary">
      <dt>Project</dt><dd>${esc(file.name)}</dd>
      <dt>Saved from</dt><dd>${esc(model)}${proj.meta?.device_version ? ` (OS ${esc(proj.meta.device_version)})` : ''}</dd>
      <dt>Tempo</dt><dd>${+proj.tempo.toFixed(2)} BPM</dd>
      <dt>Patterns</dt><dd>${nPat} with notes, in ${nScenes} scene${nScenes === 1 ? '' : 's'}</dd>
      <dt>Song mode</dt><dd>${proj.song.length ? `${proj.song.length} steps: ${proj.song.join(' ')}` : 'not used (every scene with patterns plays once)'}</dd>
      <dt>Samples</dt><dd>${proj.sounds.size} in the backup</dd>
      <dt>Length</dt><dd id="length"></dd></dl>`;
    render();
    showSteps(true);
    $('#drop').dispatchEvent(new CustomEvent('loaded', { detail: file.name }));   // js/loadstep.js
  } catch (e) {
    $('#load-status').textContent = `Couldn't read ${file.name}: ${e.message}`;
  }
}

const opts = () => ({ index: state.index, zones: state.zones, gmSounds: $('#gmsounds').checked, fullBackup: $('#fullbackup').checked, progs: state.progs });
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const secsOf = (r) => r.length / PPQ * 60 / r.tempo;
const soundOptions = (key) => Object.keys(state.zones).filter((k) => /^\d+$/.test(k) && k !== '0').sort((a, b) => a - b)
  .map((k) => `<option value="${k}"${Number(k) === key ? ' selected' : ''}>${esc(state.zones[k].name)}</option>`).join('');
const HOW = { kit: 'MaschineGM kit', gm: 'MaschineGM', ep: 'EP samples' };

// The song as played: [{ n (EP scene), slot (Maschine scene), tick, length }] in Maschine ticks.
function timeline() {
  const kept = new Set(keptScenes(state.an.order));
  let tick = 0;
  return state.an.order.map((n) => {
    const length = sceneBars(state.proj, n) * 4 * PPQ;
    const s = { n, slot: kept.has(n) ? state.r.sceneSlot.get(n) : null, tick, length };
    tick += length;
    return s;
  });
}

function render() {
  stopAll();
  const an = state.an = analyse(state.proj, opts());
  const r = state.r = arrangeScenes(an, { name: $('#name').value, muted: state.muted, cellMutes: state.cellMutes });
  state.cols = timeline();
  $('#length').textContent = `${Math.round(r.bars * 100) / 100} bars of 4/4, ${fmt(secsOf(r))}; scenes ${an.order.join(', ')}`;
  $('#map tbody').innerHTML = r.groups.map((g, i) => {
    if (!g) return `<tr class="idle"><td></td><td><span class="gtag">${GROUPS[i]}</span></td><td colspan="4"><span class="short">empty</span></td></tr>`;
    const u = g.unit;
    const n = g.patterns.reduce((k, p) => k + (p?.notes.length ?? 0), 0);
    const pads = u.pads.map((x) => `${padName(x.g, x.i)}`).join(' ');
    const what = u.kind === 'inst' ? 'Notes' : u.kind === 'kit' ? 'Drums' : 'Drums + notes';
    const samples = u.pads.map((x) => esc(x.sample)).join(', ');
    let sound;
    if (u.kind === 'inst' && g.gm) sound = `<span class="simple-only">${esc(g.sound)}</span><select class="adv" data-u="${esc(u.id)}" aria-label="MaschineGM sound for group ${GROUPS[i]}">${soundOptions(g.gm)}</select>`;
    else sound = `${esc(g.sound)}<br><span class="short">${samples}</span>`;
    return `<tr${n ? '' : ' class="idle"'}><td>${n ? `<button class="btn play" type="button" data-solo="${i}" title="Play this group on its own" aria-label="Play group ${GROUPS[i]}">▶</button>` : ''}</td>
      <td><span class="gtag">${GROUPS[i]}</span></td>
      <td class="pads">${esc(pads)}</td>
      <td>${sound} <span class="short">(${HOW[g.how] ?? ''})</span></td>
      <td>${what}</td>
      <td class="c-num">${n}</td></tr>`;
  }).join('');
  $('#map tbody').querySelectorAll('select[data-u]').forEach((sel) => sel.addEventListener('change', () => { state.progs[sel.dataset.u] = Number(sel.value); render(); }));
  $('#map tbody').querySelectorAll('[data-solo]').forEach((b) => b.addEventListener('click', () => play(b, Number(b.dataset.solo))));
  const need = soundsUsed(r);
  $('#needs').hidden = !need.length;
  $('#needed').innerHTML = need.map((x) => `<b>${esc(x)}</b>`).join(', ');
  drawGrid();
  $('#warnings').innerHTML = r.warnings.map((w) => `<li>${esc(w)}</li>`).join('');
  $('#time').textContent = `0:00 / ${fmt(secsOf(r))}`;
  $('#build-status').textContent = '';
}

// ---------- Step 3: the song grid (EP scenes in song order x groups) ----------
function drawGrid() {
  const r = state.r;
  let html = '<div class="labels"><div class="row-label head">Scene</div><div class="row-label head">Bar</div>';
  r.groups.forEach((g, i) => {
    if (!g) { html += `<div class="row-label"><span class="gtag">${GROUPS[i]}</span><span class="nm short">empty</span></div>`; return; }
    const off = state.muted.has(i);
    html += `<div class="row-label"><button type="button" class="dot${off ? ' off' : ''}" style="--c:var(--mg${GROUPS[i]})" aria-pressed="${!off}" data-off="${i}" title="${off ? 'Unmute' : 'Mute'} group ${GROUPS[i]} everywhere (preview and project)"></button><span class="gtag">${GROUPS[i]}</span><span class="nm" title="${esc(g.label)}: ${esc(g.sound)}">${esc(g.label)}</span><span class="snd">${esc(g.sound)}</span><button type="button" class="solo" data-solo="${i}" title="Play this group on its own">S</button></div>`;
  });
  html += '</div>';
  state.cols.forEach((c, ci) => {
    html += `<div class="col scene" data-col="${ci}"><div class="hd go" data-from="${ci}" title="EP scene ${c.n}${c.slot == null ? ' (left out: no room)' : `, Maschine Scene ${c.slot + 1}`}: play from here">${c.slot == null ? '–' : c.slot + 1}</div><div class="hd">${Math.round(c.tick / (4 * PPQ)) + 1}</div>`;
    r.groups.forEach((g, G) => {
      if (!g) { html += '<span class="cell empty"></span>'; return; }
      const pn = state.proj.scenes[c.n - 1]?.[g.unit.g];
      const k = c.slot == null ? null : g.slotOf.get(pn);
      const userMuted = state.cellMutes.has(`${c.n}|${G}`) || state.muted.has(G);
      if (!pn || (k == null && !userMuted)) { html += `<span class="cell empty" title="Group ${GROUPS[G]} plays nothing in scene ${c.n}"></span>`; return; }
      const name = `${GROUPS[G]}: EP pattern ${g.unit.g >= 0 ? 'ABCD'[g.unit.g] : ''}${pn}`;
      html += `<button type="button" class="cell${userMuted ? ' muted' : ''}" data-cell="${c.n}|${G}" style="${userMuted ? '' : `background:var(--mg${GROUPS[G]})`}" title="${esc(name)}${userMuted ? ' (muted)' : ''}">${'ABCD'[g.unit.g]}${pn}</button>`;
    });
    html += '</div>';
  });
  $('#grid').innerHTML = html;
}
let nowCol = -1;
function markNow(ci) {
  if (ci === nowCol) return;
  document.querySelectorAll('#grid .col.now').forEach((e) => e.classList.remove('now'));
  if (ci >= 0) document.querySelector(`#grid .col[data-col="${ci}"]`)?.classList.add('now');
  nowCol = ci;
}
$('#grid').addEventListener('click', (ev) => {
  const d = ev.target.closest('[data-off]'), c = ev.target.closest('[data-cell]'), from = ev.target.closest('[data-from]'), solo = ev.target.closest('.solo');
  if (solo) { play(solo, Number(solo.dataset.solo)); return; }
  if (from) { play($('#play'), null, state.cols[Number(from.dataset.from)].tick / PPQ * 60 / state.r.tempo, true); return; }
  if (d) { const g = Number(d.dataset.off); if (state.muted.has(g)) state.muted.delete(g); else state.muted.add(g); }
  else if (c) { if (state.muted.has(Number(c.dataset.cell.split('|')[1]))) return; const k = c.dataset.cell; if (state.cellMutes.has(k)) state.cellMutes.delete(k); else state.cellMutes.add(k); }
  else return;
  const at = state.playing === 'song' && player ? audio().currentTime - player.t0 : null;
  const sy = window.scrollY;
  render();
  window.scrollTo(0, sy);
  if (at != null) play($('#play'), null, Math.max(0, at), true);
});

// ---------- Previews ----------
let player = null;
async function decoded(file) {
  if (!state.decoded.has(file)) {
    const b = state.r.files.get(file);
    state.decoded.set(file, b ? audio().decodeAudioData(b.slice().buffer).catch(() => null) : Promise.resolve(null));
  }
  return state.decoded.get(file);
}

function stopAll() {
  if (player) { clearInterval(player.timer); player.out.disconnect(); player = null; }
  state.playing = null;
  document.querySelectorAll('.play.on, #play.on, #grid .solo.on').forEach((b) => b.classList.remove('on'));
  $('#play').textContent = 'Play preview';
  $('#bar span').style.width = '0';
  markNow(-1);
}

// Every note the project plays, in song order: [{ at, dur (s), zone, key, vel }].
function events(solo) {
  const r = state.r;
  const secs = (t) => t / PPQ * 60 / r.tempo;
  const list = [];
  for (const c of state.cols) {
    if (c.slot == null) continue;
    r.groups.forEach((g, G) => {
      if (!g || (solo != null ? G !== solo : state.muted.has(G))) return;
      const k = r.scenes[c.slot]?.[G];
      const p = k != null && g.patterns[k];
      if (!p) return;
      for (let rep = 0; rep < c.length; rep += p.length) for (const [pos, key, vel, dur] of p.notes) {
        if (rep + pos >= c.length) continue;
        const zone = g.zones.find((z) => key >= z.lo && key <= z.hi);
        if (zone) list.push({ at: secs(c.tick + rep + pos), dur: secs(Math.min(dur, c.length - rep - pos)), zone, key, vel, oneShot: g.type === 0 });
      }
    });
  }
  return list.sort((a, b) => a.at - b.at);
}

async function play(btn, solo, from = 0, force = false) {
  const again = !force && state.playing === (solo ?? 'song') && from === 0;
  stopAll();
  if (again || !state.r) return;
  const ac = audio();
  const r = state.r;
  let list = events(solo);
  if (!list.length) return;
  if (solo != null) { const t0 = list[0].at; list = list.filter((x) => x.at < t0 + 20); }
  state.playing = solo ?? 'song';
  btn.classList.add('on');
  if (solo == null) btn.textContent = 'Stop';
  $('#play-status').textContent = 'Loading samples…';
  // MaschineGM zones play the EP_GM sample for the same GM program or drum note
  const gmFile = new Map();
  for (const x of list) {
    const pv = x.zone.pv;
    if (!pv) continue;
    const id = pv.drum != null ? 'd' + pv.drum : 'p' + pv.program;
    if (!gmFile.has(id)) gmFile.set(id, gmFileForChoice(pv.drum != null ? { drum: pv.drum } : { program: pv.program }));
    x.gmId = id;
  }
  for (const [id, f] of gmFile) gmFile.set(id, await f);
  await Promise.all([...new Set(list.filter((x) => x.gmId).map((x) => gmFile.get(x.gmId)).filter(Boolean))].map((f) => gmSample(f).catch(() => null)));
  await Promise.all([...new Set(list.filter((x) => !x.zone.pv).map((x) => x.zone.path.split('/').pop()))].map(decoded));
  if (state.playing !== (solo ?? 'song')) return;
  $('#play-status').textContent = '';
  const out = ac.createGain();
  out.gain.value = 0.35;
  out.connect(ac.destination);
  let start = from, end = secsOf(r);
  if (solo != null) { start = Math.max(0, list[0].at - 0.05); end = list[list.length - 1].at + list[list.length - 1].dur + 0.5; }
  const p = player = { t0: ac.currentTime + 0.15 - start, out, idx: list.findIndex((x) => x.at >= start) };
  if (p.idx < 0) p.idx = list.length;
  const total = secsOf(r);
  p.timer = setInterval(async () => {
    const pos = ac.currentTime - p.t0;
    while (p.idx < list.length && list[p.idx].at < pos + 0.4) {
      const x = list[p.idx++];
      const when = Math.max(p.t0 + x.at, ac.currentTime);
      if (x.gmId) {
        const f = gmFile.get(x.gmId);
        if (!f) continue;
        const pv = x.zone.pv;
        gmSample(f).then((smp) => { if (player === p) playNote(smp, { note: pv.drum ?? x.key + (pv.t ?? 0), vel: x.vel, dur: Math.max(0.05, x.dur) }, Math.max(when, ac.currentTime), { pitched: pv.drum == null, root: 60 }, out); }).catch(() => {});
        continue;
      }
      const buf = await decoded(x.zone.path.split('/').pop());
      if (!buf || player !== p) continue;
      const src = ac.createBufferSource();
      src.buffer = buf; src.playbackRate.value = 2 ** ((x.key - x.zone.root) / 12);
      if (x.zone.loop) { src.loop = true; src.loopStart = x.zone.loop[0] / buf.sampleRate; src.loopEnd = x.zone.loop[1] / buf.sampleRate; }
      const g = ac.createGain();
      // one-shot pads play their whole sample, as on the EP and the Maschine (0.1 stopped them at 4 s)
      const len = x.oneShot ? Math.min(60, buf.duration / src.playbackRate.value) : x.dur;
      g.gain.setValueAtTime((x.vel / 127) ** 1.5, when);
      g.gain.setTargetAtTime(0, when + len, 0.02);
      src.connect(g).connect(out);
      src.start(when);
      src.stop(when + len + 0.2);
    }
    if (solo == null) {
      const t = pos * r.tempo / 60 * PPQ;
      markNow(state.cols.findIndex((c) => t >= c.tick && t < c.tick + c.length));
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

// ---------- Step 4: build and download ----------
$('#build').addEventListener('click', async () => {
  if (!state.an) return;
  const name = safeName($('#name').value) || 'EP2Maschine';
  $('#build-status').textContent = 'Building…';
  try {
    const { template, plan } = await data();
    const an = analyse(state.proj, opts());
    const r = buildProject(template, plan, an, { name, muted: state.muted, cellMutes: state.cellMutes });
    const entries = [{ name: `Projects/${name}.mxprj`, data: r.bytes }];
    for (const [f, d] of r.files) entries.push({ name: `Projects/${name} Samples/${f}`, data: d });
    const need = soundsUsed(r);
    const readme = [
      `${name}: made by EP2Maschine ${VERSION} (RosettaGM) from ${state.file}.`,
      '',
      'Copy the Projects folder into your Maschine user folder (on the Maschine+ SD card:',
      'Native Instruments/Maschine 3/). The project and its samples folder go side by side.',
      ...(need.length ? ['', 'It also plays these MaschineGM sounds, which must be in that folder\'s Sounds folder:', ...need.map((n) => `  ${n}`),
        'The MaschineGM pack (v0.2 or later; the drum kits are new in v0.2): https://github.com/GuinanNo1/RosettaGM/releases/download/maschinegm-v0.2/MaschineGM-v0.2.zip'] : []),
      '',
      'Groups (sound on pad 1):',
      ...r.groups.map((g, i) => (g ? `  ${GROUPS[i]}: EP pads ${g.unit.pads.map((x) => `${padName(x.g, x.i)} (${x.sample})`).join(', ')} -> ${g.sound}${state.muted.has(i) ? ' (muted, no notes)' : ''}` : `  ${GROUPS[i]}: empty`)),
      '',
      `EP song order: ${an.order.join(', ')}. Scene n on the Maschine is the EP's scene n. Song view plays Scenes 1, 2, 3... in number order; in Ideas view, press a scene, then play.`,
      'Patterns keep the EP\'s numbers and names: pattern 3 of a group made from EP group B is "B3". Unused slots are named Empty.',
      '',
      'Scenes (group: pattern):',
      ...r.scenes.map((sc, s) => (sc.some((k) => k != null) ? `  Scene ${s + 1}: ${sc.map((k, g) => (k == null ? null : `${GROUPS[g]} ${r.groups[g].patterns[k].name}`)).filter(Boolean).join(', ')}` : null)).filter(Boolean),
      '',
      'Effects: when the EP\'s master effect is the reverb or the delay, each EP group\'s FX amount sets its groups\' Aux 1 (Plate Reverb, group A pad 15) or Aux 2 (Beat Delay, pad 16).',
      ...(r.warnings.length ? ['', 'Warnings:', ...r.warnings.map((w) => `  ${w}`)] : []),
      '',
      ...(need.length ? ['MaschineGM samples are rendered from GeneralUser GS by S. Christian Collins.'] : []),
      'Not affiliated with Native Instruments or Teenage Engineering.',
      '',
    ].join('\r\n');
    entries.push({ name: `${name} - read me.txt`, data: new TextEncoder().encode(readme) });
    $('#build-status').textContent = 'Zipping the project and its samples…';
    const blob = await writeZipDeflate(entries);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${name} (EP2Maschine).zip`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    $('#build-status').textContent = `Saved ${a.download}: ${Math.round(r.bars * 100) / 100} bars, ${r.files.size} sample${r.files.size === 1 ? '' : 's'}.`;
  } catch (e) {
    $('#build-status').textContent = `Couldn't build the project: ${e.message}`;
  }
});
