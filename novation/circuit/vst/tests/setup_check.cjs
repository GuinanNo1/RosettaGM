// The Maschine+ setup page in Chromium, on a made-up card (none of Native Instruments' files): setup_check.cjs <setup.html> [screenshot.png]
const fs = require('fs'), http = require('http'), os = require('os'), path = require('path'), { execFileSync } = require('child_process'), { chromium } = require('playwright');
const S = require('../maschine/setup-core.js'), html = fs.readFileSync(process.argv[2]); let bad = 0; const ok = (c, w) => { console.log((c ? 'ok   ' : 'FAIL ') + w); bad += !c; };
const REG = '    self.PageManager:register(NI.HW.PAGE_POWER, MaschineMH1071.."PowerPage", "PowerPage", true)\n', CTL = 'function C:createPages()\n' + REG + 'end\n';
const PLUG = `ControlPageMK3 = class( 'ControlPageMK3', ControlPageStudio )\nfunction ControlPageMK3:setupScreenButton4()\n    Log = "save"\nend\nfunction ControlPageMK3:hidePresets() end\n`, CSS = '@import url("Maschine/HW/MaschineMH1071/PowerPage.txt");\r\n@import url("x.txt");\r\n';
const other = { [S.CONTROLLER]: CTL.replace(REG, REG + '    self.PageManager:register(NI.HW.PAGE_DEMO, "PanelPage")\n'), [S.CONTROL]: PLUG + 'function ControlPageMK3:onScreenButtonDefault(i) Log = "other "..i end\n', [S.STYLES]: CSS + '@import url("PanelPage.txt");\r\n' };
const built = { [S.CONTROLLER]: CTL, [S.CONTROL]: PLUG, [S.STYLES]: CSS };
const card = (dir, files) => Object.fromEntries(Object.entries(files).map(([k, v]) => [`Maschine Resources/${dir}/3.7.3/${k}`, v]));
(async () => {
  const srv = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(html); }).listen(0); const url = `http://localhost:${srv.address().port}/`, b = await chromium.launch(), out = [];
  for (const [name, files] of [['no export', { 'VST/x': '1' }], ['plain card', { ...card('Built-in', built), 'Maschine Resources/Built-in/3.7.2/x': '1' }], ['card with another panel', { ...card('Built-in', built), ...card('Custom', other) }], ['another Maschine version', card('Built-in', { ...built, [S.CONTROLLER]: 'something else' })]]) {
    console.log('-- ' + name); const c = await b.newContext(), p = await c.newPage(); p.on('pageerror', e => ok(false, 'script error ' + e)); await p.goto(url);
    await p.evaluate(async files => {
      const top = await (await navigator.storage.getDirectory()).getDirectoryHandle('Native Instruments', { create: true }); window.top_ = top;
      for (const [k, v] of Object.entries(files)) { const q = k.split('/'); let d = top; for (const x of q.slice(0, -1)) d = await d.getDirectoryHandle(x, { create: true }); const w = await (await d.getFileHandle(q.pop(), { create: true })).createWritable(); await w.write(v); await w.close(); }
      window.showDirectoryPicker = async () => top;
      window.all_ = async () => { const o = {}; const walk = async (d, at) => { for await (const [n, h] of d.entries()) if (h.kind === 'directory') await walk(h, at + n + '/'); else o[at + n] = await (await h.getFile()).text(); }; await walk(top, ''); return o; };
    }, files);
    const say = () => p.textContent('#say'), done = () => p.waitForFunction(() => !document.getElementById('say').textContent.startsWith('Working') && !document.getElementById('pick').disabled);
    await p.click('#pick'); await p.waitForFunction(() => document.getElementById('say').textContent); console.log('     ' + await say());
    if (name === 'no export') { ok(await p.isDisabled('#add'), 'nothing to add yet'); await c.close(); continue; }
    if (name.startsWith('another')) { await p.click('#add'); await done(); const a = await p.evaluate(() => all_()); console.log('     ' + await say()); ok(!Object.keys(a).some(k => k.includes('/Custom/')), 'nothing is written'); await c.close(); continue; }
    await p.click('#add'); await done(); const one = await p.evaluate(() => all_()); console.log('     ' + (await say()).replace(/\n/g, ' '));
    if (process.argv[3] && name === 'plain card') await p.screenshot({ path: process.argv[3], fullPage: true });
    ok(Object.keys(one).filter(k => k.includes('/Custom/3.7.3/')).length === 25, 'page, stylesheet, 20 pictures and 3 changed files');
    await p.click('#add'); await done(); const two = await p.evaluate(() => all_()); ok(JSON.stringify(one) === JSON.stringify(two), 'a second time changes nothing');
    const at = f => two[`Maschine Resources/Custom/3.7.3/${f}`];
    ok(at(S.CONTROLLER).includes(`register(NI.HW.${name === 'plain card' ? 'PAGE_DEMO' : 'PAGE_TAP_TEMPO'}, MaschineMH1071.."TraxVSTPage"`), 'takes a free page number');
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'setup-')); for (const f of [S.CONTROLLER, S.CONTROL, S.PAGE]) { fs.writeFileSync(path.join(d, path.basename(f)), at(f)); execFileSync('luac5.4', ['-p', path.join(d, path.basename(f))]); }
    fs.writeFileSync(path.join(d, 't.lua'), `ControlPageStudio = { onScreenButtonDefault = function(_, i) Log = "default "..i end }\nfunction class(_, b) return setmetatable({}, { __index = b }) end\nMaschineHelper = { isShowingPlugins = function() return true end }\nlocal focus, shift, opened = true, false, 0\nTraxVSTPage = { hasFocus = function() return focus end, open = function() opened = opened + 1 end }\ndofile("${d}/ControlPageMK3.lua")\nlocal text = "" local b = setmetatable({ style = function(_, t) text = t end }, { __index = function() return function() end end })\nlocal p = setmetatable({ Screen = { ScreenButton = { [4] = b } }, Controller = { getShiftPressed = function() return shift end } }, { __index = ControlPageMK3 })\np:setupScreenButton4() assert(text == "PANEL") p:onScreenButtonDefault(4) assert(opened == 1) p:onScreenButtonDefault(3) assert(Log:match("3$"))\ntext = "" shift = true p:setupScreenButton4() assert(text == "" and Log == "save") shift = false focus = false p:onScreenButtonDefault(4) assert(opened == 1 and Log == "${name === 'plain card' ? 'default' : 'other'} 4")\nTraxVSTPage = nil setmetatable(_G, { __index = function(_, k) error(k) end }) p:setupScreenButton4() p:onScreenButtonDefault(4) assert(opened == 1)`);
    try { execFileSync('lua5.4', [path.join(d, 't.lua')]); ok(true, 'button 4 is PANEL for TraxVST and what it was for the rest'); } catch (e) { ok(false, String(e.stderr)); } fs.rmSync(d, { recursive: true });
    // The same card as 0.2 left it, with the plugin's old name: only the new one is there afterwards.
    await p.evaluate(async () => { const put = async (k, v) => { const q = k.split('/'); let d = top_; for (const x of q.slice(0, -1)) d = await d.getDirectoryHandle(x, { create: true }); const w = await (await d.getFileHandle(q.pop(), { create: true })).createWritable(); await w.write(v); await w.close(); };
      const now = await all_(); await top_.removeEntry('Maschine Resources', { recursive: true }); for (const [k, v] of Object.entries(now)) if (k.startsWith('Maschine')) await put(k.replace(/TraxVST/g, 'CircuitVST'), v.replace(/TraxVST/g, 'CircuitVST')); await put('VST/CircuitVST.vst3/x', '1'); });
    await p.click('#add'); await done(); const four = await p.evaluate(() => all_()), text = o => Object.entries(o).filter(([k]) => k.startsWith('Maschine') && /\.(lua|txt)$/.test(k)).sort();
    ok(JSON.stringify(text(four)) === JSON.stringify(text(two)) && !Object.keys(four).some(k => /CircuitVST/.test(k) && !k.startsWith('VST/CircuitVST Packs')), 'a card set up as CircuitVST becomes TraxVST');
    await p.click('#remove'); await done(); const end = await p.evaluate(() => all_()); console.log('     ' + await say()); const rest = Object.fromEntries(Object.entries(end).filter(([k]) => !k.startsWith('VST/')));
    ok(JSON.stringify(Object.entries(rest).sort()) === JSON.stringify(Object.entries(files).sort()), 'removing leaves the card as it was'); await c.close();
  }
  await b.close(); srv.close(); console.log(bad ? bad + ' FAILED' : 'all passed'); process.exit(bad ? 1 : 0);
})();
