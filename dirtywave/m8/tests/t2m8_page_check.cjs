// The Tracker2m8 page in a browser, both ways, with the repo root on port 8765:
//   node dirtywave/m8/tests/t2m8_page_check.cjs <Tracker project.zip> <M8 bundle.zip> [screenshot folder] [light | dark | phone]
// Loads each (and the other's unzipped folder), mutes, picks sounds, previews, downloads, and reads the downloads back.
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const [tracker, bundle, out, only] = process.argv.slice(2);
let bad = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok    ' : 'FAILED'} ${what}`); if (!ok) bad++; };

(async () => {
  const { readZip } = await import('../../../novation/circuit/js/vendor/zip.js'), C = await import('../js/t2m8-core.js?v=20261228e'), M = await import('../js/m82t-core.js?v=20261228e');
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  for (const [scheme, width] of out ? [['light', 1180], ['dark', 1180], ['light', 390]] : [['light', 1180]]) {
    const tag = width < 600 ? 'phone' : scheme;
    if (only && only !== tag) continue;
    const ctx = await browser.newContext({ colorScheme: scheme, viewport: { width, height: 900 }, deviceScaleFactor: out ? 2 : 1 }), p = await ctx.newPage(), errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('response', (r) => { if (r.status() >= 400 && r.url().includes('localhost')) errors.push(`${r.status()} ${r.url()}`); });
    const wide = () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), shot = async (n) => { if (out) { await p.evaluate(() => document.fonts.ready); await p.screenshot({ path: path.join(out, `${n}-${tag}.png`), fullPage: true }); } };
    const ready = async () => { await p.waitForTimeout(500); await p.waitForSelector('#build:not([disabled])', { timeout: 90000 }); };
    const get = async () => { const [d] = await Promise.all([p.waitForEvent('download', { timeout: 90000 }), p.click('#build')]), b = fs.readFileSync(await d.path()), files = await C.filesOf(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); await p.waitForFunction(() => /^Saved/.test(document.querySelector('#build-status').textContent)); return { name: d.suggestedFilename(), files }; };
    // What a download plays: its notes, read back.
    const asM8 = async (z) => { let n = 0; for (const s of M.songsIn(z.files)) { const m = await M.readM8(z.files, s); if ([...m.samples.values()].some((x) => !x)) return -1; n += M.playM8(m).tracks.flat().length; } return n; };
    const asTracker = async (z) => { const pr = await C.readTracker(z.files); return pr.warnings.length ? -1 : C.playThrough(pr).tracks.flat().filter((h) => h.note !== undefined).length; };
    const listen = async () => {
      await p.click('#play'); await p.waitForSelector('#map .now', { timeout: 60000 }); check((await p.textContent('#play')) === 'Stop', 'the preview plays');
      await p.locator('#map button[data-at]').last().click(); await p.waitForFunction(() => document.querySelector('#play').textContent === 'Stop'); await p.click('#play'); check(!(await p.locator('#map .now').count()), 'from another place too, and stops');
      await p.locator('[data-part]').first().click(); await p.waitForSelector('[data-part].on', { timeout: 20000 }); await p.locator('[data-part].on').click(); check(!(await p.locator('[data-part].on').count()), 'a track plays alone, and stops');
    };
    await p.goto('http://localhost:8765/dirtywave/m8/tracker2m8/');
    check(await wide(), 'the empty page fits the window');
    await p.setInputFiles('#file', { name: 'nothing.zip', mimeType: 'application/zip', buffer: Buffer.from('504b0506000000000000000000000000000000000000', 'hex') });
    await p.waitForSelector('#load-status.error'); check(/no Tracker project/.test(await p.textContent('#load-status')), await p.textContent('#load-status'));
    for (const [file, toM8, name] of [[tracker, true, 'tracker-to-m8'], [bundle, false, 'm8-to-tracker']]) {
      await p.setInputFiles('#file', file); await ready();
      check(await p.locator('#drop.done').count() === 1 && await p.locator('#map [data-at]').count() > 0 && await wide(), `${path.basename(file)}: loaded, and the page fits the window`);
      check(await p.locator('[data-way="m8"]').first().isVisible() === toM8 && await p.locator('#model').isVisible() !== toM8, `${await p.textContent('#load-status')} ${await p.textContent('#song-note')}`);
      await shot(name); await listen();
      const read = toM8 ? asM8 : asTracker, all = await get(), notes = await read(all);
      check(notes > 0 && all.files.some((f) => f.path === 'README.txt'), `${all.name}: ${notes} notes, ${all.files.length} files`);
      await p.locator('#tracks [data-on]:not([disabled])').first().uncheck(); await ready();
      const less = await read(await get()); check(less >= 0 && less < notes, `${less} notes with a track off`);
      for (let t = 0; t < 8; t++) { const b = p.locator(`#tracks [data-on="${t}"]`); if (await b.isEnabled()) await b.uncheck(); }
      await p.waitForFunction(() => /Every track is off/.test(document.querySelector('#warnings').textContent)); check(await p.locator('#build').isDisabled(), 'nothing to save with every track off');
      await p.locator('#tracks [data-on]:not([disabled])').first().check(); await ready();
      await p.locator('.modeswitch').click();
      await p.locator('#effects').uncheck(); await ready(); check(await wide(), 'Advanced fits the window');
      if (!toM8) { await p.locator('#instruments select').first().selectOption('1'); await ready(); const z = await get(); check(await read(z) > 0 && z.files.some((f) => /^LICENSE/.test(f.path)), 'an instrument on a General MIDI piano, with its licence'); }
      await p.locator('#effects').check(); await ready();
      await p.locator('.modeswitch').click();
      // The same, as a folder.
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't2m8-')), b = fs.readFileSync(file);
      for (const [n, data] of readZip(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))) { const at = path.join(dir, 'card', n); if (n.endsWith('/') || !at.startsWith(dir)) continue; fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, Buffer.from(await data())); }
      await p.setInputFiles('#folder', path.join(dir, 'card')); await ready(); check(await p.textContent('.drop-done b') === 'card', 'and as a folder');
      // And the folder dropped beside the box, as from the computer.
      await p.goto('http://localhost:8765/dirtywave/m8/tracker2m8/'); await p.waitForTimeout(400);
      const cdp = await ctx.newCDPSession(p), r = await p.locator('h1').boundingBox();
      for (const type of ['dragEnter', 'dragOver', 'drop']) await cdp.send('Input.dispatchDragEvent', { type, x: r.x + 20, y: r.y + r.height / 2, data: { items: [], files: [path.join(dir, 'card')], dragOperationsMask: 1 } });
      await ready(); check(await p.textContent('.drop-done b') === 'card', 'and as a dropped folder');
      fs.rmSync(dir, { recursive: true });
    }
    check(!errors.length, `${tag}: no errors ${errors.slice(0, 4).join('; ')}`);
    await ctx.close();
  }
  await browser.close();
  console.log(bad ? `${bad} checks failed` : 'All page checks passed');
  process.exit(bad ? 1 : 0);
})();
