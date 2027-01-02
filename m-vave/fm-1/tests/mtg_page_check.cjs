// The MiniTraxGM page in a browser, with the repo root on port 8765: both sound sets, their clips and demo files.
//   node m-vave/fm-1/tests/mtg_page_check.cjs [screenshot folder]
const { chromium } = require('playwright');
const path = require('path');
const out = process.argv[2];
let bad = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok    ' : 'FAILED'} ${what}`); if (!ok) bad++; };
(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const p = await browser.newPage({ viewport: { width: 1180, height: 900 }, deviceScaleFactor: out ? 2 : 1 }), errors = [], asked = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('request', (r) => asked.push(r.url()));
  await p.goto('http://localhost:8765/m-vave/fm-1/pack/');
  await p.waitForSelector('[data-gm="128"]');
  const link = () => p.locator('#try .btn:visible').getAttribute('href');
  for (const [set, dir] of [['synth', 'audio/'], ['sampled', 'audio/sampled/']]) {
    await p.check(`[name=set][value=${set}]`);
    check(await p.locator('#instruments .playbtn').count() === 128, `${set}: 128 sounds`);
    for (const [sel, file] of [['[data-gm="49"]', '049.mp3'], ['[data-demo="pop"]', 'demo-pop.mp3']]) {
      await p.click(sel);
      await p.waitForTimeout(400);
      check(asked.some((u) => u.includes(`fm-1/${dir}${file}`)) && await p.locator(`${sel}.on`).count() === 1, `${set}: ${file} plays`);
      await p.click(sel);
    }
    const r = await p.request.get(new URL(await link(), p.url()).href);
    check(r.ok() && /sampled/.test(await link()) === (set === 'sampled'), `${set}: its demo file, ${Math.round((await r.body()).length / 1024)} KB`);
    if (out) await p.screenshot({ path: path.join(out, `minitraxgm-${set}.png`) });
  }
  const gone = await p.evaluate(async () => (await Promise.all(Array.from({ length: 128 }, (_, i) => fetch(`../audio/sampled/${String(i + 1).padStart(3, '0')}.mp3`, { method: 'HEAD' }).then((r) => r.ok)))).filter((ok) => !ok).length);
  check(!gone, 'every sampled clip is there');
  await p.click('[data-gm="1"]');
  await p.check('[name=set][value=synth]');
  check(await p.locator('.playbtn.on').count() === 0, 'changing the set stops the clip');
  await p.setViewportSize({ width: 390, height: 800 });
  check(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no sideways scroll on a phone');
  check(!errors.length, `no page errors ${errors.join('; ')}`);
  await browser.close();
  console.log(bad ? `${bad} failed` : 'all good');
  process.exit(bad ? 1 : 0);
})();
