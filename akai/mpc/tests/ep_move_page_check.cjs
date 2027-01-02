// The EP2MPC and Move2MPC pages in a browser, with the repo root on port 8765:
//   node akai/mpc/tests/ep_move_page_check.cjs <project.ppak> <set.ablbundle> [screenshot folder] [light | dark | phone]
// Loads both, plays the previews, uses the pickers and mutes, downloads projects for both kinds of MPC, and reads them back.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const [ppak, set, out, only] = process.argv.slice(2);
let bad = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok    ' : 'FAILED'} ${what}`); if (!ok) bad++; };
const URL0 = 'http://localhost:8765/akai/mpc/';

(async () => {
  const F = await import('../js/mpc-format.js'), { readZip } = await import('../../../novation/circuit/js/vendor/zip.js');
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  for (const [scheme, width] of out ? [['light', 1180], ['dark', 1180], ['light', 390]] : [['light', 1180]]) {
    const tag = width < 600 ? 'phone' : scheme;
    if (only && only !== tag) continue;
    const ctx = await browser.newContext({ colorScheme: scheme, viewport: { width, height: 900 }, deviceScaleFactor: out ? 2 : 1 }), p = await ctx.newPage(), errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('response', (r) => { if (r.status() >= 400 && r.url().includes('localhost')) errors.push(`${r.status()} ${r.url()}`); });
    const wide = () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), ready = () => p.waitForSelector('#build:not([disabled])', { timeout: 30000 });
    const shot = async (n) => { if (out) { await p.evaluate(() => document.fonts.ready); await p.screenshot({ path: path.join(out, `${n}-${tag}.png`), fullPage: true }); } };
    const project = async (what) => {
      const [d] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), p.click('#build')]), files = readZip(new Uint8Array(fs.readFileSync(await d.path())).buffer), names = [...files.keys()], xpj = names.find((n) => n.endsWith('.xpj'));
      const { data } = await F.readContainer(new Uint8Array(await files.get(xpj)())), wavs = names.filter((n) => n.endsWith('.wav')), listed = new Set(data.samples.map((s) => s.path)), readme = new TextDecoder().decode(await files.get('README.txt')());
      check(wavs.length > 0 && wavs.length === listed.size && wavs.every((n) => n.startsWith(`${xpj.slice(0, -4)}_[ProjectData]/`) && listed.has(n.split('/').at(-1))) && /not yet tried/.test(readme), `${what}: ${d.suggestedFilename()}, ${wavs.length} samples, ${data.sequences.length} sequences`);
      await ready();
      return { data, readme };
    };
    const both = async (what) => {
      await project(what); await p.check('input[value=sample]'); await ready();
      check(/pads? of 128/.test(await p.textContent('#target-note')), await p.textContent('#target-note'));
      await project(what); await p.check('input[value=mpc3]'); await ready();
    };
    const plays = async (now) => {
      await p.click('#play'); await p.waitForSelector(now, { timeout: 20000 });
      check((await p.textContent('#play')) === 'Stop', 'the preview plays'); await p.click('#play');
      check(!(await p.locator(now).count()), 'and stops');
      await p.locator('[data-part]').first().click(); await p.waitForTimeout(600);
      check(await p.locator('[data-part].on').count() === 1, 'one plays alone'); await p.locator('[data-part].on').click();
    };

    await p.goto(`${URL0}ep2mpc/`);
    await p.setInputFiles('#file', ppak); await ready();
    const rows = await p.locator('#pads tbody tr').count(), places = await p.locator('[data-place]').allTextContents();
    check(rows > 1 && places.every(Boolean) && await wide(), `${rows} pads, EP2MPC fits the window`);
    await plays('#map .now');
    await shot('ep2mpc');
    if (tag === 'light') await both('EP2MPC');
    const tracks = async () => (await p.textContent('#target-note')).split(',').length, had = await tracks();
    await p.locator('#pads [data-on]').first().uncheck(); await p.waitForTimeout(350); await ready();
    check((await p.locator('[data-place]').first().textContent()) === '' && await p.locator('#pads tr.off').count() === 1, 'a pad left out');
    await p.locator('#pads [data-on]').first().check(); await p.waitForTimeout(350); await ready();
    await p.locator('label.modeswitch').click();
    await p.selectOption('#layout', 'groups'); await ready();
    check(await tracks() <= Math.min(4, had) || (await p.locator('[data-place]').allTextContents()).includes('Its own track'), `${had} tracks, then ${await tracks()}`);
    await p.locator('[data-pick]').first().selectOption('1'); await ready();
    check(await wide(), 'another sound; Advanced fits the window');
    await shot('ep2mpc-advanced');

    await p.goto(`${URL0}move2mpc/`);
    await p.setInputFiles('#file', set); await ready();
    check(await p.locator('#tracks tbody tr').count() >= 4 && await wide(), 'Move2MPC fits the window');
    await plays('#grid .now');
    await shot('move2mpc');
    if (tag === 'light') await both('Move2MPC');
    await p.locator('#grid [data-from]').last().click(); await p.waitForSelector('#grid .col:last-child.now', { timeout: 20000 });
    await p.locator('#grid .cell[data-cell]:not(.quiet)').first().click();
    check(await p.locator('#grid .cell.muted').count() === 1 && (await p.textContent('#play')) === 'Stop', 'a clip is muted and the preview goes on');
    await p.click('#play');
    await p.locator('#grid .row-label:has(.solo:not([disabled])) .dot').last().click(); await p.waitForTimeout(450); await ready();
    check(/Muted on the page: Track \d, 1 clip\./.test((await project('with mutes')).readme), 'the README says what was muted');
    check(!errors.length, `no page errors ${errors.join(' | ')}`);
    await ctx.close();
  }
  await browser.close();
  console.log(bad ? `${bad} failed` : 'all passed');
  process.exit(bad ? 1 : 0);
})();
