// CircuitTrim's project picker (Advanced, Keep: "Chosen projects"): click projects of one or more
// packs in or out, see the room they take, and put them in order. The sums and the new pack are
// js/packmerge.js; the page around it is js/circuittrim.js.
import { loadPack } from './pack.js?v=20261227m';
import { readSounds, planMerge, addsTo, projectNeeds, chosenName, typedName, PROJECT_SLOTS } from './packmerge.js?v=20261227n';
import { setupPreview } from './circuittrim-play.js?v=20261229br';
import { PROJECT_COLOURS } from './convert.js';

const PLAY = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 1l9 5-9 5z"/></svg>';
const STOP = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 2h8v8H2z"/></svg>';

/** $: getElementById; el: element maker; changed(): called after every change of the choice. */
export function setupPicker({ $, el, setStatus, changed }) {
  let packs = [], chosen = [], plan = null, on = false, round = 0, ready = null;
  const projName = (p) => p.name || `Project ${p.slot + 1}`;
  const newName = (c) => chosenName(c) || `Project ${c.slot + 1}`;
  const bpm = (p) => (p.project?.tempo ? `${p.project.tempo} BPM` : '');
  const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const secs = (n) => (n > 0 && n < 0.05 ? 'under 0.1 s' : `${n.toFixed(1)} s`);
  const isIn = (pack, slot) => chosen.some((c) => c.pack === pack && c.slot === slot);
  const usable = (pack) => pack.projects.filter((p) => !p.empty && !p.error);
  const packName = (pack) => pack.name || pack.fileName || 'Pack';
  const chip = (p, text) => {
    const c = PROJECT_COLOURS[p.project?.color]?.[1], s = el('span', { class: 'pn', text: String(text) });
    if (c) s.style.setProperty('--pc', `rgb(${c.join(',')})`);
    return s;
  };

  // ▶ on a project: the same project's buttons (in its pack and in the new pack) change together.
  const heard = new WeakMap();    // button -> { pack, slot, name }
  const preview = setupPreview({
    changed: () => { for (const b of $('picker').querySelectorAll('.hear')) showHear(b); },
    failed: (message, pack, slot) => setStatus('add-status', `${projName(pack.projects[slot])} could not be played: ${message}`, true),
  });
  function showHear(b) {
    const { pack, slot, name } = heard.get(b), state = preview.state(pack, slot);
    b.classList.toggle('on', !!state);
    b.classList.toggle('loading', state === 'loading');
    b.innerHTML = state ? STOP : PLAY;
    b.title = state ? 'Stop' : 'Play this project';
    b.setAttribute('aria-label', `${state ? 'Stop' : 'Play'} ${name}`);
  }
  function hearButton(pack, slot, name, id) {
    const b = el('button', { type: 'button', class: 'playbtn hear', 'data-id': id, onclick: () => { setStatus('add-status', ''); preview.toggle(pack, slot); } });
    heard.set(b, { pack, slot, name });
    showHear(b);
    return b;
  }

  function update(focus = null) {
    plan = planMerge(packs, chosen);
    showPacks();
    showRoom();
    showOrder();
    if (focus) $('picker').querySelector(focus)?.focus();
    changed();
  }

  function toggle(pack, slot) {
    if (isIn(pack, slot)) chosen = chosen.filter((c) => c.pack !== pack || c.slot !== slot);
    else if (chosen.length < PROJECT_SLOTS) chosen.push({ pack, slot });
    update(`[data-id="${packs.indexOf(pack)}-${slot}"]`);
  }

  function showPacks() {
    $('pick-packs').replaceChildren(...packs.map((pack, n) => {
      const list = pack.projects.filter((p) => !p.empty || p.error), all = usable(pack), mine = chosen.filter((c) => c.pack === pack).length;
      const tool = (text, id, off, act) => el('button', { type: 'button', class: 'btn small', 'data-id': `${id}-${n}`, disabled: off, onclick: act, 'aria-label': `${text}: ${packName(pack)}` }, text);
      return el('div', { class: 'pickpack' },
        el('div', { class: 'pickhead' },
          el('h3', { class: 'subhead', text: packName(pack) }),
          el('span', { class: 'sub', text: `${mine} of ${plural(all.length, 'project')} chosen` }),
          el('span', { class: 'picktools' },
            tool('All', 'all', mine === all.length || chosen.length >= PROJECT_SLOTS, () => {
              for (const p of all) if (!isIn(pack, p.slot) && chosen.length < PROJECT_SLOTS) chosen.push({ pack, slot: p.slot });
              update(`[data-id="none-${n}"]`);
            }),
            tool('None', 'none', !mine, () => { chosen = chosen.filter((c) => c.pack !== pack); update(`[data-id="all-${n}"]`); }),
            n ? tool('Remove pack', 'remove', false, () => { if (preview.pack === pack) preview.stop(); packs.splice(n, 1); chosen = chosen.filter((c) => c.pack !== pack); update('#add-file'); }) : null)),
        el('div', { class: 'picks' }, ...list.map((p) => el('div', { class: 'pickcell' }, projectButton(pack, p, n), p.error ? null : hearButton(pack, p.slot, projName(p), `hear-${n}-${p.slot}`)))));
    }));
  }

  function projectButton(pack, p, n) {
    if (p.error) return el('button', { type: 'button', class: 'pick', disabled: true }, chip(p, p.slot + 1), el('b', { text: projName(p) }), el('span', { class: 'need tight', text: "Can't be read" }));
    const inside = isIn(pack, p.slot), need = projectNeeds(pack, p.slot), add = inside ? null : addsTo(plan, pack, p.slot);
    const text = inside ? `Chosen: ${plural(need.samples.length, 'sample')}, ${secs(need.seconds)}`
      : add.samples ? `Adds ${plural(add.samples, 'sample')}, ${secs(add.seconds)}${add.tight ? ": doesn't fit" : ''}` : `Adds no samples${add.tight ? ", but doesn't fit" : ''}`;
    const names = need.samples.map((i) => `${i + 1}. ${pack.samples[i].name || '(no name)'}`).join('\n');
    return el('button', { type: 'button', class: 'pick', 'data-id': `${n}-${p.slot}`, 'aria-pressed': String(inside), title: `${bpm(p)}\nSamples it uses:\n${names || 'none'}`,
      disabled: !inside && chosen.length >= PROJECT_SLOTS, onclick: () => toggle(pack, p.slot) },
    chip(p, p.slot + 1), el('b', { text: projName(p) }), el('span', { class: `need${add?.tight ? ' tight' : ''}`, text }));
  }

  function showRoom() {
    const { limit, seconds, slots } = plan, label = plan.first.info.label;   // Circuit Tracks / Circuit Rhythm
    const row = (title, used, max, show) => {
      const left = max - used, over = left < 0;
      return el('div', { class: `room${over ? ' over' : ''}` },
        el('div', { class: 'k', text: title }), el('div', { class: 'v', text: over ? `${show(-left)} over` : `${show(left)} left` }),
        el('div', { class: 'bar', role: 'meter', 'aria-label': title, 'aria-valuemin': 0, 'aria-valuemax': max, 'aria-valuenow': Math.min(used, max).toFixed(1) }, (() => { const i = el('i'); i.style.width = `${Math.min(100, (used / max) * 100)}%`; return i; })()),
        el('div', { class: 'sub', text: `${used === Math.round(used) ? used : used.toFixed(1)} of ${show(max)} used on the ${label}` }));
    };
    $('pick-room').replaceChildren(row('Sample time', seconds, limit.seconds, (n) => `${n.toFixed(1)} s`), row('Sample slots', slots, limit.slots, (n) => String(n)));
    const why = $('pick-out');
    why.hidden = !plan.out.length;
    if (plan.out.length) {
      const users = (s) => [...s.users].map((k) => newName(chosen[k]));
      why.replaceChildren(el('b', { text: `${plural(plan.out.length, "sample doesn't", "samples don't")} fit. Take a project out to make room.` }),
        el('ul', {}, ...plan.out.map((s) => el('li', { text: `${s.name || '(no name)'}, ${secs(s.seconds)}: ${[...new Set(users(s))].join(', ')}` }))));
    }
  }

  function move(k, by) {
    [chosen[k], chosen[k + by]] = [chosen[k + by], chosen[k]];
    const at = k + by, dir = (by < 0 && at === 0) ? 1 : (by > 0 && at === chosen.length - 1) ? -1 : by;
    update(`[data-id="move${dir}-${at}"]`);
  }

  function showOrder() {
    $('pick-order').replaceChildren(...chosen.map((c, k) => {
      const { pack, slot } = c, p = pack.projects[slot];
      // Typing renames; leaving the box empty gives the project its own name back.
      const box = el('input', { class: 'pname', value: chosenName(c), placeholder: projName(p), maxlength: 16, autocomplete: 'off', spellcheck: 'false', 'data-id': `name-${k}`, 'aria-label': `Name of project ${k + 1}`, title: 'Click to rename. Up to 16 characters, as Components allows',
        oninput: () => { c.name = box.value; from(); },
        onchange: () => { c.name = typedName(box.value); if (c.name === p.name.trim()) c.name = ''; box.value = chosenName(c); from(); showRoom(); changed(); },
        onkeydown: (e) => { if (e.key === 'Enter') { box.blur(); $('pick-order').querySelector(`[data-id="name-${k + 1}"]`)?.select(); } } });
      const sub = el('span', { class: 'sub' });
      const from = () => { sub.textContent = [packs.length > 1 && packName(pack), `project ${slot + 1}`, typedName(c.name) && c.name !== p.name.trim() && `was ${projName(p)}`, bpm(p)].filter(Boolean).join(', '); };
      from();
      const tool = (text, label, id, off, act) => el('button', { type: 'button', 'data-id': `${id}-${k}`, title: label, 'aria-label': `${label}: ${newName(c)}`, disabled: off, onclick: act }, text);
      return el('li', {}, chip(p, k + 1),
        el('div', { class: 'what' }, box, sub),
        hearButton(pack, slot, newName(c), `hearnew-${k}`),
        el('div', { class: 'tools' },
          tool('↑', 'Move up', 'move-1', k === 0, () => move(k, -1)),
          tool('↓', 'Move down', 'move1', k === chosen.length - 1, () => move(k, 1)),
          tool('✕', 'Take out', 'out', false, () => { chosen.splice(k, 1); update(chosen.length ? `[data-id="out-${Math.min(k, chosen.length - 1)}"]` : '#add-file'); })));
    }));
    $('pick-order-head').textContent = `${plural(chosen.length, 'project')} in the new pack`;
    $('pick-order-hint').textContent = chosen.length ? 'Click a name to change it.' : 'Click a project above to put it in.';
  }

  async function add(file) {
    const mine = round;
    await ready;
    if (mine !== round) return;
    setStatus('add-status', `Reading ${file.name}…`);
    try {
      const pack = await loadPack(await file.arrayBuffer(), file.name);
      if (pack.product !== packs[0].product) throw new Error(`${file.name} is a ${pack.info.label} pack. This one is for the ${packs[0].info.label}, and packs can only be merged with others for the same machine.`);
      if (!usable(pack).length) throw new Error(`${file.name} has no projects with notes in them.`);
      await readSounds(pack);
      if (mine !== round) return;                       // (another first pack was loaded meanwhile)
      pack.fileName = file.name;
      packs.push(pack);
    } catch (err) {
      if (mine === round) setStatus('add-status', err.message, true);
      return;
    }
    setStatus('add-status', '');
    update(`[data-id="all-${packs.length - 1}"]`);
  }

  const drop = $('add-drop');
  $('add-file').addEventListener('change', (e) => { if (e.target.files[0]) add(e.target.files[0]); e.target.value = ''; });
  for (const ev of ['dragenter', 'dragover']) drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); });
  for (const ev of ['dragleave', 'drop']) drop.addEventListener(ev, () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) add(f); });

  $('advanced').addEventListener('change', () => preview.stop());   // Simple hides the ▶ buttons

  return {
    /** Start with every project of the loaded pack chosen (or `slots`). Resolves false if another pack came in between. */
    async start(pack, slots = null) {
      const mine = ++round;
      setStatus('add-status', '');
      await (ready = readSounds(pack));
      if (mine !== round) return false;
      preview.stop();
      packs = [pack];
      $('add-label').textContent = `Add another ${pack.info.label} pack: drop it here, or `;
      chosen = usable(pack).filter((p) => !slots || slots.includes(p.slot)).slice(0, PROJECT_SLOTS).map((p) => ({ pack, slot: p.slot }));
      on = true;
      $('picker').hidden = false;
      update();
      return true;
    },
    stop() { preview.stop(); round++; on = false; packs = []; chosen = []; plan = null; $('picker').hidden = true; },
    get on() { return on; },
    get plan() { return plan; },
    get packs() { return packs; },
    add,
  };
}
