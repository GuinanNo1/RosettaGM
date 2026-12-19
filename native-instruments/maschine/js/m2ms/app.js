// MIDI2Maschine page: a Standard MIDI File -> a Maschine+ project (zip with Projects/<name>.mxprj,
// and, unless unticked, the MaschineGM sounds it needs, taken from the user's copy of the pack).
// The writer is native-instruments/maschine/js/m2ms-core.js (also run by native-instruments/maschine/tests/m2ms_check.mjs); the
// template, its byte map and the MaschineGM sounds' zones are in native-instruments/maschine/data/. Previews play
// through Maschine2MIDI's SongPreview: the MaschineGM pack's own zones once the user has chosen it (step 2),
// otherwise the EP_GM samples (the same GeneralUser GS sounds, one per instrument; drums follow the kit).
import { parseMidi, GM_NAMES, collapsedNote } from '../../../../novation/circuit/js/midifile.js';
import { readZip, writeZipDeflate } from '../../../../novation/circuit/js/vendor/zip.js';
import { setupMode } from '../../../../novation/circuit/js/mode.js?v=20261203r2t';
import { arrange, buildProject, previewSong, soundsUsed, withKits, isKit, SECTION_BARS, VERSION } from '../m2ms-core.js?v=20261219pk';
import { SongPreview } from '../m2mid/preview.js?v=20261219pk';
import { audio, decodeSample } from '../../../../teenage-engineering/ep/js/e2m/player.js?v=20261207m';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const state = { song: null, file: '', choices: {}, muted: new Set(), cellMutes: new Set(), data: null, t4: null, r: null, pack: null, playing: null };
const player = new SongPreview();
const showSteps = (on) => document.querySelectorAll('.after-load').forEach((e) => { e.hidden = !on; });
$('#version').textContent = `v${VERSION}`;
setupMode('m2ms');

// The template, its byte map and the sounds' zones (instruments and drum kits), fetched once.
function data() {
  state.data ??= Promise.all([
    fetch('../data/m2m-template.mxprj?v=20261208b').then((r) => { if (!r.ok) throw new Error('template: ' + r.status); return r.arrayBuffer(); }),
    fetch('../data/m2m-plan.json?v=20261208d').then((r) => r.json()),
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
// Template 4 (16 patterns x 16 scenes per group, shared with Circuit2Maschine), for "patterns of N bars"
function t4() {
  state.t4 ??= Promise.all([
    fetch('../data/c2m-template.mxprj?v=20261218lv').then((r) => { if (!r.ok) throw new Error('template: ' + r.status); return r.arrayBuffer(); }),
    fetch('../data/c2m-plan.json?v=20261218lv').then((r) => r.json()),
  ]).then(([t, plan]) => ({ template: new Uint8Array(t), plan }));
  return state.t4;
}
// Pattern length (Advanced): 0 = the whole song as one pattern (Simple), else bars per pattern
const sectionBars = () => (document.documentElement.classList.contains('simple') ? 0 : Number($('#bars').value) || 0);
async function planFor() {
  const d = await data();
  const bars = sectionBars();
  return bars ? { ...d, ...(await t4()), bars } : { ...d, bars: 0 };
}
// Advanced splits at 16 bars by default; the labels name the song's meter once a file is loaded
const barsOptions = (meter = '') => { const v = $('#bars').value || '16'; $('#bars').innerHTML = SECTION_BARS.map((b) => `<option value="${b}">${b} bar${b > 1 ? 's' : ''}${meter ? ` of ${meter}` : ''}</option>`).join('') + '<option value="0">One long pattern (whole song)</option>'; $('#bars').value = v; };
barsOptions();
$('#bars').addEventListener('change', () => { if (state.song) { stopAll(); state.cellMutes = new Set(); render(); } });
document.querySelector('#advanced').addEventListener('change', () => { if (state.song && Number($('#bars').value)) { stopAll(); state.cellMutes = new Set(); render(); } });

// ---------- Step 1: the MIDI file ----------
const drop = $('#drop');
['dragover', 'dragenter'].forEach((e) => drop.addEventListener(e, (ev) => { ev.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((e) => drop.addEventListener(e, () => drop.classList.remove('over')));
drop.addEventListener('drop', (ev) => { ev.preventDefault(); if (ev.dataTransfer.files[0]) load(ev.dataTransfer.files[0]); });
$('#file').addEventListener('change', (ev) => { if (ev.target.files[0]) load(ev.target.files[0]); });

async function load(file) {
  stopAll();
  $('#load-status').textContent = `Reading ${file.name}…`;
  try {
    const song = parseMidi(await file.arrayBuffer());
    await data();
    if (!song.sources.some((s) => s.notes.length)) throw new Error('This MIDI file has no notes.');
    Object.assign(state, { song, file: file.name, choices: {}, muted: new Set(), cellMutes: new Set() });
    $('#name').value = file.name.replace(/\.(mid|midi|rmi|kar)$/i, '').replace(/[\\/:*?"<>|]/g, '_').slice(0, 60);
    $('#load-status').textContent = '';
    await render();
    showSteps(true);
  } catch (e) {
    $('#load-status').textContent = `Couldn't read ${file.name}: ${e.message}`;
    showSteps(false);
  }
}

// The sound picker: the drum kits first for the drum channel, the instruments first for the others.
const soundOptions = (zones, key, drums) => {
  const opt = (k) => `<option value="${k}"${k === key ? ' selected' : ''}>${esc(zones[k].name)}</option>`;
  const kits = Object.keys(zones).filter(isKit).sort((a, b) => a.slice(1) - b.slice(1)).map(opt).join('');
  const inst = Object.keys(zones).filter((k) => !isKit(k)).sort((a, b) => a - b).map(opt).join('');
  const groups = [`<optgroup label="Drum kits">${kits}</optgroup>`, `<optgroup label="Instruments">${inst}</optgroup>`];
  return (drums ? groups : groups.reverse()).join('');
};
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

async function render() {
  const { plan, zones, bars } = await planFor();
  state.zones = zones;
  const r = state.r = arrange(state.song, plan, zones, state.choices, { bars, cellMutes: state.cellMutes });
  barsOptions(r.meter);
  const s = state.song;
  const progs = {};
  for (const src of s.sources) if (!(src.channel in progs)) progs[src.channel] = src.program;
  $('#source').innerHTML = `<dl class="r2e-summary">
    <dt>File</dt><dd>${esc(state.file)}</dd>
    <dt>Tempo</dt><dd>${r.tempo.toFixed(1)} BPM${s.tempoChanges ? ` (${s.tempoChanges} tempo change${s.tempoChanges > 1 ? 's' : ''} not carried)` : ''}</dd>
    <dt>Length</dt><dd>${r.bars} bar${r.bars > 1 ? 's' : ''} of ${r.meter}</dd>
    <dt>Patterns</dt><dd>${r.split ? `${r.sections.length} per group, ${r.per} bar${r.per > 1 ? 's' : ''} each, in Scenes 1 to ${r.sections.length}` : 'one per group, the whole song, in Scene 1'}</dd>
    <dt>Parts</dt><dd>${r.parts.length} of ${new Set(s.sources.filter((x) => x.notes.length).map((x) => x.channel)).size} MIDI channel(s)</dd></dl>`;
  $('#map tbody').innerHTML = r.parts.map((p) => {
    const gm = p.ch === 9 ? 'Drums' : `${progs[p.ch] + 1} ${GM_NAMES[progs[p.ch]] ?? ''}`;
    return `<tr><td><button class="btn play" type="button" data-solo="${p.ch}" title="Play this part on its own" aria-label="Play group ${'ABCDEFGH'[p.group]}'s part">▶</button></td>
      <td><span class="gtag">${'ABCDEFGH'[p.group]}</span> <span class="short">${r.split ? `Patterns 1-${r.sections.length}` : 'Pattern 1'}</span></td>
      <td>${p.ch + 1} <span class="short">${esc(gm)}</span></td>
      <td><span class="simple-only">${esc(p.sound)}</span><select class="adv" data-ch="${p.ch}" aria-label="MaschineGM sound for channel ${p.ch + 1}">${soundOptions(zones, p.key, p.ch === 9)}</select></td>
      <td class="c-num">${p.notes.length < p.total ? `${p.notes.length} of ${p.total}` : p.total}</td></tr>`;
  }).join('');
  $('#map tbody').querySelectorAll('select').forEach((sel) => sel.addEventListener('change', () => {
    stopAll();
    state.choices[sel.dataset.ch] = sel.value;
    render();
  }));
  $('#map tbody').querySelectorAll('[data-solo]').forEach((b) => b.addEventListener('click', () => play(b, Number(b.dataset.solo))));
  drawGrid();
  $('#warnings').innerHTML = [collapsedNote(state.song), ...r.warnings].filter(Boolean).map((w) => `<li>${esc(w)}</li>`).join('');
  renderNeeded();
  $('#time').textContent = `0:00 / ${fmt(r.length / 960 * 60 / r.tempo)}`;
  $('#build-status').textContent = '';
}

// ---------- The song grid: sections (patterns) x groups; a cell is one group's notes in that section ----------
const G = 'ABCDEFGH';
let nowCol = -1;
function drawGrid() {
  const r = state.r;
  let html = `<div class="labels">${r.split ? '<div class="row-label head">Scene</div><div class="row-label head">Bar</div>' : '<div class="row-label head">Bar</div>'}`;
  r.parts.forEach((p) => {
    const off = state.muted.has(p.ch), g = G[p.group];
    html += `<div class="row-label"><button type="button" class="dot${off ? ' off' : ''}" style="--c:var(--mg${g})" aria-pressed="${!off}" data-off="${p.ch}" title="${off ? 'Unmute' : 'Mute'} group ${g} everywhere (preview and project)"></button><span class="gtag">${g}</span><span class="nm" title="MIDI channel ${p.ch + 1}: ${esc(p.sound)}">${esc(p.sound)}</span><span class="snd">ch ${p.ch + 1}</span><button type="button" class="solo" data-solo="${p.ch}" title="Play this group on its own">S</button></div>`;
  });
  html += '</div>';
  r.sections.forEach((sec, si) => {
    const to = sec.from + sec.bars - 1;
    html += `<div class="col scene" data-col="${si}"><div class="hd go" data-from="${si}" title="${r.split ? `Scene ${si + 1}, bars ${sec.from}-${to}` : `Bars ${sec.from}-${to}`}: play from here">${r.split ? si + 1 : sec.from}</div>${r.split ? `<div class="hd">${sec.from}</div>` : ''}`;
    r.parts.forEach((p) => {
      const n = p.cells[si], g = G[p.group];
      const where = `Group ${g} (${p.sound}), bars ${sec.from}-${to}`;
      if (!n) { html += `<span class="cell empty" title="${esc(where)}: no notes${r.split ? ', empty scene slot' : ''}"></span>`; return; }
      const muted = state.muted.has(p.ch) || state.cellMutes.has(`${si}|${p.group}`);
      const label = r.split ? String(si + 1) : '';
      html += `<button type="button" class="cell${muted ? ' muted' : ''}" data-cell="${si}|${p.group}" data-ch="${p.ch}" style="${muted ? '' : `background:var(--mg${g})`}" title="${esc(where)}: ${r.split ? `Pattern ${si + 1}, ` : ''}${n} note${n === 1 ? '' : 's'}${muted ? ' (muted: click to unmute)' : ' (click to mute here)'}">${muted ? '' : label}</button>`;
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
const secsAt = (tick) => tick / 960 * 60 / state.r.tempo;
$('#grid').addEventListener('click', async (ev) => {
  const d = ev.target.closest('[data-off]'), c = ev.target.closest('[data-cell]');
  const solo = ev.target.closest('[data-solo]'), from = ev.target.closest('[data-from]');
  if (solo) { play(solo, Number(solo.dataset.solo)); return; }
  if (from) { state.playing = null; play($('#play'), null, secsAt(state.r.sections[Number(from.dataset.from)].start)); return; }
  if (d) { const ch = Number(d.dataset.off); if (state.muted.has(ch)) state.muted.delete(ch); else state.muted.add(ch); }
  else if (c) { if (state.muted.has(Number(c.dataset.ch))) return; const k = c.dataset.cell; if (state.cellMutes.has(k)) state.cellMutes.delete(k); else state.cellMutes.add(k); }
  else return;
  const at = state.playing === 'song' && player.song ? audio().currentTime - player.song.t0 : null;
  const sy = window.scrollY;
  await render();
  window.scrollTo(0, sy);
  if (at != null) { state.playing = null; play($('#play'), null, Math.max(0, at)); }
});

function renderNeeded() {
  const withSounds = $('#with-sounds').checked;
  document.querySelectorAll('.if-sounds').forEach((e) => { e.hidden = !withSounds; });
  $('#build').textContent = withSounds ? 'Download project and sounds (zip)' : 'Download project (zip)';
  if (!state.r) return;
  $('#needed').innerHTML = soundsUsed(state.r).map((n) => `<b>${esc(n)}</b>`).join(', ');
  $('#needed-how').innerHTML = withSounds
    ? 'The download carries them in its <code>Sounds</code> folder.'
    : 'You unticked "Put the sounds the song needs into the download" in step 2, so they must already be there (from the <a href="https://github.com/GuinanNo1/RosettaGM/releases/download/maschinegm-v0.2/MaschineGM-v0.2.zip">MaschineGM pack</a>, v0.2, zip, 309 MB: copy the contents of its <code>Sounds</code> folder there once).';
  packStatus();
}
renderNeeded();

// ---------- Previews ----------
function stopAll() {
  player.stop();
  state.playing = null;
  document.querySelectorAll('.play.on, #play.on').forEach((b) => b.classList.remove('on'));
  $('#play').textContent = 'Play preview';
  $('#bar span').style.width = '0';
  markNow(-1);
}

// solo: a MIDI channel (one part) or null (the whole song, without muted parts)
async function play(btn, solo, from = 0) {
  const again = state.playing === (solo ?? 'song') && from === 0;
  stopAll();
  if (again) return;
  audio();                                                       // inside the click, for iOS
  const r = state.r;
  const secs = r.length / 960 * 60 / r.tempo;
  state.playing = solo ?? 'song';
  btn.classList.add('on');
  if (solo == null) btn.textContent = 'Stop';
  $('#play-status').textContent = 'Loading samples…';
  try {
    const ok = await player.start(previewTracks(r, solo == null ? state.muted : new Set()), {
      tempo: r.tempo, from, solo, ...packPreview(r),
      onPosition: (t) => {
        if (solo != null) return;
        $('#time').textContent = `${fmt(t)} / ${fmt(secs)}`;
        $('#bar span').style.width = `${Math.min(100, t / secs * 100)}%`;
        const tick = t * r.tempo / 60 * 960;
        markNow(r.sections.findIndex((sec) => tick >= sec.start && tick < sec.start + sec.length));
      },
      onEnd: () => stopAll(),
    });
    $('#play-status').textContent = ok ? '' : 'Nothing to play.';
    if (!ok) stopAll();
  } catch (e) {
    $('#play-status').textContent = `Couldn't play the preview: ${e.message}`;
    stopAll();
  }
}
$('#play').addEventListener('click', () => play($('#play'), null));
$('#bar').addEventListener('click', (ev) => {
  if (!state.r) return;
  const box = $('#bar').getBoundingClientRect();
  const secs = state.r.length / 960 * 60 / state.r.tempo;
  state.playing = null;
  play($('#play'), null, Math.max(0, (ev.clientX - box.left) / box.width * secs));
});

// The preview's tracks; a drum kit's track carries the kit's GS program (0 Standard ... 48 Orchestra), so the
// EP_GM samples follow the kit picked in Advanced mode.
function previewTracks(r, muted) {
  const out = previewSong(r, muted);
  for (const t of out.tracks) {
    const p = r.parts.find((x) => x.ch === t.key);
    if (p?.drums) t.kit = p.key === '0' ? 0 : Number(p.key.slice(1)) - 1;
  }
  return out;
}

// With the pack chosen, each note plays its MaschineGM zone: the zone's sample at its root, looped as on the
// Maschine. Sounds missing from the user's pack fall back to EP_GM (pick returns undefined).
const packSamples = new Map();                                   // pack path -> Promise of a decoded sample
function packPreview(r) {
  if (!state.pack?.size) return {};
  const zonesOf = new Map(r.parts.map((p) => [p.ch, state.zones?.[p.key]]));
  return {
    pick: (t, note) => {
      const snd = zonesOf.get(t.key);
      if (!snd) return undefined;
      const z = snd.zones.find((zn) => note >= zn.lo && note <= zn.hi)
        ?? snd.zones.reduce((a, b) => (Math.abs(b.root - note) < Math.abs(a.root - note) ? b : a));
      const file = `${snd.name} Samples/${z.file}`;
      if (!state.pack.has(file)) return undefined;
      return { file, own: true, zone: z, pitched: t.kind !== 'drums' };
    },
    load: (x) => {
      if (!packSamples.has(x.file)) {
        packSamples.set(x.file, state.pack.get(x.file)().then(decodeSample).then((smp) => {
          const z = x.zone, loop = z.loop && z.loop[1] > z.loop[0];
          smp.regions = [{ 'sample.lokey': 0, 'sample.hikey': 127, 'sample.start': 0, 'sample.end': smp.buf.length,
            'sound.rootnote': z.root, 'sound.loopstart': loop ? z.loop[0] : -1, 'sound.loopend': loop ? z.loop[1] : -1 }];
          return smp;
        }));
      }
      return packSamples.get(x.file);
    },
  };
}
function previewSource() {
  const own = state.pack?.size;
  $('#preview-source').innerHTML = own
    ? 'The preview plays the MaschineGM pack you chose in step 2 (its own multisamples, rendered from GeneralUser GS), without the Maschine\'s own effects.'
    : 'The preview plays the same General MIDI sounds rendered from GeneralUser GS as the MaschineGM pack, through the lighter <a href="../../../teenage-engineering/ep/pack/">EP_GM</a> samples (one sample per instrument), without the Maschine\'s own effects. Choose the MaschineGM pack in step 2 to hear its own multisamples.';
}

// ---------- Step 2: the MaschineGM pack, for the previews and for putting the sounds into the zip ----------
// state.pack: Map of "Sounds/<file>" (path inside the Sounds folder) -> () => Promise<Uint8Array>
function packFrom(paths) {
  const m = new Map();
  for (const [path, get] of paths) {
    const k = path.replace(/\\/g, '/').match(/(?:^|\/)Sounds\/(.+)$/);
    if (k && !/(^|\/)\._/.test(k[1])) m.set(k[1], get);
  }
  return m;
}
$('#pack-zip').addEventListener('change', async (ev) => {
  const f = ev.target.files[0];
  if (!f) return;
  $('#pack-status').textContent = `Opening ${f.name}…`;
  try {
    const z = readZip(await f.arrayBuffer());
    state.pack = packFrom([...z].map(([p, get]) => [p, async () => new Uint8Array(await get())]));
    $('#with-sounds').checked = true;
  } catch (e) { state.pack = null; $('#pack-status').textContent = `Couldn't read ${f.name}: ${e.message}`; packChanged(); return; }
  packChanged();
});
$('#pack-folder').addEventListener('change', (ev) => {
  const files = [...ev.target.files];
  // a chosen "Sounds" folder lists paths as "Sounds/...": also accept the pack folder above it
  state.pack = packFrom(files.map((f) => [f.webkitRelativePath || f.name, async () => new Uint8Array(await f.arrayBuffer())]));
  if (state.pack.size) $('#with-sounds').checked = true;
  packChanged();
});
function packChanged() {
  stopAll();
  packSamples.clear();
  previewSource();
  packStatus();
  renderNeeded();
}
$('#with-sounds').addEventListener('change', () => renderNeeded());

// The pack files for the sounds the project uses: [[path inside Sounds, getter]], and what's missing.
function packFiles() {
  const want = soundsUsed(state.r);
  const files = [], missing = [];
  for (const n of want) {
    const mine = [...state.pack].filter(([p]) => p === `${n}.mxsnd` || p.startsWith(`${n} Samples/`));
    if (!mine.some(([p]) => p.endsWith('.mxsnd')) || mine.length < 2) missing.push(n);
    files.push(...mine);
  }
  return { files, missing };
}
function packStatus() {
  if (!state.pack) return;
  if (!state.pack.size) { $('#pack-status').textContent = 'No MaschineGM sounds found there: choose the pack zip, or the Sounds folder inside it.'; return; }
  const all = new Set([...state.pack.keys()].filter((p) => /^[^/]+\.mxsnd$/.test(p))).size;
  if (!state.r) { $('#pack-status').textContent = `Found the MaschineGM pack: ${all} sounds. The previews now play them.`; return; }
  const { files, missing } = packFiles();
  $('#pack-status').textContent = missing.length
    ? `Found the pack, but not: ${missing.join(', ')}.`
    : `Found the MaschineGM pack: ${all} sounds, including all ${soundsUsed(state.r).length} this song needs (${files.length} files). The previews play them.`;
}

// ---------- Step 4: build and download ----------
$('#build').addEventListener('click', async () => {
  if (!state.song) return;
  const name = ($('#name').value.trim() || 'MIDI2Maschine').replace(/[\\/:*?"<>|]/g, '_');
  const withSounds = $('#with-sounds').checked;
  if (withSounds && !state.pack?.size) { $('#build-status').innerHTML = 'Choose your MaschineGM pack zip in <a href="#step-pack">step 2</a> first, or untick "Put the sounds the song needs into the download" there if the pack is already on your Maschine.'; return; }
  $('#build-status').textContent = 'Building…';
  try {
    const { template, plan, zones, bars } = await planFor();
    const r = buildProject(template, plan, zones, state.song, { name, choices: state.choices, muted: state.muted, bars, cellMutes: state.cellMutes });
    const used = soundsUsed(r);
    const entries = [{ name: `Projects/${name}.mxprj`, data: r.bytes }];
    let missing = [];
    if (withSounds) {
      const p = packFiles();
      missing = p.missing;
      for (const [path, get] of p.files) entries.push({ name: `Sounds/${path}`, data: await get() });
    }
    const readme = [
      `${name}: made by MIDI2Maschine ${VERSION} (RosettaGM) from ${state.file}.`,
      '',
      'Copy the Projects folder into your Maschine user folder (on the Maschine+ SD card:',
      `Native Instruments/Maschine 3/).${withSounds ? ' Copy the Sounds folder there too.' : ''}`,
      'The project uses these MaschineGM sounds, which must be in that folder\'s Sounds folder',
      '(each .mxsnd file with its "... Samples" folder):',
      '',
      ...used.map((n) => `  ${n}${withSounds && !missing.includes(n) ? ' (in this zip)' : ''}`),
      '',
      'The MaschineGM pack: https://github.com/GuinanNo1/RosettaGM/releases/download/maschinegm-v0.2/MaschineGM-v0.2.zip',
      '',
      r.split
        ? `The song is cut into ${r.sections.length} patterns of ${r.per} bars: Pattern n of each group plays in Scene n. Play the scenes in order in Ideas view (or arrange them in Song view).`
        : 'Each group plays the whole song as its Pattern 1, in Scene 1.',
      '',
      'Groups:',
      ...r.parts.map((p) => `  ${'ABCDEFGH'[p.group]}: MIDI channel ${p.ch + 1} -> ${p.sound} (${state.muted.has(p.ch) ? 'muted, no notes' : `${p.notes.length} notes`})`),
      ...(state.cellMutes.size ? ['', `Muted on the page: ${[...state.cellMutes].map((k) => { const [si, g] = k.split('|').map(Number); const sec = r.sections[si]; return `${'ABCDEFGH'[g]} in bars ${sec.from}-${sec.from + sec.bars - 1}`; }).join(', ')}.`] : []),
      ...(r.warnings.length ? ['', 'Warnings:', ...r.warnings.map((w) => `  ${w}`)] : []),
      '',
      'MaschineGM samples are rendered from GeneralUser GS by S. Christian Collins.',
      'Not affiliated with Native Instruments.',
      '',
    ].join('\r\n');
    entries.push({ name: `${name} - read me.txt`, data: new TextEncoder().encode(readme) });
    $('#build-status').textContent = withSounds ? 'Zipping the project and its sounds…' : 'Zipping…';
    const blob = await writeZipDeflate(entries);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${name} (MIDI2Maschine).zip`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    $('#build-status').textContent = `Saved ${a.download}: ${r.bars} bars${r.split ? ` in ${r.sections.length} pattern${r.sections.length > 1 ? 's' : ''}` : ''}, ${r.parts.length} group(s)` +
      (withSounds ? `, ${used.length - missing.length} sound(s) included${missing.length ? ` (not found in your pack: ${missing.join(', ')})` : ''}.` : '.');
  } catch (e) {
    $('#build-status').textContent = `Couldn't build the project: ${e.message}`;
  }
});
