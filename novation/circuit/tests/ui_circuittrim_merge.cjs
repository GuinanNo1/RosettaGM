// CircuitTrim in a browser: choose projects, play them, add a second pack, order them, save and read back.
// Needs `python3 -m http.server 8765` running in the repo root.
// node tests/ui_circuittrim_merge.cjs <out dir> <pack> <second pack> <pack for the other Circuit>
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
(async () => {
  const [out, one, two, other] = process.argv.slice(2);
  const { loadPack } = await import(path.resolve(__dirname, '../js/pack.js'));
  const browser = await chromium.launch();
  let failed = 0;
  const ok = (c, what) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${what}`); if (!c) failed++; };
  const errors = [];
  const open = async (opts = {}) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2, acceptDownloads: true, ...opts });
    await ctx.addInitScript(() => localStorage.setItem('circuitgm-advanced-circuittrim', '1'));
    // Listen in on whatever reaches the speakers.
    await ctx.addInitScript(() => {
      const connect = AudioNode.prototype.connect;
      AudioNode.prototype.connect = function (to, ...a) {
        if (to instanceof AudioDestinationNode && this.context instanceof AudioContext) { const t = this.context.createAnalyser(); connect.call(this, t); (window.taps ??= []).push(t); }
        return connect.call(this, to, ...a);
      };
    });
    const page = await ctx.newPage();
    page.on('console', (m) => { if (m.type() === 'error' && !/fonts|ERR_/.test(m.text())) errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('http://localhost:8765/novation/circuit/circuittrim/index.html');
    await page.setInputFiles('#file', one);
    await page.waitForSelector('#step-save:not([hidden])');
    return page;
  };
  const pick = async (page) => { await page.selectOption('#keep', 'pick'); await page.waitForSelector('#picker:not([hidden])'); };
  const addPack = async (page, f) => { const n = await page.locator('.pickpack').count(); await page.setInputFiles('#add-file', f); await page.waitForFunction((k) => document.querySelectorAll('.pickpack').length > k, n); };
  const room = (page) => page.$$eval('#pick-room .v', (v) => v.map((x) => x.textContent).join(' | '));
  const order = (page) => page.$$eval('#pick-order li .pname', (v) => v.map((x) => x.value));

  const page = await open();
  ok(await page.isHidden('#picker'), 'opens as before, with every project kept');
  await pick(page);
  const mine = await page.locator('.pick').count(), all = await room(page);
  ok(await page.locator('.pick[aria-pressed="true"]').count() === mine, `all ${mine} projects start chosen, room left: ${all}`);
  // ▶: the player is fetched at the first press; one project at a time; sound really comes out
  const deck = () => page.evaluate(() => performance.getEntriesByType('resource').some((r) => /pw\/project\.js|rd\/rproject\.js/.test(r.name)));
  const on = () => page.$$eval('.hear.on:not(.loading)', (v) => v.map((b) => b.dataset.id));
  const peak = (p, ms = 1500) => p.evaluate(async (t) => { let m = 0; const b = new Float32Array(2048), end = performance.now() + t; while (performance.now() < end) { for (const a of window.taps ?? []) { a.getFloatTimeDomainData(b); for (const x of b) m = Math.max(m, Math.abs(x)); } await new Promise((r) => setTimeout(r, 25)); } return m; }, ms);
  const playing = (p) => p.waitForFunction(() => document.querySelector('.hear.on:not(.loading)'));
  ok(!await deck(), 'no player is loaded with the page');
  const hears = await page.$$eval('#pick-packs .hear', (v) => v.map((b) => b.dataset.id));
  ok(hears.length === mine, 'every project has a ▶');
  const before = await order(page);
  let loudest = 0;
  for (const id of hears.slice(0, 4)) {
    await page.click(`[data-id="${id}"]`); await playing(page);
    const now = await on(), p = await peak(page);
    loudest = Math.max(loudest, p);
    ok(now.length === 2 && now[0] === id && p > 0.01, `${id} plays, on both its buttons: peak ${p.toFixed(2)}`);
  }
  ok((await order(page)).join() === before.join() && await deck(), '▶ leaves the choice as it was');
  await page.click('#pick-order .hear.on'); await page.waitForTimeout(1500);
  ok(!(await on()).length && await peak(page, 500) < loudest / 10, 'pressing it again in the list stops it');
  if (hears.length > 1) {                              // pressed quickly one after the other: only the last plays
    await page.evaluate((ids) => { for (const id of ids) document.querySelector(`[data-id="${id}"]`).click(); }, hears);
    await playing(page);
    const now = await on();
    ok(now[0] === hears.at(-1) && now.length === 2, 'of several quick presses only the last plays');
    await page.click('[data-id="none-0"]'); await page.click('[data-id="all-0"]');
    ok((await on()).join() === now.join(), 'choosing projects leaves it playing');
  } else { await page.click(`[data-id="${hears[0]}"]`); await playing(page); }
  await page.click('.modeswitch'); await page.click('.modeswitch');
  ok(!(await on()).length, 'Simple stops it');
  await page.click('[data-id="none-0"]');
  const none = await room(page);
  ok(none !== all && await page.isDisabled('#save'), `none chosen: ${none}, nothing to save`);
  await page.click('[data-id="all-0"]');
  ok(await room(page) === all, 'All puts them back');
  await page.setInputFiles('#add-file', other);
  await page.waitForFunction(() => /same machine/.test(document.querySelector('#add-status').textContent));
  ok(await page.locator('.pickpack').count() === 1, `the other Circuit's pack is turned away: ${await page.textContent('#add-status')}`);
  await addPack(page, two);
  ok(await room(page) === all, 'a second pack starts with nothing chosen');
  console.log('    ', await page.$$eval('.pickpack:nth-child(2) .need', (v) => v.map((x) => x.textContent).slice(0, 4)));
  await page.click('.pickpack:nth-child(2) .pick');
  const names = await order(page);
  ok(names.length === mine + 1 && await room(page) !== all, `its project is added: ${await room(page)}`);
  await page.click(`[data-id="move-1-${mine}"]`);
  const onArrow = await page.evaluate(() => document.activeElement?.dataset.id?.startsWith('move'));
  await page.fill('[data-id="name-0"]', 'Renamed one'); await page.press('[data-id="name-0"]', 'Enter');
  ok(await page.evaluate(() => document.activeElement?.dataset.id === 'name-1') && /was /.test(await page.textContent('#pick-order li .sub')), `a name can be typed, Enter goes to the next: ${await page.textContent('#pick-order li .sub')}`);
  names[0] = 'Renamed one'; if (mine === 1) names[1] = names[0], names[0] = (await order(page))[1];
  const moved = await order(page);
  ok(moved[mine - 1] === names[mine] && moved[mine] === names[mine - 1], 'the arrow moves it up');
  ok(onArrow, 'and keeps the focus on an arrow');
  const save = async (p) => { const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#save')]); const f = path.join(out, dl.suggestedFilename()); await dl.saveAs(f); return f; };
  await page.fill('#name', 'Both packs');
  const file = await save(page);
  await page.waitForFunction(() => /Saved/.test(document.querySelector('#save-status').textContent));
  console.log('    ', await page.textContent('#save-status'));
  const b = fs.readFileSync(file), m = await loadPack(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), file);
  ok(/Both packs merged\./.test(file) && m.name === 'Both packs' && m.projects.filter((p) => !p.empty).map((p) => p.name).join() === moved.join() && m.projects[0].project.name === 'Renamed one', `the file holds ${moved.join(', ')}`);
  await page.click('.modeswitch');
  ok(await page.isHidden('#picker') && await page.isEnabled('#save') && await page.isVisible('#pick-simple') && (await page.textContent('#pick-simple')).includes(`${mine + 1} projects from 2 packs`), 'Simple hides the picker, says so, and still saves the choice');
  await page.click('.modeswitch');
  await page.screenshot({ path: `${out}/circuittrim-merge-light.png`, fullPage: true });
  // Dropped beside the boxes: joins. Remove pack takes its projects out.
  await page.evaluate(async ([data, name]) => {
    const dt = new DataTransfer(); dt.items.add(new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name));
    document.body.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
  }, [fs.readFileSync(two).toString('base64'), path.basename(two)]);
  await page.waitForFunction(() => document.querySelectorAll('.pickpack').length === 3);
  ok(await page.$eval('#drop', (d) => d.classList.contains('done')), 'a pack dropped beside the boxes joins the others, and the first stays loaded');
  ok(/Adds no samples/.test(await page.textContent('.pickpack:nth-child(3) .pick .need')), 'the same project again adds no samples');
  await page.click('.pickpack:nth-child(3) .hear'); await playing(page);
  ok((await on())[0].startsWith('hear-2-') && await peak(page) > 0.01, "the added pack's project plays");
  await page.click('[data-id="remove-2"]');
  ok(!(await on()).length, 'removing its pack stops it');
  await page.click('.pickpack:nth-child(2) .hear'); await playing(page); await page.click('[data-id="remove-1"]');
  ok((await order(page)).length === mine && await room(page) === all, 'removing the packs takes their projects out');
  await page.selectOption('#keep', 'all');
  ok(await page.isHidden('#picker') && await page.isVisible('#projects') && await page.textContent('#save') === 'Download trimmed pack', 'Keep: every project is as before');
  // The button, from the start
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#merge')]);
  await chooser.setFiles(two);
  await page.waitForFunction(() => document.querySelectorAll('.pickpack').length === 2);
  ok(await page.inputValue('#keep') === 'pick', 'Merge with another pack… opens the file box and the picker');
  // Too much: the limit lowered in the page
  await page.evaluate(async () => { const src = performance.getEntriesByType('resource').map((r) => r.name).find((n) => /packmerge\.js/.test(n)); const { LIMITS } = await import(src); for (const l of Object.values(LIMITS)) l.seconds = 4; });
  await page.click('.pickpack:nth-child(2) .pick');
  ok(await page.isDisabled('#save') && await page.isVisible('#pick-out') && /over/.test(await room(page)), `over the limit: ${await room(page)}; ${(await page.textContent('#pick-out')).slice(0, 110)}`);
  await page.screenshot({ path: `${out}/circuittrim-merge-over.png`, fullPage: true });
  // Another first pack starts again
  await page.setInputFiles('#file', two);
  await page.waitForSelector('#projects tbody tr');
  ok(await page.isHidden('#picker') && await page.inputValue('#keep') === 'all', 'loading another pack in step 1 starts again');

  const dark = await open({ colorScheme: 'dark' });
  await pick(dark); await addPack(dark, two); await dark.click('.pickpack:nth-child(2) .pick'); await dark.click('.pickpack:nth-child(2) .hear'); await playing(dark);
  await dark.screenshot({ path: `${out}/circuittrim-merge-dark.png`, fullPage: true });
  const phone = await open({ viewport: { width: 390, height: 844 }, isMobile: true });
  await pick(phone); await addPack(phone, two); await phone.click('.pickpack:nth-child(2) .pick');
  ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'fits a phone');
  await phone.screenshot({ path: `${out}/circuittrim-merge-phone.png`, fullPage: true });
  ok(!errors.length, `no page errors ${errors.join(' | ')}`);
  await browser.close();
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
