// The m8_GM, MIDI2m8, Circuit2m8 and Move2m8 pages in a browser, with the repo root on port 8765:
//   node dirtywave/m8/tests/m8_page_check.cjs <song.mid> <Circuit pack> <Move Set> [screenshot folder] [light | dark | phone]
// Plays sounds, loads a song, a pack and a Set, uses the pickers, mutes and previews, downloads and reads the bundles back.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const [mid, pack, set, out, only] = process.argv.slice(2);
let bad = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok    ' : 'FAILED'} ${what}`); if (!ok) bad++; };
const URL0 = 'http://localhost:8765/dirtywave/m8/';

(async () => {
  const F = await import('../js/m8-format.js'), { readZip } = await import('../../../novation/circuit/js/vendor/zip.js');
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  for (const [scheme, width] of out ? [['light', 1180], ['dark', 1180], ['light', 390]] : [['light', 1180]]) {
    const tag = width < 600 ? 'phone' : scheme;
    if (only && only !== tag) continue;
    const ctx = await browser.newContext({ colorScheme: scheme, viewport: { width, height: 900 }, deviceScaleFactor: out ? 2 : 1 }), p = await ctx.newPage(), errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('response', (r) => { if (r.status() >= 400 && r.url().includes('localhost')) errors.push(`${r.status()} ${r.url()}`); });
    const get = async (sel) => { const [d] = await Promise.all([p.waitForEvent('download', { timeout: 90000 }), p.click(sel)]); return { name: d.suggestedFilename(), bytes: new Uint8Array(fs.readFileSync(await d.path())) }; };
    const wide = () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
    const shot = async (n) => { if (out) { await p.evaluate(() => document.fonts.ready); await p.screenshot({ path: path.join(out, `${n}-${tag}.png`), fullPage: true }); } };
    const ready = () => p.waitForSelector('#build:not([disabled])', { timeout: 60000 });
    // A downloaded bundle: a song the reader takes, and every sample it names in the zip. Returns how many notes it has.
    const bundle = async (what) => {
      const z = await get('#build'), files = readZip(z.bytes.buffer), names = [...files.keys()], m8s = names.filter((n) => n.endsWith('.m8s'));
      let notes = 0, lost = 0;
      for (const n of m8s) { const s = F.readSong(new Uint8Array(await files.get(n)())), dir = n.slice(0, n.lastIndexOf('/') + 1); lost += s.instruments.filter((i) => i.type === 2 && !names.includes(dir + i.path)).length; for (const row of s.rows) for (const c of row) if (c !== null) for (const q of s.chains[c]) notes += s.phrases[q].filter((x) => x.note < 128).length; }
      check(m8s.length > 0 && !lost && notes > 0 && names.every((n) => n.startsWith('Bundles/') || /^(README|LICENSE)/.test(n)), `${what}: ${z.name}, ${notes} notes, ${names.length} files, ${(z.bytes.length / 1048576).toFixed(1)} MB`);
      check(/^Saved .* MB: /.test(await p.textContent('#build-status')), await p.textContent('#build-status'));
      return notes;
    };
    const preview = async (map) => {
      await p.click('#play');
      await p.waitForSelector(`${map} .now`, { timeout: 60000 });
      check((await p.textContent('#play')) === 'Stop', 'the preview plays');
      await p.click('#play');
      check(!(await p.locator(`${map} .now`).count()), 'and stops');
      await p.locator('[data-part]').first().click();
      await p.waitForSelector('[data-part].on', { timeout: 20000 });
      await p.waitForTimeout(700);
      check(await p.locator('[data-part].on').count() === 1, 'a part plays alone');
      await p.locator('[data-part].on').click();
      check(await p.locator('[data-part].on').count() === 0, 'and stops');
    };
    // A muted cell changes the song. (Not always to fewer notes: the track it frees can take a chord's notes one by one.)
    const mutes = async (what) => {
      const all = await bundle(what);
      await p.locator('#grid [data-cell]:not(.quiet)').first().click();
      await p.waitForFunction(() => document.querySelector('#build').disabled); await ready();
      const less = await bundle(`${what} with a cell muted`);
      await p.locator('#grid [data-off]').last().click();
      await p.waitForFunction(() => document.querySelector('#build').disabled); await ready();
      check(less !== all, `${all} notes, ${less} with a cell muted`);
      await p.locator('#grid [data-off]').last().click();
      await p.waitForFunction(() => document.querySelector('#build').disabled); await ready();
    };

    await p.goto(URL0);
    check(await p.locator('.card').count() === 6 && await wide(), 'the overview fits the window');
    await shot('overview');
    await p.goto(`${URL0}pack/`);
    await p.waitForSelector('[data-play="p128"]');
    check(await p.locator('[data-play]').count() === 136 && await wide(), '136 sounds listed, the page fits the window');
    await shot('pack');
    for (const [id, what] of [['p1', 'a piano'], ['k1', 'a kit']]) { await p.click(`[data-play="${id}"]`); await p.waitForTimeout(900); check(await p.locator('.playbtn.on').count() === 1, `${what} plays`); }
    if (tag === 'light') {
      const one = await get('[data-get="p49"]'), names = [...readZip(one.bytes.buffer).keys()];
      check(/^049 /.test(one.name) && names.some((n) => /^Instruments\/M8_GM\/.*\.m8i$/.test(n)) && names.some((n) => /^Samples\/M8_GM\/.*\.wav$/.test(n)), `${one.name}: ${names.length} files`);
      const all = await get('#all'), files = [...readZip(all.bytes.buffer).keys()];
      check(files.filter((n) => n.endsWith('.m8i')).length === 136 && files.filter((n) => n.endsWith('.wav')).length === 136, `${all.name}: 136 instruments, ${(all.bytes.length / 1048576).toFixed(1)} MB`);
    }

    await p.goto(`${URL0}midi2m8/`);
    await p.setInputFiles('#file', mid);
    await ready();
    check(await p.locator('#drop.done').count() === 1 && await p.locator('#map [data-at]').count() > 0 && await wide(), 'the song map is drawn and MIDI2m8 fits the window');
    await shot('midi2m8');
    await preview('#map');
    const whole = await bundle('MIDI2m8');
    await p.locator('.modeswitch').click();
    await p.selectOption('#chords', 'never'); await ready();
    check(await p.locator('.adv select:visible').count() > 0 && await wide(), 'Advanced fits the window');
    check(await bundle('MIDI2m8, chords as notes') !== 0 && whole > 0, 'chords as separate notes');
    await p.locator('.modeswitch').click();

    for (const [page, file] of [['circuit2m8', pack], ['move2m8', set]]) {
      if (!file) continue;
      await p.goto(`${URL0}${page}/`);
      await p.setInputFiles('#file', file);
      await ready();
      check(await p.locator('#grid .col').count() > 0 && await wide(), `the grid is drawn and ${page} fits the window`);
      check(/instruments/.test(await p.textContent('#song-note')), await p.textContent('#song-note'));
      await shot(page);
      await preview('#grid');
      await mutes(page);
    }
    check(!errors.length, `${tag}: no errors ${errors.slice(0, 4).join('; ')}`);
    await ctx.close();
  }
  await browser.close();
  console.log(bad ? `${bad} checks failed` : 'All page checks passed');
  process.exit(bad ? 1 : 0);
})();
