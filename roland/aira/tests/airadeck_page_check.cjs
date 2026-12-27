// AiraDECK in a browser against pretend machines, with real MIDI2Aira downloads. Needs `python3 -m http.server 8765` in the repo root.
// node roland/aira/tests/airadeck_page_check.cjs <song.mid> [screenshot dir]
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const [mid, shots] = process.argv.slice(2), BASE = 'http://localhost:8765/roland/aira/';
if (!mid) { console.log('usage: node roland/aira/tests/airadeck_page_check.cjs <song.mid> [screenshot dir]'); process.exit(1); }
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
// Machines that act on each message at its timestamp, change pattern at the end of the pattern and report it.
const fake = () => {
  const ins = new Map(), outs = new Map(), access = { inputs: ins, outputs: outs, onstatechange: null };
  window.__m = {}; window.__len = {};
  window.__plug = (name, ch = 16) => {
    const m = { now: 0, next: null, on: false, pos: 0, heard: [], clocks: 0, ch };
    const input = { id: `i-${name}`, name, state: 'connected', onmidimessage: null };
    const say = (...d) => input.onmidimessage?.({ data: Uint8Array.from(d), timeStamp: performance.now(), target: input });
    const go = (d) => { m.now = d; say(0xc0 | (m.ch - 1), d); };
    const take = ([b, d]) => {
      if (b === 0xfa) { m.on = true; m.pos = 0; m.heard = []; m.clocks = 0; }
      if (b === 0xfc) m.on = false;
      if (b === (0xc0 | (m.ch - 1))) { if (m.on) m.next = d; else go(d); }
      if (b === 0xf8 && m.on) {
        if (m.pos >= (window.__len[m.now] ?? 96)) { m.pos = 0; if (m.next !== null) { go(m.next); m.next = null; } }
        if (m.pos === 0) m.heard.push(m.now);
        m.pos++; m.clocks++;
      }
    };
    const q = []; let timer = null;
    const drain = () => { while (q.length && q[0].t <= performance.now()) take(q.shift().d); };
    setInterval(drain, 4);
    outs.set(name, { id: `o-${name}`, name, state: 'connected', send: (d, t = 0) => { q.push({ d: [...d], t }); q.sort((a, b) => a.t - b.t); } });
    ins.set(name, input); m.say = say; window.__m[name] = m; access.onstatechange?.({});
  };
  window.__unplug = (name) => { ins.delete(name); outs.delete(name); access.onstatechange?.({}); };
  navigator.requestMIDIAccess = async () => access;
};
(async () => {
  const b = await chromium.launch();
  const open = async (url, opts = {}) => {
    const ctx = await b.newContext({ viewport: { width: 1200, height: 1000 }, deviceScaleFactor: shots ? 2 : 1, ...opts });
    await ctx.addInitScript(fake);
    const p = await ctx.newPage(); p.errors = []; p.on('pageerror', (e) => p.errors.push(e.message));
    await p.goto(BASE + url); await p.waitForFunction(() => document.querySelector('#version').textContent); return p;
  };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'airadeck-'));
  let p = await open('midi2aira/');
  await p.setInputFiles('#file', mid); await p.waitForSelector('#build:visible');
  const zips = [];
  for (const id of ['#build', '#build-s1']) {
    if (!(await p.isVisible(id))) continue;
    const [d] = await Promise.all([p.waitForEvent('download'), p.click(id)]); const f = path.join(tmp, d.suggestedFilename()); await d.saveAs(f); zips.push(f);
  }
  check(zips.length === 2 && !p.errors.length, `MIDI2Aira saved ${zips.map((z) => path.basename(z)).join(', ')} ${p.errors}`);

  p = await open('airadeck/');
  check(await p.isDisabled('#play') && /Load a song/.test(await p.textContent('#why')), 'nothing to play yet');
  await p.click('#connect');
  check(/No AIRA found/.test(await p.textContent('#mach-status')), 'connected with nothing plugged in');
  await p.evaluate(() => { __plug('T-8'); __plug('Some synth'); __plug('S-1'); __plug('UM-ONE'); });
  check((await p.$$('#machines tbody tr')).length === 2, 'the T-8 and S-1 appear, other MIDI gear does not');
  await p.setInputFiles('#zips', zips[0]); await p.waitForSelector('.ad-pat');
  await p.setInputFiles('#zips', zips[1]); await p.waitForFunction(() => /T-8 and S-1/.test(document.querySelector('#song-sum').textContent));
  const n = (await p.$$('.ad-pat')).length;
  check(n > 1 && !(await p.$$('#warnings li')).length, `song: ${await p.textContent('#song-name')}, ${await p.textContent('#song-sum')}`);
  // A machine on a MIDI cable, and one that uses another channel.
  await p.click('#add'); await p.selectOption('#machines tbody tr:nth-child(3) [data-k=type]', 'j-6'); await p.selectOption('#machines tbody tr:nth-child(3) [data-k=port]', 'UM-ONE');
  await p.evaluate(() => { __m['S-1'].ch = 7; __m['S-1'].say(0xc6, 5); });
  check(/1-06/.test(await p.textContent('#machines tbody tr:nth-child(2)')), 'the S-1 reports its pattern'); await p.click('[data-act=ch]');
  await p.waitForTimeout(250);
  check(await p.evaluate(() => airadeck.state.machines[1].ch === 7 && ['T-8', 'S-1', 'UM-ONE'].every((k) => __m[k].now === airadeck.player.sections[0].slot)), 'its channel is taken over; all on the first pattern');
  await p.click('#machines tbody tr:nth-child(1) [data-act=test]'); await p.waitForTimeout(300);
  const away = await p.evaluate(() => __m['T-8'].now); await p.waitForTimeout(1300);
  check(away === 1 && await p.evaluate(() => __m['T-8'].now === 0), 'Test moves one machine and puts it back');

  // The last three patterns, fast.
  await p.selectOption('#from', { index: Math.max(0, n - 3) }); await p.fill('#tempo', '300'); await p.press('#tempo', 'Enter');
  await p.evaluate(() => { for (const s of airadeck.player.sections) __len[s.slot] = s.clocks; });
  const want = await p.evaluate(() => airadeck.player.sections.map((s) => s.slot)), ms = await p.evaluate(() => airadeck.player.sections.reduce((a, s) => a + s.clocks, 0) * 60000 / 300 / 24);
  await p.locator('h1').click(); await p.keyboard.press('Space'); await p.waitForTimeout(ms * 0.5);
  check(await p.$eval('.ad-pat.now b', (e) => !!e.textContent), 'the pattern playing is marked');
  if (shots) {
    fs.mkdirSync(shots, { recursive: true });
    for (const s of ['light', 'dark']) {
      const q = await open('airadeck/', { colorScheme: s }); await q.click('#connect'); await q.evaluate(() => { __plug('T-8'); __plug('S-1'); });
      await q.setInputFiles('#zips', zips); await q.waitForSelector('.ad-pat'); await q.click('.ad-pat:nth-child(2)'); await q.click('#play'); await q.waitForTimeout(1800);
      await q.screenshot({ path: path.join(shots, `airadeck-0.1-${s}.png`), fullPage: true }); await q.close();
    }
  }
  await p.waitForTimeout(ms * 0.5 + 1200);
  const heard = await p.evaluate(() => ['T-8', 'S-1', 'UM-ONE'].map((k) => ({ h: __m[k].heard, c: __m[k].clocks, on: __m[k].on, now: __m[k].now })));
  check(heard.every((m) => m.h.join() === want.join() && !m.on && m.now === want[0]), `all three played ${want.map((x) => x + 1)} and went back: ${JSON.stringify(heard)}`);
  check(await p.evaluate(() => !__m['Some synth'].clocks), 'nothing went to other gear');
  await p.click('#log-box summary'); await p.waitForTimeout(100); const log = await p.textContent('#log');
  check(/End of the song/.test(log) && /S-1 says/.test(log), 'the log has both sides');
  console.log(log.split('\n').slice(0, 14).map((l) => `     ${l}`).join('\n'));
  // Unplug one while playing.
  await p.click('#play'); await p.waitForTimeout(900); await p.evaluate(() => __unplug('S-1')); await p.waitForTimeout(300);
  check(await p.evaluate(() => airadeck.player.running && __m['T-8'].on) && /Not connected/.test(await p.textContent('#machines tbody tr:nth-child(2)')), 'unplugging the S-1 leaves the rest playing');
  await p.click('#play'); await p.waitForTimeout(400); check(await p.evaluate(() => !__m['T-8'].on), 'Stop');
  await p.reload(); await p.click('#connect').catch(() => {}); 
  check(!p.errors.length, `no page errors ${p.errors}`);
  p = await open('airadeck/', { viewport: { width: 390, height: 800 } }); await p.evaluate(() => __plug('T-8')); await p.click('#connect'); await p.setInputFiles('#zips', zips); await p.waitForSelector('.ad-pat');
  check(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'fits a phone');
  await b.close(); fs.rmSync(tmp, { recursive: true });
  console.log(failed ? `${failed} check(s) failed` : 'all checks passed'); process.exit(failed ? 1 : 0);
})();
