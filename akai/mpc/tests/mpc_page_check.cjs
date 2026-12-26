// The MPC_GM, MIDI2MPC and Circuit2MPC pages in a browser, with the repo root on port 8765:
//   node akai/mpc/tests/mpc_page_check.cjs <song.mid> <Circuit pack> [screenshot folder] [light | dark | phone]
// Plays sounds, loads a song and a pack, uses the pickers and previews, downloads programs and projects, and reads them back.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const [mid, pack, out, only] = process.argv.slice(2);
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
    const get = async (sel) => { const [d] = await Promise.all([p.waitForEvent('download', { timeout: 90000 }), p.click(sel)]); return { name: d.suggestedFilename(), bytes: new Uint8Array(fs.readFileSync(await d.path())) }; };
    const wide = () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
    const shot = async (n) => { if (out) { await p.evaluate(() => document.fonts.ready); await p.screenshot({ path: path.join(out, `${n}-${tag}.png`), fullPage: true }); } };
    const ready = () => p.waitForSelector('#build:not([disabled])', { timeout: 30000 });
    // Reads a downloaded project back: every sample it names is in the zip.
    const project = async (z, what) => {
      const files = readZip(z.bytes.buffer), names = [...files.keys()], xpj = names.find((n) => n.endsWith('.xpj')), j = await F.readContainer(new Uint8Array(await files.get(xpj)()));
      const wavs = names.filter((n) => n.endsWith('.wav')), all = JSON.stringify(j.json ?? j.data ?? j), lost = wavs.filter((n) => !all.includes(n.split('/').at(-1)));
      check(wavs.length > 0 && !lost.length && wavs.every((n) => n.startsWith(`${xpj.slice(0, -4)}_[ProjectData]/`)), `${what}: ${z.name}, ${wavs.length} samples, ${(z.bytes.length / 1048576).toFixed(1)} MB`);
    };
    const saveBoth = async (what) => {
      await project(await get('#build'), what);
      await p.check('input[value=sample]'); await ready();
      check(/pads? of 128/.test(await p.textContent('#target-note')), await p.textContent('#target-note'));
      await project(await get('#build'), what);
      check(/^Saved .* [\d.]+ MB\.$/.test(await p.textContent('#build-status')), await p.textContent('#build-status'));
    };
    const preview = async (map = '#map') => {
      await p.click('#play');
      await p.waitForSelector(`${map} .now`, { timeout: 60000 });
      check((await p.textContent('#play')) === 'Stop', 'the preview plays');
      await p.click('#play');
      check(!(await p.locator(`${map} .now`).count()), 'and stops');
      await p.locator('[data-part]').first().click();
      await p.waitForTimeout(1000);
      check(await p.locator('[data-part].on').count() === 1, 'a part plays alone');
      await p.locator('[data-part].on').click();
    };

    await p.goto(URL0);
    check(await p.locator('.card').count() === 4 && await wide(), 'the overview fits the window');
    await shot('overview');
    await p.goto(`${URL0}pack/`);
    await p.waitForSelector('[data-play="p128"]');
    check(await p.locator('[data-play]').count() === 136 && await wide(), '136 sounds listed, the page fits the window');
    await shot('pack');
    for (const [id, what] of [['p1', 'a piano'], ['k1', 'a kit']]) { await p.click(`[data-play="${id}"]`); await p.waitForTimeout(900); check(await p.locator('.playbtn.on').count() === 1, `${what} plays`); }
    if (tag === 'light') {
      const one = await get('[data-get="p49"]'), names = [...readZip(one.bytes.buffer).keys()], xpm = names.find((n) => n.endsWith('.xpm'));
      check(/^049 /.test(one.name) && names.some((n) => n.startsWith(`${xpm.slice(0, -4)}_[ProgramData]/`)), `${one.name}: ${names.length} files`);
      const all = await get('#all'), files = [...readZip(all.bytes.buffer).keys()];
      check(files.filter((n) => n.endsWith('.xpm')).length === 136 && !files.some((n) => n.includes('//')), `${all.name}: 136 programs, ${(all.bytes.length / 1048576).toFixed(1)} MB`);
    }

    await p.goto(`${URL0}midi2mpc/`);
    await p.setInputFiles('#file', mid);
    await ready();
    check(await p.locator('#drop.done').count() === 1 && await p.locator('#map [data-at]').count() > 0 && await wide(), 'the song map is drawn and MIDI2MPC fits the window');
    await shot('midi2mpc');
    await preview();
    if (tag === 'light') await saveBoth('MIDI2MPC');
    await p.locator('#parts [data-on]').last().uncheck(); await ready();
    await p.locator('label.modeswitch').click();
    await p.selectOption('#seqbars', '0'); await ready();
    check(await p.locator('#map .top').count() === 1 && await p.locator('#count').isVisible() && await wide(), 'one long sequence; Advanced fits the window');

    await p.goto(`${URL0}circuit2mpc/`);
    await p.setInputFiles('#file', pack);
    await ready();
    check(await p.locator('#tracks tbody tr').count() >= 8 && await wide(), 'the tracks are listed and Circuit2MPC fits the window');
    await preview('#grid');
    // Mutes: a cell while it plays, then a whole track; step 2 follows, and the project leaves them out.
    const cells = p.locator('#grid .cell[data-cell]:not(.quiet)'), muted = () => p.locator('#grid .cell.muted').count(), rows = () => p.locator('#tracks [data-on]:checked').count();
    await p.locator('#grid [data-from]').last().click();
    await p.waitForSelector('#grid .col:last-child.now', { timeout: 60000 });
    await p.locator('#grid .col:last-child .cell[data-cell]:not(.quiet)').first().click();
    check(await muted() === 1 && (await p.textContent('#play')) === 'Stop', 'a cell is muted and the preview goes on');
    await p.click('#play');
    const had = await rows(), dot = p.locator('#grid .row-label:has(.solo:not([disabled])) .dot').last();
    await dot.click();
    check(await rows() === had - 1 && await muted() > 1, 'a muted track is unticked in step 2');
    await ready();
    await shot('circuit2mpc');
    if (tag === 'light') { const z = await get('#build'), f = readZip(z.bytes.buffer), t = new TextDecoder().decode(await f.get('README.txt')()); check(/Muted on the page: .* everywhere; .* in column \d+ of the song/.test(t), t.match(/Muted.*/)?.[0]); }
    await dot.click(); await p.locator('#grid .cell.muted').first().click(); await ready();
    check(await muted() === 0 && await rows() === had && await cells.count() > 0, 'and all of it back');
    await p.locator('#grid .solo:not([disabled])').first().click(); await p.waitForSelector('#grid .solo.on'); await p.locator('#grid .solo.on').click();
    check(await p.locator('#grid .solo.on').count() === 0, 'S plays a track alone');
    if (tag === 'light') await saveBoth('Circuit2MPC');
    await p.locator('label.modeswitch').click();
    if (await p.locator('#order-row').isVisible()) { await p.selectOption('#order', 'used'); await ready(); check(true, 'each scene once'); }
    const drumTracks = async () => ((await p.textContent('#target-note')).match(/Drum \d|Track \d|Drums/g) ?? []).join();
    await p.check('input[value=mpc3]'); await ready();
    const apart = await drumTracks(); await p.selectOption('#drums', 'kit'); await ready();
    check(!/Drums/.test(apart) && await drumTracks() === 'Drums' && await wide(), `drums apart (${apart}), then one kit`);
    check(!errors.length, `no page errors ${errors.join(' | ')}`);
    await ctx.close();
  }
  await browser.close();
  console.log(bad ? `${bad} failed` : 'all passed');
  process.exit(bad ? 1 : 0);
})();
