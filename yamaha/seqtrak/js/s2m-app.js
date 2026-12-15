// Seqtrak2MIDI page: connect, read the current project (s2m-core.js), show it, save a MIDI file.
import { S2M_VERSION, Link, readProject, buildSong, trackPlan } from './s2m-core.js?v=20261215a';
import { PART_TYPES } from './stk-sysex.js?v=20261215a';
import { writeSMF } from '../../../novation/circuit/js/midiwrite.js?v=20261215a';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
$('#version').textContent = `v${S2M_VERSION}`;

let access = null, link = null, presets = null, last = null;
fetch('../data/seqtrak-presets.json?v=20261208a').then((r) => r.json()).then((j) => { presets = j; }).catch(() => {});

const GM = ['Acoustic Grand Piano', 'Bright Acoustic Piano', 'Electric Grand Piano', 'Honky-tonk Piano', 'Electric Piano 1', 'Electric Piano 2', 'Harpsichord', 'Clavi', 'Celesta', 'Glockenspiel', 'Music Box', 'Vibraphone', 'Marimba', 'Xylophone', 'Tubular Bells', 'Dulcimer', 'Drawbar Organ', 'Percussive Organ', 'Rock Organ', 'Church Organ', 'Reed Organ', 'Accordion', 'Harmonica', 'Tango Accordion', 'Acoustic Guitar (nylon)', 'Acoustic Guitar (steel)', 'Electric Guitar (jazz)', 'Electric Guitar (clean)', 'Electric Guitar (muted)', 'Overdriven Guitar', 'Distortion Guitar', 'Guitar Harmonics', 'Acoustic Bass', 'Electric Bass (finger)', 'Electric Bass (pick)', 'Fretless Bass', 'Slap Bass 1', 'Slap Bass 2', 'Synth Bass 1', 'Synth Bass 2', 'Violin', 'Viola', 'Cello', 'Contrabass', 'Tremolo Strings', 'Pizzicato Strings', 'Orchestral Harp', 'Timpani', 'String Ensemble 1', 'String Ensemble 2', 'Synth Strings 1', 'Synth Strings 2', 'Choir Aahs', 'Voice Oohs', 'Synth Voice', 'Orchestra Hit', 'Trumpet', 'Trombone', 'Tuba', 'Muted Trumpet', 'French Horn', 'Brass Section', 'Synth Brass 1', 'Synth Brass 2', 'Soprano Sax', 'Alto Sax', 'Tenor Sax', 'Baritone Sax', 'Oboe', 'English Horn', 'Bassoon', 'Clarinet', 'Piccolo', 'Flute', 'Recorder', 'Pan Flute', 'Blown Bottle', 'Shakuhachi', 'Whistle', 'Ocarina', 'Lead 1 (square)', 'Lead 2 (sawtooth)', 'Lead 3 (calliope)', 'Lead 4 (chiff)', 'Lead 5 (charang)', 'Lead 6 (voice)', 'Lead 7 (fifths)', 'Lead 8 (bass + lead)', 'Pad 1 (new age)', 'Pad 2 (warm)', 'Pad 3 (polysynth)', 'Pad 4 (choir)', 'Pad 5 (bowed)', 'Pad 6 (metallic)', 'Pad 7 (halo)', 'Pad 8 (sweep)', 'FX 1 (rain)', 'FX 2 (soundtrack)', 'FX 3 (crystal)', 'FX 4 (atmosphere)', 'FX 5 (brightness)', 'FX 6 (goblins)', 'FX 7 (echoes)', 'FX 8 (sci-fi)', 'Sitar', 'Banjo', 'Shamisen', 'Koto', 'Kalimba', 'Bag pipe', 'Fiddle', 'Shanai', 'Tinkle Bell', 'Agogo', 'Steel Drums', 'Woodblock', 'Taiko Drum', 'Melodic Tom', 'Synth Drum', 'Reverse Cymbal', 'Guitar Fret Noise', 'Breath Noise', 'Seashore', 'Bird Tweet', 'Telephone Ring', 'Helicopter', 'Applause', 'Gunshot'];
const GM_DRUM = { 36: 'Bass Drum 1', 37: 'Side Stick', 38: 'Acoustic Snare', 39: 'Hand Clap', 41: 'Low Floor Tom', 42: 'Closed Hi-Hat', 45: 'Low Tom', 46: 'Open Hi-Hat', 49: 'Crash Cymbal 1', 50: 'High Tom', 51: 'Ride Cymbal 1', 52: 'Chinese Cymbal', 53: 'Ride Bell', 54: 'Tambourine', 55: 'Splash Cymbal', 56: 'Cowbell', 58: 'Vibraslap', 60: 'Hi Bongo', 63: 'Open Hi Conga', 65: 'High Timbale', 67: 'High Agogo', 69: 'Cabasa', 70: 'Maracas', 72: 'Long Whistle', 73: 'Short Guiro', 75: 'Claves', 76: 'Hi Wood Block', 79: 'Open Cuica', 81: 'Open Triangle' };

// ---------- Connect ----------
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

// ---------- Read ----------
const progress = (txt, frac) => { $('#run-status').textContent = txt; $('#bar').style.width = `${Math.round((frac ?? 0) * 100)}%`; };

$('#run').addEventListener('click', async () => {
  const input = access.inputs.get(ins.value), output = access.outputs.get(outs.value);
  if (!input || !output) return;
  link?.close();
  link = new Link(input, output);
  $('#run').disabled = true;
  $('#step-results').hidden = true; $('#step-save').hidden = true;
  $('#run-status').classList.remove('error');
  $('#warnings').innerHTML = '';
  $('#bar-wrap').hidden = false;
  try {
    last = await readProject(link, progress);
    last.ports = { input: input.name, output: output.name };
    render(last);
    progress(`Done. Every track is back on the pattern it was on${last.warnings.length ? ', apart from the notes below' : ''}.`, 1);
    $('#step-results').hidden = false; $('#step-save').hidden = false;
  } catch (e) {
    progress(`Stopped: ${e.message}`, 0);
    $('#run-status').classList.add('error');
    console.error(e);
  } finally {
    if (last) last.raw = link.raw;
    $('#warnings').innerHTML = (last?.warnings ?? []).map((w) => `<li>${esc(w)}</li>`).join('');
    $('#run').disabled = false;
  }
});

function inMidi(T) {
  const p = trackPlan(T, presets, 'gm');
  if (p.kind === 'drum') return [`Drums: ${p.drumNote} ${GM_DRUM[p.drumNote] ?? ''}`, p.ch];
  if (p.kind === 'kit') return ['Drum kit keys as played (map not known yet)', p.ch];
  if (p.program == null) return ['Sampler notes as played', p.ch];
  return [`${p.program + 1} ${GM[p.program]}`, p.ch];
}

function render(R) {
  const used = R.tracks.reduce((n, T) => n + T.patterns.filter((p) => p?.events?.length).length, 0);
  const notes = R.tracks.reduce((n, T) => n + T.patterns.reduce((m, p) => m + (p?.events?.length ?? 0), 0), 0);
  $('#summary').innerHTML = `Project in slot ${(R.currentProject ?? 0) + 1}${R.projectName ? ` (${esc(R.projectName)})` : ''}, tempo <b>${R.project.tempo}</b> BPM: ${notes} notes in ${used} patterns, ${R.scenes.length} scene${R.scenes.length === 1 ? '' : 's'}.`;
  $('#tracks tbody').innerHTML = R.tracks.map((T) => {
    const [gm, ch] = inMidi(T);
    const pats = [0, 1, 2, 3, 4, 5].map((n) => {
      const p = T.patterns[n];
      const v = p == null ? '–' : p.error ? '?' : p.events.length;
      return `<span${n === T.selected ? ' class="sel"' : ''} title="Pattern ${n + 1}${p ? `, ${p.steps} steps` : ', not read'}">${v}</span>`;
    }).join('');
    return `<tr><td>${esc(T.track)} <span class="hint inline">${esc(PART_TYPES[T.type] ?? '')}${T.muted ? ' · muted' : ''}</span></td>
      <td>${esc(T.soundName || '—')}</td><td>${esc(gm)}</td><td class="c-num">${ch}</td><td class="stk-steps">${pats}</td></tr>`;
  }).join('');
  $('#order').textContent = R.scenes.length
    ? R.scenes.map((s) => `Scene ${s.scene + 1}: patterns ${s.patterns.map((v, i) => (s.mutes[i] ? '·' : v + 1)).join(' ')}`).join(' → ')
    : 'No scenes: the MIDI file has each track\'s selected pattern (in bold above), once.';
}

// ---------- Save ----------
const stamp = () => { const d = new Date(); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`; };
function download(bytes, name, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
$('#save').addEventListener('click', () => {
  if (!last) return;
  const song = buildSong(last, presets, { channels: $('#channels').value, loops: +$('#loops').value });
  const name = `${(last.projectName || `SEQTRAK project ${(last.currentProject ?? 0) + 1}`).replace(/[\\/:*?"<>|]/g, '_')} Seqtrak2MIDI ${S2M_VERSION}.mid`;
  download(writeSMF(song), name, 'audio/midi');
  const bars = song.end / 1920;
  $('#save-status').textContent = `Saved ${name}: ${song.tracks.length} tracks, ${Number.isInteger(bars) ? bars : bars.toFixed(2)} bars.`;
});
$('#savelog').addEventListener('click', () => {
  if (!last) return;
  download(JSON.stringify({ ...last, userAgent: navigator.userAgent }, null, 1), `seqtrak2midi-log-${stamp()}.json`, 'application/json');
});

