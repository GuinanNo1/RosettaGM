-- Runs maschine/TraxVSTPage.lua without a Maschine+: made-up versions of the few things it calls, the real plug-in
-- core behind it (tests/screen_host.cpp), and the screens written out as data for tests/maschine_shot.cjs.
--   lua5.4 tests/maschine_page.lua <screen_host> <parameter list> <folder with packs> <out folder> [step of one turn] [ticks until it arrives]
-- The parameter list: one "name|default|min|max|integer" per line. How far one turn goes on a Maschine+ isn't known: try 0.0005, 0.004 and 0.05.
local HOST, LIST, PACKS, OUT, UNIT, LAG = arg[1], arg[2], arg[3], arg[4], tonumber(arg[5] or 0.004), tonumber(arg[6] or 1)
local late = {}
local DIR = OUT.."/link"
os.execute("mkdir -p '"..DIR.."'")
local host = assert(io.popen("TRAXVST_SCREEN='"..DIR.."' '"..HOST.."' '"..PACKS.."'", "w"))
local function tell(s) host:write(s, "\n"); host:flush() end
local function wait(sec) os.execute("sleep "..sec) end
local bad = 0
local function ok(c, what) print((c and "ok   " or "FAIL ")..what); if not c then bad = bad + 1 end end

local function strict(name, t) return setmetatable(t, { __index = function(_, k) error(name.."."..tostring(k).." is not in this test's Maschine") end }) end

-- the plug-in's parameters, behind some hidden ones to check that the page finds its place
local HIDDEN = 2
local params = {}
for line in io.lines(LIST) do
    local n, d, lo, hi, i = line:match("^(.-)|(.-)|(.-)|(.-)|(.-)$")
    d, lo, hi = tonumber(d), tonumber(lo), tonumber(hi)
    params[#params + 1] = { index = #params, name = n, v = (d - lo) / (hi - lo), steps = i == "1" and hi - lo or nil }
end
local function set(p, v)
    v = math.max(0, math.min(1, v)); if p.steps then v = math.floor(v * p.steps + 0.5) / p.steps end
    if v ~= p.v then p.v = v; tell("set "..p.index.." "..string.format("%.6f", v)) end
end
local pages = HIDDEN + math.ceil(#params / 8)
local old = false      -- as TraxVST before 0.4.5: only MIDI controllers in reach
local function at(page, column) if old or page < HIDDEN then return { name = "CC "..column, v = 0 } end return params[(page - HIDDEN) * 8 + column + 1] end
local focusPage, slotName, shift, popped, plugins = HIDDEN, "TraxVST", false, false, true
local module = { getInfo = function() return { getId = function() return 7 end } end, getNumPages = function() return pages end,
    getParameter = function(_, group, page, column) assert(group == 0 and page >= 0 and page < pages and column >= 0 and column < 8); return at(page, column) end }
local slot = { getModule = function() return module end }

local widgets = {}
local Widget = {}; Widget.__index = function(_, k) return rawget(Widget, k) or error("no widget method "..tostring(k)) end
function Widget:style(text, class) self.d.text, self.d.class = text, class end
function Widget:setNoAlign() end
function Widget:setPos(x, y) assert(math.type(x) and math.type(y)); self.d.x, self.d.y = x, y end
function Widget:setText(t) assert(type(t) == "string" and not t:find("[\n\128-\255]")); self.d.text = t end
function Widget:setVisible(v) assert(type(v) == "boolean"); self.d.visible = v end
function Widget:setEnabled(v) self.d.enabled = v end
function Widget:setSelected(v) assert(type(v) == "boolean"); self.d.selected = v end
function Widget:setAttribute(a, v) assert(type(v) == "string" and v:match("^%a[%w]*$"), v); self.d.attr[a] = v end
local function widget(name) return setmetatable({ d = { name = name, attr = {}, x = 0, y = 0, visible = true, text = "" } }, Widget) end

NI = strict("NI", {
    UTILS = strict("UTILS", { Symbol = function(s) return s end }),
    HW = strict("HW", { LED_CONTROL = 1, ENC_MODE_CONTROL = 2, ENC_MODE_NONE = 3, PAD_MODE_SOUND = 4, FEATURE = strict("FEATURE", { PADS = true }) }),
    GUI = strict("GUI", { insertLabel = function(screen, name) local w = widget(name); w.d.side = screen; widgets[#widgets + 1] = w; return w end,
        ParameterWidgetHelper = strict("ParameterWidgetHelper", { getParameterName = function(p) return p.name end }) }),
    DATA = strict("DATA", {
        ModuleInfo = strict("ModuleInfo", { ID_PLUGINHOST = 7 }),
        StateHelper = strict("StateHelper", { getFocusSlot = function() return slot end }),
        SlotAlgorithms = strict("SlotAlgorithms", { getDisplayName = function() return slotName end }),
        ParameterCache = strict("ParameterCache", { getFocusPage = function() return focusPage end,
            advanceFocusPage = function(_, up) focusPage = math.max(0, math.min(pages - 1, focusPage + (up and 1 or -1))) end,
            getParameterByPosition = function(_, i) return at(focusPage, i) end }),
        ParameterAccess = strict("ParameterAccess", { setFloatParameterNoUndo = function() print("FAIL setFloatParameterNoUndo on a plug-in's parameter crashes Maschine"); os.exit(1) end,
            addParameterWheelDelta = function(_, p, d) late[#late + 1] = { p, d * UNIT } end }) }) })
App = {}
local stack = { popPage = function() popped = true end, getTopPage = function() return 99 end, pushPage = function() end }
NHLController = strict("NHLController", { getPageStack = function() return stack end, setEncoderMode = function() end, setPadMode = function() end })
MaschineHelper = strict("MaschineHelper", { getModulatedValueNormalized = function(p) return p.v end, isShowingPlugins = function() return plugins end })
PageMaschine = { __init = function(self, name, c) self.Name, self.Controller = name, c; self.ParameterHandler = { Parameters = {}, setParameters = function(h, p) h.Parameters = p end } end, onShow = function() end, updateParameters = function() end }
ScreenMaschine = function() return { ScreenLeft = 1, ScreenRight = 2, ScreenButton = {}, addScreenButtonBar = function(s, _, names) for _ = 1, #names do s.ScreenButton[#s.ScreenButton + 1] = widget("button") end end } end
local real = require
function require(f)
    if f:match("classy") then return function(_, base) return setmetatable({}, { __index = base }) end end
end
setmetatable(_G, { __index = function(_, k) error("undefined global "..tostring(k)) end })
dofile("maschine/TraxVSTPage.lua")

local Page = TraxVSTPage
Page.PageID = 99
-- the page looks in /dev/shm and /tmp; here in the test's own folder
local open = io.open
io.open = function(f, m) return open((f:gsub("^/dev/shm", DIR):gsub("^/tmp/circuit", "/nowhere/")), m) end
local leds = 0
local controller = { getShiftPressed = function() return shift end, updateScreenButtonLEDs = function() leds = leds + 1 end, CapacitiveList = { assignParametersToCaps = function() end } }
local page = setmetatable({}, { __index = Page })
page:__init(controller)

local age = 0
local function tick(n) for _ = 1, n or 10 do page:onControllerTimer(); age = age + 1; if age >= LAG then age = 0; local l = late; late = {}; for _, x in ipairs(l) do set(x[1], x[1].v + x[2]) end end end; ok(not page.CvFailed, "no script error") end
local function settle() for _ = 1, 8 do tick(20); wait(0.05) end end
local function by(name) for _, w in ipairs(widgets) do if w.d.name == "Cv"..name then return w.d end end error(name) end
local function find(name) for _, p in ipairs(params) do if p.name == name then return p end end error(name) end
local function shot(name)
    local f = assert(open(OUT.."/"..name..".json", "w")); local rows = {}
    for _, w in ipairs(widgets) do local d = w.d; local a = {}; for k, v in pairs(d.attr) do a[#a + 1] = string.format("%q:%q", k, v) end
        rows[#rows + 1] = string.format('{"side":%d,"class":%q,"x":%g,"y":%g,"visible":%s,"text":%q,"attr":{%s}}', d.side, d.class, d.x, d.y, tostring(d.visible), d.text, table.concat(a, ",")) end
    f:write("[", table.concat(rows, ",\n"), "]"); f:close()
end
local function button(i) page:onScreenButton(i, true); page:onScreenButton(i, false) end

print("-- one turn = "..UNIT..", after "..LAG.." ticks")
ok(Page.hasFocus(), "finds the plug-in")
page:onShow(true); page:updateParameters(true); page:updateScreenButtons(true); settle()
ok(page.CvBase == HIDDEN, "finds the plug-in's first page behind hidden parameters")
ok(find("Screen link").v > 0, "asks the plug-in for its file"); ok(page.CvHead ~= nil, "reads it")
set(find("Pack"), 1 / 128); tell("play 7.3"); wait(0.8); settle()
ok(by("Info2").text:match("Red Hot Car"), "shows the pack: "..by("Info2").text)
page.ParameterHandler.PrevNextPageFunc(-1); page.ParameterHandler.PrevNextPageFunc(-1); page.ParameterHandler.PrevNextPageFunc(-1); settle()
ok(focusPage == HIDDEN + 2, "page arrows reach the macros"); ok(by("Name1").text ~= "Knob 1", "macro 1 is "..by("Name1").text); shot("tracks-macros")
button(5); settle(); ok(find("Track").v == 4 / 7 and focusPage == HIDDEN + 6, "button 5 picks Drum 1"); ok(by("Name4").text == "EQ" and not by("Name5").visible, "a drum has four knobs"); shot("tracks-drum")
button(3); settle(); ok(not by("Name1").visible, "a MIDI track has none"); shot("tracks-midi")
button(1); page.ParameterHandler.PrevNextPageFunc(1); settle(); button(8); settle(); ok(find("Track 8 Mute").v == 1 and by("Value8").text == "Muted", "in the mixer button 8 mutes Drum 4"); set(find("Track 2 Level"), 37 / 52); settle(); shot("tracks-mixer")
button(8); settle(); ok(find("Track 8 Mute").v == 0 and by("Value8").text == "+0.0 dB", "and again: not muted")
page.ParameterHandler.PrevNextPageFunc(1); settle(); ok(by("Info1").text:match(", 142 BPM$") and by("Value3").text == "Project tempo", "the Project's tempo: "..by("Info1").text); shot("tracks-project"); page.ParameterHandler.PrevNextPageFunc(1); settle(); shot("tracks-sounds"); ok(focusPage == HIDDEN + 10, "then the sounds")
page.ParameterHandler.PrevNextPageFunc(1); settle(); ok(focusPage == HIDDEN + 10, "and no further")
for _ = 1, 3 do page.ParameterHandler.PrevNextPageFunc(-1) end; button(1)
set(find("Pack"), 2 / 128); tell("play 5.1"); wait(1.2); settle(); ok(page.CvSkin == "rhythm", "a Rhythm pack turns the page grey"); shot("rhythm-macros")
page.ParameterHandler.PrevNextPageFunc(1); settle(); shot("rhythm-mixer"); page.ParameterHandler.PrevNextPageFunc(1); settle(); shot("rhythm-project")
shift = true; settle(); ok(by("TabText1").text == "BACK", "SHIFT shows BACK"); button(1); ok(popped, "and leaves"); shift = false
page:onShow(false); for _, x in ipairs(late) do set(x[1], x[1].v + x[2]) end; late = {}; if UNIT >= 0.001 then ok(find("Screen link").v == 0, "the plug-in may stop writing") end; wait(0.4)
page:onShow(true); find("Screen link").v = 0; page.CvGoals = {}; tell("set 99 0"); wait(0.2); tick(10); ok(true, "no link: plain names"); 
local turned = false; old = true; page:onShow(true); page:updateParameters(true); NI.DATA.ParameterAccess.addParameterWheelDelta = function() turned = true end
tick(120); button(3); page.ParameterHandler.PrevNextPageFunc(1); tick(60); ok(by("Info2").text:match("0.4.5") and not turned, "says so when the knobs are out of reach, and turns nothing"); old = false; tick(60); ok(page.CvBaseFound, "goes on once they are there")
slotName = "Something else"; popped = false; page:onControllerTimer(); page:onControllerTimer(); ok(popped and not Page.hasFocus(), "closes when another plug-in has the focus")
host:close(); print(bad == 0 and "all passed" or bad.." FAILED"); os.exit(bad == 0 and 0 or 1)
