// AiraDECK: plays a MIDI2Aira song on every connected AIRA Compact at once. The page is the clock: deck-player.js sends clock,
// Start, Stop and the pattern changes; deck-song.js reads the song's patterns and their lengths from MIDI2Aira's zips.
import { DeckPlayer, MACHINES, machineOf, LEADS, PPQN } from './deck-player.js?v=20261227a';
import { readSong, joinSongs, sections, slotName, SLOTS } from './deck-song.js?v=20261227a';

const VERSION = '0.1';
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
$('#version').textContent = `v${VERSION}`;
const KEY = 'rosettagm-airadeck';
const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? {}; } catch { return {}; } })();

// machines: [{ type, port (name), ch, on, cable }]; cable = added by hand, on MIDI cables through an interface.
const state = {
  song: null, access: null, error: '',
  machines: (Array.isArray(saved.machines) ? saved.machines : []).filter((m) => m && MACHINES.some((x) => x.id === m.type))
    .map((m) => ({ type: m.type, port: String(m.port ?? ''), ch: clamp(m.ch | 0 || 16, 1, 16), on: m.on !== false, cable: !!m.cable, heard: null })),
};
const nameOf = (m) => MACHINES.find((x) => x.id === m.type).name;
const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ machines: state.machines.map(({ type, port, ch, on, cable }) => ({ type, port, ch, on, cable })), lead: $('#lead').value, end: $('#end').value })); } catch { /* private mode */ } };

// ---------- the test log ----------
const log = [];
const note = (text, at = performance.now()) => { log.push({ at, text }); if (log.length > 600) log.splice(0, 100); };
const logText = () => {
  const l = [...log].sort((a, b) => a.at - b.at), t0 = l[0]?.at ?? 0;
  return [`AiraDECK ${VERSION}, ${player.bpm} BPM, next pattern asked for: ${$('#lead').selectedOptions[0].textContent}`, ...l.map((x) => `${((x.at - t0) / 1000).toFixed(3).padStart(9)}  ${x.text}`)].join('\n');
};

// ---------- playing ----------
const events = [];         // what the player has sent ahead, shown when it is heard
let shown = null;          // { index, at, clocks, bpm } of the pattern being heard
const player = new DeckPlayer({
  now: () => performance.now(),
  send: (port, bytes, at) => { try { port.send(bytes, Math.max(at, performance.now())); } catch { /* unplugged */ } },
  onEvent: (e) => {
    events.push(e);
    if (e.type === 'ask') note(`AiraDECK asks for ${slotName(e.slot)}`, e.at);
    if (e.type === 'section') note(`${slotName(e.slot)} starts`, e.at);
    if (e.type === 'start') note('Start', e.at);
    if (e.type === 'stop' || e.type === 'end') note(e.type === 'end' ? 'End of the song: Stop' : 'Stop', e.at);
    if (e.type !== 'section' && e.type !== 'ask') renderTransport();
  },
});
// A worker's timer keeps going when the tab is in the background; the page's own is slowed down there.
const beat = () => { player.pump(); };
try {
  const w = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 25);'], { type: 'text/javascript' })));
  w.onmessage = beat;
  w.onerror = () => setInterval(beat, 25);
} catch { setInterval(beat, 25); }
addEventListener('pagehide', () => player.stop());

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
function frame() {
  const now = performance.now();
  while (events.length && events[0].at <= now) {
    const e = events.shift();
    if (e.type === 'section') { shown = { index: e.index, at: e.at, clocks: player.sections[e.index]?.clocks ?? 96 }; mark(); }
    if (e.type === 'stop' || e.type === 'end') { shown = null; mark(); showLog(); if (e.type === 'end') say('End of the song.'); }
    if (e.type === 'ask') { asked = e.index; mark(); }
  }
  if (shown) {
    const ms = 60000 / player.bpm / PPQN, c = clamp((now - shown.at) / ms, 0, shown.clocks), s = player.sections[shown.index];
    if (s) {
      $('#now-pat').textContent = slotName(s.slot);
      $('#now-at').textContent = `Pattern ${shown.index + 1} of ${player.sections.length}, beat ${Math.min(Math.floor(c / PPQN) + 1, Math.ceil(shown.clocks / PPQN))} of ${Math.ceil(shown.clocks / PPQN)}`;
      $('#now-bar i').style.width = `${c / shown.clocks * 100}%`;
    }
  }
  requestAnimationFrame(frame);
}
let asked = 0;
function mark() {
  document.querySelectorAll('#pats .ad-pat').forEach((el, i) => {
    const on = shown?.index === i;
    if (on && !el.classList.contains('now')) el.scrollIntoView({ block: 'nearest' });
    el.classList.toggle('now', on);
    el.classList.toggle('next', !on && asked === i);
    if (on) el.setAttribute('aria-current', 'true'); else el.removeAttribute('aria-current');
  });
  if (!shown) {
    const s = player.sections[player.first];
    $('#now-pat').textContent = s ? slotName(s.slot) : '–';
    $('#now-at').textContent = s ? `Stopped. Play starts at pattern ${player.first + 1} of ${player.sections.length}.` : '';
    $('#now-bar i').style.width = '0';
  }
}
const say = (t) => { $('#play-status').textContent = t; };

function renderTransport() {
  const ready = player.routes.length > 0 && !!state.song;
  $('#play').disabled = !player.running && !ready;
  $('#play').textContent = player.running ? '■ Stop' : '▶ Play';
  $('#play').setAttribute('aria-pressed', String(player.running));
  $('#why').textContent = player.running || ready ? '' : !state.song ? 'Load a song in step 2 first.' : !state.access ? 'Connect your machines in step 1 first.' : 'No machine is connected and ticked in step 1.';
}
function toggle() {
  if (player.running) { player.stop(); say(''); return; }
  log.length = 0;
  note(`Machines: ${state.machines.filter(live).map((m) => `${nameOf(m)} on channel ${m.ch}${m.cable ? ' (MIDI cable)' : ''}`).join(', ')}`);
  if (player.play()) say('');
}
$('#play').addEventListener('click', toggle);
addEventListener('keydown', (e) => {
  if (e.code !== 'Space' || e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.target.closest('input, select, button, a, textarea, summary')) return;
  e.preventDefault();
  if (!$('#play').disabled) toggle();
});
$('#tempo').addEventListener('change', () => { const v = clamp(+$('#tempo').value || player.bpm, 40, 300); $('#tempo').value = v; if (v !== player.bpm) note(`Tempo ${v}`); player.bpm = v; renderSummary(); });
$('#end').addEventListener('change', () => { player.end = $('#end').value; save(); });
$('#hold').addEventListener('change', () => { player.hold = $('#hold').checked; });
$('#lead').addEventListener('change', () => { player.lead = LEADS[$('#lead').value]; save(); });
if (LEADS[saved.lead]) $('#lead').value = saved.lead;
if (['stop', 'loop'].includes(saved.end)) $('#end').value = saved.end;
player.lead = LEADS[$('#lead').value]; player.end = $('#end').value;

// ---------- step 1: machines ----------
const ports = (map) => [...(map?.values() ?? [])].filter((p) => p.state !== 'disconnected');
const outOf = (m) => ports(state.access?.outputs).find((p) => p.name === m.port) ?? null;
const live = (m) => m.on && !!outOf(m);

async function connect() {
  state.error = '';
  if (!navigator.requestMIDIAccess) state.error = "This browser can't use MIDI. Use Chrome or Edge on a computer.";
  else {
    try {
      state.access ??= await navigator.requestMIDIAccess();
      state.access.onstatechange = scan;
    } catch { state.error = 'MIDI was not allowed. Allow MIDI for this page in the browser, then press Connect again.'; }
  }
  scan();
}
function scan() {
  if (!state.access) return renderMachines();
  // One row per kind of machine found on USB; what the user changed on it before is kept.
  for (const p of ports(state.access.outputs)) {
    const type = machineOf(p.name);
    if (!type || state.machines.some((m) => m.port === p.name)) continue;
    const old = state.machines.find((m) => m.type === type && !m.cable);
    if (!old) state.machines.push({ type, port: p.name, ch: 16, on: true, cable: false, heard: null });
    else if (!outOf(old)) old.port = p.name;
  }
  for (const p of ports(state.access.inputs)) if (p.onmidimessage !== hear) p.onmidimessage = hear;
  reroute();
  renderMachines();
}
let routed = '';
function reroute() {
  const routes = state.machines.filter(live).map((m) => ({ port: outOf(m), ch: m.ch }));
  player.setRoutes(routes);
  const k = JSON.stringify(state.machines.filter(live).map((m) => [m.type, m.port, m.ch]));
  // Someone new, stopped: put it on the pattern Play starts from.
  if (k !== routed && !player.running && routes.length && player.sections.length) player.cue(player.first);
  routed = k;
  renderTransport();
}
// What a machine says about itself: the pattern it changes to (Tx Program Change on), Start and Stop.
const clockFrom = new Set();
function hear(ev) {
  const p = ev.target ?? ev.currentTarget, [b, d] = ev.data, type = machineOf(p.name);
  if (b === 0xf8) { if (player.running && !clockFrom.has(p.name)) { clockFrom.add(p.name); note(`${p.name} sends its own clock`, ev.timeStamp); } return; }
  if (b === 0xfa || b === 0xfc) return note(`${p.name} sends ${b === 0xfa ? 'Start' : 'Stop'}`, ev.timeStamp);
  if ((b & 0xf0) !== 0xc0 || d >= SLOTS) return;
  const ch = (b & 15) + 1;
  note(`${p.name} says ${slotName(d)} (channel ${ch})`, ev.timeStamp);
  const same = state.machines.filter((m) => m.port === p.name || (type && m.type === type && !m.cable));
  const m = same.length > 1 ? same.find((x) => x.ch === ch) : same[0];
  if (m) { m.heard = { slot: d, ch }; renderMachines(); }
}

const channels = (cur) => Array.from({ length: 16 }, (_, i) => `<option${i + 1 === cur ? ' selected' : ''}>${i + 1}</option>`).join('');
function renderMachines() {
  const outs = ports(state.access?.outputs), busy = document.activeElement?.closest?.('#machines') && document.activeElement.matches('select');
  $('#connect').hidden = !!state.access;
  $('#add').hidden = !state.access;
  $('#mach-status').classList.toggle('error', !!state.error);
  $('#mach-status').textContent = state.error || (!state.access ? '' : !state.machines.some((m) => outOf(m)) ? 'No AIRA found on USB yet. Switch it on and plug it in, and it appears here.' : '');
  if (busy) return;        // don't close a menu the user has open; its change event redraws
  $('#machines').hidden = !state.access || !state.machines.length;
  $('#machines tbody').innerHTML = state.machines.map((m, i) => {
    const out = outOf(m), n = nameOf(m), other = m.heard && m.heard.ch !== m.ch;
    const kind = m.cable ? `<select data-k="type" aria-label="Machine ${i + 1}">${MACHINES.map((x) => `<option value="${x.id}"${x.id === m.type ? ' selected' : ''}>${x.name}</option>`).join('')}</select>` : `<b>${n}</b>`;
    const where = m.cable ? `MIDI cable, from <select data-k="port" aria-label="MIDI output for the ${n}"><option value="">Pick a MIDI output…</option>${m.port && !out ? `<option value="${esc(m.port)}" selected>${esc(m.port)} (not there)</option>` : ''}${outs.map((p) => `<option value="${esc(p.name)}"${p === out ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select>` : `USB${out ? '' : ` (${esc(m.port)})`}`;
    const st = !out ? 'Not connected' : !m.on ? 'Left out' : player.running && !player.started.has(out) ? 'Joins at the next Play' : m.cable ? "Can't be checked: press Test" : 'Connected';
    return `<tr data-i="${i}" class="${live(m) ? 'live' : ''}"><td><input type="checkbox" data-k="on" aria-label="Play the ${n}"${m.on ? ' checked' : ''}></td><td>${kind}</td><td>${where}</td>
      <td><select data-k="ch" aria-label="Pattern change channel of the ${n}">${channels(m.ch)}</select></td>
      <td><span class="ad-dot" aria-hidden="true">${live(m) ? '●' : '○'}</span> ${st}${m.heard ? `, says it is on <b class="ad-slot">${slotName(m.heard.slot)}</b>` : ''}${other ? ` <button type="button" class="btn small" data-act="ch">It uses channel ${m.heard.ch}: use that</button>` : ''}</td>
      <td class="ad-acts"><button type="button" class="btn small" data-act="test"${live(m) && !player.running ? '' : ' disabled'} title="Changes its pattern for a second, then back">Test</button>${m.cable || !out ? ` <button type="button" class="btn small" data-act="del" aria-label="Remove the ${n}">✕</button>` : ''}</td></tr>`;
  }).join('');
}
$('#connect').addEventListener('click', connect);
$('#add').addEventListener('click', () => { state.machines.push({ type: 't-8', port: '', ch: 16, on: true, cable: true, heard: null }); save(); renderMachines(); $('#machines tbody tr:last-child select')?.focus(); });
$('#machines').addEventListener('change', (ev) => {
  const m = state.machines[ev.target.closest('tr')?.dataset.i], k = ev.target.dataset.k;
  if (!m || !k) return;
  m[k] = k === 'on' ? ev.target.checked : k === 'ch' ? +ev.target.value : ev.target.value;
  if (k !== 'on') m.heard = null;
  ev.target.blur();
  save(); reroute(); renderMachines();
});
$('#machines').addEventListener('click', (ev) => {
  const act = ev.target.closest('[data-act]')?.dataset.act, i = +ev.target.closest('tr')?.dataset.i, m = state.machines[i];
  if (!act || !m) return;
  if (act === 'del') state.machines.splice(i, 1);
  if (act === 'ch') m.ch = m.heard.ch;
  if (act === 'test') return test(m);
  save(); reroute(); renderMachines();
});
// Another pattern for a second, then back to the one Play starts from.
function test(m) {
  const out = outOf(m); if (!out || player.running) return;
  const back = player.sections[player.first]?.slot ?? m.heard?.slot ?? 0, away = back === 1 ? 0 : 1, b = 0xc0 | (m.ch - 1);
  out.send([b, away]);
  $('#mach-status').textContent = `The ${nameOf(m)} should show pattern ${slotName(away)} for a second, then ${slotName(back)}.`;
  setTimeout(() => { if (!player.running && outOf(m)) outOf(m).send([b, back]); }, 1200);
}

// ---------- step 2: the song ----------
async function load(files) {
  if (!files.length) return;
  $('#song-status').classList.remove('error');
  try {
    const s = await readSong(files);
    // The song's other zip: add it. Anything else replaces the song.
    state.song = (state.song && joinSongs(state.song, s)) || s;
    $('#song-status').textContent = '';
    if (state.song.tempo) { player.bpm = Math.round(state.song.tempo * 100) / 100; $('#tempo').value = player.bpm; }
    for (const id of ['#from', '#to']) $(id).innerHTML = Array.from({ length: SLOTS }, (_, i) => `<option value="${i}">${slotName(i)}</option>`).join('');
    $('#from').value = state.song.from; $('#to').value = state.song.to;
    range();
  } catch (e) {
    $('#song-status').classList.add('error');
    $('#song-status').textContent = e.message;
  }
}
function range() {
  const s = state.song;
  player.setSections(sections(s, +$('#from').value, +$('#to').value));
  asked = 0;
  document.querySelectorAll('.after-song').forEach((e) => { e.hidden = false; });
  $('#pats').innerHTML = player.sections.map((p, i) => `<button type="button" class="ad-pat" data-i="${i}" title="${p.missing ? 'Not in the files you loaded: counted as 16 steps' : 'Go to this pattern'}"><b>${slotName(p.slot)}</b><span>${+(p.clocks / PPQN).toFixed(2)} beats</span><span class="ad-on">${MACHINES.filter((m) => p.on[m.id]).map((m) => `<i data-m="${m.id}">${m.name}</i>`).join('') || '<em>silent</em>'}</span></button>`).join('');
  renderSummary();
  if (player.routes.length) player.cue(0);
  mark(); renderTransport();
}
function renderSummary() {
  const s = state.song, secs = player.sections; if (!s) return;
  const t = Math.round(secs.reduce((a, p) => a + p.clocks, 0) / PPQN * 60 / player.bpm);
  $('#song-name').textContent = s.name;
  $('#song-sum').textContent = `${plural(secs.length, 'pattern')}, ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')} at ${player.bpm} BPM, from the ${Object.keys(s.pats).map((k) => MACHINES.find((m) => m.id === k).name).join(' and ')} files`;
  const warn = [];
  if (!s.sure) warn.push('These files don’t say where the song starts and ends, so that is a guess. Check the first and last pattern.');
  if (!s.tempo) warn.push('T-8 files hold no tempo. Set the song’s tempo in step 3.');
  const list = (f) => secs.filter(f).map((p) => slotName(p.slot)).join(', '), miss = list((p) => p.missing), diff = list((p) => p.differ);
  if (miss) warn.push(`Not in the files you loaded, counted as 16 steps: ${miss}.`);
  if (diff) warn.push(`The machines’ patterns have different lengths at ${diff}. AiraDECK counts the longest, so they may drift there.`);
  $('#warnings').innerHTML = warn.map((w) => `<li>${esc(w)}</li>`).join('');
}
for (const id of ['#zips', '#folder']) $(id).addEventListener('change', (ev) => { load([...ev.target.files]); ev.target.value = ''; });
$('[data-drop]').addEventListener('files', (ev) => load(ev.detail));   // dropped anywhere on the page (js/loadstep.js)
$('#from').addEventListener('change', () => { if (+$('#to').value < +$('#from').value) $('#to').value = $('#from').value; range(); });
$('#to').addEventListener('change', () => { if (+$('#to').value < +$('#from').value) $('#from').value = $('#to').value; range(); });
$('#pats').addEventListener('click', (ev) => {
  const el = ev.target.closest('.ad-pat'); if (!el) return;
  const i = +el.dataset.i;
  player.cue(i);
  if (player.running) say(`${slotName(player.sections[i].slot)} plays after this pattern.`);
  else { asked = i; say(''); mark(); }
});

$('#copy-log').addEventListener('click', async () => {
  const text = logText();
  $('#log').textContent = text;
  try { await navigator.clipboard.writeText(text); $('#log-status').textContent = 'Copied.'; } catch { $('#log-status').textContent = 'Select the text below and copy it.'; }
});
const showLog = () => { if ($('#log-box').open) $('#log').textContent = log.length ? logText() : 'Nothing played yet.'; };
$('#log-box').addEventListener('toggle', showLog);

renderMachines(); renderTransport(); mark();
requestAnimationFrame(frame);
// MIDI already allowed for this page: connect without a click.
navigator.permissions?.query({ name: 'midi' }).then((p) => { if (p.state === 'granted') connect(); }).catch(() => {});
window.airadeck = { state, player };
