// SEQTRAK Probe page: connect over Web MIDI, READ what the SEQTRAK reports, show it, and save a log.
// Every outgoing message goes through isReadOnly() in stk-sysex.js; a message that could write is
// refused before it reaches the MIDI port.
import {
  VERSION, TRACKS, PART_TYPES, IDENTITY_REQUEST, paramRequest, dumpRequest, isReadOnly, parse, hex,
  int7, packedString, parseProjectList, parseStep, parseEvent, parseScene, noteName,
} from './stk-sysex.js?v=20261208a';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const yn = (v) => (v == null ? '—' : v ? 'yes' : 'no');

$('#version').textContent = `v${VERSION}`;

let access = null, link = null, presets = null, last = null;
fetch('../data/seqtrak-presets.json?v=20261208a').then((r) => r.json()).then((j) => { presets = j; }).catch(() => {});

const presetName = (msb, number) => {
  const p = presets?.[msb === 62 ? 'msb62' : 'msb63']?.[String(number)];
  return p ? `${p[1]} (${p[0]} · ${p[2]})` : null;
};

// ---------- The MIDI link ----------
class Link {
  constructor(input, output) {
    this.input = input; this.output = output;
    this.raw = []; this.waiters = []; this.t0 = performance.now();
    this.counts = { clock: 0, sensing: 0, sent: 0, received: 0, noReply: 0 };
    this.onEvent = null;
    input.onmidimessage = (e) => this.receive(e.data);
  }
  stamp() { return Math.round(performance.now() - this.t0); }
  send(msg) {
    if (!isReadOnly(msg)) throw new Error(`Refused to send a message that is not a read: ${hex(msg)}`);
    this.raw.push({ t: this.stamp(), dir: 'out', hex: hex(msg) });
    this.counts.sent++;
    this.output.send(msg);
  }
  receive(data) {
    if (data[0] === 0xF8) { this.counts.clock++; return; }
    if (data[0] === 0xFE) { this.counts.sensing++; return; }
    this.counts.received++;
    this.raw.push({ t: this.stamp(), dir: 'in', hex: hex(data) });
    const p = parse(data);
    const i = this.waiters.findIndex((w) => w.match(p));
    if (i >= 0) { const [w] = this.waiters.splice(i, 1); w.resolve(p); }
    else this.onEvent?.(p, data);
  }
  wait(match, ms) {
    return new Promise((resolve) => {
      const w = { match, resolve };
      this.waiters.push(w);
      setTimeout(() => { const i = this.waiters.indexOf(w); if (i >= 0) { this.waiters.splice(i, 1); resolve(null); } }, ms);
    });
  }
  // Send a request and wait for its reply; a request is sometimes dropped on the wire (about 1 in 10), so retry.
  async ask(msg, match, { timeout = 250, tries = 3 } = {}) {
    for (let k = 0; k < tries; k++) {
      const got = this.wait(match, timeout);
      this.send(msg);
      await sleep(2);                     // the official app paces at 2 ms a message
      const r = await got;
      if (r) return r;
    }
    this.counts.noReply++;
    return null;
  }
  async param(ah, am, al, opts) {
    const r = await this.ask(paramRequest(ah, am, al), (p) => p.kind === 'param' && p.ah === ah && p.am === am && p.al === al, opts);
    return r ? r.data : null;
  }
  close() { this.input.onmidimessage = null; }
}

// ---------- Step 1: connect ----------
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
  $('#connect-status').textContent = !ins.options.length
    ? 'No MIDI ports found. Connect the SEQTRAK by USB-C, switch it on, then press Look again.'
    : found ? 'SEQTRAK found. Check the two ports below, then press Read the SEQTRAK.'
      : 'No port called SEQTRAK yet. Pick its ports by hand if it shows under another name, or press Look again.';
  $('#ports').hidden = !ins.options.length;
  $('#run').disabled = !ins.options.length;
}

$('#enable').addEventListener('click', async () => {
  if (!navigator.requestMIDIAccess) {
    $('#connect-status').innerHTML = 'This browser has no Web MIDI. Please use <b>Chrome</b> or <b>Edge</b> on a Mac or PC (not Safari, and not on an iPhone or iPad).';
    $('#connect-status').classList.add('error');
    return;
  }
  try {
    access = await navigator.requestMIDIAccess({ sysex: true });
  } catch (e) {
    $('#connect-status').textContent = `MIDI access was refused (${e.message || e.name}). Allow MIDI and "control and reprogram MIDI devices" for this site in the browser, then reload.`;
    $('#connect-status').classList.add('error');
    return;
  }
  $('#connect-status').classList.remove('error');
  access.onstatechange = () => listPorts();
  listPorts();
  $('#enable').textContent = 'Look again';
});

// ---------- Step 2: read everything ----------
const progress = (txt, frac) => { $('#run-status').textContent = txt; $('#bar').style.width = `${Math.round((frac ?? 0) * 100)}%`; };

$('#run').addEventListener('click', async () => {
  const input = access.inputs.get(ins.value), output = access.outputs.get(outs.value);
  if (!input || !output) return;
  link?.close();
  link = new Link(input, output);
  $('#run').disabled = true; $('#listen').disabled = true;
  $('#step-results').hidden = true;
  $('#bar-wrap').hidden = false;
  try {
    last = await readAll(link, progress);
    last.ports = { input: input.name, output: output.name };
    render(last);
    progress(`Done: ${link.counts.sent} requests sent, ${link.counts.received} messages received${link.counts.noReply ? `, ${link.counts.noReply} requests got no reply` : ''}.`, 1);
    $('#step-results').hidden = false;
    $('#step-save').hidden = false;
  } catch (e) {
    progress(`Stopped: ${e.message}`, 0);
    $('#run-status').classList.add('error');
    console.error(e);
  } finally {
    $('#run').disabled = false; $('#listen').disabled = false;
  }
});

async function readAll(L, prog) {
  const R = { tool: 'SEQTRAK Probe', version: VERSION, date: new Date().toISOString(), userAgent: navigator.userAgent, device: {}, project: {}, tracks: [], scenes: [] };
  const D = R.device;

  prog('Asking the SEQTRAK who it is…', 0.01);
  const id = await L.ask(IDENTITY_REQUEST, (p) => p.kind === 'identity', { timeout: 500 });
  D.identity = id ? { seqtrak: id.seqtrak, version: id.version } : null;
  if (!id && !(await L.param(0x30, 0x40, 0x76, { timeout: 500 }))) {
    throw new Error('No reply from the SEQTRAK. Check the ports, that the SEQTRAK app is closed, and that USB MIDI is on in the SEQTRAK settings.');
  }

  prog('Reading the system state…', 0.03);
  const fw = await L.param(0x01, 0x00, 0x00);
  D.firmwareBytes = fw ? hex(fw) : null;
  D.compatibleVersion = (await L.param(0x01, 0x00, 0x04))?.[0] ?? null;
  D.battery = (await L.param(0x01, 0x10, 0x02))?.[0] ?? null;
  D.currentProject = (await L.param(0x01, 0x10, 0x15))?.[0] ?? null;
  const pn = await L.param(0x01, 0x10, 0x16);
  D.currentProjectName = pn ? packedString(pn) : null;
  D.generalMode = (await L.param(0x01, 0x10, 0x17))?.[0] ?? null;
  const seq = await L.param(0x01, 0x10, 0x20);
  D.playing = seq ? seq[0] === 1 : null;
  D.samplingStatus = (await L.param(0x01, 0x10, 0x22))?.[0] ?? null;
  const used = await L.param(0x01, 0x10, 0x11), total = await L.param(0x01, 0x10, 0x13);
  D.sampleMemory = used && total ? { used: int7(used), total: int7(total) } : null;

  prog('Reading the project list…', 0.06);
  const list = await L.ask(dumpRequest(0x0B, 0x00, 0x00), (p) => p.kind === 'bulk' && p.ah === 0x0B, { timeout: 1500 });
  R.projects = list ? parseProjectList(list.data) : null;
  R.projectListCheck = list ? { bytes: list.data.length, checksumOk: list.checksumOk, countOk: list.countOk } : null;

  prog('Reading the project settings…', 0.08);
  const P = R.project;
  const tempo = await L.param(0x30, 0x40, 0x76);
  P.tempo = tempo ? int7(tempo) : null;
  for (const [k, al] of [['patternSelectMode', 0x79], ['masterStep', 0x7A], ['swing', 0x7C], ['scale', 0x7E], ['key', 0x7F]]) {
    const v = await L.param(0x30, 0x40, al);
    P[k] = v ? (v.length > 1 ? int7(v) : v[0]) : null;
  }

  for (let p = 0; p < 11; p++) {
    prog(`Reading track ${p + 1} of 11 (${TRACKS[p]})…`, 0.1 + 0.08 * p);
    const T = { part: p, track: TRACKS[p], channel: p + 1 };
    T.type = (await L.param(0x01, 0x10 | p, 0x3C))?.[0] ?? null;
    const cs = await L.param(0x01, 0x10 | p, 0x33);
    T.soundNumber = cs ? int7(cs) : null;
    const nm = await L.param(0x01, 0x10 | p, 0x35);
    T.soundName = nm ? packedString(nm) : null;
    T.volume = (await L.param(0x30, 0x50 | p, 0x00))?.[0] ?? null;
    const mute = await L.param(0x30, 0x50 | p, 0x29);
    T.muted = mute ? mute[0] !== 0 : null;
    const sel = await L.param(0x30, 0x50 | p, 0x0F);
    T.pattern = sel ? sel[0] : null;
    T.steps = [];
    for (let n = 0; n < 6; n++) { const s = await L.param(0x30, 0x50 | p, 0x16 + 2 * n); T.steps.push(s ? int7(s) : null); }
    await readPattern(L, T);
    R.tracks.push(T);
  }

  prog('Reading the scenes…', 0.95);
  for (let s = 0; s < 16; s++) {
    const d = await L.param(0x71, 0x40, s, { timeout: 250, tries: 2 });
    R.scenes.push(d == null ? { scene: s, reply: false } : d.length ? { scene: s, ...parseScene(d), bytes: d.length } : { scene: s, exists: false });
  }
  R.counts = { ...L.counts };
  R.raw = L.raw;
  return R;
}

// Read the selected pattern of one track: step record on a Drum-type drum part, the piano roll elsewhere.
async function readPattern(L, T) {
  const p = T.part;
  const len = Math.min(128, Math.max(1, T.steps[T.pattern ?? 0] ?? 16));
  T.events = []; T.missing = 0;
  if (p <= 6 && T.type === 1) {
    T.readWith = 'step record (70)';
    for (let s = 0; s < len; s++) {
      const d = await L.param(0x70, 0x40 | p, s);
      if (d == null) { T.missing++; continue; }
      const st = parseStep(d);
      if (st) T.events.push({ step: s, ...st });
    }
    return;
  }
  const [ah, n] = p <= 6 ? [0x25, p] : [0x75, p - 7];
  T.readWith = p <= 6 ? 'drum piano roll (25)' : 'synth piano roll (75)';
  let empties = 0;
  for (let idx = 0; idx < 512 && empties < 8; idx++) {
    const d = await L.param(ah, (n << 4) | (idx >> 7), idx & 0x7F);
    if (d == null) { T.missing++; empties++; continue; }
    const ev = parseEvent(d);
    if (!ev) { empties++; continue; }
    empties = 0;
    T.events.push({ index: idx, ...ev });
  }
}

// ---------- Show it ----------
function soundLabel(T) {
  if (T.soundNumber == null) return esc(T.soundName || '—');
  const cat = T.part === 10 ? null : presetName(63, T.soundNumber + 1);
  const name = T.soundName ? `<b>${esc(T.soundName)}</b>` : '';
  if (cat) return `${name || esc(cat)} <span class="hint inline">preset ${T.soundNumber + 1}${name ? ` · ${esc(cat)}` : ''}</span>`;
  return `${name || '—'} <span class="hint inline">sound ${T.soundNumber}${T.soundNumber >= 4096 ? ' (user sound)' : ''}</span>`;
}

function eventsText(T) {
  if (!T.events.length) return '<span class="hint inline">empty</span>';
  const items = T.events.slice(0, 64).map((e) => (e.step != null
    ? `${e.step + 1}:${noteName(e.note)}·${e.velocity}`
    : `${(e.time / 120 + 1).toFixed(e.time % 120 ? 2 : 0)}:${e.type === 0 ? noteName(e.note) : `type ${e.type}`}·${e.velocity}`));
  return `<span class="stk-events">${items.join(' ')}${T.events.length > 64 ? ' …' : ''}</span>`;
}

function render(R) {
  const D = R.device, P = R.project;
  const cur = D.currentProject;
  $('#device').innerHTML = `<dl class="stk-dl">
    <dt>Identity</dt><dd>${D.identity ? `${D.identity.seqtrak ? 'SEQTRAK' : 'not a SEQTRAK?'}, OS ${D.identity.version?.toFixed(2)}` : 'no reply'}</dd>
    <dt>Firmware bytes</dt><dd><code>${esc(D.firmwareBytes ?? '—')}</code></dd>
    <dt>Battery</dt><dd>${D.battery == null ? '—' : `${D.battery}%`}</dd>
    <dt>Current project</dt><dd>${cur == null ? '—' : `slot ${cur + 1}`}${D.currentProjectName ? ` · ${esc(D.currentProjectName)}` : ''}</dd>
    <dt>Playing</dt><dd>${yn(D.playing)}</dd>
    <dt>Sample memory</dt><dd>${D.sampleMemory ? `${D.sampleMemory.used} of ${D.sampleMemory.total} (units unconfirmed, probably MB)` : '—'}</dd>
    <dt>Tempo</dt><dd>${P.tempo ?? '—'} BPM</dd>
    <dt>Pattern select mode</dt><dd>${P.patternSelectMode ?? '—'} ${P.patternSelectMode === 0 ? '(only patterns 1-3 reachable over MIDI)' : ''}</dd>
  </dl>`;

  $('#projects').innerHTML = R.projects
    ? `<thead><tr><th class="c-num">Slot</th><th>Name</th><th class="c-num">Tempo</th></tr></thead><tbody>${R.projects.map((s) => `<tr${s.slot === cur ? ' class="stk-cur"' : ''}><td class="c-num">${s.slot + 1}</td><td>${esc(s.name || '(no name)')}${s.slot === cur ? ' <span class="status-tag ready">current</span>' : ''}</td><td class="c-num">${s.tempo}</td></tr>`).join('')}</tbody>`
    : '<tbody><tr><td>The project list did not arrive.</td></tr></tbody>';

  $('#tracks tbody').innerHTML = R.tracks.map((T) => `<tr>
    <td>${esc(T.track)}</td><td class="c-num">${T.channel}</td>
    <td>${esc(PART_TYPES[T.type] ?? (T.type == null ? '—' : `type ${T.type}`))}</td>
    <td>${soundLabel(T)}</td>
    <td class="c-num">${T.volume ?? '—'}${T.muted ? ' <span class="status-tag alpha">muted</span>' : ''}</td>
    <td class="c-num">${T.pattern == null ? '—' : T.pattern + 1}</td>
    <td class="stk-steps">${T.steps.map((s, i) => `<span${i === T.pattern ? ' class="sel"' : ''}>${s ?? '?'}</span>`).join('')}</td>
    <td class="c-num">${T.events.length}${T.missing ? `<span class="hint inline" title="Requests with no reply"> (${T.missing}?)</span>` : ''}</td>
  </tr><tr class="stk-sub"><td colspan="8"><span class="hint inline">Pattern ${(T.pattern ?? 0) + 1}, read with ${esc(T.readWith)}:</span> ${eventsText(T)}</td></tr>`).join('');

  const scenes = R.scenes.filter((s) => s.patterns);
  $('#scenes').innerHTML = scenes.length
    ? `<thead><tr><th class="c-num">Scene</th><th class="c-num">Length</th>${TRACKS.map((t) => `<th class="c-num" title="${t}">${t.replace('SYNTH ', 'S').replace('PERC ', 'P').replace('HAT ', 'H').slice(0, 3)}</th>`).join('')}</tr></thead>
       <tbody>${scenes.map((s) => `<tr><td class="c-num">${s.scene + 1}</td><td class="c-num">${s.length}</td>${s.patterns.map((v, i) => `<td class="c-num${s.mutes[i] ? ' stk-muted' : ''}">${v + 1}</td>`).join('')}</tr>`).join('')}</tbody>`
    : '<tbody><tr><td>No scenes in this project (or no reply).</td></tr></tbody>';
}

// ---------- Step 3: listen, save ----------
$('#listen').addEventListener('click', async () => {
  if (!link) {
    const input = access?.inputs.get(ins.value), output = access?.outputs.get(outs.value);
    if (!input || !output) return;
    link = new Link(input, output);
  }
  const box = $('#heard');
  const on = $('#listen').dataset.on !== '1';
  $('#listen').dataset.on = on ? '1' : '0';
  $('#listen').textContent = on ? 'Stop listening' : 'Listen to the SEQTRAK';
  const bank = {};
  link.onEvent = on ? (p) => {
    let line = null;
    if (p.kind === 'cc' && (p.cc === 0 || p.cc === 32)) { (bank[p.ch] ??= {})[p.cc] = p.value; return; }
    if (p.kind === 'pc') {
      const b = bank[p.ch] ?? {};
      const number = (b[32] ?? 0) * 128 + p.program + 1;
      line = `${TRACKS[p.ch - 1] ?? `channel ${p.ch}`}: bank ${b[0] ?? '?'}/${b[32] ?? '?'} program ${p.program} → ${presetName(b[0], number) ?? 'unknown'}`;
    } else if (p.kind === 'noteon') line = `${TRACKS[p.ch - 1] ?? `channel ${p.ch}`}: note ${noteName(p.note)} velocity ${p.velocity}`;
    else if (p.kind === 'cc') line = `${TRACKS[p.ch - 1] ?? `channel ${p.ch}`}: CC ${p.cc} = ${p.value}`;
    else if (p.kind === 'param') line = `SysEx ${hex([p.ah, p.am, p.al])} = ${hex(p.data)}`;
    if (!line) return;
    const li = document.createElement('li');
    li.textContent = line;
    box.prepend(li);
    while (box.children.length > 40) box.lastChild.remove();
  } : null;
});

function saveLog() {
  const R = last ?? { tool: 'SEQTRAK Probe', version: VERSION, date: new Date().toISOString(), userAgent: navigator.userAgent };
  if (link) { R.raw = link.raw; R.counts = { ...link.counts }; }
  const blob = new Blob([JSON.stringify(R, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
  a.href = URL.createObjectURL(blob);
  a.download = `seqtrak-probe-${stamp}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  $('#save-status').textContent = `Saved ${a.download}. Send this file back by email or chat.`;
}
$('#save').addEventListener('click', saveLog);
