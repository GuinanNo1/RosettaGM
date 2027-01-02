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

-- a made-up Pattern for Maschine's own steps: notes per Sound, and the calls that read and change them. They check what they are given,
-- as a wrong argument crashes the real one
CONST_INVALID_NOTE, NPOS = -1, 2^32
local S16 = 240
local song = { length = 40 * S16, notes = {}, position = NPOS, undo = 0, pattern = true }
for t = 1, 16 do song.notes[t] = {} end
local function note(t, step, pitch, vel, len, off) song.notes[t][#song.notes[t] + 1] = { at = (step - 1) * S16 + (off or 0), pitch = pitch, vel = vel, len = len or S16 } end
note(1, 1, 60, 80, 320); note(1, 1, 67, 90); note(1, 1, 64, 100); note(1, 5, 48, 127, 480); note(1, 18, 50, 20, 120, 40); note(5, 1, 0, 64); note(5, 9, 3, 30, 120, 200)
local function value(v) return { getValue = function() return v end } end
local Pattern, Group, Focus = { k = "pattern" }, { k = "group" }, 1
local sounds = {}; for t = 1, 16 do sounds[t] = { k = "sound", t = t, getBaseKeyParameter = function() return value(59 + t) end, getColorParameter = function() return value(t - 1) end } end
function Group:getSounds() return { at = function(_, i) return assert(sounds[i + 1]) end } end
function Pattern:getNameParameter() return value("Scene 1") end
function Pattern:getSoundSequence(s) assert(s.k == "sound"); return { k = "sequence", t = s.t } end
local function int(...) for _, v in ipairs({ ... }) do assert(type(v) == "number" and v == math.floor(v), "a whole number") end end
local function within(t, from, to, p) int(from, to); local o = {}; for _, n in ipairs(song.notes[t]) do if n.at >= from and n.at <= to and (not p or p == -1 or n.pitch == p) then o[#o + 1] = n end end return o end
local function pat(p) assert(p == Pattern, "the Pattern") end
local function snd(s) assert(type(s) == "table" and s.k == "sound", "a Sound"); return s.t end
local function seq(s) assert(type(s) == "table" and s.k == "sequence", "a Sequence"); return s.t end
local function app(a) assert(a == App) end
local function selected() local o = {}; for t = 1, 16 do for _, n in ipairs(song.notes[t]) do if n.sel then o[#o + 1] = n end end end return o end
local Access = strict("EventPatternAccess", {
    getSoundNoteEvents = function(p, s, at, len, n) pat(p); int(at, len, n); local e = within(snd(s), at, at + len, n); e.t = s.t; function e:empty() return #self == 0 end return e end,
    insertSoundEventStepMode = function(a, p, s, at, n, v, len) app(a); pat(p); int(at, n, v, len); assert(v >= 1 and v <= 127 and n >= 0 and n < 128); song.undo = song.undo + 1; table.insert(song.notes[snd(s)], { at = at, pitch = n, vel = v, len = len }) end,
    removeSoundEventsStepMode = function(a, p, s, e) app(a); pat(p); assert(e.t == snd(s) and #e > 0); song.undo = song.undo + 1; for _, x in ipairs(e) do for i, n in ipairs(song.notes[s.t]) do if n == x then table.remove(song.notes[s.t], i) break end end end end })
local Tools = strict("EventPatternTools", { COND_GREATER = 11, COND_GREATER_EQUAL = 12,
    anyNoteEventHasLessVelocity = function(p, s, at, len, n, v) pat(p); int(at, len, n, v); assert(v <= 127); for _, x in ipairs(within(snd(s), at, at + len, n)) do if x.vel < v then return true end end return false end,
    setNoteEventsVelocity = function(a, p, s, at, len, n, v) app(a); pat(p); int(at, len, n, v); assert(v >= 1 and v <= 127); song.undo = song.undo + 1; for _, x in ipairs(within(snd(s), at, at + len, n)) do x.vel = v end end,
    getNoteEventByNote = function(q, from, to, n, only, cond) int(n); assert(only == false); local best; for _, x in ipairs(within(seq(q), from, to)) do if (x.pitch > n or cond == 12 and x.pitch == n) and (not best or x.pitch < best.pitch) then best = x end end return best and { getNote = function() return best.pitch end } end,
    deselectAllEvents = function(a, p, g) app(a); pat(p); assert(g == Group); for _, n in ipairs(selected()) do n.sel = nil end end,
    selectNoteEventsInTime = function(a, q, from, to) app(a); for _, n in ipairs(within(seq(q), from, to)) do n.sel = true end end,
    getNumSelectedNoteEventsInPatternRange = function(a) app(a); return song.deaf and 0 or #selected() end,
    modifySelectedNoteEventsPitch = function(a, d) app(a); int(d); song.undo = song.undo + 1; for _, n in ipairs(selected()) do n.pitch = n.pitch + d; assert(n.pitch >= 0 and n.pitch < 128) end end,
    modifySelectedNoteEventsLength = function(a, d) app(a); int(d); song.undo = song.undo + 1; for _, n in ipairs(selected()) do n.len = n.len + d; assert(n.len > 0) end end })
local pads = {}
StepHelper = strict("StepHelper", { isFixedVelocity = function() return false end, getFixedVelocityValue = function() return 127 end })
LEDColors = { WHITE = 16 }
LEDHelper = strict("LEDHelper", { updateLEDsWithFunctor = function(leds, base, state, color) for i = 1, #leds do local s, e = state(i + base); pads[i] = (s and "bright" or e and "dim" or "off").." "..color(i + base) end end })
local padMode, knobMode, sentKnob, focused

NI = strict("NI", {
    UTILS = strict("UTILS", { Symbol = function(s) return s end, TICKS_PER_QUARTER = 960 }),
    HW = strict("HW", { LED_CONTROL = 1, ENC_MODE_CONTROL = 2, ENC_MODE_NONE = 3, PAD_MODE_SOUND = 4, PAD_MODE_NONE = 5, JOGWHEEL_MODE_DEFAULT = 6, FEATURE = strict("FEATURE", { PADS = true }) }),
    GUI = strict("GUI", { insertLabel = function(screen, name) local w = widget(name); w.d.side = screen; widgets[#widgets + 1] = w; return w end,
        ParameterWidgetHelper = strict("ParameterWidgetHelper", { getParameterName = function(p) return p.name end }) }),
    DATA = strict("DATA", {
        ModuleInfo = strict("ModuleInfo", { ID_PLUGINHOST = 7 }),
        StateHelper = strict("StateHelper", { getFocusSlot = function() return slot end, getFocusGroup = function(a) app(a); return Group end, getFocusEventPattern = function(a) app(a); return song.pattern and Pattern or nil end,
            getFocusPatternActiveRangeBegin = function(a) app(a); return 0 end, getFocusPatternLength = function(a) app(a); return song.length end,
            getFocusSong = function(a) app(a); return { getNoteToString = function(_, n) return ({ "C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B" })[n % 12 + 1]..(n // 12 - 2) end } end }),
        EventPatternAccess = Access, EventPatternTools = Tools, TransportAccess = strict("TransportAccess", { calcPatternPosition = function(a) app(a); return song.position end }),
        SequenceAlgorithms = strict("SequenceAlgorithms", { getFirstSelectedNoteEventInRangeLength = function(q, from, to) for _, n in ipairs(within(seq(q), from, to)) do if n.sel then return n.len end end error("nothing selected there") end }),
        SlotAlgorithms = strict("SlotAlgorithms", { getDisplayName = function() return slotName end }),
        ParameterCache = strict("ParameterCache", { getFocusPage = function() return focusPage end,
            advanceFocusPage = function(_, up) focusPage = math.max(0, math.min(pages - 1, focusPage + (up and 1 or -1))) end,
            getParameterByPosition = function(_, i) return at(focusPage, i) end }),
        ParameterAccess = strict("ParameterAccess", { setFloatParameterNoUndo = function() print("FAIL setFloatParameterNoUndo on a plug-in's parameter crashes Maschine"); os.exit(1) end,
            addParameterWheelDelta = function(_, p, d) late[#late + 1] = { p, d * UNIT } end }) }) })
App = { getWorkspace = function() return { getPlayingParameter = function() return value(song.position ~= NPOS) end } end }
local stack = { popPage = function() popped = true end, getTopPage = function() return 99 end, pushPage = function() end }
NHLController = strict("NHLController", { getPageStack = function() return stack end, setEncoderMode = function(_, m) assert(m); knobMode = m end, setPadMode = function(_, m) assert(m); padMode = m end, getJogWheelMode = function() return 6 end })
MaschineHelper = strict("MaschineHelper", { getModulatedValueNormalized = function(p) return p.v end, isShowingPlugins = function() return plugins end })
PageMaschine = { __init = function(self, name, c) self.Name, self.Controller = name, c; self.ParameterHandler = { Parameters = {}, setParameters = function(h, p) h.Parameters = p end } end, onShow = function() end, updateParameters = function() end,
    onPadEvent = function(_, i, on) if on then focused = i end end, onScreenEncoder = function(_, i) sentKnob = i end, updatePadLEDs = function() pads = {} end }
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
local controller = { getShiftPressed = function() return shift end, updateScreenButtonLEDs = function() leds = leds + 1 end, PAD_LEDS = { 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16 }, CapacitiveList = { assignParametersToCaps = function() end } }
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

-- Maschine's own steps
local function pad(i, v, ticks) page:onPadEvent(i, true, v or 0.5); tick(ticks or 4); page:onPadEvent(i, false, 0); tick(4) end
local function left() page.ParameterHandler.PrevNextPageFunc(-1) tick(4) end
local function right() page.ParameterHandler.PrevNextPageFunc(1) tick(4) end
local function turn(i, d) page:onScreenEncoder(i, d); tick(4) end
local function at(t, step) return within(t, (step - 1) * S16, step * S16 - 1) end
page:onPadEvent(2, true, 0.5); page:updatePadLEDs(); ok(focused == 2 and padMode ~= 5 and #pads == 0, "the Project plays: pads are Maschine's, as before")
set(find("Keys play"), 1); settle(); page:updatePadLEDs()
ok(padMode == 5 and by("PadText1").text == "1" and by("Pad1").attr.frame == "f2" and by("Pad2").attr.frame == "f1", "host's patterns: the page has the pads, and shows Maschine's steps")
ok(pads[1] == "bright 13" and pads[2] == "dim 13", "pads light up: a note bright, none dim"); ok(by("Info2").text == "Scene 1    Steps 1 to 16 of 40    Follow", by("Info2").text); shot("steps-macros")
pad(2, 0.5); local n = at(1, 2); ok(#n == 1 and n[1].pitch == 60 and n[1].vel == 64 and n[1].len == S16, "a pad adds a note: the Sound's own key, how hard it was hit, one step long")
pad(2); ok(#at(1, 2) == 0, "and takes it away"); pad(1, 0.5, 30); ok(#at(1, 1) == 3, "holding a pad doesn't"); ok(not by("Info2").text:match("Follow"), "editing stops the following")
page:onWheel(1); tick(4); ok(by("PadText1").text == "17" and by("Pad2").attr.frame == "f2", "the wheel shows the next 16"); pad(2); ok(#at(1, 18) == 0, "a note off the grid can go too")
page:onWheel(1); page:onWheel(1); tick(4); page:updatePadLEDs(); ok(by("PadText1").text == "33" and by("Pad9").attr.frame == "f0" and pads[9] == "off 13", "no steps after the Pattern's end"); pad(9); ok(#at(1, 41) == 0, "nor notes")
page:onWheelButton(true); song.position = 20 * S16 + 5; tick(4); page:updatePadLEDs(); ok(by("PadText1").text == "17" and by("Pad5").attr.frame == "f3" and pads[5] == "bright 16", "pushing the wheel follows again"); song.position = NPOS; page:onWheel(-1); tick(4)
page:onScreenEncoder(2, 0.1); ok(sentKnob == 2 and knobMode == 2, "the knobs are still the macros")
right(); ok(by("Info1").text == "Note: knobs, steps 1 to 8" and by("Value1").text == "C3 +2" and by("Value5").text == "C2" and not by("Name2").visible and by("PadText5").text == "C2", "Note: "..by("Info1").text..", "..by("Value1").text); ok(knobMode == 3, "the page has the knobs"); shot("steps-note")
turn(5, 0.11); ok(at(1, 5)[1].pitch == 50 and by("Value5").text == "D2", "knob 5 moves step 5 by two semitones"); turn(1, -0.05); n = at(1, 1); ok(n[1].pitch == 59 and n[2].pitch == 66 and n[3].pitch == 63, "a chord moves as one"); turn(5, 9); ok(at(1, 5)[1].pitch == 127, "up to the top"); turn(5, -3.85); pad(2); ok(#at(1, 2) == 0, "pads add nothing here")
right(); ok(by("Value1").text == "80" and by("Value5").text == "127", "Velocity: a chord shows its softest"); turn(5, -0.27); ok(at(1, 5)[1].vel == 100 and by("Value5").text == "100", "knob 5 sets it"); shot("steps-velocity")
page:onPadEvent(1, true, 1); page:onPadEvent(5, true, 1); turn(8, -0.1); ok(at(1, 1)[2].vel == 70 and at(1, 5)[1].vel == 90, "with pads held, one knob turns them all"); page:onPadEvent(1, false, 0); page:onPadEvent(5, false, 0)
right(); ok(by("Value1").text == "1.33" and by("Value5").text == "2" and #selected() == 0, "Gate: "..by("Value1").text.." and "..by("Value5").text.." steps"); turn(5, 0.03); ok(at(1, 5)[1].len == 520 and by("Value5").text == "2.17", "knob 5 makes it a sixth longer"); turn(5, -5); ok(at(1, 5)[1].len == 40, "never shorter than a sixth"); shot("steps-gate")
ok(song.notes[5][1].len == S16 and song.notes[5][1].vel == 64, "other tracks are left alone")
button(5); left(); left(); settle(); ok(by("Info1").text:match("^Sample") and by("Value1").text == "Smp 1", "a drum shows its sample"); pad(9); ok(by("Name1").text == "Step 9" and by("Value1").text == "Smp 4", "a pad in the second half brings its eight to the knobs"); turn(1, 0.05); ok(song.notes[5][2].pitch == 4, "and the knob picks the next sample"); shot("steps-sample")
right(); right(); right(); settle(); ok(by("Info1").text:match("^Mixer") and padMode == 4 and knobMode == 2, "then the mixer, where pads and knobs are Maschine's"); focused = nil; page:onPadEvent(2, true, 1); page:onPadEvent(2, false, 0); settle(); ok(not focused and find("Track").v == 1 / 7, "there a pad chooses its track, and TraxVST stays open")
left(); ok(by("Info1").text:match("^Gate"), "and back"); button(1); pad(1); song.deaf = true; turn(1, 0.1); tick(6); ok(by("Info2").text:match("didn't select") and not page.CvFailed, "Maschine selects nothing: "..by("Info2").text); song.deaf = nil
left(); left(); left(); tick(4); ok(by("Info1").text ~= "" and by("PadText1").text == "1", "the other views go on"); song.pattern = false; tick(4); ok(by("Info2").text == "No Pattern here", "no Pattern"); pad(3); song.pattern = true
local was = Access.getSoundNoteEvents; Access.getSoundNoteEvents = function() error("changed by an update") end; tick(6); ok(by("Info2").text:match("changed by an update") and padMode == 4, "if Maschine changes: "..by("Info2").text); Access.getSoundNoteEvents = was
set(find("Keys play"), 0); page:onShow(false); page:onShow(true); page:updateParameters(true); button(1); settle()
set(find("Pack"), 2 / 128); tell("play 5.1"); wait(1.2); settle(); ok(page.CvSkin == "rhythm", "a Rhythm pack turns the page grey"); shot("rhythm-macros")
page.ParameterHandler.PrevNextPageFunc(1); settle(); shot("rhythm-mixer"); page.ParameterHandler.PrevNextPageFunc(1); settle(); shot("rhythm-project")
shift = true; settle(); ok(by("TabText1").text == "BACK", "SHIFT shows BACK"); button(1); ok(popped, "and leaves"); shift = false
page:onShow(false); for _, x in ipairs(late) do set(x[1], x[1].v + x[2]) end; late = {}; if UNIT >= 0.001 then ok(find("Screen link").v == 0, "the plug-in may stop writing") end; wait(0.4)
page:onShow(true); find("Screen link").v = 0; page.CvGoals = {}; tell("set 99 0"); wait(0.2); tick(10); ok(true, "no link: plain names"); 
local turned = false; old = true; page:onShow(true); page:updateParameters(true); NI.DATA.ParameterAccess.addParameterWheelDelta = function() turned = true end
tick(120); button(3); page.ParameterHandler.PrevNextPageFunc(1); tick(60); ok(by("Info2").text:match("0.4.5") and not turned, "says so when the knobs are out of reach, and turns nothing"); old = false; tick(60); ok(page.CvBaseFound, "goes on once they are there")
slotName = "Something else"; popped = false; page:onControllerTimer(); page:onControllerTimer(); ok(popped and not Page.hasFocus(), "closes when another plug-in has the focus")
host:close(); print(bad == 0 and "all passed" or bad.." FAILED"); os.exit(bad == 0 and 0 or 1)
