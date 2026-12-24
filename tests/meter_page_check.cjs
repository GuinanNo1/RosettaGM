// The MIDI2 pages with a song that opens in 3/4 and runs in 4/4 (docs/meter-handoff.md): the page says 4/4 and
// shows the note, and a plain 4/4 song shows none. Repo root on port 8765.
// Advanced mode, where MIDI2Circuit, MIDI2Rhythm and MIDI2Move show their notes; MIDI2EP shows its after Build.
// MIDI2SH4d needs a backup from an SH-4d, so it isn't here.
// node tests/meter_page_check.cjs [screenshot folder]
const { chromium } = require('playwright');
const path = require('path');

const out = process.argv[2] || '';
const PAGES = ['novation/circuit/midi2circuit', 'novation/circuit/midi2rhythm', 'teenage-engineering/ep/midi2ep', 'native-instruments/maschine/midi2maschine',
  'ableton/move/midi2move', 'yamaha/seqtrak/midi2seqtrak', 'roland/aira/midi2aira'];
let failed = 0;
const check = (ok, what) => { if (!ok) { failed++; console.log(`FAIL ${what}`); } };

async function run(browser, page, songs) {
  const name = page.split('/').pop();
  for (const scheme of out ? ['light', 'dark'] : ['light']) {
    const ctx = await browser.newContext({ colorScheme: scheme, viewport: { width: 1200, height: 900 }, deviceScaleFactor: out ? 2 : 1 });
    const p = await ctx.newPage(), errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(`http://localhost:8765/${page}/`);
    await p.waitForTimeout(1500);
    await p.evaluate(() => document.documentElement.classList.contains('simple') && document.querySelector('#advanced')?.click());
    const load = async (song, wait) => {
      await p.setInputFiles('#file', { name: `${song}.mid`, mimeType: 'audio/midi', buffer: Buffer.from(songs[song].bytes) });
      if (name === 'midi2ep') { await p.waitForSelector('#build:visible:enabled'); await p.click('#build'); await p.waitForSelector('#warnings li, #report-notes:not(:empty), #summary:not(:empty)', { state: 'attached' }); }
      await p.waitForFunction(wait, null, { timeout: 20000 }).catch(() => {});
      return p.locator('main').innerText();
    };
    let t = await load('wii-shop-like', () => /The file starts in 3\/4/.test(document.querySelector('main').innerText));
    check((t.match(/The file starts in 3\/4, but most of it is in 4\/4/g) ?? []).length === 1, `${name}: the note shows once`);
    check(!/time signature changes/i.test(t.replace(/tempo and time signature changes/gi, '').replace(/time signature changes \(the/gi, '')), `${name}: no warning about later changes`);
    if (out) {
      const note = p.locator('#warnings li', { hasText: 'The file starts in' }).first();
      if (await note.count()) await note.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {});
      await p.screenshot({ path: path.join(out, `${name}-${scheme}.png`) });
    }
    t = await load('plain-4-4', () => !/The file starts in 3\/4/.test(document.querySelector('main').innerText));
    check(!/The file starts in/.test(t), `${name}: no note for a plain 4/4 song`);
    check(!errors.length, `${name}: ${errors.join('; ')}`);
    await ctx.close();
  }
  console.log(`checked ${name}`);
}

(async () => {
  const { SONGS } = await import('./meter-songs.mjs');
  const browser = await chromium.launch();
  await Promise.all(PAGES.map((p) => run(browser, p, SONGS)));
  await browser.close();
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
