// Move2Maschine page: an Ableton Move Set (.ablbundle) -> a Maschine+ project (zip with Projects/<name>.mxprj
// and the Set's samples it plays in Projects/<name> Samples/). The converter is ../mv2ms-core.js (also run by
// native-instruments/maschine/tests/mv2ms_build.mjs); the template and its byte map are Circuit2Maschine's Template 4
// (native-instruments/maschine/data/c2m-*). Previews play the Set's samples the way the Maschine's zones will, and MaschineGM
// sounds on the EP_GM samples (the same GeneralUser GS sounds).
import { writeZipDeflate } from '../../../../novation/circuit/js/vendor/zip.js';
import { setupMode } from '../../../../novation/circuit/js/mode.js?v=20261203r2t';
import { PPQ, withKits, isKit } from '../m2ms-core.js?v=20261224ls';
import { readSet, analyse, arrange, buildProject, samplesUsed, soundsUsed, audioInfo, sampleBytes, pcmSample, safeNameOf, GROUPS, VERSION } from '../mv2ms-core.js?v=20261224dc';
import { gmFileForChoice, sample as gmSample } from '../m2mid/preview.js?v=20261207s';
import { playNote, audio } from '../../../../teenage-engineering/ep/js/e2m/player.js?v=20261207m';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const state = { set: null, file: '', an: null, r: null, muted: new Set(), cellMutes: new Set(), sounds: [], data: null, playing: null, zones: null, decoded: new Map() };
const showSteps = (on) => document.querySelectorAll('.after-load').forEach((e) => { e.hidden = !on; });
$('#version').textContent = `v${VERSION}`;
setupMode('mv2ms');

function data() {
  state.data ??= Promise.all([
    fetch('../data/c2m-template.mxprj?v=20261219nr').then((r) => { if (!r.ok) throw new Error('template: ' + r.status); return r.arrayBuffer(); }),
    fetch('../data/c2m-plan.json?v=20261218lv').then((r) => r.json()),
    fetch('../data/mgm-zones.json?v=20261208k').then((r) => r.json()),
    fetch('../data/mgm-kits.json?v=20261208k').then((r) => r.json()),
  ]).then(([t, plan, zones, kits]) => {
    const all = withKits(zones, kits);
    delete all['0'];                                             // the Standard kit is "k1"
    return { template: new Uint8Array(t), plan, zones: all };
  });
  return state.data;
}
data().catch(() => {});
const info = (uri) => audioInfo(sampleBytes(state.set, uri));

// ---------- Step 1: the Set ----------
const drop = $('#drop');
['dragover', 'dragenter'].forEach((e) => drop.addEventListener(e, (ev) => { ev.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((e) => drop.addEventListener(e, () => drop.classList.remove('over')));
drop.addEventListener('drop', (ev) => { ev.preventDefault(); if (ev.dataTransfer.files[0]) load(ev.dataTransfer.files[0]); });
$('#file').addEventListener('change', (ev) => { if (ev.target.files[0]) load(ev.target.files[0]); ev.target.value = ''; });

async function load(file) {
  stopAll();
  $('#load-status').textContent = `Reading ${file.name}…`;
  showSteps(false);
  $('#source').hidden = true;
  try {
    const set = await readSet(await file.arrayBuffer(), file.name);
    const { zones } = await data();
    const an = analyse(set);
    Object.assign(state, { set, file: file.name, an, zones, decoded: new Map(), sounds: [], cellMutes: new Set() });
    // tracks muted on the Move start muted here
    state.muted = new Set(an.tracks.filter((t) => t.muted).map((t) => t.index));
    const clips = an.tracks.reduce((n, t) => n + t.clips.filter(Boolean).length, 0);
    $('#load-status').textContent = `${an.tracks.length} tracks, ${clips} clip${clips === 1 ? '' : 's'}, ${new Set([...set.samples.values()]).size} samples.`;
    if (!clips) throw new Error('This Set has no clips.');
    $('#name').value = an.name.slice(0, 60);
    render();
    showSteps(true);
    $('#drop').dispatchEvent(new CustomEvent('loaded', { detail: file.name }));   // js/loadstep.js
  } catch (e) {
    $('#load-status').textContent = `Couldn't read ${file.name}: ${e.message}`;
  }
}

// The sound picker: the Set's own samples (when it has them), then the MaschineGM sounds; kits first for drum tracks.
function soundOptions(tr, current) {
  const zones = state.zones;
  const opt = (k, label) => `<option value="${k}"${k === current ? ' selected' : ''}>${esc(label)}</option>`;
  const kits = Object.keys(zones).filter(isKit).sort((a, b) => a.slice(1) - b.slice(1)).map((k) => opt(k, zones[k].name)).join('');
  const inst = Object.keys(zones).filter((k) => !isKit(k)).sort((a, b) => a - b).map((k) => opt(k, zones[k].name)).join('');
  const groups = [`<optgroup label="MaschineGM drum kits">${kits}</optgroup>`, `<optgroup label="MaschineGM instruments">${inst}</optgroup>`];
  const own = tr.own ? opt('own', tr.kind === 'drums' ? "The Set's kit samples" : tr.kind === 'audio' ? "The Set's audio clips" : "The Set's sample") : '';
  return own + (tr.kind === 'drums' ? groups : groups.reverse()).join('');
}
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const secsOf = (r) => r.length / PPQ * 60 / r.tempo;
const KIND = { drums: 'Drum kit', sampler: 'Sampler', drift: 'Drift', wavetable: 'Wavetable', audio: 'Audio track', none: 'No instrument' };

function render() {
  stopAll();
  const an = state.an;
  const r = state.r = arrange(an, info, { name: $('#name').value, zones: state.zones, sounds: state.sounds, muted: state.muted, cellMutes: state.cellMutes });
  $('#source').hidden = false;
  $('#source').innerHTML = `<dl class="r2e-summary">
    <dt>Set</dt><dd>${esc(an.name)}</dd>
    <dt>Tempo</dt><dd>${Math.round(r.tempo * 100) / 100} BPM</dd>
    <dt>Scenes</dt><dd>${r.sections.map((s) => s.scene + 1).join(', ') || 'none'} <span class="short">(scenes with clips)</span></dd>
    <dt>Preview</dt><dd>${Math.round(r.bars * 100) / 100} bars of 4/4, ${fmt(secsOf(r))}, each scene once</dd></dl>`;
  $('#map tbody').innerHTML = r.groups.map((g, i) => {
    const t = g.track;
    const play = g.notes ? `<button class="btn play" type="button" data-solo="${i}" title="Play this group on its own" aria-label="Play group ${GROUPS[i]}">▶</button>` : '';
    const choice = g.gm ? g.key : 'own';
    let simple;
    if (!g.zones) simple = '<span class="short">nothing to play</span>';
    else if (g.gm) simple = `MaschineGM ${esc(g.sound)}`;
    else if (t.kind === 'drums') simple = `${esc(g.sound)} <span class="short">(${g.blocks.length} pad${g.blocks.length === 1 ? '' : 's'})</span>`;
    else simple = `${esc(g.sound)}`;
    const padList = t.kind === 'drums' ? g.blocks.map((b) => `${b.pad.note}: ${b.pad.file}${b.pad.transpose ? ` (${b.pad.transpose > 0 ? '+' : ''}${b.pad.transpose})` : ''}`).join('\n') : '';
    const keys = !g.gm && g.blocks.length ? ` <span class="short"${padList ? ` title="${esc(padList)}"` : ''}>(${t.kind === 'drums' ? `${g.blocks.length} pad${g.blocks.length === 1 ? '' : 's'} on keys ${g.blocks[0].pad.note}-${g.blocks[g.blocks.length - 1].pad.note}` : t.kind === 'sampler' ? `${esc(t.sample.file)}, root ${g.blocks[0].root}` : `${g.blocks.length} clip sample${g.blocks.length > 1 ? 's' : ''} from key 36`})</span>` : '';
    return `<tr${g.notes ? '' : ' class="idle"'}><td>${play}</td>
      <td><span class="gtag">${GROUPS[i]}</span></td>
      <td>${esc(t.label)} <span class="short">${esc(KIND[t.kind])}${t.title && t.title !== KIND[t.kind] ? `: ${esc(t.title)}` : ''}${t.muted ? ' (muted on the Move)' : ''}</span></td>
      <td><span class="simple-only">${simple}</span><span class="adv"><select data-t="${i}" aria-label="Sound for ${esc(t.label)}">${soundOptions(t, choice)}</select>${keys}</span></td>
      <td class="fx">${esc(t.fx.join(', ') || '-')}</td>
      <td class="c-num">${g.notes ?? 0}</td></tr>`;
  }).join('');
  $('#map tbody').querySelectorAll('select[data-t]').forEach((sel) => sel.addEventListener('change', () => { state.sounds[sel.dataset.t] = sel.value; render(); }));
  $('#map tbody').querySelectorAll('[data-solo]').forEach((b) => b.addEventListener('click', () => play(b, Number(b.dataset.solo))));
  const need = soundsUsed(r);
  $('#needs').hidden = !need.length;
  $('#needed').innerHTML = need.map((n) => `<b>${esc(n)}</b>`).join(', ');
  drawGrid();
  $('#warnings').innerHTML = r.warnings.map((w) => `<li>${esc(w)}</li>`).join('');
  $('#time').textContent = `0:00 / ${fmt(secsOf(r))}`;
  $('#build-status').textContent = '';
}

// ---------- Step 3: the scene grid (Move scenes x groups, cells = clips) ----------
let nowCol = -1;
function drawGrid() {
  const r = state.r;
  let html = '<div class="labels"><div class="row-label head">Scene</div>';
  r.groups.forEach((g, i) => {
    const off = state.muted.has(i);
    html += `<div class="row-label"><button type="button" class="dot${off ? ' off' : ''}" style="--c:var(--mg${GROUPS[i]})" aria-pressed="${!off}" data-off="${i}" title="${off ? 'Unmute' : 'Mute'} group ${GROUPS[i]} everywhere (preview and project)"></button><span class="gtag">${GROUPS[i]}</span><span class="nm" title="${esc(g.track.label)}: ${esc(g.sound ?? '')}">${esc(g.track.title || g.track.label)}</span><span class="snd">${esc(g.sound ?? '')}</span><button type="button" class="solo" data-solo="${i}" title="Play this group on its own">S</button></div>`;
  });
  html += '</div>';
  r.sections.forEach((sc, si) => {
    html += `<div class="col scene" data-col="${si}"><div class="hd go" data-from="${si}" title="Scene ${sc.scene + 1}: play from here">${sc.scene + 1}</div>`;
    r.groups.forEach((g, t) => {
      const p = g.patterns?.[sc.scene];
      const name = `${g.track.label}, clip ${sc.scene + 1}`;
      if (!p) { html += `<span class="cell empty" title="${esc(name)}: empty slot"></span>`; return; }
      const muted = state.cellMutes.has(`${sc.scene}|${t}`) || state.muted.has(t);
      const quiet = !p.notes.length;
      html += `<button type="button" class="cell${muted ? ' muted' : quiet ? ' quiet' : ''}" data-cell="${sc.scene}|${t}" style="${muted || quiet ? '' : `background:var(--mg${GROUPS[t]})`}" title="${esc(name)}: ${p.length / (4 * PPQ)} bars, ${p.notes.length} note${p.notes.length === 1 ? '' : 's'}${muted ? ' (left out: click to put it back)' : ' (click to leave it out)'}">${muted ? '' : sc.scene + 1}</button>`;
    });
    html += '</div>';
  });
  if (!r.sections.length) html += '<p class="status">No scene has a clip with a sound.</p>';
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
  if (from) { play($('#play'), null, state.r.sections[Number(from.dataset.from)].tick / PPQ * 60 / state.r.tempo, true); return; }
  if (d) { const g = Number(d.dataset.off); if (state.muted.has(g)) state.muted.delete(g); else state.muted.add(g); }
  else if (c) { if (state.muted.has(Number(c.dataset.cell.split('|')[1]))) return; const k = c.dataset.cell; if (state.cellMutes.has(k)) state.cellMutes.delete(k); else state.cellMutes.add(k); }
  else return;
  const at = state.playing === 'song' && player ? audio().currentTime - player.t0 : null;
  const sy = window.scrollY;
  render();
  window.scrollTo(0, sy);
  if (at != null) play($('#play'), null, Math.max(0, at), true);
});

// ---------- Previews: the Set's samples through the groups' zones ----------
// AIFF isn't decoded by every browser: 8/16/24/32-bit PCM read here.
function decodeAiff(b) {
  const inf = audioInfo(b);
  if (!inf || String.fromCharCode(...b.subarray(0, 4)) !== 'FORM') return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let o = 12;
  while (o + 8 <= b.length) {
    const id = String.fromCharCode(...b.subarray(o, o + 4)), size = dv.getUint32(o + 4);
    if (id === 'SSND') {
      const start = o + 16 + dv.getUint32(o + 8), bps = Math.ceil(inf.bits / 8), ch = inf.channels;
      const frames = Math.min(inf.frames, Math.floor((b.length - start) / (bps * ch)));
      const little = String.fromCharCode(...b.subarray(8, 12)) === 'AIFC' && /sowt/.test(String.fromCharCode(...b.subarray(12, 200)));
      const buf = audio().createBuffer(ch, Math.max(1, frames), inf.rate);
      for (let c = 0; c < ch; c++) {
        const out = buf.getChannelData(c);
        for (let i = 0; i < frames; i++) {
          const p = start + (i * ch + c) * bps;
          let v = 0;
          for (let k = 0; k < bps; k++) v = (v << 8) | b[little ? p + bps - 1 - k : p + k];
          const full = 2 ** (8 * bps);
          if (v >= full / 2) v -= full;
          out[i] = v / (full / 2);
        }
      }
      return buf;
    }
    o += 8 + size + (size & 1);
  }
  return null;
}
async function decoded(uri) {
  if (!state.decoded.has(uri)) {
    const b = sampleBytes(state.set, uri);
    state.decoded.set(uri, !b ? Promise.resolve(null) : audio().decodeAudioData(b.slice().buffer).catch(() => decodeAiff(b)));
  }
  return state.decoded.get(uri);
}

let player = null;
function stopAll() {
  if (player) { clearInterval(player.timer); player.out.disconnect(); player = null; }
  state.playing = null;
  document.querySelectorAll('.play.on, #play.on, #grid .solo.on').forEach((b) => b.classList.remove('on'));
  $('#play').textContent = 'Play preview';
  $('#bar span').style.width = '0';
  markNow(-1);
}

// The events of the preview: each used scene once, its clips looped to the scene's length.
function events(r, solo) {
  const secs = (tick) => tick / PPQ * 60 / r.tempo;
  const list = [];
  r.sections.forEach((sec) => {
    r.groups.forEach((g, gi) => {
      if (solo != null ? gi !== solo : state.muted.has(gi)) return;
      const k = r.scenes[sec.scene][gi];
      if (k == null) return;
      const p = g.patterns[k];
      for (let t0 = 0; t0 < sec.length; t0 += p.length) {
        for (const [pos, key, vel, dur] of p.notes) {
          if (t0 + pos >= sec.length) break;
          const at = secs(sec.tick + t0 + pos), d = secs(Math.min(dur, sec.length - t0 - pos));
          if (g.gm) list.push({ at, dur: d, gm: g, note: key, vel });
          else {
            const z = g.zones.find((x) => key >= x.lo && key <= x.hi);
            if (z) list.push({ at, dur: g.type === 0 ? 30 : d, uri: z.uri, rate: 2 ** ((key - z.root) / 12), vel });
          }
        }
      }
    });
  });
  return list.sort((a, b) => a.at - b.at);
}

async function play(btn, solo, from = 0, force = false) {
  const again = !force && state.playing === (solo ?? 'song') && from === 0;
  stopAll();
  if (again || !state.r) return;
  const ac = audio();
  const r = state.r;
  const list = events(r, solo);
  if (!list.length) return;
  state.playing = solo ?? 'song';
  btn.classList.add('on');
  if (solo == null) btn.textContent = 'Stop';
  $('#play-status').textContent = 'Loading samples…';
  // MaschineGM sounds: the EP_GM file for each program, or each GM drum note of a kit
  for (const x of list) if (x.gm) x.file = await gmFileForChoice(x.gm.kit ? { drum: x.note } : { program: Number(x.gm.key) });
  await Promise.all([...new Set(list.filter((x) => x.uri).map((x) => x.uri))].map(decoded));
  await Promise.all([...new Set(list.filter((x) => x.file).map((x) => x.file))].map(gmSample));
  if (state.playing !== (solo ?? 'song')) return;
  $('#play-status').textContent = '';
  const out = ac.createGain();
  out.gain.value = 0.35;
  out.connect(ac.destination);
  let start = from, end = secsOf(r);
  if (solo != null) { start = Math.max(0, list[0].at - 0.05); end = Math.min(end, list[list.length - 1].at + Math.min(4, list[list.length - 1].dur) + 0.5); }
  const p = player = { t0: ac.currentTime + 0.15 - start, out, idx: list.findIndex((x) => x.at >= start) };
  if (p.idx < 0) p.idx = list.length;
  const total = secsOf(r);
  p.timer = setInterval(async () => {
    const pos = ac.currentTime - p.t0;
    while (p.idx < list.length && list[p.idx].at < pos + 0.4) {
      const x = list[p.idx++];
      if (x.gm) {
        if (!x.file) continue;
        gmSample(x.file).then((smp) => { if (player === p) playNote(smp, { note: x.note, vel: x.vel, dur: Math.max(0.05, x.dur) }, Math.max(p.t0 + x.at, ac.currentTime), { pitched: !x.gm.kit, root: 60 }, out); });
        continue;
      }
      const buf = await decoded(x.uri);
      if (!buf || player !== p) continue;
      const src = ac.createBufferSource();
      src.buffer = buf; src.playbackRate.value = x.rate;
      const g = ac.createGain();
      const when = Math.max(p.t0 + x.at, ac.currentTime);
      const len = Math.min(x.dur, buf.duration / x.rate);
      g.gain.setValueAtTime((x.vel / 127) ** 1.5, when);
      g.gain.setTargetAtTime(0, when + len, 0.01);
      src.connect(g).connect(out);
      src.start(when);
      src.stop(when + len + 0.1);
    }
    if (solo == null) {
      const ct = pos * r.tempo / 60 * PPQ;
      markNow(r.sections.findIndex((sc) => ct >= sc.tick && ct < sc.tick + sc.length));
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
$('#name').addEventListener('change', () => { if (state.an) render(); });

// ---------- Step 4: build and download ----------
$('#build').addEventListener('click', async () => {
  if (!state.an) return;
  const name = safeNameOf($('#name').value) || 'Move2Maschine';
  $('#build-status').textContent = 'Building…';
  try {
    const { template, plan } = await data();
    const r = buildProject(template, plan, state.an, info, { name, zones: state.zones, sounds: state.sounds, muted: state.muted, cellMutes: state.cellMutes });
    const used = samplesUsed(r);
    const entries = [{ name: `Projects/${name}.mxprj`, data: r.bytes }];
    for (const s of used) entries.push({ name: `Projects/${name} Samples/${s.file}`, data: pcmSample(sampleBytes(state.set, s.uri), s.db) });
    const need = soundsUsed(r);
    const readme = [
      `${name}: made by Move2Maschine ${VERSION} (RosettaGM) from ${state.file}.`,
      '',
      'Copy the Projects folder into your Maschine user folder (on the Maschine+ SD card:',
      'Native Instruments/Maschine 3/). The project and its samples folder go side by side.',
      ...(need.length ? ['', 'It also plays these MaschineGM sounds, which must be in that folder\'s Sounds folder:', ...need.map((n) => `  ${n}`),
        'The MaschineGM pack: https://github.com/GuinanNo1/RosettaGM/releases/download/maschinegm-v0.2/MaschineGM-v0.2.zip'] : []),
      '',
      'Groups (Move track -> group, sound on pad 1):',
      ...r.groups.map((g, i) => `  ${GROUPS[i]}: ${g.track.label} (${KIND[g.track.kind]}${g.track.title ? `: ${g.track.title}` : ''}) -> ${g.zones ? `${g.gm ? 'MaschineGM ' : ''}${g.sound}` : '(nothing to play)'} (${state.muted.has(i) ? 'muted, no notes' : `${g.notes ?? 0} notes`})`),
      '  E-H: free (the template\'s 001 Grand Piano, no notes).',
      '',
      'Scene n on the Maschine is the Move\'s scene n. Song view plays Scenes 1, 2, 3... in number order; in Ideas view, press a scene, then play.',
      'Pattern n of a group is the clip in the Move track\'s slot n. Unused slots are named Empty.',
      '', 'Scenes (group: pattern):',
      ...r.scenes.map((sc, s) => `  Scene ${s + 1}: ${sc.map((k, g) => (k == null ? null : `${GROUPS[g]} ${k + 1}`)).filter(Boolean).join(', ') || '(empty)'}`),
      '',
      'Reverb and delay: each track\'s Reverb and Delay effects set its group\'s Aux 1 (Plate Reverb, group A pad 15) and Aux 2 (Beat Delay, pad 16).',
      ...(state.cellMutes.size ? [`Left out on the page: ${[...state.cellMutes].map((k) => { const [s, t] = k.split('|').map(Number); return `${GROUPS[t]} in scene ${s + 1}`; }).join(', ')}.`] : []),
      ...(r.warnings.length ? ['', 'Warnings:', ...r.warnings.map((w) => `  ${w}`)] : []),
      '',
      ...(need.length ? ['MaschineGM samples are rendered from GeneralUser GS by S. Christian Collins.'] : []),
      'Not affiliated with Native Instruments or Ableton.',
      '',
    ].join('\r\n');
    entries.push({ name: `${name} - read me.txt`, data: new TextEncoder().encode(readme) });
    $('#build-status').textContent = 'Zipping the project and its samples…';
    const blob = await writeZipDeflate(entries);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${name} (Move2Maschine).zip`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    $('#build-status').textContent = `Saved ${a.download}: ${r.sections.length} scene${r.sections.length === 1 ? '' : 's'}, ${used.length} sample${used.length === 1 ? '' : 's'}.`;
  } catch (e) {
    $('#build-status').textContent = `Couldn't build the project: ${e.message}`;
  }
});
