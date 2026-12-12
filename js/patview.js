// Pattern views shared by MIDI2SH4d and MIDI2t8: a view switch ("Edit single pattern" /
// "View all patterns", the second shown in Advanced only) and the pattern select as two pickers
// that change independently: bank (or group), then number within it.

// Two pickers over the slots being written (0-based, `per` slots per bank). Returns
// { slot(), set(slots), select(slot) }; onChange(slot) when either picker changes.
export function patternPicker(bankSel, numSel, onChange, per = 16) {
  let slots = [];
  const fillNums = (keep) => {
    const b = +bankSel.value;
    const nums = slots.filter((x) => Math.floor(x / per) === b).map((x) => x % per);
    numSel.innerHTML = nums.map((n) => `<option value="${n}"${n === keep ? ' selected' : ''}>${String(n + 1).padStart(2, '0')}</option>`).join('');
  };
  const api = {
    slot: () => (slots.length ? +bankSel.value * per + +numSel.value : -1),
    set(list) {
      const was = api.slot();
      slots = list;
      const banks = [...new Set(list.map((x) => Math.floor(x / per)))];
      const keep = list.includes(was) ? was : list[0] ?? 0;
      bankSel.innerHTML = banks.map((b) => `<option value="${b}"${b === Math.floor(keep / per) ? ' selected' : ''}>${b + 1}</option>`).join('');
      fillNums(keep % per);
    },
    select(slot) { if (!slots.includes(slot)) return; bankSel.value = String(Math.floor(slot / per)); fillNums(slot % per); onChange(slot); },
  };
  bankSel.addEventListener('change', () => { fillNums(-1); onChange(api.slot()); });
  numSel.addEventListener('change', () => onChange(api.slot()));
  return api;
}

// View switch: buttons with data-view inside `bar`, panes with data-pane. In simple mode
// (html.simple) the Advanced-only view is hidden by CSS, so the single-pattern view is forced.
export function viewSwitch(bar, onChange) {
  const panes = () => document.querySelectorAll(`[data-pane]`);
  let view = 'edit';
  const show = (v) => {
    view = v;
    bar.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === v)));
    panes().forEach((p) => { p.hidden = p.dataset.pane !== v; });
    onChange?.(v);
  };
  bar.addEventListener('click', (ev) => { const b = ev.target.closest('[data-view]'); if (b && b.dataset.view !== view) show(b.dataset.view); });
  // Leaving Advanced while "all" is showing falls back to the editor.
  new MutationObserver(() => { if (document.documentElement.classList.contains('simple') && view !== 'edit') show('edit'); })
    .observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  show(document.documentElement.classList.contains('simple') ? 'edit' : view);
  return { get view() { return view; }, show };
}

// Follow the pattern that is playing (Ian, 12 Dec 2026). Call at(index, slot, card) on every
// step; it acts only when the pattern changes. In "View all patterns" it scrolls that pattern's
// card into view, unless the whole list is off screen (the user scrolled away on purpose); in
// "Edit single pattern" it moves the pickers to it. reset() when playback stops.
export function patternFollower(views, picker) {
  let last = -1;
  const smooth = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
  return {
    at(i, slot, card) {
      if (i === last) return;
      last = i;
      if (views.view === 'all') {
        const box = card?.parentElement?.getBoundingClientRect();
        if (box && box.bottom > 0 && box.top < innerHeight) card.scrollIntoView({ block: 'nearest', behavior: smooth() });
      } else if (picker.slot() !== slot) picker.select(slot);
    },
    reset() { last = -1; },
  };
}

// "First pattern" as two pickers (Ian, 12 Dec 2026): bank (or group), then number within it.
// fill(labels, first): labels[i] is the text after the number for slot i ('' for none).
// value: the slot (0-based). onChange() when either picker changes.
export function startPicker(bankSel, numSel, onChange, per = 16) {
  let labels = [];
  const fillNums = (keep) => {
    const b = +bankSel.value;
    numSel.innerHTML = Array.from({ length: per }, (_, n) => {
      const t = labels[b * per + n];
      return `<option value="${n}"${n === keep ? ' selected' : ''}>${String(n + 1).padStart(2, '0')}${t ? ' ' + t : ''}</option>`;
    }).join('');
  };
  const api = {
    get value() { return +bankSel.value * per + +numSel.value; },
    fill(list, first = 0) {
      labels = list;
      bankSel.innerHTML = Array.from({ length: Math.ceil(list.length / per) }, (_, b) => `<option value="${b}">${b + 1}</option>`).join('');
      bankSel.value = String(Math.floor(first / per)); fillNums(first % per);
    },
  };
  bankSel.addEventListener('change', () => { fillNums(+numSel.value); onChange(); });
  numSel.addEventListener('change', onChange);
  return api;
}
