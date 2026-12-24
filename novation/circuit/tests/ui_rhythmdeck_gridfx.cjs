// RhythmDECK 0.11: Grid FX pads (hold, Latch, one per type) and that they change the sound.
// Needs `python3 -m http.server 8765` running in the repo root.
// node tests/ui_rhythmdeck_gridfx.cjs <pack with Grid FX, e.g. VoodooFX> [out dir]
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const [pack, out = '/tmp/rhythmdeck-gridfx'] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };

(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  for (const scheme of ['dark', 'light']) {
    const p = await (await b.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2, colorScheme: scheme })).newPage();
    p.setDefaultTimeout(8000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto('http://localhost:8765/novation/circuit/rhythmdeck/');
    await p.waitForFunction(() => window.rhythmdeck?.proj.loaded, null, { timeout: 20000 });
    p.on('dialog', (d) => d.accept());
    await p.setInputFiles('#file-pack', pack);
    await p.waitForFunction(() => /Voodoo/.test(window.rhythmdeck.proj.song?.name) && document.querySelector('#toast'), null, { timeout: 60000 });
    await p.waitForTimeout(500);
    await p.click('button[data-view="mixer"]'); await p.click('button[data-view="mixer"]');
    const pad = (i) => p.locator(`.pad[data-gfx="${i}"]`);
    const on = () => p.evaluate(() => window.rhythmdeck.proj.gridFx.active());
    check((await pad(0).innerText()).replace(/\s+/g, ' ') === 'Beat Repeat 1/4', `pad 17 says ${await pad(0).innerText()}`);
    const hold = async (i) => { const r = await pad(i).boundingBox(); await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2); await p.mouse.down(); };
    await hold(0); check(String(await on()) === '0', 'held: on');
    await p.mouse.up(); check(!(await on()).length, 'let go: off');
    await p.click('.pad[data-gfxlatch]');
    await pad(9).click(); check(String(await on()) === '9', 'Latch: stays on');
    await pad(11).click(); check(String(await on()) === '11', 'a second Gater takes over');
    await pad(3).click(); check(String((await on()).sort()) === '11,3', 'Beat Repeat runs with it');
    await p.screenshot({ path: path.join(out, `rhythmdeck-0.11-gridfx-${scheme}.png`) });
    await pad(3).click(); await pad(11).click(); check(!(await on()).length, 'pressed again: off');
    await pad(8).click(); check(!(await on()).length, 'Phaser: only a message');
    // The sound: a steady tone through the mixer, with the Gater on.
    const quiet = await p.evaluate(async () => {
      const { proj } = window.rhythmdeck, pl = proj.player, c = pl.ensure();
      await c.resume();
      const o = c.createOscillator(), an = c.createAnalyser(); an.fftSize = 256;
      o.connect(pl.mixer.bus); o.start();
      const share = async () => { const src = proj.gridFx.node ?? pl.mixer.out; src.connect(an); let q = 0, n = 0; const buf = new Float32Array(256), end = c.currentTime + 1.5; while (c.currentTime < end) { an.getFloatTimeDomainData(buf); n++; if (Math.max(...buf.map(Math.abs)) < 0.01) q++; await new Promise((r) => setTimeout(r, 4)); } src.disconnect(an); return q / n; };
      const before = await share();
      proj.gridFx.press(9); await new Promise((r) => setTimeout(r, 100));
      const during = await share();
      proj.gridFx.press(9); await new Promise((r) => setTimeout(r, 100));
      const after = await share();
      o.stop();
      return [before, during, after];
    });
    check(quiet[0] < 0.05 && quiet[1] > 0.25 && quiet[1] < 0.75 && quiet[2] < 0.05, `Gater silences about half the time (${quiet.map((x) => x.toFixed(2))})`);
    await p.click('.pad[data-gfxlatch]');
    await p.evaluate(() => window.rhythmdeck.proj.play());
    await p.waitForTimeout(300);
    await hold(0); await p.waitForTimeout(500); check((await on()).length === 1, 'while playing');
    await p.click('button[data-view="fx"]').catch(() => {}); await p.mouse.up();
    check(!(await on()).length, 'leaving the view lets go');
    check(!errors.length, `no page errors ${errors.join(' | ')}`);
    await p.close();
  }
  await b.close();
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
