// The EP2m8 page in a browser, both ways, with the repo root on port 8765:
//   node dirtywave/m8/tests/e2m8_page_check.cjs <EP project.ppak> <M8 bundle.zip> [screenshot folder] [light | dark | phone]
// Loads each, mutes, picks sounds and groups, previews, downloads, and reads the downloads back.
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const [ep, bundle, out, only] = process.argv.slice(2);
let bad = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok    ' : 'FAILED'} ${what}`); if (!ok) bad++; };

(async () => {
  const { readZip } = await import('../../../novation/circuit/js/vendor/zip.js'), C = await import('../js/t2m8-core.js?v=20261228e'), M = await import('../js/m82t-core.js?v=20261228e'), E = await import('../js/e2m8-core.js?v=20261228e');
  const bytesOf = (file) => { const b = fs.readFileSync(file); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const run = async (scheme, width, [file, toM8, name]) => {
    const tag = width < 600 ? 'phone' : scheme, say = (ok, what) => check(ok, `${name} ${tag}: ${what}`);
    const ctx = await browser.newContext({ colorScheme: scheme, viewport: { width, height: 900 }, deviceScaleFactor: out ? 2 : 1 }), p = await ctx.newPage(), errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('response', (r) => { if (r.status() >= 400 && r.url().includes('localhost')) errors.push(`${r.status()} ${r.url()}`); });
    const wide = () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), table = toM8 ? '#pads' : '#tracks';
    const ready = async () => { await p.waitForTimeout(500); await p.waitForSelector('#build:not([disabled])', { timeout: 90000 }); };
    const get = async () => { const [d] = await Promise.all([p.waitForEvent('download', { timeout: 90000 }), p.click('#build')]); await p.waitForFunction(() => /^Saved/.test(document.querySelector('#build-status').textContent)); return { name: d.suggestedFilename(), bytes: bytesOf(await d.path()) }; };
    // What a download plays: its notes, read back.
    const read = async (z) => {
      let n = 0;
      if (!toM8) { const x = await E.readEp(z.bytes), { scenes, play } = E.scenesOf(x); for (const s of play) n += scenes[s].notes.length; return x.pads.every((q) => q.wav) ? n : -1; }
      z.files = await C.filesOf(z.bytes);
      for (const s of M.songsIn(z.files)) { const m = await M.readM8(z.files, s); if ([...m.samples.values()].some((x) => !x)) return -1; n += M.playM8(m).tracks.flat().length; }
      return n;
    };
    await p.goto('http://localhost:8765/dirtywave/m8/ep2m8/');
    say(await wide(), 'the empty page fits the window');
    await p.setInputFiles('#file', { name: 'nothing.zip', mimeType: 'application/zip', buffer: Buffer.from('504b0506000000000000000000000000000000000000', 'hex') });
    await p.waitForSelector('#load-status.error'); say(/isn't an EP project/.test(await p.textContent('#load-status')), await p.textContent('#load-status'));
    await p.setInputFiles('#file', file); await ready();
    say(await p.locator('#drop.done').count() === 1 && await p.locator('#map [data-at]').count() > 0 && await wide(), `${path.basename(file)}: loaded, and the page fits the window`);
    say(await p.locator('[data-way="m8"]').first().isVisible() === toM8 && await p.locator('#model').isVisible() !== toM8, `${await p.textContent('#load-status')} ${await p.textContent('#song-note')}`);
    if (out) { await p.evaluate(() => document.fonts.ready); await p.screenshot({ path: path.join(out, `${name}-${tag}.png`), fullPage: true }); }
    await p.click('#play'); await p.waitForSelector('#map .now', { timeout: 60000 }); say((await p.textContent('#play')) === 'Stop', 'the preview plays');
    await p.locator('#map button[data-at]').last().click(); await p.waitForFunction(() => document.querySelector('#play').textContent === 'Stop'); await p.click('#play'); say(!(await p.locator('#map .now').count()), 'from another place too, and stops');
    await p.locator('[data-part]').last().click(); await p.waitForSelector('[data-part].on', { timeout: 20000 }); await p.waitForTimeout(300); say(!(await p.textContent('#play-status')), 'a row plays alone'); if (await p.locator('[data-part].on').count()) await p.locator('[data-part].on').click();
    const all = await get(), notes = await read(all);
    say(notes > 0 && all.name.endsWith(toM8 ? '(M8).zip' : 'EP-40.ppak'), `${all.name}: ${notes} notes`);
    const boxes = p.locator(`${table} [data-on]:not([disabled])`), n = await boxes.count();
    if (n > 1) { await boxes.first().uncheck(); await ready(); const less = await read(await get()); say(less >= 0 && less < notes, `${less} notes with one off`); }
    for (let i = 0; i < n; i++) if (await boxes.nth(i).isChecked()) await boxes.nth(i).uncheck();
    await p.waitForFunction(() => /is off, so/.test(document.querySelector('#warnings').textContent)); say(await p.locator('#build').isDisabled(), 'nothing to save with everything off');
    await boxes.first().check(); await ready();
    await p.locator('.modeswitch').click();
    await p.locator('#effects').uncheck(); await ready(); say(await wide(), 'Advanced fits the window');
    if (out) await p.screenshot({ path: path.join(out, `${name}-advanced-${tag}.png`), fullPage: true });
    await p.locator(`${toM8 ? '#pads' : '#instruments'} select`).first().selectOption('1'); await ready();
    if (toM8) { const z = await get(); say(await read(z) > 0 && z.files.some((f) => /^LICENSE/.test(f.path)), 'a pad on a General MIDI piano, with its licence'); } else {
      for (let i = 0; i < n; i++) await boxes.nth(i).check();
      for (const s of await p.locator('[data-group]').all()) await s.selectOption('3');
      await p.locator('#slot').fill('700'); await ready();
      const x = await E.readEp((await get()).bytes); say(x.pads.every((q) => q.slot >= 700 && q.slot < 760) && x.pads.filter((q) => q.g === 3).length === Math.min(12, x.pads.length), `every track in group D, from slot 700: ${x.pads.map(E.padLabel).join(' ')}`);
      await p.selectOption('#model', 'ep133'); say(await p.locator('#model-note').isVisible(), 'a note for a model nobody has tried'); const y = await E.readEp((await get()).bytes); say(y.pads.length === x.pads.length, 'and saved for it');
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e2m8-'));          // the same, as a folder
      for (const [f, data] of readZip(bytesOf(file))) { const at = path.join(dir, 'card', f); if (f.endsWith('/') || !at.startsWith(dir)) continue; fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, Buffer.from(await data())); }
      await p.setInputFiles('#folder', path.join(dir, 'card')); await ready(); say(await p.textContent('.drop-done b') === 'card', 'and as a folder');
      fs.rmSync(dir, { recursive: true });
    }
    say(!errors.length, `no errors ${errors.slice(0, 4).join('; ')}`);
    await ctx.close();
  };
  const looks = (out ? [['light', 1180], ['dark', 1180], ['light', 390]] : [['light', 1180]]).filter(([s, w]) => !only || only === (w < 600 ? 'phone' : s));
  await Promise.all(looks.flatMap((l) => [[ep, true, 'ep-to-m8'], [bundle, false, 'm8-to-ep']].map((w) => run(...l, w))));
  await browser.close();
  console.log(bad ? `${bad} checks failed` : 'All page checks passed');
  process.exit(bad ? 1 : 0);
})();
