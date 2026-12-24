// Maschine2MIDI page: a Maschine 2 project (.mxprj) -> a Standard MIDI File, in the browser.
// Reading is native-instruments/maschine/js/mxprj.js; the conversion is native-instruments/maschine/js/maschine2midi.js (both also
// used by the Node tests in native-instruments/maschine/tests/).
import { readMxprj } from '../mxprj.js?v=20261207s';
import { projectToMidi, planSounds, patternsOutsideScenes, GM_DRUMS, VERSION } from '../maschine2midi.js?v=20261224ls';
import { GM_NAMES } from '../../../../novation/circuit/js/midifile.js';
import { SongPreview, gmFileForChoice, sample as gmSample } from './preview.js?v=20261207s';
import { readZip } from '../../../../novation/circuit/js/vendor/zip.js';
import { audio, decodeSample, preview as playPhrase, stopPreview } from '../../../../teenage-engineering/ep/js/e2m/player.js?v=20261207m';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const state = { proj: null, name: '', map: {}, plan: [], mutes: new Set(), off: new Set(), result: null, files: new Map() };
const decoded = new Map();          // file name -> Promise of a decoded sample
const player = new SongPreview();
const showSteps = (on) => document.querySelectorAll('.after-load').forEach((e) => { e.hidden = !on; });

$('#version').textContent = `v${VERSION}`;

// ---------- Step 1: the project ----------
const drop = $('#drop');
['dragover', 'dragenter'].forEach((e) => drop.addEventListener(e, (ev) => { ev.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((e) => drop.addEventListener(e, () => drop.classList.remove('over')));
drop.addEventListener('drop', async (ev) => {
  ev.preventDefault();
  // A dropped folder (the one "Save Project with Samples" makes): read everything in it.
  const entries = [...ev.dataTransfer.items ?? []].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  if (entries.some((e) => e.isDirectory)) loadMany(await filesIn(entries));
  else loadMany([...ev.dataTransfer.files]);
});
$('#file').addEventListener('change', (ev) => loadMany([...ev.target.files]));
$('#folder').addEventListener('change', (ev) => loadMany([...ev.target.files]));

// Every file under some dropped folder entries.
async function filesIn(entries) {
  const out = [];
  const walk = async (e) => {
    if (e.isFile) { out.push(await new Promise((ok, no) => e.file(ok, no))); return; }
    const reader = e.createReader();
    for (;;) {
      const batch = await new Promise((ok, no) => reader.readEntries(ok, no));
      if (!batch.length) break;
      for (const c of batch) await walk(c);
    }
  };
  for (const e of entries) await walk(e);
  return out;
}

// Files (and zips) in: the first .mxprj is the project, WAV and AIFF files are its samples.
const isSample = (n) => /\.(wav|aiff?)$/i.test(n) && !/(^|\/)\._/.test(n);
async function loadMany(files) {
  if (!files.length) return;
  const samples = [];
  let project = null;
  for (const f of files) {
    if (/\.zip$/i.test(f.name)) {
      $('#load-status').textContent = `Opening ${f.name}…`;
      try {
        const z = readZip(await f.arrayBuffer());
        for (const [path, get] of z) {
          const name = path.split('/').pop();
          if (!project && /\.mxprj$/i.test(name) && !/(^|\/)\._/.test(path)) project = { name, arrayBuffer: get };
          else if (isSample(path)) samples.push({ name, arrayBuffer: get });
        }
      } catch (e) { $('#load-status').textContent = `${f.name}: ${e.message}`; return; }
    } else if (!project && /\.m?x?prj$/i.test(f.name) && !f.name.startsWith('._')) project = f;
    else if (isSample(f.name)) samples.push(f);
  }
  if (!project) { $('#load-status').textContent = samples.length ? 'No Maschine project (.mxprj) found there, only samples.' : 'No Maschine project (.mxprj) found.'; return; }
  await loadFile(project);
  if (state.proj && samples.length) addSamples(samples);
}

const usedScenes = (proj) => (proj.scenes ?? []).filter((s) => s.clips.some((c) => proj.groups[c.group]?.patterns[c.pattern]?.notes.length));

// The version chunk keeps the Maschine version a project (or the expansion it came from) was made
// with; archive version 20 shows a save by Maschine 3 (desktop, or a Maschine+ on OS 2 and later).
function savedWith(proj) {
  const v = proj.maschineVersion || 'unknown version';
  if (proj.archiveVersion >= 20 && !/^3\./.test(v)) return `Maschine 3 (the project was made with Maschine ${v})`;
  return `Maschine ${v}`;
}

async function loadFile(file) {
  $('#load-status').textContent = `Reading ${file.name}…`;
  $('#source').innerHTML = '';
  try {
    if (/\.mprj$/i.test(file.name)) throw new Error('This is a Maschine 1 project (.mprj). Maschine2MIDI reads Maschine 2 projects (.mxprj): open it in Maschine 2 and save it again.');
    const proj = readMxprj(await file.arrayBuffer());
    state.proj = proj;
    state.name = file.name.replace(/\.mxprj$/i, '');
    state.map = {};
    state.mutes.clear(); state.off.clear();
    state.files.clear(); decoded.clear();
    $('#samples-status').textContent = 'A Maschine project names its samples but doesn\'t hold them. To hear the Maschine sounds, load the project with its samples (step 1), or choose its samples folder here (or the library folder they come from); files are matched by name. Nothing is uploaded.';
    stopSong();
    const patterns = proj.groups.reduce((n, g) => n + g.patterns.filter((p) => p.notes.length).length, 0);
    const notes = proj.groups.reduce((n, g) => n + g.patterns.reduce((m, p) => m + p.notes.length, 0), 0);
    const scenes = usedScenes(proj);
    const rows = [
      ['Saved with', esc(savedWith(proj))],
      ['Project', esc(proj.name || state.name)],
      ['Tempo', proj.tempo ? `${Math.round(proj.tempo * 100) / 100} BPM` : 'not found (120 BPM used)'],
      ['Groups', proj.groups.map((g) => esc(g.name ? `${g.label} ${g.name}` : g.label)).join(', ') || 'none'],
      ['Patterns with notes', `${patterns} (${notes} notes)`],
      ['Scenes that play', scenes.length ? scenes.map((s) => esc(s.name)).join(', ') : 'none'],
    ];
    $('#source').innerHTML = `<dl class="r2e-summary">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
    if (!notes) {
      $('#load-status').textContent = `${file.name} read, but its patterns have no notes, so there's nothing to put in a MIDI file.`;
      showSteps(false);
      return;
    }
    // Song shape: scenes when the project uses two or more and they cover its patterns; else every pattern.
    const left = patternsOutsideScenes(proj).length;
    $('#layout').value = scenes.length >= 2 || (scenes.length === 1 && !left) ? 'scenes' : 'patterns';
    $('#layout-hint').textContent = scenes.length
      ? `This project has ${scenes.length} scene${scenes.length > 1 ? 's' : ''} that play${scenes.length > 1 ? '' : 's'} something${left ? `, and ${left} pattern${left > 1 ? 's' : ''} with notes in no scene` : ''}.`
      : 'This project has no scenes that play anything, so every pattern plays, pattern row by pattern row.';
    $('#load-status').textContent = '';
    $('#drop').dispatchEvent(new CustomEvent('loaded', { detail: file.name }));   // js/loadstep.js
    showSteps(true);
    showPlan();
    preview();
  } catch (e) {
    console.error(e);
    $('#load-status').textContent = e.message;
    showSteps(false);
  }
}

// ---------- Step 2: convert ----------
const isMuted = (si, key) => state.off.has(key) || state.mutes.has(`${si}|${key}`);
const opts = () => ({ layout: $('#layout').value, name: state.proj.name || state.name, map: state.map, muted: isMuted });
// A new song shape gives new sections, so the section mutes start again.
$('#layout').addEventListener('change', () => { state.mutes.clear(); stopSong(); preview(); });

// ---------- Sound by sound ----------
const progName = (n) => `${String(n).padStart(3, '0')} ${GM_NAMES[n - 1]}`;
// The sound's current choice: the page's, else the plan's.
const current = (x) => state.map[x.key] ?? (x.kind === 'drum' ? { drum: x.drum } : x.kind === 'kit' ? { kit: true } : { program: x.program });
const kindOf = (c) => (c.kit ? 'kit' : c.drum != null ? 'drum' : 'melodic');
function soundOptions(x, c) {
  if (c.kit) return '<option value="">Keeps its own notes</option>';
  if (c.drum != null) return Object.entries(GM_DRUMS).map(([n, name]) => `<option value="d${n}"${Number(n) === c.drum ? ' selected' : ''}>${n} ${esc(name)}</option>`).join('');
  return `<option value="p"${!c.program ? ' selected' : ''}>No program change</option>`
    + GM_NAMES.map((_, k) => `<option value="p${k + 1}"${k + 1 === c.program ? ' selected' : ''}>${esc(progName(k + 1))}</option>`).join('');
}
function how(x) {
  if (state.map[x.key]) return ['your pick', true];
  if (x.kind === 'kit') return ['Battery kit', false];
  if (x.kind === 'drum') return [x.guessed ? 'guessed from the name' : 'free drum note', false];
  if (x.program) return ['guessed from the name', false];
  return [/\[\d+\]/.test(x.name) ? 'loop: no program' : 'no guess', false];
}
function showPlan() {
  state.plan = planSounds(state.proj);
  $('#soundmap tbody').innerHTML = state.plan.map((x) => {
    const c = current(x);
    const k = kindOf(c);
    const [h, changed] = how(x);
    const detail = [x.plugin, ...(x.samples ?? []).slice(0, 2).map((p) => p.split(/[/\\]/).pop())].filter(Boolean).join(' · ');
    const file = sampleFile(x);
    const mTitle = !x.samples?.length ? (x.plugin ? 'A plug-in sound: there is no sample to play' : 'This sound has no sample') : file ? "Play this sound's Maschine sample" : 'Add the project\'s samples (above) to hear this sound';
    return `<tr data-key="${x.key}"><td>${esc(x.group)}</td>
      <td><div class="pick"><button class="btn play" data-play="mx" type="button" ${file ? '' : 'disabled '}title="${esc(mTitle)}" aria-label="Play ${esc(x.name)} with its Maschine sample">▶</button><span>${esc(x.name)}${detail ? `<br><span class="smp">${esc(detail)}</span>` : ''}</span></div></td>
      <td><select class="kind" aria-label="How ${esc(x.name)} plays">
        <option value="drum"${k === 'drum' ? ' selected' : ''}>Drum (channel 10)</option>
        <option value="melodic"${k === 'melodic' ? ' selected' : ''}>Instrument (own track)</option>
        ${x.kind === 'kit' ? `<option value="kit"${k === 'kit' ? ' selected' : ''}>Drum kit (its own notes)</option>` : ''}
      </select></td>
      <td><div class="pick"><select class="sound" aria-label="General MIDI sound for ${esc(x.name)}"${c.kit ? ' disabled' : ''}>${soundOptions(x, c)}</select><button class="btn play" data-play="gm" type="button" ${c.kit ? 'disabled title="A kit keeps its own notes: hear it in the song preview below"' : 'title="Play one note of the chosen General MIDI sound"'} aria-label="Play ${esc(x.name)} with the chosen General MIDI sound">▶</button></div></td>
      <td class="how${changed ? ' changed' : ''}">${h}</td></tr>`;
  }).join('');
}
const planOf = (key) => state.plan.find((x) => x.key === key);
$('#soundmap').addEventListener('change', (ev) => {
  stopPreview();
  const tr = ev.target.closest('tr');
  if (!tr) return;
  const x = planOf(tr.dataset.key);
  if (ev.target.classList.contains('kind')) {
    const k = ev.target.value;
    if (k === 'kit') state.map[x.key] = { kit: true };
    else if (k === 'drum') state.map[x.key] = { drum: x.drum ?? 38 };
    else state.map[x.key] = { program: x.program ?? null };
  } else {
    const v = ev.target.value;
    state.map[x.key] = v.startsWith('d') ? { drum: Number(v.slice(1)) } : { program: v.length > 1 ? Number(v.slice(1)) : null };
  }
  // A pick that matches the plan isn't a change.
  const m = state.map[x.key];
  const same = (m.kit && x.kind === 'kit') || (m.drum != null && m.drum === x.drum && x.kind === 'drum')
    || ('program' in m && x.kind === 'melodic' && (m.program ?? null) === (x.program ?? null));
  if (same) delete state.map[x.key];
  stopSong();
  showPlan();
  preview();
});
$('#reset-map').addEventListener('click', () => { stopSong(); state.map = {}; showPlan(); preview(); });

// ---------- Sound previews: the Maschine sample, and the chosen GM sound ----------
// The project names its samples (library-relative or absolute paths); the user adds the files and
// we match them by file name. A sound with several zones plays its first sample (a guess at the
// zone layout would do no better until zones are read).
const baseName = (p) => p.split(/[/\\]/).pop().toLowerCase();
const sampleFile = (x) => (x.samples ?? []).map((p) => state.files.get(baseName(p))).find(Boolean) ?? null;
$('#samples').addEventListener('change', (ev) => addSamples([...ev.target.files].filter((f) => isSample(f.name))));
function addSamples(files) {
  for (const f of files) state.files.set(f.name.toLowerCase(), f);
  const wanted = state.plan.filter((x) => x.samples?.length);
  const found = wanted.filter((x) => sampleFile(x)).length;
  $('#samples-status').textContent = `${found} of ${wanted.length} sounds with samples can be heard (${state.files.size} sample files added).`;
  showPlan();
}

// The sound's part: its notes in the first four bars of the song it plays in, as played in Maschine.
function soundPhrase(x, bars = 4) {
  const r = state.result;
  if (!r) return [];
  const bar = r.ppq * 4;
  const sec = 60 / tempo() / r.ppq;
  const ev = [];
  let start = null;
  r.order.forEach((scene, si) => {
    const sc = r.sections[si];
    if (start != null && sc.tick >= start + bars * bar) return;
    for (const c of scene.clips) {
      if (c.group !== x.g) continue;
      const pat = state.proj.groups[c.group]?.patterns[c.pattern];
      if (!pat) continue;
      const plen = pat.length || sc.len;
      for (let rep = 0; rep < sc.len; rep += plen) for (const e of pat.notes) {
        if (e.slot !== x.slot || e.pos >= plen || rep + e.pos >= sc.len) continue;
        const t = sc.tick + rep + e.pos;
        if (start == null) start = Math.floor(t / bar) * bar;
        if (t < start + bars * bar) ev.push({ t, dur: e.len, note: e.note, vel: e.vel });
      }
    }
  });
  return ev.sort((a, b) => a.t - b.t).map((e) => ({ time: (e.t - start) * sec, dur: Math.max(1, e.dur) * sec, note: e.note, vel: e.vel }));
}
// One note per press (Ian, 7 Dec): ▶ by the sound plays its sample as it is; ▶ by the GM pick plays
// that sound on the sound's first note in the song (C3 if it plays none), for a second and a half.
function soundNote(x) {
  const first = soundPhrase(x, 64)[0];
  return { time: 0, dur: 1.5, note: first?.note ?? 60, vel: 110 };
}
$('#soundmap').addEventListener('click', async (ev) => {
  const btn = ev.target.closest('.play');
  if (!btn || btn.disabled) return;
  audio();                                       // start audio inside the click (Safari needs that)
  const x = planOf(btn.closest('tr').dataset.key);
  const n = soundNote(x);
  stopSong();
  $('#play-status').textContent = '';
  try {
    if (btn.dataset.play === 'mx') {
      const f = sampleFile(x);
      if (!f) return;
      if (!decoded.has(f.name)) decoded.set(f.name, Promise.resolve(f.arrayBuffer()).then((b) => decodeSample(new Uint8Array(b))));
      // The sample as it is, at its own pitch (as Maschine plays it on C3).
      await playPhrase(btn, () => decoded.get(f.name).catch((e) => { decoded.delete(f.name); throw new Error(`${f.name} could not be decoded (${e.message || e})`); }),
        [{ ...n, note: 60 }], { pitched: false });
    } else {
      const c = current(x);
      const file = await gmFileForChoice(c);
      if (!file) return;
      await playPhrase(btn, () => gmSample(file), [c.drum != null ? { ...n, note: c.drum } : n], { pitched: c.drum == null, root: 60 });
    }
  } catch (e) {
    console.error(e);
    $('#play-status').textContent = `Can't play ${x.name}: ${e.message || e}`;
  }
});

// The converter takes { drum } or { program }; a kit pick means "back to the plan's kit".
const mapForConverter = () => Object.fromEntries(Object.entries(state.map).filter(([, m]) => !m.kit));

function preview() {
  if (!state.proj) return;
  let r;
  try {
    r = projectToMidi(state.proj, { ...opts(), map: mapForConverter() });
  } catch (e) {
    console.error(e);
    $('#build-status').textContent = e.message;
    return;
  }
  state.result = r;
  const playingTracks = r.allTracks.filter((t) => !state.off.has(t.key)).length;
  $('#summary').innerHTML = `<dl class="r2e-summary">
    <dt>Song</dt><dd>${r.order.length} section${r.order.length === 1 ? '' : 's'}: ${r.order.map((s) => esc(s.name)).join(', ')}</dd>
    <dt>Length</dt><dd>${Math.round(r.beats / 4)} bars, ${mmss(r.beats * 60 / tempo())}</dd>
    <dt>Tracks playing</dt><dd>${playingTracks} of ${r.allTracks.length} (${r.tracks.reduce((n, t) => n + t.events.length, 0)} notes)</dd></dl>`;
  drawGrid(r);
  $('#tracks').hidden = !r.tracks.length;
  $('#tracks tbody').innerHTML = r.tracks.map((t) => {
    const inst = t.kind === 'drums' ? 'Drums' : t.gmProgram ? esc(progName(t.gmProgram)) : 'No program change';
    const sounds = t.kind === 'drums'
      ? t.sounds.map((s) => `${esc(s.name)} → ${s.drum == null ? 'own notes' : `${s.drum} ${esc(GM_DRUMS[s.drum] ?? '')}`}`).join('<br>')
      : t.sounds.map((s) => esc(s.name)).join(', ');
    return `<tr><td>${esc(t.name)}</td><td class="c-num">${t.ch}</td><td>${inst}</td><td>${sounds}</td><td class="c-num">${t.events.length}</td></tr>`;
  }).join('');
  $('#warnings').innerHTML = [...state.proj.warnings ?? [], ...r.warnings].map((w) => `<li>${esc(w)}</li>`).join('');
  $('#build-status').textContent = '';
}

// ---------- Step 3: the song grid and the preview ----------
const tempo = () => state.proj?.tempo || 120;
const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const GROUP = (g) => 'ABCDEFGH'[g % 8];
let nowCol = -1;
function drawGrid(r) {
  const grid = $('#grid');
  const bar = (tick) => Math.round(tick / (r.ppq * 4)) + 1;
  let html = '<div class="labels"><div class="row-label head">Section</div><div class="row-label head">Bar</div>';
  for (const t of r.allTracks) {
    const off = state.off.has(t.key);
    const solo = player.song?.solo === t.key;
    html += `<div class="row-label"><button type="button" class="dot${off ? ' off' : ''}" style="--c:var(--mg${GROUP(t.g)})" aria-pressed="${!off}" data-off="${esc(t.key)}" title="${off ? 'Unmute' : 'Mute'} ${esc(t.name)} everywhere (preview and MIDI file)"></button><span class="gtag">${state.proj.groups[t.g]?.label ?? ''}</span><span class="nm" title="${esc(t.name)}">${esc(t.name)}</span><button type="button" class="solo${solo ? ' on' : ''}" data-solo="${esc(t.key)}" aria-pressed="${solo}" title="Play this track on its own">S</button></div>`;
  }
  html += '</div>';
  r.sections.forEach((sc, si) => {
    html += `<div class="col${si ? ' sec-start' : ''}" data-col="${si}"><div class="hd go" data-from="${si}" title="${esc(sc.name)}: play from here">${si + 1}</div><div class="hd">${bar(sc.tick)}</div>`;
    for (const t of r.allTracks) {
      const c = sc.cells[t.key];
      if (!c) { html += `<span class="cell empty" title="${esc(t.name)} doesn't play in ${esc(sc.name)}"></span>`; continue; }
      const muted = isMuted(si, t.key);
      html += `<button type="button" class="cell${muted ? ' muted' : ''}" data-cell="${si}|${esc(t.key)}" style="background:${muted ? '' : `var(--mg${GROUP(t.g)})`}" title="${esc(t.name)} in ${esc(sc.name)}: ${esc(c.name)}${muted ? ' (muted: click to unmute)' : ' (click to mute here)'}">${muted ? '' : c.pattern + 1}</button>`;
    }
    html += '</div>';
  });
  grid.innerHTML = html;
  nowCol = -1;
}
$('#grid').addEventListener('click', (ev) => {
  const d = ev.target.closest('[data-off]');
  const c = ev.target.closest('[data-cell]');
  const solo = ev.target.closest('[data-solo]');
  const from = ev.target.closest('[data-from]');
  if (solo) {
    const key = solo.dataset.solo;
    if (player.song?.solo === key) stopSong(); else startSong({ solo: key });
    return;
  }
  if (from) { startSong({ from: state.result.sections[Number(from.dataset.from)].tick }); return; }
  if (d) {
    const key = d.dataset.off;
    if (state.off.has(key)) state.off.delete(key); else state.off.add(key);
  } else if (c) {
    const key = c.dataset.cell;
    if (state.off.has(key.slice(key.indexOf('|') + 1))) return;
    if (state.mutes.has(key)) state.mutes.delete(key); else state.mutes.add(key);
  } else return;
  stopSong();
  preview();
});

async function startSong({ from = 0, solo = null } = {}) {
  stopSong();
  const r = state.result;
  if (!r) return;
  const secs = (tick) => (tick / r.ppq) * 60 / tempo();
  $('#play').textContent = 'Loading samples…';
  try {
    const ok = await player.start(r, {
      tempo: tempo(), from: secs(from), solo,
      onPosition: (pos) => { $('#time').textContent = mmss(pos); markNow(r.sections.findIndex((sc) => pos >= secs(sc.tick) && pos < secs(sc.tick + sc.len))); },
      onEnd: () => stopSong(),
    });
    if (!ok) { $('#play').textContent = 'Play preview'; return; }
  } catch (e) {
    console.error(e);
    $('#play').textContent = 'Play preview';
    $('#build-status').textContent = `Can't play the preview: ${e.message}`;
    return;
  }
  $('#play').textContent = 'Stop';
  $('#play').classList.add('on');
  if (solo != null) document.querySelector(`[data-solo="${CSS.escape(solo)}"]`)?.classList.add('on');
}
function markNow(i) {
  if (i === nowCol) return;
  nowCol = i;
  document.querySelectorAll('#grid .col').forEach((c) => c.classList.toggle('now', Number(c.dataset.col) === i));
}
function stopSong() {
  player.stop();
  stopPreview();
  $('#play').textContent = 'Play preview';
  $('#play').classList.remove('on');
  document.querySelectorAll('#grid .solo.on').forEach((b) => b.classList.remove('on'));
  markNow(-1);
}
$('#play').addEventListener('click', () => { if (player.playing) stopSong(); else startSong(); });

// ---------- Step 4: save ----------
$('#build').addEventListener('click', () => {
  if (!state.proj) return;
  try {
    const r = projectToMidi(state.proj, { ...opts(), map: mapForConverter() });
    const blob = new Blob([r.smf], { type: 'audio/midi' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${state.name}.mid`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    $('#build-status').textContent = `Saved ${a.download}.`;
  } catch (e) {
    console.error(e);
    $('#build-status').textContent = e.message;
  }
});
