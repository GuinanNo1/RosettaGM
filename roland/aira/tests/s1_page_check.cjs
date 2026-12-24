// s1DECK and s1_2MIDI in a browser. Needs `python3 -m http.server 8765` in the repo root.
// node roland/aira/tests/s1_page_check.cjs <S-1 BACKUP dir> [screenshot dir]
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const [dir, shots] = process.argv.slice(2), BASE = 'http://localhost:8765/roland/aira/';
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
const files = fs.readdirSync(dir).filter((f) => /^S1_PTN.*PRM$/i.test(f)).map((f) => path.join(dir, f));
const fakeMidi = () => {
  window.__sent = [];
  const port = { id: 'o1', name: 'S-1', state: 'connected', send: (d, t) => window.__sent.push({ d: [...d], t }), clear() {} };
  navigator.requestMIDIAccess = async () => ({ inputs: new Map(), outputs: new Map([['o1', port]]), addEventListener() {} });
};
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const open = async (url, scheme = 'light', width = 1200) => {
    const ctx = await b.newContext({ viewport: { width, height: 1000 }, deviceScaleFactor: shots ? 2 : 1, colorScheme: scheme });
    await ctx.addInitScript(fakeMidi);
    const p = await ctx.newPage(); p.errors = [];
    p.on('pageerror', (e) => p.errors.push(e.message)); p.on('dialog', (d) => d.accept());
    await p.goto(BASE + url); await p.waitForFunction(() => document.querySelector('#version').textContent);
    return p;
  };
  const shot = async (p, name, opts = { fullPage: true }) => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await p.screenshot({ path: path.join(shots, name), ...opts }); } };
  const download = async (p, sel) => { const [d] = await Promise.all([p.waitForEvent('download'), p.click(sel)]); return { name: d.suggestedFilename(), data: fs.readFileSync(await d.path()) }; };

  // ---- s1_2MIDI
  let p = await open('s1-2midi/');
  await p.setInputFiles('#files', files); await p.waitForTimeout(600);
  check(/16 have notes/.test(await p.textContent('#backup-status')), `s1_2MIDI: ${await p.textContent('#backup-status')}`);
  await p.selectOption('#mode', 'run');
  check((await p.$$('.t8-pat')).length === 16, 's1_2MIDI: 16 patterns in the run');
  console.log('    ', await p.textContent('#play-status'));
  await p.click('.t8-pat[data-i="2"] .t8-mini'); await p.waitForTimeout(900);
  check(await p.$eval('.t8-pat[data-i="2"]', (e) => e.classList.contains('now')), 's1_2MIDI: the looped pattern is marked');
  await p.click('.t8-pat[data-i="2"] .t8-mini');
  const mid = await download(p, '#build');
  check(mid.data.slice(0, 4).toString() === 'MThd' && mid.name === 'S-1 1-01 to 1-16.mid', `s1_2MIDI: saved ${mid.name}`);
  for (const s of ['light', 'dark']) { await p.emulateMedia({ colorScheme: s }); await shot(p, `s1-2midi-0.1-${s}.png`); }
  check(!p.errors.length, `s1_2MIDI: no page errors ${p.errors}`);

  // ---- s1DECK
  p = await open('s1deck/');
  const D = (f, a) => p.evaluate(f, a);
  const notes = () => D(async () => { const m = await import([...performance.getEntriesByType('resource')].find((r) => /s1-pattern\.js/.test(r.name)).name); const d = window.s1deck; return m.notesOf(d.state.pats[+document.querySelector('#bank').value * 16 + +document.querySelector('#num').value]).map((n) => [n.start, n.end, n.note, n.gate]); });
  // A spot in the roll: the middle of a step on a pitch's row.
  const at = (s, note, f = 0.4) => D(([s, note, f]) => { const g = document.querySelector('#grid').getBoundingClientRect(), cw = g.width / +document.querySelector('#len').value; return { x: g.left + (s + f) * cw, y: g.top + (127 - note + 0.5) * 13 }; }, [s, note, f]);
  await p.locator('#rollbox').scrollIntoViewIfNeeded();
  let q = await at(0, 60); await p.mouse.click(q.x, q.y);
  check(JSON.stringify(await notes()) === '[[0,0,60,80]]', 'click adds a note');
  await p.waitForTimeout(700);
  q = await at(0, 60); await p.mouse.click(q.x, q.y); check((await notes()).length === 1 && await p.isVisible('#insp'), 'click on it selects, keeps it');
  await p.waitForTimeout(700);
  q = await at(4, 64); let q2 = await at(6, 64, 0.5); await p.mouse.move(q.x, q.y); await p.mouse.down(); await p.mouse.move(q2.x, q2.y, { steps: 5 }); await p.mouse.up();
  check(JSON.stringify((await notes())[1]) === '[4,6,64,50]', `drag right holds it: ${JSON.stringify(await notes())}`);
  q = await at(5, 64); q2 = await at(9, 67); await p.mouse.move(q.x, q.y); await p.mouse.down(); await p.mouse.move(q2.x, q2.y, { steps: 6 }); await p.mouse.up();
  check(JSON.stringify((await notes())[1]) === '[8,10,67,50]', `drag moves it: ${JSON.stringify(await notes())}`);
  await p.keyboard.press('ArrowLeft'); await p.keyboard.press('Shift+ArrowDown');
  check(JSON.stringify((await notes())[1]) === '[7,9,55,50]', 'arrow keys move it');
  await p.keyboard.press('Control+z'); await p.keyboard.press('Control+z'); await p.keyboard.press('Control+z');
  check(JSON.stringify((await notes())[1]) === '[4,6,64,50]', 'undo three times');
  await p.keyboard.press('Control+Shift+z'); check(JSON.stringify((await notes())[1]) === '[8,10,67,50]', 'redo');
  q = await at(9, 67); await p.mouse.dblclick(q.x, q.y); check((await notes()).length === 1, 'double-click removes');
  q = await at(12, 60); await p.mouse.dblclick(q.x, q.y); check((await notes()).length === 2, 'double-click on an empty spot leaves one note there');
  for (const n of [62, 64, 65]) { q = await at(12, n); await p.mouse.click(q.x, q.y); } q = await at(12, 66); await p.mouse.click(q.x, q.y);
  check((await notes()).length === 5 && /four notes/.test(await p.textContent('#ed-status')), 'a fifth note on a step is refused');
  await p.fill('#in-prob', '30'); await p.press('#in-prob', 'Enter'); await p.fill('#in-vel', '40'); await p.press('#in-vel', 'Enter');
  check(await D(() => { const s = window.s1deck.state.pats[0].steps[12]; return s.prob === 3 && s.v.filter((x) => x.vel === 40).length === 1; }), 'probability is per step, velocity per note');
  let z = await download(p, '#build');
  check(/^Saved 1 pattern file: 1-01/.test(await p.textContent('#build-status')) && z.data.includes('S1_PTN1-01.PRM') && !z.data.includes('S1_PTN1-02.PRM'), 'download holds only the changed pattern');

  await p.setInputFiles('#files', files); await p.waitForTimeout(600);
  check(/16 with notes/.test(await p.textContent('#start-status')) && /No patterns changed/.test(await p.textContent('#dirty')), 'backup loaded, nothing changed');
  await p.waitForTimeout(100); await p.click('#copy'); await p.selectOption('#num', '3'); await p.click('#paste-sound');
  check(/Changed: 1-04\./.test(await p.textContent('#dirty')), 'paste sound changes one pattern'); await p.click('#undo');
  check(/No patterns changed/.test(await p.textContent('#dirty')), 'undo leaves the file as it was');
  await p.selectOption('#num', '0');
  await p.check('#mo-on'); await p.uncheck('#mo-mute'); await p.click('#play'); await p.waitForTimeout(1500);
  await shot(p, 'playing.png', {});
  await p.click('#stop'); await p.waitForTimeout(400);
  const sent = await D(() => window.__sent);
  const on = sent.filter((m) => m.d[0] === 0x90), off = sent.filter((m) => m.d[0] === 0x80);
  check(on.length >= 8 && off.length >= on.length - 4 && sent.some((m) => m.d[0] === 0xb0 && m.d[1] === 123), `MIDI out: ${on.length} notes on, ${off.length} off, all notes off at stop`);
  await D(() => { const e = document.querySelector('[data-k=VCF_CUTOFF]'); e.value = 100; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); });
  check(await D(() => window.__sent.some((m) => m.d.join() === '176,74,50') && window.s1deck.state.pats[0].head.VCF_CUTOFF === 100), 'a sound slider moves the pattern and sends its controller');
  const ms = await D(() => { const t = performance.now(); document.querySelector('#undo').click(); return performance.now() - t; });
  check(ms < 150, `an edit redraws in ${Math.round(ms)} ms`);
  await p.uncheck('#mo-on');
  // The stand-in synth: every pattern is heard and none is much louder than full scale.
  const loud = await D(async () => {
    const con = AudioNode.prototype.connect; let an = null;
    AudioNode.prototype.connect = function (d, ...r) { if (d === this.context.destination) { an = this.context.createAnalyser(); an.fftSize = 32768; con.call(this, an); } return con.call(this, d, ...r); };
    const out = [], buf = new Float32Array(32768);
    for (let i = 0; i < 16; i++) {
      window.s1deck.player.play(i, true); await new Promise((r) => setTimeout(r, 750)); an.getFloatTimeDomainData(buf); window.s1deck.player.stop();
      out.push([Math.max(...buf.map(Math.abs)), Math.sqrt(buf.reduce((a, x) => a + x * x, 0) / buf.length)].map((x) => +x.toFixed(3)));
    }
    AudioNode.prototype.connect = con; return out;
  });
  console.log('     peak/RMS', JSON.stringify(loud));
  check(loud.every(([k, r]) => k < 1 && r > 0.002 && Number.isFinite(r)), 'the stand-in synth plays all 16 patterns without clipping');
  await p.selectOption('#num', '5'); check(await p.isVisible('#motions'), 'motions note shows on 1-06');
  await p.selectOption('#num', '2');
  await p.locator('#rollbox').scrollIntoViewIfNeeded();
  q = await D(() => { const e = document.querySelector('#notes i[data-n="60"]'); const r = e.getBoundingClientRect(); return { x: r.left + 4, y: r.top + 5 }; }); await p.mouse.click(q.x, q.y);
  for (const s of ['light', 'dark']) { await p.emulateMedia({ colorScheme: s }); await shot(p, `s1deck-0.1-${s}.png`); }
  check(!p.errors.length, `s1DECK: no page errors ${p.errors}`);
  p = await open('s1deck/', 'light', 390); await p.setInputFiles('#files', files); await p.waitForTimeout(600);
  check(await D(() => document.documentElement.scrollWidth <= innerWidth), 'fits a phone'); await shot(p, 's1deck-0.1-phone.png');
  p = await open('s1-2midi/', 'light', 390); await p.setInputFiles('#files', files); await p.waitForTimeout(600);
  check(await D(() => document.documentElement.scrollWidth <= innerWidth), 's1_2MIDI fits a phone');
  await b.close();
  console.log(failed ? `${failed} check(s) failed` : 'all checks passed'); process.exit(failed ? 1 : 0);
})();
