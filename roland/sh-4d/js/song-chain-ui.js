// SH4dDECK step 4: build a song from the backup's patterns, play it on a connected SH-4d (song-chain.js) or write it
// into the backup as a pattern chain (writeSongChain in sh4d-core.js).
import { readPattern, chainFrom, slotName, isEmpty, PATTERNS, planSongChain, freeRun } from './sh4d-core.js?v=20261224b';
import { ChainPlayer, patternClocks, cleanSong, MAX_TIMES, PPQN } from './song-chain.js?v=20261224b';
import { infoTip } from '../../../novation/circuit/js/pw/infotip.js?v=20261224sh';
import { esc } from './sh4d-ui.js?v=20261224b';

const $ = (s) => document.querySelector(s);
const SONGS = 'rosettagm-sh4ddeck-songs', MIDI = 'rosettagm-sh4ddeck-midi';
const stored = (key) => { try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; } };
const store = (key, v) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* private mode */ } };

const HELP = `Set up the SH-4d once, in SYSTEM SETTINGS:
• TEMPO/SYNC: Sync Out = USB
• MIDI: Ctrl Ch = 16 (or the channel picked here)
• MIDI Rx: Rx PC and Rx Bank = ON
• Pattern Chain = OFF, or the SH-4d also follows the chains stored in its patterns

To play: stay on the PATTERN screen, press Connect here, then START on the SH-4d. Its own tempo is used.

Click a pattern in the list to go to it: straight away while stopped, after the current pattern while playing. You can change the list while it plays.

Lengths come from the backup you loaded, so it should match what is on the SH-4d. Needs Chrome, Edge or Firefox on a computer.`;

const WRITE_HELP = `The SH-4d keeps one "next pattern" per pattern, so a song that comes back to a pattern needs a copy of it. This writes a copy of every pattern in the list, in order, starting at the pattern you pick, with the repeats as Chain Length. The originals stay as they are.

A song that stops ends on an empty pattern. Pattern Chain is switched on in the backup. The new chain shows up in step 2, where you can change its tones and levels; Undo in step 3 takes it out again.`;

// getSvd() = the loaded backup, getGroup() = the chain or pattern picked in step 2,
// writeChain(plan, end, to) = write the song into the backup.
export function songPanel({ getSvd, getGroup, writeChain }) {
  const saved = stored(SONGS);
  const songs = (Array.isArray(saved?.songs) ? saved.songs : []).map(cleanSong);
  if (!songs.length) songs.push(cleanSong({ name: 'Song 1' }));
  let at = Math.max(0, Math.min(songs.length - 1, saved?.at | 0));
  const song = () => songs[at];
  const save = () => store(SONGS, { at, songs });

  // ---------- MIDI ----------
  const midi = { access: null, in: null, out: null, inName: '', outName: '', ...pick(stored(MIDI)) };
  function pick(m) { return m ? { inName: String(m.inName ?? ''), outName: String(m.outName ?? '') } : {}; }
  const player = new ChainPlayer({
    song, clocks: (slot) => patternClocks(getSvd(), slot),
    send: (bytes) => { try { midi.out?.send(bytes); } catch { /* unplugged */ } },
    onChange: () => { renderPlaying(); },
  });
  const m0 = stored(MIDI);
  if (m0?.channel >= 1 && m0.channel <= 16) player.channel = m0.channel | 0;
  if (m0?.early) player.lead = Infinity;
  const saveMidi = () => store(MIDI, { inName: midi.inName, outName: midi.outName, channel: player.channel, early: player.lead === Infinity });

  const connected = () => !!(midi.in && midi.out);
  let error = '', lastClock = 0, gaps = [], bpm = 0;
  async function connect() {
    error = '';
    if (!navigator.requestMIDIAccess) { error = "This browser can't use MIDI. Use Chrome, Edge or Firefox on a computer."; return renderStatus(); }
    if (!midi.access) {
      try { midi.access = await navigator.requestMIDIAccess(); } catch { error = 'MIDI was not allowed. Allow MIDI for this page in the browser, then press Connect again.'; return renderStatus(); }
      midi.access.onstatechange = () => scan();
    }
    scan();
    if (connected()) player.cue();
    renderStatus();
  }
  // Only a port the user picked, or one named like an SH-4d, is ever used.
  function scan() {
    const live = (m) => [...m.values()].filter((p) => p.state !== 'disconnected');
    const ins = live(midi.access.inputs), outs = live(midi.access.outputs);
    const find = (list, name) => list.find((p) => p.name === name) ?? (name ? null : list.find((p) => /sh-?4d/i.test(p.name ?? ''))) ?? null;
    const nextIn = find(ins, midi.inName), nextOut = find(outs, midi.outName);
    if (midi.in && midi.in !== nextIn) { midi.in.onmidimessage = null; bpm = 0; gaps = []; }
    if ((midi.in && !nextIn) || (midi.out && !nextOut)) player.stop();
    midi.in = nextIn; midi.out = nextOut;
    if (midi.in) midi.in.onmidimessage = onMidi;
    const opts = (list, cur) => `<option value="">${list.length ? 'Pick a port…' : 'No MIDI ports found'}</option>` + list.map((p) => `<option${p === cur ? ' selected' : ''}>${esc(p.name)}</option>`).join('');
    $('#song-in').innerHTML = opts(ins, midi.in); $('#song-out').innerHTML = opts(outs, midi.out);
    $('#song-ports').hidden = false;
    renderStatus();
  }
  function onMidi(ev) {
    const b = ev.data[0];
    if (b === 0xf8) {
      const t = ev.timeStamp;
      // Tempo: average of the last beat's clocks.
      if (lastClock && t - lastClock < 200) { gaps.push(t - lastClock); if (gaps.length > PPQN) gaps.shift(); } else gaps = [];
      lastClock = t;
      if (gaps.length === PPQN) { const v = Math.round(60000 / gaps.reduce((a, x) => a + x, 0)); if (Math.abs(v - bpm) > 1) { bpm = v; if (!player.running) renderStatus(); } }
      player.clock();
      if (player.running && player.pos % PPQN === 1) renderStatus();
    } else if (b === 0xfa || b === 0xfb) player.start();
    else if (b === 0xfc) {
      // sh4d-chain: give the SH-4d a moment after Stop before the pattern change.
      if (player.stop()) setTimeout(() => { if (!player.running && connected()) player.cue(); }, 100);
    }
  }

  // ---------- drawing ----------
  const pat = (slot) => readPattern(getSvd(), slot);
  const secs = (e) => (patternClocks(getSvd(), e.slot) * e.times / PPQN) * 60 / (pat(e.slot).tempo || 120);
  const beats = (slot) => { const n = patternClocks(getSvd(), slot) / PPQN; return `${+n.toFixed(2)} beat${n === 1 ? '' : 's'}`; };
  function renderSongs() {
    $('#song-pick').innerHTML = songs.map((s, i) => `<option value="${i}"${i === at ? ' selected' : ''}>${esc(s.name)}</option>`).join('');
    $('#song-name').value = song().name;
    $('#song-end').value = song().end;
  }
  function renderList() {
    if (!getSvd()) return;
    const { seq } = song();
    $('#song-list').innerHTML = seq.map((e, i) => `<li data-i="${i}"><span class="song-no">${i + 1}</span>`
      + `<button type="button" class="song-go" data-act="go" title="Go to this pattern on the SH-4d"><b>${slotName(e.slot)}</b> ${esc(pat(e.slot).name)}${isEmpty(pat(e.slot)) ? ' <i>(empty)</i>' : ''}</button>`
      + `<span class="small-note">${beats(e.slot)}</span>`
      + `<label>× <input type="number" min="1" max="${MAX_TIMES}" value="${e.times}" aria-label="Times to play entry ${i + 1}"></label>`
      + `<span class="song-acts"><button type="button" class="btn small" data-act="up" aria-label="Move entry ${i + 1} up"${i ? '' : ' disabled'}>↑</button><button type="button" class="btn small" data-act="down" aria-label="Move entry ${i + 1} down"${i < seq.length - 1 ? '' : ' disabled'}>↓</button>`
      + `<button type="button" class="btn small" data-act="copy" title="Add it again below" aria-label="Copy entry ${i + 1}">Copy</button><button type="button" class="btn small" data-act="del" aria-label="Remove entry ${i + 1}">✕</button></span></li>`).join('');
    const t = Math.round(seq.reduce((a, e) => a + secs(e), 0));
    $('#song-total').textContent = seq.length ? `${seq.length} entr${seq.length === 1 ? 'y' : 'ies'}, about ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')} at the patterns' own tempos.` : 'No patterns in this song yet: add the ones you want below, or the whole chain picked in step 2.';
    const s = getSvd();
    $('#song-warn').hidden = !(s.chainOn && seq.some((e) => pat(e.slot).chain.len));
    renderWrite();
    renderPlaying();
  }
  function renderPlaying() {
    const { seq } = song(), nextUp = player.running ? player.jump ?? player.target : player.cued;
    document.querySelectorAll('#song-list li').forEach((li, i) => {
      li.classList.toggle('playing', player.running && seq[i] === player.cur);
      li.classList.toggle('next', seq[i] === nextUp && !(player.running && seq[i] === player.cur));
    });
    renderStatus();
  }
  function renderStatus() {
    const st = $('#song-status');
    $('#song-clear').disabled = player.running || !song().seq.length;
    $('#song-connect').textContent = connected() ? 'Go to the first pattern' : 'Connect to the SH-4d';
    $('#song-connect').disabled = connected() && (player.running || !song().seq.length);
    if (error) st.textContent = error;
    else if (!midi.access) st.textContent = '';
    else if (!connected()) st.textContent = 'No SH-4d found: plug it in with USB and switch it on, or pick its MIDI ports.';
    else if (player.running && player.cur) {
      const i = player.curIndex, c = player.cur, len = patternClocks(getSvd(), c.slot);
      st.textContent = `Playing ${i >= 0 ? `${i + 1} of ${song().seq.length}: ` : ''}${slotName(c.slot)}, time ${player.rep + 1} of ${Math.max(c.times, player.rep + 1)}, beat ${Math.min(Math.floor(Math.max(0, player.pos - 1) / PPQN) + 1, Math.ceil(len / PPQN))} of ${Math.ceil(len / PPQN)}${bpm ? `, ${bpm} BPM` : ''}`;
    } else if (player.running) st.textContent = 'The SH-4d is playing, but this song has no patterns yet. Add some, then stop and start it.';
    else if (player.stopSent) st.textContent = 'End of the song. If the SH-4d is still playing, press its START/STOP button.';
    else st.textContent = `Connected. ${song().seq.length ? 'Press START on the SH-4d to play the song.' : 'Add patterns to the song first.'}${bpm ? ` Clock received: ${bpm} BPM.` : ''}`;
  }

  // ---------- edits ----------
  const changed = () => { save(); renderList(); };
  // While stopped, a new first entry, or removing the entry the SH-4d waits on, moves it to the first pattern,
  // so START plays what the list says.
  function edited(first) {
    changed();
    const { seq } = song();
    if (connected() && !player.running && seq.length && (seq[0] !== first || !seq.includes(player.cued))) player.cue();
  }
  const slotFor = () => +$('#song-bank').value * 16 + +$('#song-num').value;
  function fillNums() {
    const b = +$('#song-bank').value, cur = +$('#song-num').value || 0;
    $('#song-num').innerHTML = Array.from({ length: 16 }, (_, n) => { const p = pat(b * 16 + n); return `<option value="${n}"${n === cur ? ' selected' : ''}>${String(n + 1).padStart(2, '0')} ${esc(p.name)}${isEmpty(p) ? '' : ' •'}</option>`; }).join('');
  }
  $('#song-bank').innerHTML = Array.from({ length: PATTERNS / 16 }, (_, b) => `<option value="${b}">${b + 1}</option>`).join('');
  $('#song-bank').addEventListener('change', fillNums);
  $('#song-add').addEventListener('click', () => {
    const first = song().seq[0], slot = slotFor();
    song().seq.push({ slot, times: 1 });
    if (slot + 1 < PATTERNS) { $('#song-bank').value = Math.floor((slot + 1) / 16); $('#song-num').value = (slot + 1) % 16; fillNums(); $('#song-num').value = (slot + 1) % 16; }
    edited(first);
  });
  $('#song-add-chain').addEventListener('click', () => {
    const g = getGroup(); if (!g) return;
    const first = song().seq[0];
    song().seq.push(...(g.chain ? chainFrom(getSvd(), g.slots[0]).seq : [{ slot: g.slots[0], times: 1 }]).map((e) => ({ slot: e.slot, times: Math.min(MAX_TIMES, e.times) })));
    edited(first);
  });
  $('#song-list').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-act]'); if (!b) return;
    const { seq } = song(), i = +b.closest('li').dataset.i, e = seq[i], first = seq[0], act = b.dataset.act;
    if (act === 'go') { if (connected()) player.cue(e); else $('#song-status').textContent = 'Connect to the SH-4d first.'; return; }
    if (act === 'up') seq.splice(i - 1, 2, e, seq[i - 1]);
    if (act === 'down') seq.splice(i, 2, seq[i + 1], e);
    if (act === 'copy') seq.splice(i + 1, 0, { ...e });
    if (act === 'del') seq.splice(i, 1);
    edited(first);
    const j = act === 'up' ? i - 1 : act === 'del' ? Math.min(i, seq.length - 1) : i + 1;
    const row = document.querySelector(`#song-list li[data-i="${j}"]`);
    (row?.querySelector(`[data-act="${act}"]:not(:disabled)`) ?? row?.querySelector('.song-go'))?.focus();
  });
  $('#song-list').addEventListener('change', (ev) => {
    const li = ev.target.closest('li'); if (!li) return;
    song().seq[+li.dataset.i].times = Math.max(1, Math.min(MAX_TIMES, Math.round(+ev.target.value) || 1));
    changed();
  });
  $('#song-clear').addEventListener('click', () => { if (player.running) return; song().seq.length = 0; player.cued = null; changed(); });
  $('#song-end').addEventListener('change', () => { song().end = $('#song-end').value; changed(); });
  $('#song-name').addEventListener('change', () => { song().name = $('#song-name').value.trim().slice(0, 40) || 'Song'; save(); renderSongs(); });
  const swap = (i) => { at = i; player.cued = null; player.lastIndex = 0; save(); renderSongs(); renderList(); if (connected() && !player.running) player.cue(); };
  $('#song-pick').addEventListener('change', () => swap(+$('#song-pick').value));
  $('#song-new').addEventListener('click', () => { songs.push(cleanSong({ name: `Song ${songs.length + 1}` })); swap(songs.length - 1); $('#song-name').focus(); });

  $('#song-connect').addEventListener('click', () => (connected() ? player.cue() : connect()));
  for (const d of ['in', 'out']) $(`#song-${d}`).addEventListener('change', (ev) => {
    midi[`${d}Name`] = ev.target.value; saveMidi(); scan();
    if (connected() && !player.running) player.cue();
  });
  $('#song-ch').innerHTML = Array.from({ length: 16 }, (_, i) => `<option${i + 1 === player.channel ? ' selected' : ''}>${i + 1}</option>`).join('');
  $('#song-ch').addEventListener('change', () => { player.channel = +$('#song-ch').value; saveMidi(); });
  $('#song-early').value = player.lead === Infinity ? 'start' : 'beat';
  $('#song-early').addEventListener('change', () => { player.lead = $('#song-early').value === 'start' ? Infinity : PPQN; saveMidi(); });
  $('#song-write-help').append(infoTip(WRITE_HELP, 'Help for writing the song into the backup').btn);

  // ---------- write into the backup ----------
  // The first pattern: the first free run unless the user picks one.
  let to = null;
  const plan = () => planSongChain(getSvd(), song().seq, song().end);
  function renderWrite() {
    const p = plan(), n = p.length, start = to ?? freeRun(getSvd(), n) ?? 0;
    $('#song-to-bank').value = Math.floor(start / 16); $('#song-to-num').value = start % 16;
    const fits = start + n <= PATTERNS;
    const lost = fits ? p.map((_, i) => start + i).filter((s) => !isEmpty(pat(s))) : [];
    $('#song-write').disabled = !n || !fits;
    const range = n === 1 ? slotName(start) : `${slotName(start)} to ${slotName(Math.min(PATTERNS, start + n) - 1)}`;
    $('#song-write-status').textContent = !n ? '' : !fits ? `The song needs ${n} patterns: too many from ${slotName(start)} on. Pick an earlier one.`
      : `Uses ${n} pattern${n > 1 ? 's' : ''}, ${range}. ${lost.length ? `⚠ Replaces ${lost.length} that hold${lost.length === 1 ? 's' : ''} notes: ${lost.slice(0, 6).map(slotName).join(', ')}${lost.length > 6 ? '…' : ''}.` : 'They are empty now.'}`;
  }
  $('#song-to-bank').innerHTML = $('#song-bank').innerHTML;
  $('#song-to-num').innerHTML = Array.from({ length: 16 }, (_, n) => `<option value="${n}">${String(n + 1).padStart(2, '0')}</option>`).join('');
  for (const id of ['#song-to-bank', '#song-to-num']) $(id).addEventListener('change', () => { to = +$('#song-to-bank').value * 16 + +$('#song-to-num').value; renderWrite(); });
  $('#song-write').addEventListener('click', () => {
    const start = +$('#song-to-bank').value * 16 + +$('#song-to-num').value, p = plan();
    to = start;   // stay there, so writing again after a change updates the same chain
    writeChain(p, song().end, start);
    $('#song-write-status').textContent = `Written: ${p.length} pattern${p.length > 1 ? 's' : ''} from ${slotName(start)}. Save the backup in step 5, restore it, then play ${slotName(start)} on the SH-4d.`;
  });
  $('#song-help').append(infoTip(HELP, 'Help for playing a song on the SH-4d').btn);

  renderSongs();
  return {
    // A new backup was loaded.
    load() { player.stop(); player.cued = null; to = null; fillNums(); renderList(); },
    // Patterns were written or put back.
    refresh() { fillNums(); renderList(); },
  };
}
