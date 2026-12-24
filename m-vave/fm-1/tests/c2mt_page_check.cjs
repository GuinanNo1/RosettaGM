// Circuit2MiniTrax in a browser, with the repo root on port 8765:
//   node m-vave/fm-1/tests/c2mt_page_check.cjs [pack.circuittrackspack] [screenshot folder]
// The default pack is the made-up one that c2mt_check.mjs writes. Loads it, uses every picker, plays a project, a sound and a
// sample, downloads the .mtx, uses it as a backup, and reads the downloads back.
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');

const args = process.argv.slice(2), isPack = (a) => /\.circuittrackspack$/i.test(a), out = args.find((a) => !isPack(a));
const file = args.find(isPack) ?? path.join(os.tmpdir(), 'c2mt-made-up.circuittrackspack');
let bad = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok    ' : 'FAILED'} ${what}`); if (!ok) bad++; };

(async () => {
  const F = await import('../js/mtx-format.js');
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  for (const scheme of out ? ['light', 'dark'] : ['light']) {
    const ctx = await browser.newContext({ colorScheme: scheme, viewport: { width: 1180, height: 900 }, deviceScaleFactor: out ? 2 : 1 }), p = await ctx.newPage(), errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    p.on('response', (r) => { if (r.status() >= 400 && r.url().includes('localhost')) errors.push(`${r.status()} ${r.url()}`); });
    const planned = () => p.waitForSelector('#build:not([disabled])', { timeout: 60000 });
    const save = async () => { await planned(); const [d] = await Promise.all([p.waitForEvent('download'), p.click('#build')]); return { name: d.suggestedFilename(), at: await d.path() }; };
    const read = (f) => F.readMtx(new Uint8Array(fs.readFileSync(f)).buffer);
    const has = (m) => [0, 1, 2].map((s) => (F.hasProject(m, s) ? 1 : 0)).join('');
    const plays = async (sel, what) => {
      const b = p.locator(sel).first();
      await b.click(); await p.waitForFunction(() => document.querySelector('.playbtn.on')); await p.waitForTimeout(sel === '[data-smp]' ? 0 : 500);
      check(await p.locator('.playbtn.on').count() === 1, `${what} plays`);
      await p.locator(sel).first().click();
      check(await p.locator('.playbtn.on').count() === 0, `${what} stops`);
    };
    await p.goto('http://localhost:8765/m-vave/fm-1/circuit2minitrax/');
    await p.setInputFiles('#file', file);
    await planned();
    check(await p.locator('#drop.done').count() === 1, 'the load box shrinks');
    check(await p.locator('#samples tbody tr').count() > 0 && await p.locator('#sounds tbody tr').count() > 0, 'samples and sounds are listed');
    if (out) { await p.evaluate(() => document.fonts.ready); await p.screenshot({ path: path.join(out, `page-${scheme}.png`), fullPage: true }); }
    await plays('[data-play]', 'the project as on the Circuit');
    await plays('[data-smp]', 'a sample');
    await p.selectOption('[data-t="0"]', '4');
    await planned();
    await plays('[data-gm="4"]', 'a MiniTraxGM sound');
    const one = await save(), m = read(one.at), n = [...has(m)].filter((x) => x === '1').length;
    check(n === await p.locator('[data-play]').count(), `${one.name}: projects ${has(m)}, ${F.bankOf(m).length} samples`);
    if (await p.locator('[data-drum4]').count()) {
      await p.locator('[data-drum4]').first().selectOption('');
      await planned();
      check(/Drum 4 is left out/.test(await p.textContent('#report')), 'Drum 4 can be left out');
      await p.locator('[data-drum4]').first().selectOption('0');
      await planned();
      check(/Drum 1's track/.test(await p.textContent('#report')), 'Drum 4 can go on Drum 1');
    }
    fs.copyFileSync(one.at, '/tmp/c2mt-backup.mtx');
    await p.setInputFiles('#basefile', '/tmp/c2mt-backup.mtx');
    await p.waitForSelector('#drop-base.done');
    check(/Holds project/.test(await p.textContent('#base-status')), 'the file loads as a backup');
    if (n < 3) {
      const two = await save(), m2 = read(two.at);
      check(has(m2).startsWith('1'.repeat(n + 1)), `${two.name}: projects ${has(m2)}`);
      const same = F.projectSamples(F.readProject(m, 0)).length === F.projectSamples(F.readProject(m2, 0)).length && F.bankOf(m2).length >= F.bankOf(m).length;
      check(same, "the backup's own project keeps its samples");
    }
    await p.setInputFiles('#basefile', file);
    await p.waitForSelector('.droperr:not([hidden])');
    check(true, 'a pack in the backup box is turned away');
    await p.click('.modeswitch');
    check(await p.locator('#rate').isVisible(), 'Advanced shows the sample settings');
    await p.selectOption('#rate', '11025');
    await p.waitForFunction(() => /11\.025 kHz/.test(document.querySelector('#sample-status').textContent));
    check(true, 'the sample quality can be picked');
    if (out) await p.locator('#step-check').screenshot({ path: path.join(out, `advanced-${scheme}.png`) });
    await p.setViewportSize({ width: 390, height: 844 });
    check(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'fits a phone');
    if (out && scheme === 'light') await p.screenshot({ path: path.join(out, 'phone.png'), fullPage: true });
    check(!errors.length, `no errors ${errors.join('; ')}`);
    await ctx.close();
  }
  await browser.close();
  console.log(bad ? `${bad} failed` : 'all good');
  process.exit(bad ? 1 : 0);
})();
