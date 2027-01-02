// MIDI2MiniTrax in a browser, with the repo root on port 8765:
//   node m-vave/fm-1/tests/m2mt_page_check.cjs <song.mid> [second.mid] [screenshot folder]
// Loads a song, uses the pickers, the preview and the map, downloads the .mtx, adds a second song to it, then loads that
// file as a backup, and reads every download back.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2), mids = args.filter((a) => /\.midi?$/i.test(a)), out = args.find((a) => !/\.midi?$/i.test(a));
let bad = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok    ' : 'FAILED'} ${what}`); if (!ok) bad++; };

(async () => {
  const F = await import('../js/mtx-format.js');
  const { Firmware } = await import('../circuit2minitrax/js/firmware.js'), S = await import('../circuit2minitrax/js/standard.js');
  const wasm = fs.readFileSync(path.join(__dirname, '../circuit2minitrax/standard.wasm'));
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  for (const scheme of out ? ['light', 'dark'] : ['light']) {
    const ctx = await browser.newContext({ colorScheme: scheme, viewport: { width: 1180, height: 900 }, deviceScaleFactor: out ? 2 : 1 }), p = await ctx.newPage(), errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('response', (r) => { if (r.status() >= 400 && r.url().includes('localhost')) errors.push(`${r.status()} ${r.url()}`); });
    const save = async () => { const [d] = await Promise.all([p.waitForEvent('download'), p.click('#build')]); return { name: d.suggestedFilename(), at: await d.path() }; };
    const read = (f) => Firmware.start(wasm, S.readMtx(new Uint8Array(fs.readFileSync(f))));     // the file on a fresh FM-1
    const names = (m) => [1, 2, 3].map((s) => m.project(s)).filter((x) => x !== null);
    await p.goto('http://localhost:8765/m-vave/fm-1/midi2minitrax/');
    await p.setInputFiles('#file', mids[0]);
    await p.waitForSelector('#step-save:not([hidden])');
    check(await p.locator('#map button.on').count() > 0, 'the song map shows patterns');
    check(await p.evaluate(() => { const box = document.querySelector('#map').getBoundingClientRect(); return [...document.querySelectorAll('#map .lab')].every((l) => { const r = l.getBoundingClientRect(); return r.height > 8 && r.bottom <= box.bottom + 1 && Math.abs(r.left - box.left) < 4; }); }), 'every track of the song map is in view');
    check(await p.locator('#drop.done').count() === 1, 'the load box shrinks');
    if (out) { await p.evaluate(() => document.fonts.ready); await p.screenshot({ path: path.join(out, `page-${scheme}.png`), fullPage: true }); }
    await p.click('#play');
    await p.waitForSelector('#map .now', { timeout: 20000 });
    const loud = await p.evaluate(async () => { const { Sound } = await import('../circuit2minitrax/js/player.js'); return Sound.ctx.state; });
    check(loud === 'running', 'the firmware plays it');
    check((await p.textContent('#play')) === 'Stop', 'the preview plays and shows where it is');
    await p.click('#play');
    check(await p.locator('#map .now').count() === 0, 'the preview stops');
    await p.locator('[data-sound]').first().click();
    check(await p.locator('[data-sound].on').count() === 1, 'a sound plays');
    await p.waitForFunction(() => !document.querySelector('.error:not(:empty)'), null, { timeout: 3000 });
    await p.click('[data-sound].on');
    await p.selectOption('[data-engine]', 'basic');
    check(await p.locator('[data-engine]').first().inputValue() === 'basic', 'the basic synth can be picked');
    await p.selectOption('[data-engine]', 'circuit');
    const one = await save(), m = await read(one.at), n = names(m).length;
    check(/\.mtxpack$/.test(one.name) && n >= 1, `${one.name}: ${names(m).join(', ')}`);
    if (n < 3) {
      await p.click('#another');
      await p.setInputFiles('#file', mids[1] ?? mids[0]);
      await p.waitForSelector('#step-save:not([hidden])');
      check(+(await p.inputValue('#slot')) === n, 'the second song goes to the first empty project');
      const two = await save(), m2 = await read(two.at);
      check(names(m2).length > n && names(m2)[0] === names(m)[0], `${two.name}: ${names(m2).join(', ')}`);
    }
    const old = path.join(__dirname, '../data/minitrax-base.mtx');                       // (a backup from an early MiniTraxFM)
    await p.setInputFiles('#basefile', old);
    await p.waitForSelector('#drop-base.done');
    check(/Holds project 1/.test(await p.textContent('#base-status')), 'an .mtx file loads as a backup');
    await p.setInputFiles('#basefile', mids[0]);
    await p.waitForSelector('.droperr:not([hidden])');
    check(/MIDI file/.test(await p.locator('.droperr:not([hidden])').first().textContent()), 'a MIDI file in the backup box is turned away');
    await p.click('.modeswitch');
    await p.setInputFiles('#file', mids[0]);
    await p.waitForSelector('#sounds td.adv input');
    check(await p.locator('#sounds td.adv input').first().isVisible(), 'Advanced shows levels');
    if (out) await p.locator('#step-sounds').screenshot({ path: path.join(out, `advanced-${scheme}.png`) });
    await p.setViewportSize({ width: 390, height: 800 });
    check(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no sideways scroll on a phone');
    if (out) await p.locator('#step-preview').screenshot({ path: path.join(out, `phone-${scheme}.png`) });
    check(!errors.length, `no page errors ${errors.join('; ')}`);
    await ctx.close();
  }
  await browser.close();
  console.log(bad ? `${bad} failed` : 'all good');
  process.exit(bad ? 1 : 0);
})();
