// The MIDI out toggle and the MIDI settings dialog of TracksDECK and RhythmDECK (top right of the
// menu bar, left of the MIDI keyboard status). Settings: MIDI keyboard on/off, MIDI out on/off,
// output port, a channel per track (Off, 1-16) and a delay. See js/pw/midiout.js.

const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'text') el.textContent = v;
    else if (k === 'class') el.className = v;
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  el.append(...kids);
  return el;
};

// out: MidiOut; keys: MidiKeys; device: 'Circuit Tracks' | 'Circuit Rhythm';
// keyboard: { enable() -> Promise, disable() } (the page's own, so it remembers the choice);
// toast(text, ms).
export function mountMidi({ out, keys, device, keyboard, toast }) {
  const kb = document.getElementById('kb');
  const box = h('div', { class: 'link midiout', id: 'mo' });
  const toggle = h('button', { type: 'button', class: 'btn small mo-toggle', id: 'mo-toggle', 'aria-pressed': 'false',
    title: `Send the notes of the playing project out of a MIDI port, on the ${device}'s own channels (change them in MIDI settings). Chrome, Edge or Opera; Firefox asks once; not Safari or iPhone / iPad.` },
  h('span', { class: 'led', id: 'mo-led' }), h('span', { id: 'mo-label', text: 'MIDI out: Off' }));
  const gear = h('button', { type: 'button', class: 'btn small quiet', id: 'midi-set', title: 'MIDI settings: keyboard, MIDI out port and channels', 'aria-label': 'MIDI settings' }, h('span', { text: '⚙ MIDI' }));
  box.append(toggle, gear);
  kb.before(box);
  if (kb.hidden) box.hidden = true;
  new MutationObserver(() => { box.hidden = kb.hidden; }).observe(kb, { attributes: true, attributeFilter: ['hidden'] });

  // ---- dialog
  const dlg = h('dialog', { id: 'midi-dlg', class: 'midi-dlg' });
  const kbState = h('span', { class: 'muted' });
  const kbBtn = h('button', { type: 'button', class: 'btn small', id: 'midi-kb-btn' });
  const outBtn = h('button', { type: 'button', class: 'btn small', id: 'midi-out-btn' });
  const portSel = h('select', { id: 'midi-port', class: 'wide' });
  const delay = h('input', { type: 'number', id: 'midi-delay', min: '-200', max: '200', step: '1', value: String(out.delay), class: 'num' });
  const rows = h('tbody');
  const sels = out.preset.names.map((name, t) => {
    const sel = h('select', { 'data-track': String(t), 'aria-label': `${name} channel` });
    sel.append(h('option', { value: '0', text: 'Off' }));
    for (let c = 1; c <= 16; c++) sel.append(h('option', { value: String(c), text: String(c) }));
    sel.addEventListener('change', () => out.setChannel(t, +sel.value));
    const dn = out.preset.drumNotes[t];
    rows.append(h('tr', {}, h('th', { scope: 'row', text: name }), h('td', {}, sel), h('td', { class: 'muted', text: dn != null ? `note ${dn}` : (out.kind === 'rhythm' ? 'played note (60 = sample pitch)' : 'played notes') })));
    return sel;
  });
  const reset = h('button', { type: 'button', class: 'btn small quiet', text: `${device} defaults` });
  const done = h('button', { type: 'submit', class: 'btn primary', text: 'Done' });
  dlg.append(h('form', { method: 'dialog' },
    h('h2', { text: 'MIDI settings' }),
    h('div', { class: 'midi-sec' }, h('h3', { text: 'MIDI keyboard (in)' }), h('div', { class: 'field' }, kbBtn, kbState)),
    h('div', { class: 'midi-sec' }, h('h3', { text: 'MIDI out' }),
      h('div', { class: 'field' }, outBtn, h('label', { for: 'midi-port', text: 'Output' }), portSel),
      h('table', { class: 'midi-ch' }, h('thead', {}, h('tr', {}, h('th', { text: 'Track' }), h('th', { text: 'Channel' }), h('th', { text: '' }))), rows),
      h('div', { class: 'field' }, h('label', { for: 'midi-delay', text: 'Delay (ms)' }), delay,
        h('span', { class: 'muted', text: '+ sends MIDI later, − earlier, to line up with outside gear' }))),
    h('p', { class: 'muted small', text: `Notes go out while a project plays; muted tracks stay quiet. Web MIDI works in Chrome, Edge and Opera; Firefox asks once; Safari and iPhone / iPad browsers have none.` }),
    h('div', { class: 'row end' }, reset, done)));
  document.body.append(dlg);

  const supported = out.supported;
  const baseTitle = toggle.title;
  function paint() {
    toggle.setAttribute('aria-pressed', String(out.on));
    toggle.classList.toggle('on', out.on);
    document.getElementById('mo-label').textContent = `MIDI out: ${out.on ? 'On' : 'Off'}`;
    document.getElementById('mo-led').classList.toggle('on', out.active);
    toggle.title = out.error ?? (out.on ? (out.port ? `MIDI out on: ${out.port.name}` : 'MIDI out is on, but no output is chosen: open MIDI settings') : baseTitle);
    kbBtn.textContent = keys.enabled ? 'Turn off' : 'Turn on';
    kbState.textContent = keys.error ?? (keys.enabled ? (keys.inputs.length ? `On: ${keys.inputs.join(', ')}` : 'On, no keyboard connected') : 'Off');
    outBtn.textContent = out.on ? 'Turn off' : 'Turn on';
    portSel.replaceChildren();
    if (!out.access) portSel.append(h('option', { value: '', text: supported ? 'Turn MIDI out on to list outputs' : 'No Web MIDI in this browser' }));
    else {
      portSel.append(h('option', { value: '', text: out.ports.length ? 'Choose an output…' : 'No MIDI outputs found' }));
      for (const p of out.ports) portSel.append(h('option', { value: p.name, text: p.name }));
      if (out.portName && !out.ports.some((p) => p.name === out.portName)) portSel.append(h('option', { value: out.portName, text: `${out.portName} (not connected)` }));
      portSel.value = out.portName;
    }
    portSel.disabled = !out.access;
    sels.forEach((sel, t) => { sel.value = String(out.channels[t]); });
    delay.value = String(out.delay);
    reset.disabled = out.isDefault;
    kbBtn.disabled = outBtn.disabled = !supported;
  }

  // An output picked by itself when there's just one (or a Circuit of this kind).
  function autoPick() {
    if (out.port || !out.ports.length) return;
    const pick = out.ports.find((p) => p.name.toLowerCase().includes(device.toLowerCase())) ?? (out.ports.length === 1 ? out.ports[0] : null);
    if (pick) out.choosePort(pick.name);
  }

  toggle.addEventListener('click', async () => {
    const want = !out.on;
    await out.setOn(want);
    if (want && out.on) {
      autoPick();
      if (!out.port) { toast(out.ports.length ? 'MIDI out is on: choose an output in MIDI settings.' : 'MIDI out is on, but no MIDI output is connected yet.', 6000); dlg.showModal(); }
      else toast(`MIDI out: ${out.port.name}. Notes go out while a project plays.`, 4000);
    } else if (want && out.error) toast(out.error, 6000);
  });
  gear.addEventListener('click', () => { paint(); dlg.showModal(); });
  outBtn.addEventListener('click', async () => { await out.setOn(!out.on); if (out.on) autoPick(); });
  kbBtn.addEventListener('click', async () => { if (keys.enabled) keyboard.disable(); else await keyboard.enable(); paint(); });
  portSel.addEventListener('change', () => out.choosePort(portSel.value));
  delay.addEventListener('change', () => { const v = Math.max(-200, Math.min(200, Math.round(+delay.value || 0))); out.setDelay(v); });
  reset.addEventListener('click', () => out.reset());
  out.addEventListener('change', paint);
  keys.addEventListener('change', paint);
  paint();

  // Back on if it was on last time and the browser already allows MIDI here (no prompt).
  (async () => {
    if (!out.wasOn || !supported) return;
    try {
      const perm = await navigator.permissions?.query({ name: 'midi', sysex: false });
      if (perm?.state === 'granted') { await out.setOn(true); autoPick(); }
    } catch { /* the permission query is optional */ }
  })();
  return { paint, dialog: dlg };
}
