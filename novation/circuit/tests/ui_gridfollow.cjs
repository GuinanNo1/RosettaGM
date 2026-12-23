// The zoomed drum grid and piano roll follow the play head to steps 17-32 on both DECKs, stay put when
// scrolled away by hand, and TracksDECK asks before closing with unsaved project edits. Needs the
// RosettaGM root on port 8765: node novation/circuit/tests/ui_gridfollow.cjs <Tracks pack with projects>
const { chromium } = require('playwright');
const packFile = process.argv[2];
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };

(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const run = async (deck) => {
    const p = await (await b.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
    const errors = [], tracks = deck === 'tracksdeck';
    p.on('pageerror', (e) => errors.push(e.message));
    p.setDefaultTimeout(15000);
    await p.goto(`http://localhost:8765/novation/circuit/${deck}/`);
    if (tracks) {
      await p.waitForFunction(() => window.tracksdeck?.S.pack);
      await p.click('#face [data-face=tracks]');
      await p.setInputFiles('#file-pack', packFile);
      await p.waitForFunction(() => !/^TracksGM_v/.test(tracksdeck.S.pack.fileName));
      await p.click('.view[data-view=projects]');
      await p.click('.pad.project.filled');
    }
    await p.waitForFunction((d) => window[d]?.proj.loaded, deck);
    const first = tracks ? 4 : 0;
    // The first drum gets 16 steps, the second 32, both at 1/16 (the pack's own patterns can differ).
    await p.evaluate(([d, t]) => { const pr = window[d].proj; pr.setTempo(240); for (const x of [t, t + 1]) pr.selectPattern(x, 7, {}); for (const x of [t, t + 1]) { pr.setRate(x, 7, 3); Object.assign(pr.raw(x, 7).settings, { playbackStart: 0, playbackEnd: 15, direction: 0 }); } pr.extendPattern(t + 1, 7); }, [deck, first]);
    const look = () => p.evaluate((d) => { const s = document.querySelector('.tracks .roll-scroll'), r = s.getBoundingClientRect(), pos = window[d].proj.player.position; return { left: s.scrollLeft, max: s.scrollWidth - s.clientWidth, pos }; }, deck);
    // Every 40 ms for a time: whether the head shown was in sight, and where the grid was.
    const watch = (ms) => p.evaluate(async (ms) => {
      const s = document.querySelector('.tracks .roll-scroll'), out = [], end = performance.now() + ms;
      while (performance.now() < end) {
        await new Promise((r) => setTimeout(r, 40));
        const a = s.getBoundingClientRect(), hs = [...s.querySelectorAll('.roll-head')].filter((h) => !h.hidden && h.offsetWidth).map((h) => h.getBoundingClientRect());
        if (hs.length) out.push({ left: s.scrollLeft, seen: hs.some((h) => h.left >= a.left && h.right <= a.right + 3) });
      }
      return out;
    }, ms);
    const open = async (t, kind) => {
      await p.click('.view[data-view=note]');
      await p.click(`.trk[data-track="${t}"]`);
      await p.click(kind === 'piano' ? '.rollbtn:has-text("Piano roll")' : '.rollbtn:has-text("Drum grid")');
      await p.click('.roll .rg-zfit');
      for (let i = 0; i < 3; i++) await p.click('.roll .rg-zin');
    };
    const views = tracks ? [[first + 1, 'grid'], [first, 'grid']] : [[first + 1, 'grid'], [first, 'grid'], [first + 1, 'piano']];
    for (const [t, kind] of views) {
      await open(t, kind);
      await p.evaluate(() => { document.querySelector('.tracks .roll-scroll').scrollLeft = 0; });
      check((await look()).max > 100, `${deck} ${kind}: zoomed in, wider than the view`);
      await p.keyboard.press('Space');
      const seen = await watch(4600);
      const lefts = seen.map((x) => x.left), max = (await look()).max;
      const short = t === first;   // the 16-step drum chosen: the grid follows the longer one
      check(Math.max(...lefts) > max * 0.6 && Math.min(...lefts) < max * 0.2, `${deck} ${kind}, ${short ? 'short' : 'long'} track chosen: turns to 17-32 and back (${Math.round(Math.min(...lefts))}-${Math.round(Math.max(...lefts))} of ${max})`);
      if (!short) check(seen.filter((x) => x.seen).length > seen.length * 0.95, `${deck} ${kind}: the play head stays in sight (${seen.filter((x) => x.seen).length} of ${seen.length})`);
      await p.keyboard.press('Space');
    }
    // Scrolled away by hand: it stays there until play starts again.
    await open(first + 1, 'grid');
    await p.evaluate(() => { document.querySelector('.tracks .roll-scroll').scrollLeft = 0; });
    await p.keyboard.press('Space');
    await p.waitForFunction(() => document.querySelector('.tracks .roll-scroll').scrollLeft > 300, null, { polling: 20 });
    await p.evaluate(() => { document.querySelector('.tracks .roll-scroll').scrollLeft = 0; });
    const stay = await p.evaluate(async () => { const s = document.querySelector('.tracks .roll-scroll'); let m = 0; for (let i = 0; i < 8; i++) { await new Promise((r) => setTimeout(r, 40)); m = Math.max(m, s.scrollLeft); } return m; });
    check(stay === 0, `${deck}: scrolled back by hand, it stays (${stay})`);
    await p.keyboard.press('Space');
    // Closing the tab with unsaved project edits asks first; not after Save.
    const asks = () => p.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
    check(await asks(), `${deck}: closing with unsaved project edits asks`);
    await p.click('.cbtn.save'); await p.click('.cbtn.save');
    check(!(await asks()), `${deck}: closing after Save doesn't ask`);
    check(!errors.length, `${deck}: no page errors ${errors.join(' | ')}`);
    await p.close();
  };
  await Promise.all(['tracksdeck', 'rhythmdeck'].map(run));
  await b.close();
  console.log(failed ? `${failed} FAILED` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
