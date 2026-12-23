// RhythmDECK 0.7.5: in Sample and Note views the step shown in the box under the LCD has a ring on
// its pad, and ←→ choose the step, also after a visit to the drum grid / piano roll / tracker.
// Needs `python3 -m http.server 8765` running in the repo root.
// node tests/ui_rhythmdeck_padsel.cjs [out dir]
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const out = process.argv[2] || '/tmp/rhythmdeck-padsel';
fs.mkdirSync(out, { recursive: true });
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };

(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2 })).newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto('http://localhost:8765/novation/circuit/rhythmdeck/');
  await p.waitForFunction(() => window.rhythmdeck?.proj.loaded, null, { timeout: 20000 });
  const ring = () => p.evaluate(() => [...document.querySelectorAll('.pad.step')].findIndex((d) => d.classList.contains('cursel')));
  const box = () => p.evaluate(() => +document.querySelector('.padinsp [data-f="step"]')?.value);
  for (const view of ['note', 'sample']) {
    await p.click(`[data-view="${view}"]`);
    await p.evaluate(() => document.activeElement?.blur());
    const k0 = await box();
    check((await ring()) === k0 - 1, `${view}: ring on the box's step (${k0})`);
    await p.keyboard.press('ArrowRight'); await p.keyboard.press('ArrowRight');
    check((await box()) === k0 + 2 && (await ring()) === k0 + 1, `${view}: → → moves the box and the ring (${await box()})`);
    await p.click('.padinsp .ri-prev');
    check((await box()) === k0 + 1 && (await ring()) === k0, `${view}: ◀ in the box moves the ring`);
    if (view === 'note') await p.screenshot({ path: path.join(out, 'rhythmdeck-0.7.5-note-ring.png') });
    for (const m of ['grid', 'tracker']) { await p.click(`.rollbtn[data-mode=${m}]`); await p.click(`.rollbtn[data-mode=${m}]`); }
    await p.keyboard.press('ArrowRight');
    check((await box()) === k0 + 2, `${view}: → still works after the drum grid and tracker`);
  }
  // Track buttons keep the grids and the waveform editor open.
  for (const m of ['grid', 'piano', 'tracker', 'wave']) {
    await p.click(`.rollbtn[data-mode=${m}]`);
    for (const t of [3, 0]) {
      await p.click(`.trk[data-track="${t}"]`);
      check((await p.innerText(`.rollbtn[data-mode=${m}]`)) === 'Pads' && (await p.getAttribute(`.trk[data-track="${t}"]`, 'aria-pressed')) === 'true', `${m}: track ${t + 1}'s button stays in the view (${await p.innerText('.panel-lcd')})`);
    }
  }
  check(!errors.length, `no page errors ${errors.join(' | ')}`);
  await b.close();
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
