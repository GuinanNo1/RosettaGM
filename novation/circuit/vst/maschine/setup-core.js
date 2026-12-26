// TraxVST screens for Maschine+: what the setup page changes. Three of Maschine's own files get a marked block each
// (from Custom when there is one, so other added pages stay, else from the export in Built-in). Take the blocks out
// again and the files are byte for byte what they were.
const SETUP = (() => {
  const CONTROLLER = 'Scripts/Maschine/MaschineMH1071/MaschineControllerMH1071.lua', CONTROL = 'Scripts/Maschine/MaschineMK3/Pages/ControlPageMK3.lua', STYLES = 'stylesheets/Maschine/HW/MaschineMH1071/MaschineMH1071Styles.txt';
  const PAGE = 'Scripts/Maschine/MaschineMH1071/Pages/TraxVSTPage.lua', SHEET = 'stylesheets/Maschine/HW/MaschineMH1071/TraxVSTPage.txt', PICTURES = 'pictures/Maschine/HW/MH1071/TraxVST/';
  const IDS = ['PAGE_DEMO', 'PAGE_TAP_TEMPO', 'PAGE_ARPEGGIATOR'];   // page numbers Maschine has and no page of the Maschine+ uses
  const BEGIN = 'TraxVST begin (added by its setup page)', END = 'TraxVST end';
  // also the blocks and files from when the plugin was called CircuitVST (0.2, 0.2.1)
  const OLD_PLUGIN = 'VST/CircuitVST.vst3', oldName = s => s.replace(/TraxVST/g, 'CircuitVST');
  const strip = t => [[BEGIN, END], [oldName(BEGIN), oldName(END)]].reduce((s, [b, e]) => s.replace(new RegExp(`(?:--|//) ${b.replace(/[()]/g, '\\$&')}[\\s\\S]*?(?:--|//) ${e}\\r?\\n`, 'g'), ''), t);
  const OWN = [PAGE, SHEET, PICTURES.slice(0, -1)], OLD_OWN = OWN.map(oldName);
  const block = (c, body, nl) => `${c} ${BEGIN}\n${body}${c} ${END}\n`.replace(/\n/g, nl);
  function before(text, line, c, body, file) {
    const at = text.indexOf(line); if (at < 0 || text.indexOf(line, at + 1) >= 0) throw new Error(`${file.split('/').pop()} isn't as expected, so nothing was changed. This setup knows Maschine 3.7.3.`);
    const start = text.lastIndexOf('\n', at) + 1; return text.slice(0, start) + block(c, body, text.includes('\r\n') ? '\r\n' : '\n') + text.slice(start);
  }
  function controller(text) {
    text = strip(text); const id = IDS.find(i => !new RegExp(`NI\\.HW\\.${i}\\b`).test(text)); if (!id) throw new Error('Other added pages use all three spare page numbers. Remove one of them first.');
    return before(text, 'self.PageManager:register(NI.HW.PAGE_POWER, MaschineMH1071.."PowerPage", "PowerPage", true)', '--', `    -- guarded: a script error while the scripts load would make Maschine drop the whole Custom folder
    if NI.HW.${id} then
        local TraxOk, TraxError = pcall(function()
            self.PageManager:register(NI.HW.${id}, MaschineMH1071.."TraxVSTPage", "TraxVSTPage", true)
            TraxVSTPage.PageID = NI.HW.${id}
        end)
        if not TraxOk then
            print("TraxVSTPage did not load: "..tostring(TraxError))
            pcall(function() self.PageManager.Pages[NI.HW.${id}] = nil end)
        end
    end
`, CONTROLLER);
  }
  function control(text) {
    text = strip(text); for (const need of ['function ControlPageMK3:setupScreenButton4()', 'ControlPageMK3 = class']) if (!text.includes(need)) throw new Error("ControlPageMK3.lua isn't as expected, so nothing was changed. This setup knows Maschine 3.7.3.");
    if (/^return\b/m.test(text)) throw new Error("ControlPageMK3.lua isn't as expected, so nothing was changed.");
    const nl = text.includes('\r\n') ? '\r\n' : '\n';
    return text + (text.endsWith('\n') ? '' : nl) + block('--', `-- Button 4 of the plug-in page reads PANEL when TraxVST has the focus, and opens its page
pcall(function()
    local Before4, BeforeDefault = ControlPageMK3.setupScreenButton4, ControlPageMK3.onScreenButtonDefault
    if not Before4 or not BeforeDefault then
        return
    end
    local function ready(Self)
        local Ok, Is = pcall(function()
            local Page = rawget(_G, "TraxVSTPage")
            return Page and not Self.Controller:getShiftPressed() and MaschineHelper:isShowingPlugins() and Page.hasFocus()
        end)
        return Ok and Is
    end
    function ControlPageMK3:setupScreenButton4()
        Before4(self)
        if ready(self) then
            self.Screen.ScreenButton[4]:style("PANEL", "HeadButton")
            self.Screen.ScreenButton[4]:setVisible(true)
            self.Screen.ScreenButton[4]:setEnabled(true)
            self.Screen.ScreenButton[4]:setSelected(false)
        end
    end
    function ControlPageMK3:onScreenButtonDefault(ButtonIdx)
        if ButtonIdx == 4 and ready(self) then
            pcall(function() self:hidePresets() end)
            pcall(TraxVSTPage.open)
            return
        end
        BeforeDefault(self, ButtonIdx)
    end
end)
`, nl);
  }
  const styles = text => before(strip(text), '@import url("Maschine/HW/MaschineMH1071/PowerPage.txt");', '//', '@import url("Maschine/HW/MaschineMH1071/TraxVSTPage.txt");\n', STYLES);

  // io: read(path) -> text or null, write(path, text or bytes), remove(path); paths below "Maschine Resources". `mine`: path -> content of the page's own files.
  const patches = [[CONTROLLER, controller], [CONTROL, control], [STYLES, styles]];
  async function add(io, version, mine) {
    const jobs = [];
    for (const [f, fn] of patches) { const t = await io.read(`Custom/${version}/${f}`) ?? await io.read(`Built-in/${version}/${f}`); if (t == null) throw new Error(`${f.split('/').pop()} isn't in the export. Press EXPORT on the Maschine+ again.`); jobs.push([f, fn(t)]); }   // all worked out before anything is written
    for (const [f, d] of [...Object.entries(mine), ...jobs]) await io.write(`Custom/${version}/${f}`, d);   // the page first, then what calls it
    await tidy(io, version, OLD_OWN);
  }
  async function tidy(io, version, files) { for (const f of files) await io.remove(`Custom/${version}/${f}`); }
  async function remove(io, version) {
    for (const [f] of [...patches].reverse()) { const p = `Custom/${version}/${f}`, t = await io.read(p); if (t == null) continue; const s = strip(t); if (s === await io.read(`Built-in/${version}/${f}`)) await io.remove(p); else if (s !== t) await io.write(p, s); }
    await tidy(io, version, [...OWN, ...OLD_OWN]);
  }
  const newest = v => v.filter(x => /^\d+(\.\d+)+$/.test(x)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).pop();
  return { add, remove, newest, OLD_PLUGIN, strip, controller, control, styles, PAGE, SHEET, PICTURES, CONTROLLER, CONTROL, STYLES };
})();
if (typeof module !== 'undefined') module.exports = SETUP;
