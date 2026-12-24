// The TrackerGM and MIDI2Tracker pages in a browser, with the repo root on port 8765:
//   node polyend/tracker/tests/tracker_page_check.cjs <song.mid> [screenshot folder]
// Plays sounds, loads a song, uses the pickers and the preview, downloads a .pti and a project, and reads them back.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const [mid, out] = process.argv.slice(2);
let bad = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok    ' : 'FAILED'} ${what}`); if (!ok) bad++; };
const URL0 = 'http://localhost:8765/polyend/tracker/';

(async () => {
  const T = await import('../js/ptfile.js'), { readZip } = await import('../../../novation/circuit/js/vendor/zip.js');
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  for (const [scheme, width] of out ? [['light', 1180], ['dark', 1180], ['light', 390]] : [['light', 1180]]) {
    const tag = width < 600 ? 'phone' : scheme, ctx = await browser.newContext({ colorScheme: scheme, viewport: { width, height: 900 }, deviceScaleFactor: out ? 2 : 1 }), p = await ctx.newPage(), errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('response', (r) => { if (r.status() >= 400 && r.url().includes('localhost')) errors.push(`${r.status()} ${r.url()}`); });
    const get = async (sel) => { const [d] = await Promise.all([p.waitForEvent('download', { timeout: 90000 }), p.click(sel)]); return { name: d.suggestedFilename(), bytes: new Uint8Array(fs.readFileSync(await d.path())) }; };
    const wide = () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
    const shot = async (n) => { if (out) { await p.evaluate(() => document.fonts.ready); await p.screenshot({ path: path.join(out, `${n}-${tag}.png`), fullPage: true }); } };

    await p.goto(`${URL0}pack/`);
    await p.waitForSelector('[data-play="p128"]');
    check(await p.locator('[data-play]').count() === 136, '136 sounds listed');
    check(await wide(), 'the pack page fits the window');
    await shot('pack');
    await p.click('[data-play="p1"]'); await p.waitForTimeout(900);
    check(await p.locator('.playbtn.on').count() === 1, 'a piano plays');
    await p.click('[data-play="k1"]'); await p.waitForTimeout(900);
    check(await p.locator('.playbtn.on').count() === 1, 'a kit plays');
    if (tag === 'light') {
      const one = await get('[data-get="p49"]'), i = T.readPti(one.bytes);
      check(/^049 .*\.pti$/.test(one.name) && i.instrument.playMode === T.PLAY_MODE.loopForward, `${one.name} reads back`);
      const pack = await get('[data-pack="one"]'), names = [...readZip(pack.bytes.buffer).keys()];
      check(names.filter((n) => n.endsWith('.pti')).length === 136, `${pack.name}: 136 instruments, ${(pack.bytes.length / 1048576).toFixed(1)} MB`);
    }

    await p.goto(`${URL0}midi2tracker/`);
    await p.setInputFiles('#file', mid);
    await p.waitForSelector('#step-save:not([hidden])');
    check(await p.locator('#drop.done').count() === 1, 'the load box shrinks');
    check(await p.locator('#map [data-at]').count() > 0 && await wide(), 'the song map is drawn and the page fits the window');
    await shot('midi2tracker');
    await p.click('#play');
    await p.waitForSelector('#map .now', { timeout: 60000 });
    check((await p.textContent('#play')) === 'Stop', 'the preview plays');
    await p.click('#play');
    await p.locator('[data-part]').first().click();
    await p.waitForTimeout(1200);
    check(await p.locator('[data-part].on').count() === 1, 'a part plays alone');
    await p.locator('[data-part].on').click();
    const before = await p.textContent('#play-status');
    await p.locator('#parts .role[aria-pressed="true"]').first().click();
    check(await p.textContent('#play-status') !== before || !(await p.locator('#build').isDisabled()), 'a part can be taken off a track');
    await p.click('#reset');
    check(await p.textContent('#play-status') === before, 'the tracks go back');
    const zip = await get('#build'), files = await Promise.all([...readZip(zip.bytes.buffer)].map(async ([name, data]) => ({ name, data: new Uint8Array(await data()) }))), proj = files.find((f) => f.name.endsWith('project.mt'));
    const pr = T.readProject(proj.data), pats = files.filter((f) => f.name.endsWith('.mtp')), ins = files.filter((f) => f.name.endsWith('.pti'));
    check(/^Projects\/[^/]+\/project\.mt$/.test(proj.name) && pr.playlist.every((n) => pats.some((f) => f.name.endsWith(T.patternFileName(n)))) && ins.every((f) => T.readPti(f.data).crcOk), `${zip.name}: ${pr.playlist.length} song slots, ${pats.length} patterns, ${ins.length} instruments`);
    check(/^Saved .* [\d.]+ MB\.$/.test(await p.textContent('#build-status')), await p.textContent('#build-status'));
    await p.locator('label.modeswitch').click();
    await p.selectOption('#zones', 'one'); await p.selectOption('#grid', '32'); await p.selectOption('#kit', 'used');
    check(await p.locator('#patbars').isVisible() && !(await p.locator('#build').isDisabled()), 'the Advanced settings work');
    check(await wide(), 'Advanced fits the window');
    await shot('advanced');
    check(!errors.length, `no page errors ${errors.join(' | ')}`);
    await ctx.close();
  }
  await browser.close();
  console.log(bad ? `${bad} failed` : 'all passed');
  process.exit(bad ? 1 : 0);
})();
