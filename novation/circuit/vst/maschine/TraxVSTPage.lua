------------------------------------------------------------------------------------------------------------------------
-- TraxVST page for Maschine+: the two screens laid out like a Circuit Tracks (black) or Circuit Rhythm (grey).
-- github.com/GuinanNo1/RosettaGM, novation/circuit/vst/maschine. MPL-2.0. The way a page of its own is made, registered
-- and fed with parameters follows Native Instruments' PanelPage.lua (Copyright (c) 2026 inMusic NI GmbH, Apache License 2.0).
--
-- The 8 buttons are the 8 tracks. The page arrows change the view: Macros and steps, Mixer, Project, Sounds.
-- The knobs are the plug-in's own page of eight parameters (core/params.hpp has their order).
-- When the plug-in plays Maschine's Patterns, the steps are Maschine's own: the pads add and remove them, and three more
-- views, Note, Velocity and Gate, put the steps on the knobs.
-- Names, steps and scenes come from a text file the plug-in keeps up to date while its parameter "Screen link" is
-- not 0 (core/screen.hpp). Without it the page still works, with plain names.
------------------------------------------------------------------------------------------------------------------------

require "Scripts/Shared/Pages/PageMaschine"
require "Scripts/Shared/Components/ScreenMaschine"
require "Scripts/Shared/Helpers/MaschineHelper"
require "Scripts/Shared/Helpers/StepHelper"
require "Scripts/Shared/Helpers/LedHelper"

local class = require 'Scripts/Shared/Helpers/classy'
TraxVSTPage = class( 'TraxVSTPage', PageMaschine )

TraxVSTPage.PageID = nil     -- set by the controller once the page is registered

local KEY = "traxvst"
local FIRST_LINE = KEY.." 1\n"  -- how the plug-in's text file starts
local POLL_TICKS = 2            -- the controller timer runs 50 times a second
local FOLDERS = { "/dev/shm", "/tmp" }

-- Pages of eight parameters, counted from the page that starts with "Pack"
local PAGE_PROJECT, PAGE_MIXER, PAGE_KNOBS, PAGE_SOUNDS, PAGE_MUTES, PAGE_MORE = 0, 1, 2, 10, 11, 12
local COLUMN_TRACK, COLUMN_KEYS, COLUMN_LINK = 0, 1, 3      -- on PAGE_MORE
local VIEWS = { "macros", "mixer", "project", "sounds" }
local HOST_VIEWS = { "macros", "note", "velocity", "gate", "mixer", "project", "sounds" }     -- with Maschine's steps

local ATTR_SKIN = NI.UTILS.Symbol("skin")
local ATTR_FRAME = NI.UTILS.Symbol("frame")
local ATTR_INK = NI.UTILS.Symbol("ink")

local LINK_COUNT = 1000

------------------------------------------------------------------------------------------------------------------------
-- The plug-in's parameters
------------------------------------------------------------------------------------------------------------------------

local function focusModule()

    local Slot = NI.DATA.StateHelper.getFocusSlot(App)
    local Module = Slot and Slot:getModule()
    local Info = Module and Module:getInfo()
    if not Info or Info:getId() ~= NI.DATA.ModuleInfo.ID_PLUGINHOST then
        return nil
    end

    local Name = NI.DATA.SlotAlgorithms.getDisplayName(Slot)
    if string.gsub(string.lower(Name or ""), "[^%l%d]", "") ~= KEY then
        return nil
    end

    return Module

end

local function parameterName(Param)
    return Param and NI.GUI.ParameterWidgetHelper.getParameterName(Param) or ""
end

local function normalized(Param)
    return math.max(0, math.min(1, MaschineHelper.getModulatedValueNormalized(Param) or 0))
end

local function whole(Value)
    return math.floor(Value + 0.5)
end

local function clip(Text, Length)
    return #Text > Length and string.sub(Text, 1, Length - 2)..".." or Text
end

------------------------------------------------------------------------------------------------------------------------

function TraxVSTPage.hasFocus()
    return TraxVSTPage.PageID ~= nil and focusModule() ~= nil
end

function TraxVSTPage.open()

    if TraxVSTPage.hasFocus() then
        NHLController:getPageStack():pushPage(TraxVSTPage.PageID)
    end

end

------------------------------------------------------------------------------------------------------------------------
-- The page
------------------------------------------------------------------------------------------------------------------------

function TraxVSTPage:__init(Controller)

    PageMaschine.__init(self, "TraxVSTPage", Controller)

    self.PageLEDs = { NI.HW.LED_CONTROL }

    self.CvShown = {}             -- what each widget shows now
    self.CvTicks = 0
    self.CvBase = 0               -- the plug-in page that starts with "Pack"
    self.CvBaseFound = false
    self.CvGoals = {}             -- parameters on their way to a value
    self.CvHead = nil             -- the plug-in's text file, taken apart
    self.CvLive = {}
    self.CvHeadText = nil
    self.CvLiveText = nil
    self.CvMissing = 0
    self.CvLastLink = 0
    self.CvEdit = nil             -- "note", "velocity" or "gate" over a track's macros
    self.CvTrack = 1
    self.CvHost = false           -- Maschine's own steps are in use
    self.CvSteps = nil            -- the 16 in view
    self.CvStepPage = 0
    self.CvRow = 0                -- which eight the knobs stand for
    self.CvFollow = true          -- the steps follow the playing position
    self.CvHeld = {}
    self.CvTurns = {}
    self.CvBroken = {}

    self:setupScreen()

end

------------------------------------------------------------------------------------------------------------------------

function TraxVSTPage:setupScreen()

    self.Screen = ScreenMaschine(self)
    self.Screen:addScreenButtonBar(self.Screen.ScreenLeft, {"", "", "", ""}, "HeadButton")
    self.Screen:addScreenButtonBar(self.Screen.ScreenRight, {"", "", "", ""}, "HeadButton")

    self.CvWidgets = {}
    local function add(Side, Name, Style)
        local Screen = Side == 1 and self.Screen.ScreenLeft or self.Screen.ScreenRight
        local Widget = NI.GUI.insertLabel(Screen, "Cv"..Name)
        Widget:style("", Style)
        Widget:setNoAlign(true)
        self.CvWidgets[Name] = Widget
        self.CvShown[Name] = {}
    end

    -- in drawing order
    for Side = 1, 2 do
        add(Side, "Back"..Side, "CvBack")
        add(Side, "Info"..Side, "CvInfo")
        for Column = 1, 4 do
            local Index = (Side - 1) * 4 + Column
            add(Side, "Tab"..Index, "CvTab")
            add(Side, "TabText"..Index, "CvTabText")
            add(Side, "Knob"..Index, "CvKnob")
            add(Side, "Name"..Index, "CvName")
            add(Side, "Value"..Index, "CvValue")
            for Row = 0, 1 do
                add(Side, "Pad"..(Index + Row * 8), "CvPad")
                add(Side, "PadText"..(Index + Row * 8), "CvPadText")
            end
        end
    end

end

------------------------------------------------------------------------------------------------------------------------

-- (Names of this page's own start with cv or Cv: the base classes have methods called show and the like.)
-- Each of these touches a widget only when what it shows changes
function TraxVSTPage:cvText(Name, Text)
    if self.CvShown[Name].Text ~= Text then
        self.CvShown[Name].Text = Text
        self.CvWidgets[Name]:setText(Text)
    end
end

function TraxVSTPage:cvShow(Name, Visible)
    if self.CvShown[Name].Visible ~= Visible then
        self.CvShown[Name].Visible = Visible
        self.CvWidgets[Name]:setVisible(Visible)
    end
end

function TraxVSTPage:cvLook(Name, Attribute, Key, Value)
    if self.CvShown[Name][Key] ~= Value then
        self.CvShown[Name][Key] = Value
        self.CvWidgets[Name]:setAttribute(Attribute, Value)
    end
end

function TraxVSTPage:cvPlace(Name, X, Y)
    local Shown = self.CvShown[Name]
    if Shown.X ~= X or Shown.Y ~= Y then
        Shown.X, Shown.Y = X, Y
        self.CvWidgets[Name]:setPos(X, Y)
    end
end

function TraxVSTPage:cvPlaceWidgets()

    for Side = 1, 2 do
        self:cvPlace("Back"..Side, 0, 0)
        self:cvPlace("Info"..Side, 13, 38)
    end
    for Index = 1, 8 do
        local X = 120 * ((Index - 1) % 4)
        self:cvPlace("Tab"..Index, X + 1, 1)
        self:cvPlace("TabText"..Index, X + 1, 7)
        for Row = 0, 1 do
            self:cvPlace("Pad"..(Index + Row * 8), X + 5, 207 + 33 * Row)
            self:cvPlace("PadText"..(Index + Row * 8), X + 5, 207 + 33 * Row)
        end
    end

end

-- The macro knobs stand in two heights, as on the Circuit; the others in one row
function TraxVSTPage:cvPlaceKnobs(Staggered)

    for Index = 1, 8 do
        local X = 120 * ((Index - 1) % 4)
        local Y = Staggered and (Index % 2 == 0 and 64 or 85) or 74
        self:cvPlace("Knob"..Index, X + 31, Y)
        self:cvPlace("Name"..Index, X, Y + 55)
        self:cvPlace("Value"..Index, X, Y + 72)
    end

end

------------------------------------------------------------------------------------------------------------------------

-- Runs Function unless an earlier call failed: an error must not repeat on every timer tick
function TraxVSTPage:cvGuarded(Function)

    if self.CvFailed then
        return
    end

    local Ok, Error = pcall(Function)
    if not Ok then
        self.CvFailed = true
        print("TraxVSTPage stopped: "..tostring(Error))
        pcall(function() self.CvWidgets.Info1:setText("The page stopped. SHIFT + button 1 goes back.") end)
    end

end

------------------------------------------------------------------------------------------------------------------------
-- Pages of parameters, and parameters that aren't on a knob
------------------------------------------------------------------------------------------------------------------------

-- Which page starts with "Pack": the first one, unless this Maschine lists other parameters before the plug-in's own.
-- TraxVST before 0.4.5 had 2080 MIDI controllers there, and Maschine didn't get past them.
function TraxVSTPage:cvFindBase(Module)

    for Page = 0, math.min(400, Module:getNumPages(0)) - 1 do
        if parameterName(Module:getParameter(0, Page, 0)) == "Pack" and parameterName(Module:getParameter(0, Page, 1)) == "Project" then
            self.CvBase = Page
            self.CvBaseFound = true
            return
        end
    end

end

-- nil until the plug-in's own parameters are found: never turn somebody else's
function TraxVSTPage:cvParameter(Page, Column)

    local Module = self.CvBaseFound and focusModule()
    return Module and Module:getParameter(0, self.CvBase + Page, Column) or nil

end

function TraxVSTPage:cvPage()
    return NI.DATA.ParameterCache.getFocusPage(App) - self.CvBase
end

function TraxVSTPage:cvGoToPage(Page)

    local Cache = NI.DATA.ParameterCache
    local Steps = self.CvBase + Page - Cache.getFocusPage(App)
    for _ = 1, math.abs(Steps) do
        Cache.advanceFocusPage(App, Steps > 0)
    end

end

-- Turns a parameter as a knob would. This is the only way to change a plug-in's parameter from here: the calls named
-- setFloatParameter... take Maschine's own float parameters, get nothing when handed a plug-in's, and then Maschine
-- itself crashes (segfault at 0, Maschine 3.7.3, 2 Jan 2027). No pcall catches that.
local function turn(Param, Delta)
    NI.DATA.ParameterAccess.addParameterWheelDelta(App, Param, Delta, true, false)
end

-- Sets a parameter (0..1) that isn't on a knob. The timer turns it there in steps, measuring how far one step goes.
function TraxVSTPage:cvSetParameter(Page, Column, Value)

    if self:cvParameter(Page, Column) then
        self.CvGoals[Page * 8 + Column] = { Page = Page, Column = Column, Value = Value, Tries = 0 }
    end

end

function TraxVSTPage:cvFollowGoals()

    for Key = PAGE_MUTES * 8, PAGE_MORE * 8 + 7 do
        local Goal = self.CvGoals[Key]
        -- after a turn, two ticks for the value to arrive
        if Goal and Goal.Wait and Goal.Wait > 0 then
            Goal.Wait = Goal.Wait - 1
        elseif Goal then
            local Param = self:cvParameter(Goal.Page, Goal.Column)
            local Now = Param and normalized(Param) or Goal.Value
            local Away = Goal.Value - Now
            if math.abs(Away) < 0.0004 or Goal.Tries >= 25 then
                self.CvGoals[Key] = nil
                if Param and Key == PAGE_MORE * 8 + COLUMN_LINK then
                    -- any number will do, so keep the one it stopped at
                    self.CvLink = whole(Now * LINK_COUNT)
                end
            else
                local Unit = Goal.Sent and (Now - Goal.From) / Goal.Sent or 0
                if Unit <= 0 then
                    -- first step, or it was too small to move a parameter with few values
                    Unit = Goal.Unit and Goal.Unit / 2 or 0.01
                end
                Goal.Unit = Unit
                Goal.From = Now
                Goal.Sent = math.max(-4000, math.min(4000, Away / Unit))
                if math.abs(Goal.Sent) < 1 then
                    Goal.Sent = Away > 0 and 1 or -1
                end
                Goal.Tries = Goal.Tries + 1
                Goal.Wait = 2
                turn(Param, Goal.Sent)
            end
        end
    end

end

------------------------------------------------------------------------------------------------------------------------
-- What the plug-in says about itself
------------------------------------------------------------------------------------------------------------------------

-- Gives the focused plug-in a number of its own, so that two TraxVSTs don't write into the same file
function TraxVSTPage:cvNewLink()

    if self.CvLastLink == 0 then
        local Ok, Seconds = pcall(os.time)
        self.CvLastLink = Ok and Seconds % LINK_COUNT or 0
    end
    self.CvLastLink = self.CvLastLink % (LINK_COUNT - 1) + 1
    self.CvLink = self.CvLastLink
    self.CvLinkAge = 0
    self:cvForget()
    self:cvSetParameter(PAGE_MORE, COLUMN_LINK, self.CvLink / LINK_COUNT)

end

function TraxVSTPage:cvForget()
    self.CvHead, self.CvHeadText, self.CvLiveText, self.CvLive, self.CvMissing = nil, nil, nil, {}, 0
end

local function takeApart(Text)

    local Out = {}
    for Key, Value in string.gmatch(Text, "([%w]+) ([^\n]*)\n") do
        Out[Key] = Value
    end
    return Out

end

function TraxVSTPage:cvReadFile()

    local Param = self:cvParameter(PAGE_MORE, COLUMN_LINK)
    local Number = Param and whole(normalized(Param) * LINK_COUNT) or 0

    -- another TraxVST has the focus now, or this one never got its number
    self.CvLinkAge = (self.CvLinkAge or 0) + 1
    if self.CvLink and Number ~= self.CvLink and not self.CvGoals[PAGE_MORE * 8 + COLUMN_LINK] and self.CvLinkAge > 10 then
        if self.CvLinkRetries < 5 then
            self.CvLinkRetries = self.CvLinkRetries + 1
            self:cvNewLink()
        end
        return
    end

    if Number == 0 then
        return
    end

    local File = nil
    for _, Folder in ipairs(self.CvFolder and { self.CvFolder } or FOLDERS) do
        File = io.open(Folder.."/traxvst-"..Number..".txt", "rb")
        if File then
            self.CvFolder = Folder
            break
        end
    end
    if not File then
        self.CvMissing = self.CvMissing + 1
        if self.CvMissing > 25 then
            self.CvFolder = nil
            self:cvForget()
        end
        return
    end
    local Text = File:read("*a") or ""
    File:close()

    local Cut = string.find(Text, "\nlive\n", 1, true)
    if not Cut or string.sub(Text, 1, #FIRST_LINE) ~= FIRST_LINE or string.sub(Text, -5) ~= "\nend\n" then
        return
    end
    self.CvMissing = 0
    self.CvLinkRetries = 0
    local Head, Live = string.sub(Text, #FIRST_LINE + 1, Cut), string.sub(Text, Cut + 6)
    if Head ~= self.CvHeadText then
        self.CvHeadText = Head
        self.CvHead = takeApart(Head)
    end
    if Live ~= self.CvLiveText then
        self.CvLiveText = Live
        self.CvLive = takeApart(Live)
    end

end

------------------------------------------------------------------------------------------------------------------------
-- Maschine's own steps (TraxVST 0.5.0's "Keys play: Host's patterns")
--
-- The Pattern in focus, on the Sound with the track's number: Sound 1 is TraxVST, Sounds 2 to 8 send their notes to it.
-- Every call here is made as Native Instruments' own step pages make it (StepHelper, EventsHelper, Jam's StepPage), and
-- never with an empty Pattern, Sound or Sequence: a wrong call can crash Maschine itself, which no pcall catches.
-- Nothing of Maschine's is kept from one timer tick to the next.
------------------------------------------------------------------------------------------------------------------------

local STEP = NI.UTILS.TICKS_PER_QUARTER / 4     -- always sixteenths, whatever Maschine's grid is
local ANY_NOTE = CONST_INVALID_NOTE
local HOLD_TICKS = 20                           -- a pad held longer than this (0.4 s) doesn't remove its step
local EDITS = { note = true, velocity = true, gate = true }
local PALETTE = {                               -- pad colours from Maschine's palette, near the page's own
    tracks = { 13, 6, 3, 3, 1, 1, 1, 1 },
    rhythm = { 1, 3, 4, 8, 9, 11, 13, 14 } }

function TraxVSTPage:cvHostMode()
    local Param = self:cvParameter(PAGE_MORE, COLUMN_KEYS)
    return Param ~= nil and normalized(Param) > 0.75
end

-- The Pattern and the track's Sound, looked up anew for each use. nil when one is missing.
function TraxVSTPage:cvPattern(Track)

    local Group = NI.DATA.StateHelper.getFocusGroup(App)
    local Pattern = Group and NI.DATA.StateHelper.getFocusEventPattern(App)
    local Sounds = Pattern and Group:getSounds()
    local Sound = Sounds and Sounds:at(Track - 1)
    if not Sound then
        return nil
    end
    local Begin = NI.DATA.StateHelper.getFocusPatternActiveRangeBegin(App)
    local First = math.ceil(Begin / STEP) * STEP
    local Count = math.ceil((NI.DATA.StateHelper.getFocusPatternLength(App) - (First - Begin)) / STEP)
    return { Group = Group, Pattern = Pattern, Sound = Sound, First = First, Count = Count, Name = Pattern:getNameParameter():getValue() }

end

local function stepTime(At, Step) return At.First + (Step - 1) * STEP end

local function hasNotes(At, Step, Note)
    local Events = NI.DATA.EventPatternAccess.getSoundNoteEvents(At.Pattern, At.Sound, stepTime(At, Step), STEP - 1, Note or ANY_NOTE)
    return Events ~= nil and not Events:empty()
end

-- Maschine doesn't say how hard a note is, only whether one is softer than a number
local function readVelocity(At, Step)

    local Low, High = 0, 127
    while Low < High do
        local Middle = math.floor((Low + High) / 2)
        if NI.DATA.EventPatternTools.anyNoteEventHasLessVelocity(At.Pattern, At.Sound, stepTime(At, Step), STEP - 1, ANY_NOTE, Middle + 1) then
            High = Middle
        else
            Low = Middle + 1
        end
    end
    return Low

end

-- The step's notes, lowest first
local function readNotes(At, Step)

    local Tools = NI.DATA.EventPatternTools
    local Sequence = At.Pattern:getSoundSequence(At.Sound)
    local Notes, From, Condition = {}, 0, Tools.COND_GREATER_EQUAL
    while Sequence and #Notes < 6 do
        local Event = Tools.getNoteEventByNote(Sequence, stepTime(At, Step), stepTime(At, Step) + STEP - 1, From, false, Condition)
        local Note = Event and Event:getNote()
        if not Note or Note < From or (Condition == Tools.COND_GREATER and Note == From) then
            break
        end
        -- a note that only reaches in from an earlier step isn't this step's
        if hasNotes(At, Step, Note) then
            Notes[#Notes + 1] = Note
        end
        From, Condition = Note, Tools.COND_GREATER
    end
    return Notes

end

-- Maschine tells and changes a length only for selected notes. Does Function with the notes of some steps selected.
local function withSelected(At, FirstStep, LastStep, Function)

    local Tools = NI.DATA.EventPatternTools
    local Sequence = At.Pattern:getSoundSequence(At.Sound)
    if not Sequence then
        return
    end
    Tools.deselectAllEvents(App, At.Pattern, At.Group)
    Tools.selectNoteEventsInTime(App, Sequence, stepTime(At, FirstStep), stepTime(At, LastStep) + STEP - 1)
    local Result = Function(Sequence, Tools)
    Tools.deselectAllEvents(App, At.Pattern, At.Group)
    return Result

end

local function readLength(At, Step, Sequence)
    return NI.DATA.SequenceAlgorithms.getFirstSelectedNoteEventInRangeLength(Sequence, stepTime(At, Step), stepTime(At, Step) + STEP - 1)
end

------------------------------------------------------------------------------------------------------------------------

-- An error in one of the step views switches off that view, not the page
function TraxVSTPage:cvTry(What, Function)

    if self.CvBroken[What] then
        return
    end
    local Ok, Error = pcall(Function)
    if not Ok then
        self.CvBroken[What] = string.gsub(tostring(Error), "^.-:(%d+:)", "%1")
        print("TraxVSTPage, "..What..": "..tostring(Error))
    end

end

-- Reads the 16 steps in view. self.CvSteps stays nil when TraxVST plays its own Project or there is no Pattern.
function TraxVSTPage:cvReadSteps(View, Track)

    self.CvHost = self:cvHostMode() and not self.CvBroken.steps
    -- SHIFT and pad 1 or 2 undo and redo: read everything again after it
    local Shift = self.Controller:getShiftPressed()
    if self.CvShift and not Shift then
        self.CvHitsKey = nil
    end
    self.CvShift = Shift
    local At = self.CvHost and (View == "macros" or EDITS[View]) and self:cvPattern(Track)
    if not At then
        self.CvSteps, self.CvHitsKey = nil, nil
        return
    end

    local Pages = math.max(1, math.ceil(At.Count / 16))
    local Now = nil
    if App:getWorkspace():getPlayingParameter():getValue() then
        local Position = NI.DATA.TransportAccess.calcPatternPosition(App)
        if Position ~= NPOS then
            Now = math.floor((Position - At.First) / STEP) + 1
        end
    end
    if self.CvFollow and Now and Now >= 1 and next(self.CvHeld) == nil then
        self.CvStepPage = math.floor((Now - 1) / 16)
    end
    self.CvStepPage = math.max(0, math.min(Pages - 1, self.CvStepPage))

    local From, Hits = self.CvStepPage * 16, {}
    for Index = 1, 16 do
        Hits[Index] = From + Index > At.Count and "-" or hasNotes(At, From + Index) and "x" or "."
    end
    local Key = table.concat({ At.Name, At.Count, From, Track }, "/")
    local HitsKey = Key..table.concat(Hits)
    local Same = self.CvSteps and self.CvSteps.Key == Key
    self.CvSteps = { Key = Key, Hits = Hits, From = From, Count = At.Count, Name = At.Name, Now = Now and Now - From or 0,
        Values = Same and self.CvSteps.View == View and self.CvSteps.Values or {}, View = View }

    if EDITS[View] then
        self:cvTry(View, function()
            self:cvEditSteps(At, View, Key)
            self:cvReadValues(At, View, HitsKey..View)
        end)
    end

end

-- What the 16 steps hold: all of them when the picture changed, otherwise one each time, for changes made elsewhere
function TraxVSTPage:cvReadValues(At, View, HitsKey)

    local Steps = self.CvSteps
    local All = HitsKey ~= self.CvHitsKey
    self.CvHitsKey = HitsKey

    if View == "gate" then
        if All then
            withSelected(At, Steps.From + 1, math.min(Steps.From + 16, At.Count), function(Sequence)
                for Index = 1, 16 do
                    Steps.Values[Index] = Steps.Hits[Index] == "x" and readLength(At, Steps.From + Index, Sequence) or nil
                end
            end)
        end
        return
    end

    self.CvTurn = (self.CvTurn or 0) % 16 + 1
    for Index = 1, 16 do
        if All or Index == self.CvTurn then
            local Read = View == "note" and readNotes or readVelocity
            Steps.Values[Index] = Steps.Hits[Index] == "x" and Read(At, Steps.From + Index) or nil
        end
    end

end

-- Gives the turned knobs' movements to the steps. Gathered until here, so that a fast turn isn't a hundred changes.
function TraxVSTPage:cvEditSteps(At, View, Key)

    local Turns = self.CvTurns
    self.CvTurns = {}
    if self.CvTurnsFor ~= View..Key then
        return
    end

    local Unit = View == "note" and 0.05 or View == "velocity" and 0.01 or 0.03     -- of a whole turn of the knob
    for Index, Turned in pairs(Turns) do
        local Whole = Turned > 0 and math.floor(Turned / Unit + 0.0001) or math.ceil(Turned / Unit - 0.0001)
        self.CvTurns[Index] = Turned - Whole * Unit
        local Step = self.CvSteps.From + Index
        if Whole ~= 0 and self.CvSteps.Hits[Index] == "x" then
            self:cvEditStep(At, View, Index, Step, Whole)
        end
    end

end

function TraxVSTPage:cvEditStep(At, View, Index, Step, Steps)

    local Values = self.CvSteps.Values

    if View == "velocity" then
        local Velocity = math.max(1, math.min(127, readVelocity(At, Step) + Steps))
        NI.DATA.EventPatternTools.setNoteEventsVelocity(App, At.Pattern, At.Sound, stepTime(At, Step), STEP - 1, ANY_NOTE, Velocity)
        Values[Index] = readVelocity(At, Step)
        return
    end

    local Notes = View == "note" and readNotes(At, Step) or nil
    local Done = withSelected(At, Step, Step, function(Sequence, Tools)
        -- if Maschine selects nothing here, change nothing: it would be somebody else's notes
        if Tools.getNumSelectedNoteEventsInPatternRange(App) < 1 then
            return false
        end
        if Notes then
            local Top = self:cvIsDrum(self.CvTrack) and 63 or 127
            local Delta = #Notes == 0 and 0 or math.max(-Notes[1], math.min(Top - Notes[#Notes], Steps))
            if Delta ~= 0 then
                Tools.modifySelectedNoteEventsPitch(App, Delta)
            end
        else
            local Length = readLength(At, Step, Sequence)
            local Sixth = STEP / 6
            -- as on the Circuit, in sixths of a step, from 1/6 to 16 steps
            local New = math.max(Sixth, math.min(16 * STEP, (math.floor(Length / Sixth + 0.5) + Steps) * Sixth))
            if New ~= Length then
                Tools.modifySelectedNoteEventsLength(App, New - Length)
            end
            Values[Index] = readLength(At, Step, Sequence)
        end
        return true
    end)
    if not Done then
        error("0: Maschine didn't select the step")
    end
    if Notes then
        Values[Index] = readNotes(At, Step)
    end

end

function TraxVSTPage:cvIsDrum(Track)
    return (self.CvHead or {}).kind ~= "rhythm" and Track >= 5
end

-- What a step's value looks like: text, and where its knob points
function TraxVSTPage:cvStepValue(View, Track, Value)

    if View == "velocity" then
        return tostring(Value), Value / 127
    elseif View == "gate" then
        local Steps = Value / STEP
        return (string.gsub(string.gsub(string.format("%.2f", Steps), "0+$", ""), "%.$", "")), math.sqrt(math.min(1, Steps / 16))
    elseif self:cvIsDrum(Track) then
        return "Smp "..(Value[1] + 1), Value[1] / 63
    end
    local Song = NI.DATA.StateHelper.getFocusSong(App)
    local Text = Song and Song:getNoteToString(Value[1]) or tostring(Value[1])
    return #Value > 1 and Text.." +"..(#Value - 1) or Text, Value[1] / 127

end

------------------------------------------------------------------------------------------------------------------------
-- Pads, knobs and wheel in the step views
------------------------------------------------------------------------------------------------------------------------

-- Who gets the pads and the knobs. Set only when it changes, so that Maschine's own pages on top keep theirs.
function TraxVSTPage:cvSetModes()

    local Pads = self.CvSteps and NI.HW.PAD_MODE_NONE or NI.HW.PAD_MODE_SOUND       -- NONE: only the page hears them
    if NI.HW.FEATURE.PADS and Pads ~= self.CvPadMode then
        self.CvPadMode = Pads
        self.CvHeld = {}
        NHLController:setPadMode(Pads)
    end
    local Knobs = self.CvSteps and EDITS[self.CvSteps.View] and NI.HW.ENC_MODE_NONE or NI.HW.ENC_MODE_CONTROL
    if Knobs ~= self.CvKnobMode then
        self.CvKnobMode = Knobs
        NHLController:setEncoderMode(Knobs)
    end

end

function TraxVSTPage:onPadEvent(PadIndex, Trigger, PadValue)

    if self.CvFailed or not self.CvHost then
        return PageMaschine.onPadEvent(self, PadIndex, Trigger, PadValue)
    end

    self:cvGuarded(function()
        if not self.CvSteps then
            -- the pad plays its Sound. Choosing that Sound, as Maschine would, leaves TraxVST: choose the track instead.
            if Trigger and PadIndex <= 8 then
                self:cvChooseTrack(PadIndex)
            end
        else
            self:cvTry("steps", function() self:cvStepPad(PadIndex, Trigger, PadValue) end)
        end
    end)
    return true

end

function TraxVSTPage:cvStepPad(Index, Trigger, PadValue)

    local Held = self.CvHeld[Index]
    self.CvHeld[Index] = nil
    local At = self:cvPattern(self.CvTrack)
    if not At then
        return
    end

    if Trigger then
        local Step = self.CvSteps.From + Index
        if Step > At.Count or self.Controller:getShiftPressed() then
            return
        end
        self.CvFollow = false                   -- stay where the editing is
        self.CvRow = Index > 8 and 1 or 0
        Held = { Step = Step, Since = self.CvTicks }
        if self.CvSteps.View == "macros" and not hasNotes(At, Step) then
            local Velocity = StepHelper.isFixedVelocity() and StepHelper.getFixedVelocityValue()
                or math.max(1, math.min(127, math.floor(PadValue * 128)))
            NI.DATA.EventPatternAccess.insertSoundEventStepMode(App, At.Pattern, At.Sound, stepTime(At, Step),
                At.Sound:getBaseKeyParameter():getValue(), Velocity, STEP)
            Held.Added = true
        end
        self.CvHeld[Index] = Held
    elseif Held and not Held.Added and self.CvSteps.View == "macros" and self.CvTicks - Held.Since <= HOLD_TICKS and Held.Step <= At.Count then
        local Events = NI.DATA.EventPatternAccess.getSoundNoteEvents(At.Pattern, At.Sound, stepTime(At, Held.Step), STEP - 1, ANY_NOTE)
        if Events and not Events:empty() then
            NI.DATA.EventPatternAccess.removeSoundEventsStepMode(App, At.Pattern, At.Sound, Events)
        end
    end

end

function TraxVSTPage:onScreenEncoder(KnobIdx, EncoderInc)

    local Steps = self.CvSteps
    if self.CvFailed or not Steps or not EDITS[Steps.View] then
        return PageMaschine.onScreenEncoder(self, KnobIdx, EncoderInc)
    end

    local For = Steps.View..Steps.Key
    if self.CvTurnsFor ~= For then
        self.CvTurns, self.CvTurnsFor = {}, For
    end
    -- held pads: any knob turns them all. None held: knob 1 is the first step of the row, and so on.
    local Indexes = {}
    for Index in pairs(self.CvHeld) do
        Indexes[#Indexes + 1] = Index
    end
    if #Indexes == 0 then
        Indexes[1] = self.CvRow * 8 + KnobIdx
    end
    for _, Index in ipairs(Indexes) do
        local Before = self.CvTurns[Index] or 0
        self.CvTurns[Index] = (Before * EncoderInc < 0 and 0 or Before) + EncoderInc
    end

end

function TraxVSTPage:onWheel(Inc)

    if self.CvFailed or not self.CvSteps or NHLController:getJogWheelMode() ~= NI.HW.JOGWHEEL_MODE_DEFAULT or self.Controller:getShiftPressed() then
        return false
    end
    self.CvFollow = false
    self.CvStepPage = math.max(0, self.CvStepPage + (Inc > 0 and 1 or -1))      -- the upper end is checked when reading
    return true

end

function TraxVSTPage:onWheelButton(Pressed)

    if self.CvFailed or not self.CvSteps then
        return false
    end
    if Pressed then
        self.CvFollow = not self.CvFollow
    end
    return true

end

function TraxVSTPage:updatePadLEDs()

    local Steps = self.CvSteps
    if self.CvFailed or not Steps then
        return PageMaschine.updatePadLEDs(self)
    end
    self:cvGuarded(function()
        local Color = PALETTE[self.CvSkin or "tracks"][self.CvTrack]
        LEDHelper.updateLEDsWithFunctor(self.Controller.PAD_LEDS, 0,
            function(Index) return Steps.Hits[Index] == "x" or (Index == Steps.Now and Steps.Hits[Index] ~= "-"), Steps.Hits[Index] ~= "-" end,
            function(Index) return Index == Steps.Now and LEDColors.WHITE or Color end)
    end)

end

------------------------------------------------------------------------------------------------------------------------
-- Drawing
------------------------------------------------------------------------------------------------------------------------

local TRACKS = { "Synth 1", "Synth 2", "MIDI 1", "MIDI 2", "Drum 1", "Drum 2", "Drum 3", "Drum 4" }

function TraxVSTPage:cvView()

    local Page = self:cvPage()
    if Page >= PAGE_KNOBS and Page < PAGE_SOUNDS then
        return self.CvEdit or "macros", Page - PAGE_KNOBS + 1
    end
    local Param = self:cvParameter(PAGE_MORE, COLUMN_TRACK)
    local Track = Param and whole(normalized(Param) * 7) + 1 or 1
    return Page == PAGE_MIXER and "mixer" or Page == PAGE_PROJECT and "project" or Page == PAGE_SOUNDS and "sounds" or nil, Track

end

local function decibels(Value)
    local Level = -40 + 52 * Value
    return Level <= -39.9 and "Off" or string.format("%+.1f dB", Level)
end

-- One knob: its name, its value, where it points and its colour. Name nil: no knob here.
function TraxVSTPage:cvKnob(Index, Name, Value, At, Color)

    self:cvShow("Knob"..Index, Name ~= nil and At ~= nil)
    self:cvShow("Name"..Index, Name ~= nil)
    self:cvShow("Value"..Index, Name ~= nil)
    if Name == nil then
        return
    end
    self:cvLook("Name"..Index, ATTR_SKIN, "Skin", self.CvSkin)
    self:cvLook("Value"..Index, ATTR_SKIN, "Skin", self.CvSkin)
    self:cvText("Name"..Index, clip(Name, 17))
    self:cvText("Value"..Index, clip(Value, 15))
    if At then
        self:cvLook("Knob"..Index, ATTR_SKIN, "Skin", self.CvSkin..Color)
        self:cvLook("Knob"..Index, ATTR_FRAME, "Frame", "f"..whole(math.max(0, math.min(1, At)) * 63))
    end

end

function TraxVSTPage:cvDrawKnobs(View, Track, Params)

    local Head, Live = self.CvHead or {}, self.CvLive
    local Rhythm = Head.kind == "rhythm"
    self:cvPlaceKnobs(View == "macros")

    for Index = 1, 8 do
        local Param = Params[Index]
        local At = Param and normalized(Param) or 0

        if EDITS[View] then
            local Steps, Step = self.CvSteps, self.CvRow * 8 + Index
            local Value = Steps and Steps.View == View and Steps.Values[Step]
            if Value then
                local Text, Points = self:cvStepValue(View, Track, Value)
                self:cvKnob(Index, "Step "..(Steps.From + Step), Text, Points, "t"..Track)
            else
                self:cvKnob(Index, nil)
            end

        elseif not Param then
            self:cvKnob(Index, nil)

        elseif View == "macros" then
            local Saved, Name = string.match(Head["knob"..Track..Index] or "", "^(%d+) (.*)$")
            if Saved then
                local Value = math.max(0, math.min(127, tonumber(Saved) + whole(At * 254 - 127)))
                self:cvKnob(Index, Name, tostring(Value), Value / 127, "t"..Track)
            elseif self.CvHead then
                self:cvKnob(Index, nil)
            else
                self:cvKnob(Index, "Knob "..Index, string.format("%+d", whole(At * 254 - 127)), At, "t"..Track)
            end

        elseif View == "mixer" then
            local Off = string.sub(Live.muted or "", Index, Index) == "1"
            if not Rhythm and (Index == 3 or Index == 4) then
                self:cvKnob(Index, "No sound", "", nil)
            else
                self:cvKnob(Index, "Level", Off and "Muted" or decibels(At), At, Off and "grey" or "t"..Index)
            end

        elseif View == "sounds" then
            if not Rhythm and (Index == 3 or Index == 4) then
                self:cvKnob(Index, "No sound", "", nil)
            else
                local Number = whole(At * 128)
                self:cvKnob(Index, Head["sound"..Index] or "Sound", Number == 0 and "As saved" or tostring(Number), At, "t"..Index)
            end

        else
            local Name, Value = parameterName(Param), nil
            if Index == 1 then
                Value = Head.pack or tostring(whole(At * 128))
            elseif Index == 2 then
                Value = Head.project or tostring(whole(At * 64))
            elseif Index == 3 then
                Value = ({ "Off", "Host tempo", "On its own", "Project tempo" })[whole(At * 3) + 1]
            elseif Index == 4 then
                local Scene = whole(At * 16)
                Value = Scene == 0 and "Project" or tostring(Scene)
            elseif Index == 5 or Index == 6 then
                Value = At > 0.5 and "On" or "Off"
            elseif Index == 7 then
                local Filter = whole(At * 127)
                Name = "Filter"
                Value = Filter == 64 and "Off" or Filter < 64 and "Low "..Filter or "High "..Filter
            else
                Value = decibels(At)
            end
            self:cvKnob(Index, Name, Value, At, "amber")
        end
    end

end

function TraxVSTPage:cvDrawTabs(View, Track)

    local Head, Live = self.CvHead or {}, self.CvLive
    local Shift = self.Controller:getShiftPressed()

    for Index = 1, 8 do
        local Off = string.sub(Live.muted or "", Index, Index) == "1"
        local Selected = View ~= "mixer" and Index == Track
        local State = Selected and 1 or Off and 2 or 0
        self:cvLook("Tab"..Index, ATTR_SKIN, "Skin", self.CvSkin)
        self:cvLook("Tab"..Index, ATTR_FRAME, "Frame", "f"..((Index - 1) * 3 + State))
        self:cvLook("TabText"..Index, ATTR_INK, "Ink", Selected and "dark" or Off and "dim" or "light")
        self:cvText("TabText"..Index, Shift and Index == 1 and "BACK" or Head["track"..Index] or TRACKS[Index])
    end

end

function TraxVSTPage:cvDrawPads(View, Track)

    if self.CvSteps then
        self:cvDrawSteps(View, Track)
        return
    end

    local Head, Live = self.CvHead, self.CvLive
    local Steps = View == "macros"
    local First = Steps and 16 * (tonumber(Live.page) or 0) or 0
    local Now = tonumber(Steps and Live.step or Live.scene) or 0
    -- just after a track button the plug-in still describes the track before
    local Known = Head ~= nil and (not Steps or tonumber(Live.track) == Track)

    for Index = 1, 16 do
        local Mark = Known and string.sub((Steps and Live.steps or Head.scenes) or "", Index, Index) or "-"
        local State
        if Steps then
            State = Mark == "x" and 2 or Mark == "." and 1 or 0
            if Known and Index == Now then
                State = State == 2 and 4 or 3
            end
        else
            State = Known and Index == Now and 4 or Mark == "1" and 1 or 0
        end
        self:cvLook("Pad"..Index, ATTR_SKIN, "Skin", self.CvSkin)
        self:cvLook("Pad"..Index, ATTR_FRAME, "Frame", "f"..((Steps and Track - 1 or 8) * 5 + State))
        self:cvLook("PadText"..Index, ATTR_INK, "Ink", (State == 2 or State == 4) and "dark" or State == 0 and "dim" or "light")
        self:cvText("PadText"..Index, tostring(First + Index))
    end

end

-- Maschine's own steps, with their values in the views that change those
function TraxVSTPage:cvDrawSteps(View, Track)

    local Steps = self.CvSteps
    for Index = 1, 16 do
        local Mark = Steps.Hits[Index]
        local State = Mark == "x" and 2 or Mark == "." and 1 or 0
        if State > 0 and (Index == Steps.Now or self.CvHeld[Index]) then
            State = State == 2 and 4 or 3
        end
        local Value = EDITS[View] and Steps.Values[Index]
        self:cvLook("Pad"..Index, ATTR_SKIN, "Skin", self.CvSkin)
        self:cvLook("Pad"..Index, ATTR_FRAME, "Frame", "f"..((Track - 1) * 5 + State))
        self:cvLook("PadText"..Index, ATTR_INK, "Ink", (State == 2 or State == 4) and "dark" or State == 0 and "dim" or "light")
        self:cvText("PadText"..Index, Value and self:cvStepValue(View, Track, Value) or tostring(Steps.From + Index))
    end

end

local EDIT_NAMES = { note = "Note", velocity = "Velocity", gate = "Gate, in steps" }

function TraxVSTPage:cvDraw()

    if not self.CvBaseFound then
        return
    end

    local View, Track = self:cvView()
    if not View then
        return
    end

    local Head, Live = self.CvHead or {}, self.CvLive
    self.CvSkin = Head.kind == "rhythm" and "rhythm" or "tracks"
    self:cvLook("Back1", ATTR_SKIN, "Skin", self.CvSkin)
    self:cvLook("Back2", ATTR_SKIN, "Skin", self.CvSkin)

    local Title = View == "mixer" and "Mixer: the buttons mute" or View == "project" and (Head.project and Head.tempo and clip(Head.project, 40)..", "..Head.tempo.." BPM" or "Project") or View == "sounds" and "Sounds"
        or Head["sound"..Track] or "Macros"
    if View == "macros" and Head["sound"..Track] == "MIDI only" then
        Title = "MIDI tracks play other gear: no sound here"
    end
    local Right = Head.message or Head.pack or (self.CvMissing > 0 or not self.CvLink) and "Waiting for the plug-in" or ""
    if Head.pack and not Head.message then
        if (tonumber(Live.scene) or 0) > 0 then
            Right = clip(Right, 26).."    Scene "..Live.scene
        end
        if (tonumber(Live.bar) or 0) > 0 then
            Right = Right.."    Bar "..Live.bar
        end
    end
    local Steps, Broken = self.CvSteps, self.CvBroken[EDITS[View] and View or "steps"]
    if EDITS[View] then
        Title = self:cvIsDrum(Track) and View == "note" and "Sample" or EDIT_NAMES[View]
        Title = Title..(Steps and ": knobs, steps "..(Steps.From + self.CvRow * 8 + 1).." to "..(Steps.From + self.CvRow * 8 + 8) or "")
    end
    if Steps then
        Right = string.format("%s    Steps %d to %d of %d%s", clip(Steps.Name, 20), Steps.From + 1, math.min(Steps.From + 16, Steps.Count), Steps.Count,
            self.CvFollow and "    Follow" or "")
    elseif self.CvHost and (EDITS[View] or View == "macros") then
        Right = "No Pattern here"
    end
    if Broken then
        Right = "Steps stopped, "..Broken
    end
    self:cvText("Info1", clip(Title, 52))
    self:cvText("Info2", clip(Right, 56))

    self:cvDrawTabs(View, Track)
    self:cvDrawKnobs(View, Track, self.ParameterHandler.Parameters)
    self:cvDrawPads(View, Track)

end

------------------------------------------------------------------------------------------------------------------------
-- What Maschine calls
------------------------------------------------------------------------------------------------------------------------

function TraxVSTPage:onShow(Show)

    if Show then

        self.CvFailed = false
        self:cvGuarded(function()
            self.CvGoals = {}
            self.CvLinkRetries = 0
            self.CvLink = nil
            self.CvBaseFound = false
            self.CvLooked = false
            self.CvEdit, self.CvSteps, self.CvHost = nil, nil, false
            self.CvHeld, self.CvTurns, self.CvBroken = {}, {}, {}
            self.CvPadMode, self.CvKnobMode, self.CvFollow = NI.HW.PAD_MODE_SOUND, NI.HW.ENC_MODE_CONTROL, true
            self.CvStarted = false      -- the timer does the rest, once Maschine has finished opening the page
            self:cvPlaceWidgets()
            self.ParameterHandler.PrevNextPageFunc = function(Inc)
                self:cvGuarded(function() self:cvChangeView(Inc) end)
            end
        end)
        NHLController:setEncoderMode(NI.HW.ENC_MODE_CONTROL)
        -- as on the plug-in page: the pads play the selected sound
        if NI.HW.FEATURE.PADS then
            NHLController:setPadMode(NI.HW.PAD_MODE_SOUND)
        end

    else

        NHLController:setEncoderMode(NI.HW.ENC_MODE_NONE)
        -- nobody looks: the plug-in stops writing
        pcall(function()
            local Param = self:cvParameter(PAGE_MORE, COLUMN_LINK)
            if Param then
                turn(Param, -4000)
            end
        end)
        self.CvGoals = {}
        self.CvLink = nil
        self.CvSteps, self.CvHost, self.CvHeld = nil, false, {}

    end

    PageMaschine.onShow(self, Show)

end

function TraxVSTPage:cvChangeView(Inc)

    if not self.CvBaseFound then
        return
    end

    local View, Track = self:cvView()
    local Views = self.CvHost and HOST_VIEWS or VIEWS
    local At = math.max(1, math.min(#Views, self:cvPlaceOf(View) + (Inc > 0 and 1 or -1)))
    local New = Views[At]
    self.CvEdit = EDITS[New] and New or nil
    self:cvGoToPage(New == "mixer" and PAGE_MIXER or New == "project" and PAGE_PROJECT or New == "sounds" and PAGE_SOUNDS or PAGE_KNOBS + Track - 1)

end

function TraxVSTPage:cvPlaceOf(View)

    for Index, Name in ipairs(self.CvHost and HOST_VIEWS or VIEWS) do
        if Name == View then
            return Index
        end
    end
    return 1

end

-- Not the base class: on a borrowed page id it would make button 1 the pin button
function TraxVSTPage:updateScreenButtons(ForceUpdate)

    self:cvGuarded(function()
        local View, Track = self:cvView()
        for Index = 1, 8 do
            local Button = self.Screen.ScreenButton[Index]
            Button:setVisible(true)
            Button:setEnabled(true)
            local Off = string.sub(self.CvLive.muted or "", Index, Index) == "1"
            if View == "mixer" then
                Button:setSelected(not Off)
            else
                Button:setSelected(Index == Track)
            end
        end
        self.Controller:updateScreenButtonLEDs(self.Screen.ScreenButton)
    end)

end

-- The eight parameters of the plug-in's page, as Maschine's own plug-in page collects them
function TraxVSTPage:cvCollectParameters()

    local Params = {}
    for Index = 1, 8 do
        Params[Index] = NI.DATA.ParameterCache.getParameterByPosition(App, Index - 1)
    end
    return Params

end

function TraxVSTPage:updateParameters(ForceUpdate)

    local Params = self:cvCollectParameters()
    local At = 1
    self:cvGuarded(function() At = self:cvPlaceOf((self:cvView())) end)
    self.ParameterHandler.NumPages = self.CvHost and #HOST_VIEWS or #VIEWS
    self.ParameterHandler.PageIndex = At
    self.ParameterHandler:setParameters(Params, true)
    self.Controller.CapacitiveList:assignParametersToCaps(self.CvEdit and {} or Params)

    self:cvGuarded(function() self:cvDraw() end)

    PageMaschine.updateParameters(self, ForceUpdate)

end

function TraxVSTPage:onControllerTimer()

    self.CvTicks = self.CvTicks + 1
    if self.CvTicks % POLL_TICKS ~= 0 then
        return
    end

    self:cvGuarded(function()

        if not focusModule() or not MaschineHelper:isShowingPlugins() then
            if NHLController:getPageStack():getTopPage() == TraxVSTPage.PageID then
                NHLController:getPageStack():popPage()
            end
            return
        end

        if not self.CvBaseFound then
            if self.CvTicks % 50 == 0 or not self.CvLooked then
                self.CvLooked = true
                self:cvFindBase(focusModule())
            end
            if not self.CvBaseFound then
                self:cvText("Info1", "Maschine doesn't list TraxVST's knobs")
                self:cvText("Info2", "Install TraxVST 0.4.5 or later")
                return
            end
        end
        if not self.CvLink then
            self:cvNewLink()
        end
        -- start where the plug-in was left, or on the macros of its track
        local View, Track = self:cvView()
        if not View then
            self:cvGoToPage(PAGE_KNOBS + Track - 1)
        elseif View == "macros" and not self.CvStarted then
            self:cvSetParameter(PAGE_MORE, COLUMN_TRACK, (Track - 1) / 7)
        end
        self.CvStarted = true
        self:cvFollowGoals()
        self:cvReadFile()
        View, Track = self:cvView()
        self.CvTrack = Track
        self:cvTry("steps", function() self:cvReadSteps(View, Track) end)
        if self.CvBroken.steps then
            self.CvSteps, self.CvHost = nil, false
        end
        if not self.CvHost then
            self.CvEdit = nil
        end
        self:cvSetModes()
        local Params = self:cvCollectParameters()
        for Index = 1, 8 do
            self.ParameterHandler.Parameters[Index] = Params[Index]
        end
        self:cvDraw()

    end)
    self:updateScreenButtons(false)

end

function TraxVSTPage:onScreenButton(Index, Pressed)

    if not Pressed then
        return
    end
    if Index == 1 and (self.CvFailed or self.Controller:getShiftPressed()) then
        NHLController:getPageStack():popPage()
        return
    end

    self:cvGuarded(function()
        local View = self:cvView()
        if View == "mixer" then
            local Param = self:cvParameter(PAGE_MUTES, Index - 1)
            if Param then
                self:cvSetParameter(PAGE_MUTES, Index - 1, normalized(Param) > 0.5 and 0 or 1)
            end
        else
            self:cvChooseTrack(Index)
        end
        self:cvDraw()
    end)

end

function TraxVSTPage:cvChooseTrack(Track)

    local View = self:cvView()
    self:cvSetParameter(PAGE_MORE, COLUMN_TRACK, (Track - 1) / 7)
    if (View == "macros" or EDITS[View]) and self.CvBaseFound then
        self:cvGoToPage(PAGE_KNOBS + Track - 1)
    end

end

------------------------------------------------------------------------------------------------------------------------
