// Circuit2Circuit in a browser, with real renders (TracksDECK's engine, OfflineAudioContext):
// Voodoo DL project 1 in simple mode (octave coverage), preview, download; Advanced: per-patch
// coverage and the mono line; Golden HuntrixDL project 33 per patch. Totals are printed next to
// the prototype's (claude/plan-circuit2circuit.md), which used the same trimming.
// Needs `python3 -m http.server 8765` in the repo root.
// NODE_PATH=/opt/npm-tools/node_modules node tests/ui_c2c.cjs <shots dir> <Voodoo DL pack> <Golden HuntrixDL pack>
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const [shots, voodoo, golden] = process.argv.slice(2);
  fs.mkdirSync(shots, { recursive: true });
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const errors = [];
  let fails = 0;
  const ok = (c, m) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) fails++; };
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error' && !/fonts\.g/.test(m.text()) && !/ERR_/.test(m.text())) errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://localhost:8765/novation/circuit/circuit2circuit/index.html');
  await page.waitForFunction(() => document.querySelector('#base-status').textContent.startsWith('Ready'), null, { timeout: 30000 });
  ok((await page.textContent('#version')) === 'v0.9', `version ${await page.textContent('#version')}`);
  ok(await page.evaluate(() => document.documentElement.classList.contains('simple')), 'starts in simple mode');
  ok(await page.isEnabled('input[name=direction][value=rhythm-tracks]') && await page.isChecked('input[name=direction][value=tracks-rhythm]'), 'Rhythm → Tracks offered, Tracks → Rhythm selected');

  const ready = async () => page.waitForFunction(() => /ready\.|didn't fit|still over/.test(document.querySelector('#render-status').textContent) && !document.querySelector('#meter').hidden, null, { timeout: 240000 });
  const totals = async () => {
    const t = await page.textContent('#meter-text');
    return { text: t.replace(/\s+/g, ' '), total: Number(/([\d.]+) s of/.exec(t)?.[1]) };
  };
  const renders = () => page.$$eval('#renders tbody tr [data-render]', (r) => r.length);

  // ---- Voodoo DL, simple mode (one render per octave)
  await page.setInputFiles('#file', voodoo);
  await page.waitForSelector('#step-arrange:not([hidden]) .grid .col');
  await ready();
  let t = await totals();
  ok(await renders() === 5, `Voodoo octave: ${await renders()} renders (expected 5)`);
  console.log(`  ${t.text} (prototype: 68.6 s)`);
  ok(t.total > 50 && t.total < 228.1, `Voodoo octave total ${t.total} s`);
  console.log('  renders:', (await page.$$eval('#renders tbody tr', (r) => r.map((x) => x.innerText.replace(/\s+/g, ' ').trim()))).join(' | '));
  ok(!(await page.isDisabled('#build')), 'build enabled');
  await page.screenshot({ path: `${shots}/c2c-simple.png`, fullPage: true });
  await page.click('#play');
  await page.waitForFunction(() => document.querySelector('#play').textContent === 'Stop', null, { timeout: 30000 });
  await page.waitForTimeout(2000);
  ok((await page.textContent('#time')) !== '0:00', `preview clock ${await page.textContent('#time')}`);
  await page.click('#play');
  await page.click('#renders [data-render]');
  await page.waitForTimeout(300);
  ok(await page.$eval('#renders [data-render]', (b) => b.classList.contains('on')), 'render audition plays');
  await page.click('#renders [data-render]');
  let [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('#build')]);
  let p = `${shots}/c2c-voodoo-octave.circuitrhythmpack`;
  await dl.saveAs(p);
  ok(fs.statSync(p).size > 1e5, `download ${fs.statSync(p).size} bytes: ${await page.textContent('#build-status')}`);

  // ---- Advanced: per patch, then the mono line
  await page.click('label.modeswitch');
  ok(await page.isVisible('#coverage'), 'Advanced shows the coverage choice');
  await page.selectOption('#coverage', 'pitchvel');
  await page.waitForTimeout(200);
  await ready();
  ok(await renders() === 29, `Voodoo pitch, velocity and length: ${await renders()} renders (expected 29)`);
  console.log('  renders:', (await page.$$eval('#renders tbody tr', (r) => r.slice(0, 4).map((x) => x.innerText.replace(/\s+/g, ' ').trim()))).join(' | '));
  await page.selectOption('#coverage', 'patch');
  await page.waitForTimeout(200);
  await ready();
  t = await totals();
  ok(await renders() === 2, `Voodoo patch: ${await renders()} renders (expected 2)`);
  console.log(`  ${t.text} (prototype: 60.7 s)`);
  await page.selectOption('#coverage', 'octave');
  await page.waitForTimeout(200);
  await ready();
  await page.check('#parts input[data-mono]');
  await page.waitForTimeout(200);
  await ready();
  const warn = (await page.textContent('#warnings')).replace(/\s+/g, ' ');
  ok(/28 steps, 2 with several notes, 2 given Tune locks/.test(warn), `mono line warning: ${/Mono line[^.]*\./.exec(warn)?.[0]}`);
  console.log('  budget:', (await page.$$eval('#budget .slot', (s) => s.map((x) => x.innerText.replace(/\s+/g, ' ')))).join(' | '));
  await page.screenshot({ path: `${shots}/c2c-advanced-mono.png`, fullPage: true });
  [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('#build')]);
  p = `${shots}/c2c-voodoo-mono.circuitrhythmpack`;
  await dl.saveAs(p);
  ok(fs.statSync(p).size > 1e5, `mono download ${fs.statSync(p).size} bytes`);

  // ---- Golden HuntrixDL, project 33, per patch
  await page.setInputFiles('#file', golden);
  await page.waitForSelector('#projpick:not([hidden])');
  await page.selectOption('#project', '32');
  await page.selectOption('#coverage', 'patch');
  await page.waitForTimeout(200);
  await ready();
  t = await totals();
  ok(await renders() === 2, `Golden patch: ${await renders()} renders (expected 2)`);
  console.log(`  ${t.text} (prototype: 146.5 s)`);
  [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('#build')]);
  p = `${shots}/c2c-golden-patch.circuitrhythmpack`;
  await dl.saveAs(p);
  ok(fs.statSync(p).size > 1e5, `Golden download ${fs.statSync(p).size} bytes`);

  // ---- phone layout
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: `${shots}/c2c-phone.png`, fullPage: true });

  ok(errors.length === 0, `no page errors${errors.length ? `: ${errors.join(' / ')}` : ''}`);
  await browser.close();
  console.log(fails ? `${fails} check(s) failed` : 'all checks passed');
  process.exit(fails ? 1 : 0);
})();
