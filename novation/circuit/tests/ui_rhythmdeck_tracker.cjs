// RhythmDECK 0.7 Tracker view in a real browser: the click rule (click empty = add, click a hit =
// play + choose, double-click = remove, Shift-click = micro steps), micro dots, the wheel over a value,
// ↑↓ step / ←→ track, Enter and Delete, undo, the mini grid, the inspector; screenshots light and dark.
// Needs `python3 -m http.server 8765` running in the repo root.
// node tests/ui_rhythmdeck_tracker.cjs [out dir]
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const out = process.argv[2] || '/tmp/rhythmdeck-tracker';
fs.mkdirSync(out, { recursive: true });
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };

(async () => {
  const b = await chromium.launch();
  for (const scheme of ['light', 'dark']) {
    const ctx = await b.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2, colorScheme: scheme });
    const p = await ctx.newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto('http://localhost:8765/novation/circuit/rhythmdeck/');
    await p.waitForFunction(() => window.rhythmdeck?.proj.loaded, null, { timeout: 20000 });
    const raw = (t, k) => p.evaluate(([t, k]) => ({ ...rhythmdeck.proj.raw(t, 0).steps[k] }), [t, k]);
    const row = (k) => `.roll .rt-row[data-k="${k}"]`;
    const key = async (k, n = 1) => { for (let i = 0; i < n; i++) await p.keyboard.press(k); };

    await p.click('.rollbtn[data-mode=tracker]');
    check(await p.isVisible('.roll .rtrk'), 'Tracker view shown');
    check(await p.isHidden('.roll .lane') && await p.isHidden('.roll .roll-scroll'), 'lane and grid hidden');
    check(await p.locator('.roll .rt-row:not(.rt-head)').count() === 16, '16 rows');
    check(await p.locator('.roll .rt-mc').count() === 128, 'mini grid 8 x 16');

    // click empty = add, click hit = choose, double-click = remove
    await p.click(row(0));
    check(!!(await raw(0, 0)).mask, 'click on an empty row adds a hit');
    await p.waitForTimeout(450);
    await p.click(row(4)); await p.waitForTimeout(450);
    await p.click(row(0));
    check(!!(await raw(0, 0)).mask && await p.locator(`${row(0)}.chosen`).count() === 1, 'click on a hit keeps it and chooses it');
    await p.click(row(4), { clickCount: 2 });
    check(!(await raw(0, 4)).mask, 'double-click removes the hit');
    await p.waitForTimeout(450);

    // Shift-click: micro box; micro dots
    await p.click(row(0), { modifiers: ['Shift'] });
    check(await p.isVisible('.roll .micropop'), 'Shift-click opens the micro steps box');
    await key('Escape');
    await p.click(`${row(0)} .rt-micro i[data-m="3"]`);
    check((await raw(0, 0)).mask === 9, 'micro dot 4 adds that sixth (mask 9)');

    // wheel
    const v0 = (await raw(0, 0)).velocity;
    await p.locator(`${row(0)} .rt-velocity`).hover();
    await p.mouse.wheel(0, -100);
    check((await raw(0, 0)).velocity === v0 + 1, `wheel over Vel: up one (${v0 + 1})`);
    await p.locator(`${row(0)} .rt-note`).hover();
    await p.mouse.wheel(0, -100);
    check((await raw(0, 0)).note === 73, 'wheel over Note: C#4');
    await p.locator(`${row(0)} .rt-gate`).hover();
    await p.mouse.wheel(0, -100);
    check((await raw(0, 0)).gate === 12, 'wheel over Gate: 2 steps');
    await p.locator(`${row(0)} .rt-probability`).hover();
    await p.mouse.wheel(0, 100);
    check((await raw(0, 0)).probability === 6, 'wheel over Prob: 87.5%');

    // keys: ↓ step, Enter, → track, Delete, undo
    await key('ArrowDown', 2); await key('Enter');
    check(!!(await raw(0, 2)).mask, '↓↓ Enter adds on step 3');
    await key('ArrowRight');
    check(await p.evaluate(() => document.querySelector('.roll .rg-insp .ri-trk')?.textContent) === 'Track 2', '→ chooses track 2');
    await key('Enter');
    check(!!(await raw(1, 2)).mask, 'Enter adds on track 2 step 3');
    await key('Delete');
    check(!(await raw(1, 2)).mask, 'Delete removes it');
    await key('Control+z');
    check(!!(await raw(1, 2)).mask, 'Ctrl+Z brings it back');
    await key('ArrowLeft');

    // inspector and mini grid
    await key('ArrowUp', 2);
    const i = p.locator('.roll .rg-insp [data-f="velocity"]'); await i.fill('90'); await i.press('Enter');
    check((await raw(0, 0)).velocity === 90 && (await p.textContent(`${row(0)} .rt-velocity`)) === '90', 'inspector edits show in the row (90)');
    await p.locator('.roll .rg-insp [data-f="lock:lp"]').fill('84'); await p.locator('.roll .rg-insp [data-f="lock:lp"]').press('Enter');
    check(/^LP /.test(await p.textContent(`${row(0)} .rt-locks`)), 'Locks column lists the LP knob');
    for (const [t, k] of [[2, 2], [3, 6], [4, 0], [4, 8], [5, 10], [6, 4], [7, 12], [1, 4], [1, 8], [1, 12]]) await p.evaluate(([t, k]) => rhythmdeck.proj.toggleHit(t, 0, k, rhythmdeck.proj.defaultSample(t), 100), [t, k]);
    await p.click('.roll .rt-mc[data-t="1"][data-k="8"]');
    check(await p.evaluate(() => document.querySelector('.roll .rg-insp .ri-trk')?.textContent) === 'Track 2', 'mini grid click chooses track 2');
    check(await p.locator(`${row(8)}.chosen.on`).count() === 1, 'and its step 9');
    // 0.7.1: a 32-step pattern fits at 100%; the wheel only edits the chosen row
    await p.click('.roll .rt-ml[data-t="0"]');
    await p.evaluate(() => { const s = rhythmdeck.proj.raw(0, 0).settings; s.playbackEnd = 31; rhythmdeck.proj.edit(); });
    await p.waitForTimeout(200);
    check(await p.locator('.roll .rt-row:not(.rt-head)').count() === 32, '32 rows for a 32-step pattern');
    check(await p.evaluate(() => { const w = document.querySelector('.roll .rt-wrap'); const r = document.querySelector('.roll .rt-row[data-k="15"]'); return r.getBoundingClientRect().bottom <= w.getBoundingClientRect().bottom + 1; }), 'steps 1-16 in view at 100% (17-32 scroll, as the hardware\'s pages)');
    check(await p.evaluate(() => { const pads = document.querySelector('.panel-hint'); return document.querySelector('.roll').offsetHeight < 420; }), 'the tracker keeps the panel at about the pads\' height');
    await p.screenshot({ path: path.join(out, `rhythmdeck-0.7.2-tracker-32-${scheme}.png`) });
    const vOther = (await raw(0, 2)).velocity;
    await p.locator(`${row(2)} .rt-velocity`).hover(); await p.mouse.wheel(0, -100);
    check((await raw(0, 2)).velocity === vOther, 'wheel over a row that isn\'t chosen changes nothing');
    await p.click('.roll .rg-zin'); await p.click('.roll .rg-zin');
    await p.evaluate(() => { document.querySelector('.roll .rt-wrap').scrollTop = 0; document.activeElement?.blur(); });
    await p.keyboard.press(' ');
    await p.waitForFunction(() => document.querySelector('.roll .rt-row.play[data-k="28"], .roll .rt-row.play[data-k="29"], .roll .rt-row.play[data-k="30"], .roll .rt-row.play[data-k="31"]'), null, { timeout: 15000 }).catch(() => {});
    check(await p.evaluate(() => { const w = document.querySelector('.roll .rt-wrap'), r = document.querySelector('.roll .rt-row.play'); if (!r) return false; const a = r.getBoundingClientRect(), b = w.getBoundingClientRect(); return w.scrollTop > 0 && a.top >= b.top - 1 && a.bottom <= b.bottom + 1; }), 'zoomed in, the list follows the play head to the end');
    await p.keyboard.press(' ');
    await p.click('.roll .rg-zfit');
    await p.evaluate(() => { const s = rhythmdeck.proj.raw(0, 0).settings; s.playbackEnd = 15; rhythmdeck.proj.edit(); });

    await p.click(row(6)); await p.waitForTimeout(450); await p.click(row(0));
    await p.screenshot({ path: path.join(out, `rhythmdeck-0.7.2-tracker-${scheme}.png`) });
    await p.click('.rollbtn[data-mode=tracker]');
    check(await p.isHidden('.roll.rgrid'), 'Pads goes back');
    check(!errors.length, `no page errors ${errors.join(' | ')}`);
    await ctx.close();
  }
  await b.close();
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
