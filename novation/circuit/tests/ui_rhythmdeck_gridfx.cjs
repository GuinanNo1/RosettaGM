// RhythmDECK 0.13: Grid FX pads (hold, Latch, one per type), that they change the sound, and the
// reverb and delay in the browser against the numbers in tests/rd_fx.mjs.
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
    await p.screenshot({ path: path.join(out, `rhythmdeck-0.13-gridfx-${scheme}.png`) });
    await pad(3).click(); await pad(11).click(); check(!(await on()).length, 'pressed again: off');
    await pad(8).click(); check(String(await on()) === '8', 'Phaser plays'); await pad(8).click();
    // The mixer itself, rendered: a click through one strip's sends.
    const heard = await p.evaluate(async () => {
      const { RhythmMixer } = await import('/novation/circuit/js/rd/rmixer.js?v=20261227b');
      const base = window.rhythmdeck.proj.player.mixer.mix;
      const render = async (reverb, delay) => {
        const c = new OfflineAudioContext(2, 48000 * 3, 48000), m = new RhythmMixer(c, c.destination);
        m.apply({ ...base, tempo: 90, bypass: false, filter: { cutoff: 64, resonance: 30 }, reverb: { type: 2, decay: 64, damping: 64 }, delay: { time: 32, sync: 0, feedback: 64, width: 127, ratio: 0, slew: 5 },
          tracks: base.tracks.map((t) => ({ ...t, level: 127, pan: 64, reverb, delay, sidechain: null })) });
        const b = c.createBuffer(1, 4800, 48000); b.getChannelData(0).forEach((_, i, d) => { d[i] = 0.5 * Math.sin(2 * Math.PI * 1000 * i / 48000); });
        const s = c.createBufferSource(); s.buffer = b; s.connect(m.strips[0].input); s.start(1);
        const o = await c.startRendering();
        return (ch, a, z) => { const d = o.getChannelData(ch); let q = 0; for (let i = Math.round(a * 48000); i < z * 48000; i++) q += d[i] ** 2; return Math.sqrt(q / ((z - a) * 48000)); };
      };
      const db = (x) => 20 * Math.log10(x), e = await render(0, 127), r = await render(127, 0);
      return { one: db(e(0, 1.19, 1.25) / e(0, 1.02, 1.08)), two: db(e(1, 1.361, 1.421) / e(0, 1.02, 1.08)), tail: db(r(0, 1.2, 1.3) / r(0, 1.45, 1.55)), wet: db(r(0, 1.12, 1.2) / e(0, 1.02, 1.08)) };
    });
    check(Math.abs(heard.one) < 0.5 && Math.abs(heard.two + 6) < 0.6, `Delay: echoes at ${heard.one.toFixed(1)} and ${heard.two.toFixed(1)} dB (0 and -6)`);
    check(heard.tail > 15 && heard.tail < 27 && heard.wet < 0 && heard.wet > -30, `Reverb: ${heard.tail.toFixed(1)} dB down in 0.25 s (about 21), starts at ${heard.wet.toFixed(1)} dB`);
    // The sound: a steady tone through the mixer, with the Gater on.
    const quiet = await p.evaluate(async () => {
      const { proj } = window.rhythmdeck, pl = proj.player, c = pl.ensure();
      await c.resume();
      const o = c.createOscillator(), an = c.createAnalyser(); an.fftSize = 256;
      o.connect(pl.mixer.bus); o.start();
      const share = async () => { const src = pl.mixer.out; src.connect(an); let q = 0, n = 0; const buf = new Float32Array(256), end = c.currentTime + 1.5; while (c.currentTime < end) { an.getFloatTimeDomainData(buf); n++; if (Math.max(...buf.map(Math.abs)) < 0.01) q++; await new Promise((r) => setTimeout(r, 4)); } src.disconnect(an); return q / n; };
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
